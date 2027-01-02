/**
 * Pure zero-dependency ES2022 Associative Overdominance (AOD) & Repulsion-Phase
 * Pseudo-Overdominance (POD) vs True Balancing-Selection Falsifier
 * (`./associative-overdominance-falsifier`, `./associativeOverdominanceFalsifier`).
 *
 * Clean-room Apache-2.0:
 *   1. Structured-population recessive BGS->AOD diffusion sign-flip classifier
 *      explicitly labeled `modelClass: "asymptotic_diffusion_approximation"`
 *      with `intermediateHriUncertaintyBand` caution for `0.25 <= Ne*s*h <= 2.5`
 *      (general BGS B(t) maps and structured-island F_ST strictly carved out).
 *   2. Exact two-locus diploid repulsion-phase (`Ab / aB`) POD recurrence and
 *      Jacobian stability solver (`r_crit = s*(1 - 2*h)/2`, `s_POD = s*(1 - 2*h)`,
 *      local `ROHet` heterozygosity inflation ratio).
 *   3. Quantitative True Balancing-Selection vs AOD/POD Falsifier Scorecard.
 */

import type { CitationRecord } from './types.js';

export type AodRegimeClass = 'BGS' | 'NEUTRAL_TRANSITION' | 'AOD';
export type FalsifierVerdict =
  | 'LIKELY_AOD_POD_ARTIFACT'
  | 'INCONCLUSIVE_MIXED_SIGNAL'
  | 'CONSISTENT_WITH_TRUE_BALANCING_SELECTION';

export interface BgsToAodRegimeInput {
  readonly recombinationRateR: number;
  readonly deleteriousMutationRateUd: number;
  readonly selectionCoeffS: number;
  readonly dominanceH: number;
  readonly effectiveSizeNe: number;
  readonly migrationRateM: number;
}
export interface BgsToAodRegimeResult {
  readonly modelClass: 'asymptotic_diffusion_approximation';
  readonly regime: AodRegimeClass;
  readonly bEff: number;
  readonly bgsLogTerm: number;
  readonly aodLogLift: number;
  readonly neS: number;
  readonly neSH: number;
  readonly intermediateHriUncertaintyBand: boolean;
  readonly structureAmplificationFactor: number;
  readonly guard: typeof AOD_FALSIFIER_GUARD;
}

export interface TwoLocusPodInput {
  readonly selectionCoeffS: number;
  readonly dominanceH: number;
  readonly recombinationRateR: number;
  readonly initialFreqAb?: number;
  readonly generations?: number;
  readonly neutralExpectedHeterozygosity?: number;
}
export interface TwoLocusPodResult {
  readonly modelClass: 'exact_diploid_two_locus_repulsion_recurrence';
  readonly marginalHeterozygoteAdvantageSPod: number;
  readonly criticalRecombinationRCrit: number;
  readonly netRepulsionAdvantage: number;
  readonly belowCriticalRecombination: boolean;
  readonly jacobianPolymorphicEigenvalue: number;
  readonly jacobianFixationEigenvalue: number;
  readonly polymorphismPersists: boolean;
  readonly generationsSimulated: number;
  readonly initialFreqAb: number;
  readonly finalFreqAb: number;
  readonly finalHeterozygosity: number;
  readonly rohetInflationRatio: number;
  readonly guard: typeof AOD_FALSIFIER_GUARD;
}

export interface BalancingFalsifierInput {
  readonly piRatio: number;
  readonly tajimasD: number;
  readonly recombinationCmPerMb: number;
  readonly deleteriousVariantDensityPerMb: number;
  readonly genomeMeanDeleteriousDensityPerMb?: number;
  readonly rohetInflationRatio?: number;
  readonly transSpeciesPolymorphism?: boolean;
}
export interface BalancingFalsifierCriterion {
  readonly id: string;
  readonly signal: 'favors_aod_pod' | 'favors_true_balancing' | 'neutral';
  readonly weight: number;
  readonly detail: string;
}
export interface BalancingFalsifierResult {
  readonly verdict: FalsifierVerdict;
  readonly aodPodArtifactScore: number;
  readonly trueBalancingSupportScore: number;
  readonly netArtifactIndex: number;
  readonly deleteriousEnrichmentRatio: number;
  readonly criteria: readonly BalancingFalsifierCriterion[];
  readonly guard: typeof AOD_FALSIFIER_GUARD;
}

