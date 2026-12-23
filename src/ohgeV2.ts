/**
 * Pure-TS zero-dep G25-free `.ohge v2` columnar binary codec (`./ohge-v2`, M89).
 * Morton2D-sorted scale=10,000 25D/16D planes (windowed NN + Golomb-Rice), delta-zigzag Int24
 * lat/lon (1e-4 deg), varint C14 dates, 1-byte bitfield flags, sorted front-coded tables,
 * global shared dictionary, and fail-closed CRC-32 + synchronous SHA-256 verification.
 */
import { decodeBase64ToBytes, decodeUtf8Bytes, inflateRaw } from './inflateRaw.js';
import { COMMERCIAL_SAFE_SPDX_ALLOWLIST, type CommercialSafeSpdxId } from './licenseMeta.js';
import { bytesToHex, constantTimeEqual32, crc32Bytes, sha256BytesSync, verifyOhgeFileSha256Sync } from './ohgeCrypto.js';
import type { MapEpoch, RegionalWorldScopeId, WorldScopeId } from './types.js';

export type OhgeV2Epoch = MapEpoch | 'prehistoric' | 'early_modern' | 'multi_epoch';
export type OhgeV2BasisKind = 'metadata_only' | 'official_g25_25d' | 'open_pane_16d' | 'open_pane_25d';

export const OHGE_V2_MAGIC = 0x4547484f as const, OHGE_V2_FORMAT_VERSION = 2 as const, OHGE_V2_HEADER_BYTES = 64 as const, OHGE_V2_INNER_DIR_BYTES = 24 as const;
export const OHGE_V2_SECTION_MAGIC = 0x3256474f as const, OHGE_V2_SHARED_DICT_MAGIC = 0x4453474f as const;
export const OHGE_V2_FLAG_TRACK_B = 1 as const, OHGE_V2_FLAG_HAS_VECTOR_PLANE = 4 as const, OHGE_V2_FLAG_HAS_SPARSE_MASK = 8 as const;
export const OHGE_V2_FLAG_AXIS_ZIGZAG = 16 as const, OHGE_V2_FLAG_DATES_V1 = 32 as const, OHGE_V2_FLAG_USES_SHARED_DICT = 64 as const;
export const OHGE_V2_FLAG_IMPLICIT_ROW_IDS = 128 as const, OHGE_V2_RESERVED_FLAGS_MASK = 0xff02 as const;
export const OHGE_V2_MAX_INFLATED_BYTES = 4 * 1024 * 1024, OHGE_V2_MAX_ROW_COUNT = 100_000 as const, OHGE_V2_MAX_YEAR_CE = 2026 as const;
const MAX_G25_ABS = 0.8 + 1e-9, MAX_PANE_ABS = 3.2767 + 1e-9;
const EMBARGOED_DOIS: ReadonlySet<string> = new Set(['10.1038/s41586-026-10358-1']), FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/, SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const HAPLO_PH_RE = /^(?:n\/?a(?:\s*\(.*\))?|na|none|other|unknown|female|male|not\s+determined|not\s+enough\s+data|no[_\s-]*data|low\.?cov|\.\.+|-+|\?+)$|\.\.$|\?$/i;
const M60_RE = new RegExp(['(?:sub[-\\s_]?s', 'ah|SSA-Mix', 'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*|lap', 'pish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man)'].join(''), 'i');
const BASIS_BY_CODE: Readonly<Record<number, OhgeV2BasisKind>> = Object.freeze({ 0: 'metadata_only', 1: 'official_g25_25d', 2: 'open_pane_16d', 3: 'open_pane_25d' });
const EPOCH_BY_CODE: Readonly<Record<number, OhgeV2Epoch>> = Object.freeze({ 0: 'prehistoric', 1: 'copper_bronze', 2: 'iron_age', 3: 'migration', 4: 'medieval', 5: 'early_modern', 6: 'modern', 255: 'multi_epoch' });
const SCOPE_BY_CODE: Readonly<Record<number, WorldScopeId>> = Object.freeze({ 0: 'europe', 1: 'mena', 2: 'south_asia', 3: 'east_asia', 4: 'southeast_asia', 5: 'sub_saharan_africa', 6: 'americas', 255: 'global' });
const revMap = <T extends string>(m: Readonly<Record<number, T>>): Readonly<Record<T, number>> => Object.freeze(Object.fromEntries(Object.entries(m).map(([k, v]) => [v, Number(k)])) as Record<T, number>);
const CODE_BY_BASIS = revMap(BASIS_BY_CODE) as Readonly<Record<OhgeV2BasisKind, 0 | 1 | 2 | 3>>, CODE_BY_EPOCH = revMap(EPOCH_BY_CODE), CODE_BY_SCOPE = revMap(SCOPE_BY_CODE);

export interface OhgeV2Header { readonly formatVersion: 2; readonly headerFlags: number; readonly track: 'track_a' | 'track_b'; readonly granularity: 'pooled'; readonly basisCode: 0 | 1 | 2 | 3; readonly basisKind: OhgeV2BasisKind; readonly epochCode: number; readonly epoch: OhgeV2Epoch; readonly scopeCode: number; readonly worldScope: WorldScopeId; readonly vectorDims: number; readonly vectorScale: number; readonly rowCount: number; readonly inflatedByteLength: number; readonly compressedByteLength: number; readonly crc32Compressed: number; readonly sha256InflatedHex: string; }
export interface OhgeV2PaneMeta { readonly paneScaleMode: 'unit_sum_rms_normalized'; readonly paneBasisSha256: string; readonly paneReferencePanelId: string; readonly paneSampleCount: number; readonly basisLabel?: 'open_pane_16d' | 'open_pane_25d' | 'open_basis_procrustes_pca'; readonly procrustesMethod?: 'orthogonal_procrustes_25d'; readonly procrustesCvFolds?: number; readonly procrustesCvRmse?: number; readonly procrustesAnchorCount?: number; readonly procrustesTransformSha256?: string; }
export interface OhgeV2PooledRow { readonly id: string; readonly display: string; readonly epoch: OhgeV2Epoch; readonly worldScope: RegionalWorldScopeId | 'global'; readonly country: string; readonly site: string; readonly groupId: string; readonly lat: number; readonly lon: number; readonly n: number; readonly effectiveN: number; readonly dateMeanCe: number; readonly cal14cMinCe: number; readonly cal14cMaxCe: number; readonly isOutlier: boolean; readonly excludeFromKde: boolean; readonly isMinorityDiasporaEnclave: boolean; readonly primaryDoi: string; readonly dois: readonly string[]; readonly spdx: CommercialSafeSpdxId; readonly ySubcladeShares?: Readonly<Record<string, number>>; readonly mtSubcladeShares?: Readonly<Record<string, number>>; readonly m26Horizon: string | null; readonly m68Subgroup: string | null; readonly coords: readonly number[] | null; }
export interface OhgeV2SharedDictionary { readonly dictHash32: number; readonly countries: readonly string[]; readonly dois: readonly string[]; readonly spdx: readonly CommercialSafeSpdxId[]; readonly yShares: readonly Readonly<Record<string, number>>[]; readonly mtShares: readonly Readonly<Record<string, number>>[]; readonly m26Horizons: readonly string[]; readonly m68Subgroups: readonly string[]; }
export interface EncodeOhgeV2Options { readonly track: 'track_a' | 'track_b'; readonly basisKind?: OhgeV2BasisKind; readonly epoch: OhgeV2Epoch; readonly worldScope: WorldScopeId; readonly vectorScale?: number; readonly paneMeta?: OhgeV2PaneMeta | null; readonly sharedDict?: OhgeV2SharedDictionary | null; readonly implicitRowIds?: boolean; readonly compressRaw?: (inflated: Uint8Array) => Uint8Array; }
export interface DecodeOhgeV2Options { readonly maxOutputLength?: number; readonly expectedFileSha256?: string; readonly sharedDict?: OhgeV2SharedDictionary | null; }
export interface DecodedOhgeV2Shard { readonly header: OhgeV2Header; readonly paneMeta: OhgeV2PaneMeta | null; readonly pooledRows: readonly OhgeV2PooledRow[]; readonly individualRows: readonly []; readonly uniqueDois: readonly string[]; }

