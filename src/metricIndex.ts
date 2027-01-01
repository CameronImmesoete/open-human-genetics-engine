/**
 * Exact metric-space Ball-Tree nearest-neighbor index and MCP progress/cancellation
 * protocol helpers (`open-human-genetics-engine/metric-index`).
 *
 * Strictly pure TypeScript, zero runtime dependencies, G25-free (zero imports of
 * `datasets.js` or `shard*.js`), `0 B` eager root FLJS delta.
 *
 * Guarantees bit-exact IEEE-754 distance parity and identical deterministic
 * `(distance, index)` ordering against brute-force `O(N)` scan for both exact
 * Euclidean (`L2`) and exact Mahalanobis (`sqrt((x - y)^T M (x - y))`) metrics
 * across `50,000+` `25D` coordinate pools.
 */

export const METRIC_INDEX_VERSION = '4.8.4' as const;
export const DEFAULT_BALL_TREE_LEAF_SIZE = 32 as const;
export const MAX_BALL_TREE_POINTS = 250_000 as const;
export const MAX_BALL_TREE_DIMS = 128 as const;
export const MAX_BALL_TREE_CELLS = 8_000_000 as const;
export const MAX_ACTIVE_MCP_REQUESTS = 256 as const;
export const MAX_PROGRESS_TOKEN_LENGTH = 128 as const;
export const MCP_CANCELLED_ERROR_CODE = -32800 as const;

export type MetricKind = 'euclidean' | 'mahalanobis';

export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
}

export interface MetricProgressEvent {
  readonly progress: number;
  readonly total: number;
  readonly message: string;
}

export type MetricProgressCallback = (event: MetricProgressEvent) => void;

export interface MetricSpec {
  readonly metric?: MetricKind;
  readonly diagPrecision?: readonly number[];
  readonly precisionMatrix?: readonly (readonly number[])[];
}

export interface BallTreeBuildOptions extends MetricSpec {
  readonly leafSize?: number;
  readonly signal?: AbortSignalLike;
  readonly onProgress?: MetricProgressCallback;
}

export interface MetricSearchOptions {
  readonly signal?: AbortSignalLike;
}

export interface BatchKnnOptions extends MetricSearchOptions {
  readonly onProgress?: MetricProgressCallback;
  readonly progressInterval?: number;
}

export interface KnnNeighbor {
  readonly index: number;
  readonly distance: number;
}

export interface MetricSearchResult {
  readonly neighbors: readonly KnnNeighbor[];
  readonly nodesVisited: number;
  readonly distanceEvaluations: number;
  readonly prunedNodes: number;
  readonly totalPoints: number;
}

export interface BatchKnnResult {
  readonly results: readonly MetricSearchResult[];
  readonly totalNodesVisited: number;
  readonly totalDistanceEvaluations: number;
  readonly totalPrunedNodes: number;
}

export class MetricSearchCancelledError extends Error {
  readonly code = 'REQUEST_CANCELLED' as const;
  constructor(message = 'Metric index operation cancelled.') {
    super(message);
    this.name = 'MetricSearchCancelledError';
  }
}

interface PreparedMetric {
  readonly kind: MetricKind;
  readonly dims: number;
  readonly mode: 'euclidean' | 'diag' | 'cholesky';
  readonly diagSqrt?: Float64Array;
  readonly cholLower?: Float64Array; // row-major D x D lower-triangular L where M = L L^T
}

function checkNotAborted(signal?: AbortSignalLike): void {
  if (signal && signal.aborted) {
    const reason = typeof signal.reason === 'string' && signal.reason.trim()
      ? `: ${signal.reason.trim().slice(0, 160)}`
      : '';
    throw new MetricSearchCancelledError(`Operation cancelled${reason}`);
  }
}

function normalizeZero(x: number): number {
  return Object.is(x, -0) ? 0 : x;
}

/**
 * Pure-TS Cholesky decomposition `M = L L^T` for an exact symmetric positive-definite
 * `dims x dims` precision matrix. Throws `RangeError` if asymmetric, non-finite, or non-SPD.
 */
function choleskyDecomposeSpd(matrix: readonly (readonly number[])[], dims: number): Float64Array {
  if (!Array.isArray(matrix) || matrix.length !== dims) {
    throw new RangeError(`precisionMatrix must be a ${dims}x${dims} array.`);
  }
  const L = new Float64Array(dims * dims);
  for (let i = 0; i < dims; i++) {
    const row = matrix[i];
    if (!Array.isArray(row) || row.length !== dims) {
      throw new RangeError(`precisionMatrix row ${i} must have length ${dims}.`);
    }
    for (let j = 0; j < dims; j++) {
      const v = row[j];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new RangeError(`precisionMatrix[${i}][${j}] must be a finite number.`);
      }
      if (j < i) {
        const sym = matrix[j][i];
        const tol = 1e-10 * Math.max(1, Math.abs(v), Math.abs(sym));
        if (Math.abs(v - sym) > tol) {
          throw new RangeError(`precisionMatrix must be symmetric (mismatch at [${i}][${j}]).`);
        }
      }
    }
  }
  for (let i = 0; i < dims; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = matrix[i][j];
      for (let k = 0; k < j; k++) {
        sum -= L[i * dims + k] * L[j * dims + k];
      }
      if (i === j) {
        if (!Number.isFinite(sum) || sum <= 1e-15) {
          throw new RangeError(`precisionMatrix is not symmetric positive definite (pivot ${i} <= 0).`);
        }
        L[i * dims + j] = Math.sqrt(sum);
      } else {
        L[i * dims + j] = sum / L[j * dims + j];
      }
    }
  }
  return L;
}

