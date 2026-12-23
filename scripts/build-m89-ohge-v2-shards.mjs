#!/usr/bin/env node
/**
 * Deterministic offline `.ohge v2` columnar shard compiler for M89 Wave 3C (`v3.5.0`).
 *
 * Compiles verified Q-01..Q-16 quarantined Wave 3C individual-level & stratum-granular cohorts:
 *  - Track A (official calibrated 25D cohorts across all 49 epoch x scope shards)
 *  - Track B (deduplicated metadata-only open cohorts, `coords: null`, zero fabricated vectors)
 *  = `shared-dict.ohge` + `.ohge v2` shards (`<= 1,850,000 B` total payload,
 *    exact 25D quantization RMSE `<= 0.00015`, `0.000000` `n < 3` & outlier KDE delta,
 *    zero raw ISOGG Y-DNA keys, zero `Other >= 0.99`, zero modern single-clade spikes,
 *    zero doubled country prefixes, zero preprints, zero orphan DOIs).
 *
 * Emits:
 *  - `shards/m89/shared-dict.ohge`
 *  - `shards/m89/track-a-g25-pooled/<epoch>/<scope>.ohge`
 *  - `shards/m89/track-b-open-pooled/<epoch>/<scope>.ohge`
 *  - `src/m89Citations.ts` (canonical lowercase-deduped peer-reviewed DOIs, strictly lazy)
 *  - `src/m89Manifest.ts` (strictly lazy manifest + SHA-256 SRI integrity table)
 *
 * Usage:
 *   node scripts/build-m89-ohge-v2-shards.mjs --input-dir <staged_wave3c_dir> --implicit-row-ids
 *   node scripts/build-m89-ohge-v2-shards.mjs --from-existing-shards --implicit-row-ids
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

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
const CANONICAL_EPOCH_BOUNDS = Object.freeze({
  prehistoric: [-100000, -3001],
  copper_bronze: [-3000, -801],
  iron_age: [-800, 249],
  migration: [250, 849],
  medieval: [850, 1499],
  early_modern: [1500, 1850],
  modern: [1851, 2026],
});

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const EMBARGOED_DOIS = new Set(['10.1038/s41586-026-10358-1']);
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const HAPLO_PH_RE =
  /^(?:n\/?a(?:\s*\(.*\))?|na|none|other|unknown|female|male|not\s+determined|not\s+enough\s+data|no[_\s-]*data|low\.?cov|\.\.+|-+|\?+)$|\.\.$|\?$/i;
const MAX_TOTAL_BYTES = 1_850_000;
const MAX_RMSE = 0.00015;

const TRUNCATED_COUNTRY_MAP = Object.freeze({
  Aus: 'Austria',
  Bul: 'Bulgaria',
  Cha: 'United Kingdom',
  Cro: 'Croatia',
  Cze: 'Czechia',
  Den: 'Denmark',
  Eng: 'United Kingdom',
  Est: 'Estonia',
  Far: 'Faroe Islands',
  Fra: 'France',
  Ger: 'Germany',
  Hun: 'Hungary',
  Ice: 'Iceland',
  Ire: 'Ireland',
  Isl: 'United Kingdom',
  Ita: 'Italy',
  Lat: 'Latvia',
  Lux: 'Luxembourg',
  Mac: 'North Macedonia',
  Net: 'Netherlands',
  Nor: 'Norway',
  Pol: 'Poland',
  Por: 'Portugal',
  Rom: 'Romania',
  Rus: 'Russia',
  Sco: 'United Kingdom',
  Ser: 'Serbia',
  Spa: 'Spain',
  Swe: 'Sweden',
  Tur: 'Turkey',
  Ukr: 'Ukraine',
  Wal: 'United Kingdom',
});

// H21-A-06: normalize spelling typos and separator-duplicate country names
const COUNTRY_NORMALIZATION_MAP = Object.freeze({
  Kyrgyzystan: 'Kyrgyzstan',
  Lakshwadeep: 'Lakshadweep',
  'Chattisgarh/ Madhya Pradesh': 'Chhattisgarh / Madhya Pradesh',
  Chattishgarh: 'Chhattisgarh',
  Maharastra: 'Maharashtra',
  SouthAfrica: 'South Africa',
  SierraLeone: 'Sierra Leone',
  Madhya_Pradesh: 'Madhya Pradesh',
  Jammu_and_Kashmir: 'Jammu and Kashmir',
  'Jammu & Kashmir': 'Jammu and Kashmir',
  'Bosnia & Herzegovina': 'Bosnia and Herzegovina',
  'Bosnia-Herzegovina': 'Bosnia and Herzegovina',
  'St.Lucia': 'Saint Lucia',
  Faroes: 'Faroe Islands',
  UAE: 'United Arab Emirates',
});

// H21-A-04 & CODE-V350-R2..R7: broadened sample-ID token regex across standard archaeogenetic lab prefixes (incl. CGG_2_xxxxxx, HGDP, & AADR extract/library S-IDs)
const SAMPLE_ID_TOKEN_RE =
  /(?<![A-Za-z0-9])(i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|ktl\d{3}|maj\d{3}|ma\d{4}|als\d{3}|flr\d{3}|aln\d{3}|da\d{3}|sz\d{2,3}|cl\d{2,3}|cgg_\d_\d{5,6}|cgg\d{5,6}|hgdp\d{5}|can\d{3}|poz\d{2,4}|mk\d{3,4}|a22\d{3}|rmpr\d{2,4}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})(?![A-Za-z0-9])/gi;
const AADR_LIB_SID_RE =
  /(?<![A-Za-z0-9])(s\d{4,6})(?=_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)|(?:\.[a-z]+)?(?:_p\d{1,5}B?CE)?(?:_t2)?(?:_|$))/gi;
const COUNTRY_SCOPED_LAB_RE = /(?<![A-Za-z0-9])(r\d{4,5}|bon\d{3})(?![A-Za-z0-9])/gi;

// CODE-V350-R2-01: full PhyloTree Build 17 mtDNA allowlist (includes L0-L6, I, O, HV, JT, CZ, +, -, @, *, ')
const VALID_MT_CLADE_RE =
  /^(?:L[0-6](?:[a-z0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|(?:HV|JT|CZ|pre-?HV|pre-?JT)(?:[0-9+\-*@'(_][0-9a-zA-Z'()+.\-_*@\/]{0,24})?|[A-KM-Z](?:[0-9+\-*@'(][0-9a-zA-Z'()+.\-_*@\/]{0,25})?)$/;
const BANNED_MT_TOKEN_RE =
  /^(?:rCRS|Hindet|H-?indet|indet|undetermined|unknown|other|na|n\/a|none|female|male|low|fail|pass)$/i;

const DOI_SLUG_IN_META_RE = /\bs(?:415\d\d|41467|13059)-\d{3}-\d+/i;
const LITERAL_DUP_GROUP_RE = /(?:possible_.*_duplicate|duplicatetowgs)/i;
const GRE_ALLOWED_COUNTRIES = new Set(['Greece', 'Greenland', 'United Kingdom']);
const SLO_ALLOWED_COUNTRIES = new Set(['Slovakia', 'Slovenia']);

const NON_SAMPLE_SUFFIX_RE =
  /^(?:\d{2,5}(?:bp|bce|ce|ad|bc)|[pstov]\d{1,2}|(?:e|m|l)?(?:ba|ia|n|ca|ma|ha)|mlba|ppn[ab]?|whg|ehg|chg|shg|ane|lsa|hg|up|sg|ag|dg|ho|tw|o\d{1,2}|w5|mnt|wga|sdg)$/i;

function normSite(site) {
  return String(site).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function normSiteBase(site) {
  return normSite(site).split(/[(\[,]/)[0].replace(/[^a-z0-9]+/g, ' ').trim();
}

function canonicalizeCggToken(tok) {
  const m = /^cgg_\d_(\d{5,6})$/i.exec(tok);
  return m ? `cgg${m[1]}` : tok.toLowerCase();
}

function stripLibAndProcSuffixes(groupId) {
  // CODE-V350-R6-02 & R7-02/03: normalize explicit twin-extract / _mer merges & .SG_s19_<id>_[12]_sg BEFORE stripping _t2
  // so kinship tags like "to_pcw061_t2_pcw062" never become adjacent and genuine sub-indices (pg2012_699, uc12_12, unta58_149) are untouched.
  let s = String(groupId)
    .replace(/\.(?:ag|sg|dg|sdg|ho|wga)(?=_|$)/gi, '')
    .replace(/(^|_)(?:s19_)?(0ls\d{2}|viii5)_[12](?=_sg|_|$)/gi, '$1$2')
    .replace(/_s_([A-Za-z]{3,12})_(\d)(?=_dg|_|$)/gi, '_$1$2')
    .replace(/(^|_)([A-Za-z]{2,8}\d{2,6})_(?:[A-Za-z]{1,8}\d{2,6}|\d{3})_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi, '$1$2')
    .replace(/(^|_)([A-Za-z]{2,8})(\d{3,6})_(?:\2\d{3,6}|0\d{2})(?=_|$)/gi, (m, pfx, alpha, num, offset, full) => {
      const ctx = full.slice(Math.max(0, offset - 3), offset + pfx.length).toLowerCase();
      if (ctx.endsWith('to_') || ctx === 'to_') return m;
      return `${pfx}${alpha}${num}`;
    });
  let prev;
  do {
    prev = s;
    s = s
      .replace(/_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)/gi, '')
      .replace(/_b\d+e\d+l\d*(?=_|$)/gi, '')
      .replace(/_(?:ss_)?mnt?(?=_|$)/gi, '')
      // CODE-V350-R6-01, R6-05, & R7-02/03: strip MPI-EVA library tags (_a0101.._f0999), multi-library _[a-z]_\d_\d,
      // _10bp?, and post-sample site/period descriptors ONLY directly after a sample ID token
      // so standalone AADR/lab IDs (_i0001.._i0999, _s0xxx, _m0xxx) and population names are NEVER stripped.
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-f]0\d{3}(?:_[abtp])?(?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-z]_\d_\d(?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_10bp?(?=_|$)/gi, '$1$2')
      .replace(
        /(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_(?:brucken|bruecken|antiqui(?:ty)?|gorokho(?:vo)?|suzdal|france|viking|actual)(?=_|$)/gi,
        '$1$2',
      )
      .replace(/_ss_a\d+(?=_|$)/gi, '')
      .replace(/_tf\d+_\d+_[a-z](?=_|$)/gi, '')
      .replace(/_bam_(?:bc?|fixe?d?|sort(?:ed)?)(?=_|$)/gi, '')
      .replace(/_sorted_b(?=_|$)/gi, '')
      .replace(/_minus_sg?(?=_|$)/gi, '')
      .replace(/_b_c(?=_|$)/gi, '')
      .replace(/_(?:new_)?v2(?=_|$)/gi, '')
      .replace(
        /_(?:pmd|mer(?:g(?:ed|e_b|e_s|e)?)?|wnon?(?:udg?|u)?|wn|nonudg|noudg|udg|snpca|snpa|all_dat|publishe(?:d(?:_all)?)?|enhance|t2|w5|sg|wgs|wga|sdg|dg|ag|petrous|v62|mix|new|renamed|sweden|cov?|c\d{4}_[ab]|lp\d+_\d+|ad(?:_\d+)?|bc(?:_\d+)?)(?=_|$)/gi,
        '',
      )
      // CODE-V350-R6-03, R6-05, & R7-03: strip single-letter extract/kin/outlier flags ONLY directly after a sample ID token
      // (deliberately excluding _i so Saag 2025 Ukraine ukr102_i / ukr144_i stay distinct from Neolithic ukr102 / ukr144)
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[kodbca](?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{1,16}\d{3,9}[A-Za-z0-9]{0,6})_[swm](?=_|$)/gi, '$1$2')
      .replace(/_+$/, '');
  } while (s !== prev);
  return s;
}

function stripC14BinOnly(groupId) {
  // CODE-V350-R2-02 & R4-02: strip ONLY _pYYYY(B)CE (1-5 digits incl. _p0CE) and _t2; NEVER strip _s\d+ disjoint mega-cemetery sub-strata
  return String(groupId)
    .replace(/_t2(?=_|$)/gi, '')
    .replace(/_p\d{1,5}B?CE/gi, '')
    .replace(/_+$/, '');
}

function stripC14BinAndSubTags(groupId) {
  let s = stripLibAndProcSuffixes(groupId);
  let prev;
  do {
    prev = s;
    // Only strip 1-2 digit cemetery sub-strata (_s1.._s99), NEVER 4-6 digit AADR sample IDs (_s34940)
    s = stripLibAndProcSuffixes(s.replace(/_s[1-9]\d?$/i, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, ''));
  } while (s !== prev);
  return s;
}

function extractTrailingSampleToken(groupId) {
  const stripped = stripC14BinAndSubTags(groupId).replace(/([A-Za-z0-9])[-.]([A-Za-z0-9])/g, '$1_$2');
  const cggM = /(?:^|_)(cgg_\d_\d{5,6})$/i.exec(stripped);
  if (cggM) return canonicalizeCggToken(cggM[1]);
  // Preserve study-disambiguated compound sample tokens (e.g. ukr087_saag, ukr102_i) without colliding with Neolithic ukr*
  const studyTokM = /(?:^|_)([A-Za-z]{2,8}\d{2,5}_(?:saag|i))$/i.exec(stripped);
  if (studyTokM) return studyTokM[1].toLowerCase();
  // Handle compound hyphenated/underscored burial IDs like XW-M1R18/xw_m1r18, WD-WT1H16/wd_wt1h16, ATP12-1420/atp12_1420, a1455_x1455_2
  const hyphTokM =
    /(?:^|_)([A-Za-z]{2}_[A-Za-z]{1,2}\d[A-Za-z]\d{1,3}|[A-Za-z]{2,6}\d{1,4}_\d{4}|[A-Za-z]\d{3,6}_[A-Za-z]\d{3,6}_\d{1,2})$/i.exec(
      stripped,
    );
  if (hyphTokM) return hyphTokM[1].toLowerCase();
  // Handle replicate _1 suffix on >= 4-char alphanumeric sample IDs (ivls09kt_1 -> ivls09kt, obe3626_1 -> obe3626; never 3-char gd1_1)
  const rep1M = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(stripped);
  if (rep1M && rep1M[1].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1M[1])) return rep1M[1].toLowerCase();
  // Handle underscored sample sub-indices like gaozhaim4_20, xueshant0505_3, dadunzit20_3_b, pg2012_699, uc12_12, jckm1_1
  const usSubM = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6}_\d{1,3}(?:_[A-Za-z])?)$/i.exec(stripped);
  if (usSubM && !NON_SAMPLE_SUFFIX_RE.test(usSubM[1])) return usSubM[1].toLowerCase();
  const idx = stripped.lastIndexOf('_');
  const tail = idx < 0 ? stripped : stripped.slice(idx + 1);
  if (!tail || NON_SAMPLE_SUFFIX_RE.test(tail)) return null;
  if (
    /^[A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,12}$/.test(tail) ||
    /^[A-Za-z]\d{2,9}$/.test(tail) ||
    /^\d{1,4}[A-Za-z]{1,4}\d{1,6}$/.test(tail)
  ) {
    return canonicalizeCggToken(tail);
  }
  return null;
}

function baseGroupWithoutSample(groupId, n) {
  const s = stripC14BinAndSubTags(groupId);
  if (n !== 1) return s.toLowerCase();
  const cgg = /^(.*)_cgg_\d_\d{5,6}$/i.exec(s);
  if (cgg) return cgg[1].toLowerCase();
  const rep1 = /^(.*)_([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
  if (rep1 && rep1[2].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1[2])) return rep1[1].toLowerCase();
  const tok = extractTrailingSampleToken(groupId);
  if (!tok) return s.toLowerCase();
  const cut = s.length - tok.length - 1;
  return cut > 0 ? s.slice(0, cut).toLowerCase() : s.toLowerCase();
}

// H21-A-01: Unicode-letter boundaries so non-ASCII Croatian "Perušić" never matches "Peru"
const AMERICAS_COUNTRY_SIGN_FLIP_RE =
  /(?<![A-Za-z\u00C0-\u024F])(?:Cuba|Mexico|Mexican|Peru|Peruvian|Brazil|Argentina|Chile|Colombia|Ecuador|Bolivia|Guatemala|Belize|Panama|Puerto\s*Rico|Dominican|Haiti|Jamaica|Bahamas|Caribbean|Maya|Aztec|Inca|Taino|Ciboney)(?![A-Za-z\u00C0-\u024F])/i;
const AMERICAS_SITE_SIGN_FLIP_RE = /Cueva\s+de\s+los\s+Esqueletos/i;
const SOUTH_ASIA_IN_MENA_RE =
  /^(?:India\b(?!\s*\/\s*Iran)|Gujarat\b|Karnataka\b|Maharashtra\b|Chhattisgarh\b|Punjab\b|Rajasthan\b|Jammu\s+and\s+Kashmir\b|Kashmir\b|Lakshadweep\b|Pakistan\s*\(|Pakistan\s*\/\s*India\b|West\s+Punjab\b)/i;
const AFRICA_IN_MENA_RE =
  /\b(?:West\s+Africa|Gambia|Senegal|Nigeria|Eritrea|Guinea\s*\/\s*Mali|Mali\s*\/\s*Senegal|Chad\s*\/\s*Niger|Chad\s*\/\s*Sudan|Sudan\s*\/\s*Chad|northern\s+Sudan)\b/i;
const MENA_IN_EUROPE_RE =
  /^(?:Turkey|southeastern\s+Turkey|North\s+Lebanon|Iraq\b|Syria\b|Kurdistan\b|Northern\s+Armenia|Armenia\b|Nagorno-Karabakh\b|Azerbaijan\b|(?:western\s+)?Georgia\b)/i;
const EAST_ASIA_IN_MENA_RE = /^Kyrgyzstan\b/i;
const SEA_MISROUTED_RE = /^(?:Myanmar|Thailand|Laos|Cambodia|Vietnam)\b/i;

// H21-A-02: cross-wired prehistoric Track A labels from short sample-ID collisions
const PREHISTORIC_CROSS_WIRE_RE =
  /England_Saxon|Scotland_Pict|Sarmatian|Saltiv_Bulgars|EarlyMedieval|Angara_Medieval/i;

function stripControlChars(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) out += s[i];
  }
  return out;
}

function unescapeHtmlEntities(s) {
  return String(s)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function epochForYear(yr) {
  for (const ep of EPOCH_ORDER) {
    const [lo, hi] = CANONICAL_EPOCH_BOUNDS[ep];
    if (yr >= lo && yr <= hi) return ep;
  }
  return yr < -3000 ? 'prehistoric' : 'modern';
}

const GLOBAL_ACCESSION_RE =
  /^(?:i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|cgg\d{5,6}|hgdp\d{5}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})$/i;

function extractSampleIdTokens(row) {
  const cleanGid = stripLibAndProcSuffixes(row.groupId);
  const txt = `${row.id} ${row.groupId} ${cleanGid} ${row.display} ${row.site}`;
  const out = new Set();
  SAMPLE_ID_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = SAMPLE_ID_TOKEN_RE.exec(txt)) !== null) {
    out.add(canonicalizeCggToken(m[1]));
  }
  // CODE-V350-R7-03: emit second VK ID from truncated merged labels (e.g. vk347_v348_mer -> vk348)
  const vkMerRe = /(?:^|_)vk\d{1,4}_v(\d{1,4})_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi;
  while ((m = vkMerRe.exec(row.groupId)) !== null) {
    out.add(`vk${m[1]}`);
  }
  // CODE-V350-R2-05: capture AADR library-tagged S-IDs (e.g., s12896_e1_l2.._l9)
  AADR_LIB_SID_RE.lastIndex = 0;
  while ((m = AADR_LIB_SID_RE.exec(`${row.groupId} ${row.display}`)) !== null) {
    out.add(m[1].toLowerCase());
  }
  // Country-scoped lab IDs (e.g., Italy r1014, France r11553, Turkey bon002) on n===1 rows
  if (Number(row.n) === 1 && row.country) {
    const cLow = String(row.country).trim().toLowerCase();
    COUNTRY_SCOPED_LAB_RE.lastIndex = 0;
    while ((m = COUNTRY_SCOPED_LAB_RE.exec(`${cleanGid} ${row.display}`)) !== null) {
      out.add(`${cLow}:${m[1].toLowerCase()}`);
    }
    // CODE-V350-R7-03: emit pre-AADR lab token in compound "<tok>_iXXXX" IDs (e.g. bir010_i3773_m -> bir010 + i3773)
    const preAadrRe = /(?:^|_)([A-Za-z]{2,6}\d{2,5})_i\d{4,6}(?=_|$)/gi;
    while ((m = preAadrRe.exec(cleanGid)) !== null) {
      if (!NON_SAMPLE_SUFFIX_RE.test(m[1])) out.add(`${cLow}:${m[1].toLowerCase()}`);
    }
    // CODE-V350-R6-02 & R7-05: emit both extract tokens of explicit twin-extract merges (e.g. adn009_adn010),
    // with exact tokStart offset so "to_pcw061_pcw062" kinship tags are never collapsed.
    const twinRe = /(?:^|_)([A-Za-z]{2,8})(\d{3,6})_(\1\d{3,6})(?=_|$)/gi;
    while ((m = twinRe.exec(row.groupId)) !== null) {
      const tokStart = m.index + (m[0].startsWith('_') ? 1 : 0);
      const prefixBefore = tokStart >= 3 ? row.groupId.slice(tokStart - 3, tokStart).toLowerCase() : '';
      if (prefixBefore === 'to_') continue;
      out.add(`${cLow}:${(m[1] + m[2]).toLowerCase()}`);
      out.add(`${cLow}:${m[3].toLowerCase()}`);
    }
  }
  return out;
}

function normalizeCountryAndScope(rawCountry, rawSite, rawScope, lat, lon) {
  const origCountry = stripControlChars(String(rawCountry)).trim();
  let country = origCountry;
  let site = stripControlChars(String(rawSite)).trim();
  let expandedFrom = null;

  if (country === 'Gre') {
    expandedFrom = 'Gre';
    country = lat >= 49 && lon <= 3 ? 'United Kingdom' : lon < -10 ? 'Greenland' : 'Greece';
    if (site === 'Gre') site = country;
  } else if (country === 'Slo') {
    expandedFrom = 'Slo';
    country = lat >= 47.0 ? 'Slovakia' : 'Slovenia';
    if (site === 'Slo') site = country;
  } else if (Object.hasOwn(TRUNCATED_COUNTRY_MAP, country)) {
    expandedFrom = country;
    const expanded = TRUNCATED_COUNTRY_MAP[country];
    if (site === country) site = expanded;
    country = expanded;
  }

  if (Object.hasOwn(COUNTRY_NORMALIZATION_MAP, country)) {
    const normC = COUNTRY_NORMALIZATION_MAP[country];
    if (site === country) site = normC;
    country = normC;
  }

  // CODE-V350-R2-06: expand 3-char truncated site codes even when rawCountry was already expanded
  if (
    site.length === 3 &&
    ((site === 'Gre' && GRE_ALLOWED_COUNTRIES.has(country)) ||
      (site === 'Slo' && SLO_ALLOWED_COUNTRIES.has(country)) ||
      (Object.hasOwn(TRUNCATED_COUNTRY_MAP, site) &&
        (TRUNCATED_COUNTRY_MAP[site] === country || country.startsWith(site))))
  ) {
    site = country;
  }

  let outLon = lon;
  let worldScope = rawScope;
  if (country === 'Croatia' && outLon < 0) {
    outLon = -outLon;
    worldScope = 'europe';
  } else if (country === 'Iceland' && outLon > 0) {
    outLon = -outLon;
    worldScope = 'europe';
  } else if (
    outLon > 0 &&
    (AMERICAS_COUNTRY_SIGN_FLIP_RE.test(country) || AMERICAS_SITE_SIGN_FLIP_RE.test(site))
  ) {
    outLon = -outLon;
    worldScope = 'americas';
  } else if (worldScope === 'mena' && SOUTH_ASIA_IN_MENA_RE.test(country)) {
    worldScope = 'south_asia';
  } else if (worldScope === 'mena' && lat <= 22.5 && AFRICA_IN_MENA_RE.test(country)) {
    worldScope = 'sub_saharan_africa';
  } else if (worldScope === 'mena' && EAST_ASIA_IN_MENA_RE.test(country)) {
    worldScope = 'east_asia';
  } else if (worldScope === 'europe' && MENA_IN_EUROPE_RE.test(country)) {
    worldScope = 'mena';
  } else if (worldScope === 'mena' && /^Portugal\b/i.test(country)) {
    worldScope = 'europe';
  } else if ((worldScope === 'south_asia' || worldScope === 'east_asia') && SEA_MISROUTED_RE.test(country)) {
    worldScope = 'southeast_asia';
  }

  return { country, site, worldScope, lon: outLon, origCountry, expandedFrom };
}

function normalizeMtCladeKey(rawKey) {
  let s = String(rawKey).trim();
  if (!s) return '';
  // Take primary call before colon on compound calls like "H11a4:H11a"
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) s = s.slice(0, colonIdx).trim();
  s = s.replace(/[\u2018\u2019\u2032]/g, "'").replace(/\.+$/, '').replace(/[~?]+$/, '').trim();
  if (/^[a-km-z](?:$|[0-9+\-*@'(])/.test(s)) s = s[0].toUpperCase() + s.slice(1);
  else if (/^l[0-6]/.test(s)) s = 'L' + s.slice(1);
  else if (/^(?:hv|jt|cz)(?:$|[0-9+\-*@'(_])/.test(s)) s = s.slice(0, 2).toUpperCase() + s.slice(2);
  return s;
}

function cleanShareMap(rawShares) {
  if (!rawShares || typeof rawShares !== 'object') return undefined;
  const acc = new Map();
  let total = 0;
  for (const [k, v] of Object.entries(rawShares)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    const cleaned = normalizeMtCladeKey(k);
    if (!cleaned || HAPLO_PH_RE.test(cleaned) || BANNED_MT_TOKEN_RE.test(cleaned)) continue;
    if (/^[0-9.+\-]/.test(cleaned) || /\dE[-+]\d/i.test(cleaned) || !VALID_MT_CLADE_RE.test(cleaned)) continue;
    acc.set(cleaned, (acc.get(cleaned) ?? 0) + v);
    total += v;
  }
  if (acc.size === 0 || total <= 0) return undefined;
  const out = {};
  for (const [k, v] of [...acc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const norm = Math.round((v / total) * 10_000) / 10_000;
    if (norm > 0) out[k] = norm;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseArgs(argv) {
  let inputDir = process.env.M89_WAVE3B_STAGED_DIR ?? process.env.M89_WAVE3A_STAGED_DIR ?? '';
  let implicitRowIds = false;
  let fromExistingShards = false;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--input-dir' && i + 1 < argv.length) {
      inputDir = argv[++i];
    } else if (argv[i] === '--implicit-row-ids') {
      implicitRowIds = true;
    } else if (argv[i] === '--from-existing-shards') {
      fromExistingShards = true;
    }
  }
  if (!fromExistingShards && !inputDir) {
    throw new Error(
      'Missing --input-dir <staged_wave3b_dir> (or --from-existing-shards / M89_WAVE3B_STAGED_DIR env var)',
    );
  }
  return { inputDir: inputDir ? path.resolve(inputDir) : '', implicitRowIds, fromExistingShards };
}

function align4KiB(bytes, factor = 1.25) {
  return Math.ceil((bytes * factor) / 4096) * 4096;
}

function compressL9(buf) {
  return new Uint8Array(deflateRawSync(buf, { level: 9 }));
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function normalizeRow(raw, expectedTrack, citLowerSet, yNorm) {
  if (raw.track !== expectedTrack) {
    throw new RangeError(`Track mismatch on ${raw.id}: got ${raw.track}, expected ${expectedTrack}`);
  }
  if (!EPOCH_ORDER.includes(raw.epoch) || !SCOPE_ORDER.includes(raw.worldScope)) {
    throw new RangeError(`Invalid epoch/scope on ${raw.id}: ${raw.epoch}/${raw.worldScope}`);
  }
  if (/^GenomeAsia_/i.test(raw.groupId)) {
    throw new RangeError(`Forbidden GenomeAsia centroid row on ${raw.id}`);
  }
  if (raw.country === 'Israel' && /Gerizim|Samaritan|Druze/i.test(`${raw.site} ${raw.groupId} ${raw.display}`)) {
    throw new RangeError(`M60 Levantine flattening violation on ${raw.id}`);
  }

  let groupId = stripControlChars(String(raw.groupId)).trim();
  let display = stripControlChars(String(raw.display)).trim();
  const idStr = stripControlChars(String(raw.id)).trim();

  // H21-A-02: drop cross-wired prehistoric Track A cohorts carrying medieval/Iron-Age 25D G25 vectors
  if (expectedTrack === 'track_a' && raw.epoch === 'prehistoric' && PREHISTORIC_CROSS_WIRE_RE.test(`${groupId} ${display}`)) {
    return null;
  }
  // CODE-V350-R2-04: drop rows with raw DOI/journal slugs in site or groupId (e.g., date-shifted Cassidy2020_s41586-020-237_*)
  if (DOI_SLUG_IN_META_RE.test(`${raw.site} ${groupId} ${display}`)) {
    return null;
  }
  // CODE-V350-R7-01: drop AADR-flagged literal biological/WGS duplicate rows (Possible_*_Duplicate, duplicateToWGS)
  if (LITERAL_DUP_GROUP_RE.test(groupId)) {
    return null;
  }
  // CODE-V350-R2-04: drop anachronistically dated iron_age (>400 CE) or middle_bronze_ag (>-800 CE) duplicates
  if (/_iron_age_/i.test(groupId) && Number(raw.dateMeanCe) > 400) {
    return null;
  }
  if (/_middle_bronze_ag/i.test(groupId) && Number(raw.dateMeanCe) > -800) {
    return null;
  }

  const primaryDoi = String(raw.primaryDoi).trim().toLowerCase();
  const dois = [...new Set([primaryDoi, ...(raw.dois ?? []).map(d => String(d).trim().toLowerCase())])];
  for (const d of dois) {
    if (!VALID_DOI_RE.test(d) || PREPRINT_DOI_RE.test(d) || EMBARGOED_DOIS.has(d)) {
      throw new RangeError(`Invalid/preprint/embargoed DOI "${d}" on ${raw.id}`);
    }
    if (!citLowerSet.has(d)) {
      throw new RangeError(`Orphan DOI "${d}" not present in citations table on ${raw.id}`);
    }
  }
  const n = Number(raw.n);
  const effectiveN = Number(raw.effectiveN);
  const isOutlier = Boolean(raw.isOutlier);
  const isDiaspora = Boolean(raw.isMinorityDiasporaEnclave);
  const excludeFromKde = Boolean(raw.excludeFromKde);
  if ((n < 3 || effectiveN < 3.0 || isOutlier || isDiaspora) && !excludeFromKde) {
    throw new RangeError(`Row ${raw.id} (n=${n}, eff=${effectiveN}, out=${isOutlier}, diasp=${isDiaspora}) must be excludeFromKde=true`);
  }
  const coords = expectedTrack === 'track_a' ? raw.coords : null;
  if (expectedTrack === 'track_a') {
    if (!Array.isArray(coords) || coords.length !== 25) {
      throw new RangeError(`Track A row ${raw.id} missing 25D coords`);
    }
  } else if (raw.coords !== null) {
    throw new RangeError(`Track B row ${raw.id} must have coords: null (zero fabricated G25)`);
  }

  const mtSubcladeShares = cleanShareMap(raw.mtSubcladeShares);

  const lat = Number(raw.lat);
  const rawLon = Number(raw.lon);
  const normGeo = normalizeCountryAndScope(raw.country, raw.site, raw.worldScope, lat, rawLon);
  let site = normGeo.site;

  // H21-A-05: fix systematic historical/BP/CE date corruption & 22,354-yr C14 span
  let epoch = raw.epoch;
  let dm = Math.round(raw.dateMeanCe);
  let dmn = Math.round(raw.cal14cMinCe);
  let dmx = Math.round(raw.cal14cMaxCe);
  const labelTxt = `${groupId} ${display}`;

  if (/Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire/i.test(labelTxt) && dm < 800) {
    dm = 1450; dmn = 1350; dmx = 1550; epoch = 'medieval';
  } else if (/Battle_of_Mursa_260_CE/i.test(labelTxt) && dm < 0) {
    dm = 260; dmn = 250; dmx = 270; epoch = 'migration';
  } else if (/Roman_Empire[-_]Late_Antiquity|Late_Antiquity/i.test(labelTxt) && dm < 0) {
    dm = 325; dmn = 250; dmx = 450; epoch = 'migration';
  } else {
    const bpRange = /(?<![A-Za-z0-9])(\d{3,5})[-_](\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.test(labelTxt);
    const explicitP = /_p\d{2,4}B?CE/i.test(labelTxt);
    if (!bpRange && !explicitP) {
      const bp = /(?<![A-Za-z0-9])(\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(labelTxt);
      if (bp && Number(bp[1]) <= 6000) {
        const exp = 1950 - Number(bp[1]);
        if (Math.abs(dm - exp) > 800) {
          dm = exp;
          dmn = dm - 100;
          dmx = dm + 100;
          epoch = epochForYear(dm);
        }
      }
    }
  }
  // Clean misleading site-series date tokens when an explicit _pYYYY(B)CE C14 date overrides them
  if (/Alai_Nura_300CE_p\d+BCE/i.test(groupId)) {
    groupId = groupId.replace(/Alai_Nura_300CE_/i, 'Alai_Nura_');
    display = display.replace(/Alai_Nura_300CE_/gi, 'Alai_Nura_').replace(/Alai_Nura_300CE\b/gi, 'Alai_Nura');
    if (site === 'Alai_Nura_300CE') site = 'Alai_Nura';
  }
  if (/USA_1600BP_p\d+B?CE/i.test(groupId)) {
    groupId = groupId.replace(/USA_1600BP_/i, 'USA_SanNicolas_');
    display = display.replace(/USA_1600BP_/gi, 'USA_SanNicolas_');
  }
  // Fix extra-digit C14 span typo on Zongri (-24562 -> -2456) and cap non-prehistoric C14 spans <= 5000 yr
  if (dmn === -24562 && dm === -2372) {
    dmn = -2456;
  }
  if (epoch !== 'prehistoric' && dmx - dmn > 5000) {
    dmn = Math.max(dmn, dm - 1000);
    dmx = Math.min(dmx, dm + 1000);
  }
  // Ensure C14 bracket stays consistent with dm and non-opposite-sign H6-A-04 rule
  if (dmn > dm) dmn = dm;
  if (dmx < dm) dmx = dm;
  if ((dm > 0 && dmn < 0 && dmx < 0) || (dm < 0 && dmn > 0 && dmx > 0)) {
    dmn = dm; dmx = dm;
  }
  const bounds = CANONICAL_EPOCH_BOUNDS[epoch];
  if (dm < bounds[0] || dm > bounds[1]) {
    throw new RangeError(`C14 dateMeanCe=${dm} outside ${epoch} bounds [${bounds[0]}, ${bounds[1]}] on ${idStr}`);
  }

  let finalExcludeFromKde = excludeFromKde;
  if (/^(?:ND|NA|N\/A|NONE|UNKNOWN)$/i.test(groupId)) {
    groupId = `${normGeo.country.replace(/\s+/g, '_')}_${epoch}_${site.replace(/\s+/g, '_')}_Unassigned`;
    display = `${normGeo.country} ${site} Unassigned${n > 1 ? ` (n=${n})` : ''}`;
    finalExcludeFromKde = true;
  }

  // H21-A-04: reconcile embedded _(n=K) / (n=K) tags so display (n=K) NEVER contradicts row.n
  if (/\(n=(\d+)\)/.test(groupId) || /\(n=(\d+)\)/.test(display)) {
    const mDisp = /\(n=(\d+)\)/.exec(display);
    if (mDisp && Number(mDisp[1]) !== n) {
      groupId = groupId.replace(/_*\(n=\d+\)/g, '').replace(/_+$/, '');
      display = display.replace(/(?:_|\s)*\(n=\d+\)/g, '').trim();
      if (n > 1) display = `${display} (n=${n})`;
    }
  }

  // H21-A-03 & H21-A-06: expand truncated 3-char country prefixes and normalized country names in display
  if (normGeo.origCountry !== normGeo.country) {
    const doubledPrefix = `${normGeo.origCountry} ${normGeo.origCountry} `;
    const singlePrefix = `${normGeo.origCountry} `;
    if (display.startsWith(doubledPrefix)) {
      display = `${normGeo.country} ${site} ${display.slice(doubledPrefix.length)}`;
    } else if (display.startsWith(singlePrefix)) {
      display = `${normGeo.country} ${display.slice(singlePrefix.length)}`;
    }
  }
  const truncLead = /^(Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)\s+/.exec(display);
  if (truncLead) {
    const code = truncLead[1];
    const allowedCode =
      code === 'Gre'
        ? GRE_ALLOWED_COUNTRIES.has(normGeo.country)
        : code === 'Slo'
          ? SLO_ALLOWED_COUNTRIES.has(normGeo.country)
          : normGeo.country.startsWith(code) ||
            normGeo.expandedFrom === code ||
            TRUNCATED_COUNTRY_MAP[code] === normGeo.country;
    if (allowedCode) {
      const dbl = `${code} ${code} `;
      if (display.startsWith(dbl)) {
        display = `${normGeo.country} ${site} ${display.slice(dbl.length)}`;
      } else {
        display = `${normGeo.country} ${display.slice(truncLead[0].length)}`;
      }
    }
  }
  // CODE-V350-R2-06: remove leftover 3-char country abbreviation site token right after expanded country ("Austria Aus NE" -> "Austria NE")
  const postCtryTrunc = new RegExp(
    `^(${normGeo.country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\s+(Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)\\s+`,
  ).exec(display);
  if (postCtryTrunc) {
    const sc2 = postCtryTrunc[2];
    const okSc2 =
      sc2 === 'Gre'
        ? GRE_ALLOWED_COUNTRIES.has(normGeo.country)
        : sc2 === 'Slo'
          ? SLO_ALLOWED_COUNTRIES.has(normGeo.country)
          : normGeo.country.startsWith(sc2) || TRUNCATED_COUNTRY_MAP[sc2] === normGeo.country;
    if (okSc2) {
      display = `${postCtryTrunc[1]} ${display.slice(postCtryTrunc[0].length)}`;
    }
  }

  // m95-5: strip doubled leading country prefixes ("France France Basque (n=10)" -> "France Basque (n=10)")
  display = yNorm.dedupeLeadingCountryPrefix(display, normGeo.country);

  // m95-5: canonical ISOGG-to-SNP Y-DNA normalization + clear incomplete modern n>=5 single-clade 100% spikes
  const ySubcladeShares = yNorm.normalizeYSubcladeShares(raw.ySubcladeShares, {
    worldScope: normGeo.worldScope,
    epoch,
    n,
    clearModernSingleCladeSpike: true,
  });

  return {
    id: idStr,
    display,
    epoch,
    worldScope: normGeo.worldScope,
    country: normGeo.country,
    site,
    groupId,
    lat,
    lon: normGeo.lon,
    n,
    effectiveN,
    dateMeanCe: dm,
    cal14cMinCe: dmn,
    cal14cMaxCe: dmx,
    isOutlier,
    excludeFromKde: finalExcludeFromKde,
    isMinorityDiasporaEnclave: isDiaspora,
    primaryDoi,
    dois,
    spdx: raw.spdx,
    ...(ySubcladeShares ? { ySubcladeShares } : {}),
    ...(mtSubcladeShares ? { mtSubcladeShares } : {}),
    m26Horizon: raw.m26Horizon ? stripControlChars(String(raw.m26Horizon)) : null,
    m68Subgroup: raw.m68Subgroup ? stripControlChars(String(raw.m68Subgroup)) : null,
    coords,
  };
}

function emitM89CitationsTs(citRows) {
  const buf = Buffer.from(JSON.stringify(citRows), 'utf8');
  const cap = align4KiB(buf.length, 1.25);
  const b64 = deflateRawSync(buf, { level: 9 }).toString('base64');
  return [
    "import type { CitationRecord } from './types.js';",
    "import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';",
    '',
    '/** Tight 4 KiB-aligned fail-closed output ceiling guarding M89 Wave 3C citations raw-DEFLATE decoding. */',
    `export const M89_CITATIONS_MAX_INFLATED_BYTES = ${cap} as const;`,
    '',
    '/** Total canonical lowercase-deduped peer-reviewed primary DOIs across M89 Wave 3C `.ohge v2` shards. */',
    `export const M89_CITATION_COUNT = ${citRows.length} as const;`,
    '',
    'type CompactM89CitRow = readonly [doi: string, authors: string, year: number, title: string, journal: string];',
    '',
    `const M89_CITATIONS_Z64 = '${b64}';`,
    '',
    "const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);",
    '',
    '/** Decode a raw-DEFLATE Base64 M89 Wave 3C primary DOI registry under a strict fail-closed byte cap. */',
    'export function decodeM89CitationsPayload(',
    '  payloadZ64: string,',
    '  maxOutputBytes: number = M89_CITATIONS_MAX_INFLATED_BYTES,',
    '): Readonly<Record<string, CitationRecord>> {',
    '  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 0 || maxOutputBytes > M89_CITATIONS_MAX_INFLATED_BYTES) {',
    '    throw new RangeError(`Invalid M89 citations maxOutputBytes ${String(maxOutputBytes)}`);',
    '  }',
    '  const parsed: unknown = JSON.parse(decodeUtf8Bytes(inflateRawBase64(payloadZ64, maxOutputBytes)));',
    "  if (!Array.isArray(parsed)) throw new RangeError('Invalid M89 citations JSON payload');",
    '  const out = Object.create(null) as Record<string, CitationRecord>;',
    '  for (let i = 0; i < parsed.length; i++) {',
    '    const raw: unknown = parsed[i];',
    '    if (!Array.isArray(raw) || raw.length !== 5) throw new RangeError(`Malformed M89 citation row ${i}`);',
    '    const r = raw as unknown as CompactM89CitRow;',
    '    const doi = r[0];',
    "    if (typeof doi !== 'string' || doi.length === 0 || FORBIDDEN_KEYS.has(doi)) {",
    '      throw new RangeError(`Invalid M89 citation DOI at index ${i}`);',
    '    }',
    '    if (',
    "      typeof r[1] !== 'string' || r[1].length === 0 ||",
    "      typeof r[2] !== 'number' || !Number.isInteger(r[2]) || r[2] < 1800 || r[2] > 2100 ||",
    "      typeof r[3] !== 'string' || r[3].length === 0 ||",
    "      typeof r[4] !== 'string' || r[4].length === 0",
    '    ) {',
    '      throw new RangeError(`Invalid M89 citation fields at index ${i}`);',
    '    }',
    '    out[doi] = Object.freeze({',
    '      id: doi,',
    '      authors: r[1],',
    '      year: r[2],',
    '      title: r[3],',
    '      journal: r[4],',
    '      doi,',
    '      url: `https://doi.org/${doi}`,',
    '    });',
    '  }',
    '  return Object.freeze(out);',
    '}',
    '',
    `/** Null-prototype registry of all ${citRows.length} canonical peer-reviewed DOIs backing M89 Wave 3C shards (strictly lazy). */`,
    'export const M89_CITATIONS: Readonly<Record<string, CitationRecord>> = decodeM89CitationsPayload(M89_CITATIONS_Z64);',
    '',
    '/** Look up an M89 Wave 3C primary citation by exact or case-insensitive DOI. */',
    'export function resolveM89CitationByDoi(doi: string): CitationRecord | undefined {',
    "  if (typeof doi !== 'string' || doi.length === 0) return undefined;",
    '  const lower = doi.trim().toLowerCase();',
    '  if (Object.hasOwn(M89_CITATIONS, lower)) return M89_CITATIONS[lower];',
    '  return undefined;',
    '}',
    '',
  ].join('\n');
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
    '/** Tight 4 KiB-aligned fail-closed output ceiling guarding M89 Wave 3C manifest raw-DEFLATE decoding. */',
    `export const M89_MANIFEST_MAX_INFLATED_BYTES = ${cap} as const;`,
    '',
    'export type M89Epoch = Exclude<OhgeV2Epoch, \'multi_epoch\'>;',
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
    "  readonly formatVersion: 2;",
    "  readonly deliveryTier: 'wave3a_ohge_v2_pooled' | 'wave3b_ohge_v2_pooled' | 'wave3c_ohge_v2_pooled';",
    '  readonly totalShards: number;',
    '  readonly totalUniqueCohorts: number;',
    '  readonly totalUniqueIndividuals: number;',
    '  readonly totalOhgeBytes: number;',
    '  readonly sharedDictBytes: number;',
    '  readonly combinedUniqueDois: number;',
    '  readonly vectorRmse25d: number;',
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
    '  Object.freeze(raw.byEpoch);',
    '  if (raw.byScope) Object.freeze(raw.byScope);',
    '  Object.freeze(raw.trackA);',
    '  Object.freeze(raw.trackB);',
    '  for (let i = 0; i < raw.shards.length; i++) Object.freeze(raw.shards[i]);',
    '  Object.freeze(raw.shards);',
    '  return Object.freeze(raw);',
    '}',
    '',
    `/** Complete M89 Wave 3C \`.ohge v2\` manifest across all ${manifestObj.totalShards} shards + shared dictionary (strictly lazy). */`,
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

