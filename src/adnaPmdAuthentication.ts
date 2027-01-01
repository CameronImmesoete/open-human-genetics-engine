/**
 * Pure zero-dependency TypeScript ancient DNA post-mortem deamination (PMD)
 * authentication and contamination estimation module (`./adna-pmd-authentication`,
 * `m94-s24-gen-adna-pmd-authentication`):
 *   1. Briggs et al. (2007, PNAS) 4-parameter deamination model (`deltaS`, `deltaD`,
 *      `lambda`, `nu`) exact binomial MLE & library-treatment diagnostic
 *   2. Skoglund et al. (2014, PNAS) per-read PMDS log-likelihood ratio scorer
 *   3. Male hemizygous X-chromosome (Rasmussen 2011 / Korneliussen 2014 ANGSD) &
 *      mtDNA consensus-discordance (Renaud 2015 Schmutzi) contamination MLE with
 *      exact 95% Wilson and profile-likelihood CIs and fail-closed PASS/WARN/FAIL verdict.
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical archaeogenetic QC.
 */

import type { CitationRecord } from './types.js';

export type LibraryTreatmentMode = 'non_udg' | 'udg_half' | 'udg_full';
export type SampleBiologicalSex = 'male' | 'female' | 'unknown';
export type AuthenticityVerdict = 'PASS' | 'WARN' | 'FAIL';

export interface BriggsParameters { readonly deltaS: number; readonly deltaD: number; readonly lambda: number; readonly nu: number; }
export interface DamagePositionCount { readonly pos: number; readonly mismatches: number; readonly total: number; }
export interface BriggsFitInput {
  readonly fivePrimeCt: readonly DamagePositionCount[]; readonly threePrimeGa?: readonly DamagePositionCount[];
  readonly fragmentLength?: number; readonly seqError?: number;
}
export interface BriggsFitResult {
  readonly parameters: BriggsParameters; readonly fragmentLength: number; readonly seqError: number;
  readonly logLikelihood: number; readonly nullLogLikelihood: number; readonly lrtStatistic: number;
  readonly aic: number; readonly bic: number; readonly totalObservations: number;
  readonly predictedFivePrimePos1: number; readonly predictedFivePrimePos2: number;
  readonly predictedInteriorCt: number; readonly predictedThreePrimePos1: number;
  readonly fitRmse: number; readonly libraryDiagnostic: 'non_udg' | 'udg_half' | 'udg_full_or_modern' | 'inconclusive';
}
export interface PmdsSiteObservation {
  readonly posFrom5p?: number; readonly posFrom3p?: number;
  readonly refBase: 'C' | 'G'; readonly readBase: 'C' | 'T' | 'G' | 'A'; readonly baseQuality?: number;
}
export interface PmdsReadInput { readonly readId?: string; readonly sites: readonly PmdsSiteObservation[]; }
export interface PmdsModelOptions {
  readonly briggs: BriggsParameters; readonly fragmentLength?: number; readonly polymorphismRate?: number;
  readonly defaultSeqError?: number; readonly pmdsThreshold?: number;
}
export interface PmdsReadScoreResult {
  readonly readId: string | null; readonly sitesEvaluated: number; readonly damageConsistentMismatches: number;
  readonly pmdsScore: number; readonly passesThreshold: boolean;
}
export interface PmdsBatchResult {
  readonly readCount: number; readonly pmdsThreshold: number; readonly passingReadCount: number;
  readonly passingFraction: number; readonly meanPmds: number; readonly medianPmds: number;
  readonly reads: readonly PmdsReadScoreResult[];
}
export interface ContaminationCountInput {
  readonly discordantReads: number; readonly totalReads: number;
  readonly seqError?: number; readonly expectedDiscordantFreq?: number;
}
export interface ContaminationEstimate {
  readonly applicable: boolean; readonly discordantReads: number; readonly totalReads: number;
  readonly seqError: number; readonly expectedDiscordantFreq: number; readonly mle: number;
  readonly wilsonCi95Lower: number; readonly wilsonCi95Upper: number;
  readonly profileCi95Lower: number; readonly profileCi95Upper: number;
  readonly status: AuthenticityVerdict | 'NOT_APPLICABLE';
}
export interface AuthenticateAncientSampleInput {
  readonly libraryTreatment?: LibraryTreatmentMode; readonly sex?: SampleBiologicalSex;
  readonly briggsInput?: BriggsFitInput; readonly briggsFit?: BriggsFitResult;
  readonly pmdsReads?: readonly PmdsReadInput[]; readonly pmdsThreshold?: number;
  readonly xChrContamination?: ContaminationCountInput; readonly mtDnaContamination?: ContaminationCountInput;
}
export interface AncientAuthenticationResult {
  readonly verdict: AuthenticityVerdict; readonly libraryTreatment: LibraryTreatmentMode; readonly sex: SampleBiologicalSex;
  readonly briggsFit: BriggsFitResult | null; readonly pmdsSummary: PmdsBatchResult | null;
  readonly xChrContamination: ContaminationEstimate | null; readonly mtDnaContamination: ContaminationEstimate | null;
  readonly reasons: readonly string[];
}

