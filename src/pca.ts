import {
  G25_DIMENSIONS,
  type AncientCohort,
  type G25Vector,
  type GranularityMode,
  type ModernPopulation,
  type ParsedSample,
  type PcaModel,
  type PcaPoint,
  type WorldScopeId,
} from './types.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import { filterAncientByScope, filterModernByScope } from './worldScopes.js';

/** Number of principal components exposed in the extended 10-axis PCA representation. */
export const PCA_EXTENDED_AXES = 10 as const;

/** Extended 10-axis PCA model preserving 100% backwards compatibility with PcaModel. */
export interface PcaModel10 extends PcaModel {
  /** Top 10 orthonormal 25D eigenvectors (PC1..PC10), sorted by descending eigenvalue. */
  readonly components10: readonly (readonly number[])[];
  /** Exact eigenvalue share (fraction in [0, 1]) explained by PC1..PC10. */
  readonly varianceExplained10: readonly number[];
  /** Rounded percentage variance explained (in [0, 100]) for PC1..PC10, matching variancePct[0..3]. */
  readonly variancePct10: readonly number[];
  /** Cumulative exact variance share in [0, 1] across PC1..PC10 for scree diagnostics. */
  readonly cumulativeVariance10: readonly number[];
  /** Raw sample covariance eigenvalues for PC1..PC10. */
  readonly eigenvalues10: readonly number[];
}

/** Extended PCA point preserving legacy 4D `projected` while adding full `coords10` and 25D `coords`. */
export interface PcaPoint10 extends PcaPoint {
  /** Projected coordinates along PC1..PC10 (length 10; indices 0..3 match `projected`). */
  readonly coords10: readonly number[];
  /** Source 25D G25 vector retained for exact 25D distance diagnostics and Prim MST construction. */
  readonly coords: G25Vector;
  /** Exact squared 25D centered norm ||v - mean||^2 for O(1) exact hidden-dimension residual calculation. */
  readonly totalCenteredNormSq: number;
}

export interface PcaDiagnosticPointInput {
  readonly id: string;
  readonly coords10?: readonly number[];
  readonly projected?: readonly [number, number, number, number];
  readonly coords?: G25Vector;
  readonly totalCenteredNormSq?: number;
}

export interface PcaPointHiddenDistance {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly dHidden: number;
  readonly hiddenVarianceFraction: number;
}

export interface PcaPlaneDiagnostics {
  readonly axisX: number;
  readonly axisY: number;
  readonly pointCount: number;
  readonly sampledPairCount: number;
  readonly kruskalStress1: number;
  readonly spearmanRho: number;
  readonly meanHiddenDistance: number;
  readonly maxHiddenDistance: number;
  readonly maxHiddenPointId: string | null;
  readonly perPoint: readonly PcaPointHiddenDistance[];
}

/**
 * Single edge in an exact non-cladistic 25D Euclidean Prim Minimum Spanning Tree.
 * Links nearest geometric neighbors without imposing a bifurcating phylogenetic tree
 * onto admixed populations (avoiding NJ/UPGMA admixed-taxon distortion).
 */
export interface PrimMstEdge {
  readonly fromId: string;
  readonly toId: string;
  readonly distance25d: number;
}

/**
 * Pure-TypeScript exact Jacobi symmetric eigendecomposition for the 25x25
 * sample covariance matrix. Computes top 4 legacy components plus top 10
 * orthonormal principal components (PC1..PC10) and exact explained variance
 * shares from the single Jacobi pass at 0 ms extra eigensolver cost.
 */
