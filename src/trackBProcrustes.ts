/**
 * Pure-TS Orthogonal Procrustes alignment + deterministic stratified `K`-fold cross-validation
 * (`10`-fold CV RMSE `< 0.0040` gate, Q-11 leverage and residual checks, `.ohge v2` `basisCode = 3`
 * metadata builder) aligning Open-Basis Track B PCA coordinates (AADR/Poseidon `smartpca` eigen-axes)
 * strictly labeled `basisCode = 3` (`open_basis_procrustes_pca`, NEVER `official_g25_25d` per
 * `m11-7` Gate 0) (`./track-b-procrustes`, m89-4 Wave 3B/3C foundation).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs.
 */

import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';
import type { OhgeV2PaneMeta } from './ohgeV2.js';
import type { CitationRecord } from './types.js';

export type TrackBProcrustesBasisLabel = 'open_basis_procrustes_pca';
export type TrackBProcrustesAnchorGranularity = 'site_average' | 'singleton' | 'mixed';

export interface ProcrustesFitOptions {
  readonly allowScaling?: boolean;
  readonly allowReflection?: boolean;
}

export interface TrackBProcrustesModel {
  readonly basisCode: 3;
  readonly basisLabel: TrackBProcrustesBasisLabel;
  readonly ohgeV2BasisKind: 'open_pane_25d';
  readonly dimensions: number;
  readonly anchorCount: number;
  readonly allowScaling: boolean;
  readonly allowReflection: boolean;
  readonly scale: number;
  readonly sourceMean: readonly number[];
  readonly targetMean: readonly number[];
  readonly rotationMatrix: readonly (readonly number[])[];
  readonly translation: readonly number[];
  readonly singularValues: readonly number[];
  readonly orthogonalityError: number;
  readonly detRotation: number;
  readonly trainingRmse: number;
  readonly trainingPerAxisRmse: number;
  readonly transformSha256: string;
}

export interface TrackBProcrustesProjection {
  readonly basisCode: 3;
  readonly basisLabel: TrackBProcrustesBasisLabel;
  readonly coords: readonly number[];
}

export interface TrackBProcrustesAnchor {
  readonly id: string;
  readonly worldScope: string;
  readonly openCoords: readonly number[];
  readonly targetCoords: readonly number[];
  readonly n?: number;
}

export interface TrackBProcrustesCvOptions extends ProcrustesFitOptions {
  readonly folds?: number;
  readonly globalRmseThreshold?: number;
  readonly regionRmseThreshold?: number;
  readonly sampleResidualThreshold?: number;
  readonly siteAverageResidualThreshold?: number;
  readonly singletonResidualThreshold?: number;
  readonly anchorGranularity?: TrackBProcrustesAnchorGranularity;
  readonly leverageMultiplier?: number;
}

export interface TrackBProcrustesSampleDiagnostic {
  readonly id: string;
  readonly worldScope: string;
  readonly fold: number;
  readonly sampleN: number;
  readonly residualThreshold: number;
  readonly euclideanResidual: number;
  readonly leverage: number;
  readonly quarantinedResidual: boolean;
  readonly highLeverage: boolean;
}

export interface TrackBProcrustesCvResult {
  readonly basisCode: 3;
  readonly basisLabel: TrackBProcrustesBasisLabel;
  readonly anchorGranularity: TrackBProcrustesAnchorGranularity;
  readonly dimensions: number;
  readonly anchorCount: number;
  readonly folds: number;
  readonly globalCvRmse: number;
  readonly globalPerAxisCvRmse: number;
  readonly meanEuclideanResidual: number;
  readonly maxSampleResidual: number;
  readonly maxSiteAverageResidual: number;
  readonly maxSingletonResidual: number;
  readonly regionCvRmse: Readonly<Record<string, number>>;
  readonly globalRmseThreshold: number;
  readonly regionRmseThreshold: number;
  readonly sampleResidualThreshold: number;
  readonly siteAverageResidualThreshold: number;
  readonly singletonResidualThreshold: number;
  readonly leverageThreshold: number;
  readonly passesGlobalRmseGate: boolean;
  readonly passesRegionRmseGate: boolean;
  readonly passesQ11Gate: boolean;
  readonly quarantinedSampleIds: readonly string[];
  readonly highLeverageSampleIds: readonly string[];
  readonly sampleDiagnostics: readonly TrackBProcrustesSampleDiagnostic[];
  readonly fullModel: TrackBProcrustesModel;
}

export interface BuildTrackBPaneMetaOptions {
  readonly paneReferencePanelId: string;
  readonly paneBasisSha256: string;
  readonly paneSampleCount: number;
  readonly allowFailingCvForAudit?: boolean;
}

const z0 = (v: number): number => (v === 0 ? 0 : v);
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const MAX_DIMS = 64 as const;
const MAX_ANCHORS = 5_000 as const;
const MAX_COORD_ABS = 1e6 as const;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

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

