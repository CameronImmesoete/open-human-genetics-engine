/**
 * Shared lazy-loaders and periphery-group helpers for open-human-genetics-engine CLI and MCP.
 * Zero external dependencies; reuses dist/corpusShards.js, dist/mtdnaBaselines.js,
 * dist/prehistoricAtlasShard.js, dist/rsidExplorer.js, and dist/index.js cleanly.
 */

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as g25 from '../dist/index.js';
import { isPathWithinRoot } from './path-jail.mjs';

const SHARD_LOADER_DIR = path.dirname(fileURLToPath(import.meta.url));
const M64_SHARDS_DIR = path.resolve(SHARD_LOADER_DIR, '..', 'shards', 'm64');

export const REGIONAL_SCOPE_SET = new Set([
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
]);

const createLazyLoader = specifier => {
  let cached = null;
  return async () => (cached ??= await import(specifier));
};

let cachedPrehistoricShard = null;
let cachedMtDnaLoaded = false;
const cachedExtendedByKey = new Map();

export const loadShardsModule = createLazyLoader('../dist/corpusShards.js');
export const loadRsidExplorerModule = createLazyLoader('../dist/rsidExplorer.js');
export const loadNonClinicalRsidModule = createLazyLoader('../dist/rsidExplorerNonClinical.js');
export const loadLicenseMetaModule = createLazyLoader('../dist/licenseMeta.js');
export const loadOpenBasisPaneModule = createLazyLoader('../dist/openBasisPane.js');
export const loadFrameMigrationModule = createLazyLoader('../dist/frameMigration.js');
export const loadSexBiasedMobilityModule = createLazyLoader('../dist/sexBiasedMobility.js');
export const loadPhylotreeAuditorModule = createLazyLoader('../dist/phylotreeAuditor.js');
export const loadOhgeDecodeModule = createLazyLoader('../dist/ohgeDecode.js');
export const loadM64ManifestModule = createLazyLoader('../dist/m64Manifest.js');
export const loadM64CitationsModule = createLazyLoader('../dist/m64Citations.js');
export const loadM64LoaderModule = createLazyLoader('../dist/m64Loader.js');
export const loadAncientPathogensModule = createLazyLoader('../dist/ancientPathogens.js');
export const loadGeneLanguageEntropyModule = createLazyLoader('../dist/geneLanguageEntropy.js');
export const loadGhostAncestorsModule = createLazyLoader('../dist/ghostAncestors.js');
export const loadPaleodietCnvModule = createLazyLoader('../dist/paleodietCnv.js');
export const loadRecombinationAtlasModule = createLazyLoader('../dist/recombinationAtlas.js');
export const loadPangenomeBiasModule = createLazyLoader('../dist/pangenomeBias.js');
export const loadDomesticateComigrationModule = createLazyLoader('../dist/domesticateComigration.js');
export const loadAdnaTaphonomyModule = createLazyLoader('../dist/adnaTaphonomy.js');
export const loadLanguageAtlasModule = createLazyLoader('../dist/languageAtlas.js');
export const loadGenUiModule = createLazyLoader('../dist/genui/index.js');
export const loadArgTreeExplorerModule = createLazyLoader('../dist/argTreeExplorer.js');
export const loadArchaicDesertsModule = createLazyLoader('../dist/archaicDeserts.js');
export const loadSelectionSvLabModule = createLazyLoader('../dist/selectionSvLab.js');
export const loadProvenanceModule = createLazyLoader('../dist/provenance.js');
export const loadMetricIndexModule = createLazyLoader('../dist/metricIndex.js');

export async function ensureMtDnaBaselinesLoaded() {
  if (!cachedMtDnaLoaded) {
    await g25.loadMtDnaBaselines();
    cachedMtDnaLoaded = true;
  }
}

export async function loadPrehistoricAtlasOnce() {
  if (!cachedPrehistoricShard) {
    cachedPrehistoricShard = await g25.loadPrehistoricAtlasShard();
  }
  return cachedPrehistoricShard;
}

/**
 * When an open smartpca .evec exceeds maxSources (1,000), fold non-target samples into
 * exact per-group arithmetic mean centroids so large multi-thousand-sample .evec files
 * run cleanly within the open-basis QP cap.
 */
export function foldOpenBasisSourcesByGroup(samples, maxSources = 1_000) {
  if (!Array.isArray(samples) || samples.length <= maxSources) {
    return { sources: samples, foldedByGroup: false };
  }
  const byGroup = new Map();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const bucket = byGroup.get(s.group);
    if (bucket) {
      bucket.count += 1;
      for (let k = 0; k < bucket.sum.length; k++) {
        bucket.sum[k] += s.coords[k];
      }
    } else {
      byGroup.set(s.group, { group: s.group, count: 1, sum: Array.from(s.coords) });
    }
  }
  const centroids = [];
  for (const b of byGroup.values()) {
    const coords = b.sum.map(v => v / b.count);
    centroids.push({ id: b.group, label: `${b.group} (n=${b.count})`, group: b.group, coords });
  }
  return { sources: centroids, foldedByGroup: true };
}

export async function loadM64ShardFromDisk(track, epoch, worldScope) {
  const loader = await loadM64LoaderModule();
  const canonicalRoot = realpathSync.native(M64_SHARDS_DIR);
  return loader.loadM64ShardWithReader(track, epoch, worldScope, async shardPath => {
    const absPath = path.resolve(canonicalRoot, ...shardPath.split('/'));
    if (!isPathWithinRoot(absPath, canonicalRoot)) {
      throw new RangeError(`M64 shard path escapes allowed shards root: "${shardPath}"`);
    }
    const canonicalFile = realpathSync.native(absPath);
    if (!isPathWithinRoot(canonicalFile, canonicalRoot)) {
      throw new RangeError(`Canonical M64 shard path escapes allowed shards root: "${shardPath}"`);
    }
    return new Uint8Array(readFileSync(canonicalFile));
  });
}

