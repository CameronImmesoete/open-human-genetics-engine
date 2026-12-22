import {
  G25_DIMENSIONS,
  type ContinentalAncestryId,
  type G25Vector,
  type GroupShare,
  type PaintedChromosome,
  type RawGenomeVendor,
} from './types.js';
import { MODERN_POPULATIONS } from './datasets.js';
import { averageVectors, formatG25Line } from './parser.js';
import {
  AIM_PANEL,
  CONTINENTAL_ANCESTRY_META,
  CONTINENTAL_ANCESTRY_ORDER,
  GENOME_PRIVACY_DISCLAIMER,
  type AimMarkerDefinition,
} from './traitsCatalog.js';
import { MAX_GENOME_LINES } from './genome.js';

/** Minimum contiguous IBS >= 1 shared segment length in centiMorgans (~1 Mb = 1 cM proxy). */
export const MIN_SHARED_SEGMENT_CM = 7.0 as const;

/** Minimum overlapping biallelic SNP count required to call a contiguous IBS >= 1 segment. */
export const MIN_SHARED_SEGMENT_SNPS = 20 as const;

/** Maximum physical gap (bp) bridged inside a single contiguous IBS >= 1 segment (splits ungenotyped centromeres). */
export const MAX_SHARED_SEGMENT_GAP_BP = 10_000_000 as const;

/** Default minimum painted ancestry tract length in cM to suppress Viterbi short-tract noise. */
export const DEFAULT_ADMIXTURE_CLOCK_MIN_TRACT_CM = 15.0 as const;

/** Maximum generation horizon reliably estimable on sparse microarray AIM panels. */
export const MAX_RELIABLE_ADMIXTURE_GENERATIONS = 12 as const;

/** Mandatory caveat for sparse-AIM admixture dating (Pool & Nielsen 2009; Gravel 2012). */
export const ADMIXTURE_CLOCK_CAVEAT =
  'Exponential tract-length admixture dating on a 93-AIM microarray panel is an educational estimate only and is unreliable beyond 12 generations on sparse AIM arrays. Dense phased whole-genome SNP arrays or sequencing are required for older or multi-pulse admixture timing.';

/** Mandatory disclaimer for simulated parental G25 vectors derived from phased AIM alleles. */
export const PARENTAL_SIMULATED_G25_DISCLAIMER =
  'Simulated parental G25 coordinates are macro-continental projections constructed from phased autosomal AIM alleles mapped onto modern continental anchor centroids. They approximate broad continental parental ancestry and are not direct whole-genome Global25 PCA projections.';

export type DuoRelationshipClass =
  | 'Self / Identical Twin'
  | 'Parent-Offspring'
  | 'Full Sibling'
  | '2nd-Degree Relative'
  | '3rd-Degree Relative'
  | 'Distant / Unrelated';

export interface DuoKinshipCounts {
  readonly overlapSnps: number;
  readonly n00: number;
  readonly n11: number;
  readonly n02: number;
  readonly n10: number;
  readonly n01: number;
  readonly ibs0Count: number;
  readonly ibs1Count: number;
  readonly ibs2Count: number;
  readonly ibs0Fraction: number;
  readonly ibs1Fraction: number;
  readonly ibs2Fraction: number;
  /** KING kinship coefficient phi = (N_11 - 2 * N_02) / max(1, N_10 + N_01 + 2 * N_11) (Manichaikul et al. 2010). */
  readonly kinshipPhi: number;
  readonly relationshipClass: DuoRelationshipClass;
}

export interface SharedIbsSegment {
  readonly chrom: number;
  readonly startBp: number;
  readonly endBp: number;
  readonly lengthCm: number;
  readonly snpCount: number;
  readonly ibs0Count: 0;
}

export interface ParentalMacroShare {
  readonly ancestry: ContinentalAncestryId;
  readonly label: string;
  readonly color: string;
  readonly share: number;
}

export interface SimulatedParentalG25 {
  readonly label: string;
  readonly isSimulatedG25: true;
  readonly coords: G25Vector;
  readonly g25Line: string;
  readonly disclaimer: string;
}

export interface DuoPhasingBreakdown {
  readonly applicable: boolean;
  readonly overlappingAimCount: number;
  readonly phasedAimCount: number;
  readonly hetPhasedByHomozygousParentCount: number;
  readonly homozygousPrimaryPhasedCount: number;
  readonly ambiguousBothHetCount: number;
  readonly mendelianErrorCount: number;
  readonly phasedFraction: number;
  readonly sharedParentShares: readonly ParentalMacroShare[];
  readonly otherParentShares: readonly ParentalMacroShare[];
  readonly sharedParentG25: SimulatedParentalG25 | null;
  readonly otherParentG25: SimulatedParentalG25 | null;
  readonly note: string;
}

export interface DuoGenomeAnalysisResult {
  readonly primaryLabel: string;
  readonly relativeLabel: string;
  readonly primaryQc: {
    readonly vendor: RawGenomeVendor;
    readonly totalLines: number;
    readonly autosomalCalledSnps: number;
    readonly truncated: boolean;
  };
  readonly relativeQc: {
    readonly vendor: RawGenomeVendor;
    readonly totalLines: number;
    readonly autosomalCalledSnps: number;
    readonly truncated: boolean;
  };
  readonly kinship: DuoKinshipCounts;
  readonly totalSharedCm: number;
  readonly segmentCount: number;
  readonly longestSegmentCm: number;
  readonly sharedSegments: readonly SharedIbsSegment[];
  readonly duoPhasing: DuoPhasingBreakdown;
  readonly privacyDisclaimer: string;
  readonly citation: string;
}

export interface AdmixtureClockOptions {
  readonly minTractCm?: number;
  readonly generationYears?: number;
  /** Optional genome-wide continental ancestry proportions p_k used for exit rates (1 - p_k). */
  readonly genomeWideShares?: Readonly<Partial<Record<ContinentalAncestryId, number>>>;
}

export interface AdmixtureClockResult {
  readonly admixed: boolean;
  readonly switchCount: number;
  readonly qualifyingTractCount: number;
  readonly filteredShortTractCount: number;
  readonly minTractCm: number;
  readonly meanTractCm: number | null;
  readonly rawGenerations: number | null;
  /** Exit-rate-weighted left-truncated exponential MLE (100 * N) / sum((1 - p_k) * (L_i - minTractCm)); null if > 12 generations or unadmixed. */
  readonly estimatedGenerations: number | null;
  /** Exit-rate-weighted left-truncated exponential MLE (100 * N) / sum((1 - p_k) * (L_i - minTractCm)), null if effective excess <= 1e-6 or unadmixed. */
  readonly truncatedMleGenerations: number | null;
  readonly maxReliableGenerations: number;
  readonly withinReliableHorizon: boolean;
  readonly exceededMaxHorizon: boolean;
  readonly confidenceInterval95: readonly [number, number] | null;
  readonly approxYearsAgo: number | null;
  readonly caveat: string;
  readonly citations: readonly string[];
}

export type MtDnaMacroCladeId =
  | 'H'
  | 'V'
  | 'U'
  | 'K'
  | 'J'
  | 'T'
  | 'I'
  | 'W'
  | 'X'
  | 'L0'
  | 'L1'
  | 'L2'
  | 'L3'
  | 'M'
  | 'N'
  | 'R'
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'F'
  | 'G'
  | 'Z';

export interface MtDnaMarkerEvidence {
  readonly posRcrs: number;
  readonly mutationName: string;
  readonly cladeId: MtDnaMacroCladeId;
  readonly expectedDerived: string;
  readonly status: 'derived' | 'ancestral' | 'ambiguous';
}

export interface MtDnaMacroCallResult {
  readonly detected: boolean;
  readonly vendor: RawGenomeVendor;
  readonly mtLinesScanned: number;
  readonly mtCalledPositions: number;
  readonly truncated: boolean;
  readonly ancestryDnaNoMtWarning: boolean;
  readonly macroClade: MtDnaMacroCladeId | null;
  readonly macroLabel: string | null;
  readonly biogeographicHorizon: BiogeographicHorizon;
  readonly matchedMarkers: number;
  readonly derivedMarkers: number;
  readonly confidence: number;
  readonly evidence: readonly MtDnaMarkerEvidence[];
  readonly note: string;
}

export type BiogeographicHorizon =
  | 'West Eurasian'
  | 'East Eurasian'
  | 'South Asian'
  | 'African'
  | 'Indigenous Americas'
  | 'Broad Eurasian'
  | 'Unknown';

export type AutosomalSharesInput =
  | readonly { readonly ancestry: ContinentalAncestryId; readonly share: number }[]
  | readonly GroupShare[]
  | Readonly<Record<string, number>>;

export interface SexBiasedAdmixtureResult {
  readonly yHaplogroup: string | null;
  readonly mtHaplogroup: string | null;
  readonly paternalHorizon: BiogeographicHorizon;
  readonly maternalHorizon: BiogeographicHorizon;
  readonly dominantAutosomalHorizon: BiogeographicHorizon;
  readonly autosomalHorizonShares: Readonly<Record<Exclude<BiogeographicHorizon, 'Broad Eurasian' | 'Unknown'>, number>>;
  readonly paternalAutosomalShare: number | null;
  readonly maternalAutosomalShare: number | null;
  readonly coverage: 'both' | 'y_only' | 'mt_only' | 'none';
  readonly uniparentalHorizonsMatch: boolean | null;
  readonly discordanceIndex: number;
  readonly classification:
    | 'concordant'
    | 'moderate_sex_bias_signal'
    | 'strong_sex_bias_signal'
    | 'insufficient_uniparental_data';
  readonly summary: string;
  readonly educationalCaveat: string;
  readonly citations: readonly string[];
}

// ---------------------------------------------------------------------------
// Internal DNA base & streaming parser utilities (zero per-line string allocs)
// ---------------------------------------------------------------------------

const BASE_TO_CODE: Readonly<Record<number, number>> = {
  65: 0, // A
  67: 1, // C
  71: 2, // G
  84: 3, // T
};

const COMPLEMENT_CODE = new Uint8Array([3, 2, 1, 0]); // A<->T, C<->G
const CODE_TO_CHAR = ['A', 'C', 'G', 'T'] as const;

function upperAscii(code: number): number {
  return code >= 97 && code <= 122 ? code - 32 : code;
}

function baseCodeFromAscii(code: number): number {
  const u = upperAscii(code);
  const mapped = BASE_TO_CODE[u];
  return mapped === undefined ? -1 : mapped;
}

