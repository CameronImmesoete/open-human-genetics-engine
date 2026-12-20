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

let cachedShardsModule = null;
let cachedRsidExplorerModule = null;
let cachedNonClinicalRsidModule = null;
let cachedLicenseMetaModule = null;
let cachedOpenBasisPaneModule = null;
let cachedFrameMigrationModule = null;
let cachedSexBiasedMobilityModule = null;
let cachedPhylotreeAuditorModule = null;
let cachedOhgeDecodeModule = null;
let cachedM64ManifestModule = null;
let cachedM64CitationsModule = null;
let cachedM64LoaderModule = null;
let cachedAncientPathogensModule = null;
let cachedGeneLanguageEntropyModule = null;
let cachedGhostAncestorsModule = null;
let cachedPaleodietCnvModule = null;
let cachedRecombinationAtlasModule = null;
let cachedPangenomeBiasModule = null;
let cachedDomesticateComigrationModule = null;
let cachedAdnaTaphonomyModule = null;
let cachedLanguageAtlasModule = null;
let cachedGenUiModule = null;
let cachedArgTreeExplorerModule = null;
let cachedArchaicDesertsModule = null;
let cachedSelectionSvLabModule = null;
let cachedPrehistoricShard = null;
let cachedMtDnaLoaded = false;
const cachedExtendedByKey = new Map();

export async function loadShardsModule() {
  if (!cachedShardsModule) {
    cachedShardsModule = await import('../dist/corpusShards.js');
  }
  return cachedShardsModule;
}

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

export async function loadRsidExplorerModule() {
  if (!cachedRsidExplorerModule) {
    cachedRsidExplorerModule = await import('../dist/rsidExplorer.js');
  }
  return cachedRsidExplorerModule;
}

export async function loadNonClinicalRsidModule() {
  if (!cachedNonClinicalRsidModule) {
    cachedNonClinicalRsidModule = await import('../dist/rsidExplorerNonClinical.js');
  }
  return cachedNonClinicalRsidModule;
}

export async function loadLicenseMetaModule() {
  if (!cachedLicenseMetaModule) {
    cachedLicenseMetaModule = await import('../dist/licenseMeta.js');
  }
  return cachedLicenseMetaModule;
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

export async function loadOpenBasisPaneModule() {
  if (!cachedOpenBasisPaneModule) {
    cachedOpenBasisPaneModule = await import('../dist/openBasisPane.js');
  }
  return cachedOpenBasisPaneModule;
}

export async function loadFrameMigrationModule() {
  if (!cachedFrameMigrationModule) {
    cachedFrameMigrationModule = await import('../dist/frameMigration.js');
  }
  return cachedFrameMigrationModule;
}

export async function loadSexBiasedMobilityModule() {
  if (!cachedSexBiasedMobilityModule) {
    cachedSexBiasedMobilityModule = await import('../dist/sexBiasedMobility.js');
  }
  return cachedSexBiasedMobilityModule;
}

export async function loadPhylotreeAuditorModule() {
  if (!cachedPhylotreeAuditorModule) {
    cachedPhylotreeAuditorModule = await import('../dist/phylotreeAuditor.js');
  }
  return cachedPhylotreeAuditorModule;
}

export async function loadOhgeDecodeModule() {
  if (!cachedOhgeDecodeModule) {
    cachedOhgeDecodeModule = await import('../dist/ohgeDecode.js');
  }
  return cachedOhgeDecodeModule;
}

export async function loadM64ManifestModule() {
  if (!cachedM64ManifestModule) {
    cachedM64ManifestModule = await import('../dist/m64Manifest.js');
  }
  return cachedM64ManifestModule;
}

export async function loadM64CitationsModule() {
  if (!cachedM64CitationsModule) {
    cachedM64CitationsModule = await import('../dist/m64Citations.js');
  }
  return cachedM64CitationsModule;
}

export async function loadM64LoaderModule() {
  if (!cachedM64LoaderModule) {
    cachedM64LoaderModule = await import('../dist/m64Loader.js');
  }
  return cachedM64LoaderModule;
}

export async function loadAncientPathogensModule() {
  if (!cachedAncientPathogensModule) {
    cachedAncientPathogensModule = await import('../dist/ancientPathogens.js');
  }
  return cachedAncientPathogensModule;
}

export async function loadGeneLanguageEntropyModule() {
  if (!cachedGeneLanguageEntropyModule) {
    cachedGeneLanguageEntropyModule = await import('../dist/geneLanguageEntropy.js');
  }
  return cachedGeneLanguageEntropyModule;
}

export async function loadGhostAncestorsModule() {
  if (!cachedGhostAncestorsModule) {
    cachedGhostAncestorsModule = await import('../dist/ghostAncestors.js');
  }
  return cachedGhostAncestorsModule;
}

export async function loadPaleodietCnvModule() {
  if (!cachedPaleodietCnvModule) {
    cachedPaleodietCnvModule = await import('../dist/paleodietCnv.js');
  }
  return cachedPaleodietCnvModule;
}

export async function loadRecombinationAtlasModule() {
  if (!cachedRecombinationAtlasModule) {
    cachedRecombinationAtlasModule = await import('../dist/recombinationAtlas.js');
  }
  return cachedRecombinationAtlasModule;
}

export async function loadPangenomeBiasModule() {
  if (!cachedPangenomeBiasModule) {
    cachedPangenomeBiasModule = await import('../dist/pangenomeBias.js');
  }
  return cachedPangenomeBiasModule;
}

export async function loadDomesticateComigrationModule() {
  if (!cachedDomesticateComigrationModule) {
    cachedDomesticateComigrationModule = await import('../dist/domesticateComigration.js');
  }
  return cachedDomesticateComigrationModule;
}

export async function loadAdnaTaphonomyModule() {
  if (!cachedAdnaTaphonomyModule) {
    cachedAdnaTaphonomyModule = await import('../dist/adnaTaphonomy.js');
  }
  return cachedAdnaTaphonomyModule;
}

export async function loadLanguageAtlasModule() {
  if (!cachedLanguageAtlasModule) {
    cachedLanguageAtlasModule = await import('../dist/languageAtlas.js');
  }
  return cachedLanguageAtlasModule;
}

export async function loadGenUiModule() {
  if (!cachedGenUiModule) {
    cachedGenUiModule = await import('../dist/genui/index.js');
  }
  return cachedGenUiModule;
}

export async function loadArgTreeExplorerModule() {
  if (!cachedArgTreeExplorerModule) {
    cachedArgTreeExplorerModule = await import('../dist/argTreeExplorer.js');
  }
  return cachedArgTreeExplorerModule;
}

export async function loadArchaicDesertsModule() {
  if (!cachedArchaicDesertsModule) {
    cachedArchaicDesertsModule = await import('../dist/archaicDeserts.js');
  }
  return cachedArchaicDesertsModule;
}

export async function loadSelectionSvLabModule() {
  if (!cachedSelectionSvLabModule) {
    cachedSelectionSvLabModule = await import('../dist/selectionSvLab.js');
  }
  return cachedSelectionSvLabModule;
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
