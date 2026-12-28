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
