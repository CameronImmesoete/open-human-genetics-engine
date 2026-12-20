import type { CitationRecord } from './types.js';

export type DomesticateSpeciesId = 'ovis_aries' | 'canis_familiaris';
export type ComigrationClass =
  | 'demic_comigration'
  | 'domesticate_trade_diffusion'
  | 'human_migration_local_herd_adoption'
  | 'joint_continuity_or_mixed';

export interface DomesticateCorridorRow {
  readonly id: string;
  readonly corridorLabel: string;
  readonly species: DomesticateSpeciesId;
  readonly epoch: string;
  readonly midpointYearCe: number;
  readonly lat: number;
  readonly lon: number;
  readonly humanTurnoverDeltaH: number;
  readonly domesticateTurnoverDeltaD: number;
  readonly concordanceChd: number;
  readonly decouplingDeltaHd: number;
  readonly classification: ComigrationClass;
  readonly selectionOrLineageMarker: string;
  readonly primaryDoi: string;
}

export interface TurnoverConcordanceResult {
  readonly cHd: number;
  readonly deltaHd: number;
  readonly classification: ComigrationClass;
}

export interface AnnualSnapshotDescriptor {
  readonly operatorDecisionId: 'OD-N13-03';
  readonly cadence: 'annual_major_version_snapshot';
  readonly dataAsOf: string;
  readonly runtimeNetworkCalls: 0;
}

const VALID_SPECIES: ReadonlySet<string> = new Set(['ovis_aries', 'canis_familiaris']);
const DECOUPLING_THRESHOLD = 0.25;
const DEMIC_MIN_TURNOVER = 0.35;
const BOUNDARY_EPS = 1e-12;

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

export const DOMESTICATE_COMIGRATION_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.daly2025sheep = cit(
    'daly2025sheep',
    'Daly, K. G., Mullin, V. E., Hare, A. J., Bradley, D. G., et al.',
    2025,
    'Ancient genomics and the origin, dispersal, and development of domestic sheep',
    'Science 387:eadn2094',
    '10.1126/science.adn2094',
  );
  rec.zhang2025dogs = cit(
    'zhang2025dogs',
    'Zhang, M., Sun, G., Ren, L., Wang, G.-D., Fu, Q., et al.',
    2025,
    'Genomic history of ancient dogs across Eurasia over 10,000 years',
    'Science 390:eadu2836',
    '10.1126/science.adu2836',
  );
  return Object.freeze(rec);
})();

export const DOMESTICATE_SNAPSHOT_POLICY: AnnualSnapshotDescriptor = Object.freeze({
  operatorDecisionId: 'OD-N13-03',
  cadence: 'annual_major_version_snapshot',
  dataAsOf: '2026-12-19',
  runtimeNetworkCalls: 0,
});

export const DOMESTICATE_COMIGRATION_CONSTANTS = Object.freeze({
  ancientSheepNewlySequenced: 118,
  ancientSheepPublishedSupplement: 5,
  ancientSheepSpanYears: 12000,
  bronzeAgeEuroSheepSteppeAncestryPctRange: Object.freeze([44, 61] as const),
  ancientDogsAnalyzed: 73,
  ancientDogsNewlySequenced: 17,
  ancientDogsSpanYears: 10000,
  gansuWesternDogArrivalBp: 3900,
  jirentaigoukouSpanBp: Object.freeze([3300, 3100] as const),
} as const);

