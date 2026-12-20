import type { CitationRecord } from './types.js';

/**
 * Per-autosome deCODE Genetics (Nature 2025) recombination profile.
 * Note: `sexAvgCm` (3,537 cM total) is deCODE's independently estimated sex-averaged autosomal map
 * length rather than the unweighted arithmetic mean `(femaleCm + maleCm) / 2` (3,600 cM).
 */
export interface AutosomeRecombinationProfile {
  readonly chr: number;
  readonly physicalMb: number;
  readonly femaleCm: number;
  readonly maleCm: number;
  readonly sexAvgCm: number;
  readonly femaleCmPerMb: number;
  readonly maleCmPerMb: number;
  readonly femaleToMaleRatio: number;
  readonly telomericMaleEnrichment: number;
  readonly cgerEnriched: boolean;
  readonly coldspotRegion: string;
}

export interface MaternalAgeCgerBin {
  readonly maternalAgeYr: number;
  readonly cgerOncoSharePct: number;
  readonly cgerNcoToCoRatio: number;
  readonly nonCgerNcoToCoRatio: number;
}

export interface TractPersistenceResult {
  readonly femaleMeioses: number;
  readonly maleMeioses: number;
  readonly cumulativeHazardPerMb: number;
  readonly expectedTractLengthMb: number;
  readonly survivalProbabilityAtLength: number;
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

export const RECOMBINATION_ATLAS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.palsson2025decode = cit(
    'palsson2025decode',
    'Palsson, G., Hardarson, M. T., Jonsson, H., Halldorsson, B. V., Kong, A., Stefansson, K., et al.',
    2025,
    'Complete human recombination maps',
    'Nature 639:700-707',
    '10.1038/s41586-024-08450-5',
  );
  return Object.freeze(rec);
})();

export const RECOMBINATION_DECODE_CONSTANTS = Object.freeze({
  decodeTrios: 5420,
  decodeNuclearFamilies: 2132,
  totalAutosomalMb: 2874.9 as const,
  femaleMeanCoPerMeiosis: 44.0 as const,
  maleMeanCoPerMeiosis: 28.0 as const,
  sexAvgMapCm: 3537.0 as const,
  paternalInferredNcoPerOffspring: 105.0 as const,
  maternalInferredNcoPerOffspring: 81.6 as const,
  paternalObservedNcoPerOffspring: 2.39,
  maternalObservedNcoPerOffspring: 2.9,
  paternalNcoToCoRatio: 7.84 as const,
  maternalNcoToCoRatio: 3.91 as const,
  paternalCoNcoCorrelation: 0.68,
  maternalCoNcoCorrelation: 0.36,
  paternalHotspotFoldEnrichment: 22.4,
  maternalHotspotFoldEnrichment: 13.7,
  paternalDsbDeNovoMutationPct: 1.8 as const,
  maternalDsbDeNovoMutationPct: 11.3 as const,
});

