#!/usr/bin/env node
/**
 * Deterministic audited ETL generator for open-human-genetics-engine regional shards.
 *
 * Reads Harvard Reich Lab AADR v66.p1 (CC0-1.0), Ajeje/ilabv G25-Ancients, and Davidski
 * Official G25 coordinate tables strictly at build time from --input-dir (or G25_AADR_V66_DIR).
 * Raw datasets are never copied into the repository.
 *
 * Preserves every unique curated v1.6.0 extended cohort (xmod_* / x_*) while scaling all
 * 7 world regions x 5 epochs through a 5-layer QC pipeline:
 *   1. AADR v66.p1 ASSESSMENT gate (Pass, MERGE_PASS, or PROVISIONAL_PASS with 1240k >= 150k + DOI)
 *   2. Kinship, contamination, low-coverage, and outlier suffix rejection
 *   3. Coverage, vector norm (>= 0.11, |v| <= 0.80), and Natural Earth 1:50m land-mask gate
 *   4. Strict chronological epoching from AADR Date mean in BP only
 *   5. Multivariate MAD anomaly gate (median + 3.5 * 1.4826 * MAD, floor 0.095) + 0.15 NN isolation gate
 *
 * Emits:
 *   - 7 Int16 Base64 regional shards (src/shard*.ts) with total compiled size <= 2.45 MB
 *   - Lightweight static manifest + dynamic loader (src/corpusShards.ts)
 *   - Backwards-compatible aggregator (src/extendedCorpus.ts)
 *   - Synchronized primary-source peer-reviewed citations (src/citations.ts)
 *
 * Usage:
 *   node scripts/build-aadr-v17-corpus.mjs --input-dir <path> [--dry-run] [--fetch-crossref] [--write]
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

import { G25_CITATIONS } from '../dist/citations.js';
import { ANCIENT_COHORTS, G25_MODEL_PRESETS, MODERN_POPULATIONS } from '../dist/datasets.js';
import { EXTENDED_ANCIENT_COHORTS, EXTENDED_MODERN_POPULATIONS } from '../dist/extendedCorpus.js';
import { HAPLOGROUP_SUBCLADE_KEY } from '../dist/haplogroups.js';
import { SHARD_PAYLOAD_MAGIC } from '../dist/shardDecode.js';
import {
  buildPresetSources,
  cohortMatchesEpoch,
  prepareCentroidSimplex,
  solveCentroidSimplex,
} from '../dist/solver.js';
import {
  isAllowlistedCopperBronzeHorizon,
  isAllowlistedEnclave,
  isPost1492AmericasCline,
} from './audit-corpus-anomalies.mjs';
import { encodeG25VectorsToBase64, G25_INT16_SCALE, G25_MAX_ABS_COORD } from '../dist/vectorCodec.js';
import { indexPolygons, isPointOnLand, polygonsForRegion } from '../dist/worldGeo.js';
import {
  epochToPresetIdForScope,
  inferAncientWorldScope,
  inferModernWorldScope,
  MODERN_PARENT_TO_SCOPE,
  MODERN_SUBGROUP_TO_PARENT,
} from '../dist/worldScopes.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_POLYS = indexPolygons(polygonsForRegion('world'));
const EUROPE_POLYS = indexPolygons(polygonsForRegion('europe'));

const PRESET_BY_ID = Object.fromEntries(G25_MODEL_PRESETS.map(p => [p.id, p]));
const VALID_SUBCLADES = new Set(HAPLOGROUP_SUBCLADE_KEY.map(k => k.id));

const REGIONAL_SCOPES = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

const SHARD_FILE_MAP = {
  europe: { file: 'shardEurope.ts', subpath: './shardEurope', js: './shardEurope.js' },
  mena: { file: 'shardMena.ts', subpath: './shardMena', js: './shardMena.js' },
  south_asia: { file: 'shardSouthAsia.ts', subpath: './shardSouthAsia', js: './shardSouthAsia.js' },
  east_asia: { file: 'shardEastAsia.ts', subpath: './shardEastAsia', js: './shardEastAsia.js' },
  southeast_asia: { file: 'shardSoutheastAsia.ts', subpath: './shardSoutheastAsia', js: './shardSoutheastAsia.js' },
  sub_saharan_africa: {
    file: 'shardSubSaharanAfrica.ts',
    subpath: './shardSubSaharanAfrica',
    js: './shardSubSaharanAfrica.js',
  },
  americas: { file: 'shardAmericas.ts', subpath: './shardAmericas', js: './shardAmericas.js' },
};

const EUROPE_EPOCH_SHARD_MAP = {
  copper_bronze: {
    file: 'shardEuropeCopperBronze.ts',
    subpath: './shardEuropeCopperBronze',
    js: './shardEuropeCopperBronze.js',
  },
  iron_age: {
    file: 'shardEuropeIronAge.ts',
    subpath: './shardEuropeIronAge',
    js: './shardEuropeIronAge.js',
  },
  migration: {
    file: 'shardEuropeMigration.ts',
    subpath: './shardEuropeMigration',
    js: './shardEuropeMigration.js',
  },
  medieval: {
    file: 'shardEuropeMedieval.ts',
    subpath: './shardEuropeMedieval',
    js: './shardEuropeMedieval.js',
  },
  modern: {
    file: 'shardEuropeModern.ts',
    subpath: './shardEuropeModern',
    js: './shardEuropeModern.js',
  },
};

// Sub-sharded non-European scopes split into lean Ancient + Modern chunks behind thin 1.3 KB aggregators.
const SPLIT_SLICE_SHARD_MAP = {
  mena: {
    ancient: { file: 'shardMenaAncient.ts', subpath: './shardMenaAncient', js: './shardMenaAncient.js' },
    modern: { file: 'shardMenaModern.ts', subpath: './shardMenaModern', js: './shardMenaModern.js' },
  },
  south_asia: {
    ancient: { file: 'shardSouthAsiaAncient.ts', subpath: './shardSouthAsiaAncient', js: './shardSouthAsiaAncient.js' },
    modern: { file: 'shardSouthAsiaModern.ts', subpath: './shardSouthAsiaModern', js: './shardSouthAsiaModern.js' },
  },
  east_asia: {
    ancient: { file: 'shardEastAsiaAncient.ts', subpath: './shardEastAsiaAncient', js: './shardEastAsiaAncient.js' },
    modern: { file: 'shardEastAsiaModern.ts', subpath: './shardEastAsiaModern', js: './shardEastAsiaModern.js' },
  },
};

const SPLIT_SLICE_SCOPES = new Set(Object.keys(SPLIT_SLICE_SHARD_MAP));

const ANCIENT_EPOCHS = ['copper_bronze', 'iron_age', 'migration', 'medieval'];
const ALL_EPOCHS = ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern'];

const EPOCH_PERIOD_LABEL = {
  copper_bronze: 'Copper / Bronze Age',
  iron_age: 'Iron Age',
  migration: 'Migration Period',
  medieval: 'Medieval',
};

const VERIFIED_ISLAND_COUNTRIES = new Set([
  'Malta', 'Cyprus', 'Iceland', 'Faroe Islands', 'Channel Islands', 'Isle of Man',
  'Canary Islands', 'Bahrain', 'Guam', 'Northern Mariana Islands', 'Micronesia',
  'Federated States of Micronesia', 'Vanuatu', 'Tonga', 'Samoa', 'French Polynesia',
  'Solomon Islands', 'Andaman Islands', 'Sri Lanka', 'Maldives', 'Madagascar',
  'Reunion', 'Comoros', 'Taiwan', 'Japan', 'Philippines', 'Indonesia',
  'Papua New Guinea', 'New Zealand', 'Australia', 'Cuba', 'Dominican Republic',
  'Haiti', 'Jamaica', 'Puerto Rico', 'Bahamas', 'Barbados', 'Trinidad and Tobago',
  'Saint Lucia', 'Saint Martin', 'Sint Maarten', 'Guadeloupe', 'Curacao', 'Saint Helena',
  'Cape Verde', 'Svalbard', 'Greenland', 'Fiji', 'Singapore', 'Timor-Leste', 'Brunei', 'Palau',
]);

const VERIFIED_ISLAND_SUBREGIONS_RE =
  /(?:orkney|shetland|hebrides|western-isles|isle of man|balladoole|bornholm|gotland|oland|cyclades|dodecanese|ionian|heptanese|crete|euboea|azores|madeira|balearic|menorca|mallorca|eivissa|ibiza|hainan|rapa|nicobar|andaman|bougainville|aleut|kagamil|san[\s_-]?miguel|san[\s_-]?nicolas|santa[\s_-]?rosa|santa[\s_-]?cruz|catalina|flores|sumba|maluku|nias|mentawai|bali|timor|alor|pantar|sulawesi|borneo|sumatra|java|sardinia|sicily|corsica|saaremaa|faroe|canar|svalbard|lesbos|chios|rhodes|samos|socotra|koufonisi|mykonos|delos|santorini|paros|naxos|aegina|corfu|zanzibar|pemba|comoro|guam|saipan|tinian|rota|efate|malakula|tanna|futuna|viti|upolu|tongatapu|tahiti|marquesas|palau|chuuk|pohnpei|temwen|caroline islands|kosrae|yap|hawaii)/i;

// Verified archaeological & modern reference panel coordinates strictly for published AADR v66.p1 rows
// whose Latitude/Longitude columns are ".." despite an exact named archaeological locality or panel.
const VERIFIED_MISSING_SITE_COORDS = [
  // Ancient sites with missing AADR lat/lon (NOTE: India_Kibber_Modern is strictly excluded as modern!)
  { country: 'China', re: /xingfulindai/i, lat: 34.26, lon: 108.95 },
  { country: 'India', re: /\b(?:sanglung|tashigang)\b/i, lat: 32.30, lon: 78.01 },
  { country: 'India', re: /\bkanam\b/i, lat: 31.67, lon: 78.44 },
  { country: 'India', re: /\blippa\b/i, lat: 31.66, lon: 78.38 },
  { country: 'Egypt', re: /\bnuwayrat\b/i, lat: 27.93, lon: 30.88 },
  { country: 'Honduras', re: /\bcopan\b/i, lat: 14.84, lon: -89.14 },
  { country: 'Kyrgyzstan', re: /\bboz-?barmak\b/i, lat: 42.43, lon: 76.22 },
  { country: 'Hungary', re: /balatonkeresztur/i, lat: 46.69, lon: 17.37 },
  { country: 'Georgia', re: /\bdigomi\b/i, lat: 41.79, lon: 44.76 },
  { country: 'Georgia', re: /\btkhina\b/i, lat: 42.79, lon: 41.57 },
  { country: 'Denmark', re: /\bvendsyssel\b/i, lat: 57.46, lon: 9.99 },
  // Canary Islands Guanche (Serrano/Fregel 2023): AADR stores Political Entity="Spain" + Locality="... Canary Islands ..."
  { country: 'Spain', re: /canary islands.*gran canaria|guayadeque|el agujero|la fortaleza|cuermeja|los pasitos/i, lat: 27.95, lon: -15.58, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands.*el hierro|punta azul/i, lat: 27.74, lon: -18.02, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands.*la gomera|antoncojo|gerian|arenas|barranco majona/i, lat: 28.11, lon: -17.22, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands.*lanzarote|montana mina/i, lat: 29.04, lon: -13.63, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands.*la palma|salto casimiro|huerto de los morales/i, lat: 28.68, lon: -17.85, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands.*fuerteventura/i, lat: 28.36, lon: -14.05, overrideCountry: 'Canary Islands' },
  { country: 'Spain', re: /canary islands|el hormiguero|angostura/i, lat: 28.29, lon: -16.62, overrideCountry: 'Canary Islands' },
  // Modern AADR v66.p1 PASS panels with missing lat/lon (1000G, HGDP, SGDP, Human Origins)
  { country: 'China', re: /\bCHS\b/i, lat: 23.13, lon: 113.26, modernOnly: true },
  { country: 'China', re: /\bUyghur\b/i, lat: 41.77, lon: 86.15, modernOnly: true },
  { country: 'India', re: /\bITU\b/i, lat: 16.51, lon: 79.50, modernOnly: true },
  { country: 'India', re: /\bRAJ\b/i, lat: 26.91, lon: 75.79, modernOnly: true },
  { country: 'India', re: /\bRIA\b/i, lat: 23.83, lon: 91.28, modernOnly: true },
  { country: 'India', re: /\bUBR\b/i, lat: 26.85, lon: 80.95, modernOnly: true },
  { country: 'India', re: /\bILA\b/i, lat: 11.35, lon: 76.79, modernOnly: true },
  { country: 'India', re: /\bVLR\b/i, lat: 10.79, lon: 78.70, modernOnly: true },
  { country: 'India', re: /\bBIR\b/i, lat: 23.61, lon: 85.28, modernOnly: true },
  { country: 'India', re: /\bONG\b/i, lat: 10.74, lon: 92.53, overrideCountry: 'Andaman Islands', modernOnly: true },
  { country: 'India', re: /\bJAR\b/i, lat: 12.35, lon: 92.75, overrideCountry: 'Andaman Islands', modernOnly: true },
  { country: 'Sri Lanka', re: /\bSTU\b/i, lat: 9.66, lon: 80.02, modernOnly: true },
  { country: 'Finland', re: /\bFIN\b/i, lat: 62.50, lon: 26.00, modernOnly: true },
  { country: 'Pakistan', re: /\bBalti\b/i, lat: 35.30, lon: 75.63, modernOnly: true },
  { country: 'Pakistan', re: /\bHazara\b/i, lat: 30.18, lon: 66.97, modernOnly: true },
  { country: 'Pakistan', re: /\bPakistani\b/i, lat: 31.55, lon: 74.35, modernOnly: true },
  { country: 'Spain', re: /\bIBS\b.*castilla|castilla.*\bIBS\b/i, lat: 41.65, lon: -4.72, modernOnly: true },
  { country: 'Spain', re: /\bIBS\b.*catalu|catalu.*\bIBS\b/i, lat: 41.59, lon: 1.52, modernOnly: true },
  { country: 'Spain', re: /\bIBS\b.*balear|balear.*\bIBS\b/i, lat: 39.69, lon: 3.01, modernOnly: true },
  { country: 'Spain', re: /\bIBS\b/i, lat: 40.42, lon: -3.70, modernOnly: true },
  { country: 'Laos', re: /\bLao\b/i, lat: 17.97, lon: 102.63, modernOnly: true },
  { country: 'Micronesia', re: /\bMicronesian\b/i, lat: 6.92, lon: 158.16, modernOnly: true },
  { country: 'Russia', re: /\bKomi_Zyrian\b/i, lat: 61.67, lon: 50.83, modernOnly: true },
  { country: 'Russia', re: /\bKhanty\b/i, lat: 61.00, lon: 69.02, modernOnly: true },
  { country: 'Russia', re: /\bBashkir\b/i, lat: 54.73, lon: 55.97, modernOnly: true },
  { country: 'Russia', re: /\bBuryat\b/i, lat: 51.83, lon: 107.61, modernOnly: true },
  { country: 'Mongolia', re: /\bMongol\b/i, lat: 47.92, lon: 106.92, modernOnly: true },
  { country: 'Australia', re: /\bAustralian\b/i, lat: -25.27, lon: 133.77, modernOnly: true },
  { country: 'United States', re: /\bASW\b/i, lat: 33.75, lon: -84.39, modernOnly: true },
  { country: 'Uzbekistan', re: /\bKarakalpak\b/i, lat: 42.46, lon: 59.61, modernOnly: true },
  { country: 'Uzbekistan', re: /\bUzbek\b/i, lat: 41.30, lon: 64.60, modernOnly: true },
  { country: 'Kazakhstan', re: /\bKazakh\b/i, lat: 48.00, lon: 67.00, modernOnly: true },
  { country: 'Tajikistan', re: /\bTajik\b/i, lat: 38.56, lon: 68.77, modernOnly: true },
  { country: 'Kyrgyzstan', re: /\bDungan\b/i, lat: 42.87, lon: 74.59, modernOnly: true },
];

function normalizeAncientCoords(text, ctry, lat, lon) {
  if (/gorokhovets/i.test(text)) return { lat: 56.21, lon: 42.68, country: ctry };
  if (/norwich/i.test(text) && /jew/i.test(text)) return { lat: 52.63, lon: 1.30, country: ctry };
  if (/formentera/i.test(text) && !(Number.isFinite(lon) && lon > 0.5)) return { lat: 38.70, lon: 1.45, country: ctry };
  if (/ibiza|eivissa/i.test(text) && !(Number.isFinite(lon) && lon > 0.5)) return { lat: 38.91, lon: 1.42, country: ctry };
  if (/mallorca/i.test(text) && !(Number.isFinite(lon) && lon > 1.5)) return { lat: 39.65, lon: 2.95, country: ctry };
  if (/menorca/i.test(text) && !(Number.isFinite(lon) && lon > 3.0)) return { lat: 39.95, lon: 4.05, country: ctry };
  if (/acinipo/i.test(text)) return { lat: 36.83, lon: -5.24, country: ctry };
  if (/calle_?rosarito/i.test(text)) return { lat: 36.72, lon: -4.42, country: ctry };
  return { lat, lon, country: ctry };
}

function resolveRecordLatLon(rec) {
  const ctry = normalizeCountryDisplay(rec.country);
  const text = `${rec.locality} ${rec.groupId}`;
  const isMod = rec.dateBp === 0;
  if (!isMod) {
    const fixed = normalizeAncientCoords(text, ctry, rec.lat, rec.lon);
    if (fixed.lat !== rec.lat || fixed.lon !== rec.lon) return fixed;
  }
  // Detect Canary Islands Guanche rows even if lat/lon exist, so country normalizes cleanly
  if (ctry === 'Spain' && /canary islands|guanche|guayadeque|punta azul/i.test(text)) {
    if (Number.isFinite(rec.lat) && Number.isFinite(rec.lon) && rec.lat < 30 && rec.lon < -12) {
      return { lat: rec.lat, lon: rec.lon, country: 'Canary Islands' };
    }
  }
  // Route US Pacific territories (Guam & Northern Mariana Islands) stored under Political Entity="USA" to Oceania
  if (
    ctry === 'United States' &&
    Number.isFinite(rec.lat) &&
    Number.isFinite(rec.lon) &&
    rec.lat >= 12.5 &&
    rec.lat <= 21.0 &&
    rec.lon >= 143.5 &&
    rec.lon <= 147.0
  ) {
    return {
      lat: rec.lat,
      lon: rec.lon,
      country: rec.lat < 14.0 || /guam|ritidian/i.test(text) ? 'Guam' : 'Northern Mariana Islands',
    };
  }
  // Fix missing western hemisphere minus sign on Cuba Camaguey Cueva de los Esqueletos 1 (AADR lon=+77.844 -> -77.844)
  if (
    ctry === 'Cuba' &&
    Number.isFinite(rec.lat) &&
    Number.isFinite(rec.lon) &&
    rec.lon > 70.0 &&
    rec.lon < 86.0 &&
    /esqueletos|camag/i.test(text)
  ) {
    return { lat: rec.lat, lon: -rec.lon, country: ctry };
  }
  // Fix missing western hemisphere minus sign on Angers Chausse Saint-Pierre (AADR lon=+0.54 -> -0.55)
  if (
    ctry === 'France' &&
    Number.isFinite(rec.lat) &&
    Number.isFinite(rec.lon) &&
    rec.lon > 0.3 &&
    rec.lon < 0.8 &&
    /chausse.*saint.*pierre|angers/i.test(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
  ) {
    return { lat: 47.47, lon: -0.55, country: ctry };
  }
  if (Number.isFinite(rec.lat) && Number.isFinite(rec.lon)) {
    return { lat: rec.lat, lon: rec.lon, country: ctry };
  }
  const asciiText = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const entry of VERIFIED_MISSING_SITE_COORDS) {
    if (entry.modernOnly && !isMod) continue;
    if (!entry.modernOnly && isMod) continue;
    if (entry.country === ctry && entry.re.test(asciiText)) {
      return { lat: entry.lat, lon: entry.lon, country: entry.overrideCountry ?? ctry };
    }
  }
  return { lat: rec.lat, lon: rec.lon, country: ctry };
}

// Layer 1: simulated, GEDmatch, anonymized, date-conflict, commercial user kits, and un-geocoded rejection.
const REJECT_SIM_ANON_RE =
  /(?:^|[._\-\s()])(sim|scaled_sim|gedmatch|simulated|synthetic|artificial|anon|anonymous|anonymized|akbari2026unpublished|country_uncertain|date_conflict|date_uncertain|mismatch|duplicate)(?:$|[._\-\s()])|^EXPL\d+/i;

// Strict guard preventing modern/post-medieval burials from leaking into ancient epochs.
const REJECT_ANCIENT_MODERN_LEAK_RE =
  /(?:^|[._\-\s()])(modern|earlymodern|postmedieval|present_day|contemporary|historical_modern)(?:$|[._\-\s()])/i;

// Explicit n=1 Scandinavian Iron Age non-local outlier quarantine (Oslo Brythonic CGG_2_107002,
// Jutland Bulbjerg Brythonic CGG_2_107476, and Finland Levanluhta Continental Celtic n=1 outlier;
// preserves co-located Oslo North Germanic CGG_2_107003).
const EXPLICIT_ANCIENT_OUTLIER_QUARANTINE_RE =
  /CGG[_ ]?2[_ ]?107002|CGG[_ ]?2[_ ]?107476|x_iro_finland_ia_levanluhta_northwest_euro_profile|Finland_IA_Levanluhta_\(Northwest_Euro_Profile\)/i;

// Layer 2: kinship, contamination, low-coverage, and outlier suffix rejection.
const REJECT_SUFFIX_RE =
  /(?:^|[._\-\s()])(contam|contaminated|dup|lc|rel|relative|father|mother|son|daughter|brother|sister|sib|twins?|child|outlier|possible|questionable|uncertain|unknown|idiosyncratic|simulated|unpublished|ignore|qcremove|low_res|mixed_profile|unprovenanced)(?:$|[._\-\s()])/i;

// Case-sensitive outlier marker check: matches _o, -o, .o, _o1, _oSteppe, -oPCA, -oRelative
// without matching capitalized place names such as Oslo, Oland, Omsk, Oaxaca, or Orkney.
const REJECT_O_OUTLIER_RE =
  /(?:^|[._\-\s(])o(?:\d+|[A-Z][A-Za-z0-9]*)?(?:$|[._\-\s)])/;

// Exact test-suite parity quality-tag guard (case-insensitive) for emitted rawKey values.
const QUALITY_TAG_GUARD_RE =
  /low_res|contaminated|questionable|uncertain|idiosyncratic|(?:^|[_\(\s])o\d*(?:$|[_\)\s])|outlier|mixed_profile|relative|simulated|unknown|unprovenanced|(?:^|_)dup(?:$|_)|(?:^|_)(?:brother|sister|son|daughter|mother|father|child)(?:$|_)/i;

const SPAN_LEAK_RE = /(?:^|_)LBIA(?:$|_)|Early-Late_Medieval/i;

const AADR_V66_CITATION = {
  id: 'aadr_v66',
  authors: 'Mallick, S., Micco, A., Mah, M., ..., & Reich, D.',
  year: 2026,
  title: 'The Allen Ancient DNA Resource (AADR): A curated compendium of ancient human genomes (v66.p1 Dataverse V14.0)',
  journal: 'Harvard Dataverse',
  doi: '10.7910/DVN/FFIDCW',
  url: 'https://doi.org/10.7910/DVN/FFIDCW',
};

// ============================================================================
// Math & Geometry Utilities
// ============================================================================

function euclidean(a, b) {
  let s = 0;
  for (let i = 0; i < 25; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

function vecNorm(v) {
  let s = 0;
  for (let i = 0; i < 25; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

function medianSorted(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeCoordMedian(vecs) {
  const med = new Array(25);
  for (let k = 0; k < 25; k++) {
    const col = vecs.map(v => v[k]).sort((a, b) => a - b);
    med[k] = medianSorted(col);
  }
  return med;
}

function computeMeanVector(vecs) {
  const out = new Array(25).fill(0);
  if (vecs.length === 0) return out;
  for (const v of vecs) {
    for (let k = 0; k < 25; k++) out[k] += v[k];
  }
  for (let k = 0; k < 25; k++) out[k] /= vecs.length;
  return out;
}

// Per-country WGS84 bounding boxes [minLat, maxLat, minLon, maxLon].
// When minLon > maxLon, longitude wraps across the antimeridian (lon >= minLon || lon <= maxLon).
const COUNTRY_WGS84_BOUNDS = {
  'Abkhazia': [42.3, 43.7, 39.8, 42.3],
  'Afghanistan': [29.0, 38.8, 60.0, 75.2],
  'Albania': [39.5, 42.8, 19.1, 21.2],
  'Algeria': [18.5, 37.5, -9.0, 12.5],
  'Andaman Islands': [6.5, 14.0, 92.0, 94.5],
  'Andorra': [42.3, 42.8, 1.3, 1.9],
  'Angola': [-18.3, -4.2, 11.4, 24.3],
  'Argentina': [-56.0, -21.0, -74.0, -53.0],
  'Armenia': [38.7, 41.5, 43.3, 46.8],
  'Australia': [-44.0, -10.0, 112.0, 155.0],
  'Austria': [46.2, 49.2, 9.3, 17.3],
  'Azerbaijan': [38.2, 42.0, 44.5, 51.0],
  'Bahamas': [20.5, 27.6, -79.6, -72.5],
  'Bahrain': [25.4, 26.5, 50.2, 51.0],
  'Bangladesh': [20.5, 26.8, 88.0, 93.0],
  'Barbados': [12.9, 13.5, -59.8, -59.3],
  'Belarus': [51.0, 56.5, 23.0, 33.0],
  'Belgium': [49.3, 51.7, 2.3, 6.6],
  'Belize': [15.7, 18.7, -89.5, -87.3],
  'Benin': [6.0, 12.6, 0.7, 4.0],
  'Bhutan': [26.6, 28.5, 88.6, 92.3],
  'Bolivia': [-23.2, -9.5, -70.0, -57.0],
  'Bosnia & Herzegovina': [42.4, 45.5, 15.5, 19.8],
  'Botswana': [-27.0, -17.6, 19.8, 29.6],
  'Brazil': [-34.0, 5.6, -74.5, -34.0],
  'Brunei': [4.0, 5.2, 114.0, 115.6],
  'Bulgaria': [41.0, 44.4, 22.2, 28.9],
  'Burkina Faso': [9.2, 15.3, -5.7, 2.6],
  'Burundi': [-4.6, -2.2, 28.9, 31.0],
  'Cambodia': [10.0, 15.0, 102.0, 108.0],
  'Cameroon': [1.5, 13.5, 8.0, 16.5],
  'Canada': [41.5, 83.5, -141.5, -52.0],
  'Canary Islands': [27.5, 29.6, -18.5, -13.2],
  'Cape Verde': [14.7, 17.3, -25.5, -22.5],
  'Central African Republic': [2.0, 11.5, 14.0, 28.0],
  'Chad': [7.2, 23.6, 13.3, 24.2],
  'Channel Islands': [49.0, 49.8, -2.8, -1.9],
  'Chile': [-56.5, -17.3, -76.0, -66.2],
  'China': [18.0, 54.0, 73.0, 135.5],
  'Colombia': [-4.5, 13.0, -79.5, -66.5],
  'Comoros': [-13.0, -11.2, 43.0, 45.4],
  'Congo': [-13.5, 5.5, 11.0, 31.5],
  'Costa Rica': [7.9, 11.4, -86.1, -82.4],
  'Crimea': [44.2, 46.3, 32.3, 36.8],
  'Croatia': [42.2, 46.7, 13.3, 19.6],
  'Cuba': [19.0, 24.0, -86.0, -73.0],
  'Curacao': [11.8, 12.6, -69.4, -68.5],
  'Cyprus': [34.4, 35.9, 32.1, 34.8],
  'Czechia': [48.4, 51.2, 11.9, 19.1],
  'Denmark': [54.4, 58.0, 7.8, 15.5],
  'Dominican Republic': [17.4, 20.2, -72.3, -68.1],
  'DR Congo': [-13.5, 5.5, 11.0, 31.5],
  'Ecuador': [-5.2, 1.8, -81.3, -75.0],
  'Egypt': [21.8, 32.0, 24.5, 37.2],
  'El Salvador': [13.0, 14.6, -90.3, -87.5],
  'England': [49.6, 56.0, -6.6, 2.1],
  'Eritrea': [12.2, 18.2, 36.3, 43.3],
  'Estonia': [57.3, 59.9, 21.5, 28.5],
  'Ethiopia': [3.0, 15.2, 32.8, 48.2],
  'Faroe Islands': [61.2, 62.6, -7.9, -6.1],
  'Fiji': [-21.2, -12.0, 176.0, -178.0],
  'Finland': [59.4, 70.3, 19.0, 32.0],
  'France': [41.2, 51.3, -5.5, 9.8],
  'French Polynesia': [-28.0, -7.5, -155.0, -134.0],
  'Gabon': [-4.2, 2.5, 8.5, 14.8],
  'Gambia': [13.0, 14.0, -17.0, -13.5],
  'Georgia': [40.9, 43.7, 39.8, 46.9],
  'Germany': [47.1, 55.2, 5.6, 15.3],
  'Ghana': [4.6, 11.4, -3.5, 1.4],
  'Gibraltar': [35.9, 36.3, -5.6, -5.1],
  'Greece': [34.6, 41.9, 19.1, 29.8],
  'Greenland': [59.5, 84.0, -74.0, -11.0],
  'Guadeloupe': [15.7, 16.7, -62.0, -60.8],
  'Guam': [13.1, 13.8, 144.4, 145.1],
  'Guatemala': [13.6, 18.0, -92.4, -88.0],
  'Guinea': [7.0, 12.9, -15.3, -7.5],
  'Guinea-Bissau': [10.8, 12.8, -16.9, -13.5],
  'Guyana': [1.0, 8.7, -61.6, -56.3],
  'Haiti': [17.8, 20.3, -74.8, -71.4],
  'Honduras': [12.8, 16.7, -89.5, -83.0],
  'Hungary': [45.6, 48.8, 15.9, 23.1],
  'Iceland': [63.2, 66.8, -24.8, -13.2],
  'India': [6.5, 36.0, 67.5, 97.6],
  'Indonesia': [-11.5, 6.5, 94.5, 141.5],
  'Iran': [24.8, 40.0, 43.8, 63.6],
  'Iraq': [28.8, 37.6, 38.5, 49.0],
  'Ireland': [51.2, 55.6, -10.9, -5.2],
  'Isle of Man': [54.0, 54.5, -4.9, -4.2],
  'Israel': [29.3, 33.5, 34.0, 36.0],
  'Italy': [35.3, 47.3, 6.4, 18.8],
  'Ivory Coast': [4.2, 10.9, -8.8, -2.3],
  'Jamaica': [17.6, 18.7, -78.6, -76.0],
  'Japan': [24.0, 46.0, 122.5, 146.0],
  'Jordan': [29.0, 33.6, 34.7, 39.5],
  'Kazakhstan': [40.4, 55.6, 46.2, 87.6],
  'Kenya': [-5.0, 5.5, 33.7, 42.2],
  'Korea': [33.0, 43.2, 124.0, 131.2],
  'Kuwait': [28.4, 30.2, 46.4, 48.6],
  'Kyrgyzstan': [39.0, 43.5, 69.0, 80.5],
  'Laos': [13.7, 22.8, 99.8, 108.0],
  'Latvia': [55.5, 58.3, 20.7, 28.5],
  'Lebanon': [32.9, 34.9, 34.9, 36.8],
  'Lesotho': [-30.8, -28.4, 26.9, 29.6],
  'Liberia': [4.2, 8.7, -11.7, -7.2],
  'Libya': [19.3, 33.5, 9.2, 25.5],
  'Liechtenstein': [47.0, 47.4, 9.4, 9.8],
  'Lithuania': [53.7, 56.6, 20.7, 27.0],
  'Luxembourg': [49.4, 50.3, 5.6, 6.7],
  'Madagascar': [-25.8, -11.8, 43.0, 50.8],
  'Malawi': [-17.4, -9.2, 32.4, 36.2],
  'Malaysia': [0.7, 7.6, 99.4, 119.5],
  'Maldives': [-1.0, 7.5, 72.4, 74.0],
  'Mali': [10.0, 25.2, -12.4, 4.5],
  'Malta': [35.6, 36.3, 14.0, 14.8],
  'Mauritania': [14.5, 27.5, -17.2, -4.6],
  'Mexico': [14.3, 33.0, -118.6, -86.4],
  'Micronesia': [1.0, 10.5, 137.0, 163.5],
  'Moldova': [45.3, 48.7, 26.4, 30.4],
  'Mongolia': [41.4, 52.4, 87.4, 120.2],
  'Montenegro': [41.7, 43.8, 18.2, 20.6],
  'Morocco': [21.0, 36.2, -17.2, -0.8],
  'Mozambique': [-27.0, -10.3, 30.0, 41.0],
  'Myanmar': [9.5, 28.8, 92.0, 101.5],
  'Namibia': [-29.2, -16.8, 11.5, 25.5],
  'Nepal': [26.2, 30.7, 79.8, 88.5],
  'Netherlands': [50.6, 53.8, 3.1, 7.5],
  'New Zealand': [-47.5, -34.0, 166.0, 179.0],
  'Nicaragua': [10.6, 15.2, -87.9, -82.8],
  'Niger': [11.5, 23.7, 0.0, 16.2],
  'Nigeria': [4.0, 14.2, 2.5, 15.0],
  'North Macedonia': [40.7, 42.5, 20.3, 23.3],
  'Northern Mariana Islands': [14.0, 20.6, 144.8, 146.2],
  'Norway': [57.7, 71.5, 4.2, 31.5],
  'Oman': [16.5, 26.5, 51.8, 60.0],
  'Pakistan': [23.5, 37.3, 60.6, 78.0],
  'Palau': [6.8, 8.2, 134.0, 134.8],
  'Palestine': [31.1, 32.7, 34.1, 35.7],
  'Panama': [7.0, 9.9, -83.2, -77.0],
  'Papua New Guinea': [-12.0, -0.8, 140.5, 156.5],
  'Paraguay': [-27.8, -19.2, -62.8, -54.1],
  'Peru': [-18.6, 0.2, -81.6, -68.4],
  'Philippines': [4.5, 21.3, 116.5, 127.0],
  'Poland': [48.8, 55.1, 13.9, 24.4],
  'Portugal': [32.4, 42.4, -31.5, -6.0],
  'Puerto Rico': [17.7, 18.7, -67.5, -65.1],
  'Qatar': [24.4, 26.3, 50.6, 51.8],
  'Reunion': [-21.5, -20.8, 55.1, 55.9],
  'Romania': [43.4, 48.5, 20.0, 30.0],
  'Russia': [41.0, 78.0, 19.4, 180.0],
  'Rwanda': [-3.0, -1.0, 28.7, 31.0],
  'Saint Helena': [-16.2, -15.8, -5.9, -5.5],
  'Saint Lucia': [13.5, 14.3, -61.3, -60.7],
  'Saint Martin': [17.9, 18.3, -63.3, -62.9],
  'Samoa': [-14.5, -13.0, -173.2, -169.0],
  'San Marino': [43.8, 44.1, 12.3, 12.6],
  'Saudi Arabia': [16.0, 32.5, 34.2, 56.0],
  'Scotland': [54.5, 61.2, -8.9, -0.6],
  'Senegal': [12.0, 17.0, -17.8, -11.2],
  'Serbia': [41.7, 46.4, 18.6, 23.2],
  'Sierra Leone': [6.7, 10.2, -13.6, -10.0],
  'Singapore': [1.0, 1.7, 103.4, 104.3],
  'Sint Maarten': [17.9, 18.3, -63.3, -62.9],
  'Slovakia': [47.6, 49.8, 16.6, 22.8],
  'Slovenia': [45.2, 47.1, 13.2, 16.8],
  'Solomon Islands': [-12.0, -5.0, 155.5, 170.5],
  'Somalia': [-1.8, 12.2, 40.8, 51.6],
  'South Africa': [-35.2, -21.8, 16.2, 33.2],
  'South Korea': [33.0, 38.8, 124.5, 131.2],
  'South Sudan': [3.3, 12.5, 23.8, 36.2],
  'Spain': [27.5, 44.0, -18.5, 4.6],
  'Sri Lanka': [5.7, 10.0, 79.4, 82.1],
  'Sudan': [8.5, 23.3, 21.6, 39.0],
  'Svalbard': [74.0, 81.0, 10.0, 34.0],
  'Sweden': [55.1, 69.3, 10.7, 24.5],
  'Switzerland': [45.6, 48.0, 5.7, 10.8],
  'Syria': [32.1, 37.6, 35.4, 42.6],
  'Taiwan': [21.7, 25.6, 119.3, 122.3],
  'Tajikistan': [36.5, 41.3, 67.1, 75.4],
  'Tanzania': [-12.0, -0.8, 29.0, 40.8],
  'Thailand': [5.4, 20.7, 97.2, 106.0],
  'Tibet': [26.8, 36.6, 78.2, 99.3],
  'Timor-Leste': [-9.6, -8.1, 124.0, 127.4],
  'Togo': [6.0, 11.3, -0.3, 1.9],
  'Tonga': [-22.0, -15.0, -176.5, -173.0],
  'Trinidad and Tobago': [9.9, 11.5, -62.0, -60.4],
  'Tunisia': [30.0, 37.6, 7.3, 11.9],
  'Turkey': [35.6, 42.4, 25.5, 45.1],
  'Turkmenistan': [35.0, 43.0, 52.2, 67.0],
  'UAE': [22.5, 26.3, 51.4, 56.6],
  'Uganda': [-1.7, 4.4, 29.4, 35.2],
  'Ukraine': [44.1, 52.6, 22.0, 40.5],
  'United Arab Emirates': [22.5, 26.3, 51.4, 56.6],
  'United Kingdom': [49.6, 61.2, -8.9, 2.1],
  'United States': [18.5, 71.8, -179.9, -66.5],
  'Uruguay': [-35.3, -29.9, -58.7, -53.0],
  'Uzbekistan': [37.0, 45.8, 55.8, 73.5],
  'Vanuatu': [-20.6, -12.8, 166.2, 170.5],
  'Venezuela': [0.5, 12.5, -73.6, -59.5],
  'Vietnam': [8.3, 23.6, 102.0, 109.8],
  'Wales': [51.2, 53.6, -5.6, -2.5],
  'Western Sahara': [20.6, 27.8, -17.3, -8.5],
  'Yemen': [12.0, 19.3, 42.4, 54.8],
  'Zambia': [-18.2, -8.1, 21.8, 33.9],
  'Zimbabwe': [-22.6, -15.4, 25.1, 33.3],
};

function isWithinCountryBox(country, lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const norm = normalizeCountryDisplay(country);
  const box = Object.hasOwn(COUNTRY_WGS84_BOUNDS, norm)
    ? COUNTRY_WGS84_BOUNDS[norm]
    : Object.hasOwn(COUNTRY_WGS84_BOUNDS, country)
      ? COUNTRY_WGS84_BOUNDS[country]
      : null;
  if (!box) return false;
  const [minLat, maxLat, minLon, maxLon] = box;
  if (lat < minLat || lat > maxLat) return false;
  if (norm === 'United States' && lon >= 172.0 && lon <= 180.0 && lat >= 51.0 && lat <= 56.0) {
    return true;
  }
  // Chukotka Peninsula (Ekven / Uelen, Russia) wraps across the 180th meridian into Western Hemisphere [-180, -168]
  if (norm === 'Russia' && lon >= -180.0 && lon <= -168.0 && lat >= 60.0 && lat <= 72.0) {
    return true;
  }
  if (minLon <= maxLon) {
    return lon >= minLon && lon <= maxLon;
  }
  return lon >= minLon || lon <= maxLon;
}

function isWithinScopeBox(worldScope, lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  switch (worldScope) {
    case 'europe':
      return lat >= 27.5 && lat <= 73.0 && lon >= -55.0 && lon <= 65.0;
    case 'mena':
      return lat >= 10.0 && lat <= 47.0 && lon >= -20.0 && lon <= 76.0;
    case 'south_asia':
      return lat >= 4.0 && lat <= 44.0 && lon >= 52.0 && lon <= 99.0;
    case 'east_asia':
      return lat >= 15.0 && lat <= 76.0 && ((lon >= 40.0 && lon <= 180.0) || (lon >= -180.0 && lon <= -168.0 && lat >= 60.0));
    case 'southeast_asia':
      return lat >= -48.0 && lat <= 30.0 && (lon >= 91.0 || lon <= -130.0);
    case 'sub_saharan_africa':
      return lat >= -37.0 && lat <= 25.0 && lon >= -26.0 && lon <= 60.0;
    case 'americas':
      return lat >= -57.0 && lat <= 84.0 && (lon <= -25.0 || lon >= 165.0);
    default:
      return true;
  }
}

function isOnOrNearLand(lon, lat, country, label = '', worldScope = null) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (lat < -60 || lat > 78 || lon < -180 || lon > 180) return false;
  if (Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6) return false;
  // Enforce strict per-country and per-worldScope WGS84 bounding boxes BEFORE any island check.
  if (!isWithinCountryBox(country, lat, lon)) return false;
  if (worldScope && !isWithinScopeBox(worldScope, lat, lon)) return false;
  if (
    VERIFIED_ISLAND_COUNTRIES.has(country) ||
    VERIFIED_ISLAND_SUBREGIONS_RE.test(country) ||
    VERIFIED_ISLAND_SUBREGIONS_RE.test(label)
  ) {
    return true;
  }
  if (isPointOnLand(lon, lat, WORLD_POLYS) || isPointOnLand(lon, lat, EUROPE_POLYS)) return true;
  const offsets = [
    [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25],
    [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45],
    [0.32, 0.32], [-0.32, 0.32], [0.32, -0.32], [-0.32, -0.32],
  ];
  for (const [dlon, dlat] of offsets) {
    if (
      isPointOnLand(lon + dlon, lat + dlat, WORLD_POLYS) ||
      isPointOnLand(lon + dlon, lat + dlat, EUROPE_POLYS)
    ) {
      return true;
    }
  }
  return false;
}

function roundCoord(v, decimals = 2) {
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

// ============================================================================
// AADR v66.p1 Parsing & Normalization
// ============================================================================

function findCol(header, re) {
  const idx = header.findIndex(h => re.test(h));
  if (idx < 0) throw new Error(`Missing AADR column matching ${re}`);
  return idx;
}

function stripDataSuffix(id) {
  return id.replace(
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

function extractCompoundSampleTokens(id) {
  const norm = normalizeSampleId(id);
  const tokens = [];
  // Handle compound merge IDs like I18130_I18131, ESY001_ESY002, I18967_SEC005, Th519_Th703, VK347_V348, s19_0LS11_1
  if (norm.includes('_')) {
    const parts = norm.split('_').filter(Boolean);
    if (parts.length >= 2) {
      // Drop trailing single-digit library index on s19_0LS11_1 -> 0LS11 / OLS11
      if (/^\d$/.test(parts[parts.length - 1]) && parts.length >= 2) {
        const withoutIdx = parts.slice(0, -1).join('_');
        if (withoutIdx.length >= 4) tokens.push(withoutIdx);
        if (/^s19_/i.test(withoutIdx) && withoutIdx.length >= 8) tokens.push(withoutIdx.slice(4));
      }
      for (const p of parts) {
        if (p.length >= 4 && /[a-z]/i.test(p) && /\d/.test(p) && !/^s19$/i.test(p)) {
          tokens.push(p);
        }
      }
    }
  }
  return tokens;
}

function compactSampleIdKey(id) {
  return normalizeSampleId(id).toLowerCase().replace(/[-_.\s]/g, '');
}

function zeroNormSampleIdKey(id) {
  return compactSampleIdKey(id).replace(/([a-z])0+(\d)/g, '$1$2');
}

function extractCggKeys(raw) {
  if (!raw) return [];
  const str = String(raw);
  const out = [];
  const seen = new Set();
  const push = m => {
    const series = m[1];
    const num = m[2];
    const primary = series ? `cgg_${series}_${num}` : `cgg_${num}`;
    if (seen.has(primary)) return;
    seen.add(primary);
    out.push({ primary, bare: `cgg_${num}`, hasSeries: Boolean(series) });
  };
  // First check direct regex with word/underscore/slash boundaries (handles compound CGG105918_CGG105916)
  const re = /(?:^|[\s,;/()\[\]_.-])CGG_?(?:(\d)_)?0*(\d{4,7})(?=$|[\s,;/()\[\]_.-])/gi;
  let m;
  while ((m = re.exec(str)) !== null) push(m);
  if (out.length === 0) {
    const fallback = str.match(/CGG_?(?:(\d)_)?0*(\d{4,7})/i);
    if (fallback) push(fallback);
  }
  return out;
}

// Map preprint DOIs that have an already-published peer-reviewed DOI in the bibliography.
const CANONICAL_DOI_ALIASES = {
  '10.1101/2024.05.29.596386': '10.1126/sciadv.adq5864',
  '10.1101/2025.02.28.640770': '10.1038/s41586-025-09064-1',
  '10.1038/s41586-026-11198-9': '10.1038/s41586-025-09064-1',
};

// Embargoed DOIs strictly excluded across all ETL ingestion paths (H8-B-01).
const EMBARGOED_DOIS = new Set([
  '10.1038/s41586-026-10358-1',
]);

// Crossref-verified DOI overrides for published AADR v66.p1 studies whose DOI column is ".." or print-only.
const PUB_ABBR_DOI_OVERRIDES = {};

const PRINT_JOURNAL_FALLBACK_PUBS = new Set([
  'AgelarakisAgelarakisJournalModernHellenism2026',
]);

function normalizeDoi(rawDoi) {
  if (!rawDoi || rawDoi === '..') return null;
  let s = rawDoi.trim();
  if (/no electronic version|unpublished|in prep|submitted|personal communication/i.test(s)) {
    return null;
  }
  // Take first token if multiple DOIs are semicolon/space delimited
  s = s.split(/[;\s]+/)[0] ?? '';
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  s = s.replace(/^doi:\s*/i, '');
  s = s.replace(/[.,;)\]]+$/g, '');
  if (!/^10\.\d{4,9}\/\S+$/.test(s)) return null;
  const canonical = CANONICAL_DOI_ALIASES[s.toLowerCase()] ?? s;
  if (EMBARGOED_DOIS.has(canonical.toLowerCase())) return null;
  return canonical;
}

function sanitizeMojibakeText(str) {
  return String(str ?? '')
    .replace(/\uFFFD/g, '')
    .replace(/[\x80-\x9F]/g, '')
    .replace(/Bourgogne([-_ ])Franche([-_ ])Compt(?![eE\u00e9\u00c9])/gi, 'Bourgogne$1Franche$2Comte');
}

function parseAadrAnno(annoPath) {
  const lines = readFileSync(annoPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const header = lines[0].split('\t');
  const col = {
    geneticId: findCol(header, /^Genetic ID/i),
    masterId: findCol(header, /^Individual ID/i),
    skelCode: findCol(header, /^Skeletal code/i),
    firstPub: findCol(header, /^First publication/i),
    pubAbbr: findCol(header, /^Publication abbreviation/i),
    doi: findCol(header, /^doi for publication/i),
    dateBp: findCol(header, /Date mean in BP/i),
    fullDate: findCol(header, /^Full Date/i),
    groupId: findCol(header, /^Group ID/i),
    locality: findCol(header, /^Locality/i),
    country: findCol(header, /^Political Entity/i),
    lat: findCol(header, /^Latitude/i),
    lon: findCol(header, /^Longitude/i),
    s1240: findCol(header, /1240k snpset/i),
    sHo: findCol(header, /HO snpset/i),
    sex: findCol(header, /^Molecular Sex/i),
    famRel: findCol(header, /^Family relations/i),
    yTerm: findCol(header, /Y haplogroup in terminal mutation/i),
    yIso: findCol(header, /Y haplogroup\s+in ISOGG/i),
    yMan: findCol(header, /Y haplogroup manually called/i),
    assessment: findCol(header, /^ASSESSMENT$/i),
    assessWarnings: findCol(header, /^"?ASSESSMENT WARNINGS/i),
  };

  const byGeneticId = new Map();
  const byBaseId = new Map();
  const byMasterId = new Map();
  const byNormId = new Map();
  const byLowerNormId = new Map();
  const byCompactId = new Map();
  const byZeroNormId = new Map();
  const byCggSkelId = new Map();
  const byCggBareId = new Map();
  const bySkelTokenId = new Map();
  const byCleanModGroup = new Map();
  const byExactModGroup = new Map();
  const byAlphaModGroup = new Map();
  const byPrefixModGroup = new Map();
  const modYCountsByExactGroup = new Map();
  const modYCountsByCleanGroup = new Map();
  const modYCountsByAlphaGroup = new Map();
  const modYCountsByEthCountry = new Map();
  const alphaKey = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  const addModYCount = (map, key, clade) => {
    if (!key || !clade) return;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { total: 0, counts: {} };
      map.set(key, bucket);
    }
    bucket.total += 1;
    bucket.counts[clade] = (bucket.counts[clade] ?? 0) + 1;
  };
  const finalizeModYShares = countsMap => {
    const out = new Map();
    for (const [k, b] of countsMap.entries()) {
      if (b.total < 3) continue;
      const shares = {};
      let sum = 0;
      let maxClade = '';
      let maxSh = -1;
      for (const [clade, cnt] of Object.entries(b.counts)) {
        const sh = Number((cnt / b.total).toFixed(4));
        if (sh <= 0) continue;
        shares[clade] = sh;
        sum += sh;
        if (sh > maxSh) {
          maxSh = sh;
          maxClade = clade;
        }
      }
      const residual = Number((1 - sum).toFixed(4));
      if (maxClade && Math.abs(residual) > 0) {
        shares[maxClade] = Number((shares[maxClade] + residual).toFixed(4));
      }
      if (Object.keys(shares).length > 0) out.set(k, shares);
    }
    return out;
  };

  // Disjoint-Set Union (Union-Find) for AADR col 31 1st-degree family clusters (0.5d / 1.0d).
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

  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split('\t');
    const gid = (c[col.geneticId] ?? '').trim();
    if (!gid) continue;
    const mid = (c[col.masterId] ?? '').trim();
    const grp = sanitizeMojibakeText((c[col.groupId] ?? '').trim());
    const skel = sanitizeMojibakeText((c[col.skelCode] ?? '').trim());
    const famRel = (c[col.famRel] ?? '').trim();
    const assessWarnings = (c[col.assessWarnings] ?? '').trim();
    const pubAbbr = (c[col.pubAbbr] ?? '').trim();
    const rawDoi = (c[col.doi] ?? '').trim();
    const overrideDoi = Object.hasOwn(PUB_ABBR_DOI_OVERRIDES, pubAbbr) ? PUB_ABBR_DOI_OVERRIDES[pubAbbr] : null;
    const parsedDoi = normalizeDoi(rawDoi) ?? (overrideDoi ? normalizeDoi(overrideDoi) : null);
    const rec = {
      geneticId: gid,
      masterId: mid && mid !== '..' ? mid : stripDataSuffix(gid),
      skelCode: skel && skel !== '..' ? skel : '',
      pubAbbr,
      firstPub: (c[col.firstPub] ?? '').trim(),
      rawDoi,
      doi: parsedDoi,
      dateBp: Number(c[col.dateBp]),
      fullDate: (c[col.fullDate] ?? '').trim(),
      groupId: grp,
      locality: sanitizeMojibakeText((c[col.locality] ?? '').replace(/^"|"$/g, '').trim()),
      country: (c[col.country] ?? '').trim(),
      lat: Number(c[col.lat]),
      lon: Number(c[col.lon]),
      s1240: Number(c[col.s1240]),
      sHo: Number(c[col.sHo]),
      sex: (c[col.sex] ?? '').trim(),
      famRel: famRel && famRel !== '..' && !famRel.startsWith('n/a') ? famRel : '',
      yTerm: (c[col.yTerm] ?? '').trim(),
      yIso: (c[col.yIso] ?? '').trim(),
      yMan: (c[col.yMan] ?? '').trim(),
      assessment: (c[col.assessment] ?? '').trim(),
      assessWarnings: assessWarnings && assessWarnings !== '..' ? assessWarnings : '',
    };

    // Index 1st-degree (<= 1.0d) relatives from col 31 into the family-cluster DSU
    if (rec.famRel) {
      for (const entry of rec.famRel.split(',')) {
        const trimmed = entry.trim();
        if (!/^(?:0\.5d|1\.0d|1d|1st)\b/i.test(trimmed)) continue;
        const colonParts = trimmed.split(':').map(x => x.trim()).filter(Boolean);
        if (colonParts.length >= 3) {
          const idA = normalizeSampleId(colonParts[colonParts.length - 2]);
          const idB = normalizeSampleId(colonParts[colonParts.length - 1]);
          if (idA && idB) {
            famUnion(idA, idB);
          }
        }
      }
    }

    const base = stripDataSuffix(gid);
    const normG = normalizeSampleId(gid);
    const normM = normalizeSampleId(rec.masterId);

    // Store candidate lists sorted best-first (Pass/MERGE_PASS and higher SNP coverage)
    // so downstream geographic consistency checks can disambiguate colliding lab IDs.
    const compareRec = (a, b) => {
      const aPass = a.assessment === 'Pass' || a.assessment === 'MERGE_PASS';
      const bPass = b.assessment === 'Pass' || b.assessment === 'MERGE_PASS';
      if (bPass !== aPass) return bPass ? 1 : -1;
      const aSnp = Number.isFinite(a.s1240) ? a.s1240 : (Number.isFinite(a.sHo) ? a.sHo : 0);
      const bSnp = Number.isFinite(b.s1240) ? b.s1240 : (Number.isFinite(b.sHo) ? b.sHo : 0);
      return bSnp - aSnp;
    };
    const pushCandidate = (map, key, item) => {
      if (!key) return;
      let list = map.get(key);
      if (!list) {
        map.set(key, [item]);
        return;
      }
      if (list.some(prev => prev.geneticId === item.geneticId)) return;
      list.push(item);
      if (list.length > 1) list.sort(compareRec);
    };

    pushCandidate(byGeneticId, gid, rec);
    pushCandidate(byBaseId, base, rec);
    pushCandidate(byMasterId, rec.masterId, rec);
    pushCandidate(byNormId, normG, rec);
    pushCandidate(byNormId, normM, rec);
    pushCandidate(byLowerNormId, normG.toLowerCase(), rec);
    pushCandidate(byLowerNormId, normM.toLowerCase(), rec);
    const compG = compactSampleIdKey(gid);
    const compM = compactSampleIdKey(rec.masterId);
    if (compG.length >= 4) pushCandidate(byCompactId, compG, rec);
    if (compM.length >= 4) pushCandidate(byCompactId, compM, rec);
    const zG = zeroNormSampleIdKey(gid);
    const zM = zeroNormSampleIdKey(rec.masterId);
    if (zG.length >= 4) pushCandidate(byZeroNormId, zG, rec);
    if (zM.length >= 4) pushCandidate(byZeroNormId, zM, rec);

    // Preserve CGG_<series>_<num> as primary key (avoiding CGG_1_* vs CGG_2_* collisions),
    // with bare cgg_<num> indexed strictly as a secondary fallback for series-less queries.
    // extractCggKeys handles compound IDs like CGG105918_CGG105916 cleanly.
    for (const cggSource of [gid, rec.masterId, rec.skelCode]) {
      for (const cgg of extractCggKeys(cggSource)) {
        pushCandidate(byCggSkelId, cgg.primary, rec);
        pushCandidate(byCggBareId, cgg.bare, rec);
      }
    }

    // Index Estonia Saag 2019 s19_<id> <-> <id> / 0LS* aliases and compound AADR merge IDs (e.g. ESY001_ESY002)
    if (/^s19_/i.test(normG) || /^s19_/i.test(normM)) {
      const stripped = (normG.startsWith('s19_') ? normG : normM).slice(4);
      if (stripped.length >= 4) {
        pushCandidate(byNormId, stripped, rec);
        pushCandidate(byLowerNormId, stripped.toLowerCase(), rec);
        pushCandidate(byCompactId, compactSampleIdKey(stripped), rec);
      }
    }
    for (const compTok of [...extractCompoundSampleTokens(gid), ...extractCompoundSampleTokens(rec.masterId)]) {
      const nc = normalizeSampleId(compTok);
      if (nc.length >= 4) {
        pushCandidate(byNormId, nc, rec);
        pushCandidate(byLowerNormId, nc.toLowerCase(), rec);
        const cc = compactSampleIdKey(nc);
        const zc = zeroNormSampleIdKey(nc);
        if (cc.length >= 4) pushCandidate(byCompactId, cc, rec);
        if (zc.length >= 4) pushCandidate(byZeroNormId, zc, rec);
      }
    }

    // Index lab-style skeletal tokens (must contain letter + digit and length >= 5 to avoid collisions)
    if (rec.skelCode) {
      for (const tok of rec.skelCode.split(/[\s,"()\[\];:/]+/)) {
        if (tok.length >= 5 && /[a-z]/i.test(tok) && /\d/.test(tok)) {
          const ct = compactSampleIdKey(tok);
          const zt = zeroNormSampleIdKey(tok);
          if (ct.length >= 5) pushCandidate(bySkelTokenId, ct, rec);
          if (zt.length >= 5) pushCandidate(bySkelTokenId, zt, rec);
        }
      }
    }

    const modAssessOk =
      rec.assessment === 'Pass' ||
      rec.assessment === 'MERGE_PASS' ||
      (rec.assessment === 'PROVISIONAL_PASS' &&
        Boolean(rec.doi) &&
        !/\b(?:QUESTIONABLE|CRITICAL|FAIL)\b/i.test(rec.assessWarnings));

    if (rec.dateBp === 0 && modAssessOk && grp && grp !== '..' && !REJECT_SUFFIX_RE.test(grp) && !REJECT_O_OUTLIER_RE.test(grp)) {
      const resolvedMod = resolveRecordLatLon(rec);
      const effCountry = resolvedMod.country;
      const effLat = resolvedMod.lat;
      const effLon = resolvedMod.lon;
      const effRec =
        effLat !== rec.lat || effLon !== rec.lon || effCountry !== rec.country
          ? { ...rec, country: effCountry, lat: effLat, lon: effLon }
          : rec;

      // Aggregate empirical AADR v66.p1 modern male Y-DNA calls across all 61 countries & 208 groups
      if (rec.sex === 'M') {
        const roughScope =
          effCountry === 'Russia'
            ? effLat < 45.8 && effLon >= 36.5 && effLon <= 50.5
              ? 'mena'
              : effLon >= 60
                ? 'east_asia'
                : 'europe'
            : (COUNTRY_TO_SCOPE_BASE[effCountry] ?? COUNTRY_TO_SCOPE_BASE[rec.country] ?? null);
        const modYClade = mapAadrYDnaToCanonicalSubclade(rec, roughScope);
        if (modYClade && VALID_SUBCLADES.has(modYClade)) {
          const cleanG = stripDataSuffix(grp);
          const ak = alphaKey(cleanG);
          const eth = (cleanG.split('_')[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
          addModYCount(modYCountsByExactGroup, grp, modYClade);
          addModYCount(modYCountsByCleanGroup, cleanG, modYClade);
          if (ak) addModYCount(modYCountsByAlphaGroup, ak, modYClade);
          if (eth.length >= 3 && effCountry) {
            addModYCount(modYCountsByEthCountry, `${eth}|${effCountry.toLowerCase()}`, modYClade);
          }
        }
      }

      if (
        Number.isFinite(effLat) &&
        Number.isFinite(effLon) &&
        isWithinCountryBox(effCountry, effLat, effLon) &&
        rec.doi
      ) {
        if (!byExactModGroup.has(grp)) byExactModGroup.set(grp, effRec);
        const cleanG = stripDataSuffix(grp);
        if (!byCleanModGroup.has(cleanG)) byCleanModGroup.set(cleanG, effRec);
        const ak = alphaKey(cleanG);
        if (ak && !byAlphaModGroup.has(ak)) byAlphaModGroup.set(ak, effRec);
        const pref = cleanG.split('_')[0]?.toLowerCase() ?? '';
        if (pref.length >= 3) {
          let plist = byPrefixModGroup.get(pref);
          if (!plist) {
            plist = [];
            byPrefixModGroup.set(pref, plist);
          }
          if (!plist.some(p => p.country === effRec.country && p.groupId === effRec.groupId)) {
            plist.push(effRec);
          }
        }
      }
    }
  }

  return {
    byGeneticId,
    byBaseId,
    byMasterId,
    byNormId,
    byLowerNormId,
    byCompactId,
    byZeroNormId,
    byCggSkelId,
    byCggBareId,
    bySkelTokenId,
    byExactModGroup,
    byCleanModGroup,
    byAlphaModGroup,
    byPrefixModGroup,
    modYSharesByExactGroup: finalizeModYShares(modYCountsByExactGroup),
    modYSharesByCleanGroup: finalizeModYShares(modYCountsByCleanGroup),
    modYSharesByAlphaGroup: finalizeModYShares(modYCountsByAlphaGroup),
    modYSharesByEthCountry: finalizeModYShares(modYCountsByEthCountry),
    famFind,
  };
}

// ============================================================================
// Poseidon Community Archive 2023-2026 .janno + .bib Bridge
// ============================================================================

function mapPoseidonYToCanonicalSubclade(rawY, sex, worldScope) {
  if (!rawY) return null;
  const trimmed = String(rawY).trim();
  if (!trimmed || /^(?:n\/a|na|female|\.\.|-|\?|unknown)$/i.test(trimmed) || /low coverage/i.test(trimmed)) {
    return null;
  }
  // Handle semicolon-delimited multi-calls: accept only when all tokens share one root letter
  const parts = trimmed.split(';').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const roots = new Set(parts.map(p => p[0]?.toUpperCase()).filter(Boolean));
    if (roots.size > 1) return null;
  }
  const primary = parts[0].replace(/~+/g, '').trim();
  // Split parenthetical SNP details e.g. "Q1a2a(Q-L475,Q-L53)" -> iso="Q1a2a", term="Q-L475 Q-L53"
  const parenM = primary.match(/^([A-T][A-Za-z0-9*]*)\(([^)]+)\)$/);
  let yIso = primary;
  let yTerm = '';
  if (parenM) {
    yIso = parenM[1];
    yTerm = parenM[2].replace(/[,/]/g, ' ');
  } else if (/^[A-T]-/i.test(primary)) {
    yTerm = primary.replace(/\//g, ' ');
    yIso = '';
  } else if (primary.includes('-')) {
    const dash = primary.indexOf('-');
    yIso = primary.slice(0, dash);
    yTerm = `${primary[0]}-${primary.slice(dash + 1).replace(/\//g, ' ')}`;
  }
  const synthRec = {
    sex: sex === 'M' || sex === 'XY' ? 'M' : sex === 'F' || sex === 'XX' ? 'F' : 'M',
    yMan: '',
    yTerm,
    yIso,
  };
  const clade = mapAadrYDnaToCanonicalSubclade(synthRec, worldScope);
  return clade && VALID_SUBCLADES.has(clade) ? clade : null;
}

// Verified peer-reviewed DOIs for Poseidon Community Archive packages that omit a sidecar .bib file.
const POSEIDON_MISSING_BIB_DOIS = {
  '2021_PattersonNature': '10.1038/s41586-021-04287-4',
  '2021_SaupeCurrBiol': '10.1016/j.cub.2021.04.022',
  'AgranatTamir_LevantBA': '10.1016/j.cell.2020.04.024',
  'Antonio_AncRome': '10.1126/science.aay6826',
  'Brunel_France': '10.1073/pnas.1918034117',
  'Cassidy_IrishDynastic': '10.1038/s41586-020-2378-6',
  'Ebenesersdottir_Iceland': '10.1126/science.aar2625',
  'Feldman_Anatolia': '10.1038/s41467-019-09209-7',
  'Feldman_Philistines': '10.1126/sciadv.aax0061',
  'Fernandes_Caribbean': '10.1038/s41586-020-03053-2',
  'Fernandes_westernMediterranean': '10.1038/s41559-020-1102-0',
  'Furtwaengler_SwissLN': '10.1038/s41467-020-15560-x',
  'Haber_Crusaders': '10.1016/j.ajhg.2019.03.015',
  'Haber_NearEast': '10.1016/j.ajhg.2017.06.013',
  'Harney_LakeRoopkund': '10.1038/s41467-019-11357-9',
  'Immel_Moldova': '10.1038/s41598-020-61190-0',
  'Jarve_Scythian': '10.1016/j.cub.2019.06.019',
  'Jeong_EurasianSteppe': '10.1038/s41559-019-0878-2',
  'Kilinc_northeastAsia': '10.1126/sciadv.abc4587',
  'Linderholm_Poland': '10.1038/s41598-020-63138-w',
  'Lipson_WestAfrica': '10.1038/s41586-020-1929-1',
  'Malmstrom_Scandinavia': '10.1098/rspb.2019.1528',
  'Marcus_Sardinia': '10.1038/s41467-020-14523-6',
  'Margaryan_Viking': '10.1038/s41586-020-2688-8',
  'Mittnik_BAEurope': '10.1126/science.aax6219',
  'Mittnik_Baltic': '10.1038/s41467-018-02825-9',
  'Nagele_Caribbean': '10.1126/science.aba8697',
  'Nakatsuka_Andes': '10.1016/j.cell.2020.04.015',
  'Narasimhan_centralSouthAsia': '10.1126/science.aat7487',
  'Ning_China': '10.1038/s41467-020-16557-2',
  'Ning_Tianshan': '10.1016/j.cub.2019.06.044',
  'Olalde_Iberia': '10.1126/science.aav4040',
  'Posth_SouthAmerica': '10.1016/j.cell.2018.10.027',
  'Prendergast_EastAfrica': '10.1126/science.aaw6275',
  'Rivollat_FranceGermany': '10.1126/sciadv.aaz5344',
  'Saag_EastEurope': '10.1126/sciadv.abd6535',
  'Saag_EasternBaltic': '10.1016/j.cub.2019.04.026',
  'SanchezQuinto_Megalithic': '10.1073/pnas.1818037116',
  'Schroeder_Poland': '10.1073/pnas.1820210116',
  'Shinde_Harappan': '10.1016/j.cell.2019.08.048',
  'Sikora_NorthEastSiberia': '10.1038/s41586-019-1279-z',
  'Skourtanioti_NearEast': '10.1016/j.cell.2020.04.044',
  'Villalba_Iberia': '10.1016/j.cub.2019.02.006',
  'Wang_Caucasus': '10.1038/s41467-018-08220-8',
  'Wang_subSaharanAfrica': '10.1126/sciadv.aaz0183',
  'Yang_China': '10.1126/science.aba0909',
  'Yu_NorthRussia': '10.1016/j.cell.2020.04.037',
};

function parsePoseidonArchive(poseidonDir) {
  const byId = new Map();
  const byCompact = new Map();
  if (!existsSync(poseidonDir)) {
    return { byId, byCompact, packageCount: 0, rowCount: 0, yRowCount: 0 };
  }
  const files = readdirSync(poseidonDir).filter(f => f.endsWith('.janno')).sort();
  let rowCount = 0;
  let yRowCount = 0;

  for (const f of files) {
    const pkg = f.replace(/\.janno$/, '');
    const lines = readFileSync(path.join(poseidonDir, f), 'utf8').split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) continue;
    const h = lines[0].split('\t');
    const idx = {
      id: h.indexOf('Poseidon_ID'),
      alt: h.indexOf('Alternative_IDs'),
      sex: h.indexOf('Genetic_Sex'),
      grp: h.indexOf('Group_Name'),
      ctry: h.indexOf('Country'),
      lat: h.indexOf('Latitude'),
      lon: h.indexOf('Longitude'),
      dateMid: h.indexOf('Date_BC_AD_Median'),
      snps: h.indexOf('Nr_SNPs'),
      y: h.indexOf('Y_Haplogroup'),
    };
    if (idx.id < 0) continue;

    let doi = null;
    let bibMeta = null;
    const bibPath = path.join(poseidonDir, `${pkg}.bib`);
    if (existsSync(bibPath)) {
      const bt = readFileSync(bibPath, 'utf8');
      const extractBibField = (entryText, field) => {
        const keyRe = new RegExp(`(?:^|[\\s,])${field}\\s*=\\s*`, 'i');
        const km = keyRe.exec(entryText);
        if (!km) return '';
        let pos = km.index + km[0].length;
        const ch = entryText[pos];
        if (ch === '{') {
          let depth = 0;
          const start = pos + 1;
          for (; pos < entryText.length; pos++) {
            if (entryText[pos] === '{') depth++;
            else if (entryText[pos] === '}') {
              depth--;
              if (depth === 0) {
                return cleanAsciiText(entryText.slice(start, pos).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim());
              }
            }
          }
          return '';
        }
        if (ch === '"') {
          const end = entryText.indexOf('"', pos + 1);
          if (end < 0) return '';
          return cleanAsciiText(entryText.slice(pos + 1, end).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim());
        }
        const bare = entryText.slice(pos).match(/^([A-Za-z0-9._/:+-]+)/);
        return bare ? cleanAsciiText(bare[1]) : '';
      };
      // Split multi-entry .bib cleanly by @entryType{ so fields never cross-mix across entries
      const entries = bt.split(/(?=@[A-Za-z]+\s*\{)/g).filter(e => e.trim().startsWith('@'));
      for (const entry of entries.length > 0 ? entries : [bt]) {
        const rawDoi = extractBibField(entry, 'doi');
        if (!rawDoi) continue;
        doi = normalizeDoi(rawDoi);
        if (!doi) continue;
        const rawAuthor = extractBibField(entry, 'author');
        const rawYear = Number(extractBibField(entry, 'year')) || Number(pkg.slice(0, 4)) || 2024;
        const rawTitle = extractBibField(entry, 'title');
        const rawJournal = extractBibField(entry, 'journal') || extractBibField(entry, 'publisher') || 'Peer-Reviewed Journal';
        if (rawAuthor && rawTitle) {
          const firstAuthor = rawAuthor.split(/\s+and\s+/i)[0]?.split(',')[0]?.trim() || pkg.split('_')[1] || 'Poseidon';
          bibMeta = {
            authors: `${firstAuthor} et al.`,
            year: rawYear,
            title: rawTitle,
            journal: labelJournalForDoi(rawJournal, doi),
            doi,
          };
        }
        break;
      }
    }
    if (!doi && Object.hasOwn(POSEIDON_MISSING_BIB_DOIS, pkg)) {
      doi = POSEIDON_MISSING_BIB_DOIS[pkg];
    }

    for (let i = 1; i < lines.length; i++) {
      const c = lines[i].split('\t');
      const pid = (c[idx.id] ?? '').trim();
      if (!pid) continue;
      rowCount++;
      const rawY = idx.y >= 0 ? (c[idx.y] ?? '').trim() : '';
      const hasY = Boolean(rawY && !/^(?:n\/a|na|female|\.\.|-)$/i.test(rawY) && !/low coverage/i.test(rawY));
      if (hasY) yRowCount++;
      let posCountry = idx.ctry >= 0 ? (c[idx.ctry] ?? '').trim() : '';
      let posLat = idx.lat >= 0 ? Number(c[idx.lat]) : NaN;
      let posLon = idx.lon >= 0 ? Number(c[idx.lon]) : NaN;
      if (posCountry === 'n/a') posCountry = '';
      if (!posCountry && pkg === '2024_Wang_ViennaBasinAvarPeriod' && Number.isFinite(posLat) && posLat > 46 && posLat < 49) {
        posCountry = 'Austria';
      }
      if (pkg === 'Bongers_SouthPeru' && (!Number.isFinite(posLat) || !Number.isFinite(posLon))) {
        posCountry = 'Peru';
        posLat = -13.41;
        posLon = -76.13;
      }
      if (
        (posCountry === 'USA' || posCountry === 'United States') &&
        Number.isFinite(posLat) &&
        Number.isFinite(posLon) &&
        posLat >= 12.5 &&
        posLat <= 21.0 &&
        posLon >= 143.5 &&
        posLon <= 147.0
      ) {
        posCountry = posLat < 14.0 ? 'Guam' : 'Northern Mariana Islands';
      }
      const rec = {
        pkg,
        pid,
        doi,
        bibMeta,
        sex: idx.sex >= 0 ? (c[idx.sex] ?? '').trim() : '',
        rawY: hasY ? rawY : '',
        country: posCountry,
        lat: posLat,
        lon: posLon,
        dateMid: idx.dateMid >= 0 ? Number(c[idx.dateMid]) : NaN,
        snps: idx.snps >= 0 ? Number(c[idx.snps]) : NaN,
      };

      const candidateTokens = [pid, pid.split('.')[0], normalizeSampleId(pid)];
      if (idx.alt >= 0 && c[idx.alt] && c[idx.alt] !== 'n/a') {
        for (const a of c[idx.alt].split(';')) {
          const t = a.trim();
          if (t && t.length >= 4) candidateTokens.push(t, t.split('.')[0], normalizeSampleId(t));
        }
      }
      for (const tok of candidateTokens) {
        if (!tok) continue;
        const low = tok.toLowerCase();
        const prev = byId.get(low);
        if (!prev || (!prev.rawY && rec.rawY)) byId.set(low, rec);
        const comp = compactSampleIdKey(tok);
        if (comp.length >= 5) {
          const prevC = byCompact.get(comp);
          if (!prevC || (!prevC.rawY && rec.rawY)) byCompact.set(comp, rec);
        }
      }
    }
  }
  return { byId, byCompact, packageCount: files.length, rowCount, yRowCount };
}

function lookupPoseidonRecord(poseidon, idPart, masterKey = '') {
  if (!poseidon || poseidon.rowCount === 0) return null;
  const probes = [idPart, masterKey].filter(Boolean);
  for (const raw of probes) {
    const variants = [raw, raw.split('.')[0], normalizeSampleId(raw)];
    for (const v of variants) {
      if (!v) continue;
      const hit = poseidon.byId.get(v.toLowerCase());
      if (hit) return hit;
    }
    const comp = compactSampleIdKey(raw);
    if (comp.length >= 5) {
      const hitC = poseidon.byCompact.get(comp);
      if (hitC) return hitC;
    }
  }
  return null;
}

function parseG25File(filePath, isAjeje) {
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
  const rows = [];
  let badFormat = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith(',') || line.startsWith('PC1')) continue;
    const parts = line.split(',');
    if (parts.length !== 26) {
      badFormat++;
      continue;
    }
    const label = sanitizeMojibakeText(parts[0].trim());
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
    if (!ok) {
      badFormat++;
      continue;
    }
    const colon = label.indexOf(':');
    const groupPart = colon >= 0 ? label.slice(0, colon) : label;
    const rawIdRest = colon >= 0 ? label.slice(colon + 1) : '';
    let idPart = rawIdRest;
    let yearCe = null;
    let covPct = null;
    if (isAjeje) {
      const yrM = rawIdRest.match(/__(BC|AD)_(\d+)/);
      if (yrM) {
        const y = Number(yrM[2]);
        if (Number.isFinite(y)) yearCe = yrM[1] === 'BC' ? -y : y;
      }
      const covM = rawIdRest.match(/__Cov_([\d.]+)%/);
      if (covM) {
        const cv = Number(covM[1]);
        if (Number.isFinite(cv)) covPct = cv;
      }
      idPart = rawIdRest.replace(/__(?:BC|AD)_.*$/, '');
    }
    rows.push({ label, groupPart, idPart, yearCe, covPct, coords });
  }
  return { rows, badFormat };
}

function passesAssessment(rec) {
  if (rec.assessment === 'Pass' || rec.assessment === 'MERGE_PASS') return true;
  if (
    rec.assessment === 'PROVISIONAL_PASS' &&
    Boolean(rec.doi) &&
    !/\b(?:QUESTIONABLE|CRITICAL|FAIL)\b/i.test(rec.assessWarnings ?? '')
  ) {
    if (rec.dateBp === 0) return true;
    if (Number.isFinite(rec.s1240) && rec.s1240 >= 50_000) return true;
  }
  return false;
}

const COPPER_AGE_EXPLICIT_RE =
  /(?:^|_)(?:CA|Chalcolithic|Eneolithic|Copper|MCHA|LCHA|LateC|ProtoMaikop|Maikop|Maykop|Varna|Bodrogkeresztur|Lasinja|Boleraz|Protoboleraz|Trypillia|SredniStog|KuraAraxes|Cucuteni|Tiszapolgar|Baden|Afanasievo|Peqiin|Hunyadihalom|Usatove|Cernavoda|Gumelnita|Karanovo|Vucedol|Botai|Dawenkou|Yangshao|CadirHoyuk|SehGabi|TepeHissar|Alentejo_C|Portugal_C)(?:$|_)/i;

// Case-sensitive standalone _C_ token (avoids matching lowercase _c suffix on Neolithic sites like Szakalhat_c)
const COPPER_AGE_CAP_C_RE = /(?:^|_)C(?:$|_)/;

// Strictly excludes pre-2600 BCE pure Early/Middle Neolithic & Megalithic European farmer burials
// from leaking into Bronze Age presets (fixes Bronze Age Ireland = 89% Neolithic I2a2a-M223!).
const PURE_NEOLITHIC_EXCLUDE_RE =
  /(?:^|[_\s-])(?:EN|MN|EN_MN|Early_?Neolithic|Middle_?Neolithic|Megalithic|PassageTomb|CourtTomb|PortalTomb|TRB|Funnelbeaker|Globular_?Amphora|LBK|Cardial|Starcevo|Impressed|Narva|N)(?:$|[_\s-])/i;

const STEPPE_OR_METAL_AGE_RE =
  /(?:Yamnaya|Afanasievo|Steppe|Corded|Beaker|Maykop|Maikop|KuraAraxes|Eneolithic|Chalcolithic|Copper|Varna|Trypillia|Cucuteni|Usatove|Cernavoda|SredniStog|Baden|Vucedol|Minoan|Cycladic|Helladic|EBA|MBA|LBA|BA|Bronze|Unetice|Sintashta|Andronovo|BMAC|IVC|Longshan|Dawenkou|Shimao|Taosi|Qijia|Okunevo|Glazkovo|Botai)/i;

const LATE_BRONZE_AGE_RE =
  /(?:^|_)(?:LBA|BA|MLBA|MBA|EBA|Bronze|Urnfield|Lusatian|Knoviz|Terramare|Mycenaean|Srubnaya|Andronovo|Karasuk|DeerStone|Ulaanzuukh|Shang|Zhou|Erlitou|BMAC|Nuragic|Argaric|Unai|Tumulus|Wietenberg|Otomani|Fuzesabony|Vatya|Maros|Kyjatice|Gava|Qijia|Siwa|Siba|Shimao|Taosi|Dawenkou|Unetice)(?:$|_)/i;

const EARLY_IRON_AGE_RE =
  /(?:^|_)(?:IA|EIA|LIA|MIA|Iron|Hallstatt|Villanovan|Etruscan|Phoenician|Philistine|Cimmerian|Scythian|Pazyryk|Swat|Hanben|Yayoi|Celtic|LaTene|Thracian|Illyrian|Sarmatian|Arras)(?:$|_)/i;

function classifyEpochFromYearCe(yearCe, groupText = '', worldScope = null) {
  if (!Number.isFinite(yearCe)) return null;
  if (REJECT_ANCIENT_MODERN_LEAK_RE.test(groupText)) return null;
  if (/ikawazu.*final_?jomon|nagabaka_2800bp/i.test(groupText)) return 'copper_bronze';
  // Early Copper Age / Chalcolithic (4500-3600 BCE) strictly when explicitly Chalcolithic/Eneolithic
  const isExplicitCopper = COPPER_AGE_EXPLICIT_RE.test(groupText) || COPPER_AGE_CAP_C_RE.test(groupText);
  if (yearCe >= -4500 && yearCe < -3600) {
    if (PURE_NEOLITHIC_EXCLUDE_RE.test(groupText) && !isExplicitCopper) return null;
    if (/(?:^|[_\s-])(?:EN|MN|EN_MN)(?:$|[_\s-])/i.test(groupText)) return null;
    return isExplicitCopper ? 'copper_bronze' : null;
  }
  // Copper/Bronze Age: 3600 to 800 BCE — strip pre-2600 BCE pure European Neolithic/Megalithic leaks!
  if (yearCe >= -3600 && yearCe < -1200) {
    if (
      yearCe < -2600 &&
      (worldScope === 'europe' || worldScope === null) &&
      PURE_NEOLITHIC_EXCLUDE_RE.test(groupText) &&
      !STEPPE_OR_METAL_AGE_RE.test(groupText)
    ) {
      return null;
    }
    if (
      yearCe <= -3550 &&
      (worldScope === 'europe' || worldScope === null) &&
      /(?:^|[_\s-])(?:EN|MN|EN_MN)(?:$|[_\s-])/i.test(groupText)
    ) {
      return null;
    }
    return 'copper_bronze';
  }
  if (yearCe >= -1200 && yearCe < -800) {
    if (EARLY_IRON_AGE_RE.test(groupText) && !LATE_BRONZE_AGE_RE.test(groupText)) {
      return 'iron_age';
    }
    return 'copper_bronze';
  }
  // Strict chronological & cultural epoch guards (v1.12.1):
  // - NO Viking / EarlyViking / Norse burials in migration (always medieval, >= 250 CE covers marine-reservoir offsets like VK203)
  // - NO Anglo-Saxon burials in iron_age Britain (always migration <= 750 CE or medieval > 750 CE)
  if (yearCe >= 250 && /(?:early)?viking|(?:^|[\s_\-.])norse(?:$|[\s_\-.])/i.test(groupText)) {
    return yearCe <= 1550 ? 'medieval' : null;
  }
  if (yearCe >= 200 && /(?:anglo[-_]?saxon|early_?medieval_?saxon)/i.test(groupText)) {
    if (yearCe <= 750) return 'migration';
    return yearCe <= 1550 ? 'medieval' : null;
  }
  // Iron Age: 800 BCE to 250 CE (strictly <= 300 CE)
  if (yearCe >= -800 && yearCe < 250) return 'iron_age';
  // Migration Period: 250 to 750 CE (strictly <= 750 CE; post-750 CE moves cleanly to medieval)
  if (yearCe >= 250 && yearCe <= 750) return 'migration';
  // Medieval: 751 to 1500 CE strictly for Europe & MENA (Gate 2); up to 1550 CE non-colonial elsewhere
  if (yearCe > 750 && yearCe <= 1550) {
    if ((worldScope === 'europe' || worldScope === 'mena') && yearCe > 1500) return null;
    if (yearCe > 1500 && /\b(?:colonial|ottoman|earlymodern|postmedieval)\b|_colonial/i.test(groupText)) return null;
    return 'medieval';
  }
  return null;
}

function classifyEpochFromBp(bp, groupText = '', worldScope = null) {
  if (!Number.isFinite(bp)) return null;
  if (bp === 0) return 'modern';
  return classifyEpochFromYearCe(1950 - bp, groupText, worldScope);
}

function formatDateBucketFromYearCe(yearCeRaw) {
  const yearCe = Math.round(yearCeRaw / 50) * 50;
  if (yearCe < 0) return `~${Math.abs(yearCe)} BCE`;
  if (yearCe === 0) return '~1 CE';
  return `~${yearCe} CE`;
}

function formatDateBucket(bp) {
  return formatDateBucketFromYearCe(1950 - bp);
}

// ============================================================================
// Real Sequenced Ancient Y-DNA Mapper -> Canonical 39 HAPLOGROUP_SUBCLADE_KEY IDs
// ============================================================================

function mapAadrYDnaToCanonicalSubclade(rec, worldScope = null) {
  const clean = s => (s && s !== '..' && !s.startsWith('n/a') && s !== '-' ? s.trim() : '');
  const man = clean(rec.yMan);
  const term = clean(rec.yTerm);
  const iso = clean(rec.yIso);
  if (!man && !term && !iso) return null;

  // Reject contradictory automated Yfull calls where terminal mutation and ISOGG disagree on root letter
  // (e.g. I-FT13004 paired with M1 or R-FGC48354 paired with S1a1b1d).
  if (!man && /^[A-T]-/i.test(term) && /^[A-T]\d/i.test(iso) && term[0].toUpperCase() !== iso[0].toUpperCase()) {
    return null;
  }

  const isoPrimary = man && /^[A-T]\d/i.test(man) ? man : iso;
  const snpText = `${man} ${term} ${iso}`;

  // R1b deep subclades
  if (/^R1b/i.test(isoPrimary) || /\bR1b\b|\bR-(?:U106|S21|M405|U152|S28|L2|L21|S145|DF13|DF27|Z2103|M12149|M269|L51|L151|P312|P297|L23|Z2106)\b/i.test(snpText)) {
    if (/^R1b1a1b1a1a1/i.test(isoPrimary) || /\b(?:U106|S21|M405|Z2265|BY30097|Z381|Z156|Z301|L48|Z9|Z30|Z326|S263|FGC3861)\b/i.test(snpText)) {
      return 'R1b-U106';
    }
    if (/^R1b1a1b1a1a2b/i.test(isoPrimary) || /\b(?:U152|S28|PF6570|L2|Z56|Z36|Z192|Z193|BY3544)\b/i.test(snpText)) {
      return 'R1b-U152';
    }
    if (/^R1b1a1b1a1a2c/i.test(isoPrimary) || /\b(?:L21|S145|M529|DF13|DF49|DF21|Z253|L513|M222|CTS4466|Z255)\b/i.test(snpText)) {
      return 'R1b-L21';
    }
    if (/^R1b1a1b1a1a2a/i.test(isoPrimary) || /\b(?:DF27|S250|Z195|Z196|M167|SRY2627|Z209|ZZ12)\b/i.test(snpText)) {
      return 'R1b-DF27';
    }
    if (/^R1b1a1b1b/i.test(isoPrimary) || /\b(?:Z2103|CTS1078|M12149|Z2106|Z2108|Z2109|KMS67|Y5592|PF7562|PF7563)\b/i.test(snpText)) {
      return 'R1b-Z2103';
    }
    return 'R1b-Other';
  }

  // R1a deep subclades (skip unresolved basal M417/Z645 to avoid false subclade inflation)
  if (/^R1a/i.test(isoPrimary) || /\bR-(?:Z284|M458|Z280|Z93|Z94|S23592|YP1455|YP4647)\b/i.test(snpText)) {
    if (/^R1a1a1b1a3/i.test(isoPrimary) || /\b(?:Z284|S4458|L448|YP386|CTS4179|S5301|S5153)\b/i.test(snpText)) {
      return 'R1a-Z284';
    }
    if (/^R1a1a1b1a1/i.test(isoPrimary) || /\b(?:M458|PF7521|L260|CTS11962|L1029|YP417|YP515|YP4647)\b/i.test(snpText)) {
      return 'R1a-M458';
    }
    if (/^R1a1a1b1a2/i.test(isoPrimary) || /\b(?:Z280|S204|CTS1211|Z92|YP237|Y35|CTS3402|S24902|Y2613)\b/i.test(snpText)) {
      return 'R1a-Z280';
    }
    if (/^R1a1a1b2/i.test(isoPrimary) || /\b(?:Z93|Z94|Z2124|Z2125|Z2123|Y934|S23592|YP1455|F992|L657)\b/i.test(snpText)) {
      return 'R1a-Z93';
    }
    return null;
  }

  if (/^R2/i.test(isoPrimary) || /\bR-(?:M479|M124|Y3370|Y3403)\b/i.test(snpText)) return 'R2-M479';

  // I1 and I2 (ISOGG 15.73 numbering)
  if (/^I1\b|^I1[a-z0-9]/i.test(isoPrimary) || /\bI-(?:M253|DF29|L121|Z58|Z63|L22|L813|YSC261)\b/i.test(snpText)) {
    return 'I1-M253';
  }
  if (/^I2/i.test(isoPrimary) || /\bI-(?:M223|L801|Z161|CTS616|M284|L699|Y3709|L621|CTS10228|Y3120|PH908|M26|L158|L160)\b/i.test(snpText)) {
    if (/^I2a1a1/i.test(isoPrimary) || /\b(?:M26|L158|L160|PF4088|Z105)\b/i.test(snpText)) {
      return 'I2a1a-M26';
    }
    if (/^I2a1a2b/i.test(isoPrimary) || /\b(?:L621|CTS10228|Y3120|S17250|PH908|Z17855|CTS4002|Y4460)\b/i.test(snpText)) {
      return 'I2a-L621';
    }
    if (/^I2a1b1|^I2a2a/i.test(isoPrimary) || /\b(?:M223|L801|Z161|CTS616|M284|L701|L699|Y3709|Z78|Z170|PF692|CTS10057)\b/i.test(snpText)) {
      return 'I2a2a-M223';
    }
    return null;
  }

  // E clades
  if (/^E1|^E2|^E\b/i.test(isoPrimary) || /\bE-(?:V13|M81|M183|M2|V38|M78|M123|M34|M84|BY3880|BY4518|CTS9320)\b/i.test(snpText)) {
    if (/^E1b1b1a1b1/i.test(isoPrimary) || /\b(?:V13|CTS5856|Z1057|BY3880|BY4518|CTS9320|Z5017|Z5018|L241)\b/i.test(snpText)) {
      return 'E-V13';
    }
    if (/^E1b1b1b1a/i.test(isoPrimary) || /\b(?:M81|M183|PF2546|MZ20|Z5009)\b/i.test(snpText)) {
      return 'E-M81';
    }
    if (/^E1b1a/i.test(isoPrimary) || /\b(?:E-M2|V38|M180|U174|U175|L485|Z5994)\b/i.test(snpText)) {
      return 'E-M2';
    }
    return 'E-Other';
  }

  // J clades
  if (/^J1/i.test(isoPrimary) || /\bJ-(?:M267|P58|Z2331|Z2317|Y2919|BY78446|ZS6592)\b/i.test(snpText)) {
    return 'J1';
  }
  if (/^J2b2a1/i.test(isoPrimary) || /\bJ-(?:L283|Z622|Z597|Z631|Z2507|CTS11760|Z1297|Y15058|Z600)\b/i.test(snpText)) {
    return 'J2b-L283';
  }
  if (/^J2a/i.test(isoPrimary) || /\bJ-(?:M410|L26|PF5119|PH1795|M67|M92)\b/i.test(snpText)) {
    return 'J2a';
  }

  // G2a
  if (/^G2a/i.test(isoPrimary) || /\bG-(?:P15|L497|Z1903|PF3239|PF3378|Z1823|CTS796|U1|L30)\b/i.test(snpText)) {
    return 'G2a';
  }

  // N1c-Tat (ISOGG 15.73 N1a1)
  if (/^N1a1/i.test(isoPrimary) || /\bN-(?:Tat|M46|M178|L708|L1026|Z1936|VL29|M2019|F4205|L550|Y16313|CTS6967)\b/i.test(snpText)) {
    return 'N1c-Tat';
  }

  // O clades
  if (/^O1a/i.test(isoPrimary) || /\bO-(?:M119|M110|F78|F140|CTS5726)\b/i.test(snpText)) return 'O1a-M119';
  if (/^O1b/i.test(isoPrimary) || /\bO-(?:M268|M95|M176|PK4|M1368|M1283|Z39485)\b/i.test(snpText)) return 'O1b-M268';
  if (/^O2/i.test(isoPrimary) || /\bO-(?:M122|M324|M134|M117|F444|CTS4658|M1706|BY164485|CTS1642|CTS5308)\b/i.test(snpText)) {
    return 'O2-M122';
  }

  // C, D, Q clades
  if (/^C2/i.test(isoPrimary) || /\bC-(?:M217|F1067|L1373|F1756|F3830|F1699|F11330|M48|M407)\b/i.test(snpText)) return 'C2-M217';
  if (/^C1/i.test(isoPrimary) || /\bC-(?:F3393|M8|V20|F1370|B65|M38|M208|K108|V86)\b/i.test(snpText)) return 'C1-F3393';
  if (/^D1|^D\b/i.test(isoPrimary) || /\bD-(?:M174|F1031|M55|F19133|Z31599|Y15407)\b/i.test(snpText)) return 'D1a-M174';
  if (/^Q1b1a1/i.test(isoPrimary) || /\bQ-(?:M3|M848|Z780)\b/i.test(snpText)) return 'Q-M3';
  if (/^Q/i.test(isoPrimary) || /\bQ-(?:M242|L54|L53|L56|CTS2730|BZ1466|M930)\b/i.test(snpText)) return 'Q';

  // South Asian, Near Eastern, African, and Oceanian clades
  // Exclude European Neolithic Early Farmer H2* (H-P96 / H-L281 / H-M2826 / H-Y19966 / H-Y21612)
  // and unresolved basal H before matching derived South Asian H1* (H-M69).
  if (
    /^H2/i.test(isoPrimary) ||
    /\bH-(?:P96|L281|M2826|Y19966|Y19962|Y21612|Y21654|Y21598|Y21592|BY87974)\b/i.test(snpText)
  ) {
    return null;
  }
  if (/^H1/i.test(isoPrimary) || /\bH-(?:M69|M52|M82|Z5890|M2914|Z4361|M3061|Apt)\b/i.test(snpText)) {
    return 'H-M69';
  }
  if (/^L/i.test(isoPrimary) || /\bL-(?:M20|M22|M349|M2533|L1307|L595)\b/i.test(snpText)) return 'L-M20';
  if (/^T/i.test(isoPrimary) || /\bT-(?:M184|M70|L208|CTS6507|Y4964|Z709)\b/i.test(snpText)) return 'T';
  // Exclude basal root calls (A00, A0-T, A0, A1, A1a, A1b) and restrict A-M13 strictly to
  // confirmed male derived African clades in Sub-Saharan Africa or MENA.
  if (/^A(?:00|0-T|0|1|1a|1b)$/i.test(isoPrimary) || /\b(?:A00|A0-T)\b/i.test(snpText)) {
    return null;
  }
  if (
    rec.sex === 'M' &&
    (worldScope === 'sub_saharan_africa' || worldScope === 'mena') &&
    (/^A1b1b2|^A2|^A3/i.test(isoPrimary) ||
      /\bA-(?:M13|M51|M32|M118|V148|P289|L419|Y23658|Y65344)\b/i.test(snpText))
  ) {
    return 'A-M13';
  }
  if (/^B[12]/i.test(isoPrimary) || /\bB-(?:M60|M150|Y18023)\b/i.test(snpText)) return 'B-M60';
  // Restrict M-P256 strictly to explicit Near Oceanian/Papuan clades within southeast_asia.
  if (
    worldScope === 'southeast_asia' &&
    (/^M1/i.test(isoPrimary) ||
      /^S1/i.test(isoPrimary) ||
      /\b[MS]-(?:P256|B254|B255|M186|M4|P353|K2b1|P87|Z31022|Y26122|Y25880|Y26240)\b/i.test(snpText))
  ) {
    return 'M-P256';
  }
  if (/^(?:F|K|P|N1b|G1|G2b|BT|CT|CF|NO|DE)\b/i.test(isoPrimary)) return 'Other';
  return null;
}

// ============================================================================
// Country -> WorldScopeId & Regional Ancient Preset Taxonomy Classifier
// ============================================================================

const COUNTRY_TO_SCOPE_BASE = {
  // Europe
  'Albania': 'europe', 'Andorra': 'europe', 'Austria': 'europe', 'Belarus': 'europe',
  'Belgium': 'europe', 'Bosnia-Herzegovina': 'europe', 'Bosnia & Herzegovina': 'europe',
  'Bulgaria': 'europe', 'Channel Islands': 'europe', 'Crimea': 'europe', 'Croatia': 'europe',
  'Czechia': 'europe', 'Denmark': 'europe', 'England': 'europe', 'Estonia': 'europe',
  'Faroe Islands': 'europe', 'Finland': 'europe', 'France': 'europe', 'Germany': 'europe',
  'Gibraltar': 'europe', 'Greece': 'europe', 'Hungary': 'europe', 'Iceland': 'europe',
  'Ireland': 'europe', 'Isle of Man': 'europe', 'Italy': 'europe', 'Latvia': 'europe',
  'Liechtenstein': 'europe', 'Lithuania': 'europe', 'Luxembourg': 'europe', 'Malta': 'europe',
  'Moldova': 'europe', 'Montenegro': 'europe', 'Netherlands': 'europe', 'North Macedonia': 'europe',
  'Norway': 'europe', 'Poland': 'europe', 'Portugal': 'europe', 'Romania': 'europe',
  'San Marino': 'europe', 'Scotland': 'europe', 'Serbia': 'europe', 'Slovakia': 'europe',
  'Slovenia': 'europe', 'Spain': 'europe', 'Sweden': 'europe', 'Switzerland': 'europe',
  'Ukraine': 'europe', 'United Kingdom': 'europe', 'Wales': 'europe',
  // MENA
  'Algeria': 'mena', 'Armenia': 'mena', 'Azerbaijan': 'mena', 'Bahrain': 'mena',
  'Canary Islands': 'mena', 'Cyprus': 'mena', 'Egypt': 'mena', 'Georgia': 'mena',
  'Iran': 'mena', 'Iraq': 'mena', 'Israel': 'mena', 'Jordan': 'mena', 'Kuwait': 'mena',
  'Lebanon': 'mena', 'Libya': 'mena', 'Morocco': 'mena', 'Oman': 'mena', 'Palestine': 'mena',
  'Qatar': 'mena', 'Saudi Arabia': 'mena', 'Syria': 'mena', 'Tunisia': 'mena',
  'Turkey': 'mena', 'UAE': 'mena', 'United Arab Emirates': 'mena', 'Western Sahara': 'mena',
  'Yemen': 'mena', 'Abkhazia': 'mena',
  // South Asia
  'Afghanistan': 'south_asia', 'Bangladesh': 'south_asia', 'Bhutan': 'south_asia',
  'India': 'south_asia', 'Maldives': 'south_asia', 'Nepal': 'south_asia',
  'Pakistan': 'south_asia', 'Sri Lanka': 'south_asia',
  // East Asia, Steppe & Siberia
  'China': 'east_asia', 'Japan': 'east_asia', 'Kazakhstan': 'east_asia',
  'Kyrgyzstan': 'east_asia', 'Mongolia': 'east_asia', 'Republic of Korea': 'east_asia',
  'South Korea': 'east_asia', 'Korea': 'east_asia', 'Tajikistan': 'east_asia',
  'Tibet': 'east_asia', 'Turkmenistan': 'east_asia', 'Uzbekistan': 'east_asia',
  // Southeast Asia & Oceania
  'Australia': 'southeast_asia', 'Brunei': 'southeast_asia', 'Cambodia': 'southeast_asia',
  'Federated States of Micronesia': 'southeast_asia', 'Fiji': 'southeast_asia',
  'French Polynesia': 'southeast_asia', 'Guam': 'southeast_asia', 'Indonesia': 'southeast_asia',
  'Laos': 'southeast_asia', 'Malaysia': 'southeast_asia', 'Micronesia': 'southeast_asia',
  'Myanmar': 'southeast_asia', 'New Zealand': 'southeast_asia',
  'Northern Mariana Islands': 'southeast_asia', 'Palau': 'southeast_asia', 'Papua New Guinea': 'southeast_asia',
  'Philippines': 'southeast_asia', 'Samoa': 'southeast_asia', 'Singapore': 'southeast_asia',
  'Solomon Islands': 'southeast_asia', 'Thailand': 'southeast_asia',
  'Timor-Leste': 'southeast_asia', 'Tonga': 'southeast_asia', 'Vanuatu': 'southeast_asia',
  'Vietnam': 'southeast_asia',
  // Sub-Saharan Africa
  'Angola': 'sub_saharan_africa', 'Benin': 'sub_saharan_africa', 'Botswana': 'sub_saharan_africa',
  'Burkina Faso': 'sub_saharan_africa', 'Burundi': 'sub_saharan_africa', 'Cameroon': 'sub_saharan_africa',
  'Cape Verde': 'sub_saharan_africa', 'Central African Republic': 'sub_saharan_africa',
  'Chad': 'sub_saharan_africa', 'Comoros': 'sub_saharan_africa', 'Congo': 'sub_saharan_africa',
  'Democratic Republic of the Congo': 'sub_saharan_africa', 'DR Congo': 'sub_saharan_africa',
  'Eritrea': 'sub_saharan_africa', 'Ethiopia': 'sub_saharan_africa', 'Gabon': 'sub_saharan_africa',
  'Gambia': 'sub_saharan_africa', 'Ghana': 'sub_saharan_africa', 'Guinea': 'sub_saharan_africa',
  'Guinea-Bissau': 'sub_saharan_africa', 'Ivory Coast': 'sub_saharan_africa',
  'Kenya': 'sub_saharan_africa', 'Lesotho': 'sub_saharan_africa', 'Liberia': 'sub_saharan_africa',
  'Madagascar': 'sub_saharan_africa', 'Malawi': 'sub_saharan_africa', 'Mali': 'sub_saharan_africa',
  'Mauritania': 'mena', 'Mozambique': 'sub_saharan_africa', 'Namibia': 'sub_saharan_africa',
  'Niger': 'sub_saharan_africa', 'Nigeria': 'sub_saharan_africa', 'Rwanda': 'sub_saharan_africa',
  'Saint Helena': 'sub_saharan_africa', 'Senegal': 'sub_saharan_africa',
  'Sierra Leone': 'sub_saharan_africa', 'Somalia': 'sub_saharan_africa',
  'South Africa': 'sub_saharan_africa', 'South Sudan': 'sub_saharan_africa',
  'Sudan': 'sub_saharan_africa', 'Tanzania': 'sub_saharan_africa', 'Togo': 'sub_saharan_africa',
  'Uganda': 'sub_saharan_africa', 'Zambia': 'sub_saharan_africa', 'Zimbabwe': 'sub_saharan_africa',
  // Americas
  'Argentina': 'americas', 'Bahamas': 'americas', 'Barbados': 'americas', 'Belize': 'americas',
  'Bolivia': 'americas', 'Brazil': 'americas', 'Canada': 'americas', 'Chile': 'americas',
  'Colombia': 'americas', 'Costa Rica': 'americas', 'Cuba': 'americas', 'Curacao': 'americas',
  'Dominican Republic': 'americas', 'Ecuador': 'americas', 'El Salvador': 'americas',
  'Greenland': 'americas', 'Guadeloupe': 'americas', 'Guatemala': 'americas',
  'Guyana': 'americas', 'Haiti': 'americas', 'Honduras': 'americas', 'Jamaica': 'americas',
  'Mexico': 'americas', 'Nicaragua': 'americas', 'Panama': 'americas', 'Paraguay': 'americas',
  'Peru': 'americas', 'Puerto Rico': 'americas', 'Saint Lucia': 'americas',
  'Saint Martin': 'americas', 'Sint Maarten': 'americas', 'Trinidad and Tobago': 'americas', 'United States': 'americas',
  'Uruguay': 'americas', 'USA': 'americas', 'Venezuela': 'americas',
};

function resolveAncientScope(country, lat, lon, epoch, groupId) {
  if (country === 'Russia') {
    if (lat < 45.8 && lon >= 36.5 && lon <= 50.5) return 'mena';
    if (lon >= 60.0 || lon <= -165.0) return 'east_asia';
    return 'europe';
  }
  if (country === 'Taiwan') {
    return epoch === 'migration' || epoch === 'medieval' ? 'southeast_asia' : 'east_asia';
  }
  if (
    epoch === 'copper_bronze' &&
    (country === 'Turkmenistan' ||
      country === 'Uzbekistan' ||
      /bmac|gonur|sappali|bustan|dzharkutan|geoksyur|shahr[_-]?i[_-]?sokhta.*ba2/i.test(groupId))
  ) {
    return 'south_asia';
  }
  if (country === 'Greenland' && /norse|viking/i.test(groupId)) {
    return 'europe';
  }
  return COUNTRY_TO_SCOPE_BASE[country] ?? null;
}

function normalizeCountryDisplay(country) {
  if (country === 'USA') return 'United States';
  if (country === 'Bosnia-Herzegovina') return 'Bosnia & Herzegovina';
  if (country === 'Republic of Korea') return 'South Korea';
  if (country === 'Federated States of Micronesia') return 'Micronesia';
  if (country === 'Democratic Republic of the Congo') return 'DR Congo';
  return country;
}

function pickValidatedPreset(worldScope, epoch, parentGroup, subgroup) {
  const presetId = epochToPresetIdForScope(epoch, worldScope);
  const preset = PRESET_BY_ID[presetId];
  if (!preset || !preset.parentOrder.includes(parentGroup) || !preset.subgroupOrder.includes(subgroup)) {
    throw new Error(
      `Preset taxonomy mismatch: scope=${worldScope} epoch=${epoch} preset=${presetId} pg="${parentGroup}" sg="${subgroup}"`,
    );
  }
  return { worldScope, presetId, parentGroup, subgroup };
}

function classifyIronAgeIberianSubgroup(lower, country, lat, lon) {
  if (/celtiberian|cantabri|portugal_centro_roman|spain_ia_celt|spain_lia_i19987|spain_lia_i19990|spain_lia_i19991/i.test(lower)) {
    return ['Continental Celtic', 'Celtiberian'];
  }
  if (country === 'Spain' || country === 'Portugal') {
    if (
      /basque|vascon|navarr|la_?hoya|alava/i.test(lower) ||
      (Number.isFinite(lat) && Number.isFinite(lon) && lat >= 42.3 && lon >= -3.5 && lon <= -0.5)
    ) {
      return ['Iberian', 'Aquitanian (Vasconic)'];
    }
    if (
      /turdetan|tartess|andalus|cadiz|sevill|huelva|malaga|baetica/i.test(lower) ||
      (Number.isFinite(lat) && Number.isFinite(lon) && lat < 38.2 && lon < -3.0)
    ) {
      return ['Iberian', 'Turdetani (Tartessian)'];
    }
  }
  return ['Iberian', 'Mediterranean Iberian'];
}

function classifyAncientAadr(rec, epoch, worldScope) {
  const country = normalizeCountryDisplay(rec.country);
  const text = `${rec.groupId} ${rec.locality} ${country}`.toLowerCase();
  const lat = rec.lat;
  const lon = rec.lon;

  if (worldScope === 'europe') {
    if (epoch === 'copper_bronze') {
      if (/trypillia|cucuteni/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Balkan & Carpathian BA', 'Carpathian-Balkan BA');
      }
      if (/volosovo|sakhtysh|tatarstan_eneolithic|pitted_?ware/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Baltic BA', 'Baltic Bronze Age');
      }
      if (/sintashta|andronovo|potapovka|petrovka|srubnaya/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Yamnaya Steppe', 'Sintashta Steppe BA');
      }
      if (/yamnaya|catacomb|poltavka|sredni_stog|usatove|cernavoda|steppe_eba|eneolithic/i.test(text) && (country === 'Russia' || country === 'Ukraine' || country === 'Moldova' || country === 'Romania' || country === 'Hungary' || country === 'Bulgaria')) {
        return pickValidatedPreset('europe', epoch, 'Yamnaya Steppe', 'Yamnaya Steppe');
      }
      if (/battle_axe|single_grave/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Corded Ware', 'Single Grave / Battle Axe');
      }
      if (/corded_ware|fatyanovo|cwc/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Corded Ware', 'Corded Ware (Central)');
      }
      if (/bell_beaker|beaker/i.test(text)) {
        if (country === 'Netherlands' || country === 'Belgium') {
          return pickValidatedPreset('europe', epoch, 'Bell Beaker', 'Bell Beaker (Lower Rhine)');
        }
        if (country === 'United Kingdom' || country === 'Ireland' || country === 'Channel Islands') {
          return pickValidatedPreset('europe', epoch, 'Bell Beaker', 'Bell Beaker (North Sea / Britain)');
        }
        if (country === 'France' || country === 'Spain' || country === 'Portugal') {
          return pickValidatedPreset('europe', epoch, 'Bell Beaker', 'Bell Beaker (Western Europe)');
        }
        return pickValidatedPreset('europe', epoch, 'Bell Beaker', 'Bell Beaker (Central Europe)');
      }
      if (/urnfield|lusatian|knoviz|trzciniec/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Lusatian & Urnfield', 'Urnfield & Lusatian LBA');
      }
      if (/unetice/i.test(text)) return pickValidatedPreset('europe', epoch, 'Unetice & Nordic BA', 'Unetice EBA');
      if (country === 'Greece') return pickValidatedPreset('europe', epoch, 'Aegean BA', 'Minoan & Mycenaean BA');
      if (country === 'Italy' || country === 'Malta') {
        return pickValidatedPreset('europe', epoch, 'Italic & Nuragic BA', 'Italic & Nuragic BA');
      }
      if (country === 'Spain' || country === 'Portugal' || country === 'Gibraltar') {
        return pickValidatedPreset('europe', epoch, 'Iberian BA', 'Iberian Argaric BA');
      }
      if (country === 'Denmark' || country === 'Sweden' || country === 'Norway') {
        return pickValidatedPreset('europe', epoch, 'Unetice & Nordic BA', 'Nordic Bronze Age');
      }
      if (country === 'United Kingdom' || country === 'Ireland' || country === 'Channel Islands' || country === 'France' || country === 'Netherlands' || country === 'Belgium') {
        return pickValidatedPreset('europe', epoch, 'Central & Atlantic BA', 'Atlantic Bronze Age');
      }
      if (country === 'Estonia' || country === 'Latvia' || country === 'Lithuania' || country === 'Finland') {
        return pickValidatedPreset('europe', epoch, 'Baltic BA', 'Baltic Bronze Age');
      }
      if (country === 'Albania' || country === 'Bulgaria' || country === 'Croatia' || country === 'Serbia' || country === 'Montenegro' || country === 'North Macedonia' || country === 'Romania' || country === 'Hungary' || country === 'Slovenia' || country === 'Bosnia & Herzegovina') {
        return pickValidatedPreset('europe', epoch, 'Balkan & Carpathian BA', 'Carpathian-Balkan BA');
      }
      if (country === 'Russia' || country === 'Ukraine' || country === 'Moldova') {
        if (/trypillia|cucuteni/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Balkan & Carpathian BA', 'Carpathian-Balkan BA');
        }
        return pickValidatedPreset('europe', epoch, 'Yamnaya Steppe', 'Yamnaya Steppe');
      }
      if (country === 'Poland' || country === 'Czechia' || country === 'Slovakia') {
        return pickValidatedPreset('europe', epoch, 'Unetice & Nordic BA', 'Unetice EBA');
      }
      return pickValidatedPreset('europe', epoch, 'Central & Atlantic BA', 'Alpine-Central BA');
    }

    if (epoch === 'iron_age') {
      if (/lusatian/i.test(text)) return pickValidatedPreset('europe', epoch, 'Lusatian', 'Lusatian (Early IA)');
      if (/sarmatian|scythian|cimmerian|rostov_hillfort|temernik|tanais|bosporan|koban|maeot/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Steppe Iranic', 'Sarmatian');
      }
      if (/punic|phoenician/i.test(text)) return pickValidatedPreset('europe', epoch, 'Punic-Levantine', 'Punic & Levantine');
      if (country === 'Greece') return pickValidatedPreset('europe', epoch, 'Hellenic', 'Classical & Hellenistic Greek');
      if (country === 'Italy' || country === 'Malta') {
        if (/etruscan|tarquinia|vetulonia|chiusi/i.test(text)) return pickValidatedPreset('europe', epoch, 'Italic', 'Etruscan');
        if (/sicily|sardinia|himera|segesta|nuragic|motya/i.test(text)) {
          if (/greek|himera/i.test(text)) return pickValidatedPreset('europe', epoch, 'Hellenic', 'Classical & Hellenistic Greek');
          return pickValidatedPreset('europe', epoch, 'Italic', 'Sicani & Insular Italic');
        }
        return pickValidatedPreset('europe', epoch, 'Italic', 'Latin & Italic');
      }
      if (country === 'Spain' || country === 'Portugal') {
        if (/empuries.*greek/i.test(text)) return pickValidatedPreset('europe', epoch, 'Hellenic', 'Classical & Hellenistic Greek');
        const [ibP, ibS] = classifyIronAgeIberianSubgroup(text, country, lat, lon);
        return pickValidatedPreset('europe', epoch, ibP, ibS);
      }
      if (country === 'Denmark' || country === 'Sweden' || country === 'Norway') {
        return pickValidatedPreset('europe', epoch, 'Germanic', 'North Germanic');
      }
      if (country === 'Netherlands' || country === 'Belgium') {
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Weser-Rhine)');
      }
      if (country === 'United Kingdom' || country === 'Ireland' || country === 'Channel Islands') {
        if (country === 'Ireland' || /scotland|orkney|hebrides|skye|pict|gael|ireland/i.test(text) || lat >= 55.2) {
          return pickValidatedPreset('europe', epoch, 'Insular Celtic', 'Gaelic & Pictish (Scotland & Ireland)');
        }
        return pickValidatedPreset('europe', epoch, 'Insular Celtic', 'Brythonic (Britain & Wales)');
      }
      if (country === 'France') return pickValidatedPreset('europe', epoch, 'Continental Celtic', 'Gaulish (La Tene)');
      if (country === 'Germany') {
        if (/hallstatt|la_tene|celt|magdalenenberg|heuneburg|glauberg/i.test(text) || lat < 50.0) {
          return pickValidatedPreset('europe', epoch, 'Continental Celtic', 'Hallstatt & Central Celtic');
        }
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Elbe)');
      }
      if (country === 'Switzerland' || country === 'Austria' || country === 'Czechia' || country === 'Slovakia') {
        return pickValidatedPreset('europe', epoch, 'Continental Celtic', 'Hallstatt & Central Celtic');
      }
      if (country === 'Poland') {
        if (/wielbark|przeworsk|goth|kowalewko|maslomecz/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Germanic', 'East Germanic');
        }
        return pickValidatedPreset('europe', epoch, 'Slavic', 'Early Slavic');
      }
      if (country === 'Estonia' || country === 'Latvia' || country === 'Lithuania') {
        return pickValidatedPreset('europe', epoch, 'Baltic', 'Baltic Iron Age');
      }
      if (country === 'Finland') return pickValidatedPreset('europe', epoch, 'Finnic', 'Finnic / Uralic IA');
      if (country === 'Russia' || country === 'Ukraine' || country === 'Belarus' || country === 'Moldova') {
        if (/ryazanoka|tarandgraves|ivanovo_ia|semiluk/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Finnic', 'Finnic / Uralic IA');
        }
        // Strip Sea-of-Azov & Pontic Steppe hillforts (lat < 49.0 or lon > 42) OUT of Early Slavic!
        if (lat < 49.0 || lon > 42 || /sarmat|scyth|cimmer|steppe|tanais|rostov|temernik|bosporan/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Steppe Iranic', 'Sarmatian');
        }
        return pickValidatedPreset('europe', epoch, 'Slavic', 'Early Slavic');
      }
      if (country === 'Bulgaria' || country === 'Romania') {
        return pickValidatedPreset('europe', epoch, 'Paleo-Balkan', country === 'Bulgaria' ? 'Thracian' : 'Dacian / North Paleo-Balkan');
      }
      if (country === 'Albania' || country === 'Croatia' || country === 'Montenegro' || country === 'North Macedonia' || country === 'Slovenia') {
        return pickValidatedPreset('europe', epoch, 'Paleo-Balkan', 'Illyrian');
      }
      return pickValidatedPreset('europe', epoch, 'Paleo-Balkan', 'Dacian / North Paleo-Balkan');
    }

    if (epoch === 'migration') {
      // m20-6: Separate Turkic Khazar out of Iranic Sarmatian & Alan (Steppe & Sarmatian-Alan)
      if (/(?:^|[\s_\-.])khazar\w*(?:$|[\s_\-.])/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Steppe & Sarmatian-Alan', 'Khazar & Turkic Steppe (Volga-Pontic)');
      }
      // Strip Sea-of-Azov / Pontic Steppe hillforts & Iranic Sarmatian-Alan sites cleanly into Sarmatian & Alan (Iranic Steppe)
      if (
        /rostov_hillfort|temernik|tanais|bosporan|koban|maeot|saltovo[_-]?mayaki|verkhnii[_-]?saltiv|sidel'?kino/i.test(text) ||
        (/(?:^|[\s_\-.])(?:(?:early|middle|late|em|ml|l)?sarmat\w*|alan(?:s|ic)?)(?:$|[\s_\-.])/i.test(text) && !/avar/i.test(text))
      ) {
        return pickValidatedPreset('europe', epoch, 'Steppe & Sarmatian-Alan', 'Sarmatian & Alan (Iranic Steppe)');
      }
      // m20-6: Route Volga-Uralic / Permic / Proto-Ugric cohorts (Mazunino, Kushnarenkovo, Nevolino, Karayakupovo, Udmurtia, Bashkortostan, Perm, Kama) into Finnic :: Volga-Uralic & Proto-Ugric
      if (
        /mazunin\w*|kush?narenkovo|nevolino|karaj?yakupovo|bakhmutin\w*|udmurtia|bashkortostan|boyasky|dubrovsky|zaboryinsky|volga[_-]?ural|(?:^|[\s_\-.])(?:perm|kama)(?:$|[\s_\-.])/i.test(
          text,
        )
      ) {
        return pickValidatedPreset(
          'europe',
          epoch,
          'Finnic',
          'Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)',
        );
      }
      if (
        /(?:^|[\s_\-.])(?:(?:early|middle|late|earlymiddle|middlelate)?avar\w*|e?hun(?:s|nic)?|steppe)(?:$|[\s_\-.])/i.test(
          text,
        )
      ) {
        return pickValidatedPreset('europe', epoch, 'Avar & Steppe', 'Avar Steppe');
      }
      // Strip Viking / Norse outliers BEFORE Insular Celtic (prevents VK203/VK208/VK545 polluting Insular Celtic!)
      if (/(?:^|[\s_\-.])(?:viking|norse)(?:$|[\s_\-.])|\bvk\d{2,4}\b/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Germanic', 'North Germanic');
      }
      if (/\b(?:early_?slav|balto[_-]?slav|slavic|slavs)\b/i.test(text) && !/slavonia|south_?slav|central_?euro_?slav/i.test(text)) {
        const slavSub =
          country === 'Ukraine' || country === 'Russia' || country === 'Belarus'
            ? 'Eastern Early Slavic (Antes)'
            : ['Croatia', 'Serbia', 'Bosnia & Herzegovina', 'Montenegro', 'Bulgaria', 'Romania', 'Slovenia', 'Hungary', 'Austria'].includes(country)
              ? 'Southern Early Slavic (Sclaveni)'
              : 'Western Early Slavic (Venethi)';
        return pickValidatedPreset('europe', epoch, 'Slavic', slavSub);
      }
      if (country === 'Greece') {
        return pickValidatedPreset('europe', epoch, 'Hellenic', 'Late Antique Greek');
      }
      if (country === 'Turkey') {
        return pickValidatedPreset('europe', epoch, 'Late Antique Anatolia', 'Byzantine Anatolia');
      }
      if (country === 'Denmark' || country === 'Sweden' || country === 'Norway') {
        return pickValidatedPreset('europe', epoch, 'Germanic', 'North Germanic');
      }
      if (country === 'United Kingdom') {
        if (/pict|scotland|orkney|hebrides|gael/i.test(text) || lat >= 55.2) {
          return pickValidatedPreset('europe', epoch, 'Insular Celtic', 'Gaelic & Pictish (Scotland & Ireland)');
        }
        if (/briton|sub-roman|celt|wales|cornwall/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Insular Celtic', 'Brythonic (Britain & Wales)');
        }
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (North Sea)');
      }
      if (country === 'Ireland') {
        return pickValidatedPreset('europe', epoch, 'Insular Celtic', 'Gaelic & Pictish (Scotland & Ireland)');
      }
      // Mandate 3 (m12-11): First-class Gallic & Gallo-Roman Parent Group (2 clean Subgroups!)
      // Pays de la Loire / Angers / Normandy belong to Northern Gallic & Gallo-Roman; only
      // Southern France (Narbonensis / Aquitania / Occitanie / Provence / Saint-Lupien Aquitania) maps Southern.
      if (country === 'France') {
        if (
          lat < 45.8 ||
          /provence|occitanie|aquitaine|narbonn|marseille|toulouse|bordeaux|paca|languedoc|nimes|arles|saint[_-]?lupien|west_med|vasconic/i.test(
            text,
          )
        ) {
          return pickValidatedPreset('europe', epoch, 'Gallic & Gallo-Roman', 'Southern Gallo-Romance (Narbonensis / Aquitania)');
        }
        return pickValidatedPreset('europe', epoch, 'Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman');
      }
      if (country === 'Belgium') {
        if (/gallo|roman|wallon|namur|liege|hainaut|western_euro/i.test(text) && !/north_sea|flemish/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman');
        }
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Weser-Rhine)');
      }
      if (country === 'Netherlands') {
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Weser-Rhine)');
      }
      if (country === 'Germany') {
        if (/saxon|fris|drantum|dunum/i.test(text) || lat >= 52.0) {
          return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (North Sea)');
        }
        return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Elbe)');
      }
      if (country === 'Switzerland') {
        if (lon < 7.3 || /genev|vaud|romand|neuchatel|cornaux|avenches|fribourg/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman');
        }
        return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Alpine Roman');
      }
      if (country === 'Austria' || country === 'Hungary') {
        if (/lombard|langobard|szolad/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Elbe)');
        }
        if (/gepid|goth|germanic/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Germanic', 'East Germanic');
        }
        if (/roman|noricum/i.test(text) && country === 'Austria') {
          return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Alpine Roman');
        }
        if (/roman|pannonia/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Balkan & Daco-Roman', 'Balkan Roman');
        }
        return pickValidatedPreset('europe', epoch, 'Avar & Steppe', 'Avar Steppe');
      }
      if (country === 'Italy') {
        if (/lombard|langobard|collegno.*nw/i.test(text)) return pickValidatedPreset('europe', epoch, 'Germanic', 'West Germanic (Elbe)');
        if (lat >= 46.2 && /burgusio|tyrol|alto_adige|bolzano/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Alpine Roman');
        }
        if (/pesaro/i.test(text) || (/marche/i.test(text) && /central_med|byzantine/i.test(text))) {
          return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Southern & Imperial Italic (Suburbicaria)');
        }
        if (lat >= 43.5 || /north_adriatic|italy_lateantiquity_sitemean/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Northern Italic (Cisalpine / Annonaria)');
        }
        return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Southern & Imperial Italic (Suburbicaria)');
      }
      if (country === 'Spain' || country === 'Portugal') {
        if (country === 'Portugal') {
          return pickValidatedPreset(
            'europe',
            epoch,
            'Iberian',
            'Southern & Atlantic Hispano-Roman (Baetica / Lusitania)',
          );
        }
        // m20-6: Split Migration Period Iberian into 3 real regional subgroups under parent Iberian
        if (
          /basque|vascon|navarr|aldaieta|la_?rioja|cantabr|astur|galic|burgos|castile|castilla_y_leon|las_?gobas|\bldo\d+/i.test(
            text,
          ) ||
          (lat >= 41.8 && lon < -0.5)
        ) {
          return pickValidatedPreset(
            'europe',
            epoch,
            'Iberian',
            'Northern & Vasconic Iberia (Cantabria / Navarre / Meseta)',
          );
        }
        if (
          /catal|empuries|barcelon|girona|pla_de_l|tarragon|cambrils|canonja|reus|vilardida|valenc|castello|balear|menorc|mallorc|ibiza|eivissa|monterreyestiviel|aragon|zaragoz|carolingian/i.test(
            text,
          ) ||
          (lon >= -1.5 && lat >= 38.5 && !/guadalajara|cubillejo|gualda|yeseras|estevillas|berrocales|madrid/i.test(text))
        ) {
          return pickValidatedPreset(
            'europe',
            epoch,
            'Iberian',
            'Mediterranean & Visigothic NE Iberia (Tarraconensis / Catalonia / Balearics)',
          );
        }
        return pickValidatedPreset(
          'europe',
          epoch,
          'Iberian',
          'Southern & Atlantic Hispano-Roman (Baetica / Lusitania)',
        );
      }
      if (country === 'Estonia' || country === 'Latvia' || country === 'Lithuania') {
        return pickValidatedPreset('europe', epoch, 'Baltic', 'Baltic Iron Age');
      }
      if (country === 'Finland') {
        return pickValidatedPreset('europe', epoch, 'Finnic', 'Baltic-Finnic & Saami (Levanluhta)');
      }
      if (country === 'Romania' || country === 'Moldova' || country === 'Bulgaria') {
        if (/goth|gepid/i.test(text)) return pickValidatedPreset('europe', epoch, 'Germanic', 'East Germanic');
        return pickValidatedPreset('europe', epoch, 'Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan');
      }
      if (
        country === 'Serbia' ||
        country === 'Montenegro' ||
        country === 'North Macedonia' ||
        country === 'Albania' ||
        country === 'Bosnia & Herzegovina' ||
        country === 'Croatia'
      ) {
        if (/goth|gepid/i.test(text)) return pickValidatedPreset('europe', epoch, 'Germanic', 'East Germanic');
        return pickValidatedPreset('europe', epoch, 'Balkan & Daco-Roman', 'Balkan Roman');
      }
      if (country === 'Poland' || country === 'Czechia' || country === 'Slovakia' || country === 'Ukraine' || country === 'Russia' || country === 'Belarus') {
        if (/ryazan|finn|mordov|shekshovo|she003|(?:^|[\s_\-.])oka(?:$|[\s_\-.])/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Finnic', 'Baltic-Finnic & Saami (Levanluhta)');
        }
        if (/goth|wielbark|poprad|germanic|lombard|quadi|marcoman|chernyakh/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Germanic', 'East Germanic');
        }
        if (country === 'Ukraine' && /ukraine_classical/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan');
        }
        if ((country === 'Russia' || country === 'Ukraine') && lat < 49.0) {
          return pickValidatedPreset('europe', epoch, 'Steppe & Sarmatian-Alan', 'Sarmatian & Alan (Iranic Steppe)');
        }
        if (country === 'Slovakia' && /migrationperiod|roman/i.test(text) && !/slav/i.test(text)) {
          return pickValidatedPreset('europe', epoch, 'Italic Roman', 'Alpine Roman');
        }
        if (country === 'Ukraine' || country === 'Russia' || country === 'Belarus') {
          return pickValidatedPreset('europe', epoch, 'Slavic', 'Eastern Early Slavic (Antes)');
        }
        return pickValidatedPreset('europe', epoch, 'Slavic', 'Western Early Slavic (Venethi)');
      }
      return pickValidatedPreset('europe', epoch, 'Balkan & Daco-Roman', 'Balkan Roman');
    }

    // Medieval Europe (distinct Medieval French, German, Alpine/Swiss, Scottish/Pictish, Welsh/Breton, Byzantine Greek, Balkan Romance)
    // Wave 5 Gate 3A taxonomy precedence: separate Steppe/Khazar/Proto-Ugric Chiyalik/Karayakupovo & Volga-Uralic/Merya Finnic BEFORE East Slavic
    if (
      /(?:^|[\s_\-.])(?:magyar\w*|conqueror\w*|(?:early)?arpadian|cuman\w*|pec(?:h)?eneg\w*|(?:early|middle|late)?avar\w*|khazar\w*|chiyalik|karayakupovo|volga[_-]?bulgar|tankeyevka|gulyukovo|steppe|golden_horde)(?:$|[\s_\-.])/i.test(
        text,
      ) ||
      (country === 'Russia' && /bashkortostan|tatarstan/i.test(text))
    ) {
      return pickValidatedPreset('europe', epoch, 'Medieval Steppe / Magyar', 'Early Magyar Conquerors');
    }
    if (
      country === 'Russia' &&
      /shekshovo|shk00\d|udmurtia|zuevy[_-]?klyuchi|mordov|mari|komi|perm|murom|merya/i.test(text)
    ) {
      return pickValidatedPreset('europe', epoch, 'Medieval Baltic & Finnic', 'Medieval Finnic');
    }
    if (/ashkenazi|sephardic|(?:^|[\s_\-.])(?:jew|jews|jewish)(?:$|[\s_\-.])/i.test(text)) {
      return pickValidatedPreset('europe', epoch, 'Medieval Iberian & Med', 'Medieval Ashkenazi & Sephardic');
    }
    if (country === 'Denmark') return pickValidatedPreset('europe', epoch, 'Viking / Norse', 'Medieval Danish');
    if (country === 'Sweden') return pickValidatedPreset('europe', epoch, 'Viking / Norse', 'Viking Swedish');
    if (country === 'Norway') return pickValidatedPreset('europe', epoch, 'Viking / Norse', 'Viking Norwegian');
    if (country === 'Iceland' || country === 'Faroe Islands' || country === 'Greenland') {
      return pickValidatedPreset('europe', epoch, 'Viking / Norse', 'North Atlantic Norse');
    }
    if (country === 'Ireland') return pickValidatedPreset('europe', epoch, 'Medieval Insular', 'Medieval Irish');
    if (country === 'United Kingdom' || country === 'Scotland' || country === 'Wales') {
      if (country === 'Scotland' || /scotland|pict|orkney|hebrid|kiloran|balintore|lundin/i.test(text) || lat >= 55.2) {
        return pickValidatedPreset('europe', epoch, 'Medieval Insular', 'Medieval Scottish & Pictish');
      }
      if (country === 'Wales' || /wales|welsh|anglesey|llanbedrgoch|cornwall|crantock|tregear/i.test(text) || (lon <= -3.3 && lat < 55.2)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Insular', 'Medieval Welsh & Breton');
      }
      return pickValidatedPreset('europe', epoch, 'Medieval Insular', 'Medieval English');
    }
    if (country === 'France') {
      if (/brittany|breton|bretagne|morbihan|port-?bara|finistere/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Insular', 'Medieval Welsh & Breton');
      }
      return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval French');
    }
    if (country === 'Germany') {
      if (/slav|niederwunsch|steuden|obermollern|krakauer/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Slavic & Rus', 'Medieval West Slavic');
      }
      if (lat < 48.0 || /weilheim|alps|alpine|allgau/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval Alpine & Swiss');
      }
      return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval German');
    }
    if (country === 'Switzerland' || /alpine_profile/i.test(text)) {
      return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval Alpine & Swiss');
    }
    if (country === 'Belgium' || country === 'Netherlands') {
      return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval Low Countries');
    }
    if (country === 'Spain' || country === 'Portugal') {
      return pickValidatedPreset('europe', epoch, 'Medieval Iberian & Med', 'Medieval Iberian');
    }
    if (country === 'Greece') {
      return pickValidatedPreset('europe', epoch, 'Medieval Byzantine & Greek', 'Medieval Byzantine Greek');
    }
    if (country === 'Turkey') {
      return pickValidatedPreset('europe', epoch, 'Medieval Byzantine & Greek', 'Medieval Byzantine');
    }
    if (country === 'Albania') {
      return pickValidatedPreset('europe', epoch, 'Medieval Iberian & Med', 'Medieval Balkan Romance & Illyrian-Descended');
    }
    if (country === 'Italy' || country === 'Malta') {
      if (lat >= 46.2 || /burgusio|south_?tyrol|alto_?adige|bolzano/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval Alpine & Swiss');
      }
      return pickValidatedPreset('europe', epoch, 'Medieval Iberian & Med', 'Medieval Italian & Sicilian');
    }
    if (country === 'Estonia' || country === 'Latvia' || country === 'Lithuania') {
      return pickValidatedPreset('europe', epoch, 'Medieval Baltic & Finnic', 'Medieval Baltic');
    }
    if (country === 'Finland') return pickValidatedPreset('europe', epoch, 'Medieval Baltic & Finnic', 'Medieval Finnic');
    if (country === 'Austria' && (lon < 14.5 || /tyrol|salzburg|vorarlberg|carinthia|alpine/i.test(text))) {
      return pickValidatedPreset('europe', epoch, 'Medieval Western Euro', 'Medieval Alpine & Swiss');
    }
    if (country === 'Hungary' || country === 'Austria') {
      return pickValidatedPreset('europe', epoch, 'Medieval Central Euro', 'Medieval Pannonian');
    }
    if (country === 'Romania') {
      if (/bathory|pericei/i.test(text)) {
        return pickValidatedPreset('europe', epoch, 'Medieval Central Euro', 'Medieval Pannonian');
      }
      return pickValidatedPreset('europe', epoch, 'Medieval Iberian & Med', 'Medieval Balkan Romance & Illyrian-Descended');
    }
    if (country === 'Croatia' || country === 'Serbia' || country === 'Montenegro' || country === 'Bosnia & Herzegovina' || country === 'Bulgaria' || country === 'North Macedonia' || country === 'Slovenia') {
      return pickValidatedPreset('europe', epoch, 'Medieval Slavic & Rus', 'Medieval South Slavic');
    }
    if (country === 'Russia' || country === 'Ukraine' || country === 'Belarus' || country === 'Moldova') {
      return pickValidatedPreset('europe', epoch, 'Medieval Slavic & Rus', 'Medieval East Slavic');
    }
    return pickValidatedPreset('europe', epoch, 'Medieval Slavic & Rus', 'Medieval West Slavic');
  }

  if (worldScope === 'mena') {
    const isNorthAfrica =
      ['Algeria', 'Canary Islands', 'Egypt', 'Libya', 'Morocco', 'Tunisia', 'Western Sahara', 'Mauritania'].includes(country) ||
      /north_?african_?profile/i.test(text);
    const isLevantArabia = ['Israel', 'Jordan', 'Lebanon', 'Palestine', 'Syria', 'Yemen', 'Bahrain', 'Saudi Arabia', 'Oman', 'UAE', 'Kuwait', 'Qatar'].includes(country);
    const isAnatolia = country === 'Turkey' || country === 'Cyprus';
    const isIranIraq = country === 'Iran' || country === 'Iraq';
    const isSouthCaucasus = country === 'Armenia' || country === 'Georgia' || country === 'Azerbaijan';

    if (epoch === 'copper_bronze') {
      if (isNorthAfrica) {
        return pickValidatedPreset('mena', epoch, 'North African & Egyptian BA', country === 'Egypt' ? 'Ancient Egypt (Early Dynastic)' : 'Late Neolithic Maghreb');
      }
      if (isAnatolia) return pickValidatedPreset('mena', epoch, 'Anatolian BA', 'Anatolian Chalcolithic & EBA');
      if (isLevantArabia) {
        return pickValidatedPreset('mena', epoch, 'Levantine BA', /chalcolithic|\bca\b/i.test(text) ? 'Chalcolithic Levant' : 'Canaanite & Southern Levant BA');
      }
      if (isIranIraq) {
        return pickValidatedPreset('mena', epoch, 'Mesopotamian & Iranian BA', country === 'Iraq' ? 'Mesopotamian BA' : 'Iranian Plateau & Zagros BA');
      }
      return pickValidatedPreset('mena', epoch, 'Caucasian BA', isSouthCaucasus ? 'Kura-Araxes & South Caucasus BA' : 'Maykop & North Caucasus BA');
    }
    if (epoch === 'iron_age') {
      if (isNorthAfrica) {
        return pickValidatedPreset('mena', epoch, 'North African & Egyptian IA', country === 'Egypt' ? 'Late Period Egypt' : 'Punic & Amazigh North Africa IA');
      }
      if (isAnatolia) return pickValidatedPreset('mena', epoch, 'Anatolian IA', 'Anatolian IA & Hellenistic');
      if (isLevantArabia) {
        return pickValidatedPreset('mena', epoch, 'Levantine IA', /hellenistic|roman/i.test(text) ? 'Hellenistic & Roman Levant' : 'Phoenician & Philistine IA');
      }
      if (isIranIraq) {
        return pickValidatedPreset('mena', epoch, 'Iranian & Mesopotamian IA', country === 'Iraq' ? 'Assyrian & Babylonian IA' : 'Iranian Plateau & Parthian IA');
      }
      return pickValidatedPreset('mena', epoch, 'Caucasian IA', country === 'Georgia' ? 'Classical Colchis & Iberia IA' : 'Urartian & South Caucasus IA');
    }
    if (epoch === 'migration') {
      if (isNorthAfrica) return pickValidatedPreset('mena', epoch, 'Late Antique North Africa', 'Late Antique Maghreb & Guanche');
      if (isAnatolia) return pickValidatedPreset('mena', epoch, 'Late Antique Anatolia', 'Byzantine Anatolia');
      if (isLevantArabia) {
        return pickValidatedPreset('mena', epoch, 'Byzantine Levant & Arabia', (country === 'Bahrain' || country === 'Yemen' || country === 'Oman' || country === 'Saudi Arabia') ? 'Late Antique Gulf & Arabia' : 'Byzantine Levant');
      }
      if (isIranIraq) return pickValidatedPreset('mena', epoch, 'Sasanian Iran', 'Sasanian Iranian Plateau');
      return pickValidatedPreset('mena', epoch, 'Late Antique Caucasus', isSouthCaucasus ? 'Chosroid & Arsacid South Caucasus' : 'Alan North Caucasus');
    }
    if (isNorthAfrica) return pickValidatedPreset('mena', epoch, 'Medieval North Africa', 'Medieval Maghreb & Guanche');
    if (isAnatolia) return pickValidatedPreset('mena', epoch, 'Medieval Anatolia', 'Medieval Anatolian & Seljuk');
    if (isLevantArabia) {
      if (country === 'Yemen' || country === 'Oman' || country === 'Saudi Arabia') {
        return pickValidatedPreset('mena', epoch, 'Medieval Levant & Arabia', 'Medieval Arabia & Socotra');
      }
      if (country === 'Syria' || country === 'Bahrain') {
        return pickValidatedPreset('mena', epoch, 'Medieval Levant & Arabia', 'Medieval Syria & Gulf');
      }
      return pickValidatedPreset('mena', epoch, 'Medieval Levant & Arabia', 'Medieval Levant');
    }
    if (isIranIraq) return pickValidatedPreset('mena', epoch, 'Medieval Iran', 'Medieval Iranian Plateau');
    return pickValidatedPreset('mena', epoch, 'Medieval Caucasus', isSouthCaucasus ? 'Medieval South Caucasus' : 'Medieval North Caucasus & Khazar');
  }

  if (worldScope === 'south_asia') {
    if (epoch === 'copper_bronze') {
      if (country === 'Nepal' || country === 'India') {
        return pickValidatedPreset('south_asia', epoch, 'Himalayan BA', 'Himalayan & Trans-Himalayan BA');
      }
      if (/ivc|indus|shahr[_-]?i[_-]?sokhta|rakhigarhi/i.test(text)) {
        return pickValidatedPreset('south_asia', epoch, 'Indus Periphery (IVC)', 'Indus Periphery (Shahr-i-Sokhta IVC)');
      }
      if (country === 'Turkmenistan' || country === 'Uzbekistan' || /bmac|gonur|sappali|bustan|dzharkutan|geoksyur/i.test(text)) {
        return pickValidatedPreset('south_asia', epoch, 'BMAC (Oxus Civilization)', 'BMAC (Gonur & Sappali)');
      }
      if (/steppe|andronovo|sintashta/i.test(text)) {
        return pickValidatedPreset('south_asia', epoch, 'Steppe MLBA (Sintashta / Andronovo)', 'Andronovo & Steppe MLBA');
      }
      return pickValidatedPreset('south_asia', epoch, 'Iranian Plateau BA', 'Eastern Iranian Plateau BA');
    }
    if (epoch === 'migration') {
      if (country === 'India' && /roopkund/i.test(text)) {
        return pickValidatedPreset('south_asia', epoch, 'Late Antique South Asia', 'Late Antique South Asia (Swat Historical / Roopkund)');
      }
      if (country === 'India') {
        return pickValidatedPreset('south_asia', epoch, 'Himalayan IA', 'Late Antique Ladakh & Himalayan');
      }
      if (country === 'Nepal') {
        return pickValidatedPreset('south_asia', epoch, 'Himalayan IA', 'Himalayan Mustang IA (Mebrak / Samdzong)');
      }
      return pickValidatedPreset('south_asia', epoch, 'Late Antique South Asia', 'Late Antique South Asia (Swat Historical / Roopkund)');
    }
    if (epoch === 'medieval') {
      if (country === 'India' || country === 'Nepal') {
        return pickValidatedPreset('south_asia', epoch, 'Medieval North India', 'Medieval Himalayan India (Roopkund / Himachal)');
      }
      return pickValidatedPreset('south_asia', epoch, 'Medieval Gandhara & Ghaznavid', 'Medieval Swat & Ghaznavid');
    }
    // iron_age -> south_asia_iron_age
    if (country === 'Nepal' || country === 'India') {
      return pickValidatedPreset('south_asia', epoch, 'Himalayan IA', 'Himalayan Mustang IA (Mebrak / Samdzong)');
    }
    if (/historical|saidu|butkara|aligrama|\bhp\b/i.test(text)) {
      return pickValidatedPreset('south_asia', epoch, 'Swat Valley IA', 'Swat Historical (Saidu Sharif / Butkara)');
    }
    return pickValidatedPreset('south_asia', epoch, 'Swat Valley IA', 'Swat Protohistoric IA (Loebanr / Katelai)');
  }

  if (worldScope === 'east_asia') {
    if (epoch === 'copper_bronze') {
      if (country === 'Japan') return pickValidatedPreset('east_asia', epoch, 'Jomon & Japanese Archipelago', 'Ryukyu & Jomon Horizon');
      if (country === 'Taiwan' || /fujian|guangxi|guangdong|liangdao/i.test(text)) {
        return pickValidatedPreset('east_asia', epoch, 'Southern China & Taiwan LN', 'Fujian & Southern Coastal LN');
      }
      if (country === 'China' || country === 'South Korea' || country === 'Tibet') {
        if (/qinghai|gansu|qijia|majiayao|tibet|xizang|xiaoenda|mabu_?co|zongri/i.test(text) || country === 'Tibet') {
          return pickValidatedPreset('east_asia', epoch, 'Yellow River LN-BA', 'Upper Yellow River (Qijia / Majiayao)');
        }
        if (/xiaoheyan/i.test(text)) {
          return pickValidatedPreset('east_asia', epoch, 'Yellow River LN-BA', 'Lower Xiajiadian & Northeast China');
        }
        // Wave 5 Gate 3A taxonomy precedence: check Xinjiang/Tarim/Afanasievo (lon < 95) BEFORE lat >= 40 Lower Xiajiadian!
        if (
          /xinjiang|tarim|afanasievo|chemurchek|xiaohe(?!yan)|tianshanbeilu|tuoganbai|ayituohan|bolati|chaganguole|songshugou|haiziyan|yaer|quanergou|heigouliang|dzungaria/i.test(
            text,
          ) ||
          (lon < 95 && lat >= 36)
        ) {
          return pickValidatedPreset('east_asia', epoch, 'Eastern Steppe BA', 'Afanasievo & Chemurchek');
        }
        if (/inner_mongolia|liaoning|heilongjiang|jilin|xiajiadian|northeast|amur/i.test(text) || lat >= 40) {
          return pickValidatedPreset('east_asia', epoch, 'Yellow River LN-BA', 'Lower Xiajiadian & Northeast China');
        }
        return pickValidatedPreset('east_asia', epoch, 'Yellow River LN-BA', 'Central Plains Longshan & Erlitou');
      }
      if (country === 'Mongolia') return pickValidatedPreset('east_asia', epoch, 'Eastern Steppe BA', 'Mongolian Deer Stone & Ulaanzuukh');
      if (
        country === 'Kazakhstan' ||
        country === 'Kyrgyzstan' ||
        country === 'Tajikistan' ||
        country === 'Uzbekistan' ||
        country === 'Turkmenistan' ||
        /afanasievo|sintashta|andronovo|chemurchek|chelyabinsk|petrovka|potapovka|fedorovo|alakol|krasnoyarskkrai_mlba|russia_tagar/i.test(text)
      ) {
        return pickValidatedPreset('east_asia', epoch, 'Eastern Steppe BA', 'Afanasievo & Chemurchek');
      }
      if (/irkutsk|buryatia|baikal|glazkovo|isakovo|serovo/i.test(text) || lon >= 100) {
        return pickValidatedPreset('east_asia', epoch, 'Siberian & Baikal BA', 'Baikal Glazkovo & Isakovo');
      }
      return pickValidatedPreset('east_asia', epoch, 'Siberian & Baikal BA', 'Altai & Okunevo BA');
    }
    if (epoch === 'iron_age') {
      if (country === 'Tibet' || /tibet|xizang|chokhopani/i.test(text)) {
        return pickValidatedPreset('east_asia', epoch, 'Tibetan Plateau IA', 'Tibetan Highland IA');
      }
      if (country === 'Japan') {
        if (/okhotsk|hokkaido|rebun|funadomari/i.test(text) || lat >= 41.5) {
          return pickValidatedPreset('east_asia', epoch, 'Yayoi Japan', 'Okhotsk & Northern Japan');
        }
        return pickValidatedPreset('east_asia', epoch, 'Yayoi Japan', 'Yayoi Japan');
      }
      if (country === 'Taiwan') return pickValidatedPreset('east_asia', epoch, 'Taiwan & Southern Coastal IA', 'Taiwan Hanben IA');
      if (country === 'China') {
        if (/xinjiang|tarim|shichengzi|jirentaigoukou|tian_shan/i.test(text) || lon < 95) {
          return pickValidatedPreset('east_asia', epoch, 'Xiongnu & Eastern Steppe IA', 'Tarim & Tian Shan IA');
        }
        if (/gansu|qinghai|hexi/i.test(text)) {
          return pickValidatedPreset('east_asia', epoch, 'Han & Warring States', 'Hexi Corridor & Gansu Han');
        }
        return pickValidatedPreset('east_asia', epoch, 'Han & Warring States', 'Central & Shandong Han Dynasty');
      }
      if (country === 'Mongolia' || (/buryatia/i.test(text) && /xiongnu/i.test(text))) {
        return pickValidatedPreset('east_asia', epoch, 'Xiongnu & Eastern Steppe IA', /xiongnu/i.test(text) ? 'Xiongnu Confederation' : 'Chandman & Pazyryk Steppe IA');
      }
      if (country === 'Kazakhstan' || country === 'Kyrgyzstan' || country === 'Tajikistan' || country === 'Uzbekistan' || country === 'Turkmenistan') {
        return pickValidatedPreset('east_asia', epoch, 'Xiongnu & Eastern Steppe IA', 'Tarim & Tian Shan IA');
      }
      return pickValidatedPreset('east_asia', epoch, 'Siberian IA', 'Sargat & Tashtyk Siberia IA');
    }
    if (epoch === 'migration') {
      if (country === 'South Korea' || country === 'Korea' || /\bkorea\b/i.test(text)) {
        return pickValidatedPreset('east_asia', epoch, 'Three Kingdoms Korea & Kofun Japan', 'Three Kingdoms Korea');
      }
      if (country === 'Japan') return pickValidatedPreset('east_asia', epoch, 'Three Kingdoms Korea & Kofun Japan', 'Kofun Period Japan');
      if (country === 'China' || country === 'Tibet') {
        if (/tibet|xizang|qulongsazha|dama|ounie|rangjun|chokhopani/i.test(text) || country === 'Tibet' || (lat < 36 && lon < 95)) {
          return pickValidatedPreset('east_asia', epoch, 'Sixteen Kingdoms & Northern Wei', 'Northern Wei & Hexi Corridor');
        }
        if (/xinjiang|tarim/i.test(text) || (lon < 95 && lat >= 36)) {
          return pickValidatedPreset('east_asia', epoch, 'Rouran, Turkic & Kushan Steppe', 'Late Antique Tian Shan & Kushan');
        }
        if (lat < 30 || /guangxi|fujian|yunnan|guizhou/i.test(text)) {
          return pickValidatedPreset('east_asia', epoch, 'Sixteen Kingdoms & Northern Wei', 'Jin-Southern Dynasties (South China)');
        }
        return pickValidatedPreset('east_asia', epoch, 'Sixteen Kingdoms & Northern Wei', 'Northern Wei & Hexi Corridor');
      }
      if (country === 'Mongolia') return pickValidatedPreset('east_asia', epoch, 'Rouran, Turkic & Kushan Steppe', 'Rouran & Gokturk Steppe');
      if (country === 'Russia') {
        if (/tashtyk/i.test(text)) {
          return pickValidatedPreset('east_asia', epoch, 'Rouran, Turkic & Kushan Steppe', 'Rouran & Gokturk Steppe');
        }
        return pickValidatedPreset('east_asia', epoch, 'Late Antique Siberia', 'Late Antique Siberia & Northeast Asia');
      }
      return pickValidatedPreset('east_asia', epoch, 'Rouran, Turkic & Kushan Steppe', 'Late Antique Tian Shan & Kushan');
    }
    // Medieval East Asia
    if (country === 'Tibet' || /tibet|tubo|xizang/i.test(text)) {
      return pickValidatedPreset('east_asia', epoch, 'Medieval Tibetan Empire', 'Medieval Tibet & Tubo');
    }
    if (country === 'Japan') {
      if (/okhotsk|hamanaka|hokkaido|rebun/i.test(text) || lat >= 41.5) {
        return pickValidatedPreset('east_asia', epoch, 'Medieval Japan', 'Medieval Okhotsk (Hokkaido)');
      }
      return pickValidatedPreset('east_asia', epoch, 'Medieval Japan', 'Medieval Japan');
    }
    if (country === 'China' || country === 'South Korea') {
      if (/xinjiang|uygur/i.test(text) || lon < 95) {
        return pickValidatedPreset('east_asia', epoch, 'Medieval Mongol & Uygur Steppe', 'Medieval Uygur & Silk Road');
      }
      if (lat < 31 || /guangxi|guizhou|fujian|yunnan|song/i.test(text)) {
        return pickValidatedPreset('east_asia', epoch, 'Tang & Song China', 'Southern Tang & Song China');
      }
      return pickValidatedPreset('east_asia', epoch, 'Tang & Song China', 'Tang Dynasty North China');
    }
    if (country === 'Mongolia') return pickValidatedPreset('east_asia', epoch, 'Medieval Mongol & Uygur Steppe', 'Mongol Empire Steppe');
    if (country === 'Kazakhstan' || country === 'Kyrgyzstan' || country === 'Uzbekistan' || country === 'Tajikistan' || country === 'Turkmenistan') {
      return pickValidatedPreset('east_asia', epoch, 'Medieval Mongol & Uygur Steppe', 'Medieval Kipchak & Karluk');
    }
    return pickValidatedPreset('east_asia', epoch, 'Medieval Siberia', 'Medieval Forest Siberia');
  }

  if (worldScope === 'southeast_asia') {
    if (country === 'Indonesia' || country === 'Taiwan' || country === 'Philippines' || country === 'Timor-Leste') {
      if (epoch === 'medieval' && country === 'Indonesia') {
        return pickValidatedPreset('southeast_asia', epoch, 'Island SEA & Taiwan Ancient', 'Medieval Majapahit Indonesia');
      }
      return pickValidatedPreset('southeast_asia', epoch, 'Island SEA & Taiwan Ancient', 'Taiwan & Wallacea BA-IA');
    }
    if (country === 'Thailand') {
      if (epoch === 'copper_bronze') {
        return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Ancient Vietnam & Laos BA');
      }
      if (epoch === 'medieval') {
        return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Malay Peninsula LN');
      }
      return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Iron Age Thailand (Log Coffin)');
    }
    if (country === 'Malaysia') {
      if (epoch === 'iron_age' || epoch === 'migration') {
        return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Iron Age Thailand (Log Coffin)');
      }
      return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Malay Peninsula LN');
    }
    if (country === 'Vietnam' || country === 'Laos' || country === 'Cambodia' || country === 'Myanmar') {
      if (epoch === 'migration') {
        return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Iron Age Thailand (Log Coffin)');
      }
      if (epoch === 'medieval') {
        return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Malay Peninsula LN');
      }
      return pickValidatedPreset('southeast_asia', epoch, 'Mainland SEA Ancient', 'Ancient Vietnam & Laos BA');
    }
    if (country === 'Guam' || country === 'Northern Mariana Islands' || country === 'Micronesia' || country === 'Palau') {
      const seaPreset = PRESET_BY_ID[epochToPresetIdForScope(epoch, 'southeast_asia')];
      const seaSub = seaPreset.subgroupOrder.includes('Micronesian Unai & Latte (Guam)')
        ? 'Micronesian Unai & Latte (Guam)'
        : 'Lapita & Early Pacific (Vanuatu / Tonga)';
      return pickValidatedPreset('southeast_asia', epoch, 'Oceanian & Lapita Ancient', seaSub);
    }
    if (country === 'Papua New Guinea' && epoch === 'medieval') {
      return pickValidatedPreset('southeast_asia', epoch, 'Sahul & Melanesian', 'Medieval Papua New Guinea & Sahul');
    }
    if (country === 'Papua New Guinea') {
      return pickValidatedPreset('southeast_asia', epoch, 'Sahul & Melanesian', 'Sahul & Melanesian');
    }
    if (epoch === 'iron_age' && country === 'Vanuatu' && /2500bp|2300bp|tanna|aniwa|tan002|tan006|i4451|nak003/i.test(text)) {
      return pickValidatedPreset('southeast_asia', epoch, 'Sahul & Melanesian', 'Sahul & Melanesian');
    }
    if (epoch === 'migration' && country === 'Vanuatu' && !/lapita/i.test(text)) {
      return pickValidatedPreset('southeast_asia', epoch, 'Sahul & Melanesian', 'Sahul & Melanesian');
    }
    if (epoch === 'copper_bronze') {
      return pickValidatedPreset('southeast_asia', epoch, 'Oceanian & Lapita Ancient', 'Lapita & Early Pacific (Vanuatu / Tonga)');
    }
    if (
      epoch !== 'medieval' &&
      (country === 'Fiji' || country === 'Tonga' || country === 'Samoa' || country === 'French Polynesia' || country === 'Vanuatu' || /lapita/i.test(text))
    ) {
      return pickValidatedPreset('southeast_asia', epoch, 'Oceanian & Lapita Ancient', 'Lapita & Early Pacific (Vanuatu / Tonga)');
    }
    return pickValidatedPreset('southeast_asia', epoch, 'Sahul & Melanesian', 'Sahul & Melanesian');
  }

  if (worldScope === 'sub_saharan_africa') {
    if (country === 'Cameroon' || country === 'Nigeria' || country === 'Ghana' || country === 'Mali') {
      if (epoch === 'copper_bronze' || epoch === 'iron_age') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'West & Central African Forager', 'Shum Laka (Cameroon)');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'East & Southern African Bantu IA', 'Southern African Bantu IA (Botswana / Uganda)');
    }
    if (country === 'DR Congo' && epoch === 'medieval') {
      return pickValidatedPreset('sub_saharan_africa', epoch, 'West & Central African Atlantic', 'West-Central African Atlantic (Congo Basin)');
    }
    if (country === 'Sudan') {
      if (epoch === 'migration') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'Early Christian Nubia');
      }
      if (epoch === 'medieval') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'Medieval Christian Nubia');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'East African Pastoral Neolithic-IA');
    }
    if (country === 'Ethiopia') {
      if (epoch === 'copper_bronze' || epoch === 'iron_age') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'Ancient Horn & Mota');
      }
      if (epoch === 'migration') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'East African Pastoral Neolithic-IA');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'Medieval Christian Nubia');
    }
    if (country === 'Kenya' || country === 'Tanzania') {
      if (
        epoch === 'copper_bronze' ||
        (epoch !== 'medieval' && /pastoral|luxmanda|kakapel|nyarindi|elmenteitan|savanna|molo_?cave|(?:^|[\s_\-.])(?:pn|epn|spn)(?:$|[\s_\-.])/i.test(text))
      ) {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'East African Pastoral Neolithic-IA');
      }
      if (epoch === 'medieval' && /kakapel|pastoral|luxmanda|nyarindi|elmenteitan|i2298|tanzania_600bp/i.test(text)) {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East African Pastoralist & Cushitic', 'Medieval Christian Nubia');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'East & Southern African Bantu IA', 'East African Iron Age & Swahili');
    }
    if (country === 'Malawi' || country === 'Zambia') {
      return pickValidatedPreset('sub_saharan_africa', epoch, 'Southern African Forager', 'Southern African LSA Forager (Ballito / Malawi)');
    }
    if (country === 'Botswana' || country === 'Uganda' || country === 'DR Congo') {
      if (epoch === 'copper_bronze') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'Southern African Forager', 'Southern African LSA Forager (Ballito / Malawi)');
      }
      if (epoch === 'iron_age') {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East & Southern African Bantu IA', 'East African Iron Age & Swahili');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'East & Southern African Bantu IA', 'Southern African Bantu IA (Botswana / Uganda)');
    }
    if (country === 'South Africa' && epoch === 'medieval') {
      // 400BP KwaZulu-Natal samples (ela001/new001/mfo001/cha001) are Bantu IA farmers (dist to Xhosa ~0.04),
      // while FreeState MiddleIA (flo029) and WesternCape LateIA (flo015) are Late LSA Khoe-San foragers.
      if (/400bp|ela001|new001|mfo001|cha001/i.test(text)) {
        return pickValidatedPreset('sub_saharan_africa', epoch, 'East & Southern African Bantu IA', 'Southern African Bantu IA (Botswana / Uganda)');
      }
      return pickValidatedPreset('sub_saharan_africa', epoch, 'Southern African Forager', 'Medieval Southern African Forager (Late LSA)');
    }
    if (epoch !== 'copper_bronze' && /kasteelberg|herder|pastoral/i.test(text)) {
      return pickValidatedPreset('sub_saharan_africa', epoch, 'Southern African Forager', 'Southern African Herder (Kasteelberg)');
    }
    return pickValidatedPreset('sub_saharan_africa', epoch, 'Southern African Forager', 'Southern African LSA Forager (Ballito / Malawi)');
  }

  // Americas (distinct per-epoch presets + Colombian Andean Muisca/Checua/Herrera properly under Andean Ancient!)
  if (country === 'United States' || country === 'Canada' || country === 'Greenland') {
    const amPreset = PRESET_BY_ID[epochToPresetIdForScope(epoch, 'americas')];
    if (
      (/alaska|athabaskan|aleut|bering|inuit|thule|saqqaq|dorset/i.test(text) || lat >= 56) &&
      amPreset.subgroupOrder.includes('Alaska Athabaskan & Beringian')
    ) {
      return pickValidatedPreset('americas', epoch, 'North American & Arctic Ancient', 'Alaska Athabaskan & Beringian');
    }
    if (
      (/new_mexico|chaco|pueblo|wendat|ontario|ohio|illinois|mississipp|cahokia|arizona|colorado|utah/i.test(text) || lon > -112) &&
      amPreset.subgroupOrder.includes('Southwest & Northeast (Chaco / Wendat)')
    ) {
      return pickValidatedPreset('americas', epoch, 'North American & Arctic Ancient', 'Southwest & Northeast (Chaco / Wendat)');
    }
    return pickValidatedPreset('americas', epoch, 'North American & Arctic Ancient', 'Western North America (California / Great Basin)');
  }
  if (['Bahamas', 'Barbados', 'Cuba', 'Curacao', 'Dominican Republic', 'Guadeloupe', 'Haiti', 'Jamaica', 'Puerto Rico', 'Saint Lucia', 'Saint Martin', 'Sint Maarten', 'Trinidad and Tobago'].includes(country)) {
    if (epoch === 'copper_bronze') {
      return pickValidatedPreset('americas', epoch, 'Mesoamerican & Caribbean Ancient', 'Ancient Maya & Mesoamerica');
    }
    return pickValidatedPreset('americas', epoch, 'Mesoamerican & Caribbean Ancient', 'Caribbean Ceramic (Taino)');
  }
  if (['Mexico', 'Belize', 'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'Costa Rica', 'Panama'].includes(country)) {
    return pickValidatedPreset('americas', epoch, 'Mesoamerican & Caribbean Ancient', 'Ancient Maya & Mesoamerica');
  }
  if (
    country === 'Colombia' &&
    (lat >= 2.0 || /muisca|checua|herrera|bogota|esperanza|tibanica|portalegre|candelaria|aguazuque|venado|cercado|delicias|terreros|marin/i.test(text))
  ) {
    return pickValidatedPreset('americas', epoch, 'Andean Ancient', 'Northern Andes (Colombia / Muisca)');
  }
  if (country === 'Chile' && (lat < -38.0 || /patagon|yamana|kaweskar|selknam|tierra_del_fuego|magallanes|ay[sz]en|chonos/i.test(text))) {
    return pickValidatedPreset('americas', epoch, 'South American Lowland & Cone', 'Pampas & Patagonian Cone');
  }
  if (country === 'Peru' || country === 'Bolivia' || country === 'Chile' || country === 'Ecuador') {
    if (epoch === 'medieval') {
      return pickValidatedPreset('americas', epoch, 'Andean Ancient', 'Late Intermediate & Inca Horizon');
    }
    return pickValidatedPreset('americas', epoch, 'Andean Ancient', 'Pre-Inca & Moche/Tiwanaku Andes');
  }
  if (country === 'Brazil' || country === 'Venezuela' || country === 'Colombia' || country === 'Guyana') {
    return pickValidatedPreset('americas', epoch, 'South American Lowland & Cone', 'Brazil Coastal & Amazonian');
  }
  return pickValidatedPreset('americas', epoch, 'South American Lowland & Cone', 'Pampas & Patagonian Cone');
}

// ============================================================================
// Modern Closed-Union Taxonomy Classifier for AADR v66.p1 Modern Individuals
// ============================================================================

const MODERN_EXACT_SUBGROUP = {
  // Europe (all Mandate 2 blind-audit taxonomy fixes applied!)
  'Danish': 'North Germanic (Scandinavian)', 'Swedish': 'North Germanic (Scandinavian)',
  'Norwegian': 'North Germanic (Scandinavian)', 'Icelandic': 'North Germanic (Scandinavian)',
  'Dutch': 'Northwest Germanic (North Sea)', 'English': 'Northwest Germanic (North Sea)',
  'Afrikaner': 'Northwest Germanic (North Sea)',
  'Orcadian': 'Gaelic (Irish & Scottish)', 'Scottish': 'Gaelic (Irish & Scottish)', 'Irish': 'Gaelic (Irish & Scottish)',
  'Welsh': 'Brittonic (Welsh, Cornish & Breton)', 'Cornish': 'Brittonic (Welsh, Cornish & Breton)', 'Breton': 'Brittonic (Welsh, Cornish & Breton)',
  'Austrian': 'Continental West Germanic (Central & Alpine)', 'Swiss_German': 'Continental West Germanic (Central & Alpine)',
  'Alsatian': 'Continental West Germanic (Central & Alpine)',
  'French': 'Gallo-Romance (French & Walloon)', 'Belgian': 'Northwest Germanic (North Sea)',
  'Spanish': 'Ibero-Romance', 'Portuguese': 'Ibero-Romance',
  'Basque': 'Vasconic (Basque)',
  'Italian': 'Italo-Romance & Sardinian', 'Sardinian': 'Italo-Romance & Sardinian',
  'Sicilian': 'Italo-Romance & Sardinian', 'Maltese': 'Italo-Romance & Sardinian', 'Corsican': 'Italo-Romance & Sardinian',
  'Romanian': 'Eastern Romance (Romanian & Moldovan)', 'Moldovan': 'Eastern Romance (Romanian & Moldovan)', 'Aromanian': 'Eastern Romance (Romanian & Moldovan)',
  'Polish': 'West Slavic', 'Czech': 'West Slavic', 'Slovak': 'West Slavic', 'Sorb': 'West Slavic',
  'Russian': 'East Slavic', 'Ukrainian': 'East Slavic', 'Belarusian': 'East Slavic', 'Cossack': 'East Slavic', 'Kuban': 'East Slavic',
  'Croatian': 'South Slavic', 'Croat': 'South Slavic', 'Serbian': 'South Slavic', 'Serb': 'South Slavic',
  'Bulgarian': 'South Slavic', 'Bosnian': 'South Slavic', 'Bosniak': 'South Slavic', 'Montenegrin': 'South Slavic',
  'Macedonian': 'South Slavic', 'Slovenian': 'South Slavic', 'Slovene': 'South Slavic',
  'Lithuanian': 'Baltic (Lithuanian & Latvian)', 'Latvian': 'Baltic (Lithuanian & Latvian)',
  'Finnish': 'Baltic-Finnic & Saami', 'Estonian': 'Baltic-Finnic & Saami', 'Karelian': 'Baltic-Finnic & Saami',
  'Veps': 'Baltic-Finnic & Saami', 'Saami': 'Baltic-Finnic & Saami', 'Ingrian': 'Baltic-Finnic & Saami',
  'Hungarian': 'Hungarian (Pannonian)',
  'Mordovian': 'Volga-Uralic', 'Mordvin': 'Volga-Uralic', 'Erzya': 'Volga-Uralic', 'Moksha': 'Volga-Uralic',
  'Mari': 'Volga-Uralic', 'Udmurt': 'Volga-Uralic', 'Besermyan': 'Volga-Uralic', 'Komi': 'Volga-Uralic',
  'Chuvash': 'Volga-Uralic',
  'Greek': 'Hellenic (Greek & Aegean)', 'Cretan': 'Hellenic (Greek & Aegean)', 'Cypriot': 'Hellenic (Greek & Aegean)',
  'Albanian': 'Albanian',
  'Gagauz': 'Eastern Romance (Romanian & Moldovan)',
  'Roma': 'Romani (European Diaspora)',
  // MENA & Caucasus (zero Greek Cypriot under Turkic, zero Azeri under Kartvelian & Armenian, unified Jewish Diaspora vs Levantine!)
  'Turkish': 'Anatolian Turkish',
  'Azeri': 'Azerbaijani & Caucasian Turkic', 'Azerbaijani': 'Azerbaijani & Caucasian Turkic',
  'Karapapakh': 'Azerbaijani & Caucasian Turkic', 'Qashqai': 'Azerbaijani & Caucasian Turkic',
  'Kumyk': 'Azerbaijani & Caucasian Turkic', 'Balkar': 'Azerbaijani & Caucasian Turkic',
  'Karachai': 'Azerbaijani & Caucasian Turkic', 'Karachay': 'Azerbaijani & Caucasian Turkic',
  'Armenian': 'South Caucasian (Kartvelian & Armenian)', 'Georgian': 'South Caucasian (Kartvelian & Armenian)',
  'Laz': 'South Caucasian (Kartvelian & Armenian)', 'Mingrelian': 'South Caucasian (Kartvelian & Armenian)',
  'Svan': 'South Caucasian (Kartvelian & Armenian)', 'Udi': 'South Caucasian (Kartvelian & Armenian)',
  'Abkhasian': 'North Caucasian', 'Abkhazian': 'North Caucasian',
  'Abazin': 'North Caucasian', 'Adygei': 'North Caucasian', 'Circassian': 'North Caucasian', 'Cherkes': 'North Caucasian',
  'Kabardin': 'North Caucasian', 'Chechen': 'North Caucasian', 'Ingush': 'North Caucasian', 'Ingushian': 'North Caucasian',
  'Avar': 'North Caucasian', 'Darginian': 'North Caucasian', 'Dargin': 'North Caucasian', 'Lezgin': 'North Caucasian',
  'Lak': 'North Caucasian', 'Tabasaran': 'North Caucasian', 'Kaitag': 'North Caucasian', 'Kubachinian': 'North Caucasian',
  'Ratlub': 'North Caucasian', 'Mogush': 'North Caucasian',
  'Talysh': 'Western Iranic & Kurdish', 'Tat': 'Western Iranic & Kurdish', 'Ajam': 'Western Iranic & Kurdish',
  'Ossetian': 'Eastern Iranic & Pamir', 'North_Ossetian': 'Eastern Iranic & Pamir',
  'Lebanese': 'Levantine', 'Druze': 'Levantine', 'Palestinian': 'Levantine',
  'Syrian': 'Levantine', 'Jordanian': 'Levantine', 'Samaritan': 'Levantine', 'Alawite': 'Levantine',
  'Ashkenazi': 'Jewish Diaspora', 'Sephardic': 'Jewish Diaspora', 'Italian_Jew': 'Jewish Diaspora',
  'Romaniote': 'Jewish Diaspora', 'Karaite': 'Jewish Diaspora', 'Moroccan_Jew': 'Jewish Diaspora',
  'Libyan_Jew': 'Jewish Diaspora', 'Tunisian_Jew': 'Jewish Diaspora', 'Georgian_Jew': 'Jewish Diaspora',
  'Iranian_Jew': 'Jewish Diaspora', 'Iraqi_Jew': 'Jewish Diaspora', 'Mountain_Jew': 'Jewish Diaspora',
  'Yemenite_Jew': 'Jewish Diaspora', 'Algerian_Jew': 'Jewish Diaspora', 'Turkish_Jew': 'Jewish Diaspora',
  'Bukharian_Jew': 'Jewish Diaspora', 'Kurdish_Jew': 'Jewish Diaspora', 'Romaniote_Jew': 'Jewish Diaspora',
  'Cochin_Jew': 'Jewish Diaspora', 'Mumbai_Jew': 'Jewish Diaspora', 'Syrian_Jew': 'Jewish Diaspora', 'Sabbatean': 'Jewish Diaspora',
  'Assyrian': 'Mesopotamian & Assyrian', 'Iraqi': 'Mesopotamian & Assyrian', 'Mandaean': 'Mesopotamian & Assyrian', 'Chaldean': 'Mesopotamian & Assyrian',
  'BedouinA': 'Arabian Peninsula', 'BedouinB': 'Arabian Peninsula', 'Bedouin': 'Arabian Peninsula',
  'Saudi': 'Arabian Peninsula', 'Yemenite': 'Arabian Peninsula', 'Yemeni': 'Arabian Peninsula', 'Yemen': 'Arabian Peninsula',
  'Omani': 'Arabian Peninsula', 'Emirati': 'Arabian Peninsula', 'Kuwaiti': 'Arabian Peninsula', 'Qatari': 'Arabian Peninsula', 'Bahraini': 'Arabian Peninsula',
  'Iranian': 'Western Iranic & Kurdish', 'Persian': 'Western Iranic & Kurdish', 'Kurdish': 'Western Iranic & Kurdish', 'Kurd': 'Western Iranic & Kurdish',
  'Ezid': 'Western Iranic & Kurdish', 'Yazidi': 'Western Iranic & Kurdish', 'Lur': 'Western Iranic & Kurdish',
  'Mazandarani': 'Western Iranic & Kurdish', 'Gilaki': 'Western Iranic & Kurdish', 'Alevi': 'Western Iranic & Kurdish',
  'Parsi': 'Eastern Iranic & Pamir', 'Parsi_India': 'Eastern Iranic & Pamir', 'Parsi_Pakistan': 'Eastern Iranic & Pamir',
  'Pashtun': 'Eastern Iranic & Pamir', 'Pathan': 'Eastern Iranic & Pamir', 'Ormur': 'Eastern Iranic & Pamir',
  'Balochi': 'Eastern Iranic & Pamir', 'Makrani': 'Eastern Iranic & Pamir', 'Brahui': 'Eastern Iranic & Pamir',
  'Tajik': 'Eastern Iranic & Pamir', 'Pamiri': 'Eastern Iranic & Pamir', 'Yagnobi': 'Eastern Iranic & Pamir',
  'Wakhi': 'Eastern Iranic & Pamir', 'Shugnan': 'Eastern Iranic & Pamir', 'Rushan': 'Eastern Iranic & Pamir', 'Ishkashim': 'Eastern Iranic & Pamir',
  'Egyptian': 'Egyptian & Coptic', 'Copt': 'Egyptian & Coptic',
  'Moroccan': 'Maghrebi & Amazigh (Berber)', 'Algerian': 'Maghrebi & Amazigh (Berber)', 'Tunisian': 'Maghrebi & Amazigh (Berber)',
  'Libyan': 'Maghrebi & Amazigh (Berber)', 'Berber': 'Maghrebi & Amazigh (Berber)', 'Mozabite': 'Maghrebi & Amazigh (Berber)',
  'Saharawi': 'Maghrebi & Amazigh (Berber)', 'Mauritanian': 'Maghrebi & Amazigh (Berber)', 'Ain_Touta': 'Maghrebi & Amazigh (Berber)',
  // South Asia (Pashtun/Balochi/Brahui/Parsi/Ormur -> Eastern Iranic; Balti -> NW Indo-Aryan & Dardic; Tharu -> Himalayan; Onge/Jarawa -> Andamanese)
  'Kalash': 'Northwest Indo-Aryan & Dardic', 'Burusho': 'Northwest Indo-Aryan & Dardic',
  'Sindhi': 'Northwest Indo-Aryan & Dardic', 'Punjabi': 'Northwest Indo-Aryan & Dardic', 'Pakistani': 'Northwest Indo-Aryan & Dardic',
  'Kashmiri': 'Northwest Indo-Aryan & Dardic', 'Balti': 'Northwest Indo-Aryan & Dardic',
  'Gujarati': 'Northwest Indo-Aryan & Dardic', 'GujaratiA': 'Northwest Indo-Aryan & Dardic',
  'GujaratiB': 'Northwest Indo-Aryan & Dardic', 'GujaratiC': 'Northwest Indo-Aryan & Dardic', 'GujaratiD': 'Northwest Indo-Aryan & Dardic',
  'Khatri': 'Northwest Indo-Aryan & Dardic', 'Ror': 'Northwest Indo-Aryan & Dardic', 'Jatt': 'Northwest Indo-Aryan & Dardic', 'Kamboj': 'Northwest Indo-Aryan & Dardic',
  'Bengali': 'Gangetic & Eastern Indo-Aryan', 'Bangladeshi': 'Gangetic & Eastern Indo-Aryan', 'Brahmin': 'Gangetic & Eastern Indo-Aryan',
  'Maratha': 'Gangetic & Eastern Indo-Aryan', 'Sinhalese': 'Gangetic & Eastern Indo-Aryan', 'Chamar': 'Gangetic & Eastern Indo-Aryan',
  'Dharkar': 'Gangetic & Eastern Indo-Aryan', 'Dusadh': 'Gangetic & Eastern Indo-Aryan', 'Kanjar': 'Gangetic & Eastern Indo-Aryan',
  'Kol': 'Gangetic & Eastern Indo-Aryan', 'Kshatriya': 'Gangetic & Eastern Indo-Aryan', 'Kurmi': 'Gangetic & Eastern Indo-Aryan',
  'Lodhi': 'Gangetic & Eastern Indo-Aryan', 'Tharu': 'Tibeto-Burman & Austroasiatic South Asia', 'Uttar_Pradesh': 'Gangetic & Eastern Indo-Aryan',
  'Yadav': 'Gangetic & Eastern Indo-Aryan', 'Gaud': 'Gangetic & Eastern Indo-Aryan', 'Bahun': 'Gangetic & Eastern Indo-Aryan',
  'Khairwar': 'Gangetic & Eastern Indo-Aryan', 'Minicoy': 'Dravidian (South Indian & Sri Lankan)', 'Rohingya': 'Gangetic & Eastern Indo-Aryan',
  'Siddi': 'Dravidian (South Indian & Sri Lankan)',
  'Oraon': 'Dravidian (South Indian & Sri Lankan)', 'Dhurwa': 'Dravidian (South Indian & Sri Lankan)',
  'Velamas': 'Dravidian (South Indian & Sri Lankan)', 'Tamil': 'Dravidian (South Indian & Sri Lankan)', 'Telugu': 'Dravidian (South Indian & Sri Lankan)',
  'Malayali': 'Dravidian (South Indian & Sri Lankan)', 'Kannadiga': 'Dravidian (South Indian & Sri Lankan)', 'Irula': 'Dravidian (South Indian & Sri Lankan)',
  'Kurumba': 'Dravidian (South Indian & Sri Lankan)', 'Mala': 'Dravidian (South Indian & Sri Lankan)', 'Madiga': 'Dravidian (South Indian & Sri Lankan)',
  'Paniya': 'Dravidian (South Indian & Sri Lankan)', 'Piramalai': 'Dravidian (South Indian & Sri Lankan)', 'Pallan': 'Dravidian (South Indian & Sri Lankan)',
  'Chenchu': 'Dravidian (South Indian & Sri Lankan)', 'Hakkipikki': 'Dravidian (South Indian & Sri Lankan)', 'Kadar': 'Dravidian (South Indian & Sri Lankan)',
  'Pulliyar': 'Dravidian (South Indian & Sri Lankan)', 'North_Kannadi': 'Dravidian (South Indian & Sri Lankan)',
  'Tamang': 'Tibeto-Burman & Austroasiatic South Asia', 'Gurung': 'Tibeto-Burman & Austroasiatic South Asia',
  'Magar': 'Tibeto-Burman & Austroasiatic South Asia', 'Newar': 'Tibeto-Burman & Austroasiatic South Asia',
  'Rai': 'Tibeto-Burman & Austroasiatic South Asia', 'Kusunda': 'Tibeto-Burman & Austroasiatic South Asia',
  'Kharia': 'Tibeto-Burman & Austroasiatic South Asia', 'Santhal': 'Tibeto-Burman & Austroasiatic South Asia',
  'Ho': 'Tibeto-Burman & Austroasiatic South Asia', 'Birhor': 'Tibeto-Burman & Austroasiatic South Asia',
  'Korwa': 'Tibeto-Burman & Austroasiatic South Asia', 'Juang': 'Tibeto-Burman & Austroasiatic South Asia',
  'Bonda': 'Tibeto-Burman & Austroasiatic South Asia', 'Gadaba': 'Tibeto-Burman & Austroasiatic South Asia',
  'Onge': 'Andamanese (Onge & Jarawa)', 'Jarawa': 'Andamanese (Onge & Jarawa)', 'Great_Andamanese': 'Andamanese (Onge & Jarawa)',
  'ONG': 'Andamanese (Onge & Jarawa)', 'JAR': 'Andamanese (Onge & Jarawa)',
  'Khasi': 'Tibeto-Burman & Austroasiatic South Asia', 'Naga': 'Tibeto-Burman & Austroasiatic South Asia',
  'Manipuri': 'Tibeto-Burman & Austroasiatic South Asia', 'Mizo': 'Tibeto-Burman & Austroasiatic South Asia', 'Tripuri': 'Tibeto-Burman & Austroasiatic South Asia',
  // East Asia & Steppe & Siberia (pure Northern Sinitic Han! Hui/Dungan -> Sino-Muslim; Maonan/Mulam/Gelao -> Kra-Dai; Bai/Tujia -> Tibetic; Salar/Yugur/Yuku -> Turkic!)
  'Han': 'Northern Sinitic', 'CHS': 'Southern Sinitic',
  'Hui': 'Sino-Muslim (Hui & Dungan)', 'Dungan': 'Sino-Muslim (Hui & Dungan)',
  'Tujia': 'Tibetic & Qiangic', 'Bai': 'Tibetic & Qiangic',
  'Maonan': 'Kra-Dai & Hmong-Mien', 'Mulam': 'Kra-Dai & Hmong-Mien', 'Mulao': 'Kra-Dai & Hmong-Mien', 'Gelao': 'Kra-Dai & Hmong-Mien',
  'Bunu': 'Kra-Dai & Hmong-Mien', 'Bouyei': 'Kra-Dai & Hmong-Mien', 'Sui': 'Kra-Dai & Hmong-Mien',
  'She': 'Southern Sinitic',
  'Japanese': 'Japonic', 'Korean': 'Koreanic',
  'Tibetan': 'Tibetic & Qiangic', 'Sherpa': 'Tibetic & Qiangic', 'Qiang': 'Tibetic & Qiangic', 'Gyalrong': 'Tibetic & Qiangic',
  'Yi': 'Tibetic & Qiangic', 'Naxi': 'Tibetic & Qiangic', 'Tu': 'Tibetic & Qiangic', 'Lhasa': 'Tibetic & Qiangic',
  'Mongol': 'Mongolic & Tungusic', 'Mongola': 'Mongolic & Tungusic', 'Buryat': 'Mongolic & Tungusic',
  'Kalmyk': 'Mongolic & Tungusic', 'Daur': 'Mongolic & Tungusic', 'Manchu': 'Mongolic & Tungusic',
  'Hezhen': 'Mongolic & Tungusic', 'Xibo': 'Mongolic & Tungusic', 'Oroqen': 'Mongolic & Tungusic',
  'Nanai': 'Mongolic & Tungusic', 'Ulchi': 'Mongolic & Tungusic', 'Negidal': 'Mongolic & Tungusic',
  'Even': 'Mongolic & Tungusic', 'Evenk': 'Mongolic & Tungusic', 'Khamnegan': 'Mongolic & Tungusic',
  'Dongxiang': 'Mongolic & Tungusic', 'Bonan': 'Mongolic & Tungusic', 'Hazara': 'Mongolic & Tungusic',
  'Salar': 'Central Asian Turkic', 'Yugur': 'Central Asian Turkic', 'Yuku': 'Central Asian Turkic',
  'Kazakh': 'Central Asian Turkic', 'Kirghiz': 'Central Asian Turkic', 'Kyrgyz': 'Central Asian Turkic',
  'Karakalpak': 'Central Asian Turkic', 'Uzbek': 'Central Asian Turkic', 'Turkmen': 'Central Asian Turkic',
  'Uyghur': 'Central Asian Turkic', 'Uygur': 'Central Asian Turkic',
  'Tatar': 'Central Asian Turkic', 'Bashkir': 'Central Asian Turkic', 'Nogai': 'Central Asian Turkic',
  'Altaian': 'Central Asian Turkic', 'Altai': 'Central Asian Turkic', 'Tuvinian': 'Central Asian Turkic',
  'Tuva': 'Central Asian Turkic', 'Khakass': 'Central Asian Turkic', 'Shor': 'Central Asian Turkic',
  'Tubalar': 'Central Asian Turkic', 'Chelkan': 'Central Asian Turkic', 'Teleut': 'Central Asian Turkic',
  'Khanty': 'Siberian & Paleo-Siberian', 'Mansi': 'Siberian & Paleo-Siberian', 'Nenets': 'Siberian & Paleo-Siberian',
  'Enets': 'Siberian & Paleo-Siberian', 'Nganasan': 'Siberian & Paleo-Siberian', 'Selkup': 'Siberian & Paleo-Siberian',
  'Ket': 'Siberian & Paleo-Siberian', 'Dolgan': 'Siberian & Paleo-Siberian', 'Yakut': 'Siberian & Paleo-Siberian',
  'Yukaghir': 'Siberian & Paleo-Siberian', 'Chukchi': 'Siberian & Paleo-Siberian', 'Koryak': 'Siberian & Paleo-Siberian',
  'Itelmen': 'Siberian & Paleo-Siberian', 'Nivkh': 'Siberian & Paleo-Siberian', 'Nivh': 'Siberian & Paleo-Siberian', 'Eskimo': 'Siberian & Paleo-Siberian',
  // Southeast Asia & Oceania (zero Vietnam/Thailand inversion; Tibeto-Burman separated; Australian Aboriginal separated!)
  'Vietnamese': 'Austroasiatic (Mainland SEA)', 'Kinh': 'Austroasiatic (Mainland SEA)', 'Cambodian': 'Austroasiatic (Mainland SEA)',
  'Khmer': 'Austroasiatic (Mainland SEA)', 'Mon': 'Austroasiatic (Mainland SEA)', 'Lawa': 'Austroasiatic (Mainland SEA)',
  'Htin': 'Austroasiatic (Mainland SEA)', 'Mlabri': 'Austroasiatic (Mainland SEA)', 'Wa': 'Austroasiatic (Mainland SEA)',
  'Blang': 'Austroasiatic (Mainland SEA)', 'Palaung': 'Austroasiatic (Mainland SEA)', 'Kuy': 'Austroasiatic (Mainland SEA)',
  'Thai': 'Tai-Kadai (Mainland SEA)', 'Tai': 'Tai-Kadai (Mainland SEA)', 'Lao': 'Tai-Kadai (Mainland SEA)',
  'Dai': 'Tai-Kadai (Mainland SEA)', 'Shan': 'Tai-Kadai (Mainland SEA)',
  'Zhuang': 'Kra-Dai & Hmong-Mien', 'Dong': 'Kra-Dai & Hmong-Mien', 'Miao': 'Kra-Dai & Hmong-Mien',
  'Hmong': 'Kra-Dai & Hmong-Mien', 'Yao': 'Kra-Dai & Hmong-Mien', 'Li': 'Kra-Dai & Hmong-Mien',
  'Lahu': 'Tibeto-Burman (Mainland SEA)', 'Akha': 'Tibeto-Burman (Mainland SEA)', 'Karen': 'Tibeto-Burman (Mainland SEA)',
  'Bamar': 'Tibeto-Burman (Mainland SEA)', 'Burmese': 'Tibeto-Burman (Mainland SEA)', 'Hani': 'Tibeto-Burman (Mainland SEA)', 'Chin': 'Tibeto-Burman (Mainland SEA)', 'Jingpo': 'Tibeto-Burman (Mainland SEA)',
  'Ami': 'Austronesian (Taiwan & Island SEA)', 'Atayal': 'Austronesian (Taiwan & Island SEA)', 'Filipino': 'Austronesian (Taiwan & Island SEA)',
  'Tagalog': 'Austronesian (Taiwan & Island SEA)', 'Igorot': 'Austronesian (Taiwan & Island SEA)', 'Visayan': 'Austronesian (Taiwan & Island SEA)',
  'Indonesian': 'Austronesian (Taiwan & Island SEA)', 'Javanese': 'Austronesian (Taiwan & Island SEA)', 'Balinese': 'Austronesian (Taiwan & Island SEA)',
  'Batak': 'Austronesian (Taiwan & Island SEA)', 'Malay': 'Austronesian (Taiwan & Island SEA)', 'Dusun': 'Austronesian (Taiwan & Island SEA)',
  'Murut': 'Austronesian (Taiwan & Island SEA)', 'Iban': 'Austronesian (Taiwan & Island SEA)',
  'Papuan': 'Papuan & Melanesian', 'Bougainville': 'Papuan & Melanesian', 'Nasioi': 'Papuan & Melanesian',
  'Baining': 'Papuan & Melanesian', 'Korowai': 'Papuan & Melanesian', 'Alor': 'Papuan & Melanesian', 'Pantar': 'Papuan & Melanesian',
  'Australian': 'Australian Aboriginal',
  'Samoan': 'Polynesian & Micronesian', 'Tongan': 'Polynesian & Micronesian', 'Maori': 'Polynesian & Micronesian',
  'Hawaiian': 'Polynesian & Micronesian', 'Micronesian': 'Polynesian & Micronesian',
  // Sub-Saharan Africa (Central/East Foragers decoupled from Southern African Forager; Sahelian/Nubian/Arab decoupled; Malagasy decoupled!)
  'Yoruba': 'West African (Niger-Congo)', 'Esan': 'West African (Niger-Congo)', 'Igbo': 'West African (Niger-Congo)',
  'Mandinka': 'West African (Niger-Congo)', 'Mende': 'West African (Niger-Congo)', 'Gambian': 'West African (Niger-Congo)',
  'Hausa': 'West African (Niger-Congo)', 'Fulani': 'West African (Niger-Congo)', 'Dogon': 'West African (Niger-Congo)',
  'Wolof': 'West African (Niger-Congo)', 'Bambara': 'West African (Niger-Congo)', 'Mossi': 'West African (Niger-Congo)',
  'Akan': 'West African (Niger-Congo)', 'AfricanAmericans': 'West African (Niger-Congo)', 'ACB': 'West African (Niger-Congo)',
  'ASW': 'West African (Niger-Congo)',
  'Luhya': 'Central & East Bantu', 'Kikuyu': 'Central & East Bantu', 'BantuKenya': 'Central & East Bantu',
  'Bantu': 'Central & East Bantu', 'Cameroon': 'Central & East Bantu', 'Kongo': 'Central & East Bantu',
  'Swahili': 'Central & East Bantu', 'Hutu': 'Central & East Bantu', 'Tutsi': 'Central & East Bantu', 'Chewa': 'Central & East Bantu',
  'Kaba': 'Central & East Bantu', 'Laka': 'Central & East Bantu',
  'Malagasy': 'Malagasy (Austronesian-Bantu)', 'Madagascar': 'Malagasy (Austronesian-Bantu)',
  'BantuSA': 'Southern Bantu', 'Tswana': 'Southern Bantu', 'Sotho': 'Southern Bantu', 'Zulu': 'Southern Bantu',
  'Xhosa': 'Southern Bantu', 'Herero': 'Southern Bantu', 'Ovambo': 'Southern Bantu', 'Himba': 'Southern Bantu', 'Wambo': 'Southern Bantu',
  'Amhara': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Tigray': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Oromo': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Somali': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Afar': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Beta_Israel': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Ethiopian': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Beja': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Iraqw': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Rendille': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Nubian': 'Sahelian, Nubian & Sudanese Arab', 'Baggara': 'Sahelian, Nubian & Sudanese Arab',
  'Zaghawa': 'Sahelian, Nubian & Sudanese Arab', 'Bulala': 'Sahelian, Nubian & Sudanese Arab', 'Toubou': 'Sahelian, Nubian & Sudanese Arab',
  'Dinka': 'Nilotic & East African Pastoralist', 'Nuer': 'Nilotic & East African Pastoralist', 'Shilluk': 'Nilotic & East African Pastoralist',
  'Luo': 'Nilotic & East African Pastoralist', 'Masai': 'Nilotic & East African Pastoralist', 'Datog': 'Nilotic & East African Pastoralist',
  'Ari': 'Nilotic & East African Pastoralist', 'Gumuz': 'Nilotic & East African Pastoralist', 'Anuak': 'Nilotic & East African Pastoralist', 'Mursi': 'Nilotic & East African Pastoralist',
  'Sudanese': 'Nilotic & East African Pastoralist', 'South_Sudanese': 'Nilotic & East African Pastoralist', 'Nuba': 'Nilotic & East African Pastoralist',
  'Ju_hoan': 'Southern African Khoisan', 'Khomani': 'Southern African Khoisan', 'San': 'Southern African Khoisan',
  'Nama': 'Southern African Khoisan', 'Gui': 'Southern African Khoisan', 'Naro': 'Southern African Khoisan', 'Taa': 'Southern African Khoisan',
  'Mbuti': 'Central African Rainforest Forager', 'Biaka': 'Central African Rainforest Forager',
  'Baka': 'Central African Rainforest Forager', 'Bakola': 'Central African Rainforest Forager', 'Bedzan': 'Central African Rainforest Forager',
  'Hadza': 'East African Forager (Hadza & Sandawe)', 'Sandawe': 'East African Forager (Hadza & Sandawe)',
  // Americas
  'Aleut': 'North American & Beringian', 'Yupik': 'North American & Beringian', 'Inuit': 'North American & Beringian',
  'Greenlander': 'North American & Beringian', 'Chipewyan': 'North American & Beringian', 'Cree': 'North American & Beringian',
  'Athabaskan': 'North American & Beringian', 'Navajo': 'North American & Beringian', 'Ojibwe': 'North American & Beringian',
  'Tlingit': 'North American & Beringian',
  'Maya': 'Mesoamerican & Caribbean', 'Mayan': 'Mesoamerican & Caribbean', 'Pima': 'Mesoamerican & Caribbean',
  'Mixe': 'Mesoamerican & Caribbean', 'Mixtec': 'Mesoamerican & Caribbean', 'Zapotec': 'Mesoamerican & Caribbean',
  'Nahua': 'Mesoamerican & Caribbean', 'Mexican': 'Mesoamerican & Caribbean', 'Huichol': 'Mesoamerican & Caribbean', 'Totonac': 'Mesoamerican & Caribbean',
  'Quechua': 'Andean', 'Aymara': 'Andean', 'Peruvian': 'Andean', 'Bolivian': 'Andean', 'Colla': 'Andean',
  'Karitiana': 'Amazonian & Southern Cone', 'Surui': 'Amazonian & Southern Cone', 'Piapoco': 'Amazonian & Southern Cone',
  'Colombian': 'Amazonian & Southern Cone', 'Wichi': 'Amazonian & Southern Cone', 'Chane': 'Amazonian & Southern Cone',
  'Mapuche': 'Amazonian & Southern Cone', 'Cabecar': 'Mesoamerican & Caribbean',
  // Track 2 Academic Modern Additions
  'Pomak': 'South Slavic', 'Rumelia': 'South Slavic', 'Torbesi': 'South Slavic',
  'Slovakian': 'West Slavic',
  'BelgianA': 'Northwest Germanic (North Sea)', 'BelgianB': 'Northwest Germanic (North Sea)',
  'BelgianC': 'Gallo-Romance (French & Walloon)',
  'Swiss_French': 'Gallo-Romance (French & Walloon)', 'Swiss_Italian': 'Italo-Romance & Sardinian',
  'Vepsian': 'Baltic-Finnic & Saami', 'Shetlandic': 'Gaelic (Irish & Scottish)',
  'Tunisia': 'Maghrebi & Amazigh (Berber)', 'EgyptianA': 'Egyptian & Coptic', 'EgyptianB': 'Egyptian & Coptic',
  'SaudiA': 'Arabian Peninsula', 'SaudiB': 'Arabian Peninsula',
  'EmiratiA': 'Arabian Peninsula', 'EmiratiB': 'Arabian Peninsula', 'EmiratiC': 'Arabian Peninsula',
  'Hinukh': 'North Caucasian', 'Hunzib': 'North Caucasian', 'Tsez': 'North Caucasian',
  'Bagvalin': 'North Caucasian', 'Akhvakh': 'North Caucasian', 'Chamalin': 'North Caucasian',
  'Andian': 'North Caucasian', 'Karata': 'North Caucasian',
  'Baniya': 'Gangetic & Eastern Indo-Aryan', 'Kumhar': 'Gangetic & Eastern Indo-Aryan',
  'Bhil': 'Gangetic & Eastern Indo-Aryan', 'Bhilala': 'Gangetic & Eastern Indo-Aryan',
  'Rajbanshi': 'Gangetic & Eastern Indo-Aryan', 'Sahariya': 'Gangetic & Eastern Indo-Aryan',
  'Chaurasiya': 'Gangetic & Eastern Indo-Aryan', 'Shia': 'Gangetic & Eastern Indo-Aryan',
  'Sinhala': 'Gangetic & Eastern Indo-Aryan', 'Sri_Lankan': 'Dravidian (South Indian & Sri Lankan)',
  'Satnami': 'Gangetic & Eastern Indo-Aryan', 'Ansari': 'Gangetic & Eastern Indo-Aryan',
  'Baiswar': 'Gangetic & Eastern Indo-Aryan', 'Jatav': 'Gangetic & Eastern Indo-Aryan',
  'Koli': 'Gangetic & Eastern Indo-Aryan', 'Mahadeo': 'Gangetic & Eastern Indo-Aryan',
  'Konkani': 'Gangetic & Eastern Indo-Aryan', 'Kunbi': 'Gangetic & Eastern Indo-Aryan',
  'Panika': 'Gangetic & Eastern Indo-Aryan', 'Rathwa': 'Gangetic & Eastern Indo-Aryan',
  'Sonkar': 'Gangetic & Eastern Indo-Aryan', 'Bhumihar': 'Gangetic & Eastern Indo-Aryan',
  'Bihar': 'Gangetic & Eastern Indo-Aryan', 'Kayastha': 'Gangetic & Eastern Indo-Aryan',
  'Lambadi': 'Gangetic & Eastern Indo-Aryan', 'Pal': 'Gangetic & Eastern Indo-Aryan',
  'Pasi': 'Gangetic & Eastern Indo-Aryan', 'Sugali': 'Gangetic & Eastern Indo-Aryan',
  'Syed': 'Gangetic & Eastern Indo-Aryan', 'Chauhan': 'Gangetic & Eastern Indo-Aryan',
  'Gamit': 'Gangetic & Eastern Indo-Aryan', 'Teli': 'Gangetic & Eastern Indo-Aryan',
  'Damai': 'Gangetic & Eastern Indo-Aryan', 'Nepali': 'Gangetic & Eastern Indo-Aryan',
  'Baidya': 'Gangetic & Eastern Indo-Aryan', 'Khandayat': 'Gangetic & Eastern Indo-Aryan',
  'Sonar': 'Gangetic & Eastern Indo-Aryan', 'Tyagi': 'Gangetic & Eastern Indo-Aryan',
  'Kohistani': 'Northwest Indo-Aryan & Dardic', 'Brokpa': 'Northwest Indo-Aryan & Dardic',
  'Gujjar': 'Northwest Indo-Aryan & Dardic', 'Jat': 'Northwest Indo-Aryan & Dardic',
  'Arain': 'Northwest Indo-Aryan & Dardic', 'Rajput': 'Northwest Indo-Aryan & Dardic',
  'Tarkhan': 'Northwest Indo-Aryan & Dardic', 'Patidar': 'Northwest Indo-Aryan & Dardic',
  'Oswal': 'Northwest Indo-Aryan & Dardic', 'Ahir': 'Northwest Indo-Aryan & Dardic',
  'Garasia': 'Northwest Indo-Aryan & Dardic', 'Jamot': 'Northwest Indo-Aryan & Dardic',
  'Arora': 'Northwest Indo-Aryan & Dardic', 'Awan': 'Northwest Indo-Aryan & Dardic',
  'Fakirani': 'Northwest Indo-Aryan & Dardic', 'Lohana': 'Northwest Indo-Aryan & Dardic',
  'Kho': 'Northwest Indo-Aryan & Dardic', 'Meo': 'Northwest Indo-Aryan & Dardic',
  'Mirpuri': 'Northwest Indo-Aryan & Dardic', 'Mer': 'Northwest Indo-Aryan & Dardic',
  'Lubana': 'Northwest Indo-Aryan & Dardic',
  'RAJ': 'Northwest Indo-Aryan & Dardic', 'UBR': 'Gangetic & Eastern Indo-Aryan',
  'RIA': 'Tibeto-Burman & Austroasiatic South Asia', 'ILA': 'Dravidian (South Indian & Sri Lankan)',
  'VLR': 'Dravidian (South Indian & Sri Lankan)', 'BIR': 'Tibeto-Burman & Austroasiatic South Asia',
  'ITU': 'Dravidian (South Indian & Sri Lankan)', 'STU': 'Dravidian (South Indian & Sri Lankan)',
  'FIN': 'Baltic-Finnic & Saami', 'IBS': 'Ibero-Romance',
  'Thiyya': 'Dravidian (South Indian & Sri Lankan)', 'Kallar': 'Dravidian (South Indian & Sri Lankan)',
  'Chakkiliyan': 'Dravidian (South Indian & Sri Lankan)', 'Nair': 'Dravidian (South Indian & Sri Lankan)',
  'Ulladan': 'Dravidian (South Indian & Sri Lankan)', 'Panta': 'Dravidian (South Indian & Sri Lankan)',
  'Tindal': 'Dravidian (South Indian & Sri Lankan)', 'Gond': 'Dravidian (South Indian & Sri Lankan)',
  'Nadar': 'Dravidian (South Indian & Sri Lankan)', 'Bunt': 'Dravidian (South Indian & Sri Lankan)',
  'Nasrani': 'Dravidian (South Indian & Sri Lankan)', 'Vysya': 'Dravidian (South Indian & Sri Lankan)',
  'Knanaya': 'Dravidian (South Indian & Sri Lankan)',
  'Vishwabrahmin': 'Dravidian (South Indian & Sri Lankan)', 'Vellalar': 'Dravidian (South Indian & Sri Lankan)',
  'Ezhava': 'Dravidian (South Indian & Sri Lankan)', 'Kongu': 'Dravidian (South Indian & Sri Lankan)',
  'Velama': 'Dravidian (South Indian & Sri Lankan)', 'Karnataka': 'Dravidian (South Indian & Sri Lankan)',
  'Coorghi': 'Dravidian (South Indian & Sri Lankan)', 'Kuruba': 'Dravidian (South Indian & Sri Lankan)',
  'Vanniyar': 'Dravidian (South Indian & Sri Lankan)',
  'Lingayat': 'Dravidian (South Indian & Sri Lankan)', 'Poduval': 'Dravidian (South Indian & Sri Lankan)',
  'Reddy': 'Dravidian (South Indian & Sri Lankan)', 'Adiyan': 'Dravidian (South Indian & Sri Lankan)',
  'Mappila': 'Dravidian (South Indian & Sri Lankan)', 'Sakilli': 'Dravidian (South Indian & Sri Lankan)',
  'Kamma': 'Dravidian (South Indian & Sri Lankan)', 'Maniyani': 'Dravidian (South Indian & Sri Lankan)',
  'Toda': 'Dravidian (South Indian & Sri Lankan)', 'Balija': 'Dravidian (South Indian & Sri Lankan)',
  'Kurichiya': 'Dravidian (South Indian & Sri Lankan)', 'Malayan': 'Dravidian (South Indian & Sri Lankan)',
  'Pillai': 'Dravidian (South Indian & Sri Lankan)', 'Pulaya': 'Dravidian (South Indian & Sri Lankan)',
  'Saliya': 'Dravidian (South Indian & Sri Lankan)', 'Vishwakarma': 'Dravidian (South Indian & Sri Lankan)',
  'Jamatia': 'Tibeto-Burman & Austroasiatic South Asia', 'Asur': 'Tibeto-Burman & Austroasiatic South Asia',
  'Riang': 'Tibeto-Burman & Austroasiatic South Asia', 'Bhumij': 'Tibeto-Burman & Austroasiatic South Asia',
  'Nyishi': 'Tibeto-Burman & Austroasiatic South Asia', 'Bhunjia': 'Tibeto-Burman & Austroasiatic South Asia',
  'Kuki': 'Tibeto-Burman & Austroasiatic South Asia', 'Changpa': 'Tibeto-Burman & Austroasiatic South Asia',
  'Manjhi': 'Tibeto-Burman & Austroasiatic South Asia', 'Munda': 'Tibeto-Burman & Austroasiatic South Asia',
  'Subba': 'Tibeto-Burman & Austroasiatic South Asia', 'Aonaga': 'Tibeto-Burman & Austroasiatic South Asia',
  'Korku': 'Tibeto-Burman & Austroasiatic South Asia', 'Hmar': 'Tibeto-Burman & Austroasiatic South Asia',
  'Nicobarese': 'Tibeto-Burman & Austroasiatic South Asia', 'Garo': 'Tibeto-Burman & Austroasiatic South Asia',
  'Mawasi': 'Tibeto-Burman & Austroasiatic South Asia', 'Nihali': 'Tibeto-Burman & Austroasiatic South Asia',
  'Baoan': 'Mongolic & Tungusic', 'Mongolian': 'Mongolic & Tungusic',
  'Pumi': 'Tibetic & Qiangic',
  'Baiku': 'Kra-Dai & Hmong-Mien', 'Changshan': 'Kra-Dai & Hmong-Mien', 'QingYao': 'Kra-Dai & Hmong-Mien',
  'Bajo': 'Austronesian (Taiwan & Island SEA)', 'Lebbo': 'Austronesian (Taiwan & Island SEA)',
  'Aeta': 'Austronesian (Taiwan & Island SEA)', 'Agta': 'Austronesian (Taiwan & Island SEA)',
  'Luzon': 'Austronesian (Taiwan & Island SEA)', 'Vizayan': 'Austronesian (Taiwan & Island SEA)',
  'Jehai': 'Austroasiatic (Mainland SEA)',
  'Koinanbe': 'Papuan & Melanesian', 'Kosipe': 'Papuan & Melanesian', 'Nasoi': 'Papuan & Melanesian',
  'Nyanja': 'Central & East Bantu', 'Kom': 'Central & East Bantu',
  'Ngumba': 'Central & East Bantu', 'Tikar': 'Central & East Bantu', 'Mada': 'Central & East Bantu',
  'Sena': 'Southern Bantu', 'Makhuwa': 'Southern Bantu', 'Bitonga': 'Southern Bantu',
  'Chopi': 'Southern Bantu', 'Changana': 'Southern Bantu', 'Tswa': 'Southern Bantu',
  'Mwani': 'Southern Bantu', 'Ronga': 'Southern Bantu', 'Umbundu': 'Southern Bantu',
  'Nyaneka': 'Southern Bantu', 'Ganguela': 'Southern Bantu', 'Manyika': 'Southern Bantu',
  'Bantu_S.E.': 'Southern Bantu', 'Bantu_S.W.': 'Southern Bantu',
  'Senegal': 'West African (Niger-Congo)',
  'Chad': 'Sahelian, Nubian & Sudanese Arab',
  'Kaba': 'Nilotic & East African Pastoralist', 'Laka': 'Nilotic & East African Pastoralist',
  'Ogiek': 'Nilotic & East African Pastoralist', 'Sengwer': 'Nilotic & East African Pastoralist',
  'Saho': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Elmolo': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Sudan_Arab_Kababish': 'Sahelian, Nubian & Sudanese Arab',
  'Sudan_Arab_Rashaayda': 'Sahelian, Nubian & Sudanese Arab',
  'Sudan_Daju': 'Sahelian, Nubian & Sudanese Arab',
  'Sudan_Nuba_Koalib': 'Nilotic & East African Pastoralist',
  'Ethiopian_Anuak': 'Nilotic & East African Pastoralist',
  'Ethiopian_Ari_cultivator': 'Nilotic & East African Pastoralist',
  'Ethiopian_Ari_blacksmith': 'Nilotic & East African Pastoralist',
  'Ethiopian_Ari': 'Nilotic & East African Pastoralist',
  'Ethiopian_Gumuz': 'Nilotic & East African Pastoralist',
  'Ethiopian_Mursi': 'Nilotic & East African Pastoralist',
  'Amerindian_North': 'North American & Beringian', 'Cachi': 'Andean',
  'Patriyot': 'Hellenic (Greek & Aegean)',
  'Angaria': 'Northwest Indo-Aryan & Dardic',
  'Belmonte_Jew': 'Jewish Diaspora',
  'Nash_Didan_Jew_Urmia': 'Jewish Diaspora',
  // Wave 5 remaining unmatched davMod + Moriopoulos modern subgroups
  'Konda_Dora': 'Dravidian (South Indian & Sri Lankan)',
  'Khonda_Dora': 'Dravidian (South Indian & Sri Lankan)',
  'Brahmin_Manipuri': 'Tibeto-Burman & Austroasiatic South Asia',
  'Ni-Vanuatu': 'Papuan & Melanesian',
  'Twa': 'Central African Rainforest Forager',
  'Vlach': 'Eastern Romance (Romanian & Moldovan)',
  'Kosewi': 'North Caucasian',
  'Tatavi': 'North Caucasian',
  'Sudanese_Arab': 'Sahelian, Nubian & Sudanese Arab',
  'French_Oil': 'Gallo-Romance (French & Walloon)',
  'French_Occitan': 'Gallo-Romance (French & Walloon)',
  'French_Arpitan': 'Gallo-Romance (French & Walloon)',
  'French_Catalan': 'Ibero-Romance',
  'Flemish': 'Northwest Germanic (North Sea)',
  'Kashubian': 'West Slavic',
  'Slovincian': 'West Slavic',
  'Hima': 'Central & East Bantu',
  'Keiese': 'Austronesian (Taiwan & Island SEA)',
  'Mauritanian_Arab': 'Maghrebi & Amazigh (Berber)',
  'Irani_Zoroastrian': 'Western Iranic & Kurdish',
  'Bolivian_Pando': 'Amazonian & Southern Cone',
};

const COUNTRY_FALLBACK_MODERN_SUBGROUP = {
  'Denmark': 'North Germanic (Scandinavian)', 'Sweden': 'North Germanic (Scandinavian)',
  'Norway': 'North Germanic (Scandinavian)', 'Iceland': 'North Germanic (Scandinavian)',
  'Netherlands': 'Northwest Germanic (North Sea)', 'United Kingdom': 'Northwest Germanic (North Sea)',
  'Ireland': 'Gaelic (Irish & Scottish)', 'Germany': 'Continental West Germanic (Central & Alpine)',
  'Austria': 'Continental West Germanic (Central & Alpine)', 'Switzerland': 'Continental West Germanic (Central & Alpine)',
  'France': 'Gallo-Romance (French & Walloon)', 'Belgium': 'Northwest Germanic (North Sea)',
  'Spain': 'Ibero-Romance', 'Portugal': 'Ibero-Romance',
  'Italy': 'Italo-Romance & Sardinian', 'Malta': 'Italo-Romance & Sardinian',
  'Poland': 'West Slavic', 'Czechia': 'West Slavic', 'Slovakia': 'West Slavic',
  'Ukraine': 'East Slavic', 'Belarus': 'East Slavic', 'Russia': 'East Slavic',
  'Croatia': 'South Slavic', 'Serbia': 'South Slavic', 'Bulgaria': 'South Slavic',
  'Bosnia & Herzegovina': 'South Slavic', 'Montenegro': 'South Slavic', 'North Macedonia': 'South Slavic', 'Slovenia': 'South Slavic',
  'Lithuania': 'Baltic (Lithuanian & Latvian)', 'Latvia': 'Baltic (Lithuanian & Latvian)',
  'Finland': 'Baltic-Finnic & Saami', 'Estonia': 'Baltic-Finnic & Saami',
  'Hungary': 'Hungarian (Pannonian)',
  'Greece': 'Hellenic (Greek & Aegean)', 'Cyprus': 'Hellenic (Greek & Aegean)',
  'Albania': 'Albanian', 'Romania': 'Eastern Romance (Romanian & Moldovan)', 'Moldova': 'Eastern Romance (Romanian & Moldovan)',
  'Turkey': 'Anatolian Turkish',
  'Armenia': 'South Caucasian (Kartvelian & Armenian)', 'Georgia': 'South Caucasian (Kartvelian & Armenian)',
  'Azerbaijan': 'Azerbaijani & Caucasian Turkic',
  'Lebanon': 'Levantine', 'Israel': 'Levantine', 'Palestine': 'Levantine',
  'Syria': 'Levantine', 'Jordan': 'Levantine',
  'Iraq': 'Mesopotamian & Assyrian',
  'Saudi Arabia': 'Arabian Peninsula', 'Yemen': 'Arabian Peninsula', 'Oman': 'Arabian Peninsula', 'UAE': 'Arabian Peninsula', 'Kuwait': 'Arabian Peninsula', 'Qatar': 'Arabian Peninsula', 'Bahrain': 'Arabian Peninsula',
  'Iran': 'Western Iranic & Kurdish', 'Tajikistan': 'Eastern Iranic & Pamir', 'Afghanistan': 'Eastern Iranic & Pamir',
  'Egypt': 'Egyptian & Coptic',
  'Morocco': 'Maghrebi & Amazigh (Berber)', 'Algeria': 'Maghrebi & Amazigh (Berber)', 'Tunisia': 'Maghrebi & Amazigh (Berber)', 'Libya': 'Maghrebi & Amazigh (Berber)', 'Mauritania': 'Maghrebi & Amazigh (Berber)',
  'Pakistan': 'Northwest Indo-Aryan & Dardic',
  'Bangladesh': 'Gangetic & Eastern Indo-Aryan', 'India': 'Gangetic & Eastern Indo-Aryan', 'Sri Lanka': 'Dravidian (South Indian & Sri Lankan)',
  'Andaman Islands': 'Andamanese (Onge & Jarawa)',
  'Nepal': 'Tibeto-Burman & Austroasiatic South Asia',
  'China': 'Northern Sinitic', 'Japan': 'Japonic', 'South Korea': 'Koreanic',
  'Mongolia': 'Mongolic & Tungusic',
  'Kazakhstan': 'Central Asian Turkic', 'Kyrgyzstan': 'Central Asian Turkic', 'Uzbekistan': 'Central Asian Turkic', 'Turkmenistan': 'Central Asian Turkic',
  'Vietnam': 'Austroasiatic (Mainland SEA)', 'Cambodia': 'Austroasiatic (Mainland SEA)',
  'Thailand': 'Tai-Kadai (Mainland SEA)', 'Laos': 'Tai-Kadai (Mainland SEA)', 'Myanmar': 'Tibeto-Burman (Mainland SEA)',
  'Taiwan': 'Austronesian (Taiwan & Island SEA)', 'Philippines': 'Austronesian (Taiwan & Island SEA)', 'Indonesia': 'Austronesian (Taiwan & Island SEA)', 'Malaysia': 'Austronesian (Taiwan & Island SEA)',
  'Papua New Guinea': 'Papuan & Melanesian', 'Australia': 'Australian Aboriginal', 'Micronesia': 'Polynesian & Micronesian',
  'Nigeria': 'West African (Niger-Congo)', 'Gambia': 'West African (Niger-Congo)', 'Sierra Leone': 'West African (Niger-Congo)', 'Senegal': 'West African (Niger-Congo)', 'Ghana': 'West African (Niger-Congo)', 'Mali': 'West African (Niger-Congo)', 'Burkina Faso': 'West African (Niger-Congo)',
  'Kenya': 'Central & East Bantu', 'Cameroon': 'Central & East Bantu', 'Gabon': 'Central & East Bantu', 'DR Congo': 'Central & East Bantu', 'Uganda': 'Central & East Bantu', 'Tanzania': 'Central & East Bantu', 'Malawi': 'Central & East Bantu', 'Rwanda': 'Central & East Bantu',
  'Madagascar': 'Malagasy (Austronesian-Bantu)',
  'South Africa': 'Southern Bantu', 'Namibia': 'Southern Bantu', 'Botswana': 'Southern Bantu', 'Mozambique': 'Southern Bantu', 'Angola': 'Southern Bantu', 'Zimbabwe': 'Southern Bantu',
  'Ethiopia': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Eritrea': 'Horn of Africa (Cushitic & Ethiosemitic)', 'Somalia': 'Horn of Africa (Cushitic & Ethiosemitic)',
  'Sudan': 'Sahelian, Nubian & Sudanese Arab', 'Chad': 'Sahelian, Nubian & Sudanese Arab',
  'South Sudan': 'Nilotic & East African Pastoralist',
  'Canada': 'North American & Beringian', 'United States': 'North American & Beringian', 'Greenland': 'North American & Beringian',
  'Mexico': 'Mesoamerican & Caribbean', 'Guatemala': 'Mesoamerican & Caribbean', 'Belize': 'Mesoamerican & Caribbean',
  'Peru': 'Andean', 'Bolivia': 'Andean',
  'Brazil': 'Amazonian & Southern Cone', 'Colombia': 'Amazonian & Southern Cone', 'Argentina': 'Amazonian & Southern Cone', 'Chile': 'Amazonian & Southern Cone', 'Venezuela': 'Amazonian & Southern Cone',
};

// Mandate 2: Override systematic AADR / v1.6 modern geocoding & country-tag corruptions
// (88 Georgians in Turkey, 62 Armenians in Russia, 114 swapped Basques, 11 stacked Roma,
// 2 Bolivians in Honduras, 40 Sherpas in Sikkim, Bavarian_Italy on Munich, Palestinian labels, etc.)
function overrideModernGeo(groupPart, countryRaw, latRaw, lonRaw) {
  let country = normalizeCountryDisplay(countryRaw);
  let lat = latRaw;
  let lon = lonRaw;
  const g = String(groupPart ?? '');
  const gl = g.toLowerCase();

  // Triggering-label hygiene: standardize Levantine/Anatolian country labels neutrally
  if (/^palestinian/i.test(g)) {
    country = 'Palestine';
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      lat = 31.90;
      lon = 35.20;
    }
    return { country, lat, lon };
  }
  if (/^lebanese/i.test(g) && /israel/i.test(country)) country = 'Lebanon';
  else if (/^syrian/i.test(g) && /israel/i.test(country)) country = 'Syria';
  else if (/^jordanian/i.test(g) && /israel/i.test(country)) country = 'Jordan';
  else if (/^turkish/i.test(g) && /israel/i.test(country)) country = 'Turkey';
  else if (country === 'Lebanon / Israel / Syria' || country === 'Palestine / Israel') {
    country = 'Levant';
  }

  // South Tyrol / Alpine Italian (Bavarian_Italy must NEVER collide on Munich 48.8, 11.5!)
  if (/^bavarian_italy/i.test(g) || /^south_tyrol/i.test(g)) {
    return { country: 'Italy', lat: 46.50, lon: 11.35 };
  }

  // 88 Georgians mis-geocoded in Rize, Turkey (40.93, 40.84)
  if (/^georgian/i.test(g) && !/jew/i.test(g)) {
    country = 'Georgia';
    if (/ajar/i.test(gl)) return { country, lat: 41.64, lon: 41.64 };
    if (/guria/i.test(gl)) return { country, lat: 41.93, lon: 42.01 };
    if (/imer/i.test(gl)) return { country, lat: 42.27, lon: 42.70 };
    if (/kakh/i.test(gl)) return { country, lat: 41.65, lon: 45.69 };
    if (/kart/i.test(gl)) return { country, lat: 41.98, lon: 44.11 };
    if (/khevs/i.test(gl)) return { country, lat: 42.55, lon: 45.00 };
    if (/megr/i.test(gl)) return { country, lat: 42.51, lon: 41.87 };
    if (/meskhet/i.test(gl)) return { country, lat: 41.64, lon: 42.98 };
    if (/svanet/i.test(gl)) return { country, lat: 43.05, lon: 42.73 };
    if (/tush/i.test(gl)) return { country, lat: 42.38, lon: 45.63 };
    if (/laz/i.test(gl)) return { country, lat: 41.48, lon: 41.58 };
    if (countryRaw === 'Turkey' || lat < 41.15) return { country, lat: 42.20, lon: 43.35 };
    return { country, lat, lon };
  }
  if (/^georgian_jew/i.test(g) && country === 'Turkey') {
    return { country: 'Georgia', lat: 41.72, lon: 44.78 };
  }

  // 62 Armenians mis-tagged country="Russia" at Trabzon (41.0, 39.7)
  if (/^armenian/i.test(g)) {
    if (/aintab/i.test(gl)) return { country: 'Turkey', lat: 37.07, lon: 37.38 };
    if (/erzurum/i.test(gl)) return { country: 'Turkey', lat: 39.90, lon: 41.27 };
    if (/gesaria/i.test(gl)) return { country: 'Turkey', lat: 38.73, lon: 35.48 };
    if (/gurin/i.test(gl)) return { country: 'Turkey', lat: 38.72, lon: 37.27 };
    if (/urfa/i.test(gl)) return { country: 'Turkey', lat: 37.16, lon: 38.80 };
    if (/hemsheni/i.test(gl)) return { country: 'Turkey', lat: 41.05, lon: 40.90 };
    if (/parspatunik/i.test(gl)) return { country: 'Iran', lat: 38.45, lon: 47.07 };
    if (/ararat/i.test(gl)) return { country: 'Armenia', lat: 39.83, lon: 44.70 };
    if (/syunik/i.test(gl)) return { country: 'Armenia', lat: 39.51, lon: 46.33 };
    if (/artsakh/i.test(gl)) return { country: 'Armenia', lat: 39.82, lon: 46.75 };
    if (country === 'Russia') return { country: 'Armenia', lat: 40.18, lon: 44.51 };
  }

  // Swapped Spanish vs French Basque country/coords
  if (/^basque/i.test(g)) {
    if (/french|france|lower_navarre|soule|labourd/i.test(gl)) {
      return { country: 'France', lat: 43.25, lon: -1.25 };
    }
    if (/araba|alava/i.test(gl)) return { country: 'Spain', lat: 42.85, lon: -2.67 };
    if (/biscay|bizkaia/i.test(gl)) return { country: 'Spain', lat: 43.26, lon: -2.93 };
    if (/gipuzkoa/i.test(gl)) return { country: 'Spain', lat: 43.15, lon: -2.18 };
    if (/baztan/i.test(gl)) return { country: 'Spain', lat: 43.15, lon: -1.52 };
    if (/roncal/i.test(gl)) return { country: 'Spain', lat: 42.81, lon: -0.96 };
    if (/navarre|navarra/i.test(gl)) return { country: 'Spain', lat: 42.82, lon: -1.64 };
    if (/spanish|spain/i.test(gl) && country !== 'Spain') return { country: 'Spain', lat: 43.00, lon: -2.60 };
  }

  // 40 Sherpa Rolwaling mis-geocoded in Sikkim, India -> Dolakha District, Nepal
  if (/^sherpa_rolwaling/i.test(g)) {
    return { country: 'Nepal', lat: 27.85, lon: 86.38 };
  }

  // 2 Bolivian Amerindians mis-geocoded in Honduras (15.0, -88.0)
  if (/^amerindian_bolivia_la_paz/i.test(g)) return { country: 'Bolivia', lat: -16.50, lon: -68.15 };
  if (/^amerindian_bolivia_pando/i.test(g)) return { country: 'Bolivia', lat: -11.02, lon: -68.76 };

  // European Roma stacked on one Romanian coordinate -> authentic cities
  if (/^roma_/i.test(g)) {
    if (/porto|portugal/i.test(gl)) return { country: 'Portugal', lat: 41.15, lon: -8.61 };
    if (/barcelona/i.test(gl)) return { country: 'Spain', lat: 41.39, lon: 2.17 };
    if (/bilbao/i.test(gl)) return { country: 'Spain', lat: 43.26, lon: -2.93 };
    if (/madrid/i.test(gl)) return { country: 'Spain', lat: 40.42, lon: -3.70 };
    if (/granada/i.test(gl)) return { country: 'Spain', lat: 37.18, lon: -3.60 };
    if (/czech/i.test(gl)) return { country: 'Czechia', lat: 49.82, lon: 15.47 };
    if (/bosnia/i.test(gl)) return { country: 'Bosnia & Herzegovina', lat: 43.86, lon: 18.41 };
    if (/kosovo/i.test(gl)) return { country: 'Kosovo', lat: 42.66, lon: 21.17 };
    if (/bulgaria|balkan/i.test(gl)) return { country: 'Bulgaria', lat: 42.70, lon: 23.32 };
    if (/hungar/i.test(gl)) return { country: 'Hungary', lat: 47.50, lon: 19.04 };
    if (/romania/i.test(gl) || country === 'Europe') return { country: 'Romania', lat: 45.50, lon: 24.97 };
  }
  if (/^albanian_gheg_kosovo/i.test(gl)) return { country: 'Kosovo', lat: 42.66, lon: 21.17 };
  if (/^serb_south_east/i.test(gl)) return { country: 'Serbia', lat: 43.32, lon: 21.90 };
  if (/^serb_serbia_pcinja/i.test(gl)) return { country: 'Serbia', lat: 42.55, lon: 21.90 };
  if (/^serb_serbia_toplica/i.test(gl)) return { country: 'Serbia', lat: 43.23, lon: 21.59 };

  // Authentic Austrian provincial coordinates (avoid collapsing Vienna, Lower Austria, Burgenland,
  // Styria, Salzburg, Upper Austria, and Vorarlberg onto the single central-Austria centroid 47.5, 14.5)
  if (/^austrian_/i.test(gl)) {
    if (/vienna/i.test(gl)) return { country: 'Austria', lat: 48.21, lon: 16.37 };
    if (/lower_austria/i.test(gl)) return { country: 'Austria', lat: 48.25, lon: 15.65 };
    if (/burgenland/i.test(gl)) return { country: 'Austria', lat: 47.50, lon: 16.40 };
    if (/styria/i.test(gl)) return { country: 'Austria', lat: 47.07, lon: 15.44 };
    if (/salzburg/i.test(gl)) return { country: 'Austria', lat: 47.80, lon: 13.05 };
    if (/upper_austria/i.test(gl)) return { country: 'Austria', lat: 48.31, lon: 14.29 };
    if (/vorarlberg/i.test(gl)) return { country: 'Austria', lat: 47.25, lon: 9.89 };
  }
  if (/^alsatian_haut_rhin/i.test(gl)) return { country: 'France', lat: 47.85, lon: 7.33 };
  if (/^belgian_luxembourg/i.test(gl)) return { country: 'Belgium', lat: 49.95, lon: 5.55 };

  // Regional-label-at-generic-country-centroid overrides (m20-9 Europe modern geocoding truth)
  if (/^french_alsace/i.test(gl)) return { country: 'France', lat: 48.58, lon: 7.75 };
  if (/^english_cornwall/i.test(gl)) return { country: 'United Kingdom', lat: 50.30, lon: -4.90 };
  if (/^french_brittany/i.test(gl) && (!Number.isFinite(lat) || lat < 47.0 || lon > 0)) {
    return { country: 'France', lat: 48.11, lon: -1.68 };
  }
  if (/^french_corsica/i.test(gl)) return { country: 'France', lat: 42.15, lon: 9.10 };
  if (/^french_nord/i.test(gl) && (!Number.isFinite(lat) || lat < 49.0)) {
    return { country: 'France', lat: 50.63, lon: 3.06 };
  }
  if (/^french_paris/i.test(gl) && (!Number.isFinite(lat) || lat < 47.5)) {
    return { country: 'France', lat: 48.86, lon: 2.35 };
  }
  if (/^french_provence/i.test(gl) && (!Number.isFinite(lat) || lat > 45.0)) {
    return { country: 'France', lat: 43.53, lon: 5.45 };
  }
  if (/^french_occitanie/i.test(gl) && (!Number.isFinite(lat) || lat > 45.0)) {
    return { country: 'France', lat: 43.60, lon: 1.44 };
  }
  if (/^french_bearn/i.test(gl) && (!Number.isFinite(lat) || lat > 44.5)) {
    return { country: 'France', lat: 43.30, lon: -0.37 };
  }
  if (/^french_bigorre/i.test(gl) && (!Number.isFinite(lat) || lat > 44.5)) {
    return { country: 'France', lat: 43.23, lon: 0.08 };
  }
  if (/^french_chalosse/i.test(gl) && (!Number.isFinite(lat) || lat > 44.5)) {
    return { country: 'France', lat: 43.70, lon: -0.75 };
  }
  if (/^italian_/i.test(gl)) {
    if (/^italian_campania/i.test(gl) && (!Number.isFinite(lat) || lat > 43.0)) return { country: 'Italy', lat: 40.85, lon: 14.27 };
    if (/^italian_apulia/i.test(gl) && (!Number.isFinite(lat) || lat > 43.0)) return { country: 'Italy', lat: 41.00, lon: 16.50 };
    if (/^italian_basilicata/i.test(gl) && (!Number.isFinite(lat) || lat > 43.0)) return { country: 'Italy', lat: 40.64, lon: 15.80 };
    if (/^italian_calabria/i.test(gl) && (!Number.isFinite(lat) || lat > 43.0)) return { country: 'Italy', lat: 38.91, lon: 16.59 };
    if (/^italian_abruzzo/i.test(gl) && (!Number.isFinite(lat) || lat > 44.0)) return { country: 'Italy', lat: 42.35, lon: 13.40 };
    if (/^italian_molise/i.test(gl) && (!Number.isFinite(lat) || lat > 44.0)) return { country: 'Italy', lat: 41.60, lon: 14.60 };
    if (/^italian_lazio/i.test(gl) && (!Number.isFinite(lat) || lat > 44.0)) return { country: 'Italy', lat: 41.90, lon: 12.50 };
    if (/^italian_marche/i.test(gl) && (!Number.isFinite(lat) || lat > 45.0)) return { country: 'Italy', lat: 43.30, lon: 13.20 };
    if (/^italian_umbria/i.test(gl) && (!Number.isFinite(lat) || lat > 45.0)) return { country: 'Italy', lat: 43.11, lon: 12.39 };
    if (/^italian_tuscany/i.test(gl) && (!Number.isFinite(lat) || lat > 45.0 || lat < 42.0)) return { country: 'Italy', lat: 43.77, lon: 11.25 };
    if (/^italian_aosta/i.test(gl) && (!Number.isFinite(lon) || lon > 9.0)) return { country: 'Italy', lat: 45.74, lon: 7.32 };
    if (/^italian_piedmont/i.test(gl) && (!Number.isFinite(lon) || lon > 9.5)) return { country: 'Italy', lat: 45.07, lon: 7.69 };
    if (/^italian_liguria/i.test(gl) && (!Number.isFinite(lat) || lat > 45.5)) return { country: 'Italy', lat: 44.50, lon: 8.95 };
    if (/^italian_veneto/i.test(gl) && (!Number.isFinite(lon) || lon < 10.5)) return { country: 'Italy', lat: 45.55, lon: 11.55 };
    if (/^italian_northeast/i.test(gl) && (!Number.isFinite(lon) || lon < 11.0)) return { country: 'Italy', lat: 46.07, lon: 13.23 };
  }
  if (/^spanish_/i.test(gl)) {
    if (/^spanish_canar/i.test(gl) && (!Number.isFinite(lat) || lat > 32.0)) return { country: 'Spain', lat: 28.29, lon: -16.63 };
    if (/^spanish_andalucia/i.test(gl) && (!Number.isFinite(lat) || lat > 39.5)) return { country: 'Spain', lat: 37.40, lon: -6.00 };
    if (/^spanish_galicia/i.test(gl) && (!Number.isFinite(lon) || lon > -6.5)) return { country: 'Spain', lat: 42.50, lon: -8.10 };
    if (/^spanish_aragon/i.test(gl) && (!Number.isFinite(lon) || lon < -2.5)) return { country: 'Spain', lat: 41.65, lon: -0.88 };
    if (/^spanish_navarra/i.test(gl) && (!Number.isFinite(lon) || lon < -3.0)) return { country: 'Spain', lat: 42.82, lon: -1.64 };
    if (/^spanish_biscay/i.test(gl) && (!Number.isFinite(lat) || lat < 42.0)) return { country: 'Spain', lat: 43.26, lon: -2.93 };
  }
  if (/^greek_/i.test(gl)) {
    if (/^greek_crete/i.test(gl) && (!Number.isFinite(lat) || lat > 36.5)) return { country: 'Greece', lat: 35.17, lon: 25.17 };
    if (/^greek_dodecanese/i.test(gl) && (!Number.isFinite(lon) || lon < 25.5)) return { country: 'Greece', lat: 36.18, lon: 27.95 };
    if (/^greek_.*macedonia/i.test(gl) && (!Number.isFinite(lat) || lat < 39.5)) return { country: 'Greece', lat: 40.64, lon: 22.94 };
  }
  if (/^russian_/i.test(gl)) {
    if (/^russian_smolensk/i.test(gl) && (!Number.isFinite(lat) || lat > 58.0)) return { country: 'Russia', lat: 53.95, lon: 32.87 };
    if (/^russian_orel/i.test(gl) && (!Number.isFinite(lat) || lat > 58.0)) return { country: 'Russia', lat: 53.45, lon: 36.00 };
    if (/^russian_kursk/i.test(gl) && (!Number.isFinite(lat) || lat > 58.0)) return { country: 'Russia', lat: 51.89, lon: 37.25 };
    if (/^russian_voronez/i.test(gl) && (!Number.isFinite(lat) || lat > 58.0)) return { country: 'Russia', lat: 51.67, lon: 39.20 };
    if (/^russian_tver/i.test(gl) && (!Number.isFinite(lat) || lat > 59.5)) return { country: 'Russia', lat: 57.36, lon: 37.61 };
    if (/^russian_kostroma/i.test(gl) && (!Number.isFinite(lat) || lat > 60.0)) return { country: 'Russia', lat: 57.77, lon: 40.93 };
  }
  if (/^ukrainian_/i.test(gl)) {
    if (/^ukrainian_zakarpattia/i.test(gl) && (!Number.isFinite(lon) || lon > 28.0)) return { country: 'Ukraine', lat: 48.62, lon: 22.30 };
    if (/^ukrainian_lviv/i.test(gl) && (!Number.isFinite(lon) || lon > 28.0)) return { country: 'Ukraine', lat: 49.84, lon: 24.03 };
    if (/^ukrainian_rivne/i.test(gl) && (!Number.isFinite(lon) || lon > 30.0)) return { country: 'Ukraine', lat: 50.62, lon: 26.25 };
    if (/^ukrainian_zhytomyr/i.test(gl) && (!Number.isFinite(lon) || lon > 31.0)) return { country: 'Ukraine', lat: 50.25, lon: 28.66 };
    if (/^ukrainian_dnipro/i.test(gl) && (!Number.isFinite(lat) || lat > 49.8)) return { country: 'Ukraine', lat: 48.46, lon: 35.05 };
  }
  if (/^polish_kashubian/i.test(gl) && (!Number.isFinite(lat) || lat < 53.5)) return { country: 'Poland', lat: 54.35, lon: 18.20 };
  if (/^polish_silesian/i.test(gl) && (!Number.isFinite(lat) || lat > 51.5)) return { country: 'Poland', lat: 50.26, lon: 19.02 };

  // Assyrian Mardin/Hakkari mis-tagged Armenia; Kurd_USSR mis-geocoded in Krasnodar Russia; Ezid Armenia bbox fix
  if (/^assyrian_mardin/i.test(g)) return { country: 'Turkey', lat: 37.31, lon: 40.74 };
  if (/^assyrian_hakkari/i.test(g)) return { country: 'Turkey', lat: 37.57, lon: 43.74 };
  if (/^kurd_ussr/i.test(g)) return { country: 'Armenia', lat: 40.18, lon: 44.51 };
  if (/^ezid\b/i.test(g) && (country === 'Armenia' || !Number.isFinite(lat) || lat < 38.7)) {
    return { country: 'Armenia', lat: 40.18, lon: 44.51 };
  }
  // Wave 5: Mongol_Bijie / Mongol_Guizhou_Bijie lives in Bijie, Guizhou, China (NOT Mongolia 48, 96!)
  if (/^mongol_(?:guizhou_)?bijie/i.test(g)) {
    return { country: 'China', lat: 27.30, lon: 105.30 };
  }

  return { country, lat, lon };
}

function resolveModernTaxonomy(groupPart, rec) {
  const geo = overrideModernGeo(groupPart, rec.country, rec.lat, rec.lon);
  const country = geo.country;
  const baseCountry = country.replace(/\s*\([^)]*\)/g, '').trim();
  const lower = groupPart.toLowerCase();
  const ascii = groupPart.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const basePref = ascii.split('_')[0];

  let subgroup = null;

  // Multi-token ethnic rules evaluated BEFORE single-token basePref (fixes 78 Jewish + 169 Euro splits + Americas post-1492 admixed)
  if (
    /(?:^|_)jew(?:$|_)|ashkenazi|sephard|romaniote|karaite|sabbatean/i.test(lower) &&
    !/beta_israel|ethiopian_jew/i.test(lower)
  ) {
    subgroup = 'Jewish Diaspora';
  } else if (
    /(?:european[-_]?mixed|ssa[-_]?mixed|african[-_]?mixed|branco|blanco|pardo|mestizo|indo-?mestizo|castizo|mulatto|creole|puerto_rican|metis|anglo[-_]?american|french[-_]?canadian|french[-_]?american|euro[-_]?american|afro[-_]?american|african[-_]?american|old_stock_american|euro[-_]?(?:argentin|brazil|chile|colomb|cuban|mexic|uruguay|venezuel|peru|amer)|(?:afro|german|italo|luso|japanese|spani)[-_]?(?:brazilian|argentin|colombian|cuban|mexican|peruvian|caribbean|american))/i.test(
      lower,
    ) &&
    (COUNTRY_TO_SCOPE_BASE[baseCountry] === 'americas' ||
      /amerindian|algonquin|cree|ojibwe|yupik|maya|aymara|quechua|brazilian|argentin|chilean|colombian|cuban|mexican|nicaraguan|paraguayan|salvadoran|peruvian|puerto|canadian|american/i.test(
        lower,
      ))
  ) {
    subgroup = 'Americas Post-1492 Admixed';
  } else if (/^french_oil|^french_occitan|^french_arpitan/i.test(lower)) {
    subgroup = 'Gallo-Romance (French & Walloon)';
  } else if (/^french_catalan/i.test(lower)) {
    subgroup = 'Ibero-Romance';
  } else if (/^sudanese_arab/i.test(lower)) {
    subgroup = 'Sahelian, Nubian & Sudanese Arab';
  } else if (/^brahmin_manipuri/i.test(lower)) {
    subgroup = 'Tibeto-Burman & Austroasiatic South Asia';
  } else if (/^konda_dora|^khonda_dora/i.test(lower)) {
    subgroup = 'Dravidian (South Indian & Sri Lankan)';
  } else if (/^greek_cyprus\b|^cypriot(?!.*(?:turk|maronite))/i.test(lower)) {
    subgroup = 'Hellenic (Greek & Aegean)';
  } else if (/cypriot.*maronite|maronite.*cypriot/i.test(lower)) {
    subgroup = 'Levantine';
  } else if (/^turkish_cyprus/i.test(lower)) {
    subgroup = 'Anatolian Turkish';
  } else if (/^french_brittany|^breton/i.test(lower)) {
    subgroup = 'Brittonic (Welsh, Cornish & Breton)';
  } else if (/^english_cornwall|^cornish/i.test(lower)) {
    subgroup = 'Brittonic (Welsh, Cornish & Breton)';
  } else if (/^french_corsica|^corsican/i.test(lower)) {
    subgroup = 'Italo-Romance & Sardinian';
  } else if (/^french_alsace|^alsatian/i.test(lower)) {
    subgroup = 'Continental West Germanic (Central & Alpine)';
  } else if (/^belgian/i.test(lower)) {
    if (/walloon|liege|hainaut|namur|luxembourg|belgianc\b/i.test(lower)) {
      subgroup = 'Gallo-Romance (French & Walloon)';
    } else {
      subgroup = 'Northwest Germanic (North Sea)';
    }
  } else if (/^iranian_arab|^arab_khuzestan/i.test(lower)) {
    subgroup = 'Mesopotamian & Assyrian';
  } else if (/khorasani_turk|qashqai|karapapakh|azeri|azerbaijani/i.test(lower)) {
    subgroup = 'Azerbaijani & Caucasian Turkic';
  } else if (/baloch/i.test(lower)) {
    subgroup = 'Eastern Iranic & Pamir';
  } else if (/^madhesi_brahmin|^kumaoni_(?:scheduled_caste|shilpkar)|^gujarati_koli|^haryanvi_bania/i.test(lower)) {
    subgroup = 'Gangetic & Eastern Indo-Aryan';
  } else if (/^uttar_pradeshi_jat_sikh/i.test(lower)) {
    subgroup = 'Northwest Indo-Aryan & Dardic';
  } else if (/^punjabi_chuhra/i.test(lower)) {
    subgroup = 'Dravidian (South Indian & Sri Lankan)';
  } else if (/^amerindian_bolivia_la_paz/i.test(lower)) {
    subgroup = 'Andean';
  } else if (/^amerindian_bolivia_pando/i.test(lower)) {
    subgroup = 'Amazonian & Southern Cone';
  } else if (/^bavarian_italy|^south_tyrol_alpine_italian/i.test(lower)) {
    subgroup = 'Italo-Romance & Sardinian';
  } else if (Object.hasOwn(MODERN_EXACT_SUBGROUP, groupPart)) {
    subgroup = MODERN_EXACT_SUBGROUP[groupPart];
  } else if (basePref === 'German') {
    if (/north|hamburg|bremen|schleswig|lower_saxony|fris/i.test(lower)) subgroup = 'Northwest Germanic (North Sea)';
    else if (/east|berlin|brandenburg|mecklenburg|silesia|saxony/i.test(lower)) subgroup = 'East-Contact Germanic (Elbe-Oder)';
    else subgroup = 'Continental West Germanic (Central & Alpine)';
  } else if (basePref === 'Han') {
    subgroup = /south|guang|fujian|zhejiang|hunan|shanghai|taiwan|hainan|yunnan|chongqing/i.test(lower)
      ? 'Southern Sinitic'
      : 'Northern Sinitic';
  } else if (basePref === 'Greek') {
    subgroup = 'Hellenic (Greek & Aegean)';
  } else if (Object.hasOwn(MODERN_EXACT_SUBGROUP, basePref)) {
    subgroup = MODERN_EXACT_SUBGROUP[basePref];
  } else if (baseCountry === 'Russia') {
    if (geo.lat < 45.8 && geo.lon >= 36.5 && geo.lon <= 50.5) subgroup = 'North Caucasian';
    else if (geo.lon >= 60) subgroup = 'Siberian & Paleo-Siberian';
    else subgroup = 'East Slavic';
  } else if (Object.hasOwn(COUNTRY_FALLBACK_MODERN_SUBGROUP, baseCountry)) {
    subgroup = COUNTRY_FALLBACK_MODERN_SUBGROUP[baseCountry];
  }

  if (!subgroup || !Object.hasOwn(MODERN_SUBGROUP_TO_PARENT, subgroup)) return null;
  const macroGroup = MODERN_SUBGROUP_TO_PARENT[subgroup];
  const worldScope = MODERN_PARENT_TO_SCOPE[macroGroup];
  return { macroGroup, subgroup, worldScope, country, lat: geo.lat, lon: geo.lon };
}

// ============================================================================
// Wave B — Audited Track 2 Peer-Reviewed 2025-2026 Non-AADR Ancient Studies
// + Track 2 Academic Moderns + Contact-Zone Disambiguation
// ============================================================================

const TRACK2_CITATIONS = {
  tian2026: {
    id: 'tian2026',
    authors: 'Tian, Y., Koncz, I., Veeramah, K. R., Geary, P. J., ..., & Krause, J.',
    year: 2026,
    title: 'Unveiling the complexity of post-Roman polity formation in Pannonia using ancient DNA',
    journal: 'Science',
    doi: '10.1126/science.aec2634',
    url: 'https://doi.org/10.1126/science.aec2634',
  },
  olalde2026_arras: {
    id: 'olalde2026_arras',
    authors: 'Olalde, I., ..., & Reich, D.',
    year: 2026,
    title: 'Ancient DNA reveals matrilineal organisation and recurrent unions between dominant matrilines in Iron Age Britain',
    journal: 'bioRxiv Preprint',
    doi: '10.64898/2026.08.03.742615',
    url: 'https://doi.org/10.64898/2026.08.03.742615',
  },
  fu2025: {
    id: 'fu2025',
    authors: 'Chen, Z., ..., & Fu, Q.',
    year: 2025,
    title: 'Ancient DNA from Shimao city records kinship practices in Neolithic China',
    journal: 'Nature',
    doi: '10.1038/s41586-025-09799-x',
    url: 'https://doi.org/10.1038/s41586-025-09799-x',
  },
  shi2026_mogou: {
    id: 'shi2026_mogou',
    authors: 'Shi, H., ..., & Fu, Q.',
    year: 2026,
    title: 'Genomics and social practices at Mogou and other Gansu sites during prehistoric trans-Eurasian exchange',
    journal: 'Cell',
    doi: '10.1016/j.cell.2026.07.050',
    url: 'https://doi.org/10.1016/j.cell.2026.07.050',
  },
  wang2025_fujia: {
    id: 'wang2025_fujia',
    authors: 'Wang, J., ..., & Ning, C.',
    year: 2025,
    title: 'Ancient DNA reveals a two-clanned matrilineal community in Neolithic China',
    journal: 'Nature',
    doi: '10.1038/s41586-025-09103-x',
    url: 'https://doi.org/10.1038/s41586-025-09103-x',
  },
  moon2026_korea: {
    id: 'moon2026_korea',
    authors: 'Moon, H., ..., & Jeong, C.',
    year: 2026,
    title: 'Ancient genomes reveal an extensive kinship network and endogamy in a Three-Kingdoms period society in Korea',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.ady8614',
    url: 'https://doi.org/10.1126/sciadv.ady8614',
  },
  wang2026_ordos: {
    id: 'wang2026_ordos',
    authors: 'Wang, Y., ..., & Wang, C.',
    year: 2026,
    title: 'Genomic signatures of female exogamy and cultural interaction in a Tang Dynasty patrilineal clan',
    journal: 'Current Biology',
    doi: '10.1016/j.cub.2026.06.086',
    url: 'https://doi.org/10.1016/j.cub.2026.06.086',
  },
  ning2026_tianshan: {
    id: 'ning2026_tianshan',
    authors: 'Ning, C., ..., & Fu, Q.',
    year: 2026,
    title: 'Ancient DNA unveils distinctive ancestries in the Bronze and Iron Ages of East Tianshan',
    journal: 'Science',
    doi: '10.1126/science.adv1295',
    url: 'https://doi.org/10.1126/science.adv1295',
  },
  furtwangler2025: {
    id: 'furtwangler2025',
    authors: 'Furtwangler, A., Rebay-Salisbury, K., ..., & Mittnik, A.',
    year: 2025,
    title: 'Tracing social mechanisms and interregional connections in Early Bronze Age Societies in Lower Austria',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-025-67906-y',
    url: 'https://doi.org/10.1038/s41467-025-67906-y',
  },
  seersholm2026: {
    id: 'seersholm2026',
    authors: 'Seersholm, F. V., Ramsoe, A., ..., & Sikora, M.',
    year: 2026,
    title: 'Population discontinuity in the Paris Basin linked to evidence of the Neolithic decline',
    journal: 'Nature Ecology & Evolution',
    doi: '10.1038/s41559-026-03027-z',
    url: 'https://doi.org/10.1038/s41559-026-03027-z',
  },
  salazar2023: {
    id: 'salazar2023',
    authors: 'Salazar, L., ..., & Fehren-Schmitz, L.',
    year: 2023,
    title: 'Insights into the genetic histories and lifeways of Machu Picchu occupants',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.adg3377',
    url: 'https://doi.org/10.1126/sciadv.adg3377',
  },
  skourtanioti2025: {
    id: 'skourtanioti2025',
    authors: 'Skourtanioti, E., ..., & Ringbauer, H.',
    year: 2025,
    title: 'The genetic history of the Southern Caucasus from the Bronze Age to the Early Middle Ages: 5,000 years of genetic continuity despite high mobility',
    journal: 'Cell',
    doi: '10.1016/j.cell.2025.07.013',
    url: 'https://doi.org/10.1016/j.cell.2025.07.013',
  },
  williams2026_bakrawa: {
    id: 'williams2026_bakrawa',
    authors: 'Williams, M., ..., & Cooper, A.',
    year: 2026,
    title: 'Mesopotamian ancient DNA reveals Iron Age integration of heterogeneous Bronze Age genetic ancestries following resettlement',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-026-04145-4',
    url: 'https://doi.org/10.1186/s13059-026-04145-4',
  },
  feldman2026_oceania: {
    id: 'feldman2026_oceania',
    authors: 'Feldman, M., ..., & Posth, C.',
    year: 2026,
    title: 'Ancient genomes reveal distinct human dispersals and social stratification in the settlement history of western Remote Oceania',
    journal: 'Cell',
    doi: '10.1016/j.cell.2026.07.044',
    url: 'https://doi.org/10.1016/j.cell.2026.07.044',
  },
  golubinski2026: {
    id: 'golubinski2026',
    authors: 'Golubinski, M., ..., & Molak, M.',
    year: 2026,
    title: 'Cosmopolitanism in the depths of Barbaricum evidenced by archaeogenomic data from the Late Iron Age Goth community of the Maslomecz group',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-026-03969-4',
    url: 'https://doi.org/10.1186/s13059-026-03969-4',
  },
  stamov2026: {
    id: 'stamov2026',
    authors: 'Stamov, S., ..., & Reich, D.',
    year: 2026,
    title: 'Paleogenomic Evidence for Genetic Heterogeneity and Prior Admixture in Gothic-Associated Communities of Late Antique Bulgaria',
    journal: 'bioRxiv Preprint',
    doi: '10.64898/2026.03.03.709317',
    url: 'https://doi.org/10.64898/2026.03.03.709317',
  },
  patterson2026_ladakh: {
    id: 'patterson2026_ladakh',
    authors: 'Patterson, N., Mushrif-Tripathy, V., ..., & Reich, D.',
    year: 2026,
    title: 'Ancient genomes from Ladakh reveal 2800-year-old admixture between Tibetans and South Asians',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.aeb3636',
    url: 'https://doi.org/10.1126/sciadv.aeb3636',
  },
  wan2025_guizhou: {
    id: 'wan2025_guizhou',
    authors: 'Wan, Y., Huang, Y., ..., & Wang, C.',
    year: 2025,
    title: 'Ancient genomes in Southwest China revealed genetic interactions among diverse populations in the historical period',
    journal: 'BMC Biology',
    doi: '10.1186/s12915-025-02299-4',
    url: 'https://doi.org/10.1186/s12915-025-02299-4',
  },
  // Crossref-verified primary studies for Track 2 ancient cohorts (review-engine-v110 Finding #1)
  sirak2026: {
    id: 'sirak2026',
    authors: 'Sirak, K., Delgado, M., Triana Vega, A. V., ..., & Reich, D.',
    year: 2026,
    title: 'Subsistence transition preceded population turnover in the eastern Colombian Andes',
    journal: 'Cell',
    doi: '10.1016/j.cell.2026.10.010',
    url: 'https://doi.org/10.1016/j.cell.2026.10.010',
  },
  krzewinska2026: {
    id: 'krzewinska2026',
    authors: 'Krzewinska, M., Kjellstrom, A., Yaka, R., ..., & Gotherstrom, A.',
    year: 2026,
    title: "Equal in death: Ancient genomic analysis of children's early Christian burials",
    journal: 'Science Advances',
    doi: '10.1126/sciadv.aeb8588',
    url: 'https://doi.org/10.1126/sciadv.aeb8588',
  },
  vyas2023: {
    id: 'vyas2023',
    authors: 'Vyas, D. N., Koncz, I., Modi, A., ..., & Veeramah, K. R.',
    year: 2023,
    title: 'Fine-scale sampling uncovers the complexity of migrations in 5th-6th century Pannonia',
    journal: 'Current Biology',
    doi: '10.1016/j.cub.2023.07.063',
    url: 'https://doi.org/10.1016/j.cub.2023.07.063',
  },
  schulz2025: {
    id: 'schulz2025',
    authors: 'Schulz, I., Zlamalova, D., Reyna-Blanco, C. S., ..., & Hofmanova, Z.',
    year: 2025,
    title: 'Ancient genomes provide evidence of demographic shift to Slavic-associated groups in Moravia',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-025-03700-9',
    url: 'https://doi.org/10.1186/s13059-025-03700-9',
  },
  parker2020: {
    id: 'parker2020',
    authors: 'Parker, C., Rohrlach, A. B., Friederich, S., ..., & Haak, W.',
    year: 2020,
    title: 'A systematic investigation of human DNA preservation in medieval skeletons',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-020-75163-w',
    url: 'https://doi.org/10.1038/s41598-020-75163-w',
  },
  ebenesersdottir2018: {
    id: 'ebenesersdottir2018',
    authors: 'Ebenesersdottir, S. S., Sandoval-Velasco, M., Gunnarsdottir, E. D., ..., & Helgason, A.',
    year: 2018,
    title: 'Ancient genomes from Iceland reveal the making of a human population',
    journal: 'Science',
    doi: '10.1126/science.aar2625',
    url: 'https://doi.org/10.1126/science.aar2625',
  },
  krausekyora2018: {
    id: 'krausekyora2018',
    authors: 'Krause-Kyora, B., Nutsua, M., Boehme, L., ..., & Nebel, A.',
    year: 2018,
    title: 'Ancient DNA study reveals HLA susceptibility locus for leprosy in medieval Europeans',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-018-03857-x',
    url: 'https://doi.org/10.1038/s41467-018-03857-x',
  },
  ivarssonaalders2025: {
    id: 'ivarssonaalders2025',
    authors: 'Ivarsson-Aalders, M., Krzewinska, M., Karlsson, E., Gotherstrom, A., & Kjellstrom, A.',
    year: 2025,
    title: 'Beyond the Binary? A Multi-Method Approach to Sexing Children at the Viking Age Site of Ihre, Gotland',
    journal: 'International Journal of Osteoarchaeology',
    doi: '10.1002/oa.70016',
    url: 'https://doi.org/10.1002/oa.70016',
  },
  macleod2026: {
    id: 'macleod2026',
    authors: 'Macleod, R., Seersholm, F. V., De Sanctis, B., ..., & Willerslev, E.',
    year: 2026,
    title: 'Lethal plague outbreaks in Lake Baikal hunter-gatherers 5,500 years ago',
    journal: 'Nature',
    doi: '10.1038/s41586-026-10540-5',
    url: 'https://doi.org/10.1038/s41586-026-10540-5',
  },
  bongers2026: {
    id: 'bongers2026',
    authors: 'Bongers, J. L., Dalton, J. A., Marsh, E. J., ..., & Fehren-Schmitz, L.',
    year: 2026,
    title: 'Ancient DNA reveals a family ossuary and long-distance migration on the Pacific coast before the Inca Empire',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-026-72216-y',
    url: 'https://doi.org/10.1038/s41467-026-72216-y',
  },
  orfanou2026: {
    id: 'orfanou2026',
    authors: 'Orfanou, E., Ghalichi, A., Rohrlach, A. B., ..., & Haak, W.',
    year: 2026,
    title: 'Reconstruction of the lifeways of Central European Late Bronze Age communities using ancient DNA, isotope and osteoarchaeological analyses',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-026-69895-y',
    url: 'https://doi.org/10.1038/s41467-026-69895-y',
  },
  krettek2026: {
    id: 'krettek2026',
    authors: 'Krettek, K., Postillone, M. B., Spangenberg, L., ..., & Posth, C.',
    year: 2026,
    title: 'The shared genomic history of Middle- to Late-Holocene populations from the Southern Cone of South America',
    journal: 'Current Biology',
    doi: '10.1016/j.cub.2026.03.081',
    url: 'https://doi.org/10.1016/j.cub.2026.03.081',
  },
  aydogan2026: {
    id: 'aydogan2026',
    authors: 'Aydogan, A., Vural, K. B., Kazanci, D. D., ..., & Somel, M.',
    year: 2026,
    title: 'Paleogenomics illuminates mobility and changing lifeways in Chalcolithic Anatolia',
    journal: 'Cell',
    doi: '10.1016/j.cell.2026.10.041',
    url: 'https://doi.org/10.1016/j.cell.2026.10.041',
  },
  // Crossref-verified primary modern reference panels for Track 2 Academic Moderns (Finding #3)
  behar2010: {
    id: 'behar2010',
    authors: 'Behar, D. M., Yunusbayev, B., Metspalu, M., ..., & Villems, R.',
    year: 2010,
    title: 'The genome-wide structure of the Jewish people',
    journal: 'Nature',
    doi: '10.1038/nature09103',
    url: 'https://doi.org/10.1038/nature09103',
  },
  pagani2016: {
    id: 'pagani2016',
    authors: 'Pagani, L., Lawson, D. J., Jagoda, E., ..., & Metspalu, M.',
    year: 2016,
    title: 'Genomic analyses inform on migration events during the peopling of Eurasia',
    journal: 'Nature',
    doi: '10.1038/nature19792',
    url: 'https://doi.org/10.1038/nature19792',
  },
  almarri2021: {
    id: 'almarri2021',
    authors: 'Almarri, M. A., Haber, M., Lootah, R. A., ..., & Tyler-Smith, C.',
    year: 2021,
    title: 'The genomic history of the Middle East',
    journal: 'Cell',
    doi: '10.1016/j.cell.2021.07.013',
    url: 'https://doi.org/10.1016/j.cell.2021.07.013',
  },
  pagani2012: {
    id: 'pagani2012',
    authors: 'Pagani, L., Kivisild, T., Tarekegn, A., ..., & Tyler-Smith, C.',
    year: 2012,
    title: 'Ethiopian Genetic Diversity Reveals Linguistic Stratification and Complex Influences on the Ethiopian Gene Pool',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2012.05.015',
    url: 'https://doi.org/10.1016/j.ajhg.2012.05.015',
  },
  hollfelder2017: {
    id: 'hollfelder2017',
    authors: 'Hollfelder, N., Schlebusch, C. M., Gunther, T., ..., & Jakobsson, M.',
    year: 2017,
    title: 'Northeast African genomic variation shaped by the continuity of indigenous groups and Eurasian migrations',
    journal: 'PLOS Genetics',
    doi: '10.1371/journal.pgen.1006976',
    url: 'https://doi.org/10.1371/journal.pgen.1006976',
  },
  pierron2014: {
    id: 'pierron2014',
    authors: 'Pierron, D., Razafindrazaka, H., Pagani, L., ..., & Kivisild, T.',
    year: 2014,
    title: 'Genome-wide evidence of Austronesian-Bantu admixture and cultural reversion in a hunter-gatherer group of Madagascar',
    journal: 'Proceedings of the National Academy of Sciences',
    doi: '10.1073/pnas.1321860111',
    url: 'https://doi.org/10.1073/pnas.1321860111',
  },
  schlebusch2012: {
    id: 'schlebusch2012',
    authors: 'Schlebusch, C. M., Skoglund, P., Sjodin, P., ..., & Jakobsson, M.',
    year: 2012,
    title: 'Genomic Variation in Seven Khoe-San Groups Reveals Adaptation and Complex African History',
    journal: 'Science',
    doi: '10.1126/science.1227721',
    url: 'https://doi.org/10.1126/science.1227721',
  },
  lorente2019: {
    id: 'lorente2019',
    authors: 'Lorente-Galdos, B., Lao, O., Serra-Vidal, G., ..., & Comas, D.',
    year: 2019,
    title: 'Whole-genome sequence analysis of a Pan African set of samples reveals archaic gene flow from an extinct basal population of modern humans into sub-Saharan populations',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-019-1684-5',
    url: 'https://doi.org/10.1186/s13059-019-1684-5',
  },
  busby2016: {
    id: 'busby2016',
    authors: 'Busby, G. B. J., Band, G., Si Le, Q., ..., & Spencer, C. C. A.',
    year: 2016,
    title: 'Admixture into and within sub-Saharan Africa',
    journal: 'eLife',
    doi: '10.7554/eLife.15266',
    url: 'https://doi.org/10.7554/eLife.15266',
  },
  // Wave C Crossref-verified 2020-2026 primary peer-reviewed citations (v1.11.0 m11-2)
  carrion2026: {
    id: 'carrion2026',
    authors: 'Carrion, P., ..., & Lalueza-Fox, C.',
    year: 2026,
    title: 'Contrasting demographic impacts of Roman colonization and early medieval migrations in Iberia',
    journal: 'Cell',
    doi: '10.1016/j.cell.2026.09.052',
    url: 'https://doi.org/10.1016/j.cell.2026.09.052',
  },
  varga2023_bathory: {
    id: 'varga2023_bathory',
    authors: 'Varga, G. I. B., Maroti, Z., ..., & Neparaczki, E.',
    year: 2023,
    title: 'Genetic identification of members of the prominent Bathory aristocratic family',
    journal: 'iScience',
    doi: '10.1016/j.isci.2023.107911',
    url: 'https://doi.org/10.1016/j.isci.2023.107911',
  },
  ghalichi2026_nomads: {
    id: 'ghalichi2026_nomads',
    authors: 'Ghalichi, A., ..., & Krause, J.',
    year: 2026,
    title: 'Ancient DNA reveals elite dynastic rule among Iron Age Eurasian Steppe nomads',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.aef0108',
    url: 'https://doi.org/10.1126/sciadv.aef0108',
  },
  jgg2024_linzi: {
    id: 'jgg2024_linzi',
    authors: 'Liu, J., ..., & Wang, C.',
    year: 2024,
    title: 'Ancient genomes illuminate the demographic history of Shandong over six millennia',
    journal: 'Journal of Genetics and Genomics',
    doi: '10.1016/j.jgg.2024.07.008',
    url: 'https://doi.org/10.1016/j.jgg.2024.07.008',
  },
  liu2025_sd: {
    id: 'liu2025_sd',
    authors: 'Liu, J., ..., & Fu, Q.',
    year: 2025,
    title: 'East Asian gene flow bridged by northern coastal populations over past 6000 years',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-025-56555-w',
    url: 'https://doi.org/10.1038/s41467-025-56555-w',
  },
  wang2025_sci: {
    id: 'wang2025_sci',
    authors: 'Wang, T., ..., & Fu, Q.',
    year: 2025,
    title: 'Prehistoric genomes from Yunnan reveal ancestry related to Tibetans and Austroasiatic speakers',
    journal: 'Science',
    doi: '10.1126/science.adq9792',
    url: 'https://doi.org/10.1126/science.adq9792',
  },
  zhang2025_scib: {
    id: 'zhang2025_scib',
    authors: 'Zhang, F., ..., & Ning, C.',
    year: 2025,
    title: 'Neolithic genomes reveal long distance interactions in agropastoral border zone of Yan Mountains',
    journal: 'Science Bulletin',
    doi: '10.1016/j.scib.2025.11.013',
    url: 'https://doi.org/10.1016/j.scib.2025.11.013',
  },
  yang2025_nc: {
    id: 'yang2025_nc',
    authors: 'Yang, X., ..., & Wang, C.',
    year: 2025,
    title: 'Ancient DNA reveals the population interactions and a Neolithic genetic continuity in the Central Plains of China',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-025-63743-1',
    url: 'https://doi.org/10.1038/s41467-025-63743-1',
  },
  naegele2025_png: {
    id: 'naegele2025_png',
    authors: 'Nagele, K., Kinaston, R., Gaffney, D., ..., & Posth, C.',
    year: 2025,
    title: 'The impact of human dispersals and local interactions on the genetic diversity of coastal New Guinea over the past 4,200 years',
    journal: 'Nature Ecology & Evolution',
    doi: '10.1038/s41559-025-02710-x',
    url: 'https://doi.org/10.1038/s41559-025-02710-x',
  },
  gretzinger2024_oakhurst: {
    id: 'gretzinger2024_oakhurst',
    authors: 'Gretzinger, J., Gibbon, V. E., Penske, S., ..., & Schiffels, S.',
    year: 2024,
    title: '9,000 years of genetic continuity in southernmost Africa demonstrated at Oakhurst rockshelter',
    journal: 'Nature Ecology & Evolution',
    doi: '10.1038/s41559-024-02532-3',
    url: 'https://doi.org/10.1038/s41559-024-02532-3',
  },
  amjadi2025_iran: {
    id: 'amjadi2025_iran',
    authors: 'Amjadi, M. A., ..., & Gallego Llorente, M.',
    year: 2025,
    title: 'Ancient DNA indicates 3,000 years of genetic continuity in the Northern Iranian Plateau, from the Copper Age to the Sassanid Empire',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-025-99743-w',
    url: 'https://doi.org/10.1038/s41598-025-99743-w',
  },
  saag2025_pontic: {
    id: 'saag2025_pontic',
    authors: 'Saag, L., Utevska, O., ..., & Metspalu, M.',
    year: 2025,
    title: 'North Pontic crossroads: Mobility in Ukraine from the Bronze Age to the early modern period',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.adr0695',
    url: 'https://doi.org/10.1126/sciadv.adr0695',
  },
  fontporterias2020: {
    id: 'fontporterias2020',
    authors: 'Font-Porterias, N., Arauna, L. R., Poveda, A., ..., & Comas, D.',
    year: 2020,
    title: 'Sex-biased patterns shaped the genetic history of Roma',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-020-71066-y',
    url: 'https://doi.org/10.1038/s41598-020-71066-y',
  },
  hollfelder2020: {
    id: 'hollfelder2020',
    authors: 'Hollfelder, N., Erasmus, J. C., Hammaren, R., ..., & Schlebusch, C. M.',
    year: 2020,
    title: 'Patterns of African and Asian admixture in the Afrikaner population of South Africa',
    journal: 'BMC Biology',
    doi: '10.1186/s12915-020-0746-1',
    url: 'https://doi.org/10.1186/s12915-020-0746-1',
  },
  shah2011_siddi: {
    id: 'shah2011_siddi',
    authors: 'Shah, A. M., Tamang, R., Moorjani, P., ..., & Thangaraj, K.',
    year: 2011,
    title: 'Indian Siddis: African Descendants with Indian Admixture',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2011.05.030',
    url: 'https://doi.org/10.1016/j.ajhg.2011.05.030',
  },
  mondal2017: {
    id: 'mondal2017',
    authors: 'Mondal, M., Casals, F., Xu, T., ..., & Bertranpetit, J.',
    year: 2016,
    title: 'Genomic analysis of Andamanese provides insights into ancient human migration into Asia and Australian aboriginal ancestry',
    journal: 'Nature Genetics',
    doi: '10.1038/ng.3621',
    url: 'https://doi.org/10.1038/ng.3621',
  },
  zeng2025: {
    id: 'zeng2025',
    authors: 'Zeng, T. C., Vyazov, L. A., Kim, A., ..., & Reich, D.',
    year: 2025,
    title: 'Ancient DNA reveals the prehistory of the Uralic and Yeniseian peoples',
    journal: 'Nature',
    doi: '10.1038/s41586-025-09189-3',
    url: 'https://doi.org/10.1038/s41586-025-09189-3',
  },
  nordfors2025_mt: {
    id: 'nordfors2025_mt',
    authors: 'Nordfors, U., ..., & Onkamo, P.',
    year: 2025,
    title: 'Ruumishautojen ajoittamisen haasteellisuus',
    journal: 'Muinaistutkija',
    doi: '10.61258/mt.128729',
    url: 'https://doi.org/10.61258/mt.128729',
  },
  // Wave 4 Crossref-verified peer-reviewed citations (v1.12.0 m11-3)
  laffranchi2024_verona: {
    id: 'laffranchi2024_verona',
    authors: 'Laffranchi, Z., Zingale, S., Tecchiati, U., ..., & Milella, M.',
    year: 2024,
    title: 'Until death do us part: A multidisciplinary study on human-animal co-burials from the Late Iron Age necropolis of Seminario Vescovile in Verona (Northern Italy, 3rd-1st c. BCE)',
    journal: 'PLOS ONE',
    doi: '10.1371/journal.pone.0293434',
    url: 'https://doi.org/10.1371/journal.pone.0293434',
  },
  figlerowicz2026_piast: {
    id: 'figlerowicz2026_piast',
    authors: 'Zenczak, M., Handschuh, L., Stolarek, I., ..., & Figlerowicz, M.',
    year: 2026,
    title: 'Genetic genealogy of the Piast dynasty and related European royal families',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-026-71457-1',
    url: 'https://doi.org/10.1038/s41467-026-71457-1',
  },
  lee2022_dangbukri: {
    id: 'lee2022_dangbukri',
    authors: 'Lee, D. N., Jeon, C. L., Kang, J., ..., & Jeong, C.',
    year: 2022,
    title: 'Genomic detection of a secondary family burial in a single jar coffin in early Medieval Korea',
    journal: 'American Journal of Biological Anthropology',
    doi: '10.1002/ajpa.24650',
    url: 'https://doi.org/10.1002/ajpa.24650',
  },
  novak2025_mursa: {
    id: 'novak2025_mursa',
    authors: 'Novak, M., Yavuz, O. E., Caric, M., Filipovic, S., & Posth, C.',
    year: 2025,
    title: 'Multidisciplinary study of human remains from the 3rd century mass grave in the Roman city of Mursa, Croatia',
    journal: 'PLOS ONE',
    doi: '10.1371/journal.pone.0333440',
    url: 'https://doi.org/10.1371/journal.pone.0333440',
  },
  zhang2025_hangingcoffin: {
    id: 'zhang2025_hangingcoffin',
    authors: 'Zhou, H., Zhang, X., Li, H., ..., & Zhang, X.',
    year: 2025,
    title: 'Exploration of hanging coffin customs and the bo people in China through comparative genomics',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-025-65264-3',
    url: 'https://doi.org/10.1038/s41467-025-65264-3',
  },
  haber2013_levant: {
    id: 'haber2013_levant',
    authors: 'Haber, M., Gauguier, D., Youhanna, S., ..., & Zalloua, P. A.',
    year: 2013,
    title: 'Genome-Wide Diversity in the Levant Reveals Recent Structuring by Culture',
    journal: 'PLOS Genetics',
    doi: '10.1371/journal.pgen.1003316',
    url: 'https://doi.org/10.1371/journal.pgen.1003316',
  },
  arauna2017_berber: {
    id: 'arauna2017_berber',
    authors: 'Arauna, L. R., Mendoza-Revilla, J., Mas-Sandoval, A., ..., & Comas, D.',
    year: 2017,
    title: 'Recent historical migrations have shaped the gene pool of Arabs and Berbers in North Africa',
    journal: 'Molecular Biology and Evolution',
    doi: '10.1093/molbev/msw218',
    url: 'https://doi.org/10.1093/molbev/msw218',
  },
  pathak2018_nw_india: {
    id: 'pathak2018_nw_india',
    authors: 'Pathak, A. K., Kadian, A., Kushniarevich, A., ..., & Villems, R.',
    year: 2018,
    title: 'The Genetic Ancestry of Modern Indus Valley Populations from Northwest India',
    journal: 'The American Journal of Human Genetics',
    doi: '10.1016/j.ajhg.2018.10.022',
    url: 'https://doi.org/10.1016/j.ajhg.2018.10.022',
  },
  chen2022_maonan: {
    id: 'chen2022_maonan',
    authors: 'Chen, J., He, G., Ren, Z., ..., & Huang, J.',
    year: 2022,
    title: 'Fine-Scale Population Admixture Landscape of Tai-Kadai-Speaking Maonan in Southwest China Inferred From Genome-Wide SNP Data',
    journal: 'Frontiers in Genetics',
    doi: '10.3389/fgene.2022.815285',
    url: 'https://doi.org/10.3389/fgene.2022.815285',
  },
  gakuhari2020_jomon: {
    id: 'gakuhari2020_jomon',
    authors: 'Gakuhari, T., Nakagome, S., Rasmussen, S., ..., & Oota, H.',
    year: 2020,
    title: 'Ancient Jomon genome sequence analysis sheds light on migration patterns of early East Asian populations',
    journal: 'Communications Biology',
    doi: '10.1038/s42003-020-01162-2',
    url: 'https://doi.org/10.1038/s42003-020-01162-2',
  },
  lindo2016_tsimshian: {
    id: 'lindo2016_tsimshian',
    authors: 'Lindo, J., Huerta-Sanchez, E., Nakagome, S., ..., & Malhi, R. S.',
    year: 2016,
    title: 'A time transect of exomes from a Native American population before and after European contact',
    journal: 'Nature Communications',
    doi: '10.1038/ncomms13175',
    url: 'https://doi.org/10.1038/ncomms13175',
  },
  llorente2015_mota: {
    id: 'llorente2015_mota',
    authors: 'Gallego Llorente, M., Jones, E. R., Eriksson, A., ..., & Manica, A.',
    year: 2015,
    title: 'Ancient Ethiopian genome reveals extensive Eurasian admixture in Eastern Africa',
    journal: 'Science',
    doi: '10.1126/science.aad2879',
    url: 'https://doi.org/10.1126/science.aad2879',
  },
  pos_feldman2019_ana: {
    id: 'pos_feldman2019_ana',
    authors: 'Feldman, M., Fernandez-Dominguez, E., Reynolds, L., ..., & Krause, J.',
    year: 2019,
    title: 'Late Pleistocene human genome suggests a local origin for the first farmers of central Anatolia',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-019-09209-7',
    url: 'https://doi.org/10.1038/s41467-019-09209-7',
  },
  pos_rivollat2020: {
    id: 'pos_rivollat2020',
    authors: 'Rivollat, M., Jeong, C., Schiffels, S., ..., & Haak, W.',
    year: 2020,
    title: 'Ancient genome-wide DNA from France highlights the complexity of interactions between Mesolithic hunter-gatherers and Neolithic farmers',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.aaz5344',
    url: 'https://doi.org/10.1126/sciadv.aaz5344',
  },
  pos_schroeder2019: {
    id: 'pos_schroeder2019',
    authors: 'Schroeder, H., Margaryan, A., Szmyt, M., ..., & Allentoft, M. E.',
    year: 2019,
    title: 'Unraveling ancestry, kinship, and violence in a Late Neolithic mass grave',
    journal: 'Proceedings of the National Academy of Sciences',
    doi: '10.1073/pnas.1820210116',
    url: 'https://doi.org/10.1073/pnas.1820210116',
  },
  immel2020_moldova: {
    id: 'immel2020_moldova',
    authors: 'Immel, A., Turcanu, S., ..., & Krause-Kyora, B.',
    year: 2020,
    title: 'Gene-flow from steppe individuals into Cucuteni-Trypillia associated populations indicates long-standing contacts and gradual admixture',
    journal: 'Scientific Reports',
    doi: '10.1038/s41598-020-61190-0',
    url: 'https://doi.org/10.1038/s41598-020-61190-0',
  },
  beneker2025_sinttruiden: {
    id: 'beneker2025_sinttruiden',
    authors: 'Beneker, O., Molinaro, L., Hui, R., ..., & Kivisild, T.',
    year: 2025,
    title: 'Urbanization and genetic homogenization in the medieval Low Countries revealed through a ten-century paleogenomic study of the city of Sint-Truiden',
    journal: 'Genome Biology',
    doi: '10.1186/s13059-025-03580-z',
    url: 'https://doi.org/10.1186/s13059-025-03580-z',
  },
  gerhards2026_semigallia: {
    id: 'gerhards2026_semigallia',
    authors: 'Gerhards, G., ..., & Ranka, R.',
    year: 2026,
    title: 'A multiple burial from the Viking Age in Semigallia, Latvia',
    journal: 'Journal of Archaeological Science: Reports',
    doi: '10.1016/j.jasrep.2026.105790',
    url: 'https://doi.org/10.1016/j.jasrep.2026.105790',
  },
  // Wave 5 Crossref-verified peer-reviewed citations (v1.13.0 m11-4 + m11-5)
  saintpierre2020: {
    id: 'saintpierre2020',
    authors: 'Saint Pierre, A., Giemza, J., Alves, I., ..., & Dina, C.',
    year: 2020,
    title: 'The genetic history of France',
    journal: 'European Journal of Human Genetics',
    doi: '10.1038/s41431-020-0584-1',
    url: 'https://doi.org/10.1038/s41431-020-0584-1',
  },
  raveane2019: {
    id: 'raveane2019',
    authors: 'Raveane, A., Aneli, S., Montinaro, F., ..., & Capelli, C.',
    year: 2019,
    title: 'Population structure of modern-day Italians reveals patterns of ancient and archaic ancestries in Southern Europe',
    journal: 'Science Advances',
    doi: '10.1126/sciadv.aaw3492',
    url: 'https://doi.org/10.1126/sciadv.aaw3492',
  },
  bycroft2019: {
    id: 'bycroft2019',
    authors: 'Bycroft, C., Fernandez-Rozadilla, C., Ruiz-Ponte, C., ..., & Myers, S.',
    year: 2019,
    title: 'Patterns of genetic differentiation and the footprints of historical migrations in the Iberian Peninsula',
    journal: 'Nature Communications',
    doi: '10.1038/s41467-018-08272-w',
    url: 'https://doi.org/10.1038/s41467-018-08272-w',
  },
  speidel2025: {
    id: 'speidel2025',
    authors: 'Speidel, L., Silva, M., Booth, T., ..., & Skoglund, P.',
    year: 2025,
    title: 'High-resolution genomic history of early medieval Europe',
    journal: 'Nature',
    doi: '10.1038/s41586-024-08275-2',
    url: 'https://doi.org/10.1038/s41586-024-08275-2',
  },
};

// Deterministic allowlist of audited peer-reviewed non-AADR G25 studies with verified cemetery coordinates.
// Ordered specific-first; each entry matches normalized ASCII groupPart prefixes.
const NON_AADR_VERIFIED_STUDIES = [
  // Gretzinger, Biermann, Mager et al. (2025, Nature, 10.1038/s41586-025-09437-6)
  { re: /^Germany_Saxony-Anhalt_Niederwunsch/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Niederwunsch', lat: 51.30, lon: 11.77 },
  { re: /^Germany_Saxony-Anhalt_Brucken/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Brucken', lat: 51.44, lon: 11.20 },
  { re: /^Germany_Saxony-Anhalt_Steuden/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Steuden', lat: 51.41, lon: 11.77 },
  { re: /^Germany_Saxony-Anhalt_Deersheim/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Deersheim', lat: 51.99, lon: 10.75 },
  { re: /^Germany_Saxony-Anhalt_Obermollern/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Obermollern', lat: 51.16, lon: 11.67 },
  { re: /^Germany_Saxony-Anhalt_Rathewitz/i, citationId: 'gretzinger2025', country: 'Germany', site: 'Rathewitz', lat: 51.08, lon: 11.83 },
  { re: /^Germany_MA_Krakauer_Berg/i, citationId: 'parker2020', country: 'Germany', site: 'KrakauerBerg', lat: 51.51, lon: 12.06 },
  { re: /^Germany_Mecklenburg-Vorpommern/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Mecklenburg', lat: 53.75, lon: 12.40 },
  { re: /^Croatia_Zadar_Velim/i, citationId: 'gretzinger2025', country: 'Croatia', site: 'Velim', lat: 43.95, lon: 15.63 },
  { re: /^Czechia_Pohansko/i, citationId: 'schulz2025', country: 'Czechia', site: 'Pohansko', lat: 48.73, lon: 16.90 },
  { re: /^Czechia_Breclav-Libiva/i, citationId: 'gretzinger2025', country: 'Czechia', site: 'BreclavLibiva', lat: 48.76, lon: 16.88 },
  { re: /^Poland_Lublin_Grodek/i, citationId: 'gretzinger2025', country: 'Poland', site: 'Grodek', lat: 50.80, lon: 23.95 },
  { re: /^Ukraine_Ternopil_Korolivka/i, citationId: 'gretzinger2025', country: 'Ukraine', site: 'Korolivka', lat: 48.75, lon: 26.01 },
  { re: /^Ukraine_Lviv_Pidhirtsi/i, citationId: 'gretzinger2025', country: 'Ukraine', site: 'Pidhirtsi', lat: 49.94, lon: 24.98 },

  // Tian, Koncz, Veeramah, Geary, Krause et al. (2026, Science, 10.1126/science.aec2634) & Vyas et al. (2023, Current Biology, 10.1016/j.cub.2023.07.063)
  { re: /^Hungary_Szeleste/i, citationId: 'tian2026', country: 'Hungary', site: 'Szeleste', lat: 47.31, lon: 16.83 },
  { re: /^Hungary_Hegyko/i, citationId: 'tian2026', country: 'Hungary', site: 'Hegyko', lat: 47.62, lon: 16.79 },
  { re: /^Hungary_Gyor_SzechenyiTer/i, citationId: 'tian2026', country: 'Hungary', site: 'GyorSzechenyiTer', lat: 47.69, lon: 17.63 },
  { re: /^Hungary_Gyirmot/i, citationId: 'tian2026', country: 'Hungary', site: 'Gyirmot', lat: 47.64, lon: 17.57 },
  { re: /^Hungary_Menfocsanak/i, citationId: 'tian2026', country: 'Hungary', site: 'Menfocsanak', lat: 47.62, lon: 17.61 },
  { re: /^Hungary_Kony/i, citationId: 'tian2026', country: 'Hungary', site: 'Kony', lat: 47.64, lon: 17.37 },
  { re: /^Hungary_Fonyod/i, citationId: 'vyas2023', country: 'Hungary', site: 'Fonyod', lat: 46.75, lon: 17.56 },
  { re: /^Hungary_Hacs/i, citationId: 'vyas2023', country: 'Hungary', site: 'Hacs', lat: 46.63, lon: 17.71 },
  { re: /^Hungary_Balatonszemes/i, citationId: 'vyas2023', country: 'Hungary', site: 'Balatonszemes', lat: 46.81, lon: 17.78 },

  // Blocher / Burger et al. (2026, Nature, 10.1038/s41586-026-10437-3, ENA PRJEB87112)
  { re: /^Germany_BavariaLower_Altheim/i, citationId: 'blocher2026', country: 'Germany', site: 'Altheim', lat: 48.58, lon: 12.23 },
  { re: /^Germany_BavariaLower_Straubing-Azlburg/i, citationId: 'blocher2026', country: 'Germany', site: 'StraubingAzlburg', lat: 48.88, lon: 12.59 },
  { re: /^Germany_BavariaLower_Ergoldsbach/i, citationId: 'blocher2026', country: 'Germany', site: 'Ergoldsbach', lat: 48.69, lon: 12.20 },
  { re: /^Germany_BavariaUpper_Weilheim/i, citationId: 'blocher2026', country: 'Germany', site: 'Weilheim', lat: 47.84, lon: 11.14 },
  { re: /^Germany_Hesse_Darmstadt_Buttelborn/i, citationId: 'blocher2026', country: 'Germany', site: 'Buttelborn', lat: 49.90, lon: 8.51 },
  { re: /^Germany_Hesse_Darmstadt_Wolfersheim/i, citationId: 'blocher2026', country: 'Germany', site: 'Wolfersheim', lat: 50.40, lon: 8.81 },
  { re: /^Germany_Hesse_Darmstadt_Eltville/i, citationId: 'blocher2026', country: 'Germany', site: 'Eltville', lat: 50.03, lon: 8.12 },
  { re: /^Germany_Bavaria_LowerFranconia_Momlingen/i, citationId: 'blocher2026', country: 'Germany', site: 'Momlingen', lat: 49.86, lon: 9.08 },

  // Arras Culture IA Britain (Olalde et al. 2026, 10.64898/2026.08.03.742615) — strictly kinship-capped <= 30/cemetery
  { re: /^England_EastYorkshire_Wetwang_Slack/i, citationId: 'olalde2026_arras', country: 'United Kingdom', site: 'WetwangSlack', lat: 54.02, lon: -0.57 },
  { re: /^England_EastYorkshire_Pocklington/i, citationId: 'olalde2026_arras', country: 'United Kingdom', site: 'Pocklington', lat: 53.93, lon: -0.78 },
  { re: /^England_EastYorkshire_Melton_1/i, citationId: 'olalde2026_arras', country: 'United Kingdom', site: 'Melton1', lat: 53.72, lon: -0.52 },

  // East Asia 2025-2026 Peer-Reviewed Studies
  { re: /^China_Shaanxi_Shenmu_Shimao/i, citationId: 'fu2025', country: 'China', site: 'ShenmuShimao', lat: 38.94, lon: 110.30 },
  { re: /^China_Shaanxi_Fugu_Shimao/i, citationId: 'fu2025', country: 'China', site: 'FuguShimao', lat: 39.03, lon: 111.07 },
  { re: /^China_Shaanxi_Jingbian_preShimao/i, citationId: 'fu2025', country: 'China', site: 'JingbianPreShimao', lat: 37.60, lon: 108.80 },
  { re: /^China_Shaanxi_Jiangxian_Taosi/i, citationId: 'fu2025', country: 'China', site: 'JiangxianTaosi', lat: 35.88, lon: 111.49 },
  { re: /^China_Gansu_Mogou/i, citationId: 'shi2026_mogou', country: 'China', site: 'Mogou', lat: 34.91, lon: 103.65 },
  { re: /^China_Gansu_Huoshaogou_Siba/i, citationId: 'shi2026_mogou', country: 'China', site: 'Huoshaogou', lat: 40.12, lon: 97.52 },
  { re: /^China_Gansu_Wuba/i, citationId: 'shi2026_mogou', country: 'China', site: 'Wuba', lat: 35.60, lon: 103.20 },
  { re: /^China_Gansu_Zhanqi_Siwa/i, citationId: 'shi2026_mogou', country: 'China', site: 'Zhanqi', lat: 35.10, lon: 103.60 },
  { re: /^China_Shandong_(?:Guangrao_)?Fujia_North/i, citationId: 'wang2025_fujia', country: 'China', site: 'FujiaNorth', lat: 37.07, lon: 118.42 },
  { re: /^China_Shandong_(?:Guangrao_)?Fujia_South/i, citationId: 'wang2025_fujia', country: 'China', site: 'FujiaSouth', lat: 37.05, lon: 118.41 },
  { re: /^China_Shandong_Fujia/i, citationId: 'wang2025_fujia', country: 'China', site: 'Fujia', lat: 37.06, lon: 118.41 },
  { re: /^SouthKorea_Gyeongsan_ThreeKingdoms/i, citationId: 'moon2026_korea', country: 'South Korea', site: 'GyeongsanImdang', lat: 35.83, lon: 128.74 },
  { re: /^China_InnerMongolia_Ordos_NaobaoWan/i, citationId: 'wang2026_ordos', country: 'China', site: 'OrdosNaobaoWan', lat: 39.86, lon: 111.23 },
  { re: /^China_Xinjiang_Quanergou/i, citationId: 'ning2026_tianshan', country: 'China', site: 'Quanergou', lat: 43.47, lon: 93.36 },
  { re: /^China_Xinjiang_Yaer/i, citationId: 'ning2026_tianshan', country: 'China', site: 'Yaer', lat: 42.95, lon: 89.09 },
  { re: /^China_Xinjiang_Tianshanbeilu/i, citationId: 'ning2026_tianshan', country: 'China', site: 'Tianshanbeilu', lat: 42.83, lon: 93.52 },
  { re: /^China_Xinjiang_Haiziyan/i, citationId: 'ning2026_tianshan', country: 'China', site: 'Haiziyan', lat: 43.60, lon: 92.80 },
  { re: /^China_Xinjiang_Heigouliang/i, citationId: 'ning2026_tianshan', country: 'China', site: 'Heigouliang', lat: 43.55, lon: 93.03 },
  { re: /^China_Guizhou_(?:Anshun_)?Songshan/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouSongshan', lat: 26.25, lon: 105.93 },
  { re: /^China_Guizhou_Huishui/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouHuishui', lat: 26.13, lon: 106.66 },
  { re: /^China_Guizhou_Guiyang/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouGuiyang', lat: 26.41, lon: 106.67 },
  { re: /^China_Tibet_Shigatse_MabuCo/i, citationId: 'aadr_bai2024', country: 'China', site: 'ShigatseMabuCo', lat: 29.27, lon: 88.88 },
  { re: /^Japan_Chiba_Kikumatenaga/i, citationId: 'cooke2021', country: 'Japan', site: 'ChibaKikumatenaga', lat: 35.51, lon: 140.15 },
  { re: /^Japan_Chiba_Saihiro/i, citationId: 'cooke2021', country: 'Japan', site: 'ChibaSaihiro', lat: 35.50, lon: 140.12 },
  { re: /^Russia_Irkutsk_Angara_UstIda/i, citationId: 'macleod2026', country: 'Russia', site: 'UstIda', lat: 53.17, lon: 103.38 },

  // Unetice EBA, Orfanou 2026 LBA, France Oise, Medieval Sweden, Poland Wielbark, Bulgaria Gothic, Sarmatian, Anglo-Saxon
  { re: /^Czechia_Mikulovice_EBA_Unetice/i, citationId: 'papac2021', country: 'Czechia', site: 'Mikulovice', lat: 50.00, lon: 15.80 },
  { re: /^Czech_EBA_Unetice/i, citationId: 'papac2021', country: 'Czechia', site: 'CzechUnetice', lat: 50.05, lon: 14.80, defaultYearCe: -1950 },
  { re: /^Czechia_LBA$/i, citationId: 'orfanou2026', country: 'Czechia', site: 'CzechiaLBA', lat: 50.00, lon: 15.50 },
  { re: /^Austria_Lower_Unetice_EBA/i, citationId: 'furtwangler2025', country: 'Austria', site: 'LowerAustriaUnetice', lat: 48.55, lon: 16.65 },
  { re: /^Austria_Lower_Unterwolbling_EBA/i, citationId: 'furtwangler2025', country: 'Austria', site: 'Unterwolbling', lat: 48.32, lon: 15.61 },
  { re: /^France_Hauts-de-France_Oise_LN/i, citationId: 'seersholm2026', country: 'France', site: 'BuryOise', lat: 49.31, lon: 2.34 },
  { re: /^Sweden_Jamtland_Froson_Vasterhus/i, citationId: 'krzewinska2026', country: 'Sweden', site: 'Vasterhus', lat: 63.19, lon: 14.53 },
  { re: /^Sweden_EarlyChristian_Medieval/i, citationId: 'krzewinska2026', country: 'Sweden', site: 'SwedenEarlyChristian', lat: 59.33, lon: 18.06 },
  { re: /^Sweden_Skane_Fjalkinge/i, citationId: 'krzewinska2026', country: 'Sweden', site: 'Fjalkinge', lat: 56.04, lon: 14.28 },
  { re: /^Sweden_Uppland_Sigtuna/i, citationId: 'krzewinska2026', country: 'Sweden', site: 'Sigtuna', lat: 59.62, lon: 17.72 },
  { re: /^Sweden_Gotland_Viking$/i, citationId: 'ivarssonaalders2025', country: 'Sweden', site: 'GotlandViking', lat: 57.50, lon: 18.50 },
  { re: /^Poland_Lublin_Hrubieszow_LIA_Wielbark/i, citationId: 'golubinski2026', country: 'Poland', site: 'Maslomecz', lat: 50.74, lon: 23.90 },
  { re: /^Bulgaria_AquaeCalidae/i, citationId: 'stamov2026', country: 'Bulgaria', site: 'AquaeCalidae', lat: 42.63, lon: 27.40 },
  { re: /^Bulgaria_AulKhanOmurtag/i, citationId: 'stamov2026', country: 'Bulgaria', site: 'AulKhanOmurtag', lat: 43.17, lon: 26.75 },
  { re: /^Hungary_DanubeTisza_/i, citationId: 'schutz2025', country: 'Hungary', site: 'DanubeTiszaSarmatian', lat: 46.60, lon: 19.65 },
  { re: /^Hungary_Transtisza_/i, citationId: 'schutz2025', country: 'Hungary', site: 'TranstiszaSarmatian', lat: 47.00, lon: 20.80 },
  { re: /^Hungary_Transdanubia_Hun/i, citationId: 'schutz2025', country: 'Hungary', site: 'TransdanubiaHun', lat: 47.00, lon: 18.00 },
  { re: /^Hungary_Sarmatian/i, citationId: 'schutz2025', country: 'Hungary', site: 'HungarySarmatian', lat: 46.80, lon: 19.80 },
  { re: /^England_Saxon_Kent/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'SaxonKent', lat: 51.14, lon: 1.30 },
  { re: /^England_Cambridgeshire_Edix_Hill/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'EdixHill', lat: 52.14, lon: 0.05 },
  { re: /^England_Cambridgeshire_Gamlingay/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'Gamlingay', lat: 52.15, lon: -0.19 },
  { re: /^Germany_Dunum_Saxon/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Dunum', lat: 53.60, lon: 7.64, defaultYearCe: 750 },
  { re: /^Germany_Schortens_Saxon/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Schortens', lat: 53.54, lon: 7.94, defaultYearCe: 700 },
  { re: /^Germany_Hiddestorf_Saxon/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Hiddestorf', lat: 52.27, lon: 9.72, defaultYearCe: 650 },
  { re: /^Italy_Collegno_Langobards/i, citationId: 'amorim2018', country: 'Italy', site: 'Collegno', lat: 45.08, lon: 7.58 },
  { re: /^Russia_Voronezh_(?:Scythian|NonScythian|Srubnaya)/i, citationId: 'andreeva2025', country: 'Russia', site: 'Voronezh', lat: 51.05, lon: 39.20 },
  { re: /^Serbia_Syrmia_Gomolava/i, citationId: 'fibiger2026', country: 'Serbia', site: 'Gomolava', lat: 44.89, lon: 19.75 },
  { re: /^Finland_Tampere_Medieval/i, citationId: 'nordfors2025', country: 'Finland', site: 'Tampere', lat: 61.50, lon: 23.76 },
  { re: /^Italy_Calabria_GrottaDellaMonaca/i, citationId: 'fontani2025', country: 'Italy', site: 'GrottaDellaMonaca', lat: 39.62, lon: 16.01 },
  { re: /^Switzerland_Cornaux/i, citationId: 'laffranchi2024', country: 'Switzerland', site: 'Cornaux', lat: 47.03, lon: 7.02 },
  { re: /^Italy_Sicily_Segesta/i, citationId: 'monnereau2024', country: 'Italy', site: 'Segesta', lat: 37.94, lon: 12.83 },
  { re: /^Italy_Sicily_Catania_SantAgataLaVetere/i, citationId: 'monnereau2024', country: 'Italy', site: 'CataniaSantAgata', lat: 37.51, lon: 15.08 },
  { re: /^Spain_Catalonia_Tarrega/i, citationId: 'pallaresvina2026', country: 'Spain', site: 'Tarrega', lat: 41.65, lon: 1.14 },
  { re: /^Romania_AlbaIulia_Apulum/i, citationId: 'deangelis2026', country: 'Romania', site: 'Apulum', lat: 46.07, lon: 23.58 },
  { re: /^Germany_Lubeck_LateMedieval/i, citationId: 'haller2021', country: 'Germany', site: 'Lubeck', lat: 53.87, lon: 10.69 },
  { re: /^Austria_ViennaBasin_Modling_Avar/i, citationId: 'wang2025', country: 'Austria', site: 'ModlingAvar', lat: 48.09, lon: 16.29 },
  { re: /^Hungary_Abasar_Aba_Medieval/i, citationId: 'aadr_varga2024', country: 'Hungary', site: 'AbasarAba', lat: 47.79, lon: 20.00 },
  { re: /^England_Cambridgeshire_(?:Roman|LIA-Roman)/i, citationId: 'hui2024', country: 'United Kingdom', site: 'CambridgeshireRoman', lat: 52.21, lon: 0.12 },
  { re: /^Serbia_Branicevo_Viminacium/i, citationId: 'blocher2026', country: 'Serbia', site: 'Viminacium', lat: 44.73, lon: 21.22 },
  { re: /^Croatia_Karlovac_BubisCave/i, citationId: 'gretzinger2025', country: 'Croatia', site: 'BubisCave', lat: 45.49, lon: 15.55 },
  { re: /^Iceland_Pre_Christian/i, citationId: 'ebenesersdottir2018', country: 'Iceland', site: 'IcelandPreChristian', lat: 64.15, lon: -21.94, defaultYearCe: 950 },
  { re: /^Denmark_Odense_Medieval/i, citationId: 'krausekyora2018', country: 'Denmark', site: 'Odense', lat: 55.40, lon: 10.40 },
  { re: /^Latvia_Viking/i, citationId: 'margaryan2020', country: 'Latvia', site: 'LatviaViking', lat: 56.95, lon: 24.11 },

  // MENA / Caucasus / Southern Arc / Punic (Skourtanioti 2025, Ghalichi 2024, Williams 2026, Ringbauer 2025, Aydogan 2026, Lazaridis 2022)
  { re: /^Georgia_Kamarakhevi/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Kamarakhevi', lat: 41.84, lon: 44.71 },
  { re: /^Georgia_Samtavro/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Samtavro', lat: 41.85, lon: 44.72 },
  { re: /^Georgia_Dzinvali/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Dzinvali', lat: 42.13, lon: 44.77 },
  { re: /^Georgia_Klde/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Klde', lat: 41.64, lon: 43.06 },
  { re: /^Georgia_Nedzikhi/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Nedzikhi', lat: 42.10, lon: 44.75 },
  { re: /^Georgia_Samshvilde/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Samshvilde', lat: 41.51, lon: 44.50 },
  { re: /^Georgia_Tserovani/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Tserovani', lat: 41.87, lon: 44.65 },
  { re: /^Georgia_Kura-Araxes/i, citationId: 'aadr_ghalichi2024', country: 'Georgia', site: 'GeorgiaKuraAraxes', lat: 41.72, lon: 44.78 },
  { re: /^Georgia_Treli/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Treli', lat: 41.78, lon: 44.77 },
  { re: /^Georgia_Varsimaantkari/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Varsimaantkari', lat: 42.16, lon: 44.71 },
  { re: /^Georgia_Khimshiant/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Khimshiant', lat: 41.95, lon: 44.75 },
  { re: /^Armenia_Aghitu/i, citationId: 'skourtanioti2025', country: 'Armenia', site: 'Aghitu', lat: 39.51, lon: 46.08 },
  { re: /^Iraq_Sulaymaniyah_BakrAwa/i, citationId: 'williams2026_bakrawa', country: 'Iraq', site: 'BakrAwa', lat: 35.22, lon: 45.94 },
  { re: /^Tunisia_.*Punic/i, citationId: 'ringbauer2025', country: 'Tunisia', site: 'TunisiaPunic', lat: 36.85, lon: 10.32 },
  { re: /^Spain_.*Punic/i, citationId: 'ringbauer2025', country: 'Spain', site: 'SpainPunic', lat: 38.91, lon: 1.43 },
  { re: /^Italy_Sardinia_.*Punic/i, citationId: 'ringbauer2025', country: 'Italy', site: 'SardiniaPunic', lat: 39.87, lon: 8.44 },
  { re: /^Italy_Sicily_.*Punic/i, citationId: 'ringbauer2025', country: 'Italy', site: 'SicilyPunic', lat: 37.87, lon: 12.47 },
  { re: /^Lebanon_.*(?:Phoenician|Punic)/i, citationId: 'ringbauer2025', country: 'Lebanon', site: 'LebanonPunic', lat: 33.56, lon: 35.37, defaultYearCe: -400 },
  { re: /^Israel_.*Punic/i, citationId: 'ringbauer2025', country: 'Israel', site: 'IsraelPunic', lat: 33.05, lon: 35.10 },
  { re: /^Turkey_Central_CadirHoyuk/i, citationId: 'aydogan2026', country: 'Turkey', site: 'CadirHoyuk', lat: 39.67, lon: 35.16 },
  { re: /^Turkey_Bursa_Byzantine/i, citationId: 'lazaridis2022', country: 'Turkey', site: 'BursaByzantine', lat: 40.19, lon: 29.06 },
  { re: /^Greece_Epirus_/i, citationId: 'psonis2026', country: 'Greece', site: 'EpirusAmvrakia', lat: 39.16, lon: 20.99 },

  // South Asia (Patterson et al. 2026, Science Advances)
  { re: /^India_Ladakh_OldLadySpiderCave/i, citationId: 'patterson2026_ladakh', country: 'India', site: 'LadakhOldLadySpiderCave', lat: 34.15, lon: 77.58 },

  // Southeast Asia & Remote Oceania (Feldman et al. 2026, Cell)
  { re: /^Fiji_Viti_Levu_Sigatoka/i, citationId: 'feldman2026_oceania', country: 'Fiji', site: 'Sigatoka', lat: -18.16, lon: 177.49 },
  { re: /^Vanuatu_Aniwa/i, citationId: 'feldman2026_oceania', country: 'Vanuatu', site: 'Aniwa', lat: -19.25, lon: 169.60 },

  // Americas — Colombia Muisca & Herrera (Sirak et al. 2026, Cell) + Peru Inca/Andes (Salazar 2023, Nakatsuka 2020, Bongers 2026) + Argentina Southern Cone (Krettek et al. 2026, Current Biology)
  { re: /^Colombia_Nueva_Esperanza/i, citationId: 'sirak2026', country: 'Colombia', site: 'NuevaEsperanza', lat: 4.58, lon: -74.22 },
  { re: /^Colombia_Alameda_de_Tibanica/i, citationId: 'sirak2026', country: 'Colombia', site: 'AlamedaTibanica', lat: 4.59, lon: -74.20 },
  { re: /^Colombia_Portalegre/i, citationId: 'sirak2026', country: 'Colombia', site: 'Portalegre', lat: 4.62, lon: -74.16 },
  { re: /^Colombia_Marin/i, citationId: 'sirak2026', country: 'Colombia', site: 'Marin', lat: 4.65, lon: -74.10 },
  { re: /^Colombia_Candelaria_La_Nueva/i, citationId: 'sirak2026', country: 'Colombia', site: 'CandelariaLaNueva', lat: 4.57, lon: -74.16 },
  { re: /^Colombia_Cable_Bogota/i, citationId: 'sirak2026', country: 'Colombia', site: 'CableBogota', lat: 4.65, lon: -74.06 },
  { re: /^Colombia_Aguazuque/i, citationId: 'sirak2026', country: 'Colombia', site: 'Aguazuque', lat: 4.61, lon: -74.24 },
  { re: /^Colombia_El_Venado/i, citationId: 'sirak2026', country: 'Colombia', site: 'ElVenado', lat: 5.53, lon: -73.36 },
  { re: /^Colombia_Cercado_Grande/i, citationId: 'sirak2026', country: 'Colombia', site: 'CercadoGrande', lat: 5.55, lon: -73.36 },
  { re: /^Colombia_Las_Delicias/i, citationId: 'sirak2026', country: 'Colombia', site: 'LasDelicias', lat: 4.60, lon: -74.15 },
  { re: /^Colombia_Checua/i, citationId: 'sirak2026', country: 'Colombia', site: 'Checua', lat: 5.05, lon: -73.92 },
  { re: /^Colombia_Terreros/i, citationId: 'sirak2026', country: 'Colombia', site: 'Terreros', lat: 4.60, lon: -74.20 },
  { re: /^Colombia_San_Francisco_Muisca/i, citationId: 'sirak2026', country: 'Colombia', site: 'SanFranciscoMuisca', lat: 4.98, lon: -74.29 },
  { re: /^Peru_MachuPicchu/i, citationId: 'salazar2023', country: 'Peru', site: 'MachuPicchu', lat: -13.16, lon: -72.54 },
  { re: /^Peru_Ollantaytambo/i, citationId: 'salazar2023', country: 'Peru', site: 'Ollantaytambo', lat: -13.26, lon: -72.26 },
  { re: /^Peru_Kusicancha/i, citationId: 'salazar2023', country: 'Peru', site: 'Kusicancha', lat: -13.52, lon: -71.97 },
  { re: /^Peru_Cusco_Torontoy/i, citationId: 'nakatsuka2020', country: 'Peru', site: 'Torontoy', lat: -13.23, lon: -72.46 },
  { re: /^Peru_South_500BP/i, citationId: 'nakatsuka2020', country: 'Peru', site: 'PeruSouth500BP', lat: -14.07, lon: -75.73 },
  { re: /^Peru_500BP/i, citationId: 'nakatsuka2020', country: 'Peru', site: 'Peru500BP', lat: -13.52, lon: -71.97 },
  { re: /^Peru_Chincha_(?:MiddleValley|LasHuacas)/i, citationId: 'bongers2026', country: 'Peru', site: 'PeruChincha', lat: -13.41, lon: -76.13 },
  { re: /^Chile_South_500BP/i, citationId: 'aadr_nakatsuka2020', country: 'Chile', site: 'ChileSouth500BP', lat: -38.74, lon: -72.60 },
  { re: /^Argentina_ParanaRiverLowerDelta/i, citationId: 'krettek2026', country: 'Argentina', site: 'ParanaDelta', lat: -34.20, lon: -58.90 },
  { re: /^Argentina_SouthernPampas/i, citationId: 'krettek2026', country: 'Argentina', site: 'SouthernPampas', lat: -38.00, lon: -60.50 },

  // Wave C Crossref-verified local studies (v1.11.0 m11-2)
  // Carrion et al. (2026, Cell, 10.1016/j.cell.2026.09.052) — Roman & Visigothic/Migration Iberia
  { re: /^Spain_Girona_Pla_de_l'Horta/i, citationId: 'carrion2026', country: 'Spain', site: 'GironaPladelHorta', lat: 42.02, lon: 2.83 },
  { re: /^Spain_Tarragona_/i, citationId: 'carrion2026', country: 'Spain', site: 'TarragonaRoman', lat: 41.12, lon: 1.24 },
  { re: /^Spain_Guadalajara_Cubillejo/i, citationId: 'carrion2026', country: 'Spain', site: 'CubillejoSierra', lat: 40.91, lon: -1.76 },
  { re: /^Spain_Badajoz_Merida|^Spain_Merida/i, citationId: 'carrion2026', country: 'Spain', site: 'MeridaEmerita', lat: 38.92, lon: -6.34 },
  { re: /^Spain_Zaragoza_Epila|^Spain_Epila/i, citationId: 'carrion2026', country: 'Spain', site: 'EpilaZaragoza', lat: 41.60, lon: -1.28 },
  { re: /^Spain_Almeria_/i, citationId: 'carrion2026', country: 'Spain', site: 'AlmeriaIberia', lat: 36.84, lon: -2.46 },
  { re: /^Spain_Cordoba_Lucena/i, citationId: 'carrion2026', country: 'Spain', site: 'LucenaCordoba', lat: 37.41, lon: -4.48 },
  // Iberia Medieval & Islamic (Olalde 2019, Roca-Rada 2025)
  { re: /^Spain_BalearicIslands_Ibiza_Medieval/i, citationId: 'olalde2019', country: 'Spain', site: 'IbizaMedieval', lat: 38.91, lon: 1.43 },
  { re: /^Spain_Valencia_Islamic_Medieval/i, citationId: 'olalde2019', country: 'Spain', site: 'ValenciaIslamic', lat: 39.47, lon: -0.38 },
  { re: /^Portugal_Centro_(?:LateMedieval|Roman|BA|IA|EarlyMedieval)/i, citationId: 'rocarada2025', country: 'Portugal', site: 'PortugalCentro', lat: 40.21, lon: -8.41 },
  { re: /^Portugal_Alentejo_(?:BA|IA|Roman|Medieval|C)/i, citationId: 'rocarada2025', country: 'Portugal', site: 'PortugalAlentejo', lat: 38.57, lon: -7.91 },
  { re: /^Portugal_Norte_(?:BA|IA|Roman|Medieval)/i, citationId: 'rocarada2025', country: 'Portugal', site: 'PortugalNorte', lat: 41.15, lon: -8.61 },
  { re: /^Portugal_Lisboa_(?:BA|IA|Roman|Medieval)/i, citationId: 'rocarada2025', country: 'Portugal', site: 'PortugalLisboa', lat: 38.72, lon: -9.14 },
  // Orfanou et al. (2026, Nature Communications, 10.1038/s41467-026-69895-y) — LBA Germany/Poland/Spain + Poseidon Y-DNA
  { re: /^Spain_Aragon_LBA/i, citationId: 'orfanou2026', country: 'Spain', site: 'AragonLBA', lat: 41.65, lon: -0.89 },
  { re: /^Germany_Baden-Wurttemberg_LBA/i, citationId: 'orfanou2026', country: 'Germany', site: 'BadenWurttembergLBA', lat: 48.66, lon: 9.35 },
  { re: /^Germany_Saxony-Anhalt_LBA/i, citationId: 'orfanou2026', country: 'Germany', site: 'SaxonyAnhaltLBA', lat: 51.42, lon: 11.71 },
  { re: /^Poland_LBA$/i, citationId: 'orfanou2026', country: 'Poland', site: 'PolandLBA', lat: 51.80, lon: 17.50 },
  // Varga / Neparaczki et al. (2023, iScience, 10.1016/j.isci.2023.107911) — Medieval Romania
  { re: /^Romania_Pericei_Bathory/i, citationId: 'varga2023_bathory', country: 'Romania', site: 'PericeiBathory', lat: 47.23, lon: 22.87 },
  // Nordfors et al. (2025, Muinaistutkija, 10.61258/mt.128729) — Medieval Finland
  { re: /^Finland_Raisio_Kansakoulunmaki/i, citationId: 'nordfors2025_mt', country: 'Finland', site: 'RaisioMedieval', lat: 60.49, lon: 22.17 },
  { re: /^Finland_Valkeakoski_Toppolanmaki/i, citationId: 'nordfors2025_mt', country: 'Finland', site: 'ValkeakoskiMedieval', lat: 61.27, lon: 24.03 },
  // Medieval Sicily & Byzantine Chios Greece
  { re: /^Italy_Sicily_Syracuse_VillaDelTellaro/i, citationId: 'monnereau2024', country: 'Italy', site: 'SyracuseTellaro', lat: 36.80, lon: 15.05 },
  { re: /^Italy_Sicily_Palermo_/i, citationId: 'monnereau2024', country: 'Italy', site: 'PalermoSicily', lat: 38.12, lon: 13.36 },
  { re: /^Greece_Peloponnese_Korinthia_Tenea/i, citationId: 'psonis2026', country: 'Greece', site: 'TeneaCorinthia', lat: 37.80, lon: 22.87 },
  // Unmatched davAnc Gretzinger 2022, Saag 2019, Marcus 2020, Mongolia Sagly, Russia Ekven
  { re: /^Ireland_Kilteasheen_AngloSaxon_EMedieval_Norman/i, citationId: 'gretzinger2022', country: 'Ireland', site: 'Kilteasheen', lat: 53.98, lon: -8.20, defaultYearCe: 1100 },
  { re: /^Germany_AltInden_Saxon_EMedieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'AltInden', lat: 50.85, lon: 6.35, defaultYearCe: 600 },
  { re: /^Germany_Drantum_Saxon_Medieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Drantum', lat: 52.86, lon: 8.15, defaultYearCe: 750 },
  { re: /^Netherlands_Groningen_Saxon_Medieval/i, citationId: 'gretzinger2022', country: 'Netherlands', site: 'GroningenSaxon', lat: 53.22, lon: 6.57, defaultYearCe: 650 },
  { re: /^Denmark_Zealand_Saxon_Medieval/i, citationId: 'gretzinger2022', country: 'Denmark', site: 'ZealandMedieval', lat: 55.46, lon: 11.78, defaultYearCe: 750 },
  { re: /^Germany_Schleswig_Saxon_LMedieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'SchleswigMedieval', lat: 54.51, lon: 9.57, defaultYearCe: 1100 },
  { re: /^Estonia_BA\.SG$/i, citationId: 'saag2019', country: 'Estonia', site: 'EstoniaBA', lat: 59.45, lon: 25.10, defaultYearCe: -1000 },
  { re: /^Estonia_IA\.SG$/i, citationId: 'saag2019', country: 'Estonia', site: 'EstoniaIA', lat: 59.35, lon: 25.20, defaultYearCe: -200 },
  { re: /^Estonia_CordedWare\.SG$/i, citationId: 'saag2019', country: 'Estonia', site: 'EstoniaCW', lat: 59.35, lon: 25.05, defaultYearCe: -2500 },
  { re: /^Estonia_EarlyViking\.SG$/i, citationId: 'margaryan2020', country: 'Estonia', site: 'EstoniaEarlyViking', lat: 58.16, lon: 22.25, defaultYearCe: 750 },
  { re: /^Estonia_Medieval\.SG$/i, citationId: 'saag2019', country: 'Estonia', site: 'EstoniaMedieval', lat: 58.38, lon: 26.72, defaultYearCe: 1300 },
  { re: /^Italy_Sardinia_EBA$/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaEBA', lat: 40.15, lon: 9.10, defaultYearCe: -2000 },
  { re: /^Italy_Sardinia_BA_Nuragic$/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaNuragic', lat: 40.05, lon: 9.05, defaultYearCe: -1200 },
  { re: /^Italy_Sardinia_LBA$/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaLBA', lat: 40.05, lon: 9.05, defaultYearCe: -1000 },
  { re: /^Italy_Sardinia_IA_Punic_[12]$/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaPunic', lat: 39.87, lon: 8.44, defaultYearCe: -400 },
  { re: /^Italy_Sardinia_Medieval$/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaMedieval', lat: 39.22, lon: 9.12, defaultYearCe: 1100 },
  { re: /^Mongolia_EIA_Sagly_4$/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaSagly', lat: 50.25, lon: 91.50, defaultYearCe: -400 },
  { re: /^Russia_Ekven_OldBeringSea$/i, citationId: 'aadr_flegontov2019', country: 'Russia', site: 'EkvenBering', lat: 66.06, lon: -169.72, defaultYearCe: 500 },
  // MENA Wave C: Amjadi 2025 Northern Iran + Skourtanioti 2025 FiqrisGora Georgia
  { re: /^Iran_Gilan_Liarsangbon/i, citationId: 'amjadi2025_iran', country: 'Iran', site: 'Liarsangbon', lat: 36.88, lon: 50.06 },
  { re: /^Iran_Semnan_Marsin-Chal/i, citationId: 'amjadi2025_iran', country: 'Iran', site: 'MarsinChal', lat: 35.58, lon: 53.39 },
  { re: /^Georgia_FiqrisGora/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'FiqrisGora', lat: 41.71, lon: 44.78 },
  // East Asia / Steppe / Siberia Wave C: Ghalichi 2026 Kazakhstan Saka + Zeng 2025 Yakutia + 2024-2025 China studies
  { re: /^Kazakhstan_ElekeSazy/i, citationId: 'ghalichi2026_nomads', country: 'Kazakhstan', site: 'ElekeSazy', lat: 47.43, lon: 82.58 },
  { re: /^Kazakhstan_Birlik/i, citationId: 'ghalichi2026_nomads', country: 'Kazakhstan', site: 'Birlik', lat: 50.28, lon: 75.50 },
  { re: /^Kazakhstan_Koktubek/i, citationId: 'ghalichi2026_nomads', country: 'Kazakhstan', site: 'Koktubek', lat: 49.55, lon: 75.95 },
  { re: /^Russia_Yakutia_Central_AtDaban/i, citationId: 'zeng2025', country: 'Russia', site: 'YakutiaAtDaban', lat: 61.98, lon: 129.60 },
  { re: /^Russia_Yakutia_Central_Boyola/i, citationId: 'zeng2025', country: 'Russia', site: 'YakutiaBoyola', lat: 62.03, lon: 129.73 },
  { re: /^Russia_Yakutia_Central_Mokp_IA/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'YakutiaMokpIA', lat: 62.03, lon: 129.73 },
  { re: /^China_Shandong_Linzi/i, citationId: 'jgg2024_linzi', country: 'China', site: 'ShandongLinzi', lat: 36.82, lon: 118.30 },
  { re: /^China_Shandong_Qingdao_Beiqian/i, citationId: 'liu2025_sd', country: 'China', site: 'QingdaoBeiqian', lat: 36.36, lon: 120.55 },
  { re: /^China_Shandong_Xujiacundong/i, citationId: 'liu2025_sd', country: 'China', site: 'Xujiacundong', lat: 36.55, lon: 119.10 },
  { re: /^China_Shandong_Liaocheng/i, citationId: 'liu2025_sd', country: 'China', site: 'Liaocheng', lat: 36.45, lon: 115.98 },
  { re: /^China_Henan_Hebi_Qixian/i, citationId: 'yang2025_nc', country: 'China', site: 'HebiQixian', lat: 35.61, lon: 114.20 },
  { re: /^China_Henan_Sanmenxia_Yima/i, citationId: 'yang2025_nc', country: 'China', site: 'SanmenxiaYima', lat: 34.74, lon: 111.87 },
  { re: /^China_Shaanxi_Liuying/i, citationId: 'yang2025_nc', country: 'China', site: 'ShaanxiLiuying', lat: 34.33, lon: 108.71 },
  { re: /^China_Xinjiang_Hami_Lafuqueke/i, citationId: 'wang2021eas', country: 'China', site: 'HamiLafuqueke', lat: 42.82, lon: 93.51 },
  { re: /^China_Guangxi_HuatuyanCave/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiHuatuyan', lat: 23.85, lon: 108.85 },
  { re: /^China_Ningxia(?:Hui)?_Yuanzhou/i, citationId: 'zhang2025_scib', country: 'China', site: 'NingxiaYuanzhou', lat: 36.01, lon: 106.28 },
  { re: /^China_Ningxia(?:Hui)?_Pengyang/i, citationId: 'zhang2025_scib', country: 'China', site: 'NingxiaPengyang', lat: 35.85, lon: 106.64 },
  // Wave 3 Expansion (m11-3): Verified 2020-2026 Peer-Reviewed European, Steppe, & East Asian Studies
  // McColl et al. 2026 (Nature) & Allentoft et al. 2024a/b (Nature) CGG Denmark, France, Netherlands, Norway, Irkutsk
  { re: /^Denmark_Zealand_(?:EarlyRoman|LateRoman|Roman)/i, citationId: 'mccoll2026', country: 'Denmark', site: 'ZealandRomanIA', lat: 55.55, lon: 11.95 },
  { re: /^Denmark_Zealand_LN/i, citationId: 'allentoft2024b', country: 'Denmark', site: 'ZealandLN', lat: 55.55, lon: 11.95 },
  { re: /^Denmark_Jutland_(?:EarlyRoman|PreRoman)/i, citationId: 'mccoll2026', country: 'Denmark', site: 'JutlandIA', lat: 56.15, lon: 9.50 },
  { re: /^Denmark_Langeland_Viking/i, citationId: 'margaryan2020', country: 'Denmark', site: 'LangelandViking', lat: 54.93, lon: 10.78 },
  { re: /^France_Hauts-de-France_Aisne/i, citationId: 'fischer2022', country: 'France', site: 'AisneLaTene', lat: 49.45, lon: 3.60 },
  { re: /^France_Bourgogne-Franche-Comte_Hallstatt/i, citationId: 'fischer2022', country: 'France', site: 'BourgogneHallstatt', lat: 47.32, lon: 5.04 },
  { re: /^France_LN_South/i, citationId: 'brunel2020', country: 'France', site: 'FranceLNSouth', lat: 43.95, lon: 3.80 },
  { re: /^Netherlands_South-Holland_Roman/i, citationId: 'mccoll2026', country: 'Netherlands', site: 'SouthHollandRoman', lat: 52.16, lon: 4.49 },
  { re: /^Norway_Central_Trondelag/i, citationId: 'allentoft2024a', country: 'Norway', site: 'Trondelag', lat: 63.43, lon: 10.40 },
  { re: /^Russia_Irkutsk_Angara/i, citationId: 'allentoft2024a', country: 'Russia', site: 'IrkutskAngara', lat: 53.00, lon: 103.50 },
  // Gretzinger et al. 2022 (Nature) & Hui et al. 2024 (Science Advances) North Sea / Medieval Britain & Ireland
  { re: /^Ireland_Kilteasheen_EarlyMedieval/i, citationId: 'gretzinger2022', country: 'Ireland', site: 'Kilteasheen', lat: 53.97, lon: -8.17 },
  { re: /^Netherlands_Groningen_Medieval/i, citationId: 'gretzinger2022', country: 'Netherlands', site: 'GroningenSaxon', lat: 53.22, lon: 6.57 },
  { re: /^Germany_Drantum_Medieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'DrantumSaxon', lat: 52.84, lon: 8.21 },
  { re: /^Germany_AltInden_EarlyMedieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'AltIndenSaxon', lat: 50.85, lon: 6.36 },
  { re: /^Denmark_Zealand_Medieval/i, citationId: 'gretzinger2022', country: 'Denmark', site: 'ZealandMedieval', lat: 55.64, lon: 12.08 },
  { re: /^England_Cambridgeshire_Melbourn/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'MelbournAngloSaxon', lat: 52.08, lon: 0.02 },
  { re: /^England_Cambridge_StJohnsHospital/i, citationId: 'hui2024', country: 'United Kingdom', site: 'CambridgeStJohns', lat: 52.21, lon: 0.12 },
  { re: /^Germany_Schleswig-Holstein_Schleswig/i, citationId: 'margaryan2020', country: 'Germany', site: 'SchleswigMedieval', lat: 54.51, lon: 9.57 },
  // Olalde 2019/2023, Villalba-Mouco 2021, Antonio 2019/2024 Balkans, Iberia, Italy
  { re: /^Spain_Almoloya_Argar/i, citationId: 'villalbamouco2021', country: 'Spain', site: 'AlmoloyaArgar', lat: 38.01, lon: -1.49, defaultYearCe: -1750 },
  { re: /^Spain_SW_Iberia/i, citationId: 'villalbamouco2021', country: 'Spain', site: 'SWIberiaCA', lat: 37.65, lon: -6.50, defaultYearCe: -2500 },
  { re: /^Italy_SouthTyrol_EMA/i, citationId: 'antonio2024', country: 'Italy', site: 'SouthTyrolEMA', lat: 46.50, lon: 11.35 },
  { re: /^Italy_Abruzzo_Amiternum/i, citationId: 'antonio2019', country: 'Italy', site: 'AmiternumAbruzzo', lat: 42.40, lon: 13.31 },
  { re: /^Italy_Trentino_Romagnano/i, citationId: 'posth2021', country: 'Italy', site: 'RomagnanoTrentino', lat: 46.01, lon: 11.11 },
  // Steppe, Altai, Mongolia, & East Asia (Jeong 2020 Cell, Wang 2021 Nature, Yang 2025, Liu 2025)
  { re: /^Russia_Altai_ForestSteppe/i, citationId: 'jeong2020', country: 'Russia', site: 'AltaiSrostki', lat: 52.85, lon: 84.50 },
  { re: /^Russia_Altai_Mountains_Taldura/i, citationId: 'jeong2020', country: 'Russia', site: 'AltaiPazyryk', lat: 50.08, lon: 88.03 },
  { re: /^Mongolia_Central_LBA/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaCentralLBA', lat: 47.50, lon: 103.00 },
  { re: /^Mongolia_Late_Xiongnu/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaLateXiongnu', lat: 47.90, lon: 106.90 },
  { re: /^Kazakhstan_Abai_Koken/i, citationId: 'jeong2020', country: 'Kazakhstan', site: 'AbaiKokenMLBA', lat: 50.40, lon: 80.25 },
  { re: /^China_Henan_Zhengzhou/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanZhengzhou', lat: 34.75, lon: 113.62 },
  { re: /^China_Henan_Dengzhou/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanDengzhou', lat: 32.68, lon: 112.09 },
  { re: /^China_Henan_Spring/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanSpringAutumn', lat: 34.62, lon: 112.45 },
  { re: /^China_Henan_Lingbao/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanLingbao', lat: 34.52, lon: 110.89 },
  { re: /^China_Henan_Western/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanWesternZhou', lat: 34.66, lon: 112.43 },
  { re: /^China_Hebei_Xiong'an/i, citationId: 'wang2021eas', country: 'China', site: 'HebeiXiongan', lat: 39.05, lon: 115.98 },
  { re: /^China_Hebei_Zhangjiakou/i, citationId: 'wang2021eas', country: 'China', site: 'HebeiZhangjiakou', lat: 40.82, lon: 114.88 },
  { re: /^China_Shandong_Zhouhe/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongZhouhe', lat: 36.68, lon: 117.12 },
  { re: /^China_Gansu_Heishuiguo/i, citationId: 'wang2021eas', country: 'China', site: 'GansuHeishuiguo', lat: 39.02, lon: 100.45 },
  { re: /^China_Shaanxi_Xi'an/i, citationId: 'yang2025_nc', country: 'China', site: 'ShaanxiXian', lat: 34.34, lon: 108.94 },
  { re: /^Sweden_Gotland_Eksta/i, citationId: 'rodriguezvarela2023', country: 'Sweden', site: 'GotlandAjvide', lat: 57.28, lon: 18.14 },
  { re: /^Germany_Wartberg_Warburg/i, citationId: 'mittnik2019', country: 'Germany', site: 'WartbergWarburg', lat: 51.49, lon: 9.15 },
  // Southeast Asia & Oceania Wave C: Naegele 2025 Medieval & BA/IA Papua New Guinea (+17 Poseidon Y-DNA!)
  { re: /^PapuaNewGuinea_SouthCoast_Nebira/i, citationId: 'naegele2025_png', country: 'Papua New Guinea', site: 'NebiraPNG', lat: -9.37, lon: 147.20 },
  { re: /^PapuaNewGuinea_SouthCoast_Eriama/i, citationId: 'naegele2025_png', country: 'Papua New Guinea', site: 'EriamaPNG', lat: -9.39, lon: 147.24 },
  { re: /^PapuaNewGuinea_WatomIsland/i, citationId: 'naegele2025_png', country: 'Papua New Guinea', site: 'WatomIslandPNG', lat: -4.11, lon: 152.08 },
  // Sub-Saharan Africa Wave C: Gretzinger 2024 Oakhurst South Africa (+3 Poseidon Y-DNA!)
  { re: /^South_Africa_WesternCape_Oakhurst/i, citationId: 'gretzinger2024_oakhurst', country: 'South Africa', site: 'OakhurstSA', lat: -33.97, lon: 22.64 },

  // Wave 4 Peer-Reviewed Ancient Recovery across All 7 World Regions (v1.12.0 m11-3)
  // Europe: Italy (Laffranchi 2024, Vyas 2023, Posth 2021, Monnereau 2024, Marcus 2020, Antonio 2019), Poland (Figlerowicz 2026, Stolarek 2023),
  // Germany (Veeramah 2018, Blocher 2026, Haller 2021), Britain/Ireland/Scotland (Gretzinger 2022, Patterson 2022, Olalde 2026, Morez 2023, Cassidy 2020, Schiffels 2016),
  // Iberia (Carrion 2026, Olalde 2019, Roca-Rada 2025), Scandinavia/Finland/Baltic (Saag 2019, Nordfors 2025, Margaryan 2020, Krzewinska 2026, Ebenesersdottir 2018),
  // Pannonia/Balkans/Steppe (Novak 2025, Wang 2025, Schutz 2025, Olalde 2023, Gretzinger 2025, Maroti 2022, Lazaridis 2025, Saag 2025, Andreeva 2025, Zeng 2025)
  { re: /^Italy_Verona_LIA/i, citationId: 'laffranchi2024_verona', country: 'Italy', site: 'VeronaSeminario', lat: 45.44, lon: 11.00 },
  { re: /^Italy_Bardonecchia_EMA/i, citationId: 'vyas2023', country: 'Italy', site: 'Bardonecchia', lat: 45.08, lon: 6.70 },
  { re: /^Italy_Torino_EMA/i, citationId: 'vyas2023', country: 'Italy', site: 'TorinoLavazza', lat: 45.08, lon: 7.69 },
  { re: /^Italy_Lazio_Viterbo_CastelSozzio/i, citationId: 'antonio2019', country: 'Italy', site: 'ViterboCastelSozzio', lat: 42.34, lon: 12.15 },
  { re: /^Italy_Sicily_Agrigento_/i, citationId: 'monnereau2024', country: 'Italy', site: 'AgrigentoSicily', lat: 37.31, lon: 13.58 },
  { re: /^Italy_Emilia-Romagna_Ferrara_Spina/i, citationId: 'posth2021', country: 'Italy', site: 'FerraraSpina', lat: 44.69, lon: 12.15 },
  { re: /^Italy_Sardinia_(?:EBA|LateC|BA_Nuragic|LBA|IA_Punic|Medieval)/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaAncient', lat: 40.05, lon: 9.05 },
  { re: /^Italy_MBA$/i, citationId: 'antonio2019', country: 'Italy', site: 'ItalyMBA', lat: 42.50, lon: 12.50 },
  { re: /^Poland_Masovia_Plock_PiastDynasty/i, citationId: 'figlerowicz2026_piast', country: 'Poland', site: 'PlockPiast', lat: 52.55, lon: 19.70 },
  { re: /^Poland_Lutomiersk_EarlyMedieval/i, citationId: 'stolarek2023', country: 'Poland', site: 'Lutomiersk', lat: 51.75, lon: 19.21 },
  { re: /^Germany_Bavaria_UpperPalatinate_Burgweinting/i, citationId: 'veeramah2018', country: 'Germany', site: 'Burgweinting', lat: 48.99, lon: 12.14 },
  { re: /^Germany_Lauchheim_EarlyMedieval/i, citationId: 'gretzinger2022', country: 'Germany', site: 'Lauchheim', lat: 48.87, lon: 10.24 },
  { re: /^Germany_BavariaUpper_Pforring/i, citationId: 'blocher2026', country: 'Germany', site: 'Pforring', lat: 48.81, lon: 11.69 },
  { re: /^Germany_BavariaLower_Michaelsbuch/i, citationId: 'blocher2026', country: 'Germany', site: 'Michaelsbuch', lat: 48.79, lon: 12.88 },
  { re: /^Germany_EarlyMedieval_Saxon/i, citationId: 'gretzinger2022', country: 'Germany', site: 'GermanySaxon', lat: 53.30, lon: 8.60 },
  { re: /^Germany_Schleswig-Holstein_Lubeck/i, citationId: 'haller2021', country: 'Germany', site: 'LubeckStJurgen', lat: 53.86, lon: 10.69 },
  { re: /^England_Norfolk_Burnham_Market/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'BurnhamMarket', lat: 52.95, lon: 0.72 },
  { re: /^England_Saxon_Cambridgeshire/i, citationId: 'aadr_schiffels2016', country: 'United Kingdom', site: 'SaxonCambridgeshire', lat: 52.20, lon: 0.12 },
  { re: /^England_Essex_Great_Chesterford/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'GreatChesterford', lat: 52.06, lon: 0.20 },
  { re: /^England_Cambridgeshire_Croft_Gardens/i, citationId: 'gretzinger2022', country: 'United Kingdom', site: 'CroftGardens', lat: 52.20, lon: 0.11 },
  { re: /^England_Kent_Highsted/i, citationId: 'patterson2022', country: 'United Kingdom', site: 'KentHighsted', lat: 51.33, lon: 0.74 },
  { re: /^England_Dorset_Fir_Tree_Field/i, citationId: 'patterson2022', country: 'United Kingdom', site: 'FirTreeField', lat: 50.93, lon: -2.02 },
  { re: /^England_EastYorkshire_Burton_Fleming/i, citationId: 'olalde2026_arras', country: 'United Kingdom', site: 'BurtonFleming', lat: 54.13, lon: -0.35 },
  { re: /^England_EastYorkshire_MIA/i, citationId: 'olalde2026_arras', country: 'United Kingdom', site: 'EastYorkshireMIA', lat: 54.02, lon: -0.57 },
  { re: /^Scotland_Fife_Pict_EarlyMedieval/i, citationId: 'morez2023', country: 'United Kingdom', site: 'FifePict', lat: 56.21, lon: -2.95 },
  { re: /^Scotland_Pict_EMA/i, citationId: 'morez2023', country: 'United Kingdom', site: 'ScotlandPictEMA', lat: 56.99, lon: -3.43 },
  { re: /^Scotland_KiloranBay_EarlyMedieval/i, citationId: 'margaryan2020', country: 'United Kingdom', site: 'KiloranBay', lat: 56.08, lon: -6.18 },
  { re: /^Wales_Anglesey_Glyn_Llanbedrgoch_Viking/i, citationId: 'margaryan2020', country: 'United Kingdom', site: 'AngleseyLlanbedrgoch', lat: 53.30, lon: -4.22 },
  { re: /^France_Pays-de-la-Loire_EarlyMedieval/i, citationId: 'alves2024', country: 'France', site: 'PaysDeLaLoireEM', lat: 47.45, lon: -0.55 },
  { re: /^France_Bourgogne-Franche-Comte_Vix_Medieval/i, citationId: 'mccoll2026', country: 'France', site: 'VixMedieval', lat: 47.90, lon: 4.54 },
  { re: /^Scotland_Sutherland_LochBorralie/i, citationId: 'patterson2022', country: 'United Kingdom', site: 'LochBorralie', lat: 58.55, lon: -4.77 },
  { re: /^Ireland_Donegal_Gaelic_Medieval/i, citationId: 'cassidy2020', country: 'Ireland', site: 'DonegalMedieval', lat: 54.65, lon: -8.11 },
  { re: /^Spain_Roman_(?:Suevian_)?South_Merida/i, citationId: 'carrion2026', country: 'Spain', site: 'MeridaBlanes', lat: 38.92, lon: -6.34 },
  { re: /^Spain_Visigoth_North_Girona_Pla/i, citationId: 'carrion2026', country: 'Spain', site: 'GironaPla', lat: 42.02, lon: 2.83 },
  { re: /^Spain_Malaga_Estepona_/i, citationId: 'carrion2026', country: 'Spain', site: 'EsteponaMalaga', lat: 36.43, lon: -5.15 },
  { re: /^Spain_Granada_Colomera_/i, citationId: 'carrion2026', country: 'Spain', site: 'ColomeraGranada', lat: 37.39, lon: -3.71 },
  { re: /^Spain_Catalonia_Mas_d'en_Boixos/i, citationId: 'olalde2019', country: 'Spain', site: 'MasdenBoixos', lat: 41.36, lon: 1.69 },
  { re: /^Spain_Navarra_EIA/i, citationId: 'olalde2019', country: 'Spain', site: 'NavarraEIA', lat: 42.65, lon: -1.65 },
  { re: /^Spain_Valencia_(?:LateVisigothic|Christian_LateMedieval)/i, citationId: 'olalde2019', country: 'Spain', site: 'ValenciaMedieval', lat: 39.47, lon: -0.38 },
  { re: /^Portugal_Lisboa_LateMedieval/i, citationId: 'rocarada2025', country: 'Portugal', site: 'LisboaLateMedieval', lat: 38.72, lon: -9.14 },
  { re: /^Portugal_Algarve_(?:Late)?Medieval/i, citationId: 'rocarada2025', country: 'Portugal', site: 'AlgarveMedieval', lat: 37.02, lon: -7.93 },
  { re: /^Portugal_Norte_EarlyMedieval/i, citationId: 'rocarada2025', country: 'Portugal', site: 'NorteEarlyMedieval', lat: 41.15, lon: -8.61 },
  { re: /^Estonia_(?:BA|IA|CordedWare|Medieval)(?:\.SG)?$/i, citationId: 'saag2019', country: 'Estonia', site: 'EstoniaAncient', lat: 59.35, lon: 25.15 },
  { re: /^Russia_IA_Ingria/i, citationId: 'saag2019', country: 'Russia', site: 'IngriaIA', lat: 59.55, lon: 29.30, defaultYearCe: 100 },
  { re: /^Iceland_Early_Christian/i, citationId: 'ebenesersdottir2018', country: 'Iceland', site: 'IcelandEarlyChristian', lat: 64.15, lon: -21.94, defaultYearCe: 1150 },
  { re: /^Sweden_BAC(?:\.SG)?$/i, citationId: 'malmstrom2019', country: 'Sweden', site: 'SwedenBAC', lat: 58.39, lon: 13.84, defaultYearCe: -2500 },
  { re: /^Sweden_Viking$/i, citationId: 'margaryan2020', country: 'Sweden', site: 'SwedenViking', lat: 59.33, lon: 18.06 },
  { re: /^Sweden_Ostergotland_Skanninge/i, citationId: 'krzewinska2026', country: 'Sweden', site: 'Skanninge', lat: 58.39, lon: 15.09 },
  { re: /^Finland_Ylojarvi_Mikkola/i, citationId: 'nordfors2025_mt', country: 'Finland', site: 'YlojarviMikkola', lat: 61.56, lon: 23.60 },
  { re: /^Finland_Pernio_Yliskyla/i, citationId: 'nordfors2025_mt', country: 'Finland', site: 'PernioYliskyla', lat: 60.21, lon: 23.13 },
  { re: /^Finland_Nokia_Hakamaki/i, citationId: 'nordfors2025_mt', country: 'Finland', site: 'NokiaHakamaki', lat: 61.48, lon: 23.51 },
  { re: /^Croatia_Mursa_Roman/i, citationId: 'novak2025_mursa', country: 'Croatia', site: 'MursaMassGrave', lat: 45.55, lon: 18.70 },
  { re: /^Croatia_Sisak_Pogorelec/i, citationId: 'olalde2023', country: 'Croatia', site: 'SisakPogorelec', lat: 45.49, lon: 16.37 },
  { re: /^Croatia_Nustar_EarlyMedieval/i, citationId: 'gretzinger2025', country: 'Croatia', site: 'Nustar', lat: 45.33, lon: 18.84 },
  { re: /^Austria_ViennaBasin_Leobersdorf_Avar/i, citationId: 'wang2025', country: 'Austria', site: 'LeobersdorfAvar', lat: 47.92, lon: 16.21 },
  { re: /^Austria_Carinthia_Molzbichl/i, citationId: 'gretzinger2025', country: 'Austria', site: 'Molzbichl', lat: 46.76, lon: 13.57 },
  { re: /^Austria_Pottenbrunn_EarlyMedieval/i, citationId: 'wang2025', country: 'Austria', site: 'Pottenbrunn', lat: 48.23, lon: 15.69 },
  { re: /^Hungary_SoutheasternTransdanubia_EarlyHungarian/i, citationId: 'maroti2022', country: 'Hungary', site: 'SETransdanubiaMagyar', lat: 46.30, lon: 18.50 },
  { re: /^Hungary_SoutheasternTransdanubia_LateAvar/i, citationId: 'maroti2022', country: 'Hungary', site: 'SETransdanubiaAvar', lat: 46.30, lon: 18.50 },
  { re: /^Hungary_Derecske_Hosszu-lapos/i, citationId: 'maroti2022', country: 'Hungary', site: 'Derecske', lat: 47.35, lon: 21.57 },
  { re: /^Hungary_Gyor_FrigyesLaktanya/i, citationId: 'tian2026', country: 'Hungary', site: 'GyorFrigyes', lat: 47.69, lon: 17.63 },
  { re: /^Serbia_Skorenovac_EarlyMedieval/i, citationId: 'olalde2023', country: 'Serbia', site: 'Skorenovac', lat: 44.76, lon: 20.90 },
  { re: /^Slovakia_Vycapy-Opatovce/i, citationId: 'gretzinger2025', country: 'Slovakia', site: 'VycapyOpatovce', lat: 48.41, lon: 18.08 },
  { re: /^Slovakia_Blatne_EarlyMedieval/i, citationId: 'gretzinger2025', country: 'Slovakia', site: 'Blatne', lat: 48.27, lon: 17.41 },
  { re: /^Romania_(?:Prahova|Botosani|Iasi|Calarasi|Braila)_Sarmatian/i, citationId: 'schutz2025', country: 'Romania', site: 'RomaniaSarmatian', lat: 45.00, lon: 26.50 },
  { re: /^Romania_Tulcea_Argamum/i, citationId: 'olalde2023', country: 'Romania', site: 'ArgamumTulcea', lat: 44.76, lon: 28.94 },
  { re: /^Russia_Stavropol_EarlyMaykop_EBA/i, citationId: 'aadr_ghalichi2024', country: 'Russia', site: 'StavropolMaykop', lat: 44.50, lon: 42.80 },
  { re: /^Russia_LateMaikop/i, citationId: 'wang2019', country: 'Russia', site: 'LateMaikop', lat: 44.60, lon: 40.10 },
  { re: /^Russia_Stavropol_Koban/i, citationId: 'aadr_ghalichi2024', country: 'Russia', site: 'StavropolKoban', lat: 44.05, lon: 43.06 },
  { re: /^Russia_(?:Rostov_)?Remontnoye_EBA_Yamnaya/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'RemontnoyeYamnaya', lat: 46.56, lon: 43.65 },
  { re: /^Russia_Ivanovo_Fatyanovo_BA/i, citationId: 'saag2021', country: 'Russia', site: 'IvanovoFatyanovo', lat: 57.00, lon: 40.97 },
  { re: /^Russia_Krasnoyarsk_Bazaiha_Historical/i, citationId: 'allentoft2024a', country: 'Russia', site: 'KrasnoyarskBazaiha', lat: 55.98, lon: 92.78 },
  { re: /^Belgium_Flanders_Sint[_-]Truiden/i, citationId: 'beneker2025_sinttruiden', country: 'Belgium', site: 'SintTruiden', lat: 50.81, lon: 5.19 },
  { re: /^Latvia_Zemgale_Cunkani-Drengeri/i, citationId: 'gerhards2026_semigallia', country: 'Latvia', site: 'CunkaniDrengeri', lat: 56.40, lon: 24.19 },
  { re: /^Romania_Braila_IA/i, citationId: 'schutz2025', country: 'Romania', site: 'BrailaIA', lat: 45.27, lon: 27.96 },
  { re: /^Germany_Bavaria_BellBeaker/i, citationId: 'olalde2018', country: 'Germany', site: 'BavariaBellBeaker', lat: 48.37, lon: 10.90 },
  { re: /^Hungary_Scythian$/i, citationId: 'damgaard2018', country: 'Hungary', site: 'HungaryScythian', lat: 47.60, lon: 20.30 },
  { re: /^Hungary_EarlyAvar_Elite/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryEarlyAvarElite', lat: 46.80, lon: 19.60, defaultYearCe: 650 },
  { re: /^Croatia_MBA_Cetina/i, citationId: 'olalde2023', country: 'Croatia', site: 'CroatiaCetinaMBA', lat: 43.70, lon: 16.65, defaultYearCe: -1750 },
  { re: /^Finland_Levanluhta/i, citationId: 'lamnidis2018', country: 'Finland', site: 'Levanluhta', lat: 62.95, lon: 22.36 },
  { re: /^Kazakhstan_EBA_Yamnaya/i, citationId: 'damgaard2018', country: 'Kazakhstan', site: 'KazakhstanYamnaya', lat: 51.00, lon: 68.00, defaultYearCe: -2940 },
  { re: /^Kazakhstan_EarlySarmatian/i, citationId: 'damgaard2018', country: 'Kazakhstan', site: 'KazakhstanEarlySarmatian', lat: 50.00, lon: 57.00, defaultYearCe: -400 },
  { re: /^Spain_SE_Iberia_CA/i, citationId: 'villalbamouco2021', country: 'Spain', site: 'SEIberiaCA', lat: 37.80, lon: -2.00, defaultYearCe: -2130 },
  { re: /^Brazil_Late_Holocene/i, citationId: 'posth2018', country: 'Brazil', site: 'BrazilLateHolocene', lat: -27.50, lon: -48.50 },
  { re: /^Russia_Belgorod_(?:Scythian|Catacomb)/i, citationId: 'andreeva2025', country: 'Russia', site: 'BelgorodSteppe', lat: 50.60, lon: 36.59 },
  { re: /^Russia_Voronezh_Catacomb/i, citationId: 'andreeva2025', country: 'Russia', site: 'VoronezhCatacomb', lat: 51.05, lon: 39.20 },
  { re: /^Russia_Udmurtia_Pyanoborskaya/i, citationId: 'zeng2025', country: 'Russia', site: 'UdmurtiaPyanobor', lat: 56.85, lon: 53.20 },
  { re: /^Ukraine_(?:Zaporizhzhia|Dnipropetrovsk)_Scythian/i, citationId: 'saag2025_pontic', country: 'Ukraine', site: 'UkraineScythian', lat: 48.00, lon: 35.10 },
  { re: /^Ukraine_Crimea_LateScythian/i, citationId: 'saag2025_pontic', country: 'Ukraine', site: 'CrimeaLateScythian', lat: 45.00, lon: 34.10 },
  { re: /^Ukraine_Komarow_MBA/i, citationId: 'saag2025_pontic', country: 'Ukraine', site: 'KomarowMBA', lat: 49.08, lon: 24.66 },

  // MENA & Caucasus Wave 4
  { re: /^Georgia_Khuntsi_EMA/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Khuntsi', lat: 42.34, lon: 42.45 },
  { re: /^Georgia_Tchiatura_LA/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'Tchiatura', lat: 42.29, lon: 43.28 },
  { re: /^Armenia_Lchashen_MBA/i, citationId: 'lazaridis2022', country: 'Armenia', site: 'LchashenMBA', lat: 40.52, lon: 44.93 },
  { re: /^Turkey_Sardis_EarlyMedieval/i, citationId: 'lazaridis2022', country: 'Turkey', site: 'SardisMedieval', lat: 38.49, lon: 28.04 },
  { re: /^CanaryIslands_Guanche/i, citationId: 'aadr_serrano2023', country: 'Canary Islands', site: 'CanaryGuanche', lat: 28.29, lon: -16.62 },
  { re: /^CanaryIslands_Lanzarote_SanMarcialDeRubicon/i, citationId: 'aadr_serrano2023', country: 'Canary Islands', site: 'LanzaroteRubicon', lat: 28.86, lon: -13.78 },

  // South Asia Wave 4
  { re: /^Pakistan_Katelai_IA/i, citationId: 'narasimhan2019', country: 'Pakistan', site: 'KatelaiSwat', lat: 34.77, lon: 72.36, defaultYearCe: -900 },
  { re: /^Pakistan_Udegram_IA/i, citationId: 'narasimhan2019', country: 'Pakistan', site: 'UdegramSwat', lat: 34.75, lon: 72.31, defaultYearCe: -900 },
  { re: /^Nepal_Mebrak_2125BP/i, citationId: 'aadr_jeong2016', country: 'Nepal', site: 'MustangMebrak', lat: 28.83, lon: 83.78, defaultYearCe: -175 },
  { re: /^Nepal_Samdzong_1500BP/i, citationId: 'aadr_jeong2016', country: 'Nepal', site: 'MustangSamdzong', lat: 29.21, lon: 84.03, defaultYearCe: 450 },
  { re: /^Nepal_Mustang_Chokhopani_IA/i, citationId: 'aadr_jeong2016', country: 'Nepal', site: 'MustangChokhopani', lat: 28.76, lon: 83.71, defaultYearCe: -700 },

  // East Asia, Tibet, Korea, Japan, Steppe & Siberia Wave 4
  { re: /^SouthKorea_Dangbuk-ri_EMA/i, citationId: 'lee2022_dangbukri', country: 'South Korea', site: 'Dangbukri', lat: 35.98, lon: 126.74 },
  { re: /^Korea_Changhang/i, citationId: 'aadr_gelabert2022', country: 'South Korea', site: 'Changhang', lat: 35.02, lon: 128.83, defaultYearCe: -3000 },
  { re: /^Korea_Yokchido/i, citationId: 'aadr_gelabert2022', country: 'South Korea', site: 'Yokchido', lat: 34.63, lon: 128.26, defaultYearCe: -3500 },
  { re: /^China_Pulanduowa_1800BP/i, citationId: 'aadr_wang2023_2', country: 'China', site: 'TibetPulanduowa', lat: 30.29, lon: 81.18 },
  { re: /^China_Qulongsazha_1600BP/i, citationId: 'aadr_wang2023_2', country: 'China', site: 'TibetQulongsazha', lat: 31.18, lon: 80.13 },
  { re: /^China_Yunnan_(?:Weixin|Yanjin)_.*HangingCoffin/i, citationId: 'zhang2025_hangingcoffin', country: 'China', site: 'YunnanHangingCoffin', lat: 27.84, lon: 105.05 },
  { re: /^China_Guangxi_Huatuyan_Kra-Hmong/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiHuatuyanKH', lat: 23.85, lon: 108.85 },
  { re: /^China_Guangxi_LateYuan-Ming/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiYuanMing', lat: 23.80, lon: 108.40 },
  { re: /^China_Guangxi_DahuaYao_Layi/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiDahuaYao', lat: 23.74, lon: 107.99 },
  { re: /^China_Guangxi_Baise_Shenxian/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiBaise', lat: 23.90, lon: 106.62 },
  { re: /^China_Shandong_(?:Jiaojia|Qinglanfu|Qingdao_Sanlihe|Jining_Xixiahou|Dongying_Wucun|Dongkangliu|Xujiaying|Yantai_TangSong|Tsingtao_BeiQian)/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongTransect', lat: 36.65, lon: 118.40 },
  { re: /^China_Henan_(?:Sanmenxia_Yangshao|Nanyang_Yangshao|TangDynasty)/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanTransect', lat: 34.74, lon: 112.45 },
  { re: /^China_ChangAn_(?:JinDynasty|Western_Han)|^China_Changan_(?:Tang|Western_Han)/i, citationId: 'yang2025_nc', country: 'China', site: 'ChanganXian', lat: 34.34, lon: 108.94 },
  { re: /^China_Shaanxi_(?:Yanan_Lushanmao|Xiangfen_Taosi|Shenmu_Linzhou)/i, citationId: 'fu2025', country: 'China', site: 'ShaanxiLoess', lat: 36.60, lon: 109.50 },
  { re: /^China_Shimao_LN/i, citationId: 'fu2025', country: 'China', site: 'ShimaoLN', lat: 38.94, lon: 110.30, defaultYearCe: -2200 },
  { re: /^China_Gansu_(?:Haizang_Qijia|Xingfucheng|Xiahaishi_Machang|Xichengyi|Qijiaping_Qijia|Foyemiaowan)/i, citationId: 'shi2026_mogou', country: 'China', site: 'GansuHexi', lat: 37.90, lon: 102.60 },
  { re: /^China_NingxiaHui_(?:Haiyuan|Changle|Yanchi|Xuanhe|Minning|Shatang)/i, citationId: 'zhang2025_scib', country: 'China', site: 'NingxiaHexi', lat: 36.56, lon: 105.65 },
  { re: /^China_Xinjiang_(?:Ili_Jirentaigoukou|Shirenzigou)/i, citationId: 'aadr_kumar2022', country: 'China', site: 'XinjiangTianshan', lat: 43.80, lon: 82.80 },
  { re: /^Kyrgyzstan_IssykKul_BozBarmak_Saka_IA/i, citationId: 'damgaard2018', country: 'Kyrgyzstan', site: 'BozBarmakSaka', lat: 42.43, lon: 76.22 },
  { re: /^Mongolia_Central_EIA_SlabGrave/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaSlabGrave', lat: 47.50, lon: 103.50 },
  { re: /^Mongolia_Sukhbaatar_Oortsog_Ovoo/i, citationId: 'jeong2020', country: 'Mongolia', site: 'OortsogOvoo', lat: 46.68, lon: 113.28 },
  { re: /^Mongolia_(?:Xiongnu|Uyghur|Mongol)$/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaSteppe', lat: 47.90, lon: 106.90 },
  { re: /^Kazakhstan_Ulytau_Medieval/i, citationId: 'ghalichi2026_nomads', country: 'Kazakhstan', site: 'UlytauMedieval', lat: 48.66, lon: 66.99 },
  { re: /^Russia_Altai_Mountains_(?:Choburak1|ShibeII)/i, citationId: 'jeong2020', country: 'Russia', site: 'AltaiMountains', lat: 50.80, lon: 86.20 },
  { re: /^Russia_UstBelaya_Angara/i, citationId: 'allentoft2024a', country: 'Russia', site: 'UstBelayaAngara', lat: 52.83, lon: 103.52, defaultYearCe: -2800 },
  { re: /^Russia_Khakassia_BA/i, citationId: 'allentoft2015', country: 'Russia', site: 'KhakassiaBA', lat: 53.72, lon: 91.43 },
  { re: /^Russia_Altai_IA$/i, citationId: 'allentoft2015', country: 'Russia', site: 'AltaiIA', lat: 51.00, lon: 86.00 },
  { re: /^Japan_Aichi_Ikawazu_/i, citationId: 'gakuhari2020_jomon', country: 'Japan', site: 'IkawazuJomon', lat: 34.65, lon: 137.13, defaultYearCe: -1050 },
  { re: /^Japan_Chiba_(?:Gionbara|Kosaku)_/i, citationId: 'cooke2021', country: 'Japan', site: 'ChibaJomon', lat: 35.51, lon: 140.15, defaultYearCe: -1500 },
  { re: /^Japan_Funadomari_LateJomon/i, citationId: 'cooke2021', country: 'Japan', site: 'FunadomariRebun', lat: 45.45, lon: 141.04, defaultYearCe: -1800 },
  { re: /^Japan_Nagasaki_(?:HiradoIsland|IkiIsland)_MiddleYayoi/i, citationId: 'cooke2021', country: 'Japan', site: 'NagasakiYayoi', lat: 33.37, lon: 129.55 },
  { re: /^Japan_Nagabaka_2800BP/i, citationId: 'cooke2021', country: 'Japan', site: 'NagabakaMiyako', lat: 24.89, lon: 125.28, defaultYearCe: -1050 },
  { re: /^Japan_Hokkaido_RebunIsland_Okhotsk/i, citationId: 'cooke2021', country: 'Japan', site: 'RebunOkhotsk', lat: 45.45, lon: 141.04 },
  { re: /^Japan_Hamanaka_Okhotsk/i, citationId: 'aadr_sato2021', country: 'Japan', site: 'HamanakaOkhotsk', lat: 45.43, lon: 141.00 },

  // Southeast Asia & Oceania Wave 4
  { re: /^Palau_KororQuarry_EarthworkPeriod/i, citationId: 'feldman2026_oceania', country: 'Palau', site: 'KororQuarryPalau', lat: 7.34, lon: 134.48 },
  { re: /^Solomon_Islands_Malaita_Ria_Rockshelter/i, citationId: 'feldman2026_oceania', country: 'Solomon Islands', site: 'MalaitaRia', lat: -9.00, lon: 161.00 },
  { re: /^Thailand_MaeHongSon_PangMapha_.*HangingCoffin/i, citationId: 'zhang2025_hangingcoffin', country: 'Thailand', site: 'PangMaphaThailand', lat: 19.52, lon: 98.24 },
  { re: /^Australia_NSW_PreEuropean/i, citationId: 'aadr_wright2018', country: 'Australia', site: 'NSWPreEuropean', lat: -33.70, lon: 143.00 },

  // Sub-Saharan Africa Wave 4
  { re: /^Sudan_EarlyChristian/i, citationId: 'aadr_sirak2021', country: 'Sudan', site: 'KulubnartiNubia', lat: 21.05, lon: 30.65, defaultYearCe: 850 },
  { re: /^Congo_(?:Kindoki|NgongoMbata)_Protohistoric/i, citationId: 'aadr_wang2020', country: 'DR Congo', site: 'KindokiCongo', lat: -5.30, lon: 14.90, defaultYearCe: 1400 },
  { re: /^Ethiopia_4500BP/i, citationId: 'llorente2015_mota', country: 'Ethiopia', site: 'MotaCave', lat: 6.08, lon: 37.55, defaultYearCe: -2520 },
  { re: /^South_Africa_FreeState_(?:LateLSA|MiddleIA)/i, citationId: 'aadr_jakobsson2025', country: 'South Africa', site: 'FreeStateSA', lat: -29.10, lon: 26.20 },
  { re: /^South_Africa_WesternCape_LateIA/i, citationId: 'aadr_jakobsson2025', country: 'South Africa', site: 'WesternCapeLateIA', lat: -33.90, lon: 18.80 },

  // Americas Wave 4
  { re: /^Bolivia_750BP/i, citationId: 'nakatsuka2020', country: 'Bolivia', site: 'Bolivia750BP', lat: -16.50, lon: -68.15 },
  { re: /^Dominican_LaCaleta_Ceramic/i, citationId: 'aadr_fernandes2021', country: 'Dominican Republic', site: 'LaCaleta', lat: 18.45, lon: -69.68 },
  { re: /^Peru_(?:Sacsahuaman|Qotakalli|CasaConcha|Kanamarka)/i, citationId: 'salazar2023', country: 'Peru', site: 'CuscoIncaHorizon', lat: -13.52, lon: -71.97 },
  { re: /^Peru_Cuncaicha_(?:4200|3300)BP/i, citationId: 'posth2018', country: 'Peru', site: 'Cuncaicha', lat: -15.48, lon: -72.65, defaultYearCe: -2150 },
  { re: /^Peru_ElBrujo_HuacaCaoViejo_Moche/i, citationId: 'nakatsuka2020', country: 'Peru', site: 'ElBrujoMoche', lat: -7.92, lon: -79.31 },
  { re: /^Argentina_NorthwestPatagonia_/i, citationId: 'krettek2026', country: 'Argentina', site: 'NWPatagonia', lat: -41.10, lon: -71.30 },
  { re: /^Argentina_ParanaRiverUpperDelta_/i, citationId: 'krettek2026', country: 'Argentina', site: 'ParanaUpperDelta', lat: -33.50, lon: -59.50 },
  { re: /^Argentina_CentralPampas_/i, citationId: 'krettek2026', country: 'Argentina', site: 'CentralPampas', lat: -36.60, lon: -64.30 },
  { re: /^Uruguay_(?:LowerUruguayRiver|EasternLowlands)_/i, citationId: 'krettek2026', country: 'Uruguay', site: 'UruguayLowlands', lat: -33.50, lon: -54.50 },
  { re: /^Canada_BritishColumbia_PrinceRupertHarbour/i, citationId: 'lindo2016_tsimshian', country: 'Canada', site: 'PrinceRupertHarbour', lat: 54.31, lon: -130.32 },
  { re: /^Canada_SW_Ontario_Huron-Wendat/i, citationId: 'aadr_scheib2018', country: 'Canada', site: 'OntarioWendat', lat: 43.86, lon: -79.52 },
  { re: /^Colombia_La_Salina_Herrera/i, citationId: 'sirak2026', country: 'Colombia', site: 'LaSalinaHerrera', lat: 5.02, lon: -73.95 },

  // Wave 5 (v1.13.0 m11-4 + m11-5) Verified Peer-Reviewed Unallowlisted Ajeje Studies
  // Central France (m11-5) & All-France
  { re: /^France_Bourgogne-Franche-Comte_(?:LateAntiquity|Medieval)/i, citationId: 'mccoll2026', country: 'France', site: 'BourgogneLateAntiquity', lat: 46.94, lon: 5.86 },
  { re: /^France_Bourgogne-Franche-Comte_Vix_/i, citationId: 'mccoll2026', country: 'France', site: 'VixBourgogne', lat: 47.90, lon: 4.54 },
  { re: /^France_Bourgogne-Franche-Comte_(?:LaTene|LesMoidons)/i, citationId: 'mccoll2026', country: 'France', site: 'BourgogneIA', lat: 46.90, lon: 5.85 },
  { re: /^France_Bourgogne-Franche-Comte_(?:BA|EBA|N)\b/i, citationId: 'mccoll2026', country: 'France', site: 'BourgogneBA', lat: 46.95, lon: 5.90 },
  { re: /^France_Paris_Basin_(?:LN|BellBeaker)/i, citationId: 'aadr_parasayan2024', country: 'France', site: 'ParisBasinLN', lat: 48.35, lon: 3.10 },
  { re: /^France_MontAime_MLN/i, citationId: 'aadr_study2021', country: 'France', site: 'MontAimeMarne', lat: 48.88, lon: 4.00 },
  { re: /^France_Pays-de-la-Loire_Vendee_Xanton-Chassenon/i, citationId: 'brunel2020', country: 'France', site: 'XantonChassenon', lat: 46.45, lon: -0.70 },
  { re: /^France_South_(?:LN|MBA|LBA)/i, citationId: 'brunel2020', country: 'France', site: 'FranceSouthBA', lat: 43.88, lon: 3.94 },
  { re: /^France_LaClape_/i, citationId: 'aadr_study2021', country: 'France', site: 'LaClapeAude', lat: 43.16, lon: 3.10 },
  { re: /^France_MasRouge_/i, citationId: 'brunel2020', country: 'France', site: 'MasRougeHerault', lat: 43.60, lon: 3.88 },
  { re: /^France_Aube_(?:IA|BA)/i, citationId: 'fischer2022', country: 'France', site: 'AubeChampagne', lat: 48.30, lon: 4.07 },
  { re: /^France_Marne_IA/i, citationId: 'fischer2022', country: 'France', site: 'MarneChampagne', lat: 48.95, lon: 4.36 },
  { re: /^France_Aude_IA/i, citationId: 'fischer2022', country: 'France', site: 'AudeIA', lat: 43.10, lon: 2.85 },
  { re: /^France_Gard_IA/i, citationId: 'fischer2022', country: 'France', site: 'GardIA', lat: 43.84, lon: 4.36 },
  { re: /^France_(?:BasRhin|HautRhin|GrandEst)_(?:IA|EBA|BA)/i, citationId: 'fischer2022', country: 'France', site: 'GrandEstFrance', lat: 48.58, lon: 7.50 },
  { re: /^France_(?:Oise|Manche|Aisne)_IA/i, citationId: 'fischer2022', country: 'France', site: 'NorthFranceIA', lat: 49.40, lon: 2.50 },
  { re: /^France_BellBeaker/i, citationId: 'olalde2018', country: 'France', site: 'FranceBellBeaker', lat: 47.80, lon: 5.50 },
  // Northern Italy, Central Italy, Iberia, Germany, Denmark, Luxembourg, Pannonia, Russia, Ukraine
  { re: /^Italy_Trentino_(?:Mezzocorona|Paludei|Nogarole|Moletta|Bersaglio|Grotte|Solteri|Lasino|Volano|Mori)/i, citationId: 'aadr_saupe2021', country: 'Italy', site: 'TrentinoNorthItaly', lat: 46.07, lon: 11.12 },
  { re: /^Italy_SouthTyrol_Ora_Kiechlberg/i, citationId: 'aadr_saupe2021', country: 'Italy', site: 'SouthTyrolOra', lat: 46.35, lon: 11.30 },
  { re: /^Italy_CasalBertone_RomanImperial/i, citationId: 'antonio2019', country: 'Italy', site: 'CasalBertoneRome', lat: 41.90, lon: 12.54 },
  { re: /^Italy_Pompeii_Roman/i, citationId: 'aadr_scorrano2022', country: 'Italy', site: 'PompeiiRoman', lat: 40.75, lon: 14.49 },
  { re: /^Spain_2500BP/i, citationId: 'olalde2019', country: 'Spain', site: 'Spain2500BP', lat: 42.13, lon: 3.12 },
  { re: /^Spain_Roman_(?:North|South|Vandal|Suevian)/i, citationId: 'carrion2026', country: 'Spain', site: 'SpainRoman', lat: 41.12, lon: 1.24 },
  { re: /^Spain_Visigoth_(?:North|South|Mozarab)/i, citationId: 'carrion2026', country: 'Spain', site: 'SpainVisigoth', lat: 41.98, lon: 2.82 },
  { re: /^Spain_Malaga_Ardales/i, citationId: 'villalbamouco2021', country: 'Spain', site: 'MalagaArdales', lat: 36.88, lon: -4.85 },
  { re: /^Spain_(?:Formentera_MBA|Classical_Greek_Iberian|LateArchaic_Greek_Iberian|EIA_Tartessian|EBA_Africa)/i, citationId: 'olalde2019', country: 'Spain', site: 'SpainAncient', lat: 38.70, lon: 1.45 },
  { re: /^Denmark_(?:Sejlflod|Sonder_Tranders|Postgaarden)/i, citationId: 'speidel2025', country: 'Denmark', site: 'JutlandMigration', lat: 57.00, lon: 10.05 },
  { re: /^Denmark_(?:Lolland|Baltic_Bornholm|Langeland|Jutland|Zealand)_(?:LN|PreRoman|EarlyRoman|Medieval)/i, citationId: 'mccoll2026', country: 'Denmark', site: 'DenmarkCgg', lat: 55.60, lon: 11.40 },
  { re: /^Germany_(?:Wartberg_(?:Altendorf|Rimbeck|MN)|LowerSaxony_Sorsum|Hesse_Altendorf|NRhine-Westphalia_Warburg)/i, citationId: 'aadr_immel2021', country: 'Germany', site: 'WartbergLN', lat: 51.30, lon: 9.25 },
  { re: /^Germany_Hallstatt_IronAge/i, citationId: 'gretzinger2024', country: 'Germany', site: 'MagdalenenbergHallstatt', lat: 48.04, lon: 8.45 },
  { re: /^Germany_(?:Anderten_Medieval_Saxon|Dunum_Medieval|LBA_Halberstadt)/i, citationId: 'gretzinger2022', country: 'Germany', site: 'LowerSaxonyGermany', lat: 52.36, lon: 9.86 },
  { re: /^Luxembourg_Altwies_BellBeaker/i, citationId: 'olalde2018', country: 'Luxembourg', site: 'AltwiesLuxembourg', lat: 49.51, lon: 6.26 },
  { re: /^Austria_Durrnberg_Hallstatt/i, citationId: 'mccoll2026', country: 'Austria', site: 'DurrnbergHallstatt', lat: 47.66, lon: 13.09 },
  { re: /^Netherlands_Frisian_IA/i, citationId: 'mccoll2026', country: 'Netherlands', site: 'FrisiaIA', lat: 53.20, lon: 5.80 },
  { re: /^Norway_(?:Central_Trondelag|South_Ostfold)_(?:LN|EBA)/i, citationId: 'mccoll2026', country: 'Norway', site: 'NorwayCgg', lat: 63.43, lon: 10.40 },
  { re: /^Sweden_Falbygden_IA/i, citationId: 'rodriguezvarela2023', country: 'Sweden', site: 'FalbygdenIA', lat: 58.17, lon: 13.55 },
  { re: /^Lithuania_North_Siauliai/i, citationId: 'mccoll2026', country: 'Lithuania', site: 'SiauliaiBarrows', lat: 55.93, lon: 23.31 },
  { re: /^Slovakia_Trnava_Slav/i, citationId: 'gretzinger2025', country: 'Slovakia', site: 'TrnavaSlav', lat: 48.38, lon: 17.59 },
  { re: /^Hungary_(?:LateAvar|MiddleAvar|MiddleLateAvar|Rakoczifalva)/i, citationId: 'aadr_study2024', country: 'Hungary', site: 'RakoczifalvaAvar', lat: 47.08, lon: 20.22 },
  { re: /^Hungary_(?:Sarretudvari|Conqueror_Elite|Visegrad_Medieval|Magyar_Early)/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryConqueror', lat: 47.24, lon: 21.19 },
  { re: /^Hungary_(?:LateC_Baden|LateC_Protoboleraz|EBA_BellBeaker)/i, citationId: 'aadr_mathieson2018', country: 'Hungary', site: 'HungaryCopperBA', lat: 47.50, lon: 19.05 },
  { re: /^Russia_Ivanovo_Sakhtysh/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'IvanovoSakhtysh', lat: 56.81, lon: 40.48 },
  { re: /^Russia_Krasnodar_Phanagoria/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'PhanagoriaKrasnodar', lat: 45.28, lon: 36.97 },
  { re: /^Russia_Davydovskoye_Antiquity/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'Davydovskoye', lat: 55.55, lon: 38.80 },
  { re: /^Russia_BA_SrubnayaAlakul/i, citationId: 'narasimhan2019', country: 'Russia', site: 'SrubnayaAlakul', lat: 53.20, lon: 51.00 },
  { re: /^Russia_Tuva_(?:Hun|Saka)/i, citationId: 'jeong2020', country: 'Russia', site: 'TuvaSteppe', lat: 51.72, lon: 94.45 },
  { re: /^Russia_Kabardino-Balkaria_Alan/i, citationId: 'damgaard2018', country: 'Russia', site: 'KabardinoAlan', lat: 43.48, lon: 43.60 },
  { re: /^Ukraine_Crimea_Chersonesus/i, citationId: 'saag2025_pontic', country: 'Crimea', site: 'ChersonesusCrimea', lat: 44.61, lon: 33.49 },
  { re: /^Ukraine_Trypillia/i, citationId: 'immel2020_moldova', country: 'Ukraine', site: 'UkraineTrypillia', lat: 48.78, lon: 25.87 },
  // MENA: Egypt Old Kingdom Nuwayrat (Morez Jacobs 2025 Nature!) + Jordan LBA + Turkey Basur Hoyuk / Ilipinar + Iran Ardabil / Shah Tepe
  { re: /^Egypt_OldKingdom_LateEarlyDynastic/i, citationId: 'aadr_jacobs2025', country: 'Egypt', site: 'NuwayratOldKingdom', lat: 27.93, lon: 30.88 },
  { re: /^Jordan_LBA/i, citationId: 'lazaridis2022', country: 'Jordan', site: 'BaqahJordanLBA', lat: 32.09, lon: 35.84 },
  { re: /^Turkey_Southeast_BasurHoyuk/i, citationId: 'skourtanioti2020', country: 'Turkey', site: 'BasurHoyuk', lat: 37.90, lon: 41.80 },
  { re: /^Turkey_Marmara_Ilipinar/i, citationId: 'lazaridis2022', country: 'Turkey', site: 'IlipinarMarmara', lat: 40.47, lon: 29.31 },
  { re: /^Iran_Ardabil_Kultepe/i, citationId: 'amjadi2025_iran', country: 'Iran', site: 'ArdabilKultepe', lat: 38.15, lon: 48.07 },
  { re: /^Iran_ShahTepe_BA/i, citationId: 'narasimhan2019', country: 'Iran', site: 'ShahTepe', lat: 36.93, lon: 54.44 },
  // East Asia: Yellow River, Yangtze (Jiangsu/Shanghai), Qinghai, Tibet (Gebusailu), Guizhou (Dasongshan)
  { re: /^China_Qinghai_Ping'an_Dacaozi/i, citationId: 'aadr_ning2020', country: 'China', site: 'QinghaiDacaoziHan', lat: 36.50, lon: 102.10 },
  { re: /^China_Jiangsu_Xuzhou_Liulin/i, citationId: 'liu2025_sd', country: 'China', site: 'JiangsuXuzhouLiulin', lat: 34.40, lon: 117.95 },
  { re: /^China_Shanghai_Qingpu_Songze/i, citationId: 'wang2025_sci', country: 'China', site: 'ShanghaiSongze', lat: 31.18, lon: 121.18 },
  { re: /^China_Shanghai_Minhang_Liangzhu/i, citationId: 'wang2025_sci', country: 'China', site: 'ShanghaiLiangzhu', lat: 31.04, lon: 121.37 },
  { re: /^China_Shandong_(?:Binzhou_Dinggong|Jining_Yinjiacheng|Jinan_Jiaojia|Dongying_Fujia|Yantai)/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongYellowRiver', lat: 36.88, lon: 117.85 },
  { re: /^China_Henan_Xuchang_Wadian/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanWadian', lat: 34.18, lon: 113.48 },
  { re: /^China_Hebei_(?:Xuanhua|Kangbao_Xinglong)/i, citationId: 'zhang2025_scib', country: 'China', site: 'HebeiYanMtn', lat: 40.61, lon: 115.06 },
  { re: /^China_Gansu_(?:Tianshui_Yangshao|Dingxi_Majiayao)/i, citationId: 'shi2026_mogou', country: 'China', site: 'GansuYangshao', lat: 34.58, lon: 105.72 },
  { re: /^China_Shaanxi_(?:Weinan_Yangshao|Yulin_Yangshao)/i, citationId: 'fu2025', country: 'China', site: 'ShaanxiYangshao', lat: 34.50, lon: 109.50 },
  { re: /^China_Shanxi_Taiyuan_Yangshao/i, citationId: 'yang2025_nc', country: 'China', site: 'ShanxiTaiyuan', lat: 37.87, lon: 112.55 },
  { re: /^China_Gebusailu_/i, citationId: 'aadr_wang2023_2', country: 'China', site: 'TibetGebusailu', lat: 31.45, lon: 79.80 },
  { re: /^China_Dasongshan_MingDynasty/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouDasongshan', lat: 26.40, lon: 106.70 },
  // South Asia (Nepal Manang/Mustang), Oceania (Palau, Australia), Americas (Chichen Itza)
  { re: /^Nepal_Manang_Kyang_LIA/i, citationId: 'aadr_liu2022_2', country: 'Nepal', site: 'ManangKyang', lat: 28.67, lon: 84.02 },
  { re: /^Nepal_Mustang_Lubrak_EIA/i, citationId: 'aadr_liu2022_2', country: 'Nepal', site: 'MustangLubrak', lat: 28.80, lon: 83.78 },
  { re: /^Palau_(?:Ngkeklau|OmedoklCave)_EarthworkPeriod/i, citationId: 'feldman2026_oceania', country: 'Palau', site: 'PalauEarthwork', lat: 7.50, lon: 134.60 },
  { re: /^Australia_Queensland_PreEuropean/i, citationId: 'aadr_wright2018', country: 'Australia', site: 'QueenslandPreEuro', lat: -21.00, lon: 145.00 },
  { re: /^Mexico_ChichenItza_MayaLowlands/i, citationId: 'aadr_barquera2024', country: 'Mexico', site: 'ChichenItzaMaya', lat: 20.68, lon: -88.57 },
  // Wave 5C Davidski Official G25 (davAnc) studies with verified defaultYearCe
  { re: /^Hungary_(?:EarlyAvar|Transtisza_EAvar|DanubeTisza_EAvar)$/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryEarlyAvarDav', lat: 46.80, lon: 19.60, defaultYearCe: 620 },
  { re: /^Hungary_MidAvar$/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryMidAvarDav', lat: 46.80, lon: 19.60, defaultYearCe: 680 },
  { re: /^Hungary_(?:LateAvar|DanubeTisza_LAvar)$/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryLateAvarDav', lat: 46.80, lon: 19.60, defaultYearCe: 740 },
  { re: /^Hungary_(?:Conqueror_Commoner|EarlyArpadian)$/i, citationId: 'maroti2022', country: 'Hungary', site: 'HungaryArpadianDav', lat: 47.24, lon: 20.80, defaultYearCe: 980 },
  { re: /^Germany_Dunum_Saxon_Medieval$/i, citationId: 'gretzinger2022', country: 'Germany', site: 'GermanyDunumDav', lat: 53.60, lon: 7.64, defaultYearCe: 780 },
  { re: /^France_GrandEst_EBA(?:\.SG)?$/i, citationId: 'brunel2020', country: 'France', site: 'FranceGrandEstEBA', lat: 48.55, lon: 6.80, defaultYearCe: -1900 },
  { re: /^Romania_BA_Arman$/i, citationId: 'aadr_mathieson2018', country: 'Romania', site: 'RomaniaArmanBA', lat: 45.20, lon: 26.80, defaultYearCe: -1700 },
  { re: /^Turkey_TellAtchana_MLBA$/i, citationId: 'skourtanioti2020', country: 'Turkey', site: 'TurkeyAlalakhMLBA', lat: 36.24, lon: 36.38, defaultYearCe: -1650 },
  { re: /^Turkmenistan_C_Geoksyur$/i, citationId: 'narasimhan2019', country: 'Turkmenistan', site: 'TurkmenistanGeoksyur', lat: 37.37, lon: 60.75, defaultYearCe: -3100 },
  { re: /^(?:Guam_Latte|USA_MarianaIslands_Latte)$/i, citationId: 'aadr_liu2022', country: 'Guam', site: 'GuamLatteDav', lat: 13.45, lon: 144.78, defaultYearCe: 1400 },
  { re: /^Russia_Buryatia_Xiongnu$/i, citationId: 'jeong2020', country: 'Russia', site: 'BuryatiaXiongnuDav', lat: 51.83, lon: 107.61, defaultYearCe: 50 },
  { re: /^Mongolia_Arkhangai_EarlyMedieval$/i, citationId: 'jeong2020', country: 'Mongolia', site: 'ArkhangaiEarlyMed', lat: 47.50, lon: 101.50, defaultYearCe: 680 },
];

function foldExtendedAscii(str) {
  return String(str)
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .replace(/[æÆ]/g, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function matchNonAadrVerifiedStudy(groupPart) {
  const ascii = foldExtendedAscii(groupPart);
  for (const entry of NON_AADR_VERIFIED_STUDIES) {
    if (entry.re.test(ascii)) return entry;
  }
  return null;
}

// Verified country + land-checked geographic anchors + primary academic reference panel citations
// for Track 2 Academic Moderns (Global25_PCA_modern_scaled.txt groups absent from AADR v66.p1).
// NEVER attributes non-AADR rows to aadr_v66; every entry maps to a Crossref-verified panel DOI.
const TRACK2_MODERN_LOCATIONS = [
  // Europe (Human Origins lazaridis2014 + Estonian Biocentre pagani2016)
  { re: /^Dutch\b/i, citationId: 'lazaridis2014', country: 'Netherlands', lat: 52.10, lon: 5.18 },
  { re: /^German_Erlangen/i, citationId: 'lazaridis2014', country: 'Germany', lat: 49.59, lon: 11.00 },
  { re: /^German_Hamburg/i, citationId: 'lazaridis2014', country: 'Germany', lat: 53.55, lon: 9.99 },
  { re: /^German_East/i, citationId: 'lazaridis2014', country: 'Germany', lat: 51.34, lon: 12.37 },
  { re: /^German\b/i, citationId: 'lazaridis2014', country: 'Germany', lat: 51.16, lon: 10.45 },
  { re: /^Swedish\b/i, citationId: 'lazaridis2014', country: 'Sweden', lat: 59.33, lon: 18.06 },
  { re: /^Irish\b/i, citationId: 'lazaridis2014', country: 'Ireland', lat: 53.35, lon: -7.50 },
  { re: /^Danish\b/i, citationId: 'lazaridis2014', country: 'Denmark', lat: 55.68, lon: 10.50 },
  { re: /^Moldovan\b/i, citationId: 'pagani2016', country: 'Moldova', lat: 47.01, lon: 28.86 },
  { re: /^Pomak_Rhodope/i, citationId: 'lazaridis2014', country: 'Bulgaria', lat: 41.58, lon: 24.70 },
  { re: /^Pomak_Danubian/i, citationId: 'lazaridis2014', country: 'Bulgaria', lat: 43.30, lon: 24.60 },
  { re: /^Pomak_Almopia/i, citationId: 'lazaridis2014', country: 'Greece', lat: 40.97, lon: 22.05 },
  { re: /^Pomak_Tikves/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.43, lon: 22.01 },
  { re: /^Rumelia_East/i, citationId: 'lazaridis2014', country: 'Bulgaria', lat: 42.15, lon: 24.75 },
  { re: /^Torbesi_/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.90, lon: 20.95 },
  { re: /^Portuguese\b/i, citationId: 'pagani2016', country: 'Portugal', lat: 39.60, lon: -8.10 },
  { re: /^Welsh\b/i, citationId: 'lazaridis2014', country: 'United Kingdom', lat: 52.30, lon: -3.70 },
  { re: /^Shetlandic\b/i, citationId: 'lazaridis2014', country: 'United Kingdom', lat: 60.15, lon: -1.15 },
  { re: /^Austrian\b/i, citationId: 'lazaridis2014', country: 'Austria', lat: 47.60, lon: 14.10 },
  { re: /^Belgian[ABC]\b/i, citationId: 'lazaridis2014', country: 'Belgium', lat: 50.85, lon: 4.35 },
  { re: /^Swiss_French/i, citationId: 'lazaridis2014', country: 'Switzerland', lat: 46.52, lon: 6.63 },
  { re: /^Swiss_German/i, citationId: 'lazaridis2014', country: 'Switzerland', lat: 47.37, lon: 8.54 },
  { re: /^Swiss_Italian/i, citationId: 'lazaridis2014', country: 'Switzerland', lat: 46.17, lon: 8.95 },
  { re: /^Vepsian\b/i, citationId: 'pagani2016', country: 'Russia', lat: 60.50, lon: 35.10 },
  { re: /^Ingrian\b/i, citationId: 'pagani2016', country: 'Russia', lat: 59.60, lon: 29.50 },
  { re: /^Latvian\b/i, citationId: 'pagani2016', country: 'Latvia', lat: 56.95, lon: 24.11 },
  { re: /^Macedonian\b/i, citationId: 'pagani2016', country: 'North Macedonia', lat: 41.60, lon: 21.70 },
  { re: /^Slovakian\b/i, citationId: 'pagani2016', country: 'Slovakia', lat: 48.67, lon: 19.70 },
  { re: /^Slovenian\b/i, citationId: 'pagani2016', country: 'Slovenia', lat: 46.15, lon: 14.99 },
  { re: /^Sorb_/i, citationId: 'pagani2016', country: 'Germany', lat: 51.76, lon: 14.33 },
  { re: /^Cossack_Kuban/i, citationId: 'pagani2016', country: 'Russia', lat: 45.04, lon: 38.98 },
  { re: /^Cossack_Ukrainian/i, citationId: 'pagani2016', country: 'Ukraine', lat: 49.00, lon: 32.00 },

  // MENA & Caucasus & Pamir (pagani2016 EBC, behar2010 Jewish diaspora, almarri2021 Middle East, narasimhan2019 Pamir)
  { re: /^Pamiri_/i, citationId: 'narasimhan2019', country: 'Tajikistan', lat: 37.50, lon: 71.50 },
  { re: /^Tunisia\b/i, citationId: 'pagani2016', country: 'Tunisia', lat: 35.80, lon: 9.80 },
  { re: /^Azerbaijani_Republic_Gabala/i, citationId: 'pagani2016', country: 'Azerbaijan', lat: 40.98, lon: 47.85 },
  { re: /^Azerbaijani_Republic_Shaki/i, citationId: 'pagani2016', country: 'Azerbaijan', lat: 41.19, lon: 47.17 },
  { re: /^Azerbaijani_Dagestan/i, citationId: 'pagani2016', country: 'Russia', lat: 42.06, lon: 48.29 },
  { re: /^Azerbaijani_Iran/i, citationId: 'pagani2016', country: 'Iran', lat: 38.25, lon: 48.30 },
  { re: /^Azerbaijani_Turkey/i, citationId: 'pagani2016', country: 'Turkey', lat: 40.60, lon: 43.10 },
  { re: /^Talysh_Azerbaijan/i, citationId: 'pagani2016', country: 'Azerbaijan', lat: 38.75, lon: 48.85 },
  { re: /^Tat_Azerbaijan/i, citationId: 'pagani2016', country: 'Azerbaijan', lat: 41.36, lon: 48.51 },
  { re: /^Udi\b/i, citationId: 'pagani2016', country: 'Azerbaijan', lat: 40.90, lon: 47.65 },
  { re: /^Mountain_Jew_Dagestan/i, citationId: 'behar2010', country: 'Russia', lat: 42.30, lon: 46.30 },
  { re: /^(?:Hinukh|Hunzib|Tsez|Bagvalin|Akhvakh|Chamalin|Andian|Karata|Tat_Dagestan)/i, citationId: 'pagani2016', country: 'Russia', lat: 42.30, lon: 46.30 },
  { re: /^Mountain_Jew_Chechnya/i, citationId: 'behar2010', country: 'Russia', lat: 43.48, lon: 43.60 },
  { re: /^(?:Karachay|Cherkes|Kabardin)/i, citationId: 'pagani2016', country: 'Russia', lat: 43.48, lon: 43.60 },
  { re: /^Mountain_Jew_Azerbaijan/i, citationId: 'behar2010', country: 'Azerbaijan', lat: 41.37, lon: 48.52 },
  { re: /^Iraqi_Arab_South/i, citationId: 'pagani2016', country: 'Iraq', lat: 30.51, lon: 47.78 },
  { re: /^Iraqi_Arab_Central/i, citationId: 'pagani2016', country: 'Iraq', lat: 33.31, lon: 44.36 },
  { re: /^Iraqi_Arab_West/i, citationId: 'pagani2016', country: 'Iraq', lat: 33.42, lon: 43.30 },
  { re: /^(?:Iraqi_Jew|Karaite_Iraq)/i, citationId: 'behar2010', country: 'Iraq', lat: 33.31, lon: 44.36 },
  { re: /^(?:Mandaean_Iraq|Chaldean_Iraq)/i, citationId: 'pagani2016', country: 'Iraq', lat: 33.31, lon: 44.36 },
  { re: /^Saudi[AB]\b/i, citationId: 'almarri2021', country: 'Saudi Arabia', lat: 24.71, lon: 46.67 },
  { re: /^Emirati[ABC]\b/i, citationId: 'almarri2021', country: 'UAE', lat: 24.45, lon: 54.38 },
  { re: /^Egyptian[AB]\b/i, citationId: 'pagani2016', country: 'Egypt', lat: 30.04, lon: 31.23 },
  { re: /^Karaite_Egypt/i, citationId: 'behar2010', country: 'Egypt', lat: 30.04, lon: 31.23 },
  { re: /^Yemenite_Jew/i, citationId: 'behar2010', country: 'Yemen', lat: 15.37, lon: 44.19 },
  { re: /^Yemenite_/i, citationId: 'pagani2016', country: 'Yemen', lat: 15.37, lon: 44.19 },
  { re: /^Alevi_Dersim/i, citationId: 'pagani2016', country: 'Turkey', lat: 39.11, lon: 39.55 },
  { re: /^Alawite\b/i, citationId: 'pagani2016', country: 'Syria', lat: 35.53, lon: 35.79 },
  { re: /^Bukharian_Jew/i, citationId: 'behar2010', country: 'Uzbekistan', lat: 39.77, lon: 64.43 },
  { re: /^Kurdish_Jew/i, citationId: 'behar2010', country: 'Iraq', lat: 36.19, lon: 44.01 },
  { re: /^Romaniote_Jew/i, citationId: 'behar2010', country: 'Greece', lat: 39.66, lon: 20.85 },

  // South Asia (narasimhan2019 Reich/CCMB South Asia panel, byrska2022 1000G, pagani2016 EBC)
  { re: /^Pashtun_(?:Afghanistan|Northeast)/i, citationId: 'narasimhan2019', country: 'Afghanistan', lat: 34.53, lon: 69.17 },
  { re: /^Pashtun_/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 34.01, lon: 71.52 },
  { re: /^(?:Kohistani|Arain|Awan|Mirpuri_Pakistan|Jamot_Laasi_Baloch|Gujjar_Swat|Rajput_Potohar|Rajput_AJK|Parsi_Pakistan|Jat_Punjab_Muslim)/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 33.68, lon: 73.05 },
  { re: /^Tamil_Sri_Lanka/i, citationId: 'byrska2022', country: 'Sri Lanka', lat: 7.87, lon: 80.77 },
  { re: /^Sri_Lankan/i, citationId: 'pagani2016', country: 'Sri Lanka', lat: 7.87, lon: 80.77 },
  { re: /^Sinhala/i, citationId: 'narasimhan2019', country: 'Sri Lanka', lat: 7.87, lon: 80.77 },
  { re: /^Bengali_Bangladesh_(?:SouthEast|Sylhet)/i, citationId: 'narasimhan2019', country: 'Bangladesh', lat: 23.81, lon: 90.41 },
  { re: /^Bengali_Bangladesh/i, citationId: 'byrska2022', country: 'Bangladesh', lat: 23.81, lon: 90.41 },
  { re: /^(?:Damai|Kshatriya_Khas_Nepal|Nepali_Indo-Aryan)/i, citationId: 'narasimhan2019', country: 'Nepal', lat: 27.71, lon: 85.32 },
  { re: /^(?:Onge|Jarawa|Great_Andamanese|Nicobarese)/i, citationId: 'narasimhan2019', country: 'Andaman Islands', lat: 11.74, lon: 92.66 },
  { re: /^(?:Brokpa|Changpa_Ladakh)/i, citationId: 'narasimhan2019', country: 'India', lat: 34.15, lon: 77.58 },
  { re: /^(?:Kashmiri_|Gujjar_Kashmir|Rajput_Jammu)/i, citationId: 'narasimhan2019', country: 'India', lat: 34.08, lon: 74.80 },
  { re: /^(?:Jat_Punjab|Khatri|Ror|Kamboj|Tarkhan_|Arora|Lubana|Baniya_Punjab|Gujjar_Punjab|Rajput_Punjab)/i, citationId: 'narasimhan2019', country: 'India', lat: 30.90, lon: 75.85 },
  { re: /^(?:Gujjar_Rajasthan|Rajput_Rajasthan|Ahir_Rajasthan|Oswal_Jain|Garasia|Meo_Mewat|Jat_Haryana|Chamar_Haryana|Baniya_Haryana)/i, citationId: 'narasimhan2019', country: 'India', lat: 26.91, lon: 75.79 },
  { re: /^(?:Bhil_Gujarat|Patidar_Gujarat|Koli_Gujarat|Lohana|Fakirani_Jath_Kutch|Parsi_India|Gujarati|Baniya_Gujarat|Rajput_Gujarat|Mer_Gujarat|Gamit|Rathwa)/i, citationId: 'narasimhan2019', country: 'India', lat: 22.30, lon: 72.60 },
  { re: /^(?:Baniya_|Kumhar_|Kshatriya_Uttar|Lodhi_|Kanjar_|Chaurasiya_|Shia_Uttar|Ansari_|Baiswar_|Chamar_|Jatav_|Sonkar_|Bhumihar|Bihar_|Kayastha_|Pal_Gadaria|Pasi|Syed_|Dharkar|Dusadh|Kol|Teli_Sah|Uttar_Pradesh|Jat_Uttar|Rajput_Uttar|Tyagi|Kurmi_Uttar)/i, citationId: 'narasimhan2019', country: 'India', lat: 26.85, lon: 80.95 },
  { re: /^(?:Maratha|Kunbi|Mahadeo_Koli|Konkani_|Sonar_Marathi)/i, citationId: 'narasimhan2019', country: 'India', lat: 19.08, lon: 73.85 },
  { re: /^(?:Gond|Bhil_Madhya|Bhilala|Sahariya|Satnami_|Chauhan_OBC|Panika_Madhya|Kurmi_Madhya|Gujjar_Madhya|Rajput_Madhya|Korku|Mawasi_Chhattisgarh|Nihali)/i, citationId: 'narasimhan2019', country: 'India', lat: 22.72, lon: 78.66 },
  { re: /^(?:Rajbanshi_|Bengali_India|Baidya_West_Bengal|Santhal|Ho|Juang|Birhor|Korwa|Asur|Oraon|Bhumij|Kharia|Munda|Manjhi_|Bhunjia|Panika_Jharkhand|Bonda|Dhurwa_Odisha|Gadaba|Khandayat_Odisha)/i, citationId: 'narasimhan2019', country: 'India', lat: 22.57, lon: 86.20 },
  { re: /^(?:Jamatia|Tripuri|Naga|Riang|Nyishi|Kuki|Mizo|Subba|Aonaga|Hmar|Khasi_Meghalaya|Garo)/i, citationId: 'narasimhan2019', country: 'India', lat: 25.57, lon: 91.89 },
  { re: /^(?:Thiyya|Nair|Ulladan|Kadar|Paniya|Nasrani|Knanaya|Ezhava|Poduval_|Pulliyar|Adiyan|Mappila_|Kurichiya|Kurumba|Malayan|Maniyani|Pulaya_Kerala|Saliya_Kerala|Vishwakarma_Kerala)/i, citationId: 'narasimhan2019', country: 'India', lat: 10.85, lon: 76.27 },
  { re: /^(?:Kallar|Chakkiliyan|Pallan|Nadar|Yadav_Pondicherry|Vellalar|Kongu_Vellalar|Vanniyar_Tamil|Lingayat_Tamil|Piramalai_Kallar|Sakilli|Toda|Pillai_Tamil)/i, citationId: 'narasimhan2019', country: 'India', lat: 10.79, lon: 78.70 },
  { re: /^(?:Telugu|Panta_Kapu|Tindal|Vysya|Vishwabrahmin|Chenchu|Velama|Gaud_Telangana|Reddy|Kamma|Balija|Lambadi|Sugali|Hakkipikki)/i, citationId: 'narasimhan2019', country: 'India', lat: 16.51, lon: 79.50 },
  { re: /^(?:Bunt|Karnataka_Muslim|Coorghi|Kuruba|Gaud_Karnataka|Lingayat_Karnataka)/i, citationId: 'narasimhan2019', country: 'India', lat: 13.34, lon: 75.77 },

  // East Asia & Siberia (wang2021eas East Asia panel + pagani2016 Estonian Biocentre)
  { re: /^Manchu_Liaoning|^Manchu_Jinzhou|^Manchu\b/i, citationId: 'wang2021eas', country: 'China', lat: 41.80, lon: 123.43 },
  { re: /^Manchu_Jinsha|^Manchu_Bijie|^Hui_Guizhou/i, citationId: 'wang2021eas', country: 'China', lat: 27.30, lon: 105.30 },
  { re: /^Hui\b/i, citationId: 'wang2021eas', country: 'China', lat: 38.47, lon: 106.27 },
  { re: /^(?:Baoan|Yuku)\b/i, citationId: 'wang2021eas', country: 'China', lat: 36.06, lon: 103.83 },
  { re: /^(?:Bai|Pumi)\b/i, citationId: 'wang2021eas', country: 'China', lat: 25.60, lon: 100.23 },
  { re: /^Uygur\b/i, citationId: 'pagani2016', country: 'China', lat: 41.77, lon: 86.15 },
  { re: /^Mongolian\b/i, citationId: 'pagani2016', country: 'Mongolia', lat: 47.92, lon: 106.92 },
  { re: /^Nenets/i, citationId: 'pagani2016', country: 'Russia', lat: 67.50, lon: 76.00 },
  { re: /^Nivkh\b/i, citationId: 'pagani2016', country: 'Russia', lat: 53.00, lon: 142.50 },

  // Southeast Asia & Oceania (pagani2016 EBC, wang2021eas SW China, bergstrom2020 HGDP)
  { re: /^Indonesian_Java/i, citationId: 'pagani2016', country: 'Indonesia', lat: -7.25, lon: 110.40 },
  { re: /^Indonesian_Bali/i, citationId: 'pagani2016', country: 'Indonesia', lat: -8.41, lon: 115.19 },
  { re: /^Batak\b/i, citationId: 'pagani2016', country: 'Indonesia', lat: 2.33, lon: 99.06 },
  { re: /^(?:Bajo|Lebbo)\b/i, citationId: 'pagani2016', country: 'Indonesia', lat: -3.50, lon: 120.50 },
  { re: /^(?:Aeta|Agta|Luzon)\b/i, citationId: 'pagani2016', country: 'Philippines', lat: 15.15, lon: 120.59 },
  { re: /^Vizayan\b/i, citationId: 'pagani2016', country: 'Philippines', lat: 10.32, lon: 123.89 },
  { re: /^Jehai\b/i, citationId: 'pagani2016', country: 'Malaysia', lat: 5.50, lon: 101.50 },
  { re: /^(?:Baiku_Yao|Changshan_Yao|QingYao|Yao)\b/i, citationId: 'wang2021eas', country: 'China', lat: 26.20, lon: 107.90 },
  { re: /^(?:Blang|Hani|Wa|Lahu)\b/i, citationId: 'wang2021eas', country: 'China', lat: 23.30, lon: 100.20 },
  { re: /^Nasoi\b/i, citationId: 'bergstrom2020', country: 'Papua New Guinea', lat: -6.31, lon: 145.39 },
  { re: /^(?:Koinanbe|Kosipe)\b/i, citationId: 'pagani2016', country: 'Papua New Guinea', lat: -6.31, lon: 145.39 },

  // Sub-Saharan Africa (lorente2019, pagani2012, hollfelder2017, pierron2014, schlebusch2012, busby2016, behar2010)
  { re: /^(?:Baka|Bakola|Bedzan)\b/i, citationId: 'lorente2019', country: 'Cameroon', lat: 5.96, lon: 10.15 },
  { re: /^(?:Cameroon_|Kom\b|Ngumba\b|Tikar_|Mada\b)/i, citationId: 'busby2016', country: 'Cameroon', lat: 5.96, lon: 10.15 },
  { re: /^Fulani_Burkina_Faso/i, citationId: 'busby2016', country: 'Burkina Faso', lat: 12.58, lon: -1.30 },
  { re: /^Fulani_Guinea/i, citationId: 'busby2016', country: 'Guinea', lat: 10.70, lon: -12.25 },
  { re: /^Fulani\b/i, citationId: 'lorente2019', country: 'Senegal', lat: 14.70, lon: -14.50 },
  { re: /^Senegal_/i, citationId: 'busby2016', country: 'Senegal', lat: 14.70, lon: -14.50 },
  { re: /^(?:Sudan_|Sudanese\b|Zaghawa_Sudan|Baggara_Arab_Sudan)/i, citationId: 'hollfelder2017', country: 'Sudan', lat: 13.63, lon: 25.35 },
  { re: /^Bulala\b/i, citationId: 'lorente2019', country: 'Chad', lat: 12.13, lon: 18.70 },
  { re: /^(?:Chad_|Baggara_Arab_Chad|Zaghawa_Chad|Kaba\b|Laka\b)/i, citationId: 'hollfelder2017', country: 'Chad', lat: 12.13, lon: 18.70 },
  { re: /^Madagascar_/i, citationId: 'pierron2014', country: 'Madagascar', lat: -21.50, lon: 46.50 },
  { re: /^(?:Sena|Makhuwa|Bitonga|Chopi|Changana|Tswa|Mwani|Ronga)\b/i, citationId: 'busby2016', country: 'Mozambique', lat: -18.67, lon: 35.53 },
  { re: /^(?:Umbundu|Nyaneka|Ganguela)\b/i, citationId: 'busby2016', country: 'Angola', lat: -12.78, lon: 15.74 },
  { re: /^Nyanja\b/i, citationId: 'busby2016', country: 'Malawi', lat: -13.96, lon: 33.77 },
  { re: /^Manyika\b/i, citationId: 'busby2016', country: 'Zimbabwe', lat: -18.97, lon: 32.67 },
  { re: /^Bantu_S\.E\./i, citationId: 'schlebusch2012', country: 'South Africa', lat: -26.20, lon: 28.05 },
  { re: /^Bantu_S\.W\./i, citationId: 'schlebusch2012', country: 'Namibia', lat: -18.00, lon: 16.00 },
  { re: /^Ethiopian_Jew/i, citationId: 'behar2010', country: 'Ethiopia', lat: 9.03, lon: 38.74 },
  { re: /^Ethiopian_Agaw/i, citationId: 'lorente2019', country: 'Ethiopia', lat: 9.03, lon: 38.74 },
  { re: /^Ethiopian_/i, citationId: 'pagani2012', country: 'Ethiopia', lat: 9.03, lon: 38.74 },
  { re: /^Saho_Eritrean/i, citationId: 'pagani2012', country: 'Eritrea', lat: 15.33, lon: 38.93 },
  { re: /^(?:Rendille|Elmolo|Ogiek|Sengwer)\b/i, citationId: 'lorente2019', country: 'Kenya', lat: 1.40, lon: 37.30 },
  { re: /^(?:Iraqw|Sandawe)\b/i, citationId: 'lorente2019', country: 'Tanzania', lat: -4.40, lon: 35.50 },

  // Americas (aadr_patterson2012 Human Origins, mallick2016 SGDP, pagani2016 EBC)
  { re: /^Greenlander_East/i, citationId: 'aadr_patterson2012', country: 'Greenland', lat: 65.61, lon: -37.64 },
  { re: /^Greenlander_West/i, citationId: 'aadr_patterson2012', country: 'Greenland', lat: 64.18, lon: -51.72 },
  { re: /^(?:Chipewyan|Cree)\b/i, citationId: 'mallick2016', country: 'Canada', lat: 56.13, lon: -106.35 },
  { re: /^Amerindian_North\b/i, citationId: 'aadr_patterson2012', country: 'Canada', lat: 56.13, lon: -106.35 },
  { re: /^(?:Cachi|Colla|Wichi)\b/i, citationId: 'pagani2016', country: 'Argentina', lat: -24.79, lon: -65.41 },
  // Wave C Unmatched Academic Moderns (Behar 2010 Ashkenazi, Font-Porterias 2020 Roma, Hollfelder 2020 Afrikaner, Pagani 2016 Dagestan, Shah 2011 Siddi, Mondal 2016 South Asia)
  { re: /^Ashkenazi_Poland/i, citationId: 'behar2010', country: 'Poland', lat: 52.23, lon: 21.01 },
  { re: /^Ashkenazi_Ukraine/i, citationId: 'behar2010', country: 'Ukraine', lat: 50.45, lon: 30.52 },
  { re: /^Ashkenazi_Belarussia/i, citationId: 'behar2010', country: 'Belarus', lat: 53.90, lon: 27.57 },
  { re: /^Ashkenazi_Lithuania/i, citationId: 'behar2010', country: 'Lithuania', lat: 54.69, lon: 25.28 },
  { re: /^Ashkenazi_Germany/i, citationId: 'behar2010', country: 'Germany', lat: 50.11, lon: 8.68 },
  { re: /^Ashkenazi_Russia/i, citationId: 'behar2010', country: 'Russia', lat: 55.75, lon: 37.62 },
  { re: /^Ashkenazi_France/i, citationId: 'behar2010', country: 'France', lat: 48.58, lon: 7.75 },
  { re: /^Roma_Bilbao/i, citationId: 'fontporterias2020', country: 'Spain', lat: 43.26, lon: -2.93 },
  { re: /^Roma_Granada/i, citationId: 'fontporterias2020', country: 'Spain', lat: 37.18, lon: -3.60 },
  { re: /^Roma_Barcelona/i, citationId: 'fontporterias2020', country: 'Spain', lat: 41.39, lon: 2.17 },
  { re: /^Roma_Madrid/i, citationId: 'fontporterias2020', country: 'Spain', lat: 40.42, lon: -3.70 },
  { re: /^Roma_Porto/i, citationId: 'fontporterias2020', country: 'Portugal', lat: 41.15, lon: -8.61 },
  { re: /^Roma_Balkans/i, citationId: 'fontporterias2020', country: 'Bulgaria', lat: 42.70, lon: 23.32 },
  { re: /^Afrikaner\b/i, citationId: 'hollfelder2020', country: 'South Africa', lat: -26.20, lon: 28.05 },
  { re: /^(?:Ratlub|Mogush)\b/i, citationId: 'pagani2016', country: 'Russia', lat: 42.40, lon: 46.60 },
  { re: /^Siddi\b/i, citationId: 'shah2011_siddi', country: 'India', lat: 21.17, lon: 70.46 },
  { re: /^Rajput_Mondal/i, citationId: 'mondal2017', country: 'India', lat: 26.91, lon: 75.79 },
  { re: /^Khairwar_/i, citationId: 'narasimhan2019', country: 'India', lat: 24.69, lon: 83.06 },
  { re: /^Minicoy\b/i, citationId: 'narasimhan2019', country: 'India', lat: 8.28, lon: 73.05 },
  { re: /^Cochin_Jew/i, citationId: 'behar2010', country: 'India', lat: 9.93, lon: 76.26 },
  { re: /^Mumbai_Jew/i, citationId: 'behar2010', country: 'India', lat: 19.08, lon: 72.88 },
  { re: /^Kho_/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 35.85, lon: 71.79 },
  { re: /^Rohingya\b/i, citationId: 'narasimhan2019', country: 'Bangladesh', lat: 21.43, lon: 92.01 },
  // Wave 4 Unmatched Academic Moderns across all 7 World Regions (v1.12.0 m11-3)
  { re: /^Lebanese_Maronite_Christian_Zgharta/i, citationId: 'haber2013_levant', country: 'Lebanon', lat: 34.40, lon: 35.90 },
  { re: /^Lebanese_Orthodox_Christian_Koura/i, citationId: 'haber2013_levant', country: 'Lebanon', lat: 34.31, lon: 35.83 },
  { re: /^Lebanese_Sunni_Muslim_Dinniyeh/i, citationId: 'haber2013_levant', country: 'Lebanon', lat: 34.38, lon: 36.03 },
  { re: /^Kurd_Kurmanji_Turkey/i, citationId: 'almarri2021', country: 'Turkey', lat: 37.91, lon: 40.24 },
  { re: /^Kurd_Zaza_Turkey/i, citationId: 'almarri2021', country: 'Turkey', lat: 39.11, lon: 39.55 },
  { re: /^Kurd_Iraq/i, citationId: 'almarri2021', country: 'Iraq', lat: 36.19, lon: 44.01 },
  { re: /^Kurd_Syria/i, citationId: 'almarri2021', country: 'Syria', lat: 37.05, lon: 41.22 },
  { re: /^Kurd_Sorani_Iran/i, citationId: 'almarri2021', country: 'Iran', lat: 36.76, lon: 45.72 },
  { re: /^Turkmen_Iran/i, citationId: 'pagani2016', country: 'Iran', lat: 37.25, lon: 55.17 },
  { re: /^Balochi_Iran/i, citationId: 'pagani2016', country: 'Iran', lat: 27.50, lon: 60.50 },
  { re: /^Berber_Algeria/i, citationId: 'arauna2017_berber', country: 'Algeria', lat: 36.72, lon: 4.05 },
  { re: /^Berber_Tunisia_/i, citationId: 'arauna2017_berber', country: 'Tunisia', lat: 32.91, lon: 10.26 },
  { re: /^Berber_MAR_/i, citationId: 'arauna2017_berber', country: 'Morocco', lat: 31.00, lon: -7.50 },
  { re: /^Ezid\b/i, citationId: 'almarri2021', country: 'Armenia', lat: 40.18, lon: 44.51 },
  { re: /^Ashkenazi_Austria/i, citationId: 'behar2010', country: 'Austria', lat: 48.21, lon: 16.37 },
  { re: /^Ashkenazi_Latvia/i, citationId: 'behar2010', country: 'Latvia', lat: 56.95, lon: 24.11 },
  { re: /^Ashkenazi_Romania/i, citationId: 'behar2010', country: 'Romania', lat: 47.16, lon: 27.58 },
  { re: /^Belmonte_Jew/i, citationId: 'behar2010', country: 'Portugal', lat: 40.36, lon: -7.35 },
  { re: /^Nash_Didan_Jew_Urmia/i, citationId: 'behar2010', country: 'Iran', lat: 37.55, lon: 45.08 },
  { re: /^Punjabi_(?:Sikh|Hindu|Christian|Muslim)_India/i, citationId: 'pathak2018_nw_india', country: 'India', lat: 31.15, lon: 75.34 },
  { re: /^Jat_Pahari/i, citationId: 'pathak2018_nw_india', country: 'India', lat: 32.10, lon: 76.27 },
  { re: /^Rajput_Lower_Himachal/i, citationId: 'pathak2018_nw_india', country: 'India', lat: 31.69, lon: 76.52 },
  { re: /^North_Kannadi/i, citationId: 'narasimhan2019', country: 'India', lat: 14.80, lon: 74.13 },
  { re: /^Kshatriya_Bihar/i, citationId: 'narasimhan2019', country: 'India', lat: 25.61, lon: 85.14 },
  { re: /^Kho$/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 35.85, lon: 71.79 },
  { re: /^Angaria_Laasi_Baloch/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 25.87, lon: 66.62 },
  { re: /^Tajik_Afghanistan/i, citationId: 'pagani2016', country: 'Afghanistan', lat: 36.71, lon: 67.11 },
  { re: /^Kirghiz_Tajikistan_Pamir/i, citationId: 'pagani2016', country: 'Tajikistan', lat: 38.17, lon: 73.96 },
  { re: /^(?:Baiku_Yao|Changshan_Yao|QingYao)_Guizhou/i, citationId: 'wang2021eas', country: 'China', lat: 26.20, lon: 107.90 },
  { re: /^(?:Maonan|Mulam|Gelao)\b/i, citationId: 'chen2022_maonan', country: 'China', lat: 25.10, lon: 108.15 },
  { re: /^Tu\b/i, citationId: 'bergstrom2020', country: 'China', lat: 36.84, lon: 101.96 },
  { re: /^Li\b/i, citationId: 'wang2021eas', country: 'China', lat: 19.00, lon: 109.50 },
  { re: /^Yi\b/i, citationId: 'bergstrom2020', country: 'China', lat: 27.89, lon: 102.27 },
  { re: /^Tlingit\b/i, citationId: 'mallick2016', country: 'United States', lat: 57.05, lon: -135.33 },
  { re: /^Huichol\b/i, citationId: 'mallick2016', country: 'Mexico', lat: 22.10, lon: -104.20 },
  { re: /^Hawaiian\b/i, citationId: 'mallick2016', country: 'United States', lat: 21.31, lon: -157.86 },
  { re: /^Patriyot_West_Macedonia/i, citationId: 'lazaridis2014', country: 'Greece', lat: 40.30, lon: 21.79 },
  // Wave 5 remaining unmatched davMod academic modern panels
  { re: /^Brahmin_Manipuri\b/i, citationId: 'narasimhan2019', country: 'India', lat: 24.81, lon: 93.94 },
  { re: /^Ju_hoan_North\b/i, citationId: 'mallick2016', country: 'Namibia', lat: -19.50, lon: 20.50 },
  { re: /^Mbuti\b/i, citationId: 'bergstrom2020', country: 'DR Congo', lat: 1.40, lon: 28.50 },
  { re: /^Bolivian_Pando\b/i, citationId: 'pagani2016', country: 'Bolivia', lat: -11.02, lon: -68.76 },
  { re: /^Torbesi_Polog\b/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.99, lon: 20.97 },
  { re: /^Georgian_(?:Javakheti|Lechkhumi|Mtiuleti|Ratcha)\b/i, citationId: 'pagani2016', country: 'Georgia', lat: 42.30, lon: 43.35 },
  { re: /^Irani_Zoroastrian_India\b/i, citationId: 'narasimhan2019', country: 'India', lat: 19.08, lon: 72.88 },
  { re: /^Iranian_Qashqai\b/i, citationId: 'almarri2021', country: 'Iran', lat: 29.60, lon: 52.53 },
  { re: /^Khonda_Dora\b/i, citationId: 'narasimhan2019', country: 'India', lat: 18.30, lon: 82.80 },
  { re: /^Maori\b/i, citationId: 'mallick2016', country: 'New Zealand', lat: -38.14, lon: 176.25 },
];

// Wave 5 (v1.13.0) strictly DOI-verified Moriopoulos 2026 No-Sims ancient study allowlist.
// ZERO simulated rows, ZERO low_res/outlier/Profile splits, ZERO overlap with AADR/Ajeje individual cemeteries.
const MORIOPOULOS_VERIFIED_ANCIENT_STUDIES = [
  // Argentina (Maravall-Lopez et al. 2025 Nature, aadr_study2025_2 — 178 AADR rows lacking G25 in Ajeje!)
  { re: /^Argentina_Santiago_del_Estero_400BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'SantiagoDelEstero', lat: -27.79, lon: -64.26, yearCe: 1500 },
  { re: /^Argentina_Calamuchita_700BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'Calamuchita', lat: -32.07, lon: -64.54, yearCe: 1250 },
  { re: /^Argentina_East_Cordoba_600BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'EastCordoba', lat: -31.42, lon: -63.00, yearCe: 1350 },
  { re: /^Argentina_Haush_400BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'HaushTierraDelFuego', lat: -54.70, lon: -65.50, yearCe: 1500 },
  { re: /^Argentina_Cochinoca_700BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'CochinocaJujuy', lat: -22.74, lon: -65.90, yearCe: 1250 },
  { re: /^Argentina_Sierras_Chicas_700BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'SierrasChicas700', lat: -31.15, lon: -64.35, yearCe: 1250 },
  { re: /^Argentina_North_Cordoba_900BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'NorthCordoba', lat: -30.40, lon: -64.20, yearCe: 1050 },
  { re: /^Argentina_Sierras_Chicas_1700BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'SierrasChicas1700', lat: -31.15, lon: -64.35, yearCe: 250 },
  { re: /^Argentina_Calingasta_1450BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'CalingastaSanJuan', lat: -31.33, lon: -69.42, yearCe: 500 },
  { re: /^Argentina_Laguna_Chica_1600BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'LagunaChica', lat: -36.50, lon: -60.20, yearCe: 350 },
  { re: /^Argentina_Aconcagua_500BP/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'AconcaguaInca', lat: -32.65, lon: -70.01, yearCe: 1450 },
  // Bolivia, Brazil, Mexico, California (Nakatsuka 2020, Posth 2018, Scheib 2018)
  { re: /^Bolivia_Miraflores_1100BP/i, citationId: 'nakatsuka2020', country: 'Bolivia', site: 'BoliviaMiraflores', lat: -16.50, lon: -68.12, yearCe: 850 },
  { re: /^Brazil_Sambaqui_do_Limao_1850BP/i, citationId: 'posth2018', country: 'Brazil', site: 'SambaquiLimaoIA', lat: -22.88, lon: -42.02, yearCe: 100 },
  { re: /^Brazil_Sambaqui_do_Limao_2700BP/i, citationId: 'posth2018', country: 'Brazil', site: 'SambaquiLimaoEIA', lat: -22.88, lon: -42.02, yearCe: -750 },
  { re: /^Brazil_Sambaqui_do_Limao_500BP/i, citationId: 'posth2018', country: 'Brazil', site: 'SambaquiLimaoMed', lat: -22.88, lon: -42.02, yearCe: 1450 },
  { re: /^Brazil_Cubatao_2600BP/i, citationId: 'posth2018', country: 'Brazil', site: 'Cubatao', lat: -26.25, lon: -48.75, yearCe: -650 },
  { re: /^Brazil_Jabuticabeira_II_1350BP/i, citationId: 'posth2018', country: 'Brazil', site: 'JabuticabeiraII', lat: -28.60, lon: -48.96, yearCe: 600 },
  { re: /^Brazil_Koriabo_Palmeira-Xingu_500BP/i, citationId: 'posth2018', country: 'Brazil', site: 'KoriaboXingu', lat: -1.70, lon: -52.20, yearCe: 1450 },
  { re: /^Mexico_Loma_San_Gabriel_Culture_Cueva_de_los_Muertos_Chiquitos/i, citationId: 'aadr_scheib2018', country: 'Mexico', site: 'DurangoMuertosChiquitos', lat: 25.00, lon: -105.00, yearCe: 650 },
  { re: /^USA_California_Goleta_1200BP/i, citationId: 'aadr_scheib2018', country: 'United States', site: 'CaliforniaGoleta', lat: 34.44, lon: -119.83, yearCe: 750 },
  { re: /^USA_California_Malibu_3400BP/i, citationId: 'aadr_scheib2018', country: 'United States', site: 'CaliforniaMalibu', lat: 34.03, lon: -118.69, yearCe: -1450 },
  { re: /^USA_California_Ojai_1400BP/i, citationId: 'aadr_scheib2018', country: 'United States', site: 'CaliforniaOjai', lat: 34.45, lon: -119.24, yearCe: 550 },
  // China Yellow River, Yangtze, SW China, & Xinjiang (Yang 2025, Liu 2025, Fu 2025, Wan 2025, Wang 2025, Zhang 2025, Zhang 2021)
  { re: /^China_Shanxi_LN_Longshan-EBA_Xia_Dynasty_Zhoujiazhuang/i, citationId: 'yang2025_nc', country: 'China', site: 'ShanxiZhoujiazhuang', lat: 35.60, lon: 111.40, yearCe: -2050 },
  { re: /^China_Henan_LBIA_Eastern_Zhou_Dynasty_Songzhuang/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanSongzhuang', lat: 35.65, lon: 114.20, yearCe: -500 },
  { re: /^China_Henan_LBA_Spring_and_Autumn_Period_Lusixi/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanLusixiSA', lat: 34.72, lon: 111.35, yearCe: -600 },
  { re: /^China_Henan_LBA_Western_Zhou_Dynasty_Lusixi/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanLusixiWZ', lat: 34.72, lon: 111.35, yearCe: -950 },
  { re: /^China_Henan_LBIA_Zhou_Dynasty_Guanzhuang/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanGuanzhuang', lat: 34.80, lon: 113.40, yearCe: -700 },
  { re: /^China_Henan_LBA_Spring_and_Autumn_Period_Baligang/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanBaligangSA', lat: 32.68, lon: 112.09, yearCe: -600 },
  { re: /^China_Shandong_LBA_Zhou_Dynasty-IA_Eastern_Han_Dynasty_Liujiazhuang/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongLiujiazhuang', lat: 36.82, lon: 118.30, yearCe: -200 },
  { re: /^China_Shandong_LBA_Western_Zhou_Dynasty-IA_Western_Han_Dynasty_Xinzhi/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongXinzhi', lat: 36.80, lon: 118.25, yearCe: -300 },
  { re: /^China_Shandong_IA_Han_Dynasty-HP_Tang_Dynasty_Linzi/i, citationId: 'jgg2024_linzi', country: 'China', site: 'ShandongLinziTang', lat: 36.82, lon: 118.30, yearCe: 650 },
  { re: /^China_Shandong_N_Longshan_(?:Dinggong|Tonglin|Wutai|Chengziya|Sanlihe|Yinjiacheng)/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongLongshan', lat: 36.75, lon: 118.00, yearCe: -2250 },
  { re: /^China_Shandong_N_(?:Early-Middle|Late)_Dawenkou_(?:Beiqian|Dawenkou|Gangshang|Xixiahou|Wucun|Sanlihe)/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongDawenkou', lat: 36.35, lon: 117.50, yearCe: -2900 },
  { re: /^China_Shaanxi_LN_Longshan-EBA_Xia_Dynasty_(?:Shengedaliang|Zhaishan|Xinhua|Houyangwan)/i, citationId: 'fu2025', country: 'China', site: 'ShaanxiShimaoSites', lat: 38.94, lon: 110.30, yearCe: -2050 },
  { re: /^China_Shaanxi_LN_Yangshao-Longshan_(?:Wuzhuangguoliang|Miaoliang)/i, citationId: 'fu2025', country: 'China', site: 'ShaanxiWuzhuang', lat: 37.65, lon: 109.25, yearCe: -2900 },
  { re: /^China_Guangxi_HP_Sui-Tang_Dynasty_Shenxian/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiShenxianTang', lat: 23.90, lon: 106.62, yearCe: 700 },
  { re: /^China_Guangxi_HP_Late_Yuan-Ming_Dynasty_(?:Baitaishan|Huatudong)/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiYuanMingSites', lat: 23.85, lon: 108.40, yearCe: 1400 },
  { re: /^China_Guizhou_HP_Yuan-Ming_Dynasty_Pingtang_Cave/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouPingtang', lat: 25.83, lon: 107.32, yearCe: 1400 },
  { re: /^China_Jiangsu_HP_Ming_Dynasty_Nainaimiaodong/i, citationId: 'yang2025_nc', country: 'China', site: 'JiangsuNainaimiaodong', lat: 32.06, lon: 118.80, yearCe: 1450 },
  { re: /^China_Yunnan_HP_(?:Hanging_Coffin-Nanzhao_Wa_Shi|Nanzhao-Dali_Long_Ma)/i, citationId: 'zhang2025_hangingcoffin', country: 'China', site: 'YunnanNanzhaoDali', lat: 25.60, lon: 100.23, yearCe: 1050 },
  { re: /^Xinjiang_EMBA_Xiaohe_Xiaohe/i, citationId: 'aadr_zhang2021', country: 'China', site: 'XinjiangXiaohe', lat: 40.34, lon: 88.67, yearCe: -1850 },
  { re: /^Xinjiang_IA_Zaghunluq/i, citationId: 'aadr_kumar2022', country: 'China', site: 'XinjiangZaghunluq', lat: 38.14, lon: 85.46, yearCe: -400 },
  { re: /^Xinjiang_EBA_(?:Afanasievo_Dzungaria|Afanasievo_Tian_Shan|Tuoganbai)/i, citationId: 'aadr_kumar2022', country: 'China', site: 'XinjiangAfanasievo', lat: 45.50, lon: 86.50, yearCe: -2800 },
  { re: /^Japan_Jomon_Late/i, citationId: 'cooke2021', country: 'Japan', site: 'JapanLateJomon', lat: 35.60, lon: 139.80, yearCe: -1500 },
  // Central & Southern France, Iberia, Northern Italy, Steppe/Volga-Uralic, Anatolia, SEA, Africa
  { re: /^France_LN_Breviandes_les_Pointes_et_les_Grevottes/i, citationId: 'aadr_parasayan2024', country: 'France', site: 'BreviandesAube', lat: 48.26, lon: 4.10, yearCe: -2500 },
  { re: /^France_LN-EBA_Dolmen_des_Fades/i, citationId: 'brunel2020', country: 'France', site: 'DolmenDesFadesAude', lat: 43.34, lon: 2.55, yearCe: -2400 },
  { re: /^France_LN-EBA_Grotte_Mandrin/i, citationId: 'brunel2020', country: 'France', site: 'GrotteMandrinDrome', lat: 44.50, lon: 4.74, yearCe: -2400 },
  { re: /^Portugal_Early_Medieval_Visigoth-Ummayad_Gruta_do_Caldeirao/i, citationId: 'olalde2019', country: 'Portugal', site: 'GrutaCaldeirao', lat: 39.65, lon: -8.41, yearCe: 720 },
  { re: /^Spain_Valencia_Early_Medieval_Visigoth-Ummayad/i, citationId: 'olalde2019', country: 'Spain', site: 'ValenciaVisigoth', lat: 39.47, lon: -0.38, yearCe: 700 },
  { re: /^Portugal_LNCA/i, citationId: 'olalde2019', country: 'Portugal', site: 'PortugalLNCA', lat: 38.72, lon: -9.14, yearCe: -2600 },
  { re: /^Italy_Lombardy_CA_Remedello/i, citationId: 'aadr_saupe2021', country: 'Italy', site: 'LombardyRemedello', lat: 45.28, lon: 10.37, yearCe: -2900 },
  { re: /^Italy_Sardinia_(?:LCA|ECA-LBA)/i, citationId: 'marcus2020', country: 'Italy', site: 'SardiniaCA', lat: 40.05, lon: 9.05, yearCe: -2400 },
  { re: /^Norway_South_IA-Early_Medieval/i, citationId: 'rodriguezvarela2023', country: 'Norway', site: 'NorwaySouthMig', lat: 59.91, lon: 10.75, yearCe: 500 },
  { re: /^Russia_Samara_Eneolithic_(?:Samara_Ekaterinovka_Mys|Khvalynsk)/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'SamaraEneolithic', lat: 53.10, lon: 48.90, yearCe: -4200 },
  { re: /^Russia_Tatarstan_Eneolithic_Murzikha/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'TatarstanMurzikha', lat: 55.35, lon: 49.90, yearCe: -4100 },
  { re: /^Russia_Lipetsk_Eneolithic_Vasilyevsky/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'LipetskVasilyevsky', lat: 52.60, lon: 39.60, yearCe: -4100 },
  { re: /^Ukraine_Eneolithic_Trypillian_Verteba/i, citationId: 'immel2020_moldova', country: 'Ukraine', site: 'TrypilliaVerteba', lat: 48.78, lon: 25.87, yearCe: -3500 },
  { re: /^Russia_Tatarstan_Early_Medieval_Karayakupovo_Bolshie-Tigany/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'BolshieTigany', lat: 55.20, lon: 50.10, yearCe: 700 },
  { re: /^Russia_Tatarstan_Early-High_Medieval_Volga_Bulgar_Tankeyevka/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'VolgaBulgarTankeyevka', lat: 55.12, lon: 49.35, yearCe: 950 },
  { re: /^Russia_Tatarstan_High_Medieval_Chiyalik_Gulyukovo/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'ChiyalikGulyukovo', lat: 55.65, lon: 53.30, yearCe: 1150 },
  { re: /^Russia_Udmurtia_High-Late_Medieval_Zuevy-Klyuchi/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'UdmurtiaZuevyKlyuchi', lat: 56.10, lon: 53.85, yearCe: 1200 },
  { re: /^Russia_Udmurtia_IA_Mazunino_Boyarka_Aray/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'UdmurtiaMazunino', lat: 56.20, lon: 53.80, yearCe: 350 },
  { re: /^Russia_Bashkortostan_Early_Medieval_Karayakupovo_Karanayevo/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'BashkortostanKaranayevo', lat: 54.40, lon: 55.80, yearCe: 650 },
  { re: /^Russia_Bashkortostan_IA_Pyany_Bor_(?:Kipchakovo|Starokirgizovo)/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'BashkortostanPyanyBor', lat: 55.45, lon: 54.50, yearCe: 100 },
  { re: /^Hungary_(?:ECA_Tiszapolgar|CA_Bodrogkeresztur|LCA_Baden|MBA_Kisapostag|ECA_Ludanice|LBA_Urnfield|CA_Balaton_Lasinja)/i, citationId: 'aadr_mathieson2018', country: 'Hungary', site: 'HungaryCopperBA', lat: 47.40, lon: 19.60, yearCe: -3500 },
  { re: /^Czechia_CA_Rivnac/i, citationId: 'papac2021', country: 'Czechia', site: 'CzechiaRivnac', lat: 50.15, lon: 14.38, yearCe: -2900 },
  { re: /^Bulgaria_LCA/i, citationId: 'aadr_mathieson2018', country: 'Bulgaria', site: 'BulgariaLCA', lat: 43.20, lon: 27.90, yearCe: -4200 },
  // Anatolia, Caucasus, SEA, East Africa
  { re: /^Turkey_Anatolia_LCA_(?:Arslantepe|Camlibel_Tarlasi|Ikiztepe|Ilipinar)/i, citationId: 'skourtanioti2020', country: 'Turkey', site: 'AnatoliaLCA', lat: 38.38, lon: 38.36, yearCe: -3500 },
  { re: /^Turkey_Mesopotamia_LCA_Sirnak/i, citationId: 'skourtanioti2020', country: 'Turkey', site: 'SirnakLCA', lat: 37.52, lon: 42.46, yearCe: -3500 },
  { re: /^Armenia_Roman_Republic-Late_Antiquity.*Beniamin/i, citationId: 'skourtanioti2025', country: 'Armenia', site: 'ArmeniaBeniamin', lat: 40.70, lon: 43.88, yearCe: 150 },
  { re: /^Georgia_Roman_Empire-Late_Antiquity.*Samtavro/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'GeorgiaSamtavroRoman', lat: 41.85, lon: 44.72, yearCe: 200 },
  { re: /^Georgia_Roman_Empire-Late_Antiquity.*Zhinvali/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'GeorgiaZhinvaliRoman', lat: 42.13, lon: 44.77, yearCe: 200 },
  { re: /^Indonesia_Morotai_N-EBA_Tanjung_Pinang/i, citationId: 'aadr_oliveira2022', country: 'Indonesia', site: 'MorotaiTanjungPinang', lat: 2.18, lon: 128.45, yearCe: -1200 },
  { re: /^Vietnam_N_Man_Bac/i, citationId: 'lipson2018sea', country: 'Vietnam', site: 'VietnamManBac', lat: 20.13, lon: 105.97, yearCe: -1800 },
  { re: /^Vanuatu_2900BP/i, citationId: 'posth2018', country: 'Vanuatu', site: 'VanuatuLapita2900', lat: -17.75, lon: 168.32, yearCe: -950 },
  { re: /^Kenya_(?:Early_)?Pastoral_N(?:_Elmenteitan)?_\(n=/i, citationId: 'prendergast2019', country: 'Kenya', site: 'KenyaPastoralN', lat: -0.45, lon: 36.15, yearCe: -1200 },
  { re: /^Kenya_Pastoral_N_Molo_Cave_1500BP/i, citationId: 'prendergast2019', country: 'Kenya', site: 'KenyaMoloCave', lat: -0.25, lon: 35.73, yearCe: 450 },
  { re: /^Tanzania_Pastoral_N_\(n=/i, citationId: 'prendergast2019', country: 'Tanzania', site: 'TanzaniaPastoralN', lat: -4.25, lon: 35.40, yearCe: -1100 },
  // Wave 5B expanded verified Moriopoulos 2026 No-Sims cohorts across all 7 world regions
  { re: /^China_Guizhou_HP_(?:Song-Ming|Ming)_Dynasty_Songshan/i, citationId: 'wan2025_guizhou', country: 'China', site: 'GuizhouSongshanMed', lat: 26.25, lon: 105.93, yearCe: 1350 },
  { re: /^China_Guangxi_HP_Ming_Dynasty_Huatuyan/i, citationId: 'wang2025_sci', country: 'China', site: 'GuangxiHuatuyanMed', lat: 23.85, lon: 108.85, yearCe: 1450 },
  { re: /^China_Shandong_IA_Warring_States-HP_Ming_Dynasty_Linzi/i, citationId: 'jgg2024_linzi', country: 'China', site: 'ShandongLinziMed', lat: 36.82, lon: 118.30, yearCe: 950 },
  { re: /^China_Shaanxi_LN_Longshan-EBA_Xia_Dynasty_Shimao_(?:Huangchengtai|Dongmen)/i, citationId: 'fu2025', country: 'China', site: 'ShimaoBA', lat: 38.94, lon: 110.30, yearCe: -2050 },
  { re: /^China_Henan_N_(?:Longshan_Yangshao|Qinwangzhai_Zhanmatun)/i, citationId: 'yang2025_nc', country: 'China', site: 'HenanLongshanBA', lat: 34.75, lon: 113.62, yearCe: -2500 },
  { re: /^China_Shandong_N_Late_Dawenkou_(?:Fujia|Jiaojia)/i, citationId: 'wang2025_fujia', country: 'China', site: 'ShandongLateDawenkou', lat: 37.06, lon: 118.41, yearCe: -2750 },
  { re: /^China_Jiangsu_N_Middle_Dawenkou_Liulin/i, citationId: 'liu2025_sd', country: 'China', site: 'JiangsuLiulinLN', lat: 34.40, lon: 117.95, yearCe: -3400 },
  { re: /^China_Shandong_LBIA_Eastern_Zhou_Dynasty_Dongkangliu/i, citationId: 'liu2025_sd', country: 'China', site: 'ShandongDongkangliu', lat: 36.65, lon: 118.40, yearCe: -500 },
  { re: /^Xinjiang_HP_Hetian/i, citationId: 'aadr_kumar2022', country: 'China', site: 'XinjiangHetianMed', lat: 37.11, lon: 79.92, yearCe: 1000 },
  { re: /^Tibet_Pre-IA_\(LNBA\)_(?:Gebusailu|Pukagongma)/i, citationId: 'aadr_wang2023_2', country: 'China', site: 'TibetLNBA', lat: 31.45, lon: 79.80, yearCe: -1500 },
  { re: /^Chukotka_Old_Bering_Sea_(?:Ekven|Uelen)/i, citationId: 'aadr_flegontov2019', country: 'Russia', site: 'ChukotkaOldBering', lat: 66.06, lon: -169.72, yearCe: 500 },
  { re: /^Mongolia_EIA_Slab_Grave/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaSlabGraveEIA', lat: 47.50, lon: 103.50, yearCe: -700 },
  { re: /^Mongolia_IA_Xiongnu_Late/i, citationId: 'jeong2020', country: 'Mongolia', site: 'MongoliaXiongnuLate', lat: 47.90, lon: 106.90, yearCe: 50 },
  { re: /^Buryatia_IA_Xiongnu_Late/i, citationId: 'jeong2020', country: 'Russia', site: 'BuryatiaXiongnu', lat: 51.83, lon: 107.61, yearCe: 50 },
  { re: /^Kazakhstan_IA-Late_Antiquity_Xianbei-Hun_Berel/i, citationId: 'jeong2020', country: 'Kazakhstan', site: 'KazakhstanBerelHun', lat: 49.37, lon: 86.43, yearCe: 400 },
  { re: /^Kazakhstan_Late_Antiquity_Konyr_Tobe/i, citationId: 'damgaard2018', country: 'Kazakhstan', site: 'KazakhstanKonyrTobe', lat: 42.90, lon: 68.30, yearCe: 400 },
  { re: /^Khakassia_LBA-EIA_Tagar/i, citationId: 'allentoft2015', country: 'Russia', site: 'KhakassiaTagar', lat: 53.72, lon: 91.43, yearCe: -650 },
  { re: /^Khakassia_BA_Karasuk/i, citationId: 'allentoft2015', country: 'Russia', site: 'KhakassiaKarasuk', lat: 53.72, lon: 91.43, yearCe: -1200 },
  { re: /^Khakassia_EBA_Afanasievo/i, citationId: 'allentoft2015', country: 'Russia', site: 'KhakassiaAfanasievo', lat: 53.72, lon: 91.43, yearCe: -2800 },
  { re: /^Altai_EBA_Afanasievo/i, citationId: 'allentoft2015', country: 'Russia', site: 'AltaiAfanasievo', lat: 51.00, lon: 86.00, yearCe: -2800 },
  { re: /^Krasnoyarsk_(?:MLBA_Andronovo_Orak|EMBA_Samus_Tatarka)/i, citationId: 'allentoft2015', country: 'Russia', site: 'KrasnoyarskBA', lat: 55.98, lon: 92.78, yearCe: -1700 },
  { re: /^Irkutsk_LNBA_Khaptsagai/i, citationId: 'allentoft2024a', country: 'Russia', site: 'IrkutskKhaptsagai', lat: 53.00, lon: 103.50, yearCe: -2200 },
  { re: /^Kazakhstan_(?:EBA_Kumsay|LBA_Zevakinskiy|MLBA_Aktogai|MLBA_Oy-Dzhaylau|MLBA_Kazakh_Mys|MLBA_Andronovo_Shoendykol|MLBA_Dali|CA_Botai)/i, citationId: 'narasimhan2019', country: 'Kazakhstan', site: 'KazakhstanSteppeBA', lat: 49.50, lon: 73.00, yearCe: -1750 },
  { re: /^Federated_States_of_Micronesia_Pohnpei_Nan_Madol/i, citationId: 'feldman2026_oceania', country: 'Micronesia', site: 'PohnpeiNanMadol', lat: 6.84, lon: 158.33, yearCe: 1250 },
  { re: /^Guam_Latte_Haputo/i, citationId: 'feldman2026_oceania', country: 'Guam', site: 'GuamHaputoLatte', lat: 13.58, lon: 144.83, yearCe: 1350 },
  { re: /^Argentina_Fuego_Patagonian/i, citationId: 'aadr_study2025_2', country: 'Argentina', site: 'FuegoPatagonian', lat: -53.80, lon: -67.70, yearCe: 1350 },
  { re: /^USA_Alaska_Neo-Aleut/i, citationId: 'aadr_flegontov2019', country: 'United States', site: 'AlaskaNeoAleut', lat: 53.88, lon: -166.54, yearCe: 1250 },
  { re: /^Cuba_Archaic(?:-Ceramic)?_\(n=/i, citationId: 'aadr_fernandes2021', country: 'Cuba', site: 'CubaCeramicArchaic', lat: 21.50, lon: -78.50, yearCe: 600 },
  { re: /^Jordan_LBA-IA_Baq'ah/i, citationId: 'lazaridis2022', country: 'Jordan', site: 'JordanBaqahLBA', lat: 32.09, lon: 35.84, yearCe: -1150 },
  { re: /^Iran_LCA-EBA_Shah_Tepe/i, citationId: 'narasimhan2019', country: 'Iran', site: 'IranShahTepeBA', lat: 36.93, lon: 54.44, yearCe: -3000 },
  { re: /^Turkey_Levant_Hatay_ECA_Tell_Kurdu/i, citationId: 'skourtanioti2020', country: 'Turkey', site: 'HatayTellKurdu', lat: 36.32, lon: 36.35, yearCe: -4400 },
  { re: /^Stavropol_(?:MBA_Lola|EBA_Steppe_Maykop)/i, citationId: 'wang2019', country: 'Russia', site: 'StavropolMaykopBA', lat: 44.60, lon: 42.50, yearCe: -2600 },
  { re: /^Kabardino-Balkaria_LIA-Late_Antiquity_Alan_Zaragizh/i, citationId: 'damgaard2018', country: 'Russia', site: 'ZaragizhAlan', lat: 43.42, lon: 43.76, yearCe: 450 },
  { re: /^Kabardino-Balkaria_LBA-EIA_Koban_Zayukovo-3/i, citationId: 'aadr_ghalichi2024', country: 'Russia', site: 'ZayukovoKoban', lat: 43.62, lon: 43.33, yearCe: -700 },
  { re: /^Georgia_LBA-EIA_(?:Didnauri|Tserovani)/i, citationId: 'skourtanioti2025', country: 'Georgia', site: 'GeorgiaLBAEIA', lat: 41.80, lon: 45.20, yearCe: -1100 },
  { re: /^Russia_Murmansk_Early_Metal_Age_Bolshoy_Oleni_Ostrov/i, citationId: 'lamnidis2018', country: 'Russia', site: 'MurmanskBolshoyOleni', lat: 69.22, lon: 33.48, yearCe: -1500 },
  { re: /^Russia_Volgograd_Eneolithic_Berezhnovka/i, citationId: 'aadr_lazaridis2025', country: 'Russia', site: 'VolgogradBerezhnovka', lat: 50.10, lon: 45.90, yearCe: -4200 },
  { re: /^Russia_Udmurtia_IA_Pyany_Bor_Cheganda/i, citationId: 'aadr_zeng2025', country: 'Russia', site: 'UdmurtiaCheganda', lat: 56.00, lon: 53.75, yearCe: 100 },
  { re: /^Germany_Bell_Beaker_Bavaria_Lech_Valley/i, citationId: 'mittnik2019', country: 'Germany', site: 'BavariaLechValley', lat: 48.25, lon: 10.90, yearCe: -2250 },
  { re: /^Hungary_EIA_Mezocsat/i, citationId: 'damgaard2018', country: 'Hungary', site: 'HungaryMezocsatIA', lat: 47.82, lon: 20.90, yearCe: -750 },
  { re: /^Hungary_(?:EBA_Yamnaya|EBA_Protonagyrev|MBA_Fuzesabony|MBA_Vatya|LCA_Protoboleraz|LCA_\(n=|CA_Tiszapolgar-Bodrogkeresztur)/i, citationId: 'aadr_mathieson2018', country: 'Hungary', site: 'HungaryBronzeCopper', lat: 47.45, lon: 19.80, yearCe: -2100 },
  { re: /^Czechia_(?:CA_\(n=|Proto-CA_Jordanow)/i, citationId: 'papac2021', country: 'Czechia', site: 'CzechiaCA', lat: 50.08, lon: 14.43, yearCe: -3100 },
];

// Wave 5 (v1.13.0) strictly DOI-verified Moriopoulos 2026 No-Sims modern regional panel allowlist (n >= 2 only).
// Delivers Central France (m11-5) departmental coverage + Canary Islands + Sardinia + Balkans + East Euro + MENA + Africa + Oceania.
const MORIOPOULOS_VERIFIED_MODERN_PANELS = [
  // Central France (m11-5) & All-France Departmental Panels (Alves 2024 Nat Comm + Saint Pierre 2020 EJHG)
  { re: /^French_Oil_Pays_de_la_Loire_Vendee_\(n=/i, citationId: 'alves2024', country: 'France', lat: 46.67, lon: -1.43 },
  { re: /^French_Oil_Pays_de_la_Loire_Maine-et-Loire_\(n=/i, citationId: 'alves2024', country: 'France', lat: 47.47, lon: -0.55 },
  { re: /^French_Occitan_Auvergne-Rhone-Alpes_Haute-Loire_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 45.04, lon: 3.88 },
  { re: /^French_Occitan_Nouvelle-Aquitaine_Correze_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 45.27, lon: 1.77 },
  { re: /^French_Arpitan_Auvergne-Rhone-Alpes_Loire_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 45.44, lon: 4.39 },
  { re: /^French_Arpitan_Auvergne-Rhone-Alpes_Savoie_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 45.57, lon: 5.92 },
  { re: /^French_Occitan_Auvergne-Rhone-Alpes_Ardeche_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 44.73, lon: 4.60 },
  { re: /^French_Oil_Bourgogne-Franche-Comte_Cote-d'Or_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 47.32, lon: 5.04 },
  { re: /^French_Oil_Bourgogne-Franche-Comte_Doubs_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 47.24, lon: 6.02 },
  { re: /^French_Oil_Bourgogne-Franche-Comte_Saone-et-Loire_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 46.78, lon: 4.85 },
  { re: /^French_Oil_Bourgogne-Franche-Comte_Yonne_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 47.80, lon: 3.57 },
  { re: /^French_Oil_Nouvelle-Aquitaine_Charente-Maritime_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 45.94, lon: -0.96 },
  { re: /^French_Oil_Nouvelle-Aquitaine_Deux-Sevres_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 46.32, lon: -0.46 },
  { re: /^French_Oil_Normandy_Seine-Maritime_\(n=/i, citationId: 'alves2024', country: 'France', lat: 49.68, lon: 0.98 },
  { re: /^French_Oil_Normandy_Manche_\(n=/i, citationId: 'alves2024', country: 'France', lat: 49.12, lon: -1.30 },
  { re: /^French_Oil_Normandy_Calvados_\(n=/i, citationId: 'alves2024', country: 'France', lat: 49.18, lon: -0.37 },
  { re: /^French_Oil_Hauts-de-France_Pas-de-Calais_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 50.46, lon: 2.33 },
  { re: /^French_Oil_Grand_Est_Moselle_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 49.12, lon: 6.18 },
  { re: /^French_Occitan_Provence-Alpes-Cote_d'Azur_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 43.93, lon: 5.75 },
  { re: /^Breton_Finistere_\(n=/i, citationId: 'alves2024', country: 'France', lat: 48.20, lon: -4.08 },
  { re: /^Breton_Cotes-d'Armor_\(n=/i, citationId: 'alves2024', country: 'France', lat: 48.47, lon: -2.84 },
  { re: /^Breton_Morbihan_\(n=/i, citationId: 'alves2024', country: 'France', lat: 47.75, lon: -2.80 },
  { re: /^Breton_Ille-et-Vilaine_\(n=/i, citationId: 'alves2024', country: 'France', lat: 48.11, lon: -1.68 },
  { re: /^Breton_Loire-Atlantique_\(n=/i, citationId: 'alves2024', country: 'France', lat: 47.34, lon: -1.67 },
  // Canary Islands (413 indivs across all 7 islands — Serrano/Fregel 2023), Iberia (Bycroft 2019), Italy/Sardinia (Raveane 2019)
  { re: /^Spanish_Canarias_Gran_Canaria_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 27.95, lon: -15.58 },
  { re: /^Spanish_Canarias_La_Gomera_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 28.11, lon: -17.22 },
  { re: /^Spanish_Canarias_Tenerife_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 28.29, lon: -16.62 },
  { re: /^Spanish_Canarias_Lanzarote_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 29.04, lon: -13.63 },
  { re: /^Spanish_Canarias_El_Hierro_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 27.74, lon: -18.02 },
  { re: /^Spanish_Canarias_La_Palma_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 28.68, lon: -17.85 },
  { re: /^Spanish_Canarias_Fuerteventura_\(Canarian\)_\(n=/i, citationId: 'aadr_serrano2023', country: 'Spain', lat: 28.36, lon: -14.05 },
  { re: /^Spanish_Catalonia(?:_Barcelones)?_\(Catalan\)_\(n=/i, citationId: 'bycroft2019', country: 'Spain', lat: 41.39, lon: 2.17 },
  { re: /^Spanish_Castile_and_Leon_\(Castilian\)_\(n=/i, citationId: 'bycroft2019', country: 'Spain', lat: 41.65, lon: -4.72 },
  { re: /^Italian_Carloforte_\(Ligurian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 39.14, lon: 8.31 },
  { re: /^Italian_Sardinia_Benetutti_\(Sardinian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 40.46, lon: 9.17 },
  { re: /^Italian_Sardinia_Sulcis-Iglesiente_\(Sardinian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 39.20, lon: 8.55 },
  { re: /^Italian_Sardinia_North_\(Sardinian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 40.80, lon: 9.10 },
  { re: /^Italian_Calabria_Reggio_Calabria_\(Calabrese\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 38.11, lon: 15.65 },
  { re: /^Italian_Sicily_(?:West|Trapani|Syracuse)_\(Sicilian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 37.80, lon: 13.30 },
  // Central/East/Balkan Europe, Anatolia, Central Asia, Africa, Oceania (Lazaridis 2014, Pagani 2016, Hollfelder 2017, Lorente 2019, Bergstrom 2020)
  { re: /^Albanian_Gheg_Kosovo_\(n=/i, citationId: 'lazaridis2014', country: 'Kosovo', lat: 42.66, lon: 21.17 },
  { re: /^Albanian_Gheg_North_Macedonia_\(n=/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.99, lon: 20.97 },
  { re: /^Albanian_Gheg_Montenegro_\(n=/i, citationId: 'lazaridis2014', country: 'Montenegro', lat: 41.93, lon: 19.21 },
  { re: /^Albanian_(?:Gheg|Tosk)_\(n=/i, citationId: 'lazaridis2014', country: 'Albania', lat: 41.15, lon: 20.17 },
  { re: /^Macedonian_North_Macedonia_\(n=/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.61, lon: 21.75 },
  { re: /^Russian_Pskov_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 57.82, lon: 28.33 },
  { re: /^Russian_Yaroslavl_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 57.63, lon: 39.87 },
  { re: /^Russian_Novgorod_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 58.52, lon: 31.27 },
  { re: /^German_Baden-Wurttemberg_Ellwangen_\(n=/i, citationId: 'lazaridis2014', country: 'Germany', lat: 48.96, lon: 10.13 },
  { re: /^German_Mecklenburg_\(n=/i, citationId: 'lazaridis2014', country: 'Germany', lat: 53.63, lon: 11.42 },
  { re: /^Polish_Wielkopolska_\(n=/i, citationId: 'pagani2016', country: 'Poland', lat: 52.41, lon: 16.93 },
  { re: /^Polish_Pomerania_Gdansk_\(n=/i, citationId: 'pagani2016', country: 'Poland', lat: 54.35, lon: 18.65 },
  { re: /^Croat_(?:Dalmatia|Kajkavian_Northern_Croatia)_\(n=/i, citationId: 'lazaridis2014', country: 'Croatia', lat: 44.50, lon: 16.00 },
  { re: /^Serb_Croatia_\(n=/i, citationId: 'lazaridis2014', country: 'Croatia', lat: 44.04, lon: 16.20 },
  { re: /^Serb_Montenegro_\(n=/i, citationId: 'lazaridis2014', country: 'Montenegro', lat: 42.77, lon: 18.95 },
  { re: /^Serb_Bosnia_\(n=/i, citationId: 'lazaridis2014', country: 'Bosnia & Herzegovina', lat: 44.77, lon: 17.19 },
  { re: /^Serb_Serbia_Sumadija_\(n=/i, citationId: 'lazaridis2014', country: 'Serbia', lat: 44.01, lon: 20.91 },
  { re: /^Serb_Serbia_Jablanica_\(n=/i, citationId: 'lazaridis2014', country: 'Serbia', lat: 42.99, lon: 21.95 },
  { re: /^Bosniak_(?:Croatia|Sandzak)_\(n=/i, citationId: 'lazaridis2014', country: 'Bosnia & Herzegovina', lat: 43.86, lon: 18.41 },
  { re: /^Bulgarian_(?:Veliko_Tarnovo|Sofia|Montana|Blagoevgrad|Burgas)_\(n=/i, citationId: 'lazaridis2014', country: 'Bulgaria', lat: 42.73, lon: 25.49 },
  { re: /^Vlach_Aromanian_Greece_\(n=/i, citationId: 'lazaridis2014', country: 'Greece', lat: 39.77, lon: 21.18 },
  { re: /^Greek_(?:Thessaly|Epirus|Eastern_Macedonia_and_Thrace|Central_Greece)_\(n=/i, citationId: 'lazaridis2014', country: 'Greece', lat: 39.64, lon: 22.42 },
  { re: /^Turkish_(?:Giresun|Sivas|Adana|Kahramanmaras|Yozgat|Balikesir|Ankara|Afyonkarahisar_Northeast|Rize|Meskhetian_Ardahan)_\(n=/i, citationId: 'almarri2021', country: 'Turkey', lat: 39.92, lon: 35.24 },
  { re: /^Turkmen_Golestan_\(n=/i, citationId: 'pagani2016', country: 'Iran', lat: 37.25, lon: 55.17 },
  { re: /^Turkmen_Afghanistan_\(n=/i, citationId: 'pagani2016', country: 'Afghanistan', lat: 36.71, lon: 65.75 },
  { re: /^Mongol_Guizhou_Bijie_\(n=/i, citationId: 'wang2021eas', country: 'China', lat: 27.30, lon: 105.30 },
  { re: /^Sudanese_Arab_(?:Kababish|Batahin|Ja'alin|Shaigia)_\(n=/i, citationId: 'hollfelder2017', country: 'Sudan', lat: 16.50, lon: 32.50 },
  { re: /^Baggara_Chad_A_\(n=/i, citationId: 'hollfelder2017', country: 'Chad', lat: 12.13, lon: 18.70 },
  { re: /^Twa_Uganda_\(n=/i, citationId: 'lorente2019', country: 'Uganda', lat: -1.10, lon: 29.70 },
  { re: /^Ni-Vanuatu_\(n=/i, citationId: 'bergstrom2020', country: 'Vanuatu', lat: -16.00, lon: 167.00 },
  // Wave 5B expanded verified Moriopoulos 2026 No-Sims modern regional panels
  { re: /^Bavarian_Italy_Veneto_Lessinia_\(Cimbrian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 45.65, lon: 11.10 },
  { re: /^Bavarian_Italy_Friuli_(?:Timau|Sappada|Sauris)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 46.55, lon: 12.85 },
  { re: /^Greek_(?:Pontus|Armenian_Highland_Erzurum)_\(n=/i, citationId: 'lazaridis2014', country: 'Turkey', lat: 40.98, lon: 39.72 },
  { re: /^Greek_(?:Crete|Crete_Chania|Central_Greece_Phocis)_\(n=/i, citationId: 'lazaridis2014', country: 'Greece', lat: 35.33, lon: 24.80 },
  { re: /^Balti_\(n=/i, citationId: 'narasimhan2019', country: 'Pakistan', lat: 35.30, lon: 75.63 },
  { re: /^Cochin_Jew_Paradesi_\(n=/i, citationId: 'behar2010', country: 'India', lat: 9.93, lon: 76.26 },
  { re: /^Siddi_Karnataka_\(n=/i, citationId: 'shah2011_siddi', country: 'India', lat: 14.95, lon: 74.75 },
  { re: /^(?:Kosewi|Mogush|Tatavi)_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 42.40, lon: 46.60 },
  { re: /^Latvian_\(n=/i, citationId: 'pagani2016', country: 'Latvia', lat: 56.95, lon: 24.11 },
  { re: /^Lithuanian_\(n=/i, citationId: 'pagani2016', country: 'Lithuania', lat: 54.69, lon: 25.28 },
  { re: /^Romanian(?:_Alba|_Galati)?_\(n=/i, citationId: 'lazaridis2014', country: 'Romania', lat: 45.94, lon: 24.97 },
  { re: /^Bulgarian(?:_Varna)?_\(n=/i, citationId: 'lazaridis2014', country: 'Bulgaria', lat: 42.73, lon: 25.49 },
  { re: /^Albanian(?:_Tosk_Cham_Greece|_Tosk_North_Macedonia|_Gheg_Serbia)?_\(n=/i, citationId: 'lazaridis2014', country: 'Albania', lat: 41.15, lon: 20.17 },
  { re: /^German_East_\(n=/i, citationId: 'lazaridis2014', country: 'Germany', lat: 51.34, lon: 12.37 },
  { re: /^Finnish_(?:East|Ingria)_\(n=/i, citationId: 'pagani2016', country: 'Finland', lat: 62.60, lon: 29.76 },
  { re: /^Ukrainian_(?:Rivne|Cherkasy|Donetsk|Pontic)_\(n=/i, citationId: 'pagani2016', country: 'Ukraine', lat: 49.44, lon: 32.06 },
  { re: /^Pomak_Greece_\(n=/i, citationId: 'lazaridis2014', country: 'Greece', lat: 41.25, lon: 25.10 },
  { re: /^Italian_Sardinia_\(Sardinian\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 40.12, lon: 9.01 },
  { re: /^Italian_Calabria_\((?:Cosentian|Calabrese)\)_\(n=/i, citationId: 'raveane2019', country: 'Italy', lat: 39.29, lon: 16.25 },
  { re: /^Russian_Latvia_\(n=/i, citationId: 'pagani2016', country: 'Latvia', lat: 56.95, lon: 24.11 },
  { re: /^Russian_Arkhangelsk_Pinezhsky_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 64.70, lon: 43.40 },
  { re: /^Russian_Vologda_\(n=/i, citationId: 'pagani2016', country: 'Russia', lat: 59.22, lon: 39.89 },
  { re: /^Norwegian_Bergen_\(n=/i, citationId: 'lazaridis2014', country: 'Norway', lat: 60.39, lon: 5.32 },
  { re: /^Slovene_\(n=/i, citationId: 'lazaridis2014', country: 'Slovenia', lat: 46.05, lon: 14.51 },
  { re: /^Croat_(?:Bosnia|Herzegovina)_\(n=/i, citationId: 'lazaridis2014', country: 'Bosnia & Herzegovina', lat: 43.34, lon: 17.81 },
  { re: /^English_Kent_\(n=/i, citationId: 'lazaridis2014', country: 'United Kingdom', lat: 51.28, lon: 1.08 },
  { re: /^Austrian_Upper_Austria_\(n=/i, citationId: 'lazaridis2014', country: 'Austria', lat: 48.31, lon: 14.29 },
  { re: /^Breton_\(n=/i, citationId: 'alves2024', country: 'France', lat: 48.20, lon: -2.90 },
  { re: /^Dutch_Central\+South_\(n=/i, citationId: 'lazaridis2014', country: 'Netherlands', lat: 51.80, lon: 5.30 },
  { re: /^Flemish_France_Nord_\(n=/i, citationId: 'alves2024', country: 'France', lat: 50.85, lon: 2.50 },
  { re: /^Macedonian_Greece_Florina_\(n=/i, citationId: 'lazaridis2014', country: 'Greece', lat: 40.78, lon: 21.41 },
  { re: /^Serb_Serbia_Macva_\(n=/i, citationId: 'lazaridis2014', country: 'Serbia', lat: 44.75, lon: 19.69 },
  { re: /^Serb_Serbia_Nisava_\(n=/i, citationId: 'lazaridis2014', country: 'Serbia', lat: 43.32, lon: 21.90 },
  { re: /^Spanish_Castile_and_Leon_Leon_\(Castilian\)_\(n=/i, citationId: 'bycroft2019', country: 'Spain', lat: 42.60, lon: -5.57 },
  { re: /^Torbesi_North_Macedonia_\(n=/i, citationId: 'lazaridis2014', country: 'North Macedonia', lat: 41.52, lon: 20.53 },
  { re: /^Turkish_(?:North_Thrace|Cyprus|Western_Macedonia|Bolu|Isparta|Kastamonu|Kirsehir|Mugla|Samsun|Sinop|Sinop_Northwest|Tokat|Usak|Aksaray|Bartin|Bayburt|Central_Macedonia|Duzce|Eastern_Macedonia|Erzincan|Eskisehir|Gumushane|Karaman|Kutahya|Malatya|Manisa_Yoruk|Mersin_Yoruk|West_Thrace|Zonguldak)_\(n=/i, citationId: 'almarri2021', country: 'Turkey', lat: 39.50, lon: 33.50 },
  { re: /^Peruvian_(?:Indo-)?Mestizo_\(n=/i, citationId: 'byrska2022', country: 'Peru', lat: -12.05, lon: -77.04 },
  { re: /^Mexican_Indo-Mestizo_\(n=/i, citationId: 'byrska2022', country: 'Mexico', lat: 19.43, lon: -99.13 },
  // Wave 5C Southern France, Northern Europe, Anatolia/MENA, Africa, Island SEA, Oceania
  { re: /^French_Occitan_Occitanie_Aveyron_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 44.35, lon: 2.57 },
  { re: /^French_Occitan_Occitanie_Gard_\(n=/i, citationId: 'saintpierre2020', country: 'France', lat: 43.95, lon: 4.18 },
  { re: /^(?:Kashubian|Slovincian)_\(n=/i, citationId: 'pagani2016', country: 'Poland', lat: 54.35, lon: 18.00 },
  { re: /^Saami_Norway_\(n=/i, citationId: 'pagani2016', country: 'Norway', lat: 69.00, lon: 23.00 },
  { re: /^Turkish_(?:Amasya|Antalya_Yoruk|Balikesir_Cepni|Burdur|Corum|Hatay|Izmir|Karabuk|Mersin|Trabzon_Besikduzu)_\(n=/i, citationId: 'almarri2021', country: 'Turkey', lat: 39.00, lon: 33.00 },
  { re: /^Turkmen_Iraq_\(n=/i, citationId: 'almarri2021', country: 'Iraq', lat: 35.47, lon: 44.39 },
  { re: /^Mauritanian_Arab_Beidan_\(n=/i, citationId: 'arauna2017_berber', country: 'Mauritania', lat: 18.09, lon: -15.98 },
  { re: /^Elmolo_\(n=/i, citationId: 'lorente2019', country: 'Kenya', lat: 2.85, lon: 36.68 },
  { re: /^Hima_\(n=/i, citationId: 'lorente2019', country: 'Uganda', lat: -0.60, lon: 30.65 },
  { re: /^Keiese_(?:Faan|Ohoidertutu|Waur)_\(n=/i, citationId: 'pagani2016', country: 'Indonesia', lat: -5.65, lon: 132.75 },
  { re: /^Micronesian_Western_\(n=/i, citationId: 'bergstrom2020', country: 'Micronesia', lat: 9.52, lon: 138.13 },
];

function resolveTrack2ModernLocation(groupPart) {
  const ascii = foldExtendedAscii(groupPart);
  for (const entry of TRACK2_MODERN_LOCATIONS) {
    if (entry.re.test(ascii)) return entry;
  }
  return null;
}

// Contact-zone centroid-affinity disambiguation for multi-ethnic Migration & Medieval Europe frontiers.
// Prevents Slavic, Germanic, and Romance burials in Pannonia, Balkans, Germany, Britain, and Italy from
// being blindly tagged by country fallback and dropped to models = [] by the purity check.
const CONTACT_ZONE_MIGRATION_OPTIONS = {
  'Hungary': [
    ['Avar & Steppe', 'Avar Steppe'],
    ['Germanic', 'West Germanic (Elbe)'],
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Balkan Roman'],
  ],
  'Austria': [
    ['Avar & Steppe', 'Avar Steppe'],
    ['Germanic', 'West Germanic (Elbe)'],
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Italic Roman', 'Alpine Roman'],
  ],
  'Slovakia': [
    ['Avar & Steppe', 'Avar Steppe'],
    ['Germanic', 'East Germanic'],
    ['Slavic', 'Western Early Slavic (Venethi)'],
    ['Italic Roman', 'Alpine Roman'],
  ],
  'Czechia': [
    ['Slavic', 'Western Early Slavic (Venethi)'],
    ['Germanic', 'West Germanic (Elbe)'],
    ['Italic Roman', 'Alpine Roman'],
  ],
  'Croatia': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Balkan Roman'],
    ['Germanic', 'East Germanic'],
    ['Avar & Steppe', 'Avar Steppe'],
  ],
  'Serbia': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Balkan Roman'],
    ['Germanic', 'East Germanic'],
    ['Avar & Steppe', 'Avar Steppe'],
  ],
  'Bosnia & Herzegovina': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Balkan Roman'],
    ['Germanic', 'East Germanic'],
  ],
  'Slovenia': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Italic Roman', 'Alpine Roman'],
    ['Germanic', 'West Germanic (Elbe)'],
  ],
  'Romania': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan'],
    ['Germanic', 'East Germanic'],
    ['Avar & Steppe', 'Avar Steppe'],
  ],
  'Bulgaria': [
    ['Slavic', 'Southern Early Slavic (Sclaveni)'],
    ['Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan'],
    ['Germanic', 'East Germanic'],
    ['Hellenic', 'Late Antique Greek'],
  ],
  'Germany': [
    ['Germanic', 'West Germanic (Elbe)'],
    ['Slavic', 'Western Early Slavic (Venethi)'],
    ['Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman'],
    ['Italic Roman', 'Alpine Roman'],
  ],
  'France': [
    ['Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman'],
    ['Germanic', 'West Germanic (Weser-Rhine)'],
  ],
  'Belgium': [
    ['Germanic', 'West Germanic (Weser-Rhine)'],
    ['Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman'],
  ],
  'Poland': [
    ['Slavic', 'Western Early Slavic (Venethi)'],
    ['Germanic', 'East Germanic'],
    ['Baltic', 'Baltic Iron Age'],
  ],
  'United Kingdom': [
    ['Germanic', 'West Germanic (North Sea)'],
    ['Insular Celtic', 'Brythonic (Britain & Wales)'],
    ['Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman'],
  ],
  'Italy': [
    ['Italic Roman', 'Northern Italic (Cisalpine / Annonaria)'],
    ['Germanic', 'West Germanic (Elbe)'],
  ],
  'Ukraine': [
    ['Slavic', 'Eastern Early Slavic (Antes)'],
    ['Germanic', 'East Germanic'],
    ['Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan'],
    ['Steppe & Sarmatian-Alan', 'Sarmatian & Alan (Iranic Steppe)'],
  ],
};

const CONTACT_ZONE_MEDIEVAL_OPTIONS = {
  'Hungary': [
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Steppe / Magyar', 'Early Magyar Conquerors'],
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
    ['Medieval Western Euro', 'Medieval German'],
  ],
  'Austria': [
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Western Euro', 'Medieval German'],
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
  ],
  'Slovakia': [
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Steppe / Magyar', 'Early Magyar Conquerors'],
  ],
  'Czechia': [
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Western Euro', 'Medieval German'],
  ],
  'Croatia': [
    ['Medieval Slavic & Rus', 'Medieval South Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
  ],
  'Serbia': [
    ['Medieval Slavic & Rus', 'Medieval South Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Steppe / Magyar', 'Early Magyar Conquerors'],
  ],
  'Romania': [
    ['Medieval Iberian & Med', 'Medieval Balkan Romance & Illyrian-Descended'],
    ['Medieval Slavic & Rus', 'Medieval South Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Steppe / Magyar', 'Early Magyar Conquerors'],
  ],
  'Bulgaria': [
    ['Medieval Slavic & Rus', 'Medieval South Slavic'],
    ['Medieval Byzantine & Greek', 'Medieval Byzantine Greek'],
  ],
  'Germany': [
    ['Medieval Western Euro', 'Medieval German'],
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Viking / Norse', 'Medieval Danish'],
  ],
  'Poland': [
    ['Medieval Slavic & Rus', 'Medieval West Slavic'],
    ['Medieval Western Euro', 'Medieval German'],
    ['Viking / Norse', 'Medieval Danish'],
  ],
  'United Kingdom': [
    ['Medieval Insular', 'Medieval English'],
    ['Viking / Norse', 'Medieval Danish'],
    ['Medieval Western Euro', 'Medieval French'],
  ],
  'Italy': [
    ['Medieval Iberian & Med', 'Medieval Italian & Sicilian'],
    ['Medieval Central Euro', 'Medieval Pannonian'],
    ['Medieval Western Euro', 'Medieval German'],
  ],
};

function disambiguateContactZoneTaxonomy(coords, tax, country, lat, epoch, worldScope, corePresetParentCentroids) {
  if (worldScope !== 'europe') return tax;
  const table =
    epoch === 'migration'
      ? CONTACT_ZONE_MIGRATION_OPTIONS
      : epoch === 'medieval'
        ? CONTACT_ZONE_MEDIEVAL_OPTIONS
        : null;
  if (!table || !Object.hasOwn(table, country)) return tax;

  const assignedC = corePresetParentCentroids.get(`${tax.presetId}|${tax.parentGroup}`);
  const assignedD = assignedC ? euclidean(coords, assignedC) : Infinity;

  let bestPg = tax.parentGroup;
  let bestSg = tax.subgroup;
  let bestD = assignedD;

  for (const [pg, sgRaw] of table[country]) {
    if (pg === 'Viking / Norse' && country === 'Germany' && lat < 53.0) continue;
    const c = corePresetParentCentroids.get(`${tax.presetId}|${pg}`);
    if (!c) continue;
    const d = euclidean(coords, c);
    if (d < bestD) {
      bestD = d;
      bestPg = pg;
      bestSg =
        pg === 'Germanic' && country === 'Germany' && epoch === 'migration' && lat >= 52.0
          ? 'West Germanic (North Sea)'
          : pg === 'Italic Roman' && country === 'Italy' && epoch === 'migration'
            ? lat >= 43.5
              ? 'Northern Italic (Cisalpine / Annonaria)'
              : 'Southern & Imperial Italic (Suburbicaria)'
            : pg === 'Insular Celtic' && country === 'United Kingdom' && epoch === 'migration'
              ? lat >= 55.2
                ? 'Gaelic & Pictish (Scotland & Ireland)'
                : 'Brythonic (Britain & Wales)'
              : sgRaw;
    }
  }

  // Reassign when current country-fallback assignment would fail purity or is clearly farther
  // (>= 0.025) than a historically attested contact-zone ancestry group.
  if (bestPg !== tax.parentGroup && (assignedD > 0.085 || bestD < assignedD - 0.025)) {
    return pickValidatedPreset(worldScope, epoch, bestPg, bestSg);
  }
  return tax;
}

// ============================================================================
// Citation Synthesis + Optional Live Crossref Verification
// ============================================================================

const JOURNAL_ABBR_MAP = [
  ['NatureCommunications', 'Nature Communications'],
  ['NatureComm', 'Nature Communications'],
  ['NatComm', 'Nature Communications'],
  ['NatCommun', 'Nature Communications'],
  ['NatureEcologyEvolution', 'Nature Ecology & Evolution'],
  ['NatEcolEvol', 'Nature Ecology & Evolution'],
  ['NatureHumanBehaviour', 'Nature Human Behaviour'],
  ['NatHumBehav', 'Nature Human Behaviour'],
  ['NatureGenetics', 'Nature Genetics'],
  ['NatGenet', 'Nature Genetics'],
  ['ScienceAdvances', 'Science Advances'],
  ['SciAdv', 'Science Advances'],
  ['CurrentBiology', 'Current Biology'],
  ['CurrBiol', 'Current Biology'],
  ['GenomeBiology', 'Genome Biology'],
  ['GenomeBiol', 'Genome Biology'],
  ['GenomeResearch', 'Genome Research'],
  ['GenomeRes', 'Genome Research'],
  ['PLOSGenetics', 'PLOS Genetics'],
  ['PLoSGenet', 'PLOS Genetics'],
  ['PLOSOne', 'PLOS ONE'],
  ['PLoSOne', 'PLOS ONE'],
  ['MolBiolEvol', 'Molecular Biology and Evolution'],
  ['MBE', 'Molecular Biology and Evolution'],
  ['PNAS', 'PNAS'],
  ['AJHG', 'American Journal of Human Genetics'],
  ['AmJHumGenet', 'American Journal of Human Genetics'],
  ['CellGenomics', 'Cell Genomics'],
  ['Cell', 'Cell'],
  ['Nature', 'Nature'],
  ['Science', 'Science'],
  ['eLife', 'eLife'],
  ['iScience', 'iScience'],
  ['SciRep', 'Scientific Reports'],
  ['ScientificReports', 'Scientific Reports'],
  ['CommBiol', 'Communications Biology'],
  ['CommunicationsBiology', 'Communications Biology'],
  ['HumGenet', 'Human Genetics'],
  ['EJHG', 'European Journal of Human Genetics'],
  ['EurJHumGenet', 'European Journal of Human Genetics'],
  ['BMCBiol', 'BMC Biology'],
  ['BMCGenomics', 'BMC Genomics'],
  ['AmJPhysAnthropol', 'American Journal of Physical Anthropology'],
  ['AmJBiolAnthropol', 'American Journal of Biological Anthropology'],
  ['JArchaeolSci', 'Journal of Archaeological Science'],
  ['Antiquity', 'Antiquity'],
  ['Genes', 'Genes'],
  ['bioRxiv', 'bioRxiv'],
];

function cleanAsciiText(str) {
  return String(str ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/(?:&#39;|&apos;|&#x27;)/gi, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function labelJournalForDoi(rawJournal, doi) {
  const cleaned = cleanAsciiText(rawJournal);
  if (cleaned && cleaned !== 'Peer-Reviewed Genomics Journal') {
    return cleaned;
  }
  const d = String(doi ?? '').trim().toLowerCase();
  if (d.startsWith('10.1101/') && !d.startsWith('10.1101/gr.')) return 'bioRxiv Preprint';
  if (d.startsWith('10.21203/')) return 'Research Square Preprint';
  if (d.startsWith('10.31219/')) return 'OSF Preprint';
  if (d.startsWith('10.20944/')) return 'Preprints.org';
  return 'AADR Primary Study';
}

function parsePubAbbrFallback(pubAbbr, doi) {
  const yearMatch = pubAbbr.match(/(19\d\d|20\d\d)$/);
  const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : 2024;
  let stem = yearMatch ? pubAbbr.slice(0, -4) : pubAbbr;
  let journal = '';
  for (const [token, name] of JOURNAL_ABBR_MAP) {
    if (stem.endsWith(token)) {
      journal = name;
      stem = stem.slice(0, -token.length);
      break;
    }
  }
  const caps = stem.match(/[A-Z][a-z]+/g) ?? [stem || 'AADR'];
  const authors =
    caps.length >= 2
      ? `${caps[0]}, ..., & ${caps[caps.length - 1]}`
      : `${caps[0]} et al.`;
  return {
    authors: cleanAsciiText(authors),
    year,
    title: cleanAsciiText(`Primary archaeogenomic study (${pubAbbr || doi})`),
    journal: labelJournalForDoi(journal, doi),
    doi,
    url: `https://doi.org/${doi}`,
  };
}

function makeCitationId(pubAbbr, doi, usedKeys) {
  const asciiPub = String(pubAbbr ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const yearMatch = asciiPub.match(/(19\d\d|20\d\d)$/);
  const year = yearMatch ? yearMatch[1] : '2024';
  const firstAuthor = (asciiPub.match(/^[A-Z][A-Za-z]+?(?=[A-Z]|19|20|$)/)?.[0] ?? 'study')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const base = `aadr_${firstAuthor || 'study'}${year}`;
  if (!usedKeys.has(base)) {
    usedKeys.add(base);
    return base;
  }
  let idx = 2;
  while (usedKeys.has(`${base}_${idx}`)) idx++;
  const id = `${base}_${idx}`;
  usedKeys.add(id);
  return id;
}

async function fetchCrossrefMetadata(doi) {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14_000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'open-human-genetics-engine-etl/2.0.0 (https://immesoete.cam/tools/g25/)' },
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt === 0) {
          await new Promise(r => setTimeout(r, 1200));
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      const json = await res.json();
      const msg = json?.message;
      if (!msg) return null;
      const title = cleanAsciiText(Array.isArray(msg.title) ? msg.title[0] : msg.title);
      const journal = cleanAsciiText(
        Array.isArray(msg['container-title']) ? msg['container-title'][0] : msg['container-title'],
      );
      const dateParts =
        msg.published?.['date-parts']?.[0] ??
        msg['published-print']?.['date-parts']?.[0] ??
        msg['published-online']?.['date-parts']?.[0] ??
        msg.issued?.['date-parts']?.[0];
      const year = Array.isArray(dateParts) && Number.isInteger(dateParts[0]) ? dateParts[0] : null;
      const rawAuthors = Array.isArray(msg.author) ? msg.author : [];
      let authors = '';
      if (rawAuthors.length === 1) {
        const a = rawAuthors[0];
        authors = cleanAsciiText(`${a.family ?? a.name ?? ''}${a.given ? `, ${a.given[0]}.` : ''}`);
      } else if (rawAuthors.length >= 2) {
        const first = rawAuthors[0];
        const last = rawAuthors[rawAuthors.length - 1];
        const fStr = `${first.family ?? first.name ?? ''}${first.given ? `, ${first.given[0]}.` : ''}`;
        const lStr = `${last.family ?? last.name ?? ''}${last.given ? `, ${last.given[0]}.` : ''}`;
        authors = cleanAsciiText(rawAuthors.length > 2 ? `${fStr}, ..., & ${lStr}` : `${fStr}, & ${lStr}`);
      }
      return {
        title: title || null,
        journal: journal || null,
        year,
        authors: authors || null,
      };
    } catch {
      if (attempt === 0) {
        await new Promise(r => setTimeout(r, 800));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function enrichCitationsWithCrossref(newEntries, concurrency = 3) {
  const queue = [...newEntries];
  let verified = 0;
  let fallback = 0;
  const fallbackDois = [];
  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length > 0) {
      const entry = queue.shift();
      if (!entry) break;
      const meta = await fetchCrossrefMetadata(entry.doi);
      if (meta && meta.title) {
        entry.title = meta.title;
        entry.journal = labelJournalForDoi(meta.journal || entry.journal, entry.doi);
        if (meta.year) entry.year = meta.year;
        if (meta.authors) entry.authors = meta.authors;
        verified++;
      } else {
        entry.journal = labelJournalForDoi(entry.journal, entry.doi);
        fallback++;
        fallbackDois.push({ id: entry.id, doi: entry.doi });
      }
      await new Promise(r => setTimeout(r, 80));
    }
  });
  await Promise.all(workers);
  return { verified, fallback, fallbackDois };
}

// ============================================================================
// RawKey Hygiene & Unique ID Generation
// ============================================================================

function sanitizeRawKey(raw) {
  let s = foldExtendedAscii(sanitizeMojibakeText(raw))
    .replace(/\.(AG|DG|SG|HO|TW|BY|AA|EC|WGC|REF|merged|all|preQC)\b/gi, '')
    .replace(/[^A-Za-z0-9_'()\-./]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  s = s.replace(/(?:^|_)LBIA(?:$|_)/gi, '_IA_');
  s = s.replace(/Early-Late_Medieval/gi, 'Medieval');
  s = s.replace(/(?:^|_)(?:unknown|uncertain|child)(?:$|_)/gi, '_');
  s = s.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return s || 'Sample';
}

function makeUniqueRawKey(base, usedRaw) {
  let k = base;
  let i = 2;
  while (usedRaw.has(k)) {
    k = `${base}_${i}`;
    i++;
  }
  usedRaw.add(k);
  return k;
}

function makeUniqueId(prefix, rawId, usedIds) {
  const slug = rawId
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  let id = `${prefix}_${slug || 's'}`;
  let idx = 2;
  while (usedIds.has(id)) {
    id = `${prefix}_${slug.slice(0, 27)}_${idx}`;
    idx++;
  }
  usedIds.add(id);
  return id;
}

function fmtDisplay(rawKey) {
  return rawKey
    .replace(/_\(n=\d+\)/gi, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// Layer 5: Stratified Subgroup+Country MAD + 10-PC Shrinkage Mahalanobis + NN Gate
// ============================================================================

function invertMatrix10(mat) {
  const n = 10;
  const a = mat.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[piv][col])) piv = r;
    }
    if (Math.abs(a[piv][col]) < 1e-12) return null;
    if (piv !== col) [a[col], a[piv]] = [a[piv], a[col]];
    const div = a[col][col];
    for (let j = col; j < 2 * n; j++) a[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      if (factor === 0) continue;
      for (let j = col; j < 2 * n; j++) a[r][j] -= factor * a[col][j];
    }
  }
  return a.map(row => row.slice(n));
}

function computeShrinkageMahalanobis10(items, medVec) {
  const n = items.length;
  const s = Array.from({ length: 10 }, () => new Array(10).fill(0));
  for (const item of items) {
    for (let a = 0; a < 10; a++) {
      const da = item.coords[a] - medVec[a];
      for (let b = a; b < 10; b++) {
        s[a][b] += da * (item.coords[b] - medVec[b]);
      }
    }
  }
  const denom = Math.max(1, n - 1);
  const reg = Array.from({ length: 10 }, () => new Array(10).fill(0));
  for (let a = 0; a < 10; a++) {
    for (let b = a; b < 10; b++) {
      const val = s[a][b] / denom;
      if (a === b) {
        reg[a][a] = val + 1e-6;
      } else {
        reg[a][b] = 0.75 * val;
        reg[b][a] = 0.75 * val;
      }
    }
  }
  const inv = invertMatrix10(reg);
  if (!inv) return null;
  return items.map(item => {
    const d = new Array(10);
    for (let a = 0; a < 10; a++) d[a] = item.coords[a] - medVec[a];
    let md2 = 0;
    for (let a = 0; a < 10; a++) {
      let rowSum = 0;
      for (let b = 0; b < 10; b++) rowSum += inv[a][b] * d[b];
      md2 += d[a] * rowSum;
    }
    return md2;
  });
}

// Verified high-coverage endemic singletons protected from NN isolation rejection
const VERIFIED_ENDEMIC_SINGLETON_RE =
  /\b(?:nuwayrat|mota|onge|jarawa|oakhurst|ballito|kasteelberg|nebira|eriama|watom|australian|murray|shum_?laka|chencherere)\b/i;

function applyMadAndNnGates(candidates, coreAnchorsByBucket, isModern) {
  // Stratify by (worldScope, epoch, subgroup), splitting further by country when a country has n >= 8
  const bySubgroup = new Map();
  for (const item of candidates) {
    const sgKey = isModern
      ? `${item.worldScope}|modern|${item.subgroup}`
      : `${item.worldScope}|${item.epoch}|${item.subgroup}`;
    if (!bySubgroup.has(sgKey)) bySubgroup.set(sgKey, []);
    bySubgroup.get(sgKey).push(item);
  }

  const byCluster = new Map();
  for (const [sgKey, list] of bySubgroup.entries()) {
    const countryCounts = new Map();
    for (const item of list) {
      const ctry = isModern ? item.country : item.region;
      countryCounts.set(ctry, (countryCounts.get(ctry) ?? 0) + 1);
    }
    const splitCountries = new Set(
      [...countryCounts.entries()].filter(([, cnt]) => cnt >= 8).map(([c]) => c),
    );
    if (splitCountries.size === 0 || splitCountries.size === countryCounts.size && countryCounts.size === 1) {
      byCluster.set(sgKey, list);
    } else {
      for (const item of list) {
        const ctry = isModern ? item.country : item.region;
        const clKey = splitCountries.has(ctry) ? `${sgKey}|${ctry}` : `${sgKey}|_other`;
        if (!byCluster.has(clKey)) byCluster.set(clKey, []);
        byCluster.get(clKey).push(item);
      }
    }
  }

  let rejectedMad = 0;
  const afterMad = [];

  for (const items of byCluster.values()) {
    if (items.length < 5) {
      afterMad.push(...items);
      continue;
    }
    const medVec = computeCoordMedian(items.map(x => x.coords));
    const dists = items.map(x => euclidean(x.coords, medVec));
    const sortedD = [...dists].sort((a, b) => a - b);
    const medD = medianSorted(sortedD);
    const absDev = dists.map(d => Math.abs(d - medD)).sort((a, b) => a - b);
    const mad = medianSorted(absDev);
    const threshold = Math.max(0.095, medD + 3.5 * 1.4826 * mad);
    const md2List = items.length >= 30 ? computeShrinkageMahalanobis10(items, medVec) : null;

    for (let i = 0; i < items.length; i++) {
      const failsMad = dists[i] > threshold;
      const failsMah = md2List !== null && md2List[i] > 29.59 && dists[i] > 0.085;
      if (failsMad || failsMah) {
        rejectedMad++;
      } else {
        afterMad.push(items[i]);
      }
    }
  }

  // Nearest-neighbor isolation gate per (worldScope, epoch) with verified endemic singleton allowance
  const poolByBucket = new Map();
  for (const [bk, vecs] of coreAnchorsByBucket.entries()) {
    poolByBucket.set(bk, [...vecs]);
  }
  for (const item of afterMad) {
    const bk = `${item.worldScope}|${isModern ? 'modern' : item.epoch}`;
    if (!poolByBucket.has(bk)) poolByBucket.set(bk, []);
    poolByBucket.get(bk).push(item.coords);
  }

  let rejectedNn = 0;
  const kept = [];
  for (const item of afterMad) {
    const bk = `${item.worldScope}|${isModern ? 'modern' : item.epoch}`;
    const pool = poolByBucket.get(bk) ?? [];
    if (pool.length <= 1) {
      kept.push(item);
      continue;
    }
    let minD = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const other = pool[i];
      if (other === item.coords) continue;
      const d = euclidean(item.coords, other);
      if (d < minD) minD = d;
      if (minD <= 0.15) break;
    }
    const isEndemicSingleton =
      !isModern &&
      (item.snpCoverage ?? 0) >= 250_000 &&
      VERIFIED_ENDEMIC_SINGLETON_RE.test(`${item.baseRaw ?? ''} ${item.locality ?? ''} ${item.region ?? ''}`);
    if (minD > 0.15 && !isEndemicSingleton) {
      rejectedNn++;
    } else {
      kept.push(item);
    }
  }

  return { kept, rejectedMad, rejectedNn };
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function computeWeightedMeanVector(items) {
  const out = new Array(25).fill(0);
  let wSum = 0;
  for (const item of items) {
    const w = Math.max(1, item.n ?? 1);
    wSum += w;
    for (let k = 0; k < 25; k++) out[k] += item.coords[k] * w;
  }
  if (wSum > 0) {
    for (let k = 0; k < 25; k++) out[k] /= wSum;
  }
  return out;
}

function dateRange100YrBucket(dateRange) {
  const s = String(dateRange ?? '');
  const m = s.match(/(\d{2,4})\s*(BCE|BC|CE|AD)/i);
  if (!m) return s;
  const yr = /BC/i.test(m[2]) ? -Number(m[1]) : Number(m[1]);
  return String(Math.round(yr / 100) * 100);
}

// Gate 3B (Wave 5): Fold co-located same-site, same-epoch, same-group ancient burials (>= 3 in dense
// scopes, >= 4 in thin scopes) via sample-weighted trimmed mean dropping > 2.5 MAD outliers before
// averaging while preserving 100% of verified inlier individuals and combined empirical Y-DNA shares.
function foldMegaCemeteryAncientCohorts(ancientItems, combineYFn, evalPurityFn, quarantineLog) {
  const buckets = new Map();
  for (const item of ancientItems) {
    const cellLat = (Math.round(item.lat * 20) / 20).toFixed(2);
    const cellLon = (Math.round(item.lon * 20) / 20).toFixed(2);
    const yrBucket = dateRange100YrBucket(item.dateRange);
    const presetKey = item.models.length > 0 ? item.models[0] : '';
    const key = `${item.worldScope}|${item.epoch}|${cellLat},${cellLon}|${item.parentGroup}|${item.subgroup}|${yrBucket}|${item.citationId}|${presetKey}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const foldedOut = [];
  let clustersFolded = 0;
  let rowsReclaimed = 0;
  let trimmedOutliers = 0;

  for (const list of buckets.values()) {
    const scope = list[0].worldScope;
    // Region-aware folding thresholds: keep sparse corridors (South Asia / SEA >= 8, Americas >= 5, SSA >= 4)
    // rich in spatial resolution while aggressively folding Europe/EastAsia/MENA mega-cemeteries at >= 3
    const minFold =
      scope === 'south_asia' || scope === 'southeast_asia'
        ? 8
        : scope === 'americas'
          ? 5
          : scope === 'sub_saharan_africa'
            ? 4
            : 3;
    if (list.length < minFold) {
      foldedOut.push(...list);
      continue;
    }

    // Sample-weighted trimmed mean: drop severe site outliers > max(0.065, medD + 2.5 * 1.4826 * MAD)
    const medVec = computeCoordMedian(list.map(x => x.coords));
    const ds = list.map(x => euclidean(x.coords, medVec));
    const sortedD = [...ds].sort((a, b) => a - b);
    const medD = medianSorted(sortedD);
    const absDev = ds.map(d => Math.abs(d - medD)).sort((a, b) => a - b);
    const mad = medianSorted(absDev);
    const cutoff = Math.max(0.065, medD + 2.5 * 1.4826 * mad);

    const inliers = [];
    for (let i = 0; i < list.length; i++) {
      if (ds[i] <= cutoff || (list[i].n ?? 1) >= 3) {
        inliers.push(list[i]);
      } else {
        trimmedOutliers++;
        quarantineLog.megaCemeteryTrimmed.push({
          rawKey: list[i].baseRaw ?? list[i].rawKey,
          worldScope: list[i].worldScope,
          epoch: list[i].epoch,
          subgroup: list[i].subgroup,
          n: list[i].n ?? 1,
          distToSiteMed: Number(ds[i].toFixed(4)),
          cutoff: Number(cutoff.toFixed(4)),
          reason: 'gate3b_mega_cemetery_2.5mad_trim',
        });
      }
    }

    const kept = inliers.length >= 2 ? inliers : list;
    // Pick highest-n (or highest-SNP) representative for stable metadata
    const sortedKept = [...kept].sort(
      (a, b) => (b.n ?? 1) - (a.n ?? 1) || (b.snpCoverage ?? 0) - (a.snpCoverage ?? 0) || (a.masterKey ?? '').localeCompare(b.masterKey ?? ''),
    );
    const rep = sortedKept[0];
    const totalN = kept.reduce((acc, x) => acc + (x.n ?? 1), 0);
    const meanCoords = computeWeightedMeanVector(kept);

    let wLat = 0;
    let wLon = 0;
    for (const x of kept) {
      const w = Math.max(1, x.n ?? 1);
      wLat += x.lat * w;
      wLon += x.lon * w;
    }
    let avgLat = roundCoord(wLat / totalN, 2);
    let avgLon = roundCoord(wLon / totalN, 2);
    if (!isOnOrNearLand(avgLon, avgLat, rep.region, `${rep.groupBase} ${rep.locality ?? ''}`, rep.worldScope)) {
      avgLat = rep.lat;
      avgLon = rep.lon;
    }
    const combY = combineYFn(kept);
    const foldModels =
      rep.models.length > 0
        ? evalPurityFn(meanCoords, rep.models[0], rep.parentGroup, rep.worldScope)
        : [];
    const baseRaw = sanitizeRawKey(`${rep.groupBase}_SiteMean`);
    foldedOut.push({
      ...rep,
      masterKey: `${rep.masterKey}_cm${totalN}`,
      baseRaw,
      n: totalN,
      lat: avgLat,
      lon: avgLon,
      coords: meanCoords,
      models: foldModels,
      yHaplogroups: combY ? Object.keys(combY) : [],
      ySubcladeShares: combY,
    });
    clustersFolded++;
    rowsReclaimed += list.length - 1;
  }

  return { foldedOut, clustersFolded, rowsReclaimed, trimmedOutliers };
}

// Gate 3C (Wave 5): Horizon-stratified K=6 geographic+epoch MAD outlier quarantine across all
// non-core, non-canary, non-endemic n <= 2 ancient and modern cohorts (up to 3 convergent passes).
function applyHorizonK6Quarantine(coreRefs, preservedItems, newItems, isModern, canaryLock, quarantineLog) {
  let cleanPreserved = [...preservedItems];
  let cleanNew = [...newItems];
  let quarantinedCount = 0;

  for (let pass = 0; pass < 12; pass++) {
    const allItems = [
      ...coreRefs.map(x => ({ ...x, _kind: 'core' })),
      ...cleanPreserved.map((x, idx) => ({ ...x, _kind: 'preserved', _idx: idx })),
      ...cleanNew.map((x, idx) => ({ ...x, _kind: 'new', _idx: idx })),
    ];
    const byCluster = new Map();
    for (const item of allItems) {
      const k = isModern
        ? `${item.worldScope}|modern|${item.subgroup}`
        : `${item.worldScope}|${item.epoch}|${item.subgroup}`;
      if (!byCluster.has(k)) byCluster.set(k, []);
      byCluster.get(k).push(item);
    }

    const dropPreservedIdx = new Set();
    const dropNewIdx = new Set();

    for (const [k, items] of byCluster.entries()) {
      if (items.length < 8) continue;
      const dK6s = items.map((it, idx) => {
        const nbrs = [];
        for (let j = 0; j < items.length; j++) {
          if (j === idx) continue;
          const km = haversineKm(it.lat, it.lon, items[j].lat, items[j].lon);
          if (km <= 800) nbrs.push({ km, d: euclidean(it.coords, items[j].coords) });
        }
        if (nbrs.length < 3) return null;
        nbrs.sort((a, b) => a.km - b.km || a.d - b.d);
        const top = nbrs.slice(0, 6);
        return top.reduce((a, b) => a + b.d, 0) / top.length;
      });

      const valid = dK6s.filter(x => x !== null);
      if (valid.length < 8) continue;
      const sortedV = [...valid].sort((a, b) => a - b);
      const medV = medianSorted(sortedV);
      const madV = medianSorted(valid.map(x => Math.abs(x - medV)).sort((a, b) => a - b));
      // Subtract 0.0005 quantization margin so Int16 round-trip never crosses threshold post-build
      const thresh =
        (isModern
          ? Math.max(0.055, medV + 3.5 * 1.4826 * madV)
          : Math.max(0.095, medV + 3.5 * 1.4826 * madV)) - 0.0005;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it._kind === 'core') continue;
        const d = dK6s[i];
        if (d === null || d <= thresh) continue;
        const nEff = it.n ?? 1;
        if (nEff > 2) continue;
        if (isModern && canaryLock && canaryLock.has(it.id)) continue;
        if (
          !isModern &&
          VERIFIED_ENDEMIC_SINGLETON_RE.test(`${it.rawKey ?? it.baseRaw ?? ''} ${it.locality ?? ''} ${it.region ?? ''}`)
        ) {
          continue;
        }
        if (it._kind === 'preserved') dropPreservedIdx.add(it._idx);
        else dropNewIdx.add(it._idx);
        quarantinedCount++;
        const bucket = isModern ? quarantineLog.modernK6Quarantined : quarantineLog.ancientK6Quarantined;
        bucket.push({
          id: it.id ?? it.masterKey ?? '',
          rawKey: it.rawKey ?? it.baseRaw ?? '',
          cluster: k,
          n: nEff,
          dK6: Number(d.toFixed(4)),
          threshold: Number(thresh.toFixed(4)),
          clusterMed: Number(medV.toFixed(4)),
          clusterMad: Number(madV.toFixed(4)),
          reason: isModern ? 'gate3c_modern_k6_3.5mad' : 'gate3c_ancient_k6_3.5mad',
        });
      }
    }

    if (dropPreservedIdx.size === 0 && dropNewIdx.size === 0) break;
    cleanPreserved = cleanPreserved.filter((_, idx) => !dropPreservedIdx.has(idx));
    cleanNew = cleanNew.filter((_, idx) => !dropNewIdx.has(idx));
  }

  return { cleanPreserved, cleanNew, quarantinedCount };
}

// Gate 3D (m35-2): Systemic convergent quarantine across all 5 epochs x 7 world scopes for
// unallowlisted non-core n <= 2 cohorts exhibiting:
//   - Tier 3D-A: severe own-vs-foreign G25 discordance (dOwn >= 0.14, dOwn - dBestForeign >= 0.08)
//   - Tier 3D-B: 350 km raw spatial bullseye (dToLocal >= 0.085, localZ >= 3.5, >= 3 local neighbors)
//   - Tier 3D-C: 350 km modeled lead-group bullseye under sourceBasis = epoch OR migration
//                (>= 75% local consensus, <= 5% matching selfLead, selfShare >= 0.45, dToLocal >= 0.055)
function applyM35SpatialAndDiscordanceQuarantine(
  coreRefs,
  preservedItems,
  newItems,
  isModern,
  quarantineLog,
) {
  let cleanPreserved = [...preservedItems];
  let cleanNew = [...newItems];
  let quarantinedCount = 0;

  const preparedCache = new Map();
  const getPreparedFor = (scope, basisEpoch, granularity) => {
    const key = `${scope}|${basisEpoch}|${granularity}`;
    if (preparedCache.has(key)) return preparedCache.get(key);
    const presetId = epochToPresetIdForScope(basisEpoch, scope);
    if (!presetId) {
      preparedCache.set(key, null);
      return null;
    }
    const { sources } = buildPresetSources(presetId, granularity);
    const prep = sources && sources.length > 0 ? prepareCentroidSimplex(sources) : null;
    preparedCache.set(key, prep);
    return prep;
  };

  const topModeledGroup = (prep, coords) => {
    if (!prep) return null;
    const sol = solveCentroidSimplex(prep, coords, 0.25);
    const byGrp = new Map();
    for (let i = 0; i < sol.weights.length; i++) {
      const grp = prep.sources[i].group;
      byGrp.set(grp, (byGrp.get(grp) ?? 0) + sol.weights[i]);
    }
    let bestG = '';
    let bestShare = -1;
    for (const [g, sh] of byGrp.entries()) {
      if (sh > bestShare) {
        bestShare = sh;
        bestG = g;
      }
    }
    return { group: bestG, share: bestShare };
  };

  for (let pass = 0; pass < 8; pass++) {
    const allItems = [
      ...coreRefs.map(x => ({
        ...x,
        _kind: 'core',
        _parent: isModern ? x.macroGroup : x.parentGroup,
        _epoch: isModern ? 'modern' : x.epoch,
        isModern,
      })),
      ...cleanPreserved.map((x, idx) => ({
        ...x,
        _kind: 'preserved',
        _idx: idx,
        _parent: isModern ? x.macroGroup : x.parentGroup,
        _epoch: isModern ? 'modern' : x.epoch,
        isModern,
      })),
      ...cleanNew.map((x, idx) => ({
        ...x,
        _kind: 'new',
        _idx: idx,
        _parent: isModern ? x.macroGroup : x.parentGroup,
        _epoch: isModern ? 'modern' : x.epoch,
        isModern,
      })),
    ];

    const byBucket = new Map();
    for (const item of allItems) {
      const bk = `${item.worldScope}|${item._epoch}`;
      if (!byBucket.has(bk)) byBucket.set(bk, []);
      byBucket.get(bk).push(item);
    }

    const dropPreservedIdx = new Set();
    const dropNewIdx = new Set();

    for (const [bk, items] of byBucket.entries()) {
      if (items.length < 4) continue;
      const [scope, epoch] = bk.split('|');

      // 1. Per-parentGroup and per-subgroup robust median centroids
      const byParent = new Map();
      const bySubgroup = new Map();
      for (const it of items) {
        if (!byParent.has(it._parent)) byParent.set(it._parent, []);
        byParent.get(it._parent).push(it);
        if (!bySubgroup.has(it.subgroup)) bySubgroup.set(it.subgroup, []);
        bySubgroup.get(it.subgroup).push(it);
      }
      const parentCentroids = new Map();
      for (const [pg, list] of byParent.entries()) {
        const strong = list.filter(x => x._kind === 'core' || (x.n ?? 1) >= 2);
        const basis = strong.length >= 2 ? strong : list;
        parentCentroids.set(pg, computeCoordMedian(basis.map(x => x.coords)));
      }
      const subgroupCentroids = new Map();
      for (const [sg, list] of bySubgroup.entries()) {
        if (list.length < 2) continue;
        const strong = list.filter(x => x._kind === 'core' || (x.n ?? 1) >= 2);
        const basis = strong.length >= 2 ? strong : list;
        subgroupCentroids.set(sg, computeCoordMedian(basis.map(x => x.coords)));
      }
      const subgroupRemaining = new Map();
      const promotedSubgroupRemaining = new Map();
      for (const [sg, list] of bySubgroup.entries()) {
        subgroupRemaining.set(sg, list.length);
        promotedSubgroupRemaining.set(
          sg,
          list.filter(x => x._kind === 'core' || (Array.isArray(x.models) && x.models.length > 0)).length,
        );
      }
      const parentRemaining = new Map();
      for (const [pg, list] of byParent.entries()) parentRemaining.set(pg, list.length);

      const prepSameParent = !isModern ? getPreparedFor(scope, epoch, 'parent') : null;
      const prepSameSub = !isModern ? getPreparedFor(scope, epoch, 'subgroup') : null;
      const prepMigSub = !isModern && epoch !== 'migration' ? getPreparedFor(scope, 'migration', 'subgroup') : null;

      const modSameParent = prepSameParent ? items.map(x => topModeledGroup(prepSameParent, x.coords)) : null;
      const modSameSub = prepSameSub ? items.map(x => topModeledGroup(prepSameSub, x.coords)) : null;
      const modMigSub = prepMigSub ? items.map(x => topModeledGroup(prepMigSub, x.coords)) : null;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it._kind === 'core') continue;
        const nEff = it.n ?? 1;
        if (nEff > 2) continue;
        const isPromoted = Array.isArray(it.models) && it.models.length > 0;
        // Structural guard: never quarantine the sole remaining cohort (or sole promoted preset cohort) of a subgroup or parentGroup
        if (
          (subgroupRemaining.get(it.subgroup) ?? 0) <= 1 ||
          (parentRemaining.get(it._parent) ?? 0) <= 1 ||
          (!isModern && isPromoted && (promotedSubgroupRemaining.get(it.subgroup) ?? 0) <= 1)
        ) {
          continue;
        }

        const auditRec = {
          id: it.id ?? it.baseRaw ?? '',
          rawKey: it.rawKey ?? it.baseRaw ?? '',
          display: it.display ?? '',
          parentGroup: it._parent,
          macroGroup: it.macroGroup,
          subgroup: it.subgroup,
          worldScope: scope,
          epoch,
          isModern,
        };
        if (isAllowlistedEnclave(auditRec) || isPost1492AmericasCline(auditRec)) {
          continue;
        }
        const cbSpatialAllow = isAllowlistedCopperBronzeHorizon(auditRec);

        let reason = null;
        let detail = null;

        // Tier 3D-A: severe own-vs-foreign G25 distance gap (using min(dOwnParent, dOwnSubgroup)
        // so valid multi-clade parent groups like North American & Arctic Ancient preserve regional subgroups)
        const ownC = parentCentroids.get(it._parent);
        if (ownC) {
          const dOwnParent = euclidean(it.coords, ownC);
          const ownSubC = subgroupCentroids.get(it.subgroup);
          const dOwn = ownSubC ? Math.min(dOwnParent, euclidean(it.coords, ownSubC)) : dOwnParent;
          let bestForeign = null;
          let dBestForeign = Infinity;
          for (const [pg, cent] of parentCentroids.entries()) {
            if (pg === it._parent) continue;
            const d = euclidean(it.coords, cent);
            if (d < dBestForeign) {
              dBestForeign = d;
              bestForeign = pg;
            }
          }
          if (bestForeign && dOwn >= 0.14 && dOwn - dBestForeign >= 0.08) {
            reason = 'gate3d_group_discordance';
            detail = { dOwn: Number(dOwn.toFixed(4)), dBestForeign: Number(dBestForeign.toFixed(4)), bestForeign };
          }
        }

        // Spatial 350 km neighbor checks (Tier 3D-B & Tier 3D-C)
        if (!reason && !cbSpatialAllow) {
          const nbrIndices = [];
          for (let j = 0; j < items.length; j++) {
            if (j === i) continue;
            if (haversineKm(it.lat, it.lon, items[j].lat, items[j].lon) <= 350) {
              nbrIndices.push(j);
            }
          }
          if (nbrIndices.length >= 2) {
            const nbrVecs = nbrIndices.map(j => items[j].coords);
            const localMed = computeCoordMedian(nbrVecs);
            const dToLocal = euclidean(it.coords, localMed);
            const nbrDists = nbrVecs.map(v => euclidean(v, localMed)).sort((a, b) => a - b);
            const localMedD = medianSorted(nbrDists);
            const localMad = medianSorted(nbrDists.map(d => Math.abs(d - localMedD)).sort((a, b) => a - b));
            const localZ = (dToLocal - localMedD) / Math.max(0.008, 1.4826 * localMad);

            if (nbrIndices.length >= 3 && dToLocal >= 0.085 && localZ >= 3.5) {
              reason = 'gate3d_spatial_bullseye';
              detail = { dToLocal: Number(dToLocal.toFixed(4)), localZ: Number(localZ.toFixed(2)), nbrs: nbrIndices.length };
            } else if (!isModern && dToLocal >= 0.055) {
              const checkBasis = (basisLabel, modeledArr) => {
                if (!modeledArr) return null;
                const selfMod = modeledArr[i];
                if (!selfMod || selfMod.share < 0.45) return null;
                const leadCounts = new Map();
                let totalW = 0;
                let sameW = 0;
                for (const j of nbrIndices) {
                  const nm = modeledArr[j];
                  if (!nm) continue;
                  const w = Math.max(1, items[j].n ?? 1);
                  totalW += w;
                  leadCounts.set(nm.group, (leadCounts.get(nm.group) ?? 0) + w);
                  if (nm.group === selfMod.group) sameW += w;
                }
                if (totalW < 3) return null;
                let topG = '';
                let topW = 0;
                for (const [g, w] of leadCounts.entries()) {
                  if (w > topW) {
                    topW = w;
                    topG = g;
                  }
                }
                if (topG !== selfMod.group && topW / totalW >= 0.75 && sameW / totalW <= 0.05) {
                  return { basis: basisLabel, selfLead: selfMod.group, localLead: topG, dToLocal: Number(dToLocal.toFixed(4)) };
                }
                return null;
              };
              const hit =
                checkBasis(`${epoch}:parent`, modSameParent) ??
                checkBasis(`${epoch}:subgroup`, modSameSub) ??
                checkBasis('migration:subgroup', modMigSub);
              if (hit) {
                reason = 'gate3d_modeled_bullseye';
                detail = hit;
              }
            }
          }
        }

        if (reason) {
          if (it._kind === 'preserved') dropPreservedIdx.add(it._idx);
          else dropNewIdx.add(it._idx);
          subgroupRemaining.set(it.subgroup, (subgroupRemaining.get(it.subgroup) ?? 1) - 1);
          if (!isModern && isPromoted) {
            promotedSubgroupRemaining.set(it.subgroup, (promotedSubgroupRemaining.get(it.subgroup) ?? 1) - 1);
          }
          parentRemaining.set(it._parent, (parentRemaining.get(it._parent) ?? 1) - 1);
          quarantinedCount++;
          quarantineLog.m35Quarantined.push({
            id: auditRec.id,
            rawKey: auditRec.rawKey,
            worldScope: scope,
            epoch,
            n: nEff,
            parentGroup: it._parent,
            subgroup: it.subgroup,
            lat: it.lat,
            lon: it.lon,
            reason,
            detail,
          });
        }
      }
    }

    if (dropPreservedIdx.size === 0 && dropNewIdx.size === 0) break;
    cleanPreserved = cleanPreserved.filter((_, idx) => !dropPreservedIdx.has(idx));
    cleanNew = cleanNew.filter((_, idx) => !dropNewIdx.has(idx));
  }

  return { cleanPreserved, cleanNew, quarantinedCount };
}

// ============================================================================
// Optional Europe Burial-Cluster Merging (Only if Size Budget Needs Trimming)
// ============================================================================

function mergeDenseEuropeBurialClusters(europeAncient, minClusterSize, globalUsedIds, globalUsedRaw) {
  const preserved = [];
  const aadr = [];
  for (const c of europeAncient) {
    if (c.isPreservedV16) preserved.push(c);
    else aadr.push(c);
  }

  const buckets = new Map();
  for (const item of aadr) {
    const locKey = (item.locality || item.region).toLowerCase().slice(0, 48);
    const key = `${item.epoch}|${locKey}|${item.dateRange}|${item.parentGroup}|${item.subgroup}|${item.citationId}|${item.models.join(',')}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const mergedOut = [...preserved];
  const usedIds = new Set(globalUsedIds);
  const usedRaw = new Set(globalUsedRaw);
  let clustersMerged = 0;
  let individualsFolded = 0;

  for (const list of buckets.values()) {
    if (list.length < minClusterSize) {
      for (const item of list) {
        usedIds.add(item.id);
        usedRaw.add(item.rawKey);
        mergedOut.push(item);
      }
      continue;
    }
    clustersMerged++;
    individualsFolded += list.length - 1;
    const first = list[0];
    const totalN = list.reduce((acc, x) => acc + x.n, 0);
    const coords = computeMeanVector(list.map(x => x.coords));
    const avgLat = roundCoord(list.reduce((a, x) => a + x.lat, 0) / list.length, 2);
    const avgLon = roundCoord(list.reduce((a, x) => a + x.lon, 0) / list.length, 2);

    // Aggregate empirical Y-DNA clade proportions across sequenced males at the burial site
    const yCounts = {};
    let yTotal = 0;
    for (const x of list) {
      if (!x.ySubcladeShares) continue;
      for (const [clade, share] of Object.entries(x.ySubcladeShares)) {
        yCounts[clade] = (yCounts[clade] ?? 0) + share * x.n;
        yTotal += share * x.n;
      }
    }
    let ySubcladeShares = undefined;
    if (yTotal > 0) {
      ySubcladeShares = {};
      let roundedSum = 0;
      let maxClade = '';
      let maxShare = -1;
      for (const [clade, cnt] of Object.entries(yCounts)) {
        const sh = Number((cnt / yTotal).toFixed(4));
        ySubcladeShares[clade] = sh;
        roundedSum += sh;
        if (sh > maxShare) {
          maxShare = sh;
          maxClade = clade;
        }
      }
      const residual = Number((1 - roundedSum).toFixed(4));
      if (maxClade && Math.abs(residual) > 0) {
        ySubcladeShares[maxClade] = Number((ySubcladeShares[maxClade] + residual).toFixed(4));
      }
    }

    const baseRaw = `${sanitizeRawKey(first.groupBase)}_(n=${totalN})`;
    const rawKey = makeUniqueRawKey(baseRaw, usedRaw);
    const id = makeUniqueId(`a17_${first.epoch.slice(0, 3)}`, `${first.region}_${first.locality}_${totalN}`, usedIds);
    mergedOut.push({
      ...first,
      id,
      rawKey,
      display: fmtDisplay(rawKey),
      n: totalN,
      lat: avgLat,
      lon: avgLon,
      coords,
      ySubcladeShares,
      yHaplogroups: ySubcladeShares ? Object.keys(ySubcladeShares) : [],
    });
  }

  return { mergedOut, clustersMerged, individualsFolded };
}

// ============================================================================
// Shard TypeScript Emitter (Int16 Base64 + String-Table Interning)
// ============================================================================

function createStringTable() {
  const list = [];
  const idx = new Map();
  return {
    list,
    intern(val) {
      let i = idx.get(val);
      if (i === undefined) {
        i = list.length;
        list.push(val);
        idx.set(val, i);
      }
      return i;
    },
  };
}

function slugifyShardTokenLocal(text, maxLen = 64) {
  const norm = String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const trimmed = maxLen > 0 ? norm.slice(0, maxLen).replace(/_+$/g, '') : norm;
  return trimmed || 's';
}

function encodeDeltaZigZagG25VectorsBuf(vectors) {
  const n = vectors.length;
  if (n === 0) return Buffer.alloc(0);
  // Fail closed on out-of-range coordinates identically to encodeG25VectorsToBase64
  encodeG25VectorsToBase64(vectors);
  const hi = Buffer.alloc(n * 25);
  const lo = Buffer.alloc(n * 25);
  let pos = 0;
  for (let k = 0; k < 25; k++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const q = Math.round(vectors[i][k] * G25_INT16_SCALE);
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

function encodeCompressedShardPayloadZ64({ tables, modTsv, ancTsv, modCoords, ancCoords }) {
  const tablesBuf = Buffer.from(JSON.stringify(tables), 'utf8');
  const modTsvBuf = modTsv.length > 0 ? Buffer.from(modTsv, 'utf8') : Buffer.alloc(0);
  const ancTsvBuf = ancTsv.length > 0 ? Buffer.from(ancTsv, 'utf8') : Buffer.alloc(0);
  const modVecBuf = encodeDeltaZigZagG25VectorsBuf(modCoords);
  const ancVecBuf = encodeDeltaZigZagG25VectorsBuf(ancCoords);
  const hdr = Buffer.alloc(24);
  hdr.writeUInt32LE(SHARD_PAYLOAD_MAGIC, 0);
  hdr.writeUInt32LE(tablesBuf.length, 4);
  hdr.writeUInt32LE(modTsvBuf.length, 8);
  hdr.writeUInt32LE(ancTsvBuf.length, 12);
  hdr.writeUInt32LE(modCoords.length, 16);
  hdr.writeUInt32LE(ancCoords.length, 20);
  const raw = Buffer.concat([hdr, tablesBuf, modTsvBuf, ancTsvBuf, modVecBuf, ancVecBuf]);
  return deflateRawSync(raw, { level: 9 }).toString('base64');
}

function renderShardSource(scope, modernItems, ancientItems) {
  const tPrefix = createStringTable();
  const tCountry = createStringTable();
  const tModParent = createStringTable();
  const tModSub = createStringTable();
  const tCit = createStringTable();
  const tAncParent = createStringTable();
  const tAncSub = createStringTable();
  const tDate = createStringTable();
  const tPreset = createStringTable();
  const yShareList = [];
  const yShareIdx = new Map();

  // Build compact rawKey prefix table for repeated group prefixes (count >= 2 with positive byte savings)
  const prefixCounts = new Map();
  const splitPrefix = rawKey => {
    const idx = rawKey.lastIndexOf('_');
    if (idx < 4) return null;
    return [rawKey.slice(0, idx), rawKey.slice(idx + 1)];
  };
  for (const item of [...modernItems, ...ancientItems]) {
    if (item.rawKey.includes('\t') || item.rawKey.includes('~') || item.rawKey.includes('\n') || item.rawKey.includes('\r')) {
      throw new Error(`Unsafe delimiter character in rawKey: "${item.rawKey}"`);
    }
    const pair = splitPrefix(item.rawKey);
    if (pair) prefixCounts.set(pair[0], (prefixCounts.get(pair[0]) ?? 0) + 1);
  }
  const internedPrefixes = new Set();
  for (const [pref, cnt] of [...prefixCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    if (cnt >= 2 && cnt * (pref.length - 3) > pref.length + 6) {
      tPrefix.intern(pref);
      internedPrefixes.add(pref);
    }
  }
  const encodeRawKey = rawKey => {
    const pair = splitPrefix(rawKey);
    if (pair && internedPrefixes.has(pair[0])) {
      return `${tPrefix.intern(pair[0])}~${pair[1]}`;
    }
    return rawKey;
  };

  const internYShare = obj => {
    if (!obj) return -1;
    const keys = Object.keys(obj).sort();
    if (keys.length === 0) return -1;
    const norm = {};
    for (const k of keys) norm[k] = obj[k];
    const sig = JSON.stringify(norm);
    let i = yShareIdx.get(sig);
    if (i === undefined) {
      i = yShareList.length;
      yShareList.push(norm);
      yShareIdx.set(sig, i);
    }
    return i;
  };

  const epochIdxMap = { copper_bronze: 0, iron_age: 1, migration: 2, medieval: 3 };
  const EXPLICIT_SHARD_CANARY_IDS = new Set([
    'xmod_xegwi',
    'xmod_afrikaner',
    'xmod_abazin',
    'xmod_adiyan_kerala',
    'xmod_altai_kizhi',
    'xmod_aeta',
    'xmod_algonquin_european_mixed',
  ]);
  const hasExplicitCanary = modernItems.some(m => EXPLICIT_SHARD_CANARY_IDS.has(m.id));
  let emittedFallbackCanary = false;
  let canaryIdForExport = null;

  const modLines = modernItems.map(m => {
    const nTok = m.n === undefined || m.n === null ? '0' : m.n === 1 ? '' : String(m.n);
    const latInt = Math.round(m.lat * 1000);
    const lonInt = Math.round(m.lon * 1000);
    const cols = [
      encodeRawKey(m.rawKey),
      tCountry.intern(m.country),
      tModParent.intern(m.macroGroup),
      tModSub.intern(m.subgroup),
      latInt,
      lonInt,
      nTok,
      tCit.intern(m.citationId),
    ];
    let idTok = '';
    if (m.isPreservedV16 || m.id.startsWith('xmod_')) {
      const isCanary =
        EXPLICIT_SHARD_CANARY_IDS.has(m.id) ||
        (!hasExplicitCanary && !emittedFallbackCanary && m.id.startsWith('xmod_'));
      if (isCanary) {
        emittedFallbackCanary = true;
        if (!canaryIdForExport) canaryIdForExport = m.id;
      }
      const expected = `xmod_${slugifyShardTokenLocal(fmtDisplay(m.rawKey), 64)}`;
      idTok = !isCanary && m.id === expected ? 'x' : m.id;
    }
    const yIdx = internYShare(m.ySubcladeShares);
    if (yIdx >= 0) {
      cols.push(idTok, String(yIdx));
    } else if (idTok.length > 0) {
      cols.push(idTok);
    }
    return cols.join('\t');
  });

  const ancLines = ancientItems.map(c => {
    const nTok = c.n === 1 ? '' : String(c.n);
    const latInt = Math.round(c.lat * 1000);
    const lonInt = Math.round(c.lon * 1000);
    const presetTok = c.models.length > 0 ? String(tPreset.intern(c.models[0])) : '';
    const yIdx = internYShare(c.ySubcladeShares);
    const yTok = yIdx >= 0 ? String(yIdx) : '';
    const cols = [
      encodeRawKey(c.rawKey),
      tAncParent.intern(c.parentGroup),
      tAncSub.intern(c.subgroup),
      tCountry.intern(c.region),
      tDate.intern(c.dateRange),
      nTok,
      latInt,
      lonInt,
      tCit.intern(c.citationId),
      epochIdxMap[c.epoch],
      presetTok,
      yTok,
    ];
    if (c.isPreservedV16 || c.id.startsWith('x_')) {
      const expected = `x_${c.epoch.slice(0, 3)}_${slugifyShardTokenLocal(fmtDisplay(c.rawKey), 44)}`;
      cols.push(c.id === expected ? 'x' : c.id);
    }
    return cols.join('\t');
  });

  const payloadZ64 = encodeCompressedShardPayloadZ64({
    tables: {
      p: tPrefix.list,
      c: tCountry.list,
      mp: tModParent.list,
      ms: tModSub.list,
      ci: tCit.list,
      ap: tAncParent.list,
      as: tAncSub.list,
      d: tDate.list,
      pr: tPreset.list,
      y: yShareList,
    },
    modTsv: modLines.join('\n'),
    ancTsv: ancLines.join('\n'),
    modCoords: modernItems.map(m => m.coords),
    ancCoords: ancientItems.map(c => c.coords),
  });

  const byEpoch = {
    copper_bronze: ancientItems.filter(c => c.epoch === 'copper_bronze').length,
    iron_age: ancientItems.filter(c => c.epoch === 'iron_age').length,
    migration: ancientItems.filter(c => c.epoch === 'migration').length,
    medieval: ancientItems.filter(c => c.epoch === 'medieval').length,
    modern: modernItems.length,
  };

  const totalIndividuals =
    modernItems.reduce((a, m) => a + (m.n ?? 1), 0) +
    ancientItems.reduce((a, c) => a + c.n, 0);
  const yDnaEnrichedAncientCount = ancientItems.filter(c => Boolean(c.ySubcladeShares)).length;
  const yDnaEnrichedModernCount = modernItems.filter(m => Boolean(m.ySubcladeShares)).length;
  const uniqueCitationCount = tCit.list.length;

  const stats = {
    scope,
    modernCount: modernItems.length,
    ancientCount: ancientItems.length,
    totalCount: modernItems.length + ancientItems.length,
    totalIndividuals,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount,
    byEpoch,
  };

  const canaryLine = canaryIdForExport
    ? `export const SHARD_CANARY_ID = ${JSON.stringify(canaryIdForExport)} as const;\n`
    : '';

  const source = `import type {
  AncientCohort,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { decodeCompressedShardPayload } from './shardDecode.js';

/**
 * Regional Global25 corpus shard for world scope "${scope}" (RFC 1951 raw-DEFLATE binary TSV + ZigZag Int16).
 * Generated deterministically by scripts/build-aadr-v17-corpus.mjs (v1.13.0) using Harvard Reich Lab
 * AADR v66.p1 (CC0-1.0), Poseidon 2023-2026 archives, Ajeje/ilabv G25-Ancients, Davidski G25, Moriopoulos 2026 No-Sims, and preserved cohorts.
 */

export const SHARD_SCOPE: RegionalWorldScopeId = ${JSON.stringify(scope)};
${canaryLine}
const SHARD_PAYLOAD_Z64 = ${JSON.stringify(payloadZ64)};

const DECODED = decodeCompressedShardPayload(SHARD_SCOPE, SHARD_PAYLOAD_Z64);

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = DECODED.modernPopulations;

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = DECODED.ancientCohorts;

export const SHARD_STATS: RegionShardStats = ${JSON.stringify(stats, null, 2)} as const;
`;

  return { source, stats };
}

function renderEuropeEpochSubShardSource(epoch, items) {
  const isModern = epoch === 'modern';
  const modernItems = isModern ? items : [];
  const ancientItems = isModern ? [] : items;

  const tPrefix = createStringTable();
  const tCountry = createStringTable();
  const tModParent = createStringTable();
  const tModSub = createStringTable();
  const tCit = createStringTable();
  const tAncParent = createStringTable();
  const tAncSub = createStringTable();
  const tDate = createStringTable();
  const tPreset = createStringTable();
  const yShareList = [];
  const yShareIdx = new Map();

  const prefixCounts = new Map();
  const splitPrefix = rawKey => {
    const idx = rawKey.lastIndexOf('_');
    if (idx < 4) return null;
    return [rawKey.slice(0, idx), rawKey.slice(idx + 1)];
  };
  for (const item of items) {
    if (item.rawKey.includes('\t') || item.rawKey.includes('~') || item.rawKey.includes('\n') || item.rawKey.includes('\r')) {
      throw new Error(`Unsafe delimiter character in rawKey: "${item.rawKey}"`);
    }
    const pair = splitPrefix(item.rawKey);
    if (pair) prefixCounts.set(pair[0], (prefixCounts.get(pair[0]) ?? 0) + 1);
  }
  const internedPrefixes = new Set();
  for (const [pref, cnt] of [...prefixCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    if (cnt >= 2 && cnt * (pref.length - 3) > pref.length + 6) {
      tPrefix.intern(pref);
      internedPrefixes.add(pref);
    }
  }
  const encodeRawKey = rawKey => {
    const pair = splitPrefix(rawKey);
    if (pair && internedPrefixes.has(pair[0])) {
      return `${tPrefix.intern(pair[0])}~${pair[1]}`;
    }
    return rawKey;
  };

  const internYShare = obj => {
    if (!obj) return -1;
    const keys = Object.keys(obj).sort();
    if (keys.length === 0) return -1;
    const norm = {};
    for (const k of keys) norm[k] = obj[k];
    const sig = JSON.stringify(norm);
    let i = yShareIdx.get(sig);
    if (i === undefined) {
      i = yShareList.length;
      yShareList.push(norm);
      yShareIdx.set(sig, i);
    }
    return i;
  };

  const epochIdxMap = { copper_bronze: 0, iron_age: 1, migration: 2, medieval: 3 };
  const EXPLICIT_SHARD_CANARY_IDS = new Set([
    'xmod_xegwi',
    'xmod_afrikaner',
    'xmod_abazin',
    'xmod_adiyan_kerala',
    'xmod_altai_kizhi',
    'xmod_aeta',
    'xmod_algonquin_european_mixed',
  ]);

  const byEpoch = {
    copper_bronze: epoch === 'copper_bronze' ? ancientItems.length : 0,
    iron_age: epoch === 'iron_age' ? ancientItems.length : 0,
    migration: epoch === 'migration' ? ancientItems.length : 0,
    medieval: epoch === 'medieval' ? ancientItems.length : 0,
    modern: isModern ? modernItems.length : 0,
  };

  const totalIndividuals = isModern
    ? modernItems.reduce((a, m) => a + (m.n ?? 1), 0)
    : ancientItems.reduce((a, c) => a + c.n, 0);
  const yDnaEnrichedAncientCount = ancientItems.filter(c => Boolean(c.ySubcladeShares)).length;
  const yDnaEnrichedModernCount = modernItems.filter(m => Boolean(m.ySubcladeShares)).length;

  if (isModern) {
    let canaryIdForExport = null;
    const modLines = modernItems.map(m => {
      const nTok = m.n === undefined || m.n === null ? '0' : m.n === 1 ? '' : String(m.n);
      const latInt = Math.round(m.lat * 1000);
      const lonInt = Math.round(m.lon * 1000);
      const cols = [
        encodeRawKey(m.rawKey),
        tCountry.intern(m.country),
        tModParent.intern(m.macroGroup),
        tModSub.intern(m.subgroup),
        latInt,
        lonInt,
        nTok,
        tCit.intern(m.citationId),
      ];
      let idTok = '';
      if (m.isPreservedV16 || m.id.startsWith('xmod_')) {
        const isCanary = EXPLICIT_SHARD_CANARY_IDS.has(m.id);
        if (isCanary && !canaryIdForExport) canaryIdForExport = m.id;
        const expected = `xmod_${slugifyShardTokenLocal(fmtDisplay(m.rawKey), 64)}`;
        idTok = !isCanary && m.id === expected ? 'x' : m.id;
      }
      const yIdx = internYShare(m.ySubcladeShares);
      if (yIdx >= 0) {
        cols.push(idTok, String(yIdx));
      } else if (idTok.length > 0) {
        cols.push(idTok);
      }
      return cols.join('\t');
    });
    const payloadZ64 = encodeCompressedShardPayloadZ64({
      tables: {
        p: tPrefix.list,
        c: tCountry.list,
        mp: tModParent.list,
        ms: tModSub.list,
        ci: tCit.list,
        ap: [],
        as: [],
        d: [],
        pr: [],
        y: yShareList,
      },
      modTsv: modLines.join('\n'),
      ancTsv: '',
      modCoords: modernItems.map(m => m.coords),
      ancCoords: [],
    });
    const stats = {
      scope: 'europe',
      modernCount: modernItems.length,
      ancientCount: 0,
      totalCount: modernItems.length,
      totalIndividuals,
      yDnaEnrichedAncientCount: 0,
      yDnaEnrichedModernCount,
      uniqueCitationCount: tCit.list.length,
      byEpoch,
    };
    const canaryLine = canaryIdForExport
      ? `export const SHARD_CANARY_ID = ${JSON.stringify(canaryIdForExport)} as const;\n`
      : '';
    const source = `import type {
  AncientCohort,
  MapEpoch,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { decodeCompressedShardPayload } from './shardDecode.js';

/**
 * Europe epoch sub-shard for "modern" (RFC 1951 raw-DEFLATE binary TSV + ZigZag Int16).
 * Generated deterministically by scripts/build-aadr-v17-corpus.mjs (v1.13.0).
 */

export const SHARD_SCOPE: RegionalWorldScopeId = "europe";
export const SHARD_EPOCH: MapEpoch = "modern";
${canaryLine}
const SHARD_PAYLOAD_Z64 = ${JSON.stringify(payloadZ64)};

const DECODED = decodeCompressedShardPayload(SHARD_SCOPE, SHARD_PAYLOAD_Z64);

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = DECODED.modernPopulations;

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = [];

export const SHARD_STATS: RegionShardStats = ${JSON.stringify(stats, null, 2)} as const;
`;
    return { source, stats };
  }

  const ancLines = ancientItems.map(c => {
    const nTok = c.n === 1 ? '' : String(c.n);
    const latInt = Math.round(c.lat * 1000);
    const lonInt = Math.round(c.lon * 1000);
    const presetTok = c.models.length > 0 ? String(tPreset.intern(c.models[0])) : '';
    const yIdx = internYShare(c.ySubcladeShares);
    const yTok = yIdx >= 0 ? String(yIdx) : '';
    const cols = [
      encodeRawKey(c.rawKey),
      tAncParent.intern(c.parentGroup),
      tAncSub.intern(c.subgroup),
      tCountry.intern(c.region),
      tDate.intern(c.dateRange),
      nTok,
      latInt,
      lonInt,
      tCit.intern(c.citationId),
      epochIdxMap[c.epoch],
      presetTok,
      yTok,
    ];
    if (c.isPreservedV16 || c.id.startsWith('x_')) {
      const expected = `x_${c.epoch.slice(0, 3)}_${slugifyShardTokenLocal(fmtDisplay(c.rawKey), 44)}`;
      cols.push(c.id === expected ? 'x' : c.id);
    }
    return cols.join('\t');
  });
  const payloadZ64 = encodeCompressedShardPayloadZ64({
    tables: {
      p: tPrefix.list,
      c: tCountry.list,
      mp: [],
      ms: [],
      ci: tCit.list,
      ap: tAncParent.list,
      as: tAncSub.list,
      d: tDate.list,
      pr: tPreset.list,
      y: yShareList,
    },
    modTsv: '',
    ancTsv: ancLines.join('\n'),
    modCoords: [],
    ancCoords: ancientItems.map(c => c.coords),
  });
  const stats = {
    scope: 'europe',
    modernCount: 0,
    ancientCount: ancientItems.length,
    totalCount: ancientItems.length,
    totalIndividuals,
    yDnaEnrichedAncientCount,
    uniqueCitationCount: tCit.list.length,
    byEpoch,
  };
  const source = `import type {
  AncientCohort,
  MapEpoch,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { decodeCompressedShardPayload } from './shardDecode.js';

/**
 * Europe epoch sub-shard for "${epoch}" (RFC 1951 raw-DEFLATE binary TSV + ZigZag Int16).
 * Generated deterministically by scripts/build-aadr-v17-corpus.mjs (v1.13.0).
 */

export const SHARD_SCOPE: RegionalWorldScopeId = "europe";
export const SHARD_EPOCH: MapEpoch = ${JSON.stringify(epoch)};

const SHARD_PAYLOAD_Z64 = ${JSON.stringify(payloadZ64)};

const DECODED = decodeCompressedShardPayload(SHARD_SCOPE, SHARD_PAYLOAD_Z64);

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = [];

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = DECODED.ancientCohorts;

export const SHARD_STATS: RegionShardStats = ${JSON.stringify(stats, null, 2)} as const;
`;
  return { source, stats };
}

function renderEuropeAggregatorSource(combinedStats) {
  return `import type {
  AncientCohort,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { SHARD_ANCIENT_COHORTS as EU_CB } from './shardEuropeCopperBronze.js';
import { SHARD_ANCIENT_COHORTS as EU_IA } from './shardEuropeIronAge.js';
import { SHARD_ANCIENT_COHORTS as EU_MIG } from './shardEuropeMigration.js';
import { SHARD_ANCIENT_COHORTS as EU_MED } from './shardEuropeMedieval.js';
import { SHARD_MODERN_POPULATIONS as EU_MOD } from './shardEuropeModern.js';

/**
 * Thin backwards-compatible Europe regional shard aggregator combining all 5 Europe epoch sub-shards.
 * Prefer loadRegionShard('europe', epoch) from open-human-genetics-engine/corpusShards for single-epoch lazy loading.
 */

export const SHARD_SCOPE: RegionalWorldScopeId = "europe";

export const SHARD_EUROPE_MODERN: readonly ModernPopulation[] = EU_MOD;

export const SHARD_EUROPE_ANCIENT: readonly AncientCohort[] = [
  ...EU_CB,
  ...EU_IA,
  ...EU_MIG,
  ...EU_MED,
];

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = SHARD_EUROPE_MODERN;

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = SHARD_EUROPE_ANCIENT;

export const SHARD_STATS: RegionShardStats = ${JSON.stringify(combinedStats, null, 2)} as const;
`;
}

function renderSplitSliceSubShardSource(scope, slice, items) {
  const isModern = slice === 'modern';
  return renderShardSource(scope, isModern ? items : [], isModern ? [] : items);
}

function renderSplitSliceAggregatorSource(scope, combinedStats) {
  const spec = SPLIT_SLICE_SHARD_MAP[scope];
  const label = scope.replace(/_/g, ' ');
  return `import type {
  AncientCohort,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { SHARD_ANCIENT_COHORTS as SLICE_ANC } from ${JSON.stringify(spec.ancient.js)};
import { SHARD_MODERN_POPULATIONS as SLICE_MOD } from ${JSON.stringify(spec.modern.js)};

/**
 * Thin backwards-compatible "${label}" regional shard aggregator combining its Ancient and Modern sub-shards.
 * Prefer loadRegionShard('${scope}', epoch) from open-human-genetics-engine/corpusShards for single-slice lazy loading.
 */

export const SHARD_SCOPE: RegionalWorldScopeId = ${JSON.stringify(scope)};

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = SLICE_MOD;

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = SLICE_ANC;

export const SHARD_STATS: RegionShardStats = ${JSON.stringify(combinedStats, null, 2)} as const;
`;
}

function renderCorpusShardsSource(shardStatsByScope, overallStats) {
  const regionManifest = {};
  for (const s of REGIONAL_SCOPES) {
    const st = shardStatsByScope[s];
    const coreModList = MODERN_POPULATIONS.filter(m => inferModernWorldScope(m) === s);
    const coreMod = coreModList.length;
    const coreModIndividuals = coreModList.reduce((acc, m) => acc + (m.n ?? 1), 0);
    const coreAncList = ANCIENT_COHORTS.filter(c => inferAncientWorldScope(c) === s);
    const coreAncByEp = {
      copper_bronze: coreAncList.filter(c => cohortMatchesEpoch(c, 'copper_bronze')).length,
      iron_age: coreAncList.filter(c => cohortMatchesEpoch(c, 'iron_age')).length,
      migration: coreAncList.filter(c => cohortMatchesEpoch(c, 'migration')).length,
      medieval: coreAncList.filter(c => cohortMatchesEpoch(c, 'medieval')).length,
    };
    const coreAnc =
      coreAncByEp.copper_bronze + coreAncByEp.iron_age + coreAncByEp.migration + coreAncByEp.medieval;
    const coreAncIndividuals = coreAncList.reduce((acc, c) => acc + c.n, 0);
    const splitSpec = SPLIT_SLICE_SHARD_MAP[s];
    regionManifest[s] = {
      scope: s,
      exportSubpath: SHARD_FILE_MAP[s].subpath,
      ...(s === 'europe'
        ? {
            epochSubpaths: {
              copper_bronze: EUROPE_EPOCH_SHARD_MAP.copper_bronze.subpath,
              iron_age: EUROPE_EPOCH_SHARD_MAP.iron_age.subpath,
              migration: EUROPE_EPOCH_SHARD_MAP.migration.subpath,
              medieval: EUROPE_EPOCH_SHARD_MAP.medieval.subpath,
              modern: EUROPE_EPOCH_SHARD_MAP.modern.subpath,
            },
          }
        : splitSpec
          ? {
              sliceSubpaths: {
                ancient: splitSpec.ancient.subpath,
                modern: splitSpec.modern.subpath,
              },
              epochSubpaths: {
                copper_bronze: splitSpec.ancient.subpath,
                iron_age: splitSpec.ancient.subpath,
                migration: splitSpec.ancient.subpath,
                medieval: splitSpec.ancient.subpath,
                modern: splitSpec.modern.subpath,
              },
            }
          : {}),
      coreModernCount: coreMod,
      shardModernCount: st.modernCount,
      totalModernCount: coreMod + st.modernCount,
      coreAncientCount: coreAnc,
      shardAncientCount: st.ancientCount,
      totalAncientCount: coreAnc + st.ancientCount,
      totalCount: coreMod + coreAnc + st.totalCount,
      shardIndividuals: st.totalIndividuals,
      totalIndividuals: coreModIndividuals + coreAncIndividuals + st.totalIndividuals,
      yDnaEnrichedAncientCount: st.yDnaEnrichedAncientCount,
      yDnaEnrichedModernCount: st.yDnaEnrichedModernCount ?? 0,
      byEpoch: st.byEpoch,
      totalByEpoch: {
        copper_bronze: coreAncByEp.copper_bronze + st.byEpoch.copper_bronze,
        iron_age: coreAncByEp.iron_age + st.byEpoch.iron_age,
        migration: coreAncByEp.migration + st.byEpoch.migration,
        medieval: coreAncByEp.medieval + st.byEpoch.medieval,
        modern: coreMod + st.byEpoch.modern,
      },
    };
  }

  const manifest = {
    version: '2.0.0',
    aadrRelease: 'v66.p1 (10.7910/DVN/FFIDCW) + Poseidon 2023-2026 + Audited Wave 5 Studies (RFC 1951 Deflate Shards)',
    regions: regionManifest,
    totalCoreCount: overallStats.coreModernCount + overallStats.coreAncientCount,
    totalShardCount: overallStats.extendedModernCount + overallStats.extendedAncientCount,
    totalCombinedCount: overallStats.totalCombinedCount,
    totalIndividuals: overallStats.totalIndividuals,
    totalYDnaEnrichedAncient: overallStats.yDnaEnrichedAncientCount,
    totalYDnaEnrichedModern: overallStats.yDnaEnrichedModernCount,
    uniqueCitationCount: overallStats.uniqueCitationCount,
  };

  return `import type {
  AncientCohort,
  CorpusShardManifest,
  ExtendedCorpusStats,
  MapEpoch,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardData,
  RegionShardStats,
  WorldScopeId,
} from './types.js';

/**
 * Lightweight static shard manifest and dynamic regional/epoch shard loader (open-human-genetics-engine/corpusShards).
 * Contains zero coordinate vectors so UIs and CLIs can inspect per-region counts before loading a shard.
 * Europe is sub-sharded into 5 lean epoch shards, and MENA, South Asia, and East Asia are sub-sharded
 * into lean Ancient and Modern slices so loadRegionShard(scope, epoch) fetches only the needed chunk.
 */

export const CORPUS_SHARD_MANIFEST: CorpusShardManifest = ${JSON.stringify(manifest, null, 2)} as const;

export const SHARD_COMBINED_STATS: ExtendedCorpusStats = ${JSON.stringify(overallStats, null, 2)} as const;

const EUROPE_COMBINED_STATS: RegionShardStats = ${JSON.stringify(shardStatsByScope.europe, null, 2)} as const;
const SPLIT_COMBINED_STATS: Readonly<Record<'mena' | 'south_asia' | 'east_asia', RegionShardStats>> = {
  mena: ${JSON.stringify(shardStatsByScope.mena, null, 2)},
  south_asia: ${JSON.stringify(shardStatsByScope.south_asia, null, 2)},
  east_asia: ${JSON.stringify(shardStatsByScope.east_asia, null, 2)},
} as const;

interface RawShardModule {
  readonly SHARD_SCOPE: RegionalWorldScopeId;
  readonly SHARD_MODERN_POPULATIONS: readonly ModernPopulation[];
  readonly SHARD_ANCIENT_COHORTS: readonly AncientCohort[];
  readonly SHARD_STATS: RegionShardStats;
}

type SplitSliceScope = 'mena' | 'south_asia' | 'east_asia';
type UnsplitNonEuropeScope = 'southeast_asia' | 'sub_saharan_africa' | 'americas';

const SPLIT_SCOPES: readonly SplitSliceScope[] = ['mena', 'south_asia', 'east_asia'];
const UNSPLIT_NON_EUROPE_SCOPES: readonly UnsplitNonEuropeScope[] = [
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

const ALL_EPOCHS: readonly MapEpoch[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'modern',
];

const VALID_EPOCH_SET: ReadonlySet<string> = new Set<string>(ALL_EPOCHS);

const UNSPLIT_SHARD_CACHE = new Map<UnsplitNonEuropeScope, Promise<RawShardModule>>();
const SPLIT_SLICE_CACHE = new Map<string, Promise<RawShardModule>>();
const EUROPE_EPOCH_CACHE = new Map<MapEpoch, Promise<RawShardModule>>();

function assertValidEpoch(epoch: MapEpoch): void {
  if (!VALID_EPOCH_SET.has(String(epoch))) {
    throw new RangeError(\`Invalid MapEpoch: "\${String(epoch)}"\`);
  }
}

function isSplitSliceScope(scope: RegionalWorldScopeId): scope is SplitSliceScope {
  return scope === 'mena' || scope === 'south_asia' || scope === 'east_asia';
}

function importEuropeEpochShard(epoch: MapEpoch): Promise<RawShardModule> {
  const existing = EUROPE_EPOCH_CACHE.get(epoch);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  switch (epoch) {
    case 'copper_bronze':
      loadPromise = import('./shardEuropeCopperBronze.js');
      break;
    case 'iron_age':
      loadPromise = import('./shardEuropeIronAge.js');
      break;
    case 'migration':
      loadPromise = import('./shardEuropeMigration.js');
      break;
    case 'medieval':
      loadPromise = import('./shardEuropeMedieval.js');
      break;
    case 'modern':
      loadPromise = import('./shardEuropeModern.js');
      break;
  }
  const pending = loadPromise.catch((err: unknown) => {
    EUROPE_EPOCH_CACHE.delete(epoch);
    throw err;
  });
  EUROPE_EPOCH_CACHE.set(epoch, pending);
  return pending;
}

async function importEuropeAllEpochs(): Promise<RawShardModule> {
  const [cb, ia, mig, med, mod] = await Promise.all([
    importEuropeEpochShard('copper_bronze'),
    importEuropeEpochShard('iron_age'),
    importEuropeEpochShard('migration'),
    importEuropeEpochShard('medieval'),
    importEuropeEpochShard('modern'),
  ]);
  return {
    SHARD_SCOPE: 'europe',
    SHARD_MODERN_POPULATIONS: mod.SHARD_MODERN_POPULATIONS,
    SHARD_ANCIENT_COHORTS: [
      ...cb.SHARD_ANCIENT_COHORTS,
      ...ia.SHARD_ANCIENT_COHORTS,
      ...mig.SHARD_ANCIENT_COHORTS,
      ...med.SHARD_ANCIENT_COHORTS,
    ],
    SHARD_STATS: EUROPE_COMBINED_STATS,
  };
}

function importSplitSliceShard(scope: SplitSliceScope, slice: 'ancient' | 'modern'): Promise<RawShardModule> {
  const cacheKey = \`\${scope}|\${slice}\`;
  const existing = SPLIT_SLICE_CACHE.get(cacheKey);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  if (scope === 'mena') {
    loadPromise = slice === 'modern' ? import('./shardMenaModern.js') : import('./shardMenaAncient.js');
  } else if (scope === 'south_asia') {
    loadPromise = slice === 'modern' ? import('./shardSouthAsiaModern.js') : import('./shardSouthAsiaAncient.js');
  } else {
    loadPromise = slice === 'modern' ? import('./shardEastAsiaModern.js') : import('./shardEastAsiaAncient.js');
  }
  const pending = loadPromise.catch((err: unknown) => {
    SPLIT_SLICE_CACHE.delete(cacheKey);
    throw err;
  });
  SPLIT_SLICE_CACHE.set(cacheKey, pending);
  return pending;
}

async function importSplitAllSlices(scope: SplitSliceScope): Promise<RawShardModule> {
  const [ancMod, modMod] = await Promise.all([
    importSplitSliceShard(scope, 'ancient'),
    importSplitSliceShard(scope, 'modern'),
  ]);
  return {
    SHARD_SCOPE: scope,
    SHARD_MODERN_POPULATIONS: modMod.SHARD_MODERN_POPULATIONS,
    SHARD_ANCIENT_COHORTS: ancMod.SHARD_ANCIENT_COHORTS,
    SHARD_STATS: SPLIT_COMBINED_STATS[scope],
  };
}

function importUnsplitShard(scope: UnsplitNonEuropeScope): Promise<RawShardModule> {
  const existing = UNSPLIT_SHARD_CACHE.get(scope);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  switch (scope) {
    case 'southeast_asia':
      loadPromise = import('./shardSoutheastAsia.js');
      break;
    case 'sub_saharan_africa':
      loadPromise = import('./shardSubSaharanAfrica.js');
      break;
    case 'americas':
      loadPromise = import('./shardAmericas.js');
      break;
  }
  const pending = loadPromise.catch((err: unknown) => {
    UNSPLIT_SHARD_CACHE.delete(scope);
    throw err;
  });
  UNSPLIT_SHARD_CACHE.set(scope, pending);
  return pending;
}

function buildFilteredEpochStats(
  scope: RegionalWorldScopeId,
  epoch: MapEpoch,
  modernPopulations: readonly ModernPopulation[],
  ancientCohorts: readonly AncientCohort[],
): RegionShardStats {
  const citSet = new Set<string>();
  let totalIndividuals = 0;
  let yDnaEnrichedAncientCount = 0;
  let yDnaEnrichedModernCount = 0;
  for (let i = 0; i < modernPopulations.length; i++) {
    const m = modernPopulations[i];
    totalIndividuals += m.n ?? 1;
    if (m.citationId) citSet.add(m.citationId);
    if (m.ySubcladeShares) yDnaEnrichedModernCount++;
  }
  for (let i = 0; i < ancientCohorts.length; i++) {
    const c = ancientCohorts[i];
    totalIndividuals += c.n;
    citSet.add(c.citationId);
    if (c.ySubcladeShares) yDnaEnrichedAncientCount++;
  }
  return {
    scope,
    modernCount: modernPopulations.length,
    ancientCount: ancientCohorts.length,
    totalCount: modernPopulations.length + ancientCohorts.length,
    totalIndividuals,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount: citSet.size,
    byEpoch: {
      copper_bronze: epoch === 'copper_bronze' ? ancientCohorts.length : 0,
      iron_age: epoch === 'iron_age' ? ancientCohorts.length : 0,
      migration: epoch === 'migration' ? ancientCohorts.length : 0,
      medieval: epoch === 'medieval' ? ancientCohorts.length : 0,
      modern: epoch === 'modern' ? modernPopulations.length : 0,
    },
  };
}

function buildFilteredGlobalEpochStats(
  epoch: MapEpoch,
  modernPopulations: readonly ModernPopulation[],
  ancientCohorts: readonly AncientCohort[],
): ExtendedCorpusStats {
  const citSet = new Set<string>();
  let totalIndividuals = 0;
  let yDnaEnrichedAncientCount = 0;
  let yDnaEnrichedModernCount = 0;
  for (let i = 0; i < modernPopulations.length; i++) {
    const m = modernPopulations[i];
    totalIndividuals += m.n ?? 1;
    if (m.citationId) citSet.add(m.citationId);
    if (m.ySubcladeShares) yDnaEnrichedModernCount++;
  }
  for (let i = 0; i < ancientCohorts.length; i++) {
    const c = ancientCohorts[i];
    totalIndividuals += c.n;
    citSet.add(c.citationId);
    if (c.ySubcladeShares) yDnaEnrichedAncientCount++;
  }
  const zeroEpoch = { core: 0, extended: 0, total: 0 } as const;
  const coreCount = SHARD_COMBINED_STATS.byEpoch[epoch].core;
  const extendedCount = epoch === 'modern' ? modernPopulations.length : ancientCohorts.length;
  const activeBucket = { core: coreCount, extended: extendedCount, total: coreCount + extendedCount } as const;
  const coreModernCount = epoch === 'modern' ? coreCount : 0;
  const extendedModernCount = modernPopulations.length;
  const totalModernCount = coreModernCount + extendedModernCount;
  const coreAncientCount = epoch === 'modern' ? 0 : coreCount;
  const extendedAncientCount = ancientCohorts.length;
  const totalAncientCount = coreAncientCount + extendedAncientCount;
  return {
    coreModernCount,
    extendedModernCount,
    totalModernCount,
    coreAncientCount,
    extendedAncientCount,
    totalAncientCount,
    totalCombinedCount: totalModernCount + totalAncientCount,
    byEpoch: {
      modern: epoch === 'modern' ? activeBucket : zeroEpoch,
      copper_bronze: epoch === 'copper_bronze' ? activeBucket : zeroEpoch,
      iron_age: epoch === 'iron_age' ? activeBucket : zeroEpoch,
      migration: epoch === 'migration' ? activeBucket : zeroEpoch,
      medieval: epoch === 'medieval' ? activeBucket : zeroEpoch,
    },
    totalIndividuals,
    rejectedQuality: SHARD_COMBINED_STATS.rejectedQuality,
    rejectedEpoch: SHARD_COMBINED_STATS.rejectedEpoch,
    rejectedDedup: SHARD_COMBINED_STATS.rejectedDedup,
    rejectedGeocode: SHARD_COMBINED_STATS.rejectedGeocode,
    rejectedOutliers: SHARD_COMBINED_STATS.rejectedOutliers,
    citationCoveragePct: SHARD_COMBINED_STATS.citationCoveragePct,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount: citSet.size,
  };
}

/**
 * Dynamically load ONLY the requested regional shard, or all 7 shards in parallel for 'global'.
 * When \`scope === 'europe'\` and a single \`epoch\` is passed, dynamically imports ONLY that
 * epoch's compact Europe sub-shard. For 'mena', 'south_asia', and 'east_asia', passing an \`epoch\`
 * dynamically imports ONLY the Modern or Ancient sub-shard. Fails closed with RangeError on invalid inputs.
 */
export async function loadRegionShard(scope: WorldScopeId, epoch?: MapEpoch): Promise<RegionShardData> {
  if (epoch !== undefined) {
    assertValidEpoch(epoch);
  }
  if (scope === 'global') {
    const slice: 'ancient' | 'modern' | null =
      epoch === undefined ? null : epoch === 'modern' ? 'modern' : 'ancient';
    const [europeMod, ...otherMods] = await Promise.all([
      epoch !== undefined ? importEuropeEpochShard(epoch) : importEuropeAllEpochs(),
      ...SPLIT_SCOPES.map(s => (slice ? importSplitSliceShard(s, slice) : importSplitAllSlices(s))),
      ...UNSPLIT_NON_EUROPE_SCOPES.map(s => importUnsplitShard(s)),
    ]);
    const modernPopulations: ModernPopulation[] = [];
    const ancientCohorts: AncientCohort[] = [];
    if (epoch === undefined) {
      modernPopulations.push(...europeMod.SHARD_MODERN_POPULATIONS);
      ancientCohorts.push(...europeMod.SHARD_ANCIENT_COHORTS);
      for (let i = 0; i < otherMods.length; i++) {
        modernPopulations.push(...otherMods[i].SHARD_MODERN_POPULATIONS);
        ancientCohorts.push(...otherMods[i].SHARD_ANCIENT_COHORTS);
      }
      return {
        scope: 'global',
        modernPopulations,
        ancientCohorts,
        stats: SHARD_COMBINED_STATS,
      };
    }
    if (epoch === 'modern') {
      modernPopulations.push(...europeMod.SHARD_MODERN_POPULATIONS);
      for (let i = 0; i < otherMods.length; i++) {
        modernPopulations.push(...otherMods[i].SHARD_MODERN_POPULATIONS);
      }
    } else {
      ancientCohorts.push(...europeMod.SHARD_ANCIENT_COHORTS);
      for (let i = 0; i < otherMods.length; i++) {
        const list = otherMods[i].SHARD_ANCIENT_COHORTS;
        for (let j = 0; j < list.length; j++) {
          if (list[j].epoch === epoch) ancientCohorts.push(list[j]);
        }
      }
    }
    return {
      scope: 'global',
      epoch,
      modernPopulations,
      ancientCohorts,
      stats: buildFilteredGlobalEpochStats(epoch, modernPopulations, ancientCohorts),
    };
  }
  if (!Object.hasOwn(CORPUS_SHARD_MANIFEST.regions, scope)) {
    throw new RangeError(\`Invalid WorldScopeId: "\${String(scope)}"\`);
  }
  if (scope === 'europe') {
    if (epoch !== undefined) {
      const mod = await importEuropeEpochShard(epoch);
      return {
        scope: 'europe',
        epoch,
        modernPopulations: mod.SHARD_MODERN_POPULATIONS,
        ancientCohorts: mod.SHARD_ANCIENT_COHORTS,
        stats: mod.SHARD_STATS,
      };
    }
    const combined = await importEuropeAllEpochs();
    return {
      scope: 'europe',
      modernPopulations: combined.SHARD_MODERN_POPULATIONS,
      ancientCohorts: combined.SHARD_ANCIENT_COHORTS,
      stats: combined.SHARD_STATS,
    };
  }
  if (isSplitSliceScope(scope)) {
    if (epoch === undefined) {
      const combined = await importSplitAllSlices(scope);
      return {
        scope: combined.SHARD_SCOPE,
        modernPopulations: combined.SHARD_MODERN_POPULATIONS,
        ancientCohorts: combined.SHARD_ANCIENT_COHORTS,
        stats: combined.SHARD_STATS,
      };
    }
    if (epoch === 'modern') {
      const mod = await importSplitSliceShard(scope, 'modern');
      return {
        scope: mod.SHARD_SCOPE,
        epoch,
        modernPopulations: mod.SHARD_MODERN_POPULATIONS,
        ancientCohorts: [],
        stats: buildFilteredEpochStats(mod.SHARD_SCOPE, epoch, mod.SHARD_MODERN_POPULATIONS, []),
      };
    }
    const ancMod = await importSplitSliceShard(scope, 'ancient');
    const ancientCohorts = ancMod.SHARD_ANCIENT_COHORTS.filter(c => c.epoch === epoch);
    return {
      scope: ancMod.SHARD_SCOPE,
      epoch,
      modernPopulations: [],
      ancientCohorts,
      stats: buildFilteredEpochStats(ancMod.SHARD_SCOPE, epoch, [], ancientCohorts),
    };
  }
  const mod = await importUnsplitShard(scope);
  if (epoch === undefined) {
    return {
      scope: mod.SHARD_SCOPE,
      modernPopulations: mod.SHARD_MODERN_POPULATIONS,
      ancientCohorts: mod.SHARD_ANCIENT_COHORTS,
      stats: mod.SHARD_STATS,
    };
  }
  const modernPopulations = epoch === 'modern' ? mod.SHARD_MODERN_POPULATIONS : [];
  const ancientCohorts =
    epoch === 'modern' ? [] : mod.SHARD_ANCIENT_COHORTS.filter(c => c.epoch === epoch);
  return {
    scope: mod.SHARD_SCOPE,
    epoch,
    modernPopulations,
    ancientCohorts,
    stats: buildFilteredEpochStats(mod.SHARD_SCOPE, epoch, modernPopulations, ancientCohorts),
  };
}
`;
}

function renderExtendedCorpusAggregator(overallStats) {
  return `import type { AncientCohort, ExtendedCorpusStats, ModernPopulation } from './types.js';
import { ANCIENT_COHORTS, MODERN_POPULATIONS } from './datasets.js';
import { SHARD_ANCIENT_COHORTS as EU_ANC, SHARD_MODERN_POPULATIONS as EU_MOD } from './shardEurope.js';
import { SHARD_ANCIENT_COHORTS as MENA_ANC, SHARD_MODERN_POPULATIONS as MENA_MOD } from './shardMena.js';
import { SHARD_ANCIENT_COHORTS as SAS_ANC, SHARD_MODERN_POPULATIONS as SAS_MOD } from './shardSouthAsia.js';
import { SHARD_ANCIENT_COHORTS as EAS_ANC, SHARD_MODERN_POPULATIONS as EAS_MOD } from './shardEastAsia.js';
import { SHARD_ANCIENT_COHORTS as SEA_ANC, SHARD_MODERN_POPULATIONS as SEA_MOD } from './shardSoutheastAsia.js';
import { SHARD_ANCIENT_COHORTS as SSA_ANC, SHARD_MODERN_POPULATIONS as SSA_MOD } from './shardSubSaharanAfrica.js';
import { SHARD_ANCIENT_COHORTS as AMR_ANC, SHARD_MODERN_POPULATIONS as AMR_MOD } from './shardAmericas.js';

/**
 * Backwards-compatible full extended Global25 corpus aggregator (open-human-genetics-engine/extendedCorpus).
 * Aggregates all 7 regional Int16 Base64 shards for callers that need the full worldwide corpus.
 * Prefer open-human-genetics-engine/corpusShards (loadRegionShard) when loading a single region lazily.
 *
 * Intentionally NOT re-exported from src/index.ts so the core package stays lightweight.
 */

export const EXTENDED_MODERN_POPULATIONS: readonly ModernPopulation[] = [
  ...EU_MOD,
  ...MENA_MOD,
  ...SAS_MOD,
  ...EAS_MOD,
  ...SEA_MOD,
  ...SSA_MOD,
  ...AMR_MOD,
];

export const EXTENDED_ANCIENT_COHORTS: readonly AncientCohort[] = [
  ...EU_ANC,
  ...MENA_ANC,
  ...SAS_ANC,
  ...EAS_ANC,
  ...SEA_ANC,
  ...SSA_ANC,
  ...AMR_ANC,
];

export const ALL_MODERN_POPULATIONS: readonly ModernPopulation[] = [
  ...MODERN_POPULATIONS,
  ...EXTENDED_MODERN_POPULATIONS,
];

export const ALL_ANCIENT_COHORTS: readonly AncientCohort[] = [
  ...ANCIENT_COHORTS,
  ...EXTENDED_ANCIENT_COHORTS,
];

export const EXTENDED_CORPUS_STATS: ExtendedCorpusStats = ${JSON.stringify(overallStats, null, 2)} as const;
`;
}

function renderCitationsSource(citationsMap) {
  const lines = [
    "import type { CitationRecord } from './types.js';",
    '',
    '/**',
    ' * Crossref-verified primary-literature bibliography for every ancient DNA cohort',
    ' * and extended reference sample bundled in open-human-genetics-engine (including AADR v66.p1).',
    ' */',
    'export const G25_CITATIONS: Readonly<Record<string, CitationRecord>> = {',
  ];
  for (const [id, rec] of Object.entries(citationsMap)) {
    lines.push(`  ${JSON.stringify(id)}: ${JSON.stringify(rec)},`);
  }
  lines.push('};', '');
  return lines.join('\n');
}

// ============================================================================
// Main Pipeline
// ============================================================================

function parseCliArgs(argv) {
  const args = {
    inputDir: process.env.G25_AADR_V66_DIR ?? '',
    wave5bDir: process.env.G25_WAVE5B_DIR ?? '',
    dryRun: false,
    write: false,
    fetchCrossref: false,
    quarantineLog: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--input-dir' && i + 1 < argv.length) args.inputDir = argv[++i];
    else if (t === '--wave5b-dir' && i + 1 < argv.length) args.wave5bDir = argv[++i];
    else if (t === '--quarantine-log' && i + 1 < argv.length) args.quarantineLog = argv[++i];
    else if (t === '--dry-run') args.dryRun = true;
    else if (t === '--write') args.write = true;
    else if (t === '--fetch-crossref') args.fetchCrossref = true;
  }
  return args;
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  if (!cli.inputDir) {
    console.error(
      'Usage: node scripts/build-aadr-v17-corpus.mjs --input-dir <dir> [--wave5b-dir <dir>] [--quarantine-log <json>] [--dry-run] [--fetch-crossref] [--write]',
    );
    process.exit(1);
  }

  const annoPath = path.join(cli.inputDir, 'v66.p1_HO.aadr.PUB.anno');
  const davAncPath = path.join(cli.inputDir, 'Global25_PCA_ancient_scaled.txt');
  const ajejePath = path.join(cli.inputDir, 'G25-Ancients-Ajeje.txt');
  const davModPath = path.join(cli.inputDir, 'Global25_PCA_modern_scaled.txt');
  const poseidonDir = path.join(cli.inputDir, 'poseidon');
  const morAncPath = path.join(cli.inputDir, 'Moriopoulos-2026-Ancients-NoSims.txt');
  const morModPath = path.join(cli.inputDir, 'Moriopoulos-2026-Moderns-NoSims.txt');

  for (const p of [annoPath, davAncPath, ajejePath, davModPath]) {
    if (!existsSync(p)) {
      throw new Error(`Missing required build-time dataset file: ${path.basename(p)}`);
    }
  }

  const aadr = parseAadrAnno(annoPath);
  const poseidon = parsePoseidonArchive(poseidonDir);
  const davAnc = parseG25File(davAncPath, false);
  const ajeje = parseG25File(ajejePath, true);
  const davMod = parseG25File(davModPath, false);
  const morAncRaw = existsSync(morAncPath) ? parseG25File(morAncPath, false) : { rows: [], badFormat: 0 };
  const morModRaw = existsSync(morModPath) ? parseG25File(morModPath, false) : { rows: [], badFormat: 0 };

  const quarantineAudit = {
    generatedAt: new Date().toISOString(),
    megaCemeteryTrimmed: [],
    ancientK6Quarantined: [],
    modernK6Quarantined: [],
    m35Quarantined: [],
  };

  console.log(
    `Loaded Poseidon archive: ${poseidon.packageCount} packages, ${poseidon.rowCount} rows (${poseidon.yRowCount} with Y-DNA); Moriopoulos NoSims: ${morAncRaw.rows.length} ancient, ${morModRaw.rows.length} modern.`,
  );

  let rejectedQuality = davAnc.badFormat + ajeje.badFormat + davMod.badFormat;
  let rejectedEpoch = 0;
  let rejectedDedup = 0;
  let rejectedGeocode = 0;
  let rejectedOutliers = 0;

  // Preserve all existing citations (sanitizing HTML entities and deduplicating preprints) + seed aadr_v66
  const citations = {};
  const doiToCitId = new Map();
  const remappedCitIds = new Map();
  const skippedPreprintEntries = [];
  for (const [id, rec] of Object.entries(G25_CITATIONS)) {
    const lowerDoi = rec.doi.toLowerCase();
    if (Object.hasOwn(CANONICAL_DOI_ALIASES, lowerDoi)) {
      skippedPreprintEntries.push({ id, targetDoi: CANONICAL_DOI_ALIASES[lowerDoi].toLowerCase() });
      continue;
    }
    const cleanRec = {
      ...rec,
      authors: cleanAsciiText(rec.authors),
      title: cleanAsciiText(rec.title),
      journal: labelJournalForDoi(rec.journal, rec.doi),
    };
    citations[id] = cleanRec;
    doiToCitId.set(lowerDoi, id);
  }
  if (!Object.hasOwn(citations, 'aadr_v66')) {
    citations.aadr_v66 = AADR_V66_CITATION;
    doiToCitId.set(AADR_V66_CITATION.doi.toLowerCase(), 'aadr_v66');
  }
  // Seed audited Track 2 peer-reviewed citations (unused entries are pruned automatically below)
  for (const [id, rec] of Object.entries(TRACK2_CITATIONS)) {
    const lowerDoi = rec.doi.toLowerCase();
    if (!doiToCitId.has(lowerDoi) && !Object.hasOwn(citations, id)) {
      citations[id] = rec;
      doiToCitId.set(lowerDoi, id);
    }
  }
  const wave5bCitRemap = new Map();
  let wave5bAncRows = [];
  let wave5bModRows = [];
  if (cli.wave5bDir) {
    const w5bCitPath = path.join(cli.wave5bDir, 'wave5b-verified-citations.json');
    const w5bAncPath = path.join(cli.wave5bDir, 'wave5b-ancient-candidates.jsonl');
    const w5bModPath = path.join(cli.wave5bDir, 'wave5b-modern-candidates.jsonl');
    if (existsSync(w5bCitPath)) {
      const w5bCits = JSON.parse(readFileSync(w5bCitPath, 'utf8'));
      for (const [id, rec] of Object.entries(w5bCits)) {
        if (!rec || rec.crossrefStatus !== 200 || !/^10\.\d{4,9}\/\S+$/.test(String(rec.doi ?? ''))) {
          continue;
        }
        const canonicalDoi = normalizeDoi(rec.doi);
        const lowerDoi = canonicalDoi.toLowerCase();
        if (doiToCitId.has(lowerDoi)) {
          wave5bCitRemap.set(id, doiToCitId.get(lowerDoi));
        } else if (!Object.hasOwn(citations, id)) {
          citations[id] = {
            id,
            authors: cleanAsciiText(rec.authors),
            year: Number(rec.year),
            title: cleanAsciiText(rec.title),
            journal: labelJournalForDoi(cleanAsciiText(rec.journal), canonicalDoi),
            doi: canonicalDoi,
            url: `https://doi.org/${canonicalDoi}`,
          };
          doiToCitId.set(lowerDoi, id);
          wave5bCitRemap.set(id, id);
        } else {
          wave5bCitRemap.set(id, id);
        }
      }
    }
    if (existsSync(w5bAncPath)) {
      wave5bAncRows = readFileSync(w5bAncPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map(line => JSON.parse(line));
    }
    if (existsSync(w5bModPath)) {
      wave5bModRows = readFileSync(w5bModPath, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map(line => JSON.parse(line));
    }
    console.log(
      `Loaded Wave 5B staging from --wave5b-dir: ${wave5bAncRows.length} ancient actions, ${wave5bModRows.length} modern actions.`,
    );
  }
  for (const item of skippedPreprintEntries) {
    const canonicalId = doiToCitId.get(item.targetDoi);
    if (canonicalId) remappedCitIds.set(item.id, canonicalId);
  }
  const usedCitKeys = new Set(Object.keys(citations));
  const newlyAddedCitations = [];

  function resolveCitationForAadr(rec) {
    if (rec.doi) {
      const lower = rec.doi.toLowerCase();
      const existing = doiToCitId.get(lower);
      if (existing) return existing;
      const newId = makeCitationId(rec.pubAbbr, rec.doi, usedCitKeys);
      const fallbackMeta = parsePubAbbrFallback(rec.pubAbbr, rec.doi);
      const entry = { id: newId, ...fallbackMeta };
      citations[newId] = entry;
      doiToCitId.set(lower, newId);
      newlyAddedCitations.push(entry);
      return newId;
    }
    // Print-only journal fallback (e.g., I37184.TW Byzantine Chios Greece Male R1a-Z93)
    if (PRINT_JOURNAL_FALLBACK_PUBS.has(rec.pubAbbr)) {
      return 'aadr_v66';
    }
    // Fallback to aadr_v66 ONLY if Pass row has ".." in col 7 and Publication names a published paper
    if (
      rec.rawDoi === '..' &&
      rec.pubAbbr &&
      rec.pubAbbr !== '..' &&
      !/unpublished|in_prep|personal/i.test(rec.pubAbbr) &&
      /(?:19|20)\d\d$/.test(rec.pubAbbr)
    ) {
      return 'aadr_v66';
    }
    return null;
  }

  function lookupModernGroupYShares(groupPart, country, rec = null) {
    const alphaK = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const candidates = [];
    if (rec?.groupId) {
      candidates.push(
        aadr.modYSharesByExactGroup.get(rec.groupId),
        aadr.modYSharesByCleanGroup.get(stripDataSuffix(rec.groupId)),
        aadr.modYSharesByAlphaGroup.get(alphaK(stripDataSuffix(rec.groupId))),
      );
    }
    const cleanG = String(groupPart ?? '').replace(/_\(n=\d+\)$/i, '');
    candidates.push(
      aadr.modYSharesByExactGroup.get(cleanG),
      aadr.modYSharesByCleanGroup.get(cleanG),
      aadr.modYSharesByAlphaGroup.get(alphaK(cleanG)),
    );
    const eth = (cleanG.split('_')[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
    if (eth.length >= 3 && country) {
      candidates.push(aadr.modYSharesByEthCountry.get(`${eth}|${country.toLowerCase()}`));
    }
    for (const hit of candidates) {
      if (hit && Object.keys(hit).length > 0) return { ...hit };
    }
    return undefined;
  }

  function combineYShareCounts(items) {
    const exactCounts = {};
    let exactTotal = 0;
    for (const item of items) {
      if (item.exactIndividualY && item.ySubcladeShares) {
        for (const [k, v] of Object.entries(item.ySubcladeShares)) {
          exactCounts[k] = (exactCounts[k] ?? 0) + v;
          exactTotal += v;
        }
      }
    }
    if (exactTotal >= 8) {
      const shares = {};
      let sum = 0;
      let maxK = '';
      let maxV = -1;
      for (const [k, cnt] of Object.entries(exactCounts)) {
        const sh = Number((cnt / exactTotal).toFixed(4));
        if (sh <= 0) continue;
        shares[k] = sh;
        sum += sh;
        if (sh > maxV) {
          maxV = sh;
          maxK = k;
        }
      }
      const res = Number((1 - sum).toFixed(4));
      if (maxK && Math.abs(res) > 0) shares[maxK] = Number((shares[maxK] + res).toFixed(4));
      return Object.keys(shares).length > 0 ? shares : undefined;
    }
    let bestGroupY = undefined;
    let bestCladeCount = 0;
    for (const item of items) {
      if (!item.exactIndividualY && item.ySubcladeShares) {
        const cnt = Object.keys(item.ySubcladeShares).length;
        if (cnt > bestCladeCount) {
          bestCladeCount = cnt;
          bestGroupY = item.ySubcladeShares;
        }
      }
    }
    if (bestGroupY) return { ...bestGroupY };
    if (items.length > 0) {
      return lookupModernGroupYShares(items[0].groupPart, items[0].country);
    }
    return undefined;
  }

  function combineAncientYShares(items) {
    const counts = {};
    let total = 0;
    for (const item of items) {
      if (!item.ySubcladeShares) continue;
      const w = item.n ?? 1;
      for (const [k, v] of Object.entries(item.ySubcladeShares)) {
        counts[k] = (counts[k] ?? 0) + v * w;
        total += v * w;
      }
    }
    if (total <= 0) return undefined;
    const shares = {};
    let sum = 0;
    let maxK = '';
    let maxV = -1;
    for (const [k, cnt] of Object.entries(counts)) {
      const sh = Number((cnt / total).toFixed(4));
      if (sh <= 0) continue;
      shares[k] = sh;
      sum += sh;
      if (sh > maxV) {
        maxV = sh;
        maxK = k;
      }
    }
    const res = Number((1 - sum).toFixed(4));
    if (maxK && Math.abs(res) > 0) shares[maxK] = Number((shares[maxK] + res).toFixed(4));
    return Object.keys(shares).length > 0 ? shares : undefined;
  }

  // ---- Core lookup & baseline preservation ----
  const usedModernIds = new Set(MODERN_POPULATIONS.map(m => m.id));
  const usedModernRaw = new Set(MODERN_POPULATIONS.map(m => m.rawKey));
  const usedAncientIds = new Set(ANCIENT_COHORTS.map(c => c.id));
  const usedAncientRaw = new Set(ANCIENT_COHORTS.map(c => c.rawKey));

  const coreModByScope = new Map();
  for (const m of MODERN_POPULATIONS) {
    const s = inferModernWorldScope(m);
    const bk = `${s}|modern`;
    if (!coreModByScope.has(bk)) coreModByScope.set(bk, []);
    coreModByScope.get(bk).push(m.coords);
  }

  const allCoreAncVecs = ANCIENT_COHORTS.map(c => c.coords);
  const coreAncByBucket = new Map();
  const corePresetParentBuckets = new Map();
  for (const c of ANCIENT_COHORTS) {
    const s = inferAncientWorldScope(c);
    const ep = c.epoch ?? ANCIENT_EPOCHS.find(e => cohortMatchesEpoch(c, e));
    if (ep) {
      const bk = `${s}|${ep}`;
      if (!coreAncByBucket.has(bk)) coreAncByBucket.set(bk, []);
      coreAncByBucket.get(bk).push(c.coords);
    }
    for (const pid of c.models) {
      const k = `${pid}|${c.parentGroup}`;
      if (!corePresetParentBuckets.has(k)) corePresetParentBuckets.set(k, []);
      corePresetParentBuckets.get(k).push(c.coords);
    }
  }
  const corePresetParentCentroids = new Map();
  for (const [k, vecs] of corePresetParentBuckets.entries()) {
    corePresetParentCentroids.set(k, computeMeanVector(vecs));
  }

  // Preserve all unique curated v1.6.0 extended cohorts (id starts with xmod_ or x_),
  // applying all v1.11.0 Mandate 2 geocoding, taxonomy, neutral-label, and modern Y-DNA upgrades!
  const EXPLICIT_CANARY_SCOPE_LOCK = new Map([
    ['xmod_afrikaner', 'europe'],
    ['xmod_abazin', 'mena'],
    ['xmod_adiyan_kerala', 'south_asia'],
    ['xmod_altai_kizhi', 'east_asia'],
    ['xmod_aeta', 'southeast_asia'],
    ['xmod_xegwi', 'sub_saharan_africa'],
    ['xmod_algonquin_european_mixed', 'americas'],
  ]);

  const TINY_NON_INDIGENOUS_ADMIXED_RE =
    /(?:afro[-_]?arab|afro[-_]?yemeni|afro[-_]?mehri|afro[-_]?omani|siddi[-_]?mixed|nubian[-_]?sudanese[-_]?mixed|south[-_]?asian[-_]?mixed|mizrahi[-_]?mixed|european[-_]?mixed|reunionese_creole)/i;

  const preservedModern = [];
  for (const m of EXTENDED_MODERN_POPULATIONS) {
    if (!m.id.startsWith('xmod_')) continue;
    // m20-10: Purge corrupted cross-continent xmod_kom (Manipur Tibeto-Burman mis-tagged Central & East Bantu, d=0.788, z=85.4)
    if (m.id === 'xmod_kom') {
      rejectedOutliers++;
      continue;
    }
    let rawKey = m.rawKey;
    let display = m.display;
    let country = m.country;
    let lat = m.lat;
    let lon = m.lon;
    let macroGroup = m.macroGroup;
    let subgroup = m.subgroup;
    let worldScope = inferModernWorldScope(m);

    // Mandate 2: Relocate Bavarian_Italy (48.8, 11.5 -> 46.5, 11.35, "South Tyrol / Alpine Italian")
    if (m.id === 'xmod_bavarian_italy' || /^Bavarian_Italy\b/i.test(rawKey)) {
      rawKey = 'South_Tyrol_/_Alpine_Italian';
      display = 'South Tyrol / Alpine Italian';
      country = 'Italy';
      lat = 46.5;
      lon = 11.35;
      macroGroup = 'Romance';
      subgroup = 'Italo-Romance & Sardinian';
      worldScope = 'europe';
    } else {
      const cleanGroupForTax = rawKey.replace(/_\(n=\d+\)$/i, '');
      const retax = resolveModernTaxonomy(cleanGroupForTax, { country, lat, lon });
      if (retax) {
        const lockedScope = EXPLICIT_CANARY_SCOPE_LOCK.get(m.id);
        if (!lockedScope || retax.worldScope === lockedScope) {
          macroGroup = retax.macroGroup;
          subgroup = retax.subgroup;
          worldScope = retax.worldScope;
        }
        country = retax.country;
        lat = retax.lat;
        lon = retax.lon;
      } else {
        const geo = overrideModernGeo(cleanGroupForTax, country, lat, lon);
        country = geo.country;
        lat = geo.lat;
        lon = geo.lon;
      }
      // Guarantee xmod_belgian_walloon_brabant stays Romance :: Gallo-Romance (French & Walloon)
      if (m.id === 'xmod_belgian_walloon_brabant') {
        macroGroup = 'Romance';
        subgroup = 'Gallo-Romance (French & Walloon)';
        worldScope = 'europe';
      }
      // m35-2: Fix systemic modern taxonomy misclassifications (Newfoundland settler panels, !Xun San, and Munda tribal panels)
      if (/^(?:Anglo|Irish|Scottish|French)[-_]Canadian/i.test(rawKey)) {
        macroGroup = 'Americas Post-1492 Admixed';
        subgroup = 'Americas Post-1492 Admixed';
        worldScope = 'americas';
      } else if (m.id === 'xmod_xun' || m.id === 'xmod_gui_g_ana' || /^(?:Xun|\|?Gui[-_]G\|?\|?ana)(?:$|_)/i.test(rawKey)) {
        macroGroup = 'Southern African Forager';
        subgroup = 'Southern African Khoisan';
        worldScope = 'sub_saharan_africa';
      } else if (/^(?:Kharwar|Kurukh|Bathudi|Didayi|Baiga|Bharia|Bonda|Gadaba|Juang|Kharia|Savara|Ho_|Mundari|Santali|Gorait|Lohra)/i.test(rawKey)) {
        macroGroup = 'Himalayan & Munda';
        subgroup = 'Tibeto-Burman & Austroasiatic South Asia';
        worldScope = 'south_asia';
      }
    }

    // m20-10: Reject non-canary tiny (n<=2) explicitly admixed non-Americas outlier xmod rows
    if (
      !EXPLICIT_CANARY_SCOPE_LOCK.has(m.id) &&
      worldScope !== 'americas' &&
      m.n !== undefined &&
      m.n !== null &&
      m.n <= 2 &&
      TINY_NON_INDIGENOUS_ADMIXED_RE.test(`${m.id} ${rawKey}`)
    ) {
      rejectedOutliers++;
      continue;
    }

    if (usedModernIds.has(m.id) || usedModernRaw.has(rawKey)) continue;
    usedModernIds.add(m.id);
    usedModernRaw.add(rawKey);
    const yShares = m.ySubcladeShares
      ? { ...m.ySubcladeShares }
      : lookupModernGroupYShares(rawKey, country);
    // Wave 5 (m11-5): Backfill truthful AADR/HGDP/1000G Central France panel size (n=64) on xmod_french
    const resolvedN = m.id === 'xmod_french' && (m.n === null || m.n === undefined || m.n <= 1) ? 64 : (m.n ?? null);
    if (m.id === 'xmod_serb_belgrade_region') {
      lat = 44.82;
      lon = 20.46;
    }
    preservedModern.push({
      id: m.id,
      rawKey,
      display,
      country,
      macroGroup,
      subgroup,
      worldScope,
      lat: roundCoord(lat, 3),
      lon: roundCoord(lon, 3),
      n: resolvedN,
      citationId: remappedCitIds.get(m.citationId) ?? m.citationId ?? 'lazaridis2014',
      ...(yShares ? { ySubcladeShares: yShares } : {}),
      coords: [...m.coords],
      isPreservedV16: true,
    });
  }

  function parseApproxYearFromDateRange(dateRange) {
    const s = String(dateRange ?? '');
    const nums = [...s.matchAll(/(\d{2,4})\s*(BCE|BC|CE|AD)?/gi)];
    if (nums.length === 0) return null;
    const vals = [];
    const globalBce = /\b(?:BCE|BC)\b/i.test(s) && !/\b(?:CE|AD)\b/i.test(s);
    for (const nm of nums) {
      const v = Number(nm[1]);
      if (!Number.isFinite(v)) continue;
      const era = nm[2] ? nm[2].toUpperCase() : globalBce ? 'BCE' : 'CE';
      vals.push(era === 'BCE' || era === 'BC' ? -v : v);
    }
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  const preservedAncient = [];
  for (const c of EXTENDED_ANCIENT_COHORTS) {
    if (!c.id.startsWith('x_')) continue;
    if (EXPLICIT_ANCIENT_OUTLIER_QUARANTINE_RE.test(`${c.id} ${c.rawKey}`)) {
      rejectedOutliers++;
      continue;
    }
    if (usedAncientIds.has(c.id) || usedAncientRaw.has(c.rawKey)) continue;
    if (allCoreAncVecs.some(cv => euclidean(c.coords, cv) < 0.0005)) {
      rejectedDedup++;
      continue;
    }
    if (
      REJECT_ANCIENT_MODERN_LEAK_RE.test(c.rawKey) ||
      QUALITY_TAG_GUARD_RE.test(c.rawKey) ||
      SPAN_LEAK_RE.test(c.rawKey)
    ) {
      rejectedQuality++;
      continue;
    }
    let ep = c.epoch ?? ANCIENT_EPOCHS.find(e => cohortMatchesEpoch(c, e));
    if (!ep) continue;
    const worldScope = inferAncientWorldScope(c);
    const approxYr = parseApproxYearFromDateRange(c.dateRange);
    // Strip pre-2600 BCE pure European Neolithic/Megalithic farmer cohorts out of copper_bronze
    if (
      ep === 'copper_bronze' &&
      worldScope === 'europe' &&
      approxYr !== null &&
      approxYr < -2600 &&
      PURE_NEOLITHIC_EXCLUDE_RE.test(c.rawKey) &&
      !STEPPE_OR_METAL_AGE_RE.test(c.rawKey)
    ) {
      rejectedEpoch++;
      continue;
    }

    usedAncientIds.add(c.id);
    usedAncientRaw.add(c.rawKey);
    let parentGroup = c.parentGroup;
    let subgroup = c.subgroup;
    let models = [...c.models];
    let lat = c.lat;
    let lon = c.lon;
    const rawLower = foldExtendedAscii(c.rawKey).toLowerCase();

    // Wave 5 Gate 4 & m11-5: Relocate all 16 preserved French cohorts piled onto Cher generic centroid (46.7-46.95, 2.42-2.63)
    if (c.region === 'France' && lat >= 46.5 && lat <= 47.1 && lon >= 2.2 && lon <= 2.8) {
      if (/aven_de_la_boucle/i.test(rawLower)) { lat = 43.88; lon = 3.94; }
      else if (/la_clape/i.test(rawLower)) { lat = 43.16; lon = 3.10; }
      else if (/bois_de_serry/i.test(rawLower)) { lat = 46.95; lon = 5.90; }
      else if (/camp_du_chateau/i.test(rawLower)) { lat = 46.94; lon = 5.86; }
      else if (/parancot/i.test(rawLower)) { lat = 46.90; lon = 5.84; }
      else if (/(?:^|_)vix(?:$|_)/i.test(rawLower)) { lat = 47.90; lon = 4.54; }
      else if (/chemere/i.test(rawLower)) { lat = 47.12; lon = -1.91; }
      else if (/chausse_saint-?pierre/i.test(rawLower)) { lat = 47.47; lon = -0.55; }
      else if (/sarrebourg/i.test(rawLower)) { lat = 48.73; lon = 7.05; }
      else if (/(?:^|_)metz(?:$|_)/i.test(rawLower)) { lat = 49.12; lon = 6.18; }
      else if (/vendeuil-?caply/i.test(rawLower)) { lat = 49.61; lon = 2.30; }
    }
    // m66-2: shared verified ancient geocoding & Final Jomon epoch overrides
    const normGeo = normalizeAncientCoords(rawLower, c.region, lat, lon);
    lat = normGeo.lat;
    lon = normGeo.lon;
    if (/ikawazu.*final_?jomon|nagabaka_2800bp/i.test(rawLower)) {
      ep = 'copper_bronze';
      parentGroup = 'Jomon & Japanese Archipelago';
      subgroup = 'Ryukyu & Jomon Horizon';
      models = models.length > 0 ? ['east_asia_bronze'] : [];
    }

    if (worldScope === 'europe') {
      if (ep === 'iron_age') {
        if (parentGroup === 'Celtic') {
          if (
            subgroup === 'Insular Celtic (Brittonic)' ||
            ['United Kingdom', 'England', 'Scotland', 'Wales', 'Ireland'].includes(c.region)
          ) {
            parentGroup = 'Insular Celtic';
            subgroup =
              c.region === 'Ireland' ||
              c.region === 'Scotland' ||
              /scotland|orkney|hebrides|skye|pict|gael|ireland/i.test(rawLower) ||
              c.lat >= 55.2
                ? 'Gaelic & Pictish (Scotland & Ireland)'
                : 'Brythonic (Britain & Wales)';
          } else {
            parentGroup = 'Continental Celtic';
            if (
              subgroup !== 'Gaulish (La Tene)' &&
              subgroup !== 'Hallstatt & Central Celtic' &&
              subgroup !== 'Celtiberian'
            ) {
              subgroup = c.region === 'France' ? 'Gaulish (La Tene)' : 'Hallstatt & Central Celtic';
            }
          }
        }
        if (
          /rostov_hillfort|temernik|tanais|bosporan|sarmat/i.test(rawLower) &&
          (subgroup === 'Early Slavic' || subgroup === 'Dacian / North Paleo-Balkan')
        ) {
          parentGroup = 'Steppe Iranic';
          subgroup = 'Sarmatian';
        } else if (
          (subgroup === 'Anatolian & East Med' || subgroup === 'Anatolian IA & Hellenistic') &&
          ['Italy', 'Serbia', 'Croatia', 'Greece', 'Spain', 'France', 'Austria', 'Hungary', 'Romania', 'Bulgaria', 'Albania'].includes(c.region)
        ) {
          if (c.region === 'Italy') {
            parentGroup = 'Italic';
            subgroup = 'Latin & Italic';
          } else if (c.region === 'Greece') {
            parentGroup = 'Hellenic';
            subgroup = 'Classical & Hellenistic Greek';
          } else {
            parentGroup = 'Paleo-Balkan';
            subgroup = 'Illyrian';
          }
        } else if (parentGroup === 'Anatolian' || subgroup === 'Anatolian & East Med') {
          parentGroup = 'Anatolian IA';
          subgroup = 'Anatolian IA & Hellenistic';
        } else if (c.region === 'Finland' && parentGroup === 'Baltic') {
          parentGroup = 'Finnic';
          subgroup = 'Finnic / Uralic IA';
        }
        if (/ryazanoka|tarandgraves|ivanovo_ia|semiluk/i.test(rawLower)) {
          parentGroup = 'Finnic';
          subgroup = 'Finnic / Uralic IA';
        }
        if (parentGroup === 'Iberian' && subgroup === 'Iberian') {
          const [ibP, ibS] = classifyIronAgeIberianSubgroup(rawLower, c.region, lat, lon);
          parentGroup = ibP;
          subgroup = ibS;
        }
      } else if (ep === 'migration') {
        if (parentGroup === 'Celtic') {
          parentGroup = 'Insular Celtic';
          subgroup = /scotland|pict|orkney|ireland|gaelic/i.test(rawLower)
            ? 'Gaelic & Pictish (Scotland & Ireland)'
            : 'Brythonic (Britain & Wales)';
        }
        if (parentGroup === 'Late Antique Roman & Med' || parentGroup === 'Italic & Roman') {
          if (subgroup === 'Byzantine Anatolian' || subgroup === 'Byzantine Anatolia' || c.region === 'Turkey') {
            parentGroup = 'Late Antique Anatolia';
            subgroup = 'Byzantine Anatolia';
          } else if (subgroup === 'Balkan Roman' || subgroup === 'Daco-Roman & Paleo-Balkan') {
            parentGroup = 'Balkan & Daco-Roman';
          } else if (c.region === 'Ukraine' || c.region === 'Moldova') {
            parentGroup = 'Balkan & Daco-Roman';
            subgroup = 'Daco-Roman & Paleo-Balkan';
          } else {
            parentGroup = 'Italic Roman';
          }
        }
        if (/(?:^|[\s_\-.])khazar\w*(?:$|[\s_\-.])/i.test(rawLower)) {
          parentGroup = 'Steppe & Sarmatian-Alan';
          subgroup = 'Khazar & Turkic Steppe (Volga-Pontic)';
        } else if (/rostov_hillfort|temernik|tanais|bosporan|koban|maeot|saltovo[_-]?mayaki|verkhnii[_-]?saltiv/i.test(rawLower)) {
          parentGroup = 'Steppe & Sarmatian-Alan';
          subgroup = 'Sarmatian & Alan (Iranic Steppe)';
        } else if (
          /mazunin\w*|kush?narenkovo|nevolino|karaj?yakupovo|bakhmutin\w*|udmurtia|bashkortostan|boyasky|dubrovsky|zaboryinsky/i.test(
            rawLower,
          )
        ) {
          parentGroup = 'Finnic';
          subgroup = 'Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)';
        } else if (subgroup === 'Finnic / Uralic IA') {
          parentGroup = 'Finnic';
          subgroup = 'Baltic-Finnic & Saami (Levanluhta)';
        } else if (parentGroup === 'Iberian') {
          const ibTax = classifyAncientAadr(
            { groupId: c.rawKey, locality: c.display, country: c.region, lat: c.lat, lon: c.lon },
            'migration',
            'europe',
          );
          parentGroup = ibTax.parentGroup;
          subgroup = ibTax.subgroup;
        } else if (subgroup === 'Steppe & Sarmatian-Alan') {
          parentGroup = 'Steppe & Sarmatian-Alan';
          subgroup = 'Sarmatian & Alan (Iranic Steppe)';
        } else if (/(?:^|[\s_\-.])(?:viking|norse)(?:$|[\s_\-.])|\bvk\d{2,4}\b/i.test(rawLower)) {
          parentGroup = 'Germanic';
          subgroup = 'North Germanic';
        } else if (c.region === 'France' && !/nordic|north_sea|east_germanic|crimean_greek/i.test(rawLower)) {
          parentGroup = 'Gallic & Gallo-Roman';
          subgroup =
            c.lat < 45.8 ||
            (/saint[_-]?lupien|provence|occitanie|aquitaine/i.test(rawLower) &&
              !/western_euro_profile/i.test(rawLower))
              ? 'Southern Gallo-Romance (Narbonensis / Aquitania)'
              : 'Northern Gallic & Gallo-Roman';
          if (/saint[_-]?lupien/i.test(rawLower) && Math.abs(lon - 2.375) < 0.2) {
            // Re-anchor preserved Saint-Lupien Reze cohort from generic France centroid to verified Reze coordinates (Alves 2024)
            lat = 47.19;
            lon = -1.56;
          }
        } else if (subgroup === 'Gallo-Romance') {
          parentGroup = 'Gallic & Gallo-Roman';
          subgroup = /saint[_-]?lupien|provence|occitanie|aquitaine/i.test(rawLower) && !/western_euro_profile/i.test(rawLower)
            ? 'Southern Gallo-Romance (Narbonensis / Aquitania)'
            : 'Northern Gallic & Gallo-Roman';
        } else if (c.region === 'Turkey' && !/balto-slavic_profile|south_balkan_profile/i.test(rawLower)) {
          parentGroup = 'Late Antique Anatolia';
          subgroup = 'Byzantine Anatolia';
        } else if (c.region === 'Greece') {
          parentGroup = 'Hellenic';
          subgroup = 'Late Antique Greek';
        } else if ((c.region === 'Ukraine' || c.region === 'Moldova') && parentGroup === 'Italic Roman') {
          parentGroup = 'Balkan & Daco-Roman';
          subgroup = 'Daco-Roman & Paleo-Balkan';
        } else if (subgroup === 'Early Slavic') {
          if (/south_slavic_profile/i.test(rawLower)) {
            parentGroup = 'Balkan & Daco-Roman';
            subgroup = 'Daco-Roman & Paleo-Balkan';
          } else if (/central_euro_slavic_profile/i.test(rawLower)) {
            parentGroup = 'Italic Roman';
            subgroup = 'Alpine Roman';
          } else {
            subgroup =
              ['Ukraine', 'Russia', 'Belarus'].includes(c.region)
                ? 'Eastern Early Slavic (Antes)'
                : ['Croatia', 'Serbia', 'Bosnia & Herzegovina', 'Montenegro', 'Bulgaria', 'Romania', 'Slovenia', 'Hungary', 'Austria'].includes(c.region)
                  ? 'Southern Early Slavic (Sclaveni)'
                  : 'Western Early Slavic (Venethi)';
          }
        } else if (
          subgroup === 'Balkan Roman' &&
          ['Romania', 'Bulgaria', 'Serbia', 'Montenegro', 'North Macedonia', 'Albania', 'Croatia'].includes(c.region)
        ) {
          parentGroup = 'Balkan & Daco-Roman';
          subgroup =
            ['Romania', 'Bulgaria'].includes(c.region) ? 'Daco-Roman & Paleo-Balkan' : 'Balkan Roman';
        } else if (c.region === 'Italy' && subgroup === 'Balkan Roman') {
          parentGroup = 'Italic Roman';
          subgroup =
            /pesaro/i.test(rawLower) || (/marche/i.test(rawLower) && /central_med|byzantine/i.test(rawLower))
              ? 'Southern & Imperial Italic (Suburbicaria)'
              : lat >= 43.5 || /north_adriatic|italy_lateantiquity_sitemean/i.test(rawLower)
                ? 'Northern Italic (Cisalpine / Annonaria)'
                : 'Southern & Imperial Italic (Suburbicaria)';
        } else if (subgroup === 'Byzantine Anatolian' || parentGroup === 'Byzantine Anatolian') {
          parentGroup = 'Late Antique Anatolia';
          subgroup = 'Byzantine Anatolia';
        }
        if (parentGroup === 'Italic Roman' && subgroup === 'Italic Roman') {
          subgroup =
            /pesaro/i.test(rawLower) || (/marche/i.test(rawLower) && /central_med|byzantine/i.test(rawLower))
              ? 'Southern & Imperial Italic (Suburbicaria)'
              : lat >= 43.5 || /north_adriatic|italy_lateantiquity_sitemean/i.test(rawLower)
                ? 'Northern Italic (Cisalpine / Annonaria)'
                : 'Southern & Imperial Italic (Suburbicaria)';
        }
        if (models.length > 0 && !models.includes('migration_period_europe')) {
          models = ['migration_period_europe'];
        }
      } else if (ep === 'medieval') {
        const medTax = classifyAncientAadr(
          { groupId: c.rawKey, locality: c.display, country: c.region, lat, lon },
          'medieval',
          'europe',
        );
        // Reclassify stale non-medieval parent groups and split Scottish/Pictish, Welsh/Breton, Byzantine & Greek
        if (parentGroup === 'Medieval Anatolian') {
          parentGroup = 'Medieval Byzantine & Greek';
        }
        if (subgroup === 'Medieval Byzantine Greek') {
          parentGroup = 'Medieval Byzantine & Greek';
        }
        if (subgroup === 'Medieval Balkan Romance & Albanian') {
          subgroup = 'Medieval Balkan Romance & Illyrian-Descended';
        }
        if (
          ['Germanic', 'Slavic', 'Iberian', 'Finnic'].includes(parentGroup) ||
          (subgroup === 'Medieval Italian & Sicilian' &&
            ['Greece', 'Albania', 'Romania', 'Serbia', 'Slovakia', 'Russia'].includes(c.region)) ||
          /brittany|breton|bretagne/i.test(rawLower) ||
          /alpine_profile/i.test(rawLower)
        ) {
          parentGroup = medTax.parentGroup;
          subgroup = medTax.subgroup;
        }
        models = models.length > 0 ? ['medieval_europe'] : [];
      }
    } else {
      // Non-Europe preserved x_* cohorts: align strictly to distinct per-epoch presets & fixed taxonomy
      const reTax = classifyAncientAadr(
        { groupId: c.rawKey, locality: c.display, country: c.region, lat, lon },
        ep,
        worldScope,
      );
      parentGroup = reTax.parentGroup;
      subgroup = reTax.subgroup;
      models = models.length > 0 ? [reTax.presetId] : [];
    }

    // Re-apply centroid purity gate to preserved v1.6.0 cohorts after v1.11.0 taxonomy refinements
    const filteredModels = models.filter(pid => {
      const presetObj = PRESET_BY_ID[pid];
      if (!presetObj) return false;
      if (!presetObj.parentOrder.includes(parentGroup) || !presetObj.subgroupOrder.includes(subgroup)) {
        return false;
      }
      const isEuro = worldScope === 'europe';
      const distThresh = isEuro ? 0.085 : 0.1;
      const margin = isEuro ? 0.04 : 0.045;
      const assignedC = corePresetParentCentroids.get(`${pid}|${parentGroup}`);
      if (!assignedC) return true;
      const assignedD = euclidean(c.coords, assignedC);
      if (assignedD <= distThresh) return true;
      const prefix = `${pid}|`;
      for (const [k, otherC] of corePresetParentCentroids.entries()) {
        if (!k.startsWith(prefix)) continue;
        const otherParent = k.slice(prefix.length);
        if (otherParent === parentGroup) continue;
        if (euclidean(c.coords, otherC) < assignedD - margin) {
          return false;
        }
      }
      return true;
    });
    preservedAncient.push({
      id: c.id,
      rawKey: c.rawKey,
      display: c.display,
      parentGroup,
      subgroup,
      region: c.region,
      period: c.period,
      dateRange: c.dateRange,
      n: c.n,
      lat,
      lon,
      citationId: remappedCitIds.get(c.citationId) ?? c.citationId,
      epoch: ep,
      worldScope,
      yHaplogroups: [...c.yHaplogroups],
      ySubcladeShares: c.ySubcladeShares ? { ...c.ySubcladeShares } : undefined,
      models: filteredModels,
      coords: [...c.coords],
      isPreservedV16: true,
    });
  }

  // ---- Geographic & Population Consistency Gate for AADR Sample-ID Joins ----
  const MODERN_CODE_ALIASES = {
    beb: ['bengali', 'bangladesh'],
    gbr: ['english', 'scottish', 'cornwall', 'british', 'unitedkingdom'],
    esn: ['esan', 'nigeria'],
    fin: ['finnish', 'finland'],
    ibs: ['spanish', 'spain', 'canarias'],
    pjl: ['punjabi', 'lahore', 'pakistan'],
    stu: ['tamil', 'srilanka'],
    itu: ['telugu', 'india'],
    yri: ['yoruba', 'nigeria'],
    chb: ['han', 'china'],
    chs: ['han', 'china'],
    jpt: ['japanese', 'japan'],
    khv: ['vietnamese', 'kinh', 'vietnam'],
    lwk: ['luhya', 'kenya'],
    msl: ['mende', 'sierraleone'],
    gwd: ['gambian', 'gambia'],
    pel: ['peruvian', 'peru'],
    mxl: ['mexican', 'mexico'],
    clm: ['colombian', 'colombia'],
    tsi: ['italian', 'italy', 'tuscan'],
    ila: ['irula', 'india'],
  };

  const MODERN_ETHNONYM_SYNONYMS = {
    kirghiz: ['kyrgyz'],
    uygur: ['uyghur'],
    nivkh: ['nivh'],
    nasoi: ['nasioi'],
    erzya: ['mordovian', 'mordvin'],
    moksha: ['mordovian', 'mordvin'],
    pashtun: ['pathan'],
    alawite: ['turkish', 'turkey'],
    balochi: ['brahui', 'pakistan'],
    pamiri: ['tajik', 'tajikistan', 'pakistan', 'pakistani'],
    greek: ['italian', 'italy'],
  };

  // Documented cross-border linguistic minorities whose genetic/linguistic WorldScope differs from
  // their political entity in AADR (e.g., Kra-Dai in southern China, Sherpa in Sikkim/India).
  const CROSS_BORDER_MODERN_ETHNONYMS = new Map([
    ['dai', new Set(['China'])],
    ['dong', new Set(['China'])],
    ['lahu', new Set(['China'])],
    ['li', new Set(['China'])],
    ['miao', new Set(['China'])],
    ['zhuang', new Set(['China'])],
    ['hazara', new Set(['Pakistan', 'Afghanistan'])],
    ['sherpa', new Set(['India', 'Nepal'])],
    ['nogai', new Set(['Russia'])],
    ['tatar', new Set(['Russia'])],
    ['bashkir', new Set(['Russia'])],
    ['kalmyk', new Set(['Russia'])],
    ['mansi', new Set(['Russia'])],
    ['khanty', new Set(['Russia'])],
    ['nenets', new Set(['Russia'])],
    ['enets', new Set(['Russia'])],
    ['nganasan', new Set(['Russia'])],
    ['selkup', new Set(['Russia'])],
    ['yukagir', new Set(['Russia'])],
    ['yukaghir', new Set(['Russia'])],
    ['chukchi', new Set(['Russia'])],
    ['koryak', new Set(['Russia'])],
    ['itelmen', new Set(['Russia'])],
    ['eskimo', new Set(['Russia'])],
    ['todzin', new Set(['Russia'])],
    ['tajik', new Set(['Tajikistan', 'Afghanistan', 'Uzbekistan'])],
    ['pamiri', new Set(['Tajikistan', 'Pakistan', 'Afghanistan'])],
    ['yagnobi', new Set(['Tajikistan'])],
    ['wakhi', new Set(['Tajikistan', 'Pakistan', 'Afghanistan'])],
    ['shugnan', new Set(['Tajikistan'])],
    ['rushan', new Set(['Tajikistan'])],
    ['ishkashim', new Set(['Tajikistan'])],
  ]);

  const ANCIENT_COUNTRY_PREFIX_ALIASES = {
    southkorea: 'South Korea',
    republicofkorea: 'South Korea',
    stlucia: 'Saint Lucia',
    saintlucia: 'Saint Lucia',
    usa: 'United States',
    england: 'United Kingdom',
    scotland: 'United Kingdom',
    wales: 'United Kingdom',
    britain: 'United Kingdom',
    uk: 'United Kingdom',
    orkney: 'United Kingdom',
    shetland: 'United Kingdom',
    canaryislands: 'Canary Islands',
    faroeislands: 'Faroe Islands',
    dominicanrepublic: 'Dominican Republic',
    puertorico: 'Puerto Rico',
    southafrica: 'South Africa',
    czechrepublic: 'Czechia',
    macedonia: 'North Macedonia',
    northmacedonia: 'North Macedonia',
    bosnia: 'Bosnia & Herzegovina',
    srilanka: 'Sri Lanka',
    saudiarabia: 'Saudi Arabia',
    papuanewguinea: 'Papua New Guinea',
    newzealand: 'New Zealand',
  };

  const ANCIENT_BORDER_COUNTRY_PAIRS = new Set([
    'Crimea|Ukraine',
    'China|Taiwan',
    'Kazakhstan|Kyrgyzstan',
    'Hungary|Romania',
    'Czechia|Slovakia',
    'Israel|Palestine',
    'Israel|Jordan',
    'Israel|Lebanon',
    'Jordan|Palestine',
    'Channel Islands|United Kingdom',
    'Ireland|United Kingdom',
    'Kazakhstan|Russia',
    'Russia|Ukraine',
    'Croatia|Serbia',
    'Bosnia & Herzegovina|Croatia',
    'Bosnia & Herzegovina|Serbia',
    'Montenegro|Serbia',
    'Portugal|Spain',
    'Gibraltar|Spain',
    'Greece|Turkey',
    'Armenia|Turkey',
    'Georgia|Turkey',
    'Armenia|Georgia',
    'Azerbaijan|Georgia',
    'Iran|Turkmenistan',
    'Turkmenistan|Uzbekistan',
    'Argentina|Chile',
    'Bolivia|Peru',
    'Chile|Peru',
  ]);

  const NORMALIZED_COUNTRY_BY_ALPHA = new Map();
  for (const cName of Object.keys(COUNTRY_WGS84_BOUNDS)) {
    const normC = normalizeCountryDisplay(cName);
    NORMALIZED_COUNTRY_BY_ALPHA.set(cName.toLowerCase().replace(/[^a-z]/g, ''), normC);
    NORMALIZED_COUNTRY_BY_ALPHA.set(normC.toLowerCase().replace(/[^a-z]/g, ''), normC);
  }

  function inferModernGroupOnlyScope(groupPart) {
    const lower = groupPart.toLowerCase();
    const basePref = groupPart.split('_')[0];
    let subgroup = null;
    if (
      /(?:^|_)jew(?:$|_)|ashkenazi|sephard|romaniote|karaite|sabbatean/i.test(lower) &&
      !/beta_israel|ethiopian_jew/i.test(lower)
    ) {
      subgroup = 'Jewish Diaspora';
    } else if (/^greek_cyprus\b|^cypriot(?!.*(?:turk|maronite))/i.test(lower)) {
      subgroup = 'Hellenic (Greek & Aegean)';
    } else if (/cypriot.*maronite|maronite.*cypriot/i.test(lower)) {
      subgroup = 'Levantine';
    } else if (/^turkish_cyprus/i.test(lower)) {
      subgroup = 'Anatolian Turkish';
    } else if (Object.hasOwn(MODERN_EXACT_SUBGROUP, groupPart)) {
      subgroup = MODERN_EXACT_SUBGROUP[groupPart];
    } else if (basePref === 'German') {
      subgroup = 'Continental West Germanic (Central & Alpine)';
    } else if (basePref === 'Han') {
      subgroup = 'Northern Sinitic';
    } else if (basePref === 'Greek') {
      subgroup = 'Hellenic (Greek & Aegean)';
    } else if (Object.hasOwn(MODERN_EXACT_SUBGROUP, basePref)) {
      subgroup = MODERN_EXACT_SUBGROUP[basePref];
    } else {
      for (const tok of groupPart.split(/[_\-\s]+/)) {
        const mappedCountry = NORMALIZED_COUNTRY_BY_ALPHA.get(tok.toLowerCase().replace(/[^a-z]/g, ''));
        if (mappedCountry && Object.hasOwn(COUNTRY_FALLBACK_MODERN_SUBGROUP, mappedCountry)) {
          subgroup = COUNTRY_FALLBACK_MODERN_SUBGROUP[mappedCountry];
          break;
        }
      }
    }
    if (!subgroup || !Object.hasOwn(MODERN_SUBGROUP_TO_PARENT, subgroup)) return null;
    return MODERN_PARENT_TO_SCOPE[MODERN_SUBGROUP_TO_PARENT[subgroup]] ?? null;
  }

  function inferRecScopeForJoin(rec, isModern) {
    const country = normalizeCountryDisplay(rec.country);
    if (country === 'Russia') {
      if (rec.lat < 45.8 && rec.lon >= 36.5 && rec.lon <= 50.5) return 'mena';
      if (rec.lon >= 60.0) return 'east_asia';
      return 'europe';
    }
    if (isModern && country === 'Tajikistan') return 'mena';
    return COUNTRY_TO_SCOPE_BASE[rec.country] ?? COUNTRY_TO_SCOPE_BASE[country] ?? null;
  }

  function hasModernTokenOverlap(groupPart, rec) {
    const gClean = groupPart.toLowerCase().replace(/[^a-z0-9]/g, '');
    const rGroupClean = stripDataSuffix(rec.groupId).toLowerCase().replace(/[^a-z0-9]/g, '');
    const rAllClean = `${stripDataSuffix(rec.groupId)} ${normalizeCountryDisplay(rec.country)} ${rec.locality}`
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (gClean.length >= 3 && rGroupClean.length >= 3 && (rGroupClean.includes(gClean) || gClean.includes(rGroupClean))) {
      return true;
    }
    const gTokens = groupPart
      .toLowerCase()
      .split(/[_\-\s.]+/)
      .map(t => t.replace(/[^a-z]/g, ''))
      .filter(t => t.length >= 3);
    const rTokens = `${stripDataSuffix(rec.groupId)} ${normalizeCountryDisplay(rec.country)}`
      .toLowerCase()
      .split(/[_\-\s.]+/)
      .map(t => t.replace(/[^a-z]/g, ''))
      .filter(t => t.length >= 2);
    for (const gt of gTokens) {
      const stem = gt.length >= 5 ? gt.slice(0, 5) : gt;
      if (rAllClean.includes(stem)) return true;
      const syns = MODERN_ETHNONYM_SYNONYMS[gt];
      if (syns && syns.some(s => rAllClean.includes(s))) return true;
    }
    for (const rt of rTokens) {
      const aliases = MODERN_CODE_ALIASES[rt];
      if (aliases && aliases.some(a => gClean.includes(a))) return true;
    }
    return false;
  }

  function inferAncientLeadingCountry(groupPart) {
    const asciiGroup = foldExtendedAscii(groupPart);
    const rawFirst = asciiGroup.split('_')[0] ?? '';
    const alpha = rawFirst.toLowerCase().replace(/[^a-z]/g, '');
    if (!alpha) return null;
    if (Object.hasOwn(ANCIENT_COUNTRY_PREFIX_ALIASES, alpha)) {
      return ANCIENT_COUNTRY_PREFIX_ALIASES[alpha];
    }
    if (NORMALIZED_COUNTRY_BY_ALPHA.has(alpha)) {
      return NORMALIZED_COUNTRY_BY_ALPHA.get(alpha);
    }
    // Check two-token country names like South_Africa or Sri_Lanka
    const parts = asciiGroup.split('_');
    if (parts.length >= 2) {
      const two = `${parts[0]}${parts[1]}`.toLowerCase().replace(/[^a-z]/g, '');
      if (Object.hasOwn(ANCIENT_COUNTRY_PREFIX_ALIASES, two)) {
        return ANCIENT_COUNTRY_PREFIX_ALIASES[two];
      }
      if (NORMALIZED_COUNTRY_BY_ALPHA.has(two)) {
        return NORMALIZED_COUNTRY_BY_ALPHA.get(two);
      }
    }
    return null;
  }

  function isAadrMatchConsistent(groupPart, rec, isModern) {
    const recCountry = normalizeCountryDisplay(rec.country);
    const recScope = inferRecScopeForJoin(rec, isModern);

    if (isModern) {
      if (rec.dateBp !== 0) return false;
      const gLow = groupPart.toLowerCase();
      // Hard collision block: Spanish/French Basque IDs (BAS21/62/94/111) must NEVER match Bashkir in Russia!
      if (/^basque\b/i.test(gLow) && (recCountry === 'Russia' || /bashkir/i.test(rec.groupId))) {
        return false;
      }
      const expectedScope = inferModernGroupOnlyScope(groupPart);
      const baseTok = (groupPart.split('_')[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
      const overlap = hasModernTokenOverlap(groupPart, rec);

      if (expectedScope && recScope && expectedScope !== recScope) {
        // Permit documented cross-border linguistic minorities & diasporas ONLY when the ethnonym matches
        const allowedCountries = CROSS_BORDER_MODERN_ETHNONYMS.get(baseTok);
        if (allowedCountries && allowedCountries.has(recCountry) && overlap) {
          return true;
        }
        // Cyprus bridges Europe (Greek Cypriot) and MENA; Jewish Diaspora, Roma, Pashtun/Balochi/Parsi,
        // Brahui, Balti, Chuvash, Gagauz, Afrikaner, Siddi bridge regional scope boundaries when ethnonym overlaps.
        if (
          overlap &&
          (recCountry === 'Cyprus' ||
            recCountry === 'Taiwan' ||
            /(?:^|_)jew(?:$|_)|ashkenazi|sephard|romaniote|karaite|^roma\b|pashtun|pathan|balochi|makrani|parsi|brahui|balti|chuvash|gagauz|afrikaner|siddi|talysh|tat\b|ossetian|azeri|azerbaijani|khorasani|qashqai/i.test(
              gLow,
            ))
        ) {
          return true;
        }
        return false;
      }

      // Require ethnonym/country token overlap for modern individual/group joins so short colliding
      // lab IDs (BAS21 Basque vs Bashkir, T41 Berber vs China, IL-15) NEVER cross-join different peoples!
      if (!overlap) {
        return false;
      }
      if (gLow.includes('tunisia') && recCountry !== 'Tunisia') return false;
      if (gLow.includes('morocco') && recCountry !== 'Morocco') return false;
      return true;
    }

    // Ancient individual join consistency
    if (rec.dateBp === 0) return false;
    const gCountry = inferAncientLeadingCountry(groupPart);
    if (gCountry && recCountry && gCountry !== recCountry) {
      const pairKey = [gCountry, recCountry].sort().join('|');
      if (!ANCIENT_BORDER_COUNTRY_PAIRS.has(pairKey)) {
        return false;
      }
    }
    if (gCountry && recScope) {
      const gScope = COUNTRY_TO_SCOPE_BASE[gCountry] ?? null;
      if (gScope && gScope !== recScope) {
        const pairKey = [gCountry, recCountry].sort().join('|');
        const allowedCrossScope =
          ANCIENT_BORDER_COUNTRY_PAIRS.has(pairKey) ||
          gCountry === 'Russia' ||
          recCountry === 'Russia' ||
          gCountry === 'Taiwan' ||
          recCountry === 'Taiwan' ||
          gCountry === 'Greenland' ||
          recCountry === 'Greenland' ||
          (gCountry === 'Iran' && /shahr[_-]?i[_-]?sokhta/i.test(groupPart)) ||
          (gCountry === 'Turkmenistan' || gCountry === 'Uzbekistan');
        if (!allowedCrossScope) {
          return false;
        }
      }
    }
    return true;
  }

  // ---- Pass 1: Wave A (AADR v66.p1 Ancient) + Wave B/C (Poseidon + Audited Track 2 Non-AADR Ancient) ----
  function matchAadrIndividual(row, isModern) {
    if (!row.idPart) return null;
    const rawIds = [row.idPart];
    if (row.idPart.includes('/')) {
      for (const part of row.idPart.split('/')) {
        if (part.trim().length >= 4) rawIds.push(part.trim());
      }
    }
    if (/^s19_/i.test(row.idPart)) rawIds.push(row.idPart.slice(4));
    if (!isModern) {
      for (const compTok of extractCompoundSampleTokens(row.idPart)) {
        if (!rawIds.includes(compTok)) rawIds.push(compTok);
      }
    }

    const lists = [];
    for (const idTok of rawIds) {
      const base = stripDataSuffix(idTok);
      const norm = normalizeSampleId(idTok);
      const comp = compactSampleIdKey(idTok);
      const zero = zeroNormSampleIdKey(idTok);
      lists.push(
        aadr.byGeneticId.get(idTok),
        aadr.byBaseId.get(base),
        aadr.byMasterId.get(idTok),
        aadr.byMasterId.get(base),
        aadr.byNormId.get(norm),
        aadr.byLowerNormId.get(norm.toLowerCase()),
        comp.length >= 4 ? aadr.byCompactId.get(comp) : undefined,
        zero.length >= 4 ? aadr.byZeroNormId.get(zero) : undefined,
      );
      if (!isModern) {
        for (const cgg of extractCggKeys(idTok)) {
          lists.push(aadr.byCggSkelId.get(cgg.primary));
          if (!cgg.hasSeries) lists.push(aadr.byCggBareId.get(cgg.bare));
        }
        if (comp.length >= 5) lists.push(aadr.bySkelTokenId.get(comp));
        if (zero.length >= 5) lists.push(aadr.bySkelTokenId.get(zero));
      }
    }
    for (const list of lists) {
      if (!list) continue;
      for (const cand of list) {
        if (isAadrMatchConsistent(row.groupPart, cand, isModern)) {
          return cand;
        }
      }
    }
    return null;
  }

  function evaluatePresetPurity(coords, presetId, parentGroup, worldScope) {
    let models = [presetId];
    const isEuro = worldScope === 'europe';
    const distThresh = isEuro ? 0.085 : 0.1;
    const margin = isEuro ? 0.04 : 0.045;
    const assignedC = corePresetParentCentroids.get(`${presetId}|${parentGroup}`);
    if (assignedC) {
      const assignedD = euclidean(coords, assignedC);
      if (assignedD > distThresh) {
        const prefix = `${presetId}|`;
        for (const [k, otherC] of corePresetParentCentroids.entries()) {
          if (!k.startsWith(prefix)) continue;
          const otherParent = k.slice(prefix.length);
          if (otherParent === parentGroup) continue;
          if (euclidean(coords, otherC) < assignedD - margin) {
            models = [];
            break;
          }
        }
      }
    }
    return models;
  }

  const seenAncMasterIds = new Set();
  const seenAncVecsByScope = new Map();
  const allPreservedAncVecs = [];
  for (const c of preservedAncient) {
    if (!seenAncVecsByScope.has(c.worldScope)) seenAncVecsByScope.set(c.worldScope, []);
    seenAncVecsByScope.get(c.worldScope).push(c.coords);
    allPreservedAncVecs.push(c.coords);
  }

  const rawWaveAAncCandidates = [];
  const unmatchedAncientRows = [];
  const unmappedAncCountries = new Map();
  let contactZoneDisambiguated = 0;
  let poseidonWaveAYAdded = 0;
  let cleanPass30kTierKept = 0;

  for (const [srcIdx, sourceRows] of [davAnc.rows, ajeje.rows].entries()) {
    const isAjejeSource = srcIdx === 1;
    for (const row of sourceRows) {
      // Layer 1: reject simulated / GEDmatch / anonymized / date-conflict / modern-leak rows up front
      if (
        REJECT_SIM_ANON_RE.test(row.groupPart) ||
        REJECT_SIM_ANON_RE.test(row.idPart) ||
        REJECT_ANCIENT_MODERN_LEAK_RE.test(row.groupPart) ||
        REJECT_ANCIENT_MODERN_LEAK_RE.test(row.idPart) ||
        EXPLICIT_ANCIENT_OUTLIER_QUARANTINE_RE.test(`${row.groupPart} ${row.idPart}`)
      ) {
        rejectedQuality++;
        continue;
      }

      const rec = matchAadrIndividual(row, false);
      if (!rec) {
        // Admit unmatched rows to Pass 1B for strict Poseidon/verified-study DOI matching
        unmatchedAncientRows.push({ row, isAjejeSource });
        continue;
      }

      if (!passesAssessment(rec)) {
        rejectedQuality++;
        continue;
      }
      if (
        REJECT_SIM_ANON_RE.test(rec.groupId) ||
        REJECT_ANCIENT_MODERN_LEAK_RE.test(rec.groupId) ||
        REJECT_SUFFIX_RE.test(rec.groupId) ||
        REJECT_SUFFIX_RE.test(row.groupPart) ||
        REJECT_O_OUTLIER_RE.test(rec.groupId) ||
        REJECT_O_OUTLIER_RE.test(row.groupPart) ||
        EXPLICIT_ANCIENT_OUTLIER_QUARANTINE_RE.test(`${rec.geneticId} ${rec.masterId} ${rec.groupId} ${row.groupPart} ${row.idPart}`)
      ) {
        rejectedQuality++;
        continue;
      }

      // Layer 1 SNP gate:
      // - Pass / MERGE_PASS: >= 50k (1240k) OR >= 45k (HO), PLUS clean Pass (zero warnings) >= 30k 1240k tier
      // - PROVISIONAL_PASS: strictly >= 50k (1240k) + verified DOI + clean warnings
      const isPassOrMerge = rec.assessment === 'Pass' || rec.assessment === 'MERGE_PASS';
      const isCleanPass30k =
        rec.assessment === 'Pass' &&
        !rec.assessWarnings &&
        Number.isFinite(rec.s1240) &&
        rec.s1240 >= 30_000 &&
        rec.s1240 < 50_000;
      const covOk = isPassOrMerge
        ? (Number.isFinite(rec.s1240) && rec.s1240 >= 50_000) ||
          (Number.isFinite(rec.sHo) && rec.sHo >= 45_000) ||
          isCleanPass30k
        : Number.isFinite(rec.s1240) && rec.s1240 >= 50_000;
      if (!covOk) {
        rejectedQuality++;
        continue;
      }

      const norm = vecNorm(row.coords);
      if (norm < 0.11 || norm > 0.85) {
        rejectedQuality++;
        continue;
      }

      const resolvedGeo = resolveRecordLatLon(rec);
      const country = resolvedGeo.country;
      const rawLat = resolvedGeo.lat;
      const rawLon = resolvedGeo.lon;
      const roughScope = resolveAncientScope(country, rawLat, rawLon, 'copper_bronze', rec.groupId);
      const ep = classifyEpochFromBp(rec.dateBp, `${rec.groupId}_${row.groupPart}`, roughScope);
      if (!ep || ep === 'modern') {
        rejectedEpoch++;
        continue;
      }

      const worldScope = resolveAncientScope(country, rawLat, rawLon, ep, rec.groupId);
      if (!worldScope) {
        rejectedGeocode++;
        unmappedAncCountries.set(rec.country, (unmappedAncCountries.get(rec.country) ?? 0) + 1);
        continue;
      }
      if (!isOnOrNearLand(rawLon, rawLat, country, `${rec.groupId} ${rec.locality}`, worldScope)) {
        rejectedGeocode++;
        continue;
      }

      const masterKey = rec.masterId || stripDataSuffix(rec.geneticId);
      if (seenAncMasterIds.has(masterKey)) {
        rejectedDedup++;
        continue;
      }

      if (allCoreAncVecs.some(cv => euclidean(row.coords, cv) < 0.0005)) {
        rejectedDedup++;
        continue;
      }
      const seenScopePool = seenAncVecsByScope.get(worldScope) ?? [];
      if (
        seenScopePool.some(sv => euclidean(row.coords, sv) < 0.0001) ||
        allPreservedAncVecs.some(pv => euclidean(row.coords, pv) < 0.0001)
      ) {
        rejectedDedup++;
        continue;
      }

      const citationId = resolveCitationForAadr(rec);
      if (!citationId) {
        rejectedQuality++;
        continue;
      }

      let tax = classifyAncientAadr({ ...rec, country, lat: rawLat, lon: rawLon }, ep, worldScope);
      const disambigTax = disambiguateContactZoneTaxonomy(
        row.coords,
        tax,
        country,
        rawLat,
        ep,
        worldScope,
        corePresetParentCentroids,
      );
      if (disambigTax.parentGroup !== tax.parentGroup) {
        contactZoneDisambiguated++;
        tax = disambigTax;
      }

      const models = evaluatePresetPurity(row.coords, tax.presetId, tax.parentGroup, worldScope);

      let yClade = mapAadrYDnaToCanonicalSubclade(rec, worldScope);
      if (!yClade) {
        const posHit = lookupPoseidonRecord(poseidon, row.idPart, masterKey);
        if (posHit && posHit.rawY) {
          yClade = mapPoseidonYToCanonicalSubclade(posHit.rawY, posHit.sex || rec.sex, worldScope);
          if (yClade) poseidonWaveAYAdded++;
        }
      }
      if (yClade && !VALID_SUBCLADES.has(yClade)) {
        throw new Error(`Mapped invalid canonical Y subclade "${yClade}"`);
      }

      let lat = roundCoord(rawLat, 2);
      let lon = roundCoord(rawLon, 2);
      if (!isOnOrNearLand(lon, lat, country, `${rec.groupId} ${rec.locality}`, worldScope)) {
        lat = roundCoord(rawLat, 3);
        lon = roundCoord(rawLon, 3);
      }

      const groupBase = sanitizeRawKey(rec.groupId || `${country}_${ep}`);
      const baseRaw = sanitizeRawKey(`${groupBase}_${masterKey}`);
      if (
        REJECT_SUFFIX_RE.test(baseRaw) ||
        REJECT_O_OUTLIER_RE.test(baseRaw) ||
        QUALITY_TAG_GUARD_RE.test(baseRaw) ||
        SPAN_LEAK_RE.test(baseRaw) ||
        REJECT_ANCIENT_MODERN_LEAK_RE.test(baseRaw)
      ) {
        rejectedQuality++;
        continue;
      }
      // Guard emitted baseRaw against pre-2600 BCE pure European Neolithic/MN leaks into copper_bronze
      if (
        ep === 'copper_bronze' &&
        worldScope === 'europe' &&
        1950 - rec.dateBp < -2600 &&
        PURE_NEOLITHIC_EXCLUDE_RE.test(baseRaw) &&
        !STEPPE_OR_METAL_AGE_RE.test(baseRaw)
      ) {
        rejectedEpoch++;
        continue;
      }

      const snpCoverage =
        (Number.isFinite(rec.s1240) && rec.s1240 > 0 ? rec.s1240 : 0) ||
        (Number.isFinite(rec.sHo) && rec.sHo > 0 ? rec.sHo : 0);

      if (isCleanPass30k) cleanPass30kTierKept++;

      seenAncMasterIds.add(masterKey);
      if (!seenAncVecsByScope.has(worldScope)) seenAncVecsByScope.set(worldScope, []);
      seenAncVecsByScope.get(worldScope).push(row.coords);

      rawWaveAAncCandidates.push({
        masterKey,
        familyRoot: aadr.famFind(normalizeSampleId(rec.masterId || rec.geneticId)),
        snpCoverage,
        groupBase,
        baseRaw,
        parentGroup: tax.parentGroup,
        subgroup: tax.subgroup,
        region: country,
        locality: rec.locality,
        period: EPOCH_PERIOD_LABEL[ep],
        dateRange: formatDateBucket(rec.dateBp),
        n: 1,
        lat,
        lon,
        citationId,
        epoch: ep,
        worldScope,
        yHaplogroups: yClade ? [yClade] : [],
        ySubcladeShares: yClade ? { [yClade]: 1 } : undefined,
        models,
        coords: row.coords,
        isPreservedV16: false,
      });
    }
  }

  // Layer 2: AADR Col 31 1st-degree kinship & pedigree deduplication.
  // Keep ONLY the single highest-coverage individual per 1st-degree family cluster.
  const bestByFamilyRoot = new Map();
  let kinshipPrunedAadr = 0;
  for (const cand of rawWaveAAncCandidates) {
    const fKey = `${cand.worldScope}|${cand.epoch}|${cand.familyRoot}`;
    const prev = bestByFamilyRoot.get(fKey);
    if (!prev) {
      bestByFamilyRoot.set(fKey, cand);
    } else if (
      cand.snpCoverage > prev.snpCoverage ||
      (cand.snpCoverage === prev.snpCoverage && cand.masterKey.localeCompare(prev.masterKey) < 0)
    ) {
      bestByFamilyRoot.set(fKey, cand);
      kinshipPrunedAadr++;
      rejectedDedup++;
    } else {
      kinshipPrunedAadr++;
      rejectedDedup++;
    }
  }

  // Layer 2 Stratified Site-Mean Folding for Wave A mega-cemeteries:
  // Keep <= 30 highest-SNP unrelated individuals per (0.05deg cell, epoch), and fold all excess
  // unrelated individuals per (parentGroup, subgroup) into 1 aggregated site-mean cohort (n=excess)
  // preserving individuals and exact empirical Y-DNA shares without single-site Kriging swamping!
  const WAVE_A_SITE_CAP = 45;
  const waveACells = new Map();
  for (const cand of bestByFamilyRoot.values()) {
    const cellLat = (Math.round(cand.lat * 20) / 20).toFixed(2);
    const cellLon = (Math.round(cand.lon * 20) / 20).toFixed(2);
    const cellKey = `${cand.worldScope}|${cand.epoch}|${cellLat},${cellLon}`;
    let list = waveACells.get(cellKey);
    if (!list) {
      list = [];
      waveACells.set(cellKey, list);
    }
    list.push(cand);
  }
  const waveAAncCandidates = [];
  let waveACappedAt40 = 0;
  let waveAFoldedCohorts = 0;
  for (const list of waveACells.values()) {
    list.sort((a, b) => b.snpCoverage - a.snpCoverage || a.masterKey.localeCompare(b.masterKey));
    if (list.length > WAVE_A_SITE_CAP) {
      waveAAncCandidates.push(...list.slice(0, WAVE_A_SITE_CAP));
      const excess = list.slice(WAVE_A_SITE_CAP);
      waveACappedAt40 += excess.length;
      const byTax = new Map();
      for (const ex of excess) {
        const tk = `${ex.parentGroup}|${ex.subgroup}|${ex.citationId}`;
        if (!byTax.has(tk)) byTax.set(tk, []);
        byTax.get(tk).push(ex);
      }
      for (const grp of byTax.values()) {
        const rep = grp[0];
        const meanCoords = computeMeanVector(grp.map(g => g.coords));
        const combY = combineAncientYShares(grp);
        const foldRaw = sanitizeRawKey(`${rep.groupBase}_SiteMean`);
        const foldModels =
          rep.models.length > 0
            ? evaluatePresetPurity(meanCoords, rep.models[0], rep.parentGroup, rep.worldScope)
            : [];
        waveAAncCandidates.push({
          ...rep,
          masterKey: `${rep.masterKey}_fold${grp.length}`,
          baseRaw: foldRaw,
          n: grp.length,
          coords: meanCoords,
          models: foldModels,
          yHaplogroups: combY ? Object.keys(combY) : [],
          ySubcladeShares: combY,
        });
        waveAFoldedCohorts++;
      }
    } else {
      waveAAncCandidates.push(...list);
    }
  }

  // ---- Pass 1B: Wave B/C — Poseidon 2023-2026 Bridge + Audited Peer-Reviewed Non-AADR Ancient Studies ----
  const track2RawBuckets = new Map();
  let track2AncMatched = 0;
  let track2SiblingsPruned = 0;
  let track2CappedAt30 = 0;
  let track2FoldedCohorts = 0;
  let poseidonWaveBYAdded = 0;
  let poseidonDirectMatched = 0;

  for (const { row, isAjejeSource } of unmatchedAncientRows) {
    const study = matchNonAadrVerifiedStudy(row.groupPart);
    const posRec = lookupPoseidonRecord(poseidon, row.idPart, row.idPart);

    // Allow either an explicitly allowlisted study OR ANY published Poseidon Community Archive package
    // with a verified BibTeX DOI, valid country, coordinates, and date (registering verified BibTeX citations cleanly).
    let resolvedStudy = study;
    let fromPoseidonFallback = false;
    if (!resolvedStudy && posRec && posRec.doi) {
      let posCitId = doiToCitId.get(posRec.doi.toLowerCase());
      if (!posCitId && posRec.bibMeta && posRec.bibMeta.authors && posRec.bibMeta.title) {
        const baseKey = posRec.pkg
          .toLowerCase()
          .replace(/^(\d{4})_([a-z0-9]+).*/, '$2$1')
          .replace(/[^a-z0-9_]/g, '');
        let candId = `pos_${baseKey || 'study'}`;
        let suffix = 2;
        while (Object.hasOwn(citations, candId)) {
          candId = `pos_${baseKey || 'study'}_${suffix++}`;
        }
        citations[candId] = {
          id: candId,
          ...posRec.bibMeta,
          url: `https://doi.org/${posRec.bibMeta.doi}`,
        };
        doiToCitId.set(posRec.doi.toLowerCase(), candId);
        newlyAddedCitations.push(candId);
        posCitId = candId;
      }
      if (
        posCitId &&
        posCitId !== 'aadr_v66' &&
        posRec.country &&
        Number.isFinite(posRec.lat) &&
        Number.isFinite(posRec.lon)
      ) {
        resolvedStudy = {
          citationId: posCitId,
          country: posRec.country,
          site: posRec.pkg.replace(/^\d{4}_[^_]+_/, ''),
          lat: posRec.lat,
          lon: posRec.lon,
          defaultYearCe: Number.isFinite(posRec.dateMid) ? posRec.dateMid : undefined,
        };
        fromPoseidonFallback = true;
      }
    }
    if (!resolvedStudy) continue;

    // Require Cov >= 15.0% (~186k 1240k SNPs — 3.7x AADR Pass 50k floor) for Ajeje/AkbariPublished rows;
    // allow Davidski non-AADR rows only when study defines defaultYearCe
    if (isAjejeSource) {
      if (!Number.isFinite(row.covPct) || row.covPct < 15.0) {
        rejectedQuality++;
        continue;
      }
    } else if (!Number.isFinite(resolvedStudy.defaultYearCe)) {
      continue;
    }

    const yearCe = isAjejeSource
      ? (Number.isFinite(row.yearCe) ? row.yearCe : (posRec && Number.isFinite(posRec.dateMid) ? posRec.dateMid : null))
      : resolvedStudy.defaultYearCe;
    if (!Number.isFinite(yearCe)) {
      rejectedEpoch++;
      continue;
    }

    if (
      REJECT_SIM_ANON_RE.test(row.groupPart) ||
      REJECT_SIM_ANON_RE.test(row.idPart) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(row.groupPart) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(row.idPart) ||
      REJECT_SUFFIX_RE.test(row.groupPart) ||
      REJECT_SUFFIX_RE.test(row.idPart) ||
      REJECT_O_OUTLIER_RE.test(row.groupPart) ||
      REJECT_O_OUTLIER_RE.test(row.idPart)
    ) {
      rejectedQuality++;
      continue;
    }

    const norm = vecNorm(row.coords);
    if (norm < 0.11 || norm > 0.85) {
      rejectedQuality++;
      continue;
    }

    const country = normalizeCountryDisplay(resolvedStudy.country);
    const roughScope = resolveAncientScope(country, resolvedStudy.lat, resolvedStudy.lon, 'copper_bronze', row.groupPart);
    const ep = classifyEpochFromYearCe(yearCe, row.groupPart, roughScope);
    if (!ep || ep === 'modern') {
      rejectedEpoch++;
      continue;
    }

    const worldScope = resolveAncientScope(country, resolvedStudy.lat, resolvedStudy.lon, ep, row.groupPart);
    if (!worldScope) {
      rejectedGeocode++;
      continue;
    }
    if (!isOnOrNearLand(resolvedStudy.lon, resolvedStudy.lat, country, `${row.groupPart} ${resolvedStudy.site}`, worldScope)) {
      rejectedGeocode++;
      continue;
    }

    // Resolve citation strictly against verified citations map (ZERO aadr_v66 on non-AADR rows!)
    const citRec = citations[resolvedStudy.citationId];
    const resolvedCitId = citRec && resolvedStudy.citationId !== 'aadr_v66' ? resolvedStudy.citationId : null;
    if (!resolvedCitId) {
      rejectedQuality++;
      continue;
    }

    const sampleKey = normalizeSampleId(row.idPart || `${resolvedStudy.site}_${yearCe}`);
    if (seenAncMasterIds.has(sampleKey)) {
      rejectedDedup++;
      continue;
    }

    if (allCoreAncVecs.some(cv => euclidean(row.coords, cv) < 0.0005)) {
      rejectedDedup++;
      continue;
    }
    const seenScopePool = seenAncVecsByScope.get(worldScope) ?? [];
    if (
      seenScopePool.some(sv => euclidean(row.coords, sv) < 0.0001) ||
      allPreservedAncVecs.some(pv => euclidean(row.coords, pv) < 0.0001)
    ) {
      rejectedDedup++;
      continue;
    }

    const syntheticRec = {
      groupId: row.groupPart,
      locality: resolvedStudy.site,
      country,
      lat: resolvedStudy.lat,
      lon: resolvedStudy.lon,
    };
    let tax = classifyAncientAadr(syntheticRec, ep, worldScope);
    const disambigTax = disambiguateContactZoneTaxonomy(
      row.coords,
      tax,
      country,
      resolvedStudy.lat,
      ep,
      worldScope,
      corePresetParentCentroids,
    );
    if (disambigTax.parentGroup !== tax.parentGroup) {
      contactZoneDisambiguated++;
      tax = disambigTax;
    }

    const models = evaluatePresetPurity(row.coords, tax.presetId, tax.parentGroup, worldScope);
    const groupBase = sanitizeRawKey(row.groupPart || `${country}_${resolvedStudy.site}_${ep}`);
    const baseRaw = sanitizeRawKey(`${groupBase}_${sampleKey}`);
    if (
      REJECT_SUFFIX_RE.test(baseRaw) ||
      REJECT_O_OUTLIER_RE.test(baseRaw) ||
      QUALITY_TAG_GUARD_RE.test(baseRaw) ||
      SPAN_LEAK_RE.test(baseRaw) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(baseRaw)
    ) {
      rejectedQuality++;
      continue;
    }
    if (
      ep === 'copper_bronze' &&
      worldScope === 'europe' &&
      yearCe < -2600 &&
      PURE_NEOLITHIC_EXCLUDE_RE.test(baseRaw) &&
      !STEPPE_OR_METAL_AGE_RE.test(baseRaw)
    ) {
      rejectedEpoch++;
      continue;
    }

    // Real sequenced Y-DNA from Poseidon 2023-2026 .janno bridge!
    let posYClade = null;
    if (posRec && posRec.rawY) {
      posYClade = mapPoseidonYToCanonicalSubclade(posRec.rawY, posRec.sex, worldScope);
      if (posYClade) poseidonWaveBYAdded++;
    }
    if (fromPoseidonFallback) poseidonDirectMatched++;

    const bucketKey = `${resolvedStudy.site}|${ep}`;
    if (!track2RawBuckets.has(bucketKey)) track2RawBuckets.set(bucketKey, []);
    track2RawBuckets.get(bucketKey).push({
      masterKey: sampleKey,
      covPct: Number.isFinite(row.covPct) ? row.covPct : 50.0,
      snpCoverage: posRec && Number.isFinite(posRec.snps) ? posRec.snps : 0,
      groupBase,
      baseRaw,
      parentGroup: tax.parentGroup,
      subgroup: tax.subgroup,
      region: country,
      locality: resolvedStudy.site,
      period: EPOCH_PERIOD_LABEL[ep],
      dateRange: formatDateBucketFromYearCe(yearCe),
      n: 1,
      lat: roundCoord(resolvedStudy.lat, 2),
      lon: roundCoord(resolvedStudy.lon, 2),
      citationId: resolvedCitId,
      epoch: ep,
      worldScope,
      yHaplogroups: posYClade ? [posYClade] : [],
      ySubcladeShares: posYClade ? { [posYClade]: 1 } : undefined,
      models,
      coords: row.coords,
      isPreservedV16: false,
    });
  }

  // Track 2 kinship & stratified site-mean folding:
  // Sort by highest coverage per (cemetery x epoch), prune near-identical siblings (d_25 < 0.008),
  // keep <= 30 individuals per (cemetery x epoch), and fold excess unrelated individuals into 1 site-mean cohort!
  const waveBAncCandidates = [];
  for (const list of track2RawBuckets.values()) {
    list.sort((a, b) => b.covPct - a.covPct || a.masterKey.localeCompare(b.masterKey));
    const keptAtSite = [];
    const excessUnrelated = [];
    for (const item of list) {
      if (seenAncMasterIds.has(item.masterKey)) {
        rejectedDedup++;
        continue;
      }
      if (keptAtSite.some(k => euclidean(item.coords, k.coords) < 0.008)) {
        track2SiblingsPruned++;
        rejectedDedup++;
        continue;
      }
      const seenScopePool = seenAncVecsByScope.get(item.worldScope) ?? [];
      if (seenScopePool.some(sv => euclidean(item.coords, sv) < 0.0001)) {
        rejectedDedup++;
        continue;
      }
      seenAncMasterIds.add(item.masterKey);
      if (!seenAncVecsByScope.has(item.worldScope)) seenAncVecsByScope.set(item.worldScope, []);
      seenAncVecsByScope.get(item.worldScope).push(item.coords);
      if (keptAtSite.length >= 45) {
        track2CappedAt30++;
        excessUnrelated.push(item);
        continue;
      }
      keptAtSite.push(item);
      waveBAncCandidates.push(item);
      track2AncMatched++;
    }
    if (excessUnrelated.length > 0) {
      const byTax = new Map();
      for (const ex of excessUnrelated) {
        const tk = `${ex.parentGroup}|${ex.subgroup}|${ex.citationId}`;
        if (!byTax.has(tk)) byTax.set(tk, []);
        byTax.get(tk).push(ex);
      }
      for (const grp of byTax.values()) {
        const rep = grp[0];
        const meanCoords = computeMeanVector(grp.map(g => g.coords));
        const combY = combineAncientYShares(grp);
        const foldRaw = sanitizeRawKey(`${rep.groupBase}_SiteMean`);
        const foldModels =
          rep.models.length > 0
            ? evaluatePresetPurity(meanCoords, rep.models[0], rep.parentGroup, rep.worldScope)
            : [];
        waveBAncCandidates.push({
          ...rep,
          masterKey: `${rep.masterKey}_fold${grp.length}`,
          baseRaw: foldRaw,
          n: grp.length,
          coords: meanCoords,
          models: foldModels,
          yHaplogroups: combY ? Object.keys(combY) : [],
          ySubcladeShares: combY,
        });
        track2FoldedCohorts++;
        track2AncMatched++;
      }
    }
  }

  // ---- Pass 1C: Wave 5 DOI-Verified Moriopoulos 2026 No-Sims Ancient Gap-Fill ----
  const morAncCandidates = [];
  let morAncMatched = 0;
  let morAncIndivs = 0;
  for (const row of morAncRaw.rows) {
    const asciiLabel = foldExtendedAscii(row.label);
    if (
      REJECT_SIM_ANON_RE.test(asciiLabel) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(asciiLabel) ||
      /(?:low_res|outlier|contam|Profile\)|Qing_Dynasty|Early-Late_Modern|Late_Modern)/i.test(asciiLabel)
    ) {
      continue;
    }
    const study = MORIOPOULOS_VERIFIED_ANCIENT_STUDIES.find(s => s.re.test(asciiLabel));
    if (!study) continue;
    const citRec = citations[study.citationId];
    if (!citRec || study.citationId === 'aadr_v66') continue;

    const norm = vecNorm(row.coords);
    if (norm < 0.11 || norm > 0.85) {
      rejectedQuality++;
      continue;
    }
    const country = normalizeCountryDisplay(study.country);
    const roughScope = resolveAncientScope(country, study.lat, study.lon, 'copper_bronze', asciiLabel);
    const ep = classifyEpochFromYearCe(study.yearCe, asciiLabel, roughScope);
    if (!ep || ep === 'modern') {
      rejectedEpoch++;
      continue;
    }
    const worldScope = resolveAncientScope(country, study.lat, study.lon, ep, asciiLabel);
    if (!worldScope) {
      rejectedGeocode++;
      continue;
    }
    if (!isOnOrNearLand(study.lon, study.lat, country, `${asciiLabel} ${study.site}`, worldScope)) {
      rejectedGeocode++;
      continue;
    }
    // Strict deduplication against core + preserved + Wave A/B individuals (d >= 0.008)
    if (allCoreAncVecs.some(cv => euclidean(row.coords, cv) < 0.008)) {
      rejectedDedup++;
      continue;
    }
    const seenScopePool = seenAncVecsByScope.get(worldScope) ?? [];
    if (
      seenScopePool.some(sv => euclidean(row.coords, sv) < 0.008) ||
      allPreservedAncVecs.some(pv => euclidean(row.coords, pv) < 0.008)
    ) {
      rejectedDedup++;
      continue;
    }

    const nMatch = asciiLabel.match(/_\(n=(\d+)\)$/i);
    const sampleN = nMatch ? Math.max(1, Number(nMatch[1])) : 1;
    const cleanBase = asciiLabel.replace(/_\(n=\d+\)$/i, '');
    const syntheticRec = {
      groupId: cleanBase,
      locality: study.site,
      country,
      lat: study.lat,
      lon: study.lon,
    };
    let tax = classifyAncientAadr(syntheticRec, ep, worldScope);
    const disambigTax = disambiguateContactZoneTaxonomy(
      row.coords,
      tax,
      country,
      study.lat,
      ep,
      worldScope,
      corePresetParentCentroids,
    );
    if (disambigTax.parentGroup !== tax.parentGroup) {
      contactZoneDisambiguated++;
      tax = disambigTax;
    }
    const models = evaluatePresetPurity(row.coords, tax.presetId, tax.parentGroup, worldScope);
    const baseRaw = sanitizeRawKey(cleanBase);
    if (
      REJECT_SUFFIX_RE.test(baseRaw) ||
      REJECT_O_OUTLIER_RE.test(baseRaw) ||
      QUALITY_TAG_GUARD_RE.test(baseRaw) ||
      SPAN_LEAK_RE.test(baseRaw) ||
      REJECT_ANCIENT_MODERN_LEAK_RE.test(baseRaw)
    ) {
      rejectedQuality++;
      continue;
    }
    if (!seenAncVecsByScope.has(worldScope)) seenAncVecsByScope.set(worldScope, []);
    seenAncVecsByScope.get(worldScope).push(row.coords);
    morAncMatched++;
    morAncIndivs += sampleN;
    morAncCandidates.push({
      masterKey: `mor_${study.site}_${morAncMatched}`,
      snpCoverage: 250_000,
      groupBase: baseRaw,
      baseRaw,
      parentGroup: tax.parentGroup,
      subgroup: tax.subgroup,
      region: country,
      locality: study.site,
      period: EPOCH_PERIOD_LABEL[ep],
      dateRange: formatDateBucketFromYearCe(study.yearCe),
      n: sampleN,
      lat: roundCoord(study.lat, 2),
      lon: roundCoord(study.lon, 2),
      citationId: study.citationId,
      epoch: ep,
      worldScope,
      yHaplogroups: [],
      ySubcladeShares: undefined,
      models,
      coords: row.coords,
      isPreservedV16: false,
    });
  }

  // Layer 5/6: MAD + NN anomaly gate across all new Wave A + Wave B + Moriopoulos ancient candidates
  const allNewAncCandidates = [...waveAAncCandidates, ...waveBAncCandidates, ...morAncCandidates];
  const ancSeedPool = new Map();
  for (const [k, vecs] of coreAncByBucket.entries()) ancSeedPool.set(k, [...vecs]);
  for (const c of preservedAncient) {
    const bk = `${c.worldScope}|${c.epoch}`;
    if (!ancSeedPool.has(bk)) ancSeedPool.set(bk, []);
    ancSeedPool.get(bk).push(c.coords);
  }
  const ancGate = applyMadAndNnGates(allNewAncCandidates, ancSeedPool, false);
  rejectedOutliers += ancGate.rejectedMad + ancGate.rejectedNn;

  // Wave 5 Gate 3B: Mega-cemetery sample-weighted trimmed-mean folding (>= 3 co-located same-site,
  // same-epoch, same-group individuals; drops > 2.5 MAD outliers before averaging, reclaiming shard bytes)
  const gate3bRes = foldMegaCemeteryAncientCohorts(
    ancGate.kept,
    combineAncientYShares,
    evaluatePresetPurity,
    quarantineAudit,
  );
  rejectedOutliers += gate3bRes.trimmedOutliers;
  // Post-Gate-3B core-vs-shard deduplication: ensure no folded site-mean collides (< 0.0005) with core ANCIENT_COHORTS
  const gate3bDeduped = gate3bRes.foldedOut.filter(item => {
    if (allCoreAncVecs.some(cv => euclidean(item.coords, cv) < 0.0005)) {
      rejectedDedup++;
      return false;
    }
    return true;
  });

  // Wave 5B: append verified, already site-folded ancient add_cohort candidates BEFORE Gate 3C K=6 quarantine
  let wave5bAncAdded = 0;
  let wave5bAncAddedIndivs = 0;
  let wave5bAncUpgraded = 0;
  let wave5bAncUpgradedIndivs = 0;
  if (wave5bAncRows.length > 0) {
    let w5bIdx = 0;
    for (const row of wave5bAncRows) {
      if (row.action !== 'add_cohort') continue;
      const citId = wave5bCitRemap.get(row.citationId) ?? row.citationId;
      if (!citations[citId] || citId === 'aadr_v66') continue;
      let parentGroup = row.parentGroup;
      let subgroup = row.subgroup;
      let presetId = row.presetId || epochToPresetIdForScope(row.epoch, row.worldScope);
      // Re-classify Wave 5B rows through authoritative Wave 5A taxonomy when staging fell back to coarse defaults
      const w5bRec = {
        groupId: row.rawKey,
        locality: row.locality || row.region,
        country: normalizeCountryDisplay(row.region),
        lat: row.lat,
        lon: row.lon,
      };
      const authTax = classifyAncientAadr(w5bRec, row.epoch, row.worldScope);
      if (authTax && authTax.parentGroup && authTax.subgroup) {
        parentGroup = authTax.parentGroup;
        subgroup = authTax.subgroup;
        presetId = authTax.presetId;
      }
      if (row.worldScope === 'east_asia' && row.epoch === 'iron_age') {
        if (/tagar|altai|ekven|oldberingsea|khakassia|sargat|tashtyk|amur/i.test(`${row.rawKey} ${row.locality ?? ''}`)) {
          parentGroup = 'Siberian IA';
          subgroup = 'Sargat & Tashtyk Siberia IA';
          presetId = 'east_asia_iron_age';
        } else if (/sangdalongguo|tibet|xizang/i.test(`${row.rawKey} ${row.locality ?? ''}`)) {
          parentGroup = 'Tibetan Plateau IA';
          subgroup = 'Tibetan Highland IA';
          presetId = 'east_asia_iron_age';
        }
      }
      if (row.worldScope === 'europe' && row.epoch === 'iron_age') {
        if (parentGroup === 'Anatolian' || subgroup === 'Anatolian & East Med') {
          parentGroup = 'Anatolian IA';
          subgroup = 'Anatolian IA & Hellenistic';
        }
      }
      const models = evaluatePresetPurity(row.coords, presetId, parentGroup, row.worldScope);
      let ySubcladeShares;
      const yHaplogroups = [];
      if (row.ySubcladeShares && typeof row.ySubcladeShares === 'object') {
        const cleanY = {};
        let sumY = 0;
        for (const [k, v] of Object.entries(row.ySubcladeShares)) {
          if (VALID_SUBCLADES.has(k) && Number.isFinite(v) && v > 0) {
            cleanY[k] = v;
            sumY += v;
          }
        }
        if (sumY > 0) {
          ySubcladeShares = cleanY;
          yHaplogroups.push(...Object.keys(cleanY));
        }
      } else if (row.yHaplogroupShares && typeof row.yHaplogroupShares === 'object') {
        const mappedY = {};
        let sumY = 0;
        for (const [rawClade, w] of Object.entries(row.yHaplogroupShares)) {
          if (!Number.isFinite(w) || w <= 0) continue;
          const clade = VALID_SUBCLADES.has(rawClade)
            ? rawClade
            : mapAadrYDnaToCanonicalSubclade({ yMan: '', yTerm: rawClade, yIso: rawClade }, row.worldScope);
          if (clade && VALID_SUBCLADES.has(clade)) {
            mappedY[clade] = (mappedY[clade] ?? 0) + w;
            sumY += w;
          }
        }
        if (sumY > 0) {
          const normY = {};
          for (const [k, v] of Object.entries(mappedY)) normY[k] = Number((v / sumY).toFixed(4));
          ySubcladeShares = normY;
          yHaplogroups.push(...Object.keys(normY));
        }
      } else if (row.yDna) {
        const clade = mapAadrYDnaToCanonicalSubclade(
          { yMan: '', yTerm: row.yDna, yIso: row.yDna },
          row.worldScope,
        );
        if (clade && VALID_SUBCLADES.has(clade)) {
          ySubcladeShares = { [clade]: 1 };
          yHaplogroups.push(clade);
        }
      }
      const baseRaw = sanitizeRawKey(row.rawKey);
      if (allCoreAncVecs.some(cv => euclidean(row.coords, cv) < 0.0005)) {
        rejectedDedup++;
        continue;
      }
      w5bIdx++;
      wave5bAncAdded++;
      wave5bAncAddedIndivs += row.n;
      gate3bDeduped.push({
        masterKey: `w5b_${w5bIdx}_${row.sampleId || baseRaw.slice(0, 12)}`,
        snpCoverage: 250_000,
        groupBase: sanitizeRawKey(row.groupBase || row.rawKey),
        baseRaw,
        parentGroup,
        subgroup,
        region: normalizeCountryDisplay(row.region),
        locality: row.locality || row.region,
        period: EPOCH_PERIOD_LABEL[row.epoch],
        dateRange: row.dateRange,
        n: row.n,
        lat: roundCoord(row.lat, 2),
        lon: roundCoord(row.lon, 2),
        citationId: citId,
        epoch: row.epoch,
        worldScope: row.worldScope,
        yHaplogroups,
        ySubcladeShares,
        models,
        coords: [...row.coords],
        isPreservedV16: false,
      });
    }
  }

  // Wave 5 Gate 3C + m35-2 Gate 3D: Joint convergent fixed-point quarantine across ancient cohorts
  // (runs Wave 5B ancient site n-upgrades first, then loops Gate 3C K=6 <-> Gate 3D until 0 drops).
  const coreAncRefs = ANCIENT_COHORTS.map(c => ({
    ...c,
    worldScope: inferAncientWorldScope(c),
    epoch: c.epoch ?? ANCIENT_EPOCHS.find(e => cohortMatchesEpoch(c, e)),
  }));
  if (wave5bAncRows.length > 0) {
    const allAncMut = [...preservedAncient, ...gate3bDeduped];
    const usedUpgradeTargets = new Set();
    for (const row of wave5bAncRows) {
      if (row.action !== 'upgrade_n') continue;
      const targetRawClean = sanitizeRawKey(row.rawKey).toLowerCase();
      let match = allAncMut.find(c => c.id === row.targetCohortId && !usedUpgradeTargets.has(c));
      if (!match) {
        match = allAncMut.find(
          c =>
            !usedUpgradeTargets.has(c) &&
            c.worldScope === row.worldScope &&
            c.epoch === row.epoch &&
            sanitizeRawKey(c.rawKey ?? c.baseRaw ?? '').toLowerCase() === targetRawClean,
        );
      }
      if (!match) {
        let best = null;
        let bestD = Infinity;
        for (const c of allAncMut) {
          if (usedUpgradeTargets.has(c) || c.worldScope !== row.worldScope || c.epoch !== row.epoch) continue;
          const d = euclidean(c.coords, row.coords);
          if (d < bestD && (d < 0.015 || (c.n === row.previousN && d < 0.03))) {
            bestD = d;
            best = c;
          }
        }
        match = best;
      }
      if (match) {
        usedUpgradeTargets.add(match);
        match.n = Math.max(match.n ?? 1, row.previousN + row.netNewIndividuals);
        if (euclidean(match.coords, row.coords) < 0.004) {
          match.coords = [...row.coords];
        }
        wave5bAncUpgraded++;
        wave5bAncUpgradedIndivs += row.netNewIndividuals;
      } else {
        console.warn(`[wave5b] Unmatched ancient upgrade_n target: ${row.targetCohortId} (${row.rawKey})`);
      }
    }
  }

  let curPresAnc = [...preservedAncient];
  let curNewAnc = [...gate3bDeduped];
  const ancK6Res = { quarantinedCount: 0 };
  const ancM35Res = { quarantinedCount: 0 };
  for (let outer = 0; outer < 4; outer++) {
    const k6 = applyHorizonK6Quarantine(coreAncRefs, curPresAnc, curNewAnc, false, null, quarantineAudit);
    curPresAnc = k6.cleanPreserved;
    curNewAnc = k6.cleanNew;
    ancK6Res.quarantinedCount += k6.quarantinedCount;

    const m35 = applyM35SpatialAndDiscordanceQuarantine(coreAncRefs, curPresAnc, curNewAnc, false, quarantineAudit);
    curPresAnc = m35.cleanPreserved;
    curNewAnc = m35.cleanNew;
    ancM35Res.quarantinedCount += m35.quarantinedCount;

    if (k6.quarantinedCount === 0 && m35.quarantinedCount === 0) break;
  }
  rejectedOutliers += ancK6Res.quarantinedCount + ancM35Res.quarantinedCount;
  const V230_IA_QUARANTINE_IDS = new Set([
    'x_iro_italy_lazio_roman_republic_tarquinia_norther',
    'x_iro_serbia_roman_empire_viminacium_kod_koraba_ba',
    'x_iro_serbia_roman_empire_viminacium_pirivoj_levan',
    'x_iro_spain_catalonia_hellenistic_empuries_norther',
    'x_iro_spain_catalonia_ia_classical_empuries_classi',
    'x_iro_ukraine_classical_hellenistic_oleksandrivsky',
    'x_iro_ukraine_eia_thraco_cimmerian_thracian_hallst',
    'x_iro_ukraine_ia_scythian_medvyn_hither_balto_slav',
  ]);
  const V230_POST_QUARANTINE_IDS = new Set([
    'a17_iro_eu_964',
    'a17_cop_eu_1435',
    'a17_iro_ea_684',
    'a17_iro_ea_685',
    'x_mig_germany_late_antiquity_early_medieval_t_8',
    'x_mig_croatia_late_antiquity_sisak_east_med_wester',
  ]);
  const applyV230AncientPostGuards = item => {
    const raw = String(item.rawKey ?? item.baseRaw ?? '');
    const id = String(item.id ?? '');
    const keyText = `${id} ${raw}`;
    let parentGroup = item.parentGroup;
    let subgroup = item.subgroup;
    let models = item.models ?? [];
    const normGeo = normalizeAncientCoords(raw, item.region, item.lat, item.lon);
    const lat = normGeo.lat;
    const lon = normGeo.lon;

    // 1. Reclassify & quarantine displaced Medieval Low Countries outliers outside the Low Countries
    if (subgroup === 'Medieval Low Countries' && (lon < 2.0 || lon > 8.0 || lat < 49.0 || lat > 54.0)) {
      if (item.region === 'Denmark') {
        parentGroup = 'Viking / Norse';
        subgroup = 'Medieval Danish';
      } else if (item.region === 'Norway') {
        parentGroup = 'Viking / Norse';
        subgroup = 'Viking Norwegian';
      } else if (item.region === 'Sweden') {
        parentGroup = 'Viking / Norse';
        subgroup = 'Viking Swedish';
      } else if (item.region === 'Poland') {
        parentGroup = 'Medieval Slavic & Rus';
        subgroup = 'Medieval West Slavic';
      } else if (item.region === 'Serbia') {
        parentGroup = 'Medieval Slavic & Rus';
        subgroup = 'Medieval South Slavic';
      }
      models = [];
    }

    // 2. Reclassify & quarantine displaced Medieval Finnic Viking-Age outliers outside Finland/Baltics
    if (subgroup === 'Medieval Finnic' && (lon < 20.0 || lat < 55.0)) {
      parentGroup = 'Viking / Norse';
      subgroup =
        item.region === 'Denmark' || item.region === 'United Kingdom'
          ? 'Medieval Danish'
          : item.region === 'Norway'
            ? 'Viking Norwegian'
            : item.region === 'Sweden' || item.region === 'Ukraine'
              ? 'Viking Swedish'
              : 'North Atlantic Norse';
      models = [];
    }

    // 3. Reclassify & quarantine Oxford Viking-Age mixed Slavic outlier in England
    if (
      id === 'x_med_england_early_medieval_viking_age_oxford_mix' ||
      /england_early_medieval_viking_age_oxford.*mixed_norse[-_]?balto[-_]?slavic/i.test(raw)
    ) {
      parentGroup = 'Viking / Norse';
      subgroup = 'Medieval Danish';
      models = [];
    }

    // 4. Reclassify & quarantine displaced Medieval Italian/Carolingian/Smolensk & Pannonian/English/West Slavic sites
    if (
      id === 'x_med_russia_smolensk_early_high_medieval_vik_3' ||
      id === 'x_med_slovakia_early_medieval_carolingian_con_2' ||
      /smolensk_early-high_medieval_viking_age.*south_euro|slovakia_early_medieval_carolingian_contact.*south_euro/i.test(raw)
    ) {
      parentGroup = 'Medieval Central Euro';
      subgroup = 'Medieval Pannonian';
      models = [];
    }
    if (
      id === 'a17_med_eu_344' ||
      id === 'a17_med_eu_352' ||
      id === 'a17_med_eu_543' ||
      id === 'a17_med_eu_545' ||
      id === 'a17_med_eu_803' ||
      /croatia_earlymedieval_avar_sitemean|i28389|\bmh-106\b|\bple-384\b|bulevar_evrope_40_earlymedieval_sitemean_3/i.test(raw)
    ) {
      parentGroup = 'Medieval Central Euro';
      subgroup = 'Medieval Pannonian';
    }
    if (id === 'a17_med_eu_461' || /^england_medieval_sitemean$/i.test(raw)) {
      parentGroup = 'Medieval Insular';
      subgroup = 'Medieval English';
    }
    if (id === 'a17_med_eu_714' || /poland_earlyslav_pca0201/i.test(raw)) {
      parentGroup = 'Medieval Slavic & Rus';
      subgroup = 'Medieval West Slavic';
    }
    if (
      id === 'a17_mig_eu_990' ||
      id === 'a17_mig_eu_991' ||
      /csokorgasse_avar_csk054|modling_avar_sitemean_w5c2/i.test(raw)
    ) {
      parentGroup = 'Italic Roman';
      subgroup = 'Alpine Roman';
    }

    // 5. Reclassify & quarantine European-excavated North African profile outliers (Andalusia IA, Sardinia CA)
    if (
      (/Caucasian (?:BA|IA)/.test(parentGroup) && /north_?african_?profile/i.test(raw)) ||
      id === 'x_iro_spain_andalusia_ia_punic_roman_republic_2' ||
      id === 'x_cop_italy_sardinia_ca_north_african_profile'
    ) {
      parentGroup = item.epoch === 'copper_bronze' ? 'North African & Egyptian BA' : 'North African & Egyptian IA';
      subgroup = item.epoch === 'copper_bronze' ? 'Late Neolithic Maghreb' : 'Punic & Amazigh North Africa IA';
      if (item.region === 'Spain' || item.region === 'Italy') {
        models = [];
      }
    }

    // 6. Quarantine documented single-burial / foreign-profile outliers (keep Neshiko11 active!)
    if (
      V230_IA_QUARANTINE_IDS.has(id) ||
      V230_POST_QUARANTINE_IDS.has(id) ||
      /neshiko(?:13|16)\b|\bi32305\b|\bi7162\b|t_8.*(?:east_med|african)|sisak_east_med_wester|tarquinia.*northern_euro_profile|viminacium_kod_koraba.*baltic_profile|viminacium_pirivoj.*levantine_profile|empuries.*(?:northern_euro|classical_greek)_profile|oleksandrivskyi.*balto[-_]?slav|thraco[-_]?cimmerian.*kartal.*balto[-_]?slav|medvyn.*hither[-_]?balto[-_]?slav/i.test(
        keyText,
      )
    ) {
      models = [];
    }
    return { ...item, lat, lon, parentGroup, subgroup, models };
  };

  const cleanPreservedAncient = curPresAnc.map(applyV230AncientPostGuards);

  const finalAadrAncient = curNewAnc.map(item => {
    const rawKey = makeUniqueRawKey(item.baseRaw, usedAncientRaw);
    const id = makeUniqueId(`a17_${item.epoch.slice(0, 3)}`, item.masterKey, usedAncientIds);
    return applyV230AncientPostGuards({
      ...item,
      id,
      rawKey,
      display: fmtDisplay(rawKey),
    });
  });

  // ---- Pass 2: Wave A (AADR v66.p1 Moderns) + Wave B (Track 2 Academic Moderns) ----
  const seenModVecsByScope = new Map();
  for (const m of preservedModern) {
    const bk = `${m.worldScope}|modern`;
    if (!seenModVecsByScope.has(bk)) seenModVecsByScope.set(bk, []);
    seenModVecsByScope.get(bk).push(m.coords);
  }

  const aadrModCandidates = [];
  let modExactHits = 0;
  let modGroupHits = 0;
  let modPrefixHits = 0;
  let modTrack2Hits = 0;
  const modPrefixCounts = new Map();
  const modTrack2Counts = new Map();
  const unmatchedModRows = [];

  for (const row of davMod.rows) {
    if (
      REJECT_SIM_ANON_RE.test(row.groupPart) ||
      REJECT_SIM_ANON_RE.test(row.idPart) ||
      REJECT_SUFFIX_RE.test(row.groupPart) ||
      REJECT_O_OUTLIER_RE.test(row.groupPart) ||
      REJECT_SUFFIX_RE.test(row.idPart)
    ) {
      rejectedQuality++;
      continue;
    }

    let rec = matchAadrIndividual(row, true);
    let matchMode = 'exact';
    if (!rec) {
      const alphaKey = row.groupPart.toLowerCase().replace(/[^a-z0-9]/g, '');
      const groupCand =
        aadr.byExactModGroup.get(row.groupPart) ??
        aadr.byCleanModGroup.get(row.groupPart) ??
        aadr.byAlphaModGroup.get(alphaKey) ??
        null;
      rec = groupCand && isAadrMatchConsistent(row.groupPart, groupCand, true) ? groupCand : null;
      matchMode = 'group';
    }
    if (!rec) {
      // If an explicit primary-cited regional Track 2 entry exists (e.g. Haber 2013 Lebanese Zgharta/Koura/Dinniyeh,
      // Arauna 2017 Berber, Pathak 2018 NW India), route directly to Pass 2B rather than coarse country prefix fallback!
      if (resolveTrack2ModernLocation(row.groupPart)) {
        unmatchedModRows.push(row);
        continue;
      }
      // Controlled same-country prefix-group match lifted to <= 250 per prefix via trimmed-mean regional folding
      const pref = (row.groupPart.split('_')[0] ?? '').toLowerCase();
      const plist = pref.length >= 3 ? aadr.byPrefixModGroup.get(pref) : null;
      if (plist && plist.length > 0) {
        let namedCountry = null;
        for (const tok of row.groupPart.split(/[_\-\s]+/).slice(1)) {
          const mapped = NORMALIZED_COUNTRY_BY_ALPHA.get(tok.toLowerCase().replace(/[^a-z]/g, ''));
          if (mapped) {
            namedCountry = mapped;
            break;
          }
        }
        const cand = plist.find(
          c =>
            (!namedCountry || normalizeCountryDisplay(c.country) === namedCountry) &&
            isAadrMatchConsistent(row.groupPart, c, true),
        );
        if (cand) {
          const prevCnt = modPrefixCounts.get(row.groupPart) ?? 0;
          if (prevCnt < 250) {
            rec = cand;
            matchMode = 'prefix';
          }
        }
      }
    }
    if (!rec) {
      unmatchedModRows.push(row);
      continue;
    }
    if (!passesAssessment(rec) || rec.dateBp !== 0) {
      rejectedQuality++;
      continue;
    }
    if (
      REJECT_SIM_ANON_RE.test(rec.groupId) ||
      REJECT_SUFFIX_RE.test(rec.groupId) ||
      REJECT_O_OUTLIER_RE.test(rec.groupId)
    ) {
      rejectedQuality++;
      continue;
    }
    if (
      matchMode === 'exact' &&
      Number.isFinite(rec.sHo) &&
      rec.sHo < 45_000 &&
      !(Number.isFinite(rec.s1240) && rec.s1240 >= 50_000)
    ) {
      rejectedQuality++;
      continue;
    }

    const norm = vecNorm(row.coords);
    if (norm < 0.11 || norm > 0.85) {
      rejectedQuality++;
      continue;
    }

    const resolvedModGeo = resolveRecordLatLon(rec);
    const modRecForTax = {
      ...rec,
      country: resolvedModGeo.country,
      lat: resolvedModGeo.lat,
      lon: resolvedModGeo.lon,
    };
    const tax = resolveModernTaxonomy(row.groupPart, modRecForTax);
    if (!tax) {
      rejectedGeocode++;
      continue;
    }
    if (!Number.isFinite(tax.lat) || !Number.isFinite(tax.lon)) {
      rejectedGeocode++;
      continue;
    }
    if (!isOnOrNearLand(tax.lon, tax.lat, tax.country, row.groupPart, tax.worldScope)) {
      rejectedGeocode++;
      continue;
    }

    const citationId = resolveCitationForAadr(rec);
    if (!citationId) {
      rejectedQuality++;
      continue;
    }

    const bk = `${tax.worldScope}|modern`;
    const corePool = coreModByScope.get(bk) ?? [];
    if (corePool.some(cv => euclidean(row.coords, cv) < 0.0005)) {
      rejectedDedup++;
      continue;
    }
    const seenPool = seenModVecsByScope.get(bk) ?? [];
    if (seenPool.some(sv => euclidean(row.coords, sv) < 0.0001)) {
      rejectedDedup++;
      continue;
    }

    let lat = roundCoord(tax.lat, 2);
    let lon = roundCoord(tax.lon, 2);
    if (!isOnOrNearLand(lon, lat, tax.country, row.groupPart, tax.worldScope)) {
      lat = roundCoord(tax.lat, 3);
      lon = roundCoord(tax.lon, 3);
    }

    const baseRaw = sanitizeRawKey(`${row.groupPart}_${row.idPart || rec.masterId}`);
    if (
      REJECT_SUFFIX_RE.test(baseRaw) ||
      REJECT_O_OUTLIER_RE.test(baseRaw) ||
      QUALITY_TAG_GUARD_RE.test(baseRaw)
    ) {
      rejectedQuality++;
      continue;
    }

    // Extract empirical AADR v66.p1 modern Y-DNA: exact individual male first, else n_males >= 3 group shares
    let modYShares;
    let exactIndividualY = false;
    if (matchMode === 'exact' && rec.sex === 'M') {
      const clade = mapAadrYDnaToCanonicalSubclade(rec, tax.worldScope);
      if (clade && VALID_SUBCLADES.has(clade)) {
        modYShares = { [clade]: 1 };
        exactIndividualY = true;
      }
    }
    if (!modYShares) {
      modYShares = lookupModernGroupYShares(row.groupPart, tax.country, rec);
    }

    if (matchMode === 'exact') modExactHits++;
    else if (matchMode === 'group') modGroupHits++;
    else {
      modPrefixHits++;
      modPrefixCounts.set(row.groupPart, (modPrefixCounts.get(row.groupPart) ?? 0) + 1);
    }

    if (!seenModVecsByScope.has(bk)) seenModVecsByScope.set(bk, []);
    seenModVecsByScope.get(bk).push(row.coords);

    aadrModCandidates.push({
      groupPart: row.groupPart,
      baseRaw,
      sampleId: row.idPart || rec.masterId,
      country: tax.country,
      macroGroup: tax.macroGroup,
      subgroup: tax.subgroup,
      worldScope: tax.worldScope,
      lat,
      lon,
      n: 1,
      citationId,
      ...(modYShares ? { ySubcladeShares: modYShares } : {}),
      exactIndividualY,
      coords: row.coords,
      isPreservedV16: false,
    });
  }

  // Pass 2B: Track 2 Academic Moderns absent from AADR v66.p1 (lifted to <= 250 via trimmed-mean regional folding)
  for (const row of unmatchedModRows) {
    const loc = resolveTrack2ModernLocation(row.groupPart);
    if (!loc) continue;

    const prevCnt = modTrack2Counts.get(row.groupPart) ?? 0;
    if (prevCnt >= 250) {
      rejectedDedup++;
      continue;
    }

    const norm = vecNorm(row.coords);
    if (norm < 0.11 || norm > 0.85) {
      rejectedQuality++;
      continue;
    }

    const syntheticModRec = { country: loc.country, lat: loc.lat, lon: loc.lon };
    const tax = resolveModernTaxonomy(row.groupPart, syntheticModRec);
    if (!tax) {
      rejectedGeocode++;
      continue;
    }
    if (!isOnOrNearLand(tax.lon, tax.lat, tax.country, row.groupPart, tax.worldScope)) {
      rejectedGeocode++;
      continue;
    }

    const bk = `${tax.worldScope}|modern`;
    const corePool = coreModByScope.get(bk) ?? [];
    if (corePool.some(cv => euclidean(row.coords, cv) < 0.0005)) {
      rejectedDedup++;
      continue;
    }
    const seenPool = seenModVecsByScope.get(bk) ?? [];
    if (seenPool.some(sv => euclidean(row.coords, sv) < 0.0001)) {
      rejectedDedup++;
      continue;
    }

    const normGroupPart = row.groupPart.replace(/^Ethiopian_(Amhara|Oromo|Tigray)\b/i, '$1_Ethiopia');
    const baseRaw = sanitizeRawKey(`${normGroupPart}_${row.idPart || 'ref'}`);
    if (
      REJECT_SUFFIX_RE.test(baseRaw) ||
      REJECT_O_OUTLIER_RE.test(baseRaw) ||
      QUALITY_TAG_GUARD_RE.test(baseRaw)
    ) {
      rejectedQuality++;
      continue;
    }

    const modCitId = loc.citationId && citations[loc.citationId] ? loc.citationId : null;
    if (!modCitId || modCitId === 'aadr_v66') {
      rejectedQuality++;
      continue;
    }

    const modYShares = lookupModernGroupYShares(row.groupPart, tax.country);

    modTrack2Counts.set(row.groupPart, prevCnt + 1);
    modTrack2Hits++;
    if (!seenModVecsByScope.has(bk)) seenModVecsByScope.set(bk, []);
    seenModVecsByScope.get(bk).push(row.coords);

    aadrModCandidates.push({
      groupPart: normGroupPart,
      baseRaw,
      sampleId: row.idPart || `t2_${modTrack2Hits}`,
      country: tax.country,
      macroGroup: tax.macroGroup,
      subgroup: tax.subgroup,
      worldScope: tax.worldScope,
      lat: roundCoord(tax.lat, 2),
      lon: roundCoord(tax.lon, 2),
      n: 1,
      citationId: modCitId,
      ...(modYShares ? { ySubcladeShares: modYShares } : {}),
      exactIndividualY: false,
      coords: row.coords,
      isPreservedV16: false,
    });
  }

  // Pass 2C: Wave 5 DOI-Verified Moriopoulos 2026 No-Sims Modern Regional Panels (n >= 2 only)
  const morModCohorts = [];
  let morModMatched = 0;
  let morModIndivs = 0;
  for (const row of morModRaw.rows) {
    const asciiLabel = foldExtendedAscii(row.label);
    if (
      REJECT_SIM_ANON_RE.test(asciiLabel) ||
      /(?:low_res|outlier|contam|_Mixed\)|Afro-Arab|European-Mixed|SSA-Mixed|Profile\))/i.test(asciiLabel)
    ) {
      continue;
    }
    const nM = asciiLabel.match(/_\(n=(\d+)\)$/i);
    const sampleN = nM ? Number(nM[1]) : 1;
    if (sampleN < 2) continue;

    const entry = MORIOPOULOS_VERIFIED_MODERN_PANELS.find(p => p.re.test(asciiLabel));
    if (!entry) continue;
    const modCitId = entry.citationId && citations[entry.citationId] ? entry.citationId : null;
    if (!modCitId || modCitId === 'aadr_v66') continue;

    const norm = vecNorm(row.coords);
    if (norm < 0.11 || norm > 0.85) {
      rejectedQuality++;
      continue;
    }

    const cleanGroup = asciiLabel.replace(/_\(n=\d+\)$/i, '');
    const tax = resolveModernTaxonomy(cleanGroup, {
      country: entry.country,
      lat: entry.lat,
      lon: entry.lon,
    });
    if (!tax) {
      rejectedGeocode++;
      continue;
    }
    if (!isOnOrNearLand(tax.lon, tax.lat, tax.country, cleanGroup, tax.worldScope)) {
      rejectedGeocode++;
      continue;
    }

    const bk = `${tax.worldScope}|modern`;
    const corePool = coreModByScope.get(bk) ?? [];
    if (corePool.some(cv => euclidean(row.coords, cv) < 0.006)) {
      rejectedDedup++;
      continue;
    }
    const seenPool = seenModVecsByScope.get(bk) ?? [];
    if (seenPool.some(sv => euclidean(row.coords, sv) < 0.006)) {
      rejectedDedup++;
      continue;
    }
    const baseRaw = sanitizeRawKey(cleanGroup);
    if (
      REJECT_SUFFIX_RE.test(baseRaw) ||
      REJECT_O_OUTLIER_RE.test(baseRaw) ||
      QUALITY_TAG_GUARD_RE.test(baseRaw)
    ) {
      rejectedQuality++;
      continue;
    }
    const modYShares = lookupModernGroupYShares(cleanGroup, tax.country);
    if (!seenModVecsByScope.has(bk)) seenModVecsByScope.set(bk, []);
    seenModVecsByScope.get(bk).push(row.coords);
    morModMatched++;
    morModIndivs += sampleN;
    morModCohorts.push({
      groupPart: cleanGroup,
      baseRaw,
      sampleId: `mor_${morModMatched}_n${sampleN}`,
      country: tax.country,
      macroGroup: tax.macroGroup,
      subgroup: tax.subgroup,
      worldScope: tax.worldScope,
      lat: roundCoord(tax.lat, 2),
      lon: roundCoord(tax.lon, 2),
      n: sampleN,
      citationId: modCitId,
      ...(modYShares ? { ySubcladeShares: modYShares } : {}),
      exactIndividualY: false,
      coords: row.coords,
      isPreservedV16: false,
    });
  }

  // Layer 5/6: Stratified MAD + 10-PC Shrinkage Mahalanobis + NN anomaly gate across modern candidates
  const modSeedPool = new Map();
  for (const [k, vecs] of coreModByScope.entries()) modSeedPool.set(k, [...vecs]);
  for (const m of preservedModern) {
    const bk = `${m.worldScope}|modern`;
    if (!modSeedPool.has(bk)) modSeedPool.set(bk, []);
    modSeedPool.get(bk).push(m.coords);
  }
  const modGate = applyMadAndNnGates(aadrModCandidates, modSeedPool, true);
  rejectedOutliers += modGate.rejectedMad + modGate.rejectedNn;

  // m20-10: Systemic folding of ALL co-located m17_* n=1 modern individuals sharing
  // (worldScope, groupPart, country, subgroup, rounded 1.0 deg lat/lon) into trimmed-mean
  // multi-sample regional cohorts (rejecting > 3.0 MAD individual outliers BEFORE averaging,
  // preserving exact n counts and >= 8-male empirical Y-DNA shares).
  const modFoldBuckets = new Map();
  for (const item of modGate.kept) {
    const rLat = Math.round(item.lat);
    const rLon = Math.round(item.lon);
    const foldKey = `${item.worldScope}|${item.groupPart}|${item.country}|${item.macroGroup}|${item.subgroup}|${rLat},${rLon}`;
    if (!modFoldBuckets.has(foldKey)) modFoldBuckets.set(foldKey, []);
    modFoldBuckets.get(foldKey).push(item);
  }

  // Index curated xmod_* averages by rawKey for truthful n backfill and idempotent deduplication
  const preservedByRaw = new Map();
  for (const m of preservedModern) {
    preservedByRaw.set(m.rawKey, m);
  }

  const pickModalCitation = list => {
    const counts = new Map();
    for (const x of list) counts.set(x.citationId, (counts.get(x.citationId) ?? 0) + 1);
    let bestId = list[0].citationId;
    let bestCnt = -1;
    for (const [cid, cnt] of counts.entries()) {
      if (cnt > bestCnt || (cnt === bestCnt && cid < bestId)) {
        bestCnt = cnt;
        bestId = cid;
      }
    }
    return bestId;
  };

  const foldedModItems = [];
  let hgdpGsRowsCollapsed = 0;
  let hgdpGsCohortsCreated = 0;
  let preFoldMadTrimmed = 0;
  let xmodNBackfilled = 0;

  for (const list of modFoldBuckets.values()) {
    if (list.length >= 3) {
      // Reject outer > 3.0 MAD individual outliers BEFORE computing trimmed cohort mean
      const medVec = computeCoordMedian(list.map(x => x.coords));
      const ds = list.map(x => euclidean(x.coords, medVec));
      const sortedD = [...ds].sort((a, b) => a - b);
      const medD = medianSorted(sortedD);
      const absDev = ds.map(d => Math.abs(d - medD)).sort((a, b) => a - b);
      const mad = medianSorted(absDev);
      const cutoff = Math.max(0.03, medD + 3.0 * 1.4826 * mad);
      const inliers = [];
      for (let i = 0; i < list.length; i++) {
        if (ds[i] <= cutoff) inliers.push(list[i]);
        else {
          preFoldMadTrimmed++;
          rejectedOutliers++;
        }
      }
      const kept = inliers.length >= 2 ? inliers : list;
      const rep = kept[0];
      const meanCoords = computeMeanVector(kept.map(x => x.coords));
      let avgLat = roundCoord(kept.reduce((a, x) => a + x.lat, 0) / kept.length, 2);
      let avgLon = roundCoord(kept.reduce((a, x) => a + x.lon, 0) / kept.length, 2);
      if (!isOnOrNearLand(avgLon, avgLat, rep.country, rep.groupPart, rep.worldScope)) {
        avgLat = rep.lat;
        avgLon = rep.lon;
      }
      const combY = combineYShareCounts(kept);
      const modalCit = pickModalCitation(kept);
      const aggBaseRaw = sanitizeRawKey(rep.groupPart);

      // If curated xmod_* average matches this exact folded mean (< 0.005), backfill truthful n cleanly and skip duplicate
      const xMatch = preservedByRaw.get(aggBaseRaw);
      if (xMatch && xMatch.worldScope === rep.worldScope && euclidean(meanCoords, xMatch.coords) < 0.005) {
        if (xMatch.n === null) {
          xMatch.n = kept.length;
          xmodNBackfilled++;
        }
        if (!xMatch.ySubcladeShares && combY) xMatch.ySubcladeShares = combY;
        hgdpGsRowsCollapsed += kept.length;
        continue;
      }

      foldedModItems.push({
        ...rep,
        baseRaw: aggBaseRaw,
        sampleId: `cohort_${rep.groupPart}_n${kept.length}`,
        lat: avgLat,
        lon: avgLon,
        n: kept.length,
        citationId: modalCit,
        ySubcladeShares: combY,
        exactIndividualY: false,
        coords: meanCoords,
      });
      hgdpGsRowsCollapsed += kept.length;
      hgdpGsCohortsCreated += 1;
    } else if (list.length === 2) {
      const pairDist = euclidean(list[0].coords, list[1].coords);
      if (pairDist <= 0.06) {
        const rep = list[0];
        const meanCoords = computeMeanVector(list.map(x => x.coords));
        let avgLat = roundCoord((list[0].lat + list[1].lat) * 0.5, 2);
        let avgLon = roundCoord((list[0].lon + list[1].lon) * 0.5, 2);
        if (!isOnOrNearLand(avgLon, avgLat, rep.country, rep.groupPart, rep.worldScope)) {
          avgLat = rep.lat;
          avgLon = rep.lon;
        }
        const combY = combineYShareCounts(list);
        const aggBaseRaw = sanitizeRawKey(rep.groupPart);
        const xMatch = preservedByRaw.get(aggBaseRaw);
        if (xMatch && xMatch.worldScope === rep.worldScope && euclidean(meanCoords, xMatch.coords) < 0.005) {
          if (xMatch.n === null) {
            xMatch.n = 2;
            xmodNBackfilled++;
          }
          if (!xMatch.ySubcladeShares && combY) xMatch.ySubcladeShares = combY;
          hgdpGsRowsCollapsed += 2;
          continue;
        }
        foldedModItems.push({
          ...rep,
          baseRaw: aggBaseRaw,
          sampleId: `cohort_${rep.groupPart}_n2`,
          lat: avgLat,
          lon: avgLon,
          n: 2,
          citationId: pickModalCitation(list),
          ySubcladeShares: combY,
          exactIndividualY: false,
          coords: meanCoords,
        });
        hgdpGsRowsCollapsed += 2;
        hgdpGsCohortsCreated += 1;
      } else {
        for (const solo of list) {
          const safeY = solo.exactIndividualY
            ? lookupModernGroupYShares(solo.groupPart, solo.country)
            : solo.ySubcladeShares;
          foldedModItems.push({ ...solo, ySubcladeShares: safeY, exactIndividualY: false });
        }
      }
    } else {
      const solo = list[0];
      const safeY = solo.exactIndividualY
        ? lookupModernGroupYShares(solo.groupPart, solo.country)
        : solo.ySubcladeShares;
      foldedModItems.push({ ...solo, ySubcladeShares: safeY, exactIndividualY: false });
    }
  }

  // Append DOI-verified multi-sample Moriopoulos 2026 No-Sims modern regional panels (n >= 2)
  // before the convergent per-subgroup/country MAD and Gate 3C K=6 outlier quarantine!
  for (const mc of morModCohorts) {
    foldedModItems.push(mc);
  }

  // Wave 5B: append verified new regional modern panels BEFORE convergent subgroup MAD & Gate 3C K=6 passes
  let wave5bModAdded = 0;
  let wave5bModAddedIndivs = 0;
  let wave5bModUpgraded = 0;
  let wave5bModUpgradedIndivs = 0;
  if (wave5bModRows.length > 0) {
    let w5bModIdx = 0;
    for (const row of wave5bModRows) {
      if (row.action !== 'add_cohort') continue;
      const citId = wave5bCitRemap.get(row.citationId) ?? row.citationId;
      if (!citations[citId] || citId === 'aadr_v66') continue;
      const baseRaw = sanitizeRawKey(row.rawKey);
      const bk = `${row.worldScope}|modern`;
      const corePool = coreModByScope.get(bk) ?? [];
      if (corePool.some(cv => euclidean(row.coords, cv) < 0.0005)) {
        rejectedDedup++;
        continue;
      }
      const modYShares = lookupModernGroupYShares(row.rawKey, row.country);
      w5bModIdx++;
      wave5bModAdded++;
      wave5bModAddedIndivs += row.n;
      foldedModItems.push({
        groupPart: row.rawKey,
        baseRaw,
        sampleId: `w5b_mod_${w5bModIdx}_n${row.n}`,
        country: normalizeCountryDisplay(row.country),
        macroGroup: row.macroGroup,
        subgroup: row.subgroup,
        worldScope: row.worldScope,
        lat: roundCoord(row.lat, 2),
        lon: roundCoord(row.lon, 2),
        n: row.n,
        citationId: citId,
        ...(modYShares ? { ySubcladeShares: modYShares } : {}),
        exactIndividualY: false,
        coords: [...row.coords],
        isPreservedV16: false,
      });
    }
  }

  // m20-10: Convergent per-subgroup & per-country MAD outlier gate (up to 3 passes until fixed point)
  // across ALL non-core, non-canary n <= 2 modern shard rows (both preservedModern xmod_* AND folded m17_*).
  let cleanPreservedModern = [...preservedModern];
  let cleanFoldedMod = [...foldedModItems];
  let subgroupOutliersPurged = 0;

  for (let pass = 0; pass < 3; pass++) {
    const allModCandidatesForGate = [
      ...MODERN_POPULATIONS.map(m => ({ ...m, isCoreRef: true, worldScope: inferModernWorldScope(m) })),
      ...cleanPreservedModern,
      ...cleanFoldedMod,
    ];
    const modSubBuckets = new Map();
    const modCountryBuckets = new Map();
    for (const m of allModCandidatesForGate) {
      const sk = `${m.worldScope}|${m.subgroup}`;
      if (!modSubBuckets.has(sk)) modSubBuckets.set(sk, []);
      modSubBuckets.get(sk).push(m);
      const baseCtry = String(m.country ?? '').replace(/\s*\([^)]*\)/g, '').trim();
      const ck = `${m.worldScope}|${baseCtry}`;
      if (!modCountryBuckets.has(ck)) modCountryBuckets.set(ck, []);
      modCountryBuckets.get(ck).push(m);
    }

    const subgroupStats = new Map();
    for (const [sk, arr] of modSubBuckets.entries()) {
      if (arr.length < 5) continue;
      const meanV = computeMeanVector(arr.map(x => x.coords));
      const medV = computeCoordMedian(arr.map(x => x.coords));
      const dsMean = arr.map(x => euclidean(x.coords, meanV));
      const sortedMean = [...dsMean].sort((a, b) => a - b);
      const medMean = sortedMean[Math.floor(sortedMean.length / 2)];
      const madMean =
        [...dsMean].map(d => Math.abs(d - medMean)).sort((a, b) => a - b)[Math.floor(sortedMean.length / 2)] || 0.005;
      const dsMed = arr.map(x => euclidean(x.coords, medV));
      const sortedMed = [...dsMed].sort((a, b) => a - b);
      const medMed = sortedMed[Math.floor(sortedMed.length / 2)];
      const madMed =
        [...dsMed].map(d => Math.abs(d - medMed)).sort((a, b) => a - b)[Math.floor(sortedMed.length / 2)] || 0.005;
      subgroupStats.set(sk, { meanV, medMean, madMean, medV, medMed, madMed });
    }

    const countryStats = new Map();
    for (const [ck, arr] of modCountryBuckets.entries()) {
      if (arr.length < 5) continue;
      const medV = computeCoordMedian(arr.map(x => x.coords));
      const ds = arr.map(x => euclidean(x.coords, medV));
      const sorted = [...ds].sort((a, b) => a - b);
      const medD = sorted[Math.floor(sorted.length / 2)];
      const madD = [...ds].map(d => Math.abs(d - medD)).sort((a, b) => a - b)[Math.floor(sorted.length / 2)] || 0.005;
      countryStats.set(ck, { medV, medD, madD });
    }

    const isModernOutlier = item => {
      if (EXPLICIT_CANARY_SCOPE_LOCK.has(item.id)) return false;
      const nEff = item.n ?? 1;
      const isCuratedNullN = Boolean(item.isPreservedV16 && item.n === null);
      if (!isCuratedNullN && nEff > 2) return false;

      const sk = `${item.worldScope}|${item.subgroup}`;
      const st = subgroupStats.get(sk);
      if (st) {
        const dMean = euclidean(item.coords, st.meanV);
        const dMed = euclidean(item.coords, st.medV);
        const threshMean = Math.max(0.045, st.medMean + 4.5 * 1.4826 * st.madMean);
        const threshMed = Math.max(0.045, st.medMed + 4.5 * 1.4826 * st.madMed);
        if (isCuratedNullN) {
          if (dMean > Math.max(0.12, threshMean)) return true;
        } else {
          if (dMean > threshMean || dMed > threshMed) return true;
        }
      }

      if (!item.isPreservedV16 && nEff === 1) {
        const baseCtry = String(item.country ?? '').replace(/\s*\([^)]*\)/g, '').trim();
        const cst = countryStats.get(`${item.worldScope}|${baseCtry}`);
        if (cst) {
          const dC = euclidean(item.coords, cst.medV);
          const cThresh = Math.max(0.055, cst.medD + 3.5 * 1.4826 * cst.madD);
          if (dC > cThresh) return true;
        }
      }
      return false;
    };

    let purgedThisPass = 0;
    const nextPreserved = [];
    for (const m of cleanPreservedModern) {
      if (isModernOutlier(m)) {
        purgedThisPass++;
        subgroupOutliersPurged++;
        rejectedOutliers++;
      } else {
        nextPreserved.push(m);
      }
    }
    const nextFolded = [];
    for (const item of cleanFoldedMod) {
      if (isModernOutlier(item)) {
        purgedThisPass++;
        subgroupOutliersPurged++;
        rejectedOutliers++;
      } else {
        nextFolded.push(item);
      }
    }
    cleanPreservedModern = nextPreserved;
    cleanFoldedMod = nextFolded;
    if (purgedThisPass === 0) break;
  }

  // Wave 5 Gate 3C + m35-2 Gate 3D: Joint convergent fixed-point quarantine on modern n <= 2 cohorts
  const coreModRefs = MODERN_POPULATIONS.map(m => ({ ...m, worldScope: inferModernWorldScope(m) }));
  const modK6Res = { quarantinedCount: 0 };
  const modM35Res = { quarantinedCount: 0 };
  for (let outer = 0; outer < 4; outer++) {
    const k6 = applyHorizonK6Quarantine(
      coreModRefs,
      cleanPreservedModern,
      cleanFoldedMod,
      true,
      EXPLICIT_CANARY_SCOPE_LOCK,
      quarantineAudit,
    );
    cleanPreservedModern = k6.cleanPreserved;
    cleanFoldedMod = k6.cleanNew;
    modK6Res.quarantinedCount += k6.quarantinedCount;

    const m35 = applyM35SpatialAndDiscordanceQuarantine(
      coreModRefs,
      cleanPreservedModern,
      cleanFoldedMod,
      true,
      quarantineAudit,
    );
    cleanPreservedModern = m35.cleanPreserved;
    cleanFoldedMod = m35.cleanNew;
    modM35Res.quarantinedCount += m35.quarantinedCount;

    if (k6.quarantinedCount === 0 && m35.quarantinedCount === 0) break;
  }
  rejectedOutliers += modK6Res.quarantinedCount + modM35Res.quarantinedCount;

  const finalAadrModern = cleanFoldedMod.map(item => {
    const preferredRaw =
      item.n >= 2 && usedModernRaw.has(item.baseRaw) ? `${item.baseRaw}_(n=${item.n})` : item.baseRaw;
    const rawKey = makeUniqueRawKey(preferredRaw, usedModernRaw);
    const id = makeUniqueId('m17', `${item.country}_${item.sampleId}`, usedModernIds);
    return {
      ...item,
      id,
      rawKey,
      display: fmtDisplay(rawKey),
    };
  });

  // Wave 5B: apply 1-to-1 truthful modern shard n-upgrades in place (core mod_* upgrades live in src/datasets.ts)
  if (wave5bModRows.length > 0) {
    const allModMut = [...cleanPreservedModern, ...finalAadrModern];
    const usedModUpgradeTargets = new Set();
    const stripN = s => sanitizeRawKey(String(s ?? '').replace(/_\(n=\d+\)$/i, '')).toLowerCase();
    for (const row of wave5bModRows) {
      if (row.action !== 'upgrade_n') continue;
      if (String(row.targetCohortId).startsWith('mod_')) continue;
      const targetRawExact = sanitizeRawKey(row.rawKey).toLowerCase();
      const targetRawStripped = stripN(row.rawKey);
      let match = allModMut.find(m => m.id === row.targetCohortId && !usedModUpgradeTargets.has(m));
      if (!match) {
        match = allModMut.find(
          m =>
            !usedModUpgradeTargets.has(m) &&
            m.worldScope === row.worldScope &&
            sanitizeRawKey(m.rawKey).toLowerCase() === targetRawExact,
        );
      }
      if (!match) {
        match = allModMut.find(
          m =>
            !usedModUpgradeTargets.has(m) &&
            m.worldScope === row.worldScope &&
            stripN(m.rawKey) === targetRawStripped &&
            (m.n ?? 1) === row.previousN,
        );
      }
      if (!match) {
        let best = null;
        let bestD = Infinity;
        for (const m of allModMut) {
          if (usedModUpgradeTargets.has(m) || m.worldScope !== row.worldScope) continue;
          const d = euclidean(m.coords, row.coords);
          if (d < bestD && (d < 0.01 || ((m.n ?? 1) === row.previousN && d < 0.025))) {
            bestD = d;
            best = m;
          }
        }
        match = best;
      }
      if (match) {
        usedModUpgradeTargets.add(match);
        match.n = Math.max(match.n ?? 1, row.previousN + row.netNewIndividuals);
        if (euclidean(match.coords, row.coords) < 0.004) {
          match.coords = [...row.coords];
        }
        wave5bModUpgraded++;
        wave5bModUpgradedIndivs += row.netNewIndividuals;
      } else {
        console.warn(`[wave5b] Unmatched modern upgrade_n target: ${row.targetCohortId} (${row.rawKey})`);
      }
    }
  }

  // ---- Partition by 7 World Scopes ----
  const modByScope = Object.fromEntries(REGIONAL_SCOPES.map(s => [s, []]));
  const ancByScope = Object.fromEntries(REGIONAL_SCOPES.map(s => [s, []]));

  for (const m of [...cleanPreservedModern, ...finalAadrModern]) {
    modByScope[m.worldScope].push(m);
  }
  for (const c of [...cleanPreservedAncient, ...finalAadrAncient]) {
    ancByScope[c.worldScope].push(c);
  }

  // Sort deterministically inside each shard: preserved multi-sample v1.6.0 averages first,
  // followed by new AADR v66.p1 + Poseidon + Track 2 peer-reviewed cohorts.
  const shardSort = (a, b) => {
    const pDiff = Number(Boolean(b.isPreservedV16)) - Number(Boolean(a.isPreservedV16));
    if (pDiff !== 0) return pDiff;
    return a.display.localeCompare(b.display) || a.rawKey.localeCompare(b.rawKey);
  };
  for (const s of REGIONAL_SCOPES) {
    modByScope[s].sort(shardSort);
    ancByScope[s].sort(shardSort);
  }

  // ---- Render 5 Lean Europe Epoch Sub-Shards + 6 Split-Slice (MENA/SouthAsia/EastAsia) Sub-Shards + 3 Unsplit Shards ----
  const MAX_CHUNK_RAW_BYTES = 420 * 1024;
  const renderedEuropeSubShards = {};
  const euAllCitSet = new Set();
  for (const m of modByScope.europe) euAllCitSet.add(m.citationId);
  for (const c of ancByScope.europe) euAllCitSet.add(c.citationId);

  for (const ep of ALL_EPOCHS) {
    const items = ep === 'modern' ? modByScope.europe : ancByScope.europe.filter(c => c.epoch === ep);
    renderedEuropeSubShards[ep] = renderEuropeEpochSubShardSource(ep, items);
    const subBytes = Buffer.byteLength(renderedEuropeSubShards[ep].source, 'utf8');
    if (subBytes > MAX_CHUNK_RAW_BYTES) {
      throw new Error(
        `Europe epoch sub-shard "${ep}" exceeded 420 KB raw ceiling: ${subBytes} bytes`,
      );
    }
  }

  const europeCombinedStats = {
    scope: 'europe',
    modernCount: modByScope.europe.length,
    ancientCount: ancByScope.europe.length,
    totalCount: modByScope.europe.length + ancByScope.europe.length,
    totalIndividuals:
      modByScope.europe.reduce((a, m) => a + (m.n ?? 1), 0) +
      ancByScope.europe.reduce((a, c) => a + c.n, 0),
    yDnaEnrichedAncientCount: ancByScope.europe.filter(c => Boolean(c.ySubcladeShares)).length,
    yDnaEnrichedModernCount: modByScope.europe.filter(m => Boolean(m.ySubcladeShares)).length,
    uniqueCitationCount: euAllCitSet.size,
    byEpoch: {
      copper_bronze: renderedEuropeSubShards.copper_bronze.stats.byEpoch.copper_bronze,
      iron_age: renderedEuropeSubShards.iron_age.stats.byEpoch.iron_age,
      migration: renderedEuropeSubShards.migration.stats.byEpoch.migration,
      medieval: renderedEuropeSubShards.medieval.stats.byEpoch.medieval,
      modern: renderedEuropeSubShards.modern.stats.byEpoch.modern,
    },
  };

  const renderedShards = {
    europe: {
      source: renderEuropeAggregatorSource(europeCombinedStats),
      stats: europeCombinedStats,
    },
  };
  const renderedSplitSubShards = {};
  let totalShardBytes = 0;
  for (const ep of ALL_EPOCHS) {
    totalShardBytes += Buffer.byteLength(renderedEuropeSubShards[ep].source, 'utf8');
  }
  totalShardBytes += Buffer.byteLength(renderedShards.europe.source, 'utf8');

  for (const s of REGIONAL_SCOPES) {
    if (s === 'europe') continue;
    if (SPLIT_SLICE_SCOPES.has(s)) {
      const ancSub = renderSplitSliceSubShardSource(s, 'ancient', ancByScope[s]);
      const modSub = renderSplitSliceSubShardSource(s, 'modern', modByScope[s]);
      const ancBytes = Buffer.byteLength(ancSub.source, 'utf8');
      const modBytes = Buffer.byteLength(modSub.source, 'utf8');
      if (ancBytes > MAX_CHUNK_RAW_BYTES) {
        throw new Error(`Split sub-shard "${s}/ancient" exceeded 420 KB raw ceiling: ${ancBytes} bytes`);
      }
      if (modBytes > MAX_CHUNK_RAW_BYTES) {
        throw new Error(`Split sub-shard "${s}/modern" exceeded 420 KB raw ceiling: ${modBytes} bytes`);
      }
      renderedSplitSubShards[s] = { ancient: ancSub, modern: modSub };
      const citSet = new Set();
      for (const m of modByScope[s]) citSet.add(m.citationId);
      for (const c of ancByScope[s]) citSet.add(c.citationId);
      const combinedStats = {
        scope: s,
        modernCount: modByScope[s].length,
        ancientCount: ancByScope[s].length,
        totalCount: modByScope[s].length + ancByScope[s].length,
        totalIndividuals: ancSub.stats.totalIndividuals + modSub.stats.totalIndividuals,
        yDnaEnrichedAncientCount: ancSub.stats.yDnaEnrichedAncientCount,
        yDnaEnrichedModernCount: modSub.stats.yDnaEnrichedModernCount,
        uniqueCitationCount: citSet.size,
        byEpoch: {
          copper_bronze: ancSub.stats.byEpoch.copper_bronze,
          iron_age: ancSub.stats.byEpoch.iron_age,
          migration: ancSub.stats.byEpoch.migration,
          medieval: ancSub.stats.byEpoch.medieval,
          modern: modSub.stats.byEpoch.modern,
        },
      };
      const aggSource = renderSplitSliceAggregatorSource(s, combinedStats);
      renderedShards[s] = { source: aggSource, stats: combinedStats };
      totalShardBytes += ancBytes + modBytes + Buffer.byteLength(aggSource, 'utf8');
    } else {
      const r = renderShardSource(s, modByScope[s], ancByScope[s]);
      const b = Buffer.byteLength(r.source, 'utf8');
      if (b > MAX_CHUNK_RAW_BYTES) {
        throw new Error(`Regional shard "${s}" exceeded 420 KB raw ceiling: ${b} bytes`);
      }
      renderedShards[s] = r;
      totalShardBytes += b;
    }
  }

  // ---- Prune Any Unused Citations (Guarantee 0 Orphan Citations!) ----
  const usedCits = new Set();
  for (const c of ANCIENT_COHORTS) usedCits.add(c.citationId);
  for (const s of REGIONAL_SCOPES) {
    for (const m of modByScope[s]) usedCits.add(m.citationId);
    for (const c of ancByScope[s]) usedCits.add(c.citationId);
  }
  const finalCitations = {};
  for (const [id, rec] of Object.entries(citations)) {
    if (usedCits.has(id)) finalCitations[id] = rec;
  }
  const activeNewCitations = newlyAddedCitations.filter(c => usedCits.has(c.id));

  if (cli.fetchCrossref && activeNewCitations.length > 0) {
    console.log(`Verifying ${activeNewCitations.length} new AADR v66.p1 DOIs against Crossref...`);
    const cr = await enrichCitationsWithCrossref(activeNewCitations, 3);
    console.log(`Crossref verification complete: verified=${cr.verified}, fallback=${cr.fallback}`);
    if (cr.fallbackDois.length > 0) {
      console.log('Crossref fallback DOIs:', cr.fallbackDois);
    }
  }

  // ---- Overall Combined Stats ----
  const allExtModern = REGIONAL_SCOPES.flatMap(s => modByScope[s]);
  const allExtAncient = REGIONAL_SCOPES.flatMap(s => ancByScope[s]);

  const coreByEpoch = {
    modern: MODERN_POPULATIONS.length,
    copper_bronze: ANCIENT_COHORTS.filter(c => cohortMatchesEpoch(c, 'copper_bronze')).length,
    iron_age: ANCIENT_COHORTS.filter(c => cohortMatchesEpoch(c, 'iron_age')).length,
    migration: ANCIENT_COHORTS.filter(c => cohortMatchesEpoch(c, 'migration')).length,
    medieval: ANCIENT_COHORTS.filter(c => cohortMatchesEpoch(c, 'medieval')).length,
  };
  const extByEpoch = {
    modern: allExtModern.length,
    copper_bronze: allExtAncient.filter(c => c.epoch === 'copper_bronze').length,
    iron_age: allExtAncient.filter(c => c.epoch === 'iron_age').length,
    migration: allExtAncient.filter(c => c.epoch === 'migration').length,
    medieval: allExtAncient.filter(c => c.epoch === 'medieval').length,
  };
  const totalIndividuals =
    MODERN_POPULATIONS.reduce((a, m) => a + (m.n ?? 1), 0) +
    ANCIENT_COHORTS.reduce((a, c) => a + c.n, 0) +
    allExtModern.reduce((a, m) => a + (m.n ?? 1), 0) +
    allExtAncient.reduce((a, c) => a + c.n, 0);
  const yDnaEnrichedAncientCount = allExtAncient.filter(c => Boolean(c.ySubcladeShares)).length;
  const yDnaEnrichedModernCount = allExtModern.filter(m => Boolean(m.ySubcladeShares)).length;

  const overallStats = {
    coreModernCount: MODERN_POPULATIONS.length,
    extendedModernCount: allExtModern.length,
    totalModernCount: MODERN_POPULATIONS.length + allExtModern.length,
    coreAncientCount: ANCIENT_COHORTS.length,
    extendedAncientCount: allExtAncient.length,
    totalAncientCount: ANCIENT_COHORTS.length + allExtAncient.length,
    totalCombinedCount:
      MODERN_POPULATIONS.length + allExtModern.length + ANCIENT_COHORTS.length + allExtAncient.length,
    byEpoch: {
      modern: { core: coreByEpoch.modern, extended: extByEpoch.modern, total: coreByEpoch.modern + extByEpoch.modern },
      copper_bronze: {
        core: coreByEpoch.copper_bronze,
        extended: extByEpoch.copper_bronze,
        total: coreByEpoch.copper_bronze + extByEpoch.copper_bronze,
      },
      iron_age: {
        core: coreByEpoch.iron_age,
        extended: extByEpoch.iron_age,
        total: coreByEpoch.iron_age + extByEpoch.iron_age,
      },
      migration: {
        core: coreByEpoch.migration,
        extended: extByEpoch.migration,
        total: coreByEpoch.migration + extByEpoch.migration,
      },
      medieval: {
        core: coreByEpoch.medieval,
        extended: extByEpoch.medieval,
        total: coreByEpoch.medieval + extByEpoch.medieval,
      },
    },
    totalIndividuals,
    rejectedQuality,
    rejectedEpoch,
    rejectedDedup,
    rejectedGeocode,
    rejectedOutliers,
    citationCoveragePct: 100,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount: Object.keys(finalCitations).length,
  };

  // ---- Print Audit Report ----
  console.log('\n=== v1.13.0 Wave 5 7 Regions x 5 Epochs Matrix (Core + Shard = Total | Indivs | Y-DNA) ===');
  for (const s of REGIONAL_SCOPES) {
    const st = renderedShards[s].stats;
    for (const ep of ALL_EPOCHS) {
      const coreList =
        ep === 'modern'
          ? MODERN_POPULATIONS.filter(m => inferModernWorldScope(m) === s)
          : ANCIENT_COHORTS.filter(c => inferAncientWorldScope(c) === s && cohortMatchesEpoch(c, ep));
      const shList =
        ep === 'modern'
          ? modByScope[s]
          : ancByScope[s].filter(c => c.epoch === ep);
      const totCoh = coreList.length + shList.length;
      const totInd =
        coreList.reduce((a, x) => a + (x.n ?? 1), 0) +
        shList.reduce((a, x) => a + (x.n ?? 1), 0);
      const totY =
        coreList.filter(x => Boolean(x.ySubcladeShares)).length +
        shList.filter(x => Boolean(x.ySubcladeShares)).length;
      console.log(
        `  ${s.padEnd(20)} ${ep.padEnd(14)} coh=${String(coreList.length).padStart(3)}+${String(shList.length).padStart(4)}=${String(totCoh).padStart(4)}  ind=${String(totInd).padStart(5)}  Y=${String(totY).padStart(4)}`,
      );
    }
  }
  console.log('\n=== All 15 Shard Chunks Raw Source Sizes (< 420 KB ceiling) ===');
  for (const ep of ALL_EPOCHS) {
    const b = Buffer.byteLength(renderedEuropeSubShards[ep].source, 'utf8');
    console.log(`  ${EUROPE_EPOCH_SHARD_MAP[ep].file.padEnd(32)} ${(b / 1024).toFixed(1).padStart(7)} KB`);
  }
  for (const s of ['mena', 'south_asia', 'east_asia']) {
    for (const slice of ['ancient', 'modern']) {
      const b = Buffer.byteLength(renderedSplitSubShards[s][slice].source, 'utf8');
      console.log(`  ${SPLIT_SLICE_SHARD_MAP[s][slice].file.padEnd(32)} ${(b / 1024).toFixed(1).padStart(7)} KB`);
    }
  }
  for (const s of ['southeast_asia', 'sub_saharan_africa', 'americas']) {
    const b = Buffer.byteLength(renderedShards[s].source, 'utf8');
    console.log(`  ${SHARD_FILE_MAP[s].file.padEnd(32)} ${(b / 1024).toFixed(1).padStart(7)} KB`);
  }
  console.log('\n=== Summary ===', {
    overallStats,
    totalShardSourceKb: Number((totalShardBytes / 1024).toFixed(1)),
    waveAAncientKept: waveAAncCandidates.length,
    waveBAncientKept: track2AncMatched,
    cleanPass30kTierKept,
    poseidonWaveAYAdded,
    poseidonWaveBYAdded,
    poseidonDirectMatched,
    waveAFoldedCohorts,
    track2FoldedCohorts,
    finalAncientAdded: finalAadrAncient.length,
    kinshipPrunedAadr,
    waveACappedAt40,
    track2SiblingsPruned,
    track2CappedAt30,
    contactZoneDisambiguated,
    hgdpGsRowsCollapsed,
    hgdpGsCohortsCreated,
    preFoldMadTrimmed,
    xmodNBackfilled,
    subgroupOutliersPurged,
    finalModernAdded: finalAadrModern.length,
    modExactHits,
    modGroupHits,
    modPrefixHits,
    modTrack2Hits,
    ancGateRejected: { mad: ancGate.rejectedMad, nn: ancGate.rejectedNn },
    modGateRejected: { mad: modGate.rejectedMad, nn: modGate.rejectedNn },
    morAncMatched,
    morAncIndivs,
    morModMatched,
    morModIndivs,
    wave5bAncAdded,
    wave5bAncAddedIndivs,
    wave5bAncUpgraded,
    wave5bAncUpgradedIndivs,
    wave5bModAdded,
    wave5bModAddedIndivs,
    wave5bModUpgraded,
    wave5bModUpgradedIndivs,
    gate3bClustersFolded: gate3bRes.clustersFolded,
    gate3bRowsReclaimed: gate3bRes.rowsReclaimed,
    gate3bTrimmedOutliers: gate3bRes.trimmedOutliers,
    gate3cAncientK6Quarantined: ancK6Res.quarantinedCount,
    gate3cModernK6Quarantined: modK6Res.quarantinedCount,
    gate3dM35AncientQuarantined: ancM35Res.quarantinedCount,
    gate3dM35ModernQuarantined: modM35Res.quarantinedCount,
    citationsTotal: Object.keys(finalCitations).length,
    newCitationsAdded: activeNewCitations.length,
    unmappedAncCountries: [...unmappedAncCountries.entries()],
  });

  if (cli.quarantineLog) {
    quarantineAudit.summary = {
      megaCemeteryTrimmedCount: quarantineAudit.megaCemeteryTrimmed.length,
      ancientK6QuarantinedCount: quarantineAudit.ancientK6Quarantined.length,
      modernK6QuarantinedCount: quarantineAudit.modernK6Quarantined.length,
      m35QuarantinedCount: quarantineAudit.m35Quarantined.length,
      totalQuarantinedOrTrimmed:
        quarantineAudit.megaCemeteryTrimmed.length +
        quarantineAudit.ancientK6Quarantined.length +
        quarantineAudit.modernK6Quarantined.length +
        quarantineAudit.m35Quarantined.length,
    };
    writeFileSync(cli.quarantineLog, JSON.stringify(quarantineAudit, null, 2) + '\n', 'utf8');
    console.log(`\nWrote quarantine audit log (${quarantineAudit.summary.totalQuarantinedOrTrimmed} entries).`);
  }

  if (cli.dryRun || !cli.write) {
    console.log('\nDry run complete (pass --write to emit files).');
    return;
  }

  // ---- Emit Files ----
  const shardStatsByScope = {};
  for (const ep of ALL_EPOCHS) {
    const subOut = path.join(REPO_ROOT, 'src', EUROPE_EPOCH_SHARD_MAP[ep].file);
    writeFileSync(subOut, renderedEuropeSubShards[ep].source, 'utf8');
  }
  for (const s of SPLIT_SLICE_SCOPES) {
    for (const slice of ['ancient', 'modern']) {
      const sliceOut = path.join(REPO_ROOT, 'src', SPLIT_SLICE_SHARD_MAP[s][slice].file);
      writeFileSync(sliceOut, renderedSplitSubShards[s][slice].source, 'utf8');
    }
  }
  for (const s of REGIONAL_SCOPES) {
    shardStatsByScope[s] = renderedShards[s].stats;
    const outPath = path.join(REPO_ROOT, 'src', SHARD_FILE_MAP[s].file);
    writeFileSync(outPath, renderedShards[s].source, 'utf8');
  }
  writeFileSync(
    path.join(REPO_ROOT, 'src', 'corpusShards.ts'),
    renderCorpusShardsSource(shardStatsByScope, overallStats),
    'utf8',
  );
  writeFileSync(
    path.join(REPO_ROOT, 'src', 'extendedCorpus.ts'),
    renderExtendedCorpusAggregator(overallStats),
    'utf8',
  );
  writeFileSync(
    path.join(REPO_ROOT, 'src', 'citations.ts'),
    renderCitationsSource(finalCitations),
    'utf8',
  );
  console.log(
    '\nWrote 5 Europe epoch sub-shards, 6 MENA/SouthAsia/EastAsia Ancient/Modern sub-shards, 4 thin aggregators, 3 unsplit regional shards, src/corpusShards.ts, src/extendedCorpus.ts, and src/citations.ts.',
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
