/**
 * Strict immutable domain types for the standalone pure-TypeScript G25 ancestry engine.
 * Zero React or Next.js dependencies so this package can be extracted verbatim.
 */

export const G25_DIMENSIONS = 25 as const;

export type G25Vector = readonly [
  number, number, number, number, number,
  number, number, number, number, number,
  number, number, number, number, number,
  number, number, number, number, number,
  number, number, number, number, number,
];

export type GranularityMode = 'parent' | 'subgroup';

export type WorldScopeId =
  | 'europe'
  | 'mena'
  | 'south_asia'
  | 'east_asia'
  | 'southeast_asia'
  | 'sub_saharan_africa'
  | 'americas'
  | 'global';

export type ModelPresetId =
  | 'european_iron_age'
  | 'germanic_celtic_contact'
  | 'prehistoric_trb_cw_bb'
  | 'balkan_mediterranean_ia'
  | 'copper_bronze_europe'
  | 'migration_period_europe'
  | 'medieval_europe'
  | 'mena_copper_bronze'
  | 'mena_iron_age'
  | 'mena_migration'
  | 'mena_medieval'
  | 'south_asia_bronze'
  | 'south_asia_iron_age'
  | 'south_asia_migration'
  | 'south_asia_medieval'
  | 'east_asia_bronze'
  | 'east_asia_iron_age'
  | 'east_asia_migration'
  | 'east_asia_medieval'
  | 'southeast_asia_bronze'
  | 'southeast_asia_iron_age'
  | 'southeast_asia_migration'
  | 'southeast_asia_medieval'
  | 'southeast_asia_ancient'
  | 'sub_saharan_africa_bronze'
  | 'sub_saharan_africa_iron_age'
  | 'sub_saharan_africa_migration'
  | 'sub_saharan_africa_medieval'
  | 'sub_saharan_africa_ancient'
  | 'americas_bronze'
  | 'americas_iron_age'
  | 'americas_migration'
  | 'americas_medieval'
  | 'americas_ancient'
  | 'global_macro_ancient';

export type AdcPenalty = 0 | 0.25 | 0.5 | 1 | 2;

export type MapRegionId =
  | 'europe'
  | 'mediterranean'
  | 'mena'
  | 'south_asia'
  | 'east_asia'
  | 'southeast_asia'
  | 'sub_saharan_africa'
  | 'americas'
  | 'world';

export type AlternativeModernEraId = 'modern_1900' | 'modern_2026';

export type ModernParentGroup =
  | 'Germanic'
  | 'Celtic & Insular'
  | 'Romance'
  | 'Vasconic'
  | 'Slavic'
  | 'Baltic'
  | 'Finno-Ugric & Uralic'
  | 'Hellenic & Paleo-Balkan'
  | 'Anatolian & Turkic'
  | 'Caucasian'
  | 'Levantine & Mesopotamian'
  | 'Arabian'
  | 'Iranic & Pamir'
  | 'North African & Egyptian'
  | 'Indo-Aryan & Dardic'
  | 'Dravidian & Peninsular'
  | 'Himalayan & Munda'
  | 'Sinitic'
  | 'Japonic & Koreanic'
  | 'Tibetic & Highland'
  | 'Steppe Mongolic & Turkic'
  | 'Siberian & Arctic'
  | 'Mainland Southeast Asian'
  | 'Austronesian & Island SEA'
  | 'Oceanian & Papuan'
  | 'West African'
  | 'Central & Southern Bantu'
  | 'East African (Cushitic & Nilotic)'
  | 'Southern African Forager'
  | 'Central & East African Forager'
  | 'North American & Arctic'
  | 'Mesoamerican'
  | 'Andean & South American'
  | 'Americas Post-1492 Admixed';

