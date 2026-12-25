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
