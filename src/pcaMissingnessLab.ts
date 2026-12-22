/**
 * Probabilistic SmartPCA missing-data projection covariance (`Sigma_P`),
 * pseudohaploid variance inflation (`f_out = 1.86`), 68/95/99% confidence
 * ellipses, and 8 AADR Table 1 benchmarks (`./pca-missingness-lab`,
 * N23-GEN-01 / m93-s23-gen-pca-missingness).
 *
 * Implements Zabel et al. (BMC Genomics 2025, DOI 10.1186/s12864-025-11728-1)
 * Eqs. (5)/(10)/(15)/(22)-(24) with Skeptic-hardened omission of the overshooting
 * `(M - 1) / (M - P - 2)` Wishart factor (`isotropicHaarApproximation: true`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, strictly `<= 360` LOC, deep-frozen
 * `-0`-normalized outputs, strictly non-clinical archaeogenetic QC.
 */

import type { CitationRecord } from './types.js';

export interface ConfidenceEllipse2d {
  readonly confidenceLevel: number; readonly chi2Quantile: number;
  readonly semiMajor: number; readonly semiMinor: number;
  readonly angleRad: number; readonly angleDeg: number; readonly area: number;
}
export interface ConfidenceEllipseSet2d {
  readonly eig1: number; readonly eig2: number;
  readonly p68: ConfidenceEllipse2d; readonly p95: ConfidenceEllipse2d; readonly p99: ConfidenceEllipse2d;
}
export interface ExactPcaMissingnessInput {
  readonly vP: readonly (readonly number[])[]; readonly vQ: readonly (readonly number[])[];
  readonly lambdaQ: readonly number[]; readonly fOut?: number | readonly number[];
  readonly fIn?: readonly number[]; readonly mahalanobisDistance?: number;
}
export interface ExactPcaMissingnessResult {
  readonly observedLociM: number; readonly displayedAxesP: number; readonly orthogonalAxesQ: number;
  readonly gramConditionNumber: number; readonly fOutVector: readonly number[]; readonly maxFOut: number;
  readonly sigmaP: readonly (readonly number[])[]; readonly ellipses: ConfidenceEllipseSet2d;
  readonly oodWarning: boolean; readonly isotropicHaarApproximation: false;
}
export interface ExpectedPcaMissingnessInput {
  readonly effectiveIndependentLoci: number; readonly missingRate: number; readonly lambdaQ: readonly number[];
  readonly fOut?: number | readonly number[]; readonly displayedAxesP?: number; readonly mahalanobisDistance?: number;
}
export interface ExpectedPcaMissingnessResult {
  readonly effectiveIndependentLoci: number; readonly missingRate: number; readonly observedFraction: number;
  readonly impliedObservedLociM: number; readonly displayedAxesP: number; readonly weightedEigenvalueSum: number;
  readonly expectedDiagVariance: number; readonly sigmaP: readonly (readonly number[])[];
  readonly ellipses: ConfidenceEllipseSet2d; readonly oodWarning: boolean;
  readonly isotropicHaarApproximation: true; readonly wishartOvershootOmitted: true;
}
export interface AadrPcaBenchmarkSample {
  readonly sampleId: string; readonly observedCoveragePct: number; readonly missingRate: number;
  readonly observedSnps: number; readonly tier: 'sparse' | 'high_coverage';
}

const z = (x: number): number => (x === 0 ? 0 : x); const denseMap = <T, U>(a: readonly T[], f: (v: T, i: number) => U): U[] => { const o = new Array<U>(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], i); return o; };
const reqFinite = (v: number, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
};
const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord =>
  Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const PCA_MISSINGNESS_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalArchaeogeneticsQcOnly: true,
  noG25Fabrication: true,
  notice: 'Strictly non-clinical ancient-DNA SmartPCA missing-data uncertainty quantification. Does not fabricate G25 coordinates or make clinical claims.',
});

