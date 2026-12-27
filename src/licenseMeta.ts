/** Commercial-safe SPDX DatasetLicenseMeta registry (`./license-meta`, 0 B eager FLJS). */
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

export const COMMERCIAL_SAFE_SPDX_IDS = ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'CC0-1.0', 'CC-BY-4.0'] as const;
export type CommercialSafeSpdxId = (typeof COMMERCIAL_SAFE_SPDX_IDS)[number];
export const COMMERCIAL_SAFE_SPDX_ALLOWLIST: ReadonlySet<string> = new Set<string>(COMMERCIAL_SAFE_SPDX_IDS);

export type CanonicalDatasetId =
  | 'datasets'
  | 'extendedCorpus'
  | 'mtdnaBaselines'
  | 'prehistoricAtlas'
  | 'rsidExplorer'
  | 'phylotreeAuditor'
  | 'openBasisPane'
  | 'frameMigration'
  | 'sexBiasedMobility';

export type SupplementaryDatasetId =
  | 'worldGeo'
  | 'epochDensity'
  | 'alternativeModernEras'
  | 'historicalFiguresExtended'
  | 'traitsCatalog';

export type M64DatasetId =
  | 'm64OhgeFormatCodec'
  | 'm64TrackACalibratedG25'
  | 'm64TrackBAadrCore'
  | 'm64TrackBPoseidonAndPrimaryCcBy'
  | 'm64EarlyModernCorpus'
  | 'm64PrehistoricExpansion';

export type Studio1213CanonicalDatasetId =
  | 'ancientPathogens'
  | 'geneLanguageEntropy'
  | 'ghostAncestors'
  | 'paleodietCnv'
  | 'recombinationAtlas'
  | 'pangenomeBias'
  | 'domesticateComigration'
  | 'adnaTaphonomy';

export type LanguageAtlasDatasetId = 'languageAtlas';

export type GenUiDatasetId = 'genuiRuntime';

export type Studio14CanonicalDatasetId =
  | 'argTreeExplorer'
  | 'archaicDeserts'
  | 'selectionSvLab';

export type MultiComponentAffinityDatasetId = 'multiComponentAffinity';

export type M73DatasetId = 'ohgeV2Codec' | 'm73PhaseBShards';

export type M89DatasetId = 'm89Wave3aShards';

export type V310DatasetId =
  | 'hervKPhylogeny'
  | 'imputationBiasLab'
  | 'multiAncestryFinemap'
  | 'radiocarbonReservoirBayes'
  | 'trackBProcrustes';

export type V320DatasetId =
  | 'centromereHorDynamics'
  | 'xparDosageEvolution'
  | 'mitonuclearDisequilibrium'
  | 'rohEndogamyLab'
  | 'pcaMissingnessLab'
  | 'qpadmFdrSslAuditor';

export type V330DatasetId =
  | 'structuredCoalescentIicr'
  | 'adnaCaptureBias';

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId
  | Studio14CanonicalDatasetId
  | MultiComponentAffinityDatasetId
  | M73DatasetId
  | M89DatasetId
  | V310DatasetId
  | V320DatasetId
  | V330DatasetId;

export interface DatasetLicenseMeta {
  readonly datasetId: DatasetId;
  readonly title: string;
  readonly spdx: CommercialSafeSpdxId;
  readonly commercialSafe: boolean;
  readonly attribution: string;
  readonly sourceUrl: string;
  readonly version: string;
  readonly primaryDois: readonly string[];
  readonly subpaths: readonly string[];
}

const FORBIDDEN_LICENSE_RE =
  /(?:\bCC[\s-]+BY[\s-]+NC\b|\bCC[\s-]+BY[\s-]+NC\d|\bCC[\s-]+BY[\s-]+SA\b|\bCC[\s-]+BY[\s-]+SA\d|\bBY[\s-]+SA\b|\bNC[\s-]+(?:SA|ND)\b|\b(?:A|L)?GPL(?:[-.\s]?v?\d|\b)|\b(?:MPL|EPL|EUPL|SSPL|BSL)(?:[-.\s]?v?\d|\b)|\bODbL\b|\bUNLICENSED\b|\bALL[\s-]+RIGHTS[\s-]+RESERVED\b|\bPROPRIETARY\b|\bNON[\s-]?COMMERCIAL\b)/i;
const VALID_DOI_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/;
const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const VALID_HTTPS_URL_RE =
  /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+(?::\d{1,5})?(?:\/[^\s]*)?$/;