export const AUTOSOME_SEX_RECOMBINATION_MAPS: readonly AutosomeRecombinationProfile[] = Object.freeze([
  Object.freeze({
    chr: 1,
    physicalMb: 249.0,
    femaleCm: 355.0,
    maleCm: 209.0,
    sexAvgCm: 274.0,
    femaleCmPerMb: 1.4257,
    maleCmPerMb: 0.8394,
    femaleToMaleRatio: 1.6986,
    telomericMaleEnrichment: 2.35,
    cgerEnriched: false,
    coldspotRegion: '1p12-1q12 pericentromeric',
  }),
  Object.freeze({
    chr: 2,
    physicalMb: 242.2,
    femaleCm: 336.0,
    maleCm: 197.0,
    sexAvgCm: 269.0,
    femaleCmPerMb: 1.3873,
    maleCmPerMb: 0.8134,
    femaleToMaleRatio: 1.7056,
    telomericMaleEnrichment: 2.28,
    cgerEnriched: false,
    coldspotRegion: '2q11-2q14 pericentromeric',
  }),
  Object.freeze({
    chr: 3,
    physicalMb: 198.3,
    femaleCm: 281.0,
    maleCm: 178.0,
    sexAvgCm: 226.0,
    femaleCmPerMb: 1.417,
    maleCmPerMb: 0.8976,
    femaleToMaleRatio: 1.5787,
    telomericMaleEnrichment: 2.19,
    cgerEnriched: false,
    coldspotRegion: '3p12-3q12 pericentromeric',
  }),
  Object.freeze({
    chr: 4,
    physicalMb: 190.2,
    femaleCm: 265.0,
    maleCm: 166.0,
    sexAvgCm: 212.0,
    femaleCmPerMb: 1.3933,
    maleCmPerMb: 0.8728,
    femaleToMaleRatio: 1.5964,
    telomericMaleEnrichment: 2.24,
    cgerEnriched: false,
    coldspotRegion: '4p11-4q13 pericentromeric',
  }),
  Object.freeze({
    chr: 5,
    physicalMb: 181.5,
    femaleCm: 256.0,
    maleCm: 162.0,
    sexAvgCm: 205.0,
    femaleCmPerMb: 1.4105,
    maleCmPerMb: 0.8926,
    femaleToMaleRatio: 1.5802,
    telomericMaleEnrichment: 2.21,
    cgerEnriched: false,
    coldspotRegion: '5p11-5q13 pericentromeric',
  }),
  Object.freeze({
    chr: 6,
    physicalMb: 170.8,
    femaleCm: 242.0,
    maleCm: 150.0,
    sexAvgCm: 193.0,
    femaleCmPerMb: 1.4169,
    maleCmPerMb: 0.8782,
    femaleToMaleRatio: 1.6133,
    telomericMaleEnrichment: 2.15,
    cgerEnriched: true,
    coldspotRegion: '6p21-6p22 MHC LD coldspot',
  }),
  Object.freeze({
    chr: 7,
    physicalMb: 159.3,
    femaleCm: 232.0,
    maleCm: 148.0,
    sexAvgCm: 187.0,
    femaleCmPerMb: 1.4564,
    maleCmPerMb: 0.9291,
    femaleToMaleRatio: 1.5676,
    telomericMaleEnrichment: 2.31,
    cgerEnriched: false,
    coldspotRegion: '7p11-7q11 pericentromeric',
  }),
  Object.freeze({
    chr: 8,
    physicalMb: 145.1,
    femaleCm: 212.0,
    maleCm: 134.0,
    sexAvgCm: 170.0,
    femaleCmPerMb: 1.4611,
    maleCmPerMb: 0.9235,
    femaleToMaleRatio: 1.5821,
    telomericMaleEnrichment: 2.48,
    cgerEnriched: true,
    coldspotRegion: '8p23.1 polymorphic inversion',
  }),
  Object.freeze({
    chr: 9,
    physicalMb: 138.4,
    femaleCm: 202.0,
    maleCm: 132.0,
    sexAvgCm: 164.0,
    femaleCmPerMb: 1.4595,
    maleCmPerMb: 0.9538,
    femaleToMaleRatio: 1.5303,
    telomericMaleEnrichment: 2.4,
    cgerEnriched: false,
    coldspotRegion: '9q12-9q13 heterochromatic',
  }),
  Object.freeze({
    chr: 10,
    physicalMb: 133.8,
    femaleCm: 218.0,
    maleCm: 140.0,
    sexAvgCm: 176.0,
    femaleCmPerMb: 1.6293,
    maleCmPerMb: 1.0463,
    femaleToMaleRatio: 1.5571,
    telomericMaleEnrichment: 2.32,
    cgerEnriched: false,
    coldspotRegion: '10p11-10q11 pericentromeric',
  }),
  Object.freeze({
    chr: 11,
    physicalMb: 135.1,
    femaleCm: 200.0,
    maleCm: 126.0,
    sexAvgCm: 160.0,
    femaleCmPerMb: 1.4804,
    maleCmPerMb: 0.9326,
    femaleToMaleRatio: 1.5873,
    telomericMaleEnrichment: 2.18,
    cgerEnriched: false,
    coldspotRegion: '11p11-11q12 pericentromeric',
  }),
  Object.freeze({
    chr: 12,
    physicalMb: 133.3,
    femaleCm: 214.0,
    maleCm: 136.0,
    sexAvgCm: 172.0,
    femaleCmPerMb: 1.6054,
    maleCmPerMb: 1.0203,
    femaleToMaleRatio: 1.5735,
    telomericMaleEnrichment: 2.26,
    cgerEnriched: false,
    coldspotRegion: '12p11-12q12 pericentromeric',
  }),
  Object.freeze({
    chr: 13,
    physicalMb: 114.4,
    femaleCm: 164.0,
    maleCm: 106.0,
    sexAvgCm: 132.0,
    femaleCmPerMb: 1.4336,
    maleCmPerMb: 0.9266,
    femaleToMaleRatio: 1.5472,
    telomericMaleEnrichment: 1.98,
    cgerEnriched: false,
    coldspotRegion: '13p acrocentric arm',
  }),
  Object.freeze({
    chr: 14,
    physicalMb: 107.0,
    femaleCm: 148.0,
    maleCm: 96.0,
    sexAvgCm: 120.0,
    femaleCmPerMb: 1.3832,
    maleCmPerMb: 0.8972,
    femaleToMaleRatio: 1.5417,
    telomericMaleEnrichment: 2.02,
    cgerEnriched: false,
    coldspotRegion: '14p acrocentric arm',
  }),
  Object.freeze({
    chr: 15,
    physicalMb: 102.0,
    femaleCm: 154.0,
    maleCm: 100.0,
    sexAvgCm: 125.0,
    femaleCmPerMb: 1.5098,
    maleCmPerMb: 0.9804,
    femaleToMaleRatio: 1.54,
    telomericMaleEnrichment: 2.09,
    cgerEnriched: false,
    coldspotRegion: '15q11-15q13 proximal block',
  }),
  Object.freeze({
    chr: 16,
    physicalMb: 90.3,
    femaleCm: 156.0,
    maleCm: 108.0,
    sexAvgCm: 129.0,
    femaleCmPerMb: 1.7276,
    maleCmPerMb: 1.196,
    femaleToMaleRatio: 1.4444,
    telomericMaleEnrichment: 2.86,
    cgerEnriched: true,
    coldspotRegion: '16p11-16q12 CGER enriched',
  }),
  Object.freeze({
    chr: 17,
    physicalMb: 83.3,
    femaleCm: 164.0,
    maleCm: 108.0,
    sexAvgCm: 133.0,
    femaleCmPerMb: 1.9688,
    maleCmPerMb: 1.2965,
    femaleToMaleRatio: 1.5185,
    telomericMaleEnrichment: 2.64,
    cgerEnriched: true,
    coldspotRegion: '17q21.31 H1/H2 inversion',
  }),
  Object.freeze({
    chr: 18,
    physicalMb: 80.4,
    femaleCm: 150.0,
    maleCm: 98.0,
    sexAvgCm: 121.0,
    femaleCmPerMb: 1.8657,
    maleCmPerMb: 1.2189,
    femaleToMaleRatio: 1.5306,
    telomericMaleEnrichment: 2.38,
    cgerEnriched: false,
    coldspotRegion: '18p11-18q11 pericentromeric',
  }),
  Object.freeze({
    chr: 19,
    physicalMb: 58.6,
    femaleCm: 134.0,
    maleCm: 92.0,
    sexAvgCm: 110.0,
    femaleCmPerMb: 2.2867,
    maleCmPerMb: 1.57,
    femaleToMaleRatio: 1.4565,
    telomericMaleEnrichment: 2.95,
    cgerEnriched: false,
    coldspotRegion: '19p12-19q12 zinc-finger block',
  }),
  Object.freeze({
    chr: 20,
    physicalMb: 64.4,
    femaleCm: 132.0,
    maleCm: 88.0,
    sexAvgCm: 108.0,
    femaleCmPerMb: 2.0497,
    maleCmPerMb: 1.3665,
    femaleToMaleRatio: 1.5,
    telomericMaleEnrichment: 2.71,
    cgerEnriched: false,
    coldspotRegion: '20p11-20q11 pericentromeric',
  }),
  Object.freeze({
    chr: 21,
    physicalMb: 46.7,
    femaleCm: 89.0,
    maleCm: 60.0,
    sexAvgCm: 73.0,
    femaleCmPerMb: 1.9058,
    maleCmPerMb: 1.2848,
    femaleToMaleRatio: 1.4833,
    telomericMaleEnrichment: 2.42,
    cgerEnriched: true,
    coldspotRegion: '21p acrocentric CGER',
  }),
  Object.freeze({
    chr: 22,
    physicalMb: 50.8,
    femaleCm: 96.0,
    maleCm: 66.0,
    sexAvgCm: 78.0,
    femaleCmPerMb: 1.8898,
    maleCmPerMb: 1.2992,
    femaleToMaleRatio: 1.4545,
    telomericMaleEnrichment: 2.55,
    cgerEnriched: true,
    coldspotRegion: '22p acrocentric CGER',
  }),
]);

