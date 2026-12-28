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