export type ModernSubgroup =
  | 'North Germanic (Scandinavian)'
  | 'Northwest Germanic (North Sea)'
  | 'Continental West Germanic (Central & Alpine)'
  | 'East-Contact Germanic (Elbe-Oder)'
  | 'Gaelic (Irish & Scottish)'
  | 'Brittonic (Welsh, Cornish & Breton)'
  | 'Gallo-Romance (French & Walloon)'
  | 'Ibero-Romance'
  | 'Ibero-Romance & Basque'
  | 'Vasconic (Basque)'
  | 'Italo-Romance & Sardinian'
  | 'Eastern Romance (Romanian & Moldovan)'
  | 'West Slavic'
  | 'East Slavic'
  | 'South Slavic'
  | 'Baltic (Lithuanian & Latvian)'
  | 'Baltic-Finnic & Saami'
  | 'Hungarian (Pannonian)'
  | 'Volga-Uralic'
  | 'Hungarian & Volga-Uralic'
  | 'Hellenic (Greek & Aegean)'
  | 'Albanian'
  | 'Albanian & Eastern Romance'
  | 'Anatolian Turkish'
  | 'Anatolian Turkish & Cypriot' // m60-allow: legacy fallback alias
  | 'Azerbaijani & Caucasian Turkic'
  | 'South Caucasian (Kartvelian & Armenian)'
  | 'North Caucasian'
  | 'Levantine'
  | 'Jewish Diaspora'
  | 'Levantine & Jewish Diaspora' // m60-allow: legacy fallback alias
  | 'Mesopotamian & Assyrian'
  | 'Arabian Peninsula'
  | 'Western Iranic & Kurdish'
  | 'Eastern Iranic & Pamir'
  | 'Egyptian & Coptic'
  | 'Maghrebi & Amazigh (Berber)'
  | 'Northwest Indo-Aryan & Dardic'
  | 'Gangetic & Eastern Indo-Aryan'
  | 'Romani (European Diaspora)'
  | 'Dravidian (South Indian & Sri Lankan)'
  | 'Tibeto-Burman & Austroasiatic South Asia'
  | 'Andamanese (Onge & Jarawa)'
  | 'Northern Sinitic'
  | 'Southern Sinitic'
  | 'Sino-Muslim (Hui & Dungan)'
  | 'Japonic'
  | 'Koreanic'
  | 'Tibetic & Qiangic'
  | 'Mongolic & Tungusic'
  | 'Central Asian Turkic'
  | 'Siberian & Paleo-Siberian'
  | 'Austroasiatic (Mainland SEA)'
  | 'Tai-Kadai (Mainland SEA)'
  | 'Kra-Dai & Hmong-Mien'
  | 'Tibeto-Burman (Mainland SEA)'
  | 'Austronesian (Taiwan & Island SEA)'
  | 'Papuan & Melanesian'
  | 'Australian Aboriginal'
  | 'Polynesian & Micronesian'
  | 'West African (Niger-Congo)'
  | 'Central & East Bantu'
  | 'Southern Bantu'
  | 'Malagasy (Austronesian-Bantu)'
  | 'Horn of Africa (Cushitic & Ethiosemitic)'
  | 'Nilotic & East African Pastoralist'
  | 'Sahelian, Nubian & Sudanese Arab'
  | 'Southern African Khoisan'
  | 'Khoisan & Central Forager'
  | 'Central African Rainforest Forager'
  | 'East African Forager (Hadza & Sandawe)'
  | 'North American & Beringian'
  | 'Mesoamerican & Caribbean'
  | 'Andean'
  | 'Amazonian & Southern Cone'
  | 'Americas Post-1492 Admixed';

export interface DualAffinityMeta {
  readonly parentGroup: string;
  readonly subgroups: readonly string[];
  readonly secondaryAffinity: string;
  readonly note: string;
}

