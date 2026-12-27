/**
 * Pure-TypeScript, 100% G25-free deterministic clean site-stratum pool compiler for ancient burials.
 * Implements Tier-1 coverage/contamination/C14 eligibility, direct-edge kinship pruning with
 * hub-chain refusal, complete-linkage spatial (<= 10 km) and temporal (<= 200 yr, single-epoch)
 * partitioning, culture-tag + 25D average-linkage (d_25 = 0.075) mixed-cemetery splitting,
 * iterative > 2.5 MAD local straggler trimming (0.004 floor), hard effectiveN >= 3.0 floor with
 * Empirical Bayes weighting, and regional Ledoit-Wolf Mahalanobis + cross-scope outlier quarantine.
 *
 * Zero runtime dependencies, zero Node/DOM/network imports, deep-frozen `-0`-normalized outputs.
 */

import type { RegionalWorldScopeId } from './types.js';

export type SiteStratumEpoch =
  | 'prehistoric'
  | 'copper_bronze'
  | 'iron_age'
  | 'migration'
  | 'medieval'
  | 'early_modern';

export interface KinshipEdgeInput {
  readonly targetId: string;
  readonly degree: number;
}

export interface SiteBurialInput {
  readonly id: string;
  readonly display?: string;
  readonly epoch: SiteStratumEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly country: string;
  readonly site: string;
  readonly groupId: string;
  readonly lat: number;
  readonly lon: number;
  readonly dateMeanCe: number;
  readonly cal14cMinCe: number;
  readonly cal14cMaxCe: number;
  readonly coords: readonly number[] | null;
  readonly snpCount?: number | null;
  readonly isLegacyTrackA?: boolean;
  readonly alphaLsq?: number | null;
  readonly contaminationPct?: number | null;
  readonly mtContaminationPct?: number | null;
  readonly chrXContaminationPct?: number | null;
  readonly cultureTag?: string | null;
  readonly kinshipEdges?: readonly KinshipEdgeInput[];
  readonly isOutlier?: boolean;
  readonly isMinorityDiasporaEnclave?: boolean;
  readonly contextTags?: readonly string[];
  readonly primaryDoi?: string;
  readonly dois?: readonly string[];
}

export interface CompiledBurialRecord {
  readonly id: string;
  readonly epoch: SiteStratumEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly country: string;
  readonly site: string;
  readonly groupId: string;
  readonly lat: number;
  readonly lon: number;
  readonly dateMeanCe: number;
  readonly rejected: boolean;
  readonly lowCoverageFlag: boolean;
  readonly kinPrunedFromAnchor: boolean;
  readonly localTrimOutlier: boolean;
  readonly isOutlier: boolean;
  readonly isMinorityDiasporaEnclave: boolean;
  readonly excludeFromKde: boolean;
  readonly assignedAnchorId: string | null;
  readonly exclusionReasons: readonly string[];
}

export interface CompiledSiteStratumAnchor {
  readonly id: string;
  readonly epoch: SiteStratumEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly country: string;
  readonly site: string;
  readonly cultureTag: string;
  readonly lat: number;
  readonly lon: number;
  readonly dateMeanCe: number;
  readonly cal14cMinCe: number;
  readonly cal14cMaxCe: number;
  readonly n: number;
  readonly rawClusterSize: number;
  readonly kinPrunedCount: number;
  readonly trimmedOutlierCount: number;
  readonly effectiveN: number;
  readonly empiricalBayesWeight: number;
  readonly isOutlier: boolean;
  readonly excludeFromKde: boolean;
  readonly quarantineReason: string | null;
  readonly mahalanobisD2: number | null;
  readonly crossScopeMargin: number | null;
  readonly memberIds: readonly string[];
  readonly coords: readonly number[];
}

export interface SiteStratumCellSummary {
  readonly epoch: SiteStratumEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly totalBurials: number;
  readonly rejectedBurials: number;
  readonly tier1EligibleBurials: number;
  readonly activeSiteAnchors: number;
  readonly activeIndividuals: number;
  readonly regionalQuarantinedAnchors: number;
}

export interface CompileSiteStratumPoolsOptions {
  readonly maxSiteRadiusKm?: number;
  readonly maxTemporalSpanYears?: number;
  readonly mixedCemeteryCut25d?: number;
  readonly minEffectiveN?: number;
}

export interface CompileSiteStratumPoolsResult {
  readonly burials: readonly CompiledBurialRecord[];
  readonly siteAnchors: readonly CompiledSiteStratumAnchor[];
  readonly cellSummaries: readonly SiteStratumCellSummary[];
  readonly stats: {
    readonly totalInputBurials: number;
    readonly rejectedBurials: number;
    readonly tier1EligibleBurials: number;
    readonly kinPrunedBurials: number;
    readonly localTrimmedBurials: number;
    readonly candidateSiteAnchors: number;
    readonly regionalQuarantinedAnchors: number;
    readonly activeSiteAnchors: number;
    readonly activeIndividuals: number;
  };
}

export const SITE_STRATUM_POOL_CONSTANTS = Object.freeze({
  tier1MinSnps: 50_000,
  tier2MinSnps: 30_000,
  tier1MinAlphaLsq: 0.990,
  tier2MinAlphaLsq: 0.985,
  tier1MaxContaminationPct: 3.0,
  hardMaxContaminationPct: 5.0,
  maxNonPrehistoricC14SpanYears: 500,
  maxKinDegree: 2.5,
  maxKinComponentSize: 50,
  maxKinCountriesPerRoot: 2,
  maxSiteRadiusKm: 10.0,
  maxTemporalSpanYears: 200,
  mixedCemeteryDistanceCut25d: 0.075,
  localTrimMadMultiplier: 2.5,
  localTrimMadFloor: 0.004,
  localTrimMaxRounds: 5,
  minEffectiveNForAnchor: 3,
  empiricalBayesPriorN: 5.0,
  regionalMinAnchors: 15,
  regionalMahalanobisChi2Threshold: 29.59,
  regionalCrossScopeMarginThreshold: -0.025,
  dimensions: 25,
  regionalMahalanobisDimensions: 10,
});

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const MAD_NORMAL_SCALE = 1.4826;
const MAX_YEAR_CE = 2026;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_EPOCHS: ReadonlySet<SiteStratumEpoch> = new Set([
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
]);

const VALID_SCOPES: ReadonlySet<RegionalWorldScopeId> = new Set([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
]);

const ADJACENT_SCOPES: Readonly<Record<RegionalWorldScopeId, ReadonlySet<RegionalWorldScopeId>>> = Object.freeze({
  europe: new Set<RegionalWorldScopeId>(['europe', 'mena', 'east_asia']),
  mena: new Set<RegionalWorldScopeId>(['mena', 'europe', 'south_asia', 'sub_saharan_africa', 'east_asia']),
  south_asia: new Set<RegionalWorldScopeId>(['south_asia', 'mena', 'east_asia', 'southeast_asia']),
  east_asia: new Set<RegionalWorldScopeId>(['east_asia', 'europe', 'mena', 'south_asia', 'southeast_asia', 'americas']),
  southeast_asia: new Set<RegionalWorldScopeId>(['southeast_asia', 'south_asia', 'east_asia']),
  sub_saharan_africa: new Set<RegionalWorldScopeId>(['sub_saharan_africa', 'mena']),
  americas: new Set<RegionalWorldScopeId>(['americas', 'east_asia']),
});