export const PCA_MISSINGNESS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.zabel2025bmcgenomics = cit('zabel2025bmcgenomics', 'Zabel, S., Breitling, S., Posth, C., Nieselt, K.', 2025, 'A probabilistic approach to visualize the effect of missing data on PCA in ancient human genomics', 'BMC Genomics 26:537', '10.1186/s12864-025-11728-1');
  return Object.freeze(rec);
})();

export const PCA_MISSINGNESS_CONSTANTS = Object.freeze({
  totalHumanOriginsSnps: 540247, defaultAncientPseudohaploidFOut: 1.86,
  oodFOutThreshold: 2.5, oodMahalanobisThreshold: 4.0,
  maxGramConditionNumber: 1e8, maxExactLociM: 4000,
  chi2Quantiles2d: Object.freeze({ p68: 2.295749, p95: 5.991465, p99: 9.21034 }),
});

const HO_SNPS = PCA_MISSINGNESS_CONSTANTS.totalHumanOriginsSnps;
export const AADR_TABLE1_PCA_BENCHMARKS: readonly AadrPcaBenchmarkSample[] = Object.freeze(
  ([['STR266b', 4.0, 'sparse'], ['I2014', 1.7, 'sparse'], ['VK470', 2.1, 'sparse'], ['cth842', 2.8, 'sparse'], ['I7207', 70.2, 'high_coverage'], ['I4884', 76.3, 'high_coverage'], ['I6531', 70.8, 'high_coverage'], ['I11710', 77.9, 'high_coverage']] as const)
    .map(([sampleId, pct, tier]) => Object.freeze({ sampleId, observedCoveragePct: pct, missingRate: z(1 - pct / 100), observedSnps: Math.round((pct / 100) * HO_SNPS), tier })),
);

function freezeMatrix(mat: number[][]): readonly (readonly number[])[] {
  return Object.freeze(mat.map(r => Object.freeze(r.map(z))));
}

function choleskySolveSmall(g: number[][], rhs: number[][]): { invTimesRhs: number[][]; cond: number } {
  const p = g.length;
  const q = rhs[0].length;
  const l = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < p; i++) {
    for (let j = 0; j <= i; j++) {
      let s = g[i][j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(s > 1e-15)) throw new RangeError('ILL_CONDITIONED_PROJECTION: V_P* Gram matrix is singular or non-PSD.');
        l[i][j] = Math.sqrt(s);
      } else {
        l[i][j] = s / l[j][j];
      }
    }
  }
  const solveCol = (b: number[]): number[] => {
    const y = new Array<number>(p).fill(0);
    for (let i = 0; i < p; i++) {
      let s = b[i];
      for (let k = 0; k < i; k++) s -= l[i][k] * y[k];
      y[i] = s / l[i][i];
    }
    const x = new Array<number>(p).fill(0);
    for (let i = p - 1; i >= 0; i--) {
      let s = y[i];
      for (let k = i + 1; k < p; k++) s -= l[k][i] * x[k];
      x[i] = s / l[i][i];
    }
    return x;
  };

  let normG = 0;
  let normInv = 0;
  for (let j = 0; j < p; j++) {
    let cg = 0;
    for (let i = 0; i < p; i++) cg += Math.abs(g[i][j]);
    if (cg > normG) normG = cg;
    const e = new Array<number>(p).fill(0);
    e[j] = 1;
    const invCol = solveCol(e);
    let ci = 0;
    for (let i = 0; i < p; i++) ci += Math.abs(invCol[i]);
    if (ci > normInv) normInv = ci;
  }
  const cond = normG * normInv;
  if (!Number.isFinite(cond) || cond >= PCA_MISSINGNESS_CONSTANTS.maxGramConditionNumber) {
    throw new RangeError(`ILL_CONDITIONED_PROJECTION: cond(V_P*^T V_P*) = ${cond} exceeds 1e8.`);
  }

  const out = Array.from({ length: p }, () => new Array<number>(q).fill(0));
  for (let c = 0; c < q; c++) {
    const col = rhs.map(row => row[c]);
    const sol = solveCol(col);
    for (let r = 0; r < p; r++) out[r][c] = sol[r];
  }
  return { invTimesRhs: out, cond };
}

