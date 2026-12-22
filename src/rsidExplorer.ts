/**
 * Clean-room local zero-upload rsID Explorer engine module (`m30-1`).
 *
 * Lazily hydrates 194 verified GRCh37/hg19 SNPs across 8 domains and 170 live Crossref
 * HTTP 200 DOIs from the bounded RFC 1951 raw-DEFLATE delta shard (`./rsid-explorer-shard`),
 * joining baseline overlapping fields from `TRAITS_CATALOG` and `TRAIT_CITATIONS`/`G25_CITATIONS`
 * with zero static First-Load JS impact on the root barrel (`src/index.ts`).
 *
 * Educational research awareness only; never diagnostic, never prescribes therapy, and
 * implements OD-N5-01 Option A (PHARMWATCH unassayed loss-of-function coverage bars with
 * zero clinical star-allele diplotype calling).
 */

import { G25_CITATIONS } from './citations.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import { foldSearchText } from './parser.js';
import {
  RSID_EXPLORER_DELTA_B64,
  RSID_EXPLORER_MAX_INFLATED_BYTES,
  RSID_EXPLORER_PAYLOAD_SHA256,
} from './rsidExplorerShard.js';
import type {
  AnalyzeRsidExplorerOptions,
  ChipProfileId,
  ContinentalAfKey,
  ContinentalAfMap,
  EngineOverlapKind,
  EvidenceTier,
  GenotypeImpactLevel,
  PharmwatchGenePanel,
  PharmwatchLiveCoverage,
  RsidAlleleBase,
  RsidAncientMapLink,
  RsidChipProfileMeta,
  RsidCitationEntry,
  RsidDomainId,
  RsidDomainMeta,
  RsidDomainSummary,
  RsidExplorerAnalysisResult,
  RsidExplorerCall,
  RsidExplorerCatalog,
  RsidGenotypeAnnotation,
  RsidHaplotypeInterpreterMeta,
  RsidHaplotypeResult,
  RsidMarkerRecord,
  RsidSearchFilterState,
  StrandQcAuditReport,
} from './rsidExplorerTypes.js';
import { TRAIT_CITATIONS } from './traitCitations.js';
import { TRAITS_CATALOG, type TraitMarker } from './traitsCatalog.js';
import type { ParsedRawGenome } from './types.js';

export type * from './rsidExplorerTypes.js';
export { RSID_EXPLORER_MAX_INFLATED_BYTES, RSID_EXPLORER_PAYLOAD_SHA256 };

const MAX_ALLOWED_DECODE_CAP = 2 * 1024 * 1024;
const RS = '\x1e';
const US = '\x1f';

const DOMAIN_ORDER: readonly RsidDomainId[] = [
  'pharmacogenomics',
  'nutrigenomics_metabolism',
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'ancient_selection',
  'athletics_circadian_sleep',
  'immune_hla_longevity',
  'array_qc_diagnostics',
];

const TIER_ORDER: readonly EvidenceTier[] = ['Tier A', 'Tier B', 'Tier C'];
const OVERLAP_ORDER: readonly EngineOverlapKind[] = ['traits_catalog', 'aim_panel_only', 'net_new'];
const IMPACT_ORDER: readonly GenotypeImpactLevel[] = ['typical', 'notable', 'elevated'];
const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

const PALINDROMIC_WARNING_TEXT =
  'Palindromic SNP (A/T or C/G): allele orientation is ambiguous across strands and is never auto-flipped. Confirm your export uses GRCh37 forward (+) strand.';

const MAR2026_DROPPED_CLINICAL_RSIDS: readonly string[] = [
  'rs429358',
  'rs7412',
  'rs1800562',
  'rs6025',
  'rs1799963',
  'rs4244285',
  'rs3892097',
  'rs4149056',
  'rs9923231',
  'rs3918290',
  'rs28929474',
  'rs1061170',
  'rs10490924',
  'rs28897672',
  'rs11571833',
];

export const ADDITIONAL_HAPLOTYPE_METAS: readonly RsidHaplotypeInterpreterMeta[] = [
  {
    id: 'lct_lactase',
    title: 'MCM6 / LCT Multi-Sweep Lactase Persistence Summary (4-SNP)',
    rsids: ['rs4988235', 'rs182549', 'rs145946881', 'rs41380347'],
    requiresConsentGate: false,
    note: 'Evaluates European (-13910*T / -22018*A), East African (-14010*C), and Arabian (-13915*G) convergent regulatory alleles upstream of LCT. Educational population genetics only.',
  },
  {
    id: 'mthfr_folate',
    title: 'MTHFR C677T / A1298C Compound Folate Summary (2-SNP)',
    rsids: ['rs1801133', 'rs1801131'],
    requiresConsentGate: false,
    note: 'Summarizes common thermolabile Ala222Val (rs1801133) and Glu429Ala (rs1801131) variants in folate one-carbon metabolism; double heterozygotes are unphased. Educational only.',
  },
];

interface RawMetaPayload {
  readonly v: string;
  readonly ms: string;
  readonly gb: 'GRCh37/hg19';
  readonly sc: string;
  readonly pr: readonly [string, readonly number[]];
  readonly bn: readonly [string, string, string];
  readonly dom: readonly (readonly [RsidDomainId, string, string, number])[];
  readonly et: readonly [string, string, string];
  readonly cp: readonly (readonly [ChipProfileId, number, string, string, number, string])[];
  readonly sg: readonly string[];
  readonly pw: readonly (readonly [string, number, number, number, string, string, readonly number[]])[];
  readonly hp: readonly (readonly [string, string, readonly string[], number, string])[];
}

function assertSafeKey(key: string, label: string): void {
  if (typeof key !== 'string' || key.length === 0 || FORBIDDEN_PROTO_KEYS.has(key)) {
    throw new RangeError(`Illegal ${label} key "${String(key)}"`);
  }
}

function assertBase(val: string, label: string): RsidAlleleBase {
  if (val === 'A' || val === 'C' || val === 'G' || val === 'T') return val;
  throw new RangeError(`Invalid ${label} allele "${val}"`);
}

function parseAfStr(afStr: string): ContinentalAfMap {
  const parts = afStr.split(',');
  if (parts.length !== 6) {
    throw new RangeError(`Malformed AF vector "${afStr}"`);
  }
  const nums = parts.map(p => Number(p) / 10000);
  for (const n of nums) {
    if (!Number.isFinite(n) || n < 0 || n > 1) {
      throw new RangeError(`Out-of-range AF value in "${afStr}"`);
    }
  }
  return {
    global: nums[0],
    EUR: nums[1],
    AFR: nums[2],
    EAS: nums[3],
    SAS: nums[4],
    AMR: nums[5],
  };
}

function parseDoiIdxStr(doiStr: string, citationIdList: readonly string[]): readonly string[] {
  if (!doiStr) return [];
  return doiStr.split(',').map(tok => {
    const idx = Number(tok);
    if (!Number.isInteger(idx) || idx < 0 || idx >= citationIdList.length) {
      throw new RangeError(`Invalid citation index "${tok}"`);
    }
    return citationIdList[idx];
  });
}

function parseExtrasStr(extrasStr: string): {
  readonly drugs?: readonly string[];
  readonly pharmwatchGene?: string;
  readonly ancientMapId?: string;
  readonly selectionContext?: string;
  readonly searchAliases?: readonly string[];
} {
  if (!extrasStr) return {};
  let drugs: readonly string[] | undefined;
  let pharmwatchGene: string | undefined;
  let ancientMapId: string | undefined;
  let selectionContext: string | undefined;
  let searchAliases: readonly string[] | undefined;
  for (const entry of extrasStr.split(RS)) {
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const k = entry.slice(0, eq);
    const v = entry.slice(eq + 1);
    if (k === 'd') drugs = v.split(US);
    else if (k === 'p') pharmwatchGene = v;
    else if (k === 'a') ancientMapId = v;
    else if (k === 's') selectionContext = v;
    else if (k === 'q') searchAliases = v.split(US);
  }
  return {
    ...(drugs ? { drugs } : {}),
    ...(pharmwatchGene ? { pharmwatchGene } : {}),
    ...(ancientMapId ? { ancientMapId } : {}),
    ...(selectionContext ? { selectionContext } : {}),
    ...(searchAliases ? { searchAliases } : {}),
  };
}

