import type {
  AdcPenalty,
  AncientCohort,
  GeoBounds,
  G25Vector,
  MapEpoch,
  MapRegionId,
  ModernPopulation,
  RegionalWorldScopeId,
  SourceSample,
} from './types.js';
import { G25_DIMENSIONS } from './types.js';
import { G25_CITATIONS } from './citations.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import { getAadrAncientMtDnaSites, getCoreModernMtDnaProfile } from './mtdnaBaselinesRegistry.js';
import { normalizeMtDnaMacroClade } from './mtdna.js';
import { getNaturalMapOverlays, type GeoCoord } from './naturalOverlays.js';
import {
  decodePrehistoricAtlasPayload,
  formatPrehistoricDateSpan,
  PREHISTORIC_ATLAS_MAX_INFLATED_BYTES,
  PREHISTORIC_PAYLOAD_MAGIC,
  PREHISTORIC_SLICE_IDS,
  type PrehistoricCohort,
  type PrehistoricSliceId,
} from './prehistoricAtlasDecode.js';
import {
  cohortMatchesEpoch,
  euclideanDistance,
  prepareCentroidSimplex,
  solveCentroidSimplex,
} from './solver.js';
import {
  barrierMasksCross,
  crossesBiogeographicBarrier,
  encodeBiogeographicBarrierMask,
  getCachedBaseLandMask,
  getUnsettledIslandBoxesForEpoch,
  isPreSettlementUninhabitedIsland,
  MAP_REGION_BOUNDS,
  resolveValidatedGridSize,
  wrapLonDelta,
  type SettlementEpochId,
} from './worldGeo.js';
import { inferAncientWorldScope, inferModernWorldScope } from './worldScopes.js';

export {
  decodePrehistoricAtlasPayload,
  PREHISTORIC_ATLAS_MAX_INFLATED_BYTES,
  PREHISTORIC_PAYLOAD_MAGIC,
  PREHISTORIC_SLICE_IDS,
  type PrehistoricCohort,
  type PrehistoricSliceId,
};

/** Full ten-stage chronological timeline connecting prehistoric slices through modern populations. */
export const ATLAS_TIMELINE_SLICE_IDS = [
  'S1_early_neolithic',
  'S1b_middle_neolithic',
  'S2_late_neolithic_copper',
  'S3_early_bronze',
  'S4_middle_bronze',
  'S5_late_bronze',
  'iron_age',
  'migration',
  'medieval',
  'modern',
] as const;

export type AtlasTimelineSliceId = PrehistoricSliceId | MapEpoch;

/** Viewport regions supported by the empirical prehistoric atlas (including panoramic Eurasia). */
export type PrehistoricAtlasRegionId = MapRegionId | 'eurasia';

/** Panoramic Eurasian bounding box spanning Atlantic Europe through the Altai and Indus corridors. */
export const EURASIA_ATLAS_BOUNDS: GeoBounds = {
  minLon: -15,
  maxLon: 92,
  minLat: 22,
  maxLat: 68,
};

/** Per-cell empirical support classification codes for `computeEmpiricalSupportMask`. */
export const SUPPORT_VOID_OCEAN = 0 as const;
export const SUPPORT_VOID_SUPPORTED = 1 as const;
export const SUPPORT_VOID_UNSAMPLED = 2 as const;
export const SUPPORT_VOID_UNINHABITED_ISLAND = 3 as const;
export const SUPPORT_VOID_CREMATION_DIP = 4 as const;

export type SupportVoidState = 0 | 1 | 2 | 3 | 4;

export interface PrehistoricSliceMeta {
  readonly id: PrehistoricSliceId;
  readonly shortCode: string;
  readonly label: string;
  readonly dateRangeLabel: string;
  readonly startYearCe: number;
  readonly endYearCe: number;
  readonly startBp: number;
  readonly endBp: number;
  readonly summary: string;
}

export const PREHISTORIC_SLICE_META: Readonly<Record<PrehistoricSliceId, PrehistoricSliceMeta>> = {
  S1_early_neolithic: {
    id: 'S1_early_neolithic',
    shortCode: 'S1',
    label: 'Early Neolithic',
    dateRangeLabel: '5500 to 4500 BCE',
    startYearCe: -5500,
    endYearCe: -4500,
    startBp: 7450,
    endBp: 6450,
    summary:
      'LBK, Starcevo-Koros-Vinca, and Cardium farmer expansions meeting Ertebolle, Narva, and Dnieper-Donets foragers.',
  },
  S1b_middle_neolithic: {
    id: 'S1b_middle_neolithic',
    shortCode: 'S1b',
    label: 'Middle Neolithic / Early Copper',
    dateRangeLabel: '4500 to 3500 BCE',
    startYearCe: -4500,
    endYearCe: -3500,
    startBp: 6450,
    endBp: 5450,
    summary:
      'Varna and Gumelnita metallurgy, Sredni Stog steppe pastoralists, Atlantic Megalithic monuments, Lengyel, and Michelsberg.',
  },
  S2_late_neolithic_copper: {
    id: 'S2_late_neolithic_copper',
    shortCode: 'S2',
    label: 'Late Neolithic / Copper Age',
    dateRangeLabel: '3500 to 2800 BCE',
    startYearCe: -3500,
    endYearCe: -2800,
    startBp: 5450,
    endBp: 4750,
    summary:
      'Yamnaya steppe formation (R1b-Z2103), Funnelbeaker TRB and Atlantic Megalithic (I2a1), Chalcolithic Iberia, Maykop, and Proto-BMAC.',
  },
  S3_early_bronze: {
    id: 'S3_early_bronze',
    shortCode: 'S3',
    label: 'Early Bronze Age',
    dateRangeLabel: '2800 to 2000 BCE',
    startYearCe: -2800,
    endYearCe: -2000,
    startBp: 4750,
    endBp: 3950,
    summary:
      'Corded Ware (R1a-M417 and R1b-L51), Bell Beaker (R1b-U152 and R1b-L21), Early Unetice, Fatyanovo, Afanasievo, Minoan Aegean, and BMAC.',
  },
  S4_middle_bronze: {
    id: 'S4_middle_bronze',
    shortCode: 'S4',
    label: 'Middle Bronze Age',
    dateRangeLabel: '2000 to 1500 BCE',
    startYearCe: -2000,
    endYearCe: -1500,
    startBp: 3950,
    endBp: 3450,
    summary:
      'Sintashta and Andronovo chariot horizons (R1a-Z93), Iberian Argaric (R1b-DF27 and L51), Nordic Bronze Age (I1-M253), Tumulus, and Hittite Anatolia.',
  },
  S5_late_bronze: {
    id: 'S5_late_bronze',
    shortCode: 'S5',
    label: 'Late Bronze Age',
    dateRangeLabel: '1500 to 1000 BCE',
    startYearCe: -1500,
    endYearCe: -1000,
    startBp: 3450,
    endBp: 2950,
    summary:
      'Urnfield, Lusatian, Mycenaean Aegean, Lchashen-Metsamor Armenia (I2a2 and R1b-Z2103), Swat Gandhara Grave, Late Shang, and Deer Stone-Khirigsuur.',
  },
};

export interface PrehistoricAtlasManifest {
  readonly version: string;
  readonly exportSubpath: './prehistoric-atlas-shard';
  readonly sliceIds: readonly PrehistoricSliceId[];
  readonly cohortCount: number;
  readonly totalIndividuals: number;
  readonly yCalledIndividuals: number;
  readonly mtCalledIndividuals: number;
  readonly uniqueCitationCount: number;
  readonly bySlice: Readonly<Record<PrehistoricSliceId, {
    readonly cohorts: number;
    readonly individuals: number;
    readonly yCalled: number;
    readonly mtCalled: number;
    readonly horizons: number;
  }>>;
}

/** Lightweight zero-vector manifest for inspecting prehistoric atlas coverage prior to lazy shard load. */
export const PREHISTORIC_ATLAS_MANIFEST: PrehistoricAtlasManifest = {
  version: '1.15.1',
  exportSubpath: './prehistoric-atlas-shard',
  sliceIds: PREHISTORIC_SLICE_IDS,
  cohortCount: 1326,
  totalIndividuals: 4199,
  yCalledIndividuals: 2201,
  mtCalledIndividuals: 3790,
  uniqueCitationCount: 155,
  bySlice: {
    S1_early_neolithic: { cohorts: 168, individuals: 710, yCalled: 360, mtCalled: 658, horizons: 13 },
    S1b_middle_neolithic: { cohorts: 186, individuals: 645, yCalled: 334, mtCalled: 612, horizons: 14 },
    S2_late_neolithic_copper: { cohorts: 222, individuals: 624, yCalled: 349, mtCalled: 581, horizons: 17 },
    S3_early_bronze: { cohorts: 346, individuals: 945, yCalled: 536, mtCalled: 836, horizons: 19 },
    S4_middle_bronze: { cohorts: 214, individuals: 700, yCalled: 329, mtCalled: 596, horizons: 19 },
    S5_late_bronze: { cohorts: 190, individuals: 575, yCalled: 293, mtCalled: 507, horizons: 18 },
  },
} as const;

export interface PrehistoricAtlasShardData {
  readonly cohorts: readonly PrehistoricCohort[];
  readonly stats: {
    readonly version: string;
    readonly cohortCount: number;
    readonly totalIndividuals: number;
    readonly yCalledIndividuals: number;
    readonly mtCalledIndividuals: number;
    readonly uniqueCitationCount: number;
    readonly inflatedBytes: number;
    readonly bySlice: PrehistoricAtlasManifest['bySlice'];
  };
}

export interface EmpiricalSupportSite {
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly weight?: number;
}

export interface EmpiricalSupportMaskOptions {
  readonly cols?: number;
  readonly rows?: number;
  readonly sigmaKm?: number;
  readonly minSupport?: number;
  readonly featherTop?: number;
  readonly declusterDeg?: number;
  readonly enableBarrierImpedance?: boolean;
  readonly enableAridityDampening?: boolean;
}

export interface EmpiricalSupportPointEvaluation {
  readonly lon: number;
  readonly lat: number;
  readonly supportScore: number;
  readonly nearestSampleKm: number;
  readonly effectiveN: number;
  readonly voidState: SupportVoidState;
  readonly alphaSupport: number;
}

export interface EmpiricalSupportMaskResult {
  readonly region: PrehistoricAtlasRegionId | 'custom';
  readonly slice: SettlementEpochId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly sigmaKm: number;
  readonly minSupport: number;
  readonly featherTop: number;
  readonly supportScore: Float32Array;
  readonly nearestSampleKm: Float32Array;
  readonly effectiveN: Float32Array;
  readonly voidState: Uint8Array;
  readonly alphaSupport: Float32Array;
  readonly siteCount: number;
  readonly declusteredAnchorCount: number;
  readonly supportedLandCells: number;
  readonly unsampledVoidCells: number;
  readonly uninhabitedIslandCells: number;
  readonly cremationDipCells: number;
  readonly supportedLandFraction: number;
  readonly computeMs: number;
}

export interface ObservedCladeStat {
  readonly cladeId: string;
  readonly label: string;
  readonly count: number;
  readonly share: number;
  readonly tier: 'primary' | 'minor' | 'trace';
  readonly color: string;
  readonly ink: string;
}

export interface EmpiricalHorizonRow {
  readonly horizonId: string;
  readonly horizonLabel: string;
  readonly territoryColor: string;
  readonly worldScopes: readonly RegionalWorldScopeId[];
  readonly cohortCount: number;
  readonly totalIndividuals: number;
  readonly centroidLat: number;
  readonly centroidLon: number;
  readonly g25Centroid: G25Vector;
  readonly dateMeanYearCe: number;
  readonly dateIqrYearCe: readonly [p25: number, p75: number];
  readonly dateSpanLabel: string;
  readonly yCalledCount: number;
  readonly mtCalledCount: number;
  readonly ySubcladeStats: readonly ObservedCladeStat[];
  readonly yMacroStats: readonly ObservedCladeStat[];
  readonly yPrimary: readonly ObservedCladeStat[];
  readonly yMinor: readonly ObservedCladeStat[];
  readonly mtSubcladeStats: readonly ObservedCladeStat[];
  readonly mtMacroStats: readonly ObservedCladeStat[];
  readonly mtPrimary: readonly ObservedCladeStat[];
  readonly mtMinor: readonly ObservedCladeStat[];
  readonly lowConfidenceY: boolean;
  readonly lowConfidenceMt: boolean;
  readonly primaryCitationIds: readonly string[];
  readonly primaryDois: readonly string[];
}

export interface EmpiricalHorizonTableOptions {
  readonly region?: PrehistoricAtlasRegionId | GeoBounds;
  readonly worldScope?: RegionalWorldScopeId;
  readonly minIndividuals?: number;
}

export interface EmpiricalHorizonTableResult {
  readonly slice: PrehistoricSliceId;
  readonly sliceMeta: PrehistoricSliceMeta;
  readonly region: PrehistoricAtlasRegionId | 'custom';
  readonly rows: readonly EmpiricalHorizonRow[];
  readonly sliceTotalCohorts: number;
  readonly sliceTotalIndividuals: number;
  readonly sliceTotalY: number;
  readonly sliceTotalMt: number;
  readonly uniqueCitationIds: readonly string[];
  readonly uniqueDois: readonly string[];
}

export interface PrehistoricContactGridOptions extends EmpiricalSupportMaskOptions {
  readonly adcPenalty?: AdcPenalty;
  readonly minHorizonIndividuals?: number;
  readonly contactMinSecondaryShare?: number;
  readonly contactMaxSecondaryShare?: number;
}

export interface PrehistoricContactGridResult {
  readonly slice: PrehistoricSliceId;
  readonly region: PrehistoricAtlasRegionId | 'custom';
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly supportMask: EmpiricalSupportMaskResult;
  readonly horizons: readonly EmpiricalHorizonRow[];
  readonly primaryHorizonIdx: Int16Array;
  readonly secondaryHorizonIdx: Int16Array;
  readonly secondaryWeight: Uint8Array;
  readonly contactCellCount: number;
  readonly pureCoreCellCount: number;
  readonly computeMs: number;
}

export type LineageVectorKind = 'pulse_migration' | 'continuity';
export type SexBiasDirection =
  | 'male_biased'
  | 'balanced'
  | 'female_biased'
  | 'insufficient_uniparental';

