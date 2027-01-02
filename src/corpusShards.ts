import type {
  AncientCohort,
  CorpusShardManifest,
  ExtendedCorpusStats,
  MapEpoch,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardData,
  RegionShardStats,
  WorldScopeId,
} from './types.js';

/**
 * Lightweight static shard manifest and dynamic regional/epoch shard loader (open-human-genetics-engine/corpusShards).
 * Contains zero coordinate vectors so UIs and CLIs can inspect per-region counts before loading a shard.
 * Europe is sub-sharded into 5 lean epoch shards, and MENA, South Asia, and East Asia are sub-sharded
 * into lean Ancient and Modern slices so loadRegionShard(scope, epoch) fetches only the needed chunk.
 */

export const CORPUS_SHARD_MANIFEST: CorpusShardManifest = {"version":"4.17.0","aadrRelease":"v66.p1 (10.7910/DVN/FFIDCW) + Poseidon 2023-2026 + Audited Wave 5A+5B+5C Studies (RFC 1951 Deflate Shards)","regions":{"europe":{"scope":"europe","exportSubpath":"./shardEurope","epochSubpaths":{"copper_bronze":"./shardEuropeCopperBronze","iron_age":"./shardEuropeIronAge","migration":"./shardEuropeMigration","medieval":"./shardEuropeMedieval","modern":"./shardEuropeModern"},"coreModernCount":137,"shardModernCount":843,"totalModernCount":980,"coreAncientCount":337,"shardAncientCount":4534,"totalAncientCount":4871,"totalCount":5851,"shardIndividuals":19117,"totalIndividuals":27027,"yDnaEnrichedAncientCount":1507,"yDnaEnrichedModernCount":172,"byEpoch":{"copper_bronze":1611,"iron_age":1058,"migration":957,"medieval":908,"modern":843},"totalByEpoch":{"copper_bronze":1670,"iron_age":1174,"migration":1053,"medieval":974,"modern":980}},"mena":{"scope":"mena","exportSubpath":"./shardMena","sliceSubpaths":{"ancient":"./shardMenaAncient","modern":"./shardMenaModern"},"epochSubpaths":{"copper_bronze":"./shardMenaAncient","iron_age":"./shardMenaAncient","migration":"./shardMenaAncient","medieval":"./shardMenaAncient","modern":"./shardMenaModern"},"coreModernCount":20,"shardModernCount":942,"totalModernCount":962,"coreAncientCount":50,"shardAncientCount":738,"totalAncientCount":788,"totalCount":1750,"shardIndividuals":11032,"totalIndividuals":12276,"yDnaEnrichedAncientCount":251,"yDnaEnrichedModernCount":26,"byEpoch":{"copper_bronze":402,"iron_age":189,"migration":87,"medieval":60,"modern":942},"totalByEpoch":{"copper_bronze":416,"iron_age":202,"migration":99,"medieval":71,"modern":962}},"south_asia":{"scope":"south_asia","exportSubpath":"./shardSouthAsia","sliceSubpaths":{"ancient":"./shardSouthAsiaAncient","modern":"./shardSouthAsiaModern"},"epochSubpaths":{"copper_bronze":"./shardSouthAsiaAncient","iron_age":"./shardSouthAsiaAncient","migration":"./shardSouthAsiaAncient","medieval":"./shardSouthAsiaAncient","modern":"./shardSouthAsiaModern"},"coreModernCount":6,"shardModernCount":620,"totalModernCount":626,"coreAncientCount":21,"shardAncientCount":189,"totalAncientCount":210,"totalCount":836,"shardIndividuals":5990,"totalIndividuals":6517,"yDnaEnrichedAncientCount":64,"yDnaEnrichedModernCount":10,"byEpoch":{"copper_bronze":85,"iron_age":67,"migration":17,"medieval":20,"modern":620},"totalByEpoch":{"copper_bronze":92,"iron_age":74,"migration":19,"medieval":25,"modern":626}},"east_asia":{"scope":"east_asia","exportSubpath":"./shardEastAsia","sliceSubpaths":{"ancient":"./shardEastAsiaAncient","modern":"./shardEastAsiaModern"},"epochSubpaths":{"copper_bronze":"./shardEastAsiaAncient","iron_age":"./shardEastAsiaAncient","migration":"./shardEastAsiaAncient","medieval":"./shardEastAsiaAncient","modern":"./shardEastAsiaModern"},"coreModernCount":9,"shardModernCount":412,"totalModernCount":421,"coreAncientCount":38,"shardAncientCount":1251,"totalAncientCount":1289,"totalCount":1710,"shardIndividuals":9547,"totalIndividuals":10618,"yDnaEnrichedAncientCount":356,"yDnaEnrichedModernCount":92,"byEpoch":{"copper_bronze":564,"iron_age":380,"migration":105,"medieval":202,"modern":412},"totalByEpoch":{"copper_bronze":575,"iron_age":389,"migration":113,"medieval":212,"modern":421}},"southeast_asia":{"scope":"southeast_asia","exportSubpath":"./shardSoutheastAsia","coreModernCount":6,"shardModernCount":235,"totalModernCount":241,"coreAncientCount":20,"shardAncientCount":166,"totalAncientCount":186,"totalCount":427,"shardIndividuals":3772,"totalIndividuals":4182,"yDnaEnrichedAncientCount":65,"yDnaEnrichedModernCount":15,"byEpoch":{"copper_bronze":14,"iron_age":38,"migration":55,"medieval":59,"modern":235},"totalByEpoch":{"copper_bronze":20,"iron_age":44,"migration":60,"medieval":62,"modern":241}},"sub_saharan_africa":{"scope":"sub_saharan_africa","exportSubpath":"./shardSubSaharanAfrica","coreModernCount":7,"shardModernCount":247,"totalModernCount":254,"coreAncientCount":17,"shardAncientCount":78,"totalAncientCount":95,"totalCount":349,"shardIndividuals":4375,"totalIndividuals":5093,"yDnaEnrichedAncientCount":36,"yDnaEnrichedModernCount":8,"byEpoch":{"copper_bronze":18,"iron_age":19,"migration":15,"medieval":26,"modern":247},"totalByEpoch":{"copper_bronze":22,"iron_age":23,"migration":19,"medieval":31,"modern":254}},"americas":{"scope":"americas","exportSubpath":"./shardAmericas","coreModernCount":5,"shardModernCount":119,"totalModernCount":124,"coreAncientCount":28,"shardAncientCount":812,"totalAncientCount":840,"totalCount":964,"shardIndividuals":3543,"totalIndividuals":3906,"yDnaEnrichedAncientCount":369,"yDnaEnrichedModernCount":0,"byEpoch":{"copper_bronze":102,"iron_age":90,"migration":114,"medieval":506,"modern":119},"totalByEpoch":{"copper_bronze":110,"iron_age":96,"migration":119,"medieval":515,"modern":124}}},"totalCoreCount":701,"totalShardCount":11186,"totalCombinedCount":11887,"totalIndividuals":69619,"totalYDnaEnrichedAncient":2648,"totalYDnaEnrichedModern":323,"uniqueCitationCount":344} as const;

