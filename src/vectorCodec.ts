import { G25_DIMENSIONS } from './types.js';
import type { G25Vector } from './types.js';
import { decodeDeltaZigZagVectors } from './deltaZigZagCodec.js';
export { decodeDeltaZigZagVectors };

/**
 * Fixed-point scale for signed 16-bit Global25 coordinates.
 * Covers [-0.8192, +0.819175] with maximum quantization error 1.25e-5 (0.00125%).
 */
export const G25_INT16_SCALE = 40_000;

/** Strict fail-closed absolute magnitude limit for encoded G25 scaled coordinates. */
export const G25_MAX_ABS_COORD = 0.8;

/** Fixed byte width of one encoded 25-component Int16 G25 vector (25 * 2 bytes). */
export const G25_BYTES_PER_VECTOR = G25_DIMENSIONS * 2;

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const B64_DECODE_TABLE = ((): Int8Array => {
  const table = new Int8Array(128);
  table.fill(-1);
  for (let i = 0; i < B64_ALPHABET.length; i++) {
    table[B64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

function decodeBase64Char(code: number, pos: number): number {
  if (code < 0 || code >= 128) {
    throw new RangeError(`Invalid Base64 character code ${code} at offset ${pos}`);
  }
  const val = B64_DECODE_TABLE[code];
  if (val < 0) {
    throw new RangeError(`Invalid Base64 character at offset ${pos}`);
  }
  return val;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  const chunks: string[] = [];
  const fullEnd = len - (len % 3);
  for (let i = 0; i < fullEnd; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    chunks.push(
      B64_ALPHABET[b0 >>> 2] +
        B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >>> 4)] +
        B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >>> 6)] +
        B64_ALPHABET[b2 & 0x3f],
    );
  }
  const rem = len - fullEnd;
  if (rem === 1) {
    const b0 = bytes[fullEnd];
    chunks.push(
      B64_ALPHABET[b0 >>> 2] + B64_ALPHABET[(b0 & 0x03) << 4] + '==',
    );
  } else if (rem === 2) {
    const b0 = bytes[fullEnd];
    const b1 = bytes[fullEnd + 1];
    chunks.push(
      B64_ALPHABET[b0 >>> 2] +
        B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >>> 4)] +
        B64_ALPHABET[(b1 & 0x0f) << 2] +
        '=',
    );
  }
  return chunks.join('');
}

function inspectBase64ByteLength(b64: string): number {
  const len = b64.length;
  if (len === 0) return 0;
  if (len % 4 !== 0) {
    throw new RangeError(`Truncated or misaligned Base64 payload (length ${len})`);
  }
  let pad = 0;
  if (b64.charCodeAt(len - 1) === 61) {
    pad = 1;
    if (b64.charCodeAt(len - 2) === 61) {
      pad = 2;
    }
  }
  return (len / 4) * 3 - pad;
}

