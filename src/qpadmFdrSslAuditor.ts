/**
 * Formal qpAdm rotating-screen False Discovery Rate (Flegontova et al., Genetics
 * 2025, DOI 10.1093/genetics/iyaf047 Eq. 1), Box 2 spatial optimality (`max ST`
 * distance and `min STS` angle), full `(1, -w)^T Sigma_block (1, -w)` covariance
 * propagation, and Skeptic-corrected migration-then-drift 2D hexagonal stepping-stone
 * lattice (SSL) coancestry recursion (`./qpadm-fdr-ssl-auditor`,
 * N23-GEN-02 / m93-s23-gen-qpadm-fdr-ibd).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, strictly `<= 420` LOC, deep-frozen
 * `-0`-normalized outputs, strictly non-clinical archaeogenetic method audit.
 */

import type { CitationRecord } from './types.js';

export interface QpAdmFdrInput {
  readonly preStudyOdds?: number; readonly candidateProxiesM?: number; readonly sourceCountK?: number;
  readonly trueModelCount?: number; readonly fpr: number; readonly fnr?: number; readonly power?: number;
}
export interface QpAdmFdrResult {
  readonly preStudyOdds: number; readonly totalModels: number | null; readonly trueModelCount: number | null;
  readonly fpr: number; readonly fnr: number; readonly power: number;
  readonly fdr: number; readonly ppv: number; readonly fdrPct: number; readonly highFdrWarning: boolean;
}
export interface Box2SpatialInput {
  readonly target: readonly [number, number]; readonly sources: readonly (readonly [number, number])[];
  readonly maxIdealSymmetricDistance?: number;
}
export interface Box2SpatialResult {
  readonly sourceCount: number; readonly targetToSourceDistances: readonly number[];
  readonly maxStDistance: number; readonly minStDistance: number;
  readonly minStsAngleDeg: number; readonly maxStsAngleDeg: number; readonly idealSymmetricAngleDeg: number;
  readonly isSymmetricSurround: boolean; readonly optimalityClass: 'optimal' | 'moderate' | 'non_optimal';
}
export interface QpAdmCovariancePropagationInput {
  readonly weights: readonly number[]; readonly residualVector: readonly number[];
  readonly sigmaBlock?: readonly (readonly number[])[]; readonly diagonalOmega?: readonly number[];
  readonly designMatrixX?: readonly (readonly number[])[];
}
export interface QpAdmCovariancePropagationResult {
  readonly equationCount: number; readonly sourceCountK: number; readonly degreesOfFreedom: number;
  readonly knownDesignApproximation: boolean; readonly omega: readonly (readonly number[])[];
  readonly chiSquareQ: number; readonly pValue: number; readonly weightStandardErrors: readonly number[] | null;
  readonly designConditionNumber: number | null; readonly collinearSourcesWarning: boolean;
}
export interface HexagonalSslInput {
  readonly rings?: 1 | 2; readonly migrationRate?: number;
  readonly transitionMatrixP?: readonly (readonly number[])[]; readonly initialCoancestry?: readonly (readonly number[])[];
  readonly effectiveSizeNe: number; readonly mutationRateU?: number;
  readonly generations: number; readonly ancestralAlleleFreqP0?: number;
}
export interface HexagonalSslResult {
  readonly demeCount: number; readonly generations: number; readonly effectiveSizeNe: number;
  readonly mutationRateU: number; readonly ancestralAlleleFreqP0: number;
  readonly coordinates: readonly (readonly [number, number])[];
  readonly coancestryF: readonly (readonly number[])[]; readonly covarianceC: readonly (readonly number[])[];
  readonly minEigenvalueC: number;
}

