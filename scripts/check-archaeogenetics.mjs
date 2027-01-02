#!/usr/bin/env node
/**
 * Automated archaeogenetic scientific & cartographic invariant gate (`m75-2`).
 * Wired into `npm run check:all` (`npm run check:archaeogenetics`).
 *
 * Verifies:
 *  1. m74-4: 1900 CE Prussia (East/West Prussia, Pomerania, Brandenburg, Silesia) < 5% East Germanic Gothic proxy
 *     in both Iron Age and Migration Period subgroup solves, anchored to West Germanic (Elbe + North Sea) +
 *     Baltic (Old Prussian) + West Slavic (Venethi / Early Slavic).
 *  2. G6: Modern Polish Thracian share < 3% in Iron Age solves.
 *  3. m74-5: Volhynian Wysocko & Trzciniec separated from classic Oder/Elbe/Bohemia/Silesia Lusatian/Urnfield;
 *     modern Slavic territories (Poland/Belarus/Ukraine: Warsaw, Krakow, Minsk, Kyiv, Lviv) never solve or shade
 *     predominantly as Lusatian in Copper/Bronze Age or Iron Age.
 *  4. M73 Phase A M64 .ohge v1 shards:
 *     - Roopkund-B 100% excludeFromKde === true
 *     - Morocco-in-Spain === 0
 *     - Africa scope (sub_saharan_africa) Sudan/northern latitude <= 22.5 N routing
 *     - 100% of n === 1 rows carry excludeFromKde === true -> exact 0.000000 n=1 KDE surface delta
 *     - 0 literal Ignore rows, 0 _cont/_lc rows, 0 GenomeAsia country-centroid dumps, 0 embargoed DOIs.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  AADR_LIB_SID_RE as M89_AADR_LIB_RE,
  GLOBAL_ACCESSION_RE as M89_GLOBAL_ACC_RE,
  LITERAL_DUP_GROUP_RE as M89_LITERAL_DUP_RE,
  baseGroupWithoutSample as m89BaseNoSample,
  collapseDupTail as m89CollapseDupTail,
  extractSampleIdTokens as m89ExtractSampleIdTokens,
  extractTrailingSampleToken as m89TrailingSampleTok,
  hasCrossSetSampleCollision as m89HasCrossSetCollision,
  hasNear25dVec as m89HasNear25dVec,
  hasSampleSuffix as m89HasSampleSuffix,
  indexNear25dVec as m89IndexNear25dVec,
  isCrossTrackSiteBaseN1Superseded as m89IsCrossTrackSiteBaseN1Superseded,
  isW5N1Superseded as m89IsW5N1Superseded,
  pooledDatesCollide as m89PooledDatesCollide,
  isPrefixSupersededN1 as m89IsPrefixSupersededN1,
  isSameOrPlaceholderSite as m89SameOrPlaceholderSite,
  normBasePrefix as m89NormBasePrefix,
  normSite as m89NormSite,
  normSiteBase as m89NormSiteBase,
  stripC14BinAndSubTags as m89StripBin,
  stripC14BinOnly as m89StripBinOnly,
  stripLibAndProcSuffixes as m89StripLib,
  scopedTokensCollide as m89ScopedCollide,
} from './m89-dedup-helpers.mjs';
import { AADR_DESCRIPTOR_DOI, namesBurial, peopleNamedTwice, pinsAgainstRecord, readLedger, reconcileWithLedger } from './m89-archive-reconcile.mjs';
import { isInventedDate, isMisdated } from './m89-dates.mjs';
import { placeFromLabel, placeProblems, readBorders, readLabelPlaces, readLocalities, siteNameFromLabel } from './m89-place-check.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SHARDS_DIR = path.join(REPO_ROOT, 'shards', 'm64');
const M73_SHARDS_DIR = path.join(REPO_ROOT, 'shards', 'm73');
const M89_SHARDS_DIR = path.join(REPO_ROOT, 'shards', 'm89');
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const BANNED_PURE_CENTROIDS = Object.freeze([
  ['United States (Kansas centroid)', 39.83, -98.58],
  ['Taiwan (island centroid)', 23.7, 120.96],
]);
const BANNED_INDIGENOUS_CAPITAL_CENTROIDS = Object.freeze([
  ['Brazil (Brasilia)', -15.79, -47.88, /\b(?:Karitiana|Surui|Xavante|Guarani|Tupi)\b/i],
  ['Mexico (Mexico City)', 19.43, -99.13, /\b(?:Mayan?|Mixe|Zapotec|Pima|Tarahumara)\b/i],
  ['Colombia (Bogota)', 4.71, -74.07, /\b(?:Piapoco|Wayuu|Embera)\b/i],
  ['United Kingdom (London)', 51.51, -0.13, /\b(?:Orcadian|Orkney|Scottish|Welsh)\b/i],
]);
const CANONICAL_EPOCH_BOUNDS = Object.freeze({
  prehistoric: [-100000, -3001],
  copper_bronze: [-3000, -801],
  iron_age: [-800, 249],
  migration: [250, 849],
  medieval: [850, 1499],
  early_modern: [1500, 1850],
  modern: [1851, 2026],
});

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

function sampleGridCell(grid, lon, lat) {
  const { bounds, cols, rows, landMask } = grid;
  const c = Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1));
  const r = Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1));
  if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
  const idx = r * cols + c;
  if (landMask[idx] === 0) return null;
  const p = grid.primaryIdx[idx];
  return p >= 0 ? grid.groupKeys[p] : null;
}

export async function runArchaeogeneticsChecks() {
  const failures = [];
  const g25 = await imp('index.js');
  const shards = await imp('corpusShards.js');
  const alt = await imp('alternativeModernEras.js');
  const m64Manifest = await imp('m64Manifest.js');
  const m73Manifest = await imp('m73Manifest.js');
  const ohge = await imp('ohgeDecode.js');

  const eur = await shards.loadRegionShard('europe');
  const allMod = [...g25.MODERN_POPULATIONS, ...eur.modernPopulations];
  const m1900 = alt.buildAlternativeModernPopulations('modern_1900', allMod);
  const m1900Comp = m1900.filter(p => p.id.startsWith('m1900_'));

  // 1. m74-4: 1900 CE Prussia < 5% East Germanic Gothic proxy in iron_age & migration subgroup
  const prussiaTargets = [
    'm1900_eu_east_prussia',
    'm1900_eu_west_prussia_danzig',
    'm1900_eu_pomerania',
    'mod_de_bb',
    'm1900_eu_silesia',
  ];
  for (const basis of ['iron_age', 'migration']) {
    const pies = g25.computeMapAncestryPies('modern', basis, 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: true,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: eur.ancientCohorts,
      extraModern: [...eur.modernPopulations, ...m1900Comp],
    });
    const byId = new Map(pies.map(p => [p.id, p]));
    for (const id of prussiaTargets) {
      const p = byId.get(id);
      if (!p) {
        failures.push(`m74-4: missing target ${id} in ${basis}/subgroup`);
        continue;
      }
      const eastGerm = p.slices.find(s => s.key === 'East Germanic')?.share ?? 0;
      if (eastGerm >= 0.05) {
        failures.push(`m74-4: ${id} in ${basis}/subgroup East Germanic = ${(eastGerm * 100).toFixed(2)}% >= 5.0%`);
      }
      const westGerm =
        (p.slices.find(s => s.key === 'West Germanic (Elbe)')?.share ?? 0) +
        (p.slices.find(s => s.key === 'West Germanic (North Sea)')?.share ?? 0);
      const baltic = p.slices.find(s => s.key === 'Baltic Iron Age')?.share ?? 0;
      const slavic = p.slices
        .filter(s => /Slavic/i.test(s.key))
        .reduce((acc, s) => acc + s.share, 0);
      const baltoSlavic = baltic + slavic;
      const needsEastPrussiaBaltic = id === 'm1900_eu_east_prussia';
      if (westGerm < 0.30 || baltoSlavic < 0.20 || (needsEastPrussiaBaltic && baltic < 0.03)) {
        failures.push(
          `m74-4: ${id} in ${basis}/subgroup unexpected component balance (WestGermanic=${(westGerm * 100).toFixed(1)}%, BaltoSlavic=${(baltoSlavic * 100).toFixed(1)}%, Baltic=${(baltic * 100).toFixed(1)}%)`,
        );
      }
    }
  }

  // Slavic shares in Germans must come from the coordinates, and only Prussia may carry a Baltic floor.
  const pinCat = g25.getKnownGroupPinCatalog();
  for (const [name, spec] of [
    ['prussian_baltic_german', pinCat.regionalPins.prussian_baltic_german],
    ['east_german_elbe_slavic', pinCat.regionalPins.east_german_elbe_slavic],
    ['East-Contact Germanic (Elbe-Oder)', pinCat.modernSubgroupPins['East-Contact Germanic (Elbe-Oder)']],
  ]) {
    for (const [ep, block] of Object.entries(spec ?? {})) {
      for (const pin of Object.values(block).flat()) {
        if (/Slavic/.test(pin.group) || (/Baltic/.test(pin.group) && name !== 'prussian_baltic_german')) {
          failures.push(`m74-4: ${name} ${ep} forces ${pin.group} >= ${pin.minShare}`);
        }
      }
    }
  }

  // 2. G6: Polish non-Thracian < 3% in Iron Age
  const iaSubPies = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
    granularity: 'subgroup',
    worldScope: 'europe',
    includePeriphery: true,
    adcPenalty: 0.25,
    knownGroupPinning: true,
    extraAncient: eur.ancientCohorts,
    extraModern: eur.modernPopulations,
  });
  const modPolishIa = iaSubPies.find(p => p.id === 'mod_polish');
  if (!modPolishIa) {
    failures.push('G6: missing mod_polish in iron_age/subgroup');
  } else {
    const thracian = modPolishIa.slices.find(s => s.key === 'Thracian')?.share ?? 0;
    if (thracian >= 0.03) {
      failures.push(`G6: mod_polish iron_age/subgroup Thracian = ${(thracian * 100).toFixed(2)}% >= 3.0%`);
    }
  }

  // 3. m74-5: Volhynian Wysocko / Trzciniec separated from Lusatian & non-Lusatian Slavic territories
  const rovantsi = g25.ANCIENT_COHORTS.find(c => c.id === 'lus_ua_rovantsi');
  if (!rovantsi || /Lusatian/i.test(`${rovantsi.parentGroup} ${rovantsi.subgroup ?? ''}`)) {
    failures.push('m74-5: lus_ua_rovantsi (Volhynia) must not be classified under Lusatian');
  }
  for (const a of eur.ancientCohorts) {
    if (
      (/^Poland_BA_Trzciniec/i.test(a.rawKey) || /^Ukraine_IA_Lusatian/i.test(a.rawKey)) &&
      /Lusatian/i.test(`${a.parentGroup} ${a.subgroup ?? ''}`)
    ) {
      failures.push(`m74-5: ${a.id} (${a.rawKey}) must not be classified under Lusatian`);
    }
  }
  const slavicCities = [
    ['Warsaw', 21.01, 52.23],
    ['Krakow', 19.94, 50.06],
    ['Minsk', 27.56, 53.9],
    ['Kyiv', 30.52, 50.45],
    ['Lviv', 24.03, 49.84],
  ];
  for (const basis of ['copper_bronze', 'iron_age']) {
    for (const gran of ['parent', 'subgroup']) {
      const hyb = g25.computeHybridTerritoryMap('modern', basis, 'europe', {
        granularity: gran,
        worldScope: 'europe',
        includePeriphery: true,
        adcPenalty: 0.25,
        knownGroupPinning: true,
        extraAncient: eur.ancientCohorts,
        extraModern: eur.modernPopulations,
      });
      for (const [city, lon, lat] of slavicCities) {
        const primary = sampleGridCell(hyb, lon, lat);
        if (!primary || /Lusatian/i.test(primary)) {
          failures.push(`m74-5: Slavic territory ${city} shaded as "${String(primary)}" in modern->${basis}/${gran}`);
        }
      }
    }
  }

  // 4. M73 Phase A M64 .ohge v1 invariants (including H19-B-03 GenomeAsia & country-centroid enforcement + H19-B-09 Levant)
  let roopkundChecked = 0;
  let moroccoInSpainCount = 0;
  let sudanOverflowCount = 0;
  let n1UnexcludedCount = 0;
  let maxN1KdeDelta = 0;
  let ignoreLeaks = 0;
  let contLcLeaks = 0;
  let embargoedDoiLeaks = 0;
  let m64PreprintLeaks = 0;
  let m64GenomeAsiaLeaks = 0;
  let m64CentroidDumps = 0;
  let m64LevantFlattened = 0;
  let m64CapOFalseOutliers = 0;
  const trueOutRe = /(?:(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|_))/;
  const capORe = /_(?:O[a-z]+)/;

  const isBannedCentroid = (row) =>
    BANNED_PURE_CENTROIDS.some(([, cLat, cLon]) => Math.abs(row.lat - cLat) <= 0.03 && Math.abs(row.lon - cLon) <= 0.03) ||
    BANNED_INDIGENOUS_CAPITAL_CENTROIDS.some(
      ([, cLat, cLon, re]) =>
        Math.abs(row.lat - cLat) <= 0.03 && Math.abs(row.lon - cLon) <= 0.03 && re.test(`${row.groupId} ${row.display}`),
    );

  for (const entry of m64Manifest.M64_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(SHARDS_DIR, ...entry.shardPath.split('/'))));
    const dec = ohge.decodeOhgeShard(raw, { expectedFileSha256: entry.sha256File });
    let activeAllWeight = 0;
    let activeGt1Weight = 0;
    for (const row of dec.pooledRows) {
      if (row.groupId === 'Ignore' || /^Ignore_/i.test(row.groupId)) ignoreLeaks++;
      if (/(?:_cont|_lc)(?:$|[._])/i.test(row.groupId) && !/_LC(?:$|[._])/.test(row.groupId)) contLcLeaks++;
      if (/^GenomeAsia_/i.test(row.groupId)) m64GenomeAsiaLeaks++;
      if (!row.excludeFromKde && entry.epoch === 'modern' && isBannedCentroid(row)) m64CentroidDumps++;
      if (row.country === 'Israel' && /Gerizim|Samaritan|Druze/i.test(`${row.site} ${row.groupId} ${row.display}`)) {
        m64LevantFlattened++;
      }
      if (row.isOutlier && !trueOutRe.test(row.groupId) && capORe.test(row.groupId)) m64CapOFalseOutliers++;
      for (const d of row.dois) {
        if (ohge.EMBARGOED_DOI_SET.has(d.toLowerCase())) embargoedDoiLeaks++;
        if (PREPRINT_DOI_RE.test(d)) m64PreprintLeaks++;
      }
      if (/Roopkund/i.test(`${row.groupId} ${row.display}`)) {
        roopkundChecked++;
        if (!row.excludeFromKde) {
          failures.push(`M73: Roopkund row ${row.id} is not excluded from KDE`);
        }
      }
      if (row.id === 'm64bp_pre_men_morocco_026c1936' || (row.country === 'Morocco' && row.lat > 35.9 && row.lon > -5.6 && row.lon < -1.0)) {
        moroccoInSpainCount++;
      }
      if (entry.worldScope === 'sub_saharan_africa' && row.lat > 22.5) {
        sudanOverflowCount++;
      }
      if (row.n === 1 && !row.excludeFromKde) {
        n1UnexcludedCount++;
      }
      if (!row.excludeFromKde) {
        activeAllWeight += row.effectiveN;
        if (row.n > 1) activeGt1Weight += row.effectiveN;
      }
    }
    const delta = Math.abs(activeAllWeight - activeGt1Weight);
    if (delta > maxN1KdeDelta) maxN1KdeDelta = delta;
  }

  if (roopkundChecked === 0) failures.push('M73: expected >= 1 Roopkund-B row verified');
  if (moroccoInSpainCount !== 0) failures.push(`M73: Morocco-in-Spain leaks = ${moroccoInSpainCount}`);
  if (sudanOverflowCount !== 0) failures.push(`M73: sub_saharan_africa rows with lat > 22.5N = ${sudanOverflowCount}`);
  if (n1UnexcludedCount !== 0) failures.push(`M73: unexcluded n=1 rows = ${n1UnexcludedCount}`);
  if (maxN1KdeDelta !== 0) failures.push(`M73: n=1 KDE surface delta = ${maxN1KdeDelta.toFixed(6)} !== 0.000000`);
  if (ignoreLeaks !== 0) failures.push(`M73: Ignore leaks = ${ignoreLeaks}`);
  if (contLcLeaks !== 0) failures.push(`M73: _cont/_lc leaks = ${contLcLeaks}`);
  if (embargoedDoiLeaks !== 0) failures.push(`M73: embargoed DOI leaks = ${embargoedDoiLeaks}`);
  if (m64PreprintLeaks !== 0) failures.push(`M64: preprint DOI leaks = ${m64PreprintLeaks}`);
  if (m64GenomeAsiaLeaks !== 0) failures.push(`H19-B-03: M64 GenomeAsia country-centroid rows = ${m64GenomeAsiaLeaks}`);
  if (m64CentroidDumps !== 0) failures.push(`H19-B-03: M64 active national-capital/country centroid dumps = ${m64CentroidDumps}`);
  if (m64LevantFlattened !== 0) failures.push(`H19-B-09: M64 Levantine Druze/Samaritan flattened under Israel = ${m64LevantFlattened}`);
  if (m64CapOFalseOutliers !== 0) failures.push(`H19-B-08: M64 falsely quarantined _O[a-z]+ rows = ${m64CapOFalseOutliers}`);

  // 5. M73 Phase B unified .ohge v1 shards (94 shards, 17,663 zero-GenomeAsia zero-preprint cohorts, <= 1,200,000 B)
  let m73Rows = 0;
  let m73Individuals = 0;
  let m73Bytes = 0;
  let m73C14Violations = 0;
  let m73N1Unexcluded = 0;
  let m73MaxN1KdeDelta = 0;
  let m73IgnoreLeaks = 0;
  let m73ContLcLeaks = 0;
  let m73EmbargoedLeaks = 0;
  let m73PreprintLeaks = 0;
  let m73GenomeAsiaLeaks = 0;
  let m73CentroidDumps = 0;
  let m73LevantFlattened = 0;
  let m73MoroccoSpain = 0;
  let m73SudanOverflow = 0;
  let m73RoopkundChecked = 0;
  let m73CrossTrackDups = 0;
  const m73TaKeys = new Set();
  const m73TbKeys = [];

  for (const entry of m73Manifest.M73_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M73_SHARDS_DIR, ...entry.shardPath.split('/'))));
    m73Bytes += raw.length;
    const dec = ohge.decodeOhgeShard(raw, { expectedFileSha256: entry.sha256File });
    const bounds = CANONICAL_EPOCH_BOUNDS[entry.epoch];
    let activeAllW = 0;
    let activeGt1W = 0;
    for (const row of dec.pooledRows) {
      m73Rows++;
      m73Individuals += row.n;
      const k = `${entry.epoch}|${row.country.toLowerCase()}|${row.site.toLowerCase()}|${row.groupId.toLowerCase()}`;
      if (entry.track === 'track_a') m73TaKeys.add(k);
      else m73TbKeys.push(k);
      if (row.groupId === 'Ignore' || /^Ignore_/i.test(row.groupId)) m73IgnoreLeaks++;
      if (/(?:_cont|_lc)(?:$|[._])/i.test(row.groupId) && !/_LC(?:$|[._])/.test(row.groupId)) m73ContLcLeaks++;
      if (/^GenomeAsia_/i.test(row.groupId)) m73GenomeAsiaLeaks++;
      if (!row.excludeFromKde && entry.epoch === 'modern' && isBannedCentroid(row)) m73CentroidDumps++;
      if (row.country === 'Israel' && /Gerizim|Samaritan|Druze/i.test(`${row.site} ${row.groupId} ${row.display}`)) {
        m73LevantFlattened++;
      }
      for (const d of row.dois) {
        if (ohge.EMBARGOED_DOI_SET.has(d.toLowerCase())) m73EmbargoedLeaks++;
        if (PREPRINT_DOI_RE.test(d)) m73PreprintLeaks++;
      }
      if (!bounds || row.dateMeanCe < bounds[0] || row.dateMeanCe > bounds[1]) m73C14Violations++;
      if (/Roopkund/i.test(`${row.groupId} ${row.display}`)) {
        m73RoopkundChecked++;
        if (!row.excludeFromKde) failures.push(`M73-B: Roopkund row ${row.id} is not excluded from KDE`);
      }
      if (row.country === 'Morocco' && row.lat > 35.9 && row.lon > -5.6 && row.lon < -1.0) m73MoroccoSpain++;
      if (entry.worldScope === 'sub_saharan_africa' && row.lat > 22.5) m73SudanOverflow++;
      if (row.n === 1 && !row.excludeFromKde) m73N1Unexcluded++;
      if (!row.excludeFromKde) {
        activeAllW += row.effectiveN;
        if (row.n > 1) activeGt1W += row.effectiveN;
      }
    }
    const delta = Math.abs(activeAllW - activeGt1W);
    if (delta > m73MaxN1KdeDelta) m73MaxN1KdeDelta = delta;
  }
  for (const k of m73TbKeys) {
    if (m73TaKeys.has(k)) m73CrossTrackDups++;
  }

  if (m73Manifest.M73_SHARD_MANIFEST.shards.length !== 94) {
    failures.push(`M73-B: expected 94 shards, got ${m73Manifest.M73_SHARD_MANIFEST.shards.length}`);
  }
  if (m73Rows !== m73Manifest.M73_SHARD_MANIFEST.totalUniqueCohorts || m73Rows !== 17663) {
    failures.push(`M73-B: expected 17,663 unique cohorts, got ${m73Rows} (manifest=${m73Manifest.M73_SHARD_MANIFEST.totalUniqueCohorts})`);
  }
  if (m73Individuals !== m73Manifest.M73_SHARD_MANIFEST.totalUniqueIndividuals) {
    failures.push(`M73-B: manifest totalUniqueIndividuals (${m73Manifest.M73_SHARD_MANIFEST.totalUniqueIndividuals}) != actual shard sum (${m73Individuals})`);
  }
  if (m73Bytes > 1_200_000) failures.push(`M73-B: total bytes ${m73Bytes} exceeds 1,200,000 B`);
  if (m73C14Violations !== 0) failures.push(`M73-B: C14-epoch violations = ${m73C14Violations}`);
  if (m73N1Unexcluded !== 0) failures.push(`M73-B: unexcluded n=1 rows = ${m73N1Unexcluded}`);
  if (m73MaxN1KdeDelta !== 0) failures.push(`M73-B: n=1 KDE delta = ${m73MaxN1KdeDelta.toFixed(6)} !== 0.000000`);
  if (m73IgnoreLeaks !== 0) failures.push(`M73-B: Ignore leaks = ${m73IgnoreLeaks}`);
  if (m73ContLcLeaks !== 0) failures.push(`M73-B: _cont/_lc leaks = ${m73ContLcLeaks}`);
  if (m73EmbargoedLeaks !== 0) failures.push(`M73-B: embargoed DOI leaks = ${m73EmbargoedLeaks}`);
  if (m73PreprintLeaks !== 0) failures.push(`M73-B: preprint DOI leaks = ${m73PreprintLeaks}`);
  if (m73GenomeAsiaLeaks !== 0) failures.push(`H19-B-03: M73 GenomeAsia centroid rows = ${m73GenomeAsiaLeaks}`);
  if (m73CentroidDumps !== 0) failures.push(`H19-B-03: M73 active national-capital/country centroid dumps = ${m73CentroidDumps}`);
  if (m73LevantFlattened !== 0) failures.push(`H19-B-09: M73 Levantine Druze/Samaritan flattened under Israel = ${m73LevantFlattened}`);
  if (m73CrossTrackDups !== 0) failures.push(`M73-B: Track B-in-Track A duplicates = ${m73CrossTrackDups}`);
  if (m73MoroccoSpain !== 0) failures.push(`M73-B: Morocco-in-Spain leaks = ${m73MoroccoSpain}`);
  if (m73SudanOverflow !== 0) failures.push(`M73-B: sub_saharan_africa lat > 22.5N = ${m73SudanOverflow}`);
  if (m73RoopkundChecked === 0) failures.push('M73-B: expected >= 1 Roopkund row verified');

  // 6. M89 Wave 3C high-density .ohge v2 shards (93 shards + shared-dict.ohge, 23,687 cohorts, 72,143 individuals, <= 1,850,000 B)
  const m89Manifest = await imp('m89Manifest.js');
  const m89Citations = await imp('m89Citations.js');
  const m89Loader = await imp('m89Loader.js');
  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  let m89Rows = 0;
  let m89Individuals = 0;
  let m89KdeActive = 0;
  let m89MtIHaploRows = 0;
  let m89Bytes = sharedDictRaw.length;
  const m89CellCounts = Object.create(null);
  let m89BadMtKeys = 0;
  let m89BinRenamedDups = 0;
  let m89N1SiteVariantDups = 0;
  let m89CrossTrackN1Dups = 0;
  let m89DoiSlugLeaks = 0;
  let m89AadrMultiLibDups = 0;
  let m89TruncatedSiteLeaks = 0;
  const m89AllRows = [];
  let m89WithinN1BaseDups = 0;
  let m89CrossN1BaseDups = 0;
  let m89WithinTrailingTokDups = 0;
  let m89CrossTrailingTokDups = 0;
  let m89TrackANearVecDups = 0;
  const m89ValidMtRe =
    /^(?:L[0-6](?:[a-z0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|(?:HV|JT|CZ|pre-?HV|pre-?JT)(?:[0-9+\-*@'(_][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|[A-KM-Z](?:[0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,25})?)$/;
  const m89BannedMtRe =
    /^(?:rCRS|Hindet|H-?indet|indet|undetermined|unknown|other|na|n\/a|none|female|male|low|fail|pass)$/i;
  const m89TruncSiteRe =
    /^(?:Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)$/;
  const m89DoiSlugRe = /\bs(?:415\d\d|41467|13059)-\d{3}-\d+/i;
  const m89SeenAadrLib = new Set();
  const m89SeenTrailGlobalTa = new Set();
  const m89SeenTrailGlobalTb = new Set();
  const m89SeenTrailScopedTa = new Map();
  const m89SeenTrailScopedTb = new Map();
  const m89TaVecBuckets = new Map();
  const m89SeenN1Ta = new Map();
  const m89SeenN1Tb = new Map();
  const m89SufN1ByBaseTa = new Map();
  const m89SufN1ByBaseTb = new Map();
  const m89SufN1BySiteDoiTa = new Map();
  const m89SufN1BySiteDoiTb = new Map();
  const m89TaSufN1BySite = new Map();
  const m89AllTaN1 = [];
  const m89AllTbN1 = [];
  const m89TbRowsForCrossSet = [];
  const m89PooledByKey = new Map();
  const m89N1GeoByCell = new Map();
  let m89LiteralDupLeaks = 0;
  let m89PooledPlaceholderDups = 0;
  let m89PrefixN1Dups = 0;
  const m89TaN1ByKey = new Map();
  const m89TbN1Rows = [];
  const m89TaN1ByBase = new Map();
  const m89TbN1BaseRows = [];
  let m89C14Violations = 0;
  let m89Nlt3Unexcluded = 0;
  let m89MaxKdeDelta = 0;
  let m89IgnoreLeaks = 0;
  let m89ContLcLeaks = 0;
  let m89EmbargoedLeaks = 0;
  let m89PreprintLeaks = 0;
  let m89GenomeAsiaLeaks = 0;
  let m89CentroidDumps = 0;
  let m89LevantFlattened = 0;
  let m89OrphanDois = 0;
  let m89MoroccoSpain = 0;
  let m89SudanOverflow = 0;
  let m89CrossTrackDups = 0;
  let m89CrossTrackSampleIdDups = 0;
  let m89WithinTrackSampleIdDups = 0;
  let m89TrackAVecDups = 0;
  let m89CoordEnvelopeLeaks = 0;
  let m89TrackBCrossCountryTimeVecDups = 0;
  let m89MergedCrossTrackDups = 0;
  let m89NonPreSitePoolC14Over1000 = 0;
  const m89TrackBVecMap = new Map();
  const m89TaMergedToks = new Set();
  const m89TbMergedToks = new Set();
  const m89ExpandMerged = s => {
    const out = [];
    const stripped = String(s ?? '').replace(/_(?:a\d{4}(?:_[a-z])?|ss|udg|half|sg|dg|ag|wga)$/i, '');
    const m = stripped.match(/(?:^|_)([A-Za-z]{2,4})(\d{3})[_-](\d{3})[._-]mer(?:ged)?$/i);
    if (m) {
      out.push(`${m[1].toLowerCase()}${m[2]}`, `${m[1].toLowerCase()}${m[3]}`);
    } else {
      const m2 = stripped.match(/(?:^|_)([A-Za-z]{2,4})(\d{3})(\d{3})merged$/i);
      if (m2) out.push(`${m2[1].toLowerCase()}${m2[2]}`, `${m2[1].toLowerCase()}${m2[3]}`);
      else {
        const tail = stripped.split('_').at(-1);
        if (tail && /^[A-Za-z]{2,4}\d{3}$/i.test(tail)) out.push(tail.toLowerCase());
      }
    }
    return out;
  };
  let m89DisplayNMismatches = 0;
  let m89TruncatedCountryLeaks = 0;
  let m89TruncatedDisplayLeaks = 0;
  let m89PlaceholderGroupLeaks = 0;
  let m89ScopeRoutingLeaks = 0;
  let m89GeoBboxLeaks = 0;
  let m89PrehistCrossWireLeaks = 0;
  let m89DateSanityLeaks = 0;
  let m89C14SpanLeaks = 0;
  let m89ControlCharLeaks = 0;
  let m89HtmlEntityLeaks = 0;
  let m89CountryTypoLeaks = 0;
  let m89HaploPlaceholderLeaks = 0;
  let m89RawIsoggYKeys = 0;
  let m89NonCanonicalYKeys = 0;
  let m89Other100YRows = 0;
  let m89ModernSingleCladeYSpikes = 0;
  let m89DoubledCountryPrefixLeaks = 0;
  let m89DuplicateIds = 0;
  const m89RawIsoggYRe = /^[A-Z]\d[a-z]\d[a-z]\d|~|\?|\*$/;
  const m89DoubledWordRe = /^([A-Z][a-z]+)\s+\1\b/;
  const m89CanonicalNonOtherY = new Set(
    g25.HAPLOGROUP_SUBCLADE_KEY.map(k => k.id).filter(id => id !== 'Other'),
  );
  const m89SeenIds = new Set();
  const m89TaTriples = new Set();
  const m89TbTriples = [];
  const m89TaSampleIds = new Map();
  const m89TbSampleIdsSeen = new Map();
  const m89AddTok = (map, tok, r) => {
    const l = map.get(tok);
    if (l) l.push(r);
    else map.set(tok, [r]);
  };
  const m89HasUnprovenTok = (map, tok, r) => {
    const l = map.get(tok);
    return Boolean(l && l.some(p => p.id !== r.id && !m89TwoPeople(p, r)));
  };
  const m89TbSampleIds = [];
  const m89TaVecs = new Set();
  const m89UsedDois = new Set();
  const m89TrackBModernDois = new Set();
  const m89TrackBOpenPca25Dois = new Set();
  let m89RocaRadaCcByCount = 0;
  let m89RocaRadaCc0Count = 0;
  const m89ByScope = Object.create(null);
  const m89ByEpoch = Object.create(null);
  const m89AmericasFlipRe =
    /(?<![A-Za-z\u00C0-\u024F])(?:Cuba|Mexico|Mexican|Peru|Peruvian|Brazil|Argentina|Chile|Colombia|Ecuador|Bolivia|Cueva\s+de\s+los\s+Esqueletos)(?![A-Za-z\u00C0-\u024F])/i;
  const m89SouthAsiaInMenaRe =
    /^(?:India\b(?!\s*\/\s*Iran)|Gujarat\b|Karnataka\b|Maharashtra\b|Chhattisgarh\b|Punjab\b|Rajasthan\b|Jammu\s+and\s+Kashmir\b|Kashmir\b|Lakshadweep\b|Pakistan\s*\(|Pakistan\s*\/\s*India\b|West\s+Punjab\b)/i;
  const m89AfricaInMenaRe =
    /\b(?:West\s+Africa|Gambia|Senegal|Nigeria|Eritrea|Guinea\s*\/\s*Mali|Mali\s*\/\s*Senegal|Chad\s*\/\s*Niger|Chad\s*\/\s*Sudan|Sudan\s*\/\s*Chad|northern\s+Sudan)\b/i;
  const m89MenaInEuropeRe =
    /^(?:Turkey|southeastern\s+Turkey|North\s+Lebanon|Iraq\b|Syria\b|Kurdistan\b|Northern\s+Armenia|Armenia\b|Nagorno-Karabakh\b|Azerbaijan\b|(?:western\s+)?Georgia\b)/i;
  const m89SeaMisroutedRe = /^(?:Myanmar|Thailand|Laos|Cambodia|Vietnam)\b/i;
  const m89TruncDisplayRe =
    /^(?:Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)\s/;
  const m89CrossWireRe = /England_Saxon|Scotland_Pict|Sarmatian|Saltiv_Bulgars|EarlyMedieval|Angara_Medieval/i;
  const m89BannedCountryTypos = new Set([
    'Kyrgyzystan', 'Lakshwadeep', 'Chattisgarh/ Madhya Pradesh', 'Chattishgarh', 'Maharastra',
    'SouthAfrica', 'SierraLeone', 'Madhya_Pradesh', 'Jammu_and_Kashmir', 'Jammu & Kashmir',
    'Bosnia & Herzegovina', 'Bosnia-Herzegovina', 'St.Lucia', 'Faroes', 'UAE',
  ]);

  for (const [, cRec] of Object.entries(m89Citations.M89_CITATIONS)) {
    if (/&(?:amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(`${cRec.authors} ${cRec.title} ${cRec.journal}`)) {
      m89HtmlEntityLeaks++;
    }
  }
  for (const c of sharedDict.countries) {
    if (m89BannedCountryTypos.has(c)) m89CountryTypoLeaks++;
  }
  for (const tbl of [sharedDict.yShares, sharedDict.mtShares]) {
    for (const sh of tbl) {
      for (const hk of Object.keys(sh)) {
        if (/\?$/.test(hk.trim()) || /^other$/i.test(hk.trim())) m89HaploPlaceholderLeaks++;
      }
    }
  }
  for (const sh of sharedDict.yShares) {
    for (const hk of Object.keys(sh)) {
      if (m89RawIsoggYRe.test(hk)) m89RawIsoggYKeys++;
      if (!m89CanonicalNonOtherY.has(hk)) m89NonCanonicalYKeys++;
    }
  }
  for (const sh of sharedDict.mtShares) {
    for (const hk of Object.keys(sh)) {
      if (/^[0-9.+\-]/.test(hk) || /\dE[-+]\d/i.test(hk) || m89BannedMtRe.test(hk) || !m89ValidMtRe.test(hk)) {
        m89BadMtKeys++;
      }
    }
  }

  // The label checks below would read LP116_14 and LP117_11 as one person. The ledger knows better.
  const m89Decoded = m89Manifest.M89_SHARD_MANIFEST.shards.flatMap(entry =>
    m89Loader
      .decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, ...entry.shardPath.split('/')))),
        sharedDict,
      )
      .pooledRows.filter(r => !(entry.epoch !== 'modern' && r.groupId.startsWith('SitePool_'))),
  );
  const m89ProvenIds = new Set([...reconcileWithLedger(m89Decoded, readLedger()).personByPin.keys()].map(r => r.id));
  const m89TwoPeople = (a, b) => m89ProvenIds.has(a.id) && m89ProvenIds.has(b.id);
  const expectedOpenPcaSha = m89Manifest.M89_SHARD_MANIFEST.openPca25Basis?.paneBasisSha256 ?? '';
  let m89SitePoolAnchors = 0;
  let m89OpenPca25SitePoolAnchors = 0;
  let m89BasisViolations = 0;
  let m89InvalidSitePoolAnchors = 0;
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, ...entry.shardPath.split('/'))));
    m89Bytes += raw.length;
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    if (entry.track === 'track_b' && dec.header.vectorDims > 0) {
      if (
        dec.header.basisCode !== 3 ||
        dec.header.basisKind !== 'open_pane_25d' ||
        !dec.paneMeta ||
        dec.paneMeta.paneBasisSha256 !== expectedOpenPcaSha
      ) {
        m89BasisViolations++;
      }
    } else if (entry.track === 'track_a' && dec.header.basisCode !== 1) {
      m89BasisViolations++;
    }
    const bounds = CANONICAL_EPOCH_BOUNDS[entry.epoch];
    let activeAllW = 0;
    let activeValidW = 0;
    const shardSeenBin = new Set();
    for (const row of dec.pooledRows) {
      if (Array.isArray(row.coords) && row.coords.some(v => !Number.isFinite(v) || Math.abs(v) > 0.85)) {
        m89CoordEnvelopeLeaks++;
      }
      const isSitePool = entry.epoch !== 'modern' && row.groupId.startsWith('SitePool_');
      if (isSitePool) {
        m89SitePoolAnchors++;
        if (entry.track === 'track_b') m89OpenPca25SitePoolAnchors++;
        if (entry.epoch !== 'prehistoric' && row.cal14cMaxCe - row.cal14cMinCe > 1000) {
          m89NonPreSitePoolC14Over1000++;
        }
        const tierOk = row.groupId.startsWith('SitePool_T1_')
          ? row.n >= 3 && row.effectiveN >= 3.0
          : row.groupId.startsWith('SitePool_T2_')
            ? row.n === 2 && row.effectiveN === 2.0
            : row.groupId.startsWith('SitePool_T3_')
              ? row.n === 1 && row.effectiveN === 1.0
              : row.n >= 3 && row.effectiveN >= 3.0;
        if (
          !tierOk ||
          row.isOutlier ||
          row.isMinorityDiasporaEnclave ||
          row.excludeFromKde ||
          !Array.isArray(row.coords) ||
          row.coords.length !== 25
        ) {
          m89InvalidSitePoolAnchors++;
        }
      } else {
        m89AllRows.push(row);
        if (entry.epoch !== 'modern') {
          const mToks = m89ExpandMerged(row.groupId);
          const mSet = entry.track === 'track_a' ? m89TaMergedToks : m89TbMergedToks;
          for (const mt of mToks) mSet.add(`${row.country.toLowerCase()}|${mt}`);
          if (entry.track === 'track_b' && Array.isArray(row.coords) && row.coords.length === 25) {
            const vk = row.coords.map(v => Math.round(v * 10000)).join(',');
            const prev = m89TrackBVecMap.get(vk);
            if (prev) {
              if (prev.country !== row.country || Math.abs(prev.dateMeanCe - row.dateMeanCe) > 500) {
                m89TrackBCrossCountryTimeVecDups++;
              }
            } else {
              m89TrackBVecMap.set(vk, row);
            }
          }
        }
      }
      if (!row.excludeFromKde) {
        m89KdeActive++;
        const roopText = `${row.site} ${row.groupId} ${row.display}`;
        if (
          /roopkund[_-]?[bc](?:$|[^a-z])/i.test(roopText) ||
          (/(?:^|[^a-z])roopkund(?:$|[^a-z])/i.test(roopText) && (entry.epoch === 'early_modern' || row.dateMeanCe >= 1500))
        ) {
          failures.push(`M89 Q-18 Roopkund-B/C early-modern migrant leak with excludeFromKde=false: ${row.id} (${row.groupId})`);
        }
        if (
          entry.epoch !== 'modern' &&
          /(?:^|[^A-Za-z])(?:erfurt|tarrega|ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|jewish|christianorjewish|romani|sinti|kalderash|parsi|pogrom)(?:$|[^A-Za-z])/i.test(roopText)
        ) {
          failures.push(`M89 Q-18 minority diaspora enclave leak with excludeFromKde=false: ${row.id} (${row.groupId})`);
        }
      }
      if (row.mtSubcladeShares && Object.keys(row.mtSubcladeShares).some(k => /^I(?:$|[0-9a-z'+*@_-])/.test(k))) {
        m89MtIHaploRows++;
      }
      if (m89DoiSlugRe.test(`${row.site} ${row.groupId} ${row.display}`)) m89DoiSlugLeaks++;
      if (m89TruncSiteRe.test(row.site)) m89TruncatedSiteLeaks++;
      M89_AADR_LIB_RE.lastIndex = 0;
      const rowAadr = new Set();
      let aadrLibM;
      while ((aadrLibM = M89_AADR_LIB_RE.exec(row.groupId)) !== null) {
        rowAadr.add(`${row.country.toLowerCase()}|${aadrLibM[1].toLowerCase()}`);
      }
      for (const lk of rowAadr) {
        if (m89SeenAadrLib.has(lk)) m89AadrMultiLibDups++;
        m89SeenAadrLib.add(lk);
      }
      const sgOnly = m89StripBinOnly(row.groupId).toLowerCase();
      const sg = m89StripBin(row.groupId).toLowerCase();
      const bk = `${row.country.toLowerCase()}|${m89NormSite(row.site)}|${sgOnly}|${row.dateMeanCe}|${row.n}|${row.primaryDoi}`;
      if (shardSeenBin.has(bk)) m89BinRenamedDups++;
      shardSeenBin.add(bk);
      if (!isSitePool && row.n === 1) {
        const cLowN1 = row.country.toLowerCase();
        const tt = m89TrailingSampleTok(row.groupId);
        const rowToksN1 = m89ExtractSampleIdTokens(row);
        const trackSidSet = entry.track === 'track_a' ? m89TaSampleIds : m89TbSampleIdsSeen;
        const trackScopedMap = entry.track === 'track_a' ? m89SeenTrailScopedTa : m89SeenTrailScopedTb;
        if (tt) {
          if (M89_GLOBAL_ACC_RE.test(tt)) {
            const set = entry.track === 'track_a' ? m89SeenTrailGlobalTa : m89SeenTrailGlobalTb;
            if (set.has(tt) && !m89ProvenIds.has(row.id)) m89WithinTrailingTokDups++;
            if (!m89ProvenIds.has(row.id)) set.add(tt);
          } else {
            const cSc = `${cLowN1}:${tt}`;
            if (trackSidSet.has(cSc) && !rowToksN1.has(cSc) && !m89ProvenIds.has(row.id)) m89WithinTrailingTokDups++;
            const sk = `${cLowN1}|${tt}`;
            const prevs = trackScopedMap.get(sk);
            if (prevs && prevs.some(p => !m89TwoPeople(p, row) && m89ScopedCollide(p, row))) m89WithinTrailingTokDups++;
            if (!prevs) trackScopedMap.set(sk, [row]);
            else prevs.push(row);
          }
        }
        for (const tok of rowToksN1) {
          if (tok.includes(':')) {
            const prevs = trackScopedMap.get(tok.replace(':', '|'));
            if (prevs && prevs.some(p => p.id !== row.id && !m89TwoPeople(p, row) && m89ScopedCollide(p, row))) m89WithinTrackSampleIdDups++;
          }
        }
        const nk = `${cLowN1}|${sg}`;
        const trackSeenN1 = entry.track === 'track_a' ? m89SeenN1Ta : m89SeenN1Tb;
        const prevList = trackSeenN1.get(nk);
        if (
          prevList &&
          prevList.some(
            p =>
              !m89TwoPeople(p, row) &&
              Math.abs(p.dateMeanCe - row.dateMeanCe) <= 100 &&
              (p.primaryDoi === row.primaryDoi || (!m89HasSampleSuffix(p) && !m89HasSampleSuffix(row) && p.dateMeanCe === row.dateMeanCe)) &&
              m89SameOrPlaceholderSite(p, row) &&
              Math.hypot(p.lat - row.lat, p.lon - row.lon) <= 0.05,
          )
        ) {
          m89N1SiteVariantDups++;
        }
        if (!prevList) trackSeenN1.set(nk, [row]);
        else prevList.push(row);
        const nbk = `${cLowN1}|${row.dateMeanCe}|${row.primaryDoi}|${m89CollapseDupTail(m89BaseNoSample(row.groupId, 1))}`;
        const trackSufBase = entry.track === 'track_a' ? m89SufN1ByBaseTa : m89SufN1ByBaseTb;
        const trackSufSiteDoi = entry.track === 'track_a' ? m89SufN1BySiteDoiTa : m89SufN1BySiteDoiTb;
        if (m89HasSampleSuffix(row)) {
          let sl = trackSufBase.get(nbk);
          if (!sl) { sl = []; trackSufBase.set(nbk, sl); }
          sl.push(row);
          const sb = m89NormSiteBase(row.site);
          if (sb.length >= 4) {
            let sdl = trackSufSiteDoi.get(`${cLowN1}|${sb}|${row.primaryDoi}`);
            if (!sdl) { sdl = []; trackSufSiteDoi.set(`${cLowN1}|${sb}|${row.primaryDoi}`, sdl); }
            sdl.push(row);
            if (entry.track === 'track_a') {
              let tsl = m89TaSufN1BySite.get(`${cLowN1}|${sb}`);
              if (!tsl) { tsl = []; m89TaSufN1BySite.set(`${cLowN1}|${sb}`, tsl); }
              tsl.push(row);
            }
          }
        }
        if (entry.track === 'track_a') {
          m89AllTaN1.push(row);
          let lst = m89TaN1ByKey.get(nk);
          if (!lst) { lst = []; m89TaN1ByKey.set(nk, lst); }
          lst.push(row);
          let bl = m89TaN1ByBase.get(nbk);
          if (!bl) { bl = []; m89TaN1ByBase.set(nbk, bl); }
          bl.push(row);
        } else {
          m89AllTbN1.push(row);
          m89TbN1Rows.push([nk, row]);
          m89TbN1BaseRows.push([nbk, row]);
        }
      }
      m89Rows++;
      if (!isSitePool) m89Individuals += row.n;
      m89ByScope[entry.worldScope] = (m89ByScope[entry.worldScope] ?? 0) + 1;
      m89ByEpoch[entry.epoch] = (m89ByEpoch[entry.epoch] ?? 0) + 1;
      const cellKey = `${entry.epoch}|${entry.worldScope}`;
      if (!isSitePool) m89CellCounts[cellKey] = (m89CellCounts[cellKey] ?? 0) + 1;
      if (m89SeenIds.has(row.id)) m89DuplicateIds++;
      m89SeenIds.add(row.id);
      for (const tf of [row.id, row.display, row.country, row.site, row.groupId]) {
        for (let ci = 0; ci < tf.length; ci++) {
          const cc = tf.charCodeAt(ci);
          if (cc < 0x20 || cc === 0x7f) { m89ControlCharLeaks++; break; }
        }
      }
      if (row.country.length <= 3) m89TruncatedCountryLeaks++;
      if (m89TruncDisplayRe.test(row.display)) m89TruncatedDisplayLeaks++;
      if (m89DoubledWordRe.test(row.display) || row.display.startsWith(`${row.country} ${row.country} `)) {
        m89DoubledCountryPrefixLeaks++;
      }
      if (row.ySubcladeShares) {
        const yks = Object.keys(row.ySubcladeShares);
        for (const yk of yks) {
          if (m89RawIsoggYRe.test(yk)) m89RawIsoggYKeys++;
          if (!m89CanonicalNonOtherY.has(yk)) m89NonCanonicalYKeys++;
        }
        if (entry.epoch === 'modern' && row.n >= 2 && yks.length === 1 && row.ySubcladeShares[yks[0]] >= 0.99) {
          m89ModernSingleCladeYSpikes++;
        }
        const mRoll = g25.rollupSubcladesToMacro(row.ySubcladeShares);
        const aRoll = g25.rollupSubcladesToAncestral(row.ySubcladeShares);
        if ((mRoll.Other ?? 0) >= 0.99 || (aRoll.Other ?? 0) >= 0.99) m89Other100YRows++;
      }
      if (/^(?:ND|NA|N\/A|NONE|UNKNOWN)$/i.test(row.groupId)) m89PlaceholderGroupLeaks++;
      if (M89_LITERAL_DUP_RE.test(row.groupId)) m89LiteralDupLeaks++;
      if (row.primaryDoi === '10.1016/j.isci.2022.104094' && row.dateMeanCe > 0) m89DateSanityLeaks++;
      if (row.primaryDoi === '10.1186/s13059-025-03509-6' && row.dateMeanCe <= -6000) m89DateSanityLeaks++;
      if (/Rome_Imperial/i.test(row.groupId) && row.dateMeanCe === -200) m89DateSanityLeaks++;
      if (row.n >= 2 && !isSitePool) {
        const pk = `${row.country.toLowerCase()}|${m89StripBinOnly(m89StripLib(row.groupId)).toLowerCase()}`;
        const prevP = m89PooledByKey.get(pk);
        if (prevP) {
          if (
            prevP.some(
              p =>
                m89PooledDatesCollide(p, row) &&
                m89SameOrPlaceholderSite(p, row) &&
                Math.hypot(p.lat - row.lat, p.lon - row.lon) <= 0.05,
            )
          ) {
            m89PooledPlaceholderDups++;
          }
          prevP.push(row);
        } else {
          m89PooledByKey.set(pk, [row]);
        }
      }
      if (!isSitePool && row.n === 1) {
        const nb = m89NormBasePrefix(row.groupId);
        const cLow = row.country.toLowerCase();
        const glat = Math.floor(row.lat * 10), glon = Math.floor(row.lon * 10);
        for (let dl = -1; dl <= 1; dl++) {
          for (let dn = -1; dn <= 1; dn++) {
            const arr = m89N1GeoByCell.get(`${cLow}|${row.primaryDoi}|${glat + dl}|${glon + dn}`);
            if (arr && arr.some(e => !m89TwoPeople(e.r, row) && (m89IsPrefixSupersededN1(row, nb, e.r, e.nb) || m89IsPrefixSupersededN1(e.r, e.nb, row, nb)))) {
              m89PrefixN1Dups++;
            }
          }
        }
        const gk = `${cLow}|${row.primaryDoi}|${glat}|${glon}`;
        let gArr = m89N1GeoByCell.get(gk);
        if (!gArr) { gArr = []; m89N1GeoByCell.set(gk, gArr); }
        gArr.push({ r: row, nb });
      }
      if (row.country === 'Croatia' && (row.lon < 12 || row.lon > 20 || entry.worldScope !== 'europe')) m89GeoBboxLeaks++;
      if (row.country === 'Iceland' && (row.lon > -12 || row.lon < -26)) m89GeoBboxLeaks++;
      if (Math.abs(row.lat - 59.28) < 0.02 && Math.abs(row.lon - (-2.43)) < 0.02 && row.country !== 'United Kingdom') m89GeoBboxLeaks++;
      if (row.lon > 0 && m89AmericasFlipRe.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.worldScope === 'mena' && m89SouthAsiaInMenaRe.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.worldScope === 'mena' && row.lat <= 22.5 && m89AfricaInMenaRe.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.worldScope === 'mena' && /^Kyrgyzstan\b/i.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.worldScope === 'europe' && m89MenaInEuropeRe.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.worldScope === 'mena' && /^Portugal\b/i.test(row.country)) m89ScopeRoutingLeaks++;
      if ((entry.worldScope === 'south_asia' || entry.worldScope === 'east_asia') && m89SeaMisroutedRe.test(row.country)) m89ScopeRoutingLeaks++;
      if (entry.track === 'track_a' && entry.epoch === 'prehistoric' && m89CrossWireRe.test(`${row.groupId} ${row.display}`)) {
        m89PrehistCrossWireLeaks++;
      }
      const dispNM = /\(n=(\d+)\)/.exec(row.display);
      if (dispNM && Number(dispNM[1]) !== row.n) m89DisplayNMismatches++;
      const gidNM = /\(n=(\d+)\)/.exec(row.groupId);
      if (gidNM && Number(gidNM[1]) !== row.n) m89DisplayNMismatches++;

      const dateTxt = `${row.groupId} ${row.display}`;
      if (/Holy_Roman_Empire/i.test(dateTxt) && row.dateMeanCe < 800) m89DateSanityLeaks++;
      else if (/Battle_of_Mursa_260_CE/i.test(dateTxt) && (row.dateMeanCe < 250 || row.dateMeanCe > 270)) m89DateSanityLeaks++;
      else if (/Roman_Empire[-_]Late_Antiquity|Late_Antiquity/i.test(dateTxt) && row.dateMeanCe < 0) m89DateSanityLeaks++;
      if (entry.epoch !== 'prehistoric' && row.cal14cMaxCe - row.cal14cMinCe > 5000) m89C14SpanLeaks++;
      if (
        !/(?<![A-Za-z0-9])(\d{3,5})[-_](\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.test(dateTxt) &&
        !/_p\d{2,4}B?CE/i.test(dateTxt)
      ) {
        const bpM = /(?<![A-Za-z0-9])(\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(dateTxt);
        if (bpM && Number(bpM[1]) <= 6000 && Math.abs(row.dateMeanCe - (1950 - Number(bpM[1]))) > 800) {
          m89DateSanityLeaks++;
        }
      }

      const triple = `${row.country.toLowerCase()}|${m89NormSite(row.site)}|${row.groupId.toLowerCase()}`;
      const rowSampleToks = m89ExtractSampleIdTokens(row);
      if (entry.track === 'track_a') {
        m89TaTriples.add(triple);
        for (const tok of rowSampleToks) {
          if (m89HasUnprovenTok(m89TaSampleIds, tok, row)) m89WithinTrackSampleIdDups++;
          m89AddTok(m89TaSampleIds, tok, row);
        }
        if (!isSitePool) {
          const q = row.coords.map(c => Math.round(c * 10000));
          const vk = q.join(',');
          if (m89TaVecs.has(vk)) m89TrackAVecDups++;
          m89TaVecs.add(vk);
          if (m89HasNear25dVec(m89TaVecBuckets, q)) m89TrackANearVecDups++;
          m89IndexNear25dVec(m89TaVecBuckets, q, row);
        }
      } else {
        m89TbTriples.push(triple);
        for (const tok of rowSampleToks) {
          if (m89HasUnprovenTok(m89TbSampleIdsSeen, tok, row)) m89WithinTrackSampleIdDups++;
          m89AddTok(m89TbSampleIdsSeen, tok, row);
        }
        if (rowSampleToks.size > 0) m89TbSampleIds.push([...rowSampleToks]);
        if (!isSitePool) {
          m89TbRowsForCrossSet.push({ row, toks: [...rowSampleToks], trail: row.n === 1 ? m89TrailingSampleTok(row.groupId) : null });
        }
      }
      if (row.groupId === 'Ignore' || /^Ignore_/i.test(row.groupId)) m89IgnoreLeaks++;
      if (/(?:_cont|_lc)(?:$|[._])/i.test(row.groupId) && !/_LC(?:$|[._])/.test(row.groupId)) m89ContLcLeaks++;
      if (!row.excludeFromKde && /_cont(?:am(?:inated)?)?(?:$|[._])/i.test(row.groupId)) m89ContLcLeaks++;
      if (entry.epoch === 'modern' && entry.track === 'track_b' && Array.isArray(row.coords) && row.coords.length === 25) {
        const pc1 = row.coords[0];
        if (entry.worldScope !== 'sub_saharan_africa' && entry.worldScope !== 'americas' && pc1 > 0.35) {
          failures.push(`M89 modern cross-continental OpenPCA-25 corruption on ${row.id} (${entry.worldScope} ${row.country}:${row.groupId}, PC1=${pc1})`);
        } else if (entry.worldScope === 'sub_saharan_africa' && pc1 < -0.15) {
          failures.push(`M89 modern Africa cross-continental OpenPCA-25 corruption on ${row.id} (${row.country}:${row.groupId}, PC1=${pc1})`);
        }
      }
      if (
        row.dois.some(
          d =>
            d === '10.1038/s41586-026-10437-3' ||
            d === '10.1016/j.cell.2026.10.041' ||
            d === '10.1016/j.isci.2026.117783' ||
            d === '10.1002/ajpa.70351' ||
            d === '10.1038/s42003-025-08073-0' ||
            d === '10.1016/j.ajhg.2024.10.022' ||
            d === '10.1016/j.isci.2025.113086' ||
            d === '10.1038/s41598-026-66094-z' ||
            d === '10.3389/fgene.2026.1864752',
        ) &&
        row.spdx !== 'CC-BY-4.0'
      ) {
        failures.push(`M89 SPDX attribution mismatch on ${row.id} (${row.dois.join(',')}): expected CC-BY-4.0, got ${row.spdx}`);
      }
      if (row.dois.includes('10.1186/s13059-025-03707-2')) {
        if (row.spdx === 'CC-BY-4.0') m89RocaRadaCcByCount++;
        else if (row.spdx === 'CC0-1.0') m89RocaRadaCc0Count++;
        else failures.push(`M89 Roca-Rada 2025 SPDX mismatch on ${row.id}: got ${row.spdx}`);
      }
      if (entry.epoch === 'modern' && entry.track === 'track_b' && row.coords !== null) {
        for (const d of row.dois) m89TrackBModernDois.add(d.toLowerCase());
      }
      if (entry.track === 'track_b' && dec.header.basisCode === 3 && row.coords !== null) {
        for (const d of row.dois) m89TrackBOpenPca25Dois.add(d.toLowerCase());
      }
      if (/^GenomeAsia_/i.test(row.groupId)) m89GenomeAsiaLeaks++;
      if (!row.excludeFromKde && entry.epoch === 'modern' && isBannedCentroid(row)) m89CentroidDumps++;
      if (row.country === 'Israel' && /Gerizim|Samaritan|Druze/i.test(`${row.site} ${row.groupId} ${row.display}`)) {
        m89LevantFlattened++;
      }
      for (const d of row.dois) {
        const lo = d.toLowerCase();
        m89UsedDois.add(lo);
        if (ohge.EMBARGOED_DOI_SET.has(lo)) m89EmbargoedLeaks++;
        if (PREPRINT_DOI_RE.test(d)) m89PreprintLeaks++;
        if (!m89Citations.resolveM89CitationByDoi(d)) m89OrphanDois++;
      }
      if (!bounds || row.dateMeanCe < bounds[0] || row.dateMeanCe > bounds[1]) m89C14Violations++;
      if (row.country === 'Morocco' && row.lat > 35.9 && row.lon > -5.6 && row.lon < -1.0) m89MoroccoSpain++;
      if (entry.worldScope === 'sub_saharan_africa' && row.lat > 22.5) m89SudanOverflow++;
      const validActiveSitePool =
        isSitePool &&
        (row.groupId.startsWith('SitePool_T1_')
          ? row.n >= 3 && row.effectiveN >= 3.0
          : row.groupId.startsWith('SitePool_T2_')
            ? row.n === 2 && row.effectiveN === 2.0
            : row.groupId.startsWith('SitePool_T3_')
              ? row.n === 1 && row.effectiveN === 1.0
              : row.n >= 3 && row.effectiveN >= 3.0);
      const validKdeActive =
        !row.isOutlier &&
        !row.isMinorityDiasporaEnclave &&
        (validActiveSitePool || (!isSitePool && entry.epoch === 'modern' && row.n >= 3 && row.effectiveN >= 3.0));
      if (!validKdeActive && !row.excludeFromKde) {
        m89Nlt3Unexcluded++;
      }
      if (!row.excludeFromKde) {
        activeAllW += row.effectiveN;
        if (validKdeActive) {
          activeValidW += row.effectiveN;
        }
      }
    }
    // Track-wide unsuffixed-vs-suffixed and _w5 n=1 checks run after all shards are indexed
    const delta = Math.abs(activeAllW - activeValidW);
    if (delta > m89MaxKdeDelta) m89MaxKdeDelta = delta;
  }
  for (const tt of m89SeenTrailGlobalTb) {
    if (m89SeenTrailGlobalTa.has(tt)) m89CrossTrailingTokDups++;
  }
  // One published person may back only one row, and every ancient row is one named burial.
  const m89Ledger = readLedger();
  const m89Reconciled = reconcileWithLedger(m89AllRows, m89Ledger);
  const m89Ancient = m89AllRows.filter(r => r.epoch !== 'modern');
  const m89Averages = m89Ancient.filter(r => r.n !== 1);
  if (m89Averages.length !== 0) failures.push(`M89: ${m89Averages.length} ancient rows count people without naming them (${m89Averages.slice(0, 3).map(r => r.groupId).join(', ')})`);
  const m89Unnamed = m89Ancient.filter(r => !m89Reconciled.personByPin.has(r) && !namesBurial(r));
  if (m89Unnamed.length !== 0) failures.push(`M89: ${m89Unnamed.length} ancient rows name no burial (${m89Unnamed.slice(0, 3).map(r => r.groupId).join(', ')})`);
  const m89Twice = peopleNamedTwice(m89AllRows, m89Ledger);
  if (m89Twice.length !== 0) failures.push(`M89: ${m89Twice.length} archive people are named by two rows (${m89Twice.slice(0, 3).map(x => x.rows.map(r => r.groupId).join(' and ')).join('; ')})`);
  if (m89Reconciled.changes.length !== 0) {
    const sample = m89Reconciled.changes.slice(0, 3).map(c => `${c.reason} ${c.row.groupId}`).join('; ');
    failures.push(`M89: ${m89Reconciled.changes.length} rows would change under reconciliation (${sample})`);
  }
  const borders = readBorders();
  const m89Misplaced = m89Ancient.map(r => [r, placeProblems(r, borders)]).filter(([, p]) => p.length > 0);
  if (m89Misplaced.length !== 0) {
    const sample = m89Misplaced.slice(0, 3).map(([r, p]) => `${r.groupId}: ${p[0]}`).join('; ');
    failures.push(`M89: ${m89Misplaced.length} ancient rows lie outside their country or carry a site their label does not name (${sample})`);
  }
  const localities = readLocalities(m89Ledger);
  const m89LabelPlaces = readLabelPlaces();
  const m89Elsewhere = m89Ancient.filter(r => !m89Reconciled.personByPin.has(r) && placeFromLabel(r, m89LabelPlaces, localities, borders));
  if (m89Elsewhere.length !== 0) failures.push(`M89: ${m89Elsewhere.length} rows stand away from the site their label names (${m89Elsewhere.slice(0, 3).map(r => r.groupId).join('; ')})`);
  const m89Borrowed = m89Ancient.filter(r => !m89Reconciled.personByPin.has(r) && r.primaryDoi === AADR_DESCRIPTOR_DOI && siteNameFromLabel(r, m89LabelPlaces));
  if (m89Borrowed.length !== 0) failures.push(`M89: ${m89Borrowed.length} rows carry the name of another site (${m89Borrowed.slice(0, 3).map(r => `${r.groupId} at ${r.site}`).join('; ')})`);
  const m89BadDates = m89Ancient.filter(r => isInventedDate(r, m89Reconciled.personByPin.get(r)) || (!m89Reconciled.personByPin.has(r) && isMisdated(r)));
  if (m89BadDates.length !== 0) failures.push(`M89: ${m89BadDates.length} rows carry a made-up date or one their label contradicts (${m89BadDates.slice(0, 3).map(r => `${r.groupId} ${r.dateMeanCe}`).join('; ')})`);
  const m89Contradicted = pinsAgainstRecord(m89Reconciled.personByPin);
  if (m89Contradicted.length !== 0) {
    const sample = m89Contradicted.slice(0, 3).map(x => `${x.pin.groupId} vs ${x.person.ids[0]}`).join('; ');
    failures.push(`M89: ${m89Contradicted.length} named pins contradict their published site or date (${sample})`);
  }
  for (const [sk, tbRows] of m89SeenTrailScopedTb) {
    const taRows = m89SeenTrailScopedTa.get(sk);
    if (taRows && tbRows.some(r => taRows.some(p => !m89TwoPeople(p, r) && m89ScopedCollide(p, r)))) m89CrossTrailingTokDups++;
  }
  for (const [nk, tbRow] of m89TbN1Rows) {
    const taHits = m89TaN1ByKey.get(nk);
    if (
      taHits &&
      taHits.some(
        p =>
          !m89TwoPeople(p, tbRow) &&
          Math.abs(p.dateMeanCe - tbRow.dateMeanCe) <= 100 &&
          (p.primaryDoi === tbRow.primaryDoi || (!m89HasSampleSuffix(p) && !m89HasSampleSuffix(tbRow) && p.dateMeanCe === tbRow.dateMeanCe)) &&
          m89SameOrPlaceholderSite(p, tbRow) &&
          Math.hypot(p.lat - tbRow.lat, p.lon - tbRow.lon) <= 0.05,
      )
    ) {
      m89CrossTrackN1Dups++;
    }
  }
  for (const [nbk, tbRow] of m89TbN1BaseRows) {
    const taHits = m89TaN1ByBase.get(nbk);
    if (
      taHits &&
      taHits.some(
        p =>
          !m89TwoPeople(p, tbRow) &&
          m89HasSampleSuffix(tbRow) !== m89HasSampleSuffix(p) &&
          m89SameOrPlaceholderSite(p, tbRow) &&
          Math.abs(p.lat - tbRow.lat) <= 0.05 &&
          Math.abs(p.lon - tbRow.lon) <= 0.05,
      )
    ) {
      m89CrossN1BaseDups++;
    }
  }
  for (const k of m89TbTriples) {
    if (m89TaTriples.has(k)) m89CrossTrackDups++;
  }
  for (const [list, sufBase, sufSiteDoi] of [
    [m89AllTaN1, m89SufN1ByBaseTa, m89SufN1BySiteDoiTa],
    [m89AllTbN1, m89SufN1ByBaseTb, m89SufN1BySiteDoiTb],
  ]) {
    for (const row of list) {
      if (!m89HasSampleSuffix(row)) {
        if (m89IsW5N1Superseded(row, sufSiteDoi)) m89WithinN1BaseDups++;
        const nbk = `${row.country.toLowerCase()}|${row.dateMeanCe}|${row.primaryDoi}|${m89CollapseDupTail(m89StripBin(row.groupId).toLowerCase())}`;
        const hs = sufBase.get(nbk);
        if (
          hs &&
          hs.some(
            h =>
              h.id !== row.id &&
              !m89TwoPeople(h, row) &&
              m89SameOrPlaceholderSite(row, h) &&
              Math.abs(h.lat - row.lat) <= 0.05 &&
              Math.abs(h.lon - row.lon) <= 0.05,
          )
        ) {
          m89WithinN1BaseDups++;
        }
      }
    }
  }
  for (const row of m89AllTbN1) {
    if (!m89ProvenIds.has(row.id) && m89IsCrossTrackSiteBaseN1Superseded(row, m89TaSufN1BySite)) m89CrossN1BaseDups++;
  }
  for (const { row, toks, trail } of m89TbRowsForCrossSet) {
    if (!m89ProvenIds.has(row.id) && m89HasCrossSetCollision(m89TaSampleIds, m89SeenTrailScopedTa, row, toks, trail)) m89CrossTrackSampleIdDups++;
  }

  for (const mt of m89TbMergedToks) {
    if (m89TaMergedToks.has(mt)) m89MergedCrossTrackDups++;
  }

  if (m89Manifest.M89_SHARD_MANIFEST.shards.length !== 85) {
    failures.push(`M89: expected 85 shards, got ${m89Manifest.M89_SHARD_MANIFEST.shards.length}`);
  }
  if (m89Rows !== 30833 || m89Rows !== m89Manifest.M89_SHARD_MANIFEST.totalUniqueCohorts) {
    failures.push(`M89: expected 30,833 total rows (25,998 burials/modern + 4,835 3-Tier SitePool anchors), got ${m89Rows}`);
  }
  if (m89Individuals !== 71215 || m89Individuals !== m89Manifest.M89_SHARD_MANIFEST.totalUniqueIndividuals) {
    failures.push(`M89: expected 71,215 unique individuals (zero double-counting), got ${m89Individuals}`);
  }
  if (
    m89SitePoolAnchors !== 4835 ||
    m89SitePoolAnchors !== m89Manifest.M89_SHARD_MANIFEST.activeSiteAnchors ||
    m89OpenPca25SitePoolAnchors !== 4315 ||
    m89OpenPca25SitePoolAnchors !== m89Manifest.M89_SHARD_MANIFEST.openPca25SiteAnchors
  ) {
    failures.push(
      `M89: activeSiteAnchors/openPca25SitePoolAnchors manifest parity mismatch: decoded=${m89SitePoolAnchors}/${m89OpenPca25SitePoolAnchors}, manifest=${m89Manifest.M89_SHARD_MANIFEST.activeSiteAnchors}/${m89Manifest.M89_SHARD_MANIFEST.openPca25SiteAnchors}`,
    );
  }
  // Verify Stage 5D zero same-site Tier-3 collisions (<= 1.0 km, <= 100 yr) and sliding-100yr cap <= 4
  const poolMod = await imp('siteStratumPool.js');
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const dec = m89Loader.decodeM89ShardBytes(
      entry.shardPath,
      new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, ...entry.shardPath.split('/')))),
      sharedDict,
    );
    const sp = dec.pooledRows.filter(r => r.groupId.startsWith('SitePool_'));
    for (let i = 0; i < sp.length; i++) {
      const a = sp[i];
      let win = 1;
      for (let j = 0; j < sp.length; j++) {
        if (i === j) continue;
        const b = sp[j];
        if (a.lat.toFixed(4) === b.lat.toFixed(4) && a.lon.toFixed(4) === b.lon.toFixed(4) && b.dateMeanCe >= a.dateMeanCe && b.dateMeanCe - a.dateMeanCe <= 100) {
          win++;
        }
        if (j > i && (a.groupId.startsWith('SitePool_T3_') || b.groupId.startsWith('SitePool_T3_'))) {
          if (Math.abs(a.dateMeanCe - b.dateMeanCe) <= 100 && poolMod.haversineDistanceKm(a.lat, a.lon, b.lat, b.lon) <= 1.0 + 1e-9) {
            failures.push(`M89 Stage 5D same-site T3 collision in ${entry.shardPath}: ${a.groupId} vs ${b.groupId}`);
          }
        }
      }
      if (win > 4) {
        failures.push(`M89 sliding-100yr co-located anchor cap exceeded (${win} > 4) in ${entry.shardPath} on ${a.groupId}`);
      }
    }
  }
  if (m89ByEpoch.modern !== 4483) {
    failures.push(`M89: expected exactly 4,483 modern rows (zero synthetic modern double-counts), got ${m89ByEpoch.modern}`);
  }
  // Verify modern OpenPCA-25 _o/-o outlier cohorts never clone a same-country non-outlier majority centroid
  // and no two KDE-active same-worldScope modern rows duplicate across country/site aliases (e.g. Israel vs Levant:Israel)
  const m89ModOpenNonOutlierVecs = new Map();
  const m89ModOpenOutliers = [];
  const m89ModActiveByScopeVec = new Map();
  for (const r of m89AllRows) {
    if (r.epoch !== 'modern' || !Array.isArray(r.coords) || r.coords.length !== 25) continue;
    const isOutMod = /(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])/.test(r.groupId);
    const vecKey = r.coords.map(c => Math.round(c * 10000)).join(',');
    const ck = `${r.country.toLowerCase()}|${vecKey}`;
    if (isOutMod) m89ModOpenOutliers.push({ r, ck });
    else m89ModOpenNonOutlierVecs.set(ck, r.groupId);
    if (!r.excludeFromKde && r.n >= 3) {
      const svk = `${r.worldScope}|${r.groupId.toLowerCase()}|${vecKey}`;
      const prevM = m89ModActiveByScopeVec.get(svk);
      if (
        prevM &&
        prevM.country.toLowerCase() !== r.country.toLowerCase() &&
        Math.hypot(prevM.lat - r.lat, prevM.lon - r.lon) <= 0.15 &&
        (prevM.site.toLowerCase() === r.country.toLowerCase() || r.site.toLowerCase() === prevM.country.toLowerCase())
      ) {
        failures.push(`M89 modern cross-alias duplicate ${r.id} (${r.country}:${r.groupId}) collides with ${prevM.id} (${prevM.country}:${prevM.groupId})`);
      } else if (!prevM) {
        m89ModActiveByScopeVec.set(svk, r);
      }
    }
  }
  for (const { r, ck } of m89ModOpenOutliers) {
    if (m89ModOpenNonOutlierVecs.has(ck)) {
      failures.push(`M89 modern outlier ${r.id} (${r.groupId}) shares identical 25D vector with non-outlier ${m89ModOpenNonOutlierVecs.get(ck)}`);
    }
  }
  if (m89BasisViolations !== 0) failures.push(`M89: OpenPCA-25/G25 basisCode/paneBasisSha256 violations = ${m89BasisViolations}`);
  if (m89InvalidSitePoolAnchors !== 0) failures.push(`M89: invalid SitePool_ anchor rows = ${m89InvalidSitePoolAnchors}`);
  if (m89KdeActive < 3280) {
    failures.push(`M89 KDE-active cohorts dropped below 3,280 (got ${m89KdeActive})`);
  }
  if (m89MtIHaploRows < 252) {
    failures.push(`M89 PhyloTree macro-haplogroup I cohorts dropped below 252 (got ${m89MtIHaploRows})`);
  }
  if (m89LiteralDupLeaks !== 0) {
    failures.push(`M89 AADR literal biological/WGS duplicate rows (Possible_*_Duplicate/duplicateToWGS) = ${m89LiteralDupLeaks}`);
  }
  if (m89PooledPlaceholderDups !== 0) {
    failures.push(`M89 pooled (n>=2) placeholder/same-siteBase proximity duplicates = ${m89PooledPlaceholderDups}`);
  }
  if (m89PrefixN1Dups !== 0) {
    failures.push(`M89 prefix-superseded n=1 duplicates (digit-suffixed sites/truncated labels) = ${m89PrefixN1Dups}`);
  }
  if (m89TrackANearVecDups !== 0) {
    failures.push(`M89 Track A near-identical 25D vector clones (L_inf<=0.00035 & L2<0.0005) = ${m89TrackANearVecDups}`);
  }
  if (m89WithinTrailingTokDups !== 0) failures.push(`M89 within-track trailing sample-token duplicates = ${m89WithinTrailingTokDups}`);
  if (m89CrossTrailingTokDups !== 0) failures.push(`M89 cross-track trailing sample-token duplicates = ${m89CrossTrailingTokDups}`);
  if (m89WithinN1BaseDups !== 0) failures.push(`M89 within-track unsuffixed-vs-suffixed n=1 duplicates = ${m89WithinN1BaseDups}`);
  if (m89CrossN1BaseDups !== 0) failures.push(`M89 cross-track unsuffixed-vs-suffixed n=1 duplicates = ${m89CrossN1BaseDups}`);
  if (m89DoiSlugLeaks !== 0) failures.push(`M89 raw DOI-slug metadata leaks = ${m89DoiSlugLeaks}`);
  if (m89AadrMultiLibDups !== 0) failures.push(`M89 AADR multi-extract/multi-library s-ID duplicates = ${m89AadrMultiLibDups}`);
  if (m89TruncatedSiteLeaks !== 0) failures.push(`M89 3-char truncated site leaks = ${m89TruncatedSiteLeaks}`);
  for (const [sc, cnt] of Object.entries(m89ByScope)) {
    if (m89Manifest.M89_SHARD_MANIFEST.byScope?.[sc] !== cnt) {
      failures.push(`M89: manifest.byScope.${sc} (${m89Manifest.M89_SHARD_MANIFEST.byScope?.[sc]}) != decoded (${cnt})`);
    }
  }
  if ((m89ByScope.south_asia ?? 0) < 1101 || (m89ByScope.sub_saharan_africa ?? 0) < 759 || (m89ByScope.americas ?? 0) < 1669) {
    failures.push(`M89: regional scope floors breached (${m89ByScope.south_asia}/${m89ByScope.sub_saharan_africa}/${m89ByScope.americas})`);
  }
  for (const [ep, cnt] of Object.entries(m89ByEpoch)) {
    if (m89Manifest.M89_SHARD_MANIFEST.byEpoch[ep] !== cnt) {
      failures.push(`M89: manifest.byEpoch.${ep} (${m89Manifest.M89_SHARD_MANIFEST.byEpoch[ep]}) != decoded (${cnt})`);
    }
  }
  if (m89ByEpoch.copper_bronze < 4985 || m89ByEpoch.migration < 4242 || m89ByEpoch.medieval < 3664) {
    failures.push(
      `M89: epoch floors breached (${m89ByEpoch.copper_bronze}/${m89ByEpoch.migration}/${m89ByEpoch.medieval})`,
    );
  }
  // Wave 3C permanent 7x7 epoch-by-region coverage floors (all 49 cells locked post-dedup)
  const m89Wave3cFloors = Object.freeze({
    'prehistoric|europe': 2711, 'prehistoric|mena': 472, 'prehistoric|south_asia': 0, 'prehistoric|east_asia': 449, 'prehistoric|southeast_asia': 2, 'prehistoric|sub_saharan_africa': 21, 'prehistoric|americas': 111,
    'copper_bronze|europe': 3112, 'copper_bronze|mena': 565, 'copper_bronze|south_asia': 99, 'copper_bronze|east_asia': 1056, 'copper_bronze|southeast_asia': 24, 'copper_bronze|sub_saharan_africa': 19, 'copper_bronze|americas': 110,
    'iron_age|europe': 2163, 'iron_age|mena': 344, 'iron_age|south_asia': 51, 'iron_age|east_asia': 746, 'iron_age|southeast_asia': 63, 'iron_age|sub_saharan_africa': 35, 'iron_age|americas': 122,
    'migration|europe': 3452, 'migration|mena': 152, 'migration|south_asia': 33, 'migration|east_asia': 314, 'migration|southeast_asia': 91, 'migration|sub_saharan_africa': 35, 'migration|americas': 165,
    'medieval|europe': 2261, 'medieval|mena': 102, 'medieval|south_asia': 14, 'medieval|east_asia': 216, 'medieval|southeast_asia': 140, 'medieval|sub_saharan_africa': 89, 'medieval|americas': 841,
    'early_modern|europe': 276, 'early_modern|mena': 19, 'early_modern|south_asia': 17, 'early_modern|east_asia': 214, 'early_modern|southeast_asia': 108, 'early_modern|sub_saharan_africa': 59, 'early_modern|americas': 164,
    'modern|europe': 1243, 'modern|mena': 881, 'modern|south_asia': 887, 'modern|east_asia': 605, 'modern|southeast_asia': 202, 'modern|sub_saharan_africa': 501, 'modern|americas': 155,
  });
  for (const [cell, minCnt] of Object.entries(m89Wave3cFloors)) {
    const got = m89CellCounts[cell] ?? 0;
    if (got < minCnt) failures.push(`M89 Wave 3C floor breach on ${cell}: got ${got} < ${minCnt}`);
  }
  if (m89CoordEnvelopeLeaks !== 0) failures.push(`v4.4.0: M89 decoded 25D coordinate envelope |v| > 0.85 leaks = ${m89CoordEnvelopeLeaks}`);
  if (m89TrackBCrossCountryTimeVecDups !== 0) failures.push(`v4.4.0: M89 Track B cross-country/cross-time exact 25D vector duplicates = ${m89TrackBCrossCountryTimeVecDups}`);
  if (m89MergedCrossTrackDups !== 0) failures.push(`v4.4.0: M89 merged-ID cross-track duplicates = ${m89MergedCrossTrackDups}`);
  if (m89NonPreSitePoolC14Over1000 !== 0) failures.push(`v4.4.0: M89 non-prehistoric SitePool C14 span > 1000 yr leaks = ${m89NonPreSitePoolC14Over1000}`);
  if (m89BadMtKeys !== 0) failures.push(`M89 invalid/numeric mtSubcladeShares keys = ${m89BadMtKeys}`);
  if (m89BinRenamedDups !== 0) failures.push(`M89 bin-renamed duplicate cohort pairs = ${m89BinRenamedDups}`);
  if (m89N1SiteVariantDups !== 0) failures.push(`M89 n=1 site-variant duplicate rows = ${m89N1SiteVariantDups}`);
  if (m89CrossTrackN1Dups !== 0) failures.push(`M89 cross-track n=1 duplicate rows = ${m89CrossTrackN1Dups}`);
  if (m89Bytes > 2_600_000) failures.push(`M89: total .ohge v2 payload ${m89Bytes} exceeds 2,600,000 B`);
  if (m89Manifest.M89_SHARD_MANIFEST.vectorRmse25d > 0.00015) {
    failures.push(`M89: 25D RMSE ${m89Manifest.M89_SHARD_MANIFEST.vectorRmse25d} > 0.00015`);
  }
  if (m89UsedDois.size !== 452 || m89Citations.M89_CITATION_COUNT !== 452) {
    failures.push(`M89: expected 452 zero-orphan DOIs, got used=${m89UsedDois.size}, table=${m89Citations.M89_CITATION_COUNT}`);
  }
  for (const v470Doi of [
    '10.1016/j.cub.2026.04.046',
    '10.1093/gbe/evae063',
    '10.47248/hpgg2303040008',
    '10.1038/s41598-026-66094-z',
    '10.3389/fgene.2026.1864752',
    '10.1038/s41586-025-08793-7',
    '10.1186/s13059-025-03707-2',
    '10.1002/ajpa.70351',
    '10.1038/s42003-025-08073-0',
    '10.1016/j.ajhg.2024.10.022',
    '10.1016/j.isci.2025.113086',
    '10.1186/s12915-025-02287-8',
    '10.1126/sciadv.aeb3636',
    '10.1038/s41467-025-67906-y',
    '10.1038/s41467-026-71457-1',
  ]) {
    if (!m89UsedDois.has(v470Doi)) failures.push(`M89 v4.9.0: expected verified CC-BY-4.0 DOI ${v470Doi} in active shards`);
  }
  if (m89RocaRadaCcByCount < 60 || m89RocaRadaCc0Count > 6) {
    failures.push(`M89 v4.7.0: Roca-Rada 2025 SPDX counts out of bounds (CC-BY-4.0=${m89RocaRadaCcByCount}, CC0-1.0=${m89RocaRadaCc0Count})`);
  }
  for (const v470ModDoi of ['10.1038/s42003-025-08073-0', '10.1016/j.ajhg.2024.10.022', '10.1186/s12915-025-02287-8']) {
    if (!m89TrackBModernDois.has(v470ModDoi)) {
      failures.push(`M89 v4.9.0: expected native OpenPCA-25 Track B modern cohort for DOI ${v470ModDoi}`);
    }
  }
  for (const v481TbDoi of [
    '10.1038/s41598-026-66094-z',
    '10.3389/fgene.2026.1864752',
    '10.1126/sciadv.aeb3636',
    '10.1038/s41467-025-67906-y',
    '10.1038/s41467-026-71457-1',
  ]) {
    if (!m89TrackBOpenPca25Dois.has(v481TbDoi)) {
      failures.push(`M89 v4.9.0: expected native OpenPCA-25 Track B (basisCode=3) burial for DOI ${v481TbDoi}`);
    }
  }
  if (m89CrossTrackSampleIdDups !== 0) failures.push(`M89: Track B-in-Track A sample-ID duplicates = ${m89CrossTrackSampleIdDups}`);
  if (m89WithinTrackSampleIdDups !== 0) failures.push(`H21-A-04: M89 within-track sample-ID duplicates = ${m89WithinTrackSampleIdDups}`);
  if (m89TrackAVecDups !== 0) failures.push(`H21-A-04: M89 Track A exact 25D vector duplicates = ${m89TrackAVecDups}`);
  if (m89DisplayNMismatches !== 0) failures.push(`H21-A-04: M89 display (n=K) != row.n mismatches = ${m89DisplayNMismatches}`);
  if (m89TruncatedCountryLeaks !== 0) failures.push(`M89: truncated <=3-char country leaks = ${m89TruncatedCountryLeaks}`);
  if (m89TruncatedDisplayLeaks !== 0) failures.push(`H21-A-03: M89 truncated 3-char display prefix leaks = ${m89TruncatedDisplayLeaks}`);
  if (m89PlaceholderGroupLeaks !== 0) failures.push(`M89: placeholder ND/NA groupId leaks = ${m89PlaceholderGroupLeaks}`);
  if (m89ScopeRoutingLeaks !== 0) failures.push(`H21-A-01: M89 worldScope/hemisphere routing leaks = ${m89ScopeRoutingLeaks}`);
  if (m89GeoBboxLeaks !== 0) failures.push(`H21-A-01: M89 Croatia/Iceland/Orkney geographic bbox leaks = ${m89GeoBboxLeaks}`);
  if (m89PrehistCrossWireLeaks !== 0) failures.push(`H21-A-02: M89 prehistoric Track A cross-wired vector leaks = ${m89PrehistCrossWireLeaks}`);
  if (m89DateSanityLeaks !== 0) failures.push(`H21-A-05: M89 BP/CE/Late-Antiquity/HRE date sanity leaks = ${m89DateSanityLeaks}`);
  if (m89C14SpanLeaks !== 0) failures.push(`H21-A-05: M89 non-prehistoric C14 span > 5000 yr leaks = ${m89C14SpanLeaks}`);
  if (m89ControlCharLeaks !== 0) failures.push(`H21-A-06: M89 ASCII control char leaks = ${m89ControlCharLeaks}`);
  if (m89HtmlEntityLeaks !== 0) failures.push(`H21-A-06: M89 HTML entity leaks in citations = ${m89HtmlEntityLeaks}`);
  if (m89CountryTypoLeaks !== 0) failures.push(`H21-A-06: M89 unnormalized country typo/separator leaks = ${m89CountryTypoLeaks}`);
  if (m89HaploPlaceholderLeaks !== 0) failures.push(`H21-A-06: M89 uncertain/placeholder haplogroup leaks = ${m89HaploPlaceholderLeaks}`);
  if (m89RawIsoggYKeys !== 0) failures.push(`m95-5: M89 raw long-form ISOGG/tilde/wildcard Y-DNA keys = ${m89RawIsoggYKeys}`);
  if (m89NonCanonicalYKeys !== 0) failures.push(`m95-5: M89 non-canonical Y-DNA keys = ${m89NonCanonicalYKeys}`);
  if (m89Other100YRows !== 0) failures.push(`m95-5: M89 Other>=0.99 Y-DNA rows = ${m89Other100YRows}`);
  if (m89ModernSingleCladeYSpikes !== 0) failures.push(`m95-5 + H22-A-06: M89 modern n>=2 single-clade 100% Y-DNA spikes = ${m89ModernSingleCladeYSpikes}`);
  if (m89DoubledCountryPrefixLeaks !== 0) failures.push(`m95-5: M89 doubled leading country display prefixes = ${m89DoubledCountryPrefixLeaks}`);

  // m95-5 runtime Y-DNA map output check (zero Other>=0.99, Basque & Orcadian/Orkney canonical)
  for (const gran of ['macro', 'subclade', 'ancestral']) {
    const modYPoints = g25.computeHaplogroupMapPoints('modern', gran, 'europe', {
      worldScope: 'europe',
      extraModern: eur.modernPopulations,
    });
    for (const pt of modYPoints) {
      const otherSh = pt.slices.find(s => s.key === 'Other')?.share ?? 0;
      if (otherSh >= 0.99) failures.push(`m95-5: modern/${gran} Y-DNA map admitted Other>=0.99 on ${pt.id}`);
      for (const sl of pt.slices) {
        if (m89RawIsoggYRe.test(sl.key)) failures.push(`m95-5: modern/${gran} Y-DNA map leaked raw ISOGG "${sl.key}" on ${pt.id}`);
      }
    }
  }
  if (m89DuplicateIds !== 0) failures.push(`M89: duplicate global row IDs = ${m89DuplicateIds}`);
  if (m89C14Violations !== 0) failures.push(`M89: C14-epoch violations = ${m89C14Violations}`);
  if (m89Nlt3Unexcluded !== 0) failures.push(`M89: unexcluded n<3/outlier rows = ${m89Nlt3Unexcluded}`);
  if (m89MaxKdeDelta !== 0) failures.push(`M89: n<3/outlier KDE delta = ${m89MaxKdeDelta.toFixed(6)} !== 0.000000`);
  if (m89IgnoreLeaks !== 0) failures.push(`M89: Ignore leaks = ${m89IgnoreLeaks}`);
  if (m89ContLcLeaks !== 0) failures.push(`M89: _cont/_lc leaks = ${m89ContLcLeaks}`);
  if (m89EmbargoedLeaks !== 0) failures.push(`M89: embargoed DOI leaks = ${m89EmbargoedLeaks}`);
  if (m89PreprintLeaks !== 0) failures.push(`M89: preprint DOI leaks = ${m89PreprintLeaks}`);
  if (m89GenomeAsiaLeaks !== 0) failures.push(`M89: GenomeAsia centroid leaks = ${m89GenomeAsiaLeaks}`);
  if (m89CentroidDumps !== 0) failures.push(`M89: active national-capital/country centroid dumps = ${m89CentroidDumps}`);
  if (m89LevantFlattened !== 0) failures.push(`M89: Levantine Druze/Samaritan flattened under Israel = ${m89LevantFlattened}`);
  if (m89OrphanDois !== 0) failures.push(`M89: orphan DOIs = ${m89OrphanDois}`);
  if (m89CrossTrackDups !== 0) failures.push(`M89: Track B-in-Track A duplicates = ${m89CrossTrackDups}`);
  if (m89MoroccoSpain !== 0) failures.push(`M89: Morocco-in-Spain leaks = ${m89MoroccoSpain}`);
  if (m89SudanOverflow !== 0) failures.push(`M89: sub_saharan_africa lat > 22.5N = ${m89SudanOverflow}`);

  // 7. H19-B-06 Global fail-closed zero-preprint & zero-embargo DOI gate across ALL src/ citation tables & licenseMeta
  const licenseMeta = await imp('licenseMeta.js');
  const m64Cit = await imp('m64Citations.js');
  const rsidExp = await imp('rsidExplorer.js');
  const rsidNc = await imp('rsidExplorerNonClinical.js');
  const ghostAnc = await imp('ghostAncestors.js');
  const pangenome = await imp('pangenomeBias.js');
  const pathogens = await imp('ancientPathogens.js');
  const gle = await imp('geneLanguageEntropy.js');
  const paleo = await imp('paleodietCnv.js');
  const recomb = await imp('recombinationAtlas.js');
  const dom = await imp('domesticateComigration.js');
  const taph = await imp('adnaTaphonomy.js');
  const arg = await imp('argTreeExplorer.js');
  const deserts = await imp('archaicDeserts.js');
  const svLab = await imp('selectionSvLab.js');
  const phylo = await imp('phylotreeAuditor.js');
  const openBasis = await imp('openBasisPane.js');
  const frameMig = await imp('frameMigration.js');
  const sexMob = await imp('sexBiasedMobility.js');
  const hervK = await imp('hervKPhylogeny.js');
  const impBias = await imp('imputationBiasLab.js');
  const finemap = await imp('multiAncestryFinemap.js');
  const rcBayes = await imp('radiocarbonReservoirBayes.js');
  const tbProc = await imp('trackBProcrustes.js');
  const cenHor = await imp('centromereHorDynamics.js');
  const xparDos = await imp('xparDosageEvolution.js');
  const mitoDis = await imp('mitonuclearDisequilibrium.js');
  const rohLab = await imp('rohEndogamyLab.js');
  const pcaMiss = await imp('pcaMissingnessLab.js');
  const qpadmAud = await imp('qpadmFdrSslAuditor.js');
  const cobraa = await imp('structuredCoalescentIicr.js');
  const capBias = await imp('adnaCaptureBias.js');
  const pmdAuth = await imp('adnaPmdAuthentication.js');
  const diemPol = await imp('diemGenomePolarization.js');
  const pbwtIdx = await imp('pbwtHaplotypeIndex.js');
  const aodFals = await imp('associativeOverdominanceFalsifier.js');
  const duoAud = await imp('ga4ghDuoAuditor.js');
  const panSamp = await imp('personalizedPangenomeSampler.js');
  const mixsIsa = await imp('mixsIsaAuditor.js');
  const bioBco = await imp('biocomputeBco.js');
  const croissantRai = await imp('croissantRai.js');
  const metaAuth = await imp('adnaMetagenomicAuth.js');
  const pvaMod = await imp('pathogenVirulenceAttenuation.js');

  const citationTables = [
    ['G25_CITATIONS', g25.G25_CITATIONS],
    ['HAPLOGROUP_CITATIONS', g25.HAPLOGROUP_CITATIONS],
    ['MTDNA_CITATIONS', g25.MTDNA_CITATIONS],
    ['TRAIT_CITATIONS', g25.TRAIT_CITATIONS],
    ['M64_CITATIONS', m64Cit.M64_CITATIONS],
    ['M89_CITATIONS', m89Citations.M89_CITATIONS],
    ['RSID_EXPLORER_CITATIONS', rsidExp.loadRsidExplorerCatalog().citations],
    ['RSID_NON_CLINICAL_CITATIONS', rsidNc.loadNonClinicalRsidCatalog().citations],
    ['GHOST_ANCESTORS_CITATIONS', ghostAnc.GHOST_ANCESTORS_CITATIONS],
    ['PANGENOME_BIAS_CITATIONS', pangenome.PANGENOME_BIAS_CITATIONS],
    ['ANCIENT_PATHOGENS_CITATIONS', pathogens.ANCIENT_PATHOGENS_CITATIONS],
    ['GENE_LANGUAGE_ENTROPY_CITATIONS', gle.GENE_LANGUAGE_ENTROPY_CITATIONS],
    ['PALEODIET_CNV_CITATIONS', paleo.PALEODIET_CNV_CITATIONS],
    ['RECOMBINATION_ATLAS_CITATIONS', recomb.RECOMBINATION_ATLAS_CITATIONS],
    ['DOMESTICATE_COMIGRATION_CITATIONS', dom.DOMESTICATE_COMIGRATION_CITATIONS],
    ['ADNA_TAPHONOMY_CITATIONS', taph.ADNA_TAPHONOMY_CITATIONS],
    ['ARG_TREE_EXPLORER_CITATIONS', arg.ARG_TREE_EXPLORER_CITATIONS],
    ['ARCHAIC_DESERTS_CITATIONS', deserts.ARCHAIC_DESERTS_CITATIONS],
    ['SELECTION_SV_CITATIONS', svLab.SELECTION_SV_CITATIONS],
    ['PHYLOTREE_AUDITOR_CITATIONS', phylo.PHYLOTREE_AUDITOR_CITATIONS],
    ['OPEN_BASIS_PANE_CITATIONS', openBasis.OPEN_BASIS_PANE_CITATIONS],
    ['FRAME_MIGRATION_CITATIONS', frameMig.FRAME_MIGRATION_CITATIONS],
    ['SEX_BIASED_MOBILITY_CITATIONS', sexMob.SEX_BIASED_MOBILITY_CITATIONS],
    ['HERV_K_PHYLOGENY_CITATIONS', hervK.HERV_K_PHYLOGENY_CITATIONS],
    ['IMPUTATION_BIAS_CITATIONS', impBias.IMPUTATION_BIAS_CITATIONS],
    ['MULTI_ANCESTRY_FINEMAP_CITATIONS', finemap.MULTI_ANCESTRY_FINEMAP_CITATIONS],
    ['RADIOCARBON_RESERVOIR_CITATIONS', rcBayes.RADIOCARBON_RESERVOIR_CITATIONS],
    ['TRACK_B_PROCRUSTES_CITATIONS', tbProc.TRACK_B_PROCRUSTES_CITATIONS],
    ['CENTROMERE_HOR_CITATIONS', cenHor.CENTROMERE_HOR_CITATIONS],
    ['XPAR_DOSAGE_CITATIONS', xparDos.XPAR_DOSAGE_CITATIONS],
    ['MITONUCLEAR_DISEQUILIBRIUM_CITATIONS', mitoDis.MITONUCLEAR_DISEQUILIBRIUM_CITATIONS],
    ['ROH_ENDOGAMY_CITATIONS', rohLab.ROH_ENDOGAMY_CITATIONS],
    ['PCA_MISSINGNESS_CITATIONS', pcaMiss.PCA_MISSINGNESS_CITATIONS],
    ['QPADM_FDR_SSL_CITATIONS', qpadmAud.QPADM_FDR_SSL_CITATIONS],
    ['COBRAA_IICR_CITATIONS', cobraa.COBRAA_IICR_CITATIONS],
    ['ADNA_CAPTURE_BIAS_CITATIONS', capBias.ADNA_CAPTURE_BIAS_CITATIONS],
    ['ADNA_PMD_AUTH_CITATIONS', pmdAuth.ADNA_PMD_AUTH_CITATIONS],
    ['DIEM_POLARIZATION_CITATIONS', diemPol.DIEM_POLARIZATION_CITATIONS],
    ['PBWT_HAP_INDEX_CITATIONS', pbwtIdx.PBWT_HAP_INDEX_CITATIONS],
    ['AOD_FALSIFIER_CITATIONS', aodFals.AOD_FALSIFIER_CITATIONS],
    ['GA4GH_DUO_CITATIONS', duoAud.GA4GH_DUO_CITATIONS],
    ['PANGENOME_SAMPLER_CITATIONS', panSamp.PANGENOME_SAMPLER_CITATIONS],
    ['MIXS_ISA_CITATIONS', mixsIsa.MIXS_ISA_CITATIONS],
    ['BIOCOMPUTE_BCO_CITATIONS', bioBco.BIOCOMPUTE_BCO_CITATIONS],
    ['CROISSANT_RAI_CITATIONS', croissantRai.CROISSANT_RAI_CITATIONS],
    ['ADNA_METAGENOMIC_AUTH_CITATIONS', metaAuth.ADNA_METAGENOMIC_AUTH_CITATIONS],
    ['PATHOGEN_ATTENUATION_CITATIONS', pvaMod.PATHOGEN_ATTENUATION_CITATIONS],
  ];
  let totalCitationEntriesChecked = 0;
  for (const [tblName, tblObj] of citationTables) {
    if (!tblObj || typeof tblObj !== 'object') {
      failures.push(`H19-B-06: missing citation table ${tblName}`);
      continue;
    }
    for (const [key, rec] of Object.entries(tblObj)) {
      totalCitationEntriesChecked++;
      const doi = typeof rec?.doi === 'string' ? rec.doi : '';
      if (PREPRINT_DOI_RE.test(doi)) {
        failures.push(`H19-B-06: preprint DOI in ${tblName}[${key}]: ${doi}`);
      }
      if (ohge.EMBARGOED_DOI_SET.has(doi.toLowerCase())) {
        failures.push(`H19-B-06: embargoed DOI in ${tblName}[${key}]: ${doi}`);
      }
    }
  }
  for (const meta of licenseMeta.DATASET_LICENSE_LIST) {
    for (const doi of meta.primaryDois) {
      if (PREPRINT_DOI_RE.test(doi)) {
        failures.push(`H19-B-06: preprint DOI in licenseMeta[${meta.datasetId}]: ${doi}`);
      }
      if (ohge.EMBARGOED_DOI_SET.has(doi.toLowerCase())) {
        failures.push(`H19-B-06: embargoed DOI in licenseMeta[${meta.datasetId}]: ${doi}`);
      }
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    metrics: {
      prussiaTargetsChecked: prussiaTargets.length * 2,
      slavicTerritoryChecks: slavicCities.length * 4,
      m64ShardsChecked: m64Manifest.M64_SHARD_MANIFEST.shards.length,
      m73ShardsChecked: m73Manifest.M73_SHARD_MANIFEST.shards.length,
      m73Rows,
      m73Bytes,
      m73MaxN1KdeDelta: Number(m73MaxN1KdeDelta.toFixed(6)),
      m89ShardsChecked: m89Manifest.M89_SHARD_MANIFEST.shards.length,
      m89Rows,
      m89Individuals,
      m89Bytes,
      m89MaxKdeDelta: Number(m89MaxKdeDelta.toFixed(6)),
      totalCitationEntriesChecked,
      roopkundChecked,
      moroccoInSpainCount,
      sudanOverflowCount,
      n1UnexcludedCount,
      maxN1KdeDelta: Number(maxN1KdeDelta.toFixed(6)),
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await runArchaeogeneticsChecks();
  if (!res.ok) {
    for (const f of res.failures) console.error(`ARCHAEOGENETICS FAIL: ${f}`);
    process.exit(1);
  }
  console.log(
    `[check-archaeogenetics] PASS (${res.metrics.m64ShardsChecked} M64 + ${res.metrics.m73ShardsChecked} M73 [${res.metrics.m73Rows} cohorts, ${res.metrics.m73Bytes} B] + ${res.metrics.m89ShardsChecked} M89 .ohge v2 [${res.metrics.m89Rows} cohorts, ${res.metrics.m89Individuals} inds, ${res.metrics.m89Bytes} B], ${res.metrics.totalCitationEntriesChecked} zero-preprint citation entries, ${res.metrics.prussiaTargetsChecked} Prussia checks, ${res.metrics.slavicTerritoryChecks} Slavic territory checks, Roopkund=${res.metrics.roopkundChecked} quarantined, Morocco-in-Spain=0, Sudan<=22.5N, KDE delta=${res.metrics.maxN1KdeDelta.toFixed(6)}/${res.metrics.m73MaxN1KdeDelta.toFixed(6)}/${res.metrics.m89MaxKdeDelta.toFixed(6)})`,
  );
}
