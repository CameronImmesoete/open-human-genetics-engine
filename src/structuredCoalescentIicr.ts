/**
 * Deep ancestral structured-coalescent 3-epoch 4-state diploid CTMC (`cobraa`),
 * exact inverse instantaneous coalescence rate `IICR(t)`, and floating-lineage
 * SMC' log-likelihood-ratio test (`LRT`) with `O(K)` prefix-sum forward pass
 * (`./structured-coalescent-iicr`, m93-s23-gen-cobraa-iicr).
 *
 * Implements Cousins, Scally, & Durbin (Nature Genetics 2025, 57:856-864,
 * DOI 10.1038/s41588-025-02117-1, CC-BY-4.0) with zero demes YAML overlap.
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, strictly `<= 440` LOC, deep-frozen
 * `-0`-normalized outputs, strictly non-clinical evolutionary population genetics.
 */

import type { CitationRecord } from './types.js';

export interface CobraaDemographyInput {
  readonly nePostAdmixture: number; readonly nePopA: number; readonly nePopB: number; readonly neAncestral: number;
  readonly admixtureTimeT1: number; readonly divergenceTimeT2: number; readonly admixtureFractionGamma: number;
  readonly migrationRateAtoB?: number; readonly migrationRateBtoA?: number;
  readonly generationTimeYears?: number; readonly timeGridGenerations?: readonly number[];
}
export interface CobraaTimePoint {
  readonly timeGenerations: number; readonly timeYears: number; readonly epoch: 1 | 2 | 3;
  readonly pAA: number; readonly pBB: number; readonly pAB: number; readonly pCoalesced: number;
  readonly survivalS: number; readonly coalescenceDensity: number; readonly hazardRate: number; readonly iicrNe: number;
}
export interface CobraaCtmcResult {
  readonly nePostAdmixture: number; readonly nePopA: number; readonly nePopB: number; readonly neAncestral: number;
  readonly admixtureTimeT1: number; readonly divergenceTimeT2: number; readonly admixtureFractionGamma: number;
  readonly migrationRateAtoB: number; readonly migrationRateBtoA: number; readonly generationTimeYears: number;
  readonly isPanmicticLimit: boolean; readonly expectedTmrcaGenerations: number; readonly expectedTmrcaYears: number;
  readonly peakIicrNe: number; readonly peakIicrInflationRatio: number; readonly trajectory: readonly CobraaTimePoint[];
}
export interface SmcPrimeLrtInput {
  readonly observedHets: readonly number[]; readonly windowSizeBp: number;
  readonly mutationRatePerBpPerGen?: number; readonly recombinationRatePerBpPerGen?: number;
  readonly structuredModel: CobraaDemographyInput; readonly nullPanmicticNe?: number;
  readonly numTimeBinsK?: number; readonly extraParametersDf?: number;
}
export interface SmcPrimeModelFit {
  readonly logLikelihood: number; readonly aic: number; readonly bic: number;
  readonly timeBinEdges: readonly number[]; readonly binPriors: readonly number[]; readonly binMeanTimes: readonly number[];
}
export interface SmcPrimeLrtResult {
  readonly numWindowsL: number; readonly numTimeBinsK: number; readonly windowSizeBp: number; readonly totalObservedHets: number;
  readonly structuredFit: SmcPrimeModelFit; readonly panmicticNullFit: SmcPrimeModelFit;
  readonly lrtStatistic: number; readonly degreesOfFreedom: number; readonly pValue: number;
  readonly deltaAic: number; readonly deltaBic: number; readonly structuredFavoredAt05: boolean; readonly prefixSumOrderK: true;
}

const z = (x: number): number => (x === 0 ? 0 : x);
const denseMap = <T, U>(a: readonly T[], f: (v: T, i: number) => U): U[] => { const o = new Array<U>(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], i); return o; };
const reqFinite = (v: number, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
};
const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord =>
  Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const COBRAA_IICR_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalEvolutionaryGenomicsOnly: true,
  noG25Fabrication: true,
  noDemesYamlOverlap: true,
  notice: 'Strictly non-clinical deep-human structured-coalescent IICR(t) and SMC-prime LRT modeling. Does not parse demes YAML, fabricate G25 vectors, or make clinical claims.',
});

