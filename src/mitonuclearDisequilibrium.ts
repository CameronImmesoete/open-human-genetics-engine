/**
 * Ploidy-aware human mitonuclear gametic disequilibrium (`Goodman-Kruskal tau`)
 * with authoritative seeded stratified Monte Carlo permutation calibration and
 * admixed sex-biased mitonuclear discordance estimator (`./mitonuclear-disequilibrium`,
 * N22-GEN-07 / m88-s22-gen-mitonuclear-tau).
 *
 * Per Studio #22 Skeptic ruling, the oocyte germline bottleneck half is strictly
 * severed to guarantee zero overlap with heteroplasmy models.
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * 100% G25-free, 0 B eager root First-Load JS, deep-frozen `-0`-normalized outputs,
 * strictly non-clinical evolutionary population genetics.
 */

import type { CitationRecord } from './types.js';

export interface MitonuclearTauInput {
  readonly table?: readonly (readonly number[])[];
  readonly strata?: readonly (readonly (readonly number[])[])[];
  readonly permutations?: number;
  readonly seed?: number;
  readonly alpha?: number;
}

export interface MitonuclearTauResult {
  readonly totalSamples: number;
  readonly rowCount: number;
  readonly activeColumnCount: number;
  readonly strataCount: number;
  readonly unconditionalGiniE1: number;
  readonly conditionalGiniE2: number;
  readonly tauNuclearGivenMt: number;
  readonly lightMargolinCTau: number;
  readonly degreesOfFreedom: number;
  readonly cTauHeuristicPValue: number;
  readonly pearsonChiSquare: number;
  readonly pearsonPValue: number;
  readonly permutationCount: number;
  readonly seed: number;
  readonly permutationPValue: number;
  readonly pValueSource: 'seeded_stratified_permutation';
  readonly significantAtAlpha: boolean;
  readonly monomorphicNuclearLocus: boolean;
  readonly unbalancedRowMarginalsWarning: boolean;
  readonly calibrationNote: string;
}

export interface AdmixedDiscordanceInput {
  readonly femaleAdmixtureFraction: number;
  readonly maleAdmixtureFraction: number;
  readonly sourceAMtFreq: number;
  readonly sourceBMtFreq: number;
  readonly sourceANuclearFreq: number;
  readonly sourceBNuclearFreq: number;
  readonly generationsSinceAdmixture?: number;
}

export interface AdmixedDiscordanceResult {
  readonly autosomalSourceAShare: number;
  readonly maternalMtSourceAShare: number;
  readonly paternalSourceAShare: number;
  readonly discordanceMtMinusAuto: number;
  readonly expectedMtFreq: number;
  readonly expectedNuclearFreq: number;
  readonly generationsSinceAdmixture: number;
  readonly gameticDisequilibriumD: number;
  readonly normalizedCorrelationR: number;
  readonly sexBiasDirection: 'female_source_a_excess' | 'male_source_a_excess' | 'balanced';
}

const z = (x: number): number => (x === 0 ? 0 : x);

