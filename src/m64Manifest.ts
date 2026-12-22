import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

/** Tight 4 KiB-aligned fail-closed output ceiling guarding M64 manifest raw-DEFLATE decoding. */
export const M64_MANIFEST_MAX_INFLATED_BYTES = 69632 as const;

export interface M64ShardManifestEntry {
  readonly shardPath: string;
  readonly subpath: string;
  readonly track: 'track_a' | 'track_b';
  readonly granularity: 'pooled';
  readonly epoch: ExtendedMapEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly basisKind: OhgeBasisKind;
  readonly vectorDims: number;
  readonly vectorScale: number;
  readonly rows: number;
  readonly individuals: number;
  readonly effectiveN: number;
  readonly kdeQuarantinedRows: number;
  readonly diasporaRows: number;
  readonly inflatedBytes: number;
  readonly ohgeFileBytes: number;
  readonly compressedBodyBytes: number;
  readonly maxOutputLengthCap: number;
  readonly crc32Compressed: string;
  readonly sha256Inflated: string;
  readonly sha256File: string;
  readonly uniqueDoiCount: number;
}

export interface M64TrackSummary {
  readonly shardCount: number;
  readonly totalRows: number;
  readonly totalIndividuals: number;
  readonly totalEffectiveN: number;
  readonly totalOhgeBytes: number;
  readonly totalInflatedBytes: number;
  readonly uniqueDois: number;
}

export interface M64ShardManifest {
  readonly schemaVersion: string;
  readonly version: string;
  readonly deliveryTier: 'tier1b_pooled';
  readonly totalShards: number;
  readonly totalOhgeBytes: number;
  readonly combinedUniqueDois: number;
  readonly trackA: M64TrackSummary;
  readonly trackB: M64TrackSummary;
  readonly shards: readonly M64ShardManifestEntry[];
}

export interface OhgeShardIntegrityEntry {
  readonly sha256File: string;
  readonly sha256Inflated: string;
  readonly crc32Compressed: string;
  readonly ohgeFileBytes: number;
  readonly inflatedBytes: number;
  readonly maxOutputLengthCap: number;
}

const M64_MANIFEST_Z64 = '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';

const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

function assertSafeManifestTree(val: unknown): void {
  if (typeof val !== 'object' || val === null) return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertSafeManifestTree(val[i]);
    return;
  }
  const names = Object.getOwnPropertyNames(val);
  for (let i = 0; i < names.length; i++) {
    const k = names[i];
    if (FORBIDDEN_KEYS.has(k)) throw new RangeError(`Prototype pollution key forbidden in manifest: ${k}`);
    assertSafeManifestTree((val as Record<string, unknown>)[k]);
  }
}

/** Decode the raw-DEFLATE Base64 M64 manifest under a strict fail-closed byte cap. */
export function decodeM64ManifestPayload(
  payloadZ64: string,
  maxOutputBytes: number = M64_MANIFEST_MAX_INFLATED_BYTES,
): M64ShardManifest {
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M64_MANIFEST_MAX_INFLATED_BYTES) {
    throw new RangeError(`Invalid M64 manifest maxOutputBytes ${String(maxOutputBytes)}`);
  }
  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RangeError('Invalid M64 manifest JSON payload');
  }
  assertSafeManifestTree(parsed);
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.schemaVersion !== 'string' ||
    typeof obj.version !== 'string' ||
    obj.deliveryTier !== 'tier1b_pooled' ||
    !Array.isArray(obj.shards) ||
    typeof obj.trackA !== 'object' ||
    obj.trackA === null ||
    Array.isArray(obj.trackA) ||
    typeof obj.trackB !== 'object' ||
    obj.trackB === null ||
    Array.isArray(obj.trackB)
  ) {
    throw new RangeError('Malformed M64 manifest structure');
  }
  const frozenShards = Object.freeze(
    obj.shards.map((entry, idx) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        throw new RangeError(`Malformed M64 manifest shard entry at index ${idx}`);
      }
      const e = entry as Record<string, unknown>;
      if (typeof e.shardPath !== 'string' || e.shardPath.length === 0 || typeof e.sha256File !== 'string') {
        throw new RangeError(`Missing shardPath or sha256File at manifest index ${idx}`);
      }
      return Object.freeze({ ...(e as unknown as M64ShardManifestEntry) });
    }),
  );
  return Object.freeze({
    ...(obj as unknown as M64ShardManifest),
    trackA: Object.freeze({ ...(obj.trackA as M64TrackSummary) }),
    trackB: Object.freeze({ ...(obj.trackB as M64TrackSummary) }),
    shards: frozenShards,
  });
}

/** Lightweight Tier 1B pooled .ohge v1 manifest (zero coordinate vectors, strictly lazy). */
export const M64_SHARD_MANIFEST: M64ShardManifest = decodeM64ManifestPayload(M64_MANIFEST_Z64);

/** Null-prototype SHA-256 SRI lookup table keyed by relative .ohge shardPath. */
export const OHGE_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, OhgeShardIntegrityEntry>> = (() => {
  const rec = Object.create(null) as Record<string, OhgeShardIntegrityEntry>;
  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {
    const s = M64_SHARD_MANIFEST.shards[i];
    rec[s.shardPath] = Object.freeze({
      sha256File: s.sha256File,
      sha256Inflated: s.sha256Inflated,
      crc32Compressed: s.crc32Compressed,
      ohgeFileBytes: s.ohgeFileBytes,
      inflatedBytes: s.inflatedBytes,
      maxOutputLengthCap: s.maxOutputLengthCap,
    });
  }
  return Object.freeze(rec);
})();

/** Look up one M64 shard entry by (track, epoch, worldScope). */
export function getM64ShardEntry(
  track: 'track_a' | 'track_b',
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
): M64ShardManifestEntry | undefined {
  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {
    const s = M64_SHARD_MANIFEST.shards[i];
    if (s.track === track && s.epoch === epoch && s.worldScope === worldScope) return s;
  }
  return undefined;
}

/** Filter M64 shard entries by optional track, epoch, and/or worldScope. */
export function listM64Shards(filter?: {
  readonly track?: 'track_a' | 'track_b';
  readonly epoch?: ExtendedMapEpoch;
  readonly worldScope?: RegionalWorldScopeId;
}): readonly M64ShardManifestEntry[] {
  if (!filter) return M64_SHARD_MANIFEST.shards;
  return M64_SHARD_MANIFEST.shards.filter(
    s =>
      (!filter.track || s.track === filter.track) &&
      (!filter.epoch || s.epoch === filter.epoch) &&
      (!filter.worldScope || s.worldScope === filter.worldScope),
  );
}
