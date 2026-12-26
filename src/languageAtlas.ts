/**
 * Strictly lazy All-Epoch 4-Tier Glottolog 5.4 Global Language Atlas (`./language-atlas`, `m55-2`).
 *
 * Pure TypeScript, zero runtime dependencies, zero React/DOM/Node/network calls,
 * and 0 B eager root First-Load JS. Exposes 496 verified nodes across 4 taxonomic tiers
 * (40 families, 89 subfamilies, 209 parent languages, 158 dialects), 11 canonical linguistic
 * checkpoints (5500 BCE to 2026 CE) plus continuous early_modern bridge (1500 to 1850 CE),
 * diachronic ancestry chains, Glottocode and ISO 639-3 lookups, verified WCAG/CVD swatches
 * with SC 1.4.11 Light/Dark rims, and 8 curated Genes-vs-Languages concordance cases.
 */

import type { CitationRecord, RegionalWorldScopeId } from './types.js';
import {
  decodeLanguageAtlasShardPayload,
  LANGUAGE_ATLAS_FORMAT_VERSION,
  LANGUAGE_ATLAS_MAGIC,
  LANGUAGE_ATLAS_MAX_INFLATED_BYTES,
  LANGUAGE_ATLAS_SHARD_META,
  LANGUAGE_ATLAS_SHARD_Z64,
  type RawLanguageAtlasPayload,
} from './languageAtlasShard.js';

export {
  decodeLanguageAtlasShardPayload,
  LANGUAGE_ATLAS_FORMAT_VERSION,
  LANGUAGE_ATLAS_MAGIC,
  LANGUAGE_ATLAS_MAX_INFLATED_BYTES,
  LANGUAGE_ATLAS_SHARD_META,
};

export type LanguageTier = 1 | 2 | 3 | 4;

export type EpigraphicAttestationStatus =
  | 'attested_written'
  | 'reconstructed_consensus'
  | 'hypothesized_substrate';

export type LanguageEpochCheckpointId =
  | 'S1'
  | 'S1b'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'S5'
  | 'iron_age'
  | 'migration'
  | 'medieval'
  | 'modern_1900'
  | 'modern_2026';

export type LanguageExtendedEpochId = LanguageEpochCheckpointId | 'early_modern';

export type LanguageScopeCode = 'eu' | 'mn' | 'sa' | 'ec' | 'so' | 'af' | 'am';

export type LanguageFamilyKind = 'living' | 'ancient_isolate';

export type LanguageConcordanceClass =
  | 'high_concordance'
  | 'partial_admixture_concordance'
  | 'elite_dominance_shift'
  | 'colonial_administrative_shift'
  | 'cosmopolitan_multilingual_hub';

export const LANGUAGE_EPOCH_CHECKPOINT_IDS: readonly LanguageEpochCheckpointId[] = Object.freeze([
  'S1',
  'S1b',
  'S2',
  'S3',
  'S4',
  'S5',
  'iron_age',
  'migration',
  'medieval',
  'modern_1900',
  'modern_2026',
]);

export const LANGUAGE_EXTENDED_EPOCH_IDS: readonly LanguageExtendedEpochId[] = Object.freeze([
  'S1',
  'S1b',
  'S2',
  'S3',
  'S4',
  'S5',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
  'modern_1900',
  'modern_2026',
]);

export const LANGUAGE_SCOPE_CODES: readonly LanguageScopeCode[] = Object.freeze([
  'eu',
  'mn',
  'sa',
  'ec',
  'so',
  'af',
  'am',
]);

const ATT_DECODE: readonly EpigraphicAttestationStatus[] = Object.freeze([
  'attested_written',
  'reconstructed_consensus',
  'hypothesized_substrate',
]);

const VALID_CONCORDANCE_CLASSES: ReadonlySet<string> = new Set<string>([
  'high_concordance',
  'partial_admixture_concordance',
  'elite_dominance_shift',
  'colonial_administrative_shift',
  'cosmopolitan_multilingual_hub',
]);

const VALID_EPOCH_SET: ReadonlySet<string> = new Set<string>(LANGUAGE_EPOCH_CHECKPOINT_IDS);
const VALID_EXTENDED_EPOCH_SET: ReadonlySet<string> = new Set<string>(LANGUAGE_EXTENDED_EPOCH_IDS);
const VALID_ATTESTATION_SET: ReadonlySet<string> = new Set<string>(ATT_DECODE);

export const LANGUAGE_SCOPE_TO_WORLD_SCOPE: Readonly<Record<LanguageScopeCode, RegionalWorldScopeId>> =
  Object.freeze({
    eu: 'europe',
    mn: 'mena',
    sa: 'south_asia',
    ec: 'east_asia',
    so: 'southeast_asia',
    af: 'sub_saharan_africa',
    am: 'americas',
  });

export const WORLD_SCOPE_TO_LANGUAGE_SCOPE: Readonly<Record<RegionalWorldScopeId, LanguageScopeCode>> =
  Object.freeze({
    europe: 'eu',
    mena: 'mn',
    south_asia: 'sa',
    east_asia: 'ec',
    southeast_asia: 'so',
    sub_saharan_africa: 'af',
    americas: 'am',
  });

export interface LanguageNodeBase {
  readonly id: string;
  readonly tier: LanguageTier;
  readonly name: string;
  readonly glottocode: string;
  readonly att: EpigraphicAttestationStatus;
  /** Earliest written attestation. The shard dates tier 3 only; other tiers derive it from tier 3. */
  readonly firstCe?: number;
  readonly epochs: readonly LanguageEpochCheckpointId[];
  readonly c: readonly [lat: number, lon: number];
  readonly sc: LanguageScopeCode;
  readonly worldScope: RegionalWorldScopeId;
  readonly bg: string;
  readonly ink: '#010133' | '#ffffff';
  readonly wcag: number;
  readonly borderLight: string;
  readonly borderDark: string;
  readonly borderContrastLight: number;
  readonly borderContrastDark: number;
}

export interface LanguageFamilyNode extends LanguageNodeBase {
  readonly tier: 1;
  readonly kind: LanguageFamilyKind;
  readonly slot: number;
  readonly iso?: string;
  readonly note: string;
}

export interface LanguageSubfamilyNode extends LanguageNodeBase {
  readonly tier: 2;
  readonly parentId: string;
}

export interface ParentLanguageNode extends LanguageNodeBase {
  readonly tier: 3;
  readonly parentId: string;
  readonly iso?: string;
  readonly script?: string;
  readonly anc?: string;
}

export interface DialectNode extends LanguageNodeBase {
  readonly tier: 4;
  readonly parentId: string;
}

export type LanguageAtlasNode =
  | LanguageFamilyNode
  | LanguageSubfamilyNode
  | ParentLanguageNode
  | DialectNode;

export interface LanguageEpochCheckpoint {
  readonly id: LanguageEpochCheckpointId;
  readonly label: string;
  readonly span: string;
  readonly midpointCe: number;
  readonly tier3Attestation?: {
    readonly attestedWritten: number;
    readonly reconstructedConsensus: number;
    readonly hypothesizedSubstrate: number;
  };
}

