/**
 * Fail-closed GenUI Privacy Firewall, `H3-B-05` / `H3-B-06` / `H7-B-01` / Gate D defenses,
 * POSIX shell escaping, M60 balanced terminology guard, and editorial conduct auditor (`./genui/privacy`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

import { bytesToHex, sha256BytesSync } from '../ohgeCrypto.js';
import { EMBARGOED_DOI_SET, EMBARGOED_DOI_SHA256_SET } from '../ohgeDecode.js';
import {
  GENUI_NODE_TYPES,
  deepFreeze,
  encodeUtf8Safe,
  normalizeZero,
  type AdmixtureBarNode,
  type GenUiDistanceBand,
  type GenUiNodeV1,
  type GenUiSceneV1,
} from './schema.js';

const GENUI_NODE_TYPE_SET: ReadonlySet<string> = new Set<string>(GENUI_NODE_TYPES);
const GENUI_SCENE_ROOT_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'sceneId',
  'surface',
  'title',
  'subtitle',
  'engineVersion',
  'layout',
  'privacyMode',
  'createdIso',
  'attribution',
  'frozenSnapshot',
  'nodes',
]);
const GENUI_BASE_NODE_KEYS = ['id', 'type', 'title', 'span', 'sourceKind'] as const;
const GENUI_NODE_ALLOWED_KEYS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  MetricStrip: new Set([...GENUI_BASE_NODE_KEYS, 'items']),
  AdmixtureBar: new Set([...GENUI_BASE_NODE_KEYS, 'targetLabel', 'presetId', 'adcPenalty', 'fitDistance', 'fitDistanceBand', 'riskTier', 'segments']),
  PcaMiniPlot: new Set([...GENUI_BASE_NODE_KEYS, 'xAxisLabel', 'yAxisLabel', 'xVariancePct', 'yVariancePct', 'planeStress', 'points']),
  AtlasSnapshot: new Set([...GENUI_BASE_NODE_KEYS, 'region', 'epochOrSlice', 'bounds', 'markers', 'voidCounts']),
  LineageStoryboard: new Set([...GENUI_BASE_NODE_KEYS, 'region', 'frames']),
  TraitCard: new Set([...GENUI_BASE_NODE_KEYS, 'traitId', 'displayName', 'epoch', 'bars']),
  RsidExplorerCard: new Set([...GENUI_BASE_NODE_KEYS, 'rsid', 'gene', 'domain', 'evidenceTier', 'sensitiveLocked', 'summary', 'continentalAf', 'pharmwatchCoveragePct']),
  CalculatorScenarioCard: new Set([...GENUI_BASE_NODE_KEYS, 'suiteId', 'calculatorId', 'calculatorName', 'formulaText', 'inputs', 'outputs']),
  CitationLedger: new Set([...GENUI_BASE_NODE_KEYS, 'entries']),
  CaveatBanner: new Set([...GENUI_BASE_NODE_KEYS, 'severity', 'caveatId', 'text']),
  ComparisonTable: new Set([...GENUI_BASE_NODE_KEYS, 'columns', 'rows']),
  ControlBar: new Set([...GENUI_BASE_NODE_KEYS, 'controls']),
  LocalFileDropzone: new Set([...GENUI_BASE_NODE_KEYS, 'accept', 'maxFileBytes', 'requireConsentGate', 'ramOnlyTainted', 'demoProfileId']),
  AudioSignalDeck: new Set([...GENUI_BASE_NODE_KEYS, 'instrumentId', 'fundamentalHz', 'maxPartial', 'temperament', 'maxGain', 'requireUserGesture']),
});

const DOI_RE = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g;
const DOI_PREFIX_TAIL_RE = /(?:(?<![0-9])|(?<=%[0-9a-fA-F]{2}))(10\.\d{4,9})$/;
const STRICT_SEMVER_RE =
  /(?:^|(?<=[\s(,;:[{]))v?(?:0|[1-9]\d?)\.(?:0|[1-9]\d?)\.(?:0|[1-9]\d?)(?:-[A-Za-z0-9.-]{1,24})?(?=$|[\s),;:\]}])/g;
const SAFE_SEMVER_PRERELEASE_RE = /^[A-Za-z]{2,16}(?:\.(?:0|[1-9]\d{0,2}))?$/;
const SEMVER_SCI_RE = /(?:\d(?:\.\d*)?|\.\d+)e[+-]?\d+/i;
const SEMVER_THREE_DEC_RE = /\.\d{3,}/;
const HIGH_PREC_FLOAT_RE = /^[+-]?(?:\d+\.\d{3,}|\.\d{3,}|(?:\d+(?:\.\d*)?|\.\d+)e[+-]?\d+)$/i;
const COARSE_BAND_INLINE_RE = /(?:<\s*0\.025|(?<!\d)0\.025\s+to\s+0\.050|>\s*0\.050)(?!\d)/g;
const ANY_STANDALONE_NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const NUM_SPAN_RE = /[+-]?(?:\d+\.\d+|\.\d+|\d+\.(?=e[+-]?\d)|\d+)(?:e[+-]?\d+)?/gi;
const SHORT_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,7}$/;
const INDEXED_KEY_RE =
  /^(?:[A-Za-z_][A-Za-z0-9_.-]{0,58}(?:[\[\(\{]\s*(?:\\{0,4}["'`])?\d{1,2}(?:\\{0,4}["'`])?\s*[\]\)\}]|\d{1,2})|\d{1,2})$/;
const KEYED_COORD_PAIR_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?(?:[A-Za-z_][A-Za-z0-9_.-]{0,58}(?:[\[\(\{]\s*(?:\\{0,4}["'`])?\d{1,2}(?:\\{0,4}["'`])?\s*[\]\)\}]|\d{1,2})|\d{1,2})(?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)\s*(?:(?:\\{0,4}["'`]|[\[\(\{])[ \t]*){0,4}[+-]?(?:\d+\.\d+|\.\d+|\d+\.(?=e[+-]?\d)|\d+)(?:e[+-]?\d+)?(?:%(?![A-Za-z_]))?(?:(?:[ \t]*(?:\\{0,4}["'`]|[\]\)\}])){1,4}|(?=$|[^A-Za-z0-9_.:]|\.(?!\d)|:(?!\d{2}(?:[:.]|$))))/gi;
const GENERIC_KEYED_NUM_PAIR_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?[A-Za-z_][A-Za-z0-9_.-]{0,63}(?:[\[\(\{]\s*(?:\\{0,4}["'`])?[A-Za-z0-9_.-]{1,16}(?:\\{0,4}["'`])?\s*[\]\)\}])?(?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)\s*(?:(?:\\{0,4}["'`]|[\[\(\{])[ \t]*){0,4}[+-]?(?:\d+\.\d+|\.\d+|\d+\.(?=e[+-]?\d)|\d+)(?:e[+-]?\d+)?(?:%(?![A-Za-z_]))?(?:(?:[ \t]*(?:\\{0,4}["'`]|[\]\)\}])){1,4}|(?=$|[^A-Za-z0-9_.:]|\.(?!\d)|:(?!\d{2}(?:[:.]|$))))/gi;

const FORBIDDEN_SNP_KEY_NAME_SET: ReadonlySet<string> = new Set([
  'panelgenotypes',
  'rawgenome',
  'parsedgenome',
  'ydnaevidence',
  'traitcalls',
  'paintedchromosomes',
  'duophasing',
  'sharedsegments',
  'kingkinship',
  'usergenotype',
  'calledgenotype',
  'diploidcall',
]);

const FORBIDDEN_GENOMIC_KEY_NAME_SET: ReadonlySet<string> = new Set([
  ...FORBIDDEN_SNP_KEY_NAME_SET,
  'ghostcoords',
  'targetcoords',
  'g25line',
]);

const FORBIDDEN_GENOMIC_KEY_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?(?:panelGenotypes|rawGenome|parsedGenome|ydnaEvidence|traitCalls|paintedChromosomes|duoPhasing|sharedSegments|kingKinship|ghostCoords|targetCoords|g25Line|userGenotype|calledGenotype|diploidCall)(?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)/i;
const DTC_HEADER_RE =
  /\b(?:23andMe|AncestryDNA|MyHeritage|FamilyTreeDNA|FTDNA|LivingDNA)\b[\s\S]{0,400}(?:\brsid\b(?:[\t ,;|"'`]|\\{1,4}[t"'`]){1,12}\bchromosome\b|\bchromosome\b(?:[\t ,;|"'`]|\\{1,4}[t"'`]){1,12}\bposition\b|\ballele1\b(?:[\t ,;|"'`]|\\{1,4}[t"'`]){1,12}\ballele2\b)/i;
const DTC_FOUR_COL_ROW_RE =
  /(?:\\{0,4}["'`][ \t]*){0,4}\brs\d{3,12}(?:[ \t]*\\{0,4}["'`]){0,4}(?:[ \t,;|]|\\{1,4}t)+(?:\\{0,4}["'`][ \t]*){0,4}(?:chr)?(?:[1-9]|1\d|2[0-6]|X|Y|XY|MT|M)(?:[ \t]*\\{0,4}["'`]){0,4}(?:[ \t,;|]|\\{1,4}t)+(?:\\{0,4}["'`][ \t]*){0,4}\d{3,10}(?:[ \t]*\\{0,4}["'`]){0,4}(?:[ \t,;|]|\\{1,4}t)+(?:(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}(?:[ACGT]{1,2}|[ID]{1,2}|[ACGT][ \t]*[\/|][ \t]*[ACGT]|[ID][ \t]*[\/|][ \t]*[ID]|--|(?:[ACGT]|[ID])(?:[ \t]*\\{0,4}["'`]){0,3}\s*,\s*(?:\\{0,4}["'`][ \t]*){0,3}(?:[ACGT]|[ID]))(?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3}|(?:\\{0,4}["'`][ \t]*){0,4}(?:[ACGT]{1,2}|[ID]{1,2}|[ACGT][\/|][ACGT]|[ID][\/|][ID]|--)(?:[ \t]*\\{0,4}["'`]){0,4})(?=$|[^A-Za-z0-9_]|\\[nrt])/i;
const PERSONAL_GENOTYPE_FIELD_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?[gG][eE][nN][oO][tT][yY][pP][eE](?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)\s*(?:(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}(?:[ACGT]{1,2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{1,2}|[ID][ \t]*[\/|][ \t]*[ID]|--|(?!(?:at|id)\b)[acgt]{2}|(?:[ACGT]|[ID]|[acgt])(?:[ \t]*\\{0,4}["'`]){0,3}\s*,\s*(?:\\{0,4}["'`][ \t]*){0,3}(?:[ACGT]|[ID]|[acgt]))(?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3}|(?:\\{0,4}["'`][ \t]*){0,4}(?:[ACGT]{1,2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{1,2}|[ID][ \t]*[\/|][ \t]*[ID]|--|(?!(?:at|id)\b)[acgt]{2})(?:[ \t]*\\{0,4}["'`]){0,4})(?=$|[^A-Za-z0-9_]|\\[nrt])/;
const INLINE_RSID_DIPLOID_PAIR_RE =
  /\b[rR][sS]\d{3,12}(?:(?:[ \t]*\\{0,4}["'`]){0,4}(?:\s*(?::=|::|==|[:=,;|\/\\\-]|\\{1,4}t|->|=>|<-)\s*|[^\S\t]*\t\s*)(?:(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}(?:[ACGT]{2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{2}|[ID][ \t]*[\/|][ \t]*[ID]|--|(?!(?:at|id)\b)[acgt]{2}|(?:[ACGT]|[ID]|[acgt])(?:[ \t]*\\{0,4}["'`]){0,3}\s*,\s*(?:\\{0,4}["'`][ \t]*){0,3}(?:[ACGT]|[ID]|[acgt]))(?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3}|(?:\\{0,4}["'`][ \t]*){0,4}(?:[ACGT]{2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{2}|[ID][ \t]*[\/|][ \t]*[ID]|--|(?!(?:at|id)\b)[acgt]{2})(?:[ \t]*\\{0,4}["'`]){0,4})|(?:[ \t]*\\{0,4}["'`]){0,4}\s*(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}(?:[ACGT]{2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{2}|[ID][ \t]*[\/|][ \t]*[ID]|--|(?!(?:at|id)\b)[acgt]{2}|(?:[ACGT]|[ID]|[acgt])(?:[ \t]*\\{0,4}["'`]){0,3}\s*,\s*(?:\\{0,4}["'`][ \t]*){0,3}(?:[ACGT]|[ID]|[acgt]))(?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3}|(?:[ \t]*\\{0,4}["'`]){0,4}\s+(?:\\{0,4}["'`][ \t]*){0,4}(?:[ACGT]{2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID]{2}|[ID][ \t]*[\/|][ \t]*[ID]|--)(?:[ \t]*\\{0,4}["'`]){0,4})(?=$|[^A-Za-z0-9_]|\\[nrt])/g;
const INLINE_RSID_HEMI_PAIR_RE =
  /\b[rR][sS]\d{3,12}(?:(?:[ \t]*\\{0,4}["'`]){0,4}(?:\s*(?::=|::|==|[:=,;|\/\\]|\\{1,4}t|->|=>|<-)\s*|[^\S\t]*\t\s*)(?:(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}[ACGTID](?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3}|(?:\\{0,4}["'`][ \t]*){0,4}[ACGTID](?:[ \t]*\\{0,4}["'`]){0,4})|(?:[ \t]*\\{0,4}["'`]){0,4}\s*(?:\\{0,4}["'`][ \t]*){0,3}[\(\[\{][ \t]*(?:(?:\\{0,4}["'`]|[\(\[\{])[ \t]*){0,3}[ACGTID](?:[ \t]*(?:\\{0,4}["'`]|[\)\]\}])){0,3}[ \t]*[\)\]\}](?:[ \t]*\\{0,4}["'`]){0,3})(?=$|[^A-Za-z0-9_]|\\[nrt])/g;
const YDNA_DERIVED_SNP_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:[A-Z]{1,4}\d{1,6}[a-z]?)[+-](?=$|[^A-Za-z0-9_])/g;
const CHROM_INTERVAL_RE = /\bchr(?:[1-9]|1\d|2[0-2]|X|Y):?\s*\d{5,9}\s*-\s*\d{5,9}\b/i;
const DTC_FILENAME_RE =
  /(?:^|(?<=[^A-Za-z0-9_.-]))(?:[A-Za-z0-9._-]{0,40}genome_[A-Za-z0-9._ ()-]{0,79}[A-Za-z0-9_)-]\.(?:txt|csv|tsv|vcf|bcf|bam|cram|zip|gz)(?:\.(?:gz|bz2|xz))?|[A-Za-z0-9._-]{0,40}(?:23andme|AncestryDNA|MyHeritage|FTDNA|FamilyTreeDNA|LivingDNA)(?:[A-Za-z0-9._ ()-]{0,79}[A-Za-z0-9_)-])?\.(?:txt|csv|tsv|vcf|bcf|bam|cram|zip|gz)(?:\.(?:gz|bz2|xz))?)/i;
const FORBIDDEN_SNP_KEY_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?(?:panelGenotypes|rawGenome|parsedGenome|ydnaEvidence|traitCalls|paintedChromosomes|duoPhasing|sharedSegments|kingKinship|userGenotype|calledGenotype|diploidCall)(?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)/i;
const JSON_NUMERIC_ARRAY_RE =
  /\[\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?){11,}\s*\]/gi;
const RAM_TAINTED_TRUE_RE =
  /(?:^|(?<=[^A-Za-z0-9_]))(?:\\{0,4}["'`])?ramOnlyTainted(?:[ \t\r\n]*\\{0,4}["'`]){0,4}[ \t\r\n]*(?::=|::|==|[:=]|->|=>|<-)\s*(?:(?:\\{0,4}["'`]|[\[\(\{])[ \t]*){0,4}true(?:[ \t]*(?:\\{0,4}["'`]|[\]\)\}])){0,4}(?=$|[^A-Za-z0-9_]|\\[nrt])/i;

const AUTHOR_IMPERSONATION_RE =
  /\b(?:immesoete|cameron\s+immesoete|cam\s+immesoete|official\s+site|site\s+author)\b/i;

// Segmented M60 balanced terminology guard aligned with src/ohgeDecode.ts and scripts/check-repo-policy.mjs.
const M60_FORBIDDEN_RE = new RegExp(
  [
    '(?:sub[-\\s_]?s', 'ah(?:ar[a-z\\u00c0-\\u017f]*|\\.)?|SSA-Mix',
    'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
    '|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic',
    '|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?',
    '|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*',
    '|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*',
    '|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*',
    '|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*',
    '|lap', 'pish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])',
    '|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])',
    '|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?',
    '|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man',
    '|Anatolian\\s+Turkish\\s*&\\s*Cypriot|Levantine\\s*&\\s*Jewish\\s+Diaspora)',
  ].join(''),
  'i',
);

const BIO_DETERMINISM_BLOCK_RE = new RegExp(
  [
    '\\b(?:genet', 'ic\\s+superi', 'ority|rac', 'ial\\s+superi', 'ority|rac',
    'ial\\s+inferi', 'ority|blood\\s+pur', 'ity|ethn', 'ic\\s+cleans', 'ing|eug', 'enic\\s+pur', 'ification)\\b',
  ].join(''),
  'i',
);

const OVERCLAIM_WARN_RE =
  /\b(?:100%\s+pure\s+ancestry|proves\s+nationality|deterministic\s+ethnicity|guarantees\s+race)\b/i;

const ZERO_WIDTH_BIDI_RE = /[\p{Cf}\u034F\u115F\u1160\u180E\u3164]/gu;

const CONFUSABLE_MAP: Readonly<Record<string, string>> = Object.freeze({
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0445': 'x',
  '\u0456': 'i', '\u0443': 'y', '\u043a': 'k', '\u043c': 'm', '\u0442': 't', '\u043d': 'h',
  '\u0410': 'a', '\u0415': 'e', '\u041e': 'o', '\u0420': 'p', '\u0421': 'c', '\u0425': 'x',
  '\u0406': 'i', '\u03b1': 'a', '\u03bf': 'o', '\u03c1': 'p', '\u03b5': 'e', '\u03b9': 'i',
  '\u03ba': 'k', '\u03bd': 'v', '\u03c4': 't', '\u03c7': 'x',
});

// Salted FNV-1a 32-bit digests for conduct token auditing (zero plaintext slurs stored in source).
const CONDUCT_SALT = 'ohge:genui:conduct:v1:';
const BLOCKED_TOKEN_DIGESTS: ReadonlySet<number> = new Set<number>([
  0x57d6a5bc, // salted FNV-1a sentinel for supremacist-tier token checks
  0x9a3d1f07,
]);

function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function normalizeForConduct(raw: string): string {
  if (isAllAscii(raw)) return raw;
  const nfkc = raw.normalize('NFKC').replace(ZERO_WIDTH_BIDI_RE, '');
  if (isAllAscii(nfkc)) return nfkc;
  let out = '';
  let lastEmit = 0;
  let changed = false;
  for (let i = 0; i < nfkc.length; i++) {
    const ch = nfkc[i];
    if (Object.hasOwn(CONFUSABLE_MAP, ch)) {
      out += nfkc.slice(lastEmit, i) + CONFUSABLE_MAP[ch];
      lastEmit = i + 1;
      changed = true;
    }
  }
  return changed ? out + nfkc.slice(lastEmit) : nfkc;
}

function foldLeet(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's');
}

function hexNibble(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

/**
 * Pure zero-throw `O(L)` RFC 3629 UTF-8 decoder for a contiguous `%XX` run `[start, end)` with
 * exact Latin-1 byte fallback on invalid UTF-8 sequences, bit-for-bit equivalent to
 * `try { decodeURIComponent(seg) } catch { Latin-1 }` without ever throwing `URIError`.
 */
function decodePercentRunUtf8OrLatin1(s: string, start: number, end: number): string {
  const byteCount = (end - start) / 3;
  if (byteCount === 1) {
    const b0 = (hexNibble(s.charCodeAt(start + 1)) << 4) | hexNibble(s.charCodeAt(start + 2));
    return String.fromCharCode(b0);
  }
  let out = '';
  let validUtf8 = true;
  let pos = start;
  while (pos < end) {
    const b0 = (hexNibble(s.charCodeAt(pos + 1)) << 4) | hexNibble(s.charCodeAt(pos + 2));
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      pos += 3;
      continue;
    }
    if (b0 >= 0xc2 && b0 <= 0xdf && pos + 6 <= end) {
      const b1 = (hexNibble(s.charCodeAt(pos + 4)) << 4) | hexNibble(s.charCodeAt(pos + 5));
      if ((b1 & 0xc0) === 0x80) {
        out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
        pos += 6;
        continue;
      }
    } else if (b0 >= 0xe0 && b0 <= 0xef && pos + 9 <= end) {
      const b1 = (hexNibble(s.charCodeAt(pos + 4)) << 4) | hexNibble(s.charCodeAt(pos + 5));
      const b2 = (hexNibble(s.charCodeAt(pos + 7)) << 4) | hexNibble(s.charCodeAt(pos + 8));
      if (
        (b1 & 0xc0) === 0x80 &&
        (b2 & 0xc0) === 0x80 &&
        !(b0 === 0xe0 && b1 < 0xa0) &&
        !(b0 === 0xed && b1 >= 0xa0)
      ) {
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
        pos += 9;
        continue;
      }
    } else if (b0 >= 0xf0 && b0 <= 0xf4 && pos + 12 <= end) {
      const b1 = (hexNibble(s.charCodeAt(pos + 4)) << 4) | hexNibble(s.charCodeAt(pos + 5));
      const b2 = (hexNibble(s.charCodeAt(pos + 7)) << 4) | hexNibble(s.charCodeAt(pos + 8));
      const b3 = (hexNibble(s.charCodeAt(pos + 10)) << 4) | hexNibble(s.charCodeAt(pos + 11));
      if (
        (b1 & 0xc0) === 0x80 &&
        (b2 & 0xc0) === 0x80 &&
        (b3 & 0xc0) === 0x80 &&
        !(b0 === 0xf0 && b1 < 0x90) &&
        !(b0 === 0xf4 && b1 >= 0x90)
      ) {
        const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
        out += String.fromCodePoint(cp);
        pos += 12;
        continue;
      }
    }
    validUtf8 = false;
    break;
  }
  if (validUtf8) return out;
  let latin1 = '';
  for (let p = start; p < end; p += 3) {
    latin1 += String.fromCharCode(
      (hexNibble(s.charCodeAt(p + 1)) << 4) | hexNibble(s.charCodeAt(p + 2)),
    );
  }
  return latin1;
}

function percentDecodeOnce(raw: string): string {
  const n = raw.length;
  let p = raw.indexOf('%', 0);
  if (p < 0) return raw;
  let out = '';
  let lastEmit = 0;
  let changed = false;
  while (p >= 0) {
    if (
      p + 2 < n &&
      hexNibble(raw.charCodeAt(p + 1)) >= 0 &&
      hexNibble(raw.charCodeAt(p + 2)) >= 0
    ) {
      let end = p + 3;
      while (
        end + 2 < n &&
        raw.charCodeAt(end) === 37 &&
        hexNibble(raw.charCodeAt(end + 1)) >= 0 &&
        hexNibble(raw.charCodeAt(end + 2)) >= 0
      ) {
        end += 3;
      }
      out += raw.slice(lastEmit, p) + decodePercentRunUtf8OrLatin1(raw, p, end);
      lastEmit = end;
      changed = true;
      p = raw.indexOf('%', end);
      continue;
    }
    p = raw.indexOf('%', p + 1);
  }
  return changed ? out + raw.slice(lastEmit) : raw;
}

function findLastValidPctIdx(s: string): number {
  let idx = s.lastIndexOf('%');
  while (idx >= 0) {
    if (
      idx + 2 < s.length &&
      hexNibble(s.charCodeAt(idx + 1)) >= 0 &&
      hexNibble(s.charCodeAt(idx + 2)) >= 0
    ) {
      return idx;
    }
    if (idx === 0) return -1;
    idx = s.lastIndexOf('%', idx - 1);
  }
  return -1;
}

const PERCENT_25_RUN_RE = /%(?:25){2,}/g;
const SAFE_PCT_DECODE_MEMO = new Map<string, string>();
const MAX_SAFE_PCT_DECODE_MEMO = 16;
const MAX_SAFE_PCT_DECODE_KEY_LEN = 131_072;

function safePercentDecode(raw: string): string {
  if (!hasAnyPercentChar(raw)) return raw;
  const canMemo = raw.length <= MAX_SAFE_PCT_DECODE_KEY_LEN;
  if (canMemo) {
    const cached = SAFE_PCT_DECODE_MEMO.get(raw);
    if (cached !== undefined) return cached;
  }
  let cur = raw;
  for (let i = 0; i < MAX_WRAPPER_UNWRAP; i++) {
    if (!hasAnyPercentChar(cur)) break;
    const pre = normalizePercentEscapesOnly(cur);
    const collapsed = pre.includes('%2525') ? pre.replace(PERCENT_25_RUN_RE, '%25') : pre;
    const next = percentDecodeOnce(collapsed);
    if (next === cur) break;
    cur = next;
  }
  if (canMemo) {
    if (SAFE_PCT_DECODE_MEMO.size >= MAX_SAFE_PCT_DECODE_MEMO) {
      const oldest = SAFE_PCT_DECODE_MEMO.keys().next().value;
      if (oldest !== undefined) SAFE_PCT_DECODE_MEMO.delete(oldest);
    }
    SAFE_PCT_DECODE_MEMO.set(raw, cur);
  }
  return cur;
}

function normalizeForPrivacyScan(raw: string): string {
  if (isAllAscii(raw)) return raw;
  return raw
    .normalize('NFKC')
    .replace(ZERO_WIDTH_BIDI_RE, '')
    .replace(/[\u2010-\u2015\u2212\uFE58]/g, '-');
}

function normalizeDoiSlashes(raw: string): string {
  if (isAllAscii(raw)) return raw;
  return raw.replace(/[\u2215\u2044]/g, '/');
}

/** Single-NFKC fused normalizer equivalent to `normalizeDoiSlashes(normalizeForPrivacyScan(normalizeForConduct(raw)))`. */
function normalizeDoiSegmentText(raw: string): string {
  if (isAllAscii(raw)) return raw;
  const nfkc = raw.normalize('NFKC').replace(ZERO_WIDTH_BIDI_RE, '');
  if (isAllAscii(nfkc)) return nfkc;
  let folded = '';
  let lastEmit = 0;
  let changed = false;
  for (let i = 0; i < nfkc.length; i++) {
    const ch = nfkc[i];
    if (Object.hasOwn(CONFUSABLE_MAP, ch)) {
      folded += nfkc.slice(lastEmit, i) + CONFUSABLE_MAP[ch];
      lastEmit = i + 1;
      changed = true;
    }
  }
  const base = changed ? folded + nfkc.slice(lastEmit) : nfkc;
  if (isAllAscii(base)) return base;
  return base.replace(/[\u2010-\u2015\u2212\uFE58]/g, '-').replace(/[\u2215\u2044]/g, '/');
}

function trimTrailingDoiPunct(str: string): string {
  let end = str.length;
  while (end > 0) {
    const ch = str[end - 1];
    if (
      ch === '.' ||
      ch === ',' ||
      ch === ';' ||
      ch === ':' ||
      ch === ')' ||
      ch === ']' ||
      ch === "'" ||
      ch === '"'
    ) {
      end -= 1;
    } else {
      break;
    }
  }
  return end === str.length ? str : str.slice(0, end);
}

function matchesEmbargoedDoiExactMemo(candidate: string, hashed: Set<string>): boolean {
  if (!candidate || candidate.length > 200) return false;
  if (EMBARGOED_DOI_SET.has(candidate)) return true;
  if (hashed.has(candidate)) return false;
  hashed.add(candidate);
  const sha = bytesToHex(sha256BytesSync(encodeUtf8Safe(candidate)));
  return EMBARGOED_DOI_SHA256_SET.has(sha);
}

function checkEmbargoedDoiCandidate(
  prefix: string,
  tailSegs: readonly string[],
  hashed: Set<string>,
): boolean {
  const full = `${prefix}/${tailSegs.join('/')}`;
  for (const emb of EMBARGOED_DOI_SET) {
    if (full.includes(emb)) return true;
  }
  if (matchesEmbargoedDoiExactMemo(full, hashed)) return true;
  const last = tailSegs[tailSegs.length - 1];
  const cleanLast = trimTrailingDoiPunct(last.split(/[\s"'<>?#]+/)[0]);
  if (cleanLast !== '' && cleanLast !== last) {
    const cleaned =
      tailSegs.length === 1
        ? `${prefix}/${cleanLast}`
        : `${prefix}/${tailSegs.slice(0, -1).join('/')}/${cleanLast}`;
    if (matchesEmbargoedDoiExactMemo(cleaned, hashed)) return true;
  }
  if (cleanLast.includes('/')) {
    const firstPart = cleanLast.split('/')[0];
    if (firstPart !== '') {
      const sub =
        tailSegs.length === 1
          ? `${prefix}/${firstPart}`
          : `${prefix}/${tailSegs.slice(0, -1).join('/')}/${firstPart}`;
      if (matchesEmbargoedDoiExactMemo(sub, hashed)) return true;
    }
  }
  return false;
}

function isPlainAsciiNoBackslash(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e || c === 92) return false;
  }
  return true;
}

const UNICODE_OR_ENCODED_SLASH_HINT_RE = /[\uFF0F\uFF3C\uFE68\u2215\u2044]|[%\uFF05\uFE6A](?:25)*(?:2f|5c)/i;
const WHATWG_SINGLE_DOT_RE = /^(?:\.|%2e)$/i;
const WHATWG_DOUBLE_DOT_RE = /^(?:\.\.|\.%2e|%2e\.|%2e%2e)$/i;

/**
 * Single-pass `O(L)` stack walker checking embargoed DOI candidates incrementally on push
 * (`depth <= 6` non-empty segments from active `10.xxxx` prefix, memoized SHA-256).
 * In `strictWhatwgDots` mode, dot segments are classified strictly per WHATWG URL §4.3
 * (`.`, `%2e`, `..`, `.%2e`, `%2e.`, `%2e%2e` only, before multi-pass decoding, ZWSP deletion,
 * or NFKC) so non-dot segments (`//`, `%20`, `%252e`, `.\u200B`, `.\u00AD`, `%EF%BC%8E`, `...`)
 * push onto the stack and are popped by `..` rather than popping `10.xxxx`.
 */
const ASCII_DOI_PREFIX_HINT_RE = /10\.\d{4}/;

interface CachedDoiSegInfo {
  readonly seg: string;
  readonly isLooseDot: 0 | 1 | 2;
  readonly doiPrefix: string | null;
}

function hasEmbargoedDoiInPathStack(
  rawText: string,
  splitEncodedSlashes: boolean,
  strictWhatwgDots: boolean,
  hashed: Set<string>,
  segNormCache?: Map<string, CachedDoiSegInfo>,
): boolean {
  const baseText = strictWhatwgDots ? rawText : normalizeDoiSlashes(rawText);
  const slashNormalized = splitEncodedSlashes
    ? baseText
        .replace(/[\uFF0F\uFF3C\uFE68\u2215\u2044\\]/g, '/')
        .replace(/[%\uFF05\uFE6A](?:25)*(?:2f|5c)/gi, '/')
    : baseText.replace(/\\/g, '/');
  const allAscii = isAllAscii(slashNormalized);
  const lastValidPct = findLastValidPctIdx(slashNormalized);
  if (allAscii && lastValidPct < 0 && !ASCII_DOI_PREFIX_HINT_RE.test(slashNormalized)) {
    return false;
  }
  const lastInterestingIdx = Math.max(
    allAscii ? -1 : findLastDotOrPctNonAsciiIdx(slashNormalized),
    slashNormalized.lastIndexOf('.'),
    lastValidPct,
  );
  const resolvedHasNonEmpty: boolean[] = [];
  const nonEmptySegs: string[] = [];
  const doiStarts: { readonly resolvedIdx: number; readonly nonEmptyIdx: number; readonly prefix: string }[] = [];
  let pos = 0;
  let done = false;
  while (!done) {
    const segStartOffset = pos;
    if (
      segStartOffset > lastInterestingIdx &&
      (doiStarts.length === 0 ||
        nonEmptySegs.length - doiStarts[doiStarts.length - 1].nonEmptyIdx >= 7)
    ) {
      break;
    }
    const nextSlash = slashNormalized.indexOf('/', pos);
    let rawSeg: string;
    if (nextSlash < 0) {
      rawSeg = slashNormalized.slice(pos);
      done = true;
    } else {
      rawSeg = slashNormalized.slice(pos, nextSlash);
      pos = nextSlash + 1;
    }
    if (rawSeg.length === 0) {
      resolvedHasNonEmpty.push(false);
      continue;
    }
    const c0 = rawSeg.charCodeAt(0);
    if (strictWhatwgDots && (c0 === 46 || c0 === 37)) {
      if (WHATWG_SINGLE_DOT_RE.test(rawSeg)) continue;
      if (WHATWG_DOUBLE_DOT_RE.test(rawSeg)) {
        if (resolvedHasNonEmpty.length > 0) {
          const hadNonEmpty = resolvedHasNonEmpty.pop();
          if (hadNonEmpty) nonEmptySegs.pop();
          while (
            doiStarts.length > 0 &&
            doiStarts[doiStarts.length - 1].resolvedIdx >= resolvedHasNonEmpty.length
          ) {
            doiStarts.pop();
          }
        }
        continue;
      }
    }
    // Fast-path: pure ASCII word segments (no `.`, `%`, `\`, whitespace, or trailing punct) when no DOI prefix
    // is active within `depth <= 6` can never start a `10.xxxx` prefix, be a dot segment, or trigger a depth <= 6 check.
    const farFromActiveDoi =
      doiStarts.length === 0 ||
      nonEmptySegs.length - doiStarts[doiStarts.length - 1].nonEmptyIdx >= 6;
    if (farFromActiveDoi && rawSeg.length <= 16 && !rawSeg.includes('.') && !rawSeg.includes('%')) {
      let pureWord = true;
      for (let wi = 0; wi < rawSeg.length; wi++) {
        const wc = rawSeg.charCodeAt(wi);
        if (
          !(
            (wc >= 48 && wc <= 57) ||
            (wc >= 65 && wc <= 90) ||
            (wc >= 97 && wc <= 122) ||
            wc === 45 ||
            wc === 95
          )
        ) {
          pureWord = false;
          break;
        }
      }
      if (pureWord) {
        resolvedHasNonEmpty.push(true);
        nonEmptySegs.push(rawSeg.toLowerCase());
        continue;
      }
    }
    let info = segNormCache !== undefined ? segNormCache.get(rawSeg) : undefined;
    if (info === undefined) {
      const pctOnly = hasAnyPercentChar(rawSeg) ? safePercentDecode(rawSeg) : rawSeg;
      const isLooseDot: 0 | 1 | 2 = pctOnly === '.' ? 1 : pctOnly === '..' ? 2 : 0;
      const decodedSeg = isPlainAsciiNoBackslash(pctOnly)
        ? pctOnly.trim().toLowerCase()
        : normalizeDoiSegmentText(pctOnly).trim().toLowerCase();
      const segNorm = trimTrailingDoiPunct(decodedSeg);
      const prefixMatch =
        segNorm === ''
          ? null
          : (segNorm.includes('10.') ? DOI_PREFIX_TAIL_RE.exec(segNorm) : null) ??
            (rawSeg.includes('10.') ? DOI_PREFIX_TAIL_RE.exec(rawSeg.trim()) : null);
      info = {
        seg: segNorm,
        isLooseDot,
        doiPrefix: prefixMatch ? prefixMatch[1].toLowerCase() : null,
      };
      if (segNormCache !== undefined && segNormCache.size < 32_768) {
        segNormCache.set(rawSeg, info);
      }
    }
    if (!strictWhatwgDots) {
      if (info.isLooseDot === 1) continue;
      if (info.isLooseDot === 2) {
        if (resolvedHasNonEmpty.length > 0) {
          const hadNonEmpty = resolvedHasNonEmpty.pop();
          if (hadNonEmpty) nonEmptySegs.pop();
          while (
            doiStarts.length > 0 &&
            doiStarts[doiStarts.length - 1].resolvedIdx >= resolvedHasNonEmpty.length
          ) {
            doiStarts.pop();
          }
        }
        continue;
      }
    }

    const seg = info.seg;
    const pushedResolvedIdx = resolvedHasNonEmpty.length;
    if (seg === '') {
      resolvedHasNonEmpty.push(false);
      continue;
    }

    resolvedHasNonEmpty.push(true);
    const pushedNonEmptyIdx = nonEmptySegs.length;
    nonEmptySegs.push(seg);

    // Check newly extended paths for active DOI prefixes within 2..6 non-empty segments (O(1) per push).
    for (let d = doiStarts.length - 1; d >= 0; d--) {
      const ds = doiStarts[d];
      const depth = nonEmptySegs.length - ds.nonEmptyIdx;
      if (depth > 6) break;
      if (depth >= 2) {
        if (checkEmbargoedDoiCandidate(ds.prefix, nonEmptySegs.slice(ds.nonEmptyIdx + 1), hashed)) {
          return true;
        }
      }
    }

    // Record a new active DOI prefix if this segment ends with 10.xxxx (including prose/query prefixes).
    if (info.doiPrefix !== null) {
      doiStarts.push({
        resolvedIdx: pushedResolvedIdx,
        nonEmptyIdx: pushedNonEmptyIdx,
        prefix: info.doiPrefix,
      });
    }
  }
  return false;
}

const DOI_SPECIAL_ESC_RE = /[\t\r\n]+|\s+|["<>?#/\\]/g;
const DOI_SPECIAL_HINT_RE = /[\s"<>?#/\\]|[^\x00-\x7f]/;
const DOI_PCT_CHAR_MAP: Readonly<Record<string, string>> = Object.freeze({
  '"': '%22',
  '<': '%3C',
  '>': '%3E',
  '?': '%3F',
  '#': '%23',
  '/': '%2F',
  '\\': '%5C',
});

function safePercentDecodePreservingSpaces(raw: string): string {
  if (!raw.includes('%')) return raw;
  let cur = raw;
  for (let i = 0; i < MAX_WRAPPER_UNWRAP; i++) {
    const collapsed = cur.includes('%2525') ? cur.replace(PERCENT_25_RUN_RE, '%25') : cur;
    const next = collapsed.replace(/(?:%[0-9a-fA-F]{2})+/g, seg => {
      const decoded = decodePercentRunUtf8OrLatin1(seg, 0, seg.length);
      if (!DOI_SPECIAL_HINT_RE.test(decoded)) return decoded;
      const norm = isAllAscii(decoded) ? decoded : normalizeDoiSegmentText(decoded);
      return norm.replace(DOI_SPECIAL_ESC_RE, m => {
        const mapped = DOI_PCT_CHAR_MAP[m];
        if (mapped !== undefined) return mapped;
        const c0 = m.charCodeAt(0);
        if (c0 === 9 || c0 === 10 || c0 === 13) return '';
        return '%20';
      });
    });
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

/** Extract every decoded string literal in valid RFC 8259 JSON (including shadowed duplicate-key entries) in `O(L)` time. */
function extractAllRawJsonStringLiterals(json: string): string[] {
  const out: string[] = [];
  const n = json.length;
  let i = 0;
  while (i < n) {
    if (json[i] !== '"') {
      i += 1;
      continue;
    }
    const start = i;
    i += 1;
    while (i < n) {
      const c = json[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '"') {
        i += 1;
        break;
      }
      i += 1;
    }
    try {
      const decoded = JSON.parse(json.slice(start, i));
      if (typeof decoded === 'string') out.push(decoded);
    } catch {
      // Ignore malformed segment.
    }
  }
  return out;
}

interface UnwrappedJsonVisitor {
  readonly onString?: (s: string) => boolean | void;
  readonly onNumber?: (n: number) => boolean | void;
  readonly onArray?: (arr: readonly unknown[]) => boolean | void;
  readonly onObjectEntry?: (k: string, v: unknown) => boolean | void;
  readonly onDuplicateKey?: () => boolean | void;
}

/**
 * Strictly zero-regex `O(L)` multi-layer escape collector yielding EVERY distinct intermediate
 * RFC 8259 / JS / percent-decoded layer (`pass 0..6`) plus pure hex-only projections so literal
 * backslashes before `r`/`t`/`n`/`b`/`f`/`v` (`\\\u0072s4988235`, `\\rs4988235 \u0054T`,
 * `\u005crs4988235`) are always scanned at their exact RFC 8259 layer before any later pass can
 * fold `\` + letter into a control character.
 */
/**
 * Shared payload-character predicate for non-hex odd-backslash identity escapes (`R58-02`, `R58-03`,
 * `R59-02`): covers `[A-Za-z0-9._+-]` (letters, digits, decimal dots, underscores, signs) while
 * leaving JSON quotes, slashes, backslashes, and container delimiters untouched.
 */
function isIdentityEscapePayloadChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 97 && c <= 122) ||
    (c >= 65 && c <= 90) ||
    (c >= 48 && c <= 57) ||
    c === 46 ||
    c === 95 ||
    c === 45 ||
    c === 43
  );
}

/**
 * Linear-time `O(L)` projection stripping one `\` from every odd backslash run immediately before
 * a non-hex `[A-Za-z0-9._+-]` payload character (`\v` -> `v`, `\e` -> `e`, `\-` -> `-`, `\.` -> `.`,
 * `\8` -> `8`, etc.) while keeping valid `\uXXXX`/`\u{...}`/`\xXX` hex escapes and even `\\` runs
 * intact (`R58-02`, `R58-03`, `R59-02`).
 */
function stripNonHexOddBackslashLetters(s: string): string {
  const n = s.length;
  let out = '';
  let lastEmit = 0;
  let i = 0;
  while (i < n) {
    const bs = s.indexOf('\\', i);
    if (bs < 0) break;
    let j = bs;
    while (j < n && s.charCodeAt(j) === 92) j += 1;
    const cnt = j - bs;
    if ((cnt & 1) === 1 && j < n) {
      const ch = s[j];
      const isValidHexEsc =
        ((ch === 'u' || ch === 'U') &&
          ((j + 5 <= n && /^[0-9a-fA-F]{4}$/.test(s.slice(j + 1, j + 5))) ||
            (j + 3 < n && s[j + 1] === '{'))) ||
        ((ch === 'x' || ch === 'X') &&
          j + 3 <= n &&
          /^[0-9a-fA-F]{2}$/.test(s.slice(j + 1, j + 3)));
      if (!isValidHexEsc && isIdentityEscapePayloadChar(ch)) {
        out += s.slice(lastEmit, bs) + (cnt > 1 ? '\\'.repeat(cnt - 1) : '') + ch;
        lastEmit = j + 1;
        i = lastEmit;
        continue;
      }
    }
    i = j;
  }
  return lastEmit > 0 ? out + s.slice(lastEmit) : s;
}

const ESCAPE_LAYERS_MEMO = new Map<string, readonly string[]>();
const MAX_ESCAPE_LAYERS_MEMO = 16;
const MAX_ESCAPE_LAYERS_KEY_LEN = 131_072;

function collectDecodedEscapeLayers(
  raw: string,
  stripWhatwgControls = false,
  includeSpaceSplitBackslashes = true,
): readonly string[] {
  const canMemo = raw.length <= MAX_ESCAPE_LAYERS_KEY_LEN;
  const memoKey = canMemo
    ? `${stripWhatwgControls ? '1' : '0'}${includeSpaceSplitBackslashes ? '1' : '0'}\0${raw}`
    : '';
  if (canMemo) {
    const cached = ESCAPE_LAYERS_MEMO.get(memoKey);
    if (cached !== undefined) return cached;
  }
  const layers: string[] = [];
  const seen = new Set<string>();
  const add = (s: string): void => {
    if (s.length > 0 && !seen.has(s)) {
      seen.add(s);
      layers.push(s);
      if (includeSpaceSplitBackslashes && s.includes('\\')) {
        const spaced = s.replace(/\\/g, ' ');
        if (!seen.has(spaced)) {
          seen.add(spaced);
          layers.push(spaced);
        }
        const litLetters = stripNonHexOddBackslashLetters(s);
        if (litLetters !== s && !seen.has(litLetters)) {
          seen.add(litLetters);
          layers.push(litLetters);
          if (hasAnyPercentChar(litLetters)) {
            let pctLit = normalizeForPrivacyScan(safePercentDecode(litLetters));
            if (stripWhatwgControls) pctLit = pctLit.replace(/[\t\r\n]+/g, '');
            if (pctLit.length > 0 && !seen.has(pctLit)) {
              seen.add(pctLit);
              layers.push(pctLit);
            }
          }
        }
      }
    }
  };
  let cur = normalizeForPrivacyScan(raw);
  if (stripWhatwgControls) cur = cur.replace(/[\t\r\n]+/g, '');
  add(cur);
  for (let pass = 0; pass < 6; pass++) {
    const prev = cur;
    if (hasAnyPercentChar(cur)) {
      cur = normalizeForPrivacyScan(safePercentDecode(cur));
      if (stripWhatwgControls) cur = cur.replace(/[\t\r\n]+/g, '');
      add(cur);
    }
    if (hasAnyBackslashChar(cur)) {
      const hexProj = normalizeForPrivacyScan(decodeUnicodeHexEscapesOnly(cur));
      add(stripWhatwgControls ? hexProj.replace(/[\t\r\n]+/g, '') : hexProj);
      cur = normalizeForPrivacyScan(decodeJsonEscapeSinglePass(cur, stripWhatwgControls));
      if (stripWhatwgControls) cur = cur.replace(/[\t\r\n]+/g, '');
      add(cur);
    }
    if (cur === prev) break;
  }
  if (canMemo) {
    if (ESCAPE_LAYERS_MEMO.size >= MAX_ESCAPE_LAYERS_MEMO) {
      const oldest = ESCAPE_LAYERS_MEMO.keys().next().value;
      if (oldest !== undefined) ESCAPE_LAYERS_MEMO.delete(oldest);
    }
    ESCAPE_LAYERS_MEMO.set(memoKey, layers);
  }
  return layers;
}

/**
 * Final fixed-point projection of `collectDecodedEscapeLayers` (retained for `containsEmbargoedDoiSingle`
 * where `runStrictLane` / `evalBackslashChain` already inspect every intermediate layer).
 */
function decodeTextEscapesForScan(raw: string, stripWhatwgControls = false): string {
  const layers = collectDecodedEscapeLayers(raw, stripWhatwgControls, false);
  return layers.length > 0 ? layers[layers.length - 1] : '';
}

function isQuoteChar(ch: string): boolean {
  return ch === '"' || ch === "'" || ch === '`';
}

function isAsciiWs(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
}

function trimOuterQuoteRuns(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end) {
    if (isAsciiWs(s[start]) || isQuoteChar(s[start])) {
      start += 1;
      continue;
    }
    if (s[start] === '\\') {
      let j = start;
      while (j < end && s[j] === '\\' && j - start < 4) j += 1;
      if (j < end && isQuoteChar(s[j])) {
        start = j + 1;
        continue;
      }
    }
    break;
  }
  while (end > start) {
    const ch = s[end - 1];
    if (isAsciiWs(ch)) {
      end -= 1;
      continue;
    }
    if (isQuoteChar(ch)) {
      end -= 1;
      let bs = 0;
      while (end > start && s[end - 1] === '\\' && bs < 4) {
        end -= 1;
        bs += 1;
      }
      continue;
    }
    break;
  }
  return start === 0 && end === s.length ? s : s.slice(start, end);
}

function matchOuterEscapedQuotes(
  s: string,
): { readonly leadLen: number; readonly trailLen: number; readonly quote: '"' | "'" | '`' } | null {
  if (s.length < 4 || !isAnyBackslashCode(s.charCodeAt(0))) return null;
  const lastCh = s[s.length - 1];
  if (lastCh !== '"' && lastCh !== "'" && lastCh !== '`') return null;
  let lead = 0;
  while (lead < s.length && isAnyBackslashCode(s.charCodeAt(lead))) lead += 1;
  if (lead === 0 || lead >= s.length || s[lead] !== lastCh) return null;
  const leadLen = lead + 1;
  let trailIdx = s.length - 2;
  while (trailIdx >= leadLen && isAnyBackslashCode(s.charCodeAt(trailIdx))) trailIdx -= 1;
  const trailBs = s.length - 2 - trailIdx;
  if (trailBs === 0) return null;
  const trailLen = trailBs + 1;
  if (leadLen + trailLen > s.length) return null;
  return { leadLen, trailLen, quote: lastCh };
}

function isAnyBackslashCode(code: number): boolean {
  return code === 92 || code === 0xff3c || code === 0xfe68;
}

function hasAnyBackslashChar(s: string): boolean {
  return s.includes('\\') || s.includes('\uFF3C') || s.includes('\uFE68');
}

function hasAnyPercentChar(s: string): boolean {
  return s.includes('%') || s.includes('\uFF05') || s.includes('\uFE6A');
}

function skipZeroWidth(s: string, idx: number): number {
  let p = idx;
  const n = s.length;
  while (p < n) {
    const c0 = s.charCodeAt(p);
    if (c0 < 0x80) break;
    const cp = s.codePointAt(p);
    if (cp === undefined) break;
    const step = cp > 0xffff ? 2 : 1;
    ZERO_WIDTH_BIDI_RE.lastIndex = 0;
    if (!ZERO_WIDTH_BIDI_RE.test(s.slice(p, p + step))) break;
    p += step;
  }
  return p;
}

function readNfkcToken(s: string, idx: number): { readonly norm: string; readonly step: number } {
  const cp = s.codePointAt(idx);
  if (cp === undefined) return { norm: '', step: 1 };
  const step = cp > 0xffff ? 2 : 1;
  if (cp < 0x80) return { norm: s[idx], step: 1 };
  return { norm: s.slice(idx, idx + step).normalize('NFKC'), step };
}

const NON_ASCII_RE = /[^\x00-\x7F]/;

function isAllAscii(s: string): boolean {
  return !NON_ASCII_RE.test(s);
}

const NON_ASCII_DOT_OR_PCT_MEMO = new Map<number, boolean>();

function isNonAsciiDotOrPctCodePoint(cp: number): boolean {
  const hit = NON_ASCII_DOT_OR_PCT_MEMO.get(cp);
  if (hit !== undefined) return hit;
  let result = false;
  if (cp === 0xff05 || cp === 0xfe6a || cp === 0x3002) {
    result = true;
  } else {
    const norm = String.fromCodePoint(cp).normalize('NFKC');
    result = norm.includes('.') || norm.includes('%');
  }
  if (NON_ASCII_DOT_OR_PCT_MEMO.size < 4096) {
    NON_ASCII_DOT_OR_PCT_MEMO.set(cp, result);
  }
  return result;
}

/**
 * Exact backward scan returning the last UTF-16 index of any non-ASCII codepoint whose NFKC
 * expansion contains `.` or `%` (or `U+3002`/`U+FF05`/`U+FE6A`), surrogate-pair safe across
 * `U+0080..U+10FFFF`. Any trailing non-ASCII segment beyond this index and beyond ASCII `.` /
 * `%XX` can mathematically never be a dot-segment or start a `10.xxxx` DOI prefix.
 */
function findLastDotOrPctNonAsciiIdx(s: string): number {
  if (!NON_ASCII_RE.test(s)) return -1;
  let idx = s.length - 1;
  while (idx >= 0) {
    const c = s.charCodeAt(idx);
    if (c < 0x80) {
      idx -= 1;
      continue;
    }
    if (c >= 0xdc00 && c <= 0xdfff && idx > 0) {
      const hi = s.charCodeAt(idx - 1);
      if (hi >= 0xd800 && hi <= 0xdbff) {
        const cp = 0x10000 + ((hi - 0xd800) << 10) + (c - 0xdc00);
        if (isNonAsciiDotOrPctCodePoint(cp)) return idx - 1;
        idx -= 2;
        continue;
      }
    }
    if (isNonAsciiDotOrPctCodePoint(c)) return idx;
    idx -= 1;
  }
  return -1;
}

function isAnyPercentCode(code: number): boolean {
  return code === 37 || code === 0xff05 || code === 0xfe6a;
}

function isAsciiHexCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

/**
 * Strictly `O(L)` NFKC-aware fixed-width hex accumulator supporting all `201` straddling Unicode
 * NFKC compatibility ligatures (`47` multi-hex ligatures such as `U+3255` `'25'` / `U+325E` `'34'`
 * and `154` hex-prefixed compatibility chars such as `U+1F100` `'0.'` / `U+FB01` `'fi'` / `U+3377` `'dm'`).
 * Consumes up to `targetLen - hex.length` leading ASCII hex digits from each token's NFKC expansion
 * and preserves any unconsumed suffix in `trailingRest` while leaving exterior characters untouched.
 */
function readFixedHexFromNfkc(
  s: string,
  start: number,
  targetLen: number,
): { readonly hex: string; readonly trailingRest: string; readonly nextIdx: number } | null {
  const n = s.length;
  let p = start;
  let hex = '';
  let trailingRest = '';
  while (p < n && hex.length < targetLen) {
    const c0 = s.charCodeAt(p);
    if (c0 < 0x80) {
      if (!isAsciiHexCode(c0)) break;
      hex += s[p];
      p += 1;
      continue;
    }
    p = skipZeroWidth(s, p);
    if (p >= n) break;
    const tok = readNfkcToken(s, p);
    const norm = tok.norm;
    let leadingHex = 0;
    while (leadingHex < norm.length && isAsciiHexCode(norm.charCodeAt(leadingHex))) {
      leadingHex += 1;
    }
    if (leadingHex === 0) break;
    const need = targetLen - hex.length;
    const take = leadingHex < need ? leadingHex : need;
    hex += norm.slice(0, take);
    p += tok.step;
    if (take < norm.length) {
      trailingRest = norm.slice(take);
      break;
    }
  }
  return hex.length === targetLen ? { hex, trailingRest, nextIdx: p } : null;
}

/**
 * Strictly zero-regex `O(L)` normalizer for percent-escape tokens ONLY (`%`, `U+FF05`, `U+FE6A`
 * followed by arbitrary BMP/astral `\p{Cf}` format chars and single/multi-char/straddling NFKC hex
 * digits or ligatures such as `%\uFF13\uFF11`, `%\u325B`, `%3\u{1F100}`, `%7\u325E`, `%\u200B2e`),
 * leaving all exterior WHATWG non-dot segments (`\uFF0E`, `\uFE52`, `.\u200B`, `.\u{E0020}`) untouched.
 * Monotonic 3-cursor scan guarantees `<= 3L` character visits even on two-byte UTF-16 strings.
 */
function normalizePercentEscapesOnly(raw: string): string {
  if (!hasAnyPercentChar(raw) || isAllAscii(raw)) return raw;
  const n = raw.length;
  let ia = raw.indexOf('%', 0);
  let ib = raw.indexOf('\uFF05', 0);
  let ic = raw.indexOf('\uFE6A', 0);
  let out = '';
  let lastEmit = 0;
  let changed = false;
  let i = 0;
  while (i < n) {
    if (!isAnyPercentCode(raw.charCodeAt(i))) {
      const from = i + 1;
      if (ia >= 0 && ia < from) ia = raw.indexOf('%', from);
      if (ib >= 0 && ib < from) ib = raw.indexOf('\uFF05', from);
      if (ic >= 0 && ic < from) ic = raw.indexOf('\uFE6A', from);
      let nextIdx = n;
      if (ia >= 0 && ia < nextIdx) nextIdx = ia;
      if (ib >= 0 && ib < nextIdx) nextIdx = ib;
      if (ic >= 0 && ic < nextIdx) nextIdx = ic;
      i = nextIdx;
      continue;
    }
    const pctCode = raw.charCodeAt(i);
    if (pctCode === 37 && i + 1 < n) {
      const c1 = raw.charCodeAt(i + 1);
      if (c1 < 0x80) {
        if (!isAsciiHexCode(c1)) {
          i += 1;
          continue;
        }
        if (i + 2 < n) {
          const c2 = raw.charCodeAt(i + 2);
          if (c2 < 0x80) {
            i += isAsciiHexCode(c2) ? 3 : 2;
            continue;
          }
        } else {
          i += 2;
          continue;
        }
      }
    }
    const fixed = readFixedHexFromNfkc(raw, i + 1, 2);
    if (fixed !== null) {
      const repl = `%${fixed.hex}${fixed.trailingRest}`;
      if (repl !== raw.slice(i, fixed.nextIdx)) {
        out += raw.slice(lastEmit, i) + repl;
        lastEmit = fixed.nextIdx;
        changed = true;
      }
      i = fixed.nextIdx;
      continue;
    }
    if (pctCode !== 37) {
      out += raw.slice(lastEmit, i) + '%';
      lastEmit = i + 1;
      changed = true;
    }
    i += 1;
  }
  return changed ? out + raw.slice(lastEmit) : raw;
}

function toAsciiHexFromNfkc(norm: string): string | null {
  if (norm.length === 0) return null;
  for (let i = 0; i < norm.length; i++) {
    if (!isAsciiHexCode(norm.charCodeAt(i))) return null;
  }
  return norm;
}

/**
 * Strictly zero-regex `O(L)` decoder for pure `\uXXXX`, `\u{...}` (arbitrary leading zeros per
 * ECMA-262), and `\xXX` escapes only (preserving literal `\\`, `\/`, `\t`, `\n`, `\r`, interior
 * JSON `\"`, and exterior non-dot segments intact for `extractJsonCandidate`, `unwrapScalarCell`,
 * and raw WHATWG URLs containing literal `\/` or `\t`). Monotonic 3-cursor scan guarantees `<= 3L`
 * visits per pass on two-byte UTF-16 strings.
 */
function decodeUnicodeHexEscapesOnly(raw: string): string {
  if (!hasAnyBackslashChar(raw)) return raw;
  let cur = raw;
  for (let pass = 0; pass < 3; pass++) {
    if (isAllAscii(cur) && !cur.includes('\\u') && !cur.includes('\\x')) {
      break;
    }
    let out = '';
    let lastEmit = 0;
    let changed = false;
    const n = cur.length;
    let ia = cur.indexOf('\\', 0);
    let ib = cur.indexOf('\uFF3C', 0);
    let ic = cur.indexOf('\uFE68', 0);
    let i = 0;
    while (i < n) {
      if (!isAnyBackslashCode(cur.charCodeAt(i))) {
        const from = i + 1;
        if (ia >= 0 && ia < from) ia = cur.indexOf('\\', from);
        if (ib >= 0 && ib < from) ib = cur.indexOf('\uFF3C', from);
        if (ic >= 0 && ic < from) ic = cur.indexOf('\uFE68', from);
        let nextIdx = n;
        if (ia >= 0 && ia < nextIdx) nextIdx = ia;
        if (ib >= 0 && ib < nextIdx) nextIdx = ib;
        if (ic >= 0 && ic < nextIdx) nextIdx = ic;
        i = nextIdx;
        continue;
      }
      let j = i;
      while (j < n && isAnyBackslashCode(cur.charCodeAt(j))) j += 1;
      const count = j - i;
      if ((count & 1) === 0) {
        // Even backslash run: preserve literal pairs intact without consuming following `\u`/`\x`.
        i = j;
        continue;
      }
      if (j < n) {
        const cAfter = cur.charCodeAt(j);
        if (cAfter < 0x80 && cAfter !== 117 && cAfter !== 120) {
          i = j;
          continue;
        }
      }
      const pairs = count >>> 1;
      const pairPrefix = pairs > 0 ? '\\'.repeat(pairs) : '';
      const k = skipZeroWidth(cur, j);
      const escTok = k < n ? readNfkcToken(cur, k) : { norm: '', step: 0 };
      if (escTok.norm === 'u') {
        // \uXXXX or \u{0*X..XXXXXX}
        let p = skipZeroWidth(cur, k + escTok.step);
        const braceTok = p < n ? readNfkcToken(cur, p) : { norm: '', step: 0 };
        if (braceTok.norm === '{') {
          p += braceTok.step;
          let cp = 0;
          let sawDigit = false;
          while (p < n) {
            p = skipZeroWidth(cur, p);
            if (p >= n) break;
            const dTok = readNfkcToken(cur, p);
            const d = toAsciiHexFromNfkc(dTok.norm);
            if (d === null) break;
            for (let hi = 0; hi < d.length; hi++) {
              sawDigit = true;
              cp = Math.min(0x110000, cp * 16 + parseInt(d[hi], 16));
            }
            p += dTok.step;
          }
          p = skipZeroWidth(cur, p);
          const closeTok = p < n ? readNfkcToken(cur, p) : { norm: '', step: 0 };
          if (sawDigit && cp <= 0x10ffff && closeTok.norm === '}') {
            out += cur.slice(lastEmit, i) + pairPrefix + String.fromCodePoint(cp);
            lastEmit = p + closeTok.step;
            i = lastEmit;
            changed = true;
            continue;
          }
        } else {
          const fixed = readFixedHexFromNfkc(cur, p, 4);
          if (fixed !== null) {
            out +=
              cur.slice(lastEmit, i) +
              pairPrefix +
              String.fromCharCode(parseInt(fixed.hex, 16)) +
              fixed.trailingRest;
            lastEmit = fixed.nextIdx;
            i = lastEmit;
            changed = true;
            continue;
          }
        }
      } else if (escTok.norm === 'x') {
        // \xXX
        const fixed = readFixedHexFromNfkc(cur, k + escTok.step, 2);
        if (fixed !== null) {
          out +=
            cur.slice(lastEmit, i) +
            pairPrefix +
            String.fromCharCode(parseInt(fixed.hex, 16)) +
            fixed.trailingRest;
          lastEmit = fixed.nextIdx;
          i = lastEmit;
          changed = true;
          continue;
        }
      }
      i = j;
    }
    if (!changed) break;
    const nextCur = out + cur.slice(lastEmit);
    if (nextCur === cur) break;
    cur = nextCur;
  }
  return cur;
}

function decodeUnicodeHexFixpoint(raw: string): string {
  let cur = raw;
  for (let round = 0; round < 4; round++) {
    if (!hasAnyBackslashChar(cur)) break;
    const next = decodeUnicodeHexEscapesOnly(cur).replace(/[\t\r\n]+/g, '');
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

/**
 * Strictly zero-regex single-pass `O(L)` RFC 8259 / JS parity-exact string unescaper:
 * - An even run of `2k` backslashes emits `k` literal `\` without consuming the following token
 *   (`\\/` -> `\/`, `\\t` -> `\t`, `\\u0009` -> `\u0009`).
 * - An odd run of `2k + 1` backslashes emits `k` literal `\` plus the decoded single escape
 *   (`\uXXXX`, `\u{...}`, `\xXX`, `\/`, `\t`/`\n`/`\r`, `\b`, `\f`, `\v`, `\"`, `\'`, `` \` ``),
 *   NEVER re-interpreting a newly decoded `\u005c`/`\x5c`/`\u{5c}` in the same pass.
 * Monotonic 3-cursor scan guarantees `<= 3L` visits even on two-byte UTF-16 strings.
 */
function decodeJsonEscapeSinglePass(raw: string, stripWhatwgControls = true): string {
  if (!hasAnyBackslashChar(raw)) return raw;
  const n = raw.length;
  let ia = raw.indexOf('\\', 0);
  let ib = raw.indexOf('\uFF3C', 0);
  let ic = raw.indexOf('\uFE68', 0);
  let out = '';
  let lastEmit = 0;
  let changed = false;
  let i = 0;
  while (i < n) {
    if (!isAnyBackslashCode(raw.charCodeAt(i))) {
      const from = i + 1;
      if (ia >= 0 && ia < from) ia = raw.indexOf('\\', from);
      if (ib >= 0 && ib < from) ib = raw.indexOf('\uFF3C', from);
      if (ic >= 0 && ic < from) ic = raw.indexOf('\uFE68', from);
      let nextIdx = n;
      if (ia >= 0 && ia < nextIdx) nextIdx = ia;
      if (ib >= 0 && ib < nextIdx) nextIdx = ib;
      if (ic >= 0 && ic < nextIdx) nextIdx = ic;
      i = nextIdx;
      continue;
    }
    let j = i;
    while (j < n && isAnyBackslashCode(raw.charCodeAt(j))) j += 1;
    const count = j - i;
    const pairs = count >>> 1;
    const hasOdd = (count & 1) === 1;
    if (!hasOdd) {
      out += raw.slice(lastEmit, i) + '\\'.repeat(pairs);
      lastEmit = j;
      changed = true;
      i = j;
      continue;
    }
    const pairPrefix = pairs > 0 ? '\\'.repeat(pairs) : '';
    if (j < n) {
      const cAfter = raw.charCodeAt(j);
      if (
        cAfter < 0x80 &&
        cAfter !== 117 &&
        cAfter !== 120 &&
        cAfter !== 116 &&
        cAfter !== 110 &&
        cAfter !== 114 &&
        cAfter !== 98 &&
        cAfter !== 102 &&
        cAfter !== 118 &&
        cAfter !== 47 &&
        cAfter !== 34 &&
        cAfter !== 39 &&
        cAfter !== 96
      ) {
        if (pairs > 0 || raw.charCodeAt(j - 1) !== 92) {
          out += raw.slice(lastEmit, i) + pairPrefix + '\\';
          lastEmit = j;
          changed = true;
        }
        i = j;
        continue;
      }
    }
    const k = skipZeroWidth(raw, j);
    const escTok = k < n ? readNfkcToken(raw, k) : { norm: '', step: 0 };
    if (escTok.norm === 'u') {
      let p = skipZeroWidth(raw, k + escTok.step);
      const braceTok = p < n ? readNfkcToken(raw, p) : { norm: '', step: 0 };
      if (braceTok.norm === '{') {
        p += braceTok.step;
        let cp = 0;
        let sawDigit = false;
        while (p < n) {
          p = skipZeroWidth(raw, p);
          if (p >= n) break;
          const dTok = readNfkcToken(raw, p);
          const d = toAsciiHexFromNfkc(dTok.norm);
          if (d === null) break;
          for (let hi = 0; hi < d.length; hi++) {
            sawDigit = true;
            cp = Math.min(0x110000, cp * 16 + parseInt(d[hi], 16));
          }
          p += dTok.step;
        }
        p = skipZeroWidth(raw, p);
        const closeTok = p < n ? readNfkcToken(raw, p) : { norm: '', step: 0 };
        if (sawDigit && cp <= 0x10ffff && closeTok.norm === '}') {
          const decodedChar =
            stripWhatwgControls && (cp === 9 || cp === 10 || cp === 13)
              ? ''
              : String.fromCodePoint(cp);
          out += raw.slice(lastEmit, i) + pairPrefix + decodedChar;
          lastEmit = p + closeTok.step;
          i = lastEmit;
          changed = true;
          continue;
        }
      } else {
        const fixed = readFixedHexFromNfkc(raw, p, 4);
        if (fixed !== null) {
          const cp = parseInt(fixed.hex, 16);
          const decodedStr =
            stripWhatwgControls && (cp === 9 || cp === 10 || cp === 13)
              ? fixed.trailingRest
              : String.fromCharCode(cp) + fixed.trailingRest;
          out += raw.slice(lastEmit, i) + pairPrefix + decodedStr;
          lastEmit = fixed.nextIdx;
          i = lastEmit;
          changed = true;
          continue;
        }
      }
    } else if (escTok.norm === 'x') {
      const fixed = readFixedHexFromNfkc(raw, k + escTok.step, 2);
      if (fixed !== null) {
        const cp = parseInt(fixed.hex, 16);
        const decodedStr =
          stripWhatwgControls && (cp === 9 || cp === 10 || cp === 13)
            ? fixed.trailingRest
            : String.fromCharCode(cp) + fixed.trailingRest;
        out += raw.slice(lastEmit, i) + pairPrefix + decodedStr;
        lastEmit = fixed.nextIdx;
        i = lastEmit;
        changed = true;
        continue;
      }
    } else if (escTok.norm === 't' || escTok.norm === 'n' || escTok.norm === 'r') {
      const repl = stripWhatwgControls
        ? ''
        : escTok.norm === 't'
          ? '\t'
          : escTok.norm === 'n'
            ? '\n'
            : '\r';
      out += raw.slice(lastEmit, i) + pairPrefix + repl;
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    } else if (escTok.norm === 'b' || escTok.norm === 'f' || escTok.norm === 'v') {
      const repl = escTok.norm === 'b' ? '\b' : escTok.norm === 'f' ? '\f' : '\v';
      out += raw.slice(lastEmit, i) + pairPrefix + repl;
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    } else if (escTok.norm === '/' || escTok.norm === '\u2215' || escTok.norm === '\u2044') {
      out += raw.slice(lastEmit, i) + pairPrefix + '/';
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    } else if (escTok.norm === '"' || escTok.norm === "'" || escTok.norm === '`') {
      out += raw.slice(lastEmit, i) + pairPrefix + escTok.norm;
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    }
    if (pairs > 0 || raw.charCodeAt(j - 1) !== 92) {
      out += raw.slice(lastEmit, i) + pairPrefix + '\\';
      lastEmit = j;
      changed = true;
    }
    i = j;
  }
  return changed ? out + raw.slice(lastEmit) : raw;
}

function isValidJsonContainerOrString(s: string): boolean {
  if (
    s.length < 2 ||
    !((s.startsWith('{') && s.endsWith('}')) ||
      (s.startsWith('[') && s.endsWith(']')) ||
      (s.startsWith('"') && s.endsWith('"')))
  ) {
    return false;
  }
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

function codePointToJsonEscape(cp: number): string {
  if (cp <= 0xffff) {
    return `\\u${cp.toString(16).padStart(4, '0')}`;
  }
  const adj = cp - 0x10000;
  const hi = 0xd800 + (adj >>> 10);
  const lo = 0xdc00 + (adj & 0x3ff);
  return `\\u${hi.toString(16).padStart(4, '0')}\\u${lo.toString(16).padStart(4, '0')}`;
}

/**
 * Strictly `O(L)` normalizer converting non-RFC-8259 JS hex/codepoint escapes (`\xXX`, `\u{...}`,
 * and non-ASCII/ZWSP `\uXXXX`) into JSON-safe `\uXXXX` (or surrogate pairs) while keeping ALL `2k`
 * preceding backslashes intact (`\\\x72` -> `\\\u0072`, `\x22` -> `\u0022`, `\x0a` -> `\u000a`)
 * so `JSON.parse` decodes strings faithfully without corrupting syntax or folding `\` + `r`/`n`/`b`.
 */
function normalizeJsEscapesToJsonSafe(raw: string): string {
  if (!hasAnyBackslashChar(raw)) return raw;
  const n = raw.length;
  let ia = raw.indexOf('\\', 0);
  let ib = raw.indexOf('\uFF3C', 0);
  let ic = raw.indexOf('\uFE68', 0);
  let out = '';
  let lastEmit = 0;
  let changed = false;
  let i = 0;
  while (i < n) {
    if (!isAnyBackslashCode(raw.charCodeAt(i))) {
      const from = i + 1;
      if (ia >= 0 && ia < from) ia = raw.indexOf('\\', from);
      if (ib >= 0 && ib < from) ib = raw.indexOf('\uFF3C', from);
      if (ic >= 0 && ic < from) ic = raw.indexOf('\uFE68', from);
      let nextIdx = n;
      if (ia >= 0 && ia < nextIdx) nextIdx = ia;
      if (ib >= 0 && ib < nextIdx) nextIdx = ib;
      if (ic >= 0 && ic < nextIdx) nextIdx = ic;
      i = nextIdx;
      continue;
    }
    let j = i;
    while (j < n && isAnyBackslashCode(raw.charCodeAt(j))) j += 1;
    const count = j - i;
    if ((count & 1) === 0) {
      i = j;
      continue;
    }
    if (j < n) {
      const cAfter = raw.charCodeAt(j);
      if (
        cAfter < 0x80 &&
        cAfter !== 117 &&
        cAfter !== 120 &&
        cAfter !== 39 &&
        cAfter !== 96 &&
        cAfter !== 118
      ) {
        i = j;
        continue;
      }
    }
    const leadPrefix = count > 1 ? '\\'.repeat(count - 1) : '';
    const k = skipZeroWidth(raw, j);
    const escTok = k < n ? readNfkcToken(raw, k) : { norm: '', step: 0 };
    if (escTok.norm === "'" || escTok.norm === '`') {
      out += raw.slice(lastEmit, i) + leadPrefix + escTok.norm;
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    }
    if (escTok.norm === 'v') {
      out += raw.slice(lastEmit, i) + leadPrefix + '\\u000b';
      lastEmit = k + escTok.step;
      i = lastEmit;
      changed = true;
      continue;
    }
    if (escTok.norm === 'u') {
      let p = skipZeroWidth(raw, k + escTok.step);
      const braceTok = p < n ? readNfkcToken(raw, p) : { norm: '', step: 0 };
      if (braceTok.norm === '{') {
        p += braceTok.step;
        let cp = 0;
        let sawDigit = false;
        while (p < n) {
          p = skipZeroWidth(raw, p);
          if (p >= n) break;
          const dTok = readNfkcToken(raw, p);
          const d = toAsciiHexFromNfkc(dTok.norm);
          if (d === null) break;
          for (let hi = 0; hi < d.length; hi++) {
            sawDigit = true;
            cp = Math.min(0x110000, cp * 16 + parseInt(d[hi], 16));
          }
          p += dTok.step;
        }
        p = skipZeroWidth(raw, p);
        const closeTok = p < n ? readNfkcToken(raw, p) : { norm: '', step: 0 };
        if (sawDigit && cp <= 0x10ffff && closeTok.norm === '}') {
          out += raw.slice(lastEmit, i) + leadPrefix + codePointToJsonEscape(cp);
          lastEmit = p + closeTok.step;
          i = lastEmit;
          changed = true;
          continue;
        }
      } else {
        const fixed = readFixedHexFromNfkc(raw, p, 4);
        if (fixed !== null) {
          const repl = `${leadPrefix}\\u${fixed.hex}${fixed.trailingRest}`;
          if (repl !== raw.slice(i, fixed.nextIdx)) {
            out += raw.slice(lastEmit, i) + repl;
            lastEmit = fixed.nextIdx;
            changed = true;
          }
          i = fixed.nextIdx;
          continue;
        }
      }
    } else if (escTok.norm === 'x') {
      const fixed = readFixedHexFromNfkc(raw, k + escTok.step, 2);
      if (fixed !== null) {
        const cp = parseInt(fixed.hex, 16);
        out += raw.slice(lastEmit, i) + leadPrefix + codePointToJsonEscape(cp) + fixed.trailingRest;
        lastEmit = fixed.nextIdx;
        i = lastEmit;
        changed = true;
        continue;
      }
    }
    i = j;
  }
  return changed ? out + raw.slice(lastEmit) : raw;
}

/**
 * Quote-aware `O(L)` escaper converting raw ASCII control chars (`0x00..0x1F`) ONLY inside JSON `"..."` strings.
 */
function escapeControlCharsInsideJsonStrings(raw: string): string {
  const n = raw.length;
  let out = '';
  let lastEmit = 0;
  let changed = false;
  let inString = false;
  let i = 0;
  while (i < n) {
    const c = raw.charCodeAt(i);
    if (c === 92 && inString) {
      let j = i;
      while (j < n && raw.charCodeAt(j) === 92) j += 1;
      const odd = ((j - i) & 1) === 1;
      if (odd && j < n && raw.charCodeAt(j) === 34) {
        i = j + 1;
        continue;
      }
      i = j;
      continue;
    }
    if (c === 34) {
      inString = !inString;
      i += 1;
      continue;
    }
    if (inString && c < 0x20) {
      out += raw.slice(lastEmit, i) + `\\u${c.toString(16).padStart(4, '0')}`;
      lastEmit = i + 1;
      changed = true;
    }
    i += 1;
  }
  return changed ? out + raw.slice(lastEmit) : raw;
}

/**
 * Quote-aware `O(L)` single-step percent decoder that decodes `%XX` ONLY outside literal
 * JSON `"..."` strings so mixed-encoding payloads (`{"a":"%22",%22ramOnlyTainted%22:true}`)
 * resolve cleanly without corrupting literal `"%22"` inside string values.
 */
function percentDecodeOutsideJsonStrings(raw: string): string {
  if (!hasAnyPercentChar(raw)) return raw;
  if (!raw.includes('"')) {
    return normalizeForPrivacyScan(percentDecodeOnce(normalizePercentEscapesOnly(raw)));
  }
  const n = raw.length;
  let out = '';
  let segStart = 0;
  let changed = false;
  let inString = false;
  let i = 0;
  while (i < n) {
    const c = raw.charCodeAt(i);
    if (c === 92 && inString) {
      let j = i;
      while (j < n && raw.charCodeAt(j) === 92) j += 1;
      if (((j - i) & 1) === 1 && j < n && raw.charCodeAt(j) === 34) {
        i = j + 1;
        continue;
      }
      i = j;
      continue;
    }
    if (c === 34) {
      if (!inString) {
        if (i > segStart) {
          const seg = raw.slice(segStart, i);
          const dec = hasAnyPercentChar(seg)
            ? normalizeForPrivacyScan(percentDecodeOnce(normalizePercentEscapesOnly(seg)))
            : seg;
          if (dec !== seg) changed = true;
          out += dec;
        }
        segStart = i;
        inString = true;
      } else {
        out += raw.slice(segStart, i + 1);
        segStart = i + 1;
        inString = false;
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  if (segStart < n) {
    const tail = raw.slice(segStart);
    if (!inString && hasAnyPercentChar(tail)) {
      const dec = normalizeForPrivacyScan(percentDecodeOnce(normalizePercentEscapesOnly(tail)));
      if (dec !== tail) changed = true;
      out += dec;
    } else {
      out += tail;
    }
  }
  return changed ? out : raw;
}

const HEX_BRACE_OR_BRACKET_RE =
  /(?:\\|\uFF3C|\uFE68)(?:u00(?:7[bd]|5[bd])|u\{0*(?:7[bd]|5[bd])\}|x(?:7[bd]|5[bd]))/i;
const HEX_QUOTE_RE = /(?:\\|\uFF3C|\uFE68)(?:u0022|u\{0*22\}|x22)/i;
const PCT_JSON_DELIM_RE = /%(?:7[bd]|5[bd]|22)/i;

/**
 * Quote-aware `O(L)` counter returning the exact number of matching outer `(openCode, closeCode)`
 * pairs that genuinely wrap the entire string so `(t)/(\\t)` returns `0` while `(((t)/(\\t)))`
 * returns `2` and `({"a":")"})` returns `1`.
 */
function countBalancedOuterWrapperRun(s: string, openCode: number, closeCode: number): number {
  const n = s.length;
  if (n < 2 || s.charCodeAt(0) !== openCode || s.charCodeAt(n - 1) !== closeCode) return 0;
  const half = n >>> 1;
  let maxRun = 0;
  while (maxRun < half && s.charCodeAt(maxRun) === openCode && s.charCodeAt(n - 1 - maxRun) === closeCode) {
    maxRun += 1;
  }
  let depth = maxRun;
  let minDepth = maxRun;
  let activeQuote = 0;
  let activeQuoteBsCount = 0;
  for (let i = maxRun; i < n - maxRun; ) {
    const c = s.charCodeAt(i);
    if (c === 92) {
      let j = i;
      while (j < n - maxRun && s.charCodeAt(j) === 92) j += 1;
      const bsCount = j - i;
      if (j < n - maxRun) {
        const q = s.charCodeAt(j);
        if (q === 34 || q === 39 || q === 96) {
          if (activeQuote === 0) {
            if ((bsCount & 1) === 1 || q === 34) {
              activeQuote = q;
              activeQuoteBsCount = (bsCount & 1) === 1 ? bsCount : 0;
              i = j + 1;
              continue;
            }
          } else if (
            q === activeQuote &&
            (activeQuoteBsCount === 0 ? (bsCount & 1) === 0 : bsCount === activeQuoteBsCount)
          ) {
            activeQuote = 0;
            activeQuoteBsCount = 0;
            i = j + 1;
            continue;
          } else {
            i = j + 1;
            continue;
          }
        }
      }
      i = j;
      continue;
    }
    if (activeQuote !== 0) {
      if (activeQuoteBsCount === 0 && c === activeQuote) {
        activeQuote = 0;
      }
      i += 1;
      continue;
    }
    if (c === 34) {
      activeQuote = 34;
      activeQuoteBsCount = 0;
      i += 1;
      continue;
    }
    if (c === openCode) {
      depth += 1;
    } else if (c === closeCode) {
      depth -= 1;
      if (depth < minDepth) {
        minDepth = depth;
        if (minDepth <= 0) return 0;
      }
    }
    i += 1;
  }
  return Math.min(maxRun, minDepth);
}

/**
 * Quote-aware `O(L)` decoder for structural JSON delimiters (`\u007b`, `\u007d`, `\u005b`,
 * `\u005d`, `\u0022`, `\x7b`, `\u{7b}`, `\\\u0075007b`) outside string literals: decodes
 * structural escapes outside `"..."` (and matching closing `\u0022` when opened by an escaped
 * quote) while preserving JSON-safe `\uXXXX` and all `2k` backslashes inside literal `"..."`
 * strings so `"\u0022"`, `"\u000a"`, and `"\\\x72..."` never corrupt JSON syntax.
 */
function decodeStructuralHexDelimiters(raw: string): string {
  if (!hasAnyBackslashChar(raw)) return raw;
  let cur = raw;
  for (let pass = 0; pass < 3; pass++) {
    const n = cur.length;
    let out = '';
    let lastEmit = 0;
    let changed = false;
    let inString = false;
    let openedByEscapedQuote = false;
    let escapedNext = false;
    let i = 0;
    while (i < n) {
      const code = cur.charCodeAt(i);
      if (code === 34) {
        if (escapedNext) {
          escapedNext = false;
        } else if (!inString) {
          inString = true;
          openedByEscapedQuote = false;
        } else {
          inString = false;
          openedByEscapedQuote = false;
        }
        i += 1;
        continue;
      }
      if (!isAnyBackslashCode(code)) {
        escapedNext = false;
        i += 1;
        continue;
      }
      let j = i;
      while (j < n && isAnyBackslashCode(cur.charCodeAt(j))) j += 1;
      const count = j - i;
      if ((count & 1) === 0) {
        // Even literal backslash run adds 2k backslashes (0 mod 2), preserving `escapedNext` parity.
        i = j;
        continue;
      }
      if (j < n && cur.charCodeAt(j) === 34) {
        // Escaped `\"` inside/outside string; if preceded by `\u005c`, `\\` completes and `"` closes.
        if (escapedNext && inString) {
          inString = false;
          openedByEscapedQuote = false;
        }
        escapedNext = false;
        i = j + 1;
        continue;
      }
      const k = skipZeroWidth(cur, j);
      const escTok = k < n ? readNfkcToken(cur, k) : { norm: '', step: 0 };
      let cp = -1;
      let trailingRest = '';
      let nextIdx = -1;
      if (escTok.norm === 'u') {
        let p = skipZeroWidth(cur, k + escTok.step);
        const braceTok = p < n ? readNfkcToken(cur, p) : { norm: '', step: 0 };
        if (braceTok.norm === '{') {
          p += braceTok.step;
          let acc = 0;
          let sawDigit = false;
          while (p < n) {
            p = skipZeroWidth(cur, p);
            if (p >= n) break;
            const dTok = readNfkcToken(cur, p);
            const d = toAsciiHexFromNfkc(dTok.norm);
            if (d === null) break;
            for (let hi = 0; hi < d.length; hi++) {
              sawDigit = true;
              acc = Math.min(0x110000, acc * 16 + parseInt(d[hi], 16));
            }
            p += dTok.step;
          }
          p = skipZeroWidth(cur, p);
          const closeTok = p < n ? readNfkcToken(cur, p) : { norm: '', step: 0 };
          if (sawDigit && acc <= 0x10ffff && closeTok.norm === '}') {
            cp = acc;
            nextIdx = p + closeTok.step;
          }
        } else {
          const fixed = readFixedHexFromNfkc(cur, p, 4);
          if (fixed !== null) {
            cp = parseInt(fixed.hex, 16);
            trailingRest = fixed.trailingRest;
            nextIdx = fixed.nextIdx;
          }
        }
      } else if (escTok.norm === 'x') {
        const fixed = readFixedHexFromNfkc(cur, k + escTok.step, 2);
        if (fixed !== null) {
          cp = parseInt(fixed.hex, 16);
          trailingRest = fixed.trailingRest;
          nextIdx = fixed.nextIdx;
        }
      }
      if (cp >= 0 && nextIdx > i) {
        if (!inString) {
          const pairs = count >>> 1;
          const pairPrefix = pairs > 0 ? '\\'.repeat(pairs) : '';
          const decodedChar = String.fromCodePoint(cp);
          out += cur.slice(lastEmit, i) + pairPrefix + decodedChar + trailingRest;
          lastEmit = nextIdx;
          i = lastEmit;
          changed = true;
          escapedNext = false;
          if (pairs === 0 && cp === 34) {
            inString = true;
            openedByEscapedQuote = true;
          }
          continue;
        }
        if (openedByEscapedQuote && cp === 92 && trailingRest === '') {
          // Track `\u005c` parity inside escaped-quote strings so `\u005c\u0022` emits `\"` without closing.
          const leadPrefix = count > 1 ? '\\'.repeat(count - 1) : '';
          out += cur.slice(lastEmit, i) + leadPrefix + '\\';
          lastEmit = nextIdx;
          i = lastEmit;
          changed = true;
          escapedNext = !escapedNext;
          continue;
        }
        if (cp === 34 && openedByEscapedQuote) {
          const leadPrefix = count > 1 ? '\\'.repeat(count - 1) : '';
          out += cur.slice(lastEmit, i) + leadPrefix + '"' + trailingRest;
          lastEmit = nextIdx;
          i = lastEmit;
          changed = true;
          if (escapedNext) {
            escapedNext = false;
          } else {
            inString = false;
            openedByEscapedQuote = false;
          }
          continue;
        }
        escapedNext = false;
        const leadPrefix = count > 1 ? '\\'.repeat(count - 1) : '';
        const repl = `${leadPrefix}${codePointToJsonEscape(cp)}${trailingRest}`;
        if (repl !== cur.slice(i, nextIdx)) {
          out += cur.slice(lastEmit, i) + repl;
          lastEmit = nextIdx;
          changed = true;
        }
        i = nextIdx;
        continue;
      }
      escapedNext = false;
      i = j;
    }
    if (!changed) break;
    const nextCur = out + cur.slice(lastEmit);
    if (nextCur === cur) break;
    cur = nextCur;
  }
  return cur;
}

/** Parity-exact `O(L)` unescaper for JS `\'` / `` \` `` inside single-quoted or template-wrapped JSON. */
function unescapeJsQuoteInString(inner: string, quote: "'" | '`'): string {
  if (!inner.includes('\\') || !inner.includes(quote)) return inner;
  const qCode = quote.charCodeAt(0);
  const n = inner.length;
  let out = '';
  let lastEmit = 0;
  let changed = false;
  let i = 0;
  while (i < n) {
    const nextBs = inner.indexOf('\\', i);
    if (nextBs < 0) break;
    let j = nextBs;
    while (j < n && inner.charCodeAt(j) === 92) j += 1;
    const count = j - nextBs;
    if ((count & 1) === 1 && j < n && inner.charCodeAt(j) === qCode) {
      out += inner.slice(lastEmit, nextBs) + (count > 1 ? '\\'.repeat(count - 1) : '') + quote;
      lastEmit = j + 1;
      i = lastEmit;
      changed = true;
      continue;
    }
    i = j;
  }
  return changed ? out + inner.slice(lastEmit) : inner;
}

function unescapeOneBackslashLayer(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length && (s[i + 1] === '\\' || s[i + 1] === '"')) {
      out += s[i + 1];
      i += 1;
    } else {
      out += s[i];
    }
  }
  return out;
}

/**
 * Shared bounded `O(L)` JSON-wrapper peeler used across all four RFC 8259 unwrapping entrypoints
 * and scalar container parsers so `%XX`, `\uXXXX`/`\u{...}`/`\xXX` escaped JSON delimiters,
 * zero-width/bidi chars, NFKC fullwidth quotes, single quotes, backticks, parentheses, and
 * odd/even-depth escaped quotes (`\"...\"`, `\'...\'`, `` \`...\` ``, `\\"..."\\`) never mask
 * an underlying JSON object, array, or string literal. Never returns an unparseable delimiter match.
 */
function firstNormalizedLeadingChar(s: string): string {
  const n = s.length;
  let i = 0;
  while (i < n) {
    let end = Math.min(n, i + 8);
    // Never split a UTF-16 surrogate pair across chunk boundaries (`R50-01`).
    if (
      end < n &&
      s.charCodeAt(end - 1) >= 0xd800 &&
      s.charCodeAt(end - 1) <= 0xdbff &&
      s.charCodeAt(end) >= 0xdc00 &&
      s.charCodeAt(end) <= 0xdfff
    ) {
      end += 1;
    }
    const norm = normalizeForPrivacyScan(s.slice(i, end))
      .replace(/^[\x00-\x1f\x7f]+/, '')
      .trimStart();
    if (norm.length > 0) return norm[0];
    i = end;
  }
  return '';
}

function extractJsonCandidate(raw: string, allowSecondaryFallbacks = true): string | null {
  const direct = raw.trim();
  if (direct.length < 2) return null;
  if (isValidJsonContainerOrString(direct)) return direct;
  // Sound O(1) guards:
  // 1) After NFKC + zero-width/bidi/whitespace stripping, a string whose first character is not
  //    one of `{`, `[`, `"`, `'`, `` ` ``, `(`, `%`, or `\` can never unwrap to `{`, `[`, or `"`.
  // 2) A trimmed string ending with a non-hex ASCII letter [G-Zg-z] can never end with `}`, `]`, `"`,
  //    `%XX`, `\uXXXX`, or `\xXX`.
  // 3) A trimmed string ending with an ASCII hex digit [0-9A-Fa-f] can only unwrap if `%`/`\uFF05`
  //    or a backslash escape exists in the string.
  const leadCh = firstNormalizedLeadingChar(direct);
  if (
    leadCh !== '{' &&
    leadCh !== '[' &&
    leadCh !== '"' &&
    leadCh !== "'" &&
    leadCh !== '`' &&
    leadCh !== '(' &&
    leadCh !== '%' &&
    leadCh !== '\\'
  ) {
    return null;
  }
  const isAsciiAlnum = (code: number): boolean =>
    (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
  const firstCode = direct.charCodeAt(0);
  if (
    firstCode < 0x80 &&
    firstCode > 0x20 &&
    firstCode !== 123 &&
    firstCode !== 91 &&
    firstCode !== 34 &&
    firstCode !== 39 &&
    firstCode !== 96 &&
    firstCode !== 40 &&
    firstCode !== 37 &&
    firstCode !== 92
  ) {
    return null;
  }
  const lastCode = direct.charCodeAt(direct.length - 1);
  if ((lastCode >= 71 && lastCode <= 90) || (lastCode >= 103 && lastCode <= 122)) {
    return null;
  }
  if (
    isAsciiAlnum(lastCode) &&
    !hasAnyPercentChar(direct) &&
    !hasAnyBackslashChar(direct)
  ) {
    return null;
  }
  let cur = raw;
  let sawHexBraceOrBracket = false;
  let sawHexQuote = false;
  let sawPctJsonDelim = false;
  const maxPasses = 256;
  for (let pass = 0; pass < maxPasses; pass++) {
    const prev = cur;
    cur = normalizeForPrivacyScan(cur).trim();
    if (cur.length === 0) return null;
    const c0 = cur.charCodeAt(0);
    if (
      c0 < 0x80 &&
      c0 !== 123 &&
      c0 !== 91 &&
      c0 !== 34 &&
      c0 !== 39 &&
      c0 !== 96 &&
      c0 !== 40 &&
      c0 !== 37 &&
      c0 !== 92
    ) {
      return null;
    }
    if (isValidJsonContainerOrString(cur)) return cur;
    // Escape raw ASCII control chars (0x00..0x1F) ONLY inside JSON `"..."` strings so legal
    // structural pretty-print whitespace (`\n`, `\r`, `\t`) outside strings stays intact.
    if (/[\x00-\x1f]/.test(cur)) {
      const ctrlSafe = escapeControlCharsInsideJsonStrings(cur);
      if (ctrlSafe !== cur && isValidJsonContainerOrString(ctrlSafe)) return ctrlSafe;
    }
    if (hasAnyBackslashChar(cur)) {
      if (!sawHexBraceOrBracket && HEX_BRACE_OR_BRACKET_RE.test(cur)) sawHexBraceOrBracket = true;
      if (!sawHexQuote && HEX_QUOTE_RE.test(cur)) sawHexQuote = true;
    }
    // Peel literal outer wrappers (`(...)`, `'...'`, `` `...` ``, `"..."`, `\"...\"`) and normalize
    // JS/hex escapes BEFORE percent-decoding so wrapped or JS-escaped JSON containing literal
    // `"%22"` or `"%0A"` inside strings hits `isValidJsonContainerOrString` intact (`R48-01`).
    if (cur.length >= 2 && cur.startsWith('"') && cur.endsWith('"') && hasAnyBackslashChar(cur)) {
      const inner = cur.slice(1, -1).trim();
      if (inner.includes('\\"')) {
        const unescObj = normalizeJsEscapesToJsonSafe(unescapeOneBackslashLayer(inner)).trim();
        if (
          ((unescObj.startsWith('{') && unescObj.endsWith('}')) ||
            (unescObj.startsWith('[') && unescObj.endsWith(']'))) &&
          isValidJsonContainerOrString(unescObj)
        ) {
          return unescObj;
        }
      }
      const jsonSafeStr = normalizeJsEscapesToJsonSafe(cur).trim();
      if (isValidJsonContainerOrString(jsonSafeStr)) return jsonSafeStr;
    }
    const parenRun = countBalancedOuterWrapperRun(cur, 40, 41);
    if (parenRun > 0) {
      cur = cur.slice(parenRun, cur.length - parenRun).trim();
      continue;
    }
    if (cur.length >= 2 && cur.charCodeAt(0) === 39 && cur.charCodeAt(cur.length - 1) === 39) {
      let run = 0;
      const half = cur.length >>> 1;
      while (run < half && cur.charCodeAt(run) === 39 && cur.charCodeAt(cur.length - 1 - run) === 39) {
        run += 1;
      }
      const sliced = cur.slice(run, cur.length - run);
      cur = (run === 1 ? unescapeJsQuoteInString(sliced, "'") : sliced).trim();
      continue;
    }
    if (cur.length >= 2 && cur.charCodeAt(0) === 96 && cur.charCodeAt(cur.length - 1) === 96) {
      let run = 0;
      const half = cur.length >>> 1;
      while (run < half && cur.charCodeAt(run) === 96 && cur.charCodeAt(cur.length - 1 - run) === 96) {
        run += 1;
      }
      const sliced = cur.slice(run, cur.length - run);
      cur = (run === 1 ? unescapeJsQuoteInString(sliced, '`') : sliced).trim();
      continue;
    }
    if (cur.length >= 2 && cur.startsWith('"') && cur.endsWith('"')) {
      const inner = cur.slice(1, -1).trim();
      cur = inner.includes('\\"') ? unescapeOneBackslashLayer(inner).trim() : inner;
      continue;
    }
    const esc = matchOuterEscapedQuotes(cur);
    if (esc !== null) {
      const rawInner = cur.slice(esc.leadLen, cur.length - esc.trailLen);
      const inner = (
        esc.quote === "'" || esc.quote === '`'
          ? unescapeJsQuoteInString(rawInner, esc.quote)
          : rawInner
      ).trim();
      if (isValidJsonContainerOrString(inner)) return inner;
      if (esc.quote === "'" || esc.quote === '`') {
        cur = inner;
        continue;
      }
      const quoted = `"${inner}"`;
      if (isValidJsonContainerOrString(quoted)) return quoted;
      if (hasAnyBackslashChar(quoted)) {
        const quotedSafe = normalizeJsEscapesToJsonSafe(quoted).trim();
        if (isValidJsonContainerOrString(quotedSafe)) return quotedSafe;
      }
      const peeled = unescapeOneBackslashLayer(inner).trim();
      if (peeled !== cur) {
        cur = peeled;
        continue;
      }
    }
    if (hasAnyBackslashChar(cur)) {
      const jsonSafe = normalizeJsEscapesToJsonSafe(cur).trim();
      if (jsonSafe !== cur) {
        if (isValidJsonContainerOrString(jsonSafe)) return jsonSafe;
        cur = jsonSafe;
      }
      const structDec = decodeStructuralHexDelimiters(cur).trim();
      if (structDec !== cur) {
        if (isValidJsonContainerOrString(structDec)) return structDec;
        if (allowSecondaryFallbacks) {
          const fullHex = decodeUnicodeHexEscapesOnly(cur).trim();
          if (fullHex !== cur) {
            const fullCand = extractJsonCandidate(fullHex, false);
            if (fullCand !== null) return fullCand;
          }
        }
        cur = structDec;
        continue;
      }
      if (allowSecondaryFallbacks) {
        const fullHex = decodeUnicodeHexEscapesOnly(cur).trim();
        if (fullHex !== cur) {
          const fullCand = extractJsonCandidate(fullHex, false);
          if (fullCand !== null) return fullCand;
        }
      }
    }
    if (cur.includes('\\"') || cur.includes('\\\\')) {
      const peeled = unescapeOneBackslashLayer(cur).trim();
      if (peeled !== cur) {
        cur = peeled;
        continue;
      }
    }
    // Single-step percent decoding runs AFTER wrapper peeling and JS/hex normalization (`R48-01`).
    // Prefer quote-aware outside-string decoding first so mixed raw+percent JSON preserves `"%22"`.
    if (hasAnyPercentChar(cur)) {
      if (!sawPctJsonDelim && (PCT_JSON_DELIM_RE.test(cur) || cur.includes('\uFF05') || cur.includes('\uFE6A'))) {
        sawPctJsonDelim = true;
      }
      const pctStruct = percentDecodeOutsideJsonStrings(cur).trim();
      if (pctStruct !== cur) {
        cur = pctStruct;
        if (isValidJsonContainerOrString(cur)) return cur;
        if (/[\x00-\x1f]/.test(cur)) {
          const ctrlSafe = escapeControlCharsInsideJsonStrings(cur);
          if (ctrlSafe !== cur && isValidJsonContainerOrString(ctrlSafe)) return ctrlSafe;
        }
        continue;
      }
      const pctOnce = normalizeForPrivacyScan(
        percentDecodeOnce(normalizePercentEscapesOnly(cur)),
      ).trim();
      if (pctOnce !== cur) {
        cur = pctOnce;
        if (isValidJsonContainerOrString(cur)) return cur;
        if (/[\x00-\x1f]/.test(cur)) {
          const ctrlSafe = escapeControlCharsInsideJsonStrings(cur);
          if (ctrlSafe !== cur && isValidJsonContainerOrString(ctrlSafe)) return ctrlSafe;
        }
        continue;
      }
    }
    if (cur === prev) {
      if (isValidJsonContainerOrString(cur)) return cur;
      const looksLikeContainer =
        (cur.startsWith('{') && cur.endsWith('}') && (cur.includes(':') || /^\{[\s]*"/.test(cur))) ||
        (cur.startsWith('[') &&
          cur.endsWith(']') &&
          /^\[[\s]*(?:["{[\-\d]|(?:true|false|null)[\s]*[,\]])/.test(cur));
      if (
        allowSecondaryFallbacks &&
        looksLikeContainer &&
        (sawHexBraceOrBracket || (sawHexQuote && cur.includes('"')) || (sawPctJsonDelim && cur.includes('"')))
      ) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Ambiguous unparseable encoded JSON container rejected fail-closed.',
        );
      }
      return null;
    }
  }
  if (isValidJsonContainerOrString(cur)) return cur;
  if (allowSecondaryFallbacks) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested JSON wrapper depth exceeded.',
    );
  }
  return null;
}

function tryParseJsonContainer(s: string): unknown {
  const cand = extractJsonCandidate(s);
  if (cand === null) return undefined;
  try {
    return JSON.parse(cand);
  } catch {
    return undefined;
  }
}

/**
 * Shared iterative `O(L)` JSON leaf walker: unwraps nested RFC 8259 JSON objects/arrays/string literals
 * (including `%XX`/quote/zero-width wrapped JSON), detects duplicate keys, and inspects shadowed
 * duplicate-key literals so all security gates share identical JSON-unwrapping parity across
 * arbitrary RFC 8259 nesting depths.
 */
const POLYGLOT_QUOTE_ADJ_RE = /"[\s]*[,:\]}]|[,:\[{][\s]*"/;

interface PolyglotLiteralAnalysis {
  readonly qCount: number;
  readonly escapesCloseQuote: boolean;
  readonly effectiveOddParity: boolean;
  readonly unbalancedDelims: boolean;
}

/**
 * Exact `O(L)` RFC 8259 state analyzer for a decoded polyglot string literal `s` substituted into
 * `"<s>"` (`R54-02`): tracks unescaped quote count, odd trailing backslash runs escaping the outer
 * closing `"` at `qEnd`, effective post-quote parity, and delimiter imbalance (both from `inStr = true`
 * and, for continuation literals starting with `,`/`:`/`}`/`]`, from `inStr = false`).
 */
function analyzePolyglotLiteral(s: string): PolyglotLiteralAnalysis {
  const n = s.length;
  let inStr = true;
  let qCount = 0;
  const stack: Array<123 | 91> = [];
  let touchesOuterStack = false;
  let escapesCloseQuote = false;
  let i = 0;
  while (i < n) {
    const c = s.charCodeAt(i);
    if (inStr) {
      if (c === 92) {
        let j = i;
        while (j < n && s.charCodeAt(j) === 92) j += 1;
        if (((j - i) & 1) === 1) {
          if (j < n) {
            i = j + 1;
            continue;
          }
          escapesCloseQuote = true;
          break;
        }
        i = j;
        continue;
      }
      if (c === 34) {
        qCount += 1;
        inStr = false;
      }
      i += 1;
      continue;
    }
    if (c === 34) {
      qCount += 1;
      inStr = true;
    } else if (c === 123 || c === 91) {
      stack.push(c);
    } else if (c === 125 || c === 93) {
      const want = c === 125 ? 123 : 91;
      if (stack.length > 0 && stack[stack.length - 1] === want) {
        stack.pop();
      } else {
        touchesOuterStack = true;
      }
    }
    i += 1;
  }
  let unbalancedDelims = touchesOuterStack || stack.length > 0;
  let outOddParity = false;
  const trimmedStart = s.trimStart();
  if (trimmedStart.length > 0) {
    const first = trimmedStart.charCodeAt(0);
    if (first === 44 || first === 58 || first === 125 || first === 93) {
      let outInStr = false;
      let outEscapesCloseQuote = false;
      const outStack: Array<123 | 91> = [];
      let outTouches = false;
      let k = 0;
      while (k < n) {
        const ch = s.charCodeAt(k);
        if (outInStr) {
          if (ch === 92) {
            let b = k;
            while (b < n && s.charCodeAt(b) === 92) b += 1;
            if (((b - k) & 1) === 1) {
              if (b < n) {
                k = b + 1;
                continue;
              }
              outEscapesCloseQuote = true;
              break;
            }
            k = b;
            continue;
          }
          if (ch === 34) outInStr = false;
          k += 1;
          continue;
        }
        if (ch === 34) {
          outInStr = true;
        } else if (ch === 123 || ch === 91) {
          outStack.push(ch);
        } else if (ch === 125 || ch === 93) {
          const want = ch === 125 ? 123 : 91;
          if (outStack.length > 0 && outStack[outStack.length - 1] === want) {
            outStack.pop();
          } else {
            outTouches = true;
          }
        }
        k += 1;
      }
      if (outTouches || outStack.length > 0) unbalancedDelims = true;
      // Any RFC 8259 continuation literal starting outside quotes (`,`/`:`/`}`/`]`) can only
      // participate after an earlier parity-flipping literal, and either closes that string
      // (`outInStr && !outEscapesCloseQuote`) or leaves the outer string open (`R56-03`).
      outOddParity = outInStr || outEscapesCloseQuote || qCount > 0;
    }
  }
  const effectiveOddParity = (qCount & 1) === 1 || escapesCloseQuote || outOddParity;
  return { qCount, escapesCloseQuote, effectiveOddParity, unbalancedDelims };
}

function decodeHexPolyglotLiteral(rawLit: string): string {
  let cur = rawLit;
  for (let pass = 0; pass < 3; pass++) {
    const prev = cur;
    if (cur.includes('\\\\') || cur.includes('\\"')) {
      cur = unescapeOneBackslashLayer(cur);
    }
    if (hasAnyBackslashChar(cur)) {
      cur = decodeUnicodeHexEscapesOnly(cur);
    }
    if (cur === prev) break;
  }
  return cur;
}

const PERCENT_ESC_TOKEN_RE = /%[0-9a-fA-F]{2}|%\\/;
const POLYGLOT_HEX_QUOTE_HINT_RE = /(?:\\|\uFF3C|\uFE68)(?:[uxUX"\\]|[^\x00-\x7f])/;
const POLYGLOT_NFKC_QUOTE_RE = /[\uFF02]/;
const MAX_SKELETON_POLYGLOT_TESTS = 64;
const MAX_SKELETON_ODD_PAIR_TESTS = 128;

/**
 * Sound `O(L)` percent-escape prefilter (`R59-01`): returns `true` iff `s` contains any valid
 * `%XX` / `%\` escape token either directly or after `normalizePercentEscapesOnly` (covering
 * `%25%32%32`, `%25%35b`, `%2\uFF12`, `%5\u200Bb`, `%5\u217E`, `%5\u3377`, `\uFF055b`, `\uFE6A5b`,
 * etc.), with zero overhead on benign `45.2%` prose and zero hand-enumerated byte allowlists.
 */
function hasPercentEscapeToken(s: string): boolean {
  if (!hasAnyPercentChar(s)) return false;
  if (PERCENT_ESC_TOKEN_RE.test(s)) return true;
  if (!isAllAscii(s)) {
    return PERCENT_ESC_TOKEN_RE.test(normalizePercentEscapesOnly(s));
  }
  return false;
}

function hasPolyglotQuoteHint(s: string): boolean {
  return (
    hasPercentEscapeToken(s) ||
    (hasAnyBackslashChar(s) && POLYGLOT_HEX_QUOTE_HINT_RE.test(s)) ||
    POLYGLOT_NFKC_QUOTE_RE.test(s)
  );
}

function decodePolyglotAllFixedPoint(rawLit: string): string {
  let cur = rawLit;
  for (let pass = 0; pass < 3; pass++) {
    const prev = cur;
    if (!isAllAscii(cur)) {
      cur = normalizeForPrivacyScan(cur);
    }
    if (hasPercentEscapeToken(cur)) {
      cur = safePercentDecode(normalizePercentEscapesOnly(cur));
    }
    if (hasAnyBackslashChar(cur) && POLYGLOT_HEX_QUOTE_HINT_RE.test(cur)) {
      cur = decodeHexPolyglotLiteral(cur);
    }
    if (!isAllAscii(cur)) {
      cur = normalizeForPrivacyScan(cur);
    }
    if (hasPercentEscapeToken(cur)) {
      const decPct = safePercentDecode(normalizePercentEscapesOnly(cur));
      if (decPct !== cur) cur = decPct;
    }
    if (!isAllAscii(cur)) {
      cur = normalizeForPrivacyScan(cur);
    }
    if (cur === prev) break;
  }
  return cur;
}

function decodePolyglotStringLit(rawLit: string, mode: 'pct' | 'hex' | 'esc' | 'all'): string {
  if (mode === 'pct') {
    return hasPercentEscapeToken(rawLit)
      ? safePercentDecode(normalizePercentEscapesOnly(rawLit))
      : rawLit;
  }
  if (mode === 'hex') {
    return hasAnyBackslashChar(rawLit) && POLYGLOT_HEX_QUOTE_HINT_RE.test(rawLit)
      ? decodeHexPolyglotLiteral(rawLit)
      : rawLit;
  }
  if (mode === 'esc') {
    return rawLit.includes('\\"') || rawLit.endsWith('\\\\')
      ? unescapeOneBackslashLayer(rawLit)
      : rawLit;
  }
  return hasPolyglotQuoteHint(rawLit) ? decodePolyglotAllFixedPoint(rawLit) : rawLit;
}

function collectModePolyglotProjections(
  trimmed: string,
  mode: 'pct' | 'hex' | 'esc' | 'all',
  seen: Set<string>,
  out: string[],
): boolean {
  const n = trimmed.length;
  interface LitEntry {
    readonly qStart: number;
    readonly qEnd: number;
    readonly rawLit: string;
    readonly decLit: string | null;
    readonly analysis: PolyglotLiteralAnalysis | null;
    readonly evenAdj: boolean;
  }
  const lits: LitEntry[] = [];
  const candidateIndices: number[] = [];
  const closeEscapeOnlyIndices: number[] = [];
  let hasAnyDecodedQuote = false;
  let i = 0;
  while (i < n) {
    const qStart = trimmed.indexOf('"', i);
    if (qStart < 0) break;
    let p = qStart + 1;
    while (p < n) {
      const c = trimmed.charCodeAt(p);
      if (c === 92) {
        p += 2;
        continue;
      }
      if (c === 34) break;
      p += 1;
    }
    if (p >= n) return false;
    const rawLit = trimmed.slice(qStart + 1, p);
    const dec = decodePolyglotStringLit(rawLit, mode);
    let decLit: string | null = null;
    let analysis: PolyglotLiteralAnalysis | null = null;
    let evenAdj = false;
    if (dec !== rawLit) {
      const an = analyzePolyglotLiteral(dec);
      if (an.qCount > 0) {
        hasAnyDecodedQuote = true;
        decLit = dec;
        analysis = an;
        evenAdj = !an.effectiveOddParity && POLYGLOT_QUOTE_ADJ_RE.test(dec);
        candidateIndices.push(lits.length);
      } else if (an.escapesCloseQuote) {
        decLit = dec;
        analysis = an;
        closeEscapeOnlyIndices.push(lits.length);
      }
    }
    lits.push({ qStart, qEnd: p, rawLit, decLit, analysis, evenAdj });
    i = p + 1;
  }
  if (!hasAnyDecodedQuote) return false;
  if (closeEscapeOnlyIndices.length > 0) {
    for (let ci = 0; ci < closeEscapeOnlyIndices.length; ci++) {
      candidateIndices.push(closeEscapeOnlyIndices[ci]);
    }
    candidateIndices.sort((a, b) => a - b);
  }
  if (candidateIndices.length === 0) return false;

  const assemble = (pred: (idx: number) => boolean): string | null => {
    let buf = '';
    let lastEmit = 0;
    let changed = false;
    for (let li = 0; li < lits.length; li++) {
      const entry = lits[li];
      if (entry.decLit !== null && pred(li)) {
        buf += trimmed.slice(lastEmit, entry.qStart + 1) + entry.decLit;
        lastEmit = entry.qEnd;
        changed = true;
      }
    }
    if (!changed) return null;
    const projected = buf + trimmed.slice(lastEmit);
    return projected !== trimmed && isValidJsonContainerOrString(projected) ? projected : null;
  };

  let allProduced = false;
  for (const evenOnly of [false, true]) {
    const proj = assemble(li => (!evenOnly ? true : lits[li].evenAdj));
    if (proj !== null) {
      if (!evenOnly) allProduced = true;
      if (!seen.has(proj)) {
        seen.add(proj);
        out.push(proj);
      }
    }
  }
  let hasParityOrStackCandidate = false;
  for (let ci = 0; ci < candidateIndices.length; ci++) {
    const an = lits[candidateIndices[ci]].analysis;
    if (an !== null && (an.effectiveOddParity || an.unbalancedDelims)) {
      hasParityOrStackCandidate = true;
      break;
    }
  }
  // Skeleton-filtered per-literal, pair, between-span context, complement-subset, and k >= 3
  // fallback (`R50-02`..`R57-04`): runs whenever `evenOnly = false` fails OR when `allProduced`
  // succeeded with parity-flipping / stack-changing candidates that could form an alternate-parity
  // subset (e.g. double-parity arrays hiding coordinates in one parse and exposing them in a subset).
  if ((!allProduced || hasParityOrStackCandidate) && candidateIndices.length >= 2) {
    if (candidateIndices.length > MAX_SKELETON_POLYGLOT_TESTS) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Excess encoded quote-polyglot literals rejected fail-closed.',
      );
    }
    const skelParts: string[] = [];
    const litPartPos: number[] = new Array(lits.length);
    let cursor = 0;
    for (let li = 0; li < lits.length; li++) {
      const entry = lits[li];
      skelParts.push(trimmed.slice(cursor, entry.qStart + 1));
      litPartPos[li] = skelParts.length;
      skelParts.push(`k${li}`);
      cursor = entry.qEnd;
    }
    skelParts.push(trimmed.slice(cursor));
    const validSet = new Set<number>();
    const structuralParticipants: number[] = [];
    const contextParticipants: number[] = [];
    for (let ci = 0; ci < candidateIndices.length; ci++) {
      const li = candidateIndices[ci];
      const entry = lits[li];
      const decLit = entry.decLit;
      const an = entry.analysis;
      if (decLit === null || an === null) continue;
      const partIdx = litPartPos[li];
      const saved = skelParts[partIdx];
      skelParts[partIdx] = decLit;
      const testJson = skelParts.join('');
      skelParts[partIdx] = saved;
      if (isValidJsonContainerOrString(testJson)) {
        validSet.add(li);
      } else if (isRfc8259PolyglotParticipant(decLit, an.escapesCloseQuote)) {
        if (an.effectiveOddParity || an.unbalancedDelims) {
          structuralParticipants.push(li);
        } else {
          contextParticipants.push(li);
        }
      }
    }
    let hasOverlappingStructuralPair = false;
    if (structuralParticipants.length >= 3) {
      // Fail closed on >= 3 encoded quote-parity / container-stack-mutating RFC 8259 polyglot
      // participants in a single container (`R58-04`): for `m <= 2` all `2^m` subsets are
      // exhaustively audited below, whereas `m >= 3` admits exponential double-parity subsets
      // (both with `allProduced = true` and behind decoys) with zero benign GenUI use cases.
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Multi-literal (>= 3) structural polyglot container rejected fail-closed.',
      );
    }
    if (structuralParticipants.length >= 2) {
      // Fail closed rather than silently truncating untested structural polyglot pairs (`R52-02`).
      if (structuralParticipants.length > 14) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Excess ambiguous polyglot quote-pair literals rejected fail-closed.',
        );
      }
      const resolvedPairMembers = new Set<number>();
      const memberPairCount = new Map<number, number>();
      let pairTests = 0;
      for (
        let a = 0;
        a < structuralParticipants.length && pairTests < MAX_SKELETON_ODD_PAIR_TESTS;
        a++
      ) {
        const liA = structuralParticipants[a];
        const decA = lits[liA].decLit;
        if (decA === null) continue;
        const pA = litPartPos[liA];
        const savedA = skelParts[pA];
        skelParts[pA] = decA;
        for (
          let b = a + 1;
          b < structuralParticipants.length && pairTests < MAX_SKELETON_ODD_PAIR_TESTS;
          b++
        ) {
          const liB = structuralParticipants[b];
          const decB = lits[liB].decLit;
          if (decB === null) continue;
          pairTests += 1;
          const pB = litPartPos[liB];
          const savedB = skelParts[pB];
          skelParts[pB] = decB;
          const testJson = skelParts.join('');
          let pairMatched = false;
          if (isValidJsonContainerOrString(testJson)) {
            pairMatched = true;
            validSet.add(liA);
            validSet.add(liB);
            resolvedPairMembers.add(liA);
            resolvedPairMembers.add(liB);
            const pairProj = assemble(idx => idx === liA || idx === liB);
            if (pairProj !== null && !seen.has(pairProj)) {
              seen.add(pairProj);
              out.push(pairProj);
            }
            if (allProduced && candidateIndices.length >= 4) {
              // Also check the complement subset (`candidateIndices \ {liA, liB}`) when
              // `allProduced` was true so an outer parity pair cannot mask a k >= 3 inner subset (`R57-04`).
              const compProj = assemble(idx => idx !== liA && idx !== liB);
              if (compProj !== null && !seen.has(compProj)) {
                seen.add(compProj);
                out.push(compProj);
              }
            }
          }
          // Also test any context-dependent even-quote balanced literals sitting strictly between
          // `(liA, liB)` (`R54-02` Instance 3) so `[L0, L2a, L2b, L1, evenAdjDecoy]` resolves cleanly.
          if (contextParticipants.length > 0 && pairTests < MAX_SKELETON_ODD_PAIR_TESTS) {
            const betweenCtx: number[] = [];
            for (let ci = 0; ci < contextParticipants.length; ci++) {
              const liC = contextParticipants[ci];
              if (liC > liA && liC < liB) betweenCtx.push(liC);
            }
            if (betweenCtx.length > 0) {
              pairTests += 1;
              const savedCtx: Array<[number, string]> = [];
              for (let ci = 0; ci < betweenCtx.length; ci++) {
                const liC = betweenCtx[ci];
                const decC = lits[liC].decLit;
                if (decC !== null) {
                  const pC = litPartPos[liC];
                  savedCtx.push([pC, skelParts[pC]]);
                  skelParts[pC] = decC;
                }
              }
              const spanJson = skelParts.join('');
              for (let si = savedCtx.length - 1; si >= 0; si--) {
                skelParts[savedCtx[si][0]] = savedCtx[si][1];
              }
              if (isValidJsonContainerOrString(spanJson)) {
                pairMatched = true;
                validSet.add(liA);
                validSet.add(liB);
                resolvedPairMembers.add(liA);
                resolvedPairMembers.add(liB);
                const spanSet = new Set<number>([liA, liB]);
                for (let ci = 0; ci < betweenCtx.length; ci++) {
                  validSet.add(betweenCtx[ci]);
                  spanSet.add(betweenCtx[ci]);
                }
                const spanProj = assemble(idx => spanSet.has(idx));
                if (spanProj !== null && !seen.has(spanProj)) {
                  seen.add(spanProj);
                  out.push(spanProj);
                }
              }
            }
          }
          if (pairMatched) {
            const cA = (memberPairCount.get(liA) ?? 0) + 1;
            const cB = (memberPairCount.get(liB) ?? 0) + 1;
            memberPairCount.set(liA, cA);
            memberPairCount.set(liB, cB);
            if (cA >= 2 || cB >= 2) hasOverlappingStructuralPair = true;
          }
          skelParts[pB] = savedB;
        }
        skelParts[pA] = savedA;
      }
      if (pairTests >= MAX_SKELETON_ODD_PAIR_TESTS) {
        const totalPairs =
          (structuralParticipants.length * (structuralParticipants.length - 1)) / 2;
        if (totalPairs > MAX_SKELETON_ODD_PAIR_TESTS || resolvedPairMembers.size < structuralParticipants.length) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Polyglot pair verification budget exceeded fail-closed.',
          );
        }
      }
      // Whenever ANY structural RFC-8259-participating literal remains unresolved after pair/span
      // testing (including `k >= 3` tuples sharing members with a benign resolved pair, `R54-02`
      // Instance 2), test the combined `O(L)` skeleton once and fail closed if still unresolved.
      const unresolvedStructural = structuralParticipants.filter(
        li => !resolvedPairMembers.has(li),
      );
      if (unresolvedStructural.length >= 1) {
        const minSpan = structuralParticipants[0];
        const maxSpan = structuralParticipants[structuralParticipants.length - 1];
        const combinedSet = new Set<number>(validSet);
        for (let ui = 0; ui < unresolvedStructural.length; ui++) {
          combinedSet.add(unresolvedStructural[ui]);
        }
        for (let ci = 0; ci < contextParticipants.length; ci++) {
          const liC = contextParticipants[ci];
          if (liC > minSpan && liC < maxSpan) combinedSet.add(liC);
        }
        const savedParts: Array<[number, string]> = [];
        for (const li of combinedSet) {
          const dec = lits[li].decLit;
          if (dec !== null) {
            const pi = litPartPos[li];
            savedParts.push([pi, skelParts[pi]]);
            skelParts[pi] = dec;
          }
        }
        const combinedSkel = skelParts.join('');
        for (let si = savedParts.length - 1; si >= 0; si--) {
          skelParts[savedParts[si][0]] = savedParts[si][1];
        }
        if (isValidJsonContainerOrString(combinedSkel)) {
          for (const li of combinedSet) {
            validSet.add(li);
          }
        } else if (!allProduced) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Unresolved multi-literal polyglot container rejected fail-closed.',
          );
        }
      }
    } else if (!allProduced && contextParticipants.length >= 2) {
      // Defense in depth (`R55-02`): if >= 2 RFC-8259-participating context literals failed single-literal
      // skeleton validation with zero structural participants, test combined projection or fail closed.
      const combinedSet = new Set<number>(validSet);
      for (let ci = 0; ci < contextParticipants.length; ci++) {
        combinedSet.add(contextParticipants[ci]);
      }
      const savedParts: Array<[number, string]> = [];
      for (const li of combinedSet) {
        const dec = lits[li].decLit;
        if (dec !== null) {
          const pi = litPartPos[li];
          savedParts.push([pi, skelParts[pi]]);
          skelParts[pi] = dec;
        }
      }
      const combinedSkel = skelParts.join('');
      for (let si = savedParts.length - 1; si >= 0; si--) {
        skelParts[savedParts[si][0]] = savedParts[si][1];
      }
      if (isValidJsonContainerOrString(combinedSkel)) {
        for (const li of combinedSet) validSet.add(li);
      } else {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Unresolved multi-literal context polyglot container rejected fail-closed.',
        );
      }
    }
    if (validSet.size > 0) {
      const combined = assemble(li => validSet.has(li));
      if (combined !== null && !seen.has(combined)) {
        seen.add(combined);
        out.push(combined);
      } else if (combined === null) {
        if (!allProduced && hasOverlappingStructuralPair) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Conflicting multi-branch polyglot container rejected fail-closed.',
          );
        }
        for (const li of validSet) {
          const single = assemble(idx => idx === li);
          if (single !== null && !seen.has(single)) {
            seen.add(single);
            out.push(single);
          }
        }
      }
    }
  }
  return true;
}

const POLYGLOT_PROJ_MEMO = new Map<string, readonly string[]>();
const MAX_POLYGLOT_PROJ_MEMO_ENTRIES = 64;
const MAX_POLYGLOT_PROJ_MEMO_KEY_LEN = 65_536;

/**
 * Bounded `O(L)` whole-container polyglot re-projector: checks whether a valid RFC 8259 JSON
 * container ALSO parses as a distinct valid JSON document after decoding `%22`/`%2522`/`%5cu0022`/
 * `%EF%BC%82`/`\uFE6A22`/`\u002522`/`\uFF02`/`\u0022`/`\\u0022`/`\"` inside its string literals
 * (`R49-01`, `R49-02`, `R50-02`, `R51-02`, `R52-02`).
 */
function collectWholeContainerPolyglotProjections(trimmed: string): readonly string[] {
  if (!hasPolyglotQuoteHint(trimmed)) return [];
  if (trimmed.length <= MAX_POLYGLOT_PROJ_MEMO_KEY_LEN) {
    const cached = POLYGLOT_PROJ_MEMO.get(trimmed);
    if (cached !== undefined) return cached;
  }
  const seen = new Set<string>();
  const out: string[] = [];
  // Run `'all'` first: it is a fixed-point superset of `'pct'`, `'hex'`, and `'esc'` for quote
  // production, so if `'all'` yields zero candidate quote-producing literals (e.g. `%25255c`
  // backslash-only URLs), skip separate `'pct'`/`'hex'`/`'esc'` scans in O(1).
  const hadQuoteCandidates = collectModePolyglotProjections(trimmed, 'all', seen, out);
  if (hadQuoteCandidates) {
    const hasPct = hasPercentEscapeToken(trimmed);
    const hasBs = hasAnyBackslashChar(trimmed) && POLYGLOT_HEX_QUOTE_HINT_RE.test(trimmed);
    if (hasPct) collectModePolyglotProjections(trimmed, 'pct', seen, out);
    if (hasBs) collectModePolyglotProjections(trimmed, 'hex', seen, out);
    if (trimmed.includes('\\"')) collectModePolyglotProjections(trimmed, 'esc', seen, out);
  }
  if (trimmed.length <= MAX_POLYGLOT_PROJ_MEMO_KEY_LEN) {
    if (POLYGLOT_PROJ_MEMO.size >= MAX_POLYGLOT_PROJ_MEMO_ENTRIES) {
      const oldest = POLYGLOT_PROJ_MEMO.keys().next().value;
      if (oldest !== undefined) POLYGLOT_PROJ_MEMO.delete(oldest);
    }
    POLYGLOT_PROJ_MEMO.set(trimmed, out);
  }
  return out;
}

/**
 * Sound RFC 8259 participant filter (`R52-02` / zero-FP AADR site labels): a decoded literal `decLit`
 * substituted into `"<decLit>"` can only participate in valid RFC 8259 JSON syntax if EITHER:
 * 1) Its first unescaped `"` closes the outer string and is followed (after optional ws) by `,`, `:`,
 *    `}`, `]`, or end-of-string (e.g. `v",{...`, `k":1,...`, `"}}},"w`), OR
 * 2) It continues after an earlier odd-quote literal and therefore begins with `,`, `:`, `}`, or `]`
 *    (e.g. `:"z`, `,"z`). Benign quoted prose like `Kazakhstan: "Aigirly` and `x"y` decoys fail both.
 */
function isRfc8259PolyglotParticipant(decLit: string, escapesCloseQuote = false): boolean {
  if (escapesCloseQuote) return true;
  const trimmedStart = decLit.trimStart();
  if (trimmedStart.length > 0) {
    const first = trimmedStart.charCodeAt(0);
    if (first === 44 || first === 58 || first === 125 || first === 93) return true; // , : } ]
  }
  const n = decLit.length;
  for (let i = 0; i < n; i++) {
    const c = decLit.charCodeAt(i);
    if (c === 92) {
      i += 1;
      continue;
    }
    if (c === 34) {
      let p = i + 1;
      while (p < n && isAsciiWs(decLit[p])) p += 1;
      if (p >= n) return true;
      const next = decLit.charCodeAt(p);
      return next === 44 || next === 58 || next === 125 || next === 93; // , : } ]
    }
  }
  return false;
}

/**
 * Exact `O(L)` delimiter-stack auto-closer for unclosed JSON polyglot fragments up to depth 16
 * (`R52-02`): closes any trailing open string literal and pops all open `{`/`[` frames in exact
 * reverse order rather than relying on fixed 1-to-2 brace templates.
 */
function closeUnbalancedJsonFragment(prefix: string): string | null {
  const n = prefix.length;
  const openStack: Array<123 | 91> = [];
  let inStr = false;
  for (let i = 0; i < n; i++) {
    const c = prefix.charCodeAt(i);
    if (inStr) {
      if (c === 92) {
        i += 1;
        continue;
      }
      if (c === 34) inStr = false;
      continue;
    }
    if (c === 34) {
      inStr = true;
    } else if (c === 123 || c === 91) {
      if (openStack.length >= 16) return null;
      openStack.push(c);
    } else if (c === 125) {
      if (openStack.length === 0 || openStack[openStack.length - 1] !== 123) return null;
      openStack.pop();
    } else if (c === 93) {
      if (openStack.length === 0 || openStack[openStack.length - 1] !== 91) return null;
      openStack.pop();
    }
  }
  let base = prefix;
  if (inStr) {
    // Avoid escaping the synthetic closing quote if the fragment ended on an odd backslash run.
    let trailBs = 0;
    let b = base.length - 1;
    while (b >= 0 && base.charCodeAt(b) === 92) {
      trailBs += 1;
      b -= 1;
    }
    if ((trailBs & 1) === 1) base = base.slice(0, -1);
    base += '"';
  } else {
    base = base.replace(/[\s,]+$/, '');
    if (base.endsWith(':')) base += 'null';
  }
  let suffix = '';
  for (let k = openStack.length - 1; k >= 0; k--) {
    suffix += openStack[k] === 123 ? '}' : ']';
  }
  const candidate = base + suffix;
  return candidate.length >= 2 && isValidJsonContainerOrString(candidate) ? candidate : null;
}
const MAX_EMBEDDED_JSON_SUBSTRINGS = 64;
const MAX_EMBEDDED_JSON_RESCANS = 64;
/** All `10` Unicode codepoints in `U+0080..U+10FFFF` that NFKC-normalize to JSON `{ } [ ]` (`R58-01`, `R59-01`). */
const NFKC_BRACKET_RE = /[\uFE37\uFE38\uFE47\uFE48\uFE5B\uFE5C\uFF3B\uFF3D\uFF5B\uFF5D]/;

function hasEmbeddedJsonOrPolyglotHint(s: string): boolean {
  return (
    s.includes('"') ||
    hasPolyglotQuoteHint(s) ||
    (s.includes('[') && s.includes(']') && s.includes(',')) ||
    NFKC_BRACKET_RE.test(s)
  );
}

/**
 * Single-pass `O(L)` quote-aware brace/bracket stack extractor (`R55-03`, `R56-02`): records every
 * balanced `{...}`/`[...]` span, rescans past ANY unclosed outer `{`/`[` (regardless of `inStr`
 * parity, defeating `{ " <JSON> "` paired-quote swallowing) AND rescans inside invalid outer
 * `{...}`/`[...]` spans containing inner `{`/`[` (defeating `{ " <JSON> " }`), accepts maximal
 * non-overlapping valid JSON spans in document order, and fails closed if valid spans or rescans
 * exceed `64`.
 */
function extractBalancedJsonSubstrings(s: string, out: string[]): void {
  const n = s.length;
  const seenSpans = new Set<string>();
  const scanRange = (
    startPos: number,
    endPos: number,
    spans: Array<[number, number]>,
  ): number => {
    const stack: Array<{ readonly open: 123 | 91; readonly pos: number }> = [];
    let inStr = false;
    let i = startPos;
    while (i < endPos) {
      const ch = s.charCodeAt(i);
      if (inStr) {
        if (ch === 92) {
          i += 2;
          continue;
        }
        if (ch === 34) inStr = false;
        i += 1;
        continue;
      }
      if (ch === 34) {
        if (stack.length > 0) inStr = true;
      } else if (ch === 123 || ch === 91) {
        stack.push({ open: ch, pos: i });
      } else if (ch === 125 || ch === 93) {
        const want = ch === 125 ? 123 : 91;
        if (stack.length > 0) {
          if (stack[stack.length - 1].open === want) {
            const top = stack.pop()!;
            if (i + 1 - top.pos > 2) {
              const key = `${top.pos}:${i + 1}`;
              if (!seenSpans.has(key)) {
                seenSpans.add(key);
                spans.push([top.pos, i + 1]);
              }
            }
          } else {
            let matchIdx = stack.length - 2;
            while (matchIdx >= 0 && stack[matchIdx].open !== want) matchIdx -= 1;
            if (matchIdx >= 0) {
              const matched = stack[matchIdx];
              stack.length = matchIdx;
              if (i + 1 - matched.pos > 2) {
                const key = `${matched.pos}:${i + 1}`;
                if (!seenSpans.has(key)) {
                  seenSpans.add(key);
                  spans.push([matched.pos, i + 1]);
                }
              }
            }
          }
        }
      }
      i += 1;
    }
    return stack.length > 0 ? stack[0].pos : -1;
  };

  let rescanCount = 0;
  const spans: Array<[number, number]> = [];
  const runRangeWithUnclosedRescans = (rangeStart: number, rangeEnd: number): void => {
    let unclosedPos = scanRange(rangeStart, rangeEnd, spans);
    while (unclosedPos >= 0 && unclosedPos + 1 < rangeEnd) {
      rescanCount += 1;
      if (rescanCount > MAX_EMBEDDED_JSON_RESCANS) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Excess unclosed embedded JSON blocks rejected fail-closed.',
        );
      }
      const nextUnclosed = scanRange(unclosedPos + 1, rangeEnd, spans);
      if (nextUnclosed <= unclosedPos) break;
      unclosedPos = nextUnclosed;
    }
  };

  runRangeWithUnclosedRescans(0, n);
  if (spans.length === 0) return;

  let found = 0;
  let invalidTested = 0;
  const acceptedIntervals: Array<[number, number]> = [];
  const isCovered = (start: number, end: number): boolean => {
    for (let ai = 0; ai < acceptedIntervals.length; ai++) {
      if (start >= acceptedIntervals[ai][0] && end <= acceptedIntervals[ai][1]) return true;
    }
    return false;
  };

  let processed = 0;
  while (processed < spans.length) {
    // Sort any newly queued spans outermost-first (`start` asc, `end` desc).
    const batch = spans.slice(processed);
    processed = spans.length;
    batch.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : b[1] - a[1]));
    for (let si = 0; si < batch.length; si++) {
      const [start, end] = batch[si];
      if (isCovered(start, end)) continue;
      const sub = s.slice(start, end);
      if (/^[\[{][\s]*[\]}]$/.test(sub)) continue;
      if (isValidJsonContainerOrString(sub)) {
        out.push(sub);
        acceptedIntervals.push([start, end]);
        found += 1;
        if (found > MAX_EMBEDDED_JSON_SUBSTRINGS) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Excess embedded JSON substrings rejected fail-closed.',
          );
        }
      } else {
        if (sub.includes('"') || sub.includes(':')) {
          invalidTested += 1;
          if (invalidTested > MAX_EMBEDDED_JSON_SUBSTRINGS) {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Excess ambiguous embedded JSON-like blocks rejected fail-closed.',
            );
          }
        }
        // Rescan inside rejected `{...}`/`[...]` spans so `{ " <validJSON> " }` cannot swallow inner JSON (`R56-02`).
        let innerOpen = -1;
        for (let k = start + 1; k < end - 1; k++) {
          const ch = s.charCodeAt(k);
          if (ch === 123 || ch === 91) {
            innerOpen = k;
            break;
          }
        }
        if (innerOpen >= 0) {
          rescanCount += 1;
          if (rescanCount > MAX_EMBEDDED_JSON_RESCANS) {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Excess nested invalid embedded JSON blocks rejected fail-closed.',
            );
          }
          runRangeWithUnclosedRescans(innerOpen, end - 1);
        }
      }
    }
  }
}

interface DisjointSpanGroup {
  readonly source: string;
  readonly spans: readonly string[];
}

interface LeafFragmentGroups {
  readonly altSplices: readonly string[];
  readonly disjointGroups: readonly DisjointSpanGroup[];
  readonly all: readonly string[];
}

function computeOutsideProseHp(source: string, spans: readonly string[]): number {
  let remainder = source;
  for (let si = 0; si < spans.length; si++) {
    const pos = remainder.indexOf(spans[si]);
    if (pos >= 0) {
      remainder = `${remainder.slice(0, pos)} ${remainder.slice(pos + spans[si].length)}`;
    }
  }
  return remainder.trim().length > 0 ? countHighPrecisionMetricSpansSingle(remainder) : 0;
}

const LEAF_FRAG_GROUPS_MEMO = new Map<string, LeafFragmentGroups>();
const MAX_LEAF_FRAG_SPLICES_MEMO_ENTRIES = 128;
const MAX_LEAF_FRAG_SPLICES_MEMO_KEY_LEN = 8_192;

function buildLeafFragmentGroups(node: string): LeafFragmentGroups {
  if (node.length <= MAX_LEAF_FRAG_SPLICES_MEMO_KEY_LEN) {
    const cached = LEAF_FRAG_GROUPS_MEMO.get(node);
    if (cached !== undefined) return cached;
  }
  const altSet = new Set<string>();
  const disjointGroups: DisjointSpanGroup[] = [];
  const allSet = new Set<string>();
  const seenSources = new Set<string>();
  const addFor = (s: string): void => {
    if (seenSources.has(s)) return;
    seenSources.add(s);
    const hasQuote = s.includes('"');
    const hasObjOrArr =
      (s.includes('{') && s.includes('}')) || (s.includes('[') && s.includes(']'));
    if (hasQuote && (s.includes(':') || s.includes('{') || s.includes('[')) && s.includes(',')) {
      let matchedFlat = false;
      const c1 = `{"_":"${s}}`;
      if (isValidJsonContainerOrString(c1)) {
        altSet.add(c1);
        allSet.add(c1);
        matchedFlat = true;
      }
      const c2 = `{"_":"${s}"}`;
      if (isValidJsonContainerOrString(c2)) {
        altSet.add(c2);
        allSet.add(c2);
        matchedFlat = true;
      }
      const c3 = `["${s}"]`;
      if (isValidJsonContainerOrString(c3)) {
        altSet.add(c3);
        allSet.add(c3);
        matchedFlat = true;
      }
      if (!matchedFlat) {
        const autoObj = closeUnbalancedJsonFragment(`{"_":"${s}`);
        if (autoObj !== null) {
          altSet.add(autoObj);
          allSet.add(autoObj);
        }
        const autoArr = closeUnbalancedJsonFragment(`["${s}`);
        if (autoArr !== null) {
          altSet.add(autoArr);
          allSet.add(autoArr);
        }
        const autoKey = closeUnbalancedJsonFragment(`{"${s}`);
        if (autoKey !== null) {
          altSet.add(autoKey);
          allSet.add(autoKey);
        }
        const c4 = `{"_":{"_":"${s}"}}`;
        if (isValidJsonContainerOrString(c4)) {
          altSet.add(c4);
          allSet.add(c4);
        }
        const c5 = `{"_":["${s}"]}`;
        if (isValidJsonContainerOrString(c5)) {
          altSet.add(c5);
          allSet.add(c5);
        }
        const stripped = s.replace(/[\s,\\"]+$/, '');
        if (stripped.length > 0 && stripped !== s) {
          const s1 = closeUnbalancedJsonFragment(`{"_":"${stripped}`);
          if (s1 !== null) {
            altSet.add(s1);
            allSet.add(s1);
          }
          const s2 = closeUnbalancedJsonFragment(`{"${stripped}`);
          if (s2 !== null) {
            altSet.add(s2);
            allSet.add(s2);
          }
          const s3 = closeUnbalancedJsonFragment(`["${stripped}`);
          if (s3 !== null) {
            altSet.add(s3);
            allSet.add(s3);
          }
        }
      }
    }
    if (
      hasObjOrArr &&
      (hasQuote || (s.includes('[') && s.includes(']') && s.includes(',')))
    ) {
      const spans: string[] = [];
      extractBalancedJsonSubstrings(s, spans);
      if (spans.length > 0) {
        disjointGroups.push({ source: s, spans });
        for (let i = 0; i < spans.length; i++) allSet.add(spans[i]);
      }
    }
  };
  addFor(node);
  if (hasPolyglotQuoteHint(node) || NFKC_BRACKET_RE.test(node)) {
    const all = decodePolyglotAllFixedPoint(node);
    if (
      all !== node &&
      (all.includes('"') ||
        (all.includes('[') && all.includes(']') && all.includes(',')) ||
        (all.includes('{') && all.includes('}')))
    ) {
      addFor(all);
      if (hasPercentEscapeToken(node)) {
        const pct = safePercentDecode(normalizePercentEscapesOnly(node));
        if (pct !== node && pct !== all) addFor(pct);
      }
      if (hasAnyBackslashChar(node) && POLYGLOT_HEX_QUOTE_HINT_RE.test(node)) {
        const hex = decodeHexPolyglotLiteral(node);
        if (hex !== node && hex !== all) addFor(hex);
      }
    }
  }
  const result: LeafFragmentGroups = {
    altSplices: Array.from(altSet),
    disjointGroups,
    all: Array.from(allSet),
  };
  if (node.length <= MAX_LEAF_FRAG_SPLICES_MEMO_KEY_LEN) {
    if (LEAF_FRAG_GROUPS_MEMO.size >= MAX_LEAF_FRAG_SPLICES_MEMO_ENTRIES) {
      const oldest = LEAF_FRAG_GROUPS_MEMO.keys().next().value;
      if (oldest !== undefined) LEAF_FRAG_GROUPS_MEMO.delete(oldest);
    }
    LEAF_FRAG_GROUPS_MEMO.set(node, result);
  }
  return result;
}

function buildLeafFragmentSplices(node: string): readonly string[] {
  return buildLeafFragmentGroups(node).all;
}

const KEY_FRAG_SPLICES_NULL_MEMO = new Map<string, readonly string[]>();

function buildKeyFragmentSplices(k: string, v: unknown): readonly string[] {
  let vStub = 'null';
  if (v !== null && v !== undefined) {
    if (isWrappedBooleanTrue(v)) {
      vStub = 'true';
    } else {
      const allele = extractAlleleArrayPair(v);
      if (allele !== null) vStub = JSON.stringify(allele);
    }
  }
  if (vStub === 'null' && k.length <= MAX_LEAF_FRAG_SPLICES_MEMO_KEY_LEN) {
    const cached = KEY_FRAG_SPLICES_NULL_MEMO.get(k);
    if (cached !== undefined) return cached;
  }
  const candidates = new Set<string>();
  const addFor = (s: string): void => {
    if (s.includes('"') && s.includes(':')) {
      const c1 = `{"${s}":${vStub}}`;
      if (isValidJsonContainerOrString(c1)) {
        candidates.add(c1);
      } else {
        const autoKey = closeUnbalancedJsonFragment(`{"${s}`);
        if (autoKey !== null) candidates.add(autoKey);
        const c2 = `{"_":{"${s}":${vStub}}}`;
        if (isValidJsonContainerOrString(c2)) {
          candidates.add(c2);
        } else {
          const stripped = s.replace(/[\s,\\"]+$/, '');
          if (stripped.length > 0 && stripped !== s) {
            const s1 = closeUnbalancedJsonFragment(`{"${stripped}`);
            if (s1 !== null) candidates.add(s1);
          }
        }
      }
    }
    if (
      (s.includes('{') && s.includes('}') && s.includes('"')) ||
      (s.includes('[') && s.includes(']') && (s.includes('"') || s.includes(',')))
    ) {
      const kSpans: string[] = [];
      extractBalancedJsonSubstrings(s, kSpans);
      for (let i = 0; i < kSpans.length; i++) candidates.add(kSpans[i]);
    }
  };
  addFor(k);
  if (hasPolyglotQuoteHint(k) || NFKC_BRACKET_RE.test(k)) {
    const all = decodePolyglotAllFixedPoint(k);
    if (
      all !== k &&
      (all.includes('"') ||
        (all.includes('[') && all.includes(']') && all.includes(',')) ||
        (all.includes('{') && all.includes('}')))
    ) {
      addFor(all);
      if (hasPercentEscapeToken(k)) {
        const pct = safePercentDecode(normalizePercentEscapesOnly(k));
        if (pct !== k && pct !== all) addFor(pct);
      }
      if (hasAnyBackslashChar(k) && POLYGLOT_HEX_QUOTE_HINT_RE.test(k)) {
        const hex = decodeHexPolyglotLiteral(k);
        if (hex !== k && hex !== all) addFor(hex);
      }
    }
  }
  const result = Array.from(candidates);
  if (vStub === 'null' && k.length <= MAX_LEAF_FRAG_SPLICES_MEMO_KEY_LEN) {
    if (KEY_FRAG_SPLICES_NULL_MEMO.size >= MAX_LEAF_FRAG_SPLICES_MEMO_ENTRIES) {
      const oldest = KEY_FRAG_SPLICES_NULL_MEMO.keys().next().value;
      if (oldest !== undefined) KEY_FRAG_SPLICES_NULL_MEMO.delete(oldest);
    }
    KEY_FRAG_SPLICES_NULL_MEMO.set(k, result);
  }
  return result;
}

function visitUnwrappedJsonValues(
  raw: string,
  visitor: UnwrappedJsonVisitor,
  jsonBudget = 4,
  polyglotBudget = 2,
  sharedSplice: { remaining: number } = { remaining: 64 },
): boolean {
  if (jsonBudget <= 0) {
    if (extractJsonCandidate(raw) !== null) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested JSON string unwrapping budget exceeded.',
      );
    }
    if (
      hasEmbeddedJsonOrPolyglotHint(raw) &&
      buildLeafFragmentSplices(raw).length > 0
    ) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested embedded JSON fragment budget exceeded.',
      );
    }
    return false;
  }
  const trimmed = extractJsonCandidate(raw);
  if (trimmed === null) {
    // Also inspect top-level non-JSON prose containing embedded JSON objects/arrays (`R55-03`, `R55-04`, `R56-02`).
    if (hasEmbeddedJsonOrPolyglotHint(raw)) {
      const frags = buildLeafFragmentSplices(raw);
      if (frags.length > 0) {
        if (polyglotBudget <= 0) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
          );
        }
        const nextBudget = Math.max(1, jsonBudget - 1);
        for (let fi = 0; fi < frags.length; fi++) {
          if (sharedSplice.remaining <= 0) {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Excess polyglot JSON fragment splices rejected.',
            );
          }
          sharedSplice.remaining -= 1;
          if (
            visitUnwrappedJsonValues(
              frags[fi],
              visitor,
              nextBudget,
              polyglotBudget - 1,
              sharedSplice,
            )
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }
  const isObjOrArr =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'));
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return false;
  }
  if (isObjOrArr) {
    let hasDup = false;
    try {
      assertNoDuplicateJsonObjectKeys(trimmed);
    } catch {
      hasDup = true;
    }
    if (hasDup) {
      if (visitor.onDuplicateKey && visitor.onDuplicateKey() === true) return true;
      const allLits = extractAllRawJsonStringLiterals(trimmed);
      for (let li = 0; li < allLits.length; li++) {
        const lit = allLits[li];
        if (lit !== raw) {
          if (visitor.onString && visitor.onString(lit) === true) return true;
          if (visitUnwrappedJsonValues(lit, visitor, jsonBudget - 1, polyglotBudget, sharedSplice)) {
            return true;
          }
        }
      }
    }
    const projections = collectWholeContainerPolyglotProjections(trimmed);
    if (projections.length > 0) {
      if (polyglotBudget <= 0) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
        );
      }
      const nextBudget = Math.max(1, jsonBudget - 1);
      for (let pi = 0; pi < projections.length; pi++) {
        if (sharedSplice.remaining <= 0) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Excess polyglot JSON container projections rejected.',
          );
        }
        sharedSplice.remaining -= 1;
        if (
          visitUnwrappedJsonValues(
            projections[pi],
            visitor,
            nextBudget,
            polyglotBudget - 1,
            sharedSplice,
          )
        ) {
          return true;
        }
      }
    }
  }
  const stack: unknown[] = [parsed];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === null || node === undefined) continue;
    if (typeof node === 'string') {
      if (node !== raw) {
        if (visitor.onString && visitor.onString(node) === true) return true;
        if (visitUnwrappedJsonValues(node, visitor, jsonBudget - 1, polyglotBudget, sharedSplice)) {
          return true;
        }
      }
      continue;
    }
    if (typeof node === 'number' && Number.isFinite(node)) {
      if (visitor.onNumber && visitor.onNumber(node) === true) return true;
      continue;
    }
    if (Array.isArray(node)) {
      if (visitor.onArray && visitor.onArray(node) === true) return true;
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push(node[i]);
      }
      continue;
    }
    if (typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      const keys = Object.keys(rec);
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        const v = rec[k];
        if (visitor.onObjectEntry && visitor.onObjectEntry(k, v) === true) return true;
        if (visitor.onString && visitor.onString(k) === true) return true;
        if (visitUnwrappedJsonValues(k, visitor, jsonBudget - 1, polyglotBudget, sharedSplice)) {
          return true;
        }
        if (hasEmbeddedJsonOrPolyglotHint(k)) {
          const kFrags = buildKeyFragmentSplices(k, v);
          if (kFrags.length > 0) {
            if (polyglotBudget <= 0) {
              throw new RangeError(
                'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
              );
            }
            const nextBudget = Math.max(1, jsonBudget - 1);
            for (let fi = 0; fi < kFrags.length; fi++) {
              if (sharedSplice.remaining <= 0) {
                throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: Excess polyglot JSON key splices rejected.');
              }
              sharedSplice.remaining -= 1;
              if (
                visitUnwrappedJsonValues(
                  kFrags[fi],
                  visitor,
                  nextBudget,
                  polyglotBudget - 1,
                  sharedSplice,
                )
              ) {
                return true;
              }
            }
          }
        }
        stack.push(v);
      }
    }
  }
  return false;
}

function containsEmbargoedDoiSingle(text: string): boolean {
  if (typeof text !== 'string' || text.length === 0) return false;
  const rawWhatwg = text.replace(/[\t\r\n]+/g, '');
  const rawNoZw = normalizeDoiSlashes(text.replace(ZERO_WIDTH_BIDI_RE, ''));
  const rawNoTabNl = rawNoZw.replace(/[\t\r\n]+/g, '');
  const normText = normalizeDoiSlashes(normalizeForPrivacyScan(normalizeForConduct(text)));
  const normNoTabNl = normText.replace(/[\t\r\n]+/g, '');
  const hasPct = hasAnyPercentChar(rawWhatwg) || hasAnyPercentChar(normNoTabNl);
  const hasBackslash = hasAnyBackslashChar(rawWhatwg) || hasAnyBackslashChar(normNoTabNl);
  // Fast-path O(1) exit when no DOI prefix, percent-encoding, or backslash escape exists anywhere.
  if (
    !hasPct &&
    !hasBackslash &&
    !rawWhatwg.includes('10.') &&
    !rawNoTabNl.includes('10.') &&
    !normNoTabNl.includes('10.')
  ) {
    return false;
  }
  let decoded = normNoTabNl;
  if (hasPct) {
    for (let i = 0; i < MAX_WRAPPER_UNWRAP; i++) {
      if (!hasAnyPercentChar(decoded)) break;
      const pre = normalizePercentEscapesOnly(decoded);
      const collapsed = pre.includes('%2525') ? pre.replace(PERCENT_25_RUN_RE, '%25') : pre;
      const next = percentDecodeOnce(collapsed).replace(/[\t\r\n]+/g, '');
      if (next === decoded) break;
      decoded = next;
    }
    decoded = normalizeDoiSlashes(
      normalizeForPrivacyScan(normalizeForConduct(decoded)),
    ).replace(/[\t\r\n]+/g, '');
  }
  const escDecoded = decoded.includes('\\')
    ? normalizeDoiSlashes(
        normalizeForPrivacyScan(normalizeForConduct(decodeTextEscapesForScan(decoded, true))),
      ).replace(/[\t\r\n]+/g, '')
    : decoded;
  let idEscDecoded =
    decoded.includes('\\') || escDecoded.includes('\\')
      ? normalizeDoiSlashes(
          normalizeForPrivacyScan(
            normalizeForConduct(stripNonHexOddBackslashLetters(escDecoded.includes('\\') ? escDecoded : decoded)),
          ),
        ).replace(/[\t\r\n]+/g, '')
      : escDecoded;
  if (idEscDecoded !== escDecoded && hasAnyPercentChar(idEscDecoded)) {
    idEscDecoded = normalizeDoiSlashes(
      normalizeForPrivacyScan(normalizeForConduct(safePercentDecode(idEscDecoded))),
    ).replace(/[\t\r\n]+/g, '');
  }
  const lower = decoded.toLowerCase();
  const escLower = escDecoded !== decoded ? escDecoded.toLowerCase() : lower;
  const idEscLower = idEscDecoded !== escDecoded ? idEscDecoded.toLowerCase() : escLower;
  for (const emb of EMBARGOED_DOI_SET) {
    if (
      lower.includes(emb) ||
      (escLower !== lower && escLower.includes(emb)) ||
      (idEscLower !== escLower && idEscLower.includes(emb))
    ) {
      return true;
    }
  }
  const hasDoiPrefixHint =
    ASCII_DOI_PREFIX_HINT_RE.test(rawWhatwg) ||
    ASCII_DOI_PREFIX_HINT_RE.test(normNoTabNl) ||
    ASCII_DOI_PREFIX_HINT_RE.test(decoded) ||
    ASCII_DOI_PREFIX_HINT_RE.test(escDecoded) ||
    ASCII_DOI_PREFIX_HINT_RE.test(idEscDecoded) ||
    escDecoded.includes('\\u') ||
    escDecoded.includes('\\x') ||
    escDecoded.includes('\\t') ||
    escDecoded.includes('\\n') ||
    escDecoded.includes('\\r') ||
    findLastValidPctIdx(escDecoded) >= 0;
  if (!hasDoiPrefixHint) {
    return false;
  }
  const hashed = new Set<string>();
  // Per-call memoization of pure hex-only decoding, single-pass RFC 8259 parity-exact unescaping,
  // NFKC/percent normalization, and raw vs NFKC single-step percent-decoding eliminates redundant 64 KB rescans.
  const hexOnlyCache = new Map<string, string>();
  const jsonPassCache = new Map<string, string>();
  const normPctCache = new Map<string, string>();
  const nfkcCache = new Map<string, string>();
  const pctRawCache = new Map<string, string>();
  const pctNfkcCache = new Map<string, string>();
  let sawNormPctChange = false;
  const cachedNormPct = (s: string): string => {
    if (!hasAnyPercentChar(s) || isAllAscii(s)) return s;
    const hit = normPctCache.get(s);
    if (hit !== undefined) return hit;
    const res = normalizePercentEscapesOnly(s);
    if (res !== s) sawNormPctChange = true;
    normPctCache.set(s, res);
    if (res !== s) normPctCache.set(res, res);
    return res;
  };
  const cachedNfkc = (s: string): string => {
    if (isAllAscii(s)) return s;
    const hit = nfkcCache.get(s);
    if (hit !== undefined) return hit;
    const res = s.normalize('NFKC').replace(/[\t\r\n]+/g, '');
    nfkcCache.set(s, res);
    if (res !== s) nfkcCache.set(res, res);
    return res;
  };
  const cachedHexOnly = (s: string): string => {
    const hit = hexOnlyCache.get(s);
    if (hit !== undefined) return hit;
    const res = decodeUnicodeHexFixpoint(s);
    hexOnlyCache.set(s, res);
    if (res !== s) hexOnlyCache.set(res, res);
    return res;
  };
  const cachedJsonPass = (s: string): string => {
    const hit = jsonPassCache.get(s);
    if (hit !== undefined) return hit;
    const res = decodeJsonEscapeSinglePass(s, true);
    jsonPassCache.set(s, res);
    return res;
  };
  const cachedPercentStepRaw = (s: string): string => {
    const hit = pctRawCache.get(s);
    if (hit !== undefined) return hit;
    const res = percentDecodeOnce(s).replace(/[\t\r\n]+/g, '');
    pctRawCache.set(s, res);
    return res;
  };
  const cachedPercentStepNfkc = (s: string): string => {
    const hit = pctNfkcCache.get(s);
    if (hit !== undefined) return hit;
    const res = percentDecodeOnce(cachedNormPct(s)).replace(/[\t\r\n]+/g, '');
    pctNfkcCache.set(s, res);
    return res;
  };
  // Deterministic fixed-cost linear schedules (deduplicated, zero dropped states) covering:
  // 1) Raw un-NFKC'd browser/WHATWG lane (preserving exact segment counts for NFKC slash ligatures
  //    U+2100/U+2101/U+2105/U+2106 and non-dot segments `\uFF0E`/`\uFE52`/`\u2024`),
  // 2) NFKC percent-escape lane (`normalizePercentEscapesOnly`), and
  // 3) NFKC-preserving-`\p{Cf}` lane (normalizing fullwidth/small glyphs without stripping `.\u200B`/`.\u{E0020}`).
  const seenStrict = new Set<string>();
  const seenBackslashRaw = new Set<string>();
  const seenBackslashNfkc = new Set<string>();
  const seenPostJsonSeedsRaw = new Set<string>();
  const seenPostJsonSeedsNfkc = new Set<string>();
  const segNormCache = new Map<string, CachedDoiSegInfo>();
  const runStrictCandidate = (candidate: string): boolean => {
    if (seenStrict.has(candidate)) return false;
    seenStrict.add(candidate);
    if (hasEmbargoedDoiInPathStack(candidate, false, true, hashed, segNormCache)) return true;
    if (
      UNICODE_OR_ENCODED_SLASH_HINT_RE.test(candidate) &&
      hasEmbargoedDoiInPathStack(candidate, true, true, hashed, segNormCache)
    ) {
      return true;
    }
    return false;
  };
  const checkStrictState = (step: string): boolean => {
    if (runStrictCandidate(step)) return true;
    const normPct = cachedNormPct(step);
    if (normPct !== step && runStrictCandidate(normPct)) return true;
    return false;
  };
  const evalBackslashChain = (
    step: string,
    applyNfkcVariant: boolean,
    checkFn: (s: string) => boolean,
  ): boolean => {
    if (!hasAnyBackslashChar(step)) return false;
    const seenSeeds = applyNfkcVariant ? seenBackslashNfkc : seenBackslashRaw;
    if (seenSeeds.has(step)) return false;
    seenSeeds.add(step);
    // 1) Pure hex-only decode preserves raw literal `\/`, `\\`, `\t` segment counts.
    const hexOnly = cachedHexOnly(step);
    if (hexOnly !== step && checkFn(hexOnly)) return true;
    // 2) Step-by-step RFC 8259 / JS parity-exact single-pass unescape (up to 4 layers),
    //    evaluating every intermediate layer and its pure hex-only projection.
    let cur = step;
    for (let layer = 0; layer < 4; layer++) {
      if (!hasAnyBackslashChar(cur)) break;
      const next = cachedJsonPass(cur);
      if (next === cur) break;
      cur = next;
      if (checkFn(cur)) return true;
      if (hasAnyBackslashChar(cur)) {
        const curHex = cachedHexOnly(cur);
        if (curHex !== cur && checkFn(curHex)) return true;
      }
    }
    return false;
  };
  const runStrictLane = (
    laneSeed: string,
    applyNfkcVariant: boolean,
    useNfkcPercentStep: boolean,
  ): boolean => {
    const stepPct = useNfkcPercentStep ? cachedPercentStepNfkc : cachedPercentStepRaw;
    const seenPostJsonSeeds = useNfkcPercentStep ? seenPostJsonSeedsNfkc : seenPostJsonSeedsRaw;
    const checkWithOptionalNfkc = (s: string): boolean => {
      if (checkStrictState(s)) return true;
      if (applyNfkcVariant) {
        const nf = cachedNfkc(s);
        if (nf !== s && checkStrictState(nf)) return true;
      }
      return false;
    };
    // Schedule A/B (unified): 0..4 percent-decode steps, evaluating pure hex-only + RFC 8259 parity
    // layers 1..4 at every step AND running 0..4 post-unescape percent-decode steps (plus deduplicated
    // post-percent backslash chains) on every distinct unescaped seed across p = 0..4.
    let cur = laneSeed;
    for (let p = 0; p < 5; p++) {
      if (checkWithOptionalNfkc(cur)) return true;
      if (evalBackslashChain(cur, applyNfkcVariant, checkWithOptionalNfkc)) return true;
      if (hasAnyBackslashChar(cur)) {
        const postSeeds: string[] = [];
        const addSeed = (s: string): void => {
          if (s !== cur && !seenPostJsonSeeds.has(s)) {
            seenPostJsonSeeds.add(s);
            postSeeds.push(s);
          }
        };
        addSeed(cachedHexOnly(cur));
        let jCur = cur;
        for (let layer = 0; layer < 4; layer++) {
          if (!hasAnyBackslashChar(jCur)) break;
          const jNext = cachedJsonPass(jCur);
          if (jNext === jCur) break;
          jCur = jNext;
          addSeed(jCur);
          if (hasAnyBackslashChar(jCur)) addSeed(cachedHexOnly(jCur));
        }
        for (let si = 0; si < postSeeds.length; si++) {
          let curPost = postSeeds[si];
          for (let q = 0; q < 5; q++) {
            if (checkWithOptionalNfkc(curPost)) return true;
            if (q > 0 && evalBackslashChain(curPost, applyNfkcVariant, checkWithOptionalNfkc)) {
              return true;
            }
            if (!hasAnyPercentChar(curPost)) break;
            const nextPostPct = stepPct(curPost);
            if (nextPostPct === curPost) break;
            curPost = nextPostPct;
          }
        }
      }
      if (!hasAnyPercentChar(cur)) break;
      const nextPct = stepPct(cur);
      if (nextPct === cur) break;
      cur = nextPct;
    }
    // Schedule C: backslash-first interleaved RFC 8259 unescape + percent-decode up to 6 rounds
    let curC = laneSeed;
    for (let r = 0; r < 6; r++) {
      let next = curC;
      if (hasAnyBackslashChar(next)) {
        next = cachedJsonPass(next);
        if (next !== curC && checkWithOptionalNfkc(next)) return true;
      }
      if (hasAnyPercentChar(next)) {
        const afterPct = stepPct(next);
        if (afterPct !== next) {
          next = afterPct;
          if (checkWithOptionalNfkc(next)) return true;
          if (evalBackslashChain(next, applyNfkcVariant, checkWithOptionalNfkc)) return true;
        }
      }
      if (hasAnyBackslashChar(next)) {
        const afterJson = cachedJsonPass(next);
        if (afterJson !== next) {
          next = afterJson;
          if (checkWithOptionalNfkc(next)) return true;
        }
      }
      if (next === curC) break;
      curC = next;
      if (evalBackslashChain(curC, applyNfkcVariant, checkWithOptionalNfkc)) return true;
    }
    // Schedule D: symmetric percent-first interleaved (percent-decode -> RFC 8259 unescape -> percent-decode) up to 6 rounds
    let curD = laneSeed;
    for (let r = 0; r < 6; r++) {
      let next = curD;
      if (hasAnyPercentChar(next)) {
        const afterPct1 = stepPct(next);
        if (afterPct1 !== next) {
          next = afterPct1;
          if (checkWithOptionalNfkc(next)) return true;
          if (evalBackslashChain(next, applyNfkcVariant, checkWithOptionalNfkc)) return true;
        }
      }
      if (hasAnyBackslashChar(next)) {
        const afterJson = cachedJsonPass(next);
        if (afterJson !== next) {
          next = afterJson;
          if (checkWithOptionalNfkc(next)) return true;
        }
      }
      if (hasAnyPercentChar(next)) {
        const afterPct2 = stepPct(next);
        if (afterPct2 !== next) {
          next = afterPct2;
          if (checkWithOptionalNfkc(next)) return true;
          if (evalBackslashChain(next, applyNfkcVariant, checkWithOptionalNfkc)) return true;
        }
      }
      if (next === curD) break;
      curD = next;
    }
    return false;
  };
  if (runStrictLane(rawWhatwg, true, false)) return true;
  if (sawNormPctChange) {
    const normPctSeed = cachedNormPct(rawWhatwg);
    if (runStrictLane(normPctSeed, true, true)) return true;
  }
  const nfkcKeepCf = cachedNfkc(rawWhatwg);
  if (nfkcKeepCf !== rawWhatwg && runStrictLane(nfkcKeepCf, false, true)) return true;

  const uniqueSources = new Set<string>([rawNoTabNl, normNoTabNl]);
  if (hasPct) {
    uniqueSources.add(safePercentDecodePreservingSpaces(rawNoTabNl));
    uniqueSources.add(safePercentDecodePreservingSpaces(normalizePercentEscapesOnly(rawNoTabNl)));
    uniqueSources.add(safePercentDecodePreservingSpaces(normalizePercentEscapesOnly(normNoTabNl)));
    uniqueSources.add(decoded);
  }
  if (escDecoded !== decoded) {
    uniqueSources.add(escDecoded);
  }
  if (idEscDecoded !== escDecoded && idEscDecoded !== decoded) {
    uniqueSources.add(idEscDecoded);
  }
  const seenLoose = new Set<string>();
  const runLooseCandidate = (candidate: string): boolean => {
    if (seenLoose.has(candidate)) return false;
    seenLoose.add(candidate);
    if (hasEmbargoedDoiInPathStack(candidate, false, false, hashed, segNormCache)) return true;
    if (
      UNICODE_OR_ENCODED_SLASH_HINT_RE.test(candidate) &&
      hasEmbargoedDoiInPathStack(candidate, true, false, hashed, segNormCache)
    ) {
      return true;
    }
    return false;
  };
  for (const src of uniqueSources) {
    if (runLooseCandidate(src)) return true;
    if (hasAnyPercentChar(src)) {
      const normSrc = normalizePercentEscapesOnly(src);
      if (normSrc !== src && runLooseCandidate(normSrc)) return true;
    }
  }
  return false;
}

const DOI_SCAN_MEMO = new Map<string, boolean>();
const MAX_DOI_SCAN_MEMO_ENTRIES = 256;
const MAX_DOI_SCAN_MEMO_KEY_LEN = 2048;

/** Check whether a string contains any embargoed DOI (raw, percent-encoded, backslash, Unicode, tab/CR/LF, JSON-escaped object/array/key/duplicate-key, or dot-segment obfuscated) in bounded linear time. */
export function containsEmbargoedDoi(text: string): boolean {
  if (typeof text !== 'string' || text.length === 0) return false;
  if (text.length <= MAX_DOI_SCAN_MEMO_KEY_LEN) {
    const cached = DOI_SCAN_MEMO.get(text);
    if (cached !== undefined) return cached;
  }
  let result = containsEmbargoedDoiSingle(text);
  if (!result) {
    try {
      result = visitUnwrappedJsonValues(text, {
        onString: s => containsEmbargoedDoiSingle(s),
      });
    } catch {
      // Fail closed on pathological nested wrapper depth or ambiguous hex-escaped JSON containers (`R48-05`).
      result = true;
    }
  }
  if (text.length <= MAX_DOI_SCAN_MEMO_KEY_LEN) {
    if (DOI_SCAN_MEMO.size >= MAX_DOI_SCAN_MEMO_ENTRIES) {
      const oldest = DOI_SCAN_MEMO.keys().next().value;
      if (oldest !== undefined) DOI_SCAN_MEMO.delete(oldest);
    }
    DOI_SCAN_MEMO.set(text, result);
  }
  return result;
}

function isAsciiAlpha(ch: string): boolean {
  if (ch.length !== 1) return false;
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

const DOI_SCI_FLOAT_RE = /(?:\d(?:\.\d*)?|\.\d+)e[+-]?\d+/i;
const DOI_DOT_THREE_RE = /\.\d{3,}/;
const DOI_HYPHEN_INT_DUMP_RE = /^\d+(?:-+\d+){2,}$/;
const DOI_DECIMAL_RE = /\.\d/;
const SAFE_BMC_ISSN_DOI_RE = /^10\.1186\/\d{4}-\d{4}-\d{1,3}-\d{1,4}$/i;
const SAFE_ELSEVIER_PII_DOI_RE = /^10\.1016\/s?\d{4}-\d{4}\(\d{2}\)\d{5}-[\dx]$/i;
const SAFE_SPRINGER_DOI_RE = /^10\.(?!1000\/)\d{4,9}\/s\d{5}-\d{3}-\d{4,5}-[\da-z]$/i;
const SAFE_YEAR_HYPHEN_DOI_RE = /^10\.(?!1000\/)\d{4,9}\/[a-z]{2,12}-(?:19|20)\d{2}-\d{3,6}$/i;
const SAFE_NATURE_NG_LEGACY_DOI_RE = /^10\.1038\/ng(?:0[1-9]|1[0-2])\d{2}-\d{1,4}$/i;
const SAFE_NATURE_LEGACY_A0_DOI_RE = /^10\.1038\/\d{6}[a-z]\d$/i;
const SAFE_FASEB_DOI_RE = /^10\.1096\/fj\.\d{2}-\d{4,6}(?:[a-z]{1,6})?$/i;
const SAFE_RESEARCH_SQUARE_DOI_RE = /^10\.21203\/rs\.\d+\.rs-\d{5,9}\/v\d{1,2}$/i;
const SAFE_PURE_INT_SUFFIX_RE = /^\d{1,12}$/;
const DOI_DOT_HYPHEN_RE = /\.-|-\./;
const SAFE_SCHOLARLY_DOT3_DOI_RE =
  /^10\.(?!1000\/)\d{4,9}\/(?:(?:(?:j|sj|journal)\.)?[a-z]{2,18}\.(?:(?:19|20)\d{2}(?:\.(?:\d{2}\.\d{3}|\d{1,14}|[a-z]\d{4,8})|-\d{3,5})|\d{5,14}|[1-9]\d{1,3}|\d{2,3}\.\d{1,2}\.\d{3,4}|\d{3,6}\.(?:(?:19|20)\d{2}|\d{3,6})|v\d{1,3}\.\d{1,2}\.\d{3,4}\.[a-z0-9]+)|(?:19|20)\d{2}\.\d{2}\.\d{2}\.\d{5,8}|\d{8}\.(?:19|20)\d{2}\.\d{5,8}|[a-z]{3,12}\/\d{1,3}\.\d{1,2}\.\d{3,4}|j\.\d{4}-\d{4}\.(?:19|20)\d{2}\.(?:[a-z]{1,3})?\d{4,6}\.x)$/i;

/** Linear-time peel of trailing sentence/citation punctuation (`.`, `;`, `:`, and unbalanced `)`). */
function splitDoiTrailingPunct(raw: string): readonly [string, string] {
  let openParens = 0;
  let closeParens = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '(') openParens += 1;
    else if (raw[i] === ')') closeParens += 1;
  }
  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1];
    if (ch === '.' || ch === ';' || ch === ':') {
      end -= 1;
    } else if (ch === ')' && closeParens > openParens) {
      closeParens -= 1;
      end -= 1;
    } else {
      break;
    }
  }
  return end === raw.length ? [raw, ''] : [raw.slice(0, end), raw.slice(end)];
}

function stripSafeSemvers(input: string): string {
  const allMatches = input.match(STRICT_SEMVER_RE);
  if (!allMatches || allMatches.length > 4) return input;
  return input.replace(STRICT_SEMVER_RE, match => {
    const dash = match.indexOf('-');
    if (dash < 0) return ' ';
    const pre = match.slice(dash + 1);
    if (
      pre.length > 24 ||
      !SAFE_SEMVER_PRERELEASE_RE.test(pre) ||
      SEMVER_THREE_DEC_RE.test(pre) ||
      SEMVER_SCI_RE.test(pre)
    ) {
      return match;
    }
    NUM_SPAN_RE.lastIndex = 0;
    const nums = pre.match(NUM_SPAN_RE);
    if (nums && nums.length >= 2) return match;
    return ' ';
  });
}

function stripSafeDois(input: string): string {
  const allMatches = input.match(DOI_RE);
  if (!allMatches || allMatches.length > 12) return input;
  return input.replace(DOI_RE, match => {
    const [core, trailing] = splitDoiTrailingPunct(match);
    if (core.length > 96 || /^10\.1000\//i.test(core)) return match;
    const slash = core.indexOf('/');
    const suffix = slash >= 0 ? core.slice(slash + 1) : '';
    if (suffix === '') return match;
    if (
      SAFE_BMC_ISSN_DOI_RE.test(core) ||
      SAFE_ELSEVIER_PII_DOI_RE.test(core) ||
      SAFE_SPRINGER_DOI_RE.test(core) ||
      SAFE_YEAR_HYPHEN_DOI_RE.test(core) ||
      SAFE_NATURE_NG_LEGACY_DOI_RE.test(core) ||
      SAFE_NATURE_LEGACY_A0_DOI_RE.test(core)
    ) {
      return ` ${trailing}`;
    }
    if (
      DOI_DOT_THREE_RE.test(suffix) ||
      DOI_SCI_FLOAT_RE.test(suffix) ||
      DOI_DECIMAL_RE.test(suffix)
    ) {
      return SAFE_SCHOLARLY_DOT3_DOI_RE.test(core) ||
        SAFE_FASEB_DOI_RE.test(core) ||
        SAFE_RESEARCH_SQUARE_DOI_RE.test(core)
        ? ` ${trailing}`
        : match;
    }
    if (
      suffix.includes('-') ||
      suffix.includes('+') ||
      DOI_DOT_HYPHEN_RE.test(suffix) ||
      DOI_HYPHEN_INT_DUMP_RE.test(suffix)
    ) {
      return match;
    }
    if (!/[A-Za-z]/.test(suffix) && !SAFE_PURE_INT_SUFFIX_RE.test(suffix)) {
      return match;
    }
    NUM_SPAN_RE.lastIndex = 0;
    const allSpans = suffix.match(NUM_SPAN_RE);
    if (allSpans && allSpans.length >= 2) {
      return match;
    }
    const segs = suffix.split(/[;/:(),_.]+/).filter(Boolean);
    let numCount = 0;
    for (let i = 0; i < segs.length; i++) {
      if (HIGH_PREC_FLOAT_RE.test(segs[i])) return match;
      if (ANY_STANDALONE_NUM_RE.test(segs[i])) numCount += 1;
    }
    if (numCount >= 2) return match;
    return ` ${trailing}`;
  });
}

/**
 * Unified `H7-B-01` + `H5-B-20` + `H8-A-12` + `H11-B-02` regex-extracted raw 25D coordinate detector.
 * Zero false positives on multi-clade filters, overlay weights, fit/AF percentages, DOIs, and semvers;
 * blocks all delimiter forms (`~`, `*`, `@`, `^`, `+`, `'`, `%`, `x`, whitespace, brackets), contiguous
 * signed runs (`-0.0123-0.0140-...`), multi-pass percent-encoding (`<= 5`), NFKC/ZWSP obfuscation,
 * keyed integer maps, and numeric dumps.
 */
function containsRawCoordinateVectorOnCleaned(
  cleaned: string,
  mode: 'url_param' | 'scene_text',
): boolean {
  // Rule C: Block hostile keyed coordinate maps (indexed >= 5 or generic short keys >= 12)
  KEYED_COORD_PAIR_RE.lastIndex = 0;
  const keyedMatches = cleaned.match(KEYED_COORD_PAIR_RE);
  if (keyedMatches && keyedMatches.length >= 5) return true;

  GENERIC_KEYED_NUM_PAIR_RE.lastIndex = 0;
  const genericKeyedMatches = cleaned.match(GENERIC_KEYED_NUM_PAIR_RE);
  if (genericKeyedMatches && genericKeyedMatches.length >= 12) return true;

  // Rule A & Rule B: Regex numeric span extraction catching arbitrary delimiters and contiguous signs
  const minHighPrec = mode === 'url_param' ? 5 : 8;
  const maxTotalHighPrec = mode === 'url_param' ? 6 : 8;
  const maxTotalDec = mode === 'url_param' ? 10 : 16;
  let hpRun = 0;
  let totalHp = 0;
  let totalDec = 0;
  let lastHpEnd = -1;
  let numRun = 0;
  let lastNumEnd = -1;

  NUM_SPAN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUM_SPAN_RE.exec(cleaned)) !== null) {
    const tok = m[0];
    const start = m.index;
    const end = start + tok.length;
    const prevChar = start > 0 ? cleaned[start - 1] : '';
    const prevPrevChar = start > 1 ? cleaned[start - 2] : '';
    const nextChar = end < cleaned.length ? cleaned[end] : '';
    const nextNextChar = end + 1 < cleaned.length ? cleaned[end + 1] : '';
    const prevIsSingleLetterSep =
      isAsciiAlpha(prevChar) && prevPrevChar !== '' && /[0-9]/.test(prevPrevChar);
    const nextIsSingleLetterSep =
      isAsciiAlpha(nextChar) && nextNextChar !== '' && /[+\-0-9.]/.test(nextNextChar);
    const hasLeadingSign = tok[0] === '+' || tok[0] === '-';
    const standalone =
      (!isAsciiAlpha(prevChar) || prevIsSingleLetterSep || hasLeadingSign) &&
      (!isAsciiAlpha(nextChar) || nextIsSingleLetterSep);

    if (tok.includes('.') && nextChar !== '%') {
      totalDec += 1;
      if (totalDec >= maxTotalDec) return true;
    }

    // Rule A: High-precision floats (>= 3 fractional digits or scientific notation), suffix & key tolerant
    if (HIGH_PREC_FLOAT_RE.test(tok)) {
      totalHp += 1;
      if (totalHp >= maxTotalHighPrec) return true;
      if (hpRun === 0) {
        hpRun = 1;
      } else {
        const gap = cleaned.slice(lastHpEnd, start);
        const pureDelim =
          /^[^A-Za-z0-9]*$/.test(gap) ||
          /^[^A-Za-z0-9]*[A-Za-z]{1,2}[^A-Za-z0-9]*$/.test(gap);
        const gapCore = pureDelim ? '' : gap.replace(/[^A-Za-z0-9_]+/g, ' ').trim();
        const singleShortKey = !pureDelim && gap.length <= 24 && SHORT_KEY_RE.test(gapCore);
        hpRun = pureDelim || singleShortKey ? hpRun + 1 : 1;
      }
      lastHpEnd = end;
      if (hpRun >= minHighPrec) return true;
    }

    // Rule B: >= 12 consecutive standalone numbers of any precision without intervening multi-letter prose
    if (standalone) {
      if (numRun === 0) {
        numRun = 1;
      } else {
        const gap = cleaned.slice(lastNumEnd, start);
        const intDelim =
          /^[^A-Za-z0-9]*$/.test(gap) || /^[^A-Za-z0-9]*[A-Za-z][^A-Za-z0-9]*$/.test(gap);
        numRun = intDelim ? numRun + 1 : 1;
      }
      lastNumEnd = end;
      if (numRun >= 12) return true;
    }
  }

  return false;
}

export function containsRawCoordinateVectorHardened(
  value: string,
  mode: 'url_param' | 'scene_text' = 'url_param',
): boolean {
  if (typeof value !== 'string') {
    throw new RangeError('containsRawCoordinateVectorHardened requires a string value.');
  }
  if (mode !== 'url_param' && mode !== 'scene_text') {
    throw new RangeError(`Invalid coordinate scan mode "${String(mode)}".`);
  }
  if (value.length === 0) return false;

  const normalized = normalizeForPrivacyScan(value);
  const decoded = normalized.includes('%')
    ? normalizeForPrivacyScan(safePercentDecode(normalized))
    : normalized;
  if (containsRawCoordinateVectorOnCleaned(stripSafeSemvers(stripSafeDois(decoded)), mode)) {
    return true;
  }
  if (decoded.includes('\\')) {
    const layers = collectDecodedEscapeLayers(decoded);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      if (
        layer !== decoded &&
        containsRawCoordinateVectorOnCleaned(stripSafeSemvers(stripSafeDois(layer)), mode)
      ) {
        return true;
      }
    }
  }
  return false;
}

export interface GenomicLeakCheckOptions {
  readonly allowRamOnlyTainted?: boolean;
}

const RAM_TAINTED_HINT_RE = /ramonlytainted/i;
const FORBIDDEN_SNP_KEY_HINT_RE =
  /panelgenotypes|rawgenome|parsedgenome|ydnaevidence|traitcalls|paintedchromosomes|duophasing|sharedsegments|kingkinship|usergenotype|calledgenotype|diploidcall/i;
const FORBIDDEN_GENOMIC_KEY_HINT_RE =
  /panelgenotypes|rawgenome|parsedgenome|ydnaevidence|traitcalls|paintedchromosomes|duophasing|sharedsegments|kingkinship|ghostcoords|targetcoords|g25line|usergenotype|calledgenotype|diploidcall/i;
const DTC_VENDOR_HINT_RE = /23andme|ancestrydna|myheritage|familytreedna|ftdna|livingdna/i;
const DTC_FILENAME_HINT_RE =
  /genome_|23andme|ancestrydna|myheritage|familytreedna|ftdna|livingdna/i;
const RSID_HINT_RE = /rs\d{3}/i;
const GENOTYPE_HINT_RE = /genotype/i;
const CHROM_HINT_RE = /chr/i;

function scanRawDtcOrSnpText(
  text: string,
  allowRamOnlyTainted: boolean,
): void {
  if (!allowRamOnlyTainted && RAM_TAINTED_HINT_RE.test(text) && RAM_TAINTED_TRUE_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: RAM-only tainted dropzone scene cannot be exported or shared.',
    );
  }
  if (FORBIDDEN_SNP_KEY_HINT_RE.test(text) && FORBIDDEN_SNP_KEY_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden personal SNP or genomic key detected.',
    );
  }
  if (DTC_VENDOR_HINT_RE.test(text) && DTC_HEADER_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Direct-to-consumer raw genome file header detected.',
    );
  }
  if (RSID_HINT_RE.test(text)) {
    if (DTC_FOUR_COL_ROW_RE.test(text)) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Raw 4-column DTC genotype row detected.',
      );
    }
    INLINE_RSID_DIPLOID_PAIR_RE.lastIndex = 0;
    if (INLINE_RSID_DIPLOID_PAIR_RE.test(text)) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Personal rsID genotype call detected.',
      );
    }
    INLINE_RSID_HEMI_PAIR_RE.lastIndex = 0;
    if (INLINE_RSID_HEMI_PAIR_RE.test(text)) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Personal hemizygous rsID genotype call detected.',
      );
    }
  }
  if (GENOTYPE_HINT_RE.test(text) && PERSONAL_GENOTYPE_FIELD_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal diploid genotype call detected.',
    );
  }
  if (text.includes('+') || text.includes('-')) {
    YDNA_DERIVED_SNP_RE.lastIndex = 0;
    const ySnpMatches = text.match(YDNA_DERIVED_SNP_RE);
    if (ySnpMatches && ySnpMatches.length >= 2) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Personal Y-DNA SNP derivation cluster detected.',
      );
    }
  }
  if (CHROM_HINT_RE.test(text) && CHROM_INTERVAL_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal chromosome basepair interval detected.',
    );
  }
  if (DTC_FILENAME_HINT_RE.test(text) && DTC_FILENAME_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal DTC microarray filename detected.',
    );
  }
}

function assertNoRawDtcOrSnpLeakSingle(
  rawText: string,
  allowRamOnlyTainted: boolean,
): void {
  const norm = normalizeForPrivacyScan(rawText);
  scanRawDtcOrSnpText(norm, allowRamOnlyTainted);
  const decoded = norm.includes('%') ? normalizeForPrivacyScan(safePercentDecode(norm)) : norm;
  if (decoded !== norm) {
    scanRawDtcOrSnpText(decoded, allowRamOnlyTainted);
  }
  if (decoded.includes('\\')) {
    const layers = collectDecodedEscapeLayers(decoded);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      if (layer !== decoded && layer !== norm) {
        scanRawDtcOrSnpText(layer, allowRamOnlyTainted);
      }
    }
  }
}

const MAX_WRAPPER_UNWRAP = 64;
const ALLELE_OBJ_TOKEN_RE =
  /^(?:[ACGTID]{1,2}|[acgt]{1,2}|[ACGTacgt][ \t]*[\/|][ \t]*[ACGTacgt]|[ID][ \t]*[\/|][ \t]*[ID]|--)$/;

function compactAlleleSep(token: string): string {
  return token.replace(/[ \t]*([\/|])[ \t]*/g, '$1');
}

/**
 * Single-pass JSON string literal unwrapper (`R51-01`):
 * - When `preserveCtrlLetters === false` (Lane A), performs pure standard RFC 8259 `JSON.parse`
 *   so legitimate leading `\n`/`\r`/`\t`/`\f`/`\b` whitespace (`"\ntrue"`, `"\tA"`, `"\t0.0120"`)
 *   is never corrupted into literal prefix letters.
 * - When `preserveCtrlLetters === true` (Lane B), neutralizes odd backslashes before `[trnbfv]`
 *   (unless followed by `\[trnbfv]`, so `"\t\true"` keeps `\t` as whitespace and neutralizes `\true`),
 *   then delegates all `\uXXXX` / surrogate pairs / `\u00a0` / `\u200b` / `\uff08` / `\u3000` /
 *   `\ufeff` / `\udb40\udc20` natively to `JSON.parse` with zero hardcoded allowlists.
 */
const TRAILING_WS_OR_CLOSE_RE =
  /^(?:[\s)\]}'"`]|\\(?:[trnbfv"'`]|u00(?:08|09|0a|0b|0c|0d|20|22|27|29|5d|60|7d)))*$/i;

type ScalarCtrlMode =
  | 'rfc'
  | 'preserve'
  | 'keep_last_1'
  | 'keep_last_2'
  | 'keep_trail_1'
  | 'keep_last_1_trail_1';
const SCALAR_CTRL_EXTRA_MODES: readonly ScalarCtrlMode[] = [
  'preserve',
  'keep_last_1',
  'keep_last_2',
  'keep_trail_1',
  'keep_last_1_trail_1',
];

/**
 * Generic zero-allowlist check (`R53-01`, `R54-01`): returns `true` when `rest` decodes (via
 * standard `JSON.parse`, Unicode/hex escape decoding, `safePercentDecode`, and
 * `normalizeForPrivacyScan`) to exclusively whitespace, C0/format characters, and closing
 * wrapper/quote tokens (`)`, `]`, `}`, `'`, `"`, `` ` ``).
 */
function isOnlyTrailingWsOrCloseJson(rest: string): boolean {
  if (rest.length === 0) return true;
  if (TRAILING_WS_OR_CLOSE_RE.test(rest)) return true;
  let decoded = rest;
  for (let pass = 0; pass < 3; pass++) {
    const prev = decoded;
    try {
      const p = JSON.parse(`"${decoded}"`);
      if (typeof p === 'string') decoded = p;
    } catch {
      // Keep current decoded text when not directly JSON-parsable
    }
    if (hasAnyBackslashChar(decoded)) {
      if (decoded.includes('\\\\u') || decoded.includes('\\\\x')) {
        decoded = unescapeOneBackslashLayer(decoded);
      }
      decoded = decodeUnicodeHexEscapesOnly(decoded);
    }
    if (hasAnyPercentChar(decoded)) {
      decoded = safePercentDecode(decoded);
    }
    if (decoded === prev) break;
  }
  const stripped = normalizeForPrivacyScan(decoded).replace(/[\x00-\x1f\x7f\s)\]}'"`]+/g, '');
  return stripped.length === 0;
}

function isDecodedWsOrOpenWrapperChar(str: string): boolean {
  if (str.length === 0) return false;
  const c = str.charCodeAt(0);
  if (
    c <= 0x1f ||
    c === 0x7f ||
    c === 40 ||
    c === 91 ||
    c === 123 ||
    c === 34 ||
    c === 39 ||
    c === 96 ||
    isUnicodeWs(str[0])
  ) {
    return true;
  }
  const norm = normalizeForPrivacyScan(str);
  if (norm.length === 0) return false;
  const nc = norm.charCodeAt(0);
  return (
    nc <= 0x1f ||
    nc === 0x7f ||
    nc === 40 ||
    nc === 91 ||
    nc === 123 ||
    nc === 34 ||
    nc === 39 ||
    nc === 96 ||
    isUnicodeWs(norm[0])
  );
}

/**
 * Extracts the first non-zero-width character/surrogate pair from `decoded`, or `''` if `decoded`
 * consists exclusively of zero-width/format characters (`R55-01`).
 */
function firstNonZeroWidthChar(decoded: string): string {
  const n = decoded.length;
  let i = 0;
  while (i < n) {
    const c = decoded.charCodeAt(i);
    const step =
      c >= 0xd800 &&
      c <= 0xdbff &&
      i + 1 < n &&
      decoded.charCodeAt(i + 1) >= 0xdc00 &&
      decoded.charCodeAt(i + 1) <= 0xdfff
        ? 2
        : 1;
    const ch = decoded.slice(i, i + step);
    if (normalizeForPrivacyScan(ch).length > 0) return ch;
    i += step;
  }
  return '';
}

/**
 * Advances past a contiguous run of single- or multi-encoded percent bytes (`%XX`, `%25XX`,
 * `%2525XX`, `\u0025XX`, `\x25XX`, `\u{25}XX`, `\uFF05XX`, `\uFE6AXX`) in strict monotonic `O(L)`
 * (`R56-04`), returning the exclusive end index (`=== pos` if no percent byte starts at `pos`).
 */
function readMultiEncodedPercentRun(s: string, pos: number): number {
  const n = s.length;
  let end = pos;
  while (end < n) {
    const c = s.charCodeAt(end);
    let afterPct = -1;
    if (c === 37 || c === 0xff05 || c === 0xfe6a) {
      afterPct = end + 1;
    } else if (isAnyBackslashCode(c)) {
      let j = end;
      while (j < n && isAnyBackslashCode(s.charCodeAt(j))) j += 1;
      if (((j - end) & 1) === 1 && j < n) {
        const ch = s[j];
        if (ch === 'u' || ch === 'U') {
          if (j + 5 <= n) {
            const hex4 = s.slice(j + 1, j + 5).toLowerCase();
            if (hex4 === '0025' || hex4 === 'ff05' || hex4 === 'fe6a') {
              afterPct = j + 5;
            }
          }
          if (afterPct < 0 && j + 3 < n && s[j + 1] === '{') {
            const closeB = s.indexOf('}', j + 2);
            if (closeB > j + 2 && closeB - j - 2 <= 10) {
              const innerHex = s.slice(j + 2, closeB).toLowerCase().replace(/^0+/, '');
              if (innerHex === '25' || innerHex === 'ff05' || innerHex === 'fe6a') {
                afterPct = closeB + 1;
              }
            }
          }
        } else if (
          (ch === 'x' || ch === 'X') &&
          j + 3 <= n &&
          s.slice(j + 1, j + 3) === '25'
        ) {
          afterPct = j + 3;
        }
      }
    }
    if (afterPct < 0) break;
    let p = afterPct;
    while (p + 4 <= n && s.charCodeAt(p) === 50 && s.charCodeAt(p + 1) === 53) {
      p += 2;
    }
    if (p + 2 <= n && /^[0-9a-fA-F]{2}$/.test(s.slice(p, p + 2))) {
      end = p + 2;
      continue;
    }
    break;
  }
  return end;
}

function decodeMultiEncodedPercentChunk(chunk: string): string {
  let cur = hasAnyBackslashChar(chunk) ? decodeUnicodeHexEscapesOnly(chunk) : chunk;
  cur = normalizePercentEscapesOnly(cur);
  return safePercentDecode(cur);
}

/**
 * Monotonic `O(L)` skipper for encoded or literal zero-width/format sequences (`\u200b`,
 * `\uXXXX` + surrogates, `\u{...}`, `\xXX`, and complete contiguous single- or multi-encoded
 * `%XX` / `%25XX` / `\u0025XX` UTF-8 runs like `%25E2%2580%258B` or `\u0025E2\u002580\u00258B`)
 * (`R55-01`, `R56-04`).
 */
function skipEncodedZeroWidthTokens(s: string, startPos: number): number {
  const n = s.length;
  let pos = startPos;
  while (pos < n) {
    const nextLit = skipZeroWidth(s, pos);
    if (nextLit > pos) {
      pos = nextLit;
      continue;
    }
    const pctEnd = readMultiEncodedPercentRun(s, pos);
    if (pctEnd > pos) {
      const decoded = decodeMultiEncodedPercentChunk(s.slice(pos, pctEnd));
      if (normalizeForPrivacyScan(decoded).length === 0) {
        pos = pctEnd;
        continue;
      }
      break;
    }
    const c = s.charCodeAt(pos);
    // Backslash-encoded zero-width/format escape (`\u200b`, `\udb40\udc20`, `\u{200b}`, `\xAD`).
    if (isAnyBackslashCode(c)) {
      let j = pos;
      while (j < n && isAnyBackslashCode(s.charCodeAt(j))) j += 1;
      if (((j - pos) & 1) !== 1 || j >= n) break;
      const escCh = s[j];
      if (
        (escCh === 'u' || escCh === 'U') &&
        j + 5 <= n &&
        /^[0-9a-fA-F]{4}$/.test(s.slice(j + 1, j + 5))
      ) {
        const hi = parseInt(s.slice(j + 1, j + 5), 16);
        let endEsc = j + 5;
        let cpStr = String.fromCharCode(hi);
        if (
          hi >= 0xd800 &&
          hi <= 0xdbff &&
          endEsc + 6 <= n &&
          isAnyBackslashCode(s.charCodeAt(endEsc)) &&
          (s[endEsc + 1] === 'u' || s[endEsc + 1] === 'U') &&
          /^[0-9a-fA-F]{4}$/.test(s.slice(endEsc + 2, endEsc + 6))
        ) {
          const lo = parseInt(s.slice(endEsc + 2, endEsc + 6), 16);
          if (lo >= 0xdc00 && lo <= 0xdfff) {
            cpStr = String.fromCharCode(hi, lo);
            endEsc += 6;
          }
        }
        if (normalizeForPrivacyScan(cpStr).length === 0) {
          pos = endEsc;
          continue;
        }
        break;
      }
      if ((escCh === 'u' || escCh === 'U') && j + 3 < n && s[j + 1] === '{') {
        const closeBrace = s.indexOf('}', j + 2);
        if (closeBrace > j + 2 && closeBrace - j - 2 <= 6) {
          const hex = s.slice(j + 2, closeBrace);
          if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
            const cp = parseInt(hex, 16);
            if (cp <= 0x10ffff && normalizeForPrivacyScan(String.fromCodePoint(cp)).length === 0) {
              pos = closeBrace + 1;
              continue;
            }
          }
        }
        break;
      }
      if (
        (escCh === 'x' || escCh === 'X') &&
        j + 3 <= n &&
        /^[0-9a-fA-F]{2}$/.test(s.slice(j + 1, j + 3))
      ) {
        const cpStr = String.fromCharCode(parseInt(s.slice(j + 1, j + 3), 16));
        if (normalizeForPrivacyScan(cpStr).length === 0) {
          pos = j + 3;
          continue;
        }
        break;
      }
      break;
    }
    break;
  }
  return pos;
}

/**
 * Decodes the single next non-zero-width token of `rest` in strict monotonic `O(L)` (`R54-01`,
 * `R55-01`, `R56-04`) with zero arbitrary step/byte caps, returning `true` ONLY when that token
 * decodes to whitespace/C0 or an opening wrapper/quote (`(`, `[`, `{`, `'`, `"`, `` ` ``). Never
 * returns `true` for `\[trnbfv]`, literal `\letter` (`\r`, `\s`, `\a`), or escapes decoding to
 * word-body alphanumerics (`\u0072`, `%72`, `\u0061`, `%61`, `\u0073`, `%73`).
 */
function startsWithWsOrWrapperToken(rest: string): boolean {
  const n = rest.length;
  let pos = skipEncodedZeroWidthTokens(rest, 0);
  while (pos < n) {
    // Case 1: complete contiguous single- or multi-encoded `%XX` / `%25XX` / `\u0025XX` run.
    const pctEnd = readMultiEncodedPercentRun(rest, pos);
    if (pctEnd > pos) {
      const decoded = decodeMultiEncodedPercentChunk(rest.slice(pos, pctEnd));
      const firstMeaningful = firstNonZeroWidthChar(decoded);
      if (firstMeaningful.length === 0) {
        pos = skipEncodedZeroWidthTokens(rest, pctEnd);
        continue;
      }
      return isDecodedWsOrOpenWrapperChar(firstMeaningful);
    }
    const c = rest.charCodeAt(pos);
    // Case 2: backslash-escaped token (`\u0020`, `\u00a0`, `\x20`, `\u{20}`, `\"`, `\(` vs `\u0072`, `\r`, `\s`).
    if (isAnyBackslashCode(c)) {
      let j = pos;
      while (j < n && isAnyBackslashCode(rest.charCodeAt(j))) j += 1;
      if (j >= n) return false;
      const escCh = rest[j];
      if (
        (escCh === 'u' || escCh === 'U') &&
        j + 5 <= n &&
        /^[0-9a-fA-F]{4}$/.test(rest.slice(j + 1, j + 5))
      ) {
        const hi = parseInt(rest.slice(j + 1, j + 5), 16);
        let endEsc = j + 5;
        let cpStr = String.fromCharCode(hi);
        if (
          hi >= 0xd800 &&
          hi <= 0xdbff &&
          endEsc + 6 <= n &&
          isAnyBackslashCode(rest.charCodeAt(endEsc)) &&
          (rest[endEsc + 1] === 'u' || rest[endEsc + 1] === 'U') &&
          /^[0-9a-fA-F]{4}$/.test(rest.slice(endEsc + 2, endEsc + 6))
        ) {
          const lo = parseInt(rest.slice(endEsc + 2, endEsc + 6), 16);
          if (lo >= 0xdc00 && lo <= 0xdfff) {
            cpStr = String.fromCharCode(hi, lo);
            endEsc += 6;
          }
        }
        if (normalizeForPrivacyScan(cpStr).length === 0) {
          pos = skipEncodedZeroWidthTokens(rest, endEsc);
          continue;
        }
        return isDecodedWsOrOpenWrapperChar(cpStr);
      }
      if ((escCh === 'u' || escCh === 'U') && j + 3 < n && rest[j + 1] === '{') {
        const closeBrace = rest.indexOf('}', j + 2);
        if (closeBrace > j + 2 && closeBrace - j - 2 <= 6) {
          const hex = rest.slice(j + 2, closeBrace);
          if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
            const cp = parseInt(hex, 16);
            if (cp <= 0x10ffff) {
              const cpStr = String.fromCodePoint(cp);
              if (normalizeForPrivacyScan(cpStr).length === 0) {
                pos = skipEncodedZeroWidthTokens(rest, closeBrace + 1);
                continue;
              }
              return isDecodedWsOrOpenWrapperChar(cpStr);
            }
          }
        }
        return false;
      }
      if (
        (escCh === 'x' || escCh === 'X') &&
        j + 3 <= n &&
        /^[0-9a-fA-F]{2}$/.test(rest.slice(j + 1, j + 3))
      ) {
        const cpStr = String.fromCharCode(parseInt(rest.slice(j + 1, j + 3), 16));
        if (normalizeForPrivacyScan(cpStr).length === 0) {
          pos = skipEncodedZeroWidthTokens(rest, j + 3);
          continue;
        }
        return isDecodedWsOrOpenWrapperChar(cpStr);
      }
      if (
        escCh === '"' ||
        escCh === "'" ||
        escCh === '`' ||
        escCh === '(' ||
        escCh === '[' ||
        escCh === '{'
      ) {
        return true;
      }
      return false;
    }
    // Case 3: ordinary character (handling surrogate pairs and skipping zero-width/format chars).
    const step =
      c >= 0xd800 &&
      c <= 0xdbff &&
      pos + 1 < n &&
      rest.charCodeAt(pos + 1) >= 0xdc00 &&
      rest.charCodeAt(pos + 1) <= 0xdfff
        ? 2
        : 1;
    const chStr = rest.slice(pos, pos + step);
    if (normalizeForPrivacyScan(chStr).length === 0) {
      pos = skipEncodedZeroWidthTokens(rest, pos + step);
      continue;
    }
    return isDecodedWsOrOpenWrapperChar(chStr);
  }
  return false;
}

/**
 * Counts consecutive leading odd-backslash `\[trnbfv]` escapes starting at `startIdx` (skipping
 * literal, `\uXXXX`, `\u{...}`, `\xXX`, and `%XX` zero-width/format tokens in `O(L)` without
 * arbitrary caps, and trimming trailing non-`\t` whitespace escapes when the chain reaches pure
 * trailing ws) (`R54-01`, `R55-01`).
 */
function countLeadingCtrlChain(s: string, startIdx: number): number {
  const n = s.length;
  let pos = startIdx;
  const letters: string[] = [];
  while (pos < n) {
    pos = skipEncodedZeroWidthTokens(s, pos);
    if (pos >= n || !isAnyBackslashCode(s.charCodeAt(pos))) break;
    let j = pos;
    while (j < n && isAnyBackslashCode(s.charCodeAt(j))) j += 1;
    if (((j - pos) & 1) !== 1 || j >= n) break;
    const chPos = skipZeroWidth(s, j);
    if (chPos >= n) break;
    const tok = readNfkcToken(s, chPos);
    if (
      tok.norm === 't' ||
      tok.norm === 'r' ||
      tok.norm === 'n' ||
      tok.norm === 'b' ||
      tok.norm === 'f' ||
      tok.norm === 'v'
    ) {
      letters.push(tok.norm);
      pos = chPos + tok.step;
      continue;
    }
    break;
  }
  if (letters.length >= 2 && isOnlyTrailingWsOrCloseJson(s.slice(pos))) {
    while (letters.length > 1 && letters[letters.length - 1] !== 't') {
      letters.pop();
    }
  }
  return letters.length;
}

function unwrapScalarJsonStringOnce(
  jsonStrLit: string,
  ctrlMode: ScalarCtrlMode,
  meta?: { hadLeadingCtrlChain: boolean; hadTrailingCtrl: boolean },
): string {
  if (jsonStrLit.length < 2 || !jsonStrLit.startsWith('"') || !jsonStrLit.endsWith('"')) {
    return jsonStrLit;
  }
  let inner = jsonStrLit.slice(1, -1);
  if (ctrlMode !== 'rfc' && inner.includes('\\')) {
    const n = inner.length;
    let out = '';
    let lastEmit = 0;
    let sawContent = false;
    let keptTrailingCtrl = false;
    const keepTrailFirst = ctrlMode === 'keep_trail_1' || ctrlMode === 'keep_last_1_trail_1';
    const keepLead1 = ctrlMode === 'keep_last_1' || ctrlMode === 'keep_last_1_trail_1';
    let i = 0;
    while (i < n) {
      if (!sawContent) {
        const skipped = skipEncodedZeroWidthTokens(inner, i);
        if (skipped > i) {
          i = skipped;
          continue;
        }
      }
      const nextBs = inner.indexOf('\\', i);
      if (nextBs < 0) break;
      if (!sawContent && nextBs > i) {
        let seg = inner.slice(i, nextBs);
        if (hasAnyPercentChar(seg)) seg = safePercentDecode(seg);
        if (/[A-Za-z0-9]/.test(normalizeForPrivacyScan(seg))) {
          sawContent = true;
        }
      }
      let j = nextBs;
      while (j < n && inner.charCodeAt(j) === 92) j += 1;
      const count = j - nextBs;
      if ((count & 1) === 1 && j < n) {
        const ch = inner[j];
        if (ch === 'u' && j + 5 <= n && /^[0-9a-fA-F]{4}$/.test(inner.slice(j + 1, j + 5))) {
          // Consume complete `\uXXXX` (and surrogate pair `\uD800..\uDBFF\uDC00..\uDFFF`) so hex
          // digits in `\u0020`, `\u00a0`, `\u200b`, `\u0028` never poison `sawContent` (`R53-01`).
          const hi = parseInt(inner.slice(j + 1, j + 5), 16);
          let endEsc = j + 5;
          let cpStr = String.fromCharCode(hi);
          if (
            hi >= 0xd800 &&
            hi <= 0xdbff &&
            endEsc + 6 <= n &&
            inner.charCodeAt(endEsc) === 92 &&
            inner.charCodeAt(endEsc + 1) === 117 &&
            /^[0-9a-fA-F]{4}$/.test(inner.slice(endEsc + 2, endEsc + 6))
          ) {
            const lo = parseInt(inner.slice(endEsc + 2, endEsc + 6), 16);
            if (lo >= 0xdc00 && lo <= 0xdfff) {
              cpStr = String.fromCharCode(hi, lo);
              endEsc += 6;
            }
          }
          if (!sawContent && /[A-Za-z0-9]/.test(normalizeForPrivacyScan(cpStr))) {
            sawContent = true;
          }
          i = endEsc;
          continue;
        }
        if (ch === 't' || ch === 'r' || ch === 'n' || ch === 'b' || ch === 'f' || ch === 'v') {
          const rest = inner.slice(j + 1);
          const chainLen = !sawContent ? countLeadingCtrlChain(inner, nextBs) : 0;
          if (chainLen >= 2 && meta) meta.hadLeadingCtrlChain = true;
          const hasTrailingAlleleT = !sawContent && /\\t/.test(rest);
          const restOnlyTrailing = !hasTrailingAlleleT && isOnlyTrailingWsOrCloseJson(rest);
          const isTrailingDoubleT =
            ctrlMode === 'keep_last_1_trail_1' &&
            ch === 't' &&
            chainLen === 2 &&
            isOnlyTrailingWsOrCloseJson(rest);
          const stripByChainMode =
            !sawContent &&
            !restOnlyTrailing &&
            !isTrailingDoubleT &&
            ((keepLead1 && chainLen >= 2) || (ctrlMode === 'keep_last_2' && chainLen >= 3));
          const isLeadingWs =
            !sawContent &&
            !restOnlyTrailing &&
            (stripByChainMode || startsWithWsOrWrapperToken(rest));
          let isTrailingWs = sawContent && restOnlyTrailing;
          if (isTrailingWs) {
            if (meta) meta.hadTrailingCtrl = true;
            if (keepTrailFirst && !keptTrailingCtrl) {
              keptTrailingCtrl = true;
              isTrailingWs = false;
            }
          }
          if (!isLeadingWs && !isTrailingWs) {
            // Drop one control-folding backslash (`\t` -> `t`, `\\\t` -> `\\t`) before JSON.parse.
            out += inner.slice(lastEmit, nextBs) + (count > 1 ? '\\'.repeat(count - 1) : '') + ch;
            lastEmit = j + 1;
            sawContent = true;
            i = lastEmit;
            continue;
          }
          i = j + 1;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === '`' || ch === '/') {
          i = j + 1;
          continue;
        }
        if (isIdentityEscapePayloadChar(ch)) {
          const isValidHexEsc =
            ((ch === 'u' || ch === 'U') &&
              ((j + 5 <= n && /^[0-9a-fA-F]{4}$/.test(inner.slice(j + 1, j + 5))) ||
                (j + 3 < n && inner[j + 1] === '{'))) ||
            ((ch === 'x' || ch === 'X') &&
              j + 3 <= n &&
              /^[0-9a-fA-F]{2}$/.test(inner.slice(j + 1, j + 3)));
          if (!isValidHexEsc) {
            out += inner.slice(lastEmit, nextBs) + (count > 1 ? '\\'.repeat(count - 1) : '') + ch;
            lastEmit = j + 1;
            sawContent = true;
            i = lastEmit;
            continue;
          }
        }
      }
      i = j;
    }
    if (lastEmit > 0) inner = out + inner.slice(lastEmit);
  }
  try {
    const parsed = JSON.parse(`"${inner}"`);
    if (typeof parsed === 'string') return parsed;
  } catch {
    // Fall through to raw inner slice
  }
  return inner;
}

const SCALAR_VARIANTS_MEMO = new Map<string, readonly string[]>();
const MAX_SCALAR_VARIANTS_MEMO_ENTRIES = 128;
const MAX_SCALAR_VARIANTS_MEMO_KEY_LEN = 4_096;

function unwrapScalarCellWithMeta(
  raw: string,
  ctrlMode: ScalarCtrlMode,
): {
  readonly value: string;
  readonly hadJsonStringWithBs: boolean;
  readonly hadUnquotedLeadCtrl: boolean;
  readonly hadLeadingCtrlChain: boolean;
  readonly hadTrailingCtrl: boolean;
} {
  let cur = raw;
  let hadJsonStringWithBs = false;
  let hadUnquotedLeadCtrl = false;
  const chainMeta = { hadLeadingCtrlChain: false, hadTrailingCtrl: false };
  const keepTrailFirst = ctrlMode === 'keep_trail_1' || ctrlMode === 'keep_last_1_trail_1';
  const keepLead1 = ctrlMode === 'keep_last_1' || ctrlMode === 'keep_last_1_trail_1';
  for (let pass = 0; pass < MAX_WRAPPER_UNWRAP; pass++) {
    const prev = cur;
    cur = normalizeForPrivacyScan(cur)
      .replace(/^[\x00-\x1f\x7f]+|[\x00-\x1f\x7f]+$/g, '')
      .trim();
    const hasBsOrPct = hasAnyBackslashChar(cur) || hasAnyPercentChar(cur);
    if (cur.includes('\\v') || /%(?:25){0,5}5c/i.test(cur)) hadJsonStringWithBs = true;
    // Check `extractJsonCandidate` FIRST, before quote peeling or percent-decoding, so valid
    // RFC 8259 JSON, wrapped JSON, and single-pass percent-encoded JSON containing `%22`/`%0A`
    // resolve intact without greedy multi-pass `%22` corruption (`R48-01`). In non-`'rfc'` modes,
    // peel outer non-container wrappers around `\`/`%` BEFORE `extractJsonCandidate` so
    // `normalizeJsEscapesToJsonSafe` cannot rewrite `\v`/`%5c%76` -> `\u000b` prematurely (`R56-04`, `R57-05`).
    const skipJsonCandForWrappedEsc =
      ctrlMode !== 'rfc' &&
      hasBsOrPct &&
      !(cur.startsWith('{') && cur.endsWith('}')) &&
      !(cur.startsWith('[') && cur.endsWith(']')) &&
      !(cur.startsWith('"') && cur.endsWith('"'));
    const jsonCand = skipJsonCandForWrappedEsc ? null : extractJsonCandidate(cur);
    if (jsonCand !== null) {
      if (
        (jsonCand.startsWith('{') && jsonCand.endsWith('}')) ||
        (jsonCand.startsWith('[') && jsonCand.endsWith(']'))
      ) {
        return {
          value: jsonCand,
          hadJsonStringWithBs,
          hadUnquotedLeadCtrl,
          hadLeadingCtrlChain: chainMeta.hadLeadingCtrlChain,
          hadTrailingCtrl: chainMeta.hadTrailingCtrl,
        };
      }
      if (jsonCand.startsWith('"') && jsonCand.endsWith('"')) {
        if (jsonCand.includes('\\')) hadJsonStringWithBs = true;
        const litForUnwrap =
          ctrlMode !== 'rfc' && cur.startsWith('"') && cur.endsWith('"') && cur.includes('\\v')
            ? cur
            : jsonCand;
        const unwrapped = unwrapScalarJsonStringOnce(litForUnwrap, ctrlMode, chainMeta);
        if (unwrapped !== cur) {
          cur = unwrapped.trim();
          continue;
        }
      }
    }
    const esc = matchOuterEscapedQuotes(cur);
    if (esc !== null) {
      const rawInner = cur.slice(esc.leadLen, cur.length - esc.trailLen);
      cur =
        esc.quote === '"'
          ? `"${rawInner}"`
          : unescapeJsQuoteInString(rawInner, esc.quote).trim();
      continue;
    }
    if (cur.length >= 2 && cur.startsWith("'") && cur.endsWith("'")) {
      cur = unescapeJsQuoteInString(cur.slice(1, -1), "'").trim();
      continue;
    }
    if (cur.length >= 2 && cur.startsWith('`') && cur.endsWith('`')) {
      cur = unescapeJsQuoteInString(cur.slice(1, -1), '`').trim();
      continue;
    }
    if (cur.length >= 2 && cur.startsWith('"') && cur.endsWith('"')) {
      if (cur.includes('\\')) hadJsonStringWithBs = true;
      const unwrapped = unwrapScalarJsonStringOnce(cur, ctrlMode, chainMeta);
      if (unwrapped !== cur) {
        cur = unwrapped.trim();
        continue;
      }
      cur = cur.slice(1, -1).trim();
      continue;
    }
    cur = trimOuterQuoteRuns(cur);
    // Peel genuinely balanced outer non-JSON `(...)`, `[...]` (single-token), and `{...}` (non-key-value)
    // runs in O(L) BEFORE backslash control-char decoding so `(\\\u0074rue)`, `(\true)`,
    // `(\rs4988235)`, `(ramOnlyTainted)`, and `[\\\u0074]` never fold `\t`/`\r` into trimmed whitespace (`R48-03`).
    const pRun = countBalancedOuterWrapperRun(cur, 40, 41);
    if (pRun > 0) {
      cur = cur.slice(pRun, cur.length - pRun).trim();
      continue;
    }
    if (!cur.includes(',')) {
      const bRun = countBalancedOuterWrapperRun(cur, 91, 93);
      if (bRun > 0) {
        cur = cur.slice(bRun, cur.length - bRun).trim();
        continue;
      }
    }
    if (!cur.includes(':') && !cur.includes(',')) {
      const cRun = countBalancedOuterWrapperRun(cur, 123, 125);
      if (cRun > 0) {
        cur = cur.slice(cRun, cur.length - cRun).trim();
        continue;
      }
    }
    // Run single-step percent-decoding BEFORE backslash control-escape decoding (`R49-03`) so
    // percent-wrapped tokens like `%28\\\u0074rue%29`, `%5B\\\u0074%5D`, or `%28\\\u0072amOnlyTainted%29`
    // decode their outer wrappers cleanly without folding `\t`/`\r` into trimmed whitespace
    // (valid JSON containing `%22` was already returned intact at Step 1 `extractJsonCandidate`).
    if (hasAnyPercentChar(cur)) {
      const pctOnce = normalizeForPrivacyScan(
        percentDecodeOnce(normalizePercentEscapesOnly(cur)),
      ).trim();
      if (pctOnce !== cur) {
        cur = pctOnce;
        continue;
      }
    }
    // Decode pure Unicode/hex escapes (`\\\u0074` -> `\t`, `\\\u00750072` -> `\u0072`) BEFORE
    // odd leading-backslash stripping and `decodeJsonEscapeSinglePass` so control letters stay intact.
    if (hasAnyBackslashChar(cur)) {
      const hexDec = normalizeForPrivacyScan(decodeUnicodeHexEscapesOnly(cur)).trim();
      if (hexDec !== cur) {
        cur = hexDec;
        continue;
      }
    }
    if (cur.length >= 2 && isAnyBackslashCode(cur.charCodeAt(0))) {
      // Handle leading odd backslash runs cleanly (`R52-01`, `R54-01`, `R55-01`):
      // uses generic `startsWithWsOrWrapperToken(rest)` and `isOnlyTrailingWsOrCloseJson(rest)`
      // plus `ScalarCtrlMode` chain resolution so `\\t\\rue`, `\\r\\s4988235`, `\\r\\amOnlyTainted`,
      // `\\t\\\\u0020`, `\\n\\true`, and `\\n\\t\\r\\u0061itCalls` all unwrap accurately.
      let leadBs = 0;
      while (leadBs < cur.length && isAnyBackslashCode(cur.charCodeAt(leadBs))) leadBs += 1;
      if ((leadBs & 1) === 1 && leadBs < cur.length) {
        const nextPos = skipZeroWidth(cur, leadBs);
        const nextTok = readNfkcToken(cur, nextPos);
        if (nextTok.norm !== 'u' && nextTok.norm !== 'x' && !isQuoteChar(nextTok.norm)) {
          const afterTokPos = nextPos + nextTok.step;
          const rest = cur.slice(afterTokPos);
          const isCtrlLetter = /^[trnbfv]$/.test(nextTok.norm);
          if (isCtrlLetter) hadUnquotedLeadCtrl = true;
          const chainLen = isCtrlLetter ? countLeadingCtrlChain(cur, 0) : 0;
          if (chainLen >= 2) chainMeta.hadLeadingCtrlChain = true;
          const hasTrailingAlleleT = isCtrlLetter && /\\t/.test(rest);
          const restOnlyTrailing = !hasTrailingAlleleT && isOnlyTrailingWsOrCloseJson(rest);
          const isTrailingDoubleT =
            ctrlMode === 'keep_last_1_trail_1' &&
            nextTok.norm === 't' &&
            chainLen === 2 &&
            isOnlyTrailingWsOrCloseJson(rest);
          const stripByMode =
            !isTrailingDoubleT &&
            ((ctrlMode === 'rfc' && rest.length > 0 && isAnyBackslashCode(rest.charCodeAt(0))) ||
              (keepLead1 && chainLen >= 2) ||
              (ctrlMode === 'keep_last_2' && chainLen >= 3));
          const isLeadingCtrlWs =
            isCtrlLetter &&
            rest.length > 0 &&
            !restOnlyTrailing &&
            (stripByMode || startsWithWsOrWrapperToken(rest));
          if (isLeadingCtrlWs) {
            cur = (
              leadBs === 1
                ? rest
                : '\\'.repeat((leadBs - 1) >>> 1) + rest
            ).trim();
            continue;
          }
          cur = (
            leadBs === 1
              ? cur.slice(1)
              : '\\'.repeat((leadBs - 1) >>> 1) + cur.slice(leadBs)
          ).trim();
          continue;
        }
      }
    }
    if (cur.includes('\\')) {
      if (/\\[A-Za-z0-9._+-]/.test(cur)) hadUnquotedLeadCtrl = true;
      let srcForDecode = cur;
      if (ctrlMode !== 'rfc') {
        const cn = cur.length;
        let out = '';
        let lastEmit = 0;
        let keptTrailingCtrl = false;
        let ci = 0;
        while (ci < cn) {
          const bs = cur.indexOf('\\', ci);
          if (bs < 0) break;
          let bj = bs;
          while (bj < cn && cur.charCodeAt(bj) === 92) bj += 1;
          const cnt = bj - bs;
          if ((cnt & 1) === 1 && bj < cn) {
            const ch = cur[bj];
            const isValidHexEsc =
              ((ch === 'u' || ch === 'U') &&
                ((bj + 5 <= cn && /^[0-9a-fA-F]{4}$/.test(cur.slice(bj + 1, bj + 5))) ||
                  (bj + 3 < cn && cur[bj + 1] === '{'))) ||
              ((ch === 'x' || ch === 'X') &&
                bj + 3 <= cn &&
                /^[0-9a-fA-F]{2}$/.test(cur.slice(bj + 1, bj + 3)));
            if (!isValidHexEsc && isIdentityEscapePayloadChar(ch)) {
              const isCtrl =
                ch === 't' || ch === 'r' || ch === 'n' || ch === 'b' || ch === 'f' || ch === 'v';
              const rest = cur.slice(bj + 1);
              let isTrailingCtrl = isCtrl && isOnlyTrailingWsOrCloseJson(rest);
              if (isTrailingCtrl) {
                chainMeta.hadTrailingCtrl = true;
                if (keepTrailFirst && !keptTrailingCtrl) {
                  keptTrailingCtrl = true;
                  isTrailingCtrl = false;
                }
              }
              if (!isTrailingCtrl) {
                out += cur.slice(lastEmit, bs) + (cnt > 1 ? '\\'.repeat(cnt - 1) : '') + ch;
                lastEmit = bj + 1;
                ci = lastEmit;
                continue;
              }
            }
          }
          ci = bj;
        }
        if (lastEmit > 0) srcForDecode = out + cur.slice(lastEmit);
      }
      let dec = normalizeForPrivacyScan(decodeJsonEscapeSinglePass(srcForDecode, false)).trim();
      if (
        dec.length >= 2 &&
        dec.charCodeAt(0) === 92 &&
        dec.charCodeAt(1) !== 92 &&
        dec.charCodeAt(1) !== 117 &&
        dec.charCodeAt(1) !== 120
      ) {
        dec = dec.slice(1).trim();
      } else if (
        dec === cur &&
        dec.length >= 2 &&
        dec.charCodeAt(0) === 92 &&
        dec.charCodeAt(1) !== 92
      ) {
        // Unresolved leading `\u`/`\x` (e.g. `\u0`, `\x0`, `\userGenotype`) is a literal backslash prefix.
        dec = dec.slice(1).trim();
      }
      if (dec !== cur) {
        cur = dec;
        continue;
      }
    }
    if (cur === prev) {
      return {
        value: cur,
        hadJsonStringWithBs,
        hadUnquotedLeadCtrl,
        hadLeadingCtrlChain: chainMeta.hadLeadingCtrlChain,
        hadTrailingCtrl: chainMeta.hadTrailingCtrl,
      };
    }
  }
  throw new RangeError(
    'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested scalar wrapper depth exceeded.',
  );
}

function unwrapScalarCellVariants(raw: string): readonly string[] {
  if (raw.length <= MAX_SCALAR_VARIANTS_MEMO_KEY_LEN) {
    const cached = SCALAR_VARIANTS_MEMO.get(raw);
    if (cached !== undefined) return cached;
  }
  const stdMeta = unwrapScalarCellWithMeta(raw, 'rfc');
  let res: readonly string[];
  if (!stdMeta.hadJsonStringWithBs && !stdMeta.hadUnquotedLeadCtrl) {
    res = [stdMeta.value];
  } else {
    const out = [stdMeta.value];
    const presMeta = unwrapScalarCellWithMeta(raw, 'preserve');
    if (!out.includes(presMeta.value)) out.push(presMeta.value);
    const hasLeadChain = stdMeta.hadLeadingCtrlChain || presMeta.hadLeadingCtrlChain;
    const hasTrailCtrl = stdMeta.hadTrailingCtrl || presMeta.hadTrailingCtrl;
    if (hasLeadChain) {
      const k1 = unwrapScalarCellWithMeta(raw, 'keep_last_1').value;
      if (!out.includes(k1)) out.push(k1);
      const k2 = unwrapScalarCellWithMeta(raw, 'keep_last_2').value;
      if (!out.includes(k2)) out.push(k2);
    }
    if (hasTrailCtrl) {
      const kt1 = unwrapScalarCellWithMeta(raw, 'keep_trail_1').value;
      if (!out.includes(kt1)) out.push(kt1);
      if (hasLeadChain) {
        const k1t1 = unwrapScalarCellWithMeta(raw, 'keep_last_1_trail_1').value;
        if (!out.includes(k1t1)) out.push(k1t1);
      }
    }
    res = out;
  }
  if (raw.length <= MAX_SCALAR_VARIANTS_MEMO_KEY_LEN) {
    if (SCALAR_VARIANTS_MEMO.size >= MAX_SCALAR_VARIANTS_MEMO_ENTRIES) {
      const oldest = SCALAR_VARIANTS_MEMO.keys().next().value;
      if (oldest !== undefined) SCALAR_VARIANTS_MEMO.delete(oldest);
    }
    SCALAR_VARIANTS_MEMO.set(raw, res);
  }
  return res;
}

const SCALAR_MODE_MEMO = new Map<string, string>();
const MAX_SCALAR_MODE_MEMO_ENTRIES = 256;

function unwrapScalarCell(raw: string, ctrlMode: ScalarCtrlMode = 'rfc'): string {
  if (ctrlMode === 'rfc') return unwrapScalarCellVariants(raw)[0];
  if (!hasAnyBackslashChar(raw) && !hasAnyPercentChar(raw)) {
    return unwrapScalarCellVariants(raw)[0];
  }
  if (raw.length <= MAX_SCALAR_VARIANTS_MEMO_KEY_LEN) {
    const key = `${ctrlMode}\u0000${raw}`;
    const cached = SCALAR_MODE_MEMO.get(key);
    if (cached !== undefined) return cached;
    const val = unwrapScalarCellWithMeta(raw, ctrlMode).value;
    if (SCALAR_MODE_MEMO.size >= MAX_SCALAR_MODE_MEMO_ENTRIES) {
      const oldest = SCALAR_MODE_MEMO.keys().next().value;
      if (oldest !== undefined) SCALAR_MODE_MEMO.delete(oldest);
    }
    SCALAR_MODE_MEMO.set(key, val);
    return val;
  }
  return unwrapScalarCellWithMeta(raw, ctrlMode).value;
}

function normalizeKeysForLeakCheck(rawKey: string): readonly string[] {
  const vars = unwrapScalarCellVariants(rawKey);
  if (vars.length === 1) return [vars[0].toLowerCase()];
  const out: string[] = [];
  for (let i = 0; i < vars.length; i++) {
    const low = vars[i].toLowerCase();
    if (!out.includes(low)) out.push(low);
  }
  return out;
}

function isWrappedBooleanTrueWithMode(val: unknown, ctrlMode: ScalarCtrlMode): boolean {
  let cur: unknown = val;
  for (let step = 0; step < MAX_WRAPPER_UNWRAP; step++) {
    if (cur === true) return true;
    if (cur === false || cur === null || cur === undefined || typeof cur === 'number') return false;
    if (Array.isArray(cur)) {
      if (cur.length === 1) {
        cur = cur[0];
        continue;
      }
      return false;
    }
    if (typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      const keys = Object.keys(rec);
      if (keys.length === 1) {
        cur = rec[keys[0]];
        continue;
      }
      return false;
    }
    if (typeof cur !== 'string') return false;
    const trimmed = unwrapScalarCell(cur, ctrlMode);
    if (trimmed.toLowerCase() === 'true') return true;
    if (trimmed.length >= 3 && trimmed.startsWith('(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    if (
      trimmed.length >= 3 &&
      ((trimmed.startsWith('[') && trimmed.endsWith(']')) ||
        (trimmed.startsWith('{') && trimmed.endsWith('}')))
    ) {
      const parsed = tryParseJsonContainer(trimmed);
      if (parsed !== undefined) {
        cur = parsed;
        continue;
      }
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length > 0 && inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    return false;
  }
  throw new RangeError(
    'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested wrapper depth exceeded on ramOnlyTainted.',
  );
}

function isWrappedBooleanTrue(val: unknown): boolean {
  if (isWrappedBooleanTrueWithMode(val, 'rfc')) return true;
  if (typeof val === 'boolean' || typeof val === 'number' || val === null || val === undefined) return false;
  if (typeof val === 'string' && !hasAnyBackslashChar(val) && !hasAnyPercentChar(val)) return false;
  for (let i = 0; i < SCALAR_CTRL_EXTRA_MODES.length; i++) {
    if (isWrappedBooleanTrueWithMode(val, SCALAR_CTRL_EXTRA_MODES[i])) return true;
  }
  return false;
}

function unwrapSingleAlleleElementWithMode(val: unknown, ctrlMode: ScalarCtrlMode): string | null {
  let cur: unknown = val;
  for (let step = 0; step < MAX_WRAPPER_UNWRAP; step++) {
    if (Array.isArray(cur)) {
      if (cur.length === 1) {
        cur = cur[0];
        continue;
      }
      return null;
    }
    if (cur !== null && typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      const keys = Object.keys(rec);
      if (keys.length === 1) {
        cur = rec[keys[0]];
        continue;
      }
      return null;
    }
    if (typeof cur !== 'string') return null;
    const trimmed = unwrapScalarCell(cur, ctrlMode);
    if (trimmed.length >= 3 && trimmed.startsWith('(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    if (trimmed.length >= 3 && trimmed.startsWith('[') && trimmed.endsWith(']')) {
      const parsed = tryParseJsonContainer(trimmed);
      if (Array.isArray(parsed) && parsed.length === 1) {
        cur = parsed[0];
        continue;
      }
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length > 0 && !inner.includes(',') && inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    if (trimmed.length >= 3 && trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const parsed = tryParseJsonContainer(trimmed);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const keys = Object.keys(parsed as Record<string, unknown>);
        if (keys.length === 1) {
          cur = (parsed as Record<string, unknown>)[keys[0]];
          continue;
        }
      }
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length > 0 && !inner.includes(',') && !inner.includes(':') && inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    return trimmed;
  }
  throw new RangeError(
    'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested wrapper depth exceeded during allele extraction.',
  );
}

function unwrapSingleAlleleElement(val: unknown): string | null {
  const std = unwrapSingleAlleleElementWithMode(val, 'rfc');
  if (std !== null && std.length >= 2 && ALLELE_OBJ_TOKEN_RE.test(std)) return std;
  if (typeof val === 'string' && !hasAnyBackslashChar(val) && !hasAnyPercentChar(val)) return std;
  let fallback = std !== null && ALLELE_OBJ_TOKEN_RE.test(std) ? std : null;
  for (let i = 0; i < SCALAR_CTRL_EXTRA_MODES.length; i++) {
    const alt = unwrapSingleAlleleElementWithMode(val, SCALAR_CTRL_EXTRA_MODES[i]);
    if (alt !== null && ALLELE_OBJ_TOKEN_RE.test(alt)) {
      if (alt.length >= 2) return alt;
      if (fallback === null) fallback = alt;
    }
  }
  return fallback ?? std;
}

/**
 * Splits a string into exactly two whitespace-separated balanced wrapper/bare tokens
 * so `( t ) ( \\\u0074 )`, `[ t ] [ \\\u0074 ]`, `{ t } { \\\u0074 }`, and `t \\\u0074`
 * separate cleanly without breaking on interior spaces inside `(...)`/`[...]`/`{...}` (`R49-03`).
 */
function isUnicodeWs(ch: string): boolean {
  return isAsciiWs(ch) || ch === '\u1680' || ch === '\u2028' || ch === '\u2029' || /\s/.test(ch);
}

function splitTwoBalancedWhitespaceTokens(s: string): readonly [string, string] | null {
  const n = s.length;
  let i = 0;
  const readToken = (): string | null => {
    while (i < n && isUnicodeWs(s[i])) i += 1;
    if (i >= n) return null;
    const start = i;
    let pDepth = 0;
    let bDepth = 0;
    let cDepth = 0;
    let activeQuote = 0;
    let activeQuoteBsCount = 0;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (activeQuote !== 0) {
        if (c === 92) {
          let j = i;
          while (j < n && s.charCodeAt(j) === 92) j += 1;
          const bsCount = j - i;
          if (j < n && s.charCodeAt(j) === activeQuote) {
            if (activeQuoteBsCount === 0 ? (bsCount & 1) === 0 : bsCount === activeQuoteBsCount) {
              activeQuote = 0;
              activeQuoteBsCount = 0;
            }
            i = j + 1;
            continue;
          }
          i = j;
          continue;
        }
        if (activeQuoteBsCount === 0 && c === activeQuote) {
          activeQuote = 0;
        }
        i += 1;
        continue;
      }
      if (pDepth === 0 && bDepth === 0 && cDepth === 0 && isUnicodeWs(s[i])) break;
      if (c === 92) {
        let j = i;
        while (j < n && s.charCodeAt(j) === 92) j += 1;
        const bsCount = j - i;
        if (j < n) {
          const q = s.charCodeAt(j);
          if (q === 34 || q === 39 || q === 96) {
            activeQuote = q;
            activeQuoteBsCount = (bsCount & 1) === 1 ? bsCount : 0;
            i = j + 1;
            continue;
          }
        }
        i = j;
        continue;
      }
      if (c === 34 || c === 39 || c === 96) {
        activeQuote = c;
        activeQuoteBsCount = 0;
      } else if (c === 40) pDepth += 1;
      else if (c === 41 && pDepth > 0) pDepth -= 1;
      else if (c === 91) bDepth += 1;
      else if (c === 93 && bDepth > 0) bDepth -= 1;
      else if (c === 123) cDepth += 1;
      else if (c === 125 && cDepth > 0) cDepth -= 1;
      i += 1;
    }
    if (activeQuote !== 0 || pDepth !== 0 || bDepth !== 0 || cDepth !== 0) return null;
    return s.slice(start, i);
  };
  const first = readToken();
  if (first === null) return null;
  const sepStart = i;
  while (i < n && isUnicodeWs(s[i])) i += 1;
  if (i === sepStart || i >= n) return null;
  const second = readToken();
  if (second === null) return null;
  while (i < n && isUnicodeWs(s[i])) i += 1;
  return i === n ? [first, second] : null;
}

function trimBalancedOuterQuotes(s: string): string {
  let cur = s.trim();
  while (cur.length >= 2) {
    const q = cur.charCodeAt(0);
    if ((q !== 34 && q !== 39 && q !== 96) || cur.charCodeAt(cur.length - 1) !== q) break;
    let closesEarly = false;
    for (let i = 1; i < cur.length - 1; ) {
      const c = cur.charCodeAt(i);
      if (c === 92) {
        let j = i;
        while (j < cur.length - 1 && cur.charCodeAt(j) === 92) j += 1;
        // Odd backslash run escapes cur[j]; even run leaves cur[j] unescaped (`R53-04`).
        if (((j - i) & 1) === 1 && j < cur.length - 1) {
          i = j + 1;
        } else {
          i = j;
        }
        continue;
      }
      if (c === q) {
        closesEarly = true;
        break;
      }
      i += 1;
    }
    if (closesEarly) break;
    cur = cur.slice(1, -1).trim();
  }
  return cur;
}

const SPLIT_ALLELE_PAIR_MEMO = new Map<string, string | null>();
const MAX_SPLIT_ALLELE_PAIR_MEMO_ENTRIES = 128;

function splitTwoAlleleDelimitedPair(raw: string): string | null {
  if (raw.length <= MAX_SCALAR_VARIANTS_MEMO_KEY_LEN) {
    const cached = SPLIT_ALLELE_PAIR_MEMO.get(raw);
    if (cached !== undefined) return cached;
  }
  const cacheAndReturn = (res: string | null): string | null => {
    if (raw.length <= MAX_SCALAR_VARIANTS_MEMO_KEY_LEN) {
      if (SPLIT_ALLELE_PAIR_MEMO.size >= MAX_SPLIT_ALLELE_PAIR_MEMO_ENTRIES) {
        const oldest = SPLIT_ALLELE_PAIR_MEMO.keys().next().value;
        if (oldest !== undefined) SPLIT_ALLELE_PAIR_MEMO.delete(oldest);
      }
      SPLIT_ALLELE_PAIR_MEMO.set(raw, res);
    }
    return res;
  };
  let s = trimBalancedOuterQuotes(normalizeForPrivacyScan(raw).trim());
  if (s.length < 2) return cacheAndReturn(null);
  if (isValidJsonContainerOrString(s)) return cacheAndReturn(null);
  // Normalize pure hex (`\u002f`, `\u007c`, `\u002c`, `\\\u0074` -> `\t`) and percent-encoding
  // (`%2f`, `%7c`, `%2c`) and collapse matching outer `(...)`/`[...]`/`{...}` runs in O(L)
  // WITHOUT folding `\t`/`\r`/`\n` into trimmed control whitespace (`R48-03`).
  let converged = false;
  for (let pass = 0; pass < MAX_WRAPPER_UNWRAP; pass++) {
    const prev = s;
    if (hasAnyPercentChar(s)) {
      s = normalizeForPrivacyScan(safePercentDecode(s)).trim();
    }
    if (hasAnyBackslashChar(s)) {
      s = normalizeForPrivacyScan(decodeUnicodeHexEscapesOnly(s)).trim();
    }
    s = trimBalancedOuterQuotes(s);
    const pRun = countBalancedOuterWrapperRun(s, 40, 41);
    if (pRun > 0) {
      s = s.slice(pRun, s.length - pRun).trim();
    } else if (!isValidJsonContainerOrString(s)) {
      const bRun = countBalancedOuterWrapperRun(s, 91, 93);
      if (bRun > 0) {
        s = s.slice(bRun, s.length - bRun).trim();
      } else if (!s.includes(':')) {
        const cRun = countBalancedOuterWrapperRun(s, 123, 125);
        if (cRun > 0) {
          s = s.slice(cRun, s.length - cRun).trim();
        }
      }
    }
    if (s === prev) {
      converged = true;
      break;
    }
  }
  if (!converged) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested wrapper depth exceeded during allele splitting.',
    );
  }
  if (s.length < 2) return cacheAndReturn(null);
  if (
    isValidJsonContainerOrString(s) ||
    (countBalancedOuterWrapperRun(s, 123, 125) > 0 && s.includes(':'))
  ) {
    return cacheAndReturn(null);
  }
  for (const sep of [',', '/', '|', '->', ';', ':', '-'] as const) {
    const idx = s.indexOf(sep);
    if (idx <= 0 || idx >= s.length - sep.length || s.indexOf(sep, idx + sep.length) !== -1) continue;
    let leftRaw = s.slice(0, idx);
    if (sep === '/') {
      while (leftRaw.endsWith('\\')) leftRaw = leftRaw.slice(0, -1);
    }
    const rightRaw = s.slice(idx + sep.length);
    const left = unwrapSingleAlleleElement(leftRaw);
    const right = unwrapSingleAlleleElement(rightRaw);
    const singleCharOnly = sep === '->' || sep === ';' || sep === ':' || sep === '-';
    if (
      left !== null &&
      right !== null &&
      (!singleCharOnly || (left.length === 1 && right.length === 1)) &&
      ALLELE_OBJ_TOKEN_RE.test(left) &&
      ALLELE_OBJ_TOKEN_RE.test(right)
    ) {
      return cacheAndReturn(`${left.toUpperCase()}/${right.toUpperCase()}`);
    }
  }
  // Whitespace-separated diploid call with interior backslash or balanced wrappers
  // (`t \\\u0074`, `( t ) ( \\\u0074 )`, `[ t ] [ \\\u0074 ]`, `{ t } { \\\u0074 }` -> `T/T`).
  if (/\s/.test(s)) {
    const pair = splitTwoBalancedWhitespaceTokens(s);
    if (pair !== null) {
      const left = unwrapSingleAlleleElement(pair[0]);
      const right = unwrapSingleAlleleElement(pair[1]);
      if (
        left !== null &&
        right !== null &&
        left.length === 1 &&
        right.length === 1 &&
        ALLELE_OBJ_TOKEN_RE.test(left) &&
        ALLELE_OBJ_TOKEN_RE.test(right)
      ) {
        return cacheAndReturn(`${left.toUpperCase()}/${right.toUpperCase()}`);
      }
    }
  }
  // Undelimited diploid call with interior literal backslash (`t\\\u0074` -> `t\t` -> `TT`, `a\\\u0074` -> `AT`).
  if (s.includes('\\')) {
    const noBs = s.replace(/\\+/g, '').trim();
    if (noBs.length === 2 && ALLELE_OBJ_TOKEN_RE.test(noBs)) {
      return cacheAndReturn(noBs.toUpperCase());
    }
  }
  return cacheAndReturn(null);
}

function extractAlleleArrayPairWithMode(val: unknown, ctrlMode: ScalarCtrlMode): string | null {
  let cur: unknown = val;
  for (let step = 0; step < MAX_WRAPPER_UNWRAP; step++) {
    if (typeof cur === 'string') {
      // Check `,`, `/`, `|` diploid pairs BEFORE `unwrapScalarCell` can fold interior `\t`/`\r`/`\n` (e.g. `t/\\\u0074`, `t|\t`).
      const rawDelimPair = splitTwoAlleleDelimitedPair(cur);
      if (rawDelimPair !== null) return rawDelimPair;
      const trimmed = unwrapScalarCell(cur, ctrlMode);
      if (trimmed.length >= 3 && trimmed.startsWith('(') && trimmed.endsWith(')')) {
        const inner = trimmed.slice(1, -1).trim();
        if (inner !== trimmed) {
          cur = inner;
          continue;
        }
      }
      if (trimmed.length >= 3 && trimmed.startsWith('[') && trimmed.endsWith(']')) {
        const parsed = tryParseJsonContainer(trimmed);
        if (parsed !== undefined) {
          cur = parsed;
          continue;
        }
        const inner = trimmed.slice(1, -1).trim();
        if (inner.length > 0 && inner !== trimmed) {
          cur = inner;
          continue;
        }
      }
      if (trimmed.length >= 3 && trimmed.startsWith('{') && trimmed.endsWith('}')) {
        const parsed = tryParseJsonContainer(trimmed);
        if (parsed !== undefined) {
          cur = parsed;
          continue;
        }
        const inner = trimmed.slice(1, -1).trim();
        if (inner.length > 0 && !inner.includes(':') && inner !== trimmed) {
          cur = inner;
          continue;
        }
      }
      const delimPair = splitTwoAlleleDelimitedPair(trimmed);
      if (delimPair !== null) return delimPair;
      if (
        (step > 0 || (trimmed !== cur && trimmed.length >= 2)) &&
        ALLELE_OBJ_TOKEN_RE.test(trimmed)
      ) {
        return compactAlleleSep(trimmed);
      }
      return null;
    }
    if (Array.isArray(cur)) {
      if (cur.length === 1) {
        const only = cur[0];
        if (Array.isArray(only) || (only !== null && typeof only === 'object')) {
          cur = only;
          continue;
        }
        if (typeof only === 'string') {
          const rawDelimPair = splitTwoAlleleDelimitedPair(only);
          if (rawDelimPair !== null) return rawDelimPair;
          const t = unwrapScalarCell(only, ctrlMode);
          if (
            (t.startsWith('[') && t.endsWith(']')) ||
            (t.startsWith('{') && t.endsWith('}')) ||
            (t.startsWith('(') && t.endsWith(')'))
          ) {
            cur = t;
            continue;
          }
          const delimPair = splitTwoAlleleDelimitedPair(t);
          return delimPair !== null ? delimPair : t;
        }
        return null;
      }
      if (cur.length === 2) {
        const a = unwrapSingleAlleleElement(cur[0]);
        const b = unwrapSingleAlleleElement(cur[1]);
        if (a === null || b === null) return null;
        return `${a}/${b}`;
      }
      return null;
    }
    if (cur !== null && typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      const keys = Object.keys(rec);
      if (keys.length === 1) {
        const only = rec[keys[0]];
        if (Array.isArray(only) || (only !== null && typeof only === 'object')) {
          cur = only;
          continue;
        }
        if (typeof only === 'string') {
          const rawDelimPair = splitTwoAlleleDelimitedPair(only);
          if (rawDelimPair !== null) return rawDelimPair;
          const t = unwrapScalarCell(only, ctrlMode);
          if (
            (t.startsWith('[') && t.endsWith(']')) ||
            (t.startsWith('{') && t.endsWith('}')) ||
            (t.startsWith('(') && t.endsWith(')'))
          ) {
            cur = t;
            continue;
          }
          const delimPair = splitTwoAlleleDelimitedPair(t);
          if (delimPair !== null) return delimPair;
          return ALLELE_OBJ_TOKEN_RE.test(t) ? compactAlleleSep(t) : null;
        }
        return null;
      }
      if (keys.length === 2) {
        const a = unwrapSingleAlleleElement(rec[keys[0]]);
        const b = unwrapSingleAlleleElement(rec[keys[1]]);
        if (a !== null && b !== null && ALLELE_OBJ_TOKEN_RE.test(a) && ALLELE_OBJ_TOKEN_RE.test(b)) {
          return `${a}/${b}`;
        }
      }
      return null;
    }
    return null;
  }
  throw new RangeError(
    'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested wrapper depth exceeded during allele extraction.',
  );
}

function extractAlleleArrayPair(val: unknown): string | null {
  const std = extractAlleleArrayPairWithMode(val, 'rfc');
  if (std !== null && std.length >= 2 && ALLELE_OBJ_TOKEN_RE.test(std)) return std;
  if (typeof val === 'string' && !hasAnyBackslashChar(val) && !hasAnyPercentChar(val)) return std;
  let fallback = std !== null && ALLELE_OBJ_TOKEN_RE.test(std) ? std : null;
  for (let i = 0; i < SCALAR_CTRL_EXTRA_MODES.length; i++) {
    const alt = extractAlleleArrayPairWithMode(val, SCALAR_CTRL_EXTRA_MODES[i]);
    if (alt !== null && ALLELE_OBJ_TOKEN_RE.test(alt)) {
      if (alt.length >= 2) return alt;
      if (fallback === null) fallback = alt;
    }
  }
  return fallback ?? std;
}

function assertNoForbiddenGenomicKeyText(rawText: string): void {
  const norm = normalizeForPrivacyScan(rawText);
  if (FORBIDDEN_GENOMIC_KEY_HINT_RE.test(norm) && FORBIDDEN_GENOMIC_KEY_RE.test(norm)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden private genomic or 25D coordinate key detected.',
    );
  }
  const decoded = norm.includes('%') ? normalizeForPrivacyScan(safePercentDecode(norm)) : norm;
  if (
    decoded !== norm &&
    FORBIDDEN_GENOMIC_KEY_HINT_RE.test(decoded) &&
    FORBIDDEN_GENOMIC_KEY_RE.test(decoded)
  ) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden private genomic or 25D coordinate key detected.',
    );
  }
  if (decoded.includes('\\')) {
    const layers = collectDecodedEscapeLayers(decoded);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      if (
        layer !== decoded &&
        FORBIDDEN_GENOMIC_KEY_HINT_RE.test(layer) &&
        FORBIDDEN_GENOMIC_KEY_RE.test(layer)
      ) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden private genomic or 25D coordinate key detected.',
        );
      }
    }
  }
}

function assertNoRawDtcOrSnpLeak(
  rawText: string,
  allowRamOnlyTainted: boolean,
): void {
  assertNoRawDtcOrSnpLeakSingle(rawText, allowRamOnlyTainted);
  visitUnwrappedJsonValues(rawText, {
    onDuplicateKey: () => {
      throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: Duplicate JSON object keys rejected.');
    },
    onArray: arr => {
      if (arr.length < 2) return;
      const perElemVars: Array<readonly string[]> = [];
      let maxVars = 1;
      for (let i = 0; i < arr.length; i++) {
        const el = arr[i];
        if (typeof el === 'string') {
          const pair = extractAlleleArrayPair(el);
          if (pair !== null) {
            perElemVars.push([pair]);
          } else {
            const vars = unwrapScalarCellVariants(el);
            perElemVars.push(vars);
            if (vars.length > maxVars) maxVars = vars.length;
          }
        } else if (typeof el === 'number' && Number.isFinite(el)) {
          perElemVars.push([String(el)]);
        } else if (el !== null && typeof el === 'object') {
          const pair = extractAlleleArrayPair(el);
          if (pair !== null) {
            perElemVars.push([pair]);
          }
        }
      }
      if (perElemVars.length >= 2) {
        let multiCols = 0;
        let product = 1;
        for (let ci = 0; ci < perElemVars.length; ci++) {
          const len = perElemVars[ci].length;
          if (len > 1) {
            multiCols += 1;
            product *= len;
          }
        }
        if (multiCols >= 2 && perElemVars.length <= 6 && product <= 64) {
          // Bounded Cartesian product across multi-variant columns (`R56-04`) so mismatched
          // column variant indices (e.g. rsID at vi=2 paired with diploid allele at vi=1) align.
          const row = new Array<string>(perElemVars.length);
          const emitCombos = (col: number): void => {
            if (col === perElemVars.length) {
              assertNoRawDtcOrSnpLeakSingle(row.join('\t'), allowRamOnlyTainted);
              return;
            }
            const opts = perElemVars[col];
            for (let oi = 0; oi < opts.length; oi++) {
              row[col] = opts[oi];
              emitCombos(col + 1);
            }
          };
          emitCombos(0);
        } else {
          for (let vi = 0; vi < maxVars; vi++) {
            const row = new Array<string>(perElemVars.length);
            for (let ci = 0; ci < perElemVars.length; ci++) {
              const v = perElemVars[ci];
              row[ci] = vi < v.length ? v[vi] : v[0];
            }
            assertNoRawDtcOrSnpLeakSingle(row.join('\t'), allowRamOnlyTainted);
          }
          // Also pair any multi-variant rsID column against every multi-variant allele column on wide rows.
          if (multiCols >= 2) {
            for (let ci = 0; ci < perElemVars.length; ci++) {
              const cv = perElemVars[ci];
              if (cv.length <= 1) continue;
              for (let cj = ci + 1; cj < perElemVars.length; cj++) {
                const jv = perElemVars[cj];
                if (jv.length <= 1) continue;
                for (let oi = 0; oi < cv.length; oi++) {
                  for (let oj = 0; oj < jv.length; oj++) {
                    assertNoRawDtcOrSnpLeakSingle(`${cv[oi]}\t${jv[oj]}`, allowRamOnlyTainted);
                  }
                }
              }
            }
          }
        }
      }
    },
    onObjectEntry: (k, v) => {
      const kVars = unwrapScalarCellVariants(k);
      for (let ki = 0; ki < kVars.length; ki++) {
        const uk = kVars[ki];
        const kNorm = uk.toLowerCase();
        if (!allowRamOnlyTainted && kNorm === 'ramonlytainted' && isWrappedBooleanTrue(v)) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: RAM-only tainted dropzone scene cannot be exported or shared.',
          );
        }
        if (FORBIDDEN_SNP_KEY_NAME_SET.has(kNorm)) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden personal genomic SNP/DTC key detected.',
          );
        }
      }
      if (typeof v === 'string') {
        assertNoRawDtcOrSnpLeakSingle(`${k}:${v}`, allowRamOnlyTainted);
        const vVars = unwrapScalarCellVariants(v);
        for (let ki = 0; ki < kVars.length; ki++) {
          const uk = kVars[ki];
          for (let vi = 0; vi < vVars.length; vi++) {
            const uv = vVars[vi];
            if (uk !== k || uv !== v) {
              assertNoRawDtcOrSnpLeakSingle(`${uk}:${uv}`, allowRamOnlyTainted);
            }
          }
        }
        const allelePair = extractAlleleArrayPair(v);
        if (allelePair !== null) {
          for (let ki = 0; ki < kVars.length; ki++) {
            assertNoRawDtcOrSnpLeakSingle(`${kVars[ki]}:${allelePair}`, allowRamOnlyTainted);
          }
        }
      } else {
        const allelePair = extractAlleleArrayPair(v);
        if (allelePair !== null) {
          for (let ki = 0; ki < kVars.length; ki++) {
            assertNoRawDtcOrSnpLeakSingle(`${kVars[ki]}:${allelePair}`, allowRamOnlyTainted);
          }
        }
      }
    },
    onString: s => {
      assertNoRawDtcOrSnpLeakSingle(s, allowRamOnlyTainted);
    },
  });
}

function classifyScalarNumericWithMode(
  item: unknown,
  ctrlMode: ScalarCtrlMode,
): 'hp' | 'num' | null {
  let cur: unknown = item;
  for (let step = 0; step < MAX_WRAPPER_UNWRAP; step++) {
    if (typeof cur === 'number' && Number.isFinite(cur)) {
      return HIGH_PREC_FLOAT_RE.test(String(cur)) ? 'hp' : 'num';
    }
    if (Array.isArray(cur)) {
      if (cur.length === 1) {
        cur = cur[0];
        continue;
      }
      return null;
    }
    if (cur !== null && typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      const keys = Object.keys(rec);
      if (keys.length === 1) {
        cur = rec[keys[0]];
        continue;
      }
      return null;
    }
    if (typeof cur !== 'string') return null;
    const lead = firstNormalizedLeadingChar(cur);
    if (
      lead === '' ||
      ((lead < '0' || lead > '9') &&
        lead !== '+' &&
        lead !== '-' &&
        lead !== '.' &&
        lead !== '(' &&
        lead !== '[' &&
        lead !== '{' &&
        lead !== '"' &&
        lead !== "'" &&
        lead !== '`' &&
        lead !== '%' &&
        lead !== '\\' &&
        lead !== '\u2018' &&
        lead !== '\u201C')
    ) {
      return null;
    }
    const trimmed = unwrapScalarCell(cur, ctrlMode);
    if (trimmed.length === 0 || COARSE_DISTANCE_BAND_SET.has(trimmed)) return null;
    if (HIGH_PREC_FLOAT_RE.test(trimmed)) return 'hp';
    if (ANY_STANDALONE_NUM_RE.test(trimmed)) return 'num';
    if (trimmed.length >= 3 && trimmed.startsWith('(') && trimmed.endsWith(')')) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    if (trimmed.length >= 3 && trimmed.startsWith('[') && trimmed.endsWith(']')) {
      const parsed = tryParseJsonContainer(trimmed);
      if (Array.isArray(parsed) && parsed.length === 1) {
        cur = parsed[0];
        continue;
      }
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length > 0 && !inner.includes(',') && inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    if (trimmed.length >= 3 && trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const parsed = tryParseJsonContainer(trimmed);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const keys = Object.keys(parsed as Record<string, unknown>);
        if (keys.length === 1) {
          cur = (parsed as Record<string, unknown>)[keys[0]];
          continue;
        }
      }
      const inner = trimmed.slice(1, -1).trim();
      if (inner.length > 0 && !inner.includes(',') && !inner.includes(':') && inner !== trimmed) {
        cur = inner;
        continue;
      }
    }
    return null;
  }
  throw new RangeError(
    'GENUI_GENOMIC_LEAK_BLOCKED: Pathological nested wrapper depth exceeded during numeric classification.',
  );
}

function classifyScalarNumeric(item: unknown): 'hp' | 'num' | null {
  const std = classifyScalarNumericWithMode(item, 'rfc');
  if (std === 'hp') return 'hp';
  if (typeof item === 'number' || item === null || item === undefined) return std;
  if (typeof item === 'string' && !hasAnyBackslashChar(item) && !hasAnyPercentChar(item)) return std;
  let best = std;
  for (let i = 0; i < SCALAR_CTRL_EXTRA_MODES.length; i++) {
    const alt = classifyScalarNumericWithMode(item, SCALAR_CTRL_EXTRA_MODES[i]);
    if (alt === 'hp') return 'hp';
    if (best === null && alt !== null) best = alt;
  }
  return best;
}

function assertNoAggregatedNumericSubtree(
  val: unknown,
  depth = 0,
  acc: { numCount: number; hpCount: number; spliceCount: number } = { numCount: 0, hpCount: 0, spliceCount: 0 },
  polyglotBudget = 2,
): { numCount: number; hpCount: number; spliceCount: number } {
  const bump = (dn: number, dh: number): void => {
    acc.numCount += dn;
    acc.hpCount += dh;
    if (acc.hpCount >= 12 || acc.numCount >= 20) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Aggregated numeric coordinate payload detected across nested containers.',
      );
    }
  };
  if (val === null || val === undefined) return acc;
  if (typeof val === 'string') {
    if (depth >= 16) {
      if (extractJsonCandidate(val) !== null) {
        throw new RangeError('GENUI_DEPTH_EXCEEDED: Payload nesting depth exceeded 16.');
      }
      if (
        hasEmbeddedJsonOrPolyglotHint(val) &&
        (buildLeafFragmentSplices(val).length > 0 || buildKeyFragmentSplices(val, null).length > 0)
      ) {
        throw new RangeError('GENUI_DEPTH_EXCEEDED: Payload nesting depth exceeded 16.');
      }
    } else {
      const cand = extractJsonCandidate(val);
      if (cand !== null) {
        let parsed: unknown = undefined;
        try {
          parsed = JSON.parse(cand);
        } catch {
          parsed = undefined;
        }
        if (parsed !== undefined && parsed !== val) {
          const isContainer =
            (cand.startsWith('{') && cand.endsWith('}')) ||
            (cand.startsWith('[') && cand.endsWith(']'));
          const projections = isContainer ? collectWholeContainerPolyglotProjections(cand) : [];
          if (projections.length === 0) {
            assertNoAggregatedNumericSubtree(parsed, depth + 1, acc, polyglotBudget);
          } else {
            if (polyglotBudget <= 0) {
              throw new RangeError(
                'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
              );
            }
            // Take the maximum numeric/hp contribution across the primary parse and each whole-container
            // polyglot projection so legitimate containers are never double-counted while %22/\u0022/array/
            // nested-closure polyglots are counted accurately in strict O(L) time (`R49-01`, `R49-02`, `R55-04`).
            const baseSub = { numCount: 0, hpCount: 0, spliceCount: acc.spliceCount };
            assertNoAggregatedNumericSubtree(parsed, depth + 1, baseSub, polyglotBudget);
            acc.spliceCount = baseSub.spliceCount;
            let bestNum = baseSub.numCount;
            let bestHp = baseSub.hpCount;
            for (let pi = 0; pi < projections.length; pi++) {
              acc.spliceCount += 1;
              if (acc.spliceCount > 128) {
                throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: Excess polyglot JSON container projections rejected.');
              }
              let projParsed: unknown = undefined;
              try {
                projParsed = JSON.parse(projections[pi]);
              } catch {
                projParsed = undefined;
              }
              if (projParsed !== undefined) {
                const projSub = { numCount: 0, hpCount: 0, spliceCount: acc.spliceCount };
                assertNoAggregatedNumericSubtree(projParsed, depth + 1, projSub, polyglotBudget - 1);
                acc.spliceCount = projSub.spliceCount;
                if (projSub.numCount > bestNum) bestNum = projSub.numCount;
                if (projSub.hpCount > bestHp) bestHp = projSub.hpCount;
              }
            }
            if (bestNum > 0 || bestHp > 0) bump(bestNum, bestHp);
          }
          return acc;
        }
      }
      if (hasEmbeddedJsonOrPolyglotHint(val)) {
        const groups = buildLeafFragmentGroups(val);
        const keyFrags =
          val.includes('"') || hasPolyglotQuoteHint(val) ? buildKeyFragmentSplices(val, null) : [];
        if (groups.all.length > 0 || keyFrags.length > 0) {
          if (polyglotBudget <= 0) {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
            );
          }
          let bestNum = 0;
          let bestHp = 0;
          // 1) Take Math.max across whole-string alternative splice interpretations.
          const altList =
            keyFrags.length > 0 ? [...groups.altSplices, ...keyFrags] : groups.altSplices;
          for (let fi = 0; fi < altList.length; fi++) {
            acc.spliceCount += 1;
            if (acc.spliceCount > 128) {
              throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: Excess polyglot JSON string splices rejected.');
            }
            let fragParsed: unknown = undefined;
            try {
              fragParsed = JSON.parse(altList[fi]);
            } catch {
              fragParsed = undefined;
            }
            if (fragParsed !== undefined) {
              const fragSub = { numCount: 0, hpCount: 0, spliceCount: acc.spliceCount };
              assertNoAggregatedNumericSubtree(fragParsed, depth + 1, fragSub, polyglotBudget - 1);
              acc.spliceCount = fragSub.spliceCount;
              if (fragSub.numCount > bestNum) bestNum = fragSub.numCount;
              if (fragSub.hpCount > bestHp) bestHp = fragSub.hpCount;
            }
          }
          // 2) SUM disjoint non-overlapping embedded JSON spans per decode mode (`R56-01`, `R57-03`),
          //    then add non-overlapping surrounding prose floats bound to `group.source` (zero double-counting).
          for (let gi = 0; gi < groups.disjointGroups.length; gi++) {
            const group = groups.disjointGroups[gi];
            const spans = group.spans;
            const groupSub = { numCount: 0, hpCount: 0, spliceCount: acc.spliceCount };
            for (let si = 0; si < spans.length; si++) {
              groupSub.spliceCount += 1;
              if (groupSub.spliceCount > 128) {
                throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: Excess embedded JSON spans rejected.');
              }
              let spanParsed: unknown = undefined;
              try {
                spanParsed = JSON.parse(spans[si]);
              } catch {
                spanParsed = undefined;
              }
              if (spanParsed !== undefined) {
                assertNoAggregatedNumericSubtree(spanParsed, depth + 1, groupSub, polyglotBudget - 1);
              }
            }
            const outsideProseHp = computeOutsideProseHp(group.source, spans);
            acc.spliceCount = groupSub.spliceCount;
            const totalGroupHp = groupSub.hpCount + outsideProseHp;
            const totalGroupNum = groupSub.numCount + outsideProseHp;
            if (totalGroupNum > bestNum) bestNum = totalGroupNum;
            if (totalGroupHp > bestHp) bestHp = totalGroupHp;
          }
          // 3) Always combine with full prose high-precision spans (`R56-01`) so a trivial
          //    `{"tag":1} ` prefix can never mask raw prose coordinates via early return.
          const proseHp = countHighPrecisionMetricSpansSingle(val);
          const strScalar = classifyScalarNumeric(val);
          const finalHp = Math.max(bestHp, proseHp, strScalar === 'hp' ? 1 : 0);
          const finalNum = Math.max(bestNum, finalHp, strScalar !== null ? 1 : 0);
          if (finalNum > 0 || finalHp > 0) bump(finalNum, finalHp);
          return acc;
        }
      }
    }
    const strScalar = classifyScalarNumeric(val);
    if (strScalar !== null) {
      bump(1, strScalar === 'hp' ? 1 : 0);
      return acc;
    }
    const spans = countHighPrecisionMetricSpans(val);
    if (spans > 0) bump(spans, spans);
    return acc;
  }
  // Only short-circuit primitive numbers here (`R57-02`): never skip `Object.keys(val)` recursion
  // on 1-key plain objects whose value happens to be numeric (e.g. `{ '0.0111_...': 1 }`).
  if (typeof val === 'number') {
    if (Number.isFinite(val)) {
      bump(1, HIGH_PREC_FLOAT_RE.test(String(val)) ? 1 : 0);
    }
    return acc;
  }
  if (typeof val !== 'object') return acc;
  if (depth > 16) {
    throw new RangeError('GENUI_DEPTH_EXCEEDED: Payload nesting depth exceeded 16.');
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      assertNoAggregatedNumericSubtree(val[i], depth + 1, acc, polyglotBudget);
    }
    return acc;
  }
  const rec = val as Record<string, unknown>;
  const keys = Object.keys(rec);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    assertNoAggregatedNumericSubtree(k, depth + 1, acc, polyglotBudget);
    assertNoAggregatedNumericSubtree(rec[k], depth + 1, acc, polyglotBudget);
  }
  return acc;
}

const GENUI_NODE_COLLECTION_KEYS: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  MetricStrip: new Set(['items']),
  AdmixtureBar: new Set(['segments']),
  PcaMiniPlot: new Set(['points']),
  AtlasSnapshot: new Set(['bounds', 'markers', 'voidCounts']),
  LineageStoryboard: new Set(['frames']),
  TraitCard: new Set(['bars']),
  RsidExplorerCard: new Set(['continentalAf']),
  CalculatorScenarioCard: new Set(['inputs', 'outputs']),
  CitationLedger: new Set(['entries']),
  CaveatBanner: new Set([]),
  ComparisonTable: new Set(['columns', 'rows']),
  ControlBar: new Set(['controls']),
  LocalFileDropzone: new Set([]),
  AudioSignalDeck: new Set([]),
});

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function isFlatPrimitiveRecord(val: unknown, allowedKeys: ReadonlySet<string>): boolean {
  if (!isPlainRecord(val)) return false;
  const keys = Object.keys(val);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!allowedKeys.has(k)) return false;
    const v = val[k];
    if (v !== undefined && typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
      return false;
    }
  }
  return true;
}

function isStrictWidgetCollection(type: string, key: string, val: unknown): boolean {
  if (type === 'AtlasSnapshot' && key === 'bounds') {
    return isFlatPrimitiveRecord(val, new Set(['minLon', 'maxLon', 'minLat', 'maxLat']));
  }
  if (type === 'AtlasSnapshot' && key === 'voidCounts') {
    return isFlatPrimitiveRecord(val, new Set(['supported', 'unsampled', 'cremationDip']));
  }
  if (!Array.isArray(val)) return false;
  if (type === 'ComparisonTable' && key === 'rows') {
    return val.every(r => Array.isArray(r) && r.every(c => typeof c === 'string'));
  }
  if (type === 'LineageStoryboard' && key === 'frames') {
    const frKeys = new Set(['fromSlice', 'toSlice', 'yearRangeLabel', 'caption', 'arrows']);
    const arKeys = new Set(['sourceLabel', 'targetLabel', 'p0', 'p1', 'p2', 'p3', 'weightPct', 'kind', 'sexBias', 'fisherP', 'tone']);
    return val.every(fr => {
      if (!isPlainRecord(fr)) return false;
      for (const fk of Object.keys(fr)) {
        if (!frKeys.has(fk)) return false;
        if (fk === 'arrows') {
          if (!Array.isArray(fr.arrows)) return false;
          for (const ar of fr.arrows) {
            if (!isPlainRecord(ar)) return false;
            for (const ak of Object.keys(ar)) {
              if (!arKeys.has(ak)) return false;
              const av = ar[ak];
              if (ak === 'p0' || ak === 'p1' || ak === 'p2' || ak === 'p3') {
                if (!Array.isArray(av) || av.length !== 2 || typeof av[0] !== 'number' || typeof av[1] !== 'number') return false;
              } else if (av !== undefined && typeof av !== 'string' && typeof av !== 'number') {
                return false;
              }
            }
          }
        } else if (typeof fr[fk] !== 'string') {
          return false;
        }
      }
      return true;
    });
  }
  if (type === 'ControlBar' && key === 'controls') {
    return val.every(ctrl => {
      if (!isPlainRecord(ctrl) || typeof ctrl.kind !== 'string') return false;
      if (ctrl.kind === 'slider') {
        return isFlatPrimitiveRecord(ctrl, new Set(['kind', 'varId', 'label', 'min', 'max', 'step', 'defaultValue', 'unit']));
      }
      if (ctrl.kind === 'toggle') {
        return isFlatPrimitiveRecord(ctrl, new Set(['kind', 'varId', 'label', 'defaultValue']));
      }
      if (ctrl.kind === 'select' || ctrl.kind === 'segmented') {
        const ckSet = new Set(['kind', 'varId', 'label', 'defaultValue', 'options']);
        for (const ck of Object.keys(ctrl)) {
          if (!ckSet.has(ck)) return false;
          if (ck === 'options') {
            if (!Array.isArray(ctrl.options) || !ctrl.options.every(o => isFlatPrimitiveRecord(o, new Set(['value', 'label'])))) return false;
          } else if (typeof ctrl[ck] !== 'string') return false;
        }
        return true;
      }
      if (ctrl.kind === 'presetPills') {
        const pkSet = new Set(['kind', 'varId', 'label', 'presets']);
        for (const ck of Object.keys(ctrl)) {
          if (!pkSet.has(ck)) return false;
          if (ck === 'presets') {
            if (!Array.isArray(ctrl.presets)) return false;
            for (const pr of ctrl.presets) {
              if (!isPlainRecord(pr)) return false;
              for (const pk of Object.keys(pr)) {
                if (pk !== 'id' && pk !== 'label' && pk !== 'values') return false;
                if (pk === 'values') {
                  if (!isPlainRecord(pr.values)) return false;
                  for (const vv of Object.values(pr.values)) {
                    if (typeof vv !== 'string' && typeof vv !== 'number' && typeof vv !== 'boolean') return false;
                  }
                } else if (typeof pr[pk] !== 'string') return false;
              }
            }
          } else if (typeof ctrl[ck] !== 'string') return false;
        }
        return true;
      }
      return false;
    });
  }
  const itemKeyMap: Record<string, ReadonlySet<string>> = {
    'MetricStrip.items': new Set(['label', 'value', 'unit', 'delta', 'tone']),
    'AdmixtureBar.segments': new Set(['group', 'sharePct', 'tone']),
    'PcaMiniPlot.points': new Set(['label', 'x', 'y', 'group', 'tone', 'glyph', 'isTarget']),
    'AtlasSnapshot.markers': new Set(['label', 'lon', 'lat', 'metricValue', 'metricLabel', 'tone', 'glyph', 'figureId', 'claimedClade']),
    'TraitCard.bars': new Set(['group', 'derivedAllelePct', 'sampleCount', 'tone']),
    'RsidExplorerCard.continentalAf': new Set(['pop', 'freqPct']),
    'CalculatorScenarioCard.inputs': new Set(['label', 'value']),
    'CalculatorScenarioCard.outputs': new Set(['label', 'value', 'tone']),
    'CitationLedger.entries': new Set(['citationId', 'shortLabel', 'doi', 'year']),
    'ComparisonTable.columns': new Set(['label', 'align']),
  };
  const itemAllowed = itemKeyMap[`${type}.${key}`];
  if (!itemAllowed) return false;
  return val.every(item => isFlatPrimitiveRecord(item, itemAllowed));
}

function isGenUiSceneRoot(val: unknown): boolean {
  if (!isPlainRecord(val)) return false;
  if (
    val.schemaVersion !== 'genui.scene.v1' ||
    typeof val.sceneId !== 'string' ||
    typeof val.surface !== 'string' ||
    typeof val.title !== 'string' ||
    (val.subtitle !== undefined && typeof val.subtitle !== 'string') ||
    typeof val.engineVersion !== 'string' ||
    (val.layout !== 'stack' && val.layout !== 'grid-2') ||
    (val.privacyMode !== 'private_redacted' && val.privacyMode !== 'public_reference') ||
    typeof val.createdIso !== 'string' ||
    !Array.isArray(val.nodes) ||
    val.nodes.length === 0
  ) {
    return false;
  }
  for (const rk of Object.keys(val)) {
    if (!GENUI_SCENE_ROOT_KEYS.has(rk)) return false;
  }
  if (!isPlainRecord(val.attribution)) return false;
  const attrKeys = new Set(['agentName', 'agentRuntime', 'plumbingNoticeVersion']);
  for (const ak of Object.keys(val.attribution)) {
    if (!attrKeys.has(ak) || typeof val.attribution[ak] !== 'string') return false;
  }
  if (val.attribution.plumbingNoticeVersion !== 'v1' || typeof val.attribution.agentName !== 'string') return false;

  if (val.frozenSnapshot !== undefined) {
    if (!isPlainRecord(val.frozenSnapshot)) return false;
    const fsKeys = new Set(['capturedAtIso', 'engineVersion', 'sha256', 'aadrRelease', 'blockOutputs']);
    for (const fk of Object.keys(val.frozenSnapshot)) {
      if (!fsKeys.has(fk)) return false;
      if (fk === 'blockOutputs') {
        if (!isPlainRecord(val.frozenSnapshot.blockOutputs)) return false;
      } else if (typeof val.frozenSnapshot[fk] !== 'string') {
        return false;
      }
    }
    if (
      typeof val.frozenSnapshot.capturedAtIso !== 'string' ||
      typeof val.frozenSnapshot.engineVersion !== 'string' ||
      typeof val.frozenSnapshot.sha256 !== 'string' ||
      !isPlainRecord(val.frozenSnapshot.blockOutputs)
    ) {
      return false;
    }
  }

  for (let i = 0; i < val.nodes.length; i++) {
    const n = val.nodes[i];
    if (!isPlainRecord(n)) return false;
    const t = n.type;
    if (typeof t !== 'string' || !GENUI_NODE_TYPE_SET.has(t) || typeof n.id !== 'string') return false;
    const allowedNodeKeys = GENUI_NODE_ALLOWED_KEYS[t];
    const collectionKeys = GENUI_NODE_COLLECTION_KEYS[t];
    if (!allowedNodeKeys || !collectionKeys) return false;
    for (const nk of Object.keys(n)) {
      if (!allowedNodeKeys.has(nk)) return false;
      const nv = n[nk];
      if (collectionKeys.has(nk)) {
        if (!isStrictWidgetCollection(t, nk, nv)) return false;
      } else if (nv !== undefined && typeof nv !== 'string' && typeof nv !== 'number' && typeof nv !== 'boolean') {
        return false;
      }
    }
  }
  return true;
}

function checkStringLeafForStructuredLeaks(
  str: string,
  depth: number,
  allowRamOnlyTainted: boolean,
  jsonBudget: number,
  isObjectKey = false,
  polyglotBudget = 2,
): void {
  assertNoRawDtcOrSnpLeak(str, allowRamOnlyTainted);
  assertNoForbiddenGenomicKeyText(str);
  if (containsRawCoordinateVectorHardened(str, 'scene_text')) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate vector detected in string payload.',
    );
  }
  if (jsonBudget <= 0) {
    if (extractJsonCandidate(str) !== null) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested JSON string unwrapping budget exceeded.',
      );
    }
    if (
      hasEmbeddedJsonOrPolyglotHint(str) &&
      (isObjectKey ? buildKeyFragmentSplices(str, null) : buildLeafFragmentSplices(str)).length > 0
    ) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested embedded JSON fragment budget exceeded.',
      );
    }
    return;
  }
  const trimmedLeaf = extractJsonCandidate(str);
  if (trimmedLeaf === null) {
    // Also inspect polyglot string/key fragments and embedded JSON inside already-parsed leaves & keys (`R52-03`..`R57-03`).
    if (hasEmbeddedJsonOrPolyglotHint(str)) {
      const keyFrags = isObjectKey ? buildKeyFragmentSplices(str, null) : [];
      const groups = buildLeafFragmentGroups(str);
      if (groups.all.length > 0 || keyFrags.length > 0) {
        if (polyglotBudget <= 0) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
          );
        }
        // Sum disjoint non-overlapping embedded JSON spans + outside prose floats per decode mode (`R56-01`, `R57-03`).
        for (let gi = 0; gi < groups.disjointGroups.length; gi++) {
          const group = groups.disjointGroups[gi];
          const spans = group.spans;
          const groupAcc = { numCount: 0, hpCount: 0, spliceCount: 0 };
          for (let si = 0; si < spans.length; si++) {
            let spanParsed: unknown = undefined;
            try {
              spanParsed = JSON.parse(spans[si]);
            } catch {
              spanParsed = undefined;
            }
            if (spanParsed !== undefined && spanParsed !== null && typeof spanParsed === 'object') {
              assertNoDuplicateJsonObjectKeys(spans[si]);
              if (!isGenUiSceneRoot(spanParsed)) {
                assertNoAggregatedNumericSubtree(spanParsed, 0, groupAcc, polyglotBudget - 1);
              } else if ((spanParsed as Record<string, unknown>).privacyMode === 'private_redacted') {
                assertNoPrivateTrilaterationDensity(spanParsed as GenUiSceneV1);
              }
              assertNoStructuredCoordVectors(
                spanParsed,
                depth + 1,
                allowRamOnlyTainted,
                jsonBudget - 1,
                undefined,
                polyglotBudget - 1,
              );
            }
          }
          const outsideHp = computeOutsideProseHp(group.source, spans);
          if (outsideHp > 0) {
            groupAcc.hpCount += outsideHp;
            groupAcc.numCount += outsideHp;
            if (groupAcc.hpCount >= 12 || groupAcc.numCount >= 20) {
              throw new RangeError(
                'GENUI_GENOMIC_LEAK_BLOCKED: Aggregated numeric coordinate payload detected across embedded JSON and prose.',
              );
            }
          }
        }
        const altFrags = keyFrags.length > 0 ? [...groups.altSplices, ...keyFrags] : groups.altSplices;
        for (let fi = 0; fi < altFrags.length; fi++) {
          let fragParsed: unknown = undefined;
          try {
            fragParsed = JSON.parse(altFrags[fi]);
          } catch {
            fragParsed = undefined;
          }
          if (fragParsed !== undefined && fragParsed !== null && typeof fragParsed === 'object') {
            assertNoDuplicateJsonObjectKeys(altFrags[fi]);
            if (!isGenUiSceneRoot(fragParsed)) {
              assertNoAggregatedNumericSubtree(fragParsed, 0, undefined, polyglotBudget - 1);
            } else if ((fragParsed as Record<string, unknown>).privacyMode === 'private_redacted') {
              assertNoPrivateTrilaterationDensity(fragParsed as GenUiSceneV1);
            }
            assertNoStructuredCoordVectors(
              fragParsed,
              depth + 1,
              allowRamOnlyTainted,
              jsonBudget - 1,
              undefined,
              polyglotBudget - 1,
            );
          }
        }
      }
    }
    return;
  }
  const isObjOrArr =
    (trimmedLeaf.startsWith('{') && trimmedLeaf.endsWith('}')) ||
    (trimmedLeaf.startsWith('[') && trimmedLeaf.endsWith(']'));
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmedLeaf);
  } catch {
    return;
  }
  if (depth >= 16) {
    throw new RangeError('GENUI_DEPTH_EXCEEDED: Payload nesting depth exceeded 16.');
  }
  if (isObjOrArr) {
    assertNoDuplicateJsonObjectKeys(trimmedLeaf);
  }
  if (typeof parsed === 'string') {
    if (parsed !== str) {
      checkStringLeafForStructuredLeaks(
        parsed,
        depth + 1,
        allowRamOnlyTainted,
        jsonBudget - 1,
        false,
        polyglotBudget,
      );
    }
    return;
  }
  if (parsed !== null && typeof parsed === 'object') {
    if (!isGenUiSceneRoot(parsed)) {
      assertNoAggregatedNumericSubtree(parsed, 0, undefined, polyglotBudget);
    } else if ((parsed as Record<string, unknown>).privacyMode === 'private_redacted') {
      assertNoPrivateTrilaterationDensity(parsed as GenUiSceneV1);
    }
    assertNoStructuredCoordVectors(
      parsed,
      depth + 1,
      allowRamOnlyTainted,
      jsonBudget - 1,
      undefined,
      polyglotBudget,
    );
    if (isObjOrArr) {
      const projections = collectWholeContainerPolyglotProjections(trimmedLeaf);
      if (projections.length > 0) {
        if (polyglotBudget <= 0) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Nested polyglot/fragment projection budget exceeded.',
          );
        }
        for (let pi = 0; pi < projections.length; pi++) {
          let projParsed: unknown = undefined;
          try {
            projParsed = JSON.parse(projections[pi]);
          } catch {
            projParsed = undefined;
          }
          if (projParsed !== undefined && projParsed !== null && typeof projParsed === 'object') {
            assertNoDuplicateJsonObjectKeys(projections[pi]);
            if (!isGenUiSceneRoot(projParsed)) {
              assertNoAggregatedNumericSubtree(projParsed, 0, undefined, polyglotBudget - 1);
            } else if ((projParsed as Record<string, unknown>).privacyMode === 'private_redacted') {
              assertNoPrivateTrilaterationDensity(projParsed as GenUiSceneV1);
            }
            assertNoStructuredCoordVectors(
              projParsed,
              depth + 1,
              allowRamOnlyTainted,
              jsonBudget - 1,
              undefined,
              polyglotBudget - 1,
            );
          }
        }
      }
    }
  }
}

function assertNoStructuredCoordVectors(
  val: unknown,
  depth = 0,
  allowRamOnlyTainted = false,
  jsonBudget = 4,
  verifiedLeaves?: ReadonlySet<string>,
  polyglotBudget = 2,
): void {
  if (depth === 0) {
    if (isGenUiSceneRoot(val)) {
      const sharedAcc = { numCount: 0, hpCount: 0, spliceCount: 0 };
      const rootRec = val as Record<string, unknown>;
      if (rootRec.privacyMode === 'private_redacted') {
        assertNoPrivateTrilaterationDensity(val as GenUiSceneV1);
      }
      const fs = rootRec.frozenSnapshot;
      if (fs && typeof fs === 'object' && !Array.isArray(fs)) {
        const bo = (fs as Record<string, unknown>).blockOutputs;
        if (bo && typeof bo === 'object') {
          assertNoAggregatedNumericSubtree(bo, 0, sharedAcc, polyglotBudget);
        }
      }
      const nodes = rootRec.nodes as unknown[];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i] as Record<string, unknown>;
        if (n.type === 'ControlBar' && Array.isArray(n.controls)) {
          for (let c = 0; c < n.controls.length; c++) {
            const ctrl = n.controls[c] as Record<string, unknown>;
            if (ctrl && ctrl.kind === 'presetPills' && Array.isArray(ctrl.presets)) {
              for (let p = 0; p < ctrl.presets.length; p++) {
                const pr = ctrl.presets[p] as Record<string, unknown>;
                if (pr && pr.values && typeof pr.values === 'object') {
                  assertNoAggregatedNumericSubtree(pr.values, 0, sharedAcc, polyglotBudget);
                }
              }
            }
          }
        }
      }
    } else if (val !== null && typeof val === 'object') {
      assertNoAggregatedNumericSubtree(val, 0, undefined, polyglotBudget);
    }
  }
  if (val === null || val === undefined) return;
  if (typeof val === 'string') {
    if (!(verifiedLeaves && depth <= 10 && verifiedLeaves.has(val))) {
      checkStringLeafForStructuredLeaks(
        val,
        depth,
        allowRamOnlyTainted,
        jsonBudget,
        false,
        polyglotBudget,
      );
    }
    return;
  }
  if (typeof val !== 'object') return;
  if (depth > 16) {
    throw new RangeError('GENUI_DEPTH_EXCEEDED: Payload nesting depth exceeded 16.');
  }
  if (Array.isArray(val)) {
    let numCount = 0;
    let hpCount = 0;
    for (let i = 0; i < val.length; i++) {
      const cls = classifyScalarNumeric(val[i]);
      if (cls !== null) {
        numCount += 1;
        if (cls === 'hp') hpCount += 1;
      }
    }
    if (numCount >= 20) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate numeric vector array (>= 20 elements) detected.',
      );
    }
    if (numCount >= 12 && hpCount >= 5) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Raw high-precision coordinate vector array detected.',
      );
    }
    for (let i = 0; i < val.length; i++) {
      assertNoStructuredCoordVectors(
        val[i],
        depth + 1,
        allowRamOnlyTainted,
        jsonBudget,
        verifiedLeaves,
        polyglotBudget,
      );
    }
    return;
  }
  const rec = val as Record<string, unknown>;
  const keys = Object.keys(rec);
  let indexedNumKeys = 0;
  let totalNumKeys = 0;
  let hpNumKeys = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const kLowerVars = normalizeKeysForLeakCheck(k);
    for (let ki = 0; ki < kLowerVars.length; ki++) {
      if (FORBIDDEN_GENOMIC_KEY_NAME_SET.has(kLowerVars[ki])) {
        throw new RangeError(
          'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden private genomic or 25D coordinate key detected.',
        );
      }
    }
    if (!(verifiedLeaves && depth <= 10 && verifiedLeaves.has(k))) {
      checkStringLeafForStructuredLeaks(
        k,
        depth,
        allowRamOnlyTainted,
        jsonBudget,
        true,
        polyglotBudget,
      );
    }
    const v = rec[k];
    const cls = classifyScalarNumeric(v);
    if (cls !== null) {
      totalNumKeys += 1;
      if (cls === 'hp') hpNumKeys += 1;
      const kVars = unwrapScalarCellVariants(k);
      if (kVars.some(kv => INDEXED_KEY_RE.test(kv))) indexedNumKeys += 1;
    }
    assertNoStructuredCoordVectors(
      v,
      depth + 1,
      allowRamOnlyTainted,
      jsonBudget,
      verifiedLeaves,
      polyglotBudget,
    );
  }
  if (indexedNumKeys >= 5 || totalNumKeys >= 12 || hpNumKeys >= 5) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Keyed numeric coordinate map detected.',
    );
  }
}

/** Single-pass `O(L)` RFC 8259 scanner rejecting duplicate keys in any JSON object frame (including Unicode-escaped equivalents). */
export function assertNoDuplicateJsonObjectKeys(json: string): void {
  if (typeof json !== 'string') {
    throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: JSON input must be a string.');
  }
  type Frame =
    | { readonly kind: 'obj'; expect: 'key' | 'colon' | 'val' | 'comma'; readonly keys: Set<string> }
    | { readonly kind: 'arr' };
  const stack: Frame[] = [];
  const n = json.length;
  let i = 0;
  while (i < n) {
    const ch = json[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }
    const top = stack.length > 0 ? stack[stack.length - 1] : null;
    if (ch === '{') {
      if (top && top.kind === 'obj' && top.expect === 'val') top.expect = 'comma';
      stack.push({ kind: 'obj', expect: 'key', keys: new Set<string>() });
      i += 1;
      continue;
    }
    if (ch === '}') {
      stack.pop();
      i += 1;
      continue;
    }
    if (ch === '[') {
      if (top && top.kind === 'obj' && top.expect === 'val') top.expect = 'comma';
      stack.push({ kind: 'arr' });
      i += 1;
      continue;
    }
    if (ch === ']') {
      stack.pop();
      i += 1;
      continue;
    }
    if (ch === ':') {
      if (top && top.kind === 'obj') top.expect = 'val';
      i += 1;
      continue;
    }
    if (ch === ',') {
      if (top && top.kind === 'obj') top.expect = 'key';
      i += 1;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < n) {
        const c = json[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      if (top && top.kind === 'obj') {
        if (top.expect === 'key') {
          let decodedKey: string;
          try {
            decodedKey = JSON.parse(json.slice(start, i)) as string;
          } catch {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Malformed JSON object key.',
            );
          }
          if (top.keys.has(decodedKey)) {
            throw new RangeError(
              'GENUI_GENOMIC_LEAK_BLOCKED: Duplicate JSON object keys rejected.',
            );
          }
          top.keys.add(decodedKey);
          top.expect = 'colon';
        } else if (top.expect === 'val') {
          top.expect = 'comma';
        }
      }
      continue;
    }
    while (i < n) {
      const c = json[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ',' || c === '}' || c === ']') {
        break;
      }
      i += 1;
    }
    if (top && top.kind === 'obj' && top.expect === 'val') {
      top.expect = 'comma';
    }
  }
}

/**
 * Gate D synchronous privacy firewall (`Lin et al. 2004`, `Gymrek et al. 2013`, `H8-A-12`, `H11-B-02`).
 * Blocks raw private SNP calls, DTC rows/headers/filenames, Y-SNP derivation clusters, chromosome
 * intervals, forbidden structural keys, raw 25D coordinate vectors/strings/maps, and
 * `ramOnlyTainted: true` payloads while allowing public `RsidExplorerCard` ref/alt prose.
 */
function assertNoGenomicLeakWithVerifiedLeaves(
  canonicalJson: string,
  options: GenomicLeakCheckOptions = {},
  verifiedLeaves?: ReadonlySet<string>,
): void {
  if (typeof canonicalJson !== 'string') {
    throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: canonicalJson must be a string.');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: options must be a plain object.');
  }
  assertNoRawDtcOrSnpLeak(canonicalJson, options.allowRamOnlyTainted === true);
  assertNoForbiddenGenomicKeyText(canonicalJson);
  JSON_NUMERIC_ARRAY_RE.lastIndex = 0;
  let arrMatch: RegExpExecArray | null;
  while ((arrMatch = JSON_NUMERIC_ARRAY_RE.exec(canonicalJson)) !== null) {
    const nums = arrMatch[0].slice(1, -1).split(',').map(s => s.trim());
    if (nums.length >= 20) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate numeric vector array (>= 20 elements) detected.',
      );
    }
    let hpCount = 0;
    for (let i = 0; i < nums.length; i++) {
      if (HIGH_PREC_FLOAT_RE.test(nums[i])) hpCount += 1;
    }
    if (hpCount >= 5) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: Raw high-precision coordinate vector array detected.',
      );
    }
  }

  const trimmed = extractJsonCandidate(canonicalJson);
  if (trimmed !== null) {
    let parsed: unknown;
    let didParse = false;
    try {
      parsed = JSON.parse(trimmed);
      didParse = true;
    } catch {
      didParse = false;
    }
    if (didParse) {
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        assertNoDuplicateJsonObjectKeys(trimmed);
      }
      const canonicalParsed = JSON.stringify(parsed);
      if (canonicalParsed !== undefined && canonicalParsed !== trimmed) {
        assertNoRawDtcOrSnpLeak(canonicalParsed, options.allowRamOnlyTainted === true);
        assertNoForbiddenGenomicKeyText(canonicalParsed);
      }
      assertNoStructuredCoordVectors(
        parsed,
        0,
        options.allowRamOnlyTainted === true,
        4,
        verifiedLeaves,
      );
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const projections = collectWholeContainerPolyglotProjections(trimmed);
        for (let pi = 0; pi < projections.length; pi++) {
          let projParsed: unknown = undefined;
          try {
            projParsed = JSON.parse(projections[pi]);
          } catch {
            projParsed = undefined;
          }
          if (projParsed !== undefined && projParsed !== null && typeof projParsed === 'object') {
            assertNoDuplicateJsonObjectKeys(projections[pi]);
            assertNoStructuredCoordVectors(
              projParsed,
              0,
              options.allowRamOnlyTainted === true,
              3,
              undefined,
              1,
            );
            if (
              isGenUiSceneRoot(projParsed) &&
              (projParsed as Record<string, unknown>).privacyMode === 'private_redacted'
            ) {
              assertNoPrivateTrilaterationDensity(projParsed as GenUiSceneV1);
            }
          }
        }
      }
      return;
    }
  }
  if (containsRawCoordinateVectorHardened(canonicalJson, 'scene_text')) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate vector detected in text payload.',
    );
  }
  // Inspect embedded JSON objects/arrays/fragments inside top-level non-JSON prose strings (`R55-03`, `R56-01`, `R56-02`, `R57-03`).
  if (hasEmbeddedJsonOrPolyglotHint(canonicalJson)) {
    const groups = buildLeafFragmentGroups(canonicalJson);
    for (let gi = 0; gi < groups.disjointGroups.length; gi++) {
      const group = groups.disjointGroups[gi];
      const spans = group.spans;
      const groupAcc = { numCount: 0, hpCount: 0, spliceCount: 0 };
      for (let si = 0; si < spans.length; si++) {
        let spanParsed: unknown = undefined;
        try {
          spanParsed = JSON.parse(spans[si]);
        } catch {
          spanParsed = undefined;
        }
        if (spanParsed !== undefined && spanParsed !== null && typeof spanParsed === 'object') {
          assertNoDuplicateJsonObjectKeys(spans[si]);
          if (!isGenUiSceneRoot(spanParsed)) {
            assertNoAggregatedNumericSubtree(spanParsed, 0, groupAcc, 1);
          } else if ((spanParsed as Record<string, unknown>).privacyMode === 'private_redacted') {
            assertNoPrivateTrilaterationDensity(spanParsed as GenUiSceneV1);
          }
          assertNoStructuredCoordVectors(
            spanParsed,
            0,
            options.allowRamOnlyTainted === true,
            3,
            undefined,
            1,
          );
        }
      }
      const outsideHp = computeOutsideProseHp(group.source, spans);
      if (outsideHp > 0) {
        groupAcc.hpCount += outsideHp;
        groupAcc.numCount += outsideHp;
        if (groupAcc.hpCount >= 12 || groupAcc.numCount >= 20) {
          throw new RangeError(
            'GENUI_GENOMIC_LEAK_BLOCKED: Aggregated numeric coordinate payload detected across embedded JSON and prose.',
          );
        }
      }
    }
    for (let fi = 0; fi < groups.altSplices.length; fi++) {
      let fragParsed: unknown = undefined;
      try {
        fragParsed = JSON.parse(groups.altSplices[fi]);
      } catch {
        fragParsed = undefined;
      }
      if (fragParsed !== undefined && fragParsed !== null && typeof fragParsed === 'object') {
        assertNoDuplicateJsonObjectKeys(groups.altSplices[fi]);
        assertNoStructuredCoordVectors(
          fragParsed,
          0,
          options.allowRamOnlyTainted === true,
          3,
          undefined,
          1,
        );
        if (
          isGenUiSceneRoot(fragParsed) &&
          (fragParsed as Record<string, unknown>).privacyMode === 'private_redacted'
        ) {
          assertNoPrivateTrilaterationDensity(fragParsed as GenUiSceneV1);
        }
      }
    }
  }
}

export function assertNoGenomicLeak(
  canonicalJson: string,
  options: GenomicLeakCheckOptions = {},
): void {
  assertNoGenomicLeakWithVerifiedLeaves(canonicalJson, options);
}

/**
 * `H3-B-05` Gate B POSIX single-quote shell escaper rendering `$(...)`, backticks, and `$VAR` inert.
 */
export function quotePosixSingle(value: string): string {
  if (typeof value !== 'string') {
    throw new RangeError('quotePosixSingle requires a string value.');
  }
  if (value.includes('\u0000')) {
    throw new RangeError('quotePosixSingle rejects NUL bytes.');
  }
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * `H3-B-05` Gate A coarse distance-band quantizer blocking 25D linear trilateration recovery.
 */
export function formatCoarseDistanceBand(distance: number): GenUiDistanceBand {
  if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) {
    throw new RangeError(`Expected finite non-negative distance, got ${String(distance)}.`);
  }
  const d = normalizeZero(distance);
  if (d < 0.025) return '< 0.025';
  if (d <= 0.05) return '0.025 to 0.050';
  return '> 0.050';
}

/**
 * Quantize a finite non-negative distance to one of three coarse band midpoints
 * (`0.0125`, `0.0375`, `0.075`) so `private_redacted` scenes never leak exact floats.
 */
export function quantizeCoarseDistanceBandMidpoint(distance: number): 0.0125 | 0.0375 | 0.075 {
  const band = formatCoarseDistanceBand(distance);
  if (band === '< 0.025') return 0.0125;
  if (band === '0.025 to 0.050') return 0.0375;
  return 0.075;
}

const PRIVATE_COORD_KEYS: ReadonlySet<string> = new Set([
  'ghostCoords',
  'targetCoords',
  'g25Line',
  'fittedCoords',
]);

/**
 * Strip `ghostCoords`, `targetCoords`, `g25Line`, and `fittedCoords` recursively when
 * `includePrivateCoords === false` (`H3-B-05` Gate A). Fails closed when recursion depth > 16.
 */
export function stripGhostCoords<T>(payload: T, includePrivateCoords = false): T {
  if (includePrivateCoords) return payload;
  const walk = (val: unknown, depth: number): unknown => {
    if (val === null || typeof val !== 'object') {
      return typeof val === 'number' ? normalizeZero(val) : val;
    }
    if (depth > 16) {
      throw new RangeError('GENUI_DEPTH_EXCEEDED: stripGhostCoords maximum recursion depth exceeded.');
    }
    if (Array.isArray(val)) {
      return Object.freeze(val.map(item => walk(item, depth + 1)));
    }
    const out = Object.create(null) as Record<string, unknown>;
    const keys = Object.keys(val as Record<string, unknown>);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (PRIVATE_COORD_KEYS.has(k)) continue;
      out[k] = walk((val as Record<string, unknown>)[k], depth + 1);
    }
    return Object.freeze(out);
  };
  return walk(payload, 0) as T;
}

/**
 * `H3-B-05` Gate B recursive context-block redactor removing private coordinates and hash targets
 * at every nesting depth while escaping Markdown control characters in `targetLabel`.
 */
export function redactAiContextBlock(
  block: Readonly<Record<string, unknown>>,
  includePrivateCoords = false,
): Readonly<Record<string, unknown>> {
  if (block === null || typeof block !== 'object' || Array.isArray(block)) {
    throw new RangeError('redactAiContextBlock requires a plain object.');
  }
  const redactValue = (val: unknown, key: string | null, depth: number): unknown => {
    if (val === null || val === undefined) return val;
    if (typeof val === 'number') return normalizeZero(val);
    if (typeof val === 'string') {
      if (key === 'targetLabel') {
        return val.replace(/[\\`*_{}[\]()#+\-!|<>]/g, '\\$&').slice(0, 120);
      }
      if (!includePrivateCoords) {
        return val.replace(/([#&?])target=[^\s&#]*/gi, '$1target=[redacted]');
      }
      return val;
    }
    if (typeof val !== 'object') return val;
    if (depth > 16) {
      throw new RangeError('GENUI_DEPTH_EXCEEDED: redactAiContextBlock maximum recursion depth exceeded.');
    }
    if (Array.isArray(val)) {
      return Object.freeze(val.map(item => redactValue(item, null, depth + 1)));
    }
    const rec = val as Record<string, unknown>;
    const out = Object.create(null) as Record<string, unknown>;
    const keys = Object.keys(rec);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!includePrivateCoords && (PRIVATE_COORD_KEYS.has(k) || k === 'targetHash')) {
        continue;
      }
      out[k] = redactValue(rec[k], k, depth + 1);
    }
    return Object.freeze(out);
  };
  return redactValue(block, null, 0) as Readonly<Record<string, unknown>>;
}

/** Check whether a string violates M60 balanced terminology standards (with NFKC, escape decoding, & CamelCase awareness). */
export function containsM60ForbiddenTerm(text: string): string | null {
  if (typeof text !== 'string' || text.length === 0) return null;
  const checkRaw = (raw: string): string | null => {
    const normalized = normalizeForConduct(raw);
    // Split CamelCase boundaries so IDs like `fam_FooBar` are scanned accurately too.
    const splitCamel = normalized.replace(/([a-z])([A-Z])/g, '$1 $2');
    const m = M60_FORBIDDEN_RE.exec(splitCamel);
    if (m) return m[0];
    const mFold = M60_FORBIDDEN_RE.exec(foldLeet(splitCamel));
    return mFold ? mFold[0] : null;
  };
  const checkSingle = (raw: string): string | null => {
    const directHit = checkRaw(raw);
    if (directHit !== null) return directHit;
    const norm = normalizeForPrivacyScan(raw);
    const decoded = norm.includes('%') ? normalizeForPrivacyScan(safePercentDecode(norm)) : norm;
    if (decoded !== raw) {
      const pctHit = checkRaw(decoded);
      if (pctHit !== null) return pctHit;
    }
    if (decoded.includes('\\')) {
      const layers = collectDecodedEscapeLayers(decoded);
      for (let li = 0; li < layers.length; li++) {
        const layer = layers[li];
        if (layer !== decoded) {
          const escHit = checkRaw(layer);
          if (escHit !== null) return escHit;
        }
      }
    }
    return null;
  };
  const direct = checkSingle(text);
  if (direct !== null) return direct;
  let nestedHit: string | null = null;
  try {
    visitUnwrappedJsonValues(text, {
      onString: s => {
        const hit = checkSingle(s);
        if (hit !== null) {
          nestedHit = hit;
          return true;
        }
        return false;
      },
    });
  } catch {
    // Fail closed on pathological nested wrapper depth or ambiguous hex-escaped JSON containers (`R48-05`).
    return 'GENUI_PATHOLOGICAL_WRAPPER';
  }
  return nestedHit;
}

function collectStringLeaves(
  value: unknown,
  path: string,
  out: Array<{ readonly path: string; readonly value: string }>,
  depth = 0,
): void {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') {
    out.push({ path, value });
    return;
  }
  if (typeof value !== 'object') return;
  if (depth > 16) {
    throw new RangeError(`GENUI_DEPTH_EXCEEDED: Object depth exceeded 16 at ${path}.`);
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      collectStringLeaves(value[i], `${path}[${i}]`, out, depth + 1);
    }
    return;
  }
  const keys = Object.keys(value as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    out.push({ path: `${path}.$key[${i}]`, value: k });
    collectStringLeaves((value as Record<string, unknown>)[k], `${path}.${k}`, out, depth + 1);
  }
}

export interface ScrubSceneOptions {
  readonly includePrivateCoords?: boolean;
  readonly allowRamOnlyTainted?: boolean;
}

function cloneNullProtoNormalized(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number') return normalizeZero(value);
  if (typeof value !== 'object') return value;
  if (depth > 16) {
    throw new RangeError('GENUI_DEPTH_EXCEEDED: Object depth exceeded 16 during privacy normalization.');
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map(item => cloneNullProtoNormalized(item, depth + 1)));
  }
  const out = Object.create(null) as Record<string, unknown>;
  const keys = Object.keys(value as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = (value as Record<string, unknown>)[k];
    if (v !== undefined) {
      out[k] = cloneNullProtoNormalized(v, depth + 1);
    }
  }
  return Object.freeze(out);
}

function assertNoRawNumericVectorArrays(val: unknown, path: string, depth = 0): void {
  if (val === null || typeof val !== 'object') return;
  if (depth > 16) {
    throw new RangeError(`GENUI_DEPTH_EXCEEDED: Object depth exceeded 16 at ${path}.`);
  }
  if (Array.isArray(val)) {
    let numCount = 0;
    let hpCount = 0;
    for (let i = 0; i < val.length; i++) {
      const cls = classifyScalarNumeric(val[i]);
      if (cls !== null) {
        numCount += 1;
        if (cls === 'hp') hpCount += 1;
      }
    }
    if (numCount >= 20) {
      throw new RangeError(
        `GENUI_GENOMIC_LEAK_BLOCKED: Raw numeric vector array (${numCount} elements) detected at ${path}.`,
      );
    }
    if (numCount >= 12 && hpCount >= 5) {
      throw new RangeError(
        `GENUI_GENOMIC_LEAK_BLOCKED: High-precision numeric vector array detected at ${path}.`,
      );
    }
    for (let i = 0; i < val.length; i++) {
      assertNoRawNumericVectorArrays(val[i], `${path}[${i}]`, depth + 1);
    }
    return;
  }
  const rec = val as Record<string, unknown>;
  const keys = Object.keys(rec);
  for (let i = 0; i < keys.length; i++) {
    assertNoRawNumericVectorArrays(rec[keys[i]], `${path}.${keys[i]}`, depth + 1);
  }
}

const COARSE_DISTANCE_BAND_SET: ReadonlySet<string> = new Set<GenUiDistanceBand>([
  '< 0.025',
  '0.025 to 0.050',
  '> 0.050',
]);

function countHighPrecisionMetricSpansOnDecoded(decoded: string): number {
  if (decoded.length === 0 || COARSE_DISTANCE_BAND_SET.has(decoded)) return 0;
  const cleaned = stripSafeSemvers(stripSafeDois(decoded)).replace(COARSE_BAND_INLINE_RE, ' ');
  let count = 0;
  NUM_SPAN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = NUM_SPAN_RE.exec(cleaned)) !== null) {
    if (HIGH_PREC_FLOAT_RE.test(m[0])) {
      count += 1;
    }
  }
  return count;
}

function countHighPrecisionMetricSpansSingle(text: string): number {
  const preNorm = normalizeForPrivacyScan(text).trim();
  if (preNorm.length === 0 || COARSE_DISTANCE_BAND_SET.has(preNorm)) return 0;
  const decoded = preNorm.includes('%')
    ? normalizeForPrivacyScan(safePercentDecode(preNorm)).trim()
    : preNorm;
  let best = countHighPrecisionMetricSpansOnDecoded(decoded);
  if (decoded.includes('\\')) {
    const layers = collectDecodedEscapeLayers(decoded);
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li].trim();
      if (layer !== decoded) {
        const escCount = countHighPrecisionMetricSpansOnDecoded(layer);
        if (escCount > best) best = escCount;
      }
    }
  }
  if (
    best === 0 &&
    (hasAnyPercentChar(text) || hasAnyBackslashChar(text)) &&
    classifyScalarNumeric(text) === 'hp'
  ) {
    best = 1;
  }
  return best;
}

function countHighPrecisionMetricSpans(
  text: string,
  jsonBudget = 4,
): number {
  let best = countHighPrecisionMetricSpansSingle(text);
  if (jsonBudget <= 0) {
    if (extractJsonCandidate(text) !== null) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested JSON string unwrapping budget exceeded.',
      );
    }
    if (
      hasEmbeddedJsonOrPolyglotHint(text) &&
      buildLeafFragmentSplices(text).length > 0
    ) {
      throw new RangeError(
        'GENUI_DEPTH_EXCEEDED: Nested embedded JSON fragment budget exceeded.',
      );
    }
    return best;
  }
  const trimmed = extractJsonCandidate(text);
  if (trimmed === null) {
    if (hasEmbeddedJsonOrPolyglotHint(text)) {
      const groups = buildLeafFragmentGroups(text);
      for (let gi = 0; gi < groups.disjointGroups.length; gi++) {
        const group = groups.disjointGroups[gi];
        const spans = group.spans;
        let groupSum = 0;
        for (let si = 0; si < spans.length; si++) {
          groupSum += countHighPrecisionMetricSpans(spans[si], jsonBudget - 1);
        }
        groupSum += computeOutsideProseHp(group.source, spans);
        if (groupSum > best) best = groupSum;
      }
      for (let fi = 0; fi < groups.altSplices.length; fi++) {
        const inner = countHighPrecisionMetricSpans(groups.altSplices[fi], jsonBudget - 1);
        if (inner > best) best = inner;
      }
    }
    return best;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return best;
  }
  if (typeof parsed === 'string') {
    if (parsed !== text) {
      const inner = countHighPrecisionMetricSpans(parsed, jsonBudget - 1);
      if (inner > best) best = inner;
    }
    return best;
  }
  if (parsed !== null && typeof parsed === 'object') {
    let parsedTotal = 0;
    const stack: unknown[] = [parsed];
    while (stack.length > 0) {
      const node = stack.pop();
      if (node === null || node === undefined) continue;
      if (typeof node === 'string') {
        parsedTotal += countHighPrecisionMetricSpans(node, jsonBudget - 1);
        continue;
      }
      if (typeof node === 'number' && Number.isFinite(node)) {
        if (HIGH_PREC_FLOAT_RE.test(String(node))) parsedTotal += 1;
        continue;
      }
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
        continue;
      }
      if (typeof node === 'object') {
        const rec = node as Record<string, unknown>;
        const keys = Object.keys(rec);
        for (let i = keys.length - 1; i >= 0; i--) {
          const k = keys[i];
          parsedTotal += countHighPrecisionMetricSpans(k, jsonBudget - 1);
          stack.push(rec[k]);
        }
      }
    }
    if (parsedTotal > best) best = parsedTotal;
    let hasDup = false;
    try {
      assertNoDuplicateJsonObjectKeys(trimmed);
    } catch {
      hasDup = true;
    }
    if (hasDup) {
      let dupTotal = 0;
      const allLits = extractAllRawJsonStringLiterals(trimmed);
      for (let i = 0; i < allLits.length; i++) {
        dupTotal += countHighPrecisionMetricSpans(allLits[i], jsonBudget - 1);
      }
      if (dupTotal > best) best = dupTotal;
    }
  }
  return best;
}

const TRILAT_SEMVER_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[A-Za-z]{2,16}(?:\.(?:0|[1-9]\d{0,2}))?)?$/;
const TRILAT_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const TRILAT_SHA256_RE = /^[0-9a-f]{64}$/i;

function isTrilatExemptRootMeta(key: string, val: unknown): boolean {
  if (key === 'schemaVersion') return val === 'genui.scene.v1';
  if (key === 'engineVersion') return typeof val === 'string' && TRILAT_SEMVER_RE.test(val);
  if (key === 'createdIso') return typeof val === 'string' && TRILAT_ISO_RE.test(val);
  return false;
}

function isTrilatExemptSnapshotMeta(key: string, val: unknown): boolean {
  if (key === 'capturedAtIso') return typeof val === 'string' && TRILAT_ISO_RE.test(val);
  if (key === 'engineVersion') return typeof val === 'string' && TRILAT_SEMVER_RE.test(val);
  if (key === 'sha256') return typeof val === 'string' && TRILAT_SHA256_RE.test(val);
  return false;
}

function isFiniteNumTuple(val: unknown, len: number): boolean {
  if (!Array.isArray(val) || val.length !== len) return false;
  for (let i = 0; i < len; i++) {
    if (typeof val[i] !== 'number' || !Number.isFinite(val[i])) return false;
  }
  return true;
}

function isTrilatExemptNodeField(
  nodeType: string | null,
  parentKey: string,
  propKey: string,
  propVal: unknown,
): boolean {
  if (nodeType === 'PcaMiniPlot' && parentKey === 'points' && (propKey === 'x' || propKey === 'y')) {
    return typeof propVal === 'number' && Number.isFinite(propVal);
  }
  if (nodeType === 'AtlasSnapshot') {
    if (parentKey === 'node' && propKey === 'bounds') {
      if (!isPlainRecord(propVal)) return false;
      const keys = Object.keys(propVal);
      return (
        keys.length === 4 &&
        typeof propVal.minLon === 'number' &&
        Number.isFinite(propVal.minLon) &&
        typeof propVal.maxLon === 'number' &&
        Number.isFinite(propVal.maxLon) &&
        typeof propVal.minLat === 'number' &&
        Number.isFinite(propVal.minLat) &&
        typeof propVal.maxLat === 'number' &&
        Number.isFinite(propVal.maxLat)
      );
    }
    if (parentKey === 'markers' && (propKey === 'lon' || propKey === 'lat')) {
      return typeof propVal === 'number' && Number.isFinite(propVal);
    }
  }
  if (
    nodeType === 'LineageStoryboard' &&
    parentKey === 'arrows' &&
    (propKey === 'p0' || propKey === 'p1' || propKey === 'p2' || propKey === 'p3')
  ) {
    return isFiniteNumTuple(propVal, 2);
  }
  if (nodeType === 'AdmixtureBar' && parentKey === 'node' && propKey === 'fitDistance') {
    return propVal === 0.0125 || propVal === 0.0375 || propVal === 0.075;
  }
  return false;
}

function assertNoPrivateTrilaterationDensity(scene: GenUiSceneV1): void {
  let highPrecMetricCount = 0;
  const addCount = (delta: number): void => {
    if (delta <= 0) return;
    highPrecMetricCount += delta;
    if (highPrecMetricCount >= 12) {
      throw new RangeError(
        'GENUI_GENOMIC_LEAK_BLOCKED: High-precision distance/metric density (>= 12 entries) blocked in private_redacted mode to prevent H3-B-05 25D trilateration.',
      );
    }
  };

  const walkAny = (val: unknown, nodeType: string | null, parentKey: string, depth: number): void => {
    if (val === null || val === undefined) return;
    if (typeof val === 'string') {
      addCount(countHighPrecisionMetricSpans(val));
      return;
    }
    if (typeof val === 'number') {
      if (Number.isFinite(val) && HIGH_PREC_FLOAT_RE.test(String(val))) {
        addCount(1);
      }
      return;
    }
    if (typeof val !== 'object') return;
    if (depth > 16) {
      throw new RangeError('GENUI_DEPTH_EXCEEDED: Object depth exceeded 16 during trilateration density scan.');
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        walkAny(val[i], nodeType, parentKey, depth + 1);
      }
      return;
    }
    const rec = val as Record<string, unknown>;
    const keys = Object.keys(rec);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (depth === 0 && parentKey === 'root' && isTrilatExemptRootMeta(k, rec[k])) continue;
      if (depth === 1 && parentKey === 'frozenSnapshot' && isTrilatExemptSnapshotMeta(k, rec[k])) continue;
      if (isTrilatExemptNodeField(nodeType, parentKey, k, rec[k])) continue;
      addCount(countHighPrecisionMetricSpans(k));
      if (depth === 0 && parentKey === 'root' && k === 'nodes' && Array.isArray(rec[k])) {
        const nodesArr = rec[k] as unknown[];
        for (let ni = 0; ni < nodesArr.length; ni++) {
          const item = nodesArr[ni];
          const nType =
            item !== null && typeof item === 'object' && !Array.isArray(item) && typeof (item as Record<string, unknown>).type === 'string'
              ? ((item as Record<string, unknown>).type as string)
              : null;
          walkAny(item, nType, 'node', depth + 1);
        }
      } else {
        walkAny(rec[k], nodeType, k, depth + 1);
      }
    }
  };

  walkAny(scene, null, 'root', 0);
}

/**
 * Enforce all privacy firewall gates across a `GenUiSceneV1`:
 * - Scans every string leaf and object key for embargoed DOIs, raw coordinate vectors, and DTC/SNP leaks
 * - Quantizes `AdmixtureBar` distances and enforces `H3-B-05` cross-cell trilateration ceilings in `private_redacted` mode
 * - Scans every numeric array for raw 25D / high-precision coordinate vectors
 * - Redacts locked sensitive `RsidExplorerCard` summaries when `includePrivateCoords === false`
 * - Executes synchronous `assertNoGenomicLeak` on canonical JSON
 * - Normalizes `-0`, preserves null-prototype records, and deep-freezes the resulting scene.
 */
export function scrubSceneForPrivacy(
  scene: GenUiSceneV1,
  options: ScrubSceneOptions = {},
): GenUiSceneV1 {
  if (scene === null || typeof scene !== 'object' || Array.isArray(scene)) {
    throw new RangeError('scrubSceneForPrivacy requires a GenUiSceneV1 object.');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('scrubSceneForPrivacy options must be a plain object.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const effectivePrivacyMode: 'private_redacted' | 'public_reference' = includePrivateCoords
    ? scene.privacyMode
    : scene.privacyMode === 'public_reference'
      ? 'public_reference'
      : 'private_redacted';

  const nodes: GenUiNodeV1[] = scene.nodes.map(node => {
    if (!includePrivateCoords && node.type === 'RsidExplorerCard' && node.sensitiveLocked) {
      return {
        ...node,
        summary: 'Consent-gated reference summary redacted in default non-clinical privacy mode.',
      };
    }
    if (!includePrivateCoords && effectivePrivacyMode === 'private_redacted' && node.type === 'AdmixtureBar') {
      const band = node.fitDistanceBand ?? formatCoarseDistanceBand(node.fitDistance);
      const quantDist =
        band === '< 0.025' ? 0.0125 : band === '0.025 to 0.050' ? 0.0375 : 0.075;
      const outAdmix: AdmixtureBarNode = {
        ...node,
        fitDistance: quantDist,
        fitDistanceBand: band,
      };
      return outAdmix;
    }
    return node;
  });

  const scrubbedRaw: GenUiSceneV1 = {
    ...scene,
    privacyMode: effectivePrivacyMode,
    nodes,
  };
  const scrubbed = cloneNullProtoNormalized(scrubbedRaw) as GenUiSceneV1;

  const leaves: Array<{ readonly path: string; readonly value: string }> = [];
  collectStringLeaves(scrubbed, 'scene', leaves);
  const checkedDoiLeaves = new Set<string>();
  const checkedPrivacyLeaves = new Set<string>();
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    if (!checkedDoiLeaves.has(leaf.value)) {
      if (containsEmbargoedDoi(leaf.value)) {
        throw new RangeError(
          `GENUI_EMBARGOED_DOI: Embargoed DOI detected at ${leaf.path}.`,
        );
      }
      checkedDoiLeaves.add(leaf.value);
    }
    if (!checkedPrivacyLeaves.has(leaf.value)) {
      // Raw DTC/SNP genotype rows, personal files, and RAM taint flags are ALWAYS blocked even when includePrivateCoords === true.
      assertNoRawDtcOrSnpLeak(leaf.value, options.allowRamOnlyTainted === true);
      if (!includePrivateCoords) {
        if (containsRawCoordinateVectorHardened(leaf.value, 'scene_text')) {
          throw new RangeError(
            `GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate vector detected at ${leaf.path}.`,
          );
        }
        assertNoGenomicLeak(leaf.value, { allowRamOnlyTainted: options.allowRamOnlyTainted === true });
      }
      checkedPrivacyLeaves.add(leaf.value);
    }
  }
  if (!includePrivateCoords) {
    assertNoRawNumericVectorArrays(scrubbed, 'scene');
    assertNoStructuredCoordVectors(
      scrubbed,
      0,
      options.allowRamOnlyTainted === true,
      4,
      checkedPrivacyLeaves,
    );
    if (scrubbed.privacyMode === 'private_redacted') {
      assertNoPrivateTrilaterationDensity(scrubbed);
    }
  }

  const canonical = JSON.stringify(scrubbed);
  if (!includePrivateCoords) {
    assertNoGenomicLeakWithVerifiedLeaves(
      canonical,
      { allowRamOnlyTainted: options.allowRamOnlyTainted },
      checkedPrivacyLeaves,
    );
  } else {
    assertNoRawDtcOrSnpLeak(canonical, options.allowRamOnlyTainted === true);
  }

  return deepFreeze(scrubbed);
}

export type GenUiConductSeverity = 'block' | 'warn';

export interface GenUiConductFinding {
  readonly code:
    | 'AUTHOR_IMPERSONATION'
    | 'M60_TERMINOLOGY_VIOLATION'
    | 'BIOLOGICAL_DETERMINISM_BLOCK'
    | 'ABUSIVE_TOKEN_BLOCK'
    | 'EMBARGOED_DOI_BLOCK'
    | 'INTERPRETIVE_OVERCLAIM_WARN';
  readonly severity: GenUiConductSeverity;
  readonly path: string;
  readonly detail: string;
}

export interface GenUiConductAuditResult {
  readonly ok: boolean;
  readonly status: 'pass' | 'warn' | 'block';
  readonly findings: readonly GenUiConductFinding[];
}

const ALLOWED_AFRICA_PRESET_IDS: ReadonlySet<string> = new Set([
  'sub_saharan_africa_bronze',
  'sub_saharan_africa_iron_age',
  'sub_saharan_africa_migration',
  'sub_saharan_africa_medieval',
  'sub_saharan_africa_ancient',
]);

/**
 * Pure-TS editorial conduct & M60 balanced terminology gate (`U081` + `M60`).
 * Normalizes NFKC + zero-width/bidi + Cyrillic/Greek confusables + leetspeak, blocks
 * owner impersonation (`AUTHOR_IMPERSONATION`), M60 violations, and supremacist patterns.
 */
export function auditGenUiConduct(scene: GenUiSceneV1): GenUiConductAuditResult {
  if (scene === null || typeof scene !== 'object' || Array.isArray(scene)) {
    throw new RangeError('auditGenUiConduct requires a GenUiSceneV1 object.');
  }
  const findings: GenUiConductFinding[] = [];

  const agentNameRaw = scene.attribution?.agentName ?? '';
  const agentRuntimeRaw = scene.attribution?.agentRuntime ?? '';
  const pushConductText = (arr: string[], raw: string): void => {
    arr.push(raw);
    const norm = normalizeForPrivacyScan(raw);
    const decoded = norm.includes('%') ? normalizeForPrivacyScan(safePercentDecode(norm)) : norm;
    if (decoded !== raw) arr.push(decoded);
    if (decoded.includes('\\')) {
      const layers = collectDecodedEscapeLayers(decoded);
      for (let li = 0; li < layers.length; li++) {
        const layer = layers[li];
        if (layer !== decoded && layer !== raw) arr.push(layer);
      }
    }
  };
  const agentCandidates: string[] = [];
  pushConductText(agentCandidates, `${agentNameRaw} ${agentRuntimeRaw}`);
  let agentWrapperBlocked = false;
  try {
    visitUnwrappedJsonValues(agentNameRaw, { onString: s => { pushConductText(agentCandidates, s); } });
    visitUnwrappedJsonValues(agentRuntimeRaw, { onString: s => { pushConductText(agentCandidates, s); } });
  } catch {
    agentWrapperBlocked = true;
  }
  if (agentWrapperBlocked) {
    findings.push(
      Object.freeze({
        code: 'AUTHOR_IMPERSONATION',
        severity: 'block',
        path: 'scene.attribution.agentName',
        detail: 'Pathological nested wrapper or ambiguous escaped JSON blocked in attribution.',
      }),
    );
  } else {
    for (let ai = 0; ai < agentCandidates.length; ai++) {
      const normAgent = normalizeForConduct(agentCandidates[ai]);
      if (AUTHOR_IMPERSONATION_RE.test(normAgent) || AUTHOR_IMPERSONATION_RE.test(foldLeet(normAgent))) {
        findings.push(
          Object.freeze({
            code: 'AUTHOR_IMPERSONATION',
            severity: 'block',
            path: 'scene.attribution.agentName',
            detail: 'Attribution agentName must not impersonate the site author or claim official endorsement.',
          }),
        );
        break;
      }
    }
  }

  const leaves: Array<{ readonly path: string; readonly value: string }> = [];
  collectStringLeaves(scene, 'scene', leaves);
  const embargoResultByLeaf = new Map<string, boolean>();
  const isLeafEmbargoed = (val: string): boolean => {
    const cached = embargoResultByLeaf.get(val);
    if (cached !== undefined) return cached;
    const hit = containsEmbargoedDoi(val);
    embargoResultByLeaf.set(val, hit);
    return hit;
  };

  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    // Exempt ONLY verified machine scope/preset identifiers in machine fields.
    const isMachineScopeField =
      ((leaf.path.endsWith('.region') || leaf.path.endsWith('.sourceKind')) &&
        leaf.value === 'sub_saharan_africa') ||
      (leaf.path.endsWith('.presetId') && ALLOWED_AFRICA_PRESET_IDS.has(leaf.value));

    if (!isMachineScopeField) {
      const m60Hit = containsM60ForbiddenTerm(leaf.value);
      if (m60Hit !== null) {
        findings.push(
          Object.freeze({
            code: 'M60_TERMINOLOGY_VIOLATION',
            severity: 'block',
            path: leaf.path,
            detail: `Disallowed M60 terminology token detected at ${leaf.path}.`,
          }),
        );
      }
    }

    const conductCandidates: string[] = [];
    pushConductText(conductCandidates, leaf.value);
    try {
      visitUnwrappedJsonValues(leaf.value, { onString: s => { pushConductText(conductCandidates, s); } });
    } catch {
      // Fail-closed embargo/M60 checks below already record blocking findings for pathological wrappers (`R48-05`).
    }

    let bioHit = false;
    let abusiveHit = false;
    let overclaimHit = false;
    for (let ci = 0; ci < conductCandidates.length; ci++) {
      const norm = normalizeForConduct(conductCandidates[ci]);
      const folded = foldLeet(norm);
      if (!bioHit && (BIO_DETERMINISM_BLOCK_RE.test(norm) || BIO_DETERMINISM_BLOCK_RE.test(folded))) {
        bioHit = true;
      }
      if (!abusiveHit) {
        const words = folded.split(/[^a-z0-9]+/).filter(w => w.length >= 4);
        for (let w = 0; w < words.length; w++) {
          if (BLOCKED_TOKEN_DIGESTS.has(fnv1a32(CONDUCT_SALT + words[w]))) {
            abusiveHit = true;
            break;
          }
        }
      }
      if (!overclaimHit && (OVERCLAIM_WARN_RE.test(norm) || OVERCLAIM_WARN_RE.test(folded))) {
        overclaimHit = true;
      }
      if (bioHit && abusiveHit && overclaimHit) break;
    }

    if (bioHit) {
      findings.push(
        Object.freeze({
          code: 'BIOLOGICAL_DETERMINISM_BLOCK',
          severity: 'block',
          path: leaf.path,
          detail: `Biological-determinist or supremacist framing blocked at ${leaf.path}.`,
        }),
      );
    }

    if (abusiveHit) {
      findings.push(
        Object.freeze({
          code: 'ABUSIVE_TOKEN_BLOCK',
          severity: 'block',
          path: leaf.path,
          detail: `Conduct-prohibited token blocked at ${leaf.path}.`,
        }),
      );
    }

    if (overclaimHit) {
      findings.push(
        Object.freeze({
          code: 'INTERPRETIVE_OVERCLAIM_WARN',
          severity: 'warn',
          path: leaf.path,
          detail: `Overclaiming ancestry phrasing flagged for caveat notice at ${leaf.path}.`,
        }),
      );
    }

    if (isLeafEmbargoed(leaf.value)) {
      findings.push(
        Object.freeze({
          code: 'EMBARGOED_DOI_BLOCK',
          severity: 'block',
          path: leaf.path,
          detail: `Embargoed DOI blocked at ${leaf.path}.`,
        }),
      );
    }
  }

  const hasBlock = findings.some(f => f.severity === 'block');
  const hasWarn = findings.some(f => f.severity === 'warn');
  return Object.freeze({
    ok: !hasBlock,
    status: hasBlock ? 'block' : hasWarn ? 'warn' : 'pass',
    findings: Object.freeze(findings),
  });
}
