import type {
  AdcPenalty,
  AncientCohort,
  CoLocatedSibling,
  GeoBounds,
  GranularityMode,
  HaplogroupGranularity,
  HaplogroupMapPoint,
  MapAncestryPiePoint,
  MapEpoch,
  MapRegionId,
  ModelPresetId,
  ModernPopulation,
  PopulationLayerId,
  PopulationLayerRenderMode,
  WorldScopeId,
} from './types.js';
import { isAlternativeModernComposite } from './alternativeModernEras.js';
import { parseDateRangeMidpointCe } from './chronology.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import {
  computeHaplogroupMapPoints,
  getHaplogroupEntry,
  getHaplogroupKey,
  YDNA_INTERPRETIVE_CAVEAT,
} from './haplogroups.js';
import {
  computeMtDnaMapPoints,
  getMtDnaEntry,
  getMtDnaKey,
  MTDNA_INTERPRETIVE_CAVEAT,
} from './mtdna.js';
import {
  collapseCoLocatedAnchors,
  effectiveAnchorN,
  filterModernSurfaceAnchors,
  solveMultiChannelKrigingGrids,
  type CoLocatedAnchorAnnotation,
  type MultiChannelAnchor,
} from './kriging.js';
import {
  buildGroupCentroids,
  cohortMatchesEpoch,
  computeMapAncestryPies,
  euclideanDistance,
  listEpochGroups,
} from './solver.js';
import { CANONICAL_GROUP_SWATCHES } from './territories.js';
import {
  applyPreSettlementIslandMask,
  crossesBiogeographicBarrier,
  indexPolygons,
  isEuropeanLandOutsideMena,
  isNonEuropeanMedShore,
  isPointOnLand,
  MAP_REGION_BOUNDS,
  polygonsForRegion,
  resolveSettlementEpoch,
  type SettlementEpochId,
} from './worldGeo.js';
import {
  buildEmptyChannelGrids,
  filterUniparentalPointsForLayer,
  isRgbSiteInLayerBounds,
  resolveLayerRenderMode,
  resolveSafePopulationLayer,
  selectPaddedPointsForLayer,
} from './populationLayers.js';
import {
  classifyPopulationLayer,
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  isExcludedNonMenaCohort,
  isMinorityDiasporaEnclave,
  MODERN_SUBGROUP_TO_PARENT,
} from './worldScopes.js';

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

/** Ordered chronological epoch progression from Copper and Bronze Age through Modern. */
export const CHRONOLOGICAL_EPOCHS: readonly MapEpoch[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'modern',
];

const DEFAULT_MAP_GRID = { cols: 144, rows: 92 } as const;
const DEFAULT_GLOBAL_MAP_GRID = { cols: 200, rows: 120 } as const;
const DEFAULT_ATLAS_GRID = { cols: 120, rows: 76 } as const;
const DEFAULT_CLUSTER_RADIUS_DEG = 0.55;
const MAX_INBOUNDS_NNLS_SITES = 720;

export const RGB_BLEND_METHODOLOGY_NOTE =
  'Default Affinity mode computes continuous 25D G25 genetic affinity (distance-decayed, p05-to-p95 contrast-stretched across visible anchors) for 1 to 4 selected groups, eliminating multi-group simplex cannibalization; optional Admixture (%) mode maps per-site NNLS shares. Both modes collapse co-located sites and interpolate via shared-LU declustered Ordinary Kriging over Natural Earth 1:50m land polygons.';

export const HYBRID_TERRITORY_METHODOLOGY_NOTE =
  'Top-two interpolated group shares are classified at each Natural Earth 1:50m land cell. Cells render as solid when the lead margin is at least 16 percentage points or the secondary share is below 22%, and as two-color striped hybrid contact zones where the secondary share is at least 22% with a lead margin below 16 percentage points.';

export const PREDOMINANT_YDNA_METHODOLOGY_NOTE =
  'Active Y-DNA clades are collapsed across co-located sites via sample-size-weighted empirical frequency (mean) pooling and interpolated by declustered Ordinary Kriging across Natural Earth 1:50m land cells. Cells render as two-color hatched transition zones where the secondary clade reaches at least 20% with a lead margin below 15 percentage points.';

export const PREDOMINANT_MTDNA_METHODOLOGY_NOTE =
  'Active maternal mtDNA clades are collapsed across co-located sites via sample-size-weighted empirical frequency (mean) pooling and interpolated by declustered Ordinary Kriging across Natural Earth 1:50m land cells. Cells render as two-color hatched transition zones where the secondary clade reaches at least 20% with a lead margin below 15 percentage points.';

export const AUTOSOMAL_ATLAS_CAVEAT =
  'Autosomal migration arrows connect share-weighted regional peaks across dated archaeological horizons using cited ancient and modern cohorts. Arrows summarize population-level demographic shifts and sampling centers rather than literal individual travel routes or strict linguistic conquests.';

export const YDNA_ATLAS_CAVEAT =
  `${YDNA_INTERPRETIVE_CAVEAT} Chronological arrows connect frequency-weighted regional sampling centroids across dated epochs rather than literal individual travel corridors.`;

export const MTDNA_ATLAS_CAVEAT =
  `${MTDNA_INTERPRETIVE_CAVEAT} Chronological arrows connect frequency-weighted maternal sampling centroids across dated epochs rather than literal individual travel corridors.`;

interface SwatchPair {
  readonly color: string;
  readonly ink: string;
}

const NAMED_ADVANCED_SWATCHES: Readonly<Record<string, SwatchPair>> = CANONICAL_GROUP_SWATCHES;

const FALLBACK_SWATCHES: readonly SwatchPair[] = [
  { color: '#1d4ed8', ink: '#ffffff' },
  { color: '#15803d', ink: '#ffffff' },
  { color: '#b91c1c', ink: '#ffffff' },
  { color: '#b45309', ink: '#ffffff' },
  { color: '#7e22ce', ink: '#ffffff' },
  { color: '#0f766e', ink: '#ffffff' },
  { color: '#a21caf', ink: '#ffffff' },
  { color: '#0369a1', ink: '#ffffff' },
  { color: '#4d7c0f', ink: '#ffffff' },
  { color: '#9f1239', ink: '#ffffff' },
  { color: '#4338ca', ink: '#ffffff' },
  { color: '#c2410c', ink: '#ffffff' },
  { color: '#0e7490', ink: '#ffffff' },
  { color: '#6d28d9', ink: '#ffffff' },
  { color: '#334155', ink: '#ffffff' },
];

const RGB_CANONICAL_QUAD: readonly string[] = ['#2563eb', '#16a34a', '#dc2626', '#f59e0b'];
const RGB_CANONICAL_TRIAD: readonly string[] = ['#2563eb', '#16a34a', '#dc2626'];
const RGB_CANONICAL_PAIR: readonly string[] = ['#2563eb', '#dc2626'];

function swatchForGroup(
  key: string,
  idx: number,
  lineage?: 'ydna' | 'mtdna',
): SwatchPair {
  if (lineage === 'mtdna') {
    const mtEntry = getMtDnaEntry(key);
    if (mtEntry) return { color: mtEntry.color, ink: mtEntry.ink };
  } else {
    const yEntry = getHaplogroupEntry(key);
    if (yEntry) return { color: yEntry.color, ink: yEntry.ink };
  }
  if (Object.hasOwn(NAMED_ADVANCED_SWATCHES, key)) {
    return NAMED_ADVANCED_SWATCHES[key];
  }
  return FALLBACK_SWATCHES[idx % FALLBACK_SWATCHES.length];
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return [100, 116, 139];
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return [100, 116, 139];
  return [r, g, b];
}

