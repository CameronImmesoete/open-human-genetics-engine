/**
 * Strictly lazy Multi-Component Affinity Surface Evaluator (`./multi-component-affinity`, `m84-2`).
 *
 * Solves the single-centroid midpoint artifact for admixed individuals (2-way, 3-way, 4-way+
 * intercontinental and regional profiles) by decomposing either a global coordinate vector or
 * local genomic windows/panel segments into sparse non-negative ancestral components and
 * evaluating multi-peak reference and geographic affinity surfaces.
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * zero G25 dataset imports (dimension-agnostic for 25D or open-basis 16D vectors),
 * strictly lazy (`0 B` eager root First-Load JS), deep-frozen outputs, `-0`-normalized,
 * non-clinical educational model only.
 */

import type { CitationRecord } from './types.js';

export type AffinityBlendMode = 'weighted_max' | 'weighted_sum' | 'probabilistic_union';

export interface AffinityReferencePopulation {
  readonly id: string;
  readonly label: string;
  readonly macroGroup: string;
  readonly worldScope: string;
  readonly lat: number;
  readonly lon: number;
  readonly coords: readonly number[];
}

export interface LocalAncestryWindowInput {
  readonly windowId?: string;
  readonly chrom: string;
  readonly startBp: number;
  readonly endBp: number;
  readonly coords: readonly number[];
  readonly snpCount?: number;
}

export interface DecomposeComponentsOptions {
  readonly maxComponents?: number;
  readonly minComponentShare?: number;
  readonly regularization?: number;
  readonly maxIterations?: number;
}

export interface DecomposedAncestryComponent {
  readonly id: string;
  readonly label: string;
  readonly macroGroup: string;
  readonly worldScope: string;
  readonly lat: number;
  readonly lon: number;
  readonly weight: number;
  readonly coords: readonly number[];
  readonly distanceToTarget: number;
  readonly windowCount?: number;
}

export interface AncestryDecompositionResult {
  readonly dimensions: number;
  readonly components: readonly DecomposedAncestryComponent[];
  readonly residualDistance: number;
  readonly singleCentroidDistance: number;
  readonly singleCentroidTopId: string;
  readonly distanceReductionRatio: number;
  readonly effectiveComponentCount: number;
  readonly distinctWorldScopeCount: number;
  readonly isIntercontinentalAdmixed: boolean;
  readonly midpointArtifactDetected: boolean;
}

export interface AffinitySurfaceOptions {
  readonly sigma?: number;
  readonly blendMode?: AffinityBlendMode;
  readonly weightExponent?: number;
  readonly topMatchesPerComponent?: number;
}

export interface ReferenceAffinityScore {
  readonly id: string;
  readonly label: string;
  readonly macroGroup: string;
  readonly worldScope: string;
  readonly lat: number;
  readonly lon: number;
  readonly combinedAffinity: number;
  readonly weightedMaxAffinity: number;
  readonly weightedSumAffinity: number;
  readonly probabilisticUnionAffinity: number;
  readonly dominantComponentId: string;
  readonly dominantComponentWeight: number;
  readonly nearestComponentDistance: number;
  readonly componentAffinities: readonly number[];
}

export interface ComponentHomelandPeak {
  readonly componentId: string;
  readonly componentLabel: string;
  readonly componentWeight: number;
  readonly worldScope: string;
  readonly peakReferenceId: string;
  readonly peakReferenceLabel: string;
  readonly peakLat: number;
  readonly peakLon: number;
  readonly peakAffinity: number;
  readonly topMatches: readonly { readonly id: string; readonly label: string; readonly distance: number; readonly affinity: number }[];
}

export interface MultiComponentAffinitySurfaceResult {
  readonly blendMode: AffinityBlendMode;
  readonly sigma: number;
  readonly components: readonly DecomposedAncestryComponent[];
  readonly referenceScores: readonly ReferenceAffinityScore[];
  readonly componentPeaks: readonly ComponentHomelandPeak[];
  readonly naiveSingleCentroidTopId: string | null;
  readonly naiveSingleCentroidTopLabel: string | null;
  readonly naiveSingleCentroidDistance: number | null;
  readonly midpointArtifactMitigated: boolean;
}

export interface GeoGridBounds {
  readonly minLat: number;
  readonly maxLat: number;
  readonly minLon: number;
  readonly maxLon: number;
}

export interface GeoGridOptions {
  readonly rows?: number;
  readonly cols?: number;
  readonly spatialRadiusDeg?: number;
  readonly blendMode?: AffinityBlendMode;
}

export interface MultiComponentGeoGridResult {
  readonly rows: number;
  readonly cols: number;
  readonly bounds: GeoGridBounds;
  readonly values: readonly number[];
  readonly dominantComponentIndex: readonly number[];
  readonly maxValue: number;
  readonly activeCellCount: number;
}

export interface WindowedAffinityResult {
  readonly totalWindows: number;
  readonly totalSpanBp: number;
  readonly windowAssignments: readonly {
    readonly windowId: string;
    readonly chrom: string;
    readonly startBp: number;
    readonly endBp: number;
    readonly assignedReferenceId: string;
    readonly assignedMacroGroup: string;
    readonly assignedWorldScope: string;
    readonly distance: number;
    readonly weight: number;
  }[];
  readonly decomposition: AncestryDecompositionResult;
  readonly surface: MultiComponentAffinitySurfaceResult;
}

const MAX_REFS = 20_000;
const MAX_WINDOWS = 10_000;
const MAX_DIMS = 64;
const DEFAULT_SIGMA = 0.045;

function z(v: number): number {
  return v === 0 ? 0 : v;
}

