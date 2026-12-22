import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

/** Tight 4 KiB-aligned fail-closed output ceiling guarding M73 Phase B manifest raw-DEFLATE decoding. */
export const M73_MANIFEST_MAX_INFLATED_BYTES = 81920 as const;

export interface M73ShardManifestEntry {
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

export interface M73TrackSummary {
  readonly shardCount: number;
  readonly totalRows: number;
  readonly totalIndividuals: number;
  readonly totalEffectiveN: number;
  readonly totalOhgeBytes: number;
  readonly totalInflatedBytes: number;
  readonly uniqueDois: number;
}

export interface M73ShardManifest {
  readonly schemaVersion: string;
  readonly version: string;
  readonly deliveryTier: 'phase_b_unified_pooled';
  readonly totalShards: number;
  readonly totalUniqueCohorts: number;
  readonly totalUniqueIndividuals: number;
  readonly totalOhgeBytes: number;
  readonly combinedUniqueDois: number;
  readonly byEpoch: Readonly<Record<ExtendedMapEpoch, number>>;
  readonly trackA: M73TrackSummary;
  readonly trackB: M73TrackSummary;
  readonly shards: readonly M73ShardManifestEntry[];
}

export interface M73ShardIntegrityEntry {
  readonly sha256File: string;
  readonly sha256Inflated: string;
  readonly crc32Compressed: string;
  readonly ohgeFileBytes: number;
  readonly inflatedBytes: number;
  readonly maxOutputLengthCap: number;
}

const M73_MANIFEST_Z64 = 'xb3bcl3XkiX2L3zWYeX9ojdXdTvCYYfbdtl+cTgU85LziNGSKFNStY876t87JijpiHutRWEDm8ePBIiJDWDsXDlHjhzjv775aXxb37f/sz789O79D2++fvP+27/WX/4N//K981++bz+8W/XTz3/ht/AW3nz15t9+/2+/fWTWd+/+rT787X9/Vx/efP3mx2/bT/VN/+aXH96tdzW/+fH9++9qvvnqzc/vf27f/eu37cP86c3XKb9+4P/44d3/80v9y/tv33/4+ac3X6Ob8Sef+h9+mO/+7d38pX3305uvwxLg10//p2//Wv/8t59rfxVqcPBXb8b77/u7H2p+/NL/8P7dT2++FrCv3vS//ccf349v33z9X9/8+KG+fffTz+8/vBtvvkZz2l/244/14Zv+4f0P/1/trxD76s27D+9/+Kb9td58TaHx1Zvv3/31Q/v56WcnEP7qzfc139W/te/efE2c/tWbah+++9s337+f9eGH/ZPAV29++4eI+79/9ebnD2385/9uv4if9u/hX97/8sPPb76W+PUn+t/e/5f9w6j+/pFPfnj3JP31E/9xrRo/v/u3+p/3xzn4LevJ7wUQ0vn3w9Z37eeav36SnDT3D/rLH35ZHPHb6/znw+u0T14nIerZy4z0s1cZmPAW+ORFigvC+Wtkp4ybl0i0X+JPvwLp//r1Nf4v7edv33z98ZX/pf3lr6R/+Yi8f/rD3/uf6pcP73+stxvhb75689Mv/cePX/b2nzbYP575T3ed8fSff/vG37Q3X73564f2wy/ftQ/vfv7bfjv8Bv/6iL9P4PfVm//y/sN381/H+x/rzddvPp785qs3vf307qf/8d0Pc78b13o33rXvvvkr6Tek8+k9OH5+/+E/vPt+/zb0t3//62jf1f6bw36LfHj6G4XyV2/e/fGvg7RxWX/4wyAZvt1/sv8863/9pX1oP/y830If/8hO8dWb+a799OP7D+3jh2Cf+MlfCUN1f6P9K/nv33332x/WIzCf3pM/fqiffqr5z+/n337/nKt+9eb79v/+p19+/vGXn/+n+uGvP3/7L+3H/WZieXpTfhhM//L7F++K09GpSt48/flJ7Te07M+xTx8ZiDNHq5Bpa7bQtQDnwjE6LWVIMTfksdgWO49sk7pqxu9n7h/gzddvkHEC94ki1ChrFPIMpJbN0RfwormIgwNKa6zZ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';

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
    if (FORBIDDEN_KEYS.has(k)) throw new RangeError(`Prototype pollution key forbidden in M73 manifest: ${k}`);
    assertSafeManifestTree((val as Record<string, unknown>)[k]);
  }
}

