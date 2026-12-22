/**
 * Multi-Ancestry Regulatory Fine-Mapping (`MultiSuSiE`) exact nonsingular Woodbury `z_j`-form
 * Iterative Bayesian Stepwise Selection (`IBSS`), `PIP` and `CS_95` credible sets, explicit
 * singular/non-PSD/ill-conditioned LD matrix guards, and multi-population LD 4th-moment
 * breakage diagnostics (`./multi-ancestry-finemap`, N21-GEN-06 / m87-s21-gen-multisuise-finemap).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical evolutionary cis-regulatory demonstration loci.
 */

import type { CitationRecord } from './types.js';

export interface LdMatrixValidationOptions {
  readonly rejectSingular?: boolean;
  readonly maxConditionNumber?: number;
}

export interface LdMatrixValidationResult {
  readonly dimension: number;
  readonly minEigenvalue: number;
  readonly maxEigenvalue: number;
  readonly conditionNumber: number;
  readonly isPositiveSemiDefinite: boolean;
  readonly isSingular: boolean;
  readonly isIllConditioned: boolean;
}

export interface WoodburySingleEffectResult {
  readonly logBf: number;
  readonly logDet: number;
  readonly posteriorMean: readonly number[];
  readonly posteriorVarianceDiag: readonly number[];
}

export interface LdFourthMomentDiagnostic {
  readonly perAncestryMeanR4: readonly number[];
  readonly crossAncestryMinR4: number;
  readonly crossAncestryBreakageRatio: number;
}

export interface MultiAncestryFinemapInput {
  readonly ancestryLabels?: readonly string[];
  readonly snpLabels?: readonly string[];
  readonly zScoresByAncestry: readonly (readonly number[])[];
  readonly ldMatrices: readonly (readonly (readonly number[])[])[];
  readonly sampleSizes: readonly number[];
  readonly missingMask?: readonly (readonly boolean[])[];
  readonly maxEffectsL?: number;
  readonly priorVariance?: number;
  readonly priorCorrelation?: number;
  readonly coverage?: number;
  readonly minAbsCorr?: number;
  readonly maxIterations?: number;
  readonly tolerance?: number;
  readonly ridgeLambda?: number;
}

export interface CredibleSetResult {
  readonly effectIndex: number;
  readonly snpIndices: readonly number[];
  readonly snpLabels: readonly string[];
  readonly size: number;
  readonly coverageAchieved: number;
  readonly minAbsCorr: number;
  readonly purityPassed: boolean;
}

export interface SingleAncestryBaseline {
  readonly ancestryLabel: string;
  readonly topSnpIndex: number;
  readonly topPip: number;
  readonly primaryCsSize: number;
  readonly credibleSetCount: number;
}

export interface MultiAncestryFinemapResult {
  readonly ancestryCount: number;
  readonly snpCount: number;
  readonly maxEffectsL: number;
  readonly iterations: number;
  readonly converged: boolean;
  readonly pips: readonly number[];
  readonly alphaByEffect: readonly (readonly number[])[];
  readonly credibleSets: readonly CredibleSetResult[];
  readonly singleAncestryBaselines: readonly SingleAncestryBaseline[];
  readonly meanSingleAncestryCsSize: number;
  readonly multiAncestryPrimaryCsSize: number;
  readonly csShrinkageRatio: number;
  readonly ldValidation: readonly LdMatrixValidationResult[];
  readonly ldFourthMomentDiagnostic: LdFourthMomentDiagnostic;
}

export interface EvolutionaryFinemapPreset {
  readonly id: 'OCA2_HERC2' | 'SLC24A5' | 'EDAR' | 'DARC_ACKR1';
  readonly locus: string;
  readonly summary: string;
  readonly causalSnpIndex: number;
  readonly primaryDoi: string;
  readonly input: MultiAncestryFinemapInput;
}

const z0 = (v: number): number => (v === 0 ? 0 : v);
const MAX_SNPS = 64 as const;
const MAX_ANCESTRIES = 4 as const;
const MAX_EFFECTS = 5 as const;

