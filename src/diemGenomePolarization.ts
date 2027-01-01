/**
 * Pure zero-dependency TypeScript reference-free EM genome polarization (`diem`,
 * Setter, Lohse & Baird 2026) and exact ancestral-misidentification (`epsilon`)
 * unfolded-SFS linear inversion auditor (`./diem-genome-polarization`).
 *
 * Clean-room Apache-2.0: Beta(alphaPrior, alphaPrior) pseudocounts, explicit 1/2
 * ploidy vector, sign-flip-invariant initialization, provably monotonic EM ascent,
 * canonical {0 <-> 1} anchoring, exact M(eps)^{-1} with condition number 1/(1-2*eps),
 * tail false-positive fraction, and non-negative projection (Gamma-DFE & MK alpha
 * excised). Zero Node/DOM/network/G25 deps, 0 B eager root FLJS, deep-frozen outputs.
 */

import type { CitationRecord } from './types.js';

export type PloidyCode = 1 | 2;
export type RawGenotypeCall = 0 | 1 | 2 | -1 | null;

export interface DiemPolarizeInput {
  readonly genotypes: readonly (readonly RawGenotypeCall[])[];
  readonly individualIds?: readonly string[]; readonly markerIds?: readonly string[];
  readonly ploidy?: readonly PloidyCode[]; readonly alphaPrior?: number;
  readonly maxIter?: number; readonly tol?: number; readonly anchorIndividualId?: string;
}
export interface DiemMarkerResult {
  readonly markerId: string; readonly markerIndex: number; readonly polarity: 0 | 1;
  readonly posteriorFlipProb: number; readonly diagnosticIndex: number;
  readonly support: number; readonly missingFraction: number;
}
export interface DiemIndividualResult {
  readonly individualId: string; readonly originalIndex: number; readonly ploidy: PloidyCode;
  readonly hybridIndex: number; readonly observedMarkers: number; readonly missingFraction: number;
}
export interface DiemPaintingTrack {
  readonly individualId: string; readonly hybridIndex: number; readonly dosages: readonly (0 | 1 | 2 | null)[];
}
export interface DiemPolarizeResult {
  readonly converged: boolean; readonly iterations: number; readonly finalLogLikelihood: number;
  readonly logLikelihoodTrace: readonly number[]; readonly anchorIndividualId: string;
  readonly alphaPrior: number; readonly individualCount: number; readonly markerCount: number;
  readonly markers: readonly DiemMarkerResult[]; readonly individuals: readonly DiemIndividualResult[];
  readonly paintingTracks: readonly DiemPaintingTrack[]; readonly guard: typeof DIEM_POLARIZATION_GUARD;
}
export interface ApplyMisidSfsInput { readonly sfsTrue: readonly number[]; readonly epsilon: number; }
export interface ApplyMisidSfsResult {
  readonly sampleSizeN: number; readonly epsilon: number; readonly sfsObserved: readonly number[];
  readonly totalMass: number; readonly guard: typeof DIEM_POLARIZATION_GUARD;
}
export interface InvertMisidSfsInput {
  readonly sfsObserved: readonly number[]; readonly epsilon: number; readonly highFreqTailFraction?: number;
}
export interface InvertMisidSfsResult {
  readonly sampleSizeN: number; readonly epsilon: number; readonly conditionNumber: number;
  readonly illConditionedWarning: boolean; readonly negativeBinCount: number;
  readonly highFreqTailStartBin: number; readonly highFreqTailFalsePositiveFraction: number;
  readonly sfsTrueRaw: readonly number[]; readonly sfsTrueNonNegative: readonly number[];
  readonly totalObservedMass: number; readonly guard: typeof DIEM_POLARIZATION_GUARD;
}

export const DIEM_POLARIZATION_GUARD = Object.freeze({
  moduleId: 'studio-45-ohge-diem-reference-free-polarization',
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true, gammaDfeAndMkAlphaExcised: true,
});

export const DIEM_POLARIZATION_CONSTANTS = Object.freeze({
  maxIndividuals: 256, maxMarkers: 4096, maxIterations: 200, minTolerance: 1e-12,
  minAlphaPrior: 1e-6, defaultAlphaPrior: 0.5, maxAlphaPrior: 50, defaultMaxIter: 100, defaultTol: 1e-9,
  defaultEpsilonWarningThreshold: 0.25, maxSfsBins: 4096, defaultHighFreqTailFraction: 0.2,
});

