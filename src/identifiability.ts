import {
  G25_DIMENSIONS,
  type AdcPenalty,
  type AncientCohort,
  type G25Vector,
  type SourceSample,
} from './types.js';
import { G25_ENGINE_MANIFEST } from './manifest.js';
import { averageVectors } from './parser.js';
import {
  euclideanDistance,
  fitAdmixture,
  prepareCentroidSimplex,
  solveCentroidSimplex,
  type AdmixtureFitResultWithSpread,
} from './solver.js';

/** Cosine similarity cutoff above which two 25D source centroids are flagged as collinear. */
export const COLLINEAR_COSINE_THRESHOLD = 0.96 as const;

/** Euclidean 25D distance cutoff below which two source centroids are flagged as collinear. */
export const COLLINEAR_DISTANCE_THRESHOLD = 0.025 as const;

/** Five canonical ADC distance-penalty levels evaluated in the sensitivity sparkline. */
export const ADC_SENSITIVITY_LEVELS: readonly AdcPenalty[] = [0, 0.25, 0.5, 1, 2];

/** Default published West/Global Eurasian right-outgroup set for ADMIXTOOLS 2 qpAdm templates. */
export const DEFAULT_QPADM_RIGHT_OUTGROUPS: readonly string[] = [
  'Mbuti.DG',
  'Han.DG',
  'Papuan.DG',
  'Karitiana.DG',
  'Ust_Ishim_HG.DG',
  'Kostenki14.SG',
  'MA1.SG',
  'Italy_North_Villabruna_HG',
  'Georgia_Kotias.SG',
  'Turkey_N',
  'Iran_GanjDareh_N',
  'Israel_Natufian',
];

const MAX_GRAM_GROUPS = 128;
const CONVEX_HULL_EPS = 1e-3;

export type IdentifiabilityRiskTier = 'low' | 'moderate' | 'high';

export interface SourceCentroid {
  readonly id?: string;
  readonly label?: string;
  readonly group: string;
  readonly coords: G25Vector;
}

export interface CollinearSourcePair {
  readonly groupA: string;
  readonly groupB: string;
  readonly cosineSimilarity: number;
  readonly euclideanDistance: number;
  readonly trigger: 'cosine' | 'distance' | 'both';
}

export interface AdcSensitivityPoint {
  readonly adcPenalty: AdcPenalty;
  readonly distance: number;
  readonly topGroup: string;
  readonly topGroupShare: number;
  readonly activeGroupCount: number;
  readonly maxShareShiftFromBase: number;
  readonly shares: readonly { readonly group: string; readonly share: number }[];
}

export interface MissingGhostCandidate {
  readonly id: string;
  readonly display: string;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly region: string;
  readonly dateRange: string;
  readonly optimalAlpha: number;
  readonly frankWolfeGradient: number;
  readonly projectedDistance: number;
  readonly deltaDist: number;
  readonly relativeReductionPct: number;
}

export interface SourceIdentifiabilityOptions {
  readonly adcPenalty?: AdcPenalty;
  readonly candidatePool?: readonly AncientCohort[];
  readonly maxGhostSuggestions?: number;
  readonly targetLabel?: string;
  /** Optional already-computed base fit at `adcPenalty` to skip a redundant 16-run simplex solve. */
  readonly precomputedBaseFit?: AdmixtureFitResultWithSpread;
}

export interface SourceIdentifiabilityResult {
  readonly conditionNumber: number;
  readonly eigenvalues: readonly number[];
  readonly effectiveRank: number;
  readonly sourceCount: number;
  readonly riskTier: IdentifiabilityRiskTier;
  readonly collinearPairs: readonly CollinearSourcePair[];
  readonly adcSparkline: readonly AdcSensitivityPoint[];
  readonly topGroupStable: boolean;
  readonly maxShareShiftAcrossAdc: number;
  readonly baseFit: AdmixtureFitResultWithSpread;
  readonly residualDistance: number;
  readonly convexHullContained: boolean;
  readonly missingGhostCandidates: readonly MissingGhostCandidate[];
  readonly diagnosticNote: string;
}

function dot25(a: readonly number[], b: readonly number[]): number {
  let acc = 0;
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    acc += a[k] * b[k];
  }
  return acc;
}

