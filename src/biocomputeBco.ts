/**
 * Pure zero-dependency ES2022 IEEE 2791-2020 BioCompute Object (BCO v1.4.2) Compiler
 * & Offline Schema/Semantic Validator (`./biocompute-bco`).
 *
 * Composed directly over `src/provenance.ts` (zero duplicate path/email/secret/genome
 * redaction or JCS plumbing) and `src/ohgeCrypto.ts` via `sha256Utf8Hex` + `canonicalizeJson`,
 * emitting IEEE 2791-2020 domains (`provenance_domain`, `usability_domain`,
 * `description_domain`, `execution_domain`, `parametric_domain`, `io_domain`, `error_domain`),
 * RFC 8785 JCS SHA-256 `etag`, and fail-closed `assertNoClinicalOverclaim`.
 */
import {
  buildProvenanceEnvelope,
  canonicalizeJson,
  normalizeProvenanceTimestamp,
  sanitizeProvenanceParameters,
  sha256Utf8Hex,
  verifyProvenanceEnvelope,
  type BuildProvenanceEnvelopeOptions,
  type OhgeProvenanceEnvelope,
} from './provenance.js';
import type { CitationRecord } from './types.js';

export type BcoContributionRole =
  | 'authoredBy' | 'contributedBy' | 'createdAt' | 'createdBy' | 'createdWith' | 'curatedBy'
  | 'derivedFrom' | 'importedBy' | 'importedFrom' | 'providedBy' | 'retrievedBy' | 'retrievedFrom' | 'sourceAccessedBy';
export interface BcoContributor {
  readonly name: string; readonly contribution: readonly BcoContributionRole[]; readonly affiliation?: string; readonly orcid?: string;
}
export interface BcoPipelineStepInput { readonly name: string; readonly description: string; readonly version?: string; }
export interface CompileBioComputeBcoInput {
  readonly envelope?: OhgeProvenanceEnvelope; readonly provenanceOptions?: BuildProvenanceEnvelopeOptions;
  readonly objectId?: string; readonly name: string; readonly version?: string;
  readonly usabilityStatements: readonly string[]; readonly contributors: readonly BcoContributor[];
  readonly keywords?: readonly string[]; readonly pipelineSteps?: readonly BcoPipelineStepInput[];
  readonly empiricalError: Readonly<Record<string, number | string>>;
  readonly algorithmicError: Readonly<Record<string, number | string>>;
}
export interface BcoUriRef { readonly uri: string; readonly filename?: string; }
export interface BioComputeObjectV142 {
  readonly object_id: string; readonly spec_version: typeof IEEE_2791_SPEC_VERSION;
  readonly bco_schema_version: '1.4.2'; readonly ieee_standard: 'IEEE 2791-2020'; readonly etag: string;
  readonly provenance_domain: Readonly<{
    name: string; version: string; created: string; modified: string;
    contributors: readonly BcoContributor[]; license: string; review: readonly unknown[]; derived_from: string;
  }>;
  readonly usability_domain: readonly string[];
  readonly description_domain: Readonly<{
    keywords: readonly string[]; platform: readonly string[];
    pipeline_steps: readonly Readonly<{
      step_number: number; name: string; description: string; version: string;
      input_list: readonly BcoUriRef[]; output_list: readonly BcoUriRef[];
    }>[];
  }>;
  readonly execution_domain: Readonly<{
    script: readonly Readonly<{ uri: BcoUriRef }>[]; script_driver: string;
    software_prerequisites: readonly Readonly<{ name: string; version: string; uri: BcoUriRef }>[];
    external_data_endpoints: readonly unknown[]; environment_variables: Readonly<Record<string, string>>;
  }>;
  readonly parametric_domain: readonly Readonly<{ param: string; value: string; step: string }>[];
  readonly io_domain: Readonly<{
    input_subdomain: readonly Readonly<{ uri: BcoUriRef }>[];
    output_subdomain: readonly Readonly<{ mediatype: string; uri: BcoUriRef }>[];
  }>;
  readonly error_domain: Readonly<{
    empirical_error: Readonly<Record<string, number | string>>; algorithmic_error: Readonly<Record<string, number | string>>;
  }>;
  readonly guard: typeof BIOCOMPUTE_BCO_GUARD;
}
export interface ValidateBioComputeBcoResult {
  readonly valid: boolean; readonly verifiedEtag: boolean; readonly clinicalOverclaimDetected: boolean;
  readonly errors: readonly string[]; readonly guard: typeof BIOCOMPUTE_BCO_GUARD;
}
export const IEEE_2791_SPEC_VERSION = 'https://w3id.org/ieee/ieee-2791-schema/2791object.json' as const;
export const NON_CLINICAL_BCO_USABILITY_NOTICE =
  'Research and educational population-genetics workflow only; not FDA-cleared, not a clinical diagnostic, and not intended for medical decision-making.' as const;
