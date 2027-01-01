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

const EMB_DOI_RE = /^10\.1038\/s41586-026-10358-1$/i;
const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export function validateDatasetLicenseMeta(meta: DatasetLicenseMeta): readonly string[] {
  const issues: string[] = [];
  if (!meta || typeof meta !== 'object') return ['Metadata record must be an object'];
  const id = meta.datasetId;
  if (!str(id)) issues.push('Missing datasetId');
  if (!str(meta.title)) issues.push(`${id}: missing title`);
  if (!isCommercialSafeSpdx(meta.spdx)) issues.push(`${id}: SPDX "${String(meta.spdx)}" is not in the commercial-safe allowlist`);
  if (meta.commercialSafe !== true) issues.push(`${id}: commercialSafe must be true`);
  if (!str(meta.attribution) || meta.attribution.trim().length < 10) issues.push(`${id}: attribution must be a non-empty attribution string`);
  if (!str(meta.sourceUrl) || !VALID_HTTPS_URL_RE.test(meta.sourceUrl)) issues.push(`${id}: sourceUrl must be a valid HTTPS URL`);
  if (!str(meta.version)) issues.push(`${id}: missing version`);
  if (!Array.isArray(meta.primaryDois)) {
    issues.push(`${id}: primaryDois must be an array`);
  } else {
    const req = (CANONICAL_DATASET_IDS as readonly string[]).includes(id) || (STUDIO_12_13_DATASET_IDS as readonly string[]).includes(id) || (LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(id) || (STUDIO_14_DATASET_IDS as readonly string[]).includes(id);
    if (req && meta.primaryDois.length === 0) issues.push(`${id}: canonical dataset must include at least one verified DOI`);
    for (let i = 0; i < meta.primaryDois.length; i++) {
      const d = meta.primaryDois[i];
      if (!str(d) || !VALID_DOI_RE.test(d)) issues.push(`${id}: malformed primary DOI "${String(d)}"`);
      else if (PREPRINT_DOI_RE.test(d) || EMB_DOI_RE.test(d)) issues.push(`${id}: forbidden preprint or embargoed DOI "${d}"`);
    }
  }
  return issues;
}

export function assertCommercialSafeLicenseMeta(meta: DatasetLicenseMeta): void {
  const issues = validateDatasetLicenseMeta(meta);
  if (issues.length > 0) throw new RangeError(`Invalid DatasetLicenseMeta: ${issues.join('; ')}`);
}

const LICENSE_META_MAX_INFLATED_BYTES = 36864 as const;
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
