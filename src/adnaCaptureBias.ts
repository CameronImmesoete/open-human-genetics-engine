/**
 * Clean-room ancient DNA in-solution capture allelic-skew lab: exact `Delta f4`
 * `linearTerm` (`O(delta)`) + `quadraticTerm` (`O(delta^2)`) decomposition,
 * cross-panel pooling variance inflation factor (`VIF`, e.g., 1240k vs Twist vs
 * shotgun), Unique Dual Indexing (UDI) / index-hopping contamination advisory,
 * and Lander-Waterman marginal sequencing yield derivative (`./adna-capture-bias`,
 * m93-s23-gen-capture-skew-lab).
 *
 * Clean-room Apache-2.0 mathematical implementation inspired by Davidson et al.
 * (Genome Biology 2025, 26:190, DOI 10.1186/s13059-025-03622-6; upstream article
 * under CC BY-NC-ND 4.0, with zero copied upstream code or copyrighted data tables).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, strictly `<= 420` LOC, deep-frozen
 * `-0`-normalized outputs, strictly non-clinical archaeogenetic QC.
 */

import type { CitationRecord } from './types.js';

export type CapturePanelId = 'shotgun_wgs' | 'capture_1240k' | 'capture_twist' | 'custom_capture';
export type IndexingScheme = 'single_index' | 'combinatorial_dual' | 'unique_dual_udi';

export interface CaptureF4Locus {
  readonly pA: number; readonly pB: number; readonly pC: number; readonly pD: number;
}

export interface CaptureF4SkewInput {
  readonly loci?: readonly CaptureF4Locus[];
  readonly pA?: number; readonly pB?: number; readonly pC?: number; readonly pD?: number;
  readonly deltaA: number; readonly deltaB: number; readonly deltaC: number; readonly deltaD: number;
  readonly standardError?: number;
}

export interface CaptureF4SkewResult {
  readonly lociCount: number;
  readonly baselineF4: number;
  readonly biasedF4: number;
  readonly deltaF4: number;
  readonly linearTerm: number;
  readonly quadraticTerm: number;
  readonly linearShareOfAbsDelta: number;
  readonly quadraticShareOfAbsDelta: number;
  readonly dominantSkewOrder: 'none' | 'linear_O_delta' | 'quadratic_O_delta2';
  readonly standardError: number | null;
  readonly deltaZScore: number | null;
  readonly spuriousAttractionWarning: boolean;
}

export interface PanelPoolEntry {
  readonly panelId: string;
  readonly sampleWeight: number;
  readonly withinPanelVariance: number;
  readonly biasOffset: number;
  readonly targetCoverageFraction?: number;
}

export interface CrossPanelVifInput {
  readonly panels: readonly PanelPoolEntry[];
  readonly sharedOverlapFraction?: number;
}

export interface CrossPanelVifResult {
  readonly panelCount: number;
  readonly weightedMeanOffset: number;
  readonly withinPanelVariance: number;
  readonly betweenPanelVariance: number;
  readonly totalVariance: number;
  readonly heterogeneityVif: number;
  readonly overlapLossVif: number;
  readonly combinedVif: number;
  readonly effectiveSampleSizeRatio: number;
  readonly zScoreInflationFactor: number;
  readonly poolingAdvisory: 'safe_homogeneous' | 'moderate_panel_inflation' | 'severe_cross_panel_bias';
}

export interface IndexHoppingInput {
  readonly indexingScheme: IndexingScheme;
  readonly perReadHopRate: number;
  readonly targetEndogenousFraction: number;
  readonly laneMeanEndogenousFraction: number;
  readonly multiplexedLibrariesM?: number;
  readonly sharedIndexPairFraction?: number;
}

export interface IndexHoppingResult {
  readonly indexingScheme: IndexingScheme;
  readonly perReadHopRate: number;
  readonly residualHopRate: number;
  readonly endogenousAmplificationRatio: number;
  readonly effectiveEndogenousContamination: number;
  readonly udiProtectionFoldReduction: number;
  readonly riskLevel: 'low' | 'moderate' | 'high';
  readonly advisory: string;
}

export interface LanderWatermanInput {
  readonly libraryComplexityMolecules: number;
  readonly sequencedTargetReads: number;
  readonly marginalYieldThreshold?: number;
  readonly targetLociCount?: number;
}