const HARD_REJECT_CORE_RE =
  /(?:^Ignore(?:_|$)|(?:^|[^A-Za-z])(?:QCremove|Neanderthal|Denisova|Vindija|Chagyrskaya|Mezmaiskaya)(?:$|[^A-Za-z])|_cont(?:$|[._]))/i;
const LOWERCASE_LC_RE = /_lc(?:$|[._])/;
const WGA_LABEL_RE = /\.WGA(?:$|[^A-Za-z0-9])/i;
const OUTLIER_LABEL_RE = /(?:(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])|_outlier(?:$|[^A-Za-z])|Roopkund_?B(?:$|[^A-Za-z]))/;
const QUARANTINE_CONTEXT_RE =
  /(?:^|[^A-Za-z])(?:mass[_\s-]?grave|sacrifice[ds]?|battlefield|mursa|hospital|plague[_\s-]?pit|gladiator|colonial[_\s-]?diaspora|enslaved|st\.?\s*helena|st\.?\s*mary'?s\s*city)(?:$|[^A-Za-z])/i;
const QUARANTINE_CONTEXT_TAGS = new Set([
  'mass_grave',
  'sacrifice',
  'battlefield',
  'hospital',
  'plague_pit',
  'gladiator',
  'colonial_diaspora',
]);

const z0 = (v: number): number => (v === 0 ? 0 : v);

function deepFreeze<T>(v: T): Readonly<T> {
  if (v === null || typeof v !== 'object') return v;
  if (!Object.isFrozen(v)) Object.freeze(v);
  for (const k of Reflect.ownKeys(v as object)) {
    const ch = (v as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return v;
}

/** Exact great-circle Haversine geodesic distance in kilometers. */
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  let dLonDeg = lon2 - lon1;
  if (dLonDeg > 180) dLonDeg -= 360;
  else if (dLonDeg < -180) dLonDeg += 360;
  const dLon = dLonDeg * DEG_TO_RAD;
  const sLat = Math.sin(dLat * 0.5);
  const sLon = Math.sin(dLon * 0.5);
  const a = sLat * sLat + Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * sLon * sLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(Math.max(0, a))));
}

/** Empirical Bayes site-stratum Kriging/KDE weight: `effectiveN / (effectiveN + 5.0)` for `effectiveN >= 3`. */
export function computeEmpiricalBayesWeight(effectiveN: number): number {
  if (!Number.isFinite(effectiveN) || effectiveN < SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor) {
    return 0;
  }
  return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.empiricalBayesPriorN));
}

function euclidean25(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let k = 0; k < 25; k++) {
    const d = a[k] - b[k];
    s += d * d;
  }
  return Math.sqrt(s);
}

function medianOf(vals: readonly number[]): number {
  const n = vals.length;
  if (n === 0) return 0;
  const sorted = vals.slice().sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function normalizeCountry(country: string): string {
  return country.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
}

function normalizeCultureTag(b: SiteBurialInput): string {
  if (typeof b.cultureTag === 'string' && b.cultureTag.trim().length > 0) {
    return b.cultureTag.trim().toLowerCase().replace(/\s+/g, '_');
  }
  return 'unspecified';
}

function resolveContaminationPct(b: SiteBurialInput): number | null {
  let maxC = -1;
  for (const val of [b.contaminationPct, b.mtContaminationPct, b.chrXContaminationPct]) {
    if (val === undefined || val === null) continue;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
      throw new RangeError(`Invalid contamination percentage on burial "${b.id}"`);
    }
    if (val > maxC) maxC = val;
  }
  return maxC >= 0 ? maxC : null;
}

function validateBurialInput(b: SiteBurialInput, index: number): void {
  if (!b || typeof b !== 'object') throw new RangeError(`burials[${index}] must be an object`);
  if (typeof b.id !== 'string' || b.id.trim().length === 0 || FORBIDDEN_KEYS.has(b.id)) {
    throw new RangeError(`Invalid burial id at burials[${index}]`);
  }
  if (!VALID_EPOCHS.has(b.epoch)) throw new RangeError(`Invalid epoch "${String(b.epoch)}" on burial "${b.id}"`);
  if (!VALID_SCOPES.has(b.worldScope)) {
    throw new RangeError(`Invalid worldScope "${String(b.worldScope)}" on burial "${b.id}"`);
  }
  if (typeof b.country !== 'string' || b.country.trim().length === 0) {
    throw new RangeError(`Invalid country on burial "${b.id}"`);
  }
  if (typeof b.site !== 'string' || b.site.trim().length === 0) {
    throw new RangeError(`Invalid site on burial "${b.id}"`);
  }
  if (typeof b.groupId !== 'string' || b.groupId.trim().length === 0) {
    throw new RangeError(`Invalid groupId on burial "${b.id}"`);
  }
  if (typeof b.lat !== 'number' || !Number.isFinite(b.lat) || b.lat < -90 || b.lat > 90) {
    throw new RangeError(`Invalid lat on burial "${b.id}"`);
  }
  if (typeof b.lon !== 'number' || !Number.isFinite(b.lon) || b.lon < -180 || b.lon > 180) {
    throw new RangeError(`Invalid lon on burial "${b.id}"`);
  }
  if (
    typeof b.dateMeanCe !== 'number' || !Number.isFinite(b.dateMeanCe) ||
    typeof b.cal14cMinCe !== 'number' || !Number.isFinite(b.cal14cMinCe) ||
    typeof b.cal14cMaxCe !== 'number' || !Number.isFinite(b.cal14cMaxCe) ||
    b.cal14cMinCe > b.dateMeanCe || b.dateMeanCe > b.cal14cMaxCe || b.cal14cMaxCe > MAX_YEAR_CE ||
    (b.dateMeanCe > 0 && b.cal14cMinCe < 0 && b.cal14cMaxCe < 0) ||
    (b.dateMeanCe < 0 && b.cal14cMinCe > 0 && b.cal14cMaxCe > 0)
  ) {
    throw new RangeError(`Invalid C14 chronology on burial "${b.id}"`);
  }
  if (b.coords !== null) {
    if (!Array.isArray(b.coords) || b.coords.length !== 25) {
      throw new RangeError(`coords on burial "${b.id}" must be null or length 25`);
    }
    for (let k = 0; k < 25; k++) {
      if (typeof b.coords[k] !== 'number' || !Number.isFinite(b.coords[k])) {
        throw new RangeError(`Non-finite coords[${k}] on burial "${b.id}"`);
      }
    }
  }
  if (b.snpCount !== undefined && b.snpCount !== null) {
    if (typeof b.snpCount !== 'number' || !Number.isFinite(b.snpCount) || b.snpCount < 0) {
      throw new RangeError(`Invalid snpCount on burial "${b.id}"`);
    }
  }
  if (b.alphaLsq !== undefined && b.alphaLsq !== null) {
    if (typeof b.alphaLsq !== 'number' || !Number.isFinite(b.alphaLsq) || b.alphaLsq < 0 || b.alphaLsq > 1) {
      throw new RangeError(`Invalid alphaLsq on burial "${b.id}"`);
    }
  }
}

