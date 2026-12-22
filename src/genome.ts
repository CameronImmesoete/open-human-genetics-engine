import type {
  ChromosomePaintingResult,
  ContinentalAncestryId,
  FullGenomeAnalysisResult,
  GenomeYdnaScanResult,
  PaintedChromosome,
  PaintedChromosomeSegment,
  ParsedRawGenome,
  RawGenomeVendor,
  TraitCallResult,
  TraitCategoryId,
  YdnaSnpEvidence,
} from './types.js';
import {
  AIM_PANEL,
  CONTINENTAL_ANCESTRY_META,
  CONTINENTAL_ANCESTRY_ORDER,
  GENOME_PRIVACY_DISCLAIMER,
  GRCh37_CHROMOSOMES,
  TRAIT_PARENT_DOMAIN_ORDER,
  TRAIT_SCIENTIFIC_LIMITATION_NOTES,
  TRAIT_SUBGROUP_ORDER_BY_DOMAIN,
  TRAITS_CATALOG,
  TRAITS_NON_MEDICAL_DISCLAIMER,
  YDNA_SNP_PANEL,
  type AimMarkerDefinition,
  type TraitLimitationNote,
  type TraitMarker,
  type TraitParentDomain,
} from './traitsCatalog.js';
import { getHaplogroupEntry } from './haplogroups.js';

/** Enriched trait call preserving all legacy TraitCallResult fields plus hierarchical domain and notable metadata. */
export interface TraitCall extends TraitCallResult {
  readonly parentDomain: TraitParentDomain;
  readonly traitSubgroup: string;
  readonly isNotable: boolean;
  readonly notableReason: string;
  readonly isPalindromic?: boolean;
  readonly polygenicCaveat?: string;
}

export interface GroupedTraitSubgroup {
  readonly traitSubgroup: string;
  readonly parentDomain: TraitParentDomain;
  readonly notableCount: number;
  readonly totalCount: number;
  readonly notableCalls: readonly TraitCall[];
  readonly typicalCalls: readonly TraitCall[];
  readonly calls: readonly TraitCall[];
  readonly limitationNotes: readonly TraitLimitationNote[];
}

export interface GroupedTraitDomain {
  readonly parentDomain: TraitParentDomain;
  readonly notableCount: number;
  readonly totalCount: number;
  readonly subgroups: readonly GroupedTraitSubgroup[];
}

export interface TraitHierarchySummary {
  readonly totalCalled: number;
  readonly totalNotable: number;
  readonly totalTypical: number;
  readonly domains: readonly GroupedTraitDomain[];
}

export interface FullGenomeAnalysisWithTraits extends FullGenomeAnalysisResult {
  readonly traits: readonly TraitCall[];
}

/** Hard cap on scanned lines so malformed or oversized files finish in bounded time. */
export const MAX_GENOME_LINES = 1_500_000;

export type SyntheticDemoProfile =
  | 'nw_european_m223'
  | 'balkan_ev13'
  | 'admixed_eur_eas'
  | 'admixed_eur_afr';

/** Union of all rsIDs retained in RAM during raw genome streaming. */
export const ALL_PANEL_RSIDS: ReadonlySet<string> = new Set<string>([
  ...AIM_PANEL.map(m => m.rsid),
  ...YDNA_SNP_PANEL.map(m => m.rsid),
  ...TRAITS_CATALOG.map(m => m.rsid),
]);

const PANEL_RSID_BY_NUM: ReadonlyMap<number, string> = (() => {
  const byNum = new Map<number, string>();
  for (const rsid of ALL_PANEL_RSIDS) {
    if (rsid.length > 2 && rsid.startsWith('rs')) {
      const n = Number(rsid.slice(2));
      if (Number.isSafeInteger(n) && n > 0) byNum.set(n, rsid);
    }
  }
  return byNum;
})();

const PANEL_RSID_FILTER = (() => {
  const table = new Uint8Array(4096);
  for (const num of PANEL_RSID_BY_NUM.keys()) {
    table[num & 4095] = 1;
  }
  return table;
})();

const CHROM_GEOMETRY_BY_NUM: ReadonlyMap<number, { readonly lengthBp: number; readonly centromereBp: number }> =
  new Map(GRCh37_CHROMOSOMES.map(g => [g.chrom, g]));

const AIM_BY_CHROM: ReadonlyMap<number, readonly AimMarkerDefinition[]> = (() => {
  const grouped = new Map<number, AimMarkerDefinition[]>();
  for (let c = 1; c <= 22; c++) grouped.set(c, []);
  for (const marker of AIM_PANEL) {
    const bucket = grouped.get(marker.chrom);
    if (bucket) bucket.push(marker);
  }
  for (const bucket of grouped.values()) {
    bucket.sort((a, b) => a.posHg19 - b.posHg19);
  }
  return grouped;
})();

const CATEGORY_SORT_ORDER: Readonly<Record<TraitCategoryId, number>> = {
  physical: 0,
  nutrition_fitness: 1,
  sleep_neuro: 2,
  pharmacogenomics: 3,
  health_awareness: 4,
};

const IMPACT_SORT_ORDER: Readonly<Record<'elevated' | 'notable' | 'typical', number>> = {
  elevated: 0,
  notable: 1,
  typical: 2,
};

const RECOMBINATION_SCALE_BP = 25_000_000;
const EM_PRIOR_FLOOR = 0.005;
const EM_ITERATIONS = 16;

