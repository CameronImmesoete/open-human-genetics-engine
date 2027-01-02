/**
 * Pure zero-dependency ES2022 GSC MIxS v6 (MIxS-aDNA) & SPAAM AncientMetagenomeDir
 * Conformance Auditor + Lossless minISA / ISA-JSON v1.0 Exporter (`./mixs-isa-auditor`).
 *
 * Clean-room Apache-2.0: explicitly partitions OHGE-native `.ohge` core fields from
 * optional supplementary sample-sheet / v4.8.5 `adnaPmdAuthentication.ts` fields with
 * zero fabricated ENVO/UDG defaults (`"not_present_in_ohge_shard"`), enforces WGS-84,
 * monotonic C14, `ENVO:NNNNNNNN`, `PREPRINT_DOI_RE`, & `EMBARGOED_DOI_SET`, and emits
 * SHA-256-verified minISA / ISA-JSON v1.0 bundles.
 */
import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';
import { EMBARGOED_DOI_SET } from './ohgeDecode.js';
import type { CitationRecord } from './types.js';

export type MixsFieldStatus = 'valid' | 'invalid' | 'missing_core' | 'not_present_in_ohge_shard';
export type UdgTreatmentCode = 'none' | 'udg_half' | 'udg_full' | 'ssdna';
export interface OhgeCoreSampleFields {
  readonly lat?: number | null; readonly lon?: number | null;
  readonly country?: string | null; readonly site?: string | null;
  readonly dateMeanCe?: number | null; readonly cal14cMinCe?: number | null; readonly cal14cMaxCe?: number | null;
  readonly snpCount1240k?: number | null; readonly doi?: string | null;
  readonly spdx?: string | null; readonly sourceArchive?: string | null; readonly enaAccession?: string | null;
}
export interface AdnaSupplementaryFields {
  readonly samp_mat_process?: string | null;
  readonly env_broad_scale?: string | null; readonly env_local_scale?: string | null; readonly env_medium?: string | null;
  readonly skeletal_element?: string | null; readonly endogenous_dna_pct?: number | null;
  readonly pmd_5p_ct?: number | null; readonly contamination_mle?: number | null;
}
export interface MixsAdnaSampleRecord {
  readonly sampleId: string; readonly core: OhgeCoreSampleFields; readonly supplementary?: AdnaSupplementaryFields;
}
export interface MixsViolation {
  readonly sampleId: string; readonly fieldId: string; readonly sourceTier: 'core' | 'supplementary';
  readonly code: string; readonly message: string;
}
export interface SampleMixsReport {
  readonly sampleId: string; readonly coreCompletenessScore: number; readonly fullFairScore: number;
  readonly validCoreCount: number; readonly validSupplementaryCount: number;
  readonly missingCoreCount: number; readonly notPresentInOhgeShardCount: number;
  readonly fieldStatuses: Readonly<Record<string, MixsFieldStatus>>;
  readonly violations: readonly MixsViolation[];
}
export interface AuditMixsAdnaCohortInput { readonly records: readonly MixsAdnaSampleRecord[]; }
export interface AuditMixsAdnaCohortResult {
  readonly conformant: boolean; readonly sampleCount: number;
  readonly coreCompletenessScore: number; readonly fullFairScore: number;
  readonly sampleReports: readonly SampleMixsReport[]; readonly violations: readonly MixsViolation[];
  readonly guard: typeof MIXS_ISA_GUARD;
}
export interface IsaCharacteristic {
  readonly category: string; readonly value: string | number; readonly sourceTier: 'core' | 'supplementary';
}
export interface IsaSampleNode { readonly name: string; readonly characteristics: readonly IsaCharacteristic[]; }
export interface IsaJsonV1Bundle {
  readonly schemaVersion: 'ISA-JSON-1.0-minISA';
  readonly identifier: string; readonly title: string; readonly submissionDate: string;
  readonly ontologySourceReferences: readonly Readonly<{ name: string; version: string; description: string }>[];
  readonly studies: readonly Readonly<{
    identifier: string; readonly title: string;
    readonly materials: Readonly<{ sources: readonly Readonly<{ name: string }>[]; samples: readonly IsaSampleNode[] }>;
    readonly assays: readonly Readonly<{ filename: string; measurementType: string; technologyType: string; dataFiles: readonly string[] }>[];
  }>[];
  readonly coreCompletenessScore: number; readonly fullFairScore: number;
  readonly bundleSha256: string; readonly guard: typeof MIXS_ISA_GUARD;
}
export interface ExportIsaJsonV1Input {
  readonly investigationId: string; readonly investigationTitle: string;
  readonly studyId: string; readonly studyTitle: string; readonly submissionDate: string;
  readonly records: readonly MixsAdnaSampleRecord[];
}
export interface ValidateIsaJsonV1Result {
  readonly valid: boolean; readonly verifiedSha256: boolean; readonly sampleCount: number;
  readonly errors: readonly string[]; readonly guard: typeof MIXS_ISA_GUARD;
}

