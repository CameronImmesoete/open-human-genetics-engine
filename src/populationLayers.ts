import type {
  AncientCohort,
  GeoBounds,
  GranularityMode,
  KrigingAnchor,
  KrigingGridResult,
  MapEpoch,
  MapRegionId,
  ModernPopulation,
  PeopleGroupSiteRef,
  PeopleGroupTerritoryEntry,
  PeopleGroupTerritoryGrid,
  PopulationLayerAvailability,
  PopulationLayerId,
  PopulationLayerRenderMode,
  WorldScopeId,
} from './types.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import {
  isEuropeanLandOutsideMena,
  isNonEuropeanMedShore,
  MAP_REGION_BOUNDS,
} from './worldGeo.js';

export interface PopulationLayerDefinition {
  readonly id: PopulationLayerId;
  readonly label: string;
  readonly shortLabel: string;
  readonly group: 'regional' | 'trans-regional';
  readonly description: string;
}

/**
 * Scholarly methodology note explaining why regional clines and trans-regional community
 * networks are mapped on separate dedicated layers.
 */
export const POPULATION_LAYER_METHODOLOGY_NOTE =
  'Kriging models smooth geographic gradients across neighboring regional populations. Historical communities with distinct trans-regional networks, such as Jewish or Romani communities across Europe, are mapped on their own dedicated layers so both regional clines and cross-regional community histories render accurately without distorting one another.';

/** Ordered definitions for all supported Population Layers. */
export const POPULATION_LAYER_DEFINITIONS: readonly PopulationLayerDefinition[] = Object.freeze([
  Object.freeze({
    id: 'regional',
    label: 'Regional Clines',
    shortLabel: 'Regional Clines',
    group: 'regional',
    description:
      'Continuous spatial interpolation across neighboring regional settlements.',
  }),
  Object.freeze({
    id: 'jewish-europe',
    label: 'Jewish Communities in Europe & the Mediterranean',
    shortLabel: 'Jewish Communities',
    group: 'trans-regional',
    description:
      'Ashkenazi, Sephardic, Romaniote, Italki, and historic Jewish communities mapped across Europe and the Mediterranean.',
  }),
  Object.freeze({
    id: 'romani-europe',
    label: 'Romani Communities in Europe',
    shortLabel: 'Romani Communities',
    group: 'trans-regional',
    description:
      'Romani communities mapped across their European settlement network.',
  }),
  Object.freeze({
    id: 'anatolian-greek',
    label: 'Anatolian & Pontic Greek Communities',
    shortLabel: 'Anatolian & Pontic Greek',
    group: 'trans-regional',
    description:
      'Anatolian, Cappadocian, and Pontic Greek communities mapped across Anatolia and the Black Sea.',
  }),
  Object.freeze({
    id: 'trans-atlantic-diaspora',
    label: 'Trans-Atlantic & Settler Diasporas',
    shortLabel: 'Trans-Atlantic Diasporas',
    group: 'trans-regional',
    description:
      'Post-1492 trans-Atlantic and settler communities across the Americas, Oceania, and Southern Africa.',
  }),
]);

export const POPULATION_LAYER_IDS: readonly PopulationLayerId[] = Object.freeze(
  POPULATION_LAYER_DEFINITIONS.map(d => d.id),
);

const JEWISH_SUBGROUPS: ReadonlySet<string> = new Set([
  'Jewish Diaspora',
  'Levantine & Jewish Diaspora', // m60-allow: legacy fallback alias
  'Medieval Ashkenazi & Sephardic',
]);

const JEWISH_DISPLAY_RE =
  /\b(?:ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|bukharian[_ ]?jew|cochin[_ ]?jew|mountain[_ ]?jew|bene[_ ]?ephraim|jewish|christianorjewish|pogrom)\b/i;

const ROMANI_DISPLAY_RE = /\b(?:romani|sinti|kalderash)\b|\bxmod_roma_/i;

const ANATOLIAN_GREEK_PLACE_RE =
  /\b(?:pontic|pontus|trabzon|cappadoci\w*|smyrna|izmir|phokaia|anatolia\w*|erzurum|central_anatolia)\b/i;