export interface LanguageConcordanceCaseStudy {
  readonly id: string;
  readonly region: string;
  readonly classification: LanguageConcordanceClass;
  readonly badgeBg: string;
  readonly badgeInk: '#010133' | '#ffffff';
  readonly headline: string;
  readonly mechanismNote: string;
  readonly familyIds: readonly string[];
}

export interface LanguageSwatch {
  readonly id: string;
  readonly tier: LanguageTier;
  readonly bg: string;
  readonly ink: '#010133' | '#ffffff';
  readonly wcag: number;
  readonly borderLight: string;
  readonly borderDark: string;
  readonly borderContrastLight: number;
  readonly borderContrastDark: number;
  readonly slot?: number;
}

export interface LanguageAtlasSummary {
  readonly schemaVersion: string;
  readonly glottologVersion: string;
  readonly spdx: 'CC-BY-4.0';
  readonly commercialSafe: true;
  readonly totalNodes: number;
  readonly familiesCount: number;
  readonly livingFamiliesCount: number;
  readonly ancientIsolatesCount: number;
  readonly subfamiliesCount: number;
  readonly parentLanguagesCount: number;
  readonly dialectsCount: number;
  readonly checkpointCount: number;
  readonly extendedEpochCount: number;
  readonly concordanceCaseCount: number;
  readonly nodeCountsByEpoch: Readonly<Record<LanguageExtendedEpochId, number>>;
}

export interface LanguageAtlasDataset {
  readonly epochCheckpoints: readonly LanguageEpochCheckpoint[];
  readonly families: readonly LanguageFamilyNode[];
  readonly subfamilies: readonly LanguageSubfamilyNode[];
  readonly parentLanguages: readonly ParentLanguageNode[];
  readonly dialects: readonly DialectNode[];
  readonly allNodes: readonly LanguageAtlasNode[];
  readonly concordanceCaseStudies: readonly LanguageConcordanceCaseStudy[];
  readonly summary: LanguageAtlasSummary;
}

export interface LanguageHierarchyBreadcrumb {
  readonly family: LanguageFamilyNode;
  readonly subfamily?: LanguageSubfamilyNode;
  readonly parentLanguage?: ParentLanguageNode;
  readonly dialect?: DialectNode;
  readonly chain: readonly LanguageAtlasNode[];
}

export interface LanguageLineageResult {
  readonly node: ParentLanguageNode;
  readonly predecessor?: ParentLanguageNode;
  readonly ancestorsRootToNode: readonly ParentLanguageNode[];
  readonly directDescendants: readonly ParentLanguageNode[];
  readonly allDescendants: readonly ParentLanguageNode[];
}

export interface LanguageYearResolution {
  readonly yearCe: number;
  readonly nearestCheckpoint: LanguageEpochCheckpointId;
  readonly lowerCheckpoint: LanguageEpochCheckpointId;
  readonly upperCheckpoint: LanguageEpochCheckpointId;
  readonly weightUpper: number;
  readonly isEarlyModernBridge: boolean;
  readonly effectiveEpoch: LanguageExtendedEpochId;
}

export interface LanguageEpochQueryOptions {
  readonly tier?: LanguageTier;
  readonly scope?: LanguageScopeCode | RegionalWorldScopeId;
  readonly attestation?: EpigraphicAttestationStatus;
}

export interface LanguageQueryOptions extends LanguageEpochQueryOptions {
  readonly epoch?: LanguageExtendedEpochId;
  readonly limit?: number;
}

function makeCit(
  id: string,
  authors: string,
  year: number,
  title: string,
  journal: string,
  doi: string,
): CitationRecord {
  return Object.freeze({
    id,
    authors,
    year,
    title,
    journal,
    doi,
    url: `https://doi.org/${doi}`,
  });
}

export const LANGUAGE_ATLAS_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const rec = Object.create(null) as Record<string, CitationRecord>;
  rec.hammarstrom2026glottolog = makeCit(
    'hammarstrom2026glottolog',
    'Hammarstrom, H., Forkel, R., Haspelmath, M., & Bank, S.',
    2026,
    'Glottolog 5.4: Reference database of the world languages (CC-BY-4.0)',
    'Max Planck Institute for Evolutionary Anthropology / Zenodo',
    '10.5281/zenodo.10804357',
  );
  rec.forkel2018cldf = makeCit(
    'forkel2018cldf',
    'Forkel, R., List, J.-M., Greenhill, S. J., Rzymski, C., Bank, S., Cysouw, M., Hammarstrom, H., Haspelmath, M., Kaiping, G. A., & Gray, R. D.',
    2018,
    'Cross-Linguistic Data Formats, advancing data sharing and re-use in comparative linguistics',
    'Scientific Data 5:180205',
    '10.1038/sdata.2018.205',
  );
  rec.dryer2022wals = makeCit(
    'dryer2022wals',
    'Dryer, M. S., & Haspelmath, M.',
    2022,
    'WALS Online (v2020.3): World Atlas of Language Structures (CC-BY-4.0)',
    'Max Planck Institute for Evolutionary Anthropology / Zenodo',
    '10.5281/zenodo.7385533',
  );
  rec.graff2026pnas = makeCit(
    'graff2026pnas',
    'Graff, J., Ringen, E., Zakharko, T., Stoneking, M., Shimizu, K. K., Bickel, B., & Barbieri, C.',
    2026,
    'Genetic isolation and structural linguistic entropy across global populations',
    'PNAS 123(18)',
    '10.1073/pnas.2526762123',
  );
  return Object.freeze(rec);
})();

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor']);
const GLOTTOCODE_RE = /^[a-z]{4}[0-9]{4}$/;
const ISO6393_RE = /^[a-z]{3}$/;
const HEX_RE = /^#[0-9a-f]{6}$/;

function assertSafeKey(key: unknown, label: string): string {
  if (typeof key !== 'string' || key.length === 0 || FORBIDDEN_KEYS.has(key)) {
    throw new RangeError(`Invalid ${label} "${String(key)}"`);
  }
  return key;
}

function assertFiniteNum(val: unknown, label: string): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new RangeError(`Invalid numeric ${label} "${String(val)}"`);
  }
  return val;
}

function assertGlottocode(val: unknown, nodeId: string): string {
  if (typeof val !== 'string' || !GLOTTOCODE_RE.test(val)) {
    throw new RangeError(`Invalid Glottocode "${String(val)}" on node "${nodeId}"`);
  }
  return val;
}

function assertOptionalIso(val: unknown, nodeId: string): string | undefined {
  if (val === '' || val === undefined) return undefined;
  if (typeof val !== 'string' || !ISO6393_RE.test(val)) {
    throw new RangeError(`Invalid ISO 639-3 "${String(val)}" on node "${nodeId}"`);
  }
  return val;
}

function assertHexColor(val: unknown, label: string): string {
  if (typeof val !== 'string' || !HEX_RE.test(val)) {
    throw new RangeError(`Invalid hex color ${label} "${String(val)}"`);
  }
  return val;
}

