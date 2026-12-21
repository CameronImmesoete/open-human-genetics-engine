/**
 * `M26` Animation Storyboard Compiler (`./genui/storyboard`).
 *
 * Transforms `LineageTransitionResult[]` across `ATLAS_TIMELINE_SLICE_IDS` (`S1_early_neolithic`
 * through `modern`) into a deterministic, reduced-motion-safe `LineageStoryboardNode` with
 * exact quadratic-to-cubic Bezier elevation (`h = min(8.0, 0.18 * L)`) rounded to `1e-3` deg.
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

import {
  PREHISTORIC_SLICE_META,
  type AtlasTimelineSliceId,
  type LineageTransitionResult,
  type LineageVector,
} from '../prehistoricAtlas.js';
import {
  GENUI_AST_LIMITS,
  deepFreeze,
  normalizeZero,
  type GenUiColorTokenId,
  type LineageStoryboardArrow,
  type LineageStoryboardFrame,
  type LineageStoryboardNode,
} from './schema.js';

const SLICE_YEAR_RANGES: Readonly<Record<AtlasTimelineSliceId, string>> = Object.freeze({
  S1_early_neolithic: PREHISTORIC_SLICE_META.S1_early_neolithic.dateRangeLabel,
  S1b_middle_neolithic: PREHISTORIC_SLICE_META.S1b_middle_neolithic.dateRangeLabel,
  S2_late_neolithic_copper: PREHISTORIC_SLICE_META.S2_late_neolithic_copper.dateRangeLabel,
  S3_early_bronze: PREHISTORIC_SLICE_META.S3_early_bronze.dateRangeLabel,
  S4_middle_bronze: PREHISTORIC_SLICE_META.S4_middle_bronze.dateRangeLabel,
  S5_late_bronze: PREHISTORIC_SLICE_META.S5_late_bronze.dateRangeLabel,
  copper_bronze: '3500 to 1000 BCE',
  iron_age: '1000 BCE to 300 CE',
  migration: '300 to 700 CE',
  medieval: '700 to 1500 CE',
  modern: 'Contemporary Reference',
});

function round3(n: number): number {
  const r = Math.round(n * 1000) / 1000;
  return normalizeZero(r);
}

function clampLon(lon: number): number {
  return round3(Math.max(-180, Math.min(180, lon)));
}

function clampLat(lat: number): number {
  return round3(Math.max(-85, Math.min(85, lat)));
}

function toneForArrow(vec: LineageVector): GenUiColorTokenId {
  if (vec.kind === 'continuity') return 'teal';
  if (vec.sexBiasDirection === 'male_biased') return 'gold';
  if (vec.sexBiasDirection === 'female_biased') return 'violet';
  if (vec.sexBiasDirection === 'balanced') return 'emerald';
  return 'indigo';
}

/**
 * Compute exact quadratic-to-cubic Bezier control points `[p0, p1, p2, p3]` for a directional
 * archaeogenetic vector from `P0 = [fromLon, fromLat]` to `P3 = [toLon, toLat]`.
 *
 * Arch height `h = min(8.0, 0.18 * L)` along perpendicular normal `n = [-dy / L, dx / L]`,
 * elevated exactly via `C1 = P0 + (2/3)(Q - P0)` and `C2 = P3 + (2/3)(Q - P3)`, rounded to `1e-3` deg.
 */
