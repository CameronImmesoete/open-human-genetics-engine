import type { AdcPenalty, AncientCohort, G25Vector, MapEpoch, SourceSample, WorldScopeId } from './types.js';
import { G25_DIMENSIONS } from './types.js';
import { ANCIENT_COHORTS } from './datasets.js';
import { G25_ENGINE_MANIFEST } from './manifest.js';
import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';
import { epochToPresetIdForScope } from './worldScopes.js';

/** Default sample-size square-root cap for stratified centroid weighting (`n = 4` saturation). */
export const DEFAULT_CENTROID_WEIGHT_CAP = 2;

/** Default cross-parent medoid silhouette ratio threshold for universal core-prototype purity (`dRival < 0.45 * ownRef`, i.e. `>2.22x` closer to a rival parent). */
export const DEFAULT_PROTOTYPE_SILHOUETTE_ALPHA = 0.45;

/** Recommended opt-in within-subgroup radial MAD multiplier (inactive unless `options.madMultiplier` is supplied). */
export const DEFAULT_PROTOTYPE_MAD_K = 3.0;

/**
 * Default per-individual sampling noise scale `sigma_ind` (in 25D G25 units) for smooth
 * sample-size-aware Efron-Morris Empirical Bayes hierarchical pooling inside `buildHierarchicalFitPanel`
 * (`sigma_s^2 = sigma_ind^2 / max(1, n_s)`, `B_s = sigma_s^2 / (sigma_s^2 + tau_p^2)`):
 * smoothly pools small-sample (`n = 1..10`) noisy ancient subgroups toward their parent prototype
 * with no sample-count step thresholds (applying a `B_s > 0.02` deadband) while leaving well-sampled
 * (`n >= 50`) regional clines, modern-epoch `mod_centroid_*` panels, and subgroup-granularity maps untouched.
 */
export const DEFAULT_JAMES_STEIN_SIGMA = 0.015;

/** Default full-rank distance-weighted Tikhonov SPD conditioning parameter (`lambda * sum(d_i^2 * w_i^2)`). */
export const DEFAULT_TIKHONOV_LAMBDA = 0.002;

/**
 * Default Wasserstein-2 linear proximal-source prior weight (`lambda_w2 * sum(psi_tau(d_i^2) * w_i)`).
 * By the Euclidean bias-variance identity, `sum(w_i ||a_i - y||^2) = ||Aw - y||^2 + sum(w_i ||a_i - Aw||^2)`,
 * directly penalizing within-mixture genetic dispersion variance without rewarding hull-corner splitting.
 */
export const DEFAULT_DISTANCE_PRIOR_LAMBDA = 0.078;

/**
 * Rational saturation scale `tau` (in 25D G25 units) for the bounded Wasserstein-2 prior
 * `psi_tau(d^2) = d^2 / sqrt(1 + (d^2 / tau^2)^2)`.
 */
export const DEFAULT_DISTANCE_PRIOR_SCALE = 0.168;

/**
 * Default smooth saturating universal geodesic dispersion tie-breaker weight (in squared-G25 units).
 * Bounded strictly below `(0.006)^2` so genetically demanded long-distance migrations still win cleanly
 * while pure-noise near-collinear ties resolve to geographically proximate sources.
 */
export const DEFAULT_GEODESIC_PRIOR_LAMBDA = 3.5e-5;

/** Characteristic geodesic half-saturation radius in kilometers (`phi(g) = g^2 / (g^2 + g_0^2)`). */
export const DEFAULT_GEODESIC_SCALE_KM = 1500;

/** Empirical G25 25D Euclidean residual noise floor for parent-mode regret-gated parsimonious elimination. */
export const DEFAULT_PARSIMONY_REGRET_EPS = 0.0018;

/** Calibrated residual noise floor for subgroup-granularity regret-gated parsimonious elimination. */
export const DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS = 0.0008;

/** Smooth saturating Rational-W2 distance-squared cost: `d^2 / sqrt(1 + (d^2 / tau^2)^2)` (exact `d^2` when `tau = Infinity`). */
export function rationalDistancePriorCost(
  distSq: number,
  scale: number = DEFAULT_DISTANCE_PRIOR_SCALE,
): number {
  if (!Number.isFinite(distSq) || distSq <= 0) return 0;
  if (scale === Infinity) return distSq;
  const effScale = Number.isFinite(scale) && scale > 0 ? scale : DEFAULT_DISTANCE_PRIOR_SCALE;
  const scaleSq = effScale * effScale;
  if (distSq >= scaleSq) {
    const inv = scaleSq / distSq;
    return scaleSq / Math.sqrt(1 + inv * inv);
  }
  const ratio = distSq / scaleSq;
  return distSq / Math.sqrt(1 + ratio * ratio);
}

/** Default maximum retained source groups in parent granularity mode. */
export const DEFAULT_PARSIMONY_MAX_SOURCES = 4;

/** Default maximum retained source groups in subgroup granularity mode. */
export const DEFAULT_SUBGROUP_PARSIMONY_MAX_SOURCES = 6;

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Great-circle WGS84 haversine distance in kilometers between two valid `(lat, lon)` coordinates. */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2) ||
    lat1 < -90 ||
    lat1 > 90 ||
    lat2 < -90 ||
    lat2 > 90 ||
    lon1 < -180 ||
    lon1 > 180 ||
    lon2 < -180 ||
    lon2 > 180
  ) {
    return 0;
  }
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const sinLat = Math.sin(0.5 * dLat);
  const sinLon = Math.sin(0.5 * dLon);
  const a =
    sinLat * sinLat +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * sinLon * sinLon;
  const clamped = !(a > 0) ? 0 : a >= 1 ? 1 : a;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
}

/** Smooth saturating geodesic dispersion penalty in `[0, 1]`: `g^2 / (g^2 + g_0^2)` (overflow/underflow safe). */
export function geodesicSaturationPenalty(
  distanceKm: number,
  scaleKm: number = DEFAULT_GEODESIC_SCALE_KM,
): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  const effScale = Number.isFinite(scaleKm) && scaleKm > 0 ? scaleKm : DEFAULT_GEODESIC_SCALE_KM;
  if (distanceKm >= effScale) {
    const inv = effScale / distanceKm;
    return 1 / (1 + inv * inv);
  }
  const r = distanceKm / effScale;
  const rSq = r * r;
  return rSq / (1 + rSq);
}

const WEIGHT_DUST_EPS = 1e-5;
const FW_TOL = 1e-12;
const FW_MAX_ITERS = 240;
const MAX_KKT_S = 16;

function solveSmallKkt(
  active: Int32Array,
  s: number,
  k: number,
  gram: Float64Array,
  diagReg: Float64Array,
  penVec: Float64Array,
  hasAdc: boolean,
  adcOffset: number,
  yDotA: Float64Array,
  linCost: Float64Array,
  mat: Float64Array,
  rhs: Float64Array,
  outSol: Float64Array,
): boolean {
  if (s === 2) {
    const i0 = active[0];
    const i1 = active[1];
    const p0 = hasAdc ? penVec[i0] : 0;
    const p1 = hasAdc ? penVec[i1] : 0;
    const h00 = gram[i0 * k + i0] + diagReg[i0] + (hasAdc ? p0 * p0 : 0);
    const h11 = gram[i1 * k + i1] + diagReg[i1] + (hasAdc ? p1 * p1 : 0);
    const h01 = gram[i0 * k + i1] + (hasAdc ? p0 * p1 : 0);
    const denom = h00 + h11 - 2 * h01;
    if (denom <= 1e-14) return false;
    const r0 = yDotA[i0] - 0.5 * linCost[i0] - (hasAdc ? adcOffset * p0 : 0);
    const r1 = yDotA[i1] - 0.5 * linCost[i1] - (hasAdc ? adcOffset * p1 : 0);
    const w0 = (h11 - h01 + r0 - r1) / denom;
    if (!Number.isFinite(w0)) return false;
    outSol[0] = w0;
    outSol[1] = 1 - w0;
    return true;
  }
  if (s === 3) {
    const i0 = active[0];
    const i1 = active[1];
    const i2 = active[2];
    const p0 = hasAdc ? penVec[i0] : 0;
    const p1 = hasAdc ? penVec[i1] : 0;
    const p2 = hasAdc ? penVec[i2] : 0;
    const h00 = gram[i0 * k + i0] + diagReg[i0] + (hasAdc ? p0 * p0 : 0);
    const h11 = gram[i1 * k + i1] + diagReg[i1] + (hasAdc ? p1 * p1 : 0);
    const h22 = gram[i2 * k + i2] + diagReg[i2] + (hasAdc ? p2 * p2 : 0);
    const h01 = gram[i0 * k + i1] + (hasAdc ? p0 * p1 : 0);
    const h02 = gram[i0 * k + i2] + (hasAdc ? p0 * p2 : 0);
    const h12 = gram[i1 * k + i2] + (hasAdc ? p1 * p2 : 0);
    const b00 = h00 + h22 - 2 * h02;
    const b11 = h11 + h22 - 2 * h12;
    const b01 = h01 + h22 - h02 - h12;
    const det = b00 * b11 - b01 * b01;
    if (det <= 1e-18) return false;
    const r0 = yDotA[i0] - 0.5 * linCost[i0] - (hasAdc ? adcOffset * p0 : 0);
    const r1 = yDotA[i1] - 0.5 * linCost[i1] - (hasAdc ? adcOffset * p1 : 0);
    const r2 = yDotA[i2] - 0.5 * linCost[i2] - (hasAdc ? adcOffset * p2 : 0);
    const c0 = h22 - h02 + r0 - r2;
    const c1 = h22 - h12 + r1 - r2;
    const invDet = 1 / det;
    const w0 = (b11 * c0 - b01 * c1) * invDet;
    const w1 = (b00 * c1 - b01 * c0) * invDet;
    if (!Number.isFinite(w0) || !Number.isFinite(w1)) return false;
    outSol[0] = w0;
    outSol[1] = w1;
    outSol[2] = 1 - w0 - w1;
    return true;
  }
  const m = s + 1;
  for (let a = 0; a < s; a++) {
    const ia = active[a];
    const rowOff = ia * k;
    const pa = hasAdc ? penVec[ia] : 0;
    mat[a * m + a] = gram[rowOff + ia] + diagReg[ia] + (hasAdc ? pa * pa : 0);
    for (let b = a + 1; b < s; b++) {
      const ib = active[b];
      const val = gram[rowOff + ib] + (hasAdc ? pa * penVec[ib] : 0);
      mat[a * m + b] = val;
      mat[b * m + a] = val;
    }
    mat[a * m + s] = 1;
    mat[s * m + a] = 1;
    rhs[a] = yDotA[ia] - 0.5 * linCost[ia] - (hasAdc ? adcOffset * pa : 0);
  }
  mat[s * m + s] = 0;
  rhs[s] = 1;

  for (let col = 0; col < m; col++) {
    let pivRow = col;
    let pivAbs = Math.abs(mat[col * m + col]);
    for (let r = col + 1; r < m; r++) {
      const v = Math.abs(mat[r * m + col]);
      if (v > pivAbs) {
        pivAbs = v;
        pivRow = r;
      }
    }
    if (pivAbs < 1e-13) return false;
    if (pivRow !== col) {
      for (let c = col; c < m; c++) {
        const tmp = mat[col * m + c];
        mat[col * m + c] = mat[pivRow * m + c];
        mat[pivRow * m + c] = tmp;
      }
      const tmpR = rhs[col];
      rhs[col] = rhs[pivRow];
      rhs[pivRow] = tmpR;
    }
    const inv = 1 / mat[col * m + col];
    for (let r = col + 1; r < m; r++) {
      const factor = mat[r * m + col] * inv;
      if (factor === 0) continue;
      for (let c = col + 1; c < m; c++) mat[r * m + c] -= factor * mat[col * m + c];
      rhs[r] -= factor * rhs[col];
    }
  }
  for (let r = m - 1; r >= 0; r--) {
    let sum = rhs[r];
    for (let c = r + 1; c < m; c++) sum -= mat[r * m + c] * outSol[c];
    const v = sum / mat[r * m + r];
    if (!Number.isFinite(v)) return false;
    outSol[r] = v;
  }
  return true;
}

export interface WeightedCoordItem {
  readonly coords: G25Vector;
  readonly n?: number;
  readonly lat?: number;
  readonly lon?: number;
}

function euclideanDist25(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let d = 0; d < G25_DIMENSIONS; d++) {
    const df = a[d] - b[d];
    sum += df * df;
  }
  return Math.sqrt(sum);
}

function coordinateWiseMedian25(vecs: readonly (readonly number[])[]): number[] {
  const n = vecs.length;
  const out = new Array<number>(G25_DIMENSIONS).fill(0);
  if (n === 0) return out;
  if (n === 1) {
    for (let d = 0; d < G25_DIMENSIONS; d++) out[d] = vecs[0][d];
    return out;
  }
  const buf = new Float64Array(n);
  const mid = n >> 1;
  const odd = (n & 1) === 1;
  for (let d = 0; d < G25_DIMENSIONS; d++) {
    for (let i = 0; i < n; i++) buf[i] = vecs[i][d];
    buf.sort();
    out[d] = odd ? buf[mid] : 0.5 * (buf[mid - 1] + buf[mid]);
  }
  return out;
}

/**
 * Compute an unweighted site centroid within a single homogeneous subgroup.
 */
export function weightedSubgroupCentroid(
  items: readonly WeightedCoordItem[],
): G25Vector {
  const out = new Array<number>(G25_DIMENSIONS).fill(0);
  const nItems = items.length;
  if (nItems === 0) return out as unknown as G25Vector;
  for (let i = 0; i < nItems; i++) {
    const c = items[i].coords;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      out[d] += c[d];
    }
  }
  const inv = 1 / nItems;
  for (let d = 0; d < G25_DIMENSIONS; d++) out[d] *= inv;
  return out as unknown as G25Vector;
}

/**
 * Compute a subgroup-stratified `min(sqrt(count_s), cap)`-capped centroid:
 * each constituent subgroup is first reduced to its subgroup centroid, then constituent
 * subgroups are combined with `min(sqrt(count_s), cap)` stratum weights so heavily
 * sampled subregions cannot pull parent centroids off-center. For single-subgroup calls
 * (`subgroups.size === 1`), reduces identically to the subgroup mean.
 */
export function weightedStratifiedCentroid(
  subgroups: ReadonlyMap<string, readonly WeightedCoordItem[]>,
  cap: number = DEFAULT_CENTROID_WEIGHT_CAP,
): G25Vector {
  const out = new Array<number>(G25_DIMENSIONS).fill(0);
  const effCap = Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_CENTROID_WEIGHT_CAP;
  let wSum = 0;
  for (const list of subgroups.values()) {
    if (list.length === 0) continue;
    const subCent = weightedSubgroupCentroid(list);
    const w = Math.min(Math.sqrt(list.length), effCap);
    wSum += w;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      out[d] += w * subCent[d];
    }
  }
  if (wSum > 0) {
    const inv = 1 / wSum;
    for (let d = 0; d < G25_DIMENSIONS; d++) out[d] *= inv;
  }
  return out as unknown as G25Vector;
}

/**
 * Compute a subgroup-stratified spherical geographic centroid (`min(sqrt(count_s), cap)`-weighted)
 * using 3D unit-sphere vectors so antimeridian crossings wrap cleanly without longitudinal distortion.
 */
