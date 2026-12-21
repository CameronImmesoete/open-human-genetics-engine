/**
 * Pure-TypeScript declarative GenUI scene builders for all 10 `open-human-genetics-engine`
 * domains (`7` core/v2.4+/v2.6+ incl. `M64` `.ohge` shards and non-clinical rsID Explorer +
 * `3` Studio 11 frontier modules) plus `validateGenUiCitations` union verifier (`./genui/builders`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

import {
  MODERN_1900_DISCLAIMER,
  MODERN_2026_DISCLAIMER,
  PRIMARY_STATISTICAL_SOURCES,
  type AlternativeModernPopulation,
  type DemographicConstituent,
} from '../alternativeModernEras.js';
import { G25_CITATIONS } from '../citations.js';
import {
  FRAME_EQUILIBRIUM_CAVEAT,
  FRAME_MIGRATION_CITATIONS,
  MAX_FRAME_DEMES,
  type FrameMigrationResult,
} from '../frameMigration.js';
import { HAPLOGROUP_CITATIONS, YDNA_INTERPRETIVE_CAVEAT } from '../haplogroups.js';
import { HISTORICAL_FIGURES, HISTORICAL_FIGURE_CITATIONS } from '../historicalFigures.js';
import type { SourceIdentifiabilityResult } from '../identifiability.js';
import { LANGUAGE_ATLAS_CITATIONS } from '../languageAtlas.js';
import { M64_CITATIONS } from '../m64Citations.js';
import { M64_SHARD_MANIFEST, type M64ShardManifestEntry } from '../m64Manifest.js';
import { G25_ENGINE_MANIFEST } from '../manifest.js';
import {
  MTDNA_CITATIONS,
  MTDNA_INTERPRETIVE_CAVEAT,
  type MtDnaDiversityMapResult,
  type SexBiasedContrastResult,
} from '../mtdna.js';
import { EMBARGOED_DOI_SET, type OhgePooledRow } from '../ohgeDecode.js';
import {
  OPEN_BASIS_PANE_CITATIONS,
  type OpenBasisPaneAnalysisResult,
} from '../openBasisPane.js';
import type { PcaModel10, PcaPoint10 } from '../pca.js';
import {
  PHYLOTREE_AUDITOR_CITATIONS,
  PHYLOTREE_NON_CLINICAL_NOTICE,
  type PhylotreeAuditResult,
} from '../phylotreeAuditor.js';
import type {
  EmpiricalHorizonTableResult,
  LineageTransitionResult,
  PrehistoricContactGridResult,
} from '../prehistoricAtlas.js';
import { loadRsidExplorerCatalog } from '../rsidExplorer.js';
import {
  NON_CLINICAL_FDA_POLICY_NOTICE,
  type NonClinicalRsidAnalysisResult,
  type NonClinicalRsidCatalog,
} from '../rsidExplorerNonClinical.js';
import type { RsidMarkerRecord } from '../rsidExplorerTypes.js';
import { TRAIT_CITATIONS } from '../traitCitations.js';
import { GENOME_PRIVACY_DISCLAIMER } from '../traitsCatalog.js';
import type {
  AdmixtureDiffResult,
  AdmixtureFitResult,
  CitationRecord,
  HaplogroupKrigingResult,
  HaplogroupMapPoint,
} from '../types.js';
import {
  containsEmbargoedDoi,
  formatCoarseDistanceBand,
  quantizeCoarseDistanceBandMidpoint,
  scrubSceneForPrivacy,
} from './privacy.js';
import {
  GENUI_AST_LIMITS,
  GENUI_COLOR_TOKEN_IDS,
  GENUI_GLYPH_SHAPES,
  GENUI_SCHEMA_VERSION,
  normalizeZero,
  type AdmixtureBarNode,
  type AtlasSnapshotNode,
  type CitationLedgerNode,
  type ComparisonTableNode,
  type GenUiAdcPenalty,
  type GenUiAttributionV1,
  type GenUiColorTokenId,
  type GenUiContinentalAfPop,
  type GenUiFrozenSnapshotV1,
  type GenUiGlyphShape,
  type GenUiNodeV1,
  type GenUiProvenanceTier,
  type GenUiSceneV1,
  type MetricStripNode,
  type PcaMiniPlotNode,
  type RsidExplorerCardNode,
} from './schema.js';
import { compileLineageStoryboard } from './storyboard.js';
import { isEmbargoedDoi, sanitizeExternalHref, validateGenUiSceneV1 } from './validator.js';

export interface GenUiBuilderOptions {
  readonly sceneId?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly includePrivateCoords?: boolean;
  readonly targetOrigin?: 'public' | 'custom';
  readonly createdIso?: string;
  readonly attribution?: Partial<GenUiAttributionV1>;
  readonly frozenSnapshot?: GenUiFrozenSnapshotV1;
}

const DEFAULT_CREATED_ISO = '2026-12-19T00:00:00.000Z';

function colorAt(idx: number): GenUiColorTokenId {
  return GENUI_COLOR_TOKEN_IDS[idx % GENUI_COLOR_TOKEN_IDS.length];
}

function glyphAt(idx: number): GenUiGlyphShape {
  return GENUI_GLYPH_SHAPES[idx % GENUI_GLYPH_SHAPES.length];
}

function formatRegionDisplayName(scopeOrRegion: string): string {
  const key = scopeOrRegion.trim().toLowerCase();
  if (key === 'sub_saharan_africa' || key === 'africa') return 'Africa';
  if (key === 'mena') return 'MENA';
  if (key === 'south_asia') return 'South Asia';
  if (key === 'east_asia') return 'East Asia';
  if (key === 'southeast_asia') return 'Southeast Asia';
  if (key === 'europe') return 'Europe';
  if (key === 'mediterranean') return 'Mediterranean';
  if (key === 'americas') return 'Americas';
  if (key === 'eurasia') return 'Eurasia';
  if (key === 'world') return 'World';
  if (key === 'global') return 'Global';
  return scopeOrRegion.slice(0, 64);
}

function formatRegionSlug(scopeOrRegion: string): string {
  const key = scopeOrRegion.trim().toLowerCase();
  if (key === 'sub_saharan_africa') return 'africa';
  return key.replace(/[^a-z0-9_.-]/g, '_').slice(0, 32) || 'region';
}

/**
 * Exact/ancestor phylogenetic clade matcher supporting multi-clade records (`I1-M253, R1a-Z284`)
 * and parenthetical aliases while rejecting fabricated or swapped sibling subclades (`I1-FAKE999`
 * against `I1-FT396000`, `R1b-L21` against `R1b-DF19`).
 */
function matchesVerifiedClade(actualField: string | undefined, claimedClade: string): boolean {
  const claimed = claimedClade.trim().toUpperCase().replace(/\*+$/, '');
  if (!claimed || !actualField) return false;
  const fullActual = actualField.trim().toUpperCase().replace(/\*+$/, '');
  if (claimed === fullActual) return true;

  const cladeTokenRe = /^[A-Z][A-Z0-9-]{0,24}$/;
  const rawTokens: string[] = [];

  // Extract outer comma/semicolon-separated clade tokens outside parenthetical notes.
  const outerPart = fullActual.replace(/\([^)]*\)/g, ',');
  for (const part of outerPart.split(/[,;]+/)) {
    const clean = part.trim().replace(/\*+$/, '');
    if (cladeTokenRe.test(clean)) rawTokens.push(clean);
  }

  // Extract parenthetical aliases ONLY when every slash/comma-separated segment inside () is a clade token
  // (keeps aliases like "(I1a2b1c)" while ignoring prose like "(basal pre-R1/R2)" or "(WHG branch)").
  const parenRe = /\(([^)]+)\)/g;
  let pm: RegExpExecArray | null;
  while ((pm = parenRe.exec(fullActual)) !== null) {
    const segs = pm[1]
      .split(/[,;/]+/)
      .map(s => s.trim().replace(/\*+$/, ''))
      .filter(Boolean);
    if (segs.length > 0 && segs.every(s => cladeTokenRe.test(s))) {
      for (const s of segs) rawTokens.push(s);
    }
  }

  if (rawTokens.length === 0) return false;
  const claimedHasHyphen = claimed.includes('-');
  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (tok === claimed) return true;
    if (claimedHasHyphen) {
      if (tok.startsWith(`${claimed}-`)) return true;
    } else {
      if (tok.startsWith(`${claimed}-`)) return true;
      if (tok.startsWith(claimed) && tok.length > claimed.length) {
        const nextCh = tok.charCodeAt(claimed.length);
        const isDigit = nextCh >= 48 && nextCh <= 57;
        const isLetter = nextCh >= 65 && nextCh <= 90;
        const prevCh = claimed.charCodeAt(claimed.length - 1);
        const prevIsDigit = prevCh >= 48 && prevCh <= 57;
        if ((prevIsDigit && isLetter) || (!prevIsDigit && isDigit)) return true;
      }
    }
  }
  return false;
}

function safeSceneId(fallback: string, custom?: string): string {
  const raw = (custom ?? fallback).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64);
  return raw.length > 0 ? raw : 'genui_scene';
}

function defaultAttribution(partial?: Partial<GenUiAttributionV1>): GenUiAttributionV1 {
  return {
    agentName: (partial?.agentName ?? 'open-human-genetics-engine').slice(0, GENUI_AST_LIMITS.maxLabelChars),
    ...(partial?.agentRuntime ? { agentRuntime: partial.agentRuntime.slice(0, GENUI_AST_LIMITS.maxLabelChars) } : {}),
    plumbingNoticeVersion: 'v1',
  };
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return normalizeZero(Math.max(0, Math.min(100, Math.round(val * 100) / 100)));
}