export function computeConfidenceEllipses2d(sigma2x2: readonly (readonly number[])[]): ConfidenceEllipseSet2d {
  if (!Array.isArray(sigma2x2) || sigma2x2.length < 2 || !Array.isArray(sigma2x2[0]) || !Array.isArray(sigma2x2[1]) || sigma2x2[0].length < 2 || sigma2x2[1].length < 2) {
    throw new RangeError('sigma2x2 must be at least a 2x2 matrix.');
  }
  const a = reqFinite(sigma2x2[0][0], 'sigma[0][0]');
  const b01 = reqFinite(sigma2x2[0][1], 'sigma[0][1]');
  const b10 = reqFinite(sigma2x2[1][0], 'sigma[1][0]');
  if (Math.abs(b01 - b10) > 1e-9 * Math.max(1, Math.abs(b01), Math.abs(b10))) throw new RangeError('sigma2x2 must be symmetric.');
  const b = 0.5 * (b01 + b10);
  const c = reqFinite(sigma2x2[1][1], 'sigma[1][1]');
  const sc = Math.max(1, Math.abs(a), Math.abs(c), Math.abs(b));
  const sa = a / sc; const sb = b / sc; const sc2 = c / sc;
  if (a < -1e-12 * sc || c < -1e-12 * sc || sa * sc2 - sb * sb < -1e-12 * Math.max(1, Math.abs(sa * sc2))) {
    throw new RangeError('sigma2x2 must be symmetric positive semi-definite.');
  }
  const tr = Math.max(0, sa) + Math.max(0, sc2);
  const disc = Math.hypot(sa - sc2, 2 * sb);
  const eig1 = reqFinite(Math.max(0, 0.5 * (tr + disc) * sc), 'eig1');
  const eig2 = reqFinite(Math.max(0, 0.5 * (tr - disc) * sc), 'eig2');
  const theta = Math.abs(b) < 1e-18 && Math.abs(a - c) < 1e-18 ? 0 : 0.5 * Math.atan2(2 * b, a - c);
  const mk = (conf: number, q: number): ConfidenceEllipse2d => {
    const sMaj = reqFinite(Math.sqrt(q * eig1), 'semiMajor');
    const sMin = reqFinite(Math.sqrt(q * eig2), 'semiMinor');
    return Object.freeze({
      confidenceLevel: conf, chi2Quantile: q, semiMajor: z(sMaj), semiMinor: z(sMin),
      angleRad: z(theta), angleDeg: z((theta * 180) / Math.PI), area: reqFinite(Math.PI * sMaj * sMin, 'area'),
    });
  };
  const q = PCA_MISSINGNESS_CONSTANTS.chi2Quantiles2d;
  return Object.freeze({ eig1: z(eig1), eig2: z(eig2), p68: mk(0.6827, q.p68), p95: mk(0.95, q.p95), p99: mk(0.99, q.p99) });
}

function resolveFOut(q: number, fOut?: number | readonly number[]): number[] {
  if (fOut === undefined) return new Array<number>(q).fill(PCA_MISSINGNESS_CONSTANTS.defaultAncientPseudohaploidFOut);
  if (typeof fOut === 'number') {
    const v = reqFinite(fOut, 'fOut');
    if (v <= 0) throw new RangeError('fOut must be > 0.');
    return new Array<number>(q).fill(v);
  }
  if (!Array.isArray(fOut) || fOut.length !== q) throw new RangeError(`fOut array must have length ${q}.`);
  return denseMap(fOut, (v, i) => {
    const n = reqFinite(v, `fOut[${i}]`);
    if (n <= 0) throw new RangeError(`fOut[${i}] must be > 0.`);
    return n;
  });
}