function decodeBase64Range(
  b64: string,
  charStart: number,
  charEnd: number,
  allowPadding: boolean,
): Uint8Array {
  const sliceLen = charEnd - charStart;
  if (sliceLen === 0) return new Uint8Array(0);
  if (sliceLen % 4 !== 0) {
    throw new RangeError(`Truncated or misaligned Base64 slice (length ${sliceLen})`);
  }

  let pad = 0;
  if (allowPadding && b64.charCodeAt(charEnd - 1) === 61) {
    pad = 1;
    if (b64.charCodeAt(charEnd - 2) === 61) {
      pad = 2;
    }
  }
  const outLen = (sliceLen / 4) * 3 - pad;
  const out = new Uint8Array(outLen);
  let outPos = 0;

  const lastQuadStart = charEnd - 4;
  for (let i = charStart; i < charEnd; i += 4) {
    const isLast = i === lastQuadStart;
    const c0 = decodeBase64Char(b64.charCodeAt(i), i);
    const c1 = decodeBase64Char(b64.charCodeAt(i + 1), i + 1);
    const ch2 = b64.charCodeAt(i + 2);
    const ch3 = b64.charCodeAt(i + 3);

    if (isLast && pad === 2) {
      if (ch2 !== 61 || ch3 !== 61) {
        throw new RangeError(`Invalid Base64 padding at offset ${i}`);
      }
      if ((c1 & 0x0f) !== 0) {
        throw new RangeError(`Non-canonical Base64 trailing bits at offset ${i + 1}`);
      }
      out[outPos++] = (c0 << 2) | (c1 >>> 4);
    } else if (isLast && pad === 1) {
      if (ch3 !== 61) {
        throw new RangeError(`Invalid Base64 padding at offset ${i}`);
      }
      const c2 = decodeBase64Char(ch2, i + 2);
      if ((c2 & 0x03) !== 0) {
        throw new RangeError(`Non-canonical Base64 trailing bits at offset ${i + 2}`);
      }
      out[outPos++] = (c0 << 2) | (c1 >>> 4);
      out[outPos++] = ((c1 & 0x0f) << 4) | (c2 >>> 2);
    } else {
      const c2 = decodeBase64Char(ch2, i + 2);
      const c3 = decodeBase64Char(ch3, i + 3);
      out[outPos++] = (c0 << 2) | (c1 >>> 4);
      out[outPos++] = ((c1 & 0x0f) << 4) | (c2 >>> 2);
      out[outPos++] = ((c2 & 0x03) << 6) | c3;
    }
  }
  return out;
}

function readVectorFromBytes(bytes: Uint8Array, byteOffset: number): G25Vector {
  const vec = new Array<number>(G25_DIMENSIONS);
  for (let k = 0; k < G25_DIMENSIONS; k++) {
    const off = byteOffset + k * 2;
    const raw = bytes[off] | (bytes[off + 1] << 8);
    const signed = raw >= 0x8000 ? raw - 0x10000 : raw;
    vec[k] = signed / G25_INT16_SCALE;
  }
  return vec as unknown as G25Vector;
}

/**
 * Encode an array of 25-component G25 vectors into a single little-endian Int16 Base64 blob.
 * Fails closed if any vector has wrong length, non-finite coordinates, or |v| > 0.80.
 */
export function encodeG25VectorsToBase64(vectors: readonly G25Vector[]): string {
  const count = vectors.length;
  if (count === 0) return '';
  const bytes = new Uint8Array(count * G25_BYTES_PER_VECTOR);
  for (let i = 0; i < count; i++) {
    const v = vectors[i];
    if (v.length !== G25_DIMENSIONS) {
      throw new RangeError(`Vector ${i} has ${v.length} components (expected ${G25_DIMENSIONS})`);
    }
    const base = i * G25_BYTES_PER_VECTOR;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      const val = v[k];
      if (!Number.isFinite(val)) {
        throw new RangeError(`Non-finite coordinate at vector ${i} axis ${k}`);
      }
      if (Math.abs(val) > G25_MAX_ABS_COORD) {
        throw new RangeError(
          `Coordinate out of safe Int16 range at vector ${i} axis ${k}: ${val} (limit +/-${G25_MAX_ABS_COORD})`,
        );
      }
      const q = Math.round(val * G25_INT16_SCALE);
      const u16 = q < 0 ? q + 0x10000 : q;
      const off = base + k * 2;
      bytes[off] = u16 & 0xff;
      bytes[off + 1] = (u16 >>> 8) & 0xff;
    }
  }
  return encodeBytesToBase64(bytes);
}

/**
 * Decode a packed little-endian Int16 Base64 blob into `count` 25-component G25 vectors.
 * Fails closed on malformed Base64, invalid count, or byte-length mismatch.
 */