const GREEK_DISPLAY_RE = /\b(?:greek|hellenic)\b/i;

export interface PopulationLayerClassifiable {
  readonly id: string;
  readonly display: string;
  readonly rawKey?: string;
  readonly subgroup?: string;
  readonly macroGroup?: string;
  readonly parentGroup?: string;
  readonly country?: string;
  readonly region?: string;
  readonly lon: number;
  readonly lat: number;
  readonly isDemographicComposite?: boolean;
  readonly worldScope?: WorldScopeId;
}

/**
 * Classify a modern population or ancient cohort into its canonical `PopulationLayerId`.
 * Demographic composites (`modern_1900`, `modern_2026`) stay on `'regional'`.
 */
export function classifyPopulationLayer(
  item: PopulationLayerClassifiable,
  isPost1492Fn?: (pop: ModernPopulation) => boolean,
): PopulationLayerId {
  if (item.isDemographicComposite) return 'regional';
  const hay = `${item.id} ${item.display}`;
  if (
    (item.subgroup && JEWISH_SUBGROUPS.has(item.subgroup)) ||
    JEWISH_DISPLAY_RE.test(hay)
  ) {
    return 'jewish-europe';
  }
  if (
    item.subgroup === 'Romani (European Diaspora)' ||
    ROMANI_DISPLAY_RE.test(hay)
  ) {
    return 'romani-europe';
  }
  const place = (item.country ?? item.region ?? '').toLowerCase();
  const isAnatolianPlace = place === 'turkey' || ANATOLIAN_GREEK_PLACE_RE.test(hay);
  if (
    isAnatolianPlace &&
    (item.subgroup === 'Hellenic (Greek & Aegean)' ||
      (GREEK_DISPLAY_RE.test(item.display) && !/byzantine/i.test(item.display)))
  ) {
    return 'anatolian-greek';
  }
  if (
    item.id === 'xmod_afrikaner' ||
    item.macroGroup === 'Americas Post-1492 Admixed' ||
    item.subgroup === 'Americas Post-1492 Admixed' ||
    (isPost1492Fn &&
      typeof item.rawKey === 'string' &&
      typeof item.country === 'string' &&
      isPost1492Fn(item as unknown as ModernPopulation))
  ) {
    return 'trans-atlantic-diaspora';
  }
  return 'regional';
}

function scopeToBoundsRegion(worldScope: WorldScopeId): MapRegionId {
  switch (worldScope) {
    case 'global':
      return 'world';
    case 'europe':
    case 'mena':
    case 'south_asia':
    case 'east_asia':
    case 'southeast_asia':
    case 'sub_saharan_africa':
    case 'americas':
      return worldScope;
    default:
      return 'europe';
  }
}

export function isInPopulationLayerRegionBounds(
  lon: number,
  lat: number,
  region: MapRegionId,
): boolean {
  if (region === 'world') return true;
  if (region === 'mena' && isEuropeanLandOutsideMena(lon, lat)) return false;
  if (region === 'europe' && isNonEuropeanMedShore(lon, lat)) return false;
  const b = MAP_REGION_BOUNDS[region];
  return lon >= b.minLon && lon <= b.maxLon && lat >= b.minLat && lat <= b.maxLat;
}

function inScopeGeoBounds(
  lon: number,
  lat: number,
  worldScope: WorldScopeId,
  isNonRegional: boolean,
): boolean {
  if (worldScope === 'global') return true;
  const region = scopeToBoundsRegion(worldScope);
  if (isNonRegional) {
    return isInPopulationLayerRegionBounds(lon, lat, region);
  }
  if (region === 'mena' && isEuropeanLandOutsideMena(lon, lat)) return false;
  if (region === 'europe' && isNonEuropeanMedShore(lon, lat)) return false;
  const b = MAP_REGION_BOUNDS[region];
  const padLon = (b.maxLon - b.minLon) * 0.12;
  const padLat = (b.maxLat - b.minLat) * 0.12;
  return (
    lon >= b.minLon - padLon &&
    lon <= b.maxLon + padLon &&
    lat >= b.minLat - padLat &&
    lat <= b.maxLat + padLat
  );
}

