/**
 * Compact browser-safe `#genui=` URL-hash codec (`./genui/codec`).
 *
 * Envelope (10 bytes):
 *   [0..1]  ASCII magic 'G','U' (0x47, 0x55)
 *   [2]     codec version (0x01)
 *   [3]     flags (bit 0 = 1 raw-DEFLATE compressed; bit 0 = 0 uncompressed UTF-8)
 *   [4..5]  uint16BE expectedPayloadLen
 *   [6..9]  uint32BE IEEE 802.3 CRC-32 over payload bytes
 *
 * Fail-closed decompression-bomb guards:
 *   - MAX_GENUI_HASH_BYTES = 1_600 chars (`genui=<b64url>`)
 *   - MAX_GENUI_COMBINED_HASH_LENGTH = 2_400 chars
 *   - MAX_GENUI_INFLATED_BYTES = 65_536 B (64 KiB)
 *   - MAX_GENUI_EXPANSION_RATIO = 48x (`maxAllowed = min(cap, max(4096, compressed.length * 48))`)
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero `node:*` / DOM / network imports.
 */

import { decodeUtf8Bytes, inflateRaw } from '../inflateRaw.js';
import { crc32Bytes } from '../ohgeCrypto.js';
import { auditGenUiConduct, scrubSceneForPrivacy } from './privacy.js';
import { encodeUtf8Safe, type GenUiSceneV1 } from './schema.js';
import { parseGenUiSceneJson, validateGenUiSceneV1 } from './validator.js';

export const GENUI_CODEC_MAGIC_0 = 0x47 as const; // 'G'
export const GENUI_CODEC_MAGIC_1 = 0x55 as const; // 'U'
export const GENUI_CODEC_VERSION = 1 as const;
export const GENUI_CODEC_HEADER_BYTES = 10 as const;
export const GENUI_CODEC_FLAG_COMPRESSED = 1 as const;

export const MAX_GENUI_HASH_BYTES = 1_600 as const;
export const MAX_GENUI_COMBINED_HASH_LENGTH = 2_400 as const;
export const MAX_GENUI_INFLATED_BYTES = 65_536 as const;
export const MAX_GENUI_FILE_INFLATED_BYTES = 262_144 as const;
export const MAX_GENUI_EXPANSION_RATIO = 48 as const;

export type GenUiCodecErrorCode =
  | 'INVALID_PREFIX'
  | 'INVALID_BASE64URL'
  | 'INVALID_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_FLAGS'
  | 'GENUI_TRUNCATED'
  | 'CRC32_MISMATCH'
  | 'DEFLATE_BOMB_REJECTED'
  | 'INVALID_DEFLATE'
  | 'INVALID_UTF8'
  | 'INVALID_SCENE'
  | 'PRIVACY_BLOCKED'
  | 'CONDUCT_BLOCKED'
  | 'HASH_BUDGET_EXCEEDED';

export class GenUiCodecError extends RangeError {
  readonly code: GenUiCodecErrorCode;
  constructor(code: GenUiCodecErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'GenUiCodecError';
    this.code = code;
  }
}

const B64URL_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64URL_DECODE = ((): Int8Array => {
  const tbl = new Int8Array(128);
  tbl.fill(-1);
  for (let i = 0; i < B64URL_ALPHA.length; i++) {
    tbl[B64URL_ALPHA.charCodeAt(i)] = i;
  }
  return tbl;
})();

export function encodeBase64Url(bytes: Uint8Array): string {
  const len = bytes.length;
  let out = '';
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      B64URL_ALPHA[(v >>> 18) & 63] +
      B64URL_ALPHA[(v >>> 12) & 63] +
      B64URL_ALPHA[(v >>> 6) & 63] +
      B64URL_ALPHA[v & 63];
  }
  const rem = len - i;
  if (rem === 1) {
    const v = bytes[i];
    out += B64URL_ALPHA[(v >>> 2) & 63] + B64URL_ALPHA[(v << 4) & 63];
  } else if (rem === 2) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    out +=
      B64URL_ALPHA[(v >>> 10) & 63] +
      B64URL_ALPHA[(v >>> 4) & 63] +
      B64URL_ALPHA[(v << 2) & 63];
  }
  return out;
}

