/**
 * Single-genome Runs-of-Homozygosity (ROH) length-class deconvolution (`1-2`,
 * `2-4`, `4-8`, `8-16`, `>16 cM` plus 4-bin coalescent vs mating-loop spectrum),
 * exact probability-conserving `(1 - F) * lambda_bg + lambda_rec` Poisson model,
 * recent consanguinity vs historical bottleneck `F_ROH` / `N_e` estimator, and
 * 22-autosome deCODE cM ideogram segment summary (`./roh-endogamy-lab`,
 * N22-GEN-01 / m88-s22-gen-roh-endogamy-ideogram).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, strictly `<= 420` LOC, deep-frozen
 * `-0`-normalized outputs, strictly non-clinical demographic genetics with
 * personal-upload `m <= 5` bioethics hard lock.
 */

import { AUTOSOME_SEX_RECOMBINATION_MAPS } from './recombinationAtlas.js';
import type { CitationRecord } from './types.js';

export type RohAnalysisContext = 'personal_upload' | 'ancient_benchmark' | 'educational_simulation';
export type RohLengthClassKey = '1-2' | '2-4' | '4-8' | '8-16' | '>16';
export interface RohBinEdge { readonly label: string; readonly minCm: number; readonly maxCm: number; }
export interface ExpectedRohSpectrumInput {
  readonly effectiveSizeNe: number; readonly loopMeiosesM?: number;
  readonly sharedAncestors?: number; readonly bins?: readonly RohBinEdge[];
}
export interface ExpectedRohSpectrumResult {
  readonly effectiveSizeNe: number; readonly loopMeiosesM: number | null;
  readonly sharedAncestors: number; readonly wrightInbreedingF: number;
  readonly totalMapMorgans: number; readonly bins: readonly RohBinEdge[];
  readonly backgroundBinExpectations: readonly number[];
  readonly recentBinExpectations: readonly number[];
  readonly jointBinExpectations: readonly number[];
}
export interface RohDeconvolutionInput {
  readonly binCounts: readonly number[]; readonly context: RohAnalysisContext;
  readonly bins?: readonly RohBinEdge[]; readonly sharedAncestors?: number;
}
export interface RohModelFitSummary {
  readonly effectiveSizeNe: number; readonly logLikelihood: number; readonly poissonDeviance: number;
  readonly aic: number; readonly bic: number; readonly residualDf: number; readonly expectedCounts: readonly number[];
}
export interface RohLoopModelFitSummary extends RohModelFitSummary {
  readonly bestLoopMeiosesM: number; readonly sharedAncestors: number; readonly wrightInbreedingF: number;
}
export interface RohDeconvolutionResult {
  readonly context: RohAnalysisContext; readonly personalUploadLockApplied: boolean;
  readonly totalObservedSegments: number; readonly panmicticModel: RohModelFitSummary;
  readonly loopModel: RohLoopModelFitSummary | null;
  readonly deltaG2: number; readonly deltaAic: number; readonly deltaBic: number;
  readonly interpretation: 'panmictic_background_only' | 'recent_loop_favored' | 'panmictic_favored';
}
export interface RohSegmentInput {
  readonly chr: number; readonly startCm?: number; readonly endCm?: number; readonly startMb?: number; readonly endMb?: number;
}
export interface RohIdeogramSegment {
  readonly startCm: number; readonly endCm: number; readonly lengthCm: number; readonly lengthClass: RohLengthClassKey | '<1';
}
export interface RohChromosomeSummary {
  readonly chr: number; readonly mapCm: number; readonly physicalMb: number; readonly rohCm: number;
  readonly rohFraction: number; readonly segmentCount: number; readonly segments: readonly RohIdeogramSegment[];
}
export interface RohLengthClassSummary { readonly count: number; readonly totalCm: number; readonly fRohContribution: number; }
export interface RohIdeogramSummaryResult {
  readonly totalAutosomalCm: number; readonly totalRohCm: number; readonly longestRohCm: number;
  readonly fRoh: number; readonly autosomalSnpsEvaluated: number | null; readonly underpoweredMarkerWarning: boolean;
  readonly lengthClasses: Readonly<Record<RohLengthClassKey, RohLengthClassSummary>>;
  readonly deconvolutionBinCounts: readonly [number, number, number, number];
  readonly chromosomes: readonly RohChromosomeSummary[];
}

