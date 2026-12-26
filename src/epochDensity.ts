import type { GeoBounds, MapEpoch, MapRegionId } from './types.js';
import {
  applyPreSettlementIslandMask,
  getCachedLandMaskForEpoch,
  isLandSettledInEpoch,
  MAP_REGION_BOUNDS,
  wrapLonDelta,
} from './worldGeo.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

/**
 * Modeled population density overlay. The density centers, suppression zones, and
 * world totals are this engine's own approximations, not a published grid.
 *
 * Covers all 5 core epochs plus
 * modern_1900 and modern_2026 via compact anisotropic Gaussian density centers,
 * alluvial valley overrides (Nile, Mesopotamia, Indus, Ganges, Yangtze), and
 * arid/tundra/high-altitude suppression envelopes.
 */

export type DensityEpochId = MapEpoch | 'modern_1900' | 'modern_2026';

export interface EpochDensityCitation {
  readonly id: string;
  readonly authors: string;
  readonly year: number;
  readonly title: string;
  readonly journal: string;
  readonly doi: string;
  readonly url: string;
}

/** Published world totals to compare the model with. None of them supplies its map. */
export const EPOCH_DENSITY_CITATIONS: readonly EpochDensityCitation[] = [
  {
    id: 'maddison2023',
    authors: 'Bolt, J., & van Zanden, J. L.',
    year: 2024,
    title: 'Maddison style estimates of the evolution of the world economy: A new 2023 update',
    journal: 'Journal of Economic Surveys',
    doi: '10.1111/joes.12618',
    url: 'https://doi.org/10.1111/joes.12618',
  },
  {
    id: 'unwpp2024',
    authors: 'United Nations Department of Economic and Social Affairs, Population Division',
    year: 2024,
    title: 'World Population Prospects 2024: Summary of Results',
    journal: 'United Nations Population Division',
    doi: '10.18356/9789211065138',
    url: 'https://population.un.org/wpp/',
  },
];

export interface EpochDensityMeta {
  readonly epoch: DensityEpochId;
  readonly benchmarkYearLabel: string;
  readonly benchmarkYearCe: number;
  readonly globalPopulationMillions: number;
  /** Source to compare the world total with, or null when the total is only this engine's approximation. */
  readonly citationDoi: string | null;
  /** Ambient rural habitable baseline density (people/km^2) before suppression. */
  readonly baseHabitableDensity: number;
  /** Upper log10 normalization anchor (people/km^2) for epoch contrast. */
  readonly peakReferenceDensity: number;
}

export const EPOCH_DENSITY_META: Readonly<Record<DensityEpochId, EpochDensityMeta>> = {
  copper_bronze: {
    epoch: 'copper_bronze',
    benchmarkYearLabel: 'c. 2000 BCE',
    benchmarkYearCe: -2000,
    globalPopulationMillions: 35,
    citationDoi: null,
    baseHabitableDensity: 0.45,
    peakReferenceDensity: 85,
  },
  iron_age: {
    epoch: 'iron_age',
    benchmarkYearLabel: 'c. 1 CE',
    benchmarkYearCe: 1,
    globalPopulationMillions: 230,
    citationDoi: null,
    baseHabitableDensity: 1.4,
    peakReferenceDensity: 210,
  },
  migration: {
    epoch: 'migration',
    benchmarkYearLabel: 'c. 500 CE',
    benchmarkYearCe: 500,
    globalPopulationMillions: 210,
    citationDoi: null,
    baseHabitableDensity: 1.25,
    peakReferenceDensity: 195,
  },
  medieval: {
    epoch: 'medieval',
    benchmarkYearLabel: 'c. 1100 CE',
    benchmarkYearCe: 1100,
    globalPopulationMillions: 340,
    citationDoi: null,
    baseHabitableDensity: 2.0,
    peakReferenceDensity: 280,
  },
  modern: {
    epoch: 'modern',
    benchmarkYearLabel: 'c. 1500 CE (Indigenous Baseline)',
    benchmarkYearCe: 1500,
    globalPopulationMillions: 460,
    citationDoi: null,
    baseHabitableDensity: 2.6,
    peakReferenceDensity: 340,
  },
  modern_1900: {
    epoch: 'modern_1900',
    benchmarkYearLabel: 'c. 1900 CE (Post-European Migration)',
    benchmarkYearCe: 1900,
    globalPopulationMillions: 1650,
    citationDoi: '10.1111/joes.12618',
    baseHabitableDensity: 4.5,
    peakReferenceDensity: 780,
  },
  modern_2026: {
    epoch: 'modern_2026',
    benchmarkYearLabel: '2026 CE (Simulated Demographics)',
    benchmarkYearCe: 2026,
    globalPopulationMillions: 8200,
    citationDoi: '10.18356/9789211065138',
    baseHabitableDensity: 9.0,
    peakReferenceDensity: 1450,
  },
};

