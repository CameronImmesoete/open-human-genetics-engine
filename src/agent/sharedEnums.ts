/**
 * Shared domain enum lists and allowlist Sets for the CLI and MCP agent interfaces.
 * 100% pure TypeScript with zero runtime dependencies and zero Node built-ins.
 */

export const EPOCH_LIST: readonly string[] = Object.freeze([
  'modern',
  'medieval',
  'migration',
  'iron_age',
  'copper_bronze',
]);

export const MODERN_ERA_LIST: readonly string[] = Object.freeze([
  'indigenous',
  'modern_1900',
  'modern_2026',
]);

export const ALT_MODERN_ERA_LIST: readonly string[] = Object.freeze([
  'modern_1900',
  'modern_2026',
]);

export const ANCIENT_EPOCH_LIST: readonly string[] = Object.freeze([
  'medieval',
  'migration',
  'iron_age',
  'copper_bronze',
]);

export const SCOPE_LIST: readonly string[] = Object.freeze([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'global',
]);

export const REGION_LIST: readonly string[] = Object.freeze([
  'europe',
  'mediterranean',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
  'world',
]);

export const PREHISTORIC_REGION_LIST: readonly string[] = Object.freeze([...REGION_LIST, 'eurasia']);

export const PREHISTORIC_SLICE_LIST: readonly string[] = Object.freeze([
  'S1_early_neolithic',
  'S1b_middle_neolithic',
  'S2_late_neolithic_copper',
  'S3_early_bronze',
  'S4_middle_bronze',
  'S5_late_bronze',
]);

export const TIMELINE_SLICE_LIST: readonly string[] = Object.freeze([
  ...PREHISTORIC_SLICE_LIST,
  'iron_age',
  'migration',
  'medieval',
  'modern',
]);

export const GRANULARITY_LIST: readonly string[] = Object.freeze(['parent', 'subgroup']);
export const HAPLO_GRANULARITY_LIST: readonly string[] = Object.freeze(['macro', 'subclade', 'ancestral']);
export const ADC_LIST: readonly number[] = Object.freeze([0, 0.25, 0.5, 1, 2]);
export const PERIOD_LIST: readonly string[] = Object.freeze(['all', 'modern', 'ancient']);

export const DEMO_PROFILE_LIST: readonly string[] = Object.freeze([
  'nw_european_m223',
  'balkan_ev13',
  'admixed_eur_eas',
  'admixed_eur_afr',
]);

export const TRAIT_CATEGORY_LIST: readonly string[] = Object.freeze([
  'physical',
  'nutrition_fitness',
  'sleep_neuro',
  'pharmacogenomics',
  'health_awareness',
]);

export const ATLAS_MODE_LIST: readonly string[] = Object.freeze([
  'migration_atlas',
  'hybrid_territory',
  'rgb_blend',
  'predominant_ydna',
  'predominant_mtdna',
]);

export const ATLAS_KIND_LIST: readonly string[] = Object.freeze(['autosomal', 'ydna', 'mtdna']);
export const ATLAS_STEP_MODE_LIST: readonly string[] = Object.freeze(['full_chain', 'single_step']);

export const MTDNA_MODE_LIST: readonly string[] = Object.freeze([
  'haplogroups',
  'subclades',
  'diversity',
  'era_shift',
  'dominance',
  'sex_bias',
]);

export const MTDNA_DIVERSITY_METRIC_LIST: readonly string[] = Object.freeze(['nei', 'shannon']);

export const PREHISTORIC_MODE_LIST: readonly string[] = Object.freeze([
  'manifest',
  'horizon_table',
  'support_mask',
  'contact_grid',
  'lineage_vectors',
  'full_timeline',
]);

export const RSID_DOMAIN_LIST: readonly string[] = Object.freeze([
  'all',
  'pharmacogenomics',
  'nutrigenomics_metabolism',
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'ancient_selection',
  'athletics_circadian_sleep',
  'immune_hla_longevity',
  'array_qc_diagnostics',
]);

export const RSID_TIER_LIST: readonly string[] = Object.freeze(['all', 'Tier A', 'Tier B', 'Tier C']);
export const RSID_SORT_LIST: readonly string[] = Object.freeze([
  'notable_first',
  'evidence_tier',
  'chrom_pos',
  'gene_alpha',
]);

export const SCALE_MODE_LIST: readonly string[] = Object.freeze([
  'none',
  'unit_sum',
  'sqrt_eval',
  'unit_sum_rms_normalized',
]);

export const FRAME_SOURCE_LIST: readonly string[] = Object.freeze(['prehistoric', 'ancient', 'modern']);
export const FRAME_GROUP_BY_LIST: readonly string[] = Object.freeze(['horizon', 'parentGroup', 'subgroup', 'country']);
export const MOBILITY_SOURCE_LIST: readonly string[] = Object.freeze(['prehistoric', 'corpus']);
export const MOBILITY_GROUP_BY_LIST: readonly string[] = Object.freeze(['slice', 'horizon']);
export const FST_ESTIMATOR_LIST: readonly string[] = Object.freeze(['weir_cockerham', 'hudson']);
export const PHYLOTREE_RANGE_LIST: readonly string[] = Object.freeze(['full', 'hvr1', 'hvr1_hvr2']);

