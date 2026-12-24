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