export function decodeBase64Url(str: string): Uint8Array {
  if (typeof str !== 'string') {
    throw new GenUiCodecError('INVALID_BASE64URL', 'Base64url input must be a string.');
  }
  const len = str.length;
  if (len === 0) return new Uint8Array(0);
  const rem = len % 4;
  if (rem === 1) {
    throw new GenUiCodecError('GENUI_TRUNCATED', 'Truncated base64url stream (length mod 4 === 1).');
  }
  const outLen = ((len >>> 2) * 3) + (rem === 2 ? 1 : rem === 3 ? 2 : 0);
  const out = new Uint8Array(outLen);
  let outPos = 0;
  let i = 0;
  const fullEnd = len - rem;
  for (; i < fullEnd; i += 4) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const c2 = str.charCodeAt(i + 2);
    const c3 = str.charCodeAt(i + 3);
    const v0 = c0 < 128 ? B64URL_DECODE[c0] : -1;
    const v1 = c1 < 128 ? B64URL_DECODE[c1] : -1;
    const v2 = c2 < 128 ? B64URL_DECODE[c2] : -1;
    const v3 = c3 < 128 ? B64URL_DECODE[c3] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new GenUiCodecError('INVALID_BASE64URL', `Illegal base64url character near offset ${i}.`);
    }
    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outPos++] = (triple >>> 16) & 0xff;
    out[outPos++] = (triple >>> 8) & 0xff;
    out[outPos++] = triple & 0xff;
  }
  if (rem === 2) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const v0 = c0 < 128 ? B64URL_DECODE[c0] : -1;
    const v1 = c1 < 128 ? B64URL_DECODE[c1] : -1;
    if (v0 < 0 || v1 < 0) {
      throw new GenUiCodecError('INVALID_BASE64URL', 'Illegal trailing base64url character.');
    }
    if ((v1 & 0x0f) !== 0) {
      throw new GenUiCodecError('INVALID_BASE64URL', 'Non-canonical trailing bits in base64url input.');
    }
    out[outPos++] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
  } else if (rem === 3) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const c2 = str.charCodeAt(i + 2);
    const v0 = c0 < 128 ? B64URL_DECODE[c0] : -1;
    const v1 = c1 < 128 ? B64URL_DECODE[c1] : -1;
    const v2 = c2 < 128 ? B64URL_DECODE[c2] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0) {
      throw new GenUiCodecError('INVALID_BASE64URL', 'Illegal trailing base64url character.');
    }
    if ((v2 & 0x03) !== 0) {
      throw new GenUiCodecError('INVALID_BASE64URL', 'Non-canonical trailing bits in base64url input.');
    }
    out[outPos++] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
    out[outPos++] = (((v1 & 0x0f) << 4) | (v2 >>> 2)) & 0xff;
  }
  return out;
}

/** Pure-ES2022 RFC 3629 UTF-8 encoder replacing lone UTF-16 surrogates with U+FFFD (zero DOM/Node globals). */
export function encodeUtf8Bytes(str: string): Uint8Array {
  return encodeUtf8Safe(str);
}

// ============================================================================
// Pure-TS RFC 1951 Raw-DEFLATE Compressor (LZ77 + Fixed Huffman, Type 1 Block)
// ============================================================================

const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);

function revBits(code: number, len: number): number {
  let r = 0;
  let c = code;
  for (let i = 0; i < len; i++) {
    r = (r << 1) | (c & 1);
    c >>>= 1;
  }
  return r;
}

const FIXED_LIT_CODES = new Uint16Array(288);
const FIXED_LIT_LENS = new Uint8Array(288);
for (let i = 0; i <= 143; i++) {
  FIXED_LIT_CODES[i] = revBits(0x30 + i, 8);
  FIXED_LIT_LENS[i] = 8;
}
for (let i = 144; i <= 255; i++) {
  FIXED_LIT_CODES[i] = revBits(0x190 + (i - 144), 9);
  FIXED_LIT_LENS[i] = 9;
}
for (let i = 256; i <= 279; i++) {
  FIXED_LIT_CODES[i] = revBits(i - 256, 7);
  FIXED_LIT_LENS[i] = 7;
}
for (let i = 280; i <= 287; i++) {
  FIXED_LIT_CODES[i] = revBits(0xc0 + (i - 280), 8);
  FIXED_LIT_LENS[i] = 8;
}
const FIXED_DIST_CODES = new Uint8Array(32);
for (let i = 0; i < 32; i++) {
  FIXED_DIST_CODES[i] = revBits(i, 5);
}