export interface WorldScopeMeta {
  readonly id: WorldScopeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly defaultRegion: MapRegionId;
  readonly defaultPresetId: ModelPresetId;
  readonly presetIds: readonly ModelPresetId[];
  readonly epochPresetIds: Readonly<Partial<Record<Exclude<MapEpoch, 'modern'>, ModelPresetId>>>;
  readonly modernParentOrder: readonly ModernParentGroup[];
  readonly defaultTargetIds: readonly string[];
  readonly description: string;
}

export type MapEpoch = 'modern' | 'medieval' | 'migration' | 'iron_age' | 'copper_bronze';

export interface MapEpochMeta {
  readonly id: MapEpoch;
  readonly label: string;
  readonly approxDate: string;
  readonly defaultPresetId: ModelPresetId | null;
}

export type HaplogroupGranularity = 'macro' | 'subclade' | 'ancestral';

export type MapExploreMode =
  | 'ancestry_pies'
  | 'mix_heatmap'
  | 'haplogroups'
  | 'migration'
  | 'territories';

export type ColorRampId = 'standard' | 'bold' | 'viridis';

export interface CitationRecord {
  readonly id: string;
  readonly authors: string;
  readonly year: number;
  readonly title: string;
  readonly journal: string;
  readonly doi: string;
  readonly url: string;
}

export interface AncientCohort {
  readonly id: string;
  readonly rawKey: string;
  readonly display: string;
  readonly parentGroup: string;
  readonly subgroup: string;
  readonly secondaryAffinity?: string;
  readonly region: string;
  readonly period: string;
  readonly dateRange: string;
  readonly n: number;
  readonly lat: number;
  readonly lon: number;
  readonly citationId: string;
  readonly epoch?: Exclude<MapEpoch, 'modern'>;
  readonly worldScope?: WorldScopeId;
  readonly yHaplogroups: readonly string[];
  readonly ySubcladeShares?: Readonly<Record<string, number>>;
  readonly mtHaplogroups?: readonly string[];
  readonly mtSubcladeShares?: Readonly<Record<string, number>>;
  readonly models: readonly string[];
  readonly coords: G25Vector;
}

export interface ModernPopulation {
  readonly id: string;
  readonly rawKey: string;
  readonly display: string;
  readonly country: string;
  readonly macroGroup: ModernParentGroup;
  readonly subgroup?: ModernSubgroup;
  readonly worldScope?: WorldScopeId;
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly citationId?: string;
  readonly ySubcladeShares?: Readonly<Record<string, number>>;
  readonly mtHaplogroups?: readonly string[];
  readonly mtSubcladeShares?: Readonly<Record<string, number>>;
  readonly coords: G25Vector;
}

export interface ExtendedCorpusStats {
  readonly coreModernCount: number;
  readonly extendedModernCount: number;
  readonly totalModernCount: number;
  readonly coreAncientCount: number;
  readonly extendedAncientCount: number;
  readonly totalAncientCount: number;
  readonly totalCombinedCount: number;
  readonly byEpoch: Readonly<Record<MapEpoch, { readonly core: number; readonly extended: number; readonly total: number }>>;
  readonly totalIndividuals: number;
  readonly rejectedQuality: number;
  readonly rejectedEpoch: number;
  readonly rejectedDedup: number;
  readonly rejectedGeocode: number;
  readonly rejectedOutliers: number;
  readonly citationCoveragePct: number;
  readonly yDnaEnrichedAncientCount?: number;
  readonly yDnaEnrichedModernCount?: number;
  readonly uniqueCitationCount?: number;
}

export type RegionalWorldScopeId = Exclude<WorldScopeId, 'global'>;

export interface RegionShardEpochCounts {
  readonly copper_bronze: number;
  readonly iron_age: number;
  readonly migration: number;
  readonly medieval: number;
  readonly modern: number;
}

export interface RegionShardStats {
  readonly scope: RegionalWorldScopeId;
  readonly modernCount: number;
  readonly ancientCount: number;
  readonly totalCount: number;
  readonly totalIndividuals: number;
  readonly yDnaEnrichedAncientCount: number;
  readonly yDnaEnrichedModernCount?: number;
  readonly mtDnaEnrichedAncientCount?: number;
  readonly mtDnaEnrichedModernCount?: number;
  readonly uniqueCitationCount: number;
  readonly byEpoch: RegionShardEpochCounts;
}

