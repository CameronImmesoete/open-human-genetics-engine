import type {
  AncientCohort,
  GranularityMode,
  MapEpoch,
  MapRegionId,
  ModernPopulation,
  PeopleGroupBoundarySegment,
  PeopleGroupSiteRef,
  PeopleGroupTerritoryEntry,
  PeopleGroupTerritoryGrid,
  PopulationLayerId,
  PopulationLayerRenderMode,
  WorldScopeId,
} from './types.js';
import {
  aggregateCompositeGroupShares,
  isAlternativeModernComposite,
} from './alternativeModernEras.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import { filterModernSurfaceAnchors } from './kriging.js';
import { cohortMatchesEpoch } from './solver.js';
import {
  arabianSeaBarrierSide,
  atlanticAmericasBarrierSide,
  blackSeaBarrierSide,
  caribbeanNorthAmericaBarrierSide,
  caribbeanSouthAmericaBarrierSide,
  caspianSeaBarrierSide,
  getCachedLandMaskForEpoch,
  himalayanBarrierSide,
  isEuropeanLandOutsideMena,
  isNonEuropeanMedShore,
  japanArchipelagoBarrierSide,
  MAP_REGION_BOUNDS,
  mediterraneanBarrierSide,
  redSeaBarrierSide,
  resolveSettlementEpoch,
  sahulBarrierSide,
  southAmericaNorthAmericaBarrierSide,
  wrapLonDelta,
} from './worldGeo.js';
import {
  buildSparseTerritoryResult,
  isInPopulationLayerRegionBounds,
  resolveSafePopulationLayer,
} from './populationLayers.js';
import {
  classifyPopulationLayer,
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  isExcludedNonMenaCohort,
  isMinorityDiasporaEnclave,
} from './worldScopes.js';

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

export const TERRITORY_METHODOLOGY_NOTE =
  'Approximate archaeological and genetic sampling horizons derived via distance-bounded Gaussian kernel density from cited sites of this epoch. Boundaries illustrate core sampling distributions and contact zones rather than rigid historical or modern political borders.';

interface TerritorySwatch {
  readonly color: string;
  readonly ink: string;
}

/**
 * Canonical WCAG AA (>= 4.5:1 vs #ffffff) and CIELAB Delta-E2000 >= 20 bordering-pair
 * territory palette shared across `territories.ts`, `advancedMaps.ts`, and downstream UI consumers.
 */
const CANONICAL_GROUP_SWATCHES_MAX_INFLATED_BYTES = 16384 as const;
const CANONICAL_GROUP_SWATCHES_Z64 = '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';
function decodeCanonicalGroupSwatches(): Readonly<Record<string, TerritorySwatch>> {
  const b = inflateRawBase64(CANONICAL_GROUP_SWATCHES_Z64, CANONICAL_GROUP_SWATCHES_MAX_INFLATED_BYTES);
  const n = b[0] | (b[1] << 8);
  const keys = decodeUtf8Bytes(b.subarray(2 + n * 4)).split('\n');
  const out = Object.create(null) as Record<string, TerritorySwatch>;
  const hx = (v: number): string => (v < 16 ? '0' : '') + v.toString(16);
  for (let i = 0; i < n; i++) {
    const o = 2 + i * 4;
    out[keys[i]] = {
      color: '#' + hx(b[o]) + hx(b[o + 1]) + hx(b[o + 2]),
      ink: b[o + 3] === 1 ? '#010133' : '#ffffff',
    };
  }
  return Object.freeze(out);
}
export const CANONICAL_GROUP_SWATCHES: Readonly<Record<string, TerritorySwatch>> = decodeCanonicalGroupSwatches();

const NAMED_GROUP_SWATCHES = CANONICAL_GROUP_SWATCHES;

// All fallback swatches pass WCAG AA (>= 4.5:1) against `#ffffff` text
const FALLBACK_PALETTE: readonly TerritorySwatch[] = [
  { color: '#1d4ed8', ink: '#ffffff' },
  { color: '#15803d', ink: '#ffffff' },
  { color: '#b45309', ink: '#ffffff' },
  { color: '#7e22ce', ink: '#ffffff' },
  { color: '#b91c1c', ink: '#ffffff' },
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

function swatchForTerritory(label: string, idx: number): TerritorySwatch {
  if (Object.hasOwn(NAMED_GROUP_SWATCHES, label)) {
    return NAMED_GROUP_SWATCHES[label];
  }
  return FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length];
}

interface RawWeightedTerritoryPoint {
  readonly id: string;
  readonly display: string;
  readonly groupWeights: readonly { readonly groupKey: string; readonly weight: number }[];
  readonly lon: number;
  readonly lat: number;
  readonly n: number;
  readonly dateRange: string;
  readonly isMetro: boolean;
  readonly isModern2026: boolean;
}

