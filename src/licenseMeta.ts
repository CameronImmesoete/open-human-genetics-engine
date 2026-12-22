/**
 * Structured `DatasetLicenseMeta` provenance registry across all exported datasets and lazy shards
 * (`./license-meta`, `m59-3`).
 *
 * Strictly lazy (0 B eager root First-Load JS), zero runtime dependencies, commercial-safe SPDX
 * verification guarding against non-commercial (`CC-BY-NC*`) or copyleft (`GPL*`/`AGPL*`) leakage.
 */

import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';

export const COMMERCIAL_SAFE_SPDX_IDS = [
  'MIT',
  'Apache-2.0',
  'BSD-3-Clause',
  'ISC',
  'CC0-1.0',
  'CC-BY-4.0',
] as const;

export type CommercialSafeSpdxId = (typeof COMMERCIAL_SAFE_SPDX_IDS)[number];

export const COMMERCIAL_SAFE_SPDX_ALLOWLIST: ReadonlySet<string> = new Set<string>(
  COMMERCIAL_SAFE_SPDX_IDS,
);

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
  | M89DatasetId;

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

/** Check whether an SPDX identifier belongs to the verified commercial-safe allowlist. */
export function isCommercialSafeSpdx(spdx: string): spdx is CommercialSafeSpdxId {
  if (typeof spdx !== 'string' || spdx.length === 0) return false;
  if (FORBIDDEN_LICENSE_RE.test(spdx)) return false;
  return COMMERCIAL_SAFE_SPDX_ALLOWLIST.has(spdx);
}

/** Check whether an SPDX string carries a non-commercial or copyleft restriction. */
export function isForbiddenLicenseSpdx(spdx: string): boolean {
  return typeof spdx !== 'string' || FORBIDDEN_LICENSE_RE.test(spdx);
}

/**
 * Validate a `DatasetLicenseMeta` record against the commercial-safe SPDX allowlist,
 * required attribution, HTTPS URL, version, and Crossref DOI formatting rules.
 */
export function validateDatasetLicenseMeta(meta: DatasetLicenseMeta): readonly string[] {
  const issues: string[] = [];
  if (!meta || typeof meta !== 'object') return ['Metadata record must be an object'];
  if (!meta.datasetId) issues.push('Missing datasetId');
  if (!meta.title || meta.title.trim().length === 0) issues.push(`${meta.datasetId}: missing title`);
  if (!isCommercialSafeSpdx(meta.spdx)) {
    issues.push(`${meta.datasetId}: SPDX "${String(meta.spdx)}" is not in the commercial-safe allowlist`);
  }
  if (meta.commercialSafe !== true) {
    issues.push(`${meta.datasetId}: commercialSafe must be true`);
  }
  if (!meta.attribution || meta.attribution.trim().length < 10) {
    issues.push(`${meta.datasetId}: attribution must be a non-empty attribution string`);
  }
  if (typeof meta.sourceUrl !== 'string' || !VALID_HTTPS_URL_RE.test(meta.sourceUrl)) {
    issues.push(`${meta.datasetId}: sourceUrl must be a valid HTTPS URL`);
  }
  if (!meta.version || meta.version.trim().length === 0) {
    issues.push(`${meta.datasetId}: missing version`);
  }
  if (!Array.isArray(meta.primaryDois)) {
    issues.push(`${meta.datasetId}: primaryDois must be an array`);
  } else {
    if (
      ((CANONICAL_DATASET_IDS as readonly string[]).includes(meta.datasetId) ||
        (STUDIO_12_13_DATASET_IDS as readonly string[]).includes(meta.datasetId) ||
        (LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(meta.datasetId) ||
        (STUDIO_14_DATASET_IDS as readonly string[]).includes(meta.datasetId)) &&
      meta.primaryDois.length === 0
    ) {
      issues.push(`${meta.datasetId}: canonical dataset must include at least one verified DOI`);
    }
    for (let i = 0; i < meta.primaryDois.length; i++) {
      if (!VALID_DOI_RE.test(meta.primaryDois[i])) {
        issues.push(`${meta.datasetId}: malformed primary DOI "${meta.primaryDois[i]}"`);
      } else if (PREPRINT_DOI_RE.test(meta.primaryDois[i])) {
        issues.push(`${meta.datasetId}: unrefereed preprint DOI forbidden "${meta.primaryDois[i]}"`);
      }
    }
  }
  return issues;
}

/** Throw a `RangeError` if a `DatasetLicenseMeta` record violates commercial-safe provenance rules. */
export function assertCommercialSafeLicenseMeta(meta: DatasetLicenseMeta): void {
  const issues = validateDatasetLicenseMeta(meta);
  if (issues.length > 0) {
    throw new RangeError(`Invalid DatasetLicenseMeta: ${issues.join('; ')}`);
  }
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

const DECODED_BUNDLE = JSON.parse(
  decodeUtf8Bytes(inflateRawBase64(LICENSE_META_Z64, LICENSE_META_MAX_INFLATED_BYTES)),
) as RawLicenseMetaBundle;

const CORE_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.c.map(thawEntry));

export const M64_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(DECODED_BUNDLE.m.map(thawEntry));

export const STUDIO_12_13_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.s.map(thawEntry),
);

export const LANGUAGE_ATLAS_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.l.map(thawEntry),
);

export const GENUI_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.g.map(thawEntry),
);

export const STUDIO_14_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.s14.map(thawEntry),
);