export const BIOCOMPUTE_BCO_GUARD = Object.freeze({
  moduleId: 'studio-45-w2-ohge-biocompute-ieee2791-bco-compiler', policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE' as const,
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true, ieee2791Compliant: true, bcoSchemaVersion: '1.4.2' as const,
});
export const BIOCOMPUTE_BCO_CONSTANTS = Object.freeze({
  ieeeStandard: 'IEEE 2791-2020', bcoSchemaVersion: '1.4.2', specVersion: IEEE_2791_SPEC_VERSION,
  maxUsabilityEntries: 64, maxContributors: 64, maxKeywords: 64, maxPipelineSteps: 64,
  maxParametricEntries: 512, maxErrorMetrics: 128, maxTextLength: 512,
});
export const BIOCOMPUTE_BCO_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  aloqalaa2026: Object.freeze({ id: 'aloqalaa2026', authors: 'Aloqalaa M, Soiland-Reyes S, Goble C', year: 2026, title: 'A Structured Examination of Reproducibility: A Case Study for HTS Using the PRIMAD Model and BioCompute Object', journal: 'Data Science Journal', doi: '10.5334/dsj-2026-024', url: 'https://doi.org/10.5334/dsj-2026-024' }),
  patel2021: Object.freeze({ id: 'patel2021', authors: 'Patel JA, Dean DA, King CH, Xiao N, et al.', year: 2021, title: 'Bioinformatics tools developed to support BioCompute Objects', journal: 'Database', doi: '10.1093/database/baab008', url: 'https://doi.org/10.1093/database/baab008' }),
  ziemann2023: Object.freeze({ id: 'ziemann2023', authors: 'Ziemann M, Poulain P, Bora A', year: 2023, title: 'The five pillars of computational reproducibility: bioinformatics and beyond', journal: 'Briefings in Bioinformatics', doi: '10.1093/bib/bbad375', url: 'https://doi.org/10.1093/bib/bbad375' }),
  alterovitz2018: Object.freeze({ id: 'alterovitz2018', authors: 'Alterovitz G, Dean D, Goble C, Crusoe MR, et al.', year: 2018, title: 'Enabling precision medicine via standard communication of HTS provenance, analysis, and results', journal: 'PLOS Biology', doi: '10.1371/journal.pbio.3000099', url: 'https://doi.org/10.1371/journal.pbio.3000099' }),
});

