/**
 * Release v3.5.0 (`m89-5`) M89 Wave 3C Individual-Level & Multi-Archive Scaling Regression Suite.
 * Locks the full 7x7 epoch-by-region coverage floors (all 49 cells >= v3.4.2 baseline),
 * exact cohort/individual/DOI totals, `.ohge v2` compression efficiency (<= 1,850,000 B, < 43 B/cohort),
 * 25D quantization RMSE <= 0.00015, exact 0.000000 KDE delta, and zero-anomaly invariants.
 */

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const m89Manifest = await imp('m89Manifest.js');
const m89Citations = await imp('m89Citations.js');
const m89Loader = await imp('m89Loader.js');
const haplo = await imp('haplogroups.js');
const ohge = await imp('ohgeDecode.js');

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const RAW_ISOGG_RE = /^[A-Z]\d[a-z]\d[a-z]\d|~|\?|\*$/;
const DOUBLED_WORD_RE = /^([A-Z][a-z]+)\s+\1\b/;
const TRUNC_DISPLAY_RE =
  /^(?:Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)\s/;
const CANONICAL_NON_OTHER_Y = new Set(
  haplo.HAPLOGROUP_SUBCLADE_KEY.map(k => k.id).filter(id => id !== 'Other'),
);
const CANONICAL_EPOCH_BOUNDS = Object.freeze({
  prehistoric: [-100000, -3001],
  copper_bronze: [-3000, -801],
  iron_age: [-800, 249],
  migration: [250, 849],
  medieval: [850, 1499],
  early_modern: [1500, 1850],
  modern: [1851, 2026],
});

const VALID_MT_RE =
  /^(?:L[0-6]|HV|JT|CZ|pre-?HV|pre-?JT|[A-HJ-NP-Z])(?:[0-9][0-9a-zA-Z'()+._/-]{0,20}|[a-z][0-9a-zA-Z'()+._/-]{0,18})?$/;
const BANNED_MT_RE =
  /^(?:rCRS|Hindet|H-?indet|indet|undetermined|unknown|other|na|n\/a|none|female|male|low|fail|pass)$/i;
const CGG_RE = /cgg_\d_\d{5,6}/gi;
const stripBin = g => g.replace(/_t2$/i, '').replace(/_s\d+$/i, '').replace(/_p\d{2,5}B?CE/gi, '').replace(/_+$/, '');

// Strict 7x7 Wave 3C coverage floors (all 49 cells locked post-dedup)
const WAVE3C_7X7_FLOORS = Object.freeze({
  'prehistoric|europe': 4240,
  'prehistoric|mena': 645,
  'prehistoric|south_asia': 1,
  'prehistoric|east_asia': 805,
  'prehistoric|southeast_asia': 9,
  'prehistoric|sub_saharan_africa': 60,
  'prehistoric|americas': 170,
  'copper_bronze|europe': 4820,
  'copper_bronze|mena': 815,
  'copper_bronze|south_asia': 83,
  'copper_bronze|east_asia': 1705,
  'copper_bronze|southeast_asia': 40,
  'copper_bronze|sub_saharan_africa': 45,
  'copper_bronze|americas': 180,
  'iron_age|europe': 3590,
  'iron_age|mena': 555,
  'iron_age|south_asia': 103,
  'iron_age|east_asia': 1010,
  'iron_age|southeast_asia': 75,
  'iron_age|sub_saharan_africa': 52,
  'iron_age|americas': 235,
  'migration|europe': 4725,
  'migration|mena': 191,
  'migration|south_asia': 38,
  'migration|east_asia': 355,
  'migration|southeast_asia': 125,
  'migration|sub_saharan_africa': 35,
  'migration|americas': 290,
  'medieval|europe': 3570,
  'medieval|mena': 176,
  'medieval|south_asia': 37,
  'medieval|east_asia': 338,
  'medieval|southeast_asia': 113,
  'medieval|sub_saharan_africa': 120,
  'medieval|americas': 1035,
  'early_modern|europe': 328,
  'early_modern|mena': 25,
  'early_modern|south_asia': 19,
  'early_modern|east_asia': 242,
  'early_modern|southeast_asia': 106,
  'early_modern|sub_saharan_africa': 112,
  'early_modern|americas': 214,
  'modern|europe': 1485,
  'modern|mena': 1155,
  'modern|south_asia': 1075,
  'modern|east_asia': 713,
  'modern|southeast_asia': 253,
  'modern|sub_saharan_africa': 633,
  'modern|americas': 186,
});