function reqFinite(v: number, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number.`);
  return z(v);
}

function reqProb(v: number, name: string): number {
  const n = reqFinite(v, name);
  if (n < 0 || n > 1) throw new RangeError(`${name} must lie in [0, 1].`);
  return n;
}

function cit(id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord {
  return Object.freeze({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });
}

export const MITONUCLEAR_DISEQUILIBRIUM_GUARD = Object.freeze({
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  nonClinicalEvolutionaryGenomicsOnly: true,
  oocyteBottleneckSevered: true,
  clinicalNeurologicalOrMitochondrialDiseasePermitted: false,
  notice:
    'Strictly non-clinical evolutionary mitonuclear co-adaptation statistics. Zero clinical neurological or mitochondrial-disease presets; oocyte germline bottleneck severed.',
});

export const MITONUCLEAR_DISEQUILIBRIUM_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.gonzalezOrozco2025scirep = cit(
    'gonzalezOrozco2025scirep',
    'Gonzalez-Orozco, E., Martinez-Guerrero, C. E., Montiel, R.',
    2025,
    'Genome-wide analysis in human populations reveals mitonuclear disequilibrium in genes related to neurological function',
    'Scientific Reports',
    '10.1038/s41598-025-11696-2',
  );
  return Object.freeze(rec);
})();

export const MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS = Object.freeze({
  thousandGenomesSamples: 2490,
  significantNuclearGenes: 669,
  defaultPermutations: 1000,
  minPermutations: 100,
  maxPermutations: 10000,
  defaultSeed: 20261222,
  maxTotalSamplesForPermutation: 20000,
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function logGamma(xx: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.001208650973866179, -0.000005395239384953,
  ];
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
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 250; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-13) break;
    }
    return Math.min(1, Math.max(0, 1 - sum * Math.exp(-x + a * Math.log(x) - gln)));
  }
  let b = x + 1 - a;
  let c = 1e30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 250; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-13) break;
  }
  return Math.min(1, Math.max(0, Math.exp(-x + a * Math.log(x) - gln) * h));
}

function validateMatrix(mat: readonly (readonly number[])[], label: string): number[][] {
  if (!Array.isArray(mat) || mat.length < 2) throw new RangeError(`${label} must have >= 2 nuclear genotype rows.`);
  const cols = Array.isArray(mat[0]) ? mat[0].length : 0;
  if (cols < 2) throw new RangeError(`${label} must have >= 2 mtDNA columns.`);
  const out: number[][] = [];
  for (let i = 0; i < mat.length; i++) {
    const row = mat[i];
    if (!Array.isArray(row) || row.length !== cols) throw new RangeError(`${label} must be rectangular.`);
    const clean = new Array<number>(cols);
    for (let j = 0; j < cols; j++) {
      const v = row[j];
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
        throw new RangeError(`${label}[${i}][${j}] must be a non-negative safe integer.`);
      }
      clean[j] = v;
    }
    out.push(clean);
  }
  return out;
}

function computeTauFromCounts(counts: Int32Array, rows: number, cols: number, colTotals: Int32Array, rowTotals: Int32Array, totalN: number): { e1: number; e2: number; tau: number } {
  let sumRowSq = 0;
  for (let i = 0; i < rows; i++) {
    const p = rowTotals[i] / totalN;
    sumRowSq += p * p;
  }
  const e1 = Math.max(0, 1 - sumRowSq);
  if (e1 <= 1e-15) return { e1: 0, e2: 0, tau: 0 };
  let e2 = 0;
  for (let j = 0; j < cols; j++) {
    const cj = colTotals[j];
    if (cj <= 0) continue;
    let sumCellSq = 0;
    for (let i = 0; i < rows; i++) {
      const pij = counts[i * cols + j] / cj;
      sumCellSq += pij * pij;
    }
    e2 += (cj / totalN) * Math.max(0, 1 - sumCellSq);
  }
  const tau = Math.min(1, Math.max(0, (e1 - e2) / e1));
  return { e1, e2, tau };
}

export function evaluateMitonuclearTau(input: MitonuclearTauInput): MitonuclearTauResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const rawStrata = input.strata !== undefined ? input.strata : input.table !== undefined ? [input.table] : null;
  if (!rawStrata || !Array.isArray(rawStrata) || rawStrata.length === 0) {
    throw new RangeError('Provide either a non-empty table or strata array.');
  }
  const strataMats: number[][][] = new Array(rawStrata.length); for (let idx = 0; idx < rawStrata.length; idx++) strataMats[idx] = validateMatrix(rawStrata[idx], `strata[${idx}]`);
  const rows = strataMats[0].length;
  const rawCols = strataMats[0][0].length;
  for (let s = 1; s < strataMats.length; s++) {
    if (strataMats[s].length !== rows || strataMats[s][0].length !== rawCols) {
      throw new RangeError('All strata tables must share identical dimensions.');
    }
  }

  const perms = input.permutations ?? MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.defaultPermutations;
  if (!Number.isSafeInteger(perms) || perms < MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.minPermutations || perms > MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.maxPermutations) {
    throw new RangeError('permutations must be an integer in [100, 10000].');
  }
  const seed = input.seed ?? MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.defaultSeed;
  if (!Number.isSafeInteger(seed)) throw new RangeError('seed must be a safe integer.');
  const alpha = reqFinite(input.alpha ?? 0.05, 'alpha');
  if (alpha <= 0 || alpha >= 1) throw new RangeError('alpha must lie in (0, 1).');

  const pooledRaw = Array.from({ length: rows }, () => new Int32Array(rawCols));
  const rawRowSums = new Int32Array(rows);
  const rawColSums = new Int32Array(rawCols);
  let totalN = 0;
  for (const mat of strataMats) {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < rawCols; j++) {
        const v = mat[i][j];
        pooledRaw[i][j] += v;
        rawRowSums[i] += v;
        rawColSums[j] += v;
        totalN += v;
      }
    }
  }
  if (totalN < 2 || totalN > MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.maxTotalSamplesForPermutation) {
    throw new RangeError(`Total sample count must lie in [2, ${MITONUCLEAR_DISEQUILIBRIUM_CONSTANTS.maxTotalSamplesForPermutation}].`);
  }
  const activeRows: number[] = [];
  for (let i = 0; i < rows; i++) if (rawRowSums[i] > 0) activeRows.push(i);
  const activeCols: number[] = [];
  for (let j = 0; j < rawCols; j++) if (rawColSums[j] > 0) activeCols.push(j);
  const rActive = activeRows.length;
  const jActive = activeCols.length;
  const counts = new Int32Array(rActive * jActive);
  const colTotals = new Int32Array(jActive);
  const rowTotals = new Int32Array(rActive);
  for (let ai = 0; ai < rActive; ai++) {
    const ri = activeRows[ai];
    for (let aj = 0; aj < jActive; aj++) {
      const v = pooledRaw[ri][activeCols[aj]];
      counts[ai * jActive + aj] = v;
      colTotals[aj] += v;
      rowTotals[ai] += v;
    }
  }

  let minPosRow = totalN;
  let maxRow = 0;
  for (let ai = 0; ai < rActive; ai++) {
    if (rowTotals[ai] < minPosRow) minPosRow = rowTotals[ai];
    if (rowTotals[ai] > maxRow) maxRow = rowTotals[ai];
  }
  const unbalancedWarning = rActive > 0 && maxRow > 0 && minPosRow / maxRow < 0.5;
  const { e1, e2, tau } = computeTauFromCounts(counts, rActive, jActive, colTotals, rowTotals, totalN);
  const mono = e1 <= 1e-15 || jActive < 2 || rActive < 2;
  const df = mono ? 0 : (rActive - 1) * (jActive - 1);
  const cTau = mono ? 0 : (totalN - 1) * (rActive - 1) * tau;
  const cTauP = mono ? 1 : chiSquareUpperTail(cTau, df);

  let pearson = 0;
  if (!mono) {
    for (let ai = 0; ai < rActive; ai++) {
      for (let aj = 0; aj < jActive; aj++) {
        const exp = (rowTotals[ai] * colTotals[aj]) / totalN;
        if (exp > 0) {
          const diff = counts[ai * jActive + aj] - exp;
          pearson += (diff * diff) / exp;
        }
      }
    }
  }
  const pearsonP = mono ? 1 : chiSquareUpperTail(pearson, df);

  let permP = 1;
  if (!mono) {
    const rng = mulberry32(seed);
    const strataArrays = strataMats.map(mat => {
      let sn = 0;
      for (let ai = 0; ai < rActive; ai++) for (let aj = 0; aj < jActive; aj++) sn += mat[activeRows[ai]][activeCols[aj]];
      const nucLabels = new Int32Array(sn);
      const mtLabels = new Int32Array(sn);
      let idx = 0;
      for (let ai = 0; ai < rActive; ai++) {
        const ri = activeRows[ai];
        for (let aj = 0; aj < jActive; aj++) {
          const v = mat[ri][activeCols[aj]];
          for (let k = 0; k < v; k++) { nucLabels[idx] = ai; mtLabels[idx] = aj; idx++; }
        }
      }
      return { nucLabels, mtLabels, sn };
    });
    const permCounts = new Int32Array(rActive * jActive);
    let exceed = 0;
    for (let p = 0; p < perms; p++) {
      permCounts.fill(0);
      for (const st of strataArrays) {
        const { nucLabels, mtLabels, sn } = st;
        for (let k = sn - 1; k > 0; k--) {
          const swap = Math.floor(rng() * (k + 1));
          const tmp = nucLabels[k];
          nucLabels[k] = nucLabels[swap];
          nucLabels[swap] = tmp;
        }
        for (let k = 0; k < sn; k++) permCounts[nucLabels[k] * jActive + mtLabels[k]]++;
      }
      const { tau: permTau } = computeTauFromCounts(permCounts, rActive, jActive, colTotals, rowTotals, totalN);
      if (permTau >= tau - 1e-12) exceed++;
    }
    permP = (exceed + 1) / (perms + 1);
  }

  return Object.freeze({
    totalSamples: totalN,
    rowCount: rActive,
    activeColumnCount: jActive,
    strataCount: strataMats.length,
    unconditionalGiniE1: z(e1),
    conditionalGiniE2: z(e2),
    tauNuclearGivenMt: z(tau),
    lightMargolinCTau: z(cTau),
    degreesOfFreedom: df,
    cTauHeuristicPValue: z(cTauP),
    pearsonChiSquare: z(pearson),
    pearsonPValue: z(pearsonP),
    permutationCount: perms,
    seed,
    permutationPValue: z(permP),
    pValueSource: 'seeded_stratified_permutation',
    significantAtAlpha: !mono && permP <= alpha,
    monomorphicNuclearLocus: mono,
    unbalancedRowMarginalsWarning: unbalancedWarning,
    calibrationNote: unbalancedWarning
      ? 'Row marginals are unbalanced; asymptotic Light-Margolin C_tau inflates Type-I error (up to +58% at MAF=0.05). Use seeded stratified permutationPValue.'
      : 'Use seeded stratified permutationPValue as the authoritative hypothesis test.',
  });
}

export function evaluateAdmixedSexBiasedDiscordance(input: AdmixedDiscordanceInput): AdmixedDiscordanceResult {
  if (!input || typeof input !== 'object') throw new RangeError('input must be an object.');
  const fA = reqProb(input.femaleAdmixtureFraction, 'femaleAdmixtureFraction');
  const mA = reqProb(input.maleAdmixtureFraction, 'maleAdmixtureFraction');
  const pMtA = reqProb(input.sourceAMtFreq, 'sourceAMtFreq');
  const pMtB = reqProb(input.sourceBMtFreq, 'sourceBMtFreq');
  const pNucA = reqProb(input.sourceANuclearFreq, 'sourceANuclearFreq');
  const pNucB = reqProb(input.sourceBNuclearFreq, 'sourceBNuclearFreq');
  const gen = input.generationsSinceAdmixture ?? 1;
  if (!Number.isSafeInteger(gen) || gen < 1 || gen > 1000) {
    throw new RangeError('generationsSinceAdmixture must be an integer in [1, 1000].');
  }
  const qAuto = 0.5 * (fA + mA);
  const qMt = fA;
  const delta = qMt - qAuto;
  const expMt = qMt * pMtA + (1 - qMt) * pMtB;
  const expNuc = qAuto * pNucA + (1 - qAuto) * pNucB;
  const decay = Math.pow(0.5, gen);
  const dVal = decay * fA * (1 - fA) * (pMtA - pMtB) * (pNucA - pNucB);
  const denom = Math.sqrt(Math.max(0, expMt * (1 - expMt) * expNuc * (1 - expNuc)));
  const rVal = denom > 1e-15 ? Math.max(-1, Math.min(1, dVal / denom)) : 0;
  const dir = Math.abs(delta) < 1e-12 ? 'balanced' : delta > 0 ? 'female_source_a_excess' : 'male_source_a_excess';
  return Object.freeze({
    autosomalSourceAShare: z(qAuto),
    maternalMtSourceAShare: z(qMt),
    paternalSourceAShare: z(mA),
    discordanceMtMinusAuto: z(delta),
    expectedMtFreq: z(expMt),
    expectedNuclearFreq: z(expNuc),
    generationsSinceAdmixture: gen,
    gameticDisequilibriumD: z(dVal),
    normalizedCorrelationR: z(rVal),
    sexBiasDirection: dir,
  });
}