function normalizeChrom(chrom: string | number): string {
  const s = String(chrom).replace(/^chr/i, '').toUpperCase();
  if (s === '23') return 'X';
  if (s === '24') return 'Y';
  if (s === '26' || s === 'M') return 'MT';
  return s;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Decode and validate a framed RFC 1951 raw-DEFLATE Base64 rsID Explorer delta shard
 * with bounded output cap, strict structural checks, and null-prototype pollution guards.
 */
export function decodeRsidExplorerPayload(
  b64: string,
  maxOutputBytes: number = RSID_EXPLORER_MAX_INFLATED_BYTES,
): RsidExplorerCatalog {
  if (
    !Number.isInteger(maxOutputBytes) ||
    maxOutputBytes <= 0 ||
    maxOutputBytes > MAX_ALLOWED_DECODE_CAP
  ) {
    throw new RangeError(`Invalid maxOutputBytes: ${maxOutputBytes}`);
  }

  const rawBytes = inflateRawBase64(b64, maxOutputBytes);
  if (rawBytes.length < 12) {
    throw new RangeError('Truncated rsID Explorer shard header');
  }
  if (
    rawBytes[0] !== 82 ||
    rawBytes[1] !== 83 ||
    rawBytes[2] !== 73 ||
    rawBytes[3] !== 68
  ) {
    throw new RangeError('Invalid rsID Explorer shard magic header');
  }

  const metaLen = readUint32LE(rawBytes, 4);
  const ciLen = readUint32LE(rawBytes, 8);
  const ciStart = 12 + metaLen;
  const mkStart = ciStart + ciLen;
  if (metaLen === 0 || ciLen === 0 || mkStart > rawBytes.length) {
    throw new RangeError('Corrupt rsID Explorer shard section bounds');
  }

  let meta: RawMetaPayload;
  try {
    meta = JSON.parse(decodeUtf8Bytes(rawBytes.subarray(12, ciStart))) as RawMetaPayload;
  } catch {
    throw new RangeError('Malformed JSON in rsID Explorer metadata section');
  }

  if (
    !meta ||
    typeof meta !== 'object' ||
    Array.isArray(meta) ||
    typeof meta.v !== 'string' ||
    typeof meta.ms !== 'string' ||
    meta.gb !== 'GRCh37/hg19' ||
    !Array.isArray(meta.pr) ||
    !Array.isArray(meta.bn) ||
    !Array.isArray(meta.dom) ||
    !Array.isArray(meta.et) ||
    !Array.isArray(meta.cp) ||
    !Array.isArray(meta.sg) ||
    !Array.isArray(meta.pw) ||
    !Array.isArray(meta.hp)
  ) {
    throw new RangeError('Invalid rsID Explorer metadata structure');
  }

  // Decode citations TSV into a null-prototype dictionary
  const citations = Object.create(null) as Record<string, RsidCitationEntry>;
  const citationIdList: string[] = [];
  const ciText = decodeUtf8Bytes(rawBytes.subarray(ciStart, mkStart));
  for (const line of ciText.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    const id = cols[0] ?? '';
    assertSafeKey(id, 'citation');
    citationIdList.push(id);
    if (cols.length === 3) {
      const srcTag = cols[1];
      const existingId = cols[2];
      assertSafeKey(existingId, 'existing citation');
      const srcRecord =
        srcTag === '0'
          ? TRAIT_CITATIONS[existingId]
          : srcTag === '1'
            ? G25_CITATIONS[existingId]
            : undefined;
      if (!srcRecord) {
        throw new RangeError(`Missing shared citation target (${srcTag}:${existingId}) for ${id}`);
      }
      citations[id] = {
        id,
        authors: srcRecord.authors,
        year: srcRecord.year,
        title: srcRecord.title,
        journal: srcRecord.journal,
        doi: srcRecord.doi,
        url: srcRecord.url,
      };
    } else if (cols.length === 6) {
      const year = Number(cols[2]);
      const doi = cols[5];
      if (!Number.isInteger(year) || !doi) {
        throw new RangeError(`Malformed citation row for ${id}`);
      }
      citations[id] = {
        id,
        authors: cols[1],
        year,
        title: cols[3],
        journal: cols[4],
        doi,
        url: `https://doi.org/${doi}`,
      };
    } else {
      throw new RangeError(`Unexpected citation TSV column count (${cols.length}) for ${id}`);
    }
  }

  const traitsByRsid = new Map<string, TraitMarker>(TRAITS_CATALOG.map(m => [m.rsid, m]));
  const markers: RsidMarkerRecord[] = [];
  const mkText = decodeUtf8Bytes(rawBytes.subarray(mkStart));

  for (const line of mkText.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    const rsid = cols[0] ?? '';
    assertSafeKey(rsid, 'rsid');
    const ovIdx = Number(cols[1]);
    const engineOverlap = OVERLAP_ORDER[ovIdx];
    if (!engineOverlap) {
      throw new RangeError(`Invalid overlap index ${cols[1]} on ${rsid}`);
    }

    if (ovIdx === 0) {
      if (cols.length !== 15) {
        throw new RangeError(`Invalid traits_catalog delta column count (${cols.length}) on ${rsid}`);
      }
      const existing = traitsByRsid.get(rsid);
      if (!existing) {
        throw new RangeError(`Missing TRAITS_CATALOG baseline for ${rsid}`);
      }
      const effectAllele = assertBase(cols[2], 'effectAllele');
      const flags = Number(cols[3]);
      const domain = DOMAIN_ORDER[Number(cols[4])];
      const subgroup = meta.sg[Number(cols[5])];
      const evidenceTier = TIER_ORDER[Number(cols[6])];
      const chipMask = Number(cols[7]);
      if (!domain || !subgroup || !evidenceTier || !Number.isInteger(chipMask)) {
        throw new RangeError(`Invalid metadata indices on delta marker ${rsid}`);
      }

      const genotypes = Object.create(null) as Record<string, RsidGenotypeAnnotation>;
      for (const [k, v] of Object.entries(existing.genotypes)) {
        assertSafeKey(k, 'genotype');
        genotypes[k] = {
          label: v.label,
          summary: v.summary,
          impact: v.impact,
        };
      }
      const gtOvStr = cols[11];
      if (gtOvStr) {
        for (const rec of gtOvStr.split(RS)) {
          const parts = rec.split(US);
          const gtKey = parts[0] ?? '';
          assertSafeKey(gtKey, 'genotype override');
          if (parts.length === 2) {
            const imp = IMPACT_ORDER[Number(parts[1])];
            const prev = genotypes[gtKey];
            if (!imp || !prev) {
              throw new RangeError(`Invalid impact override for ${rsid}:${gtKey}`);
            }
            genotypes[gtKey] = { label: prev.label, summary: prev.summary, impact: imp };
          } else if (parts.length === 4) {
            const imp = IMPACT_ORDER[Number(parts[3])];
            if (!imp) throw new RangeError(`Invalid genotype override impact on ${rsid}:${gtKey}`);
            genotypes[gtKey] = { label: parts[1], summary: parts[2], impact: imp };
          } else {
            throw new RangeError(`Malformed genotype override on ${rsid}`);
          }
        }
      }

      const extras = parseExtrasStr(cols[14]);
      markers.push({
        rsid,
        gene: cols[8] || existing.gene,
        chrom: normalizeChrom(existing.chrom),
        posHg19: existing.posHg19,
        ref: assertBase(existing.ref, 'ref'),
        alt: assertBase(existing.alt, 'alt'),
        effectAllele,
        strand: '+',
        isPalindromic: (flags & 1) !== 0,
        domain,
        subgroup,
        evidenceTier,
        clinicalConsentGate: (flags & 2) !== 0,
        engineOverlap,
        chipMask,
        title: cols[9] || existing.title,
        mechanism: cols[10],
        genotypes,
        af: parseAfStr(cols[12]),
        doiIds: parseDoiIdxStr(cols[13], citationIdList),
        ...extras,
      });
    } else {
      if (cols.length !== 19) {
        throw new RangeError(`Invalid full marker column count (${cols.length}) on ${rsid}`);
      }
      const gene = cols[2];
      const chrom = normalizeChrom(cols[3]);
      const posHg19 = Number(cols[4]);
      const ref = assertBase(cols[5], 'ref');
      const alt = assertBase(cols[6], 'alt');
      const effectAllele = assertBase(cols[7], 'effectAllele');
      const flags = Number(cols[8]);
      const domain = DOMAIN_ORDER[Number(cols[9])];
      const subgroup = meta.sg[Number(cols[10])];
      const evidenceTier = TIER_ORDER[Number(cols[11])];
      const chipMask = Number(cols[12]);
      if (!domain || !subgroup || !evidenceTier || !Number.isInteger(posHg19) || !Number.isInteger(chipMask)) {
        throw new RangeError(`Invalid full marker fields on ${rsid}`);
      }

      const genotypes = Object.create(null) as Record<string, RsidGenotypeAnnotation>;
      for (const rec of cols[15].split(RS)) {
        const parts = rec.split(US);
        if (parts.length !== 4) {
          throw new RangeError(`Malformed genotype row on ${rsid}`);
        }
        const gtKey = parts[0];
        assertSafeKey(gtKey, 'genotype');
        const imp = IMPACT_ORDER[Number(parts[3])];
        if (!imp) throw new RangeError(`Invalid genotype impact on ${rsid}:${gtKey}`);
        genotypes[gtKey] = {
          label: parts[1],
          summary: parts[2],
          impact: imp,
        };
      }

      const extras = parseExtrasStr(cols[18]);
      markers.push({
        rsid,
        gene,
        chrom,
        posHg19,
        ref,
        alt,
        effectAllele,
        strand: '+',
        isPalindromic: (flags & 1) !== 0,
        domain,
        subgroup,
        evidenceTier,
        clinicalConsentGate: (flags & 2) !== 0,
        engineOverlap,
        chipMask,
        title: cols[13],
        mechanism: cols[14],
        genotypes,
        af: parseAfStr(cols[16]),
        doiIds: parseDoiIdxStr(cols[17], citationIdList),
        ...extras,
      });
    }
  }

  const domains: RsidDomainMeta[] = meta.dom.map(d => ({
    id: d[0],
    label: d[1],
    shortLabel: d[2],
    defaultConsentGated: d[3] === 1,
  }));

  const chipProfiles: RsidChipProfileMeta[] = meta.cp.map(c => ({
    id: c[0],
    bit: c[1],
    label: c[2],
    platform: c[3],
    approxSnps: c[4],
    era: c[5],
  }));

  const pharmwatchPanels: PharmwatchGenePanel[] = meta.pw.map(p => ({
    gene: p[0],
    knownCpicOrClinvarLof: p[1],
    catalogTagSnps: p[2],
    hasStructuralCnvBlindSpot: p[3] === 1,
    typicalDtcAssayedRange: p[4],
    blindSpotSummary: p[5],
    doiIds: p[6].map((idx: number) => {
      const id = citationIdList[idx];
      if (!id) throw new RangeError(`Invalid PHARMWATCH citation index ${idx}`);
      return id;
    }),
  }));

  const haplotypeInterpreters: RsidHaplotypeInterpreterMeta[] = meta.hp.map(h => ({
    id: h[0],
    title: h[1],
    rsids: h[2],
    requiresConsentGate: h[3] === 1,
    note: h[4],
  }));

  const coreReferenceDoiIds = meta.pr[1].map((idx: number) => {
    const id = citationIdList[idx];
    if (!id) throw new RangeError(`Invalid core reference citation index ${idx}`);
    return id;
  });

  return {
    schemaVersion: meta.v,
    milestone: meta.ms,
    genomeBuild: meta.gb,
    strandConvention: meta.sc,
    cleanRoomProvenance: {
      policy: meta.pr[0],
      coreReferenceDoiIds,
    },
    bioethicsAndYmylNotice: {
      privacy: meta.bn[0],
      nonDiagnostic: meta.bn[1],
      pharmwatchDecision: meta.bn[2],
    },
    domains,
    evidenceTiers: {
      'Tier A': meta.et[0],
      'Tier B': meta.et[1],
      'Tier C': meta.et[2],
    },
    chipProfiles,
    pharmwatchPanels,
    haplotypeInterpreters,
    markers,
    citations,
  };
}

let cachedCatalog: RsidExplorerCatalog | null = null;
let cachedRsidSet: ReadonlySet<string> | null = null;
let cachedCoordFallback: ReadonlyMap<string, string> | null = null;
let cachedSearchIndex: ReadonlyMap<string, string> | null = null;

/**
 * Lazily decode and memoize the 194-SNP / 170-DOI clean-room rsID Explorer catalog.
 */
export function loadRsidExplorerCatalog(): RsidExplorerCatalog {
  if (cachedCatalog) return cachedCatalog;
  cachedCatalog = decodeRsidExplorerPayload(
    RSID_EXPLORER_DELTA_B64,
    RSID_EXPLORER_MAX_INFLATED_BYTES,
  );
  return cachedCatalog;
}

/**
 * Return the set of all 194 catalog rsIDs for single-pass `parseRawGenomeText(text, { extraRsids })`.
 */
export function getRsidExplorerRsids(): ReadonlySet<string> {
  if (cachedRsidSet) return cachedRsidSet;
  const cat = loadRsidExplorerCatalog();
  cachedRsidSet = new Set(cat.markers.map(m => m.rsid));
  return cachedRsidSet;
}

/**
 * Return a GRCh37 `${chrom}:${posHg19}` -> `rsid` lookup map for `.vcf` files with `ID='.'`.
 */
export function getRsidExplorerCoordFallback(): ReadonlyMap<string, string> {
  if (cachedCoordFallback) return cachedCoordFallback;
  const cat = loadRsidExplorerCatalog();
  const map = new Map<string, string>();
  for (const m of cat.markers) {
    map.set(`${m.chrom}:${m.posHg19}`, m.rsid);
  }
  cachedCoordFallback = map;
  return cachedCoordFallback;
}

function getMarkerStaticSearchBlob(marker: RsidMarkerRecord): string {
  if (!cachedSearchIndex) {
    const cat = loadRsidExplorerCatalog();
    const idx = new Map<string, string>();
    for (const m of cat.markers) {
      const parts = [
        m.rsid,
        m.gene,
        m.title,
        m.domain,
        m.subgroup,
        `chr${m.chrom}`,
        m.evidenceTier,
        m.mechanism,
        ...(m.drugs ?? []),
        ...(m.searchAliases ?? []),
        ...(m.selectionContext ? [m.selectionContext] : []),
      ];
      idx.set(m.rsid, foldSearchText(parts.join(' ')));
    }
    cachedSearchIndex = idx;
  }
  return cachedSearchIndex.get(marker.rsid) ?? '';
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

function canonicalDiploid(a: string, b: string): string {
  return a <= b ? `${a}${b}` : `${b}${a}`;
}

function normalizeRawGenotypeInput(raw: string | undefined): { readonly bases: string; readonly isHemizygous: boolean } {
  if (!raw || typeof raw !== 'string') return { bases: '', isHemizygous: false };
  const cleaned = raw.trim().toUpperCase().replace(/[\s/|\\]/g, '');
  if (cleaned.length === 1 && /^[ACGT]$/.test(cleaned)) {
    return { bases: cleaned, isHemizygous: true };
  }
  if (cleaned.length === 2 && /^[ACGT]{2}$/.test(cleaned)) {
    return { bases: cleaned, isHemizygous: false };
  }
  return { bases: '', isHemizygous: false };
}

interface MatchedGenotypeInternal {
  readonly genotype: string;
  readonly annotation: RsidGenotypeAnnotation;
  readonly strandNormalized: boolean;
  readonly isHemizygous: boolean;
  readonly isHeterozygous: boolean;
}

/**
 * Match a raw genotype string against a GRCh37 forward (+) strand marker with strict
 * palindromic (A/T, C/G) no-auto-flip protection and chrX hemizygous normalization.
 */
export function matchExplorerGenotype(
  rawGt: string | undefined,
  marker: RsidMarkerRecord,
): MatchedGenotypeInternal | null {
  const { bases, isHemizygous } = normalizeRawGenotypeInput(rawGt);
  if (!bases) return null;

  const lookupKey =
    bases.length === 1
      ? marker.chrom === 'X' || marker.chrom === 'Y' || marker.chrom === 'MT'
        ? `${bases}${bases}`
        : ''
      : canonicalDiploid(bases[0], bases[1]);

  if (!lookupKey) return null;

  const direct = Object.hasOwn(marker.genotypes, lookupKey) ? marker.genotypes[lookupKey] : undefined;
  if (direct) {
    return {
      genotype: isHemizygous ? bases : lookupKey,
      annotation: direct,
      strandNormalized: false,
      isHemizygous,
      isHeterozygous: !isHemizygous && lookupKey[0] !== lookupKey[1],
    };
  }

  // Never auto-flip palindromic A/T or C/G SNPs
  if (marker.isPalindromic) {
    return null;
  }

  const c0 = complementBase(lookupKey[0]);
  const c1 = complementBase(lookupKey[1]);
  if (!c0 || !c1) return null;
  const compKey = canonicalDiploid(c0, c1);
  const compAnn = Object.hasOwn(marker.genotypes, compKey) ? marker.genotypes[compKey] : undefined;
  if (!compAnn) return null;

  return {
    genotype: isHemizygous ? c0 : compKey,
    annotation: compAnn,
    strandNormalized: true,
    isHemizygous,
    isHeterozygous: !isHemizygous && compKey[0] !== compKey[1],
  };
}

function toLookupMap(
  input: ReadonlyMap<string, string> | Readonly<Record<string, string>> | ParsedRawGenome,
): ReadonlyMap<string, string> {
  if (input instanceof Map) return input;
  const maybeParsed = input as Partial<ParsedRawGenome>;
  if (
    maybeParsed &&
    typeof maybeParsed === 'object' &&
    maybeParsed.panelGenotypes &&
    typeof maybeParsed.panelGenotypes === 'object' &&
    typeof maybeParsed.totalLines === 'number'
  ) {
    const out = new Map<string, string>();
    for (const [k, v] of Object.entries(maybeParsed.panelGenotypes)) {
      if (v) out.set(k, v);
    }
    return out;
  }
  const out = new Map<string, string>();
  if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input as Readonly<Record<string, string>>)) {
      if (typeof v === 'string' && v) out.set(k, v);
    }
  }
  return out;
}

