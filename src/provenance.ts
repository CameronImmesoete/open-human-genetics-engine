/**
 * Deterministic W3C PROV-DM JSON-LD (`prov.jsonld`) and RO-Crate 1.1 (`ro-crate-metadata.json`)
 * reproducibility envelope builder and verifier for `open-human-genetics-engine`.
 *
 * Strictly pure TypeScript, zero runtime dependencies, G25-free (zero imports of `datasets.js`
 * or `shard*.js`), `0 B` eager root FLJS delta (loaded lazily via `./provenance`), and
 * fail-closed against personal OS paths, emails, secrets, raw genomic payloads, non-finite
 * numbers, and prototype-pollution keys.
 */

import { G25_ENGINE_MANIFEST } from './manifest.js';
import { M89_SHARD_MANIFEST } from './m89Manifest.js';
import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';

export const PROVENANCE_ENVELOPE_SCHEMA_VERSION = 'ohge-prov/1.0' as const;
export const W3C_PROV_DM_SPEC_URL = 'https://www.w3.org/TR/prov-dm/' as const;
export const RO_CRATE_1_1_CONTEXT_URL = 'https://w3id.org/ro/crate/1.1/context' as const;
export const RO_CRATE_1_1_EXTENDED_CONTEXT = Object.freeze([
  RO_CRATE_1_1_CONTEXT_URL,
  Object.freeze({ sha256: 'http://schema.org/sha256' as const }),
] as const);
export const RO_CRATE_1_1_CONFORMS_TO_URL = 'https://w3id.org/ro/crate/1.1' as const;
export const DEFAULT_PROVENANCE_TIMESTAMP_UTC = '1970-01-01T00:00:00Z' as const;
export const MAX_CANONICAL_DEPTH = 64 as const;
export const MAX_SANITIZED_STRING_LENGTH = 512 as const;

export type ProvenanceSurface = 'cli' | 'mcp' | 'library';
export type ProvenanceFormat = 'both' | 'prov' | 'rocrate';
export type ProvenanceTimestampMode = 'explicit_utc' | 'deterministic_epoch';

export interface CorpusManifestSnapshot {
  readonly schemaVersion: string;
  readonly deliveryTier: string;
  readonly aadrRelease: string;
  readonly aadrDoi: string;
  readonly aadrLicense: string;
  readonly aadrMd5: string;
  readonly openPca25BasisId: string;
  readonly openPca25BasisSha256: string;
  readonly m89TotalShards: number;
  readonly m89TotalUniqueCohorts: number;
  readonly m89TotalUniqueIndividuals: number;
  readonly m89SharedDictSha256: string;
  readonly extraDigests?: Readonly<Record<string, string>>;
  readonly corpusManifestSha256: string;
}

export interface ProvenanceEngineInfo {
  readonly packageName: string;
  readonly version: string;
  readonly license: 'Apache-2.0';
  readonly licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0';
  readonly spdxLicenseUrl: 'https://spdx.org/licenses/Apache-2.0';
  readonly repositoryUrl: string;
  readonly executionModel: string;
}

export interface W3cProvJsonLd {
  readonly '@context': {
    readonly '@version': 1.1;
    readonly prov: 'http://www.w3.org/ns/prov#';
    readonly xsd: 'http://www.w3.org/2001/XMLSchema#';
    readonly schema: 'https://schema.org/';
    readonly ohge: 'https://immesoete.cam/genetics/ns/prov#';
    readonly 'ohge:parameters': {
      readonly '@id': 'https://immesoete.cam/genetics/ns/prov#parameters';
      readonly '@type': '@json';
    };
    readonly 'ohge:solverParameters': {
      readonly '@id': 'https://immesoete.cam/genetics/ns/prov#solverParameters';
      readonly '@type': '@json';
    };
  };
  readonly '@graph': readonly Readonly<Record<string, unknown>>[];
}

export interface RoCrateMetadataJson {
  readonly '@context': readonly [typeof RO_CRATE_1_1_CONTEXT_URL, { readonly sha256: 'http://schema.org/sha256' }];
  readonly '@graph': readonly Readonly<Record<string, unknown>>[];
}

export interface OhgeProvenanceEnvelope {
  readonly schemaVersion: typeof PROVENANCE_ENVELOPE_SCHEMA_VERSION;
  readonly runId: string;
  readonly surface: ProvenanceSurface;
  readonly operation: string;
  readonly generatedAtUtc: string;
  readonly timestampMode: ProvenanceTimestampMode;
  readonly engine: ProvenanceEngineInfo;
  readonly corpusManifest: CorpusManifestSnapshot;
  readonly inputSha256: string;
  readonly outputSha256: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly solverParameters: Readonly<Record<string, unknown>>;
  readonly provJsonLd?: W3cProvJsonLd;
  readonly provJsonLdSha256: string;
  readonly roCrateMetadata?: RoCrateMetadataJson;
  readonly roCrateMetadataSha256: string;
}

export interface BuildProvenanceEnvelopeOptions {
  readonly surface: ProvenanceSurface;
  readonly operation: string;
  readonly parameters?: Readonly<Record<string, unknown>>;
  readonly solverParameters?: Readonly<Record<string, unknown>>;
  readonly outputPayload?: unknown;
  readonly outputSha256?: string;
  readonly generatedAtUtc?: string;
  readonly format?: ProvenanceFormat;
  readonly extraCorpusDigests?: Readonly<Record<string, string>>;
}

export interface ProvenanceVerificationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

const VALID_SURFACES = new Set<string>(['cli', 'mcp', 'library']);
const VALID_FORMATS = new Set<string>(['both', 'prov', 'rocrate']);
const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const OPERATION_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const UTC_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

/** Provenance meta-keys stripped from hashed analysis parameters so opting in never perturbs inputSha256. */
const META_PARAMETER_KEYS = new Set<string>([
  'includeProvenance',
  'provenanceFormat',
  'provenanceTimestamp',
  'prov-out',
  'provOut',
  'prov-format',
  'provFormat',
  'prov-timestamp',
  'provTimestamp',
  'allowed-root',
  'allowedRoot',
]);

/** Keys that may carry local file paths, raw genomic payloads, or PII/credentials and must be digest-redacted. */
const SENSITIVE_PARAMETER_KEYS = new Set<string>([
  'anchors',
  'apiKey',
  'api_key',
  'authorization',
  'child',
  'content',
  'coordinates',
  'coords',
  'email',
  'evalText',
  'evecText',
  'father',
  'femaleGenotypes',
  'file',
  'filePath',
  'filepath',
  'genomeText',
  'genotypes',
  'input',
  'kit',
  'kitNumber',
  'maleGenotypes',
  'mother',
  'out',
  'output',
  'outputPath',
  'parentA',
  'parentB',
  'password',
  'path',
  'primary',
  'primary-label',
  'primaryLabel',
  'rawText',
  'relative',
  'relative-label',
  'relativeLabel',
  'rsids',
  'sample',
  'sample-id',
  'sampleId',
  'samples',
  'secret',
  'segments',
  'segments-json',
  'snps',
  'target',
  'targetCoords',
  'text',
  'token',
  'tsvText',
  'unlocked',
  'unlockedRsids',
  'user',
  'username',
  'variants',
  'vcf',
]);