export function weightedStratifiedGeoCentroid(
  subgroups: ReadonlyMap<string, readonly WeightedCoordItem[]>,
  cap: number = DEFAULT_CENTROID_WEIGHT_CAP,
): { readonly lat: number; readonly lon: number } | undefined {
  const effCap = Number.isFinite(cap) && cap > 0 ? cap : DEFAULT_CENTROID_WEIGHT_CAP;
  let gx = 0;
  let gy = 0;
  let gz = 0;
  let wSum = 0;
  for (const list of subgroups.values()) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let validCount = 0;
    for (let i = 0; i < list.length; i++) {
      const lat = list[i].lat;
      const lon = list[i].lon;
      if (
        lat === undefined ||
        lon === undefined ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        continue;
      }
      const la = lat * DEG_TO_RAD;
      const lo = lon * DEG_TO_RAD;
      const cosLa = Math.cos(la);
      sx += cosLa * Math.cos(lo);
      sy += cosLa * Math.sin(lo);
      sz += Math.sin(la);
      validCount += 1;
    }
    if (validCount === 0) continue;
    const mag = Math.sqrt(sx * sx + sy * sy + sz * sz);
    if (mag <= 1e-12) continue;
    const w = Math.min(Math.sqrt(validCount), effCap);
    const invM = w / mag;
    gx += sx * invM;
    gy += sy * invM;
    gz += sz * invM;
    wSum += w;
  }
  if (wSum <= 0) return undefined;
  const norm = Math.sqrt(gx * gx + gy * gy + gz * gz);
  if (norm <= 1e-12) return undefined;
  const lat = Math.atan2(gz, Math.sqrt(gx * gx + gy * gy)) * RAD_TO_DEG;
  const lon = Math.atan2(gy, gx) * RAD_TO_DEG;
  return { lat: Object.is(lat, -0) ? 0 : lat, lon: Object.is(lon, -0) ? 0 : lon };
}

/** Build a stratified `SourceSample` centroid carrying both 25D G25 coordinates and spherical `(lat, lon)`. */
export function makeStratifiedCentroidSample(
  id: string,
  group: string,
  subgroups: ReadonlyMap<string, readonly WeightedCoordItem[]>,
  cap: number = DEFAULT_CENTROID_WEIGHT_CAP,
): SourceSample {
  const geo = weightedStratifiedGeoCentroid(subgroups, cap);
  let sampleCount = 0;
  let hasExplicitN = false;
  for (const list of subgroups.values()) {
    for (let i = 0; i < list.length; i++) {
      const nVal = list[i].n;
      if (nVal !== undefined && Number.isFinite(nVal) && nVal > 0) {
        hasExplicitN = true;
        sampleCount += nVal;
      } else {
        sampleCount += 1;
      }
    }
  }
  return {
    id,
    label: `${group}:Centroid`,
    group,
    coords: weightedStratifiedCentroid(subgroups, cap),
    ...(hasExplicitN && Number.isFinite(sampleCount) ? { sampleCount } : {}),
    ...(geo ? { lat: geo.lat, lon: geo.lon } : {}),
  };
}

export interface PreparedRegularizedSimplex {
  readonly sources: readonly SourceSample[];
  readonly k: number;
  readonly coordsFlat: Float64Array;
  readonly gram: Float64Array;
  readonly normSq: Float64Array;
  readonly sourceLats: Float64Array;
  readonly sourceLons: Float64Array;
  readonly hasGeoCoords: boolean;
  /** O(1) lookup from unique source group name to its index (populated when source groups are unique). */
  readonly uniqueGroupIndex: ReadonlyMap<string, number> | null;
  readonly workspace: {
    readonly yDotA: Float64Array;
    readonly distsSq: Float64Array;
    readonly penVec: Float64Array;
    readonly diagReg: Float64Array;
    readonly linCost: Float64Array;
    readonly wCur: Float64Array;
    readonly gw: Float64Array;
    readonly trialW: Float64Array;
    readonly allowedMask: Uint8Array;
    readonly trialAllowed: Uint8Array;
    readonly elig: Int32Array;
    readonly active: Int32Array;
    readonly inActive: Uint8Array;
    readonly kktMat: Float64Array;
    readonly kktRhs: Float64Array;
    readonly kktSol: Float64Array;
    readonly floors: Float64Array;
    readonly subLb: Float64Array;
    readonly shiftedY: Float64Array;
    readonly shiftDotA: Float64Array;
    readonly shiftLin: Float64Array;
    lastYSq: number;
  };
}

export interface RegularizedSimplexOptions {
  readonly tikhonovLambda?: number;
  readonly distancePriorLambda?: number;
  readonly distancePriorScale?: number;
  readonly geodesicPriorLambda?: number;
  readonly geodesicScaleKm?: number;
  readonly targetLat?: number;
  readonly targetLon?: number;
  readonly adcPenalty?: AdcPenalty;
  readonly lowerBounds?: Readonly<Record<string, number>> | Float64Array;
  readonly allowedMask?: Uint8Array;
  readonly excludedMask?: Uint8Array;
  /** Internal fast path: reuse workspace target projections from an earlier call for the same target. */
  readonly reuseTargetPrecomp?: { readonly ySq: number };
}

export interface RegularizedSimplexSolution {
  readonly weights: Float64Array;
  readonly distance: number;
  readonly objective: number;
  readonly weightedDistSq: number;
}

/** Precompute K x K Gram matrix and reusable scratch buffers for regularized simplex fitting. */
export function prepareRegularizedSimplex(
  sources: readonly SourceSample[],
): PreparedRegularizedSimplex {
  const k = sources.length;
  const coordsFlat = new Float64Array(k * G25_DIMENSIONS);
  const gram = new Float64Array(k * k);
  const normSq = new Float64Array(k);
  const sourceLats = new Float64Array(k);
  const sourceLons = new Float64Array(k);
  let hasGeoCoords = false;

  for (let i = 0; i < k; i++) {
    const src = sources[i];
    const c = src.coords;
    const off = i * G25_DIMENSIONS;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      coordsFlat[off + d] = c[d];
    }
    const rawLat = src.lat ?? src.cohort?.lat;
    const rawLon = src.lon ?? src.cohort?.lon;
    if (
      rawLat !== undefined &&
      rawLon !== undefined &&
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLon) &&
      rawLat >= -90 &&
      rawLat <= 90 &&
      rawLon >= -180 &&
      rawLon <= 180
    ) {
      sourceLats[i] = rawLat;
      sourceLons[i] = rawLon;
      hasGeoCoords = true;
    } else {
      sourceLats[i] = Number.NaN;
      sourceLons[i] = Number.NaN;
    }
  }
  for (let i = 0; i < k; i++) {
    const iOff = i * G25_DIMENSIONS;
    for (let j = i; j < k; j++) {
      const jOff = j * G25_DIMENSIONS;
      let dot = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        dot += coordsFlat[iOff + d] * coordsFlat[jOff + d];
      }
      gram[i * k + j] = dot;
      gram[j * k + i] = dot;
    }
    normSq[i] = gram[i * k + i];
  }

  const grpIdx = new Map<string, number>();
  let allUnique = true;
  for (let i = 0; i < k; i++) {
    const g = sources[i].group;
    if (grpIdx.has(g)) {
      allUnique = false;
      break;
    }
    grpIdx.set(g, i);
  }

  const kktDim = MAX_KKT_S + 1;
  return {
    sources,
    k,
    coordsFlat,
    gram,
    normSq,
    sourceLats,
    sourceLons,
    hasGeoCoords,
    uniqueGroupIndex: allUnique ? grpIdx : null,
    workspace: {
      yDotA: new Float64Array(k),
      distsSq: new Float64Array(k),
      penVec: new Float64Array(k),
      diagReg: new Float64Array(k),
      linCost: new Float64Array(k),
      wCur: new Float64Array(k),
      gw: new Float64Array(k),
      trialW: new Float64Array(k),
      allowedMask: new Uint8Array(k),
      trialAllowed: new Uint8Array(k),
      elig: new Int32Array(k),
      active: new Int32Array(k),
      inActive: new Uint8Array(k),
      kktMat: new Float64Array(kktDim * kktDim),
      kktRhs: new Float64Array(kktDim),
      kktSol: new Float64Array(kktDim),
      floors: new Float64Array(k),
      subLb: new Float64Array(k),
      shiftedY: new Float64Array(G25_DIMENSIONS),
      shiftDotA: new Float64Array(k),
      shiftLin: new Float64Array(k),
      lastYSq: 0,
    },
  };
}

function solveShiftedCore(
  prepared: PreparedRegularizedSimplex,
  ySq: number,
  yDotA: Float64Array,
  distsSq: Float64Array,
  diagReg: Float64Array,
  linCost: Float64Array,
  penVec: Float64Array,
  hasAdc: boolean,
  adcOffset: number,
  allowedMask: Uint8Array | undefined,
  excludedMask: Uint8Array | undefined,
  outWeights: Float64Array,
): { readonly distance: number; readonly objective: number; readonly weightedDistSq: number } {
  const { k, gram, workspace } = prepared;
  const { gw, elig, active, inActive, kktMat, kktRhs, kktSol } = workspace;

  let eLen = 0;
  let bestI = -1;
  let bestObj = Infinity;
  for (let i = 0; i < k; i++) {
    if (allowedMask && !allowedMask[i]) continue;
    if (excludedMask && excludedMask[i]) continue;
    elig[eLen++] = i;
    const gii = gram[i * k + i] + diagReg[i];
    const pTerm = hasAdc ? (penVec[i] + adcOffset) * (penVec[i] + adcOffset) : 0;
    const obj = gii - 2 * yDotA[i] + ySq + linCost[i] + pTerm;
    if (obj < bestObj) {
      bestObj = obj;
      bestI = i;
    }
  }
  outWeights.fill(0);
  if (bestI < 0) {
    return { distance: Math.sqrt(Math.max(0, ySq)), objective: ySq, weightedDistSq: ySq };
  }

  outWeights[bestI] = 1;
  inActive.fill(0);
  active[0] = bestI;
  inActive[bestI] = 1;
  let sCount = 1;
  let spCur = hasAdc ? penVec[bestI] : 0;
  let converged = eLen === 1;

  // Phase 1: Exact Active-Set KKT Newton from s = 1 (converges in ~4-8 steps for K <= 80).
  const maxAsIters = Math.min(48, Math.max(16, eLen * 2));
  for (let asIter = 0; !converged && asIter < maxAsIters && sCount <= MAX_KKT_S; asIter++) {
    if (sCount === 1) {
      const i0 = active[0];
      outWeights[i0] = 1;
      spCur = hasAdc ? penVec[i0] : 0;
      const spEff = hasAdc ? spCur + adcOffset : 0;
      const g0 = 2 * (gram[i0 * k + i0] + diagReg[i0] - yDotA[i0] + (hasAdc ? spEff * penVec[i0] : 0)) + linCost[i0];
      let minGrad = g0;
      let bestAdd = -1;
      for (let ei = 0; ei < eLen; ei++) {
        const j = elig[ei];
        if (j === i0) continue;
        const gj = 2 * (gram[j * k + i0] - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
        if (gj < minGrad) {
          minGrad = gj;
          bestAdd = j;
        }
      }
      if (g0 - minGrad <= FW_TOL || bestAdd < 0) {
        converged = true;
        break;
      }
      active[sCount++] = bestAdd;
      inActive[bestAdd] = 1;
      continue;
    }

    if (
      !solveSmallKkt(
        active,
        sCount,
        k,
        gram,
        diagReg,
        penVec,
        hasAdc,
        adcOffset,
        yDotA,
        linCost,
        kktMat,
        kktRhs,
        kktSol,
      )
    ) {
      break;
    }

    let allPos = true;
    for (let a = 0; a < sCount; a++) {
      if (kktSol[a] <= 1e-13) {
        allPos = false;
        break;
      }
    }

    if (allPos) {
      let sumK = 0;
      for (let a = 0; a < sCount; a++) sumK += kktSol[a];
      const invK = sumK > 0 ? 1 / sumK : 1;
      for (let ei = 0; ei < eLen; ei++) outWeights[elig[ei]] = 0;
      spCur = 0;
      for (let a = 0; a < sCount; a++) {
        const ia = active[a];
        const wv = kktSol[a] * invK;
        outWeights[ia] = wv;
        if (hasAdc) spCur += penVec[ia] * wv;
      }
      const spEff = hasAdc ? spCur + adcOffset : 0;
      let gradDotW = 0;
      let minGrad = Infinity;
      let minInactiveGrad = Infinity;
      let bestAdd = -1;
      if (sCount === 2) {
        const i0 = active[0], w0 = outWeights[i0];
        const i1 = active[1], w1 = outWeights[i1];
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          const wj = outWeights[j];
          const acc = gram[rowOff + i0] * w0 + gram[rowOff + i1] * w1 + (wj > 0 ? diagReg[j] * wj : 0);
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      } else if (sCount === 3) {
        const i0 = active[0], w0 = outWeights[i0];
        const i1 = active[1], w1 = outWeights[i1];
        const i2 = active[2], w2 = outWeights[i2];
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          const wj = outWeights[j];
          const acc =
            gram[rowOff + i0] * w0 +
            gram[rowOff + i1] * w1 +
            gram[rowOff + i2] * w2 +
            (wj > 0 ? diagReg[j] * wj : 0);
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      } else if (sCount === 4) {
        const i0 = active[0], w0 = outWeights[i0];
        const i1 = active[1], w1 = outWeights[i1];
        const i2 = active[2], w2 = outWeights[i2];
        const i3 = active[3], w3 = outWeights[i3];
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          const wj = outWeights[j];
          const acc =
            gram[rowOff + i0] * w0 +
            gram[rowOff + i1] * w1 +
            gram[rowOff + i2] * w2 +
            gram[rowOff + i3] * w3 +
            (wj > 0 ? diagReg[j] * wj : 0);
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      } else if (sCount === 5) {
        const i0 = active[0], w0 = outWeights[i0];
        const i1 = active[1], w1 = outWeights[i1];
        const i2 = active[2], w2 = outWeights[i2];
        const i3 = active[3], w3 = outWeights[i3];
        const i4 = active[4], w4 = outWeights[i4];
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          const wj = outWeights[j];
          const acc =
            gram[rowOff + i0] * w0 +
            gram[rowOff + i1] * w1 +
            gram[rowOff + i2] * w2 +
            gram[rowOff + i3] * w3 +
            gram[rowOff + i4] * w4 +
            (wj > 0 ? diagReg[j] * wj : 0);
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      } else if (sCount === 6) {
        const i0 = active[0], w0 = outWeights[i0];
        const i1 = active[1], w1 = outWeights[i1];
        const i2 = active[2], w2 = outWeights[i2];
        const i3 = active[3], w3 = outWeights[i3];
        const i4 = active[4], w4 = outWeights[i4];
        const i5 = active[5], w5 = outWeights[i5];
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          const wj = outWeights[j];
          const acc =
            gram[rowOff + i0] * w0 +
            gram[rowOff + i1] * w1 +
            gram[rowOff + i2] * w2 +
            gram[rowOff + i3] * w3 +
            gram[rowOff + i4] * w4 +
            gram[rowOff + i5] * w5 +
            (wj > 0 ? diagReg[j] * wj : 0);
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      } else {
        for (let ei = 0; ei < eLen; ei++) {
          const j = elig[ei];
          const rowOff = j * k;
          let acc = 0;
          for (let a = 0; a < sCount; a++) {
            const ia = active[a];
            acc += gram[rowOff + ia] * outWeights[ia];
          }
          const wj = outWeights[j];
          if (wj > 0) acc += diagReg[j] * wj;
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spEff * penVec[j] : 0)) + linCost[j];
          gradDotW += gj * wj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < minInactiveGrad) {
            minInactiveGrad = gj;
            bestAdd = j;
          }
        }
      }
      if (gradDotW - minGrad <= FW_TOL) {
        converged = true;
        break;
      }
      if (bestAdd < 0) break;
      active[sCount++] = bestAdd;
      inActive[bestAdd] = 1;
    } else {
      let alpha = 1;
      let dropPos = -1;
      for (let a = 0; a < sCount; a++) {
        const ia = active[a];
        const uVal = kktSol[a];
        if (uVal <= 1e-13) {
          const wi = outWeights[ia];
          const denom = wi - uVal;
          const ratio = denom > 1e-18 ? wi / denom : 0;
          if (ratio < alpha) {
            alpha = ratio;
            dropPos = a;
          }
        }
      }
      if (dropPos < 0) break;
      let sumStep = 0;
      for (let a = 0; a < sCount; a++) {
        const ia = active[a];
        const nv = a === dropPos ? 0 : outWeights[ia] + alpha * (kktSol[a] - outWeights[ia]);
        const clamped = nv > 1e-14 ? nv : 0;
        outWeights[ia] = clamped;
        sumStep += clamped;
      }
      if (sumStep > 0 && Math.abs(sumStep - 1) > 1e-14) {
        const invS = 1 / sumStep;
        for (let a = 0; a < sCount; a++) outWeights[active[a]] *= invS;
      }
      const dropped = active[dropPos];
      outWeights[dropped] = 0;
      inActive[dropped] = 0;
      active[dropPos] = active[--sCount];
      // Clean any other zeroed active members
      let dst = 0;
      for (let a = 0; a < sCount; a++) {
        const ia = active[a];
        if (outWeights[ia] > 1e-14) {
          active[dst++] = ia;
        } else {
          outWeights[ia] = 0;
          inActive[ia] = 0;
        }
      }
      sCount = dst;
      if (sCount === 0) {
        outWeights[bestI] = 1;
        active[0] = bestI;
        inActive[bestI] = 1;
        sCount = 1;
      }
    }
  }

  // Phase 2: Bounded Pairwise Frank-Wolfe fallback only if KKT exited early (singular or s > MAX_KKT_S).
  if (!converged) {
    spCur = 0;
    for (let ei = 0; ei < eLen; ei++) {
      const m = elig[ei];
      if (hasAdc && outWeights[m] > 0) spCur += penVec[m] * outWeights[m];
      let acc = 0;
      const rowOff = m * k;
      for (let ej = 0; ej < eLen; ej++) {
        const j = elig[ej];
        const wj = outWeights[j];
        if (wj > 0) acc += (gram[rowOff + j] + (m === j ? diagReg[m] : 0)) * wj;
      }
      gw[m] = acc;
    }
    for (let iter = 0; iter < FW_MAX_ITERS; iter++) {
      let minGrad = Infinity;
      let jIdx = -1;
      let maxActGrad = -Infinity;
      let iIdx = -1;
      const spEff = hasAdc ? spCur + adcOffset : 0;
      for (let ei = 0; ei < eLen; ei++) {
        const i = elig[ei];
        const g = 2 * (gw[i] - yDotA[i] + (hasAdc ? spEff * penVec[i] : 0)) + linCost[i];
        if (g < minGrad) {
          minGrad = g;
          jIdx = i;
        }
        if (outWeights[i] > 1e-12 && g > maxActGrad) {
          maxActGrad = g;
          iIdx = i;
        }
      }
      if (jIdx < 0 || iIdx < 0 || maxActGrad - minGrad <= FW_TOL) break;
      const dp = hasAdc ? penVec[jIdx] - penVec[iIdx] : 0;
      const denom =
        2 *
        (gram[iIdx * k + iIdx] +
          diagReg[iIdx] +
          gram[jIdx * k + jIdx] +
          diagReg[jIdx] -
          2 * gram[iIdx * k + jIdx] +
          dp * dp);
      if (denom <= 1e-20) break;
      const step = Math.min(outWeights[iIdx], (maxActGrad - minGrad) / denom);
      if (step <= 1e-14) break;
      outWeights[iIdx] -= step;
      if (outWeights[iIdx] < 1e-14) outWeights[iIdx] = 0;
      outWeights[jIdx] += step;
      for (let ei = 0; ei < eLen; ei++) {
        const m = elig[ei];
        const dm =
          gram[m * k + jIdx] -
          gram[m * k + iIdx] +
          (m === jIdx ? diagReg[m] : 0) -
          (m === iIdx ? diagReg[m] : 0);
        gw[m] += step * dm;
      }
      if (hasAdc) spCur += step * dp;
    }
  }

  let wSum = 0;
  let maxW = -1;
  let maxIdx = bestI;
  let aLen = 0;
  for (let ei = 0; ei < eLen; ei++) {
    const i = elig[ei];
    if (outWeights[i] > maxW) {
      maxW = outWeights[i];
      maxIdx = i;
    }
    if (outWeights[i] < WEIGHT_DUST_EPS) {
      outWeights[i] = 0;
    } else {
      wSum += outWeights[i];
      active[aLen++] = i;
    }
  }
  if (wSum > 0) {
    const inv = 1 / wSum;
    for (let a = 0; a < aLen; a++) outWeights[active[a]] *= inv;
  } else {
    outWeights[maxIdx] = 1;
    active[0] = maxIdx;
    aLen = 1;
  }

  let wGw = 0;
  let wDotY = 0;
  let regPen = 0;
  let wDistSq = 0;
  let spFinal = 0;
  for (let a = 0; a < aLen; a++) {
    const i = active[a];
    const wi = outWeights[i];
    wDotY += wi * yDotA[i];
    regPen += diagReg[i] * wi * wi + linCost[i] * wi;
    wDistSq += distsSq[i] * wi;
    if (hasAdc) spFinal += penVec[i] * wi;
    const rowOff = i * k;
    let rowSum = 0;
    for (let b = 0; b < aLen; b++) {
      const j = active[b];
      rowSum += gram[rowOff + j] * outWeights[j];
    }
    wGw += wi * rowSum;
  }
  const distSq = Math.max(0, wGw - 2 * wDotY + ySq);
  const adcPen = hasAdc ? (spFinal + adcOffset) * (spFinal + adcOffset) : 0;
  return {
    distance: Math.sqrt(distSq),
    objective: distSq + regPen + adcPen,
    weightedDistSq: wDistSq,
  };
}