export interface LanderWatermanResult {
  readonly libraryComplexityMolecules: number;
  readonly sequencedTargetReads: number;
  readonly expectedUniqueMolecules: number;
  readonly marginalYieldDerivative: number;
  readonly secondDerivativeCurvature: number;
  readonly duplicationFraction: number;
  readonly saturationFraction: number;
  readonly marginalYieldThreshold: number;
  readonly readsForThreshold: number;
  readonly additionalReadsToThreshold: number;
  readonly meanTargetDepth: number | null;
  readonly expectedFractionCovered1x: number | null;
}

export interface CapturePanelDescriptor {
  readonly id: CapturePanelId;
  readonly label: string;
  readonly nominalTargetSnps: number;
  readonly referenceSkewProne: boolean;
  readonly notes: string;
}

const z = (x: number): number => (x === 0 ? 0 : x);
const reqFinite = (v: number, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
};
const reqProb = (v: number, name: string): number => {
  const n = reqFinite(v, name);
  if (n < 0 || n > 1) throw new RangeError(`${name} must lie in [0, 1].`);
  return n;
};
const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord =>
  Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const ADNA_CAPTURE_BIAS_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalArchaeogeneticsQcOnly: true,
  noG25Fabrication: true,
  cleanRoomApache20Fence: true,
  copiedUpstreamCodeOrDataTables: false,
  notice: 'Strictly non-clinical clean-room ancient DNA capture allelic-skew, cross-panel VIF, UDI index-hopping, and Lander-Waterman yield QC. Zero copied upstream code or data tables; no G25 fabrication.',
});

export const ADNA_CAPTURE_BIAS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.davidson2025genomebiol = cit(
    'davidson2025genomebiol',
    'Davidson, R., Roca-Rada, X., Ravishankar, S., Taufik, L., et al.',
    2025,
    'Optimized in-solution enrichment of over a million ancient human SNPs',
    'Genome Biology 26:190',
    '10.1186/s13059-025-03622-6',
  );
  return Object.freeze(rec);
})();

export const ADNA_CAPTURE_BIAS_CONSTANTS = Object.freeze({
  maxLociPerEval: 20000,
  maxSkewDeltaAbs: 0.499,
  nominal1240kTargetSnps: 1_233_013,
  nominalTwistTargetSnps: 1_352_535,
  spuriousZScoreThreshold: 3.0,
  defaultMarginalYieldThreshold: 0.1,
  lowContaminationCutoff: 0.005,
  highContaminationCutoff: 0.02,
});

export const CAPTURE_PANEL_DESCRIPTORS: readonly CapturePanelDescriptor[] = Object.freeze([
  Object.freeze({ id: 'shotgun_wgs', label: 'Unenriched Shotgun WGS', nominalTargetSnps: 0, referenceSkewProne: false, notes: 'Zero probe-capture allelic skew baseline (delta = 0).' }),
  Object.freeze({ id: 'capture_1240k', label: '1240k In-Solution SNP Capture', nominalTargetSnps: 1_233_013, referenceSkewProne: true, notes: 'Legacy two-probe SNP capture susceptible to reference-allele enrichment bias.' }),
  Object.freeze({ id: 'capture_twist', label: 'Twist Ancient DNA Panel', nominalTargetSnps: 1_352_535, referenceSkewProne: true, notes: 'Expanded 1.35M in-solution enrichment panel; cross-panel pooling with 1240k or shotgun requires VIF auditing.' }),
  Object.freeze({ id: 'custom_capture', label: 'Custom In-Solution Enrichment', nominalTargetSnps: 1_000_000, referenceSkewProne: true, notes: 'User-parameterized capture assay.' }),
]);