function deepFreeze<T>(v: T): Readonly<T> {
  if (v === null || typeof v !== 'object') return v;
  if (!Object.isFrozen(v)) Object.freeze(v);
  for (const k of Reflect.ownKeys(v as object)) {
    const ch = (v as Record<PropertyKey, unknown>)[k];
    if (ch !== null && typeof ch === 'object' && !Object.isFrozen(ch)) deepFreeze(ch);
  }
  return v;
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const MULTI_ANCESTRY_FINEMAP_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.rossen2026multisusie = cit(
    'rossen2026multisusie',
    'Rossen, J., Shi, H., Strober, B. J., et al.',
    2026,
    'MultiSuSiE improves multi-ancestry fine-mapping in All of Us whole-genome sequencing data',
    'Nature Genetics 58(1):67-76',
    '10.1038/s41588-025-02450-5',
  );
  rec.wang2020susie = cit(
    'wang2020susie',
    'Wang, G., Sarkar, A., Carbonetto, P., & Stephens, M.',
    2020,
    'A Simple New Approach to Variable Selection in Regression, with Application to Genetic Fine Mapping',
    'Journal of the Royal Statistical Society Series B 82(5):1273-1300',
    '10.1111/rssb.12388',
  );
  rec.zou2022susierss = cit(
    'zou2022susierss',
    'Zou, Y., Carbonetto, P., Wang, G., & Stephens, M.',
    2022,
    'Fine-mapping from summary data with the "Sum of Single Effects" model',
    'PLOS Genetics 18(7):e1010299',
    '10.1371/journal.pgen.1010299',
  );
  rec.yuan2024susiex = cit(
    'yuan2024susiex',
    'Yuan, K., Longchamps, R. J., Pardiñas, A. F., et al.',
    2024,
    'Fine-mapping across diverse ancestries drives the discovery of putative causal variants',
    'Nature Genetics 56:1110-1120',
    '10.1038/s41588-024-01870-z',
  );
  return Object.freeze(rec);
})();

export const MULTI_ANCESTRY_FINEMAP_GUARD = deepFreeze({
  nonClinicalEducationalOnly: true as const,
  clinicalClaimsPermitted: false as const,
  embargoGuardRuleId: 'H8-B-01' as const,
  maxSnps: MAX_SNPS,
  maxAncestries: MAX_ANCESTRIES,
  maxEffectsL: MAX_EFFECTS,
});

/** Scale-invariant symmetric Jacobi eigendecomposition returning ascending (values, vectors[row][col]). */
function symmetricEigenDecomp(mat: readonly (readonly number[])[]): { values: number[]; vectors: Float64Array[] } {
  const n = mat.length;
  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = Math.abs(mat[i][j]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  const V = Array.from({ length: n }, (_, i) => {
    const row = new Float64Array(n);
    row[i] = 1;
    return row;
  });
  if (maxAbs === 0) return { values: new Array<number>(n).fill(0), vectors: V };
  const A = Array.from({ length: n }, (_, i) => Float64Array.from(mat[i], v => v / maxAbs));
  const maxSweeps = Math.max(40, n * 6);
  for (let sw = 0; sw < maxSweeps; sw++) {
    let offMax = 0;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p][q];
        const absApq = Math.abs(apq);
        if (absApq > offMax) offMax = absApq;
        if (absApq <= 1e-15) continue;
        const tau = (A[q][q] - A[p][p]) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.hypot(1, tau)) : -1 / (-tau + Math.hypot(1, tau));
        const c = 1 / Math.hypot(1, t);
        const s = t * c;
        const app = A[p][p];
        const aqq = A[q][q];
        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;
        for (let r = 0; r < n; r++) {
          if (r === p || r === q) continue;
          const arp = A[r][p];
          const arq = A[r][q];
          A[r][p] = c * arp - s * arq;
          A[p][r] = A[r][p];
          A[r][q] = s * arp + c * arq;
          A[q][r] = A[r][q];
        }
        for (let r = 0; r < n; r++) {
          const vrp = V[r][p];
          const vrq = V[r][q];
          V[r][p] = c * vrp - s * vrq;
          V[r][q] = s * vrp + c * vrq;
        }
      }
    }
    if (offMax <= 1e-14) break;
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[a][a] - A[b][b]);
  const values = order.map(idx => A[idx][idx] * maxAbs);
  const vectors = Array.from({ length: n }, (_, r) => {
    const row = new Float64Array(n);
    for (let c = 0; c < n; c++) row[c] = V[r][order[c]];
    return row;
  });
  return { values, vectors };
}

function symmetricEigenvalues(mat: readonly (readonly number[])[]): number[] {
  return symmetricEigenDecomp(mat).values;
}

/**
 * Validate a square LD correlation matrix fail-closed: checks finiteness, symmetry,
 * unit diagonal, correlation bounds `[-1, 1]`, PSD eigenvalues, and singularity/conditioning.
 */