export const MATERNAL_AGE_CGER_CURVE: readonly MaternalAgeCgerBin[] = Object.freeze([
  Object.freeze({
    maternalAgeYr: 20,
    cgerOncoSharePct: 13.8,
    cgerNcoToCoRatio: 3.0,
    nonCgerNcoToCoRatio: 3.3,
  }),
  Object.freeze({
    maternalAgeYr: 25,
    cgerOncoSharePct: 16.5,
    cgerNcoToCoRatio: 4.35,
    nonCgerNcoToCoRatio: 3.65,
  }),
  Object.freeze({
    maternalAgeYr: 30,
    cgerOncoSharePct: 19.2,
    cgerNcoToCoRatio: 5.7,
    nonCgerNcoToCoRatio: 4.0,
  }),
  Object.freeze({
    maternalAgeYr: 35,
    cgerOncoSharePct: 21.9,
    cgerNcoToCoRatio: 7.05,
    nonCgerNcoToCoRatio: 4.35,
  }),
  Object.freeze({
    maternalAgeYr: 40,
    cgerOncoSharePct: 24.6,
    cgerNcoToCoRatio: 8.4,
    nonCgerNcoToCoRatio: 4.7,
  }),
]);

/** Look up the deCODE sex-specific recombination profile for autosome 1..22. */
export function getAutosomeRecombinationProfile(chr: number): AutosomeRecombinationProfile {
  if (!Number.isInteger(chr) || chr < 1 || chr > 22) {
    throw new RangeError(`chr must be an integer between 1 and 22 (got ${String(chr)})`);
  }
  return AUTOSOME_SEX_RECOMBINATION_MAPS[chr - 1];
}