/** Canonical solver/model parameter keys extracted into `solverParameters` for reproducible model audits. */
const SOLVER_PARAMETER_KEYS = new Set<string>([
  'adc',
  'add',
  'addedGroups',
  'alpha',
  'ancestryGroup',
  'attestation',
  'basis',
  'bootstrapReplicates',
  'category',
  'chrm',
  'chry',
  'date',
  'distancePriorLambda',
  'distancePriorScale',
  'domain',
  'effectiveSizeNe',
  'enforce-chronology',
  'enforceChronology',
  'epoch',
  'era',
  'estimator',
  'evidenceTier',
  'exclude',
  'excludedGroups',
  'extended',
  'folds',
  'format',
  'from',
  'fromEpoch',
  'generations',
  'geodesicPriorLambda',
  'granularity',
  'group',
  'group-by',
  'groupBy',
  'horizon',
  'include-periphery',
  'include-prehistoric',
  'include-quarantined',
  'include-strata',
  'includePeriphery',
  'includePrehistoric',
  'includeQuarantined',
  'includeStrata',
  'k',
  'kind',
  'knownGroupPinning',
  'lambda',
  'limit',
  'max-dist',
  'maxDistance',
  'maxGhostSuggestions',
  'maxSources',
  'method',
  'metric',
  'migrationRate',
  'minSnps',
  'mode',
  'model',
  'modern-era',
  'modernEra',
  'non-clinical',
  'nonClinical',
  'period',
  'permutations',
  'pinKnownGroups',
  'population-layer',
  'populationLayer',
  'preset',
  'range',
  'region',
  'rightOutgroups',
  'rings',
  'scale-mode',
  'scaleMode',
  'scope',
  'seed',
  'slice',
  'smoothnessPenalty',
  'sort',
  'source',
  'source-basis',
  'sourceBasis',
  'subtract',
  'subtractGroup',
  'theme',
  'tier',
  'tikhonovLambda',
  'time',
  'timeGenerations',
  'to',
  'toEpoch',
  'top',
  'topK',
  'track',
  'year',
]);

const WIN_DRIVE_PATH_RE = new RegExp(['^[A-Za-z]:', '[\\\\/]'].join(''));
const WIN_EXTENDED_OR_UNC_RE = new RegExp(['^(?:\\\\\\\\', '|//)(?:[?.][\\\\/]|[^\\\\/\\s]+[\\\\/])'].join(''));
const EMBEDDED_USER_PATH_RE = new RegExp(
  [
    '(?:^|[\\s"\'`(=,:;[{])(?:',
    '[A-Za-z]:(?:\\\\{1,2}|\\/)[^\\s"\'`,;)\\]}]+',
    '|\\\\\\\\[^\\\\\\s]+\\\\[^\\\\\\s]+',
    '|\\/(?:U', 'sers|h', 'ome|root|var|tmp|private|etc|opt|mnt|Volumes)\\/[^\\s"\'`,;)\\]}]+',
    ')',
  ].join(''),
  'i',
);
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const SECRET_PREFIX_RE = new RegExp(
  [
    '(?:-----BEGIN [A-Z ]*PRIVATE ', 'KEY-----',
    '|\\b(?:gh', '[pousr]_[A-Za-z0-9_]{20,}|github_', 'pat_[A-Za-z0-9_]{20,})',
    '|\\b(?:AK', 'IA|AS', 'IA)[0-9A-Z]{16}\\b',
    '|\\bsk', '-(?:ant-api\\d+-|proj-)?[A-Za-z0-9_-]{20,}\\b',
    '|\\b(?:np', 'm_|py', 'pi-|xox', '[baprs]-)[A-Za-z0-9_-]{10,})',
  ].join(''),
);

function encodeUtf8(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xd800 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

/** Pure-TS synchronous SHA-256 over a UTF-8 string returning a 64-char lowercase hex digest. */
export function sha256Utf8Hex(text: string): string {
  if (typeof text !== 'string') {
    throw new TypeError('sha256Utf8Hex requires a string input.');
  }
  return bytesToHex(sha256BytesSync(encodeUtf8(text)));
}

function normalizeAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && Object.is(value, -0)) {
      return 0 as unknown as T;
    }
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = normalizeAndFreeze(value[i]);
    }
    return Object.freeze(value);
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    obj[key] = normalizeAndFreeze(obj[key]);
  }
  return Object.freeze(value);
}

