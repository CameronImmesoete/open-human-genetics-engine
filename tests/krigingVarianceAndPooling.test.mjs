import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import * as openBasisPane from '../dist/openBasisPane.js';
import * as procrustes from '../dist/trackBProcrustes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeVec25(base, spread = 0, rng = null) {
  return Array.from({ length: 25 }, (_, k) => {
    const b = Array.isArray(base) ? base[k] : base * Math.pow(0.85, k);
    const j = rng && spread > 0 ? (rng() - 0.5) * 2 * spread : 0;
    return Number((b + j).toFixed(6));
  });
}

function smoothstep(edge0, edge1, x) {
  if (x <= edge0) return 0;
  if (x >= edge1) return 1;
  const t = (x - edge0) / (edge1 - edge0);
  return t * t * (3 - 2 * t);
}

function solvePrimalOkVariance(anchors, lon, lat, variogram, cosMidLat) {
  const n = anchors.length;
  const m = n + 1;
  const A = Array.from({ length: m }, () => new Float64Array(m));
  const rhs = new Float64Array(m);
  const totalSill = variogram.nugget + variogram.sill;
  const diagCov = totalSill + variogram.nugget * 0.25;
  const covFn = (lon1, lat1, lon2, lat2) => {
    let dLon = lon1 - lon2;
    if (dLon > 180) dLon -= 360;
    else if (dLon < -180) dLon += 360;
    const h = Math.hypot(dLon * cosMidLat, lat1 - lat2);
    if (h <= 1e-9) return totalSill;
    if (h >= variogram.range) return 0;
    const u = h / variogram.range;
    return variogram.sill * (1 - 1.5 * u + 0.5 * u * u * u);
  };
  for (let i = 0; i < n; i++) {
    A[i][i] = diagCov;
    A[i][n] = 1;
    A[n][i] = 1;
    for (let j = i + 1; j < n; j++) {
      const c = covFn(anchors[i].lon, anchors[i].lat, anchors[j].lon, anchors[j].lat);
      A[i][j] = c;
      A[j][i] = c;
    }
    rhs[i] = covFn(lon, lat, anchors[i].lon, anchors[i].lat);
  }
  rhs[n] = 1;
  // Gaussian elimination with partial pivoting
  const b = new Float64Array(rhs);
  for (let col = 0; col < m; col++) {
    let piv = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let r = col + 1; r < m; r++) {
      const v = Math.abs(A[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        piv = r;
      }
    }
    if (piv !== col) {
      const tmp = A[col];
      A[col] = A[piv];
      A[piv] = tmp;
      const tb = b[col];
      b[col] = b[piv];
      b[piv] = tb;
    }
    for (let r = col + 1; r < m; r++) {
      const f = A[r][col] / A[col][col];
      for (let c = col + 1; c < m; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const sol = new Float64Array(m);
  for (let r = m - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < m; c++) s -= A[r][c] * sol[c];
    sol[r] = s / A[r][r];
  }
  let cw = 0;
  for (let i = 0; i < n; i++) cw += rhs[i] * sol[i];
  return Math.max(0, totalSill - cw - sol[n]);
}

function assertDeepFrozenNoNegZero(val, label = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label} must be finite (got ${val})`);
    assert.ok(!Object.is(val, -0), `${label} must not be -0`);
    return;
  }
  if (!val || typeof val !== 'object') return;
  assert.ok(Object.isFrozen(val), `${label} must be frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`);
    return;
  }
  for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`);
}

describe('Calibrated Ordinary Kriging Variance (sigma_K) & Barrier-Aware Confidence Mask', () => {
  it('emits exact Ordinary Kriging variance, normalized uncertainty, geodesic nearestAnchorKm, and monotonic confidenceMask on solveScalarKrigingGrid', () => {
    g25.clearKrigingCache();
    const region = 'europe';
    const bounds = g25.MAP_REGION_BOUNDS[region];
    const cols = 64;
    const rows = 44;
    const invCols = 1 / (cols - 1);
    const invRows = 1 / (rows - 1);

    // Pick a grid-aligned land cell in Central Europe (around Germany/Poland)
    const landMask = g25.getCachedLandMaskForEpoch(region, cols, rows, bounds, 'modern');
    let anchorC = -1;
    let anchorR = -1;
    for (let r = 10; r < rows - 10 && anchorC < 0; r++) {
      const lat = bounds.maxLat - r * invRows * (bounds.maxLat - bounds.minLat);
      if (lat < 49 || lat > 53) continue;
      for (let c = 15; c < cols - 15; c++) {
        const lon = bounds.minLon + c * invCols * (bounds.maxLon - bounds.minLon);
        if (lon >= 9 && lon <= 15 && landMask[r * cols + c]) {
          anchorC = c;
          anchorR = r;
          break;
        }
      }
    }
    assert.ok(anchorC >= 0 && anchorR >= 0, 'Expected land cell in Central Europe');
    const a0Lon = bounds.minLon + anchorC * invCols * (bounds.maxLon - bounds.minLon);
    const a0Lat = bounds.maxLat - anchorR * invRows * (bounds.maxLat - bounds.minLat);

    // 4 tight anchors clustered near (a0Lon, a0Lat) so eastern/southern Europe creates a >900 km gap
    const scalarAnchors = [
      { lon: a0Lon, lat: a0Lat, value: 0.02, weight: 5 },
      { lon: a0Lon + 1.5, lat: a0Lat + 0.8, value: 0.04, weight: 5 },
      { lon: a0Lon - 1.2, lat: a0Lat - 0.9, value: 0.05, weight: 5 },
      { lon: a0Lon + 0.6, lat: a0Lat - 1.3, value: 0.03, weight: 5 },
    ];

    const res = g25.solveScalarKrigingGrid(scalarAnchors, region, {
      gridSize: { cols, rows },
      maxScale: 0.1,
      skipContours: true,
    });

    assert.ok(res.krigingVariance instanceof Float32Array, 'krigingVariance must be Float32Array');
    assert.ok(res.normalizedUncertainty instanceof Float32Array, 'normalizedUncertainty must be Float32Array');
    assert.ok(res.nearestAnchorKm instanceof Float32Array, 'nearestAnchorKm must be Float32Array');
    assert.ok(res.confidenceMask instanceof Float32Array, 'confidenceMask must be Float32Array');
    assert.equal(res.krigingVariance.length, cols * rows);
    assert.equal(res.normalizedUncertainty.length, cols * rows);
    assert.equal(res.nearestAnchorKm.length, cols * rows);
    assert.equal(res.confidenceMask.length, cols * rows);

    // Exact anchor cell has sigma_K === 0, u === 0, nearestAnchorKm === 0, confidenceMask === 1
    const a0Idx = anchorR * cols + anchorC;
    assert.equal(res.krigingVariance[a0Idx], 0, 'sigma_K^2 must be 0 at exact anchor');
    assert.equal(res.normalizedUncertainty[a0Idx], 0, 'normalizedUncertainty must be 0 at exact anchor');
    assert.equal(res.nearestAnchorKm[a0Idx], 0, 'nearestAnchorKm must be 0 at exact anchor');
    assert.equal(res.confidenceMask[a0Idx], 1, 'confidenceMask must be 1 at exact anchor');

    // Ocean cells carry NaN across all 4 fields; land cells are finite and in bounds
    let oceanChecked = 0;
    let landChecked = 0;
    let farLandFound = false;
    let midLandFound = false;
    for (let i = 0; i < cols * rows; i++) {
      if (!res.landMask[i]) {
        oceanChecked++;
        assert.ok(Number.isNaN(res.krigingVariance[i]), 'ocean krigingVariance must be NaN');
        assert.ok(Number.isNaN(res.normalizedUncertainty[i]), 'ocean normalizedUncertainty must be NaN');
        assert.ok(Number.isNaN(res.nearestAnchorKm[i]), 'ocean nearestAnchorKm must be NaN');
        assert.ok(Number.isNaN(res.confidenceMask[i]), 'ocean confidenceMask must be NaN');
      } else {
        landChecked++;
        const v = res.krigingVariance[i];
        const u = res.normalizedUncertainty[i];
        const dKm = res.nearestAnchorKm[i];
        const conf = res.confidenceMask[i];
        assert.ok(Number.isFinite(v) && v >= 0, `land krigingVariance invalid: ${v}`);
        assert.ok(Number.isFinite(u) && u >= 0 && u <= 1, `land normalizedUncertainty OOB: ${u}`);
        assert.ok(Number.isFinite(dKm) && dKm >= 0, `land nearestAnchorKm invalid: ${dKm}`);
        assert.ok(Number.isFinite(conf) && conf >= 0 && conf <= 1, `land confidenceMask OOB: ${conf}`);
        const expectedConf = (1 - smoothstep(0.55, 0.92, u)) * (1 - smoothstep(350, 900, dKm));
        assert.ok(Math.abs(conf - expectedConf) < 1e-5, `confidenceMask mismatch: ${conf} vs ${expectedConf}`);
        if (dKm > 950) {
          farLandFound = true;
          assert.equal(conf, 0, `confidenceMask must be 0 beyond 900 km (got ${conf} at ${dKm} km)`);
        } else if (dKm > 420 && dKm < 820) {
          midLandFound = true;
          assert.ok(conf < 1, `confidenceMask must fade in 350-900 km band (got ${conf} at ${dKm} km)`);
        }
      }
    }
    assert.ok(oceanChecked > 100 && landChecked > 100);
    assert.ok(farLandFound && midLandFound, 'Expected both 350-900 km and >900 km land cells');

    // Exact primal Ordinary Kriging algebraic check at an off-anchor land cell
    const midLatRad = (((bounds.minLat + bounds.maxLat) * 0.5) * Math.PI) / 180;
    const cosMidLat = Math.max(0.35, Math.cos(midLatRad));
    const vals = scalarAnchors.map(a => a.value);
    const meanV = vals.reduce((s, x) => s + x, 0) / vals.length;
    const variance = vals.reduce((s, x) => s + (x - meanV) ** 2, 0) / (vals.length - 1);
    const diag = Math.hypot((bounds.maxLon - bounds.minLon) * cosMidLat, bounds.maxLat - bounds.minLat);
    const variogram = { sill: Math.max(variance, 1e-6), nugget: Math.max(variance, 1e-6) * 0.04, range: Math.max(6, diag * 0.52) };

    let offChecked = 0;
    for (let dc = 3; dc <= 15 && offChecked < 4; dc += 4) {
      const c = anchorC + dc;
      const idx = anchorR * cols + c;
      if (c < cols && res.landMask[idx]) {
        const lon = bounds.minLon + c * invCols * (bounds.maxLon - bounds.minLon);
        const exactVar = solvePrimalOkVariance(scalarAnchors, lon, a0Lat, variogram, cosMidLat);
        assert.ok(
          Math.abs(res.krigingVariance[idx] - exactVar) < 1e-5,
          `Primal OK variance mismatch at col=${c}: got ${res.krigingVariance[idx]}, expected ${exactVar}`,
        );
        offChecked++;
      }
    }
    assert.ok(offChecked >= 2, 'Expected >= 2 off-anchor primal variance checks');

    // Monotonic increase of sigma_K along an eastward ray moving away from the cluster
    const rayVars = [];
    for (let dc = 0; dc <= 24; dc += 4) {
      const c = anchorC + dc;
      const idx = anchorR * cols + c;
      if (c < cols && res.landMask[idx]) {
        rayVars.push({ dc, v: res.krigingVariance[idx], conf: res.confidenceMask[idx] });
      }
    }
    assert.ok(rayVars.length >= 4);
    for (let i = 1; i < rayVars.length; i++) {
      if (rayVars[i].dc >= 4) {
        assert.ok(
          rayVars[i].v >= rayVars[i - 1].v - 1e-6,
          `sigma_K^2 must increase monotonically away from anchor cluster: ${rayVars[i - 1].v} -> ${rayVars[i].v}`,
        );
        assert.ok(
          rayVars[i].conf <= rayVars[i - 1].conf + 1e-6,
          `confidenceMask must decrease monotonically away from anchor cluster: ${rayVars[i - 1].conf} -> ${rayVars[i].conf}`,
        );
      }
    }

    // LRU cache defensive cloning: mutating returned typed arrays must not poison cache
    res.krigingVariance[a0Idx] = 999;
    res.confidenceMask[a0Idx] = -1;
    const cached = g25.solveScalarKrigingGrid(scalarAnchors, region, {
      gridSize: { cols, rows },
      maxScale: 0.1,
      skipContours: true,
    });
    assert.equal(cached.krigingVariance[a0Idx], 0);
    assert.equal(cached.confidenceMask[a0Idx], 1);
  });

  it('enforces biogeographic barrier isolation (Himalayas & Atlantic) and fast variance cost on solveMultiChannelKrigingGrids', () => {
    g25.clearKrigingCache();
    // Place 4 anchors strictly in Northern India (south of Himalayas) and 1 distant anchor in Beijing (north of Himalayas)
    const anchors = [
      { lon: 77.2, lat: 28.6, values: [0.9, 0.1], weight: 5 },
      { lon: 75.8, lat: 26.9, values: [0.85, 0.15], weight: 5 },
      { lon: 80.9, lat: 26.8, values: [0.88, 0.12], weight: 5 },
      { lon: 74.3, lat: 31.5, values: [0.82, 0.18], weight: 5 },
      { lon: 116.4, lat: 39.9, values: [0.05, 0.95], weight: 5 },
    ];
    const cols = 120;
    const rows = 60;
    const t0 = performance.now();
    const res = g25.solveMultiChannelKrigingGrids(anchors, 2, 'world', {
      gridSize: { cols, rows },
      farFieldIdw: true,
    });
    const elapsed = performance.now() - t0;
    assert.ok(elapsed < 250, `Multi-channel world grid took ${elapsed.toFixed(1)} ms`);
    assert.ok(res.krigingVariance instanceof Float32Array);
    assert.ok(res.normalizedUncertainty instanceof Float32Array);
    assert.ok(res.nearestAnchorKm instanceof Float32Array);
    assert.ok(res.confidenceMask instanceof Float32Array);

    const bounds = res.bounds;
    const sampleCell = (lon, lat) => {
      const c = Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1));
      const r = Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1));
      return r * cols + c;
    };

    // Delhi (~77.2E, 28.6N, south of Himalayas): close to Indian anchors -> high confidence
    const delhiIdx = sampleCell(77.2, 28.6);
    assert.equal(res.landMask[delhiIdx], 1);
    assert.ok(res.nearestAnchorKm[delhiIdx] < 200, `Delhi nearestAnchorKm=${res.nearestAnchorKm[delhiIdx]}`);
    assert.ok(res.confidenceMask[delhiIdx] > 0.7, `Delhi confidenceMask=${res.confidenceMask[delhiIdx]}`);

    // Western Tibet (~82E, 33N, north of Himalayas): ~500 km across barrier from India, ~3,000 km from Beijing
    // Must respect Himalayan barrier so nearest same-barrier anchor is Beijing (> 2,000 km) and confidenceMask === 0!
    const tibetIdx = sampleCell(82.0, 33.0);
    assert.equal(res.landMask[tibetIdx], 1);
    assert.ok(
      res.nearestAnchorKm[tibetIdx] > 2000,
      `Tibet must ignore cross-Himalayan Indian anchors (got ${res.nearestAnchorKm[tibetIdx]} km)`,
    );
    assert.equal(res.confidenceMask[tibetIdx], 0, 'Tibet confidenceMask must fade to 0');

    // Americas (~-100W, 40N): ZERO same-barrier anchors across Atlantic -> nearestAnchorKm > 900 & confidenceMask === 0!
    const usIdx = sampleCell(-100.0, 40.0);
    assert.equal(res.landMask[usIdx], 1);
    assert.ok(res.nearestAnchorKm[usIdx] > 900, `Americas must not inherit Old World anchors across Atlantic`);
    assert.equal(res.confidenceMask[usIdx], 0, 'Americas confidenceMask must be 0 with no Americas anchors');

    // Also verify computeKrigingHeatmap propagates KrigingGridResult uncertainty fields
    const hm = g25.computeKrigingHeatmap(
      g25.MODERN_POPULATIONS[0].coords,
      'europe',
      0.1,
      g25.MODERN_POPULATIONS,
      { cols: 48, rows: 32 },
    );
    assert.ok(hm.krigingVariance instanceof Float32Array && hm.krigingVariance.length === 48 * 32);
    assert.ok(hm.normalizedUncertainty instanceof Float32Array && hm.normalizedUncertainty.length === 48 * 32);
    assert.ok(hm.nearestAnchorKm instanceof Float32Array && hm.nearestAnchorKm.length === 48 * 32);
    assert.ok(hm.confidenceMask instanceof Float32Array && hm.confidenceMask.length === 48 * 32);
  });

  it('excludes minority diaspora enclaves (Erfurt Ashkenazi & Tarrega) from ancient computeEpochKrigingHeatmap by default while preserving ANCIENT_COHORTS and opt-in includeDiasporaEnclaves', () => {
    g25.clearKrigingCache();
    // ANCIENT_COHORTS must still retain med_jew_de_erfurt and med_jew_es_tarrega for Calculator/PCA/Closest
    const erfurtCohort = g25.ANCIENT_COHORTS.find(c => c.id === 'med_jew_de_erfurt');
    const tarregaCohort = g25.ANCIENT_COHORTS.find(c => c.id === 'med_jew_es_tarrega');
    assert.ok(erfurtCohort, 'med_jew_de_erfurt must remain in ANCIENT_COHORTS for Calculator/PCA/Closest');
    assert.ok(tarregaCohort, 'med_jew_es_tarrega must remain in ANCIENT_COHORTS for Calculator/PCA/Closest');

    const targetPop =
      g25.MODERN_POPULATIONS.find(p => p.id === 'mod_german' || p.id === 'mod_dutch') ??
      g25.MODERN_POPULATIONS.find(p => /german|dutch/i.test(p.display));
    assert.ok(targetPop, 'Expected German or Dutch modern target population');

    const gridSize = { cols: 72, rows: 52 };
    const defaultGrid = g25.computeEpochKrigingHeatmap(targetPop.coords, 'medieval', 'europe', 0.14, { gridSize });
    const defaultIds = new Set(defaultGrid.anchors.map(a => a.id));
    assert.equal(defaultIds.has('med_jew_de_erfurt'), false, 'med_jew_de_erfurt must NEVER enter default Medieval Kriging anchors');
    assert.equal(defaultIds.has('med_jew_es_tarrega'), false, 'med_jew_es_tarrega must NEVER enter default Medieval Kriging anchors');
    for (const a of defaultGrid.anchors) {
      assert.equal(
        /erfurt|ashkenazi|tarrega/i.test(a.display),
        false,
        `Unexpected diaspora enclave in default Medieval Kriging anchors: ${a.id} (${a.display})`,
      );
    }

    // Opt-in includeDiasporaEnclaves: true restores med_jew_de_erfurt and med_jew_es_tarrega and increases distance at Erfurt (50.98, 11.03)
    const optInGrid = g25.computeEpochKrigingHeatmap(targetPop.coords, 'medieval', 'europe', 0.14, {
      gridSize,
      includeDiasporaEnclaves: true,
    });
    const optInIds = new Set(optInGrid.anchors.map(a => a.id));
    assert.equal(optInIds.has('med_jew_de_erfurt'), true, 'includeDiasporaEnclaves: true must opt med_jew_de_erfurt back in');
    assert.equal(optInIds.has('med_jew_es_tarrega'), true, 'includeDiasporaEnclaves: true must opt med_jew_es_tarrega back in');

    // Measure interpolated distance at Central Germany / Erfurt (50.98 N, 11.03 E)
    const sampleCell = grid => {
      const col = Math.max(0, Math.min(grid.cols - 1, Math.round(((11.03 - grid.bounds.minLon) / (grid.bounds.maxLon - grid.bounds.minLon)) * (grid.cols - 1))));
      const row = Math.max(0, Math.min(grid.rows - 1, Math.round(((grid.bounds.maxLat - 50.98) / (grid.bounds.maxLat - grid.bounds.minLat)) * (grid.rows - 1))));
      return grid.values[row * grid.cols + col];
    };
    const cleanCentralGermanyDist = sampleCell(defaultGrid);
    const distortedCentralGermanyDist = sampleCell(optInGrid);
    assert.ok(Number.isFinite(cleanCentralGermanyDist) && cleanCentralGermanyDist < 0.06, `Clean Central Germany distance should be tight for German/Dutch target, got ${cleanCentralGermanyDist}`);
    assert.ok(
      distortedCentralGermanyDist > cleanCentralGermanyDist + 0.015,
      `Excluding Erfurt enclave must remove Central Germany hotspot distortion (${cleanCentralGermanyDist} vs ${distortedCentralGermanyDist})`,
    );

    // Triggering the filtered.length < 6 fallback via excludedGroups must still exclude med_jew_de_erfurt and med_jew_es_tarrega
    const allMedievalParents = [...new Set(g25.ANCIENT_COHORTS.map(c => c.parentGroup))];
    const fallbackGrid = g25.computeEpochKrigingHeatmap(targetPop.coords, 'medieval', 'europe', 0.14, {
      gridSize,
      excludedGroups: allMedievalParents,
    });
    const fallbackIds = new Set(fallbackGrid.anchors.map(a => a.id));
    assert.equal(fallbackIds.has('med_jew_de_erfurt'), false, 'Kriging <6 fallback must NEVER re-admit med_jew_de_erfurt');
    assert.equal(fallbackIds.has('med_jew_es_tarrega'), false, 'Kriging <6 fallback must NEVER re-admit med_jew_es_tarrega');
  });
});