export function computeExactPcaMissingness(input: ExactPcaMissingnessInput): ExactPcaMissingnessResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  if (!Array.isArray(input.vP) || !Array.isArray(input.vQ) || !Array.isArray(input.lambdaQ)) {
    throw new RangeError('vP, vQ, and lambdaQ must be arrays.');
  }
  const m = input.vP.length;
  const p = m > 0 && Array.isArray(input.vP[0]) ? input.vP[0].length : 0;
  const q = input.lambdaQ.length;
  if (p < 2 || p > 3) throw new RangeError('displayedAxesP (columns of vP) must be 2 or 3.');
  if (q < 1 || input.vQ.length !== m) throw new RangeError('vQ must have same row count M as vP and >= 1 column.');
  if (m < p + 3) throw new RangeError(`UNDERDETERMINED_PROJECTION: require M >= P + 3 (got M=${m}, P=${p}).`);
  if (m > PCA_MISSINGNESS_CONSTANTS.maxExactLociM) {
    throw new RangeError(`Observed loci M=${m} exceeds exact-mode cap ${PCA_MISSINGNESS_CONSTANTS.maxExactLociM}.`);
  }

  for (let i = 0; i < m; i++) {
    if (!Array.isArray(input.vP[i]) || input.vP[i].length !== p) throw new RangeError(`vP[${i}] must have length ${p}.`);
    if (!Array.isArray(input.vQ[i]) || input.vQ[i].length !== q) throw new RangeError(`vQ[${i}] must have length ${q}.`);
    for (let j = 0; j < p; j++) reqFinite(input.vP[i][j], `vP[${i}][${j}]`);
    for (let j = 0; j < q; j++) reqFinite(input.vQ[i][j], `vQ[${i}][${j}]`);
  }
  const lamQ = denseMap(input.lambdaQ, (v, i) => {
    const n = reqFinite(v, `lambdaQ[${i}]`);
    if (n < 0) throw new RangeError(`lambdaQ[${i}] must be >= 0.`);
    return n;
  });

  let fOutVec: number[];
  if (input.fIn !== undefined) {
    if (!Array.isArray(input.fIn) || input.fIn.length !== m) throw new RangeError(`fIn must have length ${m}.`);
    const fInClean = denseMap(input.fIn, (v, i) => {
      const n = reqFinite(v, `fIn[${i}]`);
      if (n <= 0) throw new RangeError(`fIn[${i}] must be > 0.`);
      return n;
    });
    fOutVec = new Array<number>(q).fill(0);
    for (let j = 0; j < q; j++) {
      let num = 0;
      let den = 0;
      for (let i = 0; i < m; i++) {
        const sq = input.vQ[i][j] * input.vQ[i][j];
        num += sq * fInClean[i];
        den += sq;
      }
      fOutVec[j] = den > 1e-15 ? num / den : PCA_MISSINGNESS_CONSTANTS.defaultAncientPseudohaploidFOut;
    }
  } else {
    fOutVec = resolveFOut(q, input.fOut);
  }

  const gram = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const cross = Array.from({ length: p }, () => new Array<number>(q).fill(0));
  for (let i = 0; i < m; i++) {
    for (let a = 0; a < p; a++) {
      const va = input.vP[i][a];
      for (let b = 0; b < p; b++) gram[a][b] += va * input.vP[i][b];
      for (let c = 0; c < q; c++) cross[a][c] += va * input.vQ[i][c];
    }
  }

  const { invTimesRhs: negAp, cond } = choleskySolveSmall(gram, cross);
  const sigma = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a++) {
    for (let b = a; b < p; b++) {
      let s = 0;
      for (let c = 0; c < q; c++) s += negAp[a][c] * fOutVec[c] * lamQ[c] * negAp[b][c];
      const fs = reqFinite(s, `sigmaP[${a}][${b}]`);
      sigma[a][b] = fs;
      sigma[b][a] = fs;
    }
  }
  const maxFOut = Math.max(...fOutVec);
  const mahal = input.mahalanobisDistance !== undefined ? reqFinite(input.mahalanobisDistance, 'mahalanobisDistance') : 0;
  if (mahal < 0) throw new RangeError('mahalanobisDistance must be >= 0.');

  return Object.freeze({
    observedLociM: m,
    displayedAxesP: p,
    orthogonalAxesQ: q,
    gramConditionNumber: z(cond),
    fOutVector: Object.freeze(fOutVec.map(z)),
    maxFOut: z(maxFOut),
    sigmaP: freezeMatrix(sigma),
    ellipses: computeConfidenceEllipses2d(sigma),
    oodWarning: maxFOut > PCA_MISSINGNESS_CONSTANTS.oodFOutThreshold || mahal > PCA_MISSINGNESS_CONSTANTS.oodMahalanobisThreshold,
    isotropicHaarApproximation: false,
  });
}