/**
 * Solve the convex full-rank distance-weighted Tikhonov simplex QP:
 *   min_{w >= 0, sum(w) = 1} ||A w - y||_2^2 + lambda_tik * sum(d_i^2 * w_i^2)
 *                            + lambda_lin * sum(d_i^2 * w_i) + (p^T w)^2
 * where d_i = ||a_i - y||_2 is fixed from the full target-source geometry.
 */
export function solveRegularizedSimplex(
  prepared: PreparedRegularizedSimplex,
  targetCoords: G25Vector,
  options: RegularizedSimplexOptions = {},
): RegularizedSimplexSolution {
  const { k, coordsFlat, normSq, workspace } = prepared;
  if (k === 0) {
    let ySq0 = 0;
    for (let d = 0; d < G25_DIMENSIONS; d++) ySq0 += targetCoords[d] * targetCoords[d];
    return {
      weights: new Float64Array(0),
      distance: Math.sqrt(ySq0),
      objective: ySq0,
      weightedDistSq: ySq0,
    };
  }

  const rawTik = options.tikhonovLambda;
  const lambdaTik =
    rawTik === undefined
      ? DEFAULT_TIKHONOV_LAMBDA
      : Number.isFinite(rawTik) && rawTik >= 0
        ? rawTik
        : DEFAULT_TIKHONOV_LAMBDA;
  const rawAdc = options.adcPenalty;
  const adcPenalty =
    rawAdc !== undefined && Number.isFinite(rawAdc) && rawAdc >= 0 ? rawAdc : 0;
  const hasAdc = adcPenalty > 0;
  const halfAdc = 0.5 * adcPenalty;
  const rawLin = options.distancePriorLambda;
  const lambdaLin =
    rawLin === undefined
      ? DEFAULT_DISTANCE_PRIOR_LAMBDA
      : Number.isFinite(rawLin) && rawLin >= 0
        ? rawLin
        : DEFAULT_DISTANCE_PRIOR_LAMBDA;
  const rawDistScale = options.distancePriorScale;
  const distPriorScale =
    rawDistScale === undefined
      ? DEFAULT_DISTANCE_PRIOR_SCALE
      : rawDistScale === Infinity || (Number.isFinite(rawDistScale) && rawDistScale > 0)
        ? rawDistScale
        : DEFAULT_DISTANCE_PRIOR_SCALE;
  const rawGeo = options.geodesicPriorLambda;
  const lambdaGeo =
    rawGeo === undefined
      ? DEFAULT_GEODESIC_PRIOR_LAMBDA
      : Number.isFinite(rawGeo) && rawGeo >= 0
        ? rawGeo
        : DEFAULT_GEODESIC_PRIOR_LAMBDA;
  const rawGeoScale = options.geodesicScaleKm;
  const geoScaleKm =
    rawGeoScale !== undefined && Number.isFinite(rawGeoScale) && rawGeoScale > 0
      ? rawGeoScale
      : DEFAULT_GEODESIC_SCALE_KM;
  const targetLat = options.targetLat;
  const targetLon = options.targetLon;
  const useGeo =
    lambdaGeo > 0 &&
    prepared.hasGeoCoords &&
    targetLat !== undefined &&
    targetLon !== undefined &&
    Number.isFinite(targetLat) &&
    Number.isFinite(targetLon) &&
    targetLat >= -90 &&
    targetLat <= 90 &&
    targetLon >= -180 &&
    targetLon <= 180;

  const { yDotA, distsSq, penVec, diagReg, linCost, wCur } = workspace;
  let ySq: number;
  if (options.reuseTargetPrecomp) {
    ySq = options.reuseTargetPrecomp.ySq;
  } else {
    const t0 = targetCoords[0], t1 = targetCoords[1], t2 = targetCoords[2], t3 = targetCoords[3], t4 = targetCoords[4];
    const t5 = targetCoords[5], t6 = targetCoords[6], t7 = targetCoords[7], t8 = targetCoords[8], t9 = targetCoords[9];
    const t10 = targetCoords[10], t11 = targetCoords[11], t12 = targetCoords[12], t13 = targetCoords[13], t14 = targetCoords[14];
    const t15 = targetCoords[15], t16 = targetCoords[16], t17 = targetCoords[17], t18 = targetCoords[18], t19 = targetCoords[19];
    const t20 = targetCoords[20], t21 = targetCoords[21], t22 = targetCoords[22], t23 = targetCoords[23], t24 = targetCoords[24];
    ySq =
      t0 * t0 + t1 * t1 + t2 * t2 + t3 * t3 + t4 * t4 +
      t5 * t5 + t6 * t6 + t7 * t7 + t8 * t8 + t9 * t9 +
      t10 * t10 + t11 * t11 + t12 * t12 + t13 * t13 + t14 * t14 +
      t15 * t15 + t16 * t16 + t17 * t17 + t18 * t18 + t19 * t19 +
      t20 * t20 + t21 * t21 + t22 * t22 + t23 * t23 + t24 * t24;
    workspace.lastYSq = ySq;
    const { sourceLats, sourceLons } = prepared;
    for (let i = 0; i < k; i++) {
      const o = i * G25_DIMENSIONS;
      const dot =
        coordsFlat[o] * t0 + coordsFlat[o + 1] * t1 + coordsFlat[o + 2] * t2 + coordsFlat[o + 3] * t3 + coordsFlat[o + 4] * t4 +
        coordsFlat[o + 5] * t5 + coordsFlat[o + 6] * t6 + coordsFlat[o + 7] * t7 + coordsFlat[o + 8] * t8 + coordsFlat[o + 9] * t9 +
        coordsFlat[o + 10] * t10 + coordsFlat[o + 11] * t11 + coordsFlat[o + 12] * t12 + coordsFlat[o + 13] * t13 + coordsFlat[o + 14] * t14 +
        coordsFlat[o + 15] * t15 + coordsFlat[o + 16] * t16 + coordsFlat[o + 17] * t17 + coordsFlat[o + 18] * t18 + coordsFlat[o + 19] * t19 +
        coordsFlat[o + 20] * t20 + coordsFlat[o + 21] * t21 + coordsFlat[o + 22] * t22 + coordsFlat[o + 23] * t23 + coordsFlat[o + 24] * t24;
      yDotA[i] = dot;
      const dSq = Math.max(0, normSq[i] + ySq - 2 * dot);
      distsSq[i] = dSq;
      diagReg[i] = lambdaTik * dSq;
      let geoTerm = 0;
      if (useGeo) {
        const sLat = sourceLats[i];
        const sLon = sourceLons[i];
        if (Number.isFinite(sLat) && Number.isFinite(sLon)) {
          geoTerm = lambdaGeo * geodesicSaturationPenalty(haversineDistanceKm(targetLat, targetLon, sLat, sLon), geoScaleKm);
        } else {
          // Neutral half-saturation penalty prevents unlocated sources on partial-coordinate panels from acting as 0 km colocated.
          geoTerm = 0.5 * lambdaGeo;
        }
      }
      linCost[i] = lambdaLin * rationalDistancePriorCost(dSq, distPriorScale) + geoTerm;
      penVec[i] = hasAdc ? halfAdc * Math.sqrt(dSq) : 0;
    }
  }

  const lowerBounds = options.lowerBounds;
  if (lowerBounds) {
    const { floors, shiftDotA, shiftLin } = workspace;
    const aMask = options.allowedMask;
    const eMask = options.excludedMask;
    floors.fill(0);
    let sumL = 0;
    if (lowerBounds instanceof Float64Array) {
      for (let i = 0; i < k && i < lowerBounds.length; i++) {
        if ((aMask && !aMask[i]) || (eMask && eMask[i])) continue;
        const v = lowerBounds[i];
        if (Number.isFinite(v) && v > 0) {
          floors[i] = v;
          sumL += v;
        }
      }
    } else if (prepared.uniqueGroupIndex) {
      const idxMap = prepared.uniqueGroupIndex;
      for (const grp in lowerBounds) {
        if (!Object.prototype.hasOwnProperty.call(lowerBounds, grp)) continue;
        const v = lowerBounds[grp];
        if (Number.isFinite(v) && v > 0) {
          const idx = idxMap.get(grp);
          if (idx !== undefined && !(aMask && !aMask[idx]) && !(eMask && eMask[idx])) {
            floors[idx] = v;
            sumL += v;
          }
        }
      }
    } else {
      for (const grp in lowerBounds) {
        if (!Object.prototype.hasOwnProperty.call(lowerBounds, grp)) continue;
        const v = lowerBounds[grp];
        if (!Number.isFinite(v) || v <= 0) continue;
        let bestIdx = -1;
        let bestDSq = Infinity;
        for (let i = 0; i < k; i++) {
          if ((aMask && !aMask[i]) || (eMask && eMask[i])) continue;
          if (prepared.sources[i].group !== grp) continue;
          if (distsSq[i] < bestDSq) {
            bestDSq = distsSq[i];
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          floors[bestIdx] = v;
          sumL += v;
        }
      }
    }
    if (sumL > 1e-12) {
      if (sumL > 0.9) {
        const sc = 0.9 / sumL;
        sumL = 0;
        for (let i = 0; i < k; i++) {
          floors[i] *= sc;
          sumL += floors[i];
        }
      }
      const rem = 1 - sumL;
      const invRem = 1 / rem;
      const pinIdx = workspace.active;
      let pinCount = 0;
      let pDotL = 0;
      for (let i = 0; i < k; i++) {
        if (floors[i] > 0) {
          pinIdx[pinCount++] = i;
          if (hasAdc) pDotL += floors[i] * penVec[i];
        }
      }
      const gram = prepared.gram;
      const aMask = options.allowedMask;
      const eMask = options.excludedMask;
      for (let i = 0; i < k; i++) {
        if ((aMask && !aMask[i]) || (eMask && eMask[i])) continue;
        const rowOff = i * k;
        let gDotL = 0;
        for (let p = 0; p < pinCount; p++) {
          const j = pinIdx[p];
          gDotL += floors[j] * gram[rowOff + j];
        }
        shiftDotA[i] = (yDotA[i] - gDotL) * invRem;
        shiftLin[i] = (2 * diagReg[i] * floors[i] + linCost[i]) * invRem;
      }
      solveShiftedCore(
        prepared,
        0,
        shiftDotA,
        distsSq,
        diagReg,
        shiftLin,
        penVec,
        hasAdc,
        hasAdc ? pDotL * invRem : 0,
        options.allowedMask,
        options.excludedMask,
        wCur,
      );
      const weights = new Float64Array(k);
      let wSum = 0;
      const nzIdx = workspace.active;
      let nzCount = 0;
      for (let i = 0; i < k; i++) {
        const wv = floors[i] + rem * wCur[i];
        weights[i] = wv;
        wSum += wv;
        if (wv > 0) nzIdx[nzCount++] = i;
      }
      if (wSum > 0 && Math.abs(wSum - 1) > 1e-12) {
        const invSum = 1 / wSum;
        for (let a = 0; a < nzCount; a++) weights[nzIdx[a]] *= invSum;
      }
      let wGw = 0;
      let wDotY = 0;
      let regPen = 0;
      let wDistSq = 0;
      let spFinal = 0;
      for (let a = 0; a < nzCount; a++) {
        const i = nzIdx[a];
        const wi = weights[i];
        wDotY += wi * yDotA[i];
        regPen += diagReg[i] * wi * wi + linCost[i] * wi;
        wDistSq += distsSq[i] * wi;
        if (hasAdc) spFinal += penVec[i] * wi;
        const rowOff = i * k;
        let rowSum = 0;
        for (let b = 0; b < nzCount; b++) {
          const j = nzIdx[b];
          rowSum += gram[rowOff + j] * weights[j];
        }
        wGw += wi * rowSum;
      }
      const distSq = Math.max(0, wGw - 2 * wDotY + ySq);
      return {
        weights,
        distance: Math.sqrt(distSq),
        objective: distSq + regPen + spFinal * spFinal,
        weightedDistSq: wDistSq,
      };
    }
  }

  const res = solveShiftedCore(
    prepared,
    ySq,
    yDotA,
    distsSq,
    diagReg,
    linCost,
    penVec,
    hasAdc,
    0,
    options.allowedMask,
    options.excludedMask,
    wCur,
  );
  return {
    weights: wCur.slice(),
    distance: res.distance,
    objective: res.objective,
    weightedDistSq: res.weightedDistSq,
  };
}

export interface HierarchicalParsimoniousOptions {
  readonly isSubgroupMode?: boolean;
  readonly tikhonovLambda?: number;
  readonly distancePriorLambda?: number;
  readonly distancePriorScale?: number;
  readonly geodesicPriorLambda?: number;
  readonly geodesicScaleKm?: number;
  readonly targetLat?: number;
  readonly targetLon?: number;
  readonly adcPenalty?: AdcPenalty;
  readonly regretEps?: number;
  readonly maxSources?: number;
  readonly lowerBounds?: Readonly<Record<string, number>>;
  readonly excludedMask?: Uint8Array;
}

export interface HierarchicalParsimoniousResult {
  readonly weights: Float64Array;
  readonly distance: number;
  readonly groupShares: ReadonlyMap<string, number>;
}

/**
 * Universal hierarchical sub-centroid simplex fit + shrinking-support regret-gated
 * parsimonious backward elimination.
 */
export function solveHierarchicalParsimoniousFit(
  prepared: PreparedRegularizedSimplex,
  targetCoords: G25Vector,
  groupBySourceIndex: readonly string[],
  options: HierarchicalParsimoniousOptions = {},
): HierarchicalParsimoniousResult {
  const { k, coordsFlat, normSq } = prepared;
  if (k === 0) {
    let ySq0 = 0;
    for (let d = 0; d < G25_DIMENSIONS; d++) ySq0 += targetCoords[d] * targetCoords[d];
    return { weights: new Float64Array(0), distance: Math.sqrt(ySq0), groupShares: new Map() };
  }

  const isSubgroupMode = Boolean(options.isSubgroupMode);
  const effAdc: AdcPenalty = options.adcPenalty ?? 0;
  const tikhonovLambda = options.tikhonovLambda ?? DEFAULT_TIKHONOV_LAMBDA;
  const distancePriorLambda = options.distancePriorLambda ?? DEFAULT_DISTANCE_PRIOR_LAMBDA;
  const distancePriorScale = options.distancePriorScale;
  const geodesicPriorLambda = options.geodesicPriorLambda;
  const geodesicScaleKm = options.geodesicScaleKm;
  const targetLat = options.targetLat;
  const targetLon = options.targetLon;
  const defaultRegretEps = isSubgroupMode
    ? DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS
    : DEFAULT_PARSIMONY_REGRET_EPS;
  const rawRegretEps =
    options.regretEps !== undefined && Number.isFinite(options.regretEps) && options.regretEps >= 0
      ? options.regretEps
      : defaultRegretEps;
  const defaultMaxSources = isSubgroupMode
    ? DEFAULT_SUBGROUP_PARSIMONY_MAX_SOURCES
    : DEFAULT_PARSIMONY_MAX_SOURCES;
  const maxSources =
    options.maxSources !== undefined && Number.isFinite(options.maxSources) && options.maxSources >= 1
      ? Math.floor(options.maxSources)
      : defaultMaxSources;
  const excludedMask = options.excludedMask;

  let subLowerBounds: Readonly<Record<string, number>> | Float64Array | undefined;
  const protectedGroups = new Set<string>();
  const protectedIdx = prepared.workspace.allowedMask;
  let hasAnyProtected = false;
  if (options.lowerBounds) {
    if (isSubgroupMode) {
      protectedIdx.fill(0);
      if (prepared.uniqueGroupIndex) {
        const idxMap = prepared.uniqueGroupIndex;
        const subLb = prepared.workspace.subLb;
        subLb.fill(0);
        for (const grp in options.lowerBounds) {
          if (!Object.prototype.hasOwnProperty.call(options.lowerBounds, grp)) continue;
          const v = options.lowerBounds[grp];
          if (Number.isFinite(v) && v > 0) {
            const idx = idxMap.get(grp);
            if (idx !== undefined && !(excludedMask && excludedMask[idx])) {
              protectedIdx[idx] = 1;
              subLb[idx] = v;
              protectedGroups.add(grp);
              hasAnyProtected = true;
            }
          }
        }
        if (hasAnyProtected) subLowerBounds = subLb;
      } else {
        for (let i = 0; i < k; i++) {
          if (excludedMask && excludedMask[i]) continue;
          const grp = groupBySourceIndex[i];
          if (!Object.prototype.hasOwnProperty.call(options.lowerBounds, grp)) continue;
          const v = options.lowerBounds[grp];
          if (Number.isFinite(v) && v > 0) {
            protectedIdx[i] = 1;
            protectedGroups.add(grp);
            hasAnyProtected = true;
          }
        }
        if (hasAnyProtected) subLowerBounds = options.lowerBounds;
      }
    } else {
      let ySq = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) ySq += targetCoords[d] * targetCoords[d];
      const lbArr = prepared.workspace.subLb;
      lbArr.fill(0);
      let anyLb = false;
      for (const [grp, rawFloor] of Object.entries(options.lowerBounds)) {
        if (!Number.isFinite(rawFloor) || rawFloor <= 0) continue;
        let bestSub = -1;
        let bestDSq = Infinity;
        for (let i = 0; i < k; i++) {
          if (excludedMask && excludedMask[i]) continue;
          if (groupBySourceIndex[i] !== grp) continue;
          const off = i * G25_DIMENSIONS;
          let dot = 0;
          for (let d = 0; d < G25_DIMENSIONS; d++) dot += coordsFlat[off + d] * targetCoords[d];
          const dSq = Math.max(0, normSq[i] + ySq - 2 * dot);
          if (dSq < bestDSq) {
            bestDSq = dSq;
            bestSub = i;
          }
        }
        if (bestSub >= 0) {
          lbArr[bestSub] = rawFloor;
          protectedGroups.add(grp);
          anyLb = true;
        }
      }
      if (anyLb) subLowerBounds = lbArr;
    }
  }

  let cur = solveRegularizedSimplex(prepared, targetCoords, {
    tikhonovLambda,
    distancePriorLambda,
    distancePriorScale,
    geodesicPriorLambda,
    geodesicScaleKm,
    targetLat,
    targetLon,
    adcPenalty: effAdc,
    lowerBounds: subLowerBounds,
    excludedMask,
  });
  const reuseTargetPrecomp = { ySq: prepared.workspace.lastYSq };

  const applyParsimony = (
    startSol: RegularizedSimplexSolution,
    activeExclMask: Uint8Array | undefined,
  ): RegularizedSimplexSolution => {
    let sol = startSol;
    const baseDist = sol.distance;
    const baseObjRoot = Math.sqrt(Math.max(0, sol.objective));
    const regretEps = baseDist > 0.035 ? Math.min(rawRegretEps, 0.0014) : rawRegretEps;

    let activeCount = 0;
    for (let i = 0; i < k; i++) {
      if (sol.weights[i] >= 0.005) activeCount += 1;
    }

    if (isSubgroupMode && regretEps <= 0) {
      if (activeCount > maxSources) {
        const trialAllowed = prepared.workspace.trialAllowed;
        trialAllowed.fill(0);
        let keptCount = 0;
        if (hasAnyProtected) {
          for (let i = 0; i < k; i++) {
            if (protectedIdx[i] && !(activeExclMask && activeExclMask[i])) {
              trialAllowed[i] = 1;
              keptCount += 1;
            }
          }
        }
        while (keptCount < maxSources) {
          let bestI = -1;
          let bestW = 0.005;
          for (let i = 0; i < k; i++) {
            if (trialAllowed[i] || (activeExclMask && activeExclMask[i])) continue;
            const wi = sol.weights[i];
            if (wi >= bestW) {
              bestW = wi;
              bestI = i;
            }
          }
          if (bestI < 0) break;
          trialAllowed[bestI] = 1;
          keptCount += 1;
        }
        if (keptCount > 0) {
          sol = solveRegularizedSimplex(prepared, targetCoords, {
            tikhonovLambda,
            distancePriorLambda,
            distancePriorScale,
            geodesicPriorLambda,
            geodesicScaleKm,
            targetLat,
            targetLon,
            adcPenalty: effAdc,
            lowerBounds: subLowerBounds,
            allowedMask: trialAllowed,
            excludedMask: activeExclMask,
            reuseTargetPrecomp,
          });
        }
      }
      return sol;
    }

    const aggByGroup = new Map<string, number>();
    for (let i = 0; i < k; i++) {
      const wi = sol.weights[i];
      if (wi > 0) {
        const g = groupBySourceIndex[i];
        aggByGroup.set(g, (aggByGroup.get(g) ?? 0) + wi);
      }
    }
    const activeGroups = new Set<string>();
    let hasDustGroup = false;
    for (const [g, sumW] of aggByGroup.entries()) {
      if (sumW >= 0.005) activeGroups.add(g);
      else if (sumW > 1e-6 && !protectedGroups.has(g)) hasDustGroup = true;
    }
    for (const pg of protectedGroups) activeGroups.add(pg);
    if (activeGroups.size === 0) {
      let bestI = 0;
      for (let i = 1; i < k; i++) {
        if (sol.weights[i] > sol.weights[bestI]) bestI = i;
      }
      activeGroups.add(groupBySourceIndex[bestI]);
    }
    if (hasDustGroup) {
      const dustAllowed = prepared.workspace.trialAllowed;
      let anyAllowed = false;
      for (let i = 0; i < k; i++) {
        const keep =
          activeGroups.has(groupBySourceIndex[i]) &&
          !(activeExclMask && activeExclMask[i]);
        dustAllowed[i] = keep ? 1 : 0;
        if (keep) anyAllowed = true;
      }
      if (anyAllowed) {
        const cleaned = solveRegularizedSimplex(prepared, targetCoords, {
          tikhonovLambda,
          distancePriorLambda,
          distancePriorScale,
          geodesicPriorLambda,
          geodesicScaleKm,
          targetLat,
          targetLon,
          adcPenalty: effAdc,
          lowerBounds: subLowerBounds,
          allowedMask: dustAllowed,
          excludedMask: activeExclMask,
          reuseTargetPrecomp,
        });
        if (cleaned.distance - baseDist <= Math.max(regretEps, 0.0012)) {
          sol = cleaned;
        }
      }
    }
    if (regretEps <= 0 && activeGroups.size <= maxSources) return sol;

    const trialAllowed = prepared.workspace.trialAllowed;
    while (activeGroups.size > 1) {
      const mustDropForCap = activeGroups.size > maxSources;
      if (!mustDropForCap && regretEps <= 0) break;
      if (regretEps <= 0 && mustDropForCap) {
        let minGrp: string | null = null;
        let minShare = Infinity;
        for (const grp of activeGroups) {
          if (protectedGroups.has(grp)) continue;
          let sumG = 0;
          for (let i = 0; i < k; i++) if (groupBySourceIndex[i] === grp) sumG += sol.weights[i];
          if (sumG < minShare) {
            minShare = sumG;
            minGrp = grp;
          }
        }
        if (!minGrp) break;
        let anyAllowed = false;
        for (let i = 0; i < k; i++) {
          const keep =
            groupBySourceIndex[i] !== minGrp &&
            activeGroups.has(groupBySourceIndex[i]) &&
            !(activeExclMask && activeExclMask[i]);
          trialAllowed[i] = keep ? 1 : 0;
          if (keep) anyAllowed = true;
        }
        if (!anyAllowed) break;
        const refit = solveRegularizedSimplex(prepared, targetCoords, {
          tikhonovLambda,
          distancePriorLambda,
          distancePriorScale,
          geodesicPriorLambda,
          geodesicScaleKm,
          targetLat,
          targetLon,
          adcPenalty: effAdc,
          lowerBounds: subLowerBounds,
          allowedMask: trialAllowed,
          excludedMask: activeExclMask,
          reuseTargetPrecomp,
        });
        activeGroups.delete(minGrp);
        for (const g of Array.from(activeGroups)) {
          if (protectedGroups.has(g) || activeGroups.size <= 1) continue;
          let sumG = 0;
          for (let i = 0; i < k; i++) if (groupBySourceIndex[i] === g) sumG += refit.weights[i];
          if (sumG < 0.005) activeGroups.delete(g);
        }
        sol = refit;
        continue;
      }
      let bestDropNoise: string | null = null;
      let bestTrialNoise: RegularizedSimplexSolution | null = null;
      let bestDropCap: string | null = null;
      let bestTrialCap: RegularizedSimplexSolution | null = null;

      for (const grp of activeGroups) {
        if (protectedGroups.has(grp)) continue;
        let anyAllowed = false;
        for (let i = 0; i < k; i++) {
          const keep =
            groupBySourceIndex[i] !== grp &&
            activeGroups.has(groupBySourceIndex[i]) &&
            !(activeExclMask && activeExclMask[i]);
          trialAllowed[i] = keep ? 1 : 0;
          if (keep) anyAllowed = true;
        }
        if (!anyAllowed) continue;
        const trial = solveRegularizedSimplex(prepared, targetCoords, {
          tikhonovLambda,
          distancePriorLambda,
          distancePriorScale,
          geodesicPriorLambda,
          geodesicScaleKm,
          targetLat,
          targetLon,
          adcPenalty: effAdc,
          lowerBounds: subLowerBounds,
          allowedMask: trialAllowed,
          excludedMask: activeExclMask,
          reuseTargetPrecomp,
        });
        if (
          trial.distance - baseDist <= regretEps &&
          Math.sqrt(Math.max(0, trial.objective)) - baseObjRoot <= regretEps
        ) {
          if (!bestTrialNoise || trial.objective < bestTrialNoise.objective) {
            bestTrialNoise = trial;
            bestDropNoise = grp;
          }
        }
        if (!bestTrialCap || trial.objective < bestTrialCap.objective) {
          bestTrialCap = trial;
          bestDropCap = grp;
        }
      }

      const chosenDrop = bestDropNoise ?? (mustDropForCap ? bestDropCap : null);
      const chosenTrial = bestDropNoise ? bestTrialNoise : mustDropForCap ? bestTrialCap : null;
      if (!chosenDrop || !chosenTrial) break;

      activeGroups.delete(chosenDrop);
      for (const g of Array.from(activeGroups)) {
        if (protectedGroups.has(g) || activeGroups.size <= 1) continue;
        let sumG = 0;
        for (let i = 0; i < k; i++) {
          if (groupBySourceIndex[i] === g) sumG += chosenTrial.weights[i];
        }
        if (sumG < 0.005) activeGroups.delete(g);
      }
      sol = chosenTrial;
    }
    return sol;
  };

  cur = applyParsimony(cur, excludedMask);
  const postParsimonyDist = cur.distance;

  // Universal multi-pass far-corner full-panel regret check, re-applying parsimony and
  // maxSources enforcement whenever far-corner exclusion is accepted (cumulative regret <= 0.0045).
  const wsDistsSq = prepared.workspace.distsSq;
  let panelMinDistSq = Infinity;
  for (let i = 0; i < k; i++) {
    if (excludedMask && excludedMask[i]) continue;
    if (wsDistsSq[i] < panelMinDistSq) panelMinDistSq = wsDistsSq[i];
  }
  if (panelMinDistSq < 0.045 * 0.045 && k > 4) {
    const panelMinDist = Math.sqrt(panelMinDistSq);
    const farCut = Math.max(0.145, panelMinDist * 4.5);
    const farCutSq = farCut * farCut;
    const extremeDustCut = Math.max(0.28, panelMinDist * 8);
    const extremeDustCutSq = extremeDustCut * extremeDustCut;
    const minDistByGroup = new Map<string, number>();
    const groupTotalsInit = new Map<string, number>();
    for (let i = 0; i < k; i++) {
      if (excludedMask && excludedMask[i]) continue;
      const g = groupBySourceIndex[i];
      const prev = minDistByGroup.get(g);
      if (prev === undefined || wsDistsSq[i] < prev) minDistByGroup.set(g, wsDistsSq[i]);
      if (cur.weights[i] > 0) groupTotalsInit.set(g, (groupTotalsInit.get(g) ?? 0) + cur.weights[i]);
    }
    let hasPotentialFar = false;
    for (const [g, gTotal] of groupTotalsInit.entries()) {
      const gdSq = minDistByGroup.get(g) ?? Infinity;
      if (
        (gTotal >= 0.05 && gdSq >= farCutSq) ||
        (gTotal >= 0.005 && gTotal < 0.02 && gdSq >= extremeDustCutSq)
      ) {
        hasPotentialFar = true;
        break;
      }
    }
    if (hasPotentialFar) {
      const farMask = excludedMask ? excludedMask.slice() : new Uint8Array(k);
      for (let pass = 0; pass < 3; pass++) {
        let anyFar = false;
        let keptFar = 0;
        const groupTotalsPre = new Map<string, number>();
        for (let i = 0; i < k; i++) {
          if (cur.weights[i] > 0) {
            const g = groupBySourceIndex[i];
            groupTotalsPre.set(g, (groupTotalsPre.get(g) ?? 0) + cur.weights[i]);
          }
        }
        const nextFarMask = farMask.slice();
        for (let i = 0; i < k; i++) {
          const g = groupBySourceIndex[i];
          const gdSq = minDistByGroup.get(g) ?? 0;
          const gTotal = groupTotalsPre.get(g) ?? 0;
          const isFarCorner = gdSq >= farCutSq && gTotal >= 0.05;
          const isExtremeFarDust = gdSq >= extremeDustCutSq && gTotal >= 0.005 && gTotal < 0.02;
          if (
            !nextFarMask[i] &&
            !(hasAnyProtected && protectedIdx[i]) &&
            !protectedGroups.has(g) &&
            (isFarCorner || isExtremeFarDust)
          ) {
            nextFarMask[i] = 1;
            anyFar = true;
          }
          if (!nextFarMask[i]) keptFar += 1;
        }
        if (!anyFar || keptFar < 4) break;
        const rawFarTrial = solveRegularizedSimplex(prepared, targetCoords, {
          tikhonovLambda,
          distancePriorLambda,
          distancePriorScale,
          geodesicPriorLambda,
          geodesicScaleKm,
          targetLat,
          targetLon,
          adcPenalty: effAdc,
          lowerBounds: subLowerBounds,
          excludedMask: nextFarMask,
          reuseTargetPrecomp,
        });
        const farPars = applyParsimony(rawFarTrial, nextFarMask);
        if (
          farPars.distance - cur.distance <= 0.002 &&
          farPars.distance - postParsimonyDist <= 0.0035
        ) {
          cur = farPars;
          farMask.set(nextFarMask);
        } else {
          break;
        }
      }
    }
  }

  const groupShares = new Map<string, number>();
  for (let i = 0; i < k; i++) {
    const w = cur.weights[i];
    if (w > 1e-6) {
      const grp = groupBySourceIndex[i];
      groupShares.set(grp, (groupShares.get(grp) ?? 0) + w);
    }
  }
  return { weights: cur.weights, distance: cur.distance, groupShares };
}