describe('Deterministic Clean Site-Stratum Pool Compiler (src/siteStratumPool.ts)', () => {
  it('enforces G25-free closure, Tier-1 eligibility, hard rejects, and direct-edge kin pruning vs hub-chain refusal', async () => {
    const poolPath = path.join(DIST_DIR, 'siteStratumPool.js');
    assert.ok(existsSync(poolPath), 'dist/siteStratumPool.js must exist');
    const poolSrc = readFileSync(poolPath, 'utf8');
    for (const forbidden of ['datasets.js', 'solver.js', 'kriging.js', 'citations.js', 'extendedCorpus.js']) {
      assert.equal(poolSrc.includes(forbidden), false, `siteStratumPool.js must stay G25-free (found ${forbidden})`);
    }

    const pool = await import('../dist/siteStratumPool.js');
    const baseVec = makeVec25(0.05);

    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'medieval',
      worldScope: 'europe',
      country: 'Germany',
      site: 'TestSite',
      groupId: 'Germany_Medieval',
      lat: 51.0,
      lon: 10.0,
      dateMeanCe: 1050,
      cal14cMinCe: 980,
      cal14cMaxCe: 1120,
      coords: baseVec,
      snpCount: 250_000,
      contaminationPct: 1.0,
      cultureTag: 'medieval_german',
      ...overrides,
    });

    // Tier-1 eligibility & hard rejects
    const eligRes = pool.compileSiteStratumPools([
      mk('ok_1', { snpCount: 600_000 }),
      mk('ok_2', { snpCount: 500_000 }),
      mk('ok_3', { snpCount: 400_000 }),
      mk('low_cov_t2', { snpCount: 38_000 }), // Tier-2 clickable pin only
      mk('too_low_rej', { snpCount: 15_000 }), // hard reject
      mk('contam_mid', { contaminationPct: 3.5 }), // clickable pin only
      mk('contam_rej', { contaminationPct: 5.2 }), // hard reject
      mk('wga_pin', { groupId: 'Germany_Medieval.WGA' }), // excludeFromKde
      mk('outlier_pin', { groupId: 'Germany_Medieval_o1' }), // excludeFromKde
      mk('wide_c14', { cal14cMinCe: 700, cal14cMaxCe: 1350 }), // span 650 > 500
      mk('enclave_pin', { isMinorityDiasporaEnclave: true }), // excludeFromKde
      mk('mass_grave_pin', { contextTags: ['mass_grave'] }), // excludeFromKde
      mk('null_snp_no_legacy', { snpCount: null }), // fail-closed excludeFromKde
      mk('archaic_rej', { groupId: 'Vindija_Neanderthal' }), // hard reject
    ]);
    assertDeepFrozenNoNegZero(eligRes, 'eligRes');
    assert.equal(eligRes.siteAnchors.length, 1);
    assert.equal(eligRes.siteAnchors[0].anchorTier, 'tier1_site_pool');
    assert.equal(eligRes.siteAnchors[0].excludeFromKde, false);
    assert.equal(eligRes.siteAnchors[0].effectiveN, 3);
    assert.ok(Math.abs(eligRes.siteAnchors[0].empiricalBayesWeight - 3 / 6) < 1e-12);
    const byId = new Map(eligRes.burials.map(b => [b.id, b]));
    assert.equal(byId.get('ok_1')?.tier, 'tier1_site_pool');
    assert.equal(byId.get('outlier_pin')?.tier, 'quarantined_traveler');
    assert.equal(byId.get('enclave_pin')?.tier, 'quarantined_traveler');
    assert.equal(byId.get('mass_grave_pin')?.tier, 'quarantined_traveler');
    assert.equal(byId.get('too_low_rej')?.rejected, true);
    assert.equal(byId.get('contam_rej')?.rejected, true);
    assert.equal(byId.get('archaic_rej')?.rejected, true);
    assert.equal(byId.get('low_cov_t2')?.lowCoverageFlag, true);
    assert.equal(byId.get('low_cov_t2')?.excludeFromKde, true);
    for (const k of ['contam_mid', 'wga_pin', 'outlier_pin', 'wide_c14', 'enclave_pin', 'mass_grave_pin', 'null_snp_no_legacy']) {
      assert.equal(byId.get(k)?.excludeFromKde, true, `${k} must carry excludeFromKde=true`);
    }

    // Direct-edge chain A(800k) - B(500k) - C(700k) + D(400k) unrelated
    // Greedy max-SNP on direct edges keeps A, C, D (effectiveN=3) and prunes ONLY B (never transitive DSU!)
    const kinRes = pool.compileSiteStratumPools([
      mk('kin_A', { snpCount: 800_000, kinshipEdges: [{ targetId: 'kin_B', degree: 1 }] }),
      mk('kin_B', { snpCount: 500_000, kinshipEdges: [{ targetId: 'kin_A', degree: 1 }, { targetId: 'kin_C', degree: 2 }] }),
      mk('kin_C', { snpCount: 700_000, kinshipEdges: [{ targetId: 'kin_B', degree: 2 }] }),
      mk('kin_D', { snpCount: 400_000 }),
    ]);
    assert.equal(kinRes.siteAnchors.length, 1);
    assert.equal(kinRes.siteAnchors[0].effectiveN, 3);
    assert.deepEqual([...kinRes.siteAnchors[0].memberIds].sort(), ['kin_A', 'kin_C', 'kin_D']);
    const kinMap = new Map(kinRes.burials.map(b => [b.id, b]));
    assert.equal(kinMap.get('kin_B')?.kinPrunedFromAnchor, true);
    assert.equal(kinMap.get('kin_C')?.kinPrunedFromAnchor, false);

    // Hub-chain refusal: component size > 50 throws RangeError fail-closed
    const giantChain = Array.from({ length: 52 }, (_, i) =>
      mk(`hub_${i}`, {
        kinshipEdges: i > 0 ? [{ targetId: `hub_${i - 1}`, degree: 2 }] : [],
      }),
    );
    assert.throws(() => pool.compileSiteStratumPools(giantChain), RangeError);

    // Cross-country hub-chain refusal: > 2 countries in one kin component throws RangeError fail-closed
    const multiCountryKin = [
      mk('mc_0', { country: 'Germany', kinshipEdges: [{ targetId: 'mc_1', degree: 1 }] }),
      mk('mc_1', { country: 'Poland', kinshipEdges: [{ targetId: 'mc_2', degree: 1 }] }),
      mk('mc_2', { country: 'Spain', kinshipEdges: [] }),
    ];
    assert.throws(() => pool.compileSiteStratumPools(multiCountryKin), RangeError);
  });

  it('splits mixed cemeteries (culture tag + d_25=0.075), applies iterative >2.5 MAD trim with 0.004 floor, enforces n<3 0.000000 KDE delta, and catches regional Mahalanobis and cross-scope jumps', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const rng = mulberry32(8914);
    const localVec = makeVec25(0.06);
    const migrantVec = localVec.map((v, k) => (k === 0 ? v + 0.14 : v)); // d_25 = 0.14 > 0.075

    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'migration',
      worldScope: 'europe',
      country: 'Hungary',
      site: 'Szolad',
      groupId: 'Hungary_Szolad',
      lat: 46.78,
      lon: 17.84,
      dateMeanCe: 550,
      cal14cMinCe: 500,
      cal14cMaxCe: 600,
      coords: localVec,
      snpCount: 300_000,
      contaminationPct: 0.8,
      cultureTag: 'lombard',
      ...overrides,
    });

    // 1. Mixed-cemetery split: 3 Lombards + 3 Avars (different culture tag) + 3 co-buried migrants (same tag, d_25=0.14 > 0.075) + 1 lone migrant
    const splitRes = pool.compileSiteStratumPools([
      mk('lomb_1', { coords: makeVec25(localVec, 0.0005, rng) }),
      mk('lomb_2', { coords: makeVec25(localVec, 0.0005, rng) }),
      mk('lomb_3', { coords: makeVec25(localVec, 0.0005, rng) }),
      mk('avar_1', { cultureTag: 'avar', coords: makeVec25(localVec, 0.0005, rng) }),
      mk('avar_2', { cultureTag: 'avar', coords: makeVec25(localVec, 0.0005, rng) }),
      mk('avar_3', { cultureTag: 'avar', coords: makeVec25(localVec, 0.0005, rng) }),
      mk('mig_1', { coords: makeVec25(migrantVec, 0.0005, rng) }),
      mk('mig_2', { coords: makeVec25(migrantVec, 0.0005, rng) }),
      mk('mig_3', { coords: makeVec25(migrantVec, 0.0005, rng) }),
      mk('lone_migrant', { coords: localVec.map((v, k) => (k === 1 ? v + 0.16 : v)) }),
    ]);
    const activeSplit = splitRes.siteAnchors.filter(a => !a.excludeFromKde);
    assert.equal(activeSplit.length, 3, `Expected 3 separated active strata, got ${activeSplit.length}`);
    // Verify Lombard and migrant strata were NEVER averaged together
    for (const a of activeSplit) {
      assert.ok(a.coords[0] < 0.10 || a.coords[0] > 0.17, `Blended centroid detected: pc1=${a.coords[0]}`);
    }
    const loneRec = splitRes.burials.find(b => b.id === 'lone_migrant');
    assert.equal(loneRec?.excludeFromKde, true);

    // 2. Iterative > 2.5 MAD local trim with 0.004 floor:
    // Tight trio + 4th normal local at d = 0.008 (protected by 0.004 floor since 2.5 * 0.004 = 0.010 > 0.008)
    // + 5th straggler at d = 0.045 (<= 0.075 UPGMA cut, > med + 2.5 * 0.004 -> trimmed!)
    const trimRes = pool.compileSiteStratumPools([
      mk('t_1', { coords: localVec }),
      mk('t_2', { coords: localVec }),
      mk('t_3', { coords: localVec }),
      mk('t_4_normal', { coords: localVec.map((v, k) => (k === 0 ? v + 0.008 : v)) }),
      mk('t_5_straggler', { coords: localVec.map((v, k) => (k === 0 ? v + 0.045 : v)) }),
    ]);
    assert.equal(trimRes.siteAnchors.length, 1);
    assert.equal(trimRes.siteAnchors[0].effectiveN, 4, '4th normal local must survive via 0.004 MAD floor');
    assert.equal(trimRes.siteAnchors[0].trimmedOutlierCount, 1, 'straggler must be trimmed');
    assert.equal(trimRes.burials.find(b => b.id === 't_5_straggler')?.excludeFromKde, true);
    assert.equal(trimRes.burials.find(b => b.id === 't_4_normal')?.excludeFromKde, false);

    // 3. Hard effectiveN < 3 quarantine + non-tautological recompile & cache-cleared 0.000000 Kriging KDE delta
    const cleanN3Inputs = [
      // Site A (n = 3 -> active)
      mk('sa_1', { site: 'SiteA', lat: 50.0, lon: 10.0 }),
      mk('sa_2', { site: 'SiteA', lat: 50.01, lon: 10.01 }),
      mk('sa_3', { site: 'SiteA', lat: 49.99, lon: 9.99 }),
      // Site B (n = 3 -> active)
      mk('sb_1', { site: 'SiteB', lat: 48.0, lon: 15.0 }),
      mk('sb_2', { site: 'SiteB', lat: 48.01, lon: 15.01 }),
      mk('sb_3', { site: 'SiteB', lat: 47.99, lon: 14.99 }),
      // Site C (n = 3 -> active)
      mk('sc_1', { site: 'SiteC', lat: 52.0, lon: 14.0 }),
      mk('sc_2', { site: 'SiteC', lat: 52.01, lon: 14.01 }),
      mk('sc_3', { site: 'SiteC', lat: 51.99, lon: 13.99 }),
      // Site D (n = 3 -> active)
      mk('sd_1', { site: 'SiteD', lat: 46.5, lon: 8.0 }),
      mk('sd_2', { site: 'SiteD', lat: 46.51, lon: 8.01 }),
      mk('sd_3', { site: 'SiteD', lat: 46.49, lon: 7.99 }),
    ];
    const isolatedInjected = [
      // Site E (n = 2 -> quarantined, excludeFromKde = true)
      mk('se_1', { site: 'SiteE', lat: 54.0, lon: 20.0, coords: migrantVec }),
      mk('se_2', { site: 'SiteE', lat: 54.01, lon: 20.01, coords: migrantVec }),
      // Isolated n = 1 burial, outlier, and enclave
      mk('se_n1', { site: 'SiteF', lat: 55.0, lon: 18.0, coords: migrantVec }),
      mk('se_out', { site: 'SiteG', groupId: 'Germany_Test_o1', lat: 53.0, lon: 12.0, coords: migrantVec }),
      mk('se_enc', { site: 'SiteH', isMinorityDiasporaEnclave: true, lat: 49.0, lon: 11.0, coords: migrantVec }),
    ];
    const cleanOnlyCompiled = pool.compileSiteStratumPools(cleanN3Inputs);
    const withIsolatedCompiled = pool.compileSiteStratumPools([...cleanN3Inputs, ...isolatedInjected]);
    assert.equal(withIsolatedCompiled.siteAnchors.filter(a => !a.excludeFromKde).length, 4);
    assert.equal(withIsolatedCompiled.burials.find(b => b.id === 'se_1')?.excludeFromKde, true);
    const cleanPts = cleanOnlyCompiled.siteAnchors
      .filter(a => !a.excludeFromKde)
      .map(a => ({ lon: a.lon, lat: a.lat, value: a.coords[0], weight: a.empiricalBayesWeight }));
    const withIsoPts = withIsolatedCompiled.siteAnchors
      .filter(a => !a.excludeFromKde)
      .map(a => ({ lon: a.lon, lat: a.lat, value: a.coords[0], weight: a.empiricalBayesWeight }));
    g25.clearKrigingCache();
    const g1 = g25.solveScalarKrigingGrid(cleanPts, 'europe', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    g25.clearKrigingCache();
    const g2 = g25.solveScalarKrigingGrid(withIsoPts, 'europe', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    let maxDelta = 0;
    for (let i = 0; i < g1.values.length; i++) {
      if (g1.landMask[i]) {
        const d = Math.abs(g1.values[i] - g2.values[i]);
        if (d > maxDelta) maxDelta = d;
      }
    }
    assert.equal(maxDelta, 0, `Expected exact 0.000000 KDE delta, got ${maxDelta}`);

    // Regression checks for _LC scoping, minEffectiveN < 3 refusal, pruneDirectKinship guards,
    // 9.995 km lat boundary clustering, 1e160 zero-variance no-NaN, and world n<4 chord metric alignment
    const lcRes = pool.compileSiteStratumPools([
      mk('lc_ign', { groupId: 'Ignore_Anatolia_LC' }),
      mk('lc_cont', { groupId: 'Anatolia_LC_cont' }),
      mk('lc_low', { groupId: 'Anatolia_LC_lc' }),
      mk('lc_ok1', { groupId: 'Anatolia_LC', lat: 50.0, lon: 10.0 }),
      mk('lc_ok2', { groupId: 'Anatolia_LC', lat: 50.08988, lon: 10.0 }), // ~9.994 km Haversine (< 10 km)
      mk('lc_ok3', { groupId: 'Anatolia_LC', lat: 50.04, lon: 10.0 }),
    ]);
    const lcMap = new Map(lcRes.burials.map(b => [b.id, b]));
    assert.equal(lcMap.get('lc_ign')?.rejected, true, 'Ignore_Anatolia_LC must be rejected');
    assert.equal(lcMap.get('lc_cont')?.rejected, true, 'Anatolia_LC_cont must be rejected');
    assert.equal(lcMap.get('lc_low')?.rejected, true, 'Anatolia_LC_lc must be rejected');
    assert.equal(lcRes.siteAnchors.length, 1, 'Valid uppercase _LC burials within 9.994 km must cluster together');
    assert.equal(lcRes.siteAnchors[0].effectiveN, 3);
    assert.throws(() => pool.compileSiteStratumPools(cleanN3Inputs, { minEffectiveN: 2 }), RangeError);
    assert.throws(() => pool.pruneDirectKinship(null), RangeError);
    assert.throws(() => pool.pruneDirectKinship([mk('dup'), mk('dup')]), RangeError);

    // 1e160 and 1e20 scales: krigingVariance must remain finite Float32 (never 0 * Infinity = NaN or > 3.4e38 Infinity)
    for (const scale of [1e20, 1e160]) {
      g25.clearKrigingCache();
      const hugeRes = g25.solveScalarKrigingGrid(
        [
          { lon: 10.0, lat: 50.0, value: 1 * scale, weight: 5 },
          { lon: 14.0, lat: 50.0, value: 2 * scale, weight: 5 },
          { lon: 10.0, lat: 47.0, value: 3 * scale, weight: 5 },
          { lon: 14.0, lat: 47.0, value: 4 * scale, weight: 5 },
        ],
        'europe',
        { gridSize: { cols: 24, rows: 16 }, skipContours: true },
      );
      for (let i = 0; i < hugeRes.landMask.length; i++) {
        if (hugeRes.landMask[i]) {
          assert.ok(Number.isFinite(hugeRes.krigingVariance[i]), `hugeRes (scale=${scale}) krigingVariance NaN/Inf at ${i}`);
        }
      }
    }

    // World n < 4 farFieldIdw uses consistent 3D chord metric with finite non-negative variance
    g25.clearKrigingCache();
    const n3World = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 10.0, lat: 50.0, values: [0.8, 0.2], weight: 5 },
        { lon: 20.0, lat: 52.0, values: [0.4, 0.6], weight: 5 },
        { lon: 15.0, lat: 46.0, values: [0.2, 0.8], weight: 5 },
      ],
      2,
      'world',
      { gridSize: { cols: 60, rows: 30 }, farFieldIdw: true },
    );
    for (let i = 0; i < n3World.landMask.length; i++) {
      if (n3World.landMask[i]) {
        assert.ok(Number.isFinite(n3World.krigingVariance[i]) && n3World.krigingVariance[i] >= 0);
        assert.ok(Number.isFinite(n3World.confidenceMask[i]) && n3World.confidenceMask[i] >= 0 && n3World.confidenceMask[i] <= 1);
      }
    }

    // Dot-suffixed AADR outlier tags (_o.SG, _o1.SG, _oAfrican.AG) must be quarantined even when isOutlier is omitted
    const dotOutRes = pool.compileSiteStratumPools([
      mk('do_1', { groupId: 'Italy_Imperial_o.SG' }),
      mk('do_2', { groupId: 'Italy_Imperial_o1.SG' }),
      mk('do_3', { groupId: 'Italy_Imperial_oAfrican.AG' }),
      mk('do_ok1', { groupId: 'Italy_Imperial_Old' }),
      mk('do_ok2', { groupId: 'Italy_Imperial_Old' }),
      mk('do_ok3', { groupId: 'Italy_Imperial_Old' }),
    ]);
    assert.equal(dotOutRes.siteAnchors.length, 1);
    assert.equal(dotOutRes.siteAnchors[0].effectiveN, 3);
    for (const id of ['do_1', 'do_2', 'do_3']) {
      const rec = dotOutRes.burials.find(b => b.id === id);
      assert.equal(rec?.isOutlier, true, `${id} must be flagged isOutlier`);
      assert.equal(rec?.excludeFromKde, true, `${id} must be excluded from KDE`);
    }

    // One-sided Atlantic barrier on solveScalarKrigingGrid: Iceland-only anchors must NOT bleed into East Greenland
    g25.clearKrigingCache();
    const icelandOnly = g25.solveScalarKrigingGrid(
      [
        { lon: -21.9, lat: 64.1, value: 0.02, weight: 5 },
        { lon: -18.1, lat: 65.7, value: 0.03, weight: 5 },
        { lon: -14.4, lat: 65.3, value: 0.04, weight: 5 },
        { lon: -20.2, lat: 63.4, value: 0.05, weight: 5 },
      ],
      'world',
      { gridSize: { cols: 120, rows: 60 }, skipContours: true, atlanticBarrier: true },
    );
    const wbIc = icelandOnly.bounds;
    const grC = Math.round(((-38.0 - wbIc.minLon) / (wbIc.maxLon - wbIc.minLon)) * 119);
    const grR = Math.round(((wbIc.maxLat - 66.0) / (wbIc.maxLat - wbIc.minLat)) * 59);
    const grIdx = grR * 120 + grC;
    if (icelandOnly.landMask[grIdx]) {
      assert.ok(icelandOnly.nearestAnchorKm[grIdx] > 900, `East Greenland leaked Iceland anchor: ${icelandOnly.nearestAnchorKm[grIdx]} km`);
      assert.equal(icelandOnly.confidenceMask[grIdx], 0, 'East Greenland confidenceMask must be 0 with Iceland-only anchors');
    }

    // 4. Regional Mahalanobis (N >= 15) + Cross-Scope Margin (< -0.025 to non-adjacent scope)
    const euCenter = Array.from({ length: 25 }, (_, k) => (k === 0 ? 0.12 : k === 1 ? 0.13 : 0.01));
    const saCenter = Array.from({ length: 25 }, (_, k) => (k === 0 ? 0.04 : k === 1 ? -0.08 : -0.02));
    const regionalInputs = [];
    // 16 European medieval sites (3 burials each -> 16 anchors) + 1 severe multivariate outlier in Europe
    for (let s = 0; s < 16; s++) {
      const siteVec = makeVec25(euCenter, 0.004, rng);
      for (let j = 0; j < 3; j++) {
        regionalInputs.push(mk(`eu_s${s}_b${j}`, {
          epoch: 'medieval',
          worldScope: 'europe',
          country: 'Germany',
          site: `EuSite_${s}`,
          lat: 48 + (s % 4) * 1.5,
          lon: 6 + Math.floor(s / 4) * 2.5,
          dateMeanCe: 1100,
          cal14cMinCe: 1050,
          cal14cMaxCe: 1150,
          coords: makeVec25(siteVec, 0.0004, rng),
        }));
      }
    }
    // Severe Mahalanobis outlier in Europe
    const euOutVec = euCenter.map((v, k) => (k < 5 ? v + 0.08 : v));
    for (let j = 0; j < 3; j++) {
      regionalInputs.push(mk(`eu_maha_out_${j}`, {
        epoch: 'medieval',
        worldScope: 'europe',
        country: 'Germany',
        site: 'EuMahaOut',
        lat: 53.5,
        lon: 11.0,
        dateMeanCe: 1100,
        cal14cMinCe: 1050,
        cal14cMaxCe: 1150,
        coords: makeVec25(euOutVec, 0.0002, rng),
      }));
    }
    // Geographically cohesive minority island sub-region (3 nearby sites ~45 km apart sharing shifted ancestry)
    // must be preserved by spatial-neighbor corroboration even with high continental Mahalanobis D_M^2
    const islandVec = euCenter.map((v, k) => (k < 4 ? v - 0.05 : v));
    for (let s = 0; s < 3; s++) {
      const sv = makeVec25(islandVec, 0.002, rng);
      for (let j = 0; j < 3; j++) {
        regionalInputs.push(mk(`eu_island_${s}_b${j}`, {
          epoch: 'medieval',
          worldScope: 'europe',
          country: 'Greece',
          site: `CreteSite_${s}`,
          lat: 35.2 + s * 0.25,
          lon: 24.5 + s * 0.4,
          dateMeanCe: 1100,
          cal14cMinCe: 1050,
          cal14cMaxCe: 1150,
          coords: makeVec25(sv, 0.0003, rng),
        }));
      }
    }
    // 4 South Asian medieval sites + 1 Roopkund_B-class cross-scope jump (NO _o suffix, Europe coords in South Asia!)
    for (let s = 0; s < 4; s++) {
      const siteVec = makeVec25(saCenter, 0.003, rng);
      for (let j = 0; j < 3; j++) {
        regionalInputs.push(mk(`sa_s${s}_b${j}`, {
          epoch: 'medieval',
          worldScope: 'south_asia',
          country: 'India',
          site: `SaSite_${s}`,
          lat: 24 + s * 1.5,
          lon: 77 + s * 1.2,
          dateMeanCe: 1100,
          cal14cMinCe: 1050,
          cal14cMaxCe: 1150,
          coords: makeVec25(siteVec, 0.0004, rng),
        }));
      }
    }
    for (let j = 0; j < 3; j++) {
      regionalInputs.push(mk(`sa_jump_${j}`, {
        epoch: 'medieval',
        worldScope: 'south_asia',
        country: 'India',
        site: 'HighLakeMystery',
        groupId: 'India_Medieval_Lake',
        lat: 30.26,
        lon: 79.73,
        dateMeanCe: 1100,
        cal14cMinCe: 1050,
        cal14cMaxCe: 1150,
        coords: makeVec25(euCenter, 0.0004, rng),
      }));
    }
    const regionalRes = pool.compileSiteStratumPools(regionalInputs);
    const euMahaAnchor = regionalRes.siteAnchors.find(a => a.site === 'EuMahaOut');
    assert.ok(euMahaAnchor, 'EuMahaOut anchor must be recorded');
    assert.equal(euMahaAnchor.isOutlier, true, 'Regional Mahalanobis outlier must be quarantined');
    assert.equal(euMahaAnchor.excludeFromKde, true);
    assert.equal(euMahaAnchor.empiricalBayesWeight, 0);

    for (let s = 0; s < 3; s++) {
      const creteAnchor = regionalRes.siteAnchors.find(a => a.site === `CreteSite_${s}`);
      assert.ok(creteAnchor, `CreteSite_${s} must be recorded`);
      assert.equal(creteAnchor.isOutlier, false, `Cohesive minority sub-region CreteSite_${s} must NOT be falsely quarantined`);
      assert.equal(creteAnchor.excludeFromKde, false);
    }

    const saJumpAnchor = regionalRes.siteAnchors.find(a => a.site === 'HighLakeMystery');
    assert.ok(saJumpAnchor, 'Cross-scope jump anchor must be recorded');
    assert.equal(saJumpAnchor.isOutlier, true, 'Regional cross-scope jump must be quarantined even without _o suffix');
    assert.equal(saJumpAnchor.excludeFromKde, true);
    assert.equal(saJumpAnchor.empiricalBayesWeight, 0);
  });

  it('enforces Zero-Anomaly 3-Tier Q-01..Q-18 hierarchy (Tier 1, Tier 2 concordant pair, Tier 3 >60km EB-shrunk fill, and Q-18 traveler quarantine)', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const rng = mulberry32(4002026);
    const baseVec = makeVec25(0.08);
    const nearVec = baseVec.map((v, k) => (k === 0 ? v + 0.015 : v));
    const farTravelerVec = baseVec.map((v, k) => (k === 0 ? v + 0.14 : k === 1 ? v - 0.10 : v));

    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'medieval',
      worldScope: 'europe',
      country: 'France',
      site: 'BaseSite',
      groupId: 'France_Medieval',
      lat: 47.0,
      lon: 2.0,
      dateMeanCe: 1150,
      cal14cMinCe: 1050,
      cal14cMaxCe: 1250,
      coords: baseVec,
      snpCount: 300_000,
      contaminationPct: 1.0,
      cultureTag: 'medieval_west',
      ...overrides,
    });

    const inputs = [];
    const t1Coords = [
      [48.8, 2.3],
      [45.8, 4.8],
      [44.8, -0.6],
      [47.2, -1.6],
      [49.4, 1.1],
    ];
    for (let s = 0; s < t1Coords.length; s++) {
      const sv = makeVec25(baseVec, 0.004, rng);
      for (let j = 0; j < 3; j++) {
        inputs.push(mk(`t1_s${s}_b${j}`, {
          site: `T1Site_${s}`,
          lat: t1Coords[s][0],
          lon: t1Coords[s][1],
          coords: makeVec25(sv, 0.0005, rng),
        }));
      }
    }

    inputs.push(mk('t2_ok_1', { site: 'T2GoodPair', lat: 46.2, lon: 1.2, snpCount: 150_000, contaminationPct: 1.8, coords: nearVec }));
    inputs.push(mk('t2_ok_2', { site: 'T2GoodPair', lat: 46.21, lon: 1.21, snpCount: 120_000, contaminationPct: 2.0, coords: nearVec.map((v, k) => (k === 1 ? v + 0.006 : v)) }));

    inputs.push(mk('t2_mig_1', { site: 'T2MigrantPair', lat: 46.9, lon: 3.1, snpCount: 250_000, coords: farTravelerVec }));
    inputs.push(mk('t2_mig_2', { site: 'T2MigrantPair', lat: 46.91, lon: 3.11, snpCount: 250_000, coords: farTravelerVec.map((v, k) => (k === 2 ? v + 0.004 : v)) }));

    inputs.push(mk('t2_low_1', { site: 'T2LowSnp', lat: 46.5, lon: 6.0, snpCount: 75_000, coords: nearVec }));
    inputs.push(mk('t2_low_2', { site: 'T2LowSnp', lat: 46.51, lon: 6.01, snpCount: 80_000, coords: nearVec }));

    inputs.push(mk('t3_ok', { site: 'T3GapFill', lat: 43.3, lon: 5.4, snpCount: 350_000, contaminationPct: 1.2, coords: nearVec }));
    inputs.push(mk('t3_near', { site: 'T3TooClose', lat: 48.9, lon: 2.4, snpCount: 400_000, contaminationPct: 0.5, coords: nearVec }));
    inputs.push(mk('t3_trav', { site: 'T3Traveler', lat: 43.6, lon: 1.4, snpCount: 500_000, contaminationPct: 0.5, coords: farTravelerVec }));
    inputs.push(mk('t3_mig_lbl', { site: 'T3MigLbl', groupId: 'France_Medieval_Migrant', lat: 43.1, lon: 3.0, snpCount: 500_000, coords: nearVec }));

    const res = pool.compileSiteStratumPools(inputs);
    assertDeepFrozenNoNegZero(res, 'threeTierRes');

    assert.equal(res.stats.tier1ActiveAnchors, 5);
    assert.equal(res.stats.tier2ActiveAnchors, 1);
    assert.equal(res.stats.tier3ActiveAnchors, 1);
    assert.equal(res.stats.activeSiteAnchors, 7);

    const t2Good = res.siteAnchors.find(a => a.site === 'T2GoodPair');
    assert.ok(t2Good);
    assert.equal(t2Good.anchorTier, 'tier2_concordant_pair');
    assert.equal(t2Good.excludeFromKde, false);
    assert.ok(Math.abs(t2Good.empiricalBayesWeight - 2 / 7) < 1e-12);

    const t2Mig = res.siteAnchors.find(a => a.site === 'T2MigrantPair');
    assert.ok(t2Mig);
    assert.equal(t2Mig.anchorTier, 'quarantined_traveler');
    assert.equal(t2Mig.excludeFromKde, true);
    assert.equal(t2Mig.empiricalBayesWeight, 0);

    const t3Good = res.siteAnchors.find(a => a.site === 'T3GapFill');
    assert.ok(t3Good);
    assert.equal(t3Good.anchorTier, 'tier3_regional_concordant_fill');
    assert.equal(t3Good.excludeFromKde, false);
    assert.ok(Math.abs(t3Good.empiricalBayesWeight - 1 / 8) < 1e-12);
    assert.equal(t3Good.ebShrinkageAlpha, 0.65);
    assert.ok(t3Good.nearestTier12Km !== null && t3Good.nearestTier12Km > 60);
    assert.ok(t3Good.coords[0] < nearVec[0] && t3Good.coords[0] > baseVec[0] - 0.01);

    const t3Trav = res.siteAnchors.find(a => a.site === 'T3Traveler');
    assert.ok(t3Trav);
    assert.equal(t3Trav.anchorTier, 'quarantined_traveler');
    assert.equal(t3Trav.excludeFromKde, true);
    assert.equal(t3Trav.empiricalBayesWeight, 0);

    const bMap = new Map(res.burials.map(b => [b.id, b]));
    assert.equal(bMap.get('t3_near')?.excludeFromKde, true);
    assert.ok(bMap.get('t3_near')?.exclusionReasons.includes('tier3_within_60km_of_tier12'));
    assert.equal(bMap.get('t3_trav')?.tier, 'quarantined_traveler');
    assert.equal(bMap.get('t3_mig_lbl')?.tier, 'quarantined_traveler');
    assert.equal(bMap.get('t2_mig_1')?.tier, 'quarantined_traveler');
    assert.equal(bMap.get('t2_low_1')?.excludeFromKde, true);

    const cleanOnly = pool.compileSiteStratumPools(
      inputs.filter(b => !['t2_mig_1', 't2_mig_2', 't3_trav', 't3_mig_lbl'].includes(b.id)),
    );
    const toPts = r =>
      r.siteAnchors
        .filter(a => !a.excludeFromKde)
        .map(a => ({ lon: a.lon, lat: a.lat, value: a.coords[0], weight: a.empiricalBayesWeight }));
    g25.clearKrigingCache();
    const gWith = g25.solveScalarKrigingGrid(toPts(res), 'europe', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    g25.clearKrigingCache();
    const gWithout = g25.solveScalarKrigingGrid(toPts(cleanOnly), 'europe', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    let maxDelta = 0;
    for (let i = 0; i < gWith.values.length; i++) {
      if (gWith.landMask[i]) {
        const d = Math.abs(gWith.values[i] - gWithout.values[i]);
        if (d > maxDelta) maxDelta = d;
      }
    }
    assert.equal(maxDelta, 0, `Q-18 quarantined traveler KDE delta must be 0.000000, got ${maxDelta}`);

    // Round-2 CRS domain regressions:
    // (a) Zero cross-epoch Tier-3 EB shrinkage (early_modern singleton with 0 same-epoch T1/2 anchors must stay unassigned)
    // (b) CamelCase Q-18 quarantine (NapoleonArmy, StJohnsHospital, EarlyRomanBogWar, NorthCoastMigrant)
    // (c) Tier-3-to-Tier-3 > 60 km spacing (no <60 km T3 pairs or 0 km stacks)
    const r2Inputs = [
      // 3 Prehistoric MENA Tier-1 anchors
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`pre_mena_s${s}_b${j}`, {
            epoch: 'prehistoric',
            worldScope: 'mena',
            country: 'Iran',
            site: `PreSite_${s}`,
            lat: 34.0 + s * 0.8,
            lon: 47.0 + s * 0.8,
            dateMeanCe: -6500,
            cal14cMinCe: -6800,
            cal14cMaxCe: -6200,
            coords: baseVec,
          }),
        ),
      ),
      // Lone Early Modern MENA singleton -> MUST NOT borrow Prehistoric MENA reference
      mk('em_iran_solo', {
        epoch: 'early_modern',
        worldScope: 'mena',
        country: 'Iran',
        site: 'SafavidSite',
        lat: 34.5,
        lon: 47.5,
        dateMeanCe: 1561,
        cal14cMinCe: 1500,
        cal14cMaxCe: 1620,
        snpCount: 500_000,
        coords: nearVec,
      }),
      // CamelCase Q-18 invading-army / hospital / war-bog / migrant clusters (n=3 each -> must ALL be quarantined!)
      ...[0, 1, 2].map(j =>
        mk(`nap_${j}`, {
          epoch: 'early_modern',
          worldScope: 'europe',
          country: 'Lithuania',
          site: 'Vilnius',
          groupId: `Lithuania_Vilnius_NapoleonArmy_${j}`,
          lat: 54.68,
          lon: 25.28,
          dateMeanCe: 1812,
          cal14cMinCe: 1812,
          cal14cMaxCe: 1812,
          coords: baseVec,
        }),
      ),
      ...[0, 1, 2].map(j =>
        mk(`hosp_${j}`, {
          site: 'Stjohnshospital',
          groupId: `England_StJohnsHospital_${j}`,
          lat: 52.2,
          lon: 0.12,
          coords: baseVec,
        }),
      ),
      ...[0, 1, 2].map(j =>
        mk(`bog_${j}`, {
          epoch: 'iron_age',
          country: 'Denmark',
          site: 'Alken Enge',
          groupId: `Denmark_EarlyRomanBogWar_${j}`,
          lat: 56.05,
          lon: 9.85,
          dateMeanCe: 50,
          cal14cMinCe: 0,
          cal14cMaxCe: 100,
          coords: baseVec,
        }),
      ),
      mk('camel_mig', {
        site: 'NorthSite',
        groupId: 'Peru_NorthCoastMigrant_1',
        lat: 43.3,
        lon: 5.4,
        snpCount: 400_000,
        coords: nearVec,
      }),
      // T3-to-T3 spacing test: 3 Medieval Europe T1 sites + two high-SNP singletons 15 km apart > 60 km from T1
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`sp_t1_s${s}_b${j}`, {
            site: `SpT1_${s}`,
            lat: 48.0 + s * 0.9,
            lon: 2.0 + s * 0.9,
            coords: baseVec,
          }),
        ),
      ),
      mk('t3_pair_hi', { site: 'T3GapHi', lat: 43.5, lon: 5.5, snpCount: 600_000, coords: nearVec }),
      mk('t3_pair_lo', { site: 'T3GapLo', lat: 43.62, lon: 5.55, snpCount: 300_000, coords: nearVec }),
    ];
    const r2Res = pool.compileSiteStratumPools(r2Inputs);
    const r2Map = new Map(r2Res.burials.map(b => [b.id, b]));
    assert.equal(r2Map.get('em_iran_solo')?.excludeFromKde, true, 'Cross-epoch T3 singleton must fail closed');
    assert.ok(r2Map.get('em_iran_solo')?.exclusionReasons.includes('tier3_no_same_epoch_reference'));
    for (const qId of ['nap_0', 'hosp_0', 'bog_0', 'camel_mig']) {
      assert.equal(r2Map.get(qId)?.tier, 'quarantined_traveler', `${qId} must be quarantined_traveler`);
      assert.equal(r2Map.get(qId)?.excludeFromKde, true, `${qId} must have excludeFromKde=true`);
    }
    assert.equal(r2Map.get('t3_pair_hi')?.tier, 'tier3_regional_concordant_fill', 'Higher-SNP T3 fill must be admitted');
    assert.equal(r2Map.get('t3_pair_lo')?.excludeFromKde, true, 'Second T3 within <=60 km of admitted T3 must be excluded');
    assert.ok(r2Map.get('t3_pair_lo')?.exclusionReasons.includes('tier3_within_60km_of_admitted_tier3'));

    // Round-3 CRS code regression: Stage 5A with 1 far Tier-1 outlier + 14 clean Tier-2 anchors (fitPool falls back to Tier 1+2)
    // must NOT fail open via medianOf([]) === 0; the lone Tier-1 outlier must be quarantined.
    const mixedInputs = [];
    for (let s = 0; s < 14; s++) {
      const sv = makeVec25(baseVec, 0.004, rng);
      for (let j = 0; j < 2; j++) {
        mixedInputs.push(mk(`mix_t2_s${s}_b${j}`, {
          epoch: 'iron_age',
          worldScope: 'europe',
          country: 'France',
          site: `MixT2_${s}`,
          lat: 44.0 + (s % 4) * 1.2,
          lon: -1.0 + Math.floor(s / 4) * 1.8,
          dateMeanCe: -300,
          cal14cMinCe: -400,
          cal14cMaxCe: -200,
          snpCount: 250_000,
          coords: makeVec25(sv, 0.0005, rng),
        }));
      }
    }
    for (let j = 0; j < 3; j++) {
      mixedInputs.push(mk(`mix_t1_out_${j}`, {
        epoch: 'iron_age',
        worldScope: 'europe',
        country: 'France',
        site: 'MixT1FarOutlier',
        lat: 49.5,
        lon: 4.5,
        dateMeanCe: -300,
        cal14cMinCe: -400,
        cal14cMaxCe: -200,
        snpCount: 300_000,
        coords: makeVec25(farTravelerVec, 0.0003, rng),
      }));
    }
    const mixRes = pool.compileSiteStratumPools(mixedInputs);
    const mixOutAnchor = mixRes.siteAnchors.find(a => a.site === 'MixT1FarOutlier');
    assert.ok(mixOutAnchor, 'Lone Tier-1 outlier anchor must be present');
    assert.ok(mixOutAnchor.mahalanobisD2 !== null && mixOutAnchor.mahalanobisD2 > 29.59);
    assert.equal(mixOutAnchor.anchorTier, 'quarantined_traveler', 'Stage 5A must fail closed when t1Only.length === 1 and fitPool falls back to T1+T2');
    assert.equal(mixOutAnchor.isOutlier, true);
    assert.equal(mixOutAnchor.excludeFromKde, true);
    assert.equal(mixOutAnchor.empiricalBayesWeight, 0);
  });

  it('enforces v4.1.0 validated options, sparse-subregion mutual corroboration, legacy Track A Tier-3 opt-in, and Stage 5E Tier-1 LOO guard', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const eastAfricaVec = makeVec25(0.05);
    const southAfricaVec = eastAfricaVec.map((v, k) => (k === 0 ? v + 0.22 : v));
    const extremeSpikeVec = eastAfricaVec.map((v, k) => (k === 0 ? v + 0.50 : v));

    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'early_modern',
      worldScope: 'sub_saharan_africa',
      country: 'Kenya',
      site: 'KenyaSite',
      groupId: 'Kenya_EarlyModern',
      lat: -1.3,
      lon: 36.8,
      dateMeanCe: 1650,
      cal14cMinCe: 1550,
      cal14cMaxCe: 1750,
      coords: eastAfricaVec,
      snpCount: 80_000,
      contaminationPct: 1.0,
      cultureTag: 'unspecified',
      ...overrides,
    });

    // Fail-closed RangeError guards on v4.1.0 / v4.4.0 option floors
    assert.throws(() => pool.compileSiteStratumPools([], { tier2MinSnps: 49_999 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier3MinSnps: 49_999 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier2MaxPairwiseDistance25d: 0.07 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { maxNonPrehistoricC14SpanYears: 1001 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier23MaxNonPrehistoricC14SpanYears: 1001 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier3LocalCorroborationD25: 0.066 }), RangeError);

    // Sparse-subregion mutual corroboration (Pass 3):
    // 2 Tier-1 sites in Kenya + 2 clean locally cohesive South African Tier-3 sites (~100 km apart, d_25=0.02, >=50k SNPs)
    // + 1 lone distant traveler (d_25=0.50 -> must remain quarantined!)
    // + 1 extreme Tier-1 LOO spike (d_25=0.50 > 0.40 -> Stage 5E must demote!)
    const sparseInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`ke_t1_s${s}_b${j}`, {
            site: `KenyaT1_${s}`,
            lat: -1.3 + s * 0.5,
            lon: 36.8 + s * 0.5,
            coords: eastAfricaVec.map((v, k) => (k === 1 ? v + s * 0.004 : v)),
          }),
        ),
      ),
      mk('za_t3_a', {
        country: 'South Africa',
        site: 'Newcastle',
        groupId: 'SouthAfrica_Newcastle',
        lat: -27.75,
        lon: 29.93,
        snpCount: 75_000,
        coords: southAfricaVec,
      }),
      mk('za_t3_b', {
        country: 'South Africa',
        site: 'Mfongosi',
        groupId: 'SouthAfrica_Mfongosi',
        lat: -28.68,
        lon: 30.82,
        snpCount: 70_000,
        coords: southAfricaVec.map((v, k) => (k === 1 ? v + 0.015 : v)),
      }),
      mk('za_t3_trav', {
        country: 'South Africa',
        site: 'LoneTraveler',
        groupId: 'SouthAfrica_Lone',
        lat: -33.9,
        lon: 18.4,
        snpCount: 300_000,
        coords: extremeSpikeVec,
      }),
      ...[0, 1, 2].map(j =>
        mk(`ke_t1_spike_${j}`, {
          site: 'ExtremeSpikeT1',
          lat: -2.0,
          lon: 37.5,
          coords: extremeSpikeVec,
        }),
      ),
    ];

    const v410Res = pool.compileSiteStratumPools(sparseInputs, {
      enableThreeTier: true,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier2MaxPairwiseDistance25d: 0.06,
      maxNonPrehistoricC14SpanYears: 950,
      tier23MaxNonPrehistoricC14SpanYears: 950,
      tier3MinGapKm: 0,
      tier3LocalCorroborationD25: 0.065,
      allowSparseCrossEpochReference: true,
    });
    assertDeepFrozenNoNegZero(v410Res, 'v410Res');
    assert.equal(v410Res.siteAnchors.find(a => a.site === 'Newcastle')?.excludeFromKde, false);
    assert.equal(v410Res.siteAnchors.find(a => a.site === 'Mfongosi')?.excludeFromKde, false);
    assert.equal(v410Res.siteAnchors.find(a => a.site === 'LoneTraveler')?.excludeFromKde, true);
    const spikeAnchor = v410Res.siteAnchors.find(a => a.site === 'ExtremeSpikeT1');
    assert.ok(spikeAnchor);
    assert.equal(spikeAnchor.excludeFromKde, true, 'Stage 5E must demote extreme Tier-1 LOO spike (>0.40)');
    assert.equal(spikeAnchor.quarantineReason, 'post_admission_loo_residual');

    // Legacy Track A Tier-3 opt-in admits concordant published G25 singleton and rejects discordant one
    const legInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`leg_t1_s${s}_b${j}`, {
            epoch: 'copper_bronze',
            worldScope: 'south_asia',
            country: 'Nepal',
            site: `NepalT1_${s}`,
            lat: 28.8 + s * 0.2,
            lon: 83.7 + s * 0.2,
            dateMeanCe: -1200,
            cal14cMinCe: -1300,
            cal14cMaxCe: -1100,
            snpCount: null,
            isLegacyTrackA: true,
            coords: eastAfricaVec,
          }),
        ),
      ),
      mk('leg_t3_ok', {
        epoch: 'copper_bronze',
        worldScope: 'south_asia',
        country: 'Nepal',
        site: 'NepalT3Good',
        lat: 29.3,
        lon: 84.1,
        dateMeanCe: -1200,
        cal14cMinCe: -1300,
        cal14cMaxCe: -1100,
        snpCount: null,
        isLegacyTrackA: true,
        coords: eastAfricaVec.map((v, k) => (k === 0 ? v + 0.015 : v)),
      }),
    ];
    const legDefault = pool.compileSiteStratumPools(legInputs, { tier3MinGapKm: 0 });
    assert.equal(legDefault.stats.tier3ActiveAnchors, 0);
    const legOptIn = pool.compileSiteStratumPools(legInputs, { tier3MinGapKm: 0, allowLegacyTrackATier3: true });
    assert.equal(legOptIn.stats.tier3ActiveAnchors, 1);

    // CRS Round-1 adversarial regressions:
    // (a) Pass 3 MUST enforce tier3MinGapKm (60 km) and never admit two Tier 3 anchors 14 km apart
    const gapInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`gap_t1_s${s}_b${j}`, {
            site: `GapT1_${s}`,
            lat: -1.3 + s * 0.5,
            lon: 36.8 + s * 0.5,
            coords: eastAfricaVec,
          }),
        ),
      ),
      mk('gap_t3_a', { site: 'GapCloseA', lat: -27.75, lon: 29.93, snpCount: 150_000, coords: southAfricaVec }),
      mk('gap_t3_b', { site: 'GapCloseB', lat: -27.88, lon: 29.93, snpCount: 140_000, coords: southAfricaVec }), // ~14.46 km < 60 km
    ];
    const gapRes = pool.compileSiteStratumPools(gapInputs, {
      enableThreeTier: true,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 60,
      allowSparseCrossEpochReference: true,
    });
    assert.equal(gapRes.stats.tier3ActiveAnchors, 0, 'Pass 3 must enforce tier3MinGapKm and refuse <60 km mutual corroboration');

    // (b) Dense 20-site cell (cleanModel active): 2 unlabeled d_25=0.14 travelers 13 km apart within 400 km
    // of existing Tier 1 anchors must BOTH be quarantined (zero Mahalanobis echo-chamber bypass)
    const rngDense = mulberry32(4102026);
    const euBase = makeVec25(0.08);
    const euTrav = euBase.map((v, k) => (k === 0 ? v + 0.14 : v));
    const denseInputs = [];
    for (let s = 0; s < 20; s++) {
      const sv = makeVec25(euBase, 0.003, rngDense);
      for (let j = 0; j < 3; j++) {
        denseInputs.push(mk(`den_s${s}_b${j}`, {
          epoch: 'medieval',
          worldScope: 'europe',
          country: 'Germany',
          site: `DenSite_${s}`,
          lat: 47.0 + (s % 5) * 1.4,
          lon: 6.0 + Math.floor(s / 5) * 2.2,
          dateMeanCe: 1150,
          cal14cMinCe: 1050,
          cal14cMaxCe: 1250,
          snpCount: 300_000,
          coords: makeVec25(sv, 0.0004, rngDense),
        }));
      }
    }
    denseInputs.push(mk('den_trav_a', {
      epoch: 'medieval', worldScope: 'europe', country: 'Germany', site: 'DenTravA',
      lat: 50.5, lon: 14.5, dateMeanCe: 1150, cal14cMinCe: 1050, cal14cMaxCe: 1250, snpCount: 250_000, coords: euTrav,
    }));
    denseInputs.push(mk('den_trav_b', {
      epoch: 'medieval', worldScope: 'europe', country: 'Germany', site: 'DenTravB',
      lat: 50.62, lon: 14.5, dateMeanCe: 1150, cal14cMinCe: 1050, cal14cMaxCe: 1250, snpCount: 240_000,
      coords: euTrav.map((v, k) => (k === 1 ? v + 0.003 : v)),
    }));
    const denseRes = pool.compileSiteStratumPools(denseInputs, {
      enableThreeTier: true,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      tier3LocalCorroborationD25: 0.065,
      allowSparseCrossEpochReference: true,
    });
    assert.equal(denseRes.siteAnchors.find(a => a.site === 'DenTravA')?.excludeFromKde, true, 'Dense-cell traveler A must stay quarantined');
    assert.equal(denseRes.siteAnchors.find(a => a.site === 'DenTravB')?.excludeFromKde, true, 'Dense-cell traveler B must stay quarantined');

    // (c) Adjacent-epoch sparse fallback uses reference strictly for concordance (zero cross-epoch EB shrinkage: alpha === 1.0)
    // and non-adjacent epochs (|delta| > 1, prehistoric vs early_modern) are NEVER borrowed
    const adjRawVec = eastAfricaVec.map((v, k) => (k === 0 ? v + 0.02 : v));
    const adjInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`adj_cb_s${s}_b${j}`, {
            epoch: 'copper_bronze',
            worldScope: 'sub_saharan_africa',
            site: `CbRef_${s}`,
            lat: -1.3 + s * 0.5,
            lon: 36.8 + s * 0.5,
            dateMeanCe: -1500,
            cal14cMinCe: -1600,
            cal14cMaxCe: -1400,
            coords: eastAfricaVec,
          }),
        ),
      ),
      mk('adj_pre_t3', {
        epoch: 'prehistoric',
        worldScope: 'sub_saharan_africa',
        site: 'PreAdjSite',
        lat: -2.0,
        lon: 37.5,
        dateMeanCe: -4000,
        cal14cMinCe: -4200,
        cal14cMaxCe: -3800,
        snpCount: 120_000,
        coords: adjRawVec,
      }),
      mk('nonadj_em_t3', {
        epoch: 'early_modern',
        worldScope: 'sub_saharan_africa',
        site: 'EmFarEpochSite',
        lat: -2.5,
        lon: 37.8,
        dateMeanCe: 1700,
        cal14cMinCe: 1650,
        cal14cMaxCe: 1750,
        snpCount: 120_000,
        coords: adjRawVec,
      }),
    ];
    const adjRes = pool.compileSiteStratumPools(adjInputs, {
      enableThreeTier: true,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowSparseCrossEpochReference: true,
    });
    const preAdj = adjRes.siteAnchors.find(a => a.site === 'PreAdjSite');
    assert.ok(preAdj && !preAdj.excludeFromKde, 'Adjacent-epoch sparse Tier 3 should be admitted');
    assert.equal(preAdj.ebShrinkageAlpha, 1.0, 'Cross-epoch concordance must NEVER apply EB coordinate shrinkage');
    assert.deepEqual([...preAdj.coords], adjRawVec, 'Adjacent-epoch Tier 3 must preserve exact raw burial coordinates');
    assert.equal(
      adjRes.burials.find(b => b.id === 'nonadj_em_t3')?.excludeFromKde,
      true,
      'Non-adjacent epoch (copper_bronze -> early_modern) must NEVER serve as sparse reference',
    );
  });

  it('enforces v4.2.0 opt-in distinct temporal strata at multi-period sites, p=0.001 Mahalanobis, and deep-divergence scope LOO calibration while rejecting cross-scope travelers', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    assert.equal(Object.isFrozen(pool.DEEP_DIVERGENCE_LOO_CEILINGS), true);
    assert.equal(pool.DEEP_DIVERGENCE_LOO_CEILINGS.sub_saharan_africa?.t1, 0.95);
    assert.equal(pool.DEEP_DIVERGENCE_LOO_CEILINGS.southeast_asia?.t2, 0.38);
    assert.equal(pool.DEEP_DIVERGENCE_LOO_CEILINGS.south_asia?.t3, 0.12);
    assert.equal(pool.DEEP_DIVERGENCE_LOO_CEILINGS.europe, undefined);

    const baseEu = makeVec25(0.08);
    const nearEu = baseEu.map((v, k) => (k === 1 ? v + 0.015 : v));
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'medieval',
      worldScope: 'europe',
      country: 'Germany',
      site: 'MultiPeriodTown',
      groupId: `Germany_Med_${id}`,
      lat: 51.0,
      lon: 11.0,
      dateMeanCe: 950,
      cal14cMinCe: 900,
      cal14cMaxCe: 1000,
      coords: baseEu,
      snpCount: 180_000,
      contaminationPct: 1.0,
      cultureTag: 'unspecified',
      ...overrides,
    });

    // (a) Multi-period site: T1 at 950 CE + T3 at same (lat, lon) in 1350 CE (>200 yr later) + duplicate T3 at 980 CE (<=200 yr)
    const mpInputs = [
      ...[0, 1, 2].map(j => mk(`t1_early_${j}`, { dateMeanCe: 950, cal14cMinCe: 900, cal14cMaxCe: 1000 })),
      ...[0, 1, 2].map(j => mk(`t1_ref_${j}`, { site: 'RefTown', lat: 52.0, lon: 12.0, dateMeanCe: 1100, cal14cMinCe: 1050, cal14cMaxCe: 1150, coords: nearEu })),
      mk('t3_late_stratum', { dateMeanCe: 1350, cal14cMinCe: 1300, cal14cMaxCe: 1400, coords: nearEu }),
      mk('t3_same_window', { dateMeanCe: 980, cal14cMinCe: 920, cal14cMaxCe: 1040, cultureTag: 'other_culture', coords: nearEu }),
    ];
    const mpDefault = pool.compileSiteStratumPools(mpInputs, { tier3MinGapKm: 0, tier3MinSnps: 50_000 });
    assert.equal(mpDefault.burials.find(b => b.id === 't3_late_stratum')?.excludeFromKde, true);
    const mpV420 = pool.compileSiteStratumPools(mpInputs, {
      tier3MinGapKm: 0,
      tier3MinSnps: 50_000,
      allowDistinctTemporalStrataAtSameSite: true,
    });
    assert.equal(mpV420.burials.find(b => b.id === 't3_late_stratum')?.excludeFromKde, false, 'Distinct >200 yr stratum at same site must be admitted');
    assert.equal(mpV420.burials.find(b => b.id === 't3_same_window')?.excludeFromKde, true, 'Same-window exact-coord duplicate must stay suppressed');

    // (b) Deep-divergence scope calibration (sub_saharan_africa):
    //     Authentic replicated n=3 Nubian cemetery (d_25=0.65 from Southern African T1 refs) is preserved when
    //     calibrateDeepDivergenceScopes=true, while a non-African cross-scope traveler (closer to Europe centroid)
    //     is STILL quarantined by crossScopeMargin < -0.025!
    const southAf = makeVec25(-0.55);
    const nubiaAf = southAf.map((v, k) => (k === 0 ? v + 0.65 : v));
    const europeColonist = makeVec25(0.18);
    const deepInputs = [
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`eu_ref_s${s}_b${j}`, {
            epoch: 'migration',
            worldScope: 'europe',
            country: 'France',
            site: `EuRef_${s}`,
            lat: 47.0 + s * 0.8,
            lon: 2.0 + s * 0.8,
            dateMeanCe: 550,
            cal14cMinCe: 500,
            cal14cMaxCe: 600,
            coords: europeColonist.map((v, k) => (k === 1 ? v + s * 0.003 : v)),
          }),
        ),
      ),
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`af_ref_s${s}_b${j}`, {
            epoch: 'migration',
            worldScope: 'sub_saharan_africa',
            country: 'Kenya',
            site: `AfRef_${s}`,
            lat: -2.0 - s * 1.5,
            lon: 35.0 + s * 0.8,
            dateMeanCe: 550,
            cal14cMinCe: 500,
            cal14cMaxCe: 600,
            coords: southAf.map((v, k) => (k === 1 ? v + s * 0.005 : v)),
          }),
        ),
      ),
      ...[0, 1, 2].map(j =>
        mk(`af_nubia_${j}`, {
          epoch: 'migration',
          worldScope: 'sub_saharan_africa',
          country: 'Sudan',
          site: 'KulubnartiTest',
          lat: 21.0,
          lon: 30.6,
          dateMeanCe: 600,
          cal14cMinCe: 550,
          cal14cMaxCe: 650,
          coords: nubiaAf,
        }),
      ),
      ...[0, 1].map(j =>
        mk(`af_colonist_${j}`, {
          epoch: 'migration',
          worldScope: 'sub_saharan_africa',
          country: 'South Africa',
          site: 'ColonistSite',
          lat: -33.9,
          lon: 18.4,
          dateMeanCe: 600,
          cal14cMinCe: 550,
          cal14cMaxCe: 650,
          coords: europeColonist,
        }),
      ),
    ];
    const deepOff = pool.compileSiteStratumPools(deepInputs, { tier2MinSnps: 50_000, tier3MinSnps: 50_000 });
    assert.equal(deepOff.siteAnchors.find(a => a.site === 'KulubnartiTest')?.excludeFromKde, true);
    const deepOn = pool.compileSiteStratumPools(deepInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      useP001MahalanobisForTier23: true,
      calibrateDeepDivergenceScopes: true,
    });
    assertDeepFrozenNoNegZero(deepOn, 'deepOn');
    assert.equal(deepOn.siteAnchors.find(a => a.site === 'KulubnartiTest')?.excludeFromKde, false, 'Replicated Nubian cemetery must be preserved under deep-divergence calibration');
    assert.equal(deepOn.siteAnchors.find(a => a.site === 'ColonistSite')?.excludeFromKde, true, 'Cross-scope non-African traveler must STILL be quarantined');
    assert.equal(deepOn.siteAnchors.find(a => a.site === 'ColonistSite')?.quarantineReason, 'regional_cross_scope_outlier');

    // (c) Real >=15 Tier-1 anchor Mahalanobis test for useP001MahalanobisForTier23 (mahalanobisD2 !== null):
    //     18 Tier-1 sites in Central Europe + peripheral sites >600 km away (so local <=600 km corroboration cannot bypass Stage 5A/5D):
    //     - Moderate peripheral Tier-2 pair & Tier-3 singleton with 22.0 < D_M^2 <= 29.59 and clean k=5 residual:
    //       quarantined when useP001MahalanobisForTier23=false, admitted when useP001MahalanobisForTier23=true
    //     - Extreme peripheral Tier-2 pair & Tier-3 singleton with D_M^2 > 29.59:
    //       remain quarantined even when useP001MahalanobisForTier23=true
    const rngMaha = mulberry32(4202026);
    const mahaCenter = makeVec25(0.08);
    const mahaInputs = [];
    for (let s = 0; s < 18; s++) {
      const sv = makeVec25(mahaCenter, 0.012, rngMaha);
      for (let j = 0; j < 3; j++) {
        mahaInputs.push(mk(`mh_t1_s${s}_b${j}`, {
          site: `MahaRef_${s}`,
          lat: 47.0 + (s % 3) * 1.4,
          lon: 6.0 + Math.floor(s / 3) * 1.6,
          dateMeanCe: 1150,
          cal14cMinCe: 1050,
          cal14cMaxCe: 1250,
          snpCount: 300_000,
          coords: makeVec25(sv, 0.0004, rngMaha),
        }));
      }
    }
    const periphMidVec = mahaCenter.map((v, k) => (k < 4 ? v + 0.0176 : v));
    const periphFarVec = mahaCenter.map((v, k) => (k < 4 ? v + 0.036 : v));
    for (let j = 0; j < 2; j++) {
      mahaInputs.push(mk(`mh_t2_mid_${j}`, {
        site: 'PeriphMidT2',
        lat: 60.2,
        lon: 24.9,
        dateMeanCe: 1150,
        cal14cMinCe: 1050,
        cal14cMaxCe: 1250,
        snpCount: 250_000,
        coords: periphMidVec.map((v, k) => (k === 10 ? v + j * 0.0005 : v)),
      }));
      mahaInputs.push(mk(`mh_t2_far_${j}`, {
        site: 'PeriphFarT2',
        lat: 61.5,
        lon: 26.2,
        dateMeanCe: 1150,
        cal14cMinCe: 1050,
        cal14cMaxCe: 1250,
        snpCount: 250_000,
        coords: periphFarVec.map((v, k) => (k === 10 ? v + j * 0.0005 : v)),
      }));
    }
    mahaInputs.push(mk('mh_t3_mid', {
      site: 'PeriphMidT3',
      lat: 59.4,
      lon: 24.7,
      dateMeanCe: 1150,
      cal14cMinCe: 1050,
      cal14cMaxCe: 1250,
      snpCount: 250_000,
      coords: periphMidVec,
    }));
    mahaInputs.push(mk('mh_t3_far', {
      site: 'PeriphFarT3',
      lat: 62.6,
      lon: 29.7,
      dateMeanCe: 1150,
      cal14cMinCe: 1050,
      cal14cMaxCe: 1250,
      snpCount: 250_000,
      coords: periphFarVec,
    }));

    const mahaOff = pool.compileSiteStratumPools(mahaInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      useP001MahalanobisForTier23: false,
    });
    const mahaOn = pool.compileSiteStratumPools(mahaInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      useP001MahalanobisForTier23: true,
    });
    const t2MidOff = mahaOff.siteAnchors.find(a => a.site === 'PeriphMidT2');
    const t2MidOn = mahaOn.siteAnchors.find(a => a.site === 'PeriphMidT2');
    const t3MidOff = mahaOff.siteAnchors.find(a => a.site === 'PeriphMidT3');
    const t3MidOn = mahaOn.siteAnchors.find(a => a.site === 'PeriphMidT3');
    const t2FarOn = mahaOn.siteAnchors.find(a => a.site === 'PeriphFarT2');
    const t3FarOn = mahaOn.siteAnchors.find(a => a.site === 'PeriphFarT3');
    assert.ok(t2MidOff && t2MidOff.mahalanobisD2 !== null && t2MidOff.mahalanobisD2 > 22.0 && t2MidOff.mahalanobisD2 <= 29.59, `Expected 22 < D_M^2 <= 29.59 on PeriphMidT2, got ${t2MidOff?.mahalanobisD2}`);
    assert.equal(t2MidOff.excludeFromKde, true);
    assert.equal(t2MidOff.quarantineReason, 'tier2_mahalanobis_outlier');
    assert.equal(t2MidOn?.excludeFromKde, false, 'PeriphMidT2 (22 < D_M^2 <= 29.59) must be admitted when useP001MahalanobisForTier23=true');
    assert.ok(t3MidOff && t3MidOff.mahalanobisD2 !== null && t3MidOff.mahalanobisD2 > 18.0 && t3MidOff.mahalanobisD2 <= 29.59, `Expected 18 < D_M^2 <= 29.59 on PeriphMidT3, got ${t3MidOff?.mahalanobisD2}`);
    assert.equal(t3MidOff.excludeFromKde, true);
    assert.equal(t3MidOff.quarantineReason, 'tier3_mahalanobis_outlier');
    assert.equal(t3MidOn?.excludeFromKde, false, 'PeriphMidT3 (18 < D_M^2 <= 29.59) must be admitted when useP001MahalanobisForTier23=true');
    assert.ok(t2FarOn && t2FarOn.mahalanobisD2 !== null && t2FarOn.mahalanobisD2 > 29.59);
    assert.equal(t2FarOn.excludeFromKde, true, 'PeriphFarT2 (D_M^2 > 29.59) must stay quarantined even with useP001MahalanobisForTier23=true');
    assert.equal(t2FarOn.quarantineReason, 'tier2_mahalanobis_outlier');
    assert.ok(t3FarOn && t3FarOn.mahalanobisD2 !== null && t3FarOn.mahalanobisD2 > 29.59);
    assert.equal(t3FarOn.excludeFromKde, true, 'PeriphFarT3 (D_M^2 > 29.59) must stay quarantined even with useP001MahalanobisForTier23=true');
    assert.equal(t3FarOn.quarantineReason, 'tier3_mahalanobis_outlier');

    // (d) Early Modern Roopkund_B/C hard quarantine + Stage 5B sparse-cell scope-centroid cross-scope fallback:
    //     Even in a sparse cell (<3 Tier 1/2 anchors in early_modern/south_asia), Early Modern Roopkund
    //     burials (1807 CE) are hard-quarantined AND an unlabeled European migrant cluster in early_modern/south_asia
    //     is caught by Stage 5B crossScopeMargin using the scope-wide south_asia centroid!
    const saVec = makeVec25(0.02);
    const medEurVec = makeVec25(0.22);
    const roopSparseInputs = [
      // 3 Iron Age South Asia Tier-1 sites (establish scope-wide south_asia centroid; early_modern/south_asia has <3 T1/2)
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`sa_ia_s${s}_b${j}`, {
            epoch: 'iron_age',
            worldScope: 'south_asia',
            country: 'Pakistan',
            site: `SwatSite_${s}`,
            lat: 34.7 + s * 0.4,
            lon: 72.3 + s * 0.4,
            dateMeanCe: -400,
            cal14cMinCe: -500,
            cal14cMaxCe: -300,
            coords: saVec.map((v, k) => (k === 1 ? v + s * 0.004 : v)),
          }),
        ),
      ),
      // 3 Early Modern Europe Tier-1 sites (establish non-adjacent europe centroid)
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`eu_em_s${s}_b${j}`, {
            epoch: 'early_modern',
            worldScope: 'europe',
            country: 'Greece',
            site: `GreeceSite_${s}`,
            lat: 38.0 + s * 0.5,
            lon: 23.0 + s * 0.5,
            dateMeanCe: 1750,
            cal14cMinCe: 1700,
            cal14cMaxCe: 1800,
            coords: medEurVec.map((v, k) => (k === 1 ? v + s * 0.003 : v)),
          }),
        ),
      ),
      // Early Modern Roopkund cluster (without explicit _B suffix -> still hard-quarantined!)
      ...[0, 1, 2].map(j =>
        mk(`roop_em_${j}`, {
          epoch: 'early_modern',
          worldScope: 'south_asia',
          country: 'India',
          site: 'Roopkund (Indian Himalayas)',
          groupId: `India_Roopkund_i335${j}`,
          lat: 30.26,
          lon: 79.73,
          dateMeanCe: 1807,
          cal14cMinCe: 1750,
          cal14cMaxCe: 1825,
          coords: medEurVec,
        }),
      ),
      // Unlabeled European migrant cluster in sparse early_modern/south_asia (caught by Stage 5B scope-centroid fallback!)
      ...[0, 1, 2].map(j =>
        mk(`em_sa_unlabeled_mig_${j}`, {
          epoch: 'early_modern',
          worldScope: 'south_asia',
          country: 'India',
          site: 'ColonialOutpost',
          groupId: `India_EarlyModern_Sample_${j}`,
          lat: 19.07,
          lon: 72.87,
          dateMeanCe: 1750,
          cal14cMinCe: 1700,
          cal14cMaxCe: 1800,
          coords: medEurVec,
        }),
      ),
    ];
    const roopRes = pool.compileSiteStratumPools(roopSparseInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowSparseCrossEpochReference: true,
      useP001MahalanobisForTier23: true,
      calibrateDeepDivergenceScopes: true,
    });
    for (let j = 0; j < 3; j++) {
      const rb = roopRes.burials.find(b => b.id === `roop_em_${j}`);
      assert.equal(rb?.excludeFromKde, true, 'Early Modern Roopkund burial must be hard-quarantined');
      assert.equal(rb?.tier, 'quarantined_traveler');
    }
    assert.equal(
      roopRes.siteAnchors.some(a => !a.excludeFromKde && /roopkund/i.test(a.site)),
      false,
      'Zero active Early Modern Roopkund anchors permitted',
    );
    const colAnchor = roopRes.siteAnchors.find(a => a.site === 'ColonialOutpost');
    assert.ok(colAnchor, 'Expected ColonialOutpost candidate anchor');
    assert.equal(colAnchor.excludeFromKde, true, 'Sparse-cell Stage 5B fallback must quarantine unlabeled cross-scope migrants');
    assert.equal(colAnchor.quarantineReason, 'regional_cross_scope_outlier');

    // (e) Dense-cell Stage 5B symmetry: a dense prehistoric/europe cell (>=3 T1/2 anchors) must NOT
    //     compare against a cross-epoch iron_age/south_asia centroid when prehistoric/south_asia has 0 anchors
    //     (protects authentic Mesolithic/Eneolithic EHG sites like Yuzhny Oleniy Ostrov / Khvalynsk-2).
    const eefVec = makeVec25(0.22);
    const ehgVec = makeVec25(0.05);
    const densePreInputs = [
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`sa_ia_only_s${s}_b${j}`, {
            epoch: 'iron_age',
            worldScope: 'south_asia',
            country: 'Pakistan',
            site: `SwatRef_${s}`,
            lat: 34.7 + s * 0.4,
            lon: 72.3 + s * 0.4,
            dateMeanCe: -400,
            cal14cMinCe: -500,
            cal14cMaxCe: -300,
            coords: saVec.map((v, k) => (k === 1 ? v + s * 0.004 : v)),
          }),
        ),
      ),
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`eu_pre_eef_s${s}_b${j}`, {
            epoch: 'prehistoric',
            worldScope: 'europe',
            country: 'Germany',
            site: `NeolithicSite_${s}`,
            lat: 51.0 + s * 0.5,
            lon: 11.0 + s * 0.5,
            dateMeanCe: -5000,
            cal14cMinCe: -5200,
            cal14cMaxCe: -4800,
            coords: eefVec.map((v, k) => (k === 1 ? v + s * 0.003 : v)),
          }),
        ),
      ),
      ...[0, 1, 2].map(j =>
        mk(`eu_pre_ehg_${j}`, {
          epoch: 'prehistoric',
          worldScope: 'europe',
          country: 'Russia',
          site: 'OleniyOstrovTest',
          lat: 62.15,
          lon: 35.37,
          dateMeanCe: -6160,
          cal14cMinCe: -6300,
          cal14cMaxCe: -6000,
          coords: ehgVec,
        }),
      ),
    ];
    const densePreRes = pool.compileSiteStratumPools(densePreInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowSparseCrossEpochReference: true,
      useP001MahalanobisForTier23: true,
      calibrateDeepDivergenceScopes: true,
    });
    const ehgAnchor = densePreRes.siteAnchors.find(a => a.site === 'OleniyOstrovTest');
    assert.ok(ehgAnchor, 'Expected OleniyOstrovTest anchor');
    assert.equal(ehgAnchor.excludeFromKde, false, 'Dense prehistoric/europe cell must not compare against cross-epoch south_asia centroid');
  });

  it('enforces v4.3.0 opt-in century-scale sub-strata with exact provenance, 30k-50k Tier-1 pool admission, _contam hard reject, maxTemporalSpanYears>=0 compatibility, and joint same-stratum deduplication', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const baseVec = makeVec25(0.08);
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'migration',
      worldScope: 'europe',
      country: 'Germany',
      site: 'MainCemetery',
      groupId: `Germany_Mig_${id}`,
      lat: 48.6,
      lon: 12.2,
      dateMeanCe: 500,
      cal14cMinCe: 450,
      cal14cMaxCe: 550,
      coords: baseVec,
      snpCount: 200_000,
      alphaLsq: 0.996,
      contaminationPct: 0.8,
      cultureTag: 'unspecified',
      ...overrides,
    });

    // (a) Backward-compatibility: maxTemporalSpanYears=0 and 10 must remain valid; subStratumSpanYears validates [50, maxTemporalSpanYears]
    assert.doesNotThrow(() => pool.compileSiteStratumPools([], { maxTemporalSpanYears: 0 }));
    assert.doesNotThrow(() => pool.compileSiteStratumPools([], { maxTemporalSpanYears: 10 }));
    assert.throws(() => pool.compileSiteStratumPools([], { subStratumSpanYears: 40 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { subStratumSpanYears: 250 }), RangeError);

    // (b) _contam / _Contam_ / _contaminated hard-reject in Stage 1
    const contamInputs = [
      ...[0, 1, 2].map(j => mk(`ok_${j}`, { site: 'CleanSite', lat: 48.0, lon: 11.0 })),
      ...[0, 1, 2].map(j => mk(`ok2_${j}`, { site: 'CleanSite2', lat: 49.0, lon: 12.0 })),
      mk('contam_cap', { site: 'Amiternum', groupId: 'Italy_Amiternum_MA_Contam_asms58', lat: 48.5, lon: 11.5 }),
      mk('contam_low', { site: 'Naton', groupId: 'USA_Guam_LateUnai_contam.AG_i18442', lat: 48.7, lon: 11.7 }),
    ];
    const contamRes = pool.compileSiteStratumPools(contamInputs, { tier3MinGapKm: 0, tier3MinSnps: 50_000 });
    for (const cid of ['contam_cap', 'contam_low']) {
      const b = contamRes.burials.find(x => x.id === cid);
      assert.equal(b?.rejected, true, `${cid} must be hard-rejected`);
      assert.equal(b?.excludeFromKde, true);
      assert.ok(b?.exclusionReasons.includes('hard_reject_label_or_archaic'));
    }

    // (c) subStratumSpanYears=100 splits n=7 multi-century cemetery (4 at 460 CE incl. 1 kin pair + 3 at 600 CE)
    //     into 2 Tier-1 strata with exact kinPrunedCount/rawClusterSize provenance, leaves n=3 intact,
    //     and refuses to destroy a low-coverage n=4 Tier-1 pool whose [2,2] pairs fail passesTier2Burial
    const subInputs = [
      mk('early_0', { site: 'LongCemetery', dateMeanCe: 460, cal14cMinCe: 420, cal14cMaxCe: 500, snpCount: 300_000, kinshipEdges: [{ targetId: 'early_kin', degree: 1 }] }),
      mk('early_kin', { site: 'LongCemetery', dateMeanCe: 460, cal14cMinCe: 420, cal14cMaxCe: 500, snpCount: 150_000 }),
      mk('early_1', { site: 'LongCemetery', dateMeanCe: 470, cal14cMinCe: 430, cal14cMaxCe: 510 }),
      mk('early_2', { site: 'LongCemetery', dateMeanCe: 480, cal14cMinCe: 440, cal14cMaxCe: 520 }),
      ...[0, 1, 2].map(j => mk(`late_${j}`, { site: 'LongCemetery', dateMeanCe: 600, cal14cMinCe: 560, cal14cMaxCe: 640 })),
      mk('small_0', { site: 'SmallCemetery', lat: 49.5, lon: 11.0, dateMeanCe: 440, cal14cMinCe: 400, cal14cMaxCe: 480 }),
      mk('small_1', { site: 'SmallCemetery', lat: 49.5, lon: 11.0, dateMeanCe: 520, cal14cMinCe: 480, cal14cMaxCe: 560 }),
      mk('small_2', { site: 'SmallCemetery', lat: 49.5, lon: 11.0, dateMeanCe: 600, cal14cMinCe: 560, cal14cMaxCe: 640 }),
      // n=4 with 35k SNPs at 500,505,610,615 CE: must NOT split into failing [2,2] pairs -> stays 1 Tier-1 anchor!
      mk('lc4_0', { site: 'LowCovFour', lat: 50.5, lon: 10.5, dateMeanCe: 500, cal14cMinCe: 470, cal14cMaxCe: 530, snpCount: 35_000, alphaLsq: 0.987, contaminationPct: 2.8 }),
      mk('lc4_1', { site: 'LowCovFour', lat: 50.5, lon: 10.5, dateMeanCe: 505, cal14cMinCe: 475, cal14cMaxCe: 535, snpCount: 35_000, alphaLsq: 0.987, contaminationPct: 2.8 }),
      mk('lc4_2', { site: 'LowCovFour', lat: 50.5, lon: 10.5, dateMeanCe: 610, cal14cMinCe: 580, cal14cMaxCe: 640, snpCount: 35_000, alphaLsq: 0.987, contaminationPct: 2.8 }),
      mk('lc4_3', { site: 'LowCovFour', lat: 50.5, lon: 10.5, dateMeanCe: 615, cal14cMinCe: 585, cal14cMaxCe: 645, snpCount: 35_000, alphaLsq: 0.987, contaminationPct: 2.8 }),
    ];
    const subRes = pool.compileSiteStratumPools(subInputs, {
      maxSiteRadiusKm: 1.0,
      subStratumSpanYears: 100,
      allowTier2CoverageInTier1Pools: true,
    });
    const longAnchors = subRes.siteAnchors.filter(a => a.site === 'LongCemetery' && a.anchorTier === 'tier1_site_pool');
    assert.equal(longAnchors.length, 2);
    assert.equal(longAnchors.reduce((s, a) => s + a.kinPrunedCount, 0), 1, 'Exact kinPrunedCount provenance must survive sub-stratum split');
    assert.equal(longAnchors.reduce((s, a) => s + a.rawClusterSize, 0), 7, 'Exact rawClusterSize provenance must survive sub-stratum split');
    assert.equal(subRes.siteAnchors.filter(a => a.site === 'SmallCemetery' && a.anchorTier === 'tier1_site_pool').length, 1);
    assert.equal(subRes.siteAnchors.filter(a => a.site === 'LowCovFour' && a.anchorTier === 'tier1_site_pool').length, 1, 'Low-coverage n=4 pool must not collapse when [2,2] pairs fail Tier-2 checks');

    // (d) allowTier2CoverageInTier1Pools admits 35k-SNP (alpha=0.987) burials STRICTLY into n>=3 Tier-1 pools,
    //     never into Tier-2 pairs or Tier-3 singletons
    const covInputs = [
      ...[0, 1, 2].map(j => mk(`t1_35k_${j}`, { site: 'LowCovT1', snpCount: 35_000, alphaLsq: 0.987 })),
      ...[0, 1].map(j => mk(`t2_35k_${j}`, { site: 'LowCovT2', lat: 49.8, lon: 12.5, snpCount: 35_000, alphaLsq: 0.987 })),
      mk('t3_35k', { site: 'LowCovT3', lat: 51.0, lon: 13.5, snpCount: 35_000, alphaLsq: 0.987 }),
    ];
    const covOff = pool.compileSiteStratumPools(covInputs, { tier2MinSnps: 50_000, tier3MinSnps: 50_000, tier3MinGapKm: 0 });
    assert.equal(covOff.stats.activeSiteAnchors, 0);
    const covOn = pool.compileSiteStratumPools(covInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowTier2CoverageInTier1Pools: true,
    });
    assert.equal(covOn.stats.tier1ActiveAnchors, 1);
    assert.equal(covOn.stats.tier2ActiveAnchors, 0);
    assert.equal(covOn.stats.tier3ActiveAnchors, 0);

    // (e) Joint same-stratum deduplication with 50 m coordinate offset inside maxSiteRadiusKm (<= 1.0 km):
    //     a Tier-3 singleton within maxSiteRadiusKm and <=100 yr of an active Tier-1 anchor is suppressed,
    //     whereas a distinct >100 yr temporal stratum at the same site is admitted
    const gapInputs = [
      ...[0, 1, 2].map(j => mk(`g_t1_${j}`, { site: 'GapSite', lat: 48.6 + j * 0.0001, lon: 12.2, dateMeanCe: 500, cal14cMinCe: 470, cal14cMaxCe: 530 })),
      ...[0, 1, 2].map(j => mk(`g_ref_${j}`, { site: 'GapRef', lat: 49.5, lon: 12.8, dateMeanCe: 520, cal14cMinCe: 480, cal14cMaxCe: 560 })),
      mk('g_same_win', { site: 'GapSite', lat: 48.6005, lon: 12.2, dateMeanCe: 540, cal14cMinCe: 500, cal14cMaxCe: 580, cultureTag: 'alt_tag' }),
      mk('g_next_cent', { site: 'GapSite', lat: 48.6005, lon: 12.2, dateMeanCe: 650, cal14cMinCe: 610, cal14cMaxCe: 690, cultureTag: 'alt_tag_2' }),
    ];
    const gapRes = pool.compileSiteStratumPools(gapInputs, {
      maxSiteRadiusKm: 1.0,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      subStratumSpanYears: 100,
      allowDistinctTemporalStrataAtSameSite: true,
    });
    assert.equal(gapRes.burials.find(b => b.id === 'g_same_win')?.excludeFromKde, true, 'Same-window Tier-3 within maxSiteRadiusKm (~50 m) of Tier-1 site must be suppressed');
    assert.equal(gapRes.burials.find(b => b.id === 'g_next_cent')?.excludeFromKde, false, 'Distinct >100 yr stratum at same site must be admitted');

    // (f) enableThreeTier: false + subStratumSpanYears must NOT split a valid n=4 Tier-1 pool into rejected [2,2] pairs,
    //     continuous cemeteries whose sub-stratum means are <=100 yr apart must stay 1 pool,
    //     and trimmedOutlierCount provenance must survive sub-stratum splits
    const fInputs = [
      mk('no3_0', { site: 'NoThreeTier', dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480 }),
      mk('no3_1', { site: 'NoThreeTier', dateMeanCe: 460, cal14cMinCe: 430, cal14cMaxCe: 490 }),
      mk('no3_2', { site: 'NoThreeTier', dateMeanCe: 600, cal14cMinCe: 570, cal14cMaxCe: 630 }),
      mk('no3_3', { site: 'NoThreeTier', dateMeanCe: 610, cal14cMinCe: 580, cal14cMaxCe: 640 }),
    ];
    const no3Res = pool.compileSiteStratumPools(fInputs, { enableThreeTier: false, subStratumSpanYears: 100 });
    assert.equal(no3Res.stats.activeSiteAnchors, 1, 'enableThreeTier=false must preserve valid n=4 Tier-1 pool');

    const contCemInputs = [
      ...[460, 480, 500].map((d, j) => mk(`cc_e${j}`, { site: 'ContCem', lat: 47.0, lon: 10.0, dateMeanCe: d, cal14cMinCe: d - 20, cal14cMaxCe: d + 20 })),
      ...[555, 565, 575].map((d, j) => mk(`cc_l${j}`, { site: 'ContCem', lat: 47.0, lon: 10.0, dateMeanCe: d, cal14cMinCe: d - 20, cal14cMaxCe: d + 20 })),
    ];
    const contCemRes = pool.compileSiteStratumPools(contCemInputs, { subStratumSpanYears: 100 });
    assert.equal(contCemRes.stats.tier1ActiveAnchors, 1, 'Continuous cemetery with sub-stratum means 85 yr apart (<=100 yr) must stay 1 pool');

    const trimSplitInputs = [
      ...[0, 1, 2].map(j => mk(`ts_e${j}`, { site: 'TrimSplit', lat: 48.0, lon: 11.0, dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480 })),
      mk('ts_e_straggler', {
        site: 'TrimSplit',
        lat: 48.0,
        lon: 11.0,
        dateMeanCe: 455,
        cal14cMinCe: 425,
        cal14cMaxCe: 485,
        coords: baseVec.map((v, k) => (k === 0 ? v + 0.045 : v)),
      }),
      ...[0, 1, 2].map(j => mk(`ts_l${j}`, { site: 'TrimSplit', lat: 48.0, lon: 11.0, dateMeanCe: 610, cal14cMinCe: 580, cal14cMaxCe: 640 })),
    ];
    const trimSplitRes = pool.compileSiteStratumPools(trimSplitInputs, { subStratumSpanYears: 100 });
    const trimAnchors = trimSplitRes.siteAnchors.filter(a => a.site === 'TrimSplit' && a.anchorTier === 'tier1_site_pool');
    assert.equal(trimAnchors.length, 2);
    assert.equal(trimAnchors.reduce((s, a) => s + a.trimmedOutlierCount, 0), 1, 'Exact trimmedOutlierCount provenance must survive sub-stratum split');
  });

  it('enforces v4.4.0 standalone opt-in 30k-50k Tier-2/Tier-3 coverage and >=15-anchor regional Mahalanobis localCorroborationMaxKm', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const baseVec = makeVec25(0.08);
    const nearVec = baseVec.map((v, k) => (k === 1 ? v + 0.012 : v));
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'medieval',
      worldScope: 'europe',
      country: 'Finland',
      site: 'TestCem',
      groupId: `Finland_Med_${id}`,
      lat: 60.5,
      lon: 22.3,
      dateMeanCe: 1050,
      cal14cMinCe: 980,
      cal14cMaxCe: 1120,
      coords: baseVec,
      snpCount: 200_000,
      alphaLsq: 0.996,
      contaminationPct: 0.8,
      cultureTag: 'unspecified',
      ...overrides,
    });

    // (a) Fail-closed RangeError bounds on localCorroborationMaxKm and 30k-50k opt-ins
    assert.throws(() => pool.compileSiteStratumPools([], { localCorroborationMaxKm: 199 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { localCorroborationMaxKm: 1501 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier2MinSnps: 29_999, allowTier2CoverageInTier2Pairs: true }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools([], { tier3MinSnps: 29_999, allowTier2CoverageInTier3GapFill: true }), RangeError);

    // (b) Standalone allowTier2CoverageInTier2Pairs & allowTier2CoverageInTier3GapFill WITHOUT allowTier2CoverageInTier1Pools:
    //     35k-SNP (alpha=0.987) burials must NEVER form a Tier-1 pool when allowTier2CoverageInTier1Pools is false,
    //     yet must form Tier 2 (when allowTier2CoverageInTier2Pairs=true) or Tier 3 (when allowTier2CoverageInTier3GapFill=true).
    const covInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`ref_s${s}_b${j}`, { site: `RefSite_${s}`, lat: 60.4 + s * 0.4, lon: 22.2 + s * 0.4 }),
        ),
      ),
      ...[0, 1, 2].map(j =>
        mk(`t1_35k_${j}`, { site: 'Pool35k', lat: 60.9, lon: 22.7, snpCount: 35_000, alphaLsq: 0.987, coords: nearVec }),
      ),
      ...[0, 1].map(j =>
        mk(`t2_35k_${j}`, { site: 'Pair35k', lat: 61.1, lon: 23.0, snpCount: 35_000, alphaLsq: 0.987, coords: nearVec }),
      ),
      mk('t3_35k', { site: 'Solo35k', lat: 61.4, lon: 23.7, snpCount: 35_000, alphaLsq: 0.987, coords: nearVec }),
    ];
    const covDefault = pool.compileSiteStratumPools(covInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
    });
    assert.equal(covDefault.stats.tier1ActiveAnchors, 2);
    assert.equal(covDefault.stats.tier2ActiveAnchors, 0);
    assert.equal(covDefault.stats.tier3ActiveAnchors, 0);

    const covT2Standalone = pool.compileSiteStratumPools(covInputs, {
      tier2MinSnps: 30_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowTier2CoverageInTier2Pairs: true,
    });
    assertDeepFrozenNoNegZero(covT2Standalone, 'covT2Standalone');
    assert.equal(covT2Standalone.stats.tier1ActiveAnchors, 2, 'Pool35k must NOT become Tier 1 without allowTier2CoverageInTier1Pools');
    const covT2Sites = new Set(covT2Standalone.siteAnchors.filter(a => a.anchorTier === 'tier2_concordant_pair' && !a.excludeFromKde).map(a => a.site));
    assert.equal(covT2Sites.has('Pair35k'), true, 'Pair35k must be admitted standalone via allowTier2CoverageInTier2Pairs');
    assert.equal(covT2Sites.has('Pool35k'), true, 'Pool35k top-2 concordant pair must be admitted as Tier 2 (never Tier 1)');
    assert.equal(covT2Standalone.stats.tier2ActiveAnchors, 2);
    assert.equal(covT2Standalone.stats.tier3ActiveAnchors, 0, 'Solo35k must stay excluded when allowTier2CoverageInTier3GapFill is false');

    const covT3Standalone = pool.compileSiteStratumPools(covInputs, {
      tier2MinSnps: 50_000,
      tier3MinSnps: 30_000,
      tier3MinGapKm: 0,
      allowTier2CoverageInTier3GapFill: true,
    });
    assert.equal(covT3Standalone.stats.tier1ActiveAnchors, 2, 'Pool35k must NOT become Tier 1 without allowTier2CoverageInTier1Pools');
    assert.equal(covT3Standalone.stats.tier2ActiveAnchors, 0, 'Pair35k must NOT become Tier 2 when allowTier2CoverageInTier2Pairs is false');
    const covT3Sites = new Set(covT3Standalone.siteAnchors.filter(a => a.anchorTier === 'tier3_regional_concordant_fill' && !a.excludeFromKde).map(a => a.site));
    assert.equal(covT3Sites.has('Solo35k'), true, 'Solo35k must be admitted standalone via allowTier2CoverageInTier3GapFill');

    // (c) Real >=15-anchor regional Mahalanobis fixture proving localCorroborationMaxKm=1200 admits a ~860 km
    //     corroborated peripheral Tier-3 anchor that default 600 km quarantines.
    const mahaInputs = [];
    for (let s = 0; s < 16; s++) {
      const sVec = baseVec.map((v, k) => v + (((s * 7 + k * 3) % 5) - 2) * 0.0012);
      for (let j = 0; j < 3; j++) {
        mahaInputs.push(
          mk(`maha_ref_${s}_${j}`, {
            site: `CoreSite_${s}`,
            country: 'Germany',
            lat: 48.0 + (s % 4) * 1.1,
            lon: 8.0 + Math.floor(s / 4) * 1.6,
            coords: sVec,
          }),
        );
      }
    }
    // Peripheral regional Tier-1 corroborator at (62.0, 20.0) shifted 0.045 on PC0/PC1 so D_M^2 >> 18 vs tight core
    const periphVec = baseVec.map((v, k) => (k === 0 ? v + 0.032 : k === 1 ? v - 0.032 : v));
    for (let j = 0; j < 3; j++) {
      mahaInputs.push(
        mk(`periph_t1_${j}`, {
          site: 'PeriphCorrob',
          country: 'Finland',
          lat: 62.0,
          lon: 20.0,
          coords: periphVec,
        }),
      );
    }
    // Candidate Tier-3 singleton at (69.5, 24.0): ~856 km from PeriphCorrob (> 600 km default, <= 1200 km opt-in), d_25 = 0.010
    const candVec = periphVec.map((v, k) => (k === 2 ? v + 0.010 : v));
    mahaInputs.push(
      mk('periph_t3_cand', {
        site: 'ArcticEdge',
        country: 'Norway',
        lat: 69.5,
        lon: 24.0,
        coords: candVec,
      }),
    );

    const distKm = pool.haversineDistanceKm(62.0, 20.0, 69.5, 24.0);
    assert.ok(distKm > 600 && distKm < 1200, `Expected corroborator distance in (600, 1200) km, got ${distKm}`);

    const mahaDefault600 = pool.compileSiteStratumPools(mahaInputs, {
      tier3MinGapKm: 0,
      tier3LocalCorroborationD25: 0.050,
    });
    const mahaExpanded1200 = pool.compileSiteStratumPools(mahaInputs, {
      tier3MinGapKm: 0,
      tier3LocalCorroborationD25: 0.050,
      localCorroborationMaxKm: 1200,
    });
    assert.equal(
      mahaDefault600.siteAnchors.filter(a => a.site === 'ArcticEdge' && !a.excludeFromKde).length,
      0,
      'Default 600 km localCorroborationMaxKm must quarantine an ~856 km peripheral high-D_M^2 Tier-3 candidate',
    );
    assert.equal(
      mahaExpanded1200.siteAnchors.filter(a => a.site === 'ArcticEdge' && !a.excludeFromKde).length,
      1,
      'localCorroborationMaxKm=1200 must admit the ~856 km locally corroborated peripheral Tier-3 candidate',
    );

    // (d) Co-located mixed-coverage isolation (CRS2-CODE-01 / DOM-03):
    //     When allowTier2CoverageInTier1Pools=false, 35k-SNP burials must NEVER shatter a >=50k Tier-1 spatial cluster,
    //     split its temporal window, shift its MAD cutoff, or inflate stats.tier1EligibleBurials.
    const mixedInputs = [
      // Spatial-chain reproducer: 3x 200k at 0.0 / 0.5 / 0.9 km (maxSiteRadiusKm=1.0) + 1x 35k at -0.2 km
      mk('sp_h1', { site: 'SpatChain', lat: 60.0, lon: 22.0, coords: baseVec }),
      mk('sp_h2', { site: 'SpatChain', lat: 60.0045, lon: 22.0, coords: baseVec }),
      mk('sp_h3', { site: 'SpatChain', lat: 60.0081, lon: 22.0, coords: baseVec }),
      mk('sp_l1', { site: 'SpatChain', lat: 59.9982, lon: 22.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      // Temporal-window & MAD-shift reproducer: 3x 200k at [1100,1200,1290] CE with PC0=[0,0.006,0.012] + 4x 35k at 1050 CE PC0=0
      mk('mad_h1', { site: 'MadSite', lat: 61.0, lon: 23.0, dateMeanCe: 1100, cal14cMinCe: 1050, cal14cMaxCe: 1150, coords: baseVec }),
      mk('mad_h2', { site: 'MadSite', lat: 61.0, lon: 23.0, dateMeanCe: 1200, cal14cMinCe: 1150, cal14cMaxCe: 1250, coords: baseVec.map((v, k) => (k === 0 ? v + 0.006 : v)) }),
      mk('mad_h3', { site: 'MadSite', lat: 61.0, lon: 23.0, dateMeanCe: 1290, cal14cMinCe: 1240, cal14cMaxCe: 1340, coords: baseVec.map((v, k) => (k === 0 ? v + 0.012 : v)) }),
      ...[0, 1, 2, 3].map(j =>
        mk(`mad_l${j}`, { site: 'MadSite', lat: 61.0, lon: 23.0, dateMeanCe: 1050, cal14cMinCe: 1000, cal14cMaxCe: 1100, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      ),
    ];
    const mixedIsolated = pool.compileSiteStratumPools(mixedInputs, {
      maxSiteRadiusKm: 1.0,
      tier2MinSnps: 30_000,
      tier3MinSnps: 30_000,
      tier3MinGapKm: 0,
      allowTier2CoverageInTier2Pairs: true,
      allowTier2CoverageInTier3GapFill: true,
    });
    assert.equal(mixedIsolated.stats.tier1EligibleBurials, 6, 'tier1EligibleBurials must count strictly !lowCoverageFlag burials (6, not 11)');
    assert.equal(mixedIsolated.stats.tier1ActiveAnchors, 2, 'Both >=50k Tier-1 pools (SpatChain + MadSite) must survive untouched');
    assert.equal(mixedIsolated.stats.tier2ActiveAnchors, 0, 'Co-located 35k burials at MadSite must NEVER emit a duplicate Tier-2 anchor over Pass-1 Tier-1');
    assert.equal(
      mixedIsolated.siteAnchors.filter(a => a.site === 'MadSite' && !a.excludeFromKde).length,
      1,
      'MadSite must have strictly 1 active anchor (no duplicate Pass-2 Tier-2 anchor)',
    );
    assert.equal(
      mixedIsolated.burials.find(b => b.id === 'mad_h3')?.localTrimOutlier,
      false,
      '200k-SNP mad_h3 must NOT be falsely MAD-trimmed by co-located 35k-SNP burials',
    );

    // (d2) Co-located >=100k Tier-2 pair + 2x 35k burial survival & uniqueness (CRS3-CODE-01 / CRS-CODE-01) AND
    //      3+2 high-coverage subStratumSpanYears split invariance with a distant 35k burial (CRS3-CODE-02 / DOM-R3-02)
    const pairMixedInputs = [
      // Ref Tier-1 at (60.0, 22.0)
      ...[0, 1, 2].map(j => mk(`pm_ref_${j}`, { site: 'RefT1', lat: 60.0, lon: 22.0, coords: baseVec })),
      // NearPair (2x 200k within default 60 km gap of RefT1 + 2x 35k co-located burials)
      mk('pm_p1', { site: 'NearPair', lat: 60.35, lon: 22.35, coords: baseVec }),
      mk('pm_p2', { site: 'NearPair', lat: 60.358, lon: 22.35, coords: baseVec }),
      mk('pm_l1', { site: 'NearPair', lat: 60.348, lon: 22.35, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      mk('pm_l2', { site: 'NearPair', lat: 60.352, lon: 22.35, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      // 3+2 high-coverage temporal sub-stratum site at (62.0, 24.0)
      mk('sub_e0', { site: 'Sub32', lat: 62.0, lon: 24.0, dateMeanCe: 1000, cal14cMinCe: 960, cal14cMaxCe: 1040, coords: baseVec }),
      mk('sub_e1', { site: 'Sub32', lat: 62.0, lon: 24.0, dateMeanCe: 1005, cal14cMinCe: 965, cal14cMaxCe: 1045, coords: baseVec }),
      mk('sub_e2', { site: 'Sub32', lat: 62.0, lon: 24.0, dateMeanCe: 1010, cal14cMinCe: 970, cal14cMaxCe: 1050, coords: baseVec }),
      mk('sub_l0', { site: 'Sub32', lat: 62.0, lon: 24.0, dateMeanCe: 1150, cal14cMinCe: 1110, cal14cMaxCe: 1190, coords: baseVec }),
      mk('sub_l1', { site: 'Sub32', lat: 62.0, lon: 24.0, dateMeanCe: 1155, cal14cMinCe: 1115, cal14cMaxCe: 1195, coords: baseVec }),
      // Unrelated distant 35k burial in Spain in same medieval|europe cell
      mk('far_low', { site: 'FarSpain', country: 'Spain', lat: 40.0, lon: -4.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
    ];
    for (const opts of [
      { maxSiteRadiusKm: 1.0, subStratumSpanYears: 100, tier2MinSnps: 30_000, tier3MinSnps: 200_000, allowTier2CoverageInTier2Pairs: true },
      { maxSiteRadiusKm: 1.0, subStratumSpanYears: 100, tier2MinSnps: 100_000, tier3MinSnps: 30_000, allowTier2CoverageInTier3GapFill: true },
    ]) {
      const r = pool.compileSiteStratumPools(pairMixedInputs, opts);
      assert.equal(
        r.siteAnchors.filter(a => a.site === 'NearPair' && !a.excludeFromKde).length,
        1,
        'NearPair must emit strictly 1 active Tier-2 anchor (no duplicate Pass-2 Tier-2 anchor from co-located 35k burials)',
      );
      assert.equal(
        r.siteAnchors.filter(a => a.site === 'NearPair' && a.anchorTier === 'tier2_concordant_pair' && !a.excludeFromKde).length,
        1,
        'Co-located >=100k Tier-2 pair must survive untouched alongside 2x 35k burials (even within default 60 km gap)',
      );
      const sub32 = r.siteAnchors.filter(a => a.site === 'Sub32' && !a.excludeFromKde);
      assert.equal(sub32.length, 2, '3+2 high-coverage subStratumSpanYears=100 split must stay invariant despite distant 35k burial in cell');
      assert.equal(sub32.filter(a => a.anchorTier === 'tier1_site_pool').length, 1);
      assert.equal(sub32.filter(a => a.anchorTier === 'tier2_concordant_pair').length, 1);
    }

    // (d3) Cross-pass Q-06 direct-edge kinship pruning (> maxSiteRadiusKm=1.0 km so overlapsPass1 cannot mask it,
    //      degree=2.5 pruned vs degree=3.0 kept), SkewSite/OutSkew member-date-span overlapsPass1 with subStratumSpanYears=100,
    //      and 3+3 low-cov subStratumSpanYears=100 splitting (CRS-CODE-01/02)
    const crossKinInputs = [
      // Pass-1 Tier-1 at (60.0, 22.0); CemB at (60.015, 22.0) is 1.67 km > maxSiteRadiusKm=1.0 km so ONLY cross-pass kinship acts
      mk('ck_h1', { site: 'CemA', lat: 60.0, lon: 22.0, coords: baseVec, kinshipEdges: [{ targetId: 'ck_l1', degree: 2.5 }] }),
      mk('ck_h2', { site: 'CemA', lat: 60.0, lon: 22.0, coords: baseVec }),
      mk('ck_h3', { site: 'CemA', lat: 60.0, lon: 22.0, coords: baseVec }),
      mk('ck_l1', { site: 'CemB', lat: 60.015, lon: 22.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec, kinshipEdges: [{ targetId: 'ck_h1', degree: 2.5 }] }),
      mk('ck_l2', { site: 'CemB', lat: 60.016, lon: 22.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      // CemC at (60.035, 22.0) with degree=3.0 (> 2.5) must NOT be kin-pruned and must form a Tier-2 pair
      mk('ck_k1', { site: 'CemC', lat: 60.035, lon: 22.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec, kinshipEdges: [{ targetId: 'ck_h2', degree: 3.0 }] }),
      mk('ck_k2', { site: 'CemC', lat: 60.036, lon: 22.0, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
    ];
    const crossKinRes = pool.compileSiteStratumPools(crossKinInputs, {
      maxSiteRadiusKm: 1.0,
      tier2MinSnps: 30_000,
      tier3MinSnps: 200_000,
      allowTier2CoverageInTier2Pairs: true,
    });
    const ckL1 = crossKinRes.burials.find(b => b.id === 'ck_l1');
    assert.equal(ckL1?.kinPrunedFromAnchor, true, 'Cross-pass degree=2.5 kin ck_l1 beyond 1 km must be kin-pruned');
    assert.ok(ckL1?.exclusionReasons.includes('kin_pruned_direct'), 'ck_l1 must record kin_pruned_direct');
    assert.equal(crossKinRes.stats.kinPrunedBurials, 1, 'Exactly 1 burial (ck_l1) must be kin-pruned');
    assert.equal(crossKinRes.siteAnchors.filter(a => a.site === 'CemB' && !a.excludeFromKde).length, 0, 'CemB must not form Tier-2 after ck_l1 is pruned');
    assert.equal(crossKinRes.siteAnchors.filter(a => a.site === 'CemC' && a.anchorTier === 'tier2_concordant_pair' && !a.excludeFromKde).length, 1, 'CemC with degree=3.0 must remain active Tier-2');

    const outVec = baseVec.map((v, k) => (k === 0 ? v + 0.14 : v));
    const skewAndLowSubInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j => mk(`sc_ref_${s}_${j}`, { site: `ScRef_${s}`, lat: 60.0 + s * 0.5, lon: 22.0 + s * 0.5, coords: baseVec })),
      ),
      // SkewSite: Pass-1 T1 members [1000, 1195, 1195] (mean 1130) + 2x 35k at 1000 CE must stay 1 anchor under subStratumSpanYears=100
      mk('sk_h0', { site: 'SkewSite', lat: 60.7, lon: 22.7, dateMeanCe: 1000, cal14cMinCe: 970, cal14cMaxCe: 1030, coords: baseVec }),
      mk('sk_h1', { site: 'SkewSite', lat: 60.7, lon: 22.7, dateMeanCe: 1195, cal14cMinCe: 1165, cal14cMaxCe: 1225, coords: baseVec }),
      mk('sk_h2', { site: 'SkewSite', lat: 60.7, lon: 22.7, dateMeanCe: 1195, cal14cMinCe: 1165, cal14cMaxCe: 1225, coords: baseVec }),
      mk('sk_l0', { site: 'SkewSite', lat: 60.7, lon: 22.7, dateMeanCe: 1000, cal14cMinCe: 970, cal14cMaxCe: 1030, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      mk('sk_l1', { site: 'SkewSite', lat: 60.7, lon: 22.7, dateMeanCe: 1000, cal14cMinCe: 970, cal14cMaxCe: 1030, snpCount: 35_000, alphaLsq: 0.987, coords: baseVec }),
      // LowSub: 3+3 low-cov burials at [1000,1005,1010] and [1150,1155,1160] CE must split into 2 separated Tier-2 anchors
      mk('ls_e0', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1000, cal14cMinCe: 970, cal14cMaxCe: 1030, snpCount: 39_000, alphaLsq: 0.987, coords: baseVec }),
      mk('ls_e1', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1005, cal14cMinCe: 975, cal14cMaxCe: 1035, snpCount: 37_000, alphaLsq: 0.987, coords: baseVec }),
      mk('ls_e2', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1010, cal14cMinCe: 980, cal14cMaxCe: 1040, snpCount: 34_000, alphaLsq: 0.987, coords: baseVec }),
      mk('ls_l0', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1150, cal14cMinCe: 1120, cal14cMaxCe: 1180, snpCount: 38_000, alphaLsq: 0.987, coords: baseVec }),
      mk('ls_l1', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1155, cal14cMinCe: 1125, cal14cMaxCe: 1185, snpCount: 36_000, alphaLsq: 0.987, coords: baseVec }),
      mk('ls_l2', { site: 'LowSub', lat: 61.5, lon: 23.5, dateMeanCe: 1160, cal14cMinCe: 1130, cal14cMaxCe: 1190, snpCount: 34_000, alphaLsq: 0.987, coords: baseVec }),
    ];
    const skewRes = pool.compileSiteStratumPools(skewAndLowSubInputs, {
      maxSiteRadiusKm: 1.0,
      subStratumSpanYears: 100,
      tier2MinSnps: 30_000,
      tier3MinSnps: 200_000,
      allowTier2CoverageInTier2Pairs: true,
    });
    assert.equal(skewRes.siteAnchors.filter(a => a.site === 'SkewSite' && !a.excludeFromKde).length, 1, 'SkewSite must not emit a duplicate Pass-2 Tier-2 anchor at 1000 CE');
    const lowSubAnchors = skewRes.siteAnchors.filter(a => a.site === 'LowSub' && a.anchorTier === 'tier2_concordant_pair' && !a.excludeFromKde);
    assert.equal(lowSubAnchors.length, 2, '3+3 low-cov multi-century LowSub must split cleanly into 2 separated Tier-2 anchors');

    // OutSkew isolated in a sparse cell with strictly 2 Tier-1 refs (activeT1.length === 2 < 3 -> exercises Stage 5C activeT12):
    // discordant Pass-1 T2 pair [1000, 1195] (mean 1098) + 2x 35k at 995 CE must emit only 1 (quarantined) anchor, never 2 self-corroborating anchors
    const outSkewSparseInputs = [
      ...[0, 1].flatMap(s =>
        [0, 1, 2].map(j => mk(`os_ref_${s}_${j}`, { site: `ScRef_${s}`, lat: 60.0 + s * 0.5, lon: 22.0 + s * 0.5, coords: baseVec })),
      ),
      mk('sc_out_h1', { site: 'OutSkew', lat: 61.0, lon: 23.0, dateMeanCe: 1000, cal14cMinCe: 970, cal14cMaxCe: 1030, coords: outVec }),
      mk('sc_out_h2', { site: 'OutSkew', lat: 61.0, lon: 23.0, dateMeanCe: 1195, cal14cMinCe: 1165, cal14cMaxCe: 1225, coords: outVec }),
      mk('sc_out_l1', { site: 'OutSkew', lat: 61.0, lon: 23.0, dateMeanCe: 995, cal14cMinCe: 965, cal14cMaxCe: 1025, snpCount: 35_000, alphaLsq: 0.987, coords: outVec }),
      mk('sc_out_l2', { site: 'OutSkew', lat: 61.0, lon: 23.0, dateMeanCe: 995, cal14cMinCe: 965, cal14cMaxCe: 1025, snpCount: 35_000, alphaLsq: 0.987, coords: outVec }),
    ];
    const outSkewRes = pool.compileSiteStratumPools(outSkewSparseInputs, {
      maxSiteRadiusKm: 1.0,
      subStratumSpanYears: 100,
      tier2MinSnps: 30_000,
      tier3MinSnps: 200_000,
      allowTier2CoverageInTier2Pairs: true,
    });
    assert.equal(outSkewRes.stats.tier1ActiveAnchors, 2, 'Sparse OutSkew fixture must have strictly 2 active Tier-1 anchors (<3)');
    assert.equal(outSkewRes.siteAnchors.filter(a => a.site === 'OutSkew').length, 1, 'OutSkew must emit strictly 1 anchor (no Pass-2 duplicate)');
    assert.equal(outSkewRes.siteAnchors.filter(a => a.site === 'OutSkew' && !a.excludeFromKde).length, 0, 'OutSkew 35k burials at 995 CE must not duplicate/self-corroborate the discordant Pass-1 pair');

    // (e) Automatic Stage 1 DIASPORA_ENCLAVE_LABEL_RE quarantine + Romania/Romanian/Roman non-false-positive boundary
    const enclaveInputs = [
      ...[0, 1, 2].map(j =>
        mk(`erfurt_j${j}`, {
          country: 'Germany',
          site: 'Erfurt (Ackerhof)',
          groupId: `Germany_Medieval_Jewish-highEastEU_i${j}`,
          display: `Germany Erfurt Jewish ${j}`,
          lat: 50.98,
          lon: 11.03,
        }),
      ),
      ...[0, 1, 2].map(j =>
        mk(`romani_j${j}`, {
          country: 'Hungary',
          site: 'RomaniSite',
          groupId: `Hungary_Medieval_Romani_${j}`,
          display: `Hungary Romani ${j}`,
          lat: 47.5,
          lon: 19.0,
        }),
      ),
      ...[0, 1, 2].map(j =>
        mk(`romania_ok${j}`, {
          country: 'Romania',
          site: 'Bucharest',
          groupId: `Romania_Medieval_Romanian_Roman_${j}`,
          display: `Romania Romanian Roman ${j}`,
          lat: 44.43,
          lon: 26.1,
        }),
      ),
    ];
    const enclaveRes = pool.compileSiteStratumPools(enclaveInputs, { tier3MinGapKm: 0 });
    assert.equal(
      enclaveRes.siteAnchors.filter(a => a.site.includes('Erfurt') || a.site === 'RomaniSite').length,
      0,
      'Unlabeled Jewish and Romani enclave sites must be automatically quarantined in Stage 1',
    );
    assert.equal(
      enclaveRes.siteAnchors.filter(a => a.country === 'Romania' && a.anchorTier === 'tier1_site_pool' && !a.excludeFromKde).length,
      1,
      'Romania/Romanian/Roman must NEVER be falsely quarantined by DIASPORA_ENCLAVE_LABEL_RE',
    );
  });

  it('enforces v4.5.0 opt-in allowTier3SubStratumSplit with mutation-resistant Tier-1/Tier-2, two-pass isolation, SNP-sort, and Stage 5D/5E zero-anomaly guards', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const baseVec = makeVec25(0.08);
    const nearVec = baseVec.map((v, k) => (k === 1 ? v + 0.012 : v));
    const pairFailVec = baseVec.map((v, k) => (k === 2 ? v + 0.070 : v));
    const upgmaInDiscordantVec = baseVec.map((v, k) => (k === 0 ? v + 0.072 : v));
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'migration',
      worldScope: 'europe',
      country: 'Germany',
      site: 'MultiCenturyCem',
      groupId: `Germany_Mig_${id}`,
      lat: 48.6,
      lon: 12.2,
      dateMeanCe: 460,
      cal14cMinCe: 420,
      cal14cMaxCe: 500,
      coords: baseVec,
      snpCount: 220_000,
      alphaLsq: 0.996,
      contaminationPct: 0.8,
      cultureTag: 'unspecified',
      ...overrides,
    });

    const inputs = [
      // Regional reference Tier-1 site so Tier-3 concordance passes
      ...[0, 1, 2].map(j =>
        mk(`ref_${j}`, { site: 'RefSite', lat: 49.5, lon: 12.8, dateMeanCe: 540, cal14cMinCe: 500, cal14cMaxCe: 580, coords: nearVec }),
      ),
      // Multi-century 3+1 site: 3 burials at 460-470 CE + 1 concordant burial at 620 CE (>100 yr apart)
      ...[0, 1, 2].map(j => mk(`mc_e_${j}`, { dateMeanCe: 460 + j * 5, cal14cMinCe: 420, cal14cMaxCe: 500 })),
      mk('mc_l_ok', { dateMeanCe: 620, cal14cMinCe: 580, cal14cMaxCe: 660, coords: nearVec }),
      // 3-burial Tier-1 pool spanning 150 yr ([450, 455, 600] -> subParts [[450,455],[600]], gap 147 > 100; only unsplitFormsT1 keeps it intact!)
      mk('keep_t1_0', { site: 'KeepT1', lat: 48.0, lon: 11.0, dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480 }),
      mk('keep_t1_1', { site: 'KeepT1', lat: 48.0, lon: 11.0, dateMeanCe: 455, cal14cMinCe: 425, cal14cMaxCe: 485 }),
      mk('keep_t1_2', { site: 'KeepT1', lat: 48.0, lon: 11.0, dateMeanCe: 600, cal14cMinCe: 570, cal14cMaxCe: 630 }),
      // 2-burial Tier-2 pair spanning 150 yr ([450, 600] -> kept intact as Tier-2 by unsplitFormsT2)
      mk('keep_t2_0', { site: 'KeepT2', lat: 47.4, lon: 10.6, dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480 }),
      mk('keep_t2_1', { site: 'KeepT2', lat: 47.4, lon: 10.6, dateMeanCe: 600, cal14cMinCe: 570, cal14cMaxCe: 630 }),
      // 2-burial non-Tier-2 pair (d_25=0.070 in (0.065, 0.075] pairwise, 0.035 from local refs, spanning 150 yr -> proves minSplitClusterLen === 2!)
      mk('split2_0', { site: 'Split2NonT2', lat: 47.6, lon: 10.1, dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480, coords: baseVec.map((v, d) => (d === 0 ? v + 0.035 : v)) }),
      mk('split2_1', { site: 'Split2NonT2', lat: 47.6, lon: 10.1, dateMeanCe: 600, cal14cMinCe: 570, cal14cMaxCe: 630, coords: baseVec.map((v, d) => (d === 0 ? v - 0.035 : v)) }),
      // 3-burial kinship-reduced Tier-2 site ([450, 455(kin->450), 600] -> unsplit MIS forms T2 [450,600], split would yield two T3s; only unsplitFormsT2 keeps T2!)
      mk('keep_t2kin_0', { site: 'KeepT2Kin', lat: 47.1, lon: 11.4, dateMeanCe: 450, cal14cMinCe: 420, cal14cMaxCe: 480, snpCount: 220_000 }),
      mk('keep_t2kin_1', {
        site: 'KeepT2Kin',
        lat: 47.1,
        lon: 11.4,
        dateMeanCe: 455,
        cal14cMinCe: 425,
        cal14cMaxCe: 485,
        snpCount: 180_000,
        kinshipEdges: [{ targetId: 'keep_t2kin_0', degree: 1 }],
      }),
      mk('keep_t2kin_2', { site: 'KeepT2Kin', lat: 47.1, lon: 11.4, dateMeanCe: 600, cal14cMinCe: 570, cal14cMaxCe: 630, snpCount: 200_000 }),
      // 3-burial 2+1 split site (2 baseVec @ 460-465 + 1 nearVec @ 620 -> proves minSplitClusterLen === 3!)
      mk('split3_0', { site: 'Split3', lat: 49.0, lon: 11.2, dateMeanCe: 460, cal14cMinCe: 430, cal14cMaxCe: 490 }),
      mk('split3_1', { site: 'Split3', lat: 49.0, lon: 11.2, dateMeanCe: 465, cal14cMinCe: 435, cal14cMaxCe: 495 }),
      mk('split3_2', { site: 'Split3', lat: 49.0, lon: 11.2, dateMeanCe: 620, cal14cMinCe: 590, cal14cMaxCe: 650, coords: nearVec }),
      // Multi-century 3+1 site with UPGMA-internal (d_25=0.072 <= 0.075) discordant traveler released by split -> Stage 5D quarantines it!
      ...[0, 1, 2].map(j =>
        mk(`trav_e_${j}`, { site: 'TravCem', lat: 47.8, lon: 12.9, dateMeanCe: 460 + j * 5, cal14cMinCe: 420, cal14cMaxCe: 500 }),
      ),
      mk('trav_l_bad', { site: 'TravCem', lat: 47.8, lon: 12.9, dateMeanCe: 620, cal14cMinCe: 580, cal14cMaxCe: 660, coords: upgmaInDiscordantVec }),
      // SNP-descending sort parity site: [430@100k, 490@300k] (cost 60^2+10^2=3700 < 70^2=4900; d_25=0.070 > 0.065 pair max) + [550,555,560] -> highest-SNP is 490 (555-490=65 <= 100 -> must NOT split, keeping n=4 intact!)
      mk('snpsort_lo', { site: 'SnpSortCem', lat: 50.1, lon: 10.2, dateMeanCe: 430, cal14cMinCe: 400, cal14cMaxCe: 460, snpCount: 100_000, coords: baseVec }),
      mk('snpsort_hi', { site: 'SnpSortCem', lat: 50.1, lon: 10.2, dateMeanCe: 490, cal14cMinCe: 460, cal14cMaxCe: 520, snpCount: 300_000, coords: pairFailVec }),
      ...[0, 1, 2].map(j =>
        mk(`snpsort_t1_${j}`, { site: 'SnpSortCem', lat: 50.1, lon: 10.2, dateMeanCe: 550 + j * 5, cal14cMinCe: 520, cal14cMaxCe: 580, coords: baseVec }),
      ),
    ];

    const baseOpts = {
      enableThreeTier: true,
      maxSiteRadiusKm: 1.0,
      maxTemporalSpanYears: 200,
      subStratumSpanYears: 100,
      mixedCemeteryCut25d: 0.075,
      tier2MaxPairwiseDistance25d: 0.065,
      tier2MinSnps: 50_000,
      tier3MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowDistinctTemporalStrataAtSameSite: true,
    };
    const offRes = pool.compileSiteStratumPools(inputs, baseOpts);
    const onRes = pool.compileSiteStratumPools(inputs, { ...baseOpts, allowTier3SubStratumSplit: true });
    assertDeepFrozenNoNegZero(onRes, 'v450SubStratumSplit');

    assert.equal(offRes.siteAnchors.filter(a => a.site === 'MultiCenturyCem' && !a.excludeFromKde).length, 1, 'Default off keeps 3+1 unsplit');
    const mcOn = onRes.siteAnchors.filter(a => a.site === 'MultiCenturyCem' && !a.excludeFromKde);
    assert.equal(mcOn.length, 2, 'allowTier3SubStratumSplit=true resolves intact Tier-1 (465 CE) + century-distinct Tier-3 (620 CE)');
    assert.equal(mcOn.filter(a => a.anchorTier === 'tier1_site_pool').length, 1);
    assert.equal(mcOn.filter(a => a.anchorTier === 'tier3_regional_concordant_fill').length, 1);

    const kt1 = onRes.siteAnchors.filter(a => a.site === 'KeepT1' && !a.excludeFromKde);
    assert.equal(kt1.length, 1, 'KeepT1 must emit exactly 1 active anchor (never split into T2 + T3)');
    assert.equal(kt1[0].anchorTier, 'tier1_site_pool');

    const kt2 = onRes.siteAnchors.filter(a => a.site === 'KeepT2' && !a.excludeFromKde);
    assert.equal(kt2.length, 1, 'KeepT2 (n=2) must emit exactly 1 active Tier-2 anchor');
    assert.equal(kt2[0].anchorTier, 'tier2_concordant_pair');

    const sp2Off = offRes.siteAnchors.filter(a => a.site === 'Split2NonT2' && !a.excludeFromKde);
    const sp2On = onRes.siteAnchors.filter(a => a.site === 'Split2NonT2' && !a.excludeFromKde);
    assert.equal(sp2Off.length, 1, 'Split2NonT2 stays 1 Tier-3 anchor when allowTier3SubStratumSplit=false');
    assert.equal(sp2On.length, 2, 'Split2NonT2 (n=2, d_25=0.070 > 0.065, >100 yr apart) must split into 2 Tier-3 anchors under minSplitClusterLen=2');
    assert.equal(sp2On.every(a => a.anchorTier === 'tier3_regional_concordant_fill'), true);

    const kt2Kin = onRes.siteAnchors.filter(a => a.site === 'KeepT2Kin' && !a.excludeFromKde);
    assert.equal(kt2Kin.length, 1, 'KeepT2Kin (n=3 kinship-reduced Tier-2) must stay intact as 1 Tier-2 anchor');
    assert.equal(kt2Kin[0].anchorTier, 'tier2_concordant_pair');

    const sp3 = onRes.siteAnchors.filter(a => a.site === 'Split3' && !a.excludeFromKde);
    assert.equal(sp3.length, 2, 'Split3 (n=3 2+1) must resolve 1 Tier-2 + 1 Tier-3 anchor');
    assert.equal(sp3.filter(a => a.anchorTier === 'tier2_concordant_pair').length, 1);
    assert.equal(sp3.filter(a => a.anchorTier === 'tier3_regional_concordant_fill').length, 1);

    const travActive = onRes.siteAnchors.filter(a => a.site === 'TravCem' && !a.excludeFromKde);
    assert.equal(travActive.length, 1, 'TravCem must retain its intact early Tier-1 anchor');
    assert.equal(travActive[0].anchorTier, 'tier1_site_pool');
    const travBadBurial = onRes.burials.find(b => b.id === 'trav_l_bad');
    assert.equal(travBadBurial?.excludeFromKde, true, 'Discordant second-century traveler must remain quarantined');
    assert.equal(travBadBurial?.localTrimOutlier, false, 'Released UPGMA-internal traveler must be quarantined by Stage 5D, not local MAD trim');
    const travBadAnchor = onRes.siteAnchors.find(a => a.site === 'TravCem' && a.memberIds.includes('trav_l_bad'));
    assert.equal(travBadAnchor?.quarantineReason, 'tier3_k5_geodesic_discordant');

    const snpSortActive = onRes.siteAnchors.filter(a => a.site === 'SnpSortCem' && !a.excludeFromKde);
    assert.equal(snpSortActive.length, 1, 'SnpSortCem must sort t3Sp by snpCount descending (490 CE vs 555 CE = 65 <= 100 yr -> no false split)');
    assert.equal(snpSortActive[0].n, 4, 'Unsplit SnpSortCem must retain snpsort_lo inside the 4-burial Tier-1 pool (shrinking to n=3 proves a false split)');

    // Stage 5D compatibility guards: tier3MinGapKm > 0 OR allowDistinctTemporalStrataAtSameSite=false must disable
    // Tier-3 sub-stratum splitting before Stage 4 so mc_l_ok & split3_2 remain localTrimOutlier=true (never falsely split).
    const gap60Res = pool.compileSiteStratumPools(inputs, { ...baseOpts, tier3MinGapKm: 60, allowTier3SubStratumSplit: true });
    assert.equal(
      gap60Res.siteAnchors.filter(a => a.site === 'MultiCenturyCem' && !a.excludeFromKde).length,
      1,
      'allowTier3SubStratumSplit must stay inactive when tier3MinGapKm > 0',
    );
    assert.equal(
      gap60Res.burials.find(b => b.id === 'mc_l_ok')?.localTrimOutlier,
      true,
      'Under tier3MinGapKm=60, MultiCenturyCem must remain unsplit so mc_l_ok is MAD-trimmed rather than Stage-5D-dropped',
    );
    assert.equal(
      gap60Res.burials.find(b => b.id === 'split3_2')?.localTrimOutlier,
      true,
      'Under tier3MinGapKm=60, Split3 must remain unsplit so split3_2 is MAD-trimmed',
    );
    const noSameSiteRes = pool.compileSiteStratumPools(inputs, {
      ...baseOpts,
      allowDistinctTemporalStrataAtSameSite: false,
      allowTier3SubStratumSplit: true,
    });
    assert.equal(
      noSameSiteRes.burials.find(b => b.id === 'mc_l_ok')?.localTrimOutlier,
      true,
      'Under allowDistinctTemporalStrataAtSameSite=false, MultiCenturyCem must remain unsplit',
    );

    // Two-pass isolation parity: adding an unrelated distant 35k-SNP burial in the same (migration, europe) cell
    // must produce identical anchors under V450 two-pass options — including a boundary site whose Pass-1 split
    // Tier-3 burial (580 CE) is > 100 yr from the Tier-1 mean (444 CE) yet <= pa.maxDateMeanCe + 100 (500 + 100 = 600 CE),
    // exercising !pass1SplitTier3Ids.has(b.id).
    const boundaryPass1 = [
      mk('bp1_0', { site: 'BoundaryPass1Cem', lat: 50.8, lon: 11.8, dateMeanCe: 420, cal14cMinCe: 390, cal14cMaxCe: 450 }),
      mk('bp1_1', { site: 'BoundaryPass1Cem', lat: 50.8, lon: 11.8, dateMeanCe: 425, cal14cMinCe: 395, cal14cMaxCe: 455 }),
      mk('bp1_2', { site: 'BoundaryPass1Cem', lat: 50.8, lon: 11.8, dateMeanCe: 430, cal14cMinCe: 400, cal14cMaxCe: 460 }),
      mk('bp1_3', { site: 'BoundaryPass1Cem', lat: 50.8, lon: 11.8, dateMeanCe: 500, cal14cMinCe: 470, cal14cMaxCe: 530 }),
      mk('bp1_t3', { site: 'BoundaryPass1Cem', lat: 50.8, lon: 11.8, dateMeanCe: 580, cal14cMinCe: 550, cal14cMaxCe: 610, coords: nearVec }),
    ];
    const twoPassInputs = [...inputs, ...boundaryPass1];
    const twoPassOpts = {
      ...baseOpts,
      tier2MinSnps: 30_000,
      tier3MinSnps: 30_000,
      allowTier2CoverageInTier1Pools: false,
      allowTier2CoverageInTier2Pairs: true,
      allowTier2CoverageInTier3GapFill: true,
      allowTier3SubStratumSplit: true,
    };
    const withoutLowCov = pool.compileSiteStratumPools(twoPassInputs, twoPassOpts);
    const distant35k = mk('dist_35k', {
      site: 'DistantLowCov',
      lat: 52.5,
      lon: 13.4,
      dateMeanCe: 520,
      cal14cMinCe: 480,
      cal14cMaxCe: 560,
      snpCount: 35_000,
      alphaLsq: 0.990,
      coords: nearVec,
    });
    const withLowCov = pool.compileSiteStratumPools([...twoPassInputs, distant35k], twoPassOpts);
    const mcNoLow = withoutLowCov.siteAnchors.filter(a => a.site === 'MultiCenturyCem' && !a.excludeFromKde);
    const mcWithLow = withLowCov.siteAnchors.filter(a => a.site === 'MultiCenturyCem' && !a.excludeFromKde);
    assert.equal(mcNoLow.length, 2, 'Two-pass without 35k burial resolves MultiCenturyCem into T1 + T3');
    assert.equal(mcWithLow.length, 2, 'Adding a distant 35k-SNP burial must preserve MultiCenturyCem T1 + T3 identically');
    assert.deepEqual(
      mcWithLow.map(a => [a.anchorTier, a.n, a.dateMeanCe]),
      mcNoLow.map(a => [a.anchorTier, a.n, a.dateMeanCe]),
    );
    const bpNoLow = withoutLowCov.siteAnchors.filter(a => a.site === 'BoundaryPass1Cem' && !a.excludeFromKde);
    const bpWithLow = withLowCov.siteAnchors.filter(a => a.site === 'BoundaryPass1Cem' && !a.excludeFromKde);
    assert.deepEqual(
      bpNoLow.map(a => [a.anchorTier, a.n, a.dateMeanCe]),
      [
        ['tier1_site_pool', 4, 444],
        ['tier3_regional_concordant_fill', 1, 580],
      ],
    );
    assert.deepEqual(
      bpWithLow.map(a => [a.anchorTier, a.n, a.dateMeanCe]),
      bpNoLow.map(a => [a.anchorTier, a.n, a.dateMeanCe]),
      'pass1SplitTier3Ids must preserve Pass-1 split Tier-3 boundary site (580 CE <= 500 + 100) identically in two-pass mode',
    );
  });

  it('v4.6.0 allowPooledLowCoverageTier1 rescues clean n>=3 same-site same-century 15k-30k pools (>=60k sum, MAD<=0.012) with zero single-burial noise', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const baseVec = Array.from({ length: 25 }, (_, d) => (d === 0 ? 0.02 : d === 1 ? -0.01 : 0));
    const nearVec = (delta0, delta1 = 0) => baseVec.map((v, d) => (d === 0 ? v + delta0 : d === 1 ? v + delta1 : v));
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'medieval',
      worldScope: 'south_asia',
      country: 'India',
      site: 'CleanLowCovSite',
      groupId: `India_Med_${id}`,
      lat: 26.8,
      lon: 75.8,
      dateMeanCe: 1120,
      cal14cMinCe: 1080,
      cal14cMaxCe: 1160,
      snpCount: 22_000,
      alphaLsq: 0.965,
      coords: baseVec,
      ...overrides,
    });

    const refs = [
      mk('ref_a0', { site: 'RefA', lat: 25.2, lon: 74.0, snpCount: 180_000, alphaLsq: 0.996 }),
      mk('ref_a1', { site: 'RefA', lat: 25.2, lon: 74.0, snpCount: 190_000, alphaLsq: 0.997, coords: nearVec(0.002) }),
      mk('ref_a2', { site: 'RefA', lat: 25.2, lon: 74.0, snpCount: 170_000, alphaLsq: 0.996, coords: nearVec(-0.002) }),
      mk('ref_b0', { site: 'RefB', lat: 28.0, lon: 77.2, snpCount: 180_000, alphaLsq: 0.996, coords: nearVec(0.003) }),
      mk('ref_b1', { site: 'RefB', lat: 28.0, lon: 77.2, snpCount: 175_000, alphaLsq: 0.996, coords: nearVec(0.001) }),
      mk('ref_b2', { site: 'RefB', lat: 28.0, lon: 77.2, snpCount: 185_000, alphaLsq: 0.997, coords: nearVec(0.004) }),
    ];

    const qualifyingOnly = [
      ...refs,
      mk('ok_0', { coords: nearVec(0.001) }),
      mk('ok_1', { dateMeanCe: 1150, cal14cMinCe: 1110, cal14cMaxCe: 1190, coords: nearVec(-0.001) }),
      mk('ok_2', { dateMeanCe: 1195, cal14cMinCe: 1155, cal14cMaxCe: 1235, coords: nearVec(0.002) }),
      mk('mix_hi', { site: 'MixedPromoteSite', lat: 27.5, lon: 73.0, snpCount: 35_000, alphaLsq: 0.990 }),
      mk('mix_lo0', { site: 'MixedPromoteSite', lat: 27.5, lon: 73.0, snpCount: 22_000, coords: nearVec(0.001) }),
      mk('mix_lo1', { site: 'MixedPromoteSite', lat: 27.5, lon: 73.0, snpCount: 22_000, coords: nearVec(-0.001) }),
      mk('t2p_hi0', { site: 'Tier2PromoteSite', lat: 26.0, lon: 73.5, snpCount: 65_000, alphaLsq: 0.994 }),
      mk('t2p_hi1', { site: 'Tier2PromoteSite', lat: 26.0, lon: 73.5, snpCount: 62_000, alphaLsq: 0.994, coords: nearVec(0.002) }),
      mk('t2p_lo0', { site: 'Tier2PromoteSite', lat: 26.0, lon: 73.5, snpCount: 22_000, coords: nearVec(-0.001) }),
      // Named-culture Pass-1 Tier-1 + 3 co-located unspecified 22k burials must NOT duplicate Tier-1
      mk('ov_hi0', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: 'Regional_Med', snpCount: 140_000, alphaLsq: 0.996 }),
      mk('ov_hi1', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: 'Regional_Med', snpCount: 150_000, alphaLsq: 0.996, coords: nearVec(0.001) }),
      mk('ov_hi2', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: 'Regional_Med', snpCount: 145_000, alphaLsq: 0.996, coords: nearVec(-0.001) }),
    ];

    const unqualifiedLowCov = [
      // n=2 with sum >= 60k (40k + 25k = 65k) and alphaLsq=0.965 isolates Pass-3 n >= 3 independently of sumSnps
      mk('pair65_0', { site: 'PairSum65kSite', lat: 24.0, lon: 76.5, snpCount: 40_000, alphaLsq: 0.965 }),
      mk('pair65_1', { site: 'PairSum65kSite', lat: 24.0, lon: 76.5, snpCount: 25_000, coords: nearVec(0.001) }),
      mk('pair_0', { site: 'PairOnlySite', lat: 23.6, lon: 76.8, snpCount: 25_000 }),
      mk('pair_1', { site: 'PairOnlySite', lat: 23.6, lon: 76.8, snpCount: 25_000, coords: nearVec(0.001) }),
      mk('lowsum_0', { site: 'LowSumSite', lat: 23.0, lon: 78.0, snpCount: 18_000 }),
      mk('lowsum_1', { site: 'LowSumSite', lat: 23.0, lon: 78.0, snpCount: 18_000, coords: nearVec(0.001) }),
      mk('lowsum_2', { site: 'LowSumSite', lat: 23.0, lon: 78.0, snpCount: 18_000, coords: nearVec(-0.001) }),
      mk('mad_0', { site: 'HighMadSite', lat: 22.0, lon: 79.0, snpCount: 25_000, coords: baseVec.map((v, d) => (d === 0 ? v + 0.048 : v)) }),
      mk('mad_1', { site: 'HighMadSite', lat: 22.0, lon: 79.0, snpCount: 25_000, coords: baseVec.map((v, d) => (d === 1 ? v + 0.048 : v)) }),
      mk('mad_2', { site: 'HighMadSite', lat: 22.0, lon: 79.0, snpCount: 25_000, coords: baseVec.map((v, d) => (d === 2 ? v + 0.048 : v)) }),
      mk('asym_0', { site: 'HighAsymMadSite', lat: 22.3, lon: 79.3, snpCount: 25_000, coords: nearVec(0.0) }),
      mk('asym_1', { site: 'HighAsymMadSite', lat: 22.3, lon: 79.3, snpCount: 25_000, coords: nearVec(0.002) }),
      mk('asym_2', { site: 'HighAsymMadSite', lat: 22.3, lon: 79.3, snpCount: 25_000, coords: nearVec(0.026) }),
      mk('asym_3', { site: 'HighAsymMadSite', lat: 22.3, lon: 79.3, snpCount: 25_000, coords: nearVec(-0.026) }),
      // 130 yr span (> 100 yr pooledLowCovMaxTemporalSpanYears, <= 200 yr maxTemporalSpanYears)
      mk('span_0', { site: 'WideSpanSite', lat: 21.0, lon: 80.0, dateMeanCe: 1050, cal14cMinCe: 1010, cal14cMaxCe: 1090, snpCount: 25_000 }),
      mk('span_1', { site: 'WideSpanSite', lat: 21.0, lon: 80.0, dateMeanCe: 1110, cal14cMinCe: 1070, cal14cMaxCe: 1150, snpCount: 25_000 }),
      mk('span_2', { site: 'WideSpanSite', lat: 21.0, lon: 80.0, dateMeanCe: 1180, cal14cMinCe: 1140, cal14cMaxCe: 1220, snpCount: 25_000 }),
      // >1 km spatial separation (~2.2 km apart) isolates pooledLowCovMaxSiteRadiusKm = 1.0 under maxSiteRadiusKm = 10.0
      mk('far_0', { site: 'FarApartSite', lat: 24.50, lon: 75.0, snpCount: 25_000 }),
      mk('far_1', { site: 'FarApartSite', lat: 24.52, lon: 75.0, snpCount: 25_000, coords: nearVec(0.001) }),
      mk('far_2', { site: 'FarApartSite', lat: 24.54, lon: 75.0, snpCount: 25_000, coords: nearVec(-0.001) }),
      // alphaLsq < 0.94 hard reject
      mk('loalpha_0', { site: 'LowAlphaSite', lat: 20.5, lon: 77.5, snpCount: 25_000, alphaLsq: 0.91 }),
      mk('loalpha_1', { site: 'LowAlphaSite', lat: 20.5, lon: 77.5, snpCount: 25_000, alphaLsq: 0.91, coords: nearVec(0.001) }),
      mk('loalpha_2', { site: 'LowAlphaSite', lat: 20.5, lon: 77.5, snpCount: 25_000, alphaLsq: 0.91, coords: nearVec(-0.001) }),
      // snpCount < 15_000 hard reject
      mk('sub15k_0', { site: 'Sub15kSite', lat: 19.8, lon: 78.5, snpCount: 14_000, alphaLsq: 0.97 }),
      mk('sub15k_1', { site: 'Sub15kSite', lat: 19.8, lon: 78.5, snpCount: 14_000, alphaLsq: 0.97, coords: nearVec(0.001) }),
      mk('sub15k_2', { site: 'Sub15kSite', lat: 19.8, lon: 78.5, snpCount: 14_000, alphaLsq: 0.97, coords: nearVec(-0.001) }),
      // Clean isolated single low-coverage burial (n=1, isOutlier=false) must NEVER enter KDE
      mk('single_clean', { site: 'CleanSingletonSite', lat: 19.2, lon: 76.0, snpCount: 22_000, alphaLsq: 0.97 }),
      mk('kin_0', { site: 'KinDropSite', lat: 20.0, lon: 81.0, snpCount: 25_000, kinshipEdges: [{ targetId: 'kin_1', degree: 1.0 }] }),
      mk('kin_1', { site: 'KinDropSite', lat: 20.0, lon: 81.0, snpCount: 24_000, kinshipEdges: [{ targetId: 'kin_0', degree: 1.0 }] }),
      mk('kin_2', { site: 'KinDropSite', lat: 20.0, lon: 81.0, snpCount: 23_000 }),
      // Unspecified low-cov burials overlapping OverlapNamedT1Site
      mk('ov_lo0', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: null, snpCount: 22_000, coords: nearVec(0.002) }),
      mk('ov_lo1', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: null, snpCount: 22_000, coords: nearVec(-0.002) }),
      mk('ov_lo2', { site: 'OverlapNamedT1Site', lat: 27.1, lon: 76.2, cultureTag: null, snpCount: 22_000, coords: nearVec(0.0) }),
      mk('ok_traveler', { snpCount: 25_000, isOutlier: true, coords: nearVec(0.25) }),
    ];
    const inputs = [...qualifyingOnly, ...unqualifiedLowCov];

    const defRes = pool.compileSiteStratumPools(inputs, {
      enableThreeTier: true,
      tier2MinSnps: 30_000,
      tier3MinSnps: 30_000,
      allowTier2CoverageInTier2Pairs: true,
      allowTier2CoverageInTier3GapFill: true,
      tier3MinGapKm: 0,
    });
    assert.equal(defRes.burials.find(b => b.id === 'ok_0')?.rejected, true);
    assert.equal(defRes.siteAnchors.some(a => a.site === 'CleanLowCovSite' && !a.excludeFromKde), false);

    // Deliberately use maxSiteRadiusKm=10.0 and omit subStratumSpanYears so Pass 3's own 1.0 km / 100 yr guards are isolated
    const poolOpts = {
      enableThreeTier: true,
      maxSiteRadiusKm: 10.0,
      maxTemporalSpanYears: 200,
      tier2MinSnps: 30_000,
      tier3MinSnps: 30_000,
      allowTier2CoverageInTier1Pools: true,
      allowTier2CoverageInTier2Pairs: true,
      allowTier2CoverageInTier3GapFill: true,
      allowDistinctTemporalStrataAtSameSite: true,
      allowTier3SubStratumSplit: true,
      tier3MinGapKm: 0,
      calibrateDeepDivergenceScopes: true,
      allowPooledLowCoverageTier1: true,
    };
    const res = pool.compileSiteStratumPools(inputs, poolOpts);
    const resQualOnly = pool.compileSiteStratumPools(qualifyingOnly, poolOpts);
    const activeBySite = s => res.siteAnchors.filter(a => a.site === s && !a.excludeFromKde);
    assert.equal(activeBySite('CleanLowCovSite').length, 1);
    assert.equal(activeBySite('CleanLowCovSite')[0].anchorTier, 'tier1_site_pool');
    assert.equal(activeBySite('CleanLowCovSite')[0].n, 3);
    assert.equal(activeBySite('MixedPromoteSite').length, 1);
    assert.equal(activeBySite('MixedPromoteSite')[0].anchorTier, 'tier1_site_pool');
    assert.equal(activeBySite('MixedPromoteSite')[0].n, 3);
    assert.equal(activeBySite('Tier2PromoteSite').length, 1);
    assert.equal(activeBySite('Tier2PromoteSite')[0].anchorTier, 'tier1_site_pool');
    assert.equal(activeBySite('Tier2PromoteSite')[0].n, 3);
    assert.equal(activeBySite('OverlapNamedT1Site').length, 1, 'Unspecified Pass-3 burials must not duplicate named-culture Tier-1 anchor');
    assert.equal(activeBySite('PairSum65kSite').length, 0, 'n=2 with sum>=60k must still fail n>=3 gate');
    assert.equal(activeBySite('PairOnlySite').length, 0);
    assert.equal(activeBySite('LowSumSite').length, 0);
    assert.equal(activeBySite('HighMadSite').length, 0);
    assert.equal(activeBySite('HighAsymMadSite').length, 0);
    assert.equal(activeBySite('WideSpanSite').length, 0, '130 yr span must fail 100 yr pooledLowCovMaxTemporalSpanYears');
    assert.equal(activeBySite('FarApartSite').length, 0, '>1 km separation must fail 1.0 km pooledLowCovMaxSiteRadiusKm');
    assert.equal(activeBySite('LowAlphaSite').length, 0, 'alphaLsq=0.91 < 0.94 must be rejected');
    assert.equal(activeBySite('Sub15kSite').length, 0, 'snpCount=14000 < 15000 must be rejected');
    assert.equal(activeBySite('CleanSingletonSite').length, 0, 'clean isolated n=1 22k burial must never enter KDE');
    assert.equal(activeBySite('KinDropSite').length, 0);
    assert.equal(res.burials.find(b => b.id === 'loalpha_0')?.rejected, true);
    assert.equal(res.burials.find(b => b.id === 'sub15k_0')?.rejected, true);
    assert.equal(res.burials.find(b => b.id === 'single_clean')?.excludeFromKde, true);
    assert.equal(res.burials.find(b => b.id === 'ok_traveler')?.excludeFromKde, true);
    assert.equal(res.burials.find(b => b.id === 'pair_0')?.exclusionReasons.includes('pooled_low_coverage_unqualified'), true);

    // Exact 0.000000 KDE delta when injecting unqualified low-coverage pools/singletons alongside qualifying sites
    const toScalar = out =>
      out.siteAnchors
        .filter(a => !a.excludeFromKde)
        .map(a => ({ id: a.id, lat: a.lat, lon: a.lon, value: a.coords[0] + 0.05, n: a.n }));
    g25.clearKrigingCache();
    const kWith = g25.solveScalarKrigingGrid(toScalar(res), 'south_asia', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    g25.clearKrigingCache();
    const kWithout = g25.solveScalarKrigingGrid(toScalar(resQualOnly), 'south_asia', { gridSize: { cols: 40, rows: 28 }, skipContours: true });
    let maxDelta = 0;
    for (let i = 0; i < kWith.values.length; i++) {
      const a = kWith.values[i], b = kWithout.values[i];
      if (Number.isNaN(a) && Number.isNaN(b)) continue;
      maxDelta = Math.max(maxDelta, Math.abs(a - b));
    }
    assert.equal(maxDelta, 0, `Expected exact 0.000000 KDE delta from unqualified low-coverage burials, got ${maxDelta}`);

    assert.throws(() => pool.compileSiteStratumPools(inputs, { allowPooledLowCoverageTier1: true, pooledLowCovMinBurialSnps: 5_000 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools(inputs, { allowPooledLowCoverageTier1: true, pooledLowCovMinSumSnps: 30_000 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools(inputs, { allowPooledLowCoverageTier1: true, pooledLowCovMaxMad25d: 0.05 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools(inputs, { allowPooledLowCoverageTier1: true, pooledLowCovMaxMedDist25d: 0.09 }), RangeError);
    assert.throws(() => pool.compileSiteStratumPools(inputs, { allowPooledLowCoverageTier1: true, pooledLowCovMinAlphaLsq: 0.85 }), RangeError);

    // SNP-coverage & alphaLsq monotonicity when allowPooledLowCoverageTier1=true without allowTier2CoverageInTier1Pools
    const mono35 = [
      ...refs,
      mk('m35_0', { site: 'Mono35Site', lat: 26.5, lon: 74.8, snpCount: 35_000, alphaLsq: 0.995 }),
      mk('m35_1', { site: 'Mono35Site', lat: 26.5, lon: 74.8, snpCount: 35_000, alphaLsq: 0.995, coords: nearVec(0.001) }),
      mk('m35_2', { site: 'Mono35Site', lat: 26.5, lon: 74.8, snpCount: 35_000, alphaLsq: 0.995, coords: nearVec(-0.001) }),
      mk('ma_0', { site: 'MonoAlphaSite', lat: 26.9, lon: 74.4, snpCount: 100_000, alphaLsq: 0.987 }),
      mk('ma_1', { site: 'MonoAlphaSite', lat: 26.9, lon: 74.4, snpCount: 100_000, alphaLsq: 0.987, coords: nearVec(0.001) }),
      mk('ma_2', { site: 'MonoAlphaSite', lat: 26.9, lon: 74.4, snpCount: 100_000, alphaLsq: 0.987, coords: nearVec(-0.001) }),
      mk('m35_single', { site: 'Mono35SingleSite', lat: 24.8, lon: 75.2, snpCount: 35_000, alphaLsq: 0.995 }),
    ];
    const monoOnly = pool.compileSiteStratumPools(mono35, { allowPooledLowCoverageTier1: true, calibrateDeepDivergenceScopes: true });
    const monoOnlySite = monoOnly.siteAnchors.filter(a => a.site === 'Mono35Site' && !a.excludeFromKde);
    assert.equal(monoOnlySite.length, 1, '3x35k must form tier1_site_pool under standalone allowPooledLowCoverageTier1');
    assert.equal(monoOnlySite[0].anchorTier, 'tier1_site_pool');
    assert.equal(monoOnlySite[0].n, 3);
    const monoAlphaSite = monoOnly.siteAnchors.filter(a => a.site === 'MonoAlphaSite' && !a.excludeFromKde);
    assert.equal(monoAlphaSite.length, 1, '3x100k with alphaLsq=0.987 must form tier1_site_pool under standalone allowPooledLowCoverageTier1');
    assert.equal(monoAlphaSite[0].anchorTier, 'tier1_site_pool');
    assert.equal(monoOnly.siteAnchors.filter(a => a.site === 'Mono35SingleSite' && !a.excludeFromKde).length, 0);
    const monoWithT2 = pool.compileSiteStratumPools(mono35, {
      enableThreeTier: true,
      allowPooledLowCoverageTier1: true,
      allowTier2CoverageInTier2Pairs: true,
      tier2MinSnps: 30_000,
      calibrateDeepDivergenceScopes: true,
    });
    const monoWithT2Site = monoWithT2.siteAnchors.filter(a => a.site === 'Mono35Site' && !a.excludeFromKde);
    assert.equal(monoWithT2Site.length, 1, '3x35k must promote to tier1_site_pool even when allowTier2CoverageInTier2Pairs=true');
    assert.equal(monoWithT2Site[0].anchorTier, 'tier1_site_pool');
    assert.equal(monoWithT2Site[0].n, 3);

    // Positive control: relaxing pooledLowCovMaxMedDist25d=0.065 admits HighMadSite (medD=0.048, mad25d=0)
    const relaxedMedRes = pool.compileSiteStratumPools(inputs, { ...poolOpts, pooledLowCovMaxMedDist25d: 0.065 });
    assert.equal(relaxedMedRes.siteAnchors.filter(a => a.site === 'HighMadSite' && !a.excludeFromKde).length, 1);

    // Pass 3 protects non-superseded active Tier-2 members (both kin-pruned & MAD-trimmed),
    // drops kin-pruned Tier-3 candidates from tier3CandidatesByCell, and allowTier3SubStratumSplit never splits 2-burial kin pairs.
    const kinT2Inputs = [
      ...refs,
      // KinT2Site: Pass-1 Tier-2 pair [t2_a, t2_b] + 4 Pass-3 burials (p3_kin0 kin to t2_a -> Pass 3 admits [p3_kin1..3] while t2_a stays untouched!)
      mk('t2_a', { site: 'KinT2Site', lat: 26.2, lon: 75.0, dateMeanCe: 1100, cal14cMinCe: 1060, cal14cMaxCe: 1140, snpCount: 65_000, alphaLsq: 0.994 }),
      mk('t2_b', { site: 'KinT2Site', lat: 26.2, lon: 75.0, dateMeanCe: 1195, cal14cMinCe: 1155, cal14cMaxCe: 1235, snpCount: 65_000, alphaLsq: 0.994, coords: nearVec(0.001) }),
      mk('p3_kin0', {
        site: 'KinT2Site',
        lat: 26.2,
        lon: 75.0,
        dateMeanCe: 1090,
        cal14cMinCe: 1050,
        cal14cMaxCe: 1130,
        snpCount: 200_000,
        alphaLsq: 0.96,
        kinshipEdges: [{ targetId: 't2_a', degree: 1.0 }],
      }),
      mk('p3_kin1', { site: 'KinT2Site', lat: 26.2, lon: 75.0, dateMeanCe: 1095, cal14cMinCe: 1055, cal14cMaxCe: 1135, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(0.001) }),
      mk('p3_kin2', { site: 'KinT2Site', lat: 26.2, lon: 75.0, dateMeanCe: 1105, cal14cMinCe: 1065, cal14cMaxCe: 1145, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(-0.001) }),
      mk('p3_kin3', { site: 'KinT2Site', lat: 26.2, lon: 75.0, dateMeanCe: 1100, cal14cMinCe: 1060, cal14cMaxCe: 1140, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(0.002) }),
      // TrimT2Site: surviving Tier-2 pair [trim_t2a, trim_t2b] at nearVec(0.03) + 3 tight Pass-3 burials at nearVec(0) -> trim_t2a is in trimmedIds yet stays untouched!
      mk('trim_t2a', { site: 'TrimT2Site', lat: 25.8, lon: 75.4, dateMeanCe: 1100, cal14cMinCe: 1060, cal14cMaxCe: 1140, snpCount: 65_000, alphaLsq: 0.994, coords: nearVec(0.03) }),
      mk('trim_t2b', { site: 'TrimT2Site', lat: 25.8, lon: 75.4, dateMeanCe: 1195, cal14cMinCe: 1155, cal14cMaxCe: 1235, snpCount: 65_000, alphaLsq: 0.994, coords: nearVec(0.031) }),
      mk('p3_tr0', { site: 'TrimT2Site', lat: 25.8, lon: 75.4, dateMeanCe: 1090, cal14cMinCe: 1050, cal14cMaxCe: 1130, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(0.0) }),
      mk('p3_tr1', { site: 'TrimT2Site', lat: 25.8, lon: 75.4, dateMeanCe: 1095, cal14cMinCe: 1055, cal14cMaxCe: 1135, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(0.0005) }),
      mk('p3_tr2', { site: 'TrimT2Site', lat: 25.8, lon: 75.4, dateMeanCe: 1100, cal14cMinCe: 1060, cal14cMaxCe: 1140, snpCount: 25_000, alphaLsq: 0.965, coords: nearVec(-0.0005) }),
      // Cross-site Tier-3 candidate (>=200k SNPs) with direct kinship edge to Pass-1 Tier-1 member ref_a0 must be pruned out of tier3CandidatesByCell
      mk('t3_kin_bad', {
        site: 'T3KinDropSite',
        lat: 25.4,
        lon: 74.2,
        dateMeanCe: 1120,
        cal14cMinCe: 1080,
        cal14cMaxCe: 1160,
        snpCount: 220_000,
        alphaLsq: 0.996,
        kinshipEdges: [{ targetId: 'ref_a0', degree: 1.0 }],
      }),
      // 2-burial 1st-degree kin pair (>=200k SNPs) separated by 120 yr must NEVER split into 2 active Tier-3 anchors under allowTier3SubStratumSplit
      mk('kp_0', { site: 'KinPairSplitSite', lat: 26.6, lon: 76.4, dateMeanCe: 1000, cal14cMinCe: 960, cal14cMaxCe: 1040, snpCount: 220_000, alphaLsq: 0.996 }),
      mk('kp_1', {
        site: 'KinPairSplitSite',
        lat: 26.6,
        lon: 76.4,
        dateMeanCe: 1120,
        cal14cMinCe: 1080,
        cal14cMaxCe: 1160,
        snpCount: 210_000,
        alphaLsq: 0.996,
        kinshipEdges: [{ targetId: 'kp_0', degree: 1.0 }],
      }),
    ];
    const kinT2Opts = {
      enableThreeTier: true,
      maxSiteRadiusKm: 1.0,
      maxTemporalSpanYears: 200,
      subStratumSpanYears: 100,
      tier2MinSnps: 50_000,
      tier3MinGapKm: 0,
      allowDistinctTemporalStrataAtSameSite: true,
      allowTier3SubStratumSplit: true,
      allowPooledLowCoverageTier1: true,
      calibrateDeepDivergenceScopes: true,
    };
    const kinT2Res = pool.compileSiteStratumPools(kinT2Inputs, kinT2Opts);
    const t2aState = kinT2Res.burials.find(b => b.id === 't2_a');
    assert.equal(t2aState?.excludeFromKde, false, 'Surviving Tier-2 member t2_a must remain active');
    assert.equal(t2aState?.kinPrunedFromAnchor, false, 'Surviving Tier-2 member t2_a must not be mutated to kinPrunedFromAnchor=true');
    assert.equal(t2aState?.localTrimOutlier, false, 'Surviving Tier-2 member t2_a must not be mutated to localTrimOutlier=true');
    const kinSiteT1 = kinT2Res.siteAnchors.filter(a => a.site === 'KinT2Site' && !a.excludeFromKde && a.anchorTier === 'tier1_site_pool');
    assert.equal(kinSiteT1.length, 1, 'KinT2Site emits Pass-3 Tier-1 [p3_kin1..3] while dropping p3_kin0 via Q-06');
    assert.equal(kinSiteT1[0].memberIds.includes('p3_kin0'), false, 'Q-06: p3_kin0 must be excluded from Pass-3 Tier-1');
    const trimT2aState = kinT2Res.burials.find(b => b.id === 'trim_t2a');
    assert.equal(trimT2aState?.excludeFromKde, false, 'Surviving Tier-2 member trim_t2a must remain active');
    assert.equal(trimT2aState?.localTrimOutlier, false, 'Surviving Tier-2 member trim_t2a must not be mutated to localTrimOutlier=true');
    assert.equal(kinT2Res.siteAnchors.filter(a => a.site === 'TrimT2Site' && !a.excludeFromKde && a.anchorTier === 'tier1_site_pool').length, 1);
    assert.equal(kinT2Res.siteAnchors.filter(a => a.site === 'T3KinDropSite' && !a.excludeFromKde).length, 0, 'kinToT1 Tier-3 candidate must be purged from tier3CandidatesByCell');
    assert.equal(kinT2Res.siteAnchors.filter(a => a.site === 'KinPairSplitSite' && !a.excludeFromKde).length, 1, '2-burial 1st-degree kin pair separated by >100 yr must never split into 2 active Tier-3 anchors');
    assert.equal(kinT2Res.burials.find(b => b.id === 'kp_1')?.kinPrunedFromAnchor, true, 'Lower-SNP kin kp_1 must be kin-pruned');

    // Isolate tier3CandidatesByCell cleanup when Pass 3 triggers (pass3TriggerBurials > 0) with zero admitted Pass-3 pools
    const zeroAdmitT3DropRes = pool.compileSiteStratumPools(
      [
        ...refs,
        mk('unqual_lo', { site: 'UnqualSoloSite', lat: 24.2, lon: 75.6, snpCount: 22_000, alphaLsq: 0.965 }),
        mk('t3_kin_bad_solo', {
          site: 'T3KinDropSoloSite',
          lat: 25.4,
          lon: 74.2,
          dateMeanCe: 1120,
          cal14cMinCe: 1080,
          cal14cMaxCe: 1160,
          snpCount: 220_000,
          alphaLsq: 0.996,
          kinshipEdges: [{ targetId: 'ref_a0', degree: 1.0 }],
        }),
      ],
      kinT2Opts,
    );
    assert.equal(
      zeroAdmitT3DropRes.siteAnchors.filter(a => a.site === 'T3KinDropSoloSite' && !a.excludeFromKde).length,
      0,
      'kinToT1 Tier-3 candidate must be purged from tier3CandidatesByCell even when admittedPass3Ids is empty',
    );
  });

  it('v4.11.0 Stage 5C sparse-subregion Tier-2 monotonicity: rescues distant-T1 pairs via clean local corroboration, stays ID/epoch-order invariant, and blocks cross-scope travelers', async () => {
    const pool = await import('../dist/siteStratumPool.js');
    const vec = (x0, x1 = 0) => Array.from({ length: 25 }, (_, d) => (d === 0 ? x0 : d === 1 ? x1 : 0));
    const mk = (id, overrides = {}) => ({
      id,
      epoch: 'iron_age',
      worldScope: 'europe',
      country: 'Poland',
      site: 'BaseSite',
      groupId: `Europe_IA_${id}`,
      lat: 45.0,
      lon: 15.0,
      dateMeanCe: -300,
      cal14cMinCe: -400,
      cal14cMaxCe: -200,
      snpCount: 250_000,
      alphaLsq: 0.996,
      coords: vec(0.0),
      ...overrides,
    });
    // Three distant Tier-1 anchors in southern Europe (~45N, vec(0.0)) + three non-adjacent Sub-Saharan anchors (vec(0.26))
    const baseRefs = [
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`t1_s${s}_${j}`, {
            site: `SouthRef_${s}`,
            lat: 44.5 + s * 0.4,
            lon: 15.0 + s * 0.4,
            coords: vec(j * 0.002 - 0.002, s * 0.002),
          }),
        ),
      ),
      ...[0, 1, 2].flatMap(s =>
        [0, 1, 2].map(j =>
          mk(`ssa_ref_${s}_${j}`, {
            worldScope: 'sub_saharan_africa',
            country: 'Kenya',
            site: `SubSaharanRef_${s}`,
            lat: -1.0 + s * 0.4,
            lon: 37.0 + s * 0.4,
            coords: vec(0.26 + j * 0.002, s * 0.002),
          }),
        ),
      ),
    ];
    const opts = {
      enableThreeTier: true,
      allowSparseCrossEpochReference: true,
      localCorroborationMaxKm: 600,
      tier3MinGapKm: 60,
    };

    // (a) Far-subregion (> 600 km) Tier-2 pair at 56.5N (residual ~0.096 > 0.085 limit):
    // quarantined when allowSparseCrossEpochReference=false, rescued when true via clean same-cell T3 or second far T2 > 60 km away
    const farPair = [
      mk('far_t2_0', { site: 'FarPairSite', lat: 56.5, lon: 15.0, coords: vec(0.095) }),
      mk('far_t2_1', { site: 'FarPairSite', lat: 56.5, lon: 15.0, coords: vec(0.097) }),
    ];
    const cleanT3 = mk('clean_t3', { site: 'NearbyCleanT3', lat: 57.2, lon: 15.0, coords: vec(0.100) });
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, cleanT3], { ...opts, allowSparseCrossEpochReference: false }).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      false,
    );
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, cleanT3], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      true,
    );
    const farPair2 = [
      mk('far2_t2_0', { site: 'FarPairSite2', lat: 57.2, lon: 15.0, coords: vec(0.099) }),
      mk('far2_t2_1', { site: 'FarPairSite2', lat: 57.2, lon: 15.0, coords: vec(0.101) }),
    ];
    const mutualRes = pool.compileSiteStratumPools([...baseRefs, ...farPair, ...farPair2], opts);
    assert.equal(mutualRes.siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde), true);
    assert.equal(mutualRes.siteAnchors.some(a => a.site === 'FarPairSite2' && !a.excludeFromKde), true);

    // (b) Rescued via temporally adjacent (|epochDelta| === 1) same-scope T1 anchor, NOT |epochDelta| > 1
    const adjEpochT1 = [0, 1, 2].map(j =>
      mk(`adj_cb_${j}`, { epoch: 'copper_bronze', site: 'AdjEpochSite', lat: 57.1, lon: 15.0, dateMeanCe: -1500, cal14cMinCe: -1600, cal14cMaxCe: -1400, coords: vec(0.096 + j * 0.001) }),
    );
    const farEpochT1 = [0, 1, 2].map(j =>
      mk(`far_pre_${j}`, { epoch: 'prehistoric', site: 'PreEpochSite', lat: 57.1, lon: 15.0, dateMeanCe: -4500, cal14cMinCe: -4600, cal14cMaxCe: -4400, coords: vec(0.096 + j * 0.001) }),
    );
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, ...adjEpochT1], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      true,
    );
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, ...farEpochT1], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      false,
    );

    // (c) Negative boundaries: dense cell (<= 600 km from T1), km <= minSepKm (39 km <= 60 km), and d_25 > 0.065 still quarantine
    const densePair = [
      mk('dense_t2_0', { site: 'DensePairSite', lat: 47.0, lon: 15.0, coords: vec(0.095) }),
      mk('dense_t2_1', { site: 'DensePairSite', lat: 47.0, lon: 15.0, coords: vec(0.097) }),
    ];
    const denseT3 = mk('dense_t3', { site: 'DenseCorrob', lat: 47.7, lon: 15.0, coords: vec(0.096) });
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...densePair, denseT3], opts).siteAnchors.some(a => a.site === 'DensePairSite' && !a.excludeFromKde),
      false,
    );
    const tooCloseT3 = mk('too_close_t3', { site: 'TooCloseT3', lat: 56.85, lon: 15.0, coords: vec(0.096) });
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, tooCloseT3], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      false,
    );
    const farDiscordantT3 = mk('far_disc_t3', { site: 'NearbyDiscT3', lat: 57.2, lon: 15.0, coords: vec(0.096, 0.080) });
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, farDiscordantT3], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      false,
    );

    // (d) Cross-scope traveler Tier-3 burial (margin < -0.025) must NOT rescue a discordant Tier-2 pair
    const xScopeT3 = mk('xscope_t3', { site: 'CrossScopeTraveler', lat: 57.2, lon: 15.0, coords: vec(0.155) });
    assert.equal(
      pool.compileSiteStratumPools([...baseRefs, ...farPair, xScopeT3], opts).siteAnchors.some(a => a.site === 'FarPairSite' && !a.excludeFromKde),
      false,
    );

    // (e) ID-order & epoch-order invariance: an unconditionally quarantined Tier-2 outlier (<= 600 km) must NEVER rescue a far Tier-2 pair regardless of ID or epoch ordering
    const orderInputsA = [
      ...baseRefs,
      mk('a_far_0', { site: 'OrderFarSite', lat: 50.8, lon: 15.0, coords: vec(0.095) }),
      mk('a_far_1', { site: 'OrderFarSite', lat: 50.8, lon: 15.0, coords: vec(0.097) }),
      mk('z_near_0', { site: 'OrderNearSite', lat: 50.1, lon: 15.0, coords: vec(0.125) }),
      mk('z_near_1', { site: 'OrderNearSite', lat: 50.1, lon: 15.0, coords: vec(0.127) }),
    ];
    const orderInputsB = [
      ...baseRefs,
      mk('z_far_0', { site: 'OrderFarSite', lat: 50.8, lon: 15.0, coords: vec(0.095) }),
      mk('z_far_1', { site: 'OrderFarSite', lat: 50.8, lon: 15.0, coords: vec(0.097) }),
      mk('a_near_0', { site: 'OrderNearSite', lat: 50.1, lon: 15.0, coords: vec(0.125) }),
      mk('a_near_1', { site: 'OrderNearSite', lat: 50.1, lon: 15.0, coords: vec(0.127) }),
    ];
    assert.equal(pool.compileSiteStratumPools(orderInputsA, opts).siteAnchors.some(a => a.site === 'OrderFarSite' && !a.excludeFromKde), false);
    assert.equal(pool.compileSiteStratumPools(orderInputsB, opts).siteAnchors.some(a => a.site === 'OrderFarSite' && !a.excludeFromKde), false);
  });
});

