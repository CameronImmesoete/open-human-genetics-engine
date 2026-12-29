import type {
  AncientCohort,
  ContourSegment,
  GeoBounds,
  GranularityMode,
  MapEpoch,
  MapRegionId,
  ModernPopulation,
  WorldScopeId,
} from './types.js';
import type { TraitParentDomain } from './traitsCatalog.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import {
  collapseCoLocatedAnchors,
  filterModernSurfaceAnchors,
  solveScalarKrigingGrid,
  type ScalarAnchorPoint,
} from './kriging.js';
import { cohortMatchesEpoch } from './solver.js';
import { MAP_REGION_BOUNDS, resolveSettlementEpoch, resolveValidatedGridSize } from './worldGeo.js';
import {
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  inferAncientWorldScope,
  inferModernWorldScope,
} from './worldScopes.js';

export type TraitMapRegionKey = Exclude<WorldScopeId, 'global'>;

export interface TraitRegionalCline {
  readonly refLat: number;
  readonly refLon: number;
  readonly latSlope: number;
  readonly lonSlope: number;
  readonly maxShift: number;
}

export interface TraitMapDescriptor {
  readonly id: string;
  readonly rsid: string;
  readonly gene: string;
  readonly derivedAllele: string;
  readonly title: string;
  readonly parentDomain: TraitParentDomain;
  readonly traitSubgroup: string;
  readonly colorHex: string;
  readonly inkHex: string;
  readonly selectionSummary: string;
  readonly citationIds: readonly string[];
  readonly epochRegionPriors: Readonly<Record<MapEpoch, Readonly<Record<TraitMapRegionKey, number>>>>;
  readonly groupOverrides: Readonly<Record<string, number>>;
  readonly regionalClines?: Readonly<Partial<Record<TraitMapRegionKey, TraitRegionalCline>>>;
}