export function decomposeCaptureF4Skew(input: CaptureF4SkewInput): CaptureF4SkewResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const reqDelta = (v: number, name: string): number => {
    const n = reqFinite(v, name);
    if (Math.abs(n) > ADNA_CAPTURE_BIAS_CONSTANTS.maxSkewDeltaAbs) {
      throw new RangeError(`${name} must lie in [-${ADNA_CAPTURE_BIAS_CONSTANTS.maxSkewDeltaAbs}, ${ADNA_CAPTURE_BIAS_CONSTANTS.maxSkewDeltaAbs}].`);
    }
    return n;
  };
  const dA = reqDelta(input.deltaA, 'deltaA');
  const dB = reqDelta(input.deltaB, 'deltaB');
  const dC = reqDelta(input.deltaC, 'deltaC');
  const dD = reqDelta(input.deltaD, 'deltaD');

  let loci: CaptureF4Locus[];
  if (input.loci !== undefined) {
    if (!Array.isArray(input.loci) || input.loci.length === 0 || input.loci.length > ADNA_CAPTURE_BIAS_CONSTANTS.maxLociPerEval) {
      throw new RangeError(`loci must be an array of length in [1, ${ADNA_CAPTURE_BIAS_CONSTANTS.maxLociPerEval}].`);
    }
    loci = new Array<CaptureF4Locus>(input.loci.length);
    for (let i = 0; i < input.loci.length; i++) {
      const loc = input.loci[i];
      if (!loc || typeof loc !== 'object') throw new RangeError(`loci[${i}] must be an object.`);
      loci[i] = {
        pA: reqProb(loc.pA, `loci[${i}].pA`), pB: reqProb(loc.pB, `loci[${i}].pB`),
        pC: reqProb(loc.pC, `loci[${i}].pC`), pD: reqProb(loc.pD, `loci[${i}].pD`),
      };
    }
  } else {
    if (input.pA === undefined || input.pB === undefined || input.pC === undefined || input.pD === undefined) {
      throw new RangeError('Provide either loci[] or scalar allele frequencies (pA, pB, pC, pD).');
    }
    loci = [{ pA: reqProb(input.pA, 'pA'), pB: reqProb(input.pB, 'pB'), pC: reqProb(input.pC, 'pC'), pD: reqProb(input.pD, 'pD') }];
  }

  let se: number | null = null;
  if (input.standardError !== undefined) {
    se = reqFinite(input.standardError, 'standardError');
    if (se <= 0) throw new RangeError('standardError must be > 0.');
  }

  let sumBase = 0; let sumLin = 0; let sumQuad = 0;
  const nL = loci.length;
  for (let i = 0; i < nL; i++) {
    const { pA, pB, pC, pD } = loci[i];
    const hA = 2 * pA * (1 - pA); const hB = 2 * pB * (1 - pB);
    const hC = 2 * pC * (1 - pC); const hD = 2 * pD * (1 - pD);
    const eAB = dA * hA - dB * hB;
    const eCD = dC * hC - dD * hD;
    sumBase += (pA - pB) * (pC - pD);
    sumLin += (pA - pB) * eCD + (pC - pD) * eAB;
    sumQuad += eAB * eCD;
  }
  const baseF4 = sumBase / nL;
  const lin = sumLin / nL;
  const quad = sumQuad / nL;
  const deltaF4 = lin + quad;
  const biasedF4 = baseF4 + deltaF4;
  const absSum = Math.abs(lin) + Math.abs(quad);
  const linShare = absSum > 1e-18 ? Math.abs(lin) / absSum : 0;
  const quadShare = absSum > 1e-18 ? Math.abs(quad) / absSum : 0;
  const domOrder = absSum <= 1e-18 ? 'none' : Math.abs(quad) > Math.abs(lin) ? 'quadratic_O_delta2' : 'linear_O_delta';
  const deltaZ = se !== null ? reqFinite(deltaF4 / se, 'deltaZScore') : null;
  const warn = deltaZ !== null
    ? Math.abs(deltaZ) >= ADNA_CAPTURE_BIAS_CONSTANTS.spuriousZScoreThreshold
    : Math.abs(deltaF4) >= 1e-3;

  return Object.freeze({
    lociCount: nL, baselineF4: z(baseF4), biasedF4: z(biasedF4), deltaF4: z(deltaF4),
    linearTerm: z(lin), quadraticTerm: z(quad),
    linearShareOfAbsDelta: z(linShare), quadraticShareOfAbsDelta: z(quadShare),
    dominantSkewOrder: domOrder, standardError: se, deltaZScore: deltaZ, spuriousAttractionWarning: warn,
  });
}

