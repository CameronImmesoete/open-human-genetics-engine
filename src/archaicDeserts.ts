/**
 * Radiocarbon-anchored Pleistocene archaic admixture pulse timing (45 to 49 ka),
 * exponential recombination tract-length decay, and purifying-selection ODE clearance
 * across the 5 canonical modern human Neanderthal deserts (`./archaic-deserts`, N14-GEN-03).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero Node/DOM/network imports,
 * strictly lazy (`0 B` eager root First-Load JS), deep-frozen outputs, `-0`-normalized.
 */

import type { CitationRecord } from './types.js';

export interface CanonicalArchaicDesert {
  readonly id: 'chr1_desert' | 'chr3_desert' | 'chr7_foxp2_desert' | 'chr8_desert' | 'chr18_desert';
  readonly chr: 'chr1' | 'chr3' | 'chr7' | 'chr8' | 'chr18';
  readonly approxStartMb: number;
  readonly approxEndMb: number;
  readonly approxSpanMb: number;
  readonly landmarkGenes: readonly string[];
  readonly ranis13SegmentsObserved: 0;
  readonly zlatyKunException: boolean;
  readonly caveatNote: string;
  readonly primaryDoi: string;
}

export interface ArchaicTractDecayResult {
  readonly rateLambdaPerMb: number;
  readonly expectedTractMb: number;
  readonly expectedTractCm: number;
  readonly survivalProbAtThreshold: number;
  readonly cdfBelowThreshold: number;
}

export interface AdmixturePulseDateResult {
  readonly inferredGenerations: number;
  readonly pulseAgeBp: number;
  readonly pulseAgeMinBp: number;
  readonly pulseAgeBaselineBp: number;
  readonly pulseAgeMaxBp: number;
  readonly generationSensitivitySpanYr: number;
}

export interface DesertPurgingOdeResult {
  readonly ancestryAtT: number;
  readonly purgedFraction: number;
  readonly purgedRatePerSt: number;
  readonly generationsToClear: number;
  readonly clearedAtT: boolean;
  readonly canonicalDesertCount: 5;
  readonly zlatyKunExceptionCount: 1;
}

function zeroNormalize(value: number): number {
  return value === 0 ? 0 : value;
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== 'object') return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  const keys = Reflect.ownKeys(value as object);
  for (let i = 0; i < keys.length; i++) {
    const child = (value as Record<PropertyKey, unknown>)[keys[i]];
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) {
      deepFreeze(child);
    }
  }
  return value;
}

function requireFiniteFields(record: Record<string, unknown>, fnName: string): void {
  const keys = Object.keys(record);
  for (let i = 0; i < keys.length; i++) {
    const v = record[keys[i]];
    if (typeof v === 'number' && !Number.isFinite(v)) {
      throw new RangeError(`Non-finite output for "${keys[i]}" in ${fnName}`);
    }
  }
}

function cit(
  id: string,
  authors: string,
  year: number,
  title: string,
  journal: string,
  doi: string,
): CitationRecord {
  return Object.freeze({
    id,
    authors,
    year,
    title,
    journal,
    doi,
    url: `https://doi.org/${doi}`,
  });
}

