#!/usr/bin/env node
/**
 * Deterministic M89 site-stratum pool compiler CLI (`--dry-run` or `--projections ... --write-shards`).
 *
 * - `--dry-run`: decodes live `shards/m89/` `.ohge v2` shards, compiles clean Tier-1 `n >= 3`
 *   site-stratum anchors via `dist/siteStratumPool.js`, and prints per-(epoch x worldScope)
 *   diagnostics without mutating committed shards.
 * - `--projections <jsonl> --basis-meta <json> --write-shards`: upgrades archive-matched ancient
 *   burials and modern reference groups to native Sovereign Apache-2.0 `OpenPCA-25` (`basisCode = 3`,
 *   `open_pane_25d`), compiles clean `n >= 3` named-burial-backed site-stratum anchors
 *   (`excludeFromKde = false`, Empirical Bayes `effectiveN / (effectiveN + 5.0)`), and emits
 *   rebuilt `shards/m89/` `.ohge v2` shards + `src/m89Manifest.ts` (`<= 1,650,000 B`).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { canonicalId, readLedger, reconcileWithLedger } from './m89-archive-reconcile.mjs';
import { extractSampleIdTokens, extractTrailingSampleToken } from './m89-dedup-helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const EPOCH_ORDER = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern'];
const ANCIENT_EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];
const REGIONAL_SCOPES = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
const VALID_AADR_ASSESS = new Set(['', '..', 'n/a', 'pass', 'provisional_pass', 'merge_pass']);
const ARCHIVE_PRIORITY = Object.freeze({ 'minotaur-archive': 3, 'community-archive': 2, 'aadr-archive': 1 });
const MAX_TOTAL_BYTES_V360 = 1_650_000;
const MAX_RMSE_V360 = 0.00015;

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function align4KiB(bytes, factor = 1.25) {
  return Math.ceil((bytes * factor) / 4096) * 4096;
}

function compressSmallest(buf) {
  const tries = [6, 7, 8, 9].flatMap(level => [2, 3, 4, 5, 6, 8].map(memLevel => deflateRawSync(buf, { level, memLevel })));
  return new Uint8Array(tries.reduce((best, t) => (t.length < best.length ? t : best)));
}

function normPopKey(s) {
  return String(s ?? '')
    .replace(/\.(?:DG|SDG|SG|HO|AG|TW|WGA)$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function safeSlug(s, maxLen = 24) {
  const clean = String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/, '');
  return clean || 'Site';
}

function formatDateLabel(yr) {
  const r = Math.round(yr);
  return r < 0 ? `${Math.abs(r)} BCE` : `${r} CE`;
}

function aggregateShareMaps(members, field, yNorm, opts) {
  const acc = new Map();
  let total = 0;
  for (const m of members) {
    const sh = m[field];
    if (!sh) continue;
    for (const [k, v] of Object.entries(sh)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        acc.set(k, (acc.get(k) ?? 0) + v);
        total += v;
      }
    }
  }
  if (acc.size === 0 || total <= 0) return undefined;
  const raw = {};
  for (const [k, v] of [...acc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    raw[k] = v / total;
  }
  if (field === 'ySubcladeShares') {
    return yNorm.normalizeYSubcladeShares(raw, opts);
  }
  const out = {};
  let sum = 0;
  for (const [k, v] of Object.entries(raw)) {
    const q = Math.round(v * 10_000) / 10_000;
    if (q > 0) {
      out[k] = q;
      sum += q;
    }
  }
  if (Object.keys(out).length === 0 || sum <= 0) return undefined;
  if (sum > 1.004) {
    for (const k of Object.keys(out)) out[k] = Math.round((out[k] / sum) * 10_000) / 10_000;
  }
  return out;
}

function loadProjections(projectionsPath) {
  const byCid = new Map();
  const bestModernByCid = new Map();
  const rawLines = readFileSync(projectionsPath, 'utf8').split(/\r?\n/);
  let totalRecords = 0;
  let ancientRecords = 0;
  let modernRecords = 0;

  const isBetter = (cand, cur) => {
    if (!cur) return true;
    const ca = VALID_AADR_ASSESS.has(String(cand.assessment ?? '').trim().toLowerCase()) ? 1 : 0;
    const cu = VALID_AADR_ASSESS.has(String(cur.assessment ?? '').trim().toLowerCase()) ? 1 : 0;
    if (ca !== cu) return ca > cu;
    if (cand.snpCount !== cur.snpCount) return cand.snpCount > cur.snpCount;
    const pa = ARCHIVE_PRIORITY[cand.archive] ?? 0;
    const pu = ARCHIVE_PRIORITY[cur.archive] ?? 0;
    if (pa !== pu) return pa > pu;
    return cand.sampleId < cur.sampleId;
  };

  for (const line of rawLines) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    totalRecords += 1;
    const dt = String(rec.dateType ?? '').toLowerCase();
    if (dt === 'modern') {
      modernRecords += 1;
      const assess = String(rec.assessment ?? '').trim().toLowerCase();
      if (VALID_AADR_ASSESS.has(assess) && Array.isArray(rec.coords) && rec.coords.length === 25) {
        const mcId = canonicalId(rec.sampleId);
        if (mcId && isBetter(rec, bestModernByCid.get(mcId))) {
          bestModernByCid.set(mcId, rec);
        }
      }
    } else {
      ancientRecords += 1;
    }

    const cids = new Set(rec.canonicalIds ?? []);
    const sc = canonicalId(rec.sampleId);
    if (sc) cids.add(sc);
    for (const cid of cids) {
      const prev = byCid.get(cid);
      if (isBetter(rec, prev)) {
        const mergedEdges = prev ? [...(prev.kinshipEdges ?? []), ...(rec.kinshipEdges ?? [])] : [...(rec.kinshipEdges ?? [])];
        const mtC =
          prev?.mtContaminationPct != null && rec.mtContaminationPct != null
            ? Math.max(prev.mtContaminationPct, rec.mtContaminationPct)
            : (rec.mtContaminationPct ?? prev?.mtContaminationPct ?? null);
        const xC =
          prev?.chrXContaminationPct != null && rec.chrXContaminationPct != null
            ? Math.max(prev.chrXContaminationPct, rec.chrXContaminationPct)
            : (rec.chrXContaminationPct ?? prev?.chrXContaminationPct ?? null);
        byCid.set(cid, { ...rec, kinshipEdges: mergedEdges, mtContaminationPct: mtC, chrXContaminationPct: xC });
      } else if (prev) {
        if (rec.kinshipEdges?.length) prev.kinshipEdges = [...(prev.kinshipEdges ?? []), ...rec.kinshipEdges];
        if (rec.mtContaminationPct != null) {
          prev.mtContaminationPct =
            prev.mtContaminationPct == null ? rec.mtContaminationPct : Math.max(prev.mtContaminationPct, rec.mtContaminationPct);
        }
        if (rec.chrXContaminationPct != null) {
          prev.chrXContaminationPct =
            prev.chrXContaminationPct == null ? rec.chrXContaminationPct : Math.max(prev.chrXContaminationPct, rec.chrXContaminationPct);
        }
      }
    }
  }

  const modernAccum = new Map();
  for (const rec of bestModernByCid.values()) {
    const keys = new Set();
    const gk = normPopKey(rec.groupName);
    if (gk) keys.add(gk);
    const ck = normPopKey(rec.country);
    if (ck && gk && !gk.startsWith(ck)) keys.add(`${ck}_${gk}`);
    for (const k of keys) {
      let entry = modernAccum.get(k);
      if (!entry) {
        entry = { sum: new Float64Array(25), count: 0 };
        modernAccum.set(k, entry);
      }
      for (let d = 0; d < 25; d++) entry.sum[d] += rec.coords[d];
      entry.count += 1;
    }
  }

  const modernCentroids = new Map();
  for (const [k, v] of modernAccum.entries()) {
    if (v.count > 0) {
      modernCentroids.set(
        k,
        Array.from(v.sum, s => Number((s / v.count).toFixed(6))),
      );
    }
  }
  return { byCid, modernCentroids, totalRecords, ancientRecords, modernRecords };
}

function candidateCidsForBurial(row, ledgerPerson) {
  const cids = new Set();
  if (ledgerPerson?.ids) {
    for (const id of ledgerPerson.ids) {
      const c = canonicalId(id);
      if (c) cids.add(c);
    }
  }
  for (const tok of extractSampleIdTokens(row)) {
    const bare = tok.includes(':') ? tok.slice(tok.indexOf(':') + 1) : tok;
    const c = canonicalId(bare);
    if (c) cids.add(c);
  }
  const tr = extractTrailingSampleToken(row.groupId);
  if (tr) {
    const c = canonicalId(tr);
    if (c) cids.add(c);
  }
  const tail = row.groupId.split('_').at(-1);
  if (tail && tail.length >= 3 && /\d/.test(tail) && /[A-Za-z]/.test(tail)) {
    const c = canonicalId(tail);
    if (c) cids.add(c);
  }
  return [...cids];
}

/**
 * Bound direct-edge kinship components to `max_component_size <= 50` and
 * `max_countries_per_root <= 2` before invoking `compileSiteStratumPools`.
 * Genuine single-cemetery mega-pedigrees (>50 connected relatives) are greedily
 * pruned by max-SNP MIS so relatives remain clickable pins without triggering
 * false hub-chain rejections.
 */
