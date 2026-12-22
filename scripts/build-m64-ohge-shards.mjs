#!/usr/bin/env node
/**
 * Deterministic offline `.ohge` v1 Tier 1B pooled shard compiler for M64 (`v2.4.1`).
 *
 * Compiles hardened Wave A + Wave B Track A (`official_g25_25d`, 46 shards, 3,029 25D-deduplicated cohorts)
 * and Track B (`metadata_only` Stage 1, 48 shards, 7,391 outlier-split pooled cohorts)
 * into raw `.ohge` v1 binaries under `shards/m64/` plus strictly-lazy `src/m64Manifest.ts`
 * and `src/m64Citations.ts`, then immediately round-trip verifies every compiled shard
 * through `dist/ohgeDecode.js` (0 Int16 mismatches, max error <= 5.0e-5, 0 lost DOIs).
 *
 * Usage:
 *   node scripts/build-m64-ohge-shards.mjs --input-dir <staged_m64_dir>
 *   (or set M64_STAGED_DIR env var)
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32 as zlibCrc32, deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const EPOCH_ORDER = [
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
  'modern',
];
const SCOPE_ORDER = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];
const EPOCH_CODE = Object.fromEntries(EPOCH_ORDER.map((e, i) => [e, i]));
const SCOPE_CODE = Object.fromEntries(SCOPE_ORDER.map((s, i) => [s, i]));

const OHGE_MAGIC = 0x4547484f;
const TRACK_A_MAGIC = 0x02353247;
const TRACK_B_MAGIC = 0x014e4150;
const FLAG_TRACK_B = 0x0001;
const FLAG_HAS_VEC = 0x0004;
const FLAG_ZIGZAG = 0x0010;
const FLAG_DATES_V1 = 0x0020;
const POOLED_CAP_BYTES = 2 * 1024 * 1024;
const VECTOR_SCALE = 10_000;
const MAX_G25_ABS = 0.8;

const ALLOWED_SPDX = new Set(['CC0-1.0', 'CC-BY-4.0', 'Apache-2.0', 'MIT', 'BSD-3-Clause', 'ISC']);
const CLOSED_G25_SOURCES = new Set([
  'Eurogenes_Davidski_Official',
  'Ajeje_Official_Calibrated',
  'Akbari2026_Published_Official',
  'Moriopoulos_2026_NoSims',
]);
const EMBARGOED_DOIS = new Set(['10.1038/s41586-026-10358-1']);
const PREPRINT_DOI_UPGRADES = Object.freeze({
  '10.1101/2020.03.25.004606': '10.1038/s41586-021-03336-2',
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
});
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn)/i;
const PREPRINT_JOURNAL_RE = /\b(?:bioRxiv|medRxiv|preprint|Research\s+Square|arXiv)\b/i;
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const QC_BYPASS_RE = /(?:[-_]QCremove\b|^Ignore_|contam(?:inated)?|fail\.due\.to\.|preQC|(?:^|[-_.])dup(?:\.|[-_]|$))/i;
const OUTLIER_GROUP_RE = /(?:(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|_))/;
const TRAVELER_LABEL_RE = /(?:Roopkund|Greenland_.*Norse)/i;
const DIASPORA_GROUP_RE =
  /(?:^|[\s_-])(?:CEU|ASW|ACB|MXL)(?:$|[._\s-])|^GenomeAsia_USA_|^GenomeAsia_Singapore_(?:Indian|Burmese|Igorot)$|(?:^|_)Colonial_(?:African|European)(?:$|_)|(?:^|[\s_-])AfricanAmericans?(?:$|[._\s-])/i;
const DIASPORA_ENCLAVE_TEXT_RE =
  /\b(?:ashkenazi|sephard(?:ic|im)?|jewish|romani|sinti|parsi|afrikaner|boer)\b|(?:^|_)Jew_/i;
const SINO_MUSLIM_RE = /(?:^|[\s_-])(?:Dungan|Hui)(?:$|[._\s-])/i;
const PLACEHOLDER_HAPLO_RE =
  /^(?:n\/?a(?:\s*\(.*\))?|na|none|unknown|female|male|not\s+determined|not\s+enough\s+data|no[_\s-]*data|low\.?cov|\.\.+|-+|\?+)$|\.\.$/i;
const M60_FORBIDDEN_RE = new RegExp(
  [
    '(?:sub[-\\s_]?s', 'ah|SSA-Mix',
    'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
    '|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic',
    '|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?',
    '|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*',
    '|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*',
    '|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*',
    '|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*',
    '|lapp', 'ish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])',
    '|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])',
    '|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?',
    '|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man)',
  ].join(''),
  'i',
);

const V232_DEDUP_MAX_AXIS = 1e-4;
const V232_DEDUP_PARTIAL_EUCLIDEAN = 0.002;

function normalizeDisplayText(text) {
  return String(text ?? '')
    .trim()
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([),;:])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/,\s*\)/g, ')');
}

function upgradeDoi(doi) {
  const clean = String(doi ?? '').trim();
  return Object.hasOwn(PREPRINT_DOI_UPGRADES, clean) ? PREPRINT_DOI_UPGRADES[clean] : clean;
}

function isDiasporaEnclaveRecord(r) {
  const gid = String(r.groupId ?? '');
  const disp = String(r.display ?? '');
  if (DIASPORA_GROUP_RE.test(gid) || DIASPORA_ENCLAVE_TEXT_RE.test(`${gid} ${disp}`)) {
    return true;
  }
  if (SINO_MUSLIM_RE.test(gid) && (r.lon < 101 || r.lon > 107.5 || r.lat < 34.8 || r.lat > 39.5)) {
    return true;
  }
  return false;
}

function applyH7RecordNormalization(r) {
  const next = { ...r };
  next.country = normalizeDisplayText(next.country);
  next.site = normalizeDisplayText(next.site);
  if (typeof next.display === 'string') {
    next.display = normalizeDisplayText(next.display);
  }
  if (typeof next.doi === 'string') {
    next.doi = upgradeDoi(next.doi);
  }
  if (typeof next.primaryDoi === 'string') {
    next.primaryDoi = upgradeDoi(next.primaryDoi);
  }
  if (Array.isArray(next.dois)) {
    const uniq = [];
    for (const d of next.dois) {
      const up = upgradeDoi(d);
      if (!uniq.includes(up)) uniq.push(up);
    }
    next.dois = uniq;
    if (next.primaryDoi && !next.dois.includes(next.primaryDoi)) {
      next.dois.unshift(next.primaryDoi);
    }
  }
  // H7-A-02: Re-geocode GenomeAsia_USA_Hawaiian off the Kansas US centroid to Honolulu, Hawaii
  if (next.groupId === 'GenomeAsia_USA_Hawaiian') {
    next.lat = 21.307;
    next.lon = -157.858;
  }
  if (isDiasporaEnclaveRecord(next)) {
    next.isMinorityDiasporaEnclave = true;
    next.excludeFromKde = true;
  }
  return next;
}

function parseArgs(argv) {
  let inputDir = process.env.M64_STAGED_DIR || '';
  let cleanupManifest = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input-dir' && argv[i + 1]) {
      inputDir = argv[++i];
    } else if (argv[i] === '--cleanup-manifest' && argv[i + 1]) {
      cleanupManifest = argv[++i];
    }
  }
  if (!inputDir && !cleanupManifest) {
    throw new Error('Pass --input-dir <staged_m64_dir> (or M64_STAGED_DIR) or --cleanup-manifest <manifest.json>.');
  }
  return {
    inputDir: inputDir ? path.resolve(inputDir) : '',
    cleanupManifest: cleanupManifest ? path.resolve(cleanupManifest) : '',
  };
}

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest();
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function slugToken(text, maxLen = 28) {
  const s = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/g, '');
  return s || 'site';
}

function assertDatesValid(mean, minCe, maxCe, ctx) {
  if (!Number.isInteger(mean) || !Number.isInteger(minCe) || !Number.isInteger(maxCe)) {
    throw new RangeError(`Non-integer dates on ${ctx}: ${mean}, [${minCe}, ${maxCe}]`);
  }
  if (
    (mean > 0 && minCe < 0 && maxCe < 0) ||
    (mean < 0 && minCe > 0 && maxCe > 0)
  ) {
    throw new RangeError(`Fail-closed H6-A-04: opposite-sign dateMeanCe=${mean} vs cal14c=[${minCe},${maxCe}] on ${ctx}`);
  }
  if (minCe > maxCe || mean < minCe || mean > maxCe || maxCe > 2026) {
    throw new RangeError(`Invalid date interval on ${ctx}: mean=${mean} [${minCe}, ${maxCe}]`);
  }
}

function normalizeCountsToShares(countsObj, ctx) {
  if (!countsObj || typeof countsObj !== 'object') return null;
  const entries = Object.entries(countsObj).filter(([, c]) => typeof c === 'number' && c > 0);
  if (entries.length === 0) return null;
  let total = 0;
  for (const [k, c] of entries) {
    if (PLACEHOLDER_HAPLO_RE.test(k.trim())) {
      throw new RangeError(`Placeholder haplogroup "${k}" in ${ctx}`);
    }
    total += c;
  }
  if (total <= 0) return null;
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const shares = {};
  let sum = 0;
  for (const [k, c] of entries) {
    const val = Math.round((c / total) * 10_000) / 10_000;
    if (val > 0) {
      shares[k] = val;
      sum += val;
    }
  }
  const keys = Object.keys(shares);
  if (keys.length === 0) return null;
  // Keep sum strictly in (0, 1.005] and centered near 1.0000
  const delta = Math.round((1 - sum) * 10_000) / 10_000;
  if (Math.abs(delta) > 0 && shares[keys[0]] + delta > 0 && shares[keys[0]] + delta <= 1) {
    shares[keys[0]] = Math.round((shares[keys[0]] + delta) * 10_000) / 10_000;
  }
  return shares;
}

function validateIndividualRecord(r, track, seenMasterCountry) {
  const ctx = `${track}:${r.id ?? r.masterId}`;
  for (const fld of [r.masterId, r.geneticId, r.groupId, r.g25Label]) {
    if (typeof fld === 'string' && QC_BYPASS_RE.test(fld)) {
      throw new RangeError(`H6-A-03 QC bypass token "${fld}" on ${ctx}`);
    }
  }
  if (track === 'track_a') {
    if (r.n !== 1) throw new RangeError(`H6-A-06 SiteMean/n>1 individual on ${ctx}: n=${r.n}`);
    if (!CLOSED_G25_SOURCES.has(r.g25Source)) {
      throw new RangeError(`H6-A-14 unknown g25Source "${r.g25Source}" on ${ctx}`);
    }
  }
  assertDatesValid(Math.round(r.dateMeanCe), Math.round(r.cal14cMinCe), Math.round(r.cal14cMaxCe), ctx);
  if (!ALLOWED_SPDX.has(r.spdx)) throw new RangeError(`Forbidden SPDX "${r.spdx}" on ${ctx}`);
  if (!VALID_DOI_RE.test(r.doi) || EMBARGOED_DOIS.has(String(r.doi).toLowerCase())) {
    throw new RangeError(`Invalid or embargoed DOI "${r.doi}" on ${ctx}`);
  }
  if (r.yHaplogroup !== null && r.yHaplogroup !== undefined && PLACEHOLDER_HAPLO_RE.test(String(r.yHaplogroup))) {
    throw new RangeError(`Placeholder Y haplogroup "${r.yHaplogroup}" on ${ctx}`);
  }
  if (r.mtHaplogroup !== null && r.mtHaplogroup !== undefined && PLACEHOLDER_HAPLO_RE.test(String(r.mtHaplogroup))) {
    throw new RangeError(`Placeholder mt haplogroup "${r.mtHaplogroup}" on ${ctx}`);
  }
  if ((r.isOutlier || r.isMinorityDiasporaEnclave) && !r.excludeFromKde) {
    throw new RangeError(`Unquarantined outlier/diaspora on ${ctx}`);
  }
  for (const txt of [r.display, r.site, r.country, r.groupId, r.m68Subgroup]) {
    if (typeof txt === 'string' && M60_FORBIDDEN_RE.test(txt)) {
      throw new RangeError(`H6-A-07 M60 banned term "${txt}" on ${ctx}`);
    }
  }
  const baseMaster = String(r.masterId).replace(/\.(?:SG|DG|AG|HO|TW|WGC)(?:\.[A-Za-z0-9_]+)?$/i, '');
  const dedupKey = `${baseMaster}|${r.country}`;
  if (seenMasterCountry.has(dedupKey)) {
    throw new RangeError(`H6-A-06 duplicate suffix-normalized (masterId, country) "${dedupKey}" on ${ctx}`);
  }
  seenMasterCountry.add(dedupKey);
}

function poolTrackBBurials(burials) {
  const buckets = new Map();
  for (const b of burials) {
    const key = [b.epoch, b.worldScope, b.country, b.site, b.groupId, Boolean(b.excludeFromKde)].join('|');
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(b);
  }
  const pooled = [];
  const usedIds = new Set();
  for (const [key, members] of buckets.entries()) {
    const first = members[0];
    const n = members.length;
    let effN = 0;
    let latSum = 0;
    let lonSum = 0;
    let dateSum = 0;
    let minCe = Infinity;
    let maxCe = -Infinity;
    let anyOutlier = false;
    let anyDiaspora = false;
    let anyCcBy = false;
    const doiCounts = new Map();
    const yCounts = {};
    const mtCounts = {};
    const hzCounts = new Map();
    const m68Counts = new Map();

    for (const m of members) {
      effN += typeof m.kinshipWeight === 'number' ? m.kinshipWeight : 1;
      latSum += m.lat;
      lonSum += m.lon;
      dateSum += m.dateMeanCe;
      if (m.cal14cMinCe < minCe) minCe = m.cal14cMinCe;
      if (m.cal14cMaxCe > maxCe) maxCe = m.cal14cMaxCe;
      if (m.isOutlier) anyOutlier = true;
      if (m.isMinorityDiasporaEnclave) anyDiaspora = true;
      if (m.spdx !== 'CC0-1.0' && m.spdx !== 'CC-BY-4.0') {
        throw new RangeError(`Unsupported Track B pooling SPDX "${m.spdx}" on ${m.masterId}`);
      }
      if (m.spdx === 'CC-BY-4.0') anyCcBy = true;
      doiCounts.set(m.doi, (doiCounts.get(m.doi) ?? 0) + 1);
      if (m.yHaplogroup) yCounts[m.yHaplogroup] = (yCounts[m.yHaplogroup] ?? 0) + 1;
      if (m.mtHaplogroup) mtCounts[m.mtHaplogroup] = (mtCounts[m.mtHaplogroup] ?? 0) + 1;
      if (m.m26Horizon) hzCounts.set(m.m26Horizon, (hzCounts.get(m.m26Horizon) ?? 0) + 1);
      if (m.m68Subgroup) m68Counts.set(m.m68Subgroup, (m68Counts.get(m.m68Subgroup) ?? 0) + 1);
    }

    const excludeFromKde = Boolean(first.excludeFromKde);
    if ((anyOutlier || anyDiaspora) && !excludeFromKde) {
      throw new RangeError(`Unquarantined Track B pooled bucket: ${key}`);
    }
    const dateMeanCe = Math.round(dateSum / n);
    const cal14cMinCe = Math.round(minCe);
    const cal14cMaxCe = Math.round(maxCe);
    assertDatesValid(dateMeanCe, cal14cMinCe, cal14cMaxCe, `track_b_pool:${key}`);

    const sortedDois = [...doiCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const primaryDoi = sortedDois[0][0];
    const dois = sortedDois.map(([d]) => d);
    const topKey = map => {
      if (map.size === 0) return null;
      return [...map.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    };
    const hash8 = sha256Hex(Buffer.from(key, 'utf8')).slice(0, 8);
    const id = `m64bp_${first.epoch.slice(0, 3)}_${first.worldScope.slice(0, 3)}_${slugToken(first.site, 20)}_${hash8}`;
    if (usedIds.has(id)) throw new RangeError(`Duplicate Track B pooled ID: ${id}`);
    usedIds.add(id);

    const display = `${first.country} ${first.site} ${first.groupId}${n > 1 ? ` (n=${n})` : ''}`;
    pooled.push({
      id,
      display,
      epoch: first.epoch,
      worldScope: first.worldScope,
      country: first.country,
      site: first.site,
      groupId: first.groupId,
      m26Horizon: topKey(hzCounts),
      m68Subgroup: topKey(m68Counts),
      n,
      effectiveN: Math.round(effN * 100) / 100,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      lat: latSum / n,
      lon: lonSum / n,
      isOutlier: anyOutlier,
      excludeFromKde,
      isMinorityDiasporaEnclave: anyDiaspora,
      yHaplogroups: yCounts,
      mtHaplogroups: mtCounts,
      dois,
      primaryDoi,
      spdx: anyCcBy ? 'CC-BY-4.0' : 'CC0-1.0',
      coords: null,
    });
  }
  return pooled;
}

function encodeDisplaySpec(display, country, site, groupId, n) {
  const nSfx = n > 1 ? ` (n=${n})` : '';
  if (display === `${country} ${site} ${groupId}${nSfx}`) return '';
  if (display === `${country} ${site} (${groupId})${nSfx}`) return '~P';
  if (display === `${country} ${groupId}`) return '~C';
  if (display.startsWith('~')) return `~${display}`;
  return display;
}

function encodeDeltaZigZagInt16(vectors, dims, scale) {
  const n = vectors.length;
  if (n === 0 || dims === 0) return Buffer.alloc(0);
  const hi = Buffer.alloc(n * dims);
  const lo = Buffer.alloc(n * dims);
  let pos = 0;
  for (let k = 0; k < dims; k++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const val = vectors[i][k];
      if (!Number.isFinite(val) || Math.abs(val) > MAX_G25_ABS) {
        throw new RangeError(`G25 vector coord out of range at row ${i} axis ${k}: ${val}`);
      }
      const q = Math.floor(val * scale + 0.5);
      let diff = q - prev;
      if (diff > 32767) diff -= 65536;
      else if (diff < -32768) diff += 65536;
      prev = q;
      const zz = ((diff << 1) ^ (diff >> 31)) & 0xffff;
      hi[pos] = (zz >>> 8) & 0xff;
      lo[pos] = zz & 0xff;
      pos++;
    }
  }
  return Buffer.concat([hi, lo]);
}

function internString(map, list, value) {
  let idx = map.get(value);
  if (idx === undefined) {
    idx = list.length;
    map.set(value, idx);
    list.push(value);
  }
  return idx;
}

function internShareObj(map, list, obj) {
  const key = JSON.stringify(obj);
  let idx = map.get(key);
  if (idx === undefined) {
    idx = list.length;
    map.set(key, idx);
    list.push(obj);
  }
  return idx;
}

function compilePooledOhgeShard({ track, epoch, worldScope, rows }) {
  const isTrackB = track === 'track_b';
  const basisCode = isTrackB ? 0 : 1;
  const dims = isTrackB ? 0 : 25;
  const scale = isTrackB ? 0 : VECTOR_SCALE;
  const headerFlags = isTrackB
    ? (FLAG_TRACK_B | FLAG_DATES_V1)
    : (FLAG_HAS_VEC | FLAG_ZIGZAG | FLAG_DATES_V1);

  const sorted = [...rows].sort((a, b) => {
    if (a.country !== b.country) return a.country < b.country ? -1 : 1;
    if (!isTrackB) {
      const a0 = Math.floor(a.coords[0] * 100 + 0.5);
      const b0 = Math.floor(b.coords[0] * 100 + 0.5);
      if (a0 !== b0) return a0 - b0;
      const a1 = Math.floor(a.coords[1] * 100 + 0.5);
      const b1 = Math.floor(b.coords[1] * 100 + 0.5);
      if (a1 !== b1) return a1 - b1;
    } else {
      if (a.site !== b.site) return a.site < b.site ? -1 : 1;
      const aLat = Math.floor(a.lat * 10 + 0.5);
      const bLat = Math.floor(b.lat * 10 + 0.5);
      if (aLat !== bLat) return aLat - bLat;
      const aLon = Math.floor(a.lon * 10 + 0.5);
      const bLon = Math.floor(b.lon * 10 + 0.5);
      if (aLon !== bLon) return aLon - bLon;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const mSite = new Map(), tSite = [];
  const mCountry = new Map(), tCountry = [];
  const mGroup = new Map(), tGroup = [];
  const mDoi = new Map(), tDoi = [];
  const mSpdx = new Map(), tSpdx = [];
  const mYs = new Map(), tYs = [];
  const mMts = new Map(), tMts = [];
  const mHz = new Map(), tHz = [];
  const mM68 = new Map(), tM68 = [];

  const tsvLines = [];
  const vecs = [];
  let totalInds = 0;
  let totalEffN100 = 0;
  let kdeQuarantined = 0;
  let diasporaRows = 0;

  for (const r of sorted) {
    assertDatesValid(Math.round(r.dateMeanCe), Math.round(r.cal14cMinCe), Math.round(r.cal14cMaxCe), r.id);
    if ((r.isOutlier || r.isMinorityDiasporaEnclave) && !r.excludeFromKde) {
      throw new RangeError(`Unquarantined pooled row ${r.id}`);
    }
    if (
      (OUTLIER_GROUP_RE.test(r.groupId) ||
        TRAVELER_LABEL_RE.test(`${r.groupId} ${r.display}`) ||
        isDiasporaEnclaveRecord(r)) &&
      !r.excludeFromKde
    ) {
      throw new RangeError(`Unquarantined outlier/traveler/diaspora label on ${r.id}: ${r.groupId}`);
    }
    for (const txt of [r.id, r.display, r.site, r.country, r.groupId, r.m68Subgroup]) {
      if (typeof txt === 'string' && M60_FORBIDDEN_RE.test(txt)) {
        throw new RangeError(`M60 banned term on pooled row ${r.id}: ${txt}`);
      }
    }
    if (!ALLOWED_SPDX.has(r.spdx)) throw new RangeError(`Invalid SPDX ${r.spdx} on ${r.id}`);

    const cIdx = internString(mCountry, tCountry, r.country);
    const sIdx = internString(mSite, tSite, r.site);
    const gIdx = internString(mGroup, tGroup, r.groupId);
    const pDoiIdx = internString(mDoi, tDoi, r.primaryDoi);
    const extraDoiIdxs = [];
    for (const d of r.dois) {
      if (!VALID_DOI_RE.test(d) || EMBARGOED_DOIS.has(d.toLowerCase())) {
        throw new RangeError(`Invalid/embargoed DOI "${d}" on ${r.id}`);
      }
      const di = internString(mDoi, tDoi, d);
      if (di !== pDoiIdx && !extraDoiIdxs.includes(di)) extraDoiIdxs.push(di);
    }
    const spdxIdx = internString(mSpdx, tSpdx, r.spdx);
    const yShares = normalizeCountsToShares(r.yHaplogroups, r.id);
    const mtShares = normalizeCountsToShares(r.mtHaplogroups, r.id);
    const ysTok = yShares ? String(internShareObj(mYs, tYs, yShares)) : '';
    const mtsTok = mtShares ? String(internShareObj(mMts, tMts, mtShares)) : '';
    const hzTok = r.m26Horizon ? String(internString(mHz, tHz, r.m26Horizon)) : '';
    const m68Tok = r.m68Subgroup ? String(internString(mM68, tM68, r.m68Subgroup)) : '';

    const lat1000 = Math.floor(r.lat * 1000 + 0.5);
    const lon1000 = Math.floor(r.lon * 1000 + 0.5);
    const eff100 = Math.round(r.effectiveN * 100);
    const effTok = eff100 === r.n * 100 ? '' : String(eff100);
    const dMean = Math.round(r.dateMeanCe);
    const dMin = Math.round(r.cal14cMinCe);
    const dMax = Math.round(r.cal14cMaxCe);
    const rFlags =
      (r.isOutlier ? 1 : 0) |
      (r.excludeFromKde ? 2 : 0) |
      (r.isMinorityDiasporaEnclave ? 4 : 0);
    const dispSpec = encodeDisplaySpec(r.display, r.country, r.site, r.groupId, r.n);

    tsvLines.push([
      r.id,
      dispSpec,
      String(cIdx),
      String(sIdx),
      String(gIdx),
      String(lat1000),
      String(lon1000),
      String(r.n),
      effTok,
      String(dMean),
      dMin === dMean ? '' : String(dMin),
      dMax === dMean ? '' : String(dMax),
      String(rFlags),
      String(pDoiIdx),
      extraDoiIdxs.join(','),
      String(spdxIdx),
      ysTok,
      mtsTok,
      hzTok,
      m68Tok,
    ].join('\t'));

    if (!isTrackB) vecs.push(r.coords);
    totalInds += r.n;
    totalEffN100 += eff100;
    if (r.excludeFromKde) kdeQuarantined++;
    if (r.isMinorityDiasporaEnclave) diasporaRows++;
  }

  const tablesObj = { s: tSite, c: tCountry, g: tGroup, d: tDoi, l: tSpdx };
  if (tYs.length > 0) tablesObj.ys = tYs;
  if (tMts.length > 0) tablesObj.mts = tMts;
  if (tHz.length > 0) tablesObj.hz = tHz;
  if (tM68.length > 0) tablesObj.m68 = tM68;

  const tablesBuf = Buffer.from(JSON.stringify(tablesObj), 'utf8');
  const tsvBuf = Buffer.from(tsvLines.join('\n'), 'utf8');
  const vecBuf = encodeDeltaZigZagInt16(vecs, dims, scale);

  const innerDir = Buffer.alloc(16);
  innerDir.writeUInt32LE(isTrackB ? TRACK_B_MAGIC : TRACK_A_MAGIC, 0);
  innerDir.writeUInt32LE(tablesBuf.length, 4);
  innerDir.writeUInt32LE(tsvBuf.length, 8);
  innerDir.writeUInt32LE(vecBuf.length, 12);

  const innerFrame = Buffer.concat([innerDir, tablesBuf, tsvBuf, vecBuf]);
  if (innerFrame.length > POOLED_CAP_BYTES) {
    throw new RangeError(`Shard ${track}/${epoch}/${worldScope} inflated ${innerFrame.length} > ${POOLED_CAP_BYTES}`);
  }
  const sha256Inflated = sha256Buf(innerFrame);
  const compressed = deflateRawSync(innerFrame, { level: 9 });
  const crc32Compressed = zlibCrc32(compressed) >>> 0;

  const outerHdr = Buffer.alloc(64);
  outerHdr.writeUInt32LE(OHGE_MAGIC, 0);
  outerHdr.writeUInt16LE(1, 4);
  outerHdr.writeUInt16LE(headerFlags, 6);
  outerHdr[8] = basisCode;
  outerHdr[9] = EPOCH_CODE[epoch];
  outerHdr[10] = SCOPE_CODE[worldScope];
  outerHdr[11] = dims;
  outerHdr.writeUInt32LE(scale, 12);
  outerHdr.writeUInt32LE(sorted.length, 16);
  outerHdr.writeUInt32LE(innerFrame.length, 20);
  outerHdr.writeUInt32LE(compressed.length, 24);
  outerHdr.writeUInt32LE(crc32Compressed, 28);
  sha256Inflated.copy(outerHdr, 32);

  const fileBytes = Buffer.concat([outerHdr, compressed]);
  const sha256File = sha256Hex(fileBytes);
  const dirPrefix = isTrackB ? 'track-b-pane-pooled-meta' : 'track-a-g25-pooled';
  const shardPath = `${dirPrefix}/${epoch}/${worldScope}.ohge`;

  return {
    fileBytes,
    sortedRows: sorted,
    meta: {
      shardPath,
      subpath: `./m64-shards/${shardPath}`,
      track,
      granularity: 'pooled',
      epoch,
      worldScope,
      basisKind: isTrackB ? 'metadata_only' : 'official_g25_25d',
      vectorDims: dims,
      vectorScale: scale,
      rows: sorted.length,
      individuals: totalInds,
      effectiveN: totalEffN100 / 100,
      kdeQuarantinedRows: kdeQuarantined,
      diasporaRows,
      inflatedBytes: innerFrame.length,
      ohgeFileBytes: fileBytes.length,
      compressedBodyBytes: compressed.length,
      maxOutputLengthCap: POOLED_CAP_BYTES,
      crc32Compressed: crc32Compressed.toString(16).padStart(8, '0'),
      sha256Inflated: sha256Inflated.toString('hex'),
      sha256File,
      uniqueDoiCount: tDoi.length,
    },
  };
}

function align4KiB(len) {
  return Math.ceil((len + 2048) / 4096) * 4096;
}

function emitM64CitationsTs(citationRows, netNewDoiCount) {
  const jsonBuf = Buffer.from(JSON.stringify(citationRows), 'utf8');
  const cap = align4KiB(jsonBuf.length);
  const z64 = deflateRawSync(jsonBuf, { level: 9 }).toString('base64');
  return [
    `import type { CitationRecord } from './types.js';`,
    `import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';`,
    ``,
    `/** Tight 4 KiB-aligned fail-closed output ceiling guarding M64 citations raw-DEFLATE decoding. */`,
    `export const M64_CITATIONS_MAX_INFLATED_BYTES = ${cap} as const;`,
    ``,
    `/** Total live-verified primary DOIs across hardened M64 Wave A + Wave B shards (0 embargoed, 0 empty). */`,
    `export const M64_CITATION_COUNT = ${citationRows.length} as const;`,
    ``,
    `/** Net-new primary DOIs introduced beyond v2.3.2 G25_CITATIONS. */`,
    `export const M64_NET_NEW_DOI_COUNT = ${netNewDoiCount} as const;`,
    ``,
    `type CompactM64CitRow = readonly [doi: string, authors: string, year: number, title: string, journal: string];`,
    ``,
    `const M64_CITATIONS_Z64 = '${z64}';`,
    ``,
    `const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);`,
    ``,
    `/** Decode a raw-DEFLATE Base64 M64 primary DOI registry under a strict fail-closed byte cap. */`,
    `export function decodeM64CitationsPayload(`,
    `  payloadZ64: string,`,
    `  maxOutputBytes: number = M64_CITATIONS_MAX_INFLATED_BYTES,`,
    `): Readonly<Record<string, CitationRecord>> {`,
    `  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M64_CITATIONS_MAX_INFLATED_BYTES) {`,
    `    throw new RangeError(\`Invalid M64 citations maxOutputBytes \${String(maxOutputBytes)}\`);`,
    `  }`,
    `  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));`,
    `  if (!Array.isArray(parsed)) throw new RangeError('Invalid M64 citations JSON payload');`,
    `  const out = Object.create(null) as Record<string, CitationRecord>;`,
    `  for (let i = 0; i < parsed.length; i++) {`,
    `    const raw: unknown = parsed[i];`,
    `    if (!Array.isArray(raw) || raw.length !== 5) throw new RangeError(\`Malformed M64 citation row \${i}\`);`,
    `    const r = raw as unknown as CompactM64CitRow;`,
    `    const doi = r[0];`,
    `    if (typeof doi !== 'string' || doi.length === 0 || FORBIDDEN_KEYS.has(doi)) {`,
    `      throw new RangeError(\`Invalid M64 citation DOI at index \${i}\`);`,
    `    }`,
    `    out[doi] = {`,
    `      id: doi,`,
    `      authors: r[1],`,
    `      year: r[2],`,
    `      title: r[3],`,
    `      journal: r[4],`,
    `      doi,`,
    `      url: \`https://doi.org/\${doi}\`,`,
    `    };`,
    `  }`,
    `  return Object.freeze(out);`,
    `}`,
    ``,
    `/** Null-prototype registry of all ${citationRows.length} Crossref-verified primary DOIs backing M64 shards (strictly lazy). */`,
    `export const M64_CITATIONS: Readonly<Record<string, CitationRecord>> = decodeM64CitationsPayload(M64_CITATIONS_Z64);`,
    ``,
    `/** Look up an M64 primary citation by exact or case-insensitive DOI. */`,
    `export function resolveM64CitationByDoi(doi: string): CitationRecord | undefined {`,
    `  if (typeof doi !== 'string' || doi.length === 0) return undefined;`,
    `  if (Object.hasOwn(M64_CITATIONS, doi)) return M64_CITATIONS[doi];`,
    `  const lower = doi.toLowerCase();`,
    `  for (const key of Object.keys(M64_CITATIONS)) {`,
    `    if (key.toLowerCase() === lower) return M64_CITATIONS[key];`,
    `  }`,
    `  return undefined;`,
    `}`,
    ``,
  ].join('\n');
}