export function fitPcaModel(vectors: readonly G25Vector[]): PcaModel10 {
  const n = vectors.length;
  const d = G25_DIMENSIONS;

  if (n === 0) {
    throw new Error('Cannot fit PCA on an empty vector set.');
  }

  let maxRawAbs = 0;
  for (let i = 0; i < n; i++) {
    const v = vectors[i];
    if (!v || v.length !== d) {
      throw new RangeError(`PCA vector [${i}] must have exactly ${d} coordinates.`);
    }
    for (let k = 0; k < d; k++) {
      if (!Number.isFinite(v[k])) {
        throw new RangeError(`PCA vector [${i}][${k}] must be finite.`);
      }
      const a = Math.abs(v[k]);
      if (a > maxRawAbs) maxRawAbs = a;
    }
  }

  // Overflow- and underflow-safe pre-subtraction scaling for extreme finite vectors
  // (|v| > 1e100 or 1e-300 <= |v| < 1e-3, guarding subnormal 1/maxRawAbs -> Infinity) (`H18-B-07`).
  const covScale =
    maxRawAbs >= 1e-300 && (maxRawAbs > 1e100 || maxRawAbs < 1e-3) ? 1 / maxRawAbs : 1;
  const mean = new Float64Array(d);
  const scaledMean = new Float64Array(d);
  for (let i = 0; i < n; i++) {
    const v = vectors[i];
    const wNew = 1 / (i + 1);
    const wKeep = 1 - wNew;
    for (let k = 0; k < d; k++) {
      mean[k] = i === 0 ? v[k] : mean[k] * wKeep + v[k] * wNew;
      const sv = v[k] * covScale;
      scaledMean[k] = i === 0 ? sv : scaledMean[k] * wKeep + sv * wNew;
    }
  }

  // Symmetric covariance matrix C = (1 / (n - 1)) * X_c^T X_c (in scaled coordinates when covScale !== 1)
  const cov = new Float64Array(d * d);
  for (let i = 0; i < n; i++) {
    const v = vectors[i];
    for (let r = 0; r < d; r++) {
      const dr = covScale === 1 ? v[r] - mean[r] : v[r] * covScale - scaledMean[r];
      const rowOff = r * d;
      for (let c = r; c < d; c++) {
        const dc = covScale === 1 ? v[c] - mean[c] : v[c] * covScale - scaledMean[c];
        cov[rowOff + c] += dr * dc;
      }
    }
  }
  const denom = Math.max(1, n - 1);
  for (let r = 0; r < d; r++) {
    for (let c = r; c < d; c++) {
      const val = cov[r * d + c] / denom;
      cov[r * d + c] = val;
      cov[c * d + r] = val;
    }
  }

  // Eigenvector matrix V initialized to identity (column j = eigenvector j)
  const eigVecs = new Float64Array(d * d);
  for (let i = 0; i < d; i++) eigVecs[i * d + i] = 1;

  let maxDiag = 0;
  for (let i = 0; i < d; i++) {
    const da = Math.abs(cov[i * d + i]);
    if (da > maxDiag) maxDiag = da;
  }
  const rotEps = Math.max(1e-300, maxDiag * 1e-14);
  const stopEps = Math.max(1e-300, maxDiag * 1e-13);

  // Cyclic Jacobi rotations until off-diagonal norm < relative threshold (`H18-B-07`)
  const maxSweeps = 60;
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < d - 1; p++) {
      for (let q = p + 1; q < d; q++) {
        const apq = cov[p * d + q];
        const absApq = Math.abs(apq);
        if (absApq > maxOff) maxOff = absApq;
        if (absApq < rotEps) continue;

        const app = cov[p * d + p];
        const aqq = cov[q * d + q];
        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        cov[p * d + p] = app - t * apq;
        cov[q * d + q] = aqq + t * apq;
        cov[p * d + q] = 0;
        cov[q * d + p] = 0;

        for (let r = 0; r < d; r++) {
          if (r === p || r === q) continue;
          const arp = cov[r * d + p];
          const arq = cov[r * d + q];
          const nrp = c * arp - s * arq;
          const nrq = s * arp + c * arq;
          cov[r * d + p] = nrp;
          cov[p * d + r] = nrp;
          cov[r * d + q] = nrq;
          cov[q * d + r] = nrq;
        }

        for (let r = 0; r < d; r++) {
          const vrp = eigVecs[r * d + p];
          const vrq = eigVecs[r * d + q];
          eigVecs[r * d + p] = c * vrp - s * vrq;
          eigVecs[r * d + q] = s * vrp + c * vrq;
        }
      }
    }
    if (maxOff < stopEps) break;
  }

  const pairs: { value: number; col: number }[] = [];
  let totalVar = 0;
  for (let i = 0; i < d; i++) {
    const val = Math.max(0, cov[i * d + i]);
    totalVar += val;
    pairs.push({ value: val, col: i });
  }
  pairs.sort((a, b) => b.value - a.value);

  const axisCount = Math.min(PCA_EXTENDED_AXES, d);
  const components10: number[][] = [];
  const varianceExplained10: number[] = [];
  const variancePct10: number[] = [];
  const cumulativeVariance10: number[] = [];
  const eigenvalues10: number[] = [];
  let cumShare = 0;

  for (let k = 0; k < axisCount; k++) {
    const col = pairs[k].col;
    const vec = new Array<number>(d);
    // Canonical sign convention: largest-magnitude loading is positive for deterministic axes
    let maxIdx = 0;
    for (let r = 0; r < d; r++) {
      vec[r] = eigVecs[r * d + col];
      if (Math.abs(vec[r]) > Math.abs(vec[maxIdx])) maxIdx = r;
    }
    const sign = vec[maxIdx] < 0 ? -1 : 1;
    for (let r = 0; r < d; r++) vec[r] *= sign;
    components10.push(vec);

    const share = totalVar > 0 ? pairs[k].value / totalVar : 0;
    cumShare += share;
    varianceExplained10.push(share);
    variancePct10.push(Number((share * 100).toFixed(1)));
    cumulativeVariance10.push(Math.min(1, cumShare));
    let rawEig = pairs[k].value;
    if (covScale !== 1 && rawEig > 0) {
      const unscaled = (rawEig / covScale) / covScale;
      rawEig = Number.isFinite(unscaled) ? unscaled : Number.MAX_VALUE;
    }
    eigenvalues10.push(rawEig);
  }

  return {
    mean: Array.from(mean),
    components: components10.slice(0, 4),
    variancePct: [variancePct10[0], variancePct10[1], variancePct10[2], variancePct10[3]],
    components10,
    varianceExplained10,
    variancePct10,
    cumulativeVariance10,
    eigenvalues10,
  };
}

