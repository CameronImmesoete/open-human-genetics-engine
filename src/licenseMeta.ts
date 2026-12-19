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

export type DatasetId =
  | CanonicalDatasetId
  | SupplementaryDatasetId
  | M64DatasetId
  | Studio1213CanonicalDatasetId
  | LanguageAtlasDatasetId;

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

const REGISTRY_ENTRIES: readonly DatasetLicenseMeta[] = Object.freeze([
  ...CORE_LICENSE_ENTRIES,
  ...M64_LICENSE_ENTRIES,
  ...STUDIO_12_13_LICENSE_ENTRIES,
  ...LANGUAGE_ATLAS_LICENSE_ENTRIES,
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