const PINCER_ADMIXED_OR_DIASPORA_RE =
  /(?:[-+_]mixed\b|\bmixed\b|\bafrikaner\b|\bcape[-_ ]?coloured\b|\bafro[-_ ]|\bacadian\b|\b(?:ashkenazi|sephard(?:ic|im)?|mizrahi|jew(?:ish|s)?|roma(?:ni)?|sinti|kalderash|parsi)\b)/i;

export function isAdmixedOrDiasporaPincerTarget(
  idDisplay: string,
  subgroup?: string,
  isDemographicComposite?: boolean,
): boolean {
  if (isDemographicComposite) return true;
  if (
    subgroup === 'Jewish Diaspora' ||
    subgroup === 'Levantine & Jewish Diaspora' || // m60-allow: legacy fallback alias
    subgroup === 'Romani (European Diaspora)' ||
    subgroup === 'Medieval Ashkenazi & Sephardic'
  ) {
    return true;
  }
  return PINCER_ADMIXED_OR_DIASPORA_RE.test(idDisplay.replace(/_/g, ' '));
}

export interface TwoSidedPincerCandidate {
  readonly excludedMask: Uint8Array;
  readonly activeExcludedMask: Uint8Array;
  readonly keptIdx: readonly number[];
  readonly activeKeptIdx: readonly number[];
  readonly dists: Float64Array;
  readonly partnerSet: ReadonlySet<number>;
}

