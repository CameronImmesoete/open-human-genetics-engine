/**
 * Pure synchronous zero-dependency ES2022 Ancient Metagenomic Post-Mapping Authentication
 * & Reference-Divergence Damage Subtraction (`./adna-metagenomic-auth`).
 *
 * Combines Bamdam post-mapping LCA k-mer duplicity and `expm1`-stabilized Lander-Waterman
 * breadth uniformity (De Sanctis et al. 2025) with ANI reference-divergence background
 * subtraction for terminal 5' C->T and 3' G->A deamination (Guinet et al. 2026).
 */
import type { CitationRecord } from './types.js';

export type AuthVerdict = 'PASS' | 'WARN' | 'FAIL';
export type BreadthVerdict = AuthVerdict | 'INSUFFICIENT_DATA';
export type UdgTreatment = 'none' | 'half' | 'full';

export interface BamdamDuplicityInput {
  readonly totalKmers: number; readonly uniqueKmers: number; readonly readCount: number;
  readonly meanReadLengthBp: number; readonly kmerSize?: number;
  readonly duplicityWarnThreshold?: number; readonly duplicityFailThreshold?: number;
}
export interface BamdamDuplicityResult {
  readonly totalKmers: number; readonly uniqueKmers: number; readonly readCount: number;
  readonly meanReadLengthBp: number; readonly kmerSize: number; readonly duplicity: number;
  readonly uniqueKmerFraction: number; readonly expectedKmersPerRead: number;
  readonly effectiveIndependentReads: number; readonly stackingRatio: number;
  readonly verdict: AuthVerdict; readonly guard: typeof ADNA_METAGENOMIC_AUTH_GUARD;
}
export interface LanderWatermanBreadthInput {
  readonly genomeLengthBp: number; readonly alignedBasesBp: number;
  readonly coveredBasesBp?: number; readonly observedBreadth?: number;
  readonly uniformityPassMin?: number; readonly uniformityWarnMin?: number;
}
export interface LanderWatermanBreadthResult {
  readonly genomeLengthBp: number; readonly alignedBasesBp: number; readonly depthLambda: number;
  readonly observedBreadth: number; readonly expectedBreadth: number;
  readonly expectedCoveredBasesBp: number; readonly breadthRatio: number;
  readonly impliedUniformDepth: number; readonly effectiveUniformity: number;
  readonly verdict: BreadthVerdict; readonly guard: typeof ADNA_METAGENOMIC_AUTH_GUARD;
}
export interface TerminalMismatchCount { readonly mismatches: number; readonly totalC: number; }
export interface TerminalGCount { readonly mismatches: number; readonly totalG: number; }
export interface DivergenceDamageInput {
  readonly aniPercent: number; readonly terminal5pCT: TerminalMismatchCount; readonly terminal3pGA: TerminalGCount;
  readonly interiorCT?: TerminalMismatchCount; readonly interiorGA?: TerminalGCount;
  readonly tiTvRatioKappa?: number; readonly udgTreatment?: UdgTreatment;
  readonly minExcessDamage?: number; readonly minZScore?: number;
}
export interface WilsonInterval { readonly lower: number; readonly upper: number; }
export interface DivergenceDamageResult {
  readonly aniPercent: number; readonly sequenceDivergence: number; readonly tiTvRatioKappa: number;
  readonly udgTreatment: UdgTreatment; readonly aniExpectedTransitionBackground: number;
  readonly observed5pCT: number; readonly observed3pGA: number;
  readonly background5p: number; readonly background3p: number;
  readonly signedExcess5p: number; readonly signedExcess3p: number;
  readonly netExcess5p: number; readonly netExcess3p: number;
  readonly zScore5p: number; readonly zScore3p: number;
  readonly wilson95_5p: WilsonInterval; readonly wilson95_3p: WilsonInterval;
  readonly minExcessDamageUsed: number; readonly minZScoreUsed: number;
  readonly end5pAuthentic: boolean; readonly end3pAuthentic: boolean;
  readonly divergenceConfounded: boolean; readonly verdict: AuthVerdict;
  readonly guard: typeof ADNA_METAGENOMIC_AUTH_GUARD;
}
export interface AuthenticateMetagenomicTaxonInput {
  readonly taxonLabel?: string; readonly duplicity: BamdamDuplicityInput;
  readonly breadth: LanderWatermanBreadthInput; readonly damage: DivergenceDamageInput;
}
export interface AuthenticateMetagenomicTaxonResult {
  readonly taxonLabel: string; readonly duplicity: BamdamDuplicityResult;
  readonly breadth: LanderWatermanBreadthResult; readonly damage: DivergenceDamageResult;
  readonly overallVerdict: AuthVerdict; readonly reasons: readonly string[];
  readonly guard: typeof ADNA_METAGENOMIC_AUTH_GUARD;
}

