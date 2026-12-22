/** Standalone strictly zero-clinical / G25-free rsID Explorer subpath (`./rsid-explorer/non-clinical`). */
import {
  buildNcHaplotype,
  decodeNonClinicalRsidShard,
  matchNcGenotype,
  type NcHit,
  RSID_NON_CLINICAL_MAX_INFLATED_BYTES,
  RSID_NON_CLINICAL_PAYLOAD_SHA256,
} from './rsidExplorerNonClinicalShard.js';
import type {
  ContinentalAfKey,
  EvidenceTier,
  GenotypeImpactLevel,
  RsidAncientMapLink,
  RsidChipProfileMeta,
  RsidCitationEntry,
  RsidDomainId,
  RsidDomainMeta,
  RsidDomainSummary,
  RsidExplorerCall,
  RsidHaplotypeInterpreterMeta,
  RsidHaplotypeResult,
  RsidMarkerRecord,
  RsidSearchFilterState,
  StrandQcAuditReport,
} from './rsidExplorerTypes.js';
import type { ParsedRawGenome } from './types.js';

export type {
  RsidAncientMapLink, RsidChipProfileMeta, RsidCitationEntry, RsidDomainId, RsidDomainMeta,
  RsidDomainSummary, RsidExplorerCall, RsidHaplotypeInterpreterMeta, RsidHaplotypeResult,
  RsidMarkerRecord, RsidSearchFilterState, StrandQcAuditReport,
};
export { decodeNonClinicalRsidShard, RSID_NON_CLINICAL_MAX_INFLATED_BYTES, RSID_NON_CLINICAL_PAYLOAD_SHA256 };

export const NON_CLINICAL_CONTRACT_VERSION = '2.2.0' as const;
export const NON_CLINICAL_FDA_POLICY_NOTICE =
  'Non-clinical wellness, traits, evolutionary adaptation, sensory, appearance, athletic, nutrition, and array-QC markers only. Consent-gated clinical, pathogenic, ClinVar, CPIC pharmacogenomic, and disease-susceptibility loci are structurally excluded from this subpath.' as const;
export const NON_CLINICAL_ALLOWED_DOMAINS: readonly RsidDomainId[] = Object.freeze([
  'pigmentation_morphology', 'sensory_taste_olfaction', 'athletics_circadian_sleep',
  'nutrigenomics_metabolism', 'ancient_selection', 'array_qc_diagnostics',
]);
export const CLINICAL_EXCLUDED_DOMAINS: readonly RsidDomainId[] = Object.freeze(['pharmacogenomics', 'immune_hla_longevity']);
export const CLINICAL_EXCLUDED_SUBGROUPS: readonly string[] = Object.freeze([
  'Iron Homeostasis (Consent-Gated)', 'PHARMWATCH Hereditary Blind-Spot Sentinels',
  'HLA Pharmacogenomics & Hypersensitivity Tags', 'HLA Celiac & Autoimmune Tag-SNPs',
  'Autoimmune & Inflammatory Pathways', 'APOE & Neurovascular (Consent-Gated)',
  'Cardiometabolic, Lipids & Thrombosis', 'Alpha-1, Ocular & Blood Group Awareness',
]);
export const CLINICAL_EXCLUDED_RSIDS: readonly string[] = Object.freeze(
  'rs7903146,rs1801282,rs738409,rs13266634,rs855791,rs10490770,rs10774671,rs113010081,rs13342232,rs671,rs662799,rs10830963,rs1801133,rs1801131,rs762551,rs16969968,rs2814778,rs601338,rs2549794,rs1050152,rs6746030,rs8065080,rs12722,rs1800012,rs80356779,rs1042713,rs17602729'.split(','),
);
export const NON_CLINICAL_HAPLOTYPE_IDS: readonly string[] = Object.freeze(['tas2r38_bitter', 'lct_lactase']);