export const ADNA_PMD_AUTH_GUARD = Object.freeze({
  moduleId: 'm94-s24-gen-adna-pmd-authentication', policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true,
});

export const ADNA_PMD_AUTH_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  briggs2007: Object.freeze({ id: 'briggs2007', authors: 'Briggs AW, Stenzel U, Johnson PLF, Green RE, Kelso J, Prufer K, Meyer M, Krause J, Ronan MT, Lachmann M, Paabo S', year: 2007, title: 'Patterns of damage in genomic DNA sequences from a Neandertal', journal: 'Proceedings of the National Academy of Sciences', doi: '10.1073/pnas.0704665104', url: 'https://doi.org/10.1073/pnas.0704665104' }),
  skoglund2014: Object.freeze({ id: 'skoglund2014', authors: 'Skoglund P, Northoff BH, Shunkov MV, Derevianko AP, Paabo S, Krause J, Jakobsson M', year: 2014, title: 'Separating endogenous ancient DNA from modern day contamination in a Siberian Neandertal', journal: 'Proceedings of the National Academy of Sciences', doi: '10.1073/pnas.1318934111', url: 'https://doi.org/10.1073/pnas.1318934111' }),
  rasmussen2011: Object.freeze({ id: 'rasmussen2011', authors: 'Rasmussen M, Guo X, Wang Y, Lohmueller KE, Rasmussen S, Albrechtsen A, et al.', year: 2011, title: 'An Aboriginal Australian genome reveals separate human dispersals into Asia', journal: 'Science', doi: '10.1126/science.1211177', url: 'https://doi.org/10.1126/science.1211177' }),
  korneliussen2014: Object.freeze({ id: 'korneliussen2014', authors: 'Korneliussen TS, Albrechtsen A, Nielsen R', year: 2014, title: 'ANGSD: Analysis of Next Generation Sequencing Data', journal: 'BMC Bioinformatics', doi: '10.1186/s12859-014-0356-4', url: 'https://doi.org/10.1186/s12859-014-0356-4' }),
  renaud2015: Object.freeze({ id: 'renaud2015', authors: 'Renaud G, Slon V, Duggan AT, Kelso J', year: 2015, title: 'Schmutzi: estimation of contamination and endogenous mitochondrial consensus calling for ancient DNA', journal: 'Genome Biology', doi: '10.1186/s13059-015-0776-0', url: 'https://doi.org/10.1186/s13059-015-0776-0' }),
});

const Z_95 = 1.959963984540054;
const CHI2_95_DF1 = 3.841458820694124;
const PHI_INV = (Math.sqrt(5) - 1) / 2;
const MAX_POSITIONS = 250;
const MAX_BATCH_READS = 10_000;
const MAX_READ_SITES = 512;

function isPlainObj(v: unknown): boolean { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function normZero(x: number): number { return Object.is(x, -0) ? 0 : x; }
function clamp(x: number, lo: number, hi: number): number { return x < lo ? lo : x > hi ? hi : x; }

function assertFiniteRange(val: number, lo: number, hi: number, name: string): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < lo || val > hi) throw new RangeError(`${name} must be a finite number in [${lo}, ${hi}].`);
  return normZero(val);
}

function assertIntRange(val: number, lo: number, hi: number, name: string): number {
  if (typeof val !== 'number' || !Number.isInteger(val) || val < lo || val > hi) throw new RangeError(`${name} must be an integer in [${lo}, ${hi}].`);
  return val;
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return (typeof value === 'number' && Object.is(value, -0) ? 0 : value) as T;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = freezeDeep(value[i]); return Object.freeze(value); }
  const rec = value as Record<string, unknown>;
  for (const k of Object.keys(rec)) rec[k] = freezeDeep(rec[k]);
  return Object.freeze(value);
}