export const SHARD_COMBINED_STATS: ExtendedCorpusStats = {"coreModernCount":190,"extendedModernCount":3418,"totalModernCount":3608,"coreAncientCount":511,"extendedAncientCount":7768,"totalAncientCount":8279,"totalCombinedCount":11887,"byEpoch":{"modern":{"core":190,"extended":3418,"total":3608},"copper_bronze":{"core":109,"extended":2796,"total":2905},"iron_age":{"core":161,"extended":1841,"total":2002},"migration":{"core":132,"extended":1350,"total":1482},"medieval":{"core":109,"extended":1781,"total":1890}},"totalIndividuals":69619,"rejectedQuality":6762,"rejectedEpoch":4370,"rejectedDedup":10518,"rejectedGeocode":216,"rejectedOutliers":2250,"citationCoveragePct":100,"yDnaEnrichedAncientCount":2648,"yDnaEnrichedModernCount":323,"uniqueCitationCount":344} as const;

const EUROPE_COMBINED_STATS: RegionShardStats = {"scope":"europe","modernCount":843,"ancientCount":4534,"totalCount":5377,"totalIndividuals":19117,"yDnaEnrichedAncientCount":1507,"yDnaEnrichedModernCount":172,"uniqueCitationCount":184,"byEpoch":{"copper_bronze":1611,"iron_age":1058,"migration":957,"medieval":908,"modern":843}} as const;
const SPLIT_COMBINED_STATS: Readonly<Record<'mena' | 'south_asia' | 'east_asia', RegionShardStats>> = {
  mena: {"scope":"mena","modernCount":942,"ancientCount":738,"totalCount":1680,"totalIndividuals":11032,"yDnaEnrichedAncientCount":251,"yDnaEnrichedModernCount":26,"uniqueCitationCount":56,"byEpoch":{"copper_bronze":402,"iron_age":189,"migration":87,"medieval":60,"modern":942}},
  south_asia: {"scope":"south_asia","modernCount":620,"ancientCount":189,"totalCount":809,"totalIndividuals":5990,"yDnaEnrichedAncientCount":64,"yDnaEnrichedModernCount":10,"uniqueCitationCount":23,"byEpoch":{"copper_bronze":85,"iron_age":67,"migration":17,"medieval":20,"modern":620}},
  east_asia: {"scope":"east_asia","modernCount":412,"ancientCount":1251,"totalCount":1663,"totalIndividuals":9547,"yDnaEnrichedAncientCount":356,"yDnaEnrichedModernCount":92,"uniqueCitationCount":75,"byEpoch":{"copper_bronze":564,"iron_age":380,"migration":105,"medieval":202,"modern":412}},
} as const;

