#!/usr/bin/env node
/**
 * Zero-dependency local STDIO MCP server (JSON-RPC 2.0) for open-human-genetics-engine
 * (formerly g25-ancestry-engine; legacy g25-* tool names preserved).
 * Uses only Node built-ins (node:fs, node:path, node:url) and ../dist/index.js.
 * Note: stdout is strictly reserved for JSON-RPC frames; never log to stdout.
 */

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import { CORPUS_SHARD_MANIFEST, SHARD_COMBINED_STATS } from '../dist/corpusShards.js';
import { PathJailError, readLocalFileJailed } from './path-jail.mjs';
import {
  GENUI_FORMAT_LIST,
  GENUI_SOURCE_LIST,
  GENUI_THEME_LIST,
  renderGenUiForSource,
} from './genui-runner.mjs';
import { V310_LEGACY_ALIASES, V310_MCP_TOOLS, executeV310McpTool, isV310Tool } from './v310-mcp.mjs';
import { V320_LEGACY_ALIASES, V320_MCP_TOOLS, executeV320McpTool, isV320Tool } from './v320-mcp.mjs';
import { V330_LEGACY_ALIASES, V330_MCP_TOOLS, executeV330McpTool, isV330Tool } from './v330-mcp.mjs';
import {
  attachMcpProvenanceEnvelope,
  attachProvenanceSchema,
  extractMcpProvenanceOptions,
} from './provenance-io.mjs';
import {
  ensureMtDnaBaselinesLoaded, foldOpenBasisSourcesByGroup, loadExtendedCorpus, loadExtendedCorpusForRegion,
  loadFrameMigrationModule, loadLicenseMetaModule, loadM64CitationsModule, loadM64ManifestModule, loadM64ShardFromDisk,
  loadAncientPathogensModule, loadGeneLanguageEntropyModule, loadGhostAncestorsModule, loadPaleodietCnvModule,
  loadRecombinationAtlasModule, loadPangenomeBiasModule, loadDomesticateComigrationModule, loadAdnaTaphonomyModule,
  loadLanguageAtlasModule, loadArgTreeExplorerModule, loadArchaicDesertsModule, loadSelectionSvLabModule,
  loadNonClinicalRsidModule, loadOpenBasisPaneModule, loadPhylotreeAuditorModule, loadPrehistoricAtlasOnce,
  loadRsidExplorerModule, loadSexBiasedMobilityModule, loadShardsModule, loadMetricIndexModule, resolvePeripheryAddedGroups,
} from './shard-loader.mjs';

export const PROTOCOL_VERSION = '2024-11-05';
export const SERVER_INFO = Object.freeze({
  name: g25.G25_ENGINE_MANIFEST.packageName,
  version: g25.G25_ENGINE_MANIFEST.version,
});

export const MAX_GENOME_FILE_BYTES = 40 * 1024 * 1024;
export const MAX_RPC_FRAME_BYTES = 48 * 1024 * 1024;
export const MAX_HEADER_BYTES = 8 * 1024;
const DEFAULT_MAX_PENDING_REQUESTS = 64;

const FMT_TOTAL_COHORTS = CORPUS_SHARD_MANIFEST.totalCombinedCount.toLocaleString('en-US');
const FMT_TOTAL_INDIVS = CORPUS_SHARD_MANIFEST.totalIndividuals.toLocaleString('en-US');
const FMT_TOTAL_MODERN = SHARD_COMBINED_STATS.totalModernCount.toLocaleString('en-US');

const EPOCH_LIST = ['modern', 'medieval', 'migration', 'iron_age', 'copper_bronze'];
const MODERN_ERA_LIST = ['indigenous', 'modern_1900', 'modern_2026'];
const ALT_MODERN_ERA_LIST = ['modern_1900', 'modern_2026'];
const SCOPE_LIST = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'global',
];
const REGION_LIST = [
  'europe',
  'mediterranean',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'world',
];
const PREHISTORIC_REGION_LIST = [...REGION_LIST, 'eurasia'];
const PREHISTORIC_SLICE_LIST = [
  'S1_early_neolithic',
  'S1b_middle_neolithic',
  'S2_late_neolithic_copper',
  'S3_early_bronze',
  'S4_middle_bronze',
  'S5_late_bronze',
];
const TIMELINE_SLICE_LIST = [...PREHISTORIC_SLICE_LIST, 'iron_age', 'migration', 'medieval', 'modern'];
const GRANULARITY_LIST = ['parent', 'subgroup'];
const HAPLO_GRANULARITY_LIST = ['macro', 'subclade', 'ancestral'];
const ADC_LIST = [0, 0.25, 0.5, 1, 2];
const PERIOD_LIST = ['all', 'modern', 'ancient'];
const DEMO_PROFILE_LIST = [
  'nw_european_m223',
  'balkan_ev13',
  'admixed_eur_eas',
  'admixed_eur_afr',
];
const TRAIT_CATEGORY_LIST = [
  'physical',
  'nutrition_fitness',
  'sleep_neuro',
  'pharmacogenomics',
  'health_awareness',
];
const ATLAS_MODE_LIST = [
  'migration_atlas',
  'hybrid_territory',
  'rgb_blend',
  'predominant_ydna',
  'predominant_mtdna',
];
const ATLAS_KIND_LIST = ['autosomal', 'ydna', 'mtdna'];
const ATLAS_STEP_MODE_LIST = ['full_chain', 'single_step'];
const MTDNA_MODE_LIST = ['haplogroups', 'subclades', 'diversity', 'era_shift', 'dominance', 'sex_bias'];
const MTDNA_DIVERSITY_METRIC_LIST = ['nei', 'shannon'];
const PREHISTORIC_MODE_LIST = [
  'manifest',
  'horizon_table',
  'support_mask',
  'contact_grid',
  'lineage_vectors',
  'full_timeline',
];
const RSID_DOMAIN_LIST = [
  'all',
  'pharmacogenomics',
  'nutrigenomics_metabolism',
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'ancient_selection',
  'athletics_circadian_sleep',
  'immune_hla_longevity',
  'array_qc_diagnostics',
];
const RSID_TIER_LIST = ['all', 'Tier A', 'Tier B', 'Tier C'];
const RSID_SORT_LIST = ['notable_first', 'evidence_tier', 'chrom_pos', 'gene_alpha'];
const SCALE_MODE_LIST = ['none', 'unit_sum', 'sqrt_eval', 'unit_sum_rms_normalized'];
const FRAME_SOURCE_LIST = ['prehistoric', 'ancient', 'modern'];
const FRAME_GROUP_BY_LIST = ['horizon', 'parentGroup', 'subgroup', 'country'];
const MOBILITY_SOURCE_LIST = ['prehistoric', 'corpus'];
const MOBILITY_GROUP_BY_LIST = ['slice', 'horizon'];
const FST_ESTIMATOR_LIST = ['weir_cockerham', 'hudson'];
const PHYLOTREE_RANGE_LIST = ['full', 'hvr1', 'hvr1_hvr2'];
const ANCIENT_EPOCH_LIST = ['medieval', 'migration', 'iron_age', 'copper_bronze'];

const VALID_EPOCHS = new Set(EPOCH_LIST);
const VALID_ANCIENT_EPOCHS = new Set(ANCIENT_EPOCH_LIST);
const VALID_SCALE_MODES = new Set(SCALE_MODE_LIST);
const VALID_FRAME_SOURCES = new Set(FRAME_SOURCE_LIST);
const VALID_FRAME_GROUP_BY = new Set(FRAME_GROUP_BY_LIST);
const VALID_MOBILITY_SOURCES = new Set(MOBILITY_SOURCE_LIST);
const VALID_MOBILITY_GROUP_BY = new Set(MOBILITY_GROUP_BY_LIST);
const VALID_FST_ESTIMATORS = new Set(FST_ESTIMATOR_LIST);
const VALID_PHYLOTREE_RANGES = new Set(PHYLOTREE_RANGE_LIST);
const VALID_MODERN_ERAS = new Set(MODERN_ERA_LIST);
const VALID_ALT_MODERN_ERAS = new Set(ALT_MODERN_ERA_LIST);
const VALID_SCOPES = new Set(SCOPE_LIST);
const VALID_REGIONS = new Set(REGION_LIST);
const VALID_PREHISTORIC_REGIONS = new Set(PREHISTORIC_REGION_LIST);
const VALID_PREHISTORIC_SLICES = new Set(PREHISTORIC_SLICE_LIST);
const VALID_TIMELINE_SLICES = new Set(TIMELINE_SLICE_LIST);
const VALID_GRANULARITIES = new Set(GRANULARITY_LIST);
const VALID_HAPLO_GRANULARITIES = new Set(HAPLO_GRANULARITY_LIST);
const VALID_ADC = new Set(ADC_LIST);
const VALID_PERIODS = new Set(PERIOD_LIST);
const VALID_DEMO_PROFILES = new Set(DEMO_PROFILE_LIST);
const VALID_TRAIT_CATEGORIES = new Set(TRAIT_CATEGORY_LIST);
const VALID_ATLAS_MODES = new Set(ATLAS_MODE_LIST);
const VALID_ATLAS_KINDS = new Set(ATLAS_KIND_LIST);
const VALID_ATLAS_STEP_MODES = new Set(ATLAS_STEP_MODE_LIST);
const VALID_MTDNA_MODES = new Set(MTDNA_MODE_LIST);
const VALID_MTDNA_DIVERSITY_METRICS = new Set(MTDNA_DIVERSITY_METRIC_LIST);
const VALID_PREHISTORIC_MODES = new Set(PREHISTORIC_MODE_LIST);
const VALID_RSID_DOMAINS = new Set(RSID_DOMAIN_LIST);
const VALID_RSID_TIERS = new Set(RSID_TIER_LIST);
const VALID_RSID_SORTS = new Set(RSID_SORT_LIST);

function getPresetIds() {
  return g25.G25_MODEL_PRESETS.map(p => p.id);
}

function getTraitMapIds() {
  return (g25.TRAIT_MAP_CATALOG ?? []).map(t => t.id);
}