export const DENSITY_EPOCHS: readonly DensityEpochId[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'modern',
  'modern_1900',
  'modern_2026',
];

export interface EpochDensityOverlayResult {
  readonly epoch: DensityEpochId;
  readonly region: MapRegionId;
  readonly bounds: GeoBounds;
  readonly cols: number;
  readonly rows: number;
  readonly landMask: Uint8Array;
  /** Log10-scaled population density in [0, 1] on land and 0 on sea. */
  readonly normalizedDensity: Float32Array;
  /** Cartographic translucency multiplier in [0.18, 1.0]. */
  readonly alphaMultiplier: Float32Array;
  /** Estimated local density in people per km^2 (0 on sea). */
  readonly estimatedPeoplePerKm2: Float32Array;
  readonly globalPopulationMillions: number;
  readonly benchmarkYearLabel: string;
  readonly citationDoi: string | null;
}

export interface PointDensityEstimate {
  readonly peoplePerKm2: number;
  readonly normalizedDensity: number;
  readonly alphaMultiplier: number;
}

/**
 * Compact density center tuple:
 * [lon, lat, peakPeoplePerKm2, sigmaLonDeg, sigmaLatDeg, alluvialFlag (1 bypasses aridity suppression)]
 */
type DensityKernelTuple = readonly [
  lon: number,
  lat: number,
  peak: number,
  sigmaLon: number,
  sigmaLat: number,
  alluvial: 0 | 1,
];

/**
 * Compact geographic suppression envelope tuple:
 * [lon, lat, sigmaLonDeg, sigmaLatDeg, minFloorMultiplier]
 * Suppresses hyper-arid deserts, polar ice, boreal taiga, alpine plateaus, and dense interiors.
 */
type SuppressionTuple = readonly [
  lon: number,
  lat: number,
  sigmaLon: number,
  sigmaLat: number,
  floor: number,
];

interface EpochDensityPayload {
  readonly s: readonly SuppressionTuple[];
  readonly k: Readonly<Record<DensityEpochId, readonly DensityKernelTuple[]>>;
}

const EPOCH_DENSITY_MAX_INFLATED_BYTES = 65_536;

/** RFC 1951 raw-DEFLATE Base64 suppression envelopes and 7-epoch Gaussian kernels. */
const EPOCH_DENSITY_Z64 = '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';

const DECODED_DENSITY_PAYLOAD: EpochDensityPayload = JSON.parse(
  decodeUtf8Bytes(inflateRawBase64(EPOCH_DENSITY_Z64, EPOCH_DENSITY_MAX_INFLATED_BYTES)),
) as EpochDensityPayload;

const SUPPRESSION_ZONES: readonly SuppressionTuple[] = DECODED_DENSITY_PAYLOAD.s;
const EPOCH_KERNELS: Readonly<Record<DensityEpochId, readonly DensityKernelTuple[]>> =
  DECODED_DENSITY_PAYLOAD.k;
const ALPHA_MIN = 0.18;
const ALPHA_SPAN = 0.82;
const ALPHA_GAMMA = 0.88;

function getOrBuildLandMask(
  region: MapRegionId,
  cols: number,
  rows: number,
  bounds: GeoBounds,
  epoch: DensityEpochId,
): Uint8Array {
  return getCachedLandMaskForEpoch(region, cols, rows, bounds, epoch);
}

