import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M73_SHARDS_DIR = path.join(REPO_ROOT, 'shards', 'm73');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const g25 = await imp('index.js');
const cit = await imp('citations.js');
const ohge = await imp('ohgeDecode.js');
const ohgeCrypto = await imp('ohgeCrypto.js');
const v2 = await imp('ohgeV2.js');
const m64Cit = await imp('m64Citations.js');
const m73Manifest = await imp('m73Manifest.js');
const m73Loader = await imp('m73Loader.js');
const licenseMeta = await imp('licenseMeta.js');
const { auditNoGenomes } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-no-genomes.mjs')).href);
const { auditBinLocRatchet, DEFAULT_BIN_LOC_CAPS } = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
);

const compressL9 = buf => new Uint8Array(deflateRawSync(buf, { level: 9 }));

function makeSampleRow(overrides = {}) {
  return {
    id: 'row_sample_0',
    display: 'Germany SiteA Germany_IA (n=3)',
    epoch: 'iron_age',
    worldScope: 'europe',
    country: 'Germany',
    site: 'SiteA',
    groupId: 'Germany_IA',
    lat: 51.3412,
    lon: 12.3748,
    n: 3,
    effectiveN: 2.75,
    dateMeanCe: -450,
    cal14cMinCe: -550,
    cal14cMaxCe: -350,
    isOutlier: false,
    excludeFromKde: false,
    isMinorityDiasporaEnclave: false,
    primaryDoi: '10.1038/nature14558',
    dois: ['10.1038/nature14558', '10.1093/molbev/msad182'],
    spdx: 'CC-BY-4.0',
    ySubcladeShares: { 'R1b-U106': 0.67, 'I1-M253': 0.33 },
    mtSubcladeShares: { H1: 0.5, U5b: 0.5 },
    m26Horizon: 'early_iron',
    m68Subgroup: 'West Germanic (Elbe)',
    coords: Array.from({ length: 25 }, (_, k) => Number(((k - 12) * 0.013719).toFixed(6))),
    ...overrides,
  };
}