function sanitizeKinshipGraph(burials) {
  const byId = new Map(burials.map(b => [b.id, b]));
  const adj = new Map();
  const addEdge = (a, b, deg) => {
    if (a === b || !byId.has(a) || !byId.has(b) || deg > 2.5) return;
    const ca = byId.get(a).country.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    const cb = byId.get(b).country.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    if (ca !== cb) return; // direct 1st/2nd-deg relatives within site pooling are same-country
    let ma = adj.get(a);
    if (!ma) { ma = new Map(); adj.set(a, ma); }
    ma.set(b, Math.min(ma.get(b) ?? 99, deg));
    let mb = adj.get(b);
    if (!mb) { mb = new Map(); adj.set(b, mb); }
    mb.set(a, Math.min(mb.get(a) ?? 99, deg));
  };

  for (const b of burials) {
    for (const e of b.kinshipEdges ?? []) addEdge(b.id, e.targetId, e.degree);
  }

  // Find components > 50 (real mega-pedigrees like Avar Mödling) and pre-prune via max-SNP MIS
  const visited = new Set();
  const megaPrunedIds = new Set();
  for (const id of adj.keys()) {
    if (visited.has(id)) continue;
    const comp = [];
    const stack = [id];
    visited.add(id);
    while (stack.length > 0) {
      const cur = stack.pop();
      comp.push(cur);
      const nbs = adj.get(cur);
      if (nbs) {
        for (const nb of nbs.keys()) {
          if (!visited.has(nb)) {
            visited.add(nb);
            stack.push(nb);
          }
        }
      }
    }
    if (comp.length > 50) {
      const ordered = comp.slice().sort((a, b) => {
        const sa = byId.get(a).snpCount ?? -1;
        const sb = byId.get(b).snpCount ?? -1;
        if (sb !== sa) return sb - sa;
        return a < b ? -1 : a > b ? 1 : 0;
      });
      const compSet = new Set(comp);
      const pruned = new Set();
      for (const cur of ordered) {
        if (pruned.has(cur)) continue;
        const nbs = adj.get(cur);
        if (nbs) {
          for (const nb of nbs.keys()) {
            if (compSet.has(nb)) pruned.add(nb);
          }
        }
      }
      for (const p of pruned) megaPrunedIds.add(p);
      // Clear edges inside mega-component since MIS is already exact
      for (const cur of comp) adj.delete(cur);
    }
  }

  return {
    megaPrunedIds,
    edgesFor: id => {
      const m = adj.get(id);
      if (!m) return [];
      return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([targetId, degree]) => ({ targetId, degree }));
    },
  };
}