const ALW_D: ReadonlySet<string> = new Set(NON_CLINICAL_ALLOWED_DOMAINS);
const EXC_D: ReadonlySet<string> = new Set(CLINICAL_EXCLUDED_DOMAINS);
const EXC_S: ReadonlySet<string> = new Set(CLINICAL_EXCLUDED_SUBGROUPS);
const EXC_R: ReadonlySet<string> = new Set(CLINICAL_EXCLUDED_RSIDS);
const ALW_H: ReadonlySet<string> = new Set(NON_CLINICAL_HAPLOTYPE_IDS);
const CLIN_RE = /\b(?:cpic|clinvar|pathogenic|pharmacogenomic|pgx|hemochromatosis|thrombosis|alzheimer|type\s+2\s+diabetes|celiac|masld|hiv-?1|oncology|toxicity|hypersensitivity|hereditary\s+blind-spot|consent-gated|esophageal|cancer|triglyceride|homocysteine|fasting\s+glucose|glucose\s+tolerance|autoimmune|ibd|osteoarthritis|tendinopathy|neutropenia|neutrophil|malaria|norovirus|cigarette|smoking|smokers|bone\s+mineral|bmd|ketogenesis|hypoglyc\w*|clinical\s+pain|surgical|cruciate\s+ligament\s+rupture|severe\s+aldh2\s+deficiency|mthfr|abo\s+secretor|bronchodilation|beta-2\s+agonist|amp\s+deaminase\s+deficiency|myoadenylate|nonsense\s+mutation)\b/i;
const TR: Readonly<Record<EvidenceTier, number>> = { 'Tier A': 0, 'Tier B': 1, 'Tier C': 2 };
const IR: Readonly<Record<GenotypeImpactLevel, number>> = { elevated: 0, notable: 1, typical: 2 };
const PAL_WARN = 'Palindromic SNP (A/T or C/G): allele orientation is ambiguous across strands and is never auto-flipped. Confirm your export uses GRCh37 forward (+) strand.';

export interface NonClinicalRsidCatalog {
  readonly contractVersion: typeof NON_CLINICAL_CONTRACT_VERSION;
  readonly schemaVersion: string;
  readonly genomeBuild: 'GRCh37/hg19';
  readonly policyNotice: typeof NON_CLINICAL_FDA_POLICY_NOTICE;
  readonly domains: readonly RsidDomainMeta[];
  readonly chipProfiles: readonly RsidChipProfileMeta[];
  readonly haplotypeInterpreters: readonly RsidHaplotypeInterpreterMeta[];
  readonly markers: readonly RsidMarkerRecord[];
  readonly allowlistRsids: readonly string[];
  readonly excludedCount: number;
  readonly excludedRsids: readonly string[];
  readonly citations: Readonly<Record<string, RsidCitationEntry>>;
}
export interface AnalyzeNonClinicalRsidOptions {
  readonly dominantAncestry?: Exclude<ContinentalAfKey, 'global'>;
  readonly ancestryShares?: Readonly<Partial<Record<Exclude<ContinentalAfKey, 'global'>, number>>>;
  readonly detectedBuildHint?: 'GRCh37' | 'GRCh38_suspected' | 'unknown';
  readonly filter?: Partial<RsidSearchFilterState>;
}
export interface NonClinicalRsidAnalysisResult {
  readonly contractVersion: typeof NON_CLINICAL_CONTRACT_VERSION;
  readonly genomeBuild: 'GRCh37/hg19';
  readonly policyNotice: typeof NON_CLINICAL_FDA_POLICY_NOTICE;
  readonly totalAllowlistCount: number;
  readonly excludedClinicalCount: number;
  readonly matchedCount: number;
  readonly notableCount: number;
  readonly palindromicMatchedCount: number;
  readonly ancientMapLinkedCount: number;
  readonly calls: readonly RsidExplorerCall[];
  readonly filteredCalls: readonly RsidExplorerCall[];
  readonly domainSummaries: readonly RsidDomainSummary[];
  readonly haplotypes: readonly RsidHaplotypeResult[];
  readonly ancientMapLinks: readonly RsidAncientMapLink[];
  readonly strandQc: StrandQcAuditReport;
}

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const nChr = (c: string | number): string => { const s = String(c).replace(/^chr/i, '').toUpperCase(); return s === '23' ? 'X' : s === '24' ? 'Y' : s === '26' || s === 'M' ? 'MT' : s; };
const cRnk = (c: string): number => { const n = +c; return Number.isInteger(n) && n >= 1 && n <= 22 ? n : c === 'X' ? 23 : c === 'Y' ? 24 : c === 'MT' ? 25 : 99; };
const cntA = (g: string | null, a: string): number => (!g ? 0 : (g[0] === a ? 1 : 0) + (g[1] === a ? 1 : 0));