function assertContrast(val: unknown, label: string): number {
  const n = assertFiniteNum(val, label);
  if (n < 4.5 || n > 21) {
    throw new RangeError(`Contrast ${label} (${n}) outside [4.5, 21]`);
  }
  return n;
}

function earliestEpochBit(mask: number): number {
  for (let b = 0; b < LANGUAGE_EPOCH_CHECKPOINT_IDS.length; b++) {
    if ((mask & (1 << b)) !== 0) return b;
  }
  return LANGUAGE_EPOCH_CHECKPOINT_IDS.length;
}

function decodeEpochMask(mask: unknown, nodeId: string): readonly LanguageEpochCheckpointId[] {
  if (typeof mask !== 'number' || !Number.isInteger(mask) || mask <= 0 || mask >= 1 << LANGUAGE_EPOCH_CHECKPOINT_IDS.length) {
    throw new RangeError(`Invalid epochMask ${String(mask)} on node "${nodeId}"`);
  }
  const out: LanguageEpochCheckpointId[] = [];
  for (let b = 0; b < LANGUAGE_EPOCH_CHECKPOINT_IDS.length; b++) {
    if ((mask & (1 << b)) !== 0) {
      out.push(LANGUAGE_EPOCH_CHECKPOINT_IDS[b]);
    }
  }
  return Object.freeze(out);
}

function decodeAtt(code: unknown, nodeId: string): EpigraphicAttestationStatus {
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code >= ATT_DECODE.length) {
    throw new RangeError(`Invalid attestation code ${String(code)} on node "${nodeId}"`);
  }
  return ATT_DECODE[code];
}

function decodeScope(code: unknown, nodeId: string): LanguageScopeCode {
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code >= LANGUAGE_SCOPE_CODES.length) {
    throw new RangeError(`Invalid scope code ${String(code)} on node "${nodeId}"`);
  }
  return LANGUAGE_SCOPE_CODES[code];
}

function decodeInk(code: unknown, nodeId: string): '#010133' | '#ffffff' {
  if (code === 0) return '#010133';
  if (code === 1) return '#ffffff';
  throw new RangeError(`Invalid ink code ${String(code)} on node "${nodeId}"`);
}

function normalizeScopeFilter(
  scope: LanguageScopeCode | RegionalWorldScopeId | undefined,
): LanguageScopeCode | undefined {
  if (scope === undefined) return undefined;
  if (Object.hasOwn(LANGUAGE_SCOPE_TO_WORLD_SCOPE, scope)) {
    return scope as LanguageScopeCode;
  }
  if (Object.hasOwn(WORLD_SCOPE_TO_LANGUAGE_SCOPE, scope)) {
    return WORLD_SCOPE_TO_LANGUAGE_SCOPE[scope as RegionalWorldScopeId];
  }
  throw new RangeError(`Unknown language atlas scope "${String(scope)}"`);
}

function foldAsciiSearch(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface InternalAtlasIndex {
  readonly dataset: LanguageAtlasDataset;
  readonly byId: Readonly<Record<string, LanguageAtlasNode>>;
  readonly childrenById: Readonly<Record<string, readonly LanguageAtlasNode[]>>;
  readonly byGlottocode: Readonly<Record<string, readonly LanguageAtlasNode[]>>;
  readonly byIso: Readonly<Record<string, readonly LanguageAtlasNode[]>>;
  readonly directAncChildrenById: Readonly<Record<string, readonly ParentLanguageNode[]>>;
  readonly nodesByEpoch: Readonly<Record<LanguageExtendedEpochId, readonly LanguageAtlasNode[]>>;
}

function assertTuple(t: unknown, len: number, label: string): readonly unknown[] {
  if (!Array.isArray(t) || t.length !== len) {
    throw new RangeError(`Malformed ${label} tuple (expected length ${len})`);
  }
  return t;
}

function assertCoords(lat: unknown, lon: unknown, nodeId: string): readonly [number, number] {
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new RangeError(`Invalid coordinates on node "${nodeId}"`);
  }
  return Object.freeze([lat, lon] as const);
}

function assertNonEmptyString(val: unknown, label: string): string {
  if (typeof val !== 'string' || val.length === 0) {
    throw new RangeError(`Invalid ${label} "${String(val)}"`);
  }
  return val;
}

