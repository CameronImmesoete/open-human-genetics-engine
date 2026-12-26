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
  /**
   * Refuse with a `RangeError` when even the full panel misses the target by more than this share of
   * the expected coordinate magnitude (default 0.35). Raise it to accept a poor fit deliberately.
   */
  readonly maxRelativeFitError?: number;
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
  /** `residualDistance` as a share of the coordinate magnitude expected from the target and panel. */
  readonly relativeFitError: number;
  /** The target is far smaller than the panel, so its coordinates may be unscaled. A warning only. */
  readonly looksUnscaled: boolean;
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
  /**
   * Cells to shade. Either a row-major `rows * cols` bitmap in the shape Kriging returns as `landMask`
   * (row 0 at `maxLat`, `0` is ocean), or a predicate over the cell centre. Omit to shade every cell.
   */
  readonly landMask?: Uint8Array | ((lon: number, lat: number) => boolean);
}

export interface MultiComponentGeoGridResult {
  readonly rows: number;
  readonly cols: number;
  readonly bounds: GeoGridBounds;
  readonly values: readonly number[];
  readonly dominantComponentIndex: readonly number[];
  readonly maxValue: number;
  readonly activeCellCount: number;
  readonly maskedCellCount: number;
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
// Near-proportional: a 5% ancestry peaks at 11% of the dominant one, which reads as minor but still
// clears the 5% floor of the geo grid. A strictly proportional 1.0 would drop it to that floor.
const DEFAULT_WEIGHT_EXPONENT = 0.75;

function z(v: number): number {
  return v === 0 ? 0 : v;
}

function isFin(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function deepFreeze<T>(val: T): Readonly<T> {
  if (val === null || typeof val !== 'object') return val;
  if (!Object.isFrozen(val)) Object.freeze(val);
  if (Array.isArray(val)) {
    for (const ch of val) if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
    return val;
  }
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

interface SimplexFit {
  readonly idxs: readonly number[];
  readonly weights: readonly number[];
  readonly residual: number;
}

function rowDot(rows: Float64Array, dims: number, i: number, j: number): number {
  const oi = i * dims;
  const oj = j * dims;
  let s = 0;
  for (let k = 0; k < dims; k++) s += rows[oi + k] * rows[oj + k];
  return s;
}

/** Sum-to-one weights minimizing the norm over the affine hull, via Cholesky on `gram + shift`. */
function affineMinimizer(gram: readonly (readonly number[])[], shift: number): number[] {
  const m = gram.length;
  const floor = Math.max(shift * 1e-15, Number.MIN_VALUE);
  const low = new Float64Array(m * m);
  const u = new Array<number>(m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j <= i; j++) {
      let v = gram[i][j] + shift;
      for (let k = 0; k < j; k++) v -= low[i * m + k] * low[j * m + k];
      low[i * m + j] = i === j ? Math.sqrt(Math.max(v, floor)) : v / low[j * m + j];
    }
    let rhs = 1;
    for (let k = 0; k < i; k++) rhs -= low[i * m + k] * u[k];
    u[i] = rhs / low[i * m + i];
  }
  let sum = 0;
  for (let i = m - 1; i >= 0; i--) {
    let v = u[i];
    for (let k = i + 1; k < m; k++) v -= low[k * m + i] * u[k];
    u[i] = v / low[i * m + i];
    sum += u[i];
  }
  return u.map(v => v / sum);
}

/**
 * Exact sum-to-one non-negative least squares over `pool`, as Wolfe's minimum-norm point in the
 * convex hull of the `reference - target` rows. Without regularization the active set never exceeds
 * dims + 1 members, so a full panel costs O(N * dims) per step and needs no N x N Gram matrix.
 */
function fitSimplex(
  offsets: Float64Array,
  dims: number,
  pool: readonly number[],
  regularization: number,
  maxSteps: number,
): SimplexFit {
  let start = pool[0];
  let startSq = Infinity;
  let scale = 0;
  for (const i of pool) {
    const sq = rowDot(offsets, dims, i, i);
    if (sq < startSq) {
      startSq = sq;
      start = i;
    }
    if (sq > scale) scale = sq;
  }
  let idxs = [start];
  let weights = [1];
  let gram = [[startSq + regularization]];
  const x = new Float64Array(dims);
  let objective = Infinity;

  for (let step = 0; ; step++) {
    x.fill(0);
    let next = 0;
    for (let a = 0; a < idxs.length; a++) {
      const off = idxs[a] * dims;
      for (let k = 0; k < dims; k++) x[k] += weights[a] * offsets[off + k];
      next += regularization * weights[a] * weights[a];
    }
    for (let k = 0; k < dims; k++) next += x[k] * x[k];
    if (step >= maxSteps || !(next < objective)) break;
    objective = next;

    let entering = -1;
    let lowest = objective - scale * 1e-13;
    for (const i of pool) {
      const off = i * dims;
      let g = 0;
      for (let k = 0; k < dims; k++) g += x[k] * offsets[off + k];
      if (g < lowest && !idxs.includes(i)) {
        lowest = g;
        entering = i;
      }
    }
    if (entering < 0) break;
    const row = idxs.map(i => rowDot(offsets, dims, i, entering));
    gram.forEach((g, a) => g.push(row[a]));
    gram.push([...row, rowDot(offsets, dims, entering, entering) + regularization]);
    idxs.push(entering);
    weights.push(0);

    for (;;) {
      const v = affineMinimizer(gram, scale);
      let theta = 1;
      let leaving = -1;
      for (let a = 0; a < v.length; a++) {
        if (v[a] > 1e-12) continue;
        const ratio = weights[a] > v[a] ? weights[a] / (weights[a] - v[a]) : 0;
        if (leaving < 0 || ratio < theta) {
          theta = ratio;
          leaving = a;
        }
      }
      if (leaving < 0) {
        weights = v;
        break;
      }
      weights = weights.map((w, a) => w + theta * (v[a] - w));
      const keep = weights.map((w, a) => a !== leaving && w > 1e-12);
      idxs = idxs.filter((_, a) => keep[a]);
      weights = weights.filter((_, a) => keep[a]);
      gram = gram.filter((_, a) => keep[a]).map(g => g.filter((_, a) => keep[a]));
    }
  }

  let rSq = 0;
  for (let k = 0; k < dims; k++) rSq += x[k] * x[k];
  return { idxs, weights, residual: Math.sqrt(rSq) };
}

const EXACT_FIT = 1e-5;
const MATERIAL_GAIN = 0.92;
const SWAP_CANDIDATES = 5;
const MAX_SWAP_ROUNDS = 12;
// Target magnitude as a share of the panel's median. Across 80,000 simulated 2-way to 6-way mixes the
// smallest was 0.13, so 0.1 means no signal. Unscaled G25 overlaps real mixes above that (median 0.23,
// 90th percentile 0.42), which is why it is only reported and never refused.
const NO_SIGNAL = 0.1;
const UNSCALED_SIGNAL = 0.4;
// Valid targets reached 0.24 even with heavy noise. Most doubled targets exceed 0.35, but 2 of the 190 core populations still pass when doubled.
const MAX_RELATIVE_FIT_ERROR = 0.35;

/** Target magnitude relative to the panel, and the magnitude a fit error should be judged against. */
function targetScale(
  target: readonly number[],
  refs: readonly AffinityReferencePopulation[],
): { readonly signal: number; readonly magnitude: number } {
  const norm = (v: readonly number[]): number => Math.sqrt(v.reduce((a, x) => a + x * x, 0));
  const norms = refs.map(r => norm(r.coords)).sort((a, b) => a - b);
  const typical = norms[norms.length >> 1];
  const own = norm(target);
  return { signal: typical > 0 ? own / typical : 1, magnitude: Math.max(own, typical) };
}

function readFitLimit(options: DecomposeComponentsOptions): number {
  const limit = options.maxRelativeFitError === undefined ? MAX_RELATIVE_FIT_ERROR : options.maxRelativeFitError;
  if (!isFin(limit) || limit <= 0 || limit > 2) {
    throw new RangeError('maxRelativeFitError must be finite in (0, 2]');
  }
  return limit;
}

function assertSignal(signal: number, nearestDist: number): void {
  if (signal < NO_SIGNAL && nearestDist > EXACT_FIT) {
    throw new RangeError('targetCoords are all zero or near zero, so they carry no ancestry signal');
  }
}

/** A target that even the best available blend misses has no meaningful components. */
function assertFit(residual: number, magnitude: number, limit: number): void {
  if (residual <= limit * magnitude) return;
  throw new RangeError(
    `targetCoords do not fit this reference panel: error ${residual.toFixed(4)} is ` +
      `${Math.round((100 * residual) / magnitude)}% of the expected magnitude ` +
      `(limit ${Math.round(100 * limit)}%). Check coordinate scaling and panel coverage`,
  );
}

/**
 * True when the nearest single reference is an intermediate rather than a relative of any component.
 * A reference at least twice as close to a component as to the target counts as that one's relative.
 */
function isUnrelatedMidpoint(
  nearest: readonly number[],
  nearestDist: number,
  components: readonly { readonly coords: readonly number[] }[],
): boolean {
  return (
    components.length >= 2 &&
    nearestDist > 0.03 &&
    components.every(c => euclid(c.coords, nearest) > nearestDist * 0.5)
  );
}

/**
 * Pool members that bring the mix closest to the target when added to `kept`, nearest first. The score
 * is the exact error after re-solving every weight, read off the affine hull of `kept`. When that would
 * need a negative weight it falls back to the best blend that holds the kept proportions fixed.
 */
function rankPartners(
  offsets: Float64Array,
  dims: number,
  pool: readonly number[],
  taken: readonly number[],
  kept: readonly number[],
  keptWeights: readonly number[],
): readonly number[] {
  const m = kept.length;
  const axes = Math.max(0, m - 1);
  const origin = m > 0 ? kept[0] * dims : 0;
  const blend = new Float64Array(dims);
  // Orthonormal axes of the kept hull, the triangular factor behind them, and what they leave unexplained
  const basis = new Float64Array(axes * dims);
  const tri = new Float64Array(axes * axes);
  const along = new Float64Array(axes);
  const gap = new Float64Array(dims);
  let spans = true;
  for (let p = 0; p < m; p++) {
    const off = kept[p] * dims;
    for (let k = 0; k < dims; k++) blend[k] += keptWeights[p] * offsets[off + k];
    if (p === 0) continue;
    const col = p - 1;
    const at = col * dims;
    for (let k = 0; k < dims; k++) basis[at + k] = offsets[off + k] - offsets[origin + k];
    for (let j = 0; j < col; j++) {
      const c = rowDot(basis, dims, j, col);
      tri[j * axes + col] = c;
      for (let k = 0; k < dims; k++) basis[at + k] -= c * basis[j * dims + k];
    }
    const len = Math.sqrt(rowDot(basis, dims, col, col));
    if (len < 1e-9) spans = false;
    tri[col * axes + col] = len;
    for (let k = 0; k < dims; k++) basis[at + k] /= len || 1;
  }
  const keptSum = keptWeights.reduce((a, w) => a + w, 0) || 1;
  let blendSq = 0;
  for (let k = 0; k < dims; k++) {
    blend[k] /= keptSum;
    blendSq += blend[k] * blend[k];
    if (m > 0) gap[k] = -offsets[origin + k];
  }
  for (let j = 0; j < axes; j++) {
    for (let k = 0; k < dims; k++) along[j] += basis[j * dims + k] * gap[k];
    for (let k = 0; k < dims; k++) gap[k] -= along[j] * basis[j * dims + k];
  }
  let gapSq = 0;
  for (let k = 0; k < dims; k++) gapSq += gap[k] * gap[k];

  const proj = new Float64Array(axes);
  const solved = new Float64Array(axes);
  const top: { readonly idx: number; readonly sq: number }[] = [];
  for (const i of pool) {
    if (taken.includes(i)) continue;
    const off = i * dims;
    const worst = top.length === SWAP_CANDIDATES ? top[top.length - 1].sq : Infinity;
    let sq = -1;
    if (m === 0) {
      sq = rowDot(offsets, dims, i, i);
    } else if (spans) {
      let reach = 0;
      let perp = 0;
      for (let k = 0; k < dims; k++) {
        const d = offsets[off + k] - offsets[origin + k];
        reach += gap[k] * d;
        perp += d * d;
      }
      let share = 0;
      if (reach > 0) {
        for (let j = 0; j < axes; j++) {
          let c = 0;
          for (let k = 0; k < dims; k++) c += basis[j * dims + k] * (offsets[off + k] - offsets[origin + k]);
          proj[j] = c;
          perp -= c * c;
        }
        if (perp > 1e-15) share = reach / perp;
      }
      // No valid set of weights can beat the unconstrained optimum, so most candidates stop here
      const bound = Math.max(0, gapSq - reach * share);
      if (bound >= worst && (share > 0 || reach <= 0)) continue;
      let remaining = 1 - share;
      let valid = share > 0;
      for (let j = axes - 1; j >= 0 && valid; j--) {
        let v = along[j] - share * proj[j];
        for (let c = j + 1; c < axes; c++) v -= tri[j * axes + c] * solved[c];
        solved[j] = v / tri[j * axes + j];
        remaining -= solved[j];
        valid = solved[j] >= 0;
      }
      if (valid && remaining >= 0) sq = bound;
    }
    if (sq < 0) {
      let num = 0;
      let den = 0;
      for (let k = 0; k < dims; k++) {
        const diff = offsets[off + k] - blend[k];
        num -= blend[k] * diff;
        den += diff * diff;
      }
      const t = den > 0 ? Math.min(1, Math.max(0, num / den)) : 0;
      sq = Math.max(0, blendSq - 2 * t * num + t * t * den);
    }
    if (sq >= worst) continue;
    let at = top.length;
    while (at > 0 && top[at - 1].sq > sq) at--;
    top.splice(at, 0, { idx: i, sq });
    if (top.length > SWAP_CANDIDATES) top.pop();
  }
  return top.map(c => c.idx);
}

/**
 * Decompose a target coordinate vector into sparse non-negative ancestral components: solve NNLS over
 * the full reference panel, prune that solution to the component cap, then refit on the survivors.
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
  const maxRelativeFitError = readFitLimit(options);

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
  const { signal, magnitude } = targetScale(cleanTarget, refs);
  assertSignal(signal, bestSingleDist);

  const offsets = new Float64Array(refs.length * dims);
  for (let i = 0; i < refs.length; i++) {
    const ci = refs[i].coords;
    for (let k = 0; k < dims; k++) offsets[i * dims + k] = ci[k] - cleanTarget[k];
  }
  const everyRef = refs.map((_, i) => i);
  const refsByScope = new Map<string, number[]>();
  for (const i of everyRef) {
    const members = refsByScope.get(refs[i].worldScope);
    if (members) members.push(i);
    else refsByScope.set(refs[i].worldScope, [i]);
  }
  const refit = (idxs: readonly number[]): SimplexFit =>
    fitSimplex(offsets, dims, idxs, regularization, maxIterations);
  const without = (fit: SimplexFit, slot: number): SimplexFit => refit(fit.idxs.filter((_, p) => p !== slot));
  const dropSmallest = (fit: SimplexFit): SimplexFit => without(fit, fit.weights.indexOf(Math.min(...fit.weights)));

  const dropLeastUseful = (fit: SimplexFit): SimplexFit => {
    let best = without(fit, 0);
    for (let slot = 1; slot < fit.idxs.length; slot++) {
      const trial = without(fit, slot);
      if (trial.residual < best.residual) best = trial;
    }
    return best;
  };

  // Best result of giving `slot` to another reference, or of filling a free slot when it is past the end
  const exchange = (fit: SimplexFit, slot: number, pool: readonly number[]): SimplexFit => {
    const kept = fit.idxs.filter((_, p) => p !== slot);
    const keptWeights = fit.weights.filter((_, p) => p !== slot);
    let best = fit;
    for (const idx of rankPartners(offsets, dims, pool, fit.idxs, kept, keptWeights)) {
      const trial = refit([...kept, idx]);
      if (trial.residual < best.residual - 1e-9) best = trial;
    }
    return best;
  };

  // Pruning can leave a near neighbour standing in for a true source, so exchange references until no
  // single change lowers the fit error. `keepScopes` holds each one to its own world scope.
  const swapPolish = (
    start: SimplexFit,
    limit: number,
    keepScopes = false,
    rounds = MAX_SWAP_ROUNDS,
  ): SimplexFit => {
    let fit = start;
    for (let round = 0; round < rounds && fit.residual > EXACT_FIT * 0.01; round++) {
      const before = fit;
      while (fit.idxs.length < limit) {
        const grown = exchange(fit, fit.idxs.length, everyRef);
        if (grown === fit) break;
        fit = grown;
      }
      for (let slot = 0; slot < fit.idxs.length; slot++) {
        const scope = refs[fit.idxs[slot]].worldScope;
        fit = exchange(fit, slot, keepScopes ? (refsByScope.get(scope) ?? everyRef) : everyRef);
      }
      if (fit === before) break;
    }
    return fit;
  };

  // Single exchanges stall when two components are wrong together, so also re-grow each pair, giving
  // every pair one round and only the most promising a full polish
  const regrowPairs = (start: SimplexFit, limit: number): SimplexFit => {
    let fit = start;
    for (let sweep = 0; sweep < 3 && fit.idxs.length > 2 && fit.residual > EXACT_FIT; sweep++) {
      let best: SimplexFit | null = null;
      for (let a = 0; a < fit.idxs.length; a++) {
        for (let b = a + 1; b < fit.idxs.length; b++) {
          const trial = swapPolish(refit(fit.idxs.filter((_, p) => p !== a && p !== b)), limit, false, 1);
          if (best === null || trial.residual < best.residual) best = trial;
        }
      }
      const polished = swapPolish(best ?? fit, limit);
      if (polished.residual >= fit.residual - 1e-9) break;
      fit = polished;
    }
    return fit;
  };

  const full = fitSimplex(offsets, dims, everyRef, 0, maxIterations);
  // No subset can beat the full panel, so a poor fit here means the components would be meaningless
  assertFit(full.residual, magnitude, maxRelativeFitError);

  // Trace members go smallest first; near the cap, drop whichever costs the least accuracy instead
  let pruned = full;
  while (pruned.idxs.length > maxComponents) {
    pruned = pruned.idxs.length > 2 * maxComponents ? dropSmallest(pruned) : dropLeastUseful(pruned);
  }
  let activeFit = swapPolish(refit(pruned.idxs), maxComponents);

  // Residual alone can trade a whole continent for a near tie, so also prune to one representative per
  // world scope the full solution gives a reportable share, and prefer that unless it fits worse.
  const byScope = new Map<string, { share: number; readonly sum: Float64Array }>();
  for (let a = 0; a < full.idxs.length; a++) {
    const scope = refs[full.idxs[a]].worldScope;
    const entry = byScope.get(scope) ?? { share: 0, sum: new Float64Array(dims) };
    byScope.set(scope, entry);
    entry.share += full.weights[a];
    for (let k = 0; k < dims; k++) entry.sum[k] += full.weights[a] * offsets[full.idxs[a] * dims + k];
  }
  const seeds = [...byScope.entries()]
    .filter(([, entry]) => entry.share >= minComponentShare)
    .sort((a, b) => b[1].share - a[1].share)
    .slice(0, maxComponents)
    .map(([scope, entry]) => {
      let seed = -1;
      let seedSq = Infinity;
      for (const i of refsByScope.get(scope) ?? []) {
        let sq = 0;
        for (let k = 0; k < dims; k++) {
          const d = offsets[i * dims + k] - entry.sum[k] / entry.share;
          sq += d * d;
        }
        if (sq < seedSq) {
          seedSq = sq;
          seed = i;
        }
      }
      return seed;
    });
  const scopeFit = seeds.length > 0 ? swapPolish(refit(seeds), maxComponents, true) : activeFit;
  const freed = swapPolish(scopeFit, maxComponents);
  if (freed.residual < activeFit.residual) activeFit = freed;
  activeFit = regrowPairs(activeFit, maxComponents);
  if (scopeFit.residual * MATERIAL_GAIN <= activeFit.residual) activeFit = scopeFit;

  // Below the cap, keep a component only while it clears the share floor and buys a real improvement
  while (activeFit.idxs.length > 1) {
    const undersized = Math.min(...activeFit.weights) < minComponentShare;
    const smaller = swapPolish(
      undersized ? dropSmallest(activeFit) : dropLeastUseful(activeFit),
      activeFit.idxs.length - 1,
    );
    const requiredGain = smaller.idxs.length === 1 ? 0.85 : MATERIAL_GAIN;
    if (!undersized && smaller.residual > EXACT_FIT && activeFit.residual < smaller.residual * requiredGain) break;
    activeFit = smaller;
  }
  const activeIdxs = activeFit.idxs;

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
    distanceReductionRatio >= 0.45 && isUnrelatedMidpoint(refs[bestSingleIdx].coords, bestSingleDist, components);

  return deepFreeze({
    dimensions: dims,
    components,
    residualDistance: z(activeFit.residual),
    relativeFitError: magnitude > 0 ? z(activeFit.residual / magnitude) : 0,
    looksUnscaled: signal < UNSCALED_SIGNAL && activeFit.residual > EXACT_FIT,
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
  const weightExponent = options.weightExponent === undefined ? DEFAULT_WEIGHT_EXPONENT : options.weightExponent;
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
  const compPow = normComps.map(c => Math.pow(c.weight, weightExponent));
  const compLog = normComps.map(c => weightExponent * Math.log(c.weight));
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
      const weighted = compPow[ci] * aff;
      if (weighted > wMax) {
        wMax = weighted;
      }
      const logW = compLog[ci] - d2 * inv2Sig2;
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
    naiveBestRef !== null &&
    componentPeaks.every(pk => pk.peakAffinity >= 0.85) &&
    isUnrelatedMidpoint(naiveBestRef.coords, naiveBestDist, normComps);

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

  const landMask = options.landMask;
  if (
    landMask !== undefined &&
    typeof landMask !== 'function' &&
    !(landMask instanceof Uint8Array && landMask.length === rows * cols)
  ) {
    throw new RangeError('landMask must be a (lon, lat) predicate or a Uint8Array of rows * cols cells');
  }

  const inv2R2 = 1 / (2 * spatialRadiusDeg * spatialRadiusDeg);
  const cutoff2 = (spatialRadiusDeg * 3.5) * (spatialRadiusDeg * 3.5);
  const values = new Array<number>(rows * cols).fill(0);
  const domIdx = new Array<number>(rows * cols).fill(-1);
  let maxVal = 0;
  let activeCellCount = 0;
  let maskedCellCount = 0;

  // Strongest references first, so a cell can stop once nothing left could beat its current value
  const order = Array.from(scoreValues.keys())
    .filter(i => scoreValues[i] >= 0.02)
    .sort((a, b) => scoreValues[b] - scoreValues[a] || a - b);
  const affs = Float64Array.from(order, i => scoreValues[i]);
  const lats = Float64Array.from(order, i => surface.referenceScores[i].lat);
  const lons = Float64Array.from(order, i => surface.referenceScores[i].lon);
  const rowRefs = new Int32Array(order.length);
  const rowLatSq = new Float64Array(order.length);

  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - (r / (rows - 1)) * (bounds.maxLat - bounds.minLat);
    const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
    let rowCount = 0;
    for (let i = 0; i < order.length; i++) {
      const dLat = lat - lats[i];
      if (dLat * dLat > cutoff2) continue;
      rowRefs[rowCount] = i;
      rowLatSq[rowCount++] = dLat * dLat;
    }
    for (let c = 0; c < cols; c++) {
      const lon = bounds.minLon + (c / (cols - 1)) * (bounds.maxLon - bounds.minLon);
      const idx = r * cols + c;
      if (landMask !== undefined && !(typeof landMask === 'function' ? landMask(lon, lat) : landMask[idx])) {
        maskedCellCount++;
        continue;
      }
      let bestVal = 0;
      let bestRef = -1;
      for (let j = 0; j < rowCount; j++) {
        const i = rowRefs[j];
        const aff = affs[i];
        if (aff < bestVal) break;
        let rawDLon = Math.abs(lon - lons[i]);
        if (rawDLon > 180) rawDLon = 360 - rawDLon;
        const dLon = rawDLon * cosLat;
        const d2 = rowLatSq[j] + dLon * dLon;
        if (d2 > cutoff2) continue;
        // exp(u) >= 1 + u + u^2/2 + u^3/6 bounds the falloff, so most losers never reach Math.exp
        const u = d2 * inv2R2;
        if (aff * (1 + 1e-12) < bestVal * (1 + u * (1 + u * (0.5 + u / 6)))) continue;
        const v = aff * Math.exp(-d2 * inv2R2);
        if (v > bestVal || (v === bestVal && order[i] < bestRef)) {
          bestVal = v;
          bestRef = order[i];
        }
      }
      values[idx] = z(bestVal);
      domIdx[idx] = bestVal >= 0.05 ? refCompIdx[bestRef] : -1;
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
    maskedCellCount,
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
  const fitLimit = readFitLimit(options);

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
  const { signal, magnitude } = targetScale(meanTarget, refs);
  assertSignal(signal, bestSingleDist);
  assertFit(residual, magnitude, fitLimit);

  const decomposition: AncestryDecompositionResult = {
    dimensions: dims,
    components,
    residualDistance: z(residual),
    relativeFitError: magnitude > 0 ? z(residual / magnitude) : 0,
    looksUnscaled: signal < UNSCALED_SIGNAL && residual > EXACT_FIT,
    singleCentroidDistance: z(bestSingleDist),
    singleCentroidTopId: refs[bestSingleIdx].id,
    distanceReductionRatio: reduction,
    effectiveComponentCount: simpson > 0 ? z(1 / simpson) : 1,
    distinctWorldScopeCount: scopes.size,
    isIntercontinentalAdmixed: scopes.size >= 2 && components.length >= 2,
    midpointArtifactDetected:
      reduction >= 0.45 && isUnrelatedMidpoint(refs[bestSingleIdx].coords, bestSingleDist, components),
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