/**
 * Pure-TypeScript cyclic Jacobi symmetric eigendecomposition returning eigenvalues
 * sorted in descending order. Exact to < 1e-12 for symmetric PSD Gram matrices.
 */
function symmetricEigenvaluesDesc(matrix: Float64Array, dim: number): number[] {
  if (dim <= 0) return [];
  if (dim === 1) return [Math.max(0, matrix[0])];

  const a = new Float64Array(matrix);
  let maxDiag = 0;
  for (let i = 0; i < dim; i++) {
    const da = Math.abs(a[i * dim + i]);
    if (da > maxDiag) maxDiag = da;
  }
  if (maxDiag === 0) {
    return new Array<number>(dim).fill(0);
  }
  const scale = maxDiag >= 1e-300 && (maxDiag < 1e-10 || maxDiag > 1e100) ? 1 / maxDiag : 1;
  if (scale !== 1) {
    for (let i = 0; i < a.length; i++) a[i] *= scale;
  }
  const scaledMaxDiag = maxDiag * scale;
  const rotEps = Math.max(1e-300, scaledMaxDiag * 1e-14);
  const stopEps = Math.max(1e-300, scaledMaxDiag * 1e-13);
  const maxSweeps = Math.min(100, Math.max(40, dim * 4));

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < dim - 1; p++) {
      const pOff = p * dim;
      for (let q = p + 1; q < dim; q++) {
        const apq = a[pOff + q];
        const absApq = Math.abs(apq);
        if (absApq > maxOff) maxOff = absApq;
        if (absApq < rotEps) continue;

        const app = a[pOff + p];
        const aqq = a[q * dim + q];
        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        a[pOff + p] = app - t * apq;
        a[q * dim + q] = aqq + t * apq;
        a[pOff + q] = 0;
        a[q * dim + p] = 0;

        for (let r = 0; r < dim; r++) {
          if (r === p || r === q) continue;
          const rOff = r * dim;
          const arp = a[rOff + p];
          const arq = a[rOff + q];
          const nrp = c * arp - s * arq;
          const nrq = s * arp + c * arq;
          a[rOff + p] = nrp;
          a[pOff + r] = nrp;
          a[rOff + q] = nrq;
          a[q * dim + r] = nrq;
        }
      }
    }
    if (maxOff < stopEps) break;
  }

  const invScale = 1 / scale;
  const vals = new Array<number>(dim);
  for (let i = 0; i < dim; i++) {
    const raw = a[i * dim + i] * invScale;
    vals[i] = raw > 0 ? raw : 0;
  }
  vals.sort((x, y) => y - x);
  return vals;
}

/**
 * Exact Frank-Wolfe convex-hull polytope descent explorer.
 * Tests whether any candidate x_k in candidatePool satisfies dot(r, x_k - y_hat) > 0,
 * computes exact optimal step alpha* = clamp(dot(r, d_k) / ||d_k||^2, 0, 1), and
 * computes exact projected residual drop deltaDist = ||r|| - ||y - ((1 - alpha*)y_hat + alpha*x_k)||.
 */