class BW {
  private b: Uint8Array; private l = 0;
  constructor(n = 512) { this.b = new Uint8Array(n); }
  private grow(x: number): void { if (this.l + x <= this.b.length) return; let c = this.b.length * 2; while (c < this.l + x) c *= 2; const n = new Uint8Array(c); n.set(this.b.subarray(0, this.l)); this.b = n; }
  u8(v: number): void { this.grow(1); this.b[this.l++] = v & 0xff; }
  u32(v: number): void { this.grow(4); this.b[this.l++] = v & 0xff; this.b[this.l++] = (v >>> 8) & 0xff; this.b[this.l++] = (v >>> 16) & 0xff; this.b[this.l++] = (v >>> 24) & 0xff; }
  bytes(s: Uint8Array): void { this.grow(s.length); this.b.set(s, this.l); this.l += s.length; }
  uv(v: number): void { let x = v >>> 0; while (x >= 0x80) { this.u8((x & 0x7f) | 0x80); x >>>= 7; } this.u8(x); }
  sv(v: number): void { this.uv(((v << 1) ^ (v >> 31)) >>> 0); }
  out(): Uint8Array { return this.b.slice(0, this.l); }
}
class BR {
  pos: number;
  constructor(readonly b: Uint8Array, s: number, readonly end: number) { this.pos = s; }
  u8(): number { if (this.pos >= this.end) throw new RangeError('EOF u8'); return this.b[this.pos++]; }
  uv(): number { let r = 0; let sh = 0; for (let i = 0; i < 5; i++) { const v = this.u8(); r += (v & 0x7f) * (2 ** sh); if ((v & 0x80) === 0) { if (r > 0xffffffff) throw new RangeError('uvarint overflow'); return r; } sh += 7; } throw new RangeError('Malformed uvarint'); }
  sv(): number { const z = this.uv(); return (z >>> 1) ^ -(z & 1); }
  slice(n: number): Uint8Array { if (this.pos + n > this.end) throw new RangeError('EOF slice'); const s = this.b.subarray(this.pos, this.pos + n); this.pos += n; return s; }
}

