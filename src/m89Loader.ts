/**
 * Pure-TypeScript, 100% G25-free browser/Worker/Node lazy loader for M89 Wave 3C `.ohge v2` shards (`./m89-loader`).
 * Zero runtime dependencies, zero network/DOM/Node globals: callers supply a byte reader callback.
 * Enforces SHA-256 SRI verification, per-caller `AbortSignal` isolation, and immutable defensive-cloned caches.
 */

import {
  M89_SHARED_DICT_INTEGRITY,
  M89_SHARD_INTEGRITY_MANIFEST,
  M89_SHARD_MANIFEST,
  getM89ShardEntry,
  type M89Epoch,
  type M89ShardManifestEntry,
} from './m89Manifest.js';
import { verifyOhgeFileSha256, verifyOhgeFileSha256Sync } from './ohgeCrypto.js';
import {
  decodeOhgeV2Shard,
  decodeOhgeV2SharedDictionary,
  type DecodedOhgeV2Shard,
  type OhgeV2SharedDictionary,
} from './ohgeV2.js';
import type { RegionalWorldScopeId } from './types.js';

export type M89ShardTrack = 'track_a' | 'track_b';
export type M89ByteReader = (shardPath: string) => Promise<Uint8Array | ArrayBuffer>;

/** Canonical relative path to the global cross-shard `.ohge v2` dictionary (`shards/m89/shared-dict.ohge`). */
export const M89_SHARED_DICT_PATH = M89_SHARED_DICT_INTEGRITY.shardPath;

/** Pure-ES2022 structural subset of standard `AbortSignal` (zero DOM dependency). */
export interface M89AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(
    type: 'abort',
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

export interface LoadM89ShardOptions {
  readonly cache?: boolean;
  readonly signal?: M89AbortSignalLike;
  readonly sharedDict?: OhgeV2SharedDictionary;
}

interface CacheEntry<T> {
  readonly promise: Promise<T>;
  readonly reader: M89ByteReader;
  readonly ownerSignal?: M89AbortSignalLike;
}

const M89_DICT_CACHE = new Map<string, CacheEntry<OhgeV2SharedDictionary>>();
const M89_SHARD_CACHE = new Map<string, CacheEntry<DecodedOhgeV2Shard>>();

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const err = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'M89 shard load aborted');
  err.name = 'AbortError';
  return err;
}

function isAbortLikeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { readonly name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function raceWithAbortSignal<T>(work: Promise<T>, signal: M89AbortSignalLike | undefined): Promise<T> {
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

/** Return a fresh deeply frozen defensive clone of a decoded `.ohge v2` shard (`H19-B-10`). */
export function cloneDecodedOhgeV2Shard(shard: DecodedOhgeV2Shard): DecodedOhgeV2Shard {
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
  const uniqueDois = Object.freeze([...shard.uniqueDois]);
  return Object.freeze({
    header,
    paneMeta,
    pooledRows,
    individualRows: Object.freeze([] as const),
    uniqueDois,
  });
}

function cloneSharedDict(dict: OhgeV2SharedDictionary): OhgeV2SharedDictionary {
  return Object.freeze({
    dictHash32: dict.dictHash32,
    countries: Object.freeze([...dict.countries]),
    dois: Object.freeze([...dict.dois]),
    spdx: Object.freeze([...dict.spdx]),
    yShares: Object.freeze(dict.yShares.map(m => Object.freeze({ ...m }))),
    mtShares: Object.freeze(dict.mtShares.map(m => Object.freeze({ ...m }))),
    m26Horizons: Object.freeze([...dict.m26Horizons]),
    m68Subgroups: Object.freeze([...dict.m68Subgroups]),
  });
}

/** Resolve the canonical relative M89 Wave 3C `.ohge v2` shard path for `(track, epoch, worldScope)`. */
export function resolveM89ShardPath(
  track: M89ShardTrack,
  epoch: M89Epoch,
  worldScope: RegionalWorldScopeId,
): string | undefined {
  return getM89ShardEntry(track, epoch, worldScope)?.shardPath;
}

/** Synchronously SRI-verify and decode raw `shards/m89/shared-dict.ohge` bytes. */
export function decodeM89SharedDictBytes(
  fileBytes: Uint8Array | ArrayBuffer,
): OhgeV2SharedDictionary {
  const bytes = toUint8Array(fileBytes);
  if (bytes.length !== M89_SHARED_DICT_INTEGRITY.ohgeFileBytes) {
    throw new RangeError(
      `M89 shared dict byte length ${bytes.length} != manifest ${M89_SHARED_DICT_INTEGRITY.ohgeFileBytes}`,
    );
  }
  if (!verifyOhgeFileSha256Sync(bytes, M89_SHARED_DICT_INTEGRITY.sha256File)) {
    throw new RangeError('SHA-256 SRI verification failed for M89 shared-dict.ohge');
  }
  const dict = decodeOhgeV2SharedDictionary(bytes);
  if (dict.dictHash32 !== M89_SHARED_DICT_INTEGRITY.dictHash32) {
    throw new RangeError('M89 shared dict hash disagrees with manifest');
  }
  return dict;
}

function decodeValidatedM89Bytes(
  shardPath: string,
  bytes: Uint8Array,
  sharedDict: OhgeV2SharedDictionary,
  skipFileSha256: boolean,
): DecodedOhgeV2Shard {
  if (typeof shardPath !== 'string' || !Object.hasOwn(M89_SHARD_INTEGRITY_MANIFEST, shardPath)) {
    throw new RangeError(`Unknown M89 shard path "${String(shardPath)}"`);
  }
  const integrity = M89_SHARD_INTEGRITY_MANIFEST[shardPath];
  if (bytes.length !== integrity.ohgeFileBytes) {
    throw new RangeError(
      `M89 shard "${shardPath}" byte length ${bytes.length} != manifest ${integrity.ohgeFileBytes}`,
    );
  }
  const decoded = decodeOhgeV2Shard(bytes, {
    maxOutputLength: integrity.maxOutputLengthCap,
    sharedDict,
    ...(skipFileSha256 ? {} : { expectedFileSha256: integrity.sha256File }),
  });
  const entry = M89_SHARD_MANIFEST.shards.find(s => s.shardPath === shardPath);
  if (
    entry &&
    (decoded.header.track !== entry.track ||
      decoded.header.epoch !== entry.epoch ||
      decoded.header.worldScope !== entry.worldScope ||
      decoded.header.rowCount !== entry.rows)
  ) {
    throw new RangeError(`M89 shard "${shardPath}" header disagrees with manifest entry`);
  }
  return decoded;
}

/** Synchronously SRI-verify and decode one M89 Wave 3C `.ohge v2` shard against its shared dictionary. */
export function decodeM89ShardBytes(
  shardPath: string,
  fileBytes: Uint8Array | ArrayBuffer,
  sharedDict: OhgeV2SharedDictionary,
): DecodedOhgeV2Shard {
  return cloneDecodedOhgeV2Shard(decodeValidatedM89Bytes(shardPath, toUint8Array(fileBytes), sharedDict, false));
}

/** Load, async-SRI-verify, and decode `shards/m89/shared-dict.ohge` with memoization and `AbortSignal` isolation. */
export async function loadM89SharedDictWithReader(
  readBytes: M89ByteReader,
  options?: Pick<LoadM89ShardOptions, 'cache' | 'signal'>,
): Promise<OhgeV2SharedDictionary> {
  const signal = options?.signal;
  if (signal?.aborted) throw createAbortError(signal.reason);
  const useCache = options?.cache !== false;
  if (useCache) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cached = M89_DICT_CACHE.get(M89_SHARED_DICT_PATH);
      if (!cached) break;
      try {
        return cloneSharedDict(await raceWithAbortSignal(cached.promise, signal));
      } catch (err) {
        const peerAborted = cached.ownerSignal?.aborted === true || isAbortLikeError(err);
        if (signal?.aborted || !peerAborted || cached.reader === readBytes) throw err;
      }
    }
  }
  const work = (async (): Promise<OhgeV2SharedDictionary> => {
    const bytes = toUint8Array(await readBytes(M89_SHARED_DICT_PATH));
    if (bytes.length !== M89_SHARED_DICT_INTEGRITY.ohgeFileBytes) {
      throw new RangeError(
        `M89 shared dict byte length ${bytes.length} != manifest ${M89_SHARED_DICT_INTEGRITY.ohgeFileBytes}`,
      );
    }
    const ok = await verifyOhgeFileSha256(bytes, M89_SHARED_DICT_INTEGRITY.sha256File);
    if (!ok) throw new RangeError('SHA-256 SRI verification failed for M89 shared-dict.ohge');
    const dict = decodeOhgeV2SharedDictionary(bytes);
    if (dict.dictHash32 !== M89_SHARED_DICT_INTEGRITY.dictHash32) {
      throw new RangeError('M89 shared dict hash disagrees with manifest');
    }
    return dict;
  })();
  if (useCache) {
    const rec: CacheEntry<OhgeV2SharedDictionary> = { promise: work, reader: readBytes, ...(signal ? { ownerSignal: signal } : {}) };
    M89_DICT_CACHE.set(M89_SHARED_DICT_PATH, rec);
    work.catch(() => {
      if (M89_DICT_CACHE.get(M89_SHARED_DICT_PATH) === rec) M89_DICT_CACHE.delete(M89_SHARED_DICT_PATH);
    });
  }
  return cloneSharedDict(await raceWithAbortSignal(work, signal));
}