export interface TraitMapOptions {
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly includePrehistoric?: boolean;
  readonly populations?: readonly ModernPopulation[];
  readonly cohorts?: readonly AncientCohort[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
  readonly granularity?: GranularityMode;
  readonly gridSize?: { readonly cols: number; readonly rows: number };
  readonly colocationCellDeg?: number;
}

export interface TraitColocatedSibling {
  readonly id: string;
  readonly display: string;
  readonly groupLabel: string;
  readonly frequency: number;
  readonly n?: number;
}

export interface TraitMapPoint {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly groupLabel: string;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly worldScope: TraitMapRegionKey;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly frequency: number;
  readonly isColocatedWinner: boolean;
  readonly colocatedClusterSize: number;
  readonly colocatedMaxFrequency: number;
  readonly coLocatedSiblings: readonly TraitColocatedSibling[];
}

export interface TraitMapSurfaceResult {
  readonly traitId: string;
  readonly rsid: string;
  readonly gene: string;
  readonly derivedAllele: string;
  readonly title: string;
  readonly colorHex: string;
  readonly epoch: MapEpoch;
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly values: Float32Array;
  readonly landMask: Uint8Array;
  readonly minFreq: number;
  readonly maxFreq: number;
  readonly points: readonly TraitMapPoint[];
  readonly envelopeAnchorCount: number;
  readonly contours: readonly ContourSegment[];
  readonly contourStep: number;
  readonly citationIds: readonly string[];
  readonly methodologyNote: string;
  readonly elapsedMs: number;
}

export interface TraitGroupBreakdownRow {
  readonly group: string;
  readonly parentGroup: string;
  readonly worldScope: TraitMapRegionKey;
  readonly meanFreq: number;
  readonly minFreq: number;
  readonly maxFreq: number;
  readonly cohortCount: number;
  readonly sampleCount: number;
  readonly prevEpoch: MapEpoch | null;
  readonly prevEpochMeanFreq: number | null;
  readonly deltaFromPrevEpoch: number | null;
}

export interface TraitGroupBreakdownResult {
  readonly traitId: string;
  readonly rsid: string;
  readonly gene: string;
  readonly derivedAllele: string;
  readonly title: string;
  readonly epoch: MapEpoch;
  readonly prevEpoch: MapEpoch | null;
  readonly worldScope: WorldScopeId;
  readonly granularity: GranularityMode;
  readonly includePeriphery: boolean;
  readonly citationIds: readonly string[];
  readonly groups: readonly TraitGroupBreakdownRow[];
}

export const TRAIT_MAP_METHODOLOGY_NOTE =
  'Geographic and temporal trait surfaces combine cited ancient-DNA and 1000 Genomes / gnomAD population allele frequency priors with a Net Greater (max frequency) co-location envelope before declustered Ordinary Kriging over Natural Earth 1:50m land boundaries, preventing diaspora or mixed outlier sites from artificially cratering local regional clines.';

const CHRONOLOGICAL_PREV_EPOCH: Readonly<Record<MapEpoch, MapEpoch | null>> = {
  copper_bronze: null,
  iron_age: 'copper_bronze',
  migration: 'iron_age',
  medieval: 'migration',
  modern: 'medieval',
};

/** Historical lineage predecessors used to compute meaningful deltaFromPrevEpoch across naming transitions. */
const GROUP_PREV_LINEAGES: Readonly<Record<string, readonly string[]>> = {
  // Modern parent groups -> Medieval predecessors
  Germanic: ['Viking / Norse', 'Germanic', 'Medieval Central Euro', 'Medieval Western Euro'],
  'Celtic & Insular': ['Medieval Insular', 'Celtic'],
  Romance: ['Medieval Western Euro', 'Medieval Iberian & Med', 'Medieval Central Euro', 'Iberian', 'Italic'],
  Slavic: ['Medieval Slavic & Rus', 'Slavic'],
  Baltic: ['Medieval Baltic & Finnic', 'Baltic'],
  'Finno-Ugric & Uralic': ['Medieval Baltic & Finnic', 'Medieval Steppe / Magyar', 'Finnic'],
  'Hellenic & Paleo-Balkan': ['Medieval Byzantine & Greek', 'Medieval Iberian & Med', 'Paleo-Balkan', 'Hellenic'],
  'Anatolian & Turkic': ['Medieval Anatolia', 'Medieval Byzantine & Greek'],
  Caucasian: ['Medieval Caucasus'],
  'Levantine & Mesopotamian': ['Medieval Levant & Arabia'],
  Arabian: ['Medieval Levant & Arabia'],
  'Iranic & Pamir': ['Medieval Iran'],
  'North African & Egyptian': ['Medieval North Africa', 'Medieval Egypt & Nile'],
  'Indo-Aryan & Dardic': ['Medieval North India', 'Medieval Gandhara & Ghaznavid', 'Late Antique South Asia'],
  'Dravidian & Peninsular': ['Medieval North India', 'Late Antique South Asia', 'Indus Periphery (IVC)'],
  'Himalayan & Munda': ['Medieval North India', 'Medieval Tibetan Empire'],
  Sinitic: ['Tang & Song China'],
  'Japonic & Koreanic': ['Medieval Japan', 'Three Kingdoms Korea & Kofun Japan', 'Tang & Song China'],
  'Tibetic & Highland': ['Medieval Tibetan Empire'],
  'Steppe Mongolic & Turkic': ['Medieval Mongol & Uygur Steppe', 'Medieval Central Asian Steppe'],
  'Siberian & Arctic': ['Medieval Siberia'],
  'Mainland Southeast Asian': ['Mainland SEA Ancient'],
  'Austronesian & Island SEA': ['Island SEA & Taiwan Ancient'],
  'Oceanian & Papuan': ['Oceanian & Lapita Ancient'],
  'West African': ['West & Central African Atlantic', 'West & Central African Forager', 'East & Southern African Bantu IA'],
  'Central & Southern Bantu': ['East & Southern African Bantu IA'],
  'East African (Cushitic & Nilotic)': ['East African Pastoralist & Cushitic'],
  'Southern African Forager': ['Southern African Forager'],
  'North American & Arctic': ['North American & Arctic Ancient'],
  Mesoamerican: ['Mesoamerican & Caribbean Ancient'],
  'Andean & South American': ['Andean Ancient', 'South American Lowland & Cone'],
  // Medieval -> Migration predecessors
  'Viking / Norse': ['Germanic'],
  'Medieval Insular': ['Insular Celtic', 'Celtic', 'Germanic'],
  'Medieval Western Euro': ['Germanic', 'Gallic & Gallo-Roman', 'Italic Roman'],
  'Medieval Central Euro': ['Germanic', 'Italic Roman', 'Balkan & Daco-Roman'],
  'Medieval Slavic & Rus': ['Slavic'],
  'Medieval Iberian & Med': ['Iberian', 'Italic Roman', 'Balkan & Daco-Roman'],
  'Medieval Baltic & Finnic': ['Baltic', 'Finnic'],
  'Medieval Steppe / Magyar': ['Avar & Steppe'],
  'Medieval Byzantine & Greek': ['Hellenic', 'Late Antique Anatolia'],
  'Medieval Japan': ['Three Kingdoms Korea & Kofun Japan'],
  'Tang & Song China': ['Sixteen Kingdoms & Northern Wei'],
  'Medieval Tibetan Empire': ['Tibetan Plateau IA'],
  'Medieval Mongol & Uygur Steppe': ['Rouran, Turkic & Kushan Steppe'],
  'Medieval Siberia': ['Late Antique Siberia'],
  'Late Antique Siberia': ['Siberian IA'],
  'Medieval Levant & Arabia': ['Byzantine Levant & Arabia'],
  'Medieval Anatolia': ['Late Antique Anatolia'],
  'Medieval Iran': ['Sasanian Iran'],
  'Medieval Caucasus': ['Late Antique Caucasus'],
  'Medieval North Africa': ['Late Antique North Africa'],
  // Iron Age -> Copper/Bronze predecessors
  Celtic: ['Bell Beaker', 'Central & Atlantic BA', 'Lusatian & Urnfield'],
  Italic: ['Italic & Nuragic BA', 'Bell Beaker'],
  Hellenic: ['Aegean BA'],
  'Paleo-Balkan': ['Balkan & Carpathian BA', 'Aegean BA'],
  Iberian: ['Iberian BA', 'Bell Beaker'],
  'Han & Warring States': ['Yellow River LN-BA'],
  'Swat Valley IA': ['Indus Periphery (IVC)', 'Steppe MLBA (Sintashta / Andronovo)'],
  'Levantine IA': ['Levantine BA'],
  'Anatolian IA': ['Anatolian BA'],
  'Iranian & Mesopotamian IA': ['Mesopotamian & Iranian BA'],
  'Caucasian IA': ['Caucasian BA'],
  'North African & Egyptian IA': ['North African & Egyptian BA'],
};

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

function clampFreq(val: number): number {
  if (!Number.isFinite(val)) return 0;
  if (val < 0) return 0;
  if (val > 1) return 1;
  return val;
}

/**
 * 15 canonical peer-reviewed evolutionary and phenotypic Trait Maps spanning
 * all 5 epochs (Copper/Bronze, Iron Age, Migration, Medieval, Modern) and all 7 world regions.
 */
export const TRAIT_MAP_CATALOG: readonly TraitMapDescriptor[] = [
  {
    id: 'slc24a5_light_skin',
    rsid: 'rs1426654',
    gene: 'SLC24A5',
    derivedAllele: 'A',
    title: 'Light Skin Pigmentation Sweep (SLC24A5 A111T)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Skin Pigmentation & Freckling',
    colorHex: '#b45309',
    inkHex: '#ffffff',
    selectionSummary:
      'Derived Thr111 (rs1426654-A) entered Europe with Early Neolithic Anatolian farmers and reached near-fixation across Europe, West Asia, and northern South Asia by the Bronze and Iron Ages, with secondary West Eurasian backflow into the Horn of Africa.',
    citationIds: ['mathieson2015', 'mathieson2018', 'wilde2014pigmentation', 'allentoft2024a', 'lazaridis2022', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.93, mena: 0.90, south_asia: 0.76, east_asia: 0.04, southeast_asia: 0.01, sub_saharan_africa: 0.08, americas: 0.01 },
      iron_age: { europe: 0.98, mena: 0.92, south_asia: 0.78, east_asia: 0.06, southeast_asia: 0.01, sub_saharan_africa: 0.10, americas: 0.01 },
      migration: { europe: 0.99, mena: 0.92, south_asia: 0.74, east_asia: 0.05, southeast_asia: 0.01, sub_saharan_africa: 0.12, americas: 0.01 },
      medieval: { europe: 0.99, mena: 0.91, south_asia: 0.72, east_asia: 0.05, southeast_asia: 0.01, sub_saharan_africa: 0.10, americas: 0.01 },
      modern: { europe: 0.99, mena: 0.90, south_asia: 0.70, east_asia: 0.03, southeast_asia: 0.01, sub_saharan_africa: 0.06, americas: 0.04 },
    },
    groupOverrides: {
      'Yamnaya Steppe': 0.88,
      'Corded Ware': 0.95,
      'Bell Beaker': 0.97,
      'Funnelbeaker (TRB)': 0.94,
      'Aegean BA': 0.98,
      'Steppe MLBA (Sintashta / Andronovo)': 0.96,
      'Indus Periphery (IVC)': 0.72,
      'Swat Valley IA': 0.84,
      'Himalayan IA': 0.18,
      'Northwest Indo-Aryan & Dardic': 0.86,
      'Gangetic & Eastern Indo-Aryan': 0.68,
      'Dravidian & Peninsular': 0.48,
      'Himalayan & Munda': 0.22,
      'Maghrebi & Amazigh (Berber)': 0.72,
      'Egyptian & Coptic': 0.78,
      'Arabian': 0.84,
      'Anatolian & Turkic': 0.95,
      'Caucasian': 0.98,
      'Iranic & Pamir': 0.94,
      'Central Asian Turkic': 0.56,
      'Xiongnu & Eastern Steppe IA': 0.28,
      'Tarim & Tian Shan IA': 0.68,
      'Horn of Africa (Cushitic & Ethiosemitic)': 0.42,
      'East African Pastoralist & Cushitic': 0.38,
      'West African': 0.01,
      'Central & Southern Bantu': 0.01,
      'Southern African Forager': 0.01,
    },
  },
  {
    id: 'slc45a2_depigmentation',
    rsid: 'rs16891982',
    gene: 'SLC45A2',
    derivedAllele: 'G',
    title: 'European Depigmentation Sweep (SLC45A2 L374F)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Eye Color (6-SNP HIrisPlex)',
    colorHex: '#0369a1',
    inkHex: '#ffffff',
    selectionSummary:
      'Derived Phe374 (rs16891982-G) rose sharply across Europe over the past 5,000 years from ~35% to 55% in Bronze Age cohorts to >94% in modern Northern, Western, and Central Europe.',
    citationIds: ['mathieson2015', 'wilde2014pigmentation', 'allentoft2024a', 'lazaridis2022', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.44, mena: 0.24, south_asia: 0.14, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      iron_age: { europe: 0.70, mena: 0.30, south_asia: 0.16, east_asia: 0.03, southeast_asia: 0.005, sub_saharan_africa: 0.008, americas: 0.005 },
      migration: { europe: 0.80, mena: 0.34, south_asia: 0.16, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.008, americas: 0.005 },
      medieval: { europe: 0.86, mena: 0.36, south_asia: 0.14, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.008, americas: 0.005 },
      modern: { europe: 0.92, mena: 0.36, south_asia: 0.12, east_asia: 0.015, southeast_asia: 0.005, sub_saharan_africa: 0.006, americas: 0.02 },
    },
    groupOverrides: {
      'Yamnaya Steppe': 0.36,
      'Corded Ware': 0.56,
      'Bell Beaker': 0.62,
      'Funnelbeaker (TRB)': 0.42,
      'Unetice & Nordic BA': 0.66,
      'Aegean BA': 0.24,
      'iron_age::Germanic': 0.86,
      'iron_age::Celtic': 0.80,
      'iron_age::Slavic': 0.80,
      'iron_age::Baltic': 0.84,
      'iron_age::Italic': 0.62,
      'iron_age::Hellenic': 0.48,
      'iron_age::Paleo-Balkan': 0.56,
      'modern::Germanic': 0.97,
      'modern::Celtic & Insular': 0.97,
      'modern::Baltic': 0.97,
      'modern::Finno-Ugric & Uralic': 0.96,
      'modern::Slavic': 0.95,
      'Gallo-Romance (French & Walloon)': 0.94,
      'Ibero-Romance & Basque': 0.89,
      'Italo-Romance & Sardinian': 0.82,
      'Hellenic & Paleo-Balkan': 0.78,
      'Medieval Ashkenazi & Sephardic': 0.62,
      Levantine: 0.34,
      'Jewish Diaspora': 0.34,
      'Levantine & Jewish Diaspora': 0.34, // m60-allow: legacy fallback alias
      'Caucasian': 0.50,
      'Anatolian & Turkic': 0.48,
      'Iranic & Pamir': 0.38,
      'Arabian': 0.16,
      'North African & Egyptian': 0.26,
      'Steppe MLBA (Sintashta / Andronovo)': 0.46,
      'Northwest Indo-Aryan & Dardic': 0.22,
      'Gangetic & Eastern Indo-Aryan': 0.10,
      'Dravidian & Peninsular': 0.04,
      'Central Asian Turkic': 0.24,
      'Horn of Africa (Cushitic & Ethiosemitic)': 0.05,
    },
    regionalClines: {
      europe: { refLat: 50, refLon: 12, latSlope: 0.004, lonSlope: -0.0005, maxShift: 0.05 },
    },
  },
  {
    id: 'herc2_blue_eyes',
    rsid: 'rs12913832',
    gene: 'HERC2',
    derivedAllele: 'G',
    title: 'Blue & Light Eye Enhancer (HERC2 / OCA2)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Eye Color (6-SNP HIrisPlex)',
    colorHex: '#1d4ed8',
    inkHex: '#ffffff',
    selectionSummary:
      'Present in Mesolithic European hunter-gatherers and elevated in Funnelbeaker, Corded Ware, and Nordic Bronze Age groups, HERC2 rs12913832-G peaks above 85% across Scandinavia, the Baltic, and the British Isles.',
    citationIds: ['eiberg2008', 'mathieson2015', 'wilde2014pigmentation', 'allentoft2024a', 'irvingpease2024', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.46, mena: 0.10, south_asia: 0.10, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      iron_age: { europe: 0.58, mena: 0.12, south_asia: 0.10, east_asia: 0.03, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      migration: { europe: 0.64, mena: 0.13, south_asia: 0.09, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      medieval: { europe: 0.68, mena: 0.13, south_asia: 0.08, east_asia: 0.02, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      modern: { europe: 0.72, mena: 0.13, south_asia: 0.07, east_asia: 0.01, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.01 },
    },
    groupOverrides: {
      'Funnelbeaker (TRB)': 0.66,
      'Corded Ware': 0.68,
      'Unetice & Nordic BA': 0.72,
      'Bell Beaker': 0.56,
      'Yamnaya Steppe': 0.34,
      'Baltic BA': 0.78,
      'Aegean BA': 0.12,
      'iron_age::Germanic': 0.80,
      'iron_age::Baltic': 0.84,
      'iron_age::Finnic': 0.84,
      'iron_age::Slavic': 0.72,
      'iron_age::Celtic': 0.64,
      'iron_age::Italic': 0.34,
      'iron_age::Hellenic': 0.22,
      'iron_age::Paleo-Balkan': 0.32,
      'Viking / Norse': 0.86,
      'Medieval Insular': 0.80,
      'Medieval Baltic & Finnic': 0.86,
      'Medieval Ashkenazi & Sephardic': 0.28,
      'North Germanic (Scandinavian)': 0.89,
      'Baltic (Lithuanian & Latvian)': 0.88,
      'Baltic-Finnic & Saami': 0.88,
      'Northwest Germanic (North Sea)': 0.83,
      'Gaelic (Irish & Scottish)': 0.83,
      'Brittonic (Welsh, Cornish & Breton)': 0.78,
      'Continental West Germanic (Central & Alpine)': 0.74,
      'East-Contact Germanic (Elbe-Oder)': 0.79,
      'West Slavic': 0.78,
      'East Slavic': 0.76,
      'South Slavic': 0.52,
      'Gallo-Romance (French & Walloon)': 0.58,
      'Ibero-Romance & Basque': 0.38,
      'Italo-Romance & Sardinian': 0.32,
      'Hellenic (Greek & Aegean)': 0.24,
      'Albanian & Eastern Romance': 0.36,
      'Caucasian': 0.22,
      'Anatolian & Turkic': 0.17,
      'Iranic & Pamir': 0.16,
      Levantine: 0.16,
      'Jewish Diaspora': 0.16,
      'Levantine & Jewish Diaspora': 0.16, // m60-allow: legacy fallback alias
      'Arabian': 0.04,
      'North African & Egyptian': 0.08,
      'Steppe MLBA (Sintashta / Andronovo)': 0.44,
      'Northwest Indo-Aryan & Dardic': 0.12,
      'Gangetic & Eastern Indo-Aryan': 0.05,
      'Dravidian & Peninsular': 0.02,
      'Central Asian Turkic': 0.18,
    },
    regionalClines: {
      europe: { refLat: 50, refLon: 12, latSlope: 0.008, lonSlope: 0.0004, maxShift: 0.06 },
    },
  },
  {
    id: 'lct_lactase_persistence',
    rsid: 'rs4988235',
    gene: 'MCM6 / LCT',
    derivedAllele: 'T',
    title: 'Lactase Persistence Selective Sweep (-13910*T / rs4988235)',
    parentDomain: 'Nutrition & Taste',
    traitSubgroup: 'Lactose & Gluten Tolerance',
    colorHex: '#0f766e',
    inkHex: '#ffffff',
    selectionSummary:
      'Rare (<5% to 10%) across Bronze Age Europe, the -13910*T lactase persistence allele underwent one of the strongest recent selective sweeps in human history from the Iron Age through the Medieval period, exceeding 80% in modern Ireland, Britain, and Scandinavia.',
    citationIds: ['enattah2002', 'mathieson2015', 'aadr_burger2020', 'evershed2022lct', 'allentoft2024a', 'irvingpease2024'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.05, mena: 0.02, south_asia: 0.02, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      iron_age: { europe: 0.28, mena: 0.05, south_asia: 0.10, east_asia: 0.01, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      migration: { europe: 0.46, mena: 0.07, south_asia: 0.14, east_asia: 0.01, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      medieval: { europe: 0.58, mena: 0.08, south_asia: 0.18, east_asia: 0.01, southeast_asia: 0.005, sub_saharan_africa: 0.005, americas: 0.005 },
      modern: { europe: 0.62, mena: 0.08, south_asia: 0.20, east_asia: 0.01, southeast_asia: 0.005, sub_saharan_africa: 0.01, americas: 0.02 },
    },
    groupOverrides: {
      'Yamnaya Steppe': 0.01,
      'Corded Ware': 0.03,
      'Bell Beaker': 0.08,
      'Unetice & Nordic BA': 0.10,
      'Aegean BA': 0.01,
      'iron_age::Germanic': 0.48,
      'iron_age::Celtic': 0.40,
      'Insular Celtic (Brittonic)': 0.46,
      'iron_age::Slavic': 0.26,
      'iron_age::Baltic': 0.28,
      'iron_age::Italic': 0.14,
      'iron_age::Hellenic': 0.08,
      'iron_age::Paleo-Balkan': 0.12,
      'migration::Germanic': 0.64,
      'migration::Slavic': 0.38,
      'Viking / Norse': 0.74,
      'Medieval Insular': 0.76,
      'Medieval Western Euro': 0.68,
      'Medieval Slavic & Rus': 0.48,
      'Medieval Ashkenazi & Sephardic': 0.18,
      'Gaelic (Irish & Scottish)': 0.86,
      'Brittonic (Welsh, Cornish & Breton)': 0.80,
      'North Germanic (Scandinavian)': 0.82,
      'Northwest Germanic (North Sea)': 0.81,
      'Continental West Germanic (Central & Alpine)': 0.72,
      'East-Contact Germanic (Elbe-Oder)': 0.70,
      'Gallo-Romance (French & Walloon)': 0.64,
      'Ibero-Romance & Basque': 0.50,
      'Italo-Romance & Sardinian': 0.28,
      'West Slavic': 0.58,
      'East Slavic': 0.44,
      'South Slavic': 0.34,
      'Baltic (Lithuanian & Latvian)': 0.56,
      'Baltic-Finnic & Saami': 0.58,
      'Hungarian & Volga-Uralic': 0.46,
      'Hellenic (Greek & Aegean)': 0.18,
      'Albanian & Eastern Romance': 0.24,
      Levantine: 0.08,
      'Jewish Diaspora': 0.08,
      'Levantine & Jewish Diaspora': 0.08, // m60-allow: legacy fallback alias
      'Maghrebi & Amazigh (Berber)': 0.14,
      'Iranic & Pamir': 0.12,
      'Anatolian & Turkic': 0.08,
      'Arabian': 0.04,
      'Northwest Indo-Aryan & Dardic': 0.34,
      'Gangetic & Eastern Indo-Aryan': 0.18,
      'Dravidian & Peninsular': 0.07,
      'Himalayan & Munda': 0.04,
      'Central Asian Turkic': 0.12,
    },
    regionalClines: {
      europe: { refLat: 50, refLon: 8, latSlope: 0.008, lonSlope: -0.003, maxShift: 0.06 },
    },
  },
  {
    id: 'mc1r_red_hair',
    rsid: 'rs1805007',
    gene: 'MC1R',
    derivedAllele: 'T',
    title: 'Red Hair & Fair Skin Allele (MC1R R151C)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Hair Color & Curl',
    colorHex: '#b91c1c',
    inkHex: '#ffffff',
    selectionSummary:
      'MC1R R151C (rs1805007-T) expanded along the Atlantic and North Sea fringe from the Bronze Age onward, reaching its highest global frequencies in modern Gaelic (~16%), Brittonic (~13%), and Northwest Germanic (~10%) populations.',
    citationIds: ['walsh2013hirisplex', 'sulem2007pigmentation', 'mathieson2015', 'allentoft2024a', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.04, mena: 0.008, south_asia: 0.004, east_asia: 0.002, southeast_asia: 0.002, sub_saharan_africa: 0.002, americas: 0.002 },
      iron_age: { europe: 0.06, mena: 0.01, south_asia: 0.005, east_asia: 0.002, southeast_asia: 0.002, sub_saharan_africa: 0.002, americas: 0.002 },
      migration: { europe: 0.07, mena: 0.01, south_asia: 0.005, east_asia: 0.002, southeast_asia: 0.002, sub_saharan_africa: 0.002, americas: 0.002 },
      medieval: { europe: 0.075, mena: 0.01, south_asia: 0.005, east_asia: 0.002, southeast_asia: 0.002, sub_saharan_africa: 0.002, americas: 0.002 },
      modern: { europe: 0.08, mena: 0.01, south_asia: 0.005, east_asia: 0.002, southeast_asia: 0.002, sub_saharan_africa: 0.002, americas: 0.004 },
    },
    groupOverrides: {
      'Bell Beaker (North Sea / Britain)': 0.09,
      'Insular Celtic (Brittonic)': 0.14,
      'Medieval Insular': 0.14,
      'Gaelic (Irish & Scottish)': 0.16,
      'Brittonic (Welsh, Cornish & Breton)': 0.13,
      'Northwest Germanic (North Sea)': 0.10,
      'North Germanic (Scandinavian)': 0.09,
      'Continental West Germanic (Central & Alpine)': 0.08,
      'Gallo-Romance (French & Walloon)': 0.07,
      'Slavic': 0.05,
      'Baltic': 0.05,
      'Ibero-Romance & Basque': 0.035,
      'Italo-Romance & Sardinian': 0.03,
      'Hellenic & Paleo-Balkan': 0.02,
    },
    regionalClines: {
      europe: { refLat: 52, refLon: 2, latSlope: 0.002, lonSlope: -0.002, maxShift: 0.025 },
    },
  },
  {
    id: 'kitlg_blond_hair',
    rsid: 'rs12821256',
    gene: 'KITLG',
    derivedAllele: 'C',
    title: 'Blond Hair Enhancer Dispersal (KITLG rs12821256-C)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Hair Color & Curl',
    colorHex: '#a16207',
    inkHex: '#ffffff',
    selectionSummary:
      'Attested early in Ancient North Eurasian and Steppe pastoralist genomes (Yamnaya, Corded Ware, Sintashta), KITLG rs12821256-C spread across Northern and Central Europe, peaking above 24% in Scandinavia and the Eastern Baltic.',
    citationIds: ['sulem2007pigmentation', 'walsh2013hirisplex', 'mathieson2018', 'allentoft2024a', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.12, mena: 0.025, south_asia: 0.03, east_asia: 0.015, southeast_asia: 0.003, sub_saharan_africa: 0.003, americas: 0.003 },
      iron_age: { europe: 0.15, mena: 0.03, south_asia: 0.03, east_asia: 0.015, southeast_asia: 0.003, sub_saharan_africa: 0.003, americas: 0.003 },
      migration: { europe: 0.16, mena: 0.03, south_asia: 0.025, east_asia: 0.01, southeast_asia: 0.003, sub_saharan_africa: 0.003, americas: 0.003 },
      medieval: { europe: 0.17, mena: 0.03, south_asia: 0.025, east_asia: 0.01, southeast_asia: 0.003, sub_saharan_africa: 0.003, americas: 0.003 },
      modern: { europe: 0.17, mena: 0.03, south_asia: 0.02, east_asia: 0.008, southeast_asia: 0.003, sub_saharan_africa: 0.003, americas: 0.005 },
    },
    groupOverrides: {
      'Yamnaya Steppe': 0.16,
      'Sintashta Steppe BA': 0.18,
      'Corded Ware': 0.19,
      'Unetice & Nordic BA': 0.21,
      'Bell Beaker': 0.15,
      'Funnelbeaker (TRB)': 0.05,
      'Aegean BA': 0.03,
      'iron_age::Germanic': 0.22,
      'iron_age::Baltic': 0.22,
      'iron_age::Finnic': 0.24,
      'Viking / Norse': 0.25,
      'North Germanic (Scandinavian)': 0.26,
      'Baltic-Finnic & Saami': 0.26,
      'Baltic (Lithuanian & Latvian)': 0.23,
      'Northwest Germanic (North Sea)': 0.21,
      'Continental West Germanic (Central & Alpine)': 0.18,
      'Slavic': 0.17,
      'Celtic & Insular': 0.16,
      'Gallo-Romance (French & Walloon)': 0.13,
      'Ibero-Romance & Basque': 0.08,
      'Italo-Romance & Sardinian': 0.08,
      'Hellenic & Paleo-Balkan': 0.06,
      'Steppe MLBA (Sintashta / Andronovo)': 0.16,
      'Northwest Indo-Aryan & Dardic': 0.04,
      'Central Asian Turkic': 0.06,
    },
    regionalClines: {
      europe: { refLat: 52, refLon: 14, latSlope: 0.005, lonSlope: 0.0005, maxShift: 0.03 },
    },
  },
  {
    id: 'irf4_freckling',
    rsid: 'rs12203592',
    gene: 'IRF4',
    derivedAllele: 'T',
    title: 'Freckling & UV Sensitivity Enhancer (IRF4 rs12203592-T)',
    parentDomain: 'Pigmentation & Appearance',
    traitSubgroup: 'Eye Color (6-SNP HIrisPlex)',
    colorHex: '#c2410c',
    inkHex: '#ffffff',
    selectionSummary:
      'IRF4 rs12203592-T shows a steep northwest European frequency gradient, peaking around 25% to 30% in Ireland, Scotland, Wales, and North Sea populations while remaining rare outside West Eurasia.',
    citationIds: ['han2008irf4', 'walsh2013hirisplex', 'allentoft2024a', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.11, mena: 0.02, south_asia: 0.01, east_asia: 0.004, southeast_asia: 0.004, sub_saharan_africa: 0.004, americas: 0.004 },
      iron_age: { europe: 0.15, mena: 0.025, south_asia: 0.01, east_asia: 0.004, southeast_asia: 0.004, sub_saharan_africa: 0.004, americas: 0.004 },
      migration: { europe: 0.16, mena: 0.025, south_asia: 0.01, east_asia: 0.004, southeast_asia: 0.004, sub_saharan_africa: 0.004, americas: 0.004 },
      medieval: { europe: 0.17, mena: 0.025, south_asia: 0.01, east_asia: 0.004, southeast_asia: 0.004, sub_saharan_africa: 0.004, americas: 0.004 },
      modern: { europe: 0.17, mena: 0.025, south_asia: 0.01, east_asia: 0.004, southeast_asia: 0.004, sub_saharan_africa: 0.004, americas: 0.008 },
    },
    groupOverrides: {
      'Bell Beaker (North Sea / Britain)': 0.19,
      'Insular Celtic (Brittonic)': 0.26,
      'Medieval Insular': 0.27,
      'Gaelic (Irish & Scottish)': 0.30,
      'Brittonic (Welsh, Cornish & Breton)': 0.25,
      'Northwest Germanic (North Sea)': 0.21,
      'North Germanic (Scandinavian)': 0.18,
      'Continental West Germanic (Central & Alpine)': 0.16,
      'Gallo-Romance (French & Walloon)': 0.14,
      'Slavic': 0.11,
      'Baltic': 0.12,
      'Ibero-Romance & Basque': 0.10,
      'Italo-Romance & Sardinian': 0.07,
      'Hellenic & Paleo-Balkan': 0.05,
    },
    regionalClines: {
      europe: { refLat: 51, refLon: 5, latSlope: 0.003, lonSlope: -0.003, maxShift: 0.035 },
    },
  },
  {
    id: 'fads1_lipid_adaptation',
    rsid: 'rs174547',
    gene: 'FADS1',
    derivedAllele: 'C',
    title: 'Dietary Lipid Desaturase Adaptation (FADS1 rs174547-C)',
    parentDomain: 'Nutrition & Taste',
    traitSubgroup: 'Micronutrients & Lipid Synthesis',
    colorHex: '#0e7490',
    inkHex: '#ffffff',
    selectionSummary:
      'Agricultural transition in Europe and South Asia selected strongly against the low-desaturase C allele in favor of the high plant-PUFA T allele, whereas maritime, Arctic, East Asian, and Indigenous American diets retained high rs174547-C frequencies.',
    citationIds: ['mathieson2015', 'buckley2017fads', 'allentoft2024a', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.50, mena: 0.32, south_asia: 0.20, east_asia: 0.58, southeast_asia: 0.44, sub_saharan_africa: 0.08, americas: 0.66 },
      iron_age: { europe: 0.40, mena: 0.28, south_asia: 0.16, east_asia: 0.58, southeast_asia: 0.44, sub_saharan_africa: 0.08, americas: 0.66 },
      migration: { europe: 0.37, mena: 0.27, south_asia: 0.15, east_asia: 0.58, southeast_asia: 0.44, sub_saharan_africa: 0.08, americas: 0.66 },
      medieval: { europe: 0.35, mena: 0.26, south_asia: 0.14, east_asia: 0.58, southeast_asia: 0.44, sub_saharan_africa: 0.08, americas: 0.66 },
      modern: { europe: 0.34, mena: 0.26, south_asia: 0.14, east_asia: 0.58, southeast_asia: 0.42, sub_saharan_africa: 0.08, americas: 0.64 },
    },
    groupOverrides: {
      'Yamnaya Steppe': 0.56,
      'Corded Ware': 0.54,
      'Funnelbeaker (TRB)': 0.52,
      'Aegean BA': 0.32,
      'Baltic-Finnic & Saami': 0.46,
      'North Germanic (Scandinavian)': 0.39,
      'Siberian & Arctic': 0.72,
      'North American & Arctic': 0.74,
      'Andean & South American': 0.64,
      'Mesoamerican': 0.60,
      'Italo-Romance & Sardinian': 0.26,
      'Hellenic & Paleo-Balkan': 0.26,
      'Dravidian & Peninsular': 0.11,
      'Gangetic & Eastern Indo-Aryan': 0.13,
      'West African': 0.06,
    },
  },
  {
    id: 'edar_v370a',
    rsid: 'rs3827760',
    gene: 'EDAR',
    derivedAllele: 'G',
    title: 'East Asian & Americas Hair/Sweat Adaptation (EDAR V370A)',
    parentDomain: 'Anthropometrics & Morphology',
    traitSubgroup: 'Craniofacial, Dental & Earwax',
    colorHex: '#be185d',
    inkHex: '#ffffff',
    selectionSummary:
      'Originating in Late Pleistocene East Asia (~30 kya), EDAR V370A (rs3827760-G) swept near fixation across Sinitic, Koreanic, Siberian, and Indigenous American populations, with intermediate frequencies in Japan, Southeast Asia, and Finno-Ugric / Central Asian contact zones.',
    citationIds: ['kamberov2013edar', 'wang2021eas', 'jeong2020', 'posth2018', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.015, mena: 0.01, south_asia: 0.02, east_asia: 0.88, southeast_asia: 0.52, sub_saharan_africa: 0.005, americas: 0.92 },
      iron_age: { europe: 0.015, mena: 0.012, south_asia: 0.03, east_asia: 0.90, southeast_asia: 0.54, sub_saharan_africa: 0.005, americas: 0.92 },
      migration: { europe: 0.02, mena: 0.015, south_asia: 0.03, east_asia: 0.91, southeast_asia: 0.55, sub_saharan_africa: 0.005, americas: 0.92 },
      medieval: { europe: 0.02, mena: 0.02, south_asia: 0.03, east_asia: 0.92, southeast_asia: 0.55, sub_saharan_africa: 0.005, americas: 0.92 },
      modern: { europe: 0.015, mena: 0.02, south_asia: 0.03, east_asia: 0.92, southeast_asia: 0.54, sub_saharan_africa: 0.005, americas: 0.90 },
    },
    groupOverrides: {
      Sinitic: 0.95,
      'Northern Sinitic': 0.96,
      'Southern Sinitic': 0.94,
      Koreanic: 0.92,
      Japonic: 0.78,
      'Tibetic & Highland': 0.88,
      'Mongolic & Tungusic': 0.86,
      'Central Asian Turkic': 0.42,
      'Siberian & Arctic': 0.78,
      'Mainland Southeast Asian': 0.68,
      'Austronesian & Island SEA': 0.56,
      'Oceanian & Papuan': 0.04,
      'Lapita & Early Pacific (Vanuatu / Tonga)': 0.28,
      'Baltic-Finnic & Saami': 0.10,
      'Finnic': 0.11,
      'Anatolian & Turkic': 0.06,
      'Himalayan & Munda': 0.38,
      'Himalayan IA': 0.76,
    },
  },
  {
    id: 'adh1b_alcohol_flush',
    rsid: 'rs1229984',
    gene: 'ADH1B',
    derivedAllele: 'T',
    title: 'Rapid Ethanol Oxidation Sweep (ADH1B His48 / rs1229984-T)',
    parentDomain: 'Nutrition & Taste',
    traitSubgroup: 'Caffeine & Alcohol Metabolism',
    colorHex: '#7e22ce',
    inkHex: '#ffffff',
    selectionSummary:
      'ADH1B His48 (rs1229984-T) rose strongly alongside Neolithic rice agriculture across Southern and Eastern China, Korea, and Japan (~75% to 82%), with an independent secondary West Asian / Levantine peak (~22% to 32%).',
    citationIds: ['peng2010adh1b', 'wang2021eas', 'lazaridis2022', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.03, mena: 0.18, south_asia: 0.03, east_asia: 0.58, southeast_asia: 0.44, sub_saharan_africa: 0.005, americas: 0.01 },
      iron_age: { europe: 0.04, mena: 0.21, south_asia: 0.03, east_asia: 0.68, southeast_asia: 0.48, sub_saharan_africa: 0.005, americas: 0.01 },
      migration: { europe: 0.04, mena: 0.22, south_asia: 0.03, east_asia: 0.72, southeast_asia: 0.50, sub_saharan_africa: 0.005, americas: 0.01 },
      medieval: { europe: 0.04, mena: 0.22, south_asia: 0.03, east_asia: 0.74, southeast_asia: 0.50, sub_saharan_africa: 0.005, americas: 0.01 },
      modern: { europe: 0.04, mena: 0.22, south_asia: 0.03, east_asia: 0.74, southeast_asia: 0.48, sub_saharan_africa: 0.005, americas: 0.02 },
    },
    groupOverrides: {
      'Southern Sinitic': 0.82,
      'Northern Sinitic': 0.76,
      Koreanic: 0.76,
      Japonic: 0.74,
      'Tibetic & Highland': 0.32,
      'Steppe Mongolic & Turkic': 0.22,
      'Mainland Southeast Asian': 0.58,
      'Austronesian & Island SEA': 0.44,
      'Oceanian & Papuan': 0.05,
      Levantine: 0.34,
      'Jewish Diaspora': 0.34,
      'Levantine & Jewish Diaspora': 0.34, // m60-allow: legacy fallback alias
      'Medieval Ashkenazi & Sephardic': 0.24,
      'Arabian': 0.22,
      'Anatolian & Turkic': 0.20,
      'Caucasian': 0.19,
      'Iranic & Pamir': 0.18,
      'North African & Egyptian': 0.11,
      'Hellenic & Paleo-Balkan': 0.10,
      'Italo-Romance & Sardinian': 0.08,
      'Himalayan & Munda': 0.18,
    },
  },
  {
    id: 'abcc11_dry_earwax',
    rsid: 'rs17822931',
    gene: 'ABCC11',
    derivedAllele: 'T',
    title: 'Dry Earwax & Apocrine Sweep (ABCC11 G180R / rs17822931-T)',
    parentDomain: 'Anthropometrics & Morphology',
    traitSubgroup: 'Craniofacial, Dental & Earwax',
    colorHex: '#6d28d9',
    inkHex: '#ffffff',
    selectionSummary:
      'ABCC11 rs17822931-T reaches 85% to 96% in Northeast Asia (Northern Han, Korean, Japanese), shows intermediate clines across South Asia (~38% to 52%) and the Americas (~34%), and stays near ~12% to 24% across Europe.',
    citationIds: ['yoshiura2006', 'wang2021eas', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.12, mena: 0.14, south_asia: 0.38, east_asia: 0.84, southeast_asia: 0.48, sub_saharan_africa: 0.02, americas: 0.34 },
      iron_age: { europe: 0.13, mena: 0.15, south_asia: 0.40, east_asia: 0.86, southeast_asia: 0.50, sub_saharan_africa: 0.02, americas: 0.34 },
      migration: { europe: 0.14, mena: 0.15, south_asia: 0.41, east_asia: 0.87, southeast_asia: 0.50, sub_saharan_africa: 0.02, americas: 0.34 },
      medieval: { europe: 0.14, mena: 0.16, south_asia: 0.42, east_asia: 0.88, southeast_asia: 0.50, sub_saharan_africa: 0.02, americas: 0.34 },
      modern: { europe: 0.14, mena: 0.16, south_asia: 0.42, east_asia: 0.88, southeast_asia: 0.48, sub_saharan_africa: 0.02, americas: 0.34 },
    },
    groupOverrides: {
      'Northern Sinitic': 0.95,
      Koreanic: 0.96,
      'Southern Sinitic': 0.88,
      Japonic: 0.86,
      'Tibetic & Highland': 0.82,
      'Mongolic & Tungusic': 0.80,
      'Central Asian Turkic': 0.52,
      'Siberian & Arctic': 0.72,
      'Mainland Southeast Asian': 0.66,
      'Austronesian & Island SEA': 0.38,
      'Oceanian & Papuan': 0.05,
      'Himalayan & Munda': 0.64,
      'Gangetic & Eastern Indo-Aryan': 0.46,
      'Northwest Indo-Aryan & Dardic': 0.36,
      'Dravidian & Peninsular': 0.32,
      'Baltic-Finnic & Saami': 0.24,
      'East Slavic': 0.18,
      'North American & Arctic': 0.48,
      Mesoamerican: 0.28,
      'Andean & South American': 0.24,
    },
  },
  {
    id: 'epas1_high_altitude',
    rsid: 'rs1868092',
    gene: 'EPAS1',
    derivedAllele: 'A',
    title: 'Tibetan High-Altitude Hypoxia Adaptation (EPAS1 Denisovan Haplotype)',
    parentDomain: 'Athletic & Musculoskeletal',
    traitSubgroup: 'Endurance & VO2max',
    colorHex: '#4338ca',
    inkHex: '#ffffff',
    selectionSummary:
      'Introgressed from Denisovan-related archaic hominins and strongly selected on the Tibetan Plateau, the EPAS1 hypoxia haplotype (tagged by rs1868092-A) reaches ~78% to 82% in Tibetan highlanders and ~55% in Himalayan populations while remaining rare elsewhere.',
    citationIds: ['huertasanchez2014epas1', 'aadr_jeong2016', 'wang2021eas', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.005, mena: 0.005, south_asia: 0.03, east_asia: 0.09, southeast_asia: 0.02, sub_saharan_africa: 0.005, americas: 0.008 },
      iron_age: { europe: 0.005, mena: 0.005, south_asia: 0.06, east_asia: 0.11, southeast_asia: 0.02, sub_saharan_africa: 0.005, americas: 0.008 },
      migration: { europe: 0.005, mena: 0.005, south_asia: 0.05, east_asia: 0.10, southeast_asia: 0.02, sub_saharan_africa: 0.005, americas: 0.008 },
      medieval: { europe: 0.005, mena: 0.005, south_asia: 0.06, east_asia: 0.12, southeast_asia: 0.02, sub_saharan_africa: 0.005, americas: 0.008 },
      modern: { europe: 0.005, mena: 0.005, south_asia: 0.05, east_asia: 0.10, southeast_asia: 0.02, sub_saharan_africa: 0.005, americas: 0.008 },
    },
    groupOverrides: {
      'Tibetan Plateau IA': 0.76,
      'Tibetan Highland IA': 0.76,
      'Medieval Tibetan Empire': 0.79,
      'Medieval Tibet & Tubo': 0.79,
      'Tibetic & Highland': 0.80,
      'Tibetic & Qiangic': 0.80,
      'Himalayan IA': 0.62,
      'Himalayan Mustang IA (Mebrak / Samdzong)': 0.62,
      'Himalayan & Munda': 0.54,
      'Upper Yellow River (Qijia / Majiayao)': 0.24,
      Sinitic: 0.05,
      'Steppe Mongolic & Turkic': 0.06,
      'Japonic & Koreanic': 0.02,
      'Northwest Indo-Aryan & Dardic': 0.03,
      'Dravidian & Peninsular': 0.01,
    },
  },
  {
    id: 'ackr1_duffy_null',
    rsid: 'rs2814778',
    gene: 'ACKR1',
    derivedAllele: 'C',
    title: 'Duffy-Null Malaria Resistance Sweep (ACKR1 / DARC rs2814778-C)',
    parentDomain: 'Immunity & Sensory',
    traitSubgroup: 'Innate Immunity & Infection Resistance',
    colorHex: '#15803d',
    inkHex: '#ffffff',
    selectionSummary:
      'One of the sharpest genetic differentiations in the human genome: ACKR1 rs2814778-C swept near fixation (95% to 99%) across West African and Bantu-speaking African populations under Plasmodium vivax malaria selection, with gene-flow clines into North Africa and Arabia.',
    citationIds: ['tournamille1995ackr1', 'mcmanus2017duffy', 'skoglund2017afr', 'g1000_2015'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.005, mena: 0.06, south_asia: 0.005, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.72, americas: 0.005 },
      iron_age: { europe: 0.005, mena: 0.08, south_asia: 0.005, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.84, americas: 0.005 },
      migration: { europe: 0.005, mena: 0.09, south_asia: 0.005, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.86, americas: 0.005 },
      medieval: { europe: 0.005, mena: 0.10, south_asia: 0.005, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.88, americas: 0.005 },
      modern: { europe: 0.005, mena: 0.10, south_asia: 0.005, east_asia: 0.005, southeast_asia: 0.005, sub_saharan_africa: 0.88, americas: 0.04 },
    },
    groupOverrides: {
      'West African': 0.99,
      'West African (Niger-Congo)': 0.99,
      'Central & Southern Bantu': 0.96,
      'East & Southern African Bantu IA': 0.94,
      'West & Central African Forager': 0.86,
      'Nilotic & East African Pastoralist': 0.85,
      'Horn of Africa (Cushitic & Ethiosemitic)': 0.56,
      'East African Pastoralist & Cushitic': 0.62,
      'Southern African Forager': 0.52,
      'Arabian': 0.28,
      'Egyptian & Coptic': 0.28,
      'Maghrebi & Amazigh (Berber)': 0.22,
      Levantine: 0.06,
      'Jewish Diaspora': 0.06,
      'Levantine & Jewish Diaspora': 0.06, // m60-allow: legacy fallback alias
      'Anatolian & Turkic': 0.01,
      'Caucasian': 0.008,
      'Iranic & Pamir': 0.015,
    },
  },
  {
    id: 'actn3_power_fiber',
    rsid: 'rs1815739',
    gene: 'ACTN3',
    derivedAllele: 'C',
    title: 'Fast-Twitch Muscle Alpha-Actinin-3 (ACTN3 R577 / rs1815739-C)',
    parentDomain: 'Athletic & Musculoskeletal',
    traitSubgroup: 'Muscle Fiber & Power',
    colorHex: '#9a3412',
    inkHex: '#ffffff',
    selectionSummary:
      'The ancestral functional R577 allele (rs1815739-C) remains highest across West, Central, East, and Southern Africa (~84% to 92%), sits near ~55% to 66% in Europe and East Asia, and reaches its lowest global frequency (~34% to 44%) in South Asia and the Indigenous Americas.',
    citationIds: ['yang2003actn3', 'g1000_2015', 'gnomad2020'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.58, mena: 0.56, south_asia: 0.46, east_asia: 0.54, southeast_asia: 0.52, sub_saharan_africa: 0.88, americas: 0.36 },
      iron_age: { europe: 0.58, mena: 0.56, south_asia: 0.45, east_asia: 0.54, southeast_asia: 0.52, sub_saharan_africa: 0.88, americas: 0.36 },
      migration: { europe: 0.58, mena: 0.56, south_asia: 0.45, east_asia: 0.54, southeast_asia: 0.52, sub_saharan_africa: 0.88, americas: 0.36 },
      medieval: { europe: 0.58, mena: 0.56, south_asia: 0.44, east_asia: 0.54, southeast_asia: 0.52, sub_saharan_africa: 0.88, americas: 0.36 },
      modern: { europe: 0.58, mena: 0.56, south_asia: 0.44, east_asia: 0.54, southeast_asia: 0.51, sub_saharan_africa: 0.88, americas: 0.36 },
    },
    groupOverrides: {
      'West African': 0.92,
      'Central & Southern Bantu': 0.89,
      'East African (Cushitic & Nilotic)': 0.84,
      'Southern African Forager': 0.78,
      'Baltic-Finnic & Saami': 0.66,
      'Oceanian & Papuan': 0.62,
      Japonic: 0.48,
      Sinitic: 0.53,
      'Steppe Mongolic & Turkic': 0.58,
      'Dravidian & Peninsular': 0.42,
      'Indo-Aryan & Dardic': 0.45,
      'Andean & South American': 0.34,
      Mesoamerican: 0.36,
    },
  },
  {
    id: 'apoe_e4_ancestral',
    rsid: 'rs429358',
    gene: 'APOE',
    derivedAllele: 'C',
    title: 'Ancestral APOE e4 Latitudinal Gradient (rs429358-C)',
    parentDomain: 'Longevity & Cardiometabolic',
    traitSubgroup: 'APOE & Neurovascular',
    colorHex: '#9f1239',
    inkHex: '#ffffff',
    selectionSummary:
      'Ancestral hominid APOE e4 (rs429358-C) exhibits a pronounced global latitudinal and founder cline: elevated in West, Central, East, and Southern Africa (~24%), Papua/Oceania (~26%), and Northern Europe (~18% to 22%), and lowest in Mediterranean Europe, MENA, and East/South Asia (~8% to 10%).',
    citationIds: ['corder1993apoe', 'allentoft2024a', 'g1000_2015', 'gnomad2020'],
    epochRegionPriors: {
      copper_bronze: { europe: 0.18, mena: 0.09, south_asia: 0.09, east_asia: 0.10, southeast_asia: 0.14, sub_saharan_africa: 0.25, americas: 0.15 },
      iron_age: { europe: 0.16, mena: 0.09, south_asia: 0.09, east_asia: 0.10, southeast_asia: 0.14, sub_saharan_africa: 0.24, americas: 0.14 },
      migration: { europe: 0.15, mena: 0.09, south_asia: 0.09, east_asia: 0.10, southeast_asia: 0.14, sub_saharan_africa: 0.24, americas: 0.14 },
      medieval: { europe: 0.15, mena: 0.09, south_asia: 0.09, east_asia: 0.10, southeast_asia: 0.14, sub_saharan_africa: 0.24, americas: 0.14 },
      modern: { europe: 0.14, mena: 0.09, south_asia: 0.09, east_asia: 0.10, southeast_asia: 0.14, sub_saharan_africa: 0.24, americas: 0.14 },
    },
    groupOverrides: {
      'Baltic-Finnic & Saami': 0.21,
      'North Germanic (Scandinavian)': 0.18,
      'Baltic (Lithuanian & Latvian)': 0.17,
      'Northwest Germanic (North Sea)': 0.16,
      'Gaelic (Irish & Scottish)': 0.16,
      'Continental West Germanic (Central & Alpine)': 0.14,
      Slavic: 0.14,
      'Gallo-Romance (French & Walloon)': 0.12,
      'Ibero-Romance & Basque': 0.09,
      'Italo-Romance & Sardinian': 0.09,
      'Hellenic & Paleo-Balkan': 0.08,
      'Oceanian & Papuan': 0.26,
      'Southern African Forager': 0.34,
      'West African': 0.24,
      'Central & Southern Bantu': 0.25,
      'East African (Cushitic & Nilotic)': 0.18,
      'Siberian & Arctic': 0.15,
      'Amazonian & Southern Cone': 0.20,
      Andean: 0.10,
    },
    regionalClines: {
      europe: { refLat: 50, refLon: 12, latSlope: 0.003, lonSlope: 0.0002, maxShift: 0.03 },
    },
  },
];

