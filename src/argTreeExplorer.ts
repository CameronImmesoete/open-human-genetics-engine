/**
 * Deterministic Hudson (1983) coalescent-with-recombination ARG and succinct tskit-style
 * edge-table explorer (`./arg-tree-explorer`, N14-GEN-01).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * strictly lazy (`0 B` eager root First-Load JS), deep-frozen outputs, `-0`-normalized.
 */

import type { CitationRecord } from './types.js';

export interface ArgSimulationParams {
  readonly n: number;
  readonly lengthBp: number;
  readonly rho: number;
  readonly seed: number;
}

export interface ArgEdgeRecord {
  readonly left: number;
  readonly right: number;
  readonly parent: number;
  readonly child: number;
}

export interface ArgLocalTreeSummary {
  readonly index: number;
  readonly left: number;
  readonly right: number;
  readonly root: number;
  readonly tmrca: number;
  readonly totalBranchLength: number;
  readonly topologyChangedFromPrev: boolean;
  readonly newick: string;
}

export interface ArgSimulationResult {
  readonly n: number;
  readonly lengthBp: number;
  readonly rho: number;
  readonly seed: number;
  readonly nodeCount: number;
  readonly nodeTimes: readonly number[];
  readonly coalescentEvents: number;
  readonly recombinationEvents: number;
  readonly numLocalTrees: number;
  readonly sprTransitionCount: number;
  readonly succinctEdgeCount: number;
  readonly explicitEdgeCount: number;
  readonly edgeCompressionRatio: number;
  readonly succinctTableBytes: number;
  readonly explicitNewickBytes: number;
  readonly firstTreeNewick: string;
  readonly meanTmrca: number;
  readonly minTmrca: number;
  readonly maxTmrca: number;
  readonly expectedMeanTmrca: number;
  readonly expectedAncestralBreakpoints: number;
  readonly edges: readonly ArgEdgeRecord[];
  readonly localTrees: readonly ArgLocalTreeSummary[];
}

function zeroNorm(v: number): number {
  return v === 0 ? 0 : v;
}

function deepFreeze<T>(v: T): Readonly<T> {
  if (v === null || typeof v !== 'object') return v;
  if (!Object.isFrozen(v)) Object.freeze(v);
  for (const k of Reflect.ownKeys(v as object)) {
    const ch = (v as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return v;
}

function utf8Bytes(s: string): number {
  let b = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) b += 1;
    else if (c < 0x800) b += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      b += 4;
      i += 1;
    } else b += 3;
  }
  return b;
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const ARG_TREE_EXPLORER_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.jeffery2026tskit = cit('jeffery2026tskit', 'Jeffery, B., Wong, Y., Thornton, K., Tsambos, G., et al.', 2026, 'Population-scale ancestral recombination graphs with tskit 1.0', 'Nature Methods', '10.1038/s41592-026-03325-1');
  rec.deng2025genealogies = cit('deng2025genealogies', 'Deng, Y., Nielsen, R., & Song, Y. S.', 2025, 'Robust and accurate Bayesian inference of genome-wide genealogies for hundreds of genomes', 'Nature Genetics', '10.1038/s41588-025-02317-9');
  rec.baumdicker2022msprime = cit('baumdicker2022msprime', 'Baumdicker, F., Bisschop, G., Goldstein, D., Gower, G., et al.', 2022, 'Efficient ancestry and mutation simulation with msprime 1.0', 'Genetics', '10.1093/genetics/iyab229');
  rec.kelleher2016coalescent = cit('kelleher2016coalescent', 'Kelleher, J., Etheridge, A. M., & McVean, G.', 2016, 'Efficient Coalescent Simulation and Genealogical Analysis for Large Sample Sizes', 'PLOS Computational Biology', '10.1371/journal.pcbi.1004842');
  rec.hudson1983recombination = cit('hudson1983recombination', 'Hudson, R. R.', 1983, 'Properties of a neutral allele model with intragenic recombination', 'Theoretical Population Biology 23(2):183-201', '10.1016/0040-5809(83)90013-8');
  return Object.freeze(rec);
})();