export function isNonClinicalRsidEntry(e: RsidMarkerRecord): boolean {
  if (!e || typeof e !== 'object' || e.clinicalConsentGate !== false || !ALW_D.has(e.domain) || EXC_D.has(e.domain)) return false;
  if ((e.pharmwatchGene && e.pharmwatchGene.length > 0) || (Array.isArray(e.drugs) && e.drugs.length > 0) || EXC_S.has(e.subgroup)) return false;
  const r = typeof e.rsid === 'string' ? e.rsid.trim().toLowerCase() : '';
  if (!r || EXC_R.has(r) || CLIN_RE.test(e.title ?? '') || CLIN_RE.test(e.subgroup ?? '') || CLIN_RE.test(e.mechanism ?? '') || CLIN_RE.test(e.selectionContext ?? '')) return false;
  if (e.genotypes && typeof e.genotypes === 'object') {
    for (const a of Object.values(e.genotypes)) {
      if (a && typeof a === 'object' && (a.impact === 'elevated' || CLIN_RE.test(a.label ?? '') || CLIN_RE.test(a.summary ?? ''))) return false;
    }
  }
  return true;
}

export const isNonClinicalHaplotype = (m: RsidHaplotypeInterpreterMeta): boolean =>
  Boolean(m && typeof m === 'object' && !m.requiresConsentGate && ALW_H.has(m.id));

let cachedCat: NonClinicalRsidCatalog | null = null;
let cachedSet: ReadonlySet<string> | null = null;
let cachedIdx: ReadonlyMap<string, string> | null = null;

export function loadNonClinicalRsidCatalog(): NonClinicalRsidCatalog {
  if (cachedCat) return cachedCat;
  const d = decodeNonClinicalRsidShard();
  for (const mk of d.markers) if (!isNonClinicalRsidEntry(mk)) throw new RangeError(`Non-clinical guard rejected ${mk.rsid}`);
  const allowlistRsids = Object.freeze(d.markers.map(m => m.rsid).sort());
  cachedCat = Object.freeze({
    contractVersion: NON_CLINICAL_CONTRACT_VERSION, schemaVersion: d.schemaVersion, genomeBuild: d.genomeBuild,
    policyNotice: NON_CLINICAL_FDA_POLICY_NOTICE, domains: d.domains, chipProfiles: d.chipProfiles,
    haplotypeInterpreters: d.haplotypeInterpreters, markers: d.markers, allowlistRsids,
    excludedCount: d.excludedCount, excludedRsids: Object.freeze([]), citations: d.citations,
  });
  cachedSet = new Set(allowlistRsids);
  return cachedCat;
}

export const getNonClinicalRsidAllowlist = (): readonly string[] => loadNonClinicalRsidCatalog().allowlistRsids;
export const getNonClinicalRsidAllowlistSet = (): ReadonlySet<string> => {
  if (!cachedSet) loadNonClinicalRsidCatalog();
  return cachedSet as ReadonlySet<string>;
};

const mkBlob = (x: RsidMarkerRecord): string =>
  fold([x.rsid, x.gene, x.title, x.domain, x.subgroup, `chr${x.chrom}`, x.evidenceTier, x.mechanism, ...(x.searchAliases ?? []), ...(x.selectionContext ? [x.selectionContext] : [])].join(' '));

function searchBlob(m: RsidMarkerRecord): string {
  if (!cachedIdx) {
    const idx = new Map<string, string>();
    for (const x of loadNonClinicalRsidCatalog().markers) idx.set(x.rsid, mkBlob(x));
    cachedIdx = idx;
  }
  return cachedIdx.get(m.rsid) ?? mkBlob(m);
}