export const ADNA_METAGENOMIC_AUTH_GUARD = Object.freeze({
  moduleId: 'studio-45-w2-ohge-ohge-bamdam-divergence-adna-qc',
  clinicalDiagnostic: false,
  noG25Fabrication: true,
  cleanRoomApache20: true,
  postMappingAuthenticationOnly: true,
});

export const ADNA_METAGENOMIC_AUTH_CONSTANTS = Object.freeze({
  defaultKmerSize: 29, minKmerSize: 11, maxKmerSize: 63,
  defaultDuplicityWarn: 2.5, defaultDuplicityFail: 5.0,
  defaultUniformityPassMin: 0.75, defaultUniformityWarnMin: 0.40,
  minAniPercent: 70, maxAniPercent: 100, highDivergenceWarnAni: 80,
  defaultTiTvKappa: 2.0, minTiTvKappa: 0.5, maxTiTvKappa: 20.0,
  defaultMinZScore: 2.5, wilsonZ95: 1.959963984540054,
  defaultMinExcessByUdg: Object.freeze({ none: 0.05, half: 0.02, full: 0.005 } as const),
});

export const ADNA_METAGENOMIC_AUTH_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  deSanctis2025: Object.freeze({
    id: 'deSanctis2025',
    authors: 'De Sanctis B, Mirchandani C, Dong H, Macleod R, Corbett-Detig R, Wang Y',
    year: 2025,
    title: 'Bamdam: a post-mapping authentication toolkit for ancient metagenomics',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-025-03879-x',
    url: 'https://doi.org/10.1186/s13059-025-03879-x',
  }),
  guinet2026: Object.freeze({
    id: 'guinet2026',
    authors: 'Guinet B, Sharif B, van der Valk T',
    year: 2026,
    title: 'The impact of reference genome divergence on ancient DNA damage detection in metagenomic contexts',
    journal: 'mSystems',
    doi: '10.1128/msystems.00951-26',
    url: 'https://doi.org/10.1128/msystems.00951-26',
  }),
});

const CTRL_RE = /[\u0000-\u001f\u007f]/;
const VALID_UDG: ReadonlySet<string> = new Set(['none', 'half', 'full']);
const z0 = (x: number): number => (x === 0 ? 0 : x);

function assertPlainObject(val: unknown, label: string): Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) throw new RangeError(`${label} must be a plain object.`);
  return val as Record<string, unknown>;
}
function assertFinite(val: unknown, label: string, min: number, max: number, minInclusive = true, maxInclusive = true): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) throw new RangeError(`${label} must be a finite number.`);
  if ((minInclusive ? val < min : val <= min) || (maxInclusive ? val > max : val >= max)) {
    throw new RangeError(`${label} (${val}) out of bounds [${min}, ${max}].`);
  }
  return z0(val);
}
function assertSafeInt(val: unknown, label: string, min: number, max: number): number {
  const n = assertFinite(val, label, min, max);
  if (!Number.isSafeInteger(n)) throw new RangeError(`${label} must be a safe integer.`);
  return n;
}
function assertCountPair(raw: unknown, label: string, totalKey: 'totalC' | 'totalG'): { mismatches: number; total: number } {
  const obj = assertPlainObject(raw, label);
  const total = assertSafeInt(obj[totalKey], `${label}.${totalKey}`, 1, 1e9);
  const mismatches = assertSafeInt(obj.mismatches, `${label}.mismatches`, 0, total);
  return { mismatches, total };
}