async function mergeScopes(scopes) {
  const unique = [...new Set(scopes.filter(s => REGIONAL_SCOPE_SET.has(s)))].sort();
  if (unique.length === 0) {
    return loadExtendedCorpus('global');
  }
  if (unique.length === 1) {
    return loadExtendedCorpus(unique[0]);
  }
  const cacheKey = unique.join('+');
  if (cachedExtendedByKey.has(cacheKey)) {
    return cachedExtendedByKey.get(cacheKey);
  }
  const shards = await loadShardsModule();
  const loaded = await Promise.all(unique.map(s => shards.loadRegionShard(s)));
  const extMod = [];
  const extAnc = [];
  const seenMod = new Set();
  const seenAnc = new Set();
  for (const data of loaded) {
    for (const m of data.modernPopulations) {
      if (!seenMod.has(m.id)) {
        seenMod.add(m.id);
        extMod.push(m);
      }
    }
    for (const c of data.ancientCohorts) {
      if (!seenAnc.has(c.id)) {
        seenAnc.add(c.id);
        extAnc.push(c);
      }
    }
  }
  const bundle = {
    scope: cacheKey,
    EXTENDED_MODERN_POPULATIONS: extMod,
    EXTENDED_ANCIENT_COHORTS: extAnc,
    ALL_MODERN_POPULATIONS: [...g25.MODERN_POPULATIONS, ...extMod],
    ALL_ANCIENT_COHORTS: [...g25.ANCIENT_COHORTS, ...extAnc],
    EXTENDED_CORPUS_STATS: shards.SHARD_COMBINED_STATS,
    SHARD_STATS: loaded[0].stats,
  };
  cachedExtendedByKey.set(cacheKey, bundle);
  return bundle;
}

export async function loadExtendedCorpus(scope = null, includePeriphery = false) {
  const effectiveScope = scope && scope !== 'global' ? scope : 'global';
  if (includePeriphery && effectiveScope !== 'global' && REGIONAL_SCOPE_SET.has(effectiveScope)) {
    const periphery = g25.getPeripheryScopes(effectiveScope);
    if (periphery.length > 0) {
      return mergeScopes([effectiveScope, ...periphery]);
    }
  }
  if (cachedExtendedByKey.has(effectiveScope)) {
    return cachedExtendedByKey.get(effectiveScope);
  }
  const shards = await loadShardsModule();
  const data = await shards.loadRegionShard(effectiveScope);
  const bundle = {
    scope: effectiveScope,
    EXTENDED_MODERN_POPULATIONS: data.modernPopulations,
    EXTENDED_ANCIENT_COHORTS: data.ancientCohorts,
    ALL_MODERN_POPULATIONS: [...g25.MODERN_POPULATIONS, ...data.modernPopulations],
    ALL_ANCIENT_COHORTS: [...g25.ANCIENT_COHORTS, ...data.ancientCohorts],
    EXTENDED_CORPUS_STATS: shards.SHARD_COMBINED_STATS,
    SHARD_STATS: data.stats,
  };
  cachedExtendedByKey.set(effectiveScope, bundle);
  return bundle;
}

export async function loadExtendedCorpusForRegion(region, scope = null, includePeriphery = false) {
  if (region === 'world') {
    return loadExtendedCorpus('global');
  }
  const scopesToLoad = [];
  if (region === 'mediterranean') {
    scopesToLoad.push('europe', 'mena');
  } else if (REGIONAL_SCOPE_SET.has(region)) {
    scopesToLoad.push(region);
  }
  if (scope && REGIONAL_SCOPE_SET.has(scope) && !scopesToLoad.includes(scope)) {
    scopesToLoad.push(scope);
  }
  if (includePeriphery) {
    const anchorScopes = [...scopesToLoad];
    for (const s of anchorScopes) {
      for (const p of g25.getPeripheryScopes(s)) {
        if (REGIONAL_SCOPE_SET.has(p) && !scopesToLoad.includes(p)) {
          scopesToLoad.push(p);
        }
      }
    }
  }
  if (scopesToLoad.length === 0) {
    return loadExtendedCorpus(scope ?? 'global', includePeriphery);
  }
  return mergeScopes(scopesToLoad);
}

/**
 * Resolve adjacent periphery group names to append onto an admixture preset when
 * `--include-periphery` / `includePeriphery: true` is requested.
 */
export function resolvePeripheryAddedGroups(presetId, granularity, scope = null, excludedGroups = []) {
  let effectiveScope = scope && scope !== 'global' ? scope : null;
  if (!effectiveScope) {
    const matched = g25.WORLD_SCOPES.find(
      ws => ws.id !== 'global' && ws.presetIds.includes(presetId),
    );
    effectiveScope = matched ? matched.id : null;
  }
  if (!effectiveScope) return [];

  const wsMeta = g25.getWorldScope(effectiveScope);
  let epoch = 'iron_age';
  if (presetId === 'prehistoric_trb_cw_bb') {
    epoch = 'copper_bronze';
  } else {
    for (const [ep, pid] of Object.entries(wsMeta.epochPresetIds)) {
      if (pid === presetId) {
        epoch = ep;
        break;
      }
    }
  }

  const excludedSet = new Set(excludedGroups);
  return g25
    .listPeripheryEpochGroups(epoch, granularity, effectiveScope)
    .map(g => g.group)
    .filter(name => !excludedSet.has(name));
}