const z = (x: number): number => (x === 0 ? 0 : x); const denseMap = <T, U>(a: readonly T[], f: (v: T, i: number) => U): U[] => { const o = new Array<U>(a.length); for (let i = 0; i < a.length; i++) o[i] = f(a[i], i); return o; };
const reqFinite = (v: number, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
};
const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord =>
  Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const QPADM_FDR_SSL_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalArchaeogeneticsMethodAuditOnly: true,
  notice: 'Strictly non-clinical archaeogenetic qpAdm protocol-design, Eq. 1 FDR, Box 2 spatial geometry, covariance propagation, and 2D hexagonal SSL isolation-by-distance audit.',
});

export const QPADM_FDR_SSL_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.flegontova2025genetics = cit('flegontova2025genetics', 'Flegontova, O., Isildak, U., Yuncu, E., Williams, M. P., et al.', 2025, 'Performance of qpAdm-based screens for genetic admixture on graph-shaped histories and stepping stone landscapes', 'Genetics 230(1):iyaf047', '10.1093/genetics/iyaf047');
  return Object.freeze(rec);
})();

export const QPADM_FDR_SSL_CONSTANTS = Object.freeze({
  empiricalPreStudyOddsBenchmark: 0.215, collinearConditionThreshold: 1e4,
  collinearSeThreshold: 0.25, maxSslGenerations: 2000,
});

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (n > 1000) throw new RangeError('candidateProxiesM must be <= 1000.');
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - r + i)) / i;
    if (!Number.isFinite(res) || res > Number.MAX_SAFE_INTEGER) {
      throw new RangeError(`C(${n}, ${k}) exceeds Number.MAX_SAFE_INTEGER.`);
    }
  }
  return Math.round(res);
}

function logGamma(xx: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let x = xx;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++x;
  return -tmp + Math.log((2.5066282746310005 * ser) / xx);
}

function chiSquareUpperTail(chi2: number, df: number): number {
  if (df <= 0 || chi2 <= 0) return 1;
  const a = df / 2;
  const x = chi2 / 2;
  const gln = logGamma(a);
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

function choleskyFactor(mat: number[][], errPrefix: string): number[][] {
  const n = mat.length;
  let maxDiag = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(mat[i][i]);
    if (d > maxDiag) maxDiag = d;
  }
  const tol = Math.max(1e-300, 1e-12 * maxDiag);
  const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = mat[i][j];
      for (let k = 0; k < j; k++) s -= l[i][k] * l[j][k];
      if (i === j) { if (!(s > tol) || !Number.isFinite(s)) throw new RangeError(`${errPrefix}: matrix is singular or non-positive-definite.`); l[i][j] = Math.sqrt(s); }
      else l[i][j] = s / l[j][j];
    }
  }
  return l;
}

function choleskySolveVec(l: number[][], b: number[]): number[] {
  const n = l.length;
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= l[i][k] * y[k]; y[i] = s / l[i][i]; }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= l[k][i] * x[k]; x[i] = s / l[i][i]; }
  return x;
}

function minSymmetricEigenvalue(mat: number[][]): number {
  const n = mat.length;
  const a = mat.map(r => [...r]);
  for (let iter = 0; iter < n * n * 12; iter++) {
    let p = 0; let q = 1; let maxOff = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const v = Math.abs(a[i][j]); if (v > maxOff) { maxOff = v; p = i; q = j; } }
    if (maxOff < 1e-12) break;
    const tau = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t); const s = t * c;
    const app = a[p][p]; const aqq = a[q][q]; const apq = a[p][q];
    a[p][p] = app - t * apq; a[q][q] = aqq + t * apq; a[p][q] = 0; a[q][p] = 0;
    for (let k = 0; k < n; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p]; const akq = a[k][q];
      a[k][p] = c * akp - s * akq; a[p][k] = a[k][p];
      a[k][q] = s * akp + c * akq; a[q][k] = a[k][q];
    }
  }
  let minEig = a[0][0];
  for (let i = 1; i < n; i++) if (a[i][i] < minEig) minEig = a[i][i];
  return z(minEig);
}