export function decodeG25VectorsFromBase64(b64: string, count: number): G25Vector[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Invalid vector count: ${count}`);
  }
  const expectedBytes = count * G25_BYTES_PER_VECTOR;
  const declaredBytes = inspectBase64ByteLength(b64);
  if (declaredBytes !== expectedBytes) {
    throw new RangeError(
      `Base64 payload byte length ${declaredBytes} does not match expected ${expectedBytes} for ${count} vectors`,
    );
  }
  if (count === 0) return [];
  const bytes = decodeBase64Range(b64, 0, b64.length, true);
  const out = new Array<G25Vector>(count);
  for (let i = 0; i < count; i++) {
    out[i] = readVectorFromBytes(bytes, i * G25_BYTES_PER_VECTOR);
  }
  return out;
}

/**
 * Decode a single 25-component G25 vector at `index` in O(1) time without decoding the entire blob.
 * Validates Base64 length alignment and optional `totalCount` before slicing.
 */
export function decodeSingleG25Vector(
  b64: string,
  index: number,
  totalCount?: number,
): G25Vector {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Invalid vector index: ${index}`);
  }
  const totalBytes = inspectBase64ByteLength(b64);
  if (totalBytes % G25_BYTES_PER_VECTOR !== 0) {
    throw new RangeError(
      `Base64 payload byte length ${totalBytes} is not a multiple of ${G25_BYTES_PER_VECTOR}`,
    );
  }
  const derivedCount = totalBytes / G25_BYTES_PER_VECTOR;
  if (totalCount !== undefined) {
    if (!Number.isInteger(totalCount) || totalCount < 0 || derivedCount !== totalCount) {
      throw new RangeError(
        `Base64 vector count ${derivedCount} does not match declared totalCount ${totalCount}`,
      );
    }
  }
  if (index >= derivedCount) {
    throw new RangeError(`Vector index ${index} out of bounds for ${derivedCount} vectors`);
  }

  const byteStart = index * G25_BYTES_PER_VECTOR;
  const byteEnd = byteStart + G25_BYTES_PER_VECTOR;
  const groupStart = Math.floor(byteStart / 3);
  const groupEnd = Math.ceil(byteEnd / 3);
  const charStart = groupStart * 4;
  const charEnd = groupEnd * 4;
  const sliceBytes = decodeBase64Range(b64, charStart, charEnd, charEnd === b64.length);
  return readVectorFromBytes(sliceBytes, byteStart - groupStart * 3);
}

/**
 * Create a memoized lazy decoder for a packed Base64 Int16 vector shard.
 */
export function createLazyG25VectorDecoder(
  b64: string,
  count: number,
): () => readonly G25Vector[] {
  let cached: readonly G25Vector[] | null = null;
  return () => {
    if (cached === null) {
      cached = decodeG25VectorsFromBase64(b64, count);
    }
    return cached;
  };
}

/** Binary magic header `"G25P"` (LE) for lossless Delta-ZigZag Varint polygon streams. */
export const DELTA_ZIGZAG_POLY_MAGIC = 0x50353247 as const;

const MAX_VARINT_COORD_INT = 0x3fffffff;

function writeUnsignedVarint(out: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

function readUnsignedVarint(bytes: Uint8Array, state: { pos: number }): number {
  let result = 0;
  let shift = 0;
  for (let i = 0; i < 5; i++) {
    if (state.pos >= bytes.length) {
      throw new RangeError('Truncated varint in Delta-ZigZag polygon stream');
    }
    const b = bytes[state.pos++];
    if (i === 4 && b > 0x0f) {
      throw new RangeError('Varint overflow in Delta-ZigZag polygon stream');
    }
    if (i > 0 && b === 0) {
      throw new RangeError('Non-canonical varint in Delta-ZigZag polygon stream');
    }
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return result >>> 0;
    }
    shift += 7;
  }
  throw new RangeError('Unterminated varint in Delta-ZigZag polygon stream');
}

/**
 * Losslessly encode flat `[lon0, lat0, lon1, lat1, ...]` polygon/polyline arrays using
 * fixed-point quantization (`scale`, default `100` for `0.01 deg`), per-ring delta coding,
 * signed-to-unsigned ZigZag mapping, and unsigned LEB128 varints.
 */
