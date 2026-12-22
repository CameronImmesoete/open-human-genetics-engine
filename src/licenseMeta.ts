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

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId
  | Studio14CanonicalDatasetId
  | MultiComponentAffinityDatasetId
  | M73DatasetId;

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
  readonly m73: readonly RawMetaTuple[];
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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES,
  ...STUDIO_14_LICENSE_ENTRIES,
  ...MULTI_COMPONENT_AFFINITY_LICENSE_ENTRIES,
  ...M73_LICENSE_ENTRIES,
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