/**
 * Pure-TS synchronous RFC 1951 raw-DEFLATE compressor (LZ77 hash-chain + fixed Huffman).
 * Interoperates bit-for-bit with `inflateRaw`, Web `DecompressionStream('deflate-raw')`, and zlib.
 */
export function deflateRawFixedSync(input: Uint8Array): Uint8Array {
  const n = input.length;
  const out: number[] = [];
  let bitBuf = 0;
  let bitCnt = 0;

  const writeBits = (val: number, len: number): void => {
    bitBuf |= val << bitCnt;
    bitCnt += len;
    while (bitCnt >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCnt -= 8;
    }
  };

  // Final block (BFINAL=1), Fixed Huffman (BTYPE=01)
  writeBits(1, 1);
  writeBits(1, 2);

  const HASH_BITS = 14;
  const HASH_SIZE = 1 << HASH_BITS;
  const HASH_MASK = HASH_SIZE - 1;
  const head = new Int32Array(HASH_SIZE);
  head.fill(-1);
  const prev = new Int32Array(n);
  prev.fill(-1);

  const hash3 = (pos: number): number =>
    (((input[pos] << 10) ^ (input[pos + 1] << 5) ^ input[pos + 2]) & HASH_MASK);

  let pos = 0;
  while (pos < n) {
    let bestLen = 0;
    let bestDist = 0;

    if (pos + 2 < n) {
      const h = hash3(pos);
      let cand = head[h];
      prev[pos] = cand;
      head[h] = pos;

      let steps = 0;
      const minPos = pos > 32768 ? pos - 32768 : 0;
      const maxLen = Math.min(258, n - pos);
      while (cand >= minPos && steps < 48) {
        if (
          input[cand] === input[pos] &&
          input[cand + 1] === input[pos + 1] &&
          input[cand + 2] === input[pos + 2]
        ) {
          let mLen = 3;
          while (mLen < maxLen && input[cand + mLen] === input[pos + mLen]) {
            mLen += 1;
          }
          if (mLen > bestLen) {
            bestLen = mLen;
            bestDist = pos - cand;
            if (bestLen === maxLen) break;
          }
        }
        cand = prev[cand];
        steps += 1;
      }
    }

    if (bestLen >= 3) {
      // Emit length symbol + extra bits
      let li = 28;
      if (bestLen < 258) {
        for (let k = 0; k < 28; k++) {
          if (bestLen < LEN_BASE[k + 1]) {
            li = k;
            break;
          }
        }
      }
      const lSym = 257 + li;
      writeBits(FIXED_LIT_CODES[lSym], FIXED_LIT_LENS[lSym]);
      if (LEN_EXTRA[li] > 0) {
        writeBits(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      }

      // Emit distance symbol + extra bits
      let di = 29;
      for (let k = 0; k < 29; k++) {
        if (bestDist < DIST_BASE[k + 1]) {
          di = k;
          break;
        }
      }
      writeBits(FIXED_DIST_CODES[di], 5);
      if (DIST_EXTRA[di] > 0) {
        writeBits(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      }

      // Advance hash chain for skipped positions
      const end = Math.min(pos + bestLen, n - 2);
      for (let s = pos + 1; s < end; s++) {
        const h = hash3(s);
        prev[s] = head[h];
        head[h] = s;
      }
      pos += bestLen;
    } else {
      const lit = input[pos];
      writeBits(FIXED_LIT_CODES[lit], FIXED_LIT_LENS[lit]);
      pos += 1;
    }
  }

  // End-of-block symbol 256
  writeBits(FIXED_LIT_CODES[256], FIXED_LIT_LENS[256]);
  if (bitCnt > 0) {
    out.push(bitBuf & 0xff);
  }
  return new Uint8Array(out);
}

export interface EncodeGenUiHashOptions {
  readonly includePrivateCoords?: boolean;
  readonly maxHashBytes?: number;
}

export interface GenUiHashEncodeResult {
  readonly ok: boolean;
  readonly hashLengthBytes: number;
  readonly shareHash: string | null;
  readonly compressed: boolean;
  readonly rawBytes: number;
  readonly payloadBytes: number;
  readonly reason?: 'HASH_BUDGET_EXCEEDED';
  readonly promotionHint?: 'use_genui_json_or_printout';
}

/**
 * Encode a `GenUiSceneV1` into a compact integrity-checked `#genui=<base64url>` hash link.
 * Enforces validation, editorial conduct, privacy scrubbing (blocking `ramOnlyTainted: true`),
 * 10-byte `GU` + CRC-32 envelope, and the hard `<= 1,600 B` hash budget.
 */
export function encodeGenUiHash(
  scene: GenUiSceneV1,
  options: EncodeGenUiHashOptions = {},
): GenUiHashEncodeResult {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new GenUiCodecError('INVALID_SCENE', 'encodeGenUiHash options must be a plain object.');
  }
  const maxHashBytes = options.maxHashBytes === undefined ? MAX_GENUI_HASH_BYTES : options.maxHashBytes;
  if (!Number.isInteger(maxHashBytes) || maxHashBytes < 64 || maxHashBytes > MAX_GENUI_COMBINED_HASH_LENGTH) {
    throw new GenUiCodecError('HASH_BUDGET_EXCEEDED', `maxHashBytes must be an integer in [64, ${MAX_GENUI_COMBINED_HASH_LENGTH}].`);
  }

  const validated = validateGenUiSceneV1(scene);
  let conduct: ReturnType<typeof auditGenUiConduct>;
  try {
    conduct = auditGenUiConduct(validated);
  } catch (err) {
    throw new GenUiCodecError(
      'CONDUCT_BLOCKED',
      err instanceof Error ? err.message : String(err),
    );
  }
  if (!conduct.ok) {
    throw new GenUiCodecError(
      'CONDUCT_BLOCKED',
      `Scene blocked by conduct audit: ${conduct.findings.map(f => f.code).join(', ')}.`,
    );
  }

  let scrubbed: GenUiSceneV1;
  try {
    scrubbed = scrubSceneForPrivacy(validated, {
      includePrivateCoords: options.includePrivateCoords === true,
      allowRamOnlyTainted: false,
    });
  } catch (err) {
    throw new GenUiCodecError(
      'PRIVACY_BLOCKED',
      err instanceof Error ? err.message : String(err),
    );
  }

  const utf8 = encodeUtf8Bytes(JSON.stringify(scrubbed));
  if (utf8.length > MAX_GENUI_INFLATED_BYTES) {
    return Object.freeze({
      ok: false,
      hashLengthBytes: utf8.length,
      shareHash: null,
      compressed: false,
      rawBytes: utf8.length,
      payloadBytes: utf8.length,
      reason: 'HASH_BUDGET_EXCEEDED',
      promotionHint: 'use_genui_json_or_printout',
    });
  }

  let payload = utf8;
  let flags = 0;
  if (utf8.length >= 180) {
    const deflated = deflateRawFixedSync(utf8);
    if (deflated.length < utf8.length) {
      payload = deflated;
      flags = GENUI_CODEC_FLAG_COMPRESSED;
    }
  }

  if (payload.length > 0xffff) {
    return Object.freeze({
      ok: false,
      hashLengthBytes: payload.length,
      shareHash: null,
      compressed: flags === GENUI_CODEC_FLAG_COMPRESSED,
      rawBytes: utf8.length,
      payloadBytes: payload.length,
      reason: 'HASH_BUDGET_EXCEEDED',
      promotionHint: 'use_genui_json_or_printout',
    });
  }

  const crc = crc32Bytes(payload);
  const envelope = new Uint8Array(GENUI_CODEC_HEADER_BYTES + payload.length);
  envelope[0] = GENUI_CODEC_MAGIC_0;
  envelope[1] = GENUI_CODEC_MAGIC_1;
  envelope[2] = GENUI_CODEC_VERSION;
  envelope[3] = flags;
  envelope[4] = (payload.length >>> 8) & 0xff;
  envelope[5] = payload.length & 0xff;
  envelope[6] = (crc >>> 24) & 0xff;
  envelope[7] = (crc >>> 16) & 0xff;
  envelope[8] = (crc >>> 8) & 0xff;
  envelope[9] = crc & 0xff;
  envelope.set(payload, GENUI_CODEC_HEADER_BYTES);

  const b64 = encodeBase64Url(envelope);
  const fragmentBody = `genui=${b64}`;
  if (fragmentBody.length > maxHashBytes) {
    return Object.freeze({
      ok: false,
      hashLengthBytes: fragmentBody.length,
      shareHash: null,
      compressed: flags === GENUI_CODEC_FLAG_COMPRESSED,
      rawBytes: utf8.length,
      payloadBytes: payload.length,
      reason: 'HASH_BUDGET_EXCEEDED',
      promotionHint: 'use_genui_json_or_printout',
    });
  }

  return Object.freeze({
    ok: true,
    hashLengthBytes: fragmentBody.length,
    shareHash: `#${fragmentBody}`,
    compressed: flags === GENUI_CODEC_FLAG_COMPRESSED,
    rawBytes: utf8.length,
    payloadBytes: payload.length,
  });
}

function extractGenUiToken(hashOrFragment: string, maxHashBytes: number): string {
  if (typeof hashOrFragment !== 'string' || hashOrFragment.length === 0) {
    throw new GenUiCodecError('INVALID_PREFIX', 'Empty #genui= hash input.');
  }
  if (hashOrFragment.length > MAX_GENUI_COMBINED_HASH_LENGTH) {
    throw new GenUiCodecError(
      'HASH_BUDGET_EXCEEDED',
      `Combined hash length (${hashOrFragment.length}) exceeds ${MAX_GENUI_COMBINED_HASH_LENGTH} chars.`,
    );
  }
  const stripped = hashOrFragment.startsWith('#') ? hashOrFragment.slice(1) : hashOrFragment;
  const parts = stripped.split('&');
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith('genui=')) {
      if (parts[i].length > maxHashBytes) {
        throw new GenUiCodecError(
          'HASH_BUDGET_EXCEEDED',
          `#genui= fragment length (${parts[i].length}) exceeds ${maxHashBytes} chars.`,
        );
      }
      const token = parts[i].slice(6);
      if (token.length === 0) {
        throw new GenUiCodecError('GENUI_TRUNCATED', 'Empty genui= payload.');
      }
      return token;
    }
  }
  throw new GenUiCodecError('INVALID_PREFIX', 'Input must contain a genui=<payload> fragment.');
}

