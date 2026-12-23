import {
  G25_DIMENSIONS,
  type AdcPenalty,
  type AdmixtureDiffResult,
  type AdmixtureFitResult,
  type AncientCohort,
  type CompositeVectorResult,
  type CustomPresetSourcesResult,
  type DistanceMatch,
  type G25Vector,
  type GhostOutcome,
  type GranularityMode,
  type GroupCatalogEntry,
  type GroupMixEntry,
  type GroupShare,
  type GroupShareDelta,
  type MapAncestryPiePoint,
  type MapEpoch,
  type MapEpochMeta,
  type MapRegionId,
  type ModelPresetId,
  type ModernPopulation,
  type ReferenceEntry,
  type SourceSample,
  type WorldScopeId,
} from './types.js';
import {
  aggregateCompositeGroupShares,
  isAlternativeModernComposite,
} from './alternativeModernEras.js';
import { ANCIENT_COHORTS, G25_MODEL_PRESETS, MODERN_POPULATIONS } from './datasets.js';
import {
  DEFAULT_SOURCE_BASIS,
  isTransIsthmusNorthOfPanama,
  resolveKnownGroupPins,
  TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS,
  getExcludedSourceGroups,
  TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS,
  type KnownGroupPin,
  type KnownPinConstituent,
} from './knownGroupPinning.js';
import { averageVectors, foldSearchText, formatG25Line } from './parser.js';
import { MAP_REGION_BOUNDS } from './worldGeo.js';
import {
  epochToPresetIdForScope,
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  isPost1492ColonialOrAdmixed,
  getPeripheryScopes,
  listModernGroups,
  MODERN_PARENT_GROUP_ORDER,
  MODERN_SUBGROUP_ORDER,
  NON_TERRITORIAL_DIASPORA_SUBGROUPS,
} from './worldScopes.js';

export { listModernGroups };

const SLOT_COUNT = 500;
const ENSEMBLE_RUNS = 16;
export const MAX_SOLVER_SOURCES = 1000;
const MAX_EFFECTIVE_ADC_PENALTY = 1e6;
const MAX_SOLVER_COORD_ABS = 1e6;

function assertFiniteG25Vector(vec: readonly number[], label: string): void {
  if (!vec || vec.length !== G25_DIMENSIONS) {
    throw new RangeError(`${label} must have exactly ${G25_DIMENSIONS} coordinates.`);
  }
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const v = vec[k];
    if (!Number.isFinite(v) || Math.abs(v) > MAX_SOLVER_COORD_ABS) {
      throw new RangeError(`${label} coordinate [${k}] must be finite with |v| <= ${MAX_SOLVER_COORD_ABS}.`);
    }
  }
}

function assertValidAdcPenalty(adcPenalty: number): number {
  if (typeof adcPenalty !== 'number' || !Number.isFinite(adcPenalty) || adcPenalty < 0) {
    throw new RangeError(`adcPenalty must be a finite non-negative number (received ${String(adcPenalty)}).`);
  }
  return Math.min(adcPenalty, MAX_EFFECTIVE_ADC_PENALTY);
}

/** Exact Euclidean distance between two 25-dimensional G25 vectors (overflow- and underflow-safe). */
export function euclideanDistance(a: readonly number[], b: readonly number[]): number {
  let sumSq = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const d = a[k] - b[k];
    sumSq += d * d;
  }
  if (sumSq > 1e-280 && Number.isFinite(sumSq)) {
    return Math.sqrt(sumSq);
  }
  let maxAbs = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const absD = Math.abs(a[k] - b[k]);
    if (Number.isNaN(absD)) return Number.NaN;
    if (absD > maxAbs) maxAbs = absD;
  }
  if (maxAbs === 0) return 0;
  if (!Number.isFinite(maxAbs)) return Number.POSITIVE_INFINITY;
  let scaledSq = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const s = (a[k] - b[k]) / maxAbs;
    scaledSq += s * s;
  }
  return maxAbs * Math.sqrt(scaledSq);
}

function hashTargetSeed(target: readonly number[], adc: number): number {
  let hash = 0x811c9dc5;
  const key = `${adc.toFixed(2)}|${target.map(v => v.toFixed(6)).join(',')}`;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createSeededRng(initialSeed: number): () => number {
  let state = initialSeed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  };
}

function buildShiftedSlotVectors(
  sources: readonly SourceSample[],
  target: G25Vector,
  adcPenalty: AdcPenalty,
  origTargetForAdc?: G25Vector,
): readonly Float64Array[] {
  const n = sources.length;
  const dim = adcPenalty > 0 ? G25_DIMENSIONS + 1 : G25_DIMENSIONS;
  const invSlots = 1 / SLOT_COUNT;
  const adcRef = origTargetForAdc ?? target;
  const shifted: Float64Array[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const src = sources[i].coords;
    const row = new Float64Array(dim);
    let distSqAdc = 0;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      row[k] = (src[k] - target[k]) * invSlots;
      if (adcPenalty > 0) {
        const diffAdc = src[k] - adcRef[k];
        distSqAdc += diffAdc * diffAdc;
      }
    }
    if (adcPenalty > 0) {
      row[G25_DIMENSIONS] = Math.sqrt(distSqAdc) * adcPenalty * 0.5 * invSlots;
    }
    shifted[i] = row;
  }
  return shifted;
}

function runSingleSlotSimplex(
  shifted: readonly Float64Array[],
  n: number,
  adcPenalty: AdcPenalty,
  rng: () => number,
  adcOffset = 0,
): Float64Array {
  const weights = new Float64Array(n);
  if (n === 0) return weights;
  if (n === 1) {
    weights[0] = 1;
    return weights;
  }

  const dim = adcPenalty > 0 ? G25_DIMENSIONS + 1 : G25_DIMENSIONS;
  const invSlots = 1 / SLOT_COUNT;

  const slots = new Int32Array(SLOT_COUNT);
  const proposal = new Int32Array(SLOT_COUNT);
  const residual = new Float64Array(dim);
  if (adcPenalty > 0 && adcOffset !== 0) {
    residual[G25_DIMENSIONS] = adcOffset;
  }

  const pickDifferent = (current: number): number => {
    let idx = Math.floor(rng() * n);
    if (idx === current) idx = (idx + 1) % n;
    return idx;
  };

  for (let s = 0; s < SLOT_COUNT; s++) {
    const chosen = Math.floor(rng() * n);
    slots[s] = chosen;
    const vec = shifted[chosen];
    for (let k = 0; k < dim; k++) residual[k] += vec[k];
  }

  let bestObj = 0;
  for (let k = 0; k < dim; k++) bestObj += residual[k] * residual[k];

  const evalSwapObj = (prevVec: Float64Array, nextVec: Float64Array): number => {
    let sum = 0;
    for (let k = 0; k < 25; k += 5) {
      const v0 = residual[k] - prevVec[k] + nextVec[k];
      const v1 = residual[k + 1] - prevVec[k + 1] + nextVec[k + 1];
      const v2 = residual[k + 2] - prevVec[k + 2] + nextVec[k + 2];
      const v3 = residual[k + 3] - prevVec[k + 3] + nextVec[k + 3];
      const v4 = residual[k + 4] - prevVec[k + 4] + nextVec[k + 4];
      sum = ((((sum + v0 * v0) + v1 * v1) + v2 * v2) + v3 * v3) + v4 * v4;
    }
    if (dim === 26) {
      const v25 = residual[25] - prevVec[25] + nextVec[25];
      sum += v25 * v25;
    }
    return sum;
  };

  const applySwap = (prevVec: Float64Array, nextVec: Float64Array): void => {
    for (let k = 0; k < 25; k += 5) {
      residual[k] = residual[k] - prevVec[k] + nextVec[k];
      residual[k + 1] = residual[k + 1] - prevVec[k + 1] + nextVec[k + 1];
      residual[k + 2] = residual[k + 2] - prevVec[k + 2] + nextVec[k + 2];
      residual[k + 3] = residual[k + 3] - prevVec[k + 3] + nextVec[k + 3];
      residual[k + 4] = residual[k + 4] - prevVec[k + 4] + nextVec[k + 4];
    }
    if (dim === 26) {
      residual[25] = residual[25] - prevVec[25] + nextVec[25];
    }
  };

  const stochasticRounds = Math.min(48, Math.max(4, Math.ceil(n / 3)));
  for (let round = 0; round < stochasticRounds; round++) {
    for (let s = 0; s < SLOT_COUNT; s++) {
      proposal[s] = pickDifferent(slots[s]);
    }
    for (let s = 0; s < SLOT_COUNT; s++) {
      const prevVec = shifted[slots[s]];
      const nextVec = shifted[proposal[s]];
      const nextObj = evalSwapObj(prevVec, nextVec);
      if (nextObj < bestObj) {
        slots[s] = proposal[s];
        applySwap(prevVec, nextVec);
        bestObj = nextObj;
      }
    }
  }

  const counts = new Int32Array(n);
  for (let s = 0; s < SLOT_COUNT; s++) counts[slots[s]] += 1;

  const active: { idx: number; count: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (counts[i] > 0) active.push({ idx: i, count: counts[i] });
  }
  active.sort((a, b) => b.count - a.count);

  const QUANT = 1e16;
  const useFixedQuant = Number.isFinite(bestObj) && bestObj < 0.5;
  let currentScore = useFixedQuant ? Math.round(bestObj * QUANT) : bestObj;
  let improved = true;
  let guard = 0;

  while (improved && guard < 400) {
    improved = false;
    guard += 1;
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].count <= 0) continue;
      const fromVec = shifted[active[i].idx];
      for (let j = 0; j < active.length; j++) {
        if (i === j) continue;
        const toVec = shifted[active[j].idx];
        const nextObj = evalSwapObj(fromVec, toVec);
        if (useFixedQuant) {
          const nextScore = Math.round(nextObj * QUANT);
          if (nextScore < currentScore) {
            active[i].count -= 1;
            active[j].count += 1;
            applySwap(fromVec, toVec);
            currentScore = nextScore;
            improved = true;
            break;
          }
        } else if (Number.isFinite(nextObj) && nextObj < currentScore - Math.max(1e-16, currentScore * 1e-12)) {
          active[i].count -= 1;
          active[j].count += 1;
          applySwap(fromVec, toVec);
          currentScore = nextObj;
          improved = true;
          break;
        }
      }
    }
  }

  for (let i = 0; i < active.length; i++) {
    weights[active[i].idx] = active[i].count * invSlots;
  }
  return weights;
}

export interface EnsembleGroupSpread {
  readonly group: string;
  readonly mean: number;
  readonly min: number;
  readonly max: number;
  readonly std: number;
}

export interface AdmixtureFitResultWithSpread extends AdmixtureFitResult {
  readonly ensembleSpread?: readonly EnsembleGroupSpread[];
}

const PINCER_ADMIXED_OR_DIASPORA_RE =
  /(?:[-+_]mixed\b|\bmixed\b|\bafrikaner\b|\bcape[-_ ]?coloured\b|\bafro[-_ ]|\bacadian\b|\b(?:ashkenazi|sephard(?:ic|im)?|mizrahi|jew(?:ish|s)?|roma(?:ni)?|sinti|kalderash|parsi)\b)/i;