/** Project a 25D G25 vector into the fitted 4-axis PCA coordinate space. */
export function projectG25ToPca(
  vector: G25Vector,
  model: PcaModel,
): readonly [number, number, number, number] {
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let axis = 0; axis < 4; axis++) {
    const ev = model.components[axis];
    let dot = 0;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      dot += (vector[k] - model.mean[k]) * ev[k];
    }
    out[axis] = dot;
  }
  return out;
}

/** Backwards-compatible alias for projectG25ToPca. */
export const projectOntoPca = projectG25ToPca;

/** Project a 25D G25 vector onto PC1..PC10 (or all available axes on a legacy 4-axis PcaModel). */
export function projectG25ToPca10(
  vector: G25Vector,
  model: PcaModel | PcaModel10,
): readonly number[] {
  const comps = 'components10' in model && Array.isArray(model.components10)
    ? model.components10
    : model.components;
  const out = new Array<number>(comps.length);
  for (let axis = 0; axis < comps.length; axis++) {
    const ev = comps[axis];
    let dot = 0;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      dot += (vector[k] - model.mean[k]) * ev[k];
    }
    out[axis] = dot;
  }
  return out;
}

function centeredNormSq25(vector: G25Vector, mean: readonly number[]): number {
  let sumSq = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const diff = vector[k] - mean[k];
    sumSq += diff * diff;
  }
  return sumSq;
}

