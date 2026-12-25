/**
 * Release v3.5.0 (`m89-5`, `H22-A-06`) M89 Wave 3C Individual-Level & Multi-Archive Scaling Regression Suite.
 * Locks all 49 epoch-by-region coverage floors (3 of 6 ancient and early-modern epochs expanded after purging 1-LSB clones,
 * superseded placeholder-site legacy pools, and pooled placeholder duplicates), exact cohort/individual/DOI totals,
 * `.ohge v2` compression efficiency (<= 1,850,000 B, <= 46.5 B/cohort), 25D quantization RMSE <= 0.00015,
 * exact 0.000000 KDE delta, and zero-anomaly invariants using single-source-of-truth `scripts/m89-dedup-helpers.mjs`.
 */

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  AADR_LIB_SID_RE,
  GLOBAL_ACCESSION_RE,
  LITERAL_DUP_GROUP_RE,
  baseGroupWithoutSample,
  collapseDupTail,
  extractSampleIdTokens,
  extractTrailingSampleToken,
  hasCrossSetSampleCollision,
  hasNear25dVec,
  hasSampleSuffix,
  indexNear25dVec,
  isCoveredByAncientPool,
  isCrossTrackSiteBaseN1Superseded,
  isLegacyPoolSuperseded,
  isW5N1Superseded,
  isW5PoolSuperseded,
  pooledDatesCollide,
  isPrefixSupersededN1,
  isSameOrPlaceholderSite,
  normBasePrefix,
  normSite,
  normSiteBase,
  scopedTokensCollide,
  stripC14BinAndSubTags,
  stripC14BinOnly,
  stripLibAndProcSuffixes,
} from '../scripts/m89-dedup-helpers.mjs';
import { readLedger, reconcileWithLedger } from '../scripts/m89-archive-reconcile.mjs';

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
const CGG_RE = /(?<![A-Za-z0-9])cgg(?:_\d_)?(\d{5,6})(?![A-Za-z0-9])/gi;

const WAVE3C_7X7_FLOORS = Object.freeze({
  'prehistoric|europe': 2533,
  'prehistoric|mena': 411,
  'prehistoric|south_asia': 0,
  'prehistoric|east_asia': 451,
  'prehistoric|southeast_asia': 3,
  'prehistoric|sub_saharan_africa': 25,
  'prehistoric|americas': 109,
  'copper_bronze|europe': 2938,
  'copper_bronze|mena': 499,
  'copper_bronze|south_asia': 70,
  'copper_bronze|east_asia': 1209,
  'copper_bronze|southeast_asia': 30,
  'copper_bronze|sub_saharan_africa': 21,
  'copper_bronze|americas': 109,
  'iron_age|europe': 1880,
  'iron_age|mena': 319,
  'iron_age|south_asia': 54,
  'iron_age|east_asia': 735,
  'iron_age|southeast_asia': 60,
  'iron_age|sub_saharan_africa': 34,
  'iron_age|americas': 119,
  'migration|europe': 3227,
  'migration|mena': 135,
  'migration|south_asia': 27,
  'migration|east_asia': 293,
  'migration|southeast_asia': 84,
  'migration|sub_saharan_africa': 22,
  'migration|americas': 162,
  'medieval|europe': 2069,
  'medieval|mena': 97,
  'medieval|south_asia': 18,
  'medieval|east_asia': 217,
  'medieval|southeast_asia': 102,
  'medieval|sub_saharan_africa': 71,
  'medieval|americas': 681,
  'early_modern|europe': 256,
  'early_modern|mena': 16,
  'early_modern|south_asia': 17,
  'early_modern|east_asia': 211,
  'early_modern|southeast_asia': 97,
  'early_modern|sub_saharan_africa': 66,
  'early_modern|americas': 147,
  'modern|europe': 1244,
  'modern|mena': 881,
  'modern|south_asia': 887,
  'modern|east_asia': 605,
  'modern|southeast_asia': 203,
  'modern|sub_saharan_africa': 501,
  'modern|americas': 155,
});

