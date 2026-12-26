/**
 * Fail-closed zero-dependency `.ohge` v1 binary shard decoder (`./ohge-decode`).
 * Pure ES2022 TypeScript: zero Node/DOM/network globals, synchronous CRC-32 + SHA-256 verification.
 */

import { decodeDeltaZigZagVectors } from './deltaZigZagCodec.js';
import { decodeBase64ToBytes, decodeUtf8Bytes, inflateRaw } from './inflateRaw.js';
import { COMMERCIAL_SAFE_SPDX_ALLOWLIST, type CommercialSafeSpdxId } from './licenseMeta.js';
import {
  bytesToHex,
  constantTimeEqual32,
  crc32Bytes,
  hexToBytes32,
  sha256BytesSync,
  verifyOhgeFileSha256,
  verifyOhgeFileSha256Sync,
} from './ohgeCrypto.js';
import {
  decodeOhgeV2Shard,
  parseOhgeV2Header,
  type OhgeV2SharedDictionary,
} from './ohgeV2.js';
import type { MapEpoch, RegionalWorldScopeId, WorldScopeId } from './types.js';

export {
  bytesToHex,
  constantTimeEqual32,
  crc32Bytes,
  hexToBytes32,
  sha256BytesSync,
  verifyOhgeFileSha256,
  verifyOhgeFileSha256Sync,
};

export type ExtendedMapEpoch = MapEpoch | 'prehistoric' | 'early_modern';
export type OhgeBasisKind = 'metadata_only' | 'official_g25_25d' | 'open_pane_16d' | 'open_pane_25d';
export type OhgeEpochOrMulti = ExtendedMapEpoch | 'multi_epoch';

/** ASCII "OHGE" little-endian uint32 magic. */
export const OHGE_MAGIC = 0x4547484f as const;
export const OHGE_FORMAT_VERSION = 1 as const;
export const OHGE_HEADER_BYTES = 64 as const;
export const OHGE_INNER_DIR_BYTES = 16 as const;
/** ASCII "G25\x02" (Track A) and "PAN\x01" (Track B) section magics. */
export const OHGE_TRACK_A_SECTION_MAGIC = 0x02353247 as const;
export const OHGE_TRACK_B_SECTION_MAGIC = 0x014e4150 as const;

export const OHGE_FLAG_TRACK_B_OPEN_BASIS = 1 as const;
export const OHGE_FLAG_GRANULARITY_INDIVIDUAL = 2 as const;
export const OHGE_FLAG_HAS_VECTOR_PLANE = 4 as const;
export const OHGE_FLAG_HAS_SPARSE_VECTOR_MASK = 8 as const;
export const OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG = 16 as const;
export const OHGE_FLAG_DATES_NORMALIZED_V1 = 32 as const;
export const OHGE_RESERVED_FLAGS_MASK = 65472 as const;

export const MAX_OHGE_INFLATED_BYTES = 4 * 1024 * 1024;
export const MAX_OHGE_POOLED_INFLATED_BYTES = 2 * 1024 * 1024;
export const MAX_OHGE_ROW_COUNT = 100_000 as const;
export const MAX_OHGE_VECTOR_DIMS = 64 as const;
export const OHGE_PANE_MAX_ABS_COORD = 3.2767 as const;
export const OHGE_TRACK_A_MAX_ABS_COORD = 0.8 as const;
export const OHGE_MAX_YEAR_CE = 2026 as const;
export const OHGE_MIN_YEAR_CE = -500_000 as const;

export const OHGE_G25_SOURCE_ENUM = Object.freeze([
  'Official_Calibrated_25D',
  'Ajeje_Official_Calibrated',
  'Akbari2026_Published_Official',
  'Moriopoulos_2026_NoSims',
] as const);
export type OhgeG25Source = (typeof OHGE_G25_SOURCE_ENUM)[number];

export const OHGE_TINY_ISLAND_ALLOWLIST: readonly string[] = Object.freeze([
  'Futuna',
  'Liang Island',
  "Moore's Island",
  'Tanna',
  'Makira',
  'Aniwa',
]);

const G25_SOURCE_SET: ReadonlySet<string> = new Set<string>(OHGE_G25_SOURCE_ENUM);
export const EMBARGOED_DOI_SET: ReadonlySet<string> = Object.freeze(new Set<string>(['10.1038/s41586-026-10358-1', '10.64898/2026.08.03.742615']));
export const EMBARGOED_DOI_SHA256_SET: ReadonlySet<string> = Object.freeze(
  new Set<string>([
    '5e274587453001783c8a186921c541f5670d0287c1cd9a0dd54f0106224a4451',
    '98b43ccc834cca4cd1ee8ec2a41a2009cb8d760ba1b5eaa6aef831106528f45d',
  ]),
);
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set<string>(['__proto__', 'constructor', 'prototype']);
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const UINT_RE = /^\d+$/;
const INT_RE = /^-?\d+$/;
const HAPLO_PLACEHOLDER_RE =
  /^(?:n\/?a(?:\s*\(.*\))?|na|none|unknown|female|male|not\s+determined|not\s+enough\s+data|no[_\s-]*data|low\.?cov|\.\.+|-+|\?+)$|\.\.$/i;
const M60_GUARD_RE = new RegExp(
  [
    '(?:sub[-\\s_]?s', 'ah|SSA-Mix',
    'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
    '|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic',
    '|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?',
    '|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*',
    '|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*',
    '|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*',
    '|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*',
    '|lap', 'pish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])',
    '|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])',
    '|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?',
    '|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man)',
  ].join(''),
  'i',
);

const BASIS_BY_CODE: Readonly<Record<number, OhgeBasisKind>> = Object.freeze({
  0: 'metadata_only',
  1: 'official_g25_25d',
  2: 'open_pane_16d',
  3: 'open_pane_25d',
});
const EPOCH_BY_CODE: Readonly<Record<number, OhgeEpochOrMulti>> = Object.freeze({
  0: 'prehistoric',
  1: 'copper_bronze',
  2: 'iron_age',
  3: 'migration',
  4: 'medieval',
  5: 'early_modern',
  6: 'modern',
  255: 'multi_epoch',
});
const SCOPE_BY_CODE: Readonly<Record<number, WorldScopeId>> = Object.freeze({
  0: 'europe',
  1: 'mena',
  2: 'south_asia',
  3: 'east_asia',
  4: 'southeast_asia',
  5: 'sub_saharan_africa',
  6: 'americas',
  255: 'global',
});

