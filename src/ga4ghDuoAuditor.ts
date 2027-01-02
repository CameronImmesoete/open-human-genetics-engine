/**
 * Pure zero-dependency ES2022 GA4GH DUO v2.0 Machine-Readable Consent & Transitive
 * Cohort-Pooling Policy Engine (`./ga4gh-duo-auditor`): full subsumption semilattice
 * meet (`NRES > GRU > HMB > DS(MONDO)`, orthogonal `GSO`, `NPUNP`/`PUB`/`MOR`/`GS`/`RTN`),
 * W3C JSON-LD 1.1 / ODRL receipts, read-only `EMBARGOED_DOI_SET` check, and pre-screen notice.
 */
import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';
import { EMBARGOED_DOI_SET } from './ohgeDecode.js';
import type { CitationRecord } from './types.js';

export type DuoPrimaryPermission = 'DUO:0000004' | 'DUO:0000042' | 'DUO:0000006' | 'DUO:0000007' | 'DUO:0000016';
export type DuoModifierCurie = 'DUO:0000018' | 'DUO:0000019' | 'DUO:0000024' | 'DUO:0000022' | 'DUO:0000029' | 'DUO:0000016';
export type DuoBasePermission = 'DUO:0000004' | 'DUO:0000042' | 'DUO:0000006' | 'DUO:0000007' | 'BOTTOM';
export type IntendedResearchPurpose = 'general_research' | 'biomedical' | 'disease_specific' | 'genetic_study' | 'commercial_product';

export interface DuoPolicyInput {
  readonly permission: string; readonly diseaseScope?: string;
  readonly modifiers?: readonly string[]; readonly moratoriumUntil?: string; readonly geographicRegions?: readonly string[];
}
export interface DuoCohortPolicy extends DuoPolicyInput { readonly studyId: string; readonly primaryDois?: readonly string[]; }
export interface NormalizedDuoPolicy {
  readonly basePermission: DuoBasePermission; readonly geneticsOnly: boolean; readonly diseaseScope: string | null;
  readonly nonProfitOnly: boolean; readonly publicationRequired: boolean; readonly returnToResourceRequired: boolean;
  readonly moratoriumUntil: string | null; readonly geographicRegions: readonly string[] | null;
  readonly geographicConflict: boolean; readonly activeCuries: readonly string[];
}
export interface IntendedUseSpec {
  readonly purpose: IntendedResearchPurpose; readonly commercialRedistribution?: boolean;
  readonly geneticStudy?: boolean; readonly diseaseScope?: string;
  readonly evaluationDateIso: string; readonly executionRegion?: string;
}
export interface AuditCohortPoolingInput { readonly cohorts: readonly DuoCohortPolicy[]; readonly intendedUse: IntendedUseSpec; }
export interface OdrlCompatibilityReceipt {
  readonly '@context': readonly [string, Readonly<{ duo: string; mondo: string }>];
  readonly '@type': 'odrl:Policy'; readonly 'odrl:uid': string;
  readonly 'odrl:permission': readonly string[]; readonly 'odrl:prohibition': readonly string[];
  readonly 'odrl:duty': readonly string[]; readonly receiptSha256: string;
}
export interface CohortPoolingAuditResult {
  readonly allowed: boolean; readonly reason: string; readonly offendingStudyIds: readonly string[];
  readonly pooledPolicy: NormalizedDuoPolicy | null; readonly odrlReceipt: OdrlCompatibilityReceipt;
  readonly pre_screen_only: true; readonly legal_disclaimer: typeof GA4GH_DUO_LEGAL_DISCLAIMER;
  readonly guard: typeof GA4GH_DUO_GUARD;
}

export const GA4GH_DUO_LEGAL_DISCLAIMER =
  'Automated DUO policy pre-screen; does not constitute legal advice or replace institutional DAC/IRB authorization.' as const;