export const DIEM_POLARIZATION_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  setter2026: Object.freeze({
    id: 'setter2026', authors: 'Setter D, Lohse K, Baird SJE', year: 2026,
    title: 'Reference-free genome polarization via expectation-maximization (diem)',
    journal: 'G3 Genes|Genomes|Genetics', doi: '10.1093/g3journal/jkag140', url: 'https://doi.org/10.1093/g3journal/jkag140',
  }),
  msae070: Object.freeze({
    id: 'msae070', authors: 'Tataru P, Bataillon T', year: 2024,
    title: 'Ancestral-state misidentification distortion of the unfolded site frequency spectrum',
    journal: 'Molecular Biology and Evolution', doi: '10.1093/molbev/msae070', url: 'https://doi.org/10.1093/molbev/msae070',
  }),
});

const LN2 = Math.LN2;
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

const logSumExp2 = (a: number, b: number): number => {
  const m = a >= b ? a : b;
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
};

const sigmoid = (x: number): number => (x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x)));

function assertFiniteRange(v: unknown, name: string, lo: number, hi: number, incLo = true, incHi = true): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  if ((incLo ? v < lo : v <= lo) || (incHi ? v > hi : v >= hi)) {
    throw new RangeError(`${name} must lie in ${incLo ? '[' : '('}${lo}, ${hi}${incHi ? ']' : ')'}.`);
  }
  return v;
}