function euclidean25(a: readonly number[], b: readonly number[]): number {
  let sumSq = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const diff = a[k] - b[k];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

function computeFractionalRanks(values: Float64Array): Float64Array {
  const m = values.length;
  const order = new Int32Array(m);
  for (let i = 0; i < m; i++) order[i] = i;
  order.sort((a, b) => values[a] - values[b]);

  const ranks = new Float64Array(m);
  let i = 0;
  while (i < m) {
    let j = i + 1;
    const vi = values[order[i]];
    while (j < m && values[order[j]] === vi) j++;
    const avgRank = (i + j - 1) * 0.5 + 1;
    for (let k = i; k < j; k++) {
      ranks[order[k]] = avgRank;
    }
    i = j;
  }
  return ranks;
}

function computeSpearmanRho(x: Float64Array, y: Float64Array): number {
  const m = x.length;
  if (m < 2) return 1;
  const rx = computeFractionalRanks(x);
  const ry = computeFractionalRanks(y);
  const meanRank = (m + 1) * 0.5;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < m; i++) {
    const dx = rx[i] - meanRank;
    const dy = ry[i] - meanRank;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom <= 1e-15) return 0;
  return Math.max(-1, Math.min(1, num / denom));
}

function extractPointAxes(pt: PcaDiagnosticPointInput): readonly number[] {
  if (pt.coords10 && pt.coords10.length > 0) return pt.coords10;
  if (pt.projected) return pt.projected;
  return [];
}

/**
 * Compute projection fidelity diagnostics for any 2D PCA plane (axisX, axisY in 0..9):
 * - Per-point dHidden (residual Euclidean distance outside the 2D projection plane)
 * - Global Kruskal Stress-1 between 2D plane distances and exact 25D Euclidean distances
 * - Global Spearman rank correlation rho between 2D plane and 25D Euclidean distances
 */