export const COBRAA_IICR_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.cousins2025natgen = cit('cousins2025natgen', 'Cousins, T., Scally, A., Durbin, R.', 2025, 'A structured coalescent model reveals deep ancestral structure shared by all modern humans', 'Nature Genetics 57:856-864', '10.1038/s41588-025-02117-1');
  return Object.freeze(rec);
})();

export const COBRAA_IICR_CONSTANTS = Object.freeze({
  defaultGenerationTimeYears: 29, defaultMutationRatePerBpPerGen: 1.25e-8, defaultRecombinationRatePerBpPerGen: 1.0e-8,
  benchmarkSplitTimeYears: 1_500_000, benchmarkAdmixtureTimeYears: 300_000,
  benchmarkPopAShare: 0.8, benchmarkPopBShareGamma: 0.2,
  maxTimeBinsK: 16, minTimeBinsK: 2, maxWindowsL: 2000, defaultExtraParametersDf: 3,
});

interface ValidatedCobraa {
  readonly n0: number; readonly nA: number; readonly nB: number; readonly nAnc: number;
  readonly t1: number; readonly t2: number; readonly gamma: number;
  readonly mAB: number; readonly mBA: number; readonly genYr: number;
}

function validateDemography(input: CobraaDemographyInput): ValidatedCobraa {
  if (!input || typeof input !== 'object') throw new RangeError('structuredModel must be an object.');
  const n0 = reqFinite(input.nePostAdmixture, 'nePostAdmixture');
  const nA = reqFinite(input.nePopA, 'nePopA');
  const nB = reqFinite(input.nePopB, 'nePopB');
  const nAnc = reqFinite(input.neAncestral, 'neAncestral');
  if (n0 < 0.5 || nA < 0.5 || nB < 0.5 || nAnc < 0.5) throw new RangeError('All diploid Ne values must be >= 0.5.');
  const t1 = reqFinite(input.admixtureTimeT1, 'admixtureTimeT1');
  const t2 = reqFinite(input.divergenceTimeT2, 'divergenceTimeT2');
  if (t1 < 0 || t2 <= t1) throw new RangeError('Require 0 <= admixtureTimeT1 < divergenceTimeT2.');
  const gamma = reqFinite(input.admixtureFractionGamma, 'admixtureFractionGamma');
  if (gamma < 0 || gamma > 1) throw new RangeError('admixtureFractionGamma must lie in [0, 1].');
  const mAB = reqFinite(input.migrationRateAtoB ?? 0, 'migrationRateAtoB');
  const mBA = reqFinite(input.migrationRateBtoA ?? 0, 'migrationRateBtoA');
  if (mAB < 0 || mBA < 0 || mAB > 1 || mBA > 1) throw new RangeError('Migration rates must lie in [0, 1].');
  const genYr = reqFinite(input.generationTimeYears ?? COBRAA_IICR_CONSTANTS.defaultGenerationTimeYears, 'generationTimeYears');
  if (genYr <= 0 || genYr > 200) throw new RangeError('generationTimeYears must lie in (0, 200].');
  return { n0, nA, nB, nAnc, t1, t2, gamma, mAB, mBA, genYr };
}