function isNoCallAscii(code: number): boolean {
  const u = upperAscii(code);
  return u === 45 || u === 48 || u === 78 || u === 63; // '-', '0', 'N', '?'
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

function parsePositiveIntRange(text: string, s: number, e: number): number {
  if (s >= e || e - s > 10) return -1;
  let val = 0;
  for (let i = s; i < e; i++) {
    const d = text.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return -1;
    val = val * 10 + d;
  }
  return val > 0 && val <= 0xffffffff ? val : -1;
}

function parseAutosomeChrom(text: string, s: number, e: number): number {
  let start = s;
  if (
    e - start >= 4 &&
    upperAscii(text.charCodeAt(start)) === 67 &&
    upperAscii(text.charCodeAt(start + 1)) === 72 &&
    upperAscii(text.charCodeAt(start + 2)) === 82
  ) {
    start += 3;
  }
  const len = e - start;
  if (len === 1) {
    const d = text.charCodeAt(start) - 48;
    return d >= 1 && d <= 9 ? d : 0;
  }
  if (len === 2) {
    const d0 = text.charCodeAt(start) - 48;
    const d1 = text.charCodeAt(start + 1) - 48;
    if (d0 >= 1 && d0 <= 2 && d1 >= 0 && d1 <= 9) {
      const c = d0 * 10 + d1;
      return c >= 10 && c <= 22 ? c : 0;
    }
  }
  return 0;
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

function isHeaderToken(text: string, s: number, e: number): boolean {
  const len = e - s;
  if (len === 4) {
    const c0 = upperAscii(text.charCodeAt(s));
    const c1 = upperAscii(text.charCodeAt(s + 1));
    const c2 = upperAscii(text.charCodeAt(s + 2));
    const c3 = upperAscii(text.charCodeAt(s + 3));
    return (
      (c0 === 82 && c1 === 83 && c2 === 73 && c3 === 68) ||
      (c0 === 78 && c1 === 65 && c2 === 77 && c3 === 69)
    );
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

/** Encode a diploid ACGT genotype into a single canonical byte (b1 << 2) | b2 with b1 <= b2, or -1 if invalid/no-call. */
function encodeDiploidGenotype(
  text: string,
  s3: number,
  e3: number,
  s4: number,
  e4: number,
  isFiveCol: boolean,
): number {
  let b1 = -1;
  let b2 = -1;
  if (isFiveCol) {
    if (e3 - s3 !== 1 || e4 - s4 !== 1) return -1;
    b1 = baseCodeFromAscii(text.charCodeAt(s3));
    b2 = baseCodeFromAscii(text.charCodeAt(s4));
  } else {
    if (e3 - s3 !== 2) return -1;
    b1 = baseCodeFromAscii(text.charCodeAt(s3));
    b2 = baseCodeFromAscii(text.charCodeAt(s3 + 1));
  }
  if (b1 < 0 || b2 < 0) return -1;
  return b1 <= b2 ? (b1 << 2) | b2 : (b2 << 2) | b1;
}

/** Encode a haploid ACGT genotype (single base or homozygous pair) into 0..3, or -1 if invalid/het/no-call. */
function encodeHaploidBase(
  text: string,
  s3: number,
  e3: number,
  s4: number,
  e4: number,
  isFiveCol: boolean,
): number {
  if (isFiveCol) {
    const len3 = e3 - s3;
    const len4 = e4 - s4;
    const miss3 = len3 === 0 || (len3 === 1 && isNoCallAscii(text.charCodeAt(s3)));
    const miss4 = len4 === 0 || (len4 === 1 && isNoCallAscii(text.charCodeAt(s4)));
    if (miss3 && miss4) return -1;
    if (miss3) return len4 === 1 ? baseCodeFromAscii(text.charCodeAt(s4)) : -1;
    if (miss4) return len3 === 1 ? baseCodeFromAscii(text.charCodeAt(s3)) : -1;
    if (len3 === 1 && len4 === 1) {
      const b1 = baseCodeFromAscii(text.charCodeAt(s3));
      const b2 = baseCodeFromAscii(text.charCodeAt(s4));
      return b1 >= 0 && b1 === b2 ? b1 : -1;
    }
    return -1;
  }
  const len = e3 - s3;
  if (len === 1) return baseCodeFromAscii(text.charCodeAt(s3));
  if (len === 2) {
    const b1 = baseCodeFromAscii(text.charCodeAt(s3));
    const b2 = baseCodeFromAscii(text.charCodeAt(s3 + 1));
    return b1 >= 0 && b1 === b2 ? b1 : -1;
  }
  return -1;
}

interface ParsedLineTokens {
  s0: number;
  e0: number;
  s1: number;
  e1: number;
  s2: number;
  e2: number;
  s3: number;
  e3: number;
  s4: number;
  e4: number;
  tokCount: number;
  isComma: boolean;
}

function tokenizeGenomeLine(text: string, cur: number, lineEnd: number, out: ParsedLineTokens): void {
  out.tokCount = 0;
  out.isComma = false;

  const tab1 = text.indexOf('\t', cur);
  if (tab1 !== -1 && tab1 < lineEnd) {
    const tab2 = text.indexOf('\t', tab1 + 1);
    if (tab2 !== -1 && tab2 < lineEnd) {
      const tab3 = text.indexOf('\t', tab2 + 1);
      if (tab3 !== -1 && tab3 < lineEnd) {
        out.s0 = cur;
        out.e0 = tab1;
        out.s1 = tab1 + 1;
        out.e1 = tab2;
        out.s2 = tab2 + 1;
        out.e2 = tab3;
        const tab4 = text.indexOf('\t', tab3 + 1);
        if (tab4 !== -1 && tab4 < lineEnd) {
          const tab5 = text.indexOf('\t', tab4 + 1);
          const col4End = tab5 !== -1 && tab5 < lineEnd ? tab5 : lineEnd;
          out.s3 = trimQuotesStart(text, tab3 + 1, tab4);
          out.e3 = trimQuotesEnd(text, out.s3, tab4);
          out.s4 = trimQuotesStart(text, tab4 + 1, col4End);
          out.e4 = trimQuotesEnd(text, out.s4, col4End);
          out.tokCount = out.e4 > out.s4 ? 5 : 4;
        } else {
          out.s3 = trimQuotesStart(text, tab3 + 1, lineEnd);
          out.e3 = trimQuotesEnd(text, out.s3, lineEnd);
          out.tokCount = 4;
        }
        return;
      }
    }
  }

  const comma1 = text.indexOf(',', cur);
  if (comma1 !== -1 && comma1 < lineEnd) {
    out.isComma = true;
    let i = cur;
    let tok = 0;
    while (i <= lineEnd && tok < 5) {
      const nextComma = text.indexOf(',', i);
      const segEnd = nextComma !== -1 && nextComma < lineEnd ? nextComma : lineEnd;
      const ts = trimQuotesStart(text, i, segEnd);
      const te = trimQuotesEnd(text, ts, segEnd);
      if (tok === 0) { out.s0 = ts; out.e0 = te; }
      else if (tok === 1) { out.s1 = ts; out.e1 = te; }
      else if (tok === 2) { out.s2 = ts; out.e2 = te; }
      else if (tok === 3) { out.s3 = ts; out.e3 = te; }
      else { out.s4 = ts; out.e4 = te; }
      tok++;
      if (segEnd >= lineEnd) break;
      i = segEnd + 1;
    }
    out.tokCount = tok;
    return;
  }

  let i = cur;
  let tok = 0;
  while (i < lineEnd && tok < 5) {
    while (i < lineEnd && text.charCodeAt(i) === 32) i++;
    if (i >= lineEnd) break;
    let end = i;
    while (end < lineEnd && text.charCodeAt(end) !== 32) end++;
    const ts = trimQuotesStart(text, i, end);
    const te = trimQuotesEnd(text, ts, end);
    if (tok === 0) { out.s0 = ts; out.e0 = te; }
    else if (tok === 1) { out.s1 = ts; out.e1 = te; }
    else if (tok === 2) { out.s2 = ts; out.e2 = te; }
    else if (tok === 3) { out.s3 = ts; out.e3 = te; }
    else { out.s4 = ts; out.e4 = te; }
    tok++;
    i = end;
  }
  out.tokCount = tok;
}

const AIM_BY_RSNUM: ReadonlyMap<number, AimMarkerDefinition> = (() => {
  const m = new Map<number, AimMarkerDefinition>();
  for (const aim of AIM_PANEL) {
    const num = Number(aim.rsid.slice(2));
    if (Number.isSafeInteger(num) && num > 0) m.set(num, aim);
  }
  return m;
})();

const AIM_BY_POS_KEY: ReadonlyMap<number, AimMarkerDefinition> = (() => {
  const m = new Map<number, AimMarkerDefinition>();
  for (const aim of AIM_PANEL) {
    m.set(aim.chrom * 0x10000000 + aim.posHg19, aim);
  }
  return m;
})();

function isPalindromicCodes(c1: number, c2: number): boolean {
  return (c1 === 0 && c2 === 3) || (c1 === 3 && c2 === 0) || (c1 === 1 && c2 === 2) || (c1 === 2 && c2 === 1);
}

/**
 * Compare two canonical diploid genotype bytes on a biallelic SNP with automatic
 * non-palindromic opposite-strand normalization.
 * Returns -1 (incompatible/triallelic), 0 (N_00 same hom), 1 (N_11 both het),
 * 2 (N_02 opposite hom / IBS0), 3 (N_10 primary het / rel hom), or 4 (N_01 primary hom / rel het).
 */
function classifyBiallelicPair(gt1: number, gt2: number): -1 | 0 | 1 | 2 | 3 | 4 {
  const a1 = gt1 >>> 2;
  const a2 = gt1 & 3;
  let b1 = gt2 >>> 2;
  let b2 = gt2 & 3;

  const maskDirect = (1 << a1) | (1 << a2) | (1 << b1) | (1 << b2);
  let popDirect = 0;
  for (let bit = 0; bit < 4; bit++) {
    if ((maskDirect & (1 << bit)) !== 0) popDirect++;
  }

  if (popDirect > 2) {
    // Attempt non-palindromic strand complement of relative genotype
    if (isPalindromicCodes(a1, a2) || isPalindromicCodes(b1, b2)) return -1;
    const cb1 = COMPLEMENT_CODE[b1];
    const cb2 = COMPLEMENT_CODE[b2];
    const maskComp = (1 << a1) | (1 << a2) | (1 << cb1) | (1 << cb2);
    let popComp = 0;
    for (let bit = 0; bit < 4; bit++) {
      if ((maskComp & (1 << bit)) !== 0) popComp++;
    }
    if (popComp > 2) return -1;
    b1 = cb1 <= cb2 ? cb1 : cb2;
    b2 = cb1 <= cb2 ? cb2 : cb1;
  }

  const het1 = a1 !== a2;
  const het2 = b1 !== b2;
  if (het1 && het2) return 1; // N_11
  if (!het1 && !het2) return a1 === b1 ? 0 : 2; // N_00 or N_02 (IBS0)
  return het1 ? 3 : 4; // N_10 or N_01
}

function classifyKinshipRelationship(phi: number, ibs0Fraction: number, overlapSnps: number): DuoRelationshipClass {
  if (overlapSnps === 0) return 'Distant / Unrelated';
  // Manichaikul et al. (Bioinformatics 2010, Table 1) geometric-mean kinship cutoffs.
  if (phi >= 0.354) return 'Self / Identical Twin';
  if (phi >= 0.177) {
    return ibs0Fraction < 0.002 ? 'Parent-Offspring' : 'Full Sibling';
  }
  if (phi >= 0.0884) return '2nd-Degree Relative';
  if (phi >= 0.0442) return '3rd-Degree Relative';
  return 'Distant / Unrelated';
}

function countAimAltFromByte(gtByte: number, ref: string, alt: string): 0 | 1 | 2 | -1 {
  const refCode = baseCodeFromAscii(ref.charCodeAt(0));
  const altCode = baseCodeFromAscii(alt.charCodeAt(0));
  if (refCode < 0 || altCode < 0) return -1;
  const a1 = gtByte >>> 2;
  const a2 = gtByte & 3;
  if ((a1 === refCode || a1 === altCode) && (a2 === refCode || a2 === altCode)) {
    return ((a1 === altCode ? 1 : 0) + (a2 === altCode ? 1 : 0)) as 0 | 1 | 2;
  }
  if (!isPalindromicCodes(refCode, altCode)) {
    const c1 = COMPLEMENT_CODE[a1];
    const c2 = COMPLEMENT_CODE[a2];
    if ((c1 === refCode || c1 === altCode) && (c2 === refCode || c2 === altCode)) {
      return ((c1 === altCode ? 1 : 0) + (c2 === altCode ? 1 : 0)) as 0 | 1 | 2;
    }
  }
  return -1;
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

/** Estimate 6-way continental macro-ancestry proportions from phased haploid alleles via EM. */
function estimateHaploidSharesEm(
  haploidObs: readonly { readonly marker: AimMarkerDefinition; readonly altAllele: 0 | 1 }[],
): readonly ParentalMacroShare[] {
  const kCount = CONTINENTAL_ANCESTRY_ORDER.length;
  if (haploidObs.length === 0) return [];

  const logEmits: number[][] = new Array(haploidObs.length);
  for (let m = 0; m < haploidObs.length; m++) {
    const obs = haploidObs[m];
    const row = new Array<number>(kCount);
    for (let k = 0; k < kCount; k++) {
      const f = Math.min(0.995, Math.max(0.005, obs.marker.af[CONTINENTAL_ANCESTRY_ORDER[k]]));
      row[k] = obs.altAllele === 1 ? Math.log(f) : Math.log(1 - f);
    }
    logEmits[m] = row;
  }

  const pi = new Array<number>(kCount).fill(1 / kCount);
  const logResp = new Array<number>(kCount);
  const acc = new Array<number>(kCount);

  for (let iter = 0; iter < 24; iter++) {
    for (let k = 0; k < kCount; k++) acc[k] = 0;
    for (let m = 0; m < logEmits.length; m++) {
      const em = logEmits[m];
      for (let k = 0; k < kCount; k++) logResp[k] = Math.log(pi[k]) + em[k];
      const norm = logSumExp(logResp);
      for (let k = 0; k < kCount; k++) acc[k] += Math.exp(logResp[k] - norm);
    }
    let total = 0;
    for (let k = 0; k < kCount; k++) {
      const v = Math.max(0.001, acc[k] / logEmits.length);
      pi[k] = v;
      total += v;
    }
    for (let k = 0; k < kCount; k++) pi[k] /= total;
  }

  return CONTINENTAL_ANCESTRY_ORDER.map((anc, idx) => ({
    ancestry: anc,
    label: CONTINENTAL_ANCESTRY_META[anc].label,
    color: CONTINENTAL_ANCESTRY_META[anc].color,
    share: pi[idx],
  })).sort((a, b) => {
    if (b.share !== a.share) return b.share - a.share;
    return CONTINENTAL_ANCESTRY_ORDER.indexOf(a.ancestry) - CONTINENTAL_ANCESTRY_ORDER.indexOf(b.ancestry);
  });
}

const CONTINENTAL_ANCHOR_IDS: Readonly<Record<ContinentalAncestryId, readonly string[]>> = {
  EUR_NFE: ['mod_german', 'mod_english', 'mod_fr_idf', 'mod_spanish', 'mod_it_tus', 'mod_polish'],
  EUR_FIN: ['mod_finnish', 'mod_estonian', 'mod_lithuanian'],
  AFR: ['mod_mandinka', 'mod_luhya', 'mod_xhosa'],
  EAS: ['mod_han', 'mod_han_south', 'mod_japanese', 'mod_korean'],
  SAS: ['mod_gujarati', 'mod_tamil', 'mod_telugu'],
  AMR: ['mod_maya', 'mod_zapotec', 'mod_karitiana'],
};

let cachedContinentalAnchors: Readonly<Record<ContinentalAncestryId, G25Vector>> | null = null;

function getContinentalG25Anchors(): Readonly<Record<ContinentalAncestryId, G25Vector>> {
  if (cachedContinentalAnchors !== null) return cachedContinentalAnchors;
  const byId = new Map(MODERN_POPULATIONS.map(m => [m.id, m.coords]));
  const out = {} as Record<ContinentalAncestryId, G25Vector>;
  for (const anc of CONTINENTAL_ANCESTRY_ORDER) {
    const vecs: G25Vector[] = [];
    for (const id of CONTINENTAL_ANCHOR_IDS[anc]) {
      const v = byId.get(id);
      if (v) vecs.push(v);
    }
    out[anc] = vecs.length > 0 ? averageVectors(vecs) : (new Array<number>(G25_DIMENSIONS).fill(0) as unknown as G25Vector);
  }
  cachedContinentalAnchors = out;
  return out;
}

function simulateParentalG25FromShares(
  shares: readonly ParentalMacroShare[],
  label: string,
): SimulatedParentalG25 | null {
  if (shares.length === 0) return null;
  const anchors = getContinentalG25Anchors();
  const vec = new Array<number>(G25_DIMENSIONS).fill(0);
  let total = 0;
  for (const item of shares) total += item.share;
  if (total <= 0) return null;

  for (const item of shares) {
    const w = item.share / total;
    const anchor = anchors[item.ancestry];
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      vec[k] += w * anchor[k];
    }
  }
  const coords = vec as unknown as G25Vector;
  const safeLabel = label.replace(/[\s,]+/g, '_');
  return {
    label: safeLabel,
    isSimulatedG25: true,
    coords,
    g25Line: formatG25Line(safeLabel, coords, 6),
    disclaimer: PARENTAL_SIMULATED_G25_DISCLAIMER,
  };
}

/**
 * Single-pass streaming pairwise genome comparator for 4-column TSV, 5-column split-allele TSV,
 * and quoted CSV raw autosomal exports (chr1..chr22). Computes KING kinship phi (Manichaikul et al. 2010),
 * contiguous IBS >= 1 shared segments (>= 7.0 cM proxy, 0 IBS0 tolerance), and exact Mendelian
 * duo phasing (75 to 85% phased AIMs on Parent-Offspring pairs) with separate simulated parental
 * G25 vectors. Zero raw SNP genotypes are retained in or leaked from the return value.
 */
interface ChromTypedBuffer {
  pos: Uint32Array;
  gt: Uint8Array;
  len: number;
  sorted: boolean;
  lastBp: number;
}

function createChromBuffers(): ChromTypedBuffer[] {
  const bufs: ChromTypedBuffer[] = new Array(23);
  for (let c = 1; c <= 22; c++) {
    bufs[c] = {
      pos: new Uint32Array(256),
      gt: new Uint8Array(256),
      len: 0,
      sorted: true,
      lastBp: -1,
    };
  }
  return bufs;
}

function pushChromSnp(buf: ChromTypedBuffer, bp: number, gtByte: number): void {
  const idx = buf.len;
  if (idx === buf.pos.length) {
    const nextCap = idx * 2;
    const nextPos = new Uint32Array(nextCap);
    nextPos.set(buf.pos);
    const nextGt = new Uint8Array(nextCap);
    nextGt.set(buf.gt);
    buf.pos = nextPos;
    buf.gt = nextGt;
  }
  if (idx > 0 && bp < buf.lastBp) {
    buf.sorted = false;
  }
  buf.pos[idx] = bp;
  buf.gt[idx] = gtByte;
  buf.lastBp = bp;
  buf.len = idx + 1;
}

const DISCORDANT_DUPLICATE_GT = 255;

function sortAndDedupeChromBuffer(buf: ChromTypedBuffer): void {
  const m = buf.len;
  if (m <= 1) return;
  let posArr = buf.pos;
  let gtArr = buf.gt;
  if (!buf.sorted) {
    const order = new Int32Array(m);
    for (let i = 0; i < m; i++) order[i] = i;
    order.sort((a, b) => posArr[a] - posArr[b] || a - b);
    const nextPos = new Uint32Array(m);
    const nextGt = new Uint8Array(m);
    for (let i = 0; i < m; i++) {
      const oi = order[i];
      nextPos[i] = posArr[oi];
      nextGt[i] = gtArr[oi];
    }
    posArr = nextPos;
    gtArr = nextGt;
    buf.pos = posArr;
    buf.gt = gtArr;
    buf.sorted = true;
  }

  let write = 0;
  let hasDiscordant = false;
  for (let i = 1; i < m; i++) {
    if (posArr[i] === posArr[write]) {
      if (gtArr[write] !== gtArr[i]) {
        gtArr[write] = DISCORDANT_DUPLICATE_GT;
        hasDiscordant = true;
      }
    } else {
      write += 1;
      if (write !== i) {
        posArr[write] = posArr[i];
        gtArr[write] = gtArr[i];
      }
    }
  }
  const uniqueLen = write + 1;
  if (!hasDiscordant) {
    buf.len = uniqueLen;
    return;
  }
  let clean = 0;
  for (let i = 0; i < uniqueLen; i++) {
    if (gtArr[i] === DISCORDANT_DUPLICATE_GT) continue;
    if (clean !== i) {
      posArr[clean] = posArr[i];
      gtArr[clean] = gtArr[i];
    }
    clean += 1;
  }
  buf.len = clean;
}

export function analyzeDuoGenomes(
  primaryText: string,
  relativeText: string,
  options: { readonly primaryLabel?: string; readonly relativeLabel?: string } = {},
): DuoGenomeAnalysisResult {
  const primaryLabel = options.primaryLabel?.trim() || 'Primary';
  const relativeLabel = options.relativeLabel?.trim() || 'Relative';

  // Pass 1: stream primaryText into compact flat Uint32Array/Uint8Array buffers (5 B/SNP) + 93 AIM calls.
  const primaryBufs = createChromBuffers();
  const primaryAims = new Map<string, number>();

  const tok: ParsedLineTokens = {
    s0: 0, e0: 0, s1: 0, e1: 0, s2: 0, e2: 0, s3: 0, e3: 0, s4: 0, e4: 0,
    tokCount: 0, isComma: false,
  };

  let pVendorHint: RawGenomeVendor = 'unknown';
  let pSawCsv = false;
  let pSawFive = false;
  let pSawFour = false;
  let pLines = 0;
  let pAutoCalled = 0;
  let pTrunc = false;

  if (typeof primaryText === 'string' && primaryText.length > 0) {
    const len = primaryText.length;
    let pos = primaryText.charCodeAt(0) === 0xfeff ? 1 : 0;
    while (pos < len) {
      if (pLines >= MAX_GENOME_LINES) {
        pTrunc = true;
        break;
      }
      let nl = primaryText.indexOf('\n', pos);
      if (nl === -1) nl = len;
      const lineEnd = nl > pos && primaryText.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      pLines++;

      let cur = pos;
      while (cur < lineEnd && (primaryText.charCodeAt(cur) === 32 || primaryText.charCodeAt(cur) === 9)) cur++;
      if (cur < lineEnd) {
        if (primaryText.charCodeAt(cur) === 35) {
          if (pVendorHint === 'unknown') {
            const lower = primaryText.slice(cur, Math.min(lineEnd, cur + 200)).toLowerCase();
            if (lower.includes('23andme')) pVendorHint = '23andme';
            else if (lower.includes('ancestrydna')) pVendorHint = 'ancestrydna';
            else if (lower.includes('myheritage') || lower.includes('family tree dna') || lower.includes('ftdna')) {
              pVendorHint = 'myheritage_ftdna';
            }
          }
        } else {
          tokenizeGenomeLine(primaryText, cur, lineEnd, tok);
          if (tok.tokCount >= 4) {
            const bp = parsePositiveIntRange(primaryText, tok.s2, tok.e2);
            if (bp > 0) {
              const isFive = !tok.isComma && tok.tokCount >= 5;
              if (tok.isComma) pSawCsv = true;
              else if (isFive) pSawFive = true;
              else pSawFour = true;

              const chrom = parseAutosomeChrom(primaryText, tok.s1, tok.e1);
              if (chrom >= 1 && chrom <= 22) {
                const gtByte = encodeDiploidGenotype(primaryText, tok.s3, tok.e3, tok.s4, tok.e4, isFive);
                if (gtByte >= 0) {
                  pAutoCalled++;
                  pushChromSnp(primaryBufs[chrom], bp, gtByte);
                  const rsNum = parseRsidNumber(primaryText, tok.s0, tok.e0);
                  const aim = (rsNum > 0 ? AIM_BY_RSNUM.get(rsNum) : undefined) ?? AIM_BY_POS_KEY.get(chrom * 0x10000000 + bp);
                  if (aim) primaryAims.set(aim.rsid, gtByte);
                }
              }
            } else if (isHeaderToken(primaryText, tok.s0, tok.e0)) {
              if (tok.isComma && pVendorHint === 'unknown') pVendorHint = 'myheritage_ftdna';
              else if (tok.tokCount >= 5 && pVendorHint === 'unknown') {
                if (primaryText.slice(tok.s3, tok.e3).toLowerCase().startsWith('allele')) pVendorHint = 'ancestrydna';
              }
            }
          }
        }
      }
      pos = nl + 1;
    }
  }

  let primaryVendor: RawGenomeVendor = pVendorHint;
  if (pAutoCalled === 0 && !pSawCsv && !pSawFive && !pSawFour) primaryVendor = 'unknown';
  else if (primaryVendor === 'unknown') {
    if (pSawCsv) primaryVendor = 'myheritage_ftdna';
    else if (pSawFive) primaryVendor = 'ancestrydna';
    else if (pSawFour) primaryVendor = 'generic_tsv';
  }

  // Pass 2: stream relativeText into flat typed-array buffers + 93 AIM calls (zero hash Maps/Sets).
  const relativeBufs = createChromBuffers();
  const relativeAims = new Map<string, number>();

  let rVendorHint: RawGenomeVendor = 'unknown';
  let rSawCsv = false;
  let rSawFive = false;
  let rSawFour = false;
  let rLines = 0;
  let rAutoCalled = 0;
  let rTrunc = false;

  if (typeof relativeText === 'string' && relativeText.length > 0) {
    const len = relativeText.length;
    let pos = relativeText.charCodeAt(0) === 0xfeff ? 1 : 0;
    while (pos < len) {
      if (rLines >= MAX_GENOME_LINES) {
        rTrunc = true;
        break;
      }
      let nl = relativeText.indexOf('\n', pos);
      if (nl === -1) nl = len;
      const lineEnd = nl > pos && relativeText.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      rLines++;

      let cur = pos;
      while (cur < lineEnd && (relativeText.charCodeAt(cur) === 32 || relativeText.charCodeAt(cur) === 9)) cur++;
      if (cur < lineEnd) {
        if (relativeText.charCodeAt(cur) === 35) {
          if (rVendorHint === 'unknown') {
            const lower = relativeText.slice(cur, Math.min(lineEnd, cur + 200)).toLowerCase();
            if (lower.includes('23andme')) rVendorHint = '23andme';
            else if (lower.includes('ancestrydna')) rVendorHint = 'ancestrydna';
            else if (lower.includes('myheritage') || lower.includes('family tree dna') || lower.includes('ftdna')) {
              rVendorHint = 'myheritage_ftdna';
            }
          }
        } else {
          tokenizeGenomeLine(relativeText, cur, lineEnd, tok);
          if (tok.tokCount >= 4) {
            const bp = parsePositiveIntRange(relativeText, tok.s2, tok.e2);
            if (bp > 0) {
              const isFive = !tok.isComma && tok.tokCount >= 5;
              if (tok.isComma) rSawCsv = true;
              else if (isFive) rSawFive = true;
              else rSawFour = true;

              const chrom = parseAutosomeChrom(relativeText, tok.s1, tok.e1);
              if (chrom >= 1 && chrom <= 22) {
                const gt2 = encodeDiploidGenotype(relativeText, tok.s3, tok.e3, tok.s4, tok.e4, isFive);
                if (gt2 >= 0) {
                  rAutoCalled++;
                  pushChromSnp(relativeBufs[chrom], bp, gt2);
                  const rsNum = parseRsidNumber(relativeText, tok.s0, tok.e0);
                  const aim = (rsNum > 0 ? AIM_BY_RSNUM.get(rsNum) : undefined) ?? AIM_BY_POS_KEY.get(chrom * 0x10000000 + bp);
                  if (aim) relativeAims.set(aim.rsid, gt2);
                }
              }
            } else if (isHeaderToken(relativeText, tok.s0, tok.e0)) {
              if (tok.isComma && rVendorHint === 'unknown') rVendorHint = 'myheritage_ftdna';
              else if (tok.tokCount >= 5 && rVendorHint === 'unknown') {
                if (relativeText.slice(tok.s3, tok.e3).toLowerCase().startsWith('allele')) rVendorHint = 'ancestrydna';
              }
            }
          }
        }
      }
      pos = nl + 1;
    }
  }

  let relativeVendor: RawGenomeVendor = rVendorHint;
  if (rAutoCalled === 0 && !rSawCsv && !rSawFive && !rSawFour) relativeVendor = 'unknown';
  else if (relativeVendor === 'unknown') {
    if (rSawCsv) relativeVendor = 'myheritage_ftdna';
    else if (rSawFive) relativeVendor = 'ancestrydna';
    else if (rSawFour) relativeVendor = 'generic_tsv';
  }

  // Pass 3: O(n + m) two-pointer merge per chromosome computing exact KING counts and contiguous
  // IBS >= 1 shared segments (>= 7.0 cM using ~1 Mb = 1 cM proxy, 0 IBS0 tolerance) with zero hash tables.
  let n00 = 0;
  let n11 = 0;
  let n02 = 0;
  let n10 = 0;
  let n01 = 0;

  const sharedSegments: SharedIbsSegment[] = [];
  let totalSharedCm = 0;
  let longestSegmentCm = 0;

  for (let c = 1; c <= 22; c++) {
    const pBuf = primaryBufs[c];
    const rBuf = relativeBufs[c];
    if (pBuf.len === 0 || rBuf.len === 0) continue;

    sortAndDedupeChromBuffer(pBuf);
    sortAndDedupeChromBuffer(rBuf);
    if (pBuf.len === 0 || rBuf.len === 0) continue;

    const pPos = pBuf.pos;
    const pGt = pBuf.gt;
    const pLen = pBuf.len;
    const rPos = rBuf.pos;
    const rGt = rBuf.gt;
    const rLen = rBuf.len;

    let runStartBp = -1;
    let runEndBp = -1;
    let runCount = 0;

    const flushRun = (): void => {
      if (runCount >= MIN_SHARED_SEGMENT_SNPS && runStartBp >= 0 && runEndBp > runStartBp) {
        const lengthCm = (runEndBp - runStartBp) / 1_000_000;
        if (lengthCm >= MIN_SHARED_SEGMENT_CM) {
          const roundedCm = Number(lengthCm.toFixed(2));
          sharedSegments.push({
            chrom: c,
            startBp: runStartBp,
            endBp: runEndBp,
            lengthCm: roundedCm,
            snpCount: runCount,
            ibs0Count: 0,
          });
          totalSharedCm += lengthCm;
          if (lengthCm > longestSegmentCm) longestSegmentCm = lengthCm;
        }
      }
      runStartBp = -1;
      runEndBp = -1;
      runCount = 0;
    };

    let pi = 0;
    let ri = 0;
    while (pi < pLen && ri < rLen) {
      const bp1 = pPos[pi];
      const bp2 = rPos[ri];
      if (bp1 < bp2) {
        pi++;
      } else if (bp2 < bp1) {
        ri++;
      } else {
        const cls = classifyBiallelicPair(pGt[pi], rGt[ri]);
        if (cls >= 0) {
          let ibs = 2;
          if (cls === 0) { n00++; ibs = 2; }
          else if (cls === 1) { n11++; ibs = 2; }
          else if (cls === 2) { n02++; ibs = 0; }
          else if (cls === 3) { n10++; ibs = 1; }
          else { n01++; ibs = 1; }

          if (ibs === 0) {
            flushRun();
          } else {
            if (runCount > 0 && bp1 - runEndBp > MAX_SHARED_SEGMENT_GAP_BP) {
              flushRun();
            }
            if (runCount === 0) runStartBp = bp1;
            runEndBp = bp1;
            runCount++;
          }
        }
        pi++;
        ri++;
      }
    }
    flushRun();
  }

  const overlapSnps = n00 + n11 + n02 + n10 + n01;
  const ibs0Count = n02;
  const ibs1Count = n10 + n01;
  const ibs2Count = n00 + n11;
  const denom = Math.max(1, overlapSnps);
  const ibs0Fraction = ibs0Count / denom;
  const ibs1Fraction = ibs1Count / denom;
  const ibs2Fraction = ibs2Count / denom;
  const kinshipPhi =
    overlapSnps === 0 ? 0 : (n11 - 2 * n02) / Math.max(1, n10 + n01 + 2 * n11);
  const relationshipClass = classifyKinshipRelationship(kinshipPhi, ibs0Fraction, overlapSnps);

  // Mendelian Duo Phasing across AIM_PANEL (exact phase on Parent-Offspring pairs).
  const sharedParentObs: { readonly marker: AimMarkerDefinition; readonly altAllele: 0 | 1 }[] = [];
  const otherParentObs: { readonly marker: AimMarkerDefinition; readonly altAllele: 0 | 1 }[] = [];
  let overlappingAimCount = 0;
  let hetPhasedCount = 0;
  let homPhasedCount = 0;
  let ambiguousBothHetCount = 0;
  let mendelianErrorCount = 0;

  for (let i = 0; i < AIM_PANEL.length; i++) {
    const aim = AIM_PANEL[i];
    const pByte = primaryAims.get(aim.rsid);
    const rByte = relativeAims.get(aim.rsid);
    if (pByte === undefined || rByte === undefined) continue;

    const pAlt = countAimAltFromByte(pByte, aim.ref, aim.alt);
    const rAlt = countAimAltFromByte(rByte, aim.ref, aim.alt);
    if (pAlt < 0 || rAlt < 0) continue;

    overlappingAimCount++;
    if ((pAlt === 0 && rAlt === 2) || (pAlt === 2 && rAlt === 0)) {
      mendelianErrorCount++;
      continue;
    }

    if (pAlt === 0 || pAlt === 2) {
      const allele: 0 | 1 = pAlt === 2 ? 1 : 0;
      sharedParentObs.push({ marker: aim, altAllele: allele });
      otherParentObs.push({ marker: aim, altAllele: allele });
      homPhasedCount++;
    } else if (rAlt === 0 || rAlt === 2) {
      // Primary is heterozygous (AB) and parent is homozygous (AA or BB): exact Mendelian phase.
      const transmitted: 0 | 1 = rAlt === 2 ? 1 : 0;
      const untransmitted: 0 | 1 = transmitted === 1 ? 0 : 1;
      sharedParentObs.push({ marker: aim, altAllele: transmitted });
      otherParentObs.push({ marker: aim, altAllele: untransmitted });
      hetPhasedCount++;
    } else {
      ambiguousBothHetCount++;
    }
  }

  const phasedAimCount = hetPhasedCount + homPhasedCount;
  const phasedFraction = overlappingAimCount > 0 ? phasedAimCount / overlappingAimCount : 0;
  const duoApplicable = relationshipClass === 'Parent-Offspring' && phasedAimCount > 0;

  let sharedParentShares: readonly ParentalMacroShare[] = [];
  let otherParentShares: readonly ParentalMacroShare[] = [];
  let sharedParentG25: SimulatedParentalG25 | null = null;
  let otherParentG25: SimulatedParentalG25 | null = null;
  let phasingNote: string;

  if (duoApplicable) {
    sharedParentShares = estimateHaploidSharesEm(sharedParentObs);
    otherParentShares = estimateHaploidSharesEm(otherParentObs);
    sharedParentG25 = simulateParentalG25FromShares(
      sharedParentShares,
      `${primaryLabel}_SharedParent_${relativeLabel}_SimG25`,
    );
    otherParentG25 = simulateParentalG25FromShares(
      otherParentShares,
      `${primaryLabel}_OtherParent_SimG25`,
    );
    phasingNote = `Exact Mendelian duo phasing resolved ${phasedAimCount}/${overlappingAimCount} (${(phasedFraction * 100).toFixed(1)}%) overlapping AIMs (${hetPhasedCount} heterozygous sites phased by homozygous parent, ${homPhasedCount} homozygous primary sites, ${ambiguousBothHetCount} doubly heterozygous sites unphased).`;
  } else if (relationshipClass === 'Parent-Offspring') {
    phasingNote = 'Parent-Offspring kinship detected, but zero overlapping AIM panel markers were present for Mendelian phasing.';
  } else {
    phasingNote = `Mendelian duo phasing requires a confirmed Parent-Offspring pair (kinship ~ 0.25 with near-zero IBS0). Detected class: ${relationshipClass}.`;
  }

  return {
    primaryLabel,
    relativeLabel,
    primaryQc: {
      vendor: primaryVendor,
      totalLines: pLines,
      autosomalCalledSnps: pAutoCalled,
      truncated: pTrunc,
    },
    relativeQc: {
      vendor: relativeVendor,
      totalLines: rLines,
      autosomalCalledSnps: rAutoCalled,
      truncated: rTrunc,
    },
    kinship: {
      overlapSnps,
      n00,
      n11,
      n02,
      n10,
      n01,
      ibs0Count,
      ibs1Count,
      ibs2Count,
      ibs0Fraction,
      ibs1Fraction,
      ibs2Fraction,
      kinshipPhi,
      relationshipClass,
    },
    totalSharedCm: Number(totalSharedCm.toFixed(2)),
    segmentCount: sharedSegments.length,
    longestSegmentCm: Number(longestSegmentCm.toFixed(2)),
    sharedSegments,
    duoPhasing: {
      applicable: duoApplicable,
      overlappingAimCount,
      phasedAimCount,
      hetPhasedByHomozygousParentCount: hetPhasedCount,
      homozygousPrimaryPhasedCount: homPhasedCount,
      ambiguousBothHetCount,
      mendelianErrorCount,
      phasedFraction,
      sharedParentShares,
      otherParentShares,
      sharedParentG25,
      otherParentG25,
      note: phasingNote,
    },
    privacyDisclaimer: GENOME_PRIVACY_DISCLAIMER,
    citation: 'Manichaikul et al. (2010), Bioinformatics 26(22):2867-2873, doi:10.1093/bioinformatics/btq559',
  };
}

// ---------------------------------------------------------------------------
// G2-B: Exponential Tract-Length Admixture Clock (Pool & Nielsen 2009 / Gravel 2012)
// ---------------------------------------------------------------------------

/** Wilson-Hilferty cube-root approximation to chi-square(df) / df quantiles for 95% exponential MLE CIs. */
function chiSquareOverDfQuantile(df: number, z: number): number {
  const twoOverNineDf = 2 / (9 * df);
  const inner = 1 - twoOverNineDf + z * Math.sqrt(twoOverNineDf);
  const clamped = Math.max(0.05, inner);
  return clamped * clamped * clamped;
}

const MIN_GENOME_WIDE_ANCESTRY_SHARE = 0.01;
const MIN_ANCESTRY_EXIT_RATE = 0.02;

/** Resolve normalized genome-wide ancestry shares p_k from explicit options or painted autosomal bp. */
function resolveAdmixtureClockShares(
  paintedChromosomes: readonly PaintedChromosome[],
  supplied?: Readonly<Partial<Record<ContinentalAncestryId, number>>>,
): Map<ContinentalAncestryId, number> {
  const shares = new Map<ContinentalAncestryId, number>();

  if (supplied !== undefined && supplied !== null && typeof supplied === 'object') {
    let valid = true;
    let sum = 0;
    const rawEntries: [ContinentalAncestryId, number][] = [];
    for (let i = 0; i < CONTINENTAL_ANCESTRY_ORDER.length; i++) {
      const anc = CONTINENTAL_ANCESTRY_ORDER[i];
      if (!Object.hasOwn(supplied, anc)) continue;
      const val = supplied[anc];
      if (val === undefined) continue;
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
        valid = false;
        break;
      }
      if (val > 0) {
        rawEntries.push([anc, val]);
        sum += val;
      }
    }
    if (valid && sum > 0) {
      for (let i = 0; i < rawEntries.length; i++) {
        shares.set(rawEntries[i][0], rawEntries[i][1] / sum);
      }
      return shares;
    }
  }

  const bpByAncestry = new Map<ContinentalAncestryId, number>();
  let totalPaintedBp = 0;
  for (let i = 0; i < paintedChromosomes.length; i++) {
    const segs = paintedChromosomes[i].segments;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      const spanBp =
        Number.isFinite(seg.endBp) && Number.isFinite(seg.startBp)
          ? Math.max(0, seg.endBp - seg.startBp)
          : 0;
      if (spanBp > 0) {
        bpByAncestry.set(seg.ancestry, (bpByAncestry.get(seg.ancestry) ?? 0) + spanBp);
        totalPaintedBp += spanBp;
      }
    }
  }
  if (totalPaintedBp > 0) {
    for (const [anc, bp] of bpByAncestry) {
      shares.set(anc, bp / totalPaintedBp);
    }
  }
  return shares;
}

/**
 * Estimate generations since a single-pulse admixture event from HMM-painted autosomal
 * chromosomes using the Pool & Nielsen (2009) / Gravel (2012) exit-rate-weighted
 * left-truncated exponential MLE t_hat = (100 * N) / sum((1 - p_k) * (L_i - minTractCm)),
 * retaining intact single-segment chromosomes whenever >= 2 ancestries (p_k >= 0.01) exist
 * genome-wide, filtering tracts with L_i < L_min (default 15 cM) or 1 - p_k <= 0.02, and
 * hard-gating estimates to t <= 12 generations.
 */
export function estimateAdmixtureClock(
  paintedChromosomes: readonly PaintedChromosome[],
  options: AdmixtureClockOptions = {},
): AdmixtureClockResult {
  const rawMinTract = options.minTractCm;
  const minTractCm =
    typeof rawMinTract === 'number' && Number.isFinite(rawMinTract)
      ? Math.max(0, rawMinTract)
      : DEFAULT_ADMIXTURE_CLOCK_MIN_TRACT_CM;
  const rawGenYears = options.generationYears;
  const generationYears = Math.max(
    15,
    Math.min(40, typeof rawGenYears === 'number' && Number.isFinite(rawGenYears) ? rawGenYears : 28),
  );
  const citations = [
    'Pool & Nielsen (2009), Genetics 181(2):711-719, doi:10.1534/genetics.108.098095',
    'Gravel (2012), Genetics 191(2):607-627, doi:10.1534/genetics.112.139808',
  ] as const;

  const ancestryShares = resolveAdmixtureClockShares(paintedChromosomes, options.genomeWideShares);
  let distinctAncestryCount = 0;
  for (const share of ancestryShares.values()) {
    if (share >= MIN_GENOME_WIDE_ANCESTRY_SHARE) {
      distinctAncestryCount++;
    }
  }

  let switchCount = 0;
  for (let i = 0; i < paintedChromosomes.length; i++) {
    const segs = paintedChromosomes[i].segments;
    for (let s = 1; s < segs.length; s++) {
      if (segs[s].ancestry !== segs[s - 1].ancestry) {
        switchCount++;
      }
    }
  }

  const admixed = distinctAncestryCount >= 2;
  if (!admixed) {
    return {
      admixed: false,
      switchCount,
      qualifyingTractCount: 0,
      filteredShortTractCount: 0,
      minTractCm,
      meanTractCm: null,
      rawGenerations: null,
      estimatedGenerations: null,
      truncatedMleGenerations: null,
      maxReliableGenerations: MAX_RELIABLE_ADMIXTURE_GENERATIONS,
      withinReliableHorizon: false,
      exceededMaxHorizon: false,
      confidenceInterval95: null,
      approxYearsAgo: null,
      caveat: `Fewer than 2 continental ancestries (>= 1% genome-wide share) were detected. ${ADMIXTURE_CLOCK_CAVEAT}`,
      citations,
    };
  }

  let filteredShortTractCount = 0;
  const qualifyingTracts: { readonly lenCm: number; readonly exitRate: number }[] = [];

  for (let i = 0; i < paintedChromosomes.length; i++) {
    const segs = paintedChromosomes[i].segments;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      const spanBp =
        Number.isFinite(seg.endBp) && Number.isFinite(seg.startBp)
          ? Math.max(0, seg.endBp - seg.startBp)
          : 0;
      if (spanBp <= 0) continue;

      const pAnc = ancestryShares.get(seg.ancestry) ?? 0;
      const exitRate = 1 - pAnc;
      if (exitRate <= MIN_ANCESTRY_EXIT_RATE) continue;

      const lenCm = spanBp / 1_000_000;
      if (lenCm >= minTractCm) {
        qualifyingTracts.push({ lenCm, exitRate });
      } else {
        filteredShortTractCount++;
      }
    }
  }

  if (qualifyingTracts.length === 0) {
    const emptyDetail =
      filteredShortTractCount > 0
        ? `All ${filteredShortTractCount} eligible tract(s) were shorter than ${minTractCm} cM.`
        : `No qualifying tracts with exit rate (1 - p_k) > ${MIN_ANCESTRY_EXIT_RATE} and length >= ${minTractCm} cM were found.`;
    return {
      admixed: true,
      switchCount,
      qualifyingTractCount: 0,
      filteredShortTractCount,
      minTractCm,
      meanTractCm: null,
      rawGenerations: null,
      estimatedGenerations: null,
      truncatedMleGenerations: null,
      maxReliableGenerations: MAX_RELIABLE_ADMIXTURE_GENERATIONS,
      withinReliableHorizon: false,
      exceededMaxHorizon: true,
      confidenceInterval95: null,
      approxYearsAgo: null,
      caveat: `${emptyDetail} ${ADMIXTURE_CLOCK_CAVEAT}`,
      citations,
    };
  }

  const nTracts = qualifyingTracts.length;
  let sumCm = 0;
  let effectiveTotal = 0;
  let effectiveExcess = 0;
  for (let i = 0; i < nTracts; i++) {
    const { lenCm, exitRate } = qualifyingTracts[i];
    sumCm += lenCm;
    effectiveTotal += exitRate * lenCm;
    effectiveExcess += exitRate * (lenCm - minTractCm);
  }
  const meanTractCm = sumCm / nTracts;
  const rawGenerations = (100 * nTracts) / Math.max(1e-6, effectiveTotal);
  const truncatedMleRaw =
    minTractCm > 0
      ? effectiveExcess > 1e-6
        ? (100 * nTracts) / effectiveExcess
        : null
      : rawGenerations;
  const truncatedMleGenerations =
    truncatedMleRaw !== null ? Number(truncatedMleRaw.toFixed(2)) : null;

  const primaryGenerations = minTractCm > 0 ? truncatedMleRaw : rawGenerations;
  const exceededMaxHorizon =
    primaryGenerations === null || primaryGenerations > MAX_RELIABLE_ADMIXTURE_GENERATIONS;
  const withinReliableHorizon = !exceededMaxHorizon && nTracts >= 2;

  if (exceededMaxHorizon || primaryGenerations === null) {
    const horizonDetail =
      primaryGenerations === null
        ? `Mean qualifying tract length (${meanTractCm.toFixed(2)} cM) sits at the ${minTractCm} cM truncation floor and exceeds the ${MAX_RELIABLE_ADMIXTURE_GENERATIONS}-generation reliability gate.`
        : `Left-truncated tract-length MLE (${primaryGenerations.toFixed(1)} generations) exceeds the ${MAX_RELIABLE_ADMIXTURE_GENERATIONS}-generation reliability gate.`;
    return {
      admixed: true,
      switchCount,
      qualifyingTractCount: nTracts,
      filteredShortTractCount,
      minTractCm,
      meanTractCm: Number(meanTractCm.toFixed(2)),
      rawGenerations: Number(rawGenerations.toFixed(2)),
      estimatedGenerations: null,
      truncatedMleGenerations,
      maxReliableGenerations: MAX_RELIABLE_ADMIXTURE_GENERATIONS,
      withinReliableHorizon: false,
      exceededMaxHorizon: true,
      confidenceInterval95: null,
      approxYearsAgo: null,
      caveat: `${horizonDetail} ${ADMIXTURE_CLOCK_CAVEAT}`,
      citations,
    };
  }

  const df = 2 * nTracts;
  const ciLow = Math.max(0, primaryGenerations * chiSquareOverDfQuantile(df, -1.96));
  const ciHigh = Math.min(
    MAX_RELIABLE_ADMIXTURE_GENERATIONS,
    primaryGenerations * chiSquareOverDfQuantile(df, 1.96),
  );

  const estGen = Number(primaryGenerations.toFixed(2));
  return {
    admixed: true,
    switchCount,
    qualifyingTractCount: nTracts,
    filteredShortTractCount,
    minTractCm,
    meanTractCm: Number(meanTractCm.toFixed(2)),
    rawGenerations: Number(rawGenerations.toFixed(2)),
    estimatedGenerations: estGen,
    truncatedMleGenerations,
    maxReliableGenerations: MAX_RELIABLE_ADMIXTURE_GENERATIONS,
    withinReliableHorizon,
    exceededMaxHorizon: false,
    confidenceInterval95: [
      Number(Math.min(estGen, ciLow).toFixed(2)),
      Number(Math.max(estGen, ciHigh).toFixed(2)),
    ],
    approxYearsAgo: Math.round(estGen * generationYears),
    caveat: ADMIXTURE_CLOCK_CAVEAT,
    citations,
  };
}

// ---------------------------------------------------------------------------
// G2-C: Clean-Room rCRS / PhyloTree Build 17 mtDNA Macro-Clade Caller
// ---------------------------------------------------------------------------

interface MtCladeMarkerSpec {
  readonly pos: number;
  readonly name: string;
  readonly derived: 'A' | 'C' | 'G' | 'T';
  readonly ancestral: 'A' | 'C' | 'G' | 'T';
  readonly diagnostic: boolean;
}

interface MtCladeDefinition {
  readonly id: MtDnaMacroCladeId;
  readonly label: string;
  readonly depth: number;
  readonly horizon: BiogeographicHorizon;
  readonly markers: readonly MtCladeMarkerSpec[];
}

/**
 * Clean-room open PhyloTree Build 17 (van Oven & Kayser 2009) / rCRS (NC_012920.1,
 * Andrews et al. 1999) published defining SNP table across 23 global mtDNA macro-clades.
 * Note: rCRS itself belongs to haplogroup H2a2a1, so H/HV/R0/R/N backbone sites carry
 * derived alleles in rCRS (e.g., 2706A, 7028C, 14766C, 12705C, 10873T).
 */
export const MTDNA_MACRO_CLADE_TABLE: readonly MtCladeDefinition[] = [
  {
    id: 'L0',
    label: 'Haplogroup L0 (Southern & East African Basal)',
    depth: 2,
    horizon: 'African',
    markers: [
      { pos: 1048, name: 'C1048T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 3516, name: 'G3516A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 5442, name: 'C5442T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 3594, name: 'C3594T', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'L1',
    label: 'Haplogroup L1 (Central & West African)',
    depth: 2,
    horizon: 'African',
    markers: [
      { pos: 3666, name: 'G3666A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 7055, name: 'T7055C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 7389, name: 'T7389C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 3594, name: 'C3594T', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'L2',
    label: 'Haplogroup L2 (Pan-African)',
    depth: 2,
    horizon: 'African',
    markers: [
      { pos: 2416, name: 'T2416C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 8206, name: 'G8206A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 9221, name: 'G9221A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 10115, name: 'T10115C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 3594, name: 'C3594T', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'L3',
    label: 'Haplogroup L3 (East & Pan-African, Out-of-Africa Root)',
    depth: 1,
    horizon: 'African',
    markers: [
      { pos: 3594, name: 'T3594C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 10873, name: '10873C (non-N)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 10400, name: '10400C (non-M)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 8701, name: '8701G (non-N)', derived: 'G', ancestral: 'A', diagnostic: false },
      { pos: 15301, name: 'G15301A (L3 backbone)', derived: 'A', ancestral: 'G', diagnostic: false },
    ],
  },
  {
    id: 'M',
    label: 'Macro-Haplogroup M (South & East Asian / Eurasian)',
    depth: 2,
    horizon: 'South Asian',
    markers: [
      { pos: 10400, name: 'C10400T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 14783, name: 'T14783C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 15043, name: 'G15043A', derived: 'A', ancestral: 'G', diagnostic: true },
    ],
  },
  {
    id: 'C',
    label: 'Haplogroup C (North/East Asian & Indigenous Americas)',
    depth: 3,
    horizon: 'East Eurasian',
    markers: [
      { pos: 3552, name: 'T3552A', derived: 'A', ancestral: 'T', diagnostic: true },
      { pos: 9545, name: 'A9545G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 13263, name: 'A13263G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 14318, name: 'T14318C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 4715, name: 'A4715G (M8)', derived: 'G', ancestral: 'A', diagnostic: false },
    ],
  },
  {
    id: 'D',
    label: 'Haplogroup D (East/Northeast Asian & Indigenous Americas)',
    depth: 3,
    horizon: 'East Eurasian',
    markers: [
      { pos: 4883, name: 'C4883T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 5178, name: 'C5178A', derived: 'A', ancestral: 'C', diagnostic: true },
      { pos: 10400, name: 'C10400T (M)', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'G',
    label: 'Haplogroup G (Northeast & East Asian)',
    depth: 3,
    horizon: 'East Eurasian',
    markers: [
      { pos: 4833, name: 'A4833G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 5108, name: 'T5108C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 14569, name: 'G14569A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 10400, name: 'C10400T (M)', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'Z',
    label: 'Haplogroup Z (North Eurasian / Siberian / East Asian)',
    depth: 3,
    horizon: 'East Eurasian',
    markers: [
      { pos: 6752, name: 'A6752G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 9090, name: 'T9090C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 15784, name: 'T15784C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 4715, name: 'A4715G (M8)', derived: 'G', ancestral: 'A', diagnostic: false },
    ],
  },
  {
    id: 'N',
    label: 'Macro-Haplogroup N (Pan-Eurasian Root)',
    depth: 2,
    horizon: 'Broad Eurasian',
    markers: [
      { pos: 8701, name: 'G8701A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 9540, name: 'C9540T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 10873, name: 'C10873T', derived: 'T', ancestral: 'C', diagnostic: true },
    ],
  },
  {
    id: 'A',
    label: 'Haplogroup A (East Asian & Indigenous Americas)',
    depth: 3,
    horizon: 'East Eurasian',
    markers: [
      { pos: 663, name: 'A663G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 1736, name: 'A1736G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 4248, name: 'T4248C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 4824, name: 'A4824G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 8794, name: 'C8794T', derived: 'T', ancestral: 'C', diagnostic: true },
    ],
  },
  {
    id: 'I',
    label: 'Haplogroup I (West Eurasian / Northern & Eastern Europe)',
    depth: 3,
    horizon: 'West Eurasian',
    markers: [
      { pos: 1719, name: 'G1719A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 4529, name: 'A4529T', derived: 'T', ancestral: 'A', diagnostic: true },
      { pos: 8251, name: 'G8251A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 10034, name: 'T10034C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 10238, name: 'T10238C', derived: 'C', ancestral: 'T', diagnostic: true },
    ],
  },
  {
    id: 'W',
    label: 'Haplogroup W (West & South Eurasian)',
    depth: 3,
    horizon: 'West Eurasian',
    markers: [
      { pos: 1243, name: 'T1243C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 3505, name: 'A3505G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 5046, name: 'G5046A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 8994, name: 'G8994A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 11674, name: 'C11674T', derived: 'T', ancestral: 'C', diagnostic: true },
    ],
  },
  {
    id: 'X',
    label: 'Haplogroup X (West Eurasian & North American X2a)',
    depth: 3,
    horizon: 'West Eurasian',
    markers: [
      { pos: 6221, name: 'T6221C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 6371, name: 'C6371T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 13966, name: 'A13966G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 14470, name: 'T14470C', derived: 'C', ancestral: 'T', diagnostic: true },
    ],
  },
  {
    id: 'R',
    label: 'Macro-Haplogroup R (West & South/East Eurasian)',
    depth: 3,
    horizon: 'Broad Eurasian',
    markers: [
      { pos: 12705, name: 'T12705C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 10873, name: 'C10873T (N)', derived: 'T', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'B',
    label: 'Haplogroup B (East/Southeast Asian, Oceanian & Americas)',
    depth: 4,
    horizon: 'East Eurasian',
    markers: [
      { pos: 16217, name: 'T16217C (B4)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 16189, name: 'T16189C', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 12705, name: 'T12705C (R)', derived: 'C', ancestral: 'T', diagnostic: false },
    ],
  },
  {
    id: 'B',
    label: 'Haplogroup B (East/Southeast Asian, Oceanian & Americas)',
    depth: 4,
    horizon: 'East Eurasian',
    markers: [
      { pos: 16217, name: 'T16217C (B4)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 827, name: 'A827G (B4b/B2)', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 15535, name: 'C15535T (B4b/B2)', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 16189, name: 'T16189C', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 12705, name: 'T12705C (R)', derived: 'C', ancestral: 'T', diagnostic: false },
    ],
  },
  {
    id: 'B',
    label: 'Haplogroup B (East/Southeast Asian, Oceanian & Americas)',
    depth: 4,
    horizon: 'East Eurasian',
    markers: [
      { pos: 8584, name: 'G8584A (B5)', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 16189, name: 'T16189C', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 12705, name: 'T12705C (R)', derived: 'C', ancestral: 'T', diagnostic: false },
    ],
  },
  {
    id: 'F',
    label: 'Haplogroup F (East & Southeast Asian R9/F)',
    depth: 4,
    horizon: 'East Eurasian',
    markers: [
      { pos: 6392, name: 'T6392C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 10310, name: 'G10310A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 3970, name: 'C3970T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 13928, name: 'G13928C', derived: 'C', ancestral: 'G', diagnostic: true },
    ],
  },
  {
    id: 'U',
    label: 'Haplogroup U (West Eurasian Paleolithic / Mesolithic & South Asian)',
    depth: 4,
    horizon: 'West Eurasian',
    markers: [
      { pos: 11467, name: 'A11467G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 12308, name: 'A12308G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 12372, name: 'G12372A', derived: 'A', ancestral: 'G', diagnostic: true },
    ],
  },
  {
    id: 'K',
    label: 'Haplogroup K (West Eurasian U8b/K Neolithic & European)',
    depth: 5,
    horizon: 'West Eurasian',
    markers: [
      { pos: 9055, name: 'G9055A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 10550, name: 'A10550G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 11299, name: 'T11299C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 14798, name: 'T14798C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 16224, name: 'T16224C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 11467, name: 'A11467G (U)', derived: 'G', ancestral: 'A', diagnostic: false },
      { pos: 12308, name: 'A12308G (U)', derived: 'G', ancestral: 'A', diagnostic: false },
    ],
  },
  {
    id: 'J',
    label: 'Haplogroup J (West Eurasian & Near Eastern Neolithic)',
    depth: 4,
    horizon: 'West Eurasian',
    markers: [
      { pos: 295, name: 'C295T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 12612, name: 'A12612G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 13708, name: 'G13708A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 4216, name: 'T4216C (JT)', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 11251, name: 'A11251G (JT)', derived: 'G', ancestral: 'A', diagnostic: false },
      { pos: 15452, name: 'C15452A (JT)', derived: 'A', ancestral: 'C', diagnostic: false },
    ],
  },
  {
    id: 'T',
    label: 'Haplogroup T (West Eurasian & Near Eastern)',
    depth: 4,
    horizon: 'West Eurasian',
    markers: [
      { pos: 4917, name: 'A4917G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 8697, name: 'G8697A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 10463, name: 'T10463C', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 13368, name: 'G13368A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 14905, name: 'G14905A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 15607, name: 'A15607G', derived: 'G', ancestral: 'A', diagnostic: true },
      { pos: 15928, name: 'G15928A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 4216, name: 'T4216C (JT)', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 11251, name: 'A11251G (JT)', derived: 'G', ancestral: 'A', diagnostic: false },
    ],
  },
  {
    id: 'V',
    label: 'Haplogroup V (Western & Northern European HV0/V)',
    depth: 4,
    horizon: 'West Eurasian',
    markers: [
      { pos: 4580, name: 'G4580A', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 15904, name: 'C15904T', derived: 'T', ancestral: 'C', diagnostic: true },
      { pos: 72, name: 'T72C (HV0)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 14766, name: 'T14766C (HV)', derived: 'C', ancestral: 'T', diagnostic: false },
    ],
  },
  {
    id: 'H',
    label: 'Haplogroup H (Pan-European & West Eurasian, rCRS Clade)',
    depth: 4,
    horizon: 'West Eurasian',
    markers: [
      { pos: 2706, name: 'G2706A (rCRS H)', derived: 'A', ancestral: 'G', diagnostic: true },
      { pos: 7028, name: 'T7028C (rCRS H)', derived: 'C', ancestral: 'T', diagnostic: true },
      { pos: 14766, name: 'T14766C (HV)', derived: 'C', ancestral: 'T', diagnostic: false },
      { pos: 11719, name: 'A11719G (R0)', derived: 'G', ancestral: 'A', diagnostic: false },
      { pos: 12705, name: 'T12705C (R)', derived: 'C', ancestral: 'T', diagnostic: false },
    ],
  },
];

const MT_PANEL_POSITIONS: ReadonlySet<number> = (() => {
  const s = new Set<number>();
  for (const clade of MTDNA_MACRO_CLADE_TABLE) {
    for (const m of clade.markers) s.add(m.pos);
  }
  return s;
})();

/**
 * Stream raw DNA text for mitochondrial (chrMT / M / MT / 26) rCRS positions and call
 * the deepest supported PhyloTree Build 17 macro-haplogroup among 23 global clades.
 * Explicitly warns when files (such as autosomal-only 5-column split-allele exports) contain 0 chrMT lines.
 */
export function callMtDnaMacroFromGenome(rawText: string): MtDnaMacroCallResult {
  const tok: ParsedLineTokens = {
    s0: 0, e0: 0, s1: 0, e1: 0, s2: 0, e2: 0, s3: 0, e3: 0, s4: 0, e4: 0,
    tokCount: 0, isComma: false,
  };

  let vendorHint: RawGenomeVendor = 'unknown';
  let sawCsv = false;
  let sawFive = false;
  let sawFour = false;
  let totalLines = 0;
  let mtLinesScanned = 0;
  let mtCalledPositions = 0;
  let truncated = false;
  const calledByPos = new Map<number, string>();

  if (typeof rawText === 'string' && rawText.length > 0) {
    const len = rawText.length;
    let pos = rawText.charCodeAt(0) === 0xfeff ? 1 : 0;

    while (pos < len) {
      if (totalLines >= MAX_GENOME_LINES) {
        truncated = true;
        break;
      }
      let nl = rawText.indexOf('\n', pos);
      if (nl === -1) nl = len;
      const lineEnd = nl > pos && rawText.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      totalLines++;

      let cur = pos;
      while (cur < lineEnd && (rawText.charCodeAt(cur) === 32 || rawText.charCodeAt(cur) === 9)) cur++;
      if (cur < lineEnd) {
        if (rawText.charCodeAt(cur) === 35) {
          if (vendorHint === 'unknown') {
            const lower = rawText.slice(cur, Math.min(lineEnd, cur + 200)).toLowerCase();
            if (lower.includes('23andme')) vendorHint = '23andme';
            else if (lower.includes('ancestrydna')) vendorHint = 'ancestrydna';
            else if (lower.includes('myheritage') || lower.includes('family tree dna') || lower.includes('ftdna')) {
              vendorHint = 'myheritage_ftdna';
            }
          }
        } else {
          tokenizeGenomeLine(rawText, cur, lineEnd, tok);
          if (tok.tokCount >= 4) {
            const bp = parsePositiveIntRange(rawText, tok.s2, tok.e2);
            if (bp > 0) {
              const isFive = !tok.isComma && tok.tokCount >= 5;
              if (tok.isComma) sawCsv = true;
              else if (isFive) sawFive = true;
              else sawFour = true;

              if (isMtChromRange(rawText, tok.s1, tok.e1)) {
                mtLinesScanned++;
                const baseCode = encodeHaploidBase(rawText, tok.s3, tok.e3, tok.s4, tok.e4, isFive);
                if (baseCode >= 0) {
                  mtCalledPositions++;
                  if (MT_PANEL_POSITIONS.has(bp)) {
                    calledByPos.set(bp, CODE_TO_CHAR[baseCode]);
                  }
                }
              }
            } else if (isHeaderToken(rawText, tok.s0, tok.e0)) {
              if (tok.isComma && vendorHint === 'unknown') vendorHint = 'myheritage_ftdna';
              else if (tok.tokCount >= 5 && vendorHint === 'unknown') {
                if (rawText.slice(tok.s3, tok.e3).toLowerCase().startsWith('allele')) vendorHint = 'ancestrydna';
              }
            }
          }
        }
      }
      pos = nl + 1;
    }
  }

  let vendor: RawGenomeVendor = vendorHint;
  if (vendor === 'unknown') {
    if (sawCsv) vendor = 'myheritage_ftdna';
    else if (sawFive) vendor = 'ancestrydna';
    else if (sawFour) vendor = 'generic_tsv';
  }

  if (mtLinesScanned === 0) {
    const vendorDetail =
      vendor === 'ancestrydna'
        ? 'Detected a 5-column split-allele microarray file with 0 chrMT lines. This array format omits mitochondrial DNA (chrMT) from raw exports, so maternal mtDNA calling is unavailable on this file.'
        : 'No mitochondrial (chrMT / M / MT / 26) lines were found in this file. Use a microarray export or VCF containing chrMT sites for maternal mtDNA calling.';
    return {
      detected: false,
      vendor,
      mtLinesScanned: 0,
      mtCalledPositions: 0,
      truncated,
      ancestryDnaNoMtWarning: true,
      macroClade: null,
      macroLabel: null,
      biogeographicHorizon: 'Unknown',
      matchedMarkers: 0,
      derivedMarkers: 0,
      confidence: 0,
      evidence: [],
      note: vendorDetail,
    };
  }

  interface ScoredMtClade {
    readonly def: MtCladeDefinition;
    readonly matched: number;
    readonly derived: number;
    readonly diagnosticMatched: number;
    readonly diagnosticDerived: number;
    readonly diagnosticAncestral: number;
    readonly supportRatio: number;
    readonly evidence: readonly MtDnaMarkerEvidence[];
  }

  const eligible: ScoredMtClade[] = [];
  const allEvidence: MtDnaMarkerEvidence[] = [];

  for (let i = 0; i < MTDNA_MACRO_CLADE_TABLE.length; i++) {
    const def = MTDNA_MACRO_CLADE_TABLE[i];
    let matched = 0;
    let derived = 0;
    let diagMatched = 0;
    let diagDerived = 0;
    let diagAnc = 0;
    const cladeEv: MtDnaMarkerEvidence[] = [];

    for (let m = 0; m < def.markers.length; m++) {
      const spec = def.markers[m];
      const obs = calledByPos.get(spec.pos);
      if (obs === undefined) continue;
      matched++;
      let status: 'derived' | 'ancestral' | 'ambiguous' = 'ambiguous';
      if (obs === spec.derived) {
        status = 'derived';
        derived++;
        if (spec.diagnostic) {
          diagMatched++;
          diagDerived++;
        }
      } else if (obs === spec.ancestral) {
        status = 'ancestral';
        if (spec.diagnostic) {
          diagMatched++;
          diagAnc++;
        }
      } else if (spec.diagnostic) {
        diagMatched++;
      }

      const ev: MtDnaMarkerEvidence = {
        posRcrs: spec.pos,
        mutationName: spec.name,
        cladeId: def.id,
        expectedDerived: spec.derived,
        status,
      };
      cladeEv.push(ev);
      if (status === 'derived') allEvidence.push(ev);
    }

    if (matched === 0 || diagDerived === 0 || diagAnc > 0) continue;
    const supportRatio = derived / matched;
    if (supportRatio < 0.6) continue;

    // L3 requires non-M and non-N confirmation whenever 10400 or 10873 are genotyped.
    if (def.id === 'L3') {
      const b10400 = calledByPos.get(10400);
      const b10873 = calledByPos.get(10873);
      if (b10400 === 'T' || b10873 === 'T') continue;
    }

    eligible.push({
      def,
      matched,
      derived,
      diagnosticMatched: diagMatched,
      diagnosticDerived: diagDerived,
      diagnosticAncestral: diagAnc,
      supportRatio,
      evidence: cladeEv,
    });
  }

  if (eligible.length === 0) {
    return {
      detected: false,
      vendor,
      mtLinesScanned,
      mtCalledPositions,
      truncated,
      ancestryDnaNoMtWarning: false,
      macroClade: null,
      macroLabel: null,
      biogeographicHorizon: 'Unknown',
      matchedMarkers: calledByPos.size,
      derivedMarkers: 0,
      confidence: 0,
      evidence: allEvidence,
      note: `Scanned ${mtLinesScanned} chrMT line(s) (${mtCalledPositions} called positions), but no diagnostic macro-clade defining SNP pattern passed quality criteria.`,
    };
  }

  // Prefer deepest phylogenetic clade; break ties by diagnostic derived count, support ratio, then total derived.
  eligible.sort((a, b) => {
    if (b.def.depth !== a.def.depth) return b.def.depth - a.def.depth;
    if (b.diagnosticDerived !== a.diagnosticDerived) return b.diagnosticDerived - a.diagnosticDerived;
    if (b.supportRatio !== a.supportRatio) return b.supportRatio - a.supportRatio;
    if (b.derived !== a.derived) return b.derived - a.derived;
    return a.def.id.localeCompare(b.def.id);
  });

  const best = eligible[0];
  const confidence = Number(
    Math.min(0.99, best.supportRatio * (0.65 + 0.35 * Math.min(1, best.diagnosticDerived / 2))).toFixed(3),
  );
  const derivedNames = best.evidence
    .filter(e => e.status === 'derived')
    .map(e => e.mutationName)
    .join(', ');

  return {
    detected: true,
    vendor,
    mtLinesScanned,
    mtCalledPositions,
    truncated,
    ancestryDnaNoMtWarning: false,
    macroClade: best.def.id,
    macroLabel: best.def.label,
    biogeographicHorizon: best.def.horizon,
    matchedMarkers: best.matched,
    derivedMarkers: best.derived,
    confidence,
    evidence: best.evidence,
    note: `Matched defining rCRS/PhyloTree Build 17 marker(s) for ${best.def.id}: ${derivedNames}. Microarray chrMT scanning resolves macro-haplogroups and does not replace full mtDNA sequencing.`,
  };
}

// ---------------------------------------------------------------------------
// G2-C: Uniparental vs. Autosomal Sex-Biased Admixture Index
// ---------------------------------------------------------------------------

function inferYHorizon(yHaplogroup: string | null | undefined): BiogeographicHorizon {
  if (!yHaplogroup) return 'Unknown';
  const norm = yHaplogroup.trim().toUpperCase();
  if (!norm) return 'Unknown';

  if (norm.startsWith('Q-M3') || norm.startsWith('Q1B1A1A') || norm === 'Q') return 'Indigenous Americas';
  if (norm.startsWith('E-M2') || norm.startsWith('E1B1A') || norm.startsWith('A-M13') || norm.startsWith('B-M60') || norm === 'A' || norm === 'B') {
    return 'African';
  }
  if (norm.startsWith('H-M69') || norm.startsWith('L-M20') || norm.startsWith('R2') || norm.startsWith('R1A-Z93')) {
    return 'South Asian';
  }
  if (norm.startsWith('O') || norm.startsWith('C2') || norm.startsWith('D1') || norm === 'D' || norm.startsWith('N1C') || norm === 'N') {
    return 'East Eurasian';
  }
  if (
    norm.startsWith('R1B') ||
    norm.startsWith('R1A') ||
    norm.startsWith('I1') ||
    norm.startsWith('I2') ||
    norm === 'I' ||
    norm.startsWith('G') ||
    norm.startsWith('J') ||
    norm.startsWith('E-V13') ||
    norm.startsWith('E-M81') ||
    norm.startsWith('E1B1B') ||
    norm.startsWith('T')
  ) {
    return 'West Eurasian';
  }
  return 'Unknown';
}

function inferMtHorizon(mtHaplogroup: string | null | undefined): BiogeographicHorizon {
  if (!mtHaplogroup) return 'Unknown';
  const norm = mtHaplogroup.trim().toUpperCase();
  if (!norm) return 'Unknown';

  if (norm.startsWith('L0') || norm.startsWith('L1') || norm.startsWith('L2') || norm.startsWith('L3') || norm === 'L') {
    return 'African';
  }
  if (norm.startsWith('A2') || norm.startsWith('B2') || norm.startsWith('C1') || norm.startsWith('D1') || norm.startsWith('D4H3')) {
    return 'Indigenous Americas';
  }
  if (norm.startsWith('A') || norm.startsWith('B') || norm.startsWith('C') || norm.startsWith('D') || norm.startsWith('F') || norm.startsWith('G') || norm.startsWith('Z')) {
    return 'East Eurasian';
  }
  if (norm === 'M' || norm.startsWith('M2') || norm.startsWith('M3') || norm.startsWith('M4') || norm.startsWith('M5')) {
    return 'South Asian';
  }
  if (
    norm.startsWith('H') ||
    norm.startsWith('V') ||
    norm.startsWith('U') ||
    norm.startsWith('K') ||
    norm.startsWith('J') ||
    norm.startsWith('T') ||
    norm.startsWith('I') ||
    norm.startsWith('W') ||
    norm.startsWith('X')
  ) {
    return 'West Eurasian';
  }
  if (norm.startsWith('N') || norm.startsWith('R')) return 'Broad Eurasian';
  return 'Unknown';
}

type ConcreteHorizon = Exclude<BiogeographicHorizon, 'Broad Eurasian' | 'Unknown'>;

function mapGroupKeyToHorizon(key: string): ConcreteHorizon | null {
  const k = key.trim().toUpperCase();
  if (k === 'EUR_NFE' || k === 'EUR_FIN') return 'West Eurasian';
  if (k === 'AFR') return 'African';
  if (k === 'EAS') return 'East Eurasian';
  if (k === 'SAS') return 'South Asian';
  if (k === 'AMR') return 'Indigenous Americas';

  const lower = key.toLowerCase();
  if (lower.includes('north africa') || lower.includes('maghreb') || lower.includes('egypt')) {
    return 'West Eurasian';
  }
  if (
    lower.includes('african') ||
    lower.includes('bantu') ||
    lower.includes('forager') ||
    lower.includes('cushitic') ||
    lower.includes('nilotic') ||
    lower.includes('shum laka')
  ) {
    return 'African';
  }
  if (
    lower.includes('american') ||
    lower.includes('mesoamerican') ||
    lower.includes('andean') ||
    lower.includes('maya') ||
    lower.includes('inca') ||
    lower.includes('taino')
  ) {
    return 'Indigenous Americas';
  }
  if (
    lower.includes('south asia') ||
    lower.includes('indus') ||
    lower.includes('dravidian') ||
    lower.includes('indo-aryan') ||
    lower.includes('swat') ||
    lower.includes('india') ||
    lower.includes('munda')
  ) {
    return 'South Asian';
  }
  if (
    lower.includes('east asia') ||
    lower.includes('sinitic') ||
    lower.includes('han') ||
    lower.includes('japonic') ||
    lower.includes('korean') ||
    lower.includes('tibetan') ||
    lower.includes('tibetic') ||
    lower.includes('mongol') ||
    lower.includes('siberian') ||
    lower.includes('xiongnu') ||
    lower.includes('southeast asia') ||
    lower.includes('austronesian') ||
    lower.includes('lapita') ||
    lower.includes('oceanian')
  ) {
    return 'East Eurasian';
  }
  if (
    lower.includes('germanic') ||
    lower.includes('celtic') ||
    lower.includes('slavic') ||
    lower.includes('baltic') ||
    lower.includes('romance') ||
    lower.includes('italic') ||
    lower.includes('hellenic') ||
    lower.includes('iberian') ||
    lower.includes('finnic') ||
    lower.includes('paleo-balkan') ||
    lower.includes('anatolian') ||
    lower.includes('levantine') ||
    lower.includes('caucasian') ||
    lower.includes('iran') ||
    lower.includes('arabian') ||
    lower.includes('yamnaya') ||
    lower.includes('corded ware') ||
    lower.includes('bell beaker') ||
    lower.includes('funnelbeaker') ||
    lower.includes('viking') ||
    lower.includes('europe') ||
    lower.includes('north africa')
  ) {
    return 'West Eurasian';
  }
  return null;
}

function aggregateAutosomalHorizons(
  input: AutosomalSharesInput,
): Record<ConcreteHorizon, number> {
  const totals: Record<ConcreteHorizon, number> = {
    'West Eurasian': 0,
    'East Eurasian': 0,
    'South Asian': 0,
    African: 0,
    'Indigenous Americas': 0,
  };

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) {
      const item = input[i] as { readonly ancestry?: string; readonly group?: string; readonly share?: number };
      const key = item.ancestry ?? item.group ?? '';
      const val = typeof item.share === 'number' && Number.isFinite(item.share) && item.share > 0 ? item.share : 0;
      const horizon = mapGroupKeyToHorizon(key);
      if (horizon && val > 0) totals[horizon] += val;
    }
  } else if (input && typeof input === 'object') {
    for (const [key, rawVal] of Object.entries(input)) {
      const val = typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;
      const horizon = mapGroupKeyToHorizon(key);
      if (horizon && val > 0) totals[horizon] += val;
    }
  }

  let sum = 0;
  for (const h of Object.keys(totals) as ConcreteHorizon[]) sum += totals[h];
  if (sum > 0) {
    for (const h of Object.keys(totals) as ConcreteHorizon[]) totals[h] /= sum;
  }
  return totals;
}

function lookupHorizonShare(
  horizon: BiogeographicHorizon,
  shares: Readonly<Record<ConcreteHorizon, number>>,
): number | null {
  if (horizon === 'Unknown') return null;
  if (horizon === 'Broad Eurasian') {
    return shares['West Eurasian'] + shares['East Eurasian'] + shares['South Asian'];
  }
  return shares[horizon];
}

/**
 * Compute an educational Uniparental vs. Autosomal Sex-Biased Admixture Index comparing
 * paternal Y-DNA horizon, maternal mtDNA horizon, and autosomal ancestry shares.
 * Cites Goldberg et al. (PNAS 2017) and Karmin et al. (Genome Research 2015).
 */
export function computeSexBiasedAdmixtureIndex(
  autosomalShares: AutosomalSharesInput,
  yHaplogroup?: string | null,
  mtHaplogroup?: string | null,
): SexBiasedAdmixtureResult {
  const citations = [
    'Goldberg et al. (2017), PNAS 114(10):2657-2662, doi:10.1073/pnas.1616392114',
    'Karmin et al. (2015), Genome Research 25(4):459-466, doi:10.1101/gr.186684.114',
  ] as const;

  const cleanY = yHaplogroup?.trim() || null;
  const cleanMt = mtHaplogroup?.trim() || null;
  const autosomalHorizonShares = aggregateAutosomalHorizons(autosomalShares);

  let dominantAutosomalHorizon: BiogeographicHorizon = 'Unknown';
  let bestShare = 0;
  for (const h of Object.keys(autosomalHorizonShares) as ConcreteHorizon[]) {
    if (autosomalHorizonShares[h] > bestShare) {
      bestShare = autosomalHorizonShares[h];
      dominantAutosomalHorizon = h;
    }
  }

  const paternalHorizon = inferYHorizon(cleanY);
  let maternalHorizon = inferMtHorizon(cleanMt);

  // Founding Americas mtDNA clades (A, B, C, D) map to Indigenous Americas when AMR autosomal share exceeds EAS.
  if (
    cleanMt &&
    maternalHorizon === 'East Eurasian' &&
    /^[ABCD]/i.test(cleanMt) &&
    autosomalHorizonShares['Indigenous Americas'] > autosomalHorizonShares['East Eurasian']
  ) {
    maternalHorizon = 'Indigenous Americas';
  }

  const paternalAutosomalShare = lookupHorizonShare(paternalHorizon, autosomalHorizonShares);
  const maternalAutosomalShare = lookupHorizonShare(maternalHorizon, autosomalHorizonShares);

  const hasY = paternalHorizon !== 'Unknown';
  const hasMt = maternalHorizon !== 'Unknown';
  const coverage: SexBiasedAdmixtureResult['coverage'] =
    hasY && hasMt ? 'both' : hasY ? 'y_only' : hasMt ? 'mt_only' : 'none';

  const educationalCaveat =
    'Each uniparental marker (chrY or chrMT) traces only 1 of 2^n biological ancestors n generations ago. Individual discordance between Y-DNA, mtDNA, and autosomal ancestry is an educational contextual signal and does not by itself prove population-level sex-biased migration without cohort sample sizes (Goldberg et al. PNAS 2017; Karmin et al. Genome Research 2015).';

  if (coverage === 'none' || bestShare <= 0) {
    return {
      yHaplogroup: cleanY,
      mtHaplogroup: cleanMt,
      paternalHorizon,
      maternalHorizon,
      dominantAutosomalHorizon,
      autosomalHorizonShares,
      paternalAutosomalShare,
      maternalAutosomalShare,
      coverage,
      uniparentalHorizonsMatch: null,
      discordanceIndex: 0,
      classification: 'insufficient_uniparental_data',
      summary: 'Provide autosomal ancestry shares plus at least one resolved Y-DNA or mtDNA haplogroup to evaluate uniparental-autosomal concordance.',
      educationalCaveat,
      citations,
    };
  }

  let uniparentalHorizonsMatch: boolean | null = null;
  let discordanceIndex = 0;

  if (coverage === 'both') {
    const sameHorizon =
      paternalHorizon === maternalHorizon ||
      paternalHorizon === 'Broad Eurasian' ||
      maternalHorizon === 'Broad Eurasian';
    uniparentalHorizonsMatch = sameHorizon;
    const pShare = paternalAutosomalShare ?? 0;
    const mShare = maternalAutosomalShare ?? 0;
    const asymmetry = Math.abs(pShare - mShare);
    const minMatched = Math.min(pShare, mShare);
    if (sameHorizon) {
      discordanceIndex = Math.max(0, Math.min(1, 1 - Math.max(pShare, mShare)));
    } else {
      // Cross-horizon Y vs mt pair: strong signal when one or both represent asymmetric autosomal contributions.
      discordanceIndex = Math.max(0.45, Math.min(1, 0.5 + 0.5 * asymmetry + 0.25 * (1 - minMatched) - 0.15));
    }
  } else {
    const singleShare = coverage === 'y_only' ? (paternalAutosomalShare ?? 0) : (maternalAutosomalShare ?? 0);
    discordanceIndex = Math.max(0, Math.min(1, 1 - singleShare));
  }

  discordanceIndex = Number(discordanceIndex.toFixed(3));
  let classification: SexBiasedAdmixtureResult['classification'];
  if (discordanceIndex >= 0.55) {
    classification = 'strong_sex_bias_signal';
  } else if (discordanceIndex >= 0.25) {
    classification = 'moderate_sex_bias_signal';
  } else {
    classification = 'concordant';
  }

  const summary =
    coverage === 'both'
      ? uniparentalHorizonsMatch
        ? `Paternal (${cleanY}, ${paternalHorizon}) and maternal (${cleanMt}, ${maternalHorizon}) horizons are concordant with dominant autosomal ancestry (${dominantAutosomalHorizon}, ${(bestShare * 100).toFixed(1)}%).`
        : `Paternal (${cleanY}, ${paternalHorizon}) and maternal (${cleanMt}, ${maternalHorizon}) lineages trace to distinct macro-horizons relative to autosomal shares (discordance index ${discordanceIndex.toFixed(2)}).`
      : coverage === 'y_only'
        ? `Only paternal Y-DNA (${cleanY}, ${paternalHorizon}) is available; corresponding autosomal horizon share is ${((paternalAutosomalShare ?? 0) * 100).toFixed(1)}%.`
        : `Only maternal mtDNA (${cleanMt}, ${maternalHorizon}) is available; corresponding autosomal horizon share is ${((maternalAutosomalShare ?? 0) * 100).toFixed(1)}%.`;

  return {
    yHaplogroup: cleanY,
    mtHaplogroup: cleanMt,
    paternalHorizon,
    maternalHorizon,
    dominantAutosomalHorizon,
    autosomalHorizonShares,
    paternalAutosomalShare,
    maternalAutosomalShare,
    coverage,
    uniparentalHorizonsMatch,
    discordanceIndex,
    classification,
    summary,
    educationalCaveat,
    citations,
  };
}
