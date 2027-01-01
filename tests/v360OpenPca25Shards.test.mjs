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
import { EXPECTED_ENGINE_VERSION, EXPECTED_M89_CORPUS_VERSION } from './helpers/parityManifest.mjs';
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

describe('v4.7.0 OpenPCA-25 Sovereign Basis & Dense M89 .ohge v2 Site-Stratum Shards', () => {
  it('pins immutable OpenPCA-25 basis metadata, 0 B eager FLJS, and <= 2,600,000 B total payload', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['m89Manifest', 'm89Citations', 'm89Loader', 'ohgeV2', 'siteStratumPool']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, EXPECTED_M89_CORPUS_VERSION);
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
    assert.ok(totalProjectedAncientBurials >= 18_480, `Projected ancient burials ${totalProjectedAncientBurials} < 18,480`);
    assert.equal(manifest.projectedAncientBurials, totalProjectedAncientBurials);
    assert.ok(
      typeof manifest.strandedArchiveMatchedBurials === 'number' && manifest.strandedArchiveMatchedBurials <= 60,
      `Low-alpha Q-12 / embargoed AADR >=30k rows ${manifest.strandedArchiveMatchedBurials} out of bounds`,
    );

    // Epoch-by-epoch and region-by-region clean zero-embargo active 3-Tier Q-01..Q-18 site-stratum anchor floors (v4.7.0)
    assert.ok(totalActiveAncientAnchors >= 4775, `Active 3-Tier site anchors ${totalActiveAncientAnchors} < 4775`);
    assert.ok((manifest.openPca25SiteAnchors ?? 0) >= 4255, `OpenPCA-25 site anchors ${manifest.openPca25SiteAnchors} < 4255`);
    assert.ok((manifest.tier1SiteAnchors ?? 0) >= 1355, `Tier 1 anchors ${manifest.tier1SiteAnchors} < 1355`);
    assert.ok((manifest.tier2SiteAnchors ?? 0) >= 810, `Tier 2 anchors ${manifest.tier2SiteAnchors} < 810`);
    assert.ok((manifest.tier3SiteAnchors ?? 0) >= 2600, `Tier 3 anchors ${manifest.tier3SiteAnchors} < 2600`);
    assert.ok(activeAnchorsByEpoch.medieval >= 718, `Medieval anchors ${activeAnchorsByEpoch.medieval} < 718`);
    assert.ok(activeAnchorsByEpoch.migration >= 690, `Migration anchors ${activeAnchorsByEpoch.migration} < 690`);
    assert.ok(activeAnchorsByEpoch.copper_bronze >= 1295, `Copper/Bronze anchors ${activeAnchorsByEpoch.copper_bronze} < 1295`);
    assert.ok(activeAnchorsByEpoch.iron_age >= 915, `Iron Age anchors ${activeAnchorsByEpoch.iron_age} < 915`);
    assert.ok(activeAnchorsByEpoch.prehistoric >= 935, `Prehistoric anchors ${activeAnchorsByEpoch.prehistoric} < 935`);
    assert.ok(activeAnchorsByEpoch.early_modern >= 209, `Early Modern anchors ${activeAnchorsByEpoch.early_modern} < 209`);
    const byScope = manifest.activeSiteAnchorsByScope ?? {};
    assert.ok((byScope.europe ?? 0) >= 2865, `Europe anchors ${byScope.europe} < 2865`);
    assert.ok((byScope.east_asia ?? 0) >= 800, `East Asia anchors ${byScope.east_asia} < 800`);
    assert.ok((byScope.americas ?? 0) >= 505, `Americas anchors ${byScope.americas} < 505`);
    assert.ok((byScope.mena ?? 0) >= 395, `MENA anchors ${byScope.mena} < 395`);
    assert.ok((byScope.southeast_asia ?? 0) >= 100, `Southeast Asia anchors ${byScope.southeast_asia} < 100`);
    assert.ok((byScope.south_asia ?? 0) >= 37, `South Asia anchors ${byScope.south_asia} < 37`);
    assert.ok((byScope.sub_saharan_africa ?? 0) >= 66, `Africa anchors ${byScope.sub_saharan_africa} < 66`);

    // Case-sensitive outlier-regex regression + v4.4.0 CRS hardening shields:
    // - |coord| <= 0.85 across all M89 rows
    // - zero Track B cross-country/cross-time exact 25D vector duplicates
    // - PRK001_ss_outlier quarantined (isOutlier=true)
    // - Zhao et al. Narensu-aDNA rows stamped MIT (not CC-BY-4.0)
    const tbVecMap = new Map();
    let mitZhaoCount = 0;
    let prk001Seen = false;
    for (const { track, row } of allAncientNamed) {
      if (/(?:_Orkney_|_Oise_|_OkuziniCave_)/.test(row.groupId)) {
        assert.equal(row.isOutlier, false, `False-positive /i outlier flag on ${row.groupId}`);
      }
      if (row.groupId.includes('PRK001')) {
        prk001Seen = true;
        assert.equal(row.isOutlier, true, `Published outlier ${row.groupId} must be quarantined`);
        assert.equal(row.excludeFromKde, true);
      }
      if (row.primaryDoi === '10.1186/s13059-026-03943-0') {
        assert.equal(row.spdx, 'MIT', `Zhao et al. Narensu-aDNA dataset row ${row.id} must be stamped MIT`);
        mitZhaoCount++;
      }
      if (Array.isArray(row.coords)) {
        for (const v of row.coords) {
          assert.ok(Number.isFinite(v) && Math.abs(v) <= 0.85, `Coordinate out of envelope on ${row.id}: ${v}`);
        }
        if (track === 'track_b') {
          const vk = row.coords.map(v => Math.round(v * 10000)).join(',');
          const prev = tbVecMap.get(vk);
          if (prev) {
            assert.ok(
              prev.country === row.country && Math.abs(prev.dateMeanCe - row.dateMeanCe) <= 500,
              `Track B cross-wired duplicate 25D vector: ${prev.groupId} (${prev.country}, ${prev.dateMeanCe}) vs ${row.groupId} (${row.country}, ${row.dateMeanCe})`,
            );
          } else {
            tbVecMap.set(vk, row);
          }
        }
      }
    }
    assert.equal(prk001Seen, true, 'PRK001 burial must be present and quarantined');
    assert.equal(mitZhaoCount, 6, 'All 6 Zhao et al. Narensu-aDNA named burials must carry MIT SPDX');

    // P0 diaspora enclave guard: zero Erfurt/Ashkenazi/Tarrega/Jewish/ChristianOrJewish rows may appear active (excludeFromKde=false) in M89 ancient shards
    for (const entry of manifest.shards) {
      if (entry.epoch === 'modern') continue;
      const dec = m89Loader.decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/')))),
        sharedDict,
      );
      for (const r of dec.pooledRows) {
        if (!r.excludeFromKde) {
          assert.equal(
            /(?:^|[^A-Za-z])(?:erfurt|tarrega|ashkenazi|sephard(?:ic|im)?|tzarfati|romaniote|italki|karaite|sabbatean|donme|jewish|christianorjewish|romani|sinti|kalderash|parsi|pogrom)(?:$|[^A-Za-z])/i.test(
              `${r.site} ${r.groupId} ${r.display}`,
            ),
            false,
            `Active M89 ancient anchor leaked minority diaspora enclave: ${entry.shardPath} ${r.id} (${r.groupId})`,
          );
        }
      }
    }
  });

  it('enforces build-m89-site-averages.mjs v4.7.0 coordinate bounds, modern-vs-ancient isolation, merged-ID dedup, fail-closed embargo scoping, and SPDX helpers', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const builder = await import('../scripts/build-m89-site-averages.mjs');

    // (a) isValidOpenPca25Coords rejects exploded vectors (e.g. PC1=+2.46) and NaN/wrong length
    const goodVec = new Array(25).fill(0.05);
    const badVec = [2.4644, ...new Array(24).fill(0.01)];
    assert.equal(builder.isValidOpenPca25Coords(goodVec), true);
    assert.equal(builder.isValidOpenPca25Coords(badVec), false);
    assert.equal(builder.isValidOpenPca25Coords([Number.NaN, ...new Array(24).fill(0)]), false);
    assert.equal(builder.isValidOpenPca25Coords(new Array(24).fill(0)), false);

    // (b) expandMergedSampleIds handles dot and underscore merged Moon et al. IDs
    const mergedDot = builder.expandMergedSampleIds('IMD002_003.merged');
    assert.ok(mergedDot.has('imd002') && mergedDot.has('imd003') && mergedDot.has('imd002003merged'));
    const mergedUnder = builder.expandMergedSampleIds('joy026_046_mer');
    assert.ok(mergedUnder.has('joy026') && mergedUnder.has('joy046') && mergedUnder.has('joy026046merged'));

    // (c) archiveSpdx & strictestSpdx map MIT vs CC0-1.0 vs CC-BY-4.0 cleanly (including v4.5.0 zenodo-v450-ccby)
    assert.equal(builder.archiveSpdx('github-v440-mit'), 'MIT');
    assert.equal(builder.archiveSpdx('dryad-v440-cc0'), 'CC0-1.0');
    assert.equal(builder.archiveSpdx('zenodo-v440-cc0'), 'CC0-1.0');
    assert.equal(builder.archiveSpdx('zenodo-v440-ccby'), 'CC-BY-4.0');
    assert.equal(builder.archiveSpdx('zenodo-v450-ccby'), 'CC-BY-4.0');
    assert.equal(builder.strictestSpdx('CC0-1.0', 'CC-BY-4.0'), 'CC-BY-4.0');
    assert.equal(builder.strictestSpdx('CC-BY-4.0', 'CC0-1.0'), 'CC-BY-4.0');
    assert.equal(builder.strictestSpdx('CC0-1.0', 'MIT'), 'MIT');
    assert.equal(builder.strictestSpdx('MIT', 'CC0-1.0'), 'MIT');
    assert.equal(builder.strictestSpdx('MIT', 'CC-BY-4.0'), 'CC-BY-4.0');
    assert.equal(builder.strictestSpdx('CC-BY-4.0', 'MIT'), 'CC-BY-4.0');
    assert.equal(builder.strictestSpdx(undefined, ''), 'CC0-1.0');

    // (c2) resolveVerifiedSiteRecovery enforces country compatibility (incl. blank-country requireCountry & prototype keys)
    // and every RECOVERED_VERIFIED_SITES entry passes placeProblems
    assert.equal(
      builder.resolveVerifiedSiteRecovery('United Kingdom', 'Newcastle upon Tyne', 'England_Newcastle'),
      null,
      'UK Newcastle must never match South Africa Newcastle recovery',
    );
    assert.equal(
      builder.resolveVerifiedSiteRecovery('South Africa', 'Newcastle', 'SouthAfrica_Newcastle')?.country,
      'South Africa',
    );
    assert.equal(
      builder.resolveVerifiedSiteRecovery('Czechia', 'Karlova Ves', 'Czechia_Karlova'),
      null,
      'Czechia Karlova must never match Estonia Karlova recovery',
    );
    assert.equal(builder.resolveVerifiedSiteRecovery('Estonia', 'Karlova', 'Estonia_Karlova')?.country, 'Estonia');
    assert.equal(builder.resolveVerifiedSiteRecovery('', 'Newcastle', 'Newcastle'), null, 'Blank country requireCountry must fail closed');
    assert.equal(builder.resolveVerifiedSiteRecovery('', 'Steigen', 'Steigen'), null, 'Blank country Steigen must fail closed');
    assert.equal(builder.resolveVerifiedSiteRecovery('', 'Karlova', 'Karlova'), null, 'Blank country Karlova must fail closed');
    assert.equal(builder.resolveVerifiedSiteRecovery('', 'Karlova', 'Estonia_Karlova')?.country, 'Estonia');
    assert.equal(builder.resolveVerifiedSiteRecovery('', 'Newcastle', 'South_Africa_Newcastle')?.country, 'South Africa');
    assert.equal(builder.resolveVerifiedSiteRecovery('toString', 'Newcastle', 'Newcastle'), null, 'Object.prototype key must not throw');
    const { placeProblems, readBorders } = await import('../scripts/m89-place-check.mjs');
    const borders = readBorders();
    assert.equal(builder.RECOVERED_VERIFIED_SITES.length, 110);
    for (const [, spec] of builder.RECOVERED_VERIFIED_SITES) {
      const probs = placeProblems({ country: spec.country, site: spec.site, groupId: spec.site, lat: spec.lat, lon: spec.lon }, borders);
      assert.deepEqual(probs, [], `RECOVERED_VERIFIED_SITES entry ${spec.country} / ${spec.site} failed placeProblems: ${probs.join('; ')}`);
    }

    // (d) candidateCidsForBurial never emits interior collision tokens (xxx001, m179, a0101)
    const hungaryCids = builder.candidateCidsForBurial(
      { groupId: 'LS_P_DTI_4-5c_xxx001_a181013', display: 'Hungary DTI', site: 'DTI' },
      null,
    );
    assert.equal(hungaryCids.includes('xxx001'), false, 'Interior token xxx001 must not be emitted');
    const moonCids = builder.candidateCidsForBurial(
      { groupId: 'SouthKorea_Gyeongsan_ThreeKingdoms_imd002_a0101_a', display: 'South Korea Gyeongsan', site: 'Gyeongsan' },
      null,
    );
    assert.equal(moonCids.includes('imd002'), true, 'Stripping trailing library suffix _a0101_a must recover imd002');
    assert.equal(moonCids.includes('a0101'), false, 'Library suffix a0101 must never be emitted as a sample ID');
    for (const badTail of ['a0101', 'ad500', 'bc500', 'p500']) {
      const c = builder.candidateCidsForBurial(
        { groupId: `Korea_Gyeongsan_imd002_${badTail}`, display: 'South Korea Gyeongsan', site: 'Gyeongsan' },
        null,
      );
      assert.equal(c.includes(badTail), false, `Bare trailing token ${badTail} must never be emitted as a sample ID`);
    }
    // (d2) v4.7.0 multi-token underscore-joined trailing sample IDs recover Blocher, Amvrakia, Portugal, and Moroni burials
    const blocherCids = builder.candidateCidsForBurial(
      { groupId: 'Germany_altheim_EarlyMedieval_p550CE_alh_245', display: 'Germany Altheim', site: 'Altheim' },
      null,
    );
    assert.equal(blocherCids.includes('alh245'), true, '2-token underscore sample ID alh_245 must recover alh245');
    const ptCids = builder.candidateCidsForBurial(
      { groupId: 'Portugal_Alentejo_C_pt_23206_bc_24', display: 'Portugal Torre Velha', site: 'Torre Velha' },
      null,
    );
    assert.equal(ptCids.includes('pt23206'), true, 'Date-stripped 2-token underscore sample ID pt_23206_bc_24 must recover pt23206');
    const k3Cids = builder.candidateCidsForBurial(
      { groupId: 'Spain_Castilla_Medieval_asm_s66_294', display: 'Spain Castilla', site: 'Castilla' },
      null,
    );
    assert.equal(k3Cids.includes('asms66294'), true, '3-token underscore sample ID asm_s66_294 must recover asms66294');
    const amvCids = builder.candidateCidsForBurial(
      { groupId: 'Greece_Epirus_Arta_Ammotopos_LBA_amm_epi_lba_1', display: 'Greece Ammotopos', site: 'Ammotopos' },
      null,
    );
    assert.equal(amvCids.includes('ammepilba1'), true, '4-token underscore sample ID amm_epi_lba_1 must recover ammepilba1');
    const negMultiDateCids = builder.candidateCidsForBurial(
      { groupId: 'Germany_EarlyMedieval_p550CE', display: 'Germany Early Medieval', site: 'Bavaria' },
      null,
    );
    assert.equal(negMultiDateCids.includes('earlymedievalp550ce'), false, 'Date suffix tokens must never form a multi-token sample ID');
    const negMultiNoDigitCids = builder.candidateCidsForBurial(
      { groupId: 'Germany_EarlyMedieval', display: 'Germany Early Medieval', site: 'Bavaria' },
      null,
    );
    assert.equal(negMultiNoDigitCids.includes('germanyearlymedieval'), false, 'Pure country/epoch tokens without digits must never form a multi-token sample ID');

    // (e) loadProjections isolates modern records out of ancient byCid, preserves per-country byCidAll slots, and tracks modernGeoGroups provenance
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'ohge-v440-proj-'));
    try {
      const f = path.join(tmpDir, 'proj.jsonl');
      const lines = [
        JSON.stringify({ sampleId: 'ma112', canonicalIds: ['ma112'], dateType: 'modern', groupName: 'Mlabri', country: 'Thailand', assessment: 'PASS', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-ho-modern', primaryDoi: '10.1038/s42003-025-08073-0' }),
        JSON.stringify({ sampleId: 'cg1', dateType: 'modern', groupName: 'India_Coorg_Kodava', country: 'India', site: 'Kodagu', lat: '12.42', lon: '75.74', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'zenodo-v470-ccby', primaryDoi: '10.1038/s42003-025-08073-0' }),
        JSON.stringify({ sampleId: 'cg2', dateType: 'modern', groupName: 'India_Coorg_Kodava', country: 'India', site: 'Kodagu', lat: '12.42', lon: '75.74', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'zenodo-v470-ccby', primaryDoi: '10.1038/s42003-025-08073-0' }),
        JSON.stringify({ sampleId: 'cg3', dateType: 'modern', groupName: 'India_Coorg_Kodava', country: 'India', site: 'Kodagu', lat: '12.42', lon: '75.74', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'zenodo-v470-ccby', primaryDoi: '10.1016/j.ajhg.2024.10.022' }),
        // Use sampleIds 'zarm1..3' > 'cg1..3' so sampleId pre-sorting puts India before Armenia, proving modernGeoGroups.sort is load-bearing
        JSON.stringify({ sampleId: 'zarm1', dateType: 'modern', groupName: 'Armenia_AJHG2025', country: 'Armenia', site: 'Yerevan', lat: '40.18', lon: '44.51', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'figshare-v470-ccby', primaryDoi: '10.1016/j.ajhg.2024.10.022' }),
        JSON.stringify({ sampleId: 'zarm2', dateType: 'modern', groupName: 'Armenia_AJHG2025', country: 'Armenia', site: 'Yerevan', lat: '40.18', lon: '44.51', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'figshare-v470-ccby', primaryDoi: '10.1016/j.ajhg.2024.10.022' }),
        JSON.stringify({ sampleId: 'zarm3', dateType: 'modern', groupName: 'Armenia_AJHG2025', country: 'Armenia', site: 'Yerevan', lat: '40.18', lon: '44.51', assessment: 'Pass', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'figshare-v470-ccby', primaryDoi: '10.1016/j.ajhg.2024.10.022' }),
        // Bracket 950000 (Pass AADR) between two lower-SNP blank-assessment Poseidon rows so neither first-write-wins nor last-write-wins can pass
        JSON.stringify({ sampleId: 'S40', canonicalIds: ['s40'], dateType: 'C14', groupName: 'Belgium_S40_low1', country: 'Belgium', assessment: '', snpCount: 310000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive' }),
        JSON.stringify({ sampleId: 'S40', canonicalIds: ['s40'], dateType: 'C14', groupName: 'Belgium_S40', country: 'Belgium', assessment: 'Pass', snpCount: 950000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'S40', canonicalIds: ['s40'], dateType: 'C14', groupName: 'Belgium_S40_low2', country: 'Belgium', assessment: '', snpCount: 280000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive' }),
        // Bracket explicit AADR PASS damage-restricted _d library (47k SNPs) between two higher-SNP AADR CRITICAL unfiltered libraries (740k & 800k SNPs)
        JSON.stringify({ sampleId: 'DOG009.AG', canonicalIds: ['dog009'], dateType: 'C14', groupName: 'Netherlands_Mesolithic_unfilt1', country: 'Netherlands', assessment: 'CRITICAL', snpCount: 740000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'DOG009_d.AG', canonicalIds: ['dog009'], dateType: 'C14', groupName: 'Netherlands_Mesolithic_d', country: 'Netherlands', assessment: 'Pass', snpCount: 47000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'DOG009_alt.AG', canonicalIds: ['dog009'], dateType: 'C14', groupName: 'Netherlands_Mesolithic_unfilt2', country: 'Netherlands', assessment: 'CRITICAL', snpCount: 800000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'S40', canonicalIds: ['s40'], dateType: 'C14', groupName: 'Nepal_Samdzong_S40', country: 'Nepal', assessment: 'Pass', snpCount: 450000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive' }),
        JSON.stringify({ sampleId: 'bad_swahili', dateType: 'modern', groupName: 'Faza_Bajun', country: 'Kenya', assessment: 'PASS', snpCount: 120000, alphaLsq: 0.999, coords: badVec, archive: 'aadr-ho-modern' }),
        JSON.stringify({ sampleId: 'ign_mod', dateType: 'modern', groupName: 'Ignore_TestPop', country: 'Kenya', assessment: 'PASS', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-ho-modern' }),
        JSON.stringify({ sampleId: 'IMD002_003.merged', dateType: 'C14', groupName: 'Korea_Silla', country: 'South Korea', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'dryad-v440-cc0' }),
        JSON.stringify({ sampleId: 'EMB001', dateType: 'C14', groupName: 'Embargoed_Sample', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive', primaryDoi: '10.1038/s41586-026-10358-1' }),
        JSON.stringify({ sampleId: 'EMBEXT001', canonicalIds: ['embext001'], dateType: 'C14', groupName: 'Embargoed_External', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive', primaryDoi: '10.1038/s41586-026-10358-1' }),
        JSON.stringify({ sampleId: 'PRE001', dateType: 'C14', groupName: 'Preprint_Sample', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive', primaryDoi: '10.1101/2025.01.01.999999' }),
        JSON.stringify({ sampleId: 'PREEXT001', canonicalIds: ['preext001'], dateType: 'C14', groupName: 'Preprint_External', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive', primaryDoi: '10.1101/2025.01.01.999999' }),
        JSON.stringify({ sampleId: 'BLK001', canonicalIds: ['blk001', 'blk_alias'], dateType: 'C14', groupName: 'Blocked_Alias_Anc', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'BLKMOD001', canonicalIds: ['blkmod001', 'blk_alias'], dateType: 'modern', groupName: 'Blocked_Alias_Mod', country: 'Germany', assessment: 'PASS', snpCount: 120000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-ho-modern' }),
        JSON.stringify({ sampleId: 'EMBSID001.AG', canonicalIds: ['embsid_aadr'], dateType: 'C14', groupName: 'Embargoed_Aadr_Lib', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'aadr-archive' }),
        JSON.stringify({ sampleId: 'EMBSID001.AG', canonicalIds: ['embsid_pub'], dateType: 'C14', groupName: 'Published_Poseidon_Lib', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive', primaryDoi: '10.1186/s13059-025-03707-2' }),
        JSON.stringify({ sampleId: 'UNVER001', canonicalIds: ['unver001'], dateType: 'C14', groupName: 'Unverified_Doi', country: 'Germany', assessment: 'PASS', snpCount: 250000, alphaLsq: 0.999, coords: goodVec, archive: 'community-archive', primaryDoi: '10.9999/fake.unverified.doi' }),
      ];
      writeFileSync(f, lines.join('\n') + '\n', 'utf8');
      const ohgeDec = await import('../dist/ohgeDecode.js');
      assert.throws(() => builder.loadProjections([f]), TypeError, 'loadProjections must fail closed when embargoedDois is omitted');
      assert.throws(() => builder.loadProjections([f], new Set()), TypeError, 'loadProjections must fail closed when embargoedDois is empty');
      const loaded = builder.loadProjections([f], ohgeDec.EMBARGOED_DOI_SET, new Set(['blk_alias']), new Set(['embsid001.ag']));
      assert.equal(loaded.byCidAll.get('s40')?.get('belgium')?.snpCount, 950000, 'byCidAll must pick higher-SNP projection within Belgium regardless of order');
      assert.equal(loaded.byCidAll.get('dog009')?.get('netherlands')?.sampleId, 'DOG009_d.AG', 'Explicit PASS _d library must strictly outrank higher-SNP CRITICAL unfiltered libraries in any order');
      // Verify strict total preorder (zero Condorcet cycle, permutation-invariant across all 6 permutations)
      const tri = [
        { sampleId: 'P_47k', archive: 'aadr-archive', assessment: 'Pass', snpCount: 47000 },
        { sampleId: 'B_500k', archive: 'community-archive', assessment: '', snpCount: 500000 },
        { sampleId: 'C_740k', archive: 'aadr-archive', assessment: 'CRITICAL', snpCount: 740000 },
      ];
      const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
      for (const perm of perms) {
        let best = null;
        for (const idx of perm) if (builder.isBetterProjection(tri[idx], best)) best = tri[idx];
        assert.equal(best?.sampleId, 'B_500k', `isBetterProjection must be permutation-invariant (perm=${perm.join(',')})`);
        let hiSnp = null;
        for (const idx of perm) if (builder.isHigherSnpProjection(tri[idx], hiSnp)) hiSnp = tri[idx];
        assert.equal(hiSnp?.sampleId, 'C_740k', `isHigherSnpProjection must be permutation-invariant (perm=${perm.join(',')})`);
      }
      assert.equal(loaded.byCidAll.get('s40')?.get('nepal')?.snpCount, 450000, 'byCidAll must retain Nepal S40 slot without cross-country overwrite');
      assert.deepEqual(
        loaded.modernGeoGroups.map(g => g.groupName),
        ['Armenia_AJHG2025', 'India_Coorg_Kodava'],
        'modernGeoGroups must be deterministically sorted by (country, groupName) even when sampleIds sort inversely',
      );
      const coorgGeo = loaded.modernGeoGroups.find(g => g.groupName === 'India_Coorg_Kodava');
      assert.ok(coorgGeo, 'Expected n>=3 modernGeoGroups entry for India_Coorg_Kodava');
      assert.equal(coorgGeo.primaryDoi, '10.1038/s42003-025-08073-0');
      assert.deepEqual(coorgGeo.dois, ['10.1016/j.ajhg.2024.10.022', '10.1038/s42003-025-08073-0']);
      assert.equal(coorgGeo.spdx, 'CC-BY-4.0');
      assert.equal(loaded.byCid.has('ma112'), false, 'Modern records must never enter ancient byCid');
      assert.equal(loaded.byCid.has('emb001'), false, 'Embargoed DOI projections must be rejected fail-closed');
      assert.equal(loaded.byCid.has('pre001'), false, 'Preprint DOI projections must be rejected fail-closed');
      assert.equal(loaded.byCid.has('blk001'), false, 'Ancient records matching blockedCids alias must be rejected fail-closed');
      assert.equal(loaded.byCid.has('blk_alias'), false, 'Blocked alias key must never enter ancient byCid');
      assert.equal(loaded.byCid.has('embsid_aadr'), false, 'aadr-archive record matching blockedSampleIds must be rejected fail-closed');
      assert.equal(loaded.byCid.has('embsid_pub'), true, 'Independent non-AADR Poseidon archive library must not be collaterally blocked by aadr-archive blockedSampleIds');
      assert.equal(loaded.modernCentroids.has('c:germany|blocked_alias_mod'), false, 'Modern records matching blockedCids alias must be rejected fail-closed');
      assert.equal(loaded.modernCentroids.has('c:kenya|faza_bajun'), false, 'Exploded modern coords must be rejected');
      assert.equal(loaded.modernCentroids.has('c:kenya|ignore_testpop'), false, '^Ignore_ modern groups must be filtered');
      assert.equal(loaded.modernCentroids.has('c:thailand|mlabri'), true, 'Valid modern record must populate modernCentroids');
      assert.equal(loaded.byCid.has('imd002'), true, 'Merged ancient ID must index constituent imd002');
      assert.equal(loaded.byCid.has('imd003'), true, 'Merged ancient ID must index constituent imd003');

      // (e2) collectPublishedExternalCids + loadAadrDoiMap fail-closed embargo scoping (non-tautological mutation guards)
      // Include embargoed & preprint DOIs in knownCit so ONLY the explicit embargoedDois/PREPRINT_DOI_RE guards can reject embext001/preext001
      const knownCit = new Map([
        ['10.1186/s13059-025-03707-2', ['10.1186/s13059-025-03707-2', 'Roca-Rada', 2025, 'Portugal', 'Genome Biology']],
        ['10.1038/s42003-025-08073-0', ['10.1038/s42003-025-08073-0', 'Mukhopadhyay', 2025, 'Coorgs', 'Comm Bio']],
        ['10.1016/j.ajhg.2024.10.022', ['10.1016/j.ajhg.2024.10.022', 'Hovhannisyan', 2025, 'Armenians', 'AJHG']],
        ['10.1038/s41586-026-10358-1', ['10.1038/s41586-026-10358-1', 'Embargoed', 2026, 'Embargoed', 'Nature']],
        ['10.1101/2025.01.01.999999', ['10.1101/2025.01.01.999999', 'Preprint', 2025, 'Preprint', 'bioRxiv']],
      ]);
      const extScan = builder.collectPublishedExternalCids([f], knownCit, ohgeDec.EMBARGOED_DOI_SET);
      assert.equal(extScan.hasAadrArchiveRecords, true, 'Must detect aadr-archive records');
      assert.equal(extScan.cids.has('embsidpub'), true, 'Verified CC-BY-4.0 community-archive record must enter publishedExternalCids');
      assert.equal(extScan.cids.has('unver001'), false, 'Unverified DOI record must NOT enter publishedExternalCids');
      assert.equal(extScan.cids.has('ma112'), false, 'aadr-ho-modern record with verified DOI must NOT enter publishedExternalCids');
      assert.equal(extScan.cids.has('embext001'), false, 'Non-AADR embargoed DOI record must NOT enter publishedExternalCids even if present in knownCitations');
      assert.equal(extScan.cids.has('preext001'), false, 'Non-AADR preprint DOI record must NOT enter publishedExternalCids even if present in knownCitations');

      assert.throws(
        () => builder.loadAadrDoiMap(path.join(tmpDir, 'does_not_exist.tsv'), knownCit, ohgeDec.EMBARGOED_DOI_SET, extScan.cids),
        RangeError,
        'loadAadrDoiMap must reject non-existent non-.janno path fail-closed',
      );
      const nonJannoPath = path.join(tmpDir, 'AADR_test.tsv');
      writeFileSync(nonJannoPath, 'Poseidon_ID\tPublication\n', 'utf8');
      assert.throws(
        () => builder.loadAadrDoiMap(nonJannoPath, knownCit, ohgeDec.EMBARGOED_DOI_SET, extScan.cids),
        RangeError,
        'loadAadrDoiMap must reject non-.janno file paths fail-closed',
      );
      const jannoNoBibPath = path.join(tmpDir, 'AADR_nobib.janno');
      writeFileSync(jannoNoBibPath, 'Poseidon_ID\tPublication\n', 'utf8');
      assert.throws(
        () => builder.loadAadrDoiMap(jannoNoBibPath, knownCit, ohgeDec.EMBARGOED_DOI_SET, extScan.cids),
        RangeError,
        'loadAadrDoiMap must reject .janno missing sibling .bib file fail-closed',
      );

      const jannoPath = path.join(tmpDir, 'AADR_test.janno');
      const bibPath = path.join(tmpDir, 'AADR_test.bib');
      writeFileSync(
        bibPath,
        [
          '@article{Embargo2026, doi = {10.1038/s41586-026-10358-1}}',
          '@article{Roca2025, doi = {10.1186/s13059-025-03707-2}}',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        jannoPath,
        [
          'Poseidon_ID\tAADR_Individual_ID\tAADR_Genetic_ID\tPublication',
          'EMBAADR1.AG\tEMBAADR1\tEMBAADR1.AG\tEmbargo2026',
          'EMBSID001.AG\tEMBSID_PUB\tEMBSID001.AG\tEmbargo2026',
          'CLEAN001.AG\tCLEAN001\tCLEAN001.AG\tRoca2025',
        ].join('\n') + '\n',
        'utf8',
      );
      const aadrMap = builder.loadAadrDoiMap(jannoPath, knownCit, ohgeDec.EMBARGOED_DOI_SET, extScan.cids);
      assert.equal(aadrMap.blockedCids.has('embaadr1'), true, 'AADR-only embargoed individual must remain in blockedCids');
      assert.equal(aadrMap.blockedSampleIds.has('embaadr1.ag'), true, 'AADR-only embargoed library must be in blockedSampleIds');
      assert.equal(aadrMap.blockedCids.has('embsidpub'), false, 'Pre-embargo published Poseidon skeleton must not be collaterally blocked in blockedCids');
      assert.equal(aadrMap.blockedSampleIds.has('embsid001.ag'), true, 'Embargoed AADR replacement library must still be blocked in blockedSampleIds');
      assert.equal(aadrMap.doiMap.get('clean001'), '10.1186/s13059-025-03707-2');

      // (e3) prunePostUpgradeDuplicates drops same-person duplicates across trackBRows, rawOpenPca25Burials, burialById, and cidToBurialId
      const ledger = readLedger();
      const firstPerson = ledger.find(
        p => p.ids[0] && p.ids[0].length >= 6 && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.date) && p.dois.length > 0,
      );
      assert.ok(firstPerson, 'Expected a dated ledger person with DOI');
      const dupIdA = firstPerson.ids[0];
      const dupRowA = {
        id: 'tb_keep_a',
        groupId: `Site_${dupIdA}`,
        display: `Site ${dupIdA}`,
        country: 'Europe',
        site: firstPerson.place || 'SiteA',
        epoch: 'medieval',
        lat: firstPerson.lat,
        lon: firstPerson.lon,
        dateMeanCe: Math.round(firstPerson.date),
        n: 1,
        coords: goodVec,
        primaryDoi: firstPerson.dois[0],
        dois: [firstPerson.dois[0]],
      };
      const dupRowB = { ...dupRowA, id: 'v4_new_dup_b', groupId: `${dupRowA.groupId}_dup` };
      const trackARows = [];
      const trackBRows = [dupRowA, dupRowB];
      const rawOpenPca25Burials = [{ id: dupRowA.id }, { id: dupRowB.id }];
      const legacyTrackABurials = [];
      const burialById = new Map([
        [dupRowA.id, { id: dupRowA.id }],
        [dupRowB.id, { id: dupRowB.id }],
      ]);
      const cidToBurialId = new Map([[dupIdA.toLowerCase(), dupRowB.id]]);
      const pruned = builder.prunePostUpgradeDuplicates({
        trackARows,
        trackBRows,
        rawOpenPca25Burials,
        legacyTrackABurials,
        burialById,
        cidToBurialId,
        ledger,
      });
      assert.equal(pruned.droppedIds.size, 1, 'Expected exactly 1 same-person duplicate pruned');
      assert.equal(trackBRows.length, 1, 'Only 1 surviving burial must remain in trackBRows');
      assert.equal(rawOpenPca25Burials.length, 1, 'Pruned burial must be removed from rawOpenPca25Burials');
      assert.equal(burialById.size, 1, 'Pruned burial must be removed from burialById');
      assert.equal(cidToBurialId.get(dupIdA.toLowerCase()), trackBRows[0].id, 'cidToBurialId must re-point to surviving burial');

      // (e4) validateDatasetLicenseMeta / assertCommercialSafeLicenseMeta fails closed on embargoed DOIs and non-string sourceUrl/primaryDois
      const licMod = await import('../dist/licenseMeta.js');
      const baseEntry = { ...licMod.getDatasetLicenseMeta('m89Wave3aShards') };
      assert.throws(
        () => licMod.assertCommercialSafeLicenseMeta({ ...baseEntry, datasetId: 123 }),
        RangeError,
        'Non-string datasetId must fail closed',
      );
      assert.throws(
        () => licMod.assertCommercialSafeLicenseMeta({ ...baseEntry, datasetId: '   ' }),
        RangeError,
        'Whitespace-only datasetId must fail closed',
      );
      assert.throws(
        () => licMod.assertCommercialSafeLicenseMeta({ ...baseEntry, sourceUrl: 123 }),
        RangeError,
        'Non-string sourceUrl must fail closed',
      );
      assert.throws(
        () => licMod.assertCommercialSafeLicenseMeta({ ...baseEntry, primaryDois: [456] }),
        RangeError,
        'Non-string primaryDois element must fail closed',
      );
      assert.throws(
        () => licMod.assertCommercialSafeLicenseMeta({ ...baseEntry, primaryDois: ['10.1038/s41586-026-10358-1'] }),
        RangeError,
        'Embargoed DOI in licenseMeta must fail closed',
      );

      // Preserve uppercase _LC (Late Chalcolithic) while rejecting _cont/_contam and lowercase _lc per field
      assert.equal(builder.hasContamOrLowCovTag('Anatolia_LC', 'Turkey Barcin LC (3800 BCE)'), false);
      assert.equal(builder.hasContamOrLowCovTag('Turkey_Barcin_LC_i1584', 'Barcin_LC'), false);
      assert.equal(builder.hasContamOrLowCovTag('Italy_IA_cont', 'Italy Rome (300 BCE)'), true);
      assert.equal(builder.hasContamOrLowCovTag('Italy_IA_contam.SG', 'Italy Rome'), true);
      assert.equal(builder.hasContamOrLowCovTag('Spain_Med_lc', 'Spain Toledo (1100 CE)'), true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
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

  it('v4.8.0: verifies HYDE 3.3 population-weighted deficit matrix invariants and ENA BAM range-fetch projector self-test', async () => {
    const { runSpatialCoverageAudit } = await import('../scripts/check-spatial-coverage.mjs');
    const report = await runSpatialCoverageAudit();
    assert.equal(report.ok, true, `Spatial coverage audit failed: ${report.failures.join('; ')}`);
    assert.equal(report.cells.length, 42);
    const epochActiveTot = new Map();
    for (const cell of report.cells) {
      epochActiveTot.set(cell.epoch, (epochActiveTot.get(cell.epoch) ?? 0) + cell.activeSites);
    }
    const hydeSumByEpoch = new Map();
    for (const cell of report.cells) {
      assert.ok(Number.isFinite(cell.hydePopShare) && cell.hydePopShare > 0 && cell.hydePopShare < 1);
      const epTot = epochActiveTot.get(cell.epoch) ?? 0;
      const expectedShare = epTot > 0 ? cell.activeSites / epTot : 0;
      assert.equal(
        cell.activeAnchorShare,
        Number(expectedShare.toFixed(4)),
        `activeAnchorShare mismatch on ${cell.epoch}/${cell.worldScope}`,
      );
      if (cell.activeSites === 0) {
        assert.equal(cell.deficitRatio, null, `Zero-anchor cell ${cell.epoch}/${cell.worldScope} must report null deficitRatio`);
      } else {
        assert.equal(
          cell.deficitRatio,
          Number((cell.hydePopShare / expectedShare).toFixed(2)),
          `deficitRatio mismatch on ${cell.epoch}/${cell.worldScope}`,
        );
      }
      hydeSumByEpoch.set(cell.epoch, (hydeSumByEpoch.get(cell.epoch) ?? 0) + cell.hydePopShare);
    }
    for (const [ep, sum] of hydeSumByEpoch.entries()) {
      assert.ok(Math.abs(sum - 1.0) < 1e-6, `HYDE 3.3 shares for ${ep} must sum to 1.0, got ${sum}`);
    }

    const bamScript = readFileSync(path.join(REPO_ROOT, 'scripts', 'bam-pileup-project-openpca25.py'), 'utf8');
    assert.ok(bamScript.includes('ALLOWED_REMOTE_HOSTS'), 'BAM projector must enforce remote host allowlist');
    assert.ok(bamScript.includes('VALID_DOI_RE') && bamScript.includes('PREPRINT_DOI_RE'), 'BAM projector must enforce canonical DOI & preprint regex');
    assert.ok(
      bamScript.includes('10.1038/s41586-026-10358-1') && bamScript.includes('10.64898/2026.08.03.742615'),
      'BAM projector must reject both embargoed DOIs',
    );
    assert.ok(bamScript.includes('MAX_BGZF_UNCOMPRESSED = 65_536'), 'BAM projector must cap BGZF decompression at 64 KiB');
    assert.equal(/[A-Za-z]:\\/.test(bamScript), false, 'BAM projector must contain zero hardcoded Windows backslash paths');
    assert.equal(/\b[A-Za-z]:\//.test(bamScript), false, 'BAM projector must contain zero hardcoded Windows forward-slash paths');
  });

  it('v4.8.1: runs ENA BAM projector --self-test behaviorally, verifies curated-over-BAM & DOI guards, and validates Track B Wave 2 burials', async () => {
    const { execFileSync } = await import('node:child_process');
    const pyScript = path.join(REPO_ROOT, 'scripts', 'bam-pileup-project-openpca25.py');
    let selfTestOut = '';
    let ranPy = false;
    let compiledPy = false;
    for (const pyBin of ['python3', 'python', 'py']) {
      try {
        execFileSync(pyBin, ['-m', 'py_compile', pyScript], { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
        compiledPy = true;
      } catch (err) {
        if (err && err.code === 'ENOENT') continue;
        throw err;
      }
      try {
        selfTestOut = execFileSync(pyBin, [pyScript, '--self-test'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });
        ranPy = true;
        break;
      } catch (err) {
        const msg = `${err?.stderr ?? ''}${err?.stdout ?? ''}`;
        if (/ModuleNotFoundError:\s*No module named ['"](?:numpy|scipy)['"]/i.test(msg)) continue;
        throw err;
      }
    }
    assert.ok(compiledPy, 'Python bytecode syntax check (py_compile) must pass on bam-pileup-project-openpca25.py');
    if (ranPy) {
      assert.ok(selfTestOut.includes('[SELF-TEST PASS]'), `Expected [SELF-TEST PASS], got: ${selfTestOut}`);
    }

    const { normalizeAndCheckDoi, isBetterProjection, loadProjections } = await import('../scripts/build-m89-site-averages.mjs');
    const { EMBARGOED_DOI_SET } = await import('../dist/ohgeDecode.js');
    for (const embDoi of [
      '10.1038/s41586-026-10358-1/suppl',
      'doi:10.1038/s41586-026-10358-1',
      'https://doi.org/10.1038/s41586-026-10358-1#MOESM1',
      '10.1038/s41586-026-10358-1?ref=1',
      'doi:https://doi.org/10.1038/s41586-026-10358-1',
    ]) {
      const rEmb = normalizeAndCheckDoi(embDoi, EMBARGOED_DOI_SET);
      assert.equal(rEmb.blocked, true, `Expected blocked=true for ${embDoi}`);
      assert.equal(rEmb.embargoed, true, `Expected embargoed=true for ${embDoi}`);
    }
    const rPre = normalizeAndCheckDoi('10.31234/osf.io/abcde', EMBARGOED_DOI_SET);
    assert.equal(rPre.blocked, true);
    assert.equal(rPre.preprint, true);
    assert.equal(normalizeAndCheckDoi('10.1038%252Fs41586-026-10358-1', EMBARGOED_DOI_SET).blocked, true);
    const mappedPub = normalizeAndCheckDoi('doi:https://doi.org/10.1101/2025.02.28.640770', EMBARGOED_DOI_SET);
    assert.equal(mappedPub.blocked, false);
    assert.equal(mappedPub.embargoed, false);
    assert.equal(mappedPub.preprint, false);
    assert.equal(mappedPub.doi, '10.1038/s41586-026-11198-9');
    // Curated >=30k AADR genotypes must strictly outrank raw ENA BAM pileups even with higher estimated snpCount
    const curatedAadr = { archive: 'aadr-archive', assessment: 'Pass', snpCount: 55_000, dateMedian: '1429', sampleId: 'I19550.AG' };
    const rawBam = { archive: 'ena-bam-v481', assessment: 'Pass', snpCount: 68_665, dateMedian: '1429', sampleId: 'I19550' };
    assert.equal(isBetterProjection(rawBam, curatedAadr), false);
    assert.equal(isBetterProjection(curatedAadr, rawBam), true);
    // 3-archive permutation invariance: all 6 orders of [aadr_outlier, community_non_outlier, ena_bam_winner] must preserve isOutlier=true
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const os = await import('node:os');
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ohge-perm-'));
    try {
      const fAadr = path.join(tmpDir, 'aadr.jsonl');
      const fComm = path.join(tmpDir, 'comm.jsonl');
      const fBam = path.join(tmpDir, 'bam.jsonl');
      const zeroVec = new Array(25).fill(0.01);
      writeFileSync(
        fAadr,
        `${JSON.stringify({ archive: 'aadr-archive', package: 'AADR', sampleId: 'TEST999.AG', canonicalIds: ['test999'], groupName: 'Test_Site_oNearEast', country: 'Tanzania', snpCount: 20_000, alphaLsq: 0.98, assessment: 'Pass', coords: zeroVec })}\n`,
      );
      writeFileSync(
        fComm,
        `${JSON.stringify({ archive: 'community-archive', package: 'TestComm', sampleId: 'TEST999.SG', canonicalIds: ['test999'], groupName: 'Tanzania_Swahili', country: 'Tanzania', snpCount: 25_000, alphaLsq: 0.985, assessment: 'Pass', coords: zeroVec })}\n`,
      );
      writeFileSync(
        fBam,
        `${JSON.stringify({ archive: 'ena-bam-v481', package: 'Brielle2023_SwahiliCoast_ENA', primaryDoi: '10.1038/s41586-023-05754-w', sampleId: 'TEST999', canonicalIds: ['test999'], groupName: 'Tanzania_Swahili', country: 'Tanzania', snpCount: 55_000, alphaLsq: 0.99, assessment: 'Pass', coords: zeroVec })}\n`,
      );
      const perms = [
        [fAadr, fComm, fBam],
        [fAadr, fBam, fComm],
        [fComm, fAadr, fBam],
        [fComm, fBam, fAadr],
        [fBam, fAadr, fComm],
        [fBam, fComm, fAadr],
      ];
      for (const order of perms) {
        const res = loadProjections(order, EMBARGOED_DOI_SET);
        assert.equal(res.byCid.get('test999')?.archive, 'ena-bam-v481');
        assert.equal(res.byCid.get('test999')?.isOutlier, true, `byCid lost isOutlier on order ${order.map(p => path.basename(p)).join('->')}`);
        assert.equal(res.byCidAll.get('test999')?.get('tanzania')?.isOutlier, true, `byCidAll lost isOutlier on order ${order.map(p => path.basename(p)).join('->')}`);
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    const { M89_CITATIONS } = await import('../dist/m89Citations.js');
    assert.ok('10.1038/s41598-026-66094-z' in M89_CITATIONS, 'Missing Vukovic 2026 SW Britain DOI');
    assert.ok('10.3389/fgene.2026.1864752' in M89_CITATIONS, 'Missing Gothic Migration Bulgaria 2026 DOI');

    const { M89_SHARD_MANIFEST } = await import('../dist/m89Manifest.js');
    const { decodeM89ShardBytes, decodeM89SharedDictBytes } = await import('../dist/m89Loader.js');
    const dict = decodeM89SharedDictBytes(new Uint8Array(readFileSync(path.join(REPO_ROOT, 'shards', 'm89', 'shared-dict.ohge'))));
    const expectedBurials = new Map([
      ['i40573', { epoch: 'migration', doi: '10.3389/fgene.2026.1864752', date: 348, min: 320, max: 375 }],
      ['i40357', { epoch: 'migration', doi: '10.3389/fgene.2026.1864752', date: 420, min: 350, max: 489 }],
      ['i40932', { epoch: 'migration', doi: '10.3389/fgene.2026.1864752', date: 420, min: 350, max: 489 }],
      ['cfa006', { epoch: 'copper_bronze', doi: '10.1038/s41598-026-66094-z' }],
      ['khf001', { epoch: 'copper_bronze', doi: '10.1038/s41598-026-66094-z' }],
    ]);
    const found = new Set();
    for (const entry of M89_SHARD_MANIFEST.shards) {
      if (entry.track !== 'track_b' || entry.worldScope !== 'europe' || (entry.epoch !== 'migration' && entry.epoch !== 'copper_bronze')) continue;
      const dec = decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(REPO_ROOT, 'shards', 'm89', ...entry.shardPath.split('/')))),
        dict,
      );
      assert.equal(dec.header.basisCode, 3);
      for (const row of dec.pooledRows) {
        const g = row.groupId.toLowerCase();
        for (const [id, spec] of expectedBurials) {
          if (new RegExp(`(?:^|_)${id}(?:$|_)`).test(g)) {
            assert.equal(entry.epoch, spec.epoch, `${id} in wrong epoch`);
            assert.ok(row.dois.includes(spec.doi), `${id} missing DOI ${spec.doi}`);
            assert.equal(row.spdx, 'CC-BY-4.0', `${id} must carry CC-BY-4.0 SPDX`);
            assert.ok(Array.isArray(row.coords) && row.coords.length === 25 && row.coords.every(Number.isFinite), `${id} invalid 25D OpenPCA-25 coords`);
            if (spec.date !== undefined) {
              assert.equal(row.dateMeanCe, spec.date);
              assert.equal(row.cal14cMinCe, spec.min);
              assert.equal(row.cal14cMaxCe, spec.max);
            }
            found.add(id);
          }
        }
      }
    }
    assert.deepEqual([...found].sort(), [...expectedBurials.keys()].sort(), 'All 5 Wave 2 net-new ENA BAM burials must decode in Track B with OpenPCA-25 coords');
    // Verify published AADR outlier I19550 remains strictly quarantined (isOutlier = true)
    const ssaMed = decodeM89ShardBytes(
      'track-b-open-pooled/medieval/sub_saharan_africa.ohge',
      new Uint8Array(readFileSync(path.join(REPO_ROOT, 'shards', 'm89', 'track-b-open-pooled', 'medieval', 'sub_saharan_africa.ohge'))),
      dict,
    );
    const i19550 = ssaMed.pooledRows.find(r => r.groupId.toLowerCase().includes('19550'));
    assert.ok(i19550 && i19550.isOutlier === true, 'Published outlier I19550 (Tanzania_Swahili-oNearEast) must remain quarantined');
  });

  it('v4.8.2: verifies pure-stdlib CRAM/PMD/uniparental self-tests, full BAM+CRAM projector self-test, and diff-mode check-pre-crs pass & mutation rejection', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
    const os = await import('node:os');
    const { runPreCrsAudit } = await import('../scripts/check-pre-crs.mjs');

    // 1. All three Python harvester modules compile cleanly and contain zero hardcoded Windows drive paths
    const pyFiles = ['ohge_cram_reader.py', 'ohge_pmd_uniparental.py', 'bam-pileup-project-openpca25.py'].map(f =>
      path.join(REPO_ROOT, 'scripts', f),
    );
    for (const f of pyFiles) {
      const txt = readFileSync(f, 'utf8');
      assert.equal(/(?:[A-Za-z]:\\|\b[A-Za-z]:\/)/.test(txt), false, `${path.basename(f)} must contain zero hardcoded drive paths`);
    }
    const pyBins = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python', 'py'];
    const pyCheck = 'import sys\nfor p in sys.argv[1:]:\n compile(open(p, encoding="utf-8").read(), p, "exec")\n';
    let cramOut = '';
    let pmdOut = '';
    let selfTestOut = '';
    let compiledAll = false;
    let ranStdlibTests = false;
    let ranFullSelfTest = false;
    for (const pyBin of pyBins) {
      try {
        execFileSync(pyBin, ['-I', '-S', '-c', pyCheck, ...pyFiles], { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
        compiledAll = true;
      } catch (err) {
        const msg = String(err?.stderr || err?.message || err);
        if ((err && err.code === 'ENOENT') || /Microsoft Store|was not found; run without arguments/i.test(msg)) continue;
        throw err;
      }
      // Pure-stdlib CRAM and PMD/uniparental self-tests run unconditionally even without numpy/scipy (e.g. GitHub Actions CI)
      if (!ranStdlibTests) {
        cramOut = execFileSync(pyBin, ['-B', pyFiles[0], '--self-test'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });
        pmdOut = execFileSync(pyBin, ['-B', pyFiles[1], '--self-test'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });
        ranStdlibTests = true;
      }
      try {
        selfTestOut = execFileSync(pyBin, ['-B', pyFiles[2], '--self-test'], { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] });
        ranFullSelfTest = true;
        break;
      } catch (err) {
        const msg = `${err?.stderr ?? ''}${err?.stdout ?? ''}`;
        if (!/ModuleNotFoundError:\s*No module named ['"](?:numpy|scipy)['"]/i.test(msg)) throw err;
      }
    }
    assert.ok(compiledAll && ranStdlibTests, 'All v4.8.2 Python modules must pass syntax check and pure-stdlib self-tests');
    assert.ok(cramOut.includes('[CRAM SELF-TEST PASS]'), `Expected [CRAM SELF-TEST PASS]: ${cramOut}`);
    assert.ok(pmdOut.includes('[PMD-UNIPARENTAL SELF-TEST PASS]'), `Expected [PMD-UNIPARENTAL SELF-TEST PASS]: ${pmdOut}`);
    if (ranFullSelfTest) {
      assert.ok(selfTestOut.includes('[SELF-TEST PASS]'), `Missing [SELF-TEST PASS]: ${selfTestOut}`);
      assert.ok(selfTestOut.includes('Y=R1b-U106'), `Expected simultaneous chrY call in self-test: ${selfTestOut}`);
      assert.ok(selfTestOut.includes('mt=H'), `Expected simultaneous chrM call in self-test: ${selfTestOut}`);
      assert.ok(selfTestOut.includes('pmd=PASS_ANCIENT_PMD'), `Expected PMD authenticity pass in self-test: ${selfTestOut}`);
      assert.ok(selfTestOut.includes('[FAIL-PMD] MOD_CONTAM'), `Expected fail-closed PMD rejection of modern contamination: ${selfTestOut}`);
    }

    // 2. Diff-scoped check-pre-crs passes cleanly on live worktree
    const preCrsRes = runPreCrsAudit(REPO_ROOT);
    assert.equal(preCrsRes.ok, true, `check-pre-crs failed: ${JSON.stringify(preCrsRes.findings)}`);

    // 3. Diff-mode mutation test inside a real temp git repo: catches TS any, Markdown em-dash/filler/frontmatter, CRAM magic, .env, Python syntax error, and drive path
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ohge-precrs-diff-mut-'));
    try {
      execFileSync('git', ['-C', tmpDir, 'init', '-q'], { stdio: 'ignore', timeout: 10_000 });
      mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'scripts', 'sub'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
      mkdirSync(path.join(tmpDir, 'bin'), { recursive: true });
      writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo', version: '4.8.2', license: 'Apache-2.0', dependencies: {}, scripts: {} }));
      writeFileSync(path.join(tmpDir, 'CITATION.cff'), 'cff-version: 1.2.0\nlicense: MIT\nversion: 1.0.0\n');
      writeFileSync(path.join(tmpDir, 'package-lock.json'), JSON.stringify({ name: 'demo', packages: { '': { note: ['C:', 'Users', 'alice', 'secret'].join('\\') } } }));
      writeFileSync(path.join(tmpDir, 'src', 'bad.ts'), 'export const x: any = 1;\n');
      writeFileSync(path.join(tmpDir, 'docs', 'bad.md'), '# Missing frontmatter \u2014 utilize\n```txt\nMIT License\n```\n');
      writeFileSync(path.join(tmpDir, 'scripts', 'sub', 'bad.py'), 'STAGE = "C:\\\\bad\\\\path"\ndef broken(:\n');
      writeFileSync(path.join(tmpDir, 'fake.bin'), Buffer.from([0x43, 0x52, 0x41, 0x4d, 0x03, 0x00]));
      writeFileSync(path.join(tmpDir, '.env'), 'SECRET=1\n');
      const rsid25 = Array.from({ length: 26 }, (_, i) => `rs${1000 + i}\t1\t${10000 + i * 10}\tAA`).join('\n');
      writeFileSync(path.join(tmpDir, 'tests', 'leaked_utf16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(rsid25, 'utf16le')]));
      const mutRes = runPreCrsAudit(tmpDir);
      assert.equal(mutRes.mode, 'diff', 'Temp git repo must exercise default diff mode');
      assert.equal(mutRes.ok, false, 'Diff-mode mutation test must fail closed');
      for (const expectedRule of [
        'forbidden-explicit-any',
        'missing-doc-frontmatter',
        'banned-dash',
        'banned-filler-word',
        'contradictory-oss-license',
        'citation-license-parity',
        'citation-version-parity',
        'local-os-path',
        'tabular-rsid-microarray',
        'cram-magic',
        'env-file-disallowed',
        'python-hardcoded-drive-path',
        'python-syntax-error',
      ]) {
        assert.ok(mutRes.findings.some(f => f.rule === expectedRule), `Diff-mode mutation missed rule ${expectedRule}: ${JSON.stringify(mutRes.findings)}`);
      }
      // Verify --full mode also enforces CITATION.cff license & version parity
      const fullMut = runPreCrsAudit(tmpDir, { full: true });
      assert.equal(fullMut.ok, false);
      assert.ok(fullMut.findings.some(f => f.rule === 'citation-license-parity'), 'Full mode must catch CITATION.cff license drift');
      assert.ok(fullMut.findings.some(f => f.rule === 'citation-version-parity'), 'Full mode must catch CITATION.cff version drift');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('v4.9.0: verifies multi-ethnic Guizhou Hmong-Mien modern cohorts, Ladakh South Asia relocation guard, Lower Austria EBA upgrades, and Piast Poland native OpenPCA-25 burials', async () => {
    const builder = await import('../scripts/build-m89-site-averages.mjs');
    const pool = await import('../dist/siteStratumPool.js');
    const yNorm = await import('../dist/yCladeNormalizer.js');
    const ohgeDec = await import('../dist/ohgeDecode.js');

    // (1) projectionAssessRank, isBetterProjection, and isHigherCuratedSnpProjection total preorder
    assert.equal(builder.projectionAssessRank({ assessment: 'Pass' }), 1);
    assert.equal(builder.projectionAssessRank({ assessment: 'PROVISIONAL_PASS' }), 1);
    assert.equal(builder.projectionAssessRank({ assessment: '' }), 1);
    assert.equal(builder.projectionAssessRank({ assessment: 'Questionable' }), 0);
    assert.equal(builder.projectionAssessRank({ assessment: 'CRITICAL' }), 0);
    assert.equal(builder.projectionAssessRank({ assessment: 'CONTAMINATED' }), 0);
    assert.equal(
      builder.isBetterProjection(
        { sampleId: 'A_pass_d', archive: 'aadr-archive', assessment: 'Pass', snpCount: 150000 },
        { sampleId: 'A_q', archive: 'aadr-archive', assessment: 'Questionable', snpCount: 400000 },
      ),
      true,
      'Explicit PASS library must always beat higher-SNP Questionable library within same canonical ID',
    );
    assert.equal(
      builder.isHigherCuratedSnpProjection(
        { sampleId: 'KPL001.AG', archive: 'aadr-archive', assessment: 'Questionable', snpCount: 593698, basisSnpCount: 132079 },
        { sampleId: 'KPL001', archive: 'community-archive', assessment: '', snpCount: 572074, basisSnpCount: 76568 },
      ),
      true,
      'Cross-alias curated projection selector prefers higher-SNP healthy Questionable library over strand-depleted unassessed library',
    );
    assert.equal(
      builder.isHigherCuratedSnpProjection(
        { sampleId: 'WEHR_1564.AG', archive: 'aadr-archive', assessment: 'Questionable', snpCount: 600000, basisSnpCount: 132000 },
        { sampleId: 'WEHR_1564_d.AG', archive: 'aadr-archive', assessment: 'Pass', snpCount: 150000, basisSnpCount: 33000 },
      ),
      false,
      'Cross-alias selector must never let a higher-SNP Questionable library override an explicit Pass library',
    );
    assert.equal(
      builder.isHigherCuratedSnpProjection(
        { sampleId: 'HUGO_180Sk1.AG', archive: 'aadr-archive', assessment: 'PROVISIONAL_PASS', snpCount: 73269, basisSnpCount: 16419 },
        { sampleId: 'HUGO_180Sk1_d', archive: 'community-archive', assessment: '', snpCount: 78861, basisSnpCount: 12376 },
      ),
      true,
      'Cross-alias selector prefers healthy-overlap Pass library over strand-depleted (basisSnpCount/snpCount < 0.16) unassessed library',
    );
    assert.equal(
      builder.isHigherCuratedSnpProjection(
        { sampleId: 'Cur_40k', archive: 'aadr-archive', assessment: 'Pass', snpCount: 40000 },
        { sampleId: 'Bam_500k', archive: 'ena-bam-v490', assessment: 'Pass', snpCount: 500000 },
      ),
      true,
      'Curated >=30k matrix must always beat raw ENA BAM pileup across alias CIDs',
    );
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'Pass', snpCount: 100000, basisSnpCount: 22000 }), 2);
    assert.equal(builder.projectionNonCriticalRank({ assessment: '', snpCount: 100000, basisSnpCount: 22000 }), 2);
    assert.equal(builder.projectionNonCriticalRank({ assessment: '', snpCount: 100000, basisSnpCount: 10000 }), 1);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'Questionable' }), 1);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'CRITICAL' }), 0);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'QUESTIONABLE_CRITICAL' }), 0);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'CONTAMINATED' }), 0);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'FAIL' }), 0);
    assert.equal(builder.projectionNonCriticalRank({ assessment: 'IGNORE' }), 0);
    for (const badAssess of ['CRITICAL', 'QUESTIONABLE_CRITICAL', 'CONTAMINATED', 'FAIL', 'IGNORE', 'UNKNOWN_QC']) {
      for (const goodAssess of ['Pass', '', 'Questionable']) {
        assert.equal(
          builder.isHigherCuratedSnpProjection(
            { sampleId: 'Bad_600k', archive: 'aadr-archive', assessment: badAssess, snpCount: 600000 },
            { sampleId: 'Good_300k', archive: 'aadr-archive', assessment: goodAssess, snpCount: 300000 },
          ),
          false,
          `Cross-alias selector must never let ${badAssess} override ${goodAssess || '<unassessed>'}`,
        );
      }
    }

    // (2) Behavioral unit tests for resolveGuardedRelocation (distance, border, label-pin, and valid move)
    const placeCheck = await import('../scripts/m89-place-check.mjs');
    const realBorders = placeCheck.readBorders();
    const realLabelPlaces = placeCheck.readLabelPlaces();
    const ladakhRow = {
      country: 'India',
      site: 'Gashu Lhabrog (Old Lady Spider Cave), Ladakh',
      groupId: 'India_Ladakh_OldLadySpiderCave_1500BP_I36565',
      display: 'India Gashu Lhabrog (Old Lady Spider Cave), Ladakh',
      lat: 34.542,
      lon: 75.9899,
    };
    const syntheticLabelPlaces = [
      { start: 'India_Ladakh_OldLadySpiderCave', site: 'Gashu Lhabrog (Old Lady Spider Cave), Ladakh', lat: 34.542, lon: 75.9899, km: 15 },
    ];
    const emptyLocalities = new Map();
    // (a) Reject > 250 km relocation
    const farReloc = builder.resolveGuardedRelocation(
      ladakhRow,
      { lat: '30.0', lon: '75.9', site: 'FarSite' },
      { borders: realBorders, labelPlaces: [], localities: emptyLocalities, haversineDistanceKm: pool.haversineDistanceKm },
    );
    assert.equal(farReloc.relocated, false);
    assert.equal(farReloc.lat, 34.542);
    // (b) Reject out-of-border relocation (placeProblems)
    const oobReloc = builder.resolveGuardedRelocation(
      { ...ladakhRow, lat: 35.5, lon: 75.9 },
      { lat: '37.2', lon: '75.9', site: 'OutsideBorder' },
      { borders: realBorders, labelPlaces: [], localities: emptyLocalities, haversineDistanceKm: pool.haversineDistanceKm },
    );
    assert.equal(oobReloc.relocated, false);
    assert.equal(oobReloc.lat, 35.5);
    // (c) Reject relocation contradicting verified label-pin geometry (placeFromLabel)
    const labelContradict = builder.resolveGuardedRelocation(
      ladakhRow,
      { lat: '34.25', lon: '76.85', site: 'Ladakh' },
      { borders: realBorders, labelPlaces: syntheticLabelPlaces, localities: emptyLocalities, haversineDistanceKm: pool.haversineDistanceKm },
    );
    assert.equal(labelContradict.relocated, false);
    assert.equal(labelContradict.lat, 34.542);
    // (d) Accept valid <= 250 km in-border relocation with no label contradiction
    const okReloc = builder.resolveGuardedRelocation(
      { country: 'India', site: 'GenericSite', groupId: 'India_Generic_s1', display: 'India Generic', lat: 28.6, lon: 77.2 },
      { lat: '28.8', lon: '77.3', site: 'RefinedValley' },
      { borders: realBorders, labelPlaces: realLabelPlaces, localities: emptyLocalities, haversineDistanceKm: pool.haversineDistanceKm },
    );
    assert.equal(okReloc.relocated, true);
    assert.equal(okReloc.lat, 28.8);
    assert.equal(okReloc.lon, 77.3);
    assert.equal(okReloc.site, 'RefinedValley');

    // (3) Behavioral unit tests for selectAdmittedModernGeoGroups (multi-ethnic same-DOI preservation + dedup)
    const unitCoords = Array.from({ length: 25 }, (_, i) => (i === 0 ? 0.05 : 0.001));
    const existingByCountry = new Map([['china', { scope: 'east_asia', lat: 25.5, lon: 106.5 }]]);
    const knownCit = new Set(['10.1186/s12915-025-02287-8', '10.1038/s41467-025-00001-x']);
    const admittedMod = builder.selectAdmittedModernGeoGroups(
      [
        { country: 'China', groupName: 'China_Guizhou_Miao_Ceheng', site: 'Ceheng, Guizhou', lat: 24.98, lon: 105.81, n: 30, primaryDoi: '10.1186/s12915-025-02287-8', dois: ['10.1186/s12915-025-02287-8'], spdx: 'CC-BY-4.0', coords: unitCoords },
        { country: 'China', groupName: 'China_Guizhou_Bouyei_Ceheng', site: 'Ceheng, Guizhou', lat: 24.98, lon: 105.81, n: 33, primaryDoi: '10.1186/s12915-025-02287-8', dois: ['10.1186/s12915-025-02287-8'], spdx: 'CC-BY-4.0', coords: unitCoords },
        { country: 'China', groupName: 'China_Guizhou_Miao_Ceheng', site: 'Ceheng, Guizhou', lat: 24.98, lon: 105.81, n: 30, primaryDoi: '10.1186/s12915-025-02287-8', dois: ['10.1186/s12915-025-02287-8'], spdx: 'CC-BY-4.0', coords: unitCoords },
        { country: 'China', groupName: 'China_Preexisting_Doi_Pop', site: 'Beijing', lat: 30.0, lon: 110.0, n: 20, primaryDoi: '10.1038/s41467-025-00001-x', dois: ['10.1038/s41467-025-00001-x'], spdx: 'CC-BY-4.0', coords: unitCoords },
      ],
      {
        existingModernKeys: new Set(),
        existingModernTrackBCountryDois: new Set(['china|10.1038/s41467-025-00001-x']),
        knownCitations: knownCit,
        embargoedDois: ohgeDec.EMBARGOED_DOI_SET,
        existingByCountry,
        borders: realBorders,
        dedupeLeadingCountryPrefix: yNorm.dedupeLeadingCountryPrefix,
      },
    );
    assert.deepEqual(
      admittedMod.map(r => r.groupId),
      ['China_Guizhou_Miao_Ceheng', 'China_Guizhou_Bouyei_Ceheng'],
      'selectAdmittedModernGeoGroups must admit all distinct ethnic populations under one (country, DOI) while blocking exact duplicates and pre-existing Track B (country, DOI) cohorts',
    );
    assert.equal(admittedMod.every(r => r.excludeFromKde === false), true);

    // (4) Locked v4.9.0 M89 shard manifest & Wave 3 cohort assertions
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, EXPECTED_M89_CORPUS_VERSION);
    assert.equal(manifest.totalUniqueCohorts, 30833);
    assert.equal(manifest.totalUniqueIndividuals, 71215);
    assert.equal(manifest.projectedAncientBurials, 18650);
    assert.equal(manifest.activeSiteAnchors, 4835);
    assert.equal(manifest.openPca25SiteAnchors, 4315);
    assert.equal(manifest.combinedUniqueDois, 452);
    assert.ok(manifest.totalOhgeBytes <= 2_600_000);
    assert.ok(manifest.vectorRmse25d <= 0.00015);

    const sharedDict = m89Loader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
    );
    const hmongRows = [];
    const ladakhRows = [];
    const ladakhPools = [];
    const austriaRows = [];
    const piastRows = [];
    for (const entry of manifest.shards) {
      if (entry.track !== 'track_b') continue;
      const dec = m89Loader.decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/')))),
        sharedDict,
      );
      for (const r of dec.pooledRows) {
        if (!Array.isArray(r.coords) || r.coords.length !== 25) continue;
        if (entry.epoch === 'modern' && r.primaryDoi === '10.1186/s12915-025-02287-8') hmongRows.push(r);
        if (entry.epoch !== 'modern') {
          const hasLadakhDoi = r.primaryDoi === '10.1126/sciadv.aeb3636' || (r.dois ?? []).includes('10.1126/sciadv.aeb3636');
          if (r.groupId.startsWith('SitePool_')) {
            if (hasLadakhDoi) ladakhPools.push(r);
          } else {
            if (hasLadakhDoi) ladakhRows.push(r);
            if (r.primaryDoi === '10.1038/s41467-025-67906-y') austriaRows.push(r);
            if (r.primaryDoi === '10.1038/s41467-026-71457-1') piastRows.push(r);
          }
        }
      }
    }

    assert.equal(hmongRows.length, 6, `Expected all 6 Guizhou Hmong-Mien modern cohorts, got ${hmongRows.length}`);
    assert.equal(new Set(hmongRows.map(r => r.groupId)).size, 6, 'All 6 Guizhou Hmong-Mien modern cohorts must have distinct groupIds');
    assert.equal(hmongRows.every(r => r.excludeFromKde === false && r.spdx === 'CC-BY-4.0'), true);
    assert.equal(hmongRows.reduce((s, r) => s + r.n, 0), 164, 'Expected 164 Guizhou Hmong-Mien modern individuals');
    assert.ok(ladakhRows.length >= 2, `Expected >= 2 native OpenPCA-25 Ladakh South Asia burials (I36565 & I36566), got ${ladakhRows.length}`);
    for (const lr of ladakhRows) {
      assert.ok(
        lr.primaryDoi === '10.1126/sciadv.aeb3636' || (lr.dois ?? []).includes('10.1126/sciadv.aeb3636'),
        `Ladakh burial ${lr.groupId} must cite 10.1126/sciadv.aeb3636`,
      );
      assert.ok(
        Math.hypot(lr.lat - 34.542, lr.lon - 75.9899) < 0.05,
        `Ladakh burial ${lr.groupId} drifted off Old Lady Spider Cave verified coordinates: (${lr.lat}, ${lr.lon})`,
      );
    }
    assert.ok(ladakhPools.length >= 1, 'Expected native OpenPCA-25 Ladakh SitePool_T2 anchor');
    assert.ok(austriaRows.length >= 10, `Expected >= 10 native OpenPCA-25 Lower Austria EBA burials, got ${austriaRows.length}`);
    assert.ok(piastRows.length >= 1, `Expected >= 1 native OpenPCA-25 Piast Poland burial, got ${piastRows.length}`);
  });

  it('v4.10.0: verifies formatBurialGroupId, resolveBurialDateWindow, Himachal Pradesh South Asia recovery, Ibiza, Lower Austria EBA, Sarmatian, and Machu Picchu native OpenPCA-25 cohorts', async () => {
    const builder = await import('../scripts/build-m89-site-averages.mjs');
    const recMod = await import('../scripts/m89-archive-reconcile.mjs');

    // (1) formatBurialGroupId: TitleCase mid-label containment must still append trailing lowercase sample code
    assert.equal(builder.formatBurialGroupId('India_Kibber_Modern', 'Kibber'), 'India_Kibber_Modern_kibber');
    assert.equal(builder.formatBurialGroupId('India_Tashigang_EarlyMiddleAges', 'Tashigang'), 'India_Tashigang_EarlyMiddleAges_tashigang');
    assert.equal(builder.formatBurialGroupId('India_Kibber_Modern_kibber', 'Kibber'), 'India_Kibber_Modern_kibber');
    assert.equal(builder.formatBurialGroupId('kibber', 'Kibber'), 'kibber');
    assert.equal(
      recMod.namesBurial({ groupId: builder.formatBurialGroupId('India_Kibber_Modern', 'Kibber'), site: 'Kibber (Himachal Pradesh)' }),
      true,
      'Formatted burial groupId must satisfy namesBurial()',
    );

    // (2) resolveBurialDateWindow: ledger first, then projection median, then span midpoint <= 1000 yr, fail-closed otherwise
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: 798, lo: 705, hi: 878 }, { dateMedian: '900' }),
      { dateMeanCe: 798, cal14cMinCe: 705, cal14cMaxCe: 878, source: 'ledger' },
    );
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: Number.NaN, lo: Number.NaN, hi: Number.NaN }, { dateMedian: '275', dateStart: '100', dateStop: '450' }),
      { dateMeanCe: 275, cal14cMinCe: 100, cal14cMaxCe: 450, source: 'projection_median' },
    );
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '', dateStart: '400', dateStop: '600' }),
      { dateMeanCe: 500, cal14cMinCe: 400, cal14cMaxCe: 600, source: 'projection_midpoint' },
    );
    assert.equal(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '', dateStart: '200', dateStop: '1500' }),
      null,
      'Midpoint fallback must reject non-prehistoric spans > 1000 yr',
    );
    assert.equal(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '', dateStart: '600', dateStop: '400' }),
      null,
      'Midpoint fallback must reject reversed dateStart > dateStop',
    );
    assert.equal(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '500', dateStart: '600', dateStop: '400' }),
      null,
      'Median fallback must reject reversed dateStart > dateStop fail-closed',
    );
    assert.equal(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '1500', dateStart: '100', dateStop: '400' }),
      null,
      'Median fallback must reject post-clamp non-prehistoric spans > 1000 yr',
    );
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: '-4500', dateStart: '-5200', dateStop: '-3800' }),
      { dateMeanCe: -4500, cal14cMinCe: -5200, cal14cMaxCe: -3800, source: 'projection_median' },
      'Prehistoric (< -3000 CE) spans > 1000 yr remain permitted',
    );
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: null, lo: '', hi: false }, { dateMedian: '275', dateStart: '100', dateStop: '450' }),
      { dateMeanCe: 275, cal14cMinCe: 100, cal14cMaxCe: 450, source: 'projection_median' },
      'null/blank/boolean ledger dates must not coerce to 0 CE',
    );
    assert.deepEqual(
      builder.resolveBurialDateWindow({ date: 798, lo: null, hi: '' }, { dateMedian: '900' }),
      { dateMeanCe: 798, cal14cMinCe: 798, cal14cMaxCe: 798, source: 'ledger' },
      'null/blank ledger lo/hi must not widen bounds to 0 CE',
    );
    assert.equal(builder.resolveBurialDateWindow({ date: Number.NaN }, { dateMedian: 'n/a', dateStart: '', dateStop: '' }), null);

    // (2b) DS-01 & DS-02: kinship-annotation CID stripping and alpha-only trailing lowercase sample codes
    const mtwapaTiers = builder.candidateCidTiersForBurial(
      { groupId: 'Kenya_Mtwapa_Swahili_1d.or.2d.rel.I21475_i19419', display: 'Kenya Mtwapa I19419', site: 'Mtwapa' },
      { ids: ['i19419'] },
    );
    assert.deepEqual(mtwapaTiers.authoritative, ['i19419'], 'Kinship relation annotation I21475 must never pollute authoritative CIDs of I19419');
    assert.equal(mtwapaTiers.fallback.includes('i21475'), false, 'Kinship relation annotation I21475 must not enter fallback CIDs');
    const devilsTiers = builder.candidateCidTiersForBurial(
      { groupId: 'Russia_DevilsCave_N_sister.NEO236.mother.NEO238.SG_neo237', display: 'Russia DevilsCave neo237', site: 'DevilsCave' },
      { ids: ['neo237'] },
    );
    assert.equal(devilsTiers.authoritative.includes('neo236') || devilsTiers.fallback.includes('neo236'), false);
    assert.equal(devilsTiers.authoritative.includes('neo238') || devilsTiers.fallback.includes('neo238'), false);
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'India_Tashigang_EarlyMiddleAges_tashigang', display: 'India Tashigang', site: 'Tashigang' }, null).includes('tashigang'),
      true,
      'Alpha-only trailing lowercase sample code tashigang must resolve on rebuild',
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'India_Kibber_Modern_kibber', display: 'India Kibber', site: 'Kibber' }, null).includes('kibber'),
      true,
      'Alpha-only trailing lowercase sample code kibber must resolve on rebuild',
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Greece_Ten_Pel_LHellenisticERoman_tenpellhellenisticeroman', display: 'Greece Tenea', site: 'Tenea' }, null).includes('tenpellhellenisticeroman'),
      true,
      'Alpha-only trailing lowercase sample code tenpellhellenisticeroman must resolve on rebuild',
    );

    // (3) Locked v4.11.0 shard manifest & recovered cohort invariants
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(manifest.version, EXPECTED_M89_CORPUS_VERSION);
    assert.equal(manifest.totalUniqueCohorts, 30833);
    assert.equal(manifest.totalUniqueIndividuals, 71215);
    assert.equal(manifest.projectedAncientBurials, 18650);
    assert.equal(manifest.activeSiteAnchors, 4835);
    assert.equal(manifest.openPca25SiteAnchors, 4315);
    assert.equal(manifest.combinedUniqueDois, 452);
    assert.ok((manifest.activeSiteAnchorsByScope?.south_asia ?? 0) >= 38);

    const sharedDict = m89Loader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
    );
    const himachalRows = [];
    const ibizaRows = [];
    const austriaRows = [];
    const sarmatianRows = [];
    const machuRows = [];
    let mtwapaI19419 = null;
    let mtwapaS24981 = null;
    let greeceTeneaAlpha = null;
    let saMigAnchors = 0;
    let saOpenPca25Anchors = 0;
    for (const entry of manifest.shards) {
      const dec = m89Loader.decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/')))),
        sharedDict,
      );
      for (const r of dec.pooledRows) {
        if (!Array.isArray(r.coords) || r.coords.length !== 25) continue;
        if (entry.epoch === 'migration' && entry.worldScope === 'south_asia' && r.groupId.startsWith('SitePool_') && !r.excludeFromKde) {
          saMigAnchors += 1;
        }
        if (entry.track === 'track_b' && entry.worldScope === 'south_asia' && r.groupId.startsWith('SitePool_') && !r.excludeFromKde) {
          saOpenPca25Anchors += 1;
        }
        if (entry.track !== 'track_b' || entry.epoch === 'modern' || r.groupId.startsWith('SitePool_')) continue;
        if (r.primaryDoi === '10.1126/sciadv.adu9625' && /kibber|tashigang/i.test(r.groupId)) himachalRows.push(r);
        if (r.primaryDoi === '10.1038/s41467-026-70615-9') ibizaRows.push(r);
        if (r.primaryDoi === '10.1038/s41467-025-67906-y') austriaRows.push(r);
        if (r.primaryDoi === '10.1016/j.cell.2025.05.009') sarmatianRows.push(r);
        if (r.primaryDoi === '10.1126/sciadv.adg3377') machuRows.push(r);
        if (r.groupId === 'Kenya_Mtwapa_Swahili_1d.or.2d.rel.I21475_i19419') mtwapaI19419 = r;
        if (r.groupId.includes('s24981') && r.country === 'Kenya') mtwapaS24981 = r;
        if (r.groupId === 'Greece_Ten_Pel_LHellenisticERoman_tenpellhellenisticeroman') greeceTeneaAlpha = r;
      }
    }
    assert.ok(saMigAnchors >= 8, `Expected >= 8 active South Asia Migration anchors, got ${saMigAnchors}`);
    assert.ok(saOpenPca25Anchors >= 37, `Expected >= 37 native OpenPCA-25 South Asia anchors, got ${saOpenPca25Anchors}`);
    assert.equal(himachalRows.some(r => /kibber/i.test(r.groupId)), true, 'Expected recovered Himachal Pradesh Kibber burial');
    assert.equal(himachalRows.some(r => /tashigang/i.test(r.groupId)), true, 'Expected recovered Himachal Pradesh Tashigang burial');
    assert.ok(mtwapaI19419 && mtwapaS24981, 'Both Kenya Mtwapa relatives I19419 and I21475 (s24981) must remain distinct Track B burials');
    assert.ok(
      Math.hypot(...mtwapaI19419.coords.map((v, i) => v - mtwapaS24981.coords[i])) > 0.03,
      'I19419 must retain its own 25D vector distinct from relative I21475 (s24981)',
    );
    assert.ok(greeceTeneaAlpha, 'Alpha-only Greece_Ten_Pel_LHellenisticERoman_tenpellhellenisticeroman burial must survive rebuilds');
    assert.ok(ibizaRows.length >= 5, `Expected >= 5 native OpenPCA-25 Medieval Islamic Ibiza burials, got ${ibizaRows.length}`);
    assert.ok(austriaRows.length >= 23, `Expected >= 23 native OpenPCA-25 Lower Austria EBA burials, got ${austriaRows.length}`);
    assert.ok(sarmatianRows.length >= 153, `Expected >= 153 native OpenPCA-25 Carpathian Sarmatian/Hun burials, got ${sarmatianRows.length}`);
    assert.ok(machuRows.length >= 30, `Expected >= 30 native OpenPCA-25 Cusco/Machu Picchu burials, got ${machuRows.length}`);
  });

  it('v4.11.0: verifies isValidBurialSampleCode, isValidCountryName, case-insensitive formatBurialGroupId, 2-char candidateCidTiersForBurial, Edmond CC0/CC-BY upgrades, and St. Marys City Colonial Maryland cohort', async () => {
    const builder = await import('../scripts/build-m89-site-averages.mjs');

    // (1) Universal 2-character alphanumeric burial code validation (excluding oN/pN/tN/vN/w5, control chars, proto keys)
    assert.equal(builder.isValidBurialSampleCode('L1'), true);
    assert.equal(builder.isValidBurialSampleCode('U2'), true);
    assert.equal(builder.isValidBurialSampleCode('C3'), true);
    assert.equal(builder.isValidBurialSampleCode('S8'), true);
    assert.equal(builder.isValidBurialSampleCode('F9'), true);
    assert.equal(builder.isValidBurialSampleCode('I15286'), true);
    assert.equal(builder.isValidBurialSampleCode('o1'), false);
    assert.equal(builder.isValidBurialSampleCode('O2'), false);
    assert.equal(builder.isValidBurialSampleCode('p1'), false);
    assert.equal(builder.isValidBurialSampleCode('P9'), false);
    assert.equal(builder.isValidBurialSampleCode('t2'), false);
    assert.equal(builder.isValidBurialSampleCode('v2'), false);
    assert.equal(builder.isValidBurialSampleCode('w5'), false);
    assert.equal(builder.isValidBurialSampleCode('W5'), false);
    assert.equal(builder.isValidBurialSampleCode('ab'), false);
    assert.equal(builder.isValidBurialSampleCode('12'), false);
    assert.equal(builder.isValidBurialSampleCode('___'), false);
    assert.equal(builder.isValidBurialSampleCode('__proto__'), false);
    assert.equal(builder.isValidBurialSampleCode('constructor'), false);
    assert.equal(builder.isValidBurialSampleCode('prototype'), false);
    assert.equal(builder.isValidBurialSampleCode('L1\n'), false);
    assert.equal(builder.isValidBurialSampleCode(''), false);
    assert.equal(builder.isValidBurialSampleCode(null), false);

    // (2) Universal country validation accepting canonical 3-letter names ('USA', 'UAE') while rejecting placeholders/control/proto
    assert.equal(builder.isValidCountryName('USA'), true);
    assert.equal(builder.isValidCountryName('UAE'), true);
    assert.equal(builder.isValidCountryName('United States'), true);
    assert.equal(builder.isValidCountryName('US'), false);
    assert.equal(builder.isValidCountryName('..'), false);
    assert.equal(builder.isValidCountryName('...'), false);
    assert.equal(builder.isValidCountryName('---'), false);
    assert.equal(builder.isValidCountryName('123'), false);
    assert.equal(builder.isValidCountryName('NA'), false);
    assert.equal(builder.isValidCountryName('n/a'), false);
    assert.equal(builder.isValidCountryName('none'), false);
    assert.equal(builder.isValidCountryName('Unknown'), false);
    assert.equal(builder.isValidCountryName('__proto__'), false);
    assert.equal(builder.isValidCountryName('constructor'), false);
    assert.equal(builder.isValidCountryName('prototype'), false);
    assert.equal(builder.isValidCountryName('\x00\x01\x02'), false);
    assert.equal(builder.isValidCountryName('US\nA'), false);
    assert.equal(builder.isValidCountryName(''), false);
    assert.equal(builder.isValidCountryName(null), false);

    // (3) Digit-gated case-insensitive trailing-ID deduplication & fail-closed guards in formatBurialGroupId
    assert.equal(
      builder.formatBurialGroupId('USA_Maryland_StMarysCity_Colonial_I15286', 'I15286'),
      'USA_Maryland_StMarysCity_Colonial_I15286',
    );
    assert.equal(
      builder.formatBurialGroupId('Bulgaria_Gothic_Migration_I40929', 'I40929'),
      'Bulgaria_Gothic_Migration_I40929',
    );
    assert.equal(
      builder.formatBurialGroupId('Nepal_EIA_L1', 'L1'),
      'Nepal_EIA_L1',
    );
    assert.equal(
      builder.formatBurialGroupId('India_Kibber', 'Kibber'),
      'India_Kibber_kibber',
    );
    assert.equal(
      builder.formatBurialGroupId('Nepal_EIA', 'L1'),
      'Nepal_EIA_l1',
    );
    assert.equal(builder.formatBurialGroupId(Object.create(null), 'L1'), '');
    assert.equal(builder.formatBurialGroupId('Site', Object.create(null)), 'Site');
    assert.equal(builder.formatBurialGroupId('US\x00A', 'L1'), '');
    assert.equal(builder.formatBurialGroupId('__proto__', 'L1'), '');
    assert.equal(builder.formatBurialGroupId('Site', '__proto__'), 'Site');
    assert.equal(builder.formatBurialGroupId('_', 'proto__'), '');
    assert.equal(builder.formatBurialGroupId('__proto', '_'), '');

    // (4) 2-character alphanumeric trailing sample code recovery, AADR extract immunity, & fail-closed guards in candidateCidTiersForBurial
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Nepal_EIA_l1', display: 'Nepal Lubrak', site: 'Lubrak' }, null).includes('l1'),
      true,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Nepal_EIA_L1', display: 'Nepal Lubrak', site: 'Lubrak' }, null).includes('l1'),
      true,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Nepal_LateC_u2', display: 'Nepal Suila', site: 'Suila' }, null).includes('u2'),
      true,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Site_c3', display: 'Site', site: 'Site' }, null).includes('c3'),
      true,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Site_s42334_c3', display: 'Site', site: 'Site' }, null).includes('c3'),
      false,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Argentina_La Lechuza_s42334_y1_e2_t2', display: 'Argentina La Lechuza', site: 'La Lechuza' }, null).includes('t2'),
      false,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Turkey_Site_o1', display: 'Turkey Site', site: 'Site' }, null).includes('o1'),
      false,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Turkey_Site_p1', display: 'Turkey Site', site: 'Site' }, null).includes('p1'),
      false,
    );
    assert.deepEqual(builder.candidateCidTiersForBurial(null, null), { authoritative: [], fallback: [] });
    assert.deepEqual(builder.candidateCidTiersForBurial({ groupId: Object.create(null) }, null), { authoritative: [], fallback: [] });
    assert.deepEqual(builder.candidateCidTiersForBurial({ groupId: 'Site_\x00_l1', display: '' }, null), { authoritative: [], fallback: [] });
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Site_constructor', display: '' }, null).includes('constructor'),
      false,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'A_constructor_.AG-1', display: '' }, null).includes('constructor'),
      false,
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'A_prototype_.SG-1', display: '' }, null).includes('prototype'),
      false,
    );
    assert.deepEqual(builder.candidateCidTiersForBurial({ groupId: '', display: '' }, { ids: ['__proto__'] }), { authoritative: [], fallback: [] });
    assert.doesNotThrow(() =>
      builder.candidateCidTiersForBurial(
        { groupId: 'Nepal_EIA_l1', id: Object.create(null), site: Object.create(null), country: Object.create(null), n: Object.create(null) },
        null,
      ),
    );
    assert.equal(
      builder.candidateCidsForBurial({ groupId: 'Nepal_EIA_l1', id: 'I12345\u0000', site: 'Lubrak' }, null).includes('i12345'),
      false,
    );
    assert.equal(builder.archiveSpdx('edmond-v411-cc0'), 'CC0-1.0');
    assert.equal(builder.archiveSpdx('edmond-v411-ccby'), 'CC-BY-4.0');
    assert.equal(builder.archiveSpdx('ena-bam-v411'), 'CC-BY-4.0');

    // (4b) resolveGuardedRelocation with real readBorders/readLabelPlaces: reject specific->placeholder, allow placeholder->specific
    const { readBorders, readLabelPlaces } = await import('../scripts/m89-place-check.mjs');
    const relocDeps = {
      borders: readBorders(),
      labelPlaces: readLabelPlaces(),
      localities: new Map(),
      haversineDistanceKm: pool.haversineDistanceKm,
    };
    const relocAquae = builder.resolveGuardedRelocation(
      { country: 'Bulgaria', site: 'Aquae Calidae', lat: 42.617, lon: 27.4, groupId: 'Bulgaria_AquaeCalidae_i40575', display: 'Bulgaria Aquae Calidae' },
      { site: 'Northern Bulgaria', lat: '43.2', lon: '25.6' },
      relocDeps,
    );
    assert.equal(relocAquae.relocated, false);
    assert.equal(relocAquae.site, 'Aquae Calidae');
    assert.equal(relocAquae.lat, 42.617);
    const relocPositive = builder.resolveGuardedRelocation(
      { country: 'Bulgaria', site: 'Northern Bulgaria', lat: 43.2, lon: 25.6, groupId: 'Bulgaria_Migration_i40575', display: 'Bulgaria Northern Bulgaria' },
      { site: 'Aquae Calidae', lat: '42.617', lon: '27.4' },
      relocDeps,
    );
    assert.equal(relocPositive.relocated, true);
    assert.equal(relocPositive.site, 'Aquae Calidae');
    assert.equal(relocPositive.lat, 42.617);

    // (5) Live v4.11.0 shard invariants for St. Mary's City, Edmond Nepal/Jomon/Siberia upgrades, Bulgaria Gothic, & El Mollar
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    const sharedDict = m89Loader.decodeM89SharedDictBytes(
      new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge'))),
    );
    const stMarysRows = [];
    const funadomariRows = [];
    const lubrakRows = [];
    const suilaRows = [];
    const bulgariaGothicRows = [];
    let samdzongS40 = null;
    let elMollarI19263 = null;
    let laLechuzaS42334 = null;
    let aquaeCalidaeRows = 0;
    let elMollarAnchor = false;
    let northernBulgariaAnchor = false;
    let funadomariAnchor = false;
    let suilaOpenPcaAnchor = false;
    let lubrakOpenPcaAnchor = false;
    let chokhopaniT2Anchor = false;
    for (const entry of manifest.shards) {
      if (entry.track !== 'track_b' || entry.epoch === 'modern') continue;
      const dec = m89Loader.decodeM89ShardBytes(
        entry.shardPath,
        new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/')))),
        sharedDict,
      );
      for (const r of dec.pooledRows) {
        if (r.groupId === 'Argentina_La Lechuza_s42334_y1_e2_t2') laLechuzaS42334 = r;
        if (!Array.isArray(r.coords) || r.coords.length !== 25) continue;
        if (r.groupId.startsWith('SitePool_') && !r.excludeFromKde) {
          if (/El_Mollar/i.test(r.groupId)) elMollarAnchor = true;
          if (/Northern_Bulgaria/i.test(r.groupId)) northernBulgariaAnchor = true;
          if (/Funadomari/i.test(r.groupId) && r.groupId.startsWith('SitePool_T2_')) funadomariAnchor = true;
          if (/Nepal_Suila/i.test(r.groupId) && r.groupId.startsWith('SitePool_T2_')) suilaOpenPcaAnchor = true;
          if (/Nepal_Lubrak/i.test(r.groupId)) lubrakOpenPcaAnchor = true;
          if (entry.epoch === 'iron_age' && /Nepal_Chokhopani/i.test(r.groupId) && r.groupId.startsWith('SitePool_T2_')) chokhopaniT2Anchor = true;
          continue;
        }
        if (r.primaryDoi === '10.1016/j.cub.2026.04.046') {
          stMarysRows.push(r);
          assert.equal(/_(i\d+)_\1$/i.test(r.groupId), false, `Doubled sample suffix on ${r.groupId}`);
        }
        if ((r.dois || []).includes('10.47248/hpgg2303040008')) funadomariRows.push(r);
        if (r.groupId === 'Nepal_EIA_l1' || r.groupId === 'Nepal_EIA_l2') lubrakRows.push(r);
        if (r.groupId === 'Nepal_LateC_u1' || r.groupId === 'Nepal_LateC_u2') suilaRows.push(r);
        if (r.groupId === 'Nepal_1500BP_s40_p400CE' && (r.dois || []).includes('10.1093/gbe/evae063')) samdzongS40 = r;
        if (r.groupId === 'Argentina_Tucuman_1600BP_i19263') elMollarI19263 = r;
        if (r.primaryDoi === '10.3389/fgene.2026.1864752') {
          bulgariaGothicRows.push(r);
          assert.equal(/_(i\d+)_\1$/i.test(r.groupId), false, `Doubled sample suffix on ${r.groupId}`);
          if (/AquaeCalidae/i.test(r.groupId)) {
            aquaeCalidaeRows += 1;
            assert.equal(r.site, 'Aquae Calidae', `Aquae Calidae burial ${r.groupId} must not relocate to ${r.site}`);
          }
        }
      }
    }
    assert.ok(stMarysRows.length >= 25, `Expected >= 25 native OpenPCA-25 St. Marys City Maryland burials, got ${stMarysRows.length}`);
    assert.equal(funadomariRows.length, 2, 'Expected 2 Funadomari Jomon Japan OpenPCA-25 upgrades');
    assert.equal(lubrakRows.length, 2, 'Expected 2 Lubrak Nepal OpenPCA-25 upgrades (l1, l2)');
    assert.equal(suilaRows.length, 2, 'Expected 2 Suila Nepal OpenPCA-25 upgrades (u1, u2)');
    assert.ok(samdzongS40, 'Expected Samdzong Nepal s40 OpenPCA-25 upgrade carrying 10.1093/gbe/evae063');
    assert.ok(bulgariaGothicRows.length >= 6, `Expected >= 6 native OpenPCA-25 Gothic Migration Bulgaria burials, got ${bulgariaGothicRows.length}`);
    assert.ok(aquaeCalidaeRows >= 2, `Expected >= 2 Aquae Calidae Gothic burials, got ${aquaeCalidaeRows}`);
    assert.ok(elMollarI19263, 'El Mollar I19263 must retain its native OpenPCA-25 vector');
    assert.ok(laLechuzaS42334, 'Expected La Lechuza s42334_y1_e2_t2 row in Track B shard');
    assert.equal(laLechuzaS42334.coords, null, 'La Lechuza s42334_y1_e2_t2 must not hijack El Mollar via _t2');
    assert.equal(elMollarAnchor, true, 'El Mollar active anchor must remain intact');
    assert.equal(northernBulgariaAnchor, false, 'Coarse Northern Bulgaria placeholder must not spawn a misplaced anchor');
    assert.equal(funadomariAnchor, true, 'Japan/Funadomari must emit a native OpenPCA-25 Tier-2 anchor');
    assert.equal(suilaOpenPcaAnchor, true, 'Nepal/Suila must emit a native OpenPCA-25 Tier-2 anchor');
    assert.equal(lubrakOpenPcaAnchor, true, 'Nepal/Lubrak must emit a native OpenPCA-25 anchor');
    assert.equal(chokhopaniT2Anchor, true, 'Nepal/Chokhopani Iron Age must upgrade to a native OpenPCA-25 Tier-2 anchor');
  });
});
