/**
 * Pure synchronous zero-dependency ES2022 MLCommons Croissant v1.0 + Responsible AI (RAI v1.0)
 * W3C JSON-LD 1.1 Exporter & Offline Structural Validator (`./croissant-rai`).
 */
import { utf8ByteLength } from './agent/sharedEnums.js';
import { G25_ENGINE_MANIFEST } from './manifest.js';
import { M89_SHARD_MANIFEST, type M89Epoch, type M89ShardManifest, type M89ShardManifestEntry } from './m89Manifest.js';
import { bytesToHex, sha256BytesSync } from './ohgeCrypto.js';
import { canonicalizeJson, normalizeProvenanceTimestamp, sanitizeProvenanceParameters, sha256Utf8Hex } from './provenance.js';
import type { CitationRecord, RegionalWorldScopeId } from './types.js';

export const CROISSANT_SPEC_URL = 'http://mlcommons.org/croissant/1.0' as const;
export const CROISSANT_RAI_SPEC_URL = 'http://mlcommons.org/croissant/RAI/1.0' as const;
export const CROISSANT_APACHE2_LICENSE_URL = 'https://www.apache.org/licenses/LICENSE-2.0' as const;
export const CROISSANT_DEFAULT_BASE_URL = 'https://raw.githubusercontent.com/CameronImmesoete/open-human-genetics-engine/main/shards/m89/' as const;
export const CROISSANT_OHGE_V2_MEDIA_TYPE = 'application/vnd.ohge.v2+binary' as const;

export type CroissantDataType = 'sc:Text' | 'sc:Integer' | 'sc:Float' | 'sc:Boolean' | 'sc:URL' | 'sc:Date';
export interface CroissantFileObject {
  readonly '@type': 'cr:FileObject'; readonly '@id': string; readonly name: string; readonly description: string;
  readonly contentUrl: string; readonly encodingFormat: string; readonly sha256: string; readonly contentSize?: string;
}
export interface CroissantFileSet { readonly '@type': 'cr:FileSet'; readonly '@id': string; readonly name: string; readonly description: string; readonly containedIn: readonly Readonly<{ readonly '@id': string }>[]; readonly encodingFormat: string; readonly includes: string; }
export type CroissantDistributionItem = CroissantFileObject | CroissantFileSet;
export interface CroissantFieldSource { readonly fileObject?: Readonly<{ readonly '@id': string }>; readonly fileSet?: Readonly<{ readonly '@id': string }>; readonly extract: Readonly<{ readonly column: string }>; }
export interface CroissantFieldReference { readonly field: Readonly<{ readonly '@id': string }>; }
export interface CroissantField {
  readonly '@type': 'cr:Field'; readonly '@id': string; readonly name: string; readonly description: string;
  readonly dataType: CroissantDataType; readonly repeated?: boolean; readonly source?: CroissantFieldSource; readonly references?: CroissantFieldReference;
}
export interface CroissantRecordSet {
  readonly '@type': 'cr:RecordSet'; readonly '@id': string; readonly name: string; readonly description: string;
  readonly key: readonly Readonly<{ readonly '@id': string }>[]; readonly field: readonly CroissantField[];
  readonly data?: readonly Readonly<Record<string, string | number | boolean>>[];
}
export interface CroissantExtraFileInput {
  readonly id: string; readonly name: string; readonly description: string; readonly contentUrl: string;
  readonly encodingFormat: string; readonly bytes?: Uint8Array; readonly utf8Content?: string; readonly sha256?: string; readonly contentSize?: number;
}
export interface CompileCroissantRaiInput {
  readonly manifest?: M89ShardManifest; readonly name?: string; readonly description?: string; readonly url?: string;
  readonly version?: string; readonly datePublished?: string; readonly baseUrl?: string;
  readonly epochs?: readonly M89Epoch[]; readonly worldScopes?: readonly RegionalWorldScopeId[];
  readonly tracks?: readonly ('track_a' | 'track_b')[]; readonly maxShards?: number;
  readonly dataBiases?: readonly string[]; readonly dataLimitations?: readonly string[];
  readonly dataUseCases?: readonly string[]; readonly extraFiles?: readonly CroissantExtraFileInput[];
}
export interface CroissantRaiDescriptor {
  readonly '@context': typeof CROISSANT_JSONLD_CONTEXT; readonly '@type': 'sc:Dataset';
  readonly conformsTo: readonly [typeof CROISSANT_SPEC_URL, typeof CROISSANT_RAI_SPEC_URL];
  readonly name: string; readonly description: string; readonly url: string; readonly version: string;
  readonly license: string; readonly datePublished: string; readonly citeAs: string; readonly isLiveDataset: false;
  readonly distribution: readonly CroissantDistributionItem[]; readonly recordSet: readonly CroissantRecordSet[];
  readonly 'rai:dataCollection': string; readonly 'rai:dataCollectionType': string;
  readonly 'rai:dataPreprocessingProtocol': readonly string[]; readonly 'rai:dataBiases': readonly string[];
  readonly 'rai:dataLimitations': readonly string[]; readonly 'rai:dataUseCases': readonly string[];
  readonly 'rai:dataSocialImpact': string; readonly 'rai:personalSensitiveInformation': string;
}
export interface CroissantRaiSummary {
  readonly shardCount: number; readonly fileObjectCount: number; readonly recordSetCount: number; readonly fieldCount: number;
  readonly foreignKeyCount: number; readonly totalRows: number; readonly totalIndividuals: number; readonly dataBiasCount: number;
}
export interface CroissantRaiCompileResult { readonly descriptor: CroissantRaiDescriptor; readonly descriptorSha256: string; readonly summary: CroissantRaiSummary; readonly guard: typeof CROISSANT_RAI_GUARD; }
export interface ValidateCroissantOptions { readonly expectedSha256?: string; }
export interface ValidateCroissantRaiResult {
  readonly valid: boolean; readonly verifiedSha256: boolean; readonly fileObjectCount: number; readonly recordSetCount: number;
  readonly fieldCount: number; readonly foreignKeyCount: number; readonly errors: readonly string[]; readonly guard: typeof CROISSANT_RAI_GUARD;
}

