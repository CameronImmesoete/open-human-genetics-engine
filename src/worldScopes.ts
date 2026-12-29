import type {
  AncientCohort,
  DualAffinityMeta,
  GranularityMode,
  GroupCatalogEntry,
  MapEpoch,
  ModelPresetId,
  ModernParentGroup,
  ModernPopulation,
  ModernSubgroup,
  PopulationLayerAvailability,
  PopulationLayerId,
  WorldScopeId,
  WorldScopeMeta,
} from './types.js';
import { MODERN_POPULATIONS } from './datasets.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import {
  classifyPopulationLayer as classifyPopulationLayerBase,
  POPULATION_LAYER_DEFINITIONS,
  POPULATION_LAYER_IDS,
  POPULATION_LAYER_METHODOLOGY_NOTE,
  resolveAvailablePopulationLayers,
  resolveSafePopulationLayer,
  type PopulationLayerClassifiable,
  type PopulationLayerDefinition,
} from './populationLayers.js';

/**
 * Dual-lineage metadata for the Migration Period Gallic & Gallo-Roman parent group.
 * Explains that Gallo-Romance populations bridge Continental Gallic (La Tene Celtic)
 * and Italic Roman gene pools across Gaul, Wallonia, and Western Switzerland.
 */
export const GALLO_ROMAN_DUAL_AFFINITY: DualAffinityMeta = {
  parentGroup: 'Gallic & Gallo-Roman',
  subgroups: [
    'Northern Gallic & Gallo-Roman',
    'Southern Gallo-Romance (Narbonensis / Aquitania)',
  ],
  secondaryAffinity: 'Italic Roman',
  note: 'Gallo-Romance populations of Late Antiquity and the Migration Period bridge Continental Gallic (La Tene Celtic) ancestry and Italic Roman Mediterranean gene flow across Gaul, Wallonia, and Western Switzerland.',
} as const;

/** Lookup table of parent groups with explicit dual-lineage interpretive metadata. */
export const GROUP_DUAL_AFFINITIES: Readonly<Record<string, DualAffinityMeta>> = {
  'Gallic & Gallo-Roman': GALLO_ROMAN_DUAL_AFFINITY,
} as const;

export const EARLY_SLAVIC_SUBGROUP_METHODOLOGY_NOTE =
  'Unadmixed 6th-century Early Slavic founders across the Venethi (Vistula-Elbe), Antes (Dnieper-Dniester / Middle Volga), and Sclaveni (Danube-Carpathian-Balkan) horizons were genetically close (pairwise G25 d ~ 0.021 to 0.042) and diverge primarily by regional geography, archaeological horizon, and local substrate absorption. Parent group Slavic sums all three subgroups cleanly.';

export const NON_TERRITORIAL_DIASPORA_SUBGROUPS: ReadonlySet<string> = new Set([
  'Jewish Diaspora',
  'Levantine & Jewish Diaspora', // m60-allow: legacy fallback alias
  'Romani (European Diaspora)',
  'Medieval Ashkenazi & Sephardic',
]);

const DIASPORA_DISPLAY_RE =
  /\b(?:ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|bukharian[_ ]?jew|cochin[_ ]?jew|mountain[_ ]?jew|bene[_ ]?ephraim|jewish|romani|sinti|kalderash|parsi|christianorjewish|pogrom)\b|\bxmod_roma_/i;

const EXOTIC_OUTLIER_IDS: ReadonlySet<string> = new Set([
  'a17_iro_eu_964',
  'a17_cop_eu_1435',
  'x_cop_italy_sardinia_ca_north_african_profile',
  'x_iro_spain_andalusia_ia_punic_roman_republic_2',
  'x_mig_germany_late_antiquity_early_medieval_t_8',
  'x_mig_croatia_late_antiquity_sisak_east_med_wester',
]);

