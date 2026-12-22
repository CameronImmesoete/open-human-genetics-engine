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

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId
  | Studio14CanonicalDatasetId
  | MultiComponentAffinityDatasetId;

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

const LICENSE_META_MAX_INFLATED_BYTES = 20480 as const;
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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES,
  ...STUDIO_14_LICENSE_ENTRIES,
  ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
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