export function evaluateQpAdmRotatingFdr(input: QpAdmFdrInput): QpAdmFdrResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const fpr = reqFinite(input.fpr, 'fpr');
  if (fpr < 0 || fpr > 1) throw new RangeError('fpr must lie in [0, 1].');
  let fnr: number;
  if (input.fnr !== undefined) {
    fnr = reqFinite(input.fnr, 'fnr');
    if (fnr < 0 || fnr >= 1) throw new RangeError('fnr must lie in [0, 1).');
    if (input.power !== undefined) {
      const pwr = reqFinite(input.power, 'power');
      if (pwr <= 0 || pwr > 1) throw new RangeError('power must lie in (0, 1].');
      if (Math.abs(fnr + pwr - 1) > 1e-9) throw new RangeError('fnr and power must satisfy fnr + power === 1.');
    }
  } else if (input.power !== undefined) { const pwr = reqFinite(input.power, 'power'); if (pwr <= 0 || pwr > 1) throw new RangeError('power must lie in (0, 1].'); fnr = 1 - pwr; }
  else throw new RangeError('Provide either fnr or power.');
  const power = 1 - fnr;
  let rOdds: number; let totalModels: number | null = null; let trueCount: number | null = null;
  if (input.preStudyOdds !== undefined) {
    rOdds = reqFinite(input.preStudyOdds, 'preStudyOdds');
    if (rOdds <= 0) throw new RangeError('preStudyOdds must be > 0.');
  } else {
    const m = input.candidateProxiesM; const k = input.sourceCountK; const nt = input.trueModelCount;
    if (!Number.isSafeInteger(m) || !Number.isSafeInteger(k) || !Number.isSafeInteger(nt) || m! < 2 || k! < 1 || k! >= m!) {
      throw new RangeError('Provide either preStudyOdds > 0 or valid integers (candidateProxiesM, sourceCountK, trueModelCount).');
    }
    totalModels = nChooseK(m!, k!); trueCount = nt!;
    if (trueCount <= 0 || trueCount >= totalModels) throw new RangeError(`trueModelCount must lie strictly in (0, C(M,K)=${totalModels}).`);
    rOdds = trueCount / (totalModels - trueCount);
  }
  const fdr = fpr === 0 ? 0 : fpr / (rOdds * power + fpr);
  return Object.freeze({ preStudyOdds: z(rOdds), totalModels, trueModelCount: trueCount, fpr: z(fpr), fnr: z(fnr), power: z(power), fdr: z(fdr), ppv: z(1 - fdr), fdrPct: z(fdr * 100), highFdrWarning: fdr >= 0.25 });
}

