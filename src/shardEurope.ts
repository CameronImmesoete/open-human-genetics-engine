import type {
  AncientCohort,
  ModernPopulation,
  RegionalWorldScopeId,
  RegionShardStats,
} from './types.js';
import { SHARD_ANCIENT_COHORTS as EU_CB } from './shardEuropeCopperBronze.js';
import { SHARD_ANCIENT_COHORTS as EU_IA } from './shardEuropeIronAge.js';
import { SHARD_ANCIENT_COHORTS as EU_MIG } from './shardEuropeMigration.js';
import { SHARD_ANCIENT_COHORTS as EU_MED } from './shardEuropeMedieval.js';
import { SHARD_MODERN_POPULATIONS as EU_MOD } from './shardEuropeModern.js';

/**
 * Thin backwards-compatible Europe regional shard aggregator combining all 5 Europe epoch sub-shards.
 * Prefer loadRegionShard('europe', epoch) from open-human-genetics-engine/corpusShards for single-epoch lazy loading.
 */

export const SHARD_SCOPE: RegionalWorldScopeId = "europe";

export const SHARD_EUROPE_MODERN: readonly ModernPopulation[] = EU_MOD;

export const SHARD_EUROPE_ANCIENT: readonly AncientCohort[] = [
  ...EU_CB,
  ...EU_IA,
  ...EU_MIG,
  ...EU_MED,
];

export const SHARD_MODERN_POPULATIONS: readonly ModernPopulation[] = SHARD_EUROPE_MODERN;

export const SHARD_ANCIENT_COHORTS: readonly AncientCohort[] = SHARD_EUROPE_ANCIENT;

export const SHARD_STATS: RegionShardStats = {
  "scope": "europe",
  "modernCount": 843,
  "ancientCount": 4549,
  "totalCount": 5392,
  "totalIndividuals": 19623,
  "yDnaEnrichedAncientCount": 1507,
  "yDnaEnrichedModernCount": 172,
  "uniqueCitationCount": 186,
  "byEpoch": {
    "copper_bronze": 1611,
    "iron_age": 1072,
    "migration": 958,
    "medieval": 908,
    "modern": 843
  }
} as const;