const z = (x: number): number => (x === 0 ? 0 : x);
const reqFinite = (v: number, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
};
const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord =>
  Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const ROH_ENDOGAMY_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalPopulationDemographyOnly: true,
  personalUploadCloseKinshipHardLock: true,
  clinicalRecessiveRiskPermitted: false,
  minAutosomalSnpsRecommended: 150000,
  notice:
    'Strictly non-clinical population-genetics ROH demography. Personal uploads hard-disable close-relative parental kinship calls (m <= 5) and clinical recessive-risk copy.',
});

export const ROH_ENDOGAMY_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.skourtanioti2025cell = cit('skourtanioti2025cell', 'Skourtanioti, E., Jia, X., Tavartkiladze, N., et al.', 2025, 'The genetic history of the Southern Caucasus from the Bronze Age to the Early Middle Ages: 5,000 years of genetic continuity despite high mobility', 'Cell', '10.1016/j.cell.2025.07.013');
  rec.wang2025nature = cit('wang2025nature', 'Wang, K., Tobias, B., Pany-Kucera, D., et al.', 2025, 'Ancient DNA reveals reproductive barrier despite shared Avar-period culture', 'Nature', '10.1038/s41586-024-08418-5');
  rec.silva2024pcbi = cit('silva2024pcbi', 'Silva, G., Harder, A., Kirksey, K., Mathur, S., Willoughby, J. R.', 2024, 'Detectability of runs of homozygosity is influenced by analysis parameters and population-specific demographic history', 'PLOS Computational Biology', '10.1371/journal.pcbi.1012566');
  rec.minn2025jhg = cit('minn2025jhg', 'Minn, A., Matsuzaki, M., Narita, A., Funayama, T., et al.', 2025, 'Profiling of runs of homozygosity from whole-genome sequence data in Japanese biobank', 'Journal of Human Genetics', '10.1038/s10038-025-01331-3');
  rec.palsson2025decode = cit('palsson2025decode', 'Palsson, G., Hardarson, M. T., Jonsson, H., Halldorsson, B. V., et al.', 2025, 'Complete human recombination maps', 'Nature 639:700-707', '10.1038/s41586-024-08450-5');
  return Object.freeze(rec);
})();

export const ROH_DECONVOLUTION_BINS: readonly RohBinEdge[] = Object.freeze([
  Object.freeze({ label: '4-8 cM', minCm: 4, maxCm: 8 }),
  Object.freeze({ label: '8-12 cM', minCm: 8, maxCm: 12 }),
  Object.freeze({ label: '12-20 cM', minCm: 12, maxCm: 20 }),
  Object.freeze({ label: '>=20 cM', minCm: 20, maxCm: 400 }),
]);

const AUTOSOME_MORGANS: readonly number[] = Object.freeze(AUTOSOME_SEX_RECOMBINATION_MAPS.map(c => c.sexAvgCm / 100));
const TOTAL_AUTOSOMAL_CM = AUTOSOME_SEX_RECOMBINATION_MAPS.reduce((s, c) => s + c.sexAvgCm, 0);
const TOTAL_AUTOSOMAL_MORGANS = TOTAL_AUTOSOMAL_CM / 100;

function logFactorial(k: number): number {
  if (k <= 1) return 0;
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  const xx = k + 1;
  let x = xx;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++x;
  return -tmp + Math.log((2.5066282746310005 * ser) / xx);
}

export function computeWrightInbreedingF(loopMeiosesM: number, sharedAncestors = 2): number {
  const m = reqFinite(loopMeiosesM, 'loopMeiosesM');
  const nAnc = reqFinite(sharedAncestors, 'sharedAncestors');
  if (!Number.isSafeInteger(m) || m < 3 || m > 20) throw new RangeError('loopMeiosesM must be an integer in [3, 20] (m=2 selfing disallowed).');
  if (!Number.isSafeInteger(nAnc) || nAnc < 1 || nAnc > 4) throw new RangeError('sharedAncestors must be an integer in [1, 4].');
  return z(Math.min(1, nAnc * Math.pow(2, 1 - m)));
}

