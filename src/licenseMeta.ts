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

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId
  | GenUiDatasetId;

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
        (LANGUAGE_ATLAS_DATASET_IDS as readonly string[]).includes(meta.datasetId)) &&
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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
  ...GENUI_LICENSE_ENTRIES,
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
