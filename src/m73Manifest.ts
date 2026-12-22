import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';
import type { RegionalWorldScopeId } from './types.js';

/** Tight 4 KiB-aligned fail-closed output ceiling guarding M73 Phase B manifest raw-DEFLATE decoding. */
export const M73_MANIFEST_MAX_INFLATED_BYTES = 69632 as const;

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

const M73_MANIFEST_Z64 = 'xb3bkmRHkiT2L/mMzrH7BW+c2aUIhRQuySH5QqFA/GLeKFkABVYBs2yuzL+veKKBRsU5UciIjALfgKhKr8hMDT9mamqq//Xp4/i2vm//Z334+O79D09fP73/9q/1l3/Dv3zv/Jfv2w/vVn386S/0nM/w9NXTv/321359ZdZ37/6tPvztf39XH56+fvrx2/axvunf/PzDu/Wu5jc/vn//Xc2nr55+ev9T++5fv20f5senr1P+/sL/8cO7/+fn+pf3377/8NPHp6/RXe2TP/offpjv/u3d/Ll99/Hp63DiX//4P3371/rnv/1U+6tQANW/ehrvv+/vfqj5y5f+h/fvPj59LRBfPfW//ccf349vn77+r08/fqhv33386f2Hd+PpazSn/WU//lgfvukf3v/w/9X+CrGvnt59eP/DN+2v9fQ1hcZXT9+/++uH9tPL904g/NXT9zXf1b+1756+Jk7/6qnah+/+9s3372d9+GF/J/DV06//I+rw7189/fShjf/83+038XH/HP7l/c8//PT0tcTfv6P/7f1/2d+M6m+vfPLNuyfp3//gP65V46d3/1b/836dg59Zjz+XTESy385a37Wfav79z8hZhPmrp59/97PiyF/f5j8f3qZ98jaJ4PRdJiOevMlQzGfIk9+dJDCev0cODoxP3yLRfosf/46j/+vv7/F/aT99+/T1L+/8L+0vfyX9yy/A+6ff/br/qX7+8P7Het4Af/rq6ePP/cdfvuz5nzbWfznzn2464+Uv//oPf9Oevnr664f2w8/ftQ/vfvrb/jT8iv76BX6foO+rp//y/sN381/H+x/r6eunX05++uqpt4/vPv6P736Y+8O41rvxrn33zV9JvyGdLx/B8dP7D//h3ff7p6G//v+/jvZdPX2NAABfPX14+R2F8ldP737/20HasKzf/WKQDJ9dv3r6z7P+15/bh/bDT/sT9Msv2Sm+eprv2scf339ov7wE+8RPfksYEhtl+0fy37/77tdfrAunvXwkf/xQHz/W/Of382//+DOmr56+b//vf/r5px9//ul/qh/++tO3/9J+3J+tdNT9ofwwmP7lt69++vrJqbAs9enl909qv8Ll6eunzDUJvApJta1pTow85qih3TAXL1k9hgxaKycJ4fKuELCqr2q/nbm/g6evn6bIkgCZXXFmJ2yavJawaDHREMLZuRAoAUKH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';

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
