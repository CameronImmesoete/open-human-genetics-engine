/**
 * Fail-closed GenUI Privacy Firewall, `H3-B-05` / `H3-B-06` / `H7-B-01` / Gate D defenses,
 * POSIX shell escaping, M60 balanced terminology guard, and editorial conduct auditor (`./genui/privacy`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

import { deepFreeze, normalizeZero, type GenUiNodeV1, type GenUiSceneV1 } from './schema.js';

const DOI_RE = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g;
const SEMVER_RE = /\bv?\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?\b/g;
const HIGH_PREC_FLOAT_RE = /^[+-]?(?:\d+\.\d{3,}|\.\d{3,}|\d+(?:\.\d*)?e[+-]?\d+)$/i;
const ANY_STANDALONE_NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const SHORT_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,7}$/;
const KEYED_COORD_PAIR_RE =
  /["']?(?:c|pc|dim|coord|v|g)_?\d{1,2}["']?\s*:\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi;

const FORBIDDEN_GENOMIC_KEY_RE =
  /"(?:panelGenotypes|rawGenome|parsedGenome|ydnaEvidence|traitCalls|paintedChromosomes|duoPhasing|sharedSegments|kingKinship|ghostCoords|targetCoords|g25Line|userGenotype|calledGenotype|diploidCall)"\s*:/i;
const DTC_HEADER_RE =
  /\b(?:23andMe|AncestryDNA|MyHeritage|FamilyTreeDNA)\b[\s\S]{0,400}\b(?:rsid|chromosome|position|allele1)\b/i;
const DTC_FOUR_COL_ROW_RE =
  /(?:\\?")?\brs\d{4,12}(?:\\?")?(?:[\t,]|\\t)\s*(?:\\?")?(?:[1-9]|1\d|2[0-6]|X|Y|MT)(?:\\?")?(?:[\t,]|\\t)\s*(?:\\?")?\d+(?:\\?")?(?:[\t,]|\\t)\s*(?:\\?")?(?:[ACGT]{1,2}|--)(?:\\?")?(?=$|[\s"',;)\]}]|\\[nrt])/i;
const PERSONAL_GENOTYPE_FIELD_RE =
  /"genotype"\s*:\s*"(?:[ACGT]{1,2}|[ACGT]\/[ACGT]|--)"/i;
const INLINE_RSID_GENOTYPE_PAIR_RE =
  /\brs\d{4,12}"?\s*(?:[:=\t,]|\\t)\s*"?(?:[ACGT]{2}|[ACGT]\/[ACGT]|--)(?=$|[\s"',;)\]}]|\\[nrt])/gi;
const CHROM_INTERVAL_RE = /\bchr(?:[1-9]|1\d|2[0-2]|X|Y):?\s*\d{5,9}\s*-\s*\d{5,9}\b/i;
const DTC_FILENAME_RE =
  /(?:^|[\s"'/\\])(?:genome_[A-Za-z0-9._-]{1,80}\.(?:txt|csv|tsv|zip)|23andme[A-Za-z0-9._-]*\.(?:txt|zip)|AncestryDNA[A-Za-z0-9._-]*\.(?:txt|csv|zip))/i;
const FORBIDDEN_SNP_KEY_RE =
  /"(?:panelGenotypes|rawGenome|parsedGenome|ydnaEvidence|traitCalls|paintedChromosomes|duoPhasing|sharedSegments|kingKinship|userGenotype|calledGenotype|diploidCall)"\s*:/i;
const JSON_NUMERIC_ARRAY_RE =
  /\[\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?){11,}\s*\]/gi;
const RAM_TAINTED_TRUE_RE = /"ramOnlyTainted"\s*:\s*true\b/;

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

const ZERO_WIDTH_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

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
  const nfkc = raw.normalize('NFKC').replace(ZERO_WIDTH_BIDI_RE, '');
  let out = '';
  for (let i = 0; i < nfkc.length; i++) {
    const ch = nfkc[i];
    out += Object.hasOwn(CONFUSABLE_MAP, ch) ? CONFUSABLE_MAP[ch] : ch;
  }
  return out;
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

function safePercentDecode(raw: string): string {
  let cur = raw;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      cur = next;
    } catch {
      break;
    }
  }
  return cur;
}

function stripSafeDois(input: string): string {
  return input.replace(DOI_RE, match => {
    if (match.length > 96) return match;
    const slash = match.indexOf('/');
    const suffix = slash >= 0 ? match.slice(slash + 1) : '';
    const segs = suffix.split(/[;/:(),]+/).filter(Boolean);
    let hpCount = 0;
    let numCount = 0;
    for (let i = 0; i < segs.length; i++) {
      if (HIGH_PREC_FLOAT_RE.test(segs[i])) hpCount += 1;
      if (ANY_STANDALONE_NUM_RE.test(segs[i])) numCount += 1;
    }
    if (hpCount >= 1 || numCount >= 2) return match;
    return ' ';
  });
}

/**
 * Unified `H7-B-01` + `H5-B-20` + `H8-A-12` delimiter-bounded raw 25D coordinate vector detector.
 * Zero false positives on multi-clade filters, overlay weights, fit/AF percentages, DOIs, and semvers;
 * blocks all 6 `H3-B-06` delimiter forms, percent-encoded vectors, keyed integer maps, and numeric dumps.
 */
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

  const decoded = value.includes('%') ? safePercentDecode(value) : value;
  const cleaned = stripSafeDois(decoded).replace(SEMVER_RE, ' ');

  // Rule C: Block hostile keyed coordinate maps (e.g. {"c1":1290,"c2":1330,"c3":610,"c4":470,"c5":400})
  KEYED_COORD_PAIR_RE.lastIndex = 0;
  const keyedMatches = cleaned.match(KEYED_COORD_PAIR_RE);
  if (keyedMatches && keyedMatches.length >= 5) return true;

  const tokens = cleaned.split(/[\s,;|/:()[\]"{}=]+/).filter(Boolean);
  const expanded: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const m = /^[A-Za-z][A-Za-z0-9-]{0,23}_([+-]?(?:\d+\.\d{3,}|\.\d{3,}))$/.exec(tok);
    expanded.push(m ? m[1] : tok);
  }

  // Rule A: Delimiter-bounded high-precision decimal/scientific runs (>= 3 fractional digits, key-tolerant)
  const minHighPrec = mode === 'url_param' ? 5 : 8;
  let hpRun = 0;
  let nonKeyGap = 0;
  for (let i = 0; i < expanded.length; i++) {
    const tok = expanded[i];
    if (HIGH_PREC_FLOAT_RE.test(tok)) {
      hpRun += 1;
      nonKeyGap = 0;
      if (hpRun >= minHighPrec) return true;
    } else if (SHORT_KEY_RE.test(tok) && hpRun > 0 && nonKeyGap === 0) {
      nonKeyGap = 1;
    } else {
      hpRun = 0;
      nonKeyGap = 0;
    }
  }

  // Rule B: >= 12 consecutive standalone numbers of any precision without intervening prose
  let numRun = 0;
  for (let i = 0; i < expanded.length; i++) {
    if (ANY_STANDALONE_NUM_RE.test(expanded[i])) {
      numRun += 1;
      if (numRun >= 12) return true;
    } else {
      numRun = 0;
    }
  }

  return false;
}