export const TRACK_B_PROCRUSTES_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.schonemann1966procrustes = cit(
    'schonemann1966procrustes',
    'Schönemann, P. H.',
    1966,
    'A Generalized Solution of the Orthogonal Procrustes Problem',
    'Psychometrika 31(1):1-10',
    '10.1007/BF02289451',
  );
  rec.patterson2006eigensoft = cit(
    'patterson2006eigensoft',
    'Patterson, N., Price, A. L., & Reich, D.',
    2006,
    'Population Structure and Eigenanalysis',
    'PLoS Genetics 2(12):e190',
    '10.1371/journal.pgen.0020190',
  );
  rec.price2006smartpca = cit(
    'price2006smartpca',
    'Price, A. L., Patterson, N. J., Plenge, R. M., Weinblatt, M. E., Shadick, N. A., & Reich, D.',
    2006,
    'Principal components analysis corrects for stratification in genome-wide association studies',
    'Nature Genetics 38(8):904-909',
    '10.1038/ng1847',
  );
  rec.degennaro2025pane = cit(
    'degennaro2025pane',
    'de Gennaro, L., Molinaro, L., Raveane, A., et al.',
    2025,
    'PANE: fast and reliable ancestral reconstruction on ancient genotype data with non-negative least square and principal component analysis',
    'Genome Biology 26:61',
    '10.1186/s13059-025-03491-z',
  );
  rec.mallick2024aadr = cit(
    'mallick2024aadr',
    'Mallick, S., Micco, A., Mah, M., et al.',
    2024,
    'The Allen Ancient DNA Resource (AADR): a curated compendium of ancient human genomes',
    'Scientific Data 11:182',
    '10.1038/s41597-024-03031-7',
  );
  return Object.freeze(rec);
})();

export const TRACK_B_PROCRUSTES_CONSTANTS = deepFreeze({
  basisCode: 3 as const,
  basisLabel: 'open_basis_procrustes_pca' as const,
  ohgeV2BasisKind: 'open_pane_25d' as const,
  forbiddenOfficialG25Label: 'official_g25_25d' as const,
  maxGlobalCvRmse: 0.0040,
  maxRegionCvRmse: 0.0055,
  maxSampleResidual: 0.0050,
  maxSiteAverageResidual: 0.0050,
  maxSingletonResidual: 0.0120,
  siteAverageMinN: 9,
  empiricalSameSkeletonFloor: 0.01192,
  leverageMultiplier: 5,
  defaultCvFolds: 10,
  defaultDimensions: 25,
  gate0Notice:
    'Gate 0: Open-Basis Track B Procrustes projections carry basisCode=3 (open_basis_procrustes_pca) and are never labeled official_g25_25d.',
});

function utf8Bytes(str: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

/** Scale-invariant symmetric Jacobi eigendecomposition returning descending (eigenvalues, eigenvectors). */
function symmetricJacobiEigen(mat: readonly Float64Array[]): { values: number[]; vectors: Float64Array[] } {
  const n = mat.length;
  let maxAbs = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = Math.abs(mat[i][j]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  const V = Array.from({ length: n }, (_, i) => {
    const col = new Float64Array(n);
    col[i] = 1;
    return col;
  });
  if (maxAbs === 0) return { values: new Array<number>(n).fill(0), vectors: V };
  const A = Array.from({ length: n }, (_, i) => Float64Array.from(mat[i], v => v / maxAbs));
  const maxSweeps = Math.max(60, n * 6);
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
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[b][b] - A[a][a]);
  const values = order.map(idx => A[idx][idx] * maxAbs);
  const vectors = Array.from({ length: n }, (_, i) => {
    const row = new Float64Array(n);
    for (let j = 0; j < n; j++) row[j] = V[i][order[j]];
    return row;
  });
  return { values, vectors };
}

/** Exact determinant of a D x D matrix via partial-pivoting LU decomposition. */
function matrixDeterminant(M: readonly (readonly number[])[]): number {
  const n = M.length;
  const A = M.map(r => Float64Array.from(r));
  let sign = 1;
  for (let i = 0; i < n; i++) {
    let piv = i;
    let maxV = Math.abs(A[i][i]);
    for (let r = i + 1; r < n; r++) {
      const a = Math.abs(A[r][i]);
      if (a > maxV) {
        maxV = a;
        piv = r;
      }
    }
    if (maxV < 1e-15) return 0;
    if (piv !== i) {
      const tmp = A[i];
      A[i] = A[piv];
      A[piv] = tmp;
      sign = -sign;
    }
    const diag = A[i][i];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / diag;
      for (let c = i + 1; c < n; c++) A[r][c] -= f * A[i][c];
    }
  }
  let det = sign;
  for (let i = 0; i < n; i++) det *= A[i][i];
  return det;
}

