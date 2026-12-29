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