describe('Calibrated Track B Procrustes Site-Average (<= 0.0050) vs Singleton (<= 0.0120) CV Gate', () => {
  it('calibrates ceilings to the 0.01192 empirical same-skeleton floor while preserving fail-closed open_basis_procrustes_pca labeling', () => {
    assert.equal(
      procrustes.TRACK_B_PROCRUSTES_CONSTANTS.empiricalSameSkeletonFloor,
      openBasisPane.OPEN_BASIS_PANE_CONSTANTS.officialG25SameSkeletonFloor,
    );
    assert.equal(procrustes.TRACK_B_PROCRUSTES_CONSTANTS.maxSiteAverageResidual, 0.0050);
    assert.equal(procrustes.TRACK_B_PROCRUSTES_CONSTANTS.maxSingletonResidual, 0.0120);
    assert.equal(procrustes.TRACK_B_PROCRUSTES_CONSTANTS.siteAverageMinN, 9);
    assert.equal(procrustes.TRACK_B_PROCRUSTES_CONSTANTS.basisLabel, 'open_basis_procrustes_pca');
    assert.notEqual(procrustes.TRACK_B_PROCRUSTES_CONSTANTS.basisLabel, 'official_g25_25d');

    const rng = mulberry32(3602026);
    const D = 25;
    const scopes = ['europe', 'mena', 'south_asia', 'east_asia', 'americas'];
    const baseAnchors = Array.from({ length: 100 }, (_, i) => {
      const openCoords = Array.from({ length: D }, (_, k) => (rng() - 0.5) * (0.14 / Math.sqrt(k + 1)));
      const targetCoords = openCoords.map(v => v + (rng() - 0.5) * 0.0002);
      return { id: `cal_${i}`, worldScope: scopes[i % scopes.length], openCoords, targetCoords };
    });
    // Inject one realistic same-skeleton jitter sample (~0.0090 Euclidean residual: > 0.0050, <= 0.0120)
    const jittered = baseAnchors.map((a, idx) =>
      idx === 0
        ? { ...a, targetCoords: a.targetCoords.map((v, k) => (k === 0 ? v + 0.009 : v)) }
        : a,
    );

    // 1. Default site-average mode (<= 0.0050) quarantines the 0.009 sample
    const siteCv = procrustes.crossValidateTrackBProcrustes(jittered, { folds: 5 });
    assert.equal(siteCv.anchorGranularity, 'site_average');
    assert.equal(siteCv.passesQ11Gate, false);
    assert.ok(siteCv.quarantinedSampleIds.includes('cal_0'));
    assert.throws(
      () => procrustes.buildTrackBProcrustesPaneMeta(siteCv.fullModel, siteCv, {
        paneReferencePanelId: 'openpca25_v1',
        paneBasisSha256: 'a'.repeat(64),
        paneSampleCount: 100,
      }),
      RangeError,
    );

    // 2. Singleton mode (<= 0.0120) admits the 0.009 sample and preserves basisLabel = 'open_basis_procrustes_pca'
    const singleCv = procrustes.crossValidateTrackBProcrustes(jittered, {
      folds: 5,
      anchorGranularity: 'singleton',
    });
    assert.equal(singleCv.anchorGranularity, 'singleton');
    assert.equal(singleCv.sampleResidualThreshold, 0.0120);
    assert.equal(singleCv.passesQ11Gate, true);
    assert.equal(singleCv.quarantinedSampleIds.length, 0);
    const meta = procrustes.buildTrackBProcrustesPaneMeta(singleCv.fullModel, singleCv, {
      paneReferencePanelId: 'openpca25_v1',
      paneBasisSha256: 'a'.repeat(64),
      paneSampleCount: 100,
    });
    assert.equal(meta.basisLabel, 'open_basis_procrustes_pca');

    // 3. Singleton sample exceeding 0.0120 (0.0145) still fails fail-closed
    const overSingleton = baseAnchors.map((a, idx) =>
      idx === 0
        ? { ...a, targetCoords: a.targetCoords.map((v, k) => (k === 0 ? v + 0.0145 : v)) }
        : a,
    );
    const badSingleCv = procrustes.crossValidateTrackBProcrustes(overSingleton, {
      folds: 5,
      anchorGranularity: 'singleton',
    });
    assert.equal(badSingleCv.passesQ11Gate, false);
    assert.ok(badSingleCv.quarantinedSampleIds.includes('cal_0'));
    assert.throws(
      () => procrustes.buildTrackBProcrustesPaneMeta(badSingleCv.fullModel, badSingleCv, {
        paneReferencePanelId: 'openpca25_v1',
        paneBasisSha256: 'a'.repeat(64),
        paneSampleCount: 100,
      }),
      RangeError,
    );

    // 4. Mixed mode: n=1 singleton at 0.009 passes while n=12 site average at 0.009 fails!
    const mixedPass = jittered.map((a, idx) => ({ ...a, n: idx === 0 ? 1 : 12 }));
    const mixedPassCv = procrustes.crossValidateTrackBProcrustes(mixedPass, { folds: 5, anchorGranularity: 'mixed' });
    assert.equal(mixedPassCv.passesQ11Gate, true);
    assert.equal(mixedPassCv.quarantinedSampleIds.length, 0);

    const mixedFail = jittered.map((a, idx) => ({ ...a, n: idx === 0 ? 12 : 1 }));
    const mixedFailCv = procrustes.crossValidateTrackBProcrustes(mixedFail, { folds: 5, anchorGranularity: 'mixed' });
    assert.equal(mixedFailCv.passesQ11Gate, false);
    assert.ok(mixedFailCv.quarantinedSampleIds.includes('cal_0'));
  });
});