function canonicalizeInner(value: unknown, depth: number, seen: Set<object>): string {
  if (depth > MAX_CANONICAL_DEPTH) {
    throw new RangeError(`Canonical JSON nesting depth exceeds maximum (${MAX_CANONICAL_DEPTH}).`);
  }
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'string') return JSON.stringify(value);
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) {
      throw new RangeError(`Cannot canonicalize non-finite number (${String(n)}).`);
    }
    return Object.is(n, -0) ? '0' : JSON.stringify(n);
  }
  if (t === 'bigint') {
    return JSON.stringify((value as bigint).toString(10));
  }
  if (t !== 'object') {
    throw new TypeError(`Unsupported value type "${t}" in canonical JSON serialization.`);
  }
  const obj = value as object;
  if (seen.has(obj)) {
    throw new RangeError('Circular reference detected during canonical JSON serialization.');
  }
  seen.add(obj);
  try {
    if (ArrayBuffer.isView(obj)) {
      const iterable = obj instanceof DataView
        ? new Uint8Array(obj.buffer, obj.byteOffset, obj.byteLength)
        : (obj as unknown as ArrayLike<number | bigint>);
      const arr = Array.from(iterable);
      const parts = new Array<string>(arr.length);
      for (let i = 0; i < arr.length; i++) {
        parts[i] = canonicalizeInner(arr[i], depth + 1, seen);
      }
      return `[${parts.join(',')}]`;
    }
    if (Array.isArray(obj)) {
      const parts = new Array<string>(obj.length);
      for (let i = 0; i < obj.length; i++) {
        const item = obj[i];
        parts[i] = item === undefined ? 'null' : canonicalizeInner(item, depth + 1, seen);
      }
      return `[${parts.join(',')}]`;
    }
    const rec = obj as Record<string, unknown>;
    const keys = Object.keys(rec).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs: string[] = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (FORBIDDEN_KEYS.has(k)) {
        throw new RangeError(`Forbidden prototype key "${k}" rejected during canonicalization.`);
      }
      const v = rec[k];
      if (v === undefined) continue;
      pairs.push(`${JSON.stringify(k)}:${canonicalizeInner(v, depth + 1, seen)}`);
    }
    return `{${pairs.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

/** Deterministic canonical JSON string (sorted keys, `-0 -> 0`, non-finite & cycle rejection). */
export function canonicalizeJson(value: unknown): string {
  return canonicalizeInner(value, 0, new Set<object>());
}

/** Compute deterministic 64-hex SHA-256 of any JSON-compatible value via canonical JSON. */
export function hashCanonicalValue(value: unknown): string {
  return sha256Utf8Hex(canonicalizeJson(value));
}

/** Validate an RFC 3339 UTC timestamp string (strict calendar check) or return deterministic epoch. */
export function normalizeProvenanceTimestamp(raw?: string): {
  readonly generatedAtUtc: string;
  readonly timestampMode: ProvenanceTimestampMode;
} {
  if (raw === undefined) {
    return Object.freeze({
      generatedAtUtc: DEFAULT_PROVENANCE_TIMESTAMP_UTC,
      timestampMode: 'deterministic_epoch' as const,
    });
  }
  if (typeof raw !== 'string') {
    throw new RangeError('Provenance timestamp must be an RFC 3339 UTC string (YYYY-MM-DDTHH:MM:SSZ).');
  }
  const trimmed = raw.trim();
  const m = UTC_ISO_RE.exec(trimmed);
  if (!m) {
    throw new RangeError(
      `Invalid provenance timestamp "${trimmed}": expected strict RFC 3339 UTC (YYYY-MM-DDTHH:MM:SSZ).`,
    );
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    throw new RangeError(`Out-of-range calendar components in provenance timestamp "${trimmed}".`);
  }
  const d = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (
    !Number.isFinite(d.getTime()) ||
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day ||
    d.getUTCHours() !== hour ||
    d.getUTCMinutes() !== minute ||
    d.getUTCSeconds() !== second
  ) {
    throw new RangeError(`Non-existent calendar date in provenance timestamp "${trimmed}".`);
  }
  const frac = m[7] ? `.${m[7].padEnd(3, '0')}` : '';
  const canonical = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${frac}Z`;
  return Object.freeze({
    generatedAtUtc: canonical,
    timestampMode: 'explicit_utc' as const,
  });
}

function isSensitiveOrPathString(value: string): 'path' | 'email' | 'secret' | 'oversized' | null {
  if (SECRET_PREFIX_RE.test(value)) return 'secret';
  if (EMAIL_RE.test(value)) return 'email';
  if (WIN_DRIVE_PATH_RE.test(value) || WIN_EXTENDED_OR_UNC_RE.test(value) || EMBEDDED_USER_PATH_RE.test(value)) {
    return 'path';
  }
  if (value.length > MAX_SANITIZED_STRING_LENGTH) return 'oversized';
  return null;
}

function makeRedactedDigest(kind: string, value: unknown): Record<string, unknown> {
  const canonical = typeof value === 'string' ? value : canonicalizeJson(value);
  return {
    redacted: true,
    kind,
    byteLength: encodeUtf8(canonical).length,
    sha256: sha256Utf8Hex(canonical),
  };
}