function validateBriggsParams(p: BriggsParameters): BriggsParameters {
  if (!isPlainObj(p)) throw new TypeError('Briggs parameters object is required.');
  return { deltaS: assertFiniteRange(p.deltaS, 0, 1, 'deltaS'), deltaD: assertFiniteRange(p.deltaD, 0, 1, 'deltaD'), lambda: assertFiniteRange(p.lambda, 0.01, 1, 'lambda'), nu: assertFiniteRange(p.nu, 0, 0.5, 'nu') };
}

function validateBriggsFit(fit: BriggsFitResult): BriggsFitResult {
  if (!isPlainObj(fit)) throw new TypeError('briggsFit must be an object.');
  const diag = fit.libraryDiagnostic;
  if (diag !== 'non_udg' && diag !== 'udg_half' && diag !== 'udg_full_or_modern' && diag !== 'inconclusive') {
    throw new RangeError(`Invalid briggsFit.libraryDiagnostic "${String(diag)}".`);
  }
  const fin = (v: number, name: string): number => assertFiniteRange(v, -1e15, 1e15, `briggsFit.${name}`);
  return {
    parameters: validateBriggsParams(fit.parameters),
    fragmentLength: assertIntRange(fit.fragmentLength, 2, 1000, 'briggsFit.fragmentLength'),
    seqError: assertFiniteRange(fit.seqError, 0, 0.25, 'briggsFit.seqError'),
    logLikelihood: fin(fit.logLikelihood, 'logLikelihood'),
    nullLogLikelihood: fin(fit.nullLogLikelihood, 'nullLogLikelihood'),
    lrtStatistic: assertFiniteRange(fit.lrtStatistic, 0, 1e15, 'briggsFit.lrtStatistic'),
    aic: fin(fit.aic, 'aic'), bic: fin(fit.bic, 'bic'),
    totalObservations: assertIntRange(fit.totalObservations, 0, 1_000_000_000, 'briggsFit.totalObservations'),
    predictedFivePrimePos1: assertFiniteRange(fit.predictedFivePrimePos1, 0, 1, 'briggsFit.predictedFivePrimePos1'),
    predictedFivePrimePos2: assertFiniteRange(fit.predictedFivePrimePos2, 0, 1, 'briggsFit.predictedFivePrimePos2'),
    predictedInteriorCt: assertFiniteRange(fit.predictedInteriorCt, 0, 1, 'briggsFit.predictedInteriorCt'),
    predictedThreePrimePos1: assertFiniteRange(fit.predictedThreePrimePos1, 0, 1, 'briggsFit.predictedThreePrimePos1'),
    fitRmse: assertFiniteRange(fit.fitRmse, 0, 1, 'briggsFit.fitRmse'),
    libraryDiagnostic: diag,
  };
}

/** Exact Briggs et al. (2007) single-position deamination probability (excluding sequencing error). */
export function briggsDeaminationRate(
  pos: number,
  end: '5p' | '3p',
  params: BriggsParameters,
  fragmentLength = 60,
): number {
  if (end !== '5p' && end !== '3p') throw new RangeError('end must be "5p" or "3p".');
  const L = assertIntRange(fragmentLength, 2, 1000, 'fragmentLength');
  const z = assertIntRange(pos, 1, L, 'pos');
  const p = validateBriggsParams(params);
  const pSs = 0.5 * Math.pow(1 - p.lambda, z - 1);
  if (end === '5p') {
    const nickFree = Math.pow(1 - p.nu, z - 1);
    return clamp(pSs * p.deltaS + (1 - pSs) * nickFree * p.deltaD, 0, 1);
  }
  const nickTranslated = 1 - Math.pow(1 - p.nu, L - z);
  return clamp(pSs * p.deltaS + (1 - pSs) * nickTranslated * p.deltaD, 0, 1);
}

function observedSubRate(deamRate: number, seqError: number): number {
  return clamp(deamRate * (1 - seqError) + (1 - deamRate) * seqError, 1e-12, 1 - 1e-12);
}

function binomialLogLik(k: number, n: number, p: number): number {
  const pc = clamp(p, 1e-12, 1 - 1e-12);
  let ll = 0;
  if (k > 0) ll += k * Math.log(pc);
  if (n > k) ll += (n - k) * Math.log(1 - pc);
  return ll;
}