interface RawShardModule {
  readonly SHARD_SCOPE: RegionalWorldScopeId;
  readonly SHARD_MODERN_POPULATIONS: readonly ModernPopulation[];
  readonly SHARD_ANCIENT_COHORTS: readonly AncientCohort[];
  readonly SHARD_STATS: RegionShardStats;
}

type SplitSliceScope = 'mena' | 'south_asia' | 'east_asia';
type UnsplitNonEuropeScope = 'southeast_asia' | 'sub_saharan_africa' | 'americas';

const SPLIT_SCOPES: readonly SplitSliceScope[] = ['mena', 'south_asia', 'east_asia'];
const UNSPLIT_NON_EUROPE_SCOPES: readonly UnsplitNonEuropeScope[] = [
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];

const ALL_EPOCHS: readonly MapEpoch[] = [
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'modern',
];

const VALID_EPOCH_SET: ReadonlySet<string> = new Set<string>(ALL_EPOCHS);

const UNSPLIT_SHARD_CACHE = new Map<UnsplitNonEuropeScope, Promise<RawShardModule>>();
const SPLIT_SLICE_CACHE = new Map<string, Promise<RawShardModule>>();
const EUROPE_EPOCH_CACHE = new Map<MapEpoch, Promise<RawShardModule>>();

function assertValidEpoch(epoch: MapEpoch): void {
  if (!VALID_EPOCH_SET.has(String(epoch))) {
    throw new RangeError(`Invalid MapEpoch: "${String(epoch)}"`);
  }
}

function isSplitSliceScope(scope: RegionalWorldScopeId): scope is SplitSliceScope {
  return scope === 'mena' || scope === 'south_asia' || scope === 'east_asia';
}

function importEuropeEpochShard(epoch: MapEpoch): Promise<RawShardModule> {
  const existing = EUROPE_EPOCH_CACHE.get(epoch);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  switch (epoch) {
    case 'copper_bronze':
      loadPromise = import('./shardEuropeCopperBronze.js');
      break;
    case 'iron_age':
      loadPromise = import('./shardEuropeIronAge.js');
      break;
    case 'migration':
      loadPromise = import('./shardEuropeMigration.js');
      break;
    case 'medieval':
      loadPromise = import('./shardEuropeMedieval.js');
      break;
    case 'modern':
      loadPromise = import('./shardEuropeModern.js');
      break;
  }
  const pending = loadPromise.catch((err: unknown) => {
    EUROPE_EPOCH_CACHE.delete(epoch);
    throw err;
  });
  EUROPE_EPOCH_CACHE.set(epoch, pending);
  return pending;
}

async function importEuropeAllEpochs(): Promise<RawShardModule> {
  const [cb, ia, mig, med, mod] = await Promise.all([
    importEuropeEpochShard('copper_bronze'),
    importEuropeEpochShard('iron_age'),
    importEuropeEpochShard('migration'),
    importEuropeEpochShard('medieval'),
    importEuropeEpochShard('modern'),
  ]);
  return {
    SHARD_SCOPE: 'europe',
    SHARD_MODERN_POPULATIONS: mod.SHARD_MODERN_POPULATIONS,
    SHARD_ANCIENT_COHORTS: [
      ...cb.SHARD_ANCIENT_COHORTS,
      ...ia.SHARD_ANCIENT_COHORTS,
      ...mig.SHARD_ANCIENT_COHORTS,
      ...med.SHARD_ANCIENT_COHORTS,
    ],
    SHARD_STATS: EUROPE_COMBINED_STATS,
  };
}