/**
 * Validate direct-edge kinship graph guards (`max_component_size <= 50`,
 * `max_countries_per_root <= 2`) and return symmetric direct `degree <= 2.5` adjacency.
 */
function buildValidatedKinshipAdjacency(burials: readonly SiteBurialInput[]): Map<string, Set<string>> {
  const byId = new Map<string, SiteBurialInput>();
  for (const b of burials) byId.set(b.id, b);

  const adj = new Map<string, Set<string>>();
  for (const b of burials) {
    if (!b.kinshipEdges || b.kinshipEdges.length === 0) continue;
    for (const edge of b.kinshipEdges) {
      if (!edge || typeof edge.targetId !== 'string' || typeof edge.degree !== 'number' || !Number.isFinite(edge.degree) || edge.degree < 0) {
        throw new RangeError(`Invalid kinship edge on burial "${b.id}"`);
      }
      if (edge.degree > SITE_STRATUM_POOL_CONSTANTS.maxKinDegree) continue;
      if (edge.targetId === b.id || !byId.has(edge.targetId)) continue;
      let sA = adj.get(b.id);
      if (!sA) {
        sA = new Set<string>();
        adj.set(b.id, sA);
      }
      sA.add(edge.targetId);
      let sB = adj.get(edge.targetId);
      if (!sB) {
        sB = new Set<string>();
        adj.set(edge.targetId, sB);
      }
      sB.add(b.id);
    }
  }

  // Enforce hub-chain refusal guards on connected components of the direct-edge graph
  const visited = new Set<string>();
  for (const id of adj.keys()) {
    if (visited.has(id)) continue;
    const queue = [id];
    visited.add(id);
    const countries = new Set<string>();
    let compSize = 0;
    while (queue.length > 0) {
      const cur = queue.pop()!;
      compSize += 1;
      const rec = byId.get(cur);
      if (rec) countries.add(normalizeCountry(rec.country));
      if (compSize > SITE_STRATUM_POOL_CONSTANTS.maxKinComponentSize) {
        throw new RangeError(
          `Direct-edge kinship hub-chain guard violation: component exceeds max_component_size (${SITE_STRATUM_POOL_CONSTANTS.maxKinComponentSize})`,
        );
      }
      if (countries.size > SITE_STRATUM_POOL_CONSTANTS.maxKinCountriesPerRoot) {
        throw new RangeError(
          `Direct-edge kinship hub-chain guard violation: component spans ${countries.size} countries (max ${SITE_STRATUM_POOL_CONSTANTS.maxKinCountriesPerRoot})`,
        );
      }
      const nbs = adj.get(cur);
      if (nbs) {
        for (const nb of nbs) {
          if (!visited.has(nb)) {
            visited.add(nb);
            queue.push(nb);
          }
        }
      }
    }
  }
  return adj;
}

/**
 * Direct-edge greedy max-SNP kinship pruning (never transitive DSU hub chaining).
 * Selects a maximal independent set prioritizing highest `snpCount` (tie-broken by `id` asc).
 */
export function pruneDirectKinship(
  burials: readonly SiteBurialInput[],
): { readonly keptIds: readonly string[]; readonly prunedIds: readonly string[] } {
  if (!Array.isArray(burials)) throw new RangeError('burials must be an array');
  const seen = new Set<string>();
  for (let i = 0; i < burials.length; i++) {
    validateBurialInput(burials[i], i);
    if (seen.has(burials[i].id)) throw new RangeError(`Duplicate burial id "${burials[i].id}"`);
    seen.add(burials[i].id);
  }
  const adj = buildValidatedKinshipAdjacency(burials);
  return greedyDirectKinshipMis(burials, adj);
}

function greedyDirectKinshipMis(
  burials: readonly SiteBurialInput[],
  adj: ReadonlyMap<string, ReadonlySet<string>>,
): { readonly keptIds: readonly string[]; readonly prunedIds: readonly string[] } {
  const memberIds = new Set(burials.map(b => b.id));
  const ordered = burials.slice().sort((a, b) => {
    const sa = typeof a.snpCount === 'number' && Number.isFinite(a.snpCount) ? a.snpCount : -1;
    const sb = typeof b.snpCount === 'number' && Number.isFinite(b.snpCount) ? b.snpCount : -1;
    if (sb !== sa) return sb - sa;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const pruned = new Set<string>();
  const kept: string[] = [];
  for (const b of ordered) {
    if (pruned.has(b.id)) continue;
    kept.push(b.id);
    const nbs = adj.get(b.id);
    if (nbs) {
      for (const nb of nbs) {
        if (memberIds.has(nb)) pruned.add(nb);
      }
    }
  }
  const prunedList = [...pruned].sort();
  kept.sort();
  return deepFreeze({ keptIds: kept, prunedIds: prunedList });
}

/** Complete-linkage spatial clustering (`<= maxKm`) accelerated via exact spatial-grid connected components. */
function clusterSpatialCompleteLinkage(
  items: readonly SiteBurialInput[],
  maxKm: number,
): SiteBurialInput[][] {
  const n = items.length;
  if (n === 0) return [];
  if (n === 1) return [[items[0]]];

  const sorted = items.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cellLatDeg = Math.max(0.05, (maxKm / 111.0) * 1.15);
  const latCells = new Int32Array(n);
  const byLatCell = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const lc = Math.floor((sorted[i].lat + 90) / cellLatDeg);
    latCells[i] = lc;
    const list = byLatCell.get(lc);
    if (list) list.push(i);
    else byLatCell.set(lc, [i]);
  }
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const lc = latCells[i];
    const bi = sorted[i];
    for (let dl = -1; dl <= 1; dl++) {
      const band = byLatCell.get(lc + dl);
      if (!band) continue;
      for (let biIdx = 0; biIdx < band.length; biIdx++) {
        const j = band[biIdx];
        if (j <= i) continue;
        const bj = sorted[j];
        if (Math.abs(bi.lat - bj.lat) * 111.0 > maxKm + 1e-6) continue;
        if (haversineDistanceKm(bi.lat, bi.lon, bj.lat, bj.lon) <= maxKm + 1e-9) {
          adj[i].push(j);
          adj[j].push(i);
        }
      }
    }
  }

  const visited = new Uint8Array(n);
  const result: SiteBurialInput[][] = [];

  for (let start = 0; start < n; start++) {
    if (visited[start]) continue;
    const comp: number[] = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length > 0) {
      const u = stack.pop()!;
      comp.push(u);
      for (const v of adj[u]) {
        if (!visited[v]) {
          visited[v] = 1;
          stack.push(v);
        }
      }
    }
    comp.sort((a, b) => a - b);
    const m = comp.length;
    if (m === 1) {
      result.push([sorted[comp[0]]]);
      continue;
    }

    // Complete-linkage agglomerative clustering inside connected component
    const distMat = new Float64Array(m * m);
    for (let a = 0; a < m; a++) {
      for (let b = a + 1; b < m; b++) {
        const d = haversineDistanceKm(
          sorted[comp[a]].lat,
          sorted[comp[a]].lon,
          sorted[comp[b]].lat,
          sorted[comp[b]].lon,
        );
        distMat[a * m + b] = d;
        distMat[b * m + a] = d;
      }
    }
    const clusters: number[][] = Array.from({ length: m }, (_, i) => [i]);
    const active = new Uint8Array(m).fill(1);

    while (true) {
      let bestA = -1;
      let bestB = -1;
      let bestDist = maxKm + 1e-9;
      for (let a = 0; a < m; a++) {
        if (!active[a]) continue;
        for (let b = a + 1; b < m; b++) {
          if (!active[b]) continue;
          const d = distMat[a * m + b];
          if (d < bestDist - 1e-12) {
            bestDist = d;
            bestA = a;
            bestB = b;
          }
        }
      }
      if (bestA < 0) break;
      for (const x of clusters[bestB]) clusters[bestA].push(x);
      clusters[bestA].sort((u, v) => u - v);
      active[bestB] = 0;
      for (let k = 0; k < m; k++) {
        if (!active[k] || k === bestA) continue;
        const maxD = Math.max(distMat[bestA * m + k], distMat[bestB * m + k]);
        distMat[bestA * m + k] = maxD;
        distMat[k * m + bestA] = maxD;
      }
    }

    for (let a = 0; a < m; a++) {
      if (!active[a]) continue;
      result.push(clusters[a].map(idx => sorted[comp[idx]]));
    }
  }
  return result;
}