function buildInternalIndex(raw: RawLanguageAtlasPayload): InternalAtlasIndex {
  if (raw.e.length === 0) {
    throw new RangeError('Language atlas payload requires at least one epoch checkpoint');
  }
  const seenCheckpoints = new Set<string>();
  let prevMidpoint = -Infinity;
  const epochCheckpoints: LanguageEpochCheckpoint[] = raw.e.map(entry => {
    const t = assertTuple(entry, 5, 'epochCheckpoint');
    if (typeof t[0] !== 'string' || !VALID_EPOCH_SET.has(t[0])) {
      throw new RangeError(`Invalid checkpoint ID "${String(t[0])}"`);
    }
    if (seenCheckpoints.has(t[0])) {
      throw new RangeError(`Duplicate checkpoint ID "${t[0]}"`);
    }
    seenCheckpoints.add(t[0]);
    const label = assertNonEmptyString(t[1], 'checkpoint label');
    const span = assertNonEmptyString(t[2], 'checkpoint span');
    if (typeof t[3] !== 'number' || !Number.isFinite(t[3]) || t[3] <= prevMidpoint) {
      throw new RangeError(`Invalid or non-monotonic checkpoint midpointCe on "${t[0]}"`);
    }
    prevMidpoint = t[3];
    let attObj:
      | {
          readonly attestedWritten: number;
          readonly reconstructedConsensus: number;
          readonly hypothesizedSubstrate: number;
        }
      | undefined;
    if (t[4] !== null) {
      const a = assertTuple(t[4], 3, 'tier3Attestation');
      if (
        typeof a[0] !== 'number' ||
        typeof a[1] !== 'number' ||
        typeof a[2] !== 'number' ||
        !Number.isInteger(a[0]) ||
        !Number.isInteger(a[1]) ||
        !Number.isInteger(a[2]) ||
        a[0] < 0 ||
        a[1] < 0 ||
        a[2] < 0
      ) {
        throw new RangeError(`Invalid tier3Attestation on "${t[0]}"`);
      }
      attObj = Object.freeze({
        attestedWritten: a[0],
        reconstructedConsensus: a[1],
        hypothesizedSubstrate: a[2],
      });
    }
    return Object.freeze({
      id: t[0] as LanguageEpochCheckpointId,
      label,
      span,
      midpointCe: t[3],
      ...(attObj ? { tier3Attestation: attObj } : {}),
    });
  });

  const famMasks: number[] = [];
  const seenSlots = new Set<number>();
  const families: LanguageFamilyNode[] = [];
  for (let i = 0; i < raw.f.length; i++) {
    const t = assertTuple(raw.f[i], 19, 'family');
    const id = assertSafeKey(t[0], 'family id');
    const name = assertNonEmptyString(t[1], 'family name');
    const glottocode = assertGlottocode(t[2], id);
    const sc = decodeScope(t[8], id);
    const kind: LanguageFamilyKind = t[3] === 0 ? 'living' : t[3] === 1 ? 'ancient_isolate' : (() => {
      throw new RangeError(`Invalid family kindCode ${String(t[3])} on "${id}"`);
    })();
    const epochs = decodeEpochMask(t[5], id);
    const mask = t[5] as number;
    const coords = assertCoords(t[6], t[7], id);
    const slot = assertFiniteNum(t[9], 'family slot');
    if (!Number.isInteger(slot) || slot < 0 || seenSlots.has(slot)) {
      throw new RangeError(`Invalid or duplicate family slot ${String(t[9])} on "${id}"`);
    }
    seenSlots.add(slot);
    if (typeof t[17] !== 'string') {
      throw new RangeError(`Invalid family note on "${id}"`);
    }
    const iso = assertOptionalIso(t[18], id);
    famMasks.push(mask);
    families.push(
      Object.freeze({
        id,
        tier: 1 as const,
        name,
        glottocode,
        kind,
        att: decodeAtt(t[4], id),
        epochs,
        c: coords,
        sc,
        worldScope: LANGUAGE_SCOPE_TO_WORLD_SCOPE[sc],
        slot,
        bg: assertHexColor(t[10], 'family bg'),
        ink: decodeInk(t[11], id),
        wcag: assertContrast(t[12], 'family wcag'),
        borderLight: assertHexColor(t[13], 'family borderLight'),
        borderDark: assertHexColor(t[14], 'family borderDark'),
        borderContrastLight: assertContrast(t[15], 'family borderContrastLight'),
        borderContrastDark: assertContrast(t[16], 'family borderContrastDark'),
        note: t[17],
        ...(iso !== undefined ? { iso } : {}),
      }),
    );
  }

  const subMasks: number[] = [];
  const subfamilies: LanguageSubfamilyNode[] = [];
  for (let i = 0; i < raw.s.length; i++) {
    const t = assertTuple(raw.s[i], 16, 'subfamily');
    const id = assertSafeKey(t[0], 'subfamily id');
    const name = assertNonEmptyString(t[1], 'subfamily name');
    const pIdx = t[2] as number;
    const parent = typeof pIdx === 'number' && Number.isInteger(pIdx) ? families[pIdx] : undefined;
    if (!parent) throw new RangeError(`Subfamily "${id}" invalid parentIdx ${String(t[2])}`);
    const glottocode = assertGlottocode(t[3], id);
    const epochs = decodeEpochMask(t[5], id);
    const mask = t[5] as number;
    if ((mask & ~famMasks[pIdx]) !== 0) {
      throw new RangeError(`Subfamily "${id}" epoch exceeds parent "${parent.id}"`);
    }
    const sc = decodeScope(t[8], id);
    const coords = assertCoords(t[6], t[7], id);
    subMasks.push(mask);
    subfamilies.push(
      Object.freeze({
        id,
        tier: 2 as const,
        name,
        parentId: parent.id,
        glottocode,
        att: decodeAtt(t[4], id),
        epochs,
        c: coords,
        sc,
        worldScope: LANGUAGE_SCOPE_TO_WORLD_SCOPE[sc],
        bg: assertHexColor(t[9], 'subfamily bg'),
        ink: decodeInk(t[10], id),
        wcag: assertContrast(t[11], 'subfamily wcag'),
        borderLight: assertHexColor(t[12], 'subfamily borderLight'),
        borderDark: assertHexColor(t[13], 'subfamily borderDark'),
        borderContrastLight: assertContrast(t[14], 'subfamily borderContrastLight'),
        borderContrastDark: assertContrast(t[15], 'subfamily borderContrastDark'),
      }),
    );
  }

  const parentLangIds: string[] = raw.l.map(entry => {
    const t = assertTuple(entry, 20, 'parentLanguage');
    return assertSafeKey(t[0], 'parentLanguage id');
  });

  const langMasks: number[] = [];
  const ancIndices: number[] = [];
  const parentLanguages: ParentLanguageNode[] = [];
  for (let i = 0; i < raw.l.length; i++) {
    const t = assertTuple(raw.l[i], 20, 'parentLanguage');
    const id = parentLangIds[i];
    const name = assertNonEmptyString(t[1], 'parentLanguage name');
    const pIdx = t[2] as number;
    const parent = typeof pIdx === 'number' && Number.isInteger(pIdx) ? subfamilies[pIdx] : undefined;
    if (!parent) throw new RangeError(`ParentLanguage "${id}" invalid parentIdx ${String(t[2])}`);
    const glottocode = assertGlottocode(t[3], id);
    const epochs = decodeEpochMask(t[5], id);
    const mask = t[5] as number;
    if ((mask & ~subMasks[pIdx]) !== 0) {
      throw new RangeError(`ParentLanguage "${id}" epoch exceeds parent "${parent.id}"`);
    }
    const sc = decodeScope(t[8], id);
    const coords = assertCoords(t[6], t[7], id);
    let ancId: string | undefined;
    let ancIdx = -1;
    if (t[19] !== -1) {
      const aIdx = t[19] as number;
      if (typeof aIdx !== 'number' || !Number.isInteger(aIdx) || aIdx < 0 || aIdx >= parentLangIds.length || aIdx === i) {
        throw new RangeError(`ParentLanguage "${id}" invalid ancIdx ${String(t[19])}`);
      }
      ancIdx = aIdx;
      ancId = parentLangIds[aIdx];
    }
    const iso = assertOptionalIso(t[16], id);
    let firstCe: number | undefined;
    if (t[17] !== null) {
      if (typeof t[17] !== 'number' || !Number.isInteger(t[17]) || t[17] < -10000 || t[17] > 2500) {
        throw new RangeError(`ParentLanguage "${id}" invalid firstCe ${String(t[17])}`);
      }
      firstCe = t[17];
    }
    if (typeof t[18] !== 'string') {
      throw new RangeError(`ParentLanguage "${id}" invalid script`);
    }
    langMasks.push(mask);
    ancIndices.push(ancIdx);
    parentLanguages.push(
      Object.freeze({
        id,
        tier: 3 as const,
        name,
        parentId: parent.id,
        glottocode,
        att: decodeAtt(t[4], id),
        epochs,
        c: coords,
        sc,
        worldScope: LANGUAGE_SCOPE_TO_WORLD_SCOPE[sc],
        bg: assertHexColor(t[9], 'parentLanguage bg'),
        ink: decodeInk(t[10], id),
        wcag: assertContrast(t[11], 'parentLanguage wcag'),
        borderLight: assertHexColor(t[12], 'parentLanguage borderLight'),
        borderDark: assertHexColor(t[13], 'parentLanguage borderDark'),
        borderContrastLight: assertContrast(t[14], 'parentLanguage borderContrastLight'),
        borderContrastDark: assertContrast(t[15], 'parentLanguage borderContrastDark'),
        ...(iso !== undefined ? { iso } : {}),
        ...(firstCe !== undefined ? { firstCe } : {}),
        ...(t[18].length > 0 ? { script: t[18] } : {}),
        ...(ancId !== undefined ? { anc: ancId } : {}),
      }),
    );
  }
  for (let i = 0; i < ancIndices.length; i++) {
    const aIdx = ancIndices[i];
    if (aIdx >= 0 && earliestEpochBit(langMasks[aIdx]) > earliestEpochBit(langMasks[i])) {
      throw new RangeError(
        `Diachronic anc chronology inversion: "${parentLangIds[i]}" predates ancestor "${parentLangIds[aIdx]}"`,
      );
    }
  }

  // Tiers 1 and 2 take the earliest date among their attested descendants
  const subCe: number[] = [];
  const famCe: number[] = [];
  for (let i = 0; i < parentLanguages.length; i++) {
    const { att, firstCe } = parentLanguages[i];
    if (att !== 'attested_written' || firstCe === undefined) continue;
    const s = raw.l[i][2];
    const f = raw.s[s][2];
    subCe[s] = Math.min(subCe[s] ?? firstCe, firstCe);
    famCe[f] = Math.min(famCe[f] ?? firstCe, firstCe);
  }
  subCe.forEach((firstCe, i) => {
    subfamilies[i] = Object.freeze({ ...subfamilies[i], firstCe });
  });
  famCe.forEach((firstCe, i) => {
    families[i] = Object.freeze({ ...families[i], firstCe });
  });

  const dialects: DialectNode[] = [];
  for (let i = 0; i < raw.d.length; i++) {
    const t = assertTuple(raw.d[i], 16, 'dialect');
    const id = assertSafeKey(t[0], 'dialect id');
    const name = assertNonEmptyString(t[1], 'dialect name');
    const pIdx = t[2] as number;
    const parent = typeof pIdx === 'number' && Number.isInteger(pIdx) ? parentLanguages[pIdx] : undefined;
    if (!parent) throw new RangeError(`Dialect "${id}" invalid parentIdx ${String(t[2])}`);
    const glottocode = assertGlottocode(t[3], id);
    const epochs = decodeEpochMask(t[5], id);
    const mask = t[5] as number;
    if ((mask & ~langMasks[pIdx]) !== 0) {
      throw new RangeError(`Dialect "${id}" epoch exceeds parent "${parent.id}"`);
    }
    const sc = decodeScope(t[8], id);
    const coords = assertCoords(t[6], t[7], id);
    dialects.push(
      Object.freeze({
        id,
        tier: 4 as const,
        name,
        parentId: parent.id,
        glottocode,
        att: decodeAtt(t[4], id),
        epochs,
        c: coords,
        sc,
        worldScope: LANGUAGE_SCOPE_TO_WORLD_SCOPE[sc],
        bg: assertHexColor(t[9], 'dialect bg'),
        ink: decodeInk(t[10], id),
        wcag: assertContrast(t[11], 'dialect wcag'),
        borderLight: assertHexColor(t[12], 'dialect borderLight'),
        borderDark: assertHexColor(t[13], 'dialect borderDark'),
        borderContrastLight: assertContrast(t[14], 'dialect borderContrastLight'),
        borderContrastDark: assertContrast(t[15], 'dialect borderContrastDark'),
        // A dialect cannot be attested before its own language
        ...(parent.firstCe !== undefined ? { firstCe: parent.firstCe } : {}),
      }),
    );
  }

  const seenCaseIds = new Set<string>();
  const concordanceCaseStudies: LanguageConcordanceCaseStudy[] = raw.c.map(entry => {
    const t = assertTuple(entry, 8, 'concordanceCase');
    const id = assertSafeKey(t[0], 'concordance case id');
    if (seenCaseIds.has(id)) {
      throw new RangeError(`Duplicate concordance case id "${id}"`);
    }
    seenCaseIds.add(id);
    if (typeof t[2] !== 'string' || !VALID_CONCORDANCE_CLASSES.has(t[2])) {
      throw new RangeError(`Invalid concordance classification "${String(t[2])}" on "${id}"`);
    }
    if (!Array.isArray(t[7])) {
      throw new RangeError(`Concordance case "${id}" familyIdxs must be an array`);
    }
    const famIds = (t[7] as readonly unknown[]).map(idx => {
      const fam = typeof idx === 'number' && Number.isInteger(idx) ? families[idx] : undefined;
      if (!fam) throw new RangeError(`Concordance case "${id}" invalid family index ${String(idx)}`);
      return fam.id;
    });
    return Object.freeze({
      id,
      region: assertNonEmptyString(t[1], 'concordance region'),
      classification: t[2] as LanguageConcordanceClass,
      badgeBg: assertHexColor(t[3], 'concordance badgeBg'),
      badgeInk: decodeInk(t[4], id),
      headline: assertNonEmptyString(t[5], 'concordance headline'),
      mechanismNote: assertNonEmptyString(t[6], 'concordance mechanismNote'),
      familyIds: Object.freeze(famIds),
    });
  });

  const allNodes: readonly LanguageAtlasNode[] = Object.freeze([
    ...families,
    ...subfamilies,
    ...parentLanguages,
    ...dialects,
  ]);

  const byId = Object.create(null) as Record<string, LanguageAtlasNode>;
  const childrenMut = Object.create(null) as Record<string, LanguageAtlasNode[]>;
  const glottoMut = Object.create(null) as Record<string, LanguageAtlasNode[]>;
  const isoMut = Object.create(null) as Record<string, LanguageAtlasNode[]>;
  const ancChildrenMut = Object.create(null) as Record<string, ParentLanguageNode[]>;
  const seenTierGlottocodes = new Set<string>();

  for (let i = 0; i < allNodes.length; i++) {
    const node = allNodes[i];
    if (Object.hasOwn(byId, node.id)) {
      throw new RangeError(`Duplicate language atlas node id "${node.id}"`);
    }
    byId[node.id] = node;
    childrenMut[node.id] = [];

    const gc = node.glottocode.toLowerCase();
    const tierGcKey = `${node.tier}:${gc}`;
    if (seenTierGlottocodes.has(tierGcKey)) {
      throw new RangeError(`Duplicate Glottocode "${gc}" within tier ${node.tier} on node "${node.id}"`);
    }
    seenTierGlottocodes.add(tierGcKey);
    if (!Object.hasOwn(glottoMut, gc)) glottoMut[gc] = [];
    glottoMut[gc].push(node);

    const iso = 'iso' in node && node.iso ? node.iso.toLowerCase() : '';
    if (iso) {
      if (!Object.hasOwn(isoMut, iso)) isoMut[iso] = [];
      isoMut[iso].push(node);
    }
  }

  for (let i = 0; i < allNodes.length; i++) {
    const node = allNodes[i];
    if ('parentId' in node) {
      childrenMut[node.parentId].push(node);
    }
    if (node.tier === 3 && node.anc) {
      if (!Object.hasOwn(ancChildrenMut, node.anc)) ancChildrenMut[node.anc] = [];
      ancChildrenMut[node.anc].push(node);
    }
  }

  // Verify zero cycles in diachronic anc chains
  for (let i = 0; i < parentLanguages.length; i++) {
    const seen = new Set<string>([parentLanguages[i].id]);
    let cur = parentLanguages[i].anc;
    while (cur) {
      if (seen.has(cur)) throw new RangeError(`Cycle in diachronic anc chain at "${parentLanguages[i].id}"`);
      seen.add(cur);
      const ancNode = byId[cur];
      cur = ancNode && ancNode.tier === 3 ? ancNode.anc : undefined;
    }
  }

  const epochBuckets = Object.create(null) as Record<LanguageExtendedEpochId, readonly LanguageAtlasNode[]>;
  const epochCounts = Object.create(null) as Record<LanguageExtendedEpochId, number>;

  for (let ei = 0; ei < LANGUAGE_EPOCH_CHECKPOINT_IDS.length; ei++) {
    const ep = LANGUAGE_EPOCH_CHECKPOINT_IDS[ei];
    const list: LanguageAtlasNode[] = [];
    for (let i = 0; i < allNodes.length; i++) {
      if (allNodes[i].epochs.includes(ep)) list.push(allNodes[i]);
    }
    epochBuckets[ep] = Object.freeze(list);
    epochCounts[ep] = list.length;
  }

  // Construct hierarchy-consistent early_modern (1500 to 1850 CE) continuous bridge
  const emSet = new Set<string>();
  const addWithParents = (node: LanguageAtlasNode): void => {
    let cur: LanguageAtlasNode | undefined = node;
    while (cur && !emSet.has(cur.id)) {
      emSet.add(cur.id);
      cur = 'parentId' in cur ? byId[cur.parentId] : undefined;
    }
  };
  for (let i = 0; i < allNodes.length; i++) {
    const node = allNodes[i];
    const hasMed = node.epochs.includes('medieval');
    const has1900 = node.epochs.includes('modern_1900');
    const earlyAttested =
      node.tier === 3 &&
      has1900 &&
      typeof node.firstCe === 'number' &&
      node.firstCe <= 1850;
    const lateMedievalEarlyModernSurvival =
      node.tier === 3 &&
      hasMed &&
      !has1900 &&
      typeof node.firstCe === 'number' &&
      node.firstCe >= 1300 &&
      node.firstCe <= 1850;
    if ((hasMed && has1900) || earlyAttested || lateMedievalEarlyModernSurvival) {
      addWithParents(node);
    }
  }
  const emList: LanguageAtlasNode[] = [];
  for (let i = 0; i < allNodes.length; i++) {
    if (emSet.has(allNodes[i].id)) emList.push(allNodes[i]);
  }
  epochBuckets.early_modern = Object.freeze(emList);
  epochCounts.early_modern = emList.length;

  const freezeRecordLists = <T>(src: Record<string, T[]>): Readonly<Record<string, readonly T[]>> => {
    const out = Object.create(null) as Record<string, readonly T[]>;
    for (const [k, v] of Object.entries(src)) {
      out[k] = Object.freeze(v);
    }
    return Object.freeze(out);
  };

  let livingCount = 0;
  let isolateCount = 0;
  for (let i = 0; i < families.length; i++) {
    if (families[i].kind === 'living') livingCount++;
    else isolateCount++;
  }

  const summary: LanguageAtlasSummary = Object.freeze({
    schemaVersion: LANGUAGE_ATLAS_SHARD_META.schemaVersion,
    glottologVersion: LANGUAGE_ATLAS_SHARD_META.glottologVersion,
    spdx: LANGUAGE_ATLAS_SHARD_META.spdx,
    commercialSafe: true as const,
    totalNodes: allNodes.length,
    familiesCount: families.length,
    livingFamiliesCount: livingCount,
    ancientIsolatesCount: isolateCount,
    subfamiliesCount: subfamilies.length,
    parentLanguagesCount: parentLanguages.length,
    dialectsCount: dialects.length,
    checkpointCount: epochCheckpoints.length,
    extendedEpochCount: LANGUAGE_EXTENDED_EPOCH_IDS.length,
    concordanceCaseCount: concordanceCaseStudies.length,
    nodeCountsByEpoch: Object.freeze(epochCounts),
  });

  const dataset: LanguageAtlasDataset = Object.freeze({
    epochCheckpoints: Object.freeze(epochCheckpoints),
    families: Object.freeze(families),
    subfamilies: Object.freeze(subfamilies),
    parentLanguages: Object.freeze(parentLanguages),
    dialects: Object.freeze(dialects),
    allNodes,
    concordanceCaseStudies: Object.freeze(concordanceCaseStudies),
    summary,
  });

  return {
    dataset,
    byId: Object.freeze(byId),
    childrenById: freezeRecordLists(childrenMut),
    byGlottocode: freezeRecordLists(glottoMut),
    byIso: freezeRecordLists(isoMut),
    directAncChildrenById: freezeRecordLists(ancChildrenMut),
    nodesByEpoch: Object.freeze(epochBuckets),
  };
}