function countAllele(gt: string | null, allele: string): number {
  if (!gt) return 0;
  let c = 0;
  for (let i = 0; i < gt.length; i++) {
    if (gt[i] === allele) c++;
  }
  return c;
}

function buildHaplotypeResult(
  meta: RsidHaplotypeInterpreterMeta,
  rawMatchedByRsid: ReadonlyMap<string, MatchedGenotypeInternal>,
  unlockedSet: ReadonlySet<string>,
  unlockSensitive: boolean,
): RsidHaplotypeResult {
  const gtRecord = Object.create(null) as Record<string, string | null>;
  let calledCount = 0;
  let anyGated = false;

  for (const rsid of meta.rsids) {
    const hit = rawMatchedByRsid.get(rsid);
    if (hit) calledCount++;
    if (hit && meta.requiresConsentGate && !unlockSensitive && !unlockedSet.has(rsid)) {
      anyGated = true;
    }
    gtRecord[rsid] = null;
  }

  if (calledCount === 0) {
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: meta.requiresConsentGate,
      isGatedHidden: false,
      calledCount: 0,
      totalRequiredCount: meta.rsids.length,
      status: 'missing',
      summaryLabel: 'Not assayed in file',
      interpretation: 'None of the constituent tag-SNPs for this multi-SNP summary were present in the loaded file.',
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }

  if (anyGated) {
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: meta.requiresConsentGate,
      isGatedHidden: true,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status: 'gated',
      summaryLabel: 'Hidden pending opt-in consent',
      interpretation:
        'Constituent genotypes were detected in the file and remain concealed until explicit educational consent is acknowledged.',
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }

  for (const rsid of meta.rsids) {
    gtRecord[rsid] = rawMatchedByRsid.get(rsid)?.genotype ?? null;
  }

  const allCalled = calledCount === meta.rsids.length;
  const status: RsidHaplotypeResult['status'] = allCalled ? 'called' : 'partial';

  if (meta.id === 'apoe_isoform') {
    const g429 = gtRecord.rs429358;
    const g7412 = gtRecord.rs7412;
    if (!g429 || !g7412) {
      return {
        id: meta.id,
        title: meta.title,
        rsids: meta.rsids,
        requiresConsentGate: meta.requiresConsentGate,
        isGatedHidden: false,
        calledCount,
        totalRequiredCount: meta.rsids.length,
        status: 'partial',
        summaryLabel: 'Partial APOE call (both rs429358 and rs7412 required)',
        interpretation:
          'Only one of the two APOE defining SNPs was called; both rs429358 and rs7412 are required to determine the isoform combination.',
        genotypes: gtRecord,
        unphasedCaveat: false,
        note: meta.note,
      };
    }
    const combo = `${g429}/${g7412}`;
    let summaryLabel = `Unusual combination (${combo})`;
    let interpretation = 'Rare APOE allele configuration; confirm via phased clinical sequencing.';
    let unphasedCaveat = false;
    if (combo === 'TT/TT') {
      summaryLabel = 'e2/e2';
      interpretation = 'Two epsilon-2 alleles (rs429358 T/T, rs7412 T/T); associated with lower LDL-C on average and rare type III hyperlipoproteinemia awareness.';
    } else if (combo === 'TT/CT') {
      summaryLabel = 'e2/e3';
      interpretation = 'One epsilon-2 and one epsilon-3 allele (rs429358 T/T, rs7412 C/T).';
    } else if (combo === 'TT/CC') {
      summaryLabel = 'e3/e3';
      interpretation = 'Most common worldwide reference combination (rs429358 T/T, rs7412 C/C).';
    } else if (combo === 'CT/CC') {
      summaryLabel = 'e3/e4';
      interpretation = 'One epsilon-3 and one epsilon-4 allele (rs429358 C/T, rs7412 C/C); educational late-onset lipid and cognitive awareness marker.';
    } else if (combo === 'CC/CC') {
      summaryLabel = 'e4/e4';
      interpretation = 'Two epsilon-4 alleles (rs429358 C/C, rs7412 C/C); elevated educational awareness marker requiring professional counseling for any health context.';
    } else if (combo === 'CT/CT') {
      summaryLabel = 'e2/e4 (unphased cis/trans caveat)';
      interpretation = 'Double heterozygote (rs429358 C/T, rs7412 C/T): overwhelmingly trans e2/e4, though unphased microarrays cannot exclude the rare cis e1/e3 configuration.';
      unphasedCaveat = true;
    }
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: meta.requiresConsentGate,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat,
      note: meta.note,
    };
  }

  if (meta.id === 'tas2r38_bitter') {
    const g1 = gtRecord.rs713598; // G=P (Pro49), C=A (Ala49)
    const g2 = gtRecord.rs1726866; // G=A (Ala262), A=V (Val262)
    const g3 = gtRecord.rs10246939; // C=V (Val296), T=I (Ile296)
    if (!g1 || !g2 || !g3) {
      return {
        id: meta.id,
        title: meta.title,
        rsids: meta.rsids,
        requiresConsentGate: false,
        isGatedHidden: false,
        calledCount,
        totalRequiredCount: meta.rsids.length,
        status: 'partial',
        summaryLabel: 'Partial TAS2R38 call',
        interpretation: 'Fewer than three TAS2R38 coding sites were assayed; full PAV/AVI assignment uses all three loci.',
        genotypes: gtRecord,
        unphasedCaveat: false,
        note: meta.note,
      };
    }
    const pCount = countAllele(g1, 'G');
    const a262Count = countAllele(g2, 'G');
    const v296Count = countAllele(g3, 'C');
    let summaryLabel: string;
    let interpretation: string;
    let unphasedCaveat = false;
    if (pCount === 2 && a262Count === 2 && v296Count === 2) {
      summaryLabel = 'PAV/PAV (Strong Bitter Taster)';
      interpretation = 'Homozygous PAV haplotype across Ala49Pro, Val262Ala, and Ile296Val; heightened sensitivity to PTC, PROP, and brassica glucosinolates.';
    } else if (pCount === 0 && a262Count === 0 && v296Count === 0) {
      summaryLabel = 'AVI/AVI (Bitter Non-Taster)';
      interpretation = 'Homozygous AVI haplotype across all three TAS2R38 coding sites; low or absent sensitivity to PTC/PROP bitterness.';
    } else if (pCount === 1 && a262Count === 1 && v296Count === 1) {
      summaryLabel = 'PAV/AVI (Intermediate Taster)';
      interpretation = 'Heterozygous across all three TAS2R38 coding sites (most commonly PAV/AVI); intermediate bitter taste sensitivity.';
      unphasedCaveat = true;
    } else {
      summaryLabel = 'Rare recombinant TAS2R38 haplotype (e.g., AAV/PAI)';
      interpretation = `Non-canonical allele dosage across the three TAS2R38 sites (P=${pCount}, A262=${a262Count}, V296=${v296Count}); rare intermediate-sensitivity haplotypes occur particularly in African populations.`;
      unphasedCaveat = (pCount === 1 ? 1 : 0) + (a262Count === 1 ? 1 : 0) + (v296Count === 1 ? 1 : 0) >= 2;
    }
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: false,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat,
      note: meta.note,
    };
  }

  if (meta.id === 'celiac_hla_dq') {
    const dq25 = countAllele(gtRecord.rs2187668, 'T');
    const dq8 = countAllele(gtRecord.rs7454108, 'C');
    const dq22 = countAllele(gtRecord.rs7775228, 'C');
    const unassayed: string[] = [];
    if (!gtRecord.rs2187668) unassayed.push('DQ2.5 (rs2187668)');
    if (!gtRecord.rs7454108) unassayed.push('DQ8 (rs7454108)');
    if (!gtRecord.rs7775228) unassayed.push('DQ2.2 (rs7775228)');
    const present: string[] = [];
    if (dq25 > 0) present.push(`HLA-DQ2.5 (${dq25}x)`);
    if (dq8 > 0) present.push(`HLA-DQ8 (${dq8}x)`);
    if (dq22 > 0) present.push(`HLA-DQ2.2 (${dq22}x)`);
    const summaryLabel =
      present.length > 0
        ? unassayed.length > 0
          ? `${present.join(' + ')} (partial: ${calledCount}/3 tags assayed)`
          : present.join(' + ')
        : unassayed.length > 0
          ? `Partial HLA-DQ call (${calledCount}/3 tags assayed; none detected at assayed loci)`
          : 'No assayed HLA-DQ2.5 / DQ8 / DQ2.2 tags detected';
    const interpretation =
      present.length > 0
        ? `Carries European-calibrated permissive HLA-DQ tag signal (${present.join(', ')}).${unassayed.length > 0 ? ` Unassayed in file: ${unassayed.join(', ')}.` : ''} Most carriers never develop celiac disease; clinical serology is required for evaluation.`
        : unassayed.length > 0
          ? `No permissive tag detected across the ${calledCount} assayed locus/loci; unassayed in file: ${unassayed.join(', ')}. Tag-SNP coverage varies across non-European ancestries.`
          : 'None of the three assayed European HLA-DQ celiac tag alleles were present; tag-SNP coverage varies across non-European ancestries.';
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: false,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }

  if (meta.id === 'abo_blood_proxy') {
    const gO = gtRecord.rs505922; // T=O proxy, C=non-O
    const gB = gtRecord.rs8176746; // T=B-transferase, G=non-B
    if (!gO || !gB) {
      return {
        id: meta.id,
        title: meta.title,
        rsids: meta.rsids,
        requiresConsentGate: false,
        isGatedHidden: false,
        calledCount,
        totalRequiredCount: meta.rsids.length,
        status: 'partial',
        summaryLabel: 'Partial ABO proxy call',
        interpretation: 'Both rs505922 and rs8176746 are required for the 2-SNP educational ABO proxy.',
        genotypes: gtRecord,
        unphasedCaveat: false,
        note: meta.note,
      };
    }
    const cNonO = countAllele(gO, 'C');
    const tB = countAllele(gB, 'T');
    let summaryLabel: string;
    if (cNonO === 0) {
      summaryLabel = tB === 0 ? 'Group O (O/O LD proxy)' : 'Group O proxy (discordant B-tag LD)';
    } else if (cNonO === 1) {
      summaryLabel = tB >= 1 ? 'Group B (B/O LD proxy)' : 'Group A (A/O LD proxy)';
    } else {
      summaryLabel = tB === 2 ? 'Group B (B/B LD proxy)' : tB === 1 ? 'Group AB (A/B LD proxy)' : 'Group A (A/A LD proxy)';
    }
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: false,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation: `2-SNP research proxy suggests ${summaryLabel}. Never use for clinical typing or transfusion; rs505922 is an LD tag for the rs8176719 O-deletion.`,
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }

  if (meta.id === 'hfe_compound') {
    const hasC282Y = Boolean(gtRecord.rs1800562);
    const hasH63D = Boolean(gtRecord.rs1799945);
    const c282y = countAllele(gtRecord.rs1800562, 'A');
    const h63d = countAllele(gtRecord.rs1799945, 'G');
    let summaryLabel: string;
    let interpretation: string;
    let unphasedCaveat = false;
    if (!hasC282Y || !hasH63D) {
      if (hasC282Y) {
        summaryLabel =
          c282y === 2
            ? 'Partial HFE: C282Y/C282Y (H63D unassayed)'
            : c282y === 1
              ? 'Partial HFE: C282Y Single Carrier (H63D unassayed)'
              : 'Partial HFE: Reference at C282Y (H63D unassayed)';
        interpretation = `Only rs1800562 (C282Y = ${gtRecord.rs1800562}) was present in the file; rs1799945 (H63D) was not assayed, so compound C282Y/H63D status cannot be determined.`;
      } else {
        summaryLabel =
          h63d === 2
            ? 'Partial HFE: H63D/H63D (C282Y unassayed)'
            : h63d === 1
              ? 'Partial HFE: H63D Single Carrier (C282Y unassayed)'
              : 'Partial HFE: Reference at H63D (C282Y unassayed)';
        interpretation = `Only rs1799945 (H63D = ${gtRecord.rs1799945}) was present in the file; rs1800562 (C282Y) was not assayed, so C282Y carrier or compound status cannot be ruled out.`;
      }
      return {
        id: meta.id,
        title: meta.title,
        rsids: meta.rsids,
        requiresConsentGate: meta.requiresConsentGate,
        isGatedHidden: false,
        calledCount,
        totalRequiredCount: meta.rsids.length,
        status: 'partial',
        summaryLabel,
        interpretation,
        genotypes: gtRecord,
        unphasedCaveat: false,
        note: meta.note,
      };
    }
    if (c282y === 2) {
      summaryLabel = 'C282Y/C282Y (Homozygous)';
      interpretation = 'Two C282Y (rs1800562 A) alleles; associated with elevated hereditary iron-accumulation awareness, with incomplete penetrance modified by sex, age, and diet.';
    } else if (c282y === 1 && h63d >= 1) {
      summaryLabel = 'C282Y/H63D Compound Carrier (unphased)';
      interpretation = 'Carries both C282Y (rs1800562 A) and H63D (rs1799945 G); associated with modest iron-index elevation awareness when in trans (phase is unverified on standard arrays).';
      unphasedCaveat = true;
    } else if (c282y === 1) {
      summaryLabel = 'C282Y Single Carrier';
      interpretation = 'One C282Y (rs1800562 A) copy with reference H63D; typical carrier status.';
    } else if (h63d === 2) {
      summaryLabel = 'H63D/H63D (Homozygous)';
      interpretation = 'Two H63D (rs1799945 G) alleles; mild transferrin saturation shift without strong standalone iron-overload penetrance.';
    } else if (h63d === 1) {
      summaryLabel = 'H63D Single Carrier';
      interpretation = 'One H63D (rs1799945 G) copy; common variant with minimal standalone effect.';
    } else {
      summaryLabel = 'Reference at C282Y and H63D';
      interpretation = 'Neither C282Y nor H63D detected; rare HFE and non-HFE iron-regulation variants remain unassayed.';
    }
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: meta.requiresConsentGate,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat,
      note: meta.note,
    };
  }

  if (meta.id === 'lct_lactase') {
    const eur13910 = countAllele(gtRecord.rs4988235, 'A');
    const eur22018 = countAllele(gtRecord.rs182549, 'T');
    const afr14010 = countAllele(gtRecord.rs145946881, 'G');
    const arab13915 = countAllele(gtRecord.rs41380347, 'C');
    const sweeps: string[] = [];
    if (eur13910 > 0) sweeps.push(`European -13910*T (${eur13910}x)`);
    else if (eur22018 > 0) sweeps.push(`European -22018*A tag (${eur22018}x)`);
    if (afr14010 > 0) sweeps.push(`East African -14010*C (${afr14010}x)`);
    if (arab13915 > 0) sweeps.push(`Arabian -13915*G (${arab13915}x)`);
    const summaryLabel =
      sweeps.length > 0
        ? `Lactase Persistent (${sweeps.join(' + ')})`
        : 'Ancestral Lactase Non-Persistent across assayed sweeps';
    const interpretation =
      sweeps.length > 0
        ? `Carries dominant lactase-persistence enhancer allele(s): ${sweeps.join(', ')}.`
        : 'Reference ancestral alleles across all assayed MCM6 regulatory sweeps; other regional sweeps (such as -13907*G) are not always probed on consumer arrays.';
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: false,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status,
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }

  // mthfr_folate
  const has677 = Boolean(gtRecord.rs1801133);
  const has1298 = Boolean(gtRecord.rs1801131);
  const c677t = countAllele(gtRecord.rs1801133, 'A');
  const a1298c = countAllele(gtRecord.rs1801131, 'G');
  let summaryLabel: string;
  let interpretation: string;
  let unphasedCaveat = false;
  if (!has677 || !has1298) {
    if (has677) {
      summaryLabel =
        c677t === 2
          ? 'Partial MTHFR: 677T/T (A1298C unassayed)'
          : c677t === 1
            ? 'Partial MTHFR: 677C/T (A1298C unassayed)'
            : 'Partial MTHFR: Reference at C677T (A1298C unassayed)';
      interpretation = `Only rs1801133 (C677T = ${gtRecord.rs1801133}) was present in the file; rs1801131 (A1298C) was not assayed.`;
    } else {
      summaryLabel =
        a1298c === 2
          ? 'Partial MTHFR: 1298C/C (C677T unassayed)'
          : a1298c === 1
            ? 'Partial MTHFR: 1298A/C (C677T unassayed)'
            : 'Partial MTHFR: Reference at A1298C (C677T unassayed)';
      interpretation = `Only rs1801131 (A1298C = ${gtRecord.rs1801131}) was present in the file; rs1801133 (C677T) was not assayed, so compound or C677T status is undetermined.`;
    }
    return {
      id: meta.id,
      title: meta.title,
      rsids: meta.rsids,
      requiresConsentGate: false,
      isGatedHidden: false,
      calledCount,
      totalRequiredCount: meta.rsids.length,
      status: 'partial',
      summaryLabel,
      interpretation,
      genotypes: gtRecord,
      unphasedCaveat: false,
      note: meta.note,
    };
  }
  if (c677t === 2) {
    summaryLabel = '677T/T (Val222/Val222) Reduced Activity';
    interpretation = 'Two rs1801133 A alleles (c.677T/T) confer thermolabile MTHFR with ~30% residual in vitro enzyme activity; dietary folate status modulates homocysteine.';
  } else if (c677t === 1 && a1298c >= 1) {
    summaryLabel = '677C/T + 1298A/C Compound Heterozygote (unphased)';
    interpretation = 'Carries one rs1801133 A allele and rs1801131 G allele(s); when in trans, confers moderate reduction in MTHFR enzyme activity relative to 677C/C.';
    unphasedCaveat = true;
  } else if (c677t === 1) {
    summaryLabel = '677C/T Single Heterozygote';
    interpretation = 'One rs1801133 A allele (~65% residual enzyme activity in vitro); very common globally.';
  } else if (a1298c === 2) {
    summaryLabel = '1298C/C (Ala429/Ala429)';
    interpretation = 'Two rs1801131 G alleles with reference 677C/C; mild biochemical shift without marked homocysteine elevation on its own.';
  } else if (a1298c === 1) {
    summaryLabel = '1298A/C Single Heterozygote';
    interpretation = 'One rs1801131 G allele with reference 677C/C; minimal standalone effect.';
  } else {
    summaryLabel = 'Reference at C677T and A1298C';
    interpretation = 'Reference alleles at both common MTHFR coding sites (rs1801133 G/G, rs1801131 T/T).';
  }
  return {
    id: meta.id,
    title: meta.title,
    rsids: meta.rsids,
    requiresConsentGate: false,
    isGatedHidden: false,
    calledCount,
    totalRequiredCount: meta.rsids.length,
    status,
    summaryLabel,
    interpretation,
    genotypes: gtRecord,
    unphasedCaveat,
    note: meta.note,
  };
}