export const CROISSANT_JSONLD_CONTEXT = Object.freeze({
  '@language': 'en', '@vocab': 'https://schema.org/', citeAs: 'cr:citeAs', column: 'cr:column', conformsTo: 'dct:conformsTo',
  cr: 'http://mlcommons.org/croissant/', rai: 'http://mlcommons.org/croissant/RAI/', dct: 'http://purl.org/dc/terms/',
  data: Object.freeze({ '@id': 'cr:data', '@type': '@json' }), dataType: Object.freeze({ '@id': 'cr:dataType', '@type': '@vocab' }),
  extract: 'cr:extract', field: 'cr:field', fileObject: 'cr:fileObject', fileProperty: 'cr:fileProperty', fileSet: 'cr:fileSet',
  format: 'cr:format', includes: 'cr:includes', isLiveDataset: 'cr:isLiveDataset', jsonPath: 'cr:jsonPath', key: 'cr:key',
  md5: 'cr:md5', parentField: 'cr:parentField', path: 'cr:path', recordSet: 'cr:recordSet', references: 'cr:references',
  regex: 'cr:regex', repeated: 'cr:repeated', replace: 'cr:replace', sc: 'https://schema.org/', separator: 'cr:separator',
  source: 'cr:source', subField: 'cr:subField', transform: 'cr:transform', wd: 'https://www.wikidata.org/wiki/',
} as const);
export const CROISSANT_RAI_GUARD = Object.freeze({
  moduleId: 'studio-45-w2-ohge-mlcommons-croissant-rai-exporter', croissantSpecVersion: '1.0' as const, raiSpecVersion: '1.0' as const,
  clinicalDiagnostic: false, noG25Fabrication: true, zeroHydeImportsInSrc: true, cleanRoomApache20: true,
});
export const CROISSANT_RAI_CONSTANTS = Object.freeze({
  croissantSpecUrl: CROISSANT_SPEC_URL, raiSpecUrl: CROISSANT_RAI_SPEC_URL, maxShards: 256, maxExtraFiles: 32,
  maxCallerBiases: 32, maxLimitations: 32, maxUseCases: 32, maxTextLength: 512, maxValidationDepth: 32,
  supportedDataTypes: Object.freeze(['sc:Text', 'sc:Integer', 'sc:Float', 'sc:Boolean', 'sc:URL', 'sc:Date'] as const),
});
export const CROISSANT_RAI_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  akhtar2024deem: Object.freeze({ id: 'akhtar2024deem', authors: 'Akhtar M, Benjelloun O, Conforti C, Gijsbers P, Giner-Miguelez J, Jain N, et al.', year: 2024, title: 'Croissant: A Metadata Format for ML-Ready Datasets', journal: 'Proceedings of the Eighth Workshop on Data Management for End-to-End Machine Learning', doi: '10.1145/3650203.3663326', url: 'https://doi.org/10.1145/3650203.3663326' }),
  akhtar2024neurips: Object.freeze({ id: 'akhtar2024neurips', authors: 'Akhtar M, Benjelloun O, Conforti C, Foschini L, Gijsbers P, Giner-Miguelez J, et al.', year: 2024, title: 'Croissant: A Metadata Format for ML-Ready Datasets', journal: 'Advances in Neural Information Processing Systems 37', doi: '10.52202/079017-2610', url: 'https://doi.org/10.52202/079017-2610' }),
});