/**
 * Resolve available Population Layers for a given epoch and world scope, returning
 * `renderMode: 'kriging'` when `sampleCount >= 4` and `'network-pins'` when `1 <= sampleCount < 4`,
 * while omitting layers with zero matching anchors.
 */
export function resolveAvailablePopulationLayers(
  epoch: MapEpoch,
  worldScope: WorldScopeId,
  options: {
    readonly populations?: readonly ModernPopulation[];
    readonly cohorts?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly cohortMatchesEpoch?: (c: AncientCohort, ep: MapEpoch) => boolean;
    readonly isPost1492Fn?: (p: ModernPopulation) => boolean;
    readonly isRegionalExcluded?: (item: PopulationLayerClassifiable) => boolean;
  } = {},
): readonly PopulationLayerAvailability[] {
  const counts = new Map<PopulationLayerId, number>();
  for (let i = 0; i < POPULATION_LAYER_IDS.length; i++) {
    counts.set(POPULATION_LAYER_IDS[i], 0);
  }

  if (epoch === 'modern') {
    const base = options.populations ?? MODERN_POPULATIONS;
    const seen = new Set<string>();
    const combined: ModernPopulation[] = [];
    for (let i = 0; i < base.length; i++) {
      if (!seen.has(base[i].id)) {
        seen.add(base[i].id);
        combined.push(base[i]);
      }
    }
    if (options.extraModern) {
      for (let i = 0; i < options.extraModern.length; i++) {
        const m = options.extraModern[i];
        if (!seen.has(m.id)) {
          seen.add(m.id);
          combined.push(m);
        }
      }
    }
    for (let i = 0; i < combined.length; i++) {
      const m = combined[i];
      if (!Number.isFinite(m.lon) || !Number.isFinite(m.lat)) continue;
      const layer = classifyPopulationLayer(m, options.isPost1492Fn);
      if (!inScopeGeoBounds(m.lon, m.lat, worldScope, layer !== 'regional')) continue;
      counts.set(layer, (counts.get(layer) ?? 0) + 1);
    }
  } else {
    const base = options.cohorts ?? ANCIENT_COHORTS;
    const seen = new Set<string>();
    const combined: AncientCohort[] = [];
    for (let i = 0; i < base.length; i++) {
      if (!seen.has(base[i].id)) {
        seen.add(base[i].id);
        combined.push(base[i]);
      }
    }
    if (options.extraAncient) {
      for (let i = 0; i < options.extraAncient.length; i++) {
        const c = options.extraAncient[i];
        if (!seen.has(c.id)) {
          seen.add(c.id);
          combined.push(c);
        }
      }
    }
    const matchEpoch = options.cohortMatchesEpoch ?? ((c: AncientCohort, ep: MapEpoch) => c.epoch === ep);
    for (let i = 0; i < combined.length; i++) {
      const c = combined[i];
      if (!matchEpoch(c, epoch)) continue;
      if (!Number.isFinite(c.lon) || !Number.isFinite(c.lat)) continue;
      const layer = classifyPopulationLayer(c, options.isPost1492Fn);
      if (!inScopeGeoBounds(c.lon, c.lat, worldScope, layer !== 'regional')) continue;
      if (layer === 'regional' && options.isRegionalExcluded?.(c)) continue;
      counts.set(layer, (counts.get(layer) ?? 0) + 1);
    }
  }

  const out: PopulationLayerAvailability[] = [];
  for (let i = 0; i < POPULATION_LAYER_DEFINITIONS.length; i++) {
    const def = POPULATION_LAYER_DEFINITIONS[i];
    const sampleCount = counts.get(def.id) ?? 0;
    if (sampleCount <= 0) continue;
    const renderMode: PopulationLayerRenderMode = sampleCount >= 4 ? 'kriging' : 'network-pins';
    out.push({
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      group: def.group,
      description: def.description,
      sampleCount,
      renderMode,
    });
  }
  return out;
}

/** Validate or normalize a caller-supplied PopulationLayerId, failing closed to `'regional'`. */
export function resolveSafePopulationLayer(layer?: PopulationLayerId): PopulationLayerId {
  if (!layer) return 'regional';
  for (let i = 0; i < POPULATION_LAYER_IDS.length; i++) {
    if (POPULATION_LAYER_IDS[i] === layer) return layer;
  }
  return 'regional';
}