function evaluateSuppression(lon: number, lat: number): number {
  let factor = 1.0;

  // Polar latitude habitability rolloff north of 61N and south of 50S.
  if (lat > 61) {
    const excess = (lat - 61) / 11;
    factor *= Math.max(0.012, Math.exp(-excess * excess * 1.9));
  } else if (lat < -50) {
    const excess = (-50 - lat) / 9;
    factor *= Math.max(0.02, Math.exp(-excess * excess * 1.6));
  }

  for (let i = 0; i < SUPPRESSION_ZONES.length; i++) {
    const z = SUPPRESSION_ZONES[i];
    const dx = wrapLonDelta(lon - z[0]) / z[2];
    const dy = (lat - z[1]) / z[3];
    const d2 = dx * dx + dy * dy;
    if (d2 > 9) continue;
    // Super-Gaussian profile keeps desert interiors sharply suppressed and edges smooth.
    const w = Math.exp(-0.5 * d2 * (1 + 0.35 * d2));
    const localMult = 1 - w * (1 - z[4]);
    if (localMult < factor) factor = localMult;
  }

  return factor;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function resolveEpoch(epoch: DensityEpochId): DensityEpochId {
  return Object.hasOwn(EPOCH_DENSITY_META, epoch) ? epoch : 'modern';
}

/**
 * Evaluate estimated population density, normalized log10 intensity, and
 * cartographic alpha multiplier at a single land coordinate.
 */
export function estimateEpochPopulationDensityAt(
  epoch: DensityEpochId,
  lon: number,
  lat: number,
): PointDensityEstimate {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return {
      peoplePerKm2: 0,
      normalizedDensity: 0,
      alphaMultiplier: ALPHA_MIN,
    };
  }
  const safeEpoch = resolveEpoch(epoch);
  if (!isLandSettledInEpoch(lon, lat, safeEpoch)) {
    return {
      peoplePerKm2: 0,
      normalizedDensity: 0,
      alphaMultiplier: ALPHA_MIN,
    };
  }
  const meta = EPOCH_DENSITY_META[safeEpoch];
  const kernels = EPOCH_KERNELS[safeEpoch];
  const suppression = evaluateSuppression(lon, lat);

  let regionalSum = meta.baseHabitableDensity;
  let alluvialSum = 0;

  for (let i = 0; i < kernels.length; i++) {
    const k = kernels[i];
    const dx = wrapLonDelta(lon - k[0]) / k[3];
    const dy = (lat - k[1]) / k[4];
    const d2 = dx * dx + dy * dy;
    if (d2 > 14) continue;
    const contrib = k[2] * Math.exp(-0.5 * d2);
    if (k[5] === 1) {
      alluvialSum += contrib;
    } else {
      regionalSum += contrib;
    }
  }

  // Alluvial corridors (Nile, Mesopotamia, Indus, Oxus, Coastal Peru) retain high density across arid matrices.
  const peoplePerKm2 = Math.max(0.01, regionalSum * suppression + alluvialSum);
  const logDenom = Math.log10(1 + meta.peakReferenceDensity);
  const normalizedDensity = clamp01(Math.log10(1 + peoplePerKm2) / logDenom);
  const alphaMultiplier = Math.max(
    ALPHA_MIN,
    Math.min(1, ALPHA_MIN + ALPHA_SPAN * Math.pow(normalizedDensity, ALPHA_GAMMA)),
  );

  return { peoplePerKm2, normalizedDensity, alphaMultiplier };
}

/**
 * Compute an epoch-specific modeled population density translucency overlay grid
 * aligned 1:1 with the Ordinary Kriging and territory grid coordinate convention.
 */