export const MCP_TOOLS = Object.freeze([
  {
    name: 'g25_catalog',
    description:
      'List engine reference catalogs: world scopes, epochs, ancient/modern comparison groups, Y-DNA haplogroups (macro or deep subclades), 180 verified traits, 15 geographic/temporal Trait Maps, modern anchor populations, verified historical figures, or commercial-safe SPDX license metadata.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['kind'],
      properties: {
        kind: {
          type: 'string',
          enum: ['scopes', 'epochs', 'groups', 'haplogroups', 'traits', 'trait_maps', 'modern_populations', 'historical_figures', 'license_meta', 'license-meta', 'm64_shards', 'm64-shards'],
          description: 'Catalog type to query.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId filter (europe, mena, south_asia, east_asia, southeast_asia, sub_saharan_africa, americas, global).',
        },
        epoch: {
          type: 'string',
          enum: ['all', ...EPOCH_LIST],
          description: 'Optional epoch filter when kind is "groups" (default: "iron_age").',
        },
        granularity: {
          type: 'string',
          enum: ['parent', 'subgroup', 'macro', 'subclade', 'ancestral'],
          description: 'Granularity for "groups" (parent|subgroup) or "haplogroups" (macro|subclade|ancestral).',
        },
        category: {
          type: 'string',
          enum: TRAIT_CATEGORY_LIST,
          description: 'Optional category filter when kind is "traits".',
        },
        query: {
          type: 'string',
          description: 'Optional text filter when kind is "modern_populations".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          description: 'Optional maximum rows returned when kind is "modern_populations" (default: 190).',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery groups or Y-DNA clades for the selected scope.',
        },
        extended: {
          type: 'boolean',
          description: `When true, lazily load the optional regional-sharded extended corpus (${FMT_TOTAL_COHORTS} modern & ancient cohorts, ${FMT_TOTAL_INDIVS} individuals).`,
        },
      },
    },
  },
  {
    name: 'g25_admixture',
    description:
      'Run deterministic 16-run 500-slot simplex admixture modeling for a Global25 vector or population ID with optional WorldScopeId, adjacent periphery groups, group exclusions, additions, and ADC penalty.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target'],
      properties: {
        target: {
          type: 'string',
          description: 'Modern/ancient population ID (e.g. "mod_de_ni") or 25D Global25 CSV line.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId used to select the default regional preset when preset is omitted.',
        },
        preset: {
          type: 'string',
          enum: getPresetIds(),
          description: 'Reference model preset ID (default: scope default or "european_iron_age").',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Comparison grouping granularity (default: "parent").',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Distance penalty regularization factor (default: 0).',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional group names to remove from the preset.',
        },
        addedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional additional cited ancient groups to add to the preset.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, append adjacent regional periphery source groups onto the preset.',
        },
      },
    },
  },
  {
    name: 'g25_ghost',
    description:
      'Subtract one fitted source group from a target G25 profile and re-model the residual ghost coordinates against remaining source groups.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target', 'subtractGroup'],
      properties: {
        target: {
          type: 'string',
          description: 'Modern/ancient population ID or 25D Global25 CSV line.',
        },
        subtractGroup: {
          type: 'string',
          description: 'Exact source group name to subtract from the target fit.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId used to select the default regional preset when preset is omitted.',
        },
        preset: {
          type: 'string',
          enum: getPresetIds(),
          description: 'Reference model preset ID (default: scope default or "european_iron_age").',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Comparison grouping granularity (default: "parent").',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Distance penalty regularization factor (default: 0).',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional group names to exclude before fitting.',
        },
        addedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional additional ancient groups to include before fitting.',
        },
      },
    },
  },
  {
    name: 'g25_closest',
    description:
      'Rank closest modern and/or ancient reference populations by exact 25D Euclidean or Mahalanobis distance (Ball-Tree or brute-force) for single or batch targets.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'Modern/ancient population ID or 25D Global25 CSV line (required unless targets is provided).' },
        targets: { type: 'array', items: { type: 'string' }, description: 'Optional batch of 1..64 population IDs or 25D Global25 CSV lines matched via exact Ball-Tree.' },
        scope: { type: 'string', enum: SCOPE_LIST, description: 'Optional WorldScopeId filter restricting candidate references.' },
        period: { type: 'string', enum: PERIOD_LIST, description: 'Filter reference corpus by period (default: "all").' },
        query: { type: 'string', description: 'Optional accent-folded search filter across site, country, group, or Y-DNA.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Maximum number of nearest matches to return (default: 10).' },
        metric: { type: 'string', enum: ['euclidean', 'mahalanobis'], description: 'Exact distance metric (default: "euclidean").' },
        diagPrecision: { type: 'array', items: { type: 'number' }, description: 'Optional 25-element positive diagonal precision weights when metric="mahalanobis".' },
        useIndex: { type: 'string', enum: ['auto', 'balltree', 'bruteforce'], description: 'Nearest-neighbor backend (default: "auto" uses exact Ball-Tree for batch or large pools).' },
        extended: { type: 'boolean', description: `When true, search across core + regional-sharded extended corpus (${FMT_TOTAL_COHORTS} cohorts, ${FMT_TOTAL_INDIVS} individuals).` },
      },
    },
  },
  {
    name: 'g25_kriging_summary',
    description:
      'Run Net Greater spherical-variogram Ordinary Kriging genetic distance interpolation across any of the 5 map epochs and return compact summary statistics, contour count, and nearest 12 anchors.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target'],
      properties: {
        target: {
          type: 'string',
          description: 'Modern/ancient population ID or 25D Global25 CSV line.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId used to default the map region when region is omitted.',
        },
        epoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Map epoch to interpolate over (default: "modern").',
        },
        era: {
          type: 'string',
          enum: MODERN_ERA_LIST,
          description: 'Optional modern demographic era when epoch is "modern" (indigenous, modern_1900, or modern_2026).',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic map viewport (default: scope default or "europe").',
        },
        maxDistance: {
          type: 'number',
          exclusiveMinimum: 0,
          maximum: 2,
          description: 'Contour scale ceiling in G25 Euclidean distance (default: 0.1).',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Granularity for ancient group filtering (default: "parent").',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional group names to exclude from Kriging anchors.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery shards/anchors when interpolating.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, interpolate across core + extended corpus anchors using declustered spatial coarsening.',
        },
      },
    },
  },
  {
    name: 'g25_map_pies',
    description:
      'Compute geographic ancestry pie breakdowns for visible sites/populations in one epoch decomposed against any chosen source-basis epoch.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId for regional preset & viewport defaults.',
        },
        mapEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Epoch of geographic points shown on the map (default: "modern").',
        },
        sourceBasis: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Reference epoch whose group centroids decompose each point (default: "iron_age").',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic viewport filter (default: scope default or "europe").',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Parent vs subgroup decomposition granularity (default: "parent").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 250,
          description: 'Maximum geographic points to return (default: 25).',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional source groups to exclude.',
        },
        addedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional extra ancient source groups to include.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery groups in source decomposition.',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Optional ADC penalty (default: 0).',
        },
        era: {
          type: 'string',
          enum: MODERN_ERA_LIST,
          description: 'Modern demographic era when mapEpoch is "modern": indigenous (default), modern_1900, or modern_2026.',
        },
      },
    },
  },
  {
    name: 'g25_ydna_heatmap',
    description:
      'Compute a single- or multi-clade Net Greater Ordinary Kriging Y-DNA frequency heatmap summary across Modern or historical archaeological epochs.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId used to default the map region when region is omitted.',
        },
        cladeIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: 'One or more macro, deep subclade, or ancestral Y-DNA clade IDs (e.g. ["I1-M253", "R1b-U106"] or ["O2-M122"]).',
        },
        epoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Target epoch (default: "modern").',
        },
        granularity: {
          type: 'string',
          enum: HAPLO_GRANULARITY_LIST,
          description: 'Macro, deep subclade, or ancestral cluster. Auto-inferred from cladeIds when omitted.',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic viewport (default: scope default or "europe").',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery Y-DNA clades and shards.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, include regional shard ancient/modern Y-DNA sites.',
        },
      },
    },
  },
  {
    name: 'g25_territories',
    description:
      'Compute approximate People Groups territorial sampling horizons and separating boundaries for any of the 5 epochs in parent (Groups) or subgroup (Subgroups) resolution, including modern_1900 and modern_2026 demographic eras.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: { type: 'string', enum: SCOPE_LIST, description: 'Optional WorldScopeId filter and default viewport.' },
        epoch: { type: 'string', enum: EPOCH_LIST, description: 'Target epoch (default: "iron_age").' },
        era: {
          type: 'string',
          enum: MODERN_ERA_LIST,
          description: 'Modern demographic era when epoch is "modern": indigenous (default), modern_1900, or modern_2026.',
        },
        granularity: { type: 'string', enum: GRANULARITY_LIST, description: 'parent or subgroup (default: "parent").' },
        region: { type: 'string', enum: REGION_LIST, description: 'Map region (default: scope default or "europe").' },
        includePeriphery: { type: 'boolean', description: 'When true, include adjacent regional periphery groups.' },
        extended: { type: 'boolean', description: 'When true, include extended corpus sites.' },
      },
    },
  },
  {
    name: 'g25_migration_flow',
    description:
      'Compute first-derivative temporal change deltaZ = Z(toEpoch) - Z(fromEpoch) and curved migration expansion vectors for an ancestry group or Y-DNA clade set.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['fromEpoch', 'toEpoch', 'kind'],
      properties: {
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId for regional preset & viewport defaults.',
        },
        fromEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Earlier source epoch (t1).',
        },
        toEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Later destination epoch (t2).',
        },
        kind: {
          type: 'string',
          enum: ['ancestry', 'ydna'],
          description: 'Whether to track an autosomal ancestry group or Y-DNA clade(s).',
        },
        group: {
          type: 'string',
          description: 'Ancestry group name (required when kind is "ancestry").',
        },
        sourceBasis: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Source basis epoch for ancestry decomposition (defaults to fromEpoch).',
        },
        cladeIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: 'Y-DNA clade IDs to combine (required when kind is "ydna").',
        },
        granularity: {
          type: 'string',
          enum: ['parent', 'subgroup', 'macro', 'subclade', 'ancestral'],
          description: 'Group or haplogroup granularity (auto-detected when omitted).',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic viewport (default: scope default or "europe").',
        },
        maxVectors: {
          type: 'integer',
          minimum: 3,
          maximum: 24,
          description: 'Maximum migration vectors to emit (default: 12).',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery groups in source decomposition.',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Optional ADC distance penalty for ancestry-kind migration flows (default: 0).',
        },
      },
    },
  },
  {
    name: 'g25_trait_map',
    description:
      'Compute a Net Greater Ordinary Kriging geographic and temporal derived allele frequency surface plus exact population group breakdown and epoch-to-epoch delta for any of the 15 canonical evolutionary Trait Maps.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        traitId: {
          type: 'string',
          enum: getTraitMapIds(),
          description: 'Canonical Trait Map ID (default: "slc24a5_light_skin"). Call g25_catalog({ kind: "trait_maps" }) to inspect all 15 IDs.',
        },
        epoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Target map epoch (default: "modern").',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic map viewport (default: scope default or "europe").',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId filter and default viewport.',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Population group breakdown granularity (default: "parent").',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery cohorts and groups.',
        },
        includePrehistoric: {
          type: 'boolean',
          description: 'When true, include prehistoric Copper/Bronze cohorts inside iron_age.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, include regional shard cohorts alongside core anchors.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Maximum top geolocated trait frequency points returned (default: 15).',
        },
      },
    },
  },
  {
    name: 'g25_gedmatch_convert',
    description:
      'Parse locally pasted K13, K15, or K36 admixture component percentages (table or delimited CSV) and convert them into a deterministic simulated 25D Global25 approximation. Runs 100% locally with zero network calls.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          description: 'Pasted Eurogenes K13, K15, or K36 output table or single-line CSV.',
        },
        kitNumber: {
          type: 'string',
          description: 'Optional kit identifier label (kept 100% local).',
        },
      },
    },
  },
  {
    name: 'g25_estimate_ancestry',
    description:
      'Estimate weighted-average 25D Global25 coordinates from known ancestry percentages, fractions, or regional/dialect names (for example "25% Irish 75% ashkenazi jewish" or "15% Rheinland-Pfalz 35% westvlaams").',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          description: 'Free-text ancestry breakdown (percentages, fractions, or population names).',
        },
        label: {
          type: 'string',
          description: 'Optional custom output G25 label.',
        },
        extended: {
          type: 'boolean',
          description: `When true, search all ${FMT_TOTAL_MODERN} combined modern populations lazily.`,
        },
      },
    },
  },
  {
    name: 'g25_analyze_raw_genome',
    description:
      'Run 100% local full-genome analysis (QC, 22-autosome continental painting, Y-DNA SNP scan, and verified trait calls) on a local raw DNA file (max 40 MB) or synthetic demo profile. Never uploads data anywhere.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        filePath: {
          type: 'string',
          description: 'Path to a local raw DNA file (4-column TSV, 5-column split-allele TSV, 4-column CSV, or VCF) on this machine. Maximum size 40 MB.',
        },
        demoProfile: {
          type: 'string',
          enum: DEMO_PROFILE_LIST,
          description: 'Synthetic demo genome profile to analyze instead of a local file.',
        },
      },
    },
  },
  {
    name: 'g25_identifiability',
    description:
      'Audit G25 source-panel identifiability: Gram matrix condition number kappa(A), eigenvalues, collinear source pairs, 5-point ADC sensitivity sparkline, 16-run ensemble spread, Frank-Wolfe missing-ghost candidates, and a reproducible ADMIXTOOLS 2 qpAdm R verification script.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target'],
      properties: {
        target: {
          type: 'string',
          description: 'Modern/ancient/historical population ID or 25D Global25 CSV line.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId used to select the default regional preset when preset is omitted.',
        },
        preset: {
          type: 'string',
          enum: getPresetIds(),
          description: 'Reference model preset ID (default: scope default or "european_iron_age").',
        },
        granularity: {
          type: 'string',
          enum: GRANULARITY_LIST,
          description: 'Comparison grouping granularity (default: "parent").',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Base distance penalty regularization factor (default: 0).',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional group names to exclude from the preset.',
        },
        addedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional additional cited ancient groups to add to the preset.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, append adjacent regional periphery source groups onto the preset.',
        },
        maxGhostSuggestions: {
          type: 'integer',
          minimum: 0,
          maximum: 20,
          description: 'Maximum Frank-Wolfe missing-ghost suggestions to return (default: 5).',
        },
        rightOutgroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional custom ADMIXTOOLS 2 qpAdm right-outgroup list.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, expand the Frank-Wolfe candidate pool with extended AADR ancient cohorts.',
        },
      },
    },
  },
  {
    name: 'g25_chronology',
    description:
      'Query a continuous IntCal20 radiocarbon burial window (-4500 to 1600 CE) with a 61-bin 100-year density histogram and Urnfield/Hallstatt taphonomic notes, plus an optional 12-bin 500-year closest ancient burial timeline for a target G25 profile.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        centerYearCe: {
          type: 'integer',
          minimum: -4500,
          maximum: 1600,
          description: 'Center calendar year in BCE/CE notation (negative for BCE, default: -500).',
        },
        halfWindowYears: {
          type: 'integer',
          minimum: 0,
          maximum: 4000,
          description: 'Half-width of the radiocarbon window in years (default: 250).',
        },
        target: {
          type: 'string',
          description: 'Optional population ID or 25D G25 CSV line to compute the 12-bin closest ancient burial timeline.',
        },
        topK: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Closest ancient matches per 500-year timeline bin when target is provided (default: 3).',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'WorldScopeId filter (default: "global").',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Optional MapRegionId bounding box filter for the radiocarbon window.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery burials for regional scopes.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, include regional-sharded AADR ancient cohorts lazily.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          description: 'Maximum matched radiocarbon site entries returned in the window list (default: 50).',
        },
      },
    },
  },
  {
    name: 'g25_duo_phase',
    description:
      'Run 100% local two-genome KING kinship, contiguous IBS >= 1 shared segments (>= 7 cM), Mendelian duo phasing with simulated parental G25 ghosts, PhyloTree Build 17 mtDNA macro-clade calling, admixture clock dating, and sex-biased admixture index. Respects OHGE_ALLOWED_ROOT (or legacy G25_ALLOWED_ROOT) path jail.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        primaryFilePath: {
          type: 'string',
          description: 'Local raw DNA file path for primary individual (max 40 MB, subject to OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT).',
        },
        relativeFilePath: {
          type: 'string',
          description: 'Local raw DNA file path for relative individual (max 40 MB, subject to OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT).',
        },
        primaryDemoProfile: {
          type: 'string',
          enum: DEMO_PROFILE_LIST,
          description: 'Synthetic demo genome profile for primary individual (mutually exclusive with primaryFilePath).',
        },
        relativeDemoProfile: {
          type: 'string',
          enum: DEMO_PROFILE_LIST,
          description: 'Synthetic demo genome profile for relative individual (mutually exclusive with relativeFilePath).',
        },
        primaryLabel: {
          type: 'string',
          description: 'Optional display label for primary individual (default: "Primary").',
        },
        relativeLabel: {
          type: 'string',
          description: 'Optional display label for relative individual (default: "Relative").',
        },
      },
    },
  },
  {
    name: 'g25_migration_atlas',
    description:
      'Compute a multi-epoch autosomal or Y-DNA migration arrow atlas (verified homelands, curved Bezier expansion arrows, and land-clipped peak background surface) or a Hybrid Territory, RGB Blend, or Predominant Y-DNA cartographic summary.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: {
          type: 'string',
          enum: ATLAS_MODE_LIST,
          description: 'Cartographic engine mode (default: "migration_atlas").',
        },
        kind: {
          type: 'string',
          enum: ATLAS_KIND_LIST,
          description: 'Lineage kind when mode is "migration_atlas" (default: "autosomal").',
        },
        stepMode: {
          type: 'string',
          enum: ATLAS_STEP_MODE_LIST,
          description: 'Epoch chaining mode for "migration_atlas" (default: "full_chain").',
        },
        fromEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Source epoch when stepMode is "single_step".',
        },
        toEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Destination epoch when stepMode is "single_step".',
        },
        epoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Target map epoch for hybrid_territory, rgb_blend, or predominant_ydna modes.',
        },
        sourceBasis: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Source basis epoch for autosomal atlas, hybrid_territory, or rgb_blend.',
        },
        keys: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional autosomal group names or Y-DNA clade IDs to track (auto-selected when omitted).',
        },
        granularity: {
          type: 'string',
          enum: ['parent', 'subgroup', 'macro', 'subclade', 'ancestral'],
          description: 'Granularity for autosomal (parent|subgroup) or uniparental Y-DNA/mtDNA (macro|subclade|ancestral) modes.',
        },
        era: {
          type: 'string',
          enum: MODERN_ERA_LIST,
          description: 'Optional modern demographic era when epoch is "modern" (indigenous, modern_1900, or modern_2026).',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic map viewport (default: scope default or "europe").',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId for regional defaults.',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'Optional ADC distance penalty for autosomal modes (default: 0).',
        },
        excludedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional groups or clades to exclude in hybrid_territory or predominant_ydna modes.',
        },
        addedGroups: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional groups to add in hybrid_territory mode.',
        },
        maxArrows: {
          type: 'integer',
          minimum: 4,
          maximum: 60,
          description: 'Maximum migration arrows returned in migration_atlas mode (default: 28).',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery cohorts/anchors.',
        },
        includePrehistoric: {
          type: 'boolean',
          description: 'When true, include prehistoric anchors for Y-DNA modes.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, lazily load regional-sharded extended corpus cohorts.',
        },
      },
    },
  },
  {
    name: 'ohge_modern_demographics',
    description:
      'Inspect simulated total-resident modern demographic composites for modern_1900 (47 pre-displacement composites) or modern_2026 (121 worldwide regional and 52 cosmopolitan metro blends backed by 62 primary statistical sources, weighted from peer-reviewed reference cohorts).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        era: {
          type: 'string',
          enum: ALT_MODERN_ERA_LIST,
          description: 'Alternative modern demographic era: modern_2026 (default) or modern_1900.',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId filter.',
        },
        includeIndividualStrata: {
          type: 'boolean',
          description: 'When true, include individual demographic strata alongside blended composites.',
        },
        query: {
          type: 'string',
          description: 'Optional substring filter over display name, country, or ID.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 300,
          description: 'Maximum populations returned (default: 40).',
        },
      },
    },
  },
  {
    name: 'ohge_mtdna',
    description:
      'Run the lazy-loaded maternal mtDNA engine across all 5 mirror modes (haplogroups, subclades, diversity H, era_shift, dominance) plus Sex-Biased Y-DNA vs mtDNA Turnover Contrast (10,758 AADR v66.p1 PASS burials across 1,925 sites + 190 modern baselines, 30 macro / 74 subclade / 15 ancestral).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: {
          type: 'string',
          enum: MTDNA_MODE_LIST,
          description: 'Maternal mtDNA analysis mode (default: "haplogroups").',
        },
        epoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Target epoch for haplogroups, subclades, diversity, or dominance (default: "modern").',
        },
        fromEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Source epoch for era_shift or sex_bias (default: "copper_bronze").',
        },
        toEpoch: {
          type: 'string',
          enum: EPOCH_LIST,
          description: 'Destination epoch for era_shift or sex_bias (default: "modern").',
        },
        cladeIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional mtDNA clade IDs (auto-selected from scope/granularity when omitted).',
        },
        yCladeIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Paternal Y-DNA clade IDs for sex_bias mode (default: ["R1b"] or macro scope leads).',
        },
        granularity: {
          type: 'string',
          enum: HAPLO_GRANULARITY_LIST,
          description: 'mtDNA granularity: macro, subclade, or ancestral.',
        },
        metric: {
          type: 'string',
          enum: MTDNA_DIVERSITY_METRIC_LIST,
          description: 'Diversity metric for diversity mode: nei (default) or shannon.',
        },
        region: {
          type: 'string',
          enum: REGION_LIST,
          description: 'Geographic map viewport (default: scope default or "europe").',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId.',
        },
        includePeriphery: {
          type: 'boolean',
          description: 'When true, include adjacent regional periphery sites.',
        },
        includePrehistoric: {
          type: 'boolean',
          description: 'When true, include prehistoric anchors.',
        },
        extended: {
          type: 'boolean',
          description: 'When true, lazily load regional shard extended cohorts.',
        },
      },
    },
  },
  {
    name: 'ohge_prehistoric_atlas',
    description:
      'Query the lazy-loaded M26-2 Bottom-Up Empirical Prehistoric Atlas (6 radiocarbon-dated slices S1..S5 from 5500 to 1000 BCE, 1,326 folded cohorts, 4,199 individuals): empirical support void masks, horizon Y/mtDNA/IQR tables, contact-zone grids, and T-1 -> T autosomal + sex-bias lineage vectors.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: {
          type: 'string',
          enum: PREHISTORIC_MODE_LIST,
          description: 'Prehistoric atlas operation (default: "horizon_table").',
        },
        slice: {
          type: 'string',
          enum: PREHISTORIC_SLICE_LIST,
          description: 'Target prehistoric slice S1..S5 (default: "S3_early_bronze").',
        },
        fromSlice: {
          type: 'string',
          enum: TIMELINE_SLICE_LIST,
          description: 'Source timeline slice for lineage_vectors (default: "S2_late_neolithic_copper").',
        },
        toSlice: {
          type: 'string',
          enum: TIMELINE_SLICE_LIST,
          description: 'Target timeline slice for lineage_vectors (default: "S3_early_bronze").',
        },
        region: {
          type: 'string',
          enum: PREHISTORIC_REGION_LIST,
          description: 'Geographic viewport (default: "eurasia").',
        },
        scope: {
          type: 'string',
          enum: SCOPE_LIST,
          description: 'Optional WorldScopeId filter for horizon_table.',
        },
        minIndividuals: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Minimum individuals per horizon row (default: 3).',
        },
        maxVectors: {
          type: 'integer',
          minimum: 1,
          maximum: 40,
          description: 'Maximum lineage vectors per transition (default: 16).',
        },
        adc: {
          type: 'number',
          enum: ADC_LIST,
          description: 'ADC distance penalty for lineage_vectors (default: 0.25).',
        },
      },
    },
  },
  {
    name: 'ohge_rsid_explorer',
    description:
      'Run the lazy-loaded clean-room local rsID Explorer (194 verified GRCh37 SNPs across 8 domains, 170 zero-embargo Crossref DOIs, 103 opt-in consent-gated clinical-awareness loci, 22 Ancient DNA Map deep links, 7 educational multi-SNP haplotype interpreters, and 18 OD-N5-01 PHARMWATCH unassayed-LoF coverage panels). File reads enforce fail-closed OHGE_ALLOWED_ROOT/G25_ALLOWED_ROOT.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        filePath: {
          type: 'string',
          description: 'Local path to 4-column TSV, 5-column split-allele TSV, 4-column CSV, or VCF file (requires OHGE_ALLOWED_ROOT or G25_ALLOWED_ROOT).',
        },
        demoProfile: {
          type: 'string',
          enum: DEMO_PROFILE_LIST,
          description: 'Built-in synthetic demo profile to analyze.',
        },
        genotypes: {
          type: 'object',
          description: 'Optional inline map of rsID -> genotype string (e.g. {"rs4988235":"AG"}).',
        },
        catalogOnly: {
          type: 'boolean',
          description: 'When true, browse/search the 194-SNP reference catalog without a loaded genome.',
        },
        nonClinicalOnly: {
          type: 'boolean',
          description: 'When true, run strictly through the FDA-safe non-clinical allowlist (./rsid-explorer/non-clinical), excluding all clinical, consent-gated, and PGx loci.',
        },
        unlockSensitive: {
          type: 'boolean',
          description: 'Explicit opt-in to reveal the 103 consent-gated sensitive genotypes (default: false).',
        },
        unlockedRsids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional individual sensitive rsIDs to unlock.',
        },
        domain: {
          type: 'string',
          enum: RSID_DOMAIN_LIST,
          description: 'Optional domain filter (default: "all").',
        },
        evidenceTier: {
          type: 'string',
          enum: RSID_TIER_LIST,
          description: 'Optional evidence tier filter (default: "all").',
        },
        query: {
          type: 'string',
          description: 'Optional local search query (gene, rsID, drug, alias, mechanism).',
        },
        matchedOnly: {
          type: 'boolean',
          description: 'When true, return only markers matched in the supplied genotypes.',
        },
        rareOrNotableOnly: {
          type: 'boolean',
          description: 'When true, return only notable, elevated, or rare (<5% AF) calls.',
        },
        palindromicOnly: {
          type: 'boolean',
          description: 'When true, return only palindromic A/T and C/G markers.',
        },
        ancientMapOnly: {
          type: 'boolean',
          description: 'When true, return only the 22 markers linked to Ancient DNA Maps.',
        },
        sortBy: {
          type: 'string',
          enum: RSID_SORT_LIST,
          description: 'Result sort order (default: "notable_first").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Maximum call records to return (default: 40).',
        },
      },
    },
  },
  {
    name: 'ohge_open_basis_pane',
    description:
      'Run the lazy Post-Wave-6A Open-Basis PANE analyzer: EIGENSOFT smartpca .evec/.eval parser, exact K=2..25 NNLS weight-trajectory stability and Gram condition-number sweep, PANE split-time/drift reliability bounds, and analytical M-SNP sampling-error floor contrasting Global25 vs open smartpca bases.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', description: 'G25 population ID/CSV line, or sample ID when evecText/evecFilePath is supplied.' },
        preset: { type: 'string', description: 'G25 preset ID when analyzing in Global25 space.' },
        granularity: { type: 'string', enum: GRANULARITY_LIST, description: 'Group granularity (parent|subgroup).' },
        scope: { type: 'string', enum: SCOPE_LIST, description: 'Optional WorldScopeId.' },
        evecText: { type: 'string', description: 'Optional inline EIGENSOFT smartpca .evec text.' },
        evalText: { type: 'string', description: 'Optional inline companion smartpca .eval text.' },
        evecFilePath: { type: 'string', description: 'Optional local .evec path (subject to OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT).' },
        evalFilePath: { type: 'string', description: 'Optional local .eval path (subject to OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT).' },
        scaleMode: { type: 'string', enum: SCALE_MODE_LIST, description: 'Eigenvalue scaling mode (none|unit_sum|sqrt_eval|unit_sum_rms_normalized).' },
        snpCount: { type: 'integer', minimum: 100, maximum: 50000000, description: 'SNP count M for analytical SE(M) floor.' },
        minRank: { type: 'integer', minimum: 2, maximum: 64, description: 'Minimum PC rank K (default: 2).' },
        maxRank: { type: 'integer', minimum: 2, maximum: 64, description: 'Maximum PC rank K (default: min(25, dim)).' },
        adc: { type: 'number', enum: ADC_LIST, description: 'Optional ADC distance penalty (default: 0).' },
      },
    },
  },
  {
    name: 'ohge_frame_migration',
    description:
      'Run the lazy FRAME-Lite (2 <= d <= 12) directed structured-coalescent asymmetric migration estimator inferring M[source -> sink] != M[sink -> source], asymmetry indices, identifiability status, and bootstrap 95% CIs over prehistoric, ancient, modern, or custom demes.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        source: { type: 'string', enum: FRAME_SOURCE_LIST, description: 'Built-in corpus source (prehistoric|ancient|modern, default: prehistoric).' },
        slice: { type: 'string', enum: PREHISTORIC_SLICE_LIST, description: 'Optional prehistoric slice filter.' },
        epoch: { type: 'string', enum: ANCIENT_EPOCH_LIST, description: 'Ancient epoch when source is "ancient" (default: iron_age).' },
        scope: { type: 'string', enum: SCOPE_LIST, description: 'Optional WorldScopeId filter.' },
        groupBy: { type: 'string', enum: FRAME_GROUP_BY_LIST, description: 'Deme grouping key (horizon|parentGroup|subgroup|country).' },
        maxDemes: { type: 'integer', minimum: 2, maximum: 12, description: 'Maximum demes d in [2, 12] (default: 6).' },
        bootstrapReplicates: { type: 'integer', minimum: 0, maximum: 200, description: 'Seeded bootstrap replicates (default: 12).' },
        smoothnessPenalty: { type: 'number', minimum: 0, maximum: 10, description: 'Log-rate smoothness penalty (default: 1e-4).' },
        enforceChronology: { type: ['boolean', 'null'], description: 'Penalize reverse-chronology flow from younger to older demes (null retains default).' },
        extended: { type: 'boolean', description: 'When true, include regional shard extended cohorts.' },
      },
    },
  },
  {
    name: 'ohge_sex_biased_mobility',
    description:
      'Run the lazy Ancient Patrilocality, Matrilocality, & Effective Sex-Specific Mobility Lab computing matched-resolution macro F_ST^Y vs F_ST^mt (Weir-Cockerham & Hudson), Nei H_mt/H_Y, island-model m_f/m_m, permutation p-values, and bootstrap 95% CIs across prehistoric S1..S5 or historical AADR corpora.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        source: { type: 'string', enum: MOBILITY_SOURCE_LIST, description: 'Dataset source: prehistoric (M26-2 S1..S5) or corpus (AADR Y + mtDNA).' },
        slice: { type: 'string', enum: PREHISTORIC_SLICE_LIST, description: 'Optional prehistoric slice filter.' },
        epoch: { type: 'string', enum: ANCIENT_EPOCH_LIST, description: 'Optional ancient epoch filter for corpus mode.' },
        scope: { type: 'string', enum: SCOPE_LIST, description: 'Optional regional WorldScopeId filter.' },
        groupBy: { type: 'string', enum: MOBILITY_GROUP_BY_LIST, description: 'Prehistoric grouping (slice|horizon, default: slice).' },
        estimator: { type: 'string', enum: FST_ESTIMATOR_LIST, description: 'Unbiased F_ST estimator (weir_cockerham|hudson).' },
        minSiteN: { type: 'integer', minimum: 2, maximum: 100, description: 'Minimum Y and mt burials per site (default: 5).' },
        permutations: { type: 'integer', minimum: 0, maximum: 2000, description: 'Permutation/bootstrap replicates (default: 200).' },
        extended: { type: 'boolean', description: 'When true, include regional shard Y-DNA cohorts in corpus mode.' },
      },
    },
  },
  {
    name: 'ohge_phylotree_audit',
    description:
      'Run the lazy browser-local MIT PhyloTree 17.3 rCRS mitochondrial Kulczynski haplogroup, recurrent hotspot/back-mutation, and ancient-DNA C->T / G->A cytosine deamination auditor on rCRS variant lists, raw genome files (path-jailed), or demo profiles. Strictly non-clinical.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        variants: { type: 'string', description: 'Space/comma-separated rCRS difference list (e.g. "263G 750G 1438G 3010A") or HaploGrep HSD row.' },
        filePath: { type: 'string', description: 'Local raw genome or .vcf path (requires OHGE_ALLOWED_ROOT / G25_ALLOWED_ROOT).' },
        demoProfile: { type: 'string', enum: DEMO_PROFILE_LIST, description: 'Built-in synthetic demo genome profile.' },
        sampleId: { type: 'string', description: 'Optional sample display identifier.' },
        rangePreset: { type: 'string', enum: PHYLOTREE_RANGE_LIST, description: 'MtDNA range preset (full|hvr1|hvr1_hvr2, default: full).' },
        maxCandidates: { type: 'integer', minimum: 1, maximum: 20, description: 'Maximum ranked haplogroup candidates (default: 5).' },
      },
    },
  },
  {
    name: 'ohge_m64_shards',
    description:
      'Read-only inspection of lazy M64 .ohge v1 Tier 1B pooled shards (96 binary shards across all 7 epochs including prehistoric and early_modern), SHA-256 SRI integrity manifest, and 343 verified peer-reviewed primary DOIs.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: { type: 'string', enum: ['manifest', 'shard', 'citations'], description: 'Inspection mode (default: manifest).' },
        track: { type: 'string', enum: ['track_a', 'track_b'], description: 'Track A (official calibrated 25D G25) or Track B (open-basis metadata/uniparental).' },
        epoch: { type: 'string', enum: ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern'], description: 'Extended 7-epoch filter.' },
        scope: { type: 'string', enum: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'], description: 'Regional world scope filter.' },
        query: { type: 'string', description: 'Optional substring filter across sites, countries, groups, or DOIs (max 200 chars).' },
        includeQuarantined: { type: 'boolean', description: 'Include KDE-quarantined outlier/diaspora cohorts when mode="shard" (default: false).' },
        limit: { type: 'integer', minimum: 1, maximum: 250, description: 'Maximum rows or citations returned (default: 25).' },
      },
    },
  },
  {
    name: 'ohge_ancient_pathogens',
    description:
      'Read-only Studio 12 ancient Eurasian paleopathology and zoonotic emergence atlas (37,000 BP to Medieval, OD-N12-04 non-medical historical archaeology only), binomial Wilson 95% CIs, and zoonotic inflection curve.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        region: {
          type: 'string',
          enum: ['all', 'pontic_caspian_steppe', 'central_northern_europe', 'mediterranean_anatolia', 'siberia_central_asia'],
          description: 'Optional region filter (default: "all").',
        },
        yearsBp: { type: 'number', minimum: 0, maximum: 500000, description: 'Optional calendar age BP to evaluate logistic zoonotic inflection rate.' },
        hits: { type: 'integer', minimum: 0, description: 'Optional skeletal pathogen hit count for Wilson 95% CI.' },
        skeletons: { type: 'integer', minimum: 1, description: 'Optional total skeleton count for Wilson 95% CI.' },
      },
    },
  },
  {
    name: 'ohge_gene_language_entropy',
    description:
      'Read-only Studio 12 gene-language structural entropy (H_norm), homozygosity isolation shift, and discordance D_GL cases aligned with Glottolog 5.4.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: { type: 'string', enum: ['all', 'eu', 'mn', 'sa', 'ec', 'so', 'af', 'am'], description: 'Optional scope filter (default: "all").' },
        geneticTurnoverDg: { type: 'number', minimum: 0, maximum: 1, description: 'Optional genetic turnover d_G in [0, 1].' },
        linguisticTurnoverDl: { type: 'number', minimum: 0, maximum: 1, description: 'Optional linguistic turnover d_L in [0, 1].' },
        baselineEntropy: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1, description: 'Optional baseline normalized entropy H_0 in (0, 1).' },
        deltaHomozygositySd: { type: 'number', minimum: -20, maximum: 20, description: 'Optional homozygosity z-score shift (default: 1.0).' },
      },
    },
  },
  {
    name: 'ohge_ghost_ancestors',
    description:
      'Read-only Studio 12 genealogical vs genetic ancestors (3,537 cM diploid recombination survival), Fibonacci X-ancestors, and Chang (1999) / Luiselli-Lafond super-ghost equilibrium.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        maxGeneration: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum generation g (default: 25, max: 50).' },
        effectivePopN: { type: 'number', minimum: 2, maximum: 1000000000000, description: 'Effective population size N for T_MRCA / T_IA (default: 1000000).' },
        autosomesC: { type: 'integer', minimum: 1, maximum: 200, description: 'Haploid autosome count C (default: 22).' },
        mapLengthMorgans: { type: 'number', exclusiveMinimum: 0, maximum: 500, description: 'Sex-averaged autosomal map length in Morgans (default: 35.37).' },
        generationYears: { type: 'number', exclusiveMinimum: 0, maximum: 100, description: 'Years per generation (default: 28).' },
      },
    },
  },
  {
    name: 'ohge_paleodiet_cnv',
    description:
      'Read-only Studio 12 IsoArcH bone-collagen delta13C/delta15N paleodiet envelopes, C4 mixing, Mahalanobis ranking, AMY1 structural CNV trajectories, and DTC microarray blind-spot audit.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        delta13C: { type: 'number', minimum: -40, maximum: 5, description: 'Optional bone-collagen delta13C permil value.' },
        delta15N: { type: 'number', minimum: -5, maximum: 30, description: 'Optional bone-collagen delta15N permil value.' },
        cnStart: { type: 'number', exclusiveMinimum: 0, maximum: 50, description: 'Optional initial diploid AMY1 copy number.' },
        cnEnd: { type: 'number', exclusiveMinimum: 0, maximum: 50, description: 'Optional final diploid AMY1 copy number.' },
        tStartBp: { type: 'number', exclusiveMinimum: 0, description: 'Optional starting age BP.' },
        tEndBp: { type: 'number', minimum: 0, description: 'Optional ending age BP.' },
      },
    },
  },
  {
    name: 'ohge_recombination_atlas',
    description:
      'Read-only Studio 13 deCODE Genetics (Nature 2025) complete 22-autosome sex-specific CO/NCO recombination atlas, maternal-age CGER curve, and ancestry-tract persistence calculator.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        femaleMeioses: { type: 'number', minimum: 0, maximum: 10000, description: 'Maternal meioses count (default: 5).' },
        maleMeioses: { type: 'number', minimum: 0, maximum: 10000, description: 'Paternal meioses count (default: 0).' },
        segmentLengthMb: { type: 'number', minimum: 0, maximum: 300, description: 'Ancestry tract length in Mb (default: 10).' },
        chr: { type: 'integer', minimum: 1, maximum: 22, description: 'Optional autosome 1..22 for chromosome-specific sex rates.' },
        localRateScale: { type: 'number', exclusiveMinimum: 0, maximum: 100, description: 'Optional local coldspot/hotspot multiplier (default: 1.0).' },
      },
    },
  },
  {
    name: 'ohge_pangenome_bias',
    description:
      'Read-only Studio 13 HPRC2 human pangenome linear-reference bias, multiallelic SV novelty, and microarray ascertainment explorer (OD-N13-02 GRCh37-safe educational comparator).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        superpopulation: { type: 'string', enum: ['AFR', 'AMR', 'EAS', 'SAS', 'EUR'], description: 'Optional 3-letter superpopulation code.' },
        linearCoveragePct: { type: 'number', minimum: 0, maximum: 100, description: 'Optional linear-reference variant capture percentage.' },
        pangenomeCoveragePct: { type: 'number', exclusiveMinimum: 0, maximum: 100, description: 'Optional pangenome capture percentage (default: 99.43).' },
        baselineUnreliablePct: { type: 'number', exclusiveMinimum: 0, maximum: 100, description: 'Optional baseline unreliable haplotype region pct.' },
        improvedUnreliablePct: { type: 'number', minimum: 0, maximum: 100, description: 'Optional improved unreliable haplotype region pct.' },
      },
    },
  },
  {
    name: 'ohge_domesticate_comigration',
    description:
      'Read-only Studio 13 Eurasian ancient sheep (Ovis aries) and dog (Canis familiaris) human-domesticate co-migration corridors and turnover concordance C_HD (OD-N13-03 annual snapshot).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        species: { type: 'string', enum: ['all', 'ovis_aries', 'canis_familiaris'], description: 'Optional species filter (default: "all").' },
        humanTurnoverDeltaH: { type: 'number', minimum: 0, maximum: 1, description: 'Optional human ancestry turnover Delta_H in [0, 1].' },
        domesticateTurnoverDeltaD: { type: 'number', minimum: 0, maximum: 1, description: 'Optional domesticate ancestry turnover Delta_D in [0, 1].' },
      },
    },
  },
  {
    name: 'ohge_adna_taphonomy',
    description:
      'Read-only Studio 13 Arrhenius aDNA depurination kinetics, thermal-age equivalence, sedaDNA depositional enrichment, and M64 regional deficit crosswalk (OD-N13-03 annual snapshot).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        regionId: {
          type: 'string',
          enum: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'africa', 'americas'],
          description: 'Optional M64 regional crosswalk key.',
        },
        tempC: { type: 'number', minimum: -60, maximum: 80, description: 'Burial mean annual temperature in Celsius.' },
        burialAgeYr: { type: 'number', minimum: 0, maximum: 10000000, description: 'Burial age in years (default: 2000).' },
        adsorptionProtection: { type: 'number', minimum: 0, exclusiveMaximum: 1, description: 'Mineral adsorption protection fraction in [0, 1) (default: 0).' },
      },
    },
  },
  {
    name: 'ohge_language_atlas',
    description:
      'Read-only lazy 4-Tier Glottolog 5.4 Global Language Atlas (496 nodes across 40 families, 89 subfamilies, 209 parent languages, 158 dialects; 11 canonical epochs plus early_modern bridge; diachronic anc chains; Glottocode and ISO 639-3 lookups; WCAG/CVD swatches; and 8 Genes-vs-Languages concordance cases; CC-BY-4.0).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: {
          type: 'string',
          enum: ['summary', 'nodes', 'node', 'lineage', 'concordance', 'year'],
          description: 'Query mode (default inferred from arguments or "summary").',
        },
        tier: { type: 'integer', minimum: 1, maximum: 4, description: 'Optional tier filter (1=Family, 2=Subfamily, 3=Parent, 4=Dialect).' },
        epoch: {
          type: 'string',
          enum: ['S1', 'S1b', 'S2', 'S3', 'S4', 'S5', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern_1900', 'modern_2026'],
          description: 'Optional linguistic checkpoint or early_modern bridge filter.',
        },
        scope: {
          type: 'string',
          enum: ['eu', 'mn', 'sa', 'ec', 'so', 'af', 'am', 'europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'],
          description: 'Optional scope code or WorldScopeId filter.',
        },
        attestation: {
          type: 'string',
          enum: ['attested_written', 'reconstructed_consensus', 'hypothesized_substrate'],
          description: 'Optional epigraphic attestation status filter.',
        },
        nodeId: { type: 'string', description: 'Exact language node ID (fam_*, sub_*, lang_*, dial_*) for mode="node", "lineage", or family filter in "concordance".' },
        glottocode: { type: 'string', description: 'Glottolog 5.4 Glottocode lookup (e.g. "homs1234", "indo1319").' },
        iso: { type: 'string', description: 'ISO 639-3 3-letter language code lookup (e.g. "eng", "lat", "hyw").' },
        query: { type: 'string', description: 'Optional diacritic-folding search query across IDs, names, scripts, and notes.' },
        yearCe: { type: 'number', minimum: -10000, maximum: 2500, description: 'Optional calendar year CE (negative for BCE) for epoch resolution or attestation check.' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Maximum nodes returned (default: 40).' },
      },
    },
  },
  {
    name: 'ohge_render_genui',
    description:
      'Compile a validated, CSP-strict, zero-HTML GenUiSceneV1 declarative brief, standalone accessible SVG, Print-Out Markdown/HTML, citation audit, and #genui= share hash from live engine computations (10 sources: admixture, mtdna, ydna, prehistoric-atlas, demographics, m64-shards, rsid-explorer, pane, frame-lite, phylotree). Redacts private 25D coordinates and raw SNPs by default (includePrivateCoords: false).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['source'],
      properties: {
        source: {
          type: 'string',
          enum: [...GENUI_SOURCE_LIST],
          description: 'Engine source domain to compile into a declarative GenUiSceneV1.',
        },
        params: {
          type: 'object',
          description: 'Optional source-specific parameters (target, preset, adc, epoch, slice, region, scope, era, granularity, clade, focusCompositeId, track, nonClinical, variants, sampleId, file).',
        },
        formats: {
          type: 'array',
          items: { type: 'string', enum: [...GENUI_FORMAT_LIST] },
          description: 'Output formats to render (default: ["json", "svg", "markdown"]).',
        },
        includePrivateCoords: {
          type: 'boolean',
          description: 'Explicit opt-in for private 25D coordinates or custom sample details (default: false; strictly redacted when false).',
        },
        theme: {
          type: 'string',
          enum: [...GENUI_THEME_LIST],
          description: 'Accessible semantic palette for SVG and Print-Out HTML (default: "navy-gold-light").',
        },
      },
    },
  },
  {
    name: 'ohge_arg_tree_explorer',
    description:
      'Simulate a deterministic seeded Hudson coalescent-with-recombination Ancestral Recombination Graph (ARG) and minimal succinct tskit-style edge table for n in 2..12 haplotypes, returning local Newick trees, SPR transitions, TMRCA profile, compression ratio, and expected ancestral breakpoints (Studio 14, N14-GEN-01, Apache-2.0, educational only).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['n', 'lengthBp', 'rho', 'seed'],
      properties: {
        n: { type: 'integer', minimum: 2, maximum: 12, description: 'Sample haplotype count (integer in 2..12).' },
        lengthBp: { type: 'integer', minimum: 100, maximum: 10000000, description: 'Simulated locus length in base pairs (100..10000000).' },
        rho: { type: 'number', minimum: 0, maximum: 50, description: 'Population-scaled recombination rate 4*Ne*r*L (finite in 0..50).' },
        seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Unsigned 32-bit integer PRNG seed (Mulberry32).' },
        includeEdges: { type: 'boolean', description: 'Include full succinct edge table records (default: false).' },
      },
    },
  },
  {
    name: 'ohge_archaic_deserts',
    description:
      'Compute radiocarbon-anchored Pleistocene archaic admixture pulse dates (45..49 ka), exponential recombination tract-length decay, and purifying-selection ODE clearance across the 5 canonical modern human Neanderthal deserts including the Zlatý kůň chr1 caveat (Studio 14, N14-GEN-03, CC-BY-4.0 + Apache-2.0, non-clinical).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: {
          type: 'string',
          enum: ['tract', 'pulse', 'ode', 'catalog'],
          description: 'Analysis mode: tract decay, pulse date inversion, purifying-selection ODE, or canonical 5-desert catalog.',
        },
        m: { type: 'number', description: 'Initial archaic admixture fraction in (0, 0.5).' },
        rMorgansPerMb: { type: 'number', description: 'Recombination rate in Morgans/Mb in [1e-6, 0.1] (default: 0.01).' },
        generations: { type: 'number', description: 'Elapsed generations (tract: [1+1e-9, 100000]; ode: [0, 100000]).' },
        thresholdMb: { type: 'number', description: 'Tract length threshold in Mb in [0, 1000] (default: 1.0).' },
        sampleAgeBp: { type: 'number', description: 'Radiocarbon sample age in years BP in [0, 150000].' },
        meanTractMb: { type: 'number', description: 'Observed mean archaic tract length in Mb in [1e-6, 500].' },
        genYears: { type: 'number', description: 'Generation interval in years in [26, 32] (default: 29).' },
        p0: { type: 'number', description: 'Initial archaic ancestry proportion in [1e-9, 0.5).' },
        s: { type: 'number', description: 'Effective purifying selection coefficient in [1e-12, 2].' },
        pTarget: { type: 'number', description: 'Desert clearance threshold in [1e-12, p0) (default: 0.001).' },
      },
    },
  },
  {
    name: 'ohge_selection_sv_lab',
    description:
      'Integrate deterministic diploid Wright-Fisher time-variant directional selection s(t) and dominance h trajectories (LCT, FADS1, SLC45A2, HFE/MHC reversal; strictly unembargoed DOIs) and compare Long-Read SV/VNTR blind spots grounded in Schloissnig et al. (2025, 10.1038/s41586-025-09290-7) (Studio 14, N14-GEN-04, CC-BY-4.0 + Apache-2.0, non-clinical).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: {
          type: 'string',
          enum: ['selection', 'sv_blindspot', 'sv_classes', 'presets'],
          description: 'Analysis mode: selection trajectory, SV blind-spot comparator, 5-class SV recall summary, or canonical presets.',
        },
        p0: { type: 'number', minimum: 0, maximum: 1, description: 'Initial derived allele frequency in [0, 1].' },
        h: { type: 'number', minimum: 0, maximum: 1, description: 'Dominance coefficient in [0, 1] (default: 0.5).' },
        epochs: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['generations', 's'],
            properties: {
              label: { type: 'string' },
              generations: { type: 'integer', minimum: 1, maximum: 5000 },
              s: { type: 'number', minimum: -0.95, maximum: 5 },
            },
          },
          description: 'Piecewise selection epochs (1..32 entries, total generations <= 10000).',
        },
        longReadCount: { type: 'number', description: 'Long-read SV baseline count in [1e-6, 1e9].' },
        shortReadCount: { type: 'number', description: 'Short-read SV count in [1e-6, longReadCount].' },
        snpArrayCount: { type: 'number', description: 'SNP-array directly tagged SV count in [0, shortReadCount].' },
        ancestryGroup: {
          type: 'string',
          enum: ['african', 'non_african'],
          description: 'Optional Schloissnig et al. (2025) matched short-read benchmark preset ("african" or "non_african").',
        },
      },
    },
  },
  ...V310_MCP_TOOLS,
  ...V320_MCP_TOOLS,
  ...V330_MCP_TOOLS,
].map(attachProvenanceSchema));