const CTRL_RE = /[\u0000-\u001f\u007f]/;
const HTTPS_URL_RE = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?:\/[^\s]*)?$/;
const ORCID_RE = /^https:\/\/orcid\.org\/\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_ROLES: ReadonlySet<string> = new Set([
  'authoredBy', 'contributedBy', 'createdAt', 'createdBy', 'createdWith', 'curatedBy',
  'derivedFrom', 'importedBy', 'importedFrom', 'providedBy', 'retrievedBy', 'retrievedFrom', 'sourceAccessedBy',
]);
const CLINICAL_OVERCLAIM_RE =
  /\b(?:fda[\s-]*(?:approved|cleared|authorized|certified)|510\(k\)[\s-]*cleared|ce[\s-]*ivd[\s-]*certified|ivdr[\s-]*certified|clia[\s-]*certified[\s-]*diagnostic|clinical[\s-]+diagnos(?:is|tic)|medical[\s-]+diagnos(?:is|tic)|diagnose[\s]+(?:disease|cancer|disorder|condition)|prescribe[\s]+(?:medication|treatment|therapy)|therapeutic[\s]+decision[\s-]*making|patient[\s-]*ready[\s]+clinical[\s]+report)\b/gi;
const NEGATION_PREFIX_RE = /\b(?:not|no|never|non|without)(?:\s+(?:an?|for|intended\s+for|used\s+for))?\s*[-]?$/i;
const z0 = (x: number): number => (x === 0 ? 0 : x);
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function isSafeString(v: unknown, maxLen: number = BIOCOMPUTE_BCO_CONSTANTS.maxTextLength): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen && v === v.trim() && !CTRL_RE.test(v);
}

/** Fail-closed bioethics guard rejecting affirmative FDA/clinical diagnostic overclaims while allowing explicit negations. */
export function assertNoClinicalOverclaim(text: string): void {
  if (typeof text !== 'string') throw new RangeError('assertNoClinicalOverclaim requires a string.');
  CLINICAL_OVERCLAIM_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLINICAL_OVERCLAIM_RE.exec(text)) !== null) {
    const prefix = text.slice(Math.max(0, m.index - 32), m.index);
    if (!NEGATION_PREFIX_RE.test(prefix)) {
      throw new RangeError(`Clinical/regulatory overclaim rejected: "${m[0]}".`);
    }
  }
}

function assertCleanViaProvenance(label: string, text: string): string {
  if (!isSafeString(text)) throw new RangeError(`${label} must be a trimmed safe string (1..${BIOCOMPUTE_BCO_CONSTANTS.maxTextLength} chars).`);
  const sanitized = sanitizeProvenanceParameters({ v: text });
  if (typeof sanitized.v !== 'string') {
    throw new RangeError(`${label} contains sensitive OS path, email, or secret material rejected by provenance policy.`);
  }
  assertNoClinicalOverclaim(sanitized.v);
  return sanitized.v;
}

function sanitizeErrorRecord(raw: unknown, label: string): Readonly<Record<string, number | string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RangeError(`${label} must be a plain object.`);
  const keys = Object.keys(raw as Record<string, unknown>).sort(cmpStr);
  if (keys.length === 0 || keys.length > BIOCOMPUTE_BCO_CONSTANTS.maxErrorMetrics) throw new RangeError(`${label} must contain 1..${BIOCOMPUTE_BCO_CONSTANTS.maxErrorMetrics} metrics.`);
  const out: Record<string, number | string> = {};
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k) || !isSafeString(k, 128)) throw new RangeError(`Invalid key in ${label}.`);
    assertCleanViaProvenance(`${label} key`, k);
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new RangeError(`${label}["${k}"] must be finite.`); out[k] = z0(v); }
    else if (typeof v === 'string') out[k] = assertCleanViaProvenance(`${label}["${k}"]`, v);
    else throw new RangeError(`${label}["${k}"] must be a finite number or safe string.`);
  }
  return Object.freeze(out);
}
function isCleanHttpsUrl(u: unknown): u is string {
  if (!isSafeString(u) || !HTTPS_URL_RE.test(u) || typeof sanitizeProvenanceParameters({ v: u }).v !== 'string') return false;
  try { assertNoClinicalOverclaim(u); return true; } catch { return false; }
}
function flattenParametric(prefix: string, rec: Readonly<Record<string, unknown>>, out: { param: string; value: string; step: string }[]): void {
  for (const k of Object.keys(rec).sort(cmpStr)) {
    if (out.length >= BIOCOMPUTE_BCO_CONSTANTS.maxParametricEntries) throw new RangeError('parametric_domain exceeds maxParametricEntries.');
    const param = prefix ? `${prefix}.${k}` : k;
    if (!isSafeString(param, 128) || typeof sanitizeProvenanceParameters({ v: param }).v !== 'string') throw new RangeError(`Invalid or sensitive parametric key.`);
    assertNoClinicalOverclaim(param);
    const v = rec[k]; const rawStr = typeof v === 'string' ? v : canonicalizeJson(v);
    const clean = sanitizeProvenanceParameters({ v: rawStr }).v;
    const val = typeof clean === 'string' ? clean : canonicalizeJson(clean);
    assertNoClinicalOverclaim(val);
    out.push(Object.freeze({ param, value: val, step: '1' }));
  }
}
function computeBcoEtag(body: Record<string, unknown>): string {
  return sha256Utf8Hex(canonicalizeJson({
    provenance_domain: body.provenance_domain, usability_domain: body.usability_domain,
    description_domain: body.description_domain, execution_domain: body.execution_domain,
    parametric_domain: body.parametric_domain, io_domain: body.io_domain, error_domain: body.error_domain,
  }));
}