/** Build a sparse `network-pins` KrigingGridResult without continental interpolation (`n < 4`). */
export function buildSparseKrigingResult(
  region: MapRegionId,
  epoch: MapEpoch,
  populationLayer: PopulationLayerId,
  bounds: GeoBounds,
  cols: number,
  rows: number,
  landMask: Uint8Array,
  anchors: readonly KrigingAnchor[],
  elapsedMs: number,
): KrigingGridResult {
  const values = new Float32Array(cols * rows);
  values.fill(Number.NaN);
  return {
    region,
    epoch,
    populationLayer,
    renderMode: 'network-pins',
    bounds,
    cols,
    rows,
    values,
    landMask,
    minDist: anchors.length > 0 ? anchors[0].distance : 0,
    maxDist: anchors.length > 0 ? anchors[anchors.length - 1].distance : 0,
    anchors,
    contours: [],
    contourStep: 0.01,
    elapsedMs,
  };
}

/** Build a sparse `network-pins` or empty PeopleGroupTerritoryGrid without continental KDE. */
export function buildSparseTerritoryResult(
  epoch: MapEpoch,
  granularity: GranularityMode,
  region: MapRegionId,
  populationLayer: PopulationLayerId,
  renderMode: PopulationLayerRenderMode,
  bounds: GeoBounds,
  cols: number,
  rows: number,
  groupIndexGrid: Int16Array,
  confidenceGrid: Float32Array,
  landMask: Uint8Array,
  groupKeys: readonly string[],
  sitesByGroup: readonly (readonly PeopleGroupSiteRef[])[],
  swatchFn: (key: string, idx: number) => { readonly color: string; readonly ink: string },
  methodologyNote: string,
  elapsedMs: number,
): PeopleGroupTerritoryGrid {
  const totalCells = cols * rows;
  const groups: PeopleGroupTerritoryEntry[] = groupKeys.map((key, idx) => {
    const sites = sitesByGroup[idx];
    const totalN = sites.reduce((acc, s) => acc + s.n, 0);
    const sw = swatchFn(key, idx);
    return {
      index: idx,
      key,
      label: key,
      color: sw.color,
      ink: sw.ink,
      siteCount: sites.length,
      totalN,
      centroidLon: sites.reduce((acc, s) => acc + s.lon, 0) / Math.max(1, sites.length),
      centroidLat: sites.reduce((acc, s) => acc + s.lat, 0) / Math.max(1, sites.length),
      cellCount: 0,
      sites,
    };
  });
  return {
    epoch,
    granularity,
    region,
    populationLayer,
    renderMode,
    bounds,
    cols,
    rows,
    groupIndexGrid,
    confidenceGrid,
    channelGrids: groupKeys.map(() => new Float32Array(totalCells)),
    landMask,
    groups,
    boundaries: [],
    methodologyNote,
    elapsedMs,
  };
}

/** Resolve whether a sparse non-regional layer (`n < 4`) should render as `'network-pins'`. */
export function resolveLayerRenderMode(
  populationLayer: PopulationLayerId,
  anchorCount: number,
): PopulationLayerRenderMode {
  return populationLayer !== 'regional' && anchorCount < 4 ? 'network-pins' : 'kriging';
}

/** Build empty channel arrays for sparse `network-pins` RGB/Hybrid/Uniparental renders. */
export function buildEmptyChannelGrids(
  channelCount: number,
  totalCells: number,
): Float32Array[] {
  const out: Float32Array[] = new Array(channelCount);
  for (let i = 0; i < channelCount; i++) out[i] = new Float32Array(totalCells);
  return out;
}