function sanitizeValue(value: unknown, keyHint: string, depth: number, seen: Set<object>): unknown {
  if (depth > MAX_CANONICAL_DEPTH) {
    throw new RangeError(`Parameter nesting depth exceeds maximum (${MAX_CANONICAL_DEPTH}).`);
  }
  if (value === null || value === undefined) return null;
  const lowerKey = keyHint.toLowerCase();
  if (
    SENSITIVE_PARAMETER_KEYS.has(keyHint) ||
    SENSITIVE_PARAMETER_KEYS.has(lowerKey) ||
    lowerKey.endsWith('filepath') ||
    lowerKey.endsWith('file') ||
    lowerKey.endsWith('path') ||
    lowerKey.endsWith('secret') ||
    lowerKey.endsWith('token') ||
    lowerKey.endsWith('text') ||
    lowerKey.endsWith('genotypes') ||
    lowerKey.endsWith('variants') ||
    lowerKey.endsWith('rsids') ||
    lowerKey.endsWith('segments')
  ) {
    return makeRedactedDigest('content_digest', value);
  }
  const t = typeof value;
  if (t === 'boolean') return value;
  if (t === 'bigint') return (value as bigint).toString(10);
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) {
      throw new RangeError(`Non-finite numeric parameter for "${keyHint || 'root'}".`);
    }
    return Object.is(n, -0) ? 0 : n;
  }
  if (t === 'string') {
    const s = value as string;
    const redactionKind = isSensitiveOrPathString(s);
    if (redactionKind !== null) {
      return makeRedactedDigest(`${redactionKind}_digest`, s);
    }
    return s;
  }
  if (t !== 'object') {
    throw new TypeError(`Unsupported parameter type "${t}" for "${keyHint || 'root'}".`);
  }
  const obj = value as object;
  if (seen.has(obj)) {
    throw new RangeError('Circular reference detected in provenance parameters.');
  }
  seen.add(obj);
  try {
    if (ArrayBuffer.isView(obj)) {
      return makeRedactedDigest('typed_array_digest', obj);
    }
    if (Array.isArray(obj)) {
      if (obj.length > 128) {
        return makeRedactedDigest('array_digest', obj);
      }
      return obj.map(item => sanitizeValue(item, '', depth + 1, seen));
    }
    const rec = obj as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const keys = Object.keys(rec).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (FORBIDDEN_KEYS.has(k)) {
        throw new RangeError(`Forbidden prototype key "${k}" rejected in provenance parameters.`);
      }
      if (depth === 0 && META_PARAMETER_KEYS.has(k)) continue;
      const v = rec[k];
      if (v === undefined) continue;
      out[k] = sanitizeValue(v, k, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Sanitize caller parameters for public Apache-2.0 reproducibility envelopes:
 * strips provenance meta-flags, rejects prototype-pollution keys and non-finite floats,
 * and replaces OS paths, emails, secrets, and raw genomic inputs with deterministic SHA-256 digests.
 */
export function sanitizeProvenanceParameters(
  rawParameters?: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  if (rawParameters === undefined) {
    return Object.freeze({});
  }
  if (rawParameters === null || typeof rawParameters !== 'object' || Array.isArray(rawParameters)) {
    throw new TypeError('Provenance parameters must be a plain object.');
  }
  const sanitized = sanitizeValue(rawParameters, '', 0, new Set<object>()) as Record<string, unknown>;
  return normalizeAndFreeze(sanitized);
}

let cachedDefaultCorpusSnapshot: CorpusManifestSnapshot | null = null;

/**
 * Build a deterministic SHA-256 snapshot of the active engine reference corpus manifest
 * (`OHGE_ENGINE_MANIFEST` + `M89_SHARD_MANIFEST` OpenPCA-25 basis, shared dictionary, and all 86 shards).
 */
export function buildCorpusManifestSnapshot(
  extraCorpusDigests?: Readonly<Record<string, string>>,
): CorpusManifestSnapshot {
  if (extraCorpusDigests === undefined && cachedDefaultCorpusSnapshot !== null) {
    return cachedDefaultCorpusSnapshot;
  }
  let normalizedExtras: Record<string, string> | undefined;
  if (extraCorpusDigests !== undefined) {
    if (extraCorpusDigests === null || typeof extraCorpusDigests !== 'object' || Array.isArray(extraCorpusDigests)) {
      throw new TypeError('extraCorpusDigests must be a plain object mapping artifact IDs to 64-hex SHA-256 digests.');
    }
    normalizedExtras = {};
    const keys = Object.keys(extraCorpusDigests).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (FORBIDDEN_KEYS.has(k) || !k.trim()) {
        throw new RangeError(`Invalid extraCorpusDigests key "${k}".`);
      }
      const digest = extraCorpusDigests[k];
      if (typeof digest !== 'string' || !SHA256_HEX_RE.test(digest)) {
        throw new RangeError(`Invalid SHA-256 hex digest for extraCorpusDigests["${k}"].`);
      }
      normalizedExtras[k] = digest;
    }
  }

  const sortedShards = M89_SHARD_MANIFEST.shards
    .map(s => `${s.shardPath}:${s.sha256File}`)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const basisId = M89_SHARD_MANIFEST.openPca25Basis?.paneReferencePanelId ?? 'openpca25_1kgp_hgdp_sgdp_v1';
  const basisSha = M89_SHARD_MANIFEST.openPca25Basis?.paneBasisSha256 ?? '';
  const sharedDictSha = M89_SHARD_MANIFEST.sharedDict.sha256File;

  const manifestMaterial: Record<string, unknown> = {
    aadrDoi: G25_ENGINE_MANIFEST.aadrProvenance.doi,
    aadrMd5: G25_ENGINE_MANIFEST.aadrProvenance.md5,
    deliveryTier: M89_SHARD_MANIFEST.deliveryTier,
    openPca25BasisId: basisId,
    openPca25BasisSha256: basisSha,
    schemaVersion: M89_SHARD_MANIFEST.schemaVersion,
    sharedDictSha256: sharedDictSha,
    shards: sortedShards,
  };
  if (normalizedExtras && Object.keys(normalizedExtras).length > 0) {
    manifestMaterial.extraDigests = normalizedExtras;
  }

  const snapshot: CorpusManifestSnapshot = {
    schemaVersion: M89_SHARD_MANIFEST.schemaVersion,
    deliveryTier: M89_SHARD_MANIFEST.deliveryTier,
    aadrRelease: G25_ENGINE_MANIFEST.aadrProvenance.release,
    aadrDoi: G25_ENGINE_MANIFEST.aadrProvenance.doi,
    aadrLicense: G25_ENGINE_MANIFEST.aadrProvenance.license,
    aadrMd5: G25_ENGINE_MANIFEST.aadrProvenance.md5,
    openPca25BasisId: basisId,
    openPca25BasisSha256: basisSha,
    m89TotalShards: M89_SHARD_MANIFEST.totalShards,
    m89TotalUniqueCohorts: M89_SHARD_MANIFEST.totalUniqueCohorts,
    m89TotalUniqueIndividuals: M89_SHARD_MANIFEST.totalUniqueIndividuals,
    m89SharedDictSha256: sharedDictSha,
    ...(normalizedExtras && Object.keys(normalizedExtras).length > 0 ? { extraDigests: normalizedExtras } : {}),
    corpusManifestSha256: hashCanonicalValue(manifestMaterial),
  };

  const frozen = normalizeAndFreeze(snapshot);
  if (extraCorpusDigests === undefined) {
    cachedDefaultCorpusSnapshot = frozen;
  }
  return frozen;
}

function buildEngineInfo(): ProvenanceEngineInfo {
  return Object.freeze({
    packageName: G25_ENGINE_MANIFEST.packageName,
    version: G25_ENGINE_MANIFEST.version,
    license: 'Apache-2.0' as const,
    licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0' as const,
    spdxLicenseUrl: 'https://spdx.org/licenses/Apache-2.0' as const,
    repositoryUrl: G25_ENGINE_MANIFEST.targetRepositoryUrl,
    executionModel: G25_ENGINE_MANIFEST.executionModel,
  });
}

function extractSolverParameters(
  sanitizedParams: Readonly<Record<string, unknown>>,
  explicitSolverParams?: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(sanitizedParams)) {
    if (SOLVER_PARAMETER_KEYS.has(key)) {
      out[key] = sanitizedParams[key];
    }
  }
  if (explicitSolverParams !== undefined) {
    const cleanExplicit = sanitizeProvenanceParameters(explicitSolverParams);
    for (const key of Object.keys(cleanExplicit)) {
      out[key] = cleanExplicit[key];
    }
  }
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(out).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    sorted[k] = out[k];
  }
  return normalizeAndFreeze(sorted);
}

interface InternalEnvelopeFields {
  readonly runId: string;
  readonly surface: ProvenanceSurface;
  readonly operation: string;
  readonly generatedAtUtc: string;
  readonly timestampMode: ProvenanceTimestampMode;
  readonly engine: ProvenanceEngineInfo;
  readonly corpusManifest: CorpusManifestSnapshot;
  readonly inputSha256: string;
  readonly outputSha256: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly solverParameters: Readonly<Record<string, unknown>>;
}

function computeRunId(fields: Omit<InternalEnvelopeFields, 'runId' | 'parameters' | 'solverParameters'>): string {
  return hashCanonicalValue({
    corpusManifestSha256: fields.corpusManifest.corpusManifestSha256,
    engineVersion: fields.engine.version,
    generatedAtUtc: fields.generatedAtUtc,
    inputSha256: fields.inputSha256,
    operation: fields.operation,
    outputSha256: fields.outputSha256,
    schemaVersion: PROVENANCE_ENVELOPE_SCHEMA_VERSION,
    surface: fields.surface,
  }).slice(0, 32);
}