export function compileBioComputeBco(input: CompileBioComputeBcoInput): BioComputeObjectV142 {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('compileBioComputeBco requires an object.');
  if ((input.envelope === undefined) === (input.provenanceOptions === undefined)) throw new RangeError('Provide exactly one of envelope or provenanceOptions.');
  let env: OhgeProvenanceEnvelope;
  if (input.envelope !== undefined) {
    const vr = verifyProvenanceEnvelope(input.envelope);
    if (!vr.ok) throw new RangeError(`Invalid OhgeProvenanceEnvelope: ${vr.errors.join('; ')}`);
    env = input.envelope;
  } else env = buildProvenanceEnvelope({ ...input.provenanceOptions!, format: 'prov' });
  if (!isSafeString(env.engine.packageName, 128) || !isSafeString(env.engine.version, 64) || !isCleanHttpsUrl(env.engine.spdxLicenseUrl) || !isCleanHttpsUrl(env.engine.repositoryUrl)) {
    throw new RangeError('Invalid provenance envelope engine metadata.');
  }
  const ts = normalizeProvenanceTimestamp(env.generatedAtUtc).generatedAtUtc;
  const name = assertCleanViaProvenance('name', input.name);
  const version = input.version === undefined ? env.engine.version : assertCleanViaProvenance('version', input.version);
  if (!isSafeString(version, 64)) throw new RangeError('version must be 1..64 safe characters.');
  const objectId = input.objectId === undefined ? `https://immesoete.cam/genetics/bco/${env.runId}` : input.objectId;
  if (!isCleanHttpsUrl(objectId)) throw new RangeError('objectId must be a valid clean HTTPS URL.');
  if (!Array.isArray(input.usabilityStatements) || input.usabilityStatements.length === 0 || input.usabilityStatements.length >= BIOCOMPUTE_BCO_CONSTANTS.maxUsabilityEntries) {
    throw new RangeError('usabilityStatements must contain 1..63 entries.');
  }
  const usability: string[] = [NON_CLINICAL_BCO_USABILITY_NOTICE];
  for (let i = 0; i < input.usabilityStatements.length; i++) {
    const clean = assertCleanViaProvenance(`usabilityStatements[${i}]`, input.usabilityStatements[i]);
    if (clean !== NON_CLINICAL_BCO_USABILITY_NOTICE) usability.push(clean);
  }
  if (!Array.isArray(input.contributors) || input.contributors.length === 0 || input.contributors.length > BIOCOMPUTE_BCO_CONSTANTS.maxContributors) {
    throw new RangeError(`contributors must contain 1..${BIOCOMPUTE_BCO_CONSTANTS.maxContributors} entries.`);
  }
  const contributors: BcoContributor[] = [];
  for (let i = 0; i < input.contributors.length; i++) {
    const c = input.contributors[i];
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new RangeError(`contributors[${i}] must be an object.`);
    const cName = assertCleanViaProvenance(`contributors[${i}].name`, c.name);
    if (!Array.isArray(c.contribution) || c.contribution.length === 0) throw new RangeError(`contributors[${i}].contribution must be non-empty.`);
    const roles: BcoContributionRole[] = [];
    for (const r of c.contribution) {
      if (typeof r !== 'string' || !VALID_ROLES.has(r)) throw new RangeError(`Invalid BCO contribution role "${String(r)}".`);
      if (!roles.includes(r as BcoContributionRole)) roles.push(r as BcoContributionRole);
    }
    const entry: { name: string; contribution: readonly BcoContributionRole[]; affiliation?: string; orcid?: string } = {
      name: cName, contribution: Object.freeze(roles),
    };
    if (c.affiliation !== undefined) entry.affiliation = assertCleanViaProvenance(`contributors[${i}].affiliation`, c.affiliation);
    if (c.orcid !== undefined) {
      if (typeof c.orcid !== 'string' || !ORCID_RE.test(c.orcid)) throw new RangeError(`contributors[${i}].orcid must match https://orcid.org/NNNN-NNNN-NNNN-NNNN.`);
      entry.orcid = c.orcid;
    }
    contributors.push(Object.freeze(entry));
  }
  const rawKw = input.keywords ?? ['population-genetics', 'reproducibility', env.operation];
  if (!Array.isArray(rawKw) || rawKw.length === 0 || rawKw.length > BIOCOMPUTE_BCO_CONSTANTS.maxKeywords) throw new RangeError('keywords must contain 1..64 entries.');
  const keywords = Object.freeze([...new Set(rawKw.map((k, i) => assertCleanViaProvenance(`keywords[${i}]`, k)))].sort(cmpStr));
  const corpusUri: BcoUriRef = Object.freeze({ uri: `urn:ohge:corpus:${env.corpusManifest.corpusManifestSha256}`, filename: 'corpus-manifest.json' });
  const inputUri: BcoUriRef = Object.freeze({ uri: `urn:ohge:input:${env.inputSha256}`, filename: 'redacted-input.json' });
  const outputUri: BcoUriRef = Object.freeze({ uri: `urn:ohge:output:${env.outputSha256}`, filename: 'output.json' });
  const rawSteps = input.pipelineSteps ?? [{ name: env.operation, description: `Deterministic pure-ES2022 ${env.surface} execution of ${env.operation}.`, version: env.engine.version }];
  if (!Array.isArray(rawSteps) || rawSteps.length === 0 || rawSteps.length > BIOCOMPUTE_BCO_CONSTANTS.maxPipelineSteps) throw new RangeError('pipelineSteps must contain 1..64 entries.');
  const pipelineSteps = Object.freeze(rawSteps.map((st, i) => {
    if (!st || typeof st !== 'object' || Array.isArray(st)) throw new RangeError(`pipelineSteps[${i}] must be an object.`);
    return Object.freeze({
      step_number: i + 1, name: assertCleanViaProvenance(`pipelineSteps[${i}].name`, st.name),
      description: assertCleanViaProvenance(`pipelineSteps[${i}].description`, st.description),
      version: st.version === undefined ? env.engine.version : assertCleanViaProvenance(`pipelineSteps[${i}].version`, st.version),
      input_list: Object.freeze([corpusUri, inputUri]), output_list: Object.freeze([outputUri]),
    });
  }));
  const paramList: { param: string; value: string; step: string }[] = [];
  flattenParametric('', sanitizeProvenanceParameters(env.parameters), paramList);
  flattenParametric('solver', sanitizeProvenanceParameters(env.solverParameters), paramList);

  const empiricalError = sanitizeErrorRecord(input.empiricalError, 'empiricalError');
  const algorithmicError = sanitizeErrorRecord(input.algorithmicError, 'algorithmicError');

  const body = {
    provenance_domain: Object.freeze({
      name, version, created: ts, modified: ts, contributors: Object.freeze(contributors),
      license: env.engine.spdxLicenseUrl, review: Object.freeze([]), derived_from: env.runId,
    }),
    usability_domain: Object.freeze(usability),
    description_domain: Object.freeze({ keywords, platform: Object.freeze(['pure-es2022-client-side']), pipeline_steps: pipelineSteps }),
    execution_domain: Object.freeze({
      script: Object.freeze([Object.freeze({ uri: Object.freeze({ uri: env.engine.repositoryUrl }) })]),
      script_driver: env.engine.packageName,
      software_prerequisites: Object.freeze([Object.freeze({ name: env.engine.packageName, version: env.engine.version, uri: Object.freeze({ uri: env.engine.repositoryUrl }) })]),
      external_data_endpoints: Object.freeze([]), environment_variables: Object.freeze({}),
    }),
    parametric_domain: Object.freeze(paramList),
    io_domain: Object.freeze({
      input_subdomain: Object.freeze([Object.freeze({ uri: corpusUri }), Object.freeze({ uri: inputUri })]),
      output_subdomain: Object.freeze([Object.freeze({ mediatype: 'application/json', uri: outputUri })]),
    }),
    error_domain: Object.freeze({ empirical_error: empiricalError, algorithmic_error: algorithmicError }),
  };
  const out = Object.freeze({
    object_id: objectId, spec_version: IEEE_2791_SPEC_VERSION,
    bco_schema_version: '1.4.2' as const, ieee_standard: 'IEEE 2791-2020' as const,
    etag: computeBcoEtag(body), ...body, guard: BIOCOMPUTE_BCO_GUARD,
  });
  const check = validateBioComputeBco(out);
  if (!check.valid) throw new RangeError(`Compiled BCO failed self-validation: ${check.errors[0]}`);
  return out;
}