export const DOMESTICATE_CORRIDORS: readonly DomesticateCorridorRow[] = Object.freeze([
  Object.freeze({
    id: 'central_anatolia_neolithic_sheep',
    corridorLabel: 'Central Turkiye Early Neolithic Sheep',
    species: 'ovis_aries',
    epoch: 'S1',
    midpointYearCe: -8000,
    lat: 38.5,
    lon: 33.8,
    humanTurnoverDeltaH: 0.14,
    domesticateTurnoverDeltaD: 0.22,
    concordanceChd: 0.92,
    decouplingDeltaHd: 0.08,
    classification: 'joint_continuity_or_mixed',
    selectionOrLineageMarker: 'PDGFRA_KIT_coat_color',
    primaryDoi: '10.1126/science.adn2094',
  }),
  Object.freeze({
    id: 'balkans_blagotin_neolithic_sheep',
    corridorLabel: 'Balkans Blagotin-Poljna Neolithic Sheep',
    species: 'ovis_aries',
    epoch: 'S1',
    midpointYearCe: -6000,
    lat: 43.7,
    lon: 21.1,
    humanTurnoverDeltaH: 0.78,
    domesticateTurnoverDeltaD: 0.74,
    concordanceChd: 0.96,
    decouplingDeltaHd: -0.04,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'PDGFRA_KIT_pigmentation',
    primaryDoi: '10.1126/science.adn2094',
  }),
  Object.freeze({
    id: 'europe_bronze_steppe_sheep',
    corridorLabel: 'Bronze Age Europe Steppe Pastoralist Sheep',
    species: 'ovis_aries',
    epoch: 'S3',
    midpointYearCe: -2200,
    lat: 50.5,
    lon: 11.5,
    humanTurnoverDeltaH: 0.55,
    domesticateTurnoverDeltaD: 0.525,
    concordanceChd: 0.975,
    decouplingDeltaHd: -0.025,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'RXFP2_polled_wool_size',
    primaryDoi: '10.1126/science.adn2094',
  }),
  Object.freeze({
    id: 'pontic_steppe_yamnaya_dogs',
    corridorLabel: 'Western Eurasian Steppe Pastoralist Dogs',
    species: 'canis_familiaris',
    epoch: 'S2',
    midpointYearCe: -3000,
    lat: 48.2,
    lon: 40.5,
    humanTurnoverDeltaH: 0.68,
    domesticateTurnoverDeltaD: 0.64,
    concordanceChd: 0.96,
    decouplingDeltaHd: -0.04,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'steppe_canid_co_dispersal',
    primaryDoi: '10.1126/science.adu2836',
  }),
  Object.freeze({
    id: 'gansu_qijia_bronze_dogs',
    corridorLabel: 'Upper Yellow River and Gansu Bronze Age Dogs',
    species: 'canis_familiaris',
    epoch: 'S4',
    midpointYearCe: -1950,
    lat: 36.2,
    lon: 102.6,
    humanTurnoverDeltaH: 0.15,
    domesticateTurnoverDeltaD: 0.62,
    concordanceChd: 0.53,
    decouplingDeltaHd: 0.47,
    classification: 'domesticate_trade_diffusion',
    selectionOrLineageMarker: 'western_eurasian_dog_inflow_3900BP',
    primaryDoi: '10.1126/science.adu2836',
  }),
  Object.freeze({
    id: 'xinjiang_jirentaigoukou_dogs',
    corridorLabel: 'Xinjiang Jirentaigoukou Pastoralist Dogs',
    species: 'canis_familiaris',
    epoch: 'S5',
    midpointYearCe: -1250,
    lat: 43.8,
    lon: 82.8,
    humanTurnoverDeltaH: 0.66,
    domesticateTurnoverDeltaD: 0.61,
    concordanceChd: 0.95,
    decouplingDeltaHd: -0.05,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'steppe_human_dog_codispersal',
    primaryDoi: '10.1126/science.adu2836',
  }),
  Object.freeze({
    id: 'northern_eurasia_holocene_dogs',
    corridorLabel: 'Early Holocene Northern Eurasia Hunter-Gatherer Dogs',
    species: 'canis_familiaris',
    epoch: 'S1',
    midpointYearCe: -5500,
    lat: 55.5,
    lon: 104.5,
    humanTurnoverDeltaH: 0.18,
    domesticateTurnoverDeltaD: 0.56,
    concordanceChd: 0.62,
    decouplingDeltaHd: 0.38,
    classification: 'domesticate_trade_diffusion',
    selectionOrLineageMarker: 'arctic_east_asian_dog_exchange',
    primaryDoi: '10.1126/science.adu2836',
  }),
  Object.freeze({
    id: 'zagros_iran_chalcolithic_stock',
    corridorLabel: 'Zagros and Iranian Plateau Mosaic Herds',
    species: 'ovis_aries',
    epoch: 'S1b',
    midpointYearCe: -3850,
    lat: 34.4,
    lon: 47.1,
    humanTurnoverDeltaH: 0.68,
    domesticateTurnoverDeltaD: 0.22,
    concordanceChd: 0.54,
    decouplingDeltaHd: -0.46,
    classification: 'human_migration_local_herd_adoption',
    selectionOrLineageMarker: 'wild_mouflon_mosaic_introgression',
    primaryDoi: '10.1126/science.adn2094',
  }),
  Object.freeze({
    id: 'altai_mongolia_pastoral_corridor',
    corridorLabel: 'Altai and Mongolian Steppe Dual Corridor',
    species: 'canis_familiaris',
    epoch: 'S4',
    midpointYearCe: -1600,
    lat: 47.5,
    lon: 96.5,
    humanTurnoverDeltaH: 0.58,
    domesticateTurnoverDeltaD: 0.54,
    concordanceChd: 0.96,
    decouplingDeltaHd: -0.04,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'east_west_pastoral_admixture',
    primaryDoi: '10.1126/science.adu2836',
  }),
  Object.freeze({
    id: 'atlantic_ireland_post_chalco_sheep',
    corridorLabel: 'Atlantic Europe and Ireland Wool Horizon',
    species: 'ovis_aries',
    epoch: 'iron_age',
    midpointYearCe: -600,
    lat: 53.3,
    lon: -7.8,
    humanTurnoverDeltaH: 0.48,
    domesticateTurnoverDeltaD: 0.51,
    concordanceChd: 0.97,
    decouplingDeltaHd: 0.03,
    classification: 'demic_comigration',
    selectionOrLineageMarker: 'RXFP2_hornless_wool_selection',
    primaryDoi: '10.1126/science.adn2094',
  }),
]);

