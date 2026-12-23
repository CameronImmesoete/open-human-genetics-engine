import {
  G25_BYTES_PER_VECTOR,
  G25_INT16_SCALE,
  decodeDeltaZigZagVectors,
  decodeG25VectorsFromBase64,
} from './vectorCodec.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import { G25_DIMENSIONS } from './types.js';
import { normalizeYSubcladeShares } from './yCladeNormalizer.js';
import type {
  AncientCohort,
  G25Vector,
  MapEpoch,
  ModernParentGroup,
  ModernPopulation,
  ModernSubgroup,
  RegionalWorldScopeId,
} from './types.js';

/** Fixed-point coordinate multiplier (0.001 deg precision, ~111 m at the equator). */
export const SHARD_COORD_SCALE = 1000 as const;

/** Binary magic header `"G25\x01"` for raw-DEFLATE compressed shard payloads. */
export const SHARD_PAYLOAD_MAGIC = 0x01353247 as const;

const T_EPOCH: readonly Exclude<MapEpoch, 'modern'>[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
];

const T_PERIOD: readonly string[] = [
  'Copper / Bronze Age',
  'Iron Age',
  'Migration Period',
  'Medieval',
];

const SCOPE_SHORT_CODE: Readonly<Record<RegionalWorldScopeId, string>> = {
  europe: 'eu',
  mena: 'mn',
  south_asia: 'sa',
  east_asia: 'ea',
  southeast_asia: 'se',
  sub_saharan_africa: 'af',
  americas: 'am',
};

export interface ModernShardTsvPayload {
  readonly scope: RegionalWorldScopeId;
  readonly tPrefix: readonly string[];
  readonly tCountry: readonly string[];
  readonly tModParent: readonly ModernParentGroup[];
  readonly tModSub: readonly ModernSubgroup[];
  readonly tCit: readonly string[];
  readonly tYShare?: readonly Readonly<Record<string, number>>[];
  readonly tMtShare?: readonly Readonly<Record<string, number>>[];
  readonly vectorsB64: string;
  readonly tsv: string;
}

export interface AncientShardTsvPayload {
  readonly scope: RegionalWorldScopeId;
  readonly tPrefix: readonly string[];
  readonly tCountry: readonly string[];
  readonly tAncParent: readonly string[];
  readonly tAncSub: readonly string[];
  readonly tDate: readonly string[];
  readonly tCit: readonly string[];
  readonly tPreset: readonly string[];
  readonly tYShare: readonly Readonly<Record<string, number>>[];
  readonly tMtShare?: readonly Readonly<Record<string, number>>[];
  readonly vectorsB64: string;
  readonly tsv: string;
}

function resolveScopeShortCode(scope: RegionalWorldScopeId): string {
  if (typeof scope !== 'string' || !Object.hasOwn(SCOPE_SHORT_CODE, scope)) {
    throw new RangeError(`Invalid shard regional scope: ${String(scope)}`);
  }
  return SCOPE_SHORT_CODE[scope];
}

function assertStringTable(arr: unknown, label: string): readonly string[] {
  if (!Array.isArray(arr)) {
    throw new RangeError(`Missing string table array "${label}" in compressed shard payload`);
  }
  for (let i = 0; i < arr.length; i++) {
    if (typeof arr[i] !== 'string') {
      throw new RangeError(`Non-string entry in compressed shard table "${label}" at index ${i}`);
    }
  }
  return arr as readonly string[];
}

function assertShareTable(arr: unknown, label: string): readonly Readonly<Record<string, number>>[] {
  if (!Array.isArray(arr)) {
    throw new RangeError(`Missing share table array "${label}" in compressed shard payload`);
  }
  for (let i = 0; i < arr.length; i++) {
    const entry = arr[i];
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new RangeError(`Invalid share entry in compressed shard table "${label}" at index ${i}`);
    }
    const keys = Object.keys(entry as Record<string, unknown>);
    for (let k = 0; k < keys.length; k++) {
      const val = (entry as Record<string, unknown>)[keys[k]];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        throw new RangeError(`Invalid share frequency in compressed shard table "${label}" at index ${i}`);
      }
    }
  }
  return arr as readonly Readonly<Record<string, number>>[];
}