export function isMinorityDiasporaEnclave(item: {
  readonly id: string;
  readonly display: string;
  readonly subgroup?: string;
  readonly country?: string;
  readonly lon: number;
  readonly lat: number;
  readonly isDemographicComposite?: boolean;
}): boolean {
  if (item.isDemographicComposite) return false;
  if (item.subgroup && NON_TERRITORIAL_DIASPORA_SUBGROUPS.has(item.subgroup)) return true;
  if (EXOTIC_OUTLIER_IDS.has(item.id) || DIASPORA_DISPLAY_RE.test(`${item.id} ${item.display}`)) return true;
  if (item.subgroup === 'Sino-Muslim (Hui & Dungan)' && (item.lon < 101 || item.lon > 107.5 || item.lat < 34.8 || item.lat > 39.5)) {
    return true;
  }
  return (
    (item.id === 'xmod_afrikaner' && item.lat < 0) ||
    (item.country === 'Turkey' && item.subgroup === 'Hellenic (Greek & Aegean)') ||
    (item.country === 'North Macedonia' && item.subgroup === 'Albanian')
  );
}

/** Inclusive scholarly alias for `isMinorityDiasporaEnclave` (retaining legacy export compatibly). */
export const isTransRegionalCommunity = isMinorityDiasporaEnclave;

export {
  POPULATION_LAYER_DEFINITIONS,
  POPULATION_LAYER_IDS,
  POPULATION_LAYER_METHODOLOGY_NOTE,
  resolveSafePopulationLayer,
  type PopulationLayerClassifiable,
  type PopulationLayerDefinition,
};

/** Classify any modern population or ancient cohort into its dedicated `PopulationLayerId`. */
export function classifyPopulationLayer(item: PopulationLayerClassifiable): PopulationLayerId {
  return classifyPopulationLayerBase(item, isPost1492ColonialOrAdmixed);
}

/**
 * Return available Population Layers for an epoch and world scope, omitting 0-count layers
 * and assigning `renderMode: 'kriging'` when `sampleCount >= 4` or `'network-pins'` when `< 4`.
 */
export function getAvailablePopulationLayers(
  epoch: MapEpoch,
  worldScope: WorldScopeId = 'europe',
  pools: {
    readonly populations?: readonly ModernPopulation[];
    readonly cohorts?: readonly AncientCohort[];
    readonly extraModern?: readonly ModernPopulation[];
    readonly extraAncient?: readonly AncientCohort[];
  } = {},
): readonly PopulationLayerAvailability[] {
  return resolveAvailablePopulationLayers(epoch, worldScope, {
    ...pools,
    isPost1492Fn: isPost1492ColonialOrAdmixed,
    isRegionalExcluded: item => isMinorityDiasporaEnclave(item),
  });
}

const WORLD_SCOPES_MAX_INFLATED_BYTES = 20480 as const;
const WORLD_SCOPES_Z64 = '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';
interface WorldScopesBundle {
  readonly po: readonly ModernParentGroup[];
  readonly sp: Readonly<Record<ModernSubgroup, ModernParentGroup>>;
  readonly ps: Readonly<Record<ModernParentGroup, Exclude<WorldScopeId, 'global'>>>;
  readonly ws: readonly WorldScopeMeta[];
  readonly pr: Readonly<Record<string, Exclude<WorldScopeId, 'global'>>>;
  readonly pe: Readonly<Record<WorldScopeId, readonly Exclude<WorldScopeId, 'global'>[]>>;
}
const WORLD_SCOPES_BUNDLE: WorldScopesBundle = JSON.parse(
  decodeUtf8Bytes(inflateRawBase64(WORLD_SCOPES_Z64, WORLD_SCOPES_MAX_INFLATED_BYTES)),
) as WorldScopesBundle;

/** Canonical ordered list of all strict closed-union modern parent groups. */
export const MODERN_PARENT_GROUP_ORDER: readonly ModernParentGroup[] = WORLD_SCOPES_BUNDLE.po;