export function detectTwoSidedPincerPrune(
  coordsFlat: Float64Array,
  normSq: Float64Array,
  groups: readonly string[],
  weights: Float64Array,
  target: G25Vector,
  lowerBounds: Readonly<Record<string, number>> | undefined,
  strictUnpinned: boolean,
  precomputedDistsSq?: Float64Array,
  callerExcludedMask?: Uint8Array,
): TwoSidedPincerCandidate | null {
  const k = groups.length;
  if (k <= 4) return null;
  const minFarFloor = strictUnpinned ? 0.145 : 0.13;
  const hasLb = (g: string): boolean =>
    lowerBounds !== undefined &&
    Object.prototype.hasOwnProperty.call(lowerBounds, g) &&
    (lowerBounds[g] ?? 0) > 0;
  if (precomputedDistsSq) {
    const minFarFloorSq = minFarFloor * minFarFloor;
    let quickFar = false;
    for (let i = 0; i < k; i++) {
      if (callerExcludedMask && callerExcludedMask[i]) continue;
      if (weights[i] >= 0.005 && precomputedDistsSq[i] > minFarFloorSq && !hasLb(groups[i])) {
        quickFar = true;
        break;
      }
    }
    if (!quickFar) return null;
  }
  let ySq = 0;
  if (!precomputedDistsSq) {
    for (let d = 0; d < G25_DIMENSIONS; d++) ySq += target[d] * target[d];
  }
  let minDist = Infinity;
  let localCount = 0;
  let anyActiveFar = false;
  const dists = new Float64Array(k);
  let anyDust = false;
  for (let i = 0; i < k; i++) {
    let dist: number;
    if (precomputedDistsSq) {
      dist = Math.sqrt(precomputedDistsSq[i]);
    } else {
      let dot = 0;
      const off = i * G25_DIMENSIONS;
      for (let d = 0; d < G25_DIMENSIONS; d++) dot += coordsFlat[off + d] * target[d];
      dist = Math.sqrt(Math.max(0, normSq[i] + ySq - 2 * dot));
    }
    dists[i] = dist;
    if (callerExcludedMask && callerExcludedMask[i]) continue;
    if (dist < minDist) minDist = dist;
    if (dist <= 0.095) localCount += 1;
    if (weights[i] >= 0.005 && dist > minFarFloor && !hasLb(groups[i])) {
      anyActiveFar = true;
      if (weights[i] < 0.02 && dist >= 0.28) anyDust = true;
    }
  }
  if (!anyActiveFar || minDist > 0.045 || (localCount < 4 && !anyDust)) return null;

  const farCut = Math.max(minFarFloor, minDist * (strictUnpinned ? 4.8 : 4.3));
  const partnerMinDist = Math.max(strictUnpinned ? 0.032 : 0.03, minDist * 1.35);
  const partnerMinWeight = strictUnpinned ? 0.08 : 0.04;
  const cosCut = strictUnpinned ? -0.78 : -0.65;

  const excludedMask = new Uint8Array(k);
  const partnerSet = new Set<number>();
  let anyFlagged = false;
  let minFlaggedDist = Infinity;
  for (let j = 0; j < k; j++) {
    if (callerExcludedMask && callerExcludedMask[j]) continue;
    if (weights[j] < 0.005 || dists[j] <= farCut) continue;
    if (hasLb(groups[j])) continue;
    if (weights[j] < 0.02 && dists[j] >= Math.max(0.28, minDist * 8)) {
      excludedMask[j] = 1;
      anyFlagged = true;
      continue;
    }
    if (localCount < 4) continue;
    const dj = dists[j];
    const extremeRatio = dj >= Math.max(0.145, minDist * 4.5);
    const offJ = j * G25_DIMENSIONS;
    for (let p = 0; p < k; p++) {
      if (p === j || (callerExcludedMask && callerExcludedMask[p])) continue;
      const standardPartner = weights[p] >= partnerMinWeight && dists[p] >= partnerMinDist;
      const dominantAnchor = extremeRatio && weights[p] >= 0.45 && dists[p] >= 0.015;
      if (!standardPartner && !dominantAnchor) continue;
      let dot = 0;
      const offP = p * G25_DIMENSIONS;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        dot += (coordsFlat[offJ + d] - target[d]) * (coordsFlat[offP + d] - target[d]);
      }
      const denom = dj * dists[p];
      const reqCos = standardPartner ? cosCut : -0.65;
      if (denom > 1e-12 && dot / denom <= reqCos) {
        excludedMask[j] = 1;
        partnerSet.add(p);
        anyFlagged = true;
        if (dj < minFlaggedDist) minFlaggedDist = dj;
        break;
      }
    }
  }
  if (!anyFlagged) return null;

  const activeExcludedMask = new Uint8Array(excludedMask);
  const activeKeptIdx: number[] = [];
  for (let i = 0; i < k; i++) {
    if (!activeExcludedMask[i]) activeKeptIdx.push(i);
  }
  const peerDistCut = Number.isFinite(minFlaggedDist) ? Math.max(farCut, minFlaggedDist - 0.025) : farCut;
  const keptIdx: number[] = [];
  for (let i = 0; i < k; i++) {
    if (excludedMask[i]) continue;
    const isPinned = hasLb(groups[i]);
    if (!isPinned && dists[i] > peerDistCut) {
      let opp = false;
      const offI = i * G25_DIMENSIONS;
      const reqCos2 = dists[i] >= Math.max(0.145, minDist * 5.5) ? -0.65 : cosCut;
      for (const p of partnerSet) {
        let dot = 0;
        const offP = p * G25_DIMENSIONS;
        for (let d = 0; d < G25_DIMENSIONS; d++) {
          dot += (coordsFlat[offI + d] - target[d]) * (coordsFlat[offP + d] - target[d]);
        }
        const denom = dists[i] * dists[p];
        if (denom > 1e-12 && dot / denom <= reqCos2) {
          opp = true;
          break;
        }
      }
      if (opp) {
        excludedMask[i] = 1;
        continue;
      }
    }
    keptIdx.push(i);
  }
  if (keptIdx.length < 4 && activeKeptIdx.length < 4) return null;
  if (keptIdx.length === k && activeKeptIdx.length === k) return null;
  return { excludedMask, activeExcludedMask, keptIdx, activeKeptIdx, dists, partnerSet };
}

export function acceptPrunedPincerSolution(
  cand: TwoSidedPincerCandidate,
  groups: readonly string[],
  origWeights: Float64Array,
  origDist: number,
  prunedWeights: Float64Array,
  prunedDist: number,
  lowerBounds: Readonly<Record<string, number>> | undefined,
  strictUnpinned: boolean,
  fullIndexAligned = false,
): boolean {
  const regret = prunedDist - origDist;
  const maxRegret = strictUnpinned
    ? Math.min(0.0045, Math.max(0.0024, origDist * 0.36))
    : Math.min(0.0045, Math.max(0.0032, origDist * 0.45));
  if (regret > maxRegret) return false;

  let minExcludedDist = Infinity;
  let meanDistBefore = 0;
  for (let i = 0; i < groups.length; i++) {
    meanDistBefore += origWeights[i] * cand.dists[i];
    if (cand.excludedMask[i] && origWeights[i] >= 0.005 && cand.dists[i] < minExcludedDist) {
      minExcludedDist = cand.dists[i];
    }
  }
  const spikeDistFloor = Number.isFinite(minExcludedDist) ? Math.max(0.13, minExcludedDist - 0.02) : 0.13;
  let meanDistAfter = 0;

  for (let s = 0; s < cand.keptIdx.length; s++) {
    const orig = cand.keptIdx[s];
    const wNew = prunedWeights[fullIndexAligned ? orig : s];
    const wOld = origWeights[orig];
    meanDistAfter += wNew * cand.dists[orig];
    const isPinned =
      lowerBounds !== undefined &&
      Object.prototype.hasOwnProperty.call(lowerBounds, groups[orig]) &&
      (lowerBounds[groups[orig]] ?? 0) > 0;
    if (!isPinned && cand.dists[orig] >= spikeDistFloor && wNew - wOld > 0.08) {
      return false;
    }
  }
  if (strictUnpinned && cand.partnerSet.size > 0 && meanDistAfter > meanDistBefore + 0.002) return false;
  return true;
}