function toCitationEntries(records: readonly CitationRecord[], limit = 12): CitationLedgerNode['entries'] {
  const seen = new Set<string>();
  const out: Array<{
    readonly citationId: string;
    readonly shortLabel: string;
    readonly doi?: string;
    readonly year?: number;
  }> = [];
  for (let i = 0; i < records.length && out.length < limit; i++) {
    const rec = records[i];
    if (!rec || seen.has(rec.id)) continue;
    const cleanDoi = typeof rec.doi === 'string' ? rec.doi.trim() : '';
    if (cleanDoi && (EMBARGOED_DOI_SET.has(cleanDoi.toLowerCase()) || isEmbargoedDoi(cleanDoi))) continue;
    seen.add(rec.id);
    out.push({
      citationId: rec.id.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64),
      shortLabel: `${rec.authors.split(',')[0]} (${rec.year}) ${rec.journal}`.slice(0, GENUI_AST_LIMITS.maxTitleChars),
      ...(cleanDoi ? { doi: cleanDoi } : {}),
      ...(Number.isInteger(rec.year) && rec.year >= 1800 && rec.year <= 2100 ? { year: rec.year } : {}),
    });
  }
  if (out.length === 0) {
    out.push({
      citationId: 'mallick2024aadr',
      shortLabel: 'Mallick et al. (2024) Scientific Data (AADR)',
      doi: '10.1038/s41597-024-03031-7',
      year: 2024,
    });
  }
  return out;
}

function finalizeScene(
  rawScene: GenUiSceneV1,
  includePrivateCoords: boolean,
): GenUiSceneV1 {
  const validated = validateGenUiSceneV1(rawScene);
  return scrubSceneForPrivacy(validated, {
    includePrivateCoords,
    allowRamOnlyTainted: false,
  });
}

// ============================================================================
// Citation & Historical-Figure Clade Union Verifier (`H8-A-14`)
// ============================================================================

interface UnifiedCitationIndex {
  readonly byId: Readonly<Record<string, string>>;
  readonly doiSet: ReadonlySet<string>;
}

let cachedCitationIndex: UnifiedCitationIndex | null = null;

function getUnifiedCitationIndex(): UnifiedCitationIndex {
  if (cachedCitationIndex) return cachedCitationIndex;
  const byId = Object.create(null) as Record<string, string>;
  const doiSet = new Set<string>();

  const ingestMap = (map: Readonly<Record<string, { readonly id?: string; readonly doi?: string; readonly url?: string }>>): void => {
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const rec = map[k];
      if (!rec) continue;
      const doi = typeof rec.doi === 'string' ? rec.doi.trim().toLowerCase() : '';
      if (doi && !EMBARGOED_DOI_SET.has(doi)) {
        byId[k] = doi;
        if (typeof rec.id === 'string' && rec.id) byId[rec.id] = doi;
        doiSet.add(doi);
      } else if (typeof rec.url === 'string' && rec.url.startsWith('https://')) {
        byId[k] = rec.url;
      }
    }
  };

  ingestMap(G25_CITATIONS);
  ingestMap(M64_CITATIONS);
  ingestMap(HAPLOGROUP_CITATIONS);
  ingestMap(MTDNA_CITATIONS);
  ingestMap(HISTORICAL_FIGURE_CITATIONS);
  ingestMap(TRAIT_CITATIONS);
  ingestMap(PRIMARY_STATISTICAL_SOURCES);
  ingestMap(OPEN_BASIS_PANE_CITATIONS);
  ingestMap(FRAME_MIGRATION_CITATIONS);
  ingestMap(PHYLOTREE_AUDITOR_CITATIONS);
  ingestMap(LANGUAGE_ATLAS_CITATIONS);

  const rsidCatalog = loadRsidExplorerCatalog();
  ingestMap(rsidCatalog.citations);

  cachedCitationIndex = Object.freeze({
    byId: Object.freeze(byId),
    doiSet,
  });
  return cachedCitationIndex;
}

export interface GenUiCitationVerificationEntry {
  readonly citationId: string;
  readonly doi?: string;
  readonly href?: string;
  readonly tier: GenUiProvenanceTier;
  readonly reason?: string;
}

export interface GenUiCitationReport {
  readonly ok: boolean;
  readonly provenanceTier: GenUiProvenanceTier;
  readonly verifiedCount: number;
  readonly unverifiedCount: number;
  readonly embargoedDois: readonly string[];
  readonly unverifiedDois: readonly string[];
  readonly cladeMismatches: readonly string[];
  readonly entries: readonly GenUiCitationVerificationEntry[];
}

export interface ValidateGenUiCitationsOptions {
  readonly extraReferences?: readonly { readonly citationId?: string; readonly doi?: string }[];
}

/**
 * Verify all `CitationLedger` entries and `AtlasSnapshot` `figureId`/`claimedClade` pins
 * against the unified non-embargoed engine bibliography (`G25_CITATIONS` + `M64_CITATIONS` +
 * `rsidExplorer` + `HAPLOGROUP_CITATIONS` + `MTDNA_CITATIONS` + `HISTORICAL_FIGURE_CITATIONS` +
 * `TRAIT_CITATIONS` + `PRIMARY_STATISTICAL_SOURCES` + Studio 11 + Language Atlas).
 */
export function validateGenUiCitations(
  scene: GenUiSceneV1,
  options: ValidateGenUiCitationsOptions = {},
): GenUiCitationReport {
  if (scene === null || typeof scene !== 'object' || Array.isArray(scene)) {
    throw new RangeError('validateGenUiCitations requires a GenUiSceneV1 object.');
  }
  const index = getUnifiedCitationIndex();
  const extraDoiSet = new Set<string>();
  const extraById = Object.create(null) as Record<string, string>;
  if (Array.isArray(options.extraReferences)) {
    for (let i = 0; i < options.extraReferences.length; i++) {
      const ref = options.extraReferences[i];
      if (!ref || typeof ref !== 'object') continue;
      const doi = typeof ref.doi === 'string' ? ref.doi.trim().toLowerCase() : '';
      if (doi && !EMBARGOED_DOI_SET.has(doi)) {
        extraDoiSet.add(doi);
        if (typeof ref.citationId === 'string' && ref.citationId) extraById[ref.citationId] = doi;
      }
    }
  }

  const figureById = new Map(HISTORICAL_FIGURES.map(f => [f.id, f]));
  const entries: GenUiCitationVerificationEntry[] = [];
  const embargoedDois: string[] = [];
  const unverifiedDois: string[] = [];
  const cladeMismatches: string[] = [];
  let verifiedCount = 0;
  let unverifiedCount = 0;

  for (let i = 0; i < scene.nodes.length; i++) {
    const node = scene.nodes[i];
    if (node.type === 'CitationLedger') {
      for (let j = 0; j < node.entries.length; j++) {
        const ent = node.entries[j];
        const rawDoi = ent.doi ? ent.doi.trim() : undefined;
        const lowerDoi = rawDoi ? rawDoi.toLowerCase() : undefined;

        if (
          rawDoi &&
          (EMBARGOED_DOI_SET.has(lowerDoi as string) ||
            isEmbargoedDoi(rawDoi) ||
            containsEmbargoedDoi(rawDoi))
        ) {
          embargoedDois.push(rawDoi);
          unverifiedCount += 1;
          entries.push(
            Object.freeze({
              citationId: ent.citationId,
              doi: rawDoi,
              tier: 'agent_unverified',
              reason: 'EMBARGOED_DOI',
            }),
          );
          continue;
        }

        const hasKnownId =
          Object.hasOwn(index.byId, ent.citationId) || Object.hasOwn(extraById, ent.citationId);
        const expectedDoiForId = Object.hasOwn(index.byId, ent.citationId)
          ? index.byId[ent.citationId]
          : Object.hasOwn(extraById, ent.citationId)
            ? extraById[ent.citationId]
            : undefined;

        if (rawDoi && lowerDoi) {
          let href: string | undefined;
          try {
            href = sanitizeExternalHref(rawDoi);
          } catch {
            unverifiedDois.push(rawDoi);
            unverifiedCount += 1;
            entries.push(
              Object.freeze({
                citationId: ent.citationId,
                doi: rawDoi,
                tier: 'agent_unverified',
                reason: 'MALFORMED_DOI',
              }),
            );
            continue;
          }

          const doiKnown = index.doiSet.has(lowerDoi) || extraDoiSet.has(lowerDoi);
          const idMatches = !hasKnownId || !expectedDoiForId || !expectedDoiForId.startsWith('10.') || expectedDoiForId === lowerDoi;
          if (doiKnown && idMatches) {
            verifiedCount += 1;
            entries.push(
              Object.freeze({
                citationId: ent.citationId,
                doi: rawDoi,
                href,
                tier: 'engine_verified',
              }),
            );
          } else {
            unverifiedDois.push(rawDoi);
            unverifiedCount += 1;
            entries.push(
              Object.freeze({
                citationId: ent.citationId,
                doi: rawDoi,
                tier: 'agent_unverified',
                reason: doiKnown ? 'CITATION_ID_DOI_MISMATCH' : 'UNVERIFIED_DOI',
              }),
            );
          }
        } else if (hasKnownId) {
          verifiedCount += 1;
          entries.push(
            Object.freeze({
              citationId: ent.citationId,
              tier: 'engine_verified',
            }),
          );
        } else {
          unverifiedCount += 1;
          entries.push(
            Object.freeze({
              citationId: ent.citationId,
              tier: 'agent_unverified',
              reason: 'UNKNOWN_CITATION_ID',
            }),
          );
        }
      }
    } else if (node.type === 'AtlasSnapshot') {
      for (let j = 0; j < node.markers.length; j++) {
        const mk = node.markers[j];
        if (!mk.figureId) continue;
        const fig = figureById.get(mk.figureId);
        if (!fig) {
          cladeMismatches.push(`Unknown historical figureId "${mk.figureId}"`);
          continue;
        }
        if (mk.claimedClade) {
          if (!matchesVerifiedClade(fig.yHaplogroup, mk.claimedClade)) {
            cladeMismatches.push(
              `Figure "${mk.figureId}" claimed clade "${mk.claimedClade}" mismatches verified "${fig.yHaplogroup ?? 'unassigned'}"`,
            );
          }
        }
      }
    }
  }

  const ok = embargoedDois.length === 0 && unverifiedDois.length === 0 && cladeMismatches.length === 0 && unverifiedCount === 0;
  return Object.freeze({
    ok,
    provenanceTier: ok ? 'engine_verified' : 'agent_unverified',
    verifiedCount,
    unverifiedCount,
    embargoedDois: Object.freeze(embargoedDois),
    unverifiedDois: Object.freeze(unverifiedDois),
    cladeMismatches: Object.freeze(cladeMismatches),
    entries: Object.freeze(entries),
  });
}

