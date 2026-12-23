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