let cachedIndex: InternalAtlasIndex | null = null;

function getIndex(): InternalAtlasIndex {
  if (!cachedIndex) {
    cachedIndex = buildInternalIndex(decodeLanguageAtlasShardPayload(LANGUAGE_ATLAS_SHARD_Z64));
  }
  return cachedIndex;
}

/**
 * Decode and validate an arbitrary raw-DEFLATE "G25L" shard payload into a full `LanguageAtlasDataset`.
 * Fails closed with `RangeError` on corrupt headers, bombs, broken parent/anc links, or cycles.
 */
export function decodeLanguageAtlasFromShard(
  payloadZ64: string = LANGUAGE_ATLAS_SHARD_Z64,
  maxOutputBytes: number = LANGUAGE_ATLAS_MAX_INFLATED_BYTES,
): LanguageAtlasDataset {
  return buildInternalIndex(decodeLanguageAtlasShardPayload(payloadZ64, maxOutputBytes)).dataset;
}

/** Load the memoized, immutable 4-Tier Glottolog 5.4 Language Atlas dataset (496 verified nodes). */
export function loadLanguageAtlas(): LanguageAtlasDataset {
  return getIndex().dataset;
}

/** Return summary inventory metrics and per-epoch counts for the 4-Tier Language Atlas. */
export function getLanguageAtlasSummary(): LanguageAtlasSummary {
  return getIndex().dataset.summary;
}