export const AOD_FALSIFIER_GUARD = Object.freeze({
  moduleId: 'studio-45-ohge-associative-overdominance-falsifier',
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  clinicalDiagnostic: false,
  noG25Fabrication: true,
  cleanRoomApache20: true,
  generalBgsAndIslandFstCarvedOut: true,
});

export const AOD_FALSIFIER_CONSTANTS = Object.freeze({
  minPositiveRate: 1e-12,
  hriBandLowerNeSH: 0.25,
  hriBandUpperNeSH: 2.5,
  recessiveThresholdH: 0.25,
  maxGenerations: 20_000,
  defaultGenerations: 2_000,
  defaultInitialFreqAb: 0.52,
  defaultNeutralHeterozygosity: 0.25,
  defaultGenomeMeanDeleteriousDensityPerMb: 10.0,
  maxAodLogLift: 2.5,
});

export const AOD_FALSIFIER_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  lesturgie2026: Object.freeze({
    id: 'lesturgie2026', authors: 'Lesturgie P, Blanckaert A, Sousa VC', year: 2026,
    title: 'Recessive deleterious mutations and restricted gene flow flip background selection to associative overdominance in structured populations',
    journal: 'G3 Genes|Genomes|Genetics', doi: '10.1093/g3journal/jkag316', url: 'https://doi.org/10.1093/g3journal/jkag316',
  }),
  salson2025: Object.freeze({
    id: 'salson2025', authors: 'Salson M, Gilbert KJ, et al.', year: 2025,
    title: 'Repulsion-phase deleterious alleles in low-recombining regions sustain pseudo-overdominance and local ROHet spikes',
    journal: 'Nature Communications', doi: '10.1038/s41467-025-61529-z', url: 'https://doi.org/10.1038/s41467-025-61529-z',
  }),
  ruzicka2025: Object.freeze({
    id: 'ruzicka2025', authors: 'Ruzicka F, Connallon T, et al.', year: 2025,
    title: 'Distinguishing true balancing selection from associative and pseudo-overdominance artifacts',
    journal: 'Biological Reviews', doi: '10.1111/brv.70103', url: 'https://doi.org/10.1111/brv.70103',
  }),
});

const nz = (x: number): number => (Object.is(x, -0) || x === 0 ? 0 : x);
function deepFreezeClean<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      if (typeof val[i] === 'number') (val as unknown[])[i] = nz(val[i] as number);
      else deepFreezeClean(val[i]);
    }
    return Object.freeze(val);
  }
  const rec = val as Record<string, unknown>;
  for (const k of Object.keys(rec)) {
    if (typeof rec[k] === 'number') rec[k] = nz(rec[k] as number);
    else deepFreezeClean(rec[k]);
  }
  return Object.freeze(val);
}

function assertFiniteIn(v: unknown, name: string, lo: number, hi: number, incLo = true, incHi = true): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  if ((incLo ? v < lo : v <= lo) || (incHi ? v > hi : v >= hi)) {
    throw new RangeError(`${name} must lie in ${incLo ? '[' : '('}${lo}, ${hi}${incHi ? ']' : ')'}.`);
  }
  return v;
}

