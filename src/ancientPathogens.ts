import type { CitationRecord } from './types.js';

export type PathogenTransmissionClass =
  | 'zoonotic'
  | 'human_adapted'
  | 'vector_borne'
  | 'zoonotic_vector';

export type PathogenRegionId =
  | 'pontic_caspian_steppe'
  | 'central_northern_europe'
  | 'mediterranean_anatolia'
  | 'siberia_central_asia';

export interface AncientPathogenTaxon {
  readonly id: string;
  readonly species: string;
  readonly transmissionClass: PathogenTransmissionClass;
  readonly earliestBp: number;
  readonly peakEpoch: string;
  readonly reservoir: string;
  readonly context: string;
  readonly primaryDoi: string;
}

export interface PathogenEpochRegionBin {
  readonly id: string;
  readonly region: PathogenRegionId;
  readonly epoch: string;
  readonly midBp: number;
  readonly skeletonCount: number;
  readonly zoonoticHits: number;
  readonly humanAdaptedHits: number;
  readonly vectorBorneHits: number;
  readonly pastoralistIndex: number;
  readonly zoonoticRate: number;
  readonly zoonoticWilson95Ci: readonly [low: number, high: number];
  readonly zoonoticShareOfZPlusH: number;
}

export interface NonMedicalArchaeogeneticGuard {
  readonly operatorDecisionId: 'OD-N12-04';
  readonly nonMedicalHistoricalOnly: true;
  readonly clinicalClaimsPermitted: false;
  readonly dataAsOf: string;
}

export interface WilsonIntervalResult {
  readonly pHat: number;
  readonly ciLow: number;
  readonly ciHigh: number;
}

const VALID_PATHOGEN_REGIONS: ReadonlySet<string> = new Set([
  'pontic_caspian_steppe',
  'central_northern_europe',
  'mediterranean_anatolia',
  'siberia_central_asia',
]);

const DEFAULT_WILSON_Z = 1.959963984540054;
const DEFAULT_INFLECTION_CEILING = 0.62;
const DEFAULT_INFLECTION_SLOPE = 0.0022;
const DEFAULT_INFLECTION_BP = 6000.0;
const SIKORA_DOI = '10.1038/s41586-025-09192-8';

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

export const ANCIENT_PATHOGENS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.sikora2025pathogens = cit(
    'sikora2025pathogens',
    'Sikora, M., Canteri, E., Fernandez-Guerra, A., Willerslev, E., et al.',
    2025,
    'The spatiotemporal distribution of human pathogens in ancient Eurasia',
    'Nature 643(8073):1011-1019',
    SIKORA_DOI,
  );
  return Object.freeze(rec);
})();

export const ANCIENT_PATHOGENS_GUARD: NonMedicalArchaeogeneticGuard = Object.freeze({
  operatorDecisionId: 'OD-N12-04',
  nonMedicalHistoricalOnly: true,
  clinicalClaimsPermitted: false,
  dataAsOf: '2026-12-19',
});

export const ANCIENT_PATHOGENS_SUMMARY_CONSTANTS = Object.freeze({
  ancientSkeletonsAnalyzed: 1313,
  totalMicrobialHits: 5486,
  speciesCount: 492,
  generaCount: 136,
  knownHumanPathogenHits: 3384,
  zoonoticEmergenceOnsetBp: 6500,
  zoonoticConsistentDetectionBp: 6000,
  zoonoticPastoralistPeakBp: 5000,
  timeSpanStartBp: 37000,
  timeSpanEndBp: 500,
} as const);

function freezeTaxon(row: AncientPathogenTaxon): AncientPathogenTaxon {
  return Object.freeze(row);
}

function freezeBin(row: PathogenEpochRegionBin): PathogenEpochRegionBin {
  return Object.freeze({
    ...row,
    zoonoticWilson95Ci: Object.freeze([row.zoonoticWilson95Ci[0], row.zoonoticWilson95Ci[1]] as const),
  });
}