export function computePcaPlaneDiagnostics(
  points: readonly PcaDiagnosticPointInput[],
  axisX = 0,
  axisY = 1,
  options: { readonly maxPairwisePoints?: number } = {},
): PcaPlaneDiagnostics {
  if (!Number.isInteger(axisX) || !Number.isInteger(axisY) || axisX < 0 || axisY < 0 || axisX === axisY) {
    throw new RangeError(`Invalid PCA plane axes (${axisX}, ${axisY}): axes must be distinct non-negative integers.`);
  }

  const n = points.length;
  if (n === 0) {
    return {
      axisX,
      axisY,
      pointCount: 0,
      sampledPairCount: 0,
      kruskalStress1: 0,
      spearmanRho: 1,
      meanHiddenDistance: 0,
      maxHiddenDistance: 0,
      maxHiddenPointId: null,
      perPoint: [],
    };
  }

  // Validate axis bounds against the first point's projected vector.
  const firstAxes = extractPointAxes(points[0]);
  if (axisX >= firstAxes.length || axisY >= firstAxes.length) {
    throw new RangeError(
      `Requested PCA axes (${axisX}, ${axisY}) exceed available projected axis count (${firstAxes.length}).`,
    );
  }

  // Compute sample 25D centroid if coords exist and totalCenteredNormSq was omitted.
  let fallbackMean: Float64Array | null = null;
  let allHaveCoords = true;
  let needsFallbackMean = false;
  for (let i = 0; i < n; i++) {
    if (!points[i].coords) allHaveCoords = false;
    else if (points[i].totalCenteredNormSq === undefined) needsFallbackMean = true;
  }
  if (allHaveCoords && needsFallbackMean) {
    fallbackMean = new Float64Array(G25_DIMENSIONS);
    for (let i = 0; i < n; i++) {
      const c = points[i].coords as G25Vector;
      for (let k = 0; k < G25_DIMENSIONS; k++) fallbackMean[k] += c[k];
    }
    for (let k = 0; k < G25_DIMENSIONS; k++) fallbackMean[k] /= n;
  }

  const perPoint: PcaPointHiddenDistance[] = new Array(n);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let hiddenSum = 0;
  let maxHidden = -1;
  let maxHiddenId: string | null = null;

  for (let i = 0; i < n; i++) {
    const pt = points[i];
    const axes = extractPointAxes(pt);
    const x = axes[axisX] ?? 0;
    const y = axes[axisY] ?? 0;
    xs[i] = x;
    ys[i] = y;
    const planeSq = x * x + y * y;

    let otherAxesSq = 0;
    for (let k = 0; k < axes.length; k++) {
      if (k !== axisX && k !== axisY) {
        otherAxesSq += axes[k] * axes[k];
      }
    }

    let totalNormSq: number;
    if (pt.totalCenteredNormSq !== undefined && Number.isFinite(pt.totalCenteredNormSq)) {
      totalNormSq = Math.max(planeSq + otherAxesSq, pt.totalCenteredNormSq);
    } else if (pt.coords && fallbackMean) {
      let cSq = 0;
      for (let k = 0; k < G25_DIMENSIONS; k++) {
        const diff = pt.coords[k] - fallbackMean[k];
        cSq += diff * diff;
      }
      totalNormSq = Math.max(planeSq + otherAxesSq, cSq);
    } else {
      totalNormSq = planeSq + otherAxesSq;
    }

    const hiddenSq = Math.max(0, totalNormSq - planeSq);
    const dHidden = Math.sqrt(hiddenSq);
    const hiddenVarianceFraction = totalNormSq > 1e-18 ? Math.min(1, hiddenSq / totalNormSq) : 0;

    hiddenSum += dHidden;
    if (dHidden > maxHidden) {
      maxHidden = dHidden;
      maxHiddenId = pt.id;
    }

    perPoint[i] = {
      id: pt.id,
      x,
      y,
      dHidden,
      hiddenVarianceFraction,
    };
  }

  if (n === 1) {
    return {
      axisX,
      axisY,
      pointCount: 1,
      sampledPairCount: 0,
      kruskalStress1: 0,
      spearmanRho: 1,
      meanHiddenDistance: hiddenSum,
      maxHiddenDistance: maxHidden < 0 ? 0 : maxHidden,
      maxHiddenPointId: maxHiddenId,
      perPoint,
    };
  }

  // Deterministic strided selection when n exceeds maxPairwisePoints to keep runtime < 15 ms.
  const rawMaxPts = options.maxPairwisePoints;
  const maxPts = Math.max(
    2,
    Math.floor(typeof rawMaxPts === 'number' && Number.isFinite(rawMaxPts) ? rawMaxPts : 250),
  );
  const indices: number[] = [];
  if (n <= maxPts) {
    for (let i = 0; i < n; i++) indices.push(i);
  } else {
    for (let s = 0; s < maxPts; s++) {
      indices.push(Math.floor((s * (n - 1)) / (maxPts - 1)));
    }
  }

  const mPts = indices.length;
  const pairCount = (mPts * (mPts - 1)) / 2;
  const d2Arr = new Float64Array(pairCount);
  const dFullArr = new Float64Array(pairCount);
  let stressNum = 0;
  let stressDen = 0;
  let pIdx = 0;

  for (let a = 0; a < mPts; a++) {
    const ia = indices[a];
    const pta = points[ia];
    const axA = extractPointAxes(pta);
    const xa = xs[ia];
    const ya = ys[ia];
    for (let b = a + 1; b < mPts; b++) {
      const ib = indices[b];
      const ptb = points[ib];
      const dx = xa - xs[ib];
      const dy = ya - ys[ib];
      const d2 = Math.sqrt(dx * dx + dy * dy);

      let dFull: number;
      if (allHaveCoords) {
        dFull = euclidean25(pta.coords as G25Vector, ptb.coords as G25Vector);
      } else {
        const axB = extractPointAxes(ptb);
        const dim = Math.min(axA.length, axB.length);
        let sumSq = 0;
        for (let k = 0; k < dim; k++) {
          const dk = axA[k] - axB[k];
          sumSq += dk * dk;
        }
        dFull = Math.sqrt(sumSq);
      }

      d2Arr[pIdx] = d2;
      dFullArr[pIdx] = dFull;
      const err = dFull - d2;
      stressNum += err * err;
      stressDen += dFull * dFull;
      pIdx++;
    }
  }

  const kruskalStress1 = stressDen > 1e-18 ? Math.sqrt(stressNum / stressDen) : 0;
  const spearmanRho = computeSpearmanRho(d2Arr, dFullArr);

  return {
    axisX,
    axisY,
    pointCount: n,
    sampledPairCount: pairCount,
    kruskalStress1,
    spearmanRho,
    meanHiddenDistance: hiddenSum / n,
    maxHiddenDistance: maxHidden < 0 ? 0 : maxHidden,
    maxHiddenPointId: maxHiddenId,
    perPoint,
  };
}