const SHARD_EXACT_DISPLAY_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  Eskimo: 'Siberian Yupik (Chukotka)', // m60-allow: upstream AADR rawKey display override
  'Eskimo Chaplin': 'Siberian Yupik (Chaplino)', // m60-allow: upstream AADR rawKey display override
  'Eskimo Naukan': 'Naukan Yupik', // m60-allow: upstream AADR rawKey display override
  'Eskimo Sireniki': 'Sireniki Yupik', // m60-allow: upstream AADR rawKey display override
});

function formatRawShardBase(rawKey: string): string {
  return rawKey
    .replace(/_\(n=\d+\)/gi, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Format a corpus rawKey into a clean human-readable display string without sample count suffixes. */
export function formatShardDisplay(rawKey: string): string {
  const base = formatRawShardBase(rawKey);
  if (Object.hasOwn(SHARD_EXACT_DISPLAY_OVERRIDES, base)) {
    return SHARD_EXACT_DISPLAY_OVERRIDES[base];
  }
  return base
    .replace(/\+SSA-Mixed\b/g, ' + African-Mixed') // m60-allow: display normalization for upstream rawKey
    .replace(/\bSSA-Mixed\b/g, 'African-Mixed'); // m60-allow: display normalization for upstream rawKey
}

/** Deterministic ASCII lowercase identifier slug used for zero-byte shard ID derivation. */
export function slugifyShardToken(text: string, maxLen = 64): string {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const trimmed = maxLen > 0 ? norm.slice(0, maxLen).replace(/_+$/g, '') : norm;
  return trimmed || 's';
}

const UINT_RE = /^\d+$/;
const INT_RE = /^-?\d+$/;

/** Expand an optionally prefix-interned shard rawKey specification (`<prefixIdx>~<suffix>` or literal). */
export function decodeRawKeySpec(spec: string, prefixTable: readonly string[]): string {
  const tilde = spec.indexOf('~');
  if (tilde < 0) return spec;
  const idxStr = spec.slice(0, tilde);
  if (!UINT_RE.test(idxStr)) {
    throw new RangeError(`Invalid shard rawKey prefix index: "${idxStr}"`);
  }
  const pIdx = Number(idxStr);
  if (!Number.isInteger(pIdx) || pIdx < 0 || pIdx >= prefixTable.length) {
    throw new RangeError(`Invalid shard rawKey prefix index: "${idxStr}"`);
  }
  const suffix = spec.slice(tilde + 1);
  return suffix.length > 0 ? `${prefixTable[pIdx]}_${suffix}` : prefixTable[pIdx];
}

function parseTableIndex(token: string, length: number, label: string): number {
  if (!UINT_RE.test(token)) {
    throw new RangeError(`Invalid shard table index "${token}" for ${label}`);
  }
  const idx = Number(token);
  if (!Number.isInteger(idx) || idx < 0 || idx >= length) {
    throw new RangeError(`Out-of-bounds shard table index "${token}" for ${label} (len=${length})`);
  }
  return idx;
}

function parseScaledCoord(token: string, minVal: number, maxVal: number, label: string): number {
  if (!INT_RE.test(token)) {
    throw new RangeError(`Invalid integer-scaled ${label}: "${token}"`);
  }
  const scaled = Number(token);
  if (!Number.isInteger(scaled)) {
    throw new RangeError(`Invalid integer-scaled ${label}: "${token}"`);
  }
  const val = scaled / SHARD_COORD_SCALE;
  if (val < minVal || val > maxVal) {
    throw new RangeError(`Out-of-range shard ${label}: ${val}`);
  }
  return val;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Decode an axis-transposed ZigZag-delta byte-plane Int16 G25 vector buffer (exact 0-ULP inverse).
 */
export function decodeDeltaZigZagG25Vectors(
  bytes: Uint8Array,
  byteOffset: number,
  count: number,
): G25Vector[] {
  return decodeDeltaZigZagVectors(
    bytes,
    byteOffset,
    count,
    G25_DIMENSIONS,
    G25_INT16_SCALE,
  ) as unknown as G25Vector[];
}

function decodeModernShardRows(
  scope: RegionalWorldScopeId,
  tPrefix: readonly string[],
  tCountry: readonly string[],
  tModParent: readonly ModernParentGroup[],
  tModSub: readonly ModernSubgroup[],
  tCit: readonly string[],
  tYShare: readonly Readonly<Record<string, number>>[] | undefined,
  tMtShare: readonly Readonly<Record<string, number>>[] | undefined,
  vecs: readonly G25Vector[],
  lines: readonly string[],
): readonly ModernPopulation[] {
  const scopeCode = resolveScopeShortCode(scope);
  const out: ModernPopulation[] = new Array(lines.length);

  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].split('\t');
    if (f.length < 8 || f.length > 11) {
      throw new RangeError(`Invalid modern shard TSV column count (${f.length}) at row ${i}`);
    }
    const rawKey = decodeRawKeySpec(f[0], tPrefix);
    const rawBase = formatRawShardBase(rawKey);
    const display = formatShardDisplay(rawKey);
    const country = tCountry[parseTableIndex(f[1], tCountry.length, 'country')];
    const macroGroup = tModParent[parseTableIndex(f[2], tModParent.length, 'modParent')];
    const subgroup = tModSub[parseTableIndex(f[3], tModSub.length, 'modSub')];
    const lat = parseScaledCoord(f[4], -90, 90, 'lat');
    const lon = parseScaledCoord(f[5], -180, 180, 'lon');
    let n: number | undefined;
    if (f[6].length === 0) {
      n = 1;
    } else if (f[6] === '0') {
      n = undefined;
    } else {
      if (!UINT_RE.test(f[6])) {
        throw new RangeError(`Invalid modern shard sample size "${f[6]}" at row ${i}`);
      }
      const parsedN = Number(f[6]);
      if (!Number.isInteger(parsedN) || parsedN < 1) {
        throw new RangeError(`Invalid modern shard sample size "${f[6]}" at row ${i}`);
      }
      n = parsedN;
    }
    const citationId = tCit[parseTableIndex(f[7], tCit.length, 'citation')];
    const idSpec = f.length >= 9 ? f[8] : '';
    let id: string;
    if (idSpec.length === 0) {
      id = `m17_${slugifyShardToken(country, 14)}_${scopeCode}_${i}`;
    } else if (idSpec === 'x') {
      id = `xmod_${slugifyShardToken(rawBase, 64)}`;
    } else {
      id = idSpec;
    }
    let yShares: Readonly<Record<string, number>> | undefined;
    if (f.length >= 10 && f[9].length > 0) {
      if (!tYShare) {
        throw new RangeError(`Missing tYShare table for modern shard row ${i}`);
      }
      yShares = normalizeYSubcladeShares(tYShare[parseTableIndex(f[9], tYShare.length, 'yShare')], {
        worldScope: scope,
        preserveMinorOther: true,
      });
    }
    let mtShares: Readonly<Record<string, number>> | undefined;
    if (f.length === 11 && f[10].length > 0) {
      if (!tMtShare) {
        throw new RangeError(`Missing tMtShare table for modern shard row ${i}`);
      }
      mtShares = tMtShare[parseTableIndex(f[10], tMtShare.length, 'mtShare')];
    }

    out[i] = {
      id,
      rawKey,
      display,
      country,
      macroGroup,
      subgroup,
      worldScope: scope,
      lat,
      lon,
      n,
      citationId,
      ...(yShares ? { ySubcladeShares: yShares } : {}),
      ...(mtShares ? { mtHaplogroups: Object.keys(mtShares), mtSubcladeShares: mtShares } : {}),
      coords: vecs[i],
    };
  }

  return out;
}

function decodeAncientShardRows(
  scope: RegionalWorldScopeId,
  tPrefix: readonly string[],
  tCountry: readonly string[],
  tAncParent: readonly string[],
  tAncSub: readonly string[],
  tDate: readonly string[],
  tCit: readonly string[],
  tPreset: readonly string[],
  tYShare: readonly Readonly<Record<string, number>>[],
  tMtShare: readonly Readonly<Record<string, number>>[] | undefined,
  vecs: readonly G25Vector[],
  lines: readonly string[],
): readonly AncientCohort[] {
  const scopeCode = resolveScopeShortCode(scope);
  const out: AncientCohort[] = new Array(lines.length);

  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].split('\t');
    if (f.length < 12 || f.length > 14) {
      throw new RangeError(`Invalid ancient shard TSV column count (${f.length}) at row ${i}`);
    }
    const rawKey = decodeRawKeySpec(f[0], tPrefix);
    const rawBase = formatRawShardBase(rawKey);
    const display = formatShardDisplay(rawKey);
    const parentGroup = tAncParent[parseTableIndex(f[1], tAncParent.length, 'ancParent')];
    const subgroup = tAncSub[parseTableIndex(f[2], tAncSub.length, 'ancSub')];
    const region = tCountry[parseTableIndex(f[3], tCountry.length, 'region')];
    const dateRange = tDate[parseTableIndex(f[4], tDate.length, 'date')];
    let n = 1;
    if (f[5].length > 0) {
      if (!UINT_RE.test(f[5])) {
        throw new RangeError(`Invalid ancient shard sample size "${f[5]}" at row ${i}`);
      }
      const parsedN = Number(f[5]);
      if (!Number.isInteger(parsedN) || parsedN < 1) {
        throw new RangeError(`Invalid ancient shard sample size "${f[5]}" at row ${i}`);
      }
      n = parsedN;
    }
    const lat = parseScaledCoord(f[6], -90, 90, 'lat');
    const lon = parseScaledCoord(f[7], -180, 180, 'lon');
    const citationId = tCit[parseTableIndex(f[8], tCit.length, 'citation')];
    const epochIdx = parseTableIndex(f[9], T_EPOCH.length, 'epoch');
    const epoch = T_EPOCH[epochIdx];
    const period = T_PERIOD[epochIdx];
    const models =
      f[10].length > 0
        ? [tPreset[parseTableIndex(f[10], tPreset.length, 'preset')]]
        : [];
    const rawYShare =
      f[11].length > 0 ? tYShare[parseTableIndex(f[11], tYShare.length, 'yShare')] : undefined;
    const legacyOtherOnly =
      rawYShare &&
      Object.hasOwn(rawYShare, 'Other') &&
      typeof rawYShare.Other === 'number' &&
      Number.isFinite(rawYShare.Other) &&
      rawYShare.Other > 0
        ? Object.freeze({ Other: 1 })
        : undefined;
    const yShares = rawYShare
      ? normalizeYSubcladeShares(rawYShare, {
          worldScope: scope,
          preserveMinorOther: true,
        }) ?? legacyOtherOnly
      : undefined;
    const idSpec = f.length >= 13 ? f[12] : '';
    let id: string;
    if (idSpec.length === 0) {
      id = `a17_${epoch.slice(0, 3)}_${scopeCode}_${i}`;
    } else if (idSpec === 'x') {
      id = `x_${epoch.slice(0, 3)}_${slugifyShardToken(rawBase, 44)}`;
    } else {
      id = idSpec;
    }
    let mtShares: Readonly<Record<string, number>> | undefined;
    if (f.length === 14 && f[13].length > 0) {
      if (!tMtShare) {
        throw new RangeError(`Missing tMtShare table for ancient shard row ${i}`);
      }
      mtShares = tMtShare[parseTableIndex(f[13], tMtShare.length, 'mtShare')];
    }

    out[i] = {
      id,
      rawKey,
      display,
      parentGroup,
      subgroup,
      ...(parentGroup === 'Gallic & Gallo-Roman' ? { secondaryAffinity: 'Italic Roman' } : {}),
      region,
      period,
      dateRange,
      n,
      lat,
      lon,
      citationId,
      epoch,
      worldScope: scope,
      yHaplogroups: yShares ? Object.keys(yShares) : [],
      ...(yShares ? { ySubcladeShares: yShares } : {}),
      ...(mtShares ? { mtHaplogroups: Object.keys(mtShares), mtSubcladeShares: mtShares } : {}),
      models,
      coords: vecs[i],
    };
  }

  return out;
}