function validatePaneMeta(raw: unknown, basisCode: number): OhgeV2PaneMeta {
  const m = raw as Record<string, unknown>;
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.paneScaleMode !== 'unit_sum_rms_normalized' || typeof m.paneBasisSha256 !== 'string' || !SHA256_HEX_RE.test(m.paneBasisSha256) || typeof m.paneReferencePanelId !== 'string' || !m.paneReferencePanelId || typeof m.paneSampleCount !== 'number' || !Number.isInteger(m.paneSampleCount) || m.paneSampleCount < 1) throw new RangeError('Invalid v2 paneMeta');
  const hasProc = m.basisLabel === 'open_basis_procrustes_pca' || m.procrustesMethod !== undefined || m.procrustesCvFolds !== undefined || m.procrustesCvRmse !== undefined || m.procrustesAnchorCount !== undefined || m.procrustesTransformSha256 !== undefined;
  if (m.basisLabel !== undefined && !((basisCode === 2 && m.basisLabel === 'open_pane_16d') || (basisCode === 3 && (m.basisLabel === 'open_pane_25d' || m.basisLabel === 'open_basis_procrustes_pca')))) throw new RangeError('Invalid v2 paneMeta basisLabel (m11-7 Gate 0)');
  if (hasProc && (basisCode !== 3 || m.basisLabel !== 'open_basis_procrustes_pca' || m.procrustesMethod !== 'orthogonal_procrustes_25d' || typeof m.procrustesCvFolds !== 'number' || !Number.isInteger(m.procrustesCvFolds) || m.procrustesCvFolds < 2 || m.procrustesCvFolds > 20 || typeof m.procrustesCvRmse !== 'number' || !Number.isFinite(m.procrustesCvRmse) || m.procrustesCvRmse < 0 || m.procrustesCvRmse >= 0.004 || typeof m.procrustesAnchorCount !== 'number' || !Number.isInteger(m.procrustesAnchorCount) || m.procrustesAnchorCount < m.procrustesCvFolds * 2 || typeof m.procrustesTransformSha256 !== 'string' || !SHA256_HEX_RE.test(m.procrustesTransformSha256))) throw new RangeError('Invalid or incomplete v2 Procrustes paneMeta (m11-7 Gate 0 / Q-11)');
  return Object.freeze({ paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: m.paneBasisSha256.toLowerCase(), paneReferencePanelId: m.paneReferencePanelId, paneSampleCount: m.paneSampleCount, ...(m.basisLabel !== undefined ? { basisLabel: m.basisLabel as 'open_pane_16d' | 'open_pane_25d' | 'open_basis_procrustes_pca' } : {}), ...(hasProc ? { procrustesMethod: 'orthogonal_procrustes_25d' as const, procrustesCvFolds: m.procrustesCvFolds as number, procrustesCvRmse: (m.procrustesCvRmse as number) === 0 ? 0 : (m.procrustesCvRmse as number), procrustesAnchorCount: m.procrustesAnchorCount as number, procrustesTransformSha256: (m.procrustesTransformSha256 as string).toLowerCase() } : {}) });
}
const r16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8), r32 = (b: Uint8Array, o: number): number => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0, w16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; }, w32 = (b: Uint8Array, o: number, v: number): void => { b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; b[o + 2] = (v >>> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff; };

function encUtf8(str: string): Uint8Array {
  const w = new BW(str.length + 8);
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) { const lo = str.charCodeAt(i + 1); if (lo >= 0xdc00 && lo <= 0xdfff) { cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00); i++; } }
    if (cp < 0x80) w.u8(cp);
    else if (cp < 0x800) { w.u8(0xc0 | (cp >> 6)); w.u8(0x80 | (cp & 0x3f)); }
    else if (cp < 0x10000) { w.u8(0xe0 | (cp >> 12)); w.u8(0x80 | ((cp >> 6) & 0x3f)); w.u8(0x80 | (cp & 0x3f)); }
    else { w.u8(0xf0 | (cp >> 18)); w.u8(0x80 | ((cp >> 12) & 0x3f)); w.u8(0x80 | ((cp >> 6) & 0x3f)); w.u8(0x80 | (cp & 0x3f)); }
  }
  return w.out();
}
function deflateStored(src: Uint8Array): Uint8Array {
  const chunks = Math.max(1, Math.ceil(src.length / 65535)); const out = new Uint8Array(src.length + chunks * 5);
  let iO = 0; let oO = 0;
  for (let c = 0; c < chunks; c++) { const n = Math.min(65535, src.length - iO); out[oO++] = c === chunks - 1 ? 1 : 0; w16(out, oO, n); oO += 2; w16(out, oO, (~n) & 0xffff); oO += 2; out.set(src.subarray(iO, iO + n), oO); iO += n; oO += n; }
  return out;
}
/** Interleave 16-bit quantized (lat, lon) into a 32-bit Z-order Morton code for spatial locality. */
export function computeMorton2D(lat: number, lon: number): number {
  const p = (n: number): number => { let x = n & 0xffff; x = (x | (x << 8)) & 0x00ff00ff; x = (x | (x << 4)) & 0x0f0f0f0f; x = (x | (x << 2)) & 0x33333333; return ((x | (x << 1)) & 0x55555555) >>> 0; };
  const qLa = Math.max(0, Math.min(65535, Math.round(((lat + 90) / 180) * 65535)));
  const qLo = Math.max(0, Math.min(65535, Math.round(((lon + 180) / 360) * 65535)));
  return (p(qLo) | (p(qLa) << 1)) >>> 0;
}
const SCOPE_SLUG: Readonly<Record<WorldScopeId, string>> = Object.freeze({ europe: 'eur', mena: 'men', south_asia: 'sas', east_asia: 'eas', southeast_asia: 'sea', sub_saharan_africa: 'afr', americas: 'ame', global: 'glo' });
function checkDates(dm: number, dmn: number, dmx: number): void {
  if (!Number.isInteger(dm) || !Number.isInteger(dmn) || !Number.isInteger(dmx)) throw new RangeError('Non-integer dates');
  if ((dm > 0 && dmn < 0 && dmx < 0) || (dm < 0 && dmn > 0 && dmx > 0)) throw new RangeError('Fail-closed H6-A-04 opposite-sign dates');
  if (dmn < -500_000 || dmn > dmx || dm < dmn || dm > dmx || dmx > OHGE_V2_MAX_YEAR_CE) throw new RangeError('Out-of-range dates');
}
function checkText(v: string, lbl: string, m60: boolean): void {
  if (typeof v !== 'string' || v.length === 0 || FORBIDDEN_KEYS.has(v)) throw new RangeError(`Invalid string in ${lbl}`);
  for (let i = 0; i < v.length; i++) { const c = v.charCodeAt(i); if (c < 0x20 || c === 0x7f) throw new RangeError(`Control char in ${lbl}`); }
  if (m60 && M60_RE.test(v)) throw new RangeError(`M60 banned term in ${lbl}: ${v}`);
}
function writeFC(w: BW, list: readonly string[]): void {
  w.uv(list.length); let prev = new Uint8Array(0);
  for (const s of list) { const cur = encUtf8(s); let p = 0; const lim = Math.min(prev.length, cur.length); while (p < lim && prev[p] === cur[p]) p++; w.uv(p); w.uv(cur.length - p); w.bytes(cur.subarray(p)); prev = cur; }
}
function readFC(r: BR, lbl: string, m60: boolean): string[] {
  const n = r.uv(); if (n > OHGE_V2_MAX_ROW_COUNT) throw new RangeError(`Table ${lbl} overflow`);
  const out: string[] = new Array(n); let prev = new Uint8Array(0), totalBytes = 0;
  for (let i = 0; i < n; i++) { const p = r.uv(), sL = r.uv(); if (p > prev.length || sL > r.end - r.pos || p + sL > 4096) throw new RangeError(`Invalid front-coded entry in ${lbl}`); totalBytes += p + sL; if (totalBytes > OHGE_V2_MAX_INFLATED_BYTES) throw new RangeError(`Front-coded byte cap exceeded in ${lbl}`); const full = new Uint8Array(p + sL); full.set(prev.subarray(0, p)); full.set(r.slice(sL), p); const s = decodeUtf8Bytes(full); checkText(s, lbl, m60); out[i] = s; prev = full; }
  return out;
}
function validateShareMap(o: Readonly<Record<string, number>>): string[] {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new RangeError('Invalid share map');
  const ks = Object.keys(o).sort(); if (ks.length === 0 || ks.length > 256) throw new RangeError('Bad share count');
  let sum = 0; for (const k of ks) { checkText(k, 'haplo', false); if (!k.trim() || HAPLO_PH_RE.test(k.trim())) throw new RangeError(`Placeholder haplogroup "${k}"`); const v = o[k]; if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1.0001) throw new RangeError('Bad share freq'); const q = Math.round(v * 10_000); if (q <= 0 || q > 10_001) throw new RangeError('Bad share freq'); sum += q / 10_000; }
  if (sum <= 0 || sum > 1.005) throw new RangeError('Share sum OOB'); return ks;
}
function writeShares(w: BW, list: readonly Readonly<Record<string, number>>[]): void {
  const validated = list.map(o => ({ o, ks: validateShareMap(o) })), names = [...new Set(validated.flatMap(x => x.ks))].sort(), mN = new Map<string, number>();
  names.forEach((k, i) => mN.set(k, i)); writeFC(w, names); w.uv(validated.length);
  for (const { o, ks } of validated) { w.uv(ks.length); for (const k of ks) { w.uv(mN.get(k)!); w.uv(Math.round(o[k] * 10_000)); } }
}
function readShares(r: BR, lbl: string): Readonly<Record<string, number>>[] {
  const names = readFC(r, `${lbl}_names`, false); for (const nm of names) if (!nm.trim() || HAPLO_PH_RE.test(nm.trim())) throw new RangeError(`Placeholder haplogroup "${nm}"`);
  const n = r.uv(); if (n > OHGE_V2_MAX_ROW_COUNT) throw new RangeError(`Share table ${lbl} overflow`);
  const out: Readonly<Record<string, number>>[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const kc = r.uv(); if (kc === 0 || kc > 256) throw new RangeError(`Bad share count in ${lbl}`);
    const rec = Object.create(null) as Record<string, number>; let sum = 0;
    for (let k = 0; k < kc; k++) { const ni = r.uv(); if (ni >= names.length) throw new RangeError('Bad haplo idx'); const val = r.uv() / 10_000; if (val <= 0 || val > 1.0001) throw new RangeError('Bad share freq'); rec[names[ni]] = val; sum += val; }
    if (sum <= 0 || sum > 1.005) throw new RangeError('Share sum OOB'); out[i] = Object.freeze(rec);
  }
  return out;
}
const shareKey = (o: Readonly<Record<string, number>>): string => Object.keys(o).sort().map(k => `${k}:${Math.round(o[k] * 10_000)}`).join('\x1f');
const sortIntern = (raw: readonly string[]): { readonly list: string[]; readonly map: Map<string, number> } => { const list = [...new Set(raw)].sort(); return { list, map: new Map<string, number>(list.map((v, i) => [v, i])) }; };
const toIdxMap = <T>(arr: readonly T[], keyFn: (x: T) => string): Map<string, number> => new Map(arr.map((v, i) => [keyFn(v), i]));
function readIdxCol(mr: BR, n: number, lim: number, lbl: string): Uint32Array { const out = new Uint32Array(n); for (let i = 0; i < n; i++) { const v = mr.uv(); if (v >= lim) throw new RangeError(`${lbl} OOB`); out[i] = v; } return out; }
function readScaledDeltaCol(mr: BR, n: number, maxAbs: number, div: number, lbl: string): Float64Array { const out = new Float64Array(n); let a = 0; for (let i = 0; i < n; i++) { a += mr.sv(); if (Math.abs(a) > maxAbs) throw new RangeError(`${lbl} OOB`); const v = a / div; out[i] = v === 0 ? 0 : v; } return out; }
function writeDictTables(w: BW, d: Omit<OhgeV2SharedDictionary, 'dictHash32'>): void { writeFC(w, d.countries); writeFC(w, d.dois); writeFC(w, d.spdx); writeShares(w, d.yShares); writeShares(w, d.mtShares); writeFC(w, d.m26Horizons); writeFC(w, d.m68Subgroups); }
function readDictTables(r: BR): Omit<OhgeV2SharedDictionary, 'dictHash32'> {
  const countries = readFC(r, 'c', true), dois = readFC(r, 'd', false);
  for (const d of dois) if (!VALID_DOI_RE.test(d) || EMBARGOED_DOIS.has(d.toLowerCase())) throw new RangeError(`Bad DOI "${d}"`);
  const spdx = readFC(r, 'l', false) as CommercialSafeSpdxId[];
  for (const l of spdx) if (!COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(l)) throw new RangeError(`Forbidden SPDX "${l}"`);
  const yShares = readShares(r, 'ys'), mtShares = readShares(r, 'mts');
  const m26Horizons = readFC(r, 'hz', false), m68Subgroups = readFC(r, 'm68', true);
  return { countries: Object.freeze(countries), dois: Object.freeze(dois), spdx: Object.freeze(spdx), yShares: Object.freeze(yShares), mtShares: Object.freeze(mtShares), m26Horizons: Object.freeze(m26Horizons), m68Subgroups: Object.freeze(m68Subgroups) };
}
function serDict(d: Omit<OhgeV2SharedDictionary, 'dictHash32'>): Uint8Array {
  const w = new BW(2048); w.u32(OHGE_V2_SHARED_DICT_MAGIC); writeDictTables(w, d); return w.out();
}
/** Build a canonical cross-shard `.ohge v2` shared dictionary from cohort rows. */
export function buildOhgeV2SharedDictionary(rows: readonly OhgeV2PooledRow[]): OhgeV2SharedDictionary {
  const cS = new Set<string>(), dS = new Set<string>(), lS = new Set<CommercialSafeSpdxId>(), hS = new Set<string>(), m6S = new Set<string>();
  const yM = new Map<string, Readonly<Record<string, number>>>(), mtM = new Map<string, Readonly<Record<string, number>>>();
  for (const r of rows) {
    checkText(r.country, 'country', true); cS.add(r.country); dS.add(r.primaryDoi); for (const d of r.dois) dS.add(d); lS.add(r.spdx);
    if (r.ySubcladeShares) { validateShareMap(r.ySubcladeShares); yM.set(shareKey(r.ySubcladeShares), r.ySubcladeShares); }
    if (r.mtSubcladeShares) { validateShareMap(r.mtSubcladeShares); mtM.set(shareKey(r.mtSubcladeShares), r.mtSubcladeShares); }
    if (r.m26Horizon) { checkText(r.m26Horizon, 'm26Horizon', false); hS.add(r.m26Horizon); }
    if (r.m68Subgroup) { checkText(r.m68Subgroup, 'm68Subgroup', true); m6S.add(r.m68Subgroup); }
  }
  const t = { countries: Object.freeze([...cS].sort()), dois: Object.freeze([...dS].sort()), spdx: Object.freeze([...lS].sort()), yShares: Object.freeze([...yM.values()]), mtShares: Object.freeze([...mtM.values()]), m26Horizons: Object.freeze([...hS].sort()), m68Subgroups: Object.freeze([...m6S].sort()) };
  return Object.freeze({ dictHash32: r32(sha256BytesSync(serDict(t)), 0), ...t });
}
/** Encode a global `.ohge v2` shared dictionary (`shared-dict.ohge`) with CRC-32 + SHA-256 framing. */
export function encodeOhgeV2SharedDictionary(dict: OhgeV2SharedDictionary, compressRaw?: (b: Uint8Array) => Uint8Array): Uint8Array {
  const body = serDict(dict), sha = sha256BytesSync(body), comp = compressRaw ? compressRaw(body) : deflateStored(body), out = new Uint8Array(48 + comp.length);
  w32(out, 0, OHGE_V2_SHARED_DICT_MAGIC); w32(out, 4, body.length); w32(out, 8, comp.length); w32(out, 12, crc32Bytes(comp, 0, comp.length));
  out.set(sha, 16); out.set(comp, 48); return out;
}
/** Decode and fail-closed verify a binary `.ohge v2` shared dictionary. */
export function decodeOhgeV2SharedDictionary(fileBytes: Uint8Array): OhgeV2SharedDictionary {
  if (!(fileBytes instanceof Uint8Array) || fileBytes.length < 48 || r32(fileBytes, 0) !== OHGE_V2_SHARED_DICT_MAGIC) throw new RangeError('Invalid shared dict header');
  const iL = r32(fileBytes, 4), cL = r32(fileBytes, 8), crc = r32(fileBytes, 12);
  if (cL !== fileBytes.length - 48 || iL > OHGE_V2_MAX_INFLATED_BYTES) throw new RangeError('Invalid shared dict lengths');
  if (crc32Bytes(fileBytes, 48, cL) !== crc) throw new RangeError('Shared dict CRC-32 mismatch');
  const body = inflateRaw(fileBytes.subarray(48), iL);
  if (body.length !== iL) throw new RangeError('Shared dict DEFLATE length mismatch');
  const sha = sha256BytesSync(body);
  if (!constantTimeEqual32(sha, fileBytes.subarray(16, 48)) || r32(body, 0) !== OHGE_V2_SHARED_DICT_MAGIC) throw new RangeError('Shared dict integrity mismatch');
  const r = new BR(body, 4, body.length), t = readDictTables(r);
  if (r.pos !== body.length) throw new RangeError('Trailing bytes in shared dict');
  return Object.freeze({ dictHash32: r32(sha, 0), ...t });
}
/** Parse and validate a 64-byte `.ohge v2` outer header fail-closed. */
export function parseOhgeV2Header(fileBytes: Uint8Array, maxOutputLength?: number): OhgeV2Header {
  if (!(fileBytes instanceof Uint8Array) || fileBytes.length < OHGE_V2_HEADER_BYTES) throw new RangeError('Truncated .ohge v2 header');
  if (r32(fileBytes, 0) !== OHGE_V2_MAGIC || r16(fileBytes, 4) !== OHGE_V2_FORMAT_VERSION) throw new RangeError('Invalid .ohge v2 magic/version');
  const headerFlags = r16(fileBytes, 6); if ((headerFlags & OHGE_V2_RESERVED_FLAGS_MASK) !== 0) throw new RangeError(`Reserved v2 flags: 0x${headerFlags.toString(16)}`);
  const basisCode = fileBytes[8]; const epochCode = fileBytes[9]; const scopeCode = fileBytes[10]; const vectorDims = fileBytes[11];
  const vectorScale = r32(fileBytes, 12); const rowCount = r32(fileBytes, 16);
  const inflatedByteLength = r32(fileBytes, 20); const compressedByteLength = r32(fileBytes, 24); const crc32Compressed = r32(fileBytes, 28);
  if (!Object.hasOwn(BASIS_BY_CODE, basisCode) || !Object.hasOwn(EPOCH_BY_CODE, epochCode) || !Object.hasOwn(SCOPE_BY_CODE, scopeCode)) throw new RangeError('Invalid basis/epoch/scope code');
  const isTB = (headerFlags & OHGE_V2_FLAG_TRACK_B) !== 0; const hasVec = (headerFlags & OHGE_V2_FLAG_HAS_VECTOR_PLANE) !== 0;
  const hasSp = (headerFlags & OHGE_V2_FLAG_HAS_SPARSE_MASK) !== 0; const hasZZ = (headerFlags & OHGE_V2_FLAG_AXIS_ZIGZAG) !== 0;
  if (!hasVec || vectorDims === 0) { if (hasVec || vectorDims !== 0 || vectorScale !== 0 || hasSp || hasZZ || basisCode !== 0) throw new RangeError('Invalid v2 zero-dim flags'); }
  else {
    if (!hasZZ || (vectorScale !== 10_000 && vectorScale !== 40_000) || basisCode === 0) throw new RangeError('Invalid v2 vector scale/flags');
    if (((basisCode === 1 || basisCode === 3) && vectorDims !== 25) || (basisCode === 2 && vectorDims !== 16)) throw new RangeError('Invalid v2 vectorDims');
    if ((!isTB && basisCode !== 1) || (isTB && basisCode === 1)) throw new RangeError('Track/basis mismatch');
  }
  if (rowCount > OHGE_V2_MAX_ROW_COUNT) throw new RangeError('rowCount exceeds cap');
  if (maxOutputLength !== undefined && (!Number.isInteger(maxOutputLength) || maxOutputLength < 0 || maxOutputLength > OHGE_V2_MAX_INFLATED_BYTES)) throw new RangeError('Invalid maxOutputLength');
  const cap = maxOutputLength !== undefined ? Math.min(maxOutputLength, OHGE_V2_MAX_INFLATED_BYTES) : OHGE_V2_MAX_INFLATED_BYTES;
  if (inflatedByteLength < OHGE_V2_INNER_DIR_BYTES || inflatedByteLength > cap) throw new RangeError('inflatedByteLength OOB');
  if (compressedByteLength !== fileBytes.length - OHGE_V2_HEADER_BYTES) throw new RangeError('Compressed length mismatch');
  return { formatVersion: 2, headerFlags, track: isTB ? 'track_b' : 'track_a', granularity: 'pooled', basisCode: basisCode as 0 | 1 | 2 | 3, basisKind: BASIS_BY_CODE[basisCode], epochCode, epoch: EPOCH_BY_CODE[epochCode], scopeCode, worldScope: SCOPE_BY_CODE[scopeCode], vectorDims, vectorScale, rowCount, inflatedByteLength, compressedByteLength, crc32Compressed, sha256InflatedHex: bytesToHex(fileBytes.subarray(32, 64)) };
}