/** Deterministic DP temporal partition into minimum-count contiguous intervals with span <= maxYears. */
function partitionTemporalWindow(
  items: readonly SiteBurialInput[],
  maxYears: number,
): SiteBurialInput[][] {
  const n = items.length;
  if (n <= 1) return n === 1 ? [[items[0]]] : [];
  const sorted = items.slice().sort((a, b) =>
    a.dateMeanCe !== b.dateMeanCe ? a.dateMeanCe - b.dateMeanCe : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const dpCount = new Int32Array(n + 1).fill(0x3fffffff);
  const dpCost = new Float64Array(n + 1).fill(Infinity);
  const prevIdx = new Int32Array(n + 1).fill(0);
  dpCount[0] = 0;
  dpCost[0] = 0;

  for (let i = 1; i <= n; i++) {
    const endDate = sorted[i - 1].dateMeanCe;
    for (let j = i - 1; j >= 0; j--) {
      const span = endDate - sorted[j].dateMeanCe;
      if (span > maxYears) break;
      const candCount = dpCount[j] + 1;
      const candCost = dpCost[j] + span * span;
      if (candCount < dpCount[i] || (candCount === dpCount[i] && candCost < dpCost[i] - 1e-9)) {
        dpCount[i] = candCount;
        dpCost[i] = candCost;
        prevIdx[i] = j;
      }
    }
  }
  const cuts: SiteBurialInput[][] = [];
  let cur = n;
  while (cur > 0) {
    const p = prevIdx[cur];
    cuts.push(sorted.slice(p, cur));
    cur = p;
  }
  cuts.reverse();
  return cuts;
}

/** Exact UPGMA (average-linkage) hierarchical clustering in 25D Euclidean space with cut `d_25 <= maxDist`. */
function clusterAverageLinkage25d(
  items: readonly SiteBurialInput[],
  maxDist: number,
): SiteBurialInput[][] {
  const n = items.length;
  if (n <= 1) return n === 1 ? [[items[0]]] : [];
  const sorted = items.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const distMat = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = euclidean25(sorted[i].coords!, sorted[j].coords!);
      distMat[i * n + j] = d;
      distMat[j * n + i] = d;
    }
  }
  const clusters: number[][] = Array.from({ length: n }, (_, i) => [i]);
  const sizes = new Int32Array(n).fill(1);
  const active = new Uint8Array(n).fill(1);

  while (true) {
    let bestA = -1;
    let bestB = -1;
    let bestDist = maxDist + 1e-12;
    for (let a = 0; a < n; a++) {
      if (!active[a]) continue;
      for (let b = a + 1; b < n; b++) {
        if (!active[b]) continue;
        const d = distMat[a * n + b];
        if (d < bestDist - 1e-12) {
          bestDist = d;
          bestA = a;
          bestB = b;
        }
      }
    }
    if (bestA < 0) break;
    const sA = sizes[bestA];
    const sB = sizes[bestB];
    const sNew = sA + sB;
    for (const x of clusters[bestB]) clusters[bestA].push(x);
    clusters[bestA].sort((u, v) => u - v);
    sizes[bestA] = sNew;
    active[bestB] = 0;
    for (let k = 0; k < n; k++) {
      if (!active[k] || k === bestA) continue;
      const avgD = (sA * distMat[bestA * n + k] + sB * distMat[bestB * n + k]) / sNew;
      distMat[bestA * n + k] = avgD;
      distMat[k * n + bestA] = avgD;
    }
  }

  const out: SiteBurialInput[][] = [];
  for (let a = 0; a < n; a++) {
    if (!active[a]) continue;
    out.push(clusters[a].map(idx => sorted[idx]));
  }
  return out;
}

/** Iterative `> 2.5 MAD` local straggler trim with `0.004` MAD floor (up to 5 rounds). */
function iterativeLocalMadTrim(
  items: readonly SiteBurialInput[],
  minKeep: number,
): { readonly kept: SiteBurialInput[]; readonly trimmedIds: Set<string> } {
  let active = items.slice();
  const trimmedIds = new Set<string>();
  const { localTrimMaxRounds, localTrimMadMultiplier, localTrimMadFloor } = SITE_STRATUM_POOL_CONSTANTS;

  for (let round = 0; round < localTrimMaxRounds; round++) {
    if (active.length < minKeep) break;
    const medVec = new Array<number>(25);
    const col = new Array<number>(active.length);
    for (let dim = 0; dim < 25; dim++) {
      for (let i = 0; i < active.length; i++) col[i] = active[i].coords![dim];
      medVec[dim] = medianOf(col);
    }
    const dists = active.map(b => euclidean25(b.coords!, medVec));
    const medD = medianOf(dists);
    const absDevs = dists.map(d => Math.abs(d - medD));
    const mad = MAD_NORMAL_SCALE * medianOf(absDevs);
    const cutoff = medD + localTrimMadMultiplier * Math.max(mad, localTrimMadFloor);

    const next: SiteBurialInput[] = [];
    let trimmedThisRound = 0;
    for (let i = 0; i < active.length; i++) {
      if (dists[i] > cutoff + 1e-12) {
        trimmedIds.add(active[i].id);
        trimmedThisRound += 1;
      } else {
        next.push(active[i]);
      }
    }
    active = next;
    if (trimmedThisRound === 0) break;
  }
  return { kept: active, trimmedIds };
}