export interface RegionShardData {
  readonly scope: WorldScopeId;
  readonly epoch?: MapEpoch;
  readonly modernPopulations: readonly ModernPopulation[];
  readonly ancientCohorts: readonly AncientCohort[];
  readonly stats: RegionShardStats | ExtendedCorpusStats;
}

export interface RegionShardManifestEntry {
  readonly scope: RegionalWorldScopeId;
  readonly exportSubpath: string;
  readonly epochSubpaths?: Readonly<Record<MapEpoch, string>>;
  readonly sliceSubpaths?: {
    readonly ancient: string;
    readonly modern: string;
  };
  readonly coreModernCount: number;
  readonly shardModernCount: number;
  readonly totalModernCount: number;
  readonly coreAncientCount: number;
  readonly shardAncientCount: number;
  readonly totalAncientCount: number;
  readonly totalCount: number;
  readonly shardIndividuals: number;
  readonly totalIndividuals: number;
  readonly yDnaEnrichedAncientCount: number;
  readonly yDnaEnrichedModernCount?: number;
  readonly byEpoch: RegionShardEpochCounts;
  readonly totalByEpoch: RegionShardEpochCounts;
}

export interface CorpusShardManifest {
  readonly version: string;
  readonly aadrRelease: string;
  readonly regions: Readonly<Record<RegionalWorldScopeId, RegionShardManifestEntry>>;
  readonly totalCoreCount: number;
  readonly totalShardCount: number;
  readonly totalCombinedCount: number;
  readonly totalIndividuals: number;
  readonly totalYDnaEnrichedAncient: number;
  readonly totalYDnaEnrichedModern?: number;
  readonly uniqueCitationCount: number;
}

export interface ModelPreset {
  readonly id: ModelPresetId;
  readonly defaultGhostGroup: string;
  readonly parentOrder: readonly string[];
  readonly subgroupOrder: readonly string[];
}

export interface ParsedSample {
  readonly label: string;
  readonly group: string;
  readonly coords: G25Vector;
  readonly norm: number;
  readonly looksUnscaled: boolean;
}

export interface ParseError {
  readonly line: number;
  readonly code: 'invalid_number' | 'wrong_dimension' | 'non_finite' | 'empty';
  readonly token?: string;
  readonly count?: number;
}

export interface ParseResult {
  readonly samples: readonly ParsedSample[];
  readonly errors: readonly ParseError[];
  readonly unscaledWarning: boolean;
}

export interface SourceSample {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly coords: G25Vector;
  readonly cohort?: AncientCohort;
  /** Optional WGS84 centroid latitude (degrees) for smooth universal geodesic dispersion regularization. */
  readonly lat?: number;
  /** Optional WGS84 centroid longitude (degrees) for smooth universal geodesic dispersion regularization. */
  readonly lon?: number;
  /** Optional total contributing individual sample count for Empirical Bayes hierarchical pooling. */
  readonly sampleCount?: number;
}

export interface GroupShare {
  readonly group: string;
  readonly share: number;
  readonly sampleCount: number;
}

export interface GroupCatalogEntry {
  readonly group: string;
  readonly parentGroup: string;
  readonly cohortCount: number;
  readonly sampleCount: number;
}

export interface CustomPresetSourcesResult {
  readonly sources: readonly SourceSample[];
  readonly groupOrder: readonly string[];
  readonly activeGroups: readonly string[];
  readonly removedGroups: readonly string[];
  readonly addedGroups: readonly string[];
}

export interface GroupShareDelta {
  readonly group: string;
  readonly baselineShare: number;
  readonly customShare: number;
  readonly deltaShare: number;
  readonly status: 'unchanged' | 'changed' | 'added' | 'removed';
}