export function validateLdMatrix(
  R: readonly (readonly number[])[],
  options: LdMatrixValidationOptions = {},
): LdMatrixValidationResult {
  if (!Array.isArray(R) || R.length < 1 || R.length > MAX_SNPS) {
    throw new RangeError(`LD matrix dimension must be in [1, ${MAX_SNPS}]`);
  }
  const p = R.length;
  for (let i = 0; i < p; i++) {
    if (!Array.isArray(R[i]) || R[i].length !== p) throw new RangeError('LD matrix must be square');
    for (let j = 0; j < p; j++) {
      const v = R[i][j];
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`Non-finite LD entry at (${i}, ${j})`);
      if (Math.abs(v) > 1) throw new RangeError(`LD entry (${i}, ${j}) = ${v} outside [-1, 1]`);
    }
    if (Math.abs(R[i][i] - 1) > 1e-6) throw new RangeError(`LD diagonal (${i}, ${i}) must equal 1`);
  }
  for (let i = 0; i < p; i++) {
    for (let j = i + 1; j < p; j++) {
      if (Math.abs(R[i][j] - R[j][i]) > 1e-6) throw new RangeError(`LD matrix asymmetric at (${i}, ${j})`);
    }
  }
  const evs = symmetricEigenvalues(R);
  const minEv = evs[0];
  const maxEv = evs[p - 1];
  if (minEv < -1e-12) throw new RangeError(`LD matrix is not positive semi-definite (min eigenvalue = ${minEv})`);
  const isSingular = minEv < 1e-8;
  const cond = minEv > 1e-12 ? maxEv / minEv : 1e12;
  const maxCond = options.maxConditionNumber ?? 1e6;
  const isIllConditioned = isSingular || cond > maxCond;
  if (options.rejectSingular === true && isSingular) {
    throw new RangeError(`Singular LD matrix rejected (min eigenvalue = ${minEv})`);
  }
  return deepFreeze({
    dimension: p,
    minEigenvalue: z0(minEv),
    maxEigenvalue: z0(maxEv),
    conditionNumber: z0(cond),
    isPositiveSemiDefinite: minEv >= -1e-12,
    isSingular,
    isIllConditioned,
  });
}

/**
 * Exact nonsingular Woodbury `z_j`-form MultiSuSiE single-effect log Bayes factor evaluated
 * analytically in the eigenbasis of `S_tilde = diag(sqrt(w_j)) * V * diag(sqrt(w_j))`:
 * `log det(I_K + S_tilde) = sum_k log1p(lambda_k)`,
 * `z_j^T (I_K - (I_K + S_tilde)^{-1}) z_j = sum_k (q_k^T z_j)^2 * (lambda_k / (1 + lambda_k))`.
 * Strictly nonsingular when `w_{j,k} = 0` and immune to `1 + w*v` float64 identity absorption.
 */
export function computeWoodburySingleEffectLogBf(
  zJ: readonly number[],
  wJ: readonly number[],
  priorCovV: readonly (readonly number[])[],
): WoodburySingleEffectResult {
  if (!Array.isArray(zJ) || !Array.isArray(wJ) || !Array.isArray(priorCovV) || zJ.length < 1 || zJ.length > MAX_ANCESTRIES) {
    throw new RangeError(`Ancestry dimension K must be in [1, ${MAX_ANCESTRIES}]`);
  }
  const K = zJ.length;
  if (wJ.length !== K || priorCovV.length !== K) throw new RangeError('Mismatched K dimensions in Woodbury BF');
  const sqrtW = new Array<number>(K);
  for (let k = 0; k < K; k++) {
    if (typeof zJ[k] !== 'number' || !Number.isFinite(zJ[k]) || Math.abs(zJ[k]) > 1e6) {
      throw new RangeError(`Invalid or out-of-range zJ[${k}]`);
    }
    if (typeof wJ[k] !== 'number' || !Number.isFinite(wJ[k]) || wJ[k] < 0 || wJ[k] > 1e12) {
      throw new RangeError(`Invalid or out-of-range wJ[${k}]`);
    }
    sqrtW[k] = Math.sqrt(wJ[k]);
    if (!Array.isArray(priorCovV[k]) || priorCovV[k].length !== K) throw new RangeError('priorCovV must be KxK');
    for (let m = 0; m < K; m++) {
      if (typeof priorCovV[k][m] !== 'number' || !Number.isFinite(priorCovV[k][m]) || Math.abs(priorCovV[k][m]) > 1e6) {
        throw new RangeError(`Invalid or out-of-range priorCovV[${k}][${m}]`);
      }
    }
  }
  for (let k = 0; k < K; k++) {
    if (priorCovV[k][k] < 0) throw new RangeError(`priorCovV[${k}][${k}] diagonal variance must be >= 0`);
    for (let m = k + 1; m < K; m++) {
      if (Math.abs(priorCovV[k][m] - priorCovV[m][k]) > 1e-8) throw new RangeError('priorCovV must be symmetric');
      if (priorCovV[k][m] * priorCovV[k][m] > priorCovV[k][k] * priorCovV[m][m] * (1 + 1e-13) + 1e-30) {
        throw new RangeError(`priorCovV violates Cauchy-Schwarz PSD bound at (${k}, ${m})`);
      }
    }
  }
  const vEig = symmetricEigenDecomp(priorCovV);
  const evV = vEig.values;
  if (evV[0] < -1e-13 * Math.max(1e-12, evV[K - 1])) throw new RangeError('priorCovV must be positive semi-definite');

  // Factor V = B * B^T where B[:, c] = U_V[:, c] * sqrt(max(0, gamma_c))
  const B: number[][] = Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, c) => (evV[c] > 0 ? vEig.vectors[i][c] * Math.sqrt(evV[c]) : 0)),
  );
  // Eigendecompose C = B^T * diag(wJ) * B = P * diag(lam) * P^T (symmetric PSD)
  const C: number[][] = Array.from({ length: K }, (_, a) =>
    Array.from({ length: K }, (_, b) => {
      let s = 0;
      for (let i = 0; i < K; i++) s += B[i][a] * wJ[i] * B[i][b];
      return s;
    }),
  );
  const cEig = symmetricEigenDecomp(C);
  const lam = cEig.values.map(v => (v > 0 ? v : 0));
  const P = cEig.vectors;

  // BP = B * P; t_c = sum_i sqrtW[i] * BP[i][c] * zEff[i] (zeroes unobserved w_k === 0)
  const BP: number[][] = Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, c) => {
      let s = 0;
      for (let m = 0; m < K; m++) s += B[i][m] * P[m][c];
      return s;
    }),
  );
  const zEff = zJ.map((v, k) => (wJ[k] === 0 ? 0 : v));
  let logDet = 0;
  let quad = 0;
  const tScaled = new Array<number>(K);
  for (let c = 0; c < K; c++) {
    const lc = lam[c];
    logDet += Math.log1p(lc);
    let tc = 0;
    for (let i = 0; i < K; i++) tc += sqrtW[i] * BP[i][c] * zEff[i];
    const inv = 1 / (1 + lc);
    tScaled[c] = tc * inv;
    quad += tc * tScaled[c];
  }
  const logBf = -0.5 * logDet + 0.5 * quad;
  if (!Number.isFinite(logBf)) throw new RangeError('Woodbury logBf overflowed to non-finite value');

  // Zero-subtraction exact posterior mean and diagonal variance:
  // mu[k] = sum_c BP[k][c] * t_c / (1 + lam_c); Sigma[k,k] = sum_c BP[k][c]^2 / (1 + lam_c)
  const postMean = new Array<number>(K).fill(0);
  const postVarDiag = new Array<number>(K).fill(0);
  for (let k = 0; k < K; k++) {
    let mAcc = 0;
    let vAcc = 0;
    for (let c = 0; c < K; c++) {
      const bkc = BP[k][c];
      mAcc += bkc * tScaled[c];
      vAcc += (bkc * bkc) / (1 + lam[c]);
    }
    postMean[k] = z0(mAcc);
    postVarDiag[k] = z0(vAcc);
  }
  return deepFreeze({ logBf: z0(logBf), logDet: z0(logDet), posteriorMean: postMean, posteriorVarianceDiag: postVarDiag });
}