export interface LineageVector {
  readonly id: string;
  readonly fromSlice: AtlasTimelineSliceId;
  readonly toSlice: AtlasTimelineSliceId;
  readonly kind: LineageVectorKind;
  readonly sourceHorizonId: string;
  readonly sourceHorizonLabel: string;
  readonly targetHorizonId: string;
  readonly targetHorizonLabel: string;
  readonly sourceCoords: readonly [lon: number, lat: number];
  readonly targetCoords: readonly [lon: number, lat: number];
  readonly controlPoint: readonly [lon: number, lat: number];
  readonly splinePoints: readonly (readonly [lon: number, lat: number])[];
  readonly distanceKm: number;
  readonly admixtureShare: number;
  readonly autosomalDistance: number;
  readonly yTurnover: number;
  readonly mtTurnover: number;
  readonly sexBiasRatio: number | null;
  readonly sexBiasDirection: SexBiasDirection;
  readonly dominantYClade: string | null;
  readonly yCladeFromShare: number;
  readonly yCladeToShare: number;
  readonly yShiftPValue: number | null;
  readonly sourceSampleCount: number;
  readonly targetSampleCount: number;
  readonly supportingSampleCount: number;
  readonly confidenceScore: number;
  readonly citationIds: readonly string[];
  readonly citationDois: readonly string[];
}

export interface ComputeLineageVectorsOptions {
  readonly fromSlice: AtlasTimelineSliceId;
  readonly toSlice: AtlasTimelineSliceId;
  readonly prehistoricCohorts?: readonly PrehistoricCohort[];
  readonly ancientCohorts?: readonly AncientCohort[];
  readonly modernPopulations?: readonly ModernPopulation[];
  readonly region?: PrehistoricAtlasRegionId | GeoBounds;
  readonly minAdmixtureShare?: number;
  readonly maxVectors?: number;
  readonly includeContinuity?: boolean;
  readonly adcPenalty?: AdcPenalty;
}

export interface LineageTransitionResult {
  readonly fromSlice: AtlasTimelineSliceId;
  readonly toSlice: AtlasTimelineSliceId;
  readonly region: PrehistoricAtlasRegionId | 'custom';
  readonly sourceClusterCount: number;
  readonly targetClusterCount: number;
  readonly vectors: readonly LineageVector[];
  readonly pulseCount: number;
  readonly continuityCount: number;
  readonly uniqueDois: readonly string[];
  readonly computeMs: number;
}

// ============================================================================
// Internal Utilities
// ============================================================================

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

export function isPrehistoricSliceId(value: string): value is PrehistoricSliceId {
  return (PREHISTORIC_SLICE_IDS as readonly string[]).includes(value);
}

/** Resolve region bounds and canonical MapRegionId for barrier/land-mask lookups. */
export function resolvePrehistoricRegionBounds(
  regionOrBounds: PrehistoricAtlasRegionId | GeoBounds,
): {
  readonly regionName: PrehistoricAtlasRegionId | 'custom';
  readonly mapRegion: MapRegionId;
  readonly bounds: GeoBounds;
} {
  if (typeof regionOrBounds === 'string') {
    if (regionOrBounds === 'eurasia') {
      return { regionName: 'eurasia', mapRegion: 'world', bounds: EURASIA_ATLAS_BOUNDS };
    }
    if (!Object.hasOwn(MAP_REGION_BOUNDS, regionOrBounds)) {
      throw new RangeError(`Unknown prehistoric atlas region: "${String(regionOrBounds)}"`);
    }
    return {
      regionName: regionOrBounds,
      mapRegion: regionOrBounds,
      bounds: MAP_REGION_BOUNDS[regionOrBounds],
    };
  }
  if (regionOrBounds === null || typeof regionOrBounds !== 'object') {
    throw new RangeError('Invalid region or GeoBounds supplied to prehistoric atlas');
  }
  const { minLon, maxLon, minLat, maxLat } = regionOrBounds;
  if (
    !Number.isFinite(minLon) ||
    !Number.isFinite(maxLon) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLat) ||
    minLon < -180 ||
    maxLon > 180 ||
    minLat < -90 ||
    maxLat > 90 ||
    maxLon <= minLon ||
    maxLat <= minLat
  ) {
    throw new RangeError('Invalid custom GeoBounds supplied to prehistoric atlas');
  }
  return { regionName: 'custom', mapRegion: 'world', bounds: regionOrBounds };
}

function pointInBounds(lon: number, lat: number, bounds: GeoBounds): boolean {
  return lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat;
}

// ============================================================================
// Lazy Shard Loader (Zero Eager Payload on Root Barrel)
// ============================================================================

let cachedShardPromise: Promise<PrehistoricAtlasShardData> | null = null;

/**
 * Lazily load and decode the prehistoric raw-DEFLATE shard via dynamic ESM import.
 * Transient load failures clear the cached promise so subsequent callers can retry.
 */
export async function loadPrehistoricAtlasShard(): Promise<PrehistoricAtlasShardData> {
  if (cachedShardPromise === null) {
    cachedShardPromise = import('./prehistoricAtlasShard.js')
      .then(mod => ({
        cohorts: mod.getPrehistoricAtlasCohorts(),
        stats: mod.PREHISTORIC_ATLAS_SHARD_STATS,
      }))
      .catch((err: unknown) => {
        cachedShardPromise = null;
        throw err;
      });
  }
  return cachedShardPromise;
}

export function filterPrehistoricCohorts(
  cohorts: readonly PrehistoricCohort[],
  options: {
    readonly slice?: PrehistoricSliceId;
    readonly worldScope?: RegionalWorldScopeId;
    readonly region?: PrehistoricAtlasRegionId | GeoBounds;
    readonly horizonId?: string;
  } = {},
): readonly PrehistoricCohort[] {
  const bounds = options.region ? resolvePrehistoricRegionBounds(options.region).bounds : null;
  const out: PrehistoricCohort[] = [];
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    if (options.slice && c.slice !== options.slice) continue;
    if (options.worldScope && c.worldScope !== options.worldScope) continue;
    if (options.horizonId && c.horizonId !== options.horizonId) continue;
    if (bounds && !pointInBounds(c.lon, c.lat, bounds)) continue;
    out.push(c);
  }
  return out;
}

// ============================================================================
// Deliverable 2: Support-Radius Empirical Void Masking
// ============================================================================

interface BarrierRidge {
  readonly id: string;
  readonly impedanceKm: number;
  readonly minLon: number;
  readonly maxLon: number;
  readonly minLat: number;
  readonly maxLat: number;
  readonly pts: readonly (readonly [number, number])[];
}

const TOPOGRAPHIC_BARRIER_RIDGES: readonly BarrierRidge[] = [
  { id: 'alps', impedanceKm: 180, minLon: 5.5, maxLon: 16.5, minLat: 44.0, maxLat: 48.0, pts: [[6.0, 44.5], [7.5, 45.9], [10.0, 46.6], [13.0, 47.0], [16.0, 47.5]] },
  { id: 'pyrenees', impedanceKm: 180, minLon: -2.0, maxLon: 3.5, minLat: 42.0, maxLat: 43.6, pts: [[-1.8, 43.3], [0.5, 42.7], [3.2, 42.4]] },
  { id: 'caucasus', impedanceKm: 240, minLon: 38.5, maxLon: 49.5, minLat: 40.5, maxLat: 44.2, pts: [[39.0, 43.9], [42.5, 43.3], [45.0, 42.5], [49.0, 40.9]] },
  { id: 'carpathians', impedanceKm: 160, minLon: 17.5, maxLon: 27.0, minLat: 45.0, maxLat: 49.8, pts: [[18.0, 49.2], [22.0, 49.1], [25.5, 47.2], [26.0, 45.5], [22.5, 45.3]] },
  { id: 'zagros', impedanceKm: 160, minLon: 44.0, maxLon: 56.5, minLat: 27.0, maxLat: 38.0, pts: [[44.5, 37.5], [47.0, 34.5], [50.5, 31.5], [55.5, 27.8]] },
  { id: 'tianshan', impedanceKm: 160, minLon: 69.0, maxLon: 92.0, minLat: 39.5, maxLat: 44.5, pts: [[70.0, 40.5], [78.0, 42.1], [86.0, 43.2], [91.5, 43.4]] },
  { id: 'altai', impedanceKm: 160, minLon: 82.0, maxLon: 96.0, minLat: 45.5, maxLat: 51.5, pts: [[83.0, 50.5], [88.0, 49.0], [92.5, 46.8], [95.5, 45.8]] },
  { id: 'urals', impedanceKm: 120, minLon: 58.0, maxLon: 62.5, minLat: 52.0, maxLat: 67.5, pts: [[59.0, 52.5], [59.5, 57.5], [60.0, 62.0], [62.0, 67.0]] },
];

const ARID_TUNDRA_BIOME_IDS = new Set([
  'sahara',
  'arabian_desert',
  'taklamakan',
  'gobi',
  'karakum_kyzylkum',
  'arctic_tundra',
  'siberia_tundra',
  'atacama',
  'australian_outback',
]);

interface IndexedBiomePoly {
  readonly id: string;
  readonly minLon: number;
  readonly maxLon: number;
  readonly minLat: number;
  readonly maxLat: number;
  readonly ring: readonly GeoCoord[];
}

let cachedAridBiomePolys: readonly IndexedBiomePoly[] | null = null;

function getAridTundraBiomePolys(): readonly IndexedBiomePoly[] {
  if (cachedAridBiomePolys !== null) return cachedAridBiomePolys;
  const overlays = getNaturalMapOverlays('world', ['biomes']);
  const out: IndexedBiomePoly[] = [];
  for (let i = 0; i < overlays.biomes.length; i++) {
    const b = overlays.biomes[i];
    if (b.kind !== 'desert' && b.kind !== 'tundra' && !ARID_TUNDRA_BIOME_IDS.has(b.id)) continue;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (let j = 0; j < b.ring.length; j++) {
      const [lon, lat] = b.ring[j];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    out.push({ id: b.id, minLon, maxLon, minLat, maxLat, ring: b.ring });
  }
  cachedAridBiomePolys = out;
  return out;
}

const CELL_ARID_IDX_CACHE = new Map<string, Int16Array>();
const MAX_CELL_ARID_CACHE = 32;

function getCachedCellAridIdx(
  regionName: PrehistoricAtlasRegionId | 'custom',
  cols: number,
  rows: number,
  bounds: GeoBounds,
  aridPolys: readonly IndexedBiomePoly[],
): Int16Array {
  const key = `${regionName}:${cols}x${rows}:${bounds.minLon},${bounds.maxLon},${bounds.minLat},${bounds.maxLat}`;
  const hit = CELL_ARID_IDX_CACHE.get(key);
  if (hit) return hit;

  const totalCells = cols * rows;
  const out = new Int16Array(totalCells);
  out.fill(-1);
  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = 1 / (cols - 1);
  const invRowsM1 = 1 / (rows - 1);
  const colLons = new Float64Array(cols);
  for (let c = 0; c < cols; c++) colLons[c] = bounds.minLon + c * invColsM1 * lonSpan;

  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - r * invRowsM1 * latSpan;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      out[rowOff + c] = findContainingAridBiomeIndex(colLons[c], lat, aridPolys);
    }
  }
  if (CELL_ARID_IDX_CACHE.size >= MAX_CELL_ARID_CACHE) {
    const oldest = CELL_ARID_IDX_CACHE.keys().next().value;
    if (oldest !== undefined) CELL_ARID_IDX_CACHE.delete(oldest);
  }
  CELL_ARID_IDX_CACHE.set(key, out);
  return out;
}

const CELL_BARRIER_MASK_CACHE = new Map<string, Int32Array>();

function getCachedCellBarrierMask(
  regionName: PrehistoricAtlasRegionId | 'custom',
  mapRegion: MapRegionId,
  cols: number,
  rows: number,
  bounds: GeoBounds,
): Int32Array {
  const key = `${regionName}:${mapRegion}:${cols}x${rows}:${bounds.minLon},${bounds.maxLon},${bounds.minLat},${bounds.maxLat}`;
  const hit = CELL_BARRIER_MASK_CACHE.get(key);
  if (hit) return hit;

  const out = new Int32Array(cols * rows);
  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = 1 / (cols - 1);
  const invRowsM1 = 1 / (rows - 1);
  const colLons = new Float64Array(cols);
  for (let c = 0; c < cols; c++) colLons[c] = bounds.minLon + c * invColsM1 * lonSpan;

  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - r * invRowsM1 * latSpan;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      out[rowOff + c] = encodeBiogeographicBarrierMask(colLons[c], lat, mapRegion);
    }
  }
  if (CELL_BARRIER_MASK_CACHE.size >= MAX_CELL_ARID_CACHE) {
    const oldest = CELL_BARRIER_MASK_CACHE.keys().next().value;
    if (oldest !== undefined) CELL_BARRIER_MASK_CACHE.delete(oldest);
  }
  CELL_BARRIER_MASK_CACHE.set(key, out);
  return out;
}

function circularMeanLonDeg(sinSum: number, cosSum: number): number {
  if (Math.abs(sinSum) < 1e-12 && Math.abs(cosSum) < 1e-12) return 0;
  return Math.atan2(sinSum, cosSum) / DEG_TO_RAD;
}