const CTRL_RE = /[\u0000-\u001f\u007f]/, SHA256_RE = /^[0-9a-f]{64}$/;
const HTTPS_URL_RE = /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?:\/[^\s]*)?$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_EPOCHS: ReadonlySet<string> = new Set(['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern']);
const VALID_SCOPES: ReadonlySet<string> = new Set(['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas']);
const VALID_TRACKS: ReadonlySet<string> = new Set(['track_a', 'track_b']);
const SUPPORTED_DATA_TYPES: ReadonlySet<string> = new Set(CROISSANT_RAI_CONSTANTS.supportedDataTypes);
const z0 = (x: number): number => (x === 0 ? 0 : x);
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isSafeString = (v: unknown, maxLen: number = CROISSANT_RAI_CONSTANTS.maxTextLength): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= maxLen && v === v.trim() && !CTRL_RE.test(v);
function isProvenanceSafeText(s: string): boolean {
  if (CTRL_RE.test(s)) return false;
  if (s.length <= 450) return typeof sanitizeProvenanceParameters({ v: s }).v === 'string';
  for (let i = 0; i < s.length; i += 350) { let st = i; while (st > 0 && st > i - 16 && /[A-Za-z0-9]/.test(s[st - 1])) st--; if (typeof sanitizeProvenanceParameters({ v: s.slice(st, st + 450) }).v !== 'string') return false; }
  return true;
}
function assertCleanText(label: string, v: unknown, maxLen: number = CROISSANT_RAI_CONSTANTS.maxTextLength): string {
  if (!isSafeString(v, maxLen)) throw new RangeError(`${label} must be a trimmed safe string (1..${maxLen} chars).`);
  if (!isProvenanceSafeText(v)) throw new RangeError(`${label} contains sensitive OS path, email, or secret material rejected by provenance policy.`);
  return v;
}
function assertCleanHttpsUrl(label: string, v: unknown): string { const clean = assertCleanText(label, v, 512); if (!HTTPS_URL_RE.test(clean)) throw new RangeError(`${label} must be a valid https:// URL.`); return clean; }
function sanitizeStringArray(raw: unknown, label: string, maxItems: number): readonly string[] {
  if (raw === undefined) return Object.freeze([]);
  if (!Array.isArray(raw) || raw.length > maxItems) throw new RangeError(`${label} must be an array of at most ${maxItems} strings.`);
  return Object.freeze(raw.map((item, i) => assertCleanText(`${label}[${i}]`, item)));
}
function deepFreezeValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) for (let i = 0; i < value.length; i++) deepFreezeValue(value[i]);
  else for (const k of Object.keys(value as Record<string, unknown>)) deepFreezeValue((value as Record<string, unknown>)[k]);
  return Object.freeze(value);
}
/** Synchronous pure-TypeScript FIPS 180-4 SHA-256 over raw file bytes or UTF-8 content via `src/ohgeCrypto.ts`. */
export function computeFileObjectSha256(payload: Uint8Array | string): string {
  if (payload instanceof Uint8Array) return bytesToHex(sha256BytesSync(payload));
  if (typeof payload === 'string') return sha256Utf8Hex(payload);
  throw new TypeError('computeFileObjectSha256 requires a Uint8Array or string.');
}
/** Deterministic RFC 8785 JCS SHA-256 over a Croissant descriptor via `src/ohgeCrypto.ts`. */
export function computeCroissantDescriptorSha256(descriptor: unknown): string { return sha256Utf8Hex(canonicalizeJson(descriptor)); }

/** Derives quantitative `rai:dataBiases` strictly from manifest statistics plus sanitized caller statements. */
export function deriveManifestDataBiases(manifest: M89ShardManifest = M89_SHARD_MANIFEST, callerBiases?: readonly string[]): readonly string[] {
  const out: string[] = [];
  const scopeEntries = manifest.byScope ? Object.entries(manifest.byScope).filter(([, c]) => typeof c === 'number' && Number.isFinite(c) && c > 0) : [];
  if (scopeEntries.length > 0) {
    scopeEntries.sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
    const total = scopeEntries.reduce((acc, [, c]) => acc + c, 0);
    const [[topScope, topCount], [minScope, minCount]] = [scopeEntries[0], scopeEntries[scopeEntries.length - 1]];
    out.push(`Regional sampling skew across ${scopeEntries.length} world scopes (${total} rows): ${topScope} accounts for ${topCount} rows (${((topCount / total) * 100).toFixed(1)}%) versus ${minScope} with ${minCount} rows (${((minCount / total) * 100).toFixed(1)}%).`);
  }
  const epochEntries = Object.entries(manifest.byEpoch).filter(([, c]) => typeof c === 'number' && Number.isFinite(c) && c > 0);
  if (epochEntries.length > 0) {
    epochEntries.sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
    const [[topEpoch, topCount], [minEpoch, minCount]] = [epochEntries[0], epochEntries[epochEntries.length - 1]];
    out.push(`Temporal epoch skew across ${epochEntries.length} epochs: peak ${topEpoch} (${topCount} rows) versus minimum ${minEpoch} (${minCount} rows).`);
  }
  const quarantined = manifest.shards.reduce((acc, s) => acc + s.kdeQuarantinedRows, 0);
  const diaspora = manifest.shards.reduce((acc, s) => acc + s.diasporaRows, 0);
  out.push(`Reference basis and quarantine composition: Track A ${manifest.trackA.totalRows} rows vs Track B ${manifest.trackB.totalRows} rows; ${manifest.openPca25SiteAnchors ?? 0} OpenPCA-25 vs ${manifest.legacyG25SiteAnchors ?? 0} segregated legacy G25 site anchors; ${quarantined} KDE-quarantined rows and ${diaspora} diaspora-flagged rows excluded from spatial Kriging.`);
  for (const extra of sanitizeStringArray(callerBiases, 'dataBiases', CROISSANT_RAI_CONSTANTS.maxCallerBiases)) out.push(extra);
  return Object.freeze(out);
}

function parseFilterSet(raw: readonly string[] | undefined, valid: ReadonlySet<string>, label: string): Set<string> | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length === 0) throw new RangeError(`${label} must be a non-empty array.`);
  for (const item of raw) if (!valid.has(item)) throw new RangeError(`Unsupported ${label} value "${typeof item === 'string' ? item : typeof item}".`);
  return new Set(raw);
}
function selectShards(manifest: M89ShardManifest, input: CompileCroissantRaiInput): readonly M89ShardManifestEntry[] {
  const epochSet = parseFilterSet(input.epochs, VALID_EPOCHS, 'epochs');
  const scopeSet = parseFilterSet(input.worldScopes, VALID_SCOPES, 'worldScopes');
  const trackSet = parseFilterSet(input.tracks, VALID_TRACKS, 'tracks');
  const maxShards = input.maxShards ?? CROISSANT_RAI_CONSTANTS.maxShards;
  if (!Number.isInteger(maxShards) || maxShards < 1 || maxShards > CROISSANT_RAI_CONSTANTS.maxShards) throw new RangeError(`maxShards must be an integer in 1..${CROISSANT_RAI_CONSTANTS.maxShards}.`);
  const filtered = manifest.shards.filter(s => (!epochSet || epochSet.has(s.epoch)) && (!scopeSet || scopeSet.has(s.worldScope)) && (!trackSet || trackSet.has(s.track))).slice(0, maxShards);
  if (filtered.length === 0) throw new RangeError('Shard filters matched zero shards.');
  return filtered;
}