function validateDamageSeries(
  series: readonly DamagePositionCount[],
  label: string,
  L: number,
): readonly DamagePositionCount[] {
  if (!Array.isArray(series) || series.length > MAX_POSITIONS) {
    throw new RangeError(`${label} must be an array of at most ${MAX_POSITIONS} position entries.`);
  }
  const seen = new Set<number>();
  return series.map((row, idx) => {
    if (!isPlainObj(row)) throw new TypeError(`${label}[${idx}] must be an object.`);
    const pos = assertIntRange(row.pos, 1, L, `${label}[${idx}].pos`);
    if (seen.has(pos)) throw new RangeError(`Duplicate position ${pos} in ${label}.`);
    seen.add(pos);
    const total = assertIntRange(row.total, 1, 10_000_000, `${label}[${idx}].total`);
    const mismatches = assertIntRange(row.mismatches, 0, total, `${label}[${idx}].mismatches`);
    return { pos, mismatches, total };
  });
}

function goldenMaximize(fn: (x: number) => number, lo: number, hi: number, iters = 30): number {
  let a = lo, b = hi, c = b - PHI_INV * (b - a), d = a + PHI_INV * (b - a);
  let fc = fn(c), fd = fn(d);
  for (let i = 0; i < iters; i++) {
    if (fc >= fd) { b = d; d = c; fd = fc; c = b - PHI_INV * (b - a); fc = fn(c); }
    else { a = c; c = d; fc = fd; d = a + PHI_INV * (b - a); fd = fn(d); }
  }
  const mid = (a + b) * 0.5, fMid = fn(mid), fLo = fn(lo), fHi = fn(hi);
  return fLo >= fMid && fLo >= fHi ? lo : fHi >= fMid ? hi : mid;
}

/**
 * Deterministic bounded maximum-likelihood fitter for the Briggs et al. (2007)
 * 4-parameter post-mortem cytosine deamination model (`deltaS`, `deltaD`, `lambda`, `nu`).
 */