export function computeCrossPanelPoolingVif(input: CrossPanelVifInput): CrossPanelVifResult {
  if (!input || typeof input !== 'object' || !Array.isArray(input.panels) || input.panels.length < 2 || input.panels.length > 32) {
    throw new RangeError('panels must be an array of 2..32 panel entries.');
  }
  let wSum = 0;
  let minActiveCov = Infinity;
  const clean: Array<{ w: number; v: number; off: number; cov: number }> = new Array(input.panels.length);
  for (let i = 0; i < input.panels.length; i++) {
    const p = input.panels[i];
    if (!p || typeof p !== 'object') throw new RangeError(`panels[${i}] must be an object.`);
    if (typeof p.panelId !== 'string' || p.panelId.trim().length === 0) {
      throw new RangeError(`panels[${i}].panelId must be a non-empty string.`);
    }
    const w = reqFinite(p.sampleWeight, `panels[${i}].sampleWeight`);
    const v = reqFinite(p.withinPanelVariance, `panels[${i}].withinPanelVariance`);
    const off = reqFinite(p.biasOffset, `panels[${i}].biasOffset`);
    const cov = p.targetCoverageFraction !== undefined ? reqFinite(p.targetCoverageFraction, `panels[${i}].targetCoverageFraction`) : 1;
    if (w < 0) throw new RangeError(`panels[${i}].sampleWeight must be >= 0.`);
    if (v <= 0) throw new RangeError(`panels[${i}].withinPanelVariance must be > 0.`);
    if (cov <= 0 || cov > 1) throw new RangeError(`panels[${i}].targetCoverageFraction must lie in (0, 1].`);
    if (w > 0 && cov < minActiveCov) minActiveCov = cov;
    wSum += w;
    clean[i] = { w, v, off, cov };
  }
  if (wSum <= 0 || !Number.isFinite(wSum)) throw new RangeError('Sum of panel sampleWeights must be > 0.');
  let meanOff = 0; let vWithin = 0; let meanCov = 0;
  for (const p of clean) {
    const nw = p.w / wSum;
    meanOff = reqFinite(meanOff + nw * p.off, 'weightedMeanOffset');
    vWithin = reqFinite(vWithin + nw * p.v, 'withinPanelVariance');
    meanCov += nw * p.cov;
  }
  let vBetween = 0;
  for (const p of clean) {
    const nw = p.w / wSum;
    const diff = p.off - meanOff;
    vBetween = reqFinite(vBetween + nw * reqFinite(diff * diff, 'biasOffsetDiff^2'), 'betweenPanelVariance');
  }
  const vTotal = reqFinite(vWithin + vBetween, 'totalVariance');
  const hetVif = reqFinite(vTotal / vWithin, 'heterogeneityVif');
  let ovVif = 1;
  if (input.sharedOverlapFraction !== undefined) {
    const ov = reqFinite(input.sharedOverlapFraction, 'sharedOverlapFraction');
    if (ov <= 0 || ov > minActiveCov + 1e-12) throw new RangeError('sharedOverlapFraction must lie in (0, minActivePanelCoverage].');
    ovVif = reqFinite(Math.max(1, meanCov / ov), 'overlapLossVif');
  }
  const combVif = reqFinite(hetVif * ovVif, 'combinedVif');
  const advisory = combVif < 1.15 ? 'safe_homogeneous' : combVif < 1.5 ? 'moderate_panel_inflation' : 'severe_cross_panel_bias';
  return Object.freeze({
    panelCount: clean.length, weightedMeanOffset: z(meanOff),
    withinPanelVariance: z(vWithin), betweenPanelVariance: z(vBetween), totalVariance: z(vTotal),
    heterogeneityVif: z(hetVif), overlapLossVif: z(ovVif), combinedVif: z(combVif),
    effectiveSampleSizeRatio: z(1 / combVif), zScoreInflationFactor: reqFinite(Math.sqrt(combVif), 'zScoreInflationFactor'),
    poolingAdvisory: advisory,
  });
}

