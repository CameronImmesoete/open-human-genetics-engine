import type {
  AncientCohort,
  MapEpoch,
  MapRegionId,
  MigrationFlowResult,
  MigrationFlowTarget,
  MigrationVector,
  ModernPopulation,
  WorldScopeId,
} from './types.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import {
  computeHaplogroupMapPoints,
  getHaplogroupEntry,
  resolveHaplogroupCladeIds,
} from './haplogroups.js';
import {
  computeMtDnaMapPoints,
  getMtDnaEntry,
  resolveMtDnaCladeIdsForGranularity,
} from './mtdna.js';
import { filterModernSurfaceAnchors, solveScalarKrigingGrid } from './kriging.js';
import { computeMapAncestryPies } from './solver.js';
import {
  isEuropeanLandOutsideMena,
  MAP_REGION_BOUNDS,
  resolveSettlementEpoch,
  resolveValidatedGridSize,
} from './worldGeo.js';
import {
  filterAncientByScope,
  filterIndigenousModernPopulations,
  filterModernByScope,
  isExcludedNonMenaCohort,
} from './worldScopes.js';

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

interface ScalarPoint {
  readonly id: string;
  readonly label: string;
  readonly lon: number;
  readonly lat: number;
  readonly value: number;
}

function inferScopeForMigration(region: MapRegionId, explicitScope?: WorldScopeId): WorldScopeId | undefined {
  if (explicitScope) return explicitScope;
  switch (region) {
    case 'mena':
    case 'south_asia':
    case 'east_asia':
    case 'southeast_asia':
    case 'sub_saharan_africa':
    case 'americas':
      return region;
    default:
      return undefined;
  }
}

function collectEpochScalarPoints(
  epoch: MapEpoch,
  target: MigrationFlowTarget,
  region: MapRegionId,
  cohorts: readonly AncientCohort[],
  modern: readonly ModernPopulation[],
  worldScope?: WorldScopeId,
  includePeriphery = false,
  extraAncient?: readonly AncientCohort[],
  extraModern?: readonly ModernPopulation[],
  knownGroupPinning?: boolean,
): readonly ScalarPoint[] {
  const strictMenaOnly = worldScope === 'mena' && !includePeriphery;
  if (target.kind === 'ydna' || target.kind === 'mtdna') {
    const combinedCohorts =
      extraAncient && extraAncient.length > 0 ? [...cohorts, ...extraAncient] : cohorts;
    const combinedModern =
      extraModern && extraModern.length > 0 ? [...modern, ...extraModern] : modern;
    const scopedCohorts = strictMenaOnly
      ? filterAncientByScope(combinedCohorts, 'mena', false).filter(
          c => !isExcludedNonMenaCohort(c) && !isEuropeanLandOutsideMena(c.lon, c.lat),
        )
      : combinedCohorts;
    const scopedModern = strictMenaOnly
      ? filterModernByScope(combinedModern, 'mena', false).filter(
          m => !isExcludedNonMenaCohort(m) && !isEuropeanLandOutsideMena(m.lon, m.lat),
        )
      : combinedModern;
    const isMt = target.kind === 'mtdna';
    const resolvedIds = isMt
      ? resolveMtDnaCladeIdsForGranularity(target.cladeIds, target.granularity)
      : resolveHaplogroupCladeIds(target.cladeIds, target.granularity);
    if (resolvedIds.length === 0) return [];
    const cladeSet = new Set(resolvedIds);
    const pts = isMt
      ? computeMtDnaMapPoints(epoch, target.granularity, region, {
          worldScope,
          includePeriphery,
          cohorts: scopedCohorts,
          populations: scopedModern,
        })
      : computeHaplogroupMapPoints(epoch, target.granularity, region, {
          cohorts: scopedCohorts,
          populations: scopedModern,
        });
    return pts.map(p => {
      let sum = 0;
      for (const s of p.slices) {
        if (cladeSet.has(s.key)) sum += s.share;
      }
      return {
        id: p.id,
        label: p.display,
        lon: p.lon,
        lat: p.lat,
        value: Math.min(1, Math.max(0, sum)),
      };
    });
  }

  const rawPies = computeMapAncestryPies(
    epoch,
    target.sourceBasis,
    region,
    {
      granularity: target.granularity ?? 'parent',
      adcPenalty: target.adcPenalty ?? 0,
      knownGroupPinning,
      worldScope,
      includePeriphery,
      addedGroups: [target.group],
      extraAncient,
      extraModern,
    },
    cohorts,
    modern,
  );
  const pies = strictMenaOnly
    ? (() => {
        const excludedIds = new Set<string>();
        for (let i = 0; i < cohorts.length; i++) {
          if (isExcludedNonMenaCohort(cohorts[i])) excludedIds.add(cohorts[i].id);
        }
        if (extraAncient) {
          for (let i = 0; i < extraAncient.length; i++) {
            if (isExcludedNonMenaCohort(extraAncient[i])) excludedIds.add(extraAncient[i].id);
          }
        }
        for (let i = 0; i < modern.length; i++) {
          if (isExcludedNonMenaCohort(modern[i])) excludedIds.add(modern[i].id);
        }
        if (extraModern) {
          for (let i = 0; i < extraModern.length; i++) {
            if (isExcludedNonMenaCohort(extraModern[i])) excludedIds.add(extraModern[i].id);
          }
        }
        return rawPies.filter(
          p => !excludedIds.has(p.id) && !isEuropeanLandOutsideMena(p.lon, p.lat),
        );
      })()
    : rawPies;
  return pies.map(p => {
    const match = p.slices.find(s => s.key === target.group);
    return {
      id: p.id,
      label: p.display,
      lon: p.lon,
      lat: p.lat,
      value: match ? Math.min(1, Math.max(0, match.share)) : 0,
    };
  });
}