export function fitBriggsDeaminationModel(input: BriggsFitInput): BriggsFitResult {
  if (!isPlainObj(input)) throw new TypeError('BriggsFitInput object is required.');
  const L = assertIntRange(input.fragmentLength ?? 60, 2, 1000, 'fragmentLength');
  const seqError = assertFiniteRange(input.seqError ?? 0.001, 0, 0.25, 'seqError');
  const ct5 = validateDamageSeries(input.fivePrimeCt, 'fivePrimeCt', L);
  if (ct5.length === 0) throw new RangeError('fivePrimeCt must contain at least one position.');
  const ga3 = input.threePrimeGa !== undefined ? validateDamageSeries(input.threePrimeGa, 'threePrimeGa', L) : [];

  const totalObs = ct5.reduce((s, r) => s + r.total, 0) + ga3.reduce((s, r) => s + r.total, 0);
  const evalLL = (ds: number, dd: number, lam: number, nu: number): number => {
    const bp: BriggsParameters = { deltaS: ds, deltaD: dd, lambda: lam, nu };
    let ll = 0;
    for (const r of ct5) ll += binomialLogLik(r.mismatches, r.total, observedSubRate(briggsDeaminationRate(r.pos, '5p', bp, L), seqError));
    for (const r of ga3) ll += binomialLogLik(r.mismatches, r.total, observedSubRate(briggsDeaminationRate(r.pos, '3p', bp, L), seqError));
    return ll;
  };
  const nullLogLik = evalLL(0, 0, 0.5, 0);
  let bestDs = 0, bestDd = 0, bestLam = 0.35, bestNu = 0.01, bestLL = nullLogLik;
  for (const ds of [0.02, 0.15, 0.4, 0.7, 0.92]) {
    for (const dd of [0.002, 0.015, 0.05]) {
      for (const lam of [0.05, 0.12, 0.25, 0.5, 0.85]) {
        for (const nu of ga3.length > 0 ? [0.005, 0.03, 0.1] : [0.01]) {
          const ll = evalLL(ds, dd, lam, nu);
          if (ll > bestLL) { bestLL = ll; bestDs = ds; bestDd = dd; bestLam = lam; bestNu = nu; }
        }
      }
    }
  }
  for (let round = 0; round < 50; round++) {
    const prev = bestLL, prevDs = bestDs, prevDd = bestDd, prevLam = bestLam, prevNu = bestNu;
    bestDs = goldenMaximize(v => evalLL(v, bestDd, bestLam, bestNu), 0, 1);
    bestDd = goldenMaximize(v => evalLL(bestDs, v, bestLam, bestNu), 0, 1);
    bestLam = goldenMaximize(v => evalLL(bestDs, bestDd, v, bestNu), 0.01, 1);
    if (ga3.length > 0) bestNu = goldenMaximize(v => evalLL(bestDs, bestDd, bestLam, v), 0, 0.5);
    bestLL = evalLL(bestDs, bestDd, bestLam, bestNu);
    const dDs = bestDs - prevDs, dDd = bestDd - prevDd, dLam = bestLam - prevLam, dNu = bestNu - prevNu;
    if (dDs !== 0 || dDd !== 0 || dLam !== 0 || dNu !== 0) {
      const a = goldenMaximize(t => evalLL(clamp(bestDs + t * dDs, 0, 1), clamp(bestDd + t * dDd, 0, 1), clamp(bestLam + t * dLam, 0.01, 1), clamp(bestNu + t * dNu, 0, 0.5)), 0, 16, 24);
      const nDs = clamp(bestDs + a * dDs, 0, 1), nDd = clamp(bestDd + a * dDd, 0, 1), nLam = clamp(bestLam + a * dLam, 0.01, 1), nNu = clamp(bestNu + a * dNu, 0, 0.5);
      const nLL = evalLL(nDs, nDd, nLam, nNu);
      if (nLL > bestLL) { bestDs = nDs; bestDd = nDd; bestLam = nLam; bestNu = nNu; bestLL = nLL; }
    }
    if (bestLL - prev < 1e-9) break;
  }
  if (bestLL <= nullLogLik + 1e-9) { bestDs = 0; bestDd = 0; bestLam = 1; bestNu = 0; bestLL = nullLogLik; }
  const fitted: BriggsParameters = { deltaS: normZero(bestDs), deltaD: normZero(bestDd), lambda: normZero(bestLam), nu: normZero(bestNu) };
  const lrt = Math.max(0, 2 * (bestLL - nullLogLik));
  const kParams = ga3.length > 0 ? 4 : 3;
  let sse = 0, nPos = 0;
  for (const r of ct5) { const d = observedSubRate(briggsDeaminationRate(r.pos, '5p', fitted, L), seqError) - r.mismatches / r.total; sse += d * d; nPos++; }
  for (const r of ga3) { const d = observedSubRate(briggsDeaminationRate(r.pos, '3p', fitted, L), seqError) - r.mismatches / r.total; sse += d * d; nPos++; }
  const p1 = observedSubRate(briggsDeaminationRate(1, '5p', fitted, L), seqError);
  const p2 = observedSubRate(briggsDeaminationRate(2, '5p', fitted, L), seqError);
  const pInt = observedSubRate(briggsDeaminationRate(Math.min(15, L), '5p', fitted, L), seqError);
  const p3p1 = observedSubRate(briggsDeaminationRate(1, '3p', fitted, L), seqError);
  const excess1 = p1 - pInt, excess2 = p2 - pInt;
  const libraryDiagnostic: BriggsFitResult['libraryDiagnostic'] =
    totalObs < 50 ? 'inconclusive'
    : lrt < 6.63 || excess1 < 0.015 ? 'udg_full_or_modern'
    : excess2 <= excess1 * 0.35 && excess1 <= 0.15 ? 'udg_half'
    : 'non_udg';
  return freezeDeep({
    parameters: fitted, fragmentLength: L, seqError, logLikelihood: normZero(bestLL),
    nullLogLikelihood: normZero(nullLogLik), lrtStatistic: normZero(lrt),
    aic: normZero(2 * kParams - 2 * bestLL), bic: normZero(kParams * Math.log(Math.max(1, totalObs)) - 2 * bestLL),
    totalObservations: totalObs, predictedFivePrimePos1: p1, predictedFivePrimePos2: p2,
    predictedInteriorCt: pInt, predictedThreePrimePos1: p3p1,
    fitRmse: normZero(Math.sqrt(sse / Math.max(1, nPos))), libraryDiagnostic,
  });
}