function hexColorDistance(a: string, b: string): number {
  const [r1, g1, b1] = parseHexRgb(a);
  const [r2, g2, b2] = parseHexRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

function pickPerceptualChannelColors(keys: readonly string[]): readonly string[] {
  const named = keys.map((k, idx) => swatchForGroup(k, idx).color);
  if (keys.length <= 1) return named;
  let minPairDist = Infinity;
  for (let i = 0; i < named.length; i++) {
    for (let j = i + 1; j < named.length; j++) {
      const d = hexColorDistance(named[i], named[j]);
      if (d < minPairDist) minPairDist = d;
    }
  }
  const threshold = keys.length >= 4 ? 85 : 95;
  if (minPairDist >= threshold) return named;
  if (keys.length === 2) return RGB_CANONICAL_PAIR;
  if (keys.length === 3) return RGB_CANONICAL_TRIAD;
  return RGB_CANONICAL_QUAD.slice(0, keys.length);
}

/** Canonical two-group hybrid contact zone label formatter. */
export function formatHybridLabel(primaryKey: string, secondaryKey: string): string {
  return `${primaryKey} / ${secondaryKey}`;
}

/** Shared collision-ready territory or Y-DNA cluster label anchor sorted largest-first. */
export interface TerritoryLabelAnchor {
  readonly key: string;
  readonly label: string;
  readonly isHybrid: boolean;
  readonly primaryKey: string;
  readonly secondaryKey: string | null;
  readonly lat: number;
  readonly lon: number;
  readonly cellCount: number;
  readonly meanShare: number;
  readonly parentGroup: string;
  readonly color: string;
  readonly secondaryColor: string | null;
}

export type RgbBlendMetric = 'affinity' | 'admixture';

export interface RgbBlendMapOptions {
  readonly granularity?: GranularityMode;
  readonly metric?: RgbBlendMetric;
  readonly presetId?: ModelPresetId;
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly populationLayer?: PopulationLayerId;
  readonly adcPenalty?: AdcPenalty;
  readonly knownGroupPinning?: boolean;
  readonly gridSize?: { readonly cols: number; readonly rows: number };
  readonly clusterRadiusDeg?: number;
  readonly cohorts?: readonly AncientCohort[];
  readonly populations?: readonly ModernPopulation[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
}

export interface RgbBlendMapPoint {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly n?: number;
  readonly groupLabel: string;
  readonly dateRange?: string;
  readonly citationId?: string;
  readonly distance: number;
  readonly shares: Readonly<Record<string, number>>;
  readonly channelShares: readonly number[];
  readonly channelDistances?: readonly number[];
  readonly totalSelectedShare: number;
  readonly isClusterWinner: boolean;
  readonly clusterRank: number;
  readonly coLocatedSiblings?: readonly CoLocatedSibling[];
}

export interface RgbBlendMapResult {
  readonly epoch: MapEpoch;
  readonly sourceBasis: MapEpoch;
  readonly granularity: GranularityMode;
  readonly metric: RgbBlendMetric;
  readonly region: MapRegionId;
  readonly worldScope: WorldScopeId;
  readonly populationLayer?: PopulationLayerId;
  readonly renderMode?: PopulationLayerRenderMode;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly groupKeys: readonly string[];
  readonly defaultColors: readonly string[];
  readonly channelGrids: readonly Float32Array[];
  readonly totalWeightGrid: Float32Array;
  readonly landMask: Uint8Array;
  readonly points: readonly RgbBlendMapPoint[];
  readonly methodologyNote: string;
  readonly elapsedMs: number;
}

export interface HybridTerritoryMapOptions {
  readonly granularity?: GranularityMode;
  readonly presetId?: ModelPresetId;
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly populationLayer?: PopulationLayerId;
  readonly excludedGroups?: ReadonlySet<string> | readonly string[];
  readonly addedGroups?: readonly string[];
  readonly adcPenalty?: AdcPenalty;
  readonly knownGroupPinning?: boolean;
  readonly gridSize?: { readonly cols: number; readonly rows: number };
  readonly clusterRadiusDeg?: number;
  readonly hybridMinSecondaryShare?: number;
  readonly hybridMaxLeadGap?: number;
  readonly pluralityMaxPrimaryShare?: number;
  readonly pluralityMinSecondaryShare?: number;
  readonly cohorts?: readonly AncientCohort[];
  readonly populations?: readonly ModernPopulation[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
}

export interface HybridTerritoryGroupEntry {
  readonly index: number;
  readonly key: string;
  readonly label: string;
  readonly parentGroup: string;
  readonly color: string;
  readonly ink: string;
  readonly solidCellCount: number;
  readonly hybridCellCount: number;
  readonly totalCellCount: number;
  readonly meanShare: number;
  readonly siteCount: number;
}

export interface HybridZoneSummary {
  readonly key: string;
  readonly hybridLabel: string;
  readonly primaryKey: string;
  readonly secondaryKey: string;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly cellCount: number;
  readonly meanPrimaryShare: number;
  readonly meanSecondaryShare: number;
}

export interface HybridTerritoryMapResult {
  readonly epoch: MapEpoch;
  readonly sourceBasis: MapEpoch;
  readonly granularity: GranularityMode;
  readonly region: MapRegionId;
  readonly worldScope: WorldScopeId;
  readonly populationLayer?: PopulationLayerId;
  readonly renderMode?: PopulationLayerRenderMode;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly primaryIdx: Int16Array;
  readonly secondaryIdx: Int16Array;
  readonly isHybridGrid: Uint8Array;
  readonly primaryShare: Float32Array;
  readonly secondaryShare: Float32Array;
  /** Continuous normalized [0, 1] interpolated channel share grids aligned with `groupKeys` for smooth bilinear upsampling. */
  readonly channelGrids: readonly Float32Array[];
  readonly landMask: Uint8Array;
  readonly groupKeys: readonly string[];
  readonly groups: readonly HybridTerritoryGroupEntry[];
  readonly hybridZones: readonly HybridZoneSummary[];
  readonly labels: readonly TerritoryLabelAnchor[];
  readonly points: readonly (MapAncestryPiePoint & CoLocatedAnchorAnnotation)[];
  readonly hybridThresholds: {
    readonly minSecondaryShare: number;
    readonly maxLeadGap: number;
    readonly pluralityMaxPrimaryShare: number;
    readonly pluralityMinSecondaryShare: number;
  };
  readonly methodologyNote: string;
  readonly elapsedMs: number;
}

export interface PredominantYdnaMapOptions {
  readonly granularity?: HaplogroupGranularity;
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly includePrehistoric?: boolean;
  readonly populationLayer?: PopulationLayerId;
  readonly excludedClades?: ReadonlySet<string> | readonly string[];
  readonly gridSize?: { readonly cols: number; readonly rows: number };
  readonly clusterRadiusDeg?: number;
  readonly transitionMinSecondary?: number;
  readonly transitionMaxLeadGap?: number;
  readonly cohorts?: readonly AncientCohort[];
  readonly populations?: readonly ModernPopulation[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
}

export interface PredominantYdnaCladeEntry {
  readonly index: number;
  readonly key: string;
  readonly label: string;
  readonly macroGroup: string;
  readonly color: string;
  readonly ink: string;
  readonly solidCellCount: number;
  readonly transitionCellCount: number;
  readonly totalCellCount: number;
  readonly meanShare: number;
  readonly siteCount: number;
}

export interface PredominantYdnaMapResult {
  readonly epoch: MapEpoch;
  readonly granularity: HaplogroupGranularity;
  readonly region: MapRegionId;
  readonly worldScope: WorldScopeId;
  readonly populationLayer?: PopulationLayerId;
  readonly renderMode?: PopulationLayerRenderMode;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly primaryIdx: Int16Array;
  readonly secondaryIdx: Int16Array;
  readonly isTransitionGrid: Uint8Array;
  readonly primaryShare: Float32Array;
  readonly secondaryShare: Float32Array;
  /** Continuous normalized [0, 1] interpolated clade share grids aligned with `cladeKeys` for smooth bilinear upsampling. */
  readonly channelGrids: readonly Float32Array[];
  readonly landMask: Uint8Array;
  readonly cladeKeys: readonly string[];
  readonly clades: readonly PredominantYdnaCladeEntry[];
  readonly transitionZones: readonly HybridZoneSummary[];
  readonly labels: readonly TerritoryLabelAnchor[];
  readonly points: readonly (HaplogroupMapPoint & CoLocatedAnchorAnnotation)[];
  readonly transitionThresholds: { readonly minSecondaryShare: number; readonly maxLeadGap: number };
  readonly caveatNote: string;
  readonly methodologyNote: string;
  readonly elapsedMs: number;
}

export type MigrationAtlasKind = 'autosomal' | 'ydna' | 'mtdna';
export type MigrationAtlasStepMode = 'full_chain' | 'single_step';

export interface MultiEpochMigrationAtlasOptions {
  readonly stepMode?: MigrationAtlasStepMode;
  readonly fromEpoch?: MapEpoch;
  readonly toEpoch?: MapEpoch;
  readonly granularity?: GranularityMode | HaplogroupGranularity;
  readonly sourceBasis?: MapEpoch;
  readonly worldScope?: WorldScopeId;
  readonly includePeriphery?: boolean;
  readonly includePrehistoric?: boolean;
  readonly adcPenalty?: AdcPenalty;
  readonly knownGroupPinning?: boolean;
  readonly maxArrows?: number;
  readonly minDeltaGain?: number;
  readonly minExpansionKm?: number;
  readonly gridSize?: { readonly cols: number; readonly rows: number };
  readonly clusterRadiusDeg?: number;
  readonly cohorts?: readonly AncientCohort[];
  readonly populations?: readonly ModernPopulation[];
  readonly extraModern?: readonly ModernPopulation[];
  readonly extraAncient?: readonly AncientCohort[];
}

export interface AtlasHomelandOrigin {
  readonly key: string;
  readonly label: string;
  readonly parentGroup: string;
  readonly color: string;
  readonly epoch: MapEpoch;
  readonly lat: number;
  readonly lon: number;
  readonly earliestDateRange: string;
  readonly earliestMidCe: number | null;
  readonly meanFreq: number;
  readonly peakFreq: number;
  readonly sampleCount: number;
  readonly siteCount: number;
  readonly citationId: string;
}

export interface AtlasMigrationArrow {
  readonly id: string;
  readonly key: string;
  readonly label: string;
  readonly parentGroup: string;
  readonly color: string;
  readonly fromEpoch: MapEpoch;
  readonly toEpoch: MapEpoch;
  readonly fromLat: number;
  readonly fromLon: number;
  readonly toLat: number;
  readonly toLon: number;
  readonly ctrlLat: number;
  readonly ctrlLon: number;
  readonly distanceKm: number;
  readonly dateCallout: string;
  readonly deltaGain: number;
  readonly destShare: number;
  readonly sourceShare: number;
  readonly supportCount: number;
  readonly citationId: string;
}

export interface AtlasBackgroundSurface {
  readonly cols: number;
  readonly rows: number;
  readonly bounds: GeoBounds;
  readonly values: Float32Array;
  readonly dominantKeyIdx: Int16Array;
  readonly landMask: Uint8Array;
  readonly minValue: number;
  readonly maxValue: number;
}

export interface MultiEpochMigrationAtlasResult {
  readonly kind: MigrationAtlasKind;
  readonly stepMode: MigrationAtlasStepMode;
  readonly granularity: GranularityMode | HaplogroupGranularity;
  readonly region: MapRegionId;
  readonly worldScope: WorldScopeId;
  readonly bounds: GeoBounds;
  readonly epochs: readonly MapEpoch[];
  readonly selectedKeys: readonly string[];
  readonly keyColors: Readonly<Record<string, string>>;
  readonly homelands: readonly AtlasHomelandOrigin[];
  readonly arrows: readonly AtlasMigrationArrow[];
  readonly backgroundSurface: AtlasBackgroundSurface;
  readonly caveatNote: string;
  readonly elapsedMs: number;
}

const ADVANCED_LAND_MASK_CACHE = new Map<string, Uint8Array>();

function getCachedAdvancedLandMask(
  region: MapRegionId,
  cols: number,
  rows: number,
  bounds: GeoBounds,
  epoch: SettlementEpochId = 'modern',
): Uint8Array {
  const key = `${region}:${epoch}:${cols}x${rows}`;
  const hit = ADVANCED_LAND_MASK_CACHE.get(key);
  if (hit) return hit;

  const baseKey = `${region}:__base__:${cols}x${rows}`;
  let baseMask = ADVANCED_LAND_MASK_CACHE.get(baseKey);
  if (!baseMask) {
    const indexed = indexPolygons(polygonsForRegion(region));
    baseMask = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      const latFrac = rows > 1 ? r / (rows - 1) : 0;
      const lat = bounds.maxLat - latFrac * (bounds.maxLat - bounds.minLat);
      for (let c = 0; c < cols; c++) {
        const lonFrac = cols > 1 ? c / (cols - 1) : 0;
        const lon = bounds.minLon + lonFrac * (bounds.maxLon - bounds.minLon);
        baseMask[r * cols + c] = isPointOnLand(lon, lat, indexed) ? 1 : 0;
      }
    }
    if (ADVANCED_LAND_MASK_CACHE.size >= 48) {
      const oldest = ADVANCED_LAND_MASK_CACHE.keys().next().value;
      if (oldest !== undefined) ADVANCED_LAND_MASK_CACHE.delete(oldest);
    }
    ADVANCED_LAND_MASK_CACHE.set(baseKey, baseMask);
  }

  const mask = baseMask.slice();
  applyPreSettlementIslandMask(mask, cols, rows, bounds, epoch);
  if (ADVANCED_LAND_MASK_CACHE.size >= 48) {
    const oldest = ADVANCED_LAND_MASK_CACHE.keys().next().value;
    if (oldest !== undefined) ADVANCED_LAND_MASK_CACHE.delete(oldest);
  }
  ADVANCED_LAND_MASK_CACHE.set(key, mask);
  return mask;
}

function resolveSafeRegion(region: MapRegionId): MapRegionId {
  return Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
}

function inferScopeFromRegion(region: MapRegionId, explicitScope?: WorldScopeId): WorldScopeId {
  if (explicitScope) return explicitScope;
  switch (region) {
    case 'europe':
    case 'mediterranean':
      return 'europe';
    case 'mena':
    case 'south_asia':
    case 'east_asia':
    case 'southeast_asia':
    case 'sub_saharan_africa':
    case 'americas':
      return region;
    case 'world':
    default:
      return 'global';
  }
}

function clamp01(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeLonDeg(lon: number): number {
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && lon > 0 ? 180 : wrapped;
}

function shortestLonDeltaDeg(fromLon: number, toLon: number): number {
  return ((((toLon - fromLon + 540) % 360) + 360) % 360) - 180;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const sinLat = Math.sin(dLat * 0.5);
  const sinLon = Math.sin(dLon * 0.5);
  const a = sinLat * sinLat + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * sinLon * sinLon;
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function combineUniqueById<T extends { readonly id: string }>(
  base: readonly T[],
  extra?: readonly T[],
): readonly T[] {
  if (!extra || extra.length === 0) return base;
  const seen = new Set<string>();
  const out: T[] = [];
  for (let i = 0; i < base.length; i++) {
    const item = base[i];
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  for (let i = 0; i < extra.length; i++) {
    const item = extra[i];
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function isCoordInViewport(
  lon: number,
  lat: number,
  bounds: GeoBounds,
  safeRegion: MapRegionId,
): boolean {
  return (
    safeRegion === 'world' ||
    (lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat)
  );
}

function buildExcludedNonMenaIdSet(
  cohorts: readonly AncientCohort[],
  populations: readonly ModernPopulation[],
): ReadonlySet<string> {
  const excluded = new Set<string>();
  for (let i = 0; i < cohorts.length; i++) {
    if (isExcludedNonMenaCohort(cohorts[i])) excluded.add(cohorts[i].id);
  }
  for (let i = 0; i < populations.length; i++) {
    if (isExcludedNonMenaCohort(populations[i])) excluded.add(populations[i].id);
  }
  return excluded;
}

function maskLandGridOutsideMena(
  landMask: Uint8Array,
  cols: number,
  rows: number,
  bounds: GeoBounds,
): void {
  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = cols > 1 ? 1 / (cols - 1) : 0;
  const invRowsM1 = rows > 1 ? 1 / (rows - 1) : 0;
  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - r * invRowsM1 * latSpan;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const cellIdx = rowOff + c;
      if (!landMask[cellIdx]) continue;
      const lon = bounds.minLon + c * invColsM1 * lonSpan;
      if (isEuropeanLandOutsideMena(lon, lat)) {
        landMask[cellIdx] = 0;
      }
    }
  }
}

function capExtraTargetsForViewport<
  T extends { readonly id: string; readonly lat: number; readonly lon: number; readonly n?: number },
>(
  inBoundsCoreCount: number,
  extra: readonly T[] | undefined,
  bounds: GeoBounds,
  safeRegion: MapRegionId,
): readonly T[] | undefined {
  if (!extra || extra.length === 0) return extra;
  const inBoundsExtra: T[] = [];
  for (let i = 0; i < extra.length; i++) {
    const item = extra[i];
    if (isCoordInViewport(item.lon, item.lat, bounds, safeRegion)) {
      inBoundsExtra.push(item);
    }
  }
  const budget = Math.max(120, MAX_INBOUNDS_NNLS_SITES - Math.min(inBoundsCoreCount, 300));
  if (inBoundsExtra.length <= budget) return extra;

  const cellDeg = safeRegion === 'world' ? 4.0 : 0.65;
  const buckets = new Map<string, T>();
  for (let i = 0; i < inBoundsExtra.length; i++) {
    const item = inBoundsExtra[i];
    const k = `${Math.round(item.lon / cellDeg)},${Math.round(item.lat / cellDeg)}`;
    const prev = buckets.get(k);
    const nCur = item.n ?? 1;
    const nPrev = prev ? (prev.n ?? 1) : 0;
    const rankCur = item.id.startsWith('xmod_') ? 2 : 1;
    const rankPrev = prev ? (prev.id.startsWith('xmod_') ? 2 : 1) : 0;
    if (
      !prev ||
      nCur > nPrev ||
      (nCur === nPrev && (rankCur > rankPrev || (rankCur === rankPrev && item.id < prev.id)))
    ) {
      buckets.set(k, item);
    }
  }
  const representatives = Array.from(buckets.values());
  representatives.sort(
    (a, b) =>
      (b.n ?? 1) - (a.n ?? 1) ||
      (b.id.startsWith('xmod_') ? 1 : 0) - (a.id.startsWith('xmod_') ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  if (representatives.length <= budget) return representatives;
  return representatives.slice(0, budget);
}

function computePiesWithSparseFallback(
  epoch: MapEpoch,
  sourceBasis: MapEpoch,
  safeRegion: MapRegionId,
  options: {
    readonly granularity: GranularityMode;
    readonly presetId?: ModelPresetId;
    readonly worldScope: WorldScopeId;
    readonly includePeriphery: boolean;
    readonly excludedGroups?: ReadonlySet<string> | readonly string[];
    readonly addedGroups?: readonly string[];
    readonly adcPenalty: AdcPenalty;
    readonly knownGroupPinning?: boolean;
    readonly cohorts: readonly AncientCohort[];
    readonly populations: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly populationLayer?: PopulationLayerId;
  },
): readonly MapAncestryPiePoint[] {
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const popLayer = resolveSafePopulationLayer(options.populationLayer);
  const strictMenaOnly = options.worldScope === 'mena' && !options.includePeriphery;
  const addedGroupSet =
    options.addedGroups && options.addedGroups.length > 0 ? new Set(options.addedGroups) : null;
  const excludedNonMenaIds = strictMenaOnly
    ? buildExcludedNonMenaIdSet(
        combineUniqueById(options.cohorts, options.extraAncient),
        combineUniqueById(options.populations, options.extraModern),
      )
    : null;
  const centroidOnlyIds = new Set<string>();
  const isMenaTargetItem = (item: {
    readonly id: string;
    readonly lon: number;
    readonly lat: number;
    readonly worldScope?: WorldScopeId;
  }): boolean => !isExcludedNonMenaCohort(item) && !isEuropeanLandOutsideMena(item.lon, item.lat);

  let filteredBaseMod: readonly ModernPopulation[] = options.populations;
  let cappedExtraMod: readonly ModernPopulation[] | undefined = options.extraModern;
  if (epoch === 'modern' && popLayer === 'regional') {
    const combinedMod =
      options.extraModern && options.extraModern.length > 0
        ? [...options.populations, ...options.extraModern]
        : options.populations;
    const eraFilteredMod = filterIndigenousModernPopulations(combinedMod);
    const screenedMod = filterModernSurfaceAnchors(eraFilteredMod);
    if (screenedMod !== combinedMod) {
      const keptIds = new Set(screenedMod.map(m => m.id));
      filteredBaseMod = options.populations.filter(m => keptIds.has(m.id));
      cappedExtraMod = options.extraModern?.filter(m => keptIds.has(m.id));
    }
    if (strictMenaOnly) {
      filteredBaseMod = filteredBaseMod.filter(isMenaTargetItem);
      cappedExtraMod = cappedExtraMod?.filter(isMenaTargetItem);
    }
    let inBoundsCoreModCount = 0;
    for (let i = 0; i < filteredBaseMod.length; i++) {
      const pop = filteredBaseMod[i];
      if (isCoordInViewport(pop.lon, pop.lat, bounds, safeRegion)) {
        inBoundsCoreModCount += 1;
      }
    }
    cappedExtraMod = capExtraTargetsForViewport(
      inBoundsCoreModCount,
      cappedExtraMod,
      bounds,
      safeRegion,
    );
    const needAdmixed = Boolean(
      sourceBasis === 'modern' && addedGroupSet?.has('Americas Post-1492 Admixed'),
    );
    if (sourceBasis === 'modern' && (needAdmixed || strictMenaOnly)) {
      const existingModIds = new Set<string>();
      for (let i = 0; i < filteredBaseMod.length; i++) existingModIds.add(filteredBaseMod[i].id);
      if (cappedExtraMod) {
        for (let i = 0; i < cappedExtraMod.length; i++) existingModIds.add(cappedExtraMod[i].id);
      }
      const optInMod: ModernPopulation[] = [];
      if (strictMenaOnly) {
        for (let i = 0; i < screenedMod.length; i++) {
          const m = screenedMod[i];
          if (existingModIds.has(m.id)) continue;
          const isMaskedMenaSource =
            !isExcludedNonMenaCohort(m) && isEuropeanLandOutsideMena(m.lon, m.lat);
          const isOptedInNonMena =
            addedGroupSet !== null &&
            isExcludedNonMenaCohort(m) &&
            (addedGroupSet.has(m.macroGroup) ||
              (m.subgroup !== undefined && addedGroupSet.has(m.subgroup)));
          if (isMaskedMenaSource || isOptedInNonMena) {
            existingModIds.add(m.id);
            centroidOnlyIds.add(m.id);
            optInMod.push(m);
          }
        }
      }
      if (needAdmixed) {
        for (let i = 0; i < combinedMod.length; i++) {
          const m = combinedMod[i];
          if (existingModIds.has(m.id)) continue;
          if (
            m.macroGroup === 'Americas Post-1492 Admixed' ||
            m.subgroup === 'Americas Post-1492 Admixed'
          ) {
            existingModIds.add(m.id);
            centroidOnlyIds.add(m.id);
            optInMod.push(m);
          }
        }
      }
      if (optInMod.length > 0) {
        cappedExtraMod = cappedExtraMod ? [...cappedExtraMod, ...optInMod] : optInMod;
      }
    }
  }

  let filteredBaseAnc: readonly AncientCohort[] = options.cohorts;
  let cappedExtraAnc: readonly AncientCohort[] | undefined = options.extraAncient;
  if (epoch !== 'modern' && popLayer === 'regional') {
    if (strictMenaOnly) {
      filteredBaseAnc = options.cohorts.filter(isMenaTargetItem);
    }
    let inBoundsCoreAncCount = 0;
    for (let i = 0; i < filteredBaseAnc.length; i++) {
      const c = filteredBaseAnc[i];
      if (cohortMatchesEpoch(c, epoch) && isCoordInViewport(c.lon, c.lat, bounds, safeRegion)) {
        inBoundsCoreAncCount += 1;
      }
    }
    const epochExtraAnc =
      options.extraAncient && options.extraAncient.length > 0
        ? options.extraAncient.filter(
            c => cohortMatchesEpoch(c, epoch) && (!strictMenaOnly || isMenaTargetItem(c)),
          )
        : options.extraAncient;
    const cappedEpochExtraAnc = capExtraTargetsForViewport(
      inBoundsCoreAncCount,
      epochExtraAnc,
      bounds,
      safeRegion,
    );
    const auxCentroidAnc: AncientCohort[] = [];
    const seenAncIds = new Set<string>();
    for (let i = 0; i < filteredBaseAnc.length; i++) seenAncIds.add(filteredBaseAnc[i].id);
    if (cappedEpochExtraAnc) {
      for (let i = 0; i < cappedEpochExtraAnc.length; i++) seenAncIds.add(cappedEpochExtraAnc[i].id);
    }
    const sourcePool =
      options.extraAncient && options.extraAncient.length > 0
        ? [...options.cohorts, ...options.extraAncient]
        : options.cohorts;
    if (sourceBasis !== 'modern' && sourceBasis !== epoch) {
      for (let i = 0; i < sourcePool.length; i++) {
        const c = sourcePool[i];
        if (seenAncIds.has(c.id)) continue;
        if (!cohortMatchesEpoch(c, epoch) && cohortMatchesEpoch(c, sourceBasis)) {
          const matchesAdded =
            addedGroupSet !== null &&
            (addedGroupSet.has(c.parentGroup) || addedGroupSet.has(c.subgroup));
          if (!strictMenaOnly || !isExcludedNonMenaCohort(c) || matchesAdded) {
            seenAncIds.add(c.id);
            centroidOnlyIds.add(c.id);
            auxCentroidAnc.push(c);
          }
        }
      }
    }
    if (strictMenaOnly && sourceBasis !== 'modern') {
      for (let i = 0; i < sourcePool.length; i++) {
        const c = sourcePool[i];
        if (seenAncIds.has(c.id)) continue;
        const isMaskedMenaSource =
          cohortMatchesEpoch(c, sourceBasis) &&
          !isExcludedNonMenaCohort(c) &&
          isEuropeanLandOutsideMena(c.lon, c.lat);
        const matchesAddedGroup =
          addedGroupSet !== null &&
          (addedGroupSet.has(c.parentGroup) || addedGroupSet.has(c.subgroup)) &&
          (i < options.cohorts.length ||
            cohortMatchesEpoch(c, sourceBasis) ||
            cohortMatchesEpoch(c, epoch));
        if (isMaskedMenaSource || matchesAddedGroup) {
          seenAncIds.add(c.id);
          centroidOnlyIds.add(c.id);
          auxCentroidAnc.push(c);
        }
      }
    }
    cappedExtraAnc =
      auxCentroidAnc.length > 0
        ? [...(cappedEpochExtraAnc ?? []), ...auxCentroidAnc]
        : cappedEpochExtraAnc;
  }

  const filterStrictMenaPies = (
    pts: readonly MapAncestryPiePoint[],
  ): readonly MapAncestryPiePoint[] => {
    if (popLayer !== 'regional' || (!strictMenaOnly && centroidOnlyIds.size === 0)) return pts;
    return pts.filter(
      p =>
        !centroidOnlyIds.has(p.id) &&
        (!strictMenaOnly ||
          (!excludedNonMenaIds!.has(p.id) && !isEuropeanLandOutsideMena(p.lon, p.lat))),
    );
  };

  const direct = filterStrictMenaPies(
    computeMapAncestryPies(
      epoch,
      sourceBasis,
      safeRegion,
      {
        granularity: options.granularity,
        presetId: options.presetId,
        worldScope: options.worldScope,
        includePeriphery: options.includePeriphery,
        excludedGroups: options.excludedGroups,
        addedGroups: options.addedGroups,
        adcPenalty: options.adcPenalty,
        knownGroupPinning: options.knownGroupPinning,
        extraModern: cappedExtraMod,
        extraAncient: cappedExtraAnc,
        populationLayer: popLayer,
      },
      filteredBaseAnc,
      filteredBaseMod,
    ),
  );
  if (direct.length >= 4 || safeRegion === 'world' || popLayer !== 'regional') return direct;

  const allGlobal = filterStrictMenaPies(
    computeMapAncestryPies(
      epoch,
      sourceBasis,
      'world',
      {
        granularity: options.granularity,
        presetId: options.presetId,
        worldScope: options.worldScope,
        includePeriphery: options.includePeriphery,
        excludedGroups: options.excludedGroups,
        addedGroups: options.addedGroups,
        adcPenalty: options.adcPenalty,
        knownGroupPinning: options.knownGroupPinning,
        extraModern: cappedExtraMod,
        extraAncient: cappedExtraAnc,
      },
      filteredBaseAnc,
      filteredBaseMod,
    ),
  );
  const padLon = (bounds.maxLon - bounds.minLon) * 0.25;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.25;
  const padded = allGlobal.filter(
    p =>
      p.lon >= bounds.minLon - padLon &&
      p.lon <= bounds.maxLon + padLon &&
      p.lat >= bounds.minLat - padLat &&
      p.lat <= bounds.maxLat + padLat,
  );
  return padded.length >= 2 ? padded : direct.length > 0 ? direct : allGlobal;
}

function buildParentGroupMap(
  cohorts: readonly AncientCohort[],
  modern: readonly ModernPopulation[],
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const [sub, parent] of Object.entries(MODERN_SUBGROUP_TO_PARENT)) {
    map.set(sub, parent);
    map.set(parent, parent);
  }
  for (let i = 0; i < modern.length; i++) {
    const m = modern[i];
    map.set(m.macroGroup, m.macroGroup);
    if (m.subgroup) map.set(m.subgroup, m.macroGroup);
  }
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    map.set(c.parentGroup, c.parentGroup);
    map.set(c.subgroup, c.parentGroup);
  }
  return map;
}

function interpolateChannelsSharedKriging<
  T extends {
    readonly id?: string;
    readonly lat: number;
    readonly lon: number;
    readonly n?: number;
  },
>(
  points: readonly T[],
  channelCount: number,
  getValues: (pt: T, index: number) => readonly number[] | Float32Array | Float64Array,
  safeRegion: MapRegionId,
  gridSize: { readonly cols: number; readonly rows: number },
  clusterRadiusDeg: number,
  worldScope: WorldScopeId,
  aggregation: 'max' | 'mean' = 'max',
  linearWeight = false,
  settlementEpoch: SettlementEpochId = 'modern',
  nuggetOverride?: number,
  maxAnchors?: number,
): {
  readonly channelGrids: readonly Float32Array[];
  readonly landMask: Uint8Array;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
} {
  const anchors: MultiChannelAnchor[] = new Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const effN = effectiveAnchorN(p);
    anchors[i] = {
      lon: p.lon,
      lat: p.lat,
      values: getValues(p, i),
      weight:
        aggregation === 'mean' && linearWeight
          ? Math.min(40, Math.max(1, effN))
          : Math.min(5.5, Math.sqrt(Math.max(1, effN))),
    };
  }
  const solved = solveMultiChannelKrigingGrids(anchors, channelCount, safeRegion, {
    gridSize,
    clampMin: 0,
    clampMax: 1,
    oceanValue: 0,
    worldScope,
    epoch: settlementEpoch,
    aggregation,
    clusterRadiusDeg,
    farFieldIdw: true,
    ...(nuggetOverride !== undefined ? { nuggetOverride } : {}),
    ...(maxAnchors !== undefined ? { maxAnchors } : {}),
  });
  return {
    channelGrids: solved.channelGrids,
    landMask: solved.landMask,
    bounds: solved.bounds,
    cols: solved.cols,
    rows: solved.rows,
  };
}

function extractContiguousClusterLabels(params: {
  readonly primaryIdx: Int16Array;
  readonly secondaryIdx: Int16Array;
  readonly primaryShare: Float32Array;
  readonly secondaryShare: Float32Array;
  readonly landMask: Uint8Array;
  readonly cols: number;
  readonly rows: number;
  readonly bounds: GeoBounds;
  readonly keys: readonly string[];
  readonly parentGroupByKey: (key: string) => string;
  readonly colorByKey: (key: string, idx: number) => string;
}): readonly TerritoryLabelAnchor[] {
  const {
    primaryIdx,
    secondaryIdx,
    primaryShare,
    secondaryShare,
    landMask,
    cols,
    rows,
    bounds,
    keys,
    parentGroupByKey,
    colorByKey,
  } = params;
  const kCount = keys.length;
  const totalCells = cols * rows;
  if (kCount === 0 || totalCells === 0) return [];

  const sigGrid = new Int32Array(totalCells);
  sigGrid.fill(-1);
  let classifiedLandCells = 0;

  for (let i = 0; i < totalCells; i++) {
    if (!landMask[i]) continue;
    const p = primaryIdx[i];
    if (p < 0 || p >= kCount) continue;
    classifiedLandCells += 1;
    const s = secondaryIdx[i];
    if (s >= 0 && s < kCount && s !== p) {
      const a = p < s ? p : s;
      const b = p < s ? s : p;
      sigGrid[i] = kCount + a * kCount + b;
    } else {
      sigGrid[i] = p;
    }
  }
  if (classifiedLandCells === 0) return [];

  const rowLats = new Float64Array(rows);
  const rowCos = new Float64Array(rows);
  for (let r = 0; r < rows; r++) {
    const lat = bounds.maxLat - (rows > 1 ? r / (rows - 1) : 0) * (bounds.maxLat - bounds.minLat);
    rowLats[r] = lat;
    rowCos[r] = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  }
  const colLons = new Float64Array(cols);
  for (let c = 0; c < cols; c++) {
    colLons[c] = bounds.minLon + (cols > 1 ? c / (cols - 1) : 0) * (bounds.maxLon - bounds.minLon);
  }
  const midCos = Math.max(0.35, Math.cos((((bounds.minLat + bounds.maxLat) * 0.5) * Math.PI) / 180));

  const visited = new Uint8Array(totalCells);
  const queue = new Int32Array(totalCells);
  interface RawCluster {
    readonly sig: number;
    readonly isHybrid: boolean;
    readonly leadIdx: number;
    readonly followIdx: number;
    readonly cellCount: number;
    readonly meanShare: number;
    readonly lat: number;
    readonly lon: number;
  }

  const bySig = new Map<number, RawCluster[]>();

  for (let start = 0; start < totalCells; start++) {
    const sig = sigGrid[start];
    if (sig < 0 || visited[start]) continue;

    let qHead = 0;
    let qTail = 0;
    visited[start] = 1;
    queue[qTail++] = start;

    const isHybrid = sig >= kCount;
    const pairCode = isHybrid ? sig - kCount : -1;
    const idxA = isHybrid ? Math.floor(pairCode / kCount) : sig;
    const idxB = isHybrid ? pairCode % kCount : -1;

    let sumW = 0;
    let sumLonW = 0;
    let sumLatW = 0;
    let sumShare = 0;
    let sumShareA = 0;
    let sumShareB = 0;
    let countLeadA = 0;
    let countLeadB = 0;

    while (qHead < qTail) {
      const cell = queue[qHead++];
      const r = Math.floor(cell / cols);
      const c = cell - r * cols;
      const pShare = primaryShare[cell];
      const sShare = secondaryShare[cell];
      const domShare = isHybrid ? (pShare + sShare) * 0.5 : pShare;
      const w = rowCos[r] * Math.max(0.05, domShare);

      sumW += w;
      sumLonW += colLons[c] * w;
      sumLatW += rowLats[r] * w;
      sumShare += domShare;

      if (isHybrid) {
        if (primaryIdx[cell] === idxA) {
          countLeadA += 1;
          sumShareA += pShare;
          sumShareB += sShare;
        } else {
          countLeadB += 1;
          sumShareB += pShare;
          sumShareA += sShare;
        }
      }

      if (c > 0) {
        const left = cell - 1;
        if (!visited[left] && sigGrid[left] === sig) {
          visited[left] = 1;
          queue[qTail++] = left;
        }
      }
      if (c + 1 < cols) {
        const right = cell + 1;
        if (!visited[right] && sigGrid[right] === sig) {
          visited[right] = 1;
          queue[qTail++] = right;
        }
      }
      if (r > 0) {
        const up = cell - cols;
        if (!visited[up] && sigGrid[up] === sig) {
          visited[up] = 1;
          queue[qTail++] = up;
        }
      }
      if (r + 1 < rows) {
        const down = cell + cols;
        if (!visited[down] && sigGrid[down] === sig) {
          visited[down] = 1;
          queue[qTail++] = down;
        }
      }
    }

    const cellCount = qTail;
    let finalLon = sumW > 0 ? sumLonW / sumW : colLons[start % cols];
    let finalLat = sumW > 0 ? sumLatW / sumW : rowLats[Math.floor(start / cols)];

    const cEst = Math.max(
      0,
      Math.min(cols - 1, Math.round(((finalLon - bounds.minLon) / Math.max(1e-6, bounds.maxLon - bounds.minLon)) * (cols - 1))),
    );
    const rEst = Math.max(
      0,
      Math.min(rows - 1, Math.round(((bounds.maxLat - finalLat) / Math.max(1e-6, bounds.maxLat - bounds.minLat)) * (rows - 1))),
    );
    if (sigGrid[rEst * cols + cEst] !== sig) {
      let bestScore = Infinity;
      let bestCell = queue[0];
      for (let qi = 0; qi < qTail; qi++) {
        const cell = queue[qi];
        const r = Math.floor(cell / cols);
        const c = cell - r * cols;
        const d = Math.hypot((colLons[c] - finalLon) * midCos, rowLats[r] - finalLat);
        const score = d / (0.35 + primaryShare[cell]);
        if (score < bestScore) {
          bestScore = score;
          bestCell = cell;
        }
      }
      const br = Math.floor(bestCell / cols);
      const bc = bestCell - br * cols;
      finalLon = colLons[bc];
      finalLat = rowLats[br];
    }

    const aLeads = countLeadA > countLeadB || (countLeadA === countLeadB && sumShareA >= sumShareB);
    const leadIdx = isHybrid ? (aLeads ? idxA : idxB) : idxA;
    const followIdx = isHybrid ? (aLeads ? idxB : idxA) : -1;

    const cluster: RawCluster = {
      sig,
      isHybrid,
      leadIdx,
      followIdx,
      cellCount,
      meanShare: sumShare / Math.max(1, cellCount),
      lat: finalLat,
      lon: finalLon,
    };
    const arr = bySig.get(sig);
    if (arr) arr.push(cluster);
    else bySig.set(sig, [cluster]);
  }

  const minCells = Math.max(2, Math.min(8, Math.round(classifiedLandCells * 0.0022)));
  const kept: RawCluster[] = [];

  for (const clusters of bySig.values()) {
    clusters.sort((a, b) => b.cellCount - a.cellCount || b.meanShare - a.meanShare);
    const first = clusters[0];
    if (first.cellCount >= minCells || (!first.isHybrid && first.cellCount >= 2)) {
      kept.push(first);
      if (clusters.length > 1) {
        const second = clusters[1];
        if (
          second.cellCount >= Math.max(minCells * 2, 10) &&
          second.cellCount >= first.cellCount * 0.28
        ) {
          kept.push(second);
        }
      }
    }
  }

  kept.sort((a, b) => {
    if (b.cellCount !== a.cellCount) return b.cellCount - a.cellCount;
    if (Math.abs(b.meanShare - a.meanShare) > 1e-9) return b.meanShare - a.meanShare;
    return a.sig - b.sig;
  });

  const out: TerritoryLabelAnchor[] = [];
  const cap = Math.min(kept.length, 48);
  for (let i = 0; i < cap; i++) {
    const cl = kept[i];
    const primaryKey = keys[cl.leadIdx];
    const secondaryKey = cl.isHybrid && cl.followIdx >= 0 ? keys[cl.followIdx] : null;
    const label = secondaryKey ? formatHybridLabel(primaryKey, secondaryKey) : primaryKey;
    const pParent = parentGroupByKey(primaryKey);
    const sParent = secondaryKey ? parentGroupByKey(secondaryKey) : null;
    const parentGroup =
      sParent && sParent !== pParent ? formatHybridLabel(pParent, sParent) : pParent;

    out.push({
      key: label,
      label,
      isHybrid: cl.isHybrid,
      primaryKey,
      secondaryKey,
      lat: cl.lat,
      lon: cl.lon,
      cellCount: cl.cellCount,
      meanShare: clamp01(cl.meanShare),
      parentGroup,
      color: colorByKey(primaryKey, cl.leadIdx),
      secondaryColor:
        secondaryKey && cl.followIdx >= 0 ? colorByKey(secondaryKey, cl.followIdx) : null,
    });
  }

  return out;
}

/**
 * Compute a 2- or 3-channel perceptual RGB ancestry blend surface across Natural Earth 1:50m
 * land polygons using per-site NNLS shares and per-channel Net Greater (max) Ordinary Kriging.
 * Supports parent and subgroup granularity across all 5 epochs and all 7 regions plus Global.
 */
export function computeRgbBlendMap(
  epoch: MapEpoch,
  sourceBasis: MapEpoch,
  region: MapRegionId,
  groupKeys: readonly string[],
  options: RgbBlendMapOptions = {},
): RgbBlendMapResult {
  if (!Array.isArray(groupKeys)) {
    throw new TypeError('groupKeys must be an array of group names.');
  }
  const t0 = nowMs();
  const safeRegion = resolveSafeRegion(region);
  const resolvedScope = inferScopeFromRegion(safeRegion, options.worldScope);
  const populationLayer = resolveSafePopulationLayer(options.populationLayer);
  const granularity: GranularityMode = options.granularity ?? 'parent';
  const includePeriphery = Boolean(options.includePeriphery ?? (safeRegion === 'mediterranean'));
  const adcPenalty: AdcPenalty = options.adcPenalty ?? 0;
  const gridSize =
    options.gridSize ??
    (safeRegion === 'world' || resolvedScope === 'global' ? DEFAULT_GLOBAL_MAP_GRID : DEFAULT_MAP_GRID);
  const clusterRadiusDeg = Math.max(0, finiteOr(options.clusterRadiusDeg, DEFAULT_CLUSTER_RADIUS_DEG));

  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const baseModern = options.populations ?? MODERN_POPULATIONS;
  const allCohorts = combineUniqueById(baseCohorts, options.extraAncient);
  const rawAllModern = combineUniqueById(baseModern, options.extraModern);
  const settlementEpoch = resolveSettlementEpoch(epoch, rawAllModern);
  const allModern =
    populationLayer === 'trans-atlantic-diaspora'
      ? rawAllModern
      : filterIndigenousModernPopulations(rawAllModern);

  const uniqueRequested: string[] = [];
  for (let i = 0; i < groupKeys.length; i++) {
    const k = typeof groupKeys[i] === 'string' ? groupKeys[i].trim() : '';
    if (k.length > 0 && !uniqueRequested.includes(k)) {
      uniqueRequested.push(k);
      if (uniqueRequested.length === 4) break;
    }
  }
  if (uniqueRequested.length === 0) {
    const catalog = listEpochGroups(
      sourceBasis,
      granularity,
      allCohorts,
      allModern,
      resolvedScope,
      includePeriphery,
    );
    for (let i = 0; i < catalog.length && uniqueRequested.length < 3; i++) {
      if (!uniqueRequested.includes(catalog[i].group)) {
        uniqueRequested.push(catalog[i].group);
      }
    }
  }
  const activeKeys = uniqueRequested.slice(0, 4);
  const defaultColors = pickPerceptualChannelColors(activeKeys);
  const metric: RgbBlendMetric = options.metric === 'admixture' ? 'admixture' : 'affinity';
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !includePeriphery;

  let rawPoints: Array<{
    readonly id: string;
    readonly display: string;
    readonly country: string;
    readonly lat: number;
    readonly lon: number;
    readonly n?: number;
    readonly groupLabel: string;
    readonly dateRange?: string;
    readonly citationId?: string;
    readonly distance: number;
    readonly shares: Readonly<Record<string, number>>;
    readonly channelShares: readonly number[];
    readonly channelDistances?: readonly number[];
    readonly totalSelectedShare: number;
  }>;

  if (metric === 'affinity') {
    const centroidByKey = new Map<string, readonly number[]>();
    const scopedCentroids = buildGroupCentroids(
      sourceBasis,
      granularity,
      {
        presetId: options.presetId,
        worldScope: resolvedScope,
        includePeriphery: true,
        addedGroups: activeKeys,
      },
      allCohorts,
      rawAllModern,
    );
    for (let i = 0; i < scopedCentroids.length; i++) {
      centroidByKey.set(scopedCentroids[i].group, scopedCentroids[i].coords);
    }
    const missingKeys = activeKeys.filter(k => !centroidByKey.has(k));
    if (missingKeys.length > 0) {
      const globalCentroids = buildGroupCentroids(
        sourceBasis,
        granularity,
        {
          worldScope: 'global',
          includePeriphery: true,
          addedGroups: missingKeys,
        },
        allCohorts,
        rawAllModern,
      );
      for (let i = 0; i < globalCentroids.length; i++) {
        if (!centroidByKey.has(globalCentroids[i].group)) {
          centroidByKey.set(globalCentroids[i].group, globalCentroids[i].coords);
        }
      }
      for (const mk of missingKeys) {
        if (centroidByKey.has(mk)) continue;
        const hits: Array<readonly number[]> = [];
        for (let i = 0; i < allCohorts.length; i++) {
          const c = allCohorts[i];
          if (c.parentGroup === mk || c.subgroup === mk || c.display === mk) hits.push(c.coords);
        }
        if (hits.length === 0) {
          for (let i = 0; i < rawAllModern.length; i++) {
            const m = rawAllModern[i];
            if (m.macroGroup === mk || m.subgroup === mk || m.display === mk) hits.push(m.coords);
          }
        }
        if (hits.length > 0) {
          const mean = new Array<number>(25).fill(0);
          for (let h = 0; h < hits.length; h++) {
            for (let d = 0; d < 25; d++) mean[d] += hits[h][d];
          }
          for (let d = 0; d < 25; d++) mean[d] /= hits.length;
          centroidByKey.set(mk, mean);
        }
      }
    }

    // Gather target sites in bounds (with scope fallback if sparse)
    const padLon = Math.max(4, (bounds.maxLon - bounds.minLon) * 0.14);
    const padLat = Math.max(3, (bounds.maxLat - bounds.minLat) * 0.14);
    const minLonP = bounds.minLon - padLon;
    const maxLonP = bounds.maxLon + padLon;
    const minLatP = bounds.minLat - padLat;
    const maxLatP = bounds.maxLat + padLat;

    interface AffinitySite {
      readonly id: string;
      readonly display: string;
      readonly country: string;
      readonly lat: number;
      readonly lon: number;
      readonly n?: number;
      readonly groupLabel: string;
      readonly dateRange?: string;
      readonly citationId?: string;
      readonly coords: readonly number[];
    }

    const activeKeySet = new Set(activeKeys);
    const keepRgbAnchor = (item: AncientCohort | ModernPopulation): boolean =>
      populationLayer !== 'regional'
        ? classifyPopulationLayer(item) === populationLayer
        : (item.subgroup !== undefined && activeKeySet.has(item.subgroup)) || !isMinorityDiasporaEnclave(item);

    let sites: AffinitySite[] = [];
    if (epoch === 'modern') {
      const scoped =
        populationLayer !== 'regional'
          ? allModern
          : maskEuropeanOutsideMena
            ? filterModernByScope(allModern, resolvedScope, false).filter(
                m => !isExcludedNonMenaCohort(m) && !isEuropeanLandOutsideMena(m.lon, m.lat),
              )
            : filterModernByScope(allModern, resolvedScope, true);
      const rawPool =
        populationLayer !== 'regional' || maskEuropeanOutsideMena || scoped.length > 0
          ? scoped
          : allModern;
      const pool = (
        populationLayer === 'regional' ? filterModernSurfaceAnchors(rawPool) : rawPool
      ).filter(keepRgbAnchor);
      for (let i = 0; i < pool.length; i++) {
        const m = pool[i];
        if (!Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
        if (!isRgbSiteInLayerBounds(m.lon, m.lat, safeRegion, populationLayer, minLonP, maxLonP, minLatP, maxLatP)) continue;
        sites.push({
          id: m.id,
          display: m.display,
          country: m.country,
          lat: m.lat,
          lon: m.lon,
          n: m.n,
          groupLabel: m.subgroup ?? m.macroGroup,
          citationId: m.citationId,
          coords: m.coords,
        });
      }
      if (populationLayer === 'regional' && sites.length < 4) {
        sites = pool
          .filter(m => Number.isFinite(m.lat) && Number.isFinite(m.lon))
          .slice(0, MAX_INBOUNDS_NNLS_SITES)
          .map(m => ({
            id: m.id,
            display: m.display,
            country: m.country,
            lat: m.lat,
            lon: m.lon,
            n: m.n,
            groupLabel: m.subgroup ?? m.macroGroup,
            citationId: m.citationId,
            coords: m.coords,
          }));
      }
    } else {
      const scoped =
        populationLayer !== 'regional'
          ? allCohorts.filter(c => cohortMatchesEpoch(c, epoch))
          : maskEuropeanOutsideMena
            ? filterAncientByScope(allCohorts, resolvedScope, false).filter(
                c =>
                  cohortMatchesEpoch(c, epoch) &&
                  !isExcludedNonMenaCohort(c) &&
                  !isEuropeanLandOutsideMena(c.lon, c.lat),
              )
            : filterAncientByScope(allCohorts, resolvedScope, true).filter(c =>
                cohortMatchesEpoch(c, epoch),
              );
      const rawPool =
        populationLayer !== 'regional' || maskEuropeanOutsideMena || scoped.length > 0
          ? scoped
          : allCohorts.filter(c => cohortMatchesEpoch(c, epoch));
      const pool = rawPool.filter(keepRgbAnchor);
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
        if (!isRgbSiteInLayerBounds(c.lon, c.lat, safeRegion, populationLayer, minLonP, maxLonP, minLatP, maxLatP)) continue;
        sites.push({
          id: c.id,
          display: c.display,
          country: c.region,
          lat: c.lat,
          lon: c.lon,
          n: c.n,
          groupLabel: granularity === 'subgroup' ? c.subgroup : c.parentGroup,
          dateRange: c.dateRange,
          citationId: c.citationId,
          coords: c.coords,
        });
      }
      if (populationLayer === 'regional' && sites.length < 4) {
        sites = pool
          .filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lon))
          .slice(0, MAX_INBOUNDS_NNLS_SITES)
          .map(c => ({
            id: c.id,
            display: c.display,
            country: c.region,
            lat: c.lat,
            lon: c.lon,
            n: c.n,
            groupLabel: granularity === 'subgroup' ? c.subgroup : c.parentGroup,
            dateRange: c.dateRange,
            citationId: c.citationId,
            coords: c.coords,
          }));
      }
    }

    if (sites.length > MAX_INBOUNDS_NNLS_SITES) {
      const step = sites.length / MAX_INBOUNDS_NNLS_SITES;
      const sampled: AffinitySite[] = [];
      for (let i = 0; i < MAX_INBOUNDS_NNLS_SITES; i++) {
        sampled.push(sites[Math.floor(i * step)]);
      }
      sites = sampled;
    }

    const siteDists: number[][] = new Array(sites.length);
    const perChannelDists: number[][] = activeKeys.map(() => []);
    for (let i = 0; i < sites.length; i++) {
      const ds = new Array<number>(activeKeys.length);
      for (let k = 0; k < activeKeys.length; k++) {
        const cent = centroidByKey.get(activeKeys[k]);
        const d = cent ? euclideanDistance(sites[i].coords, cent) : 1.0;
        ds[k] = d;
        if (cent) perChannelDists[k].push(d);
      }
      siteDists[i] = ds;
    }

    const dLow = new Array<number>(activeKeys.length).fill(0.02);
    const dHigh = new Array<number>(activeKeys.length).fill(0.22);
    for (let k = 0; k < activeKeys.length; k++) {
      const arr = perChannelDists[k];
      if (arr.length === 0) continue;
      arr.sort((a, b) => a - b);
      const low = arr[Math.floor((arr.length - 1) * 0.05)];
      const high = arr[Math.floor((arr.length - 1) * 0.95)];
      dLow[k] = low;
      dHigh[k] = Math.max(high, low + 0.035);
    }

    const gamma = activeKeys.length === 1 ? 1.05 : 1.55;
    rawPoints = sites.map((s, idx) => {
      const ds = siteDists[idx];
      const shareMap: Record<string, number> = {};
      const channelShares = new Array<number>(activeKeys.length);
      let bestAff = 0;
      let minDist = Infinity;
      for (let k = 0; k < activeKeys.length; k++) {
        const key = activeKeys[k];
        const cent = centroidByKey.get(key);
        let aff = 0;
        if (cent) {
          const d = ds[k];
          if (d < minDist) minDist = d;
          const rel = clamp01((dHigh[k] - d) / Math.max(0.035, dHigh[k] - dLow[k]));
          const absDecay = Math.exp(-(d * d) / (2 * 0.14 * 0.14));
          aff = clamp01(Math.pow(rel, gamma) * (0.25 + 0.75 * absDecay));
        }
        shareMap[key] = aff;
        channelShares[k] = aff;
        if (aff > bestAff) bestAff = aff;
      }
      return {
        id: s.id,
        display: s.display,
        country: s.country,
        lat: s.lat,
        lon: s.lon,
        n: s.n,
        groupLabel: s.groupLabel,
        dateRange: s.dateRange,
        citationId: s.citationId,
        distance: Number.isFinite(minDist) ? minDist : 0,
        shares: shareMap,
        channelShares,
        channelDistances: ds,
        totalSelectedShare: bestAff,
      };
    });
  } else {
    const activeKeySet = new Set(activeKeys);
    const keepRgbRegional = (item: AncientCohort | ModernPopulation): boolean =>
      (item.subgroup !== undefined && activeKeySet.has(item.subgroup)) || !isMinorityDiasporaEnclave(item);
    const filterAncRgb = populationLayer === 'regional' && (epoch !== 'modern' || sourceBasis !== 'modern');
    const filterModRgb = populationLayer === 'regional' && (epoch === 'modern' || sourceBasis === 'modern');
    const pies = computePiesWithSparseFallback(epoch, sourceBasis, safeRegion, {
      granularity,
      presetId: options.presetId,
      worldScope: resolvedScope,
      includePeriphery,
      addedGroups: activeKeys,
      adcPenalty,
      knownGroupPinning: options.knownGroupPinning,
      cohorts: filterAncRgb ? baseCohorts.filter(keepRgbRegional) : baseCohorts,
      populations: filterModRgb ? baseModern.filter(keepRgbRegional) : baseModern,
      extraAncient:
        filterAncRgb && options.extraAncient
          ? options.extraAncient.filter(keepRgbRegional)
          : options.extraAncient,
      extraModern:
        filterModRgb && options.extraModern
          ? options.extraModern.filter(keepRgbRegional)
          : options.extraModern,
      populationLayer,
    });

    rawPoints = pies.map(p => {
      const shareMap: Record<string, number> = {};
      const channelShares: number[] = new Array(activeKeys.length);
      let totalSel = 0;
      for (let k = 0; k < activeKeys.length; k++) {
        const key = activeKeys[k];
        const match = p.slices.find(s => s.key === key);
        const val = match ? clamp01(match.share) : 0;
        shareMap[key] = val;
        channelShares[k] = val;
        totalSel += val;
      }
      return {
        id: p.id,
        display: p.display,
        country: p.country,
        lat: p.lat,
        lon: p.lon,
        n: p.n,
        groupLabel: p.groupLabel,
        dateRange: p.dateRange,
        citationId: p.citationId,
        distance: p.distance,
        shares: shareMap,
        channelShares,
        totalSelectedShare: Math.min(1, totalSel),
      };
    });
  }

  const { cols, rows } = gridSize;
  const totalCells = cols * rows;
  const rgbRenderMode = resolveLayerRenderMode(populationLayer, rawPoints.length);
  const solvedMulti =
    rgbRenderMode === 'network-pins'
      ? {
          channelGrids: buildEmptyChannelGrids(activeKeys.length, totalCells),
          landMask: getCachedAdvancedLandMask(safeRegion, cols, rows, bounds, settlementEpoch).slice(),
        }
      : interpolateChannelsSharedKriging(
          rawPoints,
          activeKeys.length,
          pt => pt.channelShares,
          safeRegion,
          gridSize,
          clusterRadiusDeg,
          resolvedScope,
          epoch === 'modern' ? 'mean' : 'max',
          false,
          settlementEpoch,
        );
  const channelGrids: Float32Array[] = solvedMulti.channelGrids.map(g => g);
  const landMask: Uint8Array = maskEuropeanOutsideMena
    ? solvedMulti.landMask.slice()
    : solvedMulti.landMask;
  if (maskEuropeanOutsideMena) {
    maskLandGridOutsideMena(landMask, cols, rows, bounds);
  }

  const totalWeightGrid = new Float32Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    if (!landMask[i]) {
      totalWeightGrid[i] = 0;
      for (let k = 0; k < channelGrids.length; k++) channelGrids[k][i] = 0;
      continue;
    }
    if (metric === 'affinity') {
      let maxVal = 0;
      for (let k = 0; k < channelGrids.length; k++) {
        const v = clamp01(channelGrids[k][i]);
        channelGrids[k][i] = v;
        if (v > maxVal) maxVal = v;
      }
      totalWeightGrid[i] = maxVal;
    } else {
      let sum = 0;
      for (let k = 0; k < channelGrids.length; k++) sum += channelGrids[k][i];
      if (sum > 1) {
        const inv = 1 / sum;
        for (let k = 0; k < channelGrids.length; k++) {
          channelGrids[k][i] = clamp01(channelGrids[k][i] * inv);
        }
        totalWeightGrid[i] = 1;
      } else {
        totalWeightGrid[i] = clamp01(sum);
      }
    }
  }

  const { annotatedAnchors } = collapseCoLocatedAnchors(
    rawPoints,
    pt => pt.totalSelectedShare,
    'max',
    clusterRadiusDeg,
  );
  const visiblePoints = annotatedAnchors.filter(
    p =>
      p.lon >= bounds.minLon &&
      p.lon <= bounds.maxLon &&
      p.lat >= bounds.minLat &&
      p.lat <= bounds.maxLat,
  );

  return {
    epoch,
    sourceBasis,
    granularity,
    metric,
    region: safeRegion,
    worldScope: resolvedScope,
    populationLayer,
    renderMode: rgbRenderMode,
    bounds,
    cols,
    rows,
    groupKeys: activeKeys,
    defaultColors,
    channelGrids,
    totalWeightGrid,
    landMask,
    points: visiblePoints.length > 0 ? visiblePoints : annotatedAnchors,
    methodologyNote: RGB_BLEND_METHODOLOGY_NOTE,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

/**
 * Compute an upgraded People Groups territory map supporting solid dominance fills,
 * two-color striped hybrid contact zones (top2 >= 0.22 and top1 - top2 < 0.16), and
 * area-weighted contiguous cluster centroid label anchors across both parent and subgroup
 * granularity, all 5 epochs, and all 7 regions plus Global.
 */
export function computeHybridTerritoryMap(
  epoch: MapEpoch,
  sourceBasis: MapEpoch,
  region: MapRegionId,
  options: HybridTerritoryMapOptions = {},
): HybridTerritoryMapResult {
  const t0 = nowMs();
  const safeRegion = resolveSafeRegion(region);
  const resolvedScope = inferScopeFromRegion(safeRegion, options.worldScope);
  const populationLayer = resolveSafePopulationLayer(options.populationLayer);
  const granularity: GranularityMode = options.granularity ?? 'parent';
  const includePeriphery = Boolean(options.includePeriphery ?? (safeRegion === 'mediterranean'));
  const adcPenalty: AdcPenalty = options.adcPenalty ?? 0;
  const gridSize =
    options.gridSize ??
    (safeRegion === 'world' || resolvedScope === 'global' ? DEFAULT_GLOBAL_MAP_GRID : DEFAULT_MAP_GRID);
  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const baseModern = options.populations ?? MODERN_POPULATIONS;
  const allCohorts = combineUniqueById(baseCohorts, options.extraAncient);
  const rawAllModern = combineUniqueById(baseModern, options.extraModern);
  const hasModern2026Composites =
    epoch === 'modern' &&
    rawAllModern.some(
      p =>
        isAlternativeModernComposite(p) &&
        (p as { readonly alternativeEra?: string }).alternativeEra === 'modern_2026',
    );
  const defaultClusterRadius =
    hasModern2026Composites && safeRegion !== 'world' ? 0.25 : DEFAULT_CLUSTER_RADIUS_DEG;
  const clusterRadiusDeg = Math.max(0, finiteOr(options.clusterRadiusDeg, defaultClusterRadius));
  const minSecondaryShare = clamp01(finiteOr(options.hybridMinSecondaryShare, 0.22));
  const maxLeadGap = clamp01(finiteOr(options.hybridMaxLeadGap, 0.16));
  const pluralityMaxPrimaryShare = clamp01(
    finiteOr(options.pluralityMaxPrimaryShare, hasModern2026Composites ? 0.5 : 0),
  );
  const pluralityMinSecondaryShare = clamp01(
    finiteOr(options.pluralityMinSecondaryShare, hasModern2026Composites ? 0.11 : 0),
  );
  const activeChannelMinShare = hasModern2026Composites ? 0.04 : 0.05;
  const settlementEpoch = resolveSettlementEpoch(epoch, rawAllModern);
  const allModern =
    populationLayer === 'trans-atlantic-diaspora'
      ? rawAllModern
      : filterIndigenousModernPopulations(rawAllModern);
  const parentMap = buildParentGroupMap(
    allCohorts,
    options.addedGroups?.includes('Americas Post-1492 Admixed') ||
      populationLayer === 'trans-atlantic-diaspora'
      ? rawAllModern
      : allModern,
  );

  const addedGroupSet = new Set(options.addedGroups ?? []);
  const keepRegionalAnchor = (item: AncientCohort | ModernPopulation): boolean =>
    (item.subgroup !== undefined && addedGroupSet.has(item.subgroup)) || !isMinorityDiasporaEnclave(item);
  const filterAncient = populationLayer === 'regional' && (epoch !== 'modern' || sourceBasis !== 'modern');
  const hybridBaseCohorts = filterAncient ? baseCohorts.filter(keepRegionalAnchor) : baseCohorts;
  const hybridExtraAncient =
    filterAncient && options.extraAncient
      ? options.extraAncient.filter(keepRegionalAnchor)
      : options.extraAncient;
  const filterModern = populationLayer === 'regional' && (epoch === 'modern' || sourceBasis === 'modern');
  let hybridBaseModern = filterModern ? baseModern.filter(keepRegionalAnchor) : baseModern;
  let hybridExtraModern =
    filterModern && options.extraModern
      ? options.extraModern.filter(keepRegionalAnchor)
      : options.extraModern;
  if (epoch === 'modern' && hasModern2026Composites) {
    const comps2026 = rawAllModern.filter(
      m =>
        isAlternativeModernComposite(m) &&
        (m as { readonly alternativeEra?: string }).alternativeEra === 'modern_2026',
    );
    const countryCompCount2026 = new Map<string, number>();
    for (let j = 0; j < comps2026.length; j++) {
      const ck = comps2026[j].country.toLowerCase();
      countryCompCount2026.set(ck, (countryCompCount2026.get(ck) ?? 0) + 1);
    }
    const isSuppressedBy2026 = (m: ModernPopulation, isExtra: boolean): boolean => {
      if (isAlternativeModernComposite(m)) return false;
      const mRec = m as { readonly isConstituentStratum?: boolean };
      if (mRec.isConstituentStratum) return false;
      const mCountry = m.country.toLowerCase();
      const normCountry =
        mCountry === 'england' ||
        mCountry === 'scotland' ||
        mCountry === 'wales' ||
        mCountry === 'northern ireland' ||
        mCountry === 'uk'
          ? 'united kingdom'
          : mCountry;
      // Only purge shard cohorts country-wide when multiple sub-national 2026 composites blanket that country.
      if (isExtra && normCountry.length > 0 && (countryCompCount2026.get(normCountry) ?? 0) > 1) {
        return true;
      }
      for (let j = 0; j < comps2026.length; j++) {
        const comp = comps2026[j];
        const dLon = shortestLonDeltaDeg(comp.lon, m.lon);
        const dLat = m.lat - comp.lat;
        const dSq = dLon * dLon + dLat * dLat;
        if (dSq <= 0.45 * 0.45) return true;
        if (isExtra && dSq <= 2.2 * 2.2) return true;
        const cCountry = comp.country.toLowerCase();
        const singleCountryRadiusSq =
          !isExtra && normCountry === cCountry && (countryCompCount2026.get(cCountry) ?? 0) === 1
            ? 5.0 * 5.0
            : 2.5 * 2.5;
        if (
          normCountry.length > 0 &&
          (normCountry === cCountry || cCountry.includes(normCountry)) &&
          dSq <= singleCountryRadiusSq
        ) {
          return true;
        }
      }
      return false;
    };
    hybridBaseModern = hybridBaseModern.filter(m => !isSuppressedBy2026(m, false));
    if (hybridExtraModern) {
      hybridExtraModern = hybridExtraModern.filter(m => !isSuppressedBy2026(m, true));
    }
  }

  const maskNonEuropeanMed = resolvedScope === 'europe' && !includePeriphery;
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !includePeriphery;

  const rawPies = computePiesWithSparseFallback(epoch, sourceBasis, safeRegion, {
    granularity,
    presetId: options.presetId,
    worldScope: resolvedScope,
    includePeriphery,
    excludedGroups: options.excludedGroups,
    addedGroups: options.addedGroups,
    adcPenalty,
    knownGroupPinning: options.knownGroupPinning,
    cohorts: hybridBaseCohorts,
    populations: hybridBaseModern,
    extraAncient: hybridExtraAncient,
    extraModern: hybridExtraModern,
    populationLayer,
  });

  const pies = maskNonEuropeanMed
    ? (() => {
        const euOnly = rawPies.filter(p => !isNonEuropeanMedShore(p.lon, p.lat));
        return euOnly.length > 0 ? euOnly : rawPies;
      })()
    : rawPies;

  // Discover active groups with meaningful presence across sites.
  const maxShareByGroup = new Map<string, number>();
  const siteCountByGroup = new Map<string, number>();
  for (let i = 0; i < pies.length; i++) {
    const slices = pies[i].slices;
    for (let j = 0; j < slices.length; j++) {
      const s = slices[j];
      if (s.share <= 0) continue;
      const prevMax = maxShareByGroup.get(s.key) ?? 0;
      if (s.share > prevMax) maxShareByGroup.set(s.key, s.share);
      if (s.share >= 0.08) {
        siteCountByGroup.set(s.key, (siteCountByGroup.get(s.key) ?? 0) + 1);
      }
    }
  }

  const catalogOrder = listEpochGroups(
    sourceBasis,
    granularity,
    allCohorts,
    allModern,
    resolvedScope,
    includePeriphery,
  ).map(e => e.group);
  const activeKeys: string[] = [];
  const seenKeys = new Set<string>();
  for (let i = 0; i < catalogOrder.length; i++) {
    const g = catalogOrder[i];
    if ((maxShareByGroup.get(g) ?? 0) >= activeChannelMinShare && !seenKeys.has(g)) {
      seenKeys.add(g);
      activeKeys.push(g);
    }
  }
  for (const [g, mx] of maxShareByGroup.entries()) {
    if (mx >= activeChannelMinShare && !seenKeys.has(g)) {
      seenKeys.add(g);
      activeKeys.push(g);
    }
  }
  if (activeKeys.length === 0) {
    for (const g of maxShareByGroup.keys()) activeKeys.push(g);
  }

  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const { cols, rows } = gridSize;
  const totalCells = cols * rows;
  const primaryIdx = new Int16Array(totalCells);
  const secondaryIdx = new Int16Array(totalCells);
  primaryIdx.fill(-1);
  secondaryIdx.fill(-1);
  const isHybridGrid = new Uint8Array(totalCells);
  const primaryShare = new Float32Array(totalCells);
  const secondaryShare = new Float32Array(totalCells);

  const hybridRenderMode: PopulationLayerRenderMode =
    populationLayer !== 'regional' && pies.length < 4 ? 'network-pins' : 'kriging';
  if (activeKeys.length === 0 || pies.length === 0 || hybridRenderMode === 'network-pins') {
    const landMask = getCachedAdvancedLandMask(safeRegion, cols, rows, bounds, settlementEpoch).slice();
    if (maskNonEuropeanMed || maskEuropeanOutsideMena) {
      const lonSpan = bounds.maxLon - bounds.minLon;
      const latSpan = bounds.maxLat - bounds.minLat;
      const invColsM1 = cols > 1 ? 1 / (cols - 1) : 0;
      const invRowsM1 = rows > 1 ? 1 / (rows - 1) : 0;
      for (let r = 0; r < rows; r++) {
        const lat = bounds.maxLat - r * invRowsM1 * latSpan;
        const rowOff = r * cols;
        for (let c = 0; c < cols; c++) {
          const cellIdx = rowOff + c;
          if (!landMask[cellIdx]) continue;
          const lon = bounds.minLon + c * invColsM1 * lonSpan;
          if (
            (maskNonEuropeanMed && isNonEuropeanMedShore(lon, lat)) ||
            (maskEuropeanOutsideMena && isEuropeanLandOutsideMena(lon, lat))
          ) {
            landMask[cellIdx] = 0;
          }
        }
      }
    }
    const annotatedSparse =
      pies.length > 0
        ? collapseCoLocatedAnchors(pies, pt => (pt.slices.length > 0 ? pt.slices[0].share : 0), 'max', clusterRadiusDeg)
            .annotatedAnchors
        : [];
    return {
      epoch,
      sourceBasis,
      granularity,
      region: safeRegion,
      worldScope: resolvedScope,
      populationLayer,
      renderMode: hybridRenderMode,
      bounds,
      cols,
      rows,
      primaryIdx,
      secondaryIdx,
      isHybridGrid,
      primaryShare,
      secondaryShare,
      channelGrids: [],
      landMask,
      groupKeys: activeKeys,
      groups: [],
      hybridZones: [],
      labels: [],
      points: annotatedSparse,
      hybridThresholds: {
        minSecondaryShare,
        maxLeadGap,
        pluralityMaxPrimaryShare,
        pluralityMinSecondaryShare,
      },
      methodologyNote: HYBRID_TERRITORY_METHODOLOGY_NOTE,
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }

  const keyToIdx = new Map<string, number>();
  for (let k = 0; k < activeKeys.length; k++) keyToIdx.set(activeKeys[k], k);

  const shareMatrix = pies.map(p => {
    const arr = new Float32Array(activeKeys.length);
    for (let j = 0; j < p.slices.length; j++) {
      const idx = keyToIdx.get(p.slices[j].key);
      if (idx !== undefined) arr[idx] = clamp01(p.slices[j].share);
    }
    return arr;
  });

  const solvedMulti = interpolateChannelsSharedKriging(
    pies,
    activeKeys.length,
    (_pt, pi) => shareMatrix[pi],
    safeRegion,
    gridSize,
    clusterRadiusDeg,
    resolvedScope,
    'mean',
    false,
    settlementEpoch,
    hasModern2026Composites
      ? 0.004
      : epoch === 'modern' || safeRegion !== 'world'
        ? 0.015
        : undefined,
    safeRegion === 'world' ? undefined : 240,
  );
  const channelGrids: readonly Float32Array[] = solvedMulti.channelGrids;
  const landMask: Uint8Array = solvedMulti.landMask;

  const applyAncientSupportMask = epoch !== 'modern';
  if (maskNonEuropeanMed || maskEuropeanOutsideMena || applyAncientSupportMask) {
    const supportRadiusKm = safeRegion === 'world' ? 1450 : 950;
    const maxLatDeg = supportRadiusKm / 110.5;
    const lonSpan = bounds.maxLon - bounds.minLon;
    const latSpan = bounds.maxLat - bounds.minLat;
    const invColsM1 = cols > 1 ? 1 / (cols - 1) : 0;
    const invRowsM1 = rows > 1 ? 1 / (rows - 1) : 0;
    const siteCount = pies.length;
    const siteLats = new Float64Array(siteCount);
    const siteLons = new Float64Array(siteCount);
    for (let s = 0; s < siteCount; s++) {
      siteLats[s] = pies[s].lat;
      siteLons[s] = pies[s].lon;
    }
    const colLons = new Float64Array(cols);
    for (let c = 0; c < cols; c++) {
      colLons[c] = bounds.minLon + c * invColsM1 * lonSpan;
    }
    for (let r = 0; r < rows; r++) {
      const lat = bounds.maxLat - r * invRowsM1 * latSpan;
      const rowOff = r * cols;
      for (let c = 0; c < cols; c++) {
        const cellIdx = rowOff + c;
        if (!landMask[cellIdx]) continue;
        const lon = colLons[c];
        if (maskNonEuropeanMed && isNonEuropeanMedShore(lon, lat)) {
          landMask[cellIdx] = 0;
          continue;
        }
        if (maskEuropeanOutsideMena && isEuropeanLandOutsideMena(lon, lat)) {
          landMask[cellIdx] = 0;
          continue;
        }
        if (applyAncientSupportMask) {
          let supported = false;
          for (let s = 0; s < siteCount; s++) {
            if (Math.abs(lat - siteLats[s]) > maxLatDeg) continue;
            if (crossesBiogeographicBarrier(lon, lat, siteLons[s], siteLats[s], safeRegion)) {
              continue;
            }
            if (haversineKm(lat, lon, siteLats[s], siteLons[s]) <= supportRadiusKm) {
              supported = true;
              break;
            }
          }
          if (!supported) {
            landMask[cellIdx] = 0;
          }
        }
      }
    }
  }

  const gCount = activeKeys.length;
  const parentIdList: string[] = [];
  const parentNameToId = new Map<string, number>();
  const parentIdxByGroup = new Int32Array(gCount);
  for (let k = 0; k < gCount; k++) {
    const pName = parentMap.get(activeKeys[k]) ?? activeKeys[k];
    let pid = parentNameToId.get(pName);
    if (pid === undefined) {
      pid = parentIdList.length;
      parentNameToId.set(pName, pid);
      parentIdList.push(pName);
    }
    parentIdxByGroup[k] = pid;
  }
  const useParentGuard = granularity === 'subgroup' && parentIdList.length < gCount;
  const parentTotals = useParentGuard ? new Float64Array(parentIdList.length) : null;
  const parentBestIdx = useParentGuard ? new Int32Array(parentIdList.length) : null;
  const parentBestVal = useParentGuard ? new Float64Array(parentIdList.length) : null;
  const solidCounts = new Int32Array(gCount);
  const hybridCounts = new Int32Array(gCount);
  const shareSums = new Float64Array(gCount);
  const shareCellCounts = new Int32Array(gCount);
  const hybridZoneAcc = new Map<
    string,
    {
      aIdx: number;
      bIdx: number;
      cellCount: number;
      countLeadA: number;
      countLeadB: number;
      sumA: number;
      sumB: number;
    }
  >();

  for (let i = 0; i < totalCells; i++) {
    if (!landMask[i]) {
      for (let k = 0; k < gCount; k++) channelGrids[k][i] = 0;
      continue;
    }
    let sum = 0;
    for (let k = 0; k < gCount; k++) sum += channelGrids[k][i];
    if (sum <= 1e-6) {
      for (let k = 0; k < gCount; k++) channelGrids[k][i] = 0;
      continue;
    }
    const inv = 1 / sum;

    let top1Idx = -1;
    let top1Val = -1;
    let top2Idx = -1;
    let top2Val = -1;
    if (parentTotals && parentBestIdx && parentBestVal) {
      parentTotals.fill(0);
      parentBestIdx.fill(-1);
      parentBestVal.fill(-1);
    }

    for (let k = 0; k < gCount; k++) {
      const v = clamp01(channelGrids[k][i] * inv);
      channelGrids[k][i] = v;
      if (parentTotals && parentBestIdx && parentBestVal) {
        const pid = parentIdxByGroup[k];
        parentTotals[pid] += v;
        if (v > parentBestVal[pid]) {
          parentBestVal[pid] = v;
          parentBestIdx[pid] = k;
        }
      }
      if (v > top1Val) {
        top2Val = top1Val;
        top2Idx = top1Idx;
        top1Val = v;
        top1Idx = k;
      } else if (v > top2Val) {
        top2Val = v;
        top2Idx = k;
      }
    }

    if (top1Idx < 0) continue;
    let forceParentHybrid = false;
    // H5-A-02: Preserve primaryShare >= secondaryShare on every cell and never paint a losing
    // subgroup solid over a higher-share winner. When a rival parent's split sibling subgroups
    // rival or exceed top1's parent, promote the cell into a striped hybrid pairing top1 with
    // the rival parent's leading subgroup instead of inverting primary and secondary.
    if (parentTotals && parentBestIdx && parentBestVal) {
      const top1P = parentIdxByGroup[top1Idx];
      let rivalP = -1;
      let rivalPSum = -1;
      for (let p = 0; p < parentTotals.length; p++) {
        if (p === top1P) continue;
        const ps = parentTotals[p];
        if (ps > rivalPSum) {
          rivalPSum = ps;
          rivalP = p;
        }
      }
      if (
        maxLeadGap > 0 &&
        rivalP >= 0 &&
        top1Val < 0.65 &&
        rivalPSum >= minSecondaryShare &&
        parentTotals[top1P] - rivalPSum < maxLeadGap
      ) {
        const altIdx = parentBestIdx[rivalP];
        const altVal = parentBestVal[rivalP];
        if (altIdx >= 0 && altVal >= 0.14 && altIdx !== top1Idx) {
          if (
            top2Idx < 0 ||
            parentIdxByGroup[top2Idx] === top1P ||
            altVal >= top2Val - 0.08
          ) {
            top2Idx = altIdx;
            top2Val = altVal;
          }
          forceParentHybrid = true;
        }
      }
    }

    const s2 = top2Idx >= 0 ? Math.max(0, top2Val) : 0;
    const classicHybrid =
      forceParentHybrid ||
      (s2 >= minSecondaryShare && top1Val - s2 < maxLeadGap);
    const pluralityHybrid =
      pluralityMaxPrimaryShare > 0 &&
      ((top1Val < pluralityMaxPrimaryShare && s2 >= pluralityMinSecondaryShare) ||
        (hasModern2026Composites && top1Val < 0.62 && s2 >= 0.15));
    const isHybrid = top2Idx >= 0 && (classicHybrid || pluralityHybrid);

    primaryIdx[i] = top1Idx;
    secondaryIdx[i] = isHybrid ? top2Idx : -1;
    isHybridGrid[i] = isHybrid ? 1 : 0;
    primaryShare[i] = top1Val;
    secondaryShare[i] = s2;

    shareSums[top1Idx] += top1Val;
    shareCellCounts[top1Idx] += 1;

    if (isHybrid && top2Idx >= 0) {
      hybridCounts[top1Idx] += 1;
      hybridCounts[top2Idx] += 1;
      shareSums[top2Idx] += s2;
      shareCellCounts[top2Idx] += 1;

      const aIdx = top1Idx < top2Idx ? top1Idx : top2Idx;
      const bIdx = top1Idx < top2Idx ? top2Idx : top1Idx;
      const pairKey = `${aIdx}:${bIdx}`;
      let rec = hybridZoneAcc.get(pairKey);
      if (!rec) {
        rec = { aIdx, bIdx, cellCount: 0, countLeadA: 0, countLeadB: 0, sumA: 0, sumB: 0 };
        hybridZoneAcc.set(pairKey, rec);
      }
      rec.cellCount += 1;
      if (top1Idx === aIdx) {
        rec.countLeadA += 1;
        rec.sumA += top1Val;
        rec.sumB += s2;
      } else {
        rec.countLeadB += 1;
        rec.sumB += top1Val;
        rec.sumA += s2;
      }
    } else {
      solidCounts[top1Idx] += 1;
    }
  }

  const groups: HybridTerritoryGroupEntry[] = activeKeys.map((key, idx) => {
    const sw = swatchForGroup(key, idx);
    const totalCellCount = solidCounts[idx] + hybridCounts[idx];
    return {
      index: idx,
      key,
      label: key,
      parentGroup: parentMap.get(key) ?? key,
      color: sw.color,
      ink: sw.ink,
      solidCellCount: solidCounts[idx],
      hybridCellCount: hybridCounts[idx],
      totalCellCount,
      meanShare: shareCellCounts[idx] > 0 ? shareSums[idx] / shareCellCounts[idx] : 0,
      siteCount: siteCountByGroup.get(key) ?? 0,
    };
  });

  const hybridZones: HybridZoneSummary[] = Array.from(hybridZoneAcc.values())
    .sort((a, b) => b.cellCount - a.cellCount)
    .map(rec => {
      const aFirst =
        rec.countLeadA > rec.countLeadB ||
        (rec.countLeadA === rec.countLeadB && rec.sumA >= rec.sumB);
      const leadIdx = aFirst ? rec.aIdx : rec.bIdx;
      const followIdx = aFirst ? rec.bIdx : rec.aIdx;
      const pKey = activeKeys[leadIdx];
      const sKey = activeKeys[followIdx];
      const hybridLabel = formatHybridLabel(pKey, sKey);
      return {
        key: hybridLabel,
        hybridLabel,
        primaryKey: pKey,
        secondaryKey: sKey,
        primaryColor: swatchForGroup(pKey, leadIdx).color,
        secondaryColor: swatchForGroup(sKey, followIdx).color,
        cellCount: rec.cellCount,
        meanPrimaryShare: (leadIdx === rec.aIdx ? rec.sumA : rec.sumB) / rec.cellCount,
        meanSecondaryShare: (leadIdx === rec.aIdx ? rec.sumB : rec.sumA) / rec.cellCount,
      };
    });

  const labels = extractContiguousClusterLabels({
    primaryIdx,
    secondaryIdx,
    primaryShare,
    secondaryShare,
    landMask,
    cols,
    rows,
    bounds,
    keys: activeKeys,
    parentGroupByKey: key => parentMap.get(key) ?? key,
    colorByKey: (key, idx) => swatchForGroup(key, idx).color,
  });

  const { annotatedAnchors } = collapseCoLocatedAnchors(
    pies,
    p => (p.slices.length > 0 ? p.slices[0].share : 0),
    'max',
    clusterRadiusDeg,
  );
  const visiblePoints = annotatedAnchors.filter(
    p =>
      p.lon >= bounds.minLon &&
      p.lon <= bounds.maxLon &&
      p.lat >= bounds.minLat &&
      p.lat <= bounds.maxLat,
  );

  return {
    epoch,
    sourceBasis,
    granularity,
    region: safeRegion,
    worldScope: resolvedScope,
    populationLayer,
    renderMode: hybridRenderMode,
    bounds,
    cols,
    rows,
    primaryIdx,
    secondaryIdx,
    isHybridGrid,
    primaryShare,
    secondaryShare,
    channelGrids,
    landMask,
    groupKeys: activeKeys,
    groups,
    hybridZones,
    labels,
    points: visiblePoints.length > 0 ? visiblePoints : annotatedAnchors,
    hybridThresholds: {
      minSecondaryShare,
      maxLeadGap,
      pluralityMaxPrimaryShare,
      pluralityMinSecondaryShare,
    },
    methodologyNote: HYBRID_TERRITORY_METHODOLOGY_NOTE,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

function computePredominantUniparentalMap(
  lineage: 'ydna' | 'mtdna',
  epoch: MapEpoch,
  region: MapRegionId,
  options: PredominantYdnaMapOptions = {},
): PredominantYdnaMapResult {
  const isMt = lineage === 'mtdna';
  const getEntry = isMt ? getMtDnaEntry : getHaplogroupEntry;
  const getKey = isMt ? getMtDnaKey : getHaplogroupKey;
  const caveatNote = isMt ? MTDNA_INTERPRETIVE_CAVEAT : YDNA_INTERPRETIVE_CAVEAT;
  const methodologyNote = isMt
    ? PREDOMINANT_MTDNA_METHODOLOGY_NOTE
    : PREDOMINANT_YDNA_METHODOLOGY_NOTE;

  const t0 = nowMs();
  const safeRegion = resolveSafeRegion(region);
  const resolvedScope = inferScopeFromRegion(safeRegion, options.worldScope);
  const populationLayer = resolveSafePopulationLayer(options.populationLayer);
  const granularity: HaplogroupGranularity = options.granularity ?? 'macro';
  const includePeriphery = Boolean(options.includePeriphery ?? (safeRegion === 'mediterranean'));
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !includePeriphery;
  const includeViewportPeriphery =
    includePeriphery || (safeRegion !== 'world' && !maskEuropeanOutsideMena);
  const gridSize =
    options.gridSize ??
    (safeRegion === 'world' || resolvedScope === 'global' ? DEFAULT_GLOBAL_MAP_GRID : DEFAULT_MAP_GRID);
  const clusterRadiusDeg = Math.max(0, finiteOr(options.clusterRadiusDeg, DEFAULT_CLUSTER_RADIUS_DEG));
  const minSecondaryShare = clamp01(finiteOr(options.transitionMinSecondary, 0.20));
  const maxLeadGap = clamp01(finiteOr(options.transitionMaxLeadGap, 0.15));

  const excludedSet = new Set<string>();
  const rawExcluded: readonly string[] = options.excludedClades
    ? Array.from(options.excludedClades)
    : [];
  const allSubclades = granularity === 'subclade' ? getKey('subclade', 'global') : null;
  for (let i = 0; i < rawExcluded.length; i++) {
    const raw = typeof rawExcluded[i] === 'string' ? rawExcluded[i].trim() : '';
    if (!raw) continue;
    const entry = getEntry(raw);
    const canonical = entry?.id ?? raw;
    excludedSet.add(canonical);
    if (allSubclades && entry?.isMacro) {
      for (let j = 0; j < allSubclades.length; j++) {
        if (allSubclades[j].macroGroup === entry.id) {
          excludedSet.add(allSubclades[j].id);
        }
      }
    }
  }

  const rawCombinedModern = combineUniqueById(
    options.populations ?? MODERN_POPULATIONS,
    options.extraModern,
  );
  const settlementEpoch = resolveSettlementEpoch(epoch, rawCombinedModern);
  const eraModern =
    epoch === 'modern' && populationLayer !== 'trans-atlantic-diaspora'
      ? filterIndigenousModernPopulations(rawCombinedModern)
      : rawCombinedModern;
  const combinedModern =
    populationLayer !== 'regional'
      ? eraModern.filter(m => classifyPopulationLayer(m) === populationLayer)
      : eraModern;
  const rawCombinedCohorts = combineUniqueById(
    options.cohorts ?? ANCIENT_COHORTS,
    options.extraAncient,
  );
  const combinedCohorts =
    populationLayer !== 'regional'
      ? rawCombinedCohorts.filter(c => classifyPopulationLayer(c) === populationLayer)
      : rawCombinedCohorts;
  const scopedModern =
    populationLayer !== 'regional' || resolvedScope === 'global'
      ? combinedModern
      : maskEuropeanOutsideMena
        ? filterModernByScope(combinedModern, resolvedScope, false).filter(
            m => !isExcludedNonMenaCohort(m) && !isEuropeanLandOutsideMena(m.lon, m.lat),
          )
        : filterModernByScope(combinedModern, resolvedScope, includeViewportPeriphery);
  const scopedCohorts =
    populationLayer !== 'regional' || resolvedScope === 'global'
      ? combinedCohorts
      : maskEuropeanOutsideMena
        ? filterAncientByScope(combinedCohorts, resolvedScope, false).filter(
            c => !isExcludedNonMenaCohort(c) && !isEuropeanLandOutsideMena(c.lon, c.lat),
          )
        : filterAncientByScope(combinedCohorts, resolvedScope, includeViewportPeriphery);

  const includePost1492 = populationLayer === 'trans-atlantic-diaspora';
  const mtWorldScope = populationLayer !== 'regional' ? 'global' : resolvedScope;
  const scopedPoints = isMt
    ? computeMtDnaMapPoints(epoch, granularity, 'world', {
        worldScope: mtWorldScope,
        includePeriphery: includeViewportPeriphery,
        includePost1492,
        populations: scopedModern,
        cohorts: scopedCohorts,
      })
    : computeHaplogroupMapPoints(epoch, granularity, 'world', {
        includePrehistoric: options.includePrehistoric,
        includePost1492,
        populations: scopedModern,
        cohorts: scopedCohorts,
      });
  const rawAllPoints =
    scopedPoints.length >= 2 || maskEuropeanOutsideMena || populationLayer !== 'regional'
      ? scopedPoints
      : isMt
        ? computeMtDnaMapPoints(epoch, granularity, 'world', {
            populations: combinedModern,
            cohorts: combinedCohorts,
          })
        : computeHaplogroupMapPoints(epoch, granularity, 'world', {
            includePrehistoric: options.includePrehistoric,
            populations: combinedModern,
            cohorts: combinedCohorts,
          });
  const allPoints = filterUniparentalPointsForLayer(
    rawAllPoints,
    isMt,
    populationLayer,
    scopedModern,
    scopedCohorts,
    classifyPopulationLayer,
  );
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const activePoints = selectPaddedPointsForLayer(allPoints, safeRegion, populationLayer, bounds);

  const YDNA_DIASPORA_RE = /\b(?:ashkenazi|sephardic|mizrahi|jew(?:ish|s)?|romani|sinti|kalderash)\b/i;
  const krigingPoints =
    epoch === 'modern' && populationLayer === 'regional'
      ? (() => {
          const singletonScreened = filterModernSurfaceAnchors(
            activePoints.map(pt => ({ ...pt, value: pt.dominantShare })),
          );
          const nonDiaspora = singletonScreened.filter(
            pt => !YDNA_DIASPORA_RE.test(`${pt.id} ${pt.display}`),
          );
          const pool = nonDiaspora.length >= 2 ? nonDiaspora : singletonScreened;
          const wellSampled = pool.filter(
            pt => typeof pt.n === 'number' && Number.isFinite(pt.n) && pt.n >= 8,
          );
          if (wellSampled.length < 2) return pool;
          const filtered = pool.filter(pt => {
            const nVal = typeof pt.n === 'number' && Number.isFinite(pt.n) ? pt.n : 0;
            if (nVal >= 8) return true;
            if (pt.id.startsWith('m17_') || pt.id.startsWith('xmod_')) return false;
            for (let j = 0; j < wellSampled.length; j++) {
              const o = wellSampled[j];
              if (Math.hypot(o.lon - pt.lon, o.lat - pt.lat) <= 4.0) return false;
            }
            return true;
          });
          return filtered.length >= 2 ? filtered : pool;
        })()
      : activePoints;

  const scopedKeyEntries = getKey(granularity, resolvedScope, includeViewportPeriphery);
  const globalKeyEntries = getKey(granularity, 'global');
  const allowedByScope = new Set(scopedKeyEntries.map(k => k.id));

  const maxFreqByClade = new Map<string, number>();
  const siteCountByClade = new Map<string, number>();
  for (let i = 0; i < krigingPoints.length; i++) {
    const slices = krigingPoints[i].slices;
    for (let j = 0; j < slices.length; j++) {
      const s = slices[j];
      if (excludedSet.has(s.key) || s.share <= 0) continue;
      const prev = maxFreqByClade.get(s.key) ?? 0;
      if (s.share > prev) maxFreqByClade.set(s.key, s.share);
      if (s.share >= 0.08) {
        siteCountByClade.set(s.key, (siteCountByClade.get(s.key) ?? 0) + 1);
      }
    }
  }

  const cladeKeys: string[] = [];
  const seenClades = new Set<string>();
  for (let i = 0; i < globalKeyEntries.length; i++) {
    const cid = globalKeyEntries[i].id;
    if (excludedSet.has(cid)) continue;
    const mx = maxFreqByClade.get(cid) ?? 0;
    const eligible = (allowedByScope.has(cid) && mx >= 0.06) || mx >= 0.15;
    if (eligible && !seenClades.has(cid)) {
      seenClades.add(cid);
      cladeKeys.push(cid);
    }
  }
  for (const [cid, mx] of maxFreqByClade.entries()) {
    if (!excludedSet.has(cid) && mx >= 0.15 && !seenClades.has(cid)) {
      seenClades.add(cid);
      cladeKeys.push(cid);
    }
  }
  if (cladeKeys.length === 0) {
    for (const cid of maxFreqByClade.keys()) {
      if (!excludedSet.has(cid)) cladeKeys.push(cid);
    }
  }

  const { cols, rows } = gridSize;
  const totalCells = cols * rows;
  const primaryIdx = new Int16Array(totalCells);
  const secondaryIdx = new Int16Array(totalCells);
  primaryIdx.fill(-1);
  secondaryIdx.fill(-1);
  const isTransitionGrid = new Uint8Array(totalCells);
  const primaryShare = new Float32Array(totalCells);
  const secondaryShare = new Float32Array(totalCells);

  const uniRenderMode: PopulationLayerRenderMode =
    populationLayer !== 'regional' && activePoints.length < 4 ? 'network-pins' : 'kriging';
  if (cladeKeys.length === 0 || activePoints.length === 0 || uniRenderMode === 'network-pins') {
    const landMask = getCachedAdvancedLandMask(safeRegion, cols, rows, bounds, settlementEpoch).slice();
    if (maskEuropeanOutsideMena) {
      maskLandGridOutsideMena(landMask, cols, rows, bounds);
    }
    const sparsePts =
      activePoints.length > 0
        ? collapseCoLocatedAnchors(activePoints, pt => pt.dominantShare, 'max', clusterRadiusDeg).annotatedAnchors
        : [];
    return {
      epoch,
      granularity,
      region: safeRegion,
      worldScope: resolvedScope,
      populationLayer,
      renderMode: uniRenderMode,
      bounds,
      cols,
      rows,
      primaryIdx,
      secondaryIdx,
      isTransitionGrid,
      primaryShare,
      secondaryShare,
      channelGrids: [],
      landMask,
      cladeKeys,
      clades: [],
      transitionZones: [],
      labels: [],
      points: sparsePts,
      transitionThresholds: { minSecondaryShare, maxLeadGap },
      caveatNote,
      methodologyNote,
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }

  const cladeToIdx = new Map<string, number>();
  for (let k = 0; k < cladeKeys.length; k++) cladeToIdx.set(cladeKeys[k], k);

  const freqMatrix = krigingPoints.map(pt => {
    const arr = new Float32Array(cladeKeys.length);
    for (let j = 0; j < pt.slices.length; j++) {
      const idx = cladeToIdx.get(pt.slices[j].key);
      if (idx !== undefined) arr[idx] = clamp01(pt.slices[j].share);
    }
    return arr;
  });

  const solvedMulti = interpolateChannelsSharedKriging(
    krigingPoints,
    cladeKeys.length,
    (_pt, pi) => freqMatrix[pi],
    safeRegion,
    gridSize,
    clusterRadiusDeg,
    resolvedScope,
    'mean',
    true,
    settlementEpoch,
  );
  const channelGrids: readonly Float32Array[] = solvedMulti.channelGrids;
  const landMask: Uint8Array = maskEuropeanOutsideMena
    ? solvedMulti.landMask.slice()
    : solvedMulti.landMask;
  if (maskEuropeanOutsideMena) {
    maskLandGridOutsideMena(landMask, cols, rows, bounds);
  }

  const cCount = cladeKeys.length;
  const solidCounts = new Int32Array(cCount);
  const transitionCounts = new Int32Array(cCount);
  const shareSums = new Float64Array(cCount);
  const shareCellCounts = new Int32Array(cCount);
  const transAcc = new Map<
    string,
    { aIdx: number; bIdx: number; cellCount: number; sumA: number; sumB: number }
  >();

  for (let i = 0; i < totalCells; i++) {
    if (!landMask[i]) {
      for (let k = 0; k < cCount; k++) channelGrids[k][i] = 0;
      continue;
    }
    let sum = 0;
    for (let k = 0; k < cCount; k++) sum += channelGrids[k][i];
    if (sum <= 1e-6) {
      for (let k = 0; k < cCount; k++) channelGrids[k][i] = 0;
      continue;
    }
    const inv = 1 / sum;

    let top1Idx = -1;
    let top1Val = -1;
    let top2Idx = -1;
    let top2Val = -1;

    for (let k = 0; k < cCount; k++) {
      const v = clamp01(channelGrids[k][i] * inv);
      channelGrids[k][i] = v;
      if (v > top1Val) {
        top2Val = top1Val;
        top2Idx = top1Idx;
        top1Val = v;
        top1Idx = k;
      } else if (v > top2Val) {
        top2Val = v;
        top2Idx = k;
      }
    }

    if (top1Idx < 0) continue;
    const s2 = top2Idx >= 0 ? Math.max(0, top2Val) : 0;
    const isTransition =
      top2Idx >= 0 && s2 >= minSecondaryShare && top1Val - s2 < maxLeadGap;

    primaryIdx[i] = top1Idx;
    secondaryIdx[i] = isTransition ? top2Idx : -1;
    isTransitionGrid[i] = isTransition ? 1 : 0;
    primaryShare[i] = top1Val;
    secondaryShare[i] = s2;

    shareSums[top1Idx] += top1Val;
    shareCellCounts[top1Idx] += 1;

    if (isTransition && top2Idx >= 0) {
      transitionCounts[top1Idx] += 1;
      transitionCounts[top2Idx] += 1;
      shareSums[top2Idx] += s2;
      shareCellCounts[top2Idx] += 1;

      const aIdx = top1Idx < top2Idx ? top1Idx : top2Idx;
      const bIdx = top1Idx < top2Idx ? top2Idx : top1Idx;
      const pairKey = `${aIdx}:${bIdx}`;
      let rec = transAcc.get(pairKey);
      if (!rec) {
        rec = { aIdx, bIdx, cellCount: 0, sumA: 0, sumB: 0 };
        transAcc.set(pairKey, rec);
      }
      rec.cellCount += 1;
      if (top1Idx === aIdx) {
        rec.sumA += top1Val;
        rec.sumB += s2;
      } else {
        rec.sumB += top1Val;
        rec.sumA += s2;
      }
    } else {
      solidCounts[top1Idx] += 1;
    }
  }

  const clades: PredominantYdnaCladeEntry[] = cladeKeys.map((key, idx) => {
    const entry = getEntry(key);
    const sw = swatchForGroup(key, idx, lineage);
    return {
      index: idx,
      key,
      label: entry?.label ?? key,
      macroGroup: entry?.macroGroup ?? key,
      color: sw.color,
      ink: sw.ink,
      solidCellCount: solidCounts[idx],
      transitionCellCount: transitionCounts[idx],
      totalCellCount: solidCounts[idx] + transitionCounts[idx],
      meanShare: shareCellCounts[idx] > 0 ? shareSums[idx] / shareCellCounts[idx] : 0,
      siteCount: siteCountByClade.get(key) ?? 0,
    };
  });

  const transitionZones: HybridZoneSummary[] = Array.from(transAcc.values())
    .sort((a, b) => b.cellCount - a.cellCount)
    .map(rec => {
      const leadIdx = rec.sumA >= rec.sumB ? rec.aIdx : rec.bIdx;
      const followIdx = rec.sumA >= rec.sumB ? rec.bIdx : rec.aIdx;
      const pKey = cladeKeys[leadIdx];
      const sKey = cladeKeys[followIdx];
      const hybridLabel = formatHybridLabel(pKey, sKey);
      return {
        key: hybridLabel,
        hybridLabel,
        primaryKey: pKey,
        secondaryKey: sKey,
        primaryColor: swatchForGroup(pKey, leadIdx, lineage).color,
        secondaryColor: swatchForGroup(sKey, followIdx, lineage).color,
        cellCount: rec.cellCount,
        meanPrimaryShare: (leadIdx === rec.aIdx ? rec.sumA : rec.sumB) / rec.cellCount,
        meanSecondaryShare: (leadIdx === rec.aIdx ? rec.sumB : rec.sumA) / rec.cellCount,
      };
    });

  const labels = extractContiguousClusterLabels({
    primaryIdx,
    secondaryIdx,
    primaryShare,
    secondaryShare,
    landMask,
    cols,
    rows,
    bounds,
    keys: cladeKeys,
    parentGroupByKey: key => getEntry(key)?.macroGroup ?? key,
    colorByKey: (key, idx) => swatchForGroup(key, idx, lineage).color,
  });

  const { annotatedAnchors } = collapseCoLocatedAnchors(
    activePoints,
    pt => pt.dominantShare,
    'max',
    clusterRadiusDeg,
  );
  const visiblePoints = annotatedAnchors.filter(
    p =>
      p.lon >= bounds.minLon &&
      p.lon <= bounds.maxLon &&
      p.lat >= bounds.minLat &&
      p.lat <= bounds.maxLat,
  );

  return {
    epoch,
    granularity,
    region: safeRegion,
    worldScope: resolvedScope,
    populationLayer,
    renderMode: uniRenderMode,
    bounds,
    cols,
    rows,
    primaryIdx,
    secondaryIdx,
    isTransitionGrid,
    primaryShare,
    secondaryShare,
    channelGrids,
    landMask,
    cladeKeys,
    clades,
    transitionZones,
    labels,
    points: visiblePoints.length > 0 ? visiblePoints : annotatedAnchors,
    transitionThresholds: { minSecondaryShare, maxLeadGap },
    caveatNote,
    methodologyNote,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}

/**
 * Compute a Predominant Y-DNA Haplogroup and Striped Transition Map across macro, subclade,
 * or ancestral granularity, all 5 epochs, and all 7 regions plus Global.
 */
export function computePredominantYdnaMap(
  epoch: MapEpoch,
  region: MapRegionId,
  options: PredominantYdnaMapOptions = {},
): PredominantYdnaMapResult {
  return computePredominantUniparentalMap('ydna', epoch, region, options);
}

/**
 * Mode 5 (Dominance): Compute a Predominant Maternal mtDNA Haplogroup and Hatched Transition
 * Map across macro, deep subclade, or ancestral granularity, all 5 epochs, and all 7 regions plus Global.
 */
export function computePredominantMtdnaMap(
  epoch: MapEpoch,
  region: MapRegionId,
  options: PredominantYdnaMapOptions = {},
): PredominantYdnaMapResult {
  return computePredominantUniparentalMap('mtdna', epoch, region, options);
}

interface AtlasSiteSample {
  readonly id: string;
  readonly display: string;
  readonly lat: number;
  readonly lon: number;
  readonly n: number;
  readonly share: number;
  readonly dateRange: string;
  readonly midCe: number | null;
  readonly citationId: string;
}

interface AtlasEpochCore {
  readonly epoch: MapEpoch;
  readonly lat: number;
  readonly lon: number;
  readonly meanShare: number;
  readonly peakShare: number;
  readonly sampleCount: number;
  readonly siteCount: number;
  readonly earliestDateRange: string;
  readonly earliestMidCe: number | null;
  readonly meanMidCe: number | null;
  readonly citationId: string;
}

const EPOCH_FALLBACK_MID_CE: Readonly<Record<MapEpoch, number>> = {
  copper_bronze: -2400,
  iron_age: -250,
  migration: 525,
  medieval: 1100,
  modern: 2000,
};

function formatApproxYearCallout(midCe: number | null, fallbackEpoch: MapEpoch): string {
  const raw = midCe !== null && Number.isFinite(midCe) ? midCe : EPOCH_FALLBACK_MID_CE[fallbackEpoch];
  const rounded = Math.round(raw / 50) * 50;
  if (rounded < 0) return `~${Math.abs(rounded)} BCE`;
  if (rounded === 0) return '~1 CE';
  return `~${rounded} CE`;
}

function sampleGridAtCoord(
  grid: Float32Array,
  landMask: Uint8Array,
  cols: number,
  rows: number,
  bounds: GeoBounds,
  lon: number,
  lat: number,
): number {
  const fx = ((lon - bounds.minLon) / Math.max(1e-6, bounds.maxLon - bounds.minLon)) * (cols - 1);
  const fy = ((bounds.maxLat - lat) / Math.max(1e-6, bounds.maxLat - bounds.minLat)) * (rows - 1);
  const c0 = Math.max(0, Math.min(cols - 1, Math.round(fx)));
  const r0 = Math.max(0, Math.min(rows - 1, Math.round(fy)));
  const idx0 = r0 * cols + c0;
  if (landMask[idx0]) return grid[idx0];

  for (let rad = 1; rad <= 3; rad++) {
    let sum = 0;
    let count = 0;
    for (let dr = -rad; dr <= rad; dr++) {
      const rr = r0 + dr;
      if (rr < 0 || rr >= rows) continue;
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
        const cc = c0 + dc;
        if (cc < 0 || cc >= cols) continue;
        const idx = rr * cols + cc;
        if (landMask[idx]) {
          sum += grid[idx];
          count += 1;
        }
      }
    }
    if (count > 0) return sum / count;
  }
  return 0;
}

function buildSpatialPeakCores(
  sites: readonly AtlasSiteSample[],
  epoch: MapEpoch,
  bounds: GeoBounds,
  safeRegion: MapRegionId,
  fallbackCitationId: string,
): readonly AtlasEpochCore[] {
  const visible = sites.filter(
    s =>
      safeRegion === 'world' ||
      (s.lon >= bounds.minLon &&
        s.lon <= bounds.maxLon &&
        s.lat >= bounds.minLat &&
        s.lat <= bounds.maxLat),
  );
  const pool = visible.length > 0 ? visible : sites;
  if (pool.length === 0) return [];

  let peakVal = 0;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].share > peakVal) peakVal = pool[i].share;
  }
  if (peakVal < 0.08) return [];

  const shareFloor = Math.max(0.10, peakVal * 0.42);
  const candidates = pool
    .filter(s => s.share >= shareFloor)
    .sort((a, b) => b.share - a.share || b.n - a.n || (a.id < b.id ? -1 : 1));
  if (candidates.length === 0) return [];

  const clusterKm = safeRegion === 'world' ? 850 : 280;
  const assigned = new Uint8Array(candidates.length);
  const cores: AtlasEpochCore[] = [];

  for (let i = 0; i < candidates.length && cores.length < 6; i++) {
    if (assigned[i]) continue;
    assigned[i] = 1;
    const seed = candidates[i];
    const members: AtlasSiteSample[] = [seed];
    for (let j = i + 1; j < candidates.length; j++) {
      if (assigned[j]) continue;
      if (haversineKm(seed.lat, seed.lon, candidates[j].lat, candidates[j].lon) <= clusterKm) {
        assigned[j] = 1;
        members.push(candidates[j]);
      }
    }

    let wSum = 0;
    let latSum = 0;
    let lonSinSum = 0;
    let lonCosSum = 0;
    let shareWSum = 0;
    let peakShare = 0;
    let sampleCount = 0;
    let midCeWSum = 0;
    let midCeWTotal = 0;
    let earliestMidCe: number | null = null;
    let earliestDateRange = epoch === 'modern' ? '~2000 CE' : seed.dateRange;
    let bestCitation = seed.citationId || fallbackCitationId;
    let bestCitScore = -1;

    for (let m = 0; m < members.length; m++) {
      const mem = members[m];
      const w = mem.share * mem.share * Math.sqrt(Math.max(1, mem.n));
      const lonRad = (mem.lon * Math.PI) / 180;
      wSum += w;
      latSum += mem.lat * w;
      lonSinSum += Math.sin(lonRad) * w;
      lonCosSum += Math.cos(lonRad) * w;
      shareWSum += mem.share * w;
      if (mem.share > peakShare) peakShare = mem.share;
      sampleCount += Math.max(1, mem.n);

      if (mem.midCe !== null) {
        midCeWSum += mem.midCe * w;
        midCeWTotal += w;
        if (earliestMidCe === null || mem.midCe < earliestMidCe) {
          earliestMidCe = mem.midCe;
          earliestDateRange = mem.dateRange;
        }
      }

      if (mem.citationId && mem.citationId.length > 0) {
        const citScore = mem.share * Math.log1p(Math.max(1, mem.n));
        if (citScore > bestCitScore) {
          bestCitScore = citScore;
          bestCitation = mem.citationId;
        }
      }
    }

    const circularLon =
      wSum > 0 && Math.hypot(lonSinSum, lonCosSum) > 1e-12
        ? normalizeLonDeg((Math.atan2(lonSinSum, lonCosSum) * 180) / Math.PI)
        : normalizeLonDeg(seed.lon);

    cores.push({
      epoch,
      lat: wSum > 0 ? latSum / wSum : seed.lat,
      lon: circularLon,
      meanShare: wSum > 0 ? clamp01(shareWSum / wSum) : clamp01(seed.share),
      peakShare: clamp01(peakShare),
      sampleCount,
      siteCount: members.length,
      earliestDateRange,
      earliestMidCe,
      meanMidCe: midCeWTotal > 0 ? midCeWSum / midCeWTotal : earliestMidCe,
      citationId: bestCitation || fallbackCitationId,
    });
  }

  return cores;
}

function inferSourceBasisForAutosomalKey(
  key: string,
  granularity: GranularityMode,
  preferredBasis: MapEpoch | undefined,
  cohorts: readonly AncientCohort[],
  modern: readonly ModernPopulation[],
  worldScope: WorldScopeId,
  includePeriphery: boolean,
): MapEpoch {
  const searchOrder: MapEpoch[] = preferredBasis
    ? [preferredBasis, ...CHRONOLOGICAL_EPOCHS.filter(e => e !== preferredBasis)]
    : ['iron_age', 'copper_bronze', 'migration', 'medieval', 'modern'];

  for (let i = 0; i < searchOrder.length; i++) {
    const ep = searchOrder[i];
    const groups = listEpochGroups(ep, granularity, cohorts, modern, worldScope, includePeriphery);
    if (groups.some(g => g.group === key)) return ep;
  }
  for (let i = 0; i < searchOrder.length; i++) {
    const ep = searchOrder[i];
    const groups = listEpochGroups(ep, granularity, cohorts, modern, 'global', false);
    if (groups.some(g => g.group === key)) return ep;
  }
  return preferredBasis ?? 'iron_age';
}

/**
 * Compute a Chronological Multi-Epoch Migration Arrow Atlas across all 5 epochs
 * (`copper_bronze`, `iron_age`, `migration`, `medieval`, `modern`) for either autosomal
 * groups (parent or subgroup) or Y-DNA clades (macro or subclade) across all 7 regions
 * plus Global. Derives earliest-epoch homeland origins, multi-hop curved Bezier expansion
 * arrows, and a combined 1:50m land-clipped peak background surface directly from cited cohorts.
 */
export function computeMultiEpochMigrationAtlas(
  kind: MigrationAtlasKind,
  selectedKeys: readonly string[],
  region: MapRegionId,
  options: MultiEpochMigrationAtlasOptions = {},
): MultiEpochMigrationAtlasResult {
  const t0 = nowMs();
  const safeRegion = resolveSafeRegion(region);
  const resolvedScope = inferScopeFromRegion(safeRegion, options.worldScope);
  const stepMode: MigrationAtlasStepMode = options.stepMode ?? 'full_chain';
  const includePeriphery = Boolean(options.includePeriphery ?? (safeRegion === 'mediterranean'));
  const adcPenalty: AdcPenalty = options.adcPenalty ?? 0;
  const gridSize = options.gridSize ?? DEFAULT_ATLAS_GRID;
  const clusterRadiusDeg = Math.max(0, finiteOr(options.clusterRadiusDeg, DEFAULT_CLUSTER_RADIUS_DEG));
  const maxArrows = Math.max(4, Math.min(60, Math.floor(finiteOr(options.maxArrows, 28))));
  const minDeltaGain = clamp01(finiteOr(options.minDeltaGain, 0.06));
  const minExpansionKm = Math.max(0, finiteOr(options.minExpansionKm, 180));

  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const baseModern = options.populations ?? MODERN_POPULATIONS;
  const allCohorts = combineUniqueById(baseCohorts, options.extraAncient);
  const rawAllModern = combineUniqueById(baseModern, options.extraModern);
  const allModern = filterIndigenousModernPopulations(rawAllModern);
  const parentMap = buildParentGroupMap(allCohorts, allModern);

  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const { cols, rows } = gridSize;
  const totalCells = cols * rows;

  const activeEpochs: readonly MapEpoch[] =
    stepMode === 'single_step'
      ? (() => {
          const f = options.fromEpoch ?? 'iron_age';
          const t = options.toEpoch ?? 'modern';
          const fIdx = CHRONOLOGICAL_EPOCHS.indexOf(f);
          const tIdx = CHRONOLOGICAL_EPOCHS.indexOf(t);
          if (fIdx < 0 || tIdx < 0 || f === t || fIdx >= tIdx) {
            throw new RangeError(
              `single_step migration atlas requires chronological progression fromEpoch < toEpoch (got "${f}" -> "${t}").`,
            );
          }
          return [f, t];
        })()
      : CHRONOLOGICAL_EPOCHS;

  const endSettlementEpoch = resolveSettlementEpoch(
    activeEpochs[activeEpochs.length - 1],
    rawAllModern,
  );
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !includePeriphery;
  const landMask = getCachedAdvancedLandMask(safeRegion, cols, rows, bounds, endSettlementEpoch).slice();
  if (maskEuropeanOutsideMena) {
    maskLandGridOutsideMena(landMask, cols, rows, bounds);
  }

  const bgValues = new Float32Array(totalCells);
  const dominantKeyIdx = new Int16Array(totalCells);
  dominantKeyIdx.fill(-1);

  const homelands: AtlasHomelandOrigin[] = [];
  const rawArrows: (AtlasMigrationArrow & { readonly rankScore: number })[] = [];
  const keyColors: Record<string, string> = {};

  let resolvedGranularity: GranularityMode | HaplogroupGranularity;
  let activeKeys: string[] = [];

  // Map: key -> epoch -> site samples
  const samplesByKeyEpoch = new Map<string, Map<MapEpoch, AtlasSiteSample[]>>();
  const labelByKey = new Map<string, string>();
  const parentByKey = new Map<string, string>();
  const fallbackCitByKey = new Map<string, string>();

  if (kind === 'ydna' || kind === 'mtdna') {
    const isMtAtlas = kind === 'mtdna';
    const atlasGetEntry = isMtAtlas ? getMtDnaEntry : getHaplogroupEntry;
    const atlasGetKey = isMtAtlas ? getMtDnaKey : getHaplogroupKey;
    const atlasFallbackCit = isMtAtlas ? 'mallick2024aadr' : 'karmin2015';
    let yGran: HaplogroupGranularity;
    if (
      options.granularity === 'macro' ||
      options.granularity === 'subclade' ||
      options.granularity === 'ancestral'
    ) {
      yGran = options.granularity;
    } else {
      const ancestralIds = new Set(atlasGetKey('ancestral', 'global').map(k => k.id));
      const hasAncestral = selectedKeys.some(k => ancestralIds.has(k));
      if (hasAncestral) {
        yGran = 'ancestral';
      } else {
        const hasSubclade = selectedKeys.some(k => {
          const e = atlasGetEntry(k);
          return e !== undefined && !e.isMacro;
        });
        yGran = hasSubclade ? 'subclade' : 'macro';
      }
    }
    resolvedGranularity = yGran;

    const padLon = (bounds.maxLon - bounds.minLon) * 0.18;
    const padLat = (bounds.maxLat - bounds.minLat) * 0.18;
    const paddedMaxLon =
      safeRegion === 'americas' ? Math.min(-30, bounds.maxLon + padLon) : bounds.maxLon + padLon;
    const scopedYModern =
      resolvedScope === 'global'
        ? allModern
        : maskEuropeanOutsideMena
          ? filterModernByScope(allModern, resolvedScope, false).filter(
              m => !isExcludedNonMenaCohort(m) && !isEuropeanLandOutsideMena(m.lon, m.lat),
            )
          : filterModernByScope(allModern, resolvedScope, includePeriphery);
    const scopedYCohorts =
      resolvedScope === 'global'
        ? allCohorts
        : maskEuropeanOutsideMena
          ? filterAncientByScope(allCohorts, resolvedScope, false).filter(
              c => !isExcludedNonMenaCohort(c) && !isEuropeanLandOutsideMena(c.lon, c.lat),
            )
          : filterAncientByScope(allCohorts, resolvedScope, includePeriphery);
    const yPointsByEpoch = new Map<MapEpoch, readonly HaplogroupMapPoint[]>();
    for (let ei = 0; ei < activeEpochs.length; ei++) {
      const ep = activeEpochs[ei];
      const scopedPts = isMtAtlas
        ? computeMtDnaMapPoints(ep, yGran, 'world', {
            worldScope: resolvedScope,
            includePeriphery,
            populations: scopedYModern,
            cohorts: scopedYCohorts,
          })
        : computeHaplogroupMapPoints(ep, yGran, 'world', {
            includePrehistoric: options.includePrehistoric,
            populations: scopedYModern,
            cohorts: scopedYCohorts,
          });
      const allPts =
        scopedPts.length >= 2 || maskEuropeanOutsideMena
          ? scopedPts
          : isMtAtlas
            ? computeMtDnaMapPoints(ep, yGran, 'world', {
                populations: allModern,
                cohorts: allCohorts,
              })
            : computeHaplogroupMapPoints(ep, yGran, 'world', {
                includePrehistoric: options.includePrehistoric,
                populations: allModern,
                cohorts: allCohorts,
              });
      const padded =
        safeRegion === 'world'
          ? allPts
          : allPts.filter(
              p =>
                p.lon >= bounds.minLon - padLon &&
                p.lon <= paddedMaxLon &&
                p.lat >= bounds.minLat - padLat &&
                p.lat <= bounds.maxLat + padLat,
            );
      yPointsByEpoch.set(ep, padded.length >= 2 ? padded : allPts);
    }

    const reqClean: string[] = [];
    for (let i = 0; i < selectedKeys.length; i++) {
      const raw = typeof selectedKeys[i] === 'string' ? selectedKeys[i].trim() : '';
      if (!raw) continue;
      const canonical = atlasGetEntry(raw)?.id ?? raw;
      if (!reqClean.includes(canonical)) {
        reqClean.push(canonical);
        if (reqClean.length === 6) break;
      }
    }

    if (reqClean.length > 0) {
      activeKeys = reqClean;
    } else {
      const nativeClades = atlasGetKey(yGran, resolvedScope, includePeriphery).filter(
        e => e.id !== 'Other',
      );
      const scoreByClade = new Map<string, number>();
      for (const pts of yPointsByEpoch.values()) {
        for (let i = 0; i < pts.length; i++) {
          for (let j = 0; j < pts[i].slices.length; j++) {
            const s = pts[i].slices[j];
            scoreByClade.set(s.key, (scoreByClade.get(s.key) ?? 0) + s.share);
          }
        }
      }
      const ranked = nativeClades
        .map(c => ({ id: c.id, score: scoreByClade.get(c.id) ?? 0 }))
        .filter(item => item.score > 0.15)
        .sort((a, b) => b.score - a.score);
      const cap = safeRegion === 'world' ? 5 : 4;
      activeKeys = ranked.slice(0, cap).map(r => r.id);
      if (activeKeys.length === 0 && nativeClades.length > 0) {
        activeKeys = nativeClades.slice(0, Math.min(3, nativeClades.length)).map(c => c.id);
      }
    }

    for (let ki = 0; ki < activeKeys.length; ki++) {
      const key = activeKeys[ki];
      const entry = atlasGetEntry(key);
      keyColors[key] = swatchForGroup(key, ki, kind).color;
      labelByKey.set(key, entry?.label ?? key);
      parentByKey.set(key, entry?.macroGroup ?? key);
      fallbackCitByKey.set(key, entry?.citationIds[0] ?? atlasFallbackCit);

      const epMap = new Map<MapEpoch, AtlasSiteSample[]>();
      for (let ei = 0; ei < activeEpochs.length; ei++) {
        const ep = activeEpochs[ei];
        const pts = yPointsByEpoch.get(ep) ?? [];
        const samples: AtlasSiteSample[] = pts.map(p => {
          const match = p.slices.find(s => s.key === key);
          const dateStr = p.dateRange ?? (ep === 'modern' ? '~2000 CE' : '');
          const parsed = dateStr ? parseDateRangeMidpointCe(dateStr) : null;
          return {
            id: p.id,
            display: p.display,
            lat: p.lat,
            lon: p.lon,
            n: Math.max(1, p.n ?? 1),
            share: match ? clamp01(match.share) : 0,
            dateRange: dateStr || formatApproxYearCallout(null, ep),
            midCe: parsed ? parsed.midCe : EPOCH_FALLBACK_MID_CE[ep],
            citationId: p.citationId ?? entry?.citationIds[0] ?? atlasFallbackCit,
          };
        });
        epMap.set(ep, samples);
      }
      samplesByKeyEpoch.set(key, epMap);
    }
  } else {
    const aGran: GranularityMode = options.granularity === 'subgroup' ? 'subgroup' : 'parent';
    resolvedGranularity = aGran;

    const reqClean: string[] = [];
    for (let i = 0; i < selectedKeys.length; i++) {
      const raw = typeof selectedKeys[i] === 'string' ? selectedKeys[i].trim() : '';
      if (raw && !reqClean.includes(raw)) {
        reqClean.push(raw);
        if (reqClean.length === 6) break;
      }
    }

    const defaultBasis: MapEpoch = options.sourceBasis ?? 'iron_age';
    if (reqClean.length > 0) {
      activeKeys = reqClean;
    } else {
      const catalog = listEpochGroups(
        defaultBasis,
        aGran,
        allCohorts,
        allModern,
        resolvedScope,
        includePeriphery,
      );
      const ranked = catalog
        .slice()
        .sort((a, b) => b.sampleCount - a.sampleCount || b.cohortCount - a.cohortCount);
      const cap = safeRegion === 'world' ? 5 : 4;
      activeKeys = ranked.slice(0, cap).map(c => c.group);
    }

    const keysByBasis = new Map<MapEpoch, string[]>();
    for (let ki = 0; ki < activeKeys.length; ki++) {
      const key = activeKeys[ki];
      const basis = inferSourceBasisForAutosomalKey(
        key,
        aGran,
        options.sourceBasis,
        allCohorts,
        allModern,
        resolvedScope,
        includePeriphery,
      );
      const arr = keysByBasis.get(basis);
      if (arr) arr.push(key);
      else keysByBasis.set(basis, [key]);
      keyColors[key] = swatchForGroup(key, ki).color;
      labelByKey.set(key, key);
      parentByKey.set(key, parentMap.get(key) ?? key);
      const sampleCohort = allCohorts.find(
        c => (aGran === 'parent' ? c.parentGroup : c.subgroup) === key,
      );
      fallbackCitByKey.set(key, sampleCohort?.citationId ?? 'lazaridis2022');
      samplesByKeyEpoch.set(key, new Map());
    }

    for (const [basisEpoch, basisKeys] of keysByBasis.entries()) {
      for (let ei = 0; ei < activeEpochs.length; ei++) {
        const ep = activeEpochs[ei];
        const pies = computePiesWithSparseFallback(ep, basisEpoch, safeRegion, {
          granularity: aGran,
          worldScope: resolvedScope,
          includePeriphery,
          addedGroups: basisKeys,
          adcPenalty,
          knownGroupPinning: options.knownGroupPinning,
          cohorts: baseCohorts,
          populations: baseModern,
          extraAncient: options.extraAncient,
          extraModern: options.extraModern,
        });

        for (let bi = 0; bi < basisKeys.length; bi++) {
          const key = basisKeys[bi];
          const fallbackCit = fallbackCitByKey.get(key) ?? 'lazaridis2022';
          const samples: AtlasSiteSample[] = pies.map(p => {
            const match = p.slices.find(s => s.key === key);
            const dateStr = p.dateRange ?? (ep === 'modern' ? '~2000 CE' : '');
            const parsed = dateStr ? parseDateRangeMidpointCe(dateStr) : null;
            return {
              id: p.id,
              display: p.display,
              lat: p.lat,
              lon: p.lon,
              n: Math.max(1, p.n ?? 1),
              share: match ? clamp01(match.share) : 0,
              dateRange: dateStr || formatApproxYearCallout(null, ep),
              midCe: parsed ? parsed.midCe : EPOCH_FALLBACK_MID_CE[ep],
              citationId: p.citationId ?? fallbackCit,
            };
          });
          samplesByKeyEpoch.get(key)!.set(ep, samples);
        }
      }
    }
  }

  const sparseDecayStartDeg = safeRegion === 'world' ? 24 : 11;
  const sparseDecaySpanDeg = safeRegion === 'world' ? 20 : 10;

  const preSolvedGridsByKeyEpoch = new Map<string, Map<MapEpoch, Float32Array>>();
  for (let ki = 0; ki < activeKeys.length; ki++) {
    preSolvedGridsByKeyEpoch.set(activeKeys[ki], new Map());
  }
  for (let ei = 0; ei < activeEpochs.length; ei++) {
    const ep = activeEpochs[ei];
    if (activeKeys.length === 0) continue;
    const perKeySamples: (readonly AtlasSiteSample[])[] = activeKeys.map(
      k => samplesByKeyEpoch.get(k)?.get(ep) ?? [],
    );
    const refSamples = perKeySamples.find(arr => arr.length > 0);
    if (!refSamples || refSamples.length === 0) continue;

    let aligned = true;
    for (let ki = 0; ki < activeKeys.length; ki++) {
      const arr = perKeySamples[ki];
      if (
        arr.length !== refSamples.length ||
        (arr.length > 0 &&
          (arr[0].id !== refSamples[0].id ||
            arr[arr.length - 1].id !== refSamples[refSamples.length - 1].id))
      ) {
        aligned = false;
        break;
      }
    }

    let epochSolved: readonly Float32Array[];
    const epSettlement = resolveSettlementEpoch(ep, rawAllModern);
    if (aligned) {
      const solved = interpolateChannelsSharedKriging(
        refSamples,
        activeKeys.length,
        (_pt, si) => {
          const vec = new Float32Array(activeKeys.length);
          for (let ki = 0; ki < activeKeys.length; ki++) vec[ki] = perKeySamples[ki][si].share;
          return vec;
        },
        safeRegion,
        gridSize,
        clusterRadiusDeg,
        resolvedScope,
        'max',
        false,
        epSettlement,
      );
      epochSolved = solved.channelGrids;
    } else {
      const siteById = new Map<string, { lon: number; lat: number; n: number; vals: Float32Array }>();
      for (let ki = 0; ki < activeKeys.length; ki++) {
        const arr = perKeySamples[ki];
        for (let si = 0; si < arr.length; si++) {
          const s = arr[si];
          let rec = siteById.get(s.id);
          if (!rec) {
            rec = { lon: s.lon, lat: s.lat, n: s.n, vals: new Float32Array(activeKeys.length) };
            siteById.set(s.id, rec);
          }
          rec.vals[ki] = s.share;
        }
      }
      const mergedSites = Array.from(siteById.values());
      const solved = interpolateChannelsSharedKriging(
        mergedSites,
        activeKeys.length,
        pt => pt.vals,
        safeRegion,
        gridSize,
        clusterRadiusDeg,
        resolvedScope,
        'max',
        false,
        epSettlement,
      );
      epochSolved = solved.channelGrids;
    }

    for (let ki = 0; ki < activeKeys.length; ki++) {
      if (perKeySamples[ki].length === 0) continue;
      const grid = epochSolved[ki];
      preSolvedGridsByKeyEpoch.get(activeKeys[ki])!.set(ep, grid);
      for (let cell = 0; cell < totalCells; cell++) {
        if (!landMask[cell]) continue;
        const v = grid[cell];
        if (v > bgValues[cell]) {
          bgValues[cell] = v;
          dominantKeyIdx[cell] = v >= 0.05 ? ki : -1;
        }
      }
    }
  }

  for (let ki = 0; ki < activeKeys.length; ki++) {
    const key = activeKeys[ki];
    const label = labelByKey.get(key) ?? key;
    const parentGroup = parentByKey.get(key) ?? key;
    const color = keyColors[key] ?? swatchForGroup(key, ki).color;
    const fallbackCit = fallbackCitByKey.get(key) ?? 'lazaridis2022';
    const epSamples = samplesByKeyEpoch.get(key);
    if (!epSamples) continue;

    const gridsByEpoch = preSolvedGridsByKeyEpoch.get(key) ?? new Map<MapEpoch, Float32Array>();
    const coresByEpoch = new Map<MapEpoch, readonly AtlasEpochCore[]>();

    for (let ei = 0; ei < activeEpochs.length; ei++) {
      const ep = activeEpochs[ei];
      const samples = epSamples.get(ep) ?? [];
      const cores = buildSpatialPeakCores(samples, ep, bounds, safeRegion, fallbackCit);
      coresByEpoch.set(ep, cores);
    }

    let homelandEpoch: MapEpoch | null = null;
    let homelandCore: AtlasEpochCore | null = null;
    for (const minPeakFloor of [0.22, 0.08]) {
      for (let ei = 0; ei < activeEpochs.length; ei++) {
        const ep = activeEpochs[ei];
        const cores = (coresByEpoch.get(ep) ?? []).filter(c => c.peakShare >= minPeakFloor);
        if (cores.length > 0) {
          homelandEpoch = ep;
          homelandCore = cores
            .slice()
            .sort(
              (a, b) =>
                b.peakShare * Math.log1p(b.sampleCount) - a.peakShare * Math.log1p(a.sampleCount),
            )[0];
          break;
        }
      }
      if (homelandCore) break;
    }
    if (!homelandCore) {
      let bestSite: AtlasSiteSample | null = null;
      let bestEp: MapEpoch = activeEpochs[0];
      for (let ei = 0; ei < activeEpochs.length; ei++) {
        const ep = activeEpochs[ei];
        const samples = epSamples.get(ep) ?? [];
        for (let si = 0; si < samples.length; si++) {
          if (samples[si].share <= 0) continue;
          if (!bestSite || samples[si].share > bestSite.share) {
            bestSite = samples[si];
            bestEp = ep;
          }
        }
      }
      if (bestSite && bestSite.share > 0) {
        homelandEpoch = bestEp;
        homelandCore = {
          epoch: bestEp,
          lat: bestSite.lat,
          lon: bestSite.lon,
          meanShare: bestSite.share,
          peakShare: bestSite.share,
          sampleCount: bestSite.n,
          siteCount: 1,
          earliestDateRange: bestSite.dateRange,
          earliestMidCe: bestSite.midCe,
          meanMidCe: bestSite.midCe,
          citationId: bestSite.citationId,
        };
      }
    }

    if (homelandCore && homelandEpoch) {
      homelands.push({
        key,
        label,
        parentGroup,
        color,
        epoch: homelandEpoch,
        lat: homelandCore.lat,
        lon: homelandCore.lon,
        earliestDateRange: homelandCore.earliestDateRange,
        earliestMidCe: homelandCore.earliestMidCe,
        meanFreq: homelandCore.meanShare,
        peakFreq: homelandCore.peakShare,
        sampleCount: homelandCore.sampleCount,
        siteCount: homelandCore.siteCount,
        citationId: homelandCore.citationId,
      });
    }

    let upstreamCores: AtlasEpochCore[] = [];
    let prevPopulatedEpoch: MapEpoch | null = null;
    const minArrowDistKm = 120;
    const maxArrowsPerHop = 3;
    const startEi =
      stepMode === 'full_chain' && homelandEpoch
        ? Math.max(0, activeEpochs.indexOf(homelandEpoch))
        : 0;

    for (let ei = startEi; ei < activeEpochs.length; ei++) {
      const toEp = activeEpochs[ei];
      const toCores = coresByEpoch.get(toEp) ?? [];
      if (toCores.length === 0) continue;

      if (upstreamCores.length > 0 && prevPopulatedEpoch !== null && prevPopulatedEpoch !== toEp) {
        const fromGrid = gridsByEpoch.get(prevPopulatedEpoch);
        const toGrid = gridsByEpoch.get(toEp);
        const fromSamples = epSamples.get(prevPopulatedEpoch) ?? [];
        const hopArrows: (AtlasMigrationArrow & { readonly rankScore: number })[] = [];

        for (let di = 0; di < toCores.length; di++) {
          const dest = toCores[di];
          let fromVal = fromGrid
            ? sampleGridAtCoord(fromGrid, landMask, cols, rows, bounds, dest.lon, dest.lat)
            : 0;

          if (fromSamples.length < 8) {
            let nearestDeg = Infinity;
            for (let si = 0; si < fromSamples.length; si++) {
              const d = Math.hypot(
                shortestLonDeltaDeg(fromSamples[si].lon, dest.lon) * 0.72,
                dest.lat - fromSamples[si].lat,
              );
              if (d < nearestDeg) nearestDeg = d;
            }
            if (nearestDeg > sparseDecayStartDeg) {
              const decay = Math.max(0, 1 - (nearestDeg - sparseDecayStartDeg) / sparseDecaySpanDeg);
              fromVal *= decay;
            }
          }

          const toGridVal = toGrid
            ? sampleGridAtCoord(toGrid, landMask, cols, rows, bounds, dest.lon, dest.lat)
            : dest.meanShare;
          const destShare = clamp01(Math.max(dest.meanShare, toGridVal));
          const deltaGain = destShare - fromVal;

          let bestSrc: AtlasEpochCore | null = null;
          let bestSrcDistKm = 0;
          let bestSrcScore = -Infinity;
          for (let ui = 0; ui < upstreamCores.length; ui++) {
            const src = upstreamCores[ui];
            const distKm = haversineKm(src.lat, src.lon, dest.lat, dest.lon);
            if (distKm < minArrowDistKm) continue;
            const recencyBonus = src.epoch === prevPopulatedEpoch ? 1.15 : 0.9;
            const score = (src.meanShare * recencyBonus) / (1 + distKm / 1100);
            if (score > bestSrcScore) {
              bestSrcScore = score;
              bestSrc = src;
              bestSrcDistKm = distKm;
            }
          }

          if (!bestSrc) continue;
          const qualifiesGain = deltaGain >= minDeltaGain;
          const qualifiesSpatial = bestSrcDistKm >= minExpansionKm && destShare >= 0.16;
          if (!qualifiesGain && !qualifiesSpatial) continue;
          if (deltaGain < -0.05 || destShare < 0.12) continue;

          const dx = shortestLonDeltaDeg(bestSrc.lon, dest.lon);
          const dy = dest.lat - bestSrc.lat;
          const midLon = normalizeLonDeg(bestSrc.lon + dx * 0.5);
          const midLat = (bestSrc.lat + dest.lat) * 0.5;
          const degLen = Math.max(1e-6, Math.hypot(dx, dy));
          const bow = Math.min(4.8, Math.max(0.6, degLen * 0.19));
          let nx = -dy / degLen;
          let ny = dx / degLen;
          if (ny < 0) {
            nx = -nx;
            ny = -ny;
          }

          const fromEpochLabel = bestSrc.epoch;
          const dateCallout = `${formatApproxYearCallout(bestSrc.meanMidCe, fromEpochLabel)} -> ${formatApproxYearCallout(dest.meanMidCe, toEp)}`;
          const rankScore =
            Math.max(0, deltaGain) * 1.4 + destShare * 0.45 + Math.min(1, bestSrcDistKm / 2200) * 0.25;

          hopArrows.push({
            id: `atlas_${ki}_${fromEpochLabel}_${toEp}_${di}`,
            key,
            label,
            parentGroup,
            color,
            fromEpoch: fromEpochLabel,
            toEpoch: toEp,
            fromLat: bestSrc.lat,
            fromLon: bestSrc.lon,
            toLat: dest.lat,
            toLon: dest.lon,
            ctrlLat: Math.max(-89, Math.min(89, midLat + ny * bow)),
            ctrlLon: normalizeLonDeg(midLon + nx * bow),
            distanceKm: Math.round(bestSrcDistKm),
            dateCallout,
            deltaGain,
            destShare,
            sourceShare: bestSrc.meanShare,
            supportCount: dest.siteCount,
            citationId: dest.citationId,
            rankScore,
          });
        }

        hopArrows.sort((a, b) => b.rankScore - a.rankScore);
        for (let hi = 0; hi < Math.min(maxArrowsPerHop, hopArrows.length); hi++) {
          rawArrows.push(hopArrows[hi]);
        }
      }

      const merged: AtlasEpochCore[] = [...toCores];
      const hubMergeKm = safeRegion === 'world' ? 700 : 240;
      for (let ui = 0; ui < upstreamCores.length && merged.length < 6; ui++) {
        const oldHub = upstreamCores[ui];
        const covered = merged.some(
          m => haversineKm(m.lat, m.lon, oldHub.lat, oldHub.lon) <= hubMergeKm,
        );
        if (!covered) merged.push(oldHub);
      }
      upstreamCores = merged;
      prevPopulatedEpoch = toEp;
    }
  }

  rawArrows.sort((a, b) => {
    const aIdx = CHRONOLOGICAL_EPOCHS.indexOf(a.fromEpoch);
    const bIdx = CHRONOLOGICAL_EPOCHS.indexOf(b.fromEpoch);
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return aIdx - bIdx;
  });
  const arrows: AtlasMigrationArrow[] = rawArrows.slice(0, maxArrows).map(item => ({
    id: item.id,
    key: item.key,
    label: item.label,
    parentGroup: item.parentGroup,
    color: item.color,
    fromEpoch: item.fromEpoch,
    toEpoch: item.toEpoch,
    fromLat: item.fromLat,
    fromLon: item.fromLon,
    toLat: item.toLat,
    toLon: item.toLon,
    ctrlLat: item.ctrlLat,
    ctrlLon: item.ctrlLon,
    distanceKm: item.distanceKm,
    dateCallout: item.dateCallout,
    deltaGain: item.deltaGain,
    destShare: item.destShare,
    sourceShare: item.sourceShare,
    supportCount: item.supportCount,
    citationId: item.citationId,
  }));

  let minBg = Infinity;
  let maxBg = 0;
  for (let i = 0; i < totalCells; i++) {
    if (!landMask[i]) {
      bgValues[i] = 0;
      dominantKeyIdx[i] = -1;
      continue;
    }
    const v = clamp01(bgValues[i]);
    bgValues[i] = v;
    if (v < minBg) minBg = v;
    if (v > maxBg) maxBg = v;
  }
  if (!Number.isFinite(minBg)) minBg = 0;

  return {
    kind,
    stepMode,
    granularity: resolvedGranularity,
    region: safeRegion,
    worldScope: resolvedScope,
    bounds,
    epochs: activeEpochs,
    selectedKeys: activeKeys,
    keyColors,
    homelands,
    arrows,
    backgroundSurface: {
      cols,
      rows,
      bounds,
      values: bgValues,
      dominantKeyIdx,
      landMask,
      minValue: minBg,
      maxValue: maxBg,
    },
    caveatNote:
      kind === 'ydna'
        ? YDNA_ATLAS_CAVEAT
        : kind === 'mtdna'
          ? MTDNA_ATLAS_CAVEAT
          : AUTOSOMAL_ATLAS_CAVEAT,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}