function emitM89ManifestTs(manifestObj) {
  const buf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
  const cap = align4KiB(buf.length, 1.25);
  const b64 = deflateRawSync(buf, { level: 9 }).toString('base64');
  return [
    "import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';",
    "import type { OhgeV2BasisKind, OhgeV2Epoch } from './ohgeV2.js';",
    "import type { RegionalWorldScopeId } from './types.js';",
    '',
    '/** Tight 4 KiB-aligned fail-closed output ceiling guarding M89 manifest raw-DEFLATE decoding. */',
    `export const M89_MANIFEST_MAX_INFLATED_BYTES = ${cap} as const;`,
    '',
    "export type M89Epoch = Exclude<OhgeV2Epoch, 'multi_epoch'>;",
    '',
    'export interface M89OpenPca25BasisSummary {',
    "  readonly paneReferencePanelId: 'openpca25_1kgp_hgdp_sgdp_v1';",
    "  readonly paneScaleMode: 'unit_sum_rms_normalized';",
    '  readonly paneBasisSha256: string;',
    '  readonly paneSampleCount: number;',
    '  readonly snpCount: number;',
    '  readonly dimensions: 25;',
    '  readonly orthonormalityMaxErr: number;',
    '  readonly alpha50kEmpirical: number;',
    '}',
    '',
    'export interface M89SharedDictIntegrity {',
    "  readonly shardPath: 'shared-dict.ohge';",
    "  readonly subpath: './m89-shards/shared-dict.ohge';",
    '  readonly dictHash32: number;',
    '  readonly ohgeFileBytes: number;',
    '  readonly inflatedBytes: number;',
    '  readonly crc32Compressed: string;',
    '  readonly sha256Inflated: string;',
    '  readonly sha256File: string;',
    '}',
    '',
    'export interface M89ShardManifestEntry {',
    '  readonly shardPath: string;',
    '  readonly subpath: string;',
    "  readonly track: 'track_a' | 'track_b';",
    "  readonly granularity: 'pooled';",
    '  readonly formatVersion: 2;',
    '  readonly epoch: M89Epoch;',
    '  readonly worldScope: RegionalWorldScopeId;',
    '  readonly basisKind: OhgeV2BasisKind;',
    '  readonly vectorDims: number;',
    '  readonly vectorScale: number;',
    '  readonly rows: number;',
    '  readonly individuals: number;',
    '  readonly effectiveN: number;',
    '  readonly kdeQuarantinedRows: number;',
    '  readonly diasporaRows: number;',
    '  readonly inflatedBytes: number;',
    '  readonly ohgeFileBytes: number;',
    '  readonly compressedBodyBytes: number;',
    '  readonly maxOutputLengthCap: number;',
    '  readonly crc32Compressed: string;',
    '  readonly sha256Inflated: string;',
    '  readonly sha256File: string;',
    '  readonly uniqueDoiCount: number;',
    '}',
    '',
    'export interface M89TrackSummary {',
    '  readonly shardCount: number;',
    '  readonly totalRows: number;',
    '  readonly totalIndividuals: number;',
    '  readonly totalEffectiveN: number;',
    '  readonly totalOhgeBytes: number;',
    '  readonly totalInflatedBytes: number;',
    '  readonly uniqueDois: number;',
    '}',
    '',
    'export interface M89ShardManifest {',
    '  readonly schemaVersion: string;',
    '  readonly version: string;',
    '  readonly formatVersion: 2;',
    "  readonly deliveryTier: 'wave3a_ohge_v2_pooled' | 'wave3b_ohge_v2_pooled' | 'wave3c_ohge_v2_pooled' | 'wave3d_openpca25_ohge_v2';",
    '  readonly totalShards: number;',
    '  readonly totalUniqueCohorts: number;',
    '  readonly totalUniqueIndividuals: number;',
    '  readonly totalOhgeBytes: number;',
    '  readonly sharedDictBytes: number;',
    '  readonly combinedUniqueDois: number;',
    '  readonly vectorRmse25d: number;',
    '  readonly openPca25Basis?: M89OpenPca25BasisSummary;',
    '  readonly projectedAncientBurials?: number;',
    '  readonly strandedArchiveMatchedBurials?: number;',
    '  readonly lowSnpWithheldArchiveBurials?: number;',
    '  readonly activeSiteAnchors?: number;',
    '  readonly openPca25SiteAnchors?: number;',
    '  readonly legacyG25SiteAnchors?: number;',
    '  readonly activeSiteAnchorsByEpoch?: Readonly<Record<Exclude<M89Epoch, \'modern\'>, number>>;',
    '  readonly sharedDict: M89SharedDictIntegrity;',
    '  readonly byEpoch: Readonly<Record<M89Epoch, number>>;',
    '  readonly byScope?: Readonly<Record<RegionalWorldScopeId, number>>;',
    '  readonly trackA: M89TrackSummary;',
    '  readonly trackB: M89TrackSummary;',
    '  readonly shards: readonly M89ShardManifestEntry[];',
    '}',
    '',
    'export interface M89ShardIntegrityEntry {',
    '  readonly sha256File: string;',
    '  readonly sha256Inflated: string;',
    '  readonly crc32Compressed: string;',
    '  readonly ohgeFileBytes: number;',
    '  readonly inflatedBytes: number;',
    '  readonly maxOutputLengthCap: number;',
    '}',
    '',
    `const M89_MANIFEST_Z64 = '${b64}';`,
    '',
    'function decodeM89Manifest(z64: string): M89ShardManifest {',
    '  const raw = JSON.parse(',
    '    decodeUtf8Bytes(inflateRawBase64(z64, M89_MANIFEST_MAX_INFLATED_BYTES)),',
    '  ) as M89ShardManifest;',
    '  Object.freeze(raw.sharedDict);',
    '  if (raw.openPca25Basis) Object.freeze(raw.openPca25Basis);',
    '  if (raw.activeSiteAnchorsByEpoch) Object.freeze(raw.activeSiteAnchorsByEpoch);',
    '  Object.freeze(raw.byEpoch);',
    '  if (raw.byScope) Object.freeze(raw.byScope);',
    '  Object.freeze(raw.trackA);',
    '  Object.freeze(raw.trackB);',
    '  for (let i = 0; i < raw.shards.length; i++) Object.freeze(raw.shards[i]);',
    '  Object.freeze(raw.shards);',
    '  return Object.freeze(raw);',
    '}',
    '',
    `/** Complete M89 OpenPCA-25 \`.ohge v2\` manifest across all ${manifestObj.totalShards} shards + shared dictionary (strictly lazy). */`,
    'export const M89_SHARD_MANIFEST: M89ShardManifest = decodeM89Manifest(M89_MANIFEST_Z64);',
    '',
    '/** Authoritative SRI metadata for `shards/m89/shared-dict.ohge`. */',
    'export const M89_SHARED_DICT_INTEGRITY: M89SharedDictIntegrity = M89_SHARD_MANIFEST.sharedDict;',
    '',
    '/** Authoritative SHA-256 SRI and DEFLATE-cap integrity map keyed by canonical `shardPath`. */',
    'export const M89_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, M89ShardIntegrityEntry>> = (() => {',
    '  const rec = Object.create(null) as Record<string, M89ShardIntegrityEntry>;',
    '  for (let i = 0; i < M89_SHARD_MANIFEST.shards.length; i++) {',
    '    const s = M89_SHARD_MANIFEST.shards[i];',
    '    rec[s.shardPath] = Object.freeze({',
    '      sha256File: s.sha256File,',
    '      sha256Inflated: s.sha256Inflated,',
    '      crc32Compressed: s.crc32Compressed,',
    '      ohgeFileBytes: s.ohgeFileBytes,',
    '      inflatedBytes: s.inflatedBytes,',
    '      maxOutputLengthCap: s.maxOutputLengthCap,',
    '    });',
    '  }',
    '  return Object.freeze(rec);',
    '})();',
    '',
    'const ENTRY_BY_KEY = new Map<string, M89ShardManifestEntry>(',
    '  M89_SHARD_MANIFEST.shards.map(s => [`${s.track}|${s.epoch}|${s.worldScope}`, s]),',
    ');',
    '',
    '/** Look up the manifest entry for a specific `(track, epoch, worldScope)` M89 `.ohge v2` shard. */',
    'export function getM89ShardEntry(',
    "  track: 'track_a' | 'track_b',",
    '  epoch: M89Epoch,',
    '  worldScope: RegionalWorldScopeId,',
    '): M89ShardManifestEntry | undefined {',
    '  return ENTRY_BY_KEY.get(`${track}|${epoch}|${worldScope}`);',
    '}',
    '',
  ].join('\n');
}