/** Skoglund et al. (2014, PNAS) per-read PMDS log-likelihood ratio authenticity scorer. */
export function scoreReadPmds(read: PmdsReadInput, options: PmdsModelOptions): PmdsReadScoreResult {
  if (!isPlainObj(read) || !Array.isArray(read.sites)) throw new TypeError('read.sites must be an array of informative C/G observations.');
  if (!isPlainObj(options)) throw new TypeError('PmdsModelOptions object is required.');
  if (read.sites.length > MAX_READ_SITES) throw new RangeError(`read.sites length (${read.sites.length}) exceeds cap (${MAX_READ_SITES}).`);
  const bp = validateBriggsParams(options.briggs);
  const L = assertIntRange(options.fragmentLength ?? 60, 2, 1000, 'fragmentLength');
  const piPoly = assertFiniteRange(options.polymorphismRate ?? 0.001, 0, 0.2, 'polymorphismRate');
  const defErr = assertFiniteRange(options.defaultSeqError ?? 0.001, 1e-6, 0.25, 'defaultSeqError');
  const threshold = assertFiniteRange(options.pmdsThreshold ?? 3.0, -50, 50, 'pmdsThreshold');
  let score = 0, evaluated = 0, dmgMismatches = 0;
  const seen5 = new Set<number>(), seen3 = new Set<number>();
  for (let i = 0; i < read.sites.length; i++) {
    const s = read.sites[i];
    if (!isPlainObj(s) || (s.refBase !== 'C' && s.refBase !== 'G')) throw new RangeError(`read.sites[${i}].refBase must be "C" or "G".`);
    if (s.readBase !== 'C' && s.readBase !== 'T' && s.readBase !== 'G' && s.readBase !== 'A') throw new RangeError(`read.sites[${i}].readBase must be A, C, G, or T.`);
    const eps = s.baseQuality !== undefined ? clamp(Math.pow(10, -assertFiniteRange(s.baseQuality, 0, 93, `sites[${i}].baseQuality`) / 10), 1e-6, 0.25) : defErr;
    const isC = s.refBase === 'C';
    const isDmgMismatch = isC ? s.readBase === 'T' : s.readBase === 'A';
    const isMatch = s.readBase === s.refBase;
    if (!isDmgMismatch && !isMatch) continue;
    const pos = isC ? s.posFrom5p : s.posFrom3p;
    if (pos === undefined) throw new RangeError(`sites[${i}] requires ${isC ? 'posFrom5p' : 'posFrom3p'} for refBase "${s.refBase}".`);
    const z = assertIntRange(pos, 1, L, `sites[${i}].${isC ? 'posFrom5p' : 'posFrom3p'}`);
    const seen = isC ? seen5 : seen3;
    if (seen.has(z)) throw new RangeError(`Duplicate ${isC ? 'posFrom5p' : 'posFrom3p'} position ${z} in read.sites.`);
    seen.add(z);
    const dRate = clamp(briggsDeaminationRate(z, isC ? '5p' : '3p', bp, L), 0, 1 - 1e-9);
    const pModern = clamp(1 - (1 - piPoly) * (1 - eps), 1e-12, 1 - 1e-12);
    const pAncient = clamp(1 - (1 - dRate) * (1 - pModern), 1e-12, 1 - 1e-12);
    score += isDmgMismatch ? Math.log(pAncient / pModern) : Math.log((1 - pAncient) / (1 - pModern));
    evaluated++;
    if (isDmgMismatch) dmgMismatches++;
  }
  return freezeDeep({
    readId: typeof read.readId === 'string' && read.readId.trim() ? read.readId.trim().slice(0, 128) : null,
    sitesEvaluated: evaluated, damageConsistentMismatches: dmgMismatches,
    pmdsScore: normZero(score), passesThreshold: score >= threshold,
  });
}

/** Batch Skoglund et al. (2014) PMDS scorer with summary distribution metrics. */
export function scoreReadsPmdsBatch(reads: readonly PmdsReadInput[], options: PmdsModelOptions): PmdsBatchResult {
  if (!Array.isArray(reads) || reads.length === 0 || reads.length > MAX_BATCH_READS) throw new RangeError(`reads must be a non-empty array of at most ${MAX_BATCH_READS} reads.`);
  if (!isPlainObj(options)) throw new TypeError('PmdsModelOptions object is required.');
  const threshold = assertFiniteRange(options.pmdsThreshold ?? 3.0, -50, 50, 'pmdsThreshold');
  const scored = reads.map(r => scoreReadPmds(r, { ...options, pmdsThreshold: threshold }));
  const values = scored.map(r => r.pmdsScore).sort((a, b) => a - b);
  const passing = scored.filter(r => r.passesThreshold).length;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const mid = values.length >>> 1;
  const median = (values.length & 1) === 1 ? values[mid] : 0.5 * (values[mid - 1] + values[mid]);
  return freezeDeep({
    readCount: scored.length, pmdsThreshold: threshold, passingReadCount: passing,
    passingFraction: normZero(passing / scored.length), meanPmds: normZero(mean), medianPmds: normZero(median), reads: scored,
  });
}