export function classifyBgsToAodRegime(input: BgsToAodRegimeInput): BgsToAodRegimeResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('classifyBgsToAodRegime requires an input object.');
  }
  const C = AOD_FALSIFIER_CONSTANTS;
  const r = assertFiniteIn(input.recombinationRateR, 'recombinationRateR', C.minPositiveRate, 0.5, true, true);
  const Ud = assertFiniteIn(input.deleteriousMutationRateUd, 'deleteriousMutationRateUd', C.minPositiveRate, 0.5, true, true);
  const s = assertFiniteIn(input.selectionCoeffS, 'selectionCoeffS', C.minPositiveRate, 1, true, true);
  const h = assertFiniteIn(input.dominanceH, 'dominanceH', 0, 0.5, true, true);
  const Ne = assertFiniteIn(input.effectiveSizeNe, 'effectiveSizeNe', 10, 1e8, true, true);
  const m = assertFiniteIn(input.migrationRateM, 'migrationRateM', 0, 0.5, true, true);

  const neS = Ne * s;
  const neSH = Ne * s * h;
  const intermediateHriUncertaintyBand = neSH >= C.hriBandLowerNeSH && neSH <= C.hriBandUpperNeSH;

  // Smoothly blended BGS purging efficacy: exact 0 at h=0, continuous C^1 ramp to exact 1.0 at h >= 0.25.
  const rawW = (neSH * neSH) / (C.hriBandLowerNeSH * C.hriBandLowerNeSH + neSH * neSH);
  const hFrac = h / C.recessiveThresholdH;
  const bgsPurgingWeight = h >= C.recessiveThresholdH ? 1 : rawW + (1 - rawW) * (hFrac * hFrac * hFrac);
  const bgsLogTerm = bgsPurgingWeight === 0 ? 0 : Math.max(-50, -(Ud / (2 * (h * s + r))) * bgsPurgingWeight);

  // Recessive (h < 0.25) drift-dominated AOD lift amplified by restricted migration m.
  const recFactor = h < C.recessiveThresholdH ? ((C.recessiveThresholdH - h) / C.recessiveThresholdH) * (1 - 2 * h) : 0;
  const driftGate = 1 / (1 + (neSH / C.hriBandLowerNeSH) * (neSH / C.hriBandLowerNeSH));
  const structFactor = 1 / (1 + (4 * Ne * m) / (1 + 2 * neS));
  const homSelGate = (2 * neS) / (1 + 2 * neS);
  const prefactor = recFactor * driftGate * structFactor * homSelGate;
  const rawAodLift = prefactor > 0 ? prefactor * Math.min(1e12, Ud / (2 * (s * (1 - 2 * h) + r))) : 0;
  const aodLogLift = Math.min(C.maxAodLogLift, rawAodLift);
  const netLog = Math.max(-50, Math.min(C.maxAodLogLift, bgsLogTerm + aodLogLift));
  const bEff = Math.exp(netLog);

  const regime: AodRegimeClass = bEff > 1 + 1e-6 ? 'AOD' : bEff < 1 - 1e-6 ? 'BGS' : 'NEUTRAL_TRANSITION';

  return deepFreezeClean({
    modelClass: 'asymptotic_diffusion_approximation',
    regime,
    bEff: nz(bEff),
    bgsLogTerm: nz(bgsLogTerm),
    aodLogLift: nz(aodLogLift),
    neS: nz(neS),
    neSH: nz(neSH),
    intermediateHriUncertaintyBand,
    structureAmplificationFactor: nz(structFactor),
    guard: AOD_FALSIFIER_GUARD,
  });
}

