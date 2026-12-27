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
