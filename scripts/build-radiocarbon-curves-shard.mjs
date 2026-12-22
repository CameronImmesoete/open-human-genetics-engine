#!/usr/bin/env node
/**
 * Build deterministic lazy RFC-1951 raw-DEFLATE shard `src/radiocarbonCurvesShard.ts`
 * from official CC-BY-4.0 IntCal20, Marine20, and SHCal20 Holocene (0..14,000 cal BP) curves.
 */

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const CURVE_URLS = {
  intcal20: 'https://intcal.org/curves/intcal20.14c',
  marine20: 'https://intcal.org/curves/marine20.14c',
  shcal20: 'https://intcal.org/curves/shcal20.14c',
};

function parse14c(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const parts = s.split(',').map(Number);
    if (parts.length >= 3 && Number.isFinite(parts[0]) && parts[0] >= 0 && parts[0] <= 14000) {
      rows.push([Math.round(parts[0]), Math.round(parts[1]), Math.round(parts[2])]);
    }
  }
  rows.sort((a, b) => a[0] - b[0]);
  return rows;
}

function encodeCurvesBinary(curves) {
  const bytes = [];
  const uv = v => {
    let x = v >>> 0;
    while (x >= 0x80) {
      bytes.push((x & 0x7f) | 0x80);
      x >>>= 7;
    }
    bytes.push(x);
  };
  const sv = v => uv(((v << 1) ^ (v >> 31)) >>> 0);
  // Magic "RC20" (0x30324352 LE) + version 1
  bytes.push(0x52, 0x43, 0x32, 0x30, 1);
  for (const key of ['intcal20', 'marine20', 'shcal20']) {
    const rows = curves[key];
    uv(rows.length);
    let pB = 0;
    let pC = 0;
    let pS = 0;
    for (const [b] of rows) {
      uv(b - pB);
      pB = b;
    }
    for (const [, c] of rows) {
      sv(c - pC);
      pC = c;
    }
    for (const [, , s] of rows) {
      sv(s - pS);
      pS = s;
    }
  }
  return Buffer.from(bytes);
}

const rawCurves = {};
for (const [key, url] of Object.entries(CURVE_URLS)) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch ${url}: HTTP ${resp.status}`);
  const text = await resp.text();
  const allRows = parse14c(text);
  // Keep every 10-year official knot (0..14,000 cal BP -> 1,401 knots per curve; exact official values)
  const decimated = allRows.filter(r => r[0] % 10 === 0);
  if (decimated[0][0] !== 0 || decimated[decimated.length - 1][0] !== 14000) {
    throw new Error(`Unexpected endpoints for ${key}: ${decimated[0]} .. ${decimated[decimated.length - 1]}`);
  }
  rawCurves[key] = decimated;
}

const bin = encodeCurvesBinary(rawCurves);
const z64 = deflateRawSync(bin, { level: 9 }).toString('base64');

const tsOut = `/**
 * Lazy RFC-1951 raw-DEFLATE Holocene (0..14,000 cal BP) calibration curve shard
 * for IntCal20 (10.1017/RDC.2020.41), Marine20 (10.1017/RDC.2020.68), and
 * SHCal20 (10.1017/RDC.2020.59), licensed CC-BY-4.0 (\`./radiocarbon-curves-shard\`, N22-GEN-08).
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

const CURVES_Z64 = '${z64}';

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
  if (n < 2 || n > 10_000) throw new RangeError(\`Invalid curve knot count \${n}\`);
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

/** Linearly interpolate a radiocarbon calibration curve at an exact \`calBp\` coordinate. */
export function interpolateCalibrationCurve(curve: RadiocarbonCurveTable, calBp: number): InterpolatedCurvePoint {
  if (!Number.isFinite(calBp)) throw new RangeError('calBp must be finite');
  const xs = curve.calBp;
  const n = xs.length;
  if (calBp < xs[0] || calBp > xs[n - 1]) {
    throw new RangeError(\`calBp \${calBp} outside curve bounds [\${xs[0]}, \${xs[n - 1]}]\`);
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
`;

const targetPath = path.join(REPO_ROOT, 'src', 'radiocarbonCurvesShard.ts');
writeFileSync(targetPath, tsOut, 'utf8');
console.log(`[build-radiocarbon-curves-shard] Wrote ${targetPath} (rawBin=${bin.length} B, z64=${z64.length} B, ts=${tsOut.length} B)`);