export const GA4GH_DUO_GUARD = Object.freeze({
  moduleId: 'studio-45-ga4gh-duo-policy-auditor', policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true,
  pre_screen_only: true, legal_disclaimer: GA4GH_DUO_LEGAL_DISCLAIMER,
});
export const GA4GH_DUO_CONSTANTS = Object.freeze({
  duoVersion: '2.0', maxCohorts: 256, maxModifiersPerCohort: 16, maxRegionsPerCohort: 64,
  maxPrimaryDoisPerCohort: 64, maxStudyIdLength: 128,
  primaryPermissions: Object.freeze({
    'DUO:0000004': 'NRES', 'DUO:0000042': 'GRU', 'DUO:0000006': 'HMB',
    'DUO:0000007': 'DS', 'DUO:0000016': 'GSO',
  }),
  modifiers: Object.freeze({
    'DUO:0000018': 'NPUNP', 'DUO:0000019': 'PUB', 'DUO:0000024': 'MOR',
    'DUO:0000022': 'GS', 'DUO:0000029': 'RTN', 'DUO:0000016': 'GSO',
  }),
});

export const GA4GH_DUO_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  pandit2024: Object.freeze({
    id: 'pandit2024', authors: 'Pandit HJ, Esteves B', year: 2024,
    title: 'Enhancing Data Use Ontology (DUO) for health-data sharing by extending it with ODRL and DPV',
    journal: 'Semantic Web', doi: '10.3233/sw-243583', url: 'https://doi.org/10.3233/sw-243583',
  }),
  lawson2023: Object.freeze({
    id: 'lawson2023', authors: 'Lawson J, Ghanaim EM, Baek J, et al.', year: 2023,
    title: "Aligning NIH's existing data use restrictions to the GA4GH DUO standard",
    journal: 'Cell Genomics', doi: '10.1016/j.xgen.2023.100381', url: 'https://doi.org/10.1016/j.xgen.2023.100381',
  }),
  lawson2021: Object.freeze({
    id: 'lawson2021', authors: 'Lawson J, Cabili MN, Kerry G, et al.', year: 2021,
    title: 'The Data Use Ontology to streamline responsible access to human biomedical datasets',
    journal: 'Cell Genomics', doi: '10.1016/j.xgen.2021.100028', url: 'https://doi.org/10.1016/j.xgen.2021.100028',
  }),
  cabili2021: Object.freeze({
    id: 'cabili2021', authors: 'Cabili MN, Lawson J, Saltzman A, et al.', year: 2021,
    title: 'Empirical validation of an automated approach to data use oversight',
    journal: 'Cell Genomics', doi: '10.1016/j.xgen.2021.100031', url: 'https://doi.org/10.1016/j.xgen.2021.100031',
  }),
});

const MONDO_RE = /^MONDO:\d{7}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REGION_RE = /^[A-Z]{2,3}(?:-[A-Z0-9]{2,4})?$/;
const CTRL_RE = /[\u0000-\u001f\u007f]/;
const VALID_PRIMARY: ReadonlySet<string> = new Set(Object.keys(GA4GH_DUO_CONSTANTS.primaryPermissions));
const VALID_MODIFIERS: ReadonlySet<string> = new Set(Object.keys(GA4GH_DUO_CONSTANTS.modifiers));
const VALID_PURPOSES: ReadonlySet<string> = new Set(['general_research', 'biomedical', 'disease_specific', 'genetic_study', 'commercial_product']);
const BASE_RANK: Readonly<Record<DuoBasePermission, number>> = Object.freeze({
  'DUO:0000004': 4, 'DUO:0000042': 3, 'DUO:0000006': 2, 'DUO:0000007': 1, 'BOTTOM': 0,
});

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