export async function runM89SiteAveragesDryRun() {
  const m89Manifest = await imp('m89Manifest.js');
  const m89Loader = await imp('m89Loader.js');
  const pool = await imp('siteStratumPool.js');

  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  const openBurials = [];
  const legacyTrackABurials = [];
  const allAncientWithPlaceholderCoords = [];
  const cellMeta = new Map();
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      cellMeta.set(`${ep}|${sc}`, { epoch: ep, worldScope: sc, namedBurials: 0, trackABurials: 0, trackBBurials: 0 });
    }
  }

  const zeroVec25 = Array(25).fill(0);
  let namedAncientBurials = 0;
  let trackACount = 0;
  let trackBCount = 0;

  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const meta = cellMeta.get(`${entry.epoch}|${entry.worldScope}`);

    for (const row of dec.pooledRows) {
      if (row.n !== 1) continue; // skip already-compiled site-stratum anchors in dry-run burial summary
      namedAncientBurials += 1;
      const hasCoords = Array.isArray(row.coords) && row.coords.length === 25;
      if (hasCoords) trackACount += 1;
      else trackBCount += 1;
      if (meta) {
        meta.namedBurials += 1;
        if (hasCoords) meta.trackABurials += 1;
        else meta.trackBBurials += 1;
      }

      const cultureTag = row.m68Subgroup ?? row.m26Horizon ?? null;
      const baseInput = {
        id: row.id,
        display: row.display,
        epoch: entry.epoch,
        worldScope: entry.worldScope,
        country: row.country,
        site: row.site,
        groupId: row.groupId,
        lat: row.lat,
        lon: row.lon,
        dateMeanCe: row.dateMeanCe,
        cal14cMinCe: row.cal14cMinCe,
        cal14cMaxCe: row.cal14cMaxCe,
        coords: hasCoords ? row.coords : null,
        snpCount: null,
        isLegacyTrackA: hasCoords,
        cultureTag,
        isOutlier: row.isOutlier,
        isMinorityDiasporaEnclave: row.isMinorityDiasporaEnclave,
        primaryDoi: row.primaryDoi,
        dois: row.dois,
      };
      if (entry.track === 'track_b') openBurials.push(baseInput);
      else legacyTrackABurials.push(baseInput);
      allAncientWithPlaceholderCoords.push({
        ...baseInput,
        coords: zeroVec25,
        isLegacyTrackA: true,
      });
    }
  }

  // Strictly segregate basisCode=3 (OpenPCA-25) and basisCode=1 (Legacy G25)
  const compiledOpen = pool.compileSiteStratumPools(openBurials);
  const compiledLegacy = pool.compileSiteStratumPools(legacyTrackABurials);
  const compiledPotential = pool.compileSiteStratumPools(allAncientWithPlaceholderCoords);

  const openByCell = new Map(compiledOpen.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));
  const legByCell = new Map(compiledLegacy.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));
  const potByCell = new Map(compiledPotential.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));

  const cells = [];
  let totalPotentialAB = 0;
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const key = `${ep}|${sc}`;
      const m = cellMeta.get(key);
      const ob = openByCell.get(key);
      const lg = legByCell.get(key);
      const pot = potByCell.get(key);
      const activeTotal = (ob?.activeSiteAnchors ?? 0) + (lg?.activeSiteAnchors ?? 0);
      const potActive = Math.max(activeTotal, pot?.activeSiteAnchors ?? 0);
      totalPotentialAB += potActive;
      cells.push({
        epoch: ep,
        worldScope: sc,
        namedBurials: m.namedBurials,
        trackABurials: m.trackABurials,
        trackBBurials: m.trackBBurials,
        tier1EligibleTrackA: (ob?.tier1EligibleBurials ?? 0) + (lg?.tier1EligibleBurials ?? 0),
        trackAActiveSiteAnchors: activeTotal,
        trackAActiveIndividuals: (ob?.activeIndividuals ?? 0) + (lg?.activeIndividuals ?? 0),
        trackARegionalQuarantined: (ob?.regionalQuarantinedAnchors ?? 0) + (lg?.regionalQuarantinedAnchors ?? 0),
        potentialTrackABSiteAnchors: potActive,
      });
    }
  }

  return {
    dryRun: true,
    mutatedShards: false,
    totals: {
      namedAncientBurials,
      trackABurials: trackACount,
      trackBBurials: trackBCount,
      tier1EligibleTrackA: compiledOpen.stats.tier1EligibleBurials + compiledLegacy.stats.tier1EligibleBurials,
      trackAActiveSiteAnchors: compiledOpen.stats.activeSiteAnchors + compiledLegacy.stats.activeSiteAnchors,
      trackAActiveIndividuals: compiledOpen.stats.activeIndividuals + compiledLegacy.stats.activeIndividuals,
      trackARegionalQuarantined:
        compiledOpen.stats.regionalQuarantinedAnchors + compiledLegacy.stats.regionalQuarantinedAnchors,
      potentialTrackABSiteAnchors: totalPotentialAB,
    },
    cells,
  };
}

function loadAadrSnpMap(aadrJannoPath) {
  const map = new Map();
  if (!aadrJannoPath || !existsSync(aadrJannoPath)) return map;
  const lines = readFileSync(aadrJannoPath, 'utf8').split(/\r?\n/);
  if (lines.length < 2) return map;
  const hdr = lines[0].replace(/^\ufeff/, '').split('\t');
  const iPid = hdr.indexOf('Poseidon_ID');
  const iInd = hdr.indexOf('AADR_Individual_ID');
  const iSnp = hdr.indexOf('AADR_SNPs_1240k');
  if (iSnp < 0) return map;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = lines[i].split('\t');
    const snps = Number(cols[iSnp]) || 0;
    for (const idx of [iPid, iInd]) {
      if (idx < 0 || !cols[idx]) continue;
      const cid = canonicalId(cols[idx]);
      if (cid) map.set(cid, Math.max(map.get(cid) ?? -1, snps));
    }
  }
  return map;
}