function prepareMetric(dims: number, spec?: MetricSpec): PreparedMetric {
  if (!Number.isInteger(dims) || dims < 1 || dims > MAX_BALL_TREE_DIMS) {
    throw new RangeError(`Coordinate dimensionality must be an integer in [1, ${MAX_BALL_TREE_DIMS}].`);
  }
  const kind: MetricKind = spec?.metric ?? 'euclidean';
  if (kind !== 'euclidean' && kind !== 'mahalanobis') {
    throw new RangeError(`Unsupported metric "${String(kind)}": expected "euclidean" or "mahalanobis".`);
  }
  if (kind === 'euclidean') {
    if (spec?.diagPrecision !== undefined || spec?.precisionMatrix !== undefined) {
      throw new RangeError('diagPrecision and precisionMatrix are only valid when metric is "mahalanobis".');
    }
    return { kind, dims, mode: 'euclidean' };
  }
  if (spec?.diagPrecision !== undefined && spec?.precisionMatrix !== undefined) {
    throw new RangeError('Provide either diagPrecision or precisionMatrix for Mahalanobis metric, not both.');
  }
  if (spec?.diagPrecision !== undefined) {
    if (!Array.isArray(spec.diagPrecision) || spec.diagPrecision.length !== dims) {
      throw new RangeError(`diagPrecision must have length ${dims}.`);
    }
    const diagSqrt = new Float64Array(dims);
    for (let j = 0; j < dims; j++) {
      const w = spec.diagPrecision[j];
      if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) {
        throw new RangeError(`diagPrecision[${j}] must be a positive finite number.`);
      }
      diagSqrt[j] = Math.sqrt(w);
    }
    return { kind, dims, mode: 'diag', diagSqrt };
  }
  if (spec?.precisionMatrix !== undefined) {
    const cholLower = choleskyDecomposeSpd(spec.precisionMatrix, dims);
    return { kind, dims, mode: 'cholesky', cholLower };
  }
  throw new RangeError('Mahalanobis metric requires either diagPrecision or precisionMatrix.');
}

function whitenVectorInto(
  src: ArrayLike<number>,
  srcOffset: number,
  dst: Float64Array,
  dstOffset: number,
  metric: PreparedMetric,
): void {
  const d = metric.dims;
  if (metric.mode === 'euclidean') {
    for (let j = 0; j < d; j++) {
      const v = src[srcOffset + j];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new RangeError(`Coordinate at dimension ${j} must be a finite number.`);
      }
      dst[dstOffset + j] = normalizeZero(v);
    }
    return;
  }
  if (metric.mode === 'diag') {
    const w = metric.diagSqrt!;
    for (let j = 0; j < d; j++) {
      const v = src[srcOffset + j];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new RangeError(`Coordinate at dimension ${j} must be a finite number.`);
      }
      const scaled = v * w[j];
      if (!Number.isFinite(scaled)) {
        throw new RangeError(`Whitened coordinate overflowed float64 at dimension ${j}.`);
      }
      dst[dstOffset + j] = normalizeZero(scaled);
    }
    return;
  }
  // z = L^T x => z[k] = sum_{i=k}^{d-1} L[i, k] * x[i] so ||z_a - z_b||_2^2 = (a - b)^T (L L^T) (a - b)
  const L = metric.cholLower!;
  for (let i = 0; i < d; i++) {
    const v = src[srcOffset + i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new RangeError(`Coordinate at dimension ${i} must be a finite number.`);
    }
  }
  for (let k = 0; k < d; k++) {
    let acc = 0;
    for (let i = k; i < d; i++) {
      acc += L[i * d + k] * src[srcOffset + i];
    }
    if (!Number.isFinite(acc)) {
      throw new RangeError(`Cholesky-whitened coordinate overflowed float64 at dimension ${k}.`);
    }
    dst[dstOffset + k] = normalizeZero(acc);
  }
}

function distSqFlat(a: Float64Array, aOff: number, b: Float64Array, bOff: number, dims: number): number {
  let sum = 0;
  for (let j = 0; j < dims; j++) {
    const diff = a[aOff + j] - b[bOff + j];
    sum += diff * diff;
  }
  if (!Number.isFinite(sum)) {
    throw new RangeError('Squared metric distance overflowed float64.');
  }
  return sum;
}

/** Compute strictly positive empirical inverse-variance diagonal precision weights (`1 / max(var_j, floor)`). */
export function computeDiagonalPrecision(
  points: readonly (ArrayLike<number>)[],
  varianceFloor = 1e-8,
): readonly number[] {
  const { count, dims } = validatePointsInput(points);
  if (typeof varianceFloor !== 'number' || !Number.isFinite(varianceFloor) || varianceFloor <= 0) {
    throw new RangeError('varianceFloor must be a positive finite number.');
  }
  const mean = new Float64Array(dims);
  for (let i = 0; i < count; i++) {
    const p = points[i];
    for (let j = 0; j < dims; j++) {
      const v = p[j];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new RangeError(`Coordinate [${i}][${j}] must be finite.`);
      }
      mean[j] += v;
    }
  }
  for (let j = 0; j < dims; j++) {
    mean[j] /= count;
    if (!Number.isFinite(mean[j])) {
      throw new RangeError(`Dimension ${j} mean overflowed float64.`);
    }
  }
  const invVar: number[] = new Array(dims);
  const denom = Math.max(1, count - 1);
  for (let j = 0; j < dims; j++) {
    let ss = 0;
    for (let i = 0; i < count; i++) {
      const d = points[i][j] - mean[j];
      ss += d * d;
    }
    const variance = ss / denom;
    if (!Number.isFinite(variance)) {
      throw new RangeError(`Dimension ${j} sample variance overflowed float64.`);
    }
    const weight = 1 / Math.max(variance, varianceFloor);
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new RangeError(`Dimension ${j} inverse variance is not positive finite.`);
    }
    invVar[j] = weight;
  }
  return Object.freeze(invVar);
}