/** Compute human-domesticate turnover concordance C_HD = 1 - |Delta_H - Delta_D| and decoupling regime. */
export function computeHumanDomesticateConcordance(
  humanTurnoverDeltaH: number,
  domesticateTurnoverDeltaD: number,
): TurnoverConcordanceResult {
  if (
    typeof humanTurnoverDeltaH !== 'number' ||
    !Number.isFinite(humanTurnoverDeltaH) ||
    humanTurnoverDeltaH < 0 ||
    humanTurnoverDeltaH > 1
  ) {
    throw new RangeError(
      `humanTurnoverDeltaH must be a finite number in [0, 1] (got ${String(humanTurnoverDeltaH)})`,
    );
  }
  if (
    typeof domesticateTurnoverDeltaD !== 'number' ||
    !Number.isFinite(domesticateTurnoverDeltaD) ||
    domesticateTurnoverDeltaD < 0 ||
    domesticateTurnoverDeltaD > 1
  ) {
    throw new RangeError(
      `domesticateTurnoverDeltaD must be a finite number in [0, 1] (got ${String(domesticateTurnoverDeltaD)})`,
    );
  }
  const dH = humanTurnoverDeltaH === 0 ? 0 : humanTurnoverDeltaH;
  const dD = domesticateTurnoverDeltaD === 0 ? 0 : domesticateTurnoverDeltaD;
  const deltaHd = (dD - dH) || 0;
  const cHd = (1 - Math.abs(deltaHd)) || 0;
  let classification: ComigrationClass;
  if (deltaHd >= DECOUPLING_THRESHOLD - BOUNDARY_EPS) {
    classification = 'domesticate_trade_diffusion';
  } else if (deltaHd <= -DECOUPLING_THRESHOLD + BOUNDARY_EPS) {
    classification = 'human_migration_local_herd_adoption';
  } else if (
    dH >= DEMIC_MIN_TURNOVER - BOUNDARY_EPS &&
    dD >= DEMIC_MIN_TURNOVER - BOUNDARY_EPS
  ) {
    classification = 'demic_comigration';
  } else {
    classification = 'joint_continuity_or_mixed';
  }
  return Object.freeze({
    cHd,
    deltaHd,
    classification,
  });
}

/** Filter Eurasian human-domesticate corridors by strict species ID or 'all'. */
export function filterCorridorsBySpecies(
  species: DomesticateSpeciesId | 'all',
): readonly DomesticateCorridorRow[] {
  if (species === 'all') {
    return DOMESTICATE_CORRIDORS;
  }
  if (typeof species !== 'string' || !VALID_SPECIES.has(species)) {
    throw new RangeError(`Unknown domesticate species "${String(species)}"`);
  }
  return Object.freeze(DOMESTICATE_CORRIDORS.filter(row => row.species === species));
}