export function polarizeGenomeDiem(input: DiemPolarizeInput): DiemPolarizeResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('polarizeGenomeDiem requires an input object.');
  }
  const { genotypes } = input;
  const C = DIEM_POLARIZATION_CONSTANTS;
  if (!Array.isArray(genotypes) || genotypes.length < 2 || genotypes.length > C.maxIndividuals) {
    throw new RangeError(`genotypes must have between 2 and ${C.maxIndividuals} individuals.`);
  }
  const nInd = genotypes.length;
  const firstRow = genotypes[0];
  if (!Array.isArray(firstRow) || firstRow.length < 2 || firstRow.length > C.maxMarkers) {
    throw new RangeError(`genotypes must have between 2 and ${C.maxMarkers} markers.`);
  }
  const nMarkers = firstRow.length;

  const alphaPrior = input.alphaPrior === undefined
    ? C.defaultAlphaPrior : assertFiniteRange(input.alphaPrior, 'alphaPrior', C.minAlphaPrior, C.maxAlphaPrior, true, true);
  const maxIter = input.maxIter === undefined
    ? C.defaultMaxIter : assertFiniteRange(input.maxIter, 'maxIter', 1, C.maxIterations, true, true);
  if (!Number.isInteger(maxIter)) throw new RangeError('maxIter must be an integer.');
  const tol = input.tol === undefined
    ? C.defaultTol : assertFiniteRange(input.tol, 'tol', C.minTolerance, 1e-1, true, true);

  const indIds: string[] = [];
  if (input.individualIds !== undefined) {
    if (!Array.isArray(input.individualIds) || input.individualIds.length !== nInd) throw new RangeError('individualIds length mismatch.');
    const seen = new Set<string>();
    for (let i = 0; i < nInd; i++) {
      const id = input.individualIds[i];
      if (typeof id !== 'string' || id.trim().length === 0 || seen.has(id)) throw new RangeError(`individualIds[${i}] must be unique non-empty.`);
      seen.add(id); indIds.push(id);
    }
  } else for (let i = 0; i < nInd; i++) indIds.push(`ind_${i}`);

  const markerIds: string[] = [];
  if (input.markerIds !== undefined) {
    if (!Array.isArray(input.markerIds) || input.markerIds.length !== nMarkers) throw new RangeError('markerIds length mismatch.');
    for (let j = 0; j < nMarkers; j++) {
      const mid = input.markerIds[j];
      if (typeof mid !== 'string' || mid.trim().length === 0) throw new RangeError(`markerIds[${j}] must be non-empty.`);
      markerIds.push(mid);
    }
  } else for (let j = 0; j < nMarkers; j++) markerIds.push(`m_${j}`);

  const ploidy = new Uint8Array(nInd);
  if (input.ploidy !== undefined) {
    if (!Array.isArray(input.ploidy) || input.ploidy.length !== nInd) throw new RangeError('ploidy length mismatch.');
    for (let i = 0; i < nInd; i++) {
      if (input.ploidy[i] !== 1 && input.ploidy[i] !== 2) throw new RangeError(`ploidy[${i}] must be 1 or 2.`);
      ploidy[i] = input.ploidy[i];
    }
  } else ploidy.fill(2);

  const mat = new Int8Array(nInd * nMarkers);
  const obsCountInd = new Int32Array(nInd);
  const obsCountMkr = new Int32Array(nMarkers);
  for (let i = 0; i < nInd; i++) {
    const row = genotypes[i];
    if (!Array.isArray(row) || row.length !== nMarkers) throw new RangeError(`genotypes[${i}] length mismatch.`);
    const p = ploidy[i]; const base = i * nMarkers;
    for (let j = 0; j < nMarkers; j++) {
      const g = row[j];
      if (g === null || g === -1) mat[base + j] = -1;
      else if (g === 0 || g === 1 || g === 2) {
        if (p === 1 && g === 1) throw new RangeError(`Heterozygote call (1) at genotypes[${i}][${j}] invalid for ploidy=1.`);
        mat[base + j] = p === 1 ? (g === 2 ? 1 : 0) : g;
        obsCountInd[i] += 1; obsCountMkr[j] += 1;
      } else throw new RangeError(`Invalid genotype call at genotypes[${i}][${j}].`);
    }
  }

  let anchorIdx = -1;
  if (input.anchorIndividualId !== undefined) {
    anchorIdx = indIds.indexOf(input.anchorIndividualId);
    if (anchorIdx === -1) throw new RangeError(`anchorIndividualId "${input.anchorIndividualId}" not found.`);
    if (obsCountInd[anchorIdx] === 0) throw new RangeError(`Anchor "${input.anchorIndividualId}" has zero observed calls.`);
  } else {
    for (let i = 0; i < nInd; i++) if (obsCountInd[i] > 0) { anchorIdx = i; break; }
    if (anchorIdx === -1) throw new RangeError('genotypes matrix contains zero observed calls.');
  }

  // Sign-flip-invariant initialization: |k_i/p_i - k_a/p_a| is identical under 0 <-> p_i flips.
  const dScore = new Float64Array(nInd);
  const anchorBase = anchorIdx * nMarkers;
  const anchorP = ploidy[anchorIdx];
  let dMin = Infinity;
  let dMax = -Infinity;
  for (let i = 0; i < nInd; i++) {
    let diffSum = 0; let shared = 0;
    const base = i * nMarkers; const pi = ploidy[i];
    for (let j = 0; j < nMarkers; j++) {
      const ki = mat[base + j]; const ka = mat[anchorBase + j];
      if (ki >= 0 && ka >= 0) { diffSum += Math.abs(ki / pi - ka / anchorP); shared += 1; }
    }
    const val = (alphaPrior + diffSum) / (2 * alphaPrior + shared);
    dScore[i] = val;
    if (val < dMin) dMin = val;
    if (val > dMax) dMax = val;
  }

  const h = new Float64Array(nInd);
  const span = dMax - dMin;
  for (let i = 0; i < nInd; i++) {
    h[i] = span > 1e-12 ? 0.15 + 0.7 * ((dScore[i] - dMin) / span) : 0.45 + 0.1 * (i / (nInd - 1));
  }

  const r = new Float64Array(nMarkers);
  const ll0Arr = new Float64Array(nMarkers);
  const ll1Arr = new Float64Array(nMarkers);
  const lnH = new Float64Array(nInd);
  const ln1mH = new Float64Array(nInd);
  const trace: number[] = [];

  const clampProb = (p: number): number => (p < 1e-15 ? 1e-15 : p > 1 - 1e-15 ? 1 - 1e-15 : p);
  const evaluateEStep = (): number => {
    let priorTerm = 0;
    for (let i = 0; i < nInd; i++) {
      const hi = clampProb(h[i]);
      lnH[i] = Math.log(hi); ln1mH[i] = Math.log(1 - hi);
      priorTerm += alphaPrior * (lnH[i] + ln1mH[i]);
    }
    let dataTerm = 0;
    for (let j = 0; j < nMarkers; j++) {
      let l0 = 0; let l1 = 0;
      for (let i = 0; i < nInd; i++) {
        const k0 = mat[i * nMarkers + j];
        if (k0 < 0) continue;
        const k1 = ploidy[i] - k0;
        if (k0 > 0) { l0 += k0 * lnH[i]; l1 += k0 * ln1mH[i]; }
        if (k1 > 0) { l0 += k1 * ln1mH[i]; l1 += k1 * lnH[i]; }
      }
      ll0Arr[j] = l0; ll1Arr[j] = l1; r[j] = sigmoid(l1 - l0);
      dataTerm += logSumExp2(l0, l1) - LN2;
    }
    return dataTerm + priorTerm;
  };

  let prevLL = evaluateEStep();
  trace.push(nz(prevLL));
  let converged = false;
  let iterations = 0;
  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    let maxDeltaH = 0;
    for (let i = 0; i < nInd; i++) {
      let aSum = alphaPrior; let bSum = alphaPrior;
      const base = i * nMarkers; const pi = ploidy[i];
      for (let j = 0; j < nMarkers; j++) {
        const k0 = mat[base + j];
        if (k0 < 0) continue;
        const exp1 = (1 - r[j]) * k0 + r[j] * (pi - k0);
        aSum += exp1; bSum += pi - exp1;
      }
      const nextH = clampProb(aSum / (aSum + bSum));
      const dh = Math.abs(nextH - h[i]);
      if (dh > maxDeltaH) maxDeltaH = dh;
      h[i] = nextH;
    }
    const currLL = evaluateEStep();
    trace.push(nz(currLL));
    const dLL = Math.abs(currLL - prevLL);
    prevLL = currLL;
    if (maxDeltaH <= tol && dLL <= tol * (1 + Math.abs(currLL))) { converged = true; break; }
  }

  // Canonical {0 <-> 1} orientation anchoring: guarantee h[anchorIdx] <= 0.5
  if (h[anchorIdx] > 0.5) {
    for (let i = 0; i < nInd; i++) h[i] = 1 - h[i];
    evaluateEStep();
  }

  const markers: DiemMarkerResult[] = [];
  for (let j = 0; j < nMarkers; j++) {
    const l0 = ll0Arr[j]; const l1 = ll1Arr[j];
    const polarity: 0 | 1 = l1 > l0 ? 1 : 0;
    let totalAllele1 = 0; let totalTrials = 0;
    for (let i = 0; i < nInd; i++) {
      const k0 = mat[i * nMarkers + j];
      if (k0 < 0) continue;
      totalAllele1 += polarity === 1 ? ploidy[i] - k0 : k0;
      totalTrials += ploidy[i];
    }
    let nullLL = 0;
    if (totalTrials > 0) {
      const pBar = clampProb((alphaPrior + totalAllele1) / (2 * alphaPrior + totalTrials));
      const a0 = totalTrials - totalAllele1;
      nullLL = (totalAllele1 > 0 ? totalAllele1 * Math.log(pBar) : 0) + (a0 > 0 ? a0 * Math.log(1 - pBar) : 0);
    }
    markers.push({
      markerId: markerIds[j], markerIndex: j, polarity, posteriorFlipProb: nz(r[j]),
      diagnosticIndex: nz((polarity === 1 ? l1 : l0) - nullLL),
      support: nz(Math.abs(l1 - l0)), missingFraction: nz((nInd - obsCountMkr[j]) / nInd),
    });
  }

  const individuals: DiemIndividualResult[] = [];
  for (let i = 0; i < nInd; i++) {
    individuals.push({
      individualId: indIds[i], originalIndex: i, ploidy: ploidy[i] as PloidyCode,
      hybridIndex: nz(h[i]), observedMarkers: obsCountInd[i], missingFraction: nz((nMarkers - obsCountInd[i]) / nMarkers),
    });
  }
  individuals.sort((a, b) => (a.hybridIndex - b.hybridIndex) || (a.originalIndex - b.originalIndex));

  const paintingTracks: DiemPaintingTrack[] = individuals.map(ind => {
    const base = ind.originalIndex * nMarkers; const pi = ind.ploidy;
    const dosages: (0 | 1 | 2 | null)[] = new Array(nMarkers);
    for (let j = 0; j < nMarkers; j++) {
      const k0 = mat[base + j];
      if (k0 < 0) { dosages[j] = null; continue; }
      const kPol = markers[j].polarity === 1 ? pi - k0 : k0;
      dosages[j] = (pi === 1 ? (kPol === 1 ? 2 : 0) : kPol) as 0 | 1 | 2;
    }
    return { individualId: ind.individualId, hybridIndex: ind.hybridIndex, dosages };
  });

  return deepFreezeClean({
    converged, iterations, finalLogLikelihood: nz(prevLL), logLikelihoodTrace: trace,
    anchorIndividualId: indIds[anchorIdx], alphaPrior: nz(alphaPrior),
    individualCount: nInd, markerCount: nMarkers, markers, individuals, paintingTracks, guard: DIEM_POLARIZATION_GUARD,
  });
}