function isFin(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function deepFreeze<T>(val: T): Readonly<T> {
  if (val === null || typeof val !== 'object') return val;
  if (!Object.isFrozen(val)) Object.freeze(val);
  for (const k of Reflect.ownKeys(val as object)) {
    const ch = (val as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return val;
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const MULTI_COMPONENT_AFFINITY_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.alexander2009admixture = cit(
    'alexander2009admixture',
    'Alexander, D. H., Novembre, J., & Lange, K.',
    2009,
    'Fast model-based estimation of ancestry in unrelated individuals',
    'Genome Research 19(9):1655-1664',
    '10.1101/gr.094052.109',
  );
  rec.maples2013rfmix = cit(
    'maples2013rfmix',
    'Maples, B. K., Gravel, S., Kenny, E. E., & Bustamante, C. D.',
    2013,
    'RFMix: A Discriminative Modeling Approach for Rapid and Robust Local-Ancestry Inference',
    'American Journal of Human Genetics 93(2):278-288',
    '10.1016/j.ajhg.2013.06.020',
  );
  rec.lawson2012chromopainter = cit(
    'lawson2012chromopainter',
    'Lawson, D. J., Hellenthal, G., Myers, S., & Falush, D.',
    2012,
    'Inference of Population Structure using Dense Haplotype Data',
    'PLOS Genetics 8(1):e1002453',
    '10.1371/journal.pgen.1002453',
  );
  rec.patterson2012admixtools = cit(
    'patterson2012admixtools',
    'Patterson, N., Moorjani, P., Luo, Y., Mallick, S., et al.',
    2012,
    'Ancient Admixture in Human History',
    'Genetics 192(3):1065-1093',
    '10.1534/genetics.112.145037',
  );
  return Object.freeze(rec);
})();

export const MULTI_COMPONENT_AFFINITY_GUARD = Object.freeze({
  nonClinicalEducationalOnly: true as const,
  clinicalClaimsPermitted: false as const,
  dimensionAgnostic: true as const,
  g25FreePureMath: true as const,
  dataAsOf: '2026-12-21',
});

const MAX_COORD_ABS = 1e6;

function validateCoords(coords: unknown, expectedDims: number | null, label: string): readonly number[] {
  if (!Array.isArray(coords) || coords.length < 2 || coords.length > MAX_DIMS) {
    throw new RangeError(`${label} must be an array of length 2..${MAX_DIMS}`);
  }
  if (expectedDims !== null && coords.length !== expectedDims) {
    throw new RangeError(`${label} dimension mismatch (${coords.length} !== ${expectedDims})`);
  }
  const out = new Array<number>(coords.length);
  for (let i = 0; i < coords.length; i++) {
    const v = coords[i];
    if (!isFin(v) || Math.abs(v) > MAX_COORD_ABS) {
      throw new RangeError(`Out-of-range or non-finite coordinate at ${label}[${i}]`);
    }
    out[i] = z(v);
  }
  return out;
}

function validateReferences(
  references: readonly AffinityReferencePopulation[],
  expectedDims: number | null,
): { readonly refs: readonly AffinityReferencePopulation[]; readonly dims: number } {
  if (!Array.isArray(references) || references.length === 0 || references.length > MAX_REFS) {
    throw new RangeError(`references must contain 1..${MAX_REFS} entries`);
  }
  let dims = expectedDims;
  const seen = new Set<string>();
  const out: AffinityReferencePopulation[] = [];
  for (let i = 0; i < references.length; i++) {
    const r = references[i];
    if (r === null || typeof r !== 'object' || Array.isArray(r)) {
      throw new RangeError(`references[${i}] must be an object`);
    }
    if (typeof r.id !== 'string' || r.id.trim().length === 0 || seen.has(r.id)) {
      throw new RangeError(`references[${i}].id invalid or duplicate`);
    }
    seen.add(r.id);
    if (typeof r.label !== 'string' || r.label.trim().length === 0) {
      throw new RangeError(`references[${i}].label invalid`);
    }
    if (typeof r.macroGroup !== 'string' || r.macroGroup.trim().length === 0) {
      throw new RangeError(`references[${i}].macroGroup invalid`);
    }
    if (typeof r.worldScope !== 'string' || r.worldScope.trim().length === 0) {
      throw new RangeError(`references[${i}].worldScope invalid`);
    }
    if (!isFin(r.lat) || r.lat < -90 || r.lat > 90 || !isFin(r.lon) || r.lon < -180 || r.lon > 180) {
      throw new RangeError(`references[${i}] coordinates out of range`);
    }
    const cleanCoords = validateCoords(r.coords, dims, `references[${i}].coords`);
    if (dims === null) dims = cleanCoords.length;
    out.push({
      id: r.id,
      label: r.label,
      macroGroup: r.macroGroup,
      worldScope: r.worldScope,
      lat: z(r.lat),
      lon: z(r.lon),
      coords: cleanCoords,
    });
  }
  return { refs: out, dims: dims as number };
}

function sqDist(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < a.length; k++) {
    const d = a[k] - b[k];
    s += d * d;
  }
  return s;
}

function euclid(a: readonly number[], b: readonly number[]): number {
  return Math.sqrt(sqDist(a, b));
}

function projectSimplex(v: Float64Array): Float64Array {
  const n = v.length;
  const u = Float64Array.from(v).sort((a, b) => b - a);
  let cssv = 0;
  let rho = 0;
  for (let i = 0; i < n; i++) {
    cssv += u[i];
    if (u[i] - (cssv - 1) / (i + 1) > 0) rho = i;
  }
  let sumRho = 0;
  for (let i = 0; i <= rho; i++) sumRho += u[i];
  const theta = (sumRho - 1) / (rho + 1);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const val = v[i] - theta;
    out[i] = val > 0 ? val : 0;
  }
  return out;
}