/** Look up any node across Tiers 1 to 4 by exact node ID (`fam_*`, `sub_*`, `lang_*`, `dial_*`). */
export function getLanguageNodeById(id: string): LanguageAtlasNode | undefined {
  if (typeof id !== 'string' || id.length === 0) return undefined;
  const idx = getIndex();
  return Object.hasOwn(idx.byId, id) ? idx.byId[id] : undefined;
}

/** Return all nodes at a specific taxonomic tier (`1`=Family, `2`=Subfamily, `3`=Parent, `4`=Dialect). */
export function getLanguageNodesByTier(tier: LanguageTier): readonly LanguageAtlasNode[] {
  const ds = getIndex().dataset;
  switch (tier) {
    case 1:
      return ds.families;
    case 2:
      return ds.subfamilies;
    case 3:
      return ds.parentLanguages;
    case 4:
      return ds.dialects;
    default:
      throw new RangeError(`Invalid LanguageTier "${String(tier)}" (expected 1, 2, 3, or 4)`);
  }
}

/** Return immediate child nodes directly beneath `parentId` in the 4-tier taxonomic tree. */
export function getLanguageChildren(parentId: string): readonly LanguageAtlasNode[] {
  if (typeof parentId !== 'string' || parentId.length === 0) return [];
  const idx = getIndex();
  return Object.hasOwn(idx.childrenById, parentId) ? idx.childrenById[parentId] : [];
}

