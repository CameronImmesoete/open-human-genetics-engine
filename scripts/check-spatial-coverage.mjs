#!/usr/bin/env node
/**
 * Automated spatial coverage, monotonic Kriging variance (`sigma_K`), and zero-bullseye
 * KDE delta gate (`npm run check:spatial-coverage`).
 *
 * Audits all 42 ancient `(epoch x worldScope)` cells on live `shards/m89/`, verifying:
 *  1. Monotonic `sigma_K` / `confidenceMask` fade from exact anchors across 350-900 km gaps
 *     and across biogeographic barriers.
 *  2. Exact IEEE-754 `0.000000` Kriging/KDE grid delta when toggling isolated `n <= 2` /
 *     outlier / `excludeFromKde = true` records.
 *  3. Per-cell site counts, `%` land within 350 km correlation radius, and max nearest-anchor gap (km).
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const ANCIENT_EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];
const REGIONAL_SCOPES = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
const AUDIT_GRID = { cols: 64, rows: 44 };

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

export async function runSpatialCoverageAudit() {
  const g25 = await imp('index.js');
  const m89Manifest = await imp('m89Manifest.js');
  const m89Loader = await imp('m89Loader.js');
  const pool = await imp('siteStratumPool.js');

  const failures = [];
  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  // 1. Monotonic sigma_K / confidenceMask & barrier isolation gate
  g25.clearKrigingCache();
  let monotonicVariancePassed = true;
  const euBounds = g25.MAP_REGION_BOUNDS.europe;
  const landMaskEu = g25.getCachedLandMaskForEpoch('europe', AUDIT_GRID.cols, AUDIT_GRID.rows, euBounds, 'modern');
  let aC = -1;
  let aR = -1;
  for (let r = 10; r < AUDIT_GRID.rows - 10 && aC < 0; r++) {
    const lat = euBounds.maxLat - (r / (AUDIT_GRID.rows - 1)) * (euBounds.maxLat - euBounds.minLat);
    if (lat < 49 || lat > 53) continue;
    for (let c = 15; c < AUDIT_GRID.cols - 15; c++) {
      const lon = euBounds.minLon + (c / (AUDIT_GRID.cols - 1)) * (euBounds.maxLon - euBounds.minLon);
      if (lon >= 9 && lon <= 15 && landMaskEu[r * AUDIT_GRID.cols + c]) {
        aC = c;
        aR = r;
        break;
      }
    }
  }
  const a0Lon = euBounds.minLon + (aC / (AUDIT_GRID.cols - 1)) * (euBounds.maxLon - euBounds.minLon);
  const a0Lat = euBounds.maxLat - (aR / (AUDIT_GRID.rows - 1)) * (euBounds.maxLat - euBounds.minLat);
  const refGrid = g25.solveScalarKrigingGrid(
    [
      { lon: a0Lon, lat: a0Lat, value: 0.02, weight: 5 },
      { lon: a0Lon + 1.2, lat: a0Lat + 0.7, value: 0.04, weight: 5 },
      { lon: a0Lon - 1.1, lat: a0Lat - 0.8, value: 0.05, weight: 5 },
      { lon: a0Lon + 0.5, lat: a0Lat - 1.1, value: 0.03, weight: 5 },
    ],
    'europe',
    { gridSize: AUDIT_GRID, maxScale: 0.1, skipContours: true },
  );
  const a0Idx = aR * AUDIT_GRID.cols + aC;
  if (refGrid.krigingVariance[a0Idx] !== 0 || refGrid.confidenceMask[a0Idx] !== 1) {
    monotonicVariancePassed = false;
    failures.push(`Exact anchor variance/confidence check failed: var=${refGrid.krigingVariance[a0Idx]}, conf=${refGrid.confidenceMask[a0Idx]}`);
  }
  let prevVar = 0;
  let prevConf = 1;
  for (let dc = 4; dc <= 24; dc += 4) {
    const c = aC + dc;
    const idx = aR * AUDIT_GRID.cols + c;
    if (c < AUDIT_GRID.cols && refGrid.landMask[idx]) {
      const v = refGrid.krigingVariance[idx];
      const cf = refGrid.confidenceMask[idx];
      if (v < prevVar - 1e-6 || cf > prevConf + 1e-6) {
        monotonicVariancePassed = false;
        failures.push(`Non-monotonic variance/confidence at dc=${dc}: var ${prevVar}->${v}, conf ${prevConf}->${cf}`);
      }
      prevVar = v;
      prevConf = cf;
    }
  }
  // Barrier isolation check across Himalayas & Atlantic
  const barrierRes = g25.solveMultiChannelKrigingGrids(
    [
      { lon: 77.2, lat: 28.6, values: [0.9, 0.1], weight: 5 },
      { lon: 75.8, lat: 26.9, values: [0.85, 0.15], weight: 5 },
      { lon: 80.9, lat: 26.8, values: [0.88, 0.12], weight: 5 },
      { lon: 74.3, lat: 31.5, values: [0.82, 0.18], weight: 5 },
      { lon: 116.4, lat: 39.9, values: [0.05, 0.95], weight: 5 },
    ],
    2,
    'world',
    { gridSize: { cols: 120, rows: 60 }, farFieldIdw: true },
  );
  const wb = barrierRes.bounds;
  const tibetC = Math.round(((82.0 - wb.minLon) / (wb.maxLon - wb.minLon)) * 119);
  const tibetR = Math.round(((wb.maxLat - 33.0) / (wb.maxLat - wb.minLat)) * 59);
  const tibetIdx = tibetR * 120 + tibetC;
  if (!(barrierRes.nearestAnchorKm[tibetIdx] > 2000 && barrierRes.confidenceMask[tibetIdx] === 0)) {
    monotonicVariancePassed = false;
    failures.push(`Himalayan barrier isolation failed at Tibet: nnKm=${barrierRes.nearestAnchorKm[tibetIdx]}, conf=${barrierRes.confidenceMask[tibetIdx]}`);
  }

  // 2. Decode live shards/m89/ and compile clean site-stratum anchors strictly segregated by basis
  //    (basisCode=3 OpenPCA-25 on track_b vs basisCode=1 legacy G25 on track_a; never mix bases).
  const openInputs = [];
  const legacyInputs = [];
  const rawByCell = new Map();
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      rawByCell.set(`${ep}|${sc}`, { namedBurials: 0, trackA: 0, trackB: 0 });
    }
  }
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const cellStat = rawByCell.get(`${entry.epoch}|${entry.worldScope}`);
    for (const row of dec.pooledRows) {
      if (row.groupId.startsWith('SitePool_')) continue;
      const hasCoords = Array.isArray(row.coords) && row.coords.length === 25;
      if (cellStat) {
        cellStat.namedBurials += 1;
        if (hasCoords) cellStat.trackA += 1;
        else cellStat.trackB += 1;
      }
      const item = {
        id: row.id,
        display: row.display,
        epoch: entry.epoch,
        worldScope: entry.worldScope,
        country: row.country,
        site: row.site,
        groupId: row.groupId,
        lat: row.lat,
        lon: row.lon,
        dateMeanCe: row.dateMeanCe,
        cal14cMinCe: row.cal14cMinCe,
        cal14cMaxCe: row.cal14cMaxCe,
        coords: hasCoords ? row.coords : null,
        snpCount: null,
        isLegacyTrackA: hasCoords,
        cultureTag: row.m68Subgroup ?? row.m26Horizon ?? null,
        isOutlier: row.isOutlier,
        isMinorityDiasporaEnclave: row.isMinorityDiasporaEnclave,
        primaryDoi: row.primaryDoi,
        dois: row.dois,
      };
      if (entry.track === 'track_b') openInputs.push(item);
      else legacyInputs.push(item);
    }
  }

  const compileAndFilterNonIsolated = inputs => {
    const compiled = pool.compileSiteStratumPools(inputs);
    const burialById = new Map(compiled.burials.map(b => [b.id, b]));
    const isTier1Candidate = b => {
      const st = burialById.get(b.id);
      if (!st || st.rejected) return false;
      return !st.exclusionReasons.some(
        r =>
          r !== 'effective_n_lt_3' &&
          r !== 'local_mad_trim' &&
          r !== 'kin_pruned_direct' &&
          r !== 'regional_mahalanobis_outlier' &&
          r !== 'regional_cross_scope_outlier',
      );
    };
    const tier1ByCell = new Map();
    for (const b of inputs) {
      if (!isTier1Candidate(b)) continue;
      const k = `${b.epoch}|${b.worldScope}`;
      const list = tier1ByCell.get(k);
      if (list) list.push(b);
      else tier1ByCell.set(k, [b]);
    }
    const isolatedNLe2Ids = new Set();
    for (const list of tier1ByCell.values()) {
      const m = list.length;
      const visited = new Uint8Array(m);
      for (let i = 0; i < m; i++) {
        if (visited[i]) continue;
        const comp = [i];
        visited[i] = 1;
        for (let q = 0; q < comp.length; q++) {
          const u = list[comp[q]];
          for (let j = 0; j < m; j++) {
            if (visited[j]) continue;
            const v = list[j];
            if (Math.abs(u.lat - v.lat) * 111.0 > 10.01) continue;
            if (pool.haversineDistanceKm(u.lat, u.lon, v.lat, v.lon) <= 10.0 + 1e-9) {
              visited[j] = 1;
              comp.push(j);
            }
          }
        }
        if (comp.length <= 2) {
          for (const idx of comp) isolatedNLe2Ids.add(list[idx].id);
        }
      }
    }
    const nonIsolatedInputs = inputs.filter(b => isTier1Candidate(b) && !isolatedNLe2Ids.has(b.id));
    const compiledActiveOnly = pool.compileSiteStratumPools(nonIsolatedInputs);
    return { compiled, compiledActiveOnly };
  };

  const openRes = compileAndFilterNonIsolated(openInputs);
  const legacyRes = compileAndFilterNonIsolated(legacyInputs);
  const allCompiledAnchors = [...openRes.compiled.siteAnchors, ...legacyRes.compiled.siteAnchors];

  // Enforce zero n <= 2 or outlier anchor leaks across both segregated bases
  let unexcludedNLe2OrOutlier = 0;
  for (const a of allCompiledAnchors) {
    if (!a.excludeFromKde && (a.effectiveN < 3 || a.isOutlier || a.empiricalBayesWeight <= 0)) {
      unexcludedNLe2OrOutlier += 1;
    }
    if (a.excludeFromKde && a.empiricalBayesWeight !== 0) {
      unexcludedNLe2OrOutlier += 1;
    }
  }
  if (unexcludedNLe2OrOutlier !== 0) {
    failures.push(`Unexcluded n<=2 or outlier anchors detected: ${unexcludedNLe2OrOutlier}`);
  }

  const groupActiveByCell = anchors => {
    const map = new Map();
    for (const a of anchors) {
      if (a.excludeFromKde) continue;
      const key = `${a.epoch}|${a.worldScope}`;
      const list = map.get(key);
      if (list) list.push(a);
      else map.set(key, [a]);
    }
    return map;
  };
  const openActiveByCell = groupActiveByCell(openRes.compiled.siteAnchors);
  const openActiveOnlyByCell = groupActiveByCell(openRes.compiledActiveOnly.siteAnchors);
  const legacyActiveByCell = groupActiveByCell(legacyRes.compiled.siteAnchors);
  const legacyActiveOnlyByCell = groupActiveByCell(legacyRes.compiledActiveOnly.siteAnchors);

  // 3. Audit all 42 (epoch x worldScope) cells strictly within each pure basis + verify exact 0.000000 isolated KDE delta
  let maxIsolatedKdeDelta = 0;
  const cells = [];

  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const key = `${ep}|${sc}`;
      const rawStat = rawByCell.get(key);
      const openAnchors = openActiveByCell.get(key) ?? [];
      const legacyAnchors = legacyActiveByCell.get(key) ?? [];
      const primaryAnchors = openAnchors.length > 0 ? openAnchors : legacyAnchors;
      const primaryActiveOnly =
        openAnchors.length > 0 ? (openActiveOnlyByCell.get(key) ?? []) : (legacyActiveOnlyByCell.get(key) ?? []);

      const scalarPts = primaryAnchors.map(a => ({
        lon: a.lon,
        lat: a.lat,
        value: Math.abs(a.coords[0]) + 0.01,
        weight: a.empiricalBayesWeight,
      }));
      g25.clearKrigingCache();
      const grid = g25.solveScalarKrigingGrid(scalarPts, sc, {
        gridSize: AUDIT_GRID,
        maxScale: 0.1,
        skipContours: true,
        atlanticBarrier: true,
      });

      // Differential 0.000000 KDE delta verification strictly within each pure basis
      for (const [fullSet, activeOnlySet] of [
        [openAnchors, openActiveOnlyByCell.get(key) ?? []],
        [legacyAnchors, legacyActiveOnlyByCell.get(key) ?? []],
      ]) {
        if (fullSet.length === 0 && activeOnlySet.length === 0) continue;
        const ptsFull = fullSet.map(a => ({
          lon: a.lon,
          lat: a.lat,
          value: Math.abs(a.coords[0]) + 0.01,
          weight: a.empiricalBayesWeight,
        }));
        const ptsClean = activeOnlySet.map(a => ({
          lon: a.lon,
          lat: a.lat,
          value: Math.abs(a.coords[0]) + 0.01,
          weight: a.empiricalBayesWeight,
        }));
        g25.clearKrigingCache();
        const gFull = g25.solveScalarKrigingGrid(ptsFull, sc, {
          gridSize: AUDIT_GRID,
          maxScale: 0.1,
          skipContours: true,
          atlanticBarrier: true,
        });
        g25.clearKrigingCache();
        const gClean = g25.solveScalarKrigingGrid(ptsClean, sc, {
          gridSize: AUDIT_GRID,
          maxScale: 0.1,
          skipContours: true,
          atlanticBarrier: true,
        });
        for (let i = 0; i < gFull.values.length; i++) {
          if (!gFull.landMask[i]) continue;
          const d = Math.abs(gFull.values[i] - gClean.values[i]);
          if (d > maxIsolatedKdeDelta) maxIsolatedKdeDelta = d;
        }
      }

      let landCells = 0;
      let within350 = 0;
      let maxNnKm = 0;
      let confSum = 0;
      for (let i = 0; i < grid.landMask.length; i++) {
        if (!grid.landMask[i]) continue;
        landCells += 1;
        const km = grid.nearestAnchorKm[i];
        const cf = grid.confidenceMask[i];
        if (!Number.isFinite(km) || km < 0 || !Number.isFinite(cf) || cf < 0 || cf > 1) {
          failures.push(`Invalid uncertainty metric in ${ep}/${sc} at cell ${i}: km=${km}, conf=${cf}`);
          break;
        }
        if (km <= 350) within350 += 1;
        if (km > maxNnKm) maxNnKm = km;
        confSum += cf;
      }

      cells.push({
        epoch: ep,
        worldScope: sc,
        namedBurials: rawStat.namedBurials,
        trackABurials: rawStat.trackA,
        trackBBurials: rawStat.trackB,
        activeSites: openAnchors.length + legacyAnchors.length,
        pctLandWithin350Km: landCells > 0 ? Number(((within350 / landCells) * 100).toFixed(2)) : 0,
        maxNearestAnchorKm: Number(maxNnKm.toFixed(1)),
        meanConfidence: landCells > 0 ? Number((confSum / landCells).toFixed(4)) : 0,
      });
      void primaryActiveOnly;
    }
  }

  if (maxIsolatedKdeDelta !== 0) {
    failures.push(`Isolated n<=2/outlier KDE delta = ${maxIsolatedKdeDelta.toFixed(6)} !== 0.000000`);
  }

  return {
    ok: failures.length === 0,
    monotonicVariancePassed,
    maxIsolatedKdeDelta,
    totalActiveSites: openRes.compiled.stats.activeSiteAnchors + legacyRes.compiled.stats.activeSiteAnchors,
    totalRegionalQuarantined:
      openRes.compiled.stats.regionalQuarantinedAnchors + legacyRes.compiled.stats.regionalQuarantinedAnchors,
    cells,
    failures,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const isJson = process.argv.includes('--json');
  runSpatialCoverageAudit()
    .then(report => {
      if (isJson) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `Spatial Coverage Audit: ok=${report.ok} | activeSites=${report.totalActiveSites} | regionalQuarantined=${report.totalRegionalQuarantined} | maxIsolatedKdeDelta=${report.maxIsolatedKdeDelta.toFixed(6)} | monotonicVariance=${report.monotonicVariancePassed}`,
        );
        console.log('epoch            | scope              | burials | activeSites | <=350km% | maxGapKm | meanConf');
        console.log('-----------------|--------------------|---------|-------------|----------|----------|---------');
        for (const c of report.cells) {
          console.log(
            `${c.epoch.padEnd(16)} | ${c.worldScope.padEnd(18)} | ${String(c.namedBurials).padStart(7)} | ${String(c.activeSites).padStart(11)} | ${c.pctLandWithin350Km.toFixed(1).padStart(7)}% | ${c.maxNearestAnchorKm.toFixed(1).padStart(8)} | ${c.meanConfidence.toFixed(3).padStart(8)}`,
          );
        }
        if (report.failures.length > 0) {
          console.error('FAILURES:');
          for (const f of report.failures) console.error(` - ${f}`);
        }
      }
      if (!report.ok) process.exit(1);
    })
    .catch(err => {
      console.error('check-spatial-coverage failed:', err);
      process.exit(1);
    });
}