/** One-sided Jacobi SVD on D x D matrix Ms without normal-equation squaring (preserves 1e-15 singular values). */
function oneSidedJacobiSvd(Ms: readonly Float64Array[]): { sigmas: number[]; U: Float64Array[]; V: Float64Array[] } {
  const D = Ms.length;
  const B = Ms.map(row => Float64Array.from(row));
  const Vraw = Array.from({ length: D }, (_, i) => {
    const row = new Float64Array(D);
    row[i] = 1;
    return row;
  });
  const maxSweeps = Math.max(60, D * 6);
  for (let sw = 0; sw < maxSweeps; sw++) {
    let maxRel = 0;
    for (let p = 0; p < D; p++) {
      for (let q = p + 1; q < D; q++) {
        let a = 0;
        let b = 0;
        let c = 0;
        for (let r = 0; r < D; r++) {
          const bp = B[r][p];
          const bq = B[r][q];
          a += bp * bp;
          b += bq * bq;
          c += bp * bq;
        }
        const denom = Math.sqrt(a * b);
        if (!(denom > 0)) continue;
        const rel = Math.abs(c) / denom;
        if (rel > maxRel) maxRel = rel;
        if (rel <= 1e-15) continue;
        const zeta = (b - a) / (2 * c);
        const t = zeta >= 0 ? 1 / (zeta + Math.hypot(1, zeta)) : -1 / (-zeta + Math.hypot(1, zeta));
        const cs = 1 / Math.hypot(1, t);
        const sn = t * cs;
        for (let r = 0; r < D; r++) {
          const bp = B[r][p];
          const bq = B[r][q];
          B[r][p] = cs * bp - sn * bq;
          B[r][q] = sn * bp + cs * bq;
          const vp = Vraw[r][p];
          const vq = Vraw[r][q];
          Vraw[r][p] = cs * vp - sn * vq;
          Vraw[r][q] = sn * vp + cs * vq;
        }
      }
    }
    if (maxRel <= 1e-14) break;
  }
  const rawSig = new Array<number>(D);
  for (let col = 0; col < D; col++) {
    let sq = 0;
    for (let r = 0; r < D; r++) sq += B[r][col] * B[r][col];
    rawSig[col] = Math.sqrt(sq);
  }
  const order = Array.from({ length: D }, (_, i) => i).sort((a, b) => rawSig[b] - rawSig[a]);
  const sigmas = order.map(idx => rawSig[idx]);
  const V = Array.from({ length: D }, (_, r) => {
    const row = new Float64Array(D);
    for (let c = 0; c < D; c++) row[c] = Vraw[r][order[c]];
    return row;
  });
  const sigmaMax = sigmas[0];
  const U = Array.from({ length: D }, () => new Float64Array(D));
  const validCols: boolean[] = new Array<boolean>(D).fill(false);
  for (let col = 0; col < D; col++) {
    const srcCol = order[col];
    if (sigmaMax > 0 && sigmas[col] > 1e-30 * sigmaMax) {
      const uCol = new Float64Array(D);
      for (let r = 0; r < D; r++) uCol[r] = B[r][srcCol] / sigmas[col];
      for (let prev = 0; prev < col; prev++) {
        if (!validCols[prev]) continue;
        let dot = 0;
        for (let r = 0; r < D; r++) dot += uCol[r] * U[r][prev];
        for (let r = 0; r < D; r++) uCol[r] -= dot * U[r][prev];
      }
      let norm = 0;
      for (let r = 0; r < D; r++) norm += uCol[r] * uCol[r];
      norm = Math.sqrt(norm);
      if (norm > 1e-10) {
        for (let r = 0; r < D; r++) U[r][col] = uCol[r] / norm;
        validCols[col] = true;
      }
    }
  }
  for (let col = 0; col < D; col++) {
    if (validCols[col]) continue;
    for (let cand = 0; cand < D; cand++) {
      const e = new Float64Array(D);
      e[cand] = 1;
      for (let prev = 0; prev < D; prev++) {
        if (!validCols[prev]) continue;
        let dot = 0;
        for (let r = 0; r < D; r++) dot += e[r] * U[r][prev];
        for (let r = 0; r < D; r++) e[r] -= dot * U[r][prev];
      }
      let norm = 0;
      for (let r = 0; r < D; r++) norm += e[r] * e[r];
      norm = Math.sqrt(norm);
      if (norm > 1e-8) {
        for (let r = 0; r < D; r++) U[r][col] = e[r] / norm;
        validCols[col] = true;
        break;
      }
    }
  }
  return { sigmas, U, V };
}

function validateCoordMatrix(mat: readonly (readonly number[])[], label: string): { N: number; D: number } {
  if (!Array.isArray(mat) || mat.length < 2 || mat.length > MAX_ANCHORS) {
    throw new RangeError(`${label} must contain between 2 and ${MAX_ANCHORS} rows`);
  }
  const N = mat.length;
  const D = Array.isArray(mat[0]) ? mat[0].length : 0;
  if (D < 1 || D > MAX_DIMS) throw new RangeError(`${label} dimension must be in [1, ${MAX_DIMS}]`);
  for (let i = 0; i < N; i++) {
    if (!Array.isArray(mat[i]) || mat[i].length !== D) throw new RangeError(`${label}[${i}] length mismatch`);
    for (let j = 0; j < D; j++) {
      if (typeof mat[i][j] !== 'number' || !Number.isFinite(mat[i][j]) || Math.abs(mat[i][j]) > MAX_COORD_ABS) {
        throw new RangeError(`Invalid or out-of-range value in ${label}[${i}][${j}]`);
      }
    }
  }
  return { N, D };
}

