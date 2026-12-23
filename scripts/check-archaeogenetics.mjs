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
      const westSlavic =
        (p.slices.find(s => s.key === 'Western Early Slavic (Venethi)')?.share ?? 0) +
        (p.slices.find(s => s.key === 'Early Slavic')?.share ?? 0);
      if (westGerm < 0.30 || baltic < 0.08 || westSlavic < 0.12) {
        failures.push(
          `m74-4: ${id} in ${basis}/subgroup unexpected component balance (WestGermanic=${(westGerm * 100).toFixed(1)}%, Baltic=${(baltic * 100).toFixed(1)}%, WestSlavic=${(westSlavic * 100).toFixed(1)}%)`,
        );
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

  // 6. M89 Wave 3C high-density .ohge v2 shards (94 shards + shared-dict.ohge, 31,378 cohorts, 100,166 individuals, <= 1,850,000 B)
  const m89Manifest = await imp('m89Manifest.js');
  const m89Citations = await imp('m89Citations.js');
  const m89Loader = await imp('m89Loader.js');
  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  let m89Rows = 0;
  let m89Individuals = 0;
  let m89KdeActive = 0;
  let m89MtIHaploRows = 0;
  let m89SubStrataRows = 0;
  let m89Bytes = sharedDictRaw.length;
  const m89CellCounts = Object.create(null);
  let m89BadMtKeys = 0;
  let m89BinRenamedDups = 0;
  let m89N1SiteVariantDups = 0;
  let m89CrossTrackN1Dups = 0;
  let m89AncientPooledOverlaps = 0;
  let m89DoiSlugLeaks = 0;
  let m89AadrMultiLibDups = 0;
  let m89TruncatedSiteLeaks = 0;
  let m89StructuralUnpooledCount = 0;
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
  const m89AadrLibRe =
    /(?<![A-Za-z0-9])(s\d{4,6})(?=_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)|(?:\.[a-z]+)?(?:_p\d{1,5}B?CE)?(?:_t2)?(?:_|$))/gi;
  const m89GlobalAccRe =
    /^(?:i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|cgg\d{5,6}|hgdp\d{5}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})$/i;
  const m89CanonCgg = t => {
    const m = /^cgg_\d_(\d{5,6})$/i.exec(t);
    return m ? `cgg${m[1]}` : t.toLowerCase();
  };
  const m89SeenAadrLib = new Set();
  const m89SeenTrailGlobalTa = new Set();
  const m89SeenTrailGlobalTb = new Set();
  const m89SeenTrailScopedTa = new Map();
  const m89SeenTrailScopedTb = new Map();
  const m89TaVecBuckets = new Map();
  const m89NonSampleSuffixRe =
    /^(?:\d{2,5}(?:bp|bce|ce|ad|bc)|[pstov]\d{1,2}|(?:e|m|l)?(?:ba|ia|n|ca|ma|ha)|mlba|ppn[ab]?|whg|ehg|chg|shg|ane|lsa|hg|up|sg|ag|dg|ho|tw|o\d{1,2}|w5|mnt|wga|sdg)$/i;
  const m89NormSite = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const m89NormSiteBase = s => m89NormSite(s).split(/[(\[,]/)[0].replace(/[^a-z0-9]+/g, ' ').trim();
  const m89StripLib = g => {
    let s = String(g)
      .replace(/\.(?:ag|sg|dg|sdg|ho|wga)(?=_|$)/gi, '')
      .replace(/(^|_)(?:s19_)?(0ls\d{2}|viii5)_[12](?=_sg|_|$)/gi, '$1$2')
      .replace(/_s_([A-Za-z]{3,12})_(\d)(?=_dg|_|$)/gi, '_$1$2')
      .replace(/(^|_)([A-Za-z]{2,8}\d{2,6})_(?:[A-Za-z]{1,8}\d{2,6}|\d{3})_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi, '$1$2')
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
        .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-z]_\d_\d(?=_|$)/gi, '$1$2')
        .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_10bp?(?=_|$)/gi, '$1$2')
        .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_(?:brucken|bruecken|antiqui(?:ty)?|gorokho(?:vo)?|suzdal|france|viking|actual)(?=_|$)/gi, '$1$2')
        .replace(/_ss_a\d+(?=_|$)/gi, '')
        .replace(/_tf\d+_\d+_[a-z](?=_|$)/gi, '')
        .replace(/_bam_(?:bc?|fixe?d?|sort(?:ed)?)(?=_|$)/gi, '')
        .replace(/_sorted_b(?=_|$)/gi, '')
        .replace(/_minus_sg?(?=_|$)/gi, '')
        .replace(/_b_c(?=_|$)/gi, '')
        .replace(/_(?:new_)?v2(?=_|$)/gi, '')
        .replace(
          /_(?:pmd|mer(?:g(?:ed|e_b|e_s|e)?)?|wnon?(?:udg?|u)?|wn|nonudg|noudg|udg|snpca|snpa|all_dat|publishe(?:d(?:_all)?)?|enhance|t2|w5|sg|wgs|wga|sdg|dg|ag|petrous|v62|mix|new|renamed|sweden|cov?|c\d{4}_[ab]|lp\d+_\d+|ad(?:_\d+)?|bc(?:_\d+)?)(?=_|$)/gi,
          '',
        )
        .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[kodbca](?=_|$)/gi, '$1$2')
        .replace(/(^|_)([A-Za-z]{1,16}\d{3,9}[A-Za-z0-9]{0,6})_[swm](?=_|$)/gi, '$1$2')
        .replace(/_+$/, '');
    } while (s !== prev);
    return s;
  };
  const m89StripBinOnly = g => g.replace(/_t2(?=_|$)/gi, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, '');
  const m89StripBin = g => {
    let s = m89StripLib(g);
    let prev;
    do {
      prev = s;
      s = m89StripLib(s.replace(/_s[1-9]\d?$/i, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, ''));
    } while (s !== prev);
    return s;
  };
  const m89TrailingSampleTok = g => {
    const s = m89StripBin(g).replace(/([A-Za-z0-9])[-.]([A-Za-z0-9])/g, '$1_$2');
    const cgg = /(?:^|_)(cgg_\d_\d{5,6})$/i.exec(s);
    if (cgg) return m89CanonCgg(cgg[1]);
    const studyTok = /(?:^|_)([A-Za-z]{2,8}\d{2,5}_(?:saag|i))$/i.exec(s);
    if (studyTok) return studyTok[1].toLowerCase();
    const hyph = /(?:^|_)([A-Za-z]{2}_[A-Za-z]{1,2}\d[A-Za-z]\d{1,3}|[A-Za-z]{2,6}\d{1,4}_\d{4}|[A-Za-z]\d{3,6}_[A-Za-z]\d{3,6}_\d{1,2})$/i.exec(s);
    if (hyph) return hyph[1].toLowerCase();
    const rep1 = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
    if (rep1 && rep1[1].length >= 4 && !m89NonSampleSuffixRe.test(rep1[1])) return rep1[1].toLowerCase();
    const usSub = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6}_\d{1,3}(?:_[A-Za-z])?)$/i.exec(s);
    if (usSub && !m89NonSampleSuffixRe.test(usSub[1])) return usSub[1].toLowerCase();
    const idx = s.lastIndexOf('_');
    const t = idx < 0 ? s : s.slice(idx + 1);
    if (!t || m89NonSampleSuffixRe.test(t)) return null;
    if (
      /^[A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,12}$/.test(t) ||
      /^[A-Za-z]\d{2,9}$/.test(t) ||
      /^\d{1,4}[A-Za-z]{1,4}\d{1,6}$/.test(t)
    ) {
      return m89CanonCgg(t);
    }
    return null;
  };
  const m89BaseNoSample = (g, n) => {
    const s = m89StripBin(g);
    if (n !== 1) return s.toLowerCase();
    const cgg = /^(.*)_cgg_\d_\d{5,6}$/i.exec(s);
    if (cgg) return cgg[1].toLowerCase();
    const rep1 = /^(.*)_([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
    if (rep1 && rep1[2].length >= 4 && !m89NonSampleSuffixRe.test(rep1[2])) return rep1[1].toLowerCase();
    const t = m89TrailingSampleTok(g);
    if (!t) return s.toLowerCase();
    const cut = s.length - t.length - 1;
    return cut > 0 ? s.slice(0, cut).toLowerCase() : s.toLowerCase();
  };
  const m89HasSampleSuffix = r =>
    r.n === 1 && m89BaseNoSample(r.groupId, 1) !== m89StripBin(r.groupId).toLowerCase();
  const m89IsPlaceholderSite = r => {
    const s = m89NormSite(r.site), c = m89NormSite(r.country);
    if (!s || s === c || s === 'unknown' || s === 'other' || s === 'othereurope' || s === 'united kingdom of great britain and northern ireland' || (c === 'united kingdom' && /^united kingdom\b/.test(s))) return true;
    const gs = m89NormSite(r.groupId.replace(/_/g, ' ')), gSt = m89NormSite(m89StripBin(r.groupId).replace(/_/g, ' '));
    if (s === gs || s === gSt) return true;
    return (/^(?:central|northern|southern|eastern|western|north|south|east|west)\s+/.test(s) && s.includes(c)) || (s.startsWith(`${c} `) && s.includes(gs.slice(0, 12)));
  };
  const m89SameOrPlaceholderSite = (a, b) => {
    if (m89IsPlaceholderSite(a) || m89IsPlaceholderSite(b) || m89NormSite(a.site) === m89NormSite(b.site)) return true;
    const ba = m89NormSiteBase(a.site), bb = m89NormSiteBase(b.site);
    return ba.length >= 4 && ba === bb;
  };
  const m89NormBasePrefix = g => m89StripBin(g).toLowerCase().replace(/[-.]+/g, '_');
  const m89IsPrefixSupersededN1 = (a, sa, b, sb) => {
    if (a.id === b.id || sb.length <= sa.length || !sb.startsWith(sa)) return false;
    if (Math.abs(a.dateMeanCe - b.dateMeanCe) > 25 || Math.hypot(a.lat - b.lat, a.lon - b.lon) > 0.05) return false;
    if (sb[sa.length] === '_') return /\d/.test(sb.slice(sa.length + 1));
    return sa.length >= 16 && /^[a-z0-9]+$/i.test(sb.slice(sa.length)) && /\d/.test(sb.slice(Math.max(0, sa.length - 6)));
  };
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
  const m89TaSampleIds = new Set();
  const m89TbSampleIdsSeen = new Set();
  const m89TbSampleIds = [];
  const m89TaVecs = new Set();
  const m89UsedDois = new Set();
  const m89ByScope = Object.create(null);
  const m89ByEpoch = Object.create(null);
  const m89SampleIdRe =
    /(?<![A-Za-z0-9])(i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|ktl\d{3}|maj\d{3}|ma\d{4}|als\d{3}|flr\d{3}|aln\d{3}|da\d{3}|sz\d{2,3}|cl\d{2,3}|cgg_\d_\d{5,6}|cgg\d{5,6}|hgdp\d{5}|can\d{3}|poz\d{2,4}|mk\d{3,4}|a22\d{3}|rmpr\d{2,4}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})(?![A-Za-z0-9])/gi;
  const m89LiteralDupRe = /(?:possible_.*_duplicate|duplicatetowgs)/i;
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

  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M89_SHARDS_DIR, ...entry.shardPath.split('/'))));
    m89Bytes += raw.length;
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const bounds = CANONICAL_EPOCH_BOUNDS[entry.epoch];
    let activeAllW = 0;
    let activeValidW = 0;
    const shardSeenBin = new Set();
    const shardSeenN1 = new Map();
    const shardSufN1ByBase = new Map();
    const shardUnpooled = new Map();
    for (const row of dec.pooledRows) {
      if (!row.excludeFromKde) m89KdeActive++;
      if (/_s[1-9]\d?$/i.test(row.groupId)) m89SubStrataRows++;
      if (row.mtSubcladeShares && Object.keys(row.mtSubcladeShares).some(k => /^I(?:$|[0-9a-z'+*@_-])/.test(k))) {
        m89MtIHaploRows++;
      }
      if (m89DoiSlugRe.test(`${row.site} ${row.groupId} ${row.display}`)) m89DoiSlugLeaks++;
      if (m89TruncSiteRe.test(row.site)) m89TruncatedSiteLeaks++;
      m89AadrLibRe.lastIndex = 0;
      const rowAadr = new Set();
      let aadrLibM;
      while ((aadrLibM = m89AadrLibRe.exec(row.groupId)) !== null) {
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
      if (row.n === 1) {
        const tt = m89TrailingSampleTok(row.groupId);
        if (tt) {
          if (m89GlobalAccRe.test(tt)) {
            const set = entry.track === 'track_a' ? m89SeenTrailGlobalTa : m89SeenTrailGlobalTb;
            if (set.has(tt)) m89WithinTrailingTokDups++;
            set.add(tt);
          } else {
            const sk = `${row.country.toLowerCase()}|${tt}`;
            const map = entry.track === 'track_a' ? m89SeenTrailScopedTa : m89SeenTrailScopedTb;
            const prevs = map.get(sk);
            if (prevs && prevs.some(dm => Math.abs(dm - row.dateMeanCe) <= 1000)) m89WithinTrailingTokDups++;
            if (!prevs) map.set(sk, [row.dateMeanCe]);
            else prevs.push(row.dateMeanCe);
          }
        }
        const nk = `${row.country.toLowerCase()}|${row.dateMeanCe}|${row.primaryDoi}|${sg}`;
        const prevList = shardSeenN1.get(nk);
        if (
          prevList &&
          prevList.some(
            p =>
              (m89IsPlaceholderSite(row) || m89IsPlaceholderSite(p)) &&
              Math.abs(p.lat - row.lat) <= 0.05 &&
              Math.abs(p.lon - row.lon) <= 0.05,
          )
        ) {
          m89N1SiteVariantDups++;
        }
        if (!prevList) shardSeenN1.set(nk, [row]);
        else prevList.push(row);
        const nbk = `${row.country.toLowerCase()}|${row.dateMeanCe}|${row.primaryDoi}|${m89BaseNoSample(row.groupId, 1)}`;
        if (m89HasSampleSuffix(row)) {
          let sl = shardSufN1ByBase.get(nbk);
          if (!sl) { sl = []; shardSufN1ByBase.set(nbk, sl); }
          sl.push(row);
        }
        if (entry.track === 'track_a') {
          let lst = m89TaN1ByKey.get(nk);
          if (!lst) { lst = []; m89TaN1ByKey.set(nk, lst); }
          lst.push(row);
          let bl = m89TaN1ByBase.get(nbk);
          if (!bl) { bl = []; m89TaN1ByBase.set(nbk, bl); }
          bl.push(row);
        } else {
          m89TbN1Rows.push([nk, row]);
          m89TbN1BaseRows.push([nbk, row]);
        }
      }
      if (
        entry.epoch !== 'modern' &&
        (m89HasSampleSuffix(row) || /_s[1-9]\d?$/i.test(row.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(row.groupId))
      ) {
        m89StructuralUnpooledCount++;
        const base = m89BaseNoSample(row.groupId, row.n);
        const uk = `${row.country.toLowerCase()}|${m89NormSite(row.site)}|${base}|${row.primaryDoi}`;
        let arr = shardUnpooled.get(uk);
        if (!arr) { arr = []; shardUnpooled.set(uk, arr); }
        arr.push(row.dateMeanCe);
      }
      m89Rows++;
      m89Individuals += row.n;
      m89ByScope[entry.worldScope] = (m89ByScope[entry.worldScope] ?? 0) + 1;
      m89ByEpoch[entry.epoch] = (m89ByEpoch[entry.epoch] ?? 0) + 1;
      const cellKey = `${entry.epoch}|${entry.worldScope}`;
      m89CellCounts[cellKey] = (m89CellCounts[cellKey] ?? 0) + 1;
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
      if (m89LiteralDupRe.test(row.groupId)) m89LiteralDupLeaks++;
      if (row.n >= 2) {
        const pk = `${row.country.toLowerCase()}|${Math.round(row.dateMeanCe)}|${m89StripLib(row.groupId).toLowerCase()}`;
        const prevP = m89PooledByKey.get(pk);
        if (prevP) {
          if (prevP.some(p => m89SameOrPlaceholderSite(p, row) && Math.hypot(p.lat - row.lat, p.lon - row.lon) <= 0.05)) {
            m89PooledPlaceholderDups++;
          }
          prevP.push(row);
        } else {
          m89PooledByKey.set(pk, [row]);
        }
      }
      if (row.n === 1) {
        const nb = m89NormBasePrefix(row.groupId);
        const cLow = row.country.toLowerCase();
        const glat = Math.floor(row.lat * 10), glon = Math.floor(row.lon * 10);
        for (let dl = -1; dl <= 1; dl++) {
          for (let dn = -1; dn <= 1; dn++) {
            const arr = m89N1GeoByCell.get(`${cLow}|${row.primaryDoi}|${glat + dl}|${glon + dn}`);
            if (arr && arr.some(e => m89IsPrefixSupersededN1(row, nb, e.r, e.nb) || m89IsPrefixSupersededN1(e.r, e.nb, row, nb))) {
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
      const sampleTxt = `${row.id} ${row.groupId} ${row.display} ${row.site}`;
      const rowSampleToks = new Set();
      m89SampleIdRe.lastIndex = 0;
      let sm;
      while ((sm = m89SampleIdRe.exec(sampleTxt)) !== null) rowSampleToks.add(m89CanonCgg(sm[1]));
      if (entry.track === 'track_a') {
        m89TaTriples.add(triple);
        for (const tok of rowSampleToks) {
          if (m89TaSampleIds.has(tok)) m89WithinTrackSampleIdDups++;
          m89TaSampleIds.add(tok);
        }
        const q = row.coords.map(c => Math.round(c * 10000));
        const vk = q.join(',');
        if (m89TaVecs.has(vk)) m89TrackAVecDups++;
        m89TaVecs.add(vk);
        // CODE-V350-R6-04 & R7: exact O(N) 4-axis spatial-bucket check for L_inf <= 0.00035 (|dq| <= 3) && L2 < 0.0005 (sum(dq^2) < 25)
        const b0Lo = Math.floor((q[0] - 3) / 10), b0Hi = Math.floor((q[0] + 3) / 10);
        const b1Lo = Math.floor((q[1] - 3) / 10), b1Hi = Math.floor((q[1] + 3) / 10);
        const b2Lo = Math.floor((q[2] - 3) / 10), b2Hi = Math.floor((q[2] + 3) / 10);
        const b3Lo = Math.floor((q[3] - 3) / 10), b3Hi = Math.floor((q[3] + 3) / 10);
        let foundNear = false;
        for (let b0 = b0Lo; b0 <= b0Hi && !foundNear; b0++) {
          for (let b1 = b1Lo; b1 <= b1Hi && !foundNear; b1++) {
            for (let b2 = b2Lo; b2 <= b2Hi && !foundNear; b2++) {
              for (let b3 = b3Lo; b3 <= b3Hi && !foundNear; b3++) {
                const lst = m89TaVecBuckets.get(`${b0},${b1},${b2},${b3}`);
                if (!lst) continue;
                for (const pq of lst) {
                  let s = 0, ok = true;
                  for (let k = 0; k < 25; k++) {
                    const d = q[k] - pq[k];
                    if (d > 3 || d < -3) { ok = false; break; }
                    s += d * d;
                    if (s >= 25) { ok = false; break; }
                  }
                  if (ok) { foundNear = true; break; }
                }
              }
            }
          }
        }
        if (foundNear) m89TrackANearVecDups++;
        const vbk = `${Math.floor(q[0] / 10)},${Math.floor(q[1] / 10)},${Math.floor(q[2] / 10)},${Math.floor(q[3] / 10)}`;
        let vbl = m89TaVecBuckets.get(vbk);
        if (!vbl) { vbl = []; m89TaVecBuckets.set(vbk, vbl); }
        vbl.push(q);
      } else {
        m89TbTriples.push(triple);
        for (const tok of rowSampleToks) {
          if (m89TbSampleIdsSeen.has(tok)) m89WithinTrackSampleIdDups++;
          m89TbSampleIdsSeen.add(tok);
        }
        if (rowSampleToks.size > 0) m89TbSampleIds.push([...rowSampleToks]);
      }
      if (row.groupId === 'Ignore' || /^Ignore_/i.test(row.groupId)) m89IgnoreLeaks++;
      if (/(?:_cont|_lc)(?:$|[._])/i.test(row.groupId) && !/_LC(?:$|[._])/.test(row.groupId)) m89ContLcLeaks++;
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
      if ((row.n < 3 || row.effectiveN < 3.0 || row.isOutlier || row.isMinorityDiasporaEnclave) && !row.excludeFromKde) {
        m89Nlt3Unexcluded++;
      }
      if (!row.excludeFromKde) {
        activeAllW += row.effectiveN;
        if (row.n >= 3 && row.effectiveN >= 3.0 && !row.isOutlier && !row.isMinorityDiasporaEnclave) {
          activeValidW += row.effectiveN;
        }
      }
    }
    for (const row of dec.pooledRows) {
      if (entry.epoch !== 'modern' && row.n >= 6 && !/_s[1-9]\d?$/i.test(row.groupId) && !/_p\d*(?:25|50|75)B?CE/i.test(row.groupId)) {
        const sg = m89StripBin(row.groupId).toLowerCase();
        const uk = `${row.country.toLowerCase()}|${m89NormSite(row.site)}|${sg}|${row.primaryDoi}`;
        const ds = shardUnpooled.get(uk);
        if (ds && ds.some(d => Math.abs(d - row.dateMeanCe) <= 150)) m89AncientPooledOverlaps++;
      }
      if (row.n === 1 && !m89HasSampleSuffix(row)) {
        const nbk = `${row.country.toLowerCase()}|${row.dateMeanCe}|${row.primaryDoi}|${m89StripBin(row.groupId).toLowerCase()}`;
        const hs = shardSufN1ByBase.get(nbk);
        if (
          hs &&
          hs.some(
            h =>
              (m89IsPlaceholderSite(row) || m89IsPlaceholderSite(h) || m89NormSite(h.site) === m89NormSite(row.site)) &&
              Math.abs(h.lat - row.lat) <= 0.05 &&
              Math.abs(h.lon - row.lon) <= 0.05,
          )
        ) {
          m89WithinN1BaseDups++;
        }
      }
    }
    const delta = Math.abs(activeAllW - activeValidW);
    if (delta > m89MaxKdeDelta) m89MaxKdeDelta = delta;
  }
  for (const tt of m89SeenTrailGlobalTb) {
    if (m89SeenTrailGlobalTa.has(tt)) m89CrossTrailingTokDups++;
  }
  for (const [sk, tbDates] of m89SeenTrailScopedTb) {
    const taDates = m89SeenTrailScopedTa.get(sk);
    if (taDates && tbDates.some(d => taDates.some(td => Math.abs(td - d) <= 1000))) m89CrossTrailingTokDups++;
  }
  for (const [nk, tbRow] of m89TbN1Rows) {
    const taHits = m89TaN1ByKey.get(nk);
    if (
      taHits &&
      taHits.some(
        p =>
          (m89IsPlaceholderSite(tbRow) || m89IsPlaceholderSite(p) || m89NormSite(p.site) === m89NormSite(tbRow.site)) &&
          Math.abs(p.lat - tbRow.lat) <= 0.05 &&
          Math.abs(p.lon - tbRow.lon) <= 0.05,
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
          m89HasSampleSuffix(tbRow) !== m89HasSampleSuffix(p) &&
          (m89IsPlaceholderSite(tbRow) || m89IsPlaceholderSite(p) || m89NormSite(p.site) === m89NormSite(tbRow.site)) &&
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
  for (const toks of m89TbSampleIds) {
    if (toks.some(t => m89TaSampleIds.has(t))) m89CrossTrackSampleIdDups++;
  }

  if (m89Manifest.M89_SHARD_MANIFEST.shards.length !== 94) {
    failures.push(`M89: expected 94 shards, got ${m89Manifest.M89_SHARD_MANIFEST.shards.length}`);
  }
  if (m89Rows !== 31378 || m89Rows !== m89Manifest.M89_SHARD_MANIFEST.totalUniqueCohorts) {
    failures.push(`M89: expected 31,378 cohorts, got ${m89Rows}`);
  }
  if (m89Individuals !== 100166 || m89Individuals !== m89Manifest.M89_SHARD_MANIFEST.totalUniqueIndividuals) {
    failures.push(`M89: expected 100,166 exact unique individuals, got ${m89Individuals}`);
  }
  if (m89KdeActive < 4840) {
    failures.push(`CODE-V350-R2-02: M89 zero-duplicate KDE-active cohorts dropped below 4,840 (got ${m89KdeActive})`);
  }
  if (m89MtIHaploRows < 260) {
    failures.push(`CODE-V350-R2-01: M89 PhyloTree macro-haplogroup I cohorts dropped below 260 (got ${m89MtIHaploRows})`);
  }
  if (m89SubStrataRows < 650) {
    failures.push(`CODE-V350-R2-02: M89 disjoint _sK cemetery sub-strata dropped below 650 (got ${m89SubStrataRows})`);
  }
  if (m89StructuralUnpooledCount < 10000) {
    failures.push(`CODE-V350-R3-01: structural unpooled row index unexpectedly small (${m89StructuralUnpooledCount} < 10000)`);
  }
  if (m89LiteralDupLeaks !== 0) {
    failures.push(`CODE-V350-R7-01: M89 AADR literal biological/WGS duplicate rows (Possible_*_Duplicate/duplicateToWGS) = ${m89LiteralDupLeaks}`);
  }
  if (m89PooledPlaceholderDups !== 0) {
    failures.push(`CODE-V350-R7-01: M89 pooled (n>=2) placeholder/same-siteBase proximity duplicates = ${m89PooledPlaceholderDups}`);
  }
  if (m89PrefixN1Dups !== 0) {
    failures.push(`CODE-V350-R7-04: M89 prefix-superseded n=1 duplicates (digit-suffixed sites/truncated labels) = ${m89PrefixN1Dups}`);
  }
  if (m89TrackANearVecDups !== 0) {
    failures.push(`CODE-V350-R6-04: M89 Track A near-identical 25D vector clones (L_inf<=0.00035 & L2<0.0005) = ${m89TrackANearVecDups}`);
  }
  if (m89WithinTrailingTokDups !== 0) failures.push(`CODE-V350-R4-01: M89 within-track trailing sample-token duplicates = ${m89WithinTrailingTokDups}`);
  if (m89CrossTrailingTokDups !== 0) failures.push(`CODE-V350-R4-01: M89 cross-track trailing sample-token duplicates = ${m89CrossTrailingTokDups}`);
  if (m89WithinN1BaseDups !== 0) failures.push(`CODE-V350-R3-02: M89 within-track unsuffixed-vs-suffixed n=1 duplicates = ${m89WithinN1BaseDups}`);
  if (m89CrossN1BaseDups !== 0) failures.push(`CODE-V350-R3-02: M89 cross-track unsuffixed-vs-suffixed n=1 duplicates = ${m89CrossN1BaseDups}`);
  if (m89DoiSlugLeaks !== 0) failures.push(`CODE-V350-R2-04: M89 raw DOI-slug metadata leaks = ${m89DoiSlugLeaks}`);
  if (m89AadrMultiLibDups !== 0) failures.push(`CODE-V350-R3-03: M89 AADR multi-extract/multi-library s-ID duplicates = ${m89AadrMultiLibDups}`);
  if (m89TruncatedSiteLeaks !== 0) failures.push(`CODE-V350-R2-06: M89 3-char truncated site leaks = ${m89TruncatedSiteLeaks}`);
  if (m89ByScope.south_asia !== 1140 || m89Manifest.M89_SHARD_MANIFEST.byScope?.south_asia !== 1140) {
    failures.push(`M89: expected south_asia=1140, got ${m89ByScope.south_asia}`);
  }
  if (m89ByScope.sub_saharan_africa !== 857 || m89Manifest.M89_SHARD_MANIFEST.byScope?.sub_saharan_africa !== 857) {
    failures.push(`M89: expected sub_saharan_africa=857, got ${m89ByScope.sub_saharan_africa}`);
  }
  if (m89ByScope.americas !== 1899 || m89Manifest.M89_SHARD_MANIFEST.byScope?.americas !== 1899) {
    failures.push(`M89: expected americas=1899, got ${m89ByScope.americas}`);
  }
  for (const [ep, cnt] of Object.entries(m89ByEpoch)) {
    if (m89Manifest.M89_SHARD_MANIFEST.byEpoch[ep] !== cnt) {
      failures.push(`M89: manifest.byEpoch.${ep} (${m89Manifest.M89_SHARD_MANIFEST.byEpoch[ep]}) != decoded (${cnt})`);
    }
  }
  if (m89ByEpoch.copper_bronze !== 6520 || m89ByEpoch.migration !== 5057 || m89ByEpoch.medieval !== 4512) {
    failures.push(
      `M89: expected copper_bronze=6520, migration=5057, medieval=4512, got ${m89ByEpoch.copper_bronze}/${m89ByEpoch.migration}/${m89ByEpoch.medieval}`,
    );
  }
  // Wave 3C permanent 7x7 epoch-by-region coverage floors (all 49 cells locked post-dedup)
  const m89Wave3cFloors = Object.freeze({
    'prehistoric|europe': 3579, 'prehistoric|mena': 571, 'prehistoric|south_asia': 0, 'prehistoric|east_asia': 701, 'prehistoric|southeast_asia': 5, 'prehistoric|sub_saharan_africa': 44, 'prehistoric|americas': 147,
    'copper_bronze|europe': 4023, 'copper_bronze|mena': 706, 'copper_bronze|south_asia': 84, 'copper_bronze|east_asia': 1502, 'copper_bronze|southeast_asia': 32, 'copper_bronze|sub_saharan_africa': 38, 'copper_bronze|americas': 135,
    'iron_age|europe': 3074, 'iron_age|mena': 459, 'iron_age|south_asia': 81, 'iron_age|east_asia': 890, 'iron_age|southeast_asia': 64, 'iron_age|sub_saharan_africa': 46, 'iron_age|americas': 174,
    'migration|europe': 4158, 'migration|mena': 172, 'migration|south_asia': 35, 'migration|east_asia': 336, 'migration|southeast_asia': 97, 'migration|sub_saharan_africa': 33, 'migration|americas': 226,
    'medieval|europe': 2987, 'medieval|mena': 130, 'medieval|south_asia': 31, 'medieval|east_asia': 284, 'medieval|southeast_asia': 105, 'medieval|sub_saharan_africa': 98, 'medieval|americas': 877,
    'early_modern|europe': 305, 'early_modern|mena': 24, 'early_modern|south_asia': 19, 'early_modern|east_asia': 231, 'early_modern|southeast_asia': 103, 'early_modern|sub_saharan_africa': 96, 'early_modern|americas': 184,
    'modern|europe': 1250, 'modern|mena': 886, 'modern|south_asia': 890, 'modern|east_asia': 605, 'modern|southeast_asia': 203, 'modern|sub_saharan_africa': 502, 'modern|americas': 156,
  });
  for (const [cell, minCnt] of Object.entries(m89Wave3cFloors)) {
    const got = m89CellCounts[cell] ?? 0;
    if (got < minCnt) failures.push(`M89 Wave 3C floor breach on ${cell}: got ${got} < ${minCnt}`);
  }
  if (m89BadMtKeys !== 0) failures.push(`CODE-V350-03: M89 invalid/numeric mtSubcladeShares keys = ${m89BadMtKeys}`);
  if (m89BinRenamedDups !== 0) failures.push(`CODE-V350-01: M89 bin-renamed duplicate cohort pairs = ${m89BinRenamedDups}`);
  if (m89AncientPooledOverlaps !== 0) failures.push(`CODE-V350-01: M89 ancient pooled-vs-unpooled cemetery overlaps = ${m89AncientPooledOverlaps}`);
  if (m89N1SiteVariantDups !== 0) failures.push(`CODE-V350-02: M89 n=1 site-variant duplicate rows = ${m89N1SiteVariantDups}`);
  if (m89CrossTrackN1Dups !== 0) failures.push(`CODE-V350-02: M89 cross-track n=1 duplicate rows = ${m89CrossTrackN1Dups}`);
  if (m89Bytes > 1_850_000) failures.push(`M89: total .ohge v2 payload ${m89Bytes} exceeds 1,850,000 B`);
  if (m89Manifest.M89_SHARD_MANIFEST.vectorRmse25d > 0.00015) {
    failures.push(`M89: 25D RMSE ${m89Manifest.M89_SHARD_MANIFEST.vectorRmse25d} > 0.00015`);
  }
  if (m89UsedDois.size !== 427 || m89Citations.M89_CITATION_COUNT !== 427) {
    failures.push(`M89: expected 427 zero-orphan DOIs, got used=${m89UsedDois.size}, table=${m89Citations.M89_CITATION_COUNT}`);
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