export function encodeDeltaZigZagVarintPolygons(
  polygons: readonly (readonly number[])[],
  scale = 100,
): Uint8Array {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`Invalid polygon fixed-point scale: ${scale}`);
  }
  const out: number[] = [
    DELTA_ZIGZAG_POLY_MAGIC & 0xff,
    (DELTA_ZIGZAG_POLY_MAGIC >>> 8) & 0xff,
    (DELTA_ZIGZAG_POLY_MAGIC >>> 16) & 0xff,
    (DELTA_ZIGZAG_POLY_MAGIC >>> 24) & 0xff,
  ];
  writeUnsignedVarint(out, polygons.length);

  for (let p = 0; p < polygons.length; p++) {
    const poly = polygons[p];
    if (poly.length % 2 !== 0) {
      throw new RangeError(`Polygon ${p} has odd coordinate length ${poly.length}`);
    }
    const numPts = poly.length / 2;
    writeUnsignedVarint(out, numPts);
    let prevLon = 0;
    let prevLat = 0;
    for (let i = 0; i < poly.length; i += 2) {
      const lon = poly[i];
      const lat = poly[i + 1];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
        throw new RangeError(`Non-finite coordinate in polygon ${p} at vertex ${i / 2}`);
      }
      const qLon = Math.round(lon * scale);
      const qLat = Math.round(lat * scale);
      if (Math.abs(qLon) > MAX_VARINT_COORD_INT || Math.abs(qLat) > MAX_VARINT_COORD_INT) {
        throw new RangeError(`Quantized coordinate overflow in polygon ${p} at vertex ${i / 2}`);
      }
      const dLon = qLon - prevLon;
      const dLat = qLat - prevLat;
      prevLon = qLon;
      prevLat = qLat;
      writeUnsignedVarint(out, ((dLon << 1) ^ (dLon >> 31)) >>> 0);
      writeUnsignedVarint(out, ((dLat << 1) ^ (dLat >> 31)) >>> 0);
    }
  }

  return new Uint8Array(out);
}

/**
 * Decode a lossless Delta-ZigZag Varint polygon/polyline binary stream back into flat
 * `[lon0, lat0, ...]` arrays with strict fail-closed bounds and magic verification.
 */
export function decodeDeltaZigZagVarintPolygons(
  bytes: Uint8Array,
  scale = 100,
): number[][] {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError(`Invalid polygon fixed-point scale: ${scale}`);
  }
  if (bytes.length < 5) {
    throw new RangeError(`Truncated Delta-ZigZag polygon header (${bytes.length} bytes)`);
  }
  const magic =
    (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
  if (magic !== DELTA_ZIGZAG_POLY_MAGIC) {
    throw new RangeError(`Invalid Delta-ZigZag polygon magic 0x${magic.toString(16)}`);
  }

  const state = { pos: 4 };
  const polyCount = readUnsignedVarint(bytes, state);
  if (polyCount > bytes.length - state.pos) {
    throw new RangeError(
      `Declared polygon count ${polyCount} exceeds remaining payload bytes (${bytes.length - state.pos})`,
    );
  }

  const polygons: number[][] = new Array(polyCount);
  for (let p = 0; p < polyCount; p++) {
    const numPts = readUnsignedVarint(bytes, state);
    if (numPts * 2 > bytes.length - state.pos) {
      throw new RangeError(
        `Polygon ${p} vertex count ${numPts} exceeds remaining payload bytes (${bytes.length - state.pos})`,
      );
    }
    const coords = new Array<number>(numPts * 2);
    let prevLon = 0;
    let prevLat = 0;
    for (let i = 0; i < numPts; i++) {
      const zzLon = readUnsignedVarint(bytes, state);
      const zzLat = readUnsignedVarint(bytes, state);
      const dLon = (zzLon >>> 1) ^ -(zzLon & 1);
      const dLat = (zzLat >>> 1) ^ -(zzLat & 1);
      prevLon += dLon;
      prevLat += dLat;
      coords[i * 2] = prevLon / scale;
      coords[i * 2 + 1] = prevLat / scale;
    }
    polygons[p] = coords;
  }

  if (state.pos !== bytes.length) {
    throw new RangeError(
      `Trailing unconsumed bytes in Delta-ZigZag polygon stream (${bytes.length - state.pos} trailing)`,
    );
  }

  return polygons;
}