function sampleGridAt(
  values: Float32Array,
  cols: number,
  rows: number,
  bounds: { readonly minLon: number; readonly maxLon: number; readonly minLat: number; readonly maxLat: number },
  lon: number,
  lat: number,
): number {
  const fx = ((lon - bounds.minLon) / Math.max(1e-6, bounds.maxLon - bounds.minLon)) * (cols - 1);
  const fy = ((bounds.maxLat - lat) / Math.max(1e-6, bounds.maxLat - bounds.minLat)) * (rows - 1);
  const c0 = Math.max(0, Math.min(cols - 1, Math.round(fx)));
  const r0 = Math.max(0, Math.min(rows - 1, Math.round(fy)));
  const direct = values[r0 * cols + c0];
  if (Number.isFinite(direct)) return direct;
  // Search immediate coastal land neighbors (radius <= 2 cells) before returning NaN
  for (let rad = 1; rad <= 2; rad++) {
    let sum = 0;
    let count = 0;
    for (let dr = -rad; dr <= rad; dr++) {
      const rr = r0 + dr;
      if (rr < 0 || rr >= rows) continue;
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
        const cc = c0 + dc;
        if (cc < 0 || cc >= cols) continue;
        const v = values[rr * cols + cc];
        if (Number.isFinite(v)) {
          sum += v;
          count++;
        }
      }
    }
    if (count > 0) return sum / count;
  }
  return Number.NaN;
}

/**
 * Sample a high-contrast diverging RGB ramp for first-derivative temporal change deltaZ:
 * negative (contraction) -> cool cyan/navy, near zero / non-finite -> neutral slate, positive (expansion) -> warm gold/crimson.
 */
export function sampleDeltaColor(delta: number, maxAbsDelta: number): readonly [number, number, number] {
  if (!Number.isFinite(delta)) return [51, 65, 85];
  const denom = Number.isFinite(maxAbsDelta) && maxAbsDelta > 1e-6 ? maxAbsDelta : 0.25;
  const t = Math.max(-1, Math.min(1, delta / denom));
  if (t >= 0) {
    // Neutral (#334155) -> Cal Gold (#fdb515) -> Crimson (#dc2626)
    if (t <= 0.55) {
      const u = t / 0.55;
      return [
        Math.round(51 + (253 - 51) * u),
        Math.round(65 + (181 - 65) * u),
        Math.round(85 + (21 - 85) * u),
      ];
    }
    const u = (t - 0.55) / 0.45;
    return [
      Math.round(253 + (220 - 253) * u),
      Math.round(181 + (38 - 181) * u),
      Math.round(21 + (38 - 21) * u),
    ];
  }
  const neg = -t;
  // Neutral (#334155) -> Teal (#0284c7) -> Deep Indigo (#1e3a8a)
  if (neg <= 0.55) {
    const u = neg / 0.55;
    return [
      Math.round(51 + (2 - 51) * u),
      Math.round(65 + (132 - 65) * u),
      Math.round(85 + (199 - 85) * u),
    ];
  }
  const u = (neg - 0.55) / 0.45;
  return [
    Math.round(2 + (30 - 2) * u),
    Math.round(132 + (58 - 132) * u),
    Math.round(199 + (138 - 199) * u),
  ];
}