function resolveDominantAncestry(options: AnalyzeRsidExplorerOptions): ContinentalAfKey {
  if (options.dominantAncestry) return options.dominantAncestry;
  if (options.ancestryShares) {
    let bestKey: ContinentalAfKey = 'global';
    let bestVal = 0;
    for (const key of ['EUR', 'AFR', 'EAS', 'SAS', 'AMR'] as const) {
      const v = options.ancestryShares[key];
      if (typeof v === 'number' && Number.isFinite(v) && v > bestVal) {
        bestVal = v;
        bestKey = key;
      }
    }
    if (bestVal >= 0.35) return bestKey;
  }
  return 'global';
}

function computeStrandQcAudit(
  catalog: RsidExplorerCatalog,
  rawMatchedByRsid: ReadonlyMap<string, MatchedGenotypeInternal>,
  dominantAncestry: ContinentalAfKey,
  options: AnalyzeRsidExplorerOptions,
  unlockSensitive: boolean,
  unlockedSet: ReadonlySet<string>,
): StrandQcAuditReport {
  const buildBeacons = ['rs16969968', 'rs17782313'];
  let buildEvidenceCount = 0;
  for (const rsid of buildBeacons) {
    if (rawMatchedByRsid.has(rsid)) buildEvidenceCount++;
  }
  const detectedBuild: StrandQcAuditReport['detectedBuild'] =
    options.detectedBuildHint ?? (buildEvidenceCount > 0 ? 'GRCh37' : 'unknown');

  let palindromicMatchedCount = 0;
  for (const m of catalog.markers) {
    if (m.isPalindromic && rawMatchedByRsid.has(m.rsid)) {
      palindromicMatchedCount++;
    }
  }

  // Palindromic canary flip audit strictly aligned with continental forward-strand allele polarities
  let flipSignals = 0;
  const gIl6 = rawMatchedByRsid.get('rs1800795')?.genotype ?? null;
  const gSrd = rawMatchedByRsid.get('rs523349')?.genotype ?? null;
  const gSlc45 = rawMatchedByRsid.get('rs16891982')?.genotype ?? null;
  if (dominantAncestry === 'AFR') {
    if (gIl6 === 'CC') flipSignals++;
    if (gSrd === 'GG') flipSignals++;
    if (gSlc45 === 'GG') flipSignals++;
  } else if (dominantAncestry === 'EAS') {
    if (gIl6 === 'CC') flipSignals++;
    if (gSlc45 === 'GG') flipSignals++;
  } else if (dominantAncestry === 'EUR') {
    // In EUR, rs16891982 GG is 88% normal forward-strand; CC + IL6 CC + SRD5A2 GG signals minus-strand flip
    if (gSlc45 === 'CC' && gIl6 === 'CC' && gSrd === 'GG') {
      flipSignals = 2;
    }
  }
  const palindromicCanaryFlipSuspected = flipSignals >= 2;

  // chrX ploidy check across AR, FAM9B, and unlocked G6PD (never read locked consent-gated loci)
  const chrXSentinels = ['rs6152', 'rs5934505', 'rs1050828', 'rs5030868'];
  const markerByRsid = new Map<string, RsidMarkerRecord>(catalog.markers.map(m => [m.rsid, m]));
  let sawXHet = false;
  let sawXHemi = false;
  for (const rsid of chrXSentinels) {
    const marker = markerByRsid.get(rsid);
    if (marker?.clinicalConsentGate && !unlockSensitive && !unlockedSet.has(rsid)) {
      continue;
    }
    const hit = rawMatchedByRsid.get(rsid);
    if (!hit) continue;
    if (hit.isHeterozygous) sawXHet = true;
    else if (hit.isHemizygous) sawXHemi = true;
  }
  const chrXPloidyCall: StrandQcAuditReport['chrXPloidyCall'] = sawXHet
    ? 'XX_diploid_signal'
    : sawXHemi
      ? 'XY_hemizygous_signal'
      : 'undetermined';

  // Reduced clinical-region microarray export detection
  const matchedCatalogCount = rawMatchedByRsid.size;
  let presentDroppedClinical = 0;
  for (const rsid of MAR2026_DROPPED_CLINICAL_RSIDS) {
    if (rawMatchedByRsid.has(rsid)) presentDroppedClinical++;
  }
  const mar2026ReducedExportDetected =
    matchedCatalogCount >= 60 && presentDroppedClinical <= 2;

  // Probable chip profile via Jaccard overlap with catalog chipMask
  let probableChipProfile: ChipProfileId | 'unknown' = 'unknown';
  if (matchedCatalogCount >= 20) {
    let bestScore = -1;
    for (const chip of catalog.chipProfiles) {
      const bit = 1 << chip.bit;
      let inter = 0;
      let union = 0;
      for (const m of catalog.markers) {
        const expected = (m.chipMask & bit) !== 0;
        const present = rawMatchedByRsid.has(m.rsid);
        if (expected && present) inter++;
        if (expected || present) union++;
      }
      const score = union > 0 ? inter / union : 0;
      if (score > bestScore) {
        bestScore = score;
        probableChipProfile = chip.id;
      }
    }
    if (mar2026ReducedExportDetected) {
      probableChipProfile = 'ancestry_mar2026';
    }
  }

  return {
    detectedBuild,
    buildEvidenceCount,
    palindromicMatchedCount,
    palindromicCanaryFlipSuspected,
    chrXPloidyCall,
    probableChipProfile,
    mar2026ReducedExportDetected,
    matchedCatalogCount,
    totalCatalogCount: catalog.markers.length,
  };
}

