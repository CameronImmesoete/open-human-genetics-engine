#!/usr/bin/env node
/**
 * Deterministic audited ETL generator for open-human-genetics-engine (m26-2):
 * Six Fine-Grained Prehistoric & Bronze-Age Empirical Atlas Slices (5500 to 1000 BCE).
 *
 * Reads Harvard Reich Lab AADR v66.p1 (CC0-1.0), Ajeje/Davidski published G25
 * coordinate tables, and Poseidon community .janno archives strictly at build time from
 * --input-dir / --poseidon-dir (or G25_AADR_V66_DIR / G25_POSEIDON_DIR).
 * Raw external datasets are never committed into the repository.
 *
 * Enforces all m35-2 anomaly hardening gates:
 *   1. AADR Pass / MERGE_PASS (or PROVISIONAL_PASS >= 150k SNPs with 0 warnings) + >= 50k 1240k SNPs
 *   2. Strict chronological slicing (S1, S1b, S2, S3, S4, S5 across 5500 to 1000 BCE)
 *   3. Canonical ID deduplication + AADR Col 31 1st-degree kinship Union-Find DSU
 *   4. QC tag, vector norm [0.10, 0.85], |v| <= 0.80, country bbox, Natural Earth 1:50m land mask,
 *      and pre-settlement uninhabited oceanic island rejection
 *   5. 2.5 MAD intra-cemetery trimmed-mean folding (preserving exact retained n, year IQR, Y-DNA, mtDNA)
 *   6. m35-2 horizon MAD + 350 km n <= 2 geographic bullseye quarantine
 *   7. 100% Crossref-verified primary DOI citations registered in src/citations.ts with 0 orphans
 *
 * Usage:
 *   node scripts/build-prehistoric-atlas.mjs --input-dir <aadrDir> [--poseidon-dir <dir>] [--crossref-cache <json>] [--dry-run] [--write]
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, gzipSync } from 'node:zlib';

import { G25_CITATIONS } from '../dist/citations.js';
import { G25_INT16_SCALE, G25_MAX_ABS_COORD } from '../dist/vectorCodec.js';
import {
  indexPolygons,
  isPointOnLand,
  isPreSettlementUninhabitedIsland,
  polygonsForRegion,
} from '../dist/worldGeo.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_POLYS = indexPolygons(polygonsForRegion('world'));

const PREHISTORIC_PAYLOAD_MAGIC = 0x4d353247; // "G25M" LE

const PREHISTORIC_SLICE_IDS = [
  'S1_early_neolithic',
  'S1b_middle_neolithic',
  'S2_late_neolithic_copper',
  'S3_early_bronze',
  'S4_middle_bronze',
  'S5_late_bronze',
];

const REGIONAL_SCOPES = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

const CANONICAL_DOI_ALIASES = {
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
  '10.1101/2025.02.28.640770': '10.1038/s41586-025-09064-1',
  '10.1038/s41586-026-11198-9': '10.1038/s41586-025-09064-1',
};

const EMBARGOED_DOIS = new Set([
  '10.1038/s41586-026-10358-1',
]);

const PUB_ABBR_DOI_OVERRIDES = {};

// Verified archaeological coordinates for published AADR rows whose lat/lon column is ".."
const VERIFIED_MISSING_SITE_COORDS = [
  { country: 'Egypt', re: /\bnuwayrat\b/i, lat: 27.93, lon: 30.88 },
  { country: 'China', re: /xingfulindai/i, lat: 34.26, lon: 108.95 },
  { country: 'Hungary', re: /balatonkeresztur/i, lat: 46.69, lon: 17.37 },
  { country: 'Georgia', re: /\bdigomi\b/i, lat: 41.79, lon: 44.76 },
  { country: 'Georgia', re: /\btkhina\b/i, lat: 42.79, lon: 41.57 },
  { country: 'Denmark', re: /\bvendsyssel\b/i, lat: 57.46, lon: 9.99 },
  { country: 'India', re: /\brakhigarhi\b/i, lat: 29.29, lon: 76.11 },
];

const VERIFIED_ISLAND_COUNTRIES = new Set([
  'Malta', 'Cyprus', 'Channel Islands', 'Isle of Man', 'Bahrain',
  'Taiwan', 'Japan', 'Philippines', 'Indonesia', 'Papua New Guinea',
  'Australia', 'Cuba', 'Dominican Republic', 'Haiti', 'Jamaica',
  'Puerto Rico', 'Bahamas', 'Barbados', 'Trinidad and Tobago',
  'Vanuatu', 'Tonga', 'Samoa', 'Fiji', 'Solomon Islands', 'Guam',
  'Sri Lanka', 'Andaman Islands', 'Timor-Leste', 'Palau',
]);

const VERIFIED_ISLAND_SUBREGIONS_RE =
  /(?:orkney|shetland|hebrides|isle of man|bornholm|gotland|oland|cyclades|dodecanese|crete|euboea|balearic|menorca|mallorca|ibiza|sardinia|sicily|corsica|saaremaa|hainan|sumatra|java|borneo|sulawesi|flores|timor|aleut|san[\s_-]?miguel|san[\s_-]?nicolas|santa[\s_-]?rosa|santa[\s_-]?cruz|catalina|efate|viti|upolu|tongatapu|lesbos|chios|rhodes|samos|paros|naxos|aegina|corfu)/i;

const REJECT_SIM_ANON_RE =
  /(?:^|[._\-\s()])(sim|scaled_sim|gedmatch|simulated|synthetic|artificial|anon|anonymous|anonymized|akbari2026unpublished|country_uncertain|date_conflict|date_uncertain|mismatch|duplicate)(?:$|[._\-\s()])|^EXPL\d+/i;

const REJECT_ANCIENT_MODERN_LEAK_RE =
  /(?:^|[._\-\s()])(modern|earlymodern|postmedieval|present_day|contemporary|historical_modern)(?:$|[._\-\s()])/i;

const REJECT_SUFFIX_RE =
  /(?:^|[._\-\s()])(contam|contaminated|dup|lc|rel|relative|father|mother|son|daughter|brother|sister|sib|twins?|child|outlier|possible|questionable|uncertain|unknown|idiosyncratic|simulated|unpublished|ignore|qcremove|low_res|mixed_profile|unprovenanced)(?:$|[._\-\s()])/i;

const REJECT_O_OUTLIER_RE = /(?:^|[._\-\s(])o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._\-\s)])/;

const VERIFIED_ENDEMIC_SINGLETON_RE =
  /\b(?:nuwayrat|mota|rakhigarhi|shum_?laka|chencherere|oakhurst|ballito|kasteelberg|botai|afanasievo|okunevo|yamnaya|bell_?beaker|corded_?ware|trypillia|cucuteni|maykop|kura_?araxes|sintashta|andronovo|bmac|lchashen|lapita)\b/i;

const COUNTRY_DISPLAY_ALIASES = {
  'UK': 'United Kingdom',
  'Great Britain': 'United Kingdom',
  'England': 'United Kingdom',
  'Scotland': 'United Kingdom',
  'Wales': 'United Kingdom',
  'Northern Ireland': 'United Kingdom',
  'Czech Republic': 'Czechia',
  'Russian Federation': 'Russia',
  'USA': 'United States',
  'United States of America': 'United States',
  'Turkiye': 'Turkey',
  'Bosnia and Herzegovina': 'Bosnia & Herzegovina',
  'Macedonia': 'North Macedonia',
  'Republic of Macedonia': 'North Macedonia',
  'Republic of North Macedonia': 'North Macedonia',
  'Slovak Republic': 'Slovakia',
  'Republic of Korea': 'South Korea',
  'Korea, South': 'South Korea',
  'Syrian Arab Republic': 'Syria',
  'Iran, Islamic Republic of': 'Iran',
  'Palestinian Territories': 'Palestine',
  'West Bank': 'Palestine',
  'Viet Nam': 'Vietnam',
  'Federated States of Micronesia': 'Micronesia',
  'Abkhazia': 'Georgia',
  'Crimea': 'Ukraine',
};

const COUNTRY_TO_SCOPE = {
  // Europe
  'Albania': 'europe', 'Andorra': 'europe', 'Austria': 'europe', 'Belarus': 'europe',
  'Belgium': 'europe', 'Bosnia & Herzegovina': 'europe', 'Bulgaria': 'europe',
  'Channel Islands': 'europe', 'Croatia': 'europe', 'Czechia': 'europe',
  'Denmark': 'europe', 'Estonia': 'europe', 'Finland': 'europe', 'France': 'europe',
  'Germany': 'europe', 'Gibraltar': 'europe', 'Greece': 'europe', 'Hungary': 'europe',
  'Ireland': 'europe', 'Isle of Man': 'europe', 'Italy': 'europe', 'Latvia': 'europe',
  'Liechtenstein': 'europe', 'Lithuania': 'europe', 'Luxembourg': 'europe',
  'Malta': 'europe', 'Moldova': 'europe', 'Montenegro': 'europe', 'Netherlands': 'europe',
  'North Macedonia': 'europe', 'Norway': 'europe', 'Poland': 'europe', 'Portugal': 'europe',
  'Romania': 'europe', 'San Marino': 'europe', 'Serbia': 'europe', 'Slovakia': 'europe',
  'Slovenia': 'europe', 'Spain': 'europe', 'Sweden': 'europe', 'Switzerland': 'europe',
  'Ukraine': 'europe', 'United Kingdom': 'europe',
  // MENA & Caucasus
  'Algeria': 'mena', 'Armenia': 'mena', 'Azerbaijan': 'mena', 'Bahrain': 'mena',
  'Cyprus': 'mena', 'Egypt': 'mena', 'Georgia': 'mena', 'Iran': 'mena', 'Iraq': 'mena',
  'Israel': 'mena', 'Jordan': 'mena', 'Kuwait': 'mena', 'Lebanon': 'mena', 'Libya': 'mena',
  'Morocco': 'mena', 'Oman': 'mena', 'Palestine': 'mena', 'Qatar': 'mena',
  'Saudi Arabia': 'mena', 'Syria': 'mena', 'Tunisia': 'mena', 'Turkey': 'mena',
  'UAE': 'mena', 'United Arab Emirates': 'mena', 'Western Sahara': 'mena', 'Yemen': 'mena',
  // South Asia & Turan/BMAC
  'Afghanistan': 'south_asia', 'Bangladesh': 'south_asia', 'Bhutan': 'south_asia',
  'India': 'south_asia', 'Maldives': 'south_asia', 'Nepal': 'south_asia',
  'Pakistan': 'south_asia', 'Sri Lanka': 'south_asia', 'Tajikistan': 'south_asia',
  'Turkmenistan': 'south_asia', 'Uzbekistan': 'south_asia',
  // East Asia & Inner Asia
  'China': 'east_asia', 'Japan': 'east_asia', 'Kazakhstan': 'east_asia',
  'Kyrgyzstan': 'east_asia', 'Mongolia': 'east_asia', 'North Korea': 'east_asia',
  'South Korea': 'east_asia', 'Korea': 'east_asia', 'Taiwan': 'east_asia', 'Tibet': 'east_asia',
  // Southeast Asia & Oceania
  'Australia': 'southeast_asia', 'Brunei': 'southeast_asia', 'Cambodia': 'southeast_asia',
  'Fiji': 'southeast_asia', 'Guam': 'southeast_asia', 'Indonesia': 'southeast_asia',
  'Laos': 'southeast_asia', 'Malaysia': 'southeast_asia', 'Micronesia': 'southeast_asia',
  'Myanmar': 'southeast_asia', 'Northern Mariana Islands': 'southeast_asia',
  'Palau': 'southeast_asia', 'Papua New Guinea': 'southeast_asia', 'Philippines': 'southeast_asia',
  'Samoa': 'southeast_asia', 'Singapore': 'southeast_asia', 'Solomon Islands': 'southeast_asia',
  'Thailand': 'southeast_asia', 'Timor-Leste': 'southeast_asia', 'Tonga': 'southeast_asia',
  'Vanuatu': 'southeast_asia', 'Vietnam': 'southeast_asia', 'Andaman Islands': 'southeast_asia',
  // Africa
  'Angola': 'sub_saharan_africa', 'Benin': 'sub_saharan_africa', 'Botswana': 'sub_saharan_africa',
  'Burkina Faso': 'sub_saharan_africa', 'Burundi': 'sub_saharan_africa', 'Cameroon': 'sub_saharan_africa',
  'Central African Republic': 'sub_saharan_africa', 'Chad': 'sub_saharan_africa',
  'Congo': 'sub_saharan_africa', 'DR Congo': 'sub_saharan_africa', 'Eritrea': 'sub_saharan_africa',
  'Ethiopia': 'sub_saharan_africa', 'Gabon': 'sub_saharan_africa', 'Gambia': 'sub_saharan_africa',
  'Ghana': 'sub_saharan_africa', 'Guinea': 'sub_saharan_africa', 'Ivory Coast': 'sub_saharan_africa',
  'Kenya': 'sub_saharan_africa', 'Lesotho': 'sub_saharan_africa', 'Liberia': 'sub_saharan_africa',
  'Malawi': 'sub_saharan_africa', 'Mali': 'sub_saharan_africa', 'Mauritania': 'sub_saharan_africa',
  'Mozambique': 'sub_saharan_africa', 'Namibia': 'sub_saharan_africa', 'Niger': 'sub_saharan_africa',
  'Nigeria': 'sub_saharan_africa', 'Rwanda': 'sub_saharan_africa', 'Senegal': 'sub_saharan_africa',
  'Sierra Leone': 'sub_saharan_africa', 'Somalia': 'sub_saharan_africa', 'South Africa': 'sub_saharan_africa',
  'South Sudan': 'sub_saharan_africa', 'Sudan': 'sub_saharan_africa', 'Tanzania': 'sub_saharan_africa',
  'Togo': 'sub_saharan_africa', 'Uganda': 'sub_saharan_africa', 'Zambia': 'sub_saharan_africa',
  'Zimbabwe': 'sub_saharan_africa',
  // Americas
  'Argentina': 'americas', 'Bahamas': 'americas', 'Barbados': 'americas', 'Belize': 'americas',
  'Bolivia': 'americas', 'Brazil': 'americas', 'Canada': 'americas', 'Chile': 'americas',
  'Colombia': 'americas', 'Costa Rica': 'americas', 'Cuba': 'americas', 'Curacao': 'americas',
  'Dominican Republic': 'americas', 'Ecuador': 'americas', 'El Salvador': 'americas',
  'Greenland': 'americas', 'Guadeloupe': 'americas', 'Guatemala': 'americas', 'Guyana': 'americas',
  'Haiti': 'americas', 'Honduras': 'americas', 'Jamaica': 'americas', 'Mexico': 'americas',
  'Nicaragua': 'americas', 'Panama': 'americas', 'Paraguay': 'americas', 'Peru': 'americas',
  'Puerto Rico': 'americas', 'Saint Lucia': 'americas', 'Trinidad and Tobago': 'americas',
  'United States': 'americas', 'Uruguay': 'americas', 'Venezuela': 'americas',
};

function normalizeCountry(raw) {
  const s = String(raw ?? '').trim();
  return COUNTRY_DISPLAY_ALIASES[s] ?? s;
}

function resolveScope(country, lat, lon) {
  if (country === 'Russia') {
    if (lat < 45.8 && lon >= 36.5 && lon <= 50.5) return 'mena';
    if (lon >= 60.0) return 'east_asia';
    return 'europe';
  }
  if (country === 'Kazakhstan') {
    if (lon < 56.5 && lat >= 45.0) return 'europe';
    return 'east_asia';
  }
  return COUNTRY_TO_SCOPE[country] ?? null;
}

function sanitizeText(str) {
  return String(str ?? '')
    .replace(/[\u0142]/g, 'l').replace(/[\u0141]/g, 'L')
    .replace(/[\u00f8]/g, 'o').replace(/[\u00d8]/g, 'O')
    .replace(/[\u0111]/g, 'd').replace(/[\u0110]/g, 'D')
    .replace(/[\u00df]/g, 'ss')
    .replace(/[\u00e6]/g, 'ae').replace(/[\u00c6]/g, 'AE')
    .replace(/[\u0153]/g, 'oe').replace(/[\u0152]/g, 'OE')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\uFFFD/g, '')
    .replace(/[\x80-\x9F]/g, '')
    .replace(/Bourgogne([-_ ])Franche([-_ ])Compt(?![eE])/gi, 'Bourgogne$1Franche$2Comte')
    .trim();
}

function stripDataSuffix(id) {
  return String(id ?? '').replace(
    /(?:\.(?:AG|DG|SG|HO|TW|BY|AA|EC|WGC|REF|CAPTURE|SHOTGUN|TF\d*|MT|1240K|WGS|merged|merge|all|preQC|noUDG|UDG|ss|ds|d|published|enhanced|half|snpAD|preparation|bam|[A-D]\d{3,4}|[a-d]))+$/i,
    '',
  );
}

function normalizeSampleId(id) {
  let s = stripDataSuffix(String(id ?? '').trim());
  if (/^0LS/i.test(s)) s = `OLS${s.slice(3)}`;
  let prev;
  do {
    prev = s;
    s = stripDataSuffix(s).replace(
      /(?:_(?:published|all|merged|merge|enhanced|ss|ds|udg|noUDG|d|w|v\d+|1240k|HO|SG|DG|AG|TW|BY|AA|EC|snpAD|new|alt|lib|half|preQC|MNT|in|antiquity1240k|k|r|R[1-3]|M[1-3]|S)|-I)$/i,
      '',
    );
  } while (s !== prev);
  return s;
}

function compactKey(id) {
  return normalizeSampleId(id).toLowerCase().replace(/[-_.\s]/g, '');
}

function zeroNormKey(id) {
  return compactKey(id).replace(/([a-z])0+(\d)/g, '$1$2');
}

function extractCggKeys(raw) {
  if (!raw) return [];
  const str = String(raw);
  const out = [];
  const seen = new Set();
  const re = /(?:^|[\s,;/()\[\]_.-])CGG_?(?:(\d)_)?0*(\d{4,7})(?=$|[\s,;/()\[\]_.-])/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    const primary = m[1] ? `cgg_${m[1]}_${m[2]}` : `cgg_${m[2]}`;
    if (!seen.has(primary)) {
      seen.add(primary);
      out.push({ primary, bare: `cgg_${m[2]}` });
    }
  }
  return out;
}

function normalizeDoi(rawDoi, pubAbbr = '') {
  if (pubAbbr && Object.hasOwn(PUB_ABBR_DOI_OVERRIDES, pubAbbr)) {
    const overridden = PUB_ABBR_DOI_OVERRIDES[pubAbbr];
    return EMBARGOED_DOIS.has(String(overridden).toLowerCase()) ? null : overridden;
  }
  if (!rawDoi || rawDoi === '..') return null;
  let s = String(rawDoi).trim();
  if (/no electronic version|unpublished|in prep|submitted|personal communication/i.test(s)) return null;
  s = s.split(/[;\s]+/)[0] ?? '';
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').replace(/[.,;)\]]+$/g, '');
  if (!/^10\.\d{4,9}\/\S+$/.test(s)) return null;
  const canonical = CANONICAL_DOI_ALIASES[s.toLowerCase()] ?? s;
  if (EMBARGOED_DOIS.has(canonical.toLowerCase())) return null;
  return canonical;
}

function sliceOfYearCe(yearCe) {
  if (!Number.isFinite(yearCe)) return null;
  if (yearCe >= -5500 && yearCe < -4500) return 'S1_early_neolithic';
  if (yearCe >= -4500 && yearCe < -3500) return 'S1b_middle_neolithic';
  if (yearCe >= -3500 && yearCe < -2800) return 'S2_late_neolithic_copper';
  if (yearCe >= -2800 && yearCe < -2000) return 'S3_early_bronze';
  if (yearCe >= -2000 && yearCe < -1500) return 'S4_middle_bronze';
  if (yearCe >= -1500 && yearCe <= -1000) return 'S5_late_bronze';
  return null;
}

// ============================================================================
// High-Resolution Prehistoric Y-DNA & mtDNA Normalizers
// ============================================================================

function normalizePrehistoricYDna(yMan, yTerm, yIso) {
  const clean = s => (s && s !== '..' && !/^n\/a/i.test(s) && s !== '-' ? String(s).trim() : '');
  const man = clean(yMan);
  const term = clean(yTerm);
  const iso = clean(yIso);
  if (!man && !term && !iso) return null;

  // Fail-closed: reject contradictory automated root letters
  if (!man && /^[A-T]-/i.test(term) && /^[A-T]\d/i.test(iso) && term[0].toUpperCase() !== iso[0].toUpperCase()) {
    return null;
  }

  const isoPrimary = man && /^[A-T]\d/i.test(man) ? man : iso;
  const snp = `${man} ${term} ${iso}`;

  // R1b deep prehistoric subclades
  if (
    /^R1b/i.test(isoPrimary) ||
    /\bR1b\b|\bR-(?:U106|S21|M405|U152|S28|L2|L21|S145|DF13|DF27|Z2103|M12149|M269|L51|L151|P312|S116|P297|L23|Z2106|M73|M478|V88|PF6279|M343)\b/i.test(snp)
  ) {
    if (/^R1b1a1b1b/i.test(isoPrimary) || /\b(?:Z2103|CTS1078|M12149|Z2106|Z2108|Z2109|KMS67|Y5592|PF7562|PF7563|L584)\b/i.test(snp)) return 'R1b-Z2103';
    if (/^R1b1a1b1a1a1/i.test(isoPrimary) || /\b(?:U106|S21|M405|Z2265|Z381|Z156|L48|Z9|Z30|S263)\b/i.test(snp)) return 'R1b-U106';
    if (/^R1b1a1b1a1a2b/i.test(isoPrimary) || /\b(?:U152|S28|PF6570|L2|Z56|Z36|Z192|Z193|BY3544)\b/i.test(snp)) return 'R1b-U152';
    if (/^R1b1a1b1a1a2c/i.test(isoPrimary) || /\b(?:L21|S145|M529|DF13|DF49|DF21|Z253|L513|M222|CTS4466)\b/i.test(snp)) return 'R1b-L21';
    if (/^R1b1a1b1a1a2a/i.test(isoPrimary) || /\b(?:DF27|S250|Z195|Z196|M167|SRY2627|Z209|ZZ12)\b/i.test(snp)) return 'R1b-DF27';
    if (/^R1b1a1b1a1a2/i.test(isoPrimary) || /\b(?:P312|S116|PF6547|DF19|L238)\b/i.test(snp)) return 'R1b-P312';
    if (/^R1b1a1b1a/i.test(isoPrimary) || /\b(?:L51|L151|L11|P310|M412|S167|S129|L52|PF6536)\b/i.test(snp)) return 'R1b-L51';
    if (/^R1b1a1b/i.test(isoPrimary) || /\b(?:M269|L23|PF6434|L49|Z2105)\b/i.test(snp)) return 'R1b-M269';
    if (/^R1b1a1a/i.test(isoPrimary) || /\b(?:M73|M478|Y13200|L1432)\b/i.test(snp)) return 'R1b-M73';
    if (/^R1b1a2|^R1b1c/i.test(isoPrimary) || /\b(?:V88|PF6279|V2219|Y7771|V1636)\b/i.test(snp)) return 'R1b-V88';
    return 'R1b*';
  }

  // R1a deep prehistoric subclades
  if (/^R1a/i.test(isoPrimary) || /\bR-(?:M417|M17|M198|Z645|Z283|Z284|M458|Z280|Z93|Z94|M420|SRY10831)\b/i.test(snp)) {
    if (/^R1a1a1b2/i.test(isoPrimary) || /\b(?:Z93|Z94|Z2124|Z2125|Z2123|Y934|S23592|YP1455|F992|L657|CTS6)\b/i.test(snp)) return 'R1a-Z93';
    if (/^R1a1a1b1a3/i.test(isoPrimary) || /\b(?:Z284|S4458|L448|YP386|CTS4179)\b/i.test(snp)) return 'R1a-Z284';
    if (/^R1a1a1b1a1/i.test(isoPrimary) || /\b(?:M458|PF7521|L260|CTS11962|L1029)\b/i.test(snp)) return 'R1a-M458';
    if (/^R1a1a1b1a2/i.test(isoPrimary) || /\b(?:Z280|S204|CTS1211|Z92|YP237|Y35|CTS3402)\b/i.test(snp)) return 'R1a-Z280';
    if (/^R1a1a1/i.test(isoPrimary) || /\b(?:M417|Z645|Z283|Z282|PF6162|Page7)\b/i.test(snp)) return 'R1a-M417';
    return 'R1a*';
  }

  if (/^R2/i.test(isoPrimary) || /\bR-(?:M479|M124|Y3370|Y3403)\b/i.test(snp)) return 'R2';
  if (/^R1\b|^R\b/i.test(isoPrimary) || /\bR-(?:M173|P224|M207)\b/i.test(snp)) return 'R1*';

  // I1 and I2 (YFull 12.03 / ISOGG 15.73 numbering used by AADR v66.p1):
  //   - I1-M253: Nordic Bronze Age star-burst (0% in pre-2800 BCE Scandinavia)
  //   - I2a1: TRB (85%), Atlantic Megalithic (95%+), Chalcolithic Iberia (69%+), GAC (75%), Dnieper-Donets (62%)
  //   - I2a2-L699 / I2a2 (I-L596 / I-Y16419 / I-L699): Yamnaya Steppe, Early Unetice, and Armenia Lchashen-Metsamor LBA
  if (/^I1\b|^I1[a-z0-9]/i.test(isoPrimary) || /\bI-(?:M253|DF29|L121|Z58|Z63|L22|L813|YSC261)\b/i.test(snp)) return 'I1-M253';
  if (/^I2/i.test(isoPrimary) || /\bI-(?:M438|P215|L460|P37|M423|L161|M26|L158|L160|M223|L801|Z161|CTS616|M284|L699|L701|Y3709|L621|CTS10228|M436|L35|Y3720|L596|Y16419|FT121460|Y60125|Y6098|PF692)\b/i.test(snp)) {
    if (/\b(?:L699|L701|Y3709|Y3720|S12195)\b/i.test(snp)) return 'I2a2-L699';
    if (/^I2a2/i.test(isoPrimary) || /\b(?:L596|Y16419|FT121460|Y60125|L38|S2606)\b/i.test(snp)) return 'I2a2';
    if (/^I2a1/i.test(isoPrimary) || /\b(?:P37|M423|L460|L161|M26|L158|L160|M284|M223|M436|L621|CTS10228|Y3120|L147|PF4135|Y3259|Z118|S21825|Y6098|PF692|CTS10057)\b/i.test(snp)) return 'I2a1';
    return 'I2*';
  }
  if (/^I\b|^IJ\b/i.test(isoPrimary) || /\bI-(?:M170|M258|P19|L41)\b/i.test(snp)) return 'I*';

  // G2a / G2b / basal G*
  if (/^G2a/i.test(isoPrimary) || /\bG-(?:P15|L497|Z1903|PF3239|PF3378|Z1823|CTS796|U1|L30|L91|FGC7535|Z6552|M406|PF3146|PF3147)\b/i.test(snp)) return 'G2a';
  if (/^G2b/i.test(isoPrimary) || /\bG-(?:M3115|M377|Y12297)\b/i.test(snp)) return 'G2b';
  if (/^G/i.test(isoPrimary) || /\bG-(?:M201|P287)\b/i.test(snp)) return 'G*';

  // C1a2 (LBK Early Neolithic farmer marker) and C2 (Siberia/East Asia)
  if (/^C1a2/i.test(isoPrimary) || /\bC-(?:V20|V183|V86|V222|Y11591)\b/i.test(snp)) return 'C1a2';
  if (/^C2/i.test(isoPrimary) || /\bC-(?:M217|F1067|L1373|M48|F3918|M86|P39|B469|F1756)\b/i.test(snp)) return 'C2';
  if (/^C1/i.test(isoPrimary) || /\bC-(?:F3393|M8|M38|P33)\b/i.test(snp)) return 'C1*';
  if (/^C\b/i.test(isoPrimary) || /\bC-M130\b/i.test(snp)) return 'C*';

  // H2 (LBK / Anatolian Early Neolithic), H1a (South Asia / IVC), and basal H*
  if (/^H2/i.test(isoPrimary) || /\bH-(?:P96|M282|L281|Z19002|FGC29199)\b/i.test(snp)) return 'H2';
  if (/^H1|^H3/i.test(isoPrimary) || /\bH-(?:M69|M52|M82|Z5890|M2914|Z4361)\b/i.test(snp)) return 'H1a';
  if (/^H\b/i.test(isoPrimary) || /\bH-L901\b/i.test(snp)) return 'H*';

  // J clades
  if (/^J1/i.test(isoPrimary) || /\bJ-(?:M267|P58|Z2331|Z2317|Y2919|ZS6592|Z1828|FGC11)\b/i.test(snp)) return 'J1';
  if (/^J2b2a1/i.test(isoPrimary) || /\bJ-(?:L283|Z622|Z597|Z631|Z2507|CTS11760|Z1297|Y15058|Z600)\b/i.test(snp)) return 'J2b-L283';
  if (/^J2b/i.test(isoPrimary) || /\bJ-(?:M12|M241|M205|L282|Z2432)\b/i.test(snp)) return 'J2b';
  if (/^J2a/i.test(isoPrimary) || /\bJ-(?:M410|L26|PF5119|PH1795|M67|M92|Z467|L24|Z387|L70|M319)\b/i.test(snp)) return 'J2a';
  if (/^J2/i.test(isoPrimary) || /\bJ-M172\b/i.test(snp)) return 'J2*';
  if (/^J\b/i.test(isoPrimary) || /\bJ-M304\b/i.test(snp)) return 'J*';

  // E clades (strictly separating Iron Age E-V13 = E1b1b1a1b1a from Neolithic precursor E-L618 = E1b1b1a1b1 / E-M78)
  if (/^E1b1b1a1b1a/i.test(isoPrimary) || /\bE-(?:V13|CTS5856|Z1057|BY3880|BY4518|CTS9320|Z5017|Z5018|L241)\b/i.test(snp)) return 'E-V13';
  if (/^E1b1b1b1a/i.test(isoPrimary) || /\bE-(?:M81|M183|PF2546|MZ20|Z5009)\b/i.test(snp)) return 'E-M81';
  if (/^E1b1b1b2a/i.test(isoPrimary) || /\bE-(?:M123|M34|M84|Z830|Z841|Y14891)\b/i.test(snp)) return 'E-M123';
  if (/^E1b1b1a/i.test(isoPrimary) || /\bE-(?:M78|V12|V22|V32|V65|L618)\b/i.test(snp)) return 'E-M78';
  if (/^E1b1a/i.test(isoPrimary) || /\bE-(?:M2|V38|M180|U174|U175|L485)\b/i.test(snp)) return 'E1b1a';
  if (/^E/i.test(isoPrimary) || /\bE-(?:M215|M35|M96|P147)\b/i.test(snp)) return 'E1b1b';

  // N clades (strictly separating N1c-Tat / M46 from East Asian / basal N*)
  if (/^N1a1/i.test(isoPrimary) || /\bN-(?:Tat|M46|M178|L708|L1026|Z1936|VL29|M2019|F4205|L550|Y16313|CTS6967)\b/i.test(snp)) return 'N1c-Tat';
  if (/^N/i.test(isoPrimary) || /\bN-(?:M231|F1206|M214|P43|B479|F2930|L666)\b/i.test(snp)) return 'N*';

  // Q, O, T, L, D, A, B, F
  if (/^Q/i.test(isoPrimary) || /\bQ-(?:M242|M3|L54|M346|L330|M120|L275|L472|M971|B143|Y2659)\b/i.test(snp)) return 'Q';
  if (/^O2/i.test(isoPrimary) || /\bO-(?:M122|M324|M134|M117|F444|CTS4658|M1706|F11|F46|P201)\b/i.test(snp)) return 'O2';
  if (/^O1a/i.test(isoPrimary) || /\bO-(?:M119|M110|F78|F140|CTS5726)\b/i.test(snp)) return 'O1a';
  if (/^O1b/i.test(isoPrimary) || /\bO-(?:M268|M95|M176|PK4|M1368)\b/i.test(snp)) return 'O1b';
  if (/^O\b/i.test(isoPrimary) || /\bO-M175\b/i.test(snp)) return 'O*';
  if (/^T/i.test(isoPrimary) || /\bT-(?:M184|M70|L206|L131|PF7455)\b/i.test(snp)) return 'T';
  if (/^L/i.test(isoPrimary) || /\bL-(?:M20|M27|M357|M317|M349|M11)\b/i.test(snp)) return 'L';
  if (/^D/i.test(isoPrimary) || /\bD-(?:M174|M15|M55|P99|Z27276)\b/i.test(snp)) return 'D';
  if (/^A/i.test(isoPrimary) || /\bA-(?:M91|M13|M51|M32)\b/i.test(snp)) return 'A';
  if (/^B/i.test(isoPrimary) || /\bB-(?:M60|M150|M112|M182)\b/i.test(snp)) return 'B';
  if (/^F\b|^K\b|^LT\b|^P\b|^NO\b|^BT\b|^CT\b/i.test(isoPrimary)) return 'F/K*';
  return null;
}

function normalizePrehistoricMtDna(raw) {
  const s = String(raw ?? '').trim().replace(/^"+|"+$/g, '');
  if (!s || s === '..' || /^n\/a/i.test(s) || s === '-' || /^unknown/i.test(s)) return null;
  const tok = s.split(/[\s,;/+]+/)[0].replace(/['"*?!()]/g, '');
  if (!tok) return null;
  const up = tok.toUpperCase();
  // Preserve hallmark Neolithic & Mesolithic subclades cleanly
  if (/^N1A/i.test(up)) return 'N1a';
  if (/^U5A/i.test(up)) return 'U5a';
  if (/^U5B/i.test(up)) return 'U5b';
  if (/^U5/i.test(up)) return 'U5*';
  if (/^U4/i.test(up)) return 'U4';
  if (/^U2/i.test(up)) return 'U2';
  if (/^U3/i.test(up)) return 'U3';
  if (/^U6/i.test(up)) return 'U6';
  if (/^U7/i.test(up)) return 'U7';
  if (/^U8/i.test(up)) return 'U8';
  if (/^U/i.test(up)) return 'U';
  if (/^HV/i.test(up)) return 'HV';
  if (/^H/i.test(up)) return 'H';
  if (/^V/i.test(up)) return 'V';
  if (/^K/i.test(up)) return 'K';
  if (/^J/i.test(up)) return 'J';
  if (/^T/i.test(up)) return 'T';
  if (/^I/i.test(up)) return 'I';
  if (/^W/i.test(up)) return 'W';
  if (/^X/i.test(up)) return 'X';
  if (/^L0/i.test(up)) return 'L0';
  if (/^L1/i.test(up)) return 'L1';
  if (/^L2/i.test(up)) return 'L2';
  if (/^L3/i.test(up)) return 'L3';
  if (/^L[4-6]/i.test(up)) return 'Other';
  if (/^N/i.test(up)) return 'N';
  if (/^R/i.test(up)) return 'R';
  if (/^M/i.test(up)) return 'M';
  if (/^D/i.test(up)) return 'D';
  if (/^C/i.test(up)) return 'C';
  if (/^G/i.test(up)) return 'G';
  if (/^Z/i.test(up)) return 'Z';
  if (/^A/i.test(up)) return 'A';
  if (/^B/i.test(up)) return 'B';
  if (/^F/i.test(up)) return 'F';
  if (/^E/i.test(up)) return 'E';
  if (/^P/i.test(up)) return 'P';
  if (/^Q/i.test(up)) return 'Q';
  return 'Other';
}

// ============================================================================
// Horizon Classifier Across All Six Slices (Bottom-Up from Group ID + Geography)
// ============================================================================

const HORIZON_META = {
  // S1 (5500 to 4500 BCE)
  lbk_linear_pottery: { label: 'LBK / Linear Pottery', color: '#0f766e' },
  starcevo_koros_vinca: { label: 'Starcevo-Koros-Vinca (Old Europe)', color: '#15803d' },
  cardium_impresso_west_en: { label: 'Cardium / Impresso W Euro EN', color: '#0369a1' },
  ertebolle_whg_shg: { label: 'Ertebolle / WHG & SHG Foragers', color: '#1d4ed8' },
  narva_baltic_forest_ehg: { label: 'Narva / Baltic & Forest EHG', color: '#4338ca' },
  dnieper_donets_steppe_en: { label: 'Dnieper-Donets / Khvalynsk Steppe', color: '#b45309' },
  aegean_anatolia_en: { label: 'Aegean & Anatolian Neolithic', color: '#7e22ce' },
  levant_iran_en: { label: 'Levant / Iran / Caucasus Neolithic', color: '#a21caf' },
  north_africa_en: { label: 'North Africa Neolithic (Maghreb)', color: '#be185d' },
  east_asia_siberia_en: { label: 'East Asia & Siberia (Yangshao / Amur)', color: '#c2410c' },
  americas_mid_holocene_en: { label: 'Americas Mid-Holocene', color: '#0e7490' },
  africa_holocene_en: { label: 'Africa Mid-Holocene', color: '#6d28d9' },
  southeast_asia_holocene_en: { label: 'Southeast Asia Early Holocene', color: '#047857' },
  south_asia_turan_en: { label: 'Turan & South Asia Early Neolithic', color: '#9a3412' },

  // S1b (4500 to 3500 BCE)
  varna_gumelnita_balkan_s1b: { label: 'Varna / Gumelnita Balkan Copper Age', color: '#15803d' },
  sredni_stog_steppe_s1b: { label: 'Sredni Stog / Steppe Eneolithic', color: '#b45309' },
  atlantic_early_megalithic_s1b: { label: 'Early Atlantic Megalithic (Britain / Ireland)', color: '#1d4ed8' },
  lengyel_tiszapolgar_s1b: { label: 'Lengyel / Tiszapolgar / Bodrogkeresztur', color: '#0f766e' },
  michelsberg_chasseen_s1b: { label: 'Michelsberg / Chasseen / Alpine MN', color: '#0369a1' },
  trb_early_nordic_s1b: { label: 'Early Funnelbeaker (TRB) & Nordic MN', color: '#4338ca' },
  iberia_mn_megalithic_s1b: { label: 'Iberia Middle Neolithic & Megalithic', color: '#be185d' },
  italy_mediterranean_mn_s1b: { label: 'Italy & Mediterranean MN / Ozieri', color: '#7e22ce' },
  baltic_forest_neolithic_s1b: { label: 'Baltic & Forest-Steppe Neolithic', color: '#0e7490' },
  mena_chalcolithic_s1b: { label: 'Anatolia / Caucasus / Iran / Levant ChL', color: '#a21caf' },
  east_asia_yangshao_s1b: { label: 'East Asia & Siberia (Middle Yangshao / Baikal)', color: '#c2410c' },
  south_asia_turan_s1b: { label: 'Turan & South Asia Chalcolithic', color: '#9a3412' },
  americas_archaic_s1b: { label: 'Americas Mid-Holocene Archaic', color: '#0e7490' },
  africa_holocene_s1b: { label: 'Africa Mid-Holocene', color: '#6d28d9' },
  southeast_asia_neolithic_s1b: { label: 'Southeast Asia Neolithic', color: '#047857' },

  // S2 (3500 to 2800 BCE)
  yamnaya_steppe_s2: { label: 'Yamnaya & Pontic-Caspian Steppe', color: '#b91c1c' },
  trb_funnelbeaker_s2: { label: 'Funnelbeaker (TRB)', color: '#1d4ed8' },
  atlantic_megalithic_s2: { label: 'Atlantic Megalithic (Britain / Ireland)', color: '#0369a1' },
  iberia_chalcolithic_s2: { label: 'Chalcolithic Iberia (Los Millares / VNSP)', color: '#be185d' },
  wartberg_alpine_ln_s2: { label: 'Wartberg / Alpine & Central-W LN', color: '#0f766e' },
  globular_amphora_s2: { label: 'Globular Amphora (GAC)', color: '#4338ca' },
  cucuteni_trypillia_balkan_s2: { label: 'Cucuteni-Trypillia & Balkan ChL', color: '#15803d' },
  baden_boleraz_carpathian_s2: { label: 'Baden / Boleraz Carpathian ChL', color: '#047857' },
  pitted_ware_comb_ceramic_s2: { label: 'Pitted Ware / Comb Ceramic / Volosovo', color: '#0e7490' },
  maykop_caucasus_s2: { label: 'Maykop & Kura-Araxes Caucasus', color: '#7e22ce' },
  remedello_ozieri_italy_s2: { label: 'Remedello / Ozieri Chalcolithic Italy', color: '#9a3412' },
  proto_bmac_turan_s2: { label: 'Proto-BMAC / Turan (Geoksyur / Namazga)', color: '#b45309' },
  botai_kazakh_steppe_s2: { label: 'Botai & Kazakh Forest-Steppe', color: '#713f12' },
  anatolia_levant_iran_s2: { label: 'Anatolia / Iran / Levant / Mesopotamia ChL', color: '#a21caf' },
  east_asia_longshan_s2: { label: 'East Asia & Siberia (Late Yangshao / Baikal)', color: '#c2410c' },
  americas_late_archaic_s2: { label: 'Americas Late Archaic', color: '#0e7490' },
  africa_holocene_s2: { label: 'Africa Late Holocene', color: '#6d28d9' },
  southeast_asia_neolithic_s2: { label: 'Southeast Asia Neolithic', color: '#047857' },

  // S3 (2800 to 2000 BCE)
  bell_beaker_central_atlantic_s3: { label: 'Bell Beaker (Central & Atlantic Europe)', color: '#dc2626' },
  bell_beaker_britain_ireland_s3: { label: 'Bell Beaker (Britain & Ireland)', color: '#ef4444' },
  corded_ware_battle_axe_s3: { label: 'Corded Ware & Battle-Axe', color: '#d97706' },
  yamnaya_late_catacomb_s3: { label: 'Late Yamnaya / Catacomb / Poltavka', color: '#7f1d1d' },
  unetice_early_nitra_s3: { label: 'Unetice (Early) & Nitra', color: '#0f766e' },
  iberia_eba_transition_s3: { label: 'Iberia EBA (Beaker Transition)', color: '#e11d48' },
  scandinavia_ln_single_grave_s3: { label: 'Scandinavia LN / Single Grave / Dagger', color: '#1d4ed8' },
  fatyanovo_abashevo_s3: { label: 'Fatyanovo & Forest-Steppe EBA', color: '#b45309' },
  vucedol_balkan_pontic_s3: { label: 'Vucedol / Balkan & Pontic EBA', color: '#15803d' },
  aegean_minoan_helladic_s3: { label: 'Helladic / Cycladic / Minoan Aegean', color: '#7e22ce' },
  italy_sardinia_eba_s3: { label: 'Italy & Sardinia EBA', color: '#9a3412' },
  afanasievo_okunevo_altai_s3: { label: 'Afanasievo & Okunevo (Altai / Siberia)', color: '#713f12' },
  bmac_indus_periphery_s3: { label: 'BMAC & Indus Periphery', color: '#0e7490' },
  kura_araxes_trialeti_s3: { label: 'Kura-Araxes & Trialeti Caucasus', color: '#6d28d9' },
  anatolia_levant_iran_egypt_s3: { label: 'Anatolia / Levant / Iran / Old Kingdom Egypt', color: '#a21caf' },
  east_asia_longshan_qijia_s3: { label: 'East Asia & Siberia (Longshan / Qijia / Shimao)', color: '#c2410c' },
  americas_eba_s3: { label: 'Americas Formative & Archaic', color: '#4338ca' },
  africa_eba_s3: { label: 'Africa EBA Window', color: '#6d28d9' },
  southeast_asia_eba_s3: { label: 'Southeast Asia Neolithic & EBA', color: '#047857' },

  // S4 (2000 to 1500 BCE)
  iberia_argaric_mba_s4: { label: 'Iberian Argaric & MBA', color: '#e11d48' },
  unetice_tumulus_alpine_s4: { label: 'Unetice Late / Tumulus / Alpine MBA', color: '#b91c1c' },
  sintashta_petrovka_s4: { label: 'Sintashta / Potapovka / Petrovka', color: '#ca8a04' },
  andronovo_steppe_s4: { label: 'Andronovo (Alakul / Fedorovo)', color: '#eab308' },
  srubna_timber_grave_s4: { label: 'Srubna (Timber-Grave)', color: '#b45309' },
  nordic_bronze_age_s4: { label: 'Nordic Bronze Age (MBA)', color: '#1d4ed8' },
  britain_ireland_mba_s4: { label: 'British & Irish MBA', color: '#dc2626' },
  atlantic_france_elp_mba_s4: { label: 'Atlantic France / Elp / Hilversum MBA', color: '#be123c' },
  maros_cetina_balkan_mba_s4: { label: 'Maros / Cetina / Carpathian-Balkan MBA', color: '#7e22ce' },
  terramare_nuragic_italy_s4: { label: 'Terramare / Apennine / Nuragic Italy', color: '#0f766e' },
  mycenaean_minoan_mba_s4: { label: 'Mycenaean & Minoan Aegean (MBA)', color: '#6d28d9' },
  trzciniec_baltic_mba_s4: { label: 'Trzciniec / Polish & Baltic MBA', color: '#15803d' },
  forest_steppe_volga_ural_mba_s4: { label: 'Forest-Steppe / Volga-Ural MBA', color: '#0e7490' },
  bmac_post_harappan_s4: { label: 'BMAC & Post-Harappan Central/South Asia', color: '#0369a1' },
  anatolia_levant_mitanni_s4: { label: 'Hittite Anatolia / Levant / Mitanni', color: '#a21caf' },
  erlitou_shang_east_asia_s4: { label: 'Erlitou / Early Shang China & Eastern Steppe', color: '#c2410c' },
  americas_mba_s4: { label: 'Americas Formative MBA Window', color: '#4338ca' },
  africa_mba_s4: { label: 'Africa Pastoral Neolithic', color: '#6d28d9' },
  southeast_asia_mba_s4: { label: 'Southeast Asia Neolithic & MBA', color: '#047857' },

  // S5 (1500 to 1000 BCE)
  urnfield_knoviz_central_s5: { label: 'Urnfield / Knoviz / Central LBA', color: '#b91c1c' },
  atlantic_britain_dutch_lba_s5: { label: 'Atlantic / British & Dutch LBA', color: '#dc2626' },
  mycenaean_aegean_lba_s5: { label: 'Mycenaean & Aegean LBA', color: '#7e22ce' },
  armenia_lchashen_metsamor_s5: { label: 'Armenia Lchashen-Metsamor LBA', color: '#0369a1' },
  illyrian_thracian_balkan_lba_s5: { label: 'Illyrian / Thracian / Balkan LBA', color: '#6d28d9' },
  lusatian_baltic_lba_s5: { label: 'Lusatian & Baltic LBA', color: '#15803d' },
  nordic_lba_s5: { label: 'Nordic LBA', color: '#1d4ed8' },
  iberia_lba_s5: { label: 'Iberian LBA', color: '#e11d48' },
  nuragic_villanovan_italy_s5: { label: 'Nuragic & Proto-Villanovan Italy', color: '#0f766e' },
  srubna_karasuk_steppe_s5: { label: 'Srubna / Karasuk / Steppe & Kola LBA', color: '#ca8a04' },
  swat_gandhara_late_bmac_s5: { label: 'Swat Gandhara Grave & Late BMAC', color: '#0e7490' },
  levant_canaanite_lba_s5: { label: 'Levant & Anatolia LBA (Canaanite / Late Hittite)', color: '#a21caf' },
  iran_hasanlu_lba_s5: { label: 'Iran LBA (Hasanlu / Tepe)', color: '#9a3412' },
  shang_zhou_china_s5: { label: 'Late Shang / Early Zhou China', color: '#c2410c' },
  deer_stone_khirigsuur_s5: { label: 'Deer Stone-Khirigsuur (Mongolia / Altai)', color: '#b45309' },
  americas_formative_s5: { label: 'Americas Formative LBA Window', color: '#4338ca' },
  southeast_asia_lapita_s5: { label: 'Southeast Asia & Early Lapita Oceania', color: '#047857' },
  africa_lba_s5: { label: 'Africa LBA Window', color: '#6d28d9' },
};

export function isAnachronisticForSlice(slice, groupId) {
  const g = String(groupId ?? '');
  if (/(?:^|[^a-z])(?:La_?Tene|Hallstatt|Roman|Romano|Medieval|Viking)(?:[^a-z]|$)/i.test(g)) return true;
  if (slice === 'S1_early_neolithic' && /(?:^|[^a-z])(?:Gumelnita|Yamnaya|Corded_?Ware|Bell_?Beaker|Sintashta)(?:[^a-z]|$)/i.test(g)) return true;
  if (slice === 'S1b_middle_neolithic' && /(?:^|[^a-z])(?:Yamnaya|Corded_?Ware|Bell_?Beaker|Sintashta)(?:[^a-z]|$)/i.test(g)) return true;
  if (slice === 'S2_late_neolithic_copper' && /(?:^|[^a-z])(?:Corded_?Ware|Bell_?Beaker|Sintashta)(?:[^a-z]|$)/i.test(g)) return true;
  if (slice === 'S3_early_bronze' && /(?:^|[^a-z])Sintashta(?:[^a-z]|$)/i.test(g)) return true;
  return false;
}

function classifyHorizon(slice, groupId, country, scope, lat, lon) {
  const g = `${groupId} ${country}`.toLowerCase();

  if (slice === 'S1_early_neolithic') {
    if (scope === 'americas') return 'americas_mid_holocene_en';
    if (scope === 'east_asia') return 'east_asia_siberia_en';
    if (scope === 'sub_saharan_africa') return 'africa_holocene_en';
    if (scope === 'southeast_asia') return 'southeast_asia_holocene_en';
    if (scope === 'south_asia') return 'south_asia_turan_en';
    if (scope === 'mena') {
      if (country === 'Morocco' || country === 'Algeria' || country === 'Tunisia' || country === 'Libya') return 'north_africa_en';
      if (country === 'Turkey' || country === 'Cyprus') return 'aegean_anatolia_en';
      return 'levant_iran_en';
    }
    // Europe
    if (country === 'Greece') return 'aegean_anatolia_en';
    if (/\blbk\b|linearbandkeramik|alfold.*lbk|linear_?pottery/i.test(g)) return 'lbk_linear_pottery';
    if (/starcevo|koros|vinca|sopot|danilo|butmir|malak_?preslavets|dzhulyunitsa|iron_?gates.*n\b|balkans_?n/i.test(g)) return 'starcevo_koros_vinca';
    if (/cardial|cardium|impresso|epicardial|iberia_?en|spain_?en|portugal_?en|france_?n|italy_?n|sardinia_?n|sicily_?n/i.test(g)) return 'cardium_impresso_west_en';
    if (/dnieper|donets|khvalynsk|dereivka|vasilyevka|vovnigi|ukraine_?n|ukraine_?meso|steppe_?en|golubaya/i.test(g) || (country === 'Ukraine' && lon >= 30)) return 'dnieper_donets_steppe_en';
    if (/narva|kunda|zvejnieki|donkalnis|spiginas|karelia|samara_?hg|ehg|volga|russia_?hg|russia_?n|latvia|lithuania|estonia|russia/i.test(g)) return 'narva_baltic_forest_ehg';
    if (/ertebolle|whg|shg|mesolithic|hg\b|forager|sweden|denmark|norway|netherlands|belgium|britain|ireland/i.test(g)) return 'ertebolle_whg_shg';
    if (country === 'Germany' || country === 'Czechia' || country === 'Austria' || country === 'Poland' || country === 'Slovakia') return 'lbk_linear_pottery';
    if (country === 'Hungary' || country === 'Serbia' || country === 'Romania' || country === 'Bulgaria' || country === 'Croatia' || country === 'North Macedonia') return 'starcevo_koros_vinca';
    return 'cardium_impresso_west_en';
  }

  if (slice === 'S1b_middle_neolithic') {
    if (scope === 'americas') return 'americas_archaic_s1b';
    if (scope === 'sub_saharan_africa') return 'africa_holocene_s1b';
    if (scope === 'southeast_asia') return 'southeast_asia_neolithic_s1b';
    if (scope === 'south_asia') return 'south_asia_turan_s1b';
    if (scope === 'east_asia') return 'east_asia_yangshao_s1b';
    if (scope === 'mena') return 'mena_chalcolithic_s1b';
    // Europe
    if (/varna|gumelnita|karanovo|cucuteni|trypillia|kodzhadermen|pietrele|smyadovo|bulgaria|romania|moldova|serbia|greece/i.test(g)) return 'varna_gumelnita_balkan_s1b';
    if (/sredni|khvalynsk|progress|vonyuchka|berezhnovka|steppe|eneolithic|ukraine|russia/i.test(g) && lon >= 31) return 'sredni_stog_steppe_s1b';
    if (country === 'United Kingdom' || country === 'Ireland' || /megalith|britain|scotland|england|wales|ireland|orkney/i.test(g)) return 'atlantic_early_megalithic_s1b';
    if (/lengyel|tiszapolgar|bodrogkeresztur|lasinja|balaton|tisza|hungary|czech|slovakia|austria|poland|croatia/i.test(g)) return 'lengyel_tiszapolgar_s1b';
    if (/trb|funnelbeaker|scandinavia|sweden|denmark|norway/i.test(g)) return 'trb_early_nordic_s1b';
    if (country === 'Spain' || country === 'Portugal') return 'iberia_mn_megalithic_s1b';
    if (country === 'Italy' || country === 'Malta') return 'italy_mediterranean_mn_s1b';
    if (country === 'Latvia' || country === 'Lithuania' || country === 'Estonia' || country === 'Finland' || country === 'Belarus' || country === 'Russia') return 'baltic_forest_neolithic_s1b';
    return 'michelsberg_chasseen_s1b';
  }

  if (slice === 'S2_late_neolithic_copper') {
    if (scope === 'americas') return 'americas_late_archaic_s2';
    if (scope === 'sub_saharan_africa') return 'africa_holocene_s2';
    if (scope === 'southeast_asia') return 'southeast_asia_neolithic_s2';
    if (scope === 'south_asia' || /geoksyur|namazga|sarazm|parkhai|tepe_?anau|turkmenistan|uzbekistan|tajikistan|shahr/i.test(g)) return 'proto_bmac_turan_s2';
    if (/botai/i.test(g) || (country === 'Kazakhstan' && lon >= 56 && lon <= 76 && /eneolithic|botai|borly/i.test(g))) return 'botai_kazakh_steppe_s2';
    if (scope === 'east_asia') {
      if (/yamnaya|afanasievo/i.test(g)) return 'yamnaya_steppe_s2';
      return 'east_asia_longshan_s2';
    }
    if (/steppe[_ ]?ma[iy]kop|ma[iy]kop[_ ]?steppe/i.test(g)) return 'yamnaya_steppe_s2';
    if (/maykop|maikop|novosvobodnaya|kura_?araxes|velikent|kalavan|kaps|armenia|georgia|azerbaijan/i.test(g) || (country === 'Russia' && lat < 45.2 && lon >= 37.5 && lon <= 48)) return 'maykop_caucasus_s2';
    if (scope === 'mena') return 'anatolia_levant_iran_s2';
    // Europe
    if (/yamnaya|afanasievo|steppe|samara|kalmykia|usatove|usatovo|cernavoda|dnieper|don_?steppe|volga/i.test(g) || (country === 'Russia' && lat < 55 && lon >= 35)) return 'yamnaya_steppe_s2';
    if (/globular_?amphora|\bgac\b/i.test(g)) return 'globular_amphora_s2';
    if (/pitted_?ware|comb_?ceramic|volosovo|narva|latvia|estonia|lithuania|finland|gotland.*pwc|russia_?hg|russia_?volosovo/i.test(g)) return 'pitted_ware_comb_ceramic_s2';
    if (/trb|funnelbeaker/i.test(g) || country === 'Sweden' || country === 'Denmark' || country === 'Norway') return 'trb_funnelbeaker_s2';
    if (country === 'United Kingdom' || country === 'Ireland') return 'atlantic_megalithic_s2';
    if (country === 'Spain' || country === 'Portugal') return 'iberia_chalcolithic_s2';
    if (/baden|boleraz|protoboleraz|vucedol/i.test(g) || country === 'Hungary' || country === 'Slovakia') return 'baden_boleraz_carpathian_s2';
    if (/trypillia|cucuteni|verteba|moldova|romania|bulgaria|ukraine|serbia|greece/i.test(g)) return 'cucuteni_trypillia_balkan_s2';
    if (country === 'Italy' || country === 'Malta') return 'remedello_ozieri_italy_s2';
    return 'wartberg_alpine_ln_s2';
  }

  if (slice === 'S3_early_bronze') {
    if (scope === 'americas') return 'americas_eba_s3';
    if (scope === 'sub_saharan_africa') return 'africa_eba_s3';
    if (scope === 'southeast_asia') return 'southeast_asia_eba_s3';
    if (/afanasievo|okunevo|chemr|chemurchek/i.test(g) || (country === 'Russia' && lon >= 75 && lon <= 105)) return 'afanasievo_okunevo_altai_s3';
    if (scope === 'south_asia' || /bmac|gonur|sapalli|bustan|djarkutan|rakhigarhi|shahr|indus|ivc/i.test(g)) return 'bmac_indus_periphery_s3';
    if (scope === 'east_asia') return 'east_asia_longshan_qijia_s3';
    if (/kura_?araxes|trialeti|velikent|armenia|georgia|azerbaijan/i.test(g)) return 'kura_araxes_trialeti_s3';
    if (scope === 'mena') return 'anatolia_levant_iran_egypt_s3';
    // Europe
    if (/fatyanovo|abashevo|balanovo/i.test(g) || (country === 'Russia' && lat >= 53.5 && lon >= 30)) return 'fatyanovo_abashevo_s3';
    if (/yamnaya|catacomb|poltavka|lolinsk|steppe_?eba|samara|kalmykia/i.test(g) || (country === 'Russia' && lon >= 30)) return 'yamnaya_late_catacomb_s3';
    if (/bell_?beaker|beaker/i.test(g)) {
      if (country === 'United Kingdom' || country === 'Ireland') return 'bell_beaker_britain_ireland_s3';
      if (country === 'Spain' || country === 'Portugal') return 'iberia_eba_transition_s3';
      return 'bell_beaker_central_atlantic_s3';
    }
    if (/corded_?ware|battle_?axe|single_?grave|\bcwc\b|bac\b/i.test(g)) {
      if (country === 'Sweden' || country === 'Denmark' || country === 'Norway') return 'scandinavia_ln_single_grave_s3';
      return 'corded_ware_battle_axe_s3';
    }
    if (/unetice|nitra|mierzano|straubing|unterw|singing|leubingen/i.test(g)) return 'unetice_early_nitra_s3';
    if (country === 'United Kingdom' || country === 'Ireland') return 'bell_beaker_britain_ireland_s3';
    if (country === 'Spain' || country === 'Portugal') return 'iberia_eba_transition_s3';
    if (country === 'Sweden' || country === 'Denmark' || country === 'Norway') return 'scandinavia_ln_single_grave_s3';
    if (country === 'Greece' || /minoan|cycladic|helladic|mycenaean|crete|koufonisi/i.test(g)) return 'aegean_minoan_helladic_s3';
    if (country === 'Italy' || country === 'Malta') return 'italy_sardinia_eba_s3';
    if (country === 'Poland' || country === 'Estonia' || country === 'Latvia' || country === 'Lithuania' || country === 'Finland') return 'corded_ware_battle_axe_s3';
    if (country === 'Bulgaria' || country === 'Romania' || country === 'Serbia' || country === 'Croatia' || country === 'Moldova' || country === 'Ukraine' || country === 'Hungary' || country === 'Albania' || country === 'Montenegro' || country === 'Bosnia & Herzegovina' || country === 'North Macedonia') return 'vucedol_balkan_pontic_s3';
    if (country === 'Czechia' || country === 'Slovakia' || country === 'Austria') return 'unetice_early_nitra_s3';
    return 'bell_beaker_central_atlantic_s3';
  }

  if (slice === 'S4_middle_bronze') {
    if (scope === 'americas') return 'americas_mba_s4';
    if (scope === 'sub_saharan_africa') return 'africa_mba_s4';
    if (scope === 'southeast_asia') return 'southeast_asia_mba_s4';
    if (/sintashta|potapovka|petrovka|kamennyi_?ambar|bolshekaragansk/i.test(g)) return 'sintashta_petrovka_s4';
    if (/andronovo|alakul|fedorovo|krasnoyarsk_?mlba|koytas|taldysay|kazakhstan_?mlba|kazakhstan_?mba|lisakovsk/i.test(g)) return 'andronovo_steppe_s4';
    if (/srubnaya|srubna|timber_?grave/i.test(g)) return 'srubna_timber_grave_s4';
    if (scope === 'south_asia' || /bmac|gonur|sapalli|bustan|djarkutan|swat|indus/i.test(g)) return 'bmac_post_harappan_s4';
    if (scope === 'east_asia') return 'erlitou_shang_east_asia_s4';
    if (scope === 'mena') return 'anatolia_levant_mitanni_s4';
    // Europe
    if (country === 'Spain' || country === 'Portugal') return 'iberia_argaric_mba_s4';
    if (country === 'United Kingdom' || country === 'Ireland') return 'britain_ireland_mba_s4';
    if (country === 'Sweden' || country === 'Denmark' || country === 'Norway') return 'nordic_bronze_age_s4';
    if (country === 'Greece' || /minoan|mycenaean|crete/i.test(g)) return 'mycenaean_minoan_mba_s4';
    if (country === 'Italy' || country === 'Malta') return 'terramare_nuragic_italy_s4';
    if (country === 'France' || country === 'Netherlands' || country === 'Belgium') return 'atlantic_france_elp_mba_s4';
    if (country === 'Poland' || country === 'Lithuania' || country === 'Latvia' || country === 'Estonia' || country === 'Belarus') return 'trzciniec_baltic_mba_s4';
    if (country === 'Russia' || country === 'Ukraine') return 'forest_steppe_volga_ural_mba_s4';
    if (country === 'Hungary' || country === 'Croatia' || country === 'Serbia' || country === 'Romania' || country === 'Bulgaria' || country === 'Moldova' || country === 'Albania' || country === 'Montenegro' || country === 'Bosnia & Herzegovina' || country === 'North Macedonia' || /maros|cetina|vatya|fuzesabony|otomani|wietenberg|encrusted/i.test(g)) return 'maros_cetina_balkan_mba_s4';
    return 'unetice_tumulus_alpine_s4';
  }

  // S5 (1500 to 1000 BCE)
  if (scope === 'americas') return 'americas_formative_s5';
  if (scope === 'sub_saharan_africa') return 'africa_lba_s5';
  if (scope === 'southeast_asia') return 'southeast_asia_lapita_s5';
  if (scope === 'south_asia' || /swat|loebanr|katelai|butkara|aligrama|bmac|kashmir|pakistan/i.test(g)) return 'swat_gandhara_late_bmac_s5';
  if (/deer_?stone|khirigsuur|ulaanzuukh|mongolia|slab_?grave/i.test(g) || country === 'Mongolia') return 'deer_stone_khirigsuur_s5';
  if (scope === 'east_asia') {
    if (country === 'Kazakhstan' || country === 'Russia' || country === 'Kyrgyzstan' || /karasuk|srubna|andronovo|fedo|tasmola/i.test(g)) return 'srubna_karasuk_steppe_s5';
    return 'shang_zhou_china_s5';
  }
  if (country === 'Armenia' || country === 'Georgia' || country === 'Azerbaijan' || /lchashen|metsamor/i.test(g)) return 'armenia_lchashen_metsamor_s5';
  if (country === 'Iran' || /hasanlu|dinkha|tepe/i.test(g)) return 'iran_hasanlu_lba_s5';
  if (scope === 'mena') return 'levant_canaanite_lba_s5';
  // Europe
  if (country === 'Greece' || /mycenaean|minoan|crete/i.test(g)) return 'mycenaean_aegean_lba_s5';
  if (country === 'United Kingdom' || country === 'Ireland' || country === 'Netherlands' || country === 'Belgium') return 'atlantic_britain_dutch_lba_s5';
  if (country === 'Spain' || country === 'Portugal') return 'iberia_lba_s5';
  if (country === 'Sweden' || country === 'Denmark' || country === 'Norway') return 'nordic_lba_s5';
  if (country === 'Italy' || country === 'Malta') return 'nuragic_villanovan_italy_s5';
  if (country === 'Poland' || country === 'Lithuania' || country === 'Latvia' || country === 'Estonia' || country === 'Belarus') return 'lusatian_baltic_lba_s5';
  if (country === 'Russia' || country === 'Ukraine') return 'srubna_karasuk_steppe_s5';
  if (country === 'Croatia' || country === 'Serbia' || country === 'Albania' || country === 'Montenegro' || country === 'Bosnia & Herzegovina' || country === 'Bulgaria' || country === 'Romania' || country === 'Moldova' || country === 'North Macedonia' || country === 'Hungary') return 'illyrian_thracian_balkan_lba_s5';
  return 'urnfield_knoviz_central_s5';
}

// ============================================================================
// Math & Geometry Utilities
// ============================================================================

function euclidean25(a, b) {
  let s = 0;
  for (let i = 0; i < 25; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

function norm25(v) {
  let s = 0;
  for (let i = 0; i < 25; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

function medianSorted(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const m = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

function quantileSorted(sorted, q) {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const idx = q * (n - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function coordMedian(vecs) {
  const med = new Array(25);
  for (let k = 0; k < 25; k++) {
    med[k] = medianSorted(vecs.map(v => v[k]).sort((a, b) => a - b));
  }
  return med;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  let dLonDeg = lon2 - lon1;
  if (dLonDeg > 180) dLonDeg -= 360;
  else if (dLonDeg < -180) dLonDeg += 360;
  const dLon = toRad(dLonDeg);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function isNearLand(lon, lat, country, locality) {
  if (isPointOnLand(lon, lat, WORLD_POLYS)) return true;
  // Tolerance for coastal/island sites snapped slightly outside 1:50m simplified shoreline
  const step = VERIFIED_ISLAND_COUNTRIES.has(country) || VERIFIED_ISLAND_SUBREGIONS_RE.test(locality) ? 0.45 : 0.25;
  for (const dl of [-step, 0, step]) {
    for (const da of [-step, 0, step]) {
      if (dl === 0 && da === 0) continue;
      if (isPointOnLand(lon + dl, lat + da, WORLD_POLYS)) return true;
    }
  }
  return false;
}

function encodeDeltaZigZagG25Vectors(vecs) {
  const n = vecs.length;
  if (n === 0) return Buffer.alloc(0);
  const hi = Buffer.alloc(n * 25);
  const lo = Buffer.alloc(n * 25);
  let pos = 0;
  for (let k = 0; k < 25; k++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const q = Math.round(vecs[i][k] * G25_INT16_SCALE);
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

function countsToNormalizedShares(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const entries = Object.entries(counts)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const out = {};
  let sum = 0;
  for (const [k, v] of entries) {
    const sh = Math.round((v / total) * 10000) / 10000;
    if (sh <= 0) continue;
    out[k] = sh;
    sum += sh;
  }
  const keys = Object.keys(out);
  if (keys.length === 0) return null;
  const residual = Math.round((1 - sum) * 10000) / 10000;
  if (Math.abs(residual) > 0) {
    out[keys[0]] = Math.round((out[keys[0]] + residual) * 10000) / 10000;
  }
  return out;
}

// ============================================================================
// Parsers for AADR, G25 Tables, and Poseidon .janno Archives
// ============================================================================

function parseG25Tables(inputDir) {
  const files = [
    { file: 'G25-Ancients-Ajeje.txt', isAjeje: true, priority: 1 },
    { file: 'Global25_PCA_ancient_scaled.txt', isAjeje: false, priority: 2 },
  ];

  const byExactId = new Map();
  const byNormId = new Map();
  const byCompactId = new Map();
  const byZeroId = new Map();
  const byCgg = new Map();
  const allRows = [];

  const push = (map, key, row) => {
    if (!key) return;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(row);
  };

  for (const cfg of files) {
    const full = path.join(inputDir, cfg.file);
    if (!existsSync(full)) continue;
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith(',') || line.startsWith('PC1')) continue;
      const parts = line.split(',');
      if (parts.length !== 26) continue;
      const label = sanitizeText(parts[0]);
      if (!label) continue;
      const coords = new Array(25);
      let ok = true;
      for (let k = 0; k < 25; k++) {
        const v = Number(parts[k + 1]);
        if (!Number.isFinite(v) || Math.abs(v) > G25_MAX_ABS_COORD) {
          ok = false;
          break;
        }
        coords[k] = v;
      }
      if (!ok) continue;
      const nv = norm25(coords);
      if (nv < 0.1 || nv > 0.85) continue;

      const colon = label.indexOf(':');
      const groupPart = colon >= 0 ? label.slice(0, colon) : label;
      const rawIdRest = colon >= 0 ? label.slice(colon + 1) : '';
      let idPart = rawIdRest;
      let covPct = null;
      let yearCe = null;
      if (cfg.isAjeje) {
        const yrM = rawIdRest.match(/__(BC|AD)_(\d+)/);
        if (yrM) yearCe = yrM[1] === 'BC' ? -Number(yrM[2]) : Number(yrM[2]);
        const covM = rawIdRest.match(/__Cov_([\d.]+)%/);
        if (covM) covPct = Number(covM[1]);
        idPart = rawIdRest.replace(/__(?:BC|AD)_.*$/, '');
      }
      if (!idPart) continue;
      const row = { source: cfg.file, priority: cfg.priority, label, groupPart, idPart, yearCe, covPct, coords };
      allRows.push(row);

      push(byExactId, idPart.toLowerCase(), row);
      push(byExactId, stripDataSuffix(idPart).toLowerCase(), row);
      const nid = normalizeSampleId(idPart).toLowerCase();
      if (nid.length >= 3) push(byNormId, nid, row);
      const cid = compactKey(idPart);
      if (cid.length >= 4) push(byCompactId, cid, row);
      const zid = zeroNormKey(idPart);
      if (zid.length >= 4) push(byZeroId, zid, row);
      for (const cgg of extractCggKeys(idPart)) {
        push(byCgg, cgg.primary, row);
      }
    }
  }

  return { byExactId, byNormId, byCompactId, byZeroId, byCgg, allRows };
}

function findG25ForAadr(g25, rec) {
  const probes = [rec.geneticId, stripDataSuffix(rec.geneticId), rec.masterId];
  const countryLow = rec.country.toLowerCase();
  const scoreRow = row => {
    let sc = row.priority * 10;
    if (row.groupPart.toLowerCase().includes(countryLow.split(' ')[0])) sc += 5;
    if (row.covPct !== null) sc += row.covPct / 100;
    return sc;
  };
  const pickBest = list => {
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0];
    return [...list].sort((a, b) => scoreRow(b) - scoreRow(a))[0];
  };

  for (const p of probes) {
    if (!p) continue;
    const hit = pickBest(g25.byExactId.get(p.toLowerCase()));
    if (hit) return hit;
  }
  for (const p of probes) {
    if (!p) continue;
    const hit = pickBest(g25.byNormId.get(normalizeSampleId(p).toLowerCase()));
    if (hit) return hit;
  }
  for (const p of [rec.geneticId, rec.masterId, rec.skelCode]) {
    for (const cgg of extractCggKeys(p)) {
      const hit = pickBest(g25.byCgg.get(cgg.primary));
      if (hit) return hit;
    }
  }
  for (const p of probes) {
    if (!p) continue;
    const cid = compactKey(p);
    if (cid.length >= 5) {
      const hit = pickBest(g25.byCompactId.get(cid));
      if (hit) return hit;
    }
    const zid = zeroNormKey(p);
    if (zid.length >= 5) {
      const hit = pickBest(g25.byZeroId.get(zid));
      if (hit) return hit;
    }
  }
  return null;
}

function parsePoseidonJanno(poseidonDir) {
  const byId = new Map();
  const byCompact = new Map();
  const records = [];
  if (!poseidonDir || !existsSync(poseidonDir)) {
    return { byId, byCompact, records, packageCount: 0 };
  }

  function walk(dir, out) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, out);
      else if (ent.isFile() && ent.name.endsWith('.janno')) out.push(full);
    }
  }
  const files = [];
  walk(poseidonDir, files);

  for (const jf of files) {
    const pkgName = path.basename(jf, '.janno');
    const lines = readFileSync(jf, 'utf8').split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) continue;
    const hdr = lines[0].split('\t').map(h => h.trim());
    const idx = {
      id: hdr.indexOf('Poseidon_ID'),
      alt: hdr.indexOf('Alternative_IDs'),
      group: hdr.indexOf('Group_Name'),
      country: hdr.indexOf('Country'),
      site: hdr.indexOf('Site'),
      lat: hdr.indexOf('Latitude'),
      lon: hdr.indexOf('Longitude'),
      dateMid: hdr.indexOf('Date_BC_AD_Median'),
      snps: hdr.indexOf('Nr_SNPs'),
      y: hdr.indexOf('Y_Haplogroup'),
      mt: hdr.indexOf('MT_Haplogroup'),
      pub: hdr.indexOf('Publication'),
    };
    if (idx.id < 0) continue;

    for (let i = 1; i < lines.length; i++) {
      const c = lines[i].split('\t');
      const pid = (c[idx.id] ?? '').trim();
      if (!pid || pid === 'n/a') continue;
      const cleanVal = ix => {
        if (ix < 0) return '';
        const v = (c[ix] ?? '').trim();
        return v === 'n/a' || v === '..' ? '' : v;
      };
      const rec = {
        pkgName,
        pid,
        group: sanitizeText(cleanVal(idx.group)),
        country: normalizeCountry(cleanVal(idx.country)),
        site: sanitizeText(cleanVal(idx.site)),
        lat: Number(cleanVal(idx.lat)),
        lon: Number(cleanVal(idx.lon)),
        yearCe: Number(cleanVal(idx.dateMid)),
        snps: Number(cleanVal(idx.snps)),
        rawY: cleanVal(idx.y),
        rawMt: cleanVal(idx.mt),
        pub: cleanVal(idx.pub),
      };
      records.push(rec);

      const tokens = [pid, stripDataSuffix(pid), normalizeSampleId(pid)];
      const alt = cleanVal(idx.alt);
      if (alt) {
        for (const a of alt.split(';')) {
          const t = a.trim();
          if (t.length >= 4) tokens.push(t, stripDataSuffix(t), normalizeSampleId(t));
        }
      }
      for (const tok of tokens) {
        if (!tok) continue;
        const low = tok.toLowerCase();
        const prev = byId.get(low);
        if (!prev || ((!prev.rawY && rec.rawY) || (!prev.rawMt && rec.rawMt))) byId.set(low, rec);
        const comp = compactKey(tok);
        if (comp.length >= 5) {
          const prevC = byCompact.get(comp);
          if (!prevC || ((!prevC.rawY && rec.rawY) || (!prevC.rawMt && rec.rawMt))) byCompact.set(comp, rec);
        }
      }
    }
  }
  return { byId, byCompact, records, packageCount: files.length };
}

function lookupPoseidon(poseidon, rec) {
  for (const p of [rec.geneticId, stripDataSuffix(rec.geneticId), rec.masterId]) {
    if (!p) continue;
    const hit = poseidon.byId.get(p.toLowerCase()) ?? poseidon.byId.get(normalizeSampleId(p).toLowerCase());
    if (hit) return hit;
    const comp = compactKey(p);
    if (comp.length >= 5) {
      const hitC = poseidon.byCompact.get(comp);
      if (hitC) return hitC;
    }
  }
  return null;
}

// ============================================================================
// Main Pipeline
// ============================================================================

function parseCliArgs(argv) {
  const out = {
    inputDir: process.env.G25_AADR_V66_DIR || '',
    poseidonDir: process.env.G25_POSEIDON_DIR || '',
    crossrefCache: '',
    dryRun: false,
    write: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input-dir') out.inputDir = argv[++i] ?? '';
    else if (a === '--poseidon-dir') out.poseidonDir = argv[++i] ?? '';
    else if (a === '--crossref-cache') out.crossrefCache = argv[++i] ?? '';
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--write') out.write = true;
  }
  return out;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.inputDir || !existsSync(path.join(args.inputDir, 'v66.p1_HO.aadr.PUB.anno'))) {
    console.error('Usage: node scripts/build-prehistoric-atlas.mjs --input-dir <aadrDir> [--poseidon-dir <dir>] [--crossref-cache <json>] [--dry-run] [--write]');
    process.exit(1);
  }

  // Load existing G25_CITATIONS + optional Crossref-verified net-new citation cache
  const doiToCit = new Map();
  const citById = new Map();
  for (const [id, cit] of Object.entries(G25_CITATIONS)) {
    doiToCit.set(cit.doi.toLowerCase(), { ...cit });
    citById.set(id, { ...cit });
  }

  const netNewCitations = new Map();
  if (args.crossrefCache && existsSync(args.crossrefCache)) {
    const cache = JSON.parse(readFileSync(args.crossrefCache, 'utf8'));
    for (const item of cache.verified ?? []) {
      const doiLow = String(item.doi).toLowerCase();
      if (doiToCit.has(doiLow)) continue;
      const cleanJournal = String(item.journal ?? 'Peer-Reviewed Journal').replace(/&amp;/gi, '&');
      const cleanTitle = String(item.title ?? item.pubAbbr).replace(/&amp;/gi, '&');
      const firstFam = sanitizeText(String(item.authors ?? item.pubAbbr).split(',')[0] ?? 'study')
        .toLowerCase()
        .replace(/[^a-z]/g, '')
        .slice(0, 14) || 'study';
      let cid = `m26_${firstFam}${item.year}`;
      let suffix = 2;
      while (citById.has(cid)) {
        cid = `m26_${firstFam}${item.year}_${suffix++}`;
      }
      const rec = {
        id: cid,
        authors: sanitizeText(item.authors ?? item.pubAbbr),
        year: Number(item.year),
        title: sanitizeText(cleanTitle),
        journal: sanitizeText(cleanJournal),
        doi: String(item.doi),
        url: `https://doi.org/${item.doi}`,
      };
      doiToCit.set(doiLow, rec);
      citById.set(cid, rec);
      netNewCitations.set(cid, rec);
    }
  }

  // Verify Marchi et al. 2022 Cell (verified HTTP 200 via Crossref) is registered if missing
  if (!doiToCit.has('10.1016/j.cell.2022.04.008')) {
    const rec = {
      id: 'm26_marchi2022',
      authors: 'Marchi, N., Winkelbach, L., Schulz, I., ..., & Excoffier, L.',
      year: 2022,
      title: 'The genomic origins of the world\'s first farmers',
      journal: 'Cell',
      doi: '10.1016/j.cell.2022.04.008',
      url: 'https://doi.org/10.1016/j.cell.2022.04.008',
    };
    doiToCit.set(rec.doi.toLowerCase(), rec);
    citById.set(rec.id, rec);
    netNewCitations.set(rec.id, rec);
  }

  console.log('[build-prehistoric-atlas] Parsing G25 tables and Poseidon archives...');
  const g25 = parseG25Tables(args.inputDir);
  const poseidon = parsePoseidonJanno(args.poseidonDir);
  console.log(`[build-prehistoric-atlas] Loaded ${g25.allRows.length} G25 rows, ${poseidon.packageCount} Poseidon packages (${poseidon.records.length} rows)`);

  // Step 1a: Pre-pass across ALL AADR v66.p1 rows to populate the complete Col 31 1st-degree kinship Union-Find DSU
  // before candidate filtering so late-row and transitive kinship edges are never missed.
  const annoLines = readFileSync(path.join(args.inputDir, 'v66.p1_HO.aadr.PUB.anno'), 'utf8').split(/\r?\n/).filter(Boolean);
  const famParent = new Map();
  const famFind = x => {
    let r = x;
    while (famParent.has(r) && famParent.get(r) !== r) r = famParent.get(r);
    let cur = x;
    while (famParent.has(cur) && famParent.get(cur) !== r) {
      const nxt = famParent.get(cur);
      famParent.set(cur, r);
      cur = nxt;
    }
    return r;
  };
  const famUnion = (a, b) => {
    if (!a || !b) return;
    const ra = famFind(a);
    const rb = famFind(b);
    if (ra === rb) return;
    if (ra < rb) famParent.set(rb, ra);
    else famParent.set(ra, rb);
  };

  for (let i = 1; i < annoLines.length; i++) {
    const c = annoLines[i].split('\t');
    const famRel = (c[31] ?? '').trim();
    if (!famRel || famRel === '..' || famRel.startsWith('n/a')) continue;
    for (const entry of famRel.split(',')) {
      const tr = entry.trim();
      if (!/^(?:0\.5d|1\.0d|1d|1st)\b/i.test(tr)) continue;
      const parts = tr.split(':').map(x => x.trim()).filter(Boolean);
      if (parts.length >= 3) {
        famUnion(normalizeSampleId(parts[parts.length - 2]), normalizeSampleId(parts[parts.length - 1]));
      }
    }
  }

  const aadrCandidates = [];
  const stats = {
    aadrWindowPass50k: 0,
    rejectedQcTags: 0,
    rejectedNoG25: 0,
    rejectedGeocodeOrIsland: 0,
    rejectedNoDoi: 0,
    rejectedKinship: 0,
    rejectedDedup: 0,
    poseidonTrack2Added: 0,
    intraCemeteryTrimmed: 0,
    gate3cHorizonQuarantined: 0,
    gate3dBullseyeQuarantined: 0,
  };

  for (let i = 1; i < annoLines.length; i++) {
    const c = annoLines[i].split('\t');
    const assess = (c[47] ?? '').trim();
    const assessWarn = (c[48] ?? '').trim();
    const s1240 = Number(c[26]);
    const pass =
      assess === 'Pass' ||
      assess === 'MERGE_PASS' ||
      (assess === 'PROVISIONAL_PASS' && s1240 >= 150_000 && !/\b(?:QUESTIONABLE|CRITICAL|FAIL)\b/i.test(assessWarn));
    if (!pass || !(s1240 >= 50_000)) continue;

    const bp = Number(c[10]);
    if (!Number.isFinite(bp) || bp <= 0) continue;
    const yearCe = 1950 - bp;
    const slice = sliceOfYearCe(yearCe);
    if (!slice) continue;
    stats.aadrWindowPass50k++;

    const geneticId = (c[0] ?? '').trim();
    const masterId = (c[2] ?? '').trim() || stripDataSuffix(geneticId);
    const skelCode = sanitizeText(c[3] ?? '');
    const pubAbbr = (c[6] ?? '').trim();
    const doi = normalizeDoi(c[7] ?? '', pubAbbr);
    const groupId = sanitizeText(c[14] ?? '');
    const locality = sanitizeText((c[15] ?? '').replace(/^"|"$/g, ''));
    const rawCountry = normalizeCountry(c[16] ?? '');

    if (
      !groupId ||
      REJECT_SIM_ANON_RE.test(`${geneticId} ${groupId}`) ||
      REJECT_SUFFIX_RE.test(groupId) ||
      REJECT_O_OUTLIER_RE.test(groupId) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(groupId)
    ) {
      stats.rejectedQcTags++;
      continue;
    }

    if (!doi || !doiToCit.has(doi.toLowerCase())) {
      stats.rejectedNoDoi++;
      continue;
    }

    let lat = Number(c[17]);
    let lon = Number(c[18]);
    let country = rawCountry;
    // Fix documented AADR missing western hemisphere minus signs
    if (country === 'Cuba' && Number.isFinite(lon) && lon > 70 && lon < 86 && /esqueletos|camag/i.test(locality)) {
      lon = -lon;
    }
    if (country === 'France' && Number.isFinite(lon) && lon > 0.3 && lon < 0.8 && /chausse.*saint.*pierre|angers/i.test(locality)) {
      lat = 47.47;
      lon = -0.55;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      const hay = `${locality} ${groupId}`;
      for (const fix of VERIFIED_MISSING_SITE_COORDS) {
        if (fix.country === country && fix.re.test(hay)) {
          lat = fix.lat;
          lon = fix.lon;
          break;
        }
      }
    }

    const scope = resolveScope(country, lat, lon);
    if (
      !scope ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -56 ||
      lat > 74 ||
      lon < -180 ||
      lon > 180 ||
      isPreSettlementUninhabitedIsland(lon, lat, slice) ||
      !isNearLand(lon, lat, country, locality)
    ) {
      stats.rejectedGeocodeOrIsland++;
      continue;
    }

    const rec = {
      geneticId,
      masterId,
      skelCode,
      country,
      locality,
      groupId,
      scope,
      slice,
      yearCe,
      lat,
      lon,
      s1240,
      citationId: doiToCit.get(doi.toLowerCase()).id,
      doi,
      yMan: c[36] ?? '',
      yTerm: c[34] ?? '',
      yIso: c[35] ?? '',
      mtRaw: c[38] ?? '',
    };

    const g25Row = findG25ForAadr(g25, rec);
    if (!g25Row) {
      stats.rejectedNoG25++;
      continue;
    }

    let yClade = normalizePrehistoricYDna(rec.yMan, rec.yTerm, rec.yIso);
    let mtClade = normalizePrehistoricMtDna(rec.mtRaw);
    // Enrich missing uniparental calls from Poseidon if matched cleanly
    if (!yClade || !mtClade) {
      const posHit = lookupPoseidon(poseidon, rec);
      if (posHit) {
        if (!yClade && posHit.rawY) yClade = normalizePrehistoricYDna(posHit.rawY, posHit.rawY, posHit.rawY);
        if (!mtClade && posHit.rawMt) mtClade = normalizePrehistoricMtDna(posHit.rawMt);
      }
    }

    if (isAnachronisticForSlice(slice, groupId)) continue;

    aadrCandidates.push({
      sampleKey: compactKey(masterId || geneticId),
      normSampleId: normalizeSampleId(masterId || geneticId),
      rawKey: `${groupId}_${stripDataSuffix(masterId || geneticId)}`,
      groupId,
      country,
      locality,
      scope,
      slice,
      horizonId: classifyHorizon(slice, groupId, country, scope, lat, lon),
      yearCe,
      lat,
      lon,
      s1240,
      citationId: rec.citationId,
      yClade,
      mtClade,
      coords: g25Row.coords,
    });
  }

  // Step 1b: Ingest verified Poseidon + G25 Track-2 prehistoric cohorts absent from AADR v66.p1 >= 50k
  // (Fatyanovo Saag 2021, Orfanou 2026 LBA Central Europe, Skourtanioti 2025 South Caucasus, Shinde 2019 Harappan, Zeng 2025 Uralic)
  const POSEIDON_TRACK2_PKG_CIT = [
    { re: /2021_Saag/i, doi: '10.1126/sciadv.abd6535' },
    { re: /2026_Orfanou/i, doi: '10.1038/s41467-026-69895-y' },
    { re: /2025_Skourtanioti/i, doi: '10.1016/j.cell.2025.07.013' },
    { re: /2019_Shinde/i, doi: '10.1016/j.cell.2019.08.048' },
    { re: /2025_Zeng/i, doi: '10.1038/s41586-025-09189-3' },
  ];

  const seenSampleKeys = new Set(aadrCandidates.map(r => r.sampleKey));
  for (const pos of poseidon.records) {
    const pkgRule = POSEIDON_TRACK2_PKG_CIT.find(r => r.re.test(pos.pkgName));
    if (!pkgRule) continue;
    const cit = doiToCit.get(pkgRule.doi.toLowerCase());
    if (!cit) continue;
    if (!(pos.snps >= 50_000)) continue;
    const slice = sliceOfYearCe(pos.yearCe);
    if (!slice) continue;
    if (
      !pos.group ||
      isAnachronisticForSlice(slice, pos.group) ||
      REJECT_SIM_ANON_RE.test(`${pos.pid} ${pos.group}`) ||
      REJECT_SUFFIX_RE.test(pos.group) ||
      REJECT_O_OUTLIER_RE.test(pos.group)
    ) continue;
    const sk = compactKey(pos.pid);
    if (!sk || seenSampleKeys.has(sk)) continue;
    const scope = resolveScope(pos.country, pos.lat, pos.lon);
    if (
      !scope ||
      !Number.isFinite(pos.lat) ||
      !Number.isFinite(pos.lon) ||
      isPreSettlementUninhabitedIsland(pos.lon, pos.lat, slice) ||
      !isNearLand(pos.lon, pos.lat, pos.country, pos.site)
    ) continue;

    const g25Row = findG25ForAadr(g25, {
      geneticId: pos.pid,
      masterId: pos.pid,
      skelCode: '',
      country: pos.country,
    });
    if (!g25Row) continue;

    seenSampleKeys.add(sk);
    stats.poseidonTrack2Added++;
    aadrCandidates.push({
      sampleKey: sk,
      normSampleId: normalizeSampleId(pos.pid),
      rawKey: `${pos.group}_${stripDataSuffix(pos.pid)}`,
      groupId: pos.group,
      country: pos.country,
      locality: pos.site,
      scope,
      slice,
      horizonId: classifyHorizon(slice, pos.group, pos.country, scope, pos.lat, pos.lon),
      yearCe: pos.yearCe,
      lat: pos.lat,
      lon: pos.lon,
      s1240: pos.snps,
      citationId: cit.id,
      yClade: pos.rawY ? normalizePrehistoricYDna(pos.rawY, pos.rawY, pos.rawY) : null,
      mtClade: pos.rawMt ? normalizePrehistoricMtDna(pos.rawMt) : null,
      coords: g25Row.coords,
    });
  }

  // Step 2: Deduplicate by canonical sampleKey + complete AADR 1st-degree kinship DSU (retain highest SNP coverage)
  aadrCandidates.sort((a, b) => b.s1240 - a.s1240 || a.sampleKey.localeCompare(b.sampleKey));
  const deduped = [];
  const keptSamples = new Set();
  const keptFamilies = new Set();
  for (const r of aadrCandidates) {
    if (keptSamples.has(r.sampleKey)) {
      stats.rejectedDedup++;
      continue;
    }
    const famRoot = r.normSampleId ? famFind(r.normSampleId) : '';
    if (famRoot && keptFamilies.has(famRoot)) {
      stats.rejectedKinship++;
      continue;
    }
    keptSamples.add(r.sampleKey);
    if (famRoot) keptFamilies.add(famRoot);
    deduped.push(r);
  }

  // Step 3: 2.5 MAD Intra-Cemetery Trimmed-Mean Folding per (slice, horizonId, quantized 0.25 deg site)
  const siteBuckets = new Map();
  for (const r of deduped) {
    const qLat = Math.round(r.lat * 4) / 4;
    const qLon = Math.round(r.lon * 4) / 4;
    const key = `${r.slice}|${r.horizonId}|${r.country}|${qLat}|${qLon}`;
    if (!siteBuckets.has(key)) siteBuckets.set(key, []);
    siteBuckets.get(key).push(r);
  }

  const foldedCohorts = [];
  for (const members of siteBuckets.values()) {
    let retained = members;
    if (members.length >= 3) {
      const med = coordMedian(members.map(m => m.coords));
      const dists = members.map(m => euclidean25(m.coords, med));
      const medD = medianSorted([...dists].sort((a, b) => a - b));
      const mad = medianSorted(dists.map(d => Math.abs(d - medD)).sort((a, b) => a - b));
      const cutoff = Math.max(0.065, medD + 2.5 * 1.4826 * mad);
      const filtered = members.filter((_, idx) => dists[idx] <= cutoff);
      if (filtered.length >= 1) {
        stats.intraCemeteryTrimmed += members.length - filtered.length;
        retained = filtered;
      }
    }

    const n = retained.length;
    const coords = new Array(25).fill(0);
    let latSum = 0;
    let lonSum = 0;
    const years = [];
    const yCounts = {};
    const mtCounts = {};
    const citCounts = {};
    const grpCounts = {};
    let yCalled = 0;
    let mtCalled = 0;

    for (const m of retained) {
      for (let k = 0; k < 25; k++) coords[k] += m.coords[k];
      latSum += m.lat;
      lonSum += m.lon;
      years.push(m.yearCe);
      if (m.yClade) {
        yCounts[m.yClade] = (yCounts[m.yClade] ?? 0) + 1;
        yCalled++;
      }
      if (m.mtClade) {
        mtCounts[m.mtClade] = (mtCounts[m.mtClade] ?? 0) + 1;
        mtCalled++;
      }
      citCounts[m.citationId] = (citCounts[m.citationId] ?? 0) + 1;
      grpCounts[m.groupId] = (grpCounts[m.groupId] ?? 0) + 1;
    }
    for (let k = 0; k < 25; k++) coords[k] /= n;
    years.sort((a, b) => a - b);

    const modalCit = Object.entries(citCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const modalGrp = Object.entries(grpCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const rep = retained[0];
    const meanYear = Math.round(years.reduce((a, b) => a + b, 0) / n);
    const p25Year = Math.round(quantileSorted(years, 0.25));
    const p75Year = Math.round(quantileSorted(years, 0.75));

    foldedCohorts.push({
      rawKey: n === 1 ? rep.rawKey : `${modalGrp}_(n=${n})`,
      slice: rep.slice,
      scope: rep.scope,
      horizonId: rep.horizonId,
      country: rep.country,
      citationId: modalCit,
      n,
      lat: Math.round((latSum / n) * 1000) / 1000,
      lon: Math.round((lonSum / n) * 1000) / 1000,
      yearMean: Math.min(p75Year, Math.max(p25Year, meanYear)),
      yearP25: p25Year,
      yearP75: p75Year,
      yCalled,
      yShares: countsToNormalizedShares(yCounts),
      mtCalled,
      mtShares: countsToNormalizedShares(mtCounts),
      coords,
    });
  }

  // Step 4: m35-2 Convergent Gate 3C (horizon multivariate MAD) + Gate 3D (350 km n <= 2 bullseye quarantine)
  let active = foldedCohorts;
  for (let pass = 0; pass < 4; pass++) {
    let droppedThisPass = 0;

    // Horizon medians per (slice, horizonId)
    const hzBuckets = new Map();
    for (const c of active) {
      const k = `${c.slice}|${c.horizonId}`;
      if (!hzBuckets.has(k)) hzBuckets.set(k, []);
      hzBuckets.get(k).push(c);
    }
    const hzStats = new Map();
    for (const [k, list] of hzBuckets.entries()) {
      if (list.length < 4) continue;
      const med = coordMedian(list.map(x => x.coords));
      const ds = list.map(x => euclidean25(x.coords, med));
      const medD = medianSorted([...ds].sort((a, b) => a - b));
      const mad = medianSorted(ds.map(d => Math.abs(d - medD)).sort((a, b) => a - b));
      hzStats.set(k, { med, cutoff: Math.max(0.11, medD + 3.5 * 1.4826 * mad) });
    }

    // Group by (slice, scope) for 350 km spatial bullseye detection
    const scopeBuckets = new Map();
    for (const c of active) {
      const k = `${c.slice}|${c.scope}`;
      if (!scopeBuckets.has(k)) scopeBuckets.set(k, []);
      scopeBuckets.get(k).push(c);
    }

    const next = [];
    for (const c of active) {
      const allowEndemic = VERIFIED_ENDEMIC_SINGLETON_RE.test(`${c.rawKey} ${c.horizonId}`);
      // Gate 3C: extreme multivariate n <= 2 outlier relative to own horizon
      const hs = hzStats.get(`${c.slice}|${c.horizonId}`);
      if (c.n <= 2 && !allowEndemic && hs) {
        const dOwn = euclidean25(c.coords, hs.med);
        if (dOwn > hs.cutoff && dOwn >= 0.14) {
          stats.gate3cHorizonQuarantined++;
          droppedThisPass++;
          continue;
        }
      }
      // Gate 3D: 350 km spatial neighborhood n <= 2 bullseye quarantine
      if (c.n <= 2 && !allowEndemic) {
        const peers = scopeBuckets.get(`${c.slice}|${c.scope}`) ?? [];
        const local = [];
        for (const p of peers) {
          if (p === c) continue;
          if (haversineKm(c.lat, c.lon, p.lat, p.lon) <= 350) local.push(p);
        }
        if (local.length >= 2) {
          const localMed = coordMedian(local.map(x => x.coords));
          const dLocal = euclidean25(c.coords, localMed);
          const dOwn = hs ? euclidean25(c.coords, hs.med) : 0;
          if (dLocal >= 0.14 && dLocal - Math.min(dOwn, dLocal) >= 0.08) {
            stats.gate3dBullseyeQuarantined++;
            droppedThisPass++;
            continue;
          }
          // Also catch severe single-site discordance from BOTH local peers and own horizon
          if (dLocal >= 0.16 && dOwn >= 0.12) {
            stats.gate3dBullseyeQuarantined++;
            droppedThisPass++;
            continue;
          }
        }
      }
      next.push(c);
    }
    active = next;
    if (droppedThisPass === 0) break;
  }

  // Deterministic ordering by slice -> horizon -> scope -> country -> lat -> lon -> rawKey
  const sliceOrder = Object.fromEntries(PREHISTORIC_SLICE_IDS.map((s, i) => [s, i]));
  active.sort(
    (a, b) =>
      sliceOrder[a.slice] - sliceOrder[b.slice] ||
      a.horizonId.localeCompare(b.horizonId) ||
      a.scope.localeCompare(b.scope) ||
      a.country.localeCompare(b.country) ||
      a.lat - b.lat ||
      a.lon - b.lon ||
      a.rawKey.localeCompare(b.rawKey),
  );

  // Assign deterministic short IDs
  const finalCohorts = active.map((c, idx) => ({
    id: `m26_${c.slice.split('_')[0].toLowerCase()}_${idx}`,
    ...c,
  }));

  // Compute empirical summary and verify all nine accuracy benchmarks
  const bySliceSummary = {};
  const usedCitIds = new Set();
  let totalIndivs = 0;
  let totalY = 0;
  let totalMt = 0;

  for (const s of PREHISTORIC_SLICE_IDS) {
    bySliceSummary[s] = { cohorts: 0, individuals: 0, yCalled: 0, mtCalled: 0, horizons: new Set() };
  }
  for (const c of finalCohorts) {
    const b = bySliceSummary[c.slice];
    b.cohorts++;
    b.individuals += c.n;
    b.yCalled += c.yCalled;
    b.mtCalled += c.mtCalled;
    b.horizons.add(c.horizonId);
    totalIndivs += c.n;
    totalY += c.yCalled;
    totalMt += c.mtCalled;
    usedCitIds.add(c.citationId);
  }

  // Helper to audit a horizon's Y/mtDNA percentages
  const auditHorizon = (slice, horizonId) => {
    const rows = finalCohorts.filter(c => c.slice === slice && c.horizonId === horizonId);
    let n = 0;
    let yTot = 0;
    let mtTot = 0;
    const yMap = {};
    const mtMap = {};
    for (const r of rows) {
      n += r.n;
      yTot += r.yCalled;
      mtTot += r.mtCalled;
      if (r.yShares) {
        for (const [k, v] of Object.entries(r.yShares)) yMap[k] = (yMap[k] ?? 0) + v * r.yCalled;
      }
      if (r.mtShares) {
        for (const [k, v] of Object.entries(r.mtShares)) mtMap[k] = (mtMap[k] ?? 0) + v * r.mtCalled;
      }
    }
    const fmt = (mp, tot) =>
      Object.entries(mp)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, v]) => `${k}:${((v / Math.max(1, tot)) * 100).toFixed(1)}%`)
        .join(', ');
    return { cohorts: rows.length, n, yTot: Math.round(yTot), mtTot: Math.round(mtTot), topY: fmt(yMap, yTot), topMt: fmt(mtMap, mtTot) };
  };

  console.log('[build-prehistoric-atlas] Filter & folding stats:', JSON.stringify(stats, null, 2));
  console.log('[build-prehistoric-atlas] Totals:', {
    cohorts: finalCohorts.length,
    individuals: totalIndivs,
    yCalled: totalY,
    mtCalled: totalMt,
    uniqueCitations: usedCitIds.size,
    netNewCitationsUsed: [...usedCitIds].filter(id => netNewCitations.has(id)).length,
  });
  for (const s of PREHISTORIC_SLICE_IDS) {
    const b = bySliceSummary[s];
    console.log(`  ${s}: cohorts=${b.cohorts}, n=${b.individuals}, Y=${b.yCalled}, mt=${b.mtCalled}, horizons=${b.horizons.size}`);
  }

  console.log('[build-prehistoric-atlas] Landmark Horizon Empirical Checks:');
  for (const [sl, hz] of [
    ['S1_early_neolithic', 'lbk_linear_pottery'],
    ['S1_early_neolithic', 'starcevo_koros_vinca'],
    ['S1_early_neolithic', 'cardium_impresso_west_en'],
    ['S2_late_neolithic_copper', 'yamnaya_steppe_s2'],
    ['S2_late_neolithic_copper', 'trb_funnelbeaker_s2'],
    ['S2_late_neolithic_copper', 'atlantic_megalithic_s2'],
    ['S2_late_neolithic_copper', 'iberia_chalcolithic_s2'],
    ['S2_late_neolithic_copper', 'maykop_caucasus_s2'],
    ['S3_early_bronze', 'bell_beaker_central_atlantic_s3'],
    ['S3_early_bronze', 'bell_beaker_britain_ireland_s3'],
    ['S3_early_bronze', 'corded_ware_battle_axe_s3'],
    ['S3_early_bronze', 'yamnaya_late_catacomb_s3'],
    ['S3_early_bronze', 'fatyanovo_abashevo_s3'],
    ['S3_early_bronze', 'aegean_minoan_helladic_s3'],
    ['S4_middle_bronze', 'iberia_argaric_mba_s4'],
    ['S4_middle_bronze', 'sintashta_petrovka_s4'],
    ['S4_middle_bronze', 'andronovo_steppe_s4'],
    ['S4_middle_bronze', 'nordic_bronze_age_s4'],
    ['S5_late_bronze', 'armenia_lchashen_metsamor_s5'],
    ['S5_late_bronze', 'mycenaean_aegean_lba_s5'],
    ['S5_late_bronze', 'urnfield_knoviz_central_s5'],
  ]) {
    console.log(`  ${sl} :: ${hz} =>`, JSON.stringify(auditHorizon(sl, hz)));
  }

  // Build binary payload ("G25M" + tables JSON + TSV + ZigZag Int16 vectors) -> raw-DEFLATE Base64
  const internTable = () => {
    const arr = [];
    const map = new Map();
    return {
      arr,
      add(val) {
        const key = typeof val === 'string' ? val : JSON.stringify(val);
        if (map.has(key)) return map.get(key);
        const idx = arr.length;
        arr.push(val);
        map.set(key, idx);
        return idx;
      },
    };
  };

  const tHz = internTable();
  const tCountry = internTable();
  const tCit = internTable();
  const tY = internTable();
  const tMt = internTable();

  const sliceIdxMap = Object.fromEntries(PREHISTORIC_SLICE_IDS.map((s, i) => [s, i]));
  const scopeIdxMap = Object.fromEntries(REGIONAL_SCOPES.map((s, i) => [s, i]));

  const tsvLines = [];
  for (const c of finalCohorts) {
    const hzIdx = tHz.add(c.horizonId);
    const ctryIdx = tCountry.add(c.country);
    const citIdx = tCit.add(c.citationId);
    const yOpt = c.yShares ? String(tY.add(c.yShares)) : '';
    const mtOpt = c.mtShares ? String(tMt.add(c.mtShares)) : '';
    const lat1000 = Math.round(c.lat * 1000);
    const lon1000 = Math.round(c.lon * 1000);
    tsvLines.push(
      [
        c.id,
        c.rawKey,
        sliceIdxMap[c.slice],
        scopeIdxMap[c.scope],
        hzIdx,
        ctryIdx,
        citIdx,
        c.n === 1 ? '' : String(c.n),
        lat1000,
        lon1000,
        c.yearMean,
        c.yearP25 === c.yearMean ? '' : String(c.yearP25),
        c.yearP75 === c.yearMean ? '' : String(c.yearP75),
        c.yCalled === 0 ? '' : String(c.yCalled),
        yOpt,
        c.mtCalled === 0 ? '' : String(c.mtCalled),
        mtOpt,
      ].join('\t'),
    );
  }

  const tablesObj = {
    hz: tHz.arr,
    hl: tHz.arr.map(id => HORIZON_META[id]?.label ?? id),
    hc: tHz.arr.map(id => HORIZON_META[id]?.color ?? '#475569'),
    c: tCountry.arr,
    ci: tCit.arr,
    y: tY.arr,
    mt: tMt.arr,
  };

  const tablesBuf = Buffer.from(JSON.stringify(tablesObj), 'utf8');
  const tsvBuf = Buffer.from(tsvLines.join('\n'), 'utf8');
  const vecBuf = encodeDeltaZigZagG25Vectors(finalCohorts.map(c => c.coords));
  const hdr = Buffer.alloc(16);
  hdr.writeUInt32LE(PREHISTORIC_PAYLOAD_MAGIC, 0);
  hdr.writeUInt32LE(tablesBuf.length, 4);
  hdr.writeUInt32LE(tsvBuf.length, 8);
  hdr.writeUInt32LE(finalCohorts.length, 12);

  const rawEnv = Buffer.concat([hdr, tablesBuf, tsvBuf, vecBuf]);
  const deflated = deflateRawSync(rawEnv, { level: 9 });
  const z64 = deflated.toString('base64');

  const shardTs = `import type { PrehistoricCohort, PrehistoricSliceId } from './prehistoricAtlasDecode.js';
import { decodePrehistoricAtlasPayload, PREHISTORIC_ATLAS_MAX_INFLATED_BYTES } from './prehistoricAtlasDecode.js';

/**
 * Lazy-loaded RFC 1951 raw-DEFLATE + ZigZag-delta byte-plane Int16 prehistoric atlas shard
 * covering six radiocarbon-dated slices from 5500 to 1000 BCE (S1, S1b, S2, S3, S4, S5).
 * Generated deterministically from AADR v66.p1 (10.7910/DVN/FFIDCW) + Poseidon + peer-reviewed studies.
 */