function nowMs(): number {
  const perf = (globalThis as { readonly performance?: { readonly now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
}

function complementBase(base: string): string {
  switch (base) {
    case 'A':
      return 'T';
    case 'T':
      return 'A';
    case 'C':
      return 'G';
    case 'G':
      return 'C';
    default:
      return '';
  }
}

function isPalindromicPair(ref: string, alt: string): boolean {
  return (
    (ref === 'A' && alt === 'T') ||
    (ref === 'T' && alt === 'A') ||
    (ref === 'C' && alt === 'G') ||
    (ref === 'G' && alt === 'C')
  );
}

function upperAscii(code: number): number {
  return code >= 97 && code <= 122 ? code - 32 : code;
}

function isDnaBaseCode(upperCode: number): boolean {
  return upperCode === 65 || upperCode === 67 || upperCode === 71 || upperCode === 84; // A, C, G, T
}

function isCalledGenotypeCode(upperCode: number): boolean {
  return (
    upperCode === 65 ||
    upperCode === 67 ||
    upperCode === 71 ||
    upperCode === 84 ||
    upperCode === 73 ||
    upperCode === 68
  ); // A, C, G, T, I, D
}

function isNoCallCode(upperCode: number): boolean {
  return upperCode === 45 || upperCode === 48 || upperCode === 78 || upperCode === 63; // '-', '0', 'N', '?'
}

function trimQuotesStart(text: string, s: number, e: number): number {
  let i = s;
  while (i < e) {
    const c = text.charCodeAt(i);
    if (c === 32 || c === 9 || c === 13 || c === 34) i++;
    else break;
  }
  return i;
}

function trimQuotesEnd(text: string, s: number, e: number): number {
  let i = e;
  while (i > s) {
    const c = text.charCodeAt(i - 1);
    if (c === 32 || c === 9 || c === 13 || c === 34) i--;
    else break;
  }
  return i;
}

function isAsciiDigitsRange(text: string, s: number, e: number): boolean {
  if (s >= e) return false;
  for (let i = s; i < e; i++) {
    const c = text.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function isXChromRange(text: string, s: number, e: number): boolean {
  const len = e - s;
  if (len === 1) return upperAscii(text.charCodeAt(s)) === 88; // X
  if (len === 2) return text.charCodeAt(s) === 50 && text.charCodeAt(s + 1) === 51; // 23
  if (len === 4) {
    return (
      upperAscii(text.charCodeAt(s)) === 67 &&
      upperAscii(text.charCodeAt(s + 1)) === 72 &&
      upperAscii(text.charCodeAt(s + 2)) === 82 &&
      upperAscii(text.charCodeAt(s + 3)) === 88
    ); // CHRX
  }
  return false;
}

function isYChromRange(text: string, s: number, e: number): boolean {
  const len = e - s;
  if (len === 1) return upperAscii(text.charCodeAt(s)) === 89; // Y
  if (len === 2) return text.charCodeAt(s) === 50 && text.charCodeAt(s + 1) === 52; // 24
  if (len === 4) {
    return (
      upperAscii(text.charCodeAt(s)) === 67 &&
      upperAscii(text.charCodeAt(s + 1)) === 72 &&
      upperAscii(text.charCodeAt(s + 2)) === 82 &&
      upperAscii(text.charCodeAt(s + 3)) === 89
    ); // CHRY
  }
  return false;
}

function isMtChromRange(text: string, s: number, e: number): boolean {
  const len = e - s;
  if (len === 1) return upperAscii(text.charCodeAt(s)) === 77; // M
  if (len === 2) {
    const c0 = upperAscii(text.charCodeAt(s));
    const c1 = upperAscii(text.charCodeAt(s + 1));
    return (c0 === 77 && c1 === 84) || (c0 === 50 && c1 === 54); // MT or 26
  }
  if (len === 4 || len === 5) {
    const isChrM =
      upperAscii(text.charCodeAt(s)) === 67 &&
      upperAscii(text.charCodeAt(s + 1)) === 72 &&
      upperAscii(text.charCodeAt(s + 2)) === 82 &&
      upperAscii(text.charCodeAt(s + 3)) === 77;
    if (!isChrM) return false;
    return len === 4 || upperAscii(text.charCodeAt(s + 4)) === 84;
  }
  return false;
}

function parseRsidNumber(text: string, s: number, e: number): number {
  const len = e - s;
  if (len < 3 || len > 14) return -1;
  if (upperAscii(text.charCodeAt(s)) !== 82 || upperAscii(text.charCodeAt(s + 1)) !== 83) return -1;
  let num = 0;
  for (let i = s + 2; i < e; i++) {
    const d = text.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return -1;
    num = num * 10 + d;
  }
  return num;
}

function isHeaderFirstToken(text: string, s: number, e: number): boolean {
  const len = e - s;
  if (len === 4) {
    const c0 = upperAscii(text.charCodeAt(s));
    const c1 = upperAscii(text.charCodeAt(s + 1));
    const c2 = upperAscii(text.charCodeAt(s + 2));
    const c3 = upperAscii(text.charCodeAt(s + 3));
    return (c0 === 82 && c1 === 83 && c2 === 73 && c3 === 68) || (c0 === 78 && c1 === 65 && c2 === 77 && c3 === 69);
  }
  if (len === 3) {
    return (
      upperAscii(text.charCodeAt(s)) === 83 &&
      upperAscii(text.charCodeAt(s + 1)) === 78 &&
      upperAscii(text.charCodeAt(s + 2)) === 80
    );
  }
  return false;
}

// Classify genotype without string allocation: returns 0 (no-call/invalid), 1 (called indel/other), 2 (called pure ACGT)
function classifySingleGenotype(text: string, s: number, e: number): 0 | 1 | 2 {
  const len = e - s;
  if (len === 1) {
    const c0 = upperAscii(text.charCodeAt(s));
    if (!isCalledGenotypeCode(c0)) return 0;
    return isDnaBaseCode(c0) ? 2 : 1;
  }
  if (len === 2) {
    const c0 = upperAscii(text.charCodeAt(s));
    const c1 = upperAscii(text.charCodeAt(s + 1));
    if (!isCalledGenotypeCode(c0) || !isCalledGenotypeCode(c1)) return 0;
    return isDnaBaseCode(c0) && isDnaBaseCode(c1) ? 2 : 1;
  }
  return 0;
}

function classifyFiveColAlleles(
  text: string,
  s3: number,
  e3: number,
  s4: number,
  e4: number,
  isHaploidChrom: boolean,
): 0 | 1 | 2 {
  const len3 = e3 - s3;
  const len4 = e4 - s4;
  const c3 = len3 === 1 ? upperAscii(text.charCodeAt(s3)) : 0;
  const c4 = len4 === 1 ? upperAscii(text.charCodeAt(s4)) : 0;
  const miss3 = len3 === 0 || (len3 === 1 && isNoCallCode(c3));
  const miss4 = len4 === 0 || (len4 === 1 && isNoCallCode(c4));
  if (miss3 && miss4) return 0;
  if (miss3 || miss4) {
    if (!isHaploidChrom) return 0;
    const single = miss3 ? c4 : c3;
    if (!isCalledGenotypeCode(single)) return 0;
    return isDnaBaseCode(single) ? 2 : 1;
  }
  if (len3 === 1 && len4 === 1 && isCalledGenotypeCode(c3) && isCalledGenotypeCode(c4)) {
    return isDnaBaseCode(c3) && isDnaBaseCode(c4) ? 2 : 1;
  }
  return 0;
}

function extractPanelGenotype(
  text: string,
  s3: number,
  e3: number,
  s4: number,
  e4: number,
  isFiveCol: boolean,
): string {
  if (!isFiveCol) {
    const len = e3 - s3;
    if (len === 1) return String.fromCharCode(upperAscii(text.charCodeAt(s3)));
    return String.fromCharCode(upperAscii(text.charCodeAt(s3)), upperAscii(text.charCodeAt(s3 + 1)));
  }
  const c3 = e3 - s3 === 1 ? upperAscii(text.charCodeAt(s3)) : 0;
  const c4 = e4 - s4 === 1 ? upperAscii(text.charCodeAt(s4)) : 0;
  const v3 = isDnaBaseCode(c3);
  const v4 = isDnaBaseCode(c4);
  if (v3 && v4) return String.fromCharCode(c3, c4);
  if (v3) return String.fromCharCode(c3);
  if (v4) return String.fromCharCode(c4);
  return '';
}

export interface ParseRawGenomeOptions {
  /** Additional panel rsIDs retained in RAM during the single linear scan (e.g. rsID Explorer catalog). */
  readonly extraRsids?: ReadonlySet<string>;
  /** Optional GRCh37 `${chrom}:${posHg19}` -> `rsid` fallback map for `.vcf` rows whose ID column is `.`. */
  readonly coordFallback?: ReadonlyMap<string, string>;
}

interface CompiledPanelLookup {
  readonly byNum: ReadonlyMap<number, string>;
  readonly filter: Uint8Array;
}

const DEFAULT_PANEL_LOOKUP: CompiledPanelLookup = {
  byNum: PANEL_RSID_BY_NUM,
  filter: PANEL_RSID_FILTER,
};

const EXTRA_PANEL_LOOKUP_CACHE = new WeakMap<ReadonlySet<string>, CompiledPanelLookup>();

function resolvePanelLookup(extraRsids?: ReadonlySet<string>): CompiledPanelLookup {
  if (!extraRsids || extraRsids.size === 0) return DEFAULT_PANEL_LOOKUP;
  const cached = EXTRA_PANEL_LOOKUP_CACHE.get(extraRsids);
  if (cached) return cached;
  const byNum = new Map<number, string>(PANEL_RSID_BY_NUM);
  const filter = new Uint8Array(PANEL_RSID_FILTER);
  for (const rsid of extraRsids) {
    if (rsid.length > 2 && (rsid.startsWith('rs') || rsid.startsWith('RS'))) {
      const n = Number(rsid.slice(2));
      if (Number.isSafeInteger(n) && n > 0) {
        const canonical = `rs${n}`;
        byNum.set(n, canonical);
        filter[n & 4095] = 1;
      }
    }
  }
  const compiled: CompiledPanelLookup = { byNum, filter };
  EXTRA_PANEL_LOOKUP_CACHE.set(extraRsids, compiled);
  return compiled;
}

function normalizeChromToken(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const stripped = upper.startsWith('CHR') ? upper.slice(3) : upper;
  if (stripped === '23') return 'X';
  if (stripped === '24') return 'Y';
  if (stripped === '26' || stripped === 'M') return 'MT';
  return stripped;
}

function parseVcfGenotypeFromSample(
  ref: string,
  altField: string,
  formatField: string,
  sampleField: string,
): string {
  let gtCol = 0;
  if (formatField !== 'GT' && !formatField.startsWith('GT:')) {
    const parts = formatField.split(':');
    gtCol = parts.indexOf('GT');
    if (gtCol < 0) return '';
  }
  let gtRaw = '';
  if (gtCol === 0) {
    const colon = sampleField.indexOf(':');
    gtRaw = colon === -1 ? sampleField : sampleField.slice(0, colon);
  } else {
    const sampleParts = sampleField.split(':');
    gtRaw = sampleParts[gtCol] ?? '';
  }
  if (!gtRaw || gtRaw === '.' || gtRaw === './.' || gtRaw === '.|.') return '';

  const alleles = [ref.toUpperCase(), ...altField.toUpperCase().split(',')];
  const sepIdx = gtRaw.indexOf('/') !== -1 ? gtRaw.indexOf('/') : gtRaw.indexOf('|');
  if (sepIdx === -1) {
    if (!isAsciiDigitsRange(gtRaw, 0, gtRaw.length)) return '';
    const idx = Number(gtRaw);
    if (!Number.isInteger(idx) || idx < 0 || idx >= alleles.length) return '';
    const base = alleles[idx];
    return base.length === 1 && isDnaBaseCode(base.charCodeAt(0)) ? base : '';
  }
  const p0 = gtRaw.slice(0, sepIdx);
  const p1 = gtRaw.slice(sepIdx + 1);
  if (!isAsciiDigitsRange(p0, 0, p0.length) || !isAsciiDigitsRange(p1, 0, p1.length)) return '';
  const idx0 = Number(p0);
  const idx1 = Number(p1);
  if (
    !Number.isInteger(idx0) ||
    !Number.isInteger(idx1) ||
    idx0 < 0 ||
    idx1 < 0 ||
    idx0 >= alleles.length ||
    idx1 >= alleles.length
  ) {
    return '';
  }
  const b0 = alleles[idx0];
  const b1 = alleles[idx1];
  if (
    b0.length !== 1 ||
    b1.length !== 1 ||
    !isDnaBaseCode(b0.charCodeAt(0)) ||
    !isDnaBaseCode(b1.charCodeAt(0))
  ) {
    return '';
  }
  return `${b0}${b1}`;
}

/**
 * Convert a parsed raw genome's panel genotypes into an O(1) `Map<rsid, genotype>` view.
 */
export function toGenotypeMap(parsed: ParsedRawGenome): Map<string, string> {
  const out = new Map<string, string>();
  for (const [rsid, gt] of Object.entries(parsed.panelGenotypes)) {
    if (gt) out.set(rsid, gt);
  }
  return out;
}

/**
 * Linear-time, zero-per-line-allocation parser for local raw DNA microarray exports
 * (4-column TSV, 5-column split-allele TSV, quoted CSV, `.vcf`, and generic TSV).
 * Retains only panel rsIDs in RAM so 800,000-line microarrays parse rapidly under 1 MB.
 */
export function parseRawGenomeText(
  text: string,
  options: ParseRawGenomeOptions = {},
): ParsedRawGenome {
  if (typeof text !== 'string' || text.length === 0) {
    return {
      vendor: 'unknown',
      totalLines: 0,
      parsedSnps: 0,
      calledSnps: 0,
      noCallSnps: 0,
      hasYChromosome: false,
      hasMtDna: false,
      truncated: false,
      panelGenotypes: {},
    };
  }

  const lookup = resolvePanelLookup(options.extraRsids);
  const coordFallback = options.coordFallback;
  let vendorHint: RawGenomeVendor = 'unknown';
  let isVcfMode = false;
  let sawFiveCol = false;
  let sawCsv = false;
  let sawFourColTsv = false;

  let totalLines = 0;
  let parsedSnps = 0;
  let calledSnps = 0;
  let noCallSnps = 0;
  let hasYChromosome = false;
  let hasMtDna = false;
  let truncated = false;

  const panelMap = new Map<string, string>();
  const len = text.length;
  let pos = len > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0;

  while (pos < len) {
    if (totalLines >= MAX_GENOME_LINES) {
      truncated = true;
      break;
    }

    let nl = text.indexOf('\n', pos);
    if (nl === -1) nl = len;
    const lineEnd = nl > pos && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
    totalLines++;

    let cur = pos;
    while (cur < lineEnd && (text.charCodeAt(cur) === 32 || text.charCodeAt(cur) === 9)) {
      cur++;
    }

    if (cur < lineEnd) {
      const firstCode = text.charCodeAt(cur);
      if (firstCode === 35) {
        const lower = text.slice(cur, Math.min(lineEnd, cur + 200)).toLowerCase();
        if (lower.startsWith('##fileformat=vcf') || lower.startsWith('#chrom\tpos\tid\tref\talt')) {
          isVcfMode = true;
          vendorHint = 'wgs_vcf';
        } else if (vendorHint === 'unknown') {
          if (lower.includes('23andme')) vendorHint = '23andme';
          else if (lower.includes('ancestrydna')) vendorHint = 'ancestrydna';
          else if (lower.includes('myheritage') || lower.includes('family tree dna') || lower.includes('ftdna')) {
            vendorHint = 'myheritage_ftdna';
          } else if (lower.includes('rsid') && lower.includes('chromosome') && lower.includes('genotype')) {
            vendorHint = '23andme';
          }
        }
      } else if (isVcfMode) {
        const line = text.slice(cur, lineEnd);
        const cols = line.split('\t');
        if (cols.length >= 10 && isAsciiDigitsRange(cols[1], 0, cols[1].length)) {
          parsedSnps++;
          const normChrom = normalizeChromToken(cols[0]);
          const isY = normChrom === 'Y';
          const isMt = normChrom === 'MT';
          const gtVal = parseVcfGenotypeFromSample(cols[3], cols[4], cols[8], cols[9]);
          if (gtVal.length > 0) {
            calledSnps++;
            if (isY) hasYChromosome = true;
            if (isMt) hasMtDna = true;
            const idTok = cols[2].trim();
            let canonicalRsid: string | undefined;
            let sawExplicitRsid = false;
            if (idTok.length > 2 && idTok !== '.') {
              const idParts = idTok.includes(';') ? idTok.split(';') : [idTok];
              for (const part of idParts) {
                const trimmed = part.trim();
                const rsNum = parseRsidNumber(trimmed, 0, trimmed.length);
                if (rsNum > 0) {
                  sawExplicitRsid = true;
                  if (lookup.filter[rsNum & 4095] === 1) {
                    canonicalRsid = lookup.byNum.get(rsNum);
                    if (canonicalRsid !== undefined) break;
                  }
                }
              }
            }
            if (
              canonicalRsid === undefined &&
              !sawExplicitRsid &&
              coordFallback &&
              coordFallback.size > 0
            ) {
              canonicalRsid = coordFallback.get(`${normChrom}:${cols[1]}`);
            }
            if (canonicalRsid !== undefined) {
              panelMap.set(canonicalRsid, gtVal);
            }
          } else {
            noCallSnps++;
          }
        }
      } else {
        // Fast path for tab-separated lines (4-column / 5-column / generic TSV) using native indexOf('\t')
        let s0 = 0;
        let e0 = 0;
        let s1 = 0;
        let e1 = 0;
        let s2 = 0;
        let e2 = 0;
        let s3 = 0;
        let e3 = 0;
        let s4 = 0;
        let e4 = 0;
        let tokCount = 0;
        let isComma = false;

        const tab1 = text.indexOf('\t', cur);
        if (tab1 !== -1 && tab1 < lineEnd) {
          const tab2 = text.indexOf('\t', tab1 + 1);
          if (tab2 !== -1 && tab2 < lineEnd) {
            const tab3 = text.indexOf('\t', tab2 + 1);
            if (tab3 !== -1 && tab3 < lineEnd) {
              s0 = cur;
              e0 = tab1;
              s1 = tab1 + 1;
              e1 = tab2;
              s2 = tab2 + 1;
              e2 = tab3;
              const tab4 = text.indexOf('\t', tab3 + 1);
              if (tab4 !== -1 && tab4 < lineEnd) {
                s3 = tab3 + 1;
                e3 = tab4;
                const tab5 = text.indexOf('\t', tab4 + 1);
                s4 = tab4 + 1;
                e4 = trimQuotesEnd(text, s4, tab5 !== -1 && tab5 < lineEnd ? tab5 : lineEnd);
                tokCount = 5;
              } else {
                s3 = tab3 + 1;
                e3 = trimQuotesEnd(text, s3, lineEnd);
                tokCount = 4;
              }
            }
          }
        } else {
          const comma1 = text.indexOf(',', cur);
          if (comma1 !== -1 && comma1 < lineEnd) {
            isComma = true;
            let i = cur;
            while (i <= lineEnd && tokCount < 5) {
              const nextComma = text.indexOf(',', i);
              const segEnd = nextComma !== -1 && nextComma < lineEnd ? nextComma : lineEnd;
              const ts = trimQuotesStart(text, i, segEnd);
              const te = trimQuotesEnd(text, ts, segEnd);
              if (tokCount === 0) { s0 = ts; e0 = te; }
              else if (tokCount === 1) { s1 = ts; e1 = te; }
              else if (tokCount === 2) { s2 = ts; e2 = te; }
              else if (tokCount === 3) { s3 = ts; e3 = te; }
              else { s4 = ts; e4 = te; }
              tokCount++;
              if (segEnd >= lineEnd) break;
              i = segEnd + 1;
            }
          } else {
            let i = cur;
            while (i < lineEnd && tokCount < 5) {
              while (i < lineEnd && text.charCodeAt(i) === 32) i++;
              if (i >= lineEnd) break;
              let end = i;
              while (end < lineEnd && text.charCodeAt(end) !== 32) end++;
              const ts = trimQuotesStart(text, i, end);
              const te = trimQuotesEnd(text, ts, end);
              if (tokCount === 0) { s0 = ts; e0 = te; }
              else if (tokCount === 1) { s1 = ts; e1 = te; }
              else if (tokCount === 2) { s2 = ts; e2 = te; }
              else if (tokCount === 3) { s3 = ts; e3 = te; }
              else { s4 = ts; e4 = te; }
              tokCount++;
              i = end;
            }
          }
        }

        if (tokCount >= 4) {
          // Fast numeric check on first char of pos token (avoids header check on 99.99% of data lines)
          const posFirst = s2 < e2 ? text.charCodeAt(s2) : 0;
          if (posFirst >= 48 && posFirst <= 57 && (s2 + 1 === e2 || isAsciiDigitsRange(text, s2 + 1, e2))) {
            parsedSnps++;
            const isFiveCol = !isComma && tokCount >= 5;
            if (isComma) sawCsv = true;
            else if (isFiveCol) sawFiveCol = true;
            else sawFourColTsv = true;

            const c1First = s1 < e1 ? text.charCodeAt(s1) : 0;
            const isY =
              (c1First === 89 || c1First === 121 || c1First === 50 || c1First === 67 || c1First === 99) &&
              isYChromRange(text, s1, e1);
            const isX =
              !isY &&
              (c1First === 88 || c1First === 120 || c1First === 50 || c1First === 67 || c1First === 99) &&
              isXChromRange(text, s1, e1);
            const isMt =
              !isY &&
              !isX &&
              (c1First === 77 || c1First === 109 || c1First === 50 || c1First === 67 || c1First === 99) &&
              isMtChromRange(text, s1, e1);

            const gtClass = isFiveCol
              ? classifyFiveColAlleles(text, s3, e3, s4, e4, isY || isMt || isX)
              : classifySingleGenotype(text, s3, e3);

            if (gtClass > 0) {
              calledSnps++;
              if (isY) hasYChromosome = true;
              if (isMt) hasMtDna = true;
              if (gtClass === 2) {
                const rsNum = parseRsidNumber(text, s0, e0);
                if (rsNum > 0 && lookup.filter[rsNum & 4095] === 1) {
                  const canonicalRsid = lookup.byNum.get(rsNum);
                  if (canonicalRsid !== undefined) {
                    const gtVal = extractPanelGenotype(text, s3, e3, s4, e4, isFiveCol);
                    if (gtVal.length > 0) panelMap.set(canonicalRsid, gtVal);
                  }
                }
              }
            } else {
              noCallSnps++;
            }
          } else if (isHeaderFirstToken(text, s0, e0)) {
            if (isComma && vendorHint === 'unknown') vendorHint = 'myheritage_ftdna';
            else if (tokCount >= 5 && vendorHint === 'unknown') {
              if (text.slice(s3, e3).toLowerCase().startsWith('allele')) vendorHint = 'ancestrydna';
            }
          }
        }
      }
    }

    pos = nl + 1;
  }

  let vendor: RawGenomeVendor = vendorHint;
  if (parsedSnps === 0) {
    vendor = 'unknown';
  } else if (vendor === 'unknown') {
    if (sawCsv) vendor = 'myheritage_ftdna';
    else if (sawFiveCol) vendor = 'ancestrydna';
    else if (sawFourColTsv) vendor = 'generic_tsv';
  }

  const panelGenotypes: Record<string, string> = {};
  for (const [rsid, gt] of panelMap.entries()) {
    panelGenotypes[rsid] = gt;
  }

  return {
    vendor,
    totalLines,
    parsedSnps,
    calledSnps,
    noCallSnps,
    hasYChromosome,
    hasMtDna,
    truncated,
    panelGenotypes,
  };
}

/**
 * Evaluate chrY diagnostic ISOGG Y-SNP markers from a parsed raw genome and select
 * the phylogenetically deepest derived clade.
 */
export function scanYdnaFromGenome(parsed: ParsedRawGenome): GenomeYdnaScanResult {
  const matched: { readonly ev: YdnaSnpEvidence; readonly depth: number; readonly order: number }[] = [];
  const derivedCountByClade = new Map<string, number>();

  for (let i = 0; i < YDNA_SNP_PANEL.length; i++) {
    const marker = YDNA_SNP_PANEL[i];
    if (!Object.hasOwn(parsed.panelGenotypes, marker.rsid)) continue;
    const rawGt = parsed.panelGenotypes[marker.rsid];
    if (!rawGt) continue;

    let base = '';
    if (rawGt.length === 1) {
      base = rawGt;
    } else if (rawGt.length === 2 && rawGt.charCodeAt(0) === rawGt.charCodeAt(1)) {
      base = rawGt[0];
    }

    let status: 'derived' | 'ancestral' | 'ambiguous' = 'ambiguous';
    if (base === marker.derivedAllele) {
      status = 'derived';
      derivedCountByClade.set(marker.cladeId, (derivedCountByClade.get(marker.cladeId) ?? 0) + 1);
    } else if (base === marker.ancestralAllele) {
      status = 'ancestral';
    } else if (base && !isPalindromicPair(marker.ancestralAllele, marker.derivedAllele)) {
      const comp = complementBase(base);
      if (comp === marker.derivedAllele) {
        status = 'derived';
        derivedCountByClade.set(marker.cladeId, (derivedCountByClade.get(marker.cladeId) ?? 0) + 1);
      } else if (comp === marker.ancestralAllele) {
        status = 'ancestral';
      }
    }

    matched.push({
      ev: {
        rsid: marker.rsid,
        snpName: marker.snpName,
        cladeId: marker.cladeId,
        genotype: rawGt,
        derivedAllele: marker.derivedAllele,
        status,
      },
      depth: marker.depth,
      order: i,
    });
  }

  const derivedEntries = matched.filter(m => m.ev.status === 'derived');
  const statusRank = (s: YdnaSnpEvidence['status']): number => (s === 'derived' ? 0 : s === 'ancestral' ? 1 : 2);
  matched.sort((a, b) => {
    const sr = statusRank(a.ev.status) - statusRank(b.ev.status);
    if (sr !== 0) return sr;
    if (a.depth !== b.depth) return b.depth - a.depth;
    return a.order - b.order;
  });

  const evidence = matched.map(m => m.ev);

  if (matched.length === 0) {
    return {
      detected: false,
      deepestCladeId: null,
      deepestCladeLabel: null,
      matchedMarkers: 0,
      derivedMarkers: 0,
      evidence,
      note: 'No diagnostic Y-chromosome panel markers were found in this file (expected for XX female genomes or chips without chrY coverage).',
    };
  }

  if (derivedEntries.length === 0) {
    return {
      detected: false,
      deepestCladeId: null,
      deepestCladeLabel: null,
      matchedMarkers: matched.length,
      derivedMarkers: 0,
      evidence,
      note: 'Diagnostic Y-chromosome panel markers matched in ancestral state; the paternal lineage may belong to a clade outside this 28-SNP panel.',
    };
  }

  derivedEntries.sort((a, b) => {
    if (b.depth !== a.depth) return b.depth - a.depth;
    const cDiff = (derivedCountByClade.get(b.ev.cladeId) ?? 0) - (derivedCountByClade.get(a.ev.cladeId) ?? 0);
    if (cDiff !== 0) return cDiff;
    return a.order - b.order;
  });

  const deepest = derivedEntries[0].ev;
  const entry = getHaplogroupEntry(deepest.cladeId);
  const deepestLabel = entry ? entry.label : deepest.cladeId;
  const derivedNames = derivedEntries.map(d => d.ev.snpName).join(', ');

  return {
    detected: true,
    deepestCladeId: deepest.cladeId,
    deepestCladeLabel: deepestLabel,
    matchedMarkers: matched.length,
    derivedMarkers: derivedEntries.length,
    evidence,
    note: `Derived chrY marker(s) detected: ${derivedNames}. Microarray Y-SNP scanning resolves major diagnostic branches and does not replace targeted Y-chromosome sequencing.`,
  };
}

function logSumExp(values: readonly number[]): number {
  let maxVal = -Infinity;
  for (let i = 0; i < values.length; i++) {
    if (values[i] > maxVal) maxVal = values[i];
  }
  if (!Number.isFinite(maxVal)) return -Infinity;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += Math.exp(values[i] - maxVal);
  }
  return maxVal + Math.log(sum);
}

function countAltAlleles(genotype: string, ref: string, alt: string): 0 | 1 | 2 | -1 {
  if (genotype.length !== 2) return -1;
  const a1 = genotype[0];
  const a2 = genotype[1];
  if ((a1 === ref || a1 === alt) && (a2 === ref || a2 === alt)) {
    return ((a1 === alt ? 1 : 0) + (a2 === alt ? 1 : 0)) as 0 | 1 | 2;
  }
  if (!isPalindromicPair(ref, alt)) {
    const c1 = complementBase(a1);
    const c2 = complementBase(a2);
    if ((c1 === ref || c1 === alt) && (c2 === ref || c2 === alt)) {
      return ((c1 === alt ? 1 : 0) + (c2 === alt ? 1 : 0)) as 0 | 1 | 2;
    }
  }
  return -1;
}

function hweLogEmission(altCount: 0 | 1 | 2, altFreq: number): number {
  const f = Math.min(0.995, Math.max(0.005, altFreq));
  if (altCount === 0) return 2 * Math.log(1 - f);
  if (altCount === 2) return 2 * Math.log(f);
  return Math.log(2 * f * (1 - f));
}

function estimateGlobalPriorEm(
  allEmissions: readonly (readonly number[])[],
): readonly number[] {
  const kCount = CONTINENTAL_ANCESTRY_ORDER.length;
  const pi = new Array<number>(kCount).fill(1 / kCount);
  if (allEmissions.length === 0) return pi;

  const logResp = new Array<number>(kCount);
  const acc = new Array<number>(kCount);

  for (let iter = 0; iter < EM_ITERATIONS; iter++) {
    for (let k = 0; k < kCount; k++) acc[k] = 0;
    for (let m = 0; m < allEmissions.length; m++) {
      const em = allEmissions[m];
      for (let k = 0; k < kCount; k++) {
        logResp[k] = Math.log(pi[k]) + em[k];
      }
      const norm = logSumExp(logResp);
      for (let k = 0; k < kCount; k++) {
        acc[k] += Math.exp(logResp[k] - norm);
      }
    }
    let total = 0;
    for (let k = 0; k < kCount; k++) {
      const val = Math.max(EM_PRIOR_FLOOR, acc[k] / allEmissions.length);
      pi[k] = val;
      total += val;
    }
    for (let k = 0; k < kCount; k++) {
      pi[k] /= total;
    }
  }

  return pi;
}

const CHROMOSOME_PAINTING_METHODOLOGY_NOTE =
  'Chip-level 93-AIM Log-Space Forward-Backward and Viterbi HMM painting estimates broad continental and sub-continental ancestry blocks from unphased microarray genotypes using gnomAD allele frequencies. Results differ from dense phased whole-genome IBD chromosome painting used by proprietary multi-hundred-thousand-SNP panels.';

/**
 * Paint autosomes chr1..chr22 with a Log-Space Forward-Backward and Viterbi Hidden Markov Model
 * using Hardy-Weinberg genotype emission probabilities and distance-dependent recombination
 * transitions over the 93-marker gnomAD AIM panel.
 */
export function paintChromosomes(parsed: ParsedRawGenome): ChromosomePaintingResult {
  const kCount = CONTINENTAL_ANCESTRY_ORDER.length;
  const matchedByChrom = new Map<
    number,
    { readonly marker: AimMarkerDefinition; readonly logEmit: readonly number[] }[]
  >();
  const allEmissions: (readonly number[])[] = [];

  for (let c = 1; c <= 22; c++) {
    const chromAims = AIM_BY_CHROM.get(c) ?? [];
    const list: { readonly marker: AimMarkerDefinition; readonly logEmit: readonly number[] }[] = [];
    for (const marker of chromAims) {
      if (!Object.hasOwn(parsed.panelGenotypes, marker.rsid)) continue;
      const gt = parsed.panelGenotypes[marker.rsid];
      const altCount = countAltAlleles(gt, marker.ref, marker.alt);
      if (altCount === -1) continue;
      const logEmit = CONTINENTAL_ANCESTRY_ORDER.map(anc => hweLogEmission(altCount, marker.af[anc]));
      list.push({ marker, logEmit });
      allEmissions.push(logEmit);
    }
    matchedByChrom.set(c, list);
  }

  const matchedAimCount = allEmissions.length;

  if (matchedAimCount === 0) {
    return {
      matchedAimCount: 0,
      totalPanelAims: AIM_PANEL.length,
      genomeWideShares: CONTINENTAL_ANCESTRY_ORDER.map(anc => ({
        ancestry: anc,
        label: CONTINENTAL_ANCESTRY_META[anc].label,
        color: CONTINENTAL_ANCESTRY_META[anc].color,
        share: 0,
      })),
      chromosomes: GRCh37_CHROMOSOMES.map(g => ({
        chrom: g.chrom,
        lengthBp: g.lengthBp,
        centromereBp: g.centromereBp,
        markerCount: 0,
        segments: [],
      })),
      methodologyNote: CHROMOSOME_PAINTING_METHODOLOGY_NOTE,
    };
  }

  const pi = estimateGlobalPriorEm(allEmissions);
  let topPriorIdx = 0;
  for (let k = 1; k < kCount; k++) {
    if (pi[k] > pi[topPriorIdx]) topPriorIdx = k;
  }

  const bpByAncestry = new Map<ContinentalAncestryId, number>();
  for (const anc of CONTINENTAL_ANCESTRY_ORDER) bpByAncestry.set(anc, 0);
  let totalPaintedBp = 0;

  const chromosomes: PaintedChromosome[] = [];

  for (const geom of GRCh37_CHROMOSOMES) {
    const obs = matchedByChrom.get(geom.chrom) ?? [];
    const mCount = obs.length;

    if (mCount === 0) {
      const fallbackAnc = CONTINENTAL_ANCESTRY_ORDER[topPriorIdx];
      const seg: PaintedChromosomeSegment = {
        startBp: 0,
        endBp: geom.lengthBp,
        ancestry: fallbackAnc,
        confidence: Number(pi[topPriorIdx].toFixed(4)),
        markerCount: 0,
      };
      bpByAncestry.set(fallbackAnc, (bpByAncestry.get(fallbackAnc) ?? 0) + geom.lengthBp);
      totalPaintedBp += geom.lengthBp;
      chromosomes.push({
        chrom: geom.chrom,
        lengthBp: geom.lengthBp,
        centromereBp: geom.centromereBp,
        markerCount: 0,
        segments: [seg],
      });
      continue;
    }

    // Precompute distance-dependent log transition matrices between adjacent markers
    const logTrans: number[][][] = [];
    for (let m = 1; m < mCount; m++) {
      const distBp = Math.max(1, obs[m].marker.posHg19 - obs[m - 1].marker.posHg19);
      const recomb = 1 - Math.exp(-distBp / RECOMBINATION_SCALE_BP);
      const stay = 1 - recomb;
      const mat: number[][] = [];
      for (let i = 0; i < kCount; i++) {
        const row = new Array<number>(kCount);
        for (let j = 0; j < kCount; j++) {
          const prob = (i === j ? stay : 0) + recomb * pi[j];
          row[j] = Math.log(Math.max(1e-12, prob));
        }
        mat.push(row);
      }
      logTrans.push(mat);
    }

    // Log-space Forward pass (alpha) and Viterbi pass (delta / psi)
    const alpha: number[][] = new Array(mCount);
    const delta: number[][] = new Array(mCount);
    const psi: number[][] = new Array(mCount);

    alpha[0] = new Array<number>(kCount);
    delta[0] = new Array<number>(kCount);
    psi[0] = new Array<number>(kCount).fill(0);
    for (let k = 0; k < kCount; k++) {
      const initVal = Math.log(pi[k]) + obs[0].logEmit[k];
      alpha[0][k] = initVal;
      delta[0][k] = initVal;
    }

    const tmp = new Array<number>(kCount);
    for (let m = 1; m < mCount; m++) {
      const mat = logTrans[m - 1];
      alpha[m] = new Array<number>(kCount);
      delta[m] = new Array<number>(kCount);
      psi[m] = new Array<number>(kCount);
      for (let j = 0; j < kCount; j++) {
        let bestScore = -Infinity;
        let bestPrev = 0;
        for (let i = 0; i < kCount; i++) {
          tmp[i] = alpha[m - 1][i] + mat[i][j];
          const vScore = delta[m - 1][i] + mat[i][j];
          if (vScore > bestScore) {
            bestScore = vScore;
            bestPrev = i;
          }
        }
        alpha[m][j] = obs[m].logEmit[j] + logSumExp(tmp);
        delta[m][j] = obs[m].logEmit[j] + bestScore;
        psi[m][j] = bestPrev;
      }
    }

    // Log-space Backward pass (beta) for exact smoothed posterior confidences
    const beta: number[][] = new Array(mCount);
    beta[mCount - 1] = new Array<number>(kCount).fill(0);
    for (let m = mCount - 2; m >= 0; m--) {
      const mat = logTrans[m];
      beta[m] = new Array<number>(kCount);
      for (let i = 0; i < kCount; i++) {
        for (let j = 0; j < kCount; j++) {
          tmp[j] = mat[i][j] + obs[m + 1].logEmit[j] + beta[m + 1][j];
        }
        beta[m][i] = logSumExp(tmp);
      }
    }

    const logZ = logSumExp(alpha[mCount - 1]);

    // Backtrack Viterbi MAP path
    const path = new Array<number>(mCount);
    let bestLast = 0;
    for (let k = 1; k < kCount; k++) {
      if (delta[mCount - 1][k] > delta[mCount - 1][bestLast]) bestLast = k;
    }
    path[mCount - 1] = bestLast;
    for (let m = mCount - 2; m >= 0; m--) {
      path[m] = psi[m + 1][path[m + 1]];
    }

    // Build contiguous windows covering [0, lengthBp] and merge identical adjacent ancestries
    const segments: PaintedChromosomeSegment[] = [];
    let curAnc = CONTINENTAL_ANCESTRY_ORDER[path[0]];
    let curStart = 0;
    let curEnd =
      mCount === 1
        ? geom.lengthBp
        : Math.min(geom.lengthBp, Math.max(0, Math.floor((obs[0].marker.posHg19 + obs[1].marker.posHg19) / 2)));
    let curConfSum = Math.min(1, Math.max(0, Math.exp(alpha[0][path[0]] + beta[0][path[0]] - logZ)));
    let curMarkers = 1;

    for (let m = 1; m < mCount; m++) {
      const winStart = curEnd;
      const winEnd =
        m === mCount - 1
          ? geom.lengthBp
          : Math.min(
              geom.lengthBp,
              Math.max(winStart, Math.floor((obs[m].marker.posHg19 + obs[m + 1].marker.posHg19) / 2)),
            );
      const anc = CONTINENTAL_ANCESTRY_ORDER[path[m]];
      const post = Math.min(1, Math.max(0, Math.exp(alpha[m][path[m]] + beta[m][path[m]] - logZ)));

      if (anc === curAnc) {
        curEnd = winEnd;
        curConfSum += post;
        curMarkers++;
      } else {
        segments.push({
          startBp: curStart,
          endBp: curEnd,
          ancestry: curAnc,
          confidence: Number((curConfSum / curMarkers).toFixed(4)),
          markerCount: curMarkers,
        });
        curAnc = anc;
        curStart = winStart;
        curEnd = winEnd;
        curConfSum = post;
        curMarkers = 1;
      }
    }

    segments.push({
      startBp: curStart,
      endBp: geom.lengthBp,
      ancestry: curAnc,
      confidence: Number((curConfSum / curMarkers).toFixed(4)),
      markerCount: curMarkers,
    });

    for (const seg of segments) {
      const span = Math.max(0, seg.endBp - seg.startBp);
      bpByAncestry.set(seg.ancestry, (bpByAncestry.get(seg.ancestry) ?? 0) + span);
      totalPaintedBp += span;
    }

    chromosomes.push({
      chrom: geom.chrom,
      lengthBp: geom.lengthBp,
      centromereBp: geom.centromereBp,
      markerCount: mCount,
      segments,
    });
  }

  const denom = totalPaintedBp > 0 ? totalPaintedBp : 1;
  const genomeWideShares = CONTINENTAL_ANCESTRY_ORDER.map(anc => ({
    ancestry: anc,
    label: CONTINENTAL_ANCESTRY_META[anc].label,
    color: CONTINENTAL_ANCESTRY_META[anc].color,
    share: (bpByAncestry.get(anc) ?? 0) / denom,
  })).sort((a, b) => {
    if (b.share !== a.share) return b.share - a.share;
    return CONTINENTAL_ANCESTRY_ORDER.indexOf(a.ancestry) - CONTINENTAL_ANCESTRY_ORDER.indexOf(b.ancestry);
  });

  return {
    matchedAimCount,
    totalPanelAims: AIM_PANEL.length,
    genomeWideShares,
    chromosomes,
    methodologyNote: CHROMOSOME_PAINTING_METHODOLOGY_NOTE,
  };
}

function evaluateTraitNotability(
  marker: TraitMarker,
  matchedKey: string,
  impact: 'typical' | 'notable' | 'elevated',
  label: string,
  isHemizygousX: boolean,
): { readonly isNotable: boolean; readonly notableReason: string } {
  const eff = marker.effectAllele;
  const effectCount = isHemizygousX
    ? (matchedKey[0] === eff ? 1 : 0)
    : (matchedKey[0] === eff ? 1 : 0) + (matchedKey[1] === eff ? 1 : 0);

  const isNotable = impact === 'elevated' || impact === 'notable';

  if (isNotable) {
    if (isHemizygousX && effectCount === 1) {
      return {
        isNotable: true,
        notableReason: `Hemizygous X-linked effect allele ${eff} detected (${label}).`,
      };
    }
    if (effectCount === 2) {
      return {
        isNotable: true,
        notableReason: `Homozygous effect genotype ${matchedKey} (${eff}/${eff}, ${impact}).`,
      };
    }
    if (effectCount === 1) {
      return {
        isNotable: true,
        notableReason: `Carries effect allele ${eff} in genotype ${matchedKey} (${impact}).`,
      };
    }
    return {
      isNotable: true,
      notableReason:
        impact === 'elevated'
          ? `Elevated-impact genotype ${matchedKey} (${label}).`
          : `Notable genotype ${matchedKey} (${label}).`,
    };
  }

  const displayGt = isHemizygousX ? matchedKey[0] : matchedKey;
  if (effectCount === 1 && marker.notableMode === 'homozygous_effect') {
    return {
      isNotable: false,
      notableReason: `Single copy of ${eff} in ${displayGt}; notable status requires homozygous ${eff}/${eff}.`,
    };
  }
  return {
    isNotable: false,
    notableReason: `Baseline genotype ${displayGt} (${label}).`,
  };
}

/**
 * Match parsed genotypes against the expanded TRAITS_CATALOG with canonical allele sorting,
 * hemizygous chrX support, and unambiguous complementary-strand normalization for
 * non-palindromic SNPs. Populates parentDomain, traitSubgroup, isNotable, and notableReason
 * while preserving every legacy TraitCallResult field.
 */
export function analyzeTraitsAndHealth(parsed: ParsedRawGenome): readonly TraitCall[] {
  const results: TraitCall[] = [];

  for (const marker of TRAITS_CATALOG) {
    if (!Object.hasOwn(parsed.panelGenotypes, marker.rsid)) continue;
    const rawGt = parsed.panelGenotypes[marker.rsid];
    if (!rawGt) continue;

    const isHemizygousX = marker.chrom === 'X' && rawGt.length === 1;
    if (!isHemizygousX && rawGt.length !== 2) continue;

    const a1 = rawGt[0];
    const a2 = isHemizygousX ? rawGt[0] : rawGt[1];
    const sorted = a1 <= a2 ? a1 + a2 : a2 + a1;
    const palindromic = isPalindromicPair(marker.ref, marker.alt);

    let matchedKey = '';
    if (Object.hasOwn(marker.genotypes, sorted)) {
      matchedKey = sorted;
    } else if (!palindromic) {
      const c1 = complementBase(a1);
      const c2 = complementBase(a2);
      if (c1 && c2) {
        const compSorted = c1 <= c2 ? c1 + c2 : c2 + c1;
        if (Object.hasOwn(marker.genotypes, compSorted)) {
          matchedKey = compSorted;
        }
      }
    }

    if (!matchedKey) continue;
    const call = marker.genotypes[matchedKey];
    const { isNotable, notableReason } = evaluateTraitNotability(
      marker,
      matchedKey,
      call.impact,
      call.label,
      isHemizygousX,
    );
    results.push({
      rsid: marker.rsid,
      gene: marker.gene,
      chrom: marker.chrom,
      category: marker.category,
      parentDomain: marker.parentDomain,
      traitSubgroup: marker.traitSubgroup,
      title: marker.title,
      genotype: isHemizygousX ? matchedKey[0] : matchedKey,
      label: call.label,
      summary: call.summary,
      impact: call.impact,
      isNotable,
      notableReason,
      isPalindromic: palindromic,
      ...(marker.polygenicCaveat ? { polygenicCaveat: marker.polygenicCaveat } : {}),
      citationId: marker.citationId,
      sourceDatabase: marker.sourceDatabase,
      ncbiUrl: `https://www.ncbi.nlm.nih.gov/snp/${marker.rsid}`,
      snpediaUrl: `https://www.snpedia.com/index.php/${marker.rsid}`,
    });
  }

  results.sort((a, b) => {
    const catDiff = CATEGORY_SORT_ORDER[a.category] - CATEGORY_SORT_ORDER[b.category];
    if (catDiff !== 0) return catDiff;
    if (a.isNotable !== b.isNotable) return a.isNotable ? -1 : 1;
    const impDiff = IMPACT_SORT_ORDER[a.impact] - IMPACT_SORT_ORDER[b.impact];
    if (impDiff !== 0) return impDiff;
    return a.rsid.localeCompare(b.rsid);
  });

  return results;
}

/**
 * Group trait calls into a clean ParentDomain -> ChildSubgroup -> TraitCall[] hierarchy.
 * When `notableFirst` is true (default), all Yes / Notable calls (`isNotable === true`)
 * are grouped cleanly at the top of each subgroup, and subgroups and domains with notable
 * findings sort ahead of typical-only sections.
 */
export function groupTraitCallsHierarchy(
  calls: readonly TraitCall[],
  options: {
    readonly notableFirst?: boolean;
    readonly includeEmptyDomains?: boolean;
  } = {},
): TraitHierarchySummary {
  const notableFirst = options.notableFirst !== false;
  const includeEmptyDomains = Boolean(options.includeEmptyDomains);

  const byDomain = new Map<TraitParentDomain, Map<string, TraitCall[]>>();
  for (const domain of TRAIT_PARENT_DOMAIN_ORDER) {
    byDomain.set(domain, new Map<string, TraitCall[]>());
  }

  for (const call of calls) {
    let subMap = byDomain.get(call.parentDomain);
    if (!subMap) {
      subMap = new Map<string, TraitCall[]>();
      byDomain.set(call.parentDomain, subMap);
    }
    let list = subMap.get(call.traitSubgroup);
    if (!list) {
      list = [];
      subMap.set(call.traitSubgroup, list);
    }
    list.push(call);
  }

  const compareCalls = (a: TraitCall, b: TraitCall): number => {
    const impDiff = IMPACT_SORT_ORDER[a.impact] - IMPACT_SORT_ORDER[b.impact];
    if (impDiff !== 0) return impDiff;
    const geneDiff = a.gene.localeCompare(b.gene);
    if (geneDiff !== 0) return geneDiff;
    return a.rsid.localeCompare(b.rsid);
  };

  const domains: GroupedTraitDomain[] = [];
  let totalNotable = 0;
  let totalTypical = 0;

  for (let dIdx = 0; dIdx < TRAIT_PARENT_DOMAIN_ORDER.length; dIdx++) {
    const domain = TRAIT_PARENT_DOMAIN_ORDER[dIdx];
    const subMap = byDomain.get(domain);
    const canonicalSubOrder = TRAIT_SUBGROUP_ORDER_BY_DOMAIN[domain] ?? [];
    const seenSubs = new Set<string>();
    const orderedSubNames: string[] = [];

    for (const sName of canonicalSubOrder) {
      if ((subMap && subMap.has(sName)) || includeEmptyDomains) {
        orderedSubNames.push(sName);
        seenSubs.add(sName);
      }
    }
    if (subMap) {
      for (const sName of subMap.keys()) {
        if (!seenSubs.has(sName)) {
          orderedSubNames.push(sName);
          seenSubs.add(sName);
        }
      }
    }

    const subgroups: GroupedTraitSubgroup[] = [];
    let domainNotable = 0;
    let domainTotal = 0;

    for (const subName of orderedSubNames) {
      const rawCalls = subMap?.get(subName) ?? [];
      const notableCalls = rawCalls.filter(c => c.isNotable).sort(compareCalls);
      const typicalCalls = rawCalls.filter(c => !c.isNotable).sort(compareCalls);
      const mergedCalls = notableFirst
        ? [...notableCalls, ...typicalCalls]
        : rawCalls.slice().sort(compareCalls);
      const limitationNotes = TRAIT_SCIENTIFIC_LIMITATION_NOTES.filter(
        n => n.parentDomain === domain && n.traitSubgroup === subName,
      );

      if (mergedCalls.length === 0 && !includeEmptyDomains) continue;

      domainNotable += notableCalls.length;
      domainTotal += mergedCalls.length;
      totalNotable += notableCalls.length;
      totalTypical += typicalCalls.length;

      subgroups.push({
        traitSubgroup: subName,
        parentDomain: domain,
        notableCount: notableCalls.length,
        totalCount: mergedCalls.length,
        notableCalls,
        typicalCalls,
        calls: mergedCalls,
        limitationNotes,
      });
    }

    if (domainTotal === 0 && !includeEmptyDomains) continue;

    if (notableFirst) {
      const subRank = new Map<string, number>(canonicalSubOrder.map((s, idx) => [s, idx]));
      subgroups.sort((a, b) => {
        const aHas = a.notableCount > 0 ? 1 : 0;
        const bHas = b.notableCount > 0 ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        if (b.notableCount !== a.notableCount) return b.notableCount - a.notableCount;
        return (subRank.get(a.traitSubgroup) ?? 999) - (subRank.get(b.traitSubgroup) ?? 999);
      });
    }

    domains.push({
      parentDomain: domain,
      notableCount: domainNotable,
      totalCount: domainTotal,
      subgroups,
    });
  }

  if (notableFirst) {
    const domRank = new Map<TraitParentDomain, number>(
      TRAIT_PARENT_DOMAIN_ORDER.map((d, idx) => [d, idx]),
    );
    domains.sort((a, b) => {
      const aHas = a.notableCount > 0 ? 1 : 0;
      const bHas = b.notableCount > 0 ? 1 : 0;
      if (bHas !== aHas) return bHas - aHas;
      if (b.notableCount !== a.notableCount) return b.notableCount - a.notableCount;
      return (domRank.get(a.parentDomain) ?? 999) - (domRank.get(b.parentDomain) ?? 999);
    });
  }

  return {
    totalCalled: calls.length,
    totalNotable,
    totalTypical,
    domains,
  };
}

/**
 * Single end-to-end pure-TypeScript entry point: parse raw DNA text, paint chr1..chr22,
 * scan diagnostic chrY SNPs, and evaluate the full clean-room trait/PGx/health catalog locally.
 */
export function analyzeFullGenomeText(text: string): FullGenomeAnalysisWithTraits {
  const t0 = nowMs();
  const parsed = parseRawGenomeText(text);
  const painting = paintChromosomes(parsed);
  const ydna = scanYdnaFromGenome(parsed);
  const traits = analyzeTraitsAndHealth(parsed);
  const t1 = nowMs();

  const qc: Omit<ParsedRawGenome, 'panelGenotypes'> = {
    vendor: parsed.vendor,
    totalLines: parsed.totalLines,
    parsedSnps: parsed.parsedSnps,
    calledSnps: parsed.calledSnps,
    noCallSnps: parsed.noCallSnps,
    hasYChromosome: parsed.hasYChromosome,
    hasMtDna: parsed.hasMtDna,
    truncated: parsed.truncated,
  };

  return {
    qc,
    painting,
    ydna,
    traits,
    totalCatalogTraits: TRAITS_CATALOG.length,
    privacyDisclaimer: GENOME_PRIVACY_DISCLAIMER,
    medicalDisclaimer: TRAITS_NON_MEDICAL_DISCLAIMER,
    elapsedMs: Math.max(1, Math.round(t1 - t0)),
  };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleDiploidGenotype(ref: string, alt: string, altFreq: number, rng: () => number): string {
  const f = Math.min(0.995, Math.max(0.005, altFreq));
  const a1 = rng() < f ? alt : ref;
  const a2 = rng() < f ? alt : ref;
  return a1 <= a2 ? a1 + a2 : a2 + a1;
}

const PROFILE_SEEDS: Readonly<Record<SyntheticDemoProfile, number>> = {
  nw_european_m223: 0x51a7c223,
  balkan_ev13: 0x62b8d113,
  admixed_eur_eas: 0x73c9e451,
  admixed_eur_afr: 0x84daf562,
};

const PROFILE_DERIVED_YSNPS: Readonly<Record<SyntheticDemoProfile, ReadonlySet<string>>> = {
  nw_european_m223: new Set(['rs17307294', 'rs367573274', 'rs781198385']),
  balkan_ev13: new Set(['rs368977028', 'rs368031074']),
  admixed_eur_eas: new Set(['rs9786153', 'rs16981293']),
  admixed_eur_afr: new Set(['rs9786153', 'rs34276300', 'rs11799226']),
};

const PROFILE_TRAIT_OVERRIDES: Readonly<Record<SyntheticDemoProfile, Readonly<Record<string, string>>>> = {
  nw_european_m223: {
    rs12913832: 'GG',
    rs1800407: 'CC',
    rs16891982: 'GG',
    rs1426654: 'AA',
    rs1805007: 'CT',
    rs1805008: 'CC',
    rs17822931: 'CC',
    rs713598: 'CG',
    rs72921001: 'AC',
    rs3827760: 'AA',
    rs11803731: 'AT',
    rs4988235: 'AA',
    rs182549: 'TT',
    rs1815739: 'CT',
    rs762551: 'AA',
    rs671: 'GG',
    rs1229984: 'CC',
    rs1801133: 'AG',
    rs2282679: 'GT',
    rs174547: 'TT',
    rs9939609: 'AT',
    rs4680: 'AG',
    rs6265: 'CC',
    rs5751876: 'CC',
    rs1801260: 'AA',
    rs73598374: 'CC',
    rs53576: 'GG',
    rs4244285: 'GG',
    rs12248560: 'CT',
    rs4149056: 'CT',
    rs9923231: 'CT',
    rs1799853: 'CC',
    rs1057910: 'AA',
    rs1142345: 'TT',
    rs3918290: 'CC',
    rs429358: 'TT',
    rs7412: 'CC',
    rs6025: 'CC',
    rs1799963: 'GG',
    rs1800562: 'GG',
    rs1799945: 'CG',
    rs28929474: 'CC',
    rs2187668: 'CC',
    rs7903146: 'CC',
    rs10490924: 'GG',
  },
  balkan_ev13: {
    rs12913832: 'AG',
    rs16891982: 'GG',
    rs1426654: 'AA',
    rs17822931: 'CC',
    rs713598: 'GG',
    rs3827760: 'AA',
    rs4988235: 'AG',
    rs182549: 'CT',
    rs1815739: 'CC',
    rs762551: 'AA',
    rs671: 'GG',
    rs1229984: 'CC',
    rs1801133: 'AG',
    rs4244285: 'AG',
    rs429358: 'TT',
    rs7412: 'CT',
    rs6025: 'CC',
    rs1799963: 'GG',
    rs1800562: 'GG',
    rs28929474: 'CC',
    rs1142345: 'TT',
    rs3918290: 'CC',
  },
  admixed_eur_eas: {
    rs12913832: 'AG',
    rs16891982: 'CG',
    rs1426654: 'AG',
    rs17822931: 'CT',
    rs3827760: 'AG',
    rs4988235: 'AG',
    rs182549: 'CT',
    rs671: 'AG',
    rs1229984: 'CT',
    rs762551: 'AC',
    rs4244285: 'AG',
    rs9923231: 'CT',
    rs429358: 'TT',
    rs7412: 'CC',
    rs6025: 'CC',
    rs1799963: 'GG',
    rs1800562: 'GG',
    rs28929474: 'CC',
    rs1142345: 'TT',
    rs3918290: 'CC',
  },
  admixed_eur_afr: {
    rs12913832: 'AG',
    rs16891982: 'CG',
    rs1426654: 'AG',
    rs17822931: 'CC',
    rs3827760: 'AA',
    rs4988235: 'AG',
    rs182549: 'CT',
    rs1815739: 'CC',
    rs762551: 'AA',
    rs671: 'GG',
    rs1229984: 'CC',
    rs429358: 'TT',
    rs7412: 'CC',
    rs6025: 'CC',
    rs1799963: 'GG',
    rs1800562: 'GG',
    rs28929474: 'CC',
    rs1142345: 'TT',
    rs3918290: 'CC',
  },
};

function selectDemoAncestryForLocus(
  profile: SyntheticDemoProfile,
  chrom: number,
  posHg19: number,
): ContinentalAncestryId {
  if (profile === 'nw_european_m223') {
    return chrom % 7 === 0 ? 'EUR_FIN' : 'EUR_NFE';
  }
  if (profile === 'balkan_ev13') {
    return 'EUR_NFE';
  }
  const geom = CHROM_GEOMETRY_BY_NUM.get(chrom);
  const midpoint = geom ? geom.lengthBp / 2 : 50_000_000;
  const secondHalf = posHg19 >= midpoint;
  const useNonEur = chrom % 2 === 0 ? !secondHalf : secondHalf;
  if (profile === 'admixed_eur_eas') {
    return useNonEur ? 'EAS' : 'EUR_NFE';
  }
  return useNonEur ? 'AFR' : 'EUR_NFE';
}

/**
 * Deterministically generate a realistic synthetic 4-column TSV raw genome file containing
 * all AIM, Y-DNA, and trait/health panel markers for local testing without personal DNA.
 */
export function generateSyntheticDemoGenome(profile: SyntheticDemoProfile): string {
  const safeProfile: SyntheticDemoProfile = Object.hasOwn(PROFILE_SEEDS, profile)
    ? profile
    : 'nw_european_m223';
  const rng = mulberry32(PROFILE_SEEDS[safeProfile]);
  const overrides = PROFILE_TRAIT_OVERRIDES[safeProfile];
  const derivedY = PROFILE_DERIVED_YSNPS[safeProfile];

  const rows: { readonly chromRank: number; readonly chrom: string; readonly pos: number; readonly rsid: string; readonly gt: string }[] = [];
  const emitted = new Set<string>();

  for (const aim of AIM_PANEL) {
    emitted.add(aim.rsid);
    const anc = selectDemoAncestryForLocus(safeProfile, aim.chrom, aim.posHg19);
    const overrideGt = Object.hasOwn(overrides, aim.rsid) ? overrides[aim.rsid] : undefined;
    // Keep admixed demo AIM genotypes faithful to local ancestry blocks while preserving overrides on unmixed profiles
    const gt =
      overrideGt && (safeProfile === 'nw_european_m223' || safeProfile === 'balkan_ev13')
        ? overrideGt
        : sampleDiploidGenotype(aim.ref, aim.alt, aim.af[anc], rng);
    rows.push({
      chromRank: aim.chrom,
      chrom: String(aim.chrom),
      pos: aim.posHg19,
      rsid: aim.rsid,
      gt,
    });
  }

  for (const trait of TRAITS_CATALOG) {
    if (emitted.has(trait.rsid)) continue;
    emitted.add(trait.rsid);
    const overrideGt = Object.hasOwn(overrides, trait.rsid) ? overrides[trait.rsid] : undefined;
    const gt = overrideGt ?? sampleDiploidGenotype(trait.ref, trait.alt, 0.15, rng);
    const chromRank =
      trait.chrom === 'X'
        ? 23
        : trait.chrom === 'Y'
          ? 24
          : trait.chrom === 'MT'
            ? 26
            : Number(trait.chrom);
    rows.push({
      chromRank,
      chrom: trait.chrom,
      pos: trait.posHg19,
      rsid: trait.rsid,
      gt,
    });
  }

  for (const ysnp of YDNA_SNP_PANEL) {
    if (emitted.has(ysnp.rsid)) continue;
    emitted.add(ysnp.rsid);
    rows.push({
      chromRank: 24,
      chrom: 'Y',
      pos: ysnp.posHg19,
      rsid: ysnp.rsid,
      gt: derivedY.has(ysnp.rsid) ? ysnp.derivedAllele : ysnp.ancestralAllele,
    });
  }

  // Add synthetic MT reference control markers so hasMtDna QC indicator is exercised
  rows.push(
    { chromRank: 26, chrom: 'MT', pos: 73, rsid: 'rs3087742', gt: 'A' },
    { chromRank: 26, chrom: 'MT', pos: 263, rsid: 'rs2853511', gt: 'G' },
  );

  rows.sort((a, b) => a.chromRank - b.chromRank || a.pos - b.pos || a.rsid.localeCompare(b.rsid));

  const lines: string[] = [
    '# This synthetic demo file simulates a 4-column TSV raw genome export for local client-side testing.',
    `# Synthetic profile: ${safeProfile} (build GRCh37 / hg19; zero real human DNA).`,
    '# rsid\tchromosome\tposition\tgenotype',
  ];
  for (const row of rows) {
    lines.push(`${row.rsid}\t${row.chrom}\t${row.pos}\t${row.gt}`);
  }
  return `${lines.join('\n')}\n`;
}