/**
 * Lightweight 2D PCA plane stress & rank-correlation summary that subsamples up to
 * `maxPairwisePoints` (default 100) before scanning coordinates, avoiding full O(N) per-point
 * hidden-distance scans when ranking all 15 PC1..PC6 candidate planes on 20,000+ points.
 */
export function computePcaPlaneStressOnly(
  points: readonly PcaDiagnosticPointInput[],
  axisX = 0,
  axisY = 1,
  options: { readonly maxPairwisePoints?: number } = {},
): {
  readonly axisX: number;
  readonly axisY: number;
  readonly pointCount: number;
  readonly sampledPairCount: number;
  readonly kruskalStress1: number;
  readonly spearmanRho: number;
} {
  if (!Number.isInteger(axisX) || !Number.isInteger(axisY) || axisX < 0 || axisY < 0 || axisX === axisY) {
    throw new RangeError(`Invalid PCA plane axes (${axisX}, ${axisY}): axes must be distinct non-negative integers.`);
  }
  const n = points.length;
  if (n <= 1) {
    if (n === 1) {
      const firstAxes = extractPointAxes(points[0]);
      if (axisX >= firstAxes.length || axisY >= firstAxes.length) {
        throw new RangeError(
          `Requested PCA axes (${axisX}, ${axisY}) exceed available projected axis count (${firstAxes.length}).`,
        );
      }
    }
    return {
      axisX,
      axisY,
      pointCount: n,
      sampledPairCount: 0,
      kruskalStress1: 0,
      spearmanRho: 1,
    };
  }
  const firstAxes = extractPointAxes(points[0]);
  if (axisX >= firstAxes.length || axisY >= firstAxes.length) {
    throw new RangeError(
      `Requested PCA axes (${axisX}, ${axisY}) exceed available projected axis count (${firstAxes.length}).`,
    );
  }
  const rawMaxPts = options.maxPairwisePoints;
  const maxPts = Math.max(
    2,
    Math.floor(typeof rawMaxPts === 'number' && Number.isFinite(rawMaxPts) ? rawMaxPts : 100),
  );
  const mPts = Math.min(n, maxPts);
  const subPoints: PcaDiagnosticPointInput[] = new Array(mPts);
  const subAxes: (readonly number[])[] = new Array(mPts);
  const subX = new Float64Array(mPts);
  const subY = new Float64Array(mPts);
  let allHaveCoords = true;
  for (let s = 0; s < mPts; s++) {
    const idx = n <= maxPts ? s : Math.floor((s * (n - 1)) / (mPts - 1));
    const pt = points[idx];
    subPoints[s] = pt;
    if (!pt.coords) allHaveCoords = false;
    const ax = extractPointAxes(pt);
    subAxes[s] = ax;
    subX[s] = ax[axisX] ?? 0;
    subY[s] = ax[axisY] ?? 0;
  }

  const pairCount = (mPts * (mPts - 1)) / 2;
  const d2Arr = new Float64Array(pairCount);
  const dFullArr = new Float64Array(pairCount);
  let stressNum = 0;
  let stressDen = 0;
  let pIdx = 0;
  for (let a = 0; a < mPts; a++) {
    const pta = subPoints[a];
    const axA = subAxes[a];
    const xa = subX[a];
    const ya = subY[a];
    for (let b = a + 1; b < mPts; b++) {
      const dx = xa - subX[b];
      const dy = ya - subY[b];
      const d2 = Math.sqrt(dx * dx + dy * dy);
      let dFull: number;
      if (allHaveCoords) {
        dFull = euclidean25(pta.coords as G25Vector, subPoints[b].coords as G25Vector);
      } else {
        const axB = subAxes[b];
        const dim = Math.min(axA.length, axB.length);
        let sumSq = 0;
        for (let k = 0; k < dim; k++) {
          const dk = axA[k] - axB[k];
          sumSq += dk * dk;
        }
        dFull = Math.sqrt(sumSq);
      }
      d2Arr[pIdx] = d2;
      dFullArr[pIdx] = dFull;
      const err = dFull - d2;
      stressNum += err * err;
      stressDen += dFull * dFull;
      pIdx++;
    }
  }
  return {
    axisX,
    axisY,
    pointCount: n,
    sampledPairCount: pairCount,
    kruskalStress1: stressDen > 1e-18 ? Math.sqrt(stressNum / stressDen) : 0,
    spearmanRho: computeSpearmanRho(d2Arr, dFullArr),
  };
}