function collectTerritoryPoints(
  epoch: MapEpoch,
  granularity: GranularityMode,
  cohorts: readonly AncientCohort[],
  modern: readonly ModernPopulation[],
): readonly RawWeightedTerritoryPoint[] {
  if (epoch === 'modern') {
    const out: RawWeightedTerritoryPoint[] = new Array(modern.length);
    for (let i = 0; i < modern.length; i++) {
      const p = modern[i];
      if (isAlternativeModernComposite(p) && p.alternativeEra === 'modern_2026') {
        const agg = aggregateCompositeGroupShares(p, granularity);
        const fallbackKey = granularity === 'subgroup' ? (p.subgroup ?? p.macroGroup) : p.macroGroup;
        const groupWeights =
          agg.length > 0
            ? agg.map(g => ({ groupKey: g.key, weight: g.share }))
            : [{ groupKey: fallbackKey, weight: 1 }];
        out[i] = {
          id: p.id,
          display: p.display,
          groupWeights,
          lon: p.lon,
          lat: p.lat,
          n: p.n ?? 25,
          dateRange: '2026 CE (Total Resident)',
          isMetro: p.regionTier === 'metro',
          isModern2026: true,
        };
      } else {
        out[i] = {
          id: p.id,
          display: p.display,
          groupWeights: [
            {
              groupKey: granularity === 'subgroup' ? (p.subgroup ?? p.macroGroup) : p.macroGroup,
              weight: 1,
            },
          ],
          lon: p.lon,
          lat: p.lat,
          n: p.n ?? 25,
          dateRange: isAlternativeModernComposite(p) ? '~1900 CE' : '~2000 CE',
          isMetro: false,
          isModern2026: false,
        };
      }
    }
    return out;
  }

  const filtered = cohorts.filter(c => c.models.length > 0 && cohortMatchesEpoch(c, epoch));
  return filtered.map(c => ({
    id: c.id,
    display: c.display,
    groupWeights: [{ groupKey: granularity === 'subgroup' ? c.subgroup : c.parentGroup, weight: 1 }],
    lon: c.lon,
    lat: c.lat,
    n: c.n,
    dateRange: c.dateRange,
    isMetro: false,
    isModern2026: false,
  }));
}

/**
 * Compute approximate People Groups territorial horizons and separating boundary polylines
 * for any of the 5 epochs (`copper_bronze`, `iron_age`, `migration`, `medieval`, `modern`)
 * in either `parent` (Groups) or `subgroup` (Subgroups) resolution.
 */