// ============================================================================
// 1. Admixture GenUI Scene Builder
// ============================================================================

export interface BuildAdmixtureSceneInput {
  readonly fit: AdmixtureFitResult;
  readonly presetId: string;
  readonly diff?: AdmixtureDiffResult;
  readonly identifiability?: SourceIdentifiabilityResult;
  readonly pcaModel?: PcaModel10;
  readonly pcaPoints?: readonly PcaPoint10[];
  readonly nearestDistances?: readonly { readonly label: string; readonly distance: number }[];
  readonly citationIds?: readonly string[];
}

export function buildAdmixtureGenUiScene(
  input: BuildAdmixtureSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || !input.fit) {
    throw new RangeError('buildAdmixtureGenUiScene requires a valid AdmixtureFitResult.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const isCustomTarget = options.targetOrigin === 'custom';
  const fit = input.fit;

  const activeShares = [...fit.shares]
    .filter(s => s.share > 0.0005)
    .sort((a, b) => b.share - a.share)
    .slice(0, GENUI_AST_LIMITS.maxArrayItems);

  const topShare = activeShares[0];
  const nodes: GenUiNodeV1[] = [];

  const kpiItems: MetricStripNode['items'][number][] = [
    {
      label: 'L2 Fit Distance',
      value: isCustomTarget && !includePrivateCoords
        ? formatCoarseDistanceBand(fit.distance)
        : normalizeZero(fit.distance).toFixed(4),
      tone: fit.distance < 0.025 ? 'emerald' : fit.distance <= 0.05 ? 'gold' : 'amber',
    },
    { label: 'ADC Penalty', value: `${normalizeZero(fit.adcPenalty)}x`, tone: 'navy' },
    {
      label: 'Top Source',
      value: topShare ? `${topShare.group} (${clampPct(topShare.share * 100).toFixed(1)}%)` : 'None',
      tone: 'teal',
    },
  ];
  if (input.identifiability) {
    kpiItems.push({
      label: 'Collinearity Risk',
      value: input.identifiability.riskTier.toUpperCase(),
      tone:
        input.identifiability.riskTier === 'low'
          ? 'emerald'
          : input.identifiability.riskTier === 'moderate'
            ? 'amber'
            : 'violet',
    });
  }

  nodes.push({
    id: 'admixture_kpis',
    type: 'MetricStrip',
    title: 'Model Fit Summary',
    sourceKind: 'v2_core',
    items: kpiItems,
  });

  const segments: AdmixtureBarNode['segments'] =
    activeShares.length > 0
      ? activeShares.map((s, idx) => ({
          group: s.group.slice(0, GENUI_AST_LIMITS.maxLabelChars),
          sharePct: clampPct(s.share * 100),
          tone: colorAt(idx),
        }))
      : [{ group: 'Unmodeled', sharePct: 100, tone: 'slate' }];

  const isPrivateRedactedTarget = isCustomTarget && !includePrivateCoords;
  const clampedFitDist = normalizeZero(Math.max(0, Math.min(10, fit.distance)));
  nodes.push({
    id: 'admixture_bar',
    type: 'AdmixtureBar',
    title: 'Admixture Proportions',
    span: 2,
    sourceKind: 'v2_core',
    targetLabel: (isPrivateRedactedTarget ? 'Private Target (Redacted)' : fit.targetLabel).slice(
      0,
      GENUI_AST_LIMITS.maxLabelChars,
    ),
    presetId: input.presetId.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64),
    adcPenalty: fit.adcPenalty as GenUiAdcPenalty,
    fitDistance: isPrivateRedactedTarget
      ? quantizeCoarseDistanceBandMidpoint(clampedFitDist)
      : clampedFitDist,
    ...(isPrivateRedactedTarget ? { fitDistanceBand: formatCoarseDistanceBand(clampedFitDist) } : {}),
    ...(input.identifiability ? { riskTier: input.identifiability.riskTier } : {}),
    segments,
  });

  // 2D projected PCA points only (never raw 25D coordinates)
  if (input.pcaModel && Array.isArray(input.pcaPoints) && input.pcaPoints.length > 0) {
    const pts = input.pcaPoints
      .filter(pt => !(isCustomTarget && !includePrivateCoords && pt.kind === 'user'))
      .slice(0, GENUI_AST_LIMITS.maxPlotPoints);
    if (pts.length > 0) {
      const groupColorMap = new Map<string, number>();
      const plotNode: PcaMiniPlotNode = {
        id: 'admixture_pca',
        type: 'PcaMiniPlot',
        title: 'PC1 vs PC2 Reference Projection',
        sourceKind: 'v2_core',
        xAxisLabel: 'PC1',
        yAxisLabel: 'PC2',
        xVariancePct: clampPct(input.pcaModel.variancePct10[0] ?? input.pcaModel.variancePct[0]),
        yVariancePct: clampPct(input.pcaModel.variancePct10[1] ?? input.pcaModel.variancePct[1]),
        points: pts.map(pt => {
          let gIdx = groupColorMap.get(pt.group);
          if (gIdx === undefined) {
            gIdx = groupColorMap.size;
            groupColorMap.set(pt.group, gIdx);
          }
          return {
            label: pt.label.slice(0, GENUI_AST_LIMITS.maxLabelChars),
            x: normalizeZero(Math.round((pt.coords10[0] ?? pt.projected[0]) * 10000) / 10000),
            y: normalizeZero(Math.round((pt.coords10[1] ?? pt.projected[1]) * 10000) / 10000),
            group: pt.group.slice(0, GENUI_AST_LIMITS.maxLabelChars),
            tone: colorAt(gIdx),
            glyph: glyphAt(gIdx),
            isTarget: pt.kind === 'user',
          };
        }),
      };
      nodes.push(plotNode);
    }
  }

  // Optional diff or coarse-banded proximity table (`H3-B-05` Gate A: max 3 coarse bands for private targets)
  if (input.diff && input.diff.deltas.length > 0) {
    const tbl: ComparisonTableNode = {
      id: 'admixture_diff',
      type: 'ComparisonTable',
      title: 'Model Share Comparison',
      sourceKind: 'v2_core',
      columns: [
        { label: 'Group', align: 'left' },
        { label: 'Baseline %', align: 'right' },
        { label: 'Custom %', align: 'right' },
        { label: 'Delta %', align: 'right' },
      ],
      rows: input.diff.deltas.slice(0, GENUI_AST_LIMITS.maxTableRows).map(d => [
        d.group.slice(0, 64),
        `${clampPct(d.baselineShare * 100).toFixed(1)}%`,
        `${clampPct(d.customShare * 100).toFixed(1)}%`,
        `${d.deltaShare >= 0 ? '+' : ''}${(normalizeZero(d.deltaShare) * 100).toFixed(1)}%`,
      ]),
    };
    nodes.push(tbl);
  } else if (Array.isArray(input.nearestDistances) && input.nearestDistances.length > 0) {
    const isPrivateBanded = isCustomTarget && !includePrivateCoords;
    const rows = input.nearestDistances
      .slice(0, isPrivateBanded ? 3 : 10)
      .map(row => [
        row.label.slice(0, 64),
        isPrivateBanded ? formatCoarseDistanceBand(row.distance) : normalizeZero(row.distance).toFixed(4),
      ]);
    nodes.push({
      id: 'admixture_proximity',
      type: 'ComparisonTable',
      title: isPrivateBanded ? 'Coarse Reference Distance Bands (Trilateration-Safe)' : 'Nearest Reference Distances',
      sourceKind: 'v2_core',
      columns: [
        { label: 'Reference', align: 'left' },
        { label: isPrivateBanded ? 'Distance Band' : 'L2 Distance', align: 'right' },
      ],
      rows,
    });
  }

  const citRecords: CitationRecord[] = [];
  const requestedIds = input.citationIds ?? ['mallick2024aadr', 'lazaridis2014', 'haak2015'];
  for (let i = 0; i < requestedIds.length; i++) {
    const rec = G25_CITATIONS[requestedIds[i]];
    if (rec) citRecords.push(rec);
  }
  nodes.push({
    id: 'admixture_citations',
    type: 'CitationLedger',
    title: 'Primary References',
    sourceKind: 'v2_core',
    entries: toCitationEntries(citRecords),
  });

  const caveatText =
    input.identifiability?.riskTier === 'high'
      ? `High source collinearity detected (condition number ${input.identifiability.conditionNumber.toFixed(1)}): alternative linear combinations of closely related sources can yield near-identical L2 distances. Verify stability across ADC penalties and formal qpAdm.`
      : 'Global25 PCA simplex fits summarize geometric coordinate affinity relative to selected reference sources; they are descriptive projections rather than formal cladistic f-statistics.';

  nodes.push({
    id: 'admixture_caveat',
    type: 'CaveatBanner',
    severity: input.identifiability?.riskTier === 'high' ? 'critical' : 'caution',
    caveatId: 'admixture_identifiability',
    sourceKind: 'v2_core',
    text: caveatText,
  });

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('admixture_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Admixture Brief: ${isCustomTarget && !includePrivateCoords ? 'Private Target' : fit.targetLabel}`).slice(
        0,
        GENUI_AST_LIMITS.maxTitleChars,
      ),
      ...(options.subtitle ? { subtitle: options.subtitle.slice(0, GENUI_AST_LIMITS.maxSubtitleChars) } : {}),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: isCustomTarget && !includePrivateCoords ? 'private_redacted' : 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    includePrivateCoords,
  );
}

