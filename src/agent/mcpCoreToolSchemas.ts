/**
 * Pure TypeScript core + Studio 11-14 / Language Atlas / GenUI MCP tool JSON Schema registry.
 * Extracted from bin/g25-mcp.mjs to keep bin/ lean and modular while maintaining zero Node built-ins.
 */

import type { McpToolSpec } from './mcpFrontierRouter.js';
import {
  ADC_LIST,
  ALT_MODERN_ERA_LIST,
  ANCIENT_EPOCH_LIST,
  ATLAS_KIND_LIST,
  ATLAS_MODE_LIST,
  ATLAS_STEP_MODE_LIST,
  DEMO_PROFILE_LIST,
  EPOCH_LIST,
  FRAME_GROUP_BY_LIST,
  FRAME_SOURCE_LIST,
  FST_ESTIMATOR_LIST,
  GRANULARITY_LIST,
  HAPLO_GRANULARITY_LIST,
  MOBILITY_GROUP_BY_LIST,
  MOBILITY_SOURCE_LIST,
  MODERN_ERA_LIST,
  MTDNA_DIVERSITY_METRIC_LIST,
  MTDNA_MODE_LIST,
  PERIOD_LIST,
  PHYLOTREE_RANGE_LIST,
  PREHISTORIC_MODE_LIST,
  PREHISTORIC_REGION_LIST,
  PREHISTORIC_SLICE_LIST,
  REGION_LIST,
  RSID_DOMAIN_LIST,
  RSID_SORT_LIST,
  RSID_TIER_LIST,
  SCALE_MODE_LIST,
  SCOPE_LIST,
  TIMELINE_SLICE_LIST,
  TRAIT_CATEGORY_LIST,
} from './sharedEnums.js';

export interface CoreMcpSchemaContext {
  readonly fmtTotalCohorts: string;
  readonly fmtTotalIndivs: string;
  readonly fmtTotalModern: string;
  readonly presetIds: readonly string[];
  readonly traitMapIds: readonly string[];
  readonly genuiSourceList: readonly string[];
  readonly genuiFormatList: readonly string[];
  readonly genuiThemeList: readonly string[];
}

export const CORE_OHGE_LEGACY_ALIASES: readonly (readonly [string, string])[] = Object.freeze(
  ([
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
  ] as const).map(pair => Object.freeze(pair)),
);

export function buildCoreMcpTools(ctx: CoreMcpSchemaContext): readonly McpToolSpec[] {
  const FMT_TOTAL_COHORTS = ctx.fmtTotalCohorts;
  const FMT_TOTAL_INDIVS = ctx.fmtTotalIndivs;
  const FMT_TOTAL_MODERN = ctx.fmtTotalModern;
  const GENUI_SOURCE_LIST = ctx.genuiSourceList;
  const GENUI_FORMAT_LIST = ctx.genuiFormatList;
  const GENUI_THEME_LIST = ctx.genuiThemeList;
  const getPresetIds = (): string[] => [...ctx.presetIds];
  const getTraitMapIds = (): string[] => [...ctx.traitMapIds];

  return Object.freeze([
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
          description: 'Optional MapRegionId bounding box filter for the radiocarbon interval.',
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
  ]);
}