/**
 * Compute the first-derivative temporal change field deltaZ(x, y) = Z(toEpoch) - Z(fromEpoch)
 * plus magnitude-scaled curved quadratic Bezier migration flow vectors connecting source cores
 * at `fromEpoch` to net-expansion sinks at `toEpoch`.
 */
export function computeMigrationFlow(
  fromEpoch: MapEpoch,
  toEpoch: MapEpoch,
  target: MigrationFlowTarget,
  region: MapRegionId,
  options: {
    readonly maxVectors?: number;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly knownGroupPinning?: boolean;
    readonly gridSize?: { readonly cols: number; readonly rows: number };
    readonly cohorts?: readonly AncientCohort[];
    readonly populations?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
  } = {},
): MigrationFlowResult {
  const t0 = nowMs();
  const safeRegion: MapRegionId = Object.hasOwn(MAP_REGION_BOUNDS, region) ? region : 'europe';
  const resolvedScope = inferScopeForMigration(safeRegion, options.worldScope);
  const gridSize = resolveValidatedGridSize(
    options.gridSize,
    safeRegion === 'world' ? { cols: 360, rows: 180 } : { cols: 140, rows: 90 },
  );
  const maxVectors = Math.max(3, Math.min(24, options.maxVectors ?? 12));
  const resolvedYClades =
    target.kind === 'ydna' ? resolveHaplogroupCladeIds(target.cladeIds, target.granularity) : [];
  const resolvedMtClades =
    target.kind === 'mtdna' ? resolveMtDnaCladeIdsForGranularity(target.cladeIds, target.granularity) : [];
  if (
    (target.kind === 'ydna' && resolvedYClades.length === 0) ||
    (target.kind === 'mtdna' && resolvedMtClades.length === 0)
  ) {
    const emptyBounds = MAP_REGION_BOUNDS[safeRegion];
    const emptyTotal = gridSize.cols * gridSize.rows;
    const emptyGrid = new Float32Array(emptyTotal);
    emptyGrid.fill(Number.NaN);
    return {
      fromEpoch,
      toEpoch,
      targetLabel: '',
      targetColor: target.kind === 'mtdna' ? '#0f766e' : '#dc2626',
      region: safeRegion,
      bounds: emptyBounds,
      cols: gridSize.cols,
      rows: gridSize.rows,
      fromValues: emptyGrid.slice(),
      toValues: emptyGrid.slice(),
      deltaValues: emptyGrid,
      landMask: new Uint8Array(emptyTotal),
      minDelta: 0,
      maxDelta: 0,
      maxAbsDelta: 0,
      sourceCores: [],
      vectors: [],
      elapsedMs: Math.max(1, Math.round(nowMs() - t0)),
    };
  }

  const baseCohorts = options.cohorts ?? ANCIENT_COHORTS;
  const rawBaseModern = options.populations ?? MODERN_POPULATIONS;
  const rawCombinedMod =
    options.extraModern && options.extraModern.length > 0
      ? [...rawBaseModern, ...options.extraModern]
      : rawBaseModern;
  const fromSettlement = resolveSettlementEpoch(fromEpoch, rawCombinedMod);
  const toSettlement = resolveSettlementEpoch(toEpoch, rawCombinedMod);
  let baseModern = rawBaseModern;
  let screenedExtraModern = options.extraModern;
  if (fromEpoch === 'modern' || toEpoch === 'modern') {
    const eraFiltered = filterIndigenousModernPopulations(rawCombinedMod);
    const screened = filterModernSurfaceAnchors(eraFiltered);
    if (screened !== rawCombinedMod) {
      const keptIds = new Set(screened.map(m => m.id));
      baseModern = rawBaseModern.filter(m => keptIds.has(m.id));
      screenedExtraModern = options.extraModern?.filter(m => keptIds.has(m.id));
    }
    if (
      target.kind === 'ancestry' &&
      target.sourceBasis === 'modern' &&
      target.group === 'Americas Post-1492 Admixed'
    ) {
      const existingModIds = new Set<string>();
      for (let i = 0; i < baseModern.length; i++) existingModIds.add(baseModern[i].id);
      if (screenedExtraModern) {
        for (let i = 0; i < screenedExtraModern.length; i++) {
          existingModIds.add(screenedExtraModern[i].id);
        }
      }
      const optInAdmixed: ModernPopulation[] = [];
      for (let i = 0; i < rawCombinedMod.length; i++) {
        const m = rawCombinedMod[i];
        if (
          !existingModIds.has(m.id) &&
          (m.macroGroup === 'Americas Post-1492 Admixed' ||
            m.subgroup === 'Americas Post-1492 Admixed')
        ) {
          existingModIds.add(m.id);
          optInAdmixed.push(m);
        }
      }
      if (optInAdmixed.length > 0) {
        screenedExtraModern = screenedExtraModern
          ? [...screenedExtraModern, ...optInAdmixed]
          : optInAdmixed;
      }
    }
  }

  const includePeriphery = Boolean(options.includePeriphery);
  const maskEuropeanOutsideMena = resolvedScope === 'mena' && !includePeriphery;
  const fromPts = collectEpochScalarPoints(
    fromEpoch,
    target,
    'world',
    baseCohorts,
    baseModern,
    resolvedScope,
    includePeriphery,
    options.extraAncient,
    screenedExtraModern,
    options.knownGroupPinning,
  );
  const toPts = collectEpochScalarPoints(
    toEpoch,
    target,
    'world',
    baseCohorts,
    baseModern,
    resolvedScope,
    includePeriphery,
    options.extraAncient,
    screenedExtraModern,
    options.knownGroupPinning,
  );

  const bounds = MAP_REGION_BOUNDS[safeRegion];
  const padLon = (bounds.maxLon - bounds.minLon) * 0.18;
  const padLat = (bounds.maxLat - bounds.minLat) * 0.18;
  const filterPad = (pts: readonly ScalarPoint[]) => {
    if (safeRegion === 'world') return pts;
    const sub = pts.filter(
      p =>
        p.lon >= bounds.minLon - padLon &&
        p.lon <= bounds.maxLon + padLon &&
        p.lat >= bounds.minLat - padLat &&
        p.lat <= bounds.maxLat + padLat,
    );
    return maskEuropeanOutsideMena || sub.length >= 6 ? sub : pts;
  };

  const fromActive = filterPad(fromPts);
  const toActive = filterPad(toPts);

  const fromSolved = solveScalarKrigingGrid(
    fromActive.map(p => ({ lon: p.lon, lat: p.lat, value: p.value })),
    safeRegion,
    { maxScale: 1, clampMax: 1, gridSize, contourStepOverride: 0.1, skipContours: true, epoch: fromSettlement, atlanticBarrier: true },
  );
  const toSolved = solveScalarKrigingGrid(
    toActive.map(p => ({ lon: p.lon, lat: p.lat, value: p.value })),
    safeRegion,
    { maxScale: 1, clampMax: 1, gridSize, contourStepOverride: 0.1, skipContours: true, epoch: toSettlement, atlanticBarrier: true },
  );

  const totalCells = fromSolved.cols * fromSolved.rows;
  const deltaValues = new Float32Array(totalCells);
  const mergedLandMask = new Uint8Array(totalCells);
  const cols = fromSolved.cols;
  const rows = fromSolved.rows;
  const lonSpan = bounds.maxLon - bounds.minLon;
  const latSpan = bounds.maxLat - bounds.minLat;
  const invColsM1 = cols > 1 ? 1 / (cols - 1) : 0;
  const invRowsM1 = rows > 1 ? 1 / (rows - 1) : 0;
  let minDelta = 0;
  let maxDelta = 0;
  let validDeltaCells = 0;
  const hasBothEras = fromActive.length > 0 && toActive.length > 0;
  for (let i = 0; i < totalCells; i++) {
    if (!hasBothEras) {
      deltaValues[i] = Number.NaN;
      mergedLandMask[i] = 0;
      continue;
    }
    if (maskEuropeanOutsideMena) {
      const r = Math.floor(i / cols);
      const c = i - r * cols;
      const lat = bounds.maxLat - r * invRowsM1 * latSpan;
      const lon = bounds.minLon + c * invColsM1 * lonSpan;
      if (isEuropeanLandOutsideMena(lon, lat)) {
        fromSolved.values[i] = Number.NaN;
        toSolved.values[i] = Number.NaN;
        deltaValues[i] = Number.NaN;
        mergedLandMask[i] = 0;
        continue;
      }
    }
    if (!toSolved.landMask[i] || !Number.isFinite(toSolved.values[i])) {
      deltaValues[i] = Number.NaN;
      mergedLandMask[i] = 0;
      continue;
    }
    // Allow fromVal = 0 only on genuine uninhabited pre-settlement islands in fromEpoch;
    // fail closed to NaN when settled land lacks finite baseline interpolation.
    let fromVal: number;
    if (fromSolved.landMask[i]) {
      if (!Number.isFinite(fromSolved.values[i])) {
        deltaValues[i] = Number.NaN;
        mergedLandMask[i] = 0;
        continue;
      }
      fromVal = fromSolved.values[i];
    } else {
      fromVal = 0;
    }
    mergedLandMask[i] = 1;
    const d = toSolved.values[i] - fromVal;
    deltaValues[i] = d;
    validDeltaCells++;
    if (d < minDelta) minDelta = d;
    if (d > maxDelta) maxDelta = d;
  }
  const maxAbsDelta =
    validDeltaCells > 0 ? Math.max(0.12, Math.abs(minDelta), Math.abs(maxDelta)) : 0;

  const inView = (p: ScalarPoint) =>
    p.lon >= bounds.minLon && p.lon <= bounds.maxLon && p.lat >= bounds.minLat && p.lat <= bounds.maxLat;

  // 1. Identify spatially distinct source cores at t1 (peaks in fromEpoch)
  const visibleFrom = fromActive.filter(inView).sort((a, b) => b.value - a.value);
  const sourceCores: { readonly label: string; readonly lon: number; readonly lat: number; readonly share: number }[] = [];
  const coreMinDeg = safeRegion === 'world' ? 10 : 3.2;
  for (const pt of visibleFrom) {
    if (pt.value < 0.12 && sourceCores.length >= 1) break;
    const tooClose = sourceCores.some(c => Math.hypot(c.lon - pt.lon, c.lat - pt.lat) < coreMinDeg);
    if (!tooClose) {
      sourceCores.push({ label: pt.label, lon: pt.lon, lat: pt.lat, share: pt.value });
      if (sourceCores.length >= 5) break;
    }
  }
  if (sourceCores.length === 0 && visibleFrom.length > 0) {
    const top = visibleFrom[0];
    sourceCores.push({ label: top.label, lon: top.lon, lat: top.lat, share: top.value });
  }

  // 2. Identify spatially distinct net-expansion destinations at t2 using the consistent smoothed
  //    deltaZ = Z(toEpoch) - Z(fromEpoch) Kriging surface (prevents nugget-mismatch and ocean-NaN phantom vectors).
  const vectors: MigrationVector[] = [];
  if (fromEpoch !== toEpoch) {
    const candidates = toActive
      .filter(inView)
      .map(pt => {
        const delta = sampleGridAt(
          deltaValues,
          fromSolved.cols,
          fromSolved.rows,
          fromSolved.bounds,
          pt.lon,
          pt.lat,
        );
        const toSmoothed = sampleGridAt(
          toSolved.values,
          toSolved.cols,
          toSolved.rows,
          toSolved.bounds,
          pt.lon,
          pt.lat,
        );
        return {
          pt,
          toSmoothed,
          delta,
        };
      })
      .filter(item => Number.isFinite(item.delta) && Number.isFinite(item.toSmoothed) && item.delta >= 0.04 && item.toSmoothed >= 0.1)
      .sort((a, b) => b.delta - a.delta);

    const destMinDeg = safeRegion === 'world' ? 9 : 2.8;
    const chosenDests: { lon: number; lat: number }[] = [];

    for (const cand of candidates) {
      if (vectors.length >= maxVectors || sourceCores.length === 0) break;
      if (chosenDests.some(d => Math.hypot(d.lon - cand.pt.lon, d.lat - cand.pt.lat) < destMinDeg)) {
        continue;
      }
      // Pair destination with strongest nearby source core (balancing core strength vs distance)
      let bestCore = sourceCores[0];
      let bestScore = -Infinity;
      for (const core of sourceCores) {
        const distDeg = Math.hypot((cand.pt.lon - core.lon) * 0.72, cand.pt.lat - core.lat);
        if (distDeg < 1.4) continue; // skip self-arrows
        const score = core.share / (1 + distDeg * 0.085);
        if (score > bestScore) {
          bestScore = score;
          bestCore = core;
        }
      }
      const distDeg = Math.hypot((cand.pt.lon - bestCore.lon) * 0.72, cand.pt.lat - bestCore.lat);
      if (distDeg < 1.4) continue;

      // True perpendicular unit normal so every flow direction (NE, NW, SE, SW) gets consistent curvature
      const midLon = (bestCore.lon + cand.pt.lon) * 0.5;
      const midLat = (bestCore.lat + cand.pt.lat) * 0.5;
      const dx = cand.pt.lon - bestCore.lon;
      const dy = cand.pt.lat - bestCore.lat;
      const len = Math.max(1e-6, Math.hypot(dx, dy));
      const bow = Math.min(4.2, len * 0.18);
      let nx = -dy / len;
      let ny = dx / len;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const ctrlLon = midLon + nx * bow;
      const ctrlLat = midLat + ny * bow;

      chosenDests.push({ lon: cand.pt.lon, lat: cand.pt.lat });
      vectors.push({
        id: `mig_${vectors.length}_${cand.pt.id}`,
        fromLabel: bestCore.label,
        fromLon: bestCore.lon,
        fromLat: bestCore.lat,
        fromShare: bestCore.share,
        toLabel: cand.pt.label,
        toLon: cand.pt.lon,
        toLat: cand.pt.lat,
        toShare: cand.toSmoothed,
        deltaShare: cand.delta,
        ctrlLon,
        ctrlLat,
        magnitude: Math.min(1, cand.delta / Math.max(0.15, maxDelta)),
      });
    }
  }

  let targetLabel: string;
  let targetColor = '#fdb515';
  if (target.kind === 'ydna') {
    targetLabel = resolvedYClades.map(id => getHaplogroupEntry(id)?.label ?? id).join(' + ');
    targetColor = getHaplogroupEntry(resolvedYClades[0] ?? '')?.color ?? '#dc2626';
  } else if (target.kind === 'mtdna') {
    targetLabel = resolvedMtClades.map(id => getMtDnaEntry(id)?.label ?? id).join(' + ');
    targetColor = getMtDnaEntry(resolvedMtClades[0] ?? '')?.color ?? '#0f766e';
  } else {
    targetLabel = target.group;
    targetColor = '#fdb515';
  }

  const t1 = nowMs();
  return {
    fromEpoch,
    toEpoch,
    targetLabel,
    targetColor,
    region: safeRegion,
    bounds: fromSolved.bounds,
    cols: fromSolved.cols,
    rows: fromSolved.rows,
    fromValues: fromSolved.values,
    toValues: toSolved.values,
    deltaValues,
    landMask: mergedLandMask,
    minDelta,
    maxDelta,
    maxAbsDelta,
    vectors,
    sourceCores,
    elapsedMs: Math.max(1, Math.round(t1 - t0)),
  };
}

/**
 * Mode 4 (Era Shift): Compute first-derivative maternal mtDNA temporal frequency shift
 * `deltaZ(x, y) = Z_mt(toEpoch) - Z_mt(fromEpoch)` and Bezier expansion vectors.
 */
export function computeMtDnaEraShiftMap(
  fromEpoch: MapEpoch,
  toEpoch: MapEpoch,
  cladeIds: readonly string[],
  region: MapRegionId = 'europe',
  options: {
    readonly granularity?: 'macro' | 'subclade' | 'ancestral';
    readonly maxVectors?: number;
    readonly worldScope?: WorldScopeId;
    readonly includePeriphery?: boolean;
    readonly gridSize?: { readonly cols: number; readonly rows: number };
    readonly cohorts?: readonly AncientCohort[];
    readonly populations?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
  } = {},
): MigrationFlowResult {
  return computeMigrationFlow(
    fromEpoch,
    toEpoch,
    {
      kind: 'mtdna',
      cladeIds,
      granularity: options.granularity ?? 'macro',
    },
    region,
    options,
  );
}