export function elevateLineageQuadraticToCubic(
  p0Input: readonly [number, number],
  p3Input: readonly [number, number],
): readonly [
  readonly [number, number],
  readonly [number, number],
  readonly [number, number],
  readonly [number, number],
] {
  if (!Array.isArray(p0Input) || p0Input.length !== 2 || !Array.isArray(p3Input) || p3Input.length !== 2) {
    throw new RangeError('elevateLineageQuadraticToCubic requires exact [lon, lat] 2-tuples.');
  }
  const x0 = p0Input[0];
  const y0 = p0Input[1];
  const x3 = p3Input[0];
  const y3 = p3Input[1];
  if (
    typeof x0 !== 'number' ||
    typeof y0 !== 'number' ||
    typeof x3 !== 'number' ||
    typeof y3 !== 'number' ||
    !Number.isFinite(x0) ||
    !Number.isFinite(y0) ||
    !Number.isFinite(x3) ||
    !Number.isFinite(y3)
  ) {
    throw new RangeError('elevateLineageQuadraticToCubic requires finite [lon, lat] endpoints.');
  }
  if (x0 < -180 || x0 > 180 || x3 < -180 || x3 > 180 || y0 < -85 || y0 > 85 || y3 < -85 || y3 > 85) {
    throw new RangeError(
      'elevateLineageQuadraticToCubic requires lon in [-180, 180] and lat in [-85, 85].',
    );
  }
  const dx = x3 - x0;
  const dy = y3 - y0;
  const L = Math.hypot(dx, dy);
  let qx = (x0 + x3) / 2;
  let qy = (y0 + y3) / 2;
  if (L > 1e-9) {
    const h = Math.min(8.0, 0.18 * L);
    const nx = -dy / L;
    const ny = dx / L;
    qx += h * nx;
    qy += h * ny;
  }
  const c1x = x0 + (2 / 3) * (qx - x0);
  const c1y = y0 + (2 / 3) * (qy - y0);
  const c2x = x3 + (2 / 3) * (qx - x3);
  const c2y = y3 + (2 / 3) * (qy - y3);

  return Object.freeze([
    Object.freeze([clampLon(x0), clampLat(y0)] as const),
    Object.freeze([clampLon(c1x), clampLat(c1y)] as const),
    Object.freeze([clampLon(c2x), clampLat(c2y)] as const),
    Object.freeze([clampLon(x3), clampLat(y3)] as const),
  ] as const);
}

export interface CompileLineageStoryboardOptions {
  readonly id?: string;
  readonly title?: string;
  readonly region?: string;
  readonly maxFrames?: number;
  readonly maxArrowsPerFrame?: number;
  readonly minWeightPct?: number;
}

function makeFrameCaption(tr: LineageTransitionResult, arrows: readonly LineageStoryboardArrow[]): string {
  const fromRange = SLICE_YEAR_RANGES[tr.fromSlice] ?? tr.fromSlice;
  const toRange = SLICE_YEAR_RANGES[tr.toSlice] ?? tr.toSlice;
  if (arrows.length === 0) {
    return `${tr.fromSlice} (${fromRange}) to ${tr.toSlice} (${toRange}): no lineage transitions above threshold across ${tr.sourceClusterCount} source and ${tr.targetClusterCount} target horizons.`;
  }
  const top = arrows[0];
  return `${tr.fromSlice} to ${tr.toSlice}: ${arrows.length} empirical transitions (${tr.pulseCount} pulse, ${tr.continuityCount} continuity); lead flow ${top.sourceLabel} -> ${top.targetLabel} (${top.weightPct.toFixed(1)}%, ${top.sexBias}).`.slice(
    0,
    GENUI_AST_LIMITS.maxTextChars,
  );
}

/**
 * Compile `computeFullTimelineLineageVectors` / `LineageTransitionResult[]` into a bounded,
 * deterministic, deep-frozen `LineageStoryboardNode` (`<= 10` frames, `<= 12` arrows/frame).
 */