/** Safe own-property lookup map from traitId to TraitMapDescriptor. */
export const TRAIT_MAP_BY_ID: Readonly<Record<string, TraitMapDescriptor>> = Object.fromEntries(
  TRAIT_MAP_CATALOG.map(t => [t.id, t]),
) as Readonly<Record<string, TraitMapDescriptor>>;

/** Safe prototype-isolated lookup for any canonical Trait Map descriptor. */
export function getTraitMapDescriptor(traitId: string): TraitMapDescriptor | undefined {
  return Object.hasOwn(TRAIT_MAP_BY_ID, traitId) ? TRAIT_MAP_BY_ID[traitId] : undefined;
}

function estimatePointTraitFrequency(
  trait: TraitMapDescriptor,
  epoch: MapEpoch,
  scope: TraitMapRegionKey,
  parentGroup: string,
  subgroup: string,
  lat: number,
  lon: number,
): number {
  const ov = trait.groupOverrides;
  const epSubKey = `${epoch}::${subgroup}`;
  const epParKey = `${epoch}::${parentGroup}`;

  let base: number;
  let hadSpecificOverride = false;
  if (Object.hasOwn(ov, epSubKey)) {
    base = ov[epSubKey];
    hadSpecificOverride = true;
  } else if (Object.hasOwn(ov, epParKey)) {
    base = ov[epParKey];
    hadSpecificOverride = true;
  } else if (Object.hasOwn(ov, subgroup)) {
    base = ov[subgroup];
    hadSpecificOverride = true;
  } else if (Object.hasOwn(ov, parentGroup)) {
    base = ov[parentGroup];
  } else {
    base = trait.epochRegionPriors[epoch][scope];
  }

  const cline = trait.regionalClines?.[scope];
  if (cline && !hadSpecificOverride) {
    const rawShift = (lat - cline.refLat) * cline.latSlope + (lon - cline.refLon) * cline.lonSlope;
    const boundedShift = Math.max(-cline.maxShift, Math.min(cline.maxShift, rawShift));
    base += boundedShift;
  }

  return Number(clampFreq(base).toFixed(4));
}

