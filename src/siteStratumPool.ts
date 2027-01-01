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

export type SiteAnchorTier =
  | 'tier1_site_pool'
  | 'tier2_concordant_pair'
  | 'tier3_regional_concordant_fill'
  | 'quarantined_traveler';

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
  readonly tier: SiteAnchorTier | 'unassigned';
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
  readonly anchorTier: SiteAnchorTier;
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
  readonly ebShrinkageAlpha: number;
  readonly isOutlier: boolean;
  readonly excludeFromKde: boolean;
  readonly quarantineReason: string | null;
  readonly mahalanobisD2: number | null;
  readonly crossScopeMargin: number | null;
  readonly k5GeodesicResidual: number | null;
  readonly nearestTier12Km: number | null;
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
  readonly tier1Anchors: number;
  readonly tier2Anchors: number;
  readonly tier3Anchors: number;
  readonly activeIndividuals: number;
  readonly regionalQuarantinedAnchors: number;
}

export interface CompileSiteStratumPoolsOptions {
  readonly maxSiteRadiusKm?: number;
  readonly maxTemporalSpanYears?: number;
  readonly mixedCemeteryCut25d?: number;
  readonly minEffectiveN?: number;
  readonly enableThreeTier?: boolean;
  readonly tier3MinGapKm?: number;
  readonly tier2MinSnps?: number;
  readonly tier3MinSnps?: number;
  readonly tier2MaxPairwiseDistance25d?: number;
  readonly maxNonPrehistoricC14SpanYears?: number;
  readonly tier23MaxNonPrehistoricC14SpanYears?: number;
  readonly allowLegacyTrackATier3?: boolean;
  readonly tier3LocalCorroborationD25?: number;
  readonly allowSparseCrossEpochReference?: boolean;
  readonly allowDistinctTemporalStrataAtSameSite?: boolean;
  readonly useP001MahalanobisForTier23?: boolean;
  readonly calibrateDeepDivergenceScopes?: boolean;
  readonly subStratumSpanYears?: number;
  readonly allowTier2CoverageInTier1Pools?: boolean;
  readonly allowTier2CoverageInTier2Pairs?: boolean;
  readonly allowTier2CoverageInTier3GapFill?: boolean;
  readonly localCorroborationMaxKm?: number;
  readonly allowTier3SubStratumSplit?: boolean;
  readonly allowPooledLowCoverageTier1?: boolean;
  readonly pooledLowCovMinBurialSnps?: number;
  readonly pooledLowCovMinSumSnps?: number;
  readonly pooledLowCovMaxMad25d?: number;
  readonly pooledLowCovMaxMedDist25d?: number;
  readonly pooledLowCovMinAlphaLsq?: number;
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
    readonly tier1ActiveAnchors: number;
    readonly tier2ActiveAnchors: number;
    readonly tier3ActiveAnchors: number;
    readonly activeIndividuals: number;
  };
}

export const SITE_STRATUM_POOL_CONSTANTS = Object.freeze({
  tier1MinSnps: 50_000,
  tier2MinSnps: 30_000,
  pooledLowCovMinBurialSnps: 15_000,
  pooledLowCovMinSumSnps: 60_000,
  pooledLowCovMaxMad25d: 0.012,
  pooledLowCovMaxMedDist25d: 0.045,
  pooledLowCovMinAlphaLsq: 0.94,
  pooledLowCovMaxSiteRadiusKm: 1.0,
  pooledLowCovMaxTemporalSpanYears: 100,
  tier2PairMinSnps: 100_000,
  tier3FillMinSnps: 200_000,
  tier1MinAlphaLsq: 0.990,
  tier2MinAlphaLsq: 0.985,
  tier1MaxContaminationPct: 3.0,
  tier2PairMaxContaminationPct: 2.5,
  tier3FillMaxContaminationPct: 2.0,
  hardMaxContaminationPct: 5.0,
  maxNonPrehistoricC14SpanYears: 500,
  tier23MaxNonPrehistoricC14SpanYears: 400,
  maxKinDegree: 2.5,
  maxKinComponentSize: 50,
  maxKinCountriesPerRoot: 2,
  maxSiteRadiusKm: 10.0,
  maxTemporalSpanYears: 200,
  mixedCemeteryDistanceCut25d: 0.075,
  tier2MaxPairwiseDistance25d: 0.045,
  tier3MinGapFromTier12Km: 60.0,
  localTrimMadMultiplier: 2.5,
  localTrimMadFloor: 0.004,
  localTrimMaxRounds: 5,
  minEffectiveNForAnchor: 3,
  empiricalBayesPriorN: 3.0,
  tier1EmpiricalBayesPriorN: 3.0,
  tier2EmpiricalBayesPriorN: 5.0,
  tier3EmpiricalBayesPriorN: 7.0,
  tier3EbShrinkageAlpha: 0.65,
  regionalMinAnchors: 15,
  regionalMahalanobisChi2Threshold: 29.59,
  tier2MahalanobisChi2Threshold: 22.0,
  tier3MahalanobisChi2Threshold: 18.0,
  tier2K5MaxResidual25d: 0.085,
  tier2K5SpreadMultiplier: 2.5,
  tier3K5MaxResidual25d: 0.070,
  tier3K5SpreadMultiplier: 2.2,
  k5NeighborCount: 5,
  regionalCrossScopeMarginThreshold: -0.025,
  dimensions: 25,
  regionalMahalanobisDimensions: 10,
});

/**
 * Scope-calibrated LOO / k=5 geodesic residual ceilings for deep-divergence macro-regions
 * where OpenPCA-25 PC1 (Out-of-Africa) and PC2 (West/East/Oceania) produce large authentic
 * inter-site phylogenetic spans across 500-4,000 km while crossScopeMargin >= -0.025 remains
 * strictly enforced. Europe, MENA, East Asia, and Americas retain exact v4.1.0 defaults.
 */
export const DEEP_DIVERGENCE_LOO_CEILINGS: Readonly<
  Partial<Record<RegionalWorldScopeId, Readonly<{ readonly t1: number; readonly t2: number; readonly t3: number }>>>
> = Object.freeze({
  sub_saharan_africa: Object.freeze({ t1: 0.95, t2: 0.50, t3: 0.25 }),
  southeast_asia: Object.freeze({ t1: 0.55, t2: 0.38, t3: 0.22 }),
  south_asia: Object.freeze({ t1: 0.40, t2: 0.14, t3: 0.12 }),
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
  /(?:^Ignore(?:_|$)|(?:^|[^A-Za-z])(?:QCremove|Neanderthal|Denisova|Vindija|Chagyrskaya|Mezmaiskaya)(?:$|[^A-Za-z])|_cont(?:am(?:inated)?)?(?:$|[._]))/i;
const LOWERCASE_LC_RE = /_lc(?:$|[._])/;
const WGA_LABEL_RE = /\.WGA(?:$|[^A-Za-z0-9])/i;
const OUTLIER_LABEL_RE = /(?:(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._])|_outlier(?:$|[^A-Za-z])|Roopkund[_-]?[BC](?:$|[^A-Za-z]))/;
const ROOPKUND_SITE_RE = /(?:^|[^a-z])roopkund(?:$|[^a-z])/i;
const MIGRANT_LABEL_RE = /(?:migrant|traveler|traveller)(?:$|[^a-z])/i;
const DIASPORA_ENCLAVE_LABEL_RE =
  /(?:^|[^A-Za-z])(?:ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|jewish|romani|sinti|kalderash|parsi|christianorjewish|pogrom)(?:$|[^A-Za-z])/i;
const QUARANTINE_CONTEXT_RE =
  /(?:mass[_\s-]?grave|sacrifice[ds]?|battlefield|mursa|hospital|plague[_\s-]?pit|gladiator|colonial[_\s-]?diaspora|enslaved|st\.?\s*helena|st\.?\s*mary'?s\s*city|napoleon|napoleonic|grande[_\s-]?armee|army|bog[_\s-]?war|alken[_\s-]?enge|war[_\s-]?grave)/i;
const QUARANTINE_CONTEXT_TAGS = new Set([
  'mass_grave',
  'sacrifice',
  'battlefield',
  'hospital',
  'plague_pit',
  'gladiator',
  'colonial_diaspora',
  'migrant',
  'traveler',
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

/**
 * Calibrated 3-tier Empirical Bayes site-stratum Kriging/KDE weight:
 *  - Tier 1 (`n >= 3`): `effectiveN / (effectiveN + 3.0)`
 *  - Tier 2 (`n = 2` concordant local pair): `effectiveN / (effectiveN + 5.0)`
 *  - Tier 3 (`n = 1` high-coverage regional-concordant fill): `effectiveN / (effectiveN + 7.0)`
 *  - Quarantined traveler / invalid: `0`
 */
export function computeEmpiricalBayesWeight(effectiveN: number, tier?: SiteAnchorTier): number {
  if (!Number.isFinite(effectiveN) || effectiveN <= 0 || tier === 'quarantined_traveler') {
    return 0;
  }
  if (tier === 'tier1_site_pool') {
    if (effectiveN < SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor) return 0;
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier1EmpiricalBayesPriorN));
  }
  if (tier === 'tier2_concordant_pair') {
    if (effectiveN < 2) return 0;
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier2EmpiricalBayesPriorN));
  }
  if (tier === 'tier3_regional_concordant_fill') {
    if (effectiveN < 1) return 0;
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier3EmpiricalBayesPriorN));
  }
  if (effectiveN >= SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor) {
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier1EmpiricalBayesPriorN));
  }
  if (effectiveN >= 2) {
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier2EmpiricalBayesPriorN));
  }
  if (effectiveN >= 1) {
    return z0(effectiveN / (effectiveN + SITE_STRATUM_POOL_CONSTANTS.tier3EmpiricalBayesPriorN));
  }
  return 0;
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

interface RegionalMahalanobisModel {
  readonly mu: Float64Array;
  readonly invSig: Float64Array[];
}

function evalRegionalMahalanobisD2(vec: readonly number[], model: RegionalMahalanobisModel): number {
  const p = SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisDimensions;
  let q = 0;
  for (let a = 0; a < p; a++) {
    const za = vec[a] - model.mu[a];
    let acc = 0;
    for (let b = 0; b < p; b++) acc += model.invSig[a][b] * (vec[b] - model.mu[b]);
    q += za * acc;
  }
  return Number.isFinite(q) && q > 0 ? z0(q) : 0;
}

/**
 * Fit outlier-resistant reweighted MCD + Ledoit-Wolf shrunk covariance model on PC1..PC10
 * with Rousseeuw-Van Driessen (1999) asymptotic consistency scaling (`1 / c_{alpha,10}`),
 * unbiased `1 / (h - 1)` denominator, reweighting at `chi2_{10}(0.975) = 20.4832`, and
 * finite-sample Wishart inverse bias correction.
 */