/** Measure how multi-ancestry LD diversity breaks high-LD blocks via 4th-moment `r^4` averages. */
export function computeMultiPopulationLdFourthMoment(
  ldMatrices: readonly (readonly (readonly number[])[])[],
): LdFourthMomentDiagnostic {
  if (!Array.isArray(ldMatrices) || ldMatrices.length < 1 || ldMatrices.length > MAX_ANCESTRIES) {
    throw new RangeError(`ldMatrices must contain between 1 and ${MAX_ANCESTRIES} matrices`);
  }
  const K = ldMatrices.length;
  if (!Array.isArray(ldMatrices[0]) || ldMatrices[0].length < 1 || ldMatrices[0].length > MAX_SNPS) {
    throw new RangeError(`LD matrix dimension must be in [1, ${MAX_SNPS}]`);
  }
  const p = ldMatrices[0].length;
  for (let k = 0; k < K; k++) {
    const Rk = ldMatrices[k];
    if (!Array.isArray(Rk) || Rk.length !== p) throw new RangeError(`ldMatrices[${k}] dimension mismatch`);
    for (let i = 0; i < p; i++) {
      if (!Array.isArray(Rk[i]) || Rk[i].length !== p) throw new RangeError(`ldMatrices[${k}][${i}] must have length ${p}`);
      for (let j = 0; j < p; j++) {
        if (typeof Rk[i][j] !== 'number' || !Number.isFinite(Rk[i][j]) || Math.abs(Rk[i][j]) > 1 + 1e-6) {
          throw new RangeError(`Invalid LD entry in ldMatrices[${k}][${i}][${j}]`);
        }
      }
    }
  }
  const pairs = (p * (p - 1)) / 2;
  if (pairs === 0) {
    return deepFreeze({ perAncestryMeanR4: new Array<number>(K).fill(0), crossAncestryMinR4: 0, crossAncestryBreakageRatio: 1 });
  }
  const perAnc = new Array<number>(K).fill(0);
  let crossSum = 0;
  for (let i = 0; i < p; i++) {
    for (let j = i + 1; j < p; j++) {
      let minR2 = Infinity;
      for (let k = 0; k < K; k++) {
        const r2 = ldMatrices[k][i][j] * ldMatrices[k][i][j];
        perAnc[k] += r2 * r2;
        if (r2 < minR2) minR2 = r2;
      }
      crossSum += minR2 * minR2;
    }
  }
  let meanSingle = 0;
  for (let k = 0; k < K; k++) {
    perAnc[k] = z0(perAnc[k] / pairs);
    meanSingle += perAnc[k];
  }
  meanSingle /= K;
  const crossMin = z0(crossSum / pairs);
  const ratio = meanSingle > 1e-12 ? crossMin / meanSingle : 1;
  return deepFreeze({
    perAncestryMeanR4: perAnc,
    crossAncestryMinR4: crossMin,
    crossAncestryBreakageRatio: z0(ratio),
  });
}