function validateChrMorgans(chromosomeMorgans: readonly number[]): void {
  if (!Array.isArray(chromosomeMorgans) || chromosomeMorgans.length === 0) throw new RangeError('chromosomeMorgans must be a non-empty array.');
  for (let i = 0; i < chromosomeMorgans.length; i++) {
    const gc = reqFinite(chromosomeMorgans[i], `chromosomeMorgans[${i}]`);
    if (gc <= 0) throw new RangeError(`chromosomeMorgans[${i}] must be > 0.`);
  }
}

export function computeBackgroundRohBinExpectation(
  effectiveSizeNe: number,
  minMorgans: number,
  maxMorgans: number,
  chromosomeMorgans: readonly number[] = AUTOSOME_MORGANS,
): number {
  const ne = reqFinite(effectiveSizeNe, 'effectiveSizeNe');
  const a = reqFinite(minMorgans, 'minMorgans');
  const b = reqFinite(maxMorgans, 'maxMorgans');
  if (ne < 0.5) throw new RangeError('effectiveSizeNe must be >= 0.5.');
  if (a <= 0 || b <= a) throw new RangeError('Require 0 < minMorgans < maxMorgans.');
  validateChrMorgans(chromosomeMorgans);
  const ce = 1 / (2 * ne);
  let sum = 0;
  for (let i = 0; i < chromosomeMorgans.length; i++) {
    const gc = chromosomeMorgans[i];
    if (a >= gc) continue;
    const ub = Math.min(b, gc);
    const num = ce * (2 * gc + ce);
    const kUb = -num / ((2 * ub + ce) * (2 * ub + ce));
    const kA = -num / ((2 * a + ce) * (2 * a + ce));
    const pm = b >= gc ? ce / (2 * gc + ce) : 0;
    sum += kUb - kA + pm;
  }
  return reqFinite(Math.max(0, sum), 'backgroundRohBinExpectation');
}

export function computeRecentLoopRohBinExpectation(
  loopMeiosesM: number,
  sharedAncestors: number,
  minMorgans: number,
  maxMorgans: number,
  chromosomeMorgans: readonly number[] = AUTOSOME_MORGANS,
): number {
  const f = computeWrightInbreedingF(loopMeiosesM, sharedAncestors);
  const a = reqFinite(minMorgans, 'minMorgans');
  const b = reqFinite(maxMorgans, 'maxMorgans');
  if (a <= 0 || b <= a) throw new RangeError('Require 0 < minMorgans < maxMorgans.');
  validateChrMorgans(chromosomeMorgans);
  let sum = 0;
  for (let i = 0; i < chromosomeMorgans.length; i++) {
    const gc = chromosomeMorgans[i];
    if (a >= gc) continue;
    const ub = Math.min(b, gc);
    const hUb = -(loopMeiosesM * (gc - ub) + 1) * Math.exp(-loopMeiosesM * ub);
    const hA = -(loopMeiosesM * (gc - a) + 1) * Math.exp(-loopMeiosesM * a);
    const pm = b >= gc ? Math.exp(-loopMeiosesM * gc) : 0;
    sum += f * (hUb - hA + pm);
  }
  return reqFinite(Math.max(0, sum), 'recentLoopRohBinExpectation');
}

export function computeExpectedRohSpectrum(input: ExpectedRohSpectrumInput): ExpectedRohSpectrumResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const ne = reqFinite(input.effectiveSizeNe, 'effectiveSizeNe');
  if (ne < 0.5) throw new RangeError('effectiveSizeNe must be >= 0.5.');
  const bins = input.bins ?? ROH_DECONVOLUTION_BINS;
  if (!Array.isArray(bins) || bins.length === 0) throw new RangeError('bins must be a non-empty array.');
  const hasLoop = input.loopMeiosesM !== undefined;
  const nAnc = hasLoop ? (input.sharedAncestors ?? 2) : 0;
  const f = hasLoop ? computeWrightInbreedingF(input.loopMeiosesM!, nAnc) : 0;

  const bg: number[] = [];
  const rec: number[] = [];
  const joint: number[] = [];
  for (let i = 0; i < bins.length; i++) {
    const bin = bins[i];
    if (!bin || typeof bin !== 'object') throw new RangeError(`bins[${i}] must be an object.`);
    const minM = reqFinite(bin.minCm, `bins[${i}].minCm`) / 100;
    const maxM = reqFinite(bin.maxCm, `bins[${i}].maxCm`) / 100;
    const lb = computeBackgroundRohBinExpectation(ne, minM, maxM);
    const lr = hasLoop ? computeRecentLoopRohBinExpectation(input.loopMeiosesM!, nAnc, minM, maxM) : 0;
    bg.push(z(lb));
    rec.push(z(lr));
    joint.push(z((1 - f) * lb + lr));
  }
  return Object.freeze({
    effectiveSizeNe: z(ne),
    loopMeiosesM: hasLoop ? input.loopMeiosesM! : null,
    sharedAncestors: nAnc,
    wrightInbreedingF: z(f),
    totalMapMorgans: z(TOTAL_AUTOSOMAL_MORGANS),
    bins: Object.freeze(bins.map(b => Object.freeze({ label: b.label, minCm: z(b.minCm), maxCm: z(b.maxCm) }))),
    backgroundBinExpectations: Object.freeze(bg),
    recentBinExpectations: Object.freeze(rec),
    jointBinExpectations: Object.freeze(joint),
  });
}