function pointInGeoRing(lon: number, lat: number, ring: readonly GeoCoord[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function findContainingAridBiomeIndex(
  lon: number,
  lat: number,
  polys: readonly IndexedBiomePoly[],
): number {
  // Fast explicit Sahara & sub-Arctic taiga/tundra guards complementing Natural Earth biome rings
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    if (lon < p.minLon || lon > p.maxLon || lat < p.minLat || lat > p.maxLat) continue;
    if (pointInGeoRing(lon, lat, p.ring)) return i;
  }
  if (lat >= 63.0 && lon >= 28.0 && lon <= 178.0) return 1001; // Eurasian sub-Arctic taiga / tundra
  if (lat >= 16.5 && lat <= 30.5 && lon >= -16.0 && lon <= 31.5) return 1002; // Sahara interior
  return -1;
}

function onSegment2D(
  px: number,
  py: number,
  qx: number,
  qy: number,
  rx: number,
  ry: number,
): boolean {
  return (
    qx <= Math.max(px, rx) + 1e-12 &&
    qx >= Math.min(px, rx) - 1e-12 &&
    qy <= Math.max(py, ry) + 1e-12 &&
    qy >= Math.min(py, ry) - 1e-12
  );
}

function segmentsIntersect2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const d1 = (cy - ay) * abx - aby * (cx - ax);
  const d2 = (dy - ay) * abx - aby * (dx - ax);
  const cdx = dx - cx;
  const cdy = dy - cy;
  const d3 = (ay - cy) * cdx - cdy * (ax - cx);
  const d4 = (by - cy) * cdx - cdy * (bx - cx);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (d1 === 0 && onSegment2D(ax, ay, cx, cy, bx, by)) return true;
  if (d2 === 0 && onSegment2D(ax, ay, dx, dy, bx, by)) return true;
  if (d3 === 0 && onSegment2D(cx, cy, ax, ay, dx, dy)) return true;
  if (d4 === 0 && onSegment2D(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

function ridgeImpedanceKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  if (Math.abs(lon1 - lon2) > 90) return 0;
  const minX = lon1 < lon2 ? lon1 : lon2;
  const maxX = lon1 > lon2 ? lon1 : lon2;
  const minY = lat1 < lat2 ? lat1 : lat2;
  const maxY = lat1 > lat2 ? lat1 : lat2;
  if (maxX < -2.0 || minX > 96.0 || maxY < 27.0 || minY > 67.5) return 0;

  let penalty = 0;
  for (let i = 0; i < TOPOGRAPHIC_BARRIER_RIDGES.length; i++) {
    const r = TOPOGRAPHIC_BARRIER_RIDGES[i];
    if (maxX < r.minLon || minX > r.maxLon || maxY < r.minLat || minY > r.maxLat) continue;
    const pts = r.pts;
    for (let s = 0; s + 1 < pts.length; s++) {
      if (segmentsIntersect2D(lon1, lat1, lon2, lat2, pts[s][0], pts[s][1], pts[s + 1][0], pts[s + 1][1])) {
        penalty += r.impedanceKm;
        break;
      }
    }
  }
  return penalty;
}

function geodesicKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const dLat = rLat2 - rLat1;
  const dLon = wrapLonDelta(lon2 - lon1) * DEG_TO_RAD;
  const sinLat = Math.sin(dLat * 0.5);
  const sinLon = Math.sin(dLon * 0.5);
  const a = sinLat * sinLat + Math.cos(rLat1) * Math.cos(rLat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface DeclusteredSupportAnchor {
  readonly lon: number;
  readonly lat: number;
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly weight: number;
  readonly totalN: number;
  readonly aridBiomeIdx: number;
  readonly barrierMask: number;
  readonly activeChIdx?: Int16Array;
  readonly activeChVal?: Float64Array;
}

function declusterSupportSites(
  sites: readonly EmpiricalSupportSite[],
  declusterDeg: number,
  aridPolys: readonly IndexedBiomePoly[],
  mapRegion: MapRegionId,
  channelValues?: readonly (readonly number[])[],
  channelCount = 0,
): readonly DeclusteredSupportAnchor[] {
  const buckets = new Map<
    string,
    {
      sinSum: number;
      cosSum: number;
      latSum: number;
      nSum: number;
      wSum: number;
      count: number;
      chSums?: Float64Array;
    }
  >();
  const invDeg = declusterDeg > 0 ? 1 / declusterDeg : 2;
  const wrapCols = Math.max(1, Math.round(360 * invDeg));
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!Number.isFinite(s.lon) || !Number.isFinite(s.lat)) continue;
    if (s.lat < -90 || s.lat > 90 || s.lon < -180 || s.lon > 180) continue;
    const bx = ((Math.round((s.lon + 180) * invDeg) % wrapCols) + wrapCols) % wrapCols;
    const by = Math.round(s.lat * invDeg);
    const key = `${bx}|${by}`;
    const nVal = typeof s.n === 'number' && Number.isFinite(s.n) && s.n > 0 ? s.n : 1;
    const wVal = typeof s.weight === 'number' && Number.isFinite(s.weight) && s.weight > 0 ? s.weight : nVal;
    let b = buckets.get(key);
    if (!b) {
      b = {
        sinSum: 0,
        cosSum: 0,
        latSum: 0,
        nSum: 0,
        wSum: 0,
        count: 0,
        ...(channelCount > 0 ? { chSums: new Float64Array(channelCount) } : {}),
      };
      buckets.set(key, b);
    }
    const rLon = s.lon * DEG_TO_RAD;
    b.sinSum += Math.sin(rLon) * wVal;
    b.cosSum += Math.cos(rLon) * wVal;
    b.latSum += s.lat * wVal;
    b.nSum += nVal;
    b.wSum += wVal;
    b.count++;
    if (channelValues && b.chSums) {
      const vals = channelValues[i];
      if (vals) {
        for (let ch = 0; ch < channelCount; ch++) b.chSums[ch] += vals[ch] * wVal;
      }
    }
  }

  const out: DeclusteredSupportAnchor[] = [];
  for (const b of buckets.values()) {
    const lon = circularMeanLonDeg(b.sinSum, b.cosSum);
    const lat = b.latSum / b.wSum;
    const rLat = lat * DEG_TO_RAD;
    const rLon = lon * DEG_TO_RAD;
    const cosLat = Math.cos(rLat);
    let activeChIdx: Int16Array | undefined;
    let activeChVal: Float64Array | undefined;
    if (b.chSums && channelCount > 0) {
      let nnz = 0;
      for (let ch = 0; ch < channelCount; ch++) {
        if (b.chSums[ch] > 0) nnz++;
      }
      if (nnz > 0) {
        activeChIdx = new Int16Array(nnz);
        activeChVal = new Float64Array(nnz);
        let p = 0;
        const invW = 1 / b.wSum;
        for (let ch = 0; ch < channelCount; ch++) {
          const s = b.chSums[ch];
          if (s > 0) {
            activeChIdx[p] = ch;
            activeChVal[p] = s * invW;
            p++;
          }
        }
      }
    }
    out.push({
      lon,
      lat,
      ux: cosLat * Math.cos(rLon),
      uy: cosLat * Math.sin(rLon),
      uz: Math.sin(rLat),
      weight: Math.min(1.5, 1 + 0.12 * Math.log(1 + b.nSum)),
      totalN: b.nSum,
      aridBiomeIdx: findContainingAridBiomeIndex(lon, lat, aridPolys),
      barrierMask: encodeBiogeographicBarrierMask(lon, lat, mapRegion),
      ...(activeChIdx && activeChVal ? { activeChIdx, activeChVal } : {}),
    });
  }
  return out;
}

function defaultSupportParams(regionName: PrehistoricAtlasRegionId | 'custom'): {
  readonly cols: number;
  readonly rows: number;
  readonly sigmaKm: number;
  readonly declusterDeg: number;
} {
  if (regionName === 'world') return { cols: 360, rows: 180, sigmaKm: 420, declusterDeg: 0.9 };
  if (regionName === 'eurasia') return { cols: 120, rows: 72, sigmaKm: 340, declusterDeg: 0.9 };
  return { cols: 96, rows: 64, sigmaKm: 260, declusterDeg: 0.5 };
}

function isS5UrnfieldCremationBox(slice: SettlementEpochId, lon: number, lat: number): boolean {
  return slice === 'S5_late_bronze' && lon >= 8.0 && lon <= 20.0 && lat >= 47.0 && lat <= 53.0;
}

const S5_CREMATION_DIP_NEAREST_KM = 165;

function snapUnsettledMicroIslands(
  voidState: Uint8Array,
  baseLand: Uint8Array,
  nearestSampleKm: Float32Array,
  supportScore: Float32Array,
  effectiveN: Float32Array,
  alphaSupport: Float32Array,
  cols: number,
  rows: number,
  bounds: GeoBounds,
  slice: SettlementEpochId,
): number {
  const boxes = getUnsettledIslandBoxesForEpoch(slice);
  if (boxes.length === 0) return 0;
  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  if (lonSpan <= 0 || latSpan <= 0) return 0;
  let added = 0;

  for (let bi = 0; bi < boxes.length; bi++) {
    const box = boxes[bi];
    if (
      box.centerLon < bounds.minLon ||
      box.centerLon > bounds.maxLon ||
      box.centerLat < bounds.minLat ||
      box.centerLat > bounds.maxLat
    ) {
      continue;
    }
    const cMin = Math.max(0, Math.floor(((box.minLon - bounds.minLon) / lonSpan) * (cols - 1)));
    const cMax = Math.min(cols - 1, Math.ceil(((box.maxLon - bounds.minLon) / lonSpan) * (cols - 1)));
    const rMin = Math.max(0, Math.floor(((bounds.maxLat - box.maxLat) / latSpan) * (rows - 1)));
    const rMax = Math.min(rows - 1, Math.ceil(((bounds.maxLat - box.minLat) / latSpan) * (rows - 1)));
    let alreadyHit = false;
    for (let r = rMin; r <= rMax && !alreadyHit; r++) {
      const rowOff = r * cols;
      for (let c = cMin; c <= cMax; c++) {
        if (voidState[rowOff + c] === SUPPORT_VOID_UNINHABITED_ISLAND) {
          alreadyHit = true;
          break;
        }
      }
    }
    if (alreadyHit) continue;
    const sc = Math.max(0, Math.min(cols - 1, Math.round(((box.centerLon - bounds.minLon) / lonSpan) * (cols - 1))));
    const sr = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - box.centerLat) / latSpan) * (rows - 1))));
    const idx = sr * cols + sc;
    if (baseLand[idx] === 0 && voidState[idx] === SUPPORT_VOID_OCEAN) {
      voidState[idx] = SUPPORT_VOID_UNINHABITED_ISLAND;
      nearestSampleKm[idx] = Infinity;
      supportScore[idx] = 0;
      effectiveN[idx] = 0;
      alphaSupport[idx] = 0;
      added++;
    }
  }
  return added;
}

function evaluateSupportKernelAtPoint(
  lon: number,
  lat: number,
  anchors: readonly DeclusteredSupportAnchor[],
  mapRegion: MapRegionId,
  slice: SettlementEpochId,
  sigmaKm: number,
  minSupport: number,
  featherTop: number,
  enableBarrierImpedance: boolean,
  enableAridityDampening: boolean,
  aridPolys: readonly IndexedBiomePoly[],
  precomputedAridIdx?: number,
  uxIn?: number,
  uyIn?: number,
  uzIn?: number,
  chAccum?: Float64Array,
  chCount = 0,
  precomputedBarrierMask?: number,
): {
  readonly supportScore: number;
  readonly nearestSampleKm: number;
  readonly effectiveN: number;
  readonly voidState: SupportVoidState;
  readonly alphaSupport: number;
} {
  if (isPreSettlementUninhabitedIsland(lon, lat, slice)) {
    return {
      supportScore: 0,
      nearestSampleKm: Infinity,
      effectiveN: 0,
      voidState: SUPPORT_VOID_UNINHABITED_ISLAND,
      alphaSupport: 0,
    };
  }

  let ux: number;
  let uy: number;
  let uz: number;
  if (uxIn !== undefined && uyIn !== undefined && uzIn !== undefined) {
    ux = uxIn;
    uy = uyIn;
    uz = uzIn;
  } else {
    const rLat = lat * DEG_TO_RAD;
    const rLon = lon * DEG_TO_RAD;
    const cosLat = Math.cos(rLat);
    ux = cosLat * Math.cos(rLon);
    uy = cosLat * Math.sin(rLon);
    uz = Math.sin(rLat);
  }
  const cellAridIdx = enableAridityDampening
    ? precomputedAridIdx !== undefined
      ? precomputedAridIdx
      : findContainingAridBiomeIndex(lon, lat, aridPolys)
    : -1;
  const cellBarrierMask =
    precomputedBarrierMask !== undefined
      ? precomputedBarrierMask
      : encodeBiogeographicBarrierMask(lon, lat, mapRegion);
  const maxCutoffKm = sigmaKm * 4.5;
  const cosMaxCut =
    maxCutoffKm >= Math.PI * EARTH_RADIUS_KM ? -1 : Math.cos(maxCutoffKm / EARTH_RADIUS_KM);
  const invSigma = 1 / sigmaKm;
  const invAridSigma = 1 / (sigmaKm * 0.55);

  if (chAccum && chCount > 0) chAccum.fill(0);

  let support = 0;
  let effN = 0;
  let nearest = Infinity;
  let bestFarDot = -2;
  let bestFarIdx = -1;

  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const dot = ux * a.ux + uy * a.uy + uz * a.uz;
    if (dot < cosMaxCut) {
      if (nearest === Infinity && dot > bestFarDot) {
        if (!barrierMasksCross(cellBarrierMask, a.barrierMask)) {
          bestFarDot = dot;
          bestFarIdx = i;
        }
      }
      continue;
    }
    if (barrierMasksCross(cellBarrierMask, a.barrierMask)) continue;

    const clampedDot = dot > 1 ? 1 : dot < -1 ? -1 : dot;
    const dKm = Math.acos(clampedDot) * EARTH_RADIUS_KM;
    const dEff = enableBarrierImpedance ? dKm + ridgeImpedanceKm(lon, lat, a.lon, a.lat) : dKm;
    if (dEff < nearest) nearest = dEff;
    if (dEff > maxCutoffKm) continue;

    const invSigEff =
      enableAridityDampening && cellAridIdx >= 0 && a.aridBiomeIdx !== cellAridIdx
        ? invAridSigma
        : invSigma;
    const z = dEff * invSigEff;
    const k = Math.exp(-0.5 * z * z);
    const wk = a.weight * k;
    support += wk;
    effN += a.totalN * k;
    if (chAccum && chCount > 0 && a.activeChIdx && a.activeChVal) {
      const aIdx = a.activeChIdx;
      const aVal = a.activeChVal;
      for (let ci = 0; ci < aIdx.length; ci++) {
        chAccum[aIdx[ci]] += wk * aVal[ci];
      }
    }
  }

  if (nearest === Infinity && bestFarIdx >= 0) {
    const fa = anchors[bestFarIdx];
    const clampedDot = bestFarDot > 1 ? 1 : bestFarDot < -1 ? -1 : bestFarDot;
    const dKm = Math.acos(clampedDot) * EARTH_RADIUS_KM;
    nearest = enableBarrierImpedance ? dKm + ridgeImpedanceKm(lon, lat, fa.lon, fa.lat) : dKm;
  }

  const inUrnfieldBox = isS5UrnfieldCremationBox(slice, lon, lat);
  if (support >= minSupport) {
    const baseAlpha = smoothstep(minSupport, featherTop, support);
    if (inUrnfieldBox && nearest >= S5_CREMATION_DIP_NEAREST_KM) {
      return {
        supportScore: support,
        nearestSampleKm: nearest,
        effectiveN: effN,
        voidState: SUPPORT_VOID_CREMATION_DIP,
        alphaSupport: Math.max(0.28, baseAlpha * 0.55),
      };
    }
    return {
      supportScore: support,
      nearestSampleKm: nearest,
      effectiveN: effN,
      voidState: SUPPORT_VOID_SUPPORTED,
      alphaSupport: baseAlpha,
    };
  }
  if (inUrnfieldBox && support >= minSupport * 0.5) {
    return {
      supportScore: support,
      nearestSampleKm: nearest,
      effectiveN: effN,
      voidState: SUPPORT_VOID_CREMATION_DIP,
      alphaSupport: 0.22,
    };
  }
  return {
    supportScore: support,
    nearestSampleKm: nearest,
    effectiveN: effN,
    voidState: SUPPORT_VOID_UNSAMPLED,
    alphaSupport: 0,
  };
}