export function evaluateBox2SpatialOptimality(input: Box2SpatialInput): Box2SpatialResult {
  if (!input || typeof input !== 'object' || !Array.isArray(input.target) || input.target.length !== 2) throw new RangeError('target must be a [x, y] coordinate pair.');
  if (!Array.isArray(input.sources) || input.sources.length < 2) throw new RangeError('sources must contain at least 2 [x, y] coordinate pairs.');
  const tx = reqFinite(input.target[0], 'target[0]'); const ty = reqFinite(input.target[1], 'target[1]');
  const vecs: Array<[number, number, number]> = denseMap(input.sources, (s, i) => {
    if (!Array.isArray(s) || s.length !== 2) throw new RangeError(`sources[${i}] must be [x, y].`);
    const dx = reqFinite(reqFinite(s[0], `sources[${i}][0]`) - tx, `dx[${i}]`); const dy = reqFinite(reqFinite(s[1], `sources[${i}][1]`) - ty, `dy[${i}]`);
    const dist = reqFinite(Math.hypot(dx, dy), `dist[${i}]`);
    if (dist <= 1e-12) throw new RangeError(`sources[${i}] coincides with target.`);
    return [dx / dist, dy / dist, dist];
  });
  const dists = vecs.map(v => z(v[2]));
  const maxSt = Math.max(...dists); const minSt = Math.min(...dists);
  let minAng = 180; let maxAng = 0;
  for (let i = 0; i < vecs.length; i++) {
    for (let j = i + 1; j < vecs.length; j++) {
      const cos = Math.max(-1, Math.min(1, vecs[i][0] * vecs[j][0] + vecs[i][1] * vecs[j][1]));
      const deg = (Math.acos(cos) * 180) / Math.PI;
      if (deg < minAng) minAng = deg;
      if (deg > maxAng) maxAng = deg;
    }
  }
  const idealAngle = Math.min(180, 360 / vecs.length);
  const maxIdealDist = reqFinite(input.maxIdealSymmetricDistance ?? 5, 'maxIdealSymmetricDistance');
  if (maxIdealDist <= 0) throw new RangeError('maxIdealSymmetricDistance must be > 0.');
  const isSym = minAng >= 0.5 * idealAngle && maxSt <= maxIdealDist;
  return Object.freeze({
    sourceCount: vecs.length, targetToSourceDistances: Object.freeze(dists), maxStDistance: z(maxSt), minStDistance: z(minSt),
    minStsAngleDeg: z(minAng), maxStsAngleDeg: z(maxAng), idealSymmetricAngleDeg: z(idealAngle),
    isSymmetricSurround: isSym, optimalityClass: isSym ? 'optimal' : minAng >= 45 ? 'moderate' : 'non_optimal',
  });
}