export function isCommercialSafeSpdx(spdx: string): spdx is CommercialSafeSpdxId {
  return typeof spdx === 'string' && spdx.length > 0 && !FORBIDDEN_LICENSE_RE.test(spdx) && COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(spdx);
}

export function isForbiddenLicenseSpdx(spdx: string): boolean {
  return typeof spdx !== 'string' || FORBIDDEN_LICENSE_RE.test(spdx);
}

export function validateDatasetLicenseMeta(meta: DatasetLicenseMeta): readonly string[] {
  const issues: string[] = [];
  if (!meta || typeof meta !== 'object') return ['Metadata record must be an object'];
  if (!meta.datasetId) issues.push('Missing datasetId');
  if (!meta.title || meta.title.trim().length === 0) issues.push(`${meta.datasetId}: missing title`);
  if (!isCommercialSafeSpdx(meta.spdx)) issues.push(`${meta.datasetId}: SPDX "${String(meta.spdx)}" is not in the commercial-safe allowlist`);
  if (meta.commercialSafe !== true) issues.push(`${meta.datasetId}: commercialSafe must be true`);
  if (!meta.attribution || meta.attribution.trim().length < 10) issues.push(`${meta.datasetId}: attribution must be a non-empty attribution string`);
  if (typeof meta.sourceUrl !== 'string' || !VALID_HTTPS_URL_RE.test(meta.sourceUrl)) issues.push(`${meta.datasetId}: sourceUrl must be a valid HTTPS URL`);
  if (!meta.version || meta.version.trim().length === 0) issues.push(`${meta.datasetId}: missing version`);
  if (!Array.isArray(meta.primaryDois)) {
    issues.push(`${meta.datasetId}: primaryDois must be an array`);
  } else {
    const req = (CANONICAL_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (STUDIO_12_13_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(meta.datasetId) || (STUDIO_14_DATASET_IDS as readonly string[]).includes(meta.datasetId);
    if (req && meta.primaryDois.length === 0) issues.push(`${meta.datasetId}: canonical dataset must include at least one verified DOI`);
    for (let i = 0; i < meta.primaryDois.length; i++) {
      if (!VALID_DOI_RE.test(meta.primaryDois[i])) issues.push(`${meta.datasetId}: malformed primary DOI "${meta.primaryDois[i]}"`);
      else if (PREPRINT_DOI_RE.test(meta.primaryDois[i])) issues.push(`${meta.datasetId}: unrefereed preprint DOI forbidden "${meta.primaryDois[i]}"`);
    }
  }
  return issues;
}

export function assertCommercialSafeLicenseMeta(meta: DatasetLicenseMeta): void {
  const issues = validateDatasetLicenseMeta(meta);
  if (issues.length > 0) throw new RangeError(`Invalid DatasetLicenseMeta: ${issues.join('; ')}`);
}

const LICENSE_META_MAX_INFLATED_BYTES = 32768 as const;
const LICENSE_META_Z64 = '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';

type RawMetaTuple = readonly [
  DatasetId,
  string,
  CommercialSafeSpdxId,
  string,
  string,
  string,
  readonly string[],
  readonly string[],
];

interface RawLicenseMetaBundle {
  readonly c: readonly RawMetaTuple[];
  readonly m: readonly RawMetaTuple[];
  readonly s: readonly RawMetaTuple[];
  readonly l: readonly RawMetaTuple[];
  readonly g: readonly RawMetaTuple[];
  readonly s14: readonly RawMetaTuple[];
  readonly m84: readonly RawMetaTuple[];
  readonly m73: readonly RawMetaTuple[];
  readonly m89: readonly RawMetaTuple[];
  readonly v31: readonly RawMetaTuple[];
  readonly v32: readonly RawMetaTuple[];
  readonly v33: readonly RawMetaTuple[];
}

const fr = Object.freeze;
const thawEntry = (t: RawMetaTuple): DatasetLicenseMeta => fr({
  datasetId: t[0], title: t[1], spdx: t[2], commercialSafe: true,
  attribution: t[3], sourceUrl: t[4], version: t[5],
  primaryDois: fr([...t[6]]), subpaths: fr([...t[7]]),
});
const B = JSON.parse(decodeUtf8Bytes(inflateRawBase64(LICENSE_META_Z64, LICENSE_META_MAX_INFLATED_BYTES))) as RawLicenseMetaBundle;
const th = (k: keyof RawLicenseMetaBundle): readonly DatasetLicenseMeta[] => fr(B[k].map(thawEntry));
const CORE_LICENSE_ENTRIES = th('c');
export const M64_LICENSE_ENTRIES = th('m');
export const STUDIO_12_13_LICENSE_ENTRIES = th('s');
export const LANGUAGE_ATLAS_LICENSE_ENTRIES = th('l');
export const GENUI_LICENSE_ENTRIES = th('g');
export const STUDIO_14_LICENSE_ENTRIES = th('s14');
export const MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES = th('m84');
export const M73_LICENSE_ENTRIES = th('m73');
export const M89_LICENSE_ENTRIES = th('m89');
export const V310_LICENSE_ENTRIES = th('v31');
export const V320_LICENSE_ENTRIES = th('v32');
export const V330_LICENSE_ENTRIES = th('v33');
const R: readonly DatasetLicenseMeta[] = fr([
  ...CORE_LICENSE_ENTRIES, ...M64_LICENSE_ENTRIES, ...STUDIO_12_13_LICENSE_ENTRIES, ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES, ...STUDIO_14_LICENSE_ENTRIES, ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES, ...M89_LICENSE_ENTRIES, ...V310_LICENSE_ENTRIES, ...V320_LICENSE_ENTRIES, ...V330_LICENSE_ENTRIES,
]);
const ids = <T extends DatasetId>(l: readonly DatasetLicenseMeta[]): readonly T[] => fr(l.map(e => e.datasetId as T));
export const V330_DATASET_IDS = ids<V330DatasetId>(V330_LICENSE_ENTRIES);
export const V320_DATASET_IDS = ids<V320DatasetId>(V320_LICENSE_ENTRIES);
export const V310_DATASET_IDS = ids<V310DatasetId>(V310_LICENSE_ENTRIES);
export const M89_DATASET_IDS = ids<M89DatasetId>(M89_LICENSE_ENTRIES);
export const M73_DATASET_IDS = ids<M73DatasetId>(M73_LICENSE_ENTRIES);
export const STUDIO_14_DATASET_IDS = ids<Studio14CanonicalDatasetId>(STUDIO_14_LICENSE_ENTRIES);
export const GENUI_DATASET_IDS = ids<GenUiDatasetId>(GENUI_LICENSE_ENTRIES);
export const M64_DATASET_IDS = ids<M64DatasetId>(M64_LICENSE_ENTRIES);
export const STUDIO_12_13_DATASET_IDS = ids<Studio1213CanonicalDatasetId>(STUDIO_12_13_LICENSE_ENTRIES);
export const LANGUAGE_ATLAS_DATASET_IDS = ids<LanguageAtlasDatasetId>(LANGUAGE_ATLAS_LICENSE_ENTRIES);
export const DATASET_LICENSE_REGISTRY: Readonly<Record<DatasetId, DatasetLicenseMeta>> = (() => {
  const rec = Object.create(null) as Record<DatasetId, DatasetLicenseMeta>;
  for (let i = 0; i < R.length; i++) rec[R[i].datasetId] = R[i];
  return fr(rec);
})();
export const DATASET_LICENSE_LIST = R;
export const CANONICAL_DATASET_IDS: readonly CanonicalDatasetId[] = fr(['datasets', 'extendedCorpus', 'mtdnaBaselines', 'prehistoricAtlas', 'rsidExplorer', 'phylotreeAuditor', 'openBasisPane', 'frameMigration', 'sexBiasedMobility']);
export function getDatasetLicenseMeta(datasetId: DatasetId): DatasetLicenseMeta {
  if (typeof datasetId !== 'string' || !Object.hasOwn(DATASET_LICENSE_REGISTRY, datasetId)) throw new RangeError(`Unknown datasetId "${String(datasetId)}"`);
  return DATASET_LICENSE_REGISTRY[datasetId];
}
export function getDatasetLicenseMetaBySubpath(subpath: string): DatasetLicenseMeta | undefined {
  if (typeof subpath !== 'string' || !subpath) return undefined;
  for (let i = 0; i < R.length; i++) if (R[i].subpaths.includes(subpath)) return R[i];
  if (subpath.includes('..') || subpath.includes('\\')) return undefined;
  let best: DatasetLicenseMeta | undefined; let bestLen = -1;
  for (let i = 0; i < R.length; i++) for (const sp of R[i].subpaths) if (sp.endsWith('/*')) {
    const p = sp.slice(0, -1);
    if (subpath.startsWith(p) && subpath.length > p.length && p.length > bestLen) { bestLen = p.length; best = R[i]; }
  }
  return best;
}