export interface OhgeHeader {
  readonly formatVersion: 1 | 2;
  readonly headerFlags: number;
  readonly track: 'track_a' | 'track_b';
  readonly granularity: 'pooled' | 'individuals';
  readonly basisCode: 0 | 1 | 2 | 3;
  readonly basisKind: OhgeBasisKind;
  readonly epochCode: number;
  readonly epoch: OhgeEpochOrMulti;
  readonly scopeCode: number;
  readonly worldScope: WorldScopeId;
  readonly vectorDims: number;
  readonly vectorScale: number;
  readonly rowCount: number;
  readonly inflatedByteLength: number;
  readonly compressedByteLength: number;
  readonly crc32Compressed: number;
  readonly sha256InflatedHex: string;
}

export interface OhgePaneBasisMeta {
  readonly paneScaleMode: 'unit_sum_rms_normalized';
  readonly paneBasisSha256: string;
  readonly paneReferencePanelId: string;
  readonly paneSampleCount: number;
}

export interface OhgePooledRow {
  readonly id: string;
  readonly display: string;
  readonly epoch: OhgeEpochOrMulti;
  readonly worldScope: RegionalWorldScopeId | 'global';
  readonly country: string;
  readonly site: string;
  readonly groupId: string;
  readonly lat: number;
  readonly lon: number;
  readonly n: number;
  readonly effectiveN: number;
  readonly dateMeanCe: number;
  readonly cal14cMinCe: number;
  readonly cal14cMaxCe: number;
  readonly isOutlier: boolean;
  readonly excludeFromKde: boolean;
  readonly isMinorityDiasporaEnclave: boolean;
  readonly primaryDoi: string;
  readonly dois: readonly string[];
  readonly spdx: CommercialSafeSpdxId;
  readonly ySubcladeShares?: Readonly<Record<string, number>>;
  readonly mtSubcladeShares?: Readonly<Record<string, number>>;
  readonly m26Horizon: string | null;
  readonly m68Subgroup: string | null;
  readonly coords: readonly number[] | null;
}

export interface OhgeIndividualRow {
  readonly id: string;
  readonly masterId: string;
  readonly geneticId: string;
  readonly display: string;
  readonly epoch: OhgeEpochOrMulti;
  readonly worldScope: RegionalWorldScopeId | 'global';
  readonly country: string;
  readonly site: string;
  readonly groupId: string;
  readonly lat: number;
  readonly lon: number;
  readonly n: 1;
  readonly dateMeanCe: number;
  readonly cal14cMinCe: number;
  readonly cal14cMaxCe: number;
  readonly boundaryUncertainty: boolean;
  readonly tier: 'tier1_100k' | 'tier2_30k_99k';
  readonly snpCount1240k: number;
  readonly qualityWeight: number;
  readonly kinshipClusterId: string | null;
  readonly kinshipWeight: number;
  readonly isOutlier: boolean;
  readonly excludeFromKde: boolean;
  readonly isMinorityDiasporaEnclave: boolean;
  readonly outlierReasons: readonly string[];
  readonly yHaplogroup: string | null;
  readonly mtHaplogroup: string | null;
  readonly doi: string;
  readonly spdx: CommercialSafeSpdxId;
  readonly sourceArchive: string;
  readonly m26Horizon: string | null;
  readonly m68Subgroup: string | null;
  readonly g25Source?: OhgeG25Source;
  readonly g25Label?: string;
  readonly enaAccession?: string | null;
  readonly hasCalibratedOfficial25D?: boolean;
  readonly hasOfficialG25?: boolean;
  readonly coords: readonly number[] | null;
}

export interface DecodeOhgeOptions {
  readonly maxOutputLength?: number;
  readonly expectedFileSha256?: string;
  readonly sharedDict?: OhgeV2SharedDictionary | null;
}

export interface DecodedOhgeShard {
  readonly header: OhgeHeader;
  readonly paneMeta: OhgePaneBasisMeta | null;
  readonly pooledRows: readonly OhgePooledRow[];
  readonly individualRows: readonly OhgeIndividualRow[];
  readonly uniqueDois: readonly string[];
}

function readU16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}
function readU32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function parseUInt(tok: string, label: string): number {
  if (!UINT_RE.test(tok)) throw new RangeError(`Invalid unsigned integer "${tok}" for ${label}`);
  const v = Number(tok);
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`Invalid unsigned integer "${tok}" for ${label}`);
  return v === 0 ? 0 : v;
}
function parseIntStrict(tok: string, label: string): number {
  if (!INT_RE.test(tok)) throw new RangeError(`Invalid integer "${tok}" for ${label}`);
  const v = Number(tok);
  if (!Number.isSafeInteger(v)) throw new RangeError(`Invalid integer "${tok}" for ${label}`);
  return v === 0 ? 0 : v;
}
function pickIdx<T>(tok: string, tbl: readonly T[], label: string): T {
  const idx = parseUInt(tok, label);
  if (idx >= tbl.length) throw new RangeError(`Out-of-bounds index ${idx} for table ${label} (len=${tbl.length})`);
  return tbl[idx];
}

/** Check whether a haplogroup token is an uncalled placeholder (`H6-A-09`, `H6-A-13`). */
export function isHaplogroupPlaceholder(token: string): boolean {
  const t = token.trim();
  return t.length === 0 || HAPLO_PLACEHOLDER_RE.test(t);
}

