/**
 * Build the site averages that color ancient density maps, from the shipped shards.
 *
 *   node scripts/build-m89-map-averages.mjs --archives <dir> [--previous <git ref>] [--changes <dir>]
 *
 * Run it after `build-m89-ohge-v2-shards.mjs` and a TypeScript build. It writes the layer file under
 * `shards/m89-map/`, its manifest in `src/`, and `m89-map-averages.tsv`, which names the burials behind
 * every average so that the release gate can recompute it. `--previous` is the release whose published
 * averages may be kept. `--changes` also writes the list of what happens to each of its points.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { firstPlaceName, loadArchivePeople } from './build-m89-archive-ledger.mjs';
import { readKinship, relatedness } from './m89-archive-kinship.mjs';
import { markOn, readOutliers } from './m89-archive-outliers.mjs';
import { AADR_DESCRIPTOR_DOI, foldPlace, reconcileWithLedger, sampleKeys } from './m89-archive-reconcile.mjs';
import { readReviews } from './m89-average-reviews.mjs';
import { describeChanges, findUnsound, toCsv, toHtml } from './m89-map-changes.mjs';
import { groupStem } from './m89-pool-overlap.mjs';
import { buildSiteAverages, carryOver, kmBetween } from './m89-site-averages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT_PATH = path.join(ROOT, 'scripts', 'm89-map-averages.tsv');
const LAYER_PATH = 'm89-map/averages.bin';
const VECTOR_SCALE = 10_000;
const EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];
const SCOPES = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
/** A documented burial lies this close to the place its archive record gives. */
const DOCUMENTED_KM = 10;

const importDist = f => import(pathToFileURL(path.join(ROOT, 'dist', f)).href);
const isOnMap = r => r.epoch !== 'modern' && !r.excludeFromKde && r.coords && r.n >= 3;

async function readShippedRows() {
  const { M89_SHARD_MANIFEST } = await importDist('m89Manifest.js');
  const loader = await importDist('m89Loader.js');
  const read = p => new Uint8Array(readFileSync(path.join(ROOT, 'shards', 'm89', ...p.split('/'))));
  const dict = loader.decodeM89SharedDictBytes(read('shared-dict.ohge'));
  return M89_SHARD_MANIFEST.shards.filter(e => e.epoch !== 'modern').flatMap(e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows);
}

/** Rows of an earlier release, read from git history. */
async function readReleasedRows(ref) {
  const v2 = await importDist('ohgeV2.js');
  const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { maxBuffer: 1 << 28 });
  const files = git('ls-tree', '-r', '--name-only', ref, 'shards/m89').toString('utf8').split('\n').filter(f => f.endsWith('.ohge'));
  const show = f => new Uint8Array(git('show', `${ref}:${f}`));
  const sharedDict = v2.decodeOhgeV2SharedDictionary(show(files.find(f => f.endsWith('shared-dict.ohge'))));
  return files.filter(f => !f.endsWith('shared-dict.ohge') && !f.includes('/modern/')).flatMap(f => {
    const { header, pooledRows } = v2.decodeOhgeV2Shard(show(f), { sharedDict });
    return pooledRows.map(r => ({ ...r, epoch: header.epoch, worldScope: header.worldScope }));
  });
}