function scorePoissonModel(obs: readonly number[], exp: readonly number[], pModel: number): { ll: number; dev: number; aic: number; bic: number } {
  let ll = 0;
  let dev = 0;
  let yTot = 0;
  for (let k = 0; k < obs.length; k++) {
    const y = obs[k];
    const lam = Math.max(exp[k], 1e-15);
    yTot += y;
    ll += y * Math.log(lam) - lam - logFactorial(y);
    dev += 2 * ((y > 0 ? y * Math.log(y / lam) : 0) - (y - lam));
  }
  const nEff = Math.max(yTot, obs.length);
  return { ll: z(ll), dev: z(Math.max(0, dev)), aic: z(-2 * ll + 2 * pModel), bic: z(-2 * ll + pModel * Math.log(nEff)) };
}

function optimizeNe(obs: readonly number[], bins: readonly RohBinEdge[], loopM?: number, nAnc = 2): { ne: number; exp: readonly number[]; score: ReturnType<typeof scorePoissonModel> } {
  const pModel = loopM === undefined ? 1 : 2;
  let bestLogNe = Math.log(2000);
  let bestLl = -Infinity;
  for (let g = 0; g <= 80; g++) {
    const logNe = Math.log(25) + (g / 80) * (Math.log(50000) - Math.log(25));
    const s = computeExpectedRohSpectrum({ effectiveSizeNe: Math.exp(logNe), ...(loopM !== undefined ? { loopMeiosesM: loopM, sharedAncestors: nAnc } : {}), bins });
    const sc = scorePoissonModel(obs, s.jointBinExpectations, pModel);
    if (sc.ll > bestLl) {
      bestLl = sc.ll;
      bestLogNe = logNe;
    }
  }
  let lo = Math.max(Math.log(10), bestLogNe - 0.35);
  let hi = Math.min(Math.log(100000), bestLogNe + 0.35);
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let it = 0; it < 28; it++) {
    const x1 = hi - gr * (hi - lo);
    const x2 = lo + gr * (hi - lo);
    const ll1 = scorePoissonModel(obs, computeExpectedRohSpectrum({ effectiveSizeNe: Math.exp(x1), ...(loopM !== undefined ? { loopMeiosesM: loopM, sharedAncestors: nAnc } : {}), bins }).jointBinExpectations, pModel).ll;
    const ll2 = scorePoissonModel(obs, computeExpectedRohSpectrum({ effectiveSizeNe: Math.exp(x2), ...(loopM !== undefined ? { loopMeiosesM: loopM, sharedAncestors: nAnc } : {}), bins }).jointBinExpectations, pModel).ll;
    if (ll1 > ll2) hi = x2;
    else lo = x1;
  }
  const ne = Math.exp(0.5 * (lo + hi));
  const spec = computeExpectedRohSpectrum({ effectiveSizeNe: ne, ...(loopM !== undefined ? { loopMeiosesM: loopM, sharedAncestors: nAnc } : {}), bins });
  return { ne: z(ne), exp: spec.jointBinExpectations, score: scorePoissonModel(obs, spec.jointBinExpectations, pModel) };
}