function validateSupportKernelParams(
  sigmaKm: number,
  minSupport: number,
  featherTop: number,
  declusterDeg: number,
): void {
  if (!Number.isFinite(sigmaKm) || sigmaKm <= 0) {
    throw new RangeError(`Invalid sigmaKm: ${sigmaKm}`);
  }
  if (!Number.isFinite(minSupport) || minSupport < 0) {
    throw new RangeError(`Invalid minSupport: ${minSupport}`);
  }
  if (!Number.isFinite(featherTop) || featherTop < minSupport) {
    throw new RangeError(`Invalid featherTop: ${featherTop} (must be finite and >= minSupport ${minSupport})`);
  }
  if (!Number.isFinite(declusterDeg) || declusterDeg <= 0) {
    throw new RangeError(`Invalid declusterDeg: ${declusterDeg}`);
  }
}

/**
 * Evaluate the barrier-aware geodesic empirical support kernel at a single `(lon, lat)` coordinate.
 */
export function evaluateEmpiricalSupportAtPoint(
  lon: number,
  lat: number,
  sites: readonly EmpiricalSupportSite[],
  slice: SettlementEpochId = 'S3_early_bronze',
  regionOrBounds: PrehistoricAtlasRegionId | GeoBounds = 'world',
  options: EmpiricalSupportMaskOptions = {},
): EmpiricalSupportPointEvaluation {
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new RangeError(`Invalid longitude: ${lon}`);
  }
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new RangeError(`Invalid latitude: ${lat}`);
  }
  const { regionName, mapRegion } = resolvePrehistoricRegionBounds(regionOrBounds);
  const defs = defaultSupportParams(regionName);
  const sigmaKm = options.sigmaKm ?? defs.sigmaKm;
  const minSupport = options.minSupport ?? 0.28;
  const featherTop = options.featherTop ?? minSupport * 1.65;
  const declusterDeg = options.declusterDeg ?? defs.declusterDeg;
  validateSupportKernelParams(sigmaKm, minSupport, featherTop, declusterDeg);

  const enableBarrierImpedance = options.enableBarrierImpedance ?? true;
  const enableAridityDampening = options.enableAridityDampening ?? true;
  const aridPolys = enableAridityDampening ? getAridTundraBiomePolys() : [];
  const anchors = declusterSupportSites(sites, declusterDeg, aridPolys, mapRegion);
  const res = evaluateSupportKernelAtPoint(
    lon,
    lat,
    anchors,
    mapRegion,
    slice,
    sigmaKm,
    minSupport,
    featherTop,
    enableBarrierImpedance,
    enableAridityDampening,
    aridPolys,
  );
  return { lon, lat, ...res };
}

/**
 * Compute a deterministic geodesic + barrier-aware empirical support field over a Natural Earth
 * 1:50m land grid, masking unsampled regions (e.g. Sahara interior, sub-Arctic taiga, unsampled
 * continents) and pre-settlement uninhabited oceanic islands cleanly as honest void cells.
 */
export function computeEmpiricalSupportMask(
  sites: readonly EmpiricalSupportSite[],
  regionOrBounds: PrehistoricAtlasRegionId | GeoBounds = 'eurasia',
  slice: SettlementEpochId = 'S3_early_bronze',
  options: EmpiricalSupportMaskOptions = {},
): EmpiricalSupportMaskResult {
  const t0 = nowMs();
  const { regionName, mapRegion, bounds } = resolvePrehistoricRegionBounds(regionOrBounds);
  const defs = defaultSupportParams(regionName);
  const { cols, rows } = resolveValidatedGridSize(
    options.cols !== undefined || options.rows !== undefined
      ? { cols: options.cols ?? defs.cols, rows: options.rows ?? defs.rows }
      : undefined,
    { cols: defs.cols, rows: defs.rows },
    2,
  );
  const sigmaKm = options.sigmaKm ?? defs.sigmaKm;
  const minSupport = options.minSupport ?? 0.28;
  const featherTop = options.featherTop ?? minSupport * 1.65;
  const declusterDeg = options.declusterDeg ?? defs.declusterDeg;
  validateSupportKernelParams(sigmaKm, minSupport, featherTop, declusterDeg);

  const enableBarrierImpedance = options.enableBarrierImpedance ?? true;
  const enableAridityDampening = options.enableAridityDampening ?? true;
  const aridPolys = enableAridityDampening ? getAridTundraBiomePolys() : [];
  const anchors = declusterSupportSites(sites, declusterDeg, aridPolys, mapRegion);

  const baseLand = getCachedBaseLandMask(mapRegion, cols, rows, bounds);
  const cellAridGrid = enableAridityDampening
    ? getCachedCellAridIdx(regionName, cols, rows, bounds, aridPolys)
    : null;
  const cellBarrierGrid = getCachedCellBarrierMask(regionName, mapRegion, cols, rows, bounds);
  const totalCells = cols * rows;
  const supportScore = new Float32Array(totalCells);
  const nearestSampleKm = new Float32Array(totalCells);
  const effectiveN = new Float32Array(totalCells);
  const voidState = new Uint8Array(totalCells);
  const alphaSupport = new Float32Array(totalCells);

  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = 1 / (cols - 1);
  const invRowsM1 = 1 / (rows - 1);
  const colLons = new Float64Array(cols);
  const colCosLon = new Float64Array(cols);
  const colSinLon = new Float64Array(cols);
  for (let c = 0; c < cols; c++) {
    const lon = bounds.minLon + c * invColsM1 * lonSpan;
    const rLon = lon * DEG_TO_RAD;
    colLons[c] = lon;
    colCosLon[c] = Math.cos(rLon);
    colSinLon[c] = Math.sin(rLon);
  }

  let supportedLandCells = 0;
  let unsampledVoidCells = 0;
  let uninhabitedIslandCells = 0;
  let cremationDipCells = 0;

  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - r * invRowsM1 * latSpan;
    const rLat = lat * DEG_TO_RAD;
    const cosLat = Math.cos(rLat);
    const uz = Math.sin(rLat);
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const idx = rowOff + c;
      if (baseLand[idx] === 0) {
        nearestSampleKm[idx] = Infinity;
        voidState[idx] = SUPPORT_VOID_OCEAN;
        continue;
      }
      const lon = colLons[c];
      const cell = evaluateSupportKernelAtPoint(
        lon,
        lat,
        anchors,
        mapRegion,
        slice,
        sigmaKm,
        minSupport,
        featherTop,
        enableBarrierImpedance,
        enableAridityDampening,
        aridPolys,
        cellAridGrid ? cellAridGrid[idx] : -1,
        cosLat * colCosLon[c],
        cosLat * colSinLon[c],
        uz,
        undefined,
        0,
        cellBarrierGrid[idx],
      );
      supportScore[idx] = cell.supportScore;
      nearestSampleKm[idx] = cell.nearestSampleKm;
      effectiveN[idx] = cell.effectiveN;
      voidState[idx] = cell.voidState;
      alphaSupport[idx] = cell.alphaSupport;

      if (cell.voidState === SUPPORT_VOID_SUPPORTED) supportedLandCells++;
      else if (cell.voidState === SUPPORT_VOID_UNINHABITED_ISLAND) uninhabitedIslandCells++;
      else if (cell.voidState === SUPPORT_VOID_CREMATION_DIP) cremationDipCells++;
      else unsampledVoidCells++;
    }
  }

  uninhabitedIslandCells += snapUnsettledMicroIslands(
    voidState,
    baseLand,
    nearestSampleKm,
    supportScore,
    effectiveN,
    alphaSupport,
    cols,
    rows,
    bounds,
    slice,
  );

  const settledLandTotal = supportedLandCells + unsampledVoidCells + cremationDipCells;
  return {
    region: regionName,
    slice,
    bounds,
    cols,
    rows,
    sigmaKm,
    minSupport,
    featherTop,
    supportScore,
    nearestSampleKm,
    effectiveN,
    voidState,
    alphaSupport,
    siteCount: sites.length,
    declusteredAnchorCount: anchors.length,
    supportedLandCells,
    unsampledVoidCells,
    uninhabitedIslandCells,
    cremationDipCells,
    supportedLandFraction: settledLandTotal > 0 ? supportedLandCells / settledLandTotal : 0,
    computeMs: Math.round((nowMs() - t0) * 100) / 100,
  };
}

// ============================================================================
// Deliverable 3: Empirical Horizon Culture Tables (Y-DNA + mtDNA + G25)
// ============================================================================

const Y_CLADE_SWATCHES: Readonly<Record<string, readonly [color: string, ink: string]>> = {
  'R1b-Z2103': ['#7f1d1d', '#ffffff'],
  'R1b-U152': ['#b91c1c', '#ffffff'],
  'R1b-L21': ['#ef4444', '#010133'],
  'R1b-DF27': ['#e11d48', '#ffffff'],
  'R1b-U106': ['#dc2626', '#ffffff'],
  'R1b-P312': ['#f43f5e', '#010133'],
  'R1b-L51': ['#b91c1c', '#ffffff'],
  'R1b-M269': ['#991b1b', '#ffffff'],
  'R1b-M73': ['#9f1239', '#ffffff'],
  'R1b-V88': ['#be123c', '#ffffff'],
  'R1b*': ['#dc2626', '#ffffff'],
  R1b: ['#dc2626', '#ffffff'],
  'R1a-Z93': ['#ca8a04', '#010133'],
  'R1a-M417': ['#eab308', '#010133'],
  'R1a-Z280': ['#d97706', '#010133'],
  'R1a-M458': ['#f59e0b', '#010133'],
  'R1a-Z284': ['#b45309', '#ffffff'],
  'R1a*': ['#eab308', '#010133'],
  R1a: ['#eab308', '#010133'],
  'I1-M253': ['#1d4ed8', '#ffffff'],
  I1: ['#1d4ed8', '#ffffff'],
  I2a1: ['#0369a1', '#ffffff'],
  I2a2: ['#0e7490', '#ffffff'],
  'I2a2-L699': ['#0369a1', '#ffffff'],
  'I2a1a-M26': ['#075985', '#ffffff'],
  'I2*': ['#0369a1', '#ffffff'],
  I2: ['#0369a1', '#ffffff'],
  'I*': ['#1e40af', '#ffffff'],
  G2a: ['#0f766e', '#ffffff'],
  G2b: ['#115e59', '#ffffff'],
  'G*': ['#0f766e', '#ffffff'],
  G: ['#0f766e', '#ffffff'],
  C1a2: ['#0d9488', '#010133'],
  C2: ['#0e7490', '#ffffff'],
  'C1*': ['#0e7490', '#ffffff'],
  'C*': ['#0e7490', '#ffffff'],
  C: ['#0e7490', '#ffffff'],
  H2: ['#b45309', '#ffffff'],
  H1a: ['#92400e', '#ffffff'],
  'H*': ['#b45309', '#ffffff'],
  H: ['#b45309', '#ffffff'],
  J2a: ['#7e22ce', '#ffffff'],
  'J2b-L283': ['#6d28d9', '#ffffff'],
  J2b: ['#5b21b6', '#ffffff'],
  'J2*': ['#7e22ce', '#ffffff'],
  J2: ['#7e22ce', '#ffffff'],
  J1: ['#a21caf', '#ffffff'],
  'J*': ['#86198f', '#ffffff'],
  'E-V13': ['#15803d', '#ffffff'],
  'E-M78': ['#166534', '#ffffff'],
  'E-M123': ['#047857', '#ffffff'],
  'E-M81': ['#065f46', '#ffffff'],
  E1b1b: ['#15803d', '#ffffff'],
  E1b1a: ['#14532d', '#ffffff'],
  'N1c-Tat': ['#c2410c', '#ffffff'],
  N1c: ['#c2410c', '#ffffff'],
  'N*': ['#ea580c', '#010133'],
  N: ['#c2410c', '#ffffff'],
  Q: ['#4338ca', '#ffffff'],
  O2: ['#0369a1', '#ffffff'],
  O1a: ['#0369a1', '#ffffff'],
  O1b: ['#075985', '#ffffff'],
  'O*': ['#0369a1', '#ffffff'],
  O: ['#0369a1', '#ffffff'],
  T: ['#be185d', '#ffffff'],
  L: ['#0f766e', '#ffffff'],
  R2: ['#9a3412', '#ffffff'],
  'R1*': ['#991b1b', '#ffffff'],
  D: ['#4f46e5', '#ffffff'],
  A: ['#713f12', '#ffffff'],
  B: ['#92400e', '#ffffff'],
  'F/K*': ['#475569', '#ffffff'],
  Other: ['#475569', '#ffffff'],
};

