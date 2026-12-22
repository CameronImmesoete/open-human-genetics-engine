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
  | V320DatasetId;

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
}

function thawEntry(t: RawMetaTuple): DatasetLicenseMeta {
  return Object.freeze({
    datasetId: t[0],
    title: t[1],
    spdx: t[2],
    commercialSafe: true,
    attribution: t[3],
    sourceUrl: t[4],
    version: t[5],
    primaryDois: Object.freeze([...t[6]]),
    subpaths: Object.freeze([...t[7]]),
  });
}

const DECODED_BUNDLE = JSON.parse(decodeUtf8Bytes(inflateRawBase64(LICENSE_META_Z64, LICENSE_META_MAX_INFLATED_BYTES))) as RawLicenseMetaBundle;
const CORE_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.c.map(thawEntry));
export const M64_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.m.map(thawEntry));
export const STUDIO_12_13_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.s.map(thawEntry));
export const LANGUAGE_ATLAS_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.l.map(thawEntry));
export const GENUI_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.g.map(thawEntry));
export const STUDIO_14_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.s14.map(thawEntry));
export const MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.m84.map(thawEntry));
export const M73_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.m73.map(thawEntry));
export const M89_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.m89.map(thawEntry));
export const V310_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.v31.map(thawEntry));
export const V320_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.v32.map(thawEntry));

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES, ...M64_LICENSE_ENTRIES, ...STUDIO_12_13_LICENSE_ENTRIES, ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES, ...STUDIO_14_LICENSE_ENTRIES, ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES, ...M89_LICENSE_ENTRIES, ...V310_LICENSE_ENTRIES, ...V320_LICENSE_ENTRIES,
]);

const idsOf = <T extends DatasetId>(list: readonly DatasetLicenseMeta[]): readonly T[] =>
  Object.freeze(list.map(e => e.datasetId as T));

export const V320_DATASET_IDS: readonly V320DatasetId[] = idsOf<V320DatasetId>(V320_LICENSE_ENTRIES);
export const V310_DATASET_IDS: readonly V310DatasetId[] = idsOf<V310DatasetId>(V310_LICENSE_ENTRIES);
export const M89_DATASET_IDS: readonly M89DatasetId[] = idsOf<M89DatasetId>(M89_LICENSE_ENTRIES);
export const M73_DATASET_IDS: readonly M73DatasetId[] = idsOf<M73DatasetId>(M73_LICENSE_ENTRIES);
export const STUDIO_14_DATASET_IDS: readonly Studio14CanonicalDatasetId[] = idsOf<Studio14CanonicalDatasetId>(STUDIO_14_LICENSE_ENTRIES);
export const GENUI_DATASET_IDS: readonly GenUiDatasetId[] = idsOf<GenUiDatasetId>(GENUI_LICENSE_ENTRIES);
export const M64_DATASET_IDS: readonly M64DatasetId[] = idsOf<M64DatasetId>(M64_LICENSE_ENTRIES);
export const STUDIO_12_13_DATASET_IDS: readonly Studio1213CanonicalDatasetId[] = idsOf<Studio1213CanonicalDatasetId>(STUDIO_12_13_LICENSE_ENTRIES);
export const LANGUAGE_ATLAS_DATASET_IDS: readonly LanguageAtlasDatasetId[] = idsOf<LanguageAtlasDatasetId>(LANGUAGE_ATLAS_LICENSE_ENTRIES);

export const DATASET_LICENSE_REGISTRY: Readonly<Record<DatasetId, DatasetLicenseMeta>> = (() => {
  const rec = Object.create(null) as Record<DatasetId, DatasetLicenseMeta>;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) rec[REGISTRY_ENTRIES[i].datasetId] = REGISTRY_ENTRIES[i];
  return Object.freeze(rec);
})();
export const DATASET_LICENSE_LIST: readonly DatasetLicenseMeta[] = REGISTRY_ENTRIES;
export const CANONICAL_DATASET_IDS: readonly CanonicalDatasetId[] = Object.freeze(['datasets', 'extendedCorpus', 'mtdnaBaselines', 'prehistoricAtlas', 'rsidExplorer', 'phylotreeAuditor', 'openBasisPane', 'frameMigration', 'sexBiasedMobility']);

export function getDatasetLicenseMeta(datasetId: DatasetId): DatasetLicenseMeta {
  if (typeof datasetId !== 'string' || !Object.hasOwn(DATASET_LICENSE_REGISTRY, datasetId)) throw new RangeError(`Unknown datasetId "${String(datasetId)}"`);
  return DATASET_LICENSE_REGISTRY[datasetId];
}

export function getDatasetLicenseMetaBySubpath(subpath: string): DatasetLicenseMeta | undefined {
  if (typeof subpath !== 'string' || subpath.length === 0) return undefined;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) if (REGISTRY_ENTRIES[i].subpaths.includes(subpath)) return REGISTRY_ENTRIES[i];
  if (subpath.includes('..') || subpath.includes('\\')) return undefined;
  let best: DatasetLicenseMeta | undefined;
  let bestLen = -1;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) {
    const sps = REGISTRY_ENTRIES[i].subpaths;
    for (let j = 0; j < sps.length; j++) {
      if (sps[j].endsWith('/*')) {
        const prefix = sps[j].slice(0, -1);
        if (subpath.startsWith(prefix) && subpath.length > prefix.length && prefix.length > bestLen) { bestLen = prefix.length; best = REGISTRY_ENTRIES[i]; }
      }
    }
  }
  return best;
}
