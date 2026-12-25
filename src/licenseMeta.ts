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