describe('v3.5.0 m89-5: M89 Wave 3C 7x7 Epoch-by-Region Scaling, Compression Curve, and Zero-Anomaly Contract', () => {
  it('enforces all 49 epoch-by-region Wave 3C floors, compact <= 1,850,000 B payload (< 43 B/cohort), and zero anomalies', () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.5.0');
    assert.equal(manifest.deliveryTier, 'wave3c_ohge_v2_pooled');
    assert.equal(manifest.totalShards, 96);
    assert.equal(manifest.totalUniqueCohorts, 36983);
    assert.equal(manifest.totalUniqueIndividuals, 108026);
    assert.ok(manifest.totalOhgeBytes <= 1_850_000, `Payload ${manifest.totalOhgeBytes} exceeds 1,850,000 B`);
    assert.ok(
      manifest.totalOhgeBytes / manifest.totalUniqueCohorts < 43.0,
      `Bytes/cohort ${(manifest.totalOhgeBytes / manifest.totalUniqueCohorts).toFixed(2)} >= 43.0`,
    );
    assert.ok(manifest.vectorRmse25d <= 0.00015, `25D RMSE ${manifest.vectorRmse25d} > 0.00015`);

    const dictBytes = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
    const sharedDict = m89Loader.decodeM89SharedDictBytes(dictBytes);

    // CODE-V350-03: zero numeric coverage floats or invalid mtDNA tokens in shared-dict.ohge
    for (const sh of sharedDict.mtShares) {
      for (const k of Object.keys(sh)) {
        assert.equal(/^[0-9.+\-]/.test(k) || /\dE[-+]\d/i.test(k), false, `Numeric mtDNA key "${k}" in sharedDict`);
        assert.equal(BANNED_MT_RE.test(k), false, `Banned mtDNA token "${k}" in sharedDict`);
        assert.equal(VALID_MT_RE.test(k), true, `Invalid PhyloTree mtDNA key "${k}" in sharedDict`);
      }
    }

    let diskBytes = statSync(path.join(M89_DIR, 'shared-dict.ohge')).size;
    let kdeActiveCount = 0;
    const cellCounts = Object.create(null);
    const seenIds = new Set();
    const seenCgg = new Set();
    const taVecs = new Set();
    const taN1Keys = new Set();
    const tbN1Keys = [];
    const usedDois = new Set();

    for (const entry of manifest.shards) {
      const shardFile = path.join(M89_DIR, ...entry.shardPath.split('/'));
      const raw = new Uint8Array(readFileSync(shardFile));
      diskBytes += raw.length;
      const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
      const bounds = CANONICAL_EPOCH_BOUNDS[entry.epoch];
      let activeAll = 0;
      let activeValid = 0;
      const shardSeenBin = new Set();
      const shardSeenN1 = new Set();
      const shardUnpooled = new Map();

      for (const r of dec.pooledRows) {
        const ck = `${entry.epoch}|${entry.worldScope}`;
        cellCounts[ck] = (cellCounts[ck] ?? 0) + 1;

        assert.equal(seenIds.has(r.id), false, `Duplicate ID ${r.id}`);
        seenIds.add(r.id);

        // CODE-V350-02: zero CGG_2_xxxxxx duplicates across all 96 shards
        CGG_RE.lastIndex = 0;
        const rowCgg = new Set();
        let cm;
        while ((cm = CGG_RE.exec(`${r.groupId} ${r.display}`)) !== null) rowCgg.add(cm[0].toLowerCase());
        for (const t of rowCgg) {
          assert.equal(seenCgg.has(t), false, `Duplicate CGG sample ID ${t} on ${r.id}`);
          seenCgg.add(t);
        }

        // CODE-V350-01 & CODE-V350-02: zero bin-renamed cohort pairs and zero n=1 site-variant duplicates
        const sg = stripBin(r.groupId).toLowerCase();
        const bk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${sg}|${r.dateMeanCe}|${r.n}|${r.primaryDoi}`;
        assert.equal(shardSeenBin.has(bk), false, `Bin-renamed duplicate cohort on ${r.id}: ${r.groupId}`);
        shardSeenBin.add(bk);
        if (r.n === 1) {
          const nk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${sg}`;
          assert.equal(shardSeenN1.has(nk), false, `n=1 site-variant duplicate on ${r.id}: ${r.groupId}`);
          shardSeenN1.add(nk);
          if (entry.track === 'track_a') taN1Keys.add(nk);
          else tbN1Keys.push([r.id, nk]);
        }
        if (entry.epoch !== 'modern' && (r.n === 1 || /_s\d+$/i.test(r.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(r.groupId))) {
          const lastUs = sg.lastIndexOf('_');
          const bases = r.n === 1 && lastUs > 0 ? [sg, sg.slice(0, lastUs)] : [sg];
          for (const b of bases) {
            const uk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${b}|${r.primaryDoi}`;
            let arr = shardUnpooled.get(uk);
            if (!arr) { arr = []; shardUnpooled.set(uk, arr); }
            arr.push(r.dateMeanCe);
          }
        }

        assert.equal(r.country.length <= 3, false, `Truncated country ${r.country} on ${r.id}`);
        assert.equal(TRUNC_DISPLAY_RE.test(r.display), false, `Truncated display prefix on ${r.id}: ${r.display}`);
        assert.equal(DOUBLED_WORD_RE.test(r.display), false, `Doubled prefix on ${r.id}: ${r.display}`);
        assert.equal(r.display.startsWith(`${r.country} ${r.country} `), false, `Doubled country prefix on ${r.id}`);
        assert.ok(r.dateMeanCe >= bounds[0] && r.dateMeanCe <= bounds[1], `Date ${r.dateMeanCe} OOB for ${entry.epoch} on ${r.id}`);

        if (entry.track === 'track_a') {
          assert.ok(Array.isArray(r.coords) && r.coords.length === 25);
          const vk = r.coords.map(c => Math.round(c * 10000)).join(',');
          assert.equal(taVecs.has(vk), false, `Duplicate quantized 25D vector on ${r.id}`);
          taVecs.add(vk);
        } else {
          assert.equal(r.coords, null);
        }

        if (r.ySubcladeShares) {
          const ks = Object.keys(r.ySubcladeShares);
          for (const k of ks) {
            assert.equal(RAW_ISOGG_RE.test(k), false, `Raw ISOGG key ${k} on ${r.id}`);
            assert.equal(CANONICAL_NON_OTHER_Y.has(k), true, `Non-canonical Y key ${k} on ${r.id}`);
          }
          if (entry.epoch === 'modern' && r.n >= 5 && ks.length === 1) {
            assert.fail(`Modern single-clade Y spike on ${r.id}`);
          }
        }

        // CODE-V350-05: explicit non-tautological KDE quarantine invariant
        if (r.n < 3 || r.effectiveN < 3.0 || r.isOutlier || r.isMinorityDiasporaEnclave) {
          assert.equal(r.excludeFromKde, true, `Row ${r.id} must be excludeFromKde=true`);
        }
        if (!r.excludeFromKde) {
          kdeActiveCount++;
          activeAll += r.effectiveN;
          if (r.n >= 3 && r.effectiveN >= 3.0 && !r.isOutlier && !r.isMinorityDiasporaEnclave) {
            activeValid += r.effectiveN;
          }
        }

        for (const d of r.dois) {
          assert.equal(PREPRINT_DOI_RE.test(d), false, `Preprint DOI ${d}`);
          assert.equal(ohge.EMBARGOED_DOI_SET.has(d), false, `Embargoed DOI ${d}`);
          assert.ok(m89Citations.resolveM89CitationByDoi(d), `Orphan DOI ${d}`);
          usedDois.add(d);
        }
      }

      // CODE-V350-01: zero legacy ancient pooled cohorts overlapping Wave 3C unpooled rows at the same cemetery
      for (const r of dec.pooledRows) {
        if (entry.epoch !== 'modern' && r.n >= 2 && !/_s\d+$/i.test(r.groupId) && !/_p\d*(?:25|50|75)B?CE/i.test(r.groupId)) {
          const sg = stripBin(r.groupId).toLowerCase();
          const uk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${sg}|${r.primaryDoi}`;
          const ds = shardUnpooled.get(uk);
          assert.equal(
            Boolean(ds && ds.some(d => Math.abs(d - r.dateMeanCe) <= 150)),
            false,
            `Legacy pooled row ${r.id} (${r.groupId}) overlaps Wave 3C unpooled rows`,
          );
        }
      }
      assert.equal(Math.abs(activeAll - activeValid), 0, `Non-zero KDE delta on ${entry.shardPath}`);
    }

    for (const [tbId, nk] of tbN1Keys) {
      assert.equal(taN1Keys.has(nk), false, `Cross-track n=1 duplicate ${tbId}: ${nk}`);
    }

    assert.equal(diskBytes, manifest.totalOhgeBytes);
    assert.equal(usedDois.size, 432);
    assert.ok(kdeActiveCount >= 4600, `Expected >= 4,600 KDE-active cohorts, got ${kdeActiveCount}`);
    for (const [cell, minCnt] of Object.entries(WAVE3C_7X7_FLOORS)) {
      const got = cellCounts[cell] ?? 0;
      assert.ok(got >= minCnt, `Wave 3C 7x7 floor failed on ${cell}: got ${got} < ${minCnt}`);
    }
  });
});
