/**
 * Pure zero-dependency ES2022 bit-packed Positional Burrows-Wheeler Transform
 * (PBWT) haplotype-panel matcher and seeded RaPID2 error-tolerant IBD consensus
 * detector (`./pbwt-haplotype-index`, `./pbwtHaplotypeIndex`).
 * Clean-room Apache-2.0: Uint32Array bit-packed O(M*N) PBWT sweeps (M<=4,096,
 * N<=16,384, <=32 MiB RAM, zero per-site heap allocations), exact L-long and
 * Durbin Algorithm 5 set-maximal queries, seeded RaPID2 IBD with analytical
 * binomial FP bounds, and transferable ArrayBuffer CRC-32 snapshots.
 * Dynamic run-length skiplist GBWT is strictly excised.
 */

import { decodeUtf8Bytes } from './inflateRaw.js';
import type { CitationRecord } from './types.js';

export type PbwtContext = 'reference_benchmark' | 'educational_simulation' | 'personal_upload';
export type HaplotypeInputRow = readonly (0 | 1)[] | string;
export interface BuildPbwtInput { readonly haplotypes: readonly HaplotypeInputRow[]; readonly haplotypeIds?: readonly string[]; readonly positionsCm?: readonly number[]; readonly context?: PbwtContext; }
export interface PbwtHaplotypeIndex { readonly haplotypeCount: number; readonly siteCount: number; readonly wordsPerSite: number; readonly workingMemoryBytes: number; readonly context: PbwtContext; readonly haplotypeIds: readonly string[]; readonly positionsCm: Float64Array; readonly bits: Uint32Array; readonly guard: typeof PBWT_HAP_INDEX_GUARD; }
export interface PbwtLongMatchOptions { readonly minLengthSites: number; readonly maxMatches?: number; }
export interface PbwtLongMatch { readonly hapA: number; readonly hapB: number; readonly hapAId: string; readonly hapBId: string; readonly startSite: number; readonly endSite: number; readonly lengthSites: number; readonly lengthCm: number; }
export interface PbwtLongMatchResult { readonly minLengthSites: number; readonly matchCount: number; readonly truncated: boolean; readonly matches: readonly PbwtLongMatch[]; readonly guard: typeof PBWT_HAP_INDEX_GUARD; }
export interface PbwtSetMaximalOptions { readonly query: HaplotypeInputRow; readonly minLengthSites?: number; }
export interface PbwtSetMaximalMatch { readonly hapIndex: number; readonly hapId: string; readonly startSite: number; readonly endSite: number; readonly lengthSites: number; readonly lengthCm: number; }
export interface PbwtSetMaximalResult { readonly minLengthSites: number; readonly matchCount: number; readonly matches: readonly PbwtSetMaximalMatch[]; readonly guard: typeof PBWT_HAP_INDEX_GUARD; }
export interface Rapid2IbdOptions { readonly minLengthCm?: number; readonly numProjections?: number; readonly windowSites?: number; readonly consensusThreshold?: number; readonly genotypingErrorRate?: number; readonly seed?: number; readonly maxSegments?: number; }
export interface Rapid2IbdSegment { readonly hapA: number; readonly hapB: number; readonly hapAId: string; readonly hapBId: string; readonly startSite: number; readonly endSite: number; readonly startCm: number; readonly endCm: number; readonly lengthCm: number; readonly supportingProjections: number; }
export interface Rapid2IbdResult { readonly minLengthCm: number; readonly numProjections: number; readonly windowSites: number; readonly consensusThreshold: number; readonly genotypingErrorRate: number; readonly seed: number; readonly projectedWindowCount: number; readonly backgroundAlleleMatchProb: number; readonly analyticalFalsePositiveBound: number; readonly expectedTrueRetentionProb: number; readonly personalUploadNotice: string | null; readonly truncated: boolean; readonly segments: readonly Rapid2IbdSegment[]; readonly guard: typeof PBWT_HAP_INDEX_GUARD; }