/**
 * Fit an exact pure-TS orthogonal Procrustes alignment `Y_hat = (X - mu_X) * s * R + mu_Y`
 * using scale-invariant Jacobi SVD of `M = X_c^T * Y_c`, strictly labeled
 * `basisCode = 3` (`open_basis_procrustes_pca`).
 */
export function fitOrthogonalProcrustes(
  sourceX: readonly (readonly number[])[],
  targetY: readonly (readonly number[])[],
  options: ProcrustesFitOptions = {},
): TrackBProcrustesModel {
  if (options === null || typeof options !== 'object') throw new RangeError('options must be an object');
  if (options.allowScaling !== undefined && typeof options.allowScaling !== 'boolean') {
    throw new RangeError('allowScaling must be a boolean');
  }
  if (options.allowReflection !== undefined && typeof options.allowReflection !== 'boolean') {
    throw new RangeError('allowReflection must be a boolean');
  }
  const sShape = validateCoordMatrix(sourceX, 'sourceX');
  const tShape = validateCoordMatrix(targetY, 'targetY');
  if (sShape.N !== tShape.N || sShape.D !== tShape.D) {
    throw new RangeError('sourceX and targetY must have identical shapes');
  }
  const { N, D } = sShape;
  const allowScaling = options.allowScaling !== false;
  const allowReflection = options.allowReflection !== false;

  const muX = new Array<number>(D).fill(0);
  const muY = new Array<number>(D).fill(0);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < D; j++) {
      muX[j] += sourceX[i][j];
      muY[j] += targetY[i][j];
    }
  }
  for (let j = 0; j < D; j++) {
    muX[j] /= N;
    muY[j] /= N;
  }

  let xNormSq = 0;
  const M = Array.from({ length: D }, () => new Float64Array(D));
  for (let i = 0; i < N; i++) {
    for (let a = 0; a < D; a++) {
      const xa = sourceX[i][a] - muX[a];
      xNormSq += xa * xa;
      for (let b = 0; b < D; b++) M[a][b] += xa * (targetY[i][b] - muY[b]);
    }
  }
  if (!(xNormSq > 1e-24)) throw new RangeError('Degenerate zero-variance sourceX cloud');

  // Pre-scale M and compute direct one-sided Jacobi SVD (no normal-equation squaring)
  let maxAbsM = 0;
  for (let a = 0; a < D; a++) {
    for (let b = 0; b < D; b++) {
      const v = Math.abs(M[a][b]);
      if (v > maxAbsM) maxAbsM = v;
    }
  }
  const mScale = maxAbsM > 0 ? maxAbsM : 1;
  const Ms = Array.from({ length: D }, (_, a) => Float64Array.from(M[a], v => v / mScale));
  const svd = oneSidedJacobiSvd(Ms);
  const sigmas = svd.sigmas.map(v => v * mScale);
  const U = svd.U;
  const V = svd.V;

  // R = U * V^T
  const buildR = (): number[][] =>
    Array.from({ length: D }, (_, i) =>
      Array.from({ length: D }, (_, j) => {
        let s = 0;
        for (let k = 0; k < D; k++) s += U[i][k] * V[j][k];
        return z0(s);
      }),
    );

  let R = buildR();
  let detR = matrixDeterminant(R);
  let traceSignLast = 1;
  if (!allowReflection && detR < 0) {
    for (let r = 0; r < D; r++) U[r][D - 1] = -U[r][D - 1];
    R = buildR();
    detR = matrixDeterminant(R);
    traceSignLast = -1;
  }

  let sigmaSum = 0;
  for (let k = 0; k < D; k++) sigmaSum += (k === D - 1 ? traceSignLast : 1) * sigmas[k];
  const scale = allowScaling ? Math.max(0, sigmaSum / xNormSq) : 1;

  // Translation b = muY - s * (muX * R)
  const translation = new Array<number>(D);
  for (let j = 0; j < D; j++) {
    let acc = 0;
    for (let k = 0; k < D; k++) acc += muX[k] * R[k][j];
    translation[j] = z0(muY[j] - scale * acc);
  }

  // Orthogonality residual ||R^T R - I||_F
  let orthoSq = 0;
  for (let i = 0; i < D; i++) {
    for (let j = 0; j < D; j++) {
      let s = 0;
      for (let k = 0; k < D; k++) s += R[k][i] * R[k][j];
      const d = s - (i === j ? 1 : 0);
      orthoSq += d * d;
    }
  }

  // Training Euclidean RMSE = sqrt(mean_i ||y_hat_i - y_i||_2^2)
  let sumSqErr = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < D; j++) {
      let acc = translation[j];
      for (let k = 0; k < D; k++) acc += sourceX[i][k] * R[k][j] * scale;
      const e = acc - targetY[i][j];
      sumSqErr += e * e;
    }
  }
  const trainRmse = Math.sqrt(sumSqErr / N);

  const digestPayload = JSON.stringify({
    basisCode: 3,
    basisLabel: 'open_basis_procrustes_pca',
    dimensions: D,
    scale: Number(scale.toFixed(12)),
    translation: translation.map(v => Number(v.toFixed(12))),
    rotationMatrix: R.map(row => row.map(v => Number(v.toFixed(12)))),
  });
  const transformSha256 = bytesToHex(sha256BytesSync(utf8Bytes(digestPayload)));

  return deepFreeze({
    basisCode: 3 as const,
    basisLabel: 'open_basis_procrustes_pca' as const,
    ohgeV2BasisKind: 'open_pane_25d' as const,
    dimensions: D,
    anchorCount: N,
    allowScaling,
    allowReflection,
    scale: z0(scale),
    sourceMean: muX.map(z0),
    targetMean: muY.map(z0),
    rotationMatrix: R,
    translation,
    singularValues: sigmas.map(z0),
    orthogonalityError: z0(Math.sqrt(orthoSq)),
    detRotation: z0(detR),
    trainingRmse: z0(trainRmse),
    trainingPerAxisRmse: z0(trainRmse / Math.sqrt(D)),
    transformSha256,
  });
}