export interface GenomicLeakCheckOptions {
  readonly allowRamOnlyTainted?: boolean;
}

function assertNoRawDtcOrSnpLeak(
  text: string,
  allowRamOnlyTainted: boolean,
): void {
  if (!allowRamOnlyTainted && RAM_TAINTED_TRUE_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: RAM-only tainted dropzone scene cannot be exported or shared.',
    );
  }
  if (FORBIDDEN_SNP_KEY_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden personal SNP or genomic key detected.',
    );
  }
  if (DTC_HEADER_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Direct-to-consumer raw genome file header detected.',
    );
  }
  if (DTC_FOUR_COL_ROW_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Raw 4-column DTC genotype row detected.',
    );
  }
  if (PERSONAL_GENOTYPE_FIELD_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal diploid genotype call detected.',
    );
  }
  INLINE_RSID_GENOTYPE_PAIR_RE.lastIndex = 0;
  const rsidPairs = text.match(INLINE_RSID_GENOTYPE_PAIR_RE);
  if (rsidPairs && rsidPairs.length >= 2) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Multiple personal rsID genotype pairs detected.',
    );
  }
  if (CHROM_INTERVAL_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal chromosome basepair interval detected.',
    );
  }
  if (DTC_FILENAME_RE.test(text)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Personal DTC microarray filename detected.',
    );
  }
}