interface RawTraitSite {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly groupLabel: string;
  readonly worldScope: TraitMapRegionKey;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly frequency: number;
}

function collectRawTraitSites(
  trait: TraitMapDescriptor,
  epoch: MapEpoch,
  region: MapRegionId,
  options: TraitMapOptions,
  padFraction = 0,
): readonly RawTraitSite[] {
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const padLon = (bounds.maxLon - bounds.minLon) * padFraction;
  const padLat = (bounds.maxLat - bounds.minLat) * padFraction;
  const inBounds = (lon: number, lat: number): boolean =>
    safeRegion === 'world' ||
    (lon >= bounds.minLon - padLon &&
      lon <= bounds.maxLon + padLon &&
      lat >= bounds.minLat - padLat &&
      lat <= bounds.maxLat + padLat);

  const granularity: GranularityMode = options.granularity ?? 'parent';
  const includePeriphery = Boolean(options.includePeriphery);

  if (epoch === 'modern') {
    const basePops = options.populations ?? MODERN_POPULATIONS;
    const rawCombined =
      options.extraModern && options.extraModern.length > 0
        ? [...basePops, ...options.extraModern]
        : basePops;
    const combined = filterIndigenousModernPopulations(rawCombined);
    const scoped =
      options.worldScope && options.worldScope !== 'global'
        ? filterModernByScope(combined, options.worldScope, includePeriphery)
        : combined;
    const pool = scoped.length > 0 ? scoped : combined;
    const sites: RawTraitSite[] = [];
    for (const m of pool) {
      if (!inBounds(m.lon, m.lat)) continue;
      const scope = inferModernWorldScope(m);
      const sub = m.subgroup ?? m.macroGroup;
      const freq = estimatePointTraitFrequency(trait, 'modern', scope, m.macroGroup, sub, m.lat, m.lon);
      sites.push({
        id: m.id,
        display: m.display,
        country: m.country,
        lat: m.lat,
        lon: m.lon,
        n: m.n,
        parentGroup: m.macroGroup,
        subgroup: sub,
        groupLabel: granularity === 'subgroup' ? sub : m.macroGroup,
        worldScope: scope,
        citationId: m.citationId,
        frequency: freq,
      });
    }
    return sites;
  }

  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const combined =
    options.extraAncient && options.extraAncient.length > 0
      ? [...baseCohorts, ...options.extraAncient]
      : baseCohorts;
  const includePrehistoric = Boolean(options.includePrehistoric);
  const epochMatches = combined.filter(c => cohortMatchesEpoch(c, epoch, includePrehistoric));
  const scoped =
    options.worldScope && options.worldScope !== 'global'
      ? filterAncientByScope(epochMatches, options.worldScope, includePeriphery)
      : epochMatches;
  // Fall back to geographic bounds across epochMatches if strict scope filter has zero samples (e.g. migration + south_asia)
  const scopedInBounds = scoped.filter(c => inBounds(c.lon, c.lat));
  const active =
    scopedInBounds.length > 0
      ? scopedInBounds
      : epochMatches.filter(c => inBounds(c.lon, c.lat));

  const sites: RawTraitSite[] = [];
  for (const c of active) {
    const scope = inferAncientWorldScope(c);
    const freq = estimatePointTraitFrequency(trait, epoch, scope, c.parentGroup, c.subgroup, c.lat, c.lon);
    sites.push({
      id: c.id,
      display: c.display,
      country: c.region,
      lat: c.lat,
      lon: c.lon,
      n: c.n,
      parentGroup: c.parentGroup,
      subgroup: c.subgroup,
      groupLabel: granularity === 'subgroup' ? c.subgroup : c.parentGroup,
      worldScope: scope,
      dateRange: c.dateRange,
      citationId: c.citationId,
      frequency: freq,
    });
  }
  return sites;
}