export const MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.m84.map(thawEntry),
);

export const M73_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.m73.map(thawEntry),
);

export const M89_LICENSE_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze(
  DECODED_BUNDLE.m89.map(thawEntry),
);

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES,
  ...STUDIO_14_LICENSE_ENTRIES,
  ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES,
  ...M89_LICENSE_ENTRIES,
]);

/** M89 Wave 3A `.ohge v2` dataset keys registered in v3.0.0. */
export const M89_DATASET_IDS: readonly M89DatasetId[] = Object.freeze([
  'm89Wave3aShards',
]);

/** M73 Phase B & M89 `.ohge v2` dataset keys registered in v2.9.0. */
export const M73_DATASET_IDS: readonly M73DatasetId[] = Object.freeze([
  'ohgeV2Codec',
  'm73PhaseBShards',
]);

/** Studio 14 frontier genetics dataset keys registered in v2.8.0 (m70-2, Apache-2.0 / CC-BY-4.0). */
export const STUDIO_14_DATASET_IDS: readonly Studio14CanonicalDatasetId[] = Object.freeze([
  'argTreeExplorer',
  'archaicDeserts',
  'selectionSvLab',
]);

/** GenUI declarative runtime dataset keys registered in v2.7.0 (m13-2, Apache-2.0). */
export const GENUI_DATASET_IDS: readonly GenUiDatasetId[] = Object.freeze([
  'genuiRuntime',
]);

/** The 6 M64 v2.4.0+ dataset keys registered for .ohge v1 shards and codec provenance. */
export const M64_DATASET_IDS: readonly M64DatasetId[] = Object.freeze([
  'm64OhgeFormatCodec',
  'm64TrackACalibratedG25',
  'm64TrackBAadrCore',
  'm64TrackBPoseidonAndPrimaryCcBy',
  'm64EarlyModernCorpus',
  'm64PrehistoricExpansion',
]);

/** The 8 Studio 12 and 13 frontier module dataset keys registered in v2.5.0. */
export const STUDIO_12_13_DATASET_IDS: readonly Studio1213CanonicalDatasetId[] = Object.freeze([
  'ancientPathogens',
  'geneLanguageEntropy',
  'ghostAncestors',
  'paleodietCnv',
  'recombinationAtlas',
  'pangenomeBias',
  'domesticateComigration',
  'adnaTaphonomy',
]);

/** Language Atlas dataset keys registered in v2.6.0 (m55-2, Glottolog 5.4 CC-BY-4.0). */
export const LANGUAGE_ATLAS_DATASET_IDS: readonly LanguageAtlasDatasetId[] = Object.freeze([
  'languageAtlas',
]);

/** Canonical null-prototype registry mapping every dataset/shard ID to its `DatasetLicenseMeta`. */
export const DATASET_LICENSE_REGISTRY: Readonly<Record<DatasetId, DatasetLicenseMeta>> = (() => {
  const rec = Object.create(null) as Record<DatasetId, DatasetLicenseMeta>;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) {
    const entry = REGISTRY_ENTRIES[i];
    rec[entry.datasetId] = entry;
  }
  return Object.freeze(rec);
})();

/** Ordered list of all `DatasetLicenseMeta` records in the engine. */
export const DATASET_LICENSE_LIST: readonly DatasetLicenseMeta[] = REGISTRY_ENTRIES;

/** The 9 core canonical dataset/shard keys required across cross-app platform consumers. */
export const CANONICAL_DATASET_IDS: readonly CanonicalDatasetId[] = Object.freeze([
  'datasets',
  'extendedCorpus',
  'mtdnaBaselines',
  'prehistoricAtlas',
  'rsidExplorer',
  'phylotreeAuditor',
  'openBasisPane',
  'frameMigration',
  'sexBiasedMobility',
]);

/** Look up `DatasetLicenseMeta` by exact `DatasetId` (throws `RangeError` on unknown keys). */
export function getDatasetLicenseMeta(datasetId: DatasetId): DatasetLicenseMeta {
  if (typeof datasetId !== 'string' || !Object.hasOwn(DATASET_LICENSE_REGISTRY, datasetId)) {
    throw new RangeError(`Unknown datasetId "${String(datasetId)}"`);
  }
  return DATASET_LICENSE_REGISTRY[datasetId];
}

/** Look up `DatasetLicenseMeta` by package export subpath (e.g., `'./phylotree-auditor'`). */
export function getDatasetLicenseMetaBySubpath(subpath: string): DatasetLicenseMeta | undefined {
  if (typeof subpath !== 'string' || subpath.length === 0) return undefined;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) {
    if (REGISTRY_ENTRIES[i].subpaths.includes(subpath)) {
      return REGISTRY_ENTRIES[i];
    }
  }
  if (subpath.includes('..') || subpath.includes('\\')) return undefined;
  let best: DatasetLicenseMeta | undefined;
  let bestLen = -1;
  for (let i = 0; i < REGISTRY_ENTRIES.length; i++) {
    const sps = REGISTRY_ENTRIES[i].subpaths;
    for (let j = 0; j < sps.length; j++) {
      if (sps[j].endsWith('/*')) {
        const prefix = sps[j].slice(0, -1);
        if (subpath.startsWith(prefix) && subpath.length > prefix.length && prefix.length > bestLen) {
          bestLen = prefix.length;
          best = REGISTRY_ENTRIES[i];
        }
      }
    }
  }
  return best;
}