function isAdmixedOrDiasporaPincerTarget(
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

interface TwoSidedPincerCandidate {
  readonly excludedMask: Uint8Array;
  readonly activeExcludedMask: Uint8Array;
  readonly keptIdx: readonly number[];
  readonly activeKeptIdx: readonly number[];
  readonly dists: Float64Array;
  readonly partnerSet: ReadonlySet<number>;
}

function detectTwoSidedPincerPrune(
  coordsFlat: Float64Array,
  normSq: Float64Array,
  groups: readonly string[],
  weights: Float64Array,
  target: G25Vector,
  lowerBounds: Readonly<Record<string, number>> | undefined,
  strictUnpinned: boolean,
): TwoSidedPincerCandidate | null {
  const k = groups.length;
  if (k <= 4) return null;
  let ySq = 0;
  for (let d = 0; d < G25_DIMENSIONS; d++) ySq += target[d] * target[d];
  let minDist = Infinity;
  let localCount = 0;
  let anyActiveFar = false;
  const dists = new Float64Array(k);
  const minFarFloor = strictUnpinned ? 0.145 : 0.13;
  let anyDust = false;
  for (let i = 0; i < k; i++) {
    let dot = 0;
    const off = i * G25_DIMENSIONS;
    for (let d = 0; d < G25_DIMENSIONS; d++) dot += coordsFlat[off + d] * target[d];
    const dist = Math.sqrt(Math.max(0, normSq[i] + ySq - 2 * dot));
    dists[i] = dist;
    if (dist < minDist) minDist = dist;
    if (dist <= 0.095) localCount += 1;
    if (weights[i] >= 0.005 && dist > minFarFloor && !(lowerBounds && (lowerBounds[groups[i]] ?? 0) > 0)) {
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
    if (weights[j] < 0.005 || dists[j] <= farCut) continue;
    if (lowerBounds && (lowerBounds[groups[j]] ?? 0) > 0) continue;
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
      if (p === j) continue;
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
    const isPinned = lowerBounds !== undefined && (lowerBounds[groups[i]] ?? 0) > 0;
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

function acceptPrunedPincerSolution(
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
    const isPinned = lowerBounds !== undefined && (lowerBounds[groups[orig]] ?? 0) > 0;
    if (!isPinned && cand.dists[orig] >= spikeDistFloor && wNew - wOld > 0.08) {
      return false;
    }
  }
  if (strictUnpinned && cand.partnerSet.size > 0 && meanDistAfter > meanDistBefore + 0.002) return false;
  return true;
}

/**
 * Solve deterministic G25 admixture proportions by averaging 16 seeded 500-slot simplex runs.
 * Identical inputs always yield bit-identical outputs.
 */
export function fitAdmixture(
  sources: readonly SourceSample[],
  target: G25Vector,
  targetLabel = 'Target',
  adcPenalty: AdcPenalty = 0,
  orderedGroups?: readonly string[],
  options?: {
    readonly groupLowerBounds?: Readonly<Record<string, number>>;
    readonly disablePincerGuard?: boolean;
  },
): AdmixtureFitResultWithSpread {
  if (sources.length === 0) {
    throw new Error('At least one source sample is required to fit admixture.');
  }
  assertFiniteG25Vector(target, 'target');
  const effectiveAdc = assertValidAdcPenalty(adcPenalty);

  const boundedSources =
    sources.length > MAX_SOLVER_SOURCES ? sources.slice(0, MAX_SOLVER_SOURCES) : sources;
  for (let i = 0; i < boundedSources.length; i++) {
    assertFiniteG25Vector(boundedSources[i].coords, `sources[${i}]`);
  }

  const sourceFloors = new Float64Array(boundedSources.length);
  let totalPinnedFloor = 0;
  if (options?.groupLowerBounds) {
    const countsByGroup = new Map<string, number>();
    for (let i = 0; i < boundedSources.length; i++) {
      const g = boundedSources[i].group;
      countsByGroup.set(g, (countsByGroup.get(g) ?? 0) + 1);
    }
    const rawFloors = new Map<string, number>();
    let rawSum = 0;
    for (const [grp, val] of Object.entries(options.groupLowerBounds)) {
      if (Number.isFinite(val) && val > 0 && countsByGroup.has(grp)) {
        rawFloors.set(grp, val);
        rawSum += val;
      }
    }
    if (rawSum > 0) {
      const scale = rawSum > 0.9 ? 0.9 / rawSum : 1;
      for (let i = 0; i < boundedSources.length; i++) {
        const g = boundedSources[i].group;
        const gFloor = rawFloors.get(g);
        if (gFloor !== undefined) {
          const perSrc = (gFloor * scale) / (countsByGroup.get(g) ?? 1);
          sourceFloors[i] = perSrc;
          totalPinnedFloor += perSrc;
        }
      }
    }
  }
  const hasLowerBounds = totalPinnedFloor > 1e-12 && totalPinnedFloor < 0.999999;
  const residualMass = hasLowerBounds ? 1 - totalPinnedFloor : 1;
  let effectiveTarget: G25Vector = target;
  let shiftedAdcOffset = 0;
  if (hasLowerBounds) {
    const shifted = new Array<number>(G25_DIMENSIONS);
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      let pinnedCoord = 0;
      for (let i = 0; i < boundedSources.length; i++) {
        if (sourceFloors[i] > 0) pinnedCoord += sourceFloors[i] * boundedSources[i].coords[d];
      }
      shifted[d] = (target[d] - pinnedCoord) / residualMass;
    }
    effectiveTarget = shifted as unknown as G25Vector;
    if (effectiveAdc > 0) {
      let pinnedPen = 0;
      for (let i = 0; i < boundedSources.length; i++) {
        if (sourceFloors[i] <= 0) continue;
        let dSq = 0;
        for (let d = 0; d < G25_DIMENSIONS; d++) {
          const df = boundedSources[i].coords[d] - target[d];
          dSq += df * df;
        }
        pinnedPen += sourceFloors[i] * 0.5 * effectiveAdc * Math.sqrt(dSq);
      }
      shiftedAdcOffset = pinnedPen / residualMass;
    }
  }

  const avgWeights = new Float64Array(boundedSources.length);
  const baseSeed = hashTargetSeed(effectiveTarget, effectiveAdc);
  const invRuns = 1 / ENSEMBLE_RUNS;

  const groupIndexMap = new Map<string, number>();
  const sourceGroupIdx = new Int32Array(boundedSources.length);
  for (let i = 0; i < boundedSources.length; i++) {
    const grp = boundedSources[i].group;
    let idx = groupIndexMap.get(grp);
    if (idx === undefined) {
      idx = groupIndexMap.size;
      groupIndexMap.set(grp, idx);
    }
    sourceGroupIdx[i] = idx;
  }
  const numGroups = groupIndexMap.size;
  const runGroupShares = new Float64Array(ENSEMBLE_RUNS * numGroups);

  const shiftedSlotVectors = buildShiftedSlotVectors(
    boundedSources,
    effectiveTarget,
    effectiveAdc as AdcPenalty,
    hasLowerBounds ? target : undefined,
  );

  for (let run = 0; run < ENSEMBLE_RUNS; run++) {
    const rng = createSeededRng((baseSeed + Math.imul(run + 1, 2654435761)) >>> 0);
    const runWeights = runSingleSlotSimplex(
      shiftedSlotVectors,
      boundedSources.length,
      effectiveAdc as AdcPenalty,
      rng,
      shiftedAdcOffset,
    );
    const runOffset = run * numGroups;
    let runSum = 0;
    for (let i = 0; i < boundedSources.length; i++) {
      const w = hasLowerBounds ? sourceFloors[i] + residualMass * runWeights[i] : runWeights[i];
      avgWeights[i] += w * invRuns;
      runGroupShares[runOffset + sourceGroupIdx[i]] += w;
      runSum += w;
    }
    if (runSum > 0 && Math.abs(runSum - 1) > 1e-12) {
      for (let g = 0; g < numGroups; g++) {
        runGroupShares[runOffset + g] /= runSum;
      }
    }
  }

  let weightSum = 0;
  for (let i = 0; i < avgWeights.length; i++) weightSum += avgWeights[i];
  if (weightSum > 0) {
    for (let i = 0; i < avgWeights.length; i++) avgWeights[i] /= weightSum;
  }

  const fitted = new Array<number>(G25_DIMENSIONS).fill(0);
  const groupTotals = new Map<string, number>();
  const groupCounts = new Map<string, number>();

  for (let i = 0; i < boundedSources.length; i++) {
    const src = boundedSources[i];
    const w = avgWeights[i];
    groupTotals.set(src.group, (groupTotals.get(src.group) ?? 0) + w);
    groupCounts.set(src.group, (groupCounts.get(src.group) ?? 0) + 1);
    if (w > 0) {
      for (let k = 0; k < G25_DIMENSIONS; k++) {
        fitted[k] += w * src.coords[k];
      }
    }
  }

  const fittedCoords = fitted as unknown as G25Vector;
  const distance = euclideanDistance(fittedCoords, target);

  let presentGroups: string[];
  if (orderedGroups) {
    const orderedSet = new Set(orderedGroups);
    presentGroups = [
      ...orderedGroups.filter(g => groupCounts.has(g)),
      ...[...groupCounts.keys()].filter(g => !orderedSet.has(g)),
    ];
  } else {
    presentGroups = [...groupCounts.keys()];
  }

  // H5-A-06: Apply the shared two-sided convex-hull pincer guard to fitAdmixture at ADC >= 0.25
  // (parity with computeMapAncestryPies) while abstaining on admixed/diaspora targets and
  // re-hydrating full presentGroups shares and ensembleSpread entries.
  if (
    !options?.disablePincerGuard &&
    effectiveAdc >= 0.25 &&
    numGroups > 4 &&
    !isAdmixedOrDiasporaPincerTarget(targetLabel)
  ) {
    const gNames = Array.from(groupIndexMap.keys());
    const gCoordsFlat = new Float64Array(numGroups * G25_DIMENSIONS);
    const gNormSq = new Float64Array(numGroups);
    const gWeights = new Float64Array(numGroups);
    const gCountsArr = new Float64Array(numGroups);
    for (let i = 0; i < boundedSources.length; i++) {
      const gi = sourceGroupIdx[i];
      gCountsArr[gi] += 1;
      gWeights[gi] += avgWeights[i];
      const off = gi * G25_DIMENSIONS;
      const sc = boundedSources[i].coords;
      for (let d = 0; d < G25_DIMENSIONS; d++) gCoordsFlat[off + d] += sc[d];
    }
    for (let gi = 0; gi < numGroups; gi++) {
      const invC = gCountsArr[gi] > 0 ? 1 / gCountsArr[gi] : 0;
      const off = gi * G25_DIMENSIONS;
      let nsq = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        const v = gCoordsFlat[off + d] * invC;
        gCoordsFlat[off + d] = v;
        nsq += v * v;
      }
      gNormSq[gi] = nsq;
    }
    const strictUnpinned = !hasLowerBounds;
    const cand = detectTwoSidedPincerPrune(
      gCoordsFlat,
      gNormSq,
      gNames,
      gWeights,
      target,
      options?.groupLowerBounds,
      strictUnpinned,
    );
    if (cand) {
      const tryPrunedMask = (
        evalCand: TwoSidedPincerCandidate,
      ): AdmixtureFitResultWithSpread | null => {
        if (evalCand.keptIdx.length < 4 || evalCand.keptIdx.length >= numGroups) return null;
        const keptGroupSet = new Set<string>(evalCand.keptIdx.map(idx => gNames[idx]));
        const keptSources = boundedSources.filter(s => keptGroupSet.has(s.group));
        if (keptSources.length < 4 || keptSources.length >= boundedSources.length) return null;
        const prunedFit = fitAdmixture(
          keptSources,
          target,
          targetLabel,
          effectiveAdc as AdcPenalty,
          orderedGroups,
          {
            groupLowerBounds: options?.groupLowerBounds,
            disablePincerGuard: true,
          },
        );
        const prunedShareMap = new Map<string, number>();
        for (let i = 0; i < prunedFit.shares.length; i++) {
          prunedShareMap.set(prunedFit.shares[i].group, prunedFit.shares[i].share);
        }
        const prunedWeightsByKept = new Float64Array(evalCand.keptIdx.length);
        for (let s = 0; s < evalCand.keptIdx.length; s++) {
          prunedWeightsByKept[s] = prunedShareMap.get(gNames[evalCand.keptIdx[s]]) ?? 0;
        }
        if (
          !acceptPrunedPincerSolution(
            evalCand,
            gNames,
            gWeights,
            distance,
            prunedWeightsByKept,
            prunedFit.distance,
            options?.groupLowerBounds,
            strictUnpinned,
          )
        ) {
          return null;
        }
        const spreadByGroup = new Map<string, EnsembleGroupSpread>();
        if (prunedFit.ensembleSpread) {
          for (let i = 0; i < prunedFit.ensembleSpread.length; i++) {
            spreadByGroup.set(prunedFit.ensembleSpread[i].group, prunedFit.ensembleSpread[i]);
          }
        }
        return {
          ...prunedFit,
          shares: presentGroups.map(group => ({
            group,
            share: prunedShareMap.get(group) ?? 0,
            sampleCount: groupCounts.get(group) ?? 0,
          })),
          ensembleSpread: presentGroups.map(
            group => spreadByGroup.get(group) ?? { group, mean: 0, min: 0, max: 0, std: 0 },
          ),
        };
      };

      const acceptedFull = tryPrunedMask(cand);
      if (acceptedFull) return acceptedFull;

      if (cand.activeKeptIdx.length > cand.keptIdx.length) {
        const acceptedActive = tryPrunedMask({
          ...cand,
          excludedMask: cand.activeExcludedMask,
          keptIdx: cand.activeKeptIdx,
        });
        if (acceptedActive) return acceptedActive;
      }

      if (numGroups - cand.activeKeptIdx.length > 1) {
        const flagged: number[] = [];
        for (let j = 0; j < numGroups; j++) {
          if (cand.activeExcludedMask[j]) flagged.push(j);
        }
        flagged.sort((a, b) => gWeights[b] * cand.dists[b] - gWeights[a] * cand.dists[a]);
        for (let f = 0; f < flagged.length; f++) {
          const singleMask = new Uint8Array(numGroups);
          singleMask[flagged[f]] = 1;
          const singleKept: number[] = [];
          for (let i = 0; i < numGroups; i++) {
            if (i !== flagged[f]) singleKept.push(i);
          }
          const acceptedSingle = tryPrunedMask({
            ...cand,
            excludedMask: singleMask,
            keptIdx: singleKept,
          });
          if (acceptedSingle) return acceptedSingle;
        }
      }
    }
  }

  const shares: GroupShare[] = presentGroups.map(group => ({
    group,
    share: groupTotals.get(group) ?? 0,
    sampleCount: groupCounts.get(group) ?? 0,
  }));

  const ensembleSpread: EnsembleGroupSpread[] = presentGroups.map(group => {
    const gIdx = groupIndexMap.get(group) ?? 0;
    let sum = 0;
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let run = 0; run < ENSEMBLE_RUNS; run++) {
      const val = runGroupShares[run * numGroups + gIdx];
      sum += val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
    const mean = sum * invRuns;
    let sqDiffSum = 0;
    for (let run = 0; run < ENSEMBLE_RUNS; run++) {
      const diff = runGroupShares[run * numGroups + gIdx] - mean;
      sqDiffSum += diff * diff;
    }
    return {
      group,
      mean,
      min: minVal,
      max: maxVal,
      std: Math.sqrt(sqDiffSum * invRuns),
    };
  });

  const sampleWeights = boundedSources
    .map((sample, i) => ({ sample, weight: avgWeights[i] }))
    .filter(item => item.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  return {
    targetLabel,
    distance,
    adcPenalty,
    shares,
    sampleWeights,
    fittedCoords,
    ensembleSpread,
  };
}

/**
 * Precomputed source-panel Gram representation for rapid deterministic simplex QP solving
 * across many targets sharing the same centroid source set.
 */
export interface PreparedCentroidSimplex {
  readonly sources: readonly SourceSample[];
  readonly k: number;
  /** Flattened K x 25 row-major source coordinate matrix A. */
  readonly coordsFlat: Float64Array;
  /** Precomputed K x K symmetric Gram matrix G = A * A^T (G[i*K + j] = a_i . a_j). */
  readonly gram: Float64Array;
  /** Precomputed source squared Euclidean norms ||a_i||^2 = G[i*K + i]. */
  readonly normSq: Float64Array;
  /** Panel mean vector a_bar = (1/K) sum_i a_i used for simplex-invariant Gram centering. */
  readonly meanCoords: Float64Array;
  /** Flattened K x 25 row-major mean-centered source matrix A_tilde = A - 1 * a_bar^T. */
  readonly centeredFlat: Float64Array;
  /** Mean-centered K x K Gram matrix G_tilde = A_tilde * A_tilde^T (reduces kappa by ~100x). */
  readonly centeredGram: Float64Array;
  /** Squared norms ||a_i - a_bar||^2 = G_tilde[i*K + i]. */
  readonly centeredNormSq: Float64Array;
  /** Spectral Lipschitz upper bound L_G >= lambda_max(2 * G_tilde) from power iteration. */
  readonly lipschitzBase: number;
  /** Internal reusable single-threaded workspace buffers (never returned directly). */
  readonly workspace: {
    readonly yCentered: Float64Array;
    readonly yDotA: Float64Array;
    readonly penVec: Float64Array;
    readonly wCur: Float64Array;
    readonly grad: Float64Array;
    readonly gw: Float64Array;
    readonly activeIdx: Int32Array;
    readonly inActive: Uint8Array;
    readonly kktMat: Float64Array;
    readonly kktRhs: Float64Array;
    readonly kktSol: Float64Array;
  };
}

export interface CentroidSimplexSolution {
  readonly weights: Float64Array;
  readonly distance: number;
  readonly objective: number;
  readonly dualityGap: number;
  readonly iterations: number;
}

const SIMPLEX_DUST_EPS = 1e-5;
const SIMPLEX_POLISH_TOL = 1e-12;
const MAX_ACTIVE_SET_DIM = 27;
const MAX_OUTER_POLISH_ROUNDS = 16;
const PAIRWISE_FW_BURST_ITERS = 24;
const MAX_PAIRWISE_FW_ITERS = 384;

function solveActiveSetKkt(
  active: Int32Array,
  s: number,
  cGram: Float64Array,
  penVec: Float64Array,
  hasAdc: boolean,
  bVec: Float64Array,
  k: number,
  mat: Float64Array,
  rhs: Float64Array,
  sol: Float64Array,
): 1 | -1 | 0 {
  const m = s + 1;
  let maxDiag = 0;
  for (let a = 0; a < s; a++) {
    const ia = active[a];
    const rowM = a * m;
    const rowG = ia * k;
    const pa = hasAdc ? penVec[ia] : 0;
    rhs[a] = bVec[ia];
    for (let b = a; b < s; b++) {
      const ib = active[b];
      const val = cGram[rowG + ib] + (hasAdc ? pa * penVec[ib] : 0);
      mat[rowM + b] = val;
      mat[b * m + a] = val;
    }
    const diag = mat[rowM + a];
    if (diag > maxDiag) maxDiag = diag;
  }
  const scale = maxDiag > 1e-18 ? maxDiag : 1;
  for (let a = 0; a < s; a++) {
    mat[a * m + s] = scale;
    mat[s * m + a] = scale;
  }
  mat[s * m + s] = 0;
  rhs[s] = scale;

  const pivTol = 1e-12 * scale;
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
    if (pivAbs < pivTol) {
      if (col === 0 || col >= s) return 0;
      for (let c = 0; c < m; c++) sol[c] = 0;
      sol[col] = 1;
      for (let r = col - 1; r >= 0; r--) {
        const rOff = r * m;
        let sum = 0;
        for (let c = r + 1; c <= col; c++) sum -= mat[rOff + c] * sol[c];
        const v = sum / mat[rOff + r];
        if (!Number.isFinite(v)) return 0;
        sol[r] = v;
      }
      let dSum = 0;
      let dAbs = 0;
      for (let a = 0; a <= col; a++) {
        dSum += sol[a];
        dAbs += Math.abs(sol[a]);
      }
      if (dAbs <= 1e-12 || Math.abs(dSum) > 1e-6 * dAbs) return 0;
      const meanShift = dSum / (col + 1);
      for (let a = 0; a <= col; a++) sol[a] -= meanShift;
      return -1;
    }
    if (pivRow !== col) {
      const offA = col * m;
      const offB = pivRow * m;
      for (let c = col; c < m; c++) {
        const tmp = mat[offA + c];
        mat[offA + c] = mat[offB + c];
        mat[offB + c] = tmp;
      }
      const tmpR = rhs[col];
      rhs[col] = rhs[pivRow];
      rhs[pivRow] = tmpR;
    }
    const colOff = col * m;
    const invDiag = 1 / mat[colOff + col];
    for (let r = col + 1; r < m; r++) {
      const rOff = r * m;
      const factor = mat[rOff + col] * invDiag;
      if (factor === 0) continue;
      for (let c = col + 1; c < m; c++) {
        mat[rOff + c] -= factor * mat[colOff + c];
      }
      rhs[r] -= factor * rhs[col];
    }
  }

  for (let r = m - 1; r >= 0; r--) {
    const rOff = r * m;
    let sum = rhs[r];
    for (let c = r + 1; c < m; c++) sum -= mat[rOff + c] * sol[c];
    const v = sum / mat[rOff + r];
    if (!Number.isFinite(v)) return 0;
    sol[r] = v;
  }
  return 1;
}

/**
 * Precompute the K x K source Gram matrix G = A * A^T, squared source norms, and
 * spectral Lipschitz bound L = max(1e-9, lambda_max(2 * G_tilde)) once per source panel.
 */
export function prepareCentroidSimplex(
  sources: readonly SourceSample[],
): PreparedCentroidSimplex {
  const bounded =
    sources.length > MAX_SOLVER_SOURCES ? sources.slice(0, MAX_SOLVER_SOURCES) : sources;
  const k = bounded.length;
  const coordsFlat = new Float64Array(k * G25_DIMENSIONS);
  const gram = new Float64Array(k * k);
  const normSq = new Float64Array(k);
  const meanCoords = new Float64Array(G25_DIMENSIONS);
  const centeredFlat = new Float64Array(k * G25_DIMENSIONS);
  const centeredGram = new Float64Array(k * k);
  const centeredNormSq = new Float64Array(k);

  for (let i = 0; i < k; i++) {
    const c = bounded[i].coords;
    assertFiniteG25Vector(c, `sources[${i}]`);
    const off = i * G25_DIMENSIONS;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      const v = c[d];
      coordsFlat[off + d] = v;
      meanCoords[d] += v;
    }
  }
  if (k > 0) {
    const invK = 1 / k;
    for (let d = 0; d < G25_DIMENSIONS; d++) meanCoords[d] *= invK;
  }
  for (let i = 0; i < k; i++) {
    const off = i * G25_DIMENSIONS;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      centeredFlat[off + d] = coordsFlat[off + d] - meanCoords[d];
    }
  }

  let maxCenteredDiag = 0;
  for (let i = 0; i < k; i++) {
    const iOff = i * G25_DIMENSIONS;
    for (let j = i; j < k; j++) {
      const jOff = j * G25_DIMENSIONS;
      let dot = 0;
      let cDot = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        dot += coordsFlat[iOff + d] * coordsFlat[jOff + d];
        cDot += centeredFlat[iOff + d] * centeredFlat[jOff + d];
      }
      gram[i * k + j] = dot;
      gram[j * k + i] = dot;
      centeredGram[i * k + j] = cDot;
      centeredGram[j * k + i] = cDot;
    }
    normSq[i] = gram[i * k + i];
    const cDiag = centeredGram[i * k + i];
    centeredNormSq[i] = cDiag;
    if (cDiag > maxCenteredDiag) maxCenteredDiag = cDiag;
  }

  let lipschitzBase = 1e-9;
  if (k === 1) {
    lipschitzBase = Math.max(1e-9, 2 * normSq[0] * 1.001);
  } else if (k >= 2 && maxCenteredDiag > 1e-18) {
    const vec = new Float64Array(k);
    const matVec = new Float64Array(k);
    const diagScale = Math.sqrt(maxCenteredDiag);
    let initSq = 0;
    for (let i = 0; i < k; i++) {
      const hash = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
      const val = (Math.sqrt(Math.max(0, centeredNormSq[i])) + diagScale * 1e-6) * (0.5 + hash);
      vec[i] = val;
      initSq += val * val;
    }
    if (initSq > 0) {
      const invInit = 1 / Math.sqrt(initSq);
      for (let i = 0; i < k; i++) vec[i] *= invInit;
    }
    let stalled = false;
    for (let iter = 0; iter < 20; iter++) {
      let normSqU = 0;
      for (let i = 0; i < k; i++) {
        const rowOff = i * k;
        let acc = 0;
        for (let j = 0; j < k; j++) acc += centeredGram[rowOff + j] * vec[j];
        matVec[i] = acc;
        normSqU += acc * acc;
      }
      if (normSqU <= 1e-30) {
        stalled = true;
        break;
      }
      const invNorm = 1 / Math.sqrt(normSqU);
      for (let i = 0; i < k; i++) vec[i] = matVec[i] * invNorm;
    }
    if (stalled) {
      let gershgorin = maxCenteredDiag;
      for (let i = 0; i < k; i++) {
        const rowOff = i * k;
        let rowAbsSum = 0;
        for (let j = 0; j < k; j++) rowAbsSum += Math.abs(centeredGram[rowOff + j]);
        if (rowAbsSum > gershgorin) gershgorin = rowAbsSum;
      }
      lipschitzBase = Math.max(1e-9, 2 * gershgorin * 1.001);
    } else {
      let rayleigh = 0;
      for (let i = 0; i < k; i++) {
        const rowOff = i * k;
        let acc = 0;
        for (let j = 0; j < k; j++) acc += centeredGram[rowOff + j] * vec[j];
        matVec[i] = acc;
        rayleigh += vec[i] * acc;
      }
      let resSq = 0;
      for (let i = 0; i < k; i++) {
        const diff = matVec[i] - rayleigh * vec[i];
        resSq += diff * diff;
      }
      const specUpper = Math.max(maxCenteredDiag, rayleigh + Math.sqrt(Math.max(0, resSq)));
      lipschitzBase = Math.max(1e-9, 2 * specUpper * 1.001);
    }
  }

  const kktDim = MAX_ACTIVE_SET_DIM + 1;
  return {
    sources: bounded,
    k,
    coordsFlat,
    gram,
    normSq,
    meanCoords,
    centeredFlat,
    centeredGram,
    centeredNormSq,
    lipschitzBase,
    workspace: {
      yCentered: new Float64Array(G25_DIMENSIONS),
      yDotA: new Float64Array(k),
      penVec: new Float64Array(k),
      wCur: new Float64Array(k),
      grad: new Float64Array(k),
      gw: new Float64Array(k),
      activeIdx: new Int32Array(k),
      inActive: new Uint8Array(k),
      kktMat: new Float64Array(kktDim * kktDim),
      kktRhs: new Float64Array(kktDim),
      kktSol: new Float64Array(kktDim),
    },
  };
}