function checkSafeTreeAndLeafHygiene(val: unknown, depth: number, seen: Set<object>, errors: string[], st: { overclaim: boolean }): boolean {
  if (depth > 32) return false;
  const checkStr = (s: string): void => {
    if (typeof sanitizeProvenanceParameters({ v: s }).v !== 'string') errors.push('Unredacted OS path, email, secret, or oversized string in BCO.');
    try { assertNoClinicalOverclaim(s); } catch (err) { st.overclaim = true; errors.push(err instanceof Error ? err.message : String(err)); }
  };
  if (typeof val === 'string') { checkStr(val); return true; }
  if (val === null || typeof val !== 'object') return true;
  if (seen.has(val)) return false;
  seen.add(val);
  try {
    if (Array.isArray(val)) return val.every(x => checkSafeTreeAndLeafHygiene(x, depth + 1, seen, errors, st));
    for (const k of Object.getOwnPropertyNames(val)) {
      if (FORBIDDEN_KEYS.has(k)) return false;
      checkStr(k);
      if (!checkSafeTreeAndLeafHygiene((val as Record<string, unknown>)[k], depth + 1, seen, errors, st)) return false;
    }
    return true;
  } finally { seen.delete(val); }
}

export function validateBioComputeBco(raw: unknown): ValidateBioComputeBcoResult {
  const errors: string[] = []; const st = { overclaim: false }; let verifiedEtag = false;
  const fail = (): ValidateBioComputeBcoResult => Object.freeze({
    valid: false, verifiedEtag, clinicalOverclaimDetected: st.overclaim, errors: Object.freeze(errors), guard: BIOCOMPUTE_BCO_GUARD,
  });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { errors.push('BCO must be a plain object.'); return fail(); }
  if (!checkSafeTreeAndLeafHygiene(raw, 0, new Set(), errors, st)) { errors.push('Circular reference, excessive nesting, or forbidden prototype key detected.'); return fail(); }
  const b = raw as Record<string, unknown>;
  if (b.spec_version !== IEEE_2791_SPEC_VERSION) errors.push('Invalid spec_version.');
  if (!isSafeString(b.object_id) || !HTTPS_URL_RE.test(b.object_id)) errors.push('Invalid HTTPS object_id.');
  if (typeof b.etag !== 'string' || !SHA256_RE.test(b.etag)) errors.push('Invalid 64-hex etag.');

  const scanText = (label: string, val: unknown): void => {
    if (!isSafeString(val)) errors.push(`${label} must be a non-empty safe string.`);
  };
  const pd = b.provenance_domain as Record<string, unknown> | undefined;
  if (!pd || typeof pd !== 'object' || Array.isArray(pd)) errors.push('Missing provenance_domain.');
  else {
    scanText('provenance_domain.name', pd.name);
    if (!isSafeString(pd.version, 64)) errors.push('Invalid provenance_domain.version.');
    if (!isSafeString(pd.license) || !HTTPS_URL_RE.test(pd.license)) errors.push('Invalid provenance_domain.license URL.');
    if (typeof pd.created !== 'string' || typeof pd.modified !== 'string') errors.push('provenance_domain.created and modified must be RFC 3339 UTC strings.');
    else {
      try {
        const cTs = normalizeProvenanceTimestamp(pd.created).generatedAtUtc;
        const mTs = normalizeProvenanceTimestamp(pd.modified).generatedAtUtc;
        if (cTs !== pd.created || mTs !== pd.modified || Date.parse(cTs) > Date.parse(mTs)) errors.push('provenance_domain.created/modified non-canonical or inverted.');
      } catch { errors.push('Invalid RFC 3339 UTC created/modified timestamps.'); }
    }
    if (!Array.isArray(pd.contributors) || pd.contributors.length === 0 || pd.contributors.length > BIOCOMPUTE_BCO_CONSTANTS.maxContributors) {
      errors.push('provenance_domain.contributors must be non-empty.');
    } else {
      for (let i = 0; i < pd.contributors.length; i++) {
        const c = pd.contributors[i] as Record<string, unknown>;
        if (!c || typeof c !== 'object' || Array.isArray(c)) { errors.push(`contributors[${i}] malformed.`); continue; }
        scanText(`contributors[${i}].name`, c.name);
        if (c.affiliation !== undefined) scanText(`contributors[${i}].affiliation`, c.affiliation);
        if (c.orcid !== undefined && (typeof c.orcid !== 'string' || !ORCID_RE.test(c.orcid))) errors.push(`contributors[${i}].orcid invalid.`);
        if (!Array.isArray(c.contribution) || c.contribution.length === 0 || c.contribution.some(r => typeof r !== 'string' || !VALID_ROLES.has(r))) errors.push(`contributors[${i}].contribution invalid.`);
      }
    }
  }

  const ud = b.usability_domain;
  if (!Array.isArray(ud) || ud.length === 0 || ud.length > BIOCOMPUTE_BCO_CONSTANTS.maxUsabilityEntries) errors.push('usability_domain must be a non-empty string array.');
  else {
    let hasNotice = false;
    for (let i = 0; i < ud.length; i++) { scanText(`usability_domain[${i}]`, ud[i]); if (ud[i] === NON_CLINICAL_BCO_USABILITY_NOTICE) hasNotice = true; }
    if (!hasNotice) errors.push('usability_domain missing mandatory non-clinical scope notice.');
  }
  const dd = b.description_domain as Record<string, unknown> | undefined;
  if (!dd || typeof dd !== 'object' || Array.isArray(dd) || !Array.isArray(dd.keywords) || dd.keywords.length === 0 || dd.keywords.length > BIOCOMPUTE_BCO_CONSTANTS.maxKeywords || !Array.isArray(dd.pipeline_steps) || dd.pipeline_steps.length === 0 || dd.pipeline_steps.length > BIOCOMPUTE_BCO_CONSTANTS.maxPipelineSteps) {
    errors.push('Invalid description_domain.');
  } else {
    for (let i = 0; i < dd.keywords.length; i++) scanText(`keywords[${i}]`, dd.keywords[i]);
    for (let i = 0; i < dd.pipeline_steps.length; i++) {
      const st = dd.pipeline_steps[i] as Record<string, unknown>;
      if (!st || st.step_number !== i + 1) errors.push(`pipeline_steps[${i}].step_number must equal ${i + 1}.`);
      else { scanText(`pipeline_steps[${i}].name`, st.name); scanText(`pipeline_steps[${i}].description`, st.description); }
    }
  }
  const exd = b.execution_domain as Record<string, unknown> | undefined;
  if (!exd || typeof exd !== 'object' || Array.isArray(exd) || !Array.isArray(exd.script) || exd.script.length === 0 || !isSafeString(exd.script_driver, 128) || !Array.isArray(exd.software_prerequisites) || !exd.environment_variables || typeof exd.environment_variables !== 'object' || Array.isArray(exd.environment_variables)) {
    errors.push('Invalid execution_domain.');
  } else {
    for (const [ek, ev] of Object.entries(exd.environment_variables as Record<string, unknown>)) scanText(`environment_variables.${ek}`, ev);
  }
  const prd = b.parametric_domain;
  if (!Array.isArray(prd) || prd.length > BIOCOMPUTE_BCO_CONSTANTS.maxParametricEntries) errors.push('Invalid parametric_domain.');
  else {
    for (let i = 0; i < prd.length; i++) {
      const p = prd[i] as Record<string, unknown>;
      if (!p || !isSafeString(p.param, 128) || typeof p.value !== 'string' || !isSafeString(p.step, 32)) errors.push(`parametric_domain[${i}] malformed.`);
    }
  }
  const iod = b.io_domain as Record<string, unknown> | undefined;
  if (!iod || typeof iod !== 'object' || Array.isArray(iod) || !Array.isArray(iod.input_subdomain) || iod.input_subdomain.length === 0 || !Array.isArray(iod.output_subdomain) || iod.output_subdomain.length === 0) {
    errors.push('Invalid io_domain.');
  } else {
    for (let i = 0; i < iod.input_subdomain.length; i++) { const u = (iod.input_subdomain[i] as Record<string, unknown>)?.uri as Record<string, unknown> | undefined; if (!u || !isSafeString(u.uri)) errors.push(`io_domain.input_subdomain[${i}] invalid uri.`); }
    for (let i = 0; i < iod.output_subdomain.length; i++) { const e = iod.output_subdomain[i] as Record<string, unknown>; const u = e?.uri as Record<string, unknown> | undefined; if (!isSafeString(e?.mediatype, 128) || !u || !isSafeString(u.uri)) errors.push(`io_domain.output_subdomain[${i}] invalid mediatype or uri.`); }
  }

  const erd = b.error_domain as Record<string, unknown> | undefined;
  if (!erd || typeof erd !== 'object' || Array.isArray(erd)) errors.push('Missing error_domain.');
  else {
    for (const key of ['empirical_error', 'algorithmic_error'] as const) {
      try { sanitizeErrorRecord(erd[key], `error_domain.${key}`); }
      catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Clinical/regulatory overclaim')) st.overclaim = true;
        errors.push(msg);
      }
    }
  }
  if (typeof b.etag === 'string' && SHA256_RE.test(b.etag)) {
    try { verifiedEtag = computeBcoEtag(b) === b.etag; } catch { verifiedEtag = false; }
  }
  if (!verifiedEtag) errors.push('RFC 8785 JCS SHA-256 etag mismatch.');
  return Object.freeze({
    valid: errors.length === 0 && verifiedEtag && !st.overclaim,
    verifiedEtag, clinicalOverclaimDetected: st.overclaim, errors: Object.freeze(errors), guard: BIOCOMPUTE_BCO_GUARD,
  });
}