function buildActiveCuries(p: Omit<NormalizedDuoPolicy, 'activeCuries'>): readonly string[] {
  const curies: string[] = [];
  if (p.basePermission !== 'BOTTOM') curies.push(p.basePermission);
  if (p.geneticsOnly) curies.push('DUO:0000016');
  if (p.nonProfitOnly) curies.push('DUO:0000018');
  if (p.publicationRequired) curies.push('DUO:0000019');
  if (p.returnToResourceRequired) curies.push('DUO:0000029');
  if (p.moratoriumUntil !== null) curies.push('DUO:0000024');
  if (p.geographicRegions !== null || p.geographicConflict) curies.push('DUO:0000022');
  return Object.freeze(curies);
}

function freezePolicy(raw: Omit<NormalizedDuoPolicy, 'activeCuries'>): NormalizedDuoPolicy {
  const regs = raw.geographicRegions ? Object.freeze([...new Set(raw.geographicRegions)].sort()) : null;
  const base = { ...raw, geographicRegions: regs };
  return Object.freeze({ ...base, activeCuries: buildActiveCuries(base) });
}

function assertNormalizedPolicy(p: unknown, label: string): asserts p is NormalizedDuoPolicy {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new RangeError(`${label} must be a NormalizedDuoPolicy object.`);
  const q = p as Record<string, unknown>;
  if (typeof q.basePermission !== 'string' || !Object.hasOwn(BASE_RANK, q.basePermission)) throw new RangeError(`${label}.basePermission is invalid.`);
  for (const k of ['geneticsOnly', 'nonProfitOnly', 'publicationRequired', 'returnToResourceRequired', 'geographicConflict']) {
    if (typeof q[k] !== 'boolean') throw new RangeError(`${label}.${k} must be a boolean.`);
  }
  if (q.basePermission === 'DUO:0000007') {
    if (typeof q.diseaseScope !== 'string' || !MONDO_RE.test(q.diseaseScope)) throw new RangeError(`${label}.diseaseScope must match MONDO:NNNNNNN.`);
  } else if (q.diseaseScope !== null) throw new RangeError(`${label}.diseaseScope must be null unless basePermission is DUO:0000007.`);
  if (q.moratoriumUntil !== null && !isValidIsoDate(q.moratoriumUntil)) throw new RangeError(`${label}.moratoriumUntil must be null or valid ISO date.`);
  if (q.geographicConflict === true && q.geographicRegions !== null) throw new RangeError(`${label}.geographicRegions must be null on geographicConflict.`);
  if (q.geographicRegions !== null) {
    if (!Array.isArray(q.geographicRegions) || q.geographicRegions.length === 0 || q.geographicRegions.length > GA4GH_DUO_CONSTANTS.maxRegionsPerCohort) {
      throw new RangeError(`${label}.geographicRegions must be null or non-empty bounded array.`);
    }
    for (const r of q.geographicRegions) if (typeof r !== 'string' || !REGION_RE.test(r)) throw new RangeError(`${label} invalid region "${String(r)}".`);
  }
}