export const M64_MODE_LIST: readonly string[] = Object.freeze(['manifest', 'shard', 'citations']);
export const M64_TRACK_LIST: readonly string[] = Object.freeze(['track_a', 'track_b']);
export const M64_EPOCH_LIST: readonly string[] = Object.freeze([
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
  'modern',
]);
export const M64_SCOPE_LIST: readonly string[] = Object.freeze([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
]);

export const VALID_EPOCHS: ReadonlySet<string> = new Set(EPOCH_LIST);
export const VALID_ANCIENT_EPOCHS: ReadonlySet<string> = new Set(ANCIENT_EPOCH_LIST);
export const VALID_SCALE_MODES: ReadonlySet<string> = new Set(SCALE_MODE_LIST);
export const VALID_FRAME_SOURCES: ReadonlySet<string> = new Set(FRAME_SOURCE_LIST);
export const VALID_FRAME_GROUP_BY: ReadonlySet<string> = new Set(FRAME_GROUP_BY_LIST);
export const VALID_MOBILITY_SOURCES: ReadonlySet<string> = new Set(MOBILITY_SOURCE_LIST);
export const VALID_MOBILITY_GROUP_BY: ReadonlySet<string> = new Set(MOBILITY_GROUP_BY_LIST);
export const VALID_FST_ESTIMATORS: ReadonlySet<string> = new Set(FST_ESTIMATOR_LIST);
export const VALID_PHYLOTREE_RANGES: ReadonlySet<string> = new Set(PHYLOTREE_RANGE_LIST);
export const VALID_MODERN_ERAS: ReadonlySet<string> = new Set(MODERN_ERA_LIST);
export const VALID_ALT_MODERN_ERAS: ReadonlySet<string> = new Set(ALT_MODERN_ERA_LIST);
export const VALID_SCOPES: ReadonlySet<string> = new Set(SCOPE_LIST);
export const VALID_REGIONS: ReadonlySet<string> = new Set(REGION_LIST);
export const VALID_PREHISTORIC_REGIONS: ReadonlySet<string> = new Set(PREHISTORIC_REGION_LIST);
export const VALID_PREHISTORIC_SLICES: ReadonlySet<string> = new Set(PREHISTORIC_SLICE_LIST);
export const VALID_TIMELINE_SLICES: ReadonlySet<string> = new Set(TIMELINE_SLICE_LIST);
export const VALID_GRANULARITIES: ReadonlySet<string> = new Set(GRANULARITY_LIST);
export const VALID_HAPLO_GRANULARITIES: ReadonlySet<string> = new Set(HAPLO_GRANULARITY_LIST);
export const VALID_ADC: ReadonlySet<number> = new Set(ADC_LIST);
export const VALID_PERIODS: ReadonlySet<string> = new Set(PERIOD_LIST);
export const VALID_DEMO_PROFILES: ReadonlySet<string> = new Set(DEMO_PROFILE_LIST);
export const VALID_TRAIT_CATEGORIES: ReadonlySet<string> = new Set(TRAIT_CATEGORY_LIST);
export const VALID_ATLAS_MODES: ReadonlySet<string> = new Set(ATLAS_MODE_LIST);
export const VALID_ATLAS_KINDS: ReadonlySet<string> = new Set(ATLAS_KIND_LIST);
export const VALID_ATLAS_STEP_MODES: ReadonlySet<string> = new Set(ATLAS_STEP_MODE_LIST);
export const VALID_MTDNA_MODES: ReadonlySet<string> = new Set(MTDNA_MODE_LIST);
export const VALID_MTDNA_DIVERSITY_METRICS: ReadonlySet<string> = new Set(MTDNA_DIVERSITY_METRIC_LIST);
export const VALID_PREHISTORIC_MODES: ReadonlySet<string> = new Set(PREHISTORIC_MODE_LIST);
export const VALID_RSID_DOMAINS: ReadonlySet<string> = new Set(RSID_DOMAIN_LIST);
export const VALID_RSID_TIERS: ReadonlySet<string> = new Set(RSID_TIER_LIST);
export const VALID_RSID_SORTS: ReadonlySet<string> = new Set(RSID_SORT_LIST);
export const VALID_M64_MODES: ReadonlySet<string> = new Set(M64_MODE_LIST);
export const VALID_M64_TRACKS: ReadonlySet<string> = new Set(M64_TRACK_LIST);
export const VALID_M64_EPOCHS: ReadonlySet<string> = new Set(M64_EPOCH_LIST);
export const VALID_M64_SCOPES: ReadonlySet<string> = new Set(M64_SCOPE_LIST);

/** Exact pure-ES2022 UTF-8 byte length for a JS string (surrogate-pair safe, zero DOM/Node globals). */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