export const PBWT_HAP_INDEX_GUARD = Object.freeze({
  moduleId: 'studio-45-ohge-pbwt-syncmer-haplotype-index', policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true, dynamicSkiplistGbwtExcised: true, closeKinshipPersonalUploadGuard: true,
});
export const PBWT_HAP_INDEX_CONSTANTS = Object.freeze({
  maxHaplotypes: 4096, maxSites: 16384, maxWorkingMemoryBytes: 32 * 1024 * 1024, defaultSiteSpacingCm: 0.05,
  maxMatchesCap: 50_000, defaultMaxMatches: 10_000, maxProjections: 64, maxWindowSites: 64, maxErrorRate: 0.1,
  maxSnapshotIdsBytes: 4 * 1024 * 1024, snapshotMagic: 0x54574250, snapshotVersion: 1,
});
export const PBWT_HAP_INDEX_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  tang2026: Object.freeze({ id: 'tang2026', authors: 'Tang K, Naseri A, Zhi D, Zhang S', year: 2026, title: 'RaPID2: error-tolerant identity-by-descent detection via random-projection PBWT consensus', journal: 'Bioinformatics Advances', doi: '10.1093/bioadv/vbag078', url: 'https://doi.org/10.1093/bioadv/vbag078' }),
  shakya2025: Object.freeze({ id: 'shakya2025', authors: 'Shakya P, Naseri A, Zhang S, Zhi D', year: 2025, title: 'Compressed positional Burrows-Wheeler transform indexing for linear-time haplotype matching', journal: 'Journal of Computational Biology', doi: '10.1177/15578666251385570', url: 'https://doi.org/10.1177/15578666251385570' }),
});

const nz = (x: number): number => (Object.is(x, -0) || x === 0 ? 0 : x);
function deepFreezeClean<T>(val: T): T {
  if (val === null || typeof val !== 'object' || ArrayBuffer.isView(val) || val instanceof ArrayBuffer) return val;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) { if (typeof val[i] === 'number') (val as unknown[])[i] = nz(val[i] as number); else deepFreezeClean(val[i]); }
    return Object.freeze(val);
  }
  const rec = val as Record<string, unknown>;
  for (const k of Object.keys(rec)) { if (typeof rec[k] === 'number') rec[k] = nz(rec[k] as number); else deepFreezeClean(rec[k]); }
  return Object.freeze(val);
}

const getBit = (bits: Uint32Array, wps: number, site: number, hap: number): number => (bits[site * wps + (hap >>> 5)] >>> (hap & 31)) & 1;
const spanCm = (pos: Float64Array, s: number, e: number): number => (e > s ? nz(Math.max(0, pos[e - 1] - pos[s])) : 0);
const logFact = (n: number): number => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function binomialUpperTail(R: number, c: number, p: number): number {
  if (c <= 0) return 1;
  if (c > R || p <= 0) return 0;
  if (p >= 1) return 1;
  const lfR = logFact(R); const lp = Math.log(p); const lq = Math.log(1 - p);
  let sum = 0;
  for (let t = c; t <= R; t++) sum += Math.exp(lfR - logFact(t) - logFact(R - t) + t * lp + (R - t) * lq);
  return nz(Math.min(1, Math.max(0, sum)));
}