/** Return the full recursive taxonomic subtree (root followed by all descendants in pre-order). */
export function getLanguageSubtree(rootId: string): readonly LanguageAtlasNode[] {
  const root = getLanguageNodeById(rootId);
  if (!root) return [];
  const idx = getIndex();
  const out: LanguageAtlasNode[] = [];
  const stack: LanguageAtlasNode[] = [root];
  while (stack.length > 0) {
    const cur = stack.pop() as LanguageAtlasNode;
    out.push(cur);
    const kids = Object.hasOwn(idx.childrenById, cur.id) ? idx.childrenById[cur.id] : [];
    for (let i = kids.length - 1; i >= 0; i--) {
      stack.push(kids[i]);
    }
  }
  return out;
}

/** Resolve the 1-to-4-tier hierarchical breadcrumb from Tier 1 Family down to `nodeId`. */
export function getLanguageHierarchyBreadcrumb(nodeId: string): LanguageHierarchyBreadcrumb | undefined {
  const node = getLanguageNodeById(nodeId);
  if (!node) return undefined;
  const idx = getIndex();
  const chain: LanguageAtlasNode[] = [];
  let cur: LanguageAtlasNode | undefined = node;
  while (cur) {
    chain.push(cur);
    cur = 'parentId' in cur ? idx.byId[cur.parentId] : undefined;
  }
  chain.reverse();
  const family = chain[0] as LanguageFamilyNode;
  const subfamily = chain[1] as LanguageSubfamilyNode | undefined;
  const parentLanguage = chain[2] as ParentLanguageNode | undefined;
  const dialect = chain[3] as DialectNode | undefined;
  return {
    family,
    ...(subfamily ? { subfamily } : {}),
    ...(parentLanguage ? { parentLanguage } : {}),
    ...(dialect ? { dialect } : {}),
    chain,
  };
}

/**
 * Filter active language nodes for any of the 11 canonical checkpoints (`S1..modern_2026`)
 * or the continuous `early_modern` (1500 to 1850 CE) bridge, optionally refined by tier,
 * world scope, or epigraphic attestation status.
 */
export function getLanguageNodesByEpoch(
  epoch: LanguageExtendedEpochId,
  options: LanguageEpochQueryOptions = {},
): readonly LanguageAtlasNode[] {
  if (!VALID_EXTENDED_EPOCH_SET.has(String(epoch))) {
    throw new RangeError(`Unknown language atlas epoch "${String(epoch)}"`);
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('Language atlas epoch query options must be an object');
  }
  if (
    options.tier !== undefined &&
    options.tier !== 1 &&
    options.tier !== 2 &&
    options.tier !== 3 &&
    options.tier !== 4
  ) {
    throw new RangeError(`Invalid LanguageTier "${String(options.tier)}"`);
  }
  if (options.attestation !== undefined && !VALID_ATTESTATION_SET.has(String(options.attestation))) {
    throw new RangeError(`Unknown epigraphic attestation status "${String(options.attestation)}"`);
  }
  const scopeCode = normalizeScopeFilter(options.scope);
  const bucket = getIndex().nodesByEpoch[epoch];
  if (options.tier === undefined && scopeCode === undefined && options.attestation === undefined) {
    return bucket;
  }
  return bucket.filter(
    n =>
      (options.tier === undefined || n.tier === options.tier) &&
      (scopeCode === undefined || n.sc === scopeCode) &&
      (options.attestation === undefined || n.att === options.attestation),
  );
}

/**
 * Epoch-aware epigraphic attestation resolver (`LANGUAGE-ATLAS-SPEC.md` Section 2.2).
 * Prevents anachronistic solid-fill certainty before a language's earliest written script
 * (with a 150-year archaeological horizon tolerance).
 */
export function resolveEpochAttestation(
  node: Pick<LanguageNodeBase, 'att'> & { readonly firstCe?: number },
  yearCe: number,
): EpigraphicAttestationStatus {
  if (!node || typeof node !== 'object' || !VALID_ATTESTATION_SET.has(String(node.att))) {
    throw new RangeError(`Invalid language node attestation "${String(node?.att)}"`);
  }
  if (!Number.isFinite(yearCe) || yearCe < -10000 || yearCe > 2500) {
    throw new RangeError(`yearCe "${String(yearCe)}" is outside supported bounds [-10000, 2500]`);
  }
  if (node.att === 'hypothesized_substrate') {
    return 'hypothesized_substrate';
  }
  if (node.att === 'reconstructed_consensus') {
    return 'reconstructed_consensus';
  }
  if (typeof node.firstCe === 'number' && Number.isFinite(node.firstCe) && yearCe < node.firstCe - 150) {
    return 'reconstructed_consensus';
  }
  return 'attested_written';
}

/**
 * Resolve any continuous calendar year (`-5500` to `2026` CE) to its bracketing canonical
 * checkpoints, interpolation weight, and `early_modern` bridge status (`1500 to 1850 CE`).
 */
export function resolveLinguisticYear(yearCe: number): LanguageYearResolution {
  if (!Number.isFinite(yearCe) || yearCe < -10000 || yearCe > 2500) {
    throw new RangeError(`yearCe "${String(yearCe)}" is outside supported bounds [-10000, 2500]`);
  }
  const cps = getIndex().dataset.epochCheckpoints;
  const isEarlyModernBridge = yearCe >= 1500 && yearCe <= 1850;

  if (yearCe <= cps[0].midpointCe) {
    return {
      yearCe,
      nearestCheckpoint: cps[0].id,
      lowerCheckpoint: cps[0].id,
      upperCheckpoint: cps[0].id,
      weightUpper: 0,
      isEarlyModernBridge: false,
      effectiveEpoch: cps[0].id,
    };
  }
  const last = cps[cps.length - 1];
  if (yearCe >= last.midpointCe) {
    return {
      yearCe,
      nearestCheckpoint: last.id,
      lowerCheckpoint: last.id,
      upperCheckpoint: last.id,
      weightUpper: 1,
      isEarlyModernBridge: false,
      effectiveEpoch: last.id,
    };
  }
  for (let i = 0; i < cps.length - 1; i++) {
    const lo = cps[i];
    const hi = cps[i + 1];
    if (yearCe >= lo.midpointCe && yearCe <= hi.midpointCe) {
      const span = hi.midpointCe - lo.midpointCe;
      const w = span > 0 ? (yearCe - lo.midpointCe) / span : 0;
      const nearest = w >= 0.5 ? hi.id : lo.id;
      return {
        yearCe,
        nearestCheckpoint: nearest,
        lowerCheckpoint: lo.id,
        upperCheckpoint: hi.id,
        weightUpper: Math.round(w * 10_000) / 10_000,
        isEarlyModernBridge,
        effectiveEpoch: isEarlyModernBridge ? 'early_modern' : nearest,
      };
    }
  }
  return {
    yearCe,
    nearestCheckpoint: last.id,
    lowerCheckpoint: last.id,
    upperCheckpoint: last.id,
    weightUpper: 1,
    isEarlyModernBridge,
    effectiveEpoch: last.id,
  };
}