/** Project an Open-Basis Track B PCA coordinate vector through a fitted Procrustes model (`basisCode = 3`). */
export function projectTrackBProcrustes(
  openCoords: readonly number[],
  model: TrackBProcrustesModel,
): TrackBProcrustesProjection {
  if (!model || typeof model !== 'object' || model.basisCode !== 3 || model.basisLabel !== 'open_basis_procrustes_pca') {
    throw new RangeError('Invalid TrackBProcrustesModel');
  }
  const D = model.dimensions;
  if (!Number.isInteger(D) || D < 1 || D > MAX_DIMS) throw new RangeError('Invalid model dimensions');
  if (!Number.isFinite(model.scale) || !Array.isArray(model.translation) || model.translation.length !== D || !Array.isArray(model.rotationMatrix) || model.rotationMatrix.length !== D) {
    throw new RangeError('Malformed TrackBProcrustesModel matrices');
  }
  if (!Array.isArray(openCoords) || openCoords.length !== D) {
    throw new RangeError(`Expected ${D}D openCoords vector`);
  }
  for (let k = 0; k < D; k++) {
    if (typeof openCoords[k] !== 'number' || !Number.isFinite(openCoords[k]) || Math.abs(openCoords[k]) > MAX_COORD_ABS) {
      throw new RangeError(`Invalid or out-of-range openCoords[${k}]`);
    }
  }
  const out = new Array<number>(D);
  for (let j = 0; j < D; j++) {
    let acc = model.translation[j];
    for (let k = 0; k < D; k++) acc += openCoords[k] * model.rotationMatrix[k][j] * model.scale;
    if (!Number.isFinite(acc)) throw new RangeError(`Projected coordinate [${j}] overflowed to non-finite value`);
    out[j] = z0(acc);
  }
  return deepFreeze({
    basisCode: 3 as const,
    basisLabel: 'open_basis_procrustes_pca' as const,
    coords: out,
  });
}

/**
 * Run deterministic stratified `K`-fold cross-validation (`10`-fold default) of the Track B
 * Open-Basis Procrustes transform against M89 Q-11 gates (`globalCvRmse < 0.0040`,
 * `regionCvRmse < 0.0055`, per-sample residual `<= 0.0050`, leverage `<= 5 * D / N`).
 */