function importSplitSliceShard(scope: SplitSliceScope, slice: 'ancient' | 'modern'): Promise<RawShardModule> {
  const cacheKey = `${scope}|${slice}`;
  const existing = SPLIT_SLICE_CACHE.get(cacheKey);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  if (scope === 'mena') {
    loadPromise = slice === 'modern' ? import('./shardMenaModern.js') : import('./shardMenaAncient.js');
  } else if (scope === 'south_asia') {
    loadPromise = slice === 'modern' ? import('./shardSouthAsiaModern.js') : import('./shardSouthAsiaAncient.js');
  } else {
    loadPromise = slice === 'modern' ? import('./shardEastAsiaModern.js') : import('./shardEastAsiaAncient.js');
  }
  const pending = loadPromise.catch((err: unknown) => {
    SPLIT_SLICE_CACHE.delete(cacheKey);
    throw err;
  });
  SPLIT_SLICE_CACHE.set(cacheKey, pending);
  return pending;
}

async function importSplitAllSlices(scope: SplitSliceScope): Promise<RawShardModule> {
  const [ancMod, modMod] = await Promise.all([
    importSplitSliceShard(scope, 'ancient'),
    importSplitSliceShard(scope, 'modern'),
  ]);
  return {
    SHARD_SCOPE: scope,
    SHARD_MODERN_POPULATIONS: modMod.SHARD_MODERN_POPULATIONS,
    SHARD_ANCIENT_COHORTS: ancMod.SHARD_ANCIENT_COHORTS,
    SHARD_STATS: SPLIT_COMBINED_STATS[scope],
  };
}

function importUnsplitShard(scope: UnsplitNonEuropeScope): Promise<RawShardModule> {
  const existing = UNSPLIT_SHARD_CACHE.get(scope);
  if (existing) return existing;
  let loadPromise: Promise<RawShardModule>;
  switch (scope) {
    case 'southeast_asia':
      loadPromise = import('./shardSoutheastAsia.js');
      break;
    case 'sub_saharan_africa':
      loadPromise = import('./shardSubSaharanAfrica.js');
      break;
    case 'americas':
      loadPromise = import('./shardAmericas.js');
      break;
  }
  const pending = loadPromise.catch((err: unknown) => {
    UNSPLIT_SHARD_CACHE.delete(scope);
    throw err;
  });
  UNSPLIT_SHARD_CACHE.set(scope, pending);
  return pending;
}

function buildFilteredEpochStats(
  scope: RegionalWorldScopeId,
  epoch: MapEpoch,
  modernPopulations: readonly ModernPopulation[],
  ancientCohorts: readonly AncientCohort[],
): RegionShardStats {
  const citSet = new Set<string>();
  let totalIndividuals = 0;
  let yDnaEnrichedAncientCount = 0;
  let yDnaEnrichedModernCount = 0;
  for (let i = 0; i < modernPopulations.length; i++) {
    const m = modernPopulations[i];
    totalIndividuals += m.n ?? 1;
    if (m.citationId) citSet.add(m.citationId);
    if (m.ySubcladeShares) yDnaEnrichedModernCount++;
  }
  for (let i = 0; i < ancientCohorts.length; i++) {
    const c = ancientCohorts[i];
    totalIndividuals += c.n;
    citSet.add(c.citationId);
    if (c.ySubcladeShares) yDnaEnrichedAncientCount++;
  }
  return {
    scope,
    modernCount: modernPopulations.length,
    ancientCount: ancientCohorts.length,
    totalCount: modernPopulations.length + ancientCohorts.length,
    totalIndividuals,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount: citSet.size,
    byEpoch: {
      copper_bronze: epoch === 'copper_bronze' ? ancientCohorts.length : 0,
      iron_age: epoch === 'iron_age' ? ancientCohorts.length : 0,
      migration: epoch === 'migration' ? ancientCohorts.length : 0,
      medieval: epoch === 'medieval' ? ancientCohorts.length : 0,
      modern: epoch === 'modern' ? modernPopulations.length : 0,
    },
  };
}