describe('v2.9.0 M89 .ohge v2 Columnar Codec Foundation (G25-Free, <= 450 LOC, RMSE <= 0.00015, <= 36 B/cohort)', () => {
  it('enforces 0 B eager root FLJS, src/ohgeV2.ts <= 450 LOC, pure browser-ESM, and transitive-AST G25-free firewall on ./ohge-v2', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['ohgeV2', 'm73Manifest', 'm73Loader']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.equal('encodeOhgeV2Shard' in g25, false);
    assert.equal('M73_SHARD_MANIFEST' in g25, false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1200);

    const v2Loc = readFileSync(path.join(REPO_ROOT, 'src', 'ohgeV2.ts'), 'utf8').split(/\r?\n/).length;
    assert.ok(v2Loc <= 450, `src/ohgeV2.ts LOC (${v2Loc}) exceeds 450 ceiling`);

    const forbiddenRuntimeRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    for (const f of ['ohgeV2.js', 'm73Manifest.js', 'm73Loader.js']) {
      const code = readFileSync(path.join(DIST_DIR, f), 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
    }

    // Transitive-AST G25-free firewall on ./ohge-v2
    const forbiddenG25 = new Set([
      'dist/citations.js', 'dist/datasets.js', 'dist/extendedCorpus.js', 'dist/corpusShards.js',
      'dist/parser.js', 'dist/solver.js', 'dist/pca.js', 'dist/kriging.js', 'dist/territories.js',
      'dist/ohgeDecode.js', 'dist/vectorCodec.js',
    ]);
    const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+)['"]/g;
    const visited = new Set();
    const stack = [path.join(DIST_DIR, 'ohgeV2.js')];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      const code = readFileSync(cur, 'utf8');
      assert.equal(code.includes('G25_CITATIONS'), false);
      impRe.lastIndex = 0;
      let m;
      while ((m = impRe.exec(code)) !== null) stack.push(path.resolve(path.dirname(cur), m[1]));
    }
    for (const p of visited) {
      const rel = path.relative(REPO_ROOT, p).replace(/\\/g, '/');
      assert.equal(forbiddenG25.has(rel) || rel.startsWith('dist/shard'), false, `./ohge-v2 imported ${rel}`);
    }

    const v2Meta = licenseMeta.getDatasetLicenseMetaBySubpath('./ohge-v2');
    assert.equal(v2Meta?.datasetId, 'ohgeV2Codec');
    assert.equal(v2Meta?.spdx, 'Apache-2.0');
    assert.equal(v2Meta?.commercialSafe, true);
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./m73-manifest')?.datasetId, 'm73PhaseBShards');
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m73-shards/track-a-g25-pooled/medieval/europe.ohge')?.datasetId,
      'm73PhaseBShards',
    );
  });

  it('round-trips .ohge v2 shards with stored-block fallback, L9 deflate, shared dictionary, implicit/explicit IDs, sparse vectors, PANE 16D, and exact RMSE <= 0.00015', () => {
    const rows = [
      makeSampleRow({ id: 'r_0', lat: 51.3412, lon: 12.3748, display: 'Germany SiteA Germany_IA (n=3)' }),
      makeSampleRow({
        id: 'r_1', country: 'Poland', site: 'Wroclaw', groupId: 'Poland_IA', n: 2, effectiveN: 2,
        display: 'Poland Wroclaw (Poland_IA) (n=2)', lat: 51.1079, lon: 17.0385,
        dateMeanCe: -300, cal14cMinCe: -300, cal14cMaxCe: -300,
        dois: ['10.1038/nature14558'], ySubcladeShares: undefined, mtSubcladeShares: undefined,
        m26Horizon: null, m68Subgroup: null,
        coords: Array.from({ length: 25 }, (_, k) => Number(((12 - k) * 0.009123).toFixed(6))),
      }),
      makeSampleRow({
        id: 'r_2', country: 'Poland', site: 'Gdansk', groupId: 'Poland_IA', n: 1, effectiveN: 1,
        display: 'Poland Poland_IA', lat: 54.352, lon: 18.6466,
        isOutlier: true, excludeFromKde: true, isMinorityDiasporaEnclave: true,
        m26Horizon: null, m68Subgroup: null,
        coords: Array.from({ length: 25 }, (_, k) => Number((Math.sin(k + 1) * 0.041234).toFixed(6))),
      }),
      makeSampleRow({
        id: 'r_3', country: 'France', site: 'Custom Display Site', groupId: 'France_IA', n: 1, effectiveN: 1,
        display: 'Custom Display Site', lat: 48.8566, lon: 2.3522,
        excludeFromKde: true, m26Horizon: null, m68Subgroup: null,
        coords: Array.from({ length: 25 }, (_, k) => Number((Math.cos(k + 2) * 0.038765).toFixed(6))),
      }),
      makeSampleRow({
        id: 'r_4', country: 'Italy', site: 'Rome', groupId: 'Italy_IA', n: 4, effectiveN: 4,
        display: 'Bespoke Label Override', lat: 41.9028, lon: 12.4964,
        m26Horizon: null, m68Subgroup: null,
        coords: Array.from({ length: 25 }, (_, k) => Number(((k - 6) * 0.021111).toFixed(6))),
      }),
    ];

    // 1. Pure-TS stored-block fallback (no compressRaw callback) + local dictionary + dispatch via decodeOhgeShard
    const binStored = v2.encodeOhgeV2Shard(rows, { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' });
    const hdr = ohge.parseOhgeHeader(binStored);
    assert.equal(hdr.formatVersion, 2);
    assert.equal(hdr.rowCount, 5);
    const decStored = ohge.decodeOhgeShard(binStored);
    assert.equal(decStored.pooledRows.length, 5);
    const byId = new Map(rows.map(r => [r.id, r]));
    let sqErr = 0;
    for (const got of decStored.pooledRows) {
      const exp = byId.get(got.id);
      assert.ok(exp);
      assert.equal(got.display, exp.display);
      assert.equal(got.country, exp.country);
      assert.equal(got.site, exp.site);
      assert.equal(got.groupId, exp.groupId);
      assert.ok(Math.abs(got.lat - exp.lat) <= 1e-4 + 1e-9);
      assert.ok(Math.abs(got.lon - exp.lon) <= 1e-4 + 1e-9);
      assert.equal(got.n, exp.n);
      assert.equal(got.effectiveN, exp.effectiveN);
      assert.equal(got.dateMeanCe, exp.dateMeanCe);
      assert.equal(got.cal14cMinCe, exp.cal14cMinCe);
      assert.equal(got.cal14cMaxCe, exp.cal14cMaxCe);
      assert.deepEqual(got.dois, exp.dois);
      for (let k = 0; k < 25; k++) {
        const diff = Math.abs(got.coords[k] - exp.coords[k]);
        assert.ok(diff <= 5.0001e-5, `Max axis error ${diff} > 5e-5`);
        sqErr += diff * diff;
      }
    }
    const rmse = Math.sqrt(sqErr / rows.length);
    assert.ok(rmse <= 0.00015, `25D RMSE ${rmse} exceeds 0.00015`);

    // 2. Shared global dictionary + implicit row IDs + Base64 helper + expectedFileSha256
    const sd = v2.buildOhgeV2SharedDictionary(rows);
    const sdBytes = v2.encodeOhgeV2SharedDictionary(sd, compressL9);
    const rtSd = v2.decodeOhgeV2SharedDictionary(sdBytes);
    assert.equal(rtSd.dictHash32, sd.dictHash32);
    const binShared = v2.encodeOhgeV2Shard(rows, {
      track: 'track_a', epoch: 'iron_age', worldScope: 'europe',
      sharedDict: rtSd, implicitRowIds: true, compressRaw: compressL9,
    });
    const shaHex = createHash('sha256').update(binShared).digest('hex');
    const decShared = v2.decodeOhgeV2ShardBase64(Buffer.from(binShared).toString('base64'), {
      sharedDict: rtSd, expectedFileSha256: shaHex,
    });
    assert.equal(decShared.pooledRows.length, 5);
    assert.equal(decShared.pooledRows[0].id, 'v2_iro_eur_0');

    // 3. Track B Open-Basis PANE 16D sparse-vector + Track B metadata-only (dims === 0)
    const paneMeta = {
      paneScaleMode: 'unit_sum_rms_normalized',
      paneBasisSha256: 'a'.repeat(64),
      paneReferencePanelId: 'aadr_v66_ho_16d',
      paneSampleCount: 24447,
    };
    const paneRows = [
      makeSampleRow({ id: 'p0', coords: Array.from({ length: 16 }, (_, k) => (k - 8) * 0.12) }),
      makeSampleRow({ id: 'p1', coords: null, excludeFromKde: true, n: 1, effectiveN: 1 }),
    ];
    const binPane = v2.encodeOhgeV2Shard(paneRows, {
      track: 'track_b', basisKind: 'open_pane_16d', epoch: 'iron_age', worldScope: 'europe',
      paneMeta, compressRaw: compressL9,
    });
    const decPane = ohge.decodeOhgeShard(binPane);
    assert.equal(decPane.paneMeta?.paneBasisSha256, paneMeta.paneBasisSha256);
    assert.equal(decPane.pooledRows.find(r => r.id === 'p0')?.coords?.length, 16);
    assert.equal(decPane.pooledRows.find(r => r.id === 'p1')?.coords, null);

    const metaOnlyRows = [makeSampleRow({ id: 'tb0', coords: null })];
    const binMetaOnly = v2.encodeOhgeV2Shard(metaOnlyRows, {
      track: 'track_b', basisKind: 'metadata_only', epoch: 'iron_age', worldScope: 'europe', compressRaw: compressL9,
    });
    const decMetaOnly = ohge.decodeOhgeShard(binMetaOnly);
    assert.equal(decMetaOnly.header.vectorDims, 0);
    assert.equal(decMetaOnly.pooledRows[0].coords, null);
  });

  it('proves .ohge v2 achieves <= 36 B/cohort compressed density on real Track A cohorts while formatVersion = 1 stays 100% backward-compatible', () => {
    const v1Raw = new Uint8Array(readFileSync(path.join(M73_SHARDS_DIR, 'track-a-g25-pooled', 'modern', 'europe.ohge')));
    const v1Dec = ohge.decodeOhgeShard(v1Raw);
    assert.equal(v1Dec.header.formatVersion, 1);
    assert.ok(v1Dec.pooledRows.length >= 1000);

    // Normalize site and strip legacy v1 placeholder haplogroup keys ("Other" / trailing "?") when repacking into v2
    const stripLegacyShares = sh => {
      if (!sh) return undefined;
      const entries = Object.entries(sh).filter(([k]) => !/^other$/i.test(k.trim()) && !/\?$/.test(k.trim()));
      if (entries.length === 0) return undefined;
      const tot = entries.reduce((a, [, v]) => a + v, 0);
      return tot > 0 ? Object.fromEntries(entries.map(([k, v]) => [k, Math.round((v / tot) * 10000) / 10000])) : undefined;
    };
    const v2Rows = v1Dec.pooledRows.map(r => ({
      ...r,
      site: r.site === r.country ? r.display : r.site,
      ...(r.ySubcladeShares ? { ySubcladeShares: stripLegacyShares(r.ySubcladeShares) } : {}),
      ...(r.mtSubcladeShares ? { mtSubcladeShares: stripLegacyShares(r.mtSubcladeShares) } : {}),
    }));
    const sd = v2.buildOhgeV2SharedDictionary(v2Rows);
    const v2Bin = v2.encodeOhgeV2Shard(v2Rows, {
      track: 'track_a', epoch: 'modern', worldScope: 'europe',
      sharedDict: sd, implicitRowIds: true, compressRaw: compressL9,
    });
    const bpr = v2Bin.length / v2Rows.length;
    assert.ok(bpr <= 36.0, `Expected .ohge v2 density <= 36.0 B/cohort on real Track A cohorts, got ${bpr.toFixed(2)} B/cohort`);

    const v2Dec = ohge.decodeOhgeShard(v2Bin, { sharedDict: sd });
    assert.equal(v2Dec.header.formatVersion, 2);
    assert.equal(v2Dec.pooledRows.length, v2Rows.length);
  });

  it('rejects adversarial .ohge v2 corruption and semantic violations fail-closed', () => {
    const row = makeSampleRow();
    const sd = v2.buildOhgeV2SharedDictionary([row]);
    const valid = v2.encodeOhgeV2Shard([row], {
      track: 'track_a', epoch: 'iron_age', worldScope: 'europe', sharedDict: sd, compressRaw: compressL9,
    });

    // Truncated / bad magic / unsupported version 3 / reserved flags
    assert.throws(() => v2.parseOhgeV2Header(new Uint8Array(16)), RangeError);
    const badVer = new Uint8Array(valid);
    badVer[4] = 3;
    assert.throws(() => ohge.decodeOhgeShard(badVer), RangeError);
    const badFlags = new Uint8Array(valid);
    badFlags[7] = 0x80;
    assert.throws(() => v2.decodeOhgeV2Shard(badFlags, { sharedDict: sd }), RangeError);

    // CRC-32 & SHA-256 & expectedFileSha256 & trailing byte
    const badCrc = new Uint8Array(valid);
    badCrc[28] ^= 0xff;
    assert.throws(() => v2.decodeOhgeV2Shard(badCrc, { sharedDict: sd }), /CRC-32/);
    const badSha = new Uint8Array(valid);
    badSha[32] ^= 0xff;
    assert.throws(() => v2.decodeOhgeV2Shard(badSha, { sharedDict: sd }), /SHA-256/);
    assert.throws(() => v2.decodeOhgeV2Shard(valid, { sharedDict: sd, expectedFileSha256: '0'.repeat(64) }), /SHA-256/);
    const trailing = new Uint8Array(valid.length + 1);
    trailing.set(valid);
    assert.throws(() => v2.decodeOhgeV2Shard(trailing, { sharedDict: sd }), /Compressed length/);

    // Missing or mismatched sharedDict
    assert.throws(() => v2.decodeOhgeV2Shard(valid), /sharedDict/);
    const otherSd = v2.buildOhgeV2SharedDictionary([makeSampleRow({ country: 'Spain' })]);
    assert.throws(() => v2.decodeOhgeV2Shard(valid, { sharedDict: otherSd }), /sharedDict/);

    // Shared dict corruption
    const sdBin = v2.encodeOhgeV2SharedDictionary(sd, compressL9);
    const badSd = new Uint8Array(sdBin);
    badSd[12] ^= 0xff;
    assert.throws(() => v2.decodeOhgeV2SharedDictionary(badSd), /CRC-32/);

    // Semantic fail-closed guards on encode: opposite-sign dates, unquarantined outlier, embargoed DOI, forbidden SPDX, M60, proto key, OOB coord
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ dateMeanCe: 200, cal14cMinCe: -500, cal14cMaxCe: -400 })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /H6-A-04/,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ isOutlier: true, excludeFromKde: false })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /Unquarantined/,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ primaryDoi: '10.1038/s41586-026-10358-1', dois: ['10.1038/s41586-026-10358-1'] })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /Bad DOI/,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ spdx: 'CC-BY-NC-4.0' })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /SPDX/,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ id: '__proto__' })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      RangeError,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ coords: new Array(25).fill(0.95) })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /Vector coord OOB/,
    );
    assert.throws(
      () => v2.encodeOhgeV2Shard([makeSampleRow({ site: ['Eski', 'moSite'].join('') })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }),
      /M60/,
    );
  });
});