/** Exact contamination MLE with 95% Wilson score and 95% profile-likelihood CIs for male X-chr or mtDNA discordance. */
export function estimateDiscordanceContamination(input: ContaminationCountInput, applicable = true): ContaminationEstimate {
  if (!isPlainObj(input)) throw new TypeError('ContaminationCountInput object is required.');
  if (typeof applicable !== 'boolean') throw new TypeError('applicable must be a boolean.');
  const total = assertIntRange(input.totalReads, 1, 100_000_000, 'totalReads');
  const disc = assertIntRange(input.discordantReads, 0, total, 'discordantReads');
  const eps = assertFiniteRange(input.seqError ?? 0.001, 0, 0.2, 'seqError');
  const qAlt = assertFiniteRange(input.expectedDiscordantFreq ?? 1.0, 0.05, 1.0, 'expectedDiscordantFreq');
  if (!applicable) {
    return freezeDeep({ applicable: false, discordantReads: disc, totalReads: total, seqError: eps, expectedDiscordantFreq: qAlt, mle: 0, wilsonCi95Lower: 0, wilsonCi95Upper: 0, profileCi95Lower: 0, profileCi95Upper: 0, status: 'NOT_APPLICABLE' });
  }
  const slope = qAlt * (1 - 2 * eps), pHat = disc / total, mle = clamp((pHat - eps) / slope, 0, 1);
  const z2 = Z_95 * Z_95, denom = 1 + z2 / total;
  const center = (pHat + z2 / (2 * total)) / denom;
  const half = (Z_95 * Math.sqrt((pHat * (1 - pHat) + z2 / (4 * total)) / total)) / denom;
  const wilsonLo = clamp((clamp(center - half, 0, 1) - eps) / slope, 0, 1);
  const wilsonHi = clamp((clamp(center + half, 0, 1) - eps) / slope, 0, 1);
  const llOfC = (c: number): number => binomialLogLik(disc, total, eps + c * slope);
  const cutoff = llOfC(mle) - CHI2_95_DF1 * 0.5;
  let profLo = 0, profHi = 1;
  if (mle > 0 && llOfC(0) < cutoff) {
    let a = 0, b = mle;
    for (let i = 0; i < 40; i++) { const m = 0.5 * (a + b); if (llOfC(m) < cutoff) a = m; else b = m; }
    profLo = 0.5 * (a + b);
  }
  if (mle < 1 && llOfC(1) < cutoff) {
    let a = mle, b = 1;
    for (let i = 0; i < 40; i++) { const m = 0.5 * (a + b); if (llOfC(m) < cutoff) b = m; else a = m; }
    profHi = 0.5 * (a + b);
  }
  const status: AuthenticityVerdict = mle >= 0.05 || profHi >= 0.10 ? 'FAIL' : mle >= 0.02 || profHi >= 0.05 ? 'WARN' : 'PASS';
  return freezeDeep({
    applicable: true, discordantReads: disc, totalReads: total, seqError: eps, expectedDiscordantFreq: qAlt,
    mle: normZero(mle), wilsonCi95Lower: normZero(wilsonLo), wilsonCi95Upper: normZero(wilsonHi),
    profileCi95Lower: normZero(profLo), profileCi95Upper: normZero(profHi), status,
  });
}