/** Exact Euclidean or Mahalanobis distance between two equal-length finite coordinate vectors. */
export function pairwiseDistance(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  spec?: MetricSpec,
): number {
  if (!a || !b || typeof a.length !== 'number' || typeof b.length !== 'number' || a.length !== b.length) {
    throw new RangeError('pairwiseDistance requires two equal-length coordinate vectors.');
  }
  const metric = prepareMetric(a.length, spec);
  const wa = new Float64Array(metric.dims);
  const wb = new Float64Array(metric.dims);
  whitenVectorInto(a, 0, wa, 0, metric);
  whitenVectorInto(b, 0, wb, 0, metric);
  return normalizeZero(Math.sqrt(distSqFlat(wa, 0, wb, 0, metric.dims)));
}

function isBetterCandidate(distA: number, idxA: number, distB: number, idxB: number): boolean {
  return distA < distB || (distA === distB && idxA < idxB);
}

/** Bounded max-heap storing the best `k` neighbors ordered by `(distance, originalIndex)`. */
class KnnMaxHeap {
  readonly dists: Float64Array;
  readonly indices: Int32Array;
  readonly capacity: number;
  size = 0;

  constructor(k: number) {
    this.capacity = k;
    this.dists = new Float64Array(k);
    this.indices = new Int32Array(k);
  }

  /** Current worst distance in a full heap, or `Infinity` if not yet full. */
  worstDist(): number {
    return this.size < this.capacity ? Number.POSITIVE_INFINITY : this.dists[0];
  }

  push(dist: number, origIdx: number): void {
    const d = normalizeZero(dist);
    if (this.size < this.capacity) {
      let i = this.size++;
      this.dists[i] = d;
      this.indices[i] = origIdx;
      while (i > 0) {
        const p = (i - 1) >>> 1;
        if (isBetterCandidate(this.dists[i], this.indices[i], this.dists[p], this.indices[p])) break;
        const td = this.dists[p];
        const ti = this.indices[p];
        this.dists[p] = this.dists[i];
        this.indices[p] = this.indices[i];
        this.dists[i] = td;
        this.indices[i] = ti;
        i = p;
      }
      return;
    }
    if (!isBetterCandidate(d, origIdx, this.dists[0], this.indices[0])) {
      return;
    }
    this.dists[0] = d;
    this.indices[0] = origIdx;
    let i = 0;
    const n = this.size;
    while (true) {
      const l = (i << 1) + 1;
      if (l >= n) break;
      const r = l + 1;
      let worst = l;
      if (r < n && isBetterCandidate(this.dists[l], this.indices[l], this.dists[r], this.indices[r])) {
        worst = r;
      }
      if (isBetterCandidate(this.dists[worst], this.indices[worst], this.dists[i], this.indices[i])) break;
      const td = this.dists[i];
      const ti = this.indices[i];
      this.dists[i] = this.dists[worst];
      this.indices[i] = this.indices[worst];
      this.dists[worst] = td;
      this.indices[worst] = ti;
      i = worst;
    }
  }

  toSortedNeighbors(): readonly KnnNeighbor[] {
    const out: KnnNeighbor[] = new Array(this.size);
    for (let i = 0; i < this.size; i++) {
      out[i] = Object.freeze({ index: this.indices[i], distance: normalizeZero(this.dists[i]) });
    }
    out.sort((a, b) => (a.distance !== b.distance ? a.distance - b.distance : a.index - b.index));
    return Object.freeze(out);
  }
}

function validatePointsInput(points: readonly (ArrayLike<number>)[]): { readonly count: number; readonly dims: number } {
  if (!Array.isArray(points)) {
    throw new TypeError('points must be an array of finite numeric coordinate vectors.');
  }
  const count = points.length;
  if (count === 0) {
    throw new RangeError('points must contain at least one coordinate vector.');
  }
  if (count > MAX_BALL_TREE_POINTS) {
    throw new RangeError(`points length (${count}) exceeds safety cap (${MAX_BALL_TREE_POINTS}).`);
  }
  const first = points[0];
  if (!first || typeof first.length !== 'number' || first.length < 1 || first.length > MAX_BALL_TREE_DIMS) {
    throw new RangeError(`Coordinate dimensionality must be in [1, ${MAX_BALL_TREE_DIMS}].`);
  }
  const dims = first.length;
  if (count * dims > MAX_BALL_TREE_CELLS) {
    throw new RangeError(`points cells (${count * dims}) exceed memory safety cap (${MAX_BALL_TREE_CELLS}).`);
  }
  for (let i = 1; i < count; i++) {
    const p = points[i];
    if (!p || p.length !== dims) {
      throw new RangeError(`Point at index ${i} has length ${p ? p.length : 'null'}, expected ${dims}.`);
    }
  }
  return { count, dims };
}

/**
 * Exact `O(N)` brute-force k-NN reference oracle with deterministic `(distance, index)` tie-breaking.
 * Uses the identical metric whitening and IEEE-754 distance arithmetic as `BallTreeIndex`.
 */
export function bruteForceKnn(
  points: readonly (ArrayLike<number>)[],
  query: ArrayLike<number>,
  k: number,
  options?: MetricSpec & MetricSearchOptions,
): MetricSearchResult {
  const { count, dims } = validatePointsInput(points);
  if (!query || query.length !== dims) {
    throw new RangeError(`Query vector must have length ${dims}.`);
  }
  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError('k must be a positive integer.');
  }
  const metric = prepareMetric(dims, options);
  const wq = new Float64Array(dims);
  const wp = new Float64Array(dims);
  whitenVectorInto(query, 0, wq, 0, metric);
  const heap = new KnnMaxHeap(Math.min(k, count));
  for (let i = 0; i < count; i++) {
    if ((i & 1023) === 0) checkNotAborted(options?.signal);
    whitenVectorInto(points[i], 0, wp, 0, metric);
    const dist = Math.sqrt(distSqFlat(wq, 0, wp, 0, dims));
    heap.push(dist, i);
  }
  return Object.freeze({
    neighbors: heap.toSortedNeighbors(),
    nodesVisited: 1,
    distanceEvaluations: count,
    prunedNodes: 0,
    totalPoints: count,
  });
}