function buildFilteredGlobalEpochStats(
  epoch: MapEpoch,
  modernPopulations: readonly ModernPopulation[],
  ancientCohorts: readonly AncientCohort[],
): ExtendedCorpusStats {
  const citSet = new Set<string>();
  let totalIndividuals = 0;
  let yDnaEnrichedAncientCount = 0;
  let yDnaEnrichedModernCount = 0;
  for (let i = 0; i < modernPopulations.length; i++) {
    const m = modernPopulations[i];
    totalIndividuals += m.n ?? 1;
    if (m.citationId) citSet.add(m.citationId);
    if (m.ySubcladeShares) yDnaEnrichedModernCount++;
  }
  for (let i = 0; i < ancientCohorts.length; i++) {
    const c = ancientCohorts[i];
    totalIndividuals += c.n;
    citSet.add(c.citationId);
    if (c.ySubcladeShares) yDnaEnrichedAncientCount++;
  }
  const zeroEpoch = { core: 0, extended: 0, total: 0 } as const;
  const coreCount = SHARD_COMBINED_STATS.byEpoch[epoch].core;
  const extendedCount = epoch === 'modern' ? modernPopulations.length : ancientCohorts.length;
  const activeBucket = { core: coreCount, extended: extendedCount, total: coreCount + extendedCount } as const;
  const coreModernCount = epoch === 'modern' ? coreCount : 0;
  const extendedModernCount = modernPopulations.length;
  const totalModernCount = coreModernCount + extendedModernCount;
  const coreAncientCount = epoch === 'modern' ? 0 : coreCount;
  const extendedAncientCount = ancientCohorts.length;
  const totalAncientCount = coreAncientCount + extendedAncientCount;
  return {
    coreModernCount,
    extendedModernCount,
    totalModernCount,
    coreAncientCount,
    extendedAncientCount,
    totalAncientCount,
    totalCombinedCount: totalModernCount + totalAncientCount,
    byEpoch: {
      modern: epoch === 'modern' ? activeBucket : zeroEpoch,
      copper_bronze: epoch === 'copper_bronze' ? activeBucket : zeroEpoch,
      iron_age: epoch === 'iron_age' ? activeBucket : zeroEpoch,
      migration: epoch === 'migration' ? activeBucket : zeroEpoch,
      medieval: epoch === 'medieval' ? activeBucket : zeroEpoch,
    },
    totalIndividuals,
    rejectedQuality: SHARD_COMBINED_STATS.rejectedQuality,
    rejectedEpoch: SHARD_COMBINED_STATS.rejectedEpoch,
    rejectedDedup: SHARD_COMBINED_STATS.rejectedDedup,
    rejectedGeocode: SHARD_COMBINED_STATS.rejectedGeocode,
    rejectedOutliers: SHARD_COMBINED_STATS.rejectedOutliers,
    citationCoveragePct: SHARD_COMBINED_STATS.citationCoveragePct,
    yDnaEnrichedAncientCount,
    yDnaEnrichedModernCount,
    uniqueCitationCount: citSet.size,
  };
}

/**
 * Dynamically load ONLY the requested regional shard, or all 7 shards in parallel for 'global'.
 * When `scope === 'europe'` and a single `epoch` is passed, dynamically imports ONLY that
 * epoch's compact Europe sub-shard. For 'mena', 'south_asia', and 'east_asia', passing an `epoch`
 * dynamically imports ONLY the Modern or Ancient sub-shard. Fails closed with RangeError on invalid inputs.
 */