/**
 * Compute an exact non-cladistic 25D Euclidean Prim Minimum Spanning Tree over
 * the supplied population vectors. Connects every population via minimum total
 * 25D distance without imposing a bifurcating NJ/UPGMA cladogram onto admixed taxa.
 */
export function computePrimMst(
  points: readonly { readonly id: string; readonly coords: G25Vector }[],
): readonly PrimMstEdge[] {
  const n = points.length;
  if (n <= 1) return [];

  const inTree = new Uint8Array(n);
  const minDist = new Float64Array(n);
  const parent = new Int32Array(n);

  inTree[0] = 1;
  const c0 = points[0].coords;
  for (let i = 1; i < n; i++) {
    minDist[i] = euclidean25(c0, points[i].coords);
    parent[i] = 0;
  }

  const edges: PrimMstEdge[] = [];

  for (let step = 0; step < n - 1; step++) {
    let bestU = -1;
    let bestD = Infinity;
    for (let i = 1; i < n; i++) {
      if (inTree[i] === 0 && minDist[i] < bestD) {
        bestD = minDist[i];
        bestU = i;
      }
    }
    if (bestU < 0) break;

    inTree[bestU] = 1;
    edges.push({
      fromId: points[parent[bestU]].id,
      toId: points[bestU].id,
      distance25d: bestD,
    });

    const cu = points[bestU].coords;
    for (let v = 1; v < n; v++) {
      if (inTree[v] === 1) continue;
      const d = euclidean25(cu, points[v].coords);
      if (d < minDist[v]) {
        minDist[v] = d;
        parent[v] = bestU;
      }
    }
  }

  return edges;
}

/**
 * Fit (or reuse) a 10-axis Jacobi PCA model and project combined Modern, Ancient,
 * and optional user samples without mutating core corpus exports.
 * Pass `worldScope` to fit the PCA natively on a single World Region's cohorts.
 */
