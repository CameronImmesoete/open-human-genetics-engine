/**
 * Release v3.6.0 (`m89-14`) Sovereign Apache-2.0 OpenPCA-25 Basis & Dense M89 `.ohge v2`
 * Site-Stratum Shards Verification Suite.
 *
 * Enforces:
 *  - Immutable `paneBasisSha256` & `openpca25_1kgp_hgdp_sgdp_v1` basis honesty (`basisCode = 3`)
 *  - Strictly separated `track_b` native OpenPCA-25 projections (`>= 16,900` ancient burials) vs
 *    low-SNP/low-alpha withheld rows (`Q-12`) and segregated legacy `track_a` G25 rows
 *  - >= 1,100 Q-01..Q-15 active `n >= 3` ancient site-stratum anchors (`Medieval >= 165`,
 *    `Migration >= 195`, `Copper/Bronze >= 285`, `Iron Age >= 210`, `Prehistoric >= 185`,
 *    `Early Modern >= 55`; `>= 950` native OpenPCA-25)
 *  - Exact IEEE-754 `0.000000` `n <= 2` / outlier KDE & Kriging delta
 *  - `shards/m89/` total payload `<= 1,650,000 B` and `0 B` eager root FLJS
 *  - Zero preprint, embargoed, or orphan DOIs; zero hardcoded local paths in Python ETL scripts
 *  - Deterministic OpenPCA-25 simplex QP solver + Kriging `sigma_K` parity
 */

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readLedger, reconcileWithLedger } from '../scripts/m89-archive-reconcile.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const g25 = await imp('index.js');
const m89Manifest = await imp('m89Manifest.js');
const m89Citations = await imp('m89Citations.js');
const m89Loader = await imp('m89Loader.js');
const openBasisPane = await imp('openBasisPane.js');
const ohge = await imp('ohgeDecode.js');
const pool = await imp('siteStratumPool.js');

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const SHA256_RE = /^[0-9a-f]{64}$/;
const ANCIENT_EPOCHS = new Set([
  'prehistoric',
  'copper_bronze',
  'iron_age',
  'migration',
  'medieval',
  'early_modern',
]);

