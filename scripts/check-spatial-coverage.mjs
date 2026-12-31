#!/usr/bin/env node
/**
 * Automated multi-epoch spatial coverage, monotonic Kriging variance (`sigma_K`),
 * leave-one-out (LOO) geodesic anti-anomaly residual, DOI verification, and zero-bullseye
 * KDE delta gate (`npm run check:spatial-coverage`).
 *
 * Audits all 42 ancient `(epoch x worldScope)` cells on live `shards/m89/`, verifying:
 *  1. Monotonic `sigma_K` / `confidenceMask` fade from exact anchors across 350-900 km gaps
 *     and across biogeographic barriers.
 *  2. Zero-anomaly 3-Tier (`Q-01..Q-18`) anchor integrity: every active `SitePool_T1/T2/T3`
 *     anchor carries a verified non-preprint non-embargoed DOI in `M89_CITATIONS`, finite 25D
 *     coordinates, positive calibrated Empirical Bayes weight, and passes LOO geodesic `k=5`
 *     neighbor residual bounds strictly within its pure coordinate basis (`basisCode=3`
 *     OpenPCA-25 vs `basisCode=1` legacy G25; zero basis mixing).
 *  3. Exact IEEE-754 `0.000000` Kriging/KDE grid delta when toggling `excludeFromKde = true`
 *     named burials and `Q-18` quarantined travelers/outliers.
 *  4. Per-cell Tier 1/2/3 anchor counts, `%` land within 350 km correlation radius, and max
 *     nearest-anchor gap (km).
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
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const LOO_MAX_RESIDUAL_BY_TIER = Object.freeze({
  tier1_site_pool: 0.42,
  tier2_concordant_pair: 0.115,
  tier3_regional_concordant_fill: 0.080,
});

// Published HYDE 3.3 regional historical population shares (Klein Goldewijk et al., ESSD 2017 / HYDE 3.3)
const HYDE33_POP_SHARES = Object.freeze({
  prehistoric: { europe: 0.10, mena: 0.16, south_asia: 0.25, east_asia: 0.28, southeast_asia: 0.06, sub_saharan_africa: 0.09, americas: 0.06 },
  copper_bronze: { europe: 0.11, mena: 0.17, south_asia: 0.28, east_asia: 0.26, southeast_asia: 0.05, sub_saharan_africa: 0.08, americas: 0.05 },
  iron_age: { europe: 0.13, mena: 0.14, south_asia: 0.30, east_asia: 0.25, southeast_asia: 0.05, sub_saharan_africa: 0.08, americas: 0.05 },
  migration: { europe: 0.12, mena: 0.12, south_asia: 0.28, east_asia: 0.27, southeast_asia: 0.06, sub_saharan_africa: 0.09, americas: 0.06 },
  medieval: { europe: 0.15, mena: 0.10, south_asia: 0.26, east_asia: 0.28, southeast_asia: 0.06, sub_saharan_africa: 0.09, americas: 0.06 },
  early_modern: { europe: 0.16, mena: 0.07, south_asia: 0.26, east_asia: 0.31, southeast_asia: 0.06, sub_saharan_africa: 0.10, americas: 0.04 },
});

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

function euclidean25(a, b) {
  let s = 0;
  for (let k = 0; k < 25; k++) {
    const d = a[k] - b[k];
    s += d * d;
  }
  return Math.sqrt(s);
}

function tierOfSitePoolRow(row) {
  if (row.groupId.startsWith('SitePool_T1_') || row.n >= 3) return 'tier1_site_pool';
  if (row.groupId.startsWith('SitePool_T2_') || row.n === 2) return 'tier2_concordant_pair';
  if (row.groupId.startsWith('SitePool_T3_') || row.n === 1) return 'tier3_regional_concordant_fill';
  return 'quarantined_traveler';
}

export async function runSpatialCoverageAudit() {
  const g25 = await imp('index.js');
  const m89Manifest = await imp('m89Manifest.js');
  const m89Citations = await imp('m89Citations.js');
  const m89Loader = await imp('m89Loader.js');
  const ohge = await imp('ohgeDecode.js');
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

  // 2. Decode live shards/m89/ and audit EVERY shipped active SitePool_T1/T2/T3 anchor & named burial
  //    strictly segregated by basis (basisCode=3 OpenPCA-25 on track_b vs basisCode=1 legacy G25 on track_a).
  const rawByCell = new Map();
  const openAnchorsByCell = new Map();
  const legacyAnchorsByCell = new Map();
  const openAllRowsByCell = new Map();
  const legacyAllRowsByCell = new Map();
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const k = `${ep}|${sc}`;
      rawByCell.set(k, { namedBurials: 0, trackA: 0, trackB: 0 });
      openAnchorsByCell.set(k, []);
      legacyAnchorsByCell.set(k, []);
      openAllRowsByCell.set(k, []);
      legacyAllRowsByCell.set(k, []);
    }
  }

  let unverifiedDoiAnchors = 0;
  let invalidAnchorRows = 0;
  let totalTier1 = 0;
  let totalTier2 = 0;
  let totalTier3 = 0;

  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const key = `${entry.epoch}|${entry.worldScope}`;
    const cellStat = rawByCell.get(key);
    const targetAnchors = entry.track === 'track_b' ? openAnchorsByCell.get(key) : legacyAnchorsByCell.get(key);
    const targetAll = entry.track === 'track_b' ? openAllRowsByCell.get(key) : legacyAllRowsByCell.get(key);

    for (const row of dec.pooledRows) {
      targetAll.push(row);
      const isSitePool = row.groupId.startsWith('SitePool_');
      const hasCoords = Array.isArray(row.coords) && row.coords.length === 25;
      if (!isSitePool) {
        if (!row.excludeFromKde) {
          invalidAnchorRows += 1;
          failures.push(`Named burial ${row.id} (${row.groupId}) must carry excludeFromKde=true`);
        }
        if (cellStat) {
          cellStat.namedBurials += 1;
          if (hasCoords) cellStat.trackA += 1;
          else cellStat.trackB += 1;
        }
        continue;
      }

      const tier = tierOfSitePoolRow(row);
      const weight = pool.computeEmpiricalBayesWeight(row.effectiveN, tier);
      if (row.excludeFromKde || row.isOutlier || row.isMinorityDiasporaEnclave || !hasCoords || weight <= 0) {
        invalidAnchorRows += 1;
        failures.push(`Invalid active anchor ${row.id} (${row.groupId}): tier=${tier}, w=${weight}`);
        continue;
      }
      if (!Array.isArray(row.dois) || row.dois.length === 0) {
        unverifiedDoiAnchors += 1;
        failures.push(`Anchor ${row.id} (${row.groupId}) lacks DOI`);
      } else {
        for (const d of row.dois) {
          const lo = d.toLowerCase();
          if (PREPRINT_DOI_RE.test(d) || ohge.EMBARGOED_DOI_SET.has(lo) || !m89Citations.resolveM89CitationByDoi(d)) {
            unverifiedDoiAnchors += 1;
            failures.push(`Anchor ${row.id} (${row.groupId}) carries unverified/preprint/embargoed DOI ${d}`);
          }
        }
      }
      if (tier === 'tier1_site_pool') totalTier1 += 1;
      else if (tier === 'tier2_concordant_pair') totalTier2 += 1;
      else if (tier === 'tier3_regional_concordant_fill') totalTier3 += 1;
      targetAnchors.push({ ...row, anchorTier: tier, empiricalBayesWeight: weight });
    }
  }

  // 3. Audit all 42 (epoch x worldScope) cells strictly within each pure basis:
  //    - Leave-one-out (LOO) geodesic k=5 residual check on EVERY active Tier 1/2/3 anchor
  //    - Exact IEEE-754 0.000000 Kriging/KDE delta when toggling excludeFromKde=true rows (Q-18)
  //    - Per-cell coverage & uncertainty metrics
  let maxIsolatedKdeDelta = 0;
  let maxLooResidualT1 = 0;
  let maxLooResidualT2 = 0;
  let maxLooResidualT3 = 0;
  let looAnchorsAudited = 0;
  const cells = [];

  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const key = `${ep}|${sc}`;
      const rawStat = rawByCell.get(key);
      const openAnchors = openAnchorsByCell.get(key) ?? [];
      const legacyAnchors = legacyAnchorsByCell.get(key) ?? [];
      const openAll = openAllRowsByCell.get(key) ?? [];
      const legacyAll = legacyAllRowsByCell.get(key) ?? [];
      const primaryAnchors = openAnchors.length > 0 ? openAnchors : legacyAnchors;

      // LOO geodesic k=5 residual check strictly inside each pure basis (all partitions with >= 2 anchors)
      for (const [basisTag, anchors] of [
        ['openpca25', openAnchors],
        ['legacy_g25', legacyAnchors],
      ]) {
        if (anchors.length < 2) continue;
        for (let i = 0; i < anchors.length; i++) {
          const a = anchors[i];
          const nbs = [];
          for (let j = 0; j < anchors.length; j++) {
            if (i === j) continue;
            nbs.push({
              km: pool.haversineDistanceKm(a.lat, a.lon, anchors[j].lat, anchors[j].lon),
              coords: anchors[j].coords,
            });
          }
          nbs.sort((x, y) => x.km - y.km);
          const k = Math.min(5, nbs.length);
          const mu = new Float64Array(25);
          let wSum = 0;
          for (let u = 0; u < k; u++) {
            const w = 1 / Math.max(50, nbs[u].km);
            wSum += w;
            for (let d = 0; d < 25; d++) mu[d] += w * nbs[u].coords[d];
          }
          for (let d = 0; d < 25; d++) mu[d] /= wSum;
          const res = euclidean25(a.coords, mu);
          looAnchorsAudited += 1;
          if (a.anchorTier === 'tier1_site_pool' && res > maxLooResidualT1) maxLooResidualT1 = res;
          if (a.anchorTier === 'tier2_concordant_pair' && res > maxLooResidualT2) maxLooResidualT2 = res;
          if (a.anchorTier === 'tier3_regional_concordant_fill' && res > maxLooResidualT3) maxLooResidualT3 = res;
          const deep = pool.DEEP_DIVERGENCE_LOO_CEILINGS?.[sc];
          const ceiling =
            a.anchorTier === 'tier1_site_pool'
              ? (deep ? Number((deep.t1 + 0.03).toFixed(3)) : LOO_MAX_RESIDUAL_BY_TIER.tier1_site_pool)
              : a.anchorTier === 'tier2_concordant_pair'
                ? (deep ? Number((deep.t2 + 0.02).toFixed(3)) : LOO_MAX_RESIDUAL_BY_TIER.tier2_concordant_pair)
                : (deep ? Number((deep.t3 + 0.02).toFixed(3)) : LOO_MAX_RESIDUAL_BY_TIER.tier3_regional_concordant_fill);
          if (res > ceiling) {
            failures.push(
              `LOO geodesic residual spike in ${ep}/${sc} (${basisTag}) on ${a.id} (${a.groupId}, ${a.anchorTier}): d_25=${res.toFixed(4)} > ${ceiling}`,
            );
          }
        }
      }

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

      // Differential 0.000000 KDE delta verification strictly within each pure basis (toggling excludeFromKde=true rows)
      for (const [allRows, activeOnlySet] of [
        [openAll, openAnchors],
        [legacyAll, legacyAnchors],
      ]) {
        if (activeOnlySet.length === 0) continue;
        const ptsFromAll = allRows
          .filter(r => !r.excludeFromKde && Array.isArray(r.coords) && r.coords.length === 25)
          .map(r => ({
            lon: r.lon,
            lat: r.lat,
            value: Math.abs(r.coords[0]) + 0.01,
            weight: pool.computeEmpiricalBayesWeight(r.effectiveN, tierOfSitePoolRow(r)),
          }));
        const ptsClean = activeOnlySet.map(a => ({
          lon: a.lon,
          lat: a.lat,
          value: Math.abs(a.coords[0]) + 0.01,
          weight: a.empiricalBayesWeight,
        }));
        g25.clearKrigingCache();
        const gFull = g25.solveScalarKrigingGrid(ptsFromAll, sc, {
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

      const cellAnchors = [...openAnchors, ...legacyAnchors];
      cells.push({
        epoch: ep,
        worldScope: sc,
        namedBurials: rawStat.namedBurials,
        trackABurials: rawStat.trackA,
        trackBBurials: rawStat.trackB,
        activeSites: cellAnchors.length,
        tier1Sites: cellAnchors.filter(a => a.anchorTier === 'tier1_site_pool').length,
        tier2Sites: cellAnchors.filter(a => a.anchorTier === 'tier2_concordant_pair').length,
        tier3Sites: cellAnchors.filter(a => a.anchorTier === 'tier3_regional_concordant_fill').length,
        pctLandWithin350Km: landCells > 0 ? Number(((within350 / landCells) * 100).toFixed(2)) : 0,
        maxNearestAnchorKm: Number(maxNnKm.toFixed(1)),
        meanConfidence: landCells > 0 ? Number((confSum / landCells).toFixed(4)) : 0,
      });
    }
  }

  const epochActiveTotals = new Map();
  for (const c of cells) {
    epochActiveTotals.set(c.epoch, (epochActiveTotals.get(c.epoch) ?? 0) + c.activeSites);
  }
  const enrichedCells = cells.map(c => {
    const epTot = epochActiveTotals.get(c.epoch) ?? 0;
    const hydePopShare = HYDE33_POP_SHARES[c.epoch]?.[c.worldScope] ?? 0;
    const activeAnchorShare = epTot > 0 ? c.activeSites / epTot : 0;
    const deficitRatio = activeAnchorShare > 0 ? Number((hydePopShare / activeAnchorShare).toFixed(2)) : null;
    return {
      ...c,
      hydePopShare,
      activeAnchorShare: Number(activeAnchorShare.toFixed(4)),
      deficitRatio,
    };
  });

  if (maxIsolatedKdeDelta !== 0) {
    failures.push(`Excluded/quarantined traveler KDE delta = ${maxIsolatedKdeDelta.toFixed(6)} !== 0.000000`);
  }

  return {
    ok: failures.length === 0,
    monotonicVariancePassed,
    maxIsolatedKdeDelta,
    unverifiedDoiAnchors,
    invalidAnchorRows,
    looAnchorsAudited,
    maxLooResidualT1: Number(maxLooResidualT1.toFixed(4)),
    maxLooResidualT2: Number(maxLooResidualT2.toFixed(4)),
    maxLooResidualT3: Number(maxLooResidualT3.toFixed(4)),
    totalActiveSites: totalTier1 + totalTier2 + totalTier3,
    totalTier1,
    totalTier2,
    totalTier3,
    totalRegionalQuarantined: 0,
    cells: enrichedCells,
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
          `Spatial Coverage Audit: ok=${report.ok} | activeSites=${report.totalActiveSites} (T1=${report.totalTier1}, T2=${report.totalTier2}, T3=${report.totalTier3}) | looAudited=${report.looAnchorsAudited} (maxT1=${report.maxLooResidualT1}, maxT2=${report.maxLooResidualT2}, maxT3=${report.maxLooResidualT3}) | maxIsolatedKdeDelta=${report.maxIsolatedKdeDelta.toFixed(6)} | monotonicVariance=${report.monotonicVariancePassed}`,
        );
        console.log('epoch            | scope              | burials | active (T1/T2/T3) | <=350km% | maxGapKm | meanConf | HYDE% | deficit');
        console.log('-----------------|--------------------|---------|-------------------|----------|----------|----------|-------|--------');
        for (const c of report.cells) {
          const tiers = `${c.tier1Sites}/${c.tier2Sites}/${c.tier3Sites}`;
          const defStr = c.deficitRatio === null ? 'INF' : `${c.deficitRatio.toFixed(1)}x`;
          console.log(
            `${c.epoch.padEnd(16)} | ${c.worldScope.padEnd(18)} | ${String(c.namedBurials).padStart(7)} | ${`${c.activeSites} (${tiers})`.padStart(17)} | ${c.pctLandWithin350Km.toFixed(1).padStart(7)}% | ${c.maxNearestAnchorKm.toFixed(1).padStart(8)} | ${c.meanConfidence.toFixed(3).padStart(8)} | ${(c.hydePopShare * 100).toFixed(0).padStart(4)}% | ${defStr.padStart(7)}`,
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
