/**
 * Pure-TypeScript browser/Worker/Node lazy loader for M73 Phase B unified `.ohge` v1 shards (`./m73-loader`).
 * Zero runtime dependencies, zero network/DOM/Node globals: callers supply a byte reader callback.
 */

import {
  M73_SHARD_INTEGRITY_MANIFEST,
  M73_SHARD_MANIFEST,
  getM73ShardEntry,
  type M73ShardManifestEntry,
} from './m73Manifest.js';
import {
  assertMatchingPaneBasis,
  cloneDecodedOhgeShard,
  decodeOhgeShard,
  verifyOhgeFileSha256,
  type DecodedOhgeShard,
  type ExtendedMapEpoch,
} from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

export type M73ShardTrack = 'track_a' | 'track_b';
export type M73ByteReader = (shardPath: string) => Promise<Uint8Array | ArrayBuffer>;

/** Pure-ES2022 structural subset of standard `AbortSignal` (zero DOM dependency). */
export interface M73AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(
    type: 'abort',
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

export interface LoadM73ShardOptions {
  readonly cache?: boolean;
  readonly signal?: M73AbortSignalLike;
}

interface ShardCacheEntry {
  readonly promise: Promise<DecodedOhgeShard>;
  readonly reader: M73ByteReader;
  readonly ownerSignal?: M73AbortSignalLike;
}

const M73_SHARD_CACHE = new Map<string, ShardCacheEntry>();

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const err = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'M73 shard load aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortLikeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { readonly name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function raceWithAbortSignal<T>(work: Promise<T>, signal: M73AbortSignalLike | undefined): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) {
    work.catch(() => undefined);
    return Promise.reject(createAbortError(signal.reason));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      reject(createAbortError(signal.reason));
    };
    const cleanup = (): void => {
      if (typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      val => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      err => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new RangeError('Byte reader must return Uint8Array or ArrayBuffer');
}

/** Resolve the canonical relative M73 Phase B `.ohge` shard path for `(track, epoch, worldScope)`. */
export function resolveM73ShardPath(
  track: M73ShardTrack,
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
): string | undefined {
  return getM73ShardEntry(track, epoch, worldScope)?.shardPath;
}

function decodeValidatedM73Bytes(
  shardPath: string,
  bytes: Uint8Array,
  skipFileSha256: boolean,
): DecodedOhgeShard {
  if (typeof shardPath !== 'string' || !Object.hasOwn(M73_SHARD_INTEGRITY_MANIFEST, shardPath)) {
    throw new RangeError(`Unknown M73 shard path "${String(shardPath)}"`);
  }
  const integrity = M73_SHARD_INTEGRITY_MANIFEST[shardPath];
  if (bytes.length !== integrity.ohgeFileBytes) {
    throw new RangeError(
      `M73 shard "${shardPath}" byte length ${bytes.length} != manifest ${integrity.ohgeFileBytes}`,
    );
  }
  const decoded = decodeOhgeShard(bytes, {
    maxOutputLength: integrity.maxOutputLengthCap,
    ...(skipFileSha256 ? {} : { expectedFileSha256: integrity.sha256File }),
  });
  const entry = M73_SHARD_MANIFEST.shards.find(s => s.shardPath === shardPath);
  if (
    entry &&
    (decoded.header.track !== entry.track ||
      decoded.header.epoch !== entry.epoch ||
      decoded.header.worldScope !== entry.worldScope ||
      decoded.header.rowCount !== entry.rows)
  ) {
    throw new RangeError(`M73 shard "${shardPath}" header disagrees with manifest entry`);
  }
  return freezeDecodedShard(decoded);
}

function freezeDecodedShard(shard: DecodedOhgeShard): DecodedOhgeShard {
  if (Object.isFrozen(shard) && Object.isFrozen(shard.pooledRows)) return shard;
  Object.freeze(shard.header);
  if (shard.paneMeta) Object.freeze(shard.paneMeta);
  for (let i = 0; i < shard.pooledRows.length; i++) {
    const r = shard.pooledRows[i];
    Object.freeze(r.dois);
    if (r.coords) Object.freeze(r.coords);
    if (r.ySubcladeShares) Object.freeze(r.ySubcladeShares);
    if (r.mtSubcladeShares) Object.freeze(r.mtSubcladeShares);
    Object.freeze(r);
  }
  Object.freeze(shard.pooledRows);
  Object.freeze(shard.individualRows);
  Object.freeze(shard.uniqueDois);
  return Object.freeze(shard);
}

/**
 * Synchronously verify SHA-256 SRI against `M73_SHARD_INTEGRITY_MANIFEST` and decode raw `.ohge` bytes.
 */
export function decodeM73ShardBytes(
  shardPath: string,
  fileBytes: Uint8Array | ArrayBuffer,
): DecodedOhgeShard {
  return decodeValidatedM73Bytes(shardPath, toUint8Array(fileBytes), false);
}

/**
 * Load, async-SRI-verify, and decode one M73 Phase B `.ohge` shard via a caller-supplied byte reader,
 * with optional memoization and per-caller `AbortSignal` isolation.
 */
export async function loadM73ShardWithReader(
  track: M73ShardTrack,
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
  readBytes: M73ByteReader,
  options?: LoadM73ShardOptions,
): Promise<DecodedOhgeShard> {
  const entry = getM73ShardEntry(track, epoch, worldScope);
  if (!entry) {
    throw new RangeError(`No M73 shard registered for (${track}, ${epoch}, ${worldScope})`);
  }
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
  const useCache = options?.cache !== false;
  if (useCache) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cached = M73_SHARD_CACHE.get(entry.shardPath);
      if (!cached) break;
      try {
        return cloneDecodedOhgeShard(await raceWithAbortSignal(cached.promise, signal));
      } catch (err) {
        const peerAborted = cached.ownerSignal?.aborted === true || isAbortLikeError(err);
        if (signal?.aborted || !peerAborted || cached.reader === readBytes) {
          throw err;
        }
      }
    }
  }
  const work = (async (): Promise<DecodedOhgeShard> => {
    const bytes = toUint8Array(await readBytes(entry.shardPath));
    if (bytes.length !== entry.ohgeFileBytes) {
      throw new RangeError(
        `M73 shard "${entry.shardPath}" byte length ${bytes.length} != manifest ${entry.ohgeFileBytes}`,
      );
    }
    const ok = await verifyOhgeFileSha256(bytes, entry.sha256File);
    if (!ok) {
      throw new RangeError(`SHA-256 SRI verification failed for "${entry.shardPath}"`);
    }
    return decodeValidatedM73Bytes(entry.shardPath, bytes, true);
  })();
  if (useCache) {
    const record: ShardCacheEntry = { promise: work, reader: readBytes, ...(signal ? { ownerSignal: signal } : {}) };
    M73_SHARD_CACHE.set(entry.shardPath, record);
    work.catch(() => {
      if (M73_SHARD_CACHE.get(entry.shardPath) === record) M73_SHARD_CACHE.delete(entry.shardPath);
    });
  }
  return cloneDecodedOhgeShard(await raceWithAbortSignal(work, signal));
}

/** Load multiple M73 shards and enforce identical `paneBasisSha256` across any Open-Basis PANE shards. */
export async function loadM73MultiShardPane(
  entries: readonly Pick<M73ShardManifestEntry, 'track' | 'epoch' | 'worldScope'>[],
  readBytes: M73ByteReader,
  options?: LoadM73ShardOptions,
): Promise<{ readonly shards: readonly DecodedOhgeShard[]; readonly paneBasisSha256: string | null }> {
  if (options?.signal?.aborted) {
    throw createAbortError(options.signal.reason);
  }
  const shards = await Promise.all(
    entries.map(e => loadM73ShardWithReader(e.track, e.epoch, e.worldScope, readBytes, options)),
  );
  const paneBasisSha256 = assertMatchingPaneBasis(shards);
  return { shards, paneBasisSha256 };
}

/** Clear the in-memory decoded M73 shard cache. */
export function clearM73ShardCache(): void {
  M73_SHARD_CACHE.clear();
}