/** Build a self-contained W3C PROV-DM JSON-LD (`prov.jsonld`) document. */
export function buildW3cProvJsonLd(fields: InternalEnvelopeFields): W3cProvJsonLd {
  const agentId = `urn:ohge:agent:${fields.engine.packageName}@${fields.engine.version}`;
  const corpusId = `urn:ohge:corpus:${fields.corpusManifest.corpusManifestSha256}`;
  const inputId = `urn:ohge:input:${fields.inputSha256}`;
  const activityId = `urn:ohge:activity:${fields.runId}`;
  const outputId = `urn:ohge:output:${fields.outputSha256}`;
  const xsdTime = { '@value': fields.generatedAtUtc, '@type': 'xsd:dateTime' };

  const doc: W3cProvJsonLd = {
    '@context': {
      '@version': 1.1,
      prov: 'http://www.w3.org/ns/prov#',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      schema: 'https://schema.org/',
      ohge: 'https://immesoete.cam/genetics/ns/prov#',
      'ohge:parameters': {
        '@id': 'https://immesoete.cam/genetics/ns/prov#parameters',
        '@type': '@json',
      },
      'ohge:solverParameters': {
        '@id': 'https://immesoete.cam/genetics/ns/prov#solverParameters',
        '@type': '@json',
      },
    },
    '@graph': [
      {
        '@id': agentId,
        '@type': ['prov:SoftwareAgent', 'prov:Agent', 'schema:SoftwareApplication'],
        'schema:name': fields.engine.packageName,
        'schema:softwareVersion': fields.engine.version,
        'schema:license': fields.engine.licenseUrl,
        'schema:codeRepository': fields.engine.repositoryUrl,
        'ohge:executionModel': fields.engine.executionModel,
      },
      {
        '@id': corpusId,
        '@type': ['prov:Entity', 'schema:Dataset'],
        'schema:name': 'open-human-genetics-engine reference corpus manifest',
        'ohge:corpusManifestSha256': fields.corpusManifest.corpusManifestSha256,
        'ohge:aadrRelease': fields.corpusManifest.aadrRelease,
        'ohge:aadrDoi': fields.corpusManifest.aadrDoi,
        'ohge:aadrMd5': fields.corpusManifest.aadrMd5,
        'ohge:openPca25BasisId': fields.corpusManifest.openPca25BasisId,
        'ohge:openPca25BasisSha256': fields.corpusManifest.openPca25BasisSha256,
        'ohge:m89TotalShards': fields.corpusManifest.m89TotalShards,
        'ohge:m89TotalUniqueCohorts': fields.corpusManifest.m89TotalUniqueCohorts,
        'ohge:m89TotalUniqueIndividuals': fields.corpusManifest.m89TotalUniqueIndividuals,
        'ohge:m89SharedDictSha256': fields.corpusManifest.m89SharedDictSha256,
      },
      {
        '@id': inputId,
        '@type': ['prov:Entity'],
        'ohge:inputSha256': fields.inputSha256,
        'ohge:surface': fields.surface,
        'ohge:operation': fields.operation,
        'ohge:parameters': fields.parameters,
        'ohge:solverParameters': fields.solverParameters,
      },
      {
        '@id': activityId,
        '@type': ['prov:Activity'],
        'prov:startedAtTime': xsdTime,
        'prov:endedAtTime': xsdTime,
        'prov:wasAssociatedWith': { '@id': agentId },
        'prov:used': [{ '@id': inputId }, { '@id': corpusId }],
        'ohge:runId': fields.runId,
        'ohge:surface': fields.surface,
        'ohge:operation': fields.operation,
        'ohge:timestampMode': fields.timestampMode,
      },
      {
        '@id': outputId,
        '@type': ['prov:Entity'],
        'prov:wasGeneratedBy': { '@id': activityId },
        'prov:wasAttributedTo': { '@id': agentId },
        'prov:wasDerivedFrom': [{ '@id': inputId }, { '@id': corpusId }],
        'prov:generatedAtTime': xsdTime,
        'ohge:outputSha256': fields.outputSha256,
        'ohge:schemaVersion': PROVENANCE_ENVELOPE_SCHEMA_VERSION,
      },
    ],
  };

  return normalizeAndFreeze(doc);
}

/** Build a compliant RO-Crate 1.1 (`ro-crate-metadata.json`) descriptor linked to `prov.jsonld`. */
export function buildRoCrateMetadata(
  fields: InternalEnvelopeFields,
  provJsonLdSha256: string,
): RoCrateMetadataJson {
  if (!SHA256_HEX_RE.test(provJsonLdSha256)) {
    throw new RangeError('provJsonLdSha256 must be a 64-character lowercase hexadecimal SHA-256 digest.');
  }
  const softwareId = `${fields.engine.repositoryUrl}#v${fields.engine.version}`;
  const apacheId = fields.engine.spdxLicenseUrl;
  const cc0Id = 'https://spdx.org/licenses/CC0-1.0';
  const aadrDoiUrl = `https://doi.org/${fields.corpusManifest.aadrDoi}`;

  const doc: RoCrateMetadataJson = {
    '@context': RO_CRATE_1_1_EXTENDED_CONTEXT,
    '@graph': [
      {
        '@id': 'ro-crate-metadata.json',
        '@type': 'CreativeWork',
        conformsTo: { '@id': RO_CRATE_1_1_CONFORMS_TO_URL },
        about: { '@id': './' },
      },
      {
        '@id': './',
        '@type': 'Dataset',
        name: `${fields.engine.packageName} ${fields.surface}:${fields.operation} reproducibility crate`,
        description: `Deterministic RO-Crate 1.1 and W3C PROV-DM reproducibility envelope for ${fields.engine.packageName} v${fields.engine.version} (${fields.surface} ${fields.operation}, run ${fields.runId}).`,
        datePublished: fields.generatedAtUtc,
        identifier: `urn:ohge:run:${fields.runId}`,
        license: { '@id': apacheId },
        hasPart: [{ '@id': 'prov.jsonld' }, { '@id': 'result.json' }],
        mentions: [{ '@id': '#run-action' }],
      },
      {
        '@id': softwareId,
        '@type': 'SoftwareApplication',
        name: fields.engine.packageName,
        softwareVersion: fields.engine.version,
        url: fields.engine.repositoryUrl,
        license: { '@id': apacheId },
      },
      {
        '@id': '#corpus-manifest',
        '@type': 'Dataset',
        name: 'open-human-genetics-engine reference corpus manifest',
        version: fields.corpusManifest.schemaVersion,
        identifier: `sha256:${fields.corpusManifest.corpusManifestSha256}`,
        citation: aadrDoiUrl,
        license: { '@id': cc0Id },
      },
      {
        '@id': 'prov.jsonld',
        '@type': 'File',
        name: 'W3C PROV-DM JSON-LD Provenance Record',
        encodingFormat: 'application/ld+json',
        sha256: provJsonLdSha256,
        conformsTo: { '@id': W3C_PROV_DM_SPEC_URL },
      },
      {
        '@id': 'result.json',
        '@type': 'File',
        name: 'Analysis Result Payload Digest',
        encodingFormat: 'application/json',
        sha256: fields.outputSha256,
      },
      {
        '@id': '#run-action',
        '@type': 'CreateAction',
        name: `${fields.surface}:${fields.operation}`,
        actionStatus: { '@id': 'http://schema.org/CompletedActionStatus' },
        startTime: fields.generatedAtUtc,
        endTime: fields.generatedAtUtc,
        instrument: { '@id': softwareId },
        object: [{ '@id': '#corpus-manifest' }],
        result: [{ '@id': 'result.json' }, { '@id': 'prov.jsonld' }],
      },
      {
        '@id': apacheId,
        '@type': 'CreativeWork',
        name: 'Apache License 2.0',
        identifier: 'Apache-2.0',
        url: fields.engine.licenseUrl,
      },
      {
        '@id': cc0Id,
        '@type': 'CreativeWork',
        name: 'Creative Commons Zero v1.0 Universal',
        identifier: 'CC0-1.0',
        url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      },
    ],
  };

  return normalizeAndFreeze(doc);
}