/**
 * Run the 3-tier opposing-vector pincer guard on a hierarchical parsimonious fit, returning
 * the pruned solution if accepted or the original solution otherwise.
 */
export function refineWithPincerGuard(
  prepared: PreparedRegularizedSimplex,
  target: G25Vector,
  groupLabels: readonly string[],
  solved: HierarchicalParsimoniousResult,
  options: {
    readonly isSubgroupMode: boolean;
    readonly adcPenalty: AdcPenalty;
    readonly maxSources: number;
    readonly lowerBounds?: Readonly<Record<string, number>>;
    readonly excludedMask?: Uint8Array;
    readonly strictUnpinned: boolean;
    readonly targetLat?: number;
    readonly targetLon?: number;
    readonly tikhonovLambda?: number;
    readonly distancePriorLambda?: number;
    readonly distancePriorScale?: number;
    readonly geodesicPriorLambda?: number;
    readonly geodesicScaleKm?: number;
    readonly regretEps?: number;
  },
): HierarchicalParsimoniousResult {
  const k = prepared.k;
  const cand = detectTwoSidedPincerPrune(
    prepared.coordsFlat,
    prepared.normSq,
    groupLabels,
    solved.weights,
    target,
    options.lowerBounds,
    options.strictUnpinned,
    undefined,
    options.excludedMask,
  );
  if (!cand) return solved;
  const baseKept = options.excludedMask
    ? options.excludedMask.reduce((acc, v) => acc + (v ? 0 : 1), 0)
    : k;
  const tryMask = (extraMask: Uint8Array, keptArr: readonly number[]): HierarchicalParsimoniousResult | null => {
    const mergedMask = options.excludedMask ? options.excludedMask.slice() : new Uint8Array(k);
    let kept = 0;
    for (let i = 0; i < k; i++) {
      if (extraMask[i]) mergedMask[i] = 1;
      if (!mergedMask[i]) kept += 1;
    }
    if (kept < 4 || kept >= baseKept) return null;
    const prunedSol = solveHierarchicalParsimoniousFit(prepared, target, groupLabels, {
      isSubgroupMode: options.isSubgroupMode,
      adcPenalty: options.adcPenalty,
      maxSources: options.maxSources,
      lowerBounds: options.lowerBounds,
      excludedMask: mergedMask,
      targetLat: options.targetLat,
      targetLon: options.targetLon,
      tikhonovLambda: options.tikhonovLambda,
      distancePriorLambda: options.distancePriorLambda,
      distancePriorScale: options.distancePriorScale,
      geodesicPriorLambda: options.geodesicPriorLambda,
      geodesicScaleKm: options.geodesicScaleKm,
      regretEps: options.regretEps,
    });
    return acceptPrunedPincerSolution(
      { ...cand, excludedMask: mergedMask, keptIdx: keptArr },
      groupLabels,
      solved.weights,
      solved.distance,
      prunedSol.weights,
      prunedSol.distance,
      options.lowerBounds,
      options.strictUnpinned,
      true,
    )
      ? prunedSol
      : null;
  };
  const r1 = tryMask(cand.excludedMask, cand.keptIdx);
  if (r1) return r1;
  if (cand.activeKeptIdx.length > cand.keptIdx.length) {
    const r2 = tryMask(cand.activeExcludedMask, cand.activeKeptIdx);
    if (r2) return r2;
  }
  if (k - cand.activeKeptIdx.length > 1) {
    const flagged: number[] = [];
    for (let j = 0; j < k; j++) if (cand.activeExcludedMask[j]) flagged.push(j);
    flagged.sort((a, b) => solved.weights[b] * cand.dists[b] - solved.weights[a] * cand.dists[a]);
    for (let f = 0; f < flagged.length; f++) {
      const singleMask = new Uint8Array(k);
      singleMask[flagged[f]] = 1;
      const singleKept: number[] = [];
      for (let i = 0; i < k; i++) if (i !== flagged[f]) singleKept.push(i);
      const r3 = tryMask(singleMask, singleKept);
      if (r3) return r3;
    }
  }
  return solved;
}

export interface PrototypeCohortLike {
  readonly id?: string;
  readonly parentGroup: string;
  readonly subgroup?: string;
  readonly coords: G25Vector;
  readonly n?: number;
  readonly lat?: number;
  readonly lon?: number;
}

export interface PrototypePurityOptions {
  /** Minimum `dRival / ownRef` ratio required for a cohort to stay in its labeled parent (`default: 0.45`). */
  readonly silhouetteAlpha?: number;
  /** Opt-in within-subgroup radial MAD multiplier (`disabled when omitted`; valid positive finite values activate MAD trimming). */
  readonly madMultiplier?: number;
  /** Minimum subgroup cohort count before silhouette/MAD pruning activates (`default: 4`). */
  readonly minSubgroupSizeForFilter?: number;
}

export interface QuarantinedPrototypeRecord {
  readonly id: string;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly nearestRivalParent: string;
  readonly distOwnParent: number;
  readonly distRivalParent: number;
  readonly silhouetteRatio: number;
  readonly reason: 'cross_parent_silhouette' | 'radial_mad_outlier';
}

export interface PrototypePurityFilterResult<T extends PrototypeCohortLike> {
  readonly kept: readonly T[];
  readonly quarantined: readonly QuarantinedPrototypeRecord[];
  readonly parentMedoids: ReadonlyMap<string, G25Vector>;
}

/**
 * 100% Universal Medoid-Silhouette Core-Prototype Purity Filter (zero population, region, or epoch
 * hardcoding). Computes stratified parent prototypes from subgroup coordinate medians, then
 * quarantines severe cross-parent frontier/misassigned cohorts (`dRival < alpha * dOwnParent`)
 * and extreme radial MAD outliers inside multi-cohort strata (`length >= 4`), preserving a minimum
 * survival floor so no parent or subgroup ever empties.
 */
export function filterPurePrototypeCohorts<T extends PrototypeCohortLike>(
  cohorts: readonly T[],
  options: PrototypePurityOptions = {},
): PrototypePurityFilterResult<T> {
  const rawAlpha = options.silhouetteAlpha;
  const alphaSil =
    rawAlpha !== undefined && Number.isFinite(rawAlpha) && rawAlpha >= 0 && rawAlpha <= 2
      ? rawAlpha
      : DEFAULT_PROTOTYPE_SILHOUETTE_ALPHA;
  const rawMad = options.madMultiplier;
  const enableRadTrim = rawMad !== undefined && Number.isFinite(rawMad) && rawMad > 0;
  const madK = enableRadTrim ? rawMad : DEFAULT_PROTOTYPE_MAD_K;
  const rawMinSub = options.minSubgroupSizeForFilter;
  const minSubSize =
    rawMinSub !== undefined && Number.isFinite(rawMinSub) && rawMinSub >= 2
      ? Math.floor(rawMinSub)
      : 4;

  const byParent = new Map<string, Map<string, T[]>>();
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    if (!c.coords || c.coords.length !== G25_DIMENSIONS) continue;
    let allFinite = true;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      if (!Number.isFinite(c.coords[d])) {
        allFinite = false;
        break;
      }
    }
    if (!allFinite) continue;
    let subMap = byParent.get(c.parentGroup);
    if (!subMap) {
      subMap = new Map<string, T[]>();
      byParent.set(c.parentGroup, subMap);
    }
    const subKey = c.subgroup ?? c.parentGroup;
    let list = subMap.get(subKey);
    if (!list) {
      list = [];
      subMap.set(subKey, list);
    }
    list.push(c);
  }

  const parentMedoids = new Map<string, G25Vector>();
  for (const [par, subMap] of byParent.entries()) {
    const acc = new Float64Array(G25_DIMENSIONS);
    let wSum = 0;
    for (const list of subMap.values()) {
      if (list.length === 0) continue;
      const vecs = new Array<readonly number[]>(list.length);
      for (let i = 0; i < list.length; i++) vecs[i] = list[i].coords;
      const m = coordinateWiseMedian25(vecs);
      const w = Math.min(Math.sqrt(list.length), DEFAULT_CENTROID_WEIGHT_CAP);
      for (let d = 0; d < G25_DIMENSIONS; d++) acc[d] += w * m[d];
      wSum += w;
    }
    const proto = new Array<number>(G25_DIMENSIONS).fill(0);
    if (wSum > 0) {
      const inv = 1 / wSum;
      for (let d = 0; d < G25_DIMENSIONS; d++) proto[d] = acc[d] * inv;
    }
    parentMedoids.set(par, proto as unknown as G25Vector);
  }

  if (byParent.size <= 1) {
    const validOnly: T[] = [];
    for (const subMap of byParent.values()) {
      for (const list of subMap.values()) {
        for (let i = 0; i < list.length; i++) validOnly.push(list[i]);
      }
    }
    return { kept: validOnly, quarantined: [], parentMedoids };
  }

  const parentEntries = Array.from(parentMedoids.entries());
  const kept: T[] = [];
  const quarantined: QuarantinedPrototypeRecord[] = [];

  for (const [par, subMap] of byParent.entries()) {
    const ownProto = parentMedoids.get(par)!;
    for (const [sub, list] of subMap.entries()) {
      if (list.length < minSubSize) {
        for (let i = 0; i < list.length; i++) kept.push(list[i]);
        continue;
      }
      const vecs = new Array<readonly number[]>(list.length);
      for (let i = 0; i < list.length; i++) vecs[i] = list[i].coords;
      const subMed = coordinateWiseMedian25(vecs);
      const subDists = new Float64Array(list.length);
      const sortedSubDists = new Float64Array(list.length);
      for (let i = 0; i < list.length; i++) {
        const ds = euclideanDist25(list[i].coords, subMed);
        subDists[i] = ds;
        sortedSubDists[i] = ds;
      }
      sortedSubDists.sort();
      const medSubD = sortedSubDists[list.length >> 1];
      const absDevs = new Float64Array(list.length);
      for (let i = 0; i < list.length; i++) absDevs[i] = Math.abs(subDists[i] - medSubD);
      absDevs.sort();
      const mad = Math.max(0.012, absDevs[list.length >> 1] * 1.4826);
      const radCut = medSubD + madK * mad;

      const scored: {
        readonly cohort: T;
        readonly dOwn: number;
        readonly dRival: number;
        readonly rivalName: string;
        readonly ratio: number;
        readonly silFail: boolean;
        readonly radFail: boolean;
      }[] = [];

      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const dOwn = euclideanDist25(c.coords, ownProto);
        let dRival = Infinity;
        let rivalName = '';
        for (let p = 0; p < parentEntries.length; p++) {
          const [op, opVec] = parentEntries[p];
          if (op === par) continue;
          const dr = euclideanDist25(c.coords, opVec);
          if (dr < dRival) {
            dRival = dr;
            rivalName = op;
          }
        }
        const ownRef = Math.min(dOwn, subDists[i]);
        const ratio =
          dRival > 1e-9 ? ownRef / dRival : ownRef > 1e-9 ? ownRef / 1e-9 : 1;
        const silFail = dRival < alphaSil * ownRef;
        // Only apply radial MAD trim when explicitly enabled with a valid positive finite multiplier;
        // default mode preserves legitimate geographic spread inside own-parent strata.
        const radFail = enableRadTrim && subDists[i] > radCut;
        scored.push({ cohort: c, dOwn, dRival, rivalName, ratio, silFail, radFail });
      }

      const pure = scored.filter(s => !s.silFail && !s.radFail);
      const minKeep = Math.max(2, Math.ceil(list.length * 0.35));
      if (pure.length >= minKeep) {
        for (let i = 0; i < scored.length; i++) {
          const s = scored[i];
          if (!s.silFail && !s.radFail) {
            kept.push(s.cohort);
          } else {
            quarantined.push({
              id: s.cohort.id ?? `${par}:${sub}#${i}`,
              parentGroup: par,
              subgroup: sub,
              nearestRivalParent: s.rivalName,
              distOwnParent: s.dOwn,
              distRivalParent: s.dRival,
              silhouetteRatio: s.ratio,
              reason: s.silFail ? 'cross_parent_silhouette' : 'radial_mad_outlier',
            });
          }
        }
      } else {
        const keepIdx = new Set<number>();
        const failing: { readonly s: (typeof scored)[number]; readonly idx: number }[] = [];
        for (let i = 0; i < scored.length; i++) {
          if (!scored[i].silFail && !scored[i].radFail) keepIdx.add(i);
          else failing.push({ s: scored[i], idx: i });
        }
        failing.sort((a, b) => a.s.ratio - b.s.ratio || a.s.dOwn - b.s.dOwn);
        for (let i = 0; i < failing.length && keepIdx.size < minKeep; i++) {
          keepIdx.add(failing[i].idx);
        }
        for (let i = 0; i < scored.length; i++) {
          const s = scored[i];
          if (keepIdx.has(i)) {
            kept.push(s.cohort);
          } else {
            quarantined.push({
              id: s.cohort.id ?? `${par}:${sub}#${i}`,
              parentGroup: par,
              subgroup: sub,
              nearestRivalParent: s.rivalName,
              distOwnParent: s.dOwn,
              distRivalParent: s.dRival,
              silhouetteRatio: s.ratio,
              reason: s.silFail ? 'cross_parent_silhouette' : 'radial_mad_outlier',
            });
          }
        }
      }
    }
  }

  return { kept, quarantined, parentMedoids };
}

/**
 * Apply universal medoid-silhouette purity filtering to a preset source bundle and build
 * stratified `SourceSample` centroids preserving `activeGroups` order.
 */
export function buildFilteredSourceCentroids(
  sources: readonly SourceSample[],
  activeGroups: readonly string[],
  options: PrototypePurityOptions = {},
): readonly SourceSample[] {
  const pureItems = filterPurePrototypeCohorts(
    sources.map(s => ({
      id: s.id,
      parentGroup: s.cohort?.parentGroup ?? s.group,
      subgroup: s.cohort?.subgroup ?? s.group,
      group: s.group,
      coords: s.coords,
      n: s.cohort?.n,
      lat: s.lat ?? s.cohort?.lat,
      lon: s.lon ?? s.cohort?.lon,
    })),
    options,
  ).kept;
  const grouped = new Map<string, Map<string, WeightedCoordItem[]>>();
  for (let i = 0; i < pureItems.length; i++) {
    const s = pureItems[i];
    let subMap = grouped.get(s.group);
    if (!subMap) {
      subMap = new Map<string, WeightedCoordItem[]>();
      grouped.set(s.group, subMap);
    }
    const list = subMap.get(s.subgroup);
    if (list) list.push(s);
    else subMap.set(s.subgroup, [s]);
  }
  const out: SourceSample[] = [];
  for (let i = 0; i < activeGroups.length; i++) {
    const group = activeGroups[i];
    const subMap = grouped.get(group);
    if (!subMap || subMap.size === 0) continue;
    out.push(makeStratifiedCentroidSample(`anc_centroid_${group}`, group, subMap));
  }
  return out;
}