export const MIXS_ISA_GUARD = Object.freeze({
  moduleId: 'studio-45-mixs-v6-isa-json-conformance',
  policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE' as const,
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true, zeroFabricatedDefaults: true,
});
export const MIXS_ISA_CONSTANTS = Object.freeze({
  mixsVersion: '6.0', isaVersion: '1.0-minISA', maxRecords: 2048, maxStringLen: 256,
  minYearCe: -500_000, maxYearCe: 2027,
  coreFieldCount: 12, supplementaryFieldCount: 8, totalFairFieldCount: 20,
  notPresentToken: 'not_present_in_ohge_shard' as const,
});
export const MIXS_ISA_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  fellowsYates2021: Object.freeze({
    id: 'fellowsYates2021', authors: 'Fellows Yates JA, Andrades Valtueña A, Vågene ÅJ, Cribdon B, et al.', year: 2021,
    title: 'Community-curated and standardised metadata of published ancient metagenomic samples with AncientMetagenomeDir',
    journal: 'Scientific Data', doi: '10.1038/s41597-021-00816-y', url: 'https://doi.org/10.1038/s41597-021-00816-y',
  }),
  meyer2023: Object.freeze({
    id: 'meyer2023', authors: 'Meyer R, Appeltans W, Duncan W, Dimitrova M, et al.', year: 2023,
    title: 'Aligning Standards Communities for Omics Biodiversity Data: Sustainable Darwin Core-MIxS Interoperability',
    journal: 'Biodiversity Data Journal', doi: '10.3897/bdj.11.e112420', url: 'https://doi.org/10.3897/bdj.11.e112420',
  }),
  jorge2022: Object.freeze({
    id: 'jorge2022', authors: 'Jorge F, Brealey JC, Brindley PJ, Buysse M, et al.', year: 2022,
    title: 'MIxS-SA: a MIxS extension defining the minimum information standard for sequence data from symbiont-associated micro-organisms',
    journal: 'ISME Communications', doi: '10.1038/s43705-022-00092-w', url: 'https://doi.org/10.1038/s43705-022-00092-w',
  }),
  minIsa2020: Object.freeze({
    id: 'minIsa2020', authors: 'Scientific Data Editorial', year: 2020,
    title: 'Facilitating author-driven, machine-readable descriptions with the new minISA metadata format',
    journal: 'Scientific Data', doi: '10.1038/s41597-020-00641-9', url: 'https://doi.org/10.1038/s41597-020-00641-9',
  }),
  yilmaz2011: Object.freeze({
    id: 'yilmaz2011', authors: 'Yilmaz P, Kottmann R, Field D, Knight R, et al.', year: 2011,
    title: 'Minimum information about a marker gene sequence (MIMARKS) and minimum information about any (x) sequence (MIxS) specifications',
    journal: 'Nature Biotechnology', doi: '10.1038/nbt.1823', url: 'https://doi.org/10.1038/nbt.1823',
  }),
});