const MT_CLADE_SWATCHES: Readonly<Record<string, readonly [color: string, ink: string]>> = {
  H: ['#0f766e', '#ffffff'],
  HV: ['#0e7490', '#ffffff'],
  V: ['#38bdf8', '#010133'],
  K: ['#f59e0b', '#010133'],
  J: ['#7e22ce', '#ffffff'],
  T: ['#be185d', '#ffffff'],
  N1a: ['#84cc16', '#010133'],
  N: ['#65a30d', '#010133'],
  U5a: ['#b91c1c', '#ffffff'],
  U5b: ['#991b1b', '#ffffff'],
  'U5*': ['#991b1b', '#ffffff'],
  U4: ['#dc2626', '#ffffff'],
  U2: ['#7f1d1d', '#ffffff'],
  U3: ['#be123c', '#ffffff'],
  U6: ['#881337', '#ffffff'],
  U7: ['#e11d48', '#ffffff'],
  U8: ['#701a75', '#ffffff'],
  U: ['#991b1b', '#ffffff'],
  I: ['#1d4ed8', '#ffffff'],
  W: ['#15803d', '#ffffff'],
  X: ['#78350f', '#ffffff'],
  R: ['#c084fc', '#010133'],
  M: ['#b45309', '#ffffff'],
  D: ['#1e1b4b', '#ffffff'],
  C: ['#f43f5e', '#010133'],
  G: ['#2dd4bf', '#010133'],
  Z: ['#64748b', '#ffffff'],
  A: ['#22c55e', '#010133'],
  B: ['#facc15', '#010133'],
  F: ['#fb923c', '#010133'],
  E: ['#06b6d4', '#010133'],
  P: ['#6d28d9', '#ffffff'],
  Q: ['#a21caf', '#ffffff'],
  L0: ['#713f12', '#ffffff'],
  L1: ['#ea580c', '#010133'],
  L2: ['#065f46', '#ffffff'],
  L3: ['#0369a1', '#ffffff'],
  Other: ['#475569', '#ffffff'],
};

/** Roll a prehistoric Y-DNA subclade key up to its canonical phylogenetic macro-haplogroup. */
export function rollupPrehistoricYCladeToMacro(clade: string): string {
  if (clade === 'Other') return 'Other';
  if (clade.startsWith('R1b')) return 'R1b';
  if (clade.startsWith('R1a')) return 'R1a';
  if (clade === 'R1*') return 'R1*';
  if (clade.startsWith('R2')) return 'R2';
  if (clade.startsWith('I1')) return 'I1';
  if (clade.startsWith('I2')) return 'I2';
  if (clade === 'I*') return 'I*';
  if (clade.startsWith('G2a')) return 'G2a';
  if (clade.startsWith('G')) return 'G';
  if (clade.startsWith('J2')) return 'J2';
  if (clade.startsWith('J1')) return 'J1';
  if (clade === 'J*') return 'J*';
  if (clade.startsWith('E1b1a') || clade === 'E-M2') return 'E1b1a';
  if (clade.startsWith('E')) return 'E1b1b';
  if (clade.startsWith('N1c')) return 'N1c';
  if (clade.startsWith('N')) return 'N';
  if (clade.startsWith('C')) return 'C';
  if (clade.startsWith('H')) return 'H';
  if (/^O(?:$|\d|\*|-)/.test(clade)) return 'O';
  if (clade.startsWith('Q')) return 'Q';
  if (clade.startsWith('T')) return 'T';
  if (clade.startsWith('L')) return 'L';
  if (clade.startsWith('D')) return 'D';
  if (clade.startsWith('A')) return 'A';
  if (clade.startsWith('B')) return 'B';
  return 'Other';
}

/** Roll prehistoric Y-DNA subclade shares into canonical macro-clade frequencies summing to 1. */
export function rollupPrehistoricYToMacro(
  ySubcladeShares: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const acc = Object.create(null) as Record<string, number>;
  let total = 0;
  for (const [k, v] of Object.entries(ySubcladeShares)) {
    if (!Number.isFinite(v) || v <= 0) continue;
    const m = rollupPrehistoricYCladeToMacro(k);
    acc[m] = (acc[m] ?? 0) + v;
    total += v;
  }
  if (total <= 0) return Object.create(null) as Record<string, number>;
  const out = Object.create(null) as Record<string, number>;
  for (const [k, v] of Object.entries(acc)) {
    out[k] = v / total;
  }
  return out;
}

/** Roll prehistoric mtDNA subclade shares into canonical PhyloTree Build 17 macro-clade frequencies. */
export function rollupPrehistoricMtToMacro(
  mtSubcladeShares: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  const acc = Object.create(null) as Record<string, number>;
  let total = 0;
  for (const [k, v] of Object.entries(mtSubcladeShares)) {
    if (!Number.isFinite(v) || v <= 0) continue;
    const m = normalizeMtDnaMacroClade(k) ?? 'Other';
    acc[m] = (acc[m] ?? 0) + v;
    total += v;
  }
  if (total <= 0) return Object.create(null) as Record<string, number>;
  const out = Object.create(null) as Record<string, number>;
  for (const [k, v] of Object.entries(acc)) {
    out[k] = v / total;
  }
  return out;
}

function buildObservedCladeStats(
  weightedCounts: Readonly<Record<string, number>>,
  totalCalled: number,
  swatches: Readonly<Record<string, readonly [string, string]>>,
): readonly ObservedCladeStat[] {
  if (totalCalled <= 0) return [];
  const entries = Object.entries(weightedCounts)
    .filter(([, cnt]) => cnt > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const out: ObservedCladeStat[] = [];
  for (let i = 0; i < entries.length; i++) {
    const [cladeId, rawCount] = entries[i];
    const share = rawCount / totalCalled;
    const tier: 'primary' | 'minor' | 'trace' =
      share >= 0.1 ? 'primary' : share >= 0.03 ? 'minor' : 'trace';
    const sw = Object.hasOwn(swatches, cladeId) ? swatches[cladeId] : (['#475569', '#ffffff'] as const);
    out.push({
      cladeId,
      label: cladeId,
      count: Math.round(rawCount),
      share: Math.round(share * 10000) / 10000,
      tier,
      color: sw[0],
      ink: sw[1],
    });
  }
  return out;
}

function weightedQuantile(pairs: readonly (readonly [value: number, weight: number])[], q: number): number {
  if (pairs.length === 0) return 0;
  const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
  let totalW = 0;
  for (let i = 0; i < sorted.length; i++) totalW += sorted[i][1];
  if (totalW <= 0) return sorted[0][0];
  const target = q * totalW;
  let cum = 0;
  for (let i = 0; i < sorted.length; i++) {
    cum += sorted[i][1];
    if (cum >= target) return sorted[i][0];
  }
  return sorted[sorted.length - 1][0];
}

/**
 * Compute deterministic bottom-up empirical horizon culture tables (Y-DNA subclades and macros,
 * mtDNA subclades and macros, radiocarbon date IQR, sample size `n`, G25 centroids, and primary
 * peer-reviewed DOIs) for a prehistoric slice.
 */
export function computePrehistoricHorizonTable(
  cohorts: readonly PrehistoricCohort[],
  slice: PrehistoricSliceId,
  options: EmpiricalHorizonTableOptions = {},
): EmpiricalHorizonTableResult {
  const regionInfo = options.region
    ? resolvePrehistoricRegionBounds(options.region)
    : { regionName: 'world' as const, bounds: null };
  const minIndividuals = options.minIndividuals ?? 1;

  const filtered = filterPrehistoricCohorts(cohorts, {
    slice,
    worldScope: options.worldScope,
    region: options.region,
  });

  const byHorizon = new Map<string, PrehistoricCohort[]>();
  for (let i = 0; i < filtered.length; i++) {
    const c = filtered[i];
    let list = byHorizon.get(c.horizonId);
    if (!list) {
      list = [];
      byHorizon.set(c.horizonId, list);
    }
    list.push(c);
  }

  const rows: EmpiricalHorizonRow[] = [];
  const allCitIds = new Set<string>();
  const allDois = new Set<string>();
  let sliceTotalCohorts = 0;
  let sliceTotalIndividuals = 0;
  let sliceTotalY = 0;
  let sliceTotalMt = 0;

  for (const [horizonId, list] of byHorizon.entries()) {
    let totalN = 0;
    let latSum = 0;
    let lonSinSum = 0;
    let lonCosSum = 0;
    let yearSum = 0;
    let yCalled = 0;
    let mtCalled = 0;
    const g25Sum = new Array<number>(G25_DIMENSIONS).fill(0);
    const ySubCounts = Object.create(null) as Record<string, number>;
    const yMacCounts = Object.create(null) as Record<string, number>;
    const mtSubCounts = Object.create(null) as Record<string, number>;
    const mtMacCounts = Object.create(null) as Record<string, number>;
    const citWeights = Object.create(null) as Record<string, number>;
    const scopes = new Set<RegionalWorldScopeId>();
    const yearPairs: (readonly [number, number])[] = [];

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      totalN += c.n;
      latSum += c.lat * c.n;
      const rLon = c.lon * DEG_TO_RAD;
      lonSinSum += Math.sin(rLon) * c.n;
      lonCosSum += Math.cos(rLon) * c.n;
      yearSum += c.yearMean * c.n;
      scopes.add(c.worldScope);
      yearPairs.push([c.yearP25, c.n * 0.5], [c.yearP75, c.n * 0.5]);
      for (let k = 0; k < G25_DIMENSIONS; k++) g25Sum[k] += c.coords[k] * c.n;
      citWeights[c.citationId] = (citWeights[c.citationId] ?? 0) + c.n;

      if (c.yCalled > 0 && c.ySubcladeShares) {
        yCalled += c.yCalled;
        for (const [clade, sh] of Object.entries(c.ySubcladeShares)) {
          const w = sh * c.yCalled;
          ySubCounts[clade] = (ySubCounts[clade] ?? 0) + w;
          const mac = rollupPrehistoricYCladeToMacro(clade);
          yMacCounts[mac] = (yMacCounts[mac] ?? 0) + w;
        }
      }
      if (c.mtCalled > 0 && c.mtSubcladeShares) {
        mtCalled += c.mtCalled;
        for (const [clade, sh] of Object.entries(c.mtSubcladeShares)) {
          const w = sh * c.mtCalled;
          mtSubCounts[clade] = (mtSubCounts[clade] ?? 0) + w;
          const mac = normalizeMtDnaMacroClade(clade) ?? 'Other';
          mtMacCounts[mac] = (mtMacCounts[mac] ?? 0) + w;
        }
      }
    }

    if (totalN < minIndividuals) continue;

    const g25Centroid = g25Sum.map(v => v / totalN) as unknown as G25Vector;
    const p25 = Math.round(weightedQuantile(yearPairs, 0.25));
    const p75 = Math.round(weightedQuantile(yearPairs, 0.75));
    const ySubcladeStats = buildObservedCladeStats(ySubCounts, yCalled, Y_CLADE_SWATCHES);
    const yMacroStats = buildObservedCladeStats(yMacCounts, yCalled, Y_CLADE_SWATCHES);
    const mtSubcladeStats = buildObservedCladeStats(mtSubCounts, mtCalled, MT_CLADE_SWATCHES);
    const mtMacroStats = buildObservedCladeStats(mtMacCounts, mtCalled, MT_CLADE_SWATCHES);

    // Select top primary citations covering >= 70% of horizon samples (up to 4)
    const sortedCits = Object.entries(citWeights).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const primaryCitationIds: string[] = [];
    const primaryDois: string[] = [];
    let covered = 0;
    for (let i = 0; i < sortedCits.length && primaryCitationIds.length < 4; i++) {
      const [cid, w] = sortedCits[i];
      primaryCitationIds.push(cid);
      allCitIds.add(cid);
      const doi = Object.hasOwn(G25_CITATIONS, cid) ? G25_CITATIONS[cid].doi : undefined;
      if (doi) {
        primaryDois.push(doi);
        allDois.add(doi);
      }
      covered += w;
      if (covered / totalN >= 0.7 && primaryCitationIds.length >= 1) break;
    }

    const rep = list[0];
    rows.push({
      horizonId,
      horizonLabel: rep.horizonLabel,
      territoryColor: rep.horizonColor,
      worldScopes: [...scopes].sort(),
      cohortCount: list.length,
      totalIndividuals: totalN,
      centroidLat: Math.round((latSum / totalN) * 1000) / 1000,
      centroidLon: Math.round(circularMeanLonDeg(lonSinSum, lonCosSum) * 1000) / 1000,
      g25Centroid,
      dateMeanYearCe: Math.round(yearSum / totalN),
      dateIqrYearCe: [p25, p75],
      dateSpanLabel: formatPrehistoricDateSpan(p25, p75),
      yCalledCount: yCalled,
      mtCalledCount: mtCalled,
      ySubcladeStats,
      yMacroStats,
      yPrimary: ySubcladeStats.filter(s => s.tier === 'primary'),
      yMinor: ySubcladeStats.filter(s => s.tier === 'minor'),
      mtSubcladeStats,
      mtMacroStats,
      mtPrimary: mtSubcladeStats.filter(s => s.tier === 'primary'),
      mtMinor: mtSubcladeStats.filter(s => s.tier === 'minor'),
      lowConfidenceY: yCalled < 5,
      lowConfidenceMt: mtCalled < 5,
      primaryCitationIds,
      primaryDois,
    });

    sliceTotalCohorts += list.length;
    sliceTotalIndividuals += totalN;
    sliceTotalY += yCalled;
    sliceTotalMt += mtCalled;
  }

  rows.sort((a, b) => b.totalIndividuals - a.totalIndividuals || a.horizonId.localeCompare(b.horizonId));

  return {
    slice,
    sliceMeta: PREHISTORIC_SLICE_META[slice],
    region: regionInfo.regionName,
    rows,
    sliceTotalCohorts,
    sliceTotalIndividuals,
    sliceTotalY,
    sliceTotalMt,
    uniqueCitationIds: [...allCitIds].sort(),
    uniqueDois: [...allDois].sort(),
  };
}

/** Compute empirical horizon tables across all six prehistoric slices in a single pass. */
export function computeAllPrehistoricHorizonTables(
  cohorts: readonly PrehistoricCohort[],
  options: EmpiricalHorizonTableOptions = {},
): Readonly<Record<PrehistoricSliceId, EmpiricalHorizonTableResult>> {
  return {
    S1_early_neolithic: computePrehistoricHorizonTable(cohorts, 'S1_early_neolithic', options),
    S1b_middle_neolithic: computePrehistoricHorizonTable(cohorts, 'S1b_middle_neolithic', options),
    S2_late_neolithic_copper: computePrehistoricHorizonTable(cohorts, 'S2_late_neolithic_copper', options),
    S3_early_bronze: computePrehistoricHorizonTable(cohorts, 'S3_early_bronze', options),
    S4_middle_bronze: computePrehistoricHorizonTable(cohorts, 'S4_middle_bronze', options),
    S5_late_bronze: computePrehistoricHorizonTable(cohorts, 'S5_late_bronze', options),
  };
}

/**
 * Compute support-masked empirical horizon territories and primary/secondary contact-zone tensors
 * (for cartographic stipple / diagonal-band rendering) via unified single-pass barrier-, ridge-,
 * and aridity-aware declustered Gaussian kernel evaluation across every viewport.
 */