function invertSpdCholesky(mat: readonly Float64Array[], p: number): Float64Array[] | null {
  const L = Array.from({ length: p }, () => new Float64Array(p));
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < i; j++) {
      let s = mat[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = s / L[j][j];
    }
    let d = mat[i][i];
    for (let k = 0; k < i; k++) d -= L[i][k] * L[i][k];
    if (!(d > 1e-14)) return null;
    L[i][i] = Math.sqrt(d);
  }
  const inv = Array.from({ length: p }, () => new Float64Array(p));
  const y = new Float64Array(p);
  for (let col = 0; col < p; col++) {
    y.fill(0);
    for (let i = col; i < p; i++) {
      let s = i === col ? 1 : 0;
      for (let j = col; j < i; j++) s -= L[i][j] * y[j];
      y[i] = s / L[i][i];
    }
    for (let i = p - 1; i >= 0; i--) {
      let s = y[i];
      for (let j = i + 1; j < p; j++) s -= L[j][i] * inv[j][col];
      inv[i][col] = s / L[i][i];
    }
  }
  return inv;
}

/**
 * Outlier-resistant reweighted MCD + Ledoit-Wolf shrunk covariance Mahalanobis D_M^2 on PC1..PC10
 * with Rousseeuw-Van Driessen (1999) asymptotic consistency scaling (`1 / c_{alpha,10}`),
 * unbiased `1 / (h - 1)` denominator, reweighting at `chi2_{10}(0.975) = 20.4832`, and
 * finite-sample Wishart inverse bias correction.
 */
function computeRegionalMahalanobisD2(
  vecs: readonly (readonly number[])[],
  supportFraction = 0.75,
): Float64Array {
  const N = vecs.length;
  const p = SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisDimensions;
  // Exact Rousseeuw-Van Driessen asymptotic consistency factor 1 / c_{alpha, 10} = alpha / F_{chi2_12}(chi2_{10, alpha})
  // alpha = 0.75 -> 1.2556; alpha = 0.90 -> 1.1136
  const mcdConsistencyFactor = supportFraction >= 0.89 ? 1.1136 : 1.2556;
  const h = Math.min(N, Math.max(p + 2, Math.ceil(supportFraction * N)));

  const fitShrunk = (
    indices: readonly number[],
    consistencyScale: number,
  ): { readonly mu: Float64Array; readonly invSig: Float64Array[] | null } => {
    const m = indices.length;
    const mu = new Float64Array(p);
    for (const idx of indices) {
      for (let d = 0; d < p; d++) mu[d] += vecs[idx][d];
    }
    for (let d = 0; d < p; d++) mu[d] /= m;

    const S = Array.from({ length: p }, () => new Float64Array(p));
    for (const idx of indices) {
      for (let a = 0; a < p; a++) {
        const za = vecs[idx][a] - mu[a];
        for (let b = a; b < p; b++) {
          const zb = vecs[idx][b] - mu[b];
          S[a][b] += za * zb;
        }
      }
    }
    const denom = Math.max(1, m - 1);
    let traceS = 0;
    for (let a = 0; a < p; a++) {
      for (let b = a; b < p; b++) {
        S[a][b] = (S[a][b] / denom) * consistencyScale;
        S[b][a] = S[a][b];
      }
      traceS += S[a][a];
    }
    const avgVar = traceS / p;

    let deltaSq = 0;
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) {
        const f = a === b ? avgVar : 0;
        const diff = S[a][b] - f;
        deltaSq += diff * diff;
      }
    }
    let betaSq = 0;
    for (const idx of indices) {
      let frobSq = 0;
      for (let a = 0; a < p; a++) {
        const za = vecs[idx][a] - mu[a];
        for (let b = 0; b < p; b++) {
          const zb = vecs[idx][b] - mu[b];
          const diff = za * zb * consistencyScale - S[a][b];
          frobSq += diff * diff;
        }
      }
      betaSq += frobSq;
    }
    betaSq /= m * m;
    const lambda = Math.min(1, Math.max(0.05, deltaSq > 1e-18 ? betaSq / deltaSq : 1));
    // Finite-sample Wishart inverse bias correction: vanishes as m -> infinity, protects small N=15..40 cells
    const finiteSampleScale = 1 + ((1 - lambda) * p) / Math.max(4, m - 2);

    const Sigma = Array.from({ length: p }, (_, a) => {
      const row = new Float64Array(p);
      for (let b = 0; b < p; b++) {
        row[b] = ((1 - lambda) * S[a][b] + (a === b ? lambda * avgVar : 0)) * finiteSampleScale + (a === b ? 1e-9 : 0);
      }
      return row;
    });
    return { mu, invSig: invertSpdCholesky(Sigma, p) };
  };

  const evalD2 = (mu: Float64Array, invSig: Float64Array[]): Float64Array => {
    const out = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let q = 0;
      for (let a = 0; a < p; a++) {
        const za = vecs[i][a] - mu[a];
        let acc = 0;
        for (let b = 0; b < p; b++) acc += invSig[a][b] * (vecs[i][b] - mu[b]);
        q += za * acc;
      }
      out[i] = Number.isFinite(q) && q > 0 ? q : 0;
    }
    return out;
  };

  // Initial outlier-resistant center: coordinate-wise median
  const med = new Float64Array(p);
  const col = new Array<number>(N);
  for (let d = 0; d < p; d++) {
    for (let i = 0; i < N; i++) col[i] = vecs[i][d];
    med[d] = medianOf(col);
  }
  const initDists = Array.from({ length: N }, (_, i) => {
    let s = 0;
    for (let d = 0; d < p; d++) {
      const diff = vecs[i][d] - med[d];
      s += diff * diff;
    }
    return { i, d2: s };
  }).sort((a, b) => (a.d2 !== b.d2 ? a.d2 - b.d2 : a.i - b.i));

  let support = initDists.slice(0, h).map(x => x.i);
  let d2 = new Float64Array(N);

  // 2 C-steps of consistency-scaled MCD
  for (let cStep = 0; cStep < 3; cStep++) {
    const { mu, invSig } = fitShrunk(support, mcdConsistencyFactor);
    if (!invSig) return new Float64Array(N);
    d2 = evalD2(mu, invSig);
    if (cStep < 2) {
      const ranked = Array.from({ length: N }, (_, i) => ({ i, d2: d2[i] })).sort((a, b) =>
        a.d2 !== b.d2 ? a.d2 - b.d2 : a.i - b.i,
      );
      support = ranked.slice(0, h).map(x => x.i);
    }
  }

  // Rousseeuw-Van Driessen reweighting step at chi2_10(0.975) = 20.4832
  // Exact asymptotic consistency factor: 0.975 / F_{chi2_12}(20.4832) = 1.0356
  const reweighted: number[] = [];
  for (let i = 0; i < N; i++) {
    if (d2[i] <= 20.4832) reweighted.push(i);
  }
  if (reweighted.length >= Math.max(h, p + 2)) {
    const { mu, invSig } = fitShrunk(reweighted, 1.0356);
    if (invSig) return evalD2(mu, invSig);
  }
  return d2;
}