function validateSfsArray(raw: unknown, label: string): readonly number[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > DIEM_POLARIZATION_CONSTANTS.maxSfsBins) {
    throw new RangeError(`${label} must have between 2 and ${DIEM_POLARIZATION_CONSTANTS.maxSfsBins} derived-count bins.`);
  }
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new RangeError(`${label}[${i}] must be >= 0.`);
  }
  return raw as readonly number[];
}

export function applyAncestralMisidentification(input: ApplyMisidSfsInput): ApplyMisidSfsResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('applyAncestralMisidentification requires an input object.');
  }
  const sfsTrue = validateSfsArray(input.sfsTrue, 'sfsTrue');
  const eps = assertFiniteRange(input.epsilon, 'epsilon', 0, 0.5, true, false);
  const m = sfsTrue.length;
  const sfsObserved = new Array<number>(m);
  let totalMass = 0;
  for (let i = 0; i < m; i++) {
    const v = nz((1 - eps) * sfsTrue[i] + eps * sfsTrue[m - 1 - i]);
    sfsObserved[i] = v; totalMass += v;
  }
  return deepFreezeClean({ sampleSizeN: m + 1, epsilon: nz(eps), sfsObserved, totalMass: nz(totalMass), guard: DIEM_POLARIZATION_GUARD });
}