export function findMissingGhostCandidates(
  targetCoords: G25Vector,
  fittedCoords: G25Vector,
  candidatePool: readonly AncientCohort[],
  options: {
    readonly maxSuggestions?: number;
    readonly excludeIds?: ReadonlySet<string>;
    readonly minDeltaDist?: number;
  } = {},
): readonly MissingGhostCandidate[] {
  const maxSuggestions = Math.max(0, Math.min(50, Math.floor(options.maxSuggestions ?? 5)));
  if (maxSuggestions === 0 || candidatePool.length === 0) return [];

  const minDelta = options.minDeltaDist ?? 1e-6;
  const excludeIds = options.excludeIds;

  const r0 = targetCoords[0] - fittedCoords[0];
  const r1 = targetCoords[1] - fittedCoords[1];
  const r2 = targetCoords[2] - fittedCoords[2];
  const r3 = targetCoords[3] - fittedCoords[3];
  const r4 = targetCoords[4] - fittedCoords[4];
  const r5 = targetCoords[5] - fittedCoords[5];
  const r6 = targetCoords[6] - fittedCoords[6];
  const r7 = targetCoords[7] - fittedCoords[7];
  const r8 = targetCoords[8] - fittedCoords[8];
  const r9 = targetCoords[9] - fittedCoords[9];
  const r10 = targetCoords[10] - fittedCoords[10];
  const r11 = targetCoords[11] - fittedCoords[11];
  const r12 = targetCoords[12] - fittedCoords[12];
  const r13 = targetCoords[13] - fittedCoords[13];
  const r14 = targetCoords[14] - fittedCoords[14];
  const r15 = targetCoords[15] - fittedCoords[15];
  const r16 = targetCoords[16] - fittedCoords[16];
  const r17 = targetCoords[17] - fittedCoords[17];
  const r18 = targetCoords[18] - fittedCoords[18];
  const r19 = targetCoords[19] - fittedCoords[19];
  const r20 = targetCoords[20] - fittedCoords[20];
  const r21 = targetCoords[21] - fittedCoords[21];
  const r22 = targetCoords[22] - fittedCoords[22];
  const r23 = targetCoords[23] - fittedCoords[23];
  const r24 = targetCoords[24] - fittedCoords[24];

  const rNormSq =
    r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3 + r4 * r4 +
    r5 * r5 + r6 * r6 + r7 * r7 + r8 * r8 + r9 * r9 +
    r10 * r10 + r11 * r11 + r12 * r12 + r13 * r13 + r14 * r14 +
    r15 * r15 + r16 * r16 + r17 * r17 + r18 * r18 + r19 * r19 +
    r20 * r20 + r21 * r21 + r22 * r22 + r23 * r23 + r24 * r24;

  const rNorm = Math.sqrt(rNormSq);
  if (rNorm <= 1e-12) return [];

  const y0 = fittedCoords[0]; const y1 = fittedCoords[1]; const y2 = fittedCoords[2];
  const y3 = fittedCoords[3]; const y4 = fittedCoords[4]; const y5 = fittedCoords[5];
  const y6 = fittedCoords[6]; const y7 = fittedCoords[7]; const y8 = fittedCoords[8];
  const y9 = fittedCoords[9]; const y10 = fittedCoords[10]; const y11 = fittedCoords[11];
  const y12 = fittedCoords[12]; const y13 = fittedCoords[13]; const y14 = fittedCoords[14];
  const y15 = fittedCoords[15]; const y16 = fittedCoords[16]; const y17 = fittedCoords[17];
  const y18 = fittedCoords[18]; const y19 = fittedCoords[19]; const y20 = fittedCoords[20];
  const y21 = fittedCoords[21]; const y22 = fittedCoords[22]; const y23 = fittedCoords[23];
  const y24 = fittedCoords[24];

  // Track exact squared-residual improvement to skip Math.sqrt and allocation for non-top-k candidates.
  const minImproveFloor = rNorm > minDelta ? rNormSq - (rNorm - minDelta) * (rNorm - minDelta) : rNormSq;
  const top: { readonly improveSq: number; readonly entry: MissingGhostCandidate }[] = [];
  let minTopImproveSq = minImproveFloor;

  for (let i = 0; i < candidatePool.length; i++) {
    const cand = candidatePool[i];
    if (excludeIds && excludeIds.has(cand.id)) continue;

    const xk = cand.coords;
    const d0 = xk[0] - y0; const d1 = xk[1] - y1; const d2 = xk[2] - y2;
    const d3 = xk[3] - y3; const d4 = xk[4] - y4; const d5 = xk[5] - y5;
    const d6 = xk[6] - y6; const d7 = xk[7] - y7; const d8 = xk[8] - y8;
    const d9 = xk[9] - y9; const d10 = xk[10] - y10; const d11 = xk[11] - y11;
    const d12 = xk[12] - y12; const d13 = xk[13] - y13; const d14 = xk[14] - y14;
    const d15 = xk[15] - y15; const d16 = xk[16] - y16; const d17 = xk[17] - y17;
    const d18 = xk[18] - y18; const d19 = xk[19] - y19; const d20 = xk[20] - y20;
    const d21 = xk[21] - y21; const d22 = xk[22] - y22; const d23 = xk[23] - y23;
    const d24 = xk[24] - y24;

    const dotRD =
      r0 * d0 + r1 * d1 + r2 * d2 + r3 * d3 + r4 * d4 +
      r5 * d5 + r6 * d6 + r7 * d7 + r8 * d8 + r9 * d9 +
      r10 * d10 + r11 * d11 + r12 * d12 + r13 * d13 + r14 * d14 +
      r15 * d15 + r16 * d16 + r17 * d17 + r18 * d18 + r19 * d19 +
      r20 * d20 + r21 * d21 + r22 * d22 + r23 * d23 + r24 * d24;

    if (dotRD <= 0) continue;

    const dNormSq =
      d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3 + d4 * d4 +
      d5 * d5 + d6 * d6 + d7 * d7 + d8 * d8 + d9 * d9 +
      d10 * d10 + d11 * d11 + d12 * d12 + d13 * d13 + d14 * d14 +
      d15 * d15 + d16 * d16 + d17 * d17 + d18 * d18 + d19 * d19 +
      d20 * d20 + d21 * d21 + d22 * d22 + d23 * d23 + d24 * d24;

    if (dNormSq <= 1e-18) continue;

    const alpha = dotRD >= dNormSq ? 1 : dotRD / dNormSq;
    const improveSq = dotRD >= dNormSq ? 2 * dotRD - dNormSq : (dotRD * dotRD) / dNormSq;
    if (improveSq <= minTopImproveSq) continue;

    const newDistSq = Math.max(0, rNormSq - improveSq);
    const projectedDistance = Math.sqrt(newDistSq);
    const deltaDist = rNorm - projectedDistance;
    if (deltaDist <= minDelta) continue;

    const entry: MissingGhostCandidate = {
      id: cand.id,
      display: cand.display,
      parentGroup: cand.parentGroup,
      subgroup: cand.subgroup,
      region: cand.region,
      dateRange: cand.dateRange,
      optimalAlpha: alpha,
      frankWolfeGradient: dotRD,
      projectedDistance,
      deltaDist,
      relativeReductionPct: Number(((deltaDist / rNorm) * 100).toFixed(2)),
    };

    let insertAt = top.length;
    while (
      insertAt > 0 &&
      (improveSq > top[insertAt - 1].improveSq ||
        (improveSq === top[insertAt - 1].improveSq && entry.id < top[insertAt - 1].entry.id))
    ) {
      insertAt--;
    }
    if (insertAt < maxSuggestions) {
      top.splice(insertAt, 0, { improveSq, entry });
      if (top.length > maxSuggestions) {
        top.pop();
      }
      if (top.length === maxSuggestions) {
        minTopImproveSq = Math.max(minImproveFloor, top[top.length - 1].improveSq);
      }
    }
  }

  return top.map(item => item.entry);
}