// ============================================================================
// 2. Maternal mtDNA GenUI Scene Builder
// ============================================================================

export interface BuildMtDnaSceneInput {
  readonly diversity?: MtDnaDiversityMapResult;
  readonly sexBias?: SexBiasedContrastResult;
  readonly points?: readonly HaplogroupMapPoint[];
  readonly epoch?: string;
  readonly region?: string;
}

export function buildMtDnaGenUiScene(
  input: BuildMtDnaSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || (!input.diversity && !input.sexBias && !input.points)) {
    throw new RangeError('buildMtDnaGenUiScene requires diversity, sexBias, or points input.');
  }
  const region = input.diversity?.region ?? input.sexBias?.region ?? input.region ?? 'europe';
  const regionDisplay = formatRegionDisplayName(String(region));
  const epoch = input.diversity?.epoch ?? input.sexBias?.toEpoch ?? input.epoch ?? 'iron_age';
  const bounds = input.diversity?.bounds ?? input.sexBias?.bounds ?? { minLon: -12, maxLon: 45, minLat: 34, maxLat: 68 };
  const nodes: GenUiNodeV1[] = [];

  const kpis: MetricStripNode['items'][number][] = [
    { label: 'Region', value: regionDisplay, tone: 'navy' },
    { label: 'Epoch', value: String(epoch), tone: 'teal' },
  ];
  if (input.diversity) {
    kpis.push(
      { label: 'Sites', value: String(input.diversity.points.length), tone: 'gold' },
      { label: `Mean ${input.diversity.metric.toUpperCase()} H`, value: normalizeZero(input.diversity.meanDiversityH).toFixed(3), tone: 'emerald' },
    );
  } else if (input.sexBias) {
    kpis.push(
      { label: 'Mean Sex-Bias Delta', value: normalizeZero(input.sexBias.meanSexBiasDelta).toFixed(3), tone: 'gold' },
      { label: 'Max Male Bias', value: normalizeZero(input.sexBias.maxMaleBias).toFixed(3), tone: 'amber' },
    );
  } else if (input.points) {
    kpis.push({ label: 'mtDNA Sites', value: String(input.points.length), tone: 'gold' });
  }
  nodes.push({ id: 'mtdna_kpis', type: 'MetricStrip', title: 'Maternal mtDNA Summary', sourceKind: 'v2_core', items: kpis });

  const markers: AtlasSnapshotNode['markers'] = input.diversity
    ? input.diversity.points.slice(0, GENUI_AST_LIMITS.maxArrayItems).map((pt, idx) => {
        const divVal = input.diversity?.metric === 'shannon' ? pt.shannonH : pt.neiH;
        return {
          label: pt.display.slice(0, GENUI_AST_LIMITS.maxLabelChars),
          lon: normalizeZero(Math.max(-180, Math.min(180, Math.round(pt.lon * 1000) / 1000))),
          lat: normalizeZero(Math.max(-85, Math.min(85, Math.round(pt.lat * 1000) / 1000))),
          metricValue: normalizeZero(Math.round(divVal * 1000) / 1000),
          metricLabel: `H=${divVal.toFixed(2)}`,
          tone: colorAt(idx),
          glyph: glyphAt(idx),
        };
      })
    : (input.points ?? []).slice(0, GENUI_AST_LIMITS.maxArrayItems).map((pt, idx) => ({
        label: pt.display.slice(0, GENUI_AST_LIMITS.maxLabelChars),
        lon: normalizeZero(Math.max(-180, Math.min(180, Math.round(pt.lon * 1000) / 1000))),
        lat: normalizeZero(Math.max(-85, Math.min(85, Math.round(pt.lat * 1000) / 1000))),
        metricValue: clampPct(pt.dominantShare * 100),
        metricLabel: `${pt.dominantClade} ${clampPct(pt.dominantShare * 100).toFixed(1)}%`,
        tone: colorAt(idx),
        glyph: glyphAt(idx),
      }));

  nodes.push({
    id: 'mtdna_atlas',
    type: 'AtlasSnapshot',
    title: 'Maternal Geographic Distribution',
    span: 2,
    sourceKind: 'v2_core',
    region: String(region),
    epochOrSlice: String(epoch),
    bounds: {
      minLon: Math.max(-180, bounds.minLon),
      maxLon: Math.min(180, bounds.maxLon),
      minLat: Math.max(-85, bounds.minLat),
      maxLat: Math.min(85, bounds.maxLat),
    },
    markers,
  });

  if (markers.length > 0) {
    nodes.push({
      id: 'mtdna_table',
      type: 'ComparisonTable',
      title: 'Top Sampled Maternal Sites',
      sourceKind: 'v2_core',
      columns: [
        { label: 'Site', align: 'left' },
        { label: 'Metric', align: 'right' },
      ],
      rows: markers.slice(0, 12).map(m => [m.label, m.metricLabel]),
    });
  }

  nodes.push({
    id: 'mtdna_citations',
    type: 'CitationLedger',
    title: 'mtDNA Phylogeny & Baseline References',
    sourceKind: 'v2_core',
    entries: toCitationEntries(Object.values(MTDNA_CITATIONS), 8),
  });

  nodes.push({
    id: 'mtdna_caveat',
    type: 'CaveatBanner',
    severity: 'caution',
    caveatId: 'mtdna_interpretive_caveat',
    sourceKind: 'v2_core',
    text: MTDNA_INTERPRETIVE_CAVEAT,
  });

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('mtdna_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Maternal mtDNA Brief (${regionDisplay}, ${epoch})`).slice(0, GENUI_AST_LIMITS.maxTitleChars),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 3. Paternal Y-DNA GenUI Scene Builder
// ============================================================================

export interface BuildYDnaSceneInput {
  readonly kriging?: HaplogroupKrigingResult;
  readonly points: readonly HaplogroupMapPoint[];
  readonly cladeLabel?: string;
  readonly epoch?: string;
  readonly region?: string;
  readonly granularity?: 'macro' | 'subclade' | 'ancestral';
  readonly figurePins?: readonly {
    readonly figureId: string;
    readonly claimedClade?: string;
    readonly lon?: number;
    readonly lat?: number;
  }[];
}

export function buildYDnaGenUiScene(
  input: BuildYDnaSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || !Array.isArray(input.points)) {
    throw new RangeError('buildYDnaGenUiScene requires a points array.');
  }
  const region = input.kriging?.region ?? input.region ?? 'europe';
  const epoch = input.kriging?.epoch ?? input.epoch ?? 'iron_age';
  const clade = input.cladeLabel ?? input.kriging?.cladeId ?? 'R1b';
  const granularity = input.granularity ?? input.kriging?.granularity ?? 'macro';
  const bounds = input.kriging?.bounds ?? { minLon: -12, maxLon: 45, minLat: 34, maxLat: 68 };

  const peakFreq = input.kriging?.maxFreq ?? input.points.reduce((mx, pt) => (pt.dominantShare > mx ? pt.dominantShare : mx), 0);
  const figureById = new Map(HISTORICAL_FIGURES.map(f => [f.id, f]));
  const midLon = normalizeZero(Math.round(((bounds.minLon + bounds.maxLon) / 2) * 1000) / 1000);
  const midLat = normalizeZero(Math.round(((bounds.minLat + bounds.maxLat) / 2) * 1000) / 1000);

  // Validate ALL figurePins unconditionally first (blocks unknown figureIds and clade swaps even when points.length >= 24)
  const validatedFigureMarkers: AtlasSnapshotNode['markers'][number][] = [];
  if (Array.isArray(input.figurePins)) {
    for (let i = 0; i < input.figurePins.length; i++) {
      const pin = input.figurePins[i];
      const fig = figureById.get(pin.figureId);
      if (!fig) {
        throw new RangeError(`GENUI_UNKNOWN_FIGURE: Historical figure "${pin.figureId}" not found in HISTORICAL_FIGURES.`);
      }
      if (pin.claimedClade) {
        if (!matchesVerifiedClade(fig.yHaplogroup, pin.claimedClade)) {
          throw new RangeError(
            `GENUI_CLADE_MISMATCH: Figure "${pin.figureId}" verified clade "${fig.yHaplogroup ?? 'none'}" does not match claimed "${pin.claimedClade}".`,
          );
        }
      }
      const pinLon = typeof pin.lon === 'number' && Number.isFinite(pin.lon) ? pin.lon : midLon;
      const pinLat = typeof pin.lat === 'number' && Number.isFinite(pin.lat) ? pin.lat : midLat;
      validatedFigureMarkers.push({
        label: fig.name.slice(0, GENUI_AST_LIMITS.maxLabelChars),
        lon: normalizeZero(Math.max(-180, Math.min(180, Math.round(pinLon * 1000) / 1000))),
        lat: normalizeZero(Math.max(-85, Math.min(85, Math.round(pinLat * 1000) / 1000))),
        metricValue: 100,
        metricLabel: (fig.yHaplogroup ?? 'Unassigned').slice(0, GENUI_AST_LIMITS.maxLabelChars),
        tone: 'gold',
        glyph: 'diamond',
        figureId: fig.id,
        ...((pin.claimedClade ?? fig.yHaplogroup) ? { claimedClade: (pin.claimedClade ?? fig.yHaplogroup).trim().slice(0, 40) } : {}),
      });
    }
  }

  const maxSiteMarkers = Math.max(0, GENUI_AST_LIMITS.maxArrayItems - validatedFigureMarkers.length);
  const markers: AtlasSnapshotNode['markers'][number][] = [
    ...input.points.slice(0, maxSiteMarkers).map((pt, idx) => ({
      label: pt.display.slice(0, GENUI_AST_LIMITS.maxLabelChars),
      lon: normalizeZero(Math.max(-180, Math.min(180, Math.round(pt.lon * 1000) / 1000))),
      lat: normalizeZero(Math.max(-85, Math.min(85, Math.round(pt.lat * 1000) / 1000))),
      metricValue: clampPct(pt.dominantShare * 100),
      metricLabel: `${pt.dominantClade} ${clampPct(pt.dominantShare * 100).toFixed(1)}%`,
      tone: colorAt(idx),
      glyph: glyphAt(idx),
    })),
    ...validatedFigureMarkers.slice(0, GENUI_AST_LIMITS.maxArrayItems),
  ];

  const nodes: GenUiNodeV1[] = [
    {
      id: 'ydna_kpis',
      type: 'MetricStrip',
      title: 'Paternal Y-DNA Summary',
      sourceKind: 'v2_core',
      items: [
        { label: 'Clade', value: clade.slice(0, 40), tone: 'gold' },
        { label: 'Granularity', value: granularity, tone: 'navy' },
        { label: 'Peak Frequency', value: `${clampPct(peakFreq * 100).toFixed(1)}%`, tone: 'emerald' },
        { label: 'Sites', value: String(input.points.length), tone: 'teal' },
      ],
    },
    {
      id: 'ydna_atlas',
      type: 'AtlasSnapshot',
      title: `Y-DNA Distribution (${clade}, ${epoch})`,
      span: 2,
      sourceKind: 'v2_core',
      region: String(region),
      epochOrSlice: String(epoch),
      bounds: {
        minLon: Math.max(-180, bounds.minLon),
        maxLon: Math.min(180, bounds.maxLon),
        minLat: Math.max(-85, bounds.minLat),
        maxLat: Math.min(85, bounds.maxLat),
      },
      markers,
    },
    {
      id: 'ydna_table',
      type: 'ComparisonTable',
      title: 'Regional Y-DNA Frequencies',
      sourceKind: 'v2_core',
      columns: [
        { label: 'Cohort / Pin', align: 'left' },
        { label: 'Value', align: 'right' },
      ],
      rows: markers.slice(0, 14).map(m => [m.label, m.metricLabel]),
    },
    {
      id: 'ydna_citations',
      type: 'CitationLedger',
      title: 'Y-DNA & Historical Figure References',
      sourceKind: 'v2_core',
      entries: toCitationEntries(
        [...Object.values(HAPLOGROUP_CITATIONS), ...Object.values(HISTORICAL_FIGURE_CITATIONS)],
        10,
      ),
    },
    {
      id: 'ydna_caveat',
      type: 'CaveatBanner',
      severity: 'caution',
      caveatId: 'ydna_interpretive_caveat',
      sourceKind: 'v2_core',
      text: YDNA_INTERPRETIVE_CAVEAT,
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('ydna_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Paternal Y-DNA Brief: ${clade} (${epoch})`).slice(0, GENUI_AST_LIMITS.maxTitleChars),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 4. Prehistoric Atlas & M26 Storyboard GenUI Scene Builder
// ============================================================================

export interface BuildPrehistoricAtlasSceneInput {
  readonly contactGrid?: PrehistoricContactGridResult;
  readonly horizonTable?: EmpiricalHorizonTableResult;
  readonly transitions?: readonly LineageTransitionResult[];
}

export function buildPrehistoricAtlasGenUiScene(
  input: BuildPrehistoricAtlasSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || (!input.contactGrid && !input.horizonTable && !input.transitions)) {
    throw new RangeError('buildPrehistoricAtlasGenUiScene requires contactGrid, horizonTable, or transitions.');
  }
  const slice = input.contactGrid?.slice ?? input.horizonTable?.slice ?? input.transitions?.[0]?.fromSlice ?? 'S3_early_bronze';
  const region = String(input.contactGrid?.region ?? input.horizonTable?.region ?? input.transitions?.[0]?.region ?? 'eurasia');
  const regionDisplay = formatRegionDisplayName(region);
  const nodes: GenUiNodeV1[] = [];

  const kpis: MetricStripNode['items'][number][] = [
    { label: 'Slice', value: String(slice), tone: 'gold' },
    { label: 'Region', value: regionDisplay, tone: 'navy' },
  ];
  if (input.horizonTable) {
    kpis.push(
      { label: 'Cohorts', value: String(input.horizonTable.sliceTotalCohorts), tone: 'teal' },
      { label: 'Individuals', value: String(input.horizonTable.sliceTotalIndividuals), tone: 'emerald' },
    );
  } else if (input.contactGrid) {
    kpis.push(
      { label: 'Supported Cells', value: String(input.contactGrid.supportMask.supportedLandCells), tone: 'emerald' },
      { label: 'Contact Cells', value: String(input.contactGrid.contactCellCount), tone: 'amber' },
    );
  }
  nodes.push({ id: 'prehistoric_kpis', type: 'MetricStrip', title: 'M26 Prehistoric Atlas Summary', sourceKind: 'v2_prehistoric', items: kpis });

  if (input.contactGrid) {
    const cg = input.contactGrid;
    nodes.push({
      id: 'prehistoric_atlas',
      type: 'AtlasSnapshot',
      title: `Empirical Contact & Void Surface (${cg.slice})`,
      span: 2,
      sourceKind: 'v2_prehistoric',
      region: String(cg.region),
      epochOrSlice: cg.slice,
      bounds: {
        minLon: Math.max(-180, cg.bounds.minLon),
        maxLon: Math.min(180, cg.bounds.maxLon),
        minLat: Math.max(-85, cg.bounds.minLat),
        maxLat: Math.min(85, cg.bounds.maxLat),
      },
      markers: cg.horizons.slice(0, GENUI_AST_LIMITS.maxArrayItems).map((h, idx) => ({
        label: h.horizonLabel.slice(0, GENUI_AST_LIMITS.maxLabelChars),
        lon: normalizeZero(Math.max(-180, Math.min(180, Math.round(h.centroidLon * 1000) / 1000))),
        lat: normalizeZero(Math.max(-85, Math.min(85, Math.round(h.centroidLat * 1000) / 1000))),
        metricValue: h.totalIndividuals,
        metricLabel: `n=${h.totalIndividuals}`,
        tone: colorAt(idx),
        glyph: glyphAt(idx),
      })),
      voidCounts: {
        supported: cg.supportMask.supportedLandCells,
        unsampled: cg.supportMask.unsampledVoidCells,
        cremationDip: cg.supportMask.cremationDipCells,
      },
    });
  }

  if (Array.isArray(input.transitions) && input.transitions.length > 0) {
    nodes.push(compileLineageStoryboard(input.transitions, { id: 'prehistoric_storyboard', region }));
  }

  if (input.horizonTable && input.horizonTable.rows.length > 0) {
    nodes.push({
      id: 'prehistoric_horizons',
      type: 'ComparisonTable',
      title: `Empirical Horizons (${input.horizonTable.sliceMeta.dateRangeLabel})`,
      sourceKind: 'v2_prehistoric',
      columns: [
        { label: 'Horizon', align: 'left' },
        { label: 'Date IQR', align: 'left' },
        { label: 'N', align: 'right' },
        { label: 'Lead Y', align: 'left' },
      ],
      rows: input.horizonTable.rows.slice(0, 14).map(r => [
        r.horizonLabel.slice(0, 64),
        r.dateSpanLabel.slice(0, 40),
        String(r.totalIndividuals),
        r.yPrimary[0]?.label ?? 'Unassigned',
      ]),
    });
  }

  const citRecs: CitationRecord[] = [];
  const citIds = input.horizonTable?.uniqueCitationIds ?? ['haak2015', 'olalde2018', 'allentoft2015'];
  for (let i = 0; i < citIds.length && citRecs.length < 10; i++) {
    const rec = G25_CITATIONS[citIds[i]];
    if (rec) citRecs.push(rec);
  }
  nodes.push({
    id: 'prehistoric_citations',
    type: 'CitationLedger',
    title: 'Radiocarbon-Dated Archaeogenetic References',
    sourceKind: 'v2_prehistoric',
    entries: toCitationEntries(citRecs),
  });

  nodes.push({
    id: 'prehistoric_caveat',
    type: 'CaveatBanner',
    severity: 'caution',
    caveatId: 'prehistoric_void_caveat',
    sourceKind: 'v2_prehistoric',
    text: 'Prehistoric contact surfaces separate empirically sampled land cells from unsampled archaeogenetic voids and Late Bronze Age Urnfield cremation dips; sex-bias contrast requires loaded mtDNA baselines.',
  });

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('prehistoric_atlas_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Prehistoric Archaeogenetic Atlas (${slice})`).slice(0, GENUI_AST_LIMITS.maxTitleChars),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 5. Alternative Modern Demographics (1900 / 2026) GenUI Scene Builder
// ============================================================================

export interface BuildDemographicsSceneInput {
  readonly era: 'modern_1900' | 'modern_2026';
  readonly populations: readonly AlternativeModernPopulation[];
  readonly focusCompositeId?: string;
}

export function buildDemographics2026GenUiScene(
  input: BuildDemographicsSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || !Array.isArray(input.populations) || input.populations.length === 0) {
    throw new RangeError('buildDemographics2026GenUiScene requires non-empty AlternativeModernPopulation[].');
  }
  const era = input.era;
  const composites = input.populations.filter(p => p.isDemographicComposite && !p.isConstituentStratum);
  const focus =
    (input.focusCompositeId ? composites.find(c => c.id === input.focusCompositeId) : undefined) ??
    composites[0] ??
    input.populations[0];
  const cosmoCount = composites.filter(c => c.isCosmopolitanMultiOrigin).length;

  const nodes: GenUiNodeV1[] = [
    {
      id: 'demo_kpis',
      type: 'MetricStrip',
      title: `Simulated ${era === 'modern_2026' ? '2026 Total-Resident' : '1900 Pre-Displacement'} Demographics`,
      sourceKind: 'v2_demographics',
      items: [
        { label: 'Era', value: era, tone: 'navy' },
        { label: 'Composites', value: String(composites.length), tone: 'gold' },
        { label: 'Cosmopolitan Hubs', value: String(cosmoCount), tone: 'teal' },
        { label: 'Focus Survey Year', value: String(focus.surveyYear), tone: 'emerald' },
      ],
    },
    {
      id: 'demo_admixture_bar',
      type: 'AdmixtureBar',
      title: `Simulated Constituents: ${focus.display}`,
      span: 2,
      sourceKind: 'v2_demographics',
      targetLabel: `${focus.display} [SIMULATED]`.slice(0, GENUI_AST_LIMITS.maxLabelChars),
      presetId: era,
      adcPenalty: 0,
      fitDistance: 0,
      segments: focus.constituents.slice(0, GENUI_AST_LIMITS.maxArrayItems).map((c: DemographicConstituent, idx: number) => ({
        group: c.label.slice(0, GENUI_AST_LIMITS.maxLabelChars),
        sharePct: clampPct(c.weight * 100),
        tone: colorAt(idx),
      })),
    },
    {
      id: 'demo_table',
      type: 'ComparisonTable',
      title: 'Regional Simulated Demographic Composites',
      sourceKind: 'v2_demographics',
      columns: [
        { label: 'Composite', align: 'left' },
        { label: 'Tier', align: 'left' },
        { label: 'Constituents', align: 'right' },
        { label: 'Survey', align: 'right' },
      ],
      rows: composites.slice(0, 15).map(c => [
        c.display.slice(0, 64),
        c.regionTier ?? 'regional',
        String(c.constituents.length),
        String(c.surveyYear),
      ]),
    },
    {
      id: 'demo_citations',
      type: 'CitationLedger',
      title: 'Primary Statistical Sources',
      sourceKind: 'v2_demographics',
      entries: Object.values(PRIMARY_STATISTICAL_SOURCES)
        .slice(0, 10)
        .map(src => ({
          citationId: src.id.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64),
          shortLabel: `${src.name} (${src.surveyYear})`.slice(0, GENUI_AST_LIMITS.maxTitleChars),
          year: src.surveyYear,
        })),
    },
    {
      id: 'demo_caveat',
      type: 'CaveatBanner',
      severity: 'caution',
      caveatId: era === 'modern_2026' ? 'modern_2026_disclaimer' : 'modern_1900_disclaimer',
      sourceKind: 'v2_demographics',
      text: era === 'modern_2026' ? MODERN_2026_DISCLAIMER : MODERN_1900_DISCLAIMER,
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId(`demographics_${era}`, options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Simulated ${era === 'modern_2026' ? '2026' : '1900'} Demographic Brief: ${focus.display}`).slice(
        0,
        GENUI_AST_LIMITS.maxTitleChars,
      ),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 6. M64 `.ohge` v1 Binary Shard GenUI Scene Builder (`v2.4.1+`)
// ============================================================================

export interface BuildM64ShardSceneInput {
  readonly shardEntry?: M64ShardManifestEntry;
  readonly rows: readonly OhgePooledRow[];
  readonly track?: 'track_a' | 'track_b';
  readonly epoch?: string;
  readonly worldScope?: string;
}

export function buildM64ShardGenUiScene(
  input: BuildM64ShardSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object' || !Array.isArray(input.rows)) {
    throw new RangeError('buildM64ShardGenUiScene requires a decoded OhgePooledRow[] array.');
  }
  const track = input.shardEntry?.track ?? input.track ?? 'track_b';
  const epoch = input.shardEntry?.epoch ?? input.epoch ?? (input.rows[0]?.epoch ?? 'medieval');
  const scope = input.shardEntry?.worldScope ?? input.worldScope ?? (input.rows[0]?.worldScope ?? 'europe');

  // Enforce canonical DOI validation and EMBARGOED_DOI_SET across all incoming rows fail-closed
  const doiCounts = new Map<string, number>();
  let totalN = 0;
  let totalEffN = 0;
  for (let i = 0; i < input.rows.length; i++) {
    const r = input.rows[i];
    totalN += r.n;
    totalEffN += r.effectiveN;
    const allDois = [r.primaryDoi, ...r.dois];
    for (let d = 0; d < allDois.length; d++) {
      const doi = typeof allDois[d] === 'string' ? allDois[d].trim() : '';
      if (!doi) continue;
      if (EMBARGOED_DOI_SET.has(doi.toLowerCase()) || isEmbargoedDoi(doi)) {
        throw new RangeError('GENUI_EMBARGOED_DOI: M64 row references an embargoed DOI.');
      }
      sanitizeExternalHref(doi);
      doiCounts.set(doi.toLowerCase(), (doiCounts.get(doi.toLowerCase()) ?? 0) + 1);
    }
  }

  let minLon = 180;
  let maxLon = -180;
  let minLat = 85;
  let maxLat = -85;
  const markers: AtlasSnapshotNode['markers'][number][] = [];
  const sortedRows = [...input.rows].sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
  for (let i = 0; i < sortedRows.length && markers.length < GENUI_AST_LIMITS.maxArrayItems; i++) {
    const r = sortedRows[i];
    if (!Number.isFinite(r.lon) || !Number.isFinite(r.lat)) continue;
    const lon = normalizeZero(Math.max(-180, Math.min(180, Math.round(r.lon * 1000) / 1000)));
    const lat = normalizeZero(Math.max(-85, Math.min(85, Math.round(r.lat * 1000) / 1000)));
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    markers.push({
      label: r.display.slice(0, GENUI_AST_LIMITS.maxLabelChars),
      lon,
      lat,
      metricValue: r.n,
      metricLabel: `n=${r.n} (neff=${r.effectiveN.toFixed(1)})`,
      tone: colorAt(i),
      glyph: glyphAt(i),
    });
  }
  if (markers.length === 0) {
    minLon = -15;
    maxLon = 45;
    minLat = 30;
    maxLat = 65;
  } else {
    if (minLon >= maxLon) {
      const centerLon = markers[0].lon;
      minLon = Math.max(-180, centerLon - 8);
      maxLon = Math.min(180, centerLon + 8);
      if (minLon >= maxLon) {
        minLon = Math.max(-180, maxLon - 8);
      }
    } else {
      minLon = Math.max(-180, minLon - 2);
      maxLon = Math.min(180, maxLon + 2);
    }
    if (minLat >= maxLat) {
      const centerLat = markers[0].lat;
      minLat = Math.max(-85, centerLat - 6);
      maxLat = Math.min(85, centerLat + 6);
      if (minLat >= maxLat) {
        minLat = Math.max(-85, maxLat - 6);
      }
    } else {
      minLat = Math.max(-85, minLat - 2);
      maxLat = Math.min(85, maxLat + 2);
    }
  }

  const matchedCits: CitationRecord[] = [];
  for (const rec of Object.values(M64_CITATIONS)) {
    if (doiCounts.has(rec.doi.toLowerCase())) {
      matchedCits.push(rec);
      if (matchedCits.length >= 12) break;
    }
  }
  if (matchedCits.length === 0) {
    matchedCits.push(...Object.values(M64_CITATIONS).slice(0, 6));
  }

  const trackLabel = track === 'track_a' ? 'Track A (25D G25)' : 'Track B (Open-Basis PANE)';
  const scopeDisplay = formatRegionDisplayName(String(scope));
  const scopeSlug = formatRegionSlug(String(scope));
  const nodes: GenUiNodeV1[] = [
    {
      id: 'm64_kpis',
      type: 'MetricStrip',
      title: `M64 .ohge v1 Shard (${trackLabel})`,
      sourceKind: 'v2_4_m64_shards',
      items: [
        { label: 'Track', value: trackLabel, tone: track === 'track_a' ? 'gold' : 'teal' },
        { label: 'Epoch / Scope', value: `${epoch} / ${scopeDisplay}`, tone: 'navy' },
        { label: 'Cohorts / N', value: `${input.rows.length} / ${totalN}`, tone: 'emerald' },
        { label: 'Effective N', value: normalizeZero(totalEffN).toFixed(1), tone: 'indigo' },
        { label: 'Unique DOIs', value: String(doiCounts.size), tone: 'amber' },
      ],
    },
    {
      id: 'm64_atlas',
      type: 'AtlasSnapshot',
      title: `M64 Burial Coordinates (${epoch}, ${scopeDisplay})`,
      span: 2,
      sourceKind: 'v2_4_m64_shards',
      region: String(scope),
      epochOrSlice: String(epoch),
      bounds: { minLon, maxLon, minLat, maxLat },
      markers,
    },
    {
      id: 'm64_table',
      type: 'ComparisonTable',
      title: 'Top Pooled Cohorts in Shard',
      sourceKind: 'v2_4_m64_shards',
      columns: [
        { label: 'Cohort', align: 'left' },
        { label: 'Country', align: 'left' },
        { label: 'N', align: 'right' },
        { label: 'Mean CE', align: 'right' },
      ],
      rows: sortedRows.slice(0, 15).map(r => [
        r.display.slice(0, 64),
        r.country.slice(0, 40),
        String(r.n),
        String(r.dateMeanCe),
      ]),
    },
    {
      id: 'm64_citations',
      type: 'CitationLedger',
      title: 'Verified M64 Primary Peer-Reviewed DOIs',
      sourceKind: 'v2_4_m64_shards',
      entries: toCitationEntries(matchedCits, 12),
    },
    {
      id: 'm64_caveat',
      type: 'CaveatBanner',
      severity: 'info',
      caveatId: 'm64_track_distinction',
      sourceKind: 'v2_4_m64_shards',
      text: `M64 Tier 1B pooled .ohge v1 corpus (${M64_SHARD_MANIFEST.totalShards} SHA-256 verified shards): Track A contains 25D-deduplicated calibrated G25 cohorts whereas Track B contains open-basis PANE/metadata cohorts; do not mix Track A and Track B coordinate axes directly.`,
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId(`m64_${track}_${epoch}_${scopeSlug}`, options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `M64 Shard Brief: ${trackLabel} (${epoch}, ${scopeDisplay})`).slice(
        0,
        GENUI_AST_LIMITS.maxTitleChars,
      ),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 7. Non-Clinical / Local rsID Explorer GenUI Scene Builder (`H4-A-15`)
// ============================================================================

export interface BuildRsidExplorerSceneInput {
  readonly nonClinicalCatalog?: NonClinicalRsidCatalog;
  readonly nonClinicalResult?: NonClinicalRsidAnalysisResult;
  readonly markers?: readonly RsidMarkerRecord[];
  readonly maxCards?: number;
}

const AF_POP_KEYS: readonly GenUiContinentalAfPop[] = ['EUR', 'AFR', 'EAS', 'SAS', 'AMR'];

export function buildRsidExplorerGenUiScene(
  input: BuildRsidExplorerSceneInput,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!input || typeof input !== 'object') {
    throw new RangeError('buildRsidExplorerGenUiScene requires a catalog, result, or marker array.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const isNonClinical = Boolean(input.nonClinicalCatalog || input.nonClinicalResult);
  const sourceKind = isNonClinical ? 'v2_rsid_non_clinical' : 'v2_rsid';
  const maxCards = Math.min(8, Math.max(1, input.maxCards ?? 6));

  const markers: readonly RsidMarkerRecord[] = input.nonClinicalResult
    ? input.nonClinicalResult.calls.map(c => c.marker)
    : input.nonClinicalCatalog
      ? input.nonClinicalCatalog.markers
      : input.markers ?? [];

  if (markers.length === 0) {
    throw new RangeError('buildRsidExplorerGenUiScene requires at least one rsID marker.');
  }

  const cards: RsidExplorerCardNode[] = markers.slice(0, maxCards).map((mk, idx) => {
    const afEntries: Array<{ readonly pop: GenUiContinentalAfPop; readonly freqPct: number }> = [];
    for (let k = 0; k < AF_POP_KEYS.length; k++) {
      const pop = AF_POP_KEYS[k];
      const val = mk.af?.[pop];
      if (typeof val === 'number' && Number.isFinite(val)) {
        afEntries.push({ pop, freqPct: clampPct(val * 100) });
      }
    }
    const sensitiveLocked = mk.clinicalConsentGate === true && !includePrivateCoords;
    // Never emit personal user diploid genotypes when includePrivateCoords === false
    const safeSummary = sensitiveLocked
      ? `Consent-gated locus (${mk.gene}) locked in non-clinical / default privacy mode.`
      : `${mk.title}: ${mk.mechanism}`.slice(0, GENUI_AST_LIMITS.maxTextChars);

    return {
      id: `rsid_card_${idx}_${mk.rsid.replace(/[^a-z0-9]/gi, '')}`,
      type: 'RsidExplorerCard',
      title: `${mk.rsid} (gene ${mk.gene})`.slice(0, GENUI_AST_LIMITS.maxTitleChars),
      sourceKind,
      rsid: mk.rsid.toLowerCase(),
      gene: mk.gene.slice(0, 40),
      domain: mk.domain.slice(0, 64),
      evidenceTier: mk.evidenceTier,
      sensitiveLocked,
      summary: safeSummary,
      continentalAf: afEntries,
    };
  });

  const rsidCatalog = input.nonClinicalCatalog ?? loadRsidExplorerCatalog();
  const citIds = new Set<string>();
  for (let i = 0; i < Math.min(markers.length, maxCards); i++) {
    for (const cid of markers[i].doiIds) citIds.add(cid);
  }
  const citEntries: CitationLedgerNode['entries'][number][] = [];
  for (const cid of citIds) {
    const rec = rsidCatalog.citations[cid];
    if (!rec || EMBARGOED_DOI_SET.has(rec.doi.toLowerCase()) || isEmbargoedDoi(rec.doi)) continue;
    citEntries.push({
      citationId: cid.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64),
      shortLabel: `${rec.authors.split(',')[0]} (${rec.year}) ${rec.journal}`.slice(0, GENUI_AST_LIMITS.maxTitleChars),
      doi: rec.doi.trim(),
      year: rec.year,
    });
    if (citEntries.length >= 10) break;
  }
  if (citEntries.length === 0) {
    citEntries.push({
      citationId: 'mallick2024aadr',
      shortLabel: 'Mallick et al. (2024) Scientific Data',
      doi: '10.1038/s41597-024-03031-7',
      year: 2024,
    });
  }

  const nodes: GenUiNodeV1[] = [
    {
      id: 'rsid_kpis',
      type: 'MetricStrip',
      title: isNonClinical ? 'Non-Clinical GRCh37 Allowlist Summary' : 'Local GRCh37 rsID Explorer Summary',
      sourceKind,
      items: [
        { label: 'Allowlist Markers', value: String(markers.length), tone: 'navy' },
        { label: 'Cards Shown', value: String(cards.length), tone: 'teal' },
        { label: 'Clinical Mode', value: isNonClinical ? 'Excluded (FDA-Safe)' : 'Consent-Locked', tone: 'emerald' },
      ],
    },
    ...cards,
    {
      id: 'rsid_citations',
      type: 'CitationLedger',
      title: 'Peer-Reviewed Locus References',
      sourceKind,
      entries: citEntries,
    },
    {
      id: 'rsid_caveat',
      type: 'CaveatBanner',
      severity: 'caution',
      caveatId: 'non_clinical_fda_policy',
      sourceKind,
      text: `${NON_CLINICAL_FDA_POLICY_NOTICE} ${GENOME_PRIVACY_DISCLAIMER}`.slice(0, GENUI_AST_LIMITS.maxTextChars),
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('rsid_explorer_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? (isNonClinical ? 'Non-Clinical rsID Reference Brief' : 'Local rsID Reference Brief')).slice(
        0,
        GENUI_AST_LIMITS.maxTitleChars,
      ),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    includePrivateCoords,
  );
}

// ============================================================================
// 8. Studio 11: Open-Basis PANE GenUI Scene Builder (`v2_1_pane`)
// ============================================================================

export function buildV21PaneGenUiScene(
  result: OpenBasisPaneAnalysisResult,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!result || typeof result !== 'object' || !result.sweep) {
    throw new RangeError('buildV21PaneGenUiScene requires a valid OpenBasisPaneAnalysisResult.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const isPrivateRedactedTarget = options.targetOrigin === 'custom' && !includePrivateCoords;
  const targetDisplay = isPrivateRedactedTarget
    ? 'Private Target (Redacted)'
    : result.targetLabel;

  const nodes: GenUiNodeV1[] = [
    {
      id: 'pane_kpis',
      type: 'MetricStrip',
      title: 'Open-Basis PANE Diagnostics',
      sourceKind: 'v2_1_pane',
      items: [
        { label: 'Basis', value: result.basisKind, tone: 'navy' },
        { label: 'Dimensions K', value: String(result.dimensions), tone: 'teal' },
        { label: 'Rank Stability', value: result.sweep.stabilityClass, tone: result.sweep.stabilityClass === 'rock_solid' ? 'emerald' : 'amber' },
        { label: 'Split Bound (kya)', value: normalizeZero(result.closestSourceSplitBound.splitTimeKya).toFixed(1), tone: 'gold' },
      ],
    },
    {
      id: 'pane_sweep_table',
      type: 'ComparisonTable',
      title: `Rank-Truncation Sweep (K=${result.sweep.minRank}..${result.sweep.maxRank})`,
      span: 2,
      sourceKind: 'v2_1_pane',
      columns: [
        { label: 'Rank K', align: 'right' },
        { label: isPrivateRedactedTarget ? 'Distance Band' : 'Distance', align: 'right' },
        { label: 'Cond #', align: 'right' },
        { label: 'Top Source', align: 'left' },
        { label: 'Top %', align: 'right' },
      ],
      rows: result.sweep.points.slice(0, GENUI_AST_LIMITS.maxTableRows).map(pt => [
        String(pt.k),
        isPrivateRedactedTarget
          ? formatCoarseDistanceBand(Math.max(0, pt.distance))
          : normalizeZero(pt.distance).toFixed(4),
        normalizeZero(pt.conditionNumber).toFixed(1),
        pt.topGroup.slice(0, 48),
        `${clampPct(pt.topGroupShare * 100).toFixed(1)}%`,
      ]),
    },
    {
      id: 'pane_citations',
      type: 'CitationLedger',
      title: 'PANE & EIGENSOFT References',
      sourceKind: 'v2_1_pane',
      entries: toCitationEntries(Object.values(OPEN_BASIS_PANE_CITATIONS)),
    },
    {
      id: 'pane_caveat',
      type: 'CaveatBanner',
      severity: result.overallReliability === 'recent_split_caution' ? 'critical' : 'caution',
      caveatId: 'pane_reliability_caveat',
      sourceKind: 'v2_1_pane',
      text: `${result.sweep.summary} ${result.closestSourceSplitBound.rationale}`.slice(0, GENUI_AST_LIMITS.maxTextChars),
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('v21_pane_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `Open-Basis PANE Brief: ${targetDisplay}`).slice(0, GENUI_AST_LIMITS.maxTitleChars),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: options.targetOrigin === 'custom' && !includePrivateCoords ? 'private_redacted' : 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    includePrivateCoords,
  );
}

// ============================================================================
// 9. Studio 11: FRAME-Lite Directed Migration GenUI Scene Builder (`v2_1_frame_lite`)
// ============================================================================

export function buildV21FrameLiteGenUiScene(
  result: FrameMigrationResult,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!result || typeof result !== 'object' || !Array.isArray(result.demeFlux)) {
    throw new RangeError('buildV21FrameLiteGenUiScene requires a valid FrameMigrationResult.');
  }
  if (result.demeCount > MAX_FRAME_DEMES) {
    throw new RangeError(`FRAME-Lite demeCount (${result.demeCount}) exceeds MAX_FRAME_DEMES (${MAX_FRAME_DEMES}).`);
  }
  const maxAsym = result.directedEdges.reduce(
    (mx, e) => (Math.abs(e.asymmetryIndex) > mx ? Math.abs(e.asymmetryIndex) : mx),
    0,
  );

  const nodes: GenUiNodeV1[] = [
    {
      id: 'frame_kpis',
      type: 'MetricStrip',
      title: 'FRAME-Lite Asymmetric Migration Summary',
      sourceKind: 'v2_1_frame_lite',
      items: [
        { label: 'Demes (d <= 12)', value: String(result.demeCount), tone: 'navy' },
        { label: 'Identifiability', value: result.identifiabilityStatus, tone: result.identifiabilityStatus === 'well_identified' ? 'emerald' : 'amber' },
        { label: 'Directed R^2', value: normalizeZero(result.rSquaredDirected).toFixed(3), tone: 'teal' },
        { label: 'Max Asymmetry', value: normalizeZero(maxAsym).toFixed(3), tone: 'gold' },
      ],
    },
    {
      id: 'frame_flux_table',
      type: 'ComparisonTable',
      title: 'Deme Source/Sink Flux Summary',
      span: 2,
      sourceKind: 'v2_1_frame_lite',
      columns: [
        { label: 'Deme', align: 'left' },
        { label: 'Role', align: 'left' },
        { label: 'Outflow', align: 'right' },
        { label: 'Inflow', align: 'right' },
        { label: 'Net Index', align: 'right' },
      ],
      rows: result.demeFlux.slice(0, MAX_FRAME_DEMES).map(df => [
        df.label.slice(0, 48),
        df.role,
        normalizeZero(df.outFlow).toFixed(3),
        normalizeZero(df.inFlow).toFixed(3),
        normalizeZero(df.netSourceSinkIndex).toFixed(3),
      ]),
    },
    {
      id: 'frame_citations',
      type: 'CitationLedger',
      title: 'FRAME & FEEMS References',
      sourceKind: 'v2_1_frame_lite',
      entries: toCitationEntries(Object.values(FRAME_MIGRATION_CITATIONS)),
    },
    {
      id: 'frame_caveat',
      type: 'CaveatBanner',
      severity: 'caution',
      caveatId: 'frame_equilibrium_caveat',
      sourceKind: 'v2_1_frame_lite',
      text: FRAME_EQUILIBRIUM_CAVEAT,
    },
  ];

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('v21_frame_lite_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `FRAME-Lite Asymmetric Migration (${result.demeCount} Demes)`).slice(
        0,
        GENUI_AST_LIMITS.maxTitleChars,
      ),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    options.includePrivateCoords === true,
  );
}

// ============================================================================
// 10. Studio 11: PhyloTree 17.3 Auditor GenUI Scene Builder (`v2_1_phylotree`)
// ============================================================================

export function buildV21PhyloTreeGenUiScene(
  result: PhylotreeAuditResult,
  options: GenUiBuilderOptions = {},
): GenUiSceneV1 {
  if (!result || typeof result !== 'object' || !result.topHit) {
    throw new RangeError('buildV21PhyloTreeGenUiScene requires a valid PhylotreeAuditResult.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const isCustomTarget = options.targetOrigin === 'custom';
  const isPrivateRedactedTarget = isCustomTarget && !includePrivateCoords;
  const top = result.topHit;
  // Never leak personal chrMT private mutation lists when includePrivateCoords === false
  const cladeDisplay = isPrivateRedactedTarget ? top.macroClade : top.haplogroup;
  const scoreDecimals = isPrivateRedactedTarget ? 2 : 3;

  const nodes: GenUiNodeV1[] = [
    {
      id: 'phylotree_kpis',
      type: 'MetricStrip',
      title: 'PhyloTree 17.3 Maternal Audit Summary',
      sourceKind: 'v2_1_phylotree',
      items: [
        { label: isPrivateRedactedTarget ? 'Macro Clade' : 'Top Clade', value: cladeDisplay, tone: 'gold' },
        { label: 'Kulczynski Score', value: normalizeZero(top.kulczynskiQuality).toFixed(scoreDecimals), tone: 'emerald' },
        { label: 'aDNA Damage Risk', value: result.adnaDamageAudit.riskLevel.toUpperCase(), tone: result.adnaDamageAudit.riskLevel === 'low' ? 'teal' : 'amber' },
        { label: 'Deamination Hits', value: String(result.adnaDamageAudit.totalDeaminationTransitions), tone: 'navy' },
      ],
    },
    {
      id: 'phylotree_candidates',
      type: 'ComparisonTable',
      title: isPrivateRedactedTarget ? 'Coarsened Backbone Candidates' : 'Top PhyloTree 17.3 Candidates',
      span: 2,
      sourceKind: 'v2_1_phylotree',
      columns: [
        { label: isPrivateRedactedTarget ? 'Macro' : 'Haplogroup', align: 'left' },
        { label: 'Kulczynski', align: 'right' },
        { label: 'Recall', align: 'right' },
        { label: 'Precision', align: 'right' },
      ],
      rows: result.candidates.slice(0, 10).map(c => [
        (isPrivateRedactedTarget ? c.macroClade : c.haplogroup).slice(0, 48),
        normalizeZero(c.kulczynskiQuality).toFixed(scoreDecimals),
        normalizeZero(c.recallWeighted).toFixed(scoreDecimals),
        normalizeZero(c.precisionWeighted).toFixed(scoreDecimals),
      ]),
    },
    {
      id: 'phylotree_citations',
      type: 'CitationLedger',
      title: 'PhyloTree 17 & aDNA Deamination References',
      sourceKind: 'v2_1_phylotree',
      entries: toCitationEntries(Object.values(PHYLOTREE_AUDITOR_CITATIONS)),
    },
    {
      id: 'phylotree_caveat',
      type: 'CaveatBanner',
      severity: 'caution',
      caveatId: 'phylotree_non_clinical_notice',
      sourceKind: 'v2_1_phylotree',
      text: `${PHYLOTREE_NON_CLINICAL_NOTICE} ${MTDNA_INTERPRETIVE_CAVEAT}`.slice(0, GENUI_AST_LIMITS.maxTextChars),
    },
  ];

  const publicSampleSubtitle =
    !isPrivateRedactedTarget &&
    typeof result.sampleId === 'string' &&
    result.sampleId.trim().length > 0 &&
    result.sampleId.trim() !== 'reference_mt'
      ? `Sample: ${result.sampleId.trim().slice(0, 48)}`.slice(0, GENUI_AST_LIMITS.maxSubtitleChars)
      : undefined;

  return finalizeScene(
    {
      schemaVersion: GENUI_SCHEMA_VERSION,
      sceneId: safeSceneId('v21_phylotree_scene', options.sceneId),
      surface: 'genetics',
      title: (options.title ?? `PhyloTree 17.3 Audit Brief: ${cladeDisplay}`).slice(0, GENUI_AST_LIMITS.maxTitleChars),
      ...(publicSampleSubtitle ? { subtitle: publicSampleSubtitle } : {}),
      engineVersion: G25_ENGINE_MANIFEST.version,
      layout: 'grid-2',
      privacyMode: isCustomTarget && !includePrivateCoords ? 'private_redacted' : 'public_reference',
      createdIso: options.createdIso ?? DEFAULT_CREATED_ISO,
      attribution: defaultAttribution(options.attribution),
      ...(options.frozenSnapshot ? { frozenSnapshot: options.frozenSnapshot } : {}),
      nodes,
    },
    includePrivateCoords,
  );
}