export const ARCHAIC_DESERTS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.sumer2025ranis = cit(
    'sumer2025ranis',
    'Sümer, A. P., Rougier, H., Villalba-Mouco, V., Huang, Y., et al.',
    2025,
    'Earliest modern human genomes constrain timing of Neanderthal admixture',
    'Nature 638:711-717',
    '10.1038/s41586-024-08420-x',
  );
  rec.iasi2024neanderthal = cit(
    'iasi2024neanderthal',
    'Iasi, L. N. M., Chintalapati, M., Skov, L., Mesa, A. B., et al.',
    2024,
    'Neanderthal ancestry through time: Insights from genomes of ancient and present-day humans',
    'Science',
    '10.1126/science.adq3010',
  );
  rec.vernot2016melanesian = cit(
    'vernot2016melanesian',
    'Vernot, B., Tucci, S., Kelso, J., Schraiber, J. G., et al.',
    2016,
    'Excavating Neandertal and Denisovan DNA from the genomes of Melanesian individuals',
    'Science 352(6282):235-239',
    '10.1126/science.aad9416',
  );
  rec.sankararaman2014landscape = cit(
    'sankararaman2014landscape',
    'Sankararaman, S., Mallick, S., Dannemann, M., Prüfer, K., et al.',
    2014,
    'The genomic landscape of Neanderthal ancestry in present-day humans',
    'Nature 507:354-357',
    '10.1038/nature12961',
  );
  rec.juric2016selection = cit(
    'juric2016selection',
    'Juric, I., Aeschbacher, S., & Coop, G.',
    2016,
    'The Strength of Selection against Neanderthal Introgression',
    'PLOS Genetics 12(11):e1006340',
    '10.1371/journal.pgen.1006340',
  );
  rec.harris2016cost = cit(
    'harris2016cost',
    'Harris, K., & Nielsen, R.',
    2016,
    'The Genetic Cost of Neanderthal Introgression',
    'Genetics 203(2):881-891',
    '10.1534/genetics.116.186890',
  );
  return Object.freeze(rec);
})();

export const ARCHAIC_DESERT_GUARD = deepFreeze({
  nonClinicalEducationalOnly: true as const,
  clinicalClaimsPermitted: false as const,
  zlatyKunChr1CaveatDocumented: true as const,
  baselineGenerationYears: 29 as const,
  generationSensitivityRangeYr: [26, 32] as const,
  dataAsOf: '2026-12-19',
});

export const CANONICAL_ARCHAIC_DESERTS: readonly CanonicalArchaicDesert[] = deepFreeze([
  {
    id: 'chr1_desert',
    chr: 'chr1',
    approxStartMb: 102,
    approxEndMb: 114,
    approxSpanMb: 12,
    landmarkGenes: ['COL11A1', 'AMY1', 'NTNG1'],
    ranis13SegmentsObserved: 0 as const,
    zlatyKunException: true,
    caveatNote:
      'Zlatý kůň retains a Neanderthal segment inside the modern chr1 desert whereas Ranis13 has 0 across all 5 deserts, evidencing active purifying clearance around 45 ka (Sümer et al. 2025).',
    primaryDoi: '10.1038/s41586-024-08420-x',
  },
  {
    id: 'chr3_desert',
    chr: 'chr3',
    approxStartMb: 74,
    approxEndMb: 89,
    approxSpanMb: 15,
    landmarkGenes: ['ROBO1', 'ROBO2'],
    ranis13SegmentsObserved: 0 as const,
    zlatyKunException: false,
    caveatNote: 'Depleted of both Neanderthal and Denisovan introgression across present-day human populations.',
    primaryDoi: '10.1126/science.aad9416',
  },
  {
    id: 'chr7_foxp2_desert',
    chr: 'chr7',
    approxStartMb: 106,
    approxEndMb: 124,
    approxSpanMb: 18,
    landmarkGenes: ['FOXP2', 'MDFIC', 'PPP1R3A'],
    ranis13SegmentsObserved: 0 as const,
    zlatyKunException: false,
    caveatNote: 'Largest autosomal archaic introgression desert encompassing the FOXP2 interval.',
    primaryDoi: '10.1126/science.aad9416',
  },
  {
    id: 'chr8_desert',
    chr: 'chr8',
    approxStartMb: 53,
    approxEndMb: 66,
    approxSpanMb: 13,
    landmarkGenes: ['CHD7', 'SOX17', 'ASPH'],
    ranis13SegmentsObserved: 0 as const,
    zlatyKunException: false,
    caveatNote: 'Broadly cleared across early Upper Paleolithic (Ranis13) and present-day non-African genomes.',
    primaryDoi: '10.1038/nature12961',
  },
  {
    id: 'chr18_desert',
    chr: 'chr18',
    approxStartMb: 25,
    approxEndMb: 38,
    approxSpanMb: 13,
    landmarkGenes: ['B4GALT6', 'DTNA', 'MAPRE2'],
    ranis13SegmentsObserved: 0 as const,
    zlatyKunException: false,
    caveatNote: 'Canonical modern human Neanderthal desert cleared within roughly 80 generations of the 45 to 49 ka pulse.',
    primaryDoi: '10.1038/s41586-024-08420-x',
  },
]);