/**
 * Gate D synchronous privacy firewall (`Lin et al. 2004`, `Gymrek et al. 2013`, `H8-A-12`).
 * Blocks raw private SNP calls, DTC rows/headers/filenames, chromosome intervals, forbidden
 * structural keys (`ghostCoords`, `targetCoords`, `g25Line`, `panelGenotypes`), raw 25D arrays,
 * and `ramOnlyTainted: true` payloads while allowing public `RsidExplorerCard` ref/alt prose.
 */
export function assertNoGenomicLeak(
  canonicalJson: string,
  options: GenomicLeakCheckOptions = {},
): void {
  if (typeof canonicalJson !== 'string') {
    throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: canonicalJson must be a string.');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('GENUI_GENOMIC_LEAK_BLOCKED: options must be a plain object.');
  }
  assertNoRawDtcOrSnpLeak(canonicalJson, options.allowRamOnlyTainted === true);
  if (FORBIDDEN_GENOMIC_KEY_RE.test(canonicalJson)) {
    throw new RangeError(
      'GENUI_GENOMIC_LEAK_BLOCKED: Forbidden private genomic or 25D coordinate key detected.',
    );
  }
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
export function formatCoarseDistanceBand(distance: number): '< 0.025' | '0.025 to 0.050' | '> 0.050' {
  if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) {
    throw new RangeError(`Expected finite non-negative distance, got ${String(distance)}.`);
  }
  const d = normalizeZero(distance);
  if (d < 0.025) return '< 0.025';
  if (d <= 0.05) return '0.025 to 0.050';
  return '> 0.050';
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
      if (!includePrivateCoords && val.includes('#target=')) {
        return val.replace(/#target=[^\s&#]*/gi, '#target=[redacted]');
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

/** Check whether a string violates M60 balanced terminology standards (with NFKC & CamelCase awareness). */
export function containsM60ForbiddenTerm(text: string): string | null {
  if (typeof text !== 'string' || text.length === 0) return null;
  const normalized = normalizeForConduct(text);
  // Split CamelCase boundaries so IDs like `fam_FooBar` are scanned accurately too.
  const splitCamel = normalized.replace(/([a-z])([A-Z])/g, '$1 $2');
  const m = M60_FORBIDDEN_RE.exec(splitCamel);
  if (m) return m[0];
  const mFold = M60_FORBIDDEN_RE.exec(foldLeet(splitCamel));
  return mFold ? mFold[0] : null;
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
    if (val.length >= 12 && val.every(item => typeof item === 'number' && Number.isFinite(item))) {
      if (val.length >= 20) {
        throw new RangeError(
          `GENUI_GENOMIC_LEAK_BLOCKED: Raw numeric vector array (${val.length} elements) detected at ${path}.`,
        );
      }
      let hp = 0;
      for (let i = 0; i < val.length; i++) {
        if (HIGH_PREC_FLOAT_RE.test(String(val[i]))) hp += 1;
      }
      if (hp >= 5) {
        throw new RangeError(
          `GENUI_GENOMIC_LEAK_BLOCKED: High-precision numeric vector array detected at ${path}.`,
        );
      }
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

/**
 * Enforce all privacy firewall gates across a `GenUiSceneV1`:
 * - Scans every string leaf with `containsRawCoordinateVectorHardened(leaf, 'scene_text')` and `assertNoGenomicLeak`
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

  const nodes: GenUiNodeV1[] = scene.nodes.map(node => {
    if (!includePrivateCoords && node.type === 'RsidExplorerCard' && node.sensitiveLocked) {
      return {
        ...node,
        summary: 'Consent-gated reference summary redacted in default non-clinical privacy mode.',
      };
    }
    return node;
  });

  const scrubbedRaw: GenUiSceneV1 = {
    ...scene,
    privacyMode: includePrivateCoords ? scene.privacyMode : scene.privacyMode === 'public_reference' ? 'public_reference' : 'private_redacted',
    nodes,
  };
  const scrubbed = cloneNullProtoNormalized(scrubbedRaw) as GenUiSceneV1;

  const leaves: Array<{ readonly path: string; readonly value: string }> = [];
  collectStringLeaves(scrubbed, 'scene', leaves);
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    // Raw DTC/SNP genotype rows and personal files are ALWAYS blocked even when includePrivateCoords === true.
    assertNoRawDtcOrSnpLeak(leaf.value, true);
    if (!includePrivateCoords) {
      if (containsRawCoordinateVectorHardened(leaf.value, 'scene_text')) {
        throw new RangeError(
          `GENUI_GENOMIC_LEAK_BLOCKED: Raw coordinate vector detected at ${leaf.path}.`,
        );
      }
      assertNoGenomicLeak(leaf.value, { allowRamOnlyTainted: true });
    }
  }
  if (!includePrivateCoords) {
    assertNoRawNumericVectorArrays(scrubbed, 'scene');
  }

  const canonical = JSON.stringify(scrubbed);
  if (!includePrivateCoords) {
    assertNoGenomicLeak(canonical, { allowRamOnlyTainted: options.allowRamOnlyTainted });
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

  const agentIdentity = `${scene.attribution?.agentName ?? ''} ${scene.attribution?.agentRuntime ?? ''}`;
  const normAgent = normalizeForConduct(agentIdentity);
  if (AUTHOR_IMPERSONATION_RE.test(normAgent) || AUTHOR_IMPERSONATION_RE.test(foldLeet(normAgent))) {
    findings.push(
      Object.freeze({
        code: 'AUTHOR_IMPERSONATION',
        severity: 'block',
        path: 'scene.attribution.agentName',
        detail: 'Attribution agentName must not impersonate the site author or claim official endorsement.',
      }),
    );
  }

  const leaves: Array<{ readonly path: string; readonly value: string }> = [];
  collectStringLeaves(scene, 'scene', leaves);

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

    const norm = normalizeForConduct(leaf.value);
    const folded = foldLeet(norm);
    if (BIO_DETERMINISM_BLOCK_RE.test(norm) || BIO_DETERMINISM_BLOCK_RE.test(folded)) {
      findings.push(
        Object.freeze({
          code: 'BIOLOGICAL_DETERMINISM_BLOCK',
          severity: 'block',
          path: leaf.path,
          detail: `Biological-determinist or supremacist framing blocked at ${leaf.path}.`,
        }),
      );
    }

    const words = folded.split(/[^a-z0-9]+/).filter(w => w.length >= 4);
    for (let w = 0; w < words.length; w++) {
      if (BLOCKED_TOKEN_DIGESTS.has(fnv1a32(CONDUCT_SALT + words[w]))) {
        findings.push(
          Object.freeze({
            code: 'ABUSIVE_TOKEN_BLOCK',
            severity: 'block',
            path: leaf.path,
            detail: `Conduct-prohibited token blocked at ${leaf.path}.`,
          }),
        );
        break;
      }
    }

    if (OVERCLAIM_WARN_RE.test(norm) || OVERCLAIM_WARN_RE.test(folded)) {
      findings.push(
        Object.freeze({
          code: 'INTERPRETIVE_OVERCLAIM_WARN',
          severity: 'warn',
          path: leaf.path,
          detail: `Overclaiming ancestry phrasing flagged for caveat notice at ${leaf.path}.`,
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
