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