/** Fail-closed date sanity and opposite-sign radiocarbon guard (`H6-A-04`, `H19-B-10`). */
export function validateOhgeRowDates(dateMeanCe: number, cal14cMinCe: number, cal14cMaxCe: number): void {
  if (!Number.isInteger(dateMeanCe) || !Number.isInteger(cal14cMinCe) || !Number.isInteger(cal14cMaxCe)) {
    throw new RangeError('Non-integer radiocarbon date fields');
  }
  if (
    (dateMeanCe > 0 && cal14cMinCe < 0 && cal14cMaxCe < 0) ||
    (dateMeanCe < 0 && cal14cMinCe > 0 && cal14cMaxCe > 0)
  ) {
    throw new RangeError(
      `Fail-closed H6-A-04: opposite-sign dateMeanCe=${dateMeanCe} vs cal14c=[${cal14cMinCe},${cal14cMaxCe}]`,
    );
  }
  if (cal14cMinCe < OHGE_MIN_YEAR_CE) {
    throw new RangeError(`Out-of-range cal14cMinCe=${cal14cMinCe} (< ${OHGE_MIN_YEAR_CE})`);
  }
  if (cal14cMinCe > cal14cMaxCe) {
    throw new RangeError(`Inverted radiocarbon interval [${cal14cMinCe}, ${cal14cMaxCe}]`);
  }
  if (dateMeanCe < cal14cMinCe || dateMeanCe > cal14cMaxCe || cal14cMaxCe > OHGE_MAX_YEAR_CE) {
    throw new RangeError(`Out-of-range dateMeanCe=${dateMeanCe} for [${cal14cMinCe}, ${cal14cMaxCe}]`);
  }
}

function assertNoProtoKeys(val: unknown): void {
  if (typeof val !== 'object' || val === null) return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertNoProtoKeys(val[i]);
    return;
  }
  const names = Object.getOwnPropertyNames(val);
  for (let i = 0; i < names.length; i++) {
    const k = names[i];
    if (FORBIDDEN_KEYS.has(k)) {
      throw new RangeError(`Prototype pollution key forbidden: ${k}`);
    }
    assertNoProtoKeys((val as Record<string, unknown>)[k]);
  }
}

function assertStringTable(arr: unknown, label: string, checkM60 = false): readonly string[] {
  if (!Array.isArray(arr)) throw new RangeError(`Missing string table "${label}"`);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v !== 'string' || v.length === 0) {
      throw new RangeError(`Invalid string entry in table "${label}" at index ${i}`);
    }
    if (FORBIDDEN_KEYS.has(v)) throw new RangeError(`Prototype pollution key forbidden: ${v}`);
    if (checkM60 && M60_GUARD_RE.test(v)) throw new RangeError(`M60 banned term in table "${label}": ${v}`);
  }
  return arr as readonly string[];
}

function assertShareTable(arr: unknown, label: string): readonly Readonly<Record<string, number>>[] {
  if (arr === undefined) return [];
  if (!Array.isArray(arr)) throw new RangeError(`Invalid share table "${label}"`);
  const out: Readonly<Record<string, number>>[] = new Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const raw = arr[i];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new RangeError(`Invalid share object in "${label}" at index ${i}`);
    }
    const clean = Object.create(null) as Record<string, number>;
    const keys = Object.getOwnPropertyNames(raw);
    if (keys.length === 0) throw new RangeError(`Empty share object in "${label}" at index ${i}`);
    let sum = 0;
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (FORBIDDEN_KEYS.has(key)) throw new RangeError(`Prototype pollution key forbidden: ${key}`);
      if (isHaplogroupPlaceholder(key)) throw new RangeError(`Placeholder haplogroup in pool: ${key}`);
      const val = (raw as Record<string, unknown>)[key];
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1.0001) {
        throw new RangeError(`Invalid share frequency in "${label}" at index ${i}`);
      }
      clean[key] = val;
      sum += val;
    }
    if (sum <= 0 || sum > 1.005) throw new RangeError(`Out-of-range frequency sum ${sum} in "${label}"`);
    out[i] = clean;
  }
  return out;
}

function expandDisplaySpec(spec: string, country: string, site: string, groupId: string, n: number): string {
  const nSfx = n > 1 ? ` (n=${n})` : '';
  if (spec === '') return `${country} ${site} ${groupId}${nSfx}`;
  if (spec === '~P') return `${country} ${site} (${groupId})${nSfx}`;
  if (spec === '~C') return `${country} ${groupId}`;
  if (spec.startsWith('~~')) return spec.slice(1);
  return spec;
}

function popcount8(v: number): number {
  let x = v & 255;
  let c = 0;
  while (x !== 0) {
    x &= x - 1;
    c++;
  }
  return c;
}