function wilson95(k: number, n: number): WilsonInterval {
  const z = ADNA_METAGENOMIC_AUTH_CONSTANTS.wilsonZ95, z2 = z * z, p = k / n, denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return Object.freeze({ lower: z0(Math.max(0, center - half)), upper: z0(Math.min(1, center + half)) });
}

function computeExcessZScore(mTerm: number, nTerm: number, bAni: number, interior?: { mismatches: number; total: number }): number {
  const pTerm = mTerm / nTerm;
  if (interior && interior.mismatches / interior.total >= bAni) {
    const pInt = interior.mismatches / interior.total;
    const diff = pTerm - pInt;
    const pPool = (mTerm + interior.mismatches) / (nTerm + interior.total);
    const se = Math.sqrt(pPool * (1 - pPool) * (1 / nTerm + 1 / interior.total));
    if (se > 0) return z0(diff / se);
    return diff === 0 ? 0 : (diff > 0 ? 50 : -50);
  }
  const diff = pTerm - bAni;
  const varBase = Math.max(bAni * (1 - bAni), pTerm * (1 - pTerm));
  const se = varBase > 0
    ? Math.sqrt(varBase / nTerm)
    : Math.sqrt(((mTerm + 0.5) * (nTerm - mTerm + 0.5)) / ((nTerm + 1) * (nTerm + 1) * (nTerm + 1)));
  return z0(diff / se);
}

/** Scores Bamdam post-mapping LCA k-mer duplicity (total/unique >= 1.0) to detect conserved-region stacking. */
export function scoreBamdamKmerDuplicity(input: BamdamDuplicityInput): BamdamDuplicityResult {
  const raw = assertPlainObject(input, 'duplicity');
  const totalKmers = assertSafeInt(raw.totalKmers, 'totalKmers', 1, 1e12);
  const uniqueKmers = assertSafeInt(raw.uniqueKmers, 'uniqueKmers', 1, totalKmers);
  const readCount = assertSafeInt(raw.readCount, 'readCount', 1, 1e9);
  const meanReadLengthBp = assertFinite(raw.meanReadLengthBp, 'meanReadLengthBp', 15, 10_000);
  const kmerSize = raw.kmerSize === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultKmerSize
    : assertSafeInt(raw.kmerSize, 'kmerSize', ADNA_METAGENOMIC_AUTH_CONSTANTS.minKmerSize, ADNA_METAGENOMIC_AUTH_CONSTANTS.maxKmerSize);
  if (kmerSize > meanReadLengthBp) throw new RangeError(`kmerSize (${kmerSize}) cannot exceed meanReadLengthBp (${meanReadLengthBp}).`);
  const warnThr = raw.duplicityWarnThreshold === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultDuplicityWarn
    : assertFinite(raw.duplicityWarnThreshold, 'duplicityWarnThreshold', 1.0, 1e6);
  const failThr = raw.duplicityFailThreshold === undefined
    ? Math.max(ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultDuplicityFail, warnThr + 0.5)
    : assertFinite(raw.duplicityFailThreshold, 'duplicityFailThreshold', warnThr, 1e6, false, true);

  const duplicity = z0(totalKmers / uniqueKmers);
  const uniqueKmerFraction = z0(uniqueKmers / totalKmers);
  const expectedKmersPerRead = z0(meanReadLengthBp - kmerSize + 1);
  const effectiveIndependentReads = z0(uniqueKmers / expectedKmersPerRead);
  const stackingRatio = z0(readCount / Math.max(1e-12, effectiveIndependentReads));
  const verdict: AuthVerdict = duplicity <= warnThr ? 'PASS' : duplicity <= failThr ? 'WARN' : 'FAIL';

  return Object.freeze({
    totalKmers, uniqueKmers, readCount, meanReadLengthBp, kmerSize, duplicity, uniqueKmerFraction,
    expectedKmersPerRead, effectiveIndependentReads, stackingRatio, verdict, guard: ADNA_METAGENOMIC_AUTH_GUARD,
  });
}