export function computeExpectedPcaMissingness(input: ExpectedPcaMissingnessInput): ExpectedPcaMissingnessResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const dEff = reqFinite(input.effectiveIndependentLoci, 'effectiveIndependentLoci');
  const r = reqFinite(input.missingRate, 'missingRate');
  const p = input.displayedAxesP ?? 2;
  if (!Number.isSafeInteger(p) || p < 2 || p > 3) throw new RangeError('displayedAxesP must be 2 or 3.');
  if (dEff <= p + 2) throw new RangeError('effectiveIndependentLoci must exceed displayedAxesP + 2.');
  if (r < 0 || r >= 1) throw new RangeError('missingRate must lie in [0, 1).');
  const impliedM = Math.round((1 - r) * dEff);
  if (impliedM < p + 3) {
    throw new RangeError(`UNDERDETERMINED_PROJECTION: implied observed loci M=${impliedM} < P + 3.`);
  }
  if (!Array.isArray(input.lambdaQ) || input.lambdaQ.length === 0) {
    throw new RangeError('lambdaQ must be a non-empty array.');
  }
  const lamQ = denseMap(input.lambdaQ, (v, i) => {
    const n = reqFinite(v, `lambdaQ[${i}]`);
    if (n < 0) throw new RangeError(`lambdaQ[${i}] must be >= 0.`);
    return n;
  });
  const fOutVec = resolveFOut(lamQ.length, input.fOut);
  let weightedSum = 0;
  for (let i = 0; i < lamQ.length; i++) weightedSum = reqFinite(weightedSum + reqFinite(fOutVec[i] * lamQ[i], 'fOut*lambdaQ'), 'weightedEigenvalueSum');

  const diagVar = r === 0 ? 0 : reqFinite((r / ((1 - r) * (dEff - 1))) * weightedSum, 'expectedDiagVariance');
  const sigma = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? z(diagVar) : 0)));
  const maxFOut = Math.max(...fOutVec);
  const mahal = input.mahalanobisDistance !== undefined ? reqFinite(input.mahalanobisDistance, 'mahalanobisDistance') : 0;
  if (mahal < 0) throw new RangeError('mahalanobisDistance must be >= 0.');

  return Object.freeze({
    effectiveIndependentLoci: z(dEff),
    missingRate: z(r),
    observedFraction: z(1 - r),
    impliedObservedLociM: impliedM,
    displayedAxesP: p,
    weightedEigenvalueSum: z(weightedSum),
    expectedDiagVariance: z(diagVar),
    sigmaP: freezeMatrix(sigma),
    ellipses: computeConfidenceEllipses2d(sigma),
    oodWarning: maxFOut > PCA_MISSINGNESS_CONSTANTS.oodFOutThreshold || mahal > PCA_MISSINGNESS_CONSTANTS.oodMahalanobisThreshold,
    isotropicHaarApproximation: true,
    wishartOvershootOmitted: true,
  });
}