/** Parse and validate the 64-byte uncompressed `.ohge` v1 or v2 outer header fail-closed. */
export function parseOhgeHeader(fileBytes: Uint8Array, maxOutputLength?: number): OhgeHeader {
  if (!(fileBytes instanceof Uint8Array) || fileBytes.length < OHGE_HEADER_BYTES) {
    const got = fileBytes instanceof Uint8Array ? fileBytes.length : 0;
    throw new RangeError(`Truncated .ohge header (${got} < ${OHGE_HEADER_BYTES})`);
  }
  const magic = readU32(fileBytes, 0);
  if (magic !== OHGE_MAGIC) {
    throw new RangeError(`Invalid .ohge magic: 0x${magic.toString(16)}`);
  }
  const formatVersion = readU16(fileBytes, 4);
  if (formatVersion === 2) {
    return parseOhgeV2Header(fileBytes, maxOutputLength);
  }
  if (formatVersion !== OHGE_FORMAT_VERSION) {
    throw new RangeError(`Unsupported .ohge formatVersion: ${formatVersion}`);
  }
  const headerFlags = readU16(fileBytes, 6);
  if ((headerFlags & OHGE_RESERVED_FLAGS_MASK) !== 0) {
    throw new RangeError(`Reserved header flags set: 0x${headerFlags.toString(16)}`);
  }
  const basisCode = fileBytes[8];
  const epochCode = fileBytes[9];
  const scopeCode = fileBytes[10];
  const vectorDims = fileBytes[11];
  const vectorScale = readU32(fileBytes, 12);
  const rowCount = readU32(fileBytes, 16);
  const inflatedByteLength = readU32(fileBytes, 20);
  const compressedByteLength = readU32(fileBytes, 24);
  const crc32Compressed = readU32(fileBytes, 28);

  if (!Object.hasOwn(BASIS_BY_CODE, basisCode)) throw new RangeError(`Invalid basisCode: ${basisCode}`);
  if (!Object.hasOwn(EPOCH_BY_CODE, epochCode)) throw new RangeError(`Invalid epochCode: ${epochCode}`);
  if (!Object.hasOwn(SCOPE_BY_CODE, scopeCode)) throw new RangeError(`Invalid scopeCode: ${scopeCode}`);
  if (vectorDims > MAX_OHGE_VECTOR_DIMS) throw new RangeError(`vectorDims ${vectorDims} exceeds ${MAX_OHGE_VECTOR_DIMS}`);

  const isTrackB = (headerFlags & OHGE_FLAG_TRACK_B_OPEN_BASIS) !== 0;
  const isIndividual = (headerFlags & OHGE_FLAG_GRANULARITY_INDIVIDUAL) !== 0;
  const hasVec = (headerFlags & OHGE_FLAG_HAS_VECTOR_PLANE) !== 0;
  const hasSparse = (headerFlags & OHGE_FLAG_HAS_SPARSE_VECTOR_MASK) !== 0;
  const hasZigZag = (headerFlags & OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG) !== 0;

  if (!hasVec || vectorDims === 0) {
    if (hasVec || vectorDims !== 0 || vectorScale !== 0 || hasSparse || hasZigZag) {
      throw new RangeError(
        'H6-A-09: FLAG_HAS_SPARSE_VECTOR_MASK / FLAG_AXIS_TRANSPOSED_ZIGZAG / non-zero scale forbidden when vectorDims === 0',
      );
    }
    if (basisCode !== 0) throw new RangeError(`basisCode ${basisCode} requires FLAG_HAS_VECTOR_PLANE`);
  } else {
    if (!hasZigZag) throw new RangeError('FLAG_AXIS_TRANSPOSED_ZIGZAG required when FLAG_HAS_VECTOR_PLANE is set');
    if (vectorScale !== 10_000 && vectorScale !== 40_000) {
      throw new RangeError(`Unsupported vectorScale: ${vectorScale}`);
    }
    if (basisCode === 0) throw new RangeError('basisCode 0 forbidden when FLAG_HAS_VECTOR_PLANE is set');
    if ((basisCode === 1 || basisCode === 3) && vectorDims !== 25) {
      throw new RangeError(`basisCode ${basisCode} requires vectorDims=25 (got ${vectorDims})`);
    }
    if (basisCode === 2 && vectorDims !== 16) {
      throw new RangeError(`basisCode 2 requires vectorDims=16 (got ${vectorDims})`);
    }
    if (!isTrackB && basisCode !== 1) throw new RangeError(`Track A requires basisCode=1 (got ${basisCode})`);
    if (isTrackB && basisCode === 1) throw new RangeError('Track B forbids official_g25_25d basisCode=1');
  }

  if (rowCount > MAX_OHGE_ROW_COUNT) throw new RangeError(`rowCount ${rowCount} exceeds ${MAX_OHGE_ROW_COUNT}`);
  const tierCap = isIndividual ? MAX_OHGE_INFLATED_BYTES : MAX_OHGE_POOLED_INFLATED_BYTES;
  if (maxOutputLength !== undefined) {
    if (!Number.isInteger(maxOutputLength) || maxOutputLength < 0 || maxOutputLength > MAX_OHGE_INFLATED_BYTES) {
      throw new RangeError(`Invalid maxOutputLength: ${String(maxOutputLength)}`);
    }
  }
  const effectiveCap = maxOutputLength !== undefined ? Math.min(maxOutputLength, tierCap) : tierCap;
  if (inflatedByteLength < OHGE_INNER_DIR_BYTES) {
    throw new RangeError(`inflatedByteLength ${inflatedByteLength} below inner header size ${OHGE_INNER_DIR_BYTES}`);
  }
  if (inflatedByteLength > effectiveCap) {
    throw new RangeError(`inflatedByteLength ${inflatedByteLength} exceeds cap ${effectiveCap}`);
  }
  const actualCompLen = fileBytes.length - OHGE_HEADER_BYTES;
  if (compressedByteLength !== actualCompLen) {
    throw new RangeError(`Compressed length mismatch: header=${compressedByteLength}, actual=${actualCompLen}`);
  }

  return {
    formatVersion: 1,
    headerFlags,
    track: isTrackB ? 'track_b' : 'track_a',
    granularity: isIndividual ? 'individuals' : 'pooled',
    basisCode: basisCode as 0 | 1 | 2 | 3,
    basisKind: BASIS_BY_CODE[basisCode],
    epochCode,
    epoch: EPOCH_BY_CODE[epochCode],
    scopeCode,
    worldScope: SCOPE_BY_CODE[scopeCode],
    vectorDims,
    vectorScale,
    rowCount,
    inflatedByteLength,
    compressedByteLength,
    crc32Compressed,
    sha256InflatedHex: bytesToHex(fileBytes.subarray(32, 64)),
  };
}

/** Verify multiple Open-Basis PANE shards share one identical `paneBasisSha256` (`H6-A-10`). */
export function assertMatchingPaneBasis(shards: readonly DecodedOhgeShard[]): string | null {
  let basisHash: string | null = null;
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    if (s.header.basisCode === 2 || s.header.basisCode === 3) {
      if (!s.paneMeta) throw new RangeError('Missing paneMeta on Open-Basis PANE shard');
      if (basisHash === null) basisHash = s.paneMeta.paneBasisSha256;
      else if (basisHash !== s.paneMeta.paneBasisSha256) {
        throw new RangeError(`paneBasisSha256 mismatch across PANE shards: ${basisHash} vs ${s.paneMeta.paneBasisSha256}`);
      }
    }
  }
  return basisHash;
}