type FieldTuple = readonly [col: string, desc: string, dataType: CroissantDataType, refTarget?: string, repeated?: boolean];
const BASIS_FIELDS: readonly FieldTuple[] = [
  ['basis_id', 'Canonical 25D coordinate reference basis ID.', 'sc:Text'], ['basis_sha256', 'SHA-256 of frozen Gram SVD eigenvectors.', 'sc:Text'],
  ['sample_count', 'KING-pruned unrelated WGS individuals.', 'sc:Integer'], ['snp_count', 'LD-pruned 1240K autosomal SNP count.', 'sc:Integer'],
  ['dimensions', 'Principal component dimensionality (K=25).', 'sc:Integer'], ['scale_mode', 'Coordinate scaling convention.', 'sc:Text'],
];
const SHARD_FIELDS: readonly FieldTuple[] = [
  ['shard_id', 'Unique .ohge v2 shard path ID.', 'sc:Text'], ['file_id', 'Corresponding cr:FileObject @id.', 'sc:Text'],
  ['basis_id', 'FK to 25D coordinate reference basis.', 'sc:Text', 'rs/basis/basis_id'], ['track', 'Corpus track (track_a or track_b).', 'sc:Text'],
  ['epoch', 'Archaeogenetic temporal epoch.', 'sc:Text'], ['world_scope', 'Regional world scope ID.', 'sc:Text'],
  ['rows', 'Pooled cohort or burial row count.', 'sc:Integer'], ['individuals', 'Unique individual count in shard.', 'sc:Integer'],
  ['effective_n', 'Effective sample size.', 'sc:Float'], ['sha256_file', 'SHA-256 hex digest of compressed .ohge file.', 'sc:Text'],
];
const COHORT_FIELDS: readonly FieldTuple[] = [
  ['cohort_id', 'Unique cohort or burial ID.', 'sc:Text'], ['shard_id', 'FK to owning shard in rs/shards.', 'sc:Text', 'rs/shards/shard_id'],
  ['basis_id', 'FK to projection basis in rs/basis.', 'sc:Text', 'rs/basis/basis_id'], ['epoch', 'Temporal epoch classification.', 'sc:Text'],
  ['world_scope', 'Geographic world scope.', 'sc:Text'], ['latitude', 'WGS84 latitude (deg).', 'sc:Float'],
  ['longitude', 'WGS84 longitude (deg).', 'sc:Float'], ['date_bp', 'Radiocarbon or contextual midpoint (years BP).', 'sc:Float'],
  ['sample_size', 'Pooled individual sample count.', 'sc:Integer'], ['openpca25_vector', '25D OpenPCA-25 coordinate vector.', 'sc:Float', undefined, true],
  ['primary_doi', 'Crossref-verified primary DOI URL.', 'sc:URL'], ['exclude_from_kde', 'True when quarantined from spatial Kriging.', 'sc:Boolean'],
];

function buildFields(prefix: string, specs: readonly FieldTuple[], fileSetId?: string): CroissantField[] {
  return specs.map(([col, desc, dataType, refTarget, repeated]) => ({
    '@type': 'cr:Field', '@id': `${prefix}/${col}`, name: col, description: desc, dataType,
    ...(repeated ? { repeated: true } : {}),
    ...(fileSetId ? { source: { fileSet: { '@id': fileSetId }, extract: { column: col } } } : {}),
    ...(refTarget ? { references: { field: { '@id': refTarget } } } : {}),
  }));
}