function expMat3WithIntegral(
  q: readonly [number, number, number, number, number, number, number, number, number],
  dt: number, v: readonly [number, number, number],
): { state: [number, number, number]; integralS: number } {
  if (dt <= 0) return { state: [v[0], v[1], v[2]], integralS: 0 };
  const maxRow = Math.max(Math.abs(q[0]) + Math.abs(q[1]) + Math.abs(q[2]), Math.abs(q[3]) + Math.abs(q[4]) + Math.abs(q[5]), Math.abs(q[6]) + Math.abs(q[7]) + Math.abs(q[8]));
  const norm = reqFinite(maxRow * dt, 'ctmcNorm');
  const s = norm > 0.25 ? Math.ceil(Math.log2(norm) + 2) : 0;
  const h = s > 1023 ? (dt * Math.pow(2, -512)) * Math.pow(2, -(s - 512)) : dt * Math.pow(2, -s);
  const a = [q[0] * h, q[1] * h, q[2] * h, q[3] * h, q[4] * h, q[5] * h, q[6] * h, q[7] * h, q[8] * h];
  const mul3 = (x: number[], y: number[]): number[] => [
    x[0] * y[0] + x[1] * y[3] + x[2] * y[6], x[0] * y[1] + x[1] * y[4] + x[2] * y[7], x[0] * y[2] + x[1] * y[5] + x[2] * y[8],
    x[3] * y[0] + x[4] * y[3] + x[5] * y[6], x[3] * y[1] + x[4] * y[4] + x[5] * y[7], x[3] * y[2] + x[4] * y[5] + x[5] * y[8],
    x[6] * y[0] + x[7] * y[3] + x[8] * y[6], x[6] * y[1] + x[7] * y[4] + x[8] * y[7], x[6] * y[2] + x[7] * y[5] + x[8] * y[8],
  ];
  let eMat = [1, 0, 0, 0, 1, 0, 0, 0, 1]; let intMat = [1, 0, 0, 0, 1, 0, 0, 0, 1]; let term = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let k = 1; k <= 14; k++) {
    term = mul3(term, a).map(val => val / k);
    for (let i = 0; i < 9; i++) { eMat[i] += term[i]; intMat[i] += term[i] / (k + 1); }
  }
  for (let i = 0; i < 9; i++) eMat[i] = Math.max(0, eMat[i]);
  let iVec: [number, number, number] = [Math.max(0, h * (intMat[0] + intMat[1] + intMat[2])), Math.max(0, h * (intMat[3] + intMat[4] + intMat[5])), Math.max(0, h * (intMat[6] + intMat[7] + intMat[8]))];
  for (let sq = 0; sq < s; sq++) {
    iVec = [iVec[0] + eMat[0] * iVec[0] + eMat[1] * iVec[1] + eMat[2] * iVec[2], iVec[1] + eMat[3] * iVec[0] + eMat[4] * iVec[1] + eMat[5] * iVec[2], iVec[2] + eMat[6] * iVec[0] + eMat[7] * iVec[1] + eMat[8] * iVec[2]];
    eMat = mul3(eMat, eMat);
    let maxE = 0;
    for (let i = 0; i < 9; i++) { eMat[i] = Math.max(0, eMat[i]); if (eMat[i] > maxE) maxE = eMat[i]; }
    if (maxE === 0) break;
  }
  return {
    state: [Math.max(0, v[0] * eMat[0] + v[1] * eMat[3] + v[2] * eMat[6]), Math.max(0, v[0] * eMat[1] + v[1] * eMat[4] + v[2] * eMat[7]), Math.max(0, v[0] * eMat[2] + v[1] * eMat[5] + v[2] * eMat[8])],
    integralS: reqFinite(v[0] * iVec[0] + v[1] * iVec[1] + v[2] * iVec[2], 'epoch2IntegralS'),
  };
}

function buildQMat(d: ValidatedCobraa, cA: number, cB: number): [number, number, number, number, number, number, number, number, number] {
  return [-(cA + 2 * d.mAB), 0, 2 * d.mAB, 0, -(cB + 2 * d.mBA), 2 * d.mBA, d.mBA, d.mAB, -(d.mAB + d.mBA)];
}

function stateAtTime(d: ValidatedCobraa, t: number): { epoch: 1 | 2 | 3; pAA: number; pBB: number; pAB: number; s: number; f: number; h: number; iicr: number } {
  const c0 = 1 / (2 * d.n0); const cA = 1 / (2 * d.nA); const cB = 1 / (2 * d.nB); const cAnc = 1 / (2 * d.nAnc);
  if (t < d.t1) { const s = Math.exp(-c0 * t); return { epoch: 1, pAA: s, pBB: 0, pAB: 0, s, f: c0 * s, h: c0, iicr: d.n0 }; }
  const sT1 = Math.exp(-c0 * d.t1); const g1 = 1 - d.gamma;
  const init: [number, number, number] = [sT1 * g1 * g1, sT1 * d.gamma * d.gamma, sT1 * 2 * d.gamma * g1];
  const dt2 = Math.min(t, d.t2) - d.t1;
  const [pAA, pBB, pAB] = d.mAB === 0 && d.mBA === 0
    ? [init[0] * Math.exp(-cA * dt2), init[1] * Math.exp(-cB * dt2), init[2]]
    : expMat3WithIntegral(buildQMat(d, cA, cB), dt2, init).state;
  const s2 = Math.min(1, Math.max(0, pAA + pBB + pAB));
  if (t < d.t2) {
    const f = cA * pAA + cB * pBB; const h = s2 > 0 ? f / s2 : 0;
    return { epoch: 2, pAA, pBB, pAB, s: s2, f, h, iicr: h > 1e-300 ? Math.min(1e12, 1 / (2 * h)) : 1e12 };
  }
  const s3 = s2 * Math.exp(-cAnc * (t - d.t2));
  return { epoch: 3, pAA: s3, pBB: 0, pAB: 0, s: s3, f: cAnc * s3, h: cAnc, iicr: d.nAnc };
}