/**
 * Solve the exact convex simplex QP matching `fitAdmixture`'s augmented ADC objective:
 *   min_{w >= 0, sum(w) = 1} ||A w - y||_2^2 + (p^T w)^2
 * where p_i = 0.5 * adcPenalty * ||a_i - y||_2 for adcPenalty > 0 (0 otherwise).
 * Initializes at the exact optimal simplex vertex (sCount = 1), then alternates exact
 * active-set KKT Newton polish with bounded O(K) pairwise Frank-Wolfe bursts on singular
 * or oversized faces until duality gap <= 1e-12, then strips numerical dust < 1e-5.
 */
export function solveCentroidSimplex(
  prepared: PreparedCentroidSimplex,
  targetCoords: G25Vector,
  adcPenalty: AdcPenalty = 0,
  lowerBounds?: Readonly<Record<string, number>> | Float64Array,
  excludedMask?: Uint8Array,
): CentroidSimplexSolution {
  assertFiniteG25Vector(targetCoords, 'targetCoords');
  const effectiveAdc = assertValidAdcPenalty(adcPenalty);
  if (excludedMask !== undefined) {
    if (excludedMask.length < prepared.k) {
      throw new RangeError(`excludedMask length (${excludedMask.length}) must be >= ${prepared.k}`);
    }
    let unmaskedCount = 0;
    for (let i = 0; i < prepared.k; i++) {
      if (!excludedMask[i]) unmaskedCount += 1;
    }
    if (prepared.k > 0 && unmaskedCount === 0) {
      throw new RangeError('excludedMask cannot exclude all simplex sources');
    }
  }
  if (lowerBounds && prepared.k > 0) {
    const k = prepared.k;
    const floors = new Float64Array(k);
    let sumL = 0;
    if (lowerBounds instanceof Float64Array) {
      for (let i = 0; i < k && i < lowerBounds.length; i++) {
        const v = lowerBounds[i];
        if (Number.isFinite(v) && v > 0) {
          if (excludedMask && excludedMask[i]) {
            throw new RangeError(`lowerBounds conflicts with excludedMask at source index ${i}`);
          }
          floors[i] = v;
          sumL += v;
        }
      }
    } else {
      for (let i = 0; i < k; i++) {
        const v = lowerBounds[prepared.sources[i].group];
        if (Number.isFinite(v) && v > 0) {
          if (excludedMask && excludedMask[i]) {
            throw new RangeError(`lowerBounds conflicts with excludedMask for group ${prepared.sources[i].group}`);
          }
          floors[i] = v;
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
      const shifted = new Array<number>(G25_DIMENSIONS);
      const flat = prepared.coordsFlat;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        let pinC = 0;
        for (let i = 0; i < k; i++) {
          if (floors[i] > 0) pinC += floors[i] * flat[i * G25_DIMENSIONS + d];
        }
        shifted[d] = (targetCoords[d] - pinC) / rem;
      }
      let origPenVec: Float64Array | undefined;
      let adcOffset = 0;
      if (effectiveAdc > 0) {
        origPenVec = new Float64Array(k);
        let ySq = 0;
        for (let d = 0; d < G25_DIMENSIONS; d++) ySq += targetCoords[d] * targetCoords[d];
        let pDotL = 0;
        for (let i = 0; i < k; i++) {
          let dot = 0;
          const off = i * G25_DIMENSIONS;
          for (let d = 0; d < G25_DIMENSIONS; d++) dot += flat[off + d] * targetCoords[d];
          const pi = 0.5 * effectiveAdc * Math.sqrt(Math.max(0, prepared.normSq[i] + ySq - 2 * dot));
          origPenVec[i] = pi;
          if (floors[i] > 0) pDotL += floors[i] * pi;
        }
        adcOffset = pDotL / rem;
      }
      const resSol = solveCentroidSimplexCore(
        prepared,
        shifted as unknown as G25Vector,
        effectiveAdc as AdcPenalty,
        origPenVec,
        adcOffset,
        excludedMask,
      );
      const weights = new Float64Array(k);
      let wSum = 0;
      for (let i = 0; i < k; i++) {
        weights[i] = floors[i] + rem * resSol.weights[i];
        wSum += weights[i];
      }
      if (wSum > 0 && Math.abs(wSum - 1) > 1e-12) {
        for (let i = 0; i < k; i++) weights[i] /= wSum;
      }
      let distSq = 0;
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        let fitD = 0;
        for (let i = 0; i < k; i++) {
          if (weights[i] > 0) fitD += weights[i] * flat[i * G25_DIMENSIONS + d];
        }
        const diff = fitD - targetCoords[d];
        distSq += diff * diff;
      }
      const distance = Math.sqrt(Math.max(0, distSq));
      let penSum = 0;
      if (origPenVec) {
        for (let i = 0; i < k; i++) {
          if (weights[i] > 0) penSum += weights[i] * origPenVec[i];
        }
      }
      return {
        weights,
        distance,
        objective: distSq + penSum * penSum,
        dualityGap: resSol.dualityGap * rem * rem,
        iterations: resSol.iterations,
      };
    }
  }
  return solveCentroidSimplexCore(prepared, targetCoords, effectiveAdc as AdcPenalty, undefined, 0, excludedMask);
}