export function propagateQpAdmResidualCovariance(input: QpAdmCovariancePropagationInput): QpAdmCovariancePropagationResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  if (!Array.isArray(input.weights) || input.weights.length < 2) throw new RangeError('weights must have length K >= 2.');
  if (!Array.isArray(input.residualVector) || input.residualVector.length < 1) throw new RangeError('residualVector must be non-empty.');
  const k = input.weights.length; const m = input.residualVector.length; const df = m - (k - 1);
  if (df < 1) throw new RangeError(`RANK_DEFICIENT_QPADM: require equations m=${m} >= K=${k} (df=${df} < 1).`);
  const w = denseMap(input.weights, (v, i) => reqFinite(v, `weights[${i}]`));
  const wSum = w.reduce((acc, v) => acc + v, 0);
  if (Math.abs(wSum - 1) > 1e-6) throw new RangeError(`weights must sum to 1 (got ${wSum}).`);
  const rVec = denseMap(input.residualVector, (v, i) => reqFinite(v, `residualVector[${i}]`));
  const u = [1, ...w.slice(0, k - 1).map(v => -v)];
  let omega: number[][]; let knownDesignApprox: boolean;
  if (input.sigmaBlock !== undefined) {
    const dim = m * k;
    if (!Array.isArray(input.sigmaBlock) || input.sigmaBlock.length !== dim) throw new RangeError(`sigmaBlock must be a ${dim}x${dim} matrix.`);
    for (let i = 0; i < dim; i++) {
      if (!Array.isArray(input.sigmaBlock[i]) || input.sigmaBlock[i].length !== dim) throw new RangeError(`sigmaBlock[${i}] must have length ${dim}.`);
      for (let j = 0; j < dim; j++) reqFinite(input.sigmaBlock[i][j], `sigmaBlock[${i}][${j}]`);
    }
    for (let i = 0; i < dim; i++) {
      for (let j = i + 1; j < dim; j++) {
        const sij = input.sigmaBlock[i][j]; const sji = input.sigmaBlock[j][i];
        if (Math.abs(sij - sji) > 1e-9 * Math.max(1, Math.abs(sij), Math.abs(sji))) throw new RangeError(`sigmaBlock must be symmetric at (${i}, ${j}).`);
      }
    }
    omega = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    for (let a = 0; a < m; a++) for (let b = a; b < m; b++) {
      let s = 0;
      for (let p = 0; p < k; p++) for (let q = 0; q < k; q++) s += u[p] * u[q] * input.sigmaBlock[p * m + a][q * m + b];
      omega[a][b] = reqFinite(s, `omega[${a}][${b}]`); omega[b][a] = omega[a][b];
    }
    knownDesignApprox = false;
  } else if (input.diagonalOmega !== undefined) {
    if (!Array.isArray(input.diagonalOmega) || input.diagonalOmega.length !== m) throw new RangeError(`diagonalOmega must have length ${m}.`);
    omega = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => (i === j ? reqFinite(input.diagonalOmega![i], `diagonalOmega[${i}]`) : 0)));
    knownDesignApprox = true;
  } else throw new RangeError('Provide either sigmaBlock or diagonalOmega.');

  const lOm = choleskyFactor(omega, 'RANK_DEFICIENT_QPADM');
  const omInvR = choleskySolveVec(lOm, rVec);
  let qStat = 0;
  for (let i = 0; i < m; i++) qStat = reqFinite(qStat + reqFinite(rVec[i] * omInvR[i], 'chiSquareQ'), 'chiSquareQ');
  const pVal = chiSquareUpperTail(Math.max(0, qStat), df);
  let weightSes: number[] | null = null; let condNum: number | null = null; let colWarn = false;
  if (input.designMatrixX !== undefined) {
    const kFree = k - 1;
    if (!Array.isArray(input.designMatrixX) || input.designMatrixX.length !== m) throw new RangeError(`designMatrixX must have ${m} rows.`);
    const xCols: number[][] = Array.from({ length: kFree }, () => new Array<number>(m));
    for (let i = 0; i < m; i++) {
      if (!Array.isArray(input.designMatrixX[i]) || input.designMatrixX[i].length !== kFree) throw new RangeError(`designMatrixX[${i}] must have length ${kFree}.`);
      for (let c = 0; c < kFree; c++) xCols[c][i] = reqFinite(input.designMatrixX[i][c], `designMatrixX[${i}][${c}]`);
    }
    const omInvX = xCols.map(col => choleskySolveVec(lOm, col));
    const info = Array.from({ length: kFree }, (_, a) => Array.from({ length: kFree }, (_, b) => { let s = 0; for (let i = 0; i < m; i++) s += xCols[a][i] * omInvX[b][i]; return s; }));
    const lInfo = choleskyFactor(info, 'RANK_DEFICIENT_QPADM');
    const covFree = Array.from({ length: kFree }, (_, j) => { const e = new Array<number>(kFree).fill(0); e[j] = 1; return choleskySolveVec(lInfo, e); });
    let normInfo = 0; let normCov = 0; let sumCov = 0; const ses: number[] = [];
    for (let a = 0; a < kFree; a++) {
      let ci = 0; let cc = 0;
      for (let b = 0; b < kFree; b++) { ci += Math.abs(info[b][a]); cc += Math.abs(covFree[a][b]); sumCov += covFree[a][b]; }
      if (ci > normInfo) normInfo = ci;
      if (cc > normCov) normCov = cc;
      ses.push(z(Math.sqrt(Math.max(0, covFree[a][a]))));
    }
    ses.push(z(Math.sqrt(Math.max(0, sumCov))));
    weightSes = ses; condNum = reqFinite(normInfo * normCov, 'designConditionNumber');
    colWarn = condNum > QPADM_FDR_SSL_CONSTANTS.collinearConditionThreshold || Math.max(...ses) > QPADM_FDR_SSL_CONSTANTS.collinearSeThreshold;
  }
  return Object.freeze({
    equationCount: m, sourceCountK: k, degreesOfFreedom: df, knownDesignApproximation: knownDesignApprox,
    omega: Object.freeze(omega.map(row => Object.freeze(row.map(z)))), chiSquareQ: z(Math.max(0, qStat)), pValue: z(pVal),
    weightStandardErrors: weightSes ? Object.freeze(weightSes) : null, designConditionNumber: condNum, collinearSourcesWarning: colWarn,
  });
}