/** Select Kriging anchors honoring exact regional land masks on non-regional layers. */
export function selectKrigingAnchorsForLayer<T extends { readonly lon: number; readonly lat: number; readonly distance: number }>(
  allAnchors: readonly T[],
  safeRegion: MapRegionId,
  populationLayer: PopulationLayerId,
  bounds: GeoBounds,
): T[] {
  if (populationLayer !== 'regional') {
    return allAnchors
      .filter(p => isInPopulationLayerRegionBounds(p.lon, p.lat, safeRegion))
      .sort((a, b) => a.distance - b.distance);
  }
  const padLon = (bounds.maxLon - bounds.minLon) * 0.18;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.18;
  const selected = allAnchors.filter(
    p =>
      safeRegion === 'world' ||
      (p.lon >= bounds.minLon - padLon &&
        p.lon <= bounds.maxLon + padLon &&
        p.lat >= bounds.minLat - padLat &&
        p.lat <= bounds.maxLat + padLat),
  );
  return (selected.length >= 6 ? selected : allAnchors)
    .slice()
    .sort((a, b) => a.distance - b.distance);
}

/** Filter uniparental map points to the requested Population Layer (including AADR ancient mtDNA sites). */
export function filterUniparentalPointsForLayer<
  T extends {
    readonly id: string;
    readonly display: string;
    readonly country: string;
    readonly groupLabel: string;
    readonly lat: number;
    readonly lon: number;
    readonly slices: readonly { readonly key: string; readonly share: number }[];
  },
>(
  rawAllPoints: readonly T[],
  isMt: boolean,
  populationLayer: PopulationLayerId,
  scopedModern: readonly { readonly id: string }[],
  scopedCohorts: readonly { readonly id: string }[],
  classifyFn: (item: PopulationLayerClassifiable) => PopulationLayerId,
): readonly T[] {
  const layerPts =
    isMt && populationLayer !== 'regional'
      ? (() => {
          const allowedIds = new Set<string>();
          for (let i = 0; i < scopedModern.length; i++) allowedIds.add(scopedModern[i].id);
          for (let i = 0; i < scopedCohorts.length; i++) allowedIds.add(scopedCohorts[i].id);
          return rawAllPoints.filter(
            pt =>
              allowedIds.has(pt.id) ||
              classifyFn({
                id: pt.id,
                display: pt.display,
                country: pt.country,
                subgroup: pt.groupLabel,
                lat: pt.lat,
                lon: pt.lon,
              }) === populationLayer,
          );
        })()
      : rawAllPoints;
  if (isMt) return layerPts;
  return layerPts.filter(pt => {
    if (pt.slices.length === 0) return false;
    let otherShare = 0;
    for (let i = 0; i < pt.slices.length; i++) {
      if (pt.slices[i].key === 'Other') otherShare += pt.slices[i].share;
    }
    return otherShare < 0.99;
  });
}

/** Select viewport-scoped uniparental points without global cross-continental fallback on non-regional layers. */
export function selectPaddedPointsForLayer<T extends { readonly lon: number; readonly lat: number }>(
  allPoints: readonly T[],
  safeRegion: MapRegionId,
  populationLayer: PopulationLayerId,
  bounds: GeoBounds,
): readonly T[] {
  if (populationLayer !== 'regional') {
    return allPoints.filter(p => isInPopulationLayerRegionBounds(p.lon, p.lat, safeRegion));
  }
  const padLon = (bounds.maxLon - bounds.minLon) * 0.18;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.18;
  const paddedMaxLon =
    safeRegion === 'americas' ? Math.min(-30, bounds.maxLon + padLon) : bounds.maxLon + padLon;
  const padded =
    safeRegion === 'world'
      ? allPoints
      : allPoints.filter(
          p =>
            p.lon >= bounds.minLon - padLon &&
            p.lon <= paddedMaxLon &&
            p.lat >= bounds.minLat - padLat &&
            p.lat <= bounds.maxLat + padLat,
        );
  return padded.length >= 2 ? padded : allPoints;
}

/** Check whether an RGB affinity site lies within the viewport bounds for the active layer. */
export function isRgbSiteInLayerBounds(
  lon: number,
  lat: number,
  safeRegion: MapRegionId,
  populationLayer: PopulationLayerId,
  minLonP: number,
  maxLonP: number,
  minLatP: number,
  maxLatP: number,
): boolean {
  return populationLayer !== 'regional'
    ? isInPopulationLayerRegionBounds(lon, lat, safeRegion)
    : lon >= minLonP && lon <= maxLonP && lat >= minLatP && lat <= maxLatP;
}