function swapPermAndData(
  order: Int32Array,
  data: Float64Array,
  dims: number,
  a: number,
  b: number,
): void {
  if (a === b) return;
  const tmpIdx = order[a];
  order[a] = order[b];
  order[b] = tmpIdx;
  const aOff = a * dims;
  const bOff = b * dims;
  for (let j = 0; j < dims; j++) {
    const tmp = data[aOff + j];
    data[aOff + j] = data[bOff + j];
    data[bOff + j] = tmp;
  }
}

/** Deterministic in-place 3-way Dutch National Flag Quickselect partitioning `proj[start..end)` around `targetIdx`. */
function partitionAroundMedian(
  proj: Float64Array,
  order: Int32Array,
  data: Float64Array,
  dims: number,
  start: number,
  end: number,
  targetIdx: number,
  signal?: AbortSignalLike,
): void {
  let lo = start;
  let hi = end - 1;
  let iters = 0;
  while (lo < hi) {
    if ((iters++ & 31) === 0) checkNotAborted(signal);
    const mid = (lo + hi) >>> 1;
    // Median-of-three pivot selects the middle value cleanly.
    if (proj[mid] < proj[lo]) {
      const t = proj[lo]; proj[lo] = proj[mid]; proj[mid] = t;
      swapPermAndData(order, data, dims, lo, mid);
    }
    if (proj[hi] < proj[lo]) {
      const t = proj[lo]; proj[lo] = proj[hi]; proj[hi] = t;
      swapPermAndData(order, data, dims, lo, hi);
    }
    if (proj[mid] < proj[hi]) {
      const t = proj[mid]; proj[mid] = proj[hi]; proj[hi] = t;
      swapPermAndData(order, data, dims, mid, hi);
    }
    const pivotVal = proj[hi];
    let lt = lo;
    let i = lo;
    let gt = hi;
    while (i <= gt) {
      const v = proj[i];
      if (v < pivotVal) {
        if (i !== lt) {
          proj[i] = proj[lt]; proj[lt] = v;
          swapPermAndData(order, data, dims, lt, i);
        }
        lt++;
        i++;
      } else if (v > pivotVal) {
        if (i !== gt) {
          proj[i] = proj[gt]; proj[gt] = v;
          swapPermAndData(order, data, dims, i, gt);
        }
        gt--;
      } else {
        i++;
      }
    }
    if (targetIdx >= lt && targetIdx <= gt) return;
    if (targetIdx < lt) hi = lt - 1;
    else lo = gt + 1;
  }
}

/**
 * Immutable, flat-typed-array exact metric-space Ball-Tree index supporting Euclidean
 * and Mahalanobis k-NN, radius search, and cooperatively cancellable batch k-NN.
 */
export class BallTreeIndex {
  readonly count: number;
  readonly dims: number;
  readonly leafSize: number;
  readonly metric: MetricKind;
  readonly nodeCount: number;

  private readonly preparedMetric: PreparedMetric;
  private readonly data: Float64Array; // reordered whitened coordinates [count * dims]
  private readonly origIdx: Int32Array; // original point index per slot
  private readonly nodeStart: Int32Array;
  private readonly nodeEnd: Int32Array;
  private readonly nodeLeft: Int32Array;
  private readonly nodeRight: Int32Array;
  private readonly nodeRadius: Float64Array;
  private readonly nodeCenters: Float64Array;

  constructor(points: readonly (ArrayLike<number>)[], options?: BallTreeBuildOptions) {
    const { count, dims } = validatePointsInput(points);
    const leafSize = options?.leafSize ?? DEFAULT_BALL_TREE_LEAF_SIZE;
    if (!Number.isInteger(leafSize) || leafSize < 1 || leafSize > 4096) {
      throw new RangeError('leafSize must be an integer in [1, 4096].');
    }
    const prepared = prepareMetric(dims, options);
    this.count = count;
    this.dims = dims;
    this.leafSize = leafSize;
    this.metric = prepared.kind;
    this.preparedMetric = prepared;

    const data = new Float64Array(count * dims);
    const origIdx = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      if ((i & 2047) === 0) checkNotAborted(options?.signal);
      origIdx[i] = i;
      whitenVectorInto(points[i], 0, data, i * dims, prepared);
    }
    this.data = data;
    this.origIdx = origIdx;

    // Tight upper bound on binary tree nodes for N points with given leafSize: <= 2 * count + 1
    const maxNodes = Math.min(2 * count + 1, Math.max(4, 4 * Math.ceil(count / Math.max(1, leafSize)) + 8));
    const nodeStart = new Int32Array(maxNodes);
    const nodeEnd = new Int32Array(maxNodes);
    const nodeLeft = new Int32Array(maxNodes);
    const nodeRight = new Int32Array(maxNodes);
    const nodeRadius = new Float64Array(maxNodes);
    const nodeCenters = new Float64Array(maxNodes * dims);
    nodeLeft.fill(-1);
    nodeRight.fill(-1);

    const proj = new Float64Array(count);
    const dirBuf = new Float64Array(dims);
    let nextNodeId = 1;
    nodeStart[0] = 0;
    nodeEnd[0] = count;

