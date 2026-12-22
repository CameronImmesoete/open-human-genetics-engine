#!/usr/bin/env node
/**
 * Deterministic offline `.ohge` v1 Phase B unified shard compiler for M73 (`v2.9.0`).
 *
 * Compiles:
 *  - Unified Track A (`48` shards, `15,548` zero-preprint cohorts)
 *  - Deduplicated Track B (`46` shards, `2,208` G25-absent zero-preprint cohorts)
 *  = `94` shards, `17,756` strictly zero-redundancy unique cohorts (`87,236` exact shard individuals)
 *    under `shards/m73/` (<= 1,200,000 B total raw .ohge v1), registers the 2 `H17-A-10` DOIs in
 *    `src/m64Citations.ts`, emits strictly-lazy `src/m73Manifest.ts`, and round-trip verifies
 *    every shard through `dist/ohgeDecode.js`.
 *
 * Usage:
 *   node scripts/build-m73-ohge-shards.mjs --wave2-jsonl <path> --m64-staged-dir <path>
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
const CANONICAL_EPOCH_BOUNDS = Object.freeze({
  prehistoric: [-100000, -3001],
  copper_bronze: [-3000, -801],
  iron_age: [-800, 249],
  migration: [250, 849],
  medieval: [850, 1499],
  early_modern: [1500, 1850],
  modern: [1851, 2026],
});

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
const EMBARGOED_DOIS = new Set(['10.1038/s41586-026-10358-1']);
const PREPRINT_DOI_UPGRADES = Object.freeze({
  '10.1101/2020.03.25.004606': '10.1038/s41586-021-03336-2',
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
});
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const QC_BYPASS_RE =
  /(?:[-_]QCremove\b|^(?:ignore|qcremove)(?:$|[_\s.-])|fail\.due\.to\.|preQC|(?:^|[-_.])dup(?:\.|[-_]|$)|rmcontam|contam(?:inated)?|(?:^|[_\-.])cont(?:$|[_\-.])|\bsim(?:ulated)?\b|low\.?cov)/i;
const LC_LOWER_RE = /(?:^|[_\-.])lc(?:$|[_\-.])/;
const KIN_DUP_RE =
  /(?:^|[_\s.-])(?:(?:brother|sister|mother|father|son|daugh?ter|parent)(?:$|[_\s.-])|twin(?:$|[_\s.-])|sib(?:ling)?(?:$|[_\s.-])|[12]d(?:\.rel)?(?:$|[_\s.-])|[12](?:st|nd)[_.-]?(?:deg|rel)(?:$|[_\s.-]))/i;
const OUTLIER_O_TAG_RE = /(?:_|-)o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|_|:|\.)/;
const OUTLIER_WORD_RE = /(?:^|[._\-\s])outlier(?:$|[._\-\s:])/i;
const TRAVELER_LABEL_RE = /(?:Roopkund|Greenland_.*Norse)/i;
const GENOMEASIA_CENTROID_RE = /^GenomeAsia_/i;
const KNOWN_COUNTRY_CENTROIDS = Object.freeze([
  [39.0, -95.0],
  [26.85, 80.95],
  [39.5, 33.5],
]);
const DIASPORA_GROUP_RE =
  /(?:^|[\s_-])(?:CEU|ASW|ACB|MXL)(?:$|[._\s-])|^GenomeAsia_USA_|^GenomeAsia_Singapore_(?:Indian|Burmese|Igorot)$|(?:^|_)Colonial_(?:African|European)(?:$|_)|(?:^|[\s_-])AfricanAmericans?(?:$|[._\s-])/i;
const M64_HASH_DIASPORA_TEXT_RE =
  /\b(?:ashkenazi|sephard(?:ic|im)?|jewish|romani|sinti|parsi|afrikaner|boer)\b|(?:^|_)Jew_/i;
const DIASPORA_ENCLAVE_TEXT_RE =
  /\b(?:ashkenazi|sephard(?:ic|im)?|jewish|romani|sinti|parsi|afrikaner|boer|kalmyk|hazara)\b|(?:^|_)Jew_/i;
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

const H17_A_10_CITATIONS = Object.freeze([
  [
    '10.1038/nature14558',
    'Fu, Q., Hajdinjak, M., Moldovan, O. T., et al.',
    2015,
    'An early modern human from Romania with a recent Neanderthal ancestor',
    'Nature',
  ],
  [
    '10.1093/molbev/msad182',
    'Gerber, D., Szeifert, B., Szecsenyi-Nagy, A., et al.',
    2023,
    'Interdisciplinary analyses of Bronze Age communities from western Hungary reveal complex population histories',
    'Molecular Biology and Evolution',
  ],
]);

function parseArgs(argv) {
  let wave2Jsonl = process.env.M73_WAVE2_JSONL || '';
  let m64StagedDir = process.env.M64_STAGED_DIR || '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--wave2-jsonl' && argv[i + 1]) wave2Jsonl = argv[++i];
    else if (argv[i] === '--m64-staged-dir' && argv[i + 1]) m64StagedDir = argv[++i];
  }
  if (!wave2Jsonl || !m64StagedDir) {
    throw new Error('Pass --wave2-jsonl <m73-wave2-staged-cohorts.jsonl> and --m64-staged-dir <m64-harvest-staged>.');
  }
  return {
    wave2Jsonl: path.resolve(wave2Jsonl),
    m64StagedDir: path.resolve(m64StagedDir),
  };
}

function normalizeDisplayText(text) {
  return String(text ?? '')
    .trim()
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([),;:])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/,\s*\)/g, ')');
}

function toCleanV28GroupId(rawKey, display, fallbackId) {
  const rk = normalizeDisplayText(rawKey || fallbackId);
  if (!M60_FORBIDDEN_RE.test(rk)) return rk;
  const clean = normalizeDisplayText(display || fallbackId)
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || fallbackId;
}

function sha256Buf(buf) {
  return createHash('sha256').update(buf).digest();
}
function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
function align4KiB(len) {
  return Math.ceil((len + 2048) / 4096) * 4096;
}

function assertDatesValid(mean, minCe, maxCe, epoch, ctx) {
  if (!Number.isInteger(mean) || !Number.isInteger(minCe) || !Number.isInteger(maxCe)) {
    throw new RangeError(`Non-integer dates on ${ctx}: ${mean}, [${minCe}, ${maxCe}]`);
  }
  if (
    (mean > 0 && minCe < 0 && maxCe < 0) ||
    (mean < 0 && minCe > 0 && maxCe > 0)
  ) {
    throw new RangeError(`Opposite-sign dates on ${ctx}: mean=${mean} vs [${minCe}, ${maxCe}]`);
  }
  if (minCe > maxCe || mean < minCe || mean > maxCe || maxCe > 2026) {
    throw new RangeError(`Invalid date interval on ${ctx}: mean=${mean} [${minCe}, ${maxCe}]`);
  }
  const bounds = CANONICAL_EPOCH_BOUNDS[epoch];
  if (!bounds || mean < bounds[0] || mean > bounds[1]) {
    throw new RangeError(`C14-epoch violation on ${ctx}: epoch=${epoch}, mean=${mean}`);
  }
}

function parseV28DateRange(dateRange, epoch) {
  const [lo, hi] = CANONICAL_EPOCH_BOUNDS[epoch];
  const fallbackMid = Math.round((lo + hi) / 2);
  const raw = String(dateRange ?? '').trim();
  const norm = raw.replace(/[\u2013\u2014]/g, ' to ').replace(/\s*-\s*/g, ' to ');

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let minCe = fallbackMid;
  let maxCe = fallbackMid;

  const mCross = norm.match(/(\d{1,5})\s*BCE\s+(?:to\s+)?(\d{1,4})\s*CE/i);
  const mBceRange = norm.match(/(\d{1,5})\s+to\s+(\d{1,5})\s*BCE/i);
  const mCeRange = norm.match(/(\d{1,4})\s+to\s+(\d{1,4})\s*CE/i);
  const mSingleBce = norm.match(/(\d{1,5})\s*BCE/i);
  const mSingleCe = norm.match(/(\d{1,4})\s*CE/i);

  if (mCross) {
    minCe = -Number(mCross[1]);
    maxCe = Number(mCross[2]);
  } else if (mBceRange) {
    const a = -Number(mBceRange[1]);
    const b = -Number(mBceRange[2]);
    minCe = Math.min(a, b);
    maxCe = Math.max(a, b);
  } else if (mCeRange) {
    const a = Number(mCeRange[1]);
    const b = Number(mCeRange[2]);
    minCe = Math.min(a, b);
    maxCe = Math.max(a, b);
  } else if (mSingleBce) {
    minCe = -Number(mSingleBce[1]);
    maxCe = minCe;
  } else if (mSingleCe) {
    minCe = Number(mSingleCe[1]);
    maxCe = minCe;
  }

  if (minCe > maxCe) {
    const tmp = minCe;
    minCe = maxCe;
    maxCe = tmp;
  }
  let mean = Math.round((minCe + maxCe) / 2);
  mean = clamp(mean, lo, hi);
  if (minCe > mean) minCe = mean;
  if (maxCe < mean) maxCe = mean;
  if (maxCe > 2026) maxCe = 2026;
  // Guard H6-A-04 opposite-sign invariant
  if ((mean > 0 && minCe < 0 && maxCe < 0) || (mean < 0 && minCe > 0 && maxCe > 0)) {
    minCe = mean;
    maxCe = mean;
  }
  return { dateMeanCe: mean, cal14cMinCe: minCe, cal14cMaxCe: maxCe };
}