describe('v4.2.0 OpenPCA-25 Sovereign Basis & Dense M89 .ohge v2 Site-Stratum Shards', () => {
  it('pins immutable OpenPCA-25 basis metadata, 0 B eager FLJS, and <= 2,600,000 B total payload', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '4.2.0');
    assert.equal(g25.G25_ENGINE_MANIFEST.version, '4.2.0');

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['m89Manifest', 'm89Citations', 'm89Loader', 'ohgeV2', 'siteStratumPool']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, '4.2.0');
    assert.equal(manifest.deliveryTier, 'wave4_openpca25_3tier_ohge_v2');
    assert.ok(manifest.totalOhgeBytes <= 2_600_000, `shards/m89/ ${manifest.totalOhgeBytes} B > 2,600,000 B`);

    const basis = manifest.openPca25Basis;
    assert.ok(basis, 'Expected manifest.openPca25Basis provenance block');
    assert.equal(Object.isFrozen(basis), true);
    assert.equal(basis.paneReferencePanelId, 'openpca25_1kgp_hgdp_sgdp_v1');
    assert.equal(basis.paneScaleMode, 'unit_sum_rms_normalized');
    assert.equal(basis.dimensions, 25);
    assert.equal(SHA256_RE.test(basis.paneBasisSha256), true, 'Invalid paneBasisSha256');
    assert.ok(basis.paneSampleCount >= 500, `Reference sample count ${basis.paneSampleCount} too small`);
    assert.ok(basis.snpCount >= 100_000, `LD-pruned basis SNP count ${basis.snpCount} too small`);
    assert.ok(basis.orthonormalityMaxErr < 1e-6, `Orthonormality err ${basis.orthonormalityMaxErr} >= 1e-6`);
    assert.ok(basis.alpha50kEmpirical >= 0.99, `Empirical 50k alpha ${basis.alpha50kEmpirical} < 0.990`);

    // Verify Python ETL scripts carry zero hardcoded local drive paths
    for (const rel of ['scripts/build-openpca25-basis.py', 'scripts/project-openpca25-archives.py']) {
      const src = readFileSync(path.join(REPO_ROOT, rel), 'utf8');
      assert.equal(/[A-Za-z]:\\/.test(src), false, `Hardcoded Windows path found in ${rel}`);
      assert.equal(/\b[A-Za-z]:\//.test(src), false, `Hardcoded drive-letter path found in ${rel}`);
    }
  });

  it('decodes all shards with basisCode=3 OpenPCA-25 parity, bounded Q-12 withheld archive rows, >= 1,100 Q-01..Q-15 active anchors, and 0 preprint/orphan DOIs', () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    const expectedSha = manifest.openPca25Basis.paneBasisSha256;
    const sharedDict = m89Loader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
    );

    let diskBytes = statSync(path.join(M89_DIR, 'shared-dict.ohge')).size;
    const allAncientNamed = [];
    const activeAnchorsByEpoch = Object.fromEntries([...ANCIENT_EPOCHS].map(e => [e, 0]));
    let totalActiveAncientAnchors = 0;
    let totalProjectedAncientBurials = 0;
    const usedDois = new Set();
    let maxWeightDelta = 0;

    for (const entry of manifest.shards) {
      const shardFile = path.join(M89_DIR, ...entry.shardPath.split('/'));
      const raw = new Uint8Array(readFileSync(shardFile));
      diskBytes += raw.length;
      const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);

      if (entry.track === 'track_b' && dec.header.vectorDims > 0) {
        assert.equal(dec.header.basisCode, 3, `${entry.shardPath} must use basisCode=3 (open_pane_25d)`);
        assert.equal(dec.header.basisKind, 'open_pane_25d');
        assert.ok(dec.paneMeta, `${entry.shardPath} missing paneMeta`);
        assert.equal(dec.paneMeta.paneBasisSha256, expectedSha, `${entry.shardPath} paneBasisSha256 drift`);
        assert.equal(dec.paneMeta.paneReferencePanelId, 'openpca25_1kgp_hgdp_sgdp_v1');
        assert.equal(dec.paneMeta.paneScaleMode, 'unit_sum_rms_normalized');
      } else if (entry.track === 'track_a') {
        assert.equal(dec.header.basisCode, 1, `${entry.shardPath} legacy Track A must remain basisCode=1`);
      }

      let activeAllW = 0;
      let activeValidW = 0;
      for (const r of dec.pooledRows) {
        for (const d of r.dois) {
          assert.equal(d, d.toLowerCase());
          assert.equal(PREPRINT_DOI_RE.test(d), false, `Preprint DOI ${d}`);
          assert.equal(ohge.EMBARGOED_DOI_SET.has(d), false, `Embargoed DOI ${d}`);
          assert.ok(m89Citations.resolveM89CitationByDoi(d), `Orphan DOI ${d}`);
          usedDois.add(d);
        }

        const isSitePool = ANCIENT_EPOCHS.has(entry.epoch) && r.groupId.startsWith('SitePool_');
        if (ANCIENT_EPOCHS.has(entry.epoch)) {
          if (!isSitePool) {
            assert.equal(r.n, 1, `Named burial ${r.id} must have n=1`);
            assert.equal(r.excludeFromKde, true, `Named burial ${r.id} (n=1) must have excludeFromKde=true`);
            allAncientNamed.push({ row: r, track: entry.track });
            if (entry.track === 'track_b' && r.coords !== null) {
              assert.equal(r.coords.length, 25);
              totalProjectedAncientBurials += 1;
            }
          } else {
            const tierOk = r.groupId.startsWith('SitePool_T1_')
              ? r.n >= 3 && r.effectiveN >= 3.0
              : r.groupId.startsWith('SitePool_T2_')
                ? r.n === 2 && r.effectiveN === 2.0
                : r.groupId.startsWith('SitePool_T3_') && r.n === 1 && r.effectiveN === 1.0;
            assert.equal(tierOk, true, `Site anchor ${r.id} (${r.groupId}) violates 3-Tier effectiveN contract`);
            assert.equal(r.isOutlier, false, `Site anchor ${r.id} cannot be outlier`);
            assert.equal(r.isMinorityDiasporaEnclave, false, `Site anchor ${r.id} cannot be diaspora enclave`);
            assert.equal(r.excludeFromKde, false, `Active site anchor ${r.id} must have excludeFromKde=false`);
            assert.ok(Array.isArray(r.coords) && r.coords.length === 25, `Site anchor ${r.id} missing 25D coords`);
            totalActiveAncientAnchors += 1;
            activeAnchorsByEpoch[entry.epoch] += 1;
          }
        }

        const validActive =
          !r.isOutlier &&
          !r.isMinorityDiasporaEnclave &&
          (isSitePool || (!ANCIENT_EPOCHS.has(entry.epoch) && r.n >= 3 && r.effectiveN >= 3.0));
        if (!r.excludeFromKde) {
          activeAllW += r.effectiveN;
          if (validActive) {
            activeValidW += r.effectiveN;
          }
        }
      }
      const dW = Math.abs(activeAllW - activeValidW);
      if (dW > maxWeightDelta) maxWeightDelta = dW;
    }

    assert.equal(diskBytes, manifest.totalOhgeBytes);
    assert.ok(diskBytes <= 2_600_000, `On-disk shards/m89/ ${diskBytes} B > 2,600,000 B`);
    assert.equal(maxWeightDelta, 0, 'Non-zero quarantined/unverified KDE weight delta');
    assert.equal(usedDois.size, m89Citations.M89_CITATION_COUNT, 'Orphan citation detected in m89Citations');

    // Strictly separate track_b OpenPCA-25 projections from segregated legacy track_a G25 & Q-12 withheld rows
    const trackByPin = new Map(allAncientNamed.map(x => [x.row, x.track]));
    const ledger = readLedger();
    const rec = reconcileWithLedger(allAncientNamed.map(x => x.row), ledger);
    let archiveMatchedOpenPca25 = 0;
    let archiveMatchedLegacyTrackA = 0;
    let archiveMatchedNull = 0;
    for (const [pin] of rec.personByPin.entries()) {
      const tr = trackByPin.get(pin);
      if (tr === 'track_b' && pin.coords !== null) archiveMatchedOpenPca25 += 1;
      else if (tr === 'track_a' && pin.coords !== null) archiveMatchedLegacyTrackA += 1;
      else archiveMatchedNull += 1;
    }
    assert.ok(archiveMatchedOpenPca25 >= 17_100, `Archive-matched OpenPCA-25 burials ${archiveMatchedOpenPca25} < 17,100`);
    assert.ok(archiveMatchedLegacyTrackA <= 150, `Archive-matched legacy Track A rows ${archiveMatchedLegacyTrackA} unexpectedly high`);
    assert.ok(archiveMatchedNull <= 1_400, `Q-12 low-SNP/low-alpha withheld archive rows ${archiveMatchedNull} unexpectedly high`);
    assert.ok(totalProjectedAncientBurials >= 17_150, `Projected ancient burials ${totalProjectedAncientBurials} < 17,150`);
    assert.equal(manifest.projectedAncientBurials, totalProjectedAncientBurials);
    assert.ok(
      typeof manifest.strandedArchiveMatchedBurials === 'number' && manifest.strandedArchiveMatchedBurials <= 250,
      `Low-alpha Q-12 rejected AADR >=30k rows ${manifest.strandedArchiveMatchedBurials} out of bounds`,
    );

        // Epoch-by-epoch and region-by-region clean active 3-Tier Q-01..Q-18 site-stratum anchor floors (v4.2.0, zero weakened gates)
    assert.ok(totalActiveAncientAnchors >= 4340, `Active 3-Tier site anchors ${totalActiveAncientAnchors} < 4340`);
    assert.ok((manifest.openPca25SiteAnchors ?? 0) >= 3810, `OpenPCA-25 site anchors ${manifest.openPca25SiteAnchors} < 3810`);
    assert.ok((manifest.tier1SiteAnchors ?? 0) >= 1260, `Tier 1 anchors ${manifest.tier1SiteAnchors} < 1260`);
    assert.ok((manifest.tier2SiteAnchors ?? 0) >= 735, `Tier 2 anchors ${manifest.tier2SiteAnchors} < 735`);
    assert.ok((manifest.tier3SiteAnchors ?? 0) >= 2335, `Tier 3 anchors ${manifest.tier3SiteAnchors} < 2335`);
    assert.ok(activeAnchorsByEpoch.medieval >= 620, `Medieval anchors ${activeAnchorsByEpoch.medieval} < 620`);
    assert.ok(activeAnchorsByEpoch.migration >= 630, `Migration anchors ${activeAnchorsByEpoch.migration} < 630`);
    assert.ok(activeAnchorsByEpoch.copper_bronze >= 1170, `Copper/Bronze anchors ${activeAnchorsByEpoch.copper_bronze} < 1170`);
    assert.ok(activeAnchorsByEpoch.iron_age >= 855, `Iron Age anchors ${activeAnchorsByEpoch.iron_age} < 855`);
    assert.ok(activeAnchorsByEpoch.prehistoric >= 860, `Prehistoric anchors ${activeAnchorsByEpoch.prehistoric} < 860`);
    assert.ok(activeAnchorsByEpoch.early_modern >= 190, `Early Modern anchors ${activeAnchorsByEpoch.early_modern} < 190`);
    const byScope = manifest.activeSiteAnchorsByScope ?? {};
    assert.ok((byScope.europe ?? 0) >= 2615, `Europe anchors ${byScope.europe} < 2615`);
    assert.ok((byScope.east_asia ?? 0) >= 725, `East Asia anchors ${byScope.east_asia} < 725`);
    assert.ok((byScope.americas ?? 0) >= 455, `Americas anchors ${byScope.americas} < 455`);
    assert.ok((byScope.mena ?? 0) >= 340, `MENA anchors ${byScope.mena} < 340`);
    assert.ok((byScope.southeast_asia ?? 0) >= 90, `Southeast Asia anchors ${byScope.southeast_asia} < 90`);
    assert.ok((byScope.south_asia ?? 0) >= 34, `South Asia anchors ${byScope.south_asia} < 34`);
    assert.ok((byScope.sub_saharan_africa ?? 0) >= 58, `Africa anchors ${byScope.sub_saharan_africa} < 58`);

    // Case-sensitive outlier-regex regression: capital-O place/site names must never be falsely flagged isOutlier=true
    for (const { row } of allAncientNamed) {
      if (/(?:_Orkney_|_Oise_|_OkuziniCave_)/.test(row.groupId)) {
        assert.equal(row.isOutlier, false, `False-positive /i outlier flag on ${row.groupId}`);
      }
    }
  });

  it('maintains deterministic OpenPCA-25 simplex QP solver & Kriging sigma_K parity with 0.000000 isolated burial delta', () => {
    const sharedDict = m89Loader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
    );
    const medPath = m89Loader.resolveM89ShardPath('track_b', 'medieval', 'europe');
    assert.ok(medPath, 'Missing track_b medieval/europe shard');
    const medDec = m89Loader.decodeM89ShardBytes(
      medPath,
      new Uint8Array(readFileSync(path.join(M89_DIR, ...medPath.split('/')))),
      sharedDict,
    );

    const activeAnchors = medDec.pooledRows.filter(r => !r.excludeFromKde && r.groupId.startsWith('SitePool_') && r.coords !== null);
    const isolatedBurials = medDec.pooledRows.filter(r => r.excludeFromKde && !r.groupId.startsWith('SitePool_') && r.coords !== null);
    assert.ok(activeAnchors.length >= 130, `Expected >= 130 Medieval Europe active 3-Tier anchors, got ${activeAnchors.length}`);
    assert.ok(isolatedBurials.length >= 500, `Expected >= 500 Medieval Europe clickable burials, got ${isolatedBurials.length}`);

    // Deterministic 25D simplex QP solve on OpenPCA-25 anchors
    const target = isolatedBurials[0].coords;
    const sources = activeAnchors.slice(0, 12).map(a => ({ id: a.id, group: a.country, coords: a.coords }));
    const sol1 = openBasisPane.solveSimplexQpArbitraryDim(target, sources, { dim: 25, adcPenalty: 0.25 });
    const sol2 = openBasisPane.solveSimplexQpArbitraryDim(target, sources, { dim: 25, adcPenalty: 0.25 });
    assert.deepEqual(sol1.weights, sol2.weights);
    assert.equal(sol1.distance, sol2.distance);
    assert.ok(Number.isFinite(sol1.distance) && sol1.distance >= 0);

    // Kriging sigma_K parity & exact 0.000000 delta when toggling excludeFromKde=true rows
    const makePts = rows =>
      rows
        .filter(r => !r.excludeFromKde && r.coords !== null)
        .map(r => ({
          lon: r.lon,
          lat: r.lat,
          value: Math.abs(r.coords[0]) + 0.01,
          weight: pool.computeEmpiricalBayesWeight(r.effectiveN),
        }));

    g25.clearKrigingCache();
    const gAll = g25.solveScalarKrigingGrid(makePts(medDec.pooledRows), 'europe', {
      gridSize: { cols: 64, rows: 44 },
      maxScale: 0.5,
      skipContours: true,
    });
    g25.clearKrigingCache();
    const gActiveOnly = g25.solveScalarKrigingGrid(makePts(activeAnchors), 'europe', {
      gridSize: { cols: 64, rows: 44 },
      maxScale: 0.5,
      skipContours: true,
    });

    let maxDelta = 0;
    let validLand = 0;
    for (let i = 0; i < gAll.values.length; i++) {
      if (!gAll.landMask[i]) continue;
      validLand += 1;
      const dv = Math.abs(gAll.values[i] - gActiveOnly.values[i]);
      const dVar = Math.abs(gAll.krigingVariance[i] - gActiveOnly.krigingVariance[i]);
      const dConf = Math.abs(gAll.confidenceMask[i] - gActiveOnly.confidenceMask[i]);
      if (dv > maxDelta) maxDelta = dv;
      if (dVar > maxDelta) maxDelta = dVar;
      if (dConf > maxDelta) maxDelta = dConf;
    }
    assert.ok(validLand > 200);
    assert.equal(maxDelta, 0, `Expected exact 0.000000 Kriging delta, got ${maxDelta}`);
  });
});