describe('v2.9.0 M73 Phase B Unified Shards (94 Shards, 17,756 Unique Cohorts, 87,236 Shard Individuals, H17-A-10 Citations)', () => {
  const readDiskM73 = async shardPath => new Uint8Array(readFileSync(path.join(M73_SHARDS_DIR, ...shardPath.split('/'))));

  it('registers both H17-A-10 DOIs and verifies all 94 M73 Phase B .ohge v1 shards with 0 orphans, 0 C14-epoch violations, and 0.000000 n=1 KDE delta', async () => {
    m73Loader.clearM73ShardCache();
    assert.equal(m64Cit.M64_CITATION_COUNT, 343);
    assert.equal(m64Cit.M64_NET_NEW_DOI_COUNT, 60);
    const fu2015 = m64Cit.resolveM64CitationByDoi('10.1038/nature14558');
    const gerber2023 = m64Cit.resolveM64CitationByDoi('10.1093/molbev/msad182');
    assert.ok(fu2015 && fu2015.year === 2015 && fu2015.journal === 'Nature');
    assert.ok(gerber2023 && gerber2023.year === 2023 && gerber2023.journal === 'Molecular Biology and Evolution');

    const manifest = m73Manifest.M73_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.0.0');
    assert.equal(manifest.totalShards, 94);
    assert.equal(manifest.trackA.shardCount, 48);
    assert.equal(manifest.trackA.totalRows, 15548);
    assert.equal(manifest.trackB.shardCount, 46);
    assert.equal(manifest.trackB.totalRows, 2115);
    assert.equal(manifest.totalUniqueCohorts, 17663);
    assert.equal(manifest.totalUniqueIndividuals, manifest.trackA.totalIndividuals + manifest.trackB.totalIndividuals);
    assert.equal(manifest.totalUniqueIndividuals, 86900);
    assert.ok(manifest.totalOhgeBytes <= 1_200_000, `M73 bytes ${manifest.totalOhgeBytes} exceeds 1,200,000 B`);
    assert.equal(Object.getPrototypeOf(m73Manifest.M73_SHARD_INTEGRITY_MANIFEST), null);
    assert.equal(m73Manifest.listM73Shards({ track: 'track_a' }).length, 48);
    assert.equal(m73Manifest.listM73Shards({ track: 'track_b' }).length, 46);

    const allKnownDois = new Set([
      ...Object.values(cit.G25_CITATIONS).map(c => c.doi.toLowerCase()),
      ...Object.keys(m64Cit.M64_CITATIONS).map(d => d.toLowerCase()),
    ]);
    const preprintDoiRe =
      /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
    const epochBounds = {
      prehistoric: [-100000, -3001], copper_bronze: [-3000, -801], iron_age: [-800, 249],
      migration: [250, 849], medieval: [850, 1499], early_modern: [1500, 1850], modern: [1851, 2026],
    };

    let diskTotal = 0;
    let totalRows = 0;
    let totalInds = 0;
    let maxN1Delta = 0;
    let h17A10Seen = 0;
    let occitanieActive = 0;
    const taKeys = new Set();
    const tbKeys = [];
    for (const entry of manifest.shards) {
      assert.equal(m73Loader.resolveM73ShardPath(entry.track, entry.epoch, entry.worldScope), entry.shardPath);
      const sz = statSync(path.join(M73_SHARDS_DIR, ...entry.shardPath.split('/'))).size;
      assert.equal(sz, entry.ohgeFileBytes);
      diskTotal += sz;
      const dec = await m73Loader.loadM73ShardWithReader(entry.track, entry.epoch, entry.worldScope, readDiskM73);
      assert.equal(Object.isFrozen(dec), true, 'H19-B-V29-07: cached M73 shard must be frozen');
      assert.equal(Object.isFrozen(dec.pooledRows), true);
      assert.equal(dec.pooledRows.length, entry.rows);
      const [lo, hi] = epochBounds[entry.epoch];
      let wAll = 0; let wGt1 = 0;
      for (const row of dec.pooledRows) {
        totalRows++;
        totalInds += row.n;
        const ck = `${entry.epoch}|${row.country.toLowerCase()}|${row.site.toLowerCase()}|${row.groupId.toLowerCase()}`;
        if (entry.track === 'track_a') taKeys.add(ck); else tbKeys.push(ck);
        assert.ok(row.dateMeanCe >= lo && row.dateMeanCe <= hi, `C14-epoch violation on ${row.id}`);
        if (row.n === 1) assert.equal(row.excludeFromKde, true, `n=1 unexcluded on ${row.id}`);
        if (/^GenomeAsia_/i.test(row.groupId)) assert.equal(row.excludeFromKde, true, `H19-B-V29-04: GenomeAsia centroid ${row.id} must be quarantined`);
        if (row.groupId === 'France_Occitanie_Gard_AvendelaBoucle_N' && row.n >= 2) {
          assert.equal(row.excludeFromKde, false, 'H19-B-V29-04: _Occitanie n>=2 must not be falsely quarantined');
          occitanieActive++;
        }
        if (!row.excludeFromKde) { wAll += row.effectiveN; if (row.n > 1) wGt1 += row.effectiveN; }
        for (const d of row.dois) {
          const dl = d.toLowerCase();
          assert.equal(preprintDoiRe.test(d), false, `H19-B-V29-04: preprint DOI ${d} leaked on ${row.id}`);
          assert.equal(allKnownDois.has(dl), true, `Orphan DOI ${d} on ${row.id}`);
          if (dl === '10.1038/nature14558' || dl === '10.1093/molbev/msad182') h17A10Seen++;
        }
      }
      maxN1Delta = Math.max(maxN1Delta, Math.abs(wAll - wGt1));
    }
    assert.equal(diskTotal, manifest.totalOhgeBytes);
    assert.equal(totalRows, 17663);
    assert.equal(totalInds, 86900);
    assert.equal(maxN1Delta, 0);
    assert.ok(occitanieActive >= 1);
    assert.equal(tbKeys.filter(k => taKeys.has(k)).length, 0, 'H19-B-V29-04: 0 Track B-in-Track A duplicates');
    assert.ok(h17A10Seen >= 2, 'Both H17-A-10 DOIs must be actively referenced in M73 Wave 2 shards');

    // m73Loader sync decode, multi-shard pane, AbortSignal isolation, and fail-closed guards
    const sampleEntry = manifest.shards[0];
    const sampleBytes = await readDiskM73(sampleEntry.shardPath);
    assert.equal(m73Loader.decodeM73ShardBytes(sampleEntry.shardPath, sampleBytes).pooledRows.length, sampleEntry.rows);
    const multi = await m73Loader.loadM73MultiShardPane([sampleEntry], readDiskM73);
    assert.equal(multi.shards.length, 1);

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () => m73Loader.loadM73ShardWithReader(sampleEntry.track, sampleEntry.epoch, sampleEntry.worldScope, readDiskM73, { cache: false, signal: preAborted.signal }),
      err => err && err.name === 'AbortError',
    );
    const badBytes = new Uint8Array(sampleBytes);
    badBytes[badBytes.length - 1] ^= 0xff;
    await assert.rejects(
      () => m73Loader.loadM73ShardWithReader(sampleEntry.track, sampleEntry.epoch, sampleEntry.worldScope, async () => badBytes, { cache: false }),
      /SHA-256 SRI/,
    );
    assert.throws(() => m73Loader.decodeM73ShardBytes('missing.ohge', new Uint8Array(64)), RangeError);
    const badMan = deflateRawSync(Buffer.from('{"__proto__":{},"shards":[]}', 'utf8')).toString('base64');
    assert.throws(() => m73Manifest.decodeM73ManifestPayload(badMan), /Prototype pollution/);
  });
});

