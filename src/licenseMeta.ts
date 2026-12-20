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

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId
  | Studio14CanonicalDatasetId;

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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES,
  ...STUDIO_14_LICENSE_ENTRIES,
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