function build(rows, people, published) {
  const { personByPin } = reconcileWithLedger(rows, people);
  const pins = rows.filter(r => r.n === 1);
  const idsOf = p => p.ids ?? new Set([...(personByPin.get(p)?.ids ?? []), ...sampleKeys(p)]);
  const reviews = readReviews();
  const marks = readOutliers();
  const areRelated = relatedness(readKinship(), idsOf);
  const isPlaced = p => {
    const person = personByPin.get(p);
    if (person) return kmBetween(person, p) <= DOCUMENTED_KM;
    return p.primaryDoi !== AADR_DESCRIPTOR_DOI && foldPlace(p.site) !== foldPlace(p.country) && sampleKeys(p).size > 0;
  };
  const onMap = rows.filter(isOnMap);
  const { averages } = buildSiteAverages(pins, { isPlaced, areRelated, isMarkedOutlier: p => markOn(marks, idsOf(p), p) !== null, neighbors: onMap, reviews });
  const shown = averages.filter(a => a.status === 'map');

  const reasons = findUnsound(published, people);
  const peopleAt = r => {
    const own = people.filter(p => p.dois.includes(r.primaryDoi) && Math.abs(p.lat - r.lat) < 0.3 && kmBetween(p, r) <= 25 &&
      Math.min(p.lo, p.date) - 200 <= r.dateMeanCe && Math.max(p.hi, p.date) + 200 >= r.dateMeanCe);
    if (own.length >= 3) return own;
    const stem = `${groupStem(r.groupId)}_`;
    const labelled = pins.filter(p => p.country === r.country && groupStem(p.groupId).startsWith(stem) && Math.abs(p.dateMeanCe - r.dateMeanCe) <= 400);
    if (labelled.length >= 3) return labelled;
    const here = pins.filter(p => kmBetween(p, r) <= 25 && Math.abs(p.dateMeanCe - r.dateMeanCe) <= 250);
    return here.length > own.length ? here : own;
  };
  const carried = carryOver(published.filter(r => !reasons.has(r)), [...onMap, ...shown], { peopleAt, areRelated, reviews });
  return { shown, waiting: averages.length - shown.length, carried, reasons, kept: carried.kept.filter(k => k.status === 'map') };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Layer rows and audit lines in one stable order. */
function toRows(shown, kept) {
  const all = [
    ...shown.map(a => ({ ...a, groupId: '', from: a.members.map(p => p.groupId).sort() })),
    ...kept.map(k => ({ ...k, dois: [k.primaryDoi], from: [] })),
  ];
  const key = r => [EPOCHS.indexOf(r.epoch), SCOPES.indexOf(r.worldScope), r.country, r.site, r.groupId, r.lat.toFixed(4), r.lon.toFixed(4), r.dateMeanCe, r.n, r.from[0] ?? ''].join('\u0000');
  return all.map(r => [key(r), r]).sort((a, b) => compare(a[0], b[0])).map(([, r]) => r);
}

function writeLayer(rows) {
  const dois = [...new Set(rows.flatMap(r => r.dois))].sort();
  const round = v => Math.round(v * VECTOR_SCALE) || 0;
  const json = JSON.stringify({
    v: 1, epochs: EPOCHS, scopes: SCOPES, dois,
    rows: rows.map(r => [
      r.origin === 'pins' ? 0 : 1, EPOCHS.indexOf(r.epoch), SCOPES.indexOf(r.worldScope), r.country, r.site, r.groupId,
      Number(r.lat.toFixed(4)), Number(r.lon.toFixed(4)), r.n, r.dateMeanCe, r.cal14cMinCe, r.cal14cMaxCe, r.dois.map(d => dois.indexOf(d)), r.coords.map(round),
    ]),
  });
  const raw = Buffer.from(json, 'utf8');
  const file = deflateRawSync(raw, { level: 9 });
  mkdirSync(path.join(ROOT, 'shards', 'm89-map'), { recursive: true });
  writeFileSync(path.join(ROOT, 'shards', ...LAYER_PATH.split('/')), file);
  const fromPins = rows.filter(r => r.origin === 'pins').length;
  writeFileSync(path.join(ROOT, 'src', 'm89MapAveragesManifest.ts'), `/** Generated by scripts/build-m89-map-averages.mjs. */
export const M89_MAP_AVERAGES_INTEGRITY = Object.freeze({
  path: '${LAYER_PATH}',
  bytes: ${file.length},
  inflatedBytes: ${raw.length},
  sha256: '${createHash('sha256').update(file).digest('hex')}',
  rows: ${rows.length},
  fromPins: ${fromPins},
  carriedOver: ${rows.length - fromPins},
  vectorScale: ${VECTOR_SCALE},
});
`);
  writeFileSync(AUDIT_PATH, `${[
    '# Burials behind each average of shards/m89-map, by layer row. Generated by scripts/build-m89-map-averages.mjs.',
    ...rows.flatMap((r, i) => (r.from.length ? [`${i}\t${r.from.join('\t')}`] : [])),
  ].join('\n')}\n`);
  return file.length;
}

async function main(argv) {
  const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const archives = option('--archives');
  const previous = option('--previous', 'e25d4a0ba7199be624c1a13cfdecdd5bca02fcbf');
  if (!archives) throw new Error('Usage: node scripts/build-m89-map-averages.mjs --archives <dir> [--previous <git ref>] [--changes <dir>]');
  const people = loadArchivePeople(path.resolve(archives)).filter(p => p.ids.length).map(p => ({
    ...p, lo: Number.isFinite(p.lo) ? p.lo : p.date, hi: Number.isFinite(p.hi) ? p.hi : p.date, place: firstPlaceName(p.site), dateDoubt: false,
  }));
  const published = (await readReleasedRows(previous)).filter(isOnMap);
  const { shown, waiting, carried, reasons, kept } = build(await readShippedRows(), people, published);
  const bytes = writeLayer(toRows(shown, kept));
  console.log(`[map-averages] ${shown.length} from burials, ${kept.length} carried over, ${bytes} B, ${waiting} new averages wait for review`);
  const undecided = carried.kept.filter(k => k.status !== 'map');
  if (undecided.length) console.log(`[map-averages] undecided published averages: ${undecided.map(k => `${k.groupId} (${k.reviewReason})`).join(', ')}`);
  const changes = option('--changes');
  if (changes) {
    const entries = describeChanges(published, reasons, carried);
    mkdirSync(changes, { recursive: true });
    writeFileSync(path.join(changes, 'live-map-changes.csv'), toCsv(entries));
    writeFileSync(path.join(changes, 'live-map-changes.html'), toHtml(entries, 'What happens to each ancient point on the live map'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