export function computeEpochPopulationDensityOverlay(
  epoch: DensityEpochId,
  region: MapRegionId,
  cols: number,
  rows: number,
  landMask?: Uint8Array,
): EpochDensityOverlayResult {
  const safeEpoch = resolveEpoch(epoch);
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const safeCols = Math.max(1, Math.floor(Number.isFinite(cols) ? cols : 1));
  const safeRows = Math.max(1, Math.floor(Number.isFinite(rows) ? rows : 1));
  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const meta = EPOCH_DENSITY_META[safeEpoch];
  const totalCells = safeCols * safeRows;

  const resolvedMask =
    landMask && landMask.length === totalCells
      ? landMask.slice()
      : getOrBuildLandMask(safeRegion, safeCols, safeRows, bounds, safeEpoch).slice();
  if (landMask && landMask.length === totalCells) {
    applyPreSettlementIslandMask(resolvedMask, safeCols, safeRows, bounds, safeEpoch);
  }

  const normalizedDensity = new Float32Array(totalCells);
  const alphaMultiplier = new Float32Array(totalCells);
  const estimatedPeoplePerKm2 = new Float32Array(totalCells);

  const kernels = EPOCH_KERNELS[safeEpoch];
  // Pre-filter kernels whose 3.8-sigma support intersects the viewport bounds.
  const activeKernels: DensityKernelTuple[] = [];
  for (let i = 0; i < kernels.length; i++) {
    const k = kernels[i];
    const rx = k[3] * 3.8;
    const ry = k[4] * 3.8;
    if (
      k[0] + rx >= bounds.minLon &&
      k[0] - rx <= bounds.maxLon &&
      k[1] + ry >= bounds.minLat &&
      k[1] - ry <= bounds.maxLat
    ) {
      activeKernels.push(k);
    }
  }

  const logDenom = Math.log10(1 + meta.peakReferenceDensity);
  const latSpan = bounds.maxLat - bounds.minLat;
  const lonSpan = bounds.maxLon - bounds.minLon;

  for (let r = 0; r < safeRows; r++) {
    const latFrac = safeRows > 1 ? r / (safeRows - 1) : 0;
    const lat = bounds.maxLat - latFrac * latSpan;
    const rowOff = r * safeCols;

    for (let c = 0; c < safeCols; c++) {
      const idx = rowOff + c;
      if (resolvedMask[idx] === 0) {
        normalizedDensity[idx] = 0;
        estimatedPeoplePerKm2[idx] = 0;
        alphaMultiplier[idx] = ALPHA_MIN;
        continue;
      }

      const lonFrac = safeCols > 1 ? c / (safeCols - 1) : 0;
      const lon = bounds.minLon + lonFrac * lonSpan;
      const suppression = evaluateSuppression(lon, lat);

      let regionalSum = meta.baseHabitableDensity;
      let alluvialSum = 0;

      for (let kIdx = 0; kIdx < activeKernels.length; kIdx++) {
        const k = activeKernels[kIdx];
        const dx = (lon - k[0]) / k[3];
        const dy = (lat - k[1]) / k[4];
        const d2 = dx * dx + dy * dy;
        if (d2 > 14) continue;
        const contrib = k[2] * Math.exp(-0.5 * d2);
        if (k[5] === 1) {
          alluvialSum += contrib;
        } else {
          regionalSum += contrib;
        }
      }

      const peoplePerKm2 = Math.max(0.01, regionalSum * suppression + alluvialSum);
      const norm = clamp01(Math.log10(1 + peoplePerKm2) / logDenom);
      const alpha = Math.max(
        ALPHA_MIN,
        Math.min(1, ALPHA_MIN + ALPHA_SPAN * Math.pow(norm, ALPHA_GAMMA)),
      );

      estimatedPeoplePerKm2[idx] = peoplePerKm2;
      normalizedDensity[idx] = norm;
      alphaMultiplier[idx] = alpha;
    }
  }

  return {
    epoch: safeEpoch,
    region: safeRegion,
    bounds,
    cols: safeCols,
    rows: safeRows,
    landMask: resolvedMask.slice(),
    normalizedDensity,
    alphaMultiplier,
    estimatedPeoplePerKm2,
    globalPopulationMillions: meta.globalPopulationMillions,
    benchmarkYearLabel: meta.benchmarkYearLabel,
    citationDoi: meta.citationDoi,
  };
}