export interface AdmixtureDiffResult {
  readonly distanceDelta: number;
  readonly deltas: readonly GroupShareDelta[];
}

export interface AdmixtureFitResult {
  readonly targetLabel: string;
  readonly distance: number;
  readonly adcPenalty: AdcPenalty;
  readonly shares: readonly GroupShare[];
  readonly sampleWeights: readonly { readonly sample: SourceSample; readonly weight: number }[];
  readonly fittedCoords: G25Vector;
}

export interface GhostProfileResult {
  readonly ok: true;
  readonly subtractedGroup: string;
  readonly subtractedShare: number;
  readonly ghostLabel: string;
  readonly ghostCoords: G25Vector;
  readonly ghostFit: AdmixtureFitResult;
}

export interface GhostProfileError {
  readonly ok: false;
  readonly reason: 'group_missing' | 'no_remaining_sources' | 'share_too_small' | 'share_too_large';
  readonly share: number;
}

export type GhostOutcome = GhostProfileResult | GhostProfileError;

export interface ReferenceEntry {
  readonly id: string;
  readonly rawKey: string;
  readonly display: string;
  readonly country: string;
  readonly period: string;
  readonly dateRange: string;
  readonly kind: 'modern' | 'ancient';
  readonly groupLabel: string;
  readonly citationId?: string;
  readonly yHaplogroups?: readonly string[];
  readonly n?: number;
  readonly coords: G25Vector;
}

export interface DistanceMatch {
  readonly entry: ReferenceEntry;
  readonly distance: number;
}

export interface PcaModel {
  readonly mean: readonly number[];
  readonly components: readonly (readonly number[])[]; // 4 x 25 orthonormal eigenvectors
  readonly variancePct: readonly [number, number, number, number];
}

export interface PcaPoint {
  readonly id: string;
  readonly label: string;
  readonly subtitle: string;
  readonly group: string;
  readonly kind: 'modern' | 'ancient' | 'centroid' | 'user';
  readonly citationId?: string;
  readonly yHaplogroups?: readonly string[];
  readonly projected: readonly [number, number, number, number];
}

export interface GeoBounds {
  readonly minLon: number;
  readonly maxLon: number;
  readonly minLat: number;
  readonly maxLat: number;
}

export interface CoLocatedSibling {
  readonly id: string;
  readonly display: string;
  readonly value: number;
}

export interface KrigingAnchor {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly distance: number;
  readonly rawKey: string;
  readonly coords: G25Vector;
  readonly n?: number;
  readonly group?: string;
  readonly parentGroup?: string;
  readonly subgroup?: string;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly yHaplogroups?: readonly string[];
  readonly isClusterWinner?: boolean;
  readonly clusterRank?: number;
  readonly coLocatedSiblings?: readonly CoLocatedSibling[];
}