/**
 * Build a complete, deep-frozen, deterministic reproducibility envelope containing
 * W3C PROV-DM JSON-LD (`prov.jsonld`) and RO-Crate 1.1 (`ro-crate-metadata.json`).
 */
export function buildProvenanceEnvelope(
  options: BuildProvenanceEnvelopeOptions,
): OhgeProvenanceEnvelope {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('buildProvenanceEnvelope requires an options object.');
  }
  if (!VALID_SURFACES.has(options.surface)) {
    throw new RangeError(`Invalid provenance surface "${String(options.surface)}": expected cli, mcp, or library.`);
  }
  if (typeof options.operation !== 'string' || !OPERATION_RE.test(options.operation)) {
    throw new RangeError(
      `Invalid provenance operation "${String(options.operation)}": expected 1..128 safe identifier characters.`,
    );
  }
  const format: ProvenanceFormat = options.format ?? 'both';
  if (!VALID_FORMATS.has(format)) {
    throw new RangeError(`Invalid provenance format "${String(format)}": expected both, prov, or rocrate.`);
  }

  let outputSha256: string;
  if (options.outputSha256 !== undefined) {
    if (typeof options.outputSha256 !== 'string' || !SHA256_HEX_RE.test(options.outputSha256)) {
      throw new RangeError('outputSha256 must be a 64-character lowercase hexadecimal SHA-256 digest.');
    }
    outputSha256 = options.outputSha256;
  } else if (options.outputPayload !== undefined) {
    outputSha256 = hashCanonicalValue(options.outputPayload);
  } else {
    throw new RangeError('buildProvenanceEnvelope requires either outputPayload or outputSha256.');
  }

  const { generatedAtUtc, timestampMode } = normalizeProvenanceTimestamp(options.generatedAtUtc);
  const parameters = sanitizeProvenanceParameters(options.parameters);
  const solverParameters = extractSolverParameters(parameters, options.solverParameters);
  const corpusManifest = buildCorpusManifestSnapshot(options.extraCorpusDigests);
  const engine = buildEngineInfo();

  const inputSha256 = hashCanonicalValue({
    operation: options.operation,
    parameters,
    solverParameters,
    surface: options.surface,
  });

  const runId = computeRunId({
    corpusManifest,
    engine,
    generatedAtUtc,
    inputSha256,
    operation: options.operation,
    outputSha256,
    surface: options.surface,
    timestampMode,
  });

  const internalFields: InternalEnvelopeFields = {
    runId,
    surface: options.surface,
    operation: options.operation,
    generatedAtUtc,
    timestampMode,
    engine,
    corpusManifest,
    inputSha256,
    outputSha256,
    parameters,
    solverParameters,
  };

  const provJsonLd = buildW3cProvJsonLd(internalFields);
  const provJsonLdSha256 = hashCanonicalValue(provJsonLd);
  const roCrateMetadata = buildRoCrateMetadata(internalFields, provJsonLdSha256);
  const roCrateMetadataSha256 = hashCanonicalValue(roCrateMetadata);

  const envelope: OhgeProvenanceEnvelope = {
    schemaVersion: PROVENANCE_ENVELOPE_SCHEMA_VERSION,
    runId,
    surface: options.surface,
    operation: options.operation,
    generatedAtUtc,
    timestampMode,
    engine,
    corpusManifest,
    inputSha256,
    outputSha256,
    parameters,
    solverParameters,
    ...(format === 'both' || format === 'prov' ? { provJsonLd } : {}),
    provJsonLdSha256,
    ...(format === 'both' || format === 'rocrate' ? { roCrateMetadata } : {}),
    roCrateMetadataSha256,
  };

  return normalizeAndFreeze(envelope);
}

const RUN_ID_RE = /^[0-9a-f]{32}$/;
const VALID_TIMESTAMP_MODES = new Set<string>(['explicit_utc', 'deterministic_epoch']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);
}

function scanLeafStringsForHygiene(value: unknown, depth: number, seen: Set<object>, errors: string[]): void {
  if (depth > MAX_CANONICAL_DEPTH) {
    errors.push(`Envelope nesting depth exceeds maximum (${MAX_CANONICAL_DEPTH}).`);
    return;
  }
  if (typeof value === 'string') {
    if (
      !/^(?:https?:\/\/|urn:|sha256:)/.test(value) &&
      (WIN_DRIVE_PATH_RE.test(value) ||
        WIN_EXTENDED_OR_UNC_RE.test(value) ||
        EMBEDDED_USER_PATH_RE.test(value) ||
        SECRET_PREFIX_RE.test(value) ||
        EMAIL_RE.test(value))
    ) {
      errors.push('Public hygiene violation: envelope contains an unredacted local OS path, email, or secret.');
    }
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const obj = value as object;
  if (seen.has(obj)) return;
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) scanLeafStringsForHygiene(obj[i], depth + 1, seen, errors);
      return;
    }
    const rec = obj as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (FORBIDDEN_KEYS.has(k)) {
        errors.push(`Forbidden prototype key "${k}" found in envelope.`);
        continue;
      }
      scanLeafStringsForHygiene(rec[k], depth + 1, seen, errors);
    }
  } finally {
    seen.delete(obj);
  }
}

/**
 * Independently verify an `OhgeProvenanceEnvelope` for mandatory field completeness,
 * deterministic W3C PROV-DM & RO-Crate 1.1 graph reconstruction & cryptographic equality,
 * public hygiene (zero leaked OS paths/emails/secrets), and optional match against an actual result payload.
 */