function solveCentroidSimplexCore(
  prepared: PreparedCentroidSimplex,
  targetCoords: G25Vector,
  adcPenalty: AdcPenalty = 0,
  overridePenVec?: Float64Array,
  adcOffset = 0,
  excludedMask?: Uint8Array,
): CentroidSimplexSolution {
  const {
    k,
    coordsFlat,
    normSq,
    meanCoords,
    centeredFlat,
    centeredGram,
    centeredNormSq,
    workspace,
  } = prepared;
  if (k === 0) {
    let ySq = 0;
    for (let d = 0; d < G25_DIMENSIONS; d++) ySq += targetCoords[d] * targetCoords[d];
    const dist = Math.sqrt(ySq);
    return {
      weights: new Float64Array(0),
      distance: dist,
      objective: ySq,
      dualityGap: 0,
      iterations: 0,
    };
  }

  if (k === 1) {
    let ySq = 0;
    let dot = 0;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      const tv = targetCoords[d];
      ySq += tv * tv;
      dot += coordsFlat[d] * tv;
    }
    const distSq = Math.max(0, normSq[0] + ySq - 2 * dot);
    const distance = Math.sqrt(distSq);
    const p0 = adcPenalty > 0 ? 0.5 * adcPenalty * distance : 0;
    const weights = new Float64Array(1);
    weights[0] = 1;
    return {
      weights,
      distance,
      objective: distSq + p0 * p0,
      dualityGap: 0,
      iterations: 0,
    };
  }

  const {
    yCentered,
    yDotA,
    penVec,
    wCur,
    grad,
    gw,
    activeIdx,
    inActive,
    kktMat,
    kktRhs,
    kktSol,
  } = workspace;

  let yNormSq = 0;
  for (let d = 0; d < G25_DIMENSIONS; d++) {
    const yc = targetCoords[d] - meanCoords[d];
    yCentered[d] = yc;
    yNormSq += yc * yc;
  }

  const hasAdc = adcPenalty > 0;
  const halfAdc = 0.5 * adcPenalty;
  let bestV = 0;
  let bestVertexObj = Infinity;

  for (let i = 0; i < k; i++) {
    const off = i * G25_DIMENSIONS;
    let dot = 0;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      dot += centeredFlat[off + d] * yCentered[d];
    }
    let penSq = 0;
    let pi = 0;
    if (hasAdc) {
      if (overridePenVec) {
        pi = overridePenVec[i];
      } else {
        const dSq = Math.max(0, centeredNormSq[i] + yNormSq - 2 * dot);
        pi = halfAdc * Math.sqrt(dSq);
      }
      penVec[i] = pi;
      penSq = pi * pi;
    } else {
      penVec[i] = 0;
    }
    const effDot = hasAdc && adcOffset !== 0 ? dot - adcOffset * pi : dot;
    yDotA[i] = effDot;
    const fi = centeredNormSq[i] - 2 * effDot + penSq;
    if ((!excludedMask || !excludedMask[i]) && fi < bestVertexObj) {
      bestVertexObj = fi;
      bestV = i;
    }
  }

  wCur.fill(0);
  inActive.fill(0);
  wCur[bestV] = 1;
  activeIdx[0] = bestV;
  inActive[bestV] = 1;
  let sCount = 1;
  let spCur = hasAdc ? penVec[bestV] : 0;
  let iterations = 0;
  let totalPwIters = 0;
  let dualityGap = Infinity;

  const maxActiveIters = Math.min(96, Math.max(24, k * 3));

  for (let outer = 0; outer < MAX_OUTER_POLISH_ROUNDS; outer++) {
    if (outer > 0) {
      sCount = 0;
      inActive.fill(0);
      for (let i = 0; i < k; i++) {
        if (wCur[i] > 1e-14) {
          activeIdx[sCount++] = i;
          inActive[i] = 1;
        } else {
          wCur[i] = 0;
        }
      }
      if (sCount === 0) {
        wCur[bestV] = 1;
        activeIdx[0] = bestV;
        inActive[bestV] = 1;
        sCount = 1;
      }
    }

    let kktMadeProgress = false;
    let justAdded = -1;
    let zeroAlphaStreak = 0;

    // Phase 2: Exact Active-Set KKT Newton polish.
    for (let asIter = 0; asIter < maxActiveIters && sCount <= MAX_ACTIVE_SET_DIM; asIter++) {
      iterations += 1;
      if (sCount === 1) {
        const i0 = activeIdx[0];
        wCur.fill(0);
        wCur[i0] = 1;
        spCur = hasAdc ? penVec[i0] : 0;
        const g0 = 2 * (centeredGram[i0 * k + i0] - yDotA[i0] + (hasAdc ? spCur * penVec[i0] : 0));
        let minGrad = g0;
        let bestAddIdx = -1;
        let bestAddGrad = g0;
        for (let j = 0; j < k; j++) {
          if (excludedMask && excludedMask[j]) continue;
          const gj =
            2 * (centeredGram[j * k + i0] - yDotA[j] + (hasAdc ? spCur * penVec[j] : 0));
          grad[j] = gj;
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < bestAddGrad) {
            bestAddGrad = gj;
            bestAddIdx = j;
          }
        }
        dualityGap = Math.max(0, g0 - minGrad);
        if (dualityGap <= SIMPLEX_POLISH_TOL || bestAddIdx < 0) break;
        activeIdx[sCount++] = bestAddIdx;
        inActive[bestAddIdx] = 1;
        justAdded = bestAddIdx;
        kktMadeProgress = true;
        zeroAlphaStreak = 0;
        continue;
      }

      const kktStatus = solveActiveSetKkt(
        activeIdx,
        sCount,
        centeredGram,
        penVec,
        hasAdc,
        yDotA,
        k,
        kktMat,
        kktRhs,
        kktSol,
      );
      if (kktStatus === 0) break;
      if (kktStatus === -1) {
        spCur = 0;
        if (hasAdc) {
          for (let a = 0; a < sCount; a++) {
            const ia = activeIdx[a];
            spCur += penVec[ia] * wCur[ia];
          }
        }
        let gDotD = 0;
        let pDotD = 0;
        let dHd = 0;
        for (let a = 0; a < sCount; a++) {
          const ia = activeIdx[a];
          const da = kktSol[a];
          const rowOff = ia * k;
          let gAcc = 0;
          let hdAcc = 0;
          for (let b = 0; b < sCount; b++) {
            const ib = activeIdx[b];
            const gab = centeredGram[rowOff + ib];
            gAcc += gab * wCur[ib];
            hdAcc += gab * kktSol[b];
          }
          const ga = 2 * (gAcc - yDotA[ia] + (hasAdc ? spCur * penVec[ia] : 0));
          gDotD += ga * da;
          dHd += da * hdAcc;
          if (hasAdc) pDotD += penVec[ia] * da;
        }
        if (gDotD > 0) {
          gDotD = -gDotD;
          for (let a = 0; a < sCount; a++) kktSol[a] = -kktSol[a];
        }
        let tauMax = Infinity;
        let dropPos = -1;
        for (let a = 0; a < sCount; a++) {
          const da = kktSol[a];
          if (da < -1e-15) {
            const tCand = wCur[activeIdx[a]] / -da;
            if (tCand < tauMax) {
              tauMax = tCand;
              dropPos = a;
            }
          }
        }
        if (tauMax <= 1e-15 && Math.abs(gDotD) <= 1e-15) {
          for (let a = 0; a < sCount; a++) kktSol[a] = -kktSol[a];
          tauMax = Infinity;
          dropPos = -1;
          for (let a = 0; a < sCount; a++) {
            const da = kktSol[a];
            if (da < -1e-15) {
              const tCand = wCur[activeIdx[a]] / -da;
              if (tCand < tauMax) {
                tauMax = tCand;
                dropPos = a;
              }
            }
          }
        }
        if (dropPos < 0 || !Number.isFinite(tauMax)) break;
        const curv = 2 * Math.max(0, dHd + (hasAdc ? pDotD * pDotD : 0));
        const tau = curv > 1e-24 ? Math.min(tauMax, -gDotD / curv) : tauMax;
        if (tau <= 1e-15 && activeIdx[dropPos] === justAdded) {
          const dropped = activeIdx[dropPos];
          wCur[dropped] = 0;
          inActive[dropped] = 0;
          activeIdx[dropPos] = activeIdx[sCount - 1];
          sCount -= 1;
          break;
        }
        let wSumNull = 0;
        const hitsBoundary = tau >= tauMax - 1e-15;
        for (let a = 0; a < sCount; a++) {
          const ia = activeIdx[a];
          if (hitsBoundary && a === dropPos) {
            wCur[ia] = 0;
            continue;
          }
          const nextVal = wCur[ia] + tau * kktSol[a];
          if (nextVal > 1e-15) {
            wCur[ia] = nextVal;
            wSumNull += nextVal;
          } else {
            wCur[ia] = 0;
          }
        }
        if (wSumNull > 0 && Math.abs(wSumNull - 1) > 1e-14) {
          const invN = 1 / wSumNull;
          for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] *= invN;
        }
        kktMadeProgress = true;
        if (hitsBoundary) {
          const dropped = activeIdx[dropPos];
          inActive[dropped] = 0;
          activeIdx[dropPos] = activeIdx[sCount - 1];
          sCount -= 1;
          justAdded = -1;
          zeroAlphaStreak = 0;
          continue;
        }
        break;
      }

      let allPositive = true;
      for (let a = 0; a < sCount; a++) {
        if (kktSol[a] <= 1e-14) {
          allPositive = false;
          break;
        }
      }

      if (allPositive) {
        wCur.fill(0);
        let uSum = 0;
        for (let a = 0; a < sCount; a++) {
          const val = kktSol[a];
          wCur[activeIdx[a]] = val;
          uSum += val;
        }
        if (uSum > 0 && Math.abs(uSum - 1) > 1e-14) {
          const invU = 1 / uSum;
          for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] *= invU;
        }

        spCur = 0;
        if (hasAdc) {
          for (let a = 0; a < sCount; a++) {
            const ia = activeIdx[a];
            spCur += penVec[ia] * wCur[ia];
          }
        }

        let gradDotW = 0;
        let minGrad = Infinity;
        let bestAddIdx = -1;
        let bestAddGrad = Infinity;
        for (let j = 0; j < k; j++) {
          if (excludedMask && excludedMask[j]) continue;
          const rowOff = j * k;
          let acc = 0;
          for (let a = 0; a < sCount; a++) {
            const ia = activeIdx[a];
            acc += centeredGram[rowOff + ia] * wCur[ia];
          }
          gw[j] = acc;
          const gj = 2 * (acc - yDotA[j] + (hasAdc ? spCur * penVec[j] : 0));
          grad[j] = gj;
          gradDotW += gj * wCur[j];
          if (gj < minGrad) minGrad = gj;
          if (!inActive[j] && gj < bestAddGrad) {
            bestAddGrad = gj;
            bestAddIdx = j;
          }
        }

        dualityGap = Math.max(0, gradDotW - minGrad);
        kktMadeProgress = true;
        zeroAlphaStreak = 0;
        justAdded = -1;
        if (dualityGap <= SIMPLEX_POLISH_TOL) break;
        if (bestAddIdx < 0 || bestAddGrad >= gradDotW - 1e-15 || sCount >= MAX_ACTIVE_SET_DIM) {
          break;
        }
        activeIdx[sCount++] = bestAddIdx;
        inActive[bestAddIdx] = 1;
        justAdded = bestAddIdx;
      } else {
        let alpha = 1;
        let dropPos = -1;
        let mostNeg = Infinity;
        for (let a = 0; a < sCount; a++) {
          const ua = kktSol[a];
          if (ua <= 1e-14) {
            const wa = wCur[activeIdx[a]];
            let step: number;
            if (wa <= 0) {
              step = 0;
            } else if (ua >= 0) {
              step = 1;
            } else {
              const denom = wa - ua;
              step = denom > 1e-18 ? Math.min(1, Math.max(0, wa / denom)) : 0;
            }
            if (
              dropPos < 0 ||
              step < alpha - 1e-15 ||
              (Math.abs(step - alpha) <= 1e-15 && ua < mostNeg)
            ) {
              alpha = step;
              dropPos = a;
              mostNeg = ua;
            }
          }
        }
        if (dropPos < 0 || sCount <= 1) break;
        const dropped = activeIdx[dropPos];
        if (alpha <= 1e-15) {
          zeroAlphaStreak += 1;
          if (dropped === justAdded || zeroAlphaStreak >= sCount) {
            wCur[dropped] = 0;
            inActive[dropped] = 0;
            activeIdx[dropPos] = activeIdx[sCount - 1];
            sCount -= 1;
            break;
          }
        } else {
          zeroAlphaStreak = 0;
          kktMadeProgress = true;
        }
        let wSumStep = 0;
        for (let a = 0; a < sCount; a++) {
          const ia = activeIdx[a];
          if (a === dropPos) {
            wCur[ia] = 0;
            continue;
          }
          const nextVal = wCur[ia] + alpha * (kktSol[a] - wCur[ia]);
          if (nextVal > 1e-15) {
            wCur[ia] = nextVal;
            wSumStep += nextVal;
          } else {
            wCur[ia] = 0;
          }
        }
        inActive[dropped] = 0;
        activeIdx[dropPos] = activeIdx[sCount - 1];
        sCount -= 1;
        if (wSumStep > 0 && Math.abs(wSumStep - 1) > 1e-14) {
          const invStep = 1 / wSumStep;
          for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] *= invStep;
        }
      }
    }

    if (dualityGap <= SIMPLEX_POLISH_TOL) break;
    if (totalPwIters >= MAX_PAIRWISE_FW_ITERS) break;

    let nzCount = 0;
    spCur = 0;
    for (let i = 0; i < k; i++) {
      const wi = wCur[i];
      if (wi > 1e-15) {
        activeIdx[nzCount++] = i;
        if (hasAdc) spCur += penVec[i] * wi;
      } else {
        wCur[i] = 0;
      }
    }
    for (let i = 0; i < k; i++) {
      const rowOff = i * k;
      let acc = 0;
      for (let a = 0; a < nzCount; a++) {
        const ia = activeIdx[a];
        acc += centeredGram[rowOff + ia] * wCur[ia];
      }
      gw[i] = acc;
    }

    const burstLimit = Math.min(PAIRWISE_FW_BURST_ITERS, MAX_PAIRWISE_FW_ITERS - totalPwIters);
    let burstSteps = 0;
    for (let pw = 0; pw < burstLimit; pw++) {
      let gradDotW = 0;
      let minGrad = Infinity;
      let minIdx = 0;
      let maxActiveGrad = -Infinity;
      let maxActiveIdx = -1;

      for (let i = 0; i < k; i++) {
        if (excludedMask && excludedMask[i]) continue;
        const gi = 2 * (gw[i] - yDotA[i] + (hasAdc ? spCur * penVec[i] : 0));
        grad[i] = gi;
        const wi = wCur[i];
        gradDotW += gi * wi;
        if (gi < minGrad) {
          minGrad = gi;
          minIdx = i;
        }
        if (wi > 1e-15 && gi > maxActiveGrad) {
          maxActiveGrad = gi;
          maxActiveIdx = i;
        }
      }

      dualityGap = Math.max(0, gradDotW - minGrad);
      if (dualityGap <= SIMPLEX_POLISH_TOL || maxActiveIdx < 0 || minIdx === maxActiveIdx) {
        break;
      }

      const iIdx = maxActiveIdx;
      const jIdx = minIdx;
      const dp = hasAdc ? penVec[jIdx] - penVec[iIdx] : 0;
      const hess =
        2 *
        (centeredGram[jIdx * k + jIdx] +
          centeredGram[iIdx * k + iIdx] -
          2 * centeredGram[iIdx * k + jIdx] +
          dp * dp);
      const num = maxActiveGrad - minGrad;
      if (num <= 0) break;
      const delta = hess > 1e-18 ? Math.min(wCur[iIdx], num / hess) : wCur[iIdx];
      if (delta <= 1e-16) break;

      iterations += 1;
      totalPwIters += 1;
      burstSteps += 1;
      const nextWi = wCur[iIdx] - delta;
      wCur[iIdx] = nextWi > 1e-16 ? nextWi : 0;
      wCur[jIdx] += delta;
      for (let m = 0; m < k; m++) {
        const rowOff = m * k;
        gw[m] += delta * (centeredGram[rowOff + jIdx] - centeredGram[rowOff + iIdx]);
      }
      if (hasAdc) spCur += delta * dp;
    }

    if (dualityGap <= SIMPLEX_POLISH_TOL) break;
    if (burstSteps === 0 && !kktMadeProgress) break;
  }

  let dustRemoved = false;
  let wSum = 0;
  let bestIdx = 0;
  let bestWeight = -1;
  sCount = 0;
  for (let i = 0; i < k; i++) {
    const wi = wCur[i];
    if (wi > bestWeight) {
      bestWeight = wi;
      bestIdx = i;
    }
    if (wi > 0 && wi < SIMPLEX_DUST_EPS) {
      dustRemoved = true;
    }
  }

  const preStripGap = dualityGap;
  if (dustRemoved) {
    for (let i = 0; i < k; i++) grad[i] = wCur[i];
  }

  for (let i = 0; i < k; i++) {
    const wi = wCur[i];
    if (wi < SIMPLEX_DUST_EPS) {
      wCur[i] = 0;
    } else {
      wSum += wi;
      activeIdx[sCount++] = i;
    }
  }
  if (wSum > 0) {
    const invSum = 1 / wSum;
    for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] *= invSum;
  } else {
    wCur.fill(0);
    wCur[bestIdx] = 1;
    activeIdx[0] = bestIdx;
    sCount = 1;
  }

  if (dustRemoved && sCount >= 2 && sCount <= MAX_ACTIVE_SET_DIM) {
    if (
      solveActiveSetKkt(
        activeIdx,
        sCount,
        centeredGram,
        penVec,
        hasAdc,
        yDotA,
        k,
        kktMat,
        kktRhs,
        kktSol,
      ) === 1
    ) {
      let validClean = true;
      let cleanSum = 0;
      for (let a = 0; a < sCount; a++) {
        if (kktSol[a] < SIMPLEX_DUST_EPS) {
          validClean = false;
          break;
        }
        cleanSum += kktSol[a];
      }
      if (validClean && cleanSum > 0) {
        const invC = 1 / cleanSum;
        for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] = kktSol[a] * invC;
      }
    }
  }

  let wGw = 0;
  let wDotB = 0;
  let spFinal = 0;
  for (let a = 0; a < sCount; a++) {
    const ia = activeIdx[a];
    const wi = wCur[ia];
    wDotB += wi * yDotA[ia];
    if (hasAdc) spFinal += wi * penVec[ia];
  }
  let finalGradDotW = 0;
  let finalMinGrad = Infinity;
  for (let i = 0; i < k; i++) {
    if (excludedMask && excludedMask[i]) continue;
    const rowOff = i * k;
    let acc = 0;
    for (let a = 0; a < sCount; a++) {
      const ia = activeIdx[a];
      acc += centeredGram[rowOff + ia] * wCur[ia];
    }
    const wi = wCur[i];
    if (wi > 0) wGw += wi * acc;
    const gi = 2 * (acc - yDotA[i] + (hasAdc ? spFinal * penVec[i] : 0));
    finalGradDotW += gi * wi;
    if (gi < finalMinGrad) finalMinGrad = gi;
  }
  dualityGap = Math.max(0, finalGradDotW - finalMinGrad);

  if (dustRemoved && dualityGap > 1e-11 && preStripGap < dualityGap) {
    sCount = 0;
    let restoreSum = 0;
    for (let i = 0; i < k; i++) {
      const wi = grad[i];
      if (wi > 1e-14) {
        wCur[i] = wi;
        restoreSum += wi;
        activeIdx[sCount++] = i;
      } else {
        wCur[i] = 0;
      }
    }
    if (restoreSum > 0 && Math.abs(restoreSum - 1) > 1e-14) {
      const invR = 1 / restoreSum;
      for (let a = 0; a < sCount; a++) wCur[activeIdx[a]] *= invR;
    }
    wGw = 0;
    wDotB = 0;
    spFinal = 0;
    for (let a = 0; a < sCount; a++) {
      const ia = activeIdx[a];
      const wi = wCur[ia];
      wDotB += wi * yDotA[ia];
      if (hasAdc) spFinal += wi * penVec[ia];
    }
    finalGradDotW = 0;
    finalMinGrad = Infinity;
    for (let i = 0; i < k; i++) {
      if (excludedMask && excludedMask[i]) continue;
      const rowOff = i * k;
      let acc = 0;
      for (let a = 0; a < sCount; a++) {
        const ia = activeIdx[a];
        acc += centeredGram[rowOff + ia] * wCur[ia];
      }
      const wi = wCur[i];
      if (wi > 0) wGw += wi * acc;
      const gi = 2 * (acc - yDotA[i] + (hasAdc ? spFinal * penVec[i] : 0));
      finalGradDotW += gi * wi;
      if (gi < finalMinGrad) finalMinGrad = gi;
    }
    dualityGap = Math.max(0, finalGradDotW - finalMinGrad);
  }

  const distSq = Math.max(0, wGw - 2 * wDotB + yNormSq);
  const distance = Math.sqrt(distSq);
  const objective = distSq + spFinal * spFinal;

  return {
    weights: new Float64Array(wCur),
    distance,
    objective,
    dualityGap,
    iterations,
  };
}

/**
 * Convenience wrapper around `prepareCentroidSimplex` + `solveCentroidSimplex`
 * returning a full `AdmixtureFitResult` matching `fitAdmixture`'s exact ADC objective.
 */
export function fastFitCentroidSimplex(
  sources: readonly SourceSample[],
  targetCoords: G25Vector,
  targetLabel = 'Target',
  adcPenalty: AdcPenalty = 0,
  orderedGroups?: readonly string[],
): AdmixtureFitResult {
  if (sources.length === 0) {
    throw new Error('At least one source sample is required to fit admixture.');
  }

  const prepared = prepareCentroidSimplex(sources);
  const solved = solveCentroidSimplex(prepared, targetCoords, adcPenalty);
  const boundedSources = prepared.sources;
  const weights = solved.weights;

  const fitted = new Array<number>(G25_DIMENSIONS).fill(0);
  const groupTotals = new Map<string, number>();
  const groupCounts = new Map<string, number>();

  for (let i = 0; i < boundedSources.length; i++) {
    const src = boundedSources[i];
    const w = weights[i];
    groupTotals.set(src.group, (groupTotals.get(src.group) ?? 0) + w);
    groupCounts.set(src.group, (groupCounts.get(src.group) ?? 0) + 1);
    if (w > 0) {
      for (let d = 0; d < G25_DIMENSIONS; d++) {
        fitted[d] += w * src.coords[d];
      }
    }
  }

  const fittedCoords = fitted as unknown as G25Vector;

  let presentGroups: string[];
  if (orderedGroups) {
    const orderedSet = new Set(orderedGroups);
    presentGroups = [
      ...orderedGroups.filter(g => groupCounts.has(g)),
      ...[...groupCounts.keys()].filter(g => !orderedSet.has(g)),
    ];
  } else {
    presentGroups = [...groupCounts.keys()];
  }

  const shares: GroupShare[] = presentGroups.map(group => ({
    group,
    share: groupTotals.get(group) ?? 0,
    sampleCount: groupCounts.get(group) ?? 0,
  }));

  const sampleWeights = boundedSources
    .map((sample, i) => ({ sample, weight: weights[i] }))
    .filter(item => item.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  return {
    targetLabel,
    distance: solved.distance,
    adcPenalty,
    shares,
    sampleWeights,
    fittedCoords,
  };
}

/**
 * Generalized Ghost / Component Subtraction profile:
 * Removes a chosen group's fitted vector contribution from the target and re-models
 * the residual ghost coordinates against the remaining source groups.
 */
export function computeGhostProfile(
  sources: readonly SourceSample[],
  baseFit: AdmixtureFitResult,
  target: G25Vector,
  subtractGroup: string,
  adcPenalty: AdcPenalty = 0,
): GhostOutcome {
  const matching = sources.filter(s => s.group === subtractGroup);
  if (matching.length === 0) {
    return { ok: false, reason: 'group_missing', share: 0 };
  }

  const remaining = sources.filter(s => s.group !== subtractGroup);
  if (remaining.length === 0) {
    return { ok: false, reason: 'no_remaining_sources', share: 1 };
  }

  const weightBySampleId = new Map<string, number>();
  for (const item of baseFit.sampleWeights) {
    weightBySampleId.set(item.sample.id, item.weight);
  }

  let groupShare = 0;
  const removedPart = new Array<number>(G25_DIMENSIONS).fill(0);
  for (const src of matching) {
    const w = weightBySampleId.get(src.id) ?? 0;
    groupShare += w;
    if (w > 0) {
      for (let k = 0; k < G25_DIMENSIONS; k++) {
        removedPart[k] += w * src.coords[k];
      }
    }
  }

  if (groupShare < 0.005) {
    return { ok: false, reason: 'share_too_small', share: groupShare };
  }
  if (groupShare > 0.98) {
    return { ok: false, reason: 'share_too_large', share: groupShare };
  }

  const denom = 1 - groupShare;
  const ghost = new Array<number>(G25_DIMENSIONS);
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    ghost[k] = (target[k] - removedPart[k]) / denom;
  }
  const ghostCoords = ghost as unknown as G25Vector;
  const cleanGroup = subtractGroup.replace(/[^A-Za-z0-9]+/g, '');
  const ghostLabel = `Ghost_Minus${cleanGroup}_${baseFit.targetLabel.replace(/[\s,]+/g, '_')}`;
  const remainingOrder = baseFit.shares.map(s => s.group).filter(g => g !== subtractGroup);
  const ghostFit = fitAdmixture(remaining, ghostCoords, ghostLabel, adcPenalty, remainingOrder);

  return {
    ok: true,
    subtractedGroup: subtractGroup,
    subtractedShare: groupShare,
    ghostLabel,
    ghostCoords,
    ghostFit,
  };
}

/** Build the ordered source sample list for a preset + granularity mode (Parent vs Subgroup). */
export function buildPresetSources(
  presetId: ModelPresetId,
  granularity: GranularityMode,
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
): { readonly sources: readonly SourceSample[]; readonly groupOrder: readonly string[] } {
  const preset = G25_MODEL_PRESETS.find(p => p.id === presetId) ?? G25_MODEL_PRESETS[0];
  const matchedCohorts = cohorts.filter(c => c.models.includes(preset.id));
  const sources: SourceSample[] = matchedCohorts.map(cohort => {
    const group = granularity === 'parent' ? cohort.parentGroup : cohort.subgroup;
    return {
      id: cohort.id,
      label: `${group}:${cohort.rawKey}`,
      group,
      coords: cohort.coords,
      cohort,
    };
  });
  const groupOrder = granularity === 'parent' ? preset.parentOrder : preset.subgroupOrder;
  return { sources, groupOrder };
}

/**
 * Enumerate every distinct ancient comparison group available across the cited corpus
 * for the requested granularity (`parent` or `subgroup`), with cohort and sample counts.
 */
export function listAvailableGroups(
  granularity: GranularityMode,
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
): readonly GroupCatalogEntry[] {
  const byGroup = new Map<string, { parentGroup: string; cohortCount: number; sampleCount: number }>();
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    const group = granularity === 'parent' ? c.parentGroup : c.subgroup;
    const prev = byGroup.get(group);
    if (prev) {
      prev.cohortCount += 1;
      prev.sampleCount += c.n;
    } else {
      byGroup.set(group, { parentGroup: c.parentGroup, cohortCount: 1, sampleCount: c.n });
    }
  }
  return Array.from(byGroup.entries()).map(([group, stats]) => ({
    group,
    parentGroup: stats.parentGroup,
    cohortCount: stats.cohortCount,
    sampleCount: stats.sampleCount,
  }));
}