const DEFAULT_FILTER_STATE: RsidSearchFilterState = {
  query: '',
  domain: 'all',
  evidenceTier: 'all',
  chrom: 'all',
  chipFilter: 'all',
  matchedOnly: false,
  rareOrNotableOnly: false,
  palindromicOnly: false,
  ancientMapOnly: false,
  sortBy: 'notable_first',
};

function chromOrderRank(chrom: string): number {
  const n = Number(chrom);
  if (Number.isInteger(n) && n >= 1 && n <= 22) return n;
  if (chrom === 'X') return 23;
  if (chrom === 'Y') return 24;
  if (chrom === 'MT') return 25;
  return 99;
}

const TIER_RANK: Readonly<Record<EvidenceTier, number>> = {
  'Tier A': 0,
  'Tier B': 1,
  'Tier C': 2,
};

const IMPACT_RANK: Readonly<Record<GenotypeImpactLevel, number>> = {
  elevated: 0,
  notable: 1,
  typical: 2,
};

/**
 * Filter and sort rsID Explorer calls locally in < 2 ms without ever matching
 * against concealed personal genotype strings on locked consent-gated markers.
 */
export function searchRsidExplorerCalls(
  calls: readonly RsidExplorerCall[],
  filterInput: Partial<RsidSearchFilterState> = {},
): readonly RsidExplorerCall[] {
  const filter: RsidSearchFilterState = { ...DEFAULT_FILTER_STATE, ...filterInput };
  const catalog = loadRsidExplorerCatalog();
  let chipBit = 0;
  if (filter.chipFilter !== 'all') {
    const chipMeta = catalog.chipProfiles.find(c => c.id === filter.chipFilter);
    if (!chipMeta) return [];
    chipBit = 1 << chipMeta.bit;
  }

  const tokens = foldSearchText(filter.query)
    .split(/\s+/)
    .filter(t => t.length > 0);
  const normFilterChrom = filter.chrom === 'all' ? 'all' : normalizeChrom(filter.chrom);

  const matched: RsidExplorerCall[] = [];
  for (const call of calls) {
    const m = call.marker;
    if (filter.domain !== 'all' && m.domain !== filter.domain) continue;
    if (filter.evidenceTier !== 'all' && m.evidenceTier !== filter.evidenceTier) continue;
    if (normFilterChrom !== 'all' && m.chrom !== normFilterChrom) continue;
    if (chipBit !== 0 && (m.chipMask & chipBit) === 0) continue;
    if (filter.matchedOnly && !call.isMatched) continue;
    if (filter.rareOrNotableOnly && !(call.isNotable || call.isRareInUserAncestry)) continue;
    if (filter.palindromicOnly && !m.isPalindromic) continue;
    if (filter.ancientMapOnly && !m.ancientMapId) continue;

    if (tokens.length > 0) {
      let haystack = getMarkerStaticSearchBlob(m);
      // Side-channel protection: only append personal genotype text when matched AND unlocked
      if (call.isMatched && !call.isGatedHidden && call.genotype && call.annotation) {
        haystack = `${haystack} ${foldSearchText(`${call.genotype} ${call.annotation.label} ${call.annotation.summary}`)}`;
      }
      let allMatch = true;
      for (const tok of tokens) {
        if (!haystack.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;
    }

    matched.push(call);
  }

  matched.sort((a, b) => {
    if (filter.sortBy === 'evidence_tier') {
      const td = TIER_RANK[a.marker.evidenceTier] - TIER_RANK[b.marker.evidenceTier];
      if (td !== 0) return td;
      return a.marker.gene.localeCompare(b.marker.gene) || a.marker.rsid.localeCompare(b.marker.rsid);
    }
    if (filter.sortBy === 'chrom_pos') {
      const cd = chromOrderRank(a.marker.chrom) - chromOrderRank(b.marker.chrom);
      if (cd !== 0) return cd;
      return a.marker.posHg19 - b.marker.posHg19;
    }
    if (filter.sortBy === 'gene_alpha') {
      return a.marker.gene.localeCompare(b.marker.gene) || a.marker.rsid.localeCompare(b.marker.rsid);
    }
    // notable_first
    const aImp = a.annotation && !a.isGatedHidden ? IMPACT_RANK[a.annotation.impact] : a.isMatched ? 3 : 4;
    const bImp = b.annotation && !b.isGatedHidden ? IMPACT_RANK[b.annotation.impact] : b.isMatched ? 3 : 4;
    if (aImp !== bImp) return aImp - bImp;
    if (a.isRareInUserAncestry !== b.isRareInUserAncestry) return a.isRareInUserAncestry ? -1 : 1;
    const td = TIER_RANK[a.marker.evidenceTier] - TIER_RANK[b.marker.evidenceTier];
    if (td !== 0) return td;
    return a.marker.gene.localeCompare(b.marker.gene) || a.marker.rsid.localeCompare(b.marker.rsid);
  });

  return matched;
}

/**
 * Pure client-side rsID Explorer matcher across all 194 verified GRCh37 SNPs, 8 domains,
 * 50 opt-in consent-gated clinical-awareness loci, 22 Ancient DNA Map deep links,
 * educational multi-SNP haplotype interpreters (APOE, LCT/MCM6, MTHFR, TAS2R38, HFE,
 * HLA-DQ, ABO), strand/chip QC diagnostics, and 18 OD-N5-01 PHARMWATCH unassayed-LoF
 * coverage panels.
 */
export function analyzeRsidExplorer(
  genotypeInput: ReadonlyMap<string, string> | Readonly<Record<string, string>> | ParsedRawGenome,
  options: AnalyzeRsidExplorerOptions = {},
): RsidExplorerAnalysisResult {
  const catalog = loadRsidExplorerCatalog();
  const gtMap = toLookupMap(genotypeInput);
  const unlockSensitive = Boolean(options.unlockSensitive);
  const unlockedSet: ReadonlySet<string> =
    options.unlockedRsids instanceof Set
      ? options.unlockedRsids
      : Array.isArray(options.unlockedRsids)
        ? new Set(options.unlockedRsids)
        : new Set<string>();
  const dominantAncestry = resolveDominantAncestry(options);

  const rawMatchedByRsid = new Map<string, MatchedGenotypeInternal>();
  const calls: RsidExplorerCall[] = [];
  const ancientMapLinks: RsidAncientMapLink[] = [];

  const domainCounts = new Map<
    RsidDomainId,
    { total: number; matched: number; notable: number; gated: number }
  >();
  for (const d of catalog.domains) {
    domainCounts.set(d.id, { total: 0, matched: 0, notable: 0, gated: 0 });
  }

  let matchedCount = 0;
  let notableCount = 0;
  let consentGatedTotalCount = 0;
  let consentGatedMatchedCount = 0;
  let consentGatedHiddenCount = 0;

  for (const marker of catalog.markers) {
    const dc = domainCounts.get(marker.domain);
    if (dc) {
      dc.total++;
      if (marker.clinicalConsentGate) dc.gated++;
    }
    if (marker.clinicalConsentGate) consentGatedTotalCount++;

    const rawGt = gtMap.get(marker.rsid);
    const hit = matchExplorerGenotype(rawGt, marker);
    if (hit) {
      rawMatchedByRsid.set(marker.rsid, hit);
      matchedCount++;
      if (dc) dc.matched++;
      if (marker.clinicalConsentGate) consentGatedMatchedCount++;
    }

    const isUnlocked = unlockSensitive || unlockedSet.has(marker.rsid);
    const isGatedHidden = Boolean(hit && marker.clinicalConsentGate && !isUnlocked);
    if (isGatedHidden) consentGatedHiddenCount++;

    const visibleAnnotation = hit && !isGatedHidden ? hit.annotation : null;
    const visibleGenotype = hit && !isGatedHidden ? hit.genotype : null;
    const isNotable = Boolean(
      visibleAnnotation &&
        (visibleAnnotation.impact === 'notable' || visibleAnnotation.impact === 'elevated'),
    );
    if (isNotable) {
      notableCount++;
      if (dc) dc.notable++;
    }

    let isRareInUserAncestry = false;
    if (hit && !isGatedHidden) {
      const altCount = countAllele(hit.genotype, marker.alt);
      const refCount = countAllele(hit.genotype, marker.ref);
      const rawDomAf = marker.af[dominantAncestry];
      const altAf =
        dominantAncestry !== 'global' && rawDomAf === 0 && marker.af.global >= 0.05
          ? marker.af.global
          : rawDomAf;
      if ((altCount > 0 && altAf < 0.05) || (refCount > 0 && 1 - altAf < 0.05)) {
        isRareInUserAncestry = true;
      }
    }

    const ancientMapId = marker.ancientMapId ?? null;
    const ancientMapHash = ancientMapId
      ? `#tab=explore&mode=trait_maps&trait=${ancientMapId}`
      : null;

    if (ancientMapId && ancientMapHash) {
      ancientMapLinks.push({
        rsid: marker.rsid,
        gene: marker.gene,
        title: marker.title,
        ancientMapId,
        hashUrl: ancientMapHash,
        isMatched: Boolean(hit),
      });
    }

    calls.push({
      marker,
      genotype: visibleGenotype,
      annotation: visibleAnnotation,
      isMatched: Boolean(hit),
      isNotable,
      isRareInUserAncestry,
      strandNormalized: Boolean(hit?.strandNormalized),
      palindromicCaution: marker.isPalindromic,
      palindromicWarning: marker.isPalindromic ? PALINDROMIC_WARNING_TEXT : null,
      isGatedHidden,
      ancientMapId,
      ancientMapHash,
      ncbiDbSnpUrl: `https://www.ncbi.nlm.nih.gov/snp/${marker.rsid}`,
    });
  }

  // OD-N5-01 Option A: PHARMWATCH unassayed loss-of-function coverage across all 18 panels
  const markersByPharmwatchGene = new Map<string, RsidMarkerRecord[]>();
  for (const m of catalog.markers) {
    if (!m.pharmwatchGene) continue;
    const list = markersByPharmwatchGene.get(m.pharmwatchGene);
    if (list) list.push(m);
    else markersByPharmwatchGene.set(m.pharmwatchGene, [m]);
  }

  const pharmwatchCoverage: PharmwatchLiveCoverage[] = catalog.pharmwatchPanels.map(panel => {
    const panelMarkers = markersByPharmwatchGene.get(panel.gene) ?? [];
    let assayedInFileCount = 0;
    const multiHetRsids: string[] = [];
    for (const m of panelMarkers) {
      const hit = rawMatchedByRsid.get(m.rsid);
      if (!hit) continue;
      assayedInFileCount++;
      const isMarkerUnlocked = !m.clinicalConsentGate || unlockSensitive || unlockedSet.has(m.rsid);
      if (isMarkerUnlocked && hit.isHeterozygous) multiHetRsids.push(m.rsid);
    }
    const estimatedLofCoveragePct = Number(
      ((assayedInFileCount / panel.knownCpicOrClinvarLof) * 100).toFixed(2),
    );
    const multiHetUnphasedWarning = multiHetRsids.length >= 2;
    const cnvClause = panel.hasStructuralCnvBlindSpot
      ? ` Structural CNV/deletion variants unassayed (0% coverage).`
      : '';
    const statusBanner = `Assayed Tag-SNPs Only: ${assayedInFileCount} of ${panel.knownCpicOrClinvarLof.toLocaleString('en-US')} known ClinVar/CPIC LoF variants tested (${estimatedLofCoveragePct.toFixed(2)}% coverage).${cnvClause} Reference calls never rule out ${panel.gene} deficiency.`;

    return {
      gene: panel.gene,
      assayedInFileCount,
      catalogTagCount: panel.catalogTagSnps,
      knownLofDenominator: panel.knownCpicOrClinvarLof,
      estimatedLofCoveragePct,
      hasStructuralCnvBlindSpot: panel.hasStructuralCnvBlindSpot,
      multiHetUnphasedWarning,
      multiHetRsids,
      statusBanner,
      blindSpotSummary: panel.blindSpotSummary,
      doiIds: panel.doiIds,
    };
  });

  // Educational multi-SNP haplotype interpreters (5 blueprint + LCT/MCM6 + MTHFR)
  const allInterpreterMetas: readonly RsidHaplotypeInterpreterMeta[] = [
    ...catalog.haplotypeInterpreters,
    ...ADDITIONAL_HAPLOTYPE_METAS,
  ];
  const haplotypes: RsidHaplotypeResult[] = allInterpreterMetas.map(meta =>
    buildHaplotypeResult(meta, rawMatchedByRsid, unlockedSet, unlockSensitive),
  );

  const strandQc = computeStrandQcAudit(
    catalog,
    rawMatchedByRsid,
    dominantAncestry,
    options,
    unlockSensitive,
    unlockedSet,
  );

  const domainSummaries: RsidDomainSummary[] = catalog.domains.map(d => {
    const dc = domainCounts.get(d.id) ?? { total: 0, matched: 0, notable: 0, gated: 0 };
    return {
      id: d.id,
      label: d.label,
      shortLabel: d.shortLabel,
      defaultConsentGated: d.defaultConsentGated,
      totalCount: dc.total,
      matchedCount: dc.matched,
      notableCount: dc.notable,
      consentGatedCount: dc.gated,
    };
  });

  const filteredCalls = options.filter ? searchRsidExplorerCalls(calls, options.filter) : calls;

  return {
    schemaVersion: catalog.schemaVersion,
    milestone: catalog.milestone,
    genomeBuild: catalog.genomeBuild,
    totalCatalogCount: catalog.markers.length,
    matchedCount,
    notableCount,
    palindromicMatchedCount: strandQc.palindromicMatchedCount,
    consentGatedTotalCount,
    consentGatedMatchedCount,
    consentGatedHiddenCount,
    ancientMapLinkedCount: ancientMapLinks.length,
    calls,
    filteredCalls,
    domainSummaries,
    pharmwatchCoverage,
    haplotypes,
    ancientMapLinks,
    strandQc,
    bioethicsNotice: catalog.bioethicsAndYmylNotice,
  };
}