export function computePrehistoricContactGrid(
  cohorts: readonly PrehistoricCohort[],
  slice: PrehistoricSliceId,
  regionOrBounds: PrehistoricAtlasRegionId | GeoBounds = 'eurasia',
  options: PrehistoricContactGridOptions = {},
): PrehistoricContactGridResult {
  const t0 = nowMs();
  const { regionName, mapRegion, bounds } = resolvePrehistoricRegionBounds(regionOrBounds);
  const defs = defaultSupportParams(regionName);
  const { cols, rows } = resolveValidatedGridSize(
    options.cols !== undefined || options.rows !== undefined
      ? { cols: options.cols ?? defs.cols, rows: options.rows ?? defs.rows }
      : undefined,
    { cols: defs.cols, rows: defs.rows },
    2,
  );
  const sigmaKm = options.sigmaKm ?? defs.sigmaKm;
  const minSupport = options.minSupport ?? 0.28;
  const featherTop = options.featherTop ?? minSupport * 1.65;
  const declusterDeg = options.declusterDeg ?? defs.declusterDeg;
  validateSupportKernelParams(sigmaKm, minSupport, featherTop, declusterDeg);

  const filtered = filterPrehistoricCohorts(cohorts, { slice, region: regionOrBounds });
  const table = computePrehistoricHorizonTable(filtered, slice, {
    region: regionOrBounds,
    minIndividuals: options.minHorizonIndividuals ?? 3,
  });
  const horizons = table.rows;
  const totalCells = cols * rows;
  const primaryHorizonIdx = new Int16Array(totalCells);
  const secondaryHorizonIdx = new Int16Array(totalCells);
  const secondaryWeight = new Uint8Array(totalCells);
  primaryHorizonIdx.fill(-1);
  secondaryHorizonIdx.fill(-1);

  if (horizons.length === 0 || filtered.length === 0) {
    const supportMask = computeEmpiricalSupportMask(filtered, regionOrBounds, slice, options);
    return {
      slice,
      region: regionName,
      bounds,
      cols: supportMask.cols,
      rows: supportMask.rows,
      supportMask,
      horizons,
      primaryHorizonIdx,
      secondaryHorizonIdx,
      secondaryWeight,
      contactCellCount: 0,
      pureCoreCellCount: 0,
      computeMs: Math.round((nowMs() - t0) * 100) / 100,
    };
  }

  const hzIndexById = new Map<string, number>();
  const sources: SourceSample[] = horizons.map((h, idx) => {
    hzIndexById.set(h.horizonId, idx);
    return {
      id: h.horizonId,
      label: h.horizonLabel,
      group: h.horizonId,
      coords: h.g25Centroid,
    };
  });

  const prepared = prepareCentroidSimplex(sources);
  const adcPenalty: AdcPenalty = options.adcPenalty ?? 0.25;
  const contactMin = options.contactMinSecondaryShare ?? 0.2;
  const contactMax = options.contactMaxSecondaryShare ?? 0.5001;
  const hzCount = horizons.length;

  const perSiteValues: (readonly number[])[] = filtered.map(c => {
    const ownIdx = hzIndexById.get(c.horizonId);
    const fit = solveCentroidSimplex(prepared, c.coords, adcPenalty);
    const vals = new Array<number>(hzCount).fill(0);
    for (let i = 0; i < fit.weights.length; i++) {
      vals[i] = fit.weights[i];
    }
    if (ownIdx !== undefined) {
      const dOwn = euclideanDistance(c.coords, horizons[ownIdx].g25Centroid);
      if (dOwn <= 0.03) {
        vals.fill(0);
        vals[ownIdx] = 1;
      }
    }
    return vals;
  });

  const enableBarrierImpedance = options.enableBarrierImpedance ?? true;
  const enableAridityDampening = options.enableAridityDampening ?? true;
  const aridPolys = enableAridityDampening ? getAridTundraBiomePolys() : [];
  const decAnchors = declusterSupportSites(filtered, declusterDeg, aridPolys, mapRegion, perSiteValues, hzCount);

  const baseLand = getCachedBaseLandMask(mapRegion, cols, rows, bounds);
  const cellAridGrid = enableAridityDampening
    ? getCachedCellAridIdx(regionName, cols, rows, bounds, aridPolys)
    : null;
  const cellBarrierGrid = getCachedCellBarrierMask(regionName, mapRegion, cols, rows, bounds);
  const supportScore = new Float32Array(totalCells);
  const nearestSampleKm = new Float32Array(totalCells);
  const effectiveN = new Float32Array(totalCells);
  const voidState = new Uint8Array(totalCells);
  const alphaSupport = new Float32Array(totalCells);

  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = 1 / (cols - 1);
  const invRowsM1 = 1 / (rows - 1);
  const colLons = new Float64Array(cols);
  const colCosLon = new Float64Array(cols);
  const colSinLon = new Float64Array(cols);
  for (let c = 0; c < cols; c++) {
    const lon = bounds.minLon + c * invColsM1 * lonSpan;
    const rLon = lon * DEG_TO_RAD;
    colLons[c] = lon;
    colCosLon[c] = Math.cos(rLon);
    colSinLon[c] = Math.sin(rLon);
  }

  let supportedLandCells = 0;
  let unsampledVoidCells = 0;
  let uninhabitedIslandCells = 0;
  let cremationDipCells = 0;
  let contactCellCount = 0;
  let pureCoreCellCount = 0;
  const chAccum = new Float64Array(hzCount);

  // Single fused (r, c) x anchor kernel pass computes empirical support mask AND horizon contact channels together.
  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - r * invRowsM1 * latSpan;
    const rLat = lat * DEG_TO_RAD;
    const cosLat = Math.cos(rLat);
    const uz = Math.sin(rLat);
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const idx = rowOff + c;
      if (baseLand[idx] === 0) {
        nearestSampleKm[idx] = Infinity;
        voidState[idx] = SUPPORT_VOID_OCEAN;
        continue;
      }
      const lon = colLons[c];
      const cell = evaluateSupportKernelAtPoint(
        lon,
        lat,
        decAnchors,
        mapRegion,
        slice,
        sigmaKm,
        minSupport,
        featherTop,
        enableBarrierImpedance,
        enableAridityDampening,
        aridPolys,
        cellAridGrid ? cellAridGrid[idx] : -1,
        cosLat * colCosLon[c],
        cosLat * colSinLon[c],
        uz,
        chAccum,
        hzCount,
        cellBarrierGrid[idx],
      );
      supportScore[idx] = cell.supportScore;
      nearestSampleKm[idx] = cell.nearestSampleKm;
      effectiveN[idx] = cell.effectiveN;
      voidState[idx] = cell.voidState;
      alphaSupport[idx] = cell.alphaSupport;

      if (cell.voidState === SUPPORT_VOID_SUPPORTED) supportedLandCells++;
      else if (cell.voidState === SUPPORT_VOID_UNINHABITED_ISLAND) uninhabitedIslandCells++;
      else if (cell.voidState === SUPPORT_VOID_CREMATION_DIP) cremationDipCells++;
      else unsampledVoidCells++;

      if (
        (cell.voidState === SUPPORT_VOID_SUPPORTED || cell.voidState === SUPPORT_VOID_CREMATION_DIP) &&
        cell.supportScore > 0
      ) {
        let sumPos = 0;
        let best1 = -1;
        let val1 = -1;
        let best2 = -1;
        let val2 = -1;
        for (let ch = 0; ch < hzCount; ch++) {
          const v = chAccum[ch];
          if (!Number.isFinite(v) || v <= 0) continue;
          sumPos += v;
          if (v > val1) {
            val2 = val1;
            best2 = best1;
            val1 = v;
            best1 = ch;
          } else if (v > val2) {
            val2 = v;
            best2 = ch;
          }
        }
        if (best1 >= 0 && sumPos > 0) {
          primaryHorizonIdx[idx] = best1;
          const w2 = best2 >= 0 ? val2 / sumPos : 0;
          if (best2 >= 0 && w2 >= contactMin && w2 <= contactMax) {
            secondaryHorizonIdx[idx] = best2;
            secondaryWeight[idx] = Math.round(w2 * 255);
            contactCellCount++;
          } else {
            pureCoreCellCount++;
          }
        }
      }
    }
  }

  uninhabitedIslandCells += snapUnsettledMicroIslands(
    voidState,
    baseLand,
    nearestSampleKm,
    supportScore,
    effectiveN,
    alphaSupport,
    cols,
    rows,
    bounds,
    slice,
  );

  const settledLandTotal = supportedLandCells + unsampledVoidCells + cremationDipCells;
  const elapsed = Math.round((nowMs() - t0) * 100) / 100;
  const supportMask: EmpiricalSupportMaskResult = {
    region: regionName,
    slice,
    bounds,
    cols,
    rows,
    sigmaKm,
    minSupport,
    featherTop,
    supportScore,
    nearestSampleKm,
    effectiveN,
    voidState,
    alphaSupport,
    siteCount: filtered.length,
    declusteredAnchorCount: decAnchors.length,
    supportedLandCells,
    unsampledVoidCells,
    uninhabitedIslandCells,
    cremationDipCells,
    supportedLandFraction: settledLandTotal > 0 ? supportedLandCells / settledLandTotal : 0,
    computeMs: elapsed,
  };

  return {
    slice,
    region: regionName,
    bounds,
    cols,
    rows,
    supportMask,
    horizons,
    primaryHorizonIdx,
    secondaryHorizonIdx,
    secondaryWeight,
    contactCellCount,
    pureCoreCellCount,
    computeMs: elapsed,
  };
}

// ============================================================================
// Deliverable 4: Deterministic T-1 -> T Empirical Migration Lineage Vectors
// ============================================================================

interface TimelineCluster {
  readonly id: string;
  readonly label: string;
  readonly slice: AtlasTimelineSliceId;
  readonly centroidLon: number;
  readonly centroidLat: number;
  readonly meanYearCe: number;
  readonly n: number;
  readonly g25Centroid: G25Vector;
  readonly yCalled: number;
  readonly yFreqs: Readonly<Record<string, number>>;
  readonly yMacroFreqs: Readonly<Record<string, number>>;
  readonly mtCalled: number;
  readonly mtFreqs: Readonly<Record<string, number>>;
  readonly citationIds: readonly string[];
  readonly citationDois: readonly string[];
}

const EPOCH_APPROX_YEAR: Readonly<Record<MapEpoch, number>> = {
  copper_bronze: -2200,
  iron_age: -500,
  migration: 400,
  medieval: 1100,
  modern: 1980,
};

function l1Turnover(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): number {
  const keys = new Set<string>([...Object.keys(a), ...Object.keys(b)]);
  let diffSum = 0;
  for (const k of keys) {
    diffSum += Math.abs((a[k] ?? 0) - (b[k] ?? 0));
  }
  return Math.min(1, Math.max(0, 0.5 * diffSum));
}

function logGammaInt(n: number): number {
  // Exact sum(ln(k)) for small integers; Stirling for large
  if (n <= 1) return 0;
  if (n <= 170) {
    let s = 0;
    for (let k = 2; k <= n; k++) s += Math.log(k);
    return s;
  }
  return n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n);
}

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logGammaInt(n) - logGammaInt(k) - logGammaInt(n - k);
}

/** One-sided Fisher exact p-value testing whether clade frequency rose in target vs baseline. */
function fisherExactIncreasePValue(
  baselineHits: number,
  baselineTotal: number,
  targetHits: number,
  targetTotal: number,
): number {
  const a = Math.max(0, Math.round(targetHits));
  const b = Math.max(0, Math.round(targetTotal) - a);
  const c = Math.max(0, Math.round(baselineHits));
  const d = Math.max(0, Math.round(baselineTotal) - c);
  const n1 = a + b;
  const n2 = c + d;
  const k = a + c;
  const n = n1 + n2;
  if (n1 <= 0 || n2 <= 0 || k <= 0 || k >= n) return 1;

  const denom = logChoose(n, n1);
  const maxA = Math.min(n1, k);
  let pSum = 0;
  for (let x = a; x <= maxA; x++) {
    const logP = logChoose(k, x) + logChoose(n - k, n1 - x) - denom;
    if (Number.isFinite(logP)) pSum += Math.exp(logP);
  }
  return Math.min(1, Math.max(0, pSum));
}

