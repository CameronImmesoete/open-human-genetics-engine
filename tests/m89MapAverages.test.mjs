/** The shipped map averages: decoding, integrity, and the link to the burials they stand for. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mapAverageProblems, readAudit } from '../scripts/m89-map-gate.mjs';
import { averageRefusal, quarantineUnfit } from '../scripts/m89-site-averages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = f => import(pathToFileURL(path.join(ROOT, 'dist', f)).href);
const coords = x => Array.from({ length: 25 }, (_, d) => Number((x + d / 100).toFixed(4)));
const pin = (groupId, x) => ({ groupId, n: 1, epoch: 'medieval', coords: coords(x) });

describe('map averages gate', () => {
  const pins = [pin('a1', 0.01), pin('a2', 0.02), pin('a3', 0.03), pin('b1', 0.05)];
  const average = over => ({ origin: 'pins', site: 'Dover', dateMeanCe: 900, epoch: 'medieval', n: 3, label: '', coords: coords(0.02), ...over });
  const labels = ['a1', 'a2', 'a3'];

  it('accepts a mean of its burials and names every kind of error', () => {
    assert.deepEqual(mapAverageProblems([average()], new Map([[0, labels]]), pins), []);
    const cases = [
      [[average({ coords: coords(0.021) })], [[0, labels]], /not the mean/],
      [[average()], [[0, ['a1', 'a2', 'x9']]], /not a calibrated burial/],
      [[average({ n: 4 })], [[0, labels]], /3 burials listed for n = 4/],
      [[average(), average({ site: 'Deal' })], [[0, labels], [1, labels]], /a1 is in two averages/],
      [[average({ origin: 'carried-over' })], [], /needs a label/],
    ];
    for (const [layer, audit, expected] of cases) assert.match(mapAverageProblems(layer, new Map(audit), pins).join('; '), expected);
  });

  it('takes averages off the map that do not stand for local people, and only those', () => {
    const row = (groupId, over) => ({ groupId, site: '', epoch: 'medieval', n: 4, lat: 51, lon: 1, dateMeanCe: 900, excludeFromKde: false, ...over });
    const rows = [row('England_Hospital_of_St_John'), row('England_Dover'), row('England_Battle_i1', { n: 1 })];
    assert.equal(averageRefusal(rows[0]), 'not-resident');
    assert.equal(quarantineUnfit(rows, [], []), 1);
    assert.deepEqual(rows.map(r => r.excludeFromKde), [true, false, false]);
    assert.equal(quarantineUnfit(rows, [], []), 0);
  });
});

describe('shipped map averages', () => {
  let M;
  let bytes;
  before(async () => {
    M = await imp('m89MapAverages.js');
    bytes = new Uint8Array(readFileSync(path.join(ROOT, 'shards', ...M.M89_MAP_AVERAGES_PATH.split('/'))));
  });

  it('decodes to frozen averages of at least three people with a study and a place', () => {
    const layer = M.decodeM89MapAverages(bytes);
    assert.ok(layer.length > 900 && Object.isFrozen(layer) && Object.isFrozen(layer[0].coords));
    for (const a of layer) {
      assert.ok(a.n >= 3 && a.dois.length > 0 && a.epoch && a.worldScope && a.country, a.id);
      assert.ok(Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180 && a.cal14cMinCe <= a.dateMeanCe && a.dateMeanCe <= a.cal14cMaxCe, `${a.id} ${a.site}`);
    }
  });

  it('refuses a damaged file', () => {
    const damaged = bytes.slice();
    damaged[100] ^= 1;
    assert.throws(() => M.decodeM89MapAverages(damaged), /SHA-256/);
    assert.throws(() => M.decodeM89MapAverages(bytes.slice(1)), RangeError);
  });

  it('follows from the burials the corpus ships', async () => {
    const { M89_SHARD_MANIFEST } = await imp('m89Manifest.js');
    const loader = await imp('m89Loader.js');
    const read = p => new Uint8Array(readFileSync(path.join(ROOT, 'shards', 'm89', ...p.split('/'))));
    const dict = loader.decodeM89SharedDictBytes(read('shared-dict.ohge'));
    const pins = M89_SHARD_MANIFEST.shards.filter(e => e.track === 'track_a' && e.epoch !== 'modern')
      .flatMap(e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows.filter(r => r.n === 1));
    assert.deepEqual(mapAverageProblems(M.decodeM89MapAverages(bytes), readAudit(path.join(ROOT, 'scripts', 'm89-map-averages.tsv')), pins), []);
  });
});