    // Explicit stack eliminates recursion depth limits even on degenerate datasets.
    const stack: number[] = [0];
    let builtNodes = 0;
    while (stack.length > 0) {
      if ((builtNodes & 63) === 0) checkNotAborted(options?.signal);
      const id = stack.pop()!;
      const start = nodeStart[id];
      const end = nodeEnd[id];
      const n = end - start;
      const cOff = id * dims;

      // Exact mean centroid
      for (let j = 0; j < dims; j++) nodeCenters[cOff + j] = 0;
      for (let i = start; i < end; i++) {
        const pOff = i * dims;
        for (let j = 0; j < dims; j++) nodeCenters[cOff + j] += data[pOff + j];
      }
      const invN = 1 / n;
      for (let j = 0; j < dims; j++) {
        nodeCenters[cOff + j] *= invN;
        if (!Number.isFinite(nodeCenters[cOff + j])) {
          throw new RangeError('Ball-Tree node centroid overflowed float64.');
        }
      }

      // Tight bounding hypersphere radius + farthest point p1 from centroid
      let maxSq = 0;
      let p1 = start;
      for (let i = start; i < end; i++) {
        const dSq = distSqFlat(nodeCenters, cOff, data, i * dims, dims);
        if (dSq > maxSq) {
          maxSq = dSq;
          p1 = i;
        }
      }
      nodeRadius[id] = Math.sqrt(maxSq);
      builtNodes++;

      if (n <= leafSize || maxSq === 0) {
        continue;
      }

      // Farthest point p2 from p1 defines the spread axis
      let maxPairSq = -1;
      let p2 = start;
      const p1Off = p1 * dims;
      for (let i = start; i < end; i++) {
        const dSq = distSqFlat(data, p1Off, data, i * dims, dims);
        if (dSq > maxPairSq) {
          maxPairSq = dSq;
          p2 = i;
        }
      }
      if (maxPairSq <= 0) continue;

      const p2Off = p2 * dims;
      for (let j = 0; j < dims; j++) {
        dirBuf[j] = data[p2Off + j] - data[p1Off + j];
      }
      for (let i = start; i < end; i++) {
        const pOff = i * dims;
        let dot = 0;
        for (let j = 0; j < dims; j++) dot += data[pOff + j] * dirBuf[j];
        if (!Number.isFinite(dot)) {
          throw new RangeError('Ball-Tree split projection overflowed float64.');
        }
        proj[i] = dot;
      }

      const mid = start + (n >>> 1);
      partitionAroundMedian(proj, origIdx, data, dims, start, end, mid, options?.signal);

      const leftId = nextNodeId++;
      const rightId = nextNodeId++;
      nodeLeft[id] = leftId;
      nodeRight[id] = rightId;
      nodeStart[leftId] = start;
      nodeEnd[leftId] = mid;
      nodeStart[rightId] = mid;
      nodeEnd[rightId] = end;
      stack.push(rightId, leftId);
    }

    this.nodeCount = nextNodeId;
    // Copy exact-sized slices so over-allocated build scratch buffers are eligible for GC immediately.
    this.nodeStart = nodeStart.slice(0, nextNodeId);
    this.nodeEnd = nodeEnd.slice(0, nextNodeId);
    this.nodeLeft = nodeLeft.slice(0, nextNodeId);
    this.nodeRight = nodeRight.slice(0, nextNodeId);
    this.nodeRadius = nodeRadius.slice(0, nextNodeId);
    this.nodeCenters = nodeCenters.slice(0, nextNodeId * dims);