const ENVO_RE = /^ENVO:\d{8}$/;
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const PREPRINT_DOI_RE = /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const INSDC_RE = /^(?:PRJ[EDN][A-Z]\d+|ERS\d+|SRS\d+|DRS\d+|ERR\d+|SRR\d+|DRR\d+|SAME[AG]\d+|SAMN\d+|SAMD\d+|GCA_\d+\.\d+)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CTRL_RE = /[\u0000-\u001f\u007f]/;
const VALID_SPDX: ReadonlySet<string> = new Set(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'CC0-1.0', 'CC-BY-4.0']);
const VALID_UDG: ReadonlySet<string> = new Set(['none', 'udg_half', 'udg_full', 'ssdna']);
const VALID_SUPP_KEYS: ReadonlySet<string> = new Set([
  'samp_mat_process', 'env_broad_scale', 'env_local_scale', 'env_medium',
  'skeletal_element', 'endogenous_dna_pct', 'pmd_5p_ct', 'contamination_mle',
]);
const z0 = (x: number): number => (x === 0 ? 0 : x);
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function isSafeText(v: unknown, maxLen: number = MIXS_ISA_CONSTANTS.maxStringLen): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen && v === v.trim() && !CTRL_RE.test(v);
}
function isAbsent(v: unknown): boolean { return v === undefined || v === null || (typeof v === 'string' && v.trim().length === 0); }
function isValidIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO_DATE_RE.test(s)) return false;
  const y = Number(s.slice(0, 4)); const mo = Number(s.slice(5, 7)); const d = Number(s.slice(8, 10));
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
function encodeUtf8(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const lo = s.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00); i++; }
    }
    if (c <= 0x7f) out.push(c);
    else if (c <= 0x7ff) out.push(0xc0 | (c >>> 6), 0x80 | (c & 0x3f));
    else if (c <= 0xffff) out.push(0xe0 | (c >>> 12), 0x80 | ((c >>> 6) & 0x3f), 0x80 | (c & 0x3f));
    else out.push(0xf0 | (c >>> 18), 0x80 | ((c >>> 12) & 0x3f), 0x80 | ((c >>> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

function validateDoi(v: unknown): { ok: true } | { ok: false; code: string; msg: string } {
  if (!isSafeText(v) || !VALID_DOI_RE.test(v)) return { ok: false, code: 'invalid_doi_syntax', msg: 'Malformed publication_doi.' };
  if (PREPRINT_DOI_RE.test(v)) return { ok: false, code: 'preprint_doi_forbidden', msg: `Preprint DOI rejected: ${v}` };
  if (EMBARGOED_DOI_SET.has(v.toLowerCase())) return { ok: false, code: 'embargoed_doi_forbidden', msg: `Embargoed DOI rejected: ${v}` };
  return { ok: true };
}

function auditSingleRecord(rec: MixsAdnaSampleRecord): SampleMixsReport {
  const sid = rec.sampleId; const c = rec.core; const s = rec.supplementary;
  const statuses: Record<string, MixsFieldStatus> = Object.create(null);
  const violations: MixsViolation[] = [];
  let validCore = 0; let missingCore = 0; let validSupp = 0; let notPresent = 0;
  const addViol = (fieldId: string, sourceTier: 'core' | 'supplementary', code: string, message: string): void => {
    violations.push(Object.freeze({ sampleId: sid, fieldId, sourceTier, code, message }));
  };
  const checkCore = (fieldId: string, val: unknown, ok: boolean, code: string, msg: string): void => {
    if (isAbsent(val)) { statuses[fieldId] = 'missing_core'; missingCore++; return; }
    if (ok) { statuses[fieldId] = 'valid'; validCore++; }
    else { statuses[fieldId] = 'invalid'; addViol(fieldId, 'core', code, msg); }
  };
  const checkSupp = (fieldId: string, val: unknown, ok: boolean, code: string, msg: string): void => {
    if (isAbsent(val)) { statuses[fieldId] = MIXS_ISA_CONSTANTS.notPresentToken; notPresent++; return; }
    if (ok) { statuses[fieldId] = 'valid'; validSupp++; }
    else { statuses[fieldId] = 'invalid'; addViol(fieldId, 'supplementary', code, msg); }
  };
  const inYr = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= MIXS_ISA_CONSTANTS.minYearCe && v <= MIXS_ISA_CONSTANTS.maxYearCe;

  checkCore('lat_lon.lat', c.lat, typeof c.lat === 'number' && Number.isFinite(c.lat) && Math.abs(c.lat) <= 90, 'wgs84_lat_out_of_bounds', 'lat must be in [-90, 90].');
  checkCore('lat_lon.lon', c.lon, typeof c.lon === 'number' && Number.isFinite(c.lon) && Math.abs(c.lon) <= 180, 'wgs84_lon_out_of_bounds', 'lon must be in [-180, 180].');
  checkCore('geo_loc_name.country', c.country, isSafeText(c.country, 128), 'invalid_country', 'country must be trimmed safe text.');
  checkCore('geo_loc_name.site', c.site, isSafeText(c.site, 128), 'invalid_site', 'site must be trimmed safe text.');
  checkCore('collection_date.mean_ce', c.dateMeanCe, inYr(c.dateMeanCe), 'invalid_date_mean', 'dateMeanCe out of range.');
  checkCore('cal_14c_min_ce', c.cal14cMinCe, inYr(c.cal14cMinCe), 'invalid_cal14c_min', 'cal14cMinCe out of range.');
  checkCore('cal_14c_max_ce', c.cal14cMaxCe, inYr(c.cal14cMaxCe), 'invalid_cal14c_max', 'cal14cMaxCe out of range.');
  if (inYr(c.cal14cMinCe) && inYr(c.cal14cMaxCe)) {
    if (c.cal14cMinCe > c.cal14cMaxCe) {
      statuses['cal_14c_min_ce'] = 'invalid'; statuses['cal_14c_max_ce'] = 'invalid'; validCore -= 2;
      addViol('cal_14c_interval', 'core', 'inverted_c14_interval', 'cal14cMinCe must be <= cal14cMaxCe.');
    } else if (inYr(c.dateMeanCe) && (c.dateMeanCe < c.cal14cMinCe || c.dateMeanCe > c.cal14cMaxCe)) {
      statuses['collection_date.mean_ce'] = 'invalid'; validCore -= 1;
      addViol('cal_14c_interval', 'core', 'date_mean_outside_c14_interval', 'dateMeanCe must lie within [cal14cMinCe, cal14cMaxCe].');
    }
  }
  checkCore('snp_count_1240k', c.snpCount1240k, typeof c.snpCount1240k === 'number' && Number.isInteger(c.snpCount1240k) && c.snpCount1240k >= 0 && c.snpCount1240k <= 50_000_000, 'invalid_snp_count', 'snpCount1240k must be non-negative integer.');
  if (isAbsent(c.doi)) { statuses['publication_doi'] = 'missing_core'; missingCore++; }
  else {
    const dv = validateDoi(c.doi);
    if (dv.ok) { statuses['publication_doi'] = 'valid'; validCore++; }
    else { statuses['publication_doi'] = 'invalid'; addViol('publication_doi', 'core', dv.code, dv.msg); }
  }
  checkCore('data_license_spdx', c.spdx, typeof c.spdx === 'string' && VALID_SPDX.has(c.spdx), 'invalid_spdx', 'spdx must be a commercial-safe SPDX ID.');
  checkCore('source_archive', c.sourceArchive, isSafeText(c.sourceArchive, 128), 'invalid_source_archive', 'sourceArchive must be trimmed safe text.');
  checkCore('insdc_accession', c.enaAccession, typeof c.enaAccession === 'string' && INSDC_RE.test(c.enaAccession), 'invalid_insdc_accession', 'enaAccession must match INSDC/ENA accession format.');

  checkSupp('samp_mat_process', s?.samp_mat_process, typeof s?.samp_mat_process === 'string' && VALID_UDG.has(s.samp_mat_process), 'invalid_udg_treatment', 'samp_mat_process must be none|udg_half|udg_full|ssdna.');
  checkSupp('env_broad_scale', s?.env_broad_scale, typeof s?.env_broad_scale === 'string' && ENVO_RE.test(s.env_broad_scale), 'invalid_envo_curie', 'env_broad_scale must match ENVO:NNNNNNNN.');
  checkSupp('env_local_scale', s?.env_local_scale, typeof s?.env_local_scale === 'string' && ENVO_RE.test(s.env_local_scale), 'invalid_envo_curie', 'env_local_scale must match ENVO:NNNNNNNN.');
  checkSupp('env_medium', s?.env_medium, typeof s?.env_medium === 'string' && ENVO_RE.test(s.env_medium), 'invalid_envo_curie', 'env_medium must match ENVO:NNNNNNNN.');
  checkSupp('skeletal_element', s?.skeletal_element, isSafeText(s?.skeletal_element, 128), 'invalid_skeletal_element', 'skeletal_element must be trimmed safe text.');
  checkSupp('endogenous_dna_pct', s?.endogenous_dna_pct, typeof s?.endogenous_dna_pct === 'number' && Number.isFinite(s.endogenous_dna_pct) && s.endogenous_dna_pct >= 0 && s.endogenous_dna_pct <= 100, 'invalid_endogenous_pct', 'endogenous_dna_pct must be in [0, 100].');
  checkSupp('pmd_5p_ct', s?.pmd_5p_ct, typeof s?.pmd_5p_ct === 'number' && Number.isFinite(s.pmd_5p_ct) && s.pmd_5p_ct >= 0 && s.pmd_5p_ct <= 1, 'invalid_pmd_5p_ct', 'pmd_5p_ct must be in [0, 1].');
  checkSupp('contamination_mle', s?.contamination_mle, typeof s?.contamination_mle === 'number' && Number.isFinite(s.contamination_mle) && s.contamination_mle >= 0 && s.contamination_mle <= 1, 'invalid_contamination_mle', 'contamination_mle must be in [0, 1].');

  const coreScore = z0((validCore / MIXS_ISA_CONSTANTS.coreFieldCount) * 100);
  const fullScore = z0(((validCore + validSupp) / MIXS_ISA_CONSTANTS.totalFairFieldCount) * 100);
  return Object.freeze({
    sampleId: sid, coreCompletenessScore: coreScore, fullFairScore: fullScore,
    validCoreCount: validCore, validSupplementaryCount: validSupp,
    missingCoreCount: missingCore, notPresentInOhgeShardCount: notPresent,
    fieldStatuses: Object.freeze(statuses), violations: Object.freeze(violations),
  });
}

function validateAndSortRecords(records: unknown): MixsAdnaSampleRecord[] {
  if (!Array.isArray(records) || records.length === 0 || records.length > MIXS_ISA_CONSTANTS.maxRecords) {
    throw new RangeError(`records must contain 1..${MIXS_ISA_CONSTANTS.maxRecords} entries.`);
  }
  const seen = new Set<string>(); const out: MixsAdnaSampleRecord[] = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw new RangeError(`records[${i}] must be an object.`);
    const rec = r as MixsAdnaSampleRecord;
    if (!isSafeText(rec.sampleId, 128) || seen.has(rec.sampleId)) throw new RangeError(`records[${i}].sampleId must be a unique trimmed safe string.`);
    if (!rec.core || typeof rec.core !== 'object' || Array.isArray(rec.core)) throw new RangeError(`records[${i}].core must be an object.`);
    if (rec.supplementary !== undefined && (!rec.supplementary || typeof rec.supplementary !== 'object' || Array.isArray(rec.supplementary))) {
      throw new RangeError(`records[${i}].supplementary must be an object when supplied.`);
    }
    seen.add(rec.sampleId); out.push(rec);
  }
  out.sort((a, b) => cmpStr(a.sampleId, b.sampleId));
  return out;
}

export function auditMixsAdnaCohort(input: AuditMixsAdnaCohortInput): AuditMixsAdnaCohortResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('auditMixsAdnaCohort requires an object.');
  const sorted = validateAndSortRecords(input.records);
  const reports: SampleMixsReport[] = []; const allViols: MixsViolation[] = [];
  let coreSum = 0; let fullSum = 0; let anyMissingCore = false;
  for (const rec of sorted) {
    const rep = auditSingleRecord(rec);
    reports.push(rep); coreSum += rep.coreCompletenessScore; fullSum += rep.fullFairScore;
    if (rep.missingCoreCount > 0) anyMissingCore = true;
    for (const v of rep.violations) allViols.push(v);
  }
  return Object.freeze({
    conformant: allViols.length === 0 && !anyMissingCore,
    sampleCount: sorted.length,
    coreCompletenessScore: z0(coreSum / sorted.length),
    fullFairScore: z0(fullSum / sorted.length),
    sampleReports: Object.freeze(reports),
    violations: Object.freeze(allViols),
    guard: MIXS_ISA_GUARD,
  });
}

function buildCharacteristics(rec: MixsAdnaSampleRecord): readonly IsaCharacteristic[] {
  const c = rec.core; const s = rec.supplementary;
  const out: IsaCharacteristic[] = [];
  const pushCore = (cat: string, val: string | number | null | undefined): void => {
    if (!isAbsent(val)) out.push(Object.freeze({ category: cat, value: typeof val === 'number' ? z0(val) : (val as string), sourceTier: 'core' }));
  };
  const pushSupp = (cat: string, val: string | number | null | undefined): void => {
    out.push(Object.freeze({ category: cat, value: isAbsent(val) ? MIXS_ISA_CONSTANTS.notPresentToken : (typeof val === 'number' ? z0(val) : (val as string)), sourceTier: 'supplementary' }));
  };
  pushCore('lat_lon.lat', c.lat); pushCore('lat_lon.lon', c.lon);
  pushCore('geo_loc_name.country', c.country); pushCore('geo_loc_name.site', c.site);
  pushCore('collection_date.mean_ce', c.dateMeanCe);
  pushCore('cal_14c_min_ce', c.cal14cMinCe); pushCore('cal_14c_max_ce', c.cal14cMaxCe);
  pushCore('snp_count_1240k', c.snpCount1240k); pushCore('publication_doi', c.doi);
  pushCore('data_license_spdx', c.spdx); pushCore('source_archive', c.sourceArchive); pushCore('insdc_accession', c.enaAccession);
  pushSupp('samp_mat_process', s?.samp_mat_process);
  pushSupp('env_broad_scale', s?.env_broad_scale); pushSupp('env_local_scale', s?.env_local_scale); pushSupp('env_medium', s?.env_medium);
  pushSupp('skeletal_element', s?.skeletal_element); pushSupp('endogenous_dna_pct', s?.endogenous_dna_pct);
  pushSupp('pmd_5p_ct', s?.pmd_5p_ct); pushSupp('contamination_mle', s?.contamination_mle);
  return Object.freeze(out);
}

export function exportIsaJsonV1(input: ExportIsaJsonV1Input): IsaJsonV1Bundle {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('exportIsaJsonV1 requires an object.');
  if (!isSafeText(input.investigationId, 128) || !isSafeText(input.investigationTitle)) throw new RangeError('investigationId and investigationTitle must be safe text.');
  if (!isSafeText(input.studyId, 128) || !isSafeText(input.studyTitle)) throw new RangeError('studyId and studyTitle must be safe text.');
  if (!isValidIsoDate(input.submissionDate)) throw new RangeError('submissionDate must be a valid ISO YYYY-MM-DD date.');
  const sorted = validateAndSortRecords(input.records);
  const audit = auditMixsAdnaCohort({ records: sorted });
  if (audit.violations.length > 0) throw new RangeError(`Cannot export non-conformant records (${audit.violations[0].fieldId}: ${audit.violations[0].code}).`);

  const sources = Object.freeze(sorted.map(r => Object.freeze({ name: `src_${r.sampleId}` })));
  const samples = Object.freeze(sorted.map(r => Object.freeze({ name: r.sampleId, characteristics: buildCharacteristics(r) })));
  const coreBundle = {
    schemaVersion: 'ISA-JSON-1.0-minISA' as const,
    identifier: input.investigationId, title: input.investigationTitle, submissionDate: input.submissionDate,
    ontologySourceReferences: Object.freeze([
      Object.freeze({ name: 'ENVO', version: '2026', description: 'Environment Ontology' }),
      Object.freeze({ name: 'MIxS', version: '6.0', description: 'GSC Minimum Information about any (x) Sequence' }),
    ]),
    studies: Object.freeze([Object.freeze({
      identifier: input.studyId, title: input.studyTitle,
      materials: Object.freeze({ sources, samples }),
      assays: Object.freeze([Object.freeze({
        filename: `a_${input.studyId}.txt`, measurementType: 'ancient DNA population genetics',
        technologyType: 'nucleotide sequencing', dataFiles: Object.freeze(sorted.map(r => `${r.sampleId}.ohge`)),
      })]),
    })]),
    coreCompletenessScore: audit.coreCompletenessScore, fullFairScore: audit.fullFairScore,
  };
  const bundleSha256 = bytesToHex(sha256BytesSync(encodeUtf8(JSON.stringify(coreBundle))));
  return Object.freeze({ ...coreBundle, bundleSha256, guard: MIXS_ISA_GUARD });
}

export function validateIsaJsonV1(bundle: unknown): ValidateIsaJsonV1Result {
  const errors: string[] = [];
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return Object.freeze({ valid: false, verifiedSha256: false, sampleCount: 0, errors: Object.freeze(['Bundle must be an object.']), guard: MIXS_ISA_GUARD });
  }
  const b = bundle as Record<string, unknown>;
  if (b.schemaVersion !== 'ISA-JSON-1.0-minISA') errors.push('Invalid schemaVersion.');
  if (!isSafeText(b.identifier, 128)) errors.push('Invalid identifier.');
  if (!isSafeText(b.title)) errors.push('Invalid title.');
  if (!isValidIsoDate(b.submissionDate)) errors.push('Invalid submissionDate.');
  if (!Array.isArray(b.ontologySourceReferences) || !['ENVO', 'MIxS'].every(n => (b.ontologySourceReferences as { name?: unknown }[]).some(o => o && o.name === n))) {
    errors.push('ontologySourceReferences must declare ENVO and MIxS.');
  }
  let sampleCount = 0; const allReconstructed: MixsAdnaSampleRecord[] = [];
  if (!Array.isArray(b.studies) || b.studies.length === 0 || b.studies.length > 16) errors.push('studies must contain 1..16 entries.');
  else {
    const keyMap: Record<string, string> = {
      'lat_lon.lat': 'lat', 'lat_lon.lon': 'lon', 'geo_loc_name.country': 'country', 'geo_loc_name.site': 'site',
      'collection_date.mean_ce': 'dateMeanCe', cal_14c_min_ce: 'cal14cMinCe', cal_14c_max_ce: 'cal14cMaxCe',
      snp_count_1240k: 'snpCount1240k', publication_doi: 'doi', data_license_spdx: 'spdx',
      source_archive: 'sourceArchive', insdc_accession: 'enaAccession',
    };
    for (let si = 0; si < b.studies.length; si++) {
      const st = b.studies[si] as Record<string, unknown>;
      const mats = st?.materials as Record<string, unknown> | undefined;
      if (!st || !isSafeText(st.identifier, 128) || !isSafeText(st.title) || !mats || !Array.isArray(mats.samples) || mats.samples.length === 0 || !Array.isArray(mats.sources) || mats.sources.length !== mats.samples.length || !Array.isArray(st.assays) || st.assays.length === 0) {
        errors.push(`studies[${si}] missing valid identifier, title, sources, samples, or assays.`); continue;
      }
      if (sampleCount + mats.samples.length > MIXS_ISA_CONSTANTS.maxRecords) { errors.push('Total samples exceed maxRecords.'); break; }
      for (const sm of mats.samples as Record<string, unknown>[]) {
        if (!sm || !isSafeText(sm.name, 128) || !Array.isArray(sm.characteristics) || sm.characteristics.length > 32) { errors.push('Malformed sample node.'); continue; }
        const core: Record<string, unknown> = Object.create(null); const supp: Record<string, unknown> = Object.create(null);
        const seenCats = new Set<string>();
        for (const ch of sm.characteristics as IsaCharacteristic[]) {
          if (!ch || typeof ch.category !== 'string' || seenCats.has(ch.category)) { errors.push('Invalid or duplicate characteristic.'); continue; }
          seenCats.add(ch.category);
          if (ch.sourceTier === 'core' && Object.hasOwn(keyMap, ch.category)) core[keyMap[ch.category]] = ch.value;
          else if (ch.sourceTier === 'supplementary' && VALID_SUPP_KEYS.has(ch.category)) {
            if (ch.value !== MIXS_ISA_CONSTANTS.notPresentToken) supp[ch.category] = ch.value;
          } else errors.push(`Unknown characteristic ${ch.category}.`);
        }
        allReconstructed.push({ sampleId: sm.name, core: core as OhgeCoreSampleFields, supplementary: supp as AdnaSupplementaryFields });
        sampleCount++;
      }
    }
    if (allReconstructed.length > 0) {
      try {
        const reAudit = auditMixsAdnaCohort({ records: allReconstructed });
        for (const v of reAudit.violations) errors.push(`${v.sampleId}.${v.fieldId}: ${v.code}`);
        if (b.coreCompletenessScore !== reAudit.coreCompletenessScore) errors.push('coreCompletenessScore mismatch.');
        if (b.fullFairScore !== reAudit.fullFairScore) errors.push('fullFairScore mismatch.');
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }
  const coreForHash = {
    schemaVersion: b.schemaVersion, identifier: b.identifier, title: b.title, submissionDate: b.submissionDate,
    ontologySourceReferences: b.ontologySourceReferences, studies: b.studies,
    coreCompletenessScore: b.coreCompletenessScore, fullFairScore: b.fullFairScore,
  };
  let verifiedSha256 = false;
  if (typeof b.bundleSha256 === 'string' && /^[0-9a-f]{64}$/.test(b.bundleSha256)) {
    try { verifiedSha256 = bytesToHex(sha256BytesSync(encodeUtf8(JSON.stringify(coreForHash)))) === b.bundleSha256; }
    catch { verifiedSha256 = false; }
  }
  if (!verifiedSha256) errors.push('bundleSha256 mismatch or missing.');
  return Object.freeze({
    valid: errors.length === 0 && verifiedSha256, verifiedSha256, sampleCount,
    errors: Object.freeze(errors), guard: MIXS_ISA_GUARD,
  });
}