/** Compiles an OHGE OpenPCA-25 shard catalog into a W3C JSON-LD 1.1 MLCommons Croissant v1.0 + RAI descriptor. */
export function compileCroissantRaiDescriptor(input: CompileCroissantRaiInput = {}): CroissantRaiCompileResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('compileCroissantRaiDescriptor requires an options object.');
  const manifest = input.manifest ?? M89_SHARD_MANIFEST;
  const shards = selectShards(manifest, input);
  const rawBase = input.baseUrl === undefined ? CROISSANT_DEFAULT_BASE_URL : assertCleanHttpsUrl('baseUrl', input.baseUrl);
  const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const name = input.name === undefined ? 'open-human-genetics-engine OpenPCA-25 M89 Shard Catalog' : assertCleanText('name', input.name, 256);
  const description = input.description === undefined
    ? `Apache-2.0 ML-ready population genetics OpenPCA-25 .ohge v2 columnar shard catalog (${shards.length} shards, ${manifest.combinedUniqueDois} peer-reviewed DOIs).`
    : assertCleanText('description', input.description);
  const url = input.url === undefined ? G25_ENGINE_MANIFEST.targetRepositoryUrl : assertCleanHttpsUrl('url', input.url);
  const version = input.version === undefined ? G25_ENGINE_MANIFEST.version : assertCleanText('version', input.version, 64);
  const { generatedAtUtc: datePublished } = normalizeProvenanceTimestamp(input.datePublished);

  const mkFile = (id: string, nm: string, desc: string, cu: string, fmt: string, sha: string, sz?: number): CroissantFileObject => ({
    '@type': 'cr:FileObject', '@id': id, name: nm, description: desc, contentUrl: cu, encodingFormat: fmt, sha256: sha,
    ...(sz !== undefined && Number.isInteger(sz) && sz >= 0 ? { contentSize: `${z0(sz)} B` } : {}),
  });
  const distribution: CroissantDistributionItem[] = [mkFile('file/shared-dict', manifest.sharedDict.shardPath, 'Shared compressed string dictionary for M89 .ohge v2 columnar shards.', `${normalizedBase}${manifest.sharedDict.shardPath}`, CROISSANT_OHGE_V2_MEDIA_TYPE, manifest.sharedDict.sha256File, manifest.sharedDict.ohgeFileBytes)];
  const seenFileIds = new Set<string>(['file/shared-dict', 'fileset/m89-ohge-v2']);
  const shardFileRefs: { readonly '@id': string }[] = [];
  for (const s of shards) {
    const fid = `file/${s.shardPath}`;
    if (seenFileIds.has(fid)) throw new RangeError(`Duplicate shard file @id "${fid}".`);
    seenFileIds.add(fid); shardFileRefs.push({ '@id': fid });
    distribution.push(mkFile(fid, s.shardPath, `${s.track} ${s.epoch} ${s.worldScope} (${s.rows} rows, ${s.individuals} individuals, ${s.basisKind})`, `${normalizedBase}${s.shardPath}`, CROISSANT_OHGE_V2_MEDIA_TYPE, s.sha256File, s.ohgeFileBytes));
  }
  if (input.extraFiles !== undefined) {
    if (!Array.isArray(input.extraFiles) || input.extraFiles.length > CROISSANT_RAI_CONSTANTS.maxExtraFiles) throw new RangeError(`extraFiles must contain at most ${CROISSANT_RAI_CONSTANTS.maxExtraFiles} entries.`);
    for (let i = 0; i < input.extraFiles.length; i++) {
      const ef = input.extraFiles[i];
      if (!ef || typeof ef !== 'object') throw new RangeError(`extraFiles[${i}] must be an object.`);
      const fid = assertCleanText(`extraFiles[${i}].id`, ef.id, 128);
      if (!ID_RE.test(fid) || seenFileIds.has(fid)) throw new RangeError(`Invalid or duplicate extraFiles[${i}].id "${fid}".`);
      seenFileIds.add(fid);
      const digest = ef.bytes !== undefined ? computeFileObjectSha256(ef.bytes) : ef.utf8Content !== undefined ? computeFileObjectSha256(ef.utf8Content) : (typeof ef.sha256 === 'string' && SHA256_RE.test(ef.sha256) ? ef.sha256 : null);
      if (!digest) throw new RangeError(`extraFiles[${i}] requires bytes, utf8Content, or valid 64-hex sha256.`);
      const sz = ef.bytes !== undefined ? ef.bytes.byteLength : ef.utf8Content !== undefined ? utf8ByteLength(ef.utf8Content) : ef.contentSize;
      distribution.push(mkFile(fid, assertCleanText(`extraFiles[${i}].name`, ef.name, 128), assertCleanText(`extraFiles[${i}].description`, ef.description), assertCleanHttpsUrl(`extraFiles[${i}].contentUrl`, ef.contentUrl), assertCleanText(`extraFiles[${i}].encodingFormat`, ef.encodingFormat, 128), digest, sz));
    }
  }
  const fileObjectCount = distribution.length;
  distribution.push({ '@type': 'cr:FileSet', '@id': 'fileset/m89-ohge-v2', name: 'm89_ohge_v2_shards', description: `All ${shards.length} selected M89 .ohge v2 columnar shard files.`, containedIn: shardFileRefs, encodingFormat: CROISSANT_OHGE_V2_MEDIA_TYPE, includes: '*.ohge' });
  const basis = manifest.openPca25Basis, openBasisId = basis?.paneReferencePanelId ?? 'openpca25_1kgp_hgdp_sgdp_v1';
  const mapBasisId = (s: M89ShardManifestEntry): string => (s.basisKind === 'open_pane_25d' ? openBasisId : s.basisKind);
  const basisRows: Record<string, string | number | boolean>[] = [], seenBasis = new Set<string>();
  for (const s of shards) {
    const bid = mapBasisId(s); if (seenBasis.has(bid)) continue; seenBasis.add(bid);
    basisRows.push(s.basisKind === 'open_pane_25d'
      ? { basis_id: bid, basis_sha256: basis?.paneBasisSha256 ?? '0'.repeat(64), sample_count: z0(basis?.paneSampleCount ?? 2247), snp_count: z0(basis?.snpCount ?? 250856), dimensions: z0(basis?.dimensions ?? 25), scale_mode: basis?.paneScaleMode ?? 'unit_sum_rms_normalized' }
      : { basis_id: bid, basis_sha256: 'none_segregated_non_openpca25_basis', sample_count: 0, snp_count: 0, dimensions: z0(s.vectorDims), scale_mode: `segregated_${s.basisKind}` });
  }
  basisRows.sort((a, b) => cmpStr(String(a.basis_id), String(b.basis_id)));
  const recordSet: CroissantRecordSet[] = [
    { '@type': 'cr:RecordSet', '@id': 'rs/basis', name: 'openpca25_reference_basis', description: 'Segregated 25D coordinate reference basis metadata (OpenPCA-25 vs legacy bases).', key: [{ '@id': 'rs/basis/basis_id' }], field: buildFields('rs/basis', BASIS_FIELDS), data: basisRows },
    { '@type': 'cr:RecordSet', '@id': 'rs/shards', name: 'm89_shard_catalog', description: 'Per-shard manifest index with integrity digests, counts, and foreign key to rs/basis.', key: [{ '@id': 'rs/shards/shard_id' }], field: buildFields('rs/shards', SHARD_FIELDS), data: shards.map(s => ({ shard_id: s.shardPath, file_id: `file/${s.shardPath}`, basis_id: mapBasisId(s), track: s.track, epoch: s.epoch, world_scope: s.worldScope, rows: z0(s.rows), individuals: z0(s.individuals), effective_n: z0(s.effectiveN), sha256_file: s.sha256File })) },
    { '@type': 'cr:RecordSet', '@id': 'rs/cohorts', name: 'm89_openpca25_cohorts', description: 'Columnar .ohge v2 ancient and modern population cohort records linked to rs/shards and rs/basis.', key: [{ '@id': 'rs/cohorts/cohort_id' }], field: buildFields('rs/cohorts', COHORT_FIELDS, 'fileset/m89-ohge-v2') },
  ];
  const dataBiases = deriveManifestDataBiases(manifest, input.dataBiases);
  const dataLimitations = Object.freeze(['Research and educational population-genetics reference dataset only; never a clinical diagnostic or individual ancestry certificate.', 'Ancient DNA preservation, capture-array ascertainment, and archaeological excavation density vary strongly across climates and eras.', ...sanitizeStringArray(input.dataLimitations, 'dataLimitations', CROISSANT_RAI_CONSTANTS.maxLimitations)]);
  const dataUseCases = Object.freeze(['Reproducible client-side OpenPCA-25 population-genetics modeling, spatial Kriging cartography, and ML dataset auditing.', 'Benchmarking ancient and modern ancestry solvers with verifiable SHA-256 shard integrity and peer-reviewed DOI provenance.', ...sanitizeStringArray(input.dataUseCases, 'dataUseCases', CROISSANT_RAI_CONSTANTS.maxUseCases)]);
  const descriptor: CroissantRaiDescriptor = deepFreezeValue({
    '@context': CROISSANT_JSONLD_CONTEXT, '@type': 'sc:Dataset', conformsTo: [CROISSANT_SPEC_URL, CROISSANT_RAI_SPEC_URL] as const,
    name, description, url, version, license: CROISSANT_APACHE2_LICENSE_URL, datePublished, isLiveDataset: false as const,
    citeAs: `Cam Immesoete (${datePublished.slice(0, 4)}). open-human-genetics-engine v${version} OpenPCA-25 M89 Shard Catalog. ${url}`,
    distribution, recordSet,
    'rai:dataCollection': 'Aggregated strictly from open peer-reviewed archaeogenetics releases (AADR v66.p1, Poseidon community archives, Edmond CC0/CC-BY matrices, EBI ENA BAM pileups, Zenodo, and Figshare) with zero preprints and zero embargoed DOIs.',
    'rai:dataCollectionType': 'Secondary aggregation of peer-reviewed open ancient and modern human population genetics data',
    'rai:dataPreprocessingProtocol': [
      'Project diploid and pseudohaploid genotypes onto the frozen Apache-2.0 OpenPCA-25 basis (2,247 KING-pruned 1000G+HGDP+SGDP WGS x 250,856 LD-pruned 1240K SNPs, exact double-precision Gram SVD K=25).',
      'Pool site-epoch strata into zero-embargo 3-tier anchors, quarantine n<3/outlier/diaspora rows from KDE surfaces, and encode into deterministic CRC-32/SHA-256 verified .ohge v2 shards.',
    ],
    'rai:dataBiases': dataBiases, 'rai:dataLimitations': dataLimitations, 'rai:dataUseCases': dataUseCases,
    'rai:dataSocialImpact': 'Intended strictly for open scientific education and reproducible archaeogenetics; must not be used for clinical diagnosis, discrimination, or genetic essentialism.',
    'rai:personalSensitiveInformation': 'Contains zero living PII and zero raw individual genomes; only pooled public peer-reviewed reference statistics and anonymized archaeological burial metadata.',
  });
  const descriptorSha256 = computeCroissantDescriptorSha256(descriptor);
  const check = validateCroissantRaiDescriptor(descriptor, { expectedSha256: descriptorSha256 });
  if (!check.valid) throw new Error(`Internal Croissant self-validation failed: ${check.errors.join('; ')}`);
  return deepFreezeValue({
    descriptor, descriptorSha256, guard: CROISSANT_RAI_GUARD,
    summary: {
      shardCount: shards.length, fileObjectCount, recordSetCount: recordSet.length,
      fieldCount: check.fieldCount, foreignKeyCount: check.foreignKeyCount, dataBiasCount: dataBiases.length,
      totalRows: z0(shards.reduce((acc, s) => acc + s.rows, 0)), totalIndividuals: z0(shards.reduce((acc, s) => acc + s.individuals, 0)),
    },
  });
}