export async function loadRegionShard(scope: WorldScopeId, epoch?: MapEpoch): Promise<RegionShardData> {
  if (epoch !== undefined) {
    assertValidEpoch(epoch);
  }
  if (scope === 'global') {
    const slice: 'ancient' | 'modern' | null =
      epoch === undefined ? null : epoch === 'modern' ? 'modern' : 'ancient';
    const [europeMod, ...otherMods] = await Promise.all([
      epoch !== undefined ? importEuropeEpochShard(epoch) : importEuropeAllEpochs(),
      ...SPLIT_SCOPES.map(s => (slice ? importSplitSliceShard(s, slice) : importSplitAllSlices(s))),
      ...UNSPLIT_NON_EUROPE_SCOPES.map(s => importUnsplitShard(s)),
    ]);
    const modernPopulations: ModernPopulation[] = [];
    const ancientCohorts: AncientCohort[] = [];
    if (epoch === undefined) {
      modernPopulations.push(...europeMod.SHARD_MODERN_POPULATIONS);
      ancientCohorts.push(...europeMod.SHARD_ANCIENT_COHORTS);
      for (let i = 0; i < otherMods.length; i++) {
        modernPopulations.push(...otherMods[i].SHARD_MODERN_POPULATIONS);
        ancientCohorts.push(...otherMods[i].SHARD_ANCIENT_COHORTS);
      }
      return {
        scope: 'global',
        modernPopulations,
        ancientCohorts,
        stats: SHARD_COMBINED_STATS,
      };
    }
    if (epoch === 'modern') {
      modernPopulations.push(...europeMod.SHARD_MODERN_POPULATIONS);
      for (let i = 0; i < otherMods.length; i++) {
        modernPopulations.push(...otherMods[i].SHARD_MODERN_POPULATIONS);
      }
    } else {
      ancientCohorts.push(...europeMod.SHARD_ANCIENT_COHORTS);
      for (let i = 0; i < otherMods.length; i++) {
        const list = otherMods[i].SHARD_ANCIENT_COHORTS;
        for (let j = 0; j < list.length; j++) {
          if (list[j].epoch === epoch) ancientCohorts.push(list[j]);
        }
      }
    }
    return {
      scope: 'global',
      epoch,
      modernPopulations,
      ancientCohorts,
      stats: buildFilteredGlobalEpochStats(epoch, modernPopulations, ancientCohorts),
    };
  }
  if (!Object.hasOwn(CORPUS_SHARD_MANIFEST.regions, scope)) {
    throw new RangeError(`Invalid WorldScopeId: "${String(scope)}"`);
  }
  if (scope === 'europe') {
    if (epoch !== undefined) {
      const mod = await importEuropeEpochShard(epoch);
      return {
        scope: 'europe',
        epoch,
        modernPopulations: mod.SHARD_MODERN_POPULATIONS,
        ancientCohorts: mod.SHARD_ANCIENT_COHORTS,
        stats: mod.SHARD_STATS,
      };
    }
    const combined = await importEuropeAllEpochs();
    return {
      scope: 'europe',
      modernPopulations: combined.SHARD_MODERN_POPULATIONS,
      ancientCohorts: combined.SHARD_ANCIENT_COHORTS,
      stats: combined.SHARD_STATS,
    };
  }
  if (isSplitSliceScope(scope)) {
    if (epoch === undefined) {
      const combined = await importSplitAllSlices(scope);
      return {
        scope: combined.SHARD_SCOPE,
        modernPopulations: combined.SHARD_MODERN_POPULATIONS,
        ancientCohorts: combined.SHARD_ANCIENT_COHORTS,
        stats: combined.SHARD_STATS,
      };
    }
    if (epoch === 'modern') {
      const mod = await importSplitSliceShard(scope, 'modern');
      return {
        scope: mod.SHARD_SCOPE,
        epoch,
        modernPopulations: mod.SHARD_MODERN_POPULATIONS,
        ancientCohorts: [],
        stats: buildFilteredEpochStats(mod.SHARD_SCOPE, epoch, mod.SHARD_MODERN_POPULATIONS, []),
      };
    }
    const ancMod = await importSplitSliceShard(scope, 'ancient');
    const ancientCohorts = ancMod.SHARD_ANCIENT_COHORTS.filter(c => c.epoch === epoch);
    return {
      scope: ancMod.SHARD_SCOPE,
      epoch,
      modernPopulations: [],
      ancientCohorts,
      stats: buildFilteredEpochStats(ancMod.SHARD_SCOPE, epoch, [], ancientCohorts),
    };
  }
  const mod = await importUnsplitShard(scope);
  if (epoch === undefined) {
    return {
      scope: mod.SHARD_SCOPE,
      modernPopulations: mod.SHARD_MODERN_POPULATIONS,
      ancientCohorts: mod.SHARD_ANCIENT_COHORTS,
      stats: mod.SHARD_STATS,
    };
  }
  const modernPopulations = epoch === 'modern' ? mod.SHARD_MODERN_POPULATIONS : [];
  const ancientCohorts =
    epoch === 'modern' ? [] : mod.SHARD_ANCIENT_COHORTS.filter(c => c.epoch === epoch);
  return {
    scope: mod.SHARD_SCOPE,
    epoch,
    modernPopulations,
    ancientCohorts,
    stats: buildFilteredEpochStats(mod.SHARD_SCOPE, epoch, modernPopulations, ancientCohorts),
  };
}