/** Compute expected ancestry-tract length and exponential survival probability across sex-specific meioses. */
export function computeAncestryTractPersistence(
  params: Readonly<{
    readonly femaleMeioses: number;
    readonly maleMeioses: number;
    readonly segmentLengthMb: number;
    readonly chr?: number;
    readonly localRateScale?: number;
  }>,
): TractPersistenceResult {
  if (!params || typeof params !== 'object') {
    throw new RangeError('params must be an object');
  }
  const { femaleMeioses, maleMeioses, segmentLengthMb, chr } = params;
  const localRateScale = params.localRateScale ?? 1.0;

  if (typeof femaleMeioses !== 'number' || !Number.isFinite(femaleMeioses) || femaleMeioses < 0 || femaleMeioses > 10_000) {
    throw new RangeError(`femaleMeioses must be a finite number in [0, 10000] (got ${String(femaleMeioses)})`);
  }
  if (typeof maleMeioses !== 'number' || !Number.isFinite(maleMeioses) || maleMeioses < 0 || maleMeioses > 10_000) {
    throw new RangeError(`maleMeioses must be a finite number in [0, 10000] (got ${String(maleMeioses)})`);
  }
  if (femaleMeioses + maleMeioses <= 0) {
    throw new RangeError('femaleMeioses + maleMeioses must be strictly positive');
  }
  if (
    typeof segmentLengthMb !== 'number' ||
    !Number.isFinite(segmentLengthMb) ||
    segmentLengthMb < 0 ||
    segmentLengthMb > 300
  ) {
    throw new RangeError(`segmentLengthMb must be a finite number in [0, 300] (got ${String(segmentLengthMb)})`);
  }
  if (
    typeof localRateScale !== 'number' ||
    !Number.isFinite(localRateScale) ||
    localRateScale <= 0 ||
    localRateScale > 100
  ) {
    throw new RangeError(`localRateScale must be a finite number in (0, 100] (got ${String(localRateScale)})`);
  }

  let rFemalePerMb: number;
  let rMalePerMb: number;
  if (chr !== undefined) {
    const profile = getAutosomeRecombinationProfile(chr);
    rFemalePerMb = profile.femaleCm / (100 * profile.physicalMb);
    rMalePerMb = profile.maleCm / (100 * profile.physicalMb);
  } else {
    rFemalePerMb = RECOMBINATION_DECODE_CONSTANTS.femaleMeanCoPerMeiosis / RECOMBINATION_DECODE_CONSTANTS.totalAutosomalMb;
    rMalePerMb = RECOMBINATION_DECODE_CONSTANTS.maleMeanCoPerMeiosis / RECOMBINATION_DECODE_CONSTANTS.totalAutosomalMb;
  }

  const cumulativeHazardPerMb = (femaleMeioses * rFemalePerMb + maleMeioses * rMalePerMb) * localRateScale;
  if (!Number.isFinite(cumulativeHazardPerMb) || cumulativeHazardPerMb <= 0) {
    throw new RangeError('Cumulative recombination hazard underflowed to non-positive or non-finite value');
  }
  const expectedTractLengthMb = 1 / cumulativeHazardPerMb;
  const survivalProbabilityAtLength = Math.exp(-segmentLengthMb * cumulativeHazardPerMb);
  if (!Number.isFinite(expectedTractLengthMb) || !Number.isFinite(survivalProbabilityAtLength)) {
    throw new RangeError('Computed tract persistence metrics overflowed finite bounds');
  }

  return Object.freeze({
    femaleMeioses: femaleMeioses === 0 ? 0 : femaleMeioses,
    maleMeioses: maleMeioses === 0 ? 0 : maleMeioses,
    cumulativeHazardPerMb,
    expectedTractLengthMb,
    survivalProbabilityAtLength,
  });
}