const PRESET_CANONICAL_EPOCH: Readonly<Partial<Record<ModelPresetId, Exclude<MapEpoch, 'modern'>>>> = {
  copper_bronze_europe: 'copper_bronze',
  prehistoric_trb_cw_bb: 'copper_bronze',
  mena_copper_bronze: 'copper_bronze',
  south_asia_bronze: 'copper_bronze',
  east_asia_bronze: 'copper_bronze',
  southeast_asia_bronze: 'copper_bronze',
  sub_saharan_africa_bronze: 'copper_bronze',
  americas_bronze: 'copper_bronze',
  european_iron_age: 'iron_age',
  mena_iron_age: 'iron_age',
  south_asia_iron_age: 'iron_age',
  east_asia_iron_age: 'iron_age',
  southeast_asia_iron_age: 'iron_age',
  sub_saharan_africa_iron_age: 'iron_age',
  americas_iron_age: 'iron_age',
  migration_period_europe: 'migration',
  mena_migration: 'migration',
  south_asia_migration: 'migration',
  east_asia_migration: 'migration',
  southeast_asia_migration: 'migration',
  sub_saharan_africa_migration: 'migration',
  americas_migration: 'migration',
  medieval_europe: 'medieval',
  mena_medieval: 'medieval',
  south_asia_medieval: 'medieval',
  east_asia_medieval: 'medieval',
  southeast_asia_medieval: 'medieval',
  sub_saharan_africa_medieval: 'medieval',
  americas_medieval: 'medieval',
};

const ANCIENT_EPOCHS_LIST: readonly Exclude<MapEpoch, 'modern'>[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
];

/**
 * Build a customized comparison-group source list by subtracting excluded groups from a preset
 * and/or adding any additional cited ancient groups from the corpus (deduplicated by cohort ID).
 * When `includeExtendedForActiveGroups` is true and `extraAncient` is provided, every active
 * preset (and added) group is enriched with up to `maxExtraPerGroup` (default 12) stratified
 * highest-`n` epoch-matched cohorts from `extraAncient` (capped strictly within `MAX_SOLVER_SOURCES`)
 * while keeping default (`includeExtendedForActiveGroups: false`) core-preset parity bit-identical.
 */
export function buildCustomPresetSources(
  presetId: ModelPresetId,
  granularity: GranularityMode,
  options: {
    readonly excludedGroups?: ReadonlySet<string> | readonly string[];
    readonly addedGroups?: readonly string[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly includeExtendedForActiveGroups?: boolean;
    readonly maxExtraPerGroup?: number;
  } = {},
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
): CustomPresetSourcesResult {
  const includeExtended = Boolean(options.includeExtendedForActiveGroups);
  const hasExtra = Boolean(options.extraAncient && options.extraAncient.length > 0);
  const maxExtraPerGroup =
    typeof options.maxExtraPerGroup === 'number' && Number.isFinite(options.maxExtraPerGroup)
      ? Math.max(0, Math.floor(options.maxExtraPerGroup))
      : 12;

  const base = buildPresetSources(presetId, granularity, cohorts);
  const excludedSet =
    options.excludedGroups instanceof Set
      ? options.excludedGroups
      : new Set(options.excludedGroups ?? []);
  const addedList = options.addedGroups ?? [];

  const presetGroupSet = new Set(base.groupOrder);
  const removedGroups = base.groupOrder.filter(g => excludedSet.has(g));
  const seenCohortIds = new Set<string>();
  const sources: SourceSample[] = [];

  for (let i = 0; i < base.sources.length; i++) {
    const src = base.sources[i];
    if (excludedSet.has(src.group)) continue;
    if (seenCohortIds.has(src.id)) continue;
    seenCohortIds.add(src.id);
    sources.push(src);
  }

  const effectiveAdded: string[] = [];
  const addedGroupSet = new Set<string>();
  for (let i = 0; i < addedList.length; i++) {
    const groupName = addedList[i];
    if (excludedSet.has(groupName) || presetGroupSet.has(groupName) || addedGroupSet.has(groupName)) {
      continue;
    }
    const matching = cohorts.filter(
      c =>
        (granularity === 'parent' ? c.parentGroup : c.subgroup) === groupName &&
        !seenCohortIds.has(c.id),
    );
    const hasExtraMatch =
      includeExtended &&
      hasExtra &&
      maxExtraPerGroup > 0 &&
      (options.extraAncient ?? []).some(
        c =>
          (granularity === 'parent' ? c.parentGroup : c.subgroup) === groupName &&
          !seenCohortIds.has(c.id),
      );
    if (matching.length === 0 && !hasExtraMatch) continue;
    addedGroupSet.add(groupName);
    effectiveAdded.push(groupName);
    for (let j = 0; j < matching.length; j++) {
      const cohort = matching[j];
      if (seenCohortIds.has(cohort.id)) continue;
      seenCohortIds.add(cohort.id);
      sources.push({
        id: cohort.id,
        label: `${groupName}:${cohort.rawKey}`,
        group: groupName,
        coords: cohort.coords,
        cohort,
      });
    }
  }

  if (includeExtended && hasExtra && maxExtraPerGroup > 0) {
    const remainingBudget = Math.max(0, MAX_SOLVER_SOURCES - sources.length);
    if (remainingBudget > 0) {
      const extraAncient = options.extraAncient ?? [];
      const coreEpochsByGroup = new Map<string, Set<Exclude<MapEpoch, 'modern'>>>();
      const presentCoreGroups = new Set<string>();
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i];
        presentCoreGroups.add(src.group);
        const cohort = src.cohort;
        if (!cohort) continue;
        let epSet = coreEpochsByGroup.get(src.group);
        if (!epSet) {
          epSet = new Set<Exclude<MapEpoch, 'modern'>>();
          coreEpochsByGroup.set(src.group, epSet);
        }
        if (cohort.epoch !== undefined) {
          epSet.add(cohort.epoch);
        } else {
          for (let e = 0; e < ANCIENT_EPOCHS_LIST.length; e++) {
            const ep = ANCIENT_EPOCHS_LIST[e];
            if (cohortMatchesEpoch(cohort, ep)) epSet.add(ep);
          }
        }
      }

      const extraByGroup = new Map<string, AncientCohort[]>();
      const seenExtraIds = new Set<string>();
      for (let i = 0; i < extraAncient.length; i++) {
        const c = extraAncient[i];
        if (seenCohortIds.has(c.id) || seenExtraIds.has(c.id)) continue;
        seenExtraIds.add(c.id);
        const gk = granularity === 'parent' ? c.parentGroup : c.subgroup;
        if (excludedSet.has(gk)) continue;
        let bucket = extraByGroup.get(gk);
        if (!bucket) {
          bucket = [];
          extraByGroup.set(gk, bucket);
        }
        bucket.push(c);
      }

      const groupsToEnrich: string[] = [];
      const seenEnrich = new Set<string>();
      for (let i = 0; i < base.groupOrder.length; i++) {
        const g = base.groupOrder[i];
        if (excludedSet.has(g) || seenEnrich.has(g)) continue;
        const bucket = extraByGroup.get(g);
        const hasPresetValidatedExtra =
          bucket !== undefined && bucket.some(c => c.models.includes(presetId));
        if (presentCoreGroups.has(g) || hasPresetValidatedExtra) {
          seenEnrich.add(g);
          groupsToEnrich.push(g);
        }
      }
      for (let i = 0; i < effectiveAdded.length; i++) {
        const g = effectiveAdded[i];
        if (!excludedSet.has(g) && !seenEnrich.has(g)) {
          seenEnrich.add(g);
          groupsToEnrich.push(g);
        }
      }
      for (const g of presentCoreGroups) {
        if (!excludedSet.has(g) && !seenEnrich.has(g)) {
          seenEnrich.add(g);
          groupsToEnrich.push(g);
        }
      }

      const canonicalPresetEpoch = PRESET_CANONICAL_EPOCH[presetId];
      const maxRounds = Math.min(maxExtraPerGroup, remainingBudget);
      const eligibleByGroup: {
        readonly groupName: string;
        readonly eligible: readonly AncientCohort[];
      }[] = [];

      for (let i = 0; i < groupsToEnrich.length; i++) {
        const groupName = groupsToEnrich[i];
        const rawCandidates = extraByGroup.get(groupName);
        if (!rawCandidates || rawCandidates.length === 0) continue;

        const coreEpochs = coreEpochsByGroup.get(groupName);
        let allowedEpochs: ReadonlySet<Exclude<MapEpoch, 'modern'>> | null = null;
        if (addedGroupSet.has(groupName)) {
          allowedEpochs = coreEpochs && coreEpochs.size > 0 ? coreEpochs : null;
        } else if (canonicalPresetEpoch !== undefined) {
          allowedEpochs = new Set([canonicalPresetEpoch]);
        } else if (coreEpochs && coreEpochs.size > 0) {
          allowedEpochs = coreEpochs;
        }

        const eligible: AncientCohort[] = [];
        for (let j = 0; j < rawCandidates.length; j++) {
          const c = rawCandidates[j];
          if (seenCohortIds.has(c.id)) continue;
          if (!c.models.includes(presetId) && allowedEpochs !== null) {
            if (c.epoch !== undefined) {
              if (!allowedEpochs.has(c.epoch)) continue;
            } else if (c.models.length > 0) {
              let epochOk = false;
              for (const ep of allowedEpochs) {
                if (cohortMatchesEpoch(c, ep)) {
                  epochOk = true;
                  break;
                }
              }
              if (!epochOk) continue;
            }
          }
          eligible.push(c);
        }
        if (eligible.length === 0) continue;

        eligible.sort((a, b) => {
          const nDiff = (b.n ?? 1) - (a.n ?? 1);
          if (nDiff !== 0) return nDiff;
          const pDiff =
            (b.models.includes(presetId) ? 1 : 0) - (a.models.includes(presetId) ? 1 : 0);
          if (pDiff !== 0) return pDiff;
          const mDiff = (b.models.length > 0 ? 1 : 0) - (a.models.length > 0 ? 1 : 0);
          if (mDiff !== 0) return mDiff;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });

        eligibleByGroup.push({
          groupName,
          eligible: eligible.slice(0, maxRounds),
        });
      }

      const quotas = new Int32Array(eligibleByGroup.length);
      let allocated = 0;
      for (let round = 0; round < maxRounds && allocated < remainingBudget; round++) {
        let progressed = false;
        for (let gIdx = 0; gIdx < eligibleByGroup.length && allocated < remainingBudget; gIdx++) {
          if (round < eligibleByGroup[gIdx].eligible.length) {
            quotas[gIdx] += 1;
            allocated += 1;
            progressed = true;
          }
        }
        if (!progressed) break;
      }

      for (let gIdx = 0; gIdx < eligibleByGroup.length; gIdx++) {
        const { groupName, eligible } = eligibleByGroup[gIdx];
        const limit = quotas[gIdx];
        for (let j = 0; j < limit; j++) {
          const cohort = eligible[j];
          if (seenCohortIds.has(cohort.id)) continue;
          seenCohortIds.add(cohort.id);
          sources.push({
            id: cohort.id,
            label: `${groupName}:${cohort.rawKey}`,
            group: groupName,
            coords: cohort.coords,
            cohort,
          });
        }
      }
    }
  }

  const presentSet = new Set(sources.map(s => s.group));
  const finalAdded = effectiveAdded.filter(g => presentSet.has(g));
  const orderedPresent = new Set<string>();
  const groupOrder: string[] = [];
  for (const g of base.groupOrder) {
    if (!excludedSet.has(g) && !orderedPresent.has(g)) {
      orderedPresent.add(g);
      groupOrder.push(g);
    }
  }
  for (const g of finalAdded) {
    if (!orderedPresent.has(g)) {
      orderedPresent.add(g);
      groupOrder.push(g);
    }
  }
  for (const g of presentSet) {
    if (!orderedPresent.has(g)) {
      orderedPresent.add(g);
      groupOrder.push(g);
    }
  }
  const activeGroups = groupOrder.filter(g => presentSet.has(g));

  return {
    sources,
    groupOrder,
    activeGroups,
    removedGroups,
    addedGroups: finalAdded,
  };
}

/**
 * Compare a customized admixture fit against its unmodified baseline fit to show exact
 * distance change and per-group weight redistribution (e.g. after removing a grabby group).
 */
export function compareAdmixtureFits(
  baseline: AdmixtureFitResult,
  customized: AdmixtureFitResult,
): AdmixtureDiffResult {
  const baseMap = new Map<string, number>();
  for (const item of baseline.shares) baseMap.set(item.group, item.share);
  const customMap = new Map<string, number>();
  for (const item of customized.shares) customMap.set(item.group, item.share);

  const orderedGroups: string[] = [];
  const seen = new Set<string>();
  for (const item of customized.shares) {
    if (!seen.has(item.group)) {
      seen.add(item.group);
      orderedGroups.push(item.group);
    }
  }
  for (const item of baseline.shares) {
    if (!seen.has(item.group)) {
      seen.add(item.group);
      orderedGroups.push(item.group);
    }
  }

  const deltas: GroupShareDelta[] = orderedGroups.map(group => {
    const inBase = baseMap.has(group);
    const inCustom = customMap.has(group);
    const baselineShare = baseMap.get(group) ?? 0;
    const customShare = customMap.get(group) ?? 0;
    const deltaShare = customShare - baselineShare;
    let status: GroupShareDelta['status'];
    if (!inBase && inCustom) status = 'added';
    else if (inBase && !inCustom) status = 'removed';
    else if (Math.abs(deltaShare) >= 0.0005) status = 'changed';
    else status = 'unchanged';
    return { group, baselineShare, customShare, deltaShare, status };
  });

  return {
    distanceDelta: customized.distance - baseline.distance,
    deltas,
  };
}

/** Ordered metadata for all five supported geographic map epochs. */
export const MAP_EPOCH_METADATA: readonly MapEpochMeta[] = [
  { id: 'modern', label: 'Modern (~2000 CE)', approxDate: '~2000 CE', defaultPresetId: null },
  { id: 'medieval', label: 'Medieval (850 to 1600 CE)', approxDate: '850 to 1600 CE', defaultPresetId: 'medieval_europe' },
  { id: 'migration', label: 'Migration Period (250 to 850 CE)', approxDate: '250 to 850 CE', defaultPresetId: 'migration_period_europe' },
  { id: 'iron_age', label: 'Iron Age (800 BCE to 250 CE)', approxDate: '800 BCE to 250 CE', defaultPresetId: 'european_iron_age' },
  {
    id: 'copper_bronze',
    label: 'Copper & Bronze Age (3600 to 800 BCE; Chalcolithic 4500 to 3600 BCE)',
    approxDate: '3600 to 800 BCE (Chalcolithic 4500 to 3600 BCE)',
    defaultPresetId: 'copper_bronze_europe',
  },
];

/** Map any historical MapEpoch to its canonical ModelPresetId within a WorldScopeId (default: Europe). */
export function epochToPresetId(
  epoch: Exclude<MapEpoch, 'modern'>,
  worldScope: WorldScopeId = 'europe',
): ModelPresetId {
  return epochToPresetIdForScope(epoch, worldScope);
}

function inferRegionalScopeFromMapRegion(region: MapRegionId): WorldScopeId | undefined {
  switch (region) {
    case 'world':
      return 'global';
    case 'mena':
    case 'south_asia':
    case 'east_asia':
    case 'southeast_asia':
    case 'sub_saharan_africa':
    case 'americas':
      return region;
    default:
      return undefined;
  }
}

/**
 * Test whether an AncientCohort belongs to a specific chronological MapEpoch.
 * Honors explicit `cohort.epoch` when set (supporting both European preset cohorts
 * and global non-European cohorts without polluting European admixture presets),
 * falling back to `cohort.models` for core cohorts without an explicit `epoch` field.
 */
export function cohortMatchesEpoch(
  cohort: AncientCohort,
  epoch: Exclude<MapEpoch, 'modern'>,
  includePrehistoric = false,
): boolean {
  if (cohort.epoch !== undefined) {
    if (cohort.epoch === epoch) return true;
    if (
      epoch === 'iron_age' &&
      includePrehistoric &&
      cohort.models.includes('prehistoric_trb_cw_bb')
    ) {
      return true;
    }
    return false;
  }
  const presetId = epochToPresetId(epoch);
  if (epoch === 'iron_age' && includePrehistoric) {
    return (
      cohort.models.includes('european_iron_age') ||
      cohort.models.includes('prehistoric_trb_cw_bb')
    );
  }
  return cohort.models.includes(presetId);
}

const REGIONAL_SCOPES_FOR_GLOBAL: readonly Exclude<WorldScopeId, 'global'>[] = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

/** List distinct groups available inside a specific MapEpoch (Modern or any historical era), optionally scoped to a WorldScopeId. */
export function listEpochGroups(
  epoch: MapEpoch,
  granularity: GranularityMode = 'parent',
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
  worldScope?: WorldScopeId,
  includePeriphery = false,
): readonly GroupCatalogEntry[] {
  if (epoch === 'modern') {
    return listModernGroups(granularity, modern, worldScope ?? 'global', includePeriphery);
  }
  const effectiveScope = worldScope ?? 'europe';
  const order: string[] = [];
  if (effectiveScope === 'global') {
    for (let i = 0; i < REGIONAL_SCOPES_FOR_GLOBAL.length; i++) {
      const regPresetId = epochToPresetId(epoch, REGIONAL_SCOPES_FOR_GLOBAL[i]);
      const regPreset = G25_MODEL_PRESETS.find(p => p.id === regPresetId);
      if (regPreset) {
        order.push(...(granularity === 'parent' ? regPreset.parentOrder : regPreset.subgroupOrder));
      }
    }
  } else {
    const presetId = epochToPresetId(epoch, effectiveScope);
    const preset = G25_MODEL_PRESETS.find(p => p.id === presetId);
    if (preset) {
      order.push(...(granularity === 'parent' ? preset.parentOrder : preset.subgroupOrder));
    }
    if (includePeriphery) {
      for (const pScope of getPeripheryScopes(effectiveScope)) {
        const pPresetId = epochToPresetId(epoch, pScope);
        const pPreset = G25_MODEL_PRESETS.find(p => p.id === pPresetId);
        if (pPreset) {
          order.push(...(granularity === 'parent' ? pPreset.parentOrder : pPreset.subgroupOrder));
        }
      }
    }
  }
  const scopedCohorts =
    effectiveScope === 'global'
      ? cohorts
      : filterAncientByScope(cohorts, effectiveScope, includePeriphery);
  const subset = scopedCohorts.filter(c => c.models.length > 0 && cohortMatchesEpoch(c, epoch));
  const raw = listAvailableGroups(granularity, subset);
  const byName = new Map(raw.map(item => [item.group, item]));
  const ordered: GroupCatalogEntry[] = [];
  const seen = new Set<string>();
  for (const name of order) {
    const entry = byName.get(name);
    if (entry && !seen.has(name)) {
      seen.add(name);
      ordered.push(entry);
    }
  }
  for (const entry of raw) {
    if (!seen.has(entry.group)) {
      seen.add(entry.group);
      ordered.push(entry);
    }
  }
  return ordered;
}