/** Scores expm1-stabilized Lander-Waterman expected vs observed breadth uniformity across a reference genome. */
export function scoreLanderWatermanBreadth(input: LanderWatermanBreadthInput): LanderWatermanBreadthResult {
  const raw = assertPlainObject(input, 'breadth');
  const genomeLengthBp = assertSafeInt(raw.genomeLengthBp, 'genomeLengthBp', 100, 1e11);
  const alignedBasesBp = assertFinite(raw.alignedBasesBp, 'alignedBasesBp', 0, 1e14);
  const hasCovered = raw.coveredBasesBp !== undefined;
  const hasObserved = raw.observedBreadth !== undefined;
  if (hasCovered === hasObserved) throw new RangeError('Provide exactly one of coveredBasesBp or observedBreadth.');
  let observedBreadth: number;
  if (hasCovered) {
    const cov = assertFinite(raw.coveredBasesBp, 'coveredBasesBp', 0, genomeLengthBp);
    if (cov > alignedBasesBp + 1e-6) throw new RangeError(`coveredBasesBp (${cov}) cannot exceed alignedBasesBp (${alignedBasesBp}).`);
    observedBreadth = z0(cov / genomeLengthBp);
  } else {
    observedBreadth = assertFinite(raw.observedBreadth, 'observedBreadth', 0, 1);
    if (observedBreadth * genomeLengthBp > alignedBasesBp + 1e-6) {
      throw new RangeError('observedBreadth * genomeLengthBp cannot exceed alignedBasesBp.');
    }
  }
  const warnMin = raw.uniformityWarnMin === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultUniformityWarnMin
    : assertFinite(raw.uniformityWarnMin, 'uniformityWarnMin', 0, 1, false, false);
  const passMin = raw.uniformityPassMin === undefined
    ? Math.min(1, Math.max(ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultUniformityPassMin, warnMin + 0.05))
    : assertFinite(raw.uniformityPassMin, 'uniformityPassMin', warnMin, 1, false, true);

  const depthLambda = z0(alignedBasesBp / genomeLengthBp);
  const expectedBreadth = depthLambda === 0 ? 0 : z0(-Math.expm1(-depthLambda));
  const expectedCoveredBasesBp = z0(genomeLengthBp * expectedBreadth);
  const breadthRatio = expectedBreadth > 0 ? z0(observedBreadth / expectedBreadth) : (observedBreadth === 0 ? 1 : 0);
  const impliedUniformDepth = observedBreadth === 0 ? 0 : observedBreadth < 1 ? z0(-Math.log1p(-observedBreadth)) : depthLambda;
  const effectiveUniformity = depthLambda > 0 ? z0(Math.min(1, impliedUniformDepth / depthLambda)) : 1;
  const verdict: BreadthVerdict = depthLambda === 0
    ? 'INSUFFICIENT_DATA'
    : breadthRatio >= passMin ? 'PASS' : breadthRatio >= warnMin ? 'WARN' : 'FAIL';

  return Object.freeze({
    genomeLengthBp, alignedBasesBp, depthLambda, observedBreadth, expectedBreadth,
    expectedCoveredBasesBp, breadthRatio, impliedUniformDepth, effectiveUniformity,
    verdict, guard: ADNA_METAGENOMIC_AUTH_GUARD,
  });
}