function normalizeSharesObj(rawShares, ctx) {
  if (!rawShares || typeof rawShares !== 'object') return null;
  const entries = Object.entries(rawShares).filter(
    ([k, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0 && !PLACEHOLDER_HAPLO_RE.test(k.trim()),
  );
  if (entries.length === 0) return null;
  let total = 0;
  for (const [, v] of entries) total += v;
  if (total <= 0) return null;
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const out = {};
  let sum = 0;
  for (const [k, v] of entries) {
    const val = Math.round((v / total) * 10_000) / 10_000;
    if (val > 0) {
      out[k] = val;
      sum += val;
    }
  }
  const keys = Object.keys(out);
  if (keys.length === 0) return null;
  const delta = Math.round((1 - sum) * 10_000) / 10_000;
  if (Math.abs(delta) > 0 && out[keys[0]] + delta > 0 && out[keys[0]] + delta <= 1) {
    out[keys[0]] = Math.round((out[keys[0]] + delta) * 10_000) / 10_000;
  }
  let checkSum = 0;
  for (const v of Object.values(out)) checkSum += v;
  if (checkSum <= 0 || checkSum > 1.005) {
    throw new RangeError(`Normalized share sum ${checkSum} out of bounds on ${ctx}`);
  }
  return out;
}

function isCountryCentroidPin(r) {
  if (GENOMEASIA_CENTROID_RE.test(String(r.groupId ?? ''))) return true;
  if (r.epoch === 'modern') {
    for (const [clat, clon] of KNOWN_COUNTRY_CENTROIDS) {
      if (Math.abs(Number(r.lat) - clat) < 0.05 && Math.abs(Number(r.lon) - clon) < 0.05) return true;
    }
  }
  return false;
}

function isDiasporaOrOutlierRow(r) {
  const gid = String(r.groupId ?? '');
  const disp = String(r.display ?? '');
  const blob = `${gid} ${disp}`;
  const isOutlier = Boolean(r.isOutlier) || OUTLIER_O_TAG_RE.test(gid) || OUTLIER_WORD_RE.test(gid) || TRAVELER_LABEL_RE.test(blob);
  const isDiaspora =
    Boolean(r.isMinorityDiasporaEnclave) ||
    DIASPORA_GROUP_RE.test(gid) ||
    DIASPORA_ENCLAVE_TEXT_RE.test(blob) ||
    (SINO_MUSLIM_RE.test(gid) && (r.lon < 101 || r.lon > 107.5 || r.lat < 34.8 || r.lat > 39.5));
  const isCentroid = isCountryCentroidPin(r);
  return { isOutlier, isDiaspora, isCentroid };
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
        throw new RangeError(`G25 coord out of range at row ${i} axis ${k}: ${val}`);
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
  const headerFlags = isTrackB ? (FLAG_TRACK_B | FLAG_DATES_V1) : (FLAG_HAS_VEC | FLAG_ZIGZAG | FLAG_DATES_V1);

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
    assertDatesValid(Math.round(r.dateMeanCe), Math.round(r.cal14cMinCe), Math.round(r.cal14cMaxCe), epoch, r.id);
    if (r.n === 1 && !r.excludeFromKde) {
      throw new RangeError(`Q-08 violation: n=1 row ${r.id} must have excludeFromKde=true`);
    }
    if ((r.isOutlier || r.isMinorityDiasporaEnclave) && !r.excludeFromKde) {
      throw new RangeError(`Unquarantined outlier/diaspora row ${r.id}`);
    }
    if (worldScope === 'sub_saharan_africa' && r.lat > 22.5) {
      throw new RangeError(`Q-05 Africa latitude overflow on ${r.id}: lat=${r.lat}`);
    }
    if (r.country === 'Morocco' && r.lat > 35.9 && r.lon > -5.6 && r.lon < -1.0) {
      throw new RangeError(`Q-05 Morocco-in-Spain pin leaked on ${r.id}`);
    }
    for (const txt of [r.id, r.display, r.site, r.country, r.groupId, r.m68Subgroup]) {
      if (typeof txt === 'string' && M60_FORBIDDEN_RE.test(txt)) {
        throw new RangeError(`M60 banned term on row ${r.id}: ${txt}`);
      }
    }
    if (!ALLOWED_SPDX.has(r.spdx)) throw new RangeError(`Invalid SPDX ${r.spdx} on ${r.id}`);

    const cIdx = internString(mCountry, tCountry, r.country);
    const sIdx = internString(mSite, tSite, r.site);
    const gIdx = internString(mGroup, tGroup, r.groupId);
    const pDoiIdx = internString(mDoi, tDoi, r.primaryDoi);
    const extraDoiIdxs = [];
    for (const d of r.dois) {
      if (!VALID_DOI_RE.test(d) || EMBARGOED_DOIS.has(d.toLowerCase()) || PREPRINT_DOI_RE.test(d)) {
        throw new RangeError(`Invalid/embargoed/preprint DOI "${d}" on ${r.id}`);
      }
      const di = internString(mDoi, tDoi, d);
      if (di !== pDoiIdx && !extraDoiIdxs.includes(di)) extraDoiIdxs.push(di);
    }
    const spdxIdx = internString(mSpdx, tSpdx, r.spdx);
    const yShares = normalizeSharesObj(r.ySubcladeShares, r.id);
    const mtShares = normalizeSharesObj(r.mtSubcladeShares, r.id);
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
      subpath: `./m73-shards/${shardPath}`,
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

function emitM64CitationsTs(citationRows, netNewDoiCount) {
  const jsonBuf = Buffer.from(JSON.stringify(citationRows), 'utf8');
  const cap = align4KiB(jsonBuf.length);
  const z64 = deflateRawSync(jsonBuf, { level: 9 }).toString('base64');
  return [
    `import type { CitationRecord } from './types.js';`,
    `import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';`,
    ``,
    `/** Tight 4 KiB-aligned fail-closed output ceiling guarding M64/M73 citations raw-DEFLATE decoding. */`,
    `export const M64_CITATIONS_MAX_INFLATED_BYTES = ${cap} as const;`,
    ``,
    `/** Total live-verified primary DOIs across hardened M64 + M73 Wave 2 shards (0 embargoed, 0 empty). */`,
    `export const M64_CITATION_COUNT = ${citationRows.length} as const;`,
    ``,
    `/** Net-new primary DOIs introduced beyond core G25_CITATIONS (includes H17-A-10 Wave 2 citations). */`,
    `export const M64_NET_NEW_DOI_COUNT = ${netNewDoiCount} as const;`,
    ``,
    `type CompactM64CitRow = readonly [doi: string, authors: string, year: number, title: string, journal: string];`,
    ``,
    `const M64_CITATIONS_Z64 = '${z64}';`,
    ``,
    `const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);`,
    ``,
    `/** Decode a raw-DEFLATE Base64 M64/M73 primary DOI registry under a strict fail-closed byte cap. */`,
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
    `/** Null-prototype registry of all ${citationRows.length} Crossref-verified primary DOIs backing M64 & M73 shards (strictly lazy). */`,
    `export const M64_CITATIONS: Readonly<Record<string, CitationRecord>> = decodeM64CitationsPayload(M64_CITATIONS_Z64);`,
    ``,
    `/** Look up an M64/M73 primary citation by exact or case-insensitive DOI. */`,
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

function emitM73ManifestTs(manifestObj) {
  const jsonBuf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
  const cap = align4KiB(jsonBuf.length);
  const z64 = deflateRawSync(jsonBuf, { level: 9 }).toString('base64');
  return [
    `import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';`,
    `import type { ExtendedMapEpoch, OhgeBasisKind } from './ohgeDecode.js';`,
    `import type { RegionalWorldScopeId } from './types.js';`,
    ``,
    `/** Tight 4 KiB-aligned fail-closed output ceiling guarding M73 Phase B manifest raw-DEFLATE decoding. */`,
    `export const M73_MANIFEST_MAX_INFLATED_BYTES = ${cap} as const;`,
    ``,
    `export interface M73ShardManifestEntry {`,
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
    `export interface M73TrackSummary {`,
    `  readonly shardCount: number;`,
    `  readonly totalRows: number;`,
    `  readonly totalIndividuals: number;`,
    `  readonly totalEffectiveN: number;`,
    `  readonly totalOhgeBytes: number;`,
    `  readonly totalInflatedBytes: number;`,
    `  readonly uniqueDois: number;`,
    `}`,
    ``,
    `export interface M73ShardManifest {`,
    `  readonly schemaVersion: string;`,
    `  readonly version: string;`,
    `  readonly deliveryTier: 'phase_b_unified_pooled';`,
    `  readonly totalShards: number;`,
    `  readonly totalUniqueCohorts: number;`,
    `  readonly totalUniqueIndividuals: number;`,
    `  readonly totalOhgeBytes: number;`,
    `  readonly combinedUniqueDois: number;`,
    `  readonly byEpoch: Readonly<Record<ExtendedMapEpoch, number>>;`,
    `  readonly trackA: M73TrackSummary;`,
    `  readonly trackB: M73TrackSummary;`,
    `  readonly shards: readonly M73ShardManifestEntry[];`,
    `}`,
    ``,
    `export interface M73ShardIntegrityEntry {`,
    `  readonly sha256File: string;`,
    `  readonly sha256Inflated: string;`,
    `  readonly crc32Compressed: string;`,
    `  readonly ohgeFileBytes: number;`,
    `  readonly inflatedBytes: number;`,
    `  readonly maxOutputLengthCap: number;`,
    `}`,
    ``,
    `const M73_MANIFEST_Z64 = '${z64}';`,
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
    `    if (FORBIDDEN_KEYS.has(k)) throw new RangeError(\`Prototype pollution key forbidden in M73 manifest: \${k}\`);`,
    `    assertSafeManifestTree((val as Record<string, unknown>)[k]);`,
    `  }`,
    `}`,
    ``,
    `/** Decode the raw-DEFLATE Base64 M73 Phase B manifest under a strict fail-closed byte cap. */`,
    `export function decodeM73ManifestPayload(`,
    `  payloadZ64: string,`,
    `  maxOutputBytes: number = M73_MANIFEST_MAX_INFLATED_BYTES,`,
    `): M73ShardManifest {`,
    `  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M73_MANIFEST_MAX_INFLATED_BYTES) {`,
    `    throw new RangeError(\`Invalid M73 manifest maxOutputBytes \${String(maxOutputBytes)}\`);`,
    `  }`,
    `  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));`,
    `  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {`,
    `    throw new RangeError('Invalid M73 manifest JSON payload');`,
    `  }`,
    `  assertSafeManifestTree(parsed);`,
    `  const obj = parsed as Record<string, unknown>;`,
    `  if (`,
    `    typeof obj.schemaVersion !== 'string' ||`,
    `    typeof obj.version !== 'string' ||`,
    `    obj.deliveryTier !== 'phase_b_unified_pooled' ||`,
    `    !Array.isArray(obj.shards) ||`,
    `    typeof obj.trackA !== 'object' ||`,
    `    obj.trackA === null ||`,
    `    Array.isArray(obj.trackA) ||`,
    `    typeof obj.trackB !== 'object' ||`,
    `    obj.trackB === null ||`,
    `    Array.isArray(obj.trackB) ||`,
    `    typeof obj.byEpoch !== 'object' ||`,
    `    obj.byEpoch === null ||`,
    `    Array.isArray(obj.byEpoch)`,
    `  ) {`,
    `    throw new RangeError('Malformed M73 manifest structure');`,
    `  }`,
    `  const frozenShards = Object.freeze(`,
    `    obj.shards.map((entry, idx) => {`,
    `      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {`,
    `        throw new RangeError(\`Malformed M73 manifest shard entry at index \${idx}\`);`,
    `      }`,
    `      const e = entry as Record<string, unknown>;`,
    `      if (typeof e.shardPath !== 'string' || e.shardPath.length === 0 || typeof e.sha256File !== 'string') {`,
    `        throw new RangeError(\`Missing shardPath or sha256File at M73 manifest index \${idx}\`);`,
    `      }`,
    `      return Object.freeze({ ...(e as unknown as M73ShardManifestEntry) });`,
    `    }),`,
    `  );`,
    `  return Object.freeze({`,
    `    ...(obj as unknown as M73ShardManifest),`,
    `    byEpoch: Object.freeze({ ...(obj.byEpoch as Record<ExtendedMapEpoch, number>) }),`,
    `    trackA: Object.freeze({ ...(obj.trackA as M73TrackSummary) }),`,
    `    trackB: Object.freeze({ ...(obj.trackB as M73TrackSummary) }),`,
    `    shards: frozenShards,`,
    `  });`,
    `}`,
    ``,
    `/** Lightweight Phase B unified M73 .ohge v1 manifest (zero coordinate vectors, strictly lazy). */`,
    `export const M73_SHARD_MANIFEST: M73ShardManifest = decodeM73ManifestPayload(M73_MANIFEST_Z64);`,
    ``,
    `/** Null-prototype SHA-256 SRI lookup table keyed by relative M73 .ohge shardPath. */`,
    `export const M73_SHARD_INTEGRITY_MANIFEST: Readonly<Record<string, M73ShardIntegrityEntry>> = (() => {`,
    `  const rec = Object.create(null) as Record<string, M73ShardIntegrityEntry>;`,
    `  for (let i = 0; i < M73_SHARD_MANIFEST.shards.length; i++) {`,
    `    const s = M73_SHARD_MANIFEST.shards[i];`,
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
    `/** Look up one M73 Phase B shard entry by (track, epoch, worldScope). */`,
    `export function getM73ShardEntry(`,
    `  track: 'track_a' | 'track_b',`,
    `  epoch: ExtendedMapEpoch,`,
    `  worldScope: RegionalWorldScopeId,`,
    `): M73ShardManifestEntry | undefined {`,
    `  for (let i = 0; i < M73_SHARD_MANIFEST.shards.length; i++) {`,
    `    const s = M73_SHARD_MANIFEST.shards[i];`,
    `    if (s.track === track && s.epoch === epoch && s.worldScope === worldScope) return s;`,
    `  }`,
    `  return undefined;`,
    `}`,
    ``,
    `/** Filter M73 Phase B shard entries by optional track, epoch, and/or worldScope. */`,
    `export function listM73Shards(filter?: {`,
    `  readonly track?: 'track_a' | 'track_b';`,
    `  readonly epoch?: ExtendedMapEpoch;`,
    `  readonly worldScope?: RegionalWorldScopeId;`,
    `}): readonly M73ShardManifestEntry[] {`,
    `  if (!filter) return M73_SHARD_MANIFEST.shards;`,
    `  return M73_SHARD_MANIFEST.shards.filter(`,
    `    s =>`,
    `      (!filter.track || s.track === filter.track) &&`,
    `      (!filter.epoch || s.epoch === filter.epoch) &&`,
    `      (!filter.worldScope || s.worldScope === filter.worldScope),`,
    `  );`,
    `}`,
    ``,
  ].join('\n');
}

async function main() {
  const { wave2Jsonl, m64StagedDir } = parseArgs(process.argv.slice(2));

  const imp = f => import(pathToFileURL(path.join(REPO_ROOT, 'dist', f)).href);
  const g25 = await imp('index.js');
  const ext = await imp('extendedCorpus.js');
  const citMod = await imp('citations.js');
  const m64CitMod = await imp('m64Citations.js');
  const m64ManifestMod = await imp('m64Manifest.js');
  const ohge = await imp('ohgeDecode.js');

  // 1. Register H17-A-10 DOIs into src/m64Citations.ts (343 -> 345, 0 orphan DOIs)
  const existingCoreDois = new Set(Object.values(citMod.G25_CITATIONS).map(c => c.doi.toLowerCase()));
  const citationMap = new Map();
  for (const rec of Object.values(m64CitMod.M64_CITATIONS)) {
    citationMap.set(rec.doi, [rec.doi, rec.authors, rec.year, rec.title, rec.journal]);
  }
  for (const row of H17_A_10_CITATIONS) {
    citationMap.set(row[0], [...row]);
  }
  const sortedM64CitRows = [...citationMap.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const netNewDoiCount = sortedM64CitRows.filter(r => !existingCoreDois.has(r[0].toLowerCase())).length;
  writeFileSync(path.join(REPO_ROOT, 'src', 'm64Citations.ts'), emitM64CitationsTs(sortedM64CitRows, netNewDoiCount), 'utf8');

  const allKnownDois = new Set([
    ...Object.values(citMod.G25_CITATIONS).map(c => c.doi.toLowerCase()),
    ...sortedM64CitRows.map(r => r[0].toLowerCase()),
  ]);

  // 2. Collect v2.8.2 core+extended cohorts (11,912 rows) -> Unified Track A
  const trackARows = [];
  const seenTaIds = new Set();
  const seenTbIds = new Set();

  let v28PreprintSkipped = 0;
  const allV28Anc = [...g25.ANCIENT_COHORTS, ...ext.EXTENDED_ANCIENT_COHORTS];
  for (const a of allV28Anc) {
    const citRec = citMod.G25_CITATIONS[a.citationId];
    if (!citRec || !VALID_DOI_RE.test(citRec.doi)) {
      throw new RangeError(`Missing or invalid DOI for v2.8.2 ancient cohort ${a.id}`);
    }
    if (PREPRINT_DOI_RE.test(citRec.doi)) {
      v28PreprintSkipped++;
      continue;
    }
    const { dateMeanCe, cal14cMinCe, cal14cMaxCe } = parseV28DateRange(a.dateRange, a.epoch);
    const n = Math.max(1, Math.round(a.n ?? 1));
    const country = normalizeDisplayText(a.region || a.parentGroup || 'Eurasia');
    const site = country;
    const groupId = toCleanV28GroupId(a.subgroup || a.parentGroup, a.display, a.id);
    const display = normalizeDisplayText(a.display);
    const { isOutlier, isDiaspora, isCentroid } = isDiasporaOrOutlierRow({
      epoch: a.epoch,
      groupId,
      display,
      lat: a.lat,
      lon: a.lon,
      isOutlier: false,
      isMinorityDiasporaEnclave: false,
    });
    const excludeFromKde = n === 1 || isOutlier || isDiaspora || isCentroid;
    const row = {
      id: a.id,
      display,
      epoch: a.epoch,
      worldScope: a.worldScope,
      country,
      site,
      groupId,
      lat: a.lat,
      lon: a.lon,
      n,
      effectiveN: n,
      dateMeanCe,
      cal14cMinCe,
      cal14cMaxCe,
      isOutlier,
      excludeFromKde,
      isMinorityDiasporaEnclave: isDiaspora,
      primaryDoi: citRec.doi,
      dois: [citRec.doi],
      spdx: 'CC-BY-4.0',
      ySubcladeShares: a.ySubcladeShares ?? null,
      mtSubcladeShares: null,
      m26Horizon: null,
      m68Subgroup: a.subgroup ?? null,
      coords: [...a.coords],
    };
    if (seenTaIds.has(row.id)) throw new RangeError(`Duplicate v2.8.2 ancient id: ${row.id}`);
    seenTaIds.add(row.id);
    trackARows.push(row);
  }

  const allV28Mod = [...g25.MODERN_POPULATIONS, ...ext.EXTENDED_MODERN_POPULATIONS];
  for (const m of allV28Mod) {
    const n = Math.max(1, Math.round(m.n ?? 1));
    const country = normalizeDisplayText(m.country || 'Global');
    const site = country;
    const groupId = toCleanV28GroupId(m.subgroup || m.macroGroup, m.display, m.id);
    const display = normalizeDisplayText(m.display);
    const { isOutlier, isDiaspora, isCentroid } = isDiasporaOrOutlierRow({
      epoch: 'modern',
      groupId,
      display,
      lat: m.lat,
      lon: m.lon,
      isOutlier: false,
      isMinorityDiasporaEnclave: false,
    });
    const excludeFromKde = n === 1 || isOutlier || isDiaspora || isCentroid;
    const row = {
      id: m.id,
      display,
      epoch: 'modern',
      worldScope: m.worldScope,
      country,
      site,
      groupId,
      lat: m.lat,
      lon: m.lon,
      n,
      effectiveN: n,
      dateMeanCe: 1995,
      cal14cMinCe: 1950,
      cal14cMaxCe: 2026,
      isOutlier,
      excludeFromKde,
      isMinorityDiasporaEnclave: isDiaspora,
      primaryDoi: '10.7910/DVN/FFIDCW',
      dois: ['10.7910/DVN/FFIDCW'],
      spdx: 'CC0-1.0',
      ySubcladeShares: m.ySubcladeShares ?? null,
      mtSubcladeShares: null,
      m26Horizon: null,
      m68Subgroup: m.subgroup ?? null,
      coords: [...m.coords],
    };
    if (seenTaIds.has(row.id)) throw new RangeError(`Duplicate v2.8.2 modern id: ${row.id}`);
    seenTaIds.add(row.id);
    trackARows.push(row);
  }

  // 3. Load cleaned M64 Track A (2,897 rows) and stage cleaned M64 Track B
  const m64ShardsRoot = path.join(REPO_ROOT, 'shards', 'm64');
  const m64TbRowsRaw = [];
  for (const entry of m64ManifestMod.M64_SHARD_MANIFEST.shards) {
    const rawBytes = new Uint8Array(readFileSync(path.join(m64ShardsRoot, ...entry.shardPath.split('/'))));
    const dec = ohge.decodeOhgeShard(rawBytes, { expectedFileSha256: entry.sha256File });
    for (const r of dec.pooledRows) {
      const falseCapO =
        r.isOutlier &&
        /(?:_|-)O[a-z]/.test(r.groupId) &&
        !OUTLIER_O_TAG_RE.test(r.groupId) &&
        !OUTLIER_WORD_RE.test(r.groupId) &&
        !TRAVELER_LABEL_RE.test(`${r.groupId} ${r.display}`);
      const healedIn = falseCapO ? { ...r, isOutlier: false, excludeFromKde: r.n === 1 || r.isMinorityDiasporaEnclave } : r;
      const q = isDiasporaOrOutlierRow(healedIn);
      const cleanRow = {
        ...healedIn,
        isOutlier: q.isOutlier,
        isMinorityDiasporaEnclave: q.isDiaspora,
        excludeFromKde: healedIn.excludeFromKde || healedIn.n === 1 || q.isOutlier || q.isDiaspora || q.isCentroid,
        ySubcladeShares: r.ySubcladeShares ?? null,
        mtSubcladeShares: r.mtSubcladeShares ?? null,
        coords: entry.track === 'track_a' ? [...r.coords] : null,
      };
      if (entry.track === 'track_a') {
        if (seenTaIds.has(cleanRow.id)) throw new RangeError(`Duplicate M64 TA id: ${cleanRow.id}`);
        seenTaIds.add(cleanRow.id);
        trackARows.push(cleanRow);
      } else {
        m64TbRowsRaw.push(cleanRow);
      }
    }
  }

  // 4. Ingest hardened Wave 2 staged JSONL (779 TA + 710 TB) before finalizing Track B dedup
  const w2Lines = readFileSync(wave2Jsonl, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0);
  let w2NetNewInds = 0;
  let w2TaCount = 0;
  let w2TbCount = 0;
  const w2TbRows = [];
  for (const line of w2Lines) {
    const r = JSON.parse(line);
    if (QC_BYPASS_RE.test(r.groupId) || LC_LOWER_RE.test(r.groupId) || KIN_DUP_RE.test(r.groupId)) {
      throw new RangeError(`Wave 2 Q-01/Q-04 leak on ${r.id}: ${r.groupId}`);
    }
    const dois = Array.isArray(r.dois) && r.dois.length > 0 ? r.dois : [r.primaryDoi];
    for (const d of [r.primaryDoi, ...dois]) {
      if (PREPRINT_DOI_RE.test(String(d)) || EMBARGOED_DOIS.has(String(d).toLowerCase())) {
        throw new RangeError(`Forbidden preprint/embargoed Wave 2 DOI "${d}" on ${r.id}`);
      }
      if (!allKnownDois.has(String(d).toLowerCase())) {
        throw new RangeError(`Unregistered Wave 2 DOI "${d}" on ${r.id}`);
      }
    }
    const q = isDiasporaOrOutlierRow({
      epoch: r.epoch,
      groupId: r.groupId,
      display: normalizeDisplayText(r.display),
      lat: Number(r.lat),
      lon: Number(r.lon),
      isOutlier: Boolean(r.isOutlier),
      isMinorityDiasporaEnclave: Boolean(r.isMinorityDiasporaEnclave),
    });
    const normRow = {
      id: r.id,
      display: normalizeDisplayText(r.display),
      epoch: r.epoch,
      worldScope: r.worldScope,
      country: normalizeDisplayText(r.country),
      site: normalizeDisplayText(r.site),
      groupId: r.groupId,
      lat: Number(r.lat),
      lon: Number(r.lon),
      n: Number(r.n),
      effectiveN: Number(r.effectiveN ?? r.n),
      dateMeanCe: Math.round(Number(r.dateMeanCe)),
      cal14cMinCe: Math.round(Number(r.cal14cMinCe)),
      cal14cMaxCe: Math.round(Number(r.cal14cMaxCe)),
      isOutlier: q.isOutlier,
      excludeFromKde: Boolean(r.excludeFromKde) || Number(r.n) === 1 || q.isOutlier || q.isDiaspora || q.isCentroid,
      isMinorityDiasporaEnclave: q.isDiaspora,
      primaryDoi: r.primaryDoi,
      dois,
      spdx: r.spdx,
      ySubcladeShares: r.ySubcladeShares ?? null,
      mtSubcladeShares: r.mtSubcladeShares ?? null,
      m26Horizon: r.m26Horizon ?? null,
      m68Subgroup: r.m68Subgroup ?? null,
      coords: r.track === 'track_a' ? [...r.coords] : null,
    };
    w2NetNewInds += Number(r.netNewIndividuals ?? 0);
    if (r.track === 'track_a') {
      if (seenTaIds.has(normRow.id)) throw new RangeError(`Duplicate Wave 2 TA id: ${normRow.id}`);
      seenTaIds.add(normRow.id);
      trackARows.push(normRow);
      w2TaCount++;
    } else if (r.track === 'track_b') {
      w2TbRows.push(normRow);
    } else {
      throw new RangeError(`Unknown Wave 2 track "${r.track}" on ${r.id}`);
    }
  }

  // 5. Deduplicate Track B strictly against the FULL Track A union (v2.8.2 + M64 TA + Wave 2 TA)
  const fullTaECSG = new Set();
  const fullTaESG = new Set();
  for (const r of trackARows) {
    fullTaECSG.add(`${r.epoch}|${r.country.toLowerCase()}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`);
    fullTaESG.add(`${r.epoch}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`);
  }
  const tbA = JSON.parse(readFileSync(path.join(m64StagedDir, 'wave-a', 'track-b-aadr-poseidon-wave-a.json'), 'utf8'));
  const tbB = JSON.parse(readFileSync(path.join(m64StagedDir, 'wave-b', 'track-b-aadr-poseidon-wave-b.json'), 'utf8'));
  const byHash = new Map();
  for (const b0 of [...tbA.burials, ...tbB.burials]) {
    const doi = Object.hasOwn(PREPRINT_DOI_UPGRADES, b0.doi) ? PREPRINT_DOI_UPGRADES[b0.doi] : b0.doi;
    if (PREPRINT_DOI_RE.test(doi)) continue;
    const country = normalizeDisplayText(b0.country);
    const site = normalizeDisplayText(b0.site);
    const gid = String(b0.groupId ?? '');
    const disp = normalizeDisplayText(b0.display ?? '');
    let ex = Boolean(b0.excludeFromKde);
    if (
      DIASPORA_GROUP_RE.test(gid) ||
      M64_HASH_DIASPORA_TEXT_RE.test(`${gid} ${disp}`) ||
      (SINO_MUSLIM_RE.test(gid) && (b0.lon < 101 || b0.lon > 107.5 || b0.lat < 34.8 || b0.lat > 39.5))
    ) {
      ex = true;
    }
    const key = [b0.epoch, b0.worldScope, country, site, gid, ex].join('|');
    const h8 = sha256Hex(Buffer.from(key, 'utf8')).slice(0, 8);
    const cur = byHash.get(h8) ?? { n: 0, offG25: 0 };
    cur.n++;
    if (b0.hasOfficialG25) cur.offG25++;
    byHash.set(h8, cur);
  }

  const trackBRows = [];
  let tbCrossTrackDedupDropped = 0;
  for (const r of m64TbRowsRaw) {
    const info = byHash.get(r.id.slice(-8));
    if (!info) throw new RangeError(`Unmatched M64 Track B bucket hash for ${r.id}`);
    const inFullTa =
      fullTaECSG.has(`${r.epoch}|${r.country.toLowerCase()}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`) ||
      fullTaESG.has(`${r.epoch}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`);
    if (info.offG25 < info.n) {
      if (inFullTa) {
        tbCrossTrackDedupDropped++;
        continue;
      }
      if (seenTbIds.has(r.id)) throw new RangeError(`Duplicate M64 TB id: ${r.id}`);
      seenTbIds.add(r.id);
      trackBRows.push(r);
    }
  }
  for (const normRow of w2TbRows) {
    const inFullTa =
      fullTaECSG.has(`${normRow.epoch}|${normRow.country.toLowerCase()}|${normRow.site.toLowerCase()}|${normRow.groupId.toLowerCase()}`) ||
      fullTaESG.has(`${normRow.epoch}|${normRow.site.toLowerCase()}|${normRow.groupId.toLowerCase()}`);
    if (inFullTa) {
      tbCrossTrackDedupDropped++;
      continue;
    }
    if (seenTbIds.has(normRow.id)) throw new RangeError(`Duplicate Wave 2 TB id: ${normRow.id}`);
    seenTbIds.add(normRow.id);
    trackBRows.push(normRow);
    w2TbCount++;
  }

  // 6. Compile shards/m73/ (.ohge v1) and round-trip verify every single shard
  const m73ShardsRoot = path.join(REPO_ROOT, 'shards', 'm73');
  if (existsSync(m73ShardsRoot)) rmSync(m73ShardsRoot, { recursive: true, force: true });

  const shardEntries = [];
  const decodedDoisTa = new Set();
  const decodedDoisTb = new Set();
  const byEpoch = Object.fromEntries(EPOCH_ORDER.map(e => [e, 0]));
  let maxCoordErr = 0;
  let totalCoordsVerified = 0;
  let maxN1KdeDelta = 0;

  for (const [track, list] of [['track_a', trackARows], ['track_b', trackBRows]]) {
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
        const outPath = path.join(m73ShardsRoot, ...compiled.meta.shardPath.split('/'));
        mkdirSync(path.dirname(outPath), { recursive: true });
        writeFileSync(outPath, compiled.fileBytes);

        // Immediate fail-closed round-trip verification via dist/ohgeDecode.js
        const decoded = ohge.decodeOhgeShard(new Uint8Array(compiled.fileBytes), {
          expectedFileSha256: compiled.meta.sha256File,
        });
        if (decoded.pooledRows.length !== compiled.sortedRows.length) {
          throw new Error(`Row count mismatch on ${compiled.meta.shardPath}`);
        }
        let activeAllW = 0;
        let activeGt1W = 0;
        for (let i = 0; i < decoded.pooledRows.length; i++) {
          const got = decoded.pooledRows[i];
          const exp = compiled.sortedRows[i];
          if (got.id !== exp.id) throw new Error(`ID mismatch at ${compiled.meta.shardPath}[${i}]`);
          if (got.n === 1 && !got.excludeFromKde) throw new Error(`n=1 not excluded on ${got.id}`);
          if (!got.excludeFromKde) {
            activeAllW += got.effectiveN;
            if (got.n > 1) activeGt1W += got.effectiveN;
          }
          for (const d of got.dois) {
            if (!allKnownDois.has(d.toLowerCase())) throw new Error(`Orphan DOI ${d} on ${got.id}`);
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
        const delta = Math.abs(activeAllW - activeGt1W);
        if (delta > maxN1KdeDelta) maxN1KdeDelta = delta;
        byEpoch[epoch] += decoded.pooledRows.length;
        shardEntries.push(compiled.meta);
      }
    }
  }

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
  const totalOhgeBytes = trackASummary.totalOhgeBytes + trackBSummary.totalOhgeBytes;
  if (totalOhgeBytes > 1_200_000) {
    throw new RangeError(`M73 Phase B totalOhgeBytes ${totalOhgeBytes} exceeds 1,200,000 B cap`);
  }

  const combinedDois = new Set([...decodedDoisTa, ...decodedDoisTb]);
  const totalUniqueIndividuals = trackASummary.totalIndividuals + trackBSummary.totalIndividuals;
  const manifestObj = {
    schemaVersion: 'ohge-v1-m73-manifest-2.9.0',
    version: '2.9.0',
    deliveryTier: 'phase_b_unified_pooled',
    totalShards: shardEntries.length,
    totalUniqueCohorts: trackASummary.totalRows + trackBSummary.totalRows,
    totalUniqueIndividuals,
    totalOhgeBytes,
    combinedUniqueDois: combinedDois.size,
    byEpoch,
    trackA: trackASummary,
    trackB: trackBSummary,
    shards: shardEntries,
  };

  writeFileSync(path.join(REPO_ROOT, 'src', 'm73Manifest.ts'), emitM73ManifestTs(manifestObj), 'utf8');

  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        m64CitationsCount: sortedM64CitRows.length,
        m64NetNewDoiCount: netNewDoiCount,
        v28PreprintSkipped,
        tbCrossTrackDedupDropped,
        w2TaCount,
        w2TbCount,
        w2NetNewInds,
        totalShards: manifestObj.totalShards,
        totalUniqueCohorts: manifestObj.totalUniqueCohorts,
        totalUniqueIndividuals: manifestObj.totalUniqueIndividuals,
        totalOhgeBytes: manifestObj.totalOhgeBytes,
        byEpoch,
        trackA: trackASummary,
        trackB: trackBSummary,
        totalCoordsVerified,
        maxCoordErr: Number(maxCoordErr.toExponential(3)),
        maxN1KdeDelta: Number(maxN1KdeDelta.toFixed(6)),
      },
      null,
      2,
    ),
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