/**
 * List only the adjacent periphery groups for a `(epoch, granularity, worldScope)`
 * combination, excluding groups already native to `worldScope`.
 */
export function listPeripheryEpochGroups(
  epoch: MapEpoch,
  granularity: GranularityMode = 'parent',
  worldScope: WorldScopeId = 'europe',
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
): readonly GroupCatalogEntry[] {
  if (worldScope === 'global') return [];
  const nativeSet = new Set(
    listEpochGroups(epoch, granularity, cohorts, modern, worldScope, false).map(g => g.group),
  );
  const combined = listEpochGroups(epoch, granularity, cohorts, modern, worldScope, true);
  return combined.filter(g => !nativeSet.has(g.group));
}

/**
 * Build SourceSample centroids (one representative mean vector per group) for fast
 * multi-point map ancestry pie computation or custom group-mix synthesis across all 5 epochs.
 */
export function buildGroupCentroids(
  sourceEpoch: MapEpoch,
  granularity: GranularityMode,
  options: {
    readonly presetId?: ModelPresetId;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly excludedGroups?: ReadonlySet<string> | readonly string[];
    readonly addedGroups?: readonly string[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
  } = {},
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
): readonly SourceSample[] {
  const excludedSet =
    options.excludedGroups instanceof Set
      ? options.excludedGroups
      : new Set(options.excludedGroups ?? []);
  const addedSet = new Set(options.addedGroups ?? []);

  if (sourceEpoch === 'modern') {
    let combinedModern: readonly ModernPopulation[];
    if (options.extraModern && options.extraModern.length > 0) {
      const seenMod = new Set<string>();
      const deduped: ModernPopulation[] = [];
      for (let i = 0; i < modern.length; i++) {
        if (!seenMod.has(modern[i].id)) {
          seenMod.add(modern[i].id);
          deduped.push(modern[i]);
        }
      }
      for (let i = 0; i < options.extraModern.length; i++) {
        if (!seenMod.has(options.extraModern[i].id)) {
          seenMod.add(options.extraModern[i].id);
          deduped.push(options.extraModern[i]);
        }
      }
      combinedModern = deduped;
    } else {
      combinedModern = modern;
    }
    const eraFilteredModern = filterIndigenousModernPopulations(combinedModern);
    const isAltEraModern = eraFilteredModern === combinedModern;
    const baseScoped =
      options.worldScope && options.worldScope !== 'global'
        ? filterModernByScope(eraFilteredModern, options.worldScope, Boolean(options.includePeriphery))
        : eraFilteredModern;
    const scopedIds = new Set(baseScoped.map(m => m.id));
    const addedPool =
      !isAltEraModern && addedSet.has('Americas Post-1492 Admixed')
        ? combinedModern
        : eraFilteredModern;
    const effectiveModern =
      addedSet.size > 0
        ? [
            ...baseScoped,
            ...addedPool.filter(m => {
              if (scopedIds.has(m.id)) return false;
              const gk = granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup;
              if (!addedSet.has(gk) && !addedSet.has(m.macroGroup)) return false;
              if (
                !isAltEraModern &&
                isPost1492ColonialOrAdmixed(m) &&
                gk !== 'Americas Post-1492 Admixed' &&
                m.macroGroup !== 'Americas Post-1492 Admixed'
              ) {
                return false;
              }
              return true;
            }),
          ]
        : baseScoped;
    const grouped = new Map<string, G25Vector[]>();
    for (let i = 0; i < effectiveModern.length; i++) {
      const m = effectiveModern[i];
      const groupKey = granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup;
      if (excludedSet.has(groupKey) || excludedSet.has(m.macroGroup)) continue;
      if (
        granularity === 'subgroup' &&
        NON_TERRITORIAL_DIASPORA_SUBGROUPS.has(groupKey) &&
        !addedSet.has(groupKey)
      ) {
        continue;
      }
      const list = grouped.get(groupKey);
      if (list) list.push(m.coords);
      else grouped.set(groupKey, [m.coords]);
    }
    const order: readonly string[] =
      granularity === 'subgroup' ? MODERN_SUBGROUP_ORDER : MODERN_PARENT_GROUP_ORDER;
    const out: SourceSample[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < order.length; i++) {
      const group = order[i];
      const vecs = grouped.get(group);
      if (!vecs || vecs.length === 0) continue;
      seen.add(group);
      out.push({
        id: `mod_centroid_${group}`,
        label: `${group}:Centroid`,
        group,
        coords: averageVectors(vecs),
      });
    }
    for (const [group, vecs] of grouped.entries()) {
      if (seen.has(group)) continue;
      out.push({
        id: `mod_centroid_${group}`,
        label: `${group}:Centroid`,
        group,
        coords: averageVectors(vecs),
      });
    }
    return out;
  }

  const effectiveScope = options.worldScope ?? 'europe';
  const combinedAncient =
    options.extraAncient && options.extraAncient.length > 0
      ? [...cohorts, ...options.extraAncient]
      : cohorts;

  if (effectiveScope === 'global' && options.presetId === undefined) {
    const regionalPresetIds = new Set<string>();
    const canonicalOrder: string[] = [];
    const seenOrder = new Set<string>();
    for (let i = 0; i < REGIONAL_SCOPES_FOR_GLOBAL.length; i++) {
      const regPresetId = epochToPresetId(sourceEpoch, REGIONAL_SCOPES_FOR_GLOBAL[i]);
      regionalPresetIds.add(regPresetId);
      const regPreset = G25_MODEL_PRESETS.find(p => p.id === regPresetId);
      if (regPreset) {
        const list = granularity === 'parent' ? regPreset.parentOrder : regPreset.subgroupOrder;
        for (let j = 0; j < list.length; j++) {
          if (!seenOrder.has(list[j])) {
            seenOrder.add(list[j]);
            canonicalOrder.push(list[j]);
          }
        }
      }
    }

    const grouped = new Map<string, G25Vector[]>();
    const seenCohortIds = new Set<string>();
    for (let i = 0; i < combinedAncient.length; i++) {
      const c = combinedAncient[i];
      if (seenCohortIds.has(c.id)) continue;
      if (c.models.length === 0 || !cohortMatchesEpoch(c, sourceEpoch)) continue;
      const gk = granularity === 'parent' ? c.parentGroup : c.subgroup;
      if (excludedSet.has(gk) || excludedSet.has(c.parentGroup)) continue;
      if (granularity === 'subgroup' && NON_TERRITORIAL_DIASPORA_SUBGROUPS.has(gk) && !addedSet.has(gk)) continue;
      const isAdded = addedSet.has(gk) || addedSet.has(c.parentGroup);
      const inRegionalEpoch = c.models.some(m => regionalPresetIds.has(m));
      if (!inRegionalEpoch && !isAdded) continue;
      seenCohortIds.add(c.id);
      const list = grouped.get(gk);
      if (list) list.push(c.coords);
      else grouped.set(gk, [c.coords]);
    }

    if (addedSet.size > 0) {
      for (const addedGroup of addedSet) {
        if (excludedSet.has(addedGroup) || grouped.has(addedGroup)) continue;
        for (let i = 0; i < combinedAncient.length; i++) {
          const c = combinedAncient[i];
          if (seenCohortIds.has(c.id) || c.models.length === 0) continue;
          const gk = granularity === 'parent' ? c.parentGroup : c.subgroup;
          if (gk !== addedGroup || excludedSet.has(c.parentGroup)) continue;
          seenCohortIds.add(c.id);
          const list = grouped.get(gk);
          if (list) list.push(c.coords);
          else grouped.set(gk, [c.coords]);
        }
      }
    }

    const out: SourceSample[] = [];
    const emitted = new Set<string>();
    for (let i = 0; i < canonicalOrder.length; i++) {
      const group = canonicalOrder[i];
      const vecs = grouped.get(group);
      if (!vecs || vecs.length === 0 || emitted.has(group)) continue;
      emitted.add(group);
      out.push({
        id: `anc_centroid_${group}`,
        label: `${group}:Centroid`,
        group,
        coords: averageVectors(vecs),
      });
    }
    for (const [group, vecs] of grouped.entries()) {
      if (emitted.has(group) || vecs.length === 0) continue;
      emitted.add(group);
      out.push({
        id: `anc_centroid_${group}`,
        label: `${group}:Centroid`,
        group,
        coords: averageVectors(vecs),
      });
    }
    return out;
  }

  const presetId = options.presetId ?? epochToPresetId(sourceEpoch, effectiveScope);
  const mergedAdded = options.includePeriphery && effectiveScope !== 'global'
    ? [
        ...addedSet,
        ...listPeripheryEpochGroups(
          sourceEpoch,
          granularity,
          effectiveScope,
          combinedAncient,
          modern,
        )
          .map(g => g.group)
          .filter(g => !excludedSet.has(g)),
      ]
    : Array.from(addedSet);
  const effectiveExcluded =
    granularity === 'subgroup'
      ? (() => {
          const s = new Set(excludedSet);
          for (const d of NON_TERRITORIAL_DIASPORA_SUBGROUPS) {
            if (!addedSet.has(d)) s.add(d);
          }
          return s;
        })()
      : excludedSet;
  const bundle = buildCustomPresetSources(
    presetId,
    granularity,
    {
      excludedGroups: effectiveExcluded,
      addedGroups: mergedAdded,
    },
    combinedAncient,
  );
  const grouped = new Map<string, G25Vector[]>();
  for (let i = 0; i < bundle.sources.length; i++) {
    const s = bundle.sources[i];
    const list = grouped.get(s.group);
    if (list) list.push(s.coords);
    else grouped.set(s.group, [s.coords]);
  }
  const out: SourceSample[] = [];
  for (const group of bundle.activeGroups) {
    const vecs = grouped.get(group);
    if (!vecs || vecs.length === 0) continue;
    out.push({
      id: `anc_centroid_${group}`,
      label: `${group}:Centroid`,
      group,
      coords: averageVectors(vecs),
    });
  }
  return out;
}

/**
 * Construct an exact normalized 25D synthetic G25 target vector from any user-defined
 * percentage combination of Copper/Bronze, Iron Age, Migration, Medieval, or Modern groups
 * (supporting both `parent` and `subgroup` granularity on all 5 epochs, including Modern).
 */
export function buildCompositeGroupVector(
  entries: readonly GroupMixEntry[],
  sourceEpoch: MapEpoch,
  granularity: GranularityMode = 'parent',
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
): CompositeVectorResult | null {
  const valid = entries.filter(e => Number.isFinite(e.weight) && e.weight > 0);
  if (valid.length === 0) return null;

  const vectorByGroup = new Map<string, G25Vector>();
  if (sourceEpoch === 'modern') {
    const parentGrouped = new Map<string, G25Vector[]>();
    const subgroupGrouped = new Map<string, G25Vector[]>();
    for (const m of modern) {
      const pList = parentGrouped.get(m.macroGroup);
      if (pList) pList.push(m.coords);
      else parentGrouped.set(m.macroGroup, [m.coords]);
      if (m.subgroup) {
        const sList = subgroupGrouped.get(m.subgroup);
        if (sList) sList.push(m.coords);
        else subgroupGrouped.set(m.subgroup, [m.coords]);
      }
      vectorByGroup.set(m.display, m.coords);
      vectorByGroup.set(m.id, m.coords);
    }
    const primary = granularity === 'subgroup' ? subgroupGrouped : parentGrouped;
    const secondary = granularity === 'subgroup' ? parentGrouped : subgroupGrouped;
    for (const [group, vecs] of secondary.entries()) {
      vectorByGroup.set(group, averageVectors(vecs));
    }
    for (const [group, vecs] of primary.entries()) {
      vectorByGroup.set(group, averageVectors(vecs));
    }
  } else {
    const epochCohorts = cohorts.filter(c => cohortMatchesEpoch(c, sourceEpoch));
    const epochGrouped = new Map<string, G25Vector[]>();
    for (const c of epochCohorts) {
      const g = granularity === 'parent' ? c.parentGroup : c.subgroup;
      const list = epochGrouped.get(g);
      if (list) list.push(c.coords);
      else epochGrouped.set(g, [c.coords]);
    }
    for (const [group, vecs] of epochGrouped.entries()) {
      vectorByGroup.set(group, averageVectors(vecs));
    }
    const allGrouped = new Map<string, G25Vector[]>();
    for (const c of cohorts) {
      const g = granularity === 'parent' ? c.parentGroup : c.subgroup;
      if (vectorByGroup.has(g)) continue;
      const list = allGrouped.get(g);
      if (list) list.push(c.coords);
      else allGrouped.set(g, [c.coords]);
    }
    for (const [group, vecs] of allGrouped.entries()) {
      vectorByGroup.set(group, averageVectors(vecs));
    }
  }

  const resolved: { readonly group: string; readonly weight: number; readonly coords: G25Vector }[] = [];
  let weightSum = 0;
  for (const e of valid) {
    const vec = vectorByGroup.get(e.group);
    if (!vec) continue;
    resolved.push({ group: e.group, weight: e.weight, coords: vec });
    weightSum += e.weight;
  }
  if (resolved.length === 0 || weightSum <= 0) return null;

  const coords = new Array<number>(G25_DIMENSIONS).fill(0);
  const normalizedWeights: GroupMixEntry[] = resolved.map(item => {
    const w = item.weight / weightSum;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      coords[k] += w * item.coords[k];
    }
    return { group: item.group, weight: w };
  });

  const label = normalizedWeights
    .map(item => `${Math.round(item.weight * 100)}% ${item.group}`)
    .join(' + ');

  return {
    coords: coords as unknown as G25Vector,
    normalizedWeights,
    label,
  };
}

const MAX_PIES_LRU = 24;
const PIES_LRU_CACHE = new Map<string, readonly MapAncestryPiePoint[]>();
const PIES_HASH_F64 = new Float64Array(1);
const PIES_HASH_U32 = new Uint32Array(PIES_HASH_F64.buffer);

/** Clear the bounded runtime LRU cache used by `computeMapAncestryPies`. */
export function clearMapPiesCache(): void {
  PIES_LRU_CACHE.clear();
  PIE_STR_HASH.clear();
}

interface MapPieHashItem {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly coords: G25Vector;
  readonly display?: string;
  readonly rawKey?: string;
  readonly country?: string;
  readonly parentGroup?: string;
  readonly subgroup?: string;
  readonly macroGroup?: string;
  readonly epoch?: string;
  readonly worldScope?: string;
  readonly models?: readonly string[];
  readonly isDemographicComposite?: boolean;
  readonly isConstituentStratum?: boolean;
  readonly isCosmopolitanMultiOrigin?: boolean;
  readonly alternativeEra?: string;
  readonly parentGroupShares?: Readonly<Record<string, number>>;
  readonly subgroupShares?: Readonly<Record<string, number>>;
  readonly constituents?: readonly { readonly sourceId: string; readonly weight: number }[];
}

const MAX_PIE_STR_HASH_ENTRIES = 32768;
const PIE_STR_HASH = new Map<string, readonly [number, number]>();

function getStringHashPair(s: string): readonly [number, number] {
  let pair = PIE_STR_HASH.get(s);
  if (pair !== undefined) return pair;
  const slen = s.length;
  let sh1 = (0x811c9dc5 ^ slen) | 0;
  let sh2 = (0x050c5d1f ^ slen) | 0;
  for (let j = 0; j < slen; j++) {
    const ch = s.charCodeAt(j);
    sh1 = Math.imul(sh1 ^ ch, 0x01000193);
    sh2 = Math.imul(sh2 ^ (ch + j + 1), 0x85ebca6b);
  }
  pair = [sh1, sh2] as const;
  if (PIE_STR_HASH.size >= MAX_PIE_STR_HASH_ENTRIES) {
    PIE_STR_HASH.clear();
  }
  PIE_STR_HASH.set(s, pair);
  return pair;
}