export function verifyProvenanceEnvelope(
  envelope: OhgeProvenanceEnvelope,
  outputPayload?: unknown,
): ProvenanceVerificationResult {
  const errors: string[] = [];
  if (!isPlainObject(envelope)) {
    return Object.freeze({ ok: false, errors: Object.freeze(['Envelope must be a non-null plain object.']) });
  }
  if (envelope.schemaVersion !== PROVENANCE_ENVELOPE_SCHEMA_VERSION) {
    errors.push(`Unsupported schemaVersion "${String(envelope.schemaVersion)}".`);
  }
  if (typeof envelope.runId !== 'string' || !RUN_ID_RE.test(envelope.runId)) {
    errors.push(`Invalid or missing runId "${String(envelope.runId)}".`);
  }
  if (!VALID_SURFACES.has(envelope.surface)) {
    errors.push(`Invalid surface "${String(envelope.surface)}".`);
  }
  if (typeof envelope.operation !== 'string' || !OPERATION_RE.test(envelope.operation)) {
    errors.push(`Invalid operation "${String(envelope.operation)}".`);
  }
  if (typeof envelope.generatedAtUtc !== 'string') {
    errors.push('Missing generatedAtUtc timestamp string.');
  } else {
    try {
      const norm = normalizeProvenanceTimestamp(envelope.generatedAtUtc);
      if (norm.generatedAtUtc !== envelope.generatedAtUtc) {
        errors.push(`Non-canonical generatedAtUtc "${envelope.generatedAtUtc}".`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (typeof envelope.timestampMode !== 'string' || !VALID_TIMESTAMP_MODES.has(envelope.timestampMode)) {
    errors.push(`Invalid or missing timestampMode "${String(envelope.timestampMode)}".`);
  }
  if (typeof envelope.inputSha256 !== 'string' || !SHA256_HEX_RE.test(envelope.inputSha256)) {
    errors.push('Invalid inputSha256 digest.');
  }
  if (typeof envelope.outputSha256 !== 'string' || !SHA256_HEX_RE.test(envelope.outputSha256)) {
    errors.push('Invalid outputSha256 digest.');
  }
  if (typeof envelope.provJsonLdSha256 !== 'string' || !SHA256_HEX_RE.test(envelope.provJsonLdSha256)) {
    errors.push('Invalid or missing provJsonLdSha256 digest.');
  }
  if (typeof envelope.roCrateMetadataSha256 !== 'string' || !SHA256_HEX_RE.test(envelope.roCrateMetadataSha256)) {
    errors.push('Invalid or missing roCrateMetadataSha256 digest.');
  }
  if (envelope.provJsonLd === undefined && envelope.roCrateMetadata === undefined) {
    errors.push('Envelope must include at least one of provJsonLd or roCrateMetadata.');
  }
  if (!isPlainObject(envelope.parameters)) {
    errors.push('Missing or non-object parameters section.');
  }
  if (!isPlainObject(envelope.solverParameters)) {
    errors.push('Missing or non-object solverParameters section.');
  }
  const hasValidEngine =
    isPlainObject(envelope.engine) &&
    typeof envelope.engine.packageName === 'string' &&
    typeof envelope.engine.version === 'string' &&
    envelope.engine.license === 'Apache-2.0' &&
    typeof envelope.engine.licenseUrl === 'string' &&
    typeof envelope.engine.spdxLicenseUrl === 'string' &&
    typeof envelope.engine.repositoryUrl === 'string' &&
    typeof envelope.engine.executionModel === 'string';
  if (!hasValidEngine) {
    errors.push('Missing or malformed engine provenance metadata.');
  }
  const hasValidCorpus =
    isPlainObject(envelope.corpusManifest) &&
    typeof envelope.corpusManifest.corpusManifestSha256 === 'string' &&
    SHA256_HEX_RE.test(envelope.corpusManifest.corpusManifestSha256) &&
    typeof envelope.corpusManifest.aadrDoi === 'string' &&
    typeof envelope.corpusManifest.schemaVersion === 'string';
  if (!hasValidCorpus) {
    errors.push('Missing or malformed corpusManifest section.');
  }

  if (outputPayload !== undefined) {
    try {
      const actualOutputSha = hashCanonicalValue(outputPayload);
      if (actualOutputSha !== envelope.outputSha256) {
        errors.push(`outputSha256 mismatch: expected ${envelope.outputSha256}, computed ${actualOutputSha}.`);
      }
    } catch (err) {
      errors.push(`Failed to hash outputPayload: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (isPlainObject(envelope.parameters) && isPlainObject(envelope.solverParameters)) {
    try {
      const expectedInputSha = hashCanonicalValue({
        operation: envelope.operation,
        parameters: envelope.parameters,
        solverParameters: envelope.solverParameters,
        surface: envelope.surface,
      });
      if (expectedInputSha !== envelope.inputSha256) {
        errors.push(`inputSha256 mismatch: expected ${envelope.inputSha256}, computed ${expectedInputSha}.`);
      }
    } catch (err) {
      errors.push(`Failed to rehash inputs: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (hasValidEngine && hasValidCorpus && typeof envelope.generatedAtUtc === 'string') {
    try {
      const expectedRunId = computeRunId({
        corpusManifest: envelope.corpusManifest,
        engine: envelope.engine,
        generatedAtUtc: envelope.generatedAtUtc,
        inputSha256: envelope.inputSha256,
        operation: envelope.operation,
        outputSha256: envelope.outputSha256,
        surface: envelope.surface,
        timestampMode: envelope.timestampMode,
      });
      if (expectedRunId !== envelope.runId) {
        errors.push(`runId mismatch: expected ${envelope.runId}, computed ${expectedRunId}.`);
      }
    } catch (err) {
      errors.push(`Failed to recompute runId: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Deterministically reconstruct expected W3C PROV-DM & RO-Crate 1.1 documents to defeat partial graph forgery.
  if (
    hasValidEngine &&
    hasValidCorpus &&
    isPlainObject(envelope.parameters) &&
    isPlainObject(envelope.solverParameters) &&
    typeof envelope.generatedAtUtc === 'string' &&
    typeof envelope.runId === 'string' &&
    typeof envelope.inputSha256 === 'string' &&
    typeof envelope.outputSha256 === 'string'
  ) {
    try {
      const rebuiltFields: InternalEnvelopeFields = {
        runId: envelope.runId,
        surface: envelope.surface,
        operation: envelope.operation,
        generatedAtUtc: envelope.generatedAtUtc,
        timestampMode: envelope.timestampMode,
        engine: envelope.engine,
        corpusManifest: envelope.corpusManifest,
        inputSha256: envelope.inputSha256,
        outputSha256: envelope.outputSha256,
        parameters: envelope.parameters,
        solverParameters: envelope.solverParameters,
      };
      const expectedProv = buildW3cProvJsonLd(rebuiltFields);
      const expectedProvSha = hashCanonicalValue(expectedProv);
      if (expectedProvSha !== envelope.provJsonLdSha256) {
        errors.push(`provJsonLdSha256 cross-link mismatch: expected ${expectedProvSha}, got ${envelope.provJsonLdSha256}.`);
      }
      if (envelope.provJsonLd !== undefined) {
        const suppliedProvSha = hashCanonicalValue(envelope.provJsonLd);
        if (suppliedProvSha !== envelope.provJsonLdSha256 || suppliedProvSha !== expectedProvSha) {
          errors.push('provJsonLd graph tampering or digest mismatch detected.');
        }
      }
      const expectedCrate = buildRoCrateMetadata(rebuiltFields, expectedProvSha);
      const expectedCrateSha = hashCanonicalValue(expectedCrate);
      if (expectedCrateSha !== envelope.roCrateMetadataSha256) {
        errors.push(`roCrateMetadataSha256 cross-link mismatch: expected ${expectedCrateSha}, got ${envelope.roCrateMetadataSha256}.`);
      }
      if (envelope.roCrateMetadata !== undefined) {
        const suppliedCrateSha = hashCanonicalValue(envelope.roCrateMetadata);
        if (suppliedCrateSha !== envelope.roCrateMetadataSha256 || suppliedCrateSha !== expectedCrateSha) {
          errors.push('roCrateMetadata graph tampering or digest mismatch detected.');
        }
      }
    } catch (err) {
      errors.push(`Failed to verify PROV/RO-Crate graph integrity: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    if (envelope.provJsonLd !== undefined) {
      try {
        if (hashCanonicalValue(envelope.provJsonLd) !== envelope.provJsonLdSha256) {
          errors.push('provJsonLdSha256 mismatch.');
        }
      } catch (err) {
        errors.push(`Malformed provJsonLd: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (envelope.roCrateMetadata !== undefined) {
      try {
        if (hashCanonicalValue(envelope.roCrateMetadata) !== envelope.roCrateMetadataSha256) {
          errors.push('roCrateMetadataSha256 mismatch.');
        }
      } catch (err) {
        errors.push(`Malformed roCrateMetadata: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  // Public hygiene walk across all leaf string values in the envelope
  try {
    canonicalizeJson(envelope);
    scanLeafStringsForHygiene(envelope, 0, new Set<object>(), errors);
  } catch (err) {
    errors.push(`Envelope serialization check failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export const MCP_PROVENANCE_SCHEMA_PROPERTIES = Object.freeze({
  includeProvenance: Object.freeze({
    type: 'boolean',
    description:
      'When true, attach deterministic W3C PROV-DM JSON-LD (prov.jsonld) and RO-Crate 1.1 (ro-crate-metadata.json) reproducibility envelopes under _provenance.',
  }),
  provenanceFormat: Object.freeze({
    type: 'string',
    enum: Object.freeze(['both', 'prov', 'rocrate']),
    description: 'Optional provenance envelope format when includeProvenance is true (default: "both").',
  }),
  provenanceTimestamp: Object.freeze({
    type: 'string',
    description:
      'Optional RFC 3339 UTC timestamp (YYYY-MM-DDTHH:MM:SSZ) when includeProvenance is true; omit for deterministic epoch timestamp.',
  }),
});

export interface ExtractedMcpProvenanceOptions {
  readonly includeProvenance: boolean;
  readonly format: ProvenanceFormat;
  readonly generatedAtUtc?: string;
  readonly cleanArgs: Record<string, unknown>;
}

/** Validate and strip opt-in provenance meta-arguments before dispatching any MCP tool. */
export function extractMcpProvenanceOptions(args: Readonly<Record<string, unknown>>): ExtractedMcpProvenanceOptions {
  if (!isPlainObject(args)) {
    throw new TypeError('MCP tool arguments must be a plain object.');
  }
  const rawInc = args.includeProvenance === undefined ? false : args.includeProvenance;
  if (typeof rawInc !== 'boolean') {
    throw new RangeError('Invalid "includeProvenance": expected a boolean.');
  }
  const rawFmt = args.provenanceFormat;
  const rawTs = args.provenanceTimestamp;
  if (!rawInc && (rawFmt !== undefined || rawTs !== undefined)) {
    throw new RangeError('"provenanceFormat" and "provenanceTimestamp" require "includeProvenance": true.');
  }
  if (rawFmt !== undefined && (typeof rawFmt !== 'string' || !VALID_FORMATS.has(rawFmt))) {
    throw new RangeError('Invalid "provenanceFormat": expected one of both, prov, rocrate.');
  }
  if (rawTs !== undefined) {
    normalizeProvenanceTimestamp(rawTs as string);
  }
  const cleanArgs: Record<string, unknown> = {};
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new RangeError(`Forbidden prototype key "${key}" rejected in MCP provenance options.`);
    }
    if (key !== 'includeProvenance' && key !== 'provenanceFormat' && key !== 'provenanceTimestamp') {
      cleanArgs[key] = args[key];
    }
  }
  return {
    includeProvenance: rawInc,
    format: (rawFmt as ProvenanceFormat | undefined) ?? 'both',
    generatedAtUtc: rawTs as string | undefined,
    cleanArgs,
  };
}

/** Validate CLI `--prov-out`, `--prov-format`, and `--prov-timestamp` flags purely without filesystem I/O. */
export function parseCliProvenanceFlags(
  flags: Readonly<Record<string, unknown>>,
): { readonly rawOut: string; readonly format: ProvenanceFormat; readonly generatedAtUtc?: string } | null {
  const rawOut = flags['prov-out'];
  const rawFmt = flags['prov-format'];
  const rawTs = flags['prov-timestamp'];
  if (rawOut === undefined) {
    if (rawFmt !== undefined || rawTs !== undefined) {
      throw new RangeError('Flags "--prov-format" and "--prov-timestamp" require "--prov-out <path>".');
    }
    return null;
  }
  if (typeof rawOut !== 'string' || !rawOut.trim() || rawOut.includes('\0')) {
    throw new RangeError('Flag "--prov-out" must be a valid non-empty output path.');
  }
  const format = (rawFmt ?? 'both') as string;
  if (typeof format !== 'string' || !VALID_FORMATS.has(format)) {
    throw new RangeError('Invalid "--prov-format": expected one of both, prov, rocrate.');
  }
  if (rawTs !== undefined) {
    normalizeProvenanceTimestamp(rawTs as string);
  }
  return { rawOut: rawOut.trim(), format: format as ProvenanceFormat, generatedAtUtc: rawTs as string | undefined };
}