/**
 * Load, async-SRI-verify, and decode one M89 Wave 3C `.ohge v2` shard via a caller-supplied byte reader,
 * automatically loading `shared-dict.ohge` when `options.sharedDict` is omitted.
 */
export async function loadM89ShardWithReader(
  track: M89ShardTrack,
  epoch: M89Epoch,
  worldScope: RegionalWorldScopeId,
  readBytes: M89ByteReader,
  options?: LoadM89ShardOptions,
): Promise<DecodedOhgeV2Shard> {
  const entry = getM89ShardEntry(track, epoch, worldScope);
  if (!entry) {
    throw new RangeError(`No M89 shard registered for (${track}, ${epoch}, ${worldScope})`);
  }
  const signal = options?.signal;
  if (signal?.aborted) throw createAbortError(signal.reason);
  if (options?.sharedDict !== undefined) {
    if (
      typeof options.sharedDict !== 'object' ||
      options.sharedDict === null ||
      options.sharedDict.dictHash32 !== M89_SHARED_DICT_INTEGRITY.dictHash32
    ) {
      throw new RangeError('M89 sharedDict dictHash32 disagrees with manifest');
    }
  }
  const useCache = options?.cache !== false;
  if (useCache) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cached = M89_SHARD_CACHE.get(entry.shardPath);
      if (!cached) break;
      try {
        return cloneDecodedOhgeV2Shard(await raceWithAbortSignal(cached.promise, signal));
      } catch (err) {
        const peerAborted = cached.ownerSignal?.aborted === true || isAbortLikeError(err);
        if (signal?.aborted || !peerAborted || cached.reader === readBytes) throw err;
      }
    }
  }
  const work = (async (): Promise<DecodedOhgeV2Shard> => {
    const dict =
      options?.sharedDict ??
      (await loadM89SharedDictWithReader(readBytes, {
        cache: useCache,
        ...(!useCache && signal ? { signal } : {}),
      }));
    const bytes = toUint8Array(await readBytes(entry.shardPath));
    if (bytes.length !== entry.ohgeFileBytes) {
      throw new RangeError(
        `M89 shard "${entry.shardPath}" byte length ${bytes.length} != manifest ${entry.ohgeFileBytes}`,
      );
    }
    const ok = await verifyOhgeFileSha256(bytes, entry.sha256File);
    if (!ok) {
      throw new RangeError(`SHA-256 SRI verification failed for "${entry.shardPath}"`);
    }
    return decodeValidatedM89Bytes(entry.shardPath, bytes, dict, true);
  })();
  if (useCache) {
    const rec: CacheEntry<DecodedOhgeV2Shard> = { promise: work, reader: readBytes, ...(signal ? { ownerSignal: signal } : {}) };
    M89_SHARD_CACHE.set(entry.shardPath, rec);
    work.catch(() => {
      if (M89_SHARD_CACHE.get(entry.shardPath) === rec) M89_SHARD_CACHE.delete(entry.shardPath);
    });
  }
  return cloneDecodedOhgeV2Shard(await raceWithAbortSignal(work, signal));
}

/** Load multiple M89 Wave 3C `.ohge v2` shards sharing one verified `shared-dict.ohge`. */
export async function loadM89ShardsWithReader(
  entries: readonly Pick<M89ShardManifestEntry, 'track' | 'epoch' | 'worldScope'>[],
  readBytes: M89ByteReader,
  options?: LoadM89ShardOptions,
): Promise<readonly DecodedOhgeV2Shard[]> {
  if (options?.signal?.aborted) throw createAbortError(options.signal.reason);
  const sharedDict =
    options?.sharedDict ??
    (await loadM89SharedDictWithReader(readBytes, {
      cache: options?.cache,
      ...(options?.signal ? { signal: options.signal } : {}),
    }));
  return Promise.all(
    entries.map(e =>
      loadM89ShardWithReader(e.track, e.epoch, e.worldScope, readBytes, { ...options, sharedDict }),
    ),
  );
}

/** Clear both the in-memory decoded M89 shared dictionary and shard caches. */
export function clearM89ShardCache(): void {
  M89_SHARD_CACHE.clear();
  M89_DICT_CACHE.clear();
}