describe('Site-Average Dry-Run Builder & Automated Spatial Coverage CLI Gate', () => {
  it('runs scripts/build-m89-site-averages.mjs --dry-run --json against live shards/m89/ cleanly', () => {
    const out = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts', 'build-m89-site-averages.mjs'), '--dry-run', '--json'],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    const report = JSON.parse(out);
    assert.equal(report.dryRun, true);
    assert.equal(report.mutatedShards, false);
    assert.equal(report.cells.length, 42, 'Expected 6 ancient epochs x 7 regions = 42 cells');
    assert.ok(report.totals.namedAncientBurials >= 20_000);
    assert.ok(report.totals.trackAActiveSiteAnchors >= 700, `Expected >= 700 Track A clean site anchors, got ${report.totals.trackAActiveSiteAnchors}`);
    assert.ok(report.totals.potentialTrackABSiteAnchors >= report.totals.trackAActiveSiteAnchors);
  });

  it('runs scripts/check-spatial-coverage.mjs --json and passes all monotonic variance and 0.000000 KDE delta invariants', () => {
    const out = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts', 'check-spatial-coverage.mjs'), '--json'],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    const report = JSON.parse(out);
    assert.equal(report.ok, true, `Spatial coverage gate failed: ${JSON.stringify(report.failures)}`);
    assert.equal(report.maxIsolatedKdeDelta, 0);
    assert.equal(report.monotonicVariancePassed, true);
    assert.equal(report.cells.length, 42);
    for (const cell of report.cells) {
      assert.ok(typeof cell.activeSites === 'number' && cell.activeSites >= 0);
      assert.ok(typeof cell.pctLandWithin350Km === 'number' && cell.pctLandWithin350Km >= 0 && cell.pctLandWithin350Km <= 100);
      assert.ok(typeof cell.maxNearestAnchorKm === 'number' && Number.isFinite(cell.maxNearestAnchorKm));
    }
  });
});