function resolveColocationCellDeg(raw?: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(5, Math.max(0.05, raw));
  }
  return 0.5;
}

/**
 * Apply deterministic Net Greater (`max(frequency)`) co-location winner flagging and sibling
 * attachment across all geolocated sites sharing a spatial radius via `collapseCoLocatedAnchors`.
 */
function annotateNetGreaterColocation(
  rawSites: readonly RawTraitSite[],
  cellDeg: number,
): readonly TraitMapPoint[] {
  const { annotatedAnchors } = collapseCoLocatedAnchors(
    rawSites,
    s => s.frequency,
    'max',
    cellDeg,
  );
  const siteById = new Map<string, RawTraitSite>();
  for (const s of rawSites) {
    siteById.set(s.id, s);
  }

  const out: TraitMapPoint[] = new Array(annotatedAnchors.length);
  for (let i = 0; i < annotatedAnchors.length; i++) {
    const cur = annotatedAnchors[i];
    const members = cur.coLocatedSiblings;
    const clusterSize = members ? members.length : 1;
    const maxFreq = members && members.length > 0 ? members[0].value : cur.frequency;
    const siblings: TraitColocatedSibling[] = [];
    if (members) {
      for (let j = 0; j < members.length; j++) {
        const mem = members[j];
        if (mem.id === cur.id) continue;
        const sib = siteById.get(mem.id);
        if (!sib) continue;
        siblings.push({
          id: sib.id,
          display: sib.display,
          groupLabel: sib.groupLabel,
          frequency: sib.frequency,
          n: sib.n,
        });
      }
    }
    out[i] = {
      id: cur.id,
      display: cur.display,
      country: cur.country,
      lat: cur.lat,
      lon: cur.lon,
      n: cur.n,
      groupLabel: cur.groupLabel,
      parentGroup: cur.parentGroup,
      subgroup: cur.subgroup,
      worldScope: cur.worldScope,
      dateRange: cur.dateRange,
      citationId: cur.citationId,
      frequency: cur.frequency,
      isColocatedWinner: cur.isClusterWinner,
      colocatedClusterSize: clusterSize,
      colocatedMaxFrequency: maxFreq,
      coLocatedSiblings: siblings,
    };
  }

  out.sort((a, b) => {
    if (a.isColocatedWinner !== b.isColocatedWinner) return a.isColocatedWinner ? -1 : 1;
    if (b.frequency !== a.frequency) return b.frequency - a.frequency;
    return a.id.localeCompare(b.id);
  });
  return out;
}