/**
 * Compute exponential recombination tract-length decay after a single-pulse archaic admixture event.
 * Uses `-Math.expm1(-lambda * thresholdMb)` to avoid catastrophic cancellation at small exponents.
 */
export function computeArchaicTractDecay(
  params: Readonly<{
    readonly m: number;
    readonly rMorgansPerMb?: number;
    readonly generations: number;
    readonly thresholdMb?: number;
  }>,
): Readonly<ArchaicTractDecayResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new RangeError('params must be a non-null object');
  }
  const m = params.m;
  const rMorgansPerMb = params.rMorgansPerMb === undefined ? 0.01 : params.rMorgansPerMb;
  const generations = params.generations;
  const thresholdMb = params.thresholdMb === undefined ? 1.0 : params.thresholdMb;

  if (!isFiniteNum(m) || m <= 0 || m >= 0.5) {
    throw new RangeError(`m must be finite in (0, 0.5) (got ${String(m)})`);
  }
  if (!isFiniteNum(rMorgansPerMb) || rMorgansPerMb < 1e-6 || rMorgansPerMb > 0.1) {
    throw new RangeError(`rMorgansPerMb must be finite in [1e-6, 0.1] (got ${String(rMorgansPerMb)})`);
  }
  if (!isFiniteNum(generations) || generations < 1 + 1e-9 || generations > 100_000) {
    throw new RangeError(`generations must be finite in [1 + 1e-9, 100000] (got ${String(generations)})`);
  }
  if (!isFiniteNum(thresholdMb) || thresholdMb < 0 || thresholdMb > 1000) {
    throw new RangeError(`thresholdMb must be finite in [0, 1000] (got ${String(thresholdMb)})`);
  }

  const rateLambda = (1 - m) * rMorgansPerMb * (generations - 1);
  const expectedTractMb = 1 / rateLambda;
  const result: ArchaicTractDecayResult = {
    rateLambdaPerMb: zeroNormalize(rateLambda),
    expectedTractMb: zeroNormalize(expectedTractMb),
    expectedTractCm: zeroNormalize(100 * rMorgansPerMb * expectedTractMb),
    survivalProbAtThreshold: zeroNormalize(Math.exp(-rateLambda * thresholdMb)),
    cdfBelowThreshold: zeroNormalize(-Math.expm1(-rateLambda * thresholdMb)),
  };
  requireFiniteFields(result as unknown as Record<string, unknown>, 'computeArchaicTractDecay');
  return deepFreeze(result);
}

/**
 * Invert observed mean archaic tract length into elapsed generations and radiocarbon-anchored
 * admixture pulse date with 26 to 32 yr/gen sensitivity envelope (baseline 29 yr/gen).
 */