function buildPriorCov(K: number, variance: number, rho: number): number[][] {
  return Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, j) => (i === j ? variance : variance * rho)),
  );
}

function solveIbssCore(
  zMat: readonly (readonly number[])[],
  ldList: readonly (readonly (readonly number[])[])[],
  wMat: readonly (readonly number[])[],
  V: readonly (readonly number[])[],
  L: number,
  maxIter: number,
  tol: number,
  coverage: number,
  minAbsCorr: number,
  snpLabels: readonly string[],
): {
  iterations: number;
  converged: boolean;
  pips: number[];
  alphas: number[][];
  credibleSets: CredibleSetResult[];
} {
  const K = zMat.length;
  const p = zMat[0].length;
  const observed = new Uint8Array(p);
  let observedCount = 0;
  for (let j = 0; j < p; j++) {
    let wSum = 0;
    for (let k = 0; k < K; k++) wSum += wMat[k][j];
    if (wSum > 0) {
      observed[j] = 1;
      observedCount++;
    }
  }
  if (observedCount === 0) throw new RangeError('At least one SNP must be observed in at least one ancestry');

  const alphas = Array.from({ length: L }, () => new Array<number>(p).fill(0));
  const zHat = Array.from({ length: L }, () => Array.from({ length: K }, () => new Float64Array(p)));
  const totalPred = Array.from({ length: K }, () => new Float64Array(p));
  const effectLbfs = new Float64Array(L).fill(-Infinity);
  const effectActive = new Uint8Array(L);

  let converged = false;
  let iterations = 0;
  for (let it = 1; it <= maxIter; it++) {
    iterations = it;
    let maxDiff = 0;
    for (let l = 0; l < L; l++) {
      // Subtract current effect l from totalPred (R_k * zHat_l)
      const zRes: number[][] = Array.from({ length: K }, (_, k) => {
        const out = new Array<number>(p);
        const Rk = ldList[k];
        const zh = zHat[l][k];
        for (let i = 0; i < p; i++) {
          let contrib = 0;
          for (let j = 0; j < p; j++) contrib += Rk[i][j] * zh[j];
          totalPred[k][i] -= contrib;
          out[i] = zMat[k][i] - totalPred[k][i];
        }
        return out;
      });

      const logBfs = new Array<number>(p).fill(-Infinity);
      const postMeans: (readonly number[])[] = new Array<readonly number[]>(p);
      let maxLogBf = -Infinity;
      for (let j = 0; j < p; j++) {
        if (observed[j] === 0) continue;
        const zj = Array.from({ length: K }, (_, k) => zRes[k][j]);
        const wj = Array.from({ length: K }, (_, k) => wMat[k][j]);
        const res = computeWoodburySingleEffectLogBf(zj, wj, V);
        logBfs[j] = res.logBf;
        postMeans[j] = res.posteriorMean;
        if (res.logBf > maxLogBf) maxLogBf = res.logBf;
      }

      let sumExp = 0;
      const nextAlpha = new Array<number>(p).fill(0);
      for (let j = 0; j < p; j++) {
        if (observed[j] === 0) continue;
        const e = Math.exp(logBfs[j] - maxLogBf);
        nextAlpha[j] = e;
        sumExp += e;
      }
      // Marginal log Bayes factor of effect l under uniform prior over observed SNPs (Wang 2020 / Rossen 2026 EB shrinkage)
      const lbfEffect = maxLogBf + Math.log(sumExp / observedCount);
      effectLbfs[l] = lbfEffect;

      if (lbfEffect <= 0) {
        effectActive[l] = 0;
        for (let j = 0; j < p; j++) {
          const d = Math.abs(alphas[l][j]);
          if (d > maxDiff) maxDiff = d;
          alphas[l][j] = 0;
        }
        for (let k = 0; k < K; k++) zHat[l][k].fill(0);
        continue;
      }

      effectActive[l] = 1;
      for (let j = 0; j < p; j++) {
        if (observed[j] === 1) nextAlpha[j] /= sumExp;
        const d = Math.abs(nextAlpha[j] - alphas[l][j]);
        if (d > maxDiff) maxDiff = d;
        alphas[l][j] = nextAlpha[j];
      }

      // Update zHat[l] and add R_k * zHat[l] back into totalPred
      for (let k = 0; k < K; k++) {
        const zh = zHat[l][k];
        for (let j = 0; j < p; j++) {
          zh[j] = observed[j] === 1 ? nextAlpha[j] * Math.sqrt(wMat[k][j]) * postMeans[j][k] : 0;
        }
        const Rk = ldList[k];
        for (let i = 0; i < p; i++) {
          let contrib = 0;
          for (let j = 0; j < p; j++) contrib += Rk[i][j] * zh[j];
          totalPred[k][i] += contrib;
        }
      }
    }
    if (maxDiff < tol) {
      converged = true;
      break;
    }
  }

  const pips = new Array<number>(p);
  for (let j = 0; j < p; j++) {
    let prod = 1;
    for (let l = 0; l < L; l++) prod *= 1 - alphas[l][j];
    pips[j] = z0(1 - prod);
  }

  const credibleSets: CredibleSetResult[] = [];
  const seenCsKeys = new Set<string>();
  for (let l = 0; l < L; l++) {
    if (effectActive[l] === 0 || !(effectLbfs[l] > 0)) continue;
    const order = Array.from({ length: p }, (_, j) => j)
      .filter(j => observed[j] === 1 && alphas[l][j] > 0)
      .sort((a, b) => alphas[l][b] - alphas[l][a]);
    const picked: number[] = [];
    let cum = 0;
    for (const j of order) {
      picked.push(j);
      cum += alphas[l][j];
      if (cum >= coverage) break;
    }
    if (picked.length === 0) continue;
    let minCor = 1;
    for (let a = 0; a < picked.length; a++) {
      for (let b = a + 1; b < picked.length; b++) {
        let maxAcrossK = 0;
        for (let k = 0; k < K; k++) {
          if (wMat[k][picked[a]] <= 0 || wMat[k][picked[b]] <= 0) continue;
          const ac = Math.abs(ldList[k][picked[a]][picked[b]]);
          if (ac > maxAcrossK) maxAcrossK = ac;
        }
        if (maxAcrossK < minCor) minCor = maxAcrossK;
      }
    }
    const purityPassed = picked.length <= 1 || minCor >= minAbsCorr;
    const sig = [...picked].sort((a, b) => a - b).join(',');
    if (purityPassed && !seenCsKeys.has(sig)) {
      seenCsKeys.add(sig);
      credibleSets.push({
        effectIndex: l,
        snpIndices: picked,
        snpLabels: picked.map(j => snpLabels[j]),
        size: picked.length,
        coverageAchieved: z0(cum),
        minAbsCorr: z0(minCor),
        purityPassed,
      });
    }
  }
  return { iterations, converged, pips, alphas: alphas.map(row => row.map(z0)), credibleSets };
}

