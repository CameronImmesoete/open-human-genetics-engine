/**
 * Lazy RFC-1951 raw-DEFLATE Holocene (0..14,000 cal BP) calibration curve shard
 * for IntCal20 (10.1017/RDC.2020.41), Marine20 (10.1017/RDC.2020.68), and
 * SHCal20 (10.1017/RDC.2020.59), licensed CC-BY-4.0 (`./radiocarbon-curves-shard`, N22-GEN-08).
 *
 * Pure ES2022 TypeScript, zero runtime dependencies, 100% G25-free, 0 B eager root FLJS.
 */

import { inflateRawBase64 } from './inflateRaw.js';

export type RadiocarbonCurveId = 'intcal20' | 'marine20' | 'shcal20';

export interface RadiocarbonCurveTable {
  readonly id: RadiocarbonCurveId;
  readonly doi: string;
  readonly license: 'CC-BY-4.0';
  readonly minCalBp: number;
  readonly maxCalBp: number;
  readonly calBp: readonly number[];
  readonly c14Bp: readonly number[];
  readonly c14Sigma: readonly number[];
}

export interface RadiocarbonCurvesBundle {
  readonly intcal20: RadiocarbonCurveTable;
  readonly marine20: RadiocarbonCurveTable;
  readonly shcal20: RadiocarbonCurveTable;
}

export interface InterpolatedCurvePoint {
  readonly calBp: number;
  readonly c14Bp: number;
  readonly c14Sigma: number;
}

export const RADIOCARBON_CURVES_MAGIC = 0x30324352 as const;
export const RADIOCARBON_CURVES_MAX_INFLATED_BYTES = 32_768 as const;

const CURVES_Z64 = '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';

let cachedBundle: RadiocarbonCurvesBundle | null = null;

function readCurve(buf: Uint8Array, state: { pos: number }, id: RadiocarbonCurveId, doi: string): RadiocarbonCurveTable {
  const uv = (): number => {
    let r = 0;
    let sh = 0;
    for (let i = 0; i < 5; i++) {
      if (state.pos >= buf.length) throw new RangeError('Truncated radiocarbon curve shard');
      const b = buf[state.pos++];
      r += (b & 0x7f) * 2 ** sh;
      if ((b & 0x80) === 0) return r;
      sh += 7;
    }
    throw new RangeError('Malformed uvarint in radiocarbon curve shard');
  };
  const sv = (): number => {
    const z = uv();
    return (z >>> 1) ^ -(z & 1);
  };
  const n = uv();
  if (n < 2 || n > 10_000) throw new RangeError(`Invalid curve knot count ${n}`);
  const calBp = new Array<number>(n);
  const c14Bp = new Array<number>(n);
  const c14Sigma = new Array<number>(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += uv();
    calBp[i] = acc === 0 ? 0 : acc;
  }
  acc = 0;
  for (let i = 0; i < n; i++) {
    acc += sv();
    c14Bp[i] = acc === 0 ? 0 : acc;
  }
  acc = 0;
  for (let i = 0; i < n; i++) {
    acc += sv();
    c14Sigma[i] = acc === 0 ? 0 : acc;
  }
  return Object.freeze({
    id,
    doi,
    license: 'CC-BY-4.0' as const,
    minCalBp: calBp[0],
    maxCalBp: calBp[n - 1],
    calBp: Object.freeze(calBp),
    c14Bp: Object.freeze(c14Bp),
    c14Sigma: Object.freeze(c14Sigma),
  });
}

/** Lazily decode and memoize the official CC-BY-4.0 IntCal20, Marine20, and SHCal20 Holocene curves. */
export function loadRadiocarbonCurves(): RadiocarbonCurvesBundle {
  if (cachedBundle !== null) return cachedBundle;
  const buf = inflateRawBase64(CURVES_Z64, RADIOCARBON_CURVES_MAX_INFLATED_BYTES);
  if (buf.length < 16) throw new RangeError('Truncated radiocarbon curves shard');
  const magic = (buf[0] | (buf[1] << 8) | (buf[2] << 16) | (buf[3] << 24)) >>> 0;
  if (magic !== RADIOCARBON_CURVES_MAGIC || buf[4] !== 1) {
    throw new RangeError('Invalid radiocarbon curves shard header');
  }
  const state = { pos: 5 };
  const intcal20 = readCurve(buf, state, 'intcal20', '10.1017/RDC.2020.41');
  const marine20 = readCurve(buf, state, 'marine20', '10.1017/RDC.2020.68');
  const shcal20 = readCurve(buf, state, 'shcal20', '10.1017/RDC.2020.59');
  if (state.pos !== buf.length) throw new RangeError('Trailing bytes in radiocarbon curves shard');
  cachedBundle = Object.freeze({ intcal20, marine20, shcal20 });
  return cachedBundle;
}

/** Linearly interpolate a radiocarbon calibration curve at an exact `calBp` coordinate. */
export function interpolateCalibrationCurve(curve: RadiocarbonCurveTable, calBp: number): InterpolatedCurvePoint {
  if (!Number.isFinite(calBp)) throw new RangeError('calBp must be finite');
  const xs = curve.calBp;
  const n = xs.length;
  if (calBp < xs[0] || calBp > xs[n - 1]) {
    throw new RangeError(`calBp ${calBp} outside curve bounds [${xs[0]}, ${xs[n - 1]}]`);
  }
  let lo = 0;
  let hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (xs[mid] <= calBp) lo = mid;
    else hi = mid;
  }
  const span = xs[hi] - xs[lo];
  const frac = span > 0 ? (calBp - xs[lo]) / span : 0;
  const c14 = curve.c14Bp[lo] + frac * (curve.c14Bp[hi] - curve.c14Bp[lo]);
  const sig = curve.c14Sigma[lo] + frac * (curve.c14Sigma[hi] - curve.c14Sigma[lo]);
  return Object.freeze({
    calBp: calBp === 0 ? 0 : calBp,
    c14Bp: c14 === 0 ? 0 : c14,
    c14Sigma: sig === 0 ? 0 : sig,
  });
}