export interface ContourSegment {
  readonly level: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export type PopulationLayerId =
  | 'regional'
  | 'jewish-europe'
  | 'romani-europe'
  | 'anatolian-greek'
  | 'trans-atlantic-diaspora';

export type PopulationLayerRenderMode = 'kriging' | 'network-pins';

export interface PopulationLayerAvailability {
  readonly id: PopulationLayerId;
  readonly label: string;
  readonly shortLabel: string;
  readonly group: 'regional' | 'trans-regional';
  readonly description: string;
  readonly sampleCount: number;
  readonly renderMode: PopulationLayerRenderMode;
}

export interface KrigingGridResult {
  readonly region: MapRegionId;
  readonly epoch?: MapEpoch;
  readonly populationLayer?: PopulationLayerId;
  readonly renderMode?: PopulationLayerRenderMode;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly values: Float32Array;
  readonly landMask: Uint8Array;
  readonly minDist: number;
  readonly maxDist: number;
  readonly anchors: readonly KrigingAnchor[];
  readonly contours: readonly ContourSegment[];
  readonly contourStep: number;
  readonly elapsedMs: number;
  readonly krigingVariance?: Float32Array;
  readonly normalizedUncertainty?: Float32Array;
  readonly nearestAnchorKm?: Float32Array;
  readonly confidenceMask?: Float32Array;
}

export interface HaplogroupKeyEntry {
  readonly id: string;
  readonly label: string;
  readonly macroGroup: string;
  readonly isMacro: boolean;
  readonly synonyms: readonly string[];
  readonly associatedLabel: string;
  readonly geographicPeak: string;
  readonly horizon: string;
  readonly color: string;
  readonly ink: string;
  readonly explanation: string;
  readonly citationIds: readonly string[];
}

export interface GroupMixEntry {
  readonly group: string;
  readonly weight: number;
}

export interface CompositeVectorResult {
  readonly coords: G25Vector;
  readonly normalizedWeights: readonly GroupMixEntry[];
  readonly label: string;
}

export interface MapPieSlice {
  readonly key: string;
  readonly share: number;
}

export interface MapAncestryPiePoint {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly rawKey: string;
  readonly coords: G25Vector;
  readonly n?: number;
  readonly groupLabel: string;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly yHaplogroups?: readonly string[];
  readonly distance: number;
  readonly slices: readonly MapPieSlice[];
  readonly appliedPins?: readonly {
    readonly group: string;
    readonly minShare: number;
    readonly rationale: string;
    readonly citation?: string;
    readonly doi?: string;
  }[];
  readonly isMultiOrigin?: boolean;
  readonly pluralityShare?: number;
}

export interface HaplogroupMapPoint {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly groupLabel: string;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly slices: readonly MapPieSlice[];
  readonly dominantClade: string;
  readonly dominantShare: number;
  readonly isClusterWinner?: boolean;
  readonly clusterRank?: number;
  readonly coLocatedSiblings?: readonly CoLocatedSibling[];
}

export interface HaplogroupKrigingResult {
  readonly cladeId: string;
  readonly cladeIds: readonly string[];
  readonly epoch: MapEpoch;
  readonly granularity: HaplogroupGranularity;
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly values: Float32Array;
  readonly landMask: Uint8Array;
  readonly minFreq: number;
  readonly maxFreq: number;
  readonly points: readonly HaplogroupMapPoint[];
  readonly contours: readonly ContourSegment[];
  readonly contourStep: number;
  readonly elapsedMs: number;
}

/** Uniparental lineage domain selector for 1-for-1 Y-DNA / mtDNA mirror modes. */
export type UniparentalLineageDomain = 'ydna' | 'mtdna';

/** Target specification for first-derivative temporal migration flow analysis (t1 -> t2). */
export type MigrationFlowTarget =
  | {
      readonly kind: 'ancestry';
      readonly sourceBasis: MapEpoch;
      readonly group: string;
      readonly granularity?: GranularityMode;
      readonly adcPenalty?: AdcPenalty;
    }
  | {
      readonly kind: 'ydna';
      readonly cladeIds: readonly string[];
      readonly granularity: HaplogroupGranularity;
    }
  | {
      readonly kind: 'mtdna';
      readonly cladeIds: readonly string[];
      readonly granularity: HaplogroupGranularity;
    };

export interface MigrationVector {
  readonly id: string;
  readonly fromLabel: string;
  readonly fromLon: number;
  readonly fromLat: number;
  readonly fromShare: number;
  readonly toLabel: string;
  readonly toLon: number;
  readonly toLat: number;
  readonly toShare: number;
  readonly deltaShare: number;
  readonly ctrlLon: number;
  readonly ctrlLat: number;
  readonly magnitude: number;
}

export interface MigrationFlowResult {
  readonly fromEpoch: MapEpoch;
  readonly toEpoch: MapEpoch;
  readonly targetLabel: string;
  readonly targetColor: string;
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly fromValues: Float32Array;
  readonly toValues: Float32Array;
  readonly deltaValues: Float32Array;
  readonly landMask: Uint8Array;
  readonly minDelta: number;
  readonly maxDelta: number;
  readonly maxAbsDelta: number;
  readonly vectors: readonly MigrationVector[];
  readonly sourceCores: readonly { readonly label: string; readonly lon: number; readonly lat: number; readonly share: number }[];
  readonly elapsedMs: number;
}

export type GedmatchCalculatorId = 'eurogenes_k13' | 'eurogenes_k15' | 'eurogenes_k36';

export interface GedmatchParseResult {
  readonly ok: true;
  readonly calculator: GedmatchCalculatorId;
  readonly kitNumber: string;
  readonly label: string;
  readonly rawSum: number;
  readonly components: Readonly<Record<string, number>>;
  readonly orderedValues: readonly number[];
}

export interface GedmatchParseError {
  readonly ok: false;
  readonly reason: 'empty' | 'unrecognized_format' | 'invalid_sum' | 'input_too_large';
  readonly detail: string;
}

export type GedmatchParseOutcome = GedmatchParseResult | GedmatchParseError;

export interface GedmatchG25SimulationResult {
  readonly calculator: GedmatchCalculatorId;
  readonly kitNumber: string;
  readonly label: string;
  readonly isSimulatedG25: true;
  readonly coords: G25Vector;
  readonly g25Line: string;
  readonly topComponents: readonly { readonly name: string; readonly pct: number }[];
  readonly disclaimer: string;
}

export type RawGenomeVendor = '23andme' | 'ancestrydna' | 'myheritage_ftdna' | 'wgs_vcf' | 'generic_tsv' | 'unknown';

export interface ParsedRawGenome {
  readonly vendor: RawGenomeVendor;
  readonly totalLines: number;
  readonly parsedSnps: number;
  readonly calledSnps: number;
  readonly noCallSnps: number;
  readonly hasYChromosome: boolean;
  readonly hasMtDna: boolean;
  readonly truncated: boolean;
  readonly panelGenotypes: Readonly<Record<string, string>>;
}

export type ContinentalAncestryId = 'EUR_NFE' | 'EUR_FIN' | 'AFR' | 'EAS' | 'SAS' | 'AMR';

export interface PaintedChromosomeSegment {
  readonly startBp: number;
  readonly endBp: number;
  readonly ancestry: ContinentalAncestryId;
  readonly confidence: number;
  readonly markerCount: number;
}

export interface PaintedChromosome {
  readonly chrom: number;
  readonly lengthBp: number;
  readonly centromereBp: number;
  readonly markerCount: number;
  readonly segments: readonly PaintedChromosomeSegment[];
}

export interface ChromosomePaintingResult {
  readonly matchedAimCount: number;
  readonly totalPanelAims: number;
  readonly genomeWideShares: readonly { readonly ancestry: ContinentalAncestryId; readonly label: string; readonly color: string; readonly share: number }[];
  readonly chromosomes: readonly PaintedChromosome[];
  readonly methodologyNote: string;
}

export interface YdnaSnpEvidence {
  readonly rsid: string;
  readonly snpName: string;
  readonly cladeId: string;
  readonly genotype: string;
  readonly derivedAllele: string;
  readonly status: 'derived' | 'ancestral' | 'ambiguous';
}

export interface GenomeYdnaScanResult {
  readonly detected: boolean;
  readonly deepestCladeId: string | null;
  readonly deepestCladeLabel: string | null;
  readonly matchedMarkers: number;
  readonly derivedMarkers: number;
  readonly evidence: readonly YdnaSnpEvidence[];
  readonly note: string;
}

export type TraitCategoryId = 'physical' | 'nutrition_fitness' | 'sleep_neuro' | 'pharmacogenomics' | 'health_awareness';

export interface TraitMarkerDefinition {
  readonly rsid: string;
  readonly gene: string;
  readonly chrom: string;
  readonly posHg19: number;
  readonly ref: string;
  readonly alt: string;
  readonly category: TraitCategoryId;
  readonly title: string;
  readonly effectAllele: string;
  readonly genotypes: Readonly<Record<string, { readonly label: string; readonly summary: string; readonly impact: 'typical' | 'notable' | 'elevated' }>>;
  readonly citationId: string;
  readonly sourceDatabase: string;
}

export interface TraitCallResult {
  readonly rsid: string;
  readonly gene: string;
  readonly chrom: string;
  readonly category: TraitCategoryId;
  readonly title: string;
  readonly genotype: string;
  readonly label: string;
  readonly summary: string;
  readonly impact: 'typical' | 'notable' | 'elevated';
  readonly citationId: string;
  readonly sourceDatabase: string;
  readonly ncbiUrl: string;
  readonly snpediaUrl: string;
}

export interface FullGenomeAnalysisResult {
  readonly qc: Omit<ParsedRawGenome, 'panelGenotypes'>;
  readonly painting: ChromosomePaintingResult;
  readonly ydna: GenomeYdnaScanResult;
  readonly traits: readonly TraitCallResult[];
  readonly totalCatalogTraits: number;
  readonly privacyDisclaimer: string;
  readonly medicalDisclaimer: string;
  readonly elapsedMs: number;
}

export type HistoricalFigureProvenanceTier =
  | 'direct_adna'
  | 'verified_close_kin'
  | 'simulated_known_ancestry';

/** Verified peer-reviewed ancient-DNA historical figure, close-kin anchor, or explicitly badged simulated profile. */
export interface HistoricalFigure {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly era: string;
  readonly dateRange: string;
  readonly region: string;
  readonly sampleCode: string;
  readonly yHaplogroup: string;
  readonly mtDna: string;
  readonly bio: string;
  readonly citationId: string;
  readonly coords: G25Vector;
  readonly provenanceTier?: HistoricalFigureProvenanceTier;
  readonly provenanceBadge?: string;
  readonly isSimulated?: boolean;
  readonly simulationBasis?: string;
  readonly category?: string;
  readonly worldScope?: WorldScopeId;
}

export interface PeopleGroupSiteRef {
  readonly id: string;
  readonly display: string;
  readonly lon: number;
  readonly lat: number;
  readonly n: number;
  readonly dateRange: string;
}

export interface PeopleGroupTerritoryEntry {
  readonly index: number;
  readonly key: string;
  readonly label: string;
  readonly color: string;
  readonly ink: string;
  readonly siteCount: number;
  readonly totalN: number;
  readonly centroidLon: number;
  readonly centroidLat: number;
  readonly cellCount: number;
  readonly sites: readonly PeopleGroupSiteRef[];
}

export interface PeopleGroupBoundarySegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly groupA: number;
  readonly groupB: number;
}

export interface PeopleGroupTerritoryGrid {
  readonly epoch: MapEpoch;
  readonly granularity: GranularityMode;
  readonly region: MapRegionId;
  readonly populationLayer?: PopulationLayerId;
  readonly renderMode?: PopulationLayerRenderMode;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  /** Index into `groups` for each grid cell, or -1 for ocean / unsampled territory. */
  readonly groupIndexGrid: Int16Array;
  /** Normalized dominance confidence in [0, 1] for shading intensity and soft frontiers. */
  readonly confidenceGrid: Float32Array;
  /** Continuous normalized [0, 1] per-group kernel share grids aligned with `groups` for smooth bilinear upsampling. */
  readonly channelGrids?: readonly Float32Array[];
  readonly landMask: Uint8Array;
  readonly groups: readonly PeopleGroupTerritoryEntry[];
  readonly boundaries: readonly PeopleGroupBoundarySegment[];
  readonly methodologyNote: string;
  readonly elapsedMs: number;
}