/**
 * Evaluate source-panel collinearity, Gram matrix condition number kappa(A),
 * 5-point ADC sensitivity sparkline, and exact Frank-Wolfe missing-ghost candidates.
 */
export function computeSourceIdentifiability(
  sources: readonly SourceCentroid[],
  targetCoords: G25Vector,
  options: SourceIdentifiabilityOptions = {},
): SourceIdentifiabilityResult {
  if (sources.length === 0) {
    throw new Error('At least one source centroid is required to compute source identifiability.');
  }

  // Collapse multiple cohorts sharing the same group into one centroid per distinct group.
  const groupVecs = new Map<string, G25Vector[]>();
  const groupOrder: string[] = [];
  const sourceIds = new Set<string>();
  const solverSources: SourceSample[] = new Array(sources.length);

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    const id = s.id ?? `src_${i}_${s.group}`;
    sourceIds.add(id);
    solverSources[i] = {
      id,
      label: s.label ?? `${s.group}:${id}`,
      group: s.group,
      coords: s.coords,
    };
    const bucket = groupVecs.get(s.group);
    if (bucket) {
      bucket.push(s.coords);
    } else {
      groupVecs.set(s.group, [s.coords]);
      groupOrder.push(s.group);
    }
  }

  const centroids: { readonly group: string; readonly coords: G25Vector; readonly norm: number }[] = [];
  const gramLimit = Math.min(groupOrder.length, MAX_GRAM_GROUPS);
  for (let i = 0; i < gramLimit; i++) {
    const group = groupOrder[i];
    const vecs = groupVecs.get(group) ?? [];
    const coords = vecs.length === 1 ? vecs[0] : averageVectors(vecs);
    const norm = Math.sqrt(Math.max(0, dot25(coords, coords)));
    centroids.push({ group, coords, norm });
  }

  const kCount = centroids.length;
  const gram = new Float64Array(kCount * kCount);
  const collinearPairs: CollinearSourcePair[] = [];

  for (let i = 0; i < kCount; i++) {
    const ci = centroids[i];
    gram[i * kCount + i] = ci.norm * ci.norm;
    for (let j = i + 1; j < kCount; j++) {
      const cj = centroids[j];
      const dotVal = dot25(ci.coords, cj.coords);
      gram[i * kCount + j] = dotVal;
      gram[j * kCount + i] = dotVal;

      const denom = ci.norm * cj.norm;
      const cosSim = denom > 1e-15 ? Math.max(-1, Math.min(1, dotVal / denom)) : 0;
      const dist = euclideanDistance(ci.coords, cj.coords);
      const hitCos = cosSim >= COLLINEAR_COSINE_THRESHOLD;
      const hitDist = dist <= COLLINEAR_DISTANCE_THRESHOLD;
      if (hitCos || hitDist) {
        collinearPairs.push({
          groupA: ci.group,
          groupB: cj.group,
          cosineSimilarity: Number(cosSim.toFixed(6)),
          euclideanDistance: Number(dist.toFixed(6)),
          trigger: hitCos && hitDist ? 'both' : hitCos ? 'cosine' : 'distance',
        });
      }
    }
  }

  collinearPairs.sort((a, b) => {
    if (a.euclideanDistance !== b.euclideanDistance) return a.euclideanDistance - b.euclideanDistance;
    if (a.cosineSimilarity !== b.cosineSimilarity) return b.cosineSimilarity - a.cosineSimilarity;
    const ga = a.groupA.localeCompare(b.groupA);
    return ga !== 0 ? ga : a.groupB.localeCompare(b.groupB);
  });

  const eigenvalues = symmetricEigenvaluesDesc(gram, kCount);
  const lambdaMax = eigenvalues.length > 0 ? eigenvalues[0] : 0;
  const lambdaMin = eigenvalues.length > 0 ? eigenvalues[eigenvalues.length - 1] : 0;
  const relLambdaFloor = Math.max(1e-300, lambdaMax * 1e-12);
  const conditionNumber =
    kCount <= 1
      ? 1
      : lambdaMax <= 1e-300
        ? 1e12
        : Math.sqrt(lambdaMax / Math.max(lambdaMin, relLambdaFloor));

  const rankCutoff = lambdaMax > 1e-300 ? lambdaMax * 1e-4 : 1e-300;
  let effectiveRank = 0;
  for (let i = 0; i < eigenvalues.length; i++) {
    if (eigenvalues[i] > rankCutoff) effectiveRank++;
  }

  let riskTier: IdentifiabilityRiskTier;
  if (conditionNumber >= 30 || kCount > G25_DIMENSIONS) {
    riskTier = 'high';
  } else if (conditionNumber >= 10 || collinearPairs.length > 0) {
    riskTier = 'moderate';
  } else {
    riskTier = 'low';
  }

  // 5-Point ADC Sensitivity Sparkline across [0, 0.25, 0.5, 1, 2].
  // Reuse caller-provided precomputedBaseFit when supplied and evaluate sparkline ADC levels
  // via exact precomputed-Gram centroid simplex QP (< 5 ms total vs ~180 ms for 5x16 stochastic runs).
  const requestedAdc = options.adcPenalty ?? 0;
  const targetLabel = options.targetLabel ?? 'Target';
  const baseFit: AdmixtureFitResultWithSpread =
    options.precomputedBaseFit ??
    fitAdmixture(solverSources, targetCoords, targetLabel, requestedAdc, groupOrder);

  const preparedQp = prepareCentroidSimplex(solverSources);
  const solveSparklineAt = (
    level: AdcPenalty,
  ): {
    readonly distance: number;
    readonly shares: readonly { readonly group: string; readonly share: number }[];
  } => {
    if (level === requestedAdc) {
      return {
        distance: baseFit.distance,
        shares: baseFit.shares.map(sh => ({ group: sh.group, share: sh.share })),
      };
    }
    const sol = solveCentroidSimplex(preparedQp, targetCoords, level);
    const groupSharesMap = new Map<string, number>();
    for (let i = 0; i < groupOrder.length; i++) groupSharesMap.set(groupOrder[i], 0);
    for (let i = 0; i < sol.weights.length; i++) {
      const grp = preparedQp.sources[i].group;
      groupSharesMap.set(grp, (groupSharesMap.get(grp) ?? 0) + sol.weights[i]);
    }
    const shares = groupOrder
      .map(group => ({ group, share: groupSharesMap.get(group) ?? 0 }))
      .sort((a, b) => b.share - a.share || a.group.localeCompare(b.group));
    return { distance: sol.distance, shares };
  };

  const sparklineByAdc = new Map<
    AdcPenalty,
    {
      readonly distance: number;
      readonly shares: readonly { readonly group: string; readonly share: number }[];
    }
  >();
  for (let i = 0; i < ADC_SENSITIVITY_LEVELS.length; i++) {
    const level = ADC_SENSITIVITY_LEVELS[i];
    sparklineByAdc.set(level, solveSparklineAt(level));
  }
  const zeroFit = sparklineByAdc.get(0) ?? solveSparklineAt(0);

  const zeroShareMap = new Map<string, number>();
  for (const sh of zeroFit.shares) zeroShareMap.set(sh.group, sh.share);

  const adcSparkline: AdcSensitivityPoint[] = [];
  const topGroups = new Set<string>();
  let maxShareShiftAcrossAdc = 0;

  for (let i = 0; i < ADC_SENSITIVITY_LEVELS.length; i++) {
    const level = ADC_SENSITIVITY_LEVELS[i];
    const fit = sparklineByAdc.get(level) ?? zeroFit;
    let topGroup = '';
    let topGroupShare = -1;
    let activeGroupCount = 0;
    let maxShift = 0;
    const compactShares: { readonly group: string; readonly share: number }[] = [];

    for (const sh of fit.shares) {
      compactShares.push({ group: sh.group, share: sh.share });
      if (sh.share > topGroupShare) {
        topGroupShare = sh.share;
        topGroup = sh.group;
      }
      if (sh.share >= 0.005) activeGroupCount++;
      const delta = Math.abs(sh.share - (zeroShareMap.get(sh.group) ?? 0));
      if (delta > maxShift) maxShift = delta;
    }

    topGroups.add(topGroup);
    if (maxShift > maxShareShiftAcrossAdc) maxShareShiftAcrossAdc = maxShift;

    adcSparkline.push({
      adcPenalty: level,
      distance: fit.distance,
      topGroup,
      topGroupShare: topGroupShare < 0 ? 0 : topGroupShare,
      activeGroupCount,
      maxShareShiftFromBase: maxShift,
      shares: compactShares,
    });
  }

  const topGroupStable = topGroups.size <= 1;
  const residualDistance = baseFit.distance;
  const convexHullContained = residualDistance <= CONVEX_HULL_EPS;

  const missingGhostCandidates =
    options.candidatePool && options.candidatePool.length > 0
      ? findMissingGhostCandidates(targetCoords, baseFit.fittedCoords, options.candidatePool, {
          maxSuggestions: options.maxGhostSuggestions ?? 5,
          excludeIds: sourceIds,
        })
      : [];

  const diagnosticNote =
    riskTier === 'high'
      ? `High source collinearity detected (kappa=${conditionNumber.toFixed(1)}, ${collinearPairs.length} close pair(s)). Weights among collinear groups can trade off with minimal change in 25D fit distance; inspect the ADC sparkline, ensemble spread, or validate with formal f4-statistics (qpAdm).`
      : riskTier === 'moderate'
        ? `Moderate source correlation (kappa=${conditionNumber.toFixed(1)}, ${collinearPairs.length} close pair(s)). Primary ancestry proportions are interpretable, with mild trade-offs possible across neighboring source groups.`
        : `Well-conditioned source panel (kappa=${conditionNumber.toFixed(1)}, 0 collinear pairs). Source centroids span distinct directions in 25D G25 space.`;

  return {
    conditionNumber,
    eigenvalues,
    effectiveRank,
    sourceCount: kCount,
    riskTier,
    collinearPairs,
    adcSparkline,
    topGroupStable,
    maxShareShiftAcrossAdc,
    baseFit,
    residualDistance,
    convexHullContained,
    missingGhostCandidates,
    diagnosticNote,
  };
}