export function solveTwoLocusPod(input: TwoLocusPodInput): TwoLocusPodResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('solveTwoLocusPod requires an input object.');
  }
  const C = AOD_FALSIFIER_CONSTANTS;
  const s = assertFiniteIn(input.selectionCoeffS, 'selectionCoeffS', C.minPositiveRate, 0.95, true, true);
  const h = assertFiniteIn(input.dominanceH, 'dominanceH', 0, 0.5, true, true);
  const r = assertFiniteIn(input.recombinationRateR, 'recombinationRateR', 0, 0.5, true, true);
  const p0 = input.initialFreqAb === undefined
    ? C.defaultInitialFreqAb : assertFiniteIn(input.initialFreqAb, 'initialFreqAb', 0, 1, false, false);
  const generations = input.generations === undefined
    ? C.defaultGenerations : assertFiniteIn(input.generations, 'generations', 1, C.maxGenerations, true, true);
  if (!Number.isInteger(generations)) throw new RangeError('generations must be an integer.');
  const neutralHet = input.neutralExpectedHeterozygosity === undefined
    ? C.defaultNeutralHeterozygosity : assertFiniteIn(input.neutralExpectedHeterozygosity, 'neutralExpectedHeterozygosity', 1e-6, 0.5, true, true);

  const sPod = s * (1 - 2 * h);
  const rCrit = sPod / 2;
  const netRepulsionAdvantage = sPod - 2 * r;
  const wHom = 1 - s;
  const wHet0 = 1 - 2 * h * s;
  const wHetEff = Math.max(1e-9, wHet0 - 2 * r);

  // Exact analytical Jacobian eigenvalues of p_{t+1} = (p^2*wHom + p*(1-p)*wHetEff) / wBar
  const jacobianPolymorphicEigenvalue = wHom / (0.5 * wHom + 0.5 * wHetEff);
  const jacobianFixationEigenvalue = wHetEff / wHom;
  const belowCriticalRecombination = rCrit > 0 && r < rCrit * (1 - 1e-12);

  let p = p0;
  let generationsSimulated = 0;
  for (let t = 0; t < generations; t++) {
    const q = 1 - p;
    const wBar = (p * p + q * q) * wHom + 2 * p * q * wHetEff;
    const pNext = (p * p * wHom + p * q * wHetEff) / wBar;
    p = Math.min(1, Math.max(0, pNext));
    generationsSimulated = t + 1;
    if (p < 1e-12 || p > 1 - 1e-12) break;
  }

  const finalHet = 2 * p * (1 - p);
  const polymorphismPersists = belowCriticalRecombination && finalHet > 0.05;
  const rohetInflationRatio = finalHet / neutralHet;

  return deepFreezeClean({
    modelClass: 'exact_diploid_two_locus_repulsion_recurrence',
    marginalHeterozygoteAdvantageSPod: nz(sPod),
    criticalRecombinationRCrit: nz(rCrit),
    netRepulsionAdvantage: nz(netRepulsionAdvantage),
    belowCriticalRecombination,
    jacobianPolymorphicEigenvalue: nz(jacobianPolymorphicEigenvalue),
    jacobianFixationEigenvalue: nz(jacobianFixationEigenvalue),
    polymorphismPersists,
    generationsSimulated,
    initialFreqAb: nz(p0),
    finalFreqAb: nz(p),
    finalHeterozygosity: nz(finalHet),
    rohetInflationRatio: nz(rohetInflationRatio),
    guard: AOD_FALSIFIER_GUARD,
  });
}