/** Authenticates terminal 5' C->T and 3' G->A damage after subtracting ANI reference-divergence and interior baselines. */
export function authenticateDivergenceAdjustedDamage(input: DivergenceDamageInput): DivergenceDamageResult {
  const raw = assertPlainObject(input, 'damage');
  const aniPercent = assertFinite(raw.aniPercent, 'aniPercent', ADNA_METAGENOMIC_AUTH_CONSTANTS.minAniPercent, ADNA_METAGENOMIC_AUTH_CONSTANTS.maxAniPercent);
  const t5 = assertCountPair(raw.terminal5pCT, 'terminal5pCT', 'totalC');
  const t3 = assertCountPair(raw.terminal3pGA, 'terminal3pGA', 'totalG');
  const i5 = raw.interiorCT !== undefined ? assertCountPair(raw.interiorCT, 'interiorCT', 'totalC') : undefined;
  const i3 = raw.interiorGA !== undefined ? assertCountPair(raw.interiorGA, 'interiorGA', 'totalG') : undefined;
  const tiTvRatioKappa = raw.tiTvRatioKappa === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultTiTvKappa
    : assertFinite(raw.tiTvRatioKappa, 'tiTvRatioKappa', ADNA_METAGENOMIC_AUTH_CONSTANTS.minTiTvKappa, ADNA_METAGENOMIC_AUTH_CONSTANTS.maxTiTvKappa);
  const udgTreatment = (raw.udgTreatment === undefined ? 'none' : raw.udgTreatment) as UdgTreatment;
  if (typeof udgTreatment !== 'string' || !VALID_UDG.has(udgTreatment)) throw new RangeError('udgTreatment must be "none", "half", or "full".');
  const minExcessDamageUsed = raw.minExcessDamage === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultMinExcessByUdg[udgTreatment]
    : assertFinite(raw.minExcessDamage, 'minExcessDamage', 0, 0.5, false, true);
  const minZScoreUsed = raw.minZScore === undefined
    ? ADNA_METAGENOMIC_AUTH_CONSTANTS.defaultMinZScore
    : assertFinite(raw.minZScore, 'minZScore', 1.0, 10.0);

  const sequenceDivergence = z0((100 - aniPercent) / 100);
  const aniExpectedTransitionBackground = z0(sequenceDivergence * (tiTvRatioKappa / (tiTvRatioKappa + 2)));
  const observed5pCT = z0(t5.mismatches / t5.total);
  const observed3pGA = z0(t3.mismatches / t3.total);
  const background5p = z0(i5 ? Math.max(aniExpectedTransitionBackground, i5.mismatches / i5.total) : aniExpectedTransitionBackground);
  const background3p = z0(i3 ? Math.max(aniExpectedTransitionBackground, i3.mismatches / i3.total) : aniExpectedTransitionBackground);
  const signedExcess5p = z0(observed5pCT - background5p);
  const signedExcess3p = z0(observed3pGA - background3p);
  const netExcess5p = background5p < 1 ? z0(Math.max(0, signedExcess5p / (1 - background5p))) : 0;
  const netExcess3p = background3p < 1 ? z0(Math.max(0, signedExcess3p / (1 - background3p))) : 0;
  const zScore5p = computeExcessZScore(t5.mismatches, t5.total, aniExpectedTransitionBackground, i5);
  const zScore3p = computeExcessZScore(t3.mismatches, t3.total, aniExpectedTransitionBackground, i3);
  const end5pAuthentic = netExcess5p >= minExcessDamageUsed && zScore5p >= minZScoreUsed;
  const end3pAuthentic = netExcess3p >= minExcessDamageUsed && zScore3p >= minZScoreUsed;
  const aniErases5p = observed5pCT >= minExcessDamageUsed && ((observed5pCT - aniExpectedTransitionBackground) / Math.max(1e-12, 1 - aniExpectedTransitionBackground)) < minExcessDamageUsed;
  const aniErases3p = observed3pGA >= minExcessDamageUsed && ((observed3pGA - aniExpectedTransitionBackground) / Math.max(1e-12, 1 - aniExpectedTransitionBackground)) < minExcessDamageUsed;
  const divergenceConfounded = !end5pAuthentic && !end3pAuthentic && aniExpectedTransitionBackground > 0 && (aniErases5p || aniErases3p);
  const verdict: AuthVerdict = udgTreatment !== 'full' && aniPercent >= ADNA_METAGENOMIC_AUTH_CONSTANTS.highDivergenceWarnAni && end5pAuthentic && end3pAuthentic
    ? 'PASS'
    : (end5pAuthentic || end3pAuthentic) ? 'WARN' : 'FAIL';

  return Object.freeze({
    aniPercent, sequenceDivergence, tiTvRatioKappa, udgTreatment, aniExpectedTransitionBackground,
    observed5pCT, observed3pGA, background5p, background3p, signedExcess5p, signedExcess3p,
    netExcess5p, netExcess3p, zScore5p, zScore3p,
    wilson95_5p: wilson95(t5.mismatches, t5.total), wilson95_3p: wilson95(t3.mismatches, t3.total),
    minExcessDamageUsed, minZScoreUsed, end5pAuthentic, end3pAuthentic, divergenceConfounded,
    verdict, guard: ADNA_METAGENOMIC_AUTH_GUARD,
  });
}