export function normalizeDuoPolicy(input: DuoPolicyInput): NormalizedDuoPolicy {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('normalizeDuoPolicy requires an input object.');
  if (typeof input.permission !== 'string' || !VALID_PRIMARY.has(input.permission)) {
    throw new RangeError(`Unrecognized DUO primary permission "${String(input.permission)}".`);
  }
  const basePermission: DuoBasePermission = input.permission === 'DUO:0000016' ? 'DUO:0000042' : (input.permission as DuoBasePermission);
  let geneticsOnly = input.permission === 'DUO:0000016';
  let diseaseScope: string | null = null;
  if (basePermission === 'DUO:0000007') {
    if (typeof input.diseaseScope !== 'string' || !MONDO_RE.test(input.diseaseScope)) throw new RangeError('DUO:0000007 (DS) requires a valid MONDO:NNNNNNN diseaseScope.');
    diseaseScope = input.diseaseScope;
  } else if (input.diseaseScope !== undefined) throw new RangeError('diseaseScope is only permitted with DUO:0000007 (DS).');
  let nonProfitOnly = false; let publicationRequired = false; let returnToResourceRequired = false;
  let hasMor = false; let hasGs = false;
  if (input.modifiers !== undefined) {
    if (!Array.isArray(input.modifiers) || input.modifiers.length > GA4GH_DUO_CONSTANTS.maxModifiersPerCohort) throw new RangeError('modifiers must be an array within bounds.');
    for (const m of input.modifiers) {
      if (typeof m !== 'string' || !VALID_MODIFIERS.has(m)) throw new RangeError(`Unrecognized DUO modifier "${String(m)}".`);
      if (m === 'DUO:0000018') nonProfitOnly = true;
      else if (m === 'DUO:0000019') publicationRequired = true;
      else if (m === 'DUO:0000029') returnToResourceRequired = true;
      else if (m === 'DUO:0000016') geneticsOnly = true;
      else if (m === 'DUO:0000024') hasMor = true;
      else if (m === 'DUO:0000022') hasGs = true;
    }
  }
  let moratoriumUntil: string | null = null;
  if (hasMor) {
    if (!isValidIsoDate(input.moratoriumUntil)) throw new RangeError('DUO:0000024 (MOR) requires a valid ISO YYYY-MM-DD moratoriumUntil date.');
    moratoriumUntil = input.moratoriumUntil;
  } else if (input.moratoriumUntil !== undefined) throw new RangeError('moratoriumUntil requires modifier DUO:0000024 (MOR).');
  let geographicRegions: string[] | null = null;
  if (hasGs) {
    if (!Array.isArray(input.geographicRegions) || input.geographicRegions.length === 0 || input.geographicRegions.length > GA4GH_DUO_CONSTANTS.maxRegionsPerCohort) {
      throw new RangeError('DUO:0000022 (GS) requires a non-empty geographicRegions array.');
    }
    const set = new Set<string>();
    for (const r of input.geographicRegions) {
      if (typeof r !== 'string' || !REGION_RE.test(r)) throw new RangeError(`Invalid geographic region code "${String(r)}".`);
      set.add(r);
    }
    geographicRegions = [...set].sort();
  } else if (input.geographicRegions !== undefined) throw new RangeError('geographicRegions requires modifier DUO:0000022 (GS).');
  return freezePolicy({ basePermission, geneticsOnly, diseaseScope, nonProfitOnly, publicationRequired, returnToResourceRequired, moratoriumUntil, geographicRegions, geographicConflict: false });
}

export function meetDuoPolicies(a: NormalizedDuoPolicy, b: NormalizedDuoPolicy): NormalizedDuoPolicy {
  assertNormalizedPolicy(a, 'a');
  assertNormalizedPolicy(b, 'b');
  let basePermission: DuoBasePermission; let diseaseScope: string | null = null;
  if (a.basePermission === 'BOTTOM' || b.basePermission === 'BOTTOM') {
    basePermission = 'BOTTOM';
  } else if (a.basePermission === 'DUO:0000007' && b.basePermission === 'DUO:0000007') {
    if (a.diseaseScope !== null && a.diseaseScope === b.diseaseScope) { basePermission = 'DUO:0000007'; diseaseScope = a.diseaseScope; }
    else { basePermission = 'BOTTOM'; diseaseScope = null; }
  } else if (BASE_RANK[a.basePermission] <= BASE_RANK[b.basePermission]) {
    basePermission = a.basePermission; diseaseScope = a.diseaseScope;
  } else {
    basePermission = b.basePermission; diseaseScope = b.diseaseScope;
  }
  const moratoriumUntil = a.moratoriumUntil === null ? b.moratoriumUntil
    : b.moratoriumUntil === null ? a.moratoriumUntil
      : (a.moratoriumUntil >= b.moratoriumUntil ? a.moratoriumUntil : b.moratoriumUntil);
  let geographicRegions: string[] | null = null;
  let geographicConflict = a.geographicConflict || b.geographicConflict;
  if (!geographicConflict) {
    if (a.geographicRegions === null) geographicRegions = b.geographicRegions ? [...b.geographicRegions] : null;
    else if (b.geographicRegions === null) geographicRegions = [...a.geographicRegions];
    else {
      const bSet = new Set(b.geographicRegions);
      const inter = [...new Set(a.geographicRegions)].filter(r => bSet.has(r));
      if (inter.length === 0) { geographicConflict = true; geographicRegions = null; }
      else geographicRegions = inter;
    }
  }
  return freezePolicy({
    basePermission, geneticsOnly: a.geneticsOnly || b.geneticsOnly, diseaseScope,
    nonProfitOnly: a.nonProfitOnly || b.nonProfitOnly,
    publicationRequired: a.publicationRequired || b.publicationRequired,
    returnToResourceRequired: a.returnToResourceRequired || b.returnToResourceRequired,
    moratoriumUntil, geographicRegions, geographicConflict,
  });
}