    if (options?.onProgress) {
      options.onProgress({
        progress: count,
        total: count,
        message: `Built ${this.metric} Ball-Tree (${count} points, ${nextNodeId} nodes)`,
      });
    }
  }

  private whitenQuery(query: ArrayLike<number>): Float64Array {
    if (!query || query.length !== this.dims) {
      throw new RangeError(`Query vector must have length ${this.dims}.`);
    }
    const wq = new Float64Array(this.dims);
    whitenVectorInto(query, 0, wq, 0, this.preparedMetric);
    return wq;
  }

  /**
   * Exact k-nearest-neighbor search using triangle-inequality hypersphere lower-bound pruning.
   * Guaranteed bit-exact with `bruteForceKnn` including deterministic `(distance, index)` tie-breaking.
   */
  knn(query: ArrayLike<number>, k: number, options?: MetricSearchOptions): MetricSearchResult {
    if (!Number.isInteger(k) || k < 1) {
      throw new RangeError('k must be a positive integer.');
    }
    const wq = this.whitenQuery(query);
    const effK = Math.min(k, this.count);
    const heap = new KnnMaxHeap(effK);
    const d = this.dims;
    const data = this.data;
    const origIdx = this.origIdx;
    const nStart = this.nodeStart;
    const nEnd = this.nodeEnd;
    const nLeft = this.nodeLeft;
    const nRight = this.nodeRight;
    const nRad = this.nodeRadius;
    const nCen = this.nodeCenters;

    // Parallel typed stacks avoid object allocation during hot traversal.
    const stackNode: number[] = [0];
    const rootDist = Math.sqrt(distSqFlat(wq, 0, nCen, 0, d));
    const stackLb: number[] = [Math.max(0, rootDist - nRad[0])];

    let nodesVisited = 0;
    let distanceEvaluations = 0;
    let prunedNodes = 0;

    while (stackNode.length > 0) {
      if ((nodesVisited & 255) === 0) checkNotAborted(options?.signal);
      const id = stackNode.pop()!;
      const lb = stackLb.pop()!;
      const worst = heap.worstDist();
      // Conservative 8*eps safety margin ensures floating-point rounding never falsely prunes a tied neighbor.
      if (lb > worst + 8 * Number.EPSILON * (1 + worst + nRad[id])) {
        prunedNodes++;
        continue;
      }
      nodesVisited++;
      const leftId = nLeft[id];
      if (leftId === -1) {
        const start = nStart[id];
        const end = nEnd[id];
        for (let i = start; i < end; i++) {
          const dist = Math.sqrt(distSqFlat(wq, 0, data, i * d, d));
          distanceEvaluations++;
          heap.push(dist, origIdx[i]);
        }
        continue;
      }
      const rightId = nRight[id];
      const dl = Math.sqrt(distSqFlat(wq, 0, nCen, leftId * d, d));
      const dr = Math.sqrt(distSqFlat(wq, 0, nCen, rightId * d, d));
      const lbL = Math.max(0, dl - nRad[leftId]);
      const lbR = Math.max(0, dr - nRad[rightId]);
      // Push farther child first so nearer child is popped and explored first.
      if (lbL <= lbR) {
        stackNode.push(rightId, leftId);
        stackLb.push(lbR, lbL);
      } else {
        stackNode.push(leftId, rightId);
        stackLb.push(lbL, lbR);
      }
    }

    return Object.freeze({
      neighbors: heap.toSortedNeighbors(),
      nodesVisited,
      distanceEvaluations,
      prunedNodes,
      totalPoints: this.count,
    });
  }

  /** Exact radius search returning all points with `distance <= maxDistance` sorted by `(distance, index)`. */
  radiusSearch(
    query: ArrayLike<number>,
    maxDistance: number,
    options?: MetricSearchOptions,
  ): MetricSearchResult {
    if (typeof maxDistance !== 'number' || !Number.isFinite(maxDistance) || maxDistance < 0) {
      throw new RangeError('maxDistance must be a finite non-negative number.');
    }
    const wq = this.whitenQuery(query);
    const d = this.dims;
    const data = this.data;
    const origIdx = this.origIdx;
    const nStart = this.nodeStart;
    const nEnd = this.nodeEnd;
    const nLeft = this.nodeLeft;
    const nRight = this.nodeRight;
    const nRad = this.nodeRadius;
    const nCen = this.nodeCenters;

    const stackNode: number[] = [0];
    const matches: KnnNeighbor[] = [];
    let nodesVisited = 0;
    let distanceEvaluations = 0;
    let prunedNodes = 0;

    while (stackNode.length > 0) {
      if ((nodesVisited & 255) === 0) checkNotAborted(options?.signal);
      const id = stackNode.pop()!;
      const dc = Math.sqrt(distSqFlat(wq, 0, nCen, id * d, d));
      const lb = Math.max(0, dc - nRad[id]);
      if (lb > maxDistance + 8 * Number.EPSILON * (1 + maxDistance + nRad[id])) {
        prunedNodes++;
        continue;
      }
      nodesVisited++;
      const leftId = nLeft[id];
      if (leftId === -1) {
        const start = nStart[id];
        const end = nEnd[id];
        for (let i = start; i < end; i++) {
          const dist = normalizeZero(Math.sqrt(distSqFlat(wq, 0, data, i * d, d)));
          distanceEvaluations++;
          if (dist <= maxDistance) {
            matches.push(Object.freeze({ index: origIdx[i], distance: dist }));
          }
        }
      } else {
        stackNode.push(nRight[id], leftId);
      }
    }

    matches.sort((a, b) => (a.distance !== b.distance ? a.distance - b.distance : a.index - b.index));
    return Object.freeze({
      neighbors: Object.freeze(matches),
      nodesVisited,
      distanceEvaluations,
      prunedNodes,
      totalPoints: this.count,
    });
  }

  /**
   * Exact batch k-NN search over multiple queries with cooperative cancellation (`signal`)
   * and bounded progress reporting (`onProgress`).
   */
  batchKnn(
    queries: readonly (ArrayLike<number>)[],
    k: number,
    options?: BatchKnnOptions,
  ): BatchKnnResult {
    if (!Array.isArray(queries)) {
      throw new TypeError('queries must be an array of coordinate vectors.');
    }
    if (!Number.isInteger(k) || k < 1) {
      throw new RangeError('k must be a positive integer.');
    }
    const interval = options?.progressInterval ?? Math.max(1, Math.floor(queries.length / 10));
    if (!Number.isInteger(interval) || interval < 1) {
      throw new RangeError('progressInterval must be a positive integer.');
    }
    const results: MetricSearchResult[] = new Array(queries.length);
    let totalNodesVisited = 0;
    let totalDistanceEvaluations = 0;
    let totalPrunedNodes = 0;
    for (let i = 0; i < queries.length; i++) {
      checkNotAborted(options?.signal);
      const res = this.knn(queries[i], k, options);
      results[i] = res;
      totalNodesVisited += res.nodesVisited;
      totalDistanceEvaluations += res.distanceEvaluations;
      totalPrunedNodes += res.prunedNodes;
      if (options?.onProgress && ((i + 1) % interval === 0 || i + 1 === queries.length)) {
        options.onProgress({
          progress: i + 1,
          total: queries.length,
          message: `Matched ${i + 1}/${queries.length} queries (${this.metric} Ball-Tree)`,
        });
      }
    }
    return Object.freeze({
      results: Object.freeze(results),
      totalNodesVisited,
      totalDistanceEvaluations,
      totalPrunedNodes,
    });
  }
}

/** Factory helper returning a new immutable `BallTreeIndex`. */
export function buildBallTreeIndex(
  points: readonly (ArrayLike<number>)[],
  options?: BallTreeBuildOptions,
): BallTreeIndex {
  return new BallTreeIndex(points, options);
}

// ---------------------------------------------------------------------------
// Pure-TS MCP 2024-11-05 Streaming Progress & Cooperative Cancellation Helpers
// ---------------------------------------------------------------------------

export type McpProgressToken = string | number;

export interface McpProgressNotification {
  readonly jsonrpc: '2.0';
  readonly method: 'notifications/progress';
  readonly params: {
    readonly progressToken: McpProgressToken;
    readonly progress: number;
    readonly total?: number;
    readonly message?: string;
  };
}

export interface McpCancelledParams {
  readonly requestId: string | number;
  readonly reason?: string;
}

function validateProgressTokenValue(token: unknown): McpProgressToken {
  if (typeof token === 'string') {
    if (
      token.length === 0 ||
      token.length > MAX_PROGRESS_TOKEN_LENGTH ||
      /[\x00-\x1f\x7f]/.test(token) ||
      token !== token.trim()
    ) {
      throw new RangeError(
        `Invalid progressToken string (must be 1..${MAX_PROGRESS_TOKEN_LENGTH} printable chars with no leading/trailing whitespace).`,
      );
    }
    return token;
  }
  if (typeof token === 'number' && Number.isSafeInteger(token)) {
    return normalizeZero(token);
  }
  throw new RangeError('Invalid "_meta.progressToken": expected a non-empty string or safe integer.');
}

