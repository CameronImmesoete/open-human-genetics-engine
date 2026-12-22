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
  | V310DatasetId;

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

const LICENSE_META_MAX_INFLATED_BYTES = 24576 as const;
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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES, ...M64_LICENSE_ENTRIES, ...STUDIO_12_13_LICENSE_ENTRIES, ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES, ...STUDIO_14_LICENSE_ENTRIES, ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES, ...M89_LICENSE_ENTRIES, ...V310_LICENSE_ENTRIES,
]);

export const V310_DATASET_IDS: readonly V310DatasetId[] = Object.freeze(['hervKPhylogeny', 'imputationBiasLab', 'multiAncestryFinemap', 'radiocarbonReservoirBayes', 'trackBProcrustes']);
export const M89_DATASET_IDS: readonly M89DatasetId[] = Object.freeze(['m89Wave3aShards']);
export const M73_DATASET_IDS: readonly M73DatasetId[] = Object.freeze(['ohgeV2Codec', 'm73PhaseBShards']);
export const STUDIO_14_DATASET_IDS: readonly Studio14CanonicalDatasetId[] = Object.freeze(['argTreeExplorer', 'archaicDeserts', 'selectionSvLab']);
export const GENUI_DATASET_IDS: readonly GenUiDatasetId[] = Object.freeze(['genuiRuntime']);
export const M64_DATASET_IDS: readonly M64DatasetId[] = Object.freeze(['m64OhgeFormatCodec', 'm64TrackACalibratedG25', 'm64TrackBAadrCore', 'm64TrackBPoseidonAndPrimaryCcBy', 'm64EarlyModernCorpus', 'm64PrehistoricExpansion']);
export const STUDIO_12_13_DATASET_IDS: readonly Studio1213CanonicalDatasetId[] = Object.freeze(['ancientPathogens', 'geneLanguageEntropy', 'ghostAncestors', 'paleodietCnv', 'recombinationAtlas', 'pangenomeBias', 'domesticateComigration', 'adnaTaphonomy']);
export const LANGUAGE_ATLAS_DATASET_IDS: readonly LanguageAtlasDatasetId[] = Object.freeze(['languageAtlas']);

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