function buildOdrlReceipt(allowed: boolean, reason: string, pooled: NormalizedDuoPolicy | null, studyIds: readonly string[]): OdrlCompatibilityReceipt {
  const perm: string[] = allowed && pooled
    ? pooled.activeCuries.filter(c => VALID_PRIMARY.has(c)).map(c => (c === 'DUO:0000007' && pooled.diseaseScope ? `${c} (${pooled.diseaseScope})` : c))
    : [];
  const prohib: string[] = []; const duty: string[] = [];
  if (pooled?.nonProfitOnly) prohib.push('odrl:commercialize (duo:0000018)');
  if (pooled?.moratoriumUntil) prohib.push(`odrl:distribute before ${pooled.moratoriumUntil} (duo:0000024)`);
  if (pooled?.geographicRegions) duty.push(`odrl:spatial in [${pooled.geographicRegions.join(',')}] (duo:0000022)`);
  if (pooled?.publicationRequired) duty.push('duo:0000019 (PUB)');
  if (pooled?.returnToResourceRequired) duty.push('duo:0000029 (RTN)');
  if (!allowed) prohib.push(`pool:denied (${reason})`);
  const core = {
    '@context': Object.freeze(['https://www.w3.org/ns/odrl.jsonld', Object.freeze({ duo: 'http://purl.obolibrary.org/obo/DUO_', mondo: 'http://purl.obolibrary.org/obo/MONDO_' })] as const),
    '@type': 'odrl:Policy' as const,
    'odrl:uid': `urn:ohge:duo-pool:${[...studyIds].sort().map(encodeURIComponent).join('+')}`,
    'odrl:permission': Object.freeze(perm), 'odrl:prohibition': Object.freeze(prohib), 'odrl:duty': Object.freeze(duty),
  };
  return Object.freeze({ ...core, receiptSha256: bytesToHex(sha256BytesSync(encodeUtf8(JSON.stringify(core)))) });
}