/**
 * Decode a compact tab-delimited modern shard TSV block paired with Int16 Base64 G25 vectors.
 * Row layout: `rawKeySpec\tcountryIdx\tparentIdx\tsubIdx\tlat1000\tlon1000\tnOpt\tcitIdx[\tidSpec[\tyShareOpt]]`
 * Empty `nOpt` defaults to `n = 1`; `"0"` yields `n = undefined`.
 * Omitted `idSpec` derives deterministic unique ID `m17_<countrySlug>_<scopeCode>_<rowIdx>`.
 * Optional `yShareOpt` indexes `payload.tYShare` for empirical AADR-sequenced modern Y-DNA shares.
 */
export function decodeModernShardTsv(payload: ModernShardTsvPayload): readonly ModernPopulation[] {
  resolveScopeShortCode(payload.scope);
  const raw = payload.tsv.replace(/^\r?\n+|\r?\n+$/g, '');
  if (raw.length === 0) {
    decodeG25VectorsFromBase64(payload.vectorsB64, 0);
    return [];
  }
  const lines = raw.split(/\r?\n/);
  const vecs = decodeG25VectorsFromBase64(payload.vectorsB64, lines.length);
  return decodeModernShardRows(
    payload.scope,
    payload.tPrefix,
    payload.tCountry,
    payload.tModParent,
    payload.tModSub,
    payload.tCit,
    payload.tYShare,
    payload.tMtShare,
    vecs,
    lines,
  );
}