export function evaluateCobraaIicrAt(input: CobraaDemographyInput, timeGenerations: number): CobraaTimePoint {
  const d = validateDemography(input);
  const t = reqFinite(timeGenerations, 'timeGenerations');
  if (t < 0) throw new RangeError('timeGenerations must be >= 0.');
  const st = stateAtTime(d, t);
  return Object.freeze({
    timeGenerations: z(t), timeYears: reqFinite(t * d.genYr, 'timeYears'), epoch: st.epoch,
    pAA: reqFinite(st.pAA, 'pAA'), pBB: reqFinite(st.pBB, 'pBB'), pAB: reqFinite(st.pAB, 'pAB'),
    pCoalesced: reqFinite(Math.max(0, 1 - st.s), 'pCoalesced'),
    survivalS: reqFinite(st.s, 'survivalS'), coalescenceDensity: reqFinite(st.f, 'coalescenceDensity'),
    hazardRate: reqFinite(st.h, 'hazardRate'), iicrNe: reqFinite(st.iicr, 'iicrNe'),
  });
}

function computeExpectedTmrca(d: ValidatedCobraa): number {
  const c0 = 1 / (2 * d.n0); const cA = 1 / (2 * d.nA); const cB = 1 / (2 * d.nB); const cAnc = 1 / (2 * d.nAnc);
  const e1 = d.t1 > 0 ? -Math.expm1(-c0 * d.t1) / c0 : 0;
  const sT1 = Math.exp(-c0 * d.t1); const g1 = 1 - d.gamma;
  const init: [number, number, number] = [sT1 * g1 * g1, sT1 * d.gamma * d.gamma, sT1 * 2 * d.gamma * g1];
  const delta = d.t2 - d.t1;
  let e2 = 0; let sT2 = 0;
  if (d.mAB === 0 && d.mBA === 0) {
    e2 = init[0] * (-Math.expm1(-cA * delta) / cA) + init[1] * (-Math.expm1(-cB * delta) / cB) + init[2] * delta;
    sT2 = Math.min(1, Math.max(0, init[0] * Math.exp(-cA * delta) + init[1] * Math.exp(-cB * delta) + init[2]));
  } else {
    const r = expMat3WithIntegral(buildQMat(d, cA, cB), delta, init);
    e2 = r.integralS; sT2 = Math.min(1, Math.max(0, r.state[0] + r.state[1] + r.state[2]));
  }
  return reqFinite(e1 + e2 + sT2 / cAnc, 'expectedTmrcaGenerations');
}