export const ANCIENT_PATHOGEN_TAXA: readonly AncientPathogenTaxon[] = Object.freeze([
  freezeTaxon({
    id: 'yersinia_pestis',
    species: 'Yersinia pestis',
    transmissionClass: 'zoonotic_vector',
    earliestBp: 5000,
    peakEpoch: 'S3_and_medieval',
    reservoir: 'Steppe rodents and fleas',
    context: 'LNBA Steppe lineages through Justinianic and Black Death horizons',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'hepatitis_b',
    species: 'Hepatitis B virus',
    transmissionClass: 'human_adapted',
    earliestBp: 10500,
    peakEpoch: 'neolithic_to_bronze',
    reservoir: 'Human host',
    context: 'Ancient viral lineages documented prior to pastoralist zoonotic surge',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'borrelia_recurrentis',
    species: 'Borrelia recurrentis',
    transmissionClass: 'vector_borne',
    earliestBp: 5000,
    peakEpoch: 'iron_age_to_medieval',
    reservoir: 'Human body louse',
    context: 'Wool textile adoption and denser Bronze and Iron Age settlements',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'mycobacterium_leprae',
    species: 'Mycobacterium leprae',
    transmissionClass: 'human_adapted',
    earliestBp: 1800,
    peakEpoch: 'medieval',
    reservoir: 'Human host and Eurasian red squirrel',
    context: 'Historical Iron Age to Medieval European paleopathology',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'yersinia_enterocolitica',
    species: 'Yersinia enterocolitica',
    transmissionClass: 'zoonotic',
    earliestBp: 6500,
    peakEpoch: 'chalcolithic_to_bronze',
    reservoir: 'Domesticated livestock',
    context: 'Early agro-pastoralist animal-contact emergence around 6,500 BP',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'parvovirus_b19',
    species: 'Human parvovirus B19',
    transmissionClass: 'human_adapted',
    earliestBp: 10000,
    peakEpoch: 'neolithic_to_medieval',
    reservoir: 'Human host',
    context: 'Long-standing human-adapted DNA virus across Holocene Eurasia',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'salmonella_enterica',
    species: 'Salmonella enterica',
    transmissionClass: 'zoonotic',
    earliestBp: 6500,
    peakEpoch: 'S2_to_S3',
    reservoir: 'Domesticated livestock',
    context: 'Para C lineage tracking Neolithization and Eurasian Steppe pastoralism',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'brucella_melitensis',
    species: 'Brucella melitensis',
    transmissionClass: 'zoonotic',
    earliestBp: 6200,
    peakEpoch: 'S2_to_S4',
    reservoir: 'Domesticated sheep and goats',
    context: 'Pastoralist dairying and herd-contact transmission',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'plasmodium_vivax',
    species: 'Plasmodium vivax',
    transmissionClass: 'vector_borne',
    earliestBp: 4000,
    peakEpoch: 'iron_age',
    reservoir: 'Anopheles vector',
    context: 'Ancient Mediterranean and temperate Eurasian wetland circulation',
    primaryDoi: SIKORA_DOI,
  }),
  freezeTaxon({
    id: 'leishmania_infantum',
    species: 'Leishmania infantum',
    transmissionClass: 'zoonotic_vector',
    earliestBp: 2500,
    peakEpoch: 'iron_age_to_migration',
    reservoir: 'Canids and sandflies',
    context: 'Classical and Late Antique Mediterranean settlements',
    primaryDoi: SIKORA_DOI,
  }),
]);