function escapeRString(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .trim();
}

function formatRCharVector(items: readonly string[]): string {
  if (items.length === 0) return 'character(0)';
  const lines = items.map(item => `  "${escapeRString(item)}"`);
  return `c(\n${lines.join(',\n')}\n)`;
}

/**
 * Generate a clean, reproducible ADMIXTOOLS 2 (admixtools::qpadm) R script template
 * with scientific guidance contrasting formal allele-frequency f4-statistics against
 * 25D G25 geometric simplex projection.
 */
export function buildQpAdmRScript(
  targetName: string,
  leftPopulations: readonly string[],
  rightOutgroups?: readonly string[],
): string {
  const safeTarget = escapeRString(targetName || 'Target_Pop');
  const cleanLeft = leftPopulations
    .map(p => p.trim())
    .filter(p => p.length > 0);
  const effectiveLeft = cleanLeft.length > 0 ? cleanLeft : ['Source_A', 'Source_B'];
  const cleanRight = (rightOutgroups ?? [])
    .map(p => p.trim())
    .filter(p => p.length > 0);
  const effectiveRight = cleanRight.length > 0 ? cleanRight : DEFAULT_QPADM_RIGHT_OUTGROUPS;

  return [
    '# Reproducible ADMIXTOOLS 2 qpAdm Verification Script',
    `# Generated by ${G25_ENGINE_MANIFEST.packageName} (v${G25_ENGINE_MANIFEST.version})`,
    '#',
    '# Scientific Note (Formal f4-Statistics vs. 25D G25 Geometric Affinity):',
    '# - Global25 (G25) simplex models measure Euclidean proximity inside a 25-axis PCA',
    '#   projection. They are fast exploratory tools, but cannot distinguish shared drift',
    '#   from genuine gene flow and do not produce formal hypothesis-testing p-values.',
    '# - ADMIXTOOLS 2 qpAdm operates directly on genome-wide SNP allele frequencies via',
    '#   f4-statistics and block-jackknife covariance, formally testing whether a target',
    '#   can be modeled as a mixture of `left` sources relative to `right` outgroups.',
    '# - Replace population labels below with exact group IDs from your AADR EIGENSTRAT',
    '#   or PLINK dataset before running.',
    '',
    'library(admixtools)',
    '',
    '# Path prefix to EIGENSTRAT (.geno/.snp/.ind), PLINK (.bed/.bim/.fam), or precomputed f2 dir',
    'geno_prefix <- "path/to/aadr_v66_prefix"',
    'f2_dir      <- "path/to/f2_cache_dir"',
    '',
    `target_pop <- "${safeTarget}"`,
    '',
    `left_pops <- ${formatRCharVector(effectiveLeft)}`,
    '',
    `right_pops <- ${formatRCharVector(effectiveRight)}`,
    '',
    'all_pops <- unique(c(target_pop, left_pops, right_pops))',
    '',
    '# Step 1: Extract f2 blocks once (skip if f2_dir already contains all_pops)',
    '# extract_f2(',
    '#   pref      = geno_prefix,',
    '#   outdir    = f2_dir,',
    '#   pops      = all_pops,',
    '#   maxmiss   = 0.1,',
    '#   auto_only = TRUE',
    '# )',
    '',
    '# Step 2: Run formal qpAdm with nested subset model comparison (popdrop)',
    'result <- admixtools::qpadm(',
    '  data    = f2_dir,',
    '  left    = left_pops,',
    '  right   = right_pops,',
    '  target  = target_pop,',
    '  allsnps = TRUE',
    ')',
    '',
    '# Step 3: Inspect mixture weights, jackknife standard errors, and tail p-values',
    '# Conventional passing criteria: all weights in [0, 1], weight > 2 * se, and p > 0.05',
    'print(result$weights)',
    'print(result$popdrop)',
    '',
  ].join('\n');
}