const FORBIDDEN_LABEL_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validateLabelArray(arr: unknown, expectedLen: number, name: string): string[] {
  if (!Array.isArray(arr) || arr.length !== expectedLen) {
    throw new RangeError(`${name} must be an array of length ${expectedLen}`);
  }
  const out: string[] = new Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    const v = arr[i];
    if (typeof v !== 'string' || v.trim().length === 0 || FORBIDDEN_LABEL_KEYS.has(v)) {
      throw new RangeError(`Invalid ${name}[${i}]`);
    }
    out[i] = v;
  }
  return out;
}

/** Run MultiSuSiE Iterative Bayesian Stepwise Selection (`IBSS`) across `K <= 4` ancestries and `p <= 64` SNPs. */
export function runMultiAncestryFinemap(input: MultiAncestryFinemapInput): MultiAncestryFinemapResult {
  if (!input || typeof input !== 'object') throw new RangeError('Input must be an object');
  const { zScoresByAncestry, ldMatrices, sampleSizes } = input;
  if (!Array.isArray(zScoresByAncestry) || zScoresByAncestry.length < 1 || zScoresByAncestry.length > MAX_ANCESTRIES) {
    throw new RangeError(`Ancestry count K must be in [1, ${MAX_ANCESTRIES}]`);
  }
  const K = zScoresByAncestry.length;
  if (!Array.isArray(ldMatrices) || ldMatrices.length !== K || !Array.isArray(sampleSizes) || sampleSizes.length !== K) {
    throw new RangeError('zScoresByAncestry, ldMatrices, and sampleSizes must all have length K');
  }
  if (!Array.isArray(zScoresByAncestry[0])) throw new RangeError('zScoresByAncestry[0] must be an array');
  const p = zScoresByAncestry[0].length;
  if (p < 2 || p > MAX_SNPS) throw new RangeError(`SNP count p must be in [2, ${MAX_SNPS}]`);

  const maxEffectsL = input.maxEffectsL ?? Math.min(3, p - 1);
  const priorVariance = input.priorVariance ?? 0.005;
  const priorCorrelation = input.priorCorrelation ?? 0.8;
  const coverage = input.coverage ?? 0.95;
  const minAbsCorr = input.minAbsCorr ?? 0.5;
  const maxIterations = input.maxIterations ?? 80;
  const tolerance = input.tolerance ?? 1e-6;
  const ridge = input.ridgeLambda ?? 0;

  if (!Number.isInteger(maxEffectsL) || maxEffectsL < 1 || maxEffectsL > MAX_EFFECTS) {
    throw new RangeError(`maxEffectsL must be an integer in [1, ${MAX_EFFECTS}]`);
  }
  if (typeof priorVariance !== 'number' || !Number.isFinite(priorVariance) || priorVariance <= 0 || priorVariance > 10) {
    throw new RangeError('priorVariance must be finite in (0, 10]');
  }
  if (typeof priorCorrelation !== 'number' || !Number.isFinite(priorCorrelation) || priorCorrelation < 0 || priorCorrelation > 0.999) {
    throw new RangeError('priorCorrelation must be finite in [0, 0.999]');
  }
  if (typeof coverage !== 'number' || !Number.isFinite(coverage) || coverage <= 0.5 || coverage >= 1) {
    throw new RangeError('coverage must be finite in (0.5, 1)');
  }
  if (typeof minAbsCorr !== 'number' || !Number.isFinite(minAbsCorr) || minAbsCorr < 0 || minAbsCorr > 1) {
    throw new RangeError('minAbsCorr must be finite in [0, 1]');
  }
  if (typeof maxIterations !== 'number' || !Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 500) {
    throw new RangeError('maxIterations must be an integer in [1, 500]');
  }
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance < 1e-12 || tolerance > 0.5) {
    throw new RangeError('tolerance must be finite in [1e-12, 0.5]');
  }
  if (typeof ridge !== 'number' || !Number.isFinite(ridge) || ridge < 0 || ridge > 0.5) {
    throw new RangeError('ridgeLambda must be finite in [0, 0.5]');
  }

  const ancestryLabels =
    input.ancestryLabels !== undefined
      ? validateLabelArray(input.ancestryLabels, K, 'ancestryLabels')
      : Array.from({ length: K }, (_, k) => `Ancestry_${k + 1}`);
  const snpLabels =
    input.snpLabels !== undefined
      ? validateLabelArray(input.snpLabels, p, 'snpLabels')
      : Array.from({ length: p }, (_, j) => `snp_${j}`);

  if (input.missingMask !== undefined) {
    if (!Array.isArray(input.missingMask) || input.missingMask.length !== K) {
      throw new RangeError(`missingMask must be a ${K}x${p} boolean matrix`);
    }
    for (let k = 0; k < K; k++) {
      if (!Array.isArray(input.missingMask[k]) || input.missingMask[k].length !== p) {
        throw new RangeError(`missingMask[${k}] must have length ${p}`);
      }
      for (let j = 0; j < p; j++) {
        if (typeof input.missingMask[k][j] !== 'boolean') {
          throw new RangeError(`missingMask[${k}][${j}] must be a boolean`);
        }
      }
    }
  }

  const ldValidation: LdMatrixValidationResult[] = [];
  const regLd: number[][][] = [];
  const wMat: number[][] = [];
  for (let k = 0; k < K; k++) {
    if (!Array.isArray(zScoresByAncestry[k]) || zScoresByAncestry[k].length !== p) {
      throw new RangeError(`zScoresByAncestry[${k}] must have length ${p}`);
    }
    const nk = sampleSizes[k];
    if (typeof nk !== 'number' || !Number.isFinite(nk) || nk < 10 || nk > 1e9) {
      throw new RangeError(`sampleSizes[${k}] must be finite in [10, 1e9]`);
    }
    const rawVal = validateLdMatrix(ldMatrices[k], { rejectSingular: false });
    if (rawVal.dimension !== p) {
      throw new RangeError(`ldMatrices[${k}] dimension (${rawVal.dimension}) must equal SNP count p (${p})`);
    }
    const regularized = ldMatrices[k].map((row: readonly number[], i: number) =>
      row.map((v: number, j: number) => (i === j ? 1 : v * (1 - ridge))),
    );
    const postVal = validateLdMatrix(regularized, { rejectSingular: true });
    ldValidation.push(postVal);
    regLd.push(regularized);
    const wRow = new Array<number>(p);
    for (let j = 0; j < p; j++) {
      const zVal = zScoresByAncestry[k][j];
      if (typeof zVal !== 'number' || !Number.isFinite(zVal) || Math.abs(zVal) > 1e6) {
        throw new RangeError(`Invalid or out-of-range z-score at ancestry ${k}, SNP ${j}`);
      }
      const isMissing = input.missingMask?.[k]?.[j] === true;
      wRow[j] = isMissing ? 0 : nk;
    }
    wMat.push(wRow);
  }

  const V = buildPriorCov(K, priorVariance, priorCorrelation);
  const multi = solveIbssCore(zScoresByAncestry, regLd, wMat, V, maxEffectsL, maxIterations, tolerance, coverage, minAbsCorr, snpLabels);

  const singleAncestryBaselines: SingleAncestryBaseline[] = [];
  let sumSingleCs = 0;
  for (let k = 0; k < K; k++) {
    const sRes = solveIbssCore(
      [zScoresByAncestry[k]],
      [regLd[k]],
      [wMat[k]],
      [[priorVariance]],
      Math.min(maxEffectsL, 2),
      maxIterations,
      tolerance,
      coverage,
      minAbsCorr,
      snpLabels,
    );
    let topIdx = 0;
    for (let j = 1; j < p; j++) if (sRes.pips[j] > sRes.pips[topIdx]) topIdx = j;
    const primaryCsSize = sRes.credibleSets.length > 0 ? sRes.credibleSets[0].size : p;
    sumSingleCs += primaryCsSize;
    singleAncestryBaselines.push({
      ancestryLabel: ancestryLabels[k],
      topSnpIndex: topIdx,
      topPip: z0(sRes.pips[topIdx]),
      primaryCsSize,
      credibleSetCount: sRes.credibleSets.length,
    });
  }

  const meanSingleCs = sumSingleCs / K;
  const multiPrimaryCs = multi.credibleSets.length > 0 ? multi.credibleSets[0].size : p;
  const shrinkage = meanSingleCs > 0 ? multiPrimaryCs / meanSingleCs : 1;

  return deepFreeze({
    ancestryCount: K,
    snpCount: p,
    maxEffectsL,
    iterations: multi.iterations,
    converged: multi.converged,
    pips: multi.pips,
    alphaByEffect: multi.alphas,
    credibleSets: multi.credibleSets,
    singleAncestryBaselines,
    meanSingleAncestryCsSize: z0(meanSingleCs),
    multiAncestryPrimaryCsSize: multiPrimaryCs,
    csShrinkageRatio: z0(shrinkage),
    ldValidation,
    ldFourthMomentDiagnostic: computeMultiPopulationLdFourthMoment(regLd),
  });
}