export function compileLineageStoryboard(
  transitions: readonly LineageTransitionResult[],
  options: CompileLineageStoryboardOptions = {},
): LineageStoryboardNode {
  if (!Array.isArray(transitions) || transitions.length === 0) {
    throw new RangeError('compileLineageStoryboard requires a non-empty LineageTransitionResult array.');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('compileLineageStoryboard options must be a plain object.');
  }
  const maxFrames = options.maxFrames ?? GENUI_AST_LIMITS.maxStoryboardFrames;
  const maxArrows = options.maxArrowsPerFrame ?? GENUI_AST_LIMITS.maxStoryboardArrowsPerFrame;
  const minWeightPct = options.minWeightPct ?? 0;

  if (!Number.isInteger(maxFrames) || maxFrames < 1 || maxFrames > GENUI_AST_LIMITS.maxStoryboardFrames) {
    throw new RangeError(`maxFrames must be an integer in [1, ${GENUI_AST_LIMITS.maxStoryboardFrames}].`);
  }
  if (!Number.isInteger(maxArrows) || maxArrows < 1 || maxArrows > GENUI_AST_LIMITS.maxStoryboardArrowsPerFrame) {
    throw new RangeError(`maxArrowsPerFrame must be an integer in [1, ${GENUI_AST_LIMITS.maxStoryboardArrowsPerFrame}].`);
  }
  if (typeof minWeightPct !== 'number' || !Number.isFinite(minWeightPct) || minWeightPct < 0 || minWeightPct > 100) {
    throw new RangeError('minWeightPct must be a finite number in [0, 100].');
  }

  const sliced = transitions.slice(0, maxFrames);
  for (let i = 0; i < sliced.length; i++) {
    const tr = sliced[i];
    if (
      tr === null ||
      typeof tr !== 'object' ||
      Array.isArray(tr) ||
      typeof tr.fromSlice !== 'string' ||
      typeof tr.toSlice !== 'string' ||
      !Array.isArray(tr.vectors)
    ) {
      throw new RangeError(
        `compileLineageStoryboard transitions[${i}] must be a valid LineageTransitionResult object.`,
      );
    }
    for (let j = 0; j < tr.vectors.length; j++) {
      const vec = tr.vectors[j];
      if (
        vec === null ||
        typeof vec !== 'object' ||
        Array.isArray(vec) ||
        typeof vec.id !== 'string' ||
        typeof vec.sourceHorizonLabel !== 'string' ||
        typeof vec.targetHorizonLabel !== 'string' ||
        (vec.kind !== 'pulse_migration' && vec.kind !== 'continuity') ||
        typeof vec.sexBiasDirection !== 'string'
      ) {
        throw new RangeError(
          `compileLineageStoryboard transitions[${i}].vectors[${j}] must be a valid LineageVector object.`,
        );
      }
    }
  }

  const region = options.region ?? String(sliced[0].region ?? 'eurasia');
  const frames: LineageStoryboardFrame[] = [];

  for (let i = 0; i < sliced.length; i++) {
    const tr: LineageTransitionResult = sliced[i];
    const fromSliceKey: AtlasTimelineSliceId = tr.fromSlice;
    const toSliceKey: AtlasTimelineSliceId = tr.toSlice;
    const sortedVecs = [...tr.vectors]
      .filter(v => Number.isFinite(v.admixtureShare) && v.admixtureShare * 100 >= minWeightPct)
      .sort((a, b) => b.admixtureShare - a.admixtureShare || a.id.localeCompare(b.id))
      .slice(0, maxArrows);

    const arrows: LineageStoryboardArrow[] = sortedVecs.map(vec => {
      const [p0, p1, p2, p3] = elevateLineageQuadraticToCubic(vec.sourceCoords, vec.targetCoords);
      const weightPct = normalizeZero(
        Math.max(0, Math.min(100, Math.round(vec.admixtureShare * 10000) / 100)),
      );
      const out = Object.create(null) as Record<string, unknown>;
      out.sourceLabel = vec.sourceHorizonLabel.slice(0, GENUI_AST_LIMITS.maxLabelChars);
      out.targetLabel = vec.targetHorizonLabel.slice(0, GENUI_AST_LIMITS.maxLabelChars);
      out.p0 = p0;
      out.p1 = p1;
      out.p2 = p2;
      out.p3 = p3;
      out.weightPct = weightPct;
      out.kind = vec.kind;
      out.sexBias = vec.sexBiasDirection;
      if (typeof vec.yShiftPValue === 'number' && Number.isFinite(vec.yShiftPValue)) {
        out.fisherP = normalizeZero(Math.max(0, Math.min(1, vec.yShiftPValue)));
      }
      out.tone = toneForArrow(vec);
      return Object.freeze(out) as unknown as LineageStoryboardArrow;
    });

    const fromRange = SLICE_YEAR_RANGES[fromSliceKey] ?? fromSliceKey;
    const toRange = SLICE_YEAR_RANGES[toSliceKey] ?? toSliceKey;
    const fr = Object.create(null) as Record<string, unknown>;
    fr.fromSlice = tr.fromSlice;
    fr.toSlice = tr.toSlice;
    fr.yearRangeLabel = `${fromRange} -> ${toRange}`.slice(0, GENUI_AST_LIMITS.maxLabelChars);
    fr.caption = makeFrameCaption(tr, arrows);
    fr.arrows = Object.freeze(arrows);
    frames.push(Object.freeze(fr) as unknown as LineageStoryboardFrame);
  }

  const regionDisplay = region.toLowerCase() === 'sub_saharan_africa' ? 'Africa' : region;
  const node = Object.create(null) as Record<string, unknown>;
  node.id = options.id ?? 'lineage_storyboard';
  node.type = 'LineageStoryboard';
  node.title = (options.title ?? `M26 Lineage Storyboard (${regionDisplay})`).slice(0, GENUI_AST_LIMITS.maxTitleChars);
  node.span = 2;
  node.sourceKind = 'v2_prehistoric';
  node.region = region.slice(0, 64);
  node.frames = Object.freeze(frames);

  return deepFreeze(node as unknown as LineageStoryboardNode);
}