export function evaluateCobraaCtmc(input: CobraaDemographyInput): CobraaCtmcResult {
  const d = validateDemography(input);
  let grid: number[];
  if (input.timeGridGenerations !== undefined) {
    if (!Array.isArray(input.timeGridGenerations) || input.timeGridGenerations.length === 0 || input.timeGridGenerations.length > 512) {
      throw new RangeError('timeGridGenerations must be a non-empty array of length <= 512.');
    }
    grid = denseMap(input.timeGridGenerations, (v, i) => {
      const n = reqFinite(v, `timeGridGenerations[${i}]`);
      if (n < 0) throw new RangeError(`timeGridGenerations[${i}] must be >= 0.`);
      return n;
    });
  } else {
    const tMax = Math.max(d.t2 * 1.5, d.t2 + 4 * d.nAnc);
    grid = [0, d.t1 * 0.5, d.t1, d.t1 + 0.25 * (d.t2 - d.t1), d.t1 + 0.5 * (d.t2 - d.t1), d.t1 + 0.75 * (d.t2 - d.t1), d.t1 + 0.95 * (d.t2 - d.t1), d.t2, tMax];
  }
  const trajectory = grid.map(t => evaluateCobraaIicrAt(input, t));
  const peakIicr = Math.max(...trajectory.map(pt => pt.iicrNe));
  const minStructNe = Math.min(d.nA, d.nB);
  const expTmrca = computeExpectedTmrca(d);
  const isPanmictic = (d.gamma === 0 && d.mAB === 0) || (d.gamma === 1 && d.mBA === 0);
  return Object.freeze({
    nePostAdmixture: z(d.n0), nePopA: z(d.nA), nePopB: z(d.nB), neAncestral: z(d.nAnc),
    admixtureTimeT1: z(d.t1), divergenceTimeT2: z(d.t2), admixtureFractionGamma: z(d.gamma),
    migrationRateAtoB: z(d.mAB), migrationRateBtoA: z(d.mBA), generationTimeYears: z(d.genYr),
    isPanmicticLimit: isPanmictic,
    expectedTmrcaGenerations: z(expTmrca), expectedTmrcaYears: reqFinite(expTmrca * d.genYr, 'expectedTmrcaYears'),
    peakIicrNe: z(peakIicr), peakIicrInflationRatio: reqFinite(peakIicr / minStructNe, 'peakIicrInflationRatio'),
    trajectory: Object.freeze(trajectory),
  });
}

const LANCZOS_C = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
const LOG_FACT = (() => { const t = new Float64Array(128); for (let i = 2; i < 128; i++) t[i] = t[i - 1] + Math.log(i); return t; })();

function logGamma(xx: number): number {
  let x = xx; let tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += LANCZOS_C[j] / ++x;
  return -tmp + Math.log((2.5066282746310005 * ser) / xx);
}

function chiSquareUpperTail(chi2: number, df: number): number {
  if (df <= 0 || chi2 <= 0) return 1;
  const a = df / 2; const x = chi2 / 2; const gln = logGamma(a);
  if (x < a + 1) {
    let ap = a; let sum = 1 / a; let del = sum;
    for (let n = 1; n <= 250; n++) { ap += 1; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-13) break; }
    return Math.min(1, Math.max(0, 1 - sum * Math.exp(-x + a * Math.log(x) - gln)));
  }
  let b = x + 1 - a; let c = 1e30; let d = 1 / b; let h = d;
  for (let i = 1; i <= 250; i++) {
    const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-13) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

function buildAutoTimeEdges(d: ValidatedCobraa, kBins: number): number[] {
  const meanT = computeExpectedTmrca(d);
  const tHi = Math.max(d.t2 * 1.25, meanT * 3.2);
  const tLo = Math.max(1, Math.min(d.t1 > 0 ? d.t1 * 0.25 : meanT * 0.05, meanT * 0.08));
  const edges = [0];
  for (let i = 1; i < kBins; i++) {
    const frac = (i - 1) / Math.max(1, kBins - 2);
    const val = kBins === 2 ? meanT : tLo * Math.pow(tHi / tLo, frac);
    edges.push(val);
  }
  return edges;
}