export async function buildOpenPca25M89Shards({ projectionsPath, basisMetaPath, aadrJannoPath = '', writeShards = false }) {
  const v2 = await imp('ohgeV2.js');
  const m89Manifest = await imp('m89Manifest.js');
  const m89Loader = await imp('m89Loader.js');
  const yNorm = await imp('yCladeNormalizer.js');
  const pool = await imp('siteStratumPool.js');

  const basisMeta = JSON.parse(readFileSync(basisMetaPath, 'utf8'));
  const aadrSnpMap = loadAadrSnpMap(aadrJannoPath);
  const paneMeta = {
    paneScaleMode: basisMeta.paneScaleMode,
    paneBasisSha256: basisMeta.paneBasisSha256,
    paneReferencePanelId: basisMeta.paneReferencePanelId,
    paneSampleCount: basisMeta.paneSampleCount,
    basisLabel: 'open_pane_25d',
  };

  console.log(`[v3.6.0] Loading OpenPCA-25 projections from ${projectionsPath} ...`);
  const { byCid, modernCentroids, totalRecords, ancientRecords, modernRecords } = loadProjections(projectionsPath);
  console.log(
    `[v3.6.0] Loaded ${totalRecords} projections (${ancientRecords} ancient, ${modernRecords} modern, ${byCid.size} canonical IDs, ${modernCentroids.size} modern pop centroids)`,
  );

  // Decode existing v3.5.0/current M89 rows (filtering out any previous SitePool_ rows so rebuilds are idempotent)
  const prevDict = m89Loader.decodeM89SharedDictBytes(
    new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
  );
  const existingRows = [];
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, prevDict);
    for (const row of dec.pooledRows) {
      if (entry.epoch !== 'modern' && row.groupId.startsWith('SitePool_')) continue;
      existingRows.push({ ...row, origTrack: entry.track });
    }
  }

  const ledger = readLedger();
  const reconciled = reconcileWithLedger(existingRows, ledger);

  const trackARows = [];
  const trackBRows = [];
  const burialById = new Map();
  const cidToBurialId = new Map();
  const rawOpenPca25Burials = [];
  const legacyTrackABurials = [];
  let matchedAncientCount = 0;
  let archiveMatchedCount = 0;
  let unmatchedArchiveLowSnp = 0;
  let strandedAadrEligibleCount = 0;
  let unmatchedArchiveNonAadr = 0;
  let matchedModernCount = 0;

  for (const row of existingRows) {
    const { origTrack, ...cleanRow } = row;
    if (cleanRow.epoch === 'modern') {
      const k1 = normPopKey(cleanRow.groupId);
      const k2 = normPopKey(`${cleanRow.country}_${cleanRow.site}`);
      const mc = modernCentroids.get(k1) ?? modernCentroids.get(k2) ?? null;
      if (mc) {
        matchedModernCount += 1;
        trackBRows.push({ ...cleanRow, coords: mc });
      } else if (origTrack === 'track_a' && cleanRow.coords !== null) {
        trackARows.push(cleanRow);
      } else {
        trackBRows.push({ ...cleanRow, coords: null });
      }
      continue;
    }

    // Ancient named burial (n === 1)
    const person = reconciled.personByPin.get(row) ?? null;
    if (person) archiveMatchedCount += 1;
    const cids = candidateCidsForBurial(cleanRow, person);
    let bestProj = null;
    for (const cid of cids) {
      const cand = byCid.get(cid);
      if (cand && (!bestProj || cand.snpCount > bestProj.snpCount)) {
        bestProj = cand;
      }
    }

    if (bestProj) {
      matchedAncientCount += 1;
      const upgraded = { ...cleanRow, coords: bestProj.coords, excludeFromKde: true };
      trackBRows.push(upgraded);
      burialById.set(upgraded.id, upgraded);
      for (const cid of cids) {
        if (!cidToBurialId.has(cid)) cidToBurialId.set(cid, upgraded.id);
      }
      for (const cid of bestProj.canonicalIds ?? []) {
        if (!cidToBurialId.has(cid)) cidToBurialId.set(cid, upgraded.id);
      }
      const effectiveSnpCount = bestProj.lowCoverageFlag
        ? Math.min(bestProj.snpCount, 49_999)
        : bestProj.snpCount;
      rawOpenPca25Burials.push({
        id: upgraded.id,
        display: upgraded.display,
        epoch: upgraded.epoch,
        worldScope: upgraded.worldScope,
        country: upgraded.country,
        site: upgraded.site,
        groupId: upgraded.groupId,
        lat: upgraded.lat,
        lon: upgraded.lon,
        dateMeanCe: upgraded.dateMeanCe,
        cal14cMinCe: upgraded.cal14cMinCe,
        cal14cMaxCe: upgraded.cal14cMaxCe,
        coords: upgraded.coords,
        snpCount: effectiveSnpCount,
        isLegacyTrackA: false,
        alphaLsq: bestProj.alphaLsq,
        mtContaminationPct: bestProj.mtContaminationPct,
        chrXContaminationPct: bestProj.chrXContaminationPct,
        cultureTag: upgraded.m68Subgroup ?? upgraded.m26Horizon ?? null,
        rawKinshipEdges: bestProj.kinshipEdges ?? [],
        isOutlier: upgraded.isOutlier,
        isMinorityDiasporaEnclave: upgraded.isMinorityDiasporaEnclave,
        primaryDoi: upgraded.primaryDoi,
        dois: upgraded.dois,
      });
    } else {
      if (person) {
        let maxAadrSnps = -1;
        for (const cid of cids) {
          if (aadrSnpMap.has(cid)) maxAadrSnps = Math.max(maxAadrSnps, aadrSnpMap.get(cid));
        }
        if (maxAadrSnps >= 30_000) strandedAadrEligibleCount += 1;
        else if (maxAadrSnps >= 0) unmatchedArchiveLowSnp += 1;
        else unmatchedArchiveNonAadr += 1;
      }
      if (origTrack === 'track_a' && cleanRow.coords !== null) {
        const legacy = { ...cleanRow, excludeFromKde: true };
        trackARows.push(legacy);
        burialById.set(legacy.id, legacy);
        legacyTrackABurials.push({
          id: legacy.id,
          display: legacy.display,
          epoch: legacy.epoch,
          worldScope: legacy.worldScope,
          country: legacy.country,
          site: legacy.site,
          groupId: legacy.groupId,
          lat: legacy.lat,
          lon: legacy.lon,
          dateMeanCe: legacy.dateMeanCe,
          cal14cMinCe: legacy.cal14cMinCe,
          cal14cMaxCe: legacy.cal14cMaxCe,
          coords: legacy.coords,
          snpCount: null,
          isLegacyTrackA: true,
          cultureTag: legacy.m68Subgroup ?? legacy.m26Horizon ?? null,
          isOutlier: legacy.isOutlier,
          isMinorityDiasporaEnclave: legacy.isMinorityDiasporaEnclave,
          primaryDoi: legacy.primaryDoi,
          dois: legacy.dois,
        });
      } else {
        trackBRows.push({ ...cleanRow, coords: null, excludeFromKde: true });
      }
    }
  }

  const unmatchedArchiveMatched = unmatchedArchiveLowSnp + unmatchedArchiveNonAadr + strandedAadrEligibleCount;
  console.log(
    `[v3.6.0] Ancient matching: ${matchedAncientCount} projected into OpenPCA-25 ` +
      `(archiveMatched=${archiveMatchedCount}, strandedAadrGe30k=${strandedAadrEligibleCount}, ` +
      `aadrLowSnpLt30k=${unmatchedArchiveLowSnp}, nonAadrUnmatched=${unmatchedArchiveNonAadr}, ` +
      `legacyTrackABurials=${legacyTrackABurials.length}, modernMatched=${matchedModernCount})`,
  );

  // Resolve direct-edge kinship targets to burial IDs and sanitize mega-pedigrees
  const resolvedInputs = rawOpenPca25Burials.map(b => {
    const edges = [];
    for (const ke of b.rawKinshipEdges) {
      const tgt = cidToBurialId.get(ke.targetCanonical);
      if (tgt && tgt !== b.id) edges.push({ targetId: tgt, degree: ke.degree });
    }
    const { rawKinshipEdges: _, ...rest } = b;
    return { ...rest, kinshipEdges: edges };
  });
  const kinSan = sanitizeKinshipGraph(resolvedInputs);
  const poolInputs = resolvedInputs
    .filter(b => !kinSan.megaPrunedIds.has(b.id))
    .map(b => ({ ...b, kinshipEdges: kinSan.edgesFor(b.id) }));

  console.log(
    `[v3.6.0] Running compileSiteStratumPools on ${poolInputs.length} OpenPCA-25 burials ` +
      `(mega-pedigree pre-pruned=${kinSan.megaPrunedIds.size}) + ${legacyTrackABurials.length} segregated legacy Track A burials ...`,
  );
  const compiledOpen = pool.compileSiteStratumPools(poolInputs);
  const compiledLegacy = pool.compileSiteStratumPools(legacyTrackABurials);

  const activeSiteAnchorsByEpoch = Object.fromEntries(ANCIENT_EPOCHS.map(e => [e, 0]));
  let openPca25SiteAnchorCount = 0;
  let legacyG25SiteAnchorCount = 0;
  const seqByCell = new Map();

  const appendAnchors = (compiledRes, targetList, idPrefix, groupPrefix) => {
    let added = 0;
    for (const anchor of compiledRes.siteAnchors) {
      if (anchor.excludeFromKde || anchor.isOutlier || anchor.effectiveN < 3) continue;
      const members = anchor.memberIds.map(id => burialById.get(id)).filter(Boolean);
      if (members.length < 3) continue;

      const doiCounts = new Map();
      const allDois = new Set();
      for (const m of members) {
        doiCounts.set(m.primaryDoi, (doiCounts.get(m.primaryDoi) ?? 0) + 1);
        for (const d of m.dois) allDois.add(d);
      }
      const primaryDoi = [...doiCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      const dois = [...allDois].sort();
      const spdx = members[0].spdx;

      const ySubcladeShares = aggregateShareMaps(members, 'ySubcladeShares', yNorm, {
        worldScope: anchor.worldScope,
        epoch: anchor.epoch,
        n: anchor.n,
        clearModernSingleCladeSpike: false,
      });
      const mtSubcladeShares = aggregateShareMaps(members, 'mtSubcladeShares', yNorm, {});

      const cellK = `${idPrefix}|${anchor.epoch}|${anchor.worldScope}`;
      const seq = (seqByCell.get(cellK) ?? 0) + 1;
      seqByCell.set(cellK, seq);
      const epochTag = anchor.epoch === 'copper_bronze' ? 'BA' : anchor.epoch === 'iron_age' ? 'IA' : safeSlug(anchor.epoch, 10);
      const cSlug = safeSlug(anchor.country, 18);
      const sSlug = safeSlug(anchor.site, 20);
      const dSlug = anchor.dateMeanCe < 0 ? `${Math.abs(Math.round(anchor.dateMeanCe))}BCE` : `${Math.round(anchor.dateMeanCe)}CE`;
      const groupId = `${groupPrefix}_${cSlug}_${sSlug}_${epochTag}_${dSlug}_s${seq}`;
      const rawDisp = `${anchor.country} ${anchor.site} Site Pool (${formatDateLabel(anchor.dateMeanCe)}, n=${anchor.n})`;
      const display = yNorm.dedupeLeadingCountryPrefix(rawDisp, anchor.country);

      targetList.push({
        id: `${idPrefix}_${anchor.epoch}_${anchor.worldScope}_${seq}`,
        display,
        epoch: anchor.epoch,
        worldScope: anchor.worldScope,
        country: anchor.country,
        site: anchor.site,
        groupId,
        lat: Number(anchor.lat.toFixed(4)),
        lon: Number(anchor.lon.toFixed(4)),
        n: anchor.n,
        effectiveN: anchor.effectiveN,
        dateMeanCe: Math.round(anchor.dateMeanCe),
        cal14cMinCe: Math.round(anchor.cal14cMinCe),
        cal14cMaxCe: Math.round(anchor.cal14cMaxCe),
        isOutlier: false,
        excludeFromKde: false,
        isMinorityDiasporaEnclave: false,
        primaryDoi,
        dois,
        spdx,
        ...(ySubcladeShares ? { ySubcladeShares } : {}),
        ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
        m26Horizon: members.find(m => m.m26Horizon)?.m26Horizon ?? null,
        m68Subgroup: anchor.cultureTag !== 'unspecified' ? members.find(m => m.m68Subgroup)?.m68Subgroup ?? null : null,
        coords: anchor.coords.map(v => Number(v.toFixed(6))),
      });
      added += 1;
      activeSiteAnchorsByEpoch[anchor.epoch] += 1;
    }
    return added;
  };

  openPca25SiteAnchorCount = appendAnchors(compiledOpen, trackBRows, 'sp_open', 'SitePool');
  legacyG25SiteAnchorCount = appendAnchors(compiledLegacy, trackARows, 'sp_g25', 'SitePool');
  const activeSiteAnchorCount = openPca25SiteAnchorCount + legacyG25SiteAnchorCount;
  const strandedArchiveMatched = aadrSnpMap.size > 0 ? strandedAadrEligibleCount : unmatchedArchiveMatched;

  console.log(
    `[v3.6.0] Compiled ${activeSiteAnchorCount} active n>=3 site-stratum anchors ` +
      `(OpenPCA-25=${openPca25SiteAnchorCount}, segregated Legacy G25=${legacyG25SiteAnchorCount}): ` +
      JSON.stringify(activeSiteAnchorsByEpoch),
  );

  if (!writeShards) {
    return {
      wroteShards: false,
      matchedAncientCount,
      strandedArchiveMatched,
      activeSiteAnchorCount,
      activeSiteAnchorsByEpoch,
      trackACount: trackARows.length,
      trackBCount: trackBRows.length,
    };
  }

  // Deterministic content-ordered implicit row IDs
  const contentKey = r =>
    [r.country, r.site, r.groupId, r.lat, r.lon, r.dateMeanCe, r.n, r.primaryDoi, r.display].join('\u0000');
  for (const list of [trackARows, trackBRows]) {
    const keyed = list.map(r => [contentKey(r), r]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    list.splice(0, list.length, ...keyed.map(([, r]) => r));
    list.forEach((r, i) => {
      r.id = `row_${String(i).padStart(6, '0')}`;
    });
  }

  const allRows = [...trackARows, ...trackBRows];
  const sharedDict = v2.buildOhgeV2SharedDictionary(allRows);
  const sharedDictBytes = v2.encodeOhgeV2SharedDictionary(sharedDict, compressSmallest);
  const decodedDict = v2.decodeOhgeV2SharedDictionary(sharedDictBytes);
  if (decodedDict.dictHash32 !== sharedDict.dictHash32) {
    throw new Error('Shared dictionary round-trip dictHash32 mismatch');
  }
  const dictInflatedLen =
    (sharedDictBytes[4] | (sharedDictBytes[5] << 8) | (sharedDictBytes[6] << 16) | (sharedDictBytes[7] << 24)) >>> 0;
  const dictCrc =
    ((sharedDictBytes[12] | (sharedDictBytes[13] << 8) | (sharedDictBytes[14] << 16) | (sharedDictBytes[15] << 24)) >>> 0)
      .toString(16)
      .padStart(8, '0');
  const dictShaInflated = Buffer.from(sharedDictBytes.subarray(16, 48)).toString('hex');
  const dictShaFile = sha256Hex(sharedDictBytes);

  const entries = [];
  const taDois = new Set();
  const tbDois = new Set();
  const epCounts = Object.fromEntries(EPOCH_ORDER.map(e => [e, 0]));
  const scCounts = Object.fromEntries(REGIONAL_SCOPES.map(s => [s, 0]));
  const files = [];
  let sumSqErr = 0;
  let coordCount = 0;

  for (const [track, list] of [
    ['track_a', trackARows],
    ['track_b', trackBRows],
  ]) {
    const byCell = new Map();
    for (const r of list) {
      const k = `${r.epoch}|${r.worldScope}`;
      let arr = byCell.get(k);
      if (!arr) { arr = []; byCell.set(k, arr); }
      arr.push(r);
    }
    const trackDir = track === 'track_a' ? 'track-a-g25-pooled' : 'track-b-open-pooled';
    for (const epoch of EPOCH_ORDER) {
      for (const scope of REGIONAL_SCOPES) {
        const rows = byCell.get(`${epoch}|${scope}`);
        if (!rows || rows.length === 0) continue;
        const hasAnyVec = rows.some(r => r.coords !== null);
        const basisKind = track === 'track_a' ? 'official_g25_25d' : hasAnyVec ? 'open_pane_25d' : 'metadata_only';
        const fileBytes = v2.encodeOhgeV2Shard(rows, {
          track,
          basisKind,
          epoch,
          worldScope: scope,
          vectorScale: hasAnyVec ? 10_000 : 0,
          paneMeta: basisKind === 'open_pane_25d' ? paneMeta : null,
          sharedDict,
          implicitRowIds: true,
          compressRaw: compressSmallest,
        });
        const fileSha = sha256Hex(fileBytes);
        const decoded = v2.decodeOhgeV2Shard(fileBytes, {
          expectedFileSha256: fileSha,
          sharedDict: decodedDict,
        });
        if (decoded.pooledRows.length !== rows.length) {
          throw new Error(`Row count mismatch on ${trackDir}/${epoch}/${scope}`);
        }

        // Exact quantization RMSE verification
        const origByKey = new Map();
        for (const r of rows) {
          const k = `${r.country}|${r.site}|${r.groupId}|${Math.round(r.lat * 10000)}|${Math.round(r.lon * 10000)}|${r.dateMeanCe}|${r.n}`;
          let q = origByKey.get(k);
          if (!q) { q = []; origByKey.set(k, q); }
          q.push(r);
        }
        let inds = 0;
        let eff100 = 0;
        let kdeQ = 0;
        let diasp = 0;
        const cellDois = new Set();
        for (const dr of decoded.pooledRows) {
          const isSitePool = epoch !== 'modern' && dr.groupId.startsWith('SitePool_');
          if (!isSitePool) {
            inds += dr.n;
            eff100 += Math.round(dr.effectiveN * 100);
          }
          if (dr.excludeFromKde) kdeQ += 1;
          if (dr.isMinorityDiasporaEnclave) diasp += 1;
          epCounts[epoch] += 1;
          scCounts[scope] += 1;
          for (const d of dr.dois) {
            cellDois.add(d);
            if (track === 'track_a') taDois.add(d);
            else tbDois.add(d);
          }
          const okKey = `${dr.country}|${dr.site}|${dr.groupId}|${Math.round(dr.lat * 10000)}|${Math.round(dr.lon * 10000)}|${dr.dateMeanCe}|${dr.n}`;
          const orig = origByKey.get(okKey)?.shift();
          if (orig?.coords && dr.coords) {
            for (let d = 0; d < 25; d++) {
              const diff = dr.coords[d] - orig.coords[d];
              sumSqErr += diff * diff;
              coordCount += 1;
            }
          }
        }

        const shardPath = `${trackDir}/${epoch}/${scope}.ohge`;
        entries.push({
          shardPath,
          subpath: `./m89-shards/${shardPath}`,
          track,
          granularity: 'pooled',
          formatVersion: 2,
          epoch,
          worldScope: scope,
          basisKind,
          vectorDims: decoded.header.vectorDims,
          vectorScale: decoded.header.vectorScale,
          rows: rows.length,
          individuals: inds,
          effectiveN: Number((eff100 / 100).toFixed(2)),
          kdeQuarantinedRows: kdeQ,
          diasporaRows: diasp,
          inflatedBytes: decoded.header.inflatedByteLength,
          ohgeFileBytes: fileBytes.length,
          compressedBodyBytes: decoded.header.compressedByteLength,
          maxOutputLengthCap: align4KiB(decoded.header.inflatedByteLength, 1.25),
          crc32Compressed: decoded.header.crc32Compressed.toString(16).padStart(8, '0'),
          sha256Inflated: decoded.header.sha256InflatedHex,
          sha256File: fileSha,
          uniqueDoiCount: cellDois.size,
        });
        files.push([shardPath, fileBytes]);
      }
    }
  }

  const totalOhgeBytes = sharedDictBytes.length + files.reduce((a, [, b]) => a + b.length, 0);
  const vectorRmse25d = coordCount > 0 ? Number(Math.sqrt(sumSqErr / coordCount).toFixed(7)) : 0;
  if (totalOhgeBytes > MAX_TOTAL_BYTES_V360) {
    throw new RangeError(`Total M89 .ohge v2 payload ${totalOhgeBytes} B exceeds ${MAX_TOTAL_BYTES_V360} B cap`);
  }
  if (vectorRmse25d > MAX_RMSE_V360) {
    throw new RangeError(`25D quantization RMSE ${vectorRmse25d} exceeds ${MAX_RMSE_V360}`);
  }

  // Write rebuilt shards/m89/ atomically
  if (existsSync(M89_DIR)) rmSync(M89_DIR, { recursive: true, force: true });
  mkdirSync(M89_DIR, { recursive: true });
  writeFileSync(path.join(M89_DIR, 'shared-dict.ohge'), sharedDictBytes);
  for (const [rel, bytes] of files) {
    const abs = path.join(M89_DIR, ...rel.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }

  const summarizeTrack = (t, doiSet) => {
    const ts = entries.filter(e => e.track === t);
    return {
      shardCount: ts.length,
      totalRows: ts.reduce((a, e) => a + e.rows, 0),
      totalIndividuals: ts.reduce((a, e) => a + e.individuals, 0),
      totalEffectiveN: Number(ts.reduce((a, e) => a + e.effectiveN, 0).toFixed(2)),
      totalOhgeBytes: ts.reduce((a, e) => a + e.ohgeFileBytes, 0),
      totalInflatedBytes: ts.reduce((a, e) => a + e.inflatedBytes, 0),
      uniqueDois: doiSet.size,
    };
  };
  const allDoisSet = new Set([...taDois, ...tbDois]);
  const manifestObj = {
    schemaVersion: '3.6.0',
    version: '3.6.0',
    formatVersion: 2,
    deliveryTier: 'wave3d_openpca25_ohge_v2',
    totalShards: entries.length,
    totalUniqueCohorts: entries.reduce((a, e) => a + e.rows, 0),
    totalUniqueIndividuals: entries.reduce((a, e) => a + e.individuals, 0),
    totalOhgeBytes,
    sharedDictBytes: sharedDictBytes.length,
    combinedUniqueDois: allDoisSet.size,
    vectorRmse25d,
    openPca25Basis: {
      paneReferencePanelId: basisMeta.paneReferencePanelId,
      paneScaleMode: basisMeta.paneScaleMode,
      paneBasisSha256: basisMeta.paneBasisSha256,
      paneSampleCount: basisMeta.paneSampleCount,
      snpCount: basisMeta.snpCount,
      dimensions: 25,
      orthonormalityMaxErr: basisMeta.orthonormalityMaxErr,
      alpha50kEmpirical: basisMeta.alpha50kEmpirical,
    },
    projectedAncientBurials: matchedAncientCount,
    strandedArchiveMatchedBurials: strandedArchiveMatched,
    lowSnpWithheldArchiveBurials: unmatchedArchiveMatched,
    activeSiteAnchors: activeSiteAnchorCount,
    openPca25SiteAnchors: openPca25SiteAnchorCount,
    legacyG25SiteAnchors: legacyG25SiteAnchorCount,
    activeSiteAnchorsByEpoch,
    sharedDict: {
      shardPath: 'shared-dict.ohge',
      subpath: './m89-shards/shared-dict.ohge',
      dictHash32: sharedDict.dictHash32,
      ohgeFileBytes: sharedDictBytes.length,
      inflatedBytes: dictInflatedLen,
      crc32Compressed: dictCrc,
      sha256Inflated: dictShaInflated,
      sha256File: dictShaFile,
    },
    byEpoch: epCounts,
    byScope: scCounts,
    trackA: summarizeTrack('track_a', taDois),
    trackB: summarizeTrack('track_b', tbDois),
    shards: entries,
  };

  writeFileSync(path.join(REPO_ROOT, 'src', 'm89Manifest.ts'), emitM89ManifestTs(manifestObj), 'utf8');
  console.log(
    `[v3.6.0 DONE] Wrote ${entries.length} .ohge v2 shards + shared-dict (${totalOhgeBytes} B <= ${MAX_TOTAL_BYTES_V360} B, ` +
      `RMSE=${vectorRmse25d}, projectedAncient=${matchedAncientCount}, activeAnchors=${activeSiteAnchorCount}, ` +
      `strandedArchiveMatched=${strandedArchiveMatched})`,
  );
  return manifestObj;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const isDryRun = args.has('--dry-run');
  const isJson = args.has('--json');
  const writeShards = args.has('--write-shards');
  const getOpt = flag => {
    const idx = argv.indexOf(flag);
    return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : '';
  };
  const projectionsPath = getOpt('--projections');
  const basisMetaPath = getOpt('--basis-meta');
  const aadrJannoPath = getOpt('--aadr-janno');

  if (projectionsPath && basisMetaPath) {
    buildOpenPca25M89Shards({
      projectionsPath: path.resolve(projectionsPath),
      basisMetaPath: path.resolve(basisMetaPath),
      aadrJannoPath: aadrJannoPath ? path.resolve(aadrJannoPath) : '',
      writeShards,
    })
      .then(res => {
        if (isJson) console.log(JSON.stringify(res, null, 2));
      })
      .catch(err => {
        console.error('build-m89-site-averages (--projections) failed:', err);
        process.exit(1);
      });
  } else if (isDryRun) {
    runM89SiteAveragesDryRun()
      .then(report => {
        if (isJson) {
          console.log(JSON.stringify(report, null, 2));
          return;
        }
        console.log('M89 Site-Stratum Pool Compiler (--dry-run, zero shard mutations)');
        console.log(
          `Totals: ${report.totals.namedAncientBurials} ancient burials (${report.totals.trackABurials} with 25D, ${report.totals.trackBBurials} metadata-only) -> ` +
            `${report.totals.trackAActiveSiteAnchors} clean n>=3 site anchors (${report.totals.trackAActiveIndividuals} inds, ${report.totals.trackARegionalQuarantined} regional quarantined); ` +
            `potential Track A+B site groups: ${report.totals.potentialTrackABSiteAnchors}`,
        );
        console.log('epoch            | scope              | burials | has25D | no25D  | activeSites | potA+B | regQ');
        console.log('-----------------|--------------------|---------|--------|--------|-------------|--------|-----');
        for (const c of report.cells) {
          console.log(
            `${c.epoch.padEnd(16)} | ${c.worldScope.padEnd(18)} | ${String(c.namedBurials).padStart(7)} | ${String(c.trackABurials).padStart(6)} | ${String(c.trackBBurials).padStart(6)} | ${String(c.trackAActiveSiteAnchors).padStart(11)} | ${String(c.potentialTrackABSiteAnchors).padStart(6)} | ${String(c.trackARegionalQuarantined).padStart(4)}`,
          );
        }
      })
      .catch(err => {
        console.error('build-m89-site-averages failed:', err);
        process.exit(1);
      });
  } else {
    console.error('Usage: --dry-run [--json] OR --projections <jsonl> --basis-meta <json> [--write-shards]');
    process.exit(1);
  }
}