/** Canonical mapping from every strict closed-union ModernSubgroup to its parent group. */
export const MODERN_SUBGROUP_TO_PARENT: Readonly<Record<ModernSubgroup, ModernParentGroup>> =
  WORLD_SCOPES_BUNDLE.sp;

/** Canonical ordered list of all strict closed-union modern subgroups. */
export const MODERN_SUBGROUP_ORDER: readonly ModernSubgroup[] = Object.keys(
  MODERN_SUBGROUP_TO_PARENT,
) as readonly ModernSubgroup[];

/** Canonical mapping from every strict closed-union ModernParentGroup to its primary WorldScopeId. */
export const MODERN_PARENT_TO_SCOPE: Readonly<Record<ModernParentGroup, Exclude<WorldScopeId, 'global'>>> =
  WORLD_SCOPES_BUNDLE.ps;

/** Ordered metadata for all 8 first-class World Scopes (7 world regions + Global). */
export const WORLD_SCOPES: readonly WorldScopeMeta[] = WORLD_SCOPES_BUNDLE.ws;

/** Fast own-property lookup map from WorldScopeId to WorldScopeMeta. */
export const WORLD_SCOPE_BY_ID: Readonly<Record<WorldScopeId, WorldScopeMeta>> = Object.fromEntries(
  WORLD_SCOPES.map(s => [s.id, s]),
) as Readonly<Record<WorldScopeId, WorldScopeMeta>>;

/** Safe WorldScopeId lookup with fail-closed fallback to Europe. */
export function getWorldScope(id: string): WorldScopeMeta {
  return Object.hasOwn(WORLD_SCOPE_BY_ID, id)
    ? WORLD_SCOPE_BY_ID[id as WorldScopeId]
    : WORLD_SCOPE_BY_ID.europe;
}

/** Resolve the canonical ModelPresetId for a given ancient epoch within a WorldScopeId. */
export function epochToPresetIdForScope(
  epoch: Exclude<MapEpoch, 'modern'>,
  worldScope: WorldScopeId = 'europe',
): ModelPresetId {
  const meta = getWorldScope(worldScope);
  return meta.epochPresetIds[epoch] ?? meta.defaultPresetId;
}

/** Infer the canonical primary WorldScopeId of any ModernPopulation. */
export function inferModernWorldScope(pop: ModernPopulation): Exclude<WorldScopeId, 'global'> {
  if (pop.worldScope && pop.worldScope !== 'global') return pop.worldScope;
  return Object.hasOwn(MODERN_PARENT_TO_SCOPE, pop.macroGroup)
    ? MODERN_PARENT_TO_SCOPE[pop.macroGroup]
    : 'europe';
}

const PRESET_TO_SCOPE: Readonly<Record<string, Exclude<WorldScopeId, 'global'>>> = WORLD_SCOPES_BUNDLE.pr;

/** Infer the canonical primary WorldScopeId of any AncientCohort. */
export function inferAncientWorldScope(cohort: AncientCohort): Exclude<WorldScopeId, 'global'> {
  if (cohort.worldScope && cohort.worldScope !== 'global') return cohort.worldScope;
  for (let i = 0; i < cohort.models.length; i++) {
    const pid = cohort.models[i];
    if (Object.hasOwn(PRESET_TO_SCOPE, pid)) return PRESET_TO_SCOPE[pid];
  }
  const pg = cohort.parentGroup.toLowerCase();
  if (pg.includes('south asian') || pg.includes('indus') || pg.includes('swat') || pg.includes('bmac')) {
    return 'south_asia';
  }
  if (pg.includes('east & central') || pg.includes('yellow river') || pg.includes('han') || pg.includes('steppe') || pg.includes('siber')) {
    return 'east_asia';
  }
  if (pg.includes('oceanian') || pg.includes('sea') || pg.includes('lapita')) {
    return 'southeast_asia';
  }
  if (pg.includes('west asian') || pg.includes('levant') || pg.includes('iran') || pg.includes('caucas') || pg.includes('north african')) {
    return 'mena';
  }
  if (pg.includes('african') || pg.includes('sub-saharan') || pg.includes('bantu') || pg.includes('forager') || pg.includes('pastoralist')) { // m60-allow: inbound legacy scope matcher
    return 'sub_saharan_africa';
  }
  if (pg.includes('america') || pg.includes('andean') || pg.includes('mesoamerican')) {
    return 'americas';
  }
  return 'europe';
}