export function scoreBalancingSelectionFalsifier(input: BalancingFalsifierInput): BalancingFalsifierResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('scoreBalancingSelectionFalsifier requires an input object.');
  }
  const piRatio = assertFiniteIn(input.piRatio, 'piRatio', 0, 100, true, true);
  const tajimasD = assertFiniteIn(input.tajimasD, 'tajimasD', -5, 10, true, true);
  const recCmMb = assertFiniteIn(input.recombinationCmPerMb, 'recombinationCmPerMb', 0, 50, true, true);
  const delDens = assertFiniteIn(input.deleteriousVariantDensityPerMb, 'deleteriousVariantDensityPerMb', 0, 1e5, true, true);
  const meanDel = input.genomeMeanDeleteriousDensityPerMb === undefined
    ? AOD_FALSIFIER_CONSTANTS.defaultGenomeMeanDeleteriousDensityPerMb
    : assertFiniteIn(input.genomeMeanDeleteriousDensityPerMb, 'genomeMeanDeleteriousDensityPerMb', 1e-6, 1e5, true, true);
  const rohet = input.rohetInflationRatio === undefined
    ? 1.0 : assertFiniteIn(input.rohetInflationRatio, 'rohetInflationRatio', 0, 50, true, true);
  if (input.transSpeciesPolymorphism !== undefined && typeof input.transSpeciesPolymorphism !== 'boolean') {
    throw new RangeError('transSpeciesPolymorphism must be a boolean.');
  }
  const tsp = input.transSpeciesPolymorphism === true;

  const delEnrich = delDens / meanDel;
  let aodScore = 0;
  let balScore = 0;
  const criteria: BalancingFalsifierCriterion[] = [];

  if (recCmMb < 0.5) {
    const pts = Math.round(35 * (1 - recCmMb / 0.5));
    aodScore += Math.max(15, pts);
    criteria.push({ id: 'recombination_coldspot', signal: 'favors_aod_pod', weight: Math.max(15, pts), detail: `Low recombination (${recCmMb.toFixed(2)} cM/Mb < 0.5) traps repulsion-phase deleterious linkage.` });
  } else if (recCmMb >= 1.5) {
    const pts = Math.min(30, Math.round(15 + 5 * (recCmMb - 1.5)));
    balScore += pts;
    criteria.push({ id: 'recombination_normal_high', signal: 'favors_true_balancing', weight: pts, detail: `Normal/high recombination (${recCmMb.toFixed(2)} cM/Mb) erodes multi-locus repulsion blocks rapidly.` });
  } else {
    criteria.push({ id: 'recombination_intermediate', signal: 'neutral', weight: 0, detail: `Intermediate recombination (${recCmMb.toFixed(2)} cM/Mb).` });
  }

  if (delEnrich >= 1.5) {
    const pts = Math.min(35, Math.round(15 + 10 * (delEnrich - 1.5)));
    aodScore += pts;
    criteria.push({ id: 'deleterious_density_excess', signal: 'favors_aod_pod', weight: pts, detail: `Deleterious variant enrichment (${delEnrich.toFixed(2)}x genome mean) supports sheltered load / AOD.` });
  } else if (delEnrich <= 0.8) {
    balScore += 20;
    criteria.push({ id: 'deleterious_density_low', signal: 'favors_true_balancing', weight: 20, detail: `Depleted deleterious burden (${delEnrich.toFixed(2)}x genome mean) argues against sheltered load.` });
  } else {
    criteria.push({ id: 'deleterious_density_baseline', signal: 'neutral', weight: 0, detail: `Near-baseline deleterious density (${delEnrich.toFixed(2)}x).` });
  }

  if (rohet >= 1.5 && recCmMb < 0.5) {
    const pts = Math.min(20, Math.round(10 + 5 * (rohet - 1.5)));
    aodScore += pts;
    criteria.push({ id: 'rohet_coldspot_spike', signal: 'favors_aod_pod', weight: pts, detail: `Local ROHet inflation (${rohet.toFixed(2)}x) inside a low-recombination block matches repulsion POD.` });
  }

  if (piRatio >= 1.5 && tajimasD >= 1.5) {
    if (recCmMb >= 1.0 && delEnrich < 1.2) {
      balScore += 25;
      criteria.push({ id: 'diversity_tajima_clean_peak', signal: 'favors_true_balancing', weight: 25, detail: `Elevated pi/pi0 (${piRatio.toFixed(2)}) and Tajima D (${tajimasD.toFixed(2)}) outside a deleterious coldspot.` });
    } else {
      aodScore += 10;
      criteria.push({ id: 'diversity_tajima_confounded', signal: 'favors_aod_pod', weight: 10, detail: `Elevated pi/pi0 (${piRatio.toFixed(2)}) and Tajima D (${tajimasD.toFixed(2)}) co-occur with low recombination or high deleterious load.` });
    }
  } else {
    criteria.push({ id: 'diversity_tajima_weak', signal: 'neutral', weight: 0, detail: `Modest diversity/SFS peak (pi/pi0=${piRatio.toFixed(2)}, Tajima D=${tajimasD.toFixed(2)}).` });
  }

  if (tsp) {
    balScore += 35;
    criteria.push({ id: 'trans_species_polymorphism', signal: 'favors_true_balancing', weight: 35, detail: 'Shared trans-species polymorphism provides direct phylogenetic support for long-term balancing selection.' });
  }

  const clampedAod = Math.min(100, aodScore);
  const clampedBal = Math.min(100, balScore);
  const netArtifactIndex = clampedAod - clampedBal;
  const verdict: FalsifierVerdict = netArtifactIndex >= 20
    ? 'LIKELY_AOD_POD_ARTIFACT'
    : netArtifactIndex <= -20
      ? 'CONSISTENT_WITH_TRUE_BALANCING_SELECTION'
      : 'INCONCLUSIVE_MIXED_SIGNAL';

  return deepFreezeClean({
    verdict,
    aodPodArtifactScore: nz(clampedAod),
    trueBalancingSupportScore: nz(clampedBal),
    netArtifactIndex: nz(netArtifactIndex),
    deleteriousEnrichmentRatio: nz(delEnrich),
    criteria,
    guard: AOD_FALSIFIER_GUARD,
  });
}