export const ARG_TREE_EXPLORER_GUARD = Object.freeze({
  educationalCoalescentModelOnly: true as const,
  clinicalClaimsPermitted: false as const,
  maxSampleHaplotypes: 12 as const,
  dataAsOf: '2026-12-19',
});

export function createMulberry32(seed: number): () => number {
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`seed must be uint32 in [0, 4294967295] (got ${String(seed)})`);
  }
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state) >>> 0;
    t = ((t + (Math.imul(t ^ (t >>> 7), 61 | t) >>> 0)) ^ t) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Segment = [left: number, right: number, node: number, count: number];
type RawEdge = [left: number, right: number, parent: number, child: number];

export function simulateArgTreeSequence(params: ArgSimulationParams): Readonly<ArgSimulationResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new RangeError('params must be a non-null ArgSimulationParams object');
  }
  const { n, lengthBp, rho, seed } = params;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > 12) {
    throw new RangeError(`n must be an integer in [2, 12] (got ${String(n)})`);
  }
  if (typeof lengthBp !== 'number' || !Number.isInteger(lengthBp) || lengthBp < 100 || lengthBp > 10_000_000) {
    throw new RangeError(`lengthBp must be an integer in [100, 10000000] (got ${String(lengthBp)})`);
  }
  if (typeof rho !== 'number' || !Number.isFinite(rho) || rho < 0 || rho > 50) {
    throw new RangeError(`rho must be finite in [0, 50] (got ${String(rho)})`);
  }
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`seed must be uint32 in [0, 4294967295] (got ${String(seed)})`);
  }

  const rng = createMulberry32(seed);
  const nodeTimes: number[] = Array(n).fill(0);
  const rawEdges: RawEdge[] = [];
  const active: Segment[][] = Array.from({ length: n }, (_, i) => [[0, lengthBp, i, 1]]);
  let t = 0;
  let recombinationEvents = 0;
  let coalescentEvents = 0;
  let events = 0;

  while (active.length > 1) {
    if (++events > 20_000) throw new RangeError('ARG event cap exceeded');
    const k = active.length;
    const coalRate = (k * (k - 1)) / 2;
    let totalEligSpan = 0;
    const eligSpans = active.map(lin => {
      const span = Math.max(0, lin[lin.length - 1][1] - lin[0][0] - 1);
      totalEligSpan += span;
      return span;
    });
    const recRate = rho > 0 && totalEligSpan > 0 ? (rho / 2) * (totalEligSpan / (lengthBp - 1)) : 0;
    const totalRate = coalRate + recRate;
    t += -Math.log(1 - rng()) / totalRate;

    if (rng() * totalRate < coalRate) {
      coalescentEvents += 1;
      const i1 = Math.floor(rng() * k);
      let i2 = Math.floor(rng() * (k - 1));
      if (i2 >= i1) i2 += 1;
      const a = Math.min(i1, i2);
      const b = Math.max(i1, i2);
      const linA = active[a];
      const linB = active[b];
      const bpSet = new Set<number>();
      for (const s of linA) { bpSet.add(s[0]); bpSet.add(s[1]); }
      for (const s of linB) { bpSet.add(s[0]); bpSet.add(s[1]); }
      const bps = Array.from(bpSet).sort((x, y) => x - y);

      let pNode = -1;
      const merged: Segment[] = [];
      let pa = 0;
      let pb = 0;
      for (let idx = 0; idx < bps.length - 1; idx++) {
        const lBp = bps[idx];
        const rBp = bps[idx + 1];
        while (pa < linA.length && linA[pa][1] <= lBp) pa += 1;
        while (pb < linB.length && linB[pb][1] <= lBp) pb += 1;
        const segA = pa < linA.length && linA[pa][0] <= lBp && lBp < linA[pa][1] ? linA[pa] : null;
        const segB = pb < linB.length && linB[pb][0] <= lBp && lBp < linB[pb][1] ? linB[pb] : null;
        if (segA !== null && segB !== null) {
          if (pNode < 0) {
            pNode = nodeTimes.length;
            nodeTimes.push(zeroNorm(t));
          }
          rawEdges.push([lBp, rBp, pNode, segA[2]], [lBp, rBp, pNode, segB[2]]);
          if (segA[3] + segB[3] < n) merged.push([lBp, rBp, pNode, segA[3] + segB[3]]);
        } else if (segA !== null) {
          merged.push([lBp, rBp, segA[2], segA[3]]);
        } else if (segB !== null) {
          merged.push([lBp, rBp, segB[2], segB[3]]);
        }
      }

      const compact: Segment[] = [];
      for (const seg of merged) {
        const prev = compact[compact.length - 1];
        if (prev && prev[1] === seg[0] && prev[2] === seg[2] && prev[3] === seg[3]) {
          compact[compact.length - 1] = [prev[0], seg[1], prev[2], prev[3]];
        } else {
          compact.push(seg);
        }
      }
      active.splice(b, 1);
      active.splice(a, 1);
      if (compact.length > 0) active.push(compact);
    } else {
      recombinationEvents += 1;
      let target = Math.floor(rng() * totalEligSpan);
      let chosenIdx = 0;
      for (let idx = 0; idx < eligSpans.length; idx++) {
        if (target < eligSpans[idx]) { chosenIdx = idx; break; }
        target -= eligSpans[idx];
      }
      const lin = active[chosenIdx];
      const bp = lin[0][0] + 1 + target;
      const leftSegs: Segment[] = [];
      const rightSegs: Segment[] = [];
      for (const seg of lin) {
        if (seg[1] <= bp) leftSegs.push(seg);
        else if (seg[0] >= bp) rightSegs.push(seg);
        else {
          leftSegs.push([seg[0], bp, seg[2], seg[3]]);
          rightSegs.push([bp, seg[1], seg[2], seg[3]]);
        }
      }
      active[chosenIdx] = leftSegs;
      active.push(rightSegs);
    }
  }

  rawEdges.sort((x, y) => x[2] - y[2] || x[3] - y[3] || x[0] - y[0] || x[1] - y[1]);
  const succinctEdges: RawEdge[] = [];
  for (const e of rawEdges) {
    const prev = succinctEdges[succinctEdges.length - 1];
    if (prev && prev[2] === e[2] && prev[3] === e[3] && prev[1] === e[0]) {
      succinctEdges[succinctEdges.length - 1] = [prev[0], e[1], prev[2], prev[3]];
    } else {
      succinctEdges.push(e);
    }
  }
  succinctEdges.sort((x, y) => nodeTimes[x[2]] - nodeTimes[y[2]] || x[2] - y[2] || x[3] - y[3] || x[0] - y[0]);

  const treeBpSet = new Set<number>([0, lengthBp]);
  for (const e of succinctEdges) { treeBpSet.add(e[0]); treeBpSet.add(e[1]); }
  const treeBps = Array.from(treeBpSet).sort((x, y) => x - y);

  const localTrees: ArgLocalTreeSummary[] = [];
  let prevClades: string | null = null;
  let sprTransitionCount = 0;

  for (let j = 0; j < treeBps.length - 1; j++) {
    const lBp = treeBps[j];
    const rBp = treeBps[j + 1];
    const activeEdges = succinctEdges.filter(e => e[0] <= lBp && e[1] >= rBp);
    if (activeEdges.length !== 2 * n - 2) throw new RangeError('Local tree edge invariant violated');
    const children = new Map<number, number[]>();
    const parents = new Set<number>();
    let branchLen = 0;
    for (const e of activeEdges) {
      const arr = children.get(e[2]);
      if (arr) arr.push(e[3]); else children.set(e[2], [e[3]]);
      parents.add(e[2]);
      branchLen += nodeTimes[e[2]] - nodeTimes[e[3]];
    }
    let root = -1;
    let bestTime = -1;
    for (const p of parents) {
      if (nodeTimes[p] > bestTime) { bestTime = nodeTimes[p]; root = p; }
    }

    const memoMask = new Map<number, number>();
    const cladeMask = (u: number): number => {
      const hit = memoMask.get(u);
      if (hit !== undefined) return hit;
      let m = u < n ? 1 << u : 0;
      if (u >= n) for (const ch of children.get(u) ?? []) m |= cladeMask(ch);
      memoMask.set(u, m);
      return m;
    };
    const clades = Array.from(parents).map(cladeMask).sort((x, y) => x - y).join(',');
    const topologyChangedFromPrev = prevClades !== null && clades !== prevClades;
    if (topologyChangedFromPrev) sprTransitionCount += 1;
    prevClades = clades;

    const memoMin = new Map<number, number>();
    const minLeaf = (u: number): number => {
      const hit = memoMin.get(u);
      if (hit !== undefined) return hit;
      const v = u < n ? u : Math.min(...(children.get(u) ?? []).map(minLeaf));
      memoMin.set(u, v);
      return v;
    };
    const fmt = (u: number): string =>
      u < n
        ? String(u)
        : `(${[...(children.get(u) ?? [])]
            .sort((x, y) => minLeaf(x) - minLeaf(y))
            .map(ch => `${fmt(ch)}:${zeroNorm(nodeTimes[u] - nodeTimes[ch]).toFixed(6)}`)
            .join(',')})`;

    const tmrca = zeroNorm(nodeTimes[root]);
    const totalBranchLength = zeroNorm(branchLen);
    if (!Number.isFinite(tmrca) || !Number.isFinite(totalBranchLength)) {
      throw new RangeError('Non-finite local tree branch metric');
    }
    localTrees.push({ index: j, left: lBp, right: rBp, root, tmrca, totalBranchLength, topologyChangedFromPrev, newick: `${fmt(root)};` });
  }

  const numLocalTrees = localTrees.length;
  const succinctEdgeCount = succinctEdges.length;
  const explicitEdgeCount = numLocalTrees * (2 * n - 2);
  let explicitNewickBytes = 0;
  let weightedTmrca = 0;
  let minTmrca = Infinity;
  let maxTmrca = -Infinity;
  for (const tr of localTrees) {
    explicitNewickBytes += utf8Bytes(tr.newick);
    weightedTmrca += (tr.right - tr.left) * tr.tmrca;
    if (tr.tmrca < minTmrca) minTmrca = tr.tmrca;
    if (tr.tmrca > maxTmrca) maxTmrca = tr.tmrca;
  }
  let harmonic = 0;
  for (let j = 1; j < n; j++) harmonic += 1 / j;

  const normalizedNodeTimes = nodeTimes.map(zeroNorm);
  const edgeCompressionRatio = zeroNorm(explicitEdgeCount / succinctEdgeCount);
  const meanTmrca = zeroNorm(weightedTmrca / lengthBp);
  const expectedMeanTmrca = zeroNorm(2 * (1 - 1 / n));
  const expectedAncestralBreakpoints = zeroNorm(rho * harmonic);
  const minTmrcaNorm = zeroNorm(minTmrca);
  const maxTmrcaNorm = zeroNorm(maxTmrca);
  for (const v of [edgeCompressionRatio, meanTmrca, minTmrcaNorm, maxTmrcaNorm, expectedMeanTmrca, expectedAncestralBreakpoints, ...normalizedNodeTimes]) {
    if (!Number.isFinite(v)) throw new RangeError('Non-finite numeric output in simulateArgTreeSequence');
  }

  return deepFreeze({
    n,
    lengthBp,
    rho: zeroNorm(rho),
    seed: zeroNorm(seed),
    nodeCount: normalizedNodeTimes.length,
    nodeTimes: normalizedNodeTimes,
    coalescentEvents,
    recombinationEvents,
    numLocalTrees,
    sprTransitionCount,
    succinctEdgeCount,
    explicitEdgeCount,
    edgeCompressionRatio,
    succinctTableBytes: normalizedNodeTimes.length * 8 + succinctEdgeCount * 16,
    explicitNewickBytes,
    firstTreeNewick: localTrees[0].newick,
    meanTmrca,
    minTmrca: minTmrcaNorm,
    maxTmrca: maxTmrcaNorm,
    expectedMeanTmrca,
    expectedAncestralBreakpoints,
    edges: succinctEdges.map(e => ({ left: e[0], right: e[1], parent: e[2], child: e[3] })),
    localTrees,
  });
}
