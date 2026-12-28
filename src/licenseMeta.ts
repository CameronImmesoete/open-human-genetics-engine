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