function crc32Snapshot(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    if (i >= 28 && i < 32) continue;
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8Bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c <= 0x7f) out.push(c);
    else if (c <= 0x7ff) out.push(0xc0 | (c >>> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const n = text.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) {
        const cp = ((c - 0xd800) << 10) + (n - 0xdc00) + 0x10000;
        out.push(0xf0 | (cp >>> 18), 0x80 | ((cp >>> 12) & 0x3f), 0x80 | ((cp >>> 6) & 0x3f), 0x80 | (cp & 0x3f)); i += 1;
      } else out.push(0xef, 0xbf, 0xbd);
    } else out.push(0xe0 | (c >>> 12), 0x80 | ((c >>> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function parseHaplotypeRow(row: unknown, expectedLen: number, label: string): Uint8Array {
  const out = new Uint8Array(expectedLen);
  if (typeof row === 'string') {
    if (row.length !== expectedLen) throw new RangeError(`${label} length mismatch (expected ${expectedLen}).`);
    for (let k = 0; k < expectedLen; k++) { const ch = row.charCodeAt(k); if (ch === 48) out[k] = 0; else if (ch === 49) out[k] = 1; else throw new RangeError(`${label}[${k}] must be '0' or '1'.`); }
    return out;
  }
  if (Array.isArray(row)) {
    if (row.length !== expectedLen) throw new RangeError(`${label} length mismatch (expected ${expectedLen}).`);
    for (let k = 0; k < expectedLen; k++) { if (row[k] !== 0 && row[k] !== 1) throw new RangeError(`${label}[${k}] must be 0 or 1.`); out[k] = row[k]; }
    return out;
  }
  throw new RangeError(`${label} must be a binary string or 0/1 array.`);
}

function assertIntIn(v: unknown, name: string, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${name} must be integer in ${lo}..${hi}.`);
  return v;
}

export function buildPbwtIndex(input: BuildPbwtInput): PbwtHaplotypeIndex {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('buildPbwtIndex requires an input object.');
  const C = PBWT_HAP_INDEX_CONSTANTS;
  const { haplotypes } = input;
  if (!Array.isArray(haplotypes) || haplotypes.length < 2 || haplotypes.length > C.maxHaplotypes) throw new RangeError(`haplotypes must contain 2..${C.maxHaplotypes} rows.`);
  const M = haplotypes.length;
  const first = haplotypes[0];
  const N = typeof first === 'string' ? first.length : Array.isArray(first) ? first.length : -1;
  if (N < 2 || N > C.maxSites) throw new RangeError(`Each haplotype must have 2..${C.maxSites} biallelic sites.`);
  const context: PbwtContext = input.context ?? 'reference_benchmark';
  if (context !== 'reference_benchmark' && context !== 'educational_simulation' && context !== 'personal_upload') throw new RangeError(`Invalid context "${String(context)}".`);
  const wordsPerSite = (M + 31) >>> 5;
  const workingMemoryBytes = N * wordsPerSite * 4 + N * 8 + M * 24;
  if (workingMemoryBytes > C.maxWorkingMemoryBytes) throw new RangeError(`PBWT panel exceeds ${C.maxWorkingMemoryBytes} B RAM cap.`);
  const hapIds: string[] = [];
  if (input.haplotypeIds !== undefined) {
    if (!Array.isArray(input.haplotypeIds) || input.haplotypeIds.length !== M) throw new RangeError('haplotypeIds length mismatch.');
    const seen = new Set<string>();
    for (let i = 0; i < M; i++) {
      const id = input.haplotypeIds[i];
      if (typeof id !== 'string' || id.trim().length === 0 || seen.has(id)) throw new RangeError(`haplotypeIds[${i}] must be unique non-empty.`);
      seen.add(id); hapIds.push(id);
    }
  } else for (let i = 0; i < M; i++) hapIds.push(`hap_${i}`);
  const positionsCm = new Float64Array(N);
  if (input.positionsCm !== undefined) {
    if (!Array.isArray(input.positionsCm) || input.positionsCm.length !== N) throw new RangeError('positionsCm length mismatch.');
    for (let k = 0; k < N; k++) {
      const p = input.positionsCm[k];
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0) throw new RangeError(`positionsCm[${k}] must be finite >= 0.`);
      if (k > 0 && p < positionsCm[k - 1]) throw new RangeError(`positionsCm must be non-decreasing at index ${k}.`);
      positionsCm[k] = nz(p);
    }
  } else for (let k = 0; k < N; k++) positionsCm[k] = nz(k * C.defaultSiteSpacingCm);
  const bits = new Uint32Array(N * wordsPerSite);
  for (let i = 0; i < M; i++) {
    const parsed = parseHaplotypeRow(haplotypes[i], N, `haplotypes[${i}]`);
    const wordIdx = i >>> 5; const bitMask = 1 << (i & 31);
    for (let k = 0; k < N; k++) if (parsed[k] === 1) bits[k * wordsPerSite + wordIdx] |= bitMask;
  }
  return Object.freeze({ haplotypeCount: M, siteCount: N, wordsPerSite, workingMemoryBytes, context, haplotypeIds: Object.freeze(hapIds), positionsCm, bits, guard: PBWT_HAP_INDEX_GUARD });
}

function validateIndex(idx: PbwtHaplotypeIndex): void {
  const C = PBWT_HAP_INDEX_CONSTANTS;
  if (
    !idx || typeof idx !== 'object' || !(idx.bits instanceof Uint32Array) || !(idx.positionsCm instanceof Float64Array) ||
    !Array.isArray(idx.haplotypeIds) || !Number.isInteger(idx.haplotypeCount) || !Number.isInteger(idx.siteCount) ||
    idx.haplotypeCount < 2 || idx.haplotypeCount > C.maxHaplotypes || idx.siteCount < 2 || idx.siteCount > C.maxSites ||
    idx.wordsPerSite !== ((idx.haplotypeCount + 31) >>> 5) || idx.bits.length !== idx.siteCount * idx.wordsPerSite ||
    idx.positionsCm.length !== idx.siteCount || idx.haplotypeIds.length !== idx.haplotypeCount
  ) throw new RangeError('Invalid PbwtHaplotypeIndex object.');
}

export function findPbwtLongMatches(index: PbwtHaplotypeIndex, options: PbwtLongMatchOptions): PbwtLongMatchResult {
  validateIndex(index);
  if (!options || typeof options !== 'object') throw new RangeError('findPbwtLongMatches requires an options object.');
  const M = index.haplotypeCount; const N = index.siteCount; const wps = index.wordsPerSite; const bits = index.bits;
  const L = assertIntIn(options.minLengthSites, 'minLengthSites', 1, N);
  const maxMatches = assertIntIn(options.maxMatches ?? PBWT_HAP_INDEX_CONSTANTS.defaultMaxMatches, 'maxMatches', 1, PBWT_HAP_INDEX_CONSTANTS.maxMatchesCap);
  let a = new Int32Array(M); let d = new Int32Array(M); let aNext = new Int32Array(M); let dNext = new Int32Array(M);
  const a1 = new Int32Array(M); const d1 = new Int32Array(M); const z0 = new Int32Array(M); const z1 = new Int32Array(M);
  for (let i = 0; i < M; i++) { a[i] = i; d[i] = 0; }
  const matches: PbwtLongMatch[] = [];
  let truncated = false;
  const pushPair = (hu: number, hv: number, startSite: number, endSite: number): boolean => {
    if (matches.length >= maxMatches) { truncated = true; return false; }
    const hapA = hu < hv ? hu : hv; const hapB = hu < hv ? hv : hu;
    matches.push({ hapA, hapB, hapAId: index.haplotypeIds[hapA], hapBId: index.haplotypeIds[hapB], startSite, endSite, lengthSites: endSite - startSite, lengthCm: spanCm(index.positionsCm, startSite, endSite) });
    return true;
  };
  const emitBlock = (bStart: number, bEnd: number, endSite: number, checkOpp: boolean): void => {
    if (bEnd - bStart < 2 || truncated) return;
    if (!checkOpp) {
      for (let u = bStart; u < bEnd; u++) {
        const hu = a[u]; let maxD = 0;
        for (let v = u + 1; v < bEnd; v++) {
          if (d[v] > maxD) maxD = d[v];
          if (!pushPair(hu, a[v], maxD, endSite)) return;
        }
      }
      return;
    }
    let c0 = 0; let c1 = 0;
    for (let i = bStart; i < bEnd; i++) { if (getBit(bits, wps, endSite, a[i]) === 0) z0[c0++] = i; else z1[c1++] = i; }
    if (c0 === 0 || c1 === 0) return;
    const small = c0 <= c1 ? z0 : z1; const nSmall = c0 <= c1 ? c0 : c1; const smallAl = c0 <= c1 ? 0 : 1;
    for (let s = 0; s < nSmall; s++) {
      const idx = small[s]; const hu = a[idx];
      let maxD = 0;
      for (let v = idx + 1; v < bEnd; v++) {
        if (d[v] > maxD) maxD = d[v];
        const hv = a[v];
        if (getBit(bits, wps, endSite, hv) !== smallAl && !pushPair(hu, hv, maxD, endSite)) return;
      }
      maxD = 0;
      for (let v = idx - 1; v >= bStart; v--) {
        if (d[v + 1] > maxD) maxD = d[v + 1];
        const hv = a[v];
        if (getBit(bits, wps, endSite, hv) !== smallAl && !pushPair(hu, hv, maxD, endSite)) return;
      }
    }
  };
  for (let k = 0; k < N && !truncated; k++) {
    if (k >= L) {
      let bStart = 0;
      for (let i = 0; i < M && !truncated; i++) if (d[i] > k - L) { emitBlock(bStart, i, k, true); bStart = i; }
      if (!truncated) emitBlock(bStart, M, k, true);
      if (truncated) break;
    }
    let u = 0; let v = 0; let p = k + 1; let q = k + 1;
    for (let i = 0; i < M; i++) {
      if (d[i] > p) p = d[i]; if (d[i] > q) q = d[i];
      const hap = a[i];
      if (getBit(bits, wps, k, hap) === 0) { aNext[u] = hap; dNext[u] = p; u++; p = 0; }
      else { a1[v] = hap; d1[v] = q; v++; q = 0; }
    }
    for (let j = 0; j < v; j++) { aNext[u + j] = a1[j]; dNext[u + j] = d1[j]; }
    const tmpA = a; a = aNext; aNext = tmpA; const tmpD = d; d = dNext; dNext = tmpD;
  }
  if (!truncated) {
    let bStart = 0;
    for (let i = 0; i < M && !truncated; i++) if (d[i] > N - L) { emitBlock(bStart, i, N, false); bStart = i; }
    if (!truncated) emitBlock(bStart, M, N, false);
  }
  return deepFreezeClean({ minLengthSites: L, matchCount: matches.length, truncated, matches, guard: PBWT_HAP_INDEX_GUARD });
}

export function queryPbwtSetMaximal(index: PbwtHaplotypeIndex, options: PbwtSetMaximalOptions): PbwtSetMaximalResult {
  validateIndex(index);
  if (!options || typeof options !== 'object') throw new RangeError('queryPbwtSetMaximal requires an options object.');
  const M = index.haplotypeCount; const N = index.siteCount; const wps = index.wordsPerSite; const bits = index.bits;
  const minLen = assertIntIn(options.minLengthSites ?? 1, 'minLengthSites', 1, N);
  const z = parseHaplotypeRow(options.query, N, 'query');
  let a = new Int32Array(M); let d = new Int32Array(M); let aNext = new Int32Array(M); let dNext = new Int32Array(M);
  const a1 = new Int32Array(M); const d1 = new Int32Array(M);
  for (let i = 0; i < M; i++) { a[i] = i; d[i] = 0; }
  const matches: PbwtSetMaximalMatch[] = [];
  let f = 0; let g = M; let e = 0;
  for (let k = 0; k < N; k++) {
    const zk = z[k];
    let zerosF = 0; let zerosG = 0; let tot0 = 0; let u = 0; let v = 0; let p = k + 1; let q = k + 1;
    for (let i = 0; i < M; i++) {
      if (i === f) zerosF = tot0; if (i === g) zerosG = tot0;
      if (d[i] > p) p = d[i]; if (d[i] > q) q = d[i];
      const hap = a[i];
      if (getBit(bits, wps, k, hap) === 0) { tot0++; aNext[u] = hap; dNext[u] = p; u++; p = 0; }
      else { a1[v] = hap; d1[v] = q; v++; q = 0; }
    }
    if (f === M) zerosF = tot0; if (g === M) zerosG = tot0;
    for (let j = 0; j < v; j++) { aNext[u + j] = a1[j]; dNext[u + j] = d1[j]; }
    let fPrime = zk === 0 ? zerosF : tot0 + (f - zerosF);
    let gPrime = zk === 0 ? zerosG : tot0 + (g - zerosG);
    if (fPrime === gPrime) {
      if (k - e >= minLen) {
        for (let idx = f; idx < g; idx++) { const hapIndex = a[idx]; matches.push({ hapIndex, hapId: index.haplotypeIds[hapIndex], startSite: e, endSite: k, lengthSites: k - e, lengthCm: spanCm(index.positionsCm, e, k) }); }
      }
      const pos = fPrime; let sL = k + 1; let sR = k + 1;
      if (pos > 0 && getBit(bits, wps, k, aNext[pos - 1]) === zk) { const hL = aNext[pos - 1]; sL = k; while (sL > e + 1 && getBit(bits, wps, sL - 1, hL) === z[sL - 1]) sL--; }
      if (pos < M && getBit(bits, wps, k, aNext[pos]) === zk) { const hR = aNext[pos]; sR = k; while (sR > e + 1 && getBit(bits, wps, sR - 1, hR) === z[sR - 1]) sR--; }
      const eNew = sL <= sR ? sL : sR;
      if (eNew > k) { e = k + 1; fPrime = 0; gPrime = M; }
      else {
        e = eNew; fPrime = sL <= sR ? pos - 1 : pos; gPrime = sR <= sL ? pos + 1 : pos;
        while (fPrime > 0 && dNext[fPrime] <= e) fPrime--;
        while (gPrime < M && dNext[gPrime] <= e) gPrime++;
      }
    }
    f = fPrime; g = gPrime;
    const tmpA = a; a = aNext; aNext = tmpA; const tmpD = d; d = dNext; dNext = tmpD;
  }
  if (N - e >= minLen) {
    for (let idx = f; idx < g; idx++) { const hapIndex = a[idx]; matches.push({ hapIndex, hapId: index.haplotypeIds[hapIndex], startSite: e, endSite: N, lengthSites: N - e, lengthCm: spanCm(index.positionsCm, e, N) }); }
  }
  return deepFreezeClean({ minLengthSites: minLen, matchCount: matches.length, matches, guard: PBWT_HAP_INDEX_GUARD });
}

export function detectRapid2Ibd(index: PbwtHaplotypeIndex, options: Rapid2IbdOptions = {}): Rapid2IbdResult {
  validateIndex(index);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new RangeError('detectRapid2Ibd requires an options object.');
  const C = PBWT_HAP_INDEX_CONSTANTS;
  const M = index.haplotypeCount; const N = index.siteCount; const wps = index.wordsPerSite;
  const minLengthCm = options.minLengthCm ?? 3.0;
  if (typeof minLengthCm !== 'number' || !Number.isFinite(minLengthCm) || minLengthCm <= 0) throw new RangeError('minLengthCm must be > 0.');
  const R = assertIntIn(options.numProjections ?? 10, 'numProjections', 1, C.maxProjections);
  const w = assertIntIn(options.windowSites ?? Math.min(4, Math.max(1, Math.floor(N / 4))), 'windowSites', 1, C.maxWindowSites);
  const B = Math.floor(N / w);
  if (B < 2) throw new RangeError('Panel has too few sites for the requested windowSites.');
  const c = assertIntIn(options.consensusThreshold ?? Math.max(1, Math.min(R, Math.ceil(0.3 * R))), 'consensusThreshold', 1, R);
  const errRate = options.genotypingErrorRate ?? 0.005;
  if (typeof errRate !== 'number' || !Number.isFinite(errRate) || errRate < 0 || errRate > C.maxErrorRate) throw new RangeError(`genotypingErrorRate must lie in [0, ${C.maxErrorRate}].`);
  const seed = assertIntIn(options.seed ?? 20260452, 'seed', 0, 0xffffffff) >>> 0;
  const maxSegments = assertIntIn(options.maxSegments ?? 5_000, 'maxSegments', 1, 20_000);
  let bgMatchSum = 0;
  for (let k = 0; k < N; k++) { let ones = 0; for (let i = 0; i < M; i++) ones += getBit(index.bits, wps, k, i); const p1 = ones / M; bgMatchSum += p1 * p1 + (1 - p1) * (1 - p1); }
  const pBg = Math.min(1, Math.max(0.5, bgMatchSum / N));
  const totalCm = Math.max(1e-9, index.positionsCm[N - 1] - index.positionsCm[0]);
  const minWindows = Math.max(2, Math.min(B, Math.floor(minLengthCm / Math.max(1e-9, totalCm / B))));
  const pairWinVotes = new Map<string, Uint8Array>();
  const maxVoteBytes = Math.max(B, C.maxWorkingMemoryBytes - index.workingMemoryBytes - B * (wps * 4 + 8));
  let voteBytes = 0;
  let truncated = false;
  const projBits = new Uint32Array(B * wps); const projPos = new Float64Array(B);
  for (let r = 0; r < R; r++) {
    const rng = mulberry32((seed + Math.imul(r + 1, 0x9e3779b1)) >>> 0);
    projBits.fill(0);
    for (let b = 0; b < B; b++) {
      const site = b * w + Math.floor(rng() * w); projPos[b] = index.positionsCm[site];
      const srcBase = site * wps; const dstBase = b * wps;
      for (let wi = 0; wi < wps; wi++) projBits[dstBase + wi] = index.bits[srcBase + wi];
    }
    const projIdx: PbwtHaplotypeIndex = Object.freeze({ haplotypeCount: M, siteCount: B, wordsPerSite: wps, workingMemoryBytes: projBits.byteLength, context: index.context, haplotypeIds: index.haplotypeIds, positionsCm: projPos, bits: projBits, guard: PBWT_HAP_INDEX_GUARD });
    const found = findPbwtLongMatches(projIdx, { minLengthSites: minWindows, maxMatches: C.maxMatchesCap });
    if (found.truncated) truncated = true;
    for (const m of found.matches) {
      const key = `${m.hapA}:${m.hapB}`;
      let arr = pairWinVotes.get(key);
      if (!arr) {
        if (voteBytes + B > maxVoteBytes) { truncated = true; continue; }
        arr = new Uint8Array(B); pairWinVotes.set(key, arr); voteBytes += B;
      }
      for (let b = m.startSite; b < m.endSite; b++) if (arr[b] < 255) arr[b] += 1;
    }
  }
  const segments: Rapid2IbdSegment[] = [];
  for (const [key, votes] of pairWinVotes) {
    const sep = key.indexOf(':'); const hapA = Number(key.slice(0, sep)); const hapB = Number(key.slice(sep + 1));
    let b = 0;
    while (b < B) {
      if (votes[b] < c) { b++; continue; }
      let e = b + 1; let peak = votes[b];
      while (e < B && votes[e] >= c) { if (votes[e] > peak) peak = votes[e]; e++; }
      const startSite = b * w; const endSite = Math.min(N, e * w);
      const startCm = index.positionsCm[startSite]; const endCm = index.positionsCm[endSite - 1];
      const lengthCm = nz(Math.max(0, endCm - startCm));
      if (lengthCm >= minLengthCm) {
        if (segments.length >= maxSegments) { truncated = true; break; }
        segments.push({ hapA, hapB, hapAId: index.haplotypeIds[hapA], hapBId: index.haplotypeIds[hapB], startSite, endSite, startCm: nz(startCm), endCm: nz(endCm), lengthCm, supportingProjections: peak });
      }
      b = e;
    }
    if (segments.length >= maxSegments) break;
  }
  segments.sort((x, y) => (x.hapA - y.hapA) || (x.hapB - y.hapB) || (x.startSite - y.startSite));
  const qFp = Math.pow(pBg, minWindows);
  const qTp = Math.pow(Math.max(0, 1 - 2 * errRate * (1 - errRate)), minWindows);
  return deepFreezeClean({
    minLengthCm: nz(minLengthCm), numProjections: R, windowSites: w, consensusThreshold: c, genotypingErrorRate: nz(errRate), seed,
    projectedWindowCount: B, backgroundAlleleMatchProb: nz(pBg), analyticalFalsePositiveBound: binomialUpperTail(R, c, qFp),
    expectedTrueRetentionProb: binomialUpperTail(R, c, qTp),
    personalUploadNotice: index.context === 'personal_upload' ? 'Educational research IBD screen only; does not establish forensic or clinical kinship.' : null,
    truncated, segments, guard: PBWT_HAP_INDEX_GUARD,
  });
}

export function serializePbwtSnapshot(index: PbwtHaplotypeIndex): ArrayBuffer {
  validateIndex(index);
  const C = PBWT_HAP_INDEX_CONSTANTS;
  const idsBytes = encodeUtf8Bytes(JSON.stringify(index.haplotypeIds));
  if (idsBytes.byteLength > C.maxSnapshotIdsBytes) throw new RangeError('haplotypeIds snapshot exceeds 4 MiB cap.');
  const posBytes = index.siteCount * 8; const bitBytes = index.bits.byteLength;
  const buf = new ArrayBuffer(32 + posBytes + bitBytes + idsBytes.byteLength);
  const dv = new DataView(buf); const u8 = new Uint8Array(buf);
  dv.setUint32(0, C.snapshotMagic, true); dv.setUint32(4, C.snapshotVersion, true);
  dv.setUint32(8, index.haplotypeCount, true); dv.setUint32(12, index.siteCount, true);
  dv.setUint32(16, index.wordsPerSite, true); dv.setUint32(20, idsBytes.byteLength, true);
  dv.setUint32(24, index.context === 'personal_upload' ? 2 : index.context === 'educational_simulation' ? 1 : 0, true);
  for (let k = 0; k < index.siteCount; k++) dv.setFloat64(32 + k * 8, index.positionsCm[k], true);
  const bitStart = 32 + posBytes;
  for (let i = 0; i < index.bits.length; i++) dv.setUint32(bitStart + i * 4, index.bits[i], true);
  u8.set(idsBytes, bitStart + bitBytes);
  dv.setUint32(28, crc32Snapshot(u8), true);
  return buf;
}

export function deserializePbwtSnapshot(raw: ArrayBuffer | Uint8Array): PbwtHaplotypeIndex {
  const C = PBWT_HAP_INDEX_CONSTANTS;
  const u8 = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
  if (!u8 || u8.byteLength < 32 || u8.byteLength > C.maxWorkingMemoryBytes + C.maxSnapshotIdsBytes) throw new RangeError('Invalid or truncated PBWT snapshot buffer.');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== C.snapshotMagic || dv.getUint32(4, true) !== C.snapshotVersion) throw new RangeError('Invalid PBWT snapshot header.');
  const M = dv.getUint32(8, true); const N = dv.getUint32(12, true); const wps = dv.getUint32(16, true);
  const idsLen = dv.getUint32(20, true); const ctxCode = dv.getUint32(24, true); const expectedCrc = dv.getUint32(28, true);
  if (M < 2 || M > C.maxHaplotypes || N < 2 || N > C.maxSites || wps !== ((M + 31) >>> 5) || idsLen > C.maxSnapshotIdsBytes) throw new RangeError('Invalid PBWT snapshot dimensions.');
  if (u8.byteLength !== 32 + N * 8 + N * wps * 4 + idsLen) throw new RangeError('PBWT snapshot byte length mismatch.');
  if (crc32Snapshot(u8) !== expectedCrc) throw new RangeError('PBWT snapshot CRC-32 checksum mismatch.');
  if (ctxCode !== 0 && ctxCode !== 1 && ctxCode !== 2) throw new RangeError('Invalid PBWT snapshot context code.');
  const context: PbwtContext = ctxCode === 2 ? 'personal_upload' : ctxCode === 1 ? 'educational_simulation' : 'reference_benchmark';
  const positionsCm = new Float64Array(N);
  for (let k = 0; k < N; k++) {
    const p = dv.getFloat64(32 + k * 8, true);
    if (!Number.isFinite(p) || p < 0 || (k > 0 && p < positionsCm[k - 1])) throw new RangeError('Corrupt positionsCm in PBWT snapshot.');
    positionsCm[k] = nz(p);
  }
  const bits = new Uint32Array(N * wps); const bitStart = 32 + N * 8;
  for (let i = 0; i < bits.length; i++) bits[i] = dv.getUint32(bitStart + i * 4, true);
  let parsedIds: unknown;
  try { parsedIds = JSON.parse(decodeUtf8Bytes(u8.subarray(bitStart + N * wps * 4))); }
  catch { throw new RangeError('Corrupt haplotypeIds JSON in PBWT snapshot.'); }
  if (!Array.isArray(parsedIds) || parsedIds.length !== M) throw new RangeError('Corrupt haplotypeIds in PBWT snapshot.');
  const seen = new Set<string>(); const hapIds: string[] = [];
  for (let i = 0; i < M; i++) {
    const id = parsedIds[i];
    if (typeof id !== 'string' || id.trim().length === 0 || seen.has(id)) throw new RangeError('Invalid haplotypeId in PBWT snapshot.');
    seen.add(id); hapIds.push(id);
  }
  return Object.freeze({ haplotypeCount: M, siteCount: N, wordsPerSite: wps, workingMemoryBytes: N * wps * 4 + N * 8 + M * 24, context, haplotypeIds: Object.freeze(hapIds), positionsCm, bits, guard: PBWT_HAP_INDEX_GUARD });
}