/**
 * Adjacent geographic and genetic periphery scopes for each regional WorldScopeId.
 * Enables opt-in periphery options across all map modes (for example Egyptian & Coptic,
 * Maghrebi, Levantine, Anatolian, and Caucasian on Europe; Mediterranean Europe, Indus,
 * and Horn of Africa on MENA) without cluttering native regional defaults.
 */
export const WORLD_SCOPE_PERIPHERIES: Readonly<
  Record<WorldScopeId, readonly Exclude<WorldScopeId, 'global'>[]>
> = WORLD_SCOPES_BUNDLE.pe;

/** Return adjacent periphery regional scopes for a WorldScopeId. */
export function getPeripheryScopes(
  scope: WorldScopeId,
): readonly Exclude<WorldScopeId, 'global'>[] {
  return Object.hasOwn(WORLD_SCOPE_PERIPHERIES, scope) ? WORLD_SCOPE_PERIPHERIES[scope] : [];
}

/** Return the target scope combined with its adjacent periphery scopes. */
export function getScopeWithPeriphery(
  scope: WorldScopeId,
): readonly Exclude<WorldScopeId, 'global'>[] {
  if (scope === 'global') {
    return ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
  }
  return [scope, ...getPeripheryScopes(scope)];
}

const ADMIXED_AADR_AMERICAS_IDS: ReadonlySet<string> = new Set([
  'm17_united_states_am_114',
  'm17_united_states_am_115',
  'm17_greenland_am_105',
  'm17_greenland_am_104',
  'm17_greenland_am_103',
  'm17_greenland_am_102',
  'm17_greenland_am_101',
]);

const ADMIXED_AADR_AMERICAS_RAWKEY_RE = /^(?:Greenlander_(?:East|West)|Tlingit)(?:$|_)/i;

const POST_1492_COLONIAL_NAME_RE = new RegExp(
  [
    '\\b(?:',
    'anglo[-_ ]?(?:american|canadian|australian|new[-_ ]?zealand\\w*)',
    '|white[-_ ]?(?:american|canadian|australian|south[-_ ]?african)',
    '|euro[-_ ]?(?:american|canadian|argentin\\w*|brazil\\w*|chile\\w*|mexic\\w*|colombi\\w*|uruguay\\w*|mestizo|australian|new[-_ ]?zealand\\w*)',
    '|(?:german|italo|luso|japanese)[-_ ]?brazil\\w*',
    '|(?:irish|french|scottish)[-_ ]?(?:american|canadian)',
    '|quebec(?:ois)?|acadian|cajun|pakeha|afrikaner|boer|colonial',
    '|african[-_ ]?american|afro[-_ ]?(?:american|brazil\\w*|puerto[-_ ]?ric\\w*|barbad\\w*|haiti\\w*|jamaic\\w*|caribbean|colombi\\w*|cuban|peruv\\w*|mexic\\w*|venezuel\\w*)',
    '|indo[-_ ]?(?:trinidad\\w*|guyan\\w*|surinam\\w*|caribbean|fiji\\w*|mauriti\\w*)',
    '|mestizo|mulatto|creole|metis|pardo|branco|blanco|puerto[-_ ]?rican',
    '|cape[-_ ]?coloured|coloured|baster',
    ')\\b',
  ].join(''),
  'i',
);

const NEW_WORLD_POST1492_MIXED_RE =
  /\((?:[^)]*(?:european|ssa|latin[-_ ]?american|coloured|metis|amarelo)[^)]*mixed)\)|(?:european|latin[-_ ]?american|coloured|metis)[-_ ]mixed/i;

