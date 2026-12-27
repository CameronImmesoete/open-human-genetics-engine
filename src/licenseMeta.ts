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