function buildHexLattice(rings: 1 | 2, mRate: number): { coords: Array<[number, number]>; pMat: number[][] } {
  const axial: Array<[number, number]> = [];
  for (let q = -rings; q <= rings; q++) for (let r = -rings; r <= rings; r++) if (Math.abs(q + r) <= rings) axial.push([q, r]);
  const v = axial.length;
  const idxMap = new Map(axial.map(([q, r], i) => [`${q},${r}`, i]));
  const dirs: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const pMat = Array.from({ length: v }, () => new Array<number>(v).fill(0));
  for (let i = 0; i < v; i++) {
    const [q, r] = axial[i]; let deg = 0;
    for (const [dq, dr] of dirs) { const nb = idxMap.get(`${q + dq},${r + dr}`); if (nb !== undefined) { pMat[i][nb] = mRate / 6; deg++; } }
    pMat[i][i] = 1 - deg * (mRate / 6);
  }
  return { coords: axial.map(([q, r]) => [z(Math.sqrt(3) * (q + r / 2)), z(1.5 * r)]), pMat };
}

export function simulateHexagonalSslCoancestry(input: HexagonalSslInput): HexagonalSslResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const ne = reqFinite(input.effectiveSizeNe, 'effectiveSizeNe');
  if (ne < 0.5) throw new RangeError('effectiveSizeNe must be >= 0.5.');
  const u = reqFinite(input.mutationRateU ?? 1e-4, 'mutationRateU');
  if (u < 0 || u >= 1) throw new RangeError('mutationRateU must lie in [0, 1).');
  const gens = input.generations;
  if (!Number.isSafeInteger(gens) || gens < 0 || gens > QPADM_FDR_SSL_CONSTANTS.maxSslGenerations) throw new RangeError(`generations must be an integer in [0, ${QPADM_FDR_SSL_CONSTANTS.maxSslGenerations}].`);
  const p0 = reqFinite(input.ancestralAlleleFreqP0 ?? 0.5, 'ancestralAlleleFreqP0');
  if (p0 <= 0 || p0 >= 1) throw new RangeError('ancestralAlleleFreqP0 must lie in (0, 1).');

  let pMat: number[][]; let coords: Array<[number, number]>;
  if (input.transitionMatrixP !== undefined) {
    if (!Array.isArray(input.transitionMatrixP)) throw new RangeError('transitionMatrixP must be a square array.');
    const v = input.transitionMatrixP.length;
    if (v < 2 || v > 32) throw new RangeError('transitionMatrixP size must be in [2, 32].');
    pMat = denseMap(input.transitionMatrixP, (row, i) => {
      if (!Array.isArray(row) || row.length !== v) throw new RangeError(`transitionMatrixP[${i}] must have length ${v}.`);
      let rs = 0;
      const clean = denseMap(row, (val, j) => { const n = reqFinite(val, `transitionMatrixP[${i}][${j}]`); if (n < 0 || n > 1) throw new RangeError('transitionMatrixP entries must lie in [0, 1].'); rs += n; return n; });
      if (Math.abs(rs - 1) > 1e-6) throw new RangeError(`transitionMatrixP row ${i} must sum to 1.`);
      return clean;
    });
    coords = Array.from({ length: v }, (_, i) => [z(i), 0]);
  } else {
    const rings = input.rings ?? 1;
    if (rings !== 1 && rings !== 2) throw new RangeError('rings must be 1 (7 demes) or 2 (19 demes).');
    const mRate = reqFinite(input.migrationRate ?? 0.1, 'migrationRate');
    if (mRate < 0 || mRate > 1) throw new RangeError('migrationRate must lie in [0, 1].');
    const built = buildHexLattice(rings, mRate); pMat = built.pMat; coords = built.coords;
  }

  const v = pMat.length;
  let fMat: number[][] = Array.from({ length: v }, () => new Array<number>(v).fill(0));
  if (input.initialCoancestry !== undefined) {
    if (!Array.isArray(input.initialCoancestry) || input.initialCoancestry.length !== v) throw new RangeError(`initialCoancestry must be ${v}x${v}.`);
    fMat = denseMap(input.initialCoancestry, (row, i) => {
      if (!Array.isArray(row) || row.length !== v) throw new RangeError(`initialCoancestry[${i}] must have length ${v}.`);
      return denseMap(row, (val, j) => {
        const n = reqFinite(val, `initialCoancestry[${i}][${j}]`);
        if (n < 0 || n > 1) throw new RangeError(`initialCoancestry[${i}][${j}] must lie in [0, 1].`);
        return n;
      });
    });
    for (let i = 0; i < v; i++) for (let j = i + 1; j < v; j++) if (Math.abs(fMat[i][j] - fMat[j][i]) > 1e-9) throw new RangeError(`initialCoancestry must be symmetric at (${i}, ${j}).`);
    if (minSymmetricEigenvalue(fMat) < -1e-12) throw new RangeError('initialCoancestry must be positive semi-definite.');
  }

  // Skeptic-corrected migration-then-drift recursion: F_mig = P F_t P^T; F_{t+1} = (1-u)^2 [F_mig + (1/(2Ne)) diag(1 - diag(F_mig))]
  const uScale = (1 - u) * (1 - u); const driftRate = 1 / (2 * ne);
  const tmp = Array.from({ length: v }, () => new Array<number>(v).fill(0));
  for (let g = 0; g < gens; g++) {
    for (let i = 0; i < v; i++) for (let j = 0; j < v; j++) { let s = 0; for (let k = 0; k < v; k++) s += pMat[i][k] * fMat[k][j]; tmp[i][j] = s; }
    const fNext = Array.from({ length: v }, () => new Array<number>(v).fill(0));
    for (let i = 0; i < v; i++) for (let j = i; j < v; j++) {
      let s = 0; for (let k = 0; k < v; k++) s += tmp[i][k] * pMat[j][k];
      if (i === j) s += driftRate * (1 - s);
      fNext[i][j] = uScale * s; fNext[j][i] = uScale * s;
    }
    fMat = fNext;
  }
  const varScale = p0 * (1 - p0);
  const cMat = fMat.map(row => row.map(val => z(varScale * val)));
  return Object.freeze({
    demeCount: v, generations: gens, effectiveSizeNe: z(ne), mutationRateU: z(u), ancestralAlleleFreqP0: z(p0),
    coordinates: Object.freeze(coords.map(c => Object.freeze([c[0], c[1]] as const))),
    coancestryF: Object.freeze(fMat.map(r => Object.freeze(r.map(z)))),
    covarianceC: Object.freeze(cMat.map(r => Object.freeze(r))),
    minEigenvalueC: minSymmetricEigenvalue(cMat),
  });
}

export function computeSslF4(covarianceC: readonly (readonly number[])[], a: number, b: number, c: number, d: number): number {
  if (!Array.isArray(covarianceC) || covarianceC.length < 1) throw new RangeError('covarianceC must be a non-empty square matrix.');
  const v = covarianceC.length;
  for (let i = 0; i < v; i++) {
    if (!Array.isArray(covarianceC[i]) || covarianceC[i].length !== v) throw new RangeError(`covarianceC[${i}] must have length ${v}.`);
    for (let j = 0; j < v; j++) reqFinite(covarianceC[i][j], `covarianceC[${i}][${j}]`);
  }
  for (const idx of [a, b, c, d]) if (!Number.isSafeInteger(idx) || idx < 0 || idx >= v) throw new RangeError(`Deme index ${idx} out of range 0..${v - 1}.`);
  return reqFinite(covarianceC[a][c] - covarianceC[a][d] - covarianceC[b][c] + covarianceC[b][d], 'sslF4');
}