function encodeRiceVecPlane(vecs: readonly (readonly number[])[], dims: number, scale: number, mask: Uint8Array | null): Uint8Array {
  const n = vecs.length, w = new BW(n * dims + 64); if (mask) w.bytes(mask);
  if (n === 0 || dims === 0) return w.out();
  const Q = Array.from({ length: n }, (_, i) => { const row = new Int32Array(dims); for (let k = 0; k < dims; k++) row[k] = Math.floor(vecs[i][k] * scale + 0.5); return row; });
  const meds = new Int32Array(dims);
  for (let k = 0; k < dims; k++) { const col = Array.from({ length: n }, (_, i) => Q[i][k]).sort((a, b) => a - b); meds[k] = col[n >>> 1]; w.sv(meds[k]); }
  const pred = new Uint8Array(n), res = Array.from({ length: dims }, () => new Uint32Array(n));
  for (let i = 0; i < n; i++) {
    let bestP = 0, bestL1 = 0; for (let k = 0; k < dims; k++) bestL1 += Math.abs(Q[i][k] - meds[k]);
    for (let p = 1, lim = Math.min(63, i); p <= lim; p++) { let l1 = 0; const pr = Q[i - p]; for (let k = 0; k < dims; k++) { l1 += Math.abs(Q[i][k] - pr[k]); if (l1 >= bestL1) break; } if (l1 < bestL1) { bestL1 = l1; bestP = p; } }
    pred[i] = bestP; const ref = bestP === 0 ? meds : Q[i - bestP];
    for (let k = 0; k < dims; k++) { const d = Q[i][k] - ref[k]; res[k][i] = ((d << 1) ^ (d >> 31)) >>> 0; }
  }
  w.bytes(pred); const ps = new Uint8Array(dims);
  for (let k = 0; k < dims; k++) {
    let bestP = 4, bestB = Infinity; const col = res[k];
    for (let p = 0; p <= 12; p++) { let bits = 0; for (let i = 0; i < n; i++) { const q = col[i] >>> p; bits += q >= 31 ? 52 : q + 1 + p; } if (bits < bestB) { bestB = bits; bestP = p; } }
    ps[k] = bestP;
  }
  w.bytes(ps); let bb = 0, bc = 0;
  const push = (val: number, cnt: number): void => { for (let b = cnt - 1; b >= 0; b--) { bb = (bb << 1) | ((val >>> b) & 1); if (++bc === 8) { w.u8(bb); bb = 0; bc = 0; } } };
  for (let k = 0; k < dims; k++) {
    const p = ps[k], mP = (1 << p) - 1, col = res[k];
    for (let i = 0; i < n; i++) {
      const zz = col[i], q = zz >>> p;
      if (zz > 0xfffff) throw new RangeError(`Rice residual ${zz} exceeds 20-bit escape cap`);
      if (q >= 31) { for (let u = 0; u < 31; u++) push(1, 1); push(0, 1); push(zz, 20); }
      else { for (let u = 0; u < q; u++) push(1, 1); push(0, 1); if (p > 0) push(zz & mP, p); }
    }
  }
  if (bc > 0) w.u8(bb << (8 - bc)); return w.out();
}
function decodeRiceVecPlane(r: BR, vc: number, dims: number, scale: number, cap: number): number[][] {
  if (vc === 0 || dims === 0) return [];
  const meds = new Int32Array(dims); for (let k = 0; k < dims; k++) meds[k] = r.sv();
  const pred = r.slice(vc), ps = r.slice(dims);
  for (let k = 0; k < dims; k++) if (ps[k] > 12) throw new RangeError(`Invalid Rice p=${ps[k]}`);
  let bb = 0, br = 0;
  const bit = (): number => { if (br === 0) { bb = r.u8(); br = 8; } return (bb >>> --br) & 1; };
  const bits = (c: number): number => { let v = 0; for (let i = 0; i < c; i++) v = (v << 1) | bit(); return v; };
  const res = Array.from({ length: dims }, () => new Uint32Array(vc));
  for (let k = 0; k < dims; k++) { const p = ps[k], col = res[k]; for (let i = 0; i < vc; i++) { let q = 0; while (bit() === 1) if (++q > 31) throw new RangeError('Corrupt Rice code'); col[i] = q === 31 ? bits(20) : (q << p) | (p > 0 ? bits(p) : 0); } }
  if (br > 0 && (bb & ((1 << br) - 1)) !== 0) throw new RangeError('Non-zero Rice padding bits');
  const Q = Array.from({ length: vc }, () => new Int32Array(dims)), out = Array.from({ length: vc }, () => new Array<number>(dims));
  for (let i = 0; i < vc; i++) {
    const pr = pred[i]; if (pr > i || pr > 63) throw new RangeError(`Invalid NN pred ${pr}`);
    const ref = pr === 0 ? meds : Q[i - pr];
    for (let k = 0; k < dims; k++) { const zz = res[k][i], q = ref[k] + ((zz >>> 1) ^ -(zz & 1)); Q[i][k] = q; const v = q / scale; if (!Number.isFinite(v) || Math.abs(v) > cap) throw new RangeError('Vector coord OOB'); out[i][k] = v === 0 ? 0 : v; }
  }
  return out;
}