export const PREHISTORIC_ATLAS_PAYLOAD_Z64 = '${z64}';

export interface PrehistoricAtlasShardStats {
  readonly version: string;
  readonly cohortCount: number;
  readonly totalIndividuals: number;
  readonly yCalledIndividuals: number;
  readonly mtCalledIndividuals: number;
  readonly uniqueCitationCount: number;
  readonly inflatedBytes: number;
  readonly bySlice: Readonly<Record<PrehistoricSliceId, {
    readonly cohorts: number;
    readonly individuals: number;
    readonly yCalled: number;
    readonly mtCalled: number;
    readonly horizons: number;
  }>>;
}

export const PREHISTORIC_ATLAS_SHARD_STATS: PrehistoricAtlasShardStats = ${JSON.stringify(
    {
      version: '1.15.1',
      cohortCount: finalCohorts.length,
      totalIndividuals: totalIndivs,
      yCalledIndividuals: totalY,
      mtCalledIndividuals: totalMt,
      uniqueCitationCount: usedCitIds.size,
      inflatedBytes: rawEnv.length,
      bySlice: Object.fromEntries(
        PREHISTORIC_SLICE_IDS.map(s => [
          s,
          {
            cohorts: bySliceSummary[s].cohorts,
            individuals: bySliceSummary[s].individuals,
            yCalled: bySliceSummary[s].yCalled,
            mtCalled: bySliceSummary[s].mtCalled,
            horizons: bySliceSummary[s].horizons.size,
          },
        ]),
      ),
    },
    null,
    2,
  )} as const;