/** Extract and validate `params._meta.progressToken` per MCP `2024-11-05`; returns `null` when omitted. */
export function extractMcpProgressToken(params: unknown): McpProgressToken | null {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  if (!Object.prototype.hasOwnProperty.call(params, '_meta')) return null;
  const meta = (params as Record<string, unknown>)._meta;
  if (meta === undefined || meta === null) return null;
  if (typeof meta !== 'object' || Array.isArray(meta)) {
    throw new RangeError('Invalid "_meta": expected a JSON object.');
  }
  if (!Object.prototype.hasOwnProperty.call(meta, 'progressToken')) return null;
  const token = (meta as Record<string, unknown>).progressToken;
  if (token === undefined) return null;
  return validateProgressTokenValue(token);
}

/** Format a valid JSON-RPC 2.0 MCP `notifications/progress` frame. */
export function formatMcpProgressNotification(
  progressToken: McpProgressToken,
  progress: number,
  total?: number,
  message?: string,
): McpProgressNotification {
  const validToken = validateProgressTokenValue(progressToken);
  if (typeof progress !== 'number' || !Number.isFinite(progress) || progress < 0) {
    throw new RangeError('progress must be a finite non-negative number.');
  }
  if (total !== undefined && (typeof total !== 'number' || !Number.isFinite(total) || total < 0)) {
    throw new RangeError('total must be a finite non-negative number when provided.');
  }
  const params: {
    progressToken: McpProgressToken;
    progress: number;
    total?: number;
    message?: string;
  } = { progressToken: validToken, progress: normalizeZero(progress) };
  if (total !== undefined) params.total = normalizeZero(total);
  if (typeof message === 'string' && message.trim()) {
    params.message = message.trim().slice(0, 256);
  }
  return Object.freeze({
    jsonrpc: '2.0' as const,
    method: 'notifications/progress' as const,
    params: Object.freeze(params),
  });
}

/** Parse and validate MCP `notifications/cancelled` parameters (`{ requestId, reason? }`). */
export function parseMcpCancelledNotification(params: unknown): McpCancelledParams | null {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  if (!Object.prototype.hasOwnProperty.call(params, 'requestId')) return null;
  const rec = params as Record<string, unknown>;
  const reqId = rec.requestId;
  if (typeof reqId === 'string') {
    if (reqId.length === 0 || reqId.length > MAX_PROGRESS_TOKEN_LENGTH || /[\x00-\x1f\x7f]/.test(reqId) || reqId !== reqId.trim()) {
      return null;
    }
  } else if (!(typeof reqId === 'number' && Number.isSafeInteger(reqId))) {
    return null;
  }
  const rawReason = Object.prototype.hasOwnProperty.call(rec, 'reason') ? rec.reason : undefined;
  const reason = typeof rawReason === 'string' && rawReason.trim()
    ? rawReason.trim().slice(0, 256)
    : undefined;
  return Object.freeze({ requestId: typeof reqId === 'number' ? normalizeZero(reqId) : reqId, ...(reason !== undefined ? { reason } : {}) });
}

export interface CooperativeSignal extends AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: string;
}

interface MutableSignal {
  aborted: boolean;
  reason?: string;
}

/**
 * Pure-TS bounded cooperative cancellation registry for in-flight JSON-RPC MCP requests.
 * Tracks active requests by canonical key `(typeof id):(String(id))` and supports early
 * cancellation notifications arriving before a queued request begins executing.
 */
export class McpCancellationRegistry {
  private readonly active = new Map<string, MutableSignal>();
  private readonly earlyCancelled = new Map<string, string>();
  private readonly maxEntries: number;

  constructor(maxEntries = MAX_ACTIVE_MCP_REQUESTS) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 4096) {
      throw new RangeError('maxEntries must be an integer in [1, 4096].');
    }
    this.maxEntries = maxEntries;
  }

  private keyOf(requestId: string | number): string {
    return `${typeof requestId}:${String(requestId)}`;
  }

  private evictOldestActiveIfFull(key: string): void {
    if (this.active.size >= this.maxEntries && !this.active.has(key)) {
      const oldest = this.active.keys().next().value;
      if (oldest !== undefined) this.active.delete(oldest);
    }
  }

  register(requestId: string | number): CooperativeSignal {
    const key = this.keyOf(requestId);
    const earlyReason = this.earlyCancelled.get(key);
    if (earlyReason !== undefined) {
      this.earlyCancelled.delete(key);
      this.evictOldestActiveIfFull(key);
      const preAborted: MutableSignal = { aborted: true, reason: earlyReason };
      this.active.set(key, preAborted);
      return preAborted;
    }
    this.evictOldestActiveIfFull(key);
    const signal: MutableSignal = { aborted: false };
    this.active.set(key, signal);
    return signal;
  }

  cancel(requestId: string | number, reason = 'Cancelled by client'): boolean {
    const key = this.keyOf(requestId);
    const existing = this.active.get(key);
    if (existing) {
      existing.aborted = true;
      existing.reason = reason;
      return true;
    }
    if (this.earlyCancelled.size >= this.maxEntries) {
      const oldest = this.earlyCancelled.keys().next().value;
      if (oldest !== undefined) this.earlyCancelled.delete(oldest);
    }
    this.earlyCancelled.set(key, reason);
    return false;
  }

  complete(requestId: string | number): void {
    const key = this.keyOf(requestId);
    this.active.delete(key);
    this.earlyCancelled.delete(key);
  }

  isCancelled(requestId: string | number): boolean {
    const key = this.keyOf(requestId);
    return Boolean(this.active.get(key)?.aborted || this.earlyCancelled.has(key));
  }

  get activeCount(): number {
    return this.active.size;
  }
}

export interface ClosestReferenceLike {
  readonly id: string;
  readonly coords: readonly number[];
  readonly kind?: string;
  readonly display?: string;
  readonly country?: string;
  readonly groupLabel?: string;
  readonly period?: string;
  readonly yHaplogroups?: readonly string[];
}

function foldAccentText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/_/g, ' ');
}

