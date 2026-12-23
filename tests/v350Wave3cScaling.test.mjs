/**
 * Release v3.5.0 (`m89-5`) M89 Wave 3C Individual-Level & Multi-Archive Scaling Regression Suite.
 * Locks all 49 epoch-by-region coverage floors (all 7 epochs and all 7 macro-regions expanded),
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
  /^(?:L[0-6](?:[a-z0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|(?:HV|JT|CZ|pre-?HV|pre-?JT)(?:[0-9+\-*@'(_][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|[A-KM-Z](?:[0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,25})?)$/;
const BANNED_MT_RE =
  /^(?:rCRS|Hindet|H-?indet|indet|undetermined|unknown|other|na|n\/a|none|female|male|low|fail|pass)$/i;
const TRUNC_SITE_RE =
  /^(?:Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)$/;
const DOI_SLUG_RE = /\bs(?:415\d\d|41467|13059)-\d{3}-\d+/i;
const AADR_LIB_RE = /(?<![A-Za-z0-9])(s\d{4,6})(?=_(?:y\d+_)?e\d+(?:_l\d*)?|(?:\.[a-z]+)?(?:_t2)?$)/gi;
const CGG_RE = /cgg_\d_\d{5,6}/gi;
const NON_SAMPLE_SUFFIX_RE =
  /^(?:\d{2,5}(?:bp|bce|ce|ad|bc)|[pstov]\d+|(?:e|m|l)?(?:ba|ia|n|ca|ma|ha)|mlba|ppn[ab]?|whg|ehg|chg|shg|ane|lsa|hg|up|sg|ag|dg|ho|tw|o\d*)$/i;
const stripBinOnly = g => g.replace(/_t2(?=_|$)/gi, '').replace(/_p\d{2,5}B?CE/gi, '').replace(/_+$/, '');
const stripBin = g =>
  g
    .replace(/_(?:y\d+_)?e\d+(?:_l\d*)?/gi, '')
    .replace(/_b\d+e\d+l\d*(?=_|$)/gi, '')
    .replace(/_t2(?=_|$)/gi, '')
    .replace(/_(?:sg|wgs|wnonudg|noudg|mer|merge|c\d{4}_[ab]|lp\d+_\d+|ad_\d+|bc_\d+)(?=_|$)/gi, '')
    .replace(/_s\d+$/i, '')
    .replace(/_p\d{2,5}B?CE/gi, '')
    .replace(/_+$/, '');
const trailingSampleTok = g => {
  const s = stripBin(g);
  const cgg = /(?:^|_)(cgg_\d_\d{5,6})$/i.exec(s);
  if (cgg) return cgg[1].toLowerCase();
  const idx = s.lastIndexOf('_');
  if (idx <= 0) return null;
  const t = s.slice(idx + 1);
  if (NON_SAMPLE_SUFFIX_RE.test(t)) return null;
  if (
    /^[A-Za-z]{2,16}\d{1,9}(?:[A-Za-z]\d*)?$/.test(t) ||
    /^[A-Za-z]\d{2,9}$/.test(t) ||
    /^\d{2,4}[A-Za-z]{1,4}\d{2,6}$/.test(t)
  ) {
    return t.toLowerCase();
  }
  return null;
};
const baseNoSample = (g, n) => {
  const s = stripBin(g);
  if (n !== 1) return s.toLowerCase();
  const cgg = /^(.*)_cgg_\d_\d{5,6}$/i.exec(s);
  if (cgg) return cgg[1].toLowerCase();
  const t = trailingSampleTok(g);
  if (!t) return s.toLowerCase();
  return s.slice(0, s.length - t.length - 1).toLowerCase();
};
const hasSampleSuffix = r => r.n === 1 && baseNoSample(r.groupId, 1) !== stripBin(r.groupId).toLowerCase();
const isPlaceholderSite = r =>
  r.site.toLowerCase() === r.country.toLowerCase() ||
  r.site.toLowerCase() === r.groupId.replace(/_/g, ' ').toLowerCase();

// Strict 7x7 Wave 3C coverage floors (all 49 cells locked post-dedup)
const WAVE3C_7X7_FLOORS = Object.freeze({
  'prehistoric|europe': 3952,
  'prehistoric|mena': 604,
  'prehistoric|south_asia': 1,
  'prehistoric|east_asia': 763,
  'prehistoric|southeast_asia': 9,
  'prehistoric|sub_saharan_africa': 56,
  'prehistoric|americas': 168,
  'copper_bronze|europe': 4659,
  'copper_bronze|mena': 797,
  'copper_bronze|south_asia': 87,
  'copper_bronze|east_asia': 1664,
  'copper_bronze|southeast_asia': 39,
  'copper_bronze|sub_saharan_africa': 44,
  'copper_bronze|americas': 149,
  'iron_age|europe': 3540,
  'iron_age|mena': 540,
  'iron_age|south_asia': 101,
  'iron_age|east_asia': 990,
  'iron_age|southeast_asia': 70,
  'iron_age|sub_saharan_africa': 49,
  'iron_age|americas': 219,
  'migration|europe': 4746,
  'migration|mena': 187,
  'migration|south_asia': 39,
  'migration|east_asia': 351,
  'migration|southeast_asia': 112,
  'migration|sub_saharan_africa': 35,
  'migration|americas': 277,
  'medieval|europe': 3600,
  'medieval|mena': 175,
  'medieval|south_asia': 37,
  'medieval|east_asia': 335,
  'medieval|southeast_asia': 112,
  'medieval|sub_saharan_africa': 108,
  'medieval|americas': 1000,
  'early_modern|europe': 330,
  'early_modern|mena': 25,
  'early_modern|south_asia': 19,
  'early_modern|east_asia': 237,
  'early_modern|southeast_asia': 107,
  'early_modern|sub_saharan_africa': 101,
  'early_modern|americas': 199,
  'modern|europe': 1481,
  'modern|mena': 1154,
  'modern|south_asia': 1076,
  'modern|east_asia': 710,
  'modern|southeast_asia': 250,
  'modern|sub_saharan_africa': 633,
  'modern|americas': 186,
});

describe('v3.5.0 m89-5: M89 Wave 3C 7x7 Epoch-by-Region Scaling, Compression Curve, and Zero-Anomaly Contract', () => {
  it('enforces all 49 epoch-by-region Wave 3C floors, compact <= 1,850,000 B payload (< 43 B/cohort), and zero anomalies', () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.5.0');
    assert.equal(manifest.deliveryTier, 'wave3c_ohge_v2_pooled');
    assert.equal(manifest.totalShards, 96);
    assert.equal(manifest.totalUniqueCohorts, 36123);
    assert.equal(manifest.totalUniqueIndividuals, 108203);
    assert.ok(manifest.totalOhgeBytes <= 1_850_000, `Payload ${manifest.totalOhgeBytes} exceeds 1,850,000 B`);
    assert.ok(
      manifest.totalOhgeBytes / manifest.totalUniqueCohorts < 43.0,
      `Bytes/cohort ${(manifest.totalOhgeBytes / manifest.totalUniqueCohorts).toFixed(2)} >= 43.0`,
    );
    assert.ok(manifest.vectorRmse25d <= 0.00015, `25D RMSE ${manifest.vectorRmse25d} > 0.00015`);

    const dictBytes = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
    const sharedDict = m89Loader.decodeM89SharedDictBytes(dictBytes);

    // CODE-V350-R2-01: full PhyloTree Build 17 validation (zero numeric/banned keys, preserve macro-haplogroup I, +, @, *)
    let hasMtPlus = false;
    let hasMtAt = false;
    for (const sh of sharedDict.mtShares) {
      for (const k of Object.keys(sh)) {
        assert.equal(/^[0-9.+\-]/.test(k) || /\dE[-+]\d/i.test(k), false, `Numeric mtDNA key "${k}" in sharedDict`);
        assert.equal(BANNED_MT_RE.test(k), false, `Banned mtDNA token "${k}" in sharedDict`);
        assert.equal(VALID_MT_RE.test(k), true, `Invalid PhyloTree mtDNA key "${k}" in sharedDict`);
        if (k.includes('+')) hasMtPlus = true;
        if (k.includes('@')) hasMtAt = true;
      }
    }
    assert.equal(hasMtPlus, true, 'Expected PhyloTree + mutation mtDNA subclades preserved (e.g. H+152)');
    assert.equal(hasMtAt, true, 'Expected PhyloTree @ back-mutation mtDNA subclades preserved (e.g. U5a1+@16192)');

    let diskBytes = statSync(path.join(M89_DIR, 'shared-dict.ohge')).size;
    let kdeActiveCount = 0;
    let mtIRows = 0;
    let subStrataRows = 0;
    let structuralUnpooledCount = 0;
    const cellCounts = Object.create(null);
    const seenIds = new Set();
    const seenCgg = new Set();
    const seenAadrLib = new Set();
    const taVecs = new Set();
    const taN1ByKey = new Map();
    const tbN1Rows = [];
    const taN1ByBase = new Map();
    const tbN1BaseRows = [];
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
      const shardSeenN1 = new Map();
      const shardSufN1ByBase = new Map();
      const shardUnpooled = new Map();

      for (const r of dec.pooledRows) {
        const ck = `${entry.epoch}|${entry.worldScope}`;
        cellCounts[ck] = (cellCounts[ck] ?? 0) + 1;

        assert.equal(seenIds.has(r.id), false, `Duplicate ID ${r.id}`);
        seenIds.add(r.id);

        if (/_s\d+$/i.test(r.groupId)) subStrataRows++;
        if (r.mtSubcladeShares && Object.keys(r.mtSubcladeShares).some(k => /^I(?:$|[0-9a-z'+*@_-])/.test(k))) {
          mtIRows++;
        }
        assert.equal(DOI_SLUG_RE.test(`${r.site} ${r.groupId} ${r.display}`), false, `Raw DOI slug in ${r.id}`);
        assert.equal(TRUNC_SITE_RE.test(r.site), false, `3-char truncated site "${r.site}" on ${r.id}`);
        AADR_LIB_RE.lastIndex = 0;
        const rowAadr = new Set();
        let aadrLibM;
        while ((aadrLibM = AADR_LIB_RE.exec(r.groupId)) !== null) {
          rowAadr.add(`${r.country.toLowerCase()}|${aadrLibM[1].toLowerCase()}`);
        }
        for (const lk of rowAadr) {
          assert.equal(seenAadrLib.has(lk), false, `Duplicate AADR multi-extract/library s-ID ${lk} on ${r.id}`);
          seenAadrLib.add(lk);
        }

        // CODE-V350-02: zero CGG_2_xxxxxx duplicates across all 96 shards
        CGG_RE.lastIndex = 0;
        const rowCgg = new Set();
        let cm;
        while ((cm = CGG_RE.exec(`${r.groupId} ${r.display}`)) !== null) rowCgg.add(cm[0].toLowerCase());
        for (const t of rowCgg) {
          assert.equal(seenCgg.has(t), false, `Duplicate CGG sample ID ${t} on ${r.id}`);
          seenCgg.add(t);
        }

        // CODE-V350-R2-02/03 & R3-02: zero bin-renamed cohort pairs (preserving _sK) & zero placeholder+proximity / unsuffixed-vs-suffixed n=1 duplicates
        const sgOnly = stripBinOnly(r.groupId).toLowerCase();
        const sg = stripBin(r.groupId).toLowerCase();
        const bk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${sgOnly}|${r.dateMeanCe}|${r.n}|${r.primaryDoi}`;
        assert.equal(shardSeenBin.has(bk), false, `Bin-renamed duplicate cohort on ${r.id}: ${r.groupId}`);
        shardSeenBin.add(bk);
        if (r.n === 1) {
          const nk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${sg}`;
          const prevList = shardSeenN1.get(nk);
          if (prevList) {
            for (const p of prevList) {
              const dup =
                (isPlaceholderSite(r) || isPlaceholderSite(p)) &&
                Math.abs(p.lat - r.lat) <= 0.05 &&
                Math.abs(p.lon - r.lon) <= 0.05;
              assert.equal(dup, false, `Placeholder-site proximity n=1 duplicate on ${r.id}: ${r.groupId}`);
            }
            prevList.push(r);
          } else {
            shardSeenN1.set(nk, [r]);
          }
          const nbk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${baseNoSample(r.groupId, 1)}`;
          if (hasSampleSuffix(r)) {
            let sl = shardSufN1ByBase.get(nbk);
            if (!sl) { sl = []; shardSufN1ByBase.set(nbk, sl); }
            sl.push(r);
          }
          if (entry.track === 'track_a') {
            let lst = taN1ByKey.get(nk);
            if (!lst) { lst = []; taN1ByKey.set(nk, lst); }
            lst.push(r);
            let bl = taN1ByBase.get(nbk);
            if (!bl) { bl = []; taN1ByBase.set(nbk, bl); }
            bl.push(r);
          } else {
            tbN1Rows.push([nk, r]);
            tbN1BaseRows.push([nbk, r]);
          }
        }
        if (
          entry.epoch !== 'modern' &&
          (hasSampleSuffix(r) || /_s\d+$/i.test(r.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(r.groupId))
        ) {
          structuralUnpooledCount++;
          const b = baseNoSample(r.groupId, r.n);
          const uk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${b}|${r.primaryDoi}`;
          let arr = shardUnpooled.get(uk);
          if (!arr) { arr = []; shardUnpooled.set(uk, arr); }
          arr.push(r.dateMeanCe);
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

      // CODE-V350-R3-01 & R3-02: structural non-vacuous check for legacy ancient pools & unsuffixed n=1 overlaps
      for (const r of dec.pooledRows) {
        if (entry.epoch !== 'modern' && r.n >= 6 && !/_s\d+$/i.test(r.groupId) && !/_p\d*(?:25|50|75)B?CE/i.test(r.groupId)) {
          const sg = stripBin(r.groupId).toLowerCase();
          const uk = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${sg}|${r.primaryDoi}`;
          const ds = shardUnpooled.get(uk);
          assert.equal(
            Boolean(ds && ds.some(d => Math.abs(d - r.dateMeanCe) <= 150)),
            false,
            `Legacy pooled row ${r.id} (${r.groupId}) overlaps Wave 3C unpooled rows`,
          );
        }
        if (r.n === 1 && !hasSampleSuffix(r)) {
          const nbk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${stripBin(r.groupId).toLowerCase()}`;
          const hs = shardSufN1ByBase.get(nbk);
          if (hs) {
            for (const h of hs) {
              const dup =
                (isPlaceholderSite(r) || isPlaceholderSite(h) || h.site.toLowerCase() === r.site.toLowerCase()) &&
                Math.abs(h.lat - r.lat) <= 0.05 &&
                Math.abs(h.lon - r.lon) <= 0.05;
              assert.equal(dup, false, `Within-track unsuffixed-vs-suffixed n=1 duplicate ${r.id} (${r.groupId}) vs ${h.groupId}`);
            }
          }
        }
      }
      assert.equal(Math.abs(activeAll - activeValid), 0, `Non-zero KDE delta on ${entry.shardPath}`);
    }

    for (const [nk, tbRow] of tbN1Rows) {
      const taHits = taN1ByKey.get(nk);
      if (taHits) {
        for (const p of taHits) {
          const dup =
            (isPlaceholderSite(tbRow) || isPlaceholderSite(p) || p.site.toLowerCase() === tbRow.site.toLowerCase()) &&
            Math.abs(p.lat - tbRow.lat) <= 0.05 &&
            Math.abs(p.lon - tbRow.lon) <= 0.05;
          assert.equal(dup, false, `Cross-track proximity n=1 duplicate ${tbRow.id}: ${nk}`);
        }
      }
    }
    for (const [nbk, tbRow] of tbN1BaseRows) {
      const taHits = taN1ByBase.get(nbk);
      if (taHits) {
        for (const p of taHits) {
          const dup =
            hasSampleSuffix(tbRow) !== hasSampleSuffix(p) &&
            (isPlaceholderSite(tbRow) || isPlaceholderSite(p) || p.site.toLowerCase() === tbRow.site.toLowerCase()) &&
            Math.abs(p.lat - tbRow.lat) <= 0.05 &&
            Math.abs(p.lon - tbRow.lon) <= 0.05;
          assert.equal(dup, false, `Cross-track unsuffixed-vs-suffixed n=1 duplicate ${tbRow.id} (${tbRow.groupId}) vs ${p.groupId}`);
        }
      }
    }

    assert.equal(diskBytes, manifest.totalOhgeBytes);
    assert.equal(usedDois.size, 430);
    assert.ok(kdeActiveCount >= 4934, `Expected >= 4,934 KDE-active cohorts (>= v3.4.2), got ${kdeActiveCount}`);
    assert.ok(mtIRows >= 260, `Expected >= 260 mtDNA macro-haplogroup I cohorts, got ${mtIRows}`);
    assert.ok(subStrataRows >= 700, `Expected >= 700 disjoint _sK sub-strata preserved, got ${subStrataRows}`);
    assert.ok(
      structuralUnpooledCount >= 10000,
      `Expected >= 10,000 structurally indexed unpooled rows (non-vacuous overlap gate), got ${structuralUnpooledCount}`,
    );
    for (const [cell, minCnt] of Object.entries(WAVE3C_7X7_FLOORS)) {
      const got = cellCounts[cell] ?? 0;
      assert.ok(got >= minCnt, `Wave 3C 7x7 floor failed on ${cell}: got ${got} < ${minCnt}`);
    }
  });
});