export function evaluateIndexHoppingAdvisory(input: IndexHoppingInput): IndexHoppingResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const scheme = input.indexingScheme;
  if (scheme !== 'single_index' && scheme !== 'combinatorial_dual' && scheme !== 'unique_dual_udi') {
    throw new RangeError('indexingScheme must be single_index, combinatorial_dual, or unique_dual_udi.');
  }
  const hop = reqFinite(input.perReadHopRate, 'perReadHopRate');
  if (hop < 0 || hop > 0.25) throw new RangeError('perReadHopRate must lie in [0, 0.25].');
  const eTarget = reqFinite(input.targetEndogenousFraction, 'targetEndogenousFraction');
  const eLane = reqFinite(input.laneMeanEndogenousFraction, 'laneMeanEndogenousFraction');
  if (eTarget <= 0 || eTarget > 1 || eLane <= 0 || eLane > 1) {
    throw new RangeError('targetEndogenousFraction and laneMeanEndogenousFraction must lie in (0, 1].');
  }
  const mLib = input.multiplexedLibrariesM ?? 24;
  if (!Number.isSafeInteger(mLib) || mLib < 2 || mLib > 10000) throw new RangeError('multiplexedLibrariesM must be an integer in [2, 10000].');
  let sharedFrac = Math.min(1, 2 / Math.sqrt(mLib));
  if (input.sharedIndexPairFraction !== undefined) {
    sharedFrac = reqFinite(input.sharedIndexPairFraction, 'sharedIndexPairFraction');
    if (sharedFrac <= 0 || sharedFrac > 1) throw new RangeError('sharedIndexPairFraction must lie in (0, 1].');
  }

  const residual = scheme === 'single_index' ? hop : scheme === 'combinatorial_dual' ? hop * sharedFrac : (hop * hop) / (mLib - 1);
  const ampRatio = reqFinite(eLane / eTarget, 'endogenousAmplificationRatio');
  const contam = residual === 0 ? 0 : (residual * eLane) / ((1 - residual) * eTarget + residual * eLane);
  const singleContam = hop === 0 ? 0 : (hop * eLane) / ((1 - hop) * eTarget + hop * eLane);
  const denomSingle = (1 - hop) * eTarget + hop * eLane;
  const udiFold = scheme === 'single_index' || hop === 0
    ? 1
    : contam > 0
      ? reqFinite(singleContam / contam, 'udiProtectionFoldReduction')
      : scheme === 'unique_dual_udi'
        ? reqFinite(((mLib - 1) / hop) * (eTarget / denomSingle), 'udiProtectionFoldReduction')
        : reqFinite((1 / sharedFrac) * (eTarget / denomSingle), 'udiProtectionFoldReduction');
  const risk = contam < ADNA_CAPTURE_BIAS_CONSTANTS.lowContaminationCutoff
    ? 'low'
    : contam < ADNA_CAPTURE_BIAS_CONSTANTS.highContaminationCutoff
      ? 'moderate'
      : 'high';
  const advisory = scheme === 'unique_dual_udi'
    ? risk === 'low'
      ? 'UDI double-hop protection keeps effective endogenous contamination below 0.5%.'
      : 'Even with UDI, extreme endogenous disparity on the lane elevates risk; separate low-endogenous ancient libraries from high-endogenous lanes.'
    : 'Switch from single or combinatorial indexing to Unique Dual Indexing (UDI) on patterned flow cells to eliminate single-hop cross-library bleed.';

  return Object.freeze({
    indexingScheme: scheme, perReadHopRate: z(hop), residualHopRate: z(residual),
    endogenousAmplificationRatio: z(ampRatio), effectiveEndogenousContamination: z(contam),
    udiProtectionFoldReduction: z(udiFold), riskLevel: risk, advisory,
  });
}

export function evaluateLanderWatermanYield(input: LanderWatermanInput): LanderWatermanResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const c = reqFinite(input.libraryComplexityMolecules, 'libraryComplexityMolecules');
  const r = reqFinite(input.sequencedTargetReads, 'sequencedTargetReads');
  if (c <= 0) throw new RangeError('libraryComplexityMolecules must be > 0.');
  if (r < 0) throw new RangeError('sequencedTargetReads must be >= 0.');
  const thresh = reqFinite(input.marginalYieldThreshold ?? ADNA_CAPTURE_BIAS_CONSTANTS.defaultMarginalYieldThreshold, 'marginalYieldThreshold');
  if (thresh <= 0 || thresh >= 1) throw new RangeError('marginalYieldThreshold must lie strictly in (0, 1).');

  let targetLoci: number | null = null;
  if (input.targetLociCount !== undefined) {
    targetLoci = reqFinite(input.targetLociCount, 'targetLociCount');
    if (targetLoci <= 0) throw new RangeError('targetLociCount must be > 0.');
  }

  const x = reqFinite(r / c, 'readsPerComplexity');
  const sat = -Math.expm1(-x);
  const uniq = reqFinite(c * sat, 'expectedUniqueMolecules');
  const deriv = Math.exp(-x);
  const d2 = reqFinite(-deriv / c, 'secondDerivativeCurvature');
  const dup = x === 0 ? 0 : x < 1e-7 ? 0.5 * x - (x * x) / 6 : Math.max(0, Math.min(1, 1 - sat / x));
  const readsThresh = reqFinite(-c * Math.log(thresh), 'readsForThreshold');
  const addReads = Math.max(0, readsThresh - r);
  const depth = targetLoci !== null ? reqFinite(uniq / targetLoci, 'meanTargetDepth') : null;
  const cov1x = depth !== null ? z(-Math.expm1(-depth)) : null;

  return Object.freeze({
    libraryComplexityMolecules: z(c), sequencedTargetReads: z(r),
    expectedUniqueMolecules: z(uniq), marginalYieldDerivative: z(deriv),
    secondDerivativeCurvature: z(d2), duplicationFraction: z(dup), saturationFraction: z(sat),
    marginalYieldThreshold: z(thresh), readsForThreshold: z(readsThresh),
    additionalReadsToThreshold: z(addReads), meanTargetDepth: depth, expectedFractionCovered1x: cov1x,
  });
}