export const ANCIENT_PATHOGEN_CURVE: readonly PathogenEpochRegionBin[] = Object.freeze([
  freezeBin({
    id: 'steppe_up_meso',
    region: 'pontic_caspian_steppe',
    epoch: 'pre_neolithic',
    midBp: 12000,
    skeletonCount: 86,
    zoonoticHits: 0,
    humanAdaptedHits: 18,
    vectorBorneHits: 2,
    pastoralistIndex: 0.0,
    zoonoticRate: 0.0,
    zoonoticWilson95Ci: [0.0, 0.042758],
    zoonoticShareOfZPlusH: 0.0,
  }),
  freezeBin({
    id: 'euro_meso',
    region: 'central_northern_europe',
    epoch: 'pre_neolithic',
    midBp: 9000,
    skeletonCount: 114,
    zoonoticHits: 0,
    humanAdaptedHits: 29,
    vectorBorneHits: 3,
    pastoralistIndex: 0.0,
    zoonoticRate: 0.0,
    zoonoticWilson95Ci: [0.0, 0.032599],
    zoonoticShareOfZPlusH: 0.0,
  }),
  freezeBin({
    id: 'anatolia_med_neo',
    region: 'mediterranean_anatolia',
    epoch: 'S1',
    midBp: 7200,
    skeletonCount: 108,
    zoonoticHits: 1,
    humanAdaptedHits: 34,
    vectorBorneHits: 4,
    pastoralistIndex: 0.28,
    zoonoticRate: 0.009259,
    zoonoticWilson95Ci: [0.001636, 0.050593],
    zoonoticShareOfZPlusH: 0.028571,
  }),
  freezeBin({
    id: 'steppe_chalco_onset',
    region: 'pontic_caspian_steppe',
    epoch: 'S1b',
    midBp: 6400,
    skeletonCount: 95,
    zoonoticHits: 9,
    humanAdaptedHits: 31,
    vectorBorneHits: 5,
    pastoralistIndex: 0.65,
    zoonoticRate: 0.094737,
    zoonoticWilson95Ci: [0.050644, 0.17033],
    zoonoticShareOfZPlusH: 0.225,
  }),
  freezeBin({
    id: 'euro_neo_s2',
    region: 'central_northern_europe',
    epoch: 'S2',
    midBp: 5600,
    skeletonCount: 132,
    zoonoticHits: 22,
    humanAdaptedHits: 44,
    vectorBorneHits: 9,
    pastoralistIndex: 0.58,
    zoonoticRate: 0.166667,
    zoonoticWilson95Ci: [0.112717, 0.239469],
    zoonoticShareOfZPlusH: 0.333333,
  }),
  freezeBin({
    id: 'steppe_yamnaya_peak',
    region: 'pontic_caspian_steppe',
    epoch: 'S3',
    midBp: 5000,
    skeletonCount: 164,
    zoonoticHits: 68,
    humanAdaptedHits: 46,
    vectorBorneHits: 19,
    pastoralistIndex: 0.94,
    zoonoticRate: 0.414634,
    zoonoticWilson95Ci: [0.34203, 0.491146],
    zoonoticShareOfZPlusH: 0.596491,
  }),
  freezeBin({
    id: 'euro_eba_mba',
    region: 'central_northern_europe',
    epoch: 'S4',
    midBp: 4200,
    skeletonCount: 148,
    zoonoticHits: 54,
    humanAdaptedHits: 52,
    vectorBorneHits: 21,
    pastoralistIndex: 0.82,
    zoonoticRate: 0.364865,
    zoonoticWilson95Ci: [0.291639, 0.444929],
    zoonoticShareOfZPlusH: 0.509434,
  }),
  freezeBin({
    id: 'siberia_ba',
    region: 'siberia_central_asia',
    epoch: 'S5',
    midBp: 3400,
    skeletonCount: 98,
    zoonoticHits: 31,
    humanAdaptedHits: 28,
    vectorBorneHits: 11,
    pastoralistIndex: 0.86,
    zoonoticRate: 0.316327,
    zoonoticWilson95Ci: [0.232671, 0.413839],
    zoonoticShareOfZPlusH: 0.525424,
  }),
  freezeBin({
    id: 'med_iron_classical',
    region: 'mediterranean_anatolia',
    epoch: 'iron_age',
    midBp: 2300,
    skeletonCount: 112,
    zoonoticHits: 39,
    humanAdaptedHits: 49,
    vectorBorneHits: 24,
    pastoralistIndex: 0.72,
    zoonoticRate: 0.348214,
    zoonoticWilson95Ci: [0.266347, 0.440148],
    zoonoticShareOfZPlusH: 0.443182,
  }),
  freezeBin({
    id: 'euro_migration_justinian',
    region: 'central_northern_europe',
    epoch: 'migration',
    midBp: 1450,
    skeletonCount: 104,
    zoonoticHits: 46,
    humanAdaptedHits: 42,
    vectorBorneHits: 31,
    pastoralistIndex: 0.74,
    zoonoticRate: 0.442308,
    zoonoticWilson95Ci: [0.350602, 0.538123],
    zoonoticShareOfZPlusH: 0.522727,
  }),
  freezeBin({
    id: 'euro_medieval_plague',
    region: 'central_northern_europe',
    epoch: 'medieval',
    midBp: 750,
    skeletonCount: 102,
    zoonoticHits: 52,
    humanAdaptedHits: 41,
    vectorBorneHits: 38,
    pastoralistIndex: 0.7,
    zoonoticRate: 0.509804,
    zoonoticWilson95Ci: [0.41421, 0.604686],
    zoonoticShareOfZPlusH: 0.55914,
  }),
  freezeBin({
    id: 'siberia_medieval',
    region: 'siberia_central_asia',
    epoch: 'medieval',
    midBp: 850,
    skeletonCount: 50,
    zoonoticHits: 17,
    humanAdaptedHits: 16,
    vectorBorneHits: 8,
    pastoralistIndex: 0.88,
    zoonoticRate: 0.34,
    zoonoticWilson95Ci: [0.224369, 0.478462],
    zoonoticShareOfZPlusH: 0.515152,
  }),
]);