export function crossValidateTrackBProcrustes(
  anchors: readonly TrackBProcrustesAnchor[],
  options: TrackBProcrustesCvOptions = {},
): TrackBProcrustesCvResult {
  const folds = options.folds ?? TRACK_B_PROCRUSTES_CONSTANTS.defaultCvFolds;
  const globalTh = options.globalRmseThreshold ?? TRACK_B_PROCRUSTES_CONSTANTS.maxGlobalCvRmse;
  const regionTh = options.regionRmseThreshold ?? TRACK_B_PROCRUSTES_CONSTANTS.maxRegionCvRmse;
  const levMult = options.leverageMultiplier ?? TRACK_B_PROCRUSTES_CONSTANTS.leverageMultiplier;
  if (
    options.anchorGranularity !== undefined &&
    options.anchorGranularity !== 'site_average' &&
    options.anchorGranularity !== 'singleton' &&
    options.anchorGranularity !== 'mixed'
  ) {
    throw new RangeError('anchorGranularity must be site_average, singleton, or mixed');
  }
  if (!Number.isInteger(folds) || folds < 2 || folds > 20) throw new RangeError('folds must be an integer in [2, 20]');
  if (!Array.isArray(anchors) || anchors.length < folds * 2 || anchors.length > MAX_ANCHORS) {
    throw new RangeError(`Cross-validation requires between ${folds * 2} and ${MAX_ANCHORS} anchors`);
  }
  let hasExplicitN = false;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (!a || typeof a !== 'object') throw new RangeError(`anchors[${i}] must be an object`);
    if (typeof a.id !== 'string' || a.id.trim().length === 0 || FORBIDDEN_KEYS.has(a.id)) {
      throw new RangeError(`Invalid anchor id at anchors[${i}]`);
    }
    if (typeof a.worldScope !== 'string' || a.worldScope.trim().length === 0 || FORBIDDEN_KEYS.has(a.worldScope)) {
      throw new RangeError(`Invalid anchor worldScope at anchors[${i}]`);
    }
    if (a.n !== undefined) {
      if (typeof a.n !== 'number' || !Number.isInteger(a.n) || a.n < 1) {
        throw new RangeError(`Invalid anchor n at anchors[${i}]`);
      }
      hasExplicitN = true;
    }
  }
  const anchorGranularity: TrackBProcrustesAnchorGranularity =
    options.anchorGranularity ?? (hasExplicitN ? 'mixed' : 'site_average');
  const siteAvgTh =
    options.siteAverageResidualThreshold ??
    options.sampleResidualThreshold ??
    TRACK_B_PROCRUSTES_CONSTANTS.maxSiteAverageResidual;
  const singletonTh =
    options.singletonResidualThreshold ??
    options.sampleResidualThreshold ??
    TRACK_B_PROCRUSTES_CONSTANTS.maxSingletonResidual;
  const sampleTh =
    options.sampleResidualThreshold ??
    (anchorGranularity === 'singleton' ? singletonTh : siteAvgTh);
  for (const t of [globalTh, regionTh, sampleTh, siteAvgTh, singletonTh, levMult]) {
    if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) throw new RangeError('CV thresholds must be finite > 0');
  }

  const sorted = [...anchors].sort((a, b) =>
    a.worldScope < b.worldScope ? -1 : a.worldScope > b.worldScope ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const N = sorted.length;
  const allX = sorted.map(a => a.openCoords);
  const allY = sorted.map(a => a.targetCoords);
  const fullModel = fitOrthogonalProcrustes(allX, allY, options);
  const D = fullModel.dimensions;

  // Deterministic stratified fold assignment by sorted (worldScope, id)
  const foldOf = new Int32Array(N);
  for (let i = 0; i < N; i++) foldOf[i] = i % folds;

  // Scale-invariant spectral hat-matrix leverage h_ii = 1/N + sum_{k: active} (x_c_i . v_k)^2 / lambda_k in [0, 1]
  const xtx = Array.from({ length: D }, () => new Float64Array(D));
  for (let i = 0; i < N; i++) {
    for (let a = 0; a < D; a++) {
      const xa = allX[i][a] - fullModel.sourceMean[a];
      for (let b = a; b < D; b++) {
        const xb = allX[i][b] - fullModel.sourceMean[b];
        xtx[a][b] += xa * xb;
        if (a !== b) xtx[b][a] += xa * xb;
      }
    }
  }
  const xEig = symmetricJacobiEigen(xtx);
  const lamMax = xEig.values[0];
  const activeModes: number[] = [];
  for (let k = 0; k < D; k++) {
    if (lamMax > 0 && xEig.values[k] > 1e-10 * lamMax) activeModes.push(k);
  }
  const levThreshold = (levMult * (activeModes.length + 1)) / N;

  const residuals = new Float64Array(N);
  for (let f = 0; f < folds; f++) {
    const trX: (readonly number[])[] = [];
    const trY: (readonly number[])[] = [];
    const teIdx: number[] = [];
    for (let i = 0; i < N; i++) {
      if (foldOf[i] === f) teIdx.push(i);
      else {
        trX.push(allX[i]);
        trY.push(allY[i]);
      }
    }
    const foldModel = fitOrthogonalProcrustes(trX, trY, options);
    for (const idx of teIdx) {
      const pred = projectTrackBProcrustes(allX[idx], foldModel).coords;
      let sq = 0;
      for (let k = 0; k < D; k++) {
        const d = pred[k] - allY[idx][k];
        sq += d * d;
      }
      residuals[idx] = Math.sqrt(sq);
    }
  }

  let globalSqSum = 0;
  let globalSum = 0;
  let maxRes = 0;
  let maxSiteAvgRes = 0;
  let maxSingletonRes = 0;
  const regSq = Object.create(null) as Record<string, { sq: number; n: number }>;
  const diagnostics: TrackBProcrustesSampleDiagnostic[] = [];
  const quarantinedIds: string[] = [];
  const highLevIds: string[] = [];

  for (let i = 0; i < N; i++) {
    const r = residuals[i];
    globalSqSum += r * r;
    globalSum += r;
    if (r > maxRes) maxRes = r;
    const sc = sorted[i].worldScope;
    if (!Object.hasOwn(regSq, sc)) regSq[sc] = { sq: 0, n: 0 };
    regSq[sc].sq += r * r;
    regSq[sc].n += 1;

    let h = 1 / N;
    for (const m of activeModes) {
      let proj = 0;
      for (let a = 0; a < D; a++) proj += (allX[i][a] - fullModel.sourceMean[a]) * xEig.vectors[a][m];
      h += (proj * proj) / xEig.values[m];
    }
    h = Math.max(0, Math.min(1, h));
    const sampleN =
      sorted[i].n ??
      (anchorGranularity === 'singleton' ? 1 : TRACK_B_PROCRUSTES_CONSTANTS.siteAverageMinN);
    const isSiteAvg =
      anchorGranularity === 'site_average' ||
      (anchorGranularity === 'mixed' && sampleN >= TRACK_B_PROCRUSTES_CONSTANTS.siteAverageMinN);
    if (isSiteAvg) {
      if (r > maxSiteAvgRes) maxSiteAvgRes = r;
    } else if (r > maxSingletonRes) {
      maxSingletonRes = r;
    }
    const perSampleTh =
      anchorGranularity === 'mixed' ? (isSiteAvg ? siteAvgTh : singletonTh) : sampleTh;
    const qRes = r > perSampleTh;
    const hiLev = h > levThreshold;
    if (qRes) quarantinedIds.push(sorted[i].id);
    if (hiLev) highLevIds.push(sorted[i].id);
    diagnostics.push({
      id: sorted[i].id,
      worldScope: sc,
      fold: foldOf[i],
      sampleN,
      residualThreshold: z0(perSampleTh),
      euclideanResidual: z0(r),
      leverage: z0(h),
      quarantinedResidual: qRes,
      highLeverage: hiLev,
    });
  }

  const globalCvRmse = Math.sqrt(globalSqSum / N);
  const regionCvRmse = Object.create(null) as Record<string, number>;
  let passesRegion = true;
  for (const sc of Object.keys(regSq).sort()) {
    const rmse = Math.sqrt(regSq[sc].sq / regSq[sc].n);
    regionCvRmse[sc] = z0(rmse);
    if (rmse >= regionTh) passesRegion = false;
  }
  const passesGlobal = globalCvRmse < globalTh;

  return deepFreeze({
    basisCode: 3 as const,
    basisLabel: 'open_basis_procrustes_pca' as const,
    anchorGranularity,
    dimensions: D,
    anchorCount: N,
    folds,
    globalCvRmse: z0(globalCvRmse),
    globalPerAxisCvRmse: z0(globalCvRmse / Math.sqrt(D)),
    meanEuclideanResidual: z0(globalSum / N),
    maxSampleResidual: z0(maxRes),
    maxSiteAverageResidual: z0(maxSiteAvgRes),
    maxSingletonResidual: z0(maxSingletonRes),
    regionCvRmse: Object.freeze(regionCvRmse),
    globalRmseThreshold: z0(globalTh),
    regionRmseThreshold: z0(regionTh),
    sampleResidualThreshold: z0(sampleTh),
    siteAverageResidualThreshold: z0(siteAvgTh),
    singletonResidualThreshold: z0(singletonTh),
    leverageThreshold: z0(levThreshold),
    passesGlobalRmseGate: passesGlobal,
    passesRegionRmseGate: passesRegion,
    passesQ11Gate: passesGlobal && passesRegion && quarantinedIds.length === 0,
    quarantinedSampleIds: quarantinedIds,
    highLeverageSampleIds: highLevIds,
    sampleDiagnostics: diagnostics,
    fullModel,
  });
}