/**
 * Decode a compact tab-delimited ancient shard TSV block paired with Int16 Base64 G25 vectors.
 * Row layout: `rawKeySpec\tparentIdx\tsubIdx\tcountryIdx\tdateIdx\tnOpt\tlat1000\tlon1000\tcitIdx\tepochIdx\tpresetOpt\tyShareOpt[\tidSpec[\tmtShareOpt]]`
 * Empty `nOpt` defaults to `n = 1`; empty `presetOpt` / `yShareOpt` / `mtShareOpt` omit model/Y-DNA/mtDNA fields.
 * Omitted `idSpec` derives deterministic unique ID `a17_<ep3>_<scopeCode>_<rowIdx>`.
 */
export function decodeAncientShardTsv(payload: AncientShardTsvPayload): readonly AncientCohort[] {
  resolveScopeShortCode(payload.scope);
  const raw = payload.tsv.replace(/^\r?\n+|\r?\n+$/g, '');
  if (raw.length === 0) {
    decodeG25VectorsFromBase64(payload.vectorsB64, 0);
    return [];
  }
  const lines = raw.split(/\r?\n/);
  const vecs = decodeG25VectorsFromBase64(payload.vectorsB64, lines.length);
  return decodeAncientShardRows(
    payload.scope,
    payload.tPrefix,
    payload.tCountry,
    payload.tAncParent,
    payload.tAncSub,
    payload.tDate,
    payload.tCit,
    payload.tPreset,
    payload.tYShare,
    payload.tMtShare,
    vecs,
    lines,
  );
}