/** Look up all language atlas nodes matching a Glottolog 5.4 Glottocode (case-insensitive). */
export function lookupLanguageByGlottocode(glottocode: string): readonly LanguageAtlasNode[] {
  if (typeof glottocode !== 'string') return [];
  const key = glottocode.trim().toLowerCase();
  if (!key) return [];
  const idx = getIndex();
  return Object.hasOwn(idx.byGlottocode, key) ? idx.byGlottocode[key] : [];
}

/** Look up all language atlas nodes matching an ISO 639-3 3-letter code (case-insensitive). */
export function lookupLanguageByIso6393(iso: string): readonly LanguageAtlasNode[] {
  if (typeof iso !== 'string') return [];
  const key = iso.trim().toLowerCase();
  if (!key) return [];
  const idx = getIndex();
  return Object.hasOwn(idx.byIso, key) ? idx.byIso[key] : [];
}

/** Collect all transitive diachronic descendants of a Tier 3 parent language via `anc` links. */
export function getDiachronicDescendants(parentLanguageId: string): readonly ParentLanguageNode[] {
  const start = getLanguageNodeById(parentLanguageId);
  if (!start || start.tier !== 3) return [];
  const idx = getIndex();
  const out: ParentLanguageNode[] = [];
  const visited = new Set<string>([start.id]);
  const queue: ParentLanguageNode[] = [start];
  while (queue.length > 0) {
    const cur = queue.shift() as ParentLanguageNode;
    const kids = Object.hasOwn(idx.directAncChildrenById, cur.id) ? idx.directAncChildrenById[cur.id] : [];
    for (let i = 0; i < kids.length; i++) {
      if (!visited.has(kids[i].id)) {
        visited.add(kids[i].id);
        out.push(kids[i]);
        queue.push(kids[i]);
      }
    }
  }
  return out;
}

/**
 * Resolve the complete diachronic ancestor chain (`anc`) and descendants for a Tier 3 parent language
 * (or for a Tier 4 dialect via its parent language).
 */
export function getDiachronicAncestryChain(nodeId: string): LanguageLineageResult | undefined {
  const raw = getLanguageNodeById(nodeId);
  if (!raw) return undefined;
  let target: ParentLanguageNode | undefined;
  if (raw.tier === 3) {
    target = raw;
  } else if (raw.tier === 4) {
    const parent = getLanguageNodeById(raw.parentId);
    if (parent && parent.tier === 3) target = parent;
  }
  if (!target) return undefined;

  const idx = getIndex();
  const chain: ParentLanguageNode[] = [target];
  let cur: ParentLanguageNode | undefined = target;
  while (cur && cur.anc) {
    const prev: LanguageAtlasNode | undefined = Object.hasOwn(idx.byId, cur.anc) ? idx.byId[cur.anc] : undefined;
    if (!prev || prev.tier !== 3) break;
    chain.push(prev);
    cur = prev;
  }
  chain.reverse();

  const predecessor = target.anc && Object.hasOwn(idx.byId, target.anc)
    ? (idx.byId[target.anc] as ParentLanguageNode)
    : undefined;
  const directDescendants = Object.hasOwn(idx.directAncChildrenById, target.id)
    ? idx.directAncChildrenById[target.id]
    : [];
  const allDescendants = getDiachronicDescendants(target.id);

  return {
    node: target,
    ...(predecessor ? { predecessor } : {}),
    ancestorsRootToNode: chain,
    directDescendants,
    allDescendants,
  };
}

/** Return verified WCAG ink and SC 1.4.11 Light/Dark rim swatch metadata for any language node. */
export function getLanguageSwatch(nodeId: string): LanguageSwatch | undefined {
  const node = getLanguageNodeById(nodeId);
  if (!node) return undefined;
  return {
    id: node.id,
    tier: node.tier,
    bg: node.bg,
    ink: node.ink,
    wcag: node.wcag,
    borderLight: node.borderLight,
    borderDark: node.borderDark,
    borderContrastLight: node.borderContrastLight,
    borderContrastDark: node.borderContrastDark,
    ...(node.tier === 1 ? { slot: node.slot } : {}),
  };
}

/** List curated Genes-vs-Languages concordance case studies, optionally filtered by Tier 1 family ID. */
export function listLanguageConcordanceCases(
  familyId?: string,
): readonly LanguageConcordanceCaseStudy[] {
  const cases = getIndex().dataset.concordanceCaseStudies;
  if (!familyId) return cases;
  return cases.filter(c => c.familyIds.includes(familyId));
}

/**
 * Diacritic-folding local search across all 496 language nodes (matching ID, name, Glottocode,
 * ISO 639-3, script, and scholarly note) with optional epoch, tier, scope, attestation, and limit filters.
 */
export function searchLanguageAtlas(
  query: string,
  options: LanguageQueryOptions = {},
): readonly LanguageAtlasNode[] {
  if (typeof query !== 'string') {
    throw new RangeError('Search query must be a string');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('Language atlas search options must be an object');
  }
  const pool =
    options.epoch !== undefined
      ? getLanguageNodesByEpoch(options.epoch, {
          tier: options.tier,
          scope: options.scope,
          attestation: options.attestation,
        })
      : (() => {
          if (
            options.tier !== undefined &&
            options.tier !== 1 &&
            options.tier !== 2 &&
            options.tier !== 3 &&
            options.tier !== 4
          ) {
            throw new RangeError(`Invalid LanguageTier "${String(options.tier)}"`);
          }
          if (options.attestation !== undefined && !VALID_ATTESTATION_SET.has(String(options.attestation))) {
            throw new RangeError(`Unknown epigraphic attestation status "${String(options.attestation)}"`);
          }
          const scopeCode = normalizeScopeFilter(options.scope);
          return getIndex().dataset.allNodes.filter(
            n =>
              (options.tier === undefined || n.tier === options.tier) &&
              (scopeCode === undefined || n.sc === scopeCode) &&
              (options.attestation === undefined || n.att === options.attestation),
          );
        })();

  const q = foldAsciiSearch(query);
  const limit =
    options.limit !== undefined
      ? Number.isInteger(options.limit) && options.limit >= 1
        ? options.limit
        : (() => {
            throw new RangeError(`Invalid search limit "${String(options.limit)}"`);
          })()
      : pool.length;

  if (!q) return pool.slice(0, limit);

  const hits: LanguageAtlasNode[] = [];
  for (let i = 0; i < pool.length && hits.length < limit; i++) {
    const n = pool[i];
    const iso = 'iso' in n && n.iso ? n.iso : '';
    const script = n.tier === 3 && n.script ? n.script : '';
    const note = n.tier === 1 ? n.note : '';
    const hay = foldAsciiSearch(`${n.id} ${n.name} ${n.glottocode} ${iso} ${script} ${note}`);
    if (hay.includes(q)) hits.push(n);
  }
  return hits;
}