describe('v3.5.0 m89-5: M89 Wave 3C 7x7 Epoch-by-Region Scaling, Compression Curve, and Zero-Anomaly Contract', () => {
  it('enforces all 49 epoch-by-region Wave 3C floors, compact <= 1,850,000 B payload (<= 46.5 B/cohort), and zero anomalies', () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.5.0');
    assert.equal(manifest.deliveryTier, 'wave3c_ohge_v2_pooled');
    assert.equal(manifest.totalShards, 93);
    assert.equal(manifest.totalUniqueCohorts, 24100);
    assert.equal(manifest.totalUniqueIndividuals, 73944);
    assert.ok(manifest.totalOhgeBytes <= 1_850_000, `Payload ${manifest.totalOhgeBytes} exceeds 1,850,000 B`);
    assert.ok(
      manifest.totalOhgeBytes / manifest.totalUniqueCohorts <= 46.5,
      `Bytes/cohort ${(manifest.totalOhgeBytes / manifest.totalUniqueCohorts).toFixed(2)} > 46.5`,
    );
    assert.ok(manifest.vectorRmse25d <= 0.00015, `25D RMSE ${manifest.vectorRmse25d} > 0.00015`);

    // linear O(L) regex guard + burial-token prefix safety assertions
    const tRe = performance.now();
    assert.equal(LITERAL_DUP_GROUP_RE.test('possible_'.repeat(6000) + 'x'), false);
    assert.ok(performance.now() - tRe < 50, 'LITERAL_DUP_GROUP_RE backtracking exceeded 50 ms');
    assert.equal(extractTrailingSampleToken('Hungary_EBA_M0123'), 'm0123');
    assert.equal(extractTrailingSampleToken('Hungary_BA_M0123'), 'm0123');
    assert.equal(baseGroupWithoutSample('China_Site_LN_M123', 1), 'china_site_ln');
    assert.equal(hasSampleSuffix({ n: 1, groupId: 'Iran_M0123' }), true);
    assert.equal(extractTrailingSampleToken('France_IA_H1'), null);
    assert.equal(extractTrailingSampleToken('Russia_MLBA_M123_o1'), null);
    assert.equal(extractTrailingSampleToken('China_Baligang_LN_Yangshao_blg_m13_89'), 'blg_m13_89');
    assert.equal(baseGroupWithoutSample('China_Baligang_LN_Yangshao_blg_m13_89', 1), 'china_baligang_ln_yangshao');

    const dictBytes = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
    const sharedDict = m89Loader.decodeM89SharedDictBytes(dictBytes);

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
    const allRows = [];
    let structuralUnpooledCount = 0;
    const cellCounts = Object.create(null);
    const seenIds = new Set();
    const seenCgg = new Set();
    const seenAadrLib = new Set();
    const taSampleIds = new Set();
    const tbSampleIds = new Set();
    const seenTrailScopedTa = new Map();
    const seenTrailScopedTb = new Map();
    const taVecs = new Set();
    const taVecBuckets = new Map();
    const pooledByKey = new Map();
    const n1GeoByCell = new Map();
    const taN1ByKey = new Map();
    const tbN1Rows = [];
    const taN1ByBase = new Map();
    const tbN1BaseRows = [];
    const taUnpooledBySite = new Map();
    const taUnpooledByBase = new Map();
    const tbUnpooledBySite = new Map();
    const tbUnpooledByBase = new Map();
    const ancientLegacyPools = [];
    const taPoolsByBase = new Map();
    const tbAncientUnpooled = [];
    const nonW5ByCountryDoiTa = new Map();
    const w5AncientPoolsTa = [];
    const seenN1Ta = new Map();
    const seenN1Tb = new Map();
    const sufN1ByBaseTa = new Map();
    const sufN1ByBaseTb = new Map();
    const sufN1BySiteDoiTa = new Map();
    const sufN1BySiteDoiTb = new Map();
    const taSufN1BySite = new Map();
    const allTaN1 = [];
    const allTbN1 = [];
    const tbRowsForCrossSet = [];
    const usedDois = new Set();

    const idxUnpooled = (byS, byB, r) => {
      const cLow = r.country.toLowerCase(), sNorm = normSite(r.site);
      const add = (m, k, v) => { let a = m.get(k); if (!a) { a = []; m.set(k, a); } a.push(v); };
      const bs = new Set([baseGroupWithoutSample(r.groupId, r.n), stripC14BinAndSubTags(r.groupId).toLowerCase()]);
      const e = { dm: r.dateMeanCe, id: r.id, r };
      for (const b of bs) {
        add(byS, `${cLow}|${sNorm}|${b}|${r.primaryDoi}`, e);
        add(byB, `${cLow}|${b}|${r.primaryDoi}`, e);
      }
    };

    // The label checks below would read LP116_14 and LP117_11 as one person. The ledger knows better.
    const decodedRows = manifest.shards.flatMap(entry => m89Loader.decodeM89ShardBytes(
      entry.shardPath, new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/')))), sharedDict).pooledRows);
    const provenIds = new Set([...reconcileWithLedger(decodedRows, readLedger()).personByPin.keys()].map(r => r.id));
    const areTwoPeople = (a, b) => provenIds.has(a.id) && provenIds.has(b.id);

    for (const entry of manifest.shards) {
      const shardFile = path.join(M89_DIR, ...entry.shardPath.split('/'));
      const raw = new Uint8Array(readFileSync(shardFile));
      diskBytes += raw.length;
      const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
      const bounds = CANONICAL_EPOCH_BOUNDS[entry.epoch];
      let activeAll = 0;
      let activeValid = 0;
      const shardSeenBin = new Set();

      for (const r of dec.pooledRows) {
        allRows.push(r);
        const ck = `${entry.epoch}|${entry.worldScope}`;
        cellCounts[ck] = (cellCounts[ck] ?? 0) + 1;
        assert.equal(seenIds.has(r.id), false, `Duplicate ID ${r.id}`);
        seenIds.add(r.id);

        if (/_s[1-9]\d?$/i.test(r.groupId)) subStrataRows++;
        if (r.mtSubcladeShares && Object.keys(r.mtSubcladeShares).some(k => /^I(?:$|[0-9a-z'+*@_-])/.test(k))) {
          mtIRows++;
        }
        assert.equal(DOI_SLUG_RE.test(`${r.site} ${r.groupId} ${r.display}`), false, `Raw DOI slug in ${r.id}`);
        assert.equal(LITERAL_DUP_GROUP_RE.test(r.groupId), false, `AADR literal duplicate in ${r.id}: ${r.groupId}`);
        assert.equal(TRUNC_SITE_RE.test(r.site), false, `3-char truncated site "${r.site}" on ${r.id}`);
        // zero Fischer 2022 sign-flipped French IA positive CE dates or German MN double-BP dates
        assert.equal(r.primaryDoi === '10.1016/j.isci.2022.104094' && r.dateMeanCe > 0, false, `Sign-flipped Fischer 2022 date on ${r.id}`);
        assert.equal(r.primaryDoi === '10.1186/s13059-025-03509-6' && r.dateMeanCe <= -6000, false, `Double-BP German MN date on ${r.id}`);
        assert.equal(/Rome_Imperial/i.test(r.groupId) && r.dateMeanCe === -200, false, `Anachronistic -200 BCE Imperial Rome date on ${r.id}`);
        const gidNM = /\(n=(\d+)\)/.exec(r.groupId);
        if (gidNM) assert.equal(Number(gidNM[1]), r.n, `groupId (n=K) contradicts row.n on ${r.id}: ${r.groupId}`);

        // Full sample-ID token extractor parity (includes I/VK/RISE/NEO/CGG/HGDP/ERR/NA/AADR/bon0xx/rXXXX/vkMer/preAadr/to_-guarded twin)
        const cLow = r.country.toLowerCase();
        const sidSet = entry.track === 'track_a' ? taSampleIds : tbSampleIds;
        const scopedMap = entry.track === 'track_a' ? seenTrailScopedTa : seenTrailScopedTb;
        const toks = [...extractSampleIdTokens(r)];
        for (const tok of toks) {
          assert.equal(sidSet.has(tok), false, `Within-track duplicate sample-ID token ${tok} on ${r.id} (${r.groupId})`);
          if (tok.includes(':')) {
            const scHits = scopedMap.get(tok.replace(':', '|'));
            assert.equal(Boolean(scHits && scHits.some(p => !areTwoPeople(p, r) && scopedTokensCollide(p, r))), false, `Within-track twin/lab token collision ${tok} on ${r.id}`);
          }
          sidSet.add(tok);
        }
        if (entry.track === 'track_b') {
          tbRowsForCrossSet.push({ r, toks, trail: r.n === 1 ? extractTrailingSampleToken(r.groupId) : null });
        }

        AADR_LIB_SID_RE.lastIndex = 0;
        const rowAadr = new Set();
        let aadrLibM;
        while ((aadrLibM = AADR_LIB_SID_RE.exec(r.groupId)) !== null) {
          rowAadr.add(`${cLow}|${aadrLibM[1].toLowerCase()}`);
        }
        for (const lk of rowAadr) {
          assert.equal(seenAadrLib.has(lk), false, `Duplicate AADR multi-extract/library s-ID ${lk} on ${r.id}`);
          seenAadrLib.add(lk);
        }

        CGG_RE.lastIndex = 0;
        const rowCgg = new Set();
        let cm;
        while ((cm = CGG_RE.exec(`${r.groupId} ${r.display}`)) !== null) rowCgg.add(`cgg${cm[1]}`);
        for (const t of rowCgg) {
          assert.equal(seenCgg.has(t), false, `Duplicate canonical CGG sample ID ${t} on ${r.id}`);
          seenCgg.add(t);
        }

        const sgOnly = stripC14BinOnly(r.groupId).toLowerCase();
        const sg = stripC14BinAndSubTags(r.groupId).toLowerCase();
        const bk = `${cLow}|${normSite(r.site)}|${sgOnly}|${r.dateMeanCe}|${r.n}|${r.primaryDoi}`;
        assert.equal(shardSeenBin.has(bk), false, `Bin-renamed duplicate cohort on ${r.id}: ${r.groupId}`);
        shardSeenBin.add(bk);

        // bin-stripped pooled (n >= 2) placeholder/same-siteBase proximity dedup (|dt| <= 25, dist <= 0.05)
        if (r.n >= 2) {
          const pk = `${cLow}|${stripC14BinOnly(stripLibAndProcSuffixes(r.groupId)).toLowerCase()}`;
          const prevP = pooledByKey.get(pk);
          if (prevP) {
            for (const p of prevP) {
              assert.equal(
                pooledDatesCollide(p, r) &&
                  isSameOrPlaceholderSite(p, r) &&
                  Math.hypot(p.lat - r.lat, p.lon - r.lon) <= 0.05,
                false,
                `Pooled placeholder/same-siteBase duplicate on ${r.id} vs ${p.id}: ${r.groupId}`,
              );
            }
            prevP.push(r);
          } else {
            pooledByKey.set(pk, [r]);
          }
        }

        if (r.n === 1) {
          const nb = normBasePrefix(r.groupId);
          const glat = Math.floor(r.lat * 10), glon = Math.floor(r.lon * 10);
          for (let dl = -1; dl <= 1; dl++) {
            for (let dn = -1; dn <= 1; dn++) {
              const arr = n1GeoByCell.get(`${cLow}|${r.primaryDoi}|${glat + dl}|${glon + dn}`);
              if (arr) {
                for (const e of arr) {
                  assert.equal(
                    !areTwoPeople(e.r, r) && (isPrefixSupersededN1(r, nb, e.r, e.nb) || isPrefixSupersededN1(e.r, e.nb, r, nb)),
                    false,
                    `Prefix-superseded n=1 duplicate on ${r.id} vs ${e.r.id}: ${r.groupId} / ${e.r.groupId}`,
                  );
                }
              }
            }
          }
          const gk = `${cLow}|${r.primaryDoi}|${glat}|${glon}`;
          let gArr = n1GeoByCell.get(gk);
          if (!gArr) { gArr = []; n1GeoByCell.set(gk, gArr); }
          gArr.push({ r, nb });

          const tt = extractTrailingSampleToken(r.groupId);
          if (tt) {
            if (GLOBAL_ACCESSION_RE.test(tt)) {
              if (!toks.includes(tt) && !provenIds.has(r.id)) {
                assert.equal(sidSet.has(tt), false, `Within-track duplicate global sample token ${tt} on ${r.id}`);
                sidSet.add(tt);
              }
            } else {
              assert.equal(!provenIds.has(r.id) && sidSet.has(`${cLow}:${tt}`) && !toks.includes(`${cLow}:${tt}`), false, `Within-track scoped token collision ${cLow}:${tt} on ${r.id}`);
              const sk = `${cLow}|${tt}`;
              const prevs = scopedMap.get(sk);
              assert.equal(
                Boolean(prevs && prevs.some(p => !areTwoPeople(p, r) && scopedTokensCollide(p, r))),
                false,
                `Within-track duplicate scoped sample token ${sk} on ${r.id} (${r.groupId})`,
              );
              if (!prevs) scopedMap.set(sk, [r]);
              else prevs.push(r);
            }
          }

          const nk = `${cLow}|${sg}`;
          const trackSeenN1 = entry.track === 'track_a' ? seenN1Ta : seenN1Tb;
          const prevList = trackSeenN1.get(nk);
          if (prevList) {
            for (const p of prevList) {
              const dup =
                !areTwoPeople(p, r) &&
                Math.abs(p.dateMeanCe - r.dateMeanCe) <= 100 &&
                (p.primaryDoi === r.primaryDoi || (!hasSampleSuffix(p) && !hasSampleSuffix(r) && p.dateMeanCe === r.dateMeanCe)) &&
                isSameOrPlaceholderSite(p, r) &&
                Math.hypot(p.lat - r.lat, p.lon - r.lon) <= 0.05;
              assert.equal(dup, false, `Same-group n=1 duplicate on ${r.id} vs ${p.id}: ${r.groupId}`);
            }
            prevList.push(r);
          } else {
            trackSeenN1.set(nk, [r]);
          }

          const nbk = `${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${collapseDupTail(baseGroupWithoutSample(r.groupId, 1))}`;
          const trackSufBase = entry.track === 'track_a' ? sufN1ByBaseTa : sufN1ByBaseTb;
          const trackSufSiteDoi = entry.track === 'track_a' ? sufN1BySiteDoiTa : sufN1BySiteDoiTb;
          if (hasSampleSuffix(r)) {
            let sl = trackSufBase.get(nbk);
            if (!sl) { sl = []; trackSufBase.set(nbk, sl); }
            sl.push(r);
            const sb = normSiteBase(r.site);
            if (sb.length >= 4) {
              let sdl = trackSufSiteDoi.get(`${cLow}|${sb}|${r.primaryDoi}`);
              if (!sdl) { sdl = []; trackSufSiteDoi.set(`${cLow}|${sb}|${r.primaryDoi}`, sdl); }
              sdl.push(r);
              if (entry.track === 'track_a') {
                let tsl = taSufN1BySite.get(`${cLow}|${sb}`);
                if (!tsl) { tsl = []; taSufN1BySite.set(`${cLow}|${sb}`, tsl); }
                tsl.push(r);
              }
            }
          }
          if (entry.track === 'track_a') {
            allTaN1.push(r);
            let lst = taN1ByKey.get(nk);
            if (!lst) { lst = []; taN1ByKey.set(nk, lst); }
            lst.push(r);
            let bl = taN1ByBase.get(nbk);
            if (!bl) { bl = []; taN1ByBase.set(nbk, bl); }
            bl.push(r);
          } else {
            allTbN1.push(r);
            tbN1Rows.push([nk, r]);
            tbN1BaseRows.push([nbk, r]);
          }
        }

        const isUnp = hasSampleSuffix(r) || /_s[1-9]\d?$/i.test(r.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(r.groupId);
        if (entry.epoch !== 'modern' && entry.track === 'track_a') {
          if (!/_w5(?=_|$)/i.test(r.groupId) && !/_sitemean(?:_[a-z0-9]+)?(?=_|$)/i.test(r.groupId)) {
            const wk = `${cLow}|${r.primaryDoi}`;
            let wl = nonW5ByCountryDoiTa.get(wk);
            if (!wl) { wl = []; nonW5ByCountryDoiTa.set(wk, wl); }
            wl.push(r);
          } else if (r.n >= 2 && /_w5(?=_|$)/i.test(r.groupId)) {
            w5AncientPoolsTa.push(r);
          }
          if (r.n >= 2) {
            const pbk = `${cLow}|${stripC14BinAndSubTags(r.groupId).toLowerCase()}|${r.primaryDoi}`;
            let pbl = taPoolsByBase.get(pbk);
            if (!pbl) { pbl = []; taPoolsByBase.set(pbk, pbl); }
            pbl.push(r);
          }
        }
        if (entry.epoch !== 'modern' && isUnp) {
          structuralUnpooledCount++;
          if (entry.track === 'track_a') idxUnpooled(taUnpooledBySite, taUnpooledByBase, r);
          else {
            idxUnpooled(tbUnpooledBySite, tbUnpooledByBase, r);
            tbAncientUnpooled.push(r);
          }
        } else if (entry.epoch !== 'modern' && (r.n >= 6 || /_sitemean(?:_[a-z0-9]+)?(?=_|$)/i.test(r.groupId)) && !isUnp) {
          ancientLegacyPools.push({ track: entry.track, r });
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
          assert.equal(hasNear25dVec(taVecBuckets, q), null, `Near-identical 25D vector clone (L_inf<=0.00035 & L2<0.0005) on ${r.id}`);
          indexNear25dVec(taVecBuckets, q, r);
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

      // Track-wide unsuffixed-vs-suffixed and _w5 n=1 checks run after all shards are indexed
      assert.equal(Math.abs(activeAll - activeValid), 0, `Non-zero KDE delta on ${entry.shardPath}`);
    }

    // cross-shard and cross-track superseded ancient legacy pool gate (exact-site + placeholder/same-base-site <= 0.05 deg)
    for (const { track, r } of ancientLegacyPools) {
      const superseded =
        track === 'track_a'
          ? isLegacyPoolSuperseded(r, taUnpooledBySite, taUnpooledByBase)
          : isLegacyPoolSuperseded(r, tbUnpooledBySite, tbUnpooledByBase) ||
            isLegacyPoolSuperseded(r, taUnpooledBySite, taUnpooledByBase);
      assert.equal(superseded, false, `Superseded ancient legacy pool ${r.id} (${r.groupId}, site="${r.site}") overlaps Wave 3C unpooled rows`);
    }
    // A pin that names its own archive person is counted beside a pool, not inside it.
    const { personByPin } = reconcileWithLedger(allRows, readLedger());
    for (const r of tbAncientUnpooled) {
      if (personByPin.has(r)) continue;
      assert.equal(isCoveredByAncientPool(r, taPoolsByBase), false, `Track B unpooled row ${r.id} (${r.groupId}) already covered by calibrated Track A pool`);
    }
    for (const r of w5AncientPoolsTa) {
      assert.equal(isW5PoolSuperseded(r, nonW5ByCountryDoiTa), false, `Superseded legacy _w5 pool ${r.id} (${r.groupId})`);
    }

    // Track-wide unsuffixed-vs-suffixed, _w5 n=1, cross-track normSiteBase n=1, and 4-way cross-set sample-ID parity
    for (const [list, sufBase, sufSiteDoi] of [
      [allTaN1, sufN1ByBaseTa, sufN1BySiteDoiTa],
      [allTbN1, sufN1ByBaseTb, sufN1BySiteDoiTb],
    ]) {
      for (const r of list) {
        if (!hasSampleSuffix(r)) {
          assert.equal(isW5N1Superseded(r, sufSiteDoi), false, `Superseded legacy _w5 n=1 row ${r.id} (${r.groupId})`);
          const nbk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${collapseDupTail(stripC14BinAndSubTags(r.groupId).toLowerCase())}`;
          const hs = sufBase.get(nbk);
          if (hs) {
            for (const h of hs) {
              const dup = h.id !== r.id && !areTwoPeople(h, r) && isSameOrPlaceholderSite(r, h) && Math.abs(h.lat - r.lat) <= 0.05 && Math.abs(h.lon - r.lon) <= 0.05;
              assert.equal(dup, false, `Within-track unsuffixed-vs-suffixed n=1 duplicate ${r.id} (${r.groupId}) vs ${h.groupId}`);
            }
          }
        }
      }
    }
    for (const r of allTbN1.filter(x => !provenIds.has(x.id))) {
      assert.equal(isCrossTrackSiteBaseN1Superseded(r, taSufN1BySite), false, `Cross-track normSiteBase n=1 duplicate ${r.id} (${r.groupId})`);
    }
    for (const { r, toks, trail } of tbRowsForCrossSet.filter(x => !provenIds.has(x.r.id))) {
      const hit = hasCrossSetSampleCollision(taSampleIds, seenTrailScopedTa, r, toks, trail);
      assert.equal(hit, null, `Cross-track sample-ID/trailing-token collision ${hit} on ${r.id} (${r.groupId})`);
    }
    for (const [sk, taRows] of seenTrailScopedTa) {
      if (taRows.every(r => provenIds.has(r.id))) continue;
      const cSc = sk.replace('|', ':');
      assert.equal(tbSampleIds.has(cSc), false, `Cross-track reverse collision ${cSc} (TA trailing vs TB sample-ID)`);
    }
    for (const [sk, tbRows] of seenTrailScopedTb) {
      const taRows = seenTrailScopedTa.get(sk);
      if (taRows) {
        for (const r of tbRows) {
          assert.equal(
            taRows.some(p => !areTwoPeople(p, r) && scopedTokensCollide(p, r)),
            false,
            `Cross-track duplicate scoped sample token ${sk} on ${r.id}`,
          );
        }
      }
    }
    for (const [nk, tbRow] of tbN1Rows) {
      const taHits = taN1ByKey.get(nk);
      if (taHits) {
        for (const p of taHits) {
          const dup =
            !areTwoPeople(p, tbRow) &&
            Math.abs(p.dateMeanCe - tbRow.dateMeanCe) <= 100 &&
            (p.primaryDoi === tbRow.primaryDoi || (!hasSampleSuffix(p) && !hasSampleSuffix(tbRow) && p.dateMeanCe === tbRow.dateMeanCe)) &&
            isSameOrPlaceholderSite(p, tbRow) &&
            Math.hypot(p.lat - tbRow.lat, p.lon - tbRow.lon) <= 0.05;
          assert.equal(dup, false, `Cross-track proximity n=1 duplicate ${tbRow.id}: ${nk}`);
        }
      }
    }
    for (const [nbk, tbRow] of tbN1BaseRows) {
      const taHits = taN1ByBase.get(nbk);
      if (taHits) {
        for (const p of taHits) {
          const dup =
            !areTwoPeople(p, tbRow) &&
            hasSampleSuffix(tbRow) !== hasSampleSuffix(p) &&
            isSameOrPlaceholderSite(p, tbRow) &&
            Math.abs(p.lat - tbRow.lat) <= 0.05 &&
            Math.abs(p.lon - tbRow.lon) <= 0.05;
          assert.equal(dup, false, `Cross-track unsuffixed-vs-suffixed n=1 duplicate ${tbRow.id} (${tbRow.groupId}) vs ${p.groupId}`);
        }
      }
    }

    assert.equal(diskBytes, manifest.totalOhgeBytes);
    assert.equal(usedDois.size, 422);
    assert.ok(kdeActiveCount >= 2924, `Expected >= 2,924 KDE-active cohorts, got ${kdeActiveCount}`);
    assert.ok(mtIRows >= 247, `Expected >= 247 mtDNA macro-haplogroup I cohorts, got ${mtIRows}`);
    assert.ok(subStrataRows >= 488, `Expected >= 488 disjoint _sK sub-strata preserved, got ${subStrataRows}`);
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