/**
 * Compute geolocated derived allele frequency points for any canonical Trait Map across
 * all 5 epochs and all 7 world regions, with deterministic Net Greater (`max(frequency)`)
 * co-location winner flagging and `coLocatedSiblings` metadata.
 */
export function computeTraitMapPoints(
  traitId: string,
  epoch: MapEpoch,
  region: MapRegionId,
  options: TraitMapOptions = {},
): readonly TraitMapPoint[] {
  const trait = getTraitMapDescriptor(traitId) ?? TRAIT_MAP_CATALOG[0];
  const cellDeg = resolveColocationCellDeg(options.colocationCellDeg);
  const rawSites = collectRawTraitSites(trait, epoch, region, options, 0);
  if (rawSites.length > 0) {
    return annotateNetGreaterColocation(rawSites, cellDeg);
  }
  // Safe geographic fallback if strict custom dataset has zero sites inside tight bounds
  const paddedSites = collectRawTraitSites(trait, epoch, region, options, 0.25);
  return annotateNetGreaterColocation(paddedSites, cellDeg);
}

/**
 * Collapse co-located points into a Net Greater (`max(frequency)`) spatial envelope via
 * `collapseCoLocatedAnchors` so diaspora or mixed outlier sites never artificially depress
 * local regional frequency clines (including across the antimeridian).
 */