function emitM64ManifestTs(manifestObj) {
  const jsonBuf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
  const cap = align4KiB(jsonBuf.length);
  const z64 = deflateRawSync(jsonBuf, { level: 9 }).toString('base64');
  return [
    `import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';`,
    `import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';`,
    `import type { RegionalWorldScopeId } from './types.js';`,
    ``,
    `/** Tight 4 KiB-aligned fail-closed output ceiling guarding M64 manifest raw-DEFLATE decoding. */`,
    `export const M64_MANIFEST_MAX_INFLATED_BYTES = ${cap} as const;`,
    ``,
    `export interface M64ShardManifestEntry {`,
    `  readonly shardPath: string;`,
    `  readonly subpath: string;`,
    `  readonly track: 'track_a' | 'track_b';`,
    `  readonly granularity: 'pooled';`,
    `  readonly epoch: ExtendedMapEpoch;`,
    `  readonly worldScope: RegionalWorldScopeId;`,
    `  readonly basisKind: OhgeBasisKind;`,
    `  readonly vectorDims: number;`,
    `  readonly vectorScale: number;`,
    `  readonly rows: number;`,
    `  readonly individuals: number;`,
    `  readonly effectiveN: number;`,
    `  readonly kdeQuarantinedRows: number;`,
    `  readonly diasporaRows: number;`,
    `  readonly inflatedBytes: number;`,
    `  readonly ohgeFileBytes: number;`,
    `  readonly compressedBodyBytes: number;`,
    `  readonly maxOutputLengthCap: number;`,
    `  readonly crc32Compressed: string;`,
    `  readonly sha256Inflated: string;`,
    `  readonly sha256File: string;`,
    `  readonly uniqueDoiCount: number;`,
    `}`,
    ``,
    `export interface M64TrackSummary {`,
    `  readonly shardCount: number;`,
    `  readonly totalRows: number;`,
    `  readonly totalIndividuals: number;`,
    `  readonly totalEffectiveN: number;`,
    `  readonly totalOhgeBytes: number;`,
    `  readonly totalInflatedBytes: number;`,
    `  readonly uniqueDois: number;`,
    `}`,
    ``,
    `export interface M64ShardManifest {`,
    `  readonly schemaVersion: string;`,
    `  readonly version: string;`,
    `  readonly deliveryTier: 'tier1b_pooled';`,
    `  readonly totalShards: number;`,
    `  readonly totalOhgeBytes: number;`,
    `  readonly combinedUniqueDois: number;`,
    `  readonly trackA: M64TrackSummary;`,
    `  readonly trackB: M64TrackSummary;`,
    `  readonly shards: readonly M64ShardManifestEntry[];`,
    `}`,
    ``,
    `export interface OhgeShardIntegrityEntry {`,
    `  readonly sha256File: string;`,
    `  readonly sha256Inflated: string;`,
    `  readonly crc32Compressed: string;`,
    `  readonly ohgeFileBytes: number;`,
    `  readonly inflatedBytes: number;`,
    `  readonly maxOutputLengthCap: number;`,
    `}`,
    ``,
    `const M64_MANIFEST_Z64 = '${z64}';`,
    ``,
    `const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);`,
    ``,
    `function assertSafeManifestTree(val: unknown): void {`,
    `  if (typeof val !== 'object' || val === null) return;`,
    `  if (Array.isArray(val)) {`,
    `    for (let i = 0; i < val.length; i++) assertSafeManifestTree(val[i]);`,
    `    return;`,
    `  }`,
    `  const names = Object.getOwnPropertyNames(val);`,
    `  for (let i = 0; i < names.length; i++) {`,
    `    const k = names[i];`,
    `    if (FORBIDDEN_KEYS.has(k)) throw new RangeError(\`Prototype pollution key forbidden in manifest: \${k}\`);`,
    `    assertSafeManifestTree((val as Record<string, unknown>)[k]);`,
    `  }`,
    `}`,
    ``,
    `/** Decode the raw-DEFLATE Base64 M64 manifest under a strict fail-closed byte cap. */`,
    `export function decodeM64ManifestPayload(`,
    `  payloadZ64: string,`,
    `  maxOutputBytes: number = M64_MANIFEST_MAX_INFLATED_BYTES,`,
    `): M64ShardManifest {`,
    `  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M64_MANIFEST_MAX_INFLATED_BYTES) {`,
    `    throw new RangeError(\`Invalid M64 manifest maxOutputBytes \${String(maxOutputBytes)}\`);`,
    `  }`,
    `  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));`,
    `  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {`,
    `    throw new RangeError('Invalid M64 manifest JSON payload');`,
    `  }`,
    `  assertSafeManifestTree(parsed);`,
    `  const obj = parsed as Record<string, unknown>;`,
    `  if (`,
    `    typeof obj.schemaVersion !== 'string' ||`,
    `    typeof obj.version !== 'string' ||`,
    `    obj.deliveryTier !== 'tier1b_pooled' ||`,
    `    !Array.isArray(obj.shards) ||`,
    `    typeof obj.trackA !== 'object' ||`,
    `    obj.trackA === null ||`,
    `    Array.isArray(obj.trackA) ||`,
    `    typeof obj.trackB !== 'object' ||`,
    `    obj.trackB === null ||`,
    `    Array.isArray(obj.trackB)`,
    `  ) {`,
    `    throw new RangeError('Malformed M64 manifest structure');`,
    `  }`,
    `  const frozenShards = Object.freeze(`,
    `    obj.shards.map((entry, idx) => {`,
    `      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {`,
    `        throw new RangeError(\`Malformed M64 manifest shard entry at index \${idx}\`);`,
    `      }`,
    `      const e = entry as Record<string, unknown>;`,
    `      if (typeof e.shardPath !== 'string' || e.shardPath.length === 0 || typeof e.sha256File !== 'string') {`,
    `        throw new RangeError(\`Missing shardPath or sha256File at manifest index \${idx}\`);`,
    `      }`,
    `      return Object.freeze({ ...(e as unknown as M64ShardManifestEntry) });`,
    `    }),`,
    `  );`,
    `  return Object.freeze({`,
    `    ...(obj as unknown as M64ShardManifest),`,
    `    trackA: Object.freeze({ ...(obj.trackA as M64TrackSummary) }),`,
    `    trackB: Object.freeze({ ...(obj.trackB as M64TrackSummary) }),`,
    `    shards: frozenShards,`,
    `  });`,
    `}`,
    ``,
    `/** Lightweight Tier 1B pooled .ohge v1 manifest (zero coordinate vectors, strictly lazy). */`,
    `export const M64_SHARD_MANIFEST: M64ShardManifest = decodeM64ManifestPayload(M64_MANIFEST_Z64);`,
    ``,
    `/** Null-prototype SHA-256 SRI lookup table keyed by relative .ohge shardPath. */`,
    `export const OHGE_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, OhgeShardIntegrityEntry>> = (() => {`,
    `  const rec = Object.create(null) as Record<string, OhgeShardIntegrityEntry>;`,
    `  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {`,
    `    const s = M64_SHARD_MANIFEST.shards[i];`,
    `    rec[s.shardPath] = Object.freeze({`,
    `      sha256File: s.sha256File,`,
    `      sha256Inflated: s.sha256Inflated,`,
    `      crc32Compressed: s.crc32Compressed,`,
    `      ohgeFileBytes: s.ohgeFileBytes,`,
    `      inflatedBytes: s.inflatedBytes,`,
    `      maxOutputLengthCap: s.maxOutputLengthCap,`,
    `    });`,
    `  }`,
    `  return Object.freeze(rec);`,
    `})();`,
    ``,
    `/** Look up one M64 shard entry by (track, epoch, worldScope). */`,
    `export function getM64ShardEntry(`,
    `  track: 'track_a' | 'track_b',`,
    `  epoch: ExtendedMapEpoch,`,
    `  worldScope: RegionalWorldScopeId,`,
    `): M64ShardManifestEntry | undefined {`,
    `  for (let i = 0; i < M64_SHARD_MANIFEST.shards.length; i++) {`,
    `    const s = M64_SHARD_MANIFEST.shards[i];`,
    `    if (s.track === track && s.epoch === epoch && s.worldScope === worldScope) return s;`,
    `  }`,
    `  return undefined;`,
    `}`,
    ``,
    `/** Filter M64 shard entries by optional track, epoch, and/or worldScope. */`,
    `export function listM64Shards(filter?: {`,
    `  readonly track?: 'track_a' | 'track_b';`,
    `  readonly epoch?: ExtendedMapEpoch;`,
    `  readonly worldScope?: RegionalWorldScopeId;`,
    `}): readonly M64ShardManifestEntry[] {`,
    `  if (!filter) return M64_SHARD_MANIFEST.shards;`,
    `  return M64_SHARD_MANIFEST.shards.filter(`,
    `    s =>`,
    `      (!filter.track || s.track === filter.track) &&`,
    `      (!filter.epoch || s.epoch === filter.epoch) &&`,
    `      (!filter.worldScope || s.worldScope === filter.worldScope),`,
    `  );`,
    `}`,
    ``,
  ].join('\n');
}