function fitSimplexSubset(
  target: readonly number[],
  subset: readonly AffinityReferencePopulation[],
  regularization: number,
  maxIterations: number,
): { readonly weights: Float64Array; readonly residual: number } {
  const m = subset.length;
  const dims = target.length;
  if (m === 1) {
    return { weights: Float64Array.from([1]), residual: euclid(target, subset[0].coords) };
  }

  // Precompute Gram matrix G_ij = r_i . r_j + reg * delta_ij and b_i = r_i . target
  const gram = new Float64Array(m * m);
  const b = new Float64Array(m);
  let maxRowSum = 0;
  for (let i = 0; i < m; i++) {
    const ci = subset[i].coords;
    let bi = 0;
    for (let k = 0; k < dims; k++) bi += ci[k] * target[k];
    b[i] = bi;
    let rowAbs = 0;
    for (let j = 0; j < m; j++) {
      const cj = subset[j].coords;
      let gij = 0;
      for (let k = 0; k < dims; k++) gij += ci[k] * cj[k];
      if (i === j) gij += regularization;
      gram[i * m + j] = gij;
      rowAbs += Math.abs(gij);
    }
    if (rowAbs > maxRowSum) maxRowSum = rowAbs;
  }

  // FISTA / Nesterov accelerated projected gradient on the simplex
  const step = maxRowSum > 1e-12 ? 1 / maxRowSum : 1;
  let w = new Float64Array(m).fill(1 / m);
  let y = Float64Array.from(w);
  const grad = new Float64Array(m);
  const cand = new Float64Array(m);
  let t = 1;

  for (let iter = 0; iter < maxIterations; iter++) {
    for (let i = 0; i < m; i++) {
      let g = -b[i];
      const off = i * m;
      for (let j = 0; j < m; j++) g += gram[off + j] * y[j];
      grad[i] = g;
      cand[i] = y[i] - step * g;
    }
    const wNext = projectSimplex(cand);
    let maxDiff = 0;
    for (let i = 0; i < m; i++) {
      const d = Math.abs(wNext[i] - w[i]);
      if (d > maxDiff) maxDiff = d;
    }
    const tNext = 0.5 * (1 + Math.sqrt(1 + 4 * t * t));
    const mom = (t - 1) / tNext;
    for (let i = 0; i < m; i++) {
      y[i] = wNext[i] + mom * (wNext[i] - w[i]);
    }
    w = wNext;
    t = tNext;
    if (maxDiff < 1e-10) break;
  }

  const recon = new Float64Array(dims);
  for (let i = 0; i < m; i++) {
    const wi = w[i];
    if (wi <= 0) continue;
    const ci = subset[i].coords;
    for (let k = 0; k < dims; k++) recon[k] += wi * ci[k];
  }
  let rSq = 0;
  for (let k = 0; k < dims; k++) {
    const d = recon[k] - target[k];
    rSq += d * d;
  }
  return { weights: w, residual: Math.sqrt(rSq) };
}

/**
 * Decompose a target coordinate vector into sparse non-negative ancestral components via
 * Orthogonal Matching Pursuit / forward-selection + simplex FISTA refitting and pruning.
 */