function makePresetLd(p: number, block: readonly number[], blockRho: number, bgRho: number): number[][] {
  return Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => (i === j ? 1 : block.includes(i) && block.includes(j) ? blockRho : bgRho)),
  );
}

function buildPreset(
  id: EvolutionaryFinemapPreset['id'],
  locus: string,
  summary: string,
  causalIdx: number,
  block: readonly number[],
  rhoA: number,
  rhoB: number,
  zPeakA: number,
  zPeakB: number,
): EvolutionaryFinemapPreset {
  const p = 8;
  const Ra = makePresetLd(p, block, rhoA, 0.04);
  const Rb = makePresetLd(p, block, rhoB, 0.04);
  return {
    id,
    locus,
    summary,
    causalSnpIndex: causalIdx,
    primaryDoi: '10.1038/s41588-025-02450-5',
    input: {
      ancestryLabels: ['High_LD_Ancestry', 'Diverse_LD_Ancestry'],
      snpLabels: Array.from({ length: p }, (_, j) => `${id}_v${j + 1}`),
      zScoresByAncestry: [Ra[causalIdx].map(r => z0(r * zPeakA)), Rb[causalIdx].map(r => z0(r * zPeakB))],
      ldMatrices: [Ra, Rb],
      sampleSizes: [12_000, 10_000],
      maxEffectsL: 2,
      priorVariance: 0.015,
      priorCorrelation: 0.85,
      coverage: 0.95,
    },
  };
}

export const EVOLUTIONARY_FINEMAP_PRESETS: readonly EvolutionaryFinemapPreset[] = deepFreeze([
  buildPreset('OCA2_HERC2', '15q12-q13 (HERC2/OCA2 enhancer)', 'Non-clinical iris pigmentation enhancer fine-mapping across contrasting LD blocks.', 2, [1, 2, 3, 4], 0.97, 0.38, 7.8, 6.9),
  buildPreset('SLC24A5', '15q21.1 (SLC24A5 Ala111Thr region)', 'Non-clinical selective-sweep haplotype resolution across Eurasian and African LD.', 3, [2, 3, 4, 5], 0.98, 0.32, 8.2, 6.4),
  buildPreset('EDAR', '2q12.3 (EDAR Val370Ala region)', 'Non-clinical ectodysplasin-A receptor sweep fine-mapping across East Asian and outgroup LD.', 4, [2, 3, 4, 5], 0.96, 0.36, 7.4, 6.2),
  buildPreset('DARC_ACKR1', '1q23.2 (ACKR1/DARC erythroid promoter)', 'Non-clinical Duffy-null cis-regulatory promoter fine-mapping across African and non-African LD.', 1, [0, 1, 2, 3], 0.95, 0.34, 7.6, 6.8),
]);