function scanObjectSafety(value: unknown, errors: string[], seen: Set<object>, depth: number): void {
  if (depth > CROISSANT_RAI_CONSTANTS.maxValidationDepth) { errors.push('Descriptor exceeds max nesting depth.'); return; }
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) errors.push('Descriptor contains non-finite number.'); return; }
  if (typeof value === 'string') { if (!isProvenanceSafeText(value)) errors.push('Descriptor contains control characters or sensitive provenance material (path/email/secret).'); return; }
  if (typeof value !== 'object') { errors.push(`Descriptor contains unsupported non-JSON value type "${typeof value}".`); return; }
  if (seen.has(value)) { errors.push('Descriptor contains cyclic object reference.'); return; }
  seen.add(value);
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) scanObjectSafety(value[i], errors, seen, depth + 1); }
  else {
    for (const k of Object.getOwnPropertyNames(value)) {
      if (FORBIDDEN_KEYS.has(k)) { errors.push(`Forbidden prototype key "${k}".`); continue; }
      if (!isProvenanceSafeText(k)) errors.push('Descriptor contains sensitive provenance material in object key.');
      scanObjectSafety((value as Record<string, unknown>)[k], errors, seen, depth + 1);
    }
  }
  seen.delete(value);
}

/** Zero-throw offline structural & semantic validator for MLCommons Croissant v1.0 + RAI v1.0 JSON-LD descriptors. */
export function validateCroissantRaiDescriptor(doc: unknown, options: ValidateCroissantOptions = {}): ValidateCroissantRaiResult {
  const errors: string[] = [];
  let fileObjectCount = 0, recordSetCount = 0, fieldCount = 0, foreignKeyCount = 0, verifiedSha256 = false;
  const finish = (): ValidateCroissantRaiResult => deepFreezeValue({ valid: errors.length === 0, verifiedSha256, fileObjectCount, recordSetCount, fieldCount, foreignKeyCount, errors, guard: CROISSANT_RAI_GUARD });
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) { errors.push('Descriptor must be a plain JSON-LD object.'); return finish(); }
  scanObjectSafety(doc, errors, new Set<object>(), 0);
  if (errors.some(e => e.includes('cyclic') || e.includes('depth') || e.includes('prototype'))) return finish();

  const d = doc as Record<string, unknown>, ctx = d['@context'] as Record<string, unknown> | undefined;
  if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx) || ctx['@vocab'] !== 'https://schema.org/' || ctx.cr !== 'http://mlcommons.org/croissant/' || ctx.rai !== 'http://mlcommons.org/croissant/RAI/' || ctx.sc !== 'https://schema.org/') errors.push('Invalid or incomplete Croissant/RAI JSON-LD 1.1 @context.');
  if (d['@type'] !== 'sc:Dataset') errors.push('Descriptor @type must be "sc:Dataset".');
  const conf = Array.isArray(d.conformsTo) ? d.conformsTo : [d.conformsTo];
  if (!conf.includes(CROISSANT_SPEC_URL)) errors.push(`conformsTo missing Croissant v1.0 (${CROISSANT_SPEC_URL}).`);
  if (!conf.includes(CROISSANT_RAI_SPEC_URL)) errors.push(`conformsTo missing Croissant RAI v1.0 (${CROISSANT_RAI_SPEC_URL}).`);
  for (const req of ['name', 'description', 'version', 'citeAs', 'rai:dataCollection', 'rai:dataCollectionType', 'rai:dataSocialImpact', 'rai:personalSensitiveInformation'] as const) if (!isSafeString(d[req], 1024)) errors.push(`Missing or invalid required string property "${req}".`);
  if (!isSafeString(d.url, 512) || !HTTPS_URL_RE.test(d.url)) errors.push('url must be a valid https:// URL.');
  if (!isSafeString(d.license, 512) || !HTTPS_URL_RE.test(d.license)) errors.push('license must be a valid https:// URL.');
  if (typeof d.datePublished !== 'string' || Number.isNaN(Date.parse(d.datePublished))) errors.push('datePublished must be a valid ISO-8601 date.');
  for (const arrKey of ['rai:dataPreprocessingProtocol', 'rai:dataBiases', 'rai:dataLimitations', 'rai:dataUseCases'] as const) { const arr = d[arrKey]; if (!Array.isArray(arr) || arr.length === 0 || !arr.every(x => isSafeString(x, 1024))) errors.push(`${arrKey} must be a non-empty array of safe strings.`); }
  const fileIds = new Set<string>(), fileSetIds = new Set<string>(), pendingFileSets: { idx: number; containedIn: unknown }[] = [];
  if (!Array.isArray(d.distribution) || d.distribution.length === 0) errors.push('distribution must be a non-empty array of cr:FileObject/cr:FileSet entries.');
  else {
    for (let i = 0; i < d.distribution.length; i++) {
      const f = d.distribution[i] as Record<string, unknown>;
      if (!f || typeof f !== 'object' || (f['@type'] !== 'cr:FileObject' && f['@type'] !== 'cr:FileSet')) { errors.push(`distribution[${i}] must have @type "cr:FileObject" or "cr:FileSet".`); continue; }
      const fid = f['@id'];
      if (!isSafeString(fid, 128) || !ID_RE.test(fid)) errors.push(`distribution[${i}].@id invalid.`);
      else if (fileIds.has(fid) || fileSetIds.has(fid)) errors.push(`Duplicate distribution @id "${fid}".`);
      else if (f['@type'] === 'cr:FileObject') fileIds.add(fid); else fileSetIds.add(fid);
      if (!isSafeString(f.name, 256)) errors.push(`distribution[${i}].name invalid.`);
      if (!isSafeString(f.encodingFormat, 128)) errors.push(`distribution[${i}].encodingFormat invalid.`);
      if (f['@type'] === 'cr:FileObject') {
        fileObjectCount++;
        if (!isSafeString(f.contentUrl, 512) || !HTTPS_URL_RE.test(f.contentUrl)) errors.push(`distribution[${i}].contentUrl must be https://.`);
        if (typeof f.sha256 !== 'string' || !SHA256_RE.test(f.sha256)) errors.push(`distribution[${i}].sha256 must be 64 lowercase hex.`);
      } else { if (!isSafeString(f.includes, 128)) errors.push(`distribution[${i}].includes invalid.`); pendingFileSets.push({ idx: i, containedIn: f.containedIn }); }
    }
    if (fileObjectCount === 0) errors.push('distribution must contain at least one cr:FileObject.');
    for (const fsItem of pendingFileSets) {
      const refs = Array.isArray(fsItem.containedIn) ? fsItem.containedIn : [fsItem.containedIn];
      if (refs.length === 0 || !refs.every(r => r && typeof r === 'object' && typeof (r as Record<string, unknown>)['@id'] === 'string' && fileIds.has((r as Record<string, unknown>)['@id'] as string))) errors.push(`distribution[${fsItem.idx}].containedIn must reference existing cr:FileObject @id entries.`);
    }
  }
  const allFieldOwner = new Map<string, string>(), pendingFks: { fromRs: string; fromField: string; targetField: string }[] = [];
  if (!Array.isArray(d.recordSet) || d.recordSet.length === 0) errors.push('recordSet must be a non-empty array of cr:RecordSet entries.');
  else {
    const rsIds = new Set<string>(); recordSetCount = d.recordSet.length;
    for (let i = 0; i < d.recordSet.length; i++) {
      const rs = d.recordSet[i] as Record<string, unknown>;
      if (!rs || typeof rs !== 'object' || rs['@type'] !== 'cr:RecordSet') { errors.push(`recordSet[${i}] must have @type "cr:RecordSet".`); continue; }
      const rsId = rs['@id'];
      if (!isSafeString(rsId, 128) || !ID_RE.test(rsId) || rsIds.has(rsId)) { errors.push(`recordSet[${i}].@id invalid or duplicate.`); continue; }
      rsIds.add(rsId);
      const localFields = new Set<string>();
      if (!Array.isArray(rs.field) || rs.field.length === 0) { errors.push(`recordSet[${i}].field must be non-empty.`); continue; }
      for (let j = 0; j < rs.field.length; j++) {
        const fld = rs.field[j] as Record<string, unknown>; fieldCount++;
        if (!fld || typeof fld !== 'object' || fld['@type'] !== 'cr:Field') { errors.push(`recordSet[${i}].field[${j}] must have @type "cr:Field".`); continue; }
        const flId = fld['@id'];
        if (!isSafeString(flId, 128) || !ID_RE.test(flId) || allFieldOwner.has(flId)) { errors.push(`Field @id invalid or duplicate in ${rsId}.`); continue; }
        allFieldOwner.set(flId, rsId); localFields.add(flId);
        if (typeof fld.dataType !== 'string' || !SUPPORTED_DATA_TYPES.has(fld.dataType)) errors.push(`Unsupported dataType "${typeof fld.dataType === 'string' ? fld.dataType : typeof fld.dataType}" on ${flId}.`);
        const src = fld.source as Record<string, unknown> | undefined;
        if (src !== undefined) {
          const fo = src?.fileObject as Record<string, unknown> | undefined, fsRef = src?.fileSet as Record<string, unknown> | undefined, ex = src?.extract as Record<string, unknown> | undefined;
          const hasFo = fo !== undefined, hasFs = fsRef !== undefined;
          if (hasFo === hasFs || (hasFo && (!fo || typeof fo['@id'] !== 'string' || !fileIds.has(fo['@id']))) || (hasFs && (!fsRef || typeof fsRef['@id'] !== 'string' || !fileSetIds.has(fsRef['@id'])))) errors.push(`Dangling source.fileObject/fileSet reference on ${flId}.`);
          if (!ex || !isSafeString(ex.column, 128)) errors.push(`Invalid source.extract.column on ${flId}.`);
        }
        const ref = fld.references as Record<string, unknown> | undefined;
        if (ref !== undefined) { const rf = ref?.field as Record<string, unknown> | undefined; if (!rf || typeof rf['@id'] !== 'string') errors.push(`Malformed references.field on ${flId}.`); else pendingFks.push({ fromRs: rsId, fromField: flId, targetField: rf['@id'] }); }
      }
      if (rs.data !== undefined && (!Array.isArray(rs.data) || !rs.data.every(row => row && typeof row === 'object' && !Array.isArray(row)))) errors.push(`recordSet[${i}].data must be an array of plain row objects.`);
      if (!Array.isArray(rs.key) || rs.key.length === 0) errors.push(`recordSet[${i}].key must be a non-empty array of local field references.`);
      else for (const k of rs.key as Record<string, unknown>[]) if (!k || typeof k['@id'] !== 'string' || !localFields.has(k['@id'])) errors.push(`Dangling key reference in ${rsId}.`);
    }
    for (const fk of pendingFks) {
      const targetRs = allFieldOwner.get(fk.targetField);
      if (!targetRs) errors.push(`Dangling foreign key references target "${fk.targetField}" from ${fk.fromField}.`);
      else if (targetRs === fk.fromRs) errors.push(`Self-referencing foreign key on ${fk.fromField} within ${fk.fromRs}.`);
      else foreignKeyCount++;
    }
  }
  if (options !== undefined && (options === null || typeof options !== 'object' || Array.isArray(options))) {
    errors.push('options must be a plain object.');
  } else if (options?.expectedSha256 !== undefined) {
    if (typeof options.expectedSha256 !== 'string' || !SHA256_RE.test(options.expectedSha256)) errors.push('expectedSha256 must be 64 lowercase hex.');
    else { try { const actual = computeCroissantDescriptorSha256(doc); verifiedSha256 = actual === options.expectedSha256; if (!verifiedSha256) errors.push(`Descriptor SHA-256 mismatch: expected ${options.expectedSha256}, computed ${actual}.`); } catch (err) { errors.push(`Failed to canonicalize/hash descriptor: ${err instanceof Error ? err.message : String(err)}`); } }
  }
  return finish();
}