/** Encode pooled cohorts into a fail-closed `.ohge v2` columnar binary shard (Morton2D-sorted, scale=10,000). */
export function encodeOhgeV2Shard(rows: readonly OhgeV2PooledRow[], options: EncodeOhgeV2Options): Uint8Array {
  if (options.track !== 'track_a' && options.track !== 'track_b') throw new RangeError('Invalid v2 track');
  const isTB = options.track === 'track_b', basisKind = options.basisKind ?? (isTB ? 'metadata_only' : 'official_g25_25d');
  if (!Object.prototype.hasOwnProperty.call(CODE_BY_BASIS, basisKind) || !Object.prototype.hasOwnProperty.call(CODE_BY_EPOCH, options.epoch) || !Object.prototype.hasOwnProperty.call(CODE_BY_SCOPE, options.worldScope)) throw new RangeError('Invalid v2 basis/epoch/scope');
  const basisCode = CODE_BY_BASIS[basisKind], dims = basisCode === 0 ? 0 : basisCode === 2 ? 16 : 25, scale = dims === 0 ? 0 : (options.vectorScale ?? 10_000);
  if ((!isTB && basisCode !== 1) || (isTB && basisCode === 1) || (dims > 0 && scale !== 10_000 && scale !== 40_000)) throw new RangeError('Invalid v2 track/basis/scale');
  const shared = options.sharedDict ?? null, implicitIds = options.implicitRowIds === true;
  let vc = 0; for (const r of rows) if (r.coords !== null) vc++;
  const hasVec = dims > 0, hasSp = hasVec && vc < rows.length;
  const headerFlags = (isTB ? OHGE_V2_FLAG_TRACK_B : 0) | (hasVec ? (OHGE_V2_FLAG_HAS_VECTOR_PLANE | OHGE_V2_FLAG_AXIS_ZIGZAG) : 0) |
    (hasSp ? OHGE_V2_FLAG_HAS_SPARSE_MASK : 0) | OHGE_V2_FLAG_DATES_V1 | (shared ? OHGE_V2_FLAG_USES_SHARED_DICT : 0) | (implicitIds ? OHGE_V2_FLAG_IMPLICIT_ROW_IDS : 0);

  const lDict = shared ?? buildOhgeV2SharedDictionary(rows), idStr = (s: string): string => s;
  const mC = toIdxMap(lDict.countries, idStr), mD = toIdxMap(lDict.dois, idStr), mL = toIdxMap(lDict.spdx, idStr);
  const mY = toIdxMap(lDict.yShares, shareKey), mM = toIdxMap(lDict.mtShares, shareKey), mH = toIdxMap(lDict.m26Horizons, idStr), m6 = toIdxMap(lDict.m68Subgroups, idStr);

  const keyed = rows.map(r => {
    const cIdx = mC.get(r.country); if (cIdx === undefined) throw new RangeError(`Missing country "${r.country}"`);
    return { r, cIdx, morton: computeMorton2D(r.lat, r.lon), pc1: r.coords && r.coords.length > 0 ? Math.floor(r.coords[0] * 50 + 0.5) : 0 };
  });
  keyed.sort((a, b) => a.cIdx - b.cIdx || a.morton - b.morton || a.pc1 - b.pc1 || (a.r.id < b.r.id ? -1 : a.r.id > b.r.id ? 1 : 0));

  const sTbl = sortIntern(keyed.map(x => x.r.site)); const gTbl = sortIntern(keyed.map(x => x.r.groupId));
  const rawDisps: string[] = []; const dKind = new Uint8Array(keyed.length);
  for (let i = 0; i < keyed.length; i++) {
    const r = keyed[i].r; const sfx = r.n > 1 ? ` (n=${r.n})` : '';
    if (r.display === `${r.country} ${r.site} ${r.groupId}${sfx}`) dKind[i] = 0;
    else if (r.display === `${r.country} ${r.site} (${r.groupId})${sfx}`) dKind[i] = 1;
    else if (r.display === `${r.country} ${r.groupId}`) dKind[i] = 2;
    else if (r.display === r.site) dKind[i] = 3;
    else { dKind[i] = 4; rawDisps.push(r.display); }
  }
  const dTbl = sortIntern(rawDisps); const tIds = implicitIds ? [] : keyed.map(x => x.r.id);

  const nR = keyed.length; const colF = new Uint8Array(nR);
  const wLa = new BW(nR * 2); const wLo = new BW(nR * 2); const wN = new BW(nR); const wEf = new BW(32);
  const wDm = new BW(nR * 2); const wDmn = new BW(nR); const wDmx = new BW(nR);
  const wC = new BW(nR); const wS = new BW(nR * 2); const wG = new BW(nR * 2); const wPd = new BW(nR * 2);
  const wSp = new BW(nR); const wEd = new BW(32); const wYs = new BW(32); const wMs = new BW(32); const wOp = new BW(64);
  const vecs: (readonly number[])[] = []; const spMask = hasSp ? new Uint8Array(Math.ceil(nR / 8)) : null; const seenEncIds = new Set<string>();
  let pLa = 0; let pLo = 0; let pDm = 0; let pC = 0; let pS = 0; let pDi = 0;
  const cap = basisCode === 1 ? MAX_G25_ABS : MAX_PANE_ABS;

  for (let i = 0; i < nR; i++) {
    const { r, cIdx } = keyed[i];
    if (!implicitIds) { if (seenEncIds.has(r.id)) throw new RangeError(`Duplicate row id "${r.id}"`); seenEncIds.add(r.id); }
    if (options.epoch !== 'multi_epoch' && r.epoch !== options.epoch) throw new RangeError(`Row epoch "${r.epoch}" != "${options.epoch}" on ${r.id}`);
    if (options.worldScope !== 'global' && r.worldScope !== options.worldScope) throw new RangeError(`Row worldScope "${r.worldScope}" != "${options.worldScope}" on ${r.id}`);
    checkText(r.id, 'id', true); checkText(r.country, 'country', true); checkText(r.site, 'site', true); checkText(r.groupId, 'groupId', true); checkText(r.display, 'display', true);
    if (r.m26Horizon !== null) checkText(r.m26Horizon, 'm26Horizon', false); if (r.m68Subgroup !== null) checkText(r.m68Subgroup, 'm68Subgroup', true);
    if (!COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(r.spdx)) throw new RangeError(`Forbidden SPDX ${r.spdx}`);
    if ((r.isOutlier || r.isMinorityDiasporaEnclave) && !r.excludeFromKde) throw new RangeError(`Unquarantined ${r.id}`);
    checkDates(Math.round(r.dateMeanCe), Math.round(r.cal14cMinCe), Math.round(r.cal14cMaxCe));
    const pdi = mD.get(r.primaryDoi); if (pdi === undefined || !VALID_DOI_RE.test(r.primaryDoi) || EMBARGOED_DOIS.has(r.primaryDoi.toLowerCase())) throw new RangeError(`Bad DOI ${r.primaryDoi}`);
    const exD: number[] = []; for (const d of r.dois) { const di = mD.get(d); if (di === undefined || !VALID_DOI_RE.test(d) || EMBARGOED_DOIS.has(d.toLowerCase())) throw new RangeError(`Bad extra DOI ${d}`); if (di !== pdi && !exD.includes(di)) exD.push(di); }
    const spi = mL.get(r.spdx); if (spi === undefined) throw new RangeError('Missing SPDX');
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) throw new RangeError('Non-finite lat/lon');
    if (!Number.isInteger(r.n) || r.n < 1 || r.n > 1_000_000 || !Number.isFinite(r.effectiveN) || r.effectiveN <= 0 || r.effectiveN > r.n + 0.01) throw new RangeError(`Invalid n/effectiveN on ${r.id}`);
    const eff100 = Math.round(r.effectiveN * 100), hasEff = eff100 !== r.n * 100, hasOpt = dKind[i] !== 0 || r.m26Horizon !== null || r.m68Subgroup !== null; if (eff100 < 1) throw new RangeError(`effectiveN underflow on ${r.id}`);
    colF[i] = (r.isOutlier ? 1 : 0) | (r.excludeFromKde ? 2 : 0) | (r.isMinorityDiasporaEnclave ? 4 : 0) | (hasEff ? 8 : 0) | (exD.length > 0 ? 16 : 0) | (r.ySubcladeShares ? 32 : 0) | (r.mtSubcladeShares ? 64 : 0) | (hasOpt ? 128 : 0);
    const qLa = Math.round(r.lat * 10_000), qLo = Math.round(r.lon * 10_000); if (Math.abs(qLa) > 900_000 || Math.abs(qLo) > 1_800_000) throw new RangeError('lat/lon OOB');
    wLa.sv(qLa - pLa); pLa = qLa; wLo.sv(qLo - pLo); pLo = qLo; wN.uv(r.n - 1); if (hasEff) wEf.uv(eff100);
    const dm = Math.round(r.dateMeanCe), dmn = Math.round(r.cal14cMinCe), dmx = Math.round(r.cal14cMaxCe);
    wDm.sv(dm - pDm); pDm = dm; wDmn.uv(dm - dmn); wDmx.uv(dmx - dm);
    wC.uv(cIdx - pC); pC = cIdx; const sI = sTbl.map.get(r.site)!; wS.sv(sI - pS); pS = sI;
    wG.uv(gTbl.map.get(r.groupId)!); wPd.uv(pdi); wSp.uv(spi);
    if (exD.length > 0) { wEd.uv(exD.length); for (const di of exD) wEd.uv(di); }
    if (r.ySubcladeShares) { const yi = mY.get(shareKey(r.ySubcladeShares)); if (yi === undefined) throw new RangeError('Missing yShare'); wYs.uv(yi); }
    if (r.mtSubcladeShares) { const mi = mM.get(shareKey(r.mtSubcladeShares)); if (mi === undefined) throw new RangeError('Missing mtShare'); wMs.uv(mi); }
    if (hasOpt) { wOp.u8((dKind[i] & 7) | (r.m26Horizon ? 8 : 0) | (r.m68Subgroup ? 16 : 0)); if (dKind[i] === 4) { const di = dTbl.map.get(r.display)!; wOp.sv(di - pDi); pDi = di; } if (r.m26Horizon) { const hi = mH.get(r.m26Horizon); if (hi === undefined) throw new RangeError('Missing hz'); wOp.uv(hi); } if (r.m68Subgroup) { const s6 = m6.get(r.m68Subgroup); if (s6 === undefined) throw new RangeError('Missing m68'); wOp.uv(s6); } }
    if (hasVec) { if (r.coords !== null) { if (r.coords.length !== dims) throw new RangeError(`Expected ${dims}D coords`); for (let k = 0; k < dims; k++) if (!Number.isFinite(r.coords[k]) || Math.abs(r.coords[k]) > cap) throw new RangeError('Vector coord OOB'); if (spMask) spMask[i >>> 3] |= 1 << (i & 7); vecs.push(r.coords); } else if (!hasSp) throw new RangeError(`Missing dense coords on ${r.id}`); }
  }

  const wD = new BW(1024); writeFC(wD, sTbl.list); writeFC(wD, gTbl.list); writeFC(wD, dTbl.list);
  if (!implicitIds) writeFC(wD, tIds);
  if (!shared) writeDictTables(wD, lDict);
  const dictBuf = wD.out();
  const wM = new BW(nR * 10 + 64); wM.bytes(colF);
  for (const cw of [wLa, wLo, wN, wEf, wDm, wDmn, wDmx, wC, wS, wG, wPd, wSp, wEd, wYs, wMs, wOp]) wM.bytes(cw.out());
  const metaBuf = wM.out(), vecBuf = hasVec ? encodeRiceVecPlane(vecs, dims, scale, spMask) : new Uint8Array(0);
  const paneBuf = (basisCode === 2 || basisCode === 3) ? (() => { if (!options.paneMeta) throw new RangeError('Missing paneMeta'); return encUtf8(JSON.stringify(validatePaneMeta(options.paneMeta, basisCode))); })() : new Uint8Array(0);
  const iL = OHGE_V2_INNER_DIR_BYTES + dictBuf.length + metaBuf.length + vecBuf.length + paneBuf.length;
  if (iL > OHGE_V2_MAX_INFLATED_BYTES) throw new RangeError('Inflated v2 frame exceeds cap');
  const inner = new Uint8Array(iL);
  w32(inner, 0, OHGE_V2_SECTION_MAGIC); w32(inner, 4, shared ? shared.dictHash32 : 0);
  w32(inner, 8, dictBuf.length); w32(inner, 12, metaBuf.length); w32(inner, 16, vecBuf.length); w32(inner, 20, paneBuf.length);
  let off = OHGE_V2_INNER_DIR_BYTES; inner.set(dictBuf, off); off += dictBuf.length; inner.set(metaBuf, off); off += metaBuf.length; inner.set(vecBuf, off); off += vecBuf.length; inner.set(paneBuf, off);
  const sha = sha256BytesSync(inner), comp = options.compressRaw ? options.compressRaw(inner) : deflateStored(inner), file = new Uint8Array(OHGE_V2_HEADER_BYTES + comp.length);
  w32(file, 0, OHGE_V2_MAGIC); w16(file, 4, OHGE_V2_FORMAT_VERSION); w16(file, 6, headerFlags);
  file[8] = basisCode; file[9] = CODE_BY_EPOCH[options.epoch]; file[10] = CODE_BY_SCOPE[options.worldScope]; file[11] = dims;
  w32(file, 12, scale); w32(file, 16, nR); w32(file, 20, iL); w32(file, 24, comp.length); w32(file, 28, crc32Bytes(comp, 0, comp.length));
  file.set(sha, 32); file.set(comp, OHGE_V2_HEADER_BYTES); return file;
}