export function decomposeAncestryComponents(
  targetCoords: readonly number[],
  references: readonly AffinityReferencePopulation[],
  options: DecomposeComponentsOptions = {},
): Readonly<AncestryDecompositionResult> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('options must be an object');
  }
  const cleanTarget = validateCoords(targetCoords, null, 'targetCoords');
  const { refs, dims } = validateReferences(references, cleanTarget.length);

  const maxComponents = options.maxComponents === undefined ? 4 : options.maxComponents;
  const minComponentShare = options.minComponentShare === undefined ? 0.05 : options.minComponentShare;
  const regularization = options.regularization === undefined ? 1e-7 : options.regularization;
  const maxIterations = options.maxIterations === undefined ? 400 : options.maxIterations;

  if (!Number.isInteger(maxComponents) || maxComponents < 1 || maxComponents > 8) {
    throw new RangeError('maxComponents must be integer in [1, 8]');
  }
  if (!isFin(minComponentShare) || minComponentShare < 0 || minComponentShare > 0.45) {
    throw new RangeError('minComponentShare must be finite in [0, 0.45]');
  }
  if (!isFin(regularization) || regularization < 0 || regularization > 1) {
    throw new RangeError('regularization must be finite in [0, 1]');
  }
  if (!Number.isInteger(maxIterations) || maxIterations < 20 || maxIterations > 5000) {
    throw new RangeError('maxIterations must be integer in [20, 5000]');
  }

  // Baseline single nearest reference
  let bestSingleIdx = 0;
  let bestSingleDist = Infinity;
  for (let i = 0; i < refs.length; i++) {
    const d = euclid(cleanTarget, refs[i].coords);
    if (d < bestSingleDist) {
      bestSingleDist = d;
      bestSingleIdx = i;
    }
  }

  // Greedy forward component selection with exact simplex refit at each step (K <= 8, O(K * N))
  const chosenIdxs: number[] = [];
  let currentWeights = Float64Array.from([1]);
  let currentResidual = bestSingleDist;

  // Step 1: check best single vs best pair first so 2-way/4-way intercontinental admixed profiles
  // never get trapped by a false midpoint reference!
  if (maxComponents >= 2 && refs.length >= 2 && bestSingleDist > 1e-5) {
    const candPool: number[] = [];
    if (refs.length <= 300) {
      for (let i = 0; i < refs.length; i++) candPool.push(i);
    } else {
      const byScope = new Map<string, { idx: number; dist: number }[]>();
      for (let i = 0; i < refs.length; i++) {
        const d = euclid(cleanTarget, refs[i].coords);
        const arr = byScope.get(refs[i].worldScope) ?? [];
        arr.push({ idx: i, dist: d });
        byScope.set(refs[i].worldScope, arr);
      }
      const picked = new Set<number>([bestSingleIdx]);
      for (const arr of byScope.values()) {
        arr.sort((a, b) => a.dist - b.dist);
        for (let j = 0; j < Math.min(24, arr.length); j++) picked.add(arr[j].idx);
      }
      candPool.push(...picked);
    }

    let bestPair: readonly [number, number] | null = null;
    let bestPairRes = bestSingleDist;
    let bestPairW = Float64Array.from([1]);
    for (let a = 0; a < candPool.length; a++) {
      const ia = candPool[a];
      const ca = refs[ia].coords;
      for (let b = a + 1; b < candPool.length; b++) {
        const ib = candPool[b];
        const cb = refs[ib].coords;
        // Exact closed-form 2-point simplex projection: t = ((target - cb) . (ca - cb)) / ||ca - cb||^2
        let num = 0;
        let den = 0;
        for (let k = 0; k < dims; k++) {
          const diff = ca[k] - cb[k];
          num += (cleanTarget[k] - cb[k]) * diff;
          den += diff * diff;
        }
        const wa = den > 1e-18 ? Math.min(1, Math.max(0, num / den)) : 0.5;
        const wb = 1 - wa;
        let rSq = 0;
        for (let k = 0; k < dims; k++) {
          const e = wa * ca[k] + wb * cb[k] - cleanTarget[k];
          rSq += e * e;
        }
        const res = Math.sqrt(rSq);
        if (res < bestPairRes - 1e-6 && wa >= minComponentShare && wb >= minComponentShare) {
          bestPairRes = res;
          bestPair = [ia, ib];
          bestPairW = Float64Array.from([wa, wb]);
        }
      }
    }

    if (bestPair !== null && bestPairRes < bestSingleDist * 0.85) {
      chosenIdxs.push(bestPair[0], bestPair[1]);
      currentWeights = bestPairW;
      currentResidual = bestPairRes;
    } else {
      chosenIdxs.push(bestSingleIdx);
    }
  } else {
    chosenIdxs.push(bestSingleIdx);
  }

  // Forward addition up to maxComponents while residual meaningfully improves
  const chosenSet = new Set<number>(chosenIdxs);
  while (chosenIdxs.length < maxComponents && chosenIdxs.length < refs.length && currentResidual > 1e-5) {
    // Compute current residual vector r = target - sum w_j c_j
    const resVec = new Float64Array(dims);
    for (let k = 0; k < dims; k++) resVec[k] = cleanTarget[k];
    for (let i = 0; i < chosenIdxs.length; i++) {
      const wi = currentWeights[i];
      const ci = refs[chosenIdxs[i]].coords;
      for (let k = 0; k < dims; k++) resVec[k] -= wi * ci[k];
    }

    // Score unchosen references by positive inner product with residual vector (Frank-Wolfe gradient)
    const scored: { idx: number; score: number }[] = [];
    for (let i = 0; i < refs.length; i++) {
      if (chosenSet.has(i)) continue;
      let dot = 0;
      const ci = refs[i].coords;
      for (let k = 0; k < dims; k++) dot += resVec[k] * ci[k];
      scored.push({ idx: i, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    const tryTop = scored.slice(0, Math.min(16, scored.length));

    let bestAddIdx = -1;
    let bestAddFit: { readonly weights: Float64Array; readonly residual: number } | null = null;
    for (const cand of tryTop) {
      const trialSubset = [...chosenIdxs.map(ix => refs[ix]), refs[cand.idx]];
      const fit = fitSimplexSubset(cleanTarget, trialSubset, regularization, maxIterations);
      if (
        fit.residual < currentResidual * 0.92 &&
        fit.weights[fit.weights.length - 1] >= minComponentShare &&
        (!bestAddFit || fit.residual < bestAddFit.residual)
      ) {
        bestAddIdx = cand.idx;
        bestAddFit = fit;
      }
    }
    if (bestAddIdx < 0 || !bestAddFit) break;
    chosenIdxs.push(bestAddIdx);
    chosenSet.add(bestAddIdx);
    currentWeights = bestAddFit.weights;
    currentResidual = bestAddFit.residual;
  }

  // Coordinate-swap polish (1-for-1 replacement when residual > 1e-5) so multi-way mixtures
  // (e.g. 4-way intercontinental) replace any initial midpoint pair with exact true homelands
  for (let round = 0; round < 2 && chosenIdxs.length >= 2 && currentResidual > 1e-5; round++) {
    let improved = false;
    for (let slot = 0; slot < chosenIdxs.length; slot++) {
      const others = chosenIdxs.filter((_, p) => p !== slot);
      const otherSet = new Set<number>(others);
      // Residual of target minus weighted other components
      const resVec = new Float64Array(dims);
      let otherW = 0;
      for (let k = 0; k < dims; k++) resVec[k] = cleanTarget[k];
      for (let p = 0; p < chosenIdxs.length; p++) {
        if (p === slot) continue;
        const wp = currentWeights[p];
        otherW += wp;
        const cp = refs[chosenIdxs[p]].coords;
        for (let k = 0; k < dims; k++) resVec[k] -= wp * cp[k];
      }
      const remW = Math.max(1e-6, 1 - otherW);
      const idealSlot = Array.from(resVec, v => v / remW);
      const ranked: { idx: number; d: number }[] = [];
      for (let i = 0; i < refs.length; i++) {
        if (otherSet.has(i)) continue;
        ranked.push({ idx: i, d: sqDist(idealSlot, refs[i].coords) });
      }
      ranked.sort((a, b) => a.d - b.d);
      for (const cand of ranked.slice(0, Math.min(8, ranked.length))) {
        if (cand.idx === chosenIdxs[slot]) continue;
        const trialIdxs = chosenIdxs.slice();
        trialIdxs[slot] = cand.idx;
        const fit = fitSimplexSubset(cleanTarget, trialIdxs.map(ix => refs[ix]), regularization, maxIterations);
        if (fit.residual < currentResidual - 1e-6) {
          chosenSet.delete(chosenIdxs[slot]);
          chosenIdxs[slot] = cand.idx;
          chosenSet.add(cand.idx);
          currentWeights = fit.weights;
          currentResidual = fit.residual;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  // Backward prune components below minComponentShare and re-normalize
  let activeIdxs = chosenIdxs.slice();
  let activeFit = fitSimplexSubset(
    cleanTarget,
    activeIdxs.map(ix => refs[ix]),
    regularization,
    maxIterations,
  );
  while (activeIdxs.length > 1) {
    let minPos = -1;
    let minW = Infinity;
    for (let i = 0; i < activeFit.weights.length; i++) {
      if (activeFit.weights[i] < minW) {
        minW = activeFit.weights[i];
        minPos = i;
      }
    }
    if (minW >= minComponentShare) break;
    activeIdxs.splice(minPos, 1);
    activeFit = fitSimplexSubset(
      cleanTarget,
      activeIdxs.map(ix => refs[ix]),
      regularization,
      maxIterations,
    );
  }

  // Normalize weights to sum cleanly to 1.0 and sort descending
  let wSum = 0;
  for (let i = 0; i < activeFit.weights.length; i++) wSum += activeFit.weights[i];
  const components: DecomposedAncestryComponent[] = activeIdxs
    .map((ix, pos) => {
      const r = refs[ix];
      const w = wSum > 0 ? activeFit.weights[pos] / wSum : 1 / activeIdxs.length;
      return {
        id: r.id,
        label: r.label,
        macroGroup: r.macroGroup,
        worldScope: r.worldScope,
        lat: z(r.lat),
        lon: z(r.lon),
        weight: z(w),
        coords: r.coords,
        distanceToTarget: z(euclid(cleanTarget, r.coords)),
      };
    })
    .sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  let simpson = 0;
  const scopes = new Set<string>();
  for (const c of components) {
    simpson += c.weight * c.weight;
    scopes.add(c.worldScope);
  }
  const effectiveComponentCount = simpson > 0 ? z(1 / simpson) : 1;
  const distanceReductionRatio =
    bestSingleDist > 1e-12 ? z(Math.max(0, (bestSingleDist - activeFit.residual) / bestSingleDist)) : 0;
  const isIntercontinentalAdmixed = scopes.size >= 2 && components.length >= 2;
  const midpointArtifactDetected =
    components.length >= 2 &&
    bestSingleDist > 0.03 &&
    distanceReductionRatio >= 0.45 &&
    !components.some(c => c.id === refs[bestSingleIdx].id);

  return deepFreeze({
    dimensions: dims,
    components,
    residualDistance: z(activeFit.residual),
    singleCentroidDistance: z(bestSingleDist),
    singleCentroidTopId: refs[bestSingleIdx].id,
    distanceReductionRatio,
    effectiveComponentCount,
    distinctWorldScopeCount: scopes.size,
    isIntercontinentalAdmixed,
    midpointArtifactDetected,
  });
}

/**
 * Evaluate a multi-component affinity surface over all reference populations given decomposed
 * ancestral components, recovering distinct homeland peaks without single-centroid midpoint collapse.
 */
export function evaluateMultiComponentAffinitySurface(
  components: readonly DecomposedAncestryComponent[],
  references: readonly AffinityReferencePopulation[],
  options: AffinitySurfaceOptions = {},
): Readonly<MultiComponentAffinitySurfaceResult> {
  if (!Array.isArray(components) || components.length === 0 || components.length > 8) {
    throw new RangeError('components must contain 1..8 entries');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('options must be an object');
  }
  const sigma = options.sigma === undefined ? DEFAULT_SIGMA : options.sigma;
  const blendMode: AffinityBlendMode = options.blendMode ?? 'weighted_max';
  const weightExponent = options.weightExponent === undefined ? 0.25 : options.weightExponent;
  const topMatchesPerComponent = options.topMatchesPerComponent === undefined ? 5 : options.topMatchesPerComponent;

  if (!isFin(sigma) || sigma < 0.005 || sigma > 0.5) {
    throw new RangeError('sigma must be finite in [0.005, 0.5]');
  }
  if (blendMode !== 'weighted_max' && blendMode !== 'weighted_sum' && blendMode !== 'probabilistic_union') {
    throw new RangeError(`Invalid blendMode "${String(blendMode)}"`);
  }
  if (!isFin(weightExponent) || weightExponent < 0 || weightExponent > 2) {
    throw new RangeError('weightExponent must be finite in [0, 2]');
  }
  if (!Number.isInteger(topMatchesPerComponent) || topMatchesPerComponent < 1 || topMatchesPerComponent > 20) {
    throw new RangeError('topMatchesPerComponent must be integer in [1, 20]');
  }

  let dims: number | null = null;
  let wSum = 0;
  const seenCompIds = new Set<string>();
  const cleanComps: DecomposedAncestryComponent[] = [];
  for (let i = 0; i < components.length; i++) {
    const c = components[i];
    if (c === null || typeof c !== 'object' || Array.isArray(c)) {
      throw new RangeError(`components[${i}] must be an object`);
    }
    if (typeof c.id !== 'string' || c.id.trim().length === 0 || seenCompIds.has(c.id)) {
      throw new RangeError(`components[${i}].id invalid or duplicate`);
    }
    seenCompIds.add(c.id);
    if (typeof c.label !== 'string' || c.label.trim().length === 0) {
      throw new RangeError(`components[${i}].label invalid`);
    }
    if (typeof c.macroGroup !== 'string' || c.macroGroup.trim().length === 0) {
      throw new RangeError(`components[${i}].macroGroup invalid`);
    }
    if (typeof c.worldScope !== 'string' || c.worldScope.trim().length === 0) {
      throw new RangeError(`components[${i}].worldScope invalid`);
    }
    if (!isFin(c.lat) || c.lat < -90 || c.lat > 90 || !isFin(c.lon) || c.lon < -180 || c.lon > 180) {
      throw new RangeError(`components[${i}] lat/lon out of range`);
    }
    if (!isFin(c.distanceToTarget) || c.distanceToTarget < 0) {
      throw new RangeError(`components[${i}].distanceToTarget invalid`);
    }
    if (c.windowCount !== undefined && (!Number.isInteger(c.windowCount) || c.windowCount < 1)) {
      throw new RangeError(`components[${i}].windowCount invalid`);
    }
    if (!isFin(c.weight) || c.weight <= 0 || c.weight > 1.0001) {
      throw new RangeError(`components[${i}].weight invalid`);
    }
    const coords = validateCoords(c.coords, dims, `components[${i}].coords`);
    if (dims === null) dims = coords.length;
    wSum += c.weight;
    cleanComps.push({
      id: c.id,
      label: c.label,
      macroGroup: c.macroGroup,
      worldScope: c.worldScope,
      lat: z(c.lat),
      lon: z(c.lon),
      weight: z(c.weight),
      coords,
      distanceToTarget: z(c.distanceToTarget),
      ...(c.windowCount !== undefined ? { windowCount: c.windowCount } : {}),
    });
  }
  const normComps: DecomposedAncestryComponent[] = cleanComps.map(c => ({
    ...c,
    weight: z(c.weight / wSum),
  }));

  const { refs } = validateReferences(references, dims);
  const inv2Sig2 = 1 / (2 * sigma * sigma);

  // Compute naive blended mean vector for midpoint-artifact diagnostics
  const meanVec = new Array<number>(dims as number).fill(0);
  for (const c of normComps) {
    for (let k = 0; k < (dims as number); k++) meanVec[k] += c.weight * c.coords[k];
  }
  let naiveBestRef: AffinityReferencePopulation | null = null;
  let naiveBestDist = Infinity;
  for (const r of refs) {
    const d = euclid(meanVec, r.coords);
    if (d < naiveBestDist) {
      naiveBestDist = d;
      naiveBestRef = r;
    }
  }

  // Score every reference across all components
  const rawMaxValues = new Float64Array(refs.length);
  const rawScores: {
    ref: AffinityReferencePopulation;
    wMax: number;
    wSumAff: number;
    unionAff: number;
    domId: string;
    domW: number;
    minDist: number;
    compAffs: number[];
  }[] = [];

  let globalMaxWMax = 0;
  for (let ri = 0; ri < refs.length; ri++) {
    const r = refs[ri];
    let wMax = 0;
    let bestLogW = -Infinity;
    let wSumAff = 0;
    let logSurv = 0;
    let domId = normComps[0].id;
    let domW = normComps[0].weight;
    let minDist = Infinity;
    const compAffs: number[] = new Array(normComps.length);

    for (let ci = 0; ci < normComps.length; ci++) {
      const comp = normComps[ci];
      const d2 = sqDist(comp.coords, r.coords);
      const d = Math.sqrt(d2);
      const aff = Math.exp(-d2 * inv2Sig2);
      compAffs[ci] = z(aff);
      const weighted = Math.pow(comp.weight, weightExponent) * aff;
      if (weighted > wMax) {
        wMax = weighted;
      }
      const logW = weightExponent * Math.log(comp.weight) - d2 * inv2Sig2;
      if (logW > bestLogW) {
        bestLogW = logW;
        domId = comp.id;
        domW = comp.weight;
      }
      if (d < minDist) minDist = d;
      wSumAff += comp.weight * aff;
      const pTerm = Math.min(1 - 1e-15, Math.max(0, comp.weight * aff));
      logSurv += Math.log1p(-pTerm);
    }
    const unionAff = z(-Math.expm1(logSurv));
    if (wMax > globalMaxWMax) globalMaxWMax = wMax;
    rawMaxValues[ri] = wMax;
    rawScores.push({ ref: r, wMax, wSumAff: z(wSumAff), unionAff, domId, domW, minDist: z(minDist), compAffs });
  }

  const referenceScores: ReferenceAffinityScore[] = rawScores
    .map(item => {
      const normWMax = globalMaxWMax > 1e-15 ? z(item.wMax / globalMaxWMax) : 0;
      const combined =
        blendMode === 'weighted_max'
          ? normWMax
          : blendMode === 'weighted_sum'
            ? item.wSumAff
            : item.unionAff;
      return {
        id: item.ref.id,
        label: item.ref.label,
        macroGroup: item.ref.macroGroup,
        worldScope: item.ref.worldScope,
        lat: item.ref.lat,
        lon: item.ref.lon,
        combinedAffinity: z(combined),
        weightedMaxAffinity: normWMax,
        weightedSumAffinity: item.wSumAff,
        probabilisticUnionAffinity: item.unionAff,
        dominantComponentId: item.domId,
        dominantComponentWeight: item.domW,
        nearestComponentDistance: item.minDist,
        componentAffinities: item.compAffs,
      };
    })
    .sort((a, b) => b.combinedAffinity - a.combinedAffinity || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // Per-component homeland peaks
  const componentPeaks: ComponentHomelandPeak[] = normComps.map((comp, ci) => {
    const ranked = refs
      .map((r, ri) => ({
        id: r.id,
        label: r.label,
        lat: r.lat,
        lon: r.lon,
        distance: z(euclid(comp.coords, r.coords)),
        affinity: rawScores[ri].compAffs[ci],
      }))
      .sort((a, b) => b.affinity - a.affinity || a.distance - b.distance || (a.id < b.id ? -1 : 1));
    const top = ranked[0];
    return {
      componentId: comp.id,
      componentLabel: comp.label,
      componentWeight: comp.weight,
      worldScope: comp.worldScope,
      peakReferenceId: top.id,
      peakReferenceLabel: top.label,
      peakLat: top.lat,
      peakLon: top.lon,
      peakAffinity: top.affinity,
      topMatches: ranked.slice(0, topMatchesPerComponent).map(x => ({
        id: x.id,
        label: x.label,
        distance: x.distance,
        affinity: x.affinity,
      })),
    };
  });

  const midpointArtifactMitigated =
    normComps.length >= 2 &&
    naiveBestRef !== null &&
    naiveBestDist > 0.03 &&
    componentPeaks.every(pk => pk.peakAffinity >= 0.85) &&
    !normComps.some(c => c.id === naiveBestRef.id);

  return deepFreeze({
    blendMode,
    sigma: z(sigma),
    components: normComps,
    referenceScores,
    componentPeaks,
    naiveSingleCentroidTopId: naiveBestRef?.id ?? null,
    naiveSingleCentroidTopLabel: naiveBestRef?.label ?? null,
    naiveSingleCentroidDistance: naiveBestRef ? z(naiveBestDist) : null,
    midpointArtifactMitigated,
  });
}

/**
 * Project a MultiComponentAffinitySurfaceResult onto a regular geographic (rows x cols) grid
 * so cartographic map layers can shade multiple continental homelands simultaneously.
 */
export function evaluateMultiComponentGeoGrid(
  surface: MultiComponentAffinitySurfaceResult,
  bounds: GeoGridBounds = { minLat: -60, maxLat: 75, minLon: -180, maxLon: 180 },
  options: GeoGridOptions = {},
): Readonly<MultiComponentGeoGridResult> {
  if (
    !surface ||
    typeof surface !== 'object' ||
    Array.isArray(surface) ||
    !Array.isArray(surface.components) ||
    surface.components.length === 0 ||
    !Array.isArray(surface.referenceScores) ||
    surface.referenceScores.length === 0
  ) {
    throw new RangeError('surface must be a valid MultiComponentAffinitySurfaceResult');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('options must be an object');
  }
  if (
    !bounds ||
    typeof bounds !== 'object' ||
    Array.isArray(bounds) ||
    !isFin(bounds.minLat) ||
    !isFin(bounds.maxLat) ||
    !isFin(bounds.minLon) ||
    !isFin(bounds.maxLon) ||
    bounds.minLat >= bounds.maxLat ||
    bounds.minLon >= bounds.maxLon ||
    bounds.minLat < -90 ||
    bounds.maxLat > 90 ||
    bounds.minLon < -180 ||
    bounds.maxLon > 180
  ) {
    throw new RangeError('Invalid geographic grid bounds');
  }
  const rows = options.rows === undefined ? 36 : options.rows;
  const cols = options.cols === undefined ? 72 : options.cols;
  const spatialRadiusDeg = options.spatialRadiusDeg === undefined ? 8.0 : options.spatialRadiusDeg;
  const blendMode: AffinityBlendMode = options.blendMode ?? surface.blendMode ?? 'weighted_max';
  if (!Number.isInteger(rows) || rows < 2 || rows > 360) throw new RangeError('rows must be integer in [2, 360]');
  if (!Number.isInteger(cols) || cols < 2 || cols > 720) throw new RangeError('cols must be integer in [2, 720]');
  if (!isFin(spatialRadiusDeg) || spatialRadiusDeg < 0.5 || spatialRadiusDeg > 45) {
    throw new RangeError('spatialRadiusDeg must be finite in [0.5, 45]');
  }
  if (blendMode !== 'weighted_max' && blendMode !== 'weighted_sum' && blendMode !== 'probabilistic_union') {
    throw new RangeError(`Invalid blendMode "${String(blendMode)}"`);
  }

  const compIdxById = new Map<string, number>();
  for (let i = 0; i < surface.components.length; i++) {
    const comp = surface.components[i];
    if (!comp || typeof comp !== 'object' || typeof comp.id !== 'string' || comp.id.length === 0) {
      throw new RangeError(`surface.components[${i}] invalid`);
    }
    compIdxById.set(comp.id, i);
  }
  const scoreValues = new Float64Array(surface.referenceScores.length);
  const refCompIdx = new Int32Array(surface.referenceScores.length);
  for (let i = 0; i < surface.referenceScores.length; i++) {
    const ref = surface.referenceScores[i];
    if (
      !ref ||
      typeof ref !== 'object' ||
      !isFin(ref.lat) ||
      ref.lat < -90 ||
      ref.lat > 90 ||
      !isFin(ref.lon) ||
      ref.lon < -180 ||
      ref.lon > 180 ||
      typeof ref.dominantComponentId !== 'string' ||
      !compIdxById.has(ref.dominantComponentId)
    ) {
      throw new RangeError(`surface.referenceScores[${i}] invalid`);
    }
    const rawAff =
      blendMode === 'weighted_sum'
        ? ref.weightedSumAffinity
        : blendMode === 'probabilistic_union'
          ? ref.probabilisticUnionAffinity
          : ref.weightedMaxAffinity;
    if (!isFin(rawAff) || rawAff < 0 || rawAff > 1.0001) {
      throw new RangeError(`surface.referenceScores[${i}] affinity invalid for blendMode "${blendMode}"`);
    }
    scoreValues[i] = rawAff;
    refCompIdx[i] = compIdxById.get(ref.dominantComponentId)!;
  }

  const inv2R2 = 1 / (2 * spatialRadiusDeg * spatialRadiusDeg);
  const cutoff2 = (spatialRadiusDeg * 3.5) * (spatialRadiusDeg * 3.5);
  const values = new Array<number>(rows * cols).fill(0);
  const domIdx = new Array<number>(rows * cols).fill(-1);
  let maxVal = 0;
  let activeCellCount = 0;

  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - (r / (rows - 1)) * (bounds.maxLat - bounds.minLat);
    const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    for (let c = 0; c < cols; c++) {
      const lon = bounds.minLon + (c / (cols - 1)) * (bounds.maxLon - bounds.minLon);
      let bestVal = 0;
      let bestComp = -1;
      for (let i = 0; i < surface.referenceScores.length; i++) {
        const aff = scoreValues[i];
        if (aff < 0.02) continue;
        const ref = surface.referenceScores[i];
        const dLat = lat - ref.lat;
        let rawDLon = Math.abs(lon - ref.lon);
        if (rawDLon > 180) rawDLon = 360 - rawDLon;
        const dLon = rawDLon * cosLat;
        const d2 = dLat * dLat + dLon * dLon;
        if (d2 > cutoff2) continue;
        const v = aff * Math.exp(-d2 * inv2R2);
        if (v > bestVal) {
          bestVal = v;
          bestComp = refCompIdx[i];
        }
      }
      const idx = r * cols + c;
      values[idx] = z(bestVal);
      domIdx[idx] = bestVal >= 0.05 ? bestComp : -1;
      if (bestVal > maxVal) maxVal = bestVal;
      if (bestVal >= 0.05) activeCellCount++;
    }
  }

  return deepFreeze({
    rows,
    cols,
    bounds: {
      minLat: z(bounds.minLat),
      maxLat: z(bounds.maxLat),
      minLon: z(bounds.minLon),
      maxLon: z(bounds.maxLon),
    },
    values,
    dominantComponentIndex: domIdx,
    maxValue: z(maxVal),
    activeCellCount,
  });
}

/**
 * Local windowed / panel ancestry decomposition + multi-component affinity surface evaluation.
 * Assigns each chromosome window or panel segment to its closest reference anchor, aggregates
 * span- or SNP-weighted global ancestral component proportions, and computes the multi-peak surface.
 */
export function evaluateWindowedMultiComponentAffinity(
  windows: readonly LocalAncestryWindowInput[],
  references: readonly AffinityReferencePopulation[],
  options: DecomposeComponentsOptions & AffinitySurfaceOptions = {},
): Readonly<WindowedAffinityResult> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('options must be an object');
  }
  if (!Array.isArray(windows) || windows.length === 0 || windows.length > MAX_WINDOWS) {
    throw new RangeError(`windows must contain 1..${MAX_WINDOWS} entries`);
  }
  const firstCoords = validateCoords(windows[0]?.coords, null, 'windows[0].coords');
  const { refs, dims } = validateReferences(references, firstCoords.length);

  const minShare = options.minComponentShare === undefined ? 0.05 : options.minComponentShare;
  const maxComponents = options.maxComponents === undefined ? 6 : options.maxComponents;
  if (!isFin(minShare) || minShare < 0 || minShare > 0.45) throw new RangeError('minComponentShare invalid');
  if (!Number.isInteger(maxComponents) || maxComponents < 1 || maxComponents > 8) {
    throw new RangeError('maxComponents invalid');
  }

  let snpCountPresent = 0;
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (w === null || typeof w !== 'object' || Array.isArray(w)) {
      throw new RangeError(`windows[${i}] must be an object`);
    }
    if (w.snpCount !== undefined) snpCountPresent++;
  }
  if (snpCountPresent > 0 && snpCountPresent < windows.length) {
    throw new RangeError('windows must either all provide snpCount or all omit snpCount to prevent unit mixing');
  }
  const useSnpWeight = snpCountPresent === windows.length;

  const rawAssigns: {
    windowId: string;
    chrom: string;
    startBp: number;
    endBp: number;
    ref: AffinityReferencePopulation;
    dist: number;
    rawWeight: number;
  }[] = [];

  let totalRawWeight = 0;
  let totalSpanBp = 0;
  const globalMean = new Float64Array(dims);

  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (w === null || typeof w !== 'object' || Array.isArray(w)) {
      throw new RangeError(`windows[${i}] must be an object`);
    }
    if (typeof w.chrom !== 'string' || w.chrom.trim().length === 0) {
      throw new RangeError(`windows[${i}].chrom invalid`);
    }
    if (
      !Number.isSafeInteger(w.startBp) ||
      !Number.isSafeInteger(w.endBp) ||
      w.startBp < 0 ||
      w.endBp <= w.startBp ||
      w.endBp > 1_000_000_000
    ) {
      throw new RangeError(`windows[${i}] invalid [startBp, endBp]`);
    }
    if (
      w.snpCount !== undefined &&
      (!Number.isSafeInteger(w.snpCount) || w.snpCount < 1 || w.snpCount > 100_000_000)
    ) {
      throw new RangeError(`windows[${i}].snpCount invalid`);
    }
    const coords = validateCoords(w.coords, dims, `windows[${i}].coords`);
    const span = w.endBp - w.startBp;
    const rw = useSnpWeight ? (w.snpCount as number) : span;
    totalRawWeight += rw;
    totalSpanBp += span;
    if (!Number.isFinite(totalRawWeight) || !Number.isFinite(totalSpanBp)) {
      throw new RangeError(`windows[${i}] weight accumulation overflow`);
    }
    for (let k = 0; k < dims; k++) globalMean[k] += rw * coords[k];

    let bestRef = refs[0];
    let bestD = Infinity;
    for (let ri = 0; ri < refs.length; ri++) {
      const d = euclid(coords, refs[ri].coords);
      if (d < bestD) {
        bestD = d;
        bestRef = refs[ri];
      }
    }
    rawAssigns.push({
      windowId: typeof w.windowId === 'string' && w.windowId.trim().length > 0 ? w.windowId : `win_${i + 1}`,
      chrom: w.chrom,
      startBp: w.startBp,
      endBp: w.endBp,
      ref: bestRef,
      dist: z(bestD),
      rawWeight: rw,
    });
  }

  const meanTarget = Array.from(globalMean, v => z(v / totalRawWeight));
  const agg = new Map<string, { ref: AffinityReferencePopulation; weight: number; count: number }>();
  for (const a of rawAssigns) {
    const share = a.rawWeight / totalRawWeight;
    const prev = agg.get(a.ref.id);
    if (prev) {
      prev.weight += share;
      prev.count += 1;
    } else {
      agg.set(a.ref.id, { ref: a.ref, weight: share, count: 1 });
    }
  }

  let kept = [...agg.values()].sort((a, b) => b.weight - a.weight || (a.ref.id < b.ref.id ? -1 : 1));
  if (kept.length > maxComponents) kept = kept.slice(0, maxComponents);
  const filtered = kept.filter(x => x.weight >= minShare);
  if (filtered.length > 0) kept = filtered;
  let keptSum = 0;
  for (const x of kept) keptSum += x.weight;

  const components: DecomposedAncestryComponent[] = kept.map(x => ({
    id: x.ref.id,
    label: x.ref.label,
    macroGroup: x.ref.macroGroup,
    worldScope: x.ref.worldScope,
    lat: x.ref.lat,
    lon: x.ref.lon,
    weight: z(x.weight / keptSum),
    coords: x.ref.coords,
    distanceToTarget: z(euclid(meanTarget, x.ref.coords)),
    windowCount: x.count,
  }));

  let bestSingleIdx = 0;
  let bestSingleDist = Infinity;
  for (let i = 0; i < refs.length; i++) {
    const d = euclid(meanTarget, refs[i].coords);
    if (d < bestSingleDist) {
      bestSingleDist = d;
      bestSingleIdx = i;
    }
  }
  const recon = new Array<number>(dims).fill(0);
  let simpson = 0;
  const scopes = new Set<string>();
  for (const c of components) {
    simpson += c.weight * c.weight;
    scopes.add(c.worldScope);
    for (let k = 0; k < dims; k++) recon[k] += c.weight * c.coords[k];
  }
  const residual = euclid(meanTarget, recon);
  const reduction = bestSingleDist > 1e-12 ? z(Math.max(0, (bestSingleDist - residual) / bestSingleDist)) : 0;

  const decomposition: AncestryDecompositionResult = {
    dimensions: dims,
    components,
    residualDistance: z(residual),
    singleCentroidDistance: z(bestSingleDist),
    singleCentroidTopId: refs[bestSingleIdx].id,
    distanceReductionRatio: reduction,
    effectiveComponentCount: simpson > 0 ? z(1 / simpson) : 1,
    distinctWorldScopeCount: scopes.size,
    isIntercontinentalAdmixed: scopes.size >= 2 && components.length >= 2,
    midpointArtifactDetected:
      components.length >= 2 &&
      bestSingleDist > 0.03 &&
      reduction >= 0.45 &&
      !components.some(c => c.id === refs[bestSingleIdx].id),
  };

  const surface = evaluateMultiComponentAffinitySurface(components, refs, options);

  return deepFreeze({
    totalWindows: rawAssigns.length,
    totalSpanBp,
    windowAssignments: rawAssigns.map(a => ({
      windowId: a.windowId,
      chrom: a.chrom,
      startBp: a.startBp,
      endBp: a.endBp,
      assignedReferenceId: a.ref.id,
      assignedMacroGroup: a.ref.macroGroup,
      assignedWorldScope: a.ref.worldScope,
      distance: a.dist,
      weight: z(a.rawWeight / totalRawWeight),
    })),
    decomposition,
    surface,
  });
}