export function computePeopleGroupTerritories(
  epoch: MapEpoch,
  granularity: GranularityMode,
  region: MapRegionId,
  options: {
    readonly gridSize?: { readonly cols: number; readonly rows: number };
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly populationLayer?: PopulationLayerId;
    readonly cohorts?: readonly AncientCohort[];
    readonly populations?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
  } = {},
): PeopleGroupTerritoryGrid {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const populationLayer = resolveSafePopulationLayer(options.populationLayer);
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const { cols, rows } =
    options.gridSize ??
    (safeRegion === 'world' ? { cols: 200, rows: 120 } : { cols: 168, rows: 108 });
  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const combinedCohorts =
    options.extraAncient && options.extraAncient.length > 0
      ? [...baseCohorts, ...options.extraAncient]
      : baseCohorts;
  const resolvedScope: WorldScopeId | undefined =
    options.worldScope ?? (safeRegion === 'mena' ? 'mena' : undefined);
  const maskNonEuropeanMed = resolvedScope === 'europe' && !options.includePeriphery;
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !options.includePeriphery;
  const scopedCohortsRaw =
    populationLayer === 'regional' && resolvedScope && resolvedScope !== 'global'
      ? filterAncientByScope(combinedCohorts, resolvedScope, Boolean(options.includePeriphery))
      : combinedCohorts;
  const cohortsUnscreened =
    populationLayer === 'regional' && maskEuropeanOutsideMena
      ? scopedCohortsRaw.filter(c => !isExcludedNonMenaCohort(c))
      : scopedCohortsRaw;
  const cohorts =
    populationLayer === 'regional'
      ? cohortsUnscreened.filter(c => !isMinorityDiasporaEnclave(c))
      : cohortsUnscreened.filter(c => classifyPopulationLayer(c) === populationLayer);
  const baseModern = options.populations ?? MODERN_POPULATIONS;
  const rawCombinedModern =
    options.extraModern && options.extraModern.length > 0
      ? [...baseModern, ...options.extraModern]
      : baseModern;
  const settlementEpoch = resolveSettlementEpoch(epoch, rawCombinedModern);
  const combinedModern =
    epoch === 'modern' && populationLayer !== 'trans-atlantic-diaspora'
      ? filterIndigenousModernPopulations(rawCombinedModern)
      : rawCombinedModern;
  const scopedModernUnchecked =
    populationLayer === 'regional' && resolvedScope && resolvedScope !== 'global'
      ? filterModernByScope(combinedModern, resolvedScope, Boolean(options.includePeriphery))
      : combinedModern;
  const scopedModernRaw =
    populationLayer === 'regional' && maskEuropeanOutsideMena
      ? scopedModernUnchecked.filter(m => !isExcludedNonMenaCohort(m))
      : scopedModernUnchecked;
  const modernWithAnatolia =
    populationLayer === 'regional' &&
    epoch === 'modern' &&
    safeRegion === 'europe' &&
    options.worldScope === 'europe' &&
    !options.includePeriphery
      ? (() => {
          const seen = new Set(scopedModernRaw.map(m => m.id));
          const merged = [...scopedModernRaw];
          for (let i = 0; i < combinedModern.length; i++) {
            const m = combinedModern[i];
            if (
              !seen.has(m.id) &&
              (m.macroGroup === 'Anatolian & Turkic' ||
                m.country === 'Turkey' ||
                m.id.startsWith('m1900_eu_') ||
                (m.lon >= 26 &&
                  m.lon <= 46 &&
                  m.lat >= 35.5 &&
                  m.lat <= 42.5 &&
                  (m.macroGroup === 'Iranic & Pamir' || m.macroGroup === 'Caucasian')))
            ) {
              seen.add(m.id);
              merged.push(m);
            }
          }
          return merged;
        })()
      : scopedModernRaw;
  const modernUnscreened =
    populationLayer !== 'regional'
      ? modernWithAnatolia.filter(m => classifyPopulationLayer(m) === populationLayer)
      : epoch === 'modern'
        ? modernWithAnatolia.filter(m => !isMinorityDiasporaEnclave(m))
        : modernWithAnatolia;
  const modernSurfaceRaw =
    epoch === 'modern' && populationLayer === 'regional'
      ? filterModernSurfaceAnchors(modernUnscreened)
      : modernUnscreened;
  const modern2026Anchors =
    epoch === 'modern'
      ? modernSurfaceRaw.filter(
          m => isAlternativeModernComposite(m) && m.alternativeEra === 'modern_2026',
        )
      : [];
  const extraModernIdSet =
    options.extraModern && options.extraModern.length > 0
      ? new Set(options.extraModern.map(m => m.id))
      : null;
  const countryCompCount2026 = new Map<string, number>();
  for (let i = 0; i < modern2026Anchors.length; i++) {
    const cc = modern2026Anchors[i].country.toLowerCase();
    countryCompCount2026.set(cc, (countryCompCount2026.get(cc) ?? 0) + 1);
  }
  const modern =
    modern2026Anchors.length > 0
      ? modernSurfaceRaw.filter(m => {
          if (isAlternativeModernComposite(m)) return true;
          const mRec = m as { readonly isConstituentStratum?: boolean };
          if (mRec.isConstituentStratum) return true;
          const isExtra = extraModernIdSet !== null && extraModernIdSet.has(m.id);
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
            return false;
          }
          for (let j = 0; j < modern2026Anchors.length; j++) {
            const comp = modern2026Anchors[j];
            const dLon = wrapLonDelta(m.lon - comp.lon);
            const dLat = m.lat - comp.lat;
            const dSq = dLon * dLon + dLat * dLat;
            if (dSq <= 0.45 * 0.45) return false;
            if (isExtra && dSq <= 2.2 * 2.2) return false;
            const cCountry = comp.country.toLowerCase();
            if (normCountry.length > 0 && (normCountry === cCountry || cCountry.includes(normCountry))) {
              const suppressRadSq =
                !isExtra && normCountry === cCountry && (countryCompCount2026.get(cCountry) ?? 0) === 1
                  ? 5.0 * 5.0
                  : 2.5 * 2.5;
              if (dSq <= suppressRadSq) return false;
            }
          }
          return true;
        })
      : modernSurfaceRaw;

  const landMask = getCachedLandMaskForEpoch(safeRegion, cols, rows, bounds, settlementEpoch);
  const allPts = collectTerritoryPoints(epoch, granularity, cohorts, modern);

  const padLon = (bounds.maxLon - bounds.minLon) * 0.16;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.16;
  const boundedPts =
    safeRegion === 'world'
      ? allPts
      : allPts.filter(
          p =>
            p.lon >= bounds.minLon - padLon &&
            p.lon <= bounds.maxLon + padLon &&
            p.lat >= bounds.minLat - padLat &&
            p.lat <= bounds.maxLat + padLat,
        );
  const activePts =
    populationLayer !== 'regional'
      ? allPts.filter(p => isInPopulationLayerRegionBounds(p.lon, p.lat, safeRegion))
      : maskNonEuropeanMed
        ? (() => {
            const euOnly = boundedPts.filter(p => !isNonEuropeanMedShore(p.lon, p.lat));
            return euOnly.length > 0 ? euOnly : boundedPts;
          })()
        : maskEuropeanOutsideMena
          ? boundedPts.filter(p => !isEuropeanLandOutsideMena(p.lon, p.lat))
          : boundedPts;

  const groupKeys: string[] = [];
  const groupIndexByKey = new Map<string, number>();
  const sitesByGroup: PeopleGroupSiteRef[][] = [];
  let hasModern2026 = false;
  for (const pt of activePts) {
    if (pt.isModern2026) hasModern2026 = true;
    for (let wi = 0; wi < pt.groupWeights.length; wi++) {
      const gw = pt.groupWeights[wi];
      if (gw.weight <= 0) continue;
      let idx = groupIndexByKey.get(gw.groupKey);
      if (idx === undefined) {
        idx = groupKeys.length;
        groupKeys.push(gw.groupKey);
        groupIndexByKey.set(gw.groupKey, idx);
        sitesByGroup.push([]);
      }
      if (wi === 0 || gw.weight >= 0.08) {
        sitesByGroup[idx].push({
          id: pt.id,
          display: pt.display,
          lon: pt.lon,
          lat: pt.lat,
          n: pt.n,
          dateRange: pt.dateRange,
        });
      }
    }
  }

  const gCount = groupKeys.length;
  const totalCells = cols * rows;
  const groupIndexGrid = new Int16Array(totalCells);
  groupIndexGrid.fill(-1);
  const confidenceGrid = new Float32Array(totalCells);
  const renderMode: PopulationLayerRenderMode =
    populationLayer !== 'regional' && activePts.length < 4 ? 'network-pins' : 'kriging';

  if (gCount === 0 || renderMode === 'network-pins') {
    const emptyLandMask = landMask.slice();
    if (maskNonEuropeanMed || maskEuropeanOutsideMena) {
      for (let r = 0; r < rows; r++) {
        const latFrac = rows > 1 ? r / (rows - 1) : 0;
        const lat = bounds.maxLat - latFrac * (bounds.maxLat - bounds.minLat);
        for (let c = 0; c < cols; c++) {
          const cellIdx = r * cols + c;
          if (!emptyLandMask[cellIdx]) continue;
          const lonFrac = cols > 1 ? c / (cols - 1) : 0;
          const lon = bounds.minLon + lonFrac * (bounds.maxLon - bounds.minLon);
          if (
            (maskNonEuropeanMed && isNonEuropeanMedShore(lon, lat)) ||
            (maskEuropeanOutsideMena && isEuropeanLandOutsideMena(lon, lat))
          ) {
            emptyLandMask[cellIdx] = 0;
          }
        }
      }
    }
    return buildSparseTerritoryResult(
      epoch,
      granularity,
      safeRegion,
      populationLayer,
      renderMode,
      bounds,
      cols,
      rows,
      groupIndexGrid,
      confidenceGrid,
      emptyLandMask,
      groupKeys,
      sitesByGroup,
      swatchForTerritory,
      TERRITORY_METHODOLOGY_NOTE,
      Math.max(1, Math.round(nowMs() - t0)),
    );
  }

  const midLatRad = (((bounds.minLat + bounds.maxLat) * 0.5) * Math.PI) / 180;
  const cosMidLat = Math.max(0.35, Math.cos(midLatRad));

  const declusterDeg = hasModern2026
    ? safeRegion === 'world'
      ? 1.0
      : 0.28
    : safeRegion === 'world'
      ? 0.65
      : 0.5;
  const bucketMap = new Map<
    string,
    {
      gIdx: number;
      cellKey: string;
      lonSum: number;
      latSum: number;
      nSum: number;
      shareWeightedSum: number;
      count: number;
    }
  >();
  const cellNSums = new Map<string, number>();
  for (let i = 0; i < activePts.length; i++) {
    const pt = activePts[i];
    const bx = Math.round(pt.lon / declusterDeg);
    const by = Math.round(pt.lat / declusterDeg);
    const metroTag = hasModern2026 && pt.isMetro ? 1 : 0;
    const nVal = Math.max(1, pt.n);
    const cellKey = hasModern2026 ? `${bx}|${by}|${metroTag}` : `${bx}|${by}`;
    cellNSums.set(cellKey, (cellNSums.get(cellKey) ?? 0) + nVal);
    for (let wi = 0; wi < pt.groupWeights.length; wi++) {
      const gw = pt.groupWeights[wi];
      if (gw.weight <= 0) continue;
      const gIdx = groupIndexByKey.get(gw.groupKey)!;
      const bKey = `${gIdx}|${cellKey}`;
      let b = bucketMap.get(bKey);
      if (!b) {
        b = { gIdx, cellKey, lonSum: 0, latSum: 0, nSum: 0, shareWeightedSum: 0, count: 0 };
        bucketMap.set(bKey, b);
      }
      b.lonSum += pt.lon * nVal;
      b.latSum += pt.lat * nVal;
      b.nSum += nVal;
      b.shareWeightedSum += nVal * gw.weight;
      b.count += 1;
    }
  }

  const declustered = Array.from(bucketMap.values());
  const ptCount = declustered.length;
  const ptLon = new Float64Array(ptCount);
  const ptLat = new Float64Array(ptCount);
  const ptGroupIdx = new Int32Array(ptCount);
  const ptWeight = new Float64Array(ptCount);
  const ptShareMean = new Float64Array(ptCount);
  const ptCellWeight = new Float64Array(ptCount);
  const ptAtlSide = new Int8Array(ptCount);
  const ptHimSide = new Int8Array(ptCount);
  const ptSahulSide = new Int8Array(ptCount);
  const ptMedSide = new Int8Array(ptCount);
  const ptArabSide = new Int8Array(ptCount);
  const ptRedSeaSide = new Int8Array(ptCount);
  const ptBlackSeaSide = new Int8Array(ptCount);
  const ptCaribSide = new Int8Array(ptCount);
  const ptCaribSaSide = new Int8Array(ptCount);
  const ptSaNaSide = new Int8Array(ptCount);
  const ptJapSide = new Int8Array(ptCount);
  const ptCaspSide = new Int8Array(ptCount);
  let hasAtlPos = false;
  let hasAtlNeg = false;
  const checkAtlBarrier = safeRegion === 'world' || safeRegion === 'americas';
  const useHimBarrier =
    safeRegion === 'south_asia' || safeRegion === 'east_asia' || safeRegion === 'world';
  const useSahulBarrier = safeRegion === 'southeast_asia' || safeRegion === 'world';
  const useMedBarrier =
    safeRegion === 'europe' ||
    safeRegion === 'mediterranean' ||
    safeRegion === 'mena' ||
    safeRegion === 'world';
  const useArabBarrier =
    safeRegion === 'south_asia' || safeRegion === 'mena' || safeRegion === 'world';
  const useRedSeaBarrier =
    safeRegion === 'mena' || safeRegion === 'sub_saharan_africa' || safeRegion === 'world';
  const useBlackSeaBarrier =
    safeRegion === 'europe' ||
    safeRegion === 'mediterranean' ||
    safeRegion === 'mena' ||
    safeRegion === 'world';
  const useCaribBarrier = safeRegion === 'americas' || safeRegion === 'world';
  const useCaribSaBarrier = safeRegion === 'americas' || safeRegion === 'world';
  const useSaNaBarrier = safeRegion === 'americas' || safeRegion === 'world';
  const useJapBarrier = safeRegion === 'east_asia' || safeRegion === 'world';
  const useCaspBarrier = safeRegion === 'europe' || safeRegion === 'mena' || safeRegion === 'world';
  for (let i = 0; i < ptCount; i++) {
    const b = declustered[i];
    ptLon[i] = b.lonSum / b.nSum;
    ptLat[i] = b.latSum / b.nSum;
    ptGroupIdx[i] = b.gIdx;
    if (hasModern2026) {
      const cellN = cellNSums.get(b.cellKey) ?? b.nSum;
      const shareMean = cellN > 0 ? b.shareWeightedSum / cellN : 1;
      const cellW = Math.min(1.45, 1 + Math.log1p(cellN) * 0.08);
      ptShareMean[i] = shareMean;
      ptCellWeight[i] = cellW;
      ptWeight[i] = cellW * shareMean;
    } else {
      ptShareMean[i] = 1;
      ptCellWeight[i] = Math.min(1.45, 1 + Math.log1p(b.nSum) * 0.08);
      ptWeight[i] = ptCellWeight[i];
    }
    if (checkAtlBarrier) {
      const side = atlanticAmericasBarrierSide(ptLon[i], ptLat[i]);
      ptAtlSide[i] = side;
      if (side === 1) hasAtlPos = true;
      else if (side === -1) hasAtlNeg = true;
    }
    if (useHimBarrier) ptHimSide[i] = himalayanBarrierSide(ptLon[i], ptLat[i]);
    if (useSahulBarrier) ptSahulSide[i] = sahulBarrierSide(ptLon[i], ptLat[i]);
    if (useMedBarrier) ptMedSide[i] = mediterraneanBarrierSide(ptLon[i], ptLat[i]);
    if (useArabBarrier) ptArabSide[i] = arabianSeaBarrierSide(ptLon[i], ptLat[i]);
    if (useRedSeaBarrier) ptRedSeaSide[i] = redSeaBarrierSide(ptLon[i], ptLat[i]);
    if (useBlackSeaBarrier) ptBlackSeaSide[i] = blackSeaBarrierSide(ptLon[i], ptLat[i]);
    if (useCaribBarrier) ptCaribSide[i] = caribbeanNorthAmericaBarrierSide(ptLon[i], ptLat[i]);
    if (useCaribSaBarrier) ptCaribSaSide[i] = caribbeanSouthAmericaBarrierSide(ptLon[i], ptLat[i]);
    if (useSaNaBarrier) ptSaNaSide[i] = southAmericaNorthAmericaBarrierSide(ptLon[i], ptLat[i]);
    if (useJapBarrier) ptJapSide[i] = japanArchipelagoBarrierSide(ptLon[i], ptLat[i]);
    if (useCaspBarrier) ptCaspSide[i] = caspianSeaBarrierSide(ptLon[i], ptLat[i]);
  }
  const useAtlBarrier = checkAtlBarrier && hasAtlPos && hasAtlNeg;

  const sigmaDeg = hasModern2026
    ? safeRegion === 'world'
      ? 1.4
      : 0.25
    : safeRegion === 'world'
      ? granularity === 'subgroup'
        ? 2.6
        : 3.8
      : granularity === 'subgroup'
        ? 1.55
        : 1.95;
  const maxReachDeg =
    safeRegion === 'world' ||
    safeRegion === 'mena' ||
    safeRegion === 'americas' ||
    safeRegion === 'sub_saharan_africa' ||
    safeRegion === 'east_asia' ||
    safeRegion === 'southeast_asia'
      ? 13.5
      : epoch === 'modern'
        ? 6.0
        : 7.5;
  const maxReachSq = maxReachDeg * maxReachDeg;
  const invTwoSigmaSq = 1 / (2 * sigmaDeg * sigmaDeg);

  const outLandMask = landMask.slice();
  const scores = new Float64Array(gCount);
  const groupSum = new Float64Array(gCount);
  const groupMax = new Float64Array(gCount);
  const groupLocalCount = new Int32Array(gCount);
  const cellCounts = new Int32Array(gCount);
  const channelGrids: Float32Array[] = Array.from({ length: gCount }, () => new Float32Array(totalCells));
  const candIndices: number[] = [];
  const candDistSq: number[] = [];

  const wrapAntimeridian = safeRegion === 'world';
  const minLonCellDeg = maxReachDeg / cosMidLat;
  const nLonBuckets = Math.max(1, Math.floor(360 / minLonCellDeg));
  const lonBucketDeg = 360 / nLonBuckets;
  const latBucketDeg = maxReachDeg;
  const lonToBucket = (lonVal: number): number => {
    const shifted = (((lonVal + 180) % 360) + 360) % 360;
    const bx = Math.floor(shifted / lonBucketDeg);
    return bx >= nLonBuckets ? nLonBuckets - 1 : bx;
  };
  const latToBucket = (latVal: number): number => Math.floor((latVal + 90) / latBucketDeg);
  const spatialBuckets = new Map<number, number[]>();
  const spatialKey = (bx: number, by: number): number => by * 4096 + bx;
  for (let i = 0; i < ptCount; i++) {
    const key = spatialKey(lonToBucket(ptLon[i]), latToBucket(ptLat[i]));
    let list = spatialBuckets.get(key);
    if (!list) {
      list = [];
      spatialBuckets.set(key, list);
    }
    list.push(i);
  }
  const lonOffsets = nLonBuckets >= 3 ? [-1, 0, 1] : nLonBuckets === 2 ? [0, 1] : [0];

  for (let r = 0; r < rows; r++) {
    const latFrac = rows > 1 ? r / (rows - 1) : 0;
    const lat = bounds.maxLat - latFrac * (bounds.maxLat - bounds.minLat);
    const byCenter = latToBucket(lat);
    for (let c = 0; c < cols; c++) {
      const cellIdx = r * cols + c;
      if (!outLandMask[cellIdx]) continue;
      const lonFrac = cols > 1 ? c / (cols - 1) : 0;
      const lon = bounds.minLon + lonFrac * (bounds.maxLon - bounds.minLon);
      if (maskNonEuropeanMed && isNonEuropeanMedShore(lon, lat)) {
        outLandMask[cellIdx] = 0;
        continue;
      }
      if (maskEuropeanOutsideMena && isEuropeanLandOutsideMena(lon, lat)) {
        outLandMask[cellIdx] = 0;
        continue;
      }
      const cellAtlSide = useAtlBarrier ? atlanticAmericasBarrierSide(lon, lat) : 0;
      const cellHimSide = useHimBarrier ? himalayanBarrierSide(lon, lat) : 0;
      const cellSahulSide = useSahulBarrier ? sahulBarrierSide(lon, lat) : 0;
      const cellMedSide = useMedBarrier ? mediterraneanBarrierSide(lon, lat) : 0;
      const cellArabSide = useArabBarrier ? arabianSeaBarrierSide(lon, lat) : 0;
      const cellRedSeaSide = useRedSeaBarrier ? redSeaBarrierSide(lon, lat) : 0;
      const cellBlackSeaSide = useBlackSeaBarrier ? blackSeaBarrierSide(lon, lat) : 0;
      const cellCaribSide = useCaribBarrier ? caribbeanNorthAmericaBarrierSide(lon, lat) : 0;
      const cellCaribSaSide = useCaribSaBarrier ? caribbeanSouthAmericaBarrierSide(lon, lat) : 0;
      const cellSaNaSide = useSaNaBarrier ? southAmericaNorthAmericaBarrierSide(lon, lat) : 0;
      const cellJapSide = useJapBarrier ? japanArchipelagoBarrierSide(lon, lat) : 0;
      const cellCaspSide = useCaspBarrier ? caspianSeaBarrierSide(lon, lat) : 0;

      scores.fill(0);
      groupSum.fill(0);
      groupMax.fill(0);
      groupLocalCount.fill(0);
      if (hasModern2026) {
        candIndices.length = 0;
        candDistSq.length = 0;
      }
      let minDistSq = Infinity;
      const bxCenter = lonToBucket(lon);

      for (let dby = -1; dby <= 1; dby++) {
        const by = byCenter + dby;
        for (let oi = 0; oi < lonOffsets.length; oi++) {
          let bx = bxCenter + lonOffsets[oi];
          if (wrapAntimeridian) {
            if (bx < 0) bx += nLonBuckets;
            else if (bx >= nLonBuckets) bx -= nLonBuckets;
          } else if (bx < 0 || bx >= nLonBuckets) {
            continue;
          }
          const bucket = spatialBuckets.get(spatialKey(bx, by));
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi++) {
            const i = bucket[bi];
            if (useAtlBarrier && cellAtlSide !== 0 && ptAtlSide[i] !== 0 && cellAtlSide !== ptAtlSide[i]) {
              continue;
            }
            if (useHimBarrier && cellHimSide !== 0 && ptHimSide[i] !== 0 && cellHimSide !== ptHimSide[i]) {
              continue;
            }
            if (useSahulBarrier && cellSahulSide !== 0 && ptSahulSide[i] !== 0 && cellSahulSide !== ptSahulSide[i]) {
              continue;
            }
            if (useMedBarrier && cellMedSide !== 0 && ptMedSide[i] !== 0 && cellMedSide !== ptMedSide[i]) {
              continue;
            }
            if (useArabBarrier && cellArabSide !== 0 && ptArabSide[i] !== 0 && cellArabSide !== ptArabSide[i]) {
              continue;
            }
            if (useRedSeaBarrier && cellRedSeaSide !== 0 && ptRedSeaSide[i] !== 0 && cellRedSeaSide !== ptRedSeaSide[i]) {
              continue;
            }
            if (useBlackSeaBarrier && cellBlackSeaSide !== 0 && ptBlackSeaSide[i] !== 0 && cellBlackSeaSide !== ptBlackSeaSide[i]) {
              continue;
            }
            if (useCaribBarrier && cellCaribSide !== 0 && ptCaribSide[i] !== 0 && cellCaribSide !== ptCaribSide[i]) {
              continue;
            }
            if (useCaribSaBarrier && cellCaribSaSide !== 0 && ptCaribSaSide[i] !== 0 && cellCaribSaSide !== ptCaribSaSide[i]) {
              continue;
            }
            if (useSaNaBarrier && cellSaNaSide !== 0 && ptSaNaSide[i] !== 0 && cellSaNaSide !== ptSaNaSide[i]) {
              continue;
            }
            if (useJapBarrier && cellJapSide !== 0 && ptJapSide[i] !== 0 && cellJapSide !== ptJapSide[i]) {
              continue;
            }
            if (useCaspBarrier && cellCaspSide !== 0 && ptCaspSide[i] !== 0 && cellCaspSide !== ptCaspSide[i]) {
              continue;
            }
            let dLon = lon - ptLon[i];
            if (wrapAntimeridian && (dLon > 180 || dLon < -180)) dLon = wrapLonDelta(dLon);
            const dx = dLon * cosMidLat;
            const dy = lat - ptLat[i];
            const dSq = dx * dx + dy * dy;
            if (dSq < minDistSq) minDistSq = dSq;
            if (dSq > maxReachSq) continue;
            if (hasModern2026) {
              candIndices.push(i);
              candDistSq.push(dSq);
            } else {
              const gIdx = ptGroupIdx[i];
              const kVal = ptWeight[i] * Math.exp(-dSq * invTwoSigmaSq);
              if (kVal > groupMax[gIdx]) groupMax[gIdx] = kVal;
              groupSum[gIdx] += kVal;
              groupLocalCount[gIdx] += 1;
            }
          }
        }
      }

      if (minDistSq > maxReachSq) continue;

      let bestIdx = -1;
      let bestScore = 0;
      let totalScore = 0;
      if (hasModern2026) {
        for (let ci = 0; ci < candIndices.length; ci++) {
          const i = candIndices[ci];
          const shifted = candDistSq[ci] - minDistSq;
          const kVal = ptCellWeight[i] * ptShareMean[i] * Math.exp(-shifted * invTwoSigmaSq);
          const gIdx = ptGroupIdx[i];
          scores[gIdx] += kVal;
        }
        for (let g = 0; g < gCount; g++) {
          const s = scores[g];
          if (s <= 0) continue;
          totalScore += s;
          if (s > bestScore) {
            bestScore = s;
            bestIdx = g;
          }
        }
      } else {
        for (let g = 0; g < gCount; g++) {
          if (groupMax[g] <= 0) continue;
          const localMean = groupSum[g] / Math.max(1, groupLocalCount[g]);
          const cappedSupport = Math.min(groupMax[g] * 1.35, localMean * 1.15);
          const s = groupMax[g] * 0.72 + cappedSupport * 0.28;
          scores[g] = s;
          totalScore += s;
          if (s > bestScore) {
            bestScore = s;
            bestIdx = g;
          }
        }
      }

      if (bestIdx >= 0 && totalScore > 1e-9) {
        const invTotal = 1 / totalScore;
        for (let g = 0; g < gCount; g++) {
          if (scores[g] > 0) channelGrids[g][cellIdx] = scores[g] * invTotal;
        }
        const dominance = bestScore * invTotal;
        const proximity = Math.max(0.18, 1 - Math.sqrt(minDistSq) / maxReachDeg);
        const conf = Math.min(1, Math.max(0.12, dominance * 0.65 + proximity * 0.35));
        groupIndexGrid[cellIdx] = bestIdx;
        confidenceGrid[cellIdx] = conf;
        cellCounts[bestIdx] += 1;
      }
    }
  }

  const cellSiteHits = new Int32Array(totalCells);
  for (let i = 0; i < ptCount; i++) {
    const sc = Math.max(
      0,
      Math.min(cols - 1, Math.round(((ptLon[i] - bounds.minLon) / Math.max(1e-9, bounds.maxLon - bounds.minLon)) * (cols - 1))),
    );
    const sr = Math.max(
      0,
      Math.min(rows - 1, Math.round(((bounds.maxLat - ptLat[i]) / Math.max(1e-9, bounds.maxLat - bounds.minLat)) * (rows - 1))),
    );
    let cellIdx = sr * cols + sc;
    if (!outLandMask[cellIdx]) {
      let bestNb = -1;
      let bestDist = Infinity;
      for (let dr = -1; dr <= 1; dr++) {
        const nr = sr + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const nc = sc + dc;
          if (nc < 0 || nc >= cols) continue;
          const nIdx = nr * cols + nc;
          if (!outLandMask[nIdx]) continue;
          const d2 = dr * dr + dc * dc;
          if (d2 < bestDist) {
            bestDist = d2;
            bestNb = nIdx;
          }
        }
      }
      if (bestNb >= 0) cellIdx = bestNb;
    }
    if (groupIndexGrid[cellIdx] === ptGroupIdx[i]) {
      cellSiteHits[cellIdx] += 1;
    }
  }

  const visited = new Uint8Array(totalCells);
  const bestCompWeight = new Float64Array(gCount);
  const bestCompLon = new Float64Array(gCount);
  const bestCompLat = new Float64Array(gCount);
  const hasCompCentroid = new Uint8Array(gCount);
  const queue = new Int32Array(totalCells);
  const compCells = new Int32Array(totalCells);

  for (let start = 0; start < totalCells; start++) {
    const gIdx = groupIndexGrid[start];
    if (gIdx < 0 || visited[start]) continue;

    let qHead = 0;
    let qTail = 0;
    let compLen = 0;
    visited[start] = 1;
    queue[qTail++] = start;

    let wSum = 0;
    let lonSum = 0;
    let latSum = 0;
    let compSites = 0;

    while (qHead < qTail) {
      const curr = queue[qHead++];
      compCells[compLen++] = curr;
      compSites += cellSiteHits[curr];
      const r = Math.floor(curr / cols);
      const c = curr - r * cols;
      const latFrac = rows > 1 ? r / (rows - 1) : 0;
      const lonFrac = cols > 1 ? c / (cols - 1) : 0;
      const lat = bounds.maxLat - latFrac * (bounds.maxLat - bounds.minLat);
      const lon = bounds.minLon + lonFrac * (bounds.maxLon - bounds.minLon);
      const conf = confidenceGrid[curr];
      const areaCos = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      const w = conf * conf * areaCos;
      wSum += w;
      lonSum += lon * w;
      latSum += lat * w;

      if (c > 0) {
        const nb = curr - 1;
        if (!visited[nb] && groupIndexGrid[nb] === gIdx) {
          visited[nb] = 1;
          queue[qTail++] = nb;
        }
      }
      if (c + 1 < cols) {
        const nb = curr + 1;
        if (!visited[nb] && groupIndexGrid[nb] === gIdx) {
          visited[nb] = 1;
          queue[qTail++] = nb;
        }
      }
      if (r > 0) {
        const nb = curr - cols;
        if (!visited[nb] && groupIndexGrid[nb] === gIdx) {
          visited[nb] = 1;
          queue[qTail++] = nb;
        }
      }
      if (r + 1 < rows) {
        const nb = curr + cols;
        if (!visited[nb] && groupIndexGrid[nb] === gIdx) {
          visited[nb] = 1;
          queue[qTail++] = nb;
        }
      }
    }

    const compScore = wSum * (1 + compSites * 2.5);
    if (compScore > bestCompWeight[gIdx]) {
      bestCompWeight[gIdx] = compScore;
      const meanLon = lonSum / wSum;
      const meanLat = latSum / wSum;
      const meanC = Math.round(((meanLon - bounds.minLon) / Math.max(1e-9, bounds.maxLon - bounds.minLon)) * (cols - 1));
      const meanR = Math.round(((bounds.maxLat - meanLat) / Math.max(1e-9, bounds.maxLat - bounds.minLat)) * (rows - 1));
      const inBoundsMean =
        meanC >= 0 && meanC < cols && meanR >= 0 && meanR < rows && groupIndexGrid[meanR * cols + meanC] === gIdx;

      if (inBoundsMean) {
        bestCompLon[gIdx] = meanLon;
        bestCompLat[gIdx] = meanLat;
      } else {
        let pickLon = meanLon;
        let pickLat = meanLat;
        let bestDist = Infinity;
        for (let k = 0; k < compLen; k++) {
          const cell = compCells[k];
          const r = Math.floor(cell / cols);
          const c = cell - r * cols;
          const latFrac = rows > 1 ? r / (rows - 1) : 0;
          const lonFrac = cols > 1 ? c / (cols - 1) : 0;
          const lat = bounds.maxLat - latFrac * (bounds.maxLat - bounds.minLat);
          const lon = bounds.minLon + lonFrac * (bounds.maxLon - bounds.minLon);
          const dSq = ((lon - meanLon) * cosMidLat) ** 2 + (lat - meanLat) ** 2;
          const isInterior =
            c > 0 &&
            c + 1 < cols &&
            r > 0 &&
            r + 1 < rows &&
            groupIndexGrid[cell - 1] === gIdx &&
            groupIndexGrid[cell + 1] === gIdx &&
            groupIndexGrid[cell - cols] === gIdx &&
            groupIndexGrid[cell + cols] === gIdx;
          const penalty = isInterior ? dSq * 0.72 : dSq;
          if (penalty < bestDist) {
            bestDist = penalty;
            pickLon = lon;
            pickLat = lat;
          }
        }
        bestCompLon[gIdx] = pickLon;
        bestCompLat[gIdx] = pickLat;
      }
      hasCompCentroid[gIdx] = 1;
    }
  }

  const boundaries: PeopleGroupBoundarySegment[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const gHere = groupIndexGrid[idx];
      if (gHere < 0) continue;

      if (c + 1 < cols) {
        const gRight = groupIndexGrid[idx + 1];
        if (gRight >= 0 && gRight !== gHere) {
          const x = (c + 0.5) / (cols - 1);
          const y1 = rows > 1 ? Math.max(0, (r - 0.5) / (rows - 1)) : 0;
          const y2 = rows > 1 ? Math.min(1, (r + 0.5) / (rows - 1)) : 1;
          boundaries.push({ x1: x, y1, x2: x, y2, groupA: gHere, groupB: gRight });
        }
      }

      if (r + 1 < rows) {
        const gDown = groupIndexGrid[idx + cols];
        if (gDown >= 0 && gDown !== gHere) {
          const y = (r + 0.5) / (rows - 1);
          const x1 = cols > 1 ? Math.max(0, (c - 0.5) / (cols - 1)) : 0;
          const x2 = cols > 1 ? Math.min(1, (c + 0.5) / (cols - 1)) : 1;
          boundaries.push({ x1, y1: y, x2, y2: y, groupA: gHere, groupB: gDown });
        }
      }
    }
  }

  const groups: PeopleGroupTerritoryEntry[] = groupKeys.map((key, idx) => {
    const sites = sitesByGroup[idx];
    const totalN = sites.reduce((acc, s) => acc + s.n, 0);
    const sw = swatchForTerritory(key, idx);
    let centroidLon: number;
    let centroidLat: number;
    if (hasCompCentroid[idx]) {
      centroidLon = bestCompLon[idx];
      centroidLat = bestCompLat[idx];
    } else {
      centroidLon = sites.reduce((acc, s) => acc + s.lon, 0) / Math.max(1, sites.length);
      centroidLat = sites.reduce((acc, s) => acc + s.lat, 0) / Math.max(1, sites.length);
    }
    return {
      index: idx,
      key,
      label: key,
      color: sw.color,
      ink: sw.ink,
      siteCount: sites.length,
      totalN,
      centroidLon,
      centroidLat,
      cellCount: cellCounts[idx],
      sites,
    };
  });

  return {
    epoch,
    granularity,
    region: safeRegion,
    populationLayer,
    renderMode,
    bounds,
    cols,
    rows,
    groupIndexGrid,
    confidenceGrid,
    channelGrids,
    landMask: outLandMask,
    groups,
    boundaries,
    methodologyNote: TERRITORY_METHODOLOGY_NOTE,
    elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
  };
}