/** Synchronously decode and verify an `.ohge v2` columnar binary shard across all 7 fail-closed security layers. */
export function decodeOhgeV2Shard(fileBytes: Uint8Array, options: DecodeOhgeV2Options = {}): DecodedOhgeV2Shard {
  const header = parseOhgeV2Header(fileBytes, options.maxOutputLength);
  if (options.expectedFileSha256 !== undefined && !verifyOhgeFileSha256Sync(fileBytes, options.expectedFileSha256)) throw new RangeError('SHA-256 file mismatch');
  if (crc32Bytes(fileBytes, OHGE_V2_HEADER_BYTES, header.compressedByteLength) !== header.crc32Compressed) throw new RangeError('CRC-32 mismatch');
  const inflated = inflateRaw(fileBytes.subarray(OHGE_V2_HEADER_BYTES), header.inflatedByteLength);
  if (inflated.length !== header.inflatedByteLength) throw new RangeError('DEFLATE length mismatch');
  if (!constantTimeEqual32(sha256BytesSync(inflated), fileBytes.subarray(32, 64))) throw new RangeError('SHA-256 inflated mismatch');
  if (r32(inflated, 0) !== OHGE_V2_SECTION_MAGIC) throw new RangeError('Inner v2 section magic mismatch');
  const dictHash32 = r32(inflated, 4), dL = r32(inflated, 8), mL = r32(inflated, 12), vL = r32(inflated, 16), pL = r32(inflated, 20);
  if (OHGE_V2_INNER_DIR_BYTES + dL + mL + vL + pL !== header.inflatedByteLength) throw new RangeError('Inner v2 lengths mismatch');
  const usesShared = (header.headerFlags & OHGE_V2_FLAG_USES_SHARED_DICT) !== 0, implicitIds = (header.headerFlags & OHGE_V2_FLAG_IMPLICIT_ROW_IDS) !== 0, shared = options.sharedDict ?? null;
  if (usesShared && (!shared || shared.dictHash32 !== dictHash32)) throw new RangeError('Missing or mismatched v2 sharedDict');
  if (!usesShared && dictHash32 !== 0) throw new RangeError('Unexpected dictHash32');
  const dr = new BR(inflated, OHGE_V2_INNER_DIR_BYTES, OHGE_V2_INNER_DIR_BYTES + dL);
  const tS = readFC(dr, 's', true), tG = readFC(dr, 'g', true), tDisp = readFC(dr, 'disp', true), tIds = implicitIds ? [] : readFC(dr, 'id', true);
  const dt = usesShared ? shared! : readDictTables(dr);
  if (dr.pos !== dr.end) throw new RangeError('Trailing bytes in v2 dict');
  const { countries: tC, dois: tD, spdx: tL, yShares: tY, mtShares: tM, m26Horizons: tH, m68Subgroups: t6 } = dt;

  const nR = header.rowCount; const mOff = OHGE_V2_INNER_DIR_BYTES + dL;
  const mr = new BR(inflated, mOff, mOff + mL); const flags = mr.slice(nR);
  const lats = readScaledDeltaCol(mr, nR, 900_000, 10_000, 'lat'); const lons = readScaledDeltaCol(mr, nR, 1_800_000, 10_000, 'lon');
  const ns = new Uint32Array(nR); const effNs = new Float64Array(nR);
  for (let i = 0; i < nR; i++) { const rawN = mr.uv(); if (rawN >= 0xffffffff) throw new RangeError('n overflow'); ns[i] = rawN + 1; effNs[i] = ns[i]; }
  for (let i = 0; i < nR; i++) if ((flags[i] & 8) !== 0) { effNs[i] = mr.uv() / 100; if (effNs[i] <= 0 || effNs[i] > ns[i] + 0.01) throw new RangeError('effN OOB'); }
  const dms: number[] = new Array(nR), dmns: number[] = new Array(nR), dmxs: number[] = new Array(nR);
  let a = 0; for (let i = 0; i < nR; i++) { a += mr.sv(); if (a < -500_000 || a > OHGE_V2_MAX_YEAR_CE) throw new RangeError('dateMean OOB'); dms[i] = a; }
  for (let i = 0; i < nR; i++) dmns[i] = dms[i] - mr.uv();
  for (let i = 0; i < nR; i++) { dmxs[i] = dms[i] + mr.uv(); checkDates(dms[i], dmns[i], dmxs[i]); }
  const cI = new Uint32Array(nR); a = 0; for (let i = 0; i < nR; i++) { a += mr.uv(); if (a >= tC.length) throw new RangeError('cIdx OOB'); cI[i] = a; }
  const sI = new Uint32Array(nR); a = 0; for (let i = 0; i < nR; i++) { a += mr.sv(); if (a < 0 || a >= tS.length) throw new RangeError('sIdx OOB'); sI[i] = a; }
  const gI = readIdxCol(mr, nR, tG.length, 'gIdx'); const pdI = readIdxCol(mr, nR, tD.length, 'doiIdx'); const spI = readIdxCol(mr, nR, tL.length, 'spdxIdx');
  const exD: (string[] | undefined)[] = new Array(nR);
  for (let i = 0; i < nR; i++) if ((flags[i] & 16) !== 0) { const c = mr.uv(); const arr: string[] = []; for (let j = 0; j < c; j++) { const di = mr.uv(); if (di >= tD.length) throw new RangeError('exDoi OOB'); arr.push(tD[di]); } exD[i] = arr; }
  const yA: (Readonly<Record<string, number>> | undefined)[] = new Array(nR); for (let i = 0; i < nR; i++) if ((flags[i] & 32) !== 0) { const yi = mr.uv(); if (yi >= tY.length) throw new RangeError('yIdx OOB'); yA[i] = tY[yi]; }
  const mtA: (Readonly<Record<string, number>> | undefined)[] = new Array(nR); for (let i = 0; i < nR; i++) if ((flags[i] & 64) !== 0) { const mi = mr.uv(); if (mi >= tM.length) throw new RangeError('mtIdx OOB'); mtA[i] = tM[mi]; }
  const dKind = new Uint8Array(nR), dOv: (string | undefined)[] = new Array(nR), hzA: (string | null)[] = new Array(nR).fill(null), m68A: (string | null)[] = new Array(nR).fill(null);
  let pDi = 0;
  for (let i = 0; i < nR; i++) if ((flags[i] & 128) !== 0) {
    const sub = mr.u8(); if ((sub & ~31) !== 0) throw new RangeError('Reserved optionalTag bits');
    dKind[i] = sub & 7; if (dKind[i] > 4) throw new RangeError('Invalid display kind');
    if (dKind[i] === 4) { pDi += mr.sv(); if (pDi < 0 || pDi >= tDisp.length) throw new RangeError('dispIdx OOB'); dOv[i] = tDisp[pDi]; }
    if ((sub & 8) !== 0) { const hi = mr.uv(); if (hi >= tH.length) throw new RangeError('hzIdx OOB'); hzA[i] = tH[hi]; }
    if ((sub & 16) !== 0) { const s6 = mr.uv(); if (s6 >= t6.length) throw new RangeError('m68Idx OOB'); m68A[i] = t6[s6]; }
  }
  if (mr.pos !== mr.end) throw new RangeError('Trailing bytes in v2 meta');
  const vOff = mOff + mL, vr = new BR(inflated, vOff, vOff + vL), rowVecs: (readonly number[] | null)[] = new Array(nR).fill(null);
  if ((header.headerFlags & OHGE_V2_FLAG_HAS_VECTOR_PLANE) === 0) { if (vL !== 0) throw new RangeError('Non-zero vecLen for 0 dims'); }
  else {
    let mask: Uint8Array | null = null, vc = nR;
    if ((header.headerFlags & OHGE_V2_FLAG_HAS_SPARSE_MASK) !== 0) { const mb = Math.ceil(nR / 8); mask = vr.slice(mb); const rem = nR % 8; if (rem > 0 && (mask[mb - 1] >>> rem) !== 0) throw new RangeError('H6-A-09: sparse padding bits'); vc = 0; for (let i = 0; i < nR; i++) if (((mask[i >>> 3] >>> (i & 7)) & 1) !== 0) vc++; }
    const dec = decodeRiceVecPlane(vr, vc, header.vectorDims, header.vectorScale, header.basisCode === 1 ? MAX_G25_ABS : MAX_PANE_ABS);
    if (vr.pos !== vr.end) throw new RangeError('Trailing bytes in v2 vector plane');
    let vi = 0; for (let i = 0; i < nR; i++) rowVecs[i] = !mask || ((mask[i >>> 3] >>> (i & 7)) & 1) !== 0 ? dec[vi++] : null;
  }
  let paneMeta: OhgeV2PaneMeta | null = null;
  if (header.basisCode === 2 || header.basisCode === 3) {
    if (pL === 0) throw new RangeError('Missing paneMeta');
    let parsed: unknown;
    try { parsed = JSON.parse(decodeUtf8Bytes(inflated.subarray(vOff + vL, vOff + vL + pL))); } catch { throw new RangeError('Invalid v2 paneMeta JSON'); }
    paneMeta = validatePaneMeta(parsed, header.basisCode);
  } else if (pL !== 0) throw new RangeError('Unexpected paneMeta');
  if (!implicitIds && tIds.length !== nR) throw new RangeError('ID table length mismatch');
  const pooledRows: OhgeV2PooledRow[] = new Array(nR), seenIds = new Set<string>(), usedDois = new Set<string>(), idPfx = `${header.track === 'track_b' ? 'v2b' : 'v2'}_${header.epoch.slice(0, 3)}_${SCOPE_SLUG[header.worldScope]}_`;
  for (let i = 0; i < nR; i++) {
    const id = implicitIds ? `${idPfx}${i}` : tIds[i]; if (seenIds.has(id)) throw new RangeError(`Duplicate row id "${id}"`); seenIds.add(id);
    const f = flags[i], isOut = (f & 1) !== 0, exKde = (f & 2) !== 0, isDiasp = (f & 4) !== 0; if ((isOut || isDiasp) && !exKde) throw new RangeError(`Unquarantined row ${id}`);
    const country = tC[cI[i]], site = tS[sI[i]], groupId = tG[gI[i]], primaryDoi = tD[pdI[i]], dois = Object.freeze(exD[i] ? [primaryDoi, ...exD[i]!] : [primaryDoi]);
    for (const d of dois) usedDois.add(d);
    const n = ns[i], sfx = n > 1 ? ` (n=${n})` : '', dk = dKind[i];
    const display = dk === 4 ? dOv[i]! : dk === 3 ? site : dk === 2 ? `${country} ${groupId}` : dk === 1 ? `${country} ${site} (${groupId})${sfx}` : `${country} ${site} ${groupId}${sfx}`;
    if (M60_RE.test(display)) throw new RangeError(`M60 banned term in display: ${display}`);
    const coords = rowVecs[i] ? Object.freeze(rowVecs[i]!) : null;
    pooledRows[i] = Object.freeze({ id, display, epoch: header.epoch, worldScope: header.worldScope, country, site, groupId, lat: lats[i], lon: lons[i], n, effectiveN: effNs[i], dateMeanCe: dms[i], cal14cMinCe: dmns[i], cal14cMaxCe: dmxs[i], isOutlier: isOut, excludeFromKde: exKde, isMinorityDiasporaEnclave: isDiasp, primaryDoi, dois, spdx: tL[spI[i]], ...(yA[i] ? { ySubcladeShares: yA[i] } : {}), ...(mtA[i] ? { mtSubcladeShares: mtA[i] } : {}), m26Horizon: hzA[i], m68Subgroup: m68A[i], coords });
  }
  return Object.freeze({ header: Object.freeze(header), paneMeta, pooledRows: Object.freeze(pooledRows), individualRows: Object.freeze([] as const), uniqueDois: Object.freeze([...usedDois]) });
}
/** Decode a Base64-encoded `.ohge v2` shard synchronously. */
export function decodeOhgeV2ShardBase64(b64: string, options: DecodeOhgeV2Options = {}): DecodedOhgeV2Shard { return decodeOhgeV2Shard(decodeBase64ToBytes(b64), options); }