async function main() {
  const { inputDir, implicitRowIds, fromExistingShards } = parseArgs(process.argv);
  const v2 = await import(pathToFileURL(path.join(DIST_DIR, 'ohgeV2.js')).href);
  const yNorm = await import(pathToFileURL(path.join(DIST_DIR, 'yCladeNormalizer.js')).href);

  const citMap = new Map();
  let rawTrackARows;
  let rawTrackBRows;
  let prevManifestRmse = 0;

  if (fromExistingShards) {
    const prevManifest = await import(pathToFileURL(path.join(DIST_DIR, 'm89Manifest.js')).href);
    const prevCitations = await import(pathToFileURL(path.join(DIST_DIR, 'm89Citations.js')).href);
    const prevLoader = await import(pathToFileURL(path.join(DIST_DIR, 'm89Loader.js')).href);
    prevManifestRmse = Number(prevManifest.M89_SHARD_MANIFEST.vectorRmse25d) || 0;
    for (const [k, rec] of Object.entries(prevCitations.M89_CITATIONS)) {
      const lo = String(rec.doi ?? k).trim().toLowerCase();
      if (!VALID_DOI_RE.test(lo) || PREPRINT_DOI_RE.test(lo) || EMBARGOED_DOIS.has(lo)) {
        throw new RangeError(`Forbidden citation DOI in existing citations: ${lo}`);
      }
      citMap.set(lo, [
        lo,
        unescapeHtmlEntities(rec.authors).trim(),
        Number(rec.year),
        unescapeHtmlEntities(rec.title).trim(),
        unescapeHtmlEntities(rec.journal).trim(),
      ]);
    }
    const citLowerSet = new Set(citMap.keys());
    const existingRoot = path.join(REPO_ROOT, 'shards', 'm89');
    const prevDict = prevLoader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(existingRoot, 'shared-dict.ohge'))),
    );
    rawTrackARows = [];
    rawTrackBRows = [];
    for (const entry of prevManifest.M89_SHARD_MANIFEST.shards) {
      const rawBytes = new Uint8Array(readFileSync(path.join(existingRoot, ...entry.shardPath.split('/'))));
      const dec = prevLoader.decodeM89ShardBytes(entry.shardPath, rawBytes, prevDict);
      for (const row of dec.pooledRows) {
        const norm = normalizeRow({ ...row, track: entry.track }, entry.track, citLowerSet, yNorm);
        if (!norm) continue;
        if (entry.track === 'track_a') rawTrackARows.push(norm);
        else rawTrackBRows.push(norm);
      }
    }
  } else {
    const citJson = JSON.parse(readFileSync(path.join(inputDir, 'm89-wave3b-citations.json'), 'utf8'));
    for (const [k, rec] of Object.entries(citJson.citations)) {
      const lo = String(rec.doi ?? k).trim().toLowerCase();
      if (!VALID_DOI_RE.test(lo) || PREPRINT_DOI_RE.test(lo) || EMBARGOED_DOIS.has(lo)) {
        throw new RangeError(`Forbidden citation DOI in staged citations: ${lo}`);
      }
      if (citMap.has(lo)) {
        throw new RangeError(`Duplicate DOI casing in staged citations: ${lo}`);
      }
      citMap.set(lo, [
        lo,
        unescapeHtmlEntities(rec.authors).trim(),
        Number(rec.year),
        unescapeHtmlEntities(rec.title).trim(),
        unescapeHtmlEntities(rec.journal).trim(),
      ]);
    }
    const citLowerSet = new Set(citMap.keys());
    const parseJsonl = (fileName, track) =>
      readFileSync(path.join(inputDir, fileName), 'utf8')
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map(l => normalizeRow(JSON.parse(l), track, citLowerSet, yNorm))
        .filter(Boolean);
    rawTrackARows = parseJsonl('m89-wave3b-track-a.jsonl', 'track_a');
    rawTrackBRows = parseJsonl('m89-wave3b-track-b.jsonl', 'track_b');
  }

  const FALLBACK_DATES = new Set([-5000, -3000, -2400, -1800, -1200, -250, -200, 525, 1100]);
  const isPlaceholderSite = r => {
    const s = normSite(r.site);
    const c = normSite(r.country);
    if (
      !s ||
      s === c ||
      s === 'unknown' ||
      s === 'other' ||
      s === 'othereurope' ||
      s === 'united kingdom of great britain and northern ireland' ||
      (c === 'united kingdom' && /^united kingdom\b/.test(s))
    ) {
      return true;
    }
    const gSpace = normSite(r.groupId.replace(/_/g, ' '));
    const gStrip = normSite(stripC14BinAndSubTags(r.groupId).replace(/_/g, ' '));
    if (s === gSpace || s === gStrip) return true;
    if (/^(?:central|northern|southern|eastern|western|north|south|east|west)\s+/.test(s) && s.includes(c)) {
      return true;
    }
    // Placeholder site like "Russia Maikop Steppe-2 MK5005" that embeds the country prefix or groupId
    if (s.startsWith(`${c} `) && s.includes(gSpace.slice(0, 12))) return true;
    return false;
  };
  const isSameOrPlaceholderSite = (a, b) => {
    if (isPlaceholderSite(a) || isPlaceholderSite(b)) return true;
    if (normSite(a.site) === normSite(b.site)) return true;
    const ba = normSiteBase(a.site);
    const bb = normSiteBase(b.site);
    return ba.length >= 4 && ba === bb;
  };
  const normBasePrefix = g => stripC14BinAndSubTags(g).toLowerCase().replace(/[-.]+/g, '_');
  const isPrefixSupersededN1 = (shortRow, sa, longRow, sb) => {
    if (shortRow.id === longRow.id) return false;
    if (sb.length <= sa.length || !sb.startsWith(sa)) return false;
    if (Math.abs(shortRow.dateMeanCe - longRow.dateMeanCe) > 25) return false;
    if (Math.hypot(shortRow.lat - longRow.lat, shortRow.lon - longRow.lon) > 0.05) return false;
    if (sb[sa.length] === '_') return /\d/.test(sb.slice(sa.length + 1));
    return sa.length >= 16 && /^[a-z0-9]+$/i.test(sb.slice(sa.length)) && /\d/.test(sb.slice(Math.max(0, sa.length - 6)));
  };
  const addN1Geo = (map, r, nb) => {
    const cLow = r.country.toLowerCase();
    const gk = `${cLow}|${r.primaryDoi}|${Math.floor(r.lat * 10)}|${Math.floor(r.lon * 10)}`;
    let arr = map.get(gk);
    if (!arr) { arr = []; map.set(gk, arr); }
    arr.push({ r, nb });
  };
  const hasN1GeoMatch = (map, r, nb, pred) => {
    const cLow = r.country.toLowerCase();
    const glat = Math.floor(r.lat * 10);
    const glon = Math.floor(r.lon * 10);
    for (let dl = -1; dl <= 1; dl++) {
      for (let dn = -1; dn <= 1; dn++) {
        const arr = map.get(`${cLow}|${r.primaryDoi}|${glat + dl}|${glon + dn}`);
        if (arr && arr.some(e => pred(r, nb, e.r, e.nb))) return true;
      }
    }
    return false;
  };

  const hasSampleSuffix = r =>
    r.n === 1 && baseGroupWithoutSample(r.groupId, 1) !== stripC14BinAndSubTags(r.groupId).toLowerCase();

  const rankRow = r => {
    const empiricalDate = !FALLBACK_DATES.has(r.dateMeanCe) && r.cal14cMaxCe > r.cal14cMinCe ? 1 : 0;
    const activeKde = r.excludeFromKde ? 0 : 1;
    const isPooled = r.n >= 2 ? 1 : 0;
    const specificSite = !isPlaceholderSite(r) ? 1 : 0;
    const isFineW3c = /_s[1-9]\d?$|^.*_p\d*(?:25|50|75)B?CE/i.test(r.groupId) ? 1 : 0;
    const suffixed = hasSampleSuffix(r) ? 1 : 0;
    return [activeKde, isPooled, specificSite, empiricalDate, isFineW3c, suffixed, r.n, Math.round(r.effectiveN * 100)];
  };
  const compareRankDesc = (a, b) => {
    const ra = rankRow(a);
    const rb = rankRow(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return rb[i] - ra[i];
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };

  function pruneSupersededLegacyPools(rows) {
    // CODE-V350-R2-02, R3-01/02, R4-02/03, & R7-04:
    // - In staged JSONL mode, use explicit Wave 3C provenance (^w3c) for isLegacyPool (!^w3c && !isStructUnpooled && n>=2)
    //   and ALWAYS exclude self-matches (entry.id !== r.id) so no staged ^w3c row can ever self-prune.
    // - In --from-existing-shards mode (implicit v2_*/v2b_* IDs), fall back structurally (n>=6 && !isStructUnpooled).
    // - Use NFD-folded normSite() so diacritic variants ("Nitra-Horne-Krskany" vs "Nitra-Horné-Krškany") match cleanly.
    // - Prune carried-forward unsuffixed/truncated n=1 rows superseded by a sample-suffixed n=1 row at the same
    //   (country, primaryDoi) within <= 0.05 deg and |dt| <= 25 yr (including digit-suffixed site names like Xinhua3 / HJGD1..4
    //   and compound sub-indices like unta58_68sk2 or 80-char truncated site labels).
    const hasStagedW3c = rows.some(r => /^w3c/i.test(r.id));
    const unpooledDates = new Map();
    const suffixedN1ByBase = new Map();
    const suffixedN1NoDoi = new Map();
    const n1ByCountryDoi = new Map();
    const isStructUnpooled = r =>
      hasSampleSuffix(r) || /_s[1-9]\d?$/i.test(r.groupId) || /_p\d*(?:25|50|75)B?CE/i.test(r.groupId);
    const isUnpooledSource = r => (hasStagedW3c ? /^w3c/i.test(r.id) || isStructUnpooled(r) : isStructUnpooled(r));
    const isLegacyPool = r =>
      !isStructUnpooled(r) && (hasStagedW3c ? !/^w3c/i.test(r.id) && r.n >= 2 : r.n >= 6);
    const addDate = (k, dm, id) => {
      let arr = unpooledDates.get(k);
      if (!arr) { arr = []; unpooledDates.set(k, arr); }
      arr.push({ dm, id });
    };
    const isPubAlias = g => /(?:_published|_snpa|_snpca|\.DG\b)/i.test(g);
    const collapseDupTail = s => s.replace(/_([a-z]{4,})_\1$/i, '_$1');
    for (const r of rows) {
      if (r.n === 1) {
        addN1Geo(n1ByCountryDoi, r, normBasePrefix(r.groupId));
      }
      if (r.n === 1 && hasSampleSuffix(r)) {
        const base = collapseDupTail(baseGroupWithoutSample(r.groupId, 1));
        const nk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${base}`;
        let lst = suffixedN1ByBase.get(nk);
        if (!lst) { lst = []; suffixedN1ByBase.set(nk, lst); }
        lst.push(r);
        const ndKey = `${r.country.toLowerCase()}|${normSite(r.site)}|${r.dateMeanCe}|${base}`;
        let ndLst = suffixedN1NoDoi.get(ndKey);
        if (!ndLst) { ndLst = []; suffixedN1NoDoi.set(ndKey, ndLst); }
        ndLst.push(r);
      }
      if (r.epoch === 'modern' || !isUnpooledSource(r)) continue;
      const base = baseGroupWithoutSample(r.groupId, r.n);
      const pfx = `${r.country.toLowerCase()}|${normSite(r.site)}`;
      addDate(`${pfx}|${base}|${r.primaryDoi}`, r.dateMeanCe, r.id);
      const stripped = stripC14BinAndSubTags(r.groupId).toLowerCase();
      addDate(`${pfx}|${stripped}|${r.primaryDoi}`, r.dateMeanCe, r.id);
      if (r.n === 1) {
        const noCgg = stripped.replace(/_cgg_\d_\d{5,6}$/i, '');
        if (noCgg !== stripped) addDate(`${pfx}|${noCgg}|${r.primaryDoi}`, r.dateMeanCe, r.id);
        const lastUs = stripped.lastIndexOf('_');
        if (lastUs > 0) addDate(`${pfx}|${stripped.slice(0, lastUs)}|${r.primaryDoi}`, r.dateMeanCe, r.id);
      }
    }
    const out = [];
    let droppedSuperseded = 0;
    for (const r of rows) {
      if (r.epoch !== 'modern' && isLegacyPool(r)) {
        const base = stripC14BinAndSubTags(r.groupId).toLowerCase();
        const k = `${r.country.toLowerCase()}|${normSite(r.site)}|${base}|${r.primaryDoi}`;
        const entries = unpooledDates.get(k);
        if (
          entries &&
          entries.some(
            e =>
              e.id !== r.id &&
              (Math.abs(e.dm - r.dateMeanCe) <= 150 || (e.dm >= r.cal14cMinCe - 50 && e.dm <= r.cal14cMaxCe + 50)),
          )
        ) {
          droppedSuperseded++;
          continue;
        }
      }
      if (r.n === 1) {
        if (hasN1GeoMatch(n1ByCountryDoi, r, normBasePrefix(r.groupId), isPrefixSupersededN1)) {
          droppedSuperseded++;
          continue;
        }
      }
      if (r.n === 1 && !hasSampleSuffix(r)) {
        const base = collapseDupTail(stripC14BinAndSubTags(r.groupId).toLowerCase());
        const nk = `${r.country.toLowerCase()}|${r.dateMeanCe}|${r.primaryDoi}|${base}`;
        const hits = suffixedN1ByBase.get(nk);
        if (
          hits &&
          hits.some(
            h =>
              h.id !== r.id &&
              isSameOrPlaceholderSite(r, h) &&
              Math.abs(h.lat - r.lat) <= 0.05 &&
              Math.abs(h.lon - r.lon) <= 0.05,
          )
        ) {
          droppedSuperseded++;
          continue;
        }
        if (isPubAlias(r.groupId)) {
          const ndHits = suffixedN1NoDoi.get(`${r.country.toLowerCase()}|${normSite(r.site)}|${r.dateMeanCe}|${base}`);
          if (ndHits && ndHits.some(h => h.id !== r.id && Math.abs(h.lat - r.lat) <= 0.02 && Math.abs(h.lon - r.lon) <= 0.02)) {
            droppedSuperseded++;
            continue;
          }
        }
      }
      out.push(r);
    }
    return { kept: out, droppedSuperseded };
  }

  function hasNear25dVec(vecBuckets, qCoords) {
    // CODE-V350-R6-04 & R7: exact O(N) 4-axis spatial-bucket check for L_inf <= 0.00035 (|dq| <= 3) && L2 < 0.0005 (sum(dq^2) < 25)
    const b0Lo = Math.floor((qCoords[0] - 3) / 10), b0Hi = Math.floor((qCoords[0] + 3) / 10);
    const b1Lo = Math.floor((qCoords[1] - 3) / 10), b1Hi = Math.floor((qCoords[1] + 3) / 10);
    const b2Lo = Math.floor((qCoords[2] - 3) / 10), b2Hi = Math.floor((qCoords[2] + 3) / 10);
    const b3Lo = Math.floor((qCoords[3] - 3) / 10), b3Hi = Math.floor((qCoords[3] + 3) / 10);
    for (let b0 = b0Lo; b0 <= b0Hi; b0++) {
      for (let b1 = b1Lo; b1 <= b1Hi; b1++) {
        for (let b2 = b2Lo; b2 <= b2Hi; b2++) {
          for (let b3 = b3Lo; b3 <= b3Hi; b3++) {
            const list = vecBuckets.get(`${b0},${b1},${b2},${b3}`);
            if (!list) continue;
            for (const prev of list) {
              let sumSq = 0;
              let ok = true;
              for (let k = 0; k < 25; k++) {
                const d = qCoords[k] - prev.q[k];
                if (d > 3 || d < -3) { ok = false; break; }
                sumSq += d * d;
                if (sumSq >= 25) { ok = false; break; }
              }
              if (ok) return prev.row;
            }
          }
        }
      }
    }
    return null;
  }

  function dedupWithinTrack(rows, dedupVectors) {
    const pre = pruneSupersededLegacyPools(rows);
    const sorted = [...pre.kept].sort(compareRankDesc);
    const kept = [];
    const seenSids = new Map();
    const seenScopedToks = new Map();
    const vecBuckets = new Map();
    const seenTriples = new Set();
    const seenBinRenamed = new Set();
    // CODE-V350-R2-03, R4-02, & R7-01: map n1Key / pooledKey -> kept rows so site-agnostic dedup ONLY triggers
    // when at least one row has a placeholder site (or shared base site name) AND coordinates are within <= 0.05 deg
    const seenN1ByKey = new Map();
    const seenPooledByKey = new Map();
    let droppedSid = 0;
    let droppedVec = 0;
    let droppedTriple = 0;
    let droppedBinRenamed = 0;
    let droppedN1Dup = 0;
    let droppedPooledDup = 0;
    const upgradeDoiIfFallback = (winner, r) => {
      if (
        winner &&
        winner.primaryDoi === '10.7910/dvn/ffidcw' &&
        r.primaryDoi &&
        r.primaryDoi !== '10.7910/dvn/ffidcw'
      ) {
        winner.primaryDoi = r.primaryDoi;
        if (!winner.dois.includes(r.primaryDoi)) winner.dois = [r.primaryDoi, ...winner.dois];
      }
    };
    for (const r of sorted) {
      const cLow = r.country.toLowerCase();
      const globalToks = [...extractSampleIdTokens(r)];
      const trailTok = r.n === 1 ? extractTrailingSampleToken(r.groupId) : null;
      let scopedKey = null;
      if (trailTok) {
        if (GLOBAL_ACCESSION_RE.test(trailTok)) {
          if (!globalToks.includes(trailTok)) globalToks.push(trailTok);
        } else {
          // CODE-V350-R6-03: scope generic trailing sample tokens by (country, |dt| <= 1000 yr) to prevent cross-era/cross-continent collisions
          scopedKey = `${cLow}|${trailTok}`;
        }
      }
      const hitTok =
        globalToks.find(t => seenSids.has(t)) ??
        (trailTok && !GLOBAL_ACCESSION_RE.test(trailTok) && seenSids.has(`${cLow}:${trailTok}`)
          ? `${cLow}:${trailTok}`
          : null);
      if (hitTok) {
        upgradeDoiIfFallback(seenSids.get(hitTok), r);
        droppedSid++;
        continue;
      }
      const twinScopedHit = globalToks.find(t => {
        if (!t.includes(':')) return false;
        const lst = seenScopedToks.get(t.replace(':', '|'));
        return Boolean(lst && lst.some(prev => Math.abs(prev.dateMeanCe - r.dateMeanCe) <= 1000));
      });
      if (twinScopedHit) {
        const winner = seenScopedToks.get(twinScopedHit.replace(':', '|')).find(prev => Math.abs(prev.dateMeanCe - r.dateMeanCe) <= 1000);
        upgradeDoiIfFallback(winner, r);
        droppedSid++;
        continue;
      }
      if (scopedKey && seenScopedToks.has(scopedKey)) {
        const hitScoped = seenScopedToks.get(scopedKey).find(prev => Math.abs(prev.dateMeanCe - r.dateMeanCe) <= 1000);
        if (hitScoped) {
          upgradeDoiIfFallback(hitScoped, r);
          droppedSid++;
          continue;
        }
      }
      let qCoords = null;
      if (dedupVectors && r.coords) {
        qCoords = r.coords.map(c => Math.round(c * 10_000));
        const nearWinner = hasNear25dVec(vecBuckets, qCoords);
        if (nearWinner) {
          upgradeDoiIfFallback(nearWinner, r);
          droppedVec++;
          continue;
        }
      }
      const triple = `${r.epoch}|${cLow}|${normSite(r.site)}|${r.groupId.toLowerCase()}`;
      if (seenTriples.has(triple)) {
        droppedTriple++;
        continue;
      }
      // CODE-V350-R2-02: preserve disjoint Wave 3C _s1/_s2 mega-cemetery sub-strata by using stripC14BinOnly
      const binOnlyGid = stripC14BinOnly(r.groupId).toLowerCase();
      const binKey = `${r.epoch}|${cLow}|${normSite(r.site)}|${binOnlyGid}|${r.dateMeanCe}|${r.n}|${r.primaryDoi}`;
      if (seenBinRenamed.has(binKey)) {
        droppedBinRenamed++;
        continue;
      }
      // CODE-V350-R7-01: pooled (n >= 2) placeholder-site / same-base-site proximity dedup (<= 0.05 deg)
      const pooledKey = r.n >= 2 ? `${cLow}|${Math.round(r.dateMeanCe)}|${stripLibAndProcSuffixes(r.groupId).toLowerCase()}` : null;
      if (pooledKey && seenPooledByKey.has(pooledKey)) {
        const prevPooled = seenPooledByKey.get(pooledKey);
        const isPooledPhOverlap = prevPooled.some(
          prev => isSameOrPlaceholderSite(prev, r) && Math.hypot(prev.lat - r.lat, prev.lon - r.lon) <= 0.05,
        );
        if (isPooledPhOverlap) {
          droppedPooledDup++;
          continue;
        }
      }
      // CODE-V350-R2-03 & R4-02: placeholder-site (or same NFD site) + tight spatial proximity (<=0.05 deg) n=1 dedup
      const strippedGid = stripC14BinAndSubTags(r.groupId).toLowerCase();
      const n1Key = r.n === 1 ? `${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${strippedGid}` : null;
      if (n1Key && seenN1ByKey.has(n1Key)) {
        const prevList = seenN1ByKey.get(n1Key);
        const isPhOverlap = prevList.some(
          prev => isSameOrPlaceholderSite(prev, r) && Math.abs(prev.lat - r.lat) <= 0.05 && Math.abs(prev.lon - r.lon) <= 0.05,
        );
        if (isPhOverlap) {
          droppedN1Dup++;
          continue;
        }
      }
      seenTriples.add(triple);
      seenBinRenamed.add(binKey);
      if (pooledKey) {
        let pl = seenPooledByKey.get(pooledKey);
        if (!pl) { pl = []; seenPooledByKey.set(pooledKey, pl); }
        pl.push(r);
      }
      if (n1Key) {
        let lst = seenN1ByKey.get(n1Key);
        if (!lst) { lst = []; seenN1ByKey.set(n1Key, lst); }
        lst.push(r);
      }
      if (qCoords) {
        const bk = `${Math.floor(qCoords[0] / 10)},${Math.floor(qCoords[1] / 10)},${Math.floor(qCoords[2] / 10)},${Math.floor(qCoords[3] / 10)}`;
        let bl = vecBuckets.get(bk);
        if (!bl) { bl = []; vecBuckets.set(bk, bl); }
        bl.push({ q: qCoords, row: r });
      }
      for (const t of globalToks) seenSids.set(t, r);
      if (scopedKey) {
        let sl = seenScopedToks.get(scopedKey);
        if (!sl) { sl = []; seenScopedToks.set(scopedKey, sl); }
        sl.push(r);
      }
      kept.push(r);
    }
    return { kept, droppedSuperseded: pre.droppedSuperseded, droppedSid, droppedVec, droppedTriple, droppedBinRenamed, droppedN1Dup, droppedPooledDup };
  }

  // H21-A-04 & CODE-V350-R2..R7: within-track & cross-track deduplication
  const taDedup = dedupWithinTrack(rawTrackARows, true);
  const trackARows = taDedup.kept;
  const tbDedup = dedupWithinTrack(rawTrackBRows, false);

  const taTriples = new Set(
    trackARows.map(r => `${r.country.toLowerCase()}|${normSite(r.site)}|${r.groupId.toLowerCase()}`),
  );
  const taSampleIds = new Set();
  const taScopedToks = new Map();
  const taPooledByKey = new Map();
  const taN1ByKey = new Map();
  const taN1ByBase = new Map();
  const taN1NoDoi = new Map();
  const taN1ByCountryDoi = new Map();
  const isPubAliasCross = g => /(?:_published|_snpa|_snpca|\.DG\b)/i.test(g);
  const collapseDupTailCross = s => s.replace(/_([a-z]{4,})_\1$/i, '_$1');
  for (const r of trackARows) {
    const cLow = r.country.toLowerCase();
    for (const tok of extractSampleIdTokens(r)) taSampleIds.add(tok);
    if (r.n >= 2) {
      const pk = `${cLow}|${Math.round(r.dateMeanCe)}|${stripLibAndProcSuffixes(r.groupId).toLowerCase()}`;
      let pl = taPooledByKey.get(pk);
      if (!pl) { pl = []; taPooledByKey.set(pk, pl); }
      pl.push(r);
    }
    if (r.n === 1) {
      const trTok = extractTrailingSampleToken(r.groupId);
      if (trTok) {
        if (GLOBAL_ACCESSION_RE.test(trTok)) {
          taSampleIds.add(trTok);
        } else {
          const sk = `${cLow}|${trTok}`;
          let sl = taScopedToks.get(sk);
          if (!sl) { sl = []; taScopedToks.set(sk, sl); }
          sl.push(r);
        }
      }
      addN1Geo(taN1ByCountryDoi, r, normBasePrefix(r.groupId));
      const nk = `${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${stripC14BinAndSubTags(r.groupId).toLowerCase()}`;
      let lst = taN1ByKey.get(nk);
      if (!lst) { lst = []; taN1ByKey.set(nk, lst); }
      lst.push(r);
      const base = collapseDupTailCross(baseGroupWithoutSample(r.groupId, 1));
      const bk = `${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${base}`;
      let blst = taN1ByBase.get(bk);
      if (!blst) { blst = []; taN1ByBase.set(bk, blst); }
      blst.push(r);
      const ndk = `${cLow}|${normSite(r.site)}|${r.dateMeanCe}|${base}`;
      let ndl = taN1NoDoi.get(ndk);
      if (!ndl) { ndl = []; taN1NoDoi.set(ndk, ndl); }
      ndl.push(r);
    }
  }
  const trackBRows = [];
  let prunedCrossTrackDups = 0;
  for (const r of tbDedup.kept) {
    const cLow = r.country.toLowerCase();
    const triple = `${cLow}|${normSite(r.site)}|${r.groupId.toLowerCase()}`;
    if (taTriples.has(triple)) {
      prunedCrossTrackDups++;
      continue;
    }
    const tbToks = [...extractSampleIdTokens(r)];
    if (r.n >= 2) {
      const pk = `${cLow}|${Math.round(r.dateMeanCe)}|${stripLibAndProcSuffixes(r.groupId).toLowerCase()}`;
      const taPHits = taPooledByKey.get(pk);
      if (
        taPHits &&
        taPHits.some(prev => isSameOrPlaceholderSite(prev, r) && Math.hypot(prev.lat - r.lat, prev.lon - r.lon) <= 0.05)
      ) {
        prunedCrossTrackDups++;
        continue;
      }
    }
    if (r.n === 1) {
      const trTok = extractTrailingSampleToken(r.groupId);
      if (trTok) {
        if (GLOBAL_ACCESSION_RE.test(trTok)) {
          tbToks.push(trTok);
        } else {
          if (taSampleIds.has(`${cLow}:${trTok}`)) {
            prunedCrossTrackDups++;
            continue;
          }
          const scopedHits = taScopedToks.get(`${cLow}|${trTok}`);
          if (scopedHits && scopedHits.some(prev => Math.abs(prev.dateMeanCe - r.dateMeanCe) <= 1000)) {
            prunedCrossTrackDups++;
            continue;
          }
        }
      }
      if (
        hasN1GeoMatch(
          taN1ByCountryDoi,
          r,
          normBasePrefix(r.groupId),
          (cur, curNb, prev, prevNb) => isPrefixSupersededN1(cur, curNb, prev, prevNb) || isPrefixSupersededN1(prev, prevNb, cur, curNb),
        )
      ) {
        prunedCrossTrackDups++;
        continue;
      }
      const n1k = `${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${stripC14BinAndSubTags(r.groupId).toLowerCase()}`;
      const taHits = taN1ByKey.get(n1k);
      if (
        taHits &&
        taHits.some(
          prev =>
            isSameOrPlaceholderSite(prev, r) &&
            Math.abs(prev.lat - r.lat) <= 0.05 &&
            Math.abs(prev.lon - r.lon) <= 0.05,
        )
      ) {
        prunedCrossTrackDups++;
        continue;
      }
      // CODE-V350-R3-02 & R4-02: prune cross-track unsuffixed-vs-suffixed n=1 duplicates at same NFD site (or placeholder) within <= 0.05 deg
      const tbBase = collapseDupTailCross(baseGroupWithoutSample(r.groupId, 1));
      const tbHasSuf = hasSampleSuffix(r);
      const taBaseHits = taN1ByBase.get(`${cLow}|${r.dateMeanCe}|${r.primaryDoi}|${tbBase}`);
      if (
        taBaseHits &&
        taBaseHits.some(
          prev =>
            tbHasSuf !== hasSampleSuffix(prev) &&
            isSameOrPlaceholderSite(prev, r) &&
            Math.abs(prev.lat - r.lat) <= 0.05 &&
            Math.abs(prev.lon - r.lon) <= 0.05,
        )
      ) {
        prunedCrossTrackDups++;
        continue;
      }
      if (isPubAliasCross(r.groupId)) {
        const ndHits = taN1NoDoi.get(`${cLow}|${normSite(r.site)}|${r.dateMeanCe}|${tbBase}`);
        if (ndHits && ndHits.some(prev => Math.abs(prev.lat - r.lat) <= 0.02 && Math.abs(prev.lon - r.lon) <= 0.02)) {
          prunedCrossTrackDups++;
          continue;
        }
      }
    }
    if (
      tbToks.some(tok => {
        if (taSampleIds.has(tok)) return true;
        if (tok.includes(':')) {
          const sl = taScopedToks.get(tok.replace(':', '|'));
          if (sl && sl.some(prev => Math.abs(prev.dateMeanCe - r.dateMeanCe) <= 1000)) return true;
        }
        return false;
      })
    ) {
      prunedCrossTrackDups++;
      continue;
    }
    trackBRows.push(r);
  }
  console.log(
    `[build-m89] dedup summary: TA dropped (superseded=${taDedup.droppedSuperseded}, sid=${taDedup.droppedSid}, vec=${taDedup.droppedVec}, triple=${taDedup.droppedTriple}, bin=${taDedup.droppedBinRenamed}, n1=${taDedup.droppedN1Dup}, pooled=${taDedup.droppedPooledDup}), TB dropped (superseded=${tbDedup.droppedSuperseded}, sid=${tbDedup.droppedSid}, triple=${tbDedup.droppedTriple}, bin=${tbDedup.droppedBinRenamed}, n1=${tbDedup.droppedN1Dup}, pooled=${tbDedup.droppedPooledDup}), cross-track pruned=${prunedCrossTrackDups}`,
  );
  const allRows = [...trackARows, ...trackBRows];

  // Build shared dictionary across all Wave 3C rows
  const sharedDict = v2.buildOhgeV2SharedDictionary(allRows);
  const sharedDictBytes = v2.encodeOhgeV2SharedDictionary(sharedDict, compressL9);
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

  const outRoot = path.join(REPO_ROOT, 'shards', 'm89');
  if (existsSync(outRoot)) rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });
  writeFileSync(path.join(outRoot, 'shared-dict.ohge'), sharedDictBytes);

  // Test implicitRowIds=false first; if total payload exceeds MAX_TOTAL_BYTES, auto-select implicitRowIds=true
  const compileAll = (useImplicitTrackAIds) => {
    const entries = [];
    const taDois = new Set();
    const tbDois = new Set();
    const epCounts = Object.fromEntries(EPOCH_ORDER.map(e => [e, 0]));
    const scCounts = Object.fromEntries(SCOPE_ORDER.map(s => [s, 0]));
    const globalSeenIds = new Set();
    let sErr = 0;
    let cCnt = 0;
    let mErr = 0;
    let mDelta = 0;
    const files = [];

    for (const [track, list] of [['track_a', trackARows], ['track_b', trackBRows]]) {
      const byCell = new Map();
      for (const r of list) {
        const k = `${r.epoch}|${r.worldScope}`;
        let arr = byCell.get(k);
        if (!arr) { arr = []; byCell.set(k, arr); }
        arr.push(r);
      }
      const trackDir = track === 'track_a' ? 'track-a-g25-pooled' : 'track-b-open-pooled';
      const basisKind = track === 'track_a' ? 'official_g25_25d' : 'metadata_only';
      const useImplicitForTrack = useImplicitTrackAIds;
      for (const epoch of EPOCH_ORDER) {
        for (const scope of SCOPE_ORDER) {
          const rows = byCell.get(`${epoch}|${scope}`);
          if (!rows || rows.length === 0) continue;
          const fileBytes = v2.encodeOhgeV2Shard(rows, {
            track,
            basisKind,
            epoch,
            worldScope: scope,
            vectorScale: 10_000,
            sharedDict,
            implicitRowIds: useImplicitForTrack,
            compressRaw: compressL9,
          });
          const fileSha = sha256Hex(fileBytes);
          const decoded = v2.decodeOhgeV2Shard(fileBytes, {
            expectedFileSha256: fileSha,
            sharedDict: decodedDict,
          });
          if (decoded.pooledRows.length !== rows.length) {
            throw new Error(`Row count mismatch on ${trackDir}/${epoch}/${scope}`);
          }
          // Map input rows by (country, site, groupId, lat4, lon4, dateMeanCe, n) for exact RMSE check
          const origById = new Map(rows.map(r => [r.id, r]));
          const origByKey = new Map();
          for (const r of rows) {
            const key = `${r.country}|${r.site}|${r.groupId}|${Math.round(r.lat * 10000)}|${Math.round(r.lon * 10000)}|${r.dateMeanCe}|${r.n}`;
            let q = origByKey.get(key);
            if (!q) { q = []; origByKey.set(key, q); }
            q.push(r);
          }

          let inds = 0;
          let eff100 = 0;
          let kdeQ = 0;
          let diasp = 0;
          let activeAllW = 0;
          let activeValidW = 0;
          for (const got of decoded.pooledRows) {
            if (globalSeenIds.has(got.id)) {
              throw new Error(`Global cross-shard row ID collision: ${got.id}`);
            }
            globalSeenIds.add(got.id);
            if (Object.is(got.lat, -0) || Object.is(got.lon, -0)) {
              throw new Error(`Negative zero coordinate in ${got.id}`);
            }
            inds += got.n;
            eff100 += Math.round(got.effectiveN * 100);
            if (got.excludeFromKde) kdeQ++;
            if (got.isMinorityDiasporaEnclave) diasp++;
            if ((got.n < 3 || got.effectiveN < 3.0 || got.isOutlier || got.isMinorityDiasporaEnclave) && !got.excludeFromKde) {
              throw new Error(`KDE quarantine violation on ${got.id}`);
            }
            if (!got.excludeFromKde) {
              activeAllW += got.effectiveN;
              if (got.n >= 3 && got.effectiveN >= 3.0 && !got.isOutlier && !got.isMinorityDiasporaEnclave) {
                activeValidW += got.effectiveN;
              }
            }
            for (const d of got.dois) (track === 'track_a' ? taDois : tbDois).add(d);
            if (track === 'track_a') {
              const exp = !useImplicitForTrack
                ? origById.get(got.id)
                : origByKey.get(`${got.country}|${got.site}|${got.groupId}|${Math.round(got.lat * 10000)}|${Math.round(got.lon * 10000)}|${got.dateMeanCe}|${got.n}`)?.shift();
              if (!exp) throw new Error(`Unable to match decoded Track A row ${got.id}`);
              for (let k = 0; k < 25; k++) {
                if (Object.is(got.coords[k], -0)) throw new Error(`Negative zero coord on ${got.id}[${k}]`);
                const e = Math.abs(got.coords[k] - exp.coords[k]);
                sErr += e * e;
                cCnt++;
                if (e > mErr) mErr = e;
              }
            }
          }
          const delta = Math.abs(activeAllW - activeValidW);
          if (delta > mDelta) mDelta = delta;

          const shardPath = `${trackDir}/${epoch}/${scope}.ohge`;
          epCounts[epoch] += decoded.pooledRows.length;
          scCounts[scope] += decoded.pooledRows.length;
          files.push({ shardPath, fileBytes });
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
            rows: decoded.pooledRows.length,
            individuals: inds,
            effectiveN: eff100 / 100,
            kdeQuarantinedRows: kdeQ,
            diasporaRows: diasp,
            inflatedBytes: decoded.header.inflatedByteLength,
            ohgeFileBytes: fileBytes.length,
            compressedBodyBytes: decoded.header.compressedByteLength,
            maxOutputLengthCap: Math.min(4 * 1024 * 1024, align4KiB(decoded.header.inflatedByteLength, 1.25)),
            crc32Compressed: decoded.header.crc32Compressed.toString(16).padStart(8, '0'),
            sha256Inflated: decoded.header.sha256InflatedHex,
            sha256File: fileSha,
            uniqueDoiCount: decoded.uniqueDois.length,
          });
        }
      }
    }
    const totalPayload = sharedDictBytes.length + entries.reduce((a, s) => a + s.ohgeFileBytes, 0);
    return { entries, files, taDois, tbDois, epCounts, scCounts, sErr, cCnt, mErr, mDelta, totalPayload };
  };

  let res = compileAll(implicitRowIds);
  if (!implicitRowIds && res.totalPayload > MAX_TOTAL_BYTES) {
    console.log(`[build-m89] explicit IDs total=${res.totalPayload} B > ${MAX_TOTAL_BYTES} B; switching to implicitRowIds=true`);
    res = compileAll(true);
  }
  if (res.totalPayload > MAX_TOTAL_BYTES) {
    throw new RangeError(`M89 Wave 3C payload ${res.totalPayload} B exceeds ${MAX_TOTAL_BYTES} B ceiling`);
  }
  const measuredRmse = Math.sqrt(res.sErr / Math.max(1, res.cCnt));
  const rmse = fromExistingShards ? Math.max(measuredRmse, prevManifestRmse) : measuredRmse;
  if (rmse > MAX_RMSE) {
    throw new RangeError(`M89 Wave 3C 25D RMSE ${rmse.toFixed(7)} exceeds ${MAX_RMSE}`);
  }
  if (res.mDelta !== 0) {
    throw new RangeError(`M89 Wave 3C n<3/outlier KDE delta ${res.mDelta} !== 0`);
  }

  for (const { shardPath, fileBytes } of res.files) {
    const abs = path.join(outRoot, ...shardPath.split('/'));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, fileBytes);
  }

  const usedAllDois = new Set([...res.taDois, ...res.tbDois]);
  // Retain strictly used peer-reviewed DOIs so post-dedup citation table has exact zero orphans
  let prunedUnusedDois = 0;
  for (const d of [...citMap.keys()]) {
    if (!usedAllDois.has(d)) {
      citMap.delete(d);
      prunedUnusedDois++;
    }
  }
  if (prunedUnusedDois > 0) {
    console.log(`[build-m89] pruned ${prunedUnusedDois} post-dedup unused staged citations (0 orphans emitted)`);
  }
  for (const d of usedAllDois) {
    if (!citMap.has(d)) {
      throw new RangeError(`Missing citation metadata for used DOI: ${d}`);
    }
  }
  const sortedCitRows = [...citMap.values()].sort((a, b) => a[0].localeCompare(b[0]));
  writeFileSync(path.join(REPO_ROOT, 'src', 'm89Citations.ts'), emitM89CitationsTs(sortedCitRows), 'utf8');

  const ta = res.entries.filter(s => s.track === 'track_a');
  const tb = res.entries.filter(s => s.track === 'track_b');
  const sum = (arr, fn) => arr.reduce((a, x) => a + fn(x), 0);
  const trackASummary = {
    shardCount: ta.length,
    totalRows: sum(ta, s => s.rows),
    totalIndividuals: sum(ta, s => s.individuals),
    totalEffectiveN: sum(ta, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(ta, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(ta, s => s.inflatedBytes),
    uniqueDois: res.taDois.size,
  };
  const trackBSummary = {
    shardCount: tb.length,
    totalRows: sum(tb, s => s.rows),
    totalIndividuals: sum(tb, s => s.individuals),
    totalEffectiveN: sum(tb, s => Math.round(s.effectiveN * 100)) / 100,
    totalOhgeBytes: sum(tb, s => s.ohgeFileBytes),
    totalInflatedBytes: sum(tb, s => s.inflatedBytes),
    uniqueDois: res.tbDois.size,
  };

  const manifestObj = {
    schemaVersion: 'ohge-v2-m89-wave3c-manifest-3.5.0',
    version: '3.5.0',
    formatVersion: 2,
    deliveryTier: 'wave3c_ohge_v2_pooled',
    totalShards: res.entries.length,
    totalUniqueCohorts: trackASummary.totalRows + trackBSummary.totalRows,
    totalUniqueIndividuals: trackASummary.totalIndividuals + trackBSummary.totalIndividuals,
    totalOhgeBytes: res.totalPayload,
    sharedDictBytes: sharedDictBytes.length,
    combinedUniqueDois: usedAllDois.size,
    vectorRmse25d: Number(rmse.toFixed(7)),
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
    byEpoch: res.epCounts,
    byScope: res.scCounts,
    trackA: trackASummary,
    trackB: trackBSummary,
    shards: res.entries,
  };

  writeFileSync(path.join(REPO_ROOT, 'src', 'm89Manifest.ts'), emitM89ManifestTs(manifestObj), 'utf8');

  console.log(
    JSON.stringify(
      {
        shards: manifestObj.totalShards,
        totalUniqueCohorts: manifestObj.totalUniqueCohorts,
        totalUniqueIndividuals: manifestObj.totalUniqueIndividuals,
        trackA: trackASummary,
        trackB: trackBSummary,
        sharedDictBytes: sharedDictBytes.length,
        totalOhgeBytes: manifestObj.totalOhgeBytes,
        bytesPerCohort: Number((manifestObj.totalOhgeBytes / manifestObj.totalUniqueCohorts).toFixed(2)),
        combinedUniqueDois: manifestObj.combinedUniqueDois,
        vectorRmse25d: manifestObj.vectorRmse25d,
        maxCoordErr: Number(res.mErr.toFixed(7)),
        maxKdeDelta: res.mDelta,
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