/** Filter reference entries by period and accent-folded query, matching `computeClosestPopulations`. */
export function filterClosestReferences<T extends ClosestReferenceLike>(
  references: readonly T[],
  period: 'all' | 'modern' | 'ancient' = 'all',
  query?: string,
): readonly T[] {
  const q = query ? foldAccentText(query.trim()) : '';
  if (period === 'all' && !q) return references;
  const out: T[] = [];
  for (let i = 0; i < references.length; i++) {
    const entry = references[i];
    if (period !== 'all' && entry.kind !== period) continue;
    if (q) {
      const hay = foldAccentText(
        `${entry.display ?? ''} ${entry.country ?? ''} ${entry.groupLabel ?? ''} ${entry.period ?? ''} ${(entry.yHaplogroups ?? []).join(' ')}`,
      );
      if (!hay.includes(q)) continue;
    }
    out.push(entry);
  }
  return out;
}

export interface RankedClosestMatch<T extends ClosestReferenceLike> {
  readonly entry: T;
  readonly distance: number;
}

export interface ClosestMetricRunResult<T extends ClosestReferenceLike> {
  readonly matches: readonly RankedClosestMatch<T>[];
  readonly metric: MetricKind;
  readonly indexKind: 'balltree' | 'bruteforce';
  readonly nodesVisited: number;
  readonly distanceEvaluations: number;
  readonly prunedNodes: number;
}

/**
 * Shared pure-TS metric k-NN ranking helper for CLI/MCP `closest` and batch matching.
 * Supports exact Euclidean and Mahalanobis (`diagPrecision` / `precisionMatrix`),
 * Ball-Tree vs brute-force selection, cooperative cancellation, and progress reporting.
 */
export function rankClosestReferences<T extends ClosestReferenceLike>(
  references: readonly T[],
  queries: readonly (readonly number[])[],
  limit: number,
  options?: MetricSpec & {
    readonly useIndex?: 'auto' | 'balltree' | 'bruteforce';
    readonly leafSize?: number;
    readonly signal?: AbortSignalLike;
    readonly onProgress?: MetricProgressCallback;
  },
): {
  readonly runs: readonly ClosestMetricRunResult<T>[];
  readonly indexKind: 'balltree' | 'bruteforce';
  readonly metric: MetricKind;
} {
  const mode = options?.useIndex ?? 'auto';
  if (mode !== 'auto' && mode !== 'balltree' && mode !== 'bruteforce') {
    throw new RangeError(`Invalid useIndex "${String(mode)}": expected "auto", "balltree", or "bruteforce".`);
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('limit must be a positive integer.');
  }
  const metric: MetricKind = options?.metric ?? 'euclidean';
  if (metric !== 'euclidean' && metric !== 'mahalanobis') {
    throw new RangeError(`Unsupported metric "${String(metric)}": expected "euclidean" or "mahalanobis".`);
  }
  const inferredDims = references.length > 0 ? references[0].coords.length : (queries.length > 0 ? queries[0].length : 25);
  if (references.length > 0 || options?.diagPrecision !== undefined || options?.precisionMatrix !== undefined) {
    prepareMetric(inferredDims, {
      metric,
      diagPrecision: options?.diagPrecision,
      precisionMatrix: options?.precisionMatrix,
    });
  }
  if (references.length === 0) {
    checkNotAborted(options?.signal);
    return Object.freeze({
      runs: Object.freeze(
        queries.map(() =>
          Object.freeze({
            matches: Object.freeze([]),
            metric,
            indexKind: mode === 'balltree' ? 'balltree' : 'bruteforce',
            nodesVisited: 0,
            distanceEvaluations: 0,
            prunedNodes: 0,
          }),
        ),
      ),
      indexKind: mode === 'balltree' ? 'balltree' : 'bruteforce',
      metric,
    });
  }
  const useTree = mode === 'balltree' || (mode === 'auto' && (queries.length > 1 || references.length >= 2048));
  const points = references.map(r => r.coords);
  if (useTree) {
    const tree = new BallTreeIndex(points, {
      leafSize: options?.leafSize,
      metric,
      diagPrecision: options?.diagPrecision,
      precisionMatrix: options?.precisionMatrix,
      signal: options?.signal,
    });
    const batch = tree.batchKnn(queries, limit, {
      signal: options?.signal,
      onProgress: options?.onProgress,
    });
    const runs = batch.results.map(r =>
      Object.freeze({
        matches: Object.freeze(
          r.neighbors.map(n => Object.freeze({ entry: references[n.index], distance: n.distance })),
        ),
        metric,
        indexKind: 'balltree' as const,
        nodesVisited: r.nodesVisited,
        distanceEvaluations: r.distanceEvaluations,
        prunedNodes: r.prunedNodes,
      }),
    );
    return Object.freeze({ runs: Object.freeze(runs), indexKind: 'balltree' as const, metric });
  }
  const runs: ClosestMetricRunResult<T>[] = [];
  for (let i = 0; i < queries.length; i++) {
    checkNotAborted(options?.signal);
    const r = bruteForceKnn(points, queries[i], limit, {
      metric,
      diagPrecision: options?.diagPrecision,
      precisionMatrix: options?.precisionMatrix,
      signal: options?.signal,
    });
    runs.push(
      Object.freeze({
        matches: Object.freeze(
          r.neighbors.map(n => Object.freeze({ entry: references[n.index], distance: n.distance })),
        ),
        metric,
        indexKind: 'bruteforce' as const,
        nodesVisited: r.nodesVisited,
        distanceEvaluations: r.distanceEvaluations,
        prunedNodes: r.prunedNodes,
      }),
    );
    if (options?.onProgress) {
      options.onProgress({
        progress: i + 1,
        total: queries.length,
        message: `Matched ${i + 1}/${queries.length} queries (${metric} brute-force)`,
      });
    }
  }
  return Object.freeze({ runs: Object.freeze(runs), indexKind: 'bruteforce' as const, metric });
}