function runSmcPrimeForwardOrderK(
  d: ValidatedCobraa,
  edges: readonly number[],
  obsHets: readonly number[],
  windowBp: number,
  mu: number,
  rho: number,
  paramCount: number,
): SmcPrimeModelFit {
  const k = edges.length;
  const pi = new Float64Array(k);
  const tau = new Float64Array(k);
  const rProb = new Float64Array(k);
  const aCoef = new Float64Array(k);
  const wCoef = new Float64Array(k);
  const pDiag = new Float64Array(k);
  const sAtEdge = new Float64Array(k + 1);
  for (let i = 0; i < k; i++) sAtEdge[i] = stateAtTime(d, edges[i]).s;
  sAtEdge[k] = 0;

  let piSum = 0;
  for (let i = 0; i < k; i++) {
    pi[i] = Math.max(1e-15, sAtEdge[i] - sAtEdge[i + 1]);
    piSum += pi[i];
    tau[i] = i < k - 1 ? 0.5 * (edges[i] + edges[i + 1]) : edges[i] + 2 * d.nAnc;
    rProb[i] = -Math.expm1(-2 * rho * windowBp * tau[i]);
  }
  for (let i = 0; i < k; i++) pi[i] /= piSum;

  // O(K) prefix integral of 1 / S(u) for exact continuous SMC' upper/lower factors
  let invSPrefix = 0;
  const invSAtEdge = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    invSAtEdge[i] = invSPrefix;
    const tEnd = i < k - 1 ? edges[i + 1] : tau[i];
    const dt = Math.max(0, tEnd - edges[i]);
    const sMid = Math.max(1e-12, stateAtTime(d, edges[i] + 0.5 * dt).s);
    const invSDt = dt / sMid;
    const sNext = i < k - 1 ? sAtEdge[i + 1] : 0;
    wCoef[i] = pi[i] * invSAtEdge[i] + Math.max(0, dt - sNext * invSDt);
    const dtHalf = Math.max(0, tau[i] - edges[i]);
    const sQ = Math.max(1e-12, stateAtTime(d, edges[i] + 0.5 * dtHalf).s);
    aCoef[i] = (invSAtEdge[i] + dtHalf / sQ) / tau[i];
    invSPrefix += invSDt;
  }

  let tailPi = 1;
  let wSumBelow = 0;
  for (let i = 0; i < k; i++) {
    tailPi = Math.max(0, tailPi - pi[i]);
    const offMass = rProb[i] * (wSumBelow / tau[i] + aCoef[i] * tailPi);
    if (offMass > 1) {
      const scale = 1 / offMass;
      rProb[i] *= scale;
      pDiag[i] = 0;
    } else {
      pDiag[i] = Math.max(0, 1 - offMass);
    }
    wSumBelow += wCoef[i];
  }

  const lam = new Float64Array(k); const logLam = new Float64Array(k);
  const rA = new Float64Array(k); const rInvTau = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    lam[i] = Math.max(1e-15, 2 * mu * windowBp * tau[i]); logLam[i] = Math.log(lam[i]);
    rA[i] = rProb[i] * aCoef[i]; rInvTau[i] = rProb[i] / tau[i];
  }
  const alpha = new Float64Array(k); const pred = new Float64Array(k); const logEmit = new Float64Array(k);
  let totalLl = 0;
  for (let t = 0; t < obsHets.length; t++) {
    const y = obsHets[t];
    const logFact = y < 128 ? LOG_FACT[y] : logGamma(y + 1);
    if (t === 0) {
      for (let j = 0; j < k; j++) pred[j] = pi[j];
    } else {
      let lowerPrefix = 0;
      for (let j = 0; j < k; j++) { pred[j] = alpha[j] * pDiag[j] + lowerPrefix * pi[j]; lowerPrefix += alpha[j] * rA[j]; }
      let upperSuffix = 0;
      for (let j = k - 1; j >= 0; j--) { pred[j] += upperSuffix * wCoef[j]; upperSuffix += alpha[j] * rInvTau[j]; }
    }
    let maxLog = -Infinity;
    for (let j = 0; j < k; j++) { const le = y * logLam[j] - lam[j]; logEmit[j] = le; if (le > maxLog) maxLog = le; }
    let norm = 0;
    for (let j = 0; j < k; j++) { const v = pred[j] * Math.exp(logEmit[j] - maxLog); alpha[j] = v; norm += v; }
    totalLl += maxLog - logFact + Math.log(Math.max(1e-300, norm));
    const invNorm = norm > 0 ? 1 / norm : 1 / k;
    for (let j = 0; j < k; j++) alpha[j] = norm > 0 ? alpha[j] * invNorm : 1 / k;
  }

  const ll = reqFinite(totalLl, 'logLikelihood');
  const nObs = Math.max(1, obsHets.length);
  return Object.freeze({
    logLikelihood: z(ll),
    aic: reqFinite(-2 * ll + 2 * paramCount, 'aic'),
    bic: reqFinite(-2 * ll + paramCount * Math.log(nObs), 'bic'),
    timeBinEdges: Object.freeze(edges.map(z)),
    binPriors: Object.freeze(Array.from(pi, z)),
    binMeanTimes: Object.freeze(Array.from(tau, z)),
  });
}

