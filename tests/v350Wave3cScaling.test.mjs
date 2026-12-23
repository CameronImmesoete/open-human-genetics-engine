/**
 * Release v3.5.0 (`m89-5`) M89 Wave 3C Individual-Level & Multi-Archive Scaling Regression Suite.
 * Locks all 49 epoch-by-region coverage floors (all 6 ancient/early-modern epochs and 6/7 macro-regions expanded after purging 1-LSB clones),
 * exact cohort/individual/DOI totals, `.ohge v2` compression efficiency (<= 1,850,000 B, < 45 B/cohort),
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
const AADR_LIB_RE =
  /(?<![A-Za-z0-9])(s\d{4,6})(?=_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)|(?:\.[a-z]+)?(?:_p\d{1,5}B?CE)?(?:_t2)?(?:_|$))/gi;
const CGG_RE = /(?<![A-Za-z0-9])cgg(?:_\d_)?(\d{5,6})(?![A-Za-z0-9])/gi;
const GLOBAL_ACC_RE =
  /^(?:i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|cgg\d{5,6}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})$/i;
const canonCgg = t => {
  const m = /^cgg_\d_(\d{5,6})$/i.exec(t);
  return m ? `cgg${m[1]}` : t.toLowerCase();
};
const NON_SAMPLE_SUFFIX_RE =
  /^(?:\d{2,5}(?:bp|bce|ce|ad|bc)|[pstov]\d{1,2}|(?:e|m|l)?(?:ba|ia|n|ca|ma|ha)|mlba|ppn[ab]?|whg|ehg|chg|shg|ane|lsa|hg|up|sg|ag|dg|ho|tw|o\d{1,2}|w5|mnt)$/i;
const normSite = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const stripLib = g => {
  let s = String(g)
    .replace(/\.(?:ag|sg|dg|ho|wga)(?=_|$)/gi, '')
    .replace(/(^|_)([A-Za-z]{2,8})(\d{3,6})_(?:\2\d{3,6}|0\d{2})(?=_|$)/gi, (m, pfx, alpha, num, offset, full) => {
      const ctx = full.slice(Math.max(0, offset - 3), offset + pfx.length).toLowerCase();
      if (ctx.endsWith('to_') || ctx === 'to_') return m;
      return `${pfx}${alpha}${num}`;
    });
  let prev;
  do {
    prev = s;
    s = s
      .replace(/_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)/gi, '')
      .replace(/_b\d+e\d+l\d*(?=_|$)/gi, '')
      .replace(/_(?:ss_)?mnt?(?=_|$)/gi, '')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-f]0\d{3}(?:_[abtp])?(?=_|$)/gi, '$1$2')
      .replace(/_ss_a\d+(?=_|$)/gi, '')
      .replace(/_tf\d+_\d+_[a-z](?=_|$)/gi, '')
      .replace(/_bam_(?:bc?|fixe?d?|sort(?:ed)?)(?=_|$)/gi, '')
      .replace(/_sorted_b(?=_|$)/gi, '')
      .replace(/_minus_sg?(?=_|$)/gi, '')
      .replace(/_b_c(?=_|$)/gi, '')
      .replace(/_(?:new_)?v2(?=_|$)/gi, '')
      .replace(
        /_(?:pmd|merg(?:ed|e_b|e)?|wnon?(?:udg?|u)?|wn|nonudg|noudg|udg|snpca|snpa|all_dat|publishe(?:d(?:_all)?)?|enhance|t2|w5|sg|wgs|ag|mix|new|renamed|sweden|cov?|c\d{4}_[ab]|lp\d+_\d+|ad_\d+|bc(?:_\d+)?)(?=_|$)/gi,
        '',
      )
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[kodbca](?=_|$)/gi, '$1$2')
      .replace(/_+$/, '');
  } while (s !== prev);
  return s;
};
const stripBinOnly = g => g.replace(/_t2(?=_|$)/gi, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, '');
const stripBin = g => {
  let s = stripLib(g);
  let prev;
  do {
    prev = s;
    s = stripLib(s.replace(/_s[1-9]\d?$/i, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, ''));
  } while (s !== prev);
  return s;
};
const trailingSampleTok = g => {
  const s = stripBin(g);
  const cgg = /(?:^|_)(cgg_\d_\d{5,6})$/i.exec(s);
  if (cgg) return canonCgg(cgg[1]);
  const studyTok = /(?:^|_)([A-Za-z]{2,8}\d{2,5}_(?:saag|i))$/i.exec(s);
  if (studyTok) return studyTok[1].toLowerCase();
  const rep1 = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
  if (rep1 && rep1[1].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1[1])) return rep1[1].toLowerCase();
  const usSub = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6}_\d{1,3}(?:_[A-Za-z])?)$/i.exec(s);
  if (usSub && !NON_SAMPLE_SUFFIX_RE.test(usSub[1])) return usSub[1].toLowerCase();
  const idx = s.lastIndexOf('_');
  const t = idx < 0 ? s : s.slice(idx + 1);
  if (!t || NON_SAMPLE_SUFFIX_RE.test(t)) return null;
  if (
    /^[A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,12}$/.test(t) ||
    /^[A-Za-z]\d{2,9}$/.test(t) ||
    /^\d{2,4}[A-Za-z]{1,4}\d{2,6}$/.test(t)
  ) {
    return canonCgg(t);
  }
  return null;
};
const baseNoSample = (g, n) => {
  const s = stripBin(g);
  if (n !== 1) return s.toLowerCase();
  const cgg = /^(.*)_cgg_\d_\d{5,6}$/i.exec(s);
  if (cgg) return cgg[1].toLowerCase();
  const rep1 = /^(.*)_([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
  if (rep1 && rep1[2].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1[2])) return rep1[1].toLowerCase();
  const t = trailingSampleTok(g);
  if (!t) return s.toLowerCase();
  const cut = s.length - t.length - 1;
  return cut > 0 ? s.slice(0, cut).toLowerCase() : s.toLowerCase();
};
const hasSampleSuffix = r => r.n === 1 && baseNoSample(r.groupId, 1) !== stripBin(r.groupId).toLowerCase();
const isPlaceholderSite = r =>
  normSite(r.site) === r.country.toLowerCase() ||
  normSite(r.site) === r.groupId.replace(/_/g, ' ').toLowerCase();

// Strict 7x7 Wave 3C coverage floors (all 49 cells locked post-dedup)
const WAVE3C_7X7_FLOORS = Object.freeze({
  'prehistoric|europe': 3674,
  'prehistoric|mena': 579,
  'prehistoric|south_asia': 0,
  'prehistoric|east_asia': 718,
  'prehistoric|southeast_asia': 5,
  'prehistoric|sub_saharan_africa': 45,
  'prehistoric|americas': 159,
  'copper_bronze|europe': 4069,
  'copper_bronze|mena': 707,
  'copper_bronze|south_asia': 85,
  'copper_bronze|east_asia': 1533,
  'copper_bronze|southeast_asia': 33,
  'copper_bronze|sub_saharan_africa': 38,
  'copper_bronze|americas': 136,
  'iron_age|europe': 3098,
  'iron_age|mena': 462,
  'iron_age|south_asia': 82,
  'iron_age|east_asia': 899,
  'iron_age|southeast_asia': 64,
  'iron_age|sub_saharan_africa': 46,
  'iron_age|americas': 175,
  'migration|europe': 4220,
  'migration|mena': 172,
  'migration|south_asia': 35,
  'migration|east_asia': 341,
  'migration|southeast_asia': 102,
  'migration|sub_saharan_africa': 33,
  'migration|americas': 230,
  'medieval|europe': 3020,
  'medieval|mena': 130,
  'medieval|south_asia': 31,
  'medieval|east_asia': 285,
  'medieval|southeast_asia': 106,
  'medieval|sub_saharan_africa': 98,
  'medieval|americas': 895,
  'early_modern|europe': 308,
  'early_modern|mena': 24,
  'early_modern|south_asia': 19,
  'early_modern|east_asia': 235,
  'early_modern|southeast_asia': 103,
  'early_modern|sub_saharan_africa': 96,
  'early_modern|americas': 184,
  'modern|europe': 1288,
  'modern|mena': 903,
  'modern|south_asia': 904,
  'modern|east_asia': 637,
  'modern|southeast_asia': 212,
  'modern|sub_saharan_africa': 515,
  'modern|americas': 165,
});

describe('v3.5.0 m89-5: M89 Wave 3C 7x7 Epoch-by-Region Scaling, Compression Curve, and Zero-Anomaly Contract', () => {
  it('enforces all 49 epoch-by-region Wave 3C floors, compact <= 1,850,000 B payload (< 45 B/cohort), and zero anomalies', () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.5.0');
    assert.equal(manifest.deliveryTier, 'wave3c_ohge_v2_pooled');
    assert.equal(manifest.totalShards, 94);
    assert.equal(manifest.totalUniqueCohorts, 31898);
    assert.equal(manifest.totalUniqueIndividuals, 102208);
    assert.ok(manifest.totalOhgeBytes <= 1_850_000, `Payload ${manifest.totalOhgeBytes} exceeds 1,850,000 B`);
    assert.ok(
      manifest.totalOhgeBytes / manifest.totalUniqueCohorts < 45.0,
      `Bytes/cohort ${(manifest.totalOhgeBytes / manifest.totalUniqueCohorts).toFixed(2)} >= 45.0`,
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
    const seenTrailGlobalTa = new Set();
    const seenTrailGlobalTb = new Set();
    const seenTrailScopedTa = new Map();
    const seenTrailScopedTb = new Map();
    const taVecs = new Set();
    const taVecBuckets = new Map();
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

        if (/_s[1-9]\d?$/i.test(r.groupId)) subStrataRows++;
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

        // CODE-V350-02 & R6-04: zero canonical CGG_2_xxxxxx / cggxxxxxx duplicates across all 94 shards
        CGG_RE.lastIndex = 0;
        const rowCgg = new Set();
        let cm;
        while ((cm = CGG_RE.exec(`${r.groupId} ${r.display}`)) !== null) rowCgg.add(`cgg${cm[1]}`);
        for (const t of rowCgg) {
          assert.equal(seenCgg.has(t), false, `Duplicate canonical CGG sample ID ${t} on ${r.id}`);
          seenCgg.add(t);
        }

        // CODE-V350-R2..R6: zero bin-renamed, scoped trailing-token, placeholder+proximity, or unsuffixed-vs-suffixed n=1 duplicates
        const sgOnly = stripBinOnly(r.groupId).toLowerCase();
        const sg = stripBin(r.groupId).toLowerCase();
        const bk = `${r.country.toLowerCase()}|${normSite(r.site)}|${sgOnly}|${r.dateMeanCe}|${r.n}|${r.primaryDoi}`;
        assert.equal(shardSeenBin.has(bk), false, `Bin-renamed duplicate cohort on ${r.id}: ${r.groupId}`);
        shardSeenBin.add(bk);
        if (r.n === 1) {
          const tt = trailingSampleTok(r.groupId);
          if (tt) {
            if (GLOBAL_ACC_RE.test(tt)) {
              const set = entry.track === 'track_a' ? seenTrailGlobalTa : seenTrailGlobalTb;
              assert.equal(set.has(tt), false, `Within-track duplicate global sample token ${tt} on ${r.id} (${r.groupId})`);
              set.add(tt);
            } else {
              const sk = `${r.country.toLowerCase()}|${tt}`;
              const map = entry.track === 'track_a' ? seenTrailScopedTa : seenTrailScopedTb;
              const prevs = map.get(sk);
              assert.equal(
                Boolean(prevs && prevs.some(dm => Math.abs(dm - r.dateMeanCe) <= 1000)),
                false,
                `Within-track duplicate scoped sample token ${sk} on ${r.id} (${r.groupId})`,
              );
              if (!prevs) map.set(sk, [r.dateMeanCe]);
              else prevs.push(r.dateMeanCe);
            }
          }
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
          (hasSampleSuffix(r) || /_s[1-9]\d?$/i.test(r.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(r.groupId))
        ) {
          structuralUnpooledCount++;
          const b = baseNoSample(r.groupId, r.n);
          const uk = `${r.country.toLowerCase()}|${normSite(r.site)}|${b}|${r.primaryDoi}`;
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
          const q = r.coords.map(c => Math.round(c * 10000));
          const vk = q.join(',');
          assert.equal(taVecs.has(vk), false, `Duplicate quantized 25D vector on ${r.id}`);
          taVecs.add(vk);
          // CODE-V350-R6-04: exact O(N) 4-axis spatial-bucket check rejecting L_inf <= 0.00025 & L2 < 0.0005 clones
          const b0Lo = Math.floor((q[0] - 2) / 10), b0Hi = Math.floor((q[0] + 2) / 10);
          const b1Lo = Math.floor((q[1] - 2) / 10), b1Hi = Math.floor((q[1] + 2) / 10);
          const b2Lo = Math.floor((q[2] - 2) / 10), b2Hi = Math.floor((q[2] + 2) / 10);
          const b3Lo = Math.floor((q[3] - 2) / 10), b3Hi = Math.floor((q[3] + 2) / 10);
          for (let b0 = b0Lo; b0 <= b0Hi; b0++) {
            for (let b1 = b1Lo; b1 <= b1Hi; b1++) {
              for (let b2 = b2Lo; b2 <= b2Hi; b2++) {
                for (let b3 = b3Lo; b3 <= b3Hi; b3++) {
                  const lst = taVecBuckets.get(`${b0},${b1},${b2},${b3}`);
                  if (!lst) continue;
                  for (const pq of lst) {
                    let s = 0, ok = true;
                    for (let k = 0; k < 25; k++) {
                      const d = q[k] - pq[k];
                      if (d > 2 || d < -2) { ok = false; break; }
                      s += d * d;
                      if (s >= 25) { ok = false; break; }
                    }
                    assert.equal(ok, false, `Near-identical 1-LSB 25D vector clone on ${r.id} (${r.groupId})`);
                  }
                }
              }
            }
          }
          const vbk = `${Math.floor(q[0] / 10)},${Math.floor(q[1] / 10)},${Math.floor(q[2] / 10)},${Math.floor(q[3] / 10)}`;
          let vbl = taVecBuckets.get(vbk);
          if (!vbl) { vbl = []; taVecBuckets.set(vbk, vbl); }
          vbl.push(q);
        } else {
          assert.equal(r.coords, null);
        }

        if (r.ySubcladeShares) {
          const ks = Object.keys(r.ySubcladeShares);
          for (const k of ks) {
            assert.equal(RAW_ISOGG_RE.test(k), false, `Raw ISOGG key ${k} on ${r.id}`);
            assert.equal(CANONICAL_NON_OTHER_Y.has(k), true, `Non-canonical Y key ${k} on ${r.id}`);
          }
          if (entry.epoch === 'modern' && r.n >= 2 && ks.length === 1) {
            assert.fail(`Modern n>=2 single-clade Y spike on ${r.id}`);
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

      // CODE-V350-R3-01 & R3-02 & R4-02: structural non-vacuous check for legacy ancient pools & unsuffixed n=1 overlaps
      for (const r of dec.pooledRows) {
        if (entry.epoch !== 'modern' && r.n >= 6 && !/_s[1-9]\d?$/i.test(r.groupId) && !/_p\d*(?:25|50|75)B?CE/i.test(r.groupId)) {
          const sg = stripBin(r.groupId).toLowerCase();
          const uk = `${r.country.toLowerCase()}|${normSite(r.site)}|${sg}|${r.primaryDoi}`;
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
                (isPlaceholderSite(r) || isPlaceholderSite(h) || normSite(h.site) === normSite(r.site)) &&
                Math.abs(h.lat - r.lat) <= 0.05 &&
                Math.abs(h.lon - r.lon) <= 0.05;
              assert.equal(dup, false, `Within-track unsuffixed-vs-suffixed n=1 duplicate ${r.id} (${r.groupId}) vs ${h.groupId}`);
            }
          }
        }
      }
      assert.equal(Math.abs(activeAll - activeValid), 0, `Non-zero KDE delta on ${entry.shardPath}`);
    }

    for (const tt of seenTrailGlobalTb) {
      assert.equal(seenTrailGlobalTa.has(tt), false, `Cross-track duplicate global sample token ${tt}`);
    }
    for (const [sk, tbDates] of seenTrailScopedTb) {
      const taDates = seenTrailScopedTa.get(sk);
      assert.equal(
        Boolean(taDates && tbDates.some(d => taDates.some(td => Math.abs(td - d) <= 1000))),
        false,
        `Cross-track duplicate scoped sample token ${sk}`,
      );
    }
    for (const [nk, tbRow] of tbN1Rows) {
      const taHits = taN1ByKey.get(nk);
      if (taHits) {
        for (const p of taHits) {
          const dup =
            (isPlaceholderSite(tbRow) || isPlaceholderSite(p) || normSite(p.site) === normSite(tbRow.site)) &&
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
            (isPlaceholderSite(tbRow) || isPlaceholderSite(p) || normSite(p.site) === normSite(tbRow.site)) &&
            Math.abs(p.lat - tbRow.lat) <= 0.05 &&
            Math.abs(p.lon - tbRow.lon) <= 0.05;
          assert.equal(dup, false, `Cross-track unsuffixed-vs-suffixed n=1 duplicate ${tbRow.id} (${tbRow.groupId}) vs ${p.groupId}`);
        }
      }
    }

    assert.equal(diskBytes, manifest.totalOhgeBytes);
    assert.equal(usedDois.size, 427);
    assert.ok(kdeActiveCount >= 4934, `Expected >= 4,934 KDE-active cohorts (>= v3.4.2), got ${kdeActiveCount}`);
    assert.ok(mtIRows >= 260, `Expected >= 260 mtDNA macro-haplogroup I cohorts, got ${mtIRows}`);
    assert.ok(subStrataRows >= 660, `Expected >= 660 disjoint _sK sub-strata preserved, got ${subStrataRows}`);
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