export function searchRsidExplorerCalls(calls: readonly RsidExplorerCall[], filterInput: Partial<RsidSearchFilterState> = {}): readonly RsidExplorerCall[] {
  const f: RsidSearchFilterState = { query: '', domain: 'all', evidenceTier: 'all', chrom: 'all', chipFilter: 'all', matchedOnly: false, rareOrNotableOnly: false, palindromicOnly: false, ancientMapOnly: false, sortBy: 'notable_first', ...filterInput };
  let bit = 0;
  if (f.chipFilter !== 'all') { const cm = loadNonClinicalRsidCatalog().chipProfiles.find(c => c.id === f.chipFilter); if (!cm) return []; bit = 1 << cm.bit; }
  const toks = fold(f.query).split(/\s+/).filter(Boolean), fC = f.chrom === 'all' ? 'all' : nChr(f.chrom), out: RsidExplorerCall[] = [];
  for (const c of calls) {
    const m = c.marker;
    if (m.clinicalConsentGate || (f.domain !== 'all' && m.domain !== f.domain) || (f.evidenceTier !== 'all' && m.evidenceTier !== f.evidenceTier) || (fC !== 'all' && m.chrom !== fC) || (bit && (m.chipMask & bit) === 0) || (f.matchedOnly && !c.isMatched) || (f.rareOrNotableOnly && !(c.isNotable || c.isRareInUserAncestry)) || (f.palindromicOnly && !m.isPalindromic) || (f.ancientMapOnly && !m.ancientMapId)) continue;
    if (toks.length) {
      let h = searchBlob(m);
      if (c.isMatched && !c.isGatedHidden && c.genotype && c.annotation) h = `${h} ${fold(`${c.genotype} ${c.annotation.label} ${c.annotation.summary}`)}`;
      if (!toks.every(t => h.includes(t))) continue;
    }
    out.push(c);
  }
  return out.sort((a, b) => {
    const tie = (): number => a.marker.gene.localeCompare(b.marker.gene) || a.marker.rsid.localeCompare(b.marker.rsid);
    if (f.sortBy === 'evidence_tier') return TR[a.marker.evidenceTier] - TR[b.marker.evidenceTier] || tie();
    if (f.sortBy === 'chrom_pos') return cRnk(a.marker.chrom) - cRnk(b.marker.chrom) || a.marker.posHg19 - b.marker.posHg19;
    if (f.sortBy === 'gene_alpha') return tie();
    const ai = a.annotation && !a.isGatedHidden ? IR[a.annotation.impact] : a.isMatched ? 3 : 4;
    const bi = b.annotation && !b.isGatedHidden ? IR[b.annotation.impact] : b.isMatched ? 3 : 4;
    return ai - bi || (a.isRareInUserAncestry === b.isRareInUserAncestry ? 0 : a.isRareInUserAncestry ? -1 : 1) || TR[a.marker.evidenceTier] - TR[b.marker.evidenceTier] || tie();
  });
}