export function evaluateSmcPrimeStructuredLrt(input: SmcPrimeLrtInput): SmcPrimeLrtResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  if (!Array.isArray(input.observedHets) || input.observedHets.length === 0 || input.observedHets.length > COBRAA_IICR_CONSTANTS.maxWindowsL) {
    throw new RangeError(`observedHets must be an array of length in [1, ${COBRAA_IICR_CONSTANTS.maxWindowsL}].`);
  }
  const winBp = reqFinite(input.windowSizeBp, 'windowSizeBp');
  if (winBp <= 0 || winBp > 1e7) throw new RangeError('windowSizeBp must lie in (0, 1e7].');
  let totHets = 0;
  const obs = denseMap(input.observedHets, (v, i) => {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > winBp) {
      throw new RangeError(`observedHets[${i}] must be a safe integer in [0, windowSizeBp].`);
    }
    totHets += v;
    return v;
  });
  const mu = reqFinite(input.mutationRatePerBpPerGen ?? COBRAA_IICR_CONSTANTS.defaultMutationRatePerBpPerGen, 'mutationRatePerBpPerGen');
  const rho = reqFinite(input.recombinationRatePerBpPerGen ?? COBRAA_IICR_CONSTANTS.defaultRecombinationRatePerBpPerGen, 'recombinationRatePerBpPerGen');
  if (mu <= 0 || mu >= 0.1) throw new RangeError('mutationRatePerBpPerGen must lie in (0, 0.1).');
  if (rho < 0 || rho >= 0.1) throw new RangeError('recombinationRatePerBpPerGen must lie in [0, 0.1).');
  const kBins = input.numTimeBinsK ?? 12;
  if (!Number.isSafeInteger(kBins) || kBins < COBRAA_IICR_CONSTANTS.minTimeBinsK || kBins > COBRAA_IICR_CONSTANTS.maxTimeBinsK) {
    throw new RangeError(`numTimeBinsK must be an integer in [${COBRAA_IICR_CONSTANTS.minTimeBinsK}, ${COBRAA_IICR_CONSTANTS.maxTimeBinsK}].`);
  }
  const df = input.extraParametersDf ?? COBRAA_IICR_CONSTANTS.defaultExtraParametersDf;
  if (!Number.isSafeInteger(df) || df < 1 || df > 10) throw new RangeError('extraParametersDf must be an integer in [1, 10].');

  const dAlt = validateDemography(input.structuredModel);
  const nullNe = input.nullPanmicticNe !== undefined ? reqFinite(input.nullPanmicticNe, 'nullPanmicticNe') : dAlt.n0;
  if (nullNe < 0.5) throw new RangeError('nullPanmicticNe must be >= 0.5.');
  const usePopBNull = input.nullPanmicticNe === undefined && dAlt.gamma === 1;
  const dNull: ValidatedCobraa = {
    n0: nullNe, nA: input.nullPanmicticNe !== undefined ? nullNe : dAlt.nA,
    nB: usePopBNull ? dAlt.nB : nullNe, nAnc: input.nullPanmicticNe !== undefined ? nullNe : dAlt.nAnc,
    t1: dAlt.t1, t2: dAlt.t2, gamma: usePopBNull ? 1 : 0, mAB: 0, mBA: 0, genYr: dAlt.genYr,
  };
  const edges = buildAutoTimeEdges(dAlt, kBins);
  const structuredFit = runSmcPrimeForwardOrderK(dAlt, edges, obs, winBp, mu, rho, 3 + df);
  const panmicticNullFit = runSmcPrimeForwardOrderK(dNull, edges, obs, winBp, mu, rho, 3);
  const rawLrt = reqFinite(2 * (structuredFit.logLikelihood - panmicticNullFit.logLikelihood), 'lrtStatistic');
  const lrt = z(Math.max(0, rawLrt));
  const pVal = chiSquareUpperTail(lrt, df);
  return Object.freeze({
    numWindowsL: obs.length, numTimeBinsK: kBins, windowSizeBp: z(winBp), totalObservedHets: totHets,
    structuredFit, panmicticNullFit, lrtStatistic: lrt, degreesOfFreedom: df, pValue: z(pVal),
    deltaAic: reqFinite(structuredFit.aic - panmicticNullFit.aic, 'deltaAic'),
    deltaBic: reqFinite(structuredFit.bic - panmicticNullFit.bic, 'deltaBic'),
    structuredFavoredAt05: pVal <= 0.05 && rawLrt > 0,
    prefixSumOrderK: true,
  });
}