export function estimateAdmixturePulseDate(
  params: Readonly<{
    readonly sampleAgeBp: number;
    readonly meanTractMb: number;
    readonly m: number;
    readonly rMorgansPerMb?: number;
    readonly genYears?: number;
  }>,
): Readonly<AdmixturePulseDateResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new RangeError('params must be a non-null object');
  }
  const sampleAgeBp = params.sampleAgeBp;
  const meanTractMb = params.meanTractMb;
  const m = params.m;
  const rMorgansPerMb = params.rMorgansPerMb === undefined ? 0.01 : params.rMorgansPerMb;
  const genYears = params.genYears === undefined ? 29.0 : params.genYears;

  if (!isFiniteNum(sampleAgeBp) || sampleAgeBp < 0 || sampleAgeBp > 150_000) {
    throw new RangeError(`sampleAgeBp must be finite in [0, 150000] (got ${String(sampleAgeBp)})`);
  }
  if (!isFiniteNum(meanTractMb) || meanTractMb < 1e-6 || meanTractMb > 500) {
    throw new RangeError(`meanTractMb must be finite in [1e-6, 500] (got ${String(meanTractMb)})`);
  }
  if (!isFiniteNum(m) || m <= 0 || m >= 0.5) {
    throw new RangeError(`m must be finite in (0, 0.5) (got ${String(m)})`);
  }
  if (!isFiniteNum(rMorgansPerMb) || rMorgansPerMb < 1e-6 || rMorgansPerMb > 0.1) {
    throw new RangeError(`rMorgansPerMb must be finite in [1e-6, 0.1] (got ${String(rMorgansPerMb)})`);
  }
  if (!isFiniteNum(genYears) || genYears < 26 || genYears > 32) {
    throw new RangeError(`genYears must be finite in [26, 32] (got ${String(genYears)})`);
  }

  const inferredGenerations = 1 + 1 / ((1 - m) * rMorgansPerMb * meanTractMb);
  const result: AdmixturePulseDateResult = {
    inferredGenerations: zeroNormalize(inferredGenerations),
    pulseAgeBp: zeroNormalize(sampleAgeBp + inferredGenerations * genYears),
    pulseAgeMinBp: zeroNormalize(sampleAgeBp + inferredGenerations * 26),
    pulseAgeBaselineBp: zeroNormalize(sampleAgeBp + inferredGenerations * 29),
    pulseAgeMaxBp: zeroNormalize(sampleAgeBp + inferredGenerations * 32),
    generationSensitivitySpanYr: zeroNormalize(inferredGenerations * 6),
  };
  requireFiniteFields(result as unknown as Record<string, unknown>, 'estimateAdmixturePulseDate');
  return deepFreeze(result);
}

/**
 * Evaluate deterministic logistic purifying selection `dp/dt = -s * p * (1 - p)` clearing
 * canonical archaic introgression deserts. Uses `-Math.expm1(-s*t)` and exact analytical limit
 * `1 - p0` when `s * generations < 1e-15`.
 */
export function evaluateDesertPurgingOde(
  params: Readonly<{
    readonly p0: number;
    readonly s: number;
    readonly generations: number;
    readonly pTarget?: number;
  }>,
): Readonly<DesertPurgingOdeResult> {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new RangeError('params must be a non-null object');
  }
  const p0 = params.p0;
  const s = params.s;
  const generations = params.generations;
  const pTarget = params.pTarget === undefined ? 0.001 : params.pTarget;

  if (!isFiniteNum(p0) || p0 < 1e-9 || p0 >= 0.5) {
    throw new RangeError(`p0 must be finite in [1e-9, 0.5) (got ${String(p0)})`);
  }
  if (!isFiniteNum(s) || s < 1e-12 || s > 2) {
    throw new RangeError(`s must be finite in [1e-12, 2] (got ${String(s)})`);
  }
  if (!isFiniteNum(generations) || generations < 0 || generations > 100_000) {
    throw new RangeError(`generations must be finite in [0, 100000] (got ${String(generations)})`);
  }
  if (!isFiniteNum(pTarget) || pTarget < 1e-12 || pTarget >= p0) {
    throw new RangeError(`pTarget must be finite in [1e-12, p0) (got ${String(pTarget)})`);
  }

  const st = s * generations;
  const u = Math.exp(-st);
  const denom = 1 - p0 + p0 * u;
  const pT = (p0 * u) / denom;
  const purgedFraction = zeroNormalize(((1 - p0) * -Math.expm1(-st)) / denom);
  const purgedRatePerSt = st < 1e-15 ? zeroNormalize(1 - p0) : zeroNormalize(purgedFraction / st);
  const generationsToClear = Math.log((p0 * (1 - pTarget)) / (pTarget * (1 - p0))) / s;

  const result: DesertPurgingOdeResult = {
    ancestryAtT: zeroNormalize(pT),
    purgedFraction,
    purgedRatePerSt,
    generationsToClear: zeroNormalize(generationsToClear),
    clearedAtT: pT <= pTarget + 1e-15,
    canonicalDesertCount: 5 as const,
    zlatyKunExceptionCount: 1 as const,
  };
  requireFiniteFields(result as unknown as Record<string, unknown>, 'evaluateDesertPurgingOde');
  return deepFreeze(result);
}