async function runCleanupManifestMode(cleanupManifestPath) {
  const cm = JSON.parse(readFileSync(cleanupManifestPath, 'utf8'));
  if (cm.schemaVersion !== 'm73-phase-a-m64-cleanup-manifest-v2.0.0') {
    throw new Error(`Unsupported cleanup manifest schemaVersion: ${String(cm.schemaVersion)}`);
  }

  const { decodeOhgeShard } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'ohgeDecode.js')).href);
  const { M64_SHARD_MANIFEST } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'm64Manifest.js')).href);
  const { M64_CITATIONS } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'm64Citations.js')).href);
  const { G25_CITATIONS } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'citations.js')).href);

  const shardsRoot = path.join(REPO_ROOT, 'shards', 'm64');

  // Build exact lookup tables from cleanup manifest v2.0.0
  const purgeKeys = new Map();
  for (const list of [
    cm.q01IgnorePurges,
    cm.q04KinshipPurges,
    cm.q01ContLcPurges,
    cm.q05GeoPurges,
    cm.q05CountryCentroidPurges,
  ]) {
    for (const item of list) {
      const k = `${item.shardPath}|${item.id}`;
      if (purgeKeys.has(k)) throw new Error(`Duplicate purge key in manifest: ${k}`);
      purgeKeys.set(k, item.ruleId);
    }
  }
  const rebinKeys = new Map();
  for (const item of cm.q06C14EpochRebins) {
    const k = `${item.fromShardPath}|${item.id}`;
    if (rebinKeys.has(k)) throw new Error(`Duplicate rebin key in manifest: ${k}`);
    rebinKeys.set(k, item);
  }
  const kdeUpdateKeys = new Map();
  for (const item of cm.q08KdeFlagUpdates) {
    const k = `${item.track}|${item.id}`;
    if (kdeUpdateKeys.has(k)) throw new Error(`Duplicate kde update key in manifest: ${k}`);
    kdeUpdateKeys.set(k, item);
  }

  const retainedByTrack = { track_a: [], track_b: [] };
  let purgedCount = 0;
  let rebinnedCount = 0;
  let kdeUpdatedCount = 0;

  for (const entry of M64_SHARD_MANIFEST.shards) {
    const diskPath = path.join(shardsRoot, ...entry.shardPath.split('/'));
    const rawBytes = new Uint8Array(readFileSync(diskPath));
    const decoded = decodeOhgeShard(rawBytes, { expectedFileSha256: entry.sha256File });
    for (const row of decoded.pooledRows) {
      const srcKey = `${entry.shardPath}|${row.id}`;
      if (purgeKeys.has(srcKey)) {
        purgedCount++;
        continue;
      }
      let epoch = row.epoch;
      const rebin = rebinKeys.get(srcKey);
      if (rebin) {
        epoch = rebin.toEpoch;
        rebinnedCount++;
      }
      let excludeFromKde = row.excludeFromKde;
      let isMinorityDiasporaEnclave = row.isMinorityDiasporaEnclave;
      const kdeUpd = kdeUpdateKeys.get(`${entry.track}|${row.id}`);
      if (kdeUpd) {
        excludeFromKde = true;
        if ((kdeUpd.afterRowFlags & 4) !== 0) isMinorityDiasporaEnclave = true;
        kdeUpdatedCount++;
      }
      retainedByTrack[entry.track].push({
        id: row.id,
        display: row.display,
        epoch,
        worldScope: row.worldScope,
        country: row.country,
        site: row.site,
        groupId: row.groupId,
        m26Horizon: row.m26Horizon,
        m68Subgroup: row.m68Subgroup,
        n: row.n,
        effectiveN: row.effectiveN,
        dateMeanCe: row.dateMeanCe,
        cal14cMinCe: row.cal14cMinCe,
        cal14cMaxCe: row.cal14cMaxCe,
        lat: row.lat,
        lon: row.lon,
        isOutlier: row.isOutlier,
        excludeFromKde,
        isMinorityDiasporaEnclave,
        yHaplogroups: row.ySubcladeShares ?? null,
        mtHaplogroups: row.mtSubcladeShares ?? null,
        dois: [...row.dois],
        primaryDoi: row.primaryDoi,
        spdx: row.spdx,
        coords: row.coords ? [...row.coords] : null,
      });
    }
  }

  if (purgedCount !== cm.summary.totalPurgedRows) {
    throw new Error(`Purged row count mismatch: applied=${purgedCount} vs manifest=${cm.summary.totalPurgedRows}`);
  }
  if (rebinnedCount !== cm.summary.q06C14EpochRebinnedRows) {
    throw new Error(`Rebinned row count mismatch: applied=${rebinnedCount} vs manifest=${cm.summary.q06C14EpochRebinnedRows}`);
  }
  if (kdeUpdatedCount !== cm.summary.q08KdeFlagUpdatedRows) {
    throw new Error(`KDE update count mismatch: applied=${kdeUpdatedCount} vs manifest=${cm.summary.q08KdeFlagUpdatedRows}`);
  }

  // Clean and recompile all shards
  if (existsSync(shardsRoot)) rmSync(shardsRoot, { recursive: true, force: true });
  const shardEntries = [];
  let maxCoordErr = 0;
  let totalCoordsVerified = 0;
  const decodedDoisTa = new Set();
  const decodedDoisTb = new Set();

  for (const [track, list] of [['track_a', retainedByTrack.track_a], ['track_b', retainedByTrack.track_b]]) {
    const byCell = new Map();
    for (const row of list) {
      const k = `${row.epoch}|${row.worldScope}`;
      let arr = byCell.get(k);
      if (!arr) {
        arr = [];
        byCell.set(k, arr);
      }
      arr.push(row);
    }
    for (const epoch of EPOCH_ORDER) {
      for (const scope of SCOPE_ORDER) {
        const rows = byCell.get(`${epoch}|${scope}`);
        if (!rows || rows.length === 0) continue;
        const compiled = compilePooledOhgeShard({ track, epoch, worldScope: scope, rows });
        const outPath = path.join(shardsRoot, ...compiled.meta.shardPath.split('/'));
        mkdirSync(path.dirname(outPath), { recursive: true });
        writeFileSync(outPath, compiled.fileBytes);

        // Immediate round-trip verification via dist/ohgeDecode.js
        const decoded = decodeOhgeShard(new Uint8Array(compiled.fileBytes), {
          expectedFileSha256: compiled.meta.sha256File,
        });
        if (decoded.pooledRows.length !== compiled.sortedRows.length) {
          throw new Error(`Row count mismatch on ${compiled.meta.shardPath}`);
        }
        for (let i = 0; i < decoded.pooledRows.length; i++) {
          const got = decoded.pooledRows[i];
          const exp = compiled.sortedRows[i];
          if (got.id !== exp.id) throw new Error(`ID mismatch at ${compiled.meta.shardPath}[${i}]`);
          if (got.n === 1 && !got.excludeFromKde) {
            throw new Error(`Q-08 violation: n=1 row ${got.id} not excluded from KDE`);
          }
          for (const d of got.dois) {
            if (!Object.hasOwn(M64_CITATIONS, d)) throw new Error(`Unregistered DOI ${d} on ${got.id}`);
            (track === 'track_a' ? decodedDoisTa : decodedDoisTb).add(d);
          }
          if (track === 'track_a') {
            for (let k = 0; k < 25; k++) {
              const err = Math.abs(got.coords[k] - exp.coords[k]);
              if (err > maxCoordErr) maxCoordErr = err;
              if (err > 5.0001e-5) throw new Error(`Int16 error ${err} > 5e-5 at ${got.id}[${k}]`);
              totalCoordsVerified++;
            }
          }
        }
        shardEntries.push(compiled.meta);
      }
    }
  }

  const activeDois = new Set([...decodedDoisTa, ...decodedDoisTb]);
  const sortedCitationRows = [...activeDois]
    .map(d => {
      const rec = M64_CITATIONS[d];
      return [rec.doi, rec.authors, rec.year, rec.title, rec.journal];
    })
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const taShards = shardEntries.filter(s => s.track === 'track_a');
  const tbShards = shardEntries.filter(s => s.track === 'track_b');
  const sum = (arr, fn) => arr.reduce((a, x) => a + fn(x), 0);
  const trackASummary = {
    shardCount: taShards.length,
    totalRows: sum(taShards, s => s.rows),
    totalIndividuals: sum(taShards, s => s.individuals),
    totalEffectiveN: sum(taShards, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(taShards, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(taShards, s => s.inflatedBytes),
    uniqueDois: decodedDoisTa.size,
  };
  const trackBSummary = {
    shardCount: tbShards.length,
    totalRows: sum(tbShards, s => s.rows),
    totalIndividuals: sum(tbShards, s => s.individuals),
    totalEffectiveN: sum(tbShards, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(tbShards, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(tbShards, s => s.inflatedBytes),
    uniqueDois: decodedDoisTb.size,
  };
  const manifestObj = {
    schemaVersion: 'ohge-v1-m64-manifest-2.8.2',
    version: '2.8.2',
    deliveryTier: 'tier1b_pooled',
    totalShards: shardEntries.length,
    totalOhgeBytes: trackASummary.totalOhgeBytes + trackBSummary.totalOhgeBytes,
    combinedUniqueDois: sortedCitationRows.length,
    trackA: trackASummary,
    trackB: trackBSummary,
    shards: shardEntries,
  };

  const existingCoreDois = new Set(Object.values(G25_CITATIONS).map(c => c.doi.toLowerCase()));
  const netNewDoiCount = sortedCitationRows.filter(r => !existingCoreDois.has(r[0].toLowerCase())).length;

  writeFileSync(path.join(REPO_ROOT, 'src', 'm64Manifest.ts'), emitM64ManifestTs(manifestObj), 'utf8');
  writeFileSync(path.join(REPO_ROOT, 'src', 'm64Citations.ts'), emitM64CitationsTs(sortedCitationRows, netNewDoiCount), 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        mode: 'm73-phase-a-cleanup-manifest',
        purgedCount,
        rebinnedCount,
        kdeUpdatedCount,
        totalShards: manifestObj.totalShards,
        totalRows: trackASummary.totalRows + trackBSummary.totalRows,
        totalIndividuals: trackASummary.totalIndividuals + trackBSummary.totalIndividuals,
        totalOhgeBytes: manifestObj.totalOhgeBytes,
        trackA: trackASummary,
        trackB: trackBSummary,
        combinedUniqueDois: sortedCitationRows.length,
        netNewDoiCount,
        totalCoordsVerified,
        maxCoordErr: Number(maxCoordErr.toExponential(3)),
      },
      null,
      2,
    ),
  );
}

async function main() {
  const { inputDir, cleanupManifest } = parseArgs(process.argv.slice(2));
  if (cleanupManifest) {
    await runCleanupManifestMode(cleanupManifest);
    return;
  }
  const taA = JSON.parse(readFileSync(path.join(inputDir, 'wave-a', 'track-a-g25-wave-a.json'), 'utf8'));
  const tbA = JSON.parse(readFileSync(path.join(inputDir, 'wave-a', 'track-b-aadr-poseidon-wave-a.json'), 'utf8'));
  const taB = JSON.parse(readFileSync(path.join(inputDir, 'wave-b', 'track-a-g25-wave-b.json'), 'utf8'));
  const tbB = JSON.parse(readFileSync(path.join(inputDir, 'wave-b', 'track-b-aadr-poseidon-wave-b.json'), 'utf8'));

  // 1. Validate all individuals across Wave A + Wave B (fail-closed) with H7-A-02/05/07 normalization
  const seenTaMaster = new Set();
  const allTaInds = [...taA.individuals, ...taB.individuals].map(applyH7RecordNormalization);
  for (const ind of allTaInds) validateIndividualRecord(ind, 'track_a', seenTaMaster);

  const seenTbMaster = new Set();
  const allTbBurialsRaw = [...tbA.burials, ...tbB.burials].map(applyH7RecordNormalization);
  for (const b of allTbBurialsRaw) validateIndividualRecord(b, 'track_b', seenTbMaster);

  // H7-A-05: Exclude unpublished preprint-only burials (after upgrading published preprints to journal DOIs)
  const allTbBurials = allTbBurialsRaw.filter(b => !PREPRINT_DOI_RE.test(b.doi));
  const tbPreprintExcluded = allTbBurialsRaw.length - allTbBurials.length;

  // Verify CC-BY-4.0 dominance on Track A pooled cohorts vs their member individuals
  const taIndSpdxByMaster = new Map(allTaInds.map(r => [r.masterId, r.spdx]));
  const rawTaPooled = [...taA.pooledCohorts, ...taB.pooledCohorts].map(applyH7RecordNormalization);
  const seenTaPoolIds = new Set();
  for (const p of rawTaPooled) {
    if (seenTaPoolIds.has(p.id)) throw new RangeError(`Duplicate Track A pooled id: ${p.id}`);
    seenTaPoolIds.add(p.id);
    if (Array.isArray(p.memberMasterIds)) {
      const anyCcBy = p.memberMasterIds.some(mid => taIndSpdxByMaster.get(mid) === 'CC-BY-4.0');
      if (anyCcBy && p.spdx !== 'CC-BY-4.0') {
        throw new RangeError(`H6-A-08 CC-BY-4.0 downgrade on Track A pooled cohort ${p.id}`);
      }
    }
  }

  // H7-A-05: Exclude unpublished preprint-only Track A pooled cohorts
  const peerReviewedTaPooled = rawTaPooled.filter(
    p => !PREPRINT_DOI_RE.test(p.primaryDoi) && !p.dois.some(d => PREPRINT_DOI_RE.test(d)),
  );
  const taPreprintExcluded = rawTaPooled.length - peerReviewedTaPooled.length;

  // H7-A-01: Post-pooling 25D coordinate deduplication against all 13,304 v2.3.2 vectors
  const { ANCIENT_COHORTS, MODERN_POPULATIONS } = await import(
    pathToFileURL(path.join(REPO_ROOT, 'dist', 'index.js')).href
  );
  const { EXTENDED_ANCIENT_COHORTS, EXTENDED_MODERN_POPULATIONS } = await import(
    pathToFileURL(path.join(REPO_ROOT, 'dist', 'extendedCorpus.js')).href
  );
  const { getPrehistoricAtlasCohorts } = await import(
    pathToFileURL(path.join(REPO_ROOT, 'dist', 'prehistoricAtlasShard.js')).href
  );
  const v232Vectors = [
    ...ANCIENT_COHORTS.map(c => c.coords),
    ...MODERN_POPULATIONS.map(m => m.coords),
    ...EXTENDED_ANCIENT_COHORTS.map(c => c.coords),
    ...EXTENDED_MODERN_POPULATIONS.map(m => m.coords),
    ...getPrehistoricAtlasCohorts().map(p => p.coords),
  ];

  let taExactHalfLsbDropped = 0;
  let taPartialOverlapDropped = 0;
  let taDedupIndividualsDropped = 0;
  const allTaPooled = [];
  for (const p of peerReviewedTaPooled) {
    const qCoords = p.coords.map(v => Math.floor(v * VECTOR_SCALE + 0.5) / VECTOR_SCALE);
    let bestMaxAxis = Infinity;
    let bestDist = Infinity;
    for (let vi = 0; vi < v232Vectors.length; vi++) {
      const ref = v232Vectors[vi];
      let rawMa = 0;
      let qMa = 0;
      let rawSq = 0;
      let qSq = 0;
      for (let k = 0; k < 25; k++) {
        const rd = Math.abs(p.coords[k] - ref[k]);
        const qd = Math.abs(qCoords[k] - ref[k]);
        if (rd > rawMa) rawMa = rd;
        if (qd > qMa) qMa = qd;
        rawSq += rd * rd;
        qSq += qd * qd;
      }
      const ma = rawMa < qMa ? rawMa : qMa;
      const dist = Math.sqrt(rawSq < qSq ? rawSq : qSq);
      if (ma < bestMaxAxis) bestMaxAxis = ma;
      if (dist < bestDist) bestDist = dist;
    }
    if (bestMaxAxis <= V232_DEDUP_MAX_AXIS) {
      taExactHalfLsbDropped++;
      taDedupIndividualsDropped += p.n;
      continue;
    }
    if (bestDist <= V232_DEDUP_PARTIAL_EUCLIDEAN) {
      taPartialOverlapDropped++;
      taDedupIndividualsDropped += p.n;
      continue;
    }
    allTaPooled.push(p);
  }

  // 2. Pool Track B burials deterministically by (epoch, worldScope, country, site, groupId, excludeFromKde)
  const allTbPooled = poolTrackBBurials(allTbBurials);

  // 3. Collect and verify all primary peer-reviewed DOIs across all 4 staged files (filtered to active rows below)
  const rawCitMap = new Map();
  for (const src of [taA, taB, tbA, tbB]) {
    for (const [doi, rec] of Object.entries(src.verifiedCitations)) {
      if (Object.hasOwn(PREPRINT_DOI_UPGRADES, doi) || PREPRINT_DOI_RE.test(doi)) continue;
      if (PREPRINT_JOURNAL_RE.test(String(rec.journal ?? ''))) continue;
      if (!VALID_DOI_RE.test(doi) || EMBARGOED_DOIS.has(doi.toLowerCase())) {
        throw new RangeError(`Invalid/embargoed DOI in verifiedCitations: ${doi}`);
      }
      if (!rec.authors || !rec.title || !rec.journal || !Number.isInteger(rec.year)) {
        throw new RangeError(`Empty bibliographic metadata for DOI ${doi}`);
      }
      if (!rawCitMap.has(doi)) {
        rawCitMap.set(doi, [doi, String(rec.authors).trim(), rec.year, String(rec.title).trim(), String(rec.journal).trim()]);
      }
    }
  }

  // 4. Clean and write shards/m64/ Tier 1B pooled .ohge v1 binaries
  const shardsRoot = path.join(REPO_ROOT, 'shards', 'm64');
  if (existsSync(shardsRoot)) rmSync(shardsRoot, { recursive: true, force: true });

  const { decodeOhgeShard } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'ohgeDecode.js')).href);

  const shardEntries = [];
  let maxCoordErr = 0;
  let totalCoordsVerified = 0;
  const decodedDoisTa = new Set();
  const decodedDoisTb = new Set();

  for (const [track, list] of [['track_a', allTaPooled], ['track_b', allTbPooled]]) {
    const byCell = new Map();
    for (const row of list) {
      const k = `${row.epoch}|${row.worldScope}`;
      let arr = byCell.get(k);
      if (!arr) {
        arr = [];
        byCell.set(k, arr);
      }
      arr.push(row);
    }
    for (const epoch of EPOCH_ORDER) {
      for (const scope of SCOPE_ORDER) {
        const rows = byCell.get(`${epoch}|${scope}`);
        if (!rows || rows.length === 0) continue;
        const compiled = compilePooledOhgeShard({ track, epoch, worldScope: scope, rows });
        const outPath = path.join(shardsRoot, ...compiled.meta.shardPath.split('/'));
        mkdirSync(path.dirname(outPath), { recursive: true });
        writeFileSync(outPath, compiled.fileBytes);

        // Immediate round-trip verification via dist/ohgeDecode.js
        const decoded = decodeOhgeShard(new Uint8Array(compiled.fileBytes), {
          expectedFileSha256: compiled.meta.sha256File,
        });
        if (decoded.pooledRows.length !== compiled.sortedRows.length) {
          throw new Error(`Row count mismatch on ${compiled.meta.shardPath}`);
        }
        let decodedEff100Sum = 0;
        for (let i = 0; i < decoded.pooledRows.length; i++) {
          const got = decoded.pooledRows[i];
          const exp = compiled.sortedRows[i];
          if (got.id !== exp.id) throw new Error(`ID mismatch at ${compiled.meta.shardPath}[${i}]`);
          decodedEff100Sum += Math.round(got.effectiveN * 100);
          for (const d of got.dois) {
            if (!rawCitMap.has(d)) throw new Error(`Unregistered DOI ${d} on ${got.id}`);
            if (PREPRINT_DOI_RE.test(d)) throw new Error(`Preprint DOI leaked into shard: ${d} on ${got.id}`);
            (track === 'track_a' ? decodedDoisTa : decodedDoisTb).add(d);
          }
          if (track === 'track_a') {
            for (let k = 0; k < 25; k++) {
              const err = Math.abs(got.coords[k] - exp.coords[k]);
              if (err > maxCoordErr) maxCoordErr = err;
              if (err > 5.0001e-5) {
                throw new Error(`Int16 error ${err} > 5e-5 at ${got.id}[${k}]`);
              }
              totalCoordsVerified++;
            }
          }
        }
        if (decodedEff100Sum !== Math.round(compiled.meta.effectiveN * 100)) {
          throw new Error(
            `H7-A-07 effectiveN drift on ${compiled.meta.shardPath}: decoded=${decodedEff100Sum / 100} vs meta=${compiled.meta.effectiveN}`,
          );
        }
        shardEntries.push(compiled.meta);
      }
    }
  }

  // Prune citations strictly to active surviving DOIs (0 orphans, 0 preprints)
  const activeDois = new Set([...decodedDoisTa, ...decodedDoisTb]);
  const sortedCitationRows = [...activeDois]
    .map(d => rawCitMap.get(d))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const taShards = shardEntries.filter(s => s.track === 'track_a');
  const tbShards = shardEntries.filter(s => s.track === 'track_b');
  const sum = (arr, fn) => arr.reduce((a, x) => a + fn(x), 0);
  const trackASummary = {
    shardCount: taShards.length,
    totalRows: sum(taShards, s => s.rows),
    totalIndividuals: sum(taShards, s => s.individuals),
    totalEffectiveN: sum(taShards, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(taShards, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(taShards, s => s.inflatedBytes),
    uniqueDois: decodedDoisTa.size,
  };
  const trackBSummary = {
    shardCount: tbShards.length,
    totalRows: sum(tbShards, s => s.rows),
    totalIndividuals: sum(tbShards, s => s.individuals),
    totalEffectiveN: sum(tbShards, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(tbShards, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(tbShards, s => s.inflatedBytes),
    uniqueDois: decodedDoisTb.size,
  };

  const manifestObj = {
    schemaVersion: 'ohge-v1-m64-manifest-2.4.1',
    version: '2.4.1',
    deliveryTier: 'tier1b_pooled',
    totalShards: shardEntries.length,
    totalOhgeBytes: trackASummary.totalOhgeBytes + trackBSummary.totalOhgeBytes,
    combinedUniqueDois: sortedCitationRows.length,
    trackA: trackASummary,
    trackB: trackBSummary,
    shards: shardEntries,
  };

  const { G25_CITATIONS } = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'citations.js')).href);
  const existingCoreDois = new Set(Object.values(G25_CITATIONS).map(c => c.doi.toLowerCase()));
  const netNewDoiCount = sortedCitationRows.filter(r => !existingCoreDois.has(r[0].toLowerCase())).length;

  writeFileSync(path.join(REPO_ROOT, 'src', 'm64Manifest.ts'), emitM64ManifestTs(manifestObj), 'utf8');
  writeFileSync(path.join(REPO_ROOT, 'src', 'm64Citations.ts'), emitM64CitationsTs(sortedCitationRows, netNewDoiCount), 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        totalShards: manifestObj.totalShards,
        totalOhgeBytes: manifestObj.totalOhgeBytes,
        trackA: trackASummary,
        trackB: trackBSummary,
        combinedUniqueDois: sortedCitationRows.length,
        netNewDoiCount,
        h7Dedup: {
          exactHalfLsbDropped: taExactHalfLsbDropped,
          partialOverlapDropped: taPartialOverlapDropped,
          dedupIndividualsDropped: taDedupIndividualsDropped,
          taPreprintExcluded,
          tbPreprintExcluded,
        },
        totalCoordsVerified,
        maxCoordErr: Number(maxCoordErr.toExponential(3)),
      },
      null,
      2,
    ),
  );
}

main().catch(err => {
  console.error('[build-m64-ohge-shards] FAIL:', err);
  process.exit(1);
});
