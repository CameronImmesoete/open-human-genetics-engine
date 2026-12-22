/**
 * Pure-TypeScript browser/Worker/Node lazy loader for M64 `.ohge` v1 shards (`./m64-loader`).
 * Zero runtime dependencies, zero network/DOM/Node globals: callers supply a byte reader callback.
 */

import {
  M64_SHARD_MANIFEST,
  OHGE_SHARD_INTEGRITY_MANIFEST,
  getM64ShardEntry,
  type M64ShardManifestEntry,
} from './m64Manifest.js';
import {
  assertMatchingPaneBasis,
  cloneDecodedOhgeShard,
  decodeOhgeShard,
  verifyOhgeFileSha256,
  type DecodedOhgeShard,
  type ExtendedMapEpoch,
} from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

export type M64ShardTrack = 'track_a' | 'track_b';
export type M64ByteReader = (shardPath: string) => Promise<Uint8Array | ArrayBuffer>;

/** Pure-ES2022 structural subset of standard `AbortSignal` (zero DOM dependency). */
export interface M64AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(
    type: 'abort',
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

export interface LoadM64ShardOptions {
  readonly cache?: boolean;
  readonly signal?: M64AbortSignalLike;
}

interface ShardCacheEntry {
  readonly promise: Promise<DecodedOhgeShard>;
  readonly reader: M64ByteReader;
  readonly ownerSignal?: M64AbortSignalLike;
}

const SHARD_CACHE = new Map<string, ShardCacheEntry>();

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const err = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'M64 shard load aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortLikeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { readonly name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function raceWithAbortSignal<T>(
  work: Promise<T>,
  signal: M64AbortSignalLike | undefined,
): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) {
    // Prevent unhandled rejection if caller ignores work while already aborted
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

/** Resolve the canonical relative `.ohge` shard path for `(track, epoch, worldScope)`. */
export function resolveM64ShardPath(
  track: M64ShardTrack,
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
): string | undefined {
  return getM64ShardEntry(track, epoch, worldScope)?.shardPath;
}

function decodeValidatedM64Bytes(
  shardPath: string,
  bytes: Uint8Array,
  skipFileSha256: boolean,
): DecodedOhgeShard {
  if (typeof shardPath !== 'string' || !Object.hasOwn(OHGE_SHARD_INTEGRITY_MANIFEST, shardPath)) {
    throw new RangeError(`Unknown M64 shard path "${String(shardPath)}"`);
  }
  const integrity = OHGE_SHARD_INTEGRITY_MANIFEST[shardPath];
  if (bytes.length !== integrity.ohgeFileBytes) {
    throw new RangeError(
      `M64 shard "${shardPath}" byte length ${bytes.length} != manifest ${integrity.ohgeFileBytes}`,
    );
  }
  const decoded = decodeOhgeShard(bytes, {
    maxOutputLength: integrity.maxOutputLengthCap,
    ...(skipFileSha256 ? {} : { expectedFileSha256: integrity.sha256File }),
  });
  const entry = M64_SHARD_MANIFEST.shards.find(s => s.shardPath === shardPath);
  if (
    entry &&
    (decoded.header.track !== entry.track ||
      decoded.header.epoch !== entry.epoch ||
      decoded.header.worldScope !== entry.worldScope ||
      decoded.header.rowCount !== entry.rows)
  ) {
    throw new RangeError(`M64 shard "${shardPath}" header disagrees with manifest entry`);
  }
  return decoded;
}

/**
 * Synchronously verify SHA-256 SRI against `OHGE_SHARD_INTEGRITY_MANIFEST` and decode raw `.ohge` bytes.
 * Fails closed on unknown shard paths, SRI mismatch, corrupt CRC-32/SHA-256, or header/manifest drift.
 */
export function decodeM64ShardBytes(
  shardPath: string,
  fileBytes: Uint8Array | ArrayBuffer,
): DecodedOhgeShard {
  return decodeValidatedM64Bytes(shardPath, toUint8Array(fileBytes), false);
}

/**
 * Load, async-SRI-verify (WebCrypto with pure-TS fallback), and decode one M64 `.ohge` shard
 * via a caller-supplied byte reader, with optional in-memory memoization and per-caller
 * `AbortSignal` isolation (one aborting caller never poisons concurrent waiters).
 */
export async function loadM64ShardWithReader(
  track: M64ShardTrack,
  epoch: ExtendedMapEpoch,
  worldScope: RegionalWorldScopeId,
  readBytes: M64ByteReader,
  options?: LoadM64ShardOptions,
): Promise<DecodedOhgeShard> {
  const entry = getM64ShardEntry(track, epoch, worldScope);
  if (!entry) {
    throw new RangeError(`No M64 shard registered for (${track}, ${epoch}, ${worldScope})`);
  }
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
  const useCache = options?.cache !== false;
  if (useCache) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cached = SHARD_CACHE.get(entry.shardPath);
      if (!cached) break;
      try {
        return cloneDecodedOhgeShard(await raceWithAbortSignal(cached.promise, signal));
      } catch (err) {
        const peerAborted = cached.ownerSignal?.aborted === true || isAbortLikeError(err);
        if (signal?.aborted || !peerAborted || cached.reader === readBytes) {
          throw err;
        }
        // Peer caller's private byte reader aborted: loop and join any fresh coalesced load or start ours.
      }
    }
  }
  const work = (async (): Promise<DecodedOhgeShard> => {
    const bytes = toUint8Array(await readBytes(entry.shardPath));
    if (bytes.length !== entry.ohgeFileBytes) {
      throw new RangeError(
        `M64 shard "${entry.shardPath}" byte length ${bytes.length} != manifest ${entry.ohgeFileBytes}`,
      );
    }
    const ok = await verifyOhgeFileSha256(bytes, entry.sha256File);
    if (!ok) {
      throw new RangeError(`SHA-256 SRI verification failed for "${entry.shardPath}"`);
    }
    return decodeValidatedM64Bytes(entry.shardPath, bytes, true);
  })();
  if (useCache) {
    const record: ShardCacheEntry = { promise: work, reader: readBytes, ...(signal ? { ownerSignal: signal } : {}) };
    SHARD_CACHE.set(entry.shardPath, record);
    work.catch(() => {
      if (SHARD_CACHE.get(entry.shardPath) === record) SHARD_CACHE.delete(entry.shardPath);
    });
  }
  return cloneDecodedOhgeShard(await raceWithAbortSignal(work, signal));
}

/**
 * Load multiple M64 shards via `readBytes` and enforce identical `paneBasisSha256` across any
 * Open-Basis PANE shards (`H6-A-10`).
 */
export async function loadM64MultiShardPane(
  entries: readonly Pick<M64ShardManifestEntry, 'track' | 'epoch' | 'worldScope'>[],
  readBytes: M64ByteReader,
  options?: LoadM64ShardOptions,
): Promise<{ readonly shards: readonly DecodedOhgeShard[]; readonly paneBasisSha256: string | null }> {
  if (options?.signal?.aborted) {
    throw createAbortError(options.signal.reason);
  }
  const shards = await Promise.all(
    entries.map(e => loadM64ShardWithReader(e.track, e.epoch, e.worldScope, readBytes, options)),
  );
  const paneBasisSha256 = assertMatchingPaneBasis(shards);
  return { shards, paneBasisSha256 };
}

/** Clear the in-memory decoded M64 shard cache (useful in tests or memory-constrained workers). */
export function clearM64ShardCache(): void {
  SHARD_CACHE.clear();
}