const TOOL_BY_NAME = new Map(MCP_TOOLS.map(t => [t.name, t]));
const TOOL_ALIASES = new Map([
  ['g25_modern_demographics', 'ohge_modern_demographics'],
  ['g25_mtdna', 'ohge_mtdna'],
  ['g25_prehistoric_atlas', 'ohge_prehistoric_atlas'],
  ['g25_rsid_explorer', 'ohge_rsid_explorer'],
  ['g25_open_basis_pane', 'ohge_open_basis_pane'],
  ['g25_frame_migration', 'ohge_frame_migration'],
  ['g25_sex_biased_mobility', 'ohge_sex_biased_mobility'],
  ['g25_phylotree_audit', 'ohge_phylotree_audit'],
  ['g25_m64_shards', 'ohge_m64_shards'],
  ['g25_ancient_pathogens', 'ohge_ancient_pathogens'],
  ['g25_gene_language_entropy', 'ohge_gene_language_entropy'],
  ['g25_ghost_ancestors', 'ohge_ghost_ancestors'],
  ['g25_paleodiet_cnv', 'ohge_paleodiet_cnv'],
  ['g25_recombination_atlas', 'ohge_recombination_atlas'],
  ['g25_pangenome_bias', 'ohge_pangenome_bias'],
  ['g25_domesticate_comigration', 'ohge_domesticate_comigration'],
  ['g25_adna_taphonomy', 'ohge_adna_taphonomy'],
  ['g25_language_atlas', 'ohge_language_atlas'],
  ['g25_render_genui', 'ohge_render_genui'],
  ['g25_arg_tree_explorer', 'ohge_arg_tree_explorer'],
  ['g25_archaic_deserts', 'ohge_archaic_deserts'],
  ['g25_selection_sv_lab', 'ohge_selection_sv_lab'],
  ...V310_LEGACY_ALIASES,
  ...V320_LEGACY_ALIASES,
  ...V330_LEGACY_ALIASES,
  ...MCP_TOOLS.filter(t => t.name.startsWith('g25_')).map(t => [`ohge_${t.name.slice(4)}`, t.name]),
]);

function requireEngineExport(name) {
  const val = g25[name];
  if (val === undefined) {
    throw new Error(`Engine dist/index.js does not export "${name}". Rebuild with "npm run build".`);
  }
  return val;
}

const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_INLINE_GENOTYPE_KEYS = 2_000;
const MAX_INLINE_GENOTYPE_BYTES = 256 * 1024;
const FORBIDDEN_GENOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validateInlineGenotypes(raw) {
  const obj = assertObject(raw, 'genotypes');
  const entries = Object.entries(obj);
  if (entries.length > MAX_INLINE_GENOTYPE_KEYS) {
    throw new Error(`Inline genotypes exceeds ${MAX_INLINE_GENOTYPE_KEYS} marker cap.`);
  }
  const map = new Map();
  let approxBytes = 2;
  for (let i = 0; i < entries.length; i++) {
    const [k, v] = entries[i];
    const key = k.trim();
    if (!key || key.length > 64 || FORBIDDEN_GENOTYPE_KEYS.has(key)) {
      throw new Error(`Invalid genotype marker key "${key.slice(0, 32)}".`);
    }
    if (typeof v !== 'string' || v.length === 0 || v.length > 4) {
      throw new Error(`Invalid genotype value for "${key}": expected 1..4 character genotype string.`);
    }
    approxBytes += Buffer.byteLength(key, 'utf8') + Buffer.byteLength(v, 'utf8') + 6;
    if (approxBytes > MAX_INLINE_GENOTYPE_BYTES) {
      throw new Error('Inline genotypes exceeds 256 KB cap.');
    }
    map.set(key.toLowerCase(), v);
  }
  return map;
}

function assertObject(val, label) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return val;
}

function validateEnum(value, allowedSet, fieldName) {
  if (typeof value !== 'string' || !allowedSet.has(value)) {
    throw new Error(
      `Invalid "${fieldName}": expected one of ${Array.from(allowedSet).join(', ')}.`,
    );
  }
  return value;
}

function validateStringArray(value, fieldName) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) {
    throw new Error(`"${fieldName}" must be an array of strings.`);
  }
  if (value.length > MAX_INLINE_GENOTYPE_KEYS) {
    throw new Error(`"${fieldName}" exceeds ${MAX_INLINE_GENOTYPE_KEYS} items cap.`);
  }
  let totalBytes = 0;
  const out = [];
  for (let i = 0; i < value.length; i++) {
    const s = value[i].trim();
    totalBytes += Buffer.byteLength(s, 'utf8');
    if (totalBytes > MAX_INLINE_GENOTYPE_BYTES) {
      throw new Error(`"${fieldName}" exceeds 256 KB cap.`);
    }
    if (s.length > 0) out.push(s);
  }
  return out;
}

function validateOptionalBoolean(value, fieldName) {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid "${fieldName}": expected a boolean.`);
  }
  return value;
}

function validateOptionalString(value, fieldName) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`Invalid "${fieldName}": expected a string.`);
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_INLINE_TEXT_BYTES) {
    throw new Error(`Inline ${fieldName} exceeds 2 MB cap.`);
  }
  return value;
}

function validateIntRange(value, fallback, min, max, fieldName) {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid "${fieldName}": expected an integer between ${min} and ${max}.`);
  }
  return value;
}

function validateAdc(value) {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || !VALID_ADC.has(value)) {
    throw new Error(`Invalid "adc": expected one of ${ADC_LIST.join(', ')}.`);
  }
  return value;
}

function validateOptionalScope(value) {
  if (value === undefined || value === null) return null;
  return validateEnum(value, VALID_SCOPES, 'scope');
}

function validatePreset(value, scope = null) {
  const defaultPreset = scope ? g25.getWorldScope(scope).defaultPresetId : 'european_iron_age';
  const preset = value ?? defaultPreset;
  const valid = new Set(getPresetIds());
  if (typeof preset !== 'string' || !valid.has(preset)) {
    throw new Error(`Invalid "preset": expected one of ${Array.from(valid).join(', ')}.`);
  }
  return preset;
}

function resolveTarget(rawTarget, extendedCorpus = null) {
  if (typeof rawTarget !== 'string' || !rawTarget.trim()) {
    throw new Error('Required "target" must be a non-empty population ID or 25D G25 CSV line.');
  }
  if (Buffer.byteLength(rawTarget, 'utf8') > MAX_INLINE_TEXT_BYTES) {
    throw new Error('Inline target exceeds 2 MB cap.');
  }
  const needle = rawTarget.trim();
  const lower = needle.toLowerCase();
  const modernPool = extendedCorpus ? extendedCorpus.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
  const ancientPool = extendedCorpus ? extendedCorpus.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;

  const modExact = modernPool.find(
    p =>
      p.id.toLowerCase() === lower ||
      p.rawKey.toLowerCase() === lower ||
      p.display.toLowerCase() === lower,
  );
  if (modExact) {
    return {
      label: modExact.display,
      coords: modExact.coords,
      sourceKind: 'modern',
      id: modExact.id,
      looksUnscaled: false,
    };
  }

  const ancExact = ancientPool.find(
    c =>
      c.id.toLowerCase() === lower ||
      c.rawKey.toLowerCase() === lower ||
      c.display.toLowerCase() === lower,
  );
  if (ancExact) {
    return {
      label: ancExact.display,
      coords: ancExact.coords,
      sourceKind: 'ancient',
      id: ancExact.id,
      looksUnscaled: false,
    };
  }

  const histExact = (g25.HISTORICAL_FIGURES ?? []).find(
    f =>
      f.id.toLowerCase() === lower ||
      f.sampleCode.toLowerCase() === lower ||
      f.name.toLowerCase() === lower ||
      f.shortName.toLowerCase() === lower,
  );
  if (histExact) {
    return {
      label: histExact.name,
      coords: histExact.coords,
      sourceKind: 'historical',
      id: histExact.id,
      looksUnscaled: false,
    };
  }

  const parsed = g25.parseG25Coordinates(needle);
  if (parsed.samples.length === 0) {
    const errDetail = parsed.errors.map(e => `line ${e.line}: ${e.code}`).join('; ');
    throw new Error(
      `Could not resolve target "${needle.slice(0, 60)}" as a population ID or valid 25D G25 vector (${errDetail || 'invalid input'}).`,
    );
  }
  if (parsed.samples.length === 1) {
    const s = parsed.samples[0];
    return {
      label: s.label,
      coords: s.coords,
      sourceKind: 'g25',
      id: null,
      looksUnscaled: s.looksUnscaled,
    };
  }
  return {
    label: `${parsed.samples[0].label} (avg n=${parsed.samples.length})`,
    coords: g25.averageVectors(parsed.samples.map(s => s.coords)),
    sourceKind: 'g25',
    id: null,
    looksUnscaled: parsed.unscaledWarning,
  };
}

function inferHaploGranularity(cladeIds, explicit) {
  if (explicit !== undefined && explicit !== null) {
    return validateEnum(explicit, VALID_HAPLO_GRANULARITIES, 'granularity');
  }
  if (!cladeIds || cladeIds.length === 0) return 'subclade';
  const macroIds = new Set(g25.getHaplogroupKey('macro', 'global').map(k => k.id));
  const subIds = new Set(g25.getHaplogroupKey('subclade', 'global').map(k => k.id));
  const ancIds = new Set(g25.getHaplogroupKey('ancestral', 'global').map(k => k.id));
  const resolveId = id => g25.getHaplogroupEntry(id)?.id ?? id;
  if (cladeIds.every(raw => ancIds.has(resolveId(raw)) && !macroIds.has(resolveId(raw)) && !subIds.has(resolveId(raw)))) {
    return 'ancestral';
  }
  const hasSubOnly = cladeIds.some(raw => {
    const id = resolveId(raw);
    return subIds.has(id) && !macroIds.has(id);
  });
  if (hasSubOnly) return 'subclade';
  return cladeIds.every(raw => macroIds.has(resolveId(raw))) ? 'macro' : 'subclade';
}

function resolveModernPoolForEra(era, baseModern) {
  if (!era || era === 'indigenous') return baseModern;
  return g25.buildAlternativeModernPopulations(era, baseModern);
}

function inferMtDnaGranularity(cladeIds, explicit) {
  if (explicit !== undefined && explicit !== null) {
    return validateEnum(explicit, VALID_HAPLO_GRANULARITIES, 'granularity');
  }
  if (!cladeIds || cladeIds.length === 0) return 'macro';
  const macroIds = new Set(g25.getMtDnaKey('macro', 'global').map(k => k.id));
  const subIds = new Set(g25.getMtDnaKey('subclade', 'global').map(k => k.id));
  const ancIds = new Set(g25.getMtDnaKey('ancestral', 'global').map(k => k.id));
  const resolveId = id => g25.getMtDnaEntry(id)?.id ?? id;
  if (cladeIds.every(raw => ancIds.has(resolveId(raw)) && !macroIds.has(resolveId(raw)) && !subIds.has(resolveId(raw)))) {
    return 'ancestral';
  }
  const hasSubOnly = cladeIds.some(raw => {
    const id = resolveId(raw);
    return subIds.has(id) && !macroIds.has(id);
  });
  if (hasSubOnly) return 'subclade';
  return cladeIds.every(raw => macroIds.has(resolveId(raw))) ? 'macro' : 'subclade';
}

function validateMtDnaCladeIds(cladeIds, granularity) {
  const allowed = new Set(g25.getMtDnaKey(granularity, 'global').map(k => k.id));
  const normalized = [];
  const invalid = [];
  for (const raw of cladeIds) {
    const canonical = g25.getMtDnaEntry(raw)?.id ?? raw;
    if (allowed.has(canonical)) {
      normalized.push(canonical);
    } else {
      invalid.push(raw);
    }
  }
  if (invalid.length > 0) {
    throw new Error(`Unknown ${granularity} mtDNA clade(s): ${invalid.join(', ')}.`);
  }
  return [...new Set(normalized)];
}

function validateCladeIds(cladeIds, granularity, allowMacroExpansion = false) {
  const allowed = new Set(g25.getHaplogroupKey(granularity, 'global').map(k => k.id));
  const macroAllowed =
    allowMacroExpansion && granularity === 'subclade'
      ? new Set(g25.getHaplogroupKey('macro', 'global').map(k => k.id))
      : null;
  const allSubs = macroAllowed ? g25.getHaplogroupKey('subclade', 'global') : null;
  const normalized = [];
  const invalid = [];
  for (const raw of cladeIds) {
    const canonical = g25.getHaplogroupEntry(raw)?.id ?? raw;
    if (allowed.has(canonical)) {
      normalized.push(canonical);
    } else if (macroAllowed && macroAllowed.has(canonical) && allSubs) {
      for (const sub of allSubs) {
        if (sub.macroGroup === canonical) normalized.push(sub.id);
      }
    } else {
      invalid.push(raw);
    }
  }
  if (invalid.length > 0) {
    throw new Error(
      `Unknown ${granularity} Y-DNA clade(s): ${invalid.join(', ')}.`,
    );
  }
  return [...new Set(normalized)];
}

function validateAutosomalKeys(keys, granularity, epochsToCheck, ancientPool, modernPool) {
  if (!keys || keys.length === 0) return [];
  const validGroups = new Set();
  for (const ep of epochsToCheck) {
    for (const entry of g25.listEpochGroups(ep, granularity, ancientPool, modernPool, 'global', false)) {
      validGroups.add(entry.group);
    }
  }
  const invalid = keys.filter(k => !validGroups.has(k));
  if (invalid.length > 0) {
    const epochLabel = epochsToCheck.length === 1 ? `epoch "${epochsToCheck[0]}"` : 'any epoch';
    throw new Error(
      `Unknown ${granularity} autosomal group(s) for ${epochLabel}: ${invalid.join(', ')}.`,
    );
  }
  return keys;
}

function summarizeGridField(values, landMask) {
  let landCells = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (landMask[i] && Number.isFinite(values[i])) {
      landCells += 1;
      sum += values[i];
    }
  }
  return {
    landCells,
    meanLandValue: landCells > 0 ? Number((sum / landCells).toFixed(6)) : null,
  };
}

function readLocalGenomeFile(filePath, label = 'raw genome') {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('"filePath" must be a non-empty local file path.');
  }
  return readLocalFileJailed(filePath, MAX_GENOME_FILE_BYTES, label, {
    requireAllowedRoot: true,
  });
}

function schemaAllowsNull(propSchema) {
  if (!propSchema || typeof propSchema !== 'object') return false;
  if (propSchema.type === 'null') return true;
  if (Array.isArray(propSchema.type) && propSchema.type.includes('null')) return true;
  if (Array.isArray(propSchema.anyOf) && propSchema.anyOf.some(schemaAllowsNull)) return true;
  if (Array.isArray(propSchema.oneOf) && propSchema.oneOf.some(schemaAllowsNull)) return true;
  return false;
}

async function executeTool(rawName, rawArgs, execCtx = null) {
  const name = TOOL_ALIASES.get(rawName) ?? rawName;
  const toolDef = TOOL_BY_NAME.get(name);
  if (!toolDef) {
    throw new Error(`Unknown tool: "${rawName}". Call "tools/list" to inspect available tools.`);
  }
  const args = rawArgs === undefined ? {} : assertObject(rawArgs, 'arguments');
  const allowedProps = toolDef.inputSchema?.properties ?? {};
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(allowedProps, key)) {
      throw new Error(
        `Unknown argument "${key}" for tool "${name}". Allowed properties: ${Object.keys(allowedProps).join(', ')}.`,
      );
    }
    const val = args[key];
    const propSchema = allowedProps[key];
    if (val === null && !schemaAllowsNull(propSchema)) {
      throw new Error(`Invalid null value for argument "${key}" in tool "${name}".`);
    }
    if (
      Array.isArray(val) &&
      propSchema?.items &&
      !schemaAllowsNull(propSchema.items) &&
      val.some(item => item === null)
    ) {
      throw new Error(`Invalid null element in array argument "${key}" for tool "${name}".`);
    }
    if (typeof val === 'string' && Buffer.byteLength(val, 'utf8') > MAX_INLINE_TEXT_BYTES) {
      throw new Error(`Inline ${key} exceeds 2 MB cap.`);
    }
  }
  const provOpts = await extractMcpProvenanceOptions(args);
  const toolResult = await executeToolCore(name, provOpts.cleanArgs, execCtx);
  return provOpts.includeProvenance
    ? attachMcpProvenanceEnvelope(toolResult, name, provOpts.cleanArgs, provOpts)
    : toolResult;
}