function buildNetGreaterEnvelopeAnchors(
  points: readonly TraitMapPoint[],
  envelopeCellDeg: number,
  epoch: MapEpoch,
): readonly ScalarAnchorPoint[] {
  const screened =
    epoch === 'modern'
      ? filterModernSurfaceAnchors(
          points.map(pt => ({ ...pt, macroGroup: pt.parentGroup, value: pt.frequency })),
        )
      : points;
  const { surfaceAnchors } = collapseCoLocatedAnchors(
    screened,
    pt => pt.frequency,
    'max',
    envelopeCellDeg,
  );
  return surfaceAnchors.map(winner => ({
    lon: winner.lon,
    lat: winner.lat,
    value: clampFreq(
      typeof winner.surfaceValue === 'number' && Number.isFinite(winner.surfaceValue)
        ? winner.surfaceValue
        : winner.frequency,
    ),
    weight:
      typeof winner.surfaceWeight === 'number' && Number.isFinite(winner.surfaceWeight)
        ? winner.surfaceWeight
        : Math.sqrt(Math.max(1, typeof winner.n === 'number' && Number.isFinite(winner.n) ? winner.n : 1)),
  }));
}

/**
 * Compute a smooth declustered Ordinary Kriging geographic allele frequency surface ([0..1])
 * using the Net Greater (`max(frequency)`) co-located envelope, clipped to 1:50m Natural Earth land.
 */
