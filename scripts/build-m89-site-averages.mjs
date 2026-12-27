#!/usr/bin/env node
/**
 * Deterministic M89 site-stratum pool compiler CLI (`--dry-run`).
 * Decodes live `shards/m89/` `.ohge v2` shards, compiles clean Tier-1 `n >= 3`
 * site-stratum anchors via `dist/siteStratumPool.js`, and prints per-(epoch x worldScope)
 * diagnostics without mutating committed shards.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const ANCIENT_EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];
const REGIONAL_SCOPES = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];

const imp = file => import(pathToFileURL(path.join(DIST_DIR, file)).href);

export async function runM89SiteAveragesDryRun() {
  const m89Manifest = await imp('m89Manifest.js');
  const m89Loader = await imp('m89Loader.js');
  const pool = await imp('siteStratumPool.js');

  const sharedDictRaw = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
  const sharedDict = m89Loader.decodeM89SharedDictBytes(sharedDictRaw);

  const trackABurials = [];
  const allAncientWithPlaceholderCoords = [];
  const cellMeta = new Map();
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      cellMeta.set(`${ep}|${sc}`, { epoch: ep, worldScope: sc, namedBurials: 0, trackABurials: 0, trackBBurials: 0 });
    }
  }

  const zeroVec25 = Array(25).fill(0);
  let namedAncientBurials = 0;
  let trackACount = 0;
  let trackBCount = 0;

  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    if (entry.epoch === 'modern') continue;
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
    const meta = cellMeta.get(`${entry.epoch}|${entry.worldScope}`);

    for (const row of dec.pooledRows) {
      namedAncientBurials += 1;
      const isTrackA = entry.track === 'track_a' && Array.isArray(row.coords) && row.coords.length === 25;
      if (isTrackA) trackACount += 1;
      else trackBCount += 1;
      if (meta) {
        meta.namedBurials += 1;
        if (isTrackA) meta.trackABurials += 1;
        else meta.trackBBurials += 1;
      }

      const cultureTag = row.m68Subgroup ?? row.m26Horizon ?? null;
      const baseInput = {
        id: row.id,
        display: row.display,
        epoch: entry.epoch,
        worldScope: entry.worldScope,
        country: row.country,
        site: row.site,
        groupId: row.groupId,
        lat: row.lat,
        lon: row.lon,
        dateMeanCe: row.dateMeanCe,
        cal14cMinCe: row.cal14cMinCe,
        cal14cMaxCe: row.cal14cMaxCe,
        coords: isTrackA ? row.coords : null,
        snpCount: null,
        isLegacyTrackA: isTrackA,
        cultureTag,
        isOutlier: row.isOutlier,
        isMinorityDiasporaEnclave: row.isMinorityDiasporaEnclave,
        primaryDoi: row.primaryDoi,
        dois: row.dois,
      };
      trackABurials.push(baseInput);
      allAncientWithPlaceholderCoords.push({
        ...baseInput,
        coords: zeroVec25,
        isLegacyTrackA: true,
      });
    }
  }

  const compiledTrackA = pool.compileSiteStratumPools(trackABurials);
  const compiledPotential = pool.compileSiteStratumPools(allAncientWithPlaceholderCoords);

  const trackAByCell = new Map(compiledTrackA.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));
  const potByCell = new Map(compiledPotential.cellSummaries.map(c => [`${c.epoch}|${c.worldScope}`, c]));

  const cells = [];
  let totalPotentialAB = 0;
  for (const ep of ANCIENT_EPOCHS) {
    for (const sc of REGIONAL_SCOPES) {
      const key = `${ep}|${sc}`;
      const m = cellMeta.get(key);
      const ta = trackAByCell.get(key);
      const pot = potByCell.get(key);
      const taActive = ta?.activeSiteAnchors ?? 0;
      const potActive = Math.max(taActive, pot?.activeSiteAnchors ?? 0);
      totalPotentialAB += potActive;
      cells.push({
        epoch: ep,
        worldScope: sc,
        namedBurials: m.namedBurials,
        trackABurials: m.trackABurials,
        trackBBurials: m.trackBBurials,
        tier1EligibleTrackA: ta?.tier1EligibleBurials ?? 0,
        trackAActiveSiteAnchors: taActive,
        trackAActiveIndividuals: ta?.activeIndividuals ?? 0,
        trackARegionalQuarantined: ta?.regionalQuarantinedAnchors ?? 0,
        potentialTrackABSiteAnchors: potActive,
      });
    }
  }

  return {
    dryRun: true,
    mutatedShards: false,
    totals: {
      namedAncientBurials,
      trackABurials: trackACount,
      trackBBurials: trackBCount,
      tier1EligibleTrackA: compiledTrackA.stats.tier1EligibleBurials,
      trackAActiveSiteAnchors: compiledTrackA.stats.activeSiteAnchors,
      trackAActiveIndividuals: compiledTrackA.stats.activeIndividuals,
      trackARegionalQuarantined: compiledTrackA.stats.regionalQuarantinedAnchors,
      potentialTrackABSiteAnchors: totalPotentialAB,
    },
    cells,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = new Set(process.argv.slice(2));
  const isDryRun = args.has('--dry-run');
  const isJson = args.has('--json');

  if (!isDryRun) {
    console.error('Refusing to mutate committed shards without --dry-run (shard rebuild runs after OpenPCA-25 projection).');
    process.exit(1);
  }

  runM89SiteAveragesDryRun()
    .then(report => {
      if (isJson) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      console.log('M89 Site-Stratum Pool Compiler (--dry-run, zero shard mutations)');
      console.log(
        `Totals: ${report.totals.namedAncientBurials} ancient burials (${report.totals.trackABurials} Track A, ${report.totals.trackBBurials} Track B) -> ` +
          `${report.totals.trackAActiveSiteAnchors} Track A clean n>=3 site anchors (${report.totals.trackAActiveIndividuals} inds, ${report.totals.trackARegionalQuarantined} regional quarantined); ` +
          `potential Track A+B site groups: ${report.totals.potentialTrackABSiteAnchors}`,
      );
      console.log('epoch            | scope              | burials | TrackA | TrackB | activeSites | potA+B | regQ');
      console.log('-----------------|--------------------|---------|--------|--------|-------------|--------|-----');
      for (const c of report.cells) {
        console.log(
          `${c.epoch.padEnd(16)} | ${c.worldScope.padEnd(18)} | ${String(c.namedBurials).padStart(7)} | ${String(c.trackABurials).padStart(6)} | ${String(c.trackBBurials).padStart(6)} | ${String(c.trackAActiveSiteAnchors).padStart(11)} | ${String(c.potentialTrackABSiteAnchors).padStart(6)} | ${String(c.trackARegionalQuarantined).padStart(4)}`,
        );
      }
    })
    .catch(err => {
      console.error('build-m89-site-averages failed:', err);
      process.exit(1);
    });
}