async function executeToolCore(name, args, execCtx = null) {
  switch (name) {
    case 'g25_catalog': {
      const kind = validateEnum(
        args.kind,
        new Set(['scopes', 'epochs', 'groups', 'haplogroups', 'traits', 'trait_maps', 'modern_populations', 'historical_figures', 'license_meta', 'license-meta', 'm64_shards', 'm64-shards']),
        'kind',
      );
      if (kind === 'm64_shards' || kind === 'm64-shards') {
        const m64 = await loadM64ManifestModule();
        return { kind: 'm64_shards', manifest: m64.M64_SHARD_MANIFEST };
      }
      if (kind === 'license_meta' || kind === 'license-meta') {
        const lm = await loadLicenseMetaModule();
        const rawQ = validateOptionalString(args.query, 'query')?.trim().toLowerCase() ?? '';
        const list = rawQ
          ? lm.DATASET_LICENSE_LIST.filter(m =>
              `${m.datasetId} ${m.title} ${m.spdx} ${m.subpaths.join(' ')}`.toLowerCase().includes(rawQ),
            )
          : lm.DATASET_LICENSE_LIST;
        return {
          kind: 'license_meta',
          commercialSafeSpdxIds: lm.COMMERCIAL_SAFE_SPDX_IDS,
          count: list.length,
          datasets: list,
        };
      }
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const scope = validateOptionalScope(args.scope);
      if (kind === 'trait_maps') {
        const maps = requireEngineExport('TRAIT_MAP_CATALOG').map(t => ({
          id: t.id,
          rsid: t.rsid,
          gene: t.gene,
          derivedAllele: t.derivedAllele,
          title: t.title,
          parentDomain: t.parentDomain,
          traitSubgroup: t.traitSubgroup,
          colorHex: t.colorHex,
          citationIds: t.citationIds,
        }));
        return { kind, count: maps.length, traitMaps: maps };
      }
      if (kind === 'scopes') {
        const shards = extended ? await loadShardsModule() : null;
        const scopes = g25.WORLD_SCOPES.map(ws => {
          if (shards) {
            if (ws.id === 'global') {
              return {
                ...ws,
                modernCount: shards.SHARD_COMBINED_STATS.totalModernCount,
                ancientCount: shards.SHARD_COMBINED_STATS.totalAncientCount,
              };
            }
            const entry = shards.CORPUS_SHARD_MANIFEST.regions[ws.id];
            return {
              ...ws,
              modernCount: entry.totalModernCount,
              ancientCount: entry.totalAncientCount,
            };
          }
          return {
            ...ws,
            modernCount: g25.filterModernByScope(g25.MODERN_POPULATIONS, ws.id).length,
            ancientCount: g25.filterAncientByScope(g25.ANCIENT_COHORTS, ws.id).length,
          };
        });
        return { kind, extended, count: scopes.length, scopes };
      }
      const ext = extended ? await loadExtendedCorpus(scope, includePeriphery) : null;
      const rawModern = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
      const rawAncient = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
      const modernPool = scope ? g25.filterModernByScope(rawModern, scope, includePeriphery) : rawModern;
      const ancientPool = scope ? g25.filterAncientByScope(rawAncient, scope, includePeriphery) : rawAncient;
      if (kind === 'epochs') {
        const epochs = g25.MAP_EPOCH_METADATA.map(meta => {
          const cohortCount =
            meta.id === 'modern'
              ? modernPool.length
              : ancientPool.filter(c => g25.cohortMatchesEpoch(c, meta.id)).length;
          return {
            ...meta,
            defaultPresetId:
              meta.id === 'modern' ? null : g25.epochToPresetId(meta.id, scope ?? 'europe'),
            cohortCount,
            parentGroupCount: g25.listEpochGroups(meta.id, 'parent', ancientPool, modernPool, scope ?? undefined).length,
            subgroupCount: g25.listEpochGroups(meta.id, 'subgroup', ancientPool, modernPool, scope ?? undefined).length,
          };
        });
        return {
          kind,
          extended,
          ...(scope ? { scope } : {}),
          count: epochs.length,
          epochs,
          ...(ext ? { extendedStats: ext.EXTENDED_CORPUS_STATS } : {}),
        };
      }
      if (kind === 'groups') {
        const epochRaw = args.epoch ?? 'iron_age';
        const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
        const groups =
          epochRaw === 'all'
            ? g25.listAvailableGroups(granularity, ancientPool)
            : g25.listEpochGroups(
                validateEnum(epochRaw, VALID_EPOCHS, 'epoch'),
                granularity,
                ancientPool,
                modernPool,
                scope ?? undefined,
                includePeriphery,
              );
        return { kind, extended, includePeriphery, ...(scope ? { scope } : {}), epoch: epochRaw, granularity, count: groups.length, groups };
      }
      if (kind === 'haplogroups') {
        const granularity = validateEnum(args.granularity ?? 'subclade', VALID_HAPLO_GRANULARITIES, 'granularity');
        const hapScope = scope ?? 'europe';
        const entries = g25.getHaplogroupKey(granularity, hapScope, includePeriphery).map(e => ({
          id: e.id,
          label: e.label,
          macroGroup: e.macroGroup,
          isMacro: e.isMacro,
          synonyms: e.synonyms,
          associatedLabel: e.associatedLabel,
          geographicPeak: e.geographicPeak,
          horizon: e.horizon,
          color: e.color,
          ink: e.ink,
          worldScopes: e.worldScopes,
        }));
        return {
          kind,
          granularity,
          scope: hapScope,
          includePeriphery,
          count: entries.length,
          caveat: g25.YDNA_INTERPRETIVE_CAVEAT,
          haplogroups: entries,
        };
      }
      if (kind === 'traits') {
        const catalog = requireEngineExport('TRAITS_CATALOG');
        const category =
          args.category !== undefined
            ? validateEnum(args.category, VALID_TRAIT_CATEGORIES, 'category')
            : null;
        const filtered = category ? catalog.filter(t => t.category === category) : catalog;
        return {
          kind,
          category: category ?? 'all',
          count: filtered.length,
          traits: filtered.map(t => ({
            rsid: t.rsid,
            gene: t.gene,
            chrom: t.chrom,
            posHg19: t.posHg19,
            ref: t.ref,
            alt: t.alt,
            category: t.category,
            parentDomain: t.parentDomain,
            traitSubgroup: t.traitSubgroup,
            notableMode: t.notableMode,
            title: t.title,
            effectAllele: t.effectAllele,
            citationId: t.citationId,
            sourceDatabase: t.sourceDatabase,
          })),
        };
      }
      if (kind === 'historical_figures') {
        const figs = requireEngineExport('HISTORICAL_FIGURES');
        const note = requireEngineExport('HISTORICAL_FIGURES_SCHOLARLY_NOTE');
        return {
          kind,
          count: figs.length,
          note,
          figures: figs.map(f => ({
            id: f.id,
            name: f.name,
            era: f.era,
            dateRange: f.dateRange,
            region: f.region,
            yHaplogroup: f.yHaplogroup,
            mtDna: f.mtDna,
            citationId: f.citationId,
          })),
        };
      }
      // modern_populations
      const rawQuery = validateOptionalString(args.query, 'query');
      const query = rawQuery ? g25.foldSearchText(rawQuery.trim()) : '';
      const defaultLimit = extended ? 100 : g25.MODERN_POPULATIONS.length;
      const limit = validateIntRange(args.limit, defaultLimit, 1, 500, 'limit');
      const filtered = query
        ? modernPool.filter(p =>
            g25.foldSearchText(`${p.id} ${p.display} ${p.country} ${p.macroGroup} ${p.subgroup ?? ''}`).includes(query),
          )
        : modernPool;
      const sliced = filtered.slice(0, limit).map(p => ({
        id: p.id,
        rawKey: p.rawKey,
        display: p.display,
        country: p.country,
        macroGroup: p.macroGroup,
        subgroup: p.subgroup ?? null,
        worldScope: p.worldScope ?? null,
        lat: p.lat,
        lon: p.lon,
        n: p.n ?? null,
        ...(p.citationId ? { citationId: p.citationId } : {}),
      }));
      return {
        kind,
        extended,
        ...(scope ? { scope } : {}),
        total: filtered.length,
        returned: sliced.length,
        populations: sliced,
      };
    }

    case 'g25_admixture': {
      const target = resolveTarget(args.target);
      const scope = validateOptionalScope(args.scope);
      const preset = validatePreset(args.preset, scope);
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const adc = validateAdc(args.adc);
      const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const explicitAdded = validateStringArray(args.addedGroups, 'addedGroups');
      const peripheryAdded = includePeriphery
        ? resolvePeripheryAddedGroups(preset, granularity, scope, excludedGroups)
        : [];
      const addedGroups = [...new Set([...explicitAdded, ...peripheryAdded])];

      const bundle = g25.buildCustomPresetSources(preset, granularity, {
        excludedGroups,
        addedGroups,
      });
      if (bundle.sources.length === 0) {
        throw new Error('No source cohorts remain after applying excludedGroups/addedGroups.');
      }
      const fit = g25.fitAdmixture(bundle.sources, target.coords, target.label, adc, bundle.groupOrder);
      const shares = [...fit.shares]
        .sort((a, b) => b.share - a.share)
        .map(s => ({
          group: s.group,
          share: Number(s.share.toFixed(6)),
          pct: Number((s.share * 100).toFixed(2)),
          sampleCount: s.sampleCount,
        }));

      let diff = undefined;
      if (bundle.removedGroups.length > 0 || bundle.addedGroups.length > 0) {
        const base = g25.buildPresetSources(preset, granularity);
        const baseFit = g25.fitAdmixture(base.sources, target.coords, target.label, adc, base.groupOrder);
        diff = g25.compareAdmixtureFits(baseFit, fit);
      }

      return {
        target: {
          label: target.label,
          sourceKind: target.sourceKind,
          id: target.id,
          looksUnscaled: target.looksUnscaled,
        },
        preset,
        granularity,
        adc,
        includePeriphery,
        activeGroups: bundle.activeGroups,
        removedGroups: bundle.removedGroups,
        addedGroups: bundle.addedGroups,
        distance: Number(fit.distance.toFixed(6)),
        distancePct: Number((fit.distance * 100).toFixed(4)),
        shares,
        topSamples: fit.sampleWeights.slice(0, 10).map(item => ({
          id: item.sample.id,
          label: item.sample.label,
          group: item.sample.group,
          weight: Number(item.weight.toFixed(6)),
        })),
        ...(diff ? { diff } : {}),
      };
    }

    case 'g25_ghost': {
      const target = resolveTarget(args.target);
      if (typeof args.subtractGroup !== 'string' || !args.subtractGroup.trim()) {
        throw new Error('Required "subtractGroup" must be a non-empty group name.');
      }
      const subtractGroup = args.subtractGroup.trim();
      const scope = validateOptionalScope(args.scope);
      const preset = validatePreset(args.preset, scope);
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const adc = validateAdc(args.adc);
      const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
      const addedGroups = validateStringArray(args.addedGroups, 'addedGroups');

      const bundle = g25.buildCustomPresetSources(preset, granularity, {
        excludedGroups,
        addedGroups,
      });
      if (bundle.sources.length === 0) {
        throw new Error('No source cohorts available for ghost calculation.');
      }
      const baseFit = g25.fitAdmixture(bundle.sources, target.coords, target.label, adc, bundle.groupOrder);
      const outcome = g25.computeGhostProfile(bundle.sources, baseFit, target.coords, subtractGroup, adc);

      if (!outcome.ok) {
        throw new Error(
          `Ghost subtraction failed for "${subtractGroup}": ${outcome.reason} (share=${(outcome.share * 100).toFixed(2)}%). Available groups: ${bundle.activeGroups.join(', ')}.`,
        );
      }
      return {
        ok: true,
        target: target.label,
        preset,
        granularity,
        adc,
        subtractedGroup: outcome.subtractedGroup,
        subtractedShare: Number(outcome.subtractedShare.toFixed(6)),
        subtractedPct: Number((outcome.subtractedShare * 100).toFixed(2)),
        baseDistance: Number(baseFit.distance.toFixed(6)),
        ghostLabel: outcome.ghostLabel,
        ghostDistance: Number(outcome.ghostFit.distance.toFixed(6)),
        ghostG25Line: g25.formatG25Line(outcome.ghostLabel, outcome.ghostCoords, 6),
        ghostCoords: outcome.ghostCoords,
        ghostShares: [...outcome.ghostFit.shares]
          .sort((a, b) => b.share - a.share)
          .map(s => ({
            group: s.group,
            share: Number(s.share.toFixed(6)),
            pct: Number((s.share * 100).toFixed(2)),
            sampleCount: s.sampleCount,
          })),
      };
    }

    case 'g25_closest': {
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const scope = validateOptionalScope(args.scope);
      const ext = extended ? await loadExtendedCorpus(scope) : null;
      const isBatch = args.targets !== undefined;
      if (isBatch && args.target !== undefined) throw new Error('Provide either "target" or "targets", not both.');
      if (!isBatch && args.target === undefined) throw new Error('Required "target" (or "targets" array) must be provided.');
      if (isBatch && (!Array.isArray(args.targets) || args.targets.length < 1 || args.targets.length > 64)) {
        throw new Error('"targets" must be an array of 1..64 population IDs or 25D G25 CSV lines.');
      }
      const resolvedTargets = isBatch ? args.targets.map(t => resolveTarget(t, ext)) : [resolveTarget(args.target, ext)];
      const period = validateEnum(args.period ?? 'all', VALID_PERIODS, 'period');
      const limit = validateIntRange(args.limit, 10, 1, 200, 'limit');
      const metric = validateEnum(args.metric ?? 'euclidean', new Set(['euclidean', 'mahalanobis']), 'metric');
      const useIndex = validateEnum(args.useIndex ?? 'auto', new Set(['auto', 'balltree', 'bruteforce']), 'useIndex');
      const rawQuery = validateOptionalString(args.query, 'query');
      const query = rawQuery ? rawQuery.trim() : '';
      const rawMod = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
      const rawAnc = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
      const refs = g25.buildDefaultReferenceList(
        scope ? g25.filterModernByScope(rawMod, scope) : rawMod,
        scope ? g25.filterAncientByScope(rawAnc, scope) : rawAnc,
      );
      const mapRow = (m, idx) => ({
        rank: idx + 1, distance: Number(m.distance.toFixed(6)), id: m.entry.id, display: m.entry.display,
        country: m.entry.country, kind: m.entry.kind, period: m.entry.period, dateRange: m.entry.dateRange,
        groupLabel: m.entry.groupLabel, citationId: m.entry.citationId ?? null, yHaplogroups: m.entry.yHaplogroups ?? null,
      });
      const mi = await loadMetricIndexModule();
      const filtered = mi.filterClosestReferences(refs, period, query || undefined);
      const diagPrecision = args.diagPrecision !== undefined
        ? args.diagPrecision
        : (metric === 'mahalanobis' && filtered.length > 0 ? mi.computeDiagonalPrecision(filtered.map(r => r.coords)) : undefined);
      const ranked = mi.rankClosestReferences(filtered, resolvedTargets.map(t => t.coords), limit, {
        metric,
        ...(diagPrecision !== undefined ? { diagPrecision } : {}),
        useIndex,
        signal: execCtx?.signal,
        onProgress: execCtx?.onProgress,
      });
      if (isBatch) {
        return {
          batchCount: resolvedTargets.length, extended, corpusSize: refs.length, filteredSize: filtered.length,
          period, query: query || null, limit, metric: ranked.metric, indexKind: ranked.indexKind,
          results: ranked.runs.map((run, i) => ({
            target: resolvedTargets[i].label, count: run.matches.length,
            indexStats: { nodesVisited: run.nodesVisited, distanceEvaluations: run.distanceEvaluations, prunedNodes: run.prunedNodes },
            matches: run.matches.map(mapRow),
          })),
        };
      }
      const run0 = ranked.runs[0];
      return {
        target: resolvedTargets[0].label, extended, corpusSize: refs.length, period, query: query || null, limit,
        ...(metric !== 'euclidean' || useIndex !== 'auto' ? { metric: ranked.metric, indexKind: ranked.indexKind, indexStats: { nodesVisited: run0.nodesVisited, distanceEvaluations: run0.distanceEvaluations, prunedNodes: run0.prunedNodes } } : {}),
        count: run0.matches.length, matches: run0.matches.map(mapRow),
      };
    }

    case 'g25_kriging_summary': {
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const scope = validateOptionalScope(args.scope);
      const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
      const era = validateEnum(args.era ?? 'indigenous', VALID_MODERN_ERAS, 'era');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const maxDistance = args.maxDistance ?? 0.1;
      if (typeof maxDistance !== 'number' || !Number.isFinite(maxDistance) || maxDistance <= 0 || maxDistance > 2) {
        throw new Error('Invalid "maxDistance": expected a finite number in (0, 2].');
      }
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
      const target = resolveTarget(args.target, ext);
      const eraPopulations =
        epoch === 'modern' && era !== 'indigenous'
          ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
          : ext
            ? ext.ALL_MODERN_POPULATIONS
            : undefined;

      const grid = g25.computeEpochKrigingHeatmap(target.coords, epoch, region, maxDistance, {
        granularity,
        excludedGroups,
        ...(scope ? { worldScope: includePeriphery ? 'global' : scope } : {}),
        ...(eraPopulations ? { populations: eraPopulations } : {}),
        ...(ext ? { cohorts: ext.ALL_ANCIENT_COHORTS } : {}),
      });
      const stats = summarizeGridField(grid.values, grid.landMask);
      const nearestAnchors = [...grid.anchors]
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 12)
        .map(a => ({
          id: a.id,
          display: a.display,
          country: a.country,
          lat: a.lat,
          lon: a.lon,
          distance: Number(a.distance.toFixed(6)),
          group: a.group ?? null,
          dateRange: a.dateRange ?? null,
          citationId: a.citationId ?? null,
        }));

      return {
        target: target.label,
        extended,
        includePeriphery,
        epoch,
        era,
        region: grid.region,
        maxDistance,
        granularity,
        bounds: grid.bounds,
        cols: grid.cols,
        rows: grid.rows,
        landCells: stats.landCells,
        minDist: Number(grid.minDist.toFixed(6)),
        maxDistObserved: Number(grid.maxDist.toFixed(6)),
        meanLandDist: stats.meanLandValue,
        contourCount: grid.contours.length,
        contourStep: grid.contourStep,
        totalAnchors: grid.anchors.length,
        nearestAnchors,
        elapsedMs: grid.elapsedMs,
      };
    }

    case 'g25_map_pies': {
      const scope = validateOptionalScope(args.scope);
      const mapEpoch = validateEnum(args.mapEpoch ?? 'modern', VALID_EPOCHS, 'mapEpoch');
      const era = validateEnum(args.era ?? 'indigenous', VALID_MODERN_ERAS, 'era');
      const sourceBasis = validateEnum(args.sourceBasis ?? 'iron_age', VALID_EPOCHS, 'sourceBasis');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const limit = validateIntRange(args.limit, 25, 1, 250, 'limit');
      const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
      const addedGroups = validateStringArray(args.addedGroups, 'addedGroups');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const adcPenalty = validateAdc(args.adc);
      const eraPopulations =
        mapEpoch === 'modern' && era !== 'indigenous'
          ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
          : undefined;

      const allPoints = g25.computeMapAncestryPies(
        mapEpoch,
        sourceBasis,
        region,
        {
          granularity,
          worldScope: scope ?? undefined,
          includePeriphery,
          excludedGroups,
          addedGroups,
          adcPenalty,
        },
        g25.ANCIENT_COHORTS,
        eraPopulations ?? g25.MODERN_POPULATIONS,
      );
      const points = allPoints.slice(0, limit).map(p => ({
        id: p.id,
        display: p.display,
        country: p.country,
        lat: p.lat,
        lon: p.lon,
        groupLabel: p.groupLabel,
        dateRange: p.dateRange ?? null,
        citationId: p.citationId ?? null,
        distance: Number(p.distance.toFixed(6)),
        slices: p.slices.map(s => ({
          key: s.key,
          share: Number(s.share.toFixed(4)),
          pct: Number((s.share * 100).toFixed(1)),
        })),
      }));
      return {
        mapEpoch,
        era,
        sourceBasis,
        region,
        granularity,
        includePeriphery,
        totalPoints: allPoints.length,
        returnedPoints: points.length,
        points,
      };
    }

    case 'g25_ydna_heatmap': {
      const scope = validateOptionalScope(args.scope);
      const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const rawClades = validateStringArray(args.cladeIds, 'cladeIds');
      const granularity = inferHaploGranularity(rawClades, args.granularity);
      const defaults = scope
        ? g25.getHaplogroupKey(granularity, scope, includePeriphery).slice(0, 4).map(k => k.id)
        : granularity === 'macro'
          ? ['R1b']
          : granularity === 'ancestral'
            ? g25.getHaplogroupKey('ancestral', 'europe').slice(0, 3).map(k => k.id)
            : ['I1-M253', 'R1b-U106', 'I2a2a-M223', 'R1a-Z284'];
      const cladeIds = validateCladeIds(rawClades.length > 0 ? rawClades : defaults, granularity);
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;

      const res = g25.computeMultiHaplogroupKriging(cladeIds, epoch, granularity, region, {
        ...(ext ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
      });
      const cladeSet = new Set(res.cladeIds);
      const stats = summarizeGridField(res.values, res.landMask);
      const topPoints = res.points
        .map(p => {
          let combinedShare = 0;
          for (const s of p.slices) {
            if (cladeSet.has(s.key)) combinedShare += s.share;
          }
          return {
            id: p.id,
            display: p.display,
            country: p.country,
            lat: p.lat,
            lon: p.lon,
            groupLabel: p.groupLabel,
            dateRange: p.dateRange ?? null,
            combinedShare: Number(Math.min(1, combinedShare).toFixed(4)),
            combinedPct: Number((Math.min(1, combinedShare) * 100).toFixed(1)),
            dominantClade: p.dominantClade,
            dominantShare: Number(p.dominantShare.toFixed(4)),
          };
        })
        .sort((a, b) => b.combinedShare - a.combinedShare)
        .slice(0, 15);

      return {
        cladeId: res.cladeId,
        cladeIds: res.cladeIds,
        epoch: res.epoch,
        granularity: res.granularity,
        region: res.region,
        includePeriphery,
        extended,
        bounds: res.bounds,
        cols: res.cols,
        rows: res.rows,
        landCells: stats.landCells,
        minFreq: Number(res.minFreq.toFixed(4)),
        maxFreq: Number(res.maxFreq.toFixed(4)),
        meanLandFreq: stats.meanLandValue,
        contourCount: res.contours.length,
        contourStep: res.contourStep,
        totalPoints: res.points.length,
        topPoints,
        caveat: g25.YDNA_INTERPRETIVE_CAVEAT,
        elapsedMs: res.elapsedMs,
      };
    }

    case 'g25_territories': {
      const computePeopleGroupTerritories = requireEngineExport('computePeopleGroupTerritories');
      const scope = validateOptionalScope(args.scope);
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const epoch = validateEnum(args.epoch ?? 'iron_age', VALID_EPOCHS, 'epoch');
      const era = validateEnum(args.era ?? 'indigenous', VALID_MODERN_ERAS, 'era');
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
      const baseModern = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
      const effectivePopulations =
        epoch === 'modern' && era !== 'indigenous'
          ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS)
          : baseModern;
      const grid = computePeopleGroupTerritories(epoch, granularity, region, {
        gridSize: { cols: 84, rows: 54 },
        includePeriphery,
        ...(scope ? { worldScope: scope } : {}),
        ...(ext ? { cohorts: ext.ALL_ANCIENT_COHORTS } : {}),
        ...(ext || (epoch === 'modern' && era !== 'indigenous') ? { populations: effectivePopulations } : {}),
      });
      return {
        extended,
        includePeriphery,
        ...(scope ? { scope } : {}),
        epoch: grid.epoch,
        era,
        granularity: grid.granularity,
        region: grid.region,
        groupCount: grid.groups.length,
        boundarySegments: grid.boundaries.length,
        methodologyNote: grid.methodologyNote,
        elapsedMs: grid.elapsedMs,
        groups: grid.groups.map(g => ({
          key: g.key,
          color: g.color,
          siteCount: g.siteCount,
          totalN: g.totalN,
          centroidLon: Number(g.centroidLon.toFixed(2)),
          centroidLat: Number(g.centroidLat.toFixed(2)),
        })),
      };
    }

    case 'g25_migration_flow': {
      const computeMigrationFlow = requireEngineExport('computeMigrationFlow');
      const scope = validateOptionalScope(args.scope);
      const fromEpoch = validateEnum(args.fromEpoch, VALID_EPOCHS, 'fromEpoch');
      const toEpoch = validateEnum(args.toEpoch, VALID_EPOCHS, 'toEpoch');
      const kind = validateEnum(args.kind, new Set(['ancestry', 'ydna']), 'kind');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const effectiveScope = scope ?? (VALID_SCOPES.has(region) ? region : undefined);
      const maxVectors = validateIntRange(args.maxVectors, 12, 3, 24, 'maxVectors');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');

      let target;
      if (kind === 'ancestry') {
        if (typeof args.group !== 'string' || !args.group.trim()) {
          throw new Error('"group" is required when kind is "ancestry".');
        }
        const groupName = args.group.trim();
        const sourceBasis = validateEnum(args.sourceBasis ?? fromEpoch, VALID_EPOCHS, 'sourceBasis');
        let granularity;
        if (args.granularity !== undefined) {
          granularity = validateEnum(args.granularity, VALID_GRANULARITIES, 'granularity');
        } else {
          const parentSet = new Set(g25.listEpochGroups(sourceBasis, 'parent', g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
          const subSet = new Set(g25.listEpochGroups(sourceBasis, 'subgroup', g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
          if (parentSet.has(groupName)) granularity = 'parent';
          else if (subSet.has(groupName)) granularity = 'subgroup';
          else {
            throw new Error(`Unknown ancestry group "${groupName}" in basis epoch "${sourceBasis}".`);
          }
        }
        const validGroups = new Set(g25.listEpochGroups(sourceBasis, granularity, g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS, effectiveScope, includePeriphery).map(g => g.group));
        if (!validGroups.has(groupName)) {
          throw new Error(
            `Group "${groupName}" is not present in basis epoch "${sourceBasis}" at granularity "${granularity}".`,
          );
        }
        const adcPenalty = validateAdc(args.adc);
        target = { kind: 'ancestry', sourceBasis, group: groupName, granularity, adcPenalty };
      } else {
        const cladeIds = validateStringArray(args.cladeIds, 'cladeIds');
        if (cladeIds.length === 0) {
          throw new Error('"cladeIds" must contain at least one clade ID when kind is "ydna".');
        }
        const granularity = inferHaploGranularity(cladeIds, args.granularity);
        const normalizedClades = validateCladeIds(cladeIds, granularity);
        target = { kind: 'ydna', cladeIds: normalizedClades, granularity };
      }

      const res = computeMigrationFlow(fromEpoch, toEpoch, target, region, {
        maxVectors,
        includePeriphery,
        ...(effectiveScope ? { worldScope: effectiveScope } : {}),
      });
      return {
        fromEpoch: res.fromEpoch,
        toEpoch: res.toEpoch,
        targetKind: target.kind,
        targetLabel: res.targetLabel,
        targetColor: res.targetColor,
        region: res.region,
        bounds: res.bounds,
        cols: res.cols,
        rows: res.rows,
        minDelta: Number(res.minDelta.toFixed(4)),
        maxDelta: Number(res.maxDelta.toFixed(4)),
        maxAbsDelta: Number(res.maxAbsDelta.toFixed(4)),
        sourceCores: res.sourceCores.map(c => ({
          label: c.label,
          lon: c.lon,
          lat: c.lat,
          share: Number(c.share.toFixed(4)),
        })),
        vectorCount: res.vectors.length,
        vectors: res.vectors.map(v => ({
          id: v.id,
          fromLabel: v.fromLabel,
          fromLon: v.fromLon,
          fromLat: v.fromLat,
          fromShare: Number(v.fromShare.toFixed(4)),
          toLabel: v.toLabel,
          toLon: v.toLon,
          toLat: v.toLat,
          toShare: Number(v.toShare.toFixed(4)),
          deltaShare: Number(v.deltaShare.toFixed(4)),
          magnitude: Number(v.magnitude.toFixed(4)),
        })),
        elapsedMs: res.elapsedMs,
      };
    }

    case 'g25_trait_map': {
      const getTraitMapDescriptor = requireEngineExport('getTraitMapDescriptor');
      const computeTraitMapSurface = requireEngineExport('computeTraitMapSurface');
      const computeTraitGroupBreakdown = requireEngineExport('computeTraitGroupBreakdown');
      const catalog = requireEngineExport('TRAIT_MAP_CATALOG');

      const rawTraitId = validateOptionalString(args.traitId, 'traitId');
      const traitId = rawTraitId === undefined ? catalog[0].id : rawTraitId.trim();
      const descriptor = traitId ? getTraitMapDescriptor(traitId) : undefined;
      if (!descriptor) {
        throw new Error(
          `Invalid "traitId": "${rawTraitId ?? ''}". Expected one of ${catalog.map(t => t.id).join(', ')}.`,
        );
      }

      const scope = validateOptionalScope(args.scope);
      const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const effectiveScope = scope ?? (VALID_SCOPES.has(region) ? region : 'global');
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const includePrehistoric = validateOptionalBoolean(args.includePrehistoric, 'includePrehistoric');
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const limit = validateIntRange(args.limit, 15, 1, 200, 'limit');
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;

      const opts = {
        worldScope: effectiveScope,
        includePeriphery,
        includePrehistoric,
        granularity,
        ...(ext ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
      };

      const surface = computeTraitMapSurface(descriptor.id, epoch, region, opts);
      const breakdown = computeTraitGroupBreakdown(descriptor.id, epoch, effectiveScope, opts);
      const stats = summarizeGridField(surface.values, surface.landMask);

      return {
        traitId: surface.traitId,
        rsid: surface.rsid,
        gene: surface.gene,
        derivedAllele: surface.derivedAllele,
        title: surface.title,
        epoch: surface.epoch,
        prevEpoch: breakdown.prevEpoch,
        region: surface.region,
        worldScope: effectiveScope,
        granularity,
        includePeriphery,
        extended,
        bounds: surface.bounds,
        cols: surface.cols,
        rows: surface.rows,
        landCells: stats.landCells,
        minFreq: surface.minFreq,
        maxFreq: surface.maxFreq,
        meanLandFreq: stats.meanLandValue,
        contourCount: surface.contours.length,
        contourStep: surface.contourStep,
        envelopeAnchorCount: surface.envelopeAnchorCount,
        totalPoints: surface.points.length,
        topPoints: surface.points.slice(0, limit).map(p => ({
          id: p.id,
          display: p.display,
          country: p.country,
          lat: p.lat,
          lon: p.lon,
          groupLabel: p.groupLabel,
          frequency: p.frequency,
          pct: Number((p.frequency * 100).toFixed(1)),
          isColocatedWinner: p.isColocatedWinner,
          colocatedClusterSize: p.colocatedClusterSize,
          dateRange: p.dateRange ?? null,
          citationId: p.citationId ?? null,
        })),
        groups: breakdown.groups,
        citationIds: surface.citationIds,
        methodologyNote: surface.methodologyNote,
        elapsedMs: surface.elapsedMs,
      };
    }

    case 'g25_gedmatch_convert': {
      const parseGedmatchAdmixture = requireEngineExport('parseGedmatchAdmixture');
      const convertGedmatchToSimulatedG25 = requireEngineExport('convertGedmatchToSimulatedG25');
      if (typeof args.text !== 'string' || !args.text.trim()) {
        throw new Error('Required "text" must contain Eurogenes K13, K15, or K36 output.');
      }
      if (Buffer.byteLength(args.text, 'utf8') > MAX_INLINE_TEXT_BYTES) {
        throw new Error('Inline text exceeds 2 MB cap.');
      }
      const kitNumber = validateOptionalString(args.kitNumber, 'kitNumber');
      const parsed = parseGedmatchAdmixture(args.text, kitNumber);
      if (!parsed.ok) {
        throw new Error(`${parsed.reason}: ${parsed.detail}`);
      }
      const sim = convertGedmatchToSimulatedG25(parsed);
      return {
        ok: true,
        calculator: sim.calculator,
        kitNumber: sim.kitNumber,
        label: sim.label,
        isSimulatedG25: sim.isSimulatedG25,
        rawSum: parsed.rawSum,
        topComponents: sim.topComponents,
        g25Line: sim.g25Line,
        coords: sim.coords,
        disclaimer: sim.disclaimer,
      };
    }

    case 'g25_estimate_ancestry': {
      const estimateG25FromAncestryText = requireEngineExport('estimateG25FromAncestryText');
      if (typeof args.text !== 'string' || !args.text.trim()) {
        throw new Error('Required "text" must be a non-empty ancestry description.');
      }
      if (Buffer.byteLength(args.text, 'utf8') > MAX_INLINE_TEXT_BYTES) {
        throw new Error('Inline text exceeds 2 MB cap.');
      }
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const ext = extended ? await loadExtendedCorpus() : null;
      const populations = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
      const rawLabel = validateOptionalString(args.label, 'label');
      const label = rawLabel && rawLabel.trim() ? rawLabel.trim() : undefined;
      const res = estimateG25FromAncestryText(args.text, populations, label);
      if (!res.ok) {
        throw new Error(res.warnings.join(' ') || 'Could not estimate G25 coordinates from ancestry text.');
      }
      return {
        ok: true,
        extended,
        label: res.label,
        rawWeightSum: res.rawWeightSum,
        matchedWeightSum: res.matchedWeightSum,
        normalized: res.normalized,
        g25Line: res.formattedG25Line,
        coords: res.coords,
        matches: res.matches.map(m => ({
          query: m.rawQuery,
          rawWeight: m.rawWeight,
          normalizedPct: Number((m.normalizedWeight * 100).toFixed(2)),
          matched: m.matched,
          matchTier: m.matchTier,
          populationId: m.population?.id ?? null,
          display: m.population?.display ?? null,
          resolutionNote: m.resolutionNote,
          error: m.error,
        })),
        warnings: res.warnings,
      };
    }

    case 'g25_analyze_raw_genome': {
      const analyzeFullGenomeText = requireEngineExport('analyzeFullGenomeText');
      const generateSyntheticDemoGenome = requireEngineExport('generateSyntheticDemoGenome');

      const filePath = validateOptionalString(args.filePath, 'filePath');
      const demoProfile = validateOptionalString(args.demoProfile, 'demoProfile');
      const hasFile = typeof filePath === 'string' && filePath.trim().length > 0;
      const hasDemo = typeof demoProfile === 'string' && demoProfile.trim().length > 0;
      if ((hasFile && hasDemo) || (!hasFile && !hasDemo)) {
        throw new Error('Provide exactly one of "filePath" or "demoProfile".');
      }

      let rawText;
      let source;
      if (hasDemo) {
        const profile = validateEnum(demoProfile, VALID_DEMO_PROFILES, 'demoProfile');
        const demoOut = generateSyntheticDemoGenome(profile);
        rawText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
        source = { kind: 'demo', profile };
      } else {
        const loaded = readLocalGenomeFile(filePath);
        rawText = loaded.text;
        source = { kind: 'file', fileName: loaded.fileName, sizeBytes: loaded.sizeBytes };
      }

      const analysis = analyzeFullGenomeText(rawText);
      return { source, ...analysis };
    }

    case 'g25_identifiability': {
      const computeSourceIdentifiability = requireEngineExport('computeSourceIdentifiability');
      const buildQpAdmRScript = requireEngineExport('buildQpAdmRScript');

      const extended = validateOptionalBoolean(args.extended, 'extended');
      const scope = validateOptionalScope(args.scope);
      const ext = extended ? await loadExtendedCorpus(scope) : null;
      const target = resolveTarget(args.target, ext);
      const preset = validatePreset(args.preset, scope);
      const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
      const adc = validateAdc(args.adc);
      const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const explicitAdded = validateStringArray(args.addedGroups, 'addedGroups');
      const peripheryAdded = includePeriphery
        ? resolvePeripheryAddedGroups(preset, granularity, scope, excludedGroups)
        : [];
      const addedGroups = [...new Set([...explicitAdded, ...peripheryAdded])];
      const maxGhostSuggestions = validateIntRange(args.maxGhostSuggestions, 5, 0, 20, 'maxGhostSuggestions');
      const rightOutgroups = validateStringArray(args.rightOutgroups, 'rightOutgroups');

      const bundle = g25.buildCustomPresetSources(preset, granularity, {
        excludedGroups,
        addedGroups,
      });
      if (bundle.sources.length === 0) {
        throw new Error('No source cohorts remain after applying excludedGroups/addedGroups.');
      }

      const candidatePool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
      const res = computeSourceIdentifiability(bundle.sources, target.coords, {
        adcPenalty: adc,
        candidatePool,
        maxGhostSuggestions,
        targetLabel: target.label,
      });

      const activeLeft = res.baseFit.shares
        .filter(s => s.share >= 0.01)
        .sort((a, b) => b.share - a.share)
        .map(s => s.group);
      const leftPopulations =
        activeLeft.length > 0 ? activeLeft : res.baseFit.shares.slice(0, 6).map(s => s.group);
      const qpAdmRScript = buildQpAdmRScript(
        target.label,
        leftPopulations,
        rightOutgroups.length > 0 ? rightOutgroups : undefined,
      );

      return {
        target: {
          label: target.label,
          sourceKind: target.sourceKind,
          id: target.id,
          looksUnscaled: target.looksUnscaled,
        },
        preset,
        granularity,
        adc,
        includePeriphery,
        extended,
        conditionNumber: Number(res.conditionNumber.toFixed(4)),
        effectiveRank: res.effectiveRank,
        sourceCount: res.sourceCount,
        riskTier: res.riskTier,
        eigenvalues: res.eigenvalues.map(v => Number(v.toFixed(8))),
        collinearPairs: res.collinearPairs,
        adcSparkline: res.adcSparkline.map(pt => ({
          adcPenalty: pt.adcPenalty,
          distance: Number(pt.distance.toFixed(6)),
          topGroup: pt.topGroup,
          topGroupShare: Number(pt.topGroupShare.toFixed(6)),
          activeGroupCount: pt.activeGroupCount,
          maxShareShiftFromBase: Number(pt.maxShareShiftFromBase.toFixed(6)),
        })),
        topGroupStable: res.topGroupStable,
        maxShareShiftAcrossAdc: Number(res.maxShareShiftAcrossAdc.toFixed(6)),
        residualDistance: Number(res.residualDistance.toFixed(6)),
        convexHullContained: res.convexHullContained,
        ensembleSpread: (res.baseFit.ensembleSpread ?? []).map(sp => ({
          group: sp.group,
          mean: Number(sp.mean.toFixed(6)),
          min: Number(sp.min.toFixed(6)),
          max: Number(sp.max.toFixed(6)),
          std: Number(sp.std.toFixed(6)),
        })),
        missingGhostCandidates: res.missingGhostCandidates.map(g => ({
          id: g.id,
          display: g.display,
          parentGroup: g.parentGroup,
          subgroup: g.subgroup,
          region: g.region,
          dateRange: g.dateRange,
          optimalAlpha: Number(g.optimalAlpha.toFixed(6)),
          frankWolfeGradient: Number(g.frankWolfeGradient.toFixed(8)),
          projectedDistance: Number(g.projectedDistance.toFixed(6)),
          deltaDist: Number(g.deltaDist.toFixed(6)),
          relativeReductionPct: g.relativeReductionPct,
        })),
        qpAdmRScript,
        diagnosticNote: res.diagnosticNote,
      };
    }

    case 'g25_chronology': {
      const computeRadiocarbonWindow = requireEngineExport('computeRadiocarbonWindow');
      const computeClosestAncientTimeline = requireEngineExport('computeClosestAncientTimeline');

      const centerYearCe = validateIntRange(args.centerYearCe, -500, -4500, 1600, 'centerYearCe');
      const halfWindowYears = validateIntRange(args.halfWindowYears, 250, 0, 4000, 'halfWindowYears');
      const scope = validateOptionalScope(args.scope) ?? 'global';
      const rawRegion = validateOptionalString(args.region, 'region');
      const region = rawRegion !== undefined ? validateEnum(rawRegion, VALID_REGIONS, 'region') : undefined;
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const limit = validateIntRange(args.limit, 50, 1, 500, 'limit');
      const topK = validateIntRange(args.topK, 3, 1, 20, 'topK');
      const rawTarget = validateOptionalString(args.target, 'target');
      const ext = extended ? await loadExtendedCorpus(scope, includePeriphery) : null;

      const win = computeRadiocarbonWindow(centerYearCe, halfWindowYears, scope, {
        includePeriphery,
        ...(region ? { region } : {}),
        ...(ext ? { extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
      });

      let timeline = null;
      let resolvedTarget = null;
      if (rawTarget !== undefined && rawTarget.trim().length > 0) {
        resolvedTarget = resolveTarget(rawTarget, ext);
        timeline = computeClosestAncientTimeline(resolvedTarget.coords, {
          topK,
          worldScope: scope,
          includePeriphery,
          ...(ext ? { extraAncient: ext.EXTENDED_ANCIENT_COHORTS } : {}),
        });
      }

      return {
        worldScope: scope,
        ...(region ? { region } : {}),
        includePeriphery,
        extended,
        radiocarbonWindow: {
          centerYearCe: win.centerYearCe,
          halfWindowYears: win.halfWindowYears,
          windowStartCe: win.windowStartCe,
          windowEndCe: win.windowEndCe,
          calibrationCurve: win.calibrationCurve,
          totalSitesInWindow: win.sites.length,
          returnedSites: Math.min(limit, win.sites.length),
          sites: win.sites.slice(0, limit),
          densityHistogram: win.densityHistogram,
          taphonomicNotes: win.taphonomicNotes,
          totalScopedSites: win.totalScopedSites,
          totalScopedIndividuals: win.totalScopedIndividuals,
          elapsedMs: win.elapsedMs,
        },
        closestAncientTimeline: timeline
          ? {
              target: {
                label: resolvedTarget.label,
                sourceKind: resolvedTarget.sourceKind,
                id: resolvedTarget.id,
              },
              topK: timeline.topK,
              worldScope: timeline.worldScope,
              totalEvaluatedSites: timeline.totalEvaluatedSites,
              overallClosest: timeline.overallClosest
                ? {
                    ...timeline.overallClosest,
                    distance: Number(timeline.overallClosest.distance.toFixed(6)),
                  }
                : null,
              bins: timeline.bins.map(b => ({
                ...b,
                matches: b.matches.map(m => ({ ...m, distance: Number(m.distance.toFixed(6)) })),
              })),
              scientificDisclosure: timeline.scientificDisclosure,
              elapsedMs: timeline.elapsedMs,
            }
          : null,
      };
    }

    case 'g25_duo_phase': {
      const analyzeDuoGenomes = requireEngineExport('analyzeDuoGenomes');
      const callMtDnaMacroFromGenome = requireEngineExport('callMtDnaMacroFromGenome');
      const analyzeFullGenomeText = requireEngineExport('analyzeFullGenomeText');
      const estimateAdmixtureClock = requireEngineExport('estimateAdmixtureClock');
      const computeSexBiasedAdmixtureIndex = requireEngineExport('computeSexBiasedAdmixtureIndex');
      const generateSyntheticDemoGenome = requireEngineExport('generateSyntheticDemoGenome');

      const primaryFilePath = validateOptionalString(args.primaryFilePath, 'primaryFilePath');
      const primaryDemoProfile = validateOptionalString(args.primaryDemoProfile, 'primaryDemoProfile');
      const hasPrimaryFile = typeof primaryFilePath === 'string' && primaryFilePath.trim().length > 0;
      const hasPrimaryDemo = typeof primaryDemoProfile === 'string' && primaryDemoProfile.trim().length > 0;
      if ((hasPrimaryFile && hasPrimaryDemo) || (!hasPrimaryFile && !hasPrimaryDemo)) {
        throw new Error('Provide exactly one of "primaryFilePath" or "primaryDemoProfile".');
      }

      const relativeFilePath = validateOptionalString(args.relativeFilePath, 'relativeFilePath');
      const relativeDemoProfile = validateOptionalString(args.relativeDemoProfile, 'relativeDemoProfile');
      const hasRelFile = typeof relativeFilePath === 'string' && relativeFilePath.trim().length > 0;
      const hasRelDemo = typeof relativeDemoProfile === 'string' && relativeDemoProfile.trim().length > 0;
      if ((hasRelFile && hasRelDemo) || (!hasRelFile && !hasRelDemo)) {
        throw new Error('Provide exactly one of "relativeFilePath" or "relativeDemoProfile".');
      }

      let primaryText;
      let primarySource;
      if (hasPrimaryDemo) {
        const profile = validateEnum(primaryDemoProfile, VALID_DEMO_PROFILES, 'primaryDemoProfile');
        const demoOut = generateSyntheticDemoGenome(profile);
        primaryText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
        primarySource = { kind: 'demo', profile };
      } else {
        const loaded = readLocalGenomeFile(primaryFilePath, 'primary genome');
        primaryText = loaded.text;
        primarySource = { kind: 'file', fileName: loaded.fileName, sizeBytes: loaded.sizeBytes };
      }

      let relativeText;
      let relativeSource;
      if (hasRelDemo) {
        const profile = validateEnum(relativeDemoProfile, VALID_DEMO_PROFILES, 'relativeDemoProfile');
        const demoOut = generateSyntheticDemoGenome(profile);
        relativeText = typeof demoOut === 'string' ? demoOut : demoOut?.text ?? '';
        relativeSource = { kind: 'demo', profile };
      } else {
        const loaded = readLocalGenomeFile(relativeFilePath, 'relative genome');
        relativeText = loaded.text;
        relativeSource = { kind: 'file', fileName: loaded.fileName, sizeBytes: loaded.sizeBytes };
      }

      const rawPLabel = validateOptionalString(args.primaryLabel, 'primaryLabel');
      const rawRLabel = validateOptionalString(args.relativeLabel, 'relativeLabel');
      const primaryLabel = rawPLabel && rawPLabel.trim() ? rawPLabel.trim() : 'Primary';
      const relativeLabel = rawRLabel && rawRLabel.trim() ? rawRLabel.trim() : 'Relative';

      const duo = analyzeDuoGenomes(primaryText, relativeText, { primaryLabel, relativeLabel });
      const primaryMtDna = callMtDnaMacroFromGenome(primaryText);
      const relativeMtDna = callMtDnaMacroFromGenome(relativeText);
      const primaryFull = analyzeFullGenomeText(primaryText);
      const primaryAdmixtureClock = estimateAdmixtureClock(primaryFull.painting.chromosomes);
      const primarySexBiasedAdmixture = computeSexBiasedAdmixtureIndex(
        primaryFull.painting.genomeWideShares,
        primaryFull.ydna.deepestCladeId,
        primaryMtDna.macroClade,
      );

      return {
        sources: { primary: primarySource, relative: relativeSource },
        ...duo,
        primaryMtDna,
        relativeMtDna,
        primaryAdmixtureClock,
        primarySexBiasedAdmixture,
      };
    }

    case 'g25_migration_atlas': {
      const computeMultiEpochMigrationAtlas = requireEngineExport('computeMultiEpochMigrationAtlas');
      const computeHybridTerritoryMap = requireEngineExport('computeHybridTerritoryMap');
      const computeRgbBlendMap = requireEngineExport('computeRgbBlendMap');
      const computePredominantYdnaMap = requireEngineExport('computePredominantYdnaMap');

      const mode = validateEnum(args.mode ?? 'migration_atlas', VALID_ATLAS_MODES, 'mode');
      const scope = validateOptionalScope(args.scope);
      const era = validateEnum(args.era ?? 'indigenous', VALID_MODERN_ERAS, 'era');
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const includePrehistoric = validateOptionalBoolean(args.includePrehistoric, 'includePrehistoric');
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
      const eraPopulations =
        era !== 'indigenous' ? resolveModernPoolForEra(era, g25.MODERN_POPULATIONS) : undefined;
      const extraCorpus = ext
        ? {
            ...(eraPopulations ? { populations: eraPopulations } : { extraModern: ext.EXTENDED_MODERN_POPULATIONS }),
            extraAncient: ext.EXTENDED_ANCIENT_COHORTS,
          }
        : eraPopulations
          ? { populations: eraPopulations }
          : {};
      const ancientPool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
      const modernPool = eraPopulations ?? (ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS);
      const gridSize = { cols: 72, rows: 46 };

      if (mode === 'migration_atlas') {
        const kind = validateEnum(args.kind ?? 'autosomal', VALID_ATLAS_KINDS, 'kind');
        if (kind === 'mtdna') {
          await ensureMtDnaBaselinesLoaded();
        }
        const stepMode = validateEnum(args.stepMode ?? 'full_chain', VALID_ATLAS_STEP_MODES, 'stepMode');
        const rawFrom = validateOptionalString(args.fromEpoch, 'fromEpoch');
        const rawTo = validateOptionalString(args.toEpoch, 'toEpoch');
        const rawBasis = validateOptionalString(args.sourceBasis, 'sourceBasis');
        const fromEpoch = rawFrom !== undefined ? validateEnum(rawFrom, VALID_EPOCHS, 'fromEpoch') : undefined;
        const toEpoch = rawTo !== undefined ? validateEnum(rawTo, VALID_EPOCHS, 'toEpoch') : undefined;
        if (stepMode === 'single_step') {
          const effectiveFrom = fromEpoch ?? 'iron_age';
          const effectiveTo = toEpoch ?? 'modern';
          const fIdx = g25.CHRONOLOGICAL_EPOCHS.indexOf(effectiveFrom);
          const tIdx = g25.CHRONOLOGICAL_EPOCHS.indexOf(effectiveTo);
          if (effectiveFrom === effectiveTo || fIdx < 0 || tIdx < 0 || fIdx >= tIdx) {
            throw new Error(
              `Invalid fromEpoch "${effectiveFrom}" and toEpoch "${effectiveTo}" for stepMode "single_step": fromEpoch must strictly precede toEpoch in chronological order (${g25.CHRONOLOGICAL_EPOCHS.join(' -> ')}).`,
            );
          }
        }
        const sourceBasis = rawBasis !== undefined ? validateEnum(rawBasis, VALID_EPOCHS, 'sourceBasis') : undefined;
        const maxArrows = validateIntRange(args.maxArrows, 28, 4, 60, 'maxArrows');
        const adc = validateAdc(args.adc);
        const rawKeys = validateStringArray(args.keys, 'keys');

        let granularity;
        let selectedKeys = rawKeys;
        if (kind === 'ydna') {
          granularity =
            args.granularity !== undefined && args.granularity !== null
              ? validateEnum(args.granularity, VALID_HAPLO_GRANULARITIES, 'granularity')
              : rawKeys.length > 0
                ? inferHaploGranularity(rawKeys, undefined)
                : 'subclade';
          if (rawKeys.length > 0) {
            selectedKeys = validateCladeIds(rawKeys, granularity);
          }
        } else if (kind === 'mtdna') {
          granularity =
            args.granularity !== undefined && args.granularity !== null
              ? validateEnum(args.granularity, VALID_HAPLO_GRANULARITIES, 'granularity')
              : rawKeys.length > 0
                ? inferMtDnaGranularity(rawKeys, undefined)
                : 'macro';
          if (rawKeys.length > 0) {
            selectedKeys = validateMtDnaCladeIds(rawKeys, granularity);
          }
        } else {
          granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
          if (rawKeys.length > 0) {
            const epochsToCheck = sourceBasis ? [sourceBasis] : g25.CHRONOLOGICAL_EPOCHS;
            selectedKeys = validateAutosomalKeys(rawKeys, granularity, epochsToCheck, ancientPool, modernPool);
          }
        }

        const res = computeMultiEpochMigrationAtlas(kind, selectedKeys, region, {
          stepMode,
          ...(fromEpoch ? { fromEpoch } : {}),
          ...(toEpoch ? { toEpoch } : {}),
          granularity,
          ...(sourceBasis ? { sourceBasis } : {}),
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          adcPenalty: adc,
          maxArrows,
          gridSize,
          ...extraCorpus,
        });
        const bgStats = summarizeGridField(res.backgroundSurface.values, res.backgroundSurface.landMask);

        return {
          mode,
          kind: res.kind,
          stepMode: res.stepMode,
          granularity: res.granularity,
          region: res.region,
          worldScope: res.worldScope,
          extended,
          includePeriphery,
          bounds: res.bounds,
          epochs: res.epochs,
          selectedKeys: res.selectedKeys,
          keyColors: res.keyColors,
          homelandCount: res.homelands.length,
          homelands: res.homelands.map(h => ({
            ...h,
            meanFreq: Number(h.meanFreq.toFixed(4)),
            peakFreq: Number(h.peakFreq.toFixed(4)),
          })),
          arrowCount: res.arrows.length,
          arrows: res.arrows.map(a => ({
            ...a,
            deltaGain: Number(a.deltaGain.toFixed(4)),
            destShare: Number(a.destShare.toFixed(4)),
            sourceShare: Number(a.sourceShare.toFixed(4)),
          })),
          backgroundSummary: {
            cols: res.backgroundSurface.cols,
            rows: res.backgroundSurface.rows,
            landCells: bgStats.landCells,
            minValue: Number(res.backgroundSurface.minValue.toFixed(4)),
            maxValue: Number(res.backgroundSurface.maxValue.toFixed(4)),
            meanLandValue: bgStats.meanLandValue,
          },
          caveatNote: res.caveatNote,
          elapsedMs: res.elapsedMs,
        };
      }

      if (mode === 'hybrid_territory') {
        const epoch = validateEnum(args.epoch ?? 'iron_age', VALID_EPOCHS, 'epoch');
        const sourceBasis = validateEnum(args.sourceBasis ?? epoch, VALID_EPOCHS, 'sourceBasis');
        const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
        const adc = validateAdc(args.adc);
        const excludedGroups = validateStringArray(args.excludedGroups, 'excludedGroups');
        const addedGroups = validateStringArray(args.addedGroups, 'addedGroups');

        const res = computeHybridTerritoryMap(epoch, sourceBasis, region, {
          granularity,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          excludedGroups,
          addedGroups,
          adcPenalty: adc,
          gridSize,
          ...extraCorpus,
        });

        let hybridCells = 0;
        let solidCells = 0;
        for (let i = 0; i < res.landMask.length; i++) {
          if (!res.landMask[i] || res.primaryIdx[i] < 0) continue;
          if (res.isHybridGrid[i]) hybridCells++;
          else solidCells++;
        }

        return {
          mode,
          epoch: res.epoch,
          sourceBasis: res.sourceBasis,
          granularity: res.granularity,
          region: res.region,
          worldScope: res.worldScope,
          extended,
          bounds: res.bounds,
          cols: res.cols,
          rows: res.rows,
          solidCellCount: solidCells,
          hybridCellCount: hybridCells,
          groupKeys: res.groupKeys,
          groups: res.groups.map(g => ({ ...g, meanShare: Number(g.meanShare.toFixed(4)) })),
          hybridZones: res.hybridZones.map(z => ({
            ...z,
            meanPrimaryShare: Number(z.meanPrimaryShare.toFixed(4)),
            meanSecondaryShare: Number(z.meanSecondaryShare.toFixed(4)),
          })),
          labels: res.labels.map(l => ({
            ...l,
            lat: Number(l.lat.toFixed(3)),
            lon: Number(l.lon.toFixed(3)),
            meanShare: Number(l.meanShare.toFixed(4)),
          })),
          pointCount: res.points.length,
          hybridThresholds: res.hybridThresholds,
          methodologyNote: res.methodologyNote,
          elapsedMs: res.elapsedMs,
        };
      }

      if (mode === 'rgb_blend') {
        const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
        const sourceBasis = validateEnum(args.sourceBasis ?? 'iron_age', VALID_EPOCHS, 'sourceBasis');
        const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
        const adc = validateAdc(args.adc);
        const rawGroupKeys = validateStringArray(args.keys, 'keys');
        const groupKeys =
          rawGroupKeys.length > 0
            ? validateAutosomalKeys(rawGroupKeys, granularity, [sourceBasis], ancientPool, modernPool)
            : [];

        const res = computeRgbBlendMap(epoch, sourceBasis, region, groupKeys, {
          granularity,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          adcPenalty: adc,
          gridSize,
          ...extraCorpus,
        });
        const totalStats = summarizeGridField(res.totalWeightGrid, res.landMask);
        const channels = res.groupKeys.map((key, idx) => {
          const chStats = summarizeGridField(res.channelGrids[idx], res.landMask);
          let maxVal = 0;
          for (let i = 0; i < res.channelGrids[idx].length; i++) {
            if (res.landMask[i] && res.channelGrids[idx][i] > maxVal) maxVal = res.channelGrids[idx][i];
          }
          return {
            key,
            defaultColor: res.defaultColors[idx],
            meanLandShare: chStats.meanLandValue,
            maxLandShare: Number(maxVal.toFixed(4)),
          };
        });

        return {
          mode,
          epoch: res.epoch,
          sourceBasis: res.sourceBasis,
          granularity: res.granularity,
          region: res.region,
          worldScope: res.worldScope,
          extended,
          bounds: res.bounds,
          cols: res.cols,
          rows: res.rows,
          landCells: totalStats.landCells,
          meanTotalWeight: totalStats.meanLandValue,
          groupKeys: res.groupKeys,
          defaultColors: res.defaultColors,
          channels,
          pointCount: res.points.length,
          methodologyNote: res.methodologyNote,
          elapsedMs: res.elapsedMs,
        };
      }

      // mode === 'predominant_ydna' or 'predominant_mtdna'
      const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
      const granularity = validateEnum(args.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, 'granularity');
      const rawExcludedClades = validateStringArray(args.excludedGroups, 'excludedGroups');
      let res;
      if (mode === 'predominant_mtdna') {
        await ensureMtDnaBaselinesLoaded();
        const computePredominantMtdnaMap = requireEngineExport('computePredominantMtdnaMap');
        const excludedMtClades =
          rawExcludedClades.length > 0 ? validateMtDnaCladeIds(rawExcludedClades, granularity) : [];
        res = computePredominantMtdnaMap(epoch, region, {
          granularity,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          excludedClades: excludedMtClades,
          gridSize,
          ...extraCorpus,
        });
      } else {
        const excludedClades =
          rawExcludedClades.length > 0 ? validateCladeIds(rawExcludedClades, granularity, true) : [];
        res = computePredominantYdnaMap(epoch, region, {
          granularity,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          excludedClades,
          gridSize,
          ...extraCorpus,
        });
      }

      let transitionCells = 0;
      let solidCells = 0;
      for (let i = 0; i < res.landMask.length; i++) {
        if (!res.landMask[i] || res.primaryIdx[i] < 0) continue;
        if (res.isTransitionGrid[i]) transitionCells++;
        else solidCells++;
      }

      return {
        mode,
        epoch: res.epoch,
        granularity: res.granularity,
        region: res.region,
        worldScope: res.worldScope,
        extended,
        bounds: res.bounds,
        cols: res.cols,
        rows: res.rows,
        solidCellCount: solidCells,
        transitionCellCount: transitionCells,
        cladeKeys: res.cladeKeys,
        clades: res.clades.map(c => ({ ...c, meanShare: Number(c.meanShare.toFixed(4)) })),
        transitionZones: res.transitionZones.map(z => ({
          ...z,
          meanPrimaryShare: Number(z.meanPrimaryShare.toFixed(4)),
          meanSecondaryShare: Number(z.meanSecondaryShare.toFixed(4)),
        })),
        labels: res.labels.map(l => ({
          ...l,
          lat: Number(l.lat.toFixed(3)),
          lon: Number(l.lon.toFixed(3)),
          meanShare: Number(l.meanShare.toFixed(4)),
        })),
        pointCount: res.points.length,
        caveatNote: res.caveatNote,
        methodologyNote: res.methodologyNote,
        elapsedMs: res.elapsedMs,
      };
    }

    case 'ohge_modern_demographics': {
      const era = validateEnum(args.era ?? 'modern_2026', VALID_ALT_MODERN_ERAS, 'era');
      const scope = validateOptionalScope(args.scope);
      const includeIndividualStrata = validateOptionalBoolean(
        args.includeIndividualStrata,
        'includeIndividualStrata',
      );
      const query = validateOptionalString(args.query, 'query')?.trim().toLowerCase() ?? '';
      const limit = validateIntRange(args.limit, 40, 1, 300, 'limit');

      const all = g25.buildAlternativeModernPopulations(era, g25.MODERN_POPULATIONS, {
        includeIndividualStrata,
      });
      const matchingEntries = all.filter(p =>
        includeIndividualStrata
          ? g25.isAlternativeModernComposite(p) || Boolean(p.isConstituentStratum)
          : g25.isAlternativeModernComposite(p),
      );
      let filtered = matchingEntries;
      if (scope && scope !== 'global') {
        filtered = filtered.filter(p => g25.inferModernWorldScope(p) === scope);
      }
      if (query) {
        filtered = filtered.filter(
          p =>
            p.display.toLowerCase().includes(query) ||
            p.country.toLowerCase().includes(query) ||
            p.id.toLowerCase().includes(query),
        );
      }

      return {
        era,
        scope: scope ?? 'global',
        includeIndividualStrata,
        disclaimer: era === 'modern_1900' ? g25.MODERN_1900_DISCLAIMER : g25.MODERN_2026_DISCLAIMER,
        counts: g25.ALTERNATIVE_MODERN_ERA_COUNTS,
        primarySourceCount: Object.keys(g25.PRIMARY_STATISTICAL_SOURCES).length,
        totalPopulationsInEra: all.length,
        totalCompositesMatching: filtered.length,
        returned: Math.min(filtered.length, limit),
        composites: filtered.slice(0, limit).map(p => ({
          id: p.id,
          display: p.display,
          country: p.country,
          macroGroup: p.macroGroup,
          subgroup: p.subgroup,
          lat: p.lat,
          lon: p.lon,
          regionTier: p.regionTier ?? null,
          isSimulated: p.isSimulated ?? true,
          isConstituentStratum: Boolean(p.isConstituentStratum),
          constituentCount: Array.isArray(p.constituents) ? p.constituents.length : 0,
          groupShares: g25.aggregateCompositeGroupShares(p, 'parent'),
        })),
      };
    }

    case 'ohge_mtdna': {
      await ensureMtDnaBaselinesLoaded();
      const mode = validateEnum(args.mode ?? 'haplogroups', VALID_MTDNA_MODES, 'mode');
      const scope = validateOptionalScope(args.scope);
      const defaultRegion = scope ? g25.getWorldScope(scope).defaultRegion : 'europe';
      const region = validateEnum(args.region ?? defaultRegion, VALID_REGIONS, 'region');
      const includePeriphery = validateOptionalBoolean(args.includePeriphery, 'includePeriphery');
      const includePrehistoric = validateOptionalBoolean(args.includePrehistoric, 'includePrehistoric');
      const extended = validateOptionalBoolean(args.extended, 'extended');
      const ext = extended ? await loadExtendedCorpusForRegion(region, scope, includePeriphery) : null;
      const extraCorpus = ext
        ? { extraModern: ext.EXTENDED_MODERN_POPULATIONS, extraAncient: ext.EXTENDED_ANCIENT_COHORTS }
        : {};

      if (mode === 'haplogroups' || mode === 'subclades') {
        const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
        const defaultGran = mode === 'subclades' ? 'subclade' : 'macro';
        const granularity = validateEnum(args.granularity ?? defaultGran, VALID_HAPLO_GRANULARITIES, 'granularity');
        const rawClades = validateStringArray(args.cladeIds, 'cladeIds');
        const defaults = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 3).map(k => k.id);
        const cladeIds = validateMtDnaCladeIds(rawClades.length > 0 ? rawClades : defaults, granularity);
        const res = g25.computeMultiMtDnaKriging(cladeIds, epoch, granularity, region, {
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          ...extraCorpus,
        });
        const stats = summarizeGridField(res.values, res.landMask);
        return {
          mode,
          cladeId: res.cladeId,
          cladeIds: res.cladeIds,
          epoch: res.epoch,
          granularity: res.granularity,
          region: res.region,
          landCells: stats.landCells,
          minFreq: Number(res.minFreq.toFixed(4)),
          maxFreq: Number(res.maxFreq.toFixed(4)),
          meanLandFreq: stats.meanLandValue,
          contourCount: res.contours.length,
          totalPoints: res.points.length,
          caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
          elapsedMs: res.elapsedMs,
        };
      }

      if (mode === 'diversity') {
        const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
        const granularity = validateEnum(args.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, 'granularity');
        const metric = validateEnum(args.metric ?? 'nei', VALID_MTDNA_DIVERSITY_METRICS, 'metric');
        const res = g25.computeMtDnaDiversityMap(epoch, region, {
          granularity,
          metric,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          ...extraCorpus,
        });
        const stats = summarizeGridField(res.values, res.landMask);
        return {
          mode,
          epoch: res.epoch,
          granularity,
          metric: res.metric,
          region: res.region,
          landCells: stats.landCells,
          minH: Number(res.minValue.toFixed(4)),
          maxH: Number(res.maxValue.toFixed(4)),
          meanLandH: Number(res.meanDiversityH.toFixed(4)),
          siteCount: res.points.length,
          caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
          elapsedMs: res.elapsedMs,
        };
      }

      if (mode === 'dominance') {
        const epoch = validateEnum(args.epoch ?? 'modern', VALID_EPOCHS, 'epoch');
        const granularity = validateEnum(args.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, 'granularity');
        const res = g25.computePredominantMtdnaMap(epoch, region, {
          granularity,
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          gridSize: { cols: 64, rows: 44 },
          ...extraCorpus,
        });
        return {
          mode,
          epoch: res.epoch,
          granularity: res.granularity,
          region: res.region,
          cladeKeys: res.cladeKeys,
          clades: res.clades.map(c => ({ ...c, meanShare: Number(c.meanShare.toFixed(4)) })),
          transitionZoneCount: res.transitionZones.length,
          pointCount: res.points.length,
          caveatNote: res.caveatNote,
          elapsedMs: res.elapsedMs,
        };
      }

      if (mode === 'era_shift') {
        const fromEpoch = validateEnum(args.fromEpoch ?? 'copper_bronze', VALID_EPOCHS, 'fromEpoch');
        const toEpoch = validateEnum(args.toEpoch ?? 'modern', VALID_EPOCHS, 'toEpoch');
        const granularity = validateEnum(args.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, 'granularity');
        const rawClades = validateStringArray(args.cladeIds, 'cladeIds');
        const defaults = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 2).map(k => k.id);
        const cladeIds = validateMtDnaCladeIds(rawClades.length > 0 ? rawClades : defaults, granularity);
        const res = g25.computeMigrationFlow(
          fromEpoch,
          toEpoch,
          { kind: 'mtdna', cladeIds, granularity },
          region,
          {
            ...(scope ? { worldScope: scope } : {}),
            includePeriphery,
            ...extraCorpus,
          },
        );
        return {
          mode,
          fromEpoch: res.fromEpoch,
          toEpoch: res.toEpoch,
          targetLabel: res.targetLabel,
          region: res.region,
          minDelta: Number(res.minDelta.toFixed(4)),
          maxDelta: Number(res.maxDelta.toFixed(4)),
          maxAbsDelta: Number(res.maxAbsDelta.toFixed(4)),
          vectorCount: res.vectors.length,
          vectors: res.vectors.slice(0, 12),
          caveat: g25.MTDNA_INTERPRETIVE_CAVEAT,
          elapsedMs: res.elapsedMs,
        };
      }

      // mode === 'sex_bias'
      const fromEpoch = validateEnum(args.fromEpoch ?? 'copper_bronze', VALID_EPOCHS, 'fromEpoch');
      const toEpoch = validateEnum(args.toEpoch ?? 'modern', VALID_EPOCHS, 'toEpoch');
      const granularity = validateEnum(args.granularity ?? 'macro', VALID_HAPLO_GRANULARITIES, 'granularity');
      const rawY = validateStringArray(args.yCladeIds, 'yCladeIds');
      const rawMt = validateStringArray(args.cladeIds, 'cladeIds');
      const defaultY = g25.getHaplogroupKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 1).map(k => k.id);
      const defaultMt = g25.getMtDnaKey(granularity, scope ?? 'europe', includePeriphery).slice(0, 1).map(k => k.id);
      const yCladeIds = validateCladeIds(rawY.length > 0 ? rawY : defaultY, granularity);
      const mtCladeIds = validateMtDnaCladeIds(rawMt.length > 0 ? rawMt : defaultMt, granularity);
      const res = g25.computeSexBiasedContrastMap(
        fromEpoch,
        toEpoch,
        { yCladeIds, mtCladeIds, granularity },
        region,
        {
          ...(scope ? { worldScope: scope } : {}),
          includePeriphery,
          includePrehistoric,
          ...extraCorpus,
        },
      );
      const stats = summarizeGridField(res.sexBiasDelta, res.landMask);
      return {
        mode,
        fromEpoch: res.fromEpoch,
        toEpoch: res.toEpoch,
        region: res.region,
        yCladeLabel: res.yCladeLabel,
        mtCladeLabel: res.mtCladeLabel,
        landCells: stats.landCells,
        meanSexBiasDelta: Number(res.meanSexBiasDelta.toFixed(4)),
        maxMaleBias: Number(res.maxMaleBias.toFixed(4)),
        maxFemaleBias: Number(res.maxFemaleBias.toFixed(4)),
        caveat: res.caveat,
        elapsedMs: res.elapsedMs,
      };
    }

    case 'ohge_prehistoric_atlas': {
      const mode = validateEnum(args.mode ?? 'horizon_table', VALID_PREHISTORIC_MODES, 'mode');
      const region = validateEnum(args.region ?? 'eurasia', VALID_PREHISTORIC_REGIONS, 'region');
      const scope = validateOptionalScope(args.scope);

      if (mode === 'manifest') {
        return {
          mode,
          manifest: g25.PREHISTORIC_ATLAS_MANIFEST,
          slices: Object.values(g25.PREHISTORIC_SLICE_META),
          timelineSliceIds: g25.ATLAS_TIMELINE_SLICE_IDS,
        };
      }

      const shard = await loadPrehistoricAtlasOnce();

      if (mode === 'horizon_table') {
        const slice = validateEnum(args.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, 'slice');
        const minIndividuals = validateIntRange(args.minIndividuals, 3, 1, 50, 'minIndividuals');
        const table = g25.computePrehistoricHorizonTable(shard.cohorts, slice, {
          region,
          ...(scope && scope !== 'global' ? { worldScope: scope } : {}),
          minIndividuals,
        });
        return {
          mode,
          slice: table.slice,
          region,
          totalCohorts: table.sliceTotalCohorts,
          totalIndividuals: table.sliceTotalIndividuals,
          totalYCalled: table.sliceTotalY,
          totalMtCalled: table.sliceTotalMt,
          horizonCount: table.rows.length,
          citationCount: table.uniqueDois.length,
          rows: table.rows.map(r => ({
            horizonId: r.horizonId,
            label: r.horizonLabel,
            cohortCount: r.cohortCount,
            totalN: r.totalIndividuals,
            yearMean: r.dateMeanYearCe,
            yearP25: r.dateIqrYearCe[0],
            yearP75: r.dateIqrYearCe[1],
            dateSpanLabel: r.dateSpanLabel,
            centroidLat: Number(r.centroidLat.toFixed(2)),
            centroidLon: Number(r.centroidLon.toFixed(2)),
            topYMacro: r.yMacroStats.slice(0, 4),
            topMtMacro: r.mtMacroStats.slice(0, 4),
          })),
        };
      }

      if (mode === 'support_mask') {
        const slice = validateEnum(args.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, 'slice');
        const filtered = g25.filterPrehistoricCohorts(shard.cohorts, { slice, region });
        const mask = g25.computeEmpiricalSupportMask(filtered, region, slice, { cols: 84, rows: 54 });
        return {
          mode,
          slice,
          region: mask.region,
          bounds: mask.bounds,
          cols: mask.cols,
          rows: mask.rows,
          siteCount: mask.siteCount,
          supportedLandCells: mask.supportedLandCells,
          unsampledVoidCells: mask.unsampledVoidCells,
          uninhabitedIslandCells: mask.uninhabitedIslandCells,
          cremationDipCells: mask.cremationDipCells,
          supportedLandFraction: Number(mask.supportedLandFraction.toFixed(4)),
          elapsedMs: mask.computeMs,
        };
      }

      if (mode === 'contact_grid') {
        const slice = validateEnum(args.slice ?? 'S3_early_bronze', VALID_PREHISTORIC_SLICES, 'slice');
        const minIndividuals = validateIntRange(args.minIndividuals, 3, 1, 50, 'minIndividuals');
        const grid = g25.computePrehistoricContactGrid(shard.cohorts, slice, region, {
          cols: 84,
          rows: 54,
          minHorizonIndividuals: minIndividuals,
        });
        return {
          mode,
          slice: grid.slice,
          region: grid.region,
          bounds: grid.bounds,
          cols: grid.cols,
          rows: grid.rows,
          horizonCount: grid.horizons.length,
          pureCoreCellCount: grid.pureCoreCellCount,
          contactCellCount: grid.contactCellCount,
          supportedLandCells: grid.supportMask.supportedLandCells,
          elapsedMs: grid.computeMs,
        };
      }

      if (mode === 'lineage_vectors') {
        const fromSlice = validateEnum(args.fromSlice ?? 'S2_late_neolithic_copper', VALID_TIMELINE_SLICES, 'fromSlice');
        const toSlice = validateEnum(args.toSlice ?? 'S3_early_bronze', VALID_TIMELINE_SLICES, 'toSlice');
        const maxVectors = validateIntRange(args.maxVectors, 16, 1, 40, 'maxVectors');
        const adcPenalty = validateAdc(args.adc ?? 0.25);
        const res = g25.computeLineageVectors({
          fromSlice,
          toSlice,
          prehistoricCohorts: shard.cohorts,
          region,
          maxVectors,
          adcPenalty,
        });
        return {
          mode,
          fromSlice: res.fromSlice,
          toSlice: res.toSlice,
          region,
          sourceClusterCount: res.sourceClusterCount,
          pulseCount: res.pulseCount,
          continuityCount: res.continuityCount,
          vectorCount: res.vectors.length,
          vectors: res.vectors.map(v => ({
            sourceId: v.sourceHorizonId,
            sourceLabel: v.sourceHorizonLabel,
            targetId: v.targetHorizonId,
            targetLabel: v.targetHorizonLabel,
            kind: v.kind,
            admixtureShare: Number(v.admixtureShare.toFixed(4)),
            sexBiasDirection: v.sexBiasDirection,
            sexBiasRatio: v.sexBiasRatio !== null ? Number(v.sexBiasRatio.toFixed(3)) : null,
            yShiftPValue: v.yShiftPValue !== null ? Number(v.yShiftPValue.toExponential(2)) : null,
            distanceKm: Math.round(v.distanceKm),
          })),
          elapsedMs: res.computeMs,
        };
      }

      // mode === 'full_timeline'
      const maxVectorsPerStep = validateIntRange(args.maxVectors, 12, 1, 40, 'maxVectors');
      const adcPenalty = validateAdc(args.adc ?? 0.25);
      const transitions = g25.computeFullTimelineLineageVectors({
        prehistoricCohorts: shard.cohorts,
        region,
        maxVectorsPerStep,
        adcPenalty,
      });
      return {
        mode,
        region,
        transitionCount: transitions.length,
        transitions: transitions.map(t => ({
          fromSlice: t.fromSlice,
          toSlice: t.toSlice,
          vectorCount: t.vectors.length,
          pulseCount: t.pulseCount,
          continuityCount: t.continuityCount,
          elapsedMs: t.computeMs,
        })),
      };
    }

    case 'ohge_rsid_explorer': {
      const explorer = await loadRsidExplorerModule();
      const catalogOnly = validateOptionalBoolean(args.catalogOnly, 'catalogOnly');
      const nonClinicalOnly = validateOptionalBoolean(args.nonClinicalOnly, 'nonClinicalOnly');
      const unlockSensitive = validateOptionalBoolean(args.unlockSensitive, 'unlockSensitive');
      const unlockedRsids = validateStringArray(args.unlockedRsids, 'unlockedRsids');
      if (nonClinicalOnly && (unlockSensitive || unlockedRsids.length > 0)) {
        throw new Error('nonClinicalOnly cannot be combined with unlockSensitive or unlockedRsids.');
      }
      const domain = validateEnum(args.domain ?? 'all', VALID_RSID_DOMAINS, 'domain');
      const evidenceTier = validateEnum(args.evidenceTier ?? 'all', VALID_RSID_TIERS, 'evidenceTier');
      const query = validateOptionalString(args.query, 'query') ?? '';
      const matchedOnly = validateOptionalBoolean(args.matchedOnly, 'matchedOnly');
      const rareOrNotableOnly = validateOptionalBoolean(args.rareOrNotableOnly, 'rareOrNotableOnly');
      const palindromicOnly = validateOptionalBoolean(args.palindromicOnly, 'palindromicOnly');
      const ancientMapOnly = validateOptionalBoolean(args.ancientMapOnly, 'ancientMapOnly');
      const sortBy = validateEnum(args.sortBy ?? 'notable_first', VALID_RSID_SORTS, 'sortBy');
      const limit = validateIntRange(args.limit, 40, 1, 200, 'limit');

      let genotypeInput = new Map();
      let sourceKind = 'catalog_only';
      if (!catalogOnly) {
        if (args.filePath) {
          const loaded = readLocalGenomeFile(args.filePath, 'rsID Explorer genome');
          const parsed = g25.parseRawGenomeText(loaded.text, {
            extraRsids: explorer.getRsidExplorerRsids(),
            coordFallback: explorer.getRsidExplorerCoordFallback(),
          });
          genotypeInput = g25.toGenotypeMap(parsed);
          sourceKind = `file:${loaded.fileName}`;
        } else if (args.demoProfile) {
          const profile = validateEnum(args.demoProfile, VALID_DEMO_PROFILES, 'demoProfile');
          const text = g25.generateSyntheticDemoGenome(profile);
          const parsed = g25.parseRawGenomeText(text, {
            extraRsids: explorer.getRsidExplorerRsids(),
          });
          genotypeInput = g25.toGenotypeMap(parsed);
          sourceKind = `demo:${profile}`;
        } else if (args.genotypes !== undefined && args.genotypes !== null) {
          genotypeInput = validateInlineGenotypes(args.genotypes);
          sourceKind = 'inline_genotypes';
        }
      }

      if (nonClinicalOnly) {
        const nc = await loadNonClinicalRsidModule();
        const res = nc.analyzeNonClinicalRsids(genotypeInput, {
          filter: {
            query,
            domain,
            evidenceTier,
            matchedOnly,
            rareOrNotableOnly,
            palindromicOnly,
            ancientMapOnly,
            sortBy,
          },
        });
        return {
          sourceKind,
          nonClinicalOnly: true,
          contractVersion: res.contractVersion,
          genomeBuild: res.genomeBuild,
          totalAllowlistCount: res.totalAllowlistCount,
          excludedClinicalCount: res.excludedClinicalCount,
          matchedCount: res.matchedCount,
          notableCount: res.notableCount,
          palindromicMatchedCount: res.palindromicMatchedCount,
          ancientMapLinkedCount: res.ancientMapLinkedCount,
          domainSummaries: res.domainSummaries,
          strandQc: res.strandQc,
          haplotypes: res.haplotypes,
          totalFilteredCalls: res.filteredCalls.length,
          returnedCalls: Math.min(res.filteredCalls.length, limit),
          calls: res.filteredCalls.slice(0, limit).map(c => ({
            rsid: c.marker.rsid,
            gene: c.marker.gene,
            chrom: c.marker.chrom,
            posHg19: c.marker.posHg19,
            domain: c.marker.domain,
            evidenceTier: c.marker.evidenceTier,
            title: c.marker.title,
            isMatched: c.isMatched,
            isGatedHidden: false,
            genotype: c.genotype,
            impact: c.annotation?.impact ?? null,
            label: c.annotation?.label ?? null,
            palindromicCaution: c.palindromicCaution,
            strandNormalized: c.strandNormalized,
            ancientMapId: c.ancientMapId,
            ancientMapHash: c.ancientMapHash,
            doiIds: c.marker.doiIds,
          })),
          policyNotice: res.policyNotice,
        };
      }

      const res = explorer.analyzeRsidExplorer(genotypeInput, {
        unlockSensitive,
        unlockedRsids,
        filter: {
          query,
          domain,
          evidenceTier,
          matchedOnly,
          rareOrNotableOnly,
          palindromicOnly,
          ancientMapOnly,
          sortBy,
        },
      });

      return {
        sourceKind,
        schemaVersion: res.schemaVersion,
        genomeBuild: res.genomeBuild,
        totalCatalogCount: res.totalCatalogCount,
        matchedCount: res.matchedCount,
        notableCount: res.notableCount,
        palindromicMatchedCount: res.palindromicMatchedCount,
        consentGatedTotalCount: res.consentGatedTotalCount,
        consentGatedMatchedCount: res.consentGatedMatchedCount,
        consentGatedHiddenCount: res.consentGatedHiddenCount,
        ancientMapLinkedCount: res.ancientMapLinkedCount,
        domainSummaries: res.domainSummaries,
        strandQc: res.strandQc,
        haplotypes: res.haplotypes,
        pharmwatchCoverage: res.pharmwatchCoverage,
        totalFilteredCalls: res.filteredCalls.length,
        returnedCalls: Math.min(res.filteredCalls.length, limit),
        calls: res.filteredCalls.slice(0, limit).map(c => ({
          rsid: c.marker.rsid,
          gene: c.marker.gene,
          chrom: c.marker.chrom,
          posHg19: c.marker.posHg19,
          domain: c.marker.domain,
          evidenceTier: c.marker.evidenceTier,
          title: c.marker.title,
          isMatched: c.isMatched,
          isGatedHidden: c.isGatedHidden,
          genotype: c.genotype,
          impact: c.annotation?.impact ?? null,
          label: c.annotation?.label ?? null,
          palindromicCaution: c.palindromicCaution,
          strandNormalized: c.strandNormalized,
          ancientMapId: c.ancientMapId,
          ancientMapHash: c.ancientMapHash,
          doiIds: c.marker.doiIds,
        })),
        bioethicsNotice: res.bioethicsNotice,
      };
    }

    case 'ohge_open_basis_pane': {
      const pane = await loadOpenBasisPaneModule();
      const minRank = validateIntRange(args.minRank, 2, 2, 64, 'minRank');
      const adcPenalty = validateAdc(args.adc);
      const snpCount = args.snpCount !== undefined && args.snpCount !== null
        ? validateIntRange(args.snpCount, 140_000, 100, 50_000_000, 'snpCount')
        : undefined;
      const evecTextArg = validateOptionalString(args.evecText, 'evecText');
      const evecFilePath = validateOptionalString(args.evecFilePath, 'evecFilePath');

      let targetCoords;
      let targetLabel;
      let sources;
      let basisKind = 'official_g25';

      if (evecTextArg || evecFilePath) {
        const scaleMode = validateEnum(args.scaleMode ?? 'none', VALID_SCALE_MODES, 'scaleMode');
        if (evecTextArg && Buffer.byteLength(evecTextArg, 'utf8') > 2 * 1024 * 1024) {
          throw new Error('Inline evecText exceeds 2 MB cap.');
        }
        const evalTextInline = validateOptionalString(args.evalText, 'evalText');
        if (evalTextInline && Buffer.byteLength(evalTextInline, 'utf8') > 2 * 1024 * 1024) {
          throw new Error('Inline evalText exceeds 2 MB cap.');
        }
        const evecText = evecFilePath
          ? readLocalFileJailed(evecFilePath, 2 * 1024 * 1024, 'smartpca .evec', { requireAllowedRoot: true }).text
          : evecTextArg;
        const evalFilePath = validateOptionalString(args.evalFilePath, 'evalFilePath');
        const evalText = evalFilePath
          ? readLocalFileJailed(evalFilePath, 2 * 1024 * 1024, 'smartpca .eval', { requireAllowedRoot: true }).text
          : evalTextInline;
        const bundle = pane.parseSmartpcaEvec(evecText, { evalText, scaleMode });
        if (bundle.samples.length < 2) throw new Error('smartpca .evec requires >= 2 samples.');
        const explicitTarget = validateOptionalString(args.target, 'target')?.trim() || null;
        const tSamp = explicitTarget
          ? bundle.samples.find(s => s.id === explicitTarget || s.group === explicitTarget)
          : bundle.samples[0];
        if (!tSamp) throw new Error(`Target "${explicitTarget}" not found in smartpca .evec samples.`);
        targetCoords = tSamp.coords;
        targetLabel = tSamp.id;
        sources = foldOpenBasisSourcesByGroup(
          bundle.samples.filter(s => s !== tSamp),
          pane.OPEN_BASIS_PANE_CONSTANTS.maxOpenPaneSources,
        ).sources;
        basisKind = 'open_smartpca';
      } else {
        const scope = validateOptionalScope(args.scope);
        const target = resolveTarget(args.target ?? 'mod_english');
        const preset = validatePreset(args.preset, scope);
        const granularity = validateEnum(args.granularity ?? 'parent', VALID_GRANULARITIES, 'granularity');
        const bundle = g25.buildCustomPresetSources(preset, granularity);
        targetCoords = target.coords;
        targetLabel = target.label;
        sources = bundle.sources.map(s => ({ id: s.id, label: s.label, group: s.group, coords: s.coords }));
      }
      const maxRank = args.maxRank !== undefined && args.maxRank !== null
        ? validateIntRange(args.maxRank, Math.min(25, targetCoords.length), minRank, Math.min(64, targetCoords.length), 'maxRank')
        : Math.min(25, targetCoords.length);
      return pane.analyzeOpenBasisPane({ target: targetCoords, targetLabel, sources, basisKind, snpCount, minRank, maxRank, adcPenalty });
    }

    case 'ohge_frame_migration': {
      const frame = await loadFrameMigrationModule();
      const source = validateEnum(args.source ?? 'prehistoric', VALID_FRAME_SOURCES, 'source');
      const scope = validateOptionalScope(args.scope);
      const maxDemes = validateIntRange(args.maxDemes, 6, 2, 12, 'maxDemes');
      const bootstrapReplicates = validateIntRange(args.bootstrapReplicates, 12, 0, 200, 'bootstrapReplicates');
      const smoothnessPenalty = args.smoothnessPenalty ?? 1e-4;
      if (typeof smoothnessPenalty !== 'number' || !Number.isFinite(smoothnessPenalty) || smoothnessPenalty < 0 || smoothnessPenalty > 10) {
        throw new Error('Invalid smoothnessPenalty (expected finite number in [0, 10]).');
      }
      const enforceChronology = validateOptionalBoolean(args.enforceChronology, 'enforceChronology');
      const extended = validateOptionalBoolean(args.extended, 'extended');

      let cohorts;
      let defaultGroupBy = 'horizon';
      if (source === 'prehistoric') {
        const shard = await loadPrehistoricAtlasOnce();
        const slice = args.slice ? validateEnum(args.slice, VALID_PREHISTORIC_SLICES, 'slice') : undefined;
        cohorts = shard.cohorts.filter(c => (!slice || c.slice === slice) && (!scope || scope === 'global' || c.worldScope === scope));
      } else if (source === 'ancient') {
        const epoch = validateEnum(args.epoch ?? 'iron_age', VALID_ANCIENT_EPOCHS, 'epoch');
        const ext = extended ? await loadExtendedCorpus(scope) : null;
        const pool = ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS;
        cohorts = (scope ? g25.filterAncientByScope(pool, scope) : pool).filter(c => g25.cohortMatchesEpoch(c, epoch));
        defaultGroupBy = 'parentGroup';
      } else {
        const ext = extended ? await loadExtendedCorpus(scope) : null;
        const pool = ext ? ext.ALL_MODERN_POPULATIONS : g25.MODERN_POPULATIONS;
        cohorts = scope ? g25.filterModernByScope(pool, scope) : pool;
        defaultGroupBy = 'parentGroup';
      }
      const groupBy = validateEnum(args.groupBy ?? defaultGroupBy, VALID_FRAME_GROUP_BY, 'groupBy');
      const demes = frame.buildFrameDemesFromCohorts(cohorts, { groupBy, maxDemes });
      if (demes.length < 2) throw new Error(`Insufficient demes (${demes.length}) for FRAME-Lite.`);
      return frame.estimateFrameMigration(demes, { smoothnessPenalty, bootstrapReplicates, ...(typeof args.enforceChronology === 'boolean' ? { enforceChronology } : {}) });
    }

    case 'ohge_sex_biased_mobility': {
      const mob = await loadSexBiasedMobilityModule();
      const source = validateEnum(args.source ?? 'prehistoric', VALID_MOBILITY_SOURCES, 'source');
      const scope = validateOptionalScope(args.scope);
      const estimator = validateEnum(args.estimator ?? 'weir_cockerham', VALID_FST_ESTIMATORS, 'estimator');
      const minSiteN = validateIntRange(args.minSiteN, 5, 2, 100, 'minSiteN');
      const permutations = validateIntRange(args.permutations, 200, 0, 2000, 'permutations');
      const regionalScope = scope && scope !== 'global' ? scope : undefined;

      let horizons;
      if (source === 'prehistoric') {
        const shard = await loadPrehistoricAtlasOnce();
        const slice = args.slice ? validateEnum(args.slice, VALID_PREHISTORIC_SLICES, 'slice') : undefined;
        const groupBy = validateEnum(args.groupBy ?? 'slice', VALID_MOBILITY_GROUP_BY, 'groupBy');
        horizons = mob.analyzePrehistoricAtlasResidence(shard.cohorts, { groupBy, worldScope: regionalScope, slice, estimator, minSiteN, permutations });
      } else {
        await ensureMtDnaBaselinesLoaded();
        const epoch = args.epoch ? validateEnum(args.epoch, VALID_ANCIENT_EPOCHS, 'epoch') : undefined;
        const extended = validateOptionalBoolean(args.extended, 'extended');
        const ext = extended ? await loadExtendedCorpus(scope) : null;
        horizons = mob.analyzeCorpusEpochResidence(ext ? ext.ALL_ANCIENT_COHORTS : g25.ANCIENT_COHORTS, g25.getAadrAncientMtDnaSites(), { epoch, worldScope: regionalScope, estimator, minSiteN, permutations });
      }
      return { source, scope: scope ?? 'global', estimator, horizonCount: horizons.length, horizons };
    }

    case 'ohge_phylotree_audit': {
      const phylo = await loadPhylotreeAuditorModule();
      const rangePreset = validateEnum(args.rangePreset ?? 'full', VALID_PHYLOTREE_RANGES, 'rangePreset');
      const maxCandidates = validateIntRange(args.maxCandidates, 5, 1, 20, 'maxCandidates');
      const sampleId = validateOptionalString(args.sampleId, 'sampleId')?.trim() || undefined;
      const filePath = validateOptionalString(args.filePath, 'filePath');
      const demoProfile = validateOptionalString(args.demoProfile, 'demoProfile');
      const variants = validateOptionalString(args.variants, 'variants');

      if (filePath) {
        const loaded = readLocalGenomeFile(filePath, 'mtDNA raw genome');
        return phylo.auditPhylotreeFromRawGenome(loaded.text, { sampleId: sampleId ?? loaded.fileName, rangePreset, maxCandidates });
      }
      if (demoProfile) {
        const profile = validateEnum(demoProfile, VALID_DEMO_PROFILES, 'demoProfile');
        return phylo.auditPhylotreeFromRawGenome(g25.generateSyntheticDemoGenome(profile), { sampleId: sampleId ?? `demo_${profile}`, rangePreset, maxCandidates });
      }
      if (!variants || !variants.trim()) {
        throw new Error('Provide "variants", "filePath", or "demoProfile".');
      }
      if (Buffer.byteLength(variants, 'utf8') > 2 * 1024 * 1024) {
        throw new Error('Inline variants exceeds 2 MB cap.');
      }
      return phylo.auditPhylotreeVariants(variants, { sampleId, rangePreset, maxCandidates });
    }

    case 'ohge_m64_shards': {
      const mode = validateEnum(args.mode ?? 'manifest', new Set(['manifest', 'shard', 'citations']), 'mode');
      const query = validateOptionalString(args.query, 'query')?.trim() ?? '';
      if (query.length > 200) throw new Error('query must be <= 200 characters.');
      const qLower = query.toLowerCase();
      const limit = validateIntRange(args.limit, 25, 1, 250, 'limit');

      if (mode === 'citations') {
        const citMod = await loadM64CitationsModule();
        const all = Object.values(citMod.M64_CITATIONS);
        const filtered = qLower
          ? all.filter(c => `${c.doi} ${c.authors} ${c.title} ${c.journal} ${c.year}`.toLowerCase().includes(qLower))
          : all;
        return {
          mode: 'citations',
          totalCitations: all.length,
          matchedCount: filtered.length,
          returnedCount: Math.min(filtered.length, limit),
          citations: filtered.slice(0, limit),
        };
      }

      const m64 = await loadM64ManifestModule();
      const validTracks = new Set(['track_a', 'track_b']);
      const validEpochs = new Set(['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern', 'modern']);
      const validScopes = new Set(['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas']);
      const track = args.track !== undefined ? validateEnum(args.track, validTracks, 'track') : undefined;
      const epoch = args.epoch !== undefined ? validateEnum(args.epoch, validEpochs, 'epoch') : undefined;
      const scope = args.scope !== undefined ? validateEnum(args.scope, validScopes, 'scope') : undefined;

      if (mode === 'shard') {
        if (!track || !epoch || !scope) {
          throw new Error('mode="shard" requires "track", "epoch", and "scope".');
        }
        const decoded = await loadM64ShardFromDisk(track, epoch, scope);
        const includeQuarantined = validateOptionalBoolean(args.includeQuarantined, 'includeQuarantined');
        let rows = includeQuarantined ? decoded.pooledRows : decoded.pooledRows.filter(r => !r.excludeFromKde);
        if (qLower) {
          rows = rows.filter(r => `${r.id} ${r.display} ${r.country} ${r.site} ${r.groupId} ${r.primaryDoi}`.toLowerCase().includes(qLower));
        }
        return {
          mode: 'shard',
          header: decoded.header,
          totalRowsInShard: decoded.pooledRows.length,
          matchedCount: rows.length,
          returnedCount: Math.min(rows.length, limit),
          uniqueDois: decoded.uniqueDois,
          rows: rows.slice(0, limit),
        };
      }

      const shards = m64.listM64Shards({ track, epoch, worldScope: scope });
      const matched = qLower ? shards.filter(s => `${s.shardPath} ${s.epoch} ${s.worldScope}`.toLowerCase().includes(qLower)) : shards;
      return {
        mode: 'manifest',
        version: m64.M64_SHARD_MANIFEST.version,
        deliveryTier: m64.M64_SHARD_MANIFEST.deliveryTier,
        totalShards: m64.M64_SHARD_MANIFEST.totalShards,
        totalOhgeBytes: m64.M64_SHARD_MANIFEST.totalOhgeBytes,
        combinedUniqueDois: m64.M64_SHARD_MANIFEST.combinedUniqueDois,
        trackA: m64.M64_SHARD_MANIFEST.trackA,
        trackB: m64.M64_SHARD_MANIFEST.trackB,
        matchedShards: matched.length,
        shards: matched.slice(0, limit),
      };
    }

    case 'ohge_ancient_pathogens': {
      const mod = await loadAncientPathogensModule();
      const region = args.region ?? 'all';
      const bins = mod.filterPathogenBinsByRegion(region);
      if ((args.hits !== undefined) !== (args.skeletons !== undefined)) {
        throw new Error('Provide both "hits" and "skeletons" together for Wilson 95% CI.');
      }
      const inflectionRate =
        args.yearsBp !== undefined ? mod.evaluateZoonoticInflectionCurve(args.yearsBp) : undefined;
      const wilson =
        args.hits !== undefined && args.skeletons !== undefined
          ? mod.computeWilsonCi95(args.hits, args.skeletons)
          : undefined;
      return {
        guard: mod.ANCIENT_PATHOGENS_GUARD,
        summary: mod.ANCIENT_PATHOGENS_SUMMARY_CONSTANTS,
        region,
        taxa: mod.ANCIENT_PATHOGEN_TAXA,
        bins,
        ...(inflectionRate !== undefined ? { yearsBp: args.yearsBp, inflectionRate } : {}),
        ...(wilson !== undefined ? { wilson } : {}),
        citations: Object.values(mod.ANCIENT_PATHOGENS_CITATIONS),
      };
    }

    case 'ohge_gene_language_entropy': {
      const mod = await loadGeneLanguageEntropyModule();
      const scope = args.scope ?? 'all';
      const cases = mod.filterGeneLanguageCasesByScope(scope);
      if ((args.geneticTurnoverDg !== undefined) !== (args.linguisticTurnoverDl !== undefined)) {
        throw new Error('Provide both "geneticTurnoverDg" and "linguisticTurnoverDl" together.');
      }
      if (args.deltaHomozygositySd !== undefined && args.baselineEntropy === undefined) {
        throw new Error('"deltaHomozygositySd" requires "baselineEntropy".');
      }
      const discordance =
        args.geneticTurnoverDg !== undefined && args.linguisticTurnoverDl !== undefined
          ? mod.computeGeneLanguageDiscordance(args.geneticTurnoverDg, args.linguisticTurnoverDl)
          : undefined;
      const shiftedEntropy =
        args.baselineEntropy !== undefined
          ? mod.predictEntropyUnderIsolationShift(args.baselineEntropy, args.deltaHomozygositySd ?? 1.0)
          : undefined;
      return {
        constants: mod.GENE_LANGUAGE_CONSTANTS,
        scope,
        cases,
        ...(discordance !== undefined ? { discordance } : {}),
        ...(shiftedEntropy !== undefined ? { shiftedEntropy } : {}),
        citations: Object.values(mod.GENE_LANGUAGE_ENTROPY_CITATIONS),
      };
    }

    case 'ohge_ghost_ancestors': {
      const mod = await loadGhostAncestorsModule();
      const maxGeneration = args.maxGeneration ?? 25;
      const autosomesC = args.autosomesC ?? 22;
      const mapLengthMorgans = args.mapLengthMorgans ?? 35.37;
      const generationYears = args.generationYears ?? 28;
      const effectivePopN = args.effectivePopN ?? 1_000_000;
      return {
        constants: mod.GHOST_ANCESTORS_CONSTANTS,
        curve: mod.computeGhostAncestorCurve(maxGeneration, { autosomesC, mapLengthMorgans, generationYears }),
        equilibrium: mod.computeSuperGhostEquilibrium({ effectivePopN, autosomesC, mapLengthMorgans }),
        benchmarks: mod.SUPER_GHOST_BENCHMARKS,
        citations: Object.values(mod.GHOST_ANCESTORS_CITATIONS),
      };
    }

    case 'ohge_paleodiet_cnv': {
      const mod = await loadPaleodietCnvModule();
      if (args.delta15N !== undefined && args.delta13C === undefined) {
        throw new Error('"delta15N" requires "delta13C" to rank paleodiet envelopes.');
      }
      const amyPresent = [args.cnStart, args.cnEnd, args.tStartBp, args.tEndBp].filter(v => v !== undefined).length;
      if (amyPresent > 0 && amyPresent < 4) {
        throw new Error('Provide all four fields "cnStart", "cnEnd", "tStartBp", and "tEndBp" together.');
      }
      const c4Fraction = args.delta13C !== undefined ? mod.computeC4DietFraction(args.delta13C) : undefined;
      const rankedEnvelopes =
        args.delta13C !== undefined && args.delta15N !== undefined
          ? mod.rankPaleodietEnvelopes(args.delta13C, args.delta15N)
          : undefined;
      const amy1RatePerGen =
        amyPresent === 4
          ? mod.computeAmy1ExpansionRatePerGen(args.cnStart, args.cnEnd, args.tStartBp, args.tEndBp)
          : undefined;
      return {
        constants: mod.PALEODIET_CNV_CONSTANTS,
        envelopes: mod.PALEODIET_ISOTOPE_ENVELOPES,
        amy1Trajectories: mod.AMY1_COPY_TRAJECTORIES,
        microarrayBlindSpots: mod.MICROARRAY_CNV_BLIND_SPOTS,
        ...(c4Fraction !== undefined ? { c4Fraction } : {}),
        ...(rankedEnvelopes !== undefined ? { rankedEnvelopes } : {}),
        ...(amy1RatePerGen !== undefined ? { amy1RatePerGen } : {}),
        citations: Object.values(mod.PALEODIET_CNV_CITATIONS),
      };
    }

    case 'ohge_recombination_atlas': {
      const mod = await loadRecombinationAtlasModule();
      const femaleMeioses = args.femaleMeioses ?? (args.maleMeioses !== undefined ? 0 : 5);
      const maleMeioses = args.maleMeioses ?? 0;
      const segmentLengthMb = args.segmentLengthMb ?? 10;
      const localRateScale = args.localRateScale ?? 1.0;
      const persistence = mod.computeAncestryTractPersistence({
        femaleMeioses,
        maleMeioses,
        segmentLengthMb,
        ...(args.chr !== undefined ? { chr: args.chr } : {}),
        localRateScale,
      });
      return {
        constants: mod.RECOMBINATION_DECODE_CONSTANTS,
        persistence,
        ...(args.chr !== undefined ? { chromosomeProfile: mod.getAutosomeRecombinationProfile(args.chr) } : {}),
        autosomes: mod.AUTOSOME_SEX_RECOMBINATION_MAPS,
        maternalAgeCgerCurve: mod.MATERNAL_AGE_CGER_CURVE,
        citations: Object.values(mod.RECOMBINATION_ATLAS_CITATIONS),
      };
    }

    case 'ohge_pangenome_bias': {
      const mod = await loadPangenomeBiasModule();
      if (args.pangenomeCoveragePct !== undefined && args.linearCoveragePct === undefined) {
        throw new Error('"pangenomeCoveragePct" requires "linearCoveragePct".');
      }
      if ((args.baselineUnreliablePct !== undefined) !== (args.improvedUnreliablePct !== undefined)) {
        throw new Error('Provide both "baselineUnreliablePct" and "improvedUnreliablePct" together.');
      }
      const selectedSuperpopulation =
        args.superpopulation !== undefined ? mod.getSuperpopulationAscertainment(args.superpopulation) : undefined;
      const blindSpotFraction =
        args.linearCoveragePct !== undefined
          ? mod.computeLinearReferenceBlindSpot(args.linearCoveragePct, args.pangenomeCoveragePct ?? 99.43)
          : undefined;
      const unreliableReductionRatio =
        args.baselineUnreliablePct !== undefined && args.improvedUnreliablePct !== undefined
          ? mod.computeUnreliableReductionRatio(args.baselineUnreliablePct, args.improvedUnreliablePct)
          : undefined;
      return {
        coordinatePolicy: mod.PANGENOME_COORDINATE_POLICY,
        constants: mod.PANGENOME_BIAS_CONSTANTS,
        referenceEras: mod.REFERENCE_ERA_BENCHMARKS,
        superpopulations: mod.SUPERPOPULATION_ASCERTAINMENT,
        challengingLoci: mod.CHALLENGING_STRUCTURAL_LOCI,
        ...(selectedSuperpopulation !== undefined ? { selectedSuperpopulation } : {}),
        ...(blindSpotFraction !== undefined ? { blindSpotFraction } : {}),
        ...(unreliableReductionRatio !== undefined ? { unreliableReductionRatio } : {}),
        citations: Object.values(mod.PANGENOME_BIAS_CITATIONS),
      };
    }

    case 'ohge_domesticate_comigration': {
      const mod = await loadDomesticateComigrationModule();
      const species = args.species ?? 'all';
      const corridors = mod.filterCorridorsBySpecies(species);
      if ((args.humanTurnoverDeltaH !== undefined) !== (args.domesticateTurnoverDeltaD !== undefined)) {
        throw new Error('Provide both "humanTurnoverDeltaH" and "domesticateTurnoverDeltaD" together.');
      }
      const concordance =
        args.humanTurnoverDeltaH !== undefined && args.domesticateTurnoverDeltaD !== undefined
          ? mod.computeHumanDomesticateConcordance(args.humanTurnoverDeltaH, args.domesticateTurnoverDeltaD)
          : undefined;
      return {
        snapshotPolicy: mod.DOMESTICATE_SNAPSHOT_POLICY,
        constants: mod.DOMESTICATE_COMIGRATION_CONSTANTS,
        species,
        corridors,
        ...(concordance !== undefined ? { concordance } : {}),
        citations: Object.values(mod.DOMESTICATE_COMIGRATION_CITATIONS),
      };
    }

    case 'ohge_adna_taphonomy': {
      const mod = await loadAdnaTaphonomyModule();
      const selectedRegion = args.regionId !== undefined ? mod.getRegionalTaphonomyRow(args.regionId) : undefined;
      const tempC = args.tempC ?? selectedRegion?.meanAnnualTempC ?? 10.0;
      const burialAgeYr = args.burialAgeYr ?? 2000;
      const adsorptionProtection = args.adsorptionProtection ?? 0;
      return {
        snapshotPolicy: mod.ADNA_TAPHONOMY_SNAPSHOT_POLICY,
        constants: mod.ARRHENIUS_CONSTANTS,
        preservation: mod.computeArrheniusPreservation(tempC, burialAgeYr, adsorptionProtection),
        ...(selectedRegion !== undefined ? { selectedRegion } : {}),
        regionalCrosswalk: mod.REGIONAL_TAPHONOMY_M64_CROSSWALK,
        sedaDnaRegimes: mod.SEDADNA_DEPOSITIONAL_REGIMES,
        siltToSandEnrichmentRatio: mod.computeSedaDnaEnrichmentRatio(
          'lacustrine_laminated_silt',
          'alluvial_laminated_sand',
        ),
        citations: Object.values(mod.ADNA_TAPHONOMY_CITATIONS),
      };
    }

    case 'ohge_language_atlas': {
      const la = await loadLanguageAtlasModule();
      const TYPED_LA_KEYS = ['mode', 'tier', 'epoch', 'scope', 'attestation', 'query', 'glottocode', 'iso', 'nodeId', 'yearCe', 'limit'];
      for (const k of TYPED_LA_KEYS) {
        if (args[k] === null) {
          throw new Error(`Invalid null value for argument "${k}" in tool "ohge_language_atlas".`);
        }
      }
      const VALID_LA_MODES = new Set(['summary', 'nodes', 'node', 'lineage', 'concordance', 'year']);
      const VALID_LA_EPOCHS = new Set(la.LANGUAGE_EXTENDED_EPOCH_IDS);
      const VALID_LA_ATTESTATIONS = new Set(['attested_written', 'reconstructed_consensus', 'hypothesized_substrate']);
      const requireNonEmptyArg = (val, field) => {
        if (val === undefined) return undefined;
        if (typeof val !== 'string') {
          throw new Error(`Invalid "${field}": expected a non-empty string.`);
        }
        const s = validateOptionalString(val, field)?.trim() ?? '';
        if (!s) throw new Error(`"${field}" must be a non-empty string.`);
        return s;
      };
      const mode = validateEnum(
        args.mode !== undefined
          ? args.mode
          : args.nodeId !== undefined
            ? 'node'
            : args.glottocode !== undefined ||
                args.iso !== undefined ||
                args.query !== undefined ||
                args.epoch !== undefined ||
                args.tier !== undefined ||
                args.scope !== undefined ||
                args.attestation !== undefined
              ? 'nodes'
              : args.yearCe !== undefined
                ? 'year'
                : 'summary',
        VALID_LA_MODES,
        'mode',
      );
      const limit = args.limit !== undefined ? validateIntRange(args.limit, 40, 1, 500, 'limit') : 40;
      const tier = args.tier !== undefined ? validateIntRange(args.tier, 1, 1, 4, 'tier') : undefined;
      const epoch = requireNonEmptyArg(args.epoch, 'epoch');
      if (epoch !== undefined && !VALID_LA_EPOCHS.has(epoch)) {
        throw new Error(`Invalid "epoch": "${epoch}". Expected one of ${Array.from(VALID_LA_EPOCHS).join(', ')}.`);
      }
      const scope = requireNonEmptyArg(args.scope, 'scope');
      if (
        scope !== undefined &&
        !Object.hasOwn(la.LANGUAGE_SCOPE_TO_WORLD_SCOPE, scope) &&
        !Object.hasOwn(la.WORLD_SCOPE_TO_LANGUAGE_SCOPE, scope)
      ) {
        throw new Error(`Invalid "scope": "${scope}".`);
      }
      const attestation = requireNonEmptyArg(args.attestation, 'attestation');
      if (attestation !== undefined && !VALID_LA_ATTESTATIONS.has(attestation)) {
        throw new Error(`Invalid "attestation": "${attestation}".`);
      }
      const gc = requireNonEmptyArg(args.glottocode, 'glottocode');
      const iso = requireNonEmptyArg(args.iso, 'iso');
      const nodeId = requireNonEmptyArg(args.nodeId, 'nodeId');
      let query = '';
      if (args.query !== undefined) {
        if (typeof args.query !== 'string') {
          throw new Error('Invalid "query": expected a string.');
        }
        query = (validateOptionalString(args.query, 'query') ?? '').trim();
      }
      let yearCe;
      if (args.yearCe !== undefined) {
        if (typeof args.yearCe !== 'number' || !Number.isFinite(args.yearCe) || args.yearCe < -10000 || args.yearCe > 2500) {
          throw new Error('"yearCe" must be a finite number in [-10000, 2500].');
        }
        yearCe = args.yearCe;
      }

      if (mode === 'summary') {
        const summary = la.getLanguageAtlasSummary();
        const ds = la.loadLanguageAtlas();
        return {
          mode,
          summary,
          epochCheckpoints: ds.epochCheckpoints,
          citations: Object.values(la.LANGUAGE_ATLAS_CITATIONS),
        };
      }

      if (mode === 'concordance') {
        const cases = la.listLanguageConcordanceCases(nodeId);
        return { mode, count: cases.length, cases };
      }

      if (mode === 'year') {
        if (yearCe === undefined) {
          throw new Error('mode="year" requires finite numeric "yearCe".');
        }
        const resolution = la.resolveLinguisticYear(yearCe);
        const yearFilterOpts = {
          ...(tier !== undefined ? { tier } : {}),
          ...(scope !== undefined ? { scope } : {}),
          ...(attestation !== undefined ? { attestation } : {}),
        };
        const activeNodes = la.getLanguageNodesByEpoch(resolution.effectiveEpoch, yearFilterOpts);
        return {
          mode,
          resolution,
          ...(tier !== undefined || scope !== undefined || attestation !== undefined
            ? { filters: { tier: tier ?? null, scope: scope ?? null, attestation: attestation ?? null } }
            : {}),
          activeNodeCount: activeNodes.length,
        };
      }

      if (mode === 'node' || mode === 'lineage') {
        if (!nodeId) throw new Error(`mode="${mode}" requires non-empty "nodeId".`);
        const node = la.getLanguageNodeById(nodeId);
        if (!node) throw new Error(`Unknown language atlas nodeId "${nodeId}".`);
        const breadcrumb = la.getLanguageHierarchyBreadcrumb(nodeId);
        const swatch = la.getLanguageSwatch(nodeId);
        const children = la.getLanguageChildren(nodeId);
        const lineage = la.getDiachronicAncestryChain(nodeId) ?? null;
        const resolvedAttestation = yearCe !== undefined ? la.resolveEpochAttestation(node, yearCe) : null;
        return {
          mode,
          node,
          breadcrumb,
          swatch,
          childrenCount: children.length,
          children,
          lineage,
          ...(resolvedAttestation !== null ? { yearCe, resolvedAttestation } : {}),
        };
      }

      let matches = la.searchLanguageAtlas(query, {
        ...(tier !== undefined ? { tier } : {}),
        ...(epoch !== undefined ? { epoch } : {}),
        ...(scope !== undefined ? { scope } : {}),
        ...(attestation !== undefined ? { attestation } : {}),
      });

      if (gc !== undefined) {
        const gcIds = new Set(la.lookupLanguageByGlottocode(gc).map(n => n.id));
        matches = matches.filter(n => gcIds.has(n.id));
      }
      if (iso !== undefined) {
        const isoIds = new Set(la.lookupLanguageByIso6393(iso).map(n => n.id));
        matches = matches.filter(n => isoIds.has(n.id));
      }

      return {
        mode,
        ...(gc !== undefined ? { glottocode: gc } : {}),
        ...(iso !== undefined ? { iso } : {}),
        filters: { tier: tier ?? null, epoch: epoch ?? null, scope: scope ?? null, attestation: attestation ?? null, query },
        count: matches.length,
        totalMatched: matches.length,
        returned: Math.min(matches.length, limit),
        nodes: matches.slice(0, limit),
      };
    }

    case 'ohge_render_genui': {
      for (const k of ['source', 'params', 'formats', 'includePrivateCoords', 'theme']) {
        if (args[k] === null) {
          throw new Error(`Invalid null value for argument "${k}" in tool "ohge_render_genui".`);
        }
      }
      return renderGenUiForSource({
        source: args.source,
        params: args.params,
        formats: args.formats,
        theme: args.theme,
        includePrivateCoords: args.includePrivateCoords,
        resolveTargetFn: rawTarget => resolveTarget(rawTarget),
        readFileFn: filePath => readLocalFileJailed(filePath, MAX_INLINE_TEXT_BYTES, 'target file', { requireAllowedRoot: true }).text,
      });
    }

    case 'ohge_arg_tree_explorer': {
      const mod = await loadArgTreeExplorerModule();
      const includeEdges = validateOptionalBoolean(args.includeEdges, 'includeEdges');
      const sim = mod.simulateArgTreeSequence({
        n: args.n,
        lengthBp: args.lengthBp,
        rho: args.rho,
        seed: args.seed,
      });
      const { edges, ...summary } = sim;
      return {
        guard: mod.ARG_TREE_EXPLORER_GUARD,
        ...summary,
        ...(includeEdges ? { edges } : {}),
        citations: Object.values(mod.ARG_TREE_EXPLORER_CITATIONS),
      };
    }

    case 'ohge_archaic_deserts': {
      const mod = await loadArchaicDesertsModule();
      const mode = validateEnum(args.mode, new Set(['tract', 'pulse', 'ode', 'catalog']), 'mode');
      const allowedByMode = {
        catalog: new Set(['mode']),
        tract: new Set(['mode', 'm', 'rMorgansPerMb', 'generations', 'thresholdMb']),
        pulse: new Set(['mode', 'sampleAgeBp', 'meanTractMb', 'm', 'rMorgansPerMb', 'genYears']),
        ode: new Set(['mode', 'p0', 's', 'generations', 'pTarget']),
      }[mode];
      for (const key of Object.keys(args)) {
        if (!allowedByMode.has(key)) {
          throw new Error(`Argument "${key}" is not valid for mode "${mode}" in tool "ohge_archaic_deserts".`);
        }
      }
      if (mode === 'catalog') {
        return {
          mode,
          guard: mod.ARCHAIC_DESERT_GUARD,
          deserts: mod.CANONICAL_ARCHAIC_DESERTS,
          citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS),
        };
      }
      if (mode === 'tract') {
        const result = mod.computeArchaicTractDecay({
          m: args.m,
          generations: args.generations,
          ...(args.rMorgansPerMb !== undefined ? { rMorgansPerMb: args.rMorgansPerMb } : {}),
          ...(args.thresholdMb !== undefined ? { thresholdMb: args.thresholdMb } : {}),
        });
        return {
          mode,
          guard: mod.ARCHAIC_DESERT_GUARD,
          result,
          citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS),
        };
      }
      if (mode === 'pulse') {
        const result = mod.estimateAdmixturePulseDate({
          sampleAgeBp: args.sampleAgeBp,
          meanTractMb: args.meanTractMb,
          m: args.m,
          ...(args.rMorgansPerMb !== undefined ? { rMorgansPerMb: args.rMorgansPerMb } : {}),
          ...(args.genYears !== undefined ? { genYears: args.genYears } : {}),
        });
        return {
          mode,
          guard: mod.ARCHAIC_DESERT_GUARD,
          result,
          citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS),
        };
      }
      const result = mod.evaluateDesertPurgingOde({
        p0: args.p0,
        s: args.s,
        generations: args.generations,
        ...(args.pTarget !== undefined ? { pTarget: args.pTarget } : {}),
      });
      return {
        mode,
        guard: mod.ARCHAIC_DESERT_GUARD,
        result,
        citations: Object.values(mod.ARCHAIC_DESERTS_CITATIONS),
      };
    }

    case 'ohge_selection_sv_lab': {
      const mod = await loadSelectionSvLabModule();
      const mode = validateEnum(args.mode, new Set(['selection', 'sv_blindspot', 'sv_classes', 'presets']), 'mode');
      const allowedByMode = {
        presets: new Set(['mode']),
        sv_classes: new Set(['mode']),
        sv_blindspot: new Set(['mode', 'longReadCount', 'shortReadCount', 'snpArrayCount', 'ancestryGroup']),
        selection: new Set(['mode', 'p0', 'h', 'epochs']),
      }[mode];
      for (const key of Object.keys(args)) {
        if (!allowedByMode.has(key)) {
          throw new Error(`Argument "${key}" is not valid for mode "${mode}" in tool "ohge_selection_sv_lab".`);
        }
      }
      if (mode === 'presets') {
        return {
          mode,
          guard: mod.SELECTION_SV_GUARD,
          presets: mod.CANONICAL_SELECTION_PRESETS,
          benchmarks: mod.SCHLOISSNIG_2025_BENCHMARKS,
          svClassBenchmarks: mod.SV_CLASS_RECALL_BENCHMARKS,
          citations: Object.values(mod.SELECTION_SV_CITATIONS),
        };
      }
      if (mode === 'sv_classes') {
        return {
          mode,
          guard: mod.SELECTION_SV_GUARD,
          summaries: mod.summarizeSvClassBlindSpots(),
          citations: Object.values(mod.SELECTION_SV_CITATIONS),
        };
      }
      if (mode === 'sv_blindspot') {
        let lr = args.longReadCount;
        let sr = args.shortReadCount;
        let arr = args.snpArrayCount;
        if (args.ancestryGroup !== undefined) {
          const grp = validateEnum(args.ancestryGroup, new Set(['african', 'non_african']), 'ancestryGroup');
          if (lr === undefined) {
            lr = grp === 'african'
              ? mod.SCHLOISSNIG_2025_BENCHMARKS.africanMedianSvs
              : mod.SCHLOISSNIG_2025_BENCHMARKS.nonAfricanMedianSvs;
          }
          if (sr === undefined) {
            sr = grp === 'african'
              ? mod.SCHLOISSNIG_2025_BENCHMARKS.africanShortReadMedianSvs
              : mod.SCHLOISSNIG_2025_BENCHMARKS.nonAfricanShortReadMedianSvs;
          }
          if (arr === undefined) {
            arr = mod.SCHLOISSNIG_2025_BENCHMARKS.snpArrayDirectTagSvs;
          }
        }
        const result = mod.computeSvBlindSpotMetrics({
          longReadCount: lr,
          shortReadCount: sr,
          snpArrayCount: arr,
        });
        return {
          mode,
          guard: mod.SELECTION_SV_GUARD,
          ...(args.ancestryGroup !== undefined ? { ancestryGroup: args.ancestryGroup } : {}),
          result,
          africanVsNonAfricanExcessRatio: mod.SCHLOISSNIG_2025_BENCHMARKS.africanVsNonAfricanExcessRatio,
          citations: Object.values(mod.SELECTION_SV_CITATIONS),
        };
      }
      if (Array.isArray(args.epochs)) {
        for (let i = 0; i < args.epochs.length; i++) {
          const ep = args.epochs[i];
          if (!ep || typeof ep !== 'object' || Array.isArray(ep)) {
            throw new Error(`epochs[${i}] must be a JSON object.`);
          }
          for (const k of Object.keys(ep)) {
            if (k !== 'label' && k !== 'generations' && k !== 's') {
              throw new Error(`Unknown property "${k}" in epochs[${i}].`);
            }
            if (ep[k] === null) {
              throw new Error(`Invalid null value for epochs[${i}].${k}.`);
            }
          }
          if (ep.label !== undefined && typeof ep.label !== 'string') {
            throw new Error(`Invalid type for epochs[${i}].label: expected string.`);
          }
        }
      }
      const result = mod.simulateTimeVariantSelection({
        p0: args.p0,
        ...(args.h !== undefined ? { h: args.h } : {}),
        epochs: args.epochs,
      });
      return {
        mode,
        guard: mod.SELECTION_SV_GUARD,
        result,
        citations: Object.values(mod.SELECTION_SV_CITATIONS),
      };
    }

    default:
      if (isV310Tool(name)) return executeV310McpTool(name, args);
      if (isV320Tool(name)) return executeV320McpTool(name, args);
      if (isV330Tool(name)) return executeV330McpTool(name, args);
      throw new Error(`Unknown tool: "${name}". Call "tools/list" to inspect available tools.`);
  }
}

function makeResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function makeError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

let defaultCancelRegistryPromise = null;
const getCancelRegistry = ctx =>
  ctx?.cancellationRegistry
    ? Promise.resolve(ctx.cancellationRegistry)
    : (defaultCancelRegistryPromise ??= loadMetricIndexModule().then(mi => new mi.McpCancellationRegistry()));

/** Pure JSON-RPC 2.0 MCP handler supporting MCP 2024-11-05 progress streaming and cooperative cancellation. */
export async function handleMcpMessage(msg, transportCtx = null) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return makeError(null, -32600, 'Invalid Request: message must be a JSON object.');
  }
  const hasId = Object.hasOwn(msg, 'id') && msg.id !== undefined;
  const id = hasId ? msg.id : null;
  const method = msg.method;
  if (typeof method !== 'string' || method.length === 0) {
    return makeError(id, -32600, 'Invalid Request: missing string "method".');
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'notifications/cancelled') {
    const mi = await loadMetricIndexModule();
    const parsed = mi.parseMcpCancelledNotification(msg.params);
    if (parsed) (await getCancelRegistry(transportCtx)).cancel(parsed.requestId, parsed.reason);
    return null;
  }
  if (method.startsWith('notifications/') && !hasId) return null;

  switch (method) {
    case 'initialize': return makeResult(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
    case 'ping': return makeResult(id, {});
    case 'tools/list': return makeResult(id, { tools: MCP_TOOLS });
    case 'tools/call': {
      const params = msg.params;
      if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
        return makeResult(id, { content: [{ type: 'text', text: JSON.stringify({ error: 'Invalid tools/call params: "name" string is required.' }, null, 2) }], isError: true });
      }
      const sendNotification = typeof transportCtx?.sendNotification === 'function' ? transportCtx.sendNotification : null;
      const trackCancel = hasId && (typeof id === 'string' || typeof id === 'number');
      const needsProgress = params._meta !== undefined;
      let mi = null, registry = null, signal = null, progressToken = null;
      if (needsProgress || trackCancel) {
        mi = await loadMetricIndexModule();
        if (needsProgress) {
          try { progressToken = mi.extractMcpProgressToken(params); } catch (err) {
            return makeError(id, -32602, err instanceof Error ? err.message : String(err));
          }
        }
        if (trackCancel) {
          registry = await getCancelRegistry(transportCtx);
          signal = registry.register(id);
        }
      }
      let emittedCustomComplete = false;
      const onProgress = progressToken !== null && sendNotification && mi
        ? ev => {
            if (ev.total !== undefined && ev.progress >= ev.total) emittedCustomComplete = true;
            sendNotification(mi.formatMcpProgressNotification(progressToken, ev.progress, ev.total, ev.message));
          }
        : undefined;
      try {
        if (signal?.aborted) return makeError(id, mi.MCP_CANCELLED_ERROR_CODE, signal.reason || 'Request cancelled.');
        if (progressToken !== null && sendNotification && mi) sendNotification(mi.formatMcpProgressNotification(progressToken, 0, 1, `Starting ${params.name}`));
        const toolResult = await executeTool(params.name, params.arguments, { signal, onProgress });
        if (signal?.aborted) return makeError(id, mi.MCP_CANCELLED_ERROR_CODE, signal.reason || 'Request cancelled.');
        if (progressToken !== null && sendNotification && mi && !emittedCustomComplete) sendNotification(mi.formatMcpProgressNotification(progressToken, 1, 1, `Completed ${params.name}`));
        return makeResult(id, { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }], isError: false });
      } catch (err) {
        if (mi && (err instanceof mi.MetricSearchCancelledError || signal?.aborted)) {
          return makeError(id, mi.MCP_CANCELLED_ERROR_CODE, err instanceof Error ? err.message : 'Request cancelled.');
        }
        const message = err instanceof Error ? err.message : String(err);
        const code = err instanceof PathJailError ? err.code : undefined;
        return makeResult(id, { content: [{ type: 'text', text: JSON.stringify(code ? { error: message, code } : { error: message }, null, 2) }], isError: true });
      } finally {
        if (registry && trackCancel) registry.complete(id);
      }
    }
    default:
      return hasId ? makeError(id, -32601, `Method not found: ${method}`) : null;
  }
}