/** Synchronously decode and verify an `.ohge` v1 or v2 binary shard across all 7 fail-closed security layers. */
export function decodeOhgeShard(fileBytes: Uint8Array, options: DecodeOhgeOptions = {}): DecodedOhgeShard {
  if (
    fileBytes instanceof Uint8Array &&
    fileBytes.length >= OHGE_HEADER_BYTES &&
    readU32(fileBytes, 0) === OHGE_MAGIC &&
    readU16(fileBytes, 4) === 2
  ) {
    return decodeOhgeV2Shard(fileBytes, options);
  }
  const header = parseOhgeHeader(fileBytes, options.maxOutputLength);
  if (options.expectedFileSha256 !== undefined) {
    if (!verifyOhgeFileSha256Sync(fileBytes, options.expectedFileSha256)) {
      throw new RangeError('SHA-256 file integrity mismatch');
    }
  }

  // Layer 3: Pre-inflate IEEE 802.3 CRC-32 check
  const actualCrc = crc32Bytes(fileBytes, OHGE_HEADER_BYTES, header.compressedByteLength);
  if (actualCrc !== header.crc32Compressed) {
    throw new RangeError(
      `CRC-32 mismatch: expected 0x${header.crc32Compressed.toString(16)}, got 0x${actualCrc.toString(16)}`,
    );
  }

  // Layer 4: Bounded raw-DEFLATE decompression
  const inflated = inflateRaw(fileBytes.subarray(OHGE_HEADER_BYTES), header.inflatedByteLength);
  if (inflated.length !== header.inflatedByteLength) {
    throw new RangeError(
      `DEFLATE stream length ${inflated.length} does not match declared inflatedByteLength ${header.inflatedByteLength}`,
    );
  }

  // Layer 5: Mandatory synchronous pure-TS SHA-256 check on inflated inner frame
  const expectedInflatedHash = fileBytes.subarray(32, 64);
  if (!constantTimeEqual32(sha256BytesSync(inflated), expectedInflatedHash)) {
    throw new RangeError('SHA-256 inflated integrity mismatch');
  }

  // Layer 6: Inner section directory & sparse bitmap padding/bounds check
  const sectionMagic = readU32(inflated, 0);
  const expectedMagic = header.track === 'track_b' ? OHGE_TRACK_B_SECTION_MAGIC : OHGE_TRACK_A_SECTION_MAGIC;
  if (sectionMagic !== expectedMagic) {
    throw new RangeError(`Inner section magic mismatch: 0x${sectionMagic.toString(16)}`);
  }
  const tablesLen = readU32(inflated, 4);
  const tsvLen = readU32(inflated, 8);
  const vecLen = readU32(inflated, 12);
  if (OHGE_INNER_DIR_BYTES + tablesLen + tsvLen + vecLen !== header.inflatedByteLength) {
    throw new RangeError('Inner section lengths do not sum to inflatedByteLength');
  }

  const hasVec = (header.headerFlags & OHGE_FLAG_HAS_VECTOR_PLANE) !== 0;
  const hasSparse = (header.headerFlags & OHGE_FLAG_HAS_SPARSE_VECTOR_MASK) !== 0;
  const vecOff = OHGE_INNER_DIR_BYTES + tablesLen + tsvLen;
  let rowVecs: (readonly number[] | null)[] = new Array(header.rowCount).fill(null);

  if (!hasVec) {
    if (vecLen !== 0) throw new RangeError(`Non-zero vectorSectionByteLen ${vecLen} when vectorDims === 0`);
  } else {
    const coordCap = header.basisCode === 1 ? OHGE_TRACK_A_MAX_ABS_COORD + 1e-9 : OHGE_PANE_MAX_ABS_COORD + 1e-9;
    let decodedVecs: number[][];
    let mask: Uint8Array | null = null;
    if (hasSparse) {
      const maskBytes = Math.ceil(header.rowCount / 8);
      if (vecLen < maskBytes) throw new RangeError('Truncated sparse vector bitmap');
      mask = inflated.subarray(vecOff, vecOff + maskBytes);
      const remBits = header.rowCount % 8;
      if (remBits > 0 && (mask[maskBytes - 1] >>> remBits) !== 0) {
        throw new RangeError(`H6-A-09: non-zero trailing padding bits in sparse vector bitmap (rowCount=${header.rowCount})`);
      }
      let mCount = 0;
      for (let i = 0; i < maskBytes; i++) mCount += popcount8(mask[i]);
      if (mCount > header.rowCount) throw new RangeError(`Sparse bitmap popcount ${mCount} > rowCount ${header.rowCount}`);
      const expectedVecBytes = maskBytes + mCount * header.vectorDims * 2;
      if (vecLen !== expectedVecBytes) {
        throw new RangeError(`Sparse vector section length ${vecLen} != expected ${expectedVecBytes}`);
      }
      decodedVecs = decodeDeltaZigZagVectors(inflated, vecOff + maskBytes, mCount, header.vectorDims, header.vectorScale);
    } else {
      const expectedVecBytes = header.rowCount * header.vectorDims * 2;
      if (vecLen !== expectedVecBytes) {
        throw new RangeError(`Dense vector section length ${vecLen} != expected ${expectedVecBytes}`);
      }
      decodedVecs = decodeDeltaZigZagVectors(inflated, vecOff, header.rowCount, header.vectorDims, header.vectorScale);
    }
    for (let i = 0; i < decodedVecs.length; i++) {
      const v = decodedVecs[i];
      for (let k = 0; k < v.length; k++) {
        if (!Number.isFinite(v[k]) || Math.abs(v[k]) > coordCap) {
          throw new RangeError(`Vector coord out of range: ${v[k]} (max ${coordCap})`);
        }
      }
    }
    if (mask) {
      let vi = 0;
      for (let i = 0; i < header.rowCount; i++) {
        rowVecs[i] = ((mask[i >>> 3] >>> (i & 7)) & 1) !== 0 ? decodedVecs[vi++] : null;
      }
    } else {
      rowVecs = decodedVecs;
    }
  }

  // Layer 7: Dictionary JSON & semantic row validation
  const tablesStr = decodeUtf8Bytes(inflated.subarray(OHGE_INNER_DIR_BYTES, OHGE_INNER_DIR_BYTES + tablesLen));
  let parsedTables: unknown;
  try {
    parsedTables = JSON.parse(tablesStr);
  } catch {
    throw new RangeError('Invalid .ohge dictionary tables JSON');
  }
  if (typeof parsedTables !== 'object' || parsedTables === null || Array.isArray(parsedTables)) {
    throw new RangeError('Dictionary tables must be a JSON object');
  }
  assertNoProtoKeys(parsedTables);
  const tbl = parsedTables as Record<string, unknown>;

  const tSite = assertStringTable(tbl.s, 's', true);
  const tCountry = assertStringTable(tbl.c, 'c', true);
  const tGroup = assertStringTable(tbl.g, 'g', true);
  const tDoi = assertStringTable(tbl.d, 'd', false);
  for (let i = 0; i < tDoi.length; i++) {
    if (!VALID_DOI_RE.test(tDoi[i])) throw new RangeError(`Malformed DOI "${tDoi[i]}"`);
    if (EMBARGOED_DOI_SET.has(tDoi[i].toLowerCase())) throw new RangeError(`Embargoed DOI forbidden: ${tDoi[i]}`);
  }
  const tSpdx = assertStringTable(tbl.l, 'l', false);
  for (let i = 0; i < tSpdx.length; i++) {
    if (!COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(tSpdx[i])) {
      throw new RangeError(`Forbidden SPDX identifier: ${tSpdx[i]}`);
    }
  }
  const tHz = tbl.hz !== undefined ? assertStringTable(tbl.hz, 'hz', false) : [];
  const tM68 = tbl.m68 !== undefined ? assertStringTable(tbl.m68, 'm68', true) : [];

  let paneMeta: OhgePaneBasisMeta | null = null;
  if (header.basisCode === 2 || header.basisCode === 3) {
    const rawMeta = tbl.meta;
    if (typeof rawMeta !== 'object' || rawMeta === null || Array.isArray(rawMeta)) {
      throw new RangeError('Missing required tables.meta for Open-Basis PANE shard');
    }
    const m = rawMeta as Record<string, unknown>;
    if (
      m.paneScaleMode !== 'unit_sum_rms_normalized' ||
      typeof m.paneBasisSha256 !== 'string' ||
      !SHA256_HEX_RE.test(m.paneBasisSha256) ||
      typeof m.paneReferencePanelId !== 'string' ||
      m.paneReferencePanelId.length === 0 ||
      typeof m.paneSampleCount !== 'number' ||
      !Number.isInteger(m.paneSampleCount) ||
      m.paneSampleCount < 1
    ) {
      throw new RangeError('Invalid tables.meta fields on Open-Basis PANE shard');
    }
    paneMeta = {
      paneScaleMode: 'unit_sum_rms_normalized',
      paneBasisSha256: m.paneBasisSha256.toLowerCase(),
      paneReferencePanelId: m.paneReferencePanelId,
      paneSampleCount: m.paneSampleCount,
    };
  }

  const tsvStr = tsvLen > 0 ? decodeUtf8Bytes(inflated.subarray(OHGE_INNER_DIR_BYTES + tablesLen, vecOff)) : '';
  const trimmed = tsvStr.replace(/^[\r\n]+|[\r\n]+$/g, '');
  const lines = trimmed.length > 0 ? trimmed.split(/\r?\n/) : [];
  if (lines.length !== header.rowCount) {
    throw new RangeError(`TSV row count ${lines.length} does not match header rowCount ${header.rowCount}`);
  }

  if (header.granularity === 'pooled') {
    const tYs = assertShareTable(tbl.ys, 'ys');
    const tMts = assertShareTable(tbl.mts, 'mts');
    const pooledRows: OhgePooledRow[] = new Array(header.rowCount);
    const seenIds = new Set<string>();
    for (let i = 0; i < header.rowCount; i++) {
      const f = lines[i].split('\t');
      if (f.length !== 20) throw new RangeError(`Invalid pooled TSV column count (${f.length}) at row ${i}`);
      const id = f[0];
      if (!id || FORBIDDEN_KEYS.has(id)) throw new RangeError(`Invalid pooled row id at row ${i}`);
      if (M60_GUARD_RE.test(id)) throw new RangeError(`M60 banned term in row id: ${id}`);
      if (seenIds.has(id)) throw new RangeError(`Duplicate pooled row id "${id}" at row ${i}`);
      seenIds.add(id);
      const country = pickIdx(f[2], tCountry, 'c');
      const site = pickIdx(f[3], tSite, 's');
      const groupId = pickIdx(f[4], tGroup, 'g');
      const lat = parseIntStrict(f[5], 'lat1000') / 1000;
      const lon = parseIntStrict(f[6], 'lon1000') / 1000;
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) throw new RangeError(`Out-of-range coords at row ${i}`);
      const n = parseUInt(f[7], 'n');
      if (n < 1) throw new RangeError(`Invalid n=${n} at row ${i}`);
      const effectiveN = f[8].length === 0 ? n : parseUInt(f[8], 'effectiveN100') / 100;
      if (effectiveN <= 0 || effectiveN > n + 0.01) throw new RangeError(`Invalid effectiveN=${effectiveN} at row ${i}`);
      const dateMeanCe = parseIntStrict(f[9], 'dateMeanCe');
      const cal14cMinCe = f[10].length === 0 ? dateMeanCe : parseIntStrict(f[10], 'cal14cMinCe');
      const cal14cMaxCe = f[11].length === 0 ? dateMeanCe : parseIntStrict(f[11], 'cal14cMaxCe');
      validateOhgeRowDates(dateMeanCe, cal14cMinCe, cal14cMaxCe);
      const rFlags = parseUInt(f[12], 'rowFlags');
      if (rFlags > 7) throw new RangeError(`Out-of-range pooled rowFlags ${rFlags} at row ${i}`);
      const isOutlier = (rFlags & 1) !== 0;
      const excludeFromKde = (rFlags & 2) !== 0;
      const isMinorityDiasporaEnclave = (rFlags & 4) !== 0;
      if ((isOutlier || isMinorityDiasporaEnclave) && !excludeFromKde) {
        throw new RangeError(`Unquarantined outlier/diaspora row ${id}`);
      }
      const primaryDoi = pickIdx(f[13], tDoi, 'd');
      const dois: string[] = [primaryDoi];
      if (f[14].length > 0) {
        const extras = f[14].split(',');
        for (let j = 0; j < extras.length; j++) dois.push(pickIdx(extras[j], tDoi, 'd'));
      }
      const spdx = pickIdx(f[15], tSpdx, 'l') as CommercialSafeSpdxId;
      const yShares = f[16].length === 0 ? undefined : pickIdx(f[16], tYs, 'ys');
      const mtShares = f[17].length === 0 ? undefined : pickIdx(f[17], tMts, 'mts');
      const m26Horizon = f[18].length === 0 ? null : pickIdx(f[18], tHz, 'hz');
      const m68Subgroup = f[19].length === 0 ? null : pickIdx(f[19], tM68, 'm68');
      const display = expandDisplaySpec(f[1], country, site, groupId, n);
      if (M60_GUARD_RE.test(display)) throw new RangeError(`M60 banned term in display: ${display}`);
      pooledRows[i] = {
        id,
        display,
        epoch: header.epoch,
        worldScope: header.worldScope,
        country,
        site,
        groupId,
        lat,
        lon,
        n,
        effectiveN,
        dateMeanCe,
        cal14cMinCe,
        cal14cMaxCe,
        isOutlier,
        excludeFromKde,
        isMinorityDiasporaEnclave,
        primaryDoi,
        dois,
        spdx,
        ...(yShares ? { ySubcladeShares: yShares } : {}),
        ...(mtShares ? { mtSubcladeShares: mtShares } : {}),
        m26Horizon,
        m68Subgroup,
        coords: rowVecs[i],
      };
    }
    return freezeOhgeShard({ header, paneMeta, pooledRows, individualRows: [], uniqueDois: [...tDoi] });
  }

  // Individual granularity (27-col Track A, 26-col Track B)
  const tArchive = assertStringTable(tbl.a, 'a', false);
  const tY = tbl.y !== undefined ? assertStringTable(tbl.y, 'y', false) : [];
  const tMt = tbl.mt !== undefined ? assertStringTable(tbl.mt, 'mt', false) : [];
  for (let i = 0; i < tY.length; i++) {
    if (isHaplogroupPlaceholder(tY[i])) throw new RangeError(`Placeholder Y haplogroup: ${tY[i]}`);
  }
  for (let i = 0; i < tMt.length; i++) {
    if (isHaplogroupPlaceholder(tMt[i])) throw new RangeError(`Placeholder mt haplogroup: ${tMt[i]}`);
  }
  const tOutlierReason = tbl.or !== undefined ? assertStringTable(tbl.or, 'or', false) : [];
  const tKinCluster = tbl.kc !== undefined ? assertStringTable(tbl.kc, 'kc', false) : [];
  const tG25Src = header.track === 'track_a' ? assertStringTable(tbl.gs, 'gs', false) : [];
  for (let i = 0; i < tG25Src.length; i++) {
    if (!G25_SOURCE_SET.has(tG25Src[i])) throw new RangeError(`Unknown g25Source token: ${tG25Src[i]}`);
  }
  const tEna = tbl.e !== undefined ? assertStringTable(tbl.e, 'e', false) : [];
  const expectedCols = header.track === 'track_a' ? 27 : 26;
  const individualRows: OhgeIndividualRow[] = new Array(header.rowCount);
  const seenIndIds = new Set<string>();
  for (let i = 0; i < header.rowCount; i++) {
    const f = lines[i].split('\t');
    if (f.length !== expectedCols) throw new RangeError(`Invalid individual TSV column count (${f.length}) at row ${i}`);
    const id = f[0];
    const masterId = f[1];
    const geneticId = f[2] === '' ? masterId : f[2];
    if (!id || !masterId || FORBIDDEN_KEYS.has(id) || FORBIDDEN_KEYS.has(masterId) || FORBIDDEN_KEYS.has(geneticId)) {
      throw new RangeError(`Invalid id/masterId/geneticId at row ${i}`);
    }
    if (M60_GUARD_RE.test(id)) throw new RangeError(`M60 banned term in row id: ${id}`);
    if (seenIndIds.has(id)) throw new RangeError(`Duplicate individual row id "${id}" at row ${i}`);
    seenIndIds.add(id);
    const country = pickIdx(f[4], tCountry, 'c');
    const site = pickIdx(f[5], tSite, 's');
    const groupId = pickIdx(f[6], tGroup, 'g');
    const lat = parseIntStrict(f[7], 'lat1000') / 1000;
    const lon = parseIntStrict(f[8], 'lon1000') / 1000;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) throw new RangeError(`Out-of-range coords at row ${i}`);
    const dateMeanCe = parseIntStrict(f[9], 'dateMeanCe');
    const cal14cMinCe = f[10].length === 0 ? dateMeanCe : parseIntStrict(f[10], 'cal14cMinCe');
    const cal14cMaxCe = f[11].length === 0 ? dateMeanCe : parseIntStrict(f[11], 'cal14cMaxCe');
    validateOhgeRowDates(dateMeanCe, cal14cMinCe, cal14cMaxCe);
    const rFlags = parseUInt(f[12], 'rowFlags');
    if (rFlags > 127) throw new RangeError(`Out-of-range individual rowFlags ${rFlags} at row ${i}`);
    const isOutlier = (rFlags & 1) !== 0;
    const excludeFromKde = (rFlags & 2) !== 0;
    const isMinorityDiasporaEnclave = (rFlags & 4) !== 0;
    if ((isOutlier || isMinorityDiasporaEnclave) && !excludeFromKde) {
      throw new RangeError(`Unquarantined outlier/diaspora individual ${id}`);
    }
    const qualityWeight100 = parseUInt(f[14], 'qualityWeight100');
    if (qualityWeight100 < 1 || qualityWeight100 > 100) {
      throw new RangeError(`Out-of-range qualityWeight100 ${qualityWeight100} at row ${i}`);
    }
    const kinshipWeight100 = parseUInt(f[16], 'kinshipWeight100');
    if (kinshipWeight100 < 1 || kinshipWeight100 > 100) {
      throw new RangeError(`Out-of-range kinshipWeight100 ${kinshipWeight100} at row ${i}`);
    }
    const display = expandDisplaySpec(f[3], country, site, groupId, 1);
    if (M60_GUARD_RE.test(display)) throw new RangeError(`M60 banned term in display: ${display}`);
    const outlierReasons =
      f[17].length === 0 ? [] : f[17].split(',').map(tok => pickIdx(tok, tOutlierReason, 'or'));
    let trackAFields: { readonly g25Source: OhgeG25Source; readonly g25Label: string } | undefined;
    if (header.track === 'track_a') {
      const g25Label = f[26];
      if (!g25Label || FORBIDDEN_KEYS.has(g25Label) || M60_GUARD_RE.test(g25Label)) {
        throw new RangeError(`Invalid g25Label at row ${i}`);
      }
      trackAFields = { g25Source: pickIdx(f[25], tG25Src, 'gs') as OhgeG25Source, g25Label };
    }
    individualRows[i] = {
      id,
      masterId,
      geneticId,
      display,
      epoch: header.epoch,
      worldScope: header.worldScope,
      country,
      site,
      groupId,
      lat,
      lon,
      n: 1,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      boundaryUncertainty: (rFlags & 8) !== 0,
      tier: (rFlags & 64) !== 0 ? 'tier2_30k_99k' : 'tier1_100k',
      snpCount1240k: parseUInt(f[13], 'snpCount1240k'),
      qualityWeight: qualityWeight100 / 100,
      kinshipClusterId: f[15].length === 0 ? null : pickIdx(f[15], tKinCluster, 'kc'),
      kinshipWeight: kinshipWeight100 / 100,
      isOutlier,
      excludeFromKde,
      isMinorityDiasporaEnclave,
      outlierReasons,
      yHaplogroup: f[18].length === 0 ? null : pickIdx(f[18], tY, 'y'),
      mtHaplogroup: f[19].length === 0 ? null : pickIdx(f[19], tMt, 'mt'),
      doi: pickIdx(f[20], tDoi, 'd'),
      spdx: pickIdx(f[21], tSpdx, 'l') as CommercialSafeSpdxId,
      sourceArchive: pickIdx(f[22], tArchive, 'a'),
      m26Horizon: f[23].length === 0 ? null : pickIdx(f[23], tHz, 'hz'),
      m68Subgroup: f[24].length === 0 ? null : pickIdx(f[24], tM68, 'm68'),
      ...(trackAFields
        ? trackAFields
        : {
            enaAccession: f[25].length === 0 ? null : pickIdx(f[25], tEna, 'e'),
            hasCalibratedOfficial25D: (rFlags & 16) !== 0,
            hasOfficialG25: (rFlags & 32) !== 0,
          }),
      coords: rowVecs[i],
    };
  }
  return freezeOhgeShard({ header, paneMeta, pooledRows: [], individualRows, uniqueDois: [...tDoi] });
}