const OCEANIAN_POST1492_MIXED_RE =
  /\((?:[^)]*(?:east[-_ ]?asian|japanese)[^)]*mixed)\)|(?:east[-_ ]?asian|japanese)[-_ ]mixed/i;

function isAlternativeModernEraEntry(pop: ModernPopulation): boolean {
  const rec = pop as {
    readonly isDemographicComposite?: boolean;
    readonly isConstituentStratum?: boolean;
  };
  return rec.isDemographicComposite === true || rec.isConstituentStratum === true;
}

/**
 * Return true when a modern population represents post-1492 colonial, settler, diaspora,
 * or post-colonial admixed demographics rather than a pre-colonial Indigenous cohort.
 * Alternative modern demographic composites (`modern_1900`, `modern_2026`) return false
 * so census-weighted modern era views retain full post-1492 demographics.
 */
export function isPost1492ColonialOrAdmixed(pop: ModernPopulation): boolean {
  if (isAlternativeModernEraEntry(pop)) return false;
  if (
    pop.macroGroup === 'Americas Post-1492 Admixed' ||
    pop.subgroup === 'Americas Post-1492 Admixed'
  ) {
    return true;
  }
  if (ADMIXED_AADR_AMERICAS_IDS.has(pop.id)) return true;
  if (pop.id.startsWith('m17_') && ADMIXED_AADR_AMERICAS_RAWKEY_RE.test(pop.rawKey)) return true;
  const hay = `${pop.id} ${pop.rawKey} ${pop.display}`;
  if (POST_1492_COLONIAL_NAME_RE.test(hay)) return true;
  if (pop.macroGroup === 'Oceanian & Papuan' && OCEANIAN_POST1492_MIXED_RE.test(hay)) {
    return true;
  }
  const scope = inferModernWorldScope(pop);
  const inColonialZone =
    scope === 'americas' ||
    scope === 'southeast_asia' ||
    scope === 'sub_saharan_africa' ||
    pop.lon < -30;
  if (inColonialZone && NEW_WORLD_POST1492_MIXED_RE.test(hay)) return true;
  return false;
}

/**
 * Filter a ModernPopulation array down to Indigenous / Classical populations by removing
 * post-1492 colonial, settler, and admixed demographics.
 * Automatically preserves the full input array whenever `modern_1900` or `modern_2026`
 * demographic composites (`isDemographicComposite: true`) are active.
 */
export function filterIndigenousModernPopulations(
  pops: readonly ModernPopulation[],
): readonly ModernPopulation[] {
  for (let i = 0; i < pops.length; i++) {
    if (isAlternativeModernEraEntry(pops[i])) {
      return pops;
    }
  }
  return pops.filter(p => !isPost1492ColonialOrAdmixed(p));
}

const NON_MENA_COHORT_ID_PREFIX_RE = /^(?:eas|sas|sea|eu|amr|ssa)_/i;

/**
 * Return true when a cohort or modern population belongs to a non-MENA worldScope
 * and must be excluded from MENA-only (`worldScope === 'mena' && !includePeriphery`)
 * map surfaces.
 */
export function isExcludedNonMenaCohort(item: {
  readonly id: string;
  readonly worldScope?: WorldScopeId;
}): boolean {
  if (item.worldScope !== undefined && item.worldScope !== 'mena') {
    return true;
  }
  if (item.worldScope === undefined && NON_MENA_COHORT_ID_PREFIX_RE.test(item.id)) {
    return true;
  }
  return false;
}

/** Filter ModernPopulation entries to a selected WorldScopeId (`'global'` returns all). */
export function filterModernByScope(
  pops: readonly ModernPopulation[],
  scope: WorldScopeId,
  includePeriphery = false,
): readonly ModernPopulation[] {
  if (scope === 'global') return pops;
  if (!includePeriphery) {
    return pops.filter(p => inferModernWorldScope(p) === scope);
  }
  const allowed = new Set<string>(getScopeWithPeriphery(scope));
  return pops.filter(p => allowed.has(inferModernWorldScope(p)));
}