interface CompressedShardTables {
  readonly p: readonly string[];
  readonly c: readonly string[];
  readonly mp: readonly ModernParentGroup[];
  readonly ms: readonly ModernSubgroup[];
  readonly ci: readonly string[];
  readonly ap: readonly string[];
  readonly as: readonly string[];
  readonly d: readonly string[];
  readonly pr: readonly string[];
  readonly y: readonly Readonly<Record<string, number>>[];
  readonly mt?: readonly Readonly<Record<string, number>>[];
}

export interface DecodedCompressedShard {
  readonly modernPopulations: readonly ModernPopulation[];
  readonly ancientCohorts: readonly AncientCohort[];
}

/**
 * Decode a raw-DEFLATE Base64 binary leaf shard (`SHARD_PAYLOAD_Z64`) synchronously via `inflateRaw`.
 * Binary envelope: 24-byte LE header (`"G25\x01"`, tablesLen, modTsvLen, ancTsvLen, modCount, ancCount),
 * UTF-8 tables JSON, UTF-8 modern/ancient TSV blocks, and ZigZag-delta byte-plane Int16 G25 vectors.
 */
/** Tight fail-closed output cap for compressed regional leaf shards (H2-B-10 DEFLATE-bomb guard). */
export const MAX_SHARD_INFLATED_BYTES = 4 * 1024 * 1024;