function writeFrame(response, mode, outputStream = process.stdout) {
  if (response === null || response === undefined) return;
  const payload = JSON.stringify(response);
  if (mode === 'content-length') {
    const byteLen = Buffer.byteLength(payload, 'utf8');
    outputStream.write(`Content-Length: ${byteLen}\r\n\r\n${payload}`);
  } else {
    outputStream.write(`${payload}\n`);
  }
}

export function attachStdioLoop(
  inputStream = process.stdin,
  outputStream = process.stdout,
  options = {},
) {
  const maxPending = Math.max(
    1,
    Math.floor(
      typeof options.maxPendingRequests === 'number' && Number.isFinite(options.maxPendingRequests)
        ? options.maxPendingRequests
        : DEFAULT_MAX_PENDING_REQUESTS,
    ),
  );
  const maxFrameBytes = Math.max(
    64,
    Math.floor(
      typeof options.maxFrameBytes === 'number' && Number.isFinite(options.maxFrameBytes)
        ? options.maxFrameBytes
        : MAX_RPC_FRAME_BYTES,
    ),
  );
  const resumeThreshold = Math.max(1, Math.floor(maxPending / 2));

  let chunks = [];
  let bufferedBytes = 0;
  let framingMode = 'ndjson';
  let chain = Promise.resolve();
  let pendingCount = 0;
  let paused = false;
  let ended = false;
  let expectedHeaderBytes = -1;
  let expectedBodyBytes = -1;
  let awaitingNdjsonNewline = false;
  let concatCount = 0;

  const collapseChunks = () => {
    if (chunks.length === 0) return Buffer.alloc(0);
    if (chunks.length === 1) return chunks[0];
    concatCount += 1;
    const merged = Buffer.concat(chunks, bufferedBytes);
    chunks = [merged];
    return merged;
  };

  const setRemaining = buf => {
    awaitingNdjsonNewline = false;
    if (buf.length === 0) {
      chunks = [];
      bufferedBytes = 0;
    } else {
      chunks = [buf];
      bufferedBytes = buf.length;
    }
  };

  const resetTransportBuffer = () => {
    chunks = [];
    bufferedBytes = 0;
    expectedHeaderBytes = -1;
    expectedBodyBytes = -1;
    awaitingNdjsonNewline = false;
  };

  const flushTrailingOnEof = () => {
    if (!ended || bufferedBytes === 0 || pendingCount >= maxPending) return;
    awaitingNdjsonNewline = false;
    const trailing = collapseChunks().toString('utf8').trim();
    if (trailing && !/^[A-Za-z0-9-]+\s*:/.test(trailing)) {
      enqueuePayload(trailing, framingMode);
    }
    chunks = [];
    bufferedBytes = 0;
  };

  const maybePause = () => {
    if (!paused && pendingCount >= maxPending) {
      paused = true;
      if (typeof inputStream.pause === 'function') {
        inputStream.pause();
      }
    }
  };

  const maybeResume = () => {
    if (paused && pendingCount < resumeThreshold) {
      paused = false;
      if (!ended && typeof inputStream.resume === 'function') {
        inputStream.resume();
      }
      drainBuffer();
      if (ended) flushTrailingOnEof();
    } else if (ended && bufferedBytes > 0 && pendingCount < maxPending) {
      drainBuffer();
      flushTrailingOnEof();
    }
  };

  let connCancelMod = null;
  let connCancelRegistry = null;
  let connCancelRegistryPromise = null;
  const getConnCancelRegistry = () => {
    if (connCancelRegistry) return Promise.resolve(connCancelRegistry);
    if (!connCancelRegistryPromise) {
      connCancelRegistryPromise = loadMetricIndexModule().then(m => {
        connCancelMod = m;
        connCancelRegistry = new m.McpCancellationRegistry();
        return connCancelRegistry;
      });
    }
    return connCancelRegistryPromise;
  };

  const enqueuePayload = (rawText, mode) => {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      pendingCount += 1;
      maybePause();
      chain = chain
        .then(() => { writeFrame(makeError(null, -32700, 'Parse error: invalid JSON payload.'), mode, outputStream); })
        .finally(() => { pendingCount -= 1; maybeResume(); });
      return;
    }
    // Deliver cooperative cancellation immediately without waiting behind an in-flight tool call.
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.method === 'notifications/cancelled') {
      if (connCancelMod && connCancelRegistry) {
        const c = connCancelMod.parseMcpCancelledNotification(parsed.params);
        if (c) connCancelRegistry.cancel(c.requestId, c.reason);
      } else {
        pendingCount += 1;
        maybePause();
        getConnCancelRegistry()
          .then(reg => handleMcpMessage(parsed, { cancellationRegistry: reg }))
          .catch(() => {})
          .finally(() => { pendingCount -= 1; maybeResume(); });
      }
      return;
    }
    pendingCount += 1;
    maybePause();
    chain = chain
      .then(async () => {
        const cancellationRegistry = await getConnCancelRegistry();
        const response = await handleMcpMessage(parsed, {
          sendNotification: frame => writeFrame(frame, mode, outputStream),
          cancellationRegistry,
        });
        writeFrame(response, mode, outputStream);
      })
      .catch(err => {
        const msg = err instanceof Error ? err.message : String(err);
        writeFrame(makeError(null, -32603, `Internal error: ${msg}`), mode, outputStream);
      })
      .finally(() => {
        pendingCount -= 1;
        maybeResume();
      });
  };

  const findHeaderSeparator = buf => {
    const crlfIdx = buf.indexOf('\r\n\r\n');
    const lfIdx = buf.indexOf('\n\n');
    if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
      return { index: crlfIdx, sepLen: 4 };
    }
    if (lfIdx !== -1) {
      return { index: lfIdx, sepLen: 2 };
    }
    return null;
  };

  const drainBuffer = () => {
    while (bufferedBytes > 0 && pendingCount < maxPending) {
      // Fast path when waiting for a known Content-Length body across many chunks:
      // avoid O(N^2) Buffer.concat until all expected body bytes have arrived.
      if (expectedBodyBytes >= 0 && bufferedBytes < expectedHeaderBytes + expectedBodyBytes) {
        return;
      }
      if (awaitingNdjsonNewline) {
        return;
      }

      let buffer = collapseChunks();
      // Skip leading CR/LF bytes between frames
      let offset = 0;
      while (offset < buffer.length && (buffer[offset] === 13 || buffer[offset] === 10)) {
        offset += 1;
      }
      if (offset > 0) {
        buffer = buffer.subarray(offset);
        setRemaining(buffer);
      }
      if (buffer.length === 0) break;

      const firstByte = buffer[0];
      const looksJsonStart = firstByte === 123 || firstByte === 91; // '{' or '['
      if (!looksJsonStart) {
        const probeLen = Math.min(MAX_HEADER_BYTES, buffer.length);
        const probe = buffer.subarray(0, probeLen).toString('latin1');
        const sep = findHeaderSeparator(buffer.subarray(0, Math.min(MAX_HEADER_BYTES + 4, buffer.length)));

        // Recognize RFC multi-header framing (e.g. X-Trace: 1\r\nContent-Length: 42\r\n\r\n)
        // or any incomplete/oversized colonless non-JSON prefix before the first line break arrives.
        const isHeaderBlock =
          /^[A-Za-z0-9-]+\s*:/.test(probe) ||
          (sep === null && !probe.includes('\n') && !/^\s*[\[{]/.test(probe));

        if (isHeaderBlock) {
          if (sep === null) {
            if (buffer.length > MAX_HEADER_BYTES) {
              resetTransportBuffer();
              writeFrame(makeError(null, -32600, 'Header block exceeds maximum size.'), 'content-length', outputStream);
              return;
            }
            return;
          }
          const headerBytes = buffer.subarray(0, sep.index);
          let hasIllegalHeaderByte = false;
          for (let i = 0; i < headerBytes.length; i++) {
            const b = headerBytes[i];
            if (b >= 0x80 || b === 0) {
              hasIllegalHeaderByte = true;
              break;
            }
            if (b === 13 && (i + 1 >= headerBytes.length || headerBytes[i + 1] !== 10)) {
              hasIllegalHeaderByte = true;
              break;
            }
          }
          if (hasIllegalHeaderByte) {
            resetTransportBuffer();
            writeFrame(
              makeError(null, -32600, 'Invalid request: malformed header bytes.'),
              'content-length',
              outputStream,
            );
            return;
          }
          const headerText = headerBytes.toString('latin1');
          const headerLines = headerText.split(/\r?\n/);
          const clValues = [];
          for (const hLine of headerLines) {
            if (hLine.length === 0 || /^\s/.test(hLine)) {
              resetTransportBuffer();
              writeFrame(
                makeError(null, -32600, 'Invalid request: malformed or folded header line.'),
                'content-length',
                outputStream,
              );
              return;
            }
            const colonIdx = hLine.indexOf(':');
            if (colonIdx <= 0) {
              resetTransportBuffer();
              writeFrame(
                makeError(null, -32600, 'Invalid request: malformed header syntax.'),
                'content-length',
                outputStream,
              );
              return;
            }
            const hName = hLine.slice(0, colonIdx);
            if (!/^[A-Za-z0-9-]+$/.test(hName)) {
              resetTransportBuffer();
              writeFrame(
                makeError(null, -32600, 'Invalid request: invalid header name.'),
                'content-length',
                outputStream,
              );
              return;
            }
            if (hName.toLowerCase() === 'content-length') {
              clValues.push(hLine.slice(colonIdx + 1).trim());
            }
          }
          if (clValues.length === 0) {
            resetTransportBuffer();
            writeFrame(makeError(null, -32700, 'Parse error: missing Content-Length header.'), 'content-length', outputStream);
            return;
          }
          if (clValues.length > 1) {
            resetTransportBuffer();
            writeFrame(
              makeError(null, -32600, 'Invalid request: duplicate Content-Length header.'),
              'content-length',
              outputStream,
            );
            return;
          }
          const rawLengthVal = clValues[0];
          if (!/^\d+$/.test(rawLengthVal)) {
            resetTransportBuffer();
            writeFrame(makeError(null, -32700, 'Parse error: malformed Content-Length header.'), 'content-length', outputStream);
            return;
          }
          const contentLength = Number(rawLengthVal);
          if (!Number.isInteger(contentLength) || contentLength < 0 || contentLength > maxFrameBytes) {
            resetTransportBuffer();
            writeFrame(makeError(null, -32600, 'Invalid Content-Length frame size.'), 'content-length', outputStream);
            return;
          }
          const bodyStart = sep.index + sep.sepLen;
          if (buffer.length < bodyStart + contentLength) {
            expectedHeaderBytes = bodyStart;
            expectedBodyBytes = contentLength;
            return;
          }
          const bodyText = buffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8');
          setRemaining(buffer.subarray(bodyStart + contentLength));
          expectedHeaderBytes = -1;
          expectedBodyBytes = -1;
          framingMode = 'content-length';
          enqueuePayload(bodyText, 'content-length');
          continue;
        }
      }

      // NDJSON line mode (strictly O(N) across arbitrary chunked input)
      const nlIdx = buffer.indexOf(10);
      if (nlIdx === -1) {
        if (buffer.length > maxFrameBytes) {
          resetTransportBuffer();
          writeFrame(makeError(null, -32600, 'Input buffer limit exceeded.'), 'ndjson', outputStream);
          return;
        }
        awaitingNdjsonNewline = true;
        return;
      }
      if (nlIdx > maxFrameBytes) {
        resetTransportBuffer();
        writeFrame(makeError(null, -32600, 'Input buffer limit exceeded.'), 'ndjson', outputStream);
        return;
      }
      const lineText = buffer.subarray(0, nlIdx).toString('utf8').replace(/\r$/, '').trim();
      setRemaining(buffer.subarray(nlIdx + 1));
      if (!lineText) continue;
      framingMode = 'ndjson';
      enqueuePayload(lineText, 'ndjson');
    }
  };

  inputStream.on('data', chunk => {
    const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    // Allow MAX_HEADER_BYTES + 4-byte separator overhead alongside a legal maxFrameBytes JSON-RPC body
    if (bufferedBytes + piece.length > maxFrameBytes + MAX_HEADER_BYTES + 4) {
      resetTransportBuffer();
      writeFrame(makeError(null, -32600, 'Input buffer limit exceeded.'), framingMode, outputStream);
      return;
    }
    if (piece.length > 0) {
      chunks.push(piece);
      bufferedBytes += piece.length;
    }
    if (awaitingNdjsonNewline) {
      if (piece.indexOf(10) === -1) {
        if (bufferedBytes > maxFrameBytes) {
          resetTransportBuffer();
          writeFrame(makeError(null, -32600, 'Input buffer limit exceeded.'), 'ndjson', outputStream);
        }
        return;
      }
      awaitingNdjsonNewline = false;
    }
    drainBuffer();
  });

  inputStream.on('end', () => {
    ended = true;
    awaitingNdjsonNewline = false;
    drainBuffer();
    flushTrailingOnEof();
  });

  return {
    getPendingCount: () => pendingCount,
    isPaused: () => paused,
    getConcatCount: () => concatCount,
    whenIdle: async () => {
      while (true) {
        const snapshot = chain;
        await snapshot;
        if (snapshot === chain && pendingCount === 0 && (!ended || bufferedBytes === 0)) break;
      }
    },
  };
}

function startStdioLoop() {
  attachStdioLoop(process.stdin, process.stdout);
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const invokedPath = path.resolve(process.argv[1]);
  if (selfPath === invokedPath) return true;
  try {
    return realpathSync(selfPath) === realpathSync(invokedPath);
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  startStdioLoop();
}