/** Filter AncientCohort entries to a selected WorldScopeId (`'global'` returns all). */
export function filterAncientByScope(
  cohorts: readonly AncientCohort[],
  scope: WorldScopeId,
  includePeriphery = false,
): readonly AncientCohort[] {
  if (scope === 'global') return cohorts;
  const activeScopes = includePeriphery ? getScopeWithPeriphery(scope) : [scope];
  const scopeSet = new Set<string>(activeScopes);
  const presetSet = new Set<string>();
  for (let i = 0; i < activeScopes.length; i++) {
    const meta = getWorldScope(activeScopes[i]);
    for (let j = 0; j < meta.presetIds.length; j++) {
      presetSet.add(meta.presetIds[j]);
    }
  }
  return cohorts.filter(
    c => scopeSet.has(inferAncientWorldScope(c)) || c.models.some(m => presetSet.has(m)),
  );
}

/**
 * List distinct closed-union modern groups (`parent`: ModernParentGroup or `subgroup`: ModernSubgroup)
 * with population and sample counts, optionally filtered to a WorldScopeId and canonically ordered.
 * Also accepts a legacy single-argument population array for backwards compatibility.
 */
export function listModernGroups(
  granularity?: GranularityMode,
  populations?: readonly ModernPopulation[],
  worldScope?: WorldScopeId,
  includePeriphery?: boolean,
): readonly GroupCatalogEntry[];
export function listModernGroups(
  populations: readonly ModernPopulation[],
): readonly GroupCatalogEntry[];
export function listModernGroups(
  granularityOrPops: GranularityMode | readonly ModernPopulation[] = 'parent',
  populations: readonly ModernPopulation[] = MODERN_POPULATIONS,
  worldScope: WorldScopeId = 'global',
  includePeriphery = false,
): readonly GroupCatalogEntry[] {
  const isLegacyArray = Array.isArray(granularityOrPops);
  const granularity: GranularityMode = isLegacyArray
    ? 'parent'
    : (granularityOrPops as GranularityMode);
  const rawPops = isLegacyArray
    ? (granularityOrPops as readonly ModernPopulation[])
    : populations;
  const eraPops = filterIndigenousModernPopulations(rawPops);
  const scopedPops =
    worldScope === 'global'
      ? eraPops
      : filterModernByScope(eraPops, worldScope, includePeriphery);

  const byGroup = new Map<string, { parentGroup: string; cohortCount: number; sampleCount: number }>();
  for (let i = 0; i < scopedPops.length; i++) {
    const m = scopedPops[i];
    const group = granularity === 'subgroup' ? (m.subgroup ?? m.macroGroup) : m.macroGroup;
    const prev = byGroup.get(group);
    const nVal = m.n ?? 1;
    if (prev) {
      prev.cohortCount += 1;
      prev.sampleCount += nVal;
    } else {
      byGroup.set(group, { parentGroup: m.macroGroup, cohortCount: 1, sampleCount: nVal });
    }
  }

  const order: readonly string[] =
    granularity === 'parent'
      ? getWorldScope(worldScope).modernParentOrder
      : MODERN_SUBGROUP_ORDER;

  const out: GroupCatalogEntry[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < order.length; i++) {
    const name = order[i];
    const stats = byGroup.get(name);
    if (stats && !seen.has(name)) {
      seen.add(name);
      out.push({
        group: name,
        parentGroup: stats.parentGroup,
        cohortCount: stats.cohortCount,
        sampleCount: stats.sampleCount,
      });
    }
  }
  for (const [group, stats] of byGroup.entries()) {
    if (!seen.has(group)) {
      seen.add(group);
      out.push({
        group,
        parentGroup: stats.parentGroup,
        cohortCount: stats.cohortCount,
        sampleCount: stats.sampleCount,
      });
    }
  }
  return out;
}