export function decodeCompressedShardPayload(
  scope: RegionalWorldScopeId,
  payloadZ64: string,
): DecodedCompressedShard {
  resolveScopeShortCode(scope);
  const bytes = inflateRawBase64(payloadZ64, MAX_SHARD_INFLATED_BYTES);
  if (bytes.length < 24) {
    throw new RangeError(`Truncated compressed shard header (${bytes.length} bytes)`);
  }
  const magic = readUint32LE(bytes, 0);
  if (magic !== SHARD_PAYLOAD_MAGIC) {
    throw new RangeError(`Invalid compressed shard magic 0x${magic.toString(16)}`);
  }
  const tablesLen = readUint32LE(bytes, 4);
  const modTsvLen = readUint32LE(bytes, 8);
  const ancTsvLen = readUint32LE(bytes, 12);
  const modCount = readUint32LE(bytes, 16);
  const ancCount = readUint32LE(bytes, 20);

  const expectedTotal =
    24 + tablesLen + modTsvLen + ancTsvLen + (modCount + ancCount) * G25_BYTES_PER_VECTOR;
  if (bytes.length !== expectedTotal) {
    throw new RangeError(
      `Compressed shard payload length ${bytes.length} does not match header total ${expectedTotal}`,
    );
  }

  let off = 24;
  const tablesStr = decodeUtf8Bytes(bytes.subarray(off, off + tablesLen));
  off += tablesLen;
  const modTsv = modTsvLen > 0 ? decodeUtf8Bytes(bytes.subarray(off, off + modTsvLen)) : '';
  off += modTsvLen;
  const ancTsv = ancTsvLen > 0 ? decodeUtf8Bytes(bytes.subarray(off, off + ancTsvLen)) : '';
  off += ancTsvLen;

  const modVecs = decodeDeltaZigZagG25Vectors(bytes, off, modCount);
  off += modCount * G25_BYTES_PER_VECTOR;
  const ancVecs = decodeDeltaZigZagG25Vectors(bytes, off, ancCount);

  const parsed: unknown = JSON.parse(tablesStr);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RangeError('Invalid compressed shard string-table JSON');
  }
  const rawTbl = parsed as Record<string, unknown>;
  const tbl: CompressedShardTables = {
    p: assertStringTable(rawTbl.p, 'p'),
    c: assertStringTable(rawTbl.c, 'c'),
    mp: assertStringTable(rawTbl.mp, 'mp') as readonly ModernParentGroup[],
    ms: assertStringTable(rawTbl.ms, 'ms') as readonly ModernSubgroup[],
    ci: assertStringTable(rawTbl.ci, 'ci'),
    ap: assertStringTable(rawTbl.ap, 'ap'),
    as: assertStringTable(rawTbl.as, 'as'),
    d: assertStringTable(rawTbl.d, 'd'),
    pr: assertStringTable(rawTbl.pr, 'pr'),
    y: assertShareTable(rawTbl.y, 'y'),
    ...(rawTbl.mt !== undefined ? { mt: assertShareTable(rawTbl.mt, 'mt') } : {}),
  };

  const modRaw = modTsv.replace(/^\r?\n+|\r?\n+$/g, '');
  const modLines = modRaw.length > 0 ? modRaw.split(/\r?\n/) : [];
  if (modLines.length !== modCount) {
    throw new RangeError(
      `Modern shard TSV line count ${modLines.length} does not match header count ${modCount}`,
    );
  }
  const modernPopulations =
    modLines.length > 0
      ? decodeModernShardRows(scope, tbl.p, tbl.c, tbl.mp, tbl.ms, tbl.ci, tbl.y, tbl.mt, modVecs, modLines)
      : [];

  const ancRaw = ancTsv.replace(/^\r?\n+|\r?\n+$/g, '');
  const ancLines = ancRaw.length > 0 ? ancRaw.split(/\r?\n/) : [];
  if (ancLines.length !== ancCount) {
    throw new RangeError(
      `Ancient shard TSV line count ${ancLines.length} does not match header count ${ancCount}`,
    );
  }
  const ancientCohorts =
    ancLines.length > 0
      ? decodeAncientShardRows(
          scope,
          tbl.p,
          tbl.c,
          tbl.ap,
          tbl.as,
          tbl.d,
          tbl.ci,
          tbl.pr,
          tbl.y,
          tbl.mt,
          ancVecs,
          ancLines,
        )
      : [];

  return { modernPopulations, ancientCohorts };
}