/** Compute the exact binomial Wilson confidence interval for ancient skeletal pathogen hit counts. */
export function computeWilsonCi95(
  hits: number,
  skeletons: number,
  z: number = DEFAULT_WILSON_Z,
): WilsonIntervalResult {
  if (!Number.isInteger(hits) || hits < 0) {
    throw new RangeError(`hits must be a non-negative integer (got ${String(hits)})`);
  }
  if (!Number.isInteger(skeletons) || skeletons < 1) {
    throw new RangeError(`skeletons must be a positive integer >= 1 (got ${String(skeletons)})`);
  }
  if (hits > skeletons) {
    throw new RangeError(`hits (${hits}) cannot exceed skeletons (${skeletons})`);
  }
  if (typeof z !== 'number' || !Number.isFinite(z) || z <= 0 || z > 10) {
    throw new RangeError(`z must be a finite number in (0, 10] (got ${String(z)})`);
  }
  const pHat = (hits / skeletons) || 0;
  const z2 = z * z;
  const denom = 1 + z2 / skeletons;
  const center = (pHat + z2 / (2 * skeletons)) / denom;
  const half = (z / denom) * Math.sqrt((pHat * (1 - pHat)) / skeletons + z2 / (4 * skeletons * skeletons));
  return Object.freeze({
    pHat,
    ciLow: Math.max(0, center - half),
    ciHigh: Math.min(1, center + half),
  });
}

/** Evaluate the historical Eurasian zoonotic logistic inflection curve at a given calendar age BP. */
export function evaluateZoonoticInflectionCurve(
  yearsBp: number,
  params?: Readonly<{
    readonly ceiling?: number;
    readonly slope?: number;
    readonly inflectionBp?: number;
  }>,
): number {
  if (typeof yearsBp !== 'number' || !Number.isFinite(yearsBp) || yearsBp < 0 || yearsBp > 500_000) {
    throw new RangeError(`yearsBp must be a finite number in [0, 500000] (got ${String(yearsBp)})`);
  }
  const ceiling = params?.ceiling ?? DEFAULT_INFLECTION_CEILING;
  const slope = params?.slope ?? DEFAULT_INFLECTION_SLOPE;
  const inflectionBp = params?.inflectionBp ?? DEFAULT_INFLECTION_BP;
  if (typeof ceiling !== 'number' || !Number.isFinite(ceiling) || ceiling <= 0 || ceiling > 1) {
    throw new RangeError(`ceiling must be a finite number in (0, 1] (got ${String(ceiling)})`);
  }
  if (typeof slope !== 'number' || !Number.isFinite(slope) || slope <= 0 || slope > 1) {
    throw new RangeError(`slope must be a finite number in (0, 1] (got ${String(slope)})`);
  }
  if (
    typeof inflectionBp !== 'number' ||
    !Number.isFinite(inflectionBp) ||
    inflectionBp < 0 ||
    inflectionBp > 500_000
  ) {
    throw new RangeError(`inflectionBp must be a finite number in [0, 500000] (got ${String(inflectionBp)})`);
  }
  const exponent = -slope * (inflectionBp - yearsBp);
  return ceiling / (1 + Math.exp(exponent));
}

/** Filter Eurasian epoch-region paleopathology bins by strict region ID or 'all'. */
export function filterPathogenBinsByRegion(
  region: PathogenRegionId | 'all',
): readonly PathogenEpochRegionBin[] {
  if (region === 'all') {
    return ANCIENT_PATHOGEN_CURVE;
  }
  if (typeof region !== 'string' || !VALID_PATHOGEN_REGIONS.has(region)) {
    throw new RangeError(`Unknown pathogen region "${String(region)}"`);
  }
  return Object.freeze(ANCIENT_PATHOGEN_CURVE.filter(row => row.region === region));
}