const WESTERN_HEMISPHERE_INDIGENOUS_GROUPS = new Set<string>([
  // Canonical ancient Americas parent groups
  'North American & Arctic Ancient',
  'Mesoamerican & Caribbean Ancient',
  'Andean Ancient',
  'South American Lowland & Cone',
  // Canonical ancient Americas subgroups
  'Alaska Athabaskan & Beringian',
  'Western North America (California / Great Basin)',
  'Southwest & Northeast (Chaco / Wendat)',
  'Ancient Maya & Mesoamerica',
  'Caribbean Ceramic (Taino)',
  'Northern Andes (Colombia / Muisca)',
  'Pre-Inca & Moche/Tiwanaku Andes',
  'Late Intermediate & Inca Horizon',
  'Brazil Coastal & Amazonian',
  'Pampas & Patagonian Cone',
  // Canonical modern Indigenous Americas parent groups
  'North American & Arctic',
  'Mesoamerican',
  'Andean & South American',
  // Canonical modern Indigenous Americas subgroups
  'North American & Beringian',
  'Mesoamerican & Caribbean',
  'Andean',
  'Amazonian & Southern Cone',
]);

/**
 * Filter a global epoch's ancient cohorts per regional `worldScope` using universal medoid-silhouette
 * purity (`filterPurePrototypeCohorts`) and emit ordered stratified centroids matching regional parity.
 */
export function buildGlobalFilteredAncientCentroids(
  cohorts: readonly {
    readonly id: string;
    readonly worldScope: WorldScopeId;
    readonly parentGroup: string;
    readonly subgroup: string;
    readonly groupKey: string;
    readonly coords: G25Vector;
    readonly n?: number;
    readonly lat?: number;
    readonly lon?: number;
  }[],
  canonicalOrder: readonly string[],
  options: PrototypePurityOptions = {},
): readonly SourceSample[] {
  const byScope = new Map<string, (typeof cohorts)[number][]>();
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    const sk = c.worldScope;
    let arr = byScope.get(sk);
    if (!arr) {
      arr = [];
      byScope.set(sk, arr);
    }
    arr.push(c);
  }
  const grouped = new Map<string, Map<string, WeightedCoordItem[]>>();
  for (const list of byScope.values()) {
    const kept = filterPurePrototypeCohorts(list, options).kept;
    for (let i = 0; i < kept.length; i++) {
      const c = kept[i];
      let subMap = grouped.get(c.groupKey);
      if (!subMap) {
        subMap = new Map<string, WeightedCoordItem[]>();
        grouped.set(c.groupKey, subMap);
      }
      const subList = subMap.get(c.subgroup);
      const item: WeightedCoordItem = { coords: c.coords, n: c.n, lat: c.lat, lon: c.lon };
      if (subList) subList.push(item);
      else subMap.set(c.subgroup, [item]);
    }
  }
  const out: SourceSample[] = [];
  const emitted = new Set<string>();
  for (let i = 0; i < canonicalOrder.length; i++) {
    const group = canonicalOrder[i];
    const subMap = grouped.get(group);
    if (!subMap || subMap.size === 0 || emitted.has(group)) continue;
    emitted.add(group);
    out.push(makeStratifiedCentroidSample(`anc_centroid_${group}`, group, subMap));
  }
  for (const [group, subMap] of grouped.entries()) {
    if (emitted.has(group) || subMap.size === 0) continue;
    emitted.add(group);
    out.push(makeStratifiedCentroidSample(`anc_centroid_${group}`, group, subMap));
  }
  return out;
}

/**
 * Build an optional pre-1492 Western Hemisphere biogeographic barrier mask so Old World
 * Eurasian prototypes (e.g. Siberia, Avar Steppe) do not bleed across the Bering Strait onto
 * Indigenous Americas targets (`worldScope === 'americas'`, regional layer) when `knownGroupPinning === false`.
 */
export function buildWesternHemisphereBeringMask(
  fitGroupLabels: readonly string[],
  fitSources: readonly SourceSample[],
  baseMask?: Uint8Array | null,
): Uint8Array | null {
  const k = fitGroupLabels.length;
  let hasAmericas = false;
  let hasOldWorld = false;
  let kept = 0;
  const mask = baseMask ? baseMask.slice() : new Uint8Array(k);
  for (let i = 0; i < k; i++) {
    const isAm =
      WESTERN_HEMISPHERE_INDIGENOUS_GROUPS.has(fitGroupLabels[i]) ||
      WESTERN_HEMISPHERE_INDIGENOUS_GROUPS.has(fitSources[i].group);
    if (isAm) {
      hasAmericas = true;
      if (!mask[i]) kept += 1;
    } else {
      mask[i] = 1;
      hasOldWorld = true;
    }
  }
  return hasAmericas && hasOldWorld && kept >= 2 ? mask : baseMask ?? null;
}

export const PLANETARY_AUDIT_SCOPES: readonly Exclude<WorldScopeId, 'global'>[] = [
  'americas',
  'east_asia',
  'europe',
  'mena',
  'south_asia',
  'southeast_asia',
  'sub_saharan_africa',
];

export const PLANETARY_AUDIT_EPOCHS: readonly Exclude<MapEpoch, 'modern'>[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
];

export interface CuratedEpochCentroidEntry {
  readonly id: string;
  readonly epoch: Exclude<MapEpoch, 'modern'>;
  readonly worldScope: Exclude<WorldScopeId, 'global'>;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly nCohorts: number;
  readonly nIndividuals: number;
  readonly lat: number;
  readonly lon: number;
  readonly citationIds: readonly string[];
  readonly models: readonly string[];
  readonly coords: G25Vector;
}

export interface CuratedEpochCentroidExport {
  readonly schemaVersion: 'curated-epoch-centroids-v1';
  readonly engineVersion: string;
  readonly sha256: string;
  readonly totalEntries: number;
  readonly totalQuarantined: number;
  readonly cellCount: number;
  readonly entries: readonly CuratedEpochCentroidEntry[];
}

function round6(v: number): number {
  const r = Math.round(v * 1_000_000) / 1_000_000;
  return Object.is(r, -0) ? 0 : r;
}