function extractTimelineClusters(
  slice: AtlasTimelineSliceId,
  prehistoricCohorts: readonly PrehistoricCohort[] | undefined,
  ancientCohorts: readonly AncientCohort[],
  modernPopulations: readonly ModernPopulation[],
  bounds: GeoBounds | null,
): readonly TimelineCluster[] {
  if (isPrehistoricSliceId(slice)) {
    if (!prehistoricCohorts || prehistoricCohorts.length === 0) return [];
    const table = computePrehistoricHorizonTable(prehistoricCohorts, slice, {
      region: bounds ?? 'world',
      minIndividuals: 3,
    });
    return table.rows.map(r => {
      const yFreqs = Object.create(null) as Record<string, number>;
      for (let i = 0; i < r.ySubcladeStats.length; i++) {
        yFreqs[r.ySubcladeStats[i].cladeId] = r.ySubcladeStats[i].share;
      }
      const yMacroFreqs = Object.create(null) as Record<string, number>;
      for (let i = 0; i < r.yMacroStats.length; i++) {
        yMacroFreqs[r.yMacroStats[i].cladeId] = r.yMacroStats[i].share;
      }
      const mtFreqs = Object.create(null) as Record<string, number>;
      for (let i = 0; i < r.mtMacroStats.length; i++) {
        mtFreqs[r.mtMacroStats[i].cladeId] = r.mtMacroStats[i].share;
      }
      return {
        id: r.horizonId,
        label: r.horizonLabel,
        slice,
        centroidLon: r.centroidLon,
        centroidLat: r.centroidLat,
        meanYearCe: r.dateMeanYearCe,
        n: r.totalIndividuals,
        g25Centroid: r.g25Centroid,
        yCalled: r.yCalledCount,
        yFreqs,
        yMacroFreqs,
        mtCalled: r.mtCalledCount,
        mtFreqs,
        citationIds: r.primaryCitationIds,
        citationDois: r.primaryDois,
      };
    });
  }

  if (slice === 'modern') {
    const byGroup = new Map<string, ModernPopulation[]>();
    for (let i = 0; i < modernPopulations.length; i++) {
      const m = modernPopulations[i];
      if (bounds && !pointInBounds(m.lon, m.lat, bounds)) continue;
      const scope = inferModernWorldScope(m);
      const key = `${scope}|${m.macroGroup}`;
      let list = byGroup.get(key);
      if (!list) {
        list = [];
        byGroup.set(key, list);
      }
      list.push(m);
    }

    const clusters: TimelineCluster[] = [];
    for (const [key, list] of byGroup.entries()) {
      let totalN = 0;
      let latSum = 0;
      let lonSinSum = 0;
      let lonCosSum = 0;
      const g25 = new Array<number>(G25_DIMENSIONS).fill(0);
      const yAcc = Object.create(null) as Record<string, number>;
      const mtAcc = Object.create(null) as Record<string, number>;
      let yCalled = 0;
      let mtCalled = 0;
      const citIds = new Set<string>();
      const dois = new Set<string>();

      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const w = Math.max(1, m.n ?? 1);
        totalN += w;
        latSum += m.lat * w;
        const rLon = m.lon * DEG_TO_RAD;
        lonSinSum += Math.sin(rLon) * w;
        lonCosSum += Math.cos(rLon) * w;
        for (let k = 0; k < G25_DIMENSIONS; k++) g25[k] += m.coords[k] * w;
        if (m.citationId) {
          citIds.add(m.citationId);
          const d = Object.hasOwn(G25_CITATIONS, m.citationId) ? G25_CITATIONS[m.citationId].doi : undefined;
          if (d) dois.add(d);
        }
        if (m.ySubcladeShares) {
          const yw = Math.min(w, 25);
          yCalled += yw;
          for (const [cl, sh] of Object.entries(m.ySubcladeShares)) {
            yAcc[cl] = (yAcc[cl] ?? 0) + sh * yw;
          }
        }
        const mtProf = m.mtSubcladeShares ?? getCoreModernMtDnaProfile(m.id)?.shares;
        if (mtProf) {
          const mw = Math.min(w, 25);
          mtCalled += mw;
          const rolled = rollupPrehistoricMtToMacro(mtProf);
          for (const [cl, sh] of Object.entries(rolled)) {
            mtAcc[cl] = (mtAcc[cl] ?? 0) + sh * mw;
          }
        }
      }

      if (totalN < 1) continue;
      const yFreqs = Object.create(null) as Record<string, number>;
      if (yCalled > 0) for (const [k, v] of Object.entries(yAcc)) yFreqs[k] = v / yCalled;
      const yMacroFreqs = yCalled > 0 ? rollupPrehistoricYToMacro(yFreqs) : (Object.create(null) as Record<string, number>);
      const mtFreqs = Object.create(null) as Record<string, number>;
      if (mtCalled > 0) for (const [k, v] of Object.entries(mtAcc)) mtFreqs[k] = v / mtCalled;

      clusters.push({
        id: `mod_${key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        label: list[0].macroGroup,
        slice,
        centroidLon: Math.round(circularMeanLonDeg(lonSinSum, lonCosSum) * 1000) / 1000,
        centroidLat: Math.round((latSum / totalN) * 1000) / 1000,
        meanYearCe: EPOCH_APPROX_YEAR.modern,
        n: totalN,
        g25Centroid: g25.map(v => v / totalN) as unknown as G25Vector,
        yCalled: Math.round(yCalled),
        yFreqs,
        yMacroFreqs,
        mtCalled: Math.round(mtCalled),
        mtFreqs,
        citationIds: [...citIds].slice(0, 4),
        citationDois: [...dois].slice(0, 4),
      });
    }
    return clusters;
  }

  // Historical ancient epochs (copper_bronze, iron_age, migration, medieval)
  const mtSites = getAadrAncientMtDnaSites().filter(s => s.epoch === slice);
  const byGroup = new Map<string, AncientCohort[]>();
  for (let i = 0; i < ancientCohorts.length; i++) {
    const c = ancientCohorts[i];
    if (!cohortMatchesEpoch(c, slice)) continue;
    if (bounds && !pointInBounds(c.lon, c.lat, bounds)) continue;
    const scope = inferAncientWorldScope(c);
    const key = `${scope}|${c.parentGroup}`;
    let list = byGroup.get(key);
    if (!list) {
      list = [];
      byGroup.set(key, list);
    }
    list.push(c);
  }

  const clusters: TimelineCluster[] = [];
  for (const [key, list] of byGroup.entries()) {
    let totalN = 0;
    let latSum = 0;
    let lonSinSum = 0;
    let lonCosSum = 0;
    const g25 = new Array<number>(G25_DIMENSIONS).fill(0);
    const yAcc = Object.create(null) as Record<string, number>;
    const mtAcc = Object.create(null) as Record<string, number>;
    let yCalled = 0;
    let mtCalled = 0;
    const citCounts = Object.create(null) as Record<string, number>;

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const w = Math.max(1, c.n);
      totalN += w;
      latSum += c.lat * w;
      const rLon = c.lon * DEG_TO_RAD;
      lonSinSum += Math.sin(rLon) * w;
      lonCosSum += Math.cos(rLon) * w;
      for (let k = 0; k < G25_DIMENSIONS; k++) g25[k] += c.coords[k] * w;
      citCounts[c.citationId] = (citCounts[c.citationId] ?? 0) + w;

      if (c.ySubcladeShares) {
        yCalled += w;
        for (const [cl, sh] of Object.entries(c.ySubcladeShares)) {
          yAcc[cl] = (yAcc[cl] ?? 0) + sh * w;
        }
      } else if (c.yHaplogroups.length > 0) {
        const share = 1 / c.yHaplogroups.length;
        yCalled += Math.min(w, 4);
        for (let j = 0; j < c.yHaplogroups.length; j++) {
          yAcc[c.yHaplogroups[j]] = (yAcc[c.yHaplogroups[j]] ?? 0) + share * Math.min(w, 4);
        }
      }
      if (c.mtSubcladeShares) {
        mtCalled += w;
        const rolled = rollupPrehistoricMtToMacro(c.mtSubcladeShares);
        for (const [cl, sh] of Object.entries(rolled)) {
          mtAcc[cl] = (mtAcc[cl] ?? 0) + sh * w;
        }
      }
    }

    if (totalN < 1) continue;
    const cLon = circularMeanLonDeg(lonSinSum, lonCosSum);
    const cLat = latSum / totalN;

    // Backfill empirical AADR ancient mtDNA from nearby same-epoch mtDNA sites respecting physical barriers
    if (mtCalled === 0) {
      for (let i = 0; i < mtSites.length; i++) {
        const ms = mtSites[i];
        if (crossesBiogeographicBarrier(cLon, cLat, ms.lon, ms.lat, 'world')) continue;
        if (geodesicKm(cLon, cLat, ms.lon, ms.lat) <= 450) {
          mtCalled += ms.n;
          const rolled = rollupPrehistoricMtToMacro(ms.mtSubcladeShares);
          for (const [cl, sh] of Object.entries(rolled)) {
            mtAcc[cl] = (mtAcc[cl] ?? 0) + sh * ms.n;
          }
        }
      }
    }

    const yFreqs = Object.create(null) as Record<string, number>;
    if (yCalled > 0) for (const [k, v] of Object.entries(yAcc)) yFreqs[k] = v / yCalled;
    const yMacroFreqs = yCalled > 0 ? rollupPrehistoricYToMacro(yFreqs) : (Object.create(null) as Record<string, number>);
    const mtFreqs = Object.create(null) as Record<string, number>;
    if (mtCalled > 0) for (const [k, v] of Object.entries(mtAcc)) mtFreqs[k] = v / mtCalled;

    const topCits = Object.entries(citCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
      .map(([id]) => id);
    const topDois = topCits
      .map(id => (Object.hasOwn(G25_CITATIONS, id) ? G25_CITATIONS[id].doi : undefined))
      .filter((d): d is string => Boolean(d));

    clusters.push({
      id: `${slice}_${key.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      label: list[0].parentGroup,
      slice,
      centroidLon: Math.round(cLon * 1000) / 1000,
      centroidLat: Math.round(cLat * 1000) / 1000,
      meanYearCe: EPOCH_APPROX_YEAR[slice],
      n: totalN,
      g25Centroid: g25.map(v => v / totalN) as unknown as G25Vector,
      yCalled: Math.round(yCalled),
      yFreqs,
      yMacroFreqs,
      mtCalled: Math.round(mtCalled),
      mtFreqs,
      citationIds: topCits,
      citationDois: topDois,
    });
  }
  return clusters;
}

/**
 * Harmonize prehistoric (`S1..S5`) and historical/modern (`datasets.ts`) Y-DNA subclade names
 * onto a shared canonical phylogenetic namespace so cross-boundary `S5 -> iron_age` turnover and
 * clade-continuity checks compare identical paternal lineages rather than string aliases.
 */
function canonicalizeTimelineYClade(clade: string, crossBoundary: boolean): string {
  // Align SNP-suffixed core datasets.ts labels with prehistoric shard labels
  if (clade === 'O2-M122' || clade === 'O2') return 'O2';
  if (clade === 'O1a-M119' || clade === 'O1a') return 'O1a';
  if (clade === 'O1b-M268' || clade === 'O1b') return 'O1b';
  if (clade === 'C2-M217' || clade === 'C2') return 'C2';
  if (clade === 'C1-F3393' || clade === 'C1*' || (crossBoundary && clade === 'C1a2')) return 'C1*';
  if (clade === 'H-M69' || clade === 'H1a') return 'H-M69';
  if (clade === 'R2-M479' || clade === 'R2') return 'R2';
  if (clade === 'L-M20' || clade === 'L') return 'L';
  if (clade === 'Q-M3' || clade === 'Q-M242' || clade === 'Q') return 'Q';
  if (clade === 'D1a-M174' || clade === 'D') return 'D';
  if (clade === 'A-M13' || clade === 'A') return 'A';
  if (clade === 'B-M60' || clade === 'B') return 'B';
  if (clade === 'E-M2' || clade === 'E1b1a') return 'E1b1a';
  if (
    clade === 'E-Other' ||
    clade === 'E-M78' ||
    clade === 'E-V13' ||
    clade === 'E-M123' ||
    clade === 'E1b1b'
  ) {
    return crossBoundary ? 'E1b1b' : clade;
  }
  if (crossBoundary) {
    // Harmonize resolution differences across S5 (prehistoric) -> iron_age (core datasets.ts)
    if (
      clade === 'I2a1' ||
      clade === 'I2a2' ||
      clade === 'I2a2-L699' ||
      clade === 'I2a2a-M223' ||
      clade === 'I2a-L621' ||
      clade === 'I2a1a-M26' ||
      clade === 'I2*'
    ) {
      return 'I2a';
    }
    if (
      clade === 'R1a-M417' ||
      clade === 'R1a-Z280' ||
      clade === 'R1a-M458' ||
      clade === 'R1a-Z284' ||
      clade === 'R1a*'
    ) {
      return 'R1a-M417';
    }
    if (clade === 'R1b-Other' || clade === 'R1b-L51' || clade === 'R1b-P312' || clade === 'R1b-M269' || clade === 'R1b*') {
      return 'R1b-L51/M269';
    }
    if (clade === 'G*') return 'G';
    if (clade === 'J2*') return 'J2';
    if (clade === 'N*') return 'N1c-Tat';
  }
  return clade;
}

function normalizeYFreqsForComparison(
  freqs: Readonly<Record<string, number>>,
  crossBoundary: boolean,
): Readonly<Record<string, number>> {
  const acc = Object.create(null) as Record<string, number>;
  let total = 0;
  for (const [k, v] of Object.entries(freqs)) {
    if (!Number.isFinite(v) || v <= 0) continue;
    const ck = canonicalizeTimelineYClade(k, crossBoundary);
    acc[ck] = (acc[ck] ?? 0) + v;
    total += v;
  }
  if (total <= 0) return acc;
  if (Math.abs(total - 1) > 1e-6) {
    for (const k of Object.keys(acc)) acc[k] /= total;
  }
  return acc;
}

function buildCurvedSpline(
  srcLon: number,
  srcLat: number,
  dstLon: number,
  dstLat: number,
  siblingIndex: number,
): {
  readonly controlPoint: readonly [number, number];
  readonly splinePoints: readonly (readonly [number, number])[];
} {
  const dx = wrapLonDelta(dstLon - srcLon);
  const dy = dstLat - srcLat;
  const chordDeg = Math.hypot(dx, dy);
  const midLon = srcLon + dx * 0.5;
  const midLat = srcLat + dy * 0.5;

  let ctrlLon = midLon;
  let ctrlLat = midLat;
  if (chordDeg > 1e-4) {
    const nx = -dy / chordDeg;
    const ny = dx / chordDeg;
    const sign = siblingIndex % 2 === 0 ? 1 : -1;
    const bowDeg = Math.min(3.8, Math.max(0.6, chordDeg * 0.16));
    const cand1Lon = midLon + nx * bowDeg * sign;
    const cand1Lat = Math.max(-85, Math.min(85, midLat + ny * bowDeg * sign));
    const cand2Lon = midLon - nx * bowDeg * sign;
    const cand2Lat = Math.max(-85, Math.min(85, midLat - ny * bowDeg * sign));

    // Prefer the curve side that incurs lower topographic mountain-ridge impedance
    const pen1 =
      ridgeImpedanceKm(srcLon, srcLat, cand1Lon, cand1Lat) +
      ridgeImpedanceKm(cand1Lon, cand1Lat, dstLon, dstLat);
    const pen2 =
      ridgeImpedanceKm(srcLon, srcLat, cand2Lon, cand2Lat) +
      ridgeImpedanceKm(cand2Lon, cand2Lat, dstLon, dstLat);
    if (pen2 < pen1) {
      ctrlLon = cand2Lon;
      ctrlLat = cand2Lat;
    } else {
      ctrlLon = cand1Lon;
      ctrlLat = cand1Lat;
    }
  }

  const samples = 13;
  const pts: (readonly [number, number])[] = new Array(samples);
  for (let i = 0; i < samples; i++) {
    if (i === 0) {
      pts[i] = [Math.round(srcLon * 1000) / 1000, Math.round(srcLat * 1000) / 1000];
      continue;
    }
    if (i === samples - 1) {
      pts[i] = [Math.round(dstLon * 1000) / 1000, Math.round(dstLat * 1000) / 1000];
      continue;
    }
    const t = i / (samples - 1);
    const omt = 1 - t;
    const lon = wrapLonDelta(omt * omt * srcLon + 2 * omt * t * ctrlLon + t * t * (srcLon + dx));
    const lat = Math.max(-85, Math.min(85, omt * omt * srcLat + 2 * omt * t * ctrlLat + t * t * dstLat));
    pts[i] = [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000];
  }
  const wrappedCtrlLon = wrapLonDelta(ctrlLon);
  return {
    controlPoint: [Math.round(wrappedCtrlLon * 1000) / 1000, Math.round(ctrlLat * 1000) / 1000],
    splinePoints: pts,
  };
}

/**
 * Deterministic `T-1 -> T` empirical migration and continuity lineage solver across consecutive
 * slices (`S1 -> S1b -> S2 -> S3 -> S4 -> S5 -> iron_age -> migration -> medieval -> modern`).
 * Computes autosomal G25 admixture shares, Y-DNA vs mtDNA turnover, male/female sex-bias ratios,
 * exact one-sided Fisher support p-values, barrier-aware Bezier splines, and primary DOIs.
 */
const TIMELINE_SLICE_ORDER: Readonly<Record<AtlasTimelineSliceId, number>> = {
  S1_early_neolithic: 0,
  S1b_middle_neolithic: 1,
  S2_late_neolithic_copper: 2,
  S3_early_bronze: 3,
  copper_bronze: 3.5,
  S4_middle_bronze: 4,
  S5_late_bronze: 5,
  iron_age: 6,
  migration: 7,
  medieval: 8,
  modern: 9,
};

export function computeLineageVectors(options: ComputeLineageVectorsOptions): LineageTransitionResult {
  const t0 = nowMs();
  const fromRank = Object.hasOwn(TIMELINE_SLICE_ORDER, options.fromSlice)
    ? TIMELINE_SLICE_ORDER[options.fromSlice]
    : -1;
  const toRank = Object.hasOwn(TIMELINE_SLICE_ORDER, options.toSlice)
    ? TIMELINE_SLICE_ORDER[options.toSlice]
    : -1;
  if (fromRank < 0 || toRank < 0 || fromRank >= toRank) {
    throw new RangeError(
      `computeLineageVectors requires strictly forward chronology (got ${String(options.fromSlice)} -> ${String(options.toSlice)})`,
    );
  }
  const regionInfo = options.region
    ? resolvePrehistoricRegionBounds(options.region)
    : { regionName: 'world' as const, mapRegion: 'world' as MapRegionId, bounds: null };
  const ancientCohorts = options.ancientCohorts ?? ANCIENT_COHORTS;
  const modernPopulations = options.modernPopulations ?? MODERN_POPULATIONS;
  const minAdmixtureShare = options.minAdmixtureShare ?? 0.15;
  const maxVectors = options.maxVectors ?? 24;
  const includeContinuity = options.includeContinuity ?? true;
  const adcPenalty = options.adcPenalty ?? 0.25;
  const crossBoundary = isPrehistoricSliceId(options.fromSlice) !== isPrehistoricSliceId(options.toSlice);

  const sources = extractTimelineClusters(
    options.fromSlice,
    options.prehistoricCohorts,
    ancientCohorts,
    modernPopulations,
    regionInfo.bounds,
  );
  const targets = extractTimelineClusters(
    options.toSlice,
    options.prehistoricCohorts,
    ancientCohorts,
    modernPopulations,
    regionInfo.bounds,
  );

  const srcYCache = new Map<string, Readonly<Record<string, number>>>();
  const getNormY = (cl: TimelineCluster): Readonly<Record<string, number>> => {
    const k = `${cl.slice}|${cl.id}`;
    const hit = srcYCache.get(k);
    if (hit) return hit;
    const norm = normalizeYFreqsForComparison(cl.yFreqs, crossBoundary);
    srcYCache.set(k, norm);
    return norm;
  };

  const vectors: LineageVector[] = [];

  for (let ti = 0; ti < targets.length; ti++) {
    const tgt = targets[ti];
    const tgtY = getNormY(tgt);

    // Collect reachable T-1 candidate sources respecting biogeographic barriers and travel radius
    const reachable: { readonly cluster: TimelineCluster; readonly distKm: number; readonly effDistKm: number }[] = [];
    for (let si = 0; si < sources.length; si++) {
      const src = sources[si];
      if (crossesBiogeographicBarrier(src.centroidLon, src.centroidLat, tgt.centroidLon, tgt.centroidLat, regionInfo.mapRegion)) {
        continue;
      }
      const dKm = geodesicKm(src.centroidLon, src.centroidLat, tgt.centroidLon, tgt.centroidLat);
      if (dKm > 4200) continue;
      const effDistKm = dKm + ridgeImpedanceKm(src.centroidLon, src.centroidLat, tgt.centroidLon, tgt.centroidLat);
      reachable.push({ cluster: src, distKm: dKm, effDistKm });
    }
    if (reachable.length === 0) continue;

    // Closest ridge-penalized local T-1 predecessor (<= 650 km, or <= 1,150 km on open corridors with G25 dist < 0.04)
    // serves as counterfactual baseline so trans-Caucasus Maykop cannot become Pontic Yamnaya's baseline.
    let localBaseline: TimelineCluster | null = null;
    let bestLocalScore = Infinity;
    for (let i = 0; i < reachable.length; i++) {
      const r = reachable[i];
      const g25Dist = euclideanDistance(r.cluster.g25Centroid, tgt.g25Centroid);
      const qualifies = r.effDistKm <= 650 || (r.effDistKm <= 1150 && g25Dist < 0.04);
      if (!qualifies) continue;
      const score = r.effDistKm + g25Dist * 4000;
      if (score < bestLocalScore) {
        bestLocalScore = score;
        localBaseline = r.cluster;
      }
    }

    const srcPops: SourceSample[] = reachable.map(r => ({
      id: r.cluster.id,
      label: r.cluster.label,
      group: r.cluster.id,
      coords: r.cluster.g25Centroid,
    }));
    const prepared = prepareCentroidSimplex(srcPops);
    const fit = solveCentroidSimplex(prepared, tgt.g25Centroid, adcPenalty);

    let siblingIdx = 0;
    for (let s = 0; s < fit.weights.length; s++) {
      const shareVal = fit.weights[s];
      if (shareVal < minAdmixtureShare) continue;
      const entry = reachable[s];
      if (!entry) continue;
      const src = entry.cluster;
      const srcY = getNormY(src);
      const dKm = entry.distKm;

      const isPulse = dKm >= 250 && (localBaseline === null || localBaseline.id !== src.id);
      if (!isPulse && !includeContinuity) continue;

      // Never substitute incoming migration source `src` as a fake pre-migration local baseline
      const hasValidBaseline = isPulse ? localBaseline !== null : true;
      const baseline = isPulse ? localBaseline : (localBaseline ?? src);
      const baseY = baseline ? getNormY(baseline) : null;

      // Compute Y-DNA and mtDNA turnover at matched macro-haplogroup granularity (eliminating
      // Data Processing Inequality inflation from comparing 56 deep Y subclades against 30 mt macros)
      const yTurnover =
        hasValidBaseline && baseline && tgt.yCalled >= 3 && baseline.yCalled >= 3
          ? l1Turnover(tgt.yMacroFreqs, baseline.yMacroFreqs)
          : 0;
      const mtTurnover =
        hasValidBaseline && baseline && tgt.mtCalled >= 3 && baseline.mtCalled >= 3
          ? l1Turnover(tgt.mtFreqs, baseline.mtFreqs)
          : 0;

      // Identify strongest incoming Y-DNA subclade (strictly gain > 0 for pulses with local baseline)
      let dominantYClade: string | null = null;
      let yFrom = 0;
      let yTo = 0;
      let bestGain = -Infinity;
      for (const [clade, srcFreq] of Object.entries(srcY)) {
        if (srcFreq < 0.08) continue;
        const tgtFreq = tgtY[clade] ?? 0;
        if (tgtFreq < 0.08) continue;
        if (isPulse) {
          if (hasValidBaseline && baseY) {
            const baseFreq = baseY[clade] ?? 0;
            const gain = tgtFreq - baseFreq;
            if (gain > 0 && gain > bestGain) {
              bestGain = gain;
              dominantYClade = clade;
              yFrom = baseFreq;
              yTo = tgtFreq;
            }
          } else if (tgtFreq > bestGain) {
            bestGain = tgtFreq;
            dominantYClade = clade;
            yFrom = 0;
            yTo = tgtFreq;
          }
        } else if (tgtFreq > bestGain) {
          bestGain = tgtFreq;
          dominantYClade = clade;
          yFrom = srcFreq;
          yTo = tgtFreq;
        }
      }

      const yShiftPValue =
        dominantYClade && isPulse && hasValidBaseline && baseline && tgt.yCalled >= 3 && baseline.yCalled >= 3
          ? Math.round(
              fisherExactIncreasePValue(
                yFrom * baseline.yCalled,
                baseline.yCalled,
                yTo * tgt.yCalled,
                tgt.yCalled,
              ) * 10000,
            ) / 10000
          : null;

      let sexBiasRatio: number | null = null;
      let sexBiasDirection: SexBiasDirection = 'insufficient_uniparental';
      if (
        hasValidBaseline &&
        baseline &&
        tgt.yCalled >= 3 &&
        baseline.yCalled >= 3 &&
        tgt.mtCalled >= 3 &&
        baseline.mtCalled >= 3
      ) {
        const ratio = (yTurnover + 0.05) / (mtTurnover + 0.05);
        sexBiasRatio = Math.round(ratio * 1000) / 1000;
        if (ratio > 1.35) sexBiasDirection = 'male_biased';
        else if (ratio < 0.75) sexBiasDirection = 'female_biased';
        else sexBiasDirection = 'balanced';
      }

      const supportingN = src.n + tgt.n;
      const sampleFactor = Math.min(1, Math.log10(1 + supportingN) / 2.2);
      const fitQuality = Math.max(0, 1 - fit.distance / 0.12);
      const yBonus = dominantYClade && isPulse && hasValidBaseline && yTo - yFrom >= 0.15 ? 0.18 : 0;
      const confidenceScore =
        Math.round(Math.min(1, Math.max(0.05, shareVal * 0.55 + fitQuality * 0.27 + sampleFactor * 0.18 + yBonus)) * 1000) /
        1000;

      const { controlPoint, splinePoints } = buildCurvedSpline(
        src.centroidLon,
        src.centroidLat,
        tgt.centroidLon,
        tgt.centroidLat,
        siblingIdx++,
      );

      const citIds = [...new Set([...src.citationIds, ...tgt.citationIds])].slice(0, 6);
      const citDois = [...new Set([...src.citationDois, ...tgt.citationDois])].slice(0, 6);

      vectors.push({
        id: `${options.fromSlice}__${src.id}__to__${options.toSlice}__${tgt.id}`,
        fromSlice: options.fromSlice,
        toSlice: options.toSlice,
        kind: isPulse ? 'pulse_migration' : 'continuity',
        sourceHorizonId: src.id,
        sourceHorizonLabel: src.label,
        targetHorizonId: tgt.id,
        targetHorizonLabel: tgt.label,
        sourceCoords: [src.centroidLon, src.centroidLat],
        targetCoords: [tgt.centroidLon, tgt.centroidLat],
        controlPoint,
        splinePoints,
        distanceKm: Math.round(dKm),
        admixtureShare: Math.round(shareVal * 10000) / 10000,
        autosomalDistance: Math.round(fit.distance * 100000) / 100000,
        yTurnover: Math.round(yTurnover * 10000) / 10000,
        mtTurnover: Math.round(mtTurnover * 10000) / 10000,
        sexBiasRatio,
        sexBiasDirection,
        dominantYClade,
        yCladeFromShare: Math.round(yFrom * 10000) / 10000,
        yCladeToShare: Math.round(yTo * 10000) / 10000,
        yShiftPValue,
        sourceSampleCount: src.n,
        targetSampleCount: tgt.n,
        supportingSampleCount: supportingN,
        confidenceScore,
        citationIds: citIds,
        citationDois: citDois,
      });
    }
  }

  vectors.sort(
    (a, b) =>
      b.confidenceScore - a.confidenceScore ||
      b.admixtureShare - a.admixtureShare ||
      a.id.localeCompare(b.id),
  );
  const trimmed = maxVectors > 0 ? vectors.slice(0, maxVectors) : vectors;

  let pulseCount = 0;
  let continuityCount = 0;
  const allDois = new Set<string>();
  for (let i = 0; i < trimmed.length; i++) {
    const v = trimmed[i];
    if (v.kind === 'pulse_migration') pulseCount++;
    else continuityCount++;
    for (let di = 0; di < v.citationDois.length; di++) allDois.add(v.citationDois[di]);
  }

  return {
    fromSlice: options.fromSlice,
    toSlice: options.toSlice,
    region: regionInfo.regionName,
    sourceClusterCount: sources.length,
    targetClusterCount: targets.length,
    vectors: trimmed,
    pulseCount,
    continuityCount,
    uniqueDois: [...allDois].sort(),
    computeMs: Math.round((nowMs() - t0) * 100) / 100,
  };
}

/**
 * Compute all nine consecutive empirical lineage transitions across the full ten-stage timeline
 * (`S1 -> S1b -> S2 -> S3 -> S4 -> S5 -> iron_age -> migration -> medieval -> modern`).
 */
export function computeFullTimelineLineageVectors(options: {
  readonly prehistoricCohorts: readonly PrehistoricCohort[];
  readonly ancientCohorts?: readonly AncientCohort[];
  readonly modernPopulations?: readonly ModernPopulation[];
  readonly region?: PrehistoricAtlasRegionId | GeoBounds;
  readonly minAdmixtureShare?: number;
  readonly maxVectorsPerStep?: number;
  readonly includeContinuity?: boolean;
  readonly adcPenalty?: AdcPenalty;
}): readonly LineageTransitionResult[] {
  const results: LineageTransitionResult[] = [];
  for (let i = 0; i + 1 < ATLAS_TIMELINE_SLICE_IDS.length; i++) {
    results.push(
      computeLineageVectors({
        fromSlice: ATLAS_TIMELINE_SLICE_IDS[i],
        toSlice: ATLAS_TIMELINE_SLICE_IDS[i + 1],
        prehistoricCohorts: options.prehistoricCohorts,
        ancientCohorts: options.ancientCohorts,
        modernPopulations: options.modernPopulations,
        region: options.region,
        minAdmixtureShare: options.minAdmixtureShare,
        maxVectors: options.maxVectorsPerStep ?? 18,
        includeContinuity: options.includeContinuity ?? true,
        adcPenalty: options.adcPenalty,
      }),
    );
  }
  return results;
}