export function analyzeNonClinicalRsids(input: ParsedRawGenome | ReadonlyMap<string, string> | Readonly<Record<string, string>>, options: AnalyzeNonClinicalRsidOptions = {}): NonClinicalRsidAnalysisResult {
  const cat = loadNonClinicalRsidCatalog(), allow = getNonClinicalRsidAllowlistSet(), gtMap = new Map<string, string>();
  if (input && typeof input === 'object') {
    const it = input instanceof Map ? input.entries() : Object.entries('panelGenotypes' in input ? ((input as ParsedRawGenome).panelGenotypes && typeof (input as ParsedRawGenome).panelGenotypes === 'object' ? (input as ParsedRawGenome).panelGenotypes : {}) : (input as Readonly<Record<string, string>>));
    for (const [k, v] of it) { const r = String(k).trim().toLowerCase(); if (allow.has(r) && typeof v === 'string' && v.length) gtMap.set(r, v); }
  }
  let dom: ContinentalAfKey = options.dominantAncestry ?? 'global';
  if (!options.dominantAncestry && options.ancestryShares) {
    let best = 0;
    for (const k of ['EUR', 'AFR', 'EAS', 'SAS', 'AMR'] as const) { const v = options.ancestryShares[k]; if (typeof v === 'number' && Number.isFinite(v) && v > best) { best = v; dom = k; } }
    if (best < 0.35) dom = 'global';
  }
  const hits = new Map<string, NcHit>(), calls: RsidExplorerCall[] = [], links: RsidAncientMapLink[] = [];
  let matched = 0, notable = 0, palMatched = 0, linked = 0;
  for (const m of cat.markers) {
    const h = matchNcGenotype(gtMap.get(m.rsid), m);
    if (h) { hits.set(m.rsid, h); matched++; if (m.isPalindromic) palMatched++; }
    const isNot = Boolean(h && (h.ann.impact === 'notable' || h.ann.impact === 'elevated'));
    if (isNot) notable++;
    const af = dom !== 'global' && m.af[dom] === 0 && m.af.global >= 0.05 ? m.af.global : m.af[dom];
    const isRare = Boolean(h && ((cntA(h.gt, m.alt) > 0 && af < 0.05) || (cntA(h.gt, m.ref) > 0 && 1 - af < 0.05)));
    const aId = m.ancientMapId ?? null, aHash = aId ? `#tab=explore&mode=trait_maps&trait=${aId}` : null;
    if (aId && aHash) { linked++; links.push({ rsid: m.rsid, gene: m.gene, title: m.title, ancientMapId: aId, hashUrl: aHash, isMatched: Boolean(h) }); }
    calls.push({ marker: m, genotype: h?.gt ?? null, annotation: h?.ann ?? null, isMatched: Boolean(h), isNotable: isNot, isRareInUserAncestry: isRare, strandNormalized: h?.flip ?? false, palindromicCaution: m.isPalindromic, palindromicWarning: m.isPalindromic ? PAL_WARN : null, isGatedHidden: false, ancientMapId: aId, ancientMapHash: aHash, ncbiDbSnpUrl: `https://www.ncbi.nlm.nih.gov/snp/${m.rsid}` });
  }
  const filteredCalls = options.filter ? searchRsidExplorerCalls(calls, options.filter) : calls;
  const domainSummaries: RsidDomainSummary[] = cat.domains.map(d => {
    let t = 0, mc = 0, nc = 0;
    for (const c of calls) if (c.marker.domain === d.id) { t++; if (c.isMatched) mc++; if (c.isNotable) nc++; }
    return { id: d.id, label: d.label, shortLabel: d.shortLabel, defaultConsentGated: false, totalCount: t, matchedCount: mc, notableCount: nc, consentGatedCount: 0 };
  });
  let chip: StrandQcAuditReport['probableChipProfile'] = 'unknown';
  if (matched >= 20) {
    let best = -1;
    for (const cp of cat.chipProfiles) {
      const bit = 1 << cp.bit; let inter = 0, uni = 0;
      for (const m of cat.markers) { const e = (m.chipMask & bit) !== 0, p = hits.has(m.rsid); if (e && p) inter++; if (e || p) uni++; }
      const sc = uni ? inter / uni : 0; if (sc > best) { best = sc; chip = cp.id; }
    }
  }
  const bEv = (hits.has('rs17782313') ? 1 : 0) + (hits.has('rs4988235') ? 1 : 0);
  const gI = hits.get('rs1800795')?.gt, gS = hits.get('rs523349')?.gt, gL = hits.get('rs16891982')?.gt;
  let fl = 0;
  if (dom === 'AFR') { if (gI === 'CC') fl++; if (gS === 'GG') fl++; if (gL === 'GG') fl++; }
  else if (dom === 'EAS') { if (gI === 'CC') fl++; if (gL === 'GG') fl++; }
  else if (dom === 'EUR' && gL === 'CC' && gI === 'CC' && gS === 'GG') fl = 2;
  let xHet = false, xHemi = false;
  for (const r of ['rs6152', 'rs5934505']) { const h = hits.get(r); if (h?.het) xHet = true; else if (h?.hemi) xHemi = true; }
  return {
    contractVersion: NON_CLINICAL_CONTRACT_VERSION, genomeBuild: cat.genomeBuild, policyNotice: NON_CLINICAL_FDA_POLICY_NOTICE,
    totalAllowlistCount: cat.markers.length, excludedClinicalCount: cat.excludedCount, matchedCount: matched, notableCount: notable,
    palindromicMatchedCount: palMatched, ancientMapLinkedCount: linked, calls, filteredCalls, domainSummaries,
    haplotypes: cat.haplotypeInterpreters.map(h => buildNcHaplotype(h, hits)), ancientMapLinks: links,
    strandQc: { detectedBuild: options.detectedBuildHint ?? (bEv ? 'GRCh37' : 'unknown'), buildEvidenceCount: bEv, palindromicMatchedCount: palMatched, palindromicCanaryFlipSuspected: fl >= 2, chrXPloidyCall: xHet ? 'XX_diploid_signal' : xHemi ? 'XY_hemizygous_signal' : 'undetermined', probableChipProfile: chip, mar2026ReducedExportDetected: false, matchedCatalogCount: matched, totalCatalogCount: cat.markers.length },
  };
}
