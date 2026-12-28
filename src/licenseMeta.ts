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

const LICENSE_META_MAX_INFLATED_BYTES = 36864 as const;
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