function circularMeanLon(lons: readonly number[]): number {
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < lons.length; i++) {
    const r = lons[i] * DEG_TO_RAD;
    sx += Math.cos(r);
    sy += Math.sin(r);
  }
  if (Math.hypot(sx, sy) < 1e-12) return lons[0];
  return (Math.atan2(sy, sx) * 180) / Math.PI;
}

/**
 * Compile named `n = 1` ancient burials into clean, kin-pruned, mixed-cemetery-split,
 * MAD-trimmed, regionally audited site-stratum anchors with Empirical Bayes weights.
 */
export function compileSiteStratumPools(
  burials: readonly SiteBurialInput[],
  options: CompileSiteStratumPoolsOptions = {},
): CompileSiteStratumPoolsResult {
  if (!Array.isArray(burials)) throw new RangeError('burials must be an array');
  if (!options || typeof options !== 'object') throw new RangeError('options must be an object');
  const maxSiteRadiusKm = options.maxSiteRadiusKm ?? SITE_STRATUM_POOL_CONSTANTS.maxSiteRadiusKm;
  const maxTemporalSpanYears = options.maxTemporalSpanYears ?? SITE_STRATUM_POOL_CONSTANTS.maxTemporalSpanYears;
  const mixedCut = options.mixedCemeteryCut25d ?? SITE_STRATUM_POOL_CONSTANTS.mixedCemeteryDistanceCut25d;
  const minEffectiveN = options.minEffectiveN ?? SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor;
  if (!Number.isFinite(maxSiteRadiusKm) || maxSiteRadiusKm <= 0) throw new RangeError('Invalid maxSiteRadiusKm');
  if (!Number.isFinite(maxTemporalSpanYears) || maxTemporalSpanYears < 0) throw new RangeError('Invalid maxTemporalSpanYears');
  if (!Number.isFinite(mixedCut) || mixedCut <= 0) throw new RangeError('Invalid mixedCemeteryCut25d');
  if (!Number.isInteger(minEffectiveN) || minEffectiveN < SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor) {
    throw new RangeError(`minEffectiveN must be an integer >= ${SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor}`);
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < burials.length; i++) {
    validateBurialInput(burials[i], i);
    if (seenIds.has(burials[i].id)) throw new RangeError(`Duplicate burial id "${burials[i].id}"`);
    seenIds.add(burials[i].id);
  }

  // Stage 1: Tier-1 eligibility & hard rejects
  interface MutableBurialState {
    readonly input: SiteBurialInput;
    rejected: boolean;
    lowCoverageFlag: boolean;
    kinPrunedFromAnchor: boolean;
    localTrimOutlier: boolean;
    isOutlier: boolean;
    isMinorityDiasporaEnclave: boolean;
    excludeFromKde: boolean;
    tier1Eligible: boolean;
    assignedAnchorId: string | null;
    reasons: string[];
  }

  const states = new Map<string, MutableBurialState>();
  const nonRejected: SiteBurialInput[] = [];
  const tier1ByCell = new Map<string, SiteBurialInput[]>();
  const allByCell = new Map<string, number>();
  const rejByCell = new Map<string, number>();

  for (const b of burials) {
    const cellKey = `${b.epoch}|${b.worldScope}`;
    allByCell.set(cellKey, (allByCell.get(cellKey) ?? 0) + 1);
    const contam = resolveContaminationPct(b);
    const labelText = `${b.id} ${b.groupId} ${b.display ?? ''} ${b.site}`;
    const reasons: string[] = [];
    let rejected = false;
    let lowCov = false;
    let isOutlier = Boolean(b.isOutlier);
    const isEnclave = Boolean(b.isMinorityDiasporaEnclave);

    if (b.snpCount !== undefined && b.snpCount !== null && b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps) {
      rejected = true;
      reasons.push('hard_reject_snp_lt_30k');
    }
    if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq) {
      rejected = true;
      reasons.push('hard_reject_alpha_lsq');
    }
    if (contam !== null && contam >= SITE_STRATUM_POOL_CONSTANTS.hardMaxContaminationPct) {
      rejected = true;
      reasons.push('hard_reject_contamination_ge_5pct');
    }
    if (HARD_REJECT_CORE_RE.test(b.groupId) || LOWERCASE_LC_RE.test(b.groupId)) {
      rejected = true;
      reasons.push('hard_reject_label_or_archaic');
    }

    let exclude = rejected;
    if (!rejected) {
      nonRejected.push(b);
      if (b.coords === null) {
        exclude = true;
        reasons.push('coords_null');
      }
      if (b.snpCount === undefined || b.snpCount === null) {
        if (!b.isLegacyTrackA) {
          exclude = true;
          reasons.push('missing_snp_count');
        }
      } else if (b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps) {
        lowCov = true;
        exclude = true;
        reasons.push('tier2_low_coverage');
      }
      if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < SITE_STRATUM_POOL_CONSTANTS.tier1MinAlphaLsq) {
        lowCov = true;
        exclude = true;
        reasons.push('tier2_alpha_lsq');
      }
      if (contam !== null && contam > SITE_STRATUM_POOL_CONSTANTS.tier1MaxContaminationPct) {
        exclude = true;
        reasons.push('contamination_gt_3pct');
      }
      if (b.epoch !== 'prehistoric' && b.cal14cMaxCe - b.cal14cMinCe > SITE_STRATUM_POOL_CONSTANTS.maxNonPrehistoricC14SpanYears) {
        exclude = true;
        reasons.push('c14_span_gt_500yr');
      }
      if (WGA_LABEL_RE.test(labelText)) {
        exclude = true;
        reasons.push('wga_library');
      }
      if (isOutlier || OUTLIER_LABEL_RE.test(b.groupId) || OUTLIER_LABEL_RE.test(b.display ?? '')) {
        isOutlier = true;
        exclude = true;
        reasons.push('outlier_label_or_flag');
      }
      if (isEnclave) {
        exclude = true;
        reasons.push('minority_diaspora_enclave');
      }
      const hasContextQuarantine =
        QUARANTINE_CONTEXT_RE.test(labelText) ||
        (b.contextTags?.some(
          (t: string) => typeof t === 'string' && QUARANTINE_CONTEXT_TAGS.has(t.trim().toLowerCase()),
        ) ?? false);
      if (hasContextQuarantine) {
        exclude = true;
        reasons.push('quarantined_context');
      }
    } else {
      rejByCell.set(cellKey, (rejByCell.get(cellKey) ?? 0) + 1);
    }

    const tier1Eligible = !rejected && !exclude;
    states.set(b.id, {
      input: b,
      rejected,
      lowCoverageFlag: lowCov,
      kinPrunedFromAnchor: false,
      localTrimOutlier: false,
      isOutlier,
      isMinorityDiasporaEnclave: isEnclave,
      excludeFromKde: true, // stays true unless admitted into a surviving n >= 3 non-outlier anchor
      tier1Eligible,
      assignedAnchorId: null,
      reasons,
    });
    if (tier1Eligible) {
      const list = tier1ByCell.get(cellKey);
      if (list) list.push(b);
      else tier1ByCell.set(cellKey, [b]);
    }
  }

  // Stage 2: Global direct-edge kinship graph validation (hub-chain refusal)
  const kinAdj = buildValidatedKinshipAdjacency(nonRejected);

  // Stage 3 & 4: Spatial (<=10km) -> Temporal (<=200yr) -> Culture -> 25D UPGMA (<=0.075) -> Kin MIS -> >2.5 MAD trim -> n >= 3
  interface MutableAnchor {
    readonly id: string;
    readonly epoch: SiteStratumEpoch;
    readonly worldScope: RegionalWorldScopeId;
    readonly country: string;
    readonly site: string;
    readonly cultureTag: string;
    readonly lat: number;
    readonly lon: number;
    readonly dateMeanCe: number;
    readonly cal14cMinCe: number;
    readonly cal14cMaxCe: number;
    readonly n: number;
    readonly rawClusterSize: number;
    readonly kinPrunedCount: number;
    readonly trimmedOutlierCount: number;
    readonly effectiveN: number;
    empiricalBayesWeight: number;
    isOutlier: boolean;
    excludeFromKde: boolean;
    quarantineReason: string | null;
    mahalanobisD2: number | null;
    crossScopeMargin: number | null;
    readonly memberIds: string[];
    readonly coords: number[];
  }

  const candidateAnchors: MutableAnchor[] = [];
  let kinPrunedTotal = 0;
  let localTrimTotal = 0;
  const sortedCellKeys = [...tier1ByCell.keys()].sort();

  for (const cellKey of sortedCellKeys) {
    const cellBurials = tier1ByCell.get(cellKey)!;
    const spatialClusters = clusterSpatialCompleteLinkage(cellBurials, maxSiteRadiusKm);
    let anchorSeq = 0;

    for (const spCluster of spatialClusters) {
      const tempClusters = partitionTemporalWindow(spCluster, maxTemporalSpanYears);
      for (const tmpCluster of tempClusters) {
        // Culture-tag split
        const byCulture = new Map<string, SiteBurialInput[]>();
        for (const b of tmpCluster) {
          const ct = normalizeCultureTag(b);
          const list = byCulture.get(ct);
          if (list) list.push(b);
          else byCulture.set(ct, [b]);
        }
        const sortedCultures = [...byCulture.keys()].sort();

        for (const ct of sortedCultures) {
          const cultGroup = byCulture.get(ct)!;
          const upgmaClusters = clusterAverageLinkage25d(cultGroup, mixedCut);

          for (const rawCluster of upgmaClusters) {
            // Direct-edge greedy max-SNP kinship pruning within cluster
            const { keptIds, prunedIds } = greedyDirectKinshipMis(rawCluster, kinAdj);
            for (const pid of prunedIds) {
              const st = states.get(pid);
              if (st) {
                st.kinPrunedFromAnchor = true;
                st.reasons.push('kin_pruned_direct');
                kinPrunedTotal += 1;
              }
            }
            const keptSet = new Set(keptIds);
            const unrelated = rawCluster.filter(b => keptSet.has(b.id));

            // Iterative > 2.5 MAD local trim with 0.004 floor
            const { kept: survivors, trimmedIds } = iterativeLocalMadTrim(unrelated, minEffectiveN);
            for (const tid of trimmedIds) {
              const st = states.get(tid);
              if (st) {
                st.localTrimOutlier = true;
                st.isOutlier = true;
                st.reasons.push('local_mad_trim');
                localTrimTotal += 1;
              }
            }

            const effectiveN = survivors.length;
            if (effectiveN < minEffectiveN) {
              for (const b of survivors) {
                const st = states.get(b.id);
                if (st) st.reasons.push('effective_n_lt_3');
              }
              continue;
            }

            anchorSeq += 1;
            const anchorId = `ssa_${cellBurials[0].epoch}_${cellBurials[0].worldScope}_${String(anchorSeq).padStart(4, '0')}`;
            const meanCoords = new Array<number>(25).fill(0);
            let latSum = 0;
            const lons: number[] = [];
            let dateSum = 0;
            let minC14 = Infinity;
            let maxC14 = -Infinity;
            const siteCounts = new Map<string, number>();
            const countryCounts = new Map<string, number>();

            for (const b of survivors) {
              for (let k = 0; k < 25; k++) meanCoords[k] += b.coords![k];
              latSum += b.lat;
              lons.push(b.lon);
              dateSum += b.dateMeanCe;
              if (b.cal14cMinCe < minC14) minC14 = b.cal14cMinCe;
              if (b.cal14cMaxCe > maxC14) maxC14 = b.cal14cMaxCe;
              siteCounts.set(b.site, (siteCounts.get(b.site) ?? 0) + 1);
              countryCounts.set(b.country, (countryCounts.get(b.country) ?? 0) + 1);
            }
            for (let k = 0; k < 25; k++) meanCoords[k] = z0(meanCoords[k] / effectiveN);

            const primarySite = [...siteCounts.entries()].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1))[0][0];
            const primaryCountry = [...countryCounts.entries()].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1))[0][0];
            const memberIds = survivors.map(b => b.id).sort();

            candidateAnchors.push({
              id: anchorId,
              epoch: survivors[0].epoch,
              worldScope: survivors[0].worldScope,
              country: primaryCountry,
              site: primarySite,
              cultureTag: ct,
              lat: z0(latSum / effectiveN),
              lon: z0(circularMeanLon(lons)),
              dateMeanCe: z0(Math.round(dateSum / effectiveN)),
              cal14cMinCe: z0(minC14),
              cal14cMaxCe: z0(maxC14),
              n: effectiveN,
              rawClusterSize: rawCluster.length,
              kinPrunedCount: prunedIds.length,
              trimmedOutlierCount: trimmedIds.size,
              effectiveN,
              empiricalBayesWeight: computeEmpiricalBayesWeight(effectiveN),
              isOutlier: false,
              excludeFromKde: false,
              quarantineReason: null,
              mahalanobisD2: null,
              crossScopeMargin: null,
              memberIds,
              coords: meanCoords,
            });
          }
        }
      }
    }
  }

  // Stage 5: Regional Outlier Guard (Mahalanobis D_M^2 > 29.59 for N >= 15 + Cross-Scope Margin < -0.025)
  const anchorsByCell = new Map<string, MutableAnchor[]>();
  const anchorsByEpochScope = new Map<string, MutableAnchor[]>();
  for (const a of candidateAnchors) {
    const key = `${a.epoch}|${a.worldScope}`;
    const list = anchorsByCell.get(key);
    if (list) list.push(a);
    else anchorsByCell.set(key, [a]);
    anchorsByEpochScope.set(key, anchorsByCell.get(key)!);
  }

  // 5A: Mahalanobis D_M^2 on PC1..PC10 within each (worldScope, epoch) with N >= 15,
  // gated by local geographic-neighbor discordance so cohesive minority sub-regions
  // (e.g., island/peninsular/oasis clusters with matching nearby neighbors) are preserved.
  const LOCAL_CORROBORATION_KM = 600;
  const LOCAL_CORROBORATION_D25 = 0.055;
  for (const list of anchorsByCell.values()) {
    if (list.length < SITE_STRATUM_POOL_CONSTANTS.regionalMinAnchors) continue;
    const supportFraction = list[0].epoch === 'prehistoric' ? 0.90 : 0.75;
    const d2s = computeRegionalMahalanobisD2(list.map(a => a.coords), supportFraction);
    for (let i = 0; i < list.length; i++) {
      list[i].mahalanobisD2 = z0(d2s[i]);
      if (d2s[i] <= SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisChi2Threshold) continue;
      const nbs: { km: number; d25: number }[] = [];
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        nbs.push({
          km: haversineDistanceKm(list[i].lat, list[i].lon, list[j].lat, list[j].lon),
          d25: euclidean25(list[i].coords, list[j].coords),
        });
      }
      nbs.sort((a, b) => (a.km !== b.km ? a.km - b.km : a.d25 - b.d25));
      const nearest3 = nbs.slice(0, Math.min(3, nbs.length));
      const nn3MedD25 = medianOf(nearest3.map(nb => nb.d25));
      const hasNearbyCorroboration = nbs.some(
        nb => nb.km <= LOCAL_CORROBORATION_KM && nb.d25 <= LOCAL_CORROBORATION_D25,
      );
      if (hasNearbyCorroboration || nn3MedD25 <= LOCAL_CORROBORATION_D25) continue;
      list[i].isOutlier = true;
      list[i].excludeFromKde = true;
      list[i].empiricalBayesWeight = 0;
      list[i].quarantineReason = 'regional_mahalanobis_outlier';
    }
  }

  // 5B: Cross-scope margin (< -0.025 to non-adjacent macro-region within same epoch)
  const centroidByEpochScope = new Map<string, number[]>();
  for (const [key, list] of anchorsByEpochScope.entries()) {
    const clean = list.filter(a => !a.isOutlier);
    const basis = clean.length >= 3 ? clean : list;
    if (basis.length < 3) continue;
    const medVec = new Array<number>(25);
    const col = new Array<number>(basis.length);
    for (let k = 0; k < 25; k++) {
      for (let i = 0; i < basis.length; i++) col[i] = basis[i].coords[k];
      medVec[k] = medianOf(col);
    }
    centroidByEpochScope.set(key, medVec);
  }

  for (const a of candidateAnchors) {
    const ownKey = `${a.epoch}|${a.worldScope}`;
    const ownCentroid = centroidByEpochScope.get(ownKey);
    if (!ownCentroid) continue;
    const dOwn = euclidean25(a.coords, ownCentroid);
    const adjSet = ADJACENT_SCOPES[a.worldScope];
    let minOther = Infinity;
    for (const sc of VALID_SCOPES) {
      if (adjSet.has(sc)) continue;
      const otherCentroid = centroidByEpochScope.get(`${a.epoch}|${sc}`);
      if (!otherCentroid) continue;
      const dOther = euclidean25(a.coords, otherCentroid);
      if (dOther < minOther) minOther = dOther;
    }
    if (Number.isFinite(minOther)) {
      const margin = z0(minOther - dOwn);
      a.crossScopeMargin = margin;
      if (margin < SITE_STRATUM_POOL_CONSTANTS.regionalCrossScopeMarginThreshold) {
        a.isOutlier = true;
        a.excludeFromKde = true;
        a.empiricalBayesWeight = 0;
        a.quarantineReason = a.quarantineReason ?? 'regional_cross_scope_outlier';
      }
    }
  }

  // Finalize burial excludeFromKde flags from surviving non-quarantined anchors
  for (const a of candidateAnchors) {
    for (const mid of a.memberIds) {
      const st = states.get(mid);
      if (!st) continue;
      st.assignedAnchorId = a.id;
      if (a.excludeFromKde) {
        st.isOutlier = true;
        st.excludeFromKde = true;
        if (a.quarantineReason) st.reasons.push(a.quarantineReason);
      } else {
        st.excludeFromKde = false;
      }
    }
  }

  const outBurials: CompiledBurialRecord[] = burials.map(b => {
    const st = states.get(b.id)!;
    return {
      id: b.id,
      epoch: b.epoch,
      worldScope: b.worldScope,
      country: b.country,
      site: b.site,
      groupId: b.groupId,
      lat: z0(b.lat),
      lon: z0(b.lon),
      dateMeanCe: z0(b.dateMeanCe),
      rejected: st.rejected,
      lowCoverageFlag: st.lowCoverageFlag,
      kinPrunedFromAnchor: st.kinPrunedFromAnchor,
      localTrimOutlier: st.localTrimOutlier,
      isOutlier: st.isOutlier,
      isMinorityDiasporaEnclave: st.isMinorityDiasporaEnclave,
      excludeFromKde: st.excludeFromKde,
      assignedAnchorId: st.assignedAnchorId,
      exclusionReasons: st.reasons,
    };
  });

  const allCellKeys = new Set<string>([...allByCell.keys(), ...anchorsByCell.keys()]);
  const cellSummaries: SiteStratumCellSummary[] = [...allCellKeys].sort().map(key => {
    const [ep, sc] = key.split('|') as [SiteStratumEpoch, RegionalWorldScopeId];
    const list = anchorsByCell.get(key) ?? [];
    const active = list.filter(a => !a.excludeFromKde);
    const regQ = list.filter(a => a.excludeFromKde).length;
    return {
      epoch: ep,
      worldScope: sc,
      totalBurials: allByCell.get(key) ?? 0,
      rejectedBurials: rejByCell.get(key) ?? 0,
      tier1EligibleBurials: (tier1ByCell.get(key) ?? []).length,
      activeSiteAnchors: active.length,
      activeIndividuals: active.reduce((s, a) => s + a.effectiveN, 0),
      regionalQuarantinedAnchors: regQ,
    };
  });

  const activeAnchors = candidateAnchors.filter(a => !a.excludeFromKde);
  const regQCount = candidateAnchors.length - activeAnchors.length;
  const rejectedCount = outBurials.filter(b => b.rejected).length;
  const tier1Count = [...states.values()].filter(s => s.tier1Eligible).length;

  return deepFreeze({
    burials: outBurials,
    siteAnchors: candidateAnchors,
    cellSummaries,
    stats: {
      totalInputBurials: burials.length,
      rejectedBurials: rejectedCount,
      tier1EligibleBurials: tier1Count,
      kinPrunedBurials: kinPrunedTotal,
      localTrimmedBurials: localTrimTotal,
      candidateSiteAnchors: candidateAnchors.length,
      regionalQuarantinedAnchors: regQCount,
      activeSiteAnchors: activeAnchors.length,
      activeIndividuals: activeAnchors.reduce((s, a) => s + a.effectiveN, 0),
    },
  });
}