/**
 * Construct a fail-closed `.ohge v2` `OhgeV2PaneMeta` header payload (`basisCode = 3`,
 * `basisLabel = 'open_basis_procrustes_pca'`) enforcing `m11-7` Gate 0 and Q-11 CV RMSE `< 0.0040`.
 */
export function buildTrackBProcrustesPaneMeta(
  model: TrackBProcrustesModel,
  cvResult: TrackBProcrustesCvResult,
  options: BuildTrackBPaneMetaOptions,
): OhgeV2PaneMeta {
  if (!model || typeof model !== 'object' || !cvResult || typeof cvResult !== 'object' || !options || typeof options !== 'object') {
    throw new RangeError('model, cvResult, and options must be objects');
  }
  if (model.basisCode !== 3 || model.basisLabel !== 'open_basis_procrustes_pca') {
    throw new RangeError('m11-7 Gate 0 violation: Track B Procrustes model must carry basisCode=3 (open_basis_procrustes_pca)');
  }
  if (cvResult.basisCode !== 3 || cvResult.basisLabel !== 'open_basis_procrustes_pca') {
    throw new RangeError('m11-7 Gate 0 violation: Track B Procrustes CV result must carry basisCode=3 (open_basis_procrustes_pca)');
  }
  if (model.dimensions !== 25 || cvResult.dimensions !== 25) {
    throw new RangeError('orthogonal_procrustes_25d requires exact 25D Procrustes model and CV result');
  }
  if (typeof model.transformSha256 !== 'string' || !SHA256_HEX_RE.test(model.transformSha256)) {
    throw new RangeError('model.transformSha256 must be a 64-char hex SHA-256');
  }
  if (!cvResult.fullModel || model.transformSha256 !== cvResult.fullModel.transformSha256) {
    throw new RangeError('Procrustes model transformSha256 does not match cvResult.fullModel.transformSha256');
  }
  if (typeof cvResult.folds !== 'number' || !Number.isInteger(cvResult.folds) || cvResult.folds < 2 || cvResult.folds > 20) {
    throw new RangeError('cvResult.folds must be an integer in [2, 20]');
  }
  if (typeof cvResult.anchorCount !== 'number' || !Number.isInteger(cvResult.anchorCount) || cvResult.anchorCount < cvResult.folds * 2) {
    throw new RangeError('cvResult.anchorCount must be an integer >= folds * 2');
  }
  if (typeof cvResult.globalCvRmse !== 'number' || !Number.isFinite(cvResult.globalCvRmse) || cvResult.globalCvRmse < 0) {
    throw new RangeError('cvResult.globalCvRmse must be a finite number >= 0');
  }
  if (typeof cvResult.maxSampleResidual !== 'number' || !Number.isFinite(cvResult.maxSampleResidual) || cvResult.maxSampleResidual < 0) {
    throw new RangeError('cvResult.maxSampleResidual must be a finite number >= 0');
  }
  if (!cvResult.regionCvRmse || typeof cvResult.regionCvRmse !== 'object' || Array.isArray(cvResult.regionCvRmse)) {
    throw new RangeError('cvResult.regionCvRmse must be a non-empty object');
  }
  const regionVals = Object.values(cvResult.regionCvRmse);
  if (regionVals.length === 0 || !regionVals.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) {
    throw new RangeError('cvResult.regionCvRmse must contain >= 1 finite non-negative regional RMSE');
  }
  if (options.allowFailingCvForAudit !== undefined && typeof options.allowFailingCvForAudit !== 'boolean') {
    throw new RangeError('allowFailingCvForAudit must be a boolean');
  }
  if (
    cvResult.anchorGranularity !== undefined &&
    cvResult.anchorGranularity !== 'site_average' &&
    cvResult.anchorGranularity !== 'singleton' &&
    cvResult.anchorGranularity !== 'mixed'
  ) {
    throw new RangeError('cvResult.anchorGranularity must be site_average, singleton, or mixed');
  }
  if (!options.allowFailingCvForAudit) {
    const gran: TrackBProcrustesAnchorGranularity = cvResult.anchorGranularity ?? 'site_average';
    const hardGlobalPass =
      cvResult.passesGlobalRmseGate === true &&
      cvResult.globalCvRmse < TRACK_B_PROCRUSTES_CONSTANTS.maxGlobalCvRmse;
    const hardRegionPass =
      cvResult.passesRegionRmseGate === true &&
      regionVals.every(v => v < TRACK_B_PROCRUSTES_CONSTANTS.maxRegionCvRmse);
    let residualCeilingPass = false;
    if (gran === 'site_average') {
      residualCeilingPass = cvResult.maxSampleResidual <= TRACK_B_PROCRUSTES_CONSTANTS.maxSiteAverageResidual;
    } else if (gran === 'singleton') {
      residualCeilingPass = cvResult.maxSampleResidual <= TRACK_B_PROCRUSTES_CONSTANTS.maxSingletonResidual;
    } else {
      const mSite = cvResult.maxSiteAverageResidual;
      const mSing = cvResult.maxSingletonResidual;
      residualCeilingPass =
        typeof mSite === 'number' &&
        Number.isFinite(mSite) &&
        mSite >= 0 &&
        mSite <= TRACK_B_PROCRUSTES_CONSTANTS.maxSiteAverageResidual &&
        typeof mSing === 'number' &&
        Number.isFinite(mSing) &&
        mSing >= 0 &&
        mSing <= TRACK_B_PROCRUSTES_CONSTANTS.maxSingletonResidual &&
        cvResult.maxSampleResidual <= TRACK_B_PROCRUSTES_CONSTANTS.maxSingletonResidual;
    }
    const noQuarantined =
      Array.isArray(cvResult.quarantinedSampleIds) &&
      cvResult.quarantinedSampleIds.length === 0 &&
      residualCeilingPass;
    if (cvResult.passesQ11Gate !== true || !hardGlobalPass || !hardRegionPass || !noQuarantined) {
      throw new RangeError(
        `Q-11 Procrustes CV gate failed: globalCvRmse=${cvResult.globalCvRmse.toFixed(6)} (max ${TRACK_B_PROCRUSTES_CONSTANTS.maxGlobalCvRmse}), passesQ11Gate=${String(cvResult.passesQ11Gate)}`,
      );
    }
  }
  if (typeof options.paneReferencePanelId !== 'string' || options.paneReferencePanelId.trim().length === 0) {
    throw new RangeError('paneReferencePanelId must be a non-empty string');
  }
  if (typeof options.paneBasisSha256 !== 'string' || !SHA256_HEX_RE.test(options.paneBasisSha256)) {
    throw new RangeError('paneBasisSha256 must be a 64-char hex SHA-256');
  }
  if (typeof options.paneSampleCount !== 'number' || !Number.isInteger(options.paneSampleCount) || options.paneSampleCount < 1) {
    throw new RangeError('paneSampleCount must be a positive integer');
  }
  return Object.freeze({
    paneScaleMode: 'unit_sum_rms_normalized' as const,
    paneBasisSha256: options.paneBasisSha256.toLowerCase(),
    paneReferencePanelId: options.paneReferencePanelId,
    paneSampleCount: options.paneSampleCount,
    basisLabel: 'open_basis_procrustes_pca' as const,
    procrustesMethod: 'orthogonal_procrustes_25d' as const,
    procrustesCvFolds: cvResult.folds,
    procrustesCvRmse: z0(cvResult.globalCvRmse),
    procrustesAnchorCount: cvResult.anchorCount,
    procrustesTransformSha256: model.transformSha256.toLowerCase(),
  });
}