interface ParsedEnvelope {
  readonly compressed: boolean;
  readonly payload: Uint8Array;
  readonly maxAllowedInflated: number;
}

function parseEnvelopePreDecompress(
  hashOrFragment: string,
  maxHashBytes: number,
  maxInflatedBytes: number,
): ParsedEnvelope {
  const token = extractGenUiToken(hashOrFragment, maxHashBytes);
  const bytes = decodeBase64Url(token);
  if (bytes.length < GENUI_CODEC_HEADER_BYTES) {
    throw new GenUiCodecError('GENUI_TRUNCATED', 'Envelope shorter than 10-byte integrity header.');
  }
  if (bytes[0] !== GENUI_CODEC_MAGIC_0 || bytes[1] !== GENUI_CODEC_MAGIC_1) {
    throw new GenUiCodecError('INVALID_MAGIC', 'Missing "GU" GenUI codec magic bytes.');
  }
  if (bytes[2] !== GENUI_CODEC_VERSION) {
    throw new GenUiCodecError('UNSUPPORTED_VERSION', `Unsupported GenUI codec version ${bytes[2]}.`);
  }
  const flags = bytes[3];
  if (flags !== 0 && flags !== GENUI_CODEC_FLAG_COMPRESSED) {
    throw new GenUiCodecError('INVALID_FLAGS', `Unsupported GenUI codec flags 0x${flags.toString(16)}.`);
  }
  const expectedLen = (bytes[4] << 8) | bytes[5];
  const expectedCrc =
    ((bytes[6] << 24) | (bytes[7] << 16) | (bytes[8] << 8) | bytes[9]) >>> 0;
  const payload = bytes.subarray(GENUI_CODEC_HEADER_BYTES);
  if (payload.length !== expectedLen) {
    throw new GenUiCodecError(
      'GENUI_TRUNCATED',
      `Payload length mismatch (${payload.length} received vs ${expectedLen} expected).`,
    );
  }
  const actualCrc = crc32Bytes(payload);
  if (actualCrc !== expectedCrc) {
    throw new GenUiCodecError(
      'CRC32_MISMATCH',
      `Payload CRC-32 mismatch (0x${actualCrc.toString(16)} vs 0x${expectedCrc.toString(16)}).`,
    );
  }
  const maxAllowedInflated = Math.min(
    maxInflatedBytes,
    Math.max(4_096, payload.length * MAX_GENUI_EXPANSION_RATIO),
  );
  return {
    compressed: flags === GENUI_CODEC_FLAG_COMPRESSED,
    payload,
    maxAllowedInflated,
  };
}