function fitRegionalMahalanobisModel(
  vecs: readonly (readonly number[])[],
  supportFraction = 0.75,
): RegionalMahalanobisModel | null {
  const N = vecs.length;
  const p = SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisDimensions;
  if (N < SITE_STRATUM_POOL_CONSTANTS.regionalMinAnchors) return null;
  const mcdConsistencyFactor = supportFraction >= 0.89 ? 1.1136 : 1.2556;
  const h = Math.min(N, Math.max(p + 2, Math.ceil(supportFraction * N)));

  const fitShrunk = (
    indices: readonly number[],
    consistencyScale: number,
  ): RegionalMahalanobisModel | null => {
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
    const finiteSampleScale = 1 + ((1 - lambda) * p) / Math.max(4, m - 2);

    const Sigma = Array.from({ length: p }, (_, a) => {
      const row = new Float64Array(p);
      for (let b = 0; b < p; b++) {
        row[b] = ((1 - lambda) * S[a][b] + (a === b ? lambda * avgVar : 0)) * finiteSampleScale + (a === b ? 1e-9 : 0);
      }
      return row;
    });
    const invSig = invertSpdCholesky(Sigma, p);
    return invSig ? { mu, invSig } : null;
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
  let lastModel: RegionalMahalanobisModel | null = null;
  const d2 = new Float64Array(N);

  for (let cStep = 0; cStep < 3; cStep++) {
    const model = fitShrunk(support, mcdConsistencyFactor);
    if (!model) return null;
    lastModel = model;
    for (let i = 0; i < N; i++) d2[i] = evalRegionalMahalanobisD2(vecs[i], model);
    if (cStep < 2) {
      const ranked = Array.from({ length: N }, (_, i) => ({ i, d2: d2[i] })).sort((a, b) =>
        a.d2 !== b.d2 ? a.d2 - b.d2 : a.i - b.i,
      );
      support = ranked.slice(0, h).map(x => x.i);
    }
  }

  const reweighted: number[] = [];
  for (let i = 0; i < N; i++) {
    if (d2[i] <= 20.4832) reweighted.push(i);
  }
  if (reweighted.length >= Math.max(h, p + 2)) {
    const rwModel = fitShrunk(reweighted, 1.0356);
    if (rwModel) return rwModel;
  }
  return lastModel;
}

interface K5GeodesicResult {
  readonly mu: number[];
  readonly sigma: number;
  readonly residual: number;
  readonly nearestKm: number;
}

function computeK5GeodesicNeighborhood(
  lat: number,
  lon: number,
  coords: readonly number[],
  refs: readonly { readonly id: string; readonly lat: number; readonly lon: number; readonly coords: readonly number[] }[],
  excludeId: string | null,
  minSigma: number,
): K5GeodesicResult | null {
  const nbs: { id: string; km: number; coords: readonly number[] }[] = [];
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    if (excludeId !== null && ref.id === excludeId) continue;
    nbs.push({
      id: ref.id,
      km: haversineDistanceKm(lat, lon, ref.lat, ref.lon),
      coords: ref.coords,
    });
  }
  if (nbs.length === 0) return null;
  nbs.sort((a, b) => (a.km !== b.km ? a.km - b.km : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const k = Math.min(SITE_STRATUM_POOL_CONSTANTS.k5NeighborCount, nbs.length);
  const top = nbs.slice(0, k);
  const mu = new Array<number>(25).fill(0);
  let wSum = 0;
  for (let i = 0; i < k; i++) {
    const w = 1 / Math.max(50, top[i].km);
    wSum += w;
    for (let d = 0; d < 25; d++) mu[d] += w * top[i].coords[d];
  }
  for (let d = 0; d < 25; d++) mu[d] = z0(mu[d] / wSum);
  const nbDists = top.map(nb => euclidean25(nb.coords, mu));
  const sigma = Math.max(medianOf(nbDists), minSigma);
  const residual = z0(euclidean25(coords, mu));
  return { mu, sigma, residual, nearestKm: z0(top[0].km) };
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
 * Compile named `n = 1` ancient burials into clean, zero-anomaly 3-tier (`Q-01..Q-18`)
 * kin-pruned, mixed-cemetery-split, MAD-trimmed, regionally concordant site-stratum anchors:
 *  - Tier 1 (`n >= 3`): full site-stratum pool (`w = n_eff / (n_eff + 3.0)`, `D_M^2 <= 29.59`)
 *  - Tier 2 (`n = 2`): concordant unrelated `>= 100k`-SNP pair (`d_25 <= 0.045`, `w = 2 / 7`, `D_M^2 <= 22.0` + `k=5`)
 *  - Tier 3 (`n = 1`): high-coverage `>= 200k`-SNP gap fill strictly `> 60 km` from Tier 1/2 (`D_M^2 <= 18.0`,
 *    `k=5` geodesic concordance, Empirical Bayes shrinkage toward `mu_k5`, `w = 1 / 8`)
 *  - `Q-18` Quarantine: all outliers, travelers, enclaves, and discordant candidates remain `excludeFromKde = true`
 *    with `tier = 'quarantined_traveler'` and exact `0.000000` KDE/Kriging delta.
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
  const enableThreeTier = options.enableThreeTier ?? true;
  const tier3MinGapKm = options.tier3MinGapKm ?? SITE_STRATUM_POOL_CONSTANTS.tier3MinGapFromTier12Km;
  const tier2MinSnps = options.tier2MinSnps ?? SITE_STRATUM_POOL_CONSTANTS.tier2PairMinSnps;
  const tier3MinSnps = options.tier3MinSnps ?? SITE_STRATUM_POOL_CONSTANTS.tier3FillMinSnps;
  const tier2MaxPairDist = options.tier2MaxPairwiseDistance25d ?? SITE_STRATUM_POOL_CONSTANTS.tier2MaxPairwiseDistance25d;
  const maxC14Span = options.maxNonPrehistoricC14SpanYears ?? SITE_STRATUM_POOL_CONSTANTS.maxNonPrehistoricC14SpanYears;
  const tier23MaxC14Span =
    options.tier23MaxNonPrehistoricC14SpanYears ?? SITE_STRATUM_POOL_CONSTANTS.tier23MaxNonPrehistoricC14SpanYears;
  const allowLegacyTrackATier3 = options.allowLegacyTrackATier3 ?? false;
  const tier3LocalCorrobD25 = options.tier3LocalCorroborationD25 ?? 0.045;
  const allowSparseCrossEpochReference = options.allowSparseCrossEpochReference ?? false;
  const allowDistinctTemporalStrataAtSameSite = options.allowDistinctTemporalStrataAtSameSite ?? false;
  const useP001MahalanobisForTier23 = options.useP001MahalanobisForTier23 ?? false;
  const calibrateDeepDivergenceScopes = options.calibrateDeepDivergenceScopes ?? false;
  const subStratumSpanYears = options.subStratumSpanYears;
  const allowTier2CoverageInTier1Pools = options.allowTier2CoverageInTier1Pools ?? false;
  const allowTier2CoverageInTier2Pairs = options.allowTier2CoverageInTier2Pairs ?? false;
  const allowTier2CoverageInTier3GapFill = options.allowTier2CoverageInTier3GapFill ?? false;
  const localCorroborationMaxKm = options.localCorroborationMaxKm ?? 600;
  const allowTier3SubStratumSplit = options.allowTier3SubStratumSplit ?? false;
  const allowPooledLowCoverageTier1 = options.allowPooledLowCoverageTier1 ?? false;
  const pooledLowCovMinBurialSnps =
    options.pooledLowCovMinBurialSnps ?? SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMinBurialSnps;
  const pooledLowCovMinSumSnps =
    options.pooledLowCovMinSumSnps ?? SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMinSumSnps;
  const pooledLowCovMaxMad25d =
    options.pooledLowCovMaxMad25d ?? SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMaxMad25d;
  const pooledLowCovMaxMedDist25d =
    options.pooledLowCovMaxMedDist25d ?? SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMaxMedDist25d;
  const pooledLowCovMinAlphaLsq =
    options.pooledLowCovMinAlphaLsq ?? SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMinAlphaLsq;
  const admitTier2CovToPool =
    allowTier2CoverageInTier1Pools || (enableThreeTier && (allowTier2CoverageInTier2Pairs || allowTier2CoverageInTier3GapFill));
  const tier2MahaThreshold = useP001MahalanobisForTier23
    ? SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisChi2Threshold
    : SITE_STRATUM_POOL_CONSTANTS.tier2MahalanobisChi2Threshold;
  const tier3MahaThreshold = useP001MahalanobisForTier23
    ? SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisChi2Threshold
    : SITE_STRATUM_POOL_CONSTANTS.tier3MahalanobisChi2Threshold;
  const scopeLooT1 = (sc: RegionalWorldScopeId): number =>
    calibrateDeepDivergenceScopes ? (DEEP_DIVERGENCE_LOO_CEILINGS[sc]?.t1 ?? 0.40) : 0.40;
  const scopeK5T2 = (sc: RegionalWorldScopeId): number =>
    calibrateDeepDivergenceScopes
      ? (DEEP_DIVERGENCE_LOO_CEILINGS[sc]?.t2 ?? SITE_STRATUM_POOL_CONSTANTS.tier2K5MaxResidual25d)
      : SITE_STRATUM_POOL_CONSTANTS.tier2K5MaxResidual25d;
  const scopeLooT2 = (sc: RegionalWorldScopeId): number =>
    calibrateDeepDivergenceScopes ? (DEEP_DIVERGENCE_LOO_CEILINGS[sc]?.t2 ?? 0.110) : 0.110;
  const scopeK5T3 = (sc: RegionalWorldScopeId): number =>
    calibrateDeepDivergenceScopes
      ? (DEEP_DIVERGENCE_LOO_CEILINGS[sc]?.t3 ?? SITE_STRATUM_POOL_CONSTANTS.tier3K5MaxResidual25d)
      : SITE_STRATUM_POOL_CONSTANTS.tier3K5MaxResidual25d;
  const scopeLooT3 = (sc: RegionalWorldScopeId): number =>
    calibrateDeepDivergenceScopes ? (DEEP_DIVERGENCE_LOO_CEILINGS[sc]?.t3 ?? 0.075) : 0.075;
  if (!Number.isFinite(maxSiteRadiusKm) || maxSiteRadiusKm <= 0) throw new RangeError('Invalid maxSiteRadiusKm');
  if (!Number.isFinite(maxTemporalSpanYears) || maxTemporalSpanYears < 0) throw new RangeError('Invalid maxTemporalSpanYears');
  if (!Number.isFinite(mixedCut) || mixedCut <= 0) throw new RangeError('Invalid mixedCemeteryCut25d');
  if (
    subStratumSpanYears !== undefined &&
    (!Number.isFinite(subStratumSpanYears) || subStratumSpanYears < 50 || subStratumSpanYears > maxTemporalSpanYears)
  ) {
    throw new RangeError(`subStratumSpanYears must be in [50, ${maxTemporalSpanYears}]`);
  }
  if (!Number.isInteger(minEffectiveN) || minEffectiveN < SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor) {
    throw new RangeError(`minEffectiveN must be an integer >= ${SITE_STRATUM_POOL_CONSTANTS.minEffectiveNForAnchor}`);
  }
  if (!Number.isFinite(tier3MinGapKm) || tier3MinGapKm < 0) throw new RangeError('Invalid tier3MinGapKm');
  const minAllowedT2Snps = allowTier2CoverageInTier2Pairs
    ? SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps
    : SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps;
  const minAllowedT3Snps = allowTier2CoverageInTier3GapFill
    ? SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps
    : SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps;
  if (!Number.isFinite(tier2MinSnps) || tier2MinSnps < minAllowedT2Snps) {
    throw new RangeError(`tier2MinSnps must be >= ${minAllowedT2Snps}`);
  }
  if (!Number.isFinite(tier3MinSnps) || tier3MinSnps < minAllowedT3Snps) {
    throw new RangeError(`tier3MinSnps must be >= ${minAllowedT3Snps}`);
  }
  if (!Number.isFinite(tier2MaxPairDist) || tier2MaxPairDist <= 0 || tier2MaxPairDist > 0.065) {
    throw new RangeError('tier2MaxPairwiseDistance25d must be in (0, 0.065]');
  }
  if (!Number.isFinite(maxC14Span) || maxC14Span <= 0 || maxC14Span > 1000) {
    throw new RangeError('maxNonPrehistoricC14SpanYears must be in (0, 1000]');
  }
  if (!Number.isFinite(tier23MaxC14Span) || tier23MaxC14Span <= 0 || tier23MaxC14Span > 1000) {
    throw new RangeError('tier23MaxNonPrehistoricC14SpanYears must be in (0, 1000]');
  }
  if (!Number.isFinite(tier3LocalCorrobD25) || tier3LocalCorrobD25 <= 0 || tier3LocalCorrobD25 > 0.065) {
    throw new RangeError('tier3LocalCorroborationD25 must be in (0, 0.065]');
  }
  if (!Number.isFinite(localCorroborationMaxKm) || localCorroborationMaxKm < 200 || localCorroborationMaxKm > 1500) {
    throw new RangeError('localCorroborationMaxKm must be in [200, 1500]');
  }
  if (
    !Number.isFinite(pooledLowCovMinBurialSnps) ||
    pooledLowCovMinBurialSnps < 10_000 ||
    pooledLowCovMinBurialSnps > SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps
  ) {
    throw new RangeError(`pooledLowCovMinBurialSnps must be in [10000, ${SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps}]`);
  }
  if (!Number.isFinite(pooledLowCovMinSumSnps) || pooledLowCovMinSumSnps < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps) {
    throw new RangeError(`pooledLowCovMinSumSnps must be >= ${SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps}`);
  }
  if (!Number.isFinite(pooledLowCovMaxMad25d) || pooledLowCovMaxMad25d <= 0 || pooledLowCovMaxMad25d > 0.025) {
    throw new RangeError('pooledLowCovMaxMad25d must be in (0, 0.025]');
  }
  if (!Number.isFinite(pooledLowCovMaxMedDist25d) || pooledLowCovMaxMedDist25d <= 0 || pooledLowCovMaxMedDist25d > 0.065) {
    throw new RangeError('pooledLowCovMaxMedDist25d must be in (0, 0.065]');
  }
  if (
    !Number.isFinite(pooledLowCovMinAlphaLsq) ||
    pooledLowCovMinAlphaLsq < 0.90 ||
    pooledLowCovMinAlphaLsq > SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq
  ) {
    throw new RangeError(`pooledLowCovMinAlphaLsq must be in [0.90, ${SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq}]`);
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < burials.length; i++) {
    validateBurialInput(burials[i], i);
    if (seenIds.has(burials[i].id)) throw new RangeError(`Duplicate burial id "${burials[i].id}"`);
    seenIds.add(burials[i].id);
  }

  // Stage 1: Eligibility & hard rejects
  interface MutableBurialState {
    readonly input: SiteBurialInput;
    readonly contamPct: number | null;
    rejected: boolean;
    lowCoverageFlag: boolean;
    kinPrunedFromAnchor: boolean;
    localTrimOutlier: boolean;
    isOutlier: boolean;
    isMinorityDiasporaEnclave: boolean;
    excludeFromKde: boolean;
    tier1Eligible: boolean;
    tier: SiteAnchorTier | 'unassigned';
    assignedAnchorId: string | null;
    reasons: string[];
  }

  const states = new Map<string, MutableBurialState>();
  const nonRejected: SiteBurialInput[] = [];
  const tier1ByCell = new Map<string, SiteBurialInput[]>();
  const tier23LowCovByCell = new Map<string, SiteBurialInput[]>();
  const pooledLowCovByCell = new Map<string, SiteBurialInput[]>();
  const allByCell = new Map<string, number>();
  const rejByCell = new Map<string, number>();
  const minHardSnps = allowPooledLowCoverageTier1
    ? pooledLowCovMinBurialSnps
    : SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps;
  const minHardAlpha = allowPooledLowCoverageTier1
    ? pooledLowCovMinAlphaLsq
    : SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq;

  for (const b of burials) {
    const cellKey = `${b.epoch}|${b.worldScope}`;
    allByCell.set(cellKey, (allByCell.get(cellKey) ?? 0) + 1);
    const contam = resolveContaminationPct(b);
    const labelText = `${b.id} ${b.groupId} ${b.display ?? ''} ${b.site}`;
    const reasons: string[] = [];
    let rejected = false;
    let lowCov = false;
    let isPooledSubTier2 = false;
    let isOutlier = Boolean(b.isOutlier);
    const isEnclave = Boolean(b.isMinorityDiasporaEnclave) || DIASPORA_ENCLAVE_LABEL_RE.test(labelText);
    let travelerFlagged = false;

    if (b.snpCount !== undefined && b.snpCount !== null && b.snpCount < minHardSnps) {
      rejected = true;
      reasons.push(allowPooledLowCoverageTier1 ? 'hard_reject_snp_lt_pooled_min' : 'hard_reject_snp_lt_30k');
    }
    if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < minHardAlpha) {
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
      if (
        allowPooledLowCoverageTier1 &&
        ((b.snpCount !== undefined && b.snpCount !== null && b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier2MinSnps) ||
          (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq))
      ) {
        isPooledSubTier2 = true;
        lowCov = true;
      }
      if (b.snpCount === undefined || b.snpCount === null) {
        if (!b.isLegacyTrackA) {
          exclude = true;
          reasons.push('missing_snp_count');
        }
      } else if (b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps) {
        lowCov = true;
        if (!admitTier2CovToPool && !allowPooledLowCoverageTier1) {
          exclude = true;
          reasons.push('tier2_low_coverage');
        }
      }
      if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < SITE_STRATUM_POOL_CONSTANTS.tier1MinAlphaLsq) {
        lowCov = true;
        if (!admitTier2CovToPool && !allowPooledLowCoverageTier1) {
          exclude = true;
          reasons.push('tier2_alpha_lsq');
        }
      }
      if (contam !== null && contam > SITE_STRATUM_POOL_CONSTANTS.tier1MaxContaminationPct) {
        exclude = true;
        reasons.push('contamination_gt_3pct');
      }
      if (b.epoch !== 'prehistoric' && b.cal14cMaxCe - b.cal14cMinCe > maxC14Span) {
        exclude = true;
        reasons.push('c14_span_gt_500yr');
      }
      if (WGA_LABEL_RE.test(labelText)) {
        exclude = true;
        reasons.push('wga_library');
      }
      const isEarlyModernRoopkund =
        (b.epoch === 'early_modern' || b.dateMeanCe >= 1500) &&
        (ROOPKUND_SITE_RE.test(b.site) || ROOPKUND_SITE_RE.test(b.groupId) || ROOPKUND_SITE_RE.test(b.display ?? ''));
      if (
        isOutlier ||
        isEarlyModernRoopkund ||
        OUTLIER_LABEL_RE.test(b.groupId) ||
        OUTLIER_LABEL_RE.test(b.display ?? '') ||
        MIGRANT_LABEL_RE.test(b.groupId) ||
        MIGRANT_LABEL_RE.test(b.display ?? '')
      ) {
        isOutlier = true;
        travelerFlagged = true;
        exclude = true;
        reasons.push('outlier_label_or_flag');
      }
      if (isEnclave) {
        travelerFlagged = true;
        exclude = true;
        reasons.push('minority_diaspora_enclave');
      }
      const hasContextQuarantine =
        QUARANTINE_CONTEXT_RE.test(labelText) ||
        (b.contextTags?.some(
          (t: string) => typeof t === 'string' && QUARANTINE_CONTEXT_TAGS.has(t.trim().toLowerCase()),
        ) ?? false);
      if (hasContextQuarantine) {
        travelerFlagged = true;
        exclude = true;
        reasons.push('quarantined_context');
      }
    } else {
      rejByCell.set(cellKey, (rejByCell.get(cellKey) ?? 0) + 1);
    }

    const tier1Eligible = !rejected && !exclude && !isPooledSubTier2 && (!lowCov || allowTier2CoverageInTier1Pools);
    const tier23LowCovEligible =
      !rejected && !exclude && !isPooledSubTier2 && lowCov && !allowTier2CoverageInTier1Pools && admitTier2CovToPool;
    const pooledLowCovEligible =
      !rejected &&
      !exclude &&
      allowPooledLowCoverageTier1 &&
      (isPooledSubTier2 || (lowCov && !allowTier2CoverageInTier1Pools && !admitTier2CovToPool)) &&
      b.snpCount !== undefined &&
      b.snpCount !== null;
    states.set(b.id, {
      input: b,
      contamPct: contam,
      rejected,
      lowCoverageFlag: lowCov,
      kinPrunedFromAnchor: false,
      localTrimOutlier: false,
      isOutlier,
      isMinorityDiasporaEnclave: isEnclave,
      excludeFromKde: true,
      tier1Eligible,
      tier: travelerFlagged ? 'quarantined_traveler' : 'unassigned',
      assignedAnchorId: null,
      reasons,
    });
    if (tier1Eligible) {
      const list = tier1ByCell.get(cellKey);
      if (list) list.push(b);
      else tier1ByCell.set(cellKey, [b]);
    } else if (tier23LowCovEligible) {
      const list = tier23LowCovByCell.get(cellKey);
      if (list) list.push(b);
      else tier23LowCovByCell.set(cellKey, [b]);
    } else if (pooledLowCovEligible) {
      const list = pooledLowCovByCell.get(cellKey);
      if (list) list.push(b);
      else pooledLowCovByCell.set(cellKey, [b]);
    }
  }

  // Stage 2: Global direct-edge kinship graph validation (hub-chain refusal)
  const kinAdj = buildValidatedKinshipAdjacency(nonRejected);

  // Stage 3 & 4: Spatial (<=10km) -> Temporal (<=200yr) -> Culture -> 25D UPGMA (<=0.075) -> Kin MIS -> >2.5 MAD trim
  interface MutableAnchor {
    readonly id: string;
    readonly epoch: SiteStratumEpoch;
    readonly worldScope: RegionalWorldScopeId;
    readonly country: string;
    readonly site: string;
    readonly cultureTag: string;
    anchorTier: SiteAnchorTier;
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
    ebShrinkageAlpha: number;
    isOutlier: boolean;
    excludeFromKde: boolean;
    quarantineReason: string | null;
    mahalanobisD2: number | null;
    crossScopeMargin: number | null;
    k5GeodesicResidual: number | null;
    nearestTier12Km: number | null;
    readonly memberIds: string[];
    coords: number[];
  }

  interface Tier3Candidate {
    readonly burial: SiteBurialInput;
    readonly cultureTag: string;
    readonly rawClusterSize: number;
    readonly kinPrunedCount: number;
    readonly trimmedOutlierCount: number;
  }

  const tier12Candidates: MutableAnchor[] = [];
  const tier3CandidatesByCell = new Map<string, Tier3Candidate[]>();
  const anchorSeqByCell = new Map<string, number>();
  let kinPrunedTotal = 0;
  let localTrimTotal = 0;
  const sortedCellKeys = [
    ...new Set([...tier1ByCell.keys(), ...tier23LowCovByCell.keys(), ...pooledLowCovByCell.keys()]),
  ].sort();

  const tier2MinAlpha = allowTier2CoverageInTier2Pairs
    ? SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq
    : SITE_STRATUM_POOL_CONSTANTS.tier1MinAlphaLsq;
  const tier3MinAlpha = allowTier2CoverageInTier3GapFill
    ? SITE_STRATUM_POOL_CONSTANTS.tier2MinAlphaLsq
    : SITE_STRATUM_POOL_CONSTANTS.tier1MinAlphaLsq;

  const passesTier2Burial = (b: SiteBurialInput): boolean => {
    const st = states.get(b.id)!;
    if (b.snpCount === undefined || b.snpCount === null) {
      if (!b.isLegacyTrackA) return false;
    } else if (b.snpCount < tier2MinSnps) {
      return false;
    }
    if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < tier2MinAlpha) {
      return false;
    }
    if (st.contamPct !== null && st.contamPct > SITE_STRATUM_POOL_CONSTANTS.tier2PairMaxContaminationPct) return false;
    if (b.epoch !== 'prehistoric' && b.cal14cMaxCe - b.cal14cMinCe > tier23MaxC14Span) {
      return false;
    }
    return true;
  };

  const passesTier3Burial = (b: SiteBurialInput): boolean => {
    const st = states.get(b.id)!;
    if (b.snpCount === undefined || b.snpCount === null) {
      if (!(allowLegacyTrackATier3 && b.isLegacyTrackA)) return false;
    } else if (b.snpCount < tier3MinSnps) {
      return false;
    }
    if (b.alphaLsq !== undefined && b.alphaLsq !== null && b.alphaLsq < tier3MinAlpha) {
      return false;
    }
    if (st.contamPct !== null && st.contamPct > SITE_STRATUM_POOL_CONSTANTS.tier3FillMaxContaminationPct) return false;
    if (b.epoch !== 'prehistoric' && b.cal14cMaxCe - b.cal14cMinCe > tier23MaxC14Span) {
      return false;
    }
    return true;
  };

  const buildAnchorRecord = (
    survivors: readonly SiteBurialInput[],
    anchorTier: SiteAnchorTier,
    ct: string,
    rawClusterSize: number,
    kinPrunedCount: number,
    trimmedOutlierCount: number,
    cellKey: string,
  ): MutableAnchor => {
    const seq = (anchorSeqByCell.get(cellKey) ?? 0) + 1;
    anchorSeqByCell.set(cellKey, seq);
    const effectiveN = survivors.length;
    const anchorId = `ssa_${survivors[0].epoch}_${survivors[0].worldScope}_${String(seq).padStart(4, '0')}`;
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

    return {
      id: anchorId,
      epoch: survivors[0].epoch,
      worldScope: survivors[0].worldScope,
      country: primaryCountry,
      site: primarySite,
      cultureTag: ct,
      anchorTier,
      lat: z0(latSum / effectiveN),
      lon: z0(circularMeanLon(lons)),
      dateMeanCe: z0(Math.round(dateSum / effectiveN)),
      cal14cMinCe: z0(minC14),
      cal14cMaxCe: z0(maxC14),
      n: effectiveN,
      rawClusterSize,
      kinPrunedCount,
      trimmedOutlierCount,
      effectiveN,
      empiricalBayesWeight: computeEmpiricalBayesWeight(effectiveN, anchorTier),
      ebShrinkageAlpha: 1.0,
      isOutlier: false,
      excludeFromKde: false,
      quarantineReason: null,
      mahalanobisD2: null,
      crossScopeMargin: null,
      k5GeodesicResidual: null,
      nearestTier12Km: null,
      memberIds,
      coords: meanCoords,
    };
  };

  const isValidTier2Pair = (pair: readonly SiteBurialInput[]): boolean =>
    pair.length === 2 &&
    passesTier2Burial(pair[0]) &&
    passesTier2Burial(pair[1]) &&
    euclidean25(pair[0].coords!, pair[1].coords!) <= tier2MaxPairDist;

  const findBestTier2Pair = (poolBurials: readonly SiteBurialInput[]): readonly SiteBurialInput[] | null => {
    const elig = poolBurials
      .filter(passesTier2Burial)
      .sort((a, b) => ((b.snpCount ?? 0) !== (a.snpCount ?? 0) ? (b.snpCount ?? 0) - (a.snpCount ?? 0) : a.id < b.id ? -1 : 1));
    if (elig.length < 2) return null;
    for (let i = 0; i < elig.length; i++) {
      for (let j = i + 1; j < elig.length; j++) {
        if (euclidean25(elig[i].coords!, elig[j].coords!) <= tier2MaxPairDist) {
          return [elig[i], elig[j]];
        }
      }
    }
    return null;
  };

  for (const cellKey of sortedCellKeys) {
    const highCovBurials = tier1ByCell.get(cellKey) ?? [];
    const lowCovBurials = tier23LowCovByCell.get(cellKey) ?? [];
    const hasSplitLowCov = lowCovBurials.length > 0;
    const t12ConsumedIds = new Set<string>();
    const t12KeptIds = new Set<string>();
    const pass1SplitTier3Ids = new Set<string>();
    const t12Pass1Anchors: { readonly anchor: MutableAnchor; readonly minDateMeanCe: number; readonly maxDateMeanCe: number }[] = [];

    const runCellPass = (
      passBurials: readonly SiteBurialInput[],
      passMode: 'all' | 'high_cov_only' | 'tier23_lowcov',
    ): void => {
      if (passBurials.length === 0) return;
      const spatialClusters = clusterSpatialCompleteLinkage(passBurials, maxSiteRadiusKm);

      for (const spCluster of spatialClusters) {
        const tempClusters = partitionTemporalWindow(spCluster, maxTemporalSpanYears);
        for (const tmpCluster of tempClusters) {
          const byCulture = new Map<string, SiteBurialInput[]>();
          for (const b of tmpCluster) {
            const ct = normalizeCultureTag(b);
            const list = byCulture.get(ct);
            if (list) list.push(b);
            else byCulture.set(ct, [b]);
          }
          const sortedCultures = [...byCulture.keys()].sort();

          const processStratumCluster = (rawSub: readonly SiteBurialInput[], ct: string): void => {
            const { keptIds, prunedIds } = greedyDirectKinshipMis(rawSub, kinAdj);
            const keptSet = new Set(keptIds);
            const unrelated = rawSub.filter(b => keptSet.has(b.id));
            const { kept: survivors, trimmedIds } = iterativeLocalMadTrim(unrelated, minEffectiveN);

            if (passMode === 'high_cov_only') {
              const isHighT1 = survivors.length >= minEffectiveN;
              const isHighT2 = !isHighT1 && enableThreeTier && isValidTier2Pair(survivors);
              if (!isHighT1 && !isHighT2) return;
              for (const b of rawSub) t12ConsumedIds.add(b.id);
              for (const b of survivors) t12KeptIds.add(b.id);
              for (const pid of prunedIds) {
                const st = states.get(pid);
                if (st) {
                  st.kinPrunedFromAnchor = true;
                  st.reasons.push('kin_pruned_direct');
                  kinPrunedTotal += 1;
                }
              }
              for (const tid of trimmedIds) {
                const st = states.get(tid);
                if (st) {
                  st.localTrimOutlier = true;
                  st.isOutlier = true;
                  st.tier = 'quarantined_traveler';
                  st.reasons.push('local_mad_trim');
                  localTrimTotal += 1;
                }
              }
              const rec = buildAnchorRecord(
                survivors,
                isHighT1 ? 'tier1_site_pool' : 'tier2_concordant_pair',
                ct,
                rawSub.length,
                prunedIds.length,
                trimmedIds.size,
                cellKey,
              );
              tier12Candidates.push(rec);
              let minMemberD = Infinity;
              let maxMemberD = -Infinity;
              for (const b of survivors) {
                if (b.dateMeanCe < minMemberD) minMemberD = b.dateMeanCe;
                if (b.dateMeanCe > maxMemberD) maxMemberD = b.dateMeanCe;
              }
              t12Pass1Anchors.push({ anchor: rec, minDateMeanCe: minMemberD, maxDateMeanCe: maxMemberD });
              return;
            }

            for (const pid of prunedIds) {
              const st = states.get(pid);
              if (st) {
                st.kinPrunedFromAnchor = true;
                st.reasons.push('kin_pruned_direct');
                kinPrunedTotal += 1;
              }
            }
            for (const tid of trimmedIds) {
              const st = states.get(tid);
              if (st) {
                st.localTrimOutlier = true;
                st.isOutlier = true;
                st.tier = 'quarantined_traveler';
                st.reasons.push('local_mad_trim');
                localTrimTotal += 1;
              }
            }

            if (passMode === 'all' && survivors.length >= minEffectiveN) {
              tier12Candidates.push(
                buildAnchorRecord(survivors, 'tier1_site_pool', ct, rawSub.length, prunedIds.length, trimmedIds.size, cellKey),
              );
              return;
            }
            if (!enableThreeTier) {
              for (const b of survivors) {
                const st = states.get(b.id);
                if (st) st.reasons.push('effective_n_lt_3');
              }
              return;
            }
            const t2Pair = isValidTier2Pair(survivors)
              ? survivors
              : passMode === 'tier23_lowcov' && allowTier2CoverageInTier2Pairs && survivors.length > 2
                ? findBestTier2Pair(survivors)
                : null;
            if (t2Pair) {
              const pairIds = new Set(t2Pair.map(b => b.id));
              for (const b of survivors) {
                if (!pairIds.has(b.id)) {
                  const st = states.get(b.id);
                  if (st) {
                    if (st.lowCoverageFlag && !allowTier2CoverageInTier1Pools) {
                      st.reasons.push(
                        b.snpCount !== undefined && b.snpCount !== null && b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps
                          ? 'tier2_low_coverage'
                          : 'tier2_alpha_lsq',
                      );
                    } else {
                      st.reasons.push('effective_n_lt_3');
                    }
                  }
                }
              }
              tier12Candidates.push(
                buildAnchorRecord(t2Pair, 'tier2_concordant_pair', ct, rawSub.length, prunedIds.length, trimmedIds.size, cellKey),
              );
              return;
            }
            const t3Eligible = survivors
              .filter(passesTier3Burial)
              .sort((a, b) => ((b.snpCount ?? 0) !== (a.snpCount ?? 0) ? (b.snpCount ?? 0) - (a.snpCount ?? 0) : a.id < b.id ? -1 : 1));
            if (t3Eligible.length > 0) {
              const chosen = t3Eligible[0];
              let arr = tier3CandidatesByCell.get(cellKey);
              if (!arr) { arr = []; tier3CandidatesByCell.set(cellKey, arr); }
              arr.push({
                burial: chosen,
                cultureTag: ct,
                rawClusterSize: rawSub.length,
                kinPrunedCount: prunedIds.length,
                trimmedOutlierCount: trimmedIds.size,
              });
              for (const b of survivors) {
                if (b.id !== chosen.id) states.get(b.id)?.reasons.push('effective_n_lt_3');
              }
            } else {
              for (const b of survivors) {
                const st = states.get(b.id);
                if (st) {
                  if (st.lowCoverageFlag && !allowTier2CoverageInTier1Pools) {
                    st.reasons.push(
                      b.snpCount !== undefined && b.snpCount !== null && b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps
                        ? 'tier2_low_coverage'
                        : 'tier2_alpha_lsq',
                    );
                  } else {
                    st.reasons.push('effective_n_lt_3');
                  }
                }
              }
            }
          };

          const canSplitTier3SubStrata =
            allowTier3SubStratumSplit &&
            enableThreeTier &&
            tier3MinGapKm === 0 &&
            allowDistinctTemporalStrataAtSameSite;

          for (const ct of sortedCultures) {
            const cultGroup = byCulture.get(ct)!;
            const upgmaClusters = clusterAverageLinkage25d(cultGroup, mixedCut);

            for (const rawCluster of upgmaClusters) {
              const minSplitClusterLen = canSplitTier3SubStrata ? 2 : 4;
              if (subStratumSpanYears !== undefined && rawCluster.length >= minSplitClusterLen) {
                let minD = Infinity;
                let maxD = -Infinity;
                for (const b of rawCluster) {
                  if (b.dateMeanCe < minD) minD = b.dateMeanCe;
                  if (b.dateMeanCe > maxD) maxD = b.dateMeanCe;
                }
                if (maxD - minD > subStratumSpanYears) {
                  const subParts = partitionTemporalWindow(rawCluster, subStratumSpanYears);
                  if (subParts.length >= 2) {
                    // Pre-verify split yields >= 2 surviving strata whose mean dates are separated by
                    // > subStratumSpanYears while strictly preserving any unsplit Tier-1 or Tier-2 stratum.
                    let unsplitFormsT1 = false;
                    let unsplitFormsT2 = false;
                    let unsplitUnrelatedCount = rawCluster.length;
                    if (canSplitTier3SubStrata) {
                      const { keptIds: uk } = greedyDirectKinshipMis(rawCluster, kinAdj);
                      unsplitUnrelatedCount = uk.length;
                      const ukSet = new Set(uk);
                      const { kept: uSurv } = iterativeLocalMadTrim(rawCluster.filter(b => ukSet.has(b.id)), minEffectiveN);
                      unsplitFormsT1 = passMode !== 'tier23_lowcov' && uSurv.length >= minEffectiveN;
                      unsplitFormsT2 =
                        !unsplitFormsT1 &&
                        enableThreeTier &&
                        Boolean(
                          isValidTier2Pair(uSurv)
                            ? uSurv
                            : passMode === 'tier23_lowcov' && allowTier2CoverageInTier2Pairs && uSurv.length > 2
                              ? findBestTier2Pair(uSurv)
                              : null,
                        );
                    }
                    const survMeans: number[] = [];
                    const pendingSplitT3Ids: string[] = [];
                    let subT1Count = 0;
                    let subT2Count = 0;
                    for (const sp of subParts) {
                      const { keptIds: sk } = greedyDirectKinshipMis(sp, kinAdj);
                      const skSet = new Set(sk);
                      const spUnrel = sp.filter(b => skSet.has(b.id));
                      const { kept: spSurv } = iterativeLocalMadTrim(spUnrel, minEffectiveN);
                      if (passMode !== 'tier23_lowcov' && spSurv.length >= minEffectiveN) {
                        subT1Count += 1;
                        survMeans.push(Math.round(spSurv.reduce((acc, b) => acc + b.dateMeanCe, 0) / spSurv.length));
                      } else if (enableThreeTier) {
                        const spPair = isValidTier2Pair(spSurv)
                          ? spSurv
                          : passMode === 'tier23_lowcov' && allowTier2CoverageInTier2Pairs && spSurv.length > 2
                            ? findBestTier2Pair(spSurv)
                            : null;
                        if (spPair) {
                          subT2Count += 1;
                          survMeans.push(Math.round(spPair.reduce((acc, b) => acc + b.dateMeanCe, 0) / spPair.length));
                        } else if (canSplitTier3SubStrata) {
                          const t3Sp = spSurv
                            .filter(passesTier3Burial)
                            .sort((a, b) =>
                              (b.snpCount ?? 0) !== (a.snpCount ?? 0)
                                ? (b.snpCount ?? 0) - (a.snpCount ?? 0)
                                : a.id < b.id
                                  ? -1
                                  : a.id > b.id
                                    ? 1
                                    : 0,
                            );
                          if (t3Sp.length > 0) {
                            survMeans.push(Math.round(t3Sp[0].dateMeanCe));
                            if (passMode === 'high_cov_only') {
                              pendingSplitT3Ids.push(t3Sp[0].id);
                            }
                          }
                        }
                      }
                    }
                    survMeans.sort((a, b) => a - b);
                    let wellSeparated =
                      unsplitUnrelatedCount >= 2 &&
                      survMeans.length >= 2 &&
                      (!unsplitFormsT1 || subT1Count >= 1) &&
                      (!unsplitFormsT2 || subT1Count + subT2Count >= 1);
                    for (let mi = 1; mi < survMeans.length && wellSeparated; mi++) {
                      if (survMeans[mi] - survMeans[mi - 1] <= subStratumSpanYears) wellSeparated = false;
                    }
                    if (wellSeparated) {
                      if (passMode === 'high_cov_only') {
                        for (const id of pendingSplitT3Ids) pass1SplitTier3Ids.add(id);
                      }
                      for (const sp of subParts) processStratumCluster(sp, ct);
                      continue;
                    }
                  }
                }
              }
              processStratumCluster(rawCluster, ct);
            }
          }
        }
      }
    };

    if (!hasSplitLowCov) {
      runCellPass(highCovBurials, 'all');
    } else {
      // Strictly resolve high-coverage Tier-1 pools and high-coverage Tier-2 pairs first so 30k-50k burials
      // never shatter spatial clusters, collapse subStratumSpanYears splits, shift MAD cutoffs, or erase pairs.
      runCellPass(highCovBurials, 'high_cov_only');
      const rawRemaining = [...highCovBurials.filter(b => !t12ConsumedIds.has(b.id)), ...lowCovBurials];
      const pass2TimeWindow = subStratumSpanYears ?? maxTemporalSpanYears;
      const remaining: SiteBurialInput[] = [];
      for (const b of rawRemaining) {
        // Cross-pass Q-06 direct-edge kinship pruning against Pass-1 admitted survivors
        const neighbors = kinAdj.get(b.id);
        let hasPass1Kin = false;
        if (neighbors) {
          for (const tgt of neighbors) {
            if (t12KeptIds.has(tgt)) {
              hasPass1Kin = true;
              break;
            }
          }
        }
        if (hasPass1Kin) {
          const st = states.get(b.id);
          if (st) {
            st.kinPrunedFromAnchor = true;
            st.reasons.push('kin_pruned_direct');
            kinPrunedTotal += 1;
          }
          continue;
        }
        // Suppress co-located same-stratum low-coverage duplicates over Pass-1 anchors (using each Pass-1
        // anchor's exact member [minDateMeanCe, maxDateMeanCe] span) so Pass 2 never emits a duplicate
        // co-located Tier-2 anchor or self-corroborates a discordant site. High-coverage Tier-3 sub-strata
        // already verified > subStratumSpanYears apart in Pass 1 are forwarded intact to Pass 2 + Stage 5D/5E.
        const bCult = normalizeCultureTag(b);
        const overlapsPass1 =
          !pass1SplitTier3Ids.has(b.id) &&
          t12Pass1Anchors.some(
            pa =>
              haversineDistanceKm(b.lat, b.lon, pa.anchor.lat, pa.anchor.lon) <= maxSiteRadiusKm &&
              b.dateMeanCe >= pa.minDateMeanCe - pass2TimeWindow &&
              b.dateMeanCe <= pa.maxDateMeanCe + pass2TimeWindow &&
              bCult === pa.anchor.cultureTag &&
              euclidean25(b.coords!, pa.anchor.coords) <= mixedCut,
          );
        if (overlapsPass1) {
          const st = states.get(b.id);
          if (st) {
            if (st.lowCoverageFlag) {
              st.reasons.push(
                b.snpCount !== undefined && b.snpCount !== null && b.snpCount < SITE_STRATUM_POOL_CONSTANTS.tier1MinSnps
                  ? 'tier2_low_coverage'
                  : 'tier2_alpha_lsq',
              );
            } else {
              st.reasons.push('effective_n_lt_3');
            }
          }
          continue;
        }
        remaining.push(b);
      }
      runCellPass(remaining, 'tier23_lowcov');
    }

    const pooledLowCovBurials = pooledLowCovByCell.get(cellKey) ?? [];
    const pass3TriggerBurials = allowTier2CoverageInTier1Pools
      ? pooledLowCovBurials
      : [...pooledLowCovBurials, ...lowCovBurials];
    if (allowPooledLowCoverageTier1 && pass3TriggerBurials.length > 0) {
      const pass3TriggerIdSet = new Set(pass3TriggerBurials.map(b => b.id));
      const pooledSiteRadiusKm = Math.min(maxSiteRadiusKm, SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMaxSiteRadiusKm);
      const pooledTempSpan = Math.min(
        subStratumSpanYears ?? maxTemporalSpanYears,
        SITE_STRATUM_POOL_CONSTANTS.pooledLowCovMaxTemporalSpanYears,
      );
      const cellPass12T1Anchors = tier12Candidates.filter(
        a => `${a.epoch}|${a.worldScope}` === cellKey && a.anchorTier === 'tier1_site_pool',
      );
      const cellPass12T2Anchors = tier12Candidates.filter(
        a => `${a.epoch}|${a.worldScope}` === cellKey && a.anchorTier === 'tier2_concordant_pair',
      );
      const cellPass12T1MemberIds = new Set<string>();
      for (const a of cellPass12T1Anchors) {
        for (const mid of a.memberIds) cellPass12T1MemberIds.add(mid);
      }
      const cellPass12T2MemberIds = new Set<string>();
      for (const a of cellPass12T2Anchors) {
        for (const mid of a.memberIds) cellPass12T2MemberIds.add(mid);
      }
      const promotableStd = [...highCovBurials, ...lowCovBurials].filter(b => {
        if (cellPass12T1MemberIds.has(b.id)) return false;
        const st = states.get(b.id);
        return Boolean(st && !st.localTrimOutlier && !st.kinPrunedFromAnchor);
      });
      const pass3Pool: SiteBurialInput[] = [];
      for (const b of [...promotableStd, ...pooledLowCovBurials]) {
        const nbs = kinAdj.get(b.id);
        let kinToT1 = false;
        if (nbs) {
          for (const tgt of nbs) {
            if (cellPass12T1MemberIds.has(tgt)) {
              kinToT1 = true;
              break;
            }
          }
        }
        if (kinToT1) {
          if (!cellPass12T2MemberIds.has(b.id)) {
            const st = states.get(b.id);
            if (st && !st.kinPrunedFromAnchor) {
              st.kinPrunedFromAnchor = true;
              st.reasons.push('kin_pruned_direct');
              kinPrunedTotal += 1;
            }
          }
          continue;
        }
        const bCult = normalizeCultureTag(b);
        const overlapsT1 = cellPass12T1Anchors.some(
          a =>
            haversineDistanceKm(b.lat, b.lon, a.lat, a.lon) <= pooledSiteRadiusKm &&
            Math.abs(b.dateMeanCe - a.dateMeanCe) <= pooledTempSpan &&
            (bCult === a.cultureTag || bCult === 'unspecified' || a.cultureTag === 'unspecified') &&
            euclidean25(b.coords!, a.coords) <= mixedCut,
        );
        if (overlapsT1) continue;
        pass3Pool.push(b);
      }

      const admittedPass3Ids = new Set<string>();
      const spClusters3 = clusterSpatialCompleteLinkage(pass3Pool, pooledSiteRadiusKm);
      for (const sp3 of spClusters3) {
        const tmpClusters3 = partitionTemporalWindow(sp3, pooledTempSpan);
        for (const tmp3 of tmpClusters3) {
          const byCult3 = new Map<string, SiteBurialInput[]>();
          for (const b of tmp3) {
            const ct = normalizeCultureTag(b);
            const list = byCult3.get(ct);
            if (list) list.push(b);
            else byCult3.set(ct, [b]);
          }
          for (const ct of [...byCult3.keys()].sort()) {
            const upgma3 = clusterAverageLinkage25d(byCult3.get(ct)!, mixedCut);
            for (const raw3 of upgma3) {
              if (!raw3.some(b => pass3TriggerIdSet.has(b.id))) continue;
              const { keptIds, prunedIds } = greedyDirectKinshipMis(raw3, kinAdj);
              const keptSet = new Set(keptIds);
              const unrelated3 = raw3.filter(b => keptSet.has(b.id));
              const { kept: surv3Init, trimmedIds } = iterativeLocalMadTrim(unrelated3, minEffectiveN);
              if (surv3Init.length < minEffectiveN) continue;

              // Fixed-point Q-06 direct-kinship exclusion against all non-superseded Pass-1/2
              // Tier-2 anchor members and already-admitted Pass-3 Tier-1 anchor members.
              let surv3 = surv3Init;
              const extraKinPrunedIds: string[] = [];
              let finalSurvivingT2MemberIds = new Set<string>();
              let changed = true;
              while (changed) {
                changed = false;
                const surv3IdSet = new Set(surv3.map(b => b.id));
                const nextSurvivingT2 = new Set<string>();
                for (const t2a of cellPass12T2Anchors) {
                  const supersededNow = t2a.memberIds.some(mid => surv3IdSet.has(mid) || admittedPass3Ids.has(mid));
                  if (!supersededNow) {
                    for (const mid of t2a.memberIds) nextSurvivingT2.add(mid);
                  }
                }
                finalSurvivingT2MemberIds = nextSurvivingT2;
                const nextSurv3: SiteBurialInput[] = [];
                for (const b of surv3) {
                  const nbs = kinAdj.get(b.id);
                  let hasKinConflict = false;
                  if (nbs) {
                    for (const tgt of nbs) {
                      if (nextSurvivingT2.has(tgt) || admittedPass3Ids.has(tgt)) {
                        hasKinConflict = true;
                        break;
                      }
                    }
                  }
                  if (hasKinConflict) {
                    extraKinPrunedIds.push(b.id);
                    changed = true;
                  } else {
                    nextSurv3.push(b);
                  }
                }
                surv3 = nextSurv3;
                if (surv3.length < minEffectiveN) break;
              }
              if (surv3.length < minEffectiveN) continue;
              if (!surv3.some(b => pass3TriggerIdSet.has(b.id))) continue;

              let sumSnps = 0;
              for (const b of surv3) {
                sumSnps += typeof b.snpCount === 'number' && Number.isFinite(b.snpCount) ? b.snpCount : 0;
              }
              if (sumSnps < pooledLowCovMinSumSnps) continue;

              const medVec = new Array<number>(25);
              const col = new Array<number>(surv3.length);
              for (let dim = 0; dim < 25; dim++) {
                for (let i = 0; i < surv3.length; i++) col[i] = surv3[i].coords![dim];
                medVec[dim] = medianOf(col);
              }
              const dists = surv3.map(b => euclidean25(b.coords!, medVec));
              const medD = medianOf(dists);
              const mad25d = MAD_NORMAL_SCALE * medianOf(dists.map(d => Math.abs(d - medD)));
              if (medD > pooledLowCovMaxMedDist25d + 1e-12 || mad25d > pooledLowCovMaxMad25d + 1e-12) continue;

              const allPrunedIds = [...prunedIds, ...extraKinPrunedIds];
              let appliedKinPruned = 0;
              for (const pid of allPrunedIds) {
                if (finalSurvivingT2MemberIds.has(pid)) continue;
                const st = states.get(pid);
                if (st && !st.kinPrunedFromAnchor) {
                  st.kinPrunedFromAnchor = true;
                  st.reasons.push('kin_pruned_direct');
                  kinPrunedTotal += 1;
                  appliedKinPruned += 1;
                }
              }
              let appliedTrimmed = 0;
              for (const tid of trimmedIds) {
                if (finalSurvivingT2MemberIds.has(tid)) continue;
                const st = states.get(tid);
                if (st && !st.localTrimOutlier) {
                  st.localTrimOutlier = true;
                  st.isOutlier = true;
                  st.tier = 'quarantined_traveler';
                  st.reasons.push('local_mad_trim');
                  localTrimTotal += 1;
                  appliedTrimmed += 1;
                }
              }
              for (const b of surv3) admittedPass3Ids.add(b.id);
              tier12Candidates.push(
                buildAnchorRecord(surv3, 'tier1_site_pool', ct, raw3.length, appliedKinPruned, appliedTrimmed, cellKey),
              );
            }
          }
        }
      }

      if (admittedPass3Ids.size > 0) {
        // Remove any superseded Tier-2 pair whose members were promoted into a Pass-3 Tier-1 pool
        const supersededT2Ids = new Set<string>();
        for (const t2a of cellPass12T2Anchors) {
          if (t2a.memberIds.some(mid => admittedPass3Ids.has(mid))) supersededT2Ids.add(t2a.id);
        }
        if (supersededT2Ids.size > 0) {
          for (let ti = tier12Candidates.length - 1; ti >= 0; ti--) {
            if (supersededT2Ids.has(tier12Candidates[ti].id)) tier12Candidates.splice(ti, 1);
          }
        }
      }
      // Unconditionally remove any Pass-1/2 Tier-3 candidate admitted, kin-pruned, or MAD-trimmed in Pass 3
      const t3List = tier3CandidatesByCell.get(cellKey);
      if (t3List && t3List.length > 0) {
        const keptT3 = t3List.filter(c => {
          if (admittedPass3Ids.has(c.burial.id)) return false;
          const st = states.get(c.burial.id);
          return !(st && (st.kinPrunedFromAnchor || st.localTrimOutlier));
        });
        if (keptT3.length > 0) tier3CandidatesByCell.set(cellKey, keptT3);
        else tier3CandidatesByCell.delete(cellKey);
      }
      for (const b of pooledLowCovBurials) {
        if (admittedPass3Ids.has(b.id)) continue;
        const st = states.get(b.id);
        if (st && !st.kinPrunedFromAnchor && !st.localTrimOutlier) {
          st.reasons.push('pooled_low_coverage_unqualified');
        }
      }
    }
  }

  // Stage 5A: Regional Outlier Guards on Tier 1 & Tier 2 anchors
  const tier12ByCell = new Map<string, MutableAnchor[]>();
  for (const a of tier12Candidates) {
    const key = `${a.epoch}|${a.worldScope}`;
    const list = tier12ByCell.get(key);
    if (list) list.push(a);
    else tier12ByCell.set(key, [a]);
  }

  const mahaModelByCell = new Map<string, RegionalMahalanobisModel>();
  const LOCAL_CORROBORATION_KM = localCorroborationMaxKm;
  const LOCAL_CORROBORATION_D25 = 0.055;

  for (const [cellKey, list] of tier12ByCell.entries()) {
    const t1Only = list.filter(a => a.anchorTier === 'tier1_site_pool');
    const fitPool = t1Only.length >= SITE_STRATUM_POOL_CONSTANTS.regionalMinAnchors ? t1Only : list;
    if (fitPool.length < SITE_STRATUM_POOL_CONSTANTS.regionalMinAnchors) continue;
    const supportFraction = list[0].epoch === 'prehistoric' ? 0.90 : 0.75;
    const model = fitRegionalMahalanobisModel(fitPool.map(a => a.coords), supportFraction);
    if (!model) continue;
    mahaModelByCell.set(cellKey, model);

    // Evaluate all Tier 1 & Tier 2 anchors symmetrically before applying quarantine mutations
    const t1CorrobPool = t1Only.length >= 4 ? t1Only : fitPool;
    const stage5aQuarantines: { anchor: MutableAnchor; reason: string }[] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const d2 = evalRegionalMahalanobisD2(a.coords, model);
      a.mahalanobisD2 = d2;
      if (a.anchorTier === 'tier1_site_pool') {
        if (d2 <= SITE_STRATUM_POOL_CONSTANTS.regionalMahalanobisChi2Threshold) continue;
        const nbs: { km: number; d25: number }[] = [];
        for (let j = 0; j < t1CorrobPool.length; j++) {
          if (t1CorrobPool[j].id === a.id) continue;
          nbs.push({
            km: haversineDistanceKm(a.lat, a.lon, t1CorrobPool[j].lat, t1CorrobPool[j].lon),
            d25: euclidean25(a.coords, t1CorrobPool[j].coords),
          });
        }
        nbs.sort((x, y) => (x.km !== y.km ? x.km - y.km : x.d25 - y.d25));
        const nearest3 = nbs.slice(0, Math.min(3, nbs.length));
        const nn3MedD25 = nearest3.length > 0 ? medianOf(nearest3.map(nb => nb.d25)) : Number.POSITIVE_INFINITY;
        const hasNearbyCorroboration = nbs.some(
          nb => nb.km <= LOCAL_CORROBORATION_KM && nb.d25 <= LOCAL_CORROBORATION_D25,
        );
        if (hasNearbyCorroboration || (nearest3.length > 0 && nn3MedD25 <= LOCAL_CORROBORATION_D25)) continue;
        stage5aQuarantines.push({ anchor: a, reason: 'regional_mahalanobis_outlier' });
      }
    }
    const quarantinedT1Ids = new Set(stage5aQuarantines.map(q => q.anchor.id));
    const cleanT1ForT2 = t1Only.filter(a => !quarantinedT1Ids.has(a.id));
    const t2CorrobRefs = cleanT1ForT2.length >= 3 ? cleanT1ForT2 : list.filter(a => !quarantinedT1Ids.has(a.id));

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.anchorTier !== 'tier2_concordant_pair') continue;
      const d2 = a.mahalanobisD2 ?? 0;
      if (d2 > tier2MahaThreshold) {
        const k5Loc = computeK5GeodesicNeighborhood(a.lat, a.lon, a.coords, t2CorrobRefs, a.id, 0.028);
        const locallyCorroborated =
          k5Loc !== null && k5Loc.nearestKm <= LOCAL_CORROBORATION_KM && k5Loc.residual <= LOCAL_CORROBORATION_D25;
        if (!locallyCorroborated) {
          stage5aQuarantines.push({ anchor: a, reason: 'tier2_mahalanobis_outlier' });
        }
      }
    }

    for (const { anchor, reason } of stage5aQuarantines) {
      anchor.anchorTier = 'quarantined_traveler';
      anchor.isOutlier = true;
      anchor.excludeFromKde = true;
      anchor.empiricalBayesWeight = 0;
      anchor.quarantineReason = reason;
    }
  }

  // Stage 5B: Cross-scope margin (< -0.025 to non-adjacent macro-region; prefers same-epoch centroid
  // and falls back to scope-wide clean Tier 1/2 centroid for sparse <3-anchor cells so cross-continental
  // travelers can never bypass Stage 5B in sparse epochs like early_modern/south_asia)
  const computeMedianVec25 = (basis: readonly MutableAnchor[]): number[] => {
    const medVec = new Array<number>(25);
    const col = new Array<number>(basis.length);
    for (let k = 0; k < 25; k++) {
      for (let i = 0; i < basis.length; i++) col[i] = basis[i].coords[k];
      medVec[k] = medianOf(col);
    }
    return medVec;
  };
  const centroidByEpochScope = new Map<string, number[]>();
  const cleanAnchorsByScope = new Map<RegionalWorldScopeId, MutableAnchor[]>();
  for (const [key, list] of tier12ByCell.entries()) {
    const clean = list.filter(a => !a.isOutlier);
    const basis = clean.length >= 3 ? clean : list;
    if (basis.length >= 3) {
      centroidByEpochScope.set(key, computeMedianVec25(basis));
    }
    if (clean.length > 0) {
      const sc = clean[0].worldScope;
      let arr = cleanAnchorsByScope.get(sc);
      if (!arr) { arr = []; cleanAnchorsByScope.set(sc, arr); }
      for (const a of clean) arr.push(a);
    }
  }
  const centroidByScope = new Map<RegionalWorldScopeId, number[]>();
  for (const [sc, list] of cleanAnchorsByScope.entries()) {
    if (list.length >= 3) centroidByScope.set(sc, computeMedianVec25(list));
  }

  const evalCrossScopeMargin = (epoch: SiteStratumEpoch, worldScope: RegionalWorldScopeId, coords: readonly number[]): number | null => {
    const ownEpochCentroid = centroidByEpochScope.get(`${epoch}|${worldScope}`);
    const ownCentroid = ownEpochCentroid ?? centroidByScope.get(worldScope);
    if (!ownCentroid) return null;
    const isSparseOwnCell = ownEpochCentroid === undefined;
    const dOwn = euclidean25(coords, ownCentroid);
    const adjSet = ADJACENT_SCOPES[worldScope];
    let minOther = Infinity;
    for (const sc of VALID_SCOPES) {
      if (adjSet.has(sc)) continue;
      // Keep dense cells strictly same-epoch (prevents cross-millennium apples-to-oranges comparisons
      // such as Mesolithic/Eneolithic EHG Europe vs Iron Age/Medieval South Asia); allow scope-wide
      // centroid fallback only when the own cell itself is sparse (<3 same-epoch Tier 1/2 anchors).
      const otherCentroid = isSparseOwnCell
        ? (centroidByEpochScope.get(`${epoch}|${sc}`) ?? centroidByScope.get(sc))
        : centroidByEpochScope.get(`${epoch}|${sc}`);
      if (!otherCentroid) continue;
      const dOther = euclidean25(coords, otherCentroid);
      if (dOther < minOther) minOther = dOther;
    }
    return Number.isFinite(minOther) ? z0(minOther - dOwn) : null;
  };

  for (const a of tier12Candidates) {
    const margin = evalCrossScopeMargin(a.epoch, a.worldScope, a.coords);
    if (margin !== null) {
      a.crossScopeMargin = margin;
      if (margin < SITE_STRATUM_POOL_CONSTANTS.regionalCrossScopeMarginThreshold) {
        a.anchorTier = 'quarantined_traveler';
        a.isOutlier = true;
        a.excludeFromKde = true;
        a.empiricalBayesWeight = 0;
        a.quarantineReason = a.quarantineReason ?? 'regional_cross_scope_outlier';
      }
    }
  }

  const EPOCH_ORDER_INDEX: Readonly<Record<SiteStratumEpoch, number>> = {
    prehistoric: 0,
    copper_bronze: 1,
    iron_age: 2,
    migration: 3,
    medieval: 4,
    early_modern: 5,
  };

  // Stage 5C: Tier 2 k=5 geodesic neighbor concordance guard (strictly same-epoch neighbors;
  // symmetric two-pass fixed-point so corroboration is invariant to burial ID and epoch/cell order
  // and never accepts an anchor Stage 5C itself quarantines or an unscreened cross-scope Tier 3 traveler).
  const sparseT2Pending: {
    anchor: MutableAnchor;
    cellKey: string;
    ep: SiteStratumEpoch;
    sc: RegionalWorldScopeId;
    epIdx: number;
    list: MutableAnchor[];
  }[] = [];
  const unconditionalT2Quarantines: MutableAnchor[] = [];

  // Pass 1: Evaluate k=5 for all active Tier 2 anchors across all cells before mutating excludeFromKde
  for (const [cellKey, list] of tier12ByCell.entries()) {
    const [ep, sc] = cellKey.split('|') as [SiteStratumEpoch, RegionalWorldScopeId];
    const epIdx = EPOCH_ORDER_INDEX[ep];
    const activeT1 = list.filter(a => !a.excludeFromKde && a.anchorTier === 'tier1_site_pool');
    const activeT12 = list.filter(a => !a.excludeFromKde);
    for (const a of list) {
      if (a.excludeFromKde || a.anchorTier !== 'tier2_concordant_pair') continue;
      const refs = activeT1.length >= 3 ? activeT1 : activeT12.filter(r => r.id !== a.id);
      const k5 = computeK5GeodesicNeighborhood(a.lat, a.lon, a.coords, refs, a.id, 0.028);
      if (k5) {
        a.k5GeodesicResidual = k5.residual;
        const maxT2 = scopeK5T2(a.worldScope);
        const isDeepDiv = calibrateDeepDivergenceScopes && DEEP_DIVERGENCE_LOO_CEILINGS[a.worldScope] !== undefined;
        const limit = isDeepDiv
          ? maxT2
          : Math.min(maxT2, SITE_STRATUM_POOL_CONSTANTS.tier2K5SpreadMultiplier * k5.sigma);
        if (k5.residual > limit + 1e-12) {
          if (allowSparseCrossEpochReference && k5.nearestKm > LOCAL_CORROBORATION_KM) {
            sparseT2Pending.push({ anchor: a, cellKey, ep, sc, epIdx, list });
          } else {
            unconditionalT2Quarantines.push(a);
          }
        }
      }
    }
  }
  for (const a of unconditionalT2Quarantines) {
    a.anchorTier = 'quarantined_traveler';
    a.isOutlier = true;
    a.excludeFromKde = true;
    a.empiricalBayesWeight = 0;
    a.quarantineReason = 'tier2_k5_geodesic_discordant';
  }

  // Pass 2: Fixed-point sparse-subregion local corroboration over remaining pending Tier 2 anchors
  if (sparseT2Pending.length > 0) {
    const minSepKm = Math.max(maxSiteRadiusKm, tier3MinGapKm);
    // Pre-screen same-cell Tier 3 candidates for cross-scope margin and regional Mahalanobis eligibility
    const cleanT3ByCell = new Map<string, SiteBurialInput[]>();
    const getCleanT3 = (cellKey: string, ep: SiteStratumEpoch, sc: RegionalWorldScopeId): readonly SiteBurialInput[] => {
      const cached = cleanT3ByCell.get(cellKey);
      if (cached) return cached;
      const raw = tier3CandidatesByCell.get(cellKey) ?? [];
      const model = mahaModelByCell.get(cellKey) ?? null;
      const screened: SiteBurialInput[] = [];
      for (const t3 of raw) {
        const b = t3.burial;
        if (!b.coords) continue;
        const margin = evalCrossScopeMargin(ep, sc, b.coords);
        if (margin !== null && margin < SITE_STRATUM_POOL_CONSTANTS.regionalCrossScopeMarginThreshold) {
          continue;
        }
        if (model && evalRegionalMahalanobisD2(b.coords, model) > tier3MahaThreshold) {
          continue;
        }
        screened.push(b);
      }
      cleanT3ByCell.set(cellKey, screened);
      return screened;
    };

    for (let round = 0; round < sparseT2Pending.length; round++) {
      const toQuarantine: MutableAnchor[] = [];
      for (const item of sparseT2Pending) {
        const a = item.anchor;
        if (a.excludeFromKde) continue;
        let locallyCorroborated = false;
        for (const other of item.list) {
          if (other.id === a.id || other.excludeFromKde) continue;
          const km = haversineDistanceKm(a.lat, a.lon, other.lat, other.lon);
          if (km > minSepKm + 1e-9 && km <= LOCAL_CORROBORATION_KM && euclidean25(a.coords, other.coords) <= 0.065) {
            locallyCorroborated = true;
            break;
          }
        }
        if (!locallyCorroborated) {
          const screenedT3 = getCleanT3(item.cellKey, item.ep, item.sc);
          for (const b of screenedT3) {
            const km = haversineDistanceKm(a.lat, a.lon, b.lat, b.lon);
            if (km > minSepKm + 1e-9 && km <= LOCAL_CORROBORATION_KM && euclidean25(a.coords, b.coords!) <= 0.065) {
              locallyCorroborated = true;
              break;
            }
          }
        }
        if (!locallyCorroborated) {
          for (const adj of tier12Candidates) {
            if (adj.id === a.id || adj.excludeFromKde || adj.worldScope !== item.sc) continue;
            if (Math.abs(EPOCH_ORDER_INDEX[adj.epoch] - item.epIdx) > 1) continue;
            const km = haversineDistanceKm(a.lat, a.lon, adj.lat, adj.lon);
            if (km > minSepKm + 1e-9 && km <= LOCAL_CORROBORATION_KM && euclidean25(a.coords, adj.coords) <= 0.065) {
              locallyCorroborated = true;
              break;
            }
          }
        }
        if (!locallyCorroborated) {
          toQuarantine.push(a);
        }
      }
      if (toQuarantine.length === 0) break;
      for (const a of toQuarantine) {
        a.anchorTier = 'quarantined_traveler';
        a.isOutlier = true;
        a.excludeFromKde = true;
        a.empiricalBayesWeight = 0;
        a.quarantineReason = 'tier2_k5_geodesic_discordant';
      }
    }
  }

  // Stage 5D: Tier 3 high-coverage regional-concordant fill strictly > tier3MinGapKm from
  // every active Tier 1/2 AND already-admitted Tier 3 anchor. Default uses strictly same-epoch
  // references; opt-in `allowSparseCrossEpochReference` supplements sparse (<3 T1/2) cells with
  // temporally adjacent same-scope Tier 1/2 references (concordance check only, zero cross-epoch
  // EB shrinkage), a 2nd same-epoch local-corroboration pass, and Pass 3 distinct-site mutual
  // corroboration for sparse/far-gap subregions, gated by Stage 5E same-epoch LOO verification.
  const candidateAnchors: MutableAnchor[] = [...tier12Candidates];
  if (enableThreeTier) {
    const scopeActiveT12 = new Map<RegionalWorldScopeId, MutableAnchor[]>();
    if (allowSparseCrossEpochReference) {
      for (const a of tier12Candidates) {
        if (a.excludeFromKde) continue;
        const arr = scopeActiveT12.get(a.worldScope);
        if (arr) arr.push(a);
        else scopeActiveT12.set(a.worldScope, [a]);
      }
    }

    for (const cellKey of [...tier3CandidatesByCell.keys()].sort()) {
      const cands = tier3CandidatesByCell.get(cellKey)!;
      const [ep, sc] = cellKey.split('|') as [SiteStratumEpoch, RegionalWorldScopeId];
      const epIdx = EPOCH_ORDER_INDEX[ep];
      const cellActiveT12 = (tier12ByCell.get(cellKey) ?? []).filter(a => !a.excludeFromKde);
      let baseRefPool: MutableAnchor[] = cellActiveT12.length >= 2 ? cellActiveT12 : [];
      if (allowSparseCrossEpochReference && cellActiveT12.length < 3) {
        const adjRefs = (scopeActiveT12.get(sc) ?? []).filter(
          a => Math.abs(EPOCH_ORDER_INDEX[a.epoch] - epIdx) <= 1,
        );
        if (adjRefs.length >= 2) {
          const seenRef = new Set(cellActiveT12.map(a => a.id));
          baseRefPool = [...cellActiveT12, ...adjRefs.filter(a => !seenRef.has(a.id))];
        }
      }
      const cleanModel =
        cellActiveT12.length >= SITE_STRATUM_POOL_CONSTANTS.regionalMinAnchors
          ? (fitRegionalMahalanobisModel(cellActiveT12.map(a => a.coords), ep === 'prehistoric' ? 0.90 : 0.75) ?? mahaModelByCell.get(cellKey) ?? null)
          : (mahaModelByCell.get(cellKey) ?? null);

      const ordered = cands.slice().sort((a, b) =>
        (b.burial.snpCount ?? 0) !== (a.burial.snpCount ?? 0)
          ? (b.burial.snpCount ?? 0) - (a.burial.snpCount ?? 0)
          : a.burial.id < b.burial.id ? -1 : a.burial.id > b.burial.id ? 1 : 0,
      );
      const admittedT3: MutableAnchor[] = [];
      const pass2Retry: { cand: Tier3Candidate; anchor: MutableAnchor }[] = [];
      const gapRejectedIds = new Set<string>();

      const effectiveSameSiteSpan = subStratumSpanYears ?? maxTemporalSpanYears;
      const isWithinGap = (b: SiteBurialInput, existing: readonly MutableAnchor[]): boolean => {
        if (tier3MinGapKm === 0 && allowDistinctTemporalStrataAtSameSite) {
          for (const a of existing) {
            if (
              haversineDistanceKm(b.lat, b.lon, a.lat, a.lon) <= maxSiteRadiusKm + 1e-9 &&
              Math.abs(a.dateMeanCe - b.dateMeanCe) <= effectiveSameSiteSpan
            ) {
              return true;
            }
          }
          return false;
        }
        for (const a of existing) {
          if (haversineDistanceKm(b.lat, b.lon, a.lat, a.lon) <= tier3MinGapKm + 1e-9) return true;
        }
        return false;
      };

      const evalTier3Cand = (
        cand: Tier3Candidate,
        refPool: readonly MutableAnchor[],
        existingAnchor: MutableAnchor | null,
      ): { admitted: boolean; anchor: MutableAnchor | null; qReason: string | null } => {
        const b = cand.burial;
        const st = states.get(b.id)!;

        // Spatial gap gate: strictly > tier3MinGapKm from every active Tier 1/2 AND admitted Tier 3 anchor
        let minT12Km = Infinity;
        for (const a of cellActiveT12) {
          const km = haversineDistanceKm(b.lat, b.lon, a.lat, a.lon);
          if (km < minT12Km) minT12Km = km;
        }
        if (isWithinGap(b, cellActiveT12)) {
          gapRejectedIds.add(b.id);
          if (!existingAnchor) st.reasons.push('tier3_within_60km_of_tier12');
          return { admitted: false, anchor: null, qReason: null };
        }
        if (isWithinGap(b, admittedT3)) {
          gapRejectedIds.add(b.id);
          if (!existingAnchor) st.reasons.push('tier3_within_60km_of_admitted_tier3');
          return { admitted: false, anchor: null, qReason: null };
        }

        if (refPool.length < 2) {
          if (!existingAnchor) st.reasons.push('tier3_no_same_epoch_reference');
          return { admitted: false, anchor: null, qReason: null };
        }

        const anchor =
          existingAnchor ??
          buildAnchorRecord(
            [b],
            'tier3_regional_concordant_fill',
            cand.cultureTag,
            cand.rawClusterSize,
            cand.kinPrunedCount,
            cand.trimmedOutlierCount,
            cellKey,
          );
        anchor.nearestTier12Km = Number.isFinite(minT12Km) ? z0(minT12Km) : null;

        let qReason: string | null = null;
        const k5MinSigma = allowSparseCrossEpochReference ? 0.032 : 0.028;
        const k5 = computeK5GeodesicNeighborhood(b.lat, b.lon, b.coords!, refPool, null, k5MinSigma);
        if (k5) anchor.k5GeodesicResidual = k5.residual;

        if (cleanModel) {
          const d2 = evalRegionalMahalanobisD2(b.coords!, cleanModel);
          anchor.mahalanobisD2 = d2;
          if (d2 > tier3MahaThreshold) {
            const tightLocalCorrob =
              k5 !== null && k5.nearestKm <= LOCAL_CORROBORATION_KM && k5.residual <= tier3LocalCorrobD25;
            if (!tightLocalCorrob) {
              qReason = 'tier3_mahalanobis_outlier';
            }
          }
        }

        const margin = evalCrossScopeMargin(ep, sc, b.coords!);
        if (margin !== null) {
          anchor.crossScopeMargin = margin;
          if (margin < SITE_STRATUM_POOL_CONSTANTS.regionalCrossScopeMarginThreshold) {
            qReason = qReason ?? 'regional_cross_scope_outlier';
          }
        }

        const allRefsSameEpoch = refPool.every(r => r.epoch === ep);
        const maxT3 = scopeK5T3(sc);
        const isDeepDiv = calibrateDeepDivergenceScopes && DEEP_DIVERGENCE_LOO_CEILINGS[sc] !== undefined;
        if (!k5) {
          qReason = qReason ?? 'tier3_no_same_epoch_reference';
        } else {
          const limit = isDeepDiv
            ? maxT3
            : Math.min(maxT3, SITE_STRATUM_POOL_CONSTANTS.tier3K5SpreadMultiplier * k5.sigma);
          if (k5.residual > limit + 1e-12) {
            qReason = qReason ?? 'tier3_k5_geodesic_discordant';
          } else if (qReason === null) {
            if (allRefsSameEpoch) {
              // Apply Empirical Bayes shrinkage strictly toward same-epoch k=5 regional geodesic mean
              const alpha = SITE_STRATUM_POOL_CONSTANTS.tier3EbShrinkageAlpha;
              const shrunk = new Array<number>(25);
              for (let d = 0; d < 25; d++) {
                shrunk[d] = z0(alpha * b.coords![d] + (1 - alpha) * k5.mu[d]);
              }
              anchor.coords = shrunk;
              anchor.ebShrinkageAlpha = alpha;
            } else {
              // Adjacent-epoch reference used strictly for concordance verification: zero cross-epoch shrinkage
              anchor.coords = b.coords!.map(z0);
              anchor.ebShrinkageAlpha = 1.0;
            }
          }
        }

        if (qReason !== null) {
          anchor.anchorTier = 'quarantined_traveler';
          anchor.isOutlier = true;
          anchor.excludeFromKde = true;
          anchor.empiricalBayesWeight = 0;
          anchor.quarantineReason = qReason;
          return { admitted: false, anchor, qReason };
        }
        anchor.anchorTier = 'tier3_regional_concordant_fill';
        anchor.isOutlier = false;
        anchor.excludeFromKde = false;
        anchor.empiricalBayesWeight = computeEmpiricalBayesWeight(anchor.effectiveN, 'tier3_regional_concordant_fill');
        anchor.quarantineReason = null;
        return { admitted: true, anchor, qReason: null };
      };

      for (const cand of ordered) {
        const res = evalTier3Cand(cand, baseRefPool, null);
        if (!res.anchor) continue;
        if (res.admitted) {
          admittedT3.push(res.anchor);
        } else if (
          allowSparseCrossEpochReference &&
          (res.qReason === 'tier3_k5_geodesic_discordant' || res.qReason === 'tier3_mahalanobis_outlier')
        ) {
          pass2Retry.push({ cand, anchor: res.anchor });
        }
        candidateAnchors.push(res.anchor);
      }

      if (allowSparseCrossEpochReference && pass2Retry.length > 0 && admittedT3.length > 0) {
        const sameEpochPool = [...cellActiveT12, ...admittedT3];
        if (sameEpochPool.length >= 2) {
          for (const item of pass2Retry) {
            const retryPool = [...cellActiveT12, ...admittedT3];
            const res = evalTier3Cand(item.cand, retryPool, item.anchor);
            if (res.admitted && res.anchor) admittedT3.push(res.anchor);
          }
        }
      }

      // Pass 3 (opt-in sparse-subregion mutual corroboration): admit cohesive local pairs/clusters
      // of >= 2 distinct clean Tier 3 sites (> max(maxSiteRadiusKm, tier3MinGapKm) and <= 600 km apart,
      // pairwise d_25 <= 0.065), enforcing tier3MinGapKm against cellActiveT12 and live admittedT3,
      // blocking dense-cell Mahalanobis echo-chambers, and strictly gated by Stage 5E same-epoch LOO.
      if (allowSparseCrossEpochReference) {
        const distinctSiteMinKm = Math.max(maxSiteRadiusKm, tier3MinGapKm);
        const stillPending = pass2Retry.filter(item => {
          if (!item.anchor.excludeFromKde || gapRejectedIds.has(item.cand.burial.id)) return false;
          if (
            item.anchor.crossScopeMargin !== null &&
            item.anchor.crossScopeMargin < SITE_STRATUM_POOL_CONSTANTS.regionalCrossScopeMarginThreshold
          ) {
            return false;
          }
          // Block dense-cell Mahalanobis bypass: when regional covariance model is active,
          // do not rescue high-D_M^2 candidates that sit within 600 km of existing Tier 1/2 anchors
          if (
            cleanModel !== null &&
            item.anchor.mahalanobisD2 !== null &&
            item.anchor.mahalanobisD2 > tier3MahaThreshold &&
            item.anchor.nearestTier12Km !== null &&
            item.anchor.nearestTier12Km <= LOCAL_CORROBORATION_KM
          ) {
            return false;
          }
          return true;
        });
        if (stillPending.length >= 2) {
          const mutualItems = stillPending.filter((item, idx) => {
            const bi = item.cand.burial;
            for (let j = 0; j < stillPending.length; j++) {
              if (j === idx) continue;
              const bj = stillPending[j].cand.burial;
              const km = haversineDistanceKm(bi.lat, bi.lon, bj.lat, bj.lon);
              if (km > distinctSiteMinKm + 1e-9 && km <= LOCAL_CORROBORATION_KM && euclidean25(bi.coords!, bj.coords!) <= 0.065) {
                return true;
              }
            }
            return false;
          });
          if (mutualItems.length >= 2) {
            const mutualRefs = mutualItems.map(x => ({
              id: x.anchor.id,
              lat: x.cand.burial.lat,
              lon: x.cand.burial.lon,
              coords: x.cand.burial.coords!,
            }));
            for (const item of mutualItems) {
              const b = item.cand.burial;
              if (isWithinGap(b, cellActiveT12)) continue;
              if (isWithinGap(b, admittedT3)) continue;

              const localMutualRefs = mutualRefs.filter(r => {
                if (r.id === item.anchor.id) return false;
                const km = haversineDistanceKm(b.lat, b.lon, r.lat, r.lon);
                return km > distinctSiteMinKm + 1e-9 && km <= LOCAL_CORROBORATION_KM;
              });
              const k5m = computeK5GeodesicNeighborhood(b.lat, b.lon, b.coords!, localMutualRefs, item.anchor.id, 0.032);
              if (k5m && k5m.residual <= scopeK5T3(sc) + 1e-12) {
                const alpha = SITE_STRATUM_POOL_CONSTANTS.tier3EbShrinkageAlpha;
                const shrunk = new Array<number>(25);
                for (let d = 0; d < 25; d++) shrunk[d] = z0(alpha * b.coords![d] + (1 - alpha) * k5m.mu[d]);
                item.anchor.coords = shrunk;
                item.anchor.ebShrinkageAlpha = alpha;
                item.anchor.k5GeodesicResidual = k5m.residual;
                item.anchor.anchorTier = 'tier3_regional_concordant_fill';
                item.anchor.isOutlier = false;
                item.anchor.excludeFromKde = false;
                item.anchor.empiricalBayesWeight = computeEmpiricalBayesWeight(
                  item.anchor.effectiveN,
                  'tier3_regional_concordant_fill',
                );
                item.anchor.quarantineReason = null;
                admittedT3.push(item.anchor);
              }
            }
          }
        }
      }
    }
  }

  // Stage 5E: Post-admission LOO geodesic consistency pass over ALL multi-anchor cells (N >= 2)
  // Guarantees every surviving Tier 1, Tier 2, and Tier 3 anchor passes scope-calibrated LOO k=5
  // residual bounds against the final active anchor set (zero anomalous spikes).
  if (enableThreeTier) {
    const postByCell = new Map<string, MutableAnchor[]>();
    for (const a of candidateAnchors) {
      if (a.excludeFromKde) continue;
      const k = `${a.epoch}|${a.worldScope}`;
      let arr = postByCell.get(k);
      if (!arr) { arr = []; postByCell.set(k, arr); }
      arr.push(a);
    }
    for (const list of postByCell.values()) {
      for (let round = 0; round < 24; round++) {
        const active = list.filter(a => !a.excludeFromKde);
        if (active.length < 2) break;
        let demoted = 0;
        for (const a of active) {
          const loo = computeK5GeodesicNeighborhood(a.lat, a.lon, a.coords, active, a.id, 0.025);
          if (!loo) continue;
          const maxLoo =
            a.anchorTier === 'tier1_site_pool'
              ? scopeLooT1(a.worldScope)
              : a.anchorTier === 'tier3_regional_concordant_fill'
                ? scopeLooT3(a.worldScope)
                : scopeLooT2(a.worldScope);
          let worstRes = loo.residual;
          // Tie-order invariance when > 5 anchors share identical rounded coordinates
          const nonCo = active.filter(r => r.id !== a.id && haversineDistanceKm(a.lat, a.lon, r.lat, r.lon) > 1e-6);
          if (nonCo.length > 0 && active.length - 1 - nonCo.length >= 2) {
            const looNonCo = computeK5GeodesicNeighborhood(a.lat, a.lon, a.coords, nonCo, a.id, 0.025);
            if (looNonCo && looNonCo.residual > worstRes) worstRes = looNonCo.residual;
          }
          if (worstRes > maxLoo + 1e-12) {
            a.anchorTier = 'quarantined_traveler';
            a.isOutlier = true;
            a.excludeFromKde = true;
            a.empiricalBayesWeight = 0;
            a.k5GeodesicResidual = worstRes;
            a.quarantineReason = 'post_admission_loo_residual';
            demoted += 1;
          }
        }
        if (demoted === 0) break;
      }
    }
  }

  // Rebuild complete cell index across all 3 tiers + quarantined anchors
  const anchorsByCell = new Map<string, MutableAnchor[]>();
  for (const a of candidateAnchors) {
    const key = `${a.epoch}|${a.worldScope}`;
    const list = anchorsByCell.get(key);
    if (list) list.push(a);
    else anchorsByCell.set(key, [a]);
  }

  // Finalize burial excludeFromKde and tier flags from surviving non-quarantined anchors
  for (const a of candidateAnchors) {
    for (const mid of a.memberIds) {
      const st = states.get(mid);
      if (!st) continue;
      st.assignedAnchorId = a.id;
      if (a.excludeFromKde) {
        st.isOutlier = true;
        st.excludeFromKde = true;
        st.tier = 'quarantined_traveler';
        if (a.quarantineReason) st.reasons.push(a.quarantineReason);
      } else {
        st.excludeFromKde = false;
        st.tier = a.anchorTier;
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
      tier: st.tier,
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
      tier1Anchors: active.filter(a => a.anchorTier === 'tier1_site_pool').length,
      tier2Anchors: active.filter(a => a.anchorTier === 'tier2_concordant_pair').length,
      tier3Anchors: active.filter(a => a.anchorTier === 'tier3_regional_concordant_fill').length,
      activeIndividuals: active.reduce((s, a) => s + a.effectiveN, 0),
      regionalQuarantinedAnchors: regQ,
    };
  });

  const activeAnchors = candidateAnchors.filter(a => !a.excludeFromKde);
  const tier1Active = activeAnchors.filter(a => a.anchorTier === 'tier1_site_pool').length;
  const tier2Active = activeAnchors.filter(a => a.anchorTier === 'tier2_concordant_pair').length;
  const tier3Active = activeAnchors.filter(a => a.anchorTier === 'tier3_regional_concordant_fill').length;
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
      tier1ActiveAnchors: tier1Active,
      tier2ActiveAnchors: tier2Active,
      tier3ActiveAnchors: tier3Active,
      activeIndividuals: activeAnchors.reduce((s, a) => s + a.effectiveN, 0),
    },
  });
}