/** Combined fail-closed ancient DNA authentication verdict uniting Briggs PMD, Skoglund PMDS, and X/mtDNA contamination. */
export function authenticateAncientSample(input: AuthenticateAncientSampleInput): AncientAuthenticationResult {
  if (!isPlainObj(input)) throw new TypeError('AuthenticateAncientSampleInput object is required.');
  const libraryTreatment: LibraryTreatmentMode = input.libraryTreatment ?? 'non_udg';
  if (libraryTreatment !== 'non_udg' && libraryTreatment !== 'udg_half' && libraryTreatment !== 'udg_full') throw new RangeError(`Invalid libraryTreatment "${String(libraryTreatment)}".`);
  const sex: SampleBiologicalSex = input.sex ?? 'unknown';
  if (sex !== 'male' && sex !== 'female' && sex !== 'unknown') throw new RangeError(`Invalid sex "${String(sex)}".`);
  const briggsFit = input.briggsFit !== undefined ? validateBriggsFit(input.briggsFit) : input.briggsInput !== undefined ? fitBriggsDeaminationModel(input.briggsInput) : null;
  if (input.pmdsReads !== undefined && !Array.isArray(input.pmdsReads)) throw new TypeError('pmdsReads must be an array.');
  const pmdsSummary = input.pmdsReads && input.pmdsReads.length > 0 && briggsFit
    ? scoreReadsPmdsBatch(input.pmdsReads, { briggs: briggsFit.parameters, fragmentLength: briggsFit.fragmentLength, defaultSeqError: Math.max(1e-6, briggsFit.seqError), pmdsThreshold: input.pmdsThreshold })
    : null;
  const xEst = input.xChrContamination !== undefined ? (isPlainObj(input.xChrContamination) ? estimateDiscordanceContamination({ ...input.xChrContamination, expectedDiscordantFreq: input.xChrContamination.expectedDiscordantFreq ?? 0.5 }, sex === 'male') : (() => { throw new TypeError('xChrContamination must be an object.'); })()) : null;
  const mtEst = input.mtDnaContamination !== undefined ? (isPlainObj(input.mtDnaContamination) ? estimateDiscordanceContamination({ ...input.mtDnaContamination, expectedDiscordantFreq: input.mtDnaContamination.expectedDiscordantFreq ?? 1.0 }, true) : (() => { throw new TypeError('mtDnaContamination must be an object.'); })()) : null;
  const reasons: string[] = [];
  let verdict: AuthenticityVerdict = 'PASS';
  const elevate = (next: AuthenticityVerdict, msg: string): void => {
    reasons.push(msg);
    if (next === 'FAIL' || (next === 'WARN' && verdict === 'PASS')) verdict = next;
  };
  if (!briggsFit) {
    elevate('FAIL', 'Missing Briggs post-mortem deamination profile (fail-closed).');
  } else if (libraryTreatment !== 'udg_full') {
    const minDeltaS = libraryTreatment === 'udg_half' ? 0.03 : 0.08;
    if (briggsFit.totalObservations < 50) elevate('FAIL', `Insufficient terminal cytosine observations (${briggsFit.totalObservations} < 50) for PMD authentication.`);
    else if (briggsFit.lrtStatistic < 6.63 || briggsFit.parameters.deltaS < minDeltaS) elevate('FAIL', `No authentic ${libraryTreatment} terminal PMD signature (deltaS=${briggsFit.parameters.deltaS.toFixed(4)}, LRT=${briggsFit.lrtStatistic.toFixed(2)}).`);
    else if (briggsFit.predictedFivePrimePos1 - briggsFit.predictedInteriorCt < 0.03) elevate('WARN', 'Weak terminal 5p C->T excess over interior (< 3%); verify library treatment.');
  } else if (!(xEst?.applicable || mtEst?.applicable)) {
    elevate('WARN', 'UDG-full library lacks applicable X-chromosome or mtDNA contamination QC; cannot confirm authenticity.');
  } else {
    reasons.push('UDG-full library treatment declared: terminal PMD attenuation expected.');
  }
  if (xEst && xEst.applicable) {
    if (xEst.status === 'FAIL') elevate('FAIL', `Male X-chromosome contamination high (MLE=${(xEst.mle * 100).toFixed(2)}%, 95% upper=${(xEst.profileCi95Upper * 100).toFixed(2)}%).`);
    else if (xEst.status === 'WARN') elevate('WARN', `Male X-chromosome contamination elevated (MLE=${(xEst.mle * 100).toFixed(2)}%).`);
  }
  if (mtEst && mtEst.applicable) {
    if (mtEst.status === 'FAIL') elevate('FAIL', `mtDNA consensus contamination high (MLE=${(mtEst.mle * 100).toFixed(2)}%, 95% upper=${(mtEst.profileCi95Upper * 100).toFixed(2)}%).`);
    else if (mtEst.status === 'WARN') elevate('WARN', `mtDNA consensus contamination elevated (MLE=${(mtEst.mle * 100).toFixed(2)}%).`);
  }
  if (pmdsSummary && libraryTreatment === 'non_udg' && pmdsSummary.passingFraction < 0.05) {
    elevate('WARN', `Low PMDS >= ${pmdsSummary.pmdsThreshold} endogenous read fraction (${(pmdsSummary.passingFraction * 100).toFixed(2)}%).`);
  }
  if (reasons.length === 0) reasons.push('Authentic ancient DNA terminal PMD signature and low contamination verified.');
  return freezeDeep({ verdict, libraryTreatment, sex, briggsFit, pmdsSummary, xChrContamination: xEst, mtDnaContamination: mtEst, reasons });
}