function getArrayCacheSignature(
  arr: readonly MapPieHashItem[] | undefined,
  epochA?: string,
  epochB?: string,
  presetId?: string,
): string {
  if (!arr || arr.length === 0) return '0';
  const len = arr.length;
  const filterByEpoch = epochA !== undefined || epochB !== undefined;
  let matched = 0;
  let h1 = (0x811c9dc5 ^ len) | 0;
  let h2 = (0x050c5d1f ^ Math.imul(len, 0x9e3779b1)) | 0;
  const f64 = PIES_HASH_F64;
  const u32 = PIES_HASH_U32;
  const strMap = PIE_STR_HASH;

  for (let i = 0; i < len; i++) {
    const item = arr[i];
    if (filterByEpoch) {
      const ep = item.epoch;
      if (
        ep !== undefined &&
        ep !== epochA &&
        ep !== epochB &&
        !(presetId !== undefined && item.models !== undefined && item.models.includes(presetId))
      ) {
        continue;
      }
    }
    matched++;

    let p = strMap.get(item.id) ?? getStringHashPair(item.id);
    h1 = Math.imul(h1 ^ 1 ^ p[0], 0x01000193);
    h2 = Math.imul(h2 ^ 31 ^ p[1], 0x85ebca6b);
    if (item.parentGroup !== undefined) {
      p = strMap.get(item.parentGroup) ?? getStringHashPair(item.parentGroup);
      h1 = Math.imul(h1 ^ 2 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 62 ^ p[1], 0x85ebca6b);
    }
    if (item.subgroup !== undefined) {
      p = strMap.get(item.subgroup) ?? getStringHashPair(item.subgroup);
      h1 = Math.imul(h1 ^ 3 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 93 ^ p[1], 0x85ebca6b);
    }
    if (item.macroGroup !== undefined) {
      p = strMap.get(item.macroGroup) ?? getStringHashPair(item.macroGroup);
      h1 = Math.imul(h1 ^ 4 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 124 ^ p[1], 0x85ebca6b);
    }
    if (item.epoch !== undefined) {
      p = strMap.get(item.epoch) ?? getStringHashPair(item.epoch);
      h1 = Math.imul(h1 ^ 5 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 155 ^ p[1], 0x85ebca6b);
    }
    if (item.worldScope !== undefined) {
      p = strMap.get(item.worldScope) ?? getStringHashPair(item.worldScope);
      h1 = Math.imul(h1 ^ 6 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 186 ^ p[1], 0x85ebca6b);
    }
    if (item.display !== undefined) {
      p = strMap.get(item.display) ?? getStringHashPair(item.display);
      h1 = Math.imul(h1 ^ 8 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 248 ^ p[1], 0x85ebca6b);
    }
    if (item.rawKey !== undefined) {
      p = strMap.get(item.rawKey) ?? getStringHashPair(item.rawKey);
      h1 = Math.imul(h1 ^ 9 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 279 ^ p[1], 0x85ebca6b);
    }
    if (item.country !== undefined) {
      p = strMap.get(item.country) ?? getStringHashPair(item.country);
      h1 = Math.imul(h1 ^ 10 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 310 ^ p[1], 0x85ebca6b);
    }
    if (item.alternativeEra !== undefined) {
      p = strMap.get(item.alternativeEra) ?? getStringHashPair(item.alternativeEra);
      h1 = Math.imul(h1 ^ 11 ^ p[0], 0x01000193);
      h2 = Math.imul(h2 ^ 341 ^ p[1], 0x85ebca6b);
    }
    const eraFlags =
      (item.isDemographicComposite ? 1 : 0) |
      (item.isConstituentStratum ? 2 : 0) |
      (item.isCosmopolitanMultiOrigin ? 4 : 0);
    h1 = Math.imul(h1 ^ (eraFlags + 0x55), 0x01000193);
    h2 = Math.imul(h2 ^ (eraFlags * 17 + 0x33), 0x85ebca6b);
    const parentShares = item.parentGroupShares;
    if (parentShares !== undefined) {
      const pk = Object.keys(parentShares).sort();
      h1 = Math.imul(h1 ^ (pk.length + 0x21), 0x01000193);
      h2 = Math.imul(h2 ^ (pk.length + 0x21), 0x85ebca6b);
      for (let pi = 0; pi < pk.length; pi++) {
        const k = pk[pi];
        p = strMap.get(k) ?? getStringHashPair(k);
        h1 = Math.imul(h1 ^ 13 ^ p[0], 0x01000193);
        h2 = Math.imul(h2 ^ 403 ^ p[1], 0x85ebca6b);
        f64[0] = parentShares[k] + 0;
        h1 = Math.imul(h1 ^ u32[0], 0x01000193);
        h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);
      }
    }
    const subShares = item.subgroupShares;
    if (subShares !== undefined) {
      const sk = Object.keys(subShares).sort();
      h1 = Math.imul(h1 ^ (sk.length + 0x43), 0x01000193);
      h2 = Math.imul(h2 ^ (sk.length + 0x43), 0x85ebca6b);
      for (let si = 0; si < sk.length; si++) {
        const k = sk[si];
        p = strMap.get(k) ?? getStringHashPair(k);
        h1 = Math.imul(h1 ^ 14 ^ p[0], 0x01000193);
        h2 = Math.imul(h2 ^ 434 ^ p[1], 0x85ebca6b);
        f64[0] = subShares[k] + 0;
        h1 = Math.imul(h1 ^ u32[0], 0x01000193);
        h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);
      }
    }
    const constituents = item.constituents;
    if (constituents !== undefined) {
      const cLen = constituents.length;
      h1 = Math.imul(h1 ^ cLen, 0x01000193);
      h2 = Math.imul(h2 ^ cLen, 0x85ebca6b);
      for (let ci = 0; ci < cLen; ci++) {
        const sid = constituents[ci].sourceId;
        p = strMap.get(sid) ?? getStringHashPair(sid);
        h1 = Math.imul(h1 ^ 12 ^ p[0], 0x01000193);
        h2 = Math.imul(h2 ^ 372 ^ p[1], 0x85ebca6b);
        f64[0] = constituents[ci].weight + 0;
        h1 = Math.imul(h1 ^ u32[0], 0x01000193);
        h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);
      }
    }
    const models = item.models;
    if (models !== undefined) {
      const mLen = models.length;
      h1 = Math.imul(h1 ^ mLen, 0x01000193);
      h2 = Math.imul(h2 ^ mLen, 0x85ebca6b);
      for (let m = 0; m < mLen; m++) {
        const mv = models[m];
        p = strMap.get(mv) ?? getStringHashPair(mv);
        h1 = Math.imul(h1 ^ 7 ^ p[0], 0x01000193);
        h2 = Math.imul(h2 ^ 217 ^ p[1], 0x85ebca6b);
      }
    } else {
      h1 = Math.imul(h1 ^ 0x1e, 0x01000193);
      h2 = Math.imul(h2 ^ 0x1e, 0x85ebca6b);
    }

    f64[0] = item.lat + 0;
    h1 = Math.imul(h1 ^ u32[0], 0x01000193);
    h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);

    f64[0] = item.lon + 0;
    h1 = Math.imul(h1 ^ u32[0], 0x01000193);
    h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);

    const c = item.coords;
    for (let d = 0; d < G25_DIMENSIONS; d++) {
      f64[0] = c[d] + 0;
      h1 = Math.imul(h1 ^ u32[0], 0x01000193);
      h2 = Math.imul(h2 ^ u32[1], 0x85ebca6b);
    }
  }
  return `${len}:${matched}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

function cloneMapAncestryPiePoints(
  pts: readonly MapAncestryPiePoint[],
): MapAncestryPiePoint[] {
  const out = new Array<MapAncestryPiePoint>(pts.length);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const srcSlices = p.slices;
    const slices = new Array<{ readonly key: string; readonly share: number }>(srcSlices.length);
    for (let j = 0; j < srcSlices.length; j++) {
      const s = srcSlices[j];
      slices[j] = { key: s.key, share: s.share };
    }
    const coords = p.coords.slice() as unknown as G25Vector;
    out[i] = p.yHaplogroups
      ? { ...p, coords, yHaplogroups: p.yHaplogroups.slice(), slices }
      : { ...p, coords, slices };
  }
  return out;
}

function canonicalStringListKey(
  items: ReadonlySet<string> | readonly string[] | undefined,
): string {
  if (!items) return '';
  const list = Array.isArray(items) ? items.slice() : Array.from(items);
  if (list.length === 0) return '';
  list.sort();
  return list.join('\u001f');
}

/**
 * Compute deterministic ancestry pie breakdowns for every visible geographic point in any
 * of the 5 map epochs (`modern`, `medieval`, `migration`, `iron_age`, `copper_bronze`),
 * decomposed against any chosen reference epoch (supporting parent/subgroup granularity on Modern too).
 * Uses precomputed-Gram exact deterministic simplex QP (`prepareCentroidSimplex` + `solveCentroidSimplex`)
 * with a bounded 24-entry LRU cache so 3,000+ shard points run in tens of milliseconds.
 */
export function computeMapAncestryPies(
  mapEpoch: MapEpoch,
  sourceBasis: MapEpoch = DEFAULT_SOURCE_BASIS,
  region: MapRegionId = 'europe',
  options: {
    readonly granularity?: GranularityMode;
    readonly presetId?: ModelPresetId;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly excludedGroups?: ReadonlySet<string> | readonly string[];
    readonly addedGroups?: readonly string[];
    readonly adcPenalty?: AdcPenalty;
    /** Enable conservative Known Group Pinning lower bounds (m12-6). Default: true. */
    readonly knownGroupPinning?: boolean;
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
  } = {},
  cohorts: readonly AncientCohort[] = ANCIENT_COHORTS,
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
): readonly MapAncestryPiePoint[] {
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const granularity = options.granularity ?? 'parent';
  const adcPenalty = options.adcPenalty ?? 0;
  const knownGroupPinning = options.knownGroupPinning ?? true;
  const resolvedScope = options.worldScope ?? inferRegionalScopeFromMapRegion(safeRegion);
  const includePeriphery = Boolean(options.includePeriphery);
  const resolvedPresetId =
    options.presetId ??
    (sourceBasis === 'modern' || resolvedScope === 'global'
      ? undefined
      : epochToPresetId(sourceBasis, resolvedScope ?? 'europe'));

  const canFilterAncientEpochs =
    !includePeriphery && (!options.addedGroups || options.addedGroups.length === 0);

  const lruKey = [
    mapEpoch,
    sourceBasis,
    safeRegion,
    granularity,
    resolvedPresetId ?? '',
    resolvedScope ?? '',
    includePeriphery ? '1' : '0',
    String(adcPenalty),
    knownGroupPinning ? 'pin1' : 'pin0',
    canonicalStringListKey(options.excludedGroups),
    canonicalStringListKey(options.addedGroups),
    canFilterAncientEpochs
      ? getArrayCacheSignature(cohorts, mapEpoch, sourceBasis, resolvedPresetId)
      : getArrayCacheSignature(cohorts),
    getArrayCacheSignature(modern),
    canFilterAncientEpochs
      ? getArrayCacheSignature(options.extraAncient, mapEpoch, sourceBasis, resolvedPresetId)
      : getArrayCacheSignature(options.extraAncient),
    getArrayCacheSignature(options.extraModern),
  ].join('|');

  const cached = PIES_LRU_CACHE.get(lruKey);
  if (cached) {
    PIES_LRU_CACHE.delete(lruKey);
    PIES_LRU_CACHE.set(lruKey, cached);
    return cloneMapAncestryPiePoints(cached);
  }

  const rawEffectiveModern =
    options.extraModern && options.extraModern.length > 0
      ? [...modern, ...options.extraModern]
      : modern;
  const effectiveModern =
    mapEpoch === 'modern' || sourceBasis === 'modern'
      ? filterIndigenousModernPopulations(rawEffectiveModern)
      : rawEffectiveModern;
  const effectiveCohorts =
    options.extraAncient && options.extraAncient.length > 0
      ? [...cohorts, ...options.extraAncient]
      : cohorts;

  const excludedSetForAdded = new Set<string>(
    options.excludedGroups ? Array.from(options.excludedGroups) : [],
  );
  let effectiveAddedGroups: readonly string[] | undefined = options.addedGroups;
  // collapses into Hellenic & Paleo-Balkan.
  if (safeRegion === 'europe' && sourceBasis === 'modern' && !includePeriphery) {
    const anatolianGroup = granularity === 'subgroup' ? 'Anatolian Turkish' : 'Anatolian & Turkic';
    if (!excludedSetForAdded.has(anatolianGroup)) {
      const baseAdded = options.addedGroups ? [...options.addedGroups] : [];
      if (!baseAdded.includes(anatolianGroup)) {
        baseAdded.push(anatolianGroup);
      }
      effectiveAddedGroups = baseAdded;
    }
  }
  // H5-A-05 & H5-A-07: Include Central Asian Turkic / Steppe bridge on MENA periphery modern maps
  // so Uzbekistan (inside MENA bounds) and Steppe-shifted cohorts never hijack Tibeto-Burman or Gangetic.
  if (
    (safeRegion === 'mena' || (safeRegion === 'mediterranean' && resolvedScope === 'mena')) &&
    includePeriphery &&
    sourceBasis === 'modern'
  ) {
    const steppeGroup = granularity === 'subgroup' ? 'Central Asian Turkic' : 'Steppe Mongolic & Turkic';
    if (!excludedSetForAdded.has(steppeGroup)) {
      const baseAdded = effectiveAddedGroups ? [...effectiveAddedGroups] : [];
      if (!baseAdded.includes(steppeGroup)) {
        baseAdded.push(steppeGroup);
      }
      effectiveAddedGroups = baseAdded;
    }
  }

  const centroids = buildGroupCentroids(
    sourceBasis,
    granularity,
    {
      presetId: resolvedPresetId,
      worldScope: resolvedScope,
      includePeriphery,
      excludedGroups: options.excludedGroups,
      addedGroups: effectiveAddedGroups,
    },
    effectiveCohorts,
    rawEffectiveModern,
  );
  if (centroids.length === 0) return [];

  const prepared = prepareCentroidSimplex(centroids);
  const centroidGroups = centroids.map(c => c.group);

  let preparedNorthOfPanama: PreparedCentroidSimplex | null | undefined;
  let northOfPanamaGroups: readonly string[] | undefined;
  const isSouthAmericanGroup = (g: string): boolean =>
    TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(g) || TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(g);
  const getNorthOfPanamaPanel = (): {
    readonly preparedPanel: PreparedCentroidSimplex;
    readonly panelGroups: readonly string[];
  } | null => {
    if (preparedNorthOfPanama === undefined) {
      const hasSaSource = centroids.some(c => isSouthAmericanGroup(c.group));
      if (!hasSaSource) {
        preparedNorthOfPanama = null;
      } else {
        const filtered = centroids.filter(c => !isSouthAmericanGroup(c.group));
        if (filtered.length > 0) {
          preparedNorthOfPanama = prepareCentroidSimplex(filtered);
          northOfPanamaGroups = filtered.map(c => c.group);
        } else {
          preparedNorthOfPanama = null;
        }
      }
    }
    if (!preparedNorthOfPanama || !northOfPanamaGroups) return null;
    return { preparedPanel: preparedNorthOfPanama, panelGroups: northOfPanamaGroups };
  };

  let modernById: Map<string, ModernPopulation> | null = null;
  const resolveCompositeConstituents = (
    m: ModernPopulation,
  ): readonly KnownPinConstituent[] | undefined => {
    const raw = (
      m as {
        readonly constituents?: readonly {
          readonly sourceId: string;
          readonly weight: number;
        }[];
      }
    ).constituents;
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    if (!modernById) {
      modernById = new Map<string, ModernPopulation>();
      for (let k = 0; k < MODERN_POPULATIONS.length; k++) {
        modernById.set(MODERN_POPULATIONS[k].id, MODERN_POPULATIONS[k]);
      }
      for (let k = 0; k < effectiveModern.length; k++) {
        modernById.set(effectiveModern[k].id, effectiveModern[k]);
      }
    }
    const outConst: KnownPinConstituent[] = [];
    for (let k = 0; k < raw.length; k++) {
      const item = raw[k];
      const ref = modernById.get(item.sourceId);
      outConst.push({
        sourceId: item.sourceId,
        weight: item.weight,
        macroGroup: ref?.macroGroup,
        subgroup: ref?.subgroup,
      });
    }
    return outConst;
  };

  const prunedPanelCache = new Map<
    string,
    { readonly preparedPanel: PreparedCentroidSimplex; readonly panelGroups: readonly string[] }
  >();

  const fastFit = (
    target: G25Vector,
    pinDescriptor?: {
      readonly id: string;
      readonly display: string;
      readonly country: string;
      readonly macroGroup?: string;
      readonly subgroup?: string;
      readonly parentGroup?: string;
      readonly isDemographicComposite?: boolean;
      readonly constituents?: readonly KnownPinConstituent[];
    },
    panelOverride?: {
      readonly preparedPanel: PreparedCentroidSimplex;
      readonly panelGroups: readonly string[];
    } | null,
    ptLat?: number,
    ptLon?: number,
  ): {
    readonly distance: number;
    readonly slices: readonly { readonly key: string; readonly share: number }[];
    readonly fullSlices: readonly { readonly key: string; readonly share: number }[];
    readonly appliedPins?: readonly KnownGroupPin[];
  } => {
    let activePrepared = panelOverride ? panelOverride.preparedPanel : prepared;
    let activeGroups = panelOverride ? panelOverride.panelGroups : centroidGroups;
    let panelTag = panelOverride ? 'o' : 'b';
    const getSubPanel = (keptIdx: number[]): { readonly preparedPanel: PreparedCentroidSimplex; readonly panelGroups: readonly string[] } => {
      const pKey = `${panelTag}:${keptIdx.join(',')}`;
      let cachedSub = prunedPanelCache.get(pKey);
      if (!cachedSub) {
        cachedSub = {
          preparedPanel: prepareCentroidSimplex(keptIdx.map(idx => activePrepared.sources[idx])),
          panelGroups: keptIdx.map(idx => activeGroups[idx]),
        };
        prunedPanelCache.set(pKey, cachedSub);
      }
      return cachedSub;
    };
    const dropAnatolia =
      knownGroupPinning &&
      safeRegion === 'europe' &&
      sourceBasis === 'modern' &&
      !includePeriphery &&
      ptLat !== undefined &&
      ptLon !== undefined &&
      ((ptLat > 41.6 && ptLon > 40.5) || (ptLat > 42.5 && ptLon > 33.5));
    if (dropAnatolia && activePrepared.k > 4) {
      const kept: number[] = [];
      for (let i = 0; i < activePrepared.k; i++) {
        const g = activeGroups[i];
        if (g !== 'Anatolian Turkish' && g !== 'Anatolian & Turkic') kept.push(i);
      }
      if (kept.length < activePrepared.k && kept.length >= 4) {
        const sub = getSubPanel(kept);
        activePrepared = sub.preparedPanel;
        activeGroups = sub.panelGroups;
        panelTag = `${panelTag}A`;
      }
    }
    if (knownGroupPinning && pinDescriptor && activePrepared.k > 4) {
      const barred = getExcludedSourceGroups({ ...pinDescriptor, targetEpoch: mapEpoch }, sourceBasis, granularity);
      const kept = barred.length > 0 ? [...activeGroups.keys()].filter(i => !barred.includes(activeGroups[i])) : [];
      if (kept.length >= 4 && kept.length < activePrepared.k) {
        const sub = getSubPanel(kept);
        activePrepared = sub.preparedPanel;
        activeGroups = sub.panelGroups;
        panelTag = `${panelTag}G`;
      }
    }
    let lowerBounds: Readonly<Record<string, number>> | undefined;
    let appliedPins: readonly KnownGroupPin[] = [];
    if (knownGroupPinning && pinDescriptor) {
      const resolvedPins = resolveKnownGroupPins(
        { ...pinDescriptor, targetEpoch: mapEpoch },
        sourceBasis,
        granularity,
        activeGroups,
      );
      if (resolvedPins.appliedPins.length > 0) {
        lowerBounds = resolvedPins.lowerBounds;
        appliedPins = resolvedPins.appliedPins;
      }
    }
    let solved = solveCentroidSimplex(activePrepared, target, adcPenalty, lowerBounds);
    // H5-A-03 & H5-A-06: True two-sided opposing-vector pincer guard with relative regret cap,
    // admixed/diaspora abstention, stricter unpinned thresholds, and far-corner spike rejection.
    const hasPins = knownGroupPinning && appliedPins.length > 0;
    if (
      (hasPins || adcPenalty >= 0.25) &&
      activePrepared.k > 4 &&
      !isAdmixedOrDiasporaPincerTarget(
        `${pinDescriptor?.id ?? ''} ${pinDescriptor?.display ?? ''}`,
        pinDescriptor?.subgroup,
        pinDescriptor?.isDemographicComposite,
      )
    ) {
      const strictUnpinned = !hasPins;
      const cand = detectTwoSidedPincerPrune(
        activePrepared.coordsFlat,
        activePrepared.normSq,
        activeGroups,
        solved.weights,
        target,
        lowerBounds,
        strictUnpinned,
      );
      if (cand) {
        let accepted = false;
        if (cand.keptIdx.length >= 4 && cand.keptIdx.length < activePrepared.k) {
          const prunedSol = solveCentroidSimplex(activePrepared, target, adcPenalty, lowerBounds, cand.excludedMask);
          if (
            acceptPrunedPincerSolution(
              cand,
              activeGroups,
              solved.weights,
              solved.distance,
              prunedSol.weights,
              prunedSol.distance,
              lowerBounds,
              strictUnpinned,
              true,
            )
          ) {
            solved = prunedSol;
            accepted = true;
          }
        }
        if (
          !accepted &&
          cand.activeKeptIdx.length > cand.keptIdx.length &&
          cand.activeKeptIdx.length >= 4 &&
          cand.activeKeptIdx.length < activePrepared.k
        ) {
          const activeSol = solveCentroidSimplex(activePrepared, target, adcPenalty, lowerBounds, cand.activeExcludedMask);
          if (
            acceptPrunedPincerSolution(
              { ...cand, excludedMask: cand.activeExcludedMask, keptIdx: cand.activeKeptIdx },
              activeGroups,
              solved.weights,
              solved.distance,
              activeSol.weights,
              activeSol.distance,
              lowerBounds,
              strictUnpinned,
              true,
            )
          ) {
            solved = activeSol;
            accepted = true;
          }
        }
        if (!accepted && activePrepared.k - cand.activeKeptIdx.length > 1) {
          const flagged: number[] = [];
          for (let j = 0; j < activePrepared.k; j++) {
            if (cand.activeExcludedMask[j]) flagged.push(j);
          }
          flagged.sort((a, b) => solved.weights[b] * cand.dists[b] - solved.weights[a] * cand.dists[a]);
          for (let f = 0; f < flagged.length; f++) {
            const singleMask = new Uint8Array(activePrepared.k);
            singleMask[flagged[f]] = 1;
            const singleKept: number[] = [];
            for (let i = 0; i < activePrepared.k; i++) {
              if (i !== flagged[f]) singleKept.push(i);
            }
            const singleSol = solveCentroidSimplex(activePrepared, target, adcPenalty, lowerBounds, singleMask);
            if (
              acceptPrunedPincerSolution(
                { ...cand, excludedMask: singleMask, keptIdx: singleKept },
                activeGroups,
                solved.weights,
                solved.distance,
                singleSol.weights,
                singleSol.distance,
                lowerBounds,
                strictUnpinned,
                true,
              )
            ) {
              solved = singleSol;
              break;
            }
          }
        }
      }
    }
    const weights = solved.weights;
    const slices: { key: string; share: number }[] = [];
    const fullSlices: { key: string; share: number }[] = [];
    for (let i = 0; i < weights.length; i++) {
      const share = weights[i];
      if (share > 1e-6) {
        fullSlices.push({ key: activeGroups[i], share });
        if (share >= 0.005) {
          slices.push({ key: activeGroups[i], share });
        }
      }
    }
    slices.sort((a, b) => b.share - a.share || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return {
      distance: solved.distance,
      slices,
      fullSlices,
      ...(appliedPins.length > 0 ? { appliedPins } : {}),
    };
  };

  const seaMinLatPad = safeRegion === 'southeast_asia' ? 16 : 0;
  const inBounds = (lon: number, lat: number): boolean =>
    safeRegion === 'world' ||
    (lon >= bounds.minLon &&
      lon <= bounds.maxLon &&
      lat >= bounds.minLat - seaMinLatPad &&
      lat <= bounds.maxLat);

  const out: MapAncestryPiePoint[] = [];
  const restrictSouthAmericaNorthOfPanama =
    knownGroupPinning && (sourceBasis !== 'modern' || mapEpoch !== 'modern');
  if (mapEpoch === 'modern') {
    const ensureModernLookup = (): Map<string, ModernPopulation> => {
      if (!modernById) {
        modernById = new Map<string, ModernPopulation>();
        for (let k = 0; k < MODERN_POPULATIONS.length; k++) {
          modernById.set(MODERN_POPULATIONS[k].id, MODERN_POPULATIONS[k]);
        }
        for (let k = 0; k < effectiveModern.length; k++) {
          modernById.set(effectiveModern[k].id, effectiveModern[k]);
        }
      }
      return modernById;
    };

    const constituentFitCache = new Map<
      string,
      { readonly distance: number; readonly slices: readonly { readonly key: string; readonly share: number }[] }
    >();

    for (let i = 0; i < effectiveModern.length; i++) {
      const m = effectiveModern[i];
      if (!inBounds(m.lon, m.lat)) continue;

      if (isAlternativeModernComposite(m) && Array.isArray(m.constituents) && m.constituents.length > 0) {
        const lookup = ensureModernLookup();
        if (sourceBasis === 'modern') {
          const aggregated = aggregateCompositeGroupShares(m, granularity, excludedSetForAdded, lookup);
          const slices = aggregated.filter(s => s.share >= 0.005);
          const topShare = slices.length > 0 ? slices[0].share : 0;
          const isMultiOrigin = Boolean(m.isCosmopolitanMultiOrigin || topShare < 0.5);
          const groupLabel =
            topShare < 0.5 && slices.length >= 2
              ? `${slices[0].key} / ${slices[1].key} (Multi-Origin)`
              : (slices[0]?.key ?? (granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup));
          out.push({
            id: m.id,
            display: m.display,
            country: m.country,
            lat: m.lat,
            lon: m.lon,
            rawKey: m.rawKey,
            coords: m.coords,
            n: m.n,
            groupLabel,
            distance: 0,
            slices,
            isMultiOrigin,
            pluralityShare: Math.round(topShare * 10_000) / 10_000,
          });
          continue;
        }

        const totalShares = new Map<string, number>();
        let weightedDist = 0;
        let coveredWeight = 0;
        const northOfPanamaTarget = restrictSouthAmericaNorthOfPanama && isTransIsthmusNorthOfPanama(m.lon, m.lat);

        for (let ci = 0; ci < m.constituents.length; ci++) {
          const item = m.constituents[ci];
          if (!Number.isFinite(item.weight) || item.weight <= 0) continue;
          const ref = lookup.get(item.sourceId);
          if (!ref) continue;
          const refIsSa =
            TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(ref.macroGroup) ||
            (ref.subgroup !== undefined && TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(ref.subgroup));
          const inActiveScope =
            !resolvedScope ||
            resolvedScope === 'global' ||
            filterModernByScope([ref], resolvedScope, includePeriphery).length > 0 ||
            (safeRegion === 'europe' && ref.macroGroup === 'Anatolian & Turkic');

          const useNopPanel = northOfPanamaTarget && !refIsSa;
          const cKey = `${ref.id}|${useNopPanel ? 'nop' : 'std'}|${inActiveScope ? 'pin' : 'nopin'}`;
          let cachedFit = constituentFitCache.get(cKey);
          if (!cachedFit) {
            const refFit = fastFit(
              ref.coords,
              inActiveScope
                ? {
                    id: ref.id,
                    display: ref.display,
                    country: ref.country,
                    macroGroup: ref.macroGroup,
                    subgroup: ref.subgroup,
                    isDemographicComposite: false,
                  }
                : undefined,
              useNopPanel ? getNorthOfPanamaPanel() : null,
            );
            cachedFit = { distance: refFit.distance, slices: refFit.fullSlices };
            constituentFitCache.set(cKey, cachedFit);
          }
          coveredWeight += item.weight;
          weightedDist += item.weight * cachedFit.distance;
          for (let si = 0; si < cachedFit.slices.length; si++) {
            const sl = cachedFit.slices[si];
            totalShares.set(sl.key, (totalShares.get(sl.key) ?? 0) + item.weight * sl.share);
          }
        }

        if (coveredWeight > 0) {
          const invCov = 1 / coveredWeight;
          const rawSlices: { key: string; share: number }[] = [];
          let keptSum = 0;
          for (const [key, val] of totalShares.entries()) {
            const share = val * invCov;
            if (share >= 0.005) {
              rawSlices.push({ key, share });
              keptSum += share;
            }
          }
          const slices: { key: string; share: number }[] =
            keptSum > 0
              ? rawSlices.map(s => ({ key: s.key, share: s.share / keptSum }))
              : rawSlices;
          slices.sort((a, b) => b.share - a.share || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
          const topShare = slices.length > 0 ? slices[0].share : 0;
          const isMultiOrigin = Boolean(m.isCosmopolitanMultiOrigin || topShare < 0.5);
          out.push({
            id: m.id,
            display: m.display,
            country: m.country,
            lat: m.lat,
            lon: m.lon,
            rawKey: m.rawKey,
            coords: m.coords,
            n: m.n,
            groupLabel: granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup,
            distance: weightedDist * invCov,
            slices,
            isMultiOrigin,
            pluralityShare: Math.round(topShare * 10_000) / 10_000,
          });
          continue;
        }
      }

      const isComposite = Boolean(
        (m as { readonly isDemographicComposite?: boolean }).isDemographicComposite,
      );
      const constituents = isComposite ? resolveCompositeConstituents(m) : undefined;
      const hasSaConstituent = Boolean(
        constituents?.some(
          c =>
            Number.isFinite(c.weight) &&
            c.weight > 0 &&
            ((c.macroGroup && TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(c.macroGroup)) ||
              (c.subgroup && TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(c.subgroup))),
        ),
      );
      const panelOverride =
        restrictSouthAmericaNorthOfPanama &&
        isTransIsthmusNorthOfPanama(m.lon, m.lat) &&
        !hasSaConstituent &&
        !TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(m.macroGroup) &&
        (!m.subgroup || !TRANS_ISTHMUS_SOUTH_AMERICAN_MODERN_GROUPS.has(m.subgroup))
          ? getNorthOfPanamaPanel()
          : null;
      const res = fastFit(
        m.coords,
        {
          id: m.id,
          display: m.display,
          country: m.country,
          macroGroup: m.macroGroup,
          subgroup: m.subgroup,
          isDemographicComposite: isComposite,
          constituents,
        },
        panelOverride,
        m.lat,
        m.lon,
      );
      out.push({
        id: m.id,
        display: m.display,
        country: m.country,
        lat: m.lat,
        lon: m.lon,
        rawKey: m.rawKey,
        coords: m.coords,
        n: m.n,
        groupLabel: granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup,
        distance: res.distance,
        slices: res.slices,
      });
    }
  } else {
    for (let i = 0; i < effectiveCohorts.length; i++) {
      const c = effectiveCohorts[i];
      if (!cohortMatchesEpoch(c, mapEpoch)) continue;
      if (!inBounds(c.lon, c.lat)) continue;
      const panelOverride =
        restrictSouthAmericaNorthOfPanama &&
        isTransIsthmusNorthOfPanama(c.lon, c.lat) &&
        !TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(c.parentGroup) &&
        !TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(c.subgroup)
          ? getNorthOfPanamaPanel()
          : null;
      const res = fastFit(
        c.coords,
        {
          id: c.id,
          display: c.display,
          country: c.region,
          parentGroup: c.parentGroup,
          subgroup: c.subgroup,
        },
        panelOverride,
        c.lat,
        c.lon,
      );
      out.push({
        id: c.id,
        display: c.display,
        country: c.region,
        lat: c.lat,
        lon: c.lon,
        rawKey: c.rawKey,
        coords: c.coords,
        n: c.n,
        groupLabel: granularity === 'parent' ? c.parentGroup : c.subgroup,
        dateRange: c.dateRange,
        citationId: c.citationId,
        yHaplogroups: c.yHaplogroups,
        distance: res.distance,
        slices: res.slices,
      });
    }
  }

  if (PIES_LRU_CACHE.size >= MAX_PIES_LRU) {
    const oldest = PIES_LRU_CACHE.keys().next().value;
    if (oldest !== undefined) PIES_LRU_CACHE.delete(oldest);
  }
  const stored = cloneMapAncestryPiePoints(out);
  PIES_LRU_CACHE.set(lruKey, stored);
  return cloneMapAncestryPiePoints(stored);
}

/** Serialize preset sources into editable comma-separated G25 coordinate CSV text. */
export function serializeSourcesToText(sources: readonly SourceSample[]): string {
  return sources.map(s => formatG25Line(s.label, s.coords, 6)).join('\n');
}

/** Build the unified Modern + Ancient reference list for closest-population distance ranking. */
export function buildDefaultReferenceList(
  modern: readonly ModernPopulation[] = MODERN_POPULATIONS,
  ancient: readonly AncientCohort[] = ANCIENT_COHORTS,
  options: {
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
  } = {},
): readonly ReferenceEntry[] {
  const effectiveModern =
    options.extraModern && options.extraModern.length > 0
      ? [...modern, ...options.extraModern]
      : modern;
  const effectiveAncient =
    options.extraAncient && options.extraAncient.length > 0
      ? [...ancient, ...options.extraAncient]
      : ancient;
  const out: ReferenceEntry[] = [];
  for (const m of effectiveModern) {
    out.push({
      id: m.id,
      rawKey: m.rawKey,
      display: m.display,
      country: m.country,
      period: 'Modern',
      dateRange: 'Present',
      kind: 'modern',
      groupLabel: m.macroGroup,
      citationId: m.citationId,
      n: m.n,
      coords: m.coords,
    });
  }
  for (const a of effectiveAncient) {
    out.push({
      id: a.id,
      rawKey: a.rawKey,
      display: `${a.display} (n=${a.n})`,
      country: a.region,
      period: a.period,
      dateRange: a.dateRange,
      kind: 'ancient',
      groupLabel: a.subgroup,
      citationId: a.citationId,
      yHaplogroups: a.yHaplogroups,
      n: a.n,
      coords: a.coords,
    });
  }
  return out;
}

/** Rank reference populations by Euclidean distance to target, with optional period & text filter. */
export function computeClosestPopulations(
  target: G25Vector,
  references: readonly ReferenceEntry[],
  options: { readonly period?: 'all' | 'modern' | 'ancient'; readonly query?: string; readonly limit?: number } = {},
): readonly DistanceMatch[] {
  const period = options.period ?? 'all';
  const query = options.query ? foldSearchText(options.query.trim()) : '';

  const ranked: DistanceMatch[] = [];
  for (let i = 0; i < references.length; i++) {
    const entry = references[i];
    if (period !== 'all' && entry.kind !== period) continue;
    if (query) {
      const hay = foldSearchText(
        `${entry.display} ${entry.country} ${entry.groupLabel} ${entry.period} ${(entry.yHaplogroups ?? []).join(' ')}`,
      );
      if (!hay.includes(query)) continue;
    }
    ranked.push({ entry, distance: euclideanDistance(target, entry.coords) });
  }

  ranked.sort((a, b) => a.distance - b.distance);
  return options.limit ? ranked.slice(0, options.limit) : ranked;
}

/** Format a clean plain-text admixture + closest-populations report for clipboard export. */
export function formatTextReport(
  fit: AdmixtureFitResult,
  presetName: string,
  granularity: GranularityMode,
  closestModern: readonly DistanceMatch[],
  closestAncient: readonly DistanceMatch[],
  ghost?: GhostOutcome | null,
): string {
  const lines: string[] = [];
  const activeFit = ghost && ghost.ok ? ghost.ghostFit : fit;
  lines.push(`Target: ${activeFit.targetLabel}`);
  lines.push(`Model: ${presetName} (${granularity === 'parent' ? 'Parent Groups' : 'Subgroups'}${activeFit.adcPenalty > 0 ? `, ADC ${activeFit.adcPenalty}x` : ''})`);
  lines.push(`Distance: ${(activeFit.distance * 100).toFixed(4)}% / ${activeFit.distance.toFixed(6)}`);
  lines.push('');

  const sortedShares = [...activeFit.shares]
    .filter(s => s.share >= 0.0005)
    .sort((a, b) => b.share - a.share);
  for (const s of sortedShares) {
    lines.push(`${(s.share * 100).toFixed(1)}%  ${s.group}`);
  }

  if (ghost && ghost.ok) {
    lines.push('');
    lines.push(`Subtracted Component: ${ghost.subtractedGroup} (${(ghost.subtractedShare * 100).toFixed(1)}%)`);
    lines.push(formatG25Line(ghost.ghostLabel, ghost.ghostCoords, 6));
  }

  if (closestModern.length > 0) {
    lines.push('');
    lines.push('Closest modern populations:');
    for (const m of closestModern.slice(0, 15)) {
      lines.push(`${m.distance.toFixed(6)}  ${m.entry.display} (${m.entry.country})`);
    }
  }

  if (closestAncient.length > 0) {
    lines.push('');
    lines.push('Closest ancient cohorts:');
    for (const a of closestAncient.slice(0, 15)) {
      lines.push(`${a.distance.toFixed(6)}  ${a.entry.display}`);
    }
  }

  lines.push('');
  lines.push('Generated client-side via immesoete.cam/genetics/');
  return lines.join('\n');
}