function encodeUtf8Bytes(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i += 1;
      }
    }
    if (cp >= 0xd800 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Deterministically export purified curated subgroup-level epoch centroids across all 28
 * `(worldScope, epoch)` presets (`7` scopes x `4` ancient epochs), paired with an exact pure-TS
 * SHA-256 parity digest bound to `G25_ENGINE_MANIFEST.version` so downstream consumers can verify
 * exact engine-version parity and never drift stale.
 */
export function exportCuratedEpochCentroids(
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  options: PrototypePurityOptions = {},
): CuratedEpochCentroidExport {
  const entries: CuratedEpochCentroidEntry[] = [];
  let totalQuarantined = 0;

  for (let s = 0; s < PLANETARY_AUDIT_SCOPES.length; s++) {
    const scope = PLANETARY_AUDIT_SCOPES[s];
    for (let e = 0; e < PLANETARY_AUDIT_EPOCHS.length; e++) {
      const epoch = PLANETARY_AUDIT_EPOCHS[e];
      const presetId = epochToPresetIdForScope(epoch, scope);
      const cellCohorts = cohorts.filter(c => c.models.includes(presetId));
      const filtered = filterPurePrototypeCohorts(cellCohorts, options);
      totalQuarantined += filtered.quarantined.length;

      const bySub = new Map<string, AncientCohort[]>();
      for (let i = 0; i < filtered.kept.length; i++) {
        const c = filtered.kept[i];
        const key = `${c.parentGroup}\0${c.subgroup}`;
        let list = bySub.get(key);
        if (!list) {
          list = [];
          bySub.set(key, list);
        }
        list.push(c);
      }

      const sortedKeys = Array.from(bySub.keys()).sort();
      for (let i = 0; i < sortedKeys.length; i++) {
        const list = bySub.get(sortedKeys[i])!;
        const first = list[0];
        const items: WeightedCoordItem[] = list.map(c => ({
          coords: c.coords,
          n: c.n,
          lat: c.lat,
          lon: c.lon,
        }));
        const rawCoords = weightedSubgroupCentroid(items);
        const coords = rawCoords.map(round6) as unknown as G25Vector;
        const geo = weightedStratifiedGeoCentroid(new Map([[first.subgroup, items]]));
        const citSet = new Set<string>();
        const modelSet = new Set<string>();
        let nInd = 0;
        for (let j = 0; j < list.length; j++) {
          citSet.add(list[j].citationId);
          const nj = list[j].n;
          nInd += Number.isFinite(nj) ? Math.max(1, nj) : 1;
          for (let m = 0; m < list[j].models.length; m++) modelSet.add(list[j].models[m]);
        }
        const slug = `${scope}_${epoch}_${first.parentGroup}_${first.subgroup}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '');
        entries.push({
          id: `cur_${slug}`,
          epoch,
          worldScope: scope,
          parentGroup: first.parentGroup,
          subgroup: first.subgroup,
          nCohorts: list.length,
          nIndividuals: nInd,
          lat: round6(
            geo
              ? geo.lat
              : Number.isFinite(first.lat) && first.lat >= -90 && first.lat <= 90
                ? first.lat
                : 0,
          ),
          lon: round6(
            geo
              ? geo.lon
              : Number.isFinite(first.lon) && first.lon >= -180 && first.lon <= 180
                ? first.lon
                : 0,
          ),
          citationIds: Array.from(citSet).sort(),
          models: Array.from(modelSet).sort(),
          coords,
        });
      }
    }
  }

  const canonical = JSON.stringify({
    schemaVersion: 'curated-epoch-centroids-v1',
    engineVersion: G25_ENGINE_MANIFEST.version,
    entries,
  });
  const sha256 = bytesToHex(sha256BytesSync(encodeUtf8Bytes(canonical)));

  return {
    schemaVersion: 'curated-epoch-centroids-v1',
    engineVersion: G25_ENGINE_MANIFEST.version,
    sha256,
    totalEntries: entries.length,
    totalQuarantined,
    cellCount: PLANETARY_AUDIT_SCOPES.length * PLANETARY_AUDIT_EPOCHS.length,
    entries,
  };
}

export interface PrototypeCellAudit {
  readonly scope: Exclude<WorldScopeId, 'global'>;
  readonly epoch: Exclude<MapEpoch, 'modern'>;
  readonly totalCohorts: number;
  readonly keptCohorts: number;
  readonly quarantinedCohorts: number;
  readonly parentCount: number;
  readonly minParentDistance: number;
  readonly closestParentPair: readonly [string, string] | null;
  readonly collapsedPairs: readonly {
    readonly a: string;
    readonly b: string;
    readonly distance: number;
  }[];
  readonly severeMisassignments: readonly QuarantinedPrototypeRecord[];
}

export interface PrototypePurityAuditReport {
  readonly engineVersion: string;
  readonly cellCount: number;
  readonly totalCohortsAudited: number;
  readonly totalQuarantined: number;
  readonly minSeparationFloor: number;
  readonly cells: readonly PrototypeCellAudit[];
}

/**
 * Gate A planetary audit across all 28 `(worldScope, epoch)` cells (`7` scopes x `4` ancient
 * epochs) with zero silent skips: reports per-cell parent prototype count, minimum pairwise
 * 25D parent centroid separation, collapsed pairs, and quarantined cross-parent anomalies.
 */
export function auditPrototypePurityAndSeparation(
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  options: PrototypePurityOptions & { readonly minSeparationFloor?: number } = {},
): PrototypePurityAuditReport {
  const rawFloor = options.minSeparationFloor;
  const minSeparationFloor =
    rawFloor !== undefined && Number.isFinite(rawFloor) && rawFloor >= 0 ? rawFloor : 0.010;
  const cells: PrototypeCellAudit[] = [];
  let totalCohortsAudited = 0;
  let totalQuarantined = 0;

  for (let s = 0; s < PLANETARY_AUDIT_SCOPES.length; s++) {
    const scope = PLANETARY_AUDIT_SCOPES[s];
    for (let e = 0; e < PLANETARY_AUDIT_EPOCHS.length; e++) {
      const epoch = PLANETARY_AUDIT_EPOCHS[e];
      const presetId = epochToPresetIdForScope(epoch, scope);
      const cellCohorts = cohorts.filter(c => c.models.includes(presetId));
      totalCohortsAudited += cellCohorts.length;
      const filtered = filterPurePrototypeCohorts(cellCohorts, options);
      totalQuarantined += filtered.quarantined.length;

      const byPar = new Map<string, Map<string, WeightedCoordItem[]>>();
      for (let i = 0; i < filtered.kept.length; i++) {
        const c = filtered.kept[i];
        let sm = byPar.get(c.parentGroup);
        if (!sm) {
          sm = new Map<string, WeightedCoordItem[]>();
          byPar.set(c.parentGroup, sm);
        }
        let list = sm.get(c.subgroup);
        if (!list) {
          list = [];
          sm.set(c.subgroup, list);
        }
        list.push({ coords: c.coords, n: c.n, lat: c.lat, lon: c.lon });
      }

      const parents = Array.from(byPar.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([pg, sm]) => ({ pg, coords: weightedStratifiedCentroid(sm) }));

      let minDist = parents.length >= 2 ? Infinity : 0;
      let closestPair: readonly [string, string] | null = null;
      const collapsedPairs: { readonly a: string; readonly b: string; readonly distance: number }[] = [];
      for (let i = 0; i < parents.length; i++) {
        for (let j = i + 1; j < parents.length; j++) {
          const d = euclideanDist25(parents[i].coords, parents[j].coords);
          if (d < minDist) {
            minDist = d;
            closestPair = [parents[i].pg, parents[j].pg];
          }
          if (d < minSeparationFloor) {
            collapsedPairs.push({ a: parents[i].pg, b: parents[j].pg, distance: d });
          }
        }
      }

      cells.push({
        scope,
        epoch,
        totalCohorts: cellCohorts.length,
        keptCohorts: filtered.kept.length,
        quarantinedCohorts: filtered.quarantined.length,
        parentCount: parents.length,
        minParentDistance: minDist,
        closestParentPair: closestPair,
        collapsedPairs,
        severeMisassignments: filtered.quarantined.filter(q => q.silhouetteRatio > 1.25),
      });
    }
  }

  return {
    engineVersion: G25_ENGINE_MANIFEST.version,
    cellCount: cells.length,
    totalCohortsAudited,
    totalQuarantined,
    minSeparationFloor,
    cells,
  };
}

/**
 * Assemble hierarchical subgroup-to-parent source arrays for `computeMapAncestryPies`
 * while preserving every parent centroid in `centroids`.
 */
export function buildHierarchicalFitPanel(
  centroids: readonly SourceSample[],
  subCentroids: readonly SourceSample[],
  subToParent: ReadonlyMap<string, string>,
  isAncientPanelOverride?: boolean,
): { readonly fitSources: readonly SourceSample[]; readonly fitGroupLabels: readonly string[] } {
  const parentCoordMap = new Map<string, G25Vector>();
  for (let i = 0; i < centroids.length; i++) {
    parentCoordMap.set(centroids[i].group, centroids[i].coords);
  }
  const isAncientPanel =
    isAncientPanelOverride !== undefined
      ? Boolean(isAncientPanelOverride)
      : centroids.length > 0 && centroids.every(c => c.id.startsWith('anc_centroid_'));
  const sigmaIndSq = DEFAULT_JAMES_STEIN_SIGMA * DEFAULT_JAMES_STEIN_SIGMA;
  const parentVarSum = new Map<string, number>();
  const parentSubCount = new Map<string, number>();
  if (isAncientPanel && sigmaIndSq > 0) {
    for (let i = 0; i < subCentroids.length; i++) {
      const sc = subCentroids[i];
      const par = subToParent.get(sc.group) ?? sc.group;
      const parVec = parentCoordMap.get(par);
      if (!parVec) continue;
      let devSq = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        const diff = sc.coords[d] - parVec[d];
        devSq += diff * diff;
      }
      parentVarSum.set(par, (parentVarSum.get(par) ?? 0) + devSq);
      parentSubCount.set(par, (parentSubCount.get(par) ?? 0) + 1);
    }
  }
  const hierSources: SourceSample[] = [];
  const hierParents: string[] = [];
  const coveredParents = new Set<string>();
  for (let i = 0; i < subCentroids.length; i++) {
    const sc = subCentroids[i];
    const par = subToParent.get(sc.group) ?? sc.group;
    const parVec = parentCoordMap.get(par);
    if (!parVec) continue;
    let effectiveSource = sc;
    // Smooth sample-size-aware Efron-Morris Empirical Bayes pooling (ancient parent-mode only):
    // `sigma_s^2 = sigma_ind^2 / max(1, n_s)`, `B_s = sigma_s^2 / (sigma_s^2 + tau_p^2)`.
    // Stabilizes sparse (`n = 1..10`) noisy ancient subgroups smoothly without shrinking
    // well-sampled (`n >= 50`) regional clines or introducing step discontinuities.
    if (
      isAncientPanel &&
      sigmaIndSq > 0 &&
      sc.sampleCount !== undefined &&
      Number.isFinite(sc.sampleCount) &&
      sc.sampleCount > 0
    ) {
      const subCnt = parentSubCount.get(par) ?? 1;
      if (subCnt >= 2) {
        const tauSq = (parentVarSum.get(par) ?? 0) / subCnt;
        const sampleVarSq = sigmaIndSq / Math.max(1, sc.sampleCount);
        const denom = sampleVarSq + tauSq;
        const bShrink = denom > 1e-12 ? sampleVarSq / denom : 0;
        if (bShrink > 0.02) {
          const keep = 1 - bShrink;
          const blended = new Array<number>(G25_DIMENSIONS);
          for (let d = 0; d < G25_DIMENSIONS; d++) {
            blended[d] = keep * sc.coords[d] + bShrink * parVec[d];
          }
          effectiveSource = { ...sc, coords: blended as unknown as G25Vector };
        }
      }
    }
    hierSources.push(effectiveSource);
    hierParents.push(par);
    coveredParents.add(par);
  }
  for (let i = 0; i < centroids.length; i++) {
    const c = centroids[i];
    if (!coveredParents.has(c.group)) {
      hierSources.push(c);
      hierParents.push(c.group);
    }
  }
  return hierSources.length > 0
    ? { fitSources: hierSources, fitGroupLabels: hierParents }
    : { fitSources: centroids, fitGroupLabels: centroids.map(c => c.group) };
}

/** Extract sorted display slices (`>= 0.005`) and full positive slices (`> 1e-6`) from groupShares. */
export function extractSortedPieSlices(
  groupShares: ReadonlyMap<string, number>,
): {
  readonly slices: readonly { readonly key: string; readonly share: number }[];
  readonly fullSlices: readonly { readonly key: string; readonly share: number }[];
} {
  const slices: { key: string; share: number }[] = [];
  const fullSlices: { key: string; share: number }[] = [];
  for (const [key, share] of groupShares.entries()) {
    if (share > 1e-6) {
      fullSlices.push({ key, share });
      if (share >= 0.005) slices.push({ key, share });
    }
  }
  slices.sort((a, b) => b.share - a.share || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { slices, fullSlices };
}

export interface RegionalSurfaceAnchorLike {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
}

export interface RegionalSurfaceDampingOptions {
  /** Maximum geographic neighborhood radius in km (`default: 350`). */
  readonly maxRadiusKm?: number;
  /** Number of nearest local geographic neighbors to compare (`default: 6`). */
  readonly neighborK?: number;
  /** Minimum local neighbors required before damping activates (`default: 3`). */
  readonly minNeighbors?: number;
}

const MAX_DAMPING_NEIGHBOR_K = 64;
const MAX_DAMPING_KEYS = 512;
const MAX_DAMPING_RADIUS_KM = 2500;

/**
 * 100% Universal Local-Neighborhood Huber Damping for regional modern Hybrid Territory surfaces
 * (zero population, country, or region hardcoding). Smoothly damps secondary `m17_*` sub-town
 * share spikes toward their geographic `K=6` neighbor median when surrounded by consistent local
 * neighbors (`localMedDev <= 0.18`) and discordant with every local neighbor (`minNeighborSelfTv >= threshold`),
 * preventing skewed sub-town cohorts from punching bullseye islands into Kriging surfaces while
 * leaving canonical `mod_*` averages, primary `xmod_*` ethnic cohorts, islands, and sharp borders untouched.
 */
export function dampRegionalSurfaceOutliers(
  points: readonly RegionalSurfaceAnchorLike[],
  shareMatrix: readonly Float32Array[],
  options: RegionalSurfaceDampingOptions = {},
): readonly Float32Array[] {
  if (!Array.isArray(points) || !Array.isArray(shareMatrix)) return shareMatrix;
  const n = points.length;
  if (n < 4 || shareMatrix.length !== n) return shareMatrix;
  const rawNumKeys = shareMatrix[0]?.length;
  if (
    typeof rawNumKeys !== 'number' ||
    !Number.isSafeInteger(rawNumKeys) ||
    rawNumKeys <= 0 ||
    rawNumKeys > MAX_DAMPING_KEYS
  ) {
    return shareMatrix;
  }
  const numKeys = rawNumKeys;

  const opts: Record<string, unknown> =
    options !== null && typeof options === 'object' ? (options as Record<string, unknown>) : {};
  const rawMaxRad = Object.hasOwn(opts, 'maxRadiusKm') ? opts.maxRadiusKm : undefined;
  const maxRadiusKm =
    typeof rawMaxRad === 'number' && Number.isFinite(rawMaxRad) && rawMaxRad > 0
      ? Math.min(MAX_DAMPING_RADIUS_KM, rawMaxRad)
      : 350;
  const rawK = Object.hasOwn(opts, 'neighborK') ? opts.neighborK : undefined;
  const parsedK =
    typeof rawK === 'number' && Number.isFinite(rawK) && rawK >= 3
      ? Math.min(MAX_DAMPING_NEIGHBOR_K, Math.floor(rawK))
      : 6;
  const rawMinNb = Object.hasOwn(opts, 'minNeighbors') ? opts.minNeighbors : undefined;
  const parsedMinNb =
    typeof rawMinNb === 'number' && Number.isFinite(rawMinNb) && rawMinNb >= 2
      ? Math.floor(rawMinNb)
      : 3;

  // Validate points and shareMatrix rows upfront (exact length, finite non-negative shares, positive sum).
  const validIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const row = shareMatrix[i];
    if (
      !p ||
      typeof p !== 'object' ||
      typeof p.id !== 'string' ||
      !Number.isFinite(p.lat) ||
      !Number.isFinite(p.lon) ||
      p.lat < -90 ||
      p.lat > 90 ||
      p.lon < -180 ||
      p.lon > 180 ||
      !row ||
      row.length !== numKeys
    ) {
      continue;
    }
    let rowOk = true;
    let rowSum = 0;
    for (let k = 0; k < numKeys; k++) {
      const v = row[k];
      if (!Number.isFinite(v) || v < 0) {
        rowOk = false;
        break;
      }
      rowSum += v;
    }
    if (rowOk && Number.isFinite(rowSum) && rowSum > 1e-6) {
      validIndices.push(i);
    }
  }
  const vLen = validIndices.length;
  if (vLen < 4) return shareMatrix;
  const neighborK = Math.min(parsedK, vLen - 1);
  const minNeighbors = Math.min(neighborK, parsedMinNb);
  if (vLen < minNeighbors + 1) return shareMatrix;

  validIndices.sort((a, b) => points[a].lat - points[b].lat || a - b);
  const sortedLats = new Float64Array(vLen);
  const sortedLons = new Float64Array(vLen);
  const isCanonicalMod = new Uint8Array(n);
  for (let i = 0; i < vLen; i++) {
    const idx = validIndices[i];
    sortedLats[i] = points[idx].lat;
    sortedLons[i] = points[idx].lon;
    const id = points[idx].id;
    if (id.startsWith('mod_') || id.startsWith('m1900_') || id.startsWith('m2026_')) {
      isCanonicalMod[idx] = 1;
    }
  }

  const maxLatDelta = maxRadiusKm / 111.0 + 0.25;
  const tvDist = (a: Float32Array, b: Float32Array): number => {
    let sum = 0;
    for (let k = 0; k < numKeys; k++) sum += Math.abs(a[k] - b[k]);
    return 0.5 * sum;
  };
  const medianFloat = (vals: Float64Array, len: number): number => {
    for (let a = 1; a < len; a++) {
      const key = vals[a];
      let b = a - 1;
      while (b >= 0 && vals[b] > key) {
        vals[b + 1] = vals[b];
        b--;
      }
      vals[b + 1] = key;
    }
    const mid = len >> 1;
    return (len & 1) === 1 ? vals[mid] : 0.5 * (vals[mid - 1] + vals[mid]);
  };

  const out: Float32Array[] = new Array(n);
  const colBuf = new Float64Array(neighborK);
  const nbDevs = new Float64Array(neighborK);
  const absDevs = new Float64Array(neighborK);
  const medVec = new Float32Array(numKeys);
  const topIdx = new Int32Array(neighborK);
  const topKm = new Float64Array(neighborK);

  for (let i = 0; i < n; i++) {
    out[i] = shareMatrix[i];
  }

  for (let vi = 0; vi < vLen; vi++) {
    const i = validIndices[vi];
    // Strictly restrict surface Huber damping to secondary m17_* sub-town anchors;
    // canonical mod_* regional averages and primary xmod_* ethnic/indigenous cohorts stay untouched.
    if (!points[i].id.startsWith('m17_')) continue;

    const aLat = sortedLats[vi];
    const aLon = sortedLons[vi];
    // Pole-safe upper-bound longitude window evaluated at the poleward edge of the latitude band.
    const poleLat = Math.min(90, Math.abs(aLat) + maxLatDelta);
    const cosPole = Math.cos(poleLat * (Math.PI / 180));
    const maxLonDelta = cosPole <= 1e-6 ? 180 : Math.min(180, maxLatDelta / cosPole);
    let topCount = 0;
    let cutoff = maxRadiusKm;
    let hasNearbyCanonicalMod = false;

    for (let dir = -1; dir <= 1; dir += 2) {
      let cur = vi + dir;
      while (cur >= 0 && cur < vLen) {
        const dLat = Math.abs(sortedLats[cur] - aLat);
        const curLatLimit =
          topCount === neighborK
            ? Math.min(maxLatDelta, Math.max(hasNearbyCanonicalMod ? 0 : 150, cutoff) / 111.0 + 0.05)
            : maxLatDelta;
        if (dLat > curLatLimit) break;
        const rawDLon = Math.abs(sortedLons[cur] - aLon);
        if (rawDLon > maxLonDelta && 360 - rawDLon > maxLonDelta) {
          cur += dir;
          continue;
        }
        const j = validIndices[cur];
        const km = haversineDistanceKm(aLat, aLon, sortedLats[cur], sortedLons[cur]);
        if (km <= maxRadiusKm) {
          if (isCanonicalMod[j] && km <= 150) hasNearbyCanonicalMod = true;
          if (topCount < neighborK) {
            topIdx[topCount] = j;
            topKm[topCount] = km;
            topCount += 1;
            if (topCount === neighborK) {
              let maxK = 0;
              for (let t = 1; t < topCount; t++) if (topKm[t] > topKm[maxK]) maxK = t;
              cutoff = topKm[maxK];
            }
          } else if (km < cutoff) {
            let maxK = 0;
            for (let t = 1; t < topCount; t++) if (topKm[t] > topKm[maxK]) maxK = t;
            topIdx[maxK] = j;
            topKm[maxK] = km;
            let nextMax = 0;
            for (let t = 1; t < topCount; t++) if (topKm[t] > topKm[nextMax]) nextMax = t;
            cutoff = topKm[nextMax];
          }
        }
        cur += dir;
      }
    }

    if (topCount < minNeighbors) continue;

    let medSum = 0;
    for (let k = 0; k < numKeys; k++) {
      for (let t = 0; t < topCount; t++) colBuf[t] = shareMatrix[topIdx[t]][k];
      const m = medianFloat(colBuf, topCount);
      medVec[k] = m;
      medSum += m;
    }
    if (!Number.isFinite(medSum) || medSum <= 1e-6) continue;
    const invMed = 1 / medSum;
    for (let k = 0; k < numKeys; k++) medVec[k] *= invMed;

    let minNeighborSelfTv = Number.POSITIVE_INFINITY;
    for (let t = 0; t < topCount; t++) {
      const nbRow = shareMatrix[topIdx[t]];
      nbDevs[t] = tvDist(nbRow, medVec);
      const selfNb = tvDist(shareMatrix[i], nbRow);
      if (selfNb < minNeighborSelfTv) minNeighborSelfTv = selfNb;
    }
    const localMedDev = medianFloat(nbDevs, topCount);
    // Border-preservation guard: never damp when surrounding local neighbors themselves disagree.
    if (!Number.isFinite(localMedDev) || localMedDev > 0.18) continue;
    for (let t = 0; t < topCount; t++) {
      absDevs[t] = Math.abs(nbDevs[t] - localMedDev);
    }
    const localMad = Math.max(0.04, 1.4826 * medianFloat(absDevs, topCount));
    const devSelf = tvDist(shareMatrix[i], medVec);

    const threshold = hasNearbyCanonicalMod
      ? Math.max(0.14, localMedDev + 1.5 * localMad)
      : topCount >= 4
        ? Math.max(0.28, localMedDev + 2.8 * localMad)
        : Number.POSITIVE_INFINITY;

    // Require discordance against both the neighborhood median and the closest concordant neighbor
    // so genuine minority/border clines with even one agreeing neighbor are never overwritten.
    if (
      Number.isFinite(devSelf) &&
      devSelf > threshold &&
      Number.isFinite(minNeighborSelfTv) &&
      minNeighborSelfTv >= threshold
    ) {
      const alpha = threshold / devSelf;
      const oneMinusA = 1 - alpha;
      const src = shareMatrix[i];
      const damped = new Float32Array(numKeys);
      let dSum = 0;
      for (let k = 0; k < numKeys; k++) {
        const v = alpha * src[k] + oneMinusA * medVec[k];
        damped[k] = Number.isFinite(v) && v > 0 ? v : 0;
        dSum += damped[k];
      }
      if (Number.isFinite(dSum) && dSum > 1e-6) {
        const invD = 1 / dSum;
        for (let k = 0; k < numKeys; k++) damped[k] *= invD;
        out[i] = damped;
      }
    }
  }

  return out;
}