/** Integrated fail-closed post-mapping authentication across LCA k-mer duplicity, breadth uniformity, and ANI-adjusted damage. */
export function authenticateMetagenomicTaxon(input: AuthenticateMetagenomicTaxonInput): AuthenticateMetagenomicTaxonResult {
  const raw = assertPlainObject(input, 'authenticateMetagenomicTaxon');
  let taxonLabel = 'unspecified_taxon';
  if (raw.taxonLabel !== undefined) {
    if (typeof raw.taxonLabel !== 'string' || raw.taxonLabel.trim().length === 0 || raw.taxonLabel.length > 256 || CTRL_RE.test(raw.taxonLabel)) {
      throw new RangeError('taxonLabel must be a safe non-empty string (1..256 chars).');
    }
    taxonLabel = raw.taxonLabel.trim();
  }
  const duplicity = scoreBamdamKmerDuplicity(raw.duplicity as BamdamDuplicityInput);
  const breadth = scoreLanderWatermanBreadth(raw.breadth as LanderWatermanBreadthInput);
  const damage = authenticateDivergenceAdjustedDamage(raw.damage as DivergenceDamageInput);

  const reasons: string[] = [];
  if (duplicity.verdict !== 'PASS') reasons.push(`K-mer duplicity ${duplicity.verdict} (${duplicity.duplicity.toFixed(2)}x).`);
  if (breadth.verdict !== 'PASS') reasons.push(`Lander-Waterman breadth uniformity ${breadth.verdict} (ratio=${breadth.breadthRatio.toFixed(3)}).`);
  if (damage.verdict !== 'PASS') {
    reasons.push(damage.divergenceConfounded
      ? `Terminal damage FAIL: confounded by reference divergence (ANI=${damage.aniPercent.toFixed(1)}%, b_ANI=${damage.aniExpectedTransitionBackground.toFixed(4)}).`
      : `Divergence-adjusted terminal damage ${damage.verdict} (net5p=${damage.netExcess5p.toFixed(4)}, net3p=${damage.netExcess3p.toFixed(4)}).`);
  }
  const overallVerdict: AuthVerdict = duplicity.verdict === 'FAIL' || breadth.verdict === 'FAIL' || damage.verdict === 'FAIL'
    ? 'FAIL'
    : (duplicity.verdict === 'PASS' && breadth.verdict === 'PASS' && damage.verdict === 'PASS') ? 'PASS' : 'WARN';

  return Object.freeze({
    taxonLabel, duplicity, breadth, damage, overallVerdict,
    reasons: Object.freeze(reasons), guard: ADNA_METAGENOMIC_AUTH_GUARD,
  });
}
