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
const LICENSE_META_Z64 =
  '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';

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