export function computeTraitMapSurface(
  traitId: string,
  epoch: MapEpoch,
  region: MapRegionId,
  options: TraitMapOptions = {},
): TraitMapSurfaceResult {
  const t0 = nowMs();
  const trait = getTraitMapDescriptor(traitId) ?? TRAIT_MAP_CATALOG[0];
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const cellDeg = resolveColocationCellDeg(options.colocationCellDeg);

  // Pull padded regional sites first; if sparse (< 6), include global epoch sites for stable Kriging
  const paddedRaw = collectRawTraitSites(trait, epoch, safeRegion, options, 0.2);
  const globalRaw =
    paddedRaw.length >= 6
      ? paddedRaw
      : collectRawTraitSites(trait, epoch, 'world', { ...options, worldScope: 'global' }, 0);
  const activePoints = annotateNetGreaterColocation(globalRaw, cellDeg);

  const envelopeCellDeg = Math.max(cellDeg, 0.75);
  const envelopeAnchors = buildNetGreaterEnvelopeAnchors(activePoints, envelopeCellDeg, epoch);

  const maxObserved = envelopeAnchors.reduce((mx, a) => (a.value > mx ? a.value : mx), 0.1);
  const scaleCeil = Math.min(1, Math.max(0.25, Math.ceil(maxObserved * 10) / 10));
  const baseSettlement = resolveSettlementEpoch(epoch, options.populations);
  const settlementEpoch =
    baseSettlement === 'modern' && options.extraModern && options.extraModern.length > 0
      ? resolveSettlementEpoch(epoch, options.extraModern)
      : baseSettlement;

  const solved = solveScalarKrigingGrid(envelopeAnchors, safeRegion, {
    maxScale: scaleCeil,
    clampMax: 1,
    gridSize: resolveValidatedGridSize(
      options.gridSize,
      safeRegion === 'world' ? { cols: 400, rows: 200 } : { cols: 168, rows: 108 },
    ),
    contourStepOverride: scaleCeil <= 0.4 ? 0.05 : 0.1,
    worldScope: options.worldScope,
    epoch: settlementEpoch,
    atlanticBarrier: true,
  });

  // Strict defensive [0, 1] clamp on every finite land cell
  let minFreq = Infinity;
  let maxFreq = -Infinity;
  for (let i = 0; i < solved.values.length; i++) {
    if (!solved.landMask[i]) {
      solved.values[i] = Number.NaN;
      continue;
    }
    const v = clampFreq(solved.values[i]);
    solved.values[i] = v;
    if (v < minFreq) minFreq = v;
    if (v > maxFreq) maxFreq = v;
  }
  if (!Number.isFinite(minFreq)) minFreq = 0;
  if (!Number.isFinite(maxFreq)) maxFreq = 0;

  const visibleRaw = collectRawTraitSites(trait, epoch, safeRegion, options, 0);
  const visiblePoints =
    visibleRaw.length > 0
      ? annotateNetGreaterColocation(visibleRaw, cellDeg)
      : activePoints.filter(
          p =>
            p.lon >= bounds.minLon &&
            p.lon <= bounds.maxLon &&
            p.lat >= bounds.minLat &&
            p.lat <= bounds.maxLat,
        );

  const t1 = nowMs();
  return {
    traitId: trait.id,
    rsid: trait.rsid,
    gene: trait.gene,
    derivedAllele: trait.derivedAllele,
    title: trait.title,
    colorHex: trait.colorHex,
    epoch,
    region: solved.region,
    bounds: solved.bounds,
    cols: solved.cols,
    rows: solved.rows,
    values: solved.values,
    landMask: solved.landMask,
    minFreq: Number(minFreq.toFixed(4)),
    maxFreq: Number(maxFreq.toFixed(4)),
    points: visiblePoints.length > 0 ? visiblePoints : activePoints,
    envelopeAnchorCount: envelopeAnchors.length,
    contours: solved.contours,
    contourStep: solved.contourStep,
    citationIds: trait.citationIds,
    methodologyNote: TRAIT_MAP_METHODOLOGY_NOTE,
    elapsedMs: Math.max(1, Math.round(t1 - t0)),
  };
}

function aggregateSitesByGroup(
  sites: readonly RawTraitSite[],
  granularity: GranularityMode,
): Map<
  string,
  {
    readonly parentGroup: string;
    readonly worldScope: TraitMapRegionKey;
    readonly meanFreq: number;
    readonly minFreq: number;
    readonly maxFreq: number;
    readonly cohortCount: number;
    readonly sampleCount: number;
  }
> {
  const buckets = new Map<
    string,
    {
      parentGroup: string;
      worldScope: TraitMapRegionKey;
      weightedSum: number;
      weightTotal: number;
      minFreq: number;
      maxFreq: number;
      cohortCount: number;
      sampleCount: number;
    }
  >();

  for (const s of sites) {
    const key = granularity === 'subgroup' ? s.subgroup : s.parentGroup;
    const nVal = typeof s.n === 'number' && Number.isFinite(s.n) && s.n > 0 ? s.n : 1;
    const w = Math.sqrt(nVal);
    const prev = buckets.get(key);
    if (prev) {
      prev.weightedSum += s.frequency * w;
      prev.weightTotal += w;
      if (s.frequency < prev.minFreq) prev.minFreq = s.frequency;
      if (s.frequency > prev.maxFreq) prev.maxFreq = s.frequency;
      prev.cohortCount += 1;
      prev.sampleCount += nVal;
    } else {
      buckets.set(key, {
        parentGroup: s.parentGroup,
        worldScope: s.worldScope,
        weightedSum: s.frequency * w,
        weightTotal: w,
        minFreq: s.frequency,
        maxFreq: s.frequency,
        cohortCount: 1,
        sampleCount: nVal,
      });
    }
  }

  const out = new Map<
    string,
    {
      readonly parentGroup: string;
      readonly worldScope: TraitMapRegionKey;
      readonly meanFreq: number;
      readonly minFreq: number;
      readonly maxFreq: number;
      readonly cohortCount: number;
      readonly sampleCount: number;
    }
  >();
  for (const [group, b] of buckets.entries()) {
    const mean = b.weightTotal > 0 ? b.weightedSum / b.weightTotal : 0;
    out.set(group, {
      parentGroup: b.parentGroup,
      worldScope: b.worldScope,
      meanFreq: Number(clampFreq(mean).toFixed(4)),
      minFreq: Number(clampFreq(b.minFreq).toFixed(4)),
      maxFreq: Number(clampFreq(b.maxFreq).toFixed(4)),
      cohortCount: b.cohortCount,
      sampleCount: b.sampleCount,
    });
  }
  return out;
}

/**
 * Aggregate derived allele frequencies (`meanFreq`, `minFreq`, `maxFreq`, `sampleCount`,
 * `prevEpochMeanFreq`, `deltaFromPrevEpoch`) among our exact population groups for both
 * Parent and Subgroup granularity across all 5 epochs and all 7 world regions + Global.
 */
export function computeTraitGroupBreakdown(
  traitId: string,
  epoch: MapEpoch,
  worldScope: WorldScopeId = 'europe',
  options: TraitMapOptions = {},
): TraitGroupBreakdownResult {
  const trait = getTraitMapDescriptor(traitId) ?? TRAIT_MAP_CATALOG[0];
  const granularity: GranularityMode = options.granularity ?? 'parent';
  const includePeriphery = Boolean(options.includePeriphery);

  // Gather current-epoch sites governed strictly by worldScope + includePeriphery without viewport clipping
  const curSites = collectRawTraitSites(
    trait,
    epoch,
    'world',
    { ...options, worldScope, includePeriphery, granularity },
    0,
  );
  const curAgg = aggregateSitesByGroup(curSites, granularity);

  const prevEpoch = CHRONOLOGICAL_PREV_EPOCH[epoch];
  let prevGroupAgg: ReturnType<typeof aggregateSitesByGroup> | null = null;
  let prevParentAgg: ReturnType<typeof aggregateSitesByGroup> | null = null;
  if (prevEpoch !== null) {
    const prevSites = collectRawTraitSites(
      trait,
      prevEpoch,
      'world',
      { ...options, worldScope: 'global', includePeriphery: true, granularity },
      0,
    );
    prevGroupAgg = aggregateSitesByGroup(prevSites, granularity);
    prevParentAgg = aggregateSitesByGroup(prevSites, 'parent');
  }

  const rows: TraitGroupBreakdownRow[] = [];
  for (const [group, stats] of curAgg.entries()) {
    let prevMean: number | null = null;
    if (prevEpoch !== null && prevGroupAgg && prevParentAgg) {
      const exactPrev = prevGroupAgg.get(group) ?? prevParentAgg.get(stats.parentGroup);
      if (exactPrev) {
        prevMean = exactPrev.meanFreq;
      } else {
        const lineageKeys =
          (Object.hasOwn(GROUP_PREV_LINEAGES, group) ? GROUP_PREV_LINEAGES[group] : undefined) ??
          (Object.hasOwn(GROUP_PREV_LINEAGES, stats.parentGroup)
            ? GROUP_PREV_LINEAGES[stats.parentGroup]
            : undefined);
        if (lineageKeys) {
          let sum = 0;
          let cnt = 0;
          for (const lk of lineageKeys) {
            const match = prevParentAgg.get(lk) ?? prevGroupAgg.get(lk);
            if (match) {
              sum += match.meanFreq;
              cnt++;
            }
          }
          if (cnt > 0) prevMean = Number(clampFreq(sum / cnt).toFixed(4));
        }
        if (prevMean === null) {
          prevMean = Number(clampFreq(trait.epochRegionPriors[prevEpoch][stats.worldScope]).toFixed(4));
        }
      }
    }

    const delta =
      prevMean !== null ? Number((stats.meanFreq - prevMean).toFixed(4)) : null;

    rows.push({
      group,
      parentGroup: stats.parentGroup,
      worldScope: stats.worldScope,
      meanFreq: stats.meanFreq,
      minFreq: stats.minFreq,
      maxFreq: stats.maxFreq,
      cohortCount: stats.cohortCount,
      sampleCount: stats.sampleCount,
      prevEpoch,
      prevEpochMeanFreq: prevMean,
      deltaFromPrevEpoch: delta,
    });
  }

  rows.sort((a, b) => {
    if (b.meanFreq !== a.meanFreq) return b.meanFreq - a.meanFreq;
    if (b.sampleCount !== a.sampleCount) return b.sampleCount - a.sampleCount;
    return a.group.localeCompare(b.group);
  });

  return {
    traitId: trait.id,
    rsid: trait.rsid,
    gene: trait.gene,
    derivedAllele: trait.derivedAllele,
    title: trait.title,
    epoch,
    prevEpoch,
    worldScope,
    granularity,
    includePeriphery,
    citationIds: trait.citationIds,
    groups: rows,
  };
}