export function auditCohortPooling(input: AuditCohortPoolingInput): CohortPoolingAuditResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('auditCohortPooling requires an input object.');
  const { cohorts, intendedUse } = input;
  if (!Array.isArray(cohorts) || cohorts.length === 0 || cohorts.length > GA4GH_DUO_CONSTANTS.maxCohorts) {
    throw new RangeError(`cohorts must contain 1..${GA4GH_DUO_CONSTANTS.maxCohorts} entries.`);
  }
  if (!intendedUse || typeof intendedUse !== 'object' || Array.isArray(intendedUse)) throw new RangeError('intendedUse must be an object.');
  if (typeof intendedUse.purpose !== 'string' || !VALID_PURPOSES.has(intendedUse.purpose)) throw new RangeError(`Invalid intendedUse.purpose "${String(intendedUse.purpose)}".`);
  if (!isValidIsoDate(intendedUse.evaluationDateIso)) throw new RangeError('intendedUse.evaluationDateIso must be a valid ISO YYYY-MM-DD date.');
  if (intendedUse.commercialRedistribution !== undefined && typeof intendedUse.commercialRedistribution !== 'boolean') throw new RangeError('intendedUse.commercialRedistribution must be a boolean.');
  if (intendedUse.geneticStudy !== undefined && typeof intendedUse.geneticStudy !== 'boolean') throw new RangeError('intendedUse.geneticStudy must be a boolean.');
  if (intendedUse.purpose === 'genetic_study' && intendedUse.geneticStudy === false) throw new RangeError('intendedUse.geneticStudy cannot be false when purpose is genetic_study.');
  if (intendedUse.diseaseScope !== undefined && (typeof intendedUse.diseaseScope !== 'string' || !MONDO_RE.test(intendedUse.diseaseScope))) throw new RangeError('intendedUse.diseaseScope must match MONDO:NNNNNNN.');
  if (intendedUse.executionRegion !== undefined && (typeof intendedUse.executionRegion !== 'string' || !REGION_RE.test(intendedUse.executionRegion))) throw new RangeError('intendedUse.executionRegion must be a valid ISO-3166 region code.');

  const studyIds: string[] = []; const seenStudies = new Set<string>();
  for (let i = 0; i < cohorts.length; i++) {
    const c = cohorts[i];
    if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.studyId !== 'string' || c.studyId.length === 0 || c.studyId.length > GA4GH_DUO_CONSTANTS.maxStudyIdLength || c.studyId !== c.studyId.trim() || CTRL_RE.test(c.studyId) || seenStudies.has(c.studyId)) {
      throw new RangeError(`cohorts[${i}].studyId must be a unique trimmed safe string (1..${GA4GH_DUO_CONSTANTS.maxStudyIdLength} chars).`);
    }
    if (c.modifiers !== undefined && (!Array.isArray(c.modifiers) || c.modifiers.length > GA4GH_DUO_CONSTANTS.maxModifiersPerCohort)) {
      throw new RangeError(`cohorts[${i}].modifiers must be an array of at most ${GA4GH_DUO_CONSTANTS.maxModifiersPerCohort} entries.`);
    }
    if (c.primaryDois !== undefined) {
      if (!Array.isArray(c.primaryDois) || c.primaryDois.length > GA4GH_DUO_CONSTANTS.maxPrimaryDoisPerCohort) {
        throw new RangeError(`cohorts[${i}].primaryDois must be an array of at most ${GA4GH_DUO_CONSTANTS.maxPrimaryDoisPerCohort} entries.`);
      }
      for (const d of c.primaryDois) if (typeof d !== 'string' || d.trim().length === 0) throw new RangeError(`cohorts[${i}].primaryDois entries must be non-empty strings.`);
    }
    seenStudies.add(c.studyId); studyIds.push(c.studyId);
  }
  const fail = (reason: string, offending: readonly string[], pooled: NormalizedDuoPolicy | null): CohortPoolingAuditResult =>
    Object.freeze({
      allowed: false, reason, offendingStudyIds: Object.freeze([...new Set(offending)].sort()),
      pooledPolicy: pooled, odrlReceipt: buildOdrlReceipt(false, reason, pooled, studyIds),
      pre_screen_only: true, legal_disclaimer: GA4GH_DUO_LEGAL_DISCLAIMER, guard: GA4GH_DUO_GUARD,
    });

  const unknownCurieStudies: string[] = []; const badDsStudies: string[] = []; const embargoedStudies: string[] = [];
  for (const c of cohorts) {
    if (c.primaryDois) {
      for (const doi of c.primaryDois) if (EMBARGOED_DOI_SET.has(doi.trim().toLowerCase())) embargoedStudies.push(c.studyId);
    }
    if (typeof c.permission !== 'string' || !VALID_PRIMARY.has(c.permission)) { unknownCurieStudies.push(c.studyId); continue; }
    if (c.modifiers && c.modifiers.some((m: unknown) => typeof m !== 'string' || !VALID_MODIFIERS.has(m))) { unknownCurieStudies.push(c.studyId); continue; }
    if (c.permission === 'DUO:0000007' && (typeof c.diseaseScope !== 'string' || !MONDO_RE.test(c.diseaseScope))) badDsStudies.push(c.studyId);
  }
  if (unknownCurieStudies.length > 0) return fail('unrecognized_duo_curie', unknownCurieStudies, null);
  if (badDsStudies.length > 0) return fail('missing_or_invalid_disease_scope', badDsStudies, null);
  if (embargoedStudies.length > 0) return fail('embargoed_doi_blocked', embargoedStudies, null);

  const normalized = cohorts.map(c => ({ studyId: c.studyId, policy: normalizeDuoPolicy(c) }));
  let pooled = normalized[0].policy;
  for (let i = 1; i < normalized.length; i++) pooled = meetDuoPolicies(pooled, normalized[i].policy);
  if (pooled.basePermission === 'BOTTOM' || (pooled.basePermission === 'DUO:0000007' && intendedUse.diseaseScope !== pooled.diseaseScope)) {
    return fail('unmatched_disease_scope', normalized.filter(x => x.policy.basePermission === 'DUO:0000007').map(x => x.studyId), pooled);
  }
  const wantsCommercial = intendedUse.commercialRedistribution === true || intendedUse.purpose === 'commercial_product';
  if (pooled.nonProfitOnly && wantsCommercial) {
    return fail('non_profit_restriction_blocks_commercial', normalized.filter(x => x.policy.nonProfitOnly).map(x => x.studyId), pooled);
  }
  if (pooled.basePermission !== 'DUO:0000004' && intendedUse.purpose === 'commercial_product') {
    return fail('research_only_blocks_commercial_product', normalized.filter(x => x.policy.basePermission !== 'DUO:0000004').map(x => x.studyId), pooled);
  }
  if ((pooled.basePermission === 'DUO:0000006' || pooled.basePermission === 'DUO:0000007') && (intendedUse.purpose === 'general_research' || intendedUse.purpose === 'genetic_study')) {
    return fail('purpose_narrower_than_intended_use', normalized.filter(x => x.policy.basePermission === 'DUO:0000006' || x.policy.basePermission === 'DUO:0000007').map(x => x.studyId), pooled);
  }
  const wantsGenetic = intendedUse.geneticStudy === true || intendedUse.purpose === 'genetic_study';
  if (pooled.geneticsOnly && !wantsGenetic) {
    return fail('genetics_only_restriction', normalized.filter(x => x.policy.geneticsOnly).map(x => x.studyId), pooled);
  }
  if (pooled.moratoriumUntil !== null && intendedUse.evaluationDateIso <= pooled.moratoriumUntil) {
    return fail('active_moratorium', normalized.filter(x => x.policy.moratoriumUntil !== null && intendedUse.evaluationDateIso <= x.policy.moratoriumUntil).map(x => x.studyId), pooled);
  }
  if (pooled.geographicConflict || (pooled.geographicRegions !== null && (!intendedUse.executionRegion || !pooled.geographicRegions.includes(intendedUse.executionRegion)))) {
    const reg = intendedUse.executionRegion;
    const gsOffenders = (!pooled.geographicConflict && reg)
      ? normalized.filter(x => x.policy.geographicRegions !== null && !x.policy.geographicRegions.includes(reg)).map(x => x.studyId)
      : normalized.filter(x => x.policy.geographicRegions !== null).map(x => x.studyId);
    return fail('geographic_restriction_conflict', gsOffenders, pooled);
  }
  return Object.freeze({
    allowed: true, reason: 'compatible', offendingStudyIds: Object.freeze([]), pooledPolicy: pooled,
    odrlReceipt: buildOdrlReceipt(true, 'compatible', pooled, studyIds),
    pre_screen_only: true, legal_disclaimer: GA4GH_DUO_LEGAL_DISCLAIMER, guard: GA4GH_DUO_GUARD,
  });
}