export function buildPcaPoints(
  options: {
    readonly model?: PcaModel | PcaModel10;
    readonly worldScope?: WorldScopeId;
    readonly granularity?: GranularityMode;
    readonly modern?: readonly ModernPopulation[];
    readonly ancient?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly userSamples?: readonly ParsedSample[];
    readonly includeModern?: boolean;
    readonly includeAncient?: boolean;
  } = {},
): { readonly model: PcaModel10; readonly points: readonly PcaPoint10[] } {
  const includeModern = options.includeModern ?? true;
  const includeAncient = options.includeAncient ?? true;
  const granularity = options.granularity ?? 'parent';
  const baseModern = options.modern ?? MODERN_POPULATIONS;
  const baseAncient = options.ancient ?? ANCIENT_COHORTS;
  const rawModern = includeModern
    ? options.extraModern && options.extraModern.length > 0
      ? [...baseModern, ...options.extraModern]
      : baseModern
    : [];
  const rawAncient = includeAncient
    ? options.extraAncient && options.extraAncient.length > 0
      ? [...baseAncient, ...options.extraAncient]
      : baseAncient
    : [];
  const modernList =
    options.worldScope && options.worldScope !== 'global'
      ? filterModernByScope(rawModern, options.worldScope)
      : rawModern;
  const ancientList =
    options.worldScope && options.worldScope !== 'global'
      ? filterAncientByScope(rawAncient, options.worldScope)
      : rawAncient;
  const userList = options.userSamples ?? [];

  let model: PcaModel10;
  if (options.model) {
    if ('components10' in options.model && Array.isArray(options.model.components10)) {
      model = options.model;
    } else {
      const legacy = options.model;
      const shares = legacy.variancePct.map(p => p / 100);
      let acc = 0;
      const cum = shares.map(s => {
        acc = Math.min(1, acc + s);
        return acc;
      });
      model = {
        ...legacy,
        components10: legacy.components,
        varianceExplained10: shares,
        variancePct10: [...legacy.variancePct],
        cumulativeVariance10: cum,
        eigenvalues10: shares,
      };
    }
  } else {
    const fitVecs: G25Vector[] = [];
    for (let i = 0; i < modernList.length; i++) fitVecs.push(modernList[i].coords);
    for (let i = 0; i < ancientList.length; i++) fitVecs.push(ancientList[i].coords);
    if (fitVecs.length === 0) {
      for (let i = 0; i < userList.length; i++) fitVecs.push(userList[i].coords);
    }
    model = fitPcaModel(fitVecs);
  }

  const points: PcaPoint10[] = [];
  for (let i = 0; i < modernList.length; i++) {
    const m = modernList[i];
    const coords10 = projectG25ToPca10(m.coords, model);
    points.push({
      id: m.id,
      label: m.display,
      subtitle: `${m.country} (Modern)`,
      group: granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup,
      kind: 'modern',
      citationId: m.citationId,
      projected: [coords10[0] ?? 0, coords10[1] ?? 0, coords10[2] ?? 0, coords10[3] ?? 0],
      coords10,
      coords: m.coords,
      totalCenteredNormSq: centeredNormSq25(m.coords, model.mean),
    });
  }
  for (let i = 0; i < ancientList.length; i++) {
    const a = ancientList[i];
    const coords10 = projectG25ToPca10(a.coords, model);
    points.push({
      id: a.id,
      label: a.display,
      subtitle: `${a.region} (${a.dateRange}, n=${a.n})`,
      group: granularity === 'subgroup' ? a.subgroup : a.parentGroup,
      kind: 'ancient',
      citationId: a.citationId,
      yHaplogroups: a.yHaplogroups,
      projected: [coords10[0] ?? 0, coords10[1] ?? 0, coords10[2] ?? 0, coords10[3] ?? 0],
      coords10,
      coords: a.coords,
      totalCenteredNormSq: centeredNormSq25(a.coords, model.mean),
    });
  }
  for (let i = 0; i < userList.length; i++) {
    const u = userList[i];
    const coords10 = projectG25ToPca10(u.coords, model);
    points.push({
      id: `user_${i}_${u.label}`,
      label: u.label,
      subtitle: u.group || 'User Sample',
      group: u.group || 'User Sample',
      kind: 'user',
      projected: [coords10[0] ?? 0, coords10[1] ?? 0, coords10[2] ?? 0, coords10[3] ?? 0],
      coords10,
      coords: u.coords,
      totalCenteredNormSq: centeredNormSq25(u.coords, model.mean),
    });
  }

  return { model, points };
}