function freezeShareMap(m: Readonly<Record<string, number>> | undefined): Readonly<Record<string, number>> | undefined {
  if (!m) return undefined;
  return Object.isFrozen(m) ? m : Object.freeze(m);
}

function freezeOhgeShard(shard: DecodedOhgeShard): DecodedOhgeShard {
  Object.freeze(shard.header);
  if (shard.paneMeta) Object.freeze(shard.paneMeta);
  for (let i = 0; i < shard.pooledRows.length; i++) {
    const r = shard.pooledRows[i];
    Object.freeze(r.dois);
    if (r.coords) Object.freeze(r.coords);
    freezeShareMap(r.ySubcladeShares);
    freezeShareMap(r.mtSubcladeShares);
    Object.freeze(r);
  }
  for (let i = 0; i < shard.individualRows.length; i++) {
    const r = shard.individualRows[i];
    Object.freeze(r.outlierReasons);
    if (r.coords) Object.freeze(r.coords);
    Object.freeze(r);
  }
  Object.freeze(shard.pooledRows);
  Object.freeze(shard.individualRows);
  Object.freeze(shard.uniqueDois);
  return Object.freeze(shard);
}

/** Return a fresh deeply frozen defensive clone of a decoded `.ohge` shard (`H19-B-10`). */
export function cloneDecodedOhgeShard(shard: DecodedOhgeShard): DecodedOhgeShard {
  const header = Object.freeze({ ...shard.header });
  const paneMeta = shard.paneMeta ? Object.freeze({ ...shard.paneMeta }) : null;
  const pooledRows = Object.freeze(
    shard.pooledRows.map(r =>
      Object.freeze({
        ...r,
        dois: Object.freeze([...r.dois]),
        ...(r.ySubcladeShares ? { ySubcladeShares: Object.freeze({ ...r.ySubcladeShares }) } : {}),
        ...(r.mtSubcladeShares ? { mtSubcladeShares: Object.freeze({ ...r.mtSubcladeShares }) } : {}),
        coords: r.coords ? Object.freeze([...r.coords]) : null,
      }),
    ),
  );
  const individualRows = Object.freeze(
    shard.individualRows.map(r =>
      Object.freeze({
        ...r,
        outlierReasons: Object.freeze([...r.outlierReasons]),
        coords: r.coords ? Object.freeze([...r.coords]) : null,
      }),
    ),
  );
  const uniqueDois = Object.freeze([...shard.uniqueDois]);
  return Object.freeze({ header, paneMeta, pooledRows, individualRows, uniqueDois });
}

/** Decode a Base64-encoded `.ohge` v1 shard synchronously with full CRC-32 and SHA-256 verification. */
export function decodeOhgeShardBase64(b64: string, options: DecodeOhgeOptions = {}): DecodedOhgeShard {
  return decodeOhgeShard(decodeBase64ToBytes(b64), options);
}