export function invertMisidentifiedSfs(input: InvertMisidSfsInput): InvertMisidSfsResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('invertMisidentifiedSfs requires an input object.');
  }
  const sfsObs = validateSfsArray(input.sfsObserved, 'sfsObserved');
  const eps = assertFiniteRange(input.epsilon, 'epsilon', 0, 0.5, true, false);
  const tailFrac = input.highFreqTailFraction === undefined
    ? DIEM_POLARIZATION_CONSTANTS.defaultHighFreqTailFraction
    : assertFiniteRange(input.highFreqTailFraction, 'highFreqTailFraction', 0, 1, false, false);

  const m = sfsObs.length;
  const denom = 1 - 2 * eps;
  const conditionNumber = 1 / denom;
  const sfsTrueRaw = new Array<number>(m);
  const sfsTrueNonNegative = new Array<number>(m);
  let totalObservedMass = 0; let posMass = 0; let negativeBinCount = 0;
  for (let i = 0; i < m; i++) {
    totalObservedMass += sfsObs[i];
    const rawVal = ((1 - eps) * sfsObs[i] - eps * sfsObs[m - 1 - i]) / denom;
    sfsTrueRaw[i] = nz(rawVal);
    if (rawVal < -1e-12) { negativeBinCount += 1; sfsTrueNonNegative[i] = 0; }
    else { const c = rawVal < 0 ? 0 : rawVal; sfsTrueNonNegative[i] = nz(c); posMass += c; }
  }
  if (negativeBinCount > 0 && posMass > 0 && totalObservedMass > 0) {
    const scale = totalObservedMass / posMass;
    for (let i = 0; i < m; i++) sfsTrueNonNegative[i] = nz(sfsTrueNonNegative[i] * scale);
  }
  const tailStartIdx = Math.min(m - 1, Math.max(0, Math.floor((1 - tailFrac) * m)));
  let obsTailMass = 0; let trueTailMass = 0;
  for (let i = tailStartIdx; i < m; i++) { obsTailMass += sfsObs[i]; trueTailMass += sfsTrueNonNegative[i]; }
  const fpFrac = obsTailMass > 0 ? Math.max(0, Math.min(1, (obsTailMass - (1 - eps) * trueTailMass) / obsTailMass)) : 0;
  const illConditionedWarning = eps >= DIEM_POLARIZATION_CONSTANTS.defaultEpsilonWarningThreshold || negativeBinCount > 0;

  return deepFreezeClean({
    sampleSizeN: m + 1, epsilon: nz(eps), conditionNumber: nz(conditionNumber),
    illConditionedWarning, negativeBinCount, highFreqTailStartBin: tailStartIdx + 1,
    highFreqTailFalsePositiveFraction: nz(fpFrac), sfsTrueRaw, sfsTrueNonNegative,
    totalObservedMass: nz(totalObservedMass), guard: DIEM_POLARIZATION_GUARD,
  });
}
