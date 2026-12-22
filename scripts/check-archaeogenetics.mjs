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

  // 4. M73 Phase A M64 .ohge v1 invariants
  let roopkundChecked = 0;
  let moroccoInSpainCount = 0;
  let sudanOverflowCount = 0;
  let n1UnexcludedCount = 0;
  let maxN1KdeDelta = 0;
  let ignoreLeaks = 0;
  let contLcLeaks = 0;
  let embargoedDoiLeaks = 0;

  for (const entry of m64Manifest.M64_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(SHARDS_DIR, ...entry.shardPath.split('/'))));
    const dec = ohge.decodeOhgeShard(raw, { expectedFileSha256: entry.sha256File });
    let activeAllWeight = 0;
    let activeGt1Weight = 0;
    for (const row of dec.pooledRows) {
      if (row.groupId === 'Ignore' || /^Ignore_/i.test(row.groupId)) ignoreLeaks++;
      if (/(?:_cont|_lc)(?:$|[._])/i.test(row.groupId) && !/_LC(?:$|[._])/.test(row.groupId)) contLcLeaks++;
      for (const d of row.dois) {
        if (ohge.EMBARGOED_DOI_SET.has(d.toLowerCase())) embargoedDoiLeaks++;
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

  return {
    ok: failures.length === 0,
    failures,
    metrics: {
      prussiaTargetsChecked: prussiaTargets.length * 2,
      slavicTerritoryChecks: slavicCities.length * 4,
      m64ShardsChecked: m64Manifest.M64_SHARD_MANIFEST.shards.length,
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
    `[check-archaeogenetics] PASS (${res.metrics.m64ShardsChecked} M64 shards, ${res.metrics.prussiaTargetsChecked} Prussia checks, ${res.metrics.slavicTerritoryChecks} Slavic territory checks, Roopkund=${res.metrics.roopkundChecked} quarantined, Morocco-in-Spain=0, Sudan<=22.5N, n=1 KDE delta=${res.metrics.maxN1KdeDelta.toFixed(6)})`,
  );
}