export function deconvolveRohSpectrum(input: RohDeconvolutionInput): RohDeconvolutionResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const bins = input.bins ?? ROH_DECONVOLUTION_BINS;
  if (!Array.isArray(input.binCounts) || input.binCounts.length !== bins.length) {
    throw new RangeError(`binCounts must have length ${bins.length}.`);
  }
  let yTot = 0;
  for (let i = 0; i < input.binCounts.length; i++) {
    const v = input.binCounts[i];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > 100000) {
      throw new RangeError(`binCounts[${i}] must be a safe integer in [0, 100000].`);
    }
    yTot += v;
  }
  const ctx = input.context;
  if (ctx !== 'personal_upload' && ctx !== 'ancient_benchmark' && ctx !== 'educational_simulation') {
    throw new RangeError('context must be personal_upload, ancient_benchmark, or educational_simulation.');
  }
  const pan = optimizeNe(input.binCounts, bins);
  const panSummary: RohModelFitSummary = Object.freeze({
    effectiveSizeNe: pan.ne, logLikelihood: pan.score.ll, poissonDeviance: pan.score.dev,
    aic: pan.score.aic, bic: pan.score.bic, residualDf: Math.max(0, bins.length - 1), expectedCounts: pan.exp,
  });
  if (ctx === 'personal_upload') {
    return Object.freeze({
      context: ctx, personalUploadLockApplied: true, totalObservedSegments: yTot,
      panmicticModel: panSummary, loopModel: null, deltaG2: 0, deltaAic: 0, deltaBic: 0, interpretation: 'panmictic_background_only',
    });
  }
  const nAnc = input.sharedAncestors ?? 2;
  let bestLoop: RohLoopModelFitSummary | null = null;
  for (const m of [4, 5, 6, 7, 8]) {
    const fit = optimizeNe(input.binCounts, bins, m, nAnc);
    if (!bestLoop || fit.score.ll > bestLoop.logLikelihood) {
      bestLoop = Object.freeze({
        effectiveSizeNe: fit.ne, bestLoopMeiosesM: m, sharedAncestors: nAnc,
        wrightInbreedingF: computeWrightInbreedingF(m, nAnc), logLikelihood: fit.score.ll, poissonDeviance: fit.score.dev,
        aic: fit.score.aic, bic: fit.score.bic, residualDf: Math.max(0, bins.length - 2), expectedCounts: fit.exp,
      });
    }
  }
  const loopSummary = bestLoop!;
  const deltaG2 = z(Math.max(0, 2 * (loopSummary.logLikelihood - panSummary.logLikelihood)));
  const deltaAic = z(loopSummary.aic - panSummary.aic);
  const deltaBic = z(loopSummary.bic - panSummary.bic);
  return Object.freeze({
    context: ctx, personalUploadLockApplied: false, totalObservedSegments: yTot,
    panmicticModel: panSummary, loopModel: loopSummary, deltaG2, deltaAic, deltaBic,
    interpretation: deltaBic < -2 ? 'recent_loop_favored' : 'panmictic_favored',
  });
}

function classifyLengthCm(len: number): RohLengthClassKey | '<1' {
  return len < 1 ? '<1' : len < 2 ? '1-2' : len < 4 ? '2-4' : len < 8 ? '4-8' : len < 16 ? '8-16' : '>16';
}