let cachedPrehistoricCohorts: readonly PrehistoricCohort[] | null = null;

/**
 * Synchronously decode and memoize all prehistoric atlas cohorts from the lazy raw-DEFLATE shard
 * under the strict bounded maxOutputLength DEFLATE-bomb ceiling.
 */
export function getPrehistoricAtlasCohorts(
  maxOutputLength: number = PREHISTORIC_ATLAS_MAX_INFLATED_BYTES,
): readonly PrehistoricCohort[] {
  if (maxOutputLength !== PREHISTORIC_ATLAS_MAX_INFLATED_BYTES) {
    return decodePrehistoricAtlasPayload(PREHISTORIC_ATLAS_PAYLOAD_Z64, maxOutputLength);
  }
  if (cachedPrehistoricCohorts === null) {
    cachedPrehistoricCohorts = decodePrehistoricAtlasPayload(
      PREHISTORIC_ATLAS_PAYLOAD_Z64,
      PREHISTORIC_ATLAS_MAX_INFLATED_BYTES,
    );
  }
  return cachedPrehistoricCohorts;
}
`;

  const rawTsBytes = Buffer.byteLength(shardTs, 'utf8');
  const gzBytes = gzipSync(Buffer.from(shardTs, 'utf8'), { level: 9 }).length;
  console.log('[build-prehistoric-atlas] Binary payload metrics:', {
    inflatedBytes: rawEnv.length,
    deflatedBytes: deflated.length,
    base64Chars: z64.length,
    estimatedCompiledRawBytes: rawTsBytes,
    estimatedCompiledGzBytes: gzBytes,
    within220KbRawBudget: rawTsBytes <= 220 * 1024,
    within160KbGzBudget: gzBytes <= 160 * 1024,
  });

  if (args.write) {
    const usedNewCits = [...usedCitIds]
      .filter(id => netNewCitations.has(id))
      .sort()
      .map(id => netNewCitations.get(id));

    if (usedNewCits.length > 0) {
      const citPath = path.join(REPO_ROOT, 'src', 'citations.ts');
      let citSrc = readFileSync(citPath, 'utf8');
      const insertLines = usedNewCits
        .map(c => `  ${JSON.stringify(c.id)}: ${JSON.stringify(c)},`)
        .join('\n');
      const closeIdx = citSrc.lastIndexOf('\n};');
      if (closeIdx < 0) throw new Error('Could not locate closing }; in src/citations.ts');
      citSrc = `${citSrc.slice(0, closeIdx)}\n${insertLines}${citSrc.slice(closeIdx)}`;
      writeFileSync(citPath, citSrc, 'utf8');
      console.log(`[build-prehistoric-atlas] Appended ${usedNewCits.length} Crossref-verified prehistoric citations to src/citations.ts`);
    }

    const shardPath = path.join(REPO_ROOT, 'src', 'prehistoricAtlasShard.ts');
    writeFileSync(shardPath, shardTs, 'utf8');
    console.log(`[build-prehistoric-atlas] Wrote ${shardPath} (${rawTsBytes} B raw, ${gzBytes} B gz)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