export interface DecodeGenUiHashOptions {
  readonly maxHashBytes?: number;
  readonly maxInflatedBytes?: number;
  readonly allowRamOnlyTainted?: boolean;
}

function finalizeDecodedBytes(
  rawUtf8: Uint8Array,
  allowRamOnlyTainted: boolean,
): GenUiSceneV1 {
  let jsonText: string;
  try {
    jsonText = decodeUtf8Bytes(rawUtf8);
  } catch (err) {
    throw new GenUiCodecError('INVALID_UTF8', err instanceof Error ? err.message : String(err));
  }
  let scene: GenUiSceneV1;
  try {
    scene = parseGenUiSceneJson(jsonText);
  } catch (err) {
    throw new GenUiCodecError('INVALID_SCENE', err instanceof Error ? err.message : String(err));
  }
  let conduct: ReturnType<typeof auditGenUiConduct>;
  try {
    conduct = auditGenUiConduct(scene);
  } catch (err) {
    throw new GenUiCodecError(
      'CONDUCT_BLOCKED',
      err instanceof Error ? err.message : String(err),
    );
  }
  if (!conduct.ok) {
    throw new GenUiCodecError(
      'CONDUCT_BLOCKED',
      `Decoded scene blocked by conduct audit: ${conduct.findings.map(f => f.code).join(', ')}.`,
    );
  }
  try {
    return scrubSceneForPrivacy(scene, {
      includePrivateCoords: false,
      allowRamOnlyTainted,
    });
  } catch (err) {
    throw new GenUiCodecError('PRIVACY_BLOCKED', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Synchronously decode and verify a `#genui=` hash link with pre-decompression truncation/CRC-32
 * verification and fail-closed `48x` / `64 KiB` raw-DEFLATE decompression-bomb protection.
 */
export function decodeGenUiHash(
  hashOrFragment: string,
  options: DecodeGenUiHashOptions = {},
): GenUiSceneV1 {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new GenUiCodecError('INVALID_SCENE', 'decodeGenUiHash options must be a plain object.');
  }
  const maxHashBytes = options.maxHashBytes === undefined ? MAX_GENUI_HASH_BYTES : options.maxHashBytes;
  if (!Number.isInteger(maxHashBytes) || maxHashBytes < 64 || maxHashBytes > MAX_GENUI_COMBINED_HASH_LENGTH) {
    throw new GenUiCodecError(
      'HASH_BUDGET_EXCEEDED',
      `maxHashBytes must be an integer in [64, ${MAX_GENUI_COMBINED_HASH_LENGTH}].`,
    );
  }
  const maxInflatedBytes =
    options.maxInflatedBytes === undefined ? MAX_GENUI_INFLATED_BYTES : options.maxInflatedBytes;
  if (!Number.isInteger(maxInflatedBytes) || maxInflatedBytes < 1_024 || maxInflatedBytes > MAX_GENUI_FILE_INFLATED_BYTES) {
    throw new GenUiCodecError('DEFLATE_BOMB_REJECTED', 'maxInflatedBytes outside allowed ceiling.');
  }

  const env = parseEnvelopePreDecompress(hashOrFragment, maxHashBytes, maxInflatedBytes);
  let inflated: Uint8Array;
  if (!env.compressed) {
    if (env.payload.length > env.maxAllowedInflated) {
      throw new GenUiCodecError('DEFLATE_BOMB_REJECTED', 'Uncompressed payload exceeds maxAllowedInflated.');
    }
    inflated = env.payload;
  } else {
    try {
      inflated = inflateRaw(env.payload, env.maxAllowedInflated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('exceeds limit')) {
        throw new GenUiCodecError(
          'DEFLATE_BOMB_REJECTED',
          `Raw-DEFLATE stream exceeded bounded ceiling (${env.maxAllowedInflated} B; <= ${MAX_GENUI_EXPANSION_RATIO}x ratio).`,
        );
      }
      throw new GenUiCodecError('INVALID_DEFLATE', msg);
    }
  }
  return finalizeDecodedBytes(inflated, options.allowRamOnlyTainted === true);
}

interface DecompressionStreamCtor {
  new (format: string): {
    readonly writable: {
      getWriter(): {
        write(chunk: Uint8Array): Promise<void>;
        close(): Promise<void>;
        abort(reason?: unknown): Promise<void>;
      };
    };
    readonly readable: {
      getReader(): {
        read(): Promise<{ readonly done: boolean; readonly value?: Uint8Array }>;
        cancel(reason?: unknown): Promise<void>;
      };
    };
  };
}

/**
 * Async streaming decoder using Web `DecompressionStream('deflate-raw')` with chunk-by-chunk
 * decompression-bomb cancellation (`reader.cancel('GENUI_DEFLATE_BOMB')`), falling back cleanly
 * to pure-TS `inflateRaw`.
 */
export async function decodeGenUiHashAsync(
  hashOrFragment: string,
  options: DecodeGenUiHashOptions = {},
): Promise<GenUiSceneV1> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new GenUiCodecError('INVALID_SCENE', 'decodeGenUiHashAsync options must be a plain object.');
  }
  const maxHashBytes = options.maxHashBytes === undefined ? MAX_GENUI_HASH_BYTES : options.maxHashBytes;
  if (!Number.isInteger(maxHashBytes) || maxHashBytes < 64 || maxHashBytes > MAX_GENUI_COMBINED_HASH_LENGTH) {
    throw new GenUiCodecError(
      'HASH_BUDGET_EXCEEDED',
      `maxHashBytes must be an integer in [64, ${MAX_GENUI_COMBINED_HASH_LENGTH}].`,
    );
  }
  const maxInflatedBytes =
    options.maxInflatedBytes === undefined ? MAX_GENUI_INFLATED_BYTES : options.maxInflatedBytes;
  if (!Number.isInteger(maxInflatedBytes) || maxInflatedBytes < 1_024 || maxInflatedBytes > MAX_GENUI_FILE_INFLATED_BYTES) {
    throw new GenUiCodecError('DEFLATE_BOMB_REJECTED', 'maxInflatedBytes outside allowed ceiling.');
  }

  const env = parseEnvelopePreDecompress(hashOrFragment, maxHashBytes, maxInflatedBytes);
  if (!env.compressed) {
    if (env.payload.length > env.maxAllowedInflated) {
      throw new GenUiCodecError('DEFLATE_BOMB_REJECTED', 'Uncompressed payload exceeds maxAllowedInflated.');
    }
    return finalizeDecodedBytes(env.payload, options.allowRamOnlyTainted === true);
  }

  const g = globalThis as { readonly DecompressionStream?: DecompressionStreamCtor };
  if (typeof g.DecompressionStream === 'function') {
    let ds: InstanceType<DecompressionStreamCtor> | null = null;
    try {
      ds = new g.DecompressionStream('deflate-raw');
    } catch {
      ds = null;
    }
    if (ds !== null) {
      const writer = ds.writable.getWriter();
      const reader = ds.readable.getReader();
      const writePromise = writer
        .write(env.payload)
        .then(() => writer.close())
        .catch(() => {
          // Swallow write-side abort error when reader cancels bomb early.
        });

      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for (;;) {
          const step = await reader.read();
          if (step.done) break;
          const chunk = step.value;
          if (!chunk || chunk.byteLength === 0) continue;
          total += chunk.byteLength;
          if (total > env.maxAllowedInflated) {
            await reader.cancel('GENUI_DEFLATE_BOMB').catch(() => undefined);
            await writer.abort('GENUI_DEFLATE_BOMB').catch(() => undefined);
            await writePromise;
            throw new GenUiCodecError(
              'DEFLATE_BOMB_REJECTED',
              `Streaming raw-DEFLATE exceeded bounded ceiling (${env.maxAllowedInflated} B; <= ${MAX_GENUI_EXPANSION_RATIO}x ratio).`,
            );
          }
          chunks.push(chunk);
        }
        await writePromise;
      } catch (err) {
        if (err instanceof GenUiCodecError) throw err;
        throw new GenUiCodecError('INVALID_DEFLATE', err instanceof Error ? err.message : String(err));
      }

      const merged = new Uint8Array(total);
      let off = 0;
      for (let i = 0; i < chunks.length; i++) {
        merged.set(chunks[i], off);
        off += chunks[i].byteLength;
      }
      return finalizeDecodedBytes(merged, options.allowRamOnlyTainted === true);
    }
  }

  return decodeGenUiHash(hashOrFragment, options);
}