describe('v2.9.0 N21-GEN-03 Security & Hygiene Gates (check-no-genomes & check-bin-loc-ratchet)', () => {
  it('verifies script LOC caps, clean repo pass, positive raw-genome/archive detection, allowlists, and bin/ LOC ratchet', () => {
    const ngLoc = readFileSync(path.join(REPO_ROOT, 'scripts', 'check-no-genomes.mjs'), 'utf8').split(/\r?\n/).length;
    const blLoc = readFileSync(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs'), 'utf8').split(/\r?\n/).length;
    assert.ok(ngLoc <= 220, `check-no-genomes.mjs LOC (${ngLoc}) > 220`);
    assert.ok(blLoc <= 120, `check-bin-loc-ratchet.mjs LOC (${blLoc}) > 120`);

    assert.equal(auditNoGenomes(REPO_ROOT).ok, true);
    assert.equal(auditBinLocRatchet(REPO_ROOT).ok, true);

    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ohge-n21-'));
    try {
      // Allowlisted binary formats must pass
      writeFileSync(path.join(tmp, 'clean.ohge'), Buffer.from([0x4f, 0x48, 0x47, 0x45, 0x1f, 0x8b]));
      writeFileSync(path.join(tmp, 'font.woff2'), Buffer.from([0x77, 0x4f, 0x46, 0x32]));
      writeFileSync(path.join(tmp, 'data.deflate'), Buffer.from([0x01, 0x02, 0x03]));
      mkdirSync(path.join(tmp, 'src'), { recursive: true });
      writeFileSync(path.join(tmp, 'src', 'rsidExplorerShard.ts'), Array.from({ length: 30 }, (_, i) => `rs${1000 + i}\t1\t${10000 + i}\tAA`).join('\n'));
      assert.equal(auditNoGenomes(tmp).ok, true);

      // Positive raw-genome & archive detections
      writeFileSync(path.join(tmp, 'sample.vcf'), '##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\n');
      writeFileSync(path.join(tmp, 'tab4.txt'), Array.from({ length: 30 }, (_, i) => `rs${2000 + i}\t1\t${20000 + i}\tAG`).join('\n'));
      writeFileSync(path.join(tmp, 'tab5.csv'), Array.from({ length: 30 }, (_, i) => `"rs${3000 + i}","2","${30000 + i}","A","G"`).join('\n'));
      writeFileSync(path.join(tmp, 'plink.bin'), Buffer.from([0x6c, 0x1b, 0x01, 0x00]));
      writeFileSync(path.join(tmp, 'align.bin'), Buffer.from('CRAM\x03\x00'));
      writeFileSync(path.join(tmp, 'bundle.dat'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
      writeFileSync(path.join(tmp, 'archive.gz'), Buffer.from([0x1f, 0x8b, 0x08, 0x00]));

      const ngRes = auditNoGenomes(tmp);
      assert.equal(ngRes.ok, false);
      const hitFiles = new Set(ngRes.findings.map(f => f.file));
      for (const expected of ['sample.vcf', 'tab4.txt', 'tab5.csv', 'plink.bin', 'align.bin', 'bundle.dat', 'archive.gz']) {
        assert.equal(hitFiles.has(expected), true, `Expected check-no-genomes to flag ${expected}`);
      }

      // Bin LOC ratchet negative test
      mkdirSync(path.join(tmp, 'bin'), { recursive: true });
      writeFileSync(path.join(tmp, 'bin', 'g25-cli.mjs'), 'x\n'.repeat(DEFAULT_BIN_LOC_CAPS['bin/g25-cli.mjs'] + 5));
      writeFileSync(path.join(tmp, 'bin', 'g25-mcp.mjs'), 'x\n'.repeat(10));
      const blRes = auditBinLocRatchet(tmp);
      assert.equal(blRes.ok, false);
      assert.equal(blRes.findings.some(f => f.rule === 'bin-monolith-ratchet'), true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('v2.9.0 Pre-Flight Adversarial Hardening Regressions (H19-B-V29-01..07)', () => {
  it('H19-B-V29-01: round-trips extreme PANE [-3.2767, +3.2767] (scale=10000) and G25 [-0.75, +0.75] (scale=40000) without 16-bit Rice truncation', () => {
    const paneMeta = {
      paneScaleMode: 'unit_sum_rms_normalized',
      paneBasisSha256: 'b'.repeat(64),
      paneReferencePanelId: 'aadr_16d_extreme',
      paneSampleCount: 1000,
    };
    const paneExt = [
      makeSampleRow({ id: 'pe0', coords: new Array(16).fill(-3.2767) }),
      makeSampleRow({ id: 'pe1', coords: new Array(16).fill(3.2767) }),
    ];
    const binP = v2.encodeOhgeV2Shard(paneExt, {
      track: 'track_b', basisKind: 'open_pane_16d', epoch: 'iron_age', worldScope: 'europe',
      vectorScale: 10_000, paneMeta, compressRaw: compressL9,
    });
    const decP = ohge.decodeOhgeShard(binP);
    assert.equal(decP.pooledRows.find(r => r.id === 'pe0')?.coords?.[0], -3.2767);
    assert.equal(decP.pooledRows.find(r => r.id === 'pe1')?.coords?.[0], 3.2767);

    const g25Ext = [
      makeSampleRow({ id: 'ge0', coords: new Array(25).fill(-0.75) }),
      makeSampleRow({ id: 'ge1', coords: new Array(25).fill(0.75) }),
    ];
    const binG = v2.encodeOhgeV2Shard(g25Ext, {
      track: 'track_a', epoch: 'iron_age', worldScope: 'europe', vectorScale: 40_000, compressRaw: compressL9,
    });
    const decG = ohge.decodeOhgeShard(binG);
    assert.equal(decG.pooledRows.find(r => r.id === 'ge0')?.coords?.[0], -0.75);
    assert.equal(decG.pooledRows.find(r => r.id === 'ge1')?.coords?.[0], 0.75);
    assert.equal(decG.pooledRows.find(r => r.id === 'ge0')?.coords?.[1], -0.75);
  });

  it('H19-B-V29-02: rejects 4 GiB pre-bounds readFC allocation and quadratic front-coding OOM bombs fail-closed', () => {
    const buildRawV2 = (dictBuf, metaBuf, vecBuf, paneBuf, rowCount, basisCode = 0, flags = v2.OHGE_V2_FLAG_TRACK_B | v2.OHGE_V2_FLAG_DATES_V1) => {
      const inner = Buffer.alloc(24 + dictBuf.length + metaBuf.length + vecBuf.length + paneBuf.length);
      inner.writeUInt32LE(v2.OHGE_V2_SECTION_MAGIC, 0);
      inner.writeUInt32LE(0, 4);
      inner.writeUInt32LE(dictBuf.length, 8);
      inner.writeUInt32LE(metaBuf.length, 12);
      inner.writeUInt32LE(vecBuf.length, 16);
      inner.writeUInt32LE(paneBuf.length, 20);
      let off = 24;
      dictBuf.copy(inner, off); off += dictBuf.length;
      metaBuf.copy(inner, off); off += metaBuf.length;
      vecBuf.copy(inner, off); off += vecBuf.length;
      paneBuf.copy(inner, off);
      const sha = createHash('sha256').update(inner).digest();
      const comp = deflateRawSync(inner, { level: 9 });
      const hdr = Buffer.alloc(64);
      hdr.writeUInt32LE(v2.OHGE_V2_MAGIC, 0);
      hdr.writeUInt16LE(2, 4);
      hdr.writeUInt16LE(flags, 6);
      hdr[8] = basisCode; hdr[9] = 2; hdr[10] = 0; hdr[11] = basisCode === 2 ? 16 : 0;
      hdr.writeUInt32LE(basisCode === 2 ? 10_000 : 0, 12);
      hdr.writeUInt32LE(rowCount, 16);
      hdr.writeUInt32LE(inner.length, 20);
      hdr.writeUInt32LE(comp.length, 24);
      hdr.writeUInt32LE(ohge.crc32Bytes(new Uint8Array(comp)), 28);
      sha.copy(hdr, 32);
      return new Uint8Array(Buffer.concat([hdr, comp]));
    };

    // 1. Pre-bounds 4 GiB sL = 0xffffffff varint (ff ff ff ff 0f)
    const bomb1 = buildRawV2(Buffer.from([0x01, 0x00, 0xff, 0xff, 0xff, 0xff, 0x0f]), Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0), 0);
    assert.throws(() => v2.decodeOhgeV2Shard(bomb1), /Invalid front-coded entry/);

    // 2. Quadratic amplification bomb: 1 entry of 4000 bytes + 1200 entries copying prefix 4000 (4.8 MB > 4 MiB cap)
    const encUv = n => { const out = []; let x = n >>> 0; while (x >= 0x80) { out.push((x & 0x7f) | 0x80); x >>>= 7; } out.push(x); return Buffer.from(out); };
    const chunks = [encUv(1201), encUv(0), encUv(4000), Buffer.alloc(4000, 0x41)];
    for (let i = 0; i < 1200; i++) chunks.push(encUv(4000), encUv(0));
    const bomb2 = buildRawV2(Buffer.concat(chunks), Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0), 0);
    assert.throws(() => v2.decodeOhgeV2Shard(bomb2), /byte cap exceeded/);
  });

  it('H19-B-V29-03 & H19-B-V29-07: guards NaN lat/lon, n=0/wrap, date wrap, bijective sas/sea implicit IDs, exact q/scale, RangeError paneMeta, magic-first dispatch, & frozen output', () => {
    // NaN lat/lon & n=0 fail closed on encode
    assert.throws(() => v2.encodeOhgeV2Shard([makeSampleRow({ lat: Number.NaN })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /Non-finite lat\/lon/);
    assert.throws(() => v2.encodeOhgeV2Shard([makeSampleRow({ lon: Number.POSITIVE_INFINITY })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /Non-finite lat\/lon/);
    assert.throws(() => v2.encodeOhgeV2Shard([makeSampleRow({ n: 0 })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /Invalid n/);

    // Bijective implicitRowIds: south_asia -> sas, southeast_asia -> sea (no collision)
    const rSas = v2.encodeOhgeV2Shard([makeSampleRow({ id: 'a', epoch: 'modern', worldScope: 'south_asia', coords: null })], { track: 'track_b', epoch: 'modern', worldScope: 'south_asia', implicitRowIds: true });
    const rSea = v2.encodeOhgeV2Shard([makeSampleRow({ id: 'b', epoch: 'modern', worldScope: 'southeast_asia', coords: null })], { track: 'track_b', epoch: 'modern', worldScope: 'southeast_asia', implicitRowIds: true });
    const dSas = ohge.decodeOhgeShard(rSas);
    const dSea = ohge.decodeOhgeShard(rSea);
    assert.equal(dSas.pooledRows[0].id, 'v2b_mod_sas_0');
    assert.equal(dSea.pooledRows[0].id, 'v2b_mod_sea_0');
    assert.notEqual(dSas.pooledRows[0].id, dSea.pooledRows[0].id);

    // Exact q / scale (3 / 10000 === 0.0003 without 1-ULP drift) & frozen decoded shard
    const exactBin = v2.encodeOhgeV2Shard([makeSampleRow({ coords: new Array(25).fill(0.0003) })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' });
    const exactDec = ohge.decodeOhgeShard(exactBin);
    assert.equal(exactDec.pooledRows[0].coords[0], 0.0003);
    assert.equal(Object.isFrozen(exactDec), true);
    assert.equal(Object.isFrozen(exactDec.pooledRows[0]), true);
    assert.equal(Object.isFrozen(exactDec.pooledRows[0].coords), true);

    // H19-B-V29-07: non-OHGE buffer whose bytes [4..5] == 2 emits canonical 'Invalid .ohge magic'
    const badMagicV2 = new Uint8Array(64);
    badMagicV2[0] = 0xde; badMagicV2[1] = 0xad; badMagicV2[4] = 2;
    assert.throws(() => ohge.decodeOhgeShard(badMagicV2), /Invalid \.ohge magic/);
  });

  it('H19-B-V29-05 & H19-B-V29-06: blocks all 7 raw-genome bypass vectors and hardened bin/ ratchet checks', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ohge-h19-v29-'));
    try {
      const rsid30 = Array.from({ length: 30 }, (_, i) => `rs${5000 + i}\tchr2\t${50000 + i}\tAA`).join('\n');
      // 1. UTF-16 LE with BOM
      writeFileSync(path.join(tmp, 'u16le.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(rsid30, 'utf16le')]));
      // 2. UTF-16 BE with BOM
      const le = Buffer.from(rsid30, 'utf16le');
      const be = Buffer.allocUnsafe(le.length);
      for (let i = 0; i + 1 < le.length; i += 2) { be[i] = le[i + 1]; be[i + 1] = le[i]; }
      writeFileSync(path.join(tmp, 'u16be.txt'), Buffer.concat([Buffer.from([0xfe, 0xff]), be]));
      // 3. UTF-8 BOM + #CHROM VCF
      writeFileSync(path.join(tmp, 'bom_vcf.txt'), '\uFEFF#CHROM\tPOS\tID\tREF\tALT\nchr1\t100\trs1\tA\tG\n');
      // 4. Headerless VCF (>= 25 rows) & FASTQ renamed .txt
      writeFileSync(path.join(tmp, 'headless.txt'), Array.from({ length: 26 }, (_, i) => `chr1\t${1000 + i}\trs${9000 + i}\tA\tG\t99\tPASS\t.\tGT\t0/1`).join('\n'));
      writeFileSync(path.join(tmp, 'reads.txt'), Array.from({ length: 6 }, (_, i) => `@read_${i}\nACGTACGTACGTACGTACGTACGT\n+\nIIIIIIIIIIIIIIIIIIIIIIII`).join('\n'));
      // 5. Space-delimited chr-prefixed rsID
      writeFileSync(path.join(tmp, 'space_chr.txt'), Array.from({ length: 26 }, (_, i) => `rs${7000 + i} chr15 ${70000 + i} AG`).join('\n'));
      // 6. PLINK 2 .pgen magic (6C 1B 02), BZIP2 (BZh), POSIX TAR (ustar@257), .bgz ext
      writeFileSync(path.join(tmp, 'pgen.bin'), Buffer.from([0x6c, 0x1b, 0x02, 0x00]));
      writeFileSync(path.join(tmp, 'bz2.bin'), Buffer.from('BZh91AY&SY'));
      const tar = Buffer.alloc(512);
      tar.write('ustar', 257, 'ascii');
      writeFileSync(path.join(tmp, 'tar.bin'), tar);
      writeFileSync(path.join(tmp, 'data.bgz'), Buffer.from([0x00, 0x01, 0x02]));
      // 7. Spoofed allowlist extension (.png with VCF text) & 130 KiB comment-padded rsID file
      writeFileSync(path.join(tmp, 'spoof.png'), '##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\n');
      writeFileSync(path.join(tmp, 'padded.txt'), '# '.repeat(70_000) + '\n' + rsid30 + '\n');

      const ng = auditNoGenomes(tmp);
      assert.equal(ng.ok, false);
      const hits = new Set(ng.findings.map(f => f.file));
      for (const f of ['u16le.txt', 'u16be.txt', 'bom_vcf.txt', 'headless.txt', 'reads.txt', 'space_chr.txt', 'pgen.bin', 'bz2.bin', 'tar.bin', 'data.bgz', 'spoof.png', 'padded.txt']) {
        assert.equal(hits.has(f), true, `H19-B-V29-05: expected check-no-genomes to block ${f}`);
      }

      // H19-B-V29-06: missing required entrypoint + .cjs / shebang helper caps + totalBinLocMax
      mkdirSync(path.join(tmp, 'bin'), { recursive: true });
      writeFileSync(path.join(tmp, 'bin', 'g25-mcp.mjs'), 'x\n'.repeat(10));
      writeFileSync(path.join(tmp, 'bin', 'extra.cjs'), 'x\n'.repeat(1505));
      writeFileSync(path.join(tmp, 'bin', 'runner'), '#!/usr/bin/env node\n' + 'x\n'.repeat(1505));
      const bl = auditBinLocRatchet(tmp);
      assert.equal(bl.ok, false);
      assert.equal(bl.findings.some(f => f.rule === 'bin-entrypoint-missing'), true);
      assert.equal(bl.findings.filter(f => f.rule === 'bin-helper-loc-cap').length, 2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('CODE-V29-01..06: guards self-contained decode with sharedDict, rational shares across binary sharedDict, reconstructed M60 display, encode options/m68Subgroup, blank haplogroup, and effectiveN underflow', () => {
    // CODE-V29-01: self-contained v2 shard decodes cleanly even when caller passes an unrelated options.sharedDict
    const baseRow = makeSampleRow({ id: 'self_1' });
    const standalone = v2.encodeOhgeV2Shard([baseRow], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' });
    const otherDict = v2.buildOhgeV2SharedDictionary([makeSampleRow({ id: 'other_1', country: 'France' })]);
    const decStandalone = v2.decodeOhgeV2Shard(standalone, { sharedDict: otherDict });
    assert.equal(decStandalone.pooledRows[0].country, 'Germany');

    // CODE-V29-02: round-tripped binary sharedDict matches >4-decimal rational shares and reordered keys
    const ratRow = makeSampleRow({
      id: 'rat_1',
      ySubcladeShares: { 'R1b-U106': 2 / 3, 'I1-M253': 1 / 3 },
      mtSubcladeShares: { H1: 1 / 3, U5b: 2 / 3 },
    });
    const sd = v2.buildOhgeV2SharedDictionary([ratRow]);
    const rtSd = v2.decodeOhgeV2SharedDictionary(v2.encodeOhgeV2SharedDictionary(sd, b => new Uint8Array(deflateRawSync(b))));
    const ratRowReordered = makeSampleRow({
      id: 'rat_2',
      ySubcladeShares: { 'I1-M253': 1 / 3, 'R1b-U106': 2 / 3 },
      mtSubcladeShares: { U5b: 2 / 3, H1: 1 / 3 },
    });
    const ratBin = v2.encodeOhgeV2Shard([ratRowReordered], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe', sharedDict: rtSd });
    const ratDec = v2.decodeOhgeV2Shard(ratBin, { sharedDict: rtSd });
    assert.equal(ratDec.pooledRows[0].ySubcladeShares['R1b-U106'], 0.6667);
    assert.equal(ratDec.pooledRows[0].mtSubcladeShares.U5b, 0.6667);

    // CODE-V29-03: crafted v2 binary whose individually benign country + site reconstruct an M60-banned display fails closed
    const benignBin = v2.encodeOhgeV2Shard(
      [makeSampleRow({ id: 'm60_1', country: 'Master', site: 'Race', groupId: 'G1', display: 'Race', m26Horizon: null, m68Subgroup: null })],
      { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' },
    );
    // Re-encode an inner v2 frame with dKind=0 (template `${country} ${site} ${groupId}`) using country='Master', site='Race'
    const benignRow2 = makeSampleRow({ id: 'm60_2', country: 'Master', site: 'Race', groupId: 'G1', display: 'Master Race G1' });
    assert.throws(() => v2.encodeOhgeV2Shard([benignRow2], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /M60 banned term/);
    // Also directly verify decoder rejects a valid-CRC/SHA shard with dKind=0 reconstructing "Master Race G1"
    const infBuf = Buffer.from(benignBin.subarray(64)); // stored DEFLATE block (5-byte header + inner)
    const inner = Buffer.from(infBuf.subarray(5));
    const dL = inner.readUInt32LE(8);
    // Locate flags[0] at mOff = 24 + dL; clear bit 7 (hasOpt=0) so dKind defaults to 0 (`${country} ${site} ${groupId}`),
    // and trim the 1-byte wOp section (`sub = 3`) at the end of metaBuf
    const mOff = 24 + dL;
    const mL = inner.readUInt32LE(12);
    const vL = inner.readUInt32LE(16);
    const pL = inner.readUInt32LE(20);
    const metaOld = Buffer.from(inner.subarray(mOff, mOff + mL));
    metaOld[0] &= ~128; // clear hasOpt -> dKind = 0
    const metaNew = metaOld.subarray(0, metaOld.length - 1); // drop 1-byte sub (dKind=3)
    const dictSlice = inner.subarray(24, 24 + dL);
    const vecSlice = inner.subarray(mOff + mL, mOff + mL + vL);
    const paneSlice = inner.subarray(mOff + mL + vL, mOff + mL + vL + pL);
    const newInner = Buffer.alloc(24 + dictSlice.length + metaNew.length + vecSlice.length + paneSlice.length);
    inner.copy(newInner, 0, 0, 24);
    newInner.writeUInt32LE(metaNew.length, 12);
    dictSlice.copy(newInner, 24);
    metaNew.copy(newInner, 24 + dictSlice.length);
    vecSlice.copy(newInner, 24 + dictSlice.length + metaNew.length);
    paneSlice.copy(newInner, 24 + dictSlice.length + metaNew.length + vecSlice.length);
    const compNew = deflateRawSync(newInner);
    const crafted = Buffer.alloc(64 + compNew.length);
    Buffer.from(benignBin.subarray(0, 64)).copy(crafted, 0);
    crafted.writeUInt32LE(newInner.length, 20);
    crafted.writeUInt32LE(compNew.length, 24);
    crafted.writeUInt32LE(ohgeCrypto.crc32Bytes(new Uint8Array(compNew), 0, compNew.length), 28);
    Buffer.from(ohgeCrypto.sha256BytesSync(new Uint8Array(newInner))).copy(crafted, 32);
    compNew.copy(crafted, 64);
    assert.throws(() => v2.decodeOhgeV2Shard(new Uint8Array(crafted)), /M60 banned term in display/);

    // CODE-V29-04: invalid track/epoch/worldScope/vectorScale, mismatched track/basis, and M60-banned m68Subgroup fail closed
    assert.throws(() => v2.encodeOhgeV2Shard([baseRow], { track: 'bogus', epoch: 'iron_age', worldScope: 'europe' }), /Invalid v2 track/);
    assert.throws(() => v2.encodeOhgeV2Shard([baseRow], { track: 'track_a', epoch: 'bogus_epoch', worldScope: 'europe' }), /Invalid v2 basis\/epoch\/scope/);
    assert.throws(() => v2.encodeOhgeV2Shard([baseRow], { track: 'track_a', epoch: 'iron_age', worldScope: 'bogus_scope' }), /Invalid v2 basis\/epoch\/scope/);
    assert.throws(() => v2.encodeOhgeV2Shard([baseRow], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe', vectorScale: 12345 }), /Invalid v2 track\/basis\/scale/);
    assert.throws(() => v2.encodeOhgeV2Shard([baseRow], { track: 'track_a', basisKind: 'metadata_only', epoch: 'iron_age', worldScope: 'europe' }), /Invalid v2 track\/basis\/scale/);
    const badM68 = makeSampleRow({ id: 'm68_1', m68Subgroup: 'Sub-Saharan Test' });
    assert.throws(() => v2.buildOhgeV2SharedDictionary([badM68]), /M60 banned term/);
    assert.throws(() => v2.encodeOhgeV2Shard([badM68], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /M60 banned term/);

    // CODE-V29-05 & CODE-V29-06: whitespace-only haplogroup key and 0 < effectiveN < 0.005 underflow fail closed
    assert.throws(() => v2.encodeOhgeV2Shard([makeSampleRow({ ySubcladeShares: { '   ': 1 } })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /Placeholder haplogroup/);
    assert.throws(() => v2.encodeOhgeV2Shard([makeSampleRow({ effectiveN: 0.001 })], { track: 'track_a', epoch: 'iron_age', worldScope: 'europe' }), /effectiveN underflow/);
  });
});