/** Decode the raw-DEFLATE Base64 M73 Phase B manifest under a strict fail-closed byte cap. */
export function decodeM73ManifestPayload(
  payloadZ64: string,
  maxOutputBytes: number = M73_MANIFEST_MAX_INFLATED_BYTES,
): M73ShardManifest {
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M73_MANIFEST_MAX_INFLATED_BYTES) {
    throw new RangeError(`Invalid M73 manifest maxOutputBytes ${String(maxOutputBytes)}`);
  }
  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RangeError('Invalid M73 manifest JSON payload');
  }
  assertSafeManifestTree(parsed);
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.schemaVersion !== 'string' ||
    typeof obj.version !== 'string' ||
    obj.deliveryTier !== 'phase_b_unified_pooled' ||
    !Array.isArray(obj.shards) ||
    typeof obj.trackA !== 'object' ||
    obj.trackA === null ||
    Array.isArray(obj.trackA) ||
    typeof obj.trackB !== 'object' ||
    obj.trackB === null ||
    Array.isArray(obj.trackB) ||
    typeof obj.byEpoch !== 'object' ||
    obj.byEpoch === null ||
    Array.isArray(obj.byEpoch)
  ) {
    throw new RangeError('Malformed M73 manifest structure');
  }
  const frozenShards = Object.freeze(
    obj.shards.map((entry, idx) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        throw new RangeError(`Malformed M73 manifest shard entry at index ${idx}`);
      }
      const e = entry as Record<string, unknown>;
      if (typeof e.shardPath !== 'string' || e.shardPath.length === 0 || typeof e.sha256File !== 'string') {
        throw new RangeError(`Missing shardPath or sha256File at M73 manifest index ${idx}`);
      }
      return Object.freeze({ ...(e as unknown as M73ShardManifestEntry) });
    }),
  );
  return Object.freeze({
    ...(obj as unknown as M73ShardManifest),
    byEpoch: Object.freeze({ ...(obj.byEpoch as Record<ExtendedMapEpoch, number>) }),
    trackA: Object.freeze({ ...(obj.trackA as M73TrackSummary) }),
    trackB: Object.freeze({ ...(obj.trackB as M73TrackSummary) }),
    shards: frozenShards,
  });
}

/** Lightweight Phase B unified M73 .ohge v1 manifest (zero coordinate vectors, strictly lazy). */
export const M73_SHARD_MANIFEST: M73ShardManifest = decodeM73ManifestPayload(M73_MANIFEST_Z64);

/** Null-prototype SHA-256 SRI lookup table keyed by relative M73 .ohge shardPath. */
export const M73_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, M73ShardIntegrityEntry>> = (() => {
  const rec = Object.create(null) as Record<string, M73ShardIntegrityEntry>;
  for (let i = 0; i < M73_SHARD_MANIFEST.shards.length; i++) {
    const s = M73_SHARD_MANIFEST.shards[i];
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

/** Look up one M73 Phase B shard entry by (track, epoch, worldScope). */
export function getM73ShardEntry(
  track: 'track_a' | 'track_b',
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
): M73ShardManifestEntry | undefined {
  for (let i = 0; i < M73_SHARD_MANIFEST.shards.length; i++) {
    const s = M73_SHARD_MANIFEST.shards[i];
    if (s.track === track && s.epoch === epoch && s.worldScope === worldScope) return s;
  }
  return undefined;
}

/** Filter M73 Phase B shard entries by optional track, epoch, and/or worldScope. */
export function listM73Shards(filter?: {
  readonly track?: 'track_a' | 'track_b';
  readonly epoch?: ExtendedMapEpoch;
  readonly worldScope?: RegionalWorldScopeId;
}): readonly M73ShardManifestEntry[] {
  if (!filter) return M73_SHARD_MANIFEST.shards;
  return M73_SHARD_MANIFEST.shards.filter(
    s =>
      (!filter.track || s.track === filter.track) &&
      (!filter.epoch || s.epoch === filter.epoch) &&
      (!filter.worldScope || s.worldScope === filter.worldScope),
  );
}