export function summarizeRohIdeogram(input: {
  readonly segments: readonly RohSegmentInput[]; readonly autosomalSnpsEvaluated?: number;
}): RohIdeogramSummaryResult {
  if (!input || typeof input !== 'object' || !Array.isArray(input.segments)) throw new RangeError('input.segments must be an array.');
  let snps: number | null = null;
  if (input.autosomalSnpsEvaluated !== undefined) {
    snps = reqFinite(input.autosomalSnpsEvaluated, 'autosomalSnpsEvaluated');
    if (snps < 0) throw new RangeError('autosomalSnpsEvaluated must be >= 0.');
  }
  const perChr: Array<Array<[number, number]>> = Array.from({ length: 22 }, () => []);
  for (let i = 0; i < input.segments.length; i++) {
    const seg = input.segments[i];
    if (!seg || !Number.isSafeInteger(seg.chr) || seg.chr < 1 || seg.chr > 22) throw new RangeError(`segments[${i}].chr must be an integer in 1..22.`);
    const map = AUTOSOME_SEX_RECOMBINATION_MAPS[seg.chr - 1];
    let sCm: number; let eCm: number;
    if (seg.startCm !== undefined && seg.endCm !== undefined) {
      sCm = reqFinite(seg.startCm, `segments[${i}].startCm`); eCm = reqFinite(seg.endCm, `segments[${i}].endCm`);
    } else if (seg.startMb !== undefined && seg.endMb !== undefined) {
      sCm = (reqFinite(seg.startMb, `segments[${i}].startMb`) / map.physicalMb) * map.sexAvgCm;
      eCm = (reqFinite(seg.endMb, `segments[${i}].endMb`) / map.physicalMb) * map.sexAvgCm;
    } else {
      throw new RangeError(`segments[${i}] requires either (startCm, endCm) or (startMb, endMb).`);
    }
    if (sCm < 0 || eCm <= sCm || eCm > map.sexAvgCm + 1e-6) throw new RangeError(`segments[${i}] out of bounds for chr${seg.chr} (0..${map.sexAvgCm} cM).`);
    perChr[seg.chr - 1].push([sCm, Math.min(eCm, map.sexAvgCm)]);
  }
  const classAcc: Record<RohLengthClassKey, { count: number; totalCm: number }> = {
    '1-2': { count: 0, totalCm: 0 }, '2-4': { count: 0, totalCm: 0 }, '4-8': { count: 0, totalCm: 0 },
    '8-16': { count: 0, totalCm: 0 }, '>16': { count: 0, totalCm: 0 },
  };
  const binCounts: [number, number, number, number] = [0, 0, 0, 0];
  let totalRohCm = 0; let longestRohCm = 0;
  const chromosomes: RohChromosomeSummary[] = AUTOSOME_SEX_RECOMBINATION_MAPS.map((map, idx) => {
    const raw = perChr[idx].sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const iv of raw) {
      if (merged.length === 0 || iv[0] > merged[merged.length - 1][1]) merged.push([iv[0], iv[1]]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
    }
    let chrRohCm = 0;
    const segs: RohIdeogramSegment[] = merged.map(([s, e]) => {
      const len = e - s; chrRohCm += len; totalRohCm += len;
      if (len > longestRohCm) longestRohCm = len;
      const cls = classifyLengthCm(len);
      if (cls !== '<1') { classAcc[cls].count++; classAcc[cls].totalCm += len; }
      if (len >= 4 && len < 8) binCounts[0]++; else if (len >= 8 && len < 12) binCounts[1]++;
      else if (len >= 12 && len < 20) binCounts[2]++; else if (len >= 20) binCounts[3]++;
      return Object.freeze({ startCm: z(s), endCm: z(e), lengthCm: z(len), lengthClass: cls });
    });
    return Object.freeze({
      chr: map.chr, mapCm: z(map.sexAvgCm), physicalMb: z(map.physicalMb),
      rohCm: z(chrRohCm), rohFraction: z(Math.min(1, chrRohCm / map.sexAvgCm)), segmentCount: segs.length, segments: Object.freeze(segs),
    });
  });
  const mkCls = (k: RohLengthClassKey): RohLengthClassSummary =>
    Object.freeze({ count: classAcc[k].count, totalCm: z(classAcc[k].totalCm), fRohContribution: z(classAcc[k].totalCm / TOTAL_AUTOSOMAL_CM) });
  return Object.freeze({
    totalAutosomalCm: z(TOTAL_AUTOSOMAL_CM), totalRohCm: z(totalRohCm), longestRohCm: z(longestRohCm),
    fRoh: z(Math.min(1, Math.max(0, totalRohCm / TOTAL_AUTOSOMAL_CM))), autosomalSnpsEvaluated: snps,
    underpoweredMarkerWarning: snps !== null && snps < ROH_ENDOGAMY_GUARD.minAutosomalSnpsRecommended,
    lengthClasses: Object.freeze({ '1-2': mkCls('1-2'), '2-4': mkCls('2-4'), '4-8': mkCls('4-8'), '8-16': mkCls('8-16'), '>16': mkCls('>16') }),
    deconvolutionBinCounts: Object.freeze(binCounts) as readonly [number, number, number, number],
    chromosomes: Object.freeze(chromosomes),
  });
}
