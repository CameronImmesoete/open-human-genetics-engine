import assert from 'node:assert/strict';
import { EXPECTED_ENGINE_VERSION } from './helpers/parityManifest.mjs';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(moduleFile) {
  return import(pathToFileURL(path.join(DIST_DIR, moduleFile)).href);
}

const g25 = await importDist('index.js');
const extCorpus = await importDist('extendedCorpus.js');
const corpusShards = await importDist('corpusShards.js');
const { runCorpusAnomalyAudit } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'audit-corpus-anomalies.mjs')).href);
const { scanText } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-public-leaks.mjs')).href);
const { readLocalFileJailed, PATH_OUTSIDE_ALLOWED_ROOT } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'path-jail.mjs')).href);
const { CLI_VERSION } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { attachStdioLoop, handleMcpMessage, MCP_TOOLS, SERVER_INFO } = await import(
  pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href,
);

describe('m35-2: Permanent Systemic Corpus Anomaly Gate & Oslo/Scandinavia Regression', () => {
  it('enforces 0 unvetted n <= 2 350 km raw spatial bullseyes, 0 modeled lead-group bullseyes, and 0 high-gap n <= 2 outliers across all 7 scopes x 5 epochs', async () => {
    const report = await runCorpusAnomalyAudit();
    assert.equal(report.totalAudited, extCorpus.EXTENDED_CORPUS_STATS.totalCombinedCount);
    assert.deepEqual(
      report.spatialBullseyes.map(r => `${r.worldScope}/${r.epoch}:${r.id}(${r.rawKey}, dLoc=${r.dToLocal}, z=${r.localZ})`),
      [],
      'Expected 0 unvetted n <= 2 350 km raw spatial bullseyes',
    );
    assert.deepEqual(
      report.modeledBullseyes.map(r => `${r.worldScope}/${r.epoch}:${r.id}(${r.rawKey}, dLoc=${r.dToLocal})`),
      [],
      'Expected 0 unvetted n <= 2 350 km modeled lead-group bullseyes',
    );
    const highGapNLe2 = report.groupDiscordant.filter(
      r => !r.isCore && r.n <= 2 && !r.allowlisted && r.dOwn >= 0.14 && r.gap >= 0.08,
    );
    assert.deepEqual(
      highGapNLe2.map(r => `${r.worldScope}/${r.epoch}:${r.id}(${r.rawKey}, gap=${r.gap})`),
      [],
      'Expected 0 unallowlisted n <= 2 shard cohorts with dOwn >= 0.14 and gap >= 0.08',
    );
  });

  it('verifies all systemic m35-2 taxonomy reclassifications across Europe, East Asia, SEA, SSA, South Asia, and Americas', () => {
    const allAnc = extCorpus.ALL_ANCIENT_COHORTS;
    const allMod = extCorpus.ALL_MODERN_POPULATIONS;

    // Ukraine Trypillia Copper/Bronze -> Balkan & Carpathian BA (never Yamnaya Steppe)
    const trypillia = allAnc.filter(c => c.epoch === 'copper_bronze' && /ukraine.*trypillia/i.test(c.rawKey));
    assert.ok(trypillia.length >= 3, 'Expected Ukraine Trypillia cohorts in copper_bronze');
    for (const c of trypillia) {
      assert.equal(c.parentGroup, 'Balkan & Carpathian BA', `${c.rawKey} must sit under Balkan & Carpathian BA`);
    }

    // China Xiaoheyan Copper/Bronze -> Yellow River LN-BA (never Eastern Steppe BA)
    const xiaoheyan = allAnc.filter(c => c.epoch === 'copper_bronze' && /xiaoheyan/i.test(c.rawKey));
    assert.ok(xiaoheyan.length >= 2, 'Expected folded Xiaoheyan cohorts in copper_bronze');
    for (const c of xiaoheyan) {
      assert.equal(c.parentGroup, 'Yellow River LN-BA', `${c.rawKey} must sit under Yellow River LN-BA`);
    }

    // Tibet Migration -> Sixteen Kingdoms & Northern Wei (never Rouran, Turkic & Kushan Steppe)
    const tibetMig = allAnc.filter(c => c.epoch === 'migration' && /tibet|qulongsazha/i.test(c.rawKey));
    assert.ok(tibetMig.length >= 5, 'Expected Tibet/Qulongsazha cohorts in migration');
    for (const c of tibetMig) {
      assert.equal(c.parentGroup, 'Sixteen Kingdoms & Northern Wei', `${c.rawKey} must sit under Sixteen Kingdoms & Northern Wei`);
    }

    // Korea Three Kingdoms Yuha-ri Migration -> Three Kingdoms Korea & Kofun Japan
    const yuhari = allAnc.find(c => c.id === 'x_mig_korea_three_kingdoms_yuha_ri');
    assert.ok(yuhari, 'Expected Korea Three Kingdoms Yuha-ri cohort');
    assert.equal(yuhari.parentGroup, 'Three Kingdoms Korea & Kofun Japan');

    // Fiji Migration -> Oceanian & Lapita Ancient; Post-Lapita Vanuatu Migration shard cohorts -> Sahul & Melanesian
    const fijiMig = allAnc.filter(c => c.epoch === 'migration' && c.region === 'Fiji');
    assert.ok(fijiMig.length >= 5, 'Expected Fiji Migration cohorts');
    for (const c of fijiMig) {
      assert.equal(c.parentGroup, 'Oceanian & Lapita Ancient', `${c.rawKey} must sit under Oceanian & Lapita Ancient`);
    }
    const vanuatuMigShard = extCorpus.EXTENDED_ANCIENT_COHORTS.filter(c => c.epoch === 'migration' && c.region === 'Vanuatu');
    assert.ok(vanuatuMigShard.length >= 3, 'Expected Post-Lapita Vanuatu Migration shard cohorts');
    for (const c of vanuatuMigShard) {
      assert.equal(c.parentGroup, 'Sahul & Melanesian', `${c.rawKey} must sit under Sahul & Melanesian`);
    }

    // !Xun & |Gui-G||ana -> Southern African Forager; Anglo/Irish-Canadian -> Americas Post-1492 Admixed
    for (const sanId of ['xmod_xun', 'xmod_gui_g_ana']) {
      const m = allMod.find(x => x.id === sanId);
      assert.ok(m, `Expected ${sanId}`);
      assert.equal(m.macroGroup, 'Southern African Forager', `${sanId} must sit under Southern African Forager`);
    }
    const angloCan = allMod.find(x => x.id === 'xmod_anglo_canadian_newfoundland_and_labrador');
    assert.ok(angloCan, 'Expected Anglo-Canadian Newfoundland cohort');
    assert.equal(angloCan.macroGroup, 'Americas Post-1492 Admixed');
  });

  it('guarantees Oslo & southern Norway Iron Age contain zero Brythonic/Insular Celtic lead sites or cells while preserving CGG_2_107003 North Germanic', async () => {
    const allAnc = extCorpus.ALL_ANCIENT_COHORTS;
    assert.equal(
      allAnc.some(c => /CGG[_ ]?2[_ ]?107002|CGG[_ ]?2[_ ]?107476|x_iro_finland_ia_levanluhta_northwest_euro_profile/i.test(`${c.id} ${c.rawKey}`)),
      false,
      'Quarantined Oslo CGG_2_107002, Bulbjerg CGG_2_107476, and Levanluhta NW-Euro n=1 outlier must be absent',
    );
    const osloNorthGer = allAnc.find(c => /CGG[_ ]?2[_ ]?107003/i.test(c.rawKey));
    assert.ok(osloNorthGer, 'Co-located Oslo North Germanic CGG_2_107003 must remain present');
    assert.equal(osloNorthGer.subgroup, 'North Germanic');

    const euIaShard = await corpusShards.loadRegionShard('europe', 'iron_age');
    for (const basis of ['iron_age', 'migration']) {
      for (const granularity of ['parent', 'subgroup']) {
        const res = g25.computeHybridTerritoryMap('iron_age', basis, 'europe', {
          worldScope: 'europe',
          granularity,
          extraAncient: euIaShard.ancientCohorts,
          gridSize: { cols: 64, rows: 44 },
        });
        for (const pt of res.points) {
          if (pt.lat >= 58.0 && pt.lat <= 63.0 && pt.lon >= 7.0 && pt.lon <= 13.0) {
            const lead = pt.slices[0]?.key ?? '';
            assert.ok(
              !/Brythonic|Insular Celtic/i.test(lead),
              `Southern Norway site ${pt.id} (${pt.display}) under ${basis}/${granularity} must not lead with ${lead}`,
            );
          }
        }
        const { bounds, cols, rows, landMask, primaryIdx, groupKeys } = res;
        for (let r = 0; r < rows; r++) {
          const lat = bounds.maxLat - (r / (rows - 1)) * (bounds.maxLat - bounds.minLat);
          if (lat < 58.0 || lat > 63.0) continue;
          for (let c = 0; c < cols; c++) {
            const lon = bounds.minLon + (c / (cols - 1)) * (bounds.maxLon - bounds.minLon);
            if (lon < 7.0 || lon > 13.0) continue;
            const idx = r * cols + c;
            if (!landMask[idx] || primaryIdx[idx] < 0) continue;
            const primary = groupKeys[primaryIdx[idx]];
            assert.ok(
              !/Brythonic|Insular Celtic/i.test(primary),
              `Oslo/S.Norway cell (${lat.toFixed(2)},${lon.toFixed(2)}) under ${basis}/${granularity} must not be ${primary}`,
            );
          }
        }
      }
    }
  });
});

describe('Hunter Cycle #1 & Cycle #2 Engine Regressions (v1.13.0)', () => {
  it('H1-B-03: enforces +/-180 antimeridian continuity in Kriging, Territories (Fiji), and Epoch Density', async () => {
    const anchors = [
      { lon: 179, lat: -18, distance: 0 },
      { lon: 100, lat: -18, distance: 1 },
      { lon: -100, lat: -18, distance: 1 },
    ];
    const westOfAnchor = g25.evaluateOrdinaryKrigingAtPoint(178, -18, anchors);
    const eastAcrossAntimeridian = g25.evaluateOrdinaryKrigingAtPoint(-179, -18, anchors);
    assert.ok(westOfAnchor < 0.1, `Expected < 0.1 west of anchor, got ${westOfAnchor}`);
    assert.ok(eastAcrossAntimeridian < 0.12, `Expected < 0.12 across antimeridian, got ${eastAcrossAntimeridian}`);
    const edgePos = g25.evaluateOrdinaryKrigingAtPoint(179.9, -18, anchors);
    const edgeNeg = g25.evaluateOrdinaryKrigingAtPoint(-179.9, -18, anchors);
    assert.ok(Math.abs(edgePos - edgeNeg) < 0.02, `Antimeridian jump too large: ${edgePos} vs ${edgeNeg}`);

    const terr = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const { bounds, cols, rows, landMask, groupIndexGrid, confidenceGrid } = terr;
    const fc = Math.max(0, Math.min(cols - 1, Math.round(((178 - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const fr = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - -18) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const fIdx = fr * cols + fc;
    if (landMask[fIdx]) {
      assert.ok(groupIndexGrid[fIdx] >= 0, 'Fiji (178E,-18S) must not be left blank void on world territories');
      assert.ok(confidenceGrid[fIdx] > 0, 'Fiji (178E,-18S) must have positive territory confidence');
    }

    // Multi-channel Kriging antimeridian parity (farFieldIdw: false AND n=3 IDW fallback) on Chukotka land cells
    const chukAnchors4 = [
      { lon: 179, lat: 66, values: [1, 0], weight: 1 },
      { lon: -178, lat: 66, values: [1, 0], weight: 1 },
      { lon: 140, lat: 66, values: [0, 1], weight: 1 },
      { lon: -140, lat: 66, values: [0, 1], weight: 1 },
    ];
    const mcNoFar = g25.solveMultiChannelKrigingGrids(chukAnchors4, 2, 'world', {
      gridSize: { cols: 144, rows: 72 },
      farFieldIdw: false,
    });
    const sampleCell = (grid, lon, lat) => {
      const c = Math.max(0, Math.min(grid.cols - 1, Math.round(((lon - grid.bounds.minLon) / (grid.bounds.maxLon - grid.bounds.minLon)) * (grid.cols - 1))));
      const r = Math.max(0, Math.min(grid.rows - 1, Math.round(((grid.bounds.maxLat - lat) / (grid.bounds.maxLat - grid.bounds.minLat)) * (grid.rows - 1))));
      return grid.channelGrids[0][r * grid.cols + c];
    };
    const vEast = sampleCell(mcNoFar, 177, 66);
    const vWest = sampleCell(mcNoFar, -176, 66);
    assert.ok(vEast > 0.85 && vWest > 0.85, `Expected antimeridian Kriging (farFieldIdw:false) > 0.85 on both sides, got ${vEast} / ${vWest}`);

    const chukAnchors3 = [
      { lon: 179, lat: 66, values: [1, 0], weight: 1 },
      { lon: 100, lat: 66, values: [0, 1], weight: 1 },
      { lon: -100, lat: 66, values: [0, 1], weight: 1 },
    ];
    const mcIdw3 = g25.solveMultiChannelKrigingGrids(chukAnchors3, 2, 'world', {
      gridSize: { cols: 144, rows: 72 },
      farFieldIdw: false,
      atlanticBarrier: false,
    });
    const idwWest = sampleCell(mcIdw3, -176, 66);
    assert.ok(idwWest > 0.85, `Expected antimeridian n=3 IDW fallback > 0.85 across +/-180, got ${idwWest}`);

    // >180-anchor Ward antimeridian merge must keep centroids at +/-180 (high on Fiji & Chukotka land, <0.05 in Ghana)
    assert.equal(
      g25.atlanticAmericasBarrierSide(180, 66),
      g25.atlanticAmericasBarrierSide(-180, 66),
      'atlanticAmericasBarrierSide must be continuous across +/-180 in Chukotka',
    );
    const wardFijiAnchors = [
      { lon: 179.5, lat: -17.5, values: [1, 0], weight: 1 },
      { lon: -179.5, lat: -17.5, values: [1, 0], weight: 1 },
    ];
    const wardChukAnchors = [
      { lon: 179.5, lat: 66, values: [1, 0], weight: 1 },
      { lon: -179.5, lat: 66, values: [1, 0], weight: 1 },
    ];
    for (let i = 0; i < 241; i++) {
      const lon = -160 + ((i * 37) % 320);
      const lat = -45 + ((i * 19) % 110);
      wardFijiAnchors.push({ lon, lat, values: [0, 1], weight: 1 });
      wardChukAnchors.push({ lon, lat, values: [0, 1], weight: 1 });
    }
    const mcWardFiji = g25.solveMultiChannelKrigingGrids(wardFijiAnchors, 2, 'world', {
      gridSize: { cols: 144, rows: 72 },
      farFieldIdw: true,
    });
    const ghanaLeak = sampleCell(mcWardFiji, 0, 8);
    const fijiRetained = sampleCell(mcWardFiji, 178, -17.5);
    assert.ok(ghanaLeak < 0.05, `Antimeridian Ward merge must not teleport centroid to Ghana, got ${ghanaLeak}`);
    assert.ok(fijiRetained > 0.7, `Antimeridian Ward merge must retain high signal on Fiji land, got ${fijiRetained}`);

    const mcWardChuk = g25.solveMultiChannelKrigingGrids(wardChukAnchors, 2, 'world', {
      gridSize: { cols: 144, rows: 72 },
      farFieldIdw: true,
    });
    const chukE = sampleCell(mcWardChuk, 178, 66);
    const chukW = sampleCell(mcWardChuk, -178, 66);
    assert.ok(chukE > 0.65 && chukW > 0.65, `Chukotka Ward antimeridian land must stay continuous across +/-180, got ${chukE} / ${chukW}`);
  });

  it('H1-B-04 & H1-B-08: enforces extreme-float/overflow guards across parser, solver, PCA, Kriging, and CSV formula neutralization', () => {
    // Parser rejects 1e308 coordinates cleanly
    const hostile = g25.parseG25Coordinates(`Hostile,${Array(25).fill('1e308').join(',')}`);
    assert.equal(hostile.samples.length, 0);
    assert.equal(hostile.errors.length, 1);
    assert.equal(hostile.errors[0].code, 'non_finite');

    // Overflow-safe & subnormal-safe vectorNorm and NaN-propagating euclideanDistance
    assert.ok(Number.isFinite(g25.vectorNorm(Array(25).fill(1e200))));
    assert.equal(g25.vectorNorm([1e-320, ...Array(24).fill(0)]), 1e-320);
    assert.equal(g25.euclideanDistance([1e-320, ...Array(24).fill(0)], Array(25).fill(0)), 1e-320);
    assert.ok(Number.isNaN(g25.euclideanDistance([Number.NaN, ...Array(24).fill(0)], Array(25).fill(0))));
    assert.ok(Number.isNaN(g25.euclideanDistance([Infinity, ...Array(24).fill(0)], [Infinity, ...Array(24).fill(0)])));

    // Solver rejects NaN target & negative/non-finite adcPenalty, and handles huge finite adcPenalty cleanly
    const zeros = Array(25).fill(0);
    const ones = Array(25).fill(0.1);
    const nanVec = Array(25).fill(0);
    nanVec[0] = Number.NaN;
    const srcs = [
      { id: 'a', label: 'A', group: 'A', coords: zeros },
      { id: 'b', label: 'B', group: 'B', coords: ones },
    ];
    assert.throws(() => g25.fitAdmixture(srcs, nanVec, 'T', 0), RangeError);
    assert.throws(() => g25.fitAdmixture(srcs, ones, 'T', -1), RangeError);
    assert.throws(() => g25.fitAdmixture(srcs, ones, 'T', Number.POSITIVE_INFINITY), RangeError);
    assert.throws(
      () => g25.prepareCentroidSimplex([{ id: 'x', label: 'X', group: 'X', coords: Array(25).fill(1e160) }]),
      RangeError,
    );
    const fitHugeAdc = g25.fitAdmixture(srcs, ones, 'T', 1e300);
    assert.equal(fitHugeAdc.shares.find(s => s.group === 'B')?.share, 1);
    assert.ok(fitHugeAdc.distance < 1e-12);

    // solveCentroidSimplex must also clamp huge finite adcPenalty (both standard & lowerBounds paths)
    const srcs3 = [
      { id: 'a', label: 'A', group: 'A', coords: zeros },
      { id: 'b', label: 'B', group: 'B', coords: ones },
      { id: 'c', label: 'C', group: 'C', coords: Array(25).fill(0.2) },
    ];
    const targetNearB = Array(25).fill(0.06);
    const prep3 = g25.prepareCentroidSimplex(srcs3);
    const solHuge = g25.solveCentroidSimplex(prep3, targetNearB, 1e300);
    assert.ok(solHuge.weights[1] > 0.99, `solveCentroidSimplex(1e300) must pick closest B, got ${Array.from(solHuge.weights)}`);
    assert.ok(Number.isFinite(solHuge.objective) && Number.isFinite(solHuge.dualityGap));
    const solHugeLb = g25.solveCentroidSimplex(prep3, targetNearB, 1e300, new Float64Array([0.1, 0, 0]));
    assert.ok(Number.isFinite(solHugeLb.objective) && Number.isFinite(solHugeLb.dualityGap) && solHugeLb.weights[1] > 0.89);

    // PCA produces exact unscaled eigenvalues on 1e120, zero NaN on +/-1.5e308 and n=3 Number.MAX_VALUE extremes, and throws on non-finite input
    const pca120 = g25.fitPcaModel([Array(25).fill(1e120), zeros, ones]);
    assert.ok(pca120.eigenvalues10[0] > 1e238 && Number.isFinite(pca120.eigenvalues10[0]));
    const pcaMax = g25.fitPcaModel([Array(25).fill(1.5e308), Array(25).fill(-1.5e308), Array(25).fill(-1.5e308)]);
    assert.equal(pcaMax.components10.flat().some(v => !Number.isFinite(v)), false);
    assert.equal(pcaMax.eigenvalues10.some(v => !Number.isFinite(v)), false);
    const maxVec = Array(25).fill(Number.MAX_VALUE);
    const pcaMax3 = g25.fitPcaModel([maxVec, maxVec, maxVec]);
    assert.equal(pcaMax3.mean.every(Number.isFinite), true);
    assert.equal(g25.projectG25ToPca10(maxVec, pcaMax3).every(Number.isFinite), true);
    assert.throws(() => g25.fitPcaModel([nanVec, zeros, ones]), RangeError);

    // Scalar Kriging produces strictly finite Float32 values (zero NaN, zero Infinity, no collapse on co-located weighted 1.5e308)
    const krRes = g25.solveScalarKrigingGrid(
      [
        { lon: 10, lat: 50, value: 1.5e308, weight: 10 },
        { lon: 10, lat: 50, value: 1.5e308, weight: 10 },
        { lon: 20, lat: 50, value: -1.5e308, weight: 10 },
        { lon: 15, lat: 55, value: 0, weight: 1 },
      ],
      'europe',
      { gridSize: { cols: 24, rows: 16 }, skipContours: true },
    );
    assert.ok(krRes.minVal < 1e38, `Co-located extreme weighted scalar anchors must not collapse entire grid to Float32 max, got minVal=${krRes.minVal}`);
    let landChecked = 0;
    for (let i = 0; i < krRes.landMask.length; i++) {
      if (krRes.landMask[i]) {
        landChecked++;
        assert.equal(Number.isFinite(krRes.values[i]), true, `Land cell must be finite, got ${krRes.values[i]}`);
      }
    }
    assert.ok(landChecked > 50);

    // Multi-channel Kriging supports clampMin: -Infinity (negative fields) and clamps extreme +/-1e307 anchors cleanly to finite Float32
    const mcNeg = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 5, lat: 48, values: [-5, -10], weight: 1 },
        { lon: 15, lat: 52, values: [-1, -2], weight: 1 },
        { lon: 25, lat: 50, values: [-3, -4], weight: 1 },
        { lon: 10, lat: 55, values: [-2, -8], weight: 1 },
      ],
      2,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: Number.NEGATIVE_INFINITY, clampMax: Number.POSITIVE_INFINITY },
    );
    assert.ok(mcNeg.minVals[0] < -2 && mcNeg.maxVals[0] < 0, `Expected negative multi-channel field preserved, got [${mcNeg.minVals[0]}, ${mcNeg.maxVals[0]}]`);

    // clampMax must strictly cap outputs even when all anchor values exceed clampMax
    const mcCapped = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 5, lat: 48, values: [1.4], weight: 1 },
        { lon: 15, lat: 52, values: [1.8], weight: 1 },
        { lon: 25, lat: 50, values: [1.6], weight: 1 },
        { lon: 10, lat: 55, values: [1.2], weight: 1 },
      ],
      1,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: 0, clampMax: 1 },
    );
    assert.ok(mcCapped.maxVals[0] <= 1, `Expected clampMax=1 respected, got ${mcCapped.maxVals[0]}`);

    const mcHuge = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 10, lat: 50, values: [1.5e308, -1.5e308], weight: 10 },
        { lon: 10.05, lat: 50, values: [-1.5e308, 1.5e308], weight: 10 },
        { lon: 22, lat: 50, values: [-1.5e308, 1.5e308], weight: 10 },
        { lon: 5, lat: 48, values: [1.5e308, -1.5e308], weight: 10 },
      ],
      2,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: Number.NEGATIVE_INFINITY, clampMax: Number.POSITIVE_INFINITY },
    );
    assert.ok(mcHuge.minVals[0] <= -3e38 && mcHuge.maxVals[0] >= 3e38);
    for (let i = 0; i < mcHuge.landMask.length; i++) {
      if (mcHuge.landMask[i]) {
        assert.equal(Number.isFinite(mcHuge.channelGrids[0][i]), true);
        assert.equal(Number.isFinite(mcHuge.channelGrids[1][i]), true);
      }
    }
    const mcHugeIdw3 = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 10, lat: 50, values: [1e307, -1e307], weight: 1 },
        { lon: 10.05, lat: 50, values: [-1e307, 1e307], weight: 1 },
        { lon: 15, lat: 55, values: [0, 0], weight: 1 },
      ],
      2,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: Number.NEGATIVE_INFINITY, clampMax: Number.POSITIVE_INFINITY },
    );
    for (let i = 0; i < mcHugeIdw3.landMask.length; i++) {
      if (mcHugeIdw3.landMask[i]) {
        assert.equal(Number.isFinite(mcHugeIdw3.channelGrids[0][i]), true);
        assert.equal(Number.isFinite(mcHugeIdw3.channelGrids[1][i]), true);
      }
    }
    // >180-anchor Ward merge on extreme weighted +/-1.5e308 anchors preserves finite signed Float32 extremes
    const wardHuge = [];
    for (let i = 0; i < 220; i++) {
      const lon = -160 + ((i * 37) % 320);
      const lat = -45 + ((i * 19) % 110);
      const sign = lon >= 0 ? 1 : -1;
      wardHuge.push({ lon, lat, values: [sign * 1.5e308, -sign * 1.5e308], weight: 10 });
    }
    const mcWardHuge = g25.solveMultiChannelKrigingGrids(wardHuge, 2, 'world', {
      gridSize: { cols: 36, rows: 18 },
      clampMin: Number.NEGATIVE_INFINITY,
      clampMax: Number.POSITIVE_INFINITY,
      farFieldIdw: true,
    });
    assert.ok(mcWardHuge.minVals[0] <= -3e38 && mcWardHuge.maxVals[0] >= 3e38);

    // H1-B-08 CSV formula injection neutralization in formatG25Line
    for (const prefix of ['=HYPERLINK("https://evil.example","Click")', '+SUM(A1:A2)', '-1+1', '@SUM(1,1)']) {
      const line = g25.formatG25Line(prefix, ones, 4);
      assert.equal(/^[=+\-@\t\r]/.test(line), false, `formatG25Line must neutralize leading formula char on ${prefix}`);
      const parsed = g25.parseG25Coordinates(line);
      assert.equal(parsed.samples.length, 1, 'Neutralized G25 line must still round-trip cleanly');
    }
  });

  it('H1-B-11: verifies RFC 1951 raw-DEFLATE dist/datasets.js byte budget (<= 140 KB) and exact core schema', () => {
    const datasetsBytes = readFileSync(path.join(DIST_DIR, 'datasets.js')).length;
    assert.ok(datasetsBytes <= 140_000, `Expected dist/datasets.js <= 140,000 B, got ${datasetsBytes} B`);
    assert.equal(g25.ANCIENT_COHORTS.length, 511);
    assert.equal(g25.MODERN_POPULATIONS.length, 190);
    assert.equal(g25.G25_MODEL_PRESETS.length, 35);
    assert.ok(g25.CORE_ANCIENT_VECS_B64.length > 10_000);
    assert.ok(g25.CORE_MODERN_VECS_B64.length > 5_000);
  });

  it('H1-B-13 & H2-B-03: verifies shared land mask cache, fast spatial-indexed territories, precomputedBaseFit identifiability, fast PCA stress, and cached Kriging barrier parity', () => {
    g25.clearKrigingCache();
    const bounds = g25.MAP_REGION_BOUNDS.europe;
    const base1 = g25.getCachedBaseLandMask('europe', 48, 32, bounds);
    const base2 = g25.getCachedBaseLandMask('europe', 48, 32, bounds);
    assert.deepEqual(base1, base2, 'Shared base land mask cache must return identical mask contents');
    assert.notEqual(base1, base2, 'Shared base land mask cache must return defensive copies');
    const orig0 = base1[0];
    base1[0] = orig0 ^ 1;
    assert.equal(g25.getCachedBaseLandMask('europe', 48, 32, bounds)[0], orig0, 'Caller mutation must not poison shared land mask cache');

    // Warm territories timing with full extended shards
    g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const tTerr0 = performance.now();
    const terr = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const terrMs = performance.now() - tTerr0;
    assert.ok(terr.groups.length >= 20);
    assert.ok(terrMs < 900, `Expected warm world territories < 900 ms under coverage, got ${terrMs.toFixed(1)} ms`);

    // Identifiability with precomputedBaseFit skips redundant 16-run base fit
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const { sources } = g25.buildPresetSources('european_iron_age', 'subgroup');
    const baseFit = g25.fitAdmixture(sources, target, 'German', 0);
    const idRes = g25.computeSourceIdentifiability(sources, target, {
      adcPenalty: 0,
      precomputedBaseFit: baseFit,
    });
    assert.equal(idRes.baseFit, baseFit, 'computeSourceIdentifiability must reuse caller precomputedBaseFit');
    assert.equal(idRes.adcSparkline.length, 5);

    // computePcaPlaneStressOnly parity with computePcaPlaneDiagnostics
    const pca = g25.fitPcaModel(g25.MODERN_POPULATIONS.map(m => m.coords));
    const pts = g25.MODERN_POPULATIONS.map(m => ({
      id: m.id,
      coords: m.coords,
      coords10: g25.projectG25ToPca10(m.coords, pca),
    }));
    const fullDiag = g25.computePcaPlaneDiagnostics(pts, 0, 1, { maxPairwisePoints: 80 });
    const fastDiag = g25.computePcaPlaneStressOnly(pts, 0, 1, { maxPairwisePoints: 80 });
    assert.ok(Math.abs(fullDiag.kruskalStress1 - fastDiag.kruskalStress1) < 1e-12);
    assert.ok(Math.abs(fullDiag.spearmanRho - fastDiag.spearmanRho) < 1e-12);
    assert.equal(fullDiag.sampledPairCount, fastDiag.sampledPairCount);

    // H2-B-03: cached barrier signatures & precomputed covariance parity in solveMultiChannelKrigingGrids
    g25.clearKrigingCache();
    const hyb1 = g25.computeHybridTerritoryMap('modern', 'iron_age', 'world', {
      granularity: 'parent',
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
      gridSize: { cols: 64, rows: 40 },
    });
    const hyb2 = g25.computeHybridTerritoryMap('modern', 'iron_age', 'world', {
      granularity: 'parent',
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
      gridSize: { cols: 64, rows: 40 },
    });
    assert.deepEqual(hyb1.primaryIdx, hyb2.primaryIdx);
    assert.equal(hyb1.primaryShare.some(Number.isNaN), false);
  });

  it('H2-B-02: verifies typed-array two-pointer analyzeDuoGenomes correctness on unsorted/duplicate positions and 60k-SNP speed', () => {
    // Unsorted + discordant duplicate-position tie semantics (`H18-B-06`: symmetric exclusion of discordant probes)
    const pUnsorted = [
      '# 23andMe',
      'rs2\t1\t2000000\tAA',
      'rs1\t1\t1000000\tGG',
      'rs1_dup\t1\t1000000\tAA',
    ].join('\n');
    const rUnsorted = [
      '# 23andMe',
      'rs1\t1\t1000000\tAA',
      'rs1_dup\t1\t1000000\tGG',
      'rs2\t1\t2000000\tAA',
    ].join('\n');
    const dupRes = g25.analyzeDuoGenomes(pUnsorted, rUnsorted);
    assert.equal(dupRes.kinship.overlapSnps, 1);
    assert.equal(dupRes.kinship.ibs0Count, 0);
    assert.equal(dupRes.kinship.ibs2Count, 1);

    // 10-digit bp > 2^31-1 must not wrap signed Int32Array or corrupt sorted detection
    const highBpText = [
      '# This data file generated by 23andMe',
      'rs1\t1\t1000000\tAA',
      'rs2\t1\t3000000000\tGG',
    ].join('\n');
    const highBpRes = g25.analyzeDuoGenomes(highBpText, highBpText);
    assert.equal(highBpRes.kinship.overlapSnps, 2);
    assert.equal(highBpRes.kinship.ibs2Count, 2);

    // 60k-SNP throughput smoke test
    const lines = ['# This data file generated by 23andMe'];
    for (let i = 0; i < 60_000; i++) {
      const chrom = (i % 22) + 1;
      const bp = 1_000_000 + Math.floor(i / 22) * 10_000;
      lines.push(`rs${i + 1}\t${chrom}\t${bp}\t${i % 3 === 0 ? 'AG' : 'AA'}`);
    }
    const bigText = lines.join('\n');
    const t0 = performance.now();
    const res = g25.analyzeDuoGenomes(bigText, bigText);
    const ms = performance.now() - t0;
    assert.equal(res.kinship.overlapSnps, 60_000);
    assert.ok(res.kinship.kinshipPhi > 0.45 && res.kinship.relationshipClass === 'Self / Identical Twin');
    assert.ok(ms < 1000, `Expected 60k-SNP analyzeDuoGenomes < 1000 ms under coverage, got ${ms.toFixed(1)} ms`);
  });

  it('H2-B-08, H2-B-09, H2-B-13, H3-B-07, & H3-B-08: verifies MCP fail-closed OHGE_ALLOWED_ROOT/G25_ALLOWED_ROOT, bounded fd reads, O(N) NDJSON & multi-header STDIO transport, duplicate Content-Length rejection, MAX_RPC_FRAME_BYTES header tolerance, dynamic MCP counts, dynamic-import hygiene, and leak denylist rules', async () => {
    // H2-B-08 / m45-1: MCP file reads fail closed when both OHGE_ALLOWED_ROOT and G25_ALLOWED_ROOT are unset
    const prevOhgeRoot = process.env.OHGE_ALLOWED_ROOT;
    const prevRoot = process.env.G25_ALLOWED_ROOT;
    const tmpDir = path.join(REPO_ROOT, `.test-h2b08-${process.pid}`);
    try {
      mkdirSync(tmpDir, { recursive: true });
      const sampleFile = path.join(tmpDir, 'sample.txt');
      writeFileSync(sampleFile, g25.generateSyntheticDemoGenome('nw_european_m223'));

      delete process.env.OHGE_ALLOWED_ROOT;
      delete process.env.G25_ALLOWED_ROOT;
      const deniedRaw = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 8001,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: sampleFile } },
      });
      assert.equal(deniedRaw.result.isError, true);
      assert.equal(JSON.parse(deniedRaw.result.content[0].text).code, PATH_OUTSIDE_ALLOWED_ROOT);

      const deniedDuo = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 8002,
        method: 'tools/call',
        params: { name: 'g25_duo_phase', arguments: { primaryFilePath: sampleFile, relativeDemoProfile: 'nw_european_m223' } },
      });
      assert.equal(deniedDuo.result.isError, true);
      assert.equal(JSON.parse(deniedDuo.result.content[0].text).code, PATH_OUTSIDE_ALLOWED_ROOT);

      // Demo profile still succeeds with G25_ALLOWED_ROOT unset
      const demoOk = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 8003,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { demoProfile: 'nw_european_m223' } },
      });
      assert.equal(demoOk.result.isError, false);

      // Direct bounded fd read rejects oversized file cleanly
      assert.throws(
        () => readLocalFileJailed(sampleFile, 16, 'tiny test', { allowedRoot: tmpDir }),
        err => err.code === 'FILE_TOO_LARGE',
      );
    } finally {
      if (prevOhgeRoot === undefined) delete process.env.OHGE_ALLOWED_ROOT;
      else process.env.OHGE_ALLOWED_ROOT = prevOhgeRoot;
      if (prevRoot === undefined) delete process.env.G25_ALLOWED_ROOT;
      else process.env.G25_ALLOWED_ROOT = prevRoot;
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // H2-B-09: split-chunk Content-Length, multi-header framing, and bounded backpressure over PassThrough
    const inp = new PassThrough();
    const out = new PassThrough();
    const chunksOut = [];
    out.on('data', c => chunksOut.push(c));
    const ctrl = attachStdioLoop(inp, out, { maxPendingRequests: 2 });

    const req1 = JSON.stringify({ jsonrpc: '2.0', id: 901, method: 'ping', params: {} });
    const req2 = JSON.stringify({ jsonrpc: '2.0', id: 902, method: 'ping', params: {} });
    const req3 = JSON.stringify({ jsonrpc: '2.0', id: 903, method: 'ping', params: {} });
    const multiHeaderFrame = `X-Trace: h2b09\r\nContent-Length: ${Buffer.byteLength(req1, 'utf8')}\r\n\r\n${req1}`;
    const frame2 = `Content-Length: ${Buffer.byteLength(req2, 'utf8')}\r\n\r\n${req2}`;
    const frame3 = `Content-Length: ${Buffer.byteLength(req3, 'utf8')}\r\n\r\n${req3}`;
    const combined = Buffer.from(multiHeaderFrame + frame2 + frame3, 'utf8');
    // Feed in tiny 7-byte chunks to verify split header & O(N) accumulator handling
    const endSeen = new Promise(resolve => inp.once('end', resolve));
    for (let i = 0; i < combined.length; i += 7) {
      inp.write(combined.subarray(i, Math.min(combined.length, i + 7)));
    }
    inp.end();
    await endSeen;
    await ctrl.whenIdle();
    const outText = Buffer.concat(chunksOut).toString('utf8');
    assert.ok(outText.includes('"id":901') && outText.includes('"id":902') && outText.includes('"id":903'));

    // Burst EOF under backpressure (both Content-Length and NDJSON): zero dropped or corrupted frames
    for (const mode of ['cl', 'ndjson']) {
      const bIn = new PassThrough();
      const bOut = new PassThrough();
      const bOutChunks = [];
      bOut.on('data', c => bOutChunks.push(c));
      const bCtrl = attachStdioLoop(bIn, bOut, { maxPendingRequests: 4 });
      const parts = [];
      for (let id = 1; id <= 24; id++) {
        const body = JSON.stringify({ jsonrpc: '2.0', id, method: 'ping', params: {} });
        parts.push(mode === 'cl' ? `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}` : `${body}\n`);
      }
      bIn.end(Buffer.from(parts.join(''), 'utf8'));
      await bCtrl.whenIdle();
      const bOutText = Buffer.concat(bOutChunks).toString('utf8');
      assert.equal(bOutText.includes('-32700'), false, `${mode} burst EOF must emit zero parse errors`);
      for (let id = 1; id <= 24; id++) {
        assert.ok(bOutText.includes(`"id":${id}`), `${mode} burst EOF dropped response id=${id}`);
      }
    }

    // Malformed or missing Content-Length header must fail closed with -32700 and NEVER execute trailing smuggled JSON
    for (const smuggleFrame of [
      'Content-Length: 10abc\r\n\r\n{"jsonrpc":"2.0","id":99,"method":"ping"}\n',
      'Content-Length: -5\r\n\r\n{"jsonrpc":"2.0","id":99,"method":"ping"}\n',
      'X-Trace: 1\r\n\r\n{"jsonrpc":"2.0","id":99,"method":"ping"}\n',
    ]) {
      const badIn = new PassThrough();
      const badOut = new PassThrough();
      const badChunks = [];
      badOut.on('data', c => badChunks.push(c));
      const badCtrl = attachStdioLoop(badIn, badOut);
      badIn.end(Buffer.from(smuggleFrame, 'utf8'));
      await badCtrl.whenIdle();
      const badOutText = Buffer.concat(badChunks).toString('utf8');
      assert.ok(badOutText.includes('-32700'), `Expected -32700 for malformed/missing Content-Length, got: ${badOutText}`);
      assert.equal(badOutText.includes('"id":99'), false, `Trailing smuggled JSON must never execute: ${badOutText}`);
    }

    // H3-B-07: O(N) chunked NDJSON framing (4 MiB in 64 x 64 KiB chunks => <= 1 Buffer.concat and < 250 ms)
    {
      const ndIn = new PassThrough();
      const ndOut = new PassThrough();
      const ndChunks = [];
      ndOut.on('data', c => ndChunks.push(c));
      const ndCtrl = attachStdioLoop(ndIn, ndOut);
      const pad = 'a'.repeat(4 * 1024 * 1024 - 80);
      const bigLine = `${JSON.stringify({ jsonrpc: '2.0', id: 707, method: 'ping', params: { pad } })}\n`;
      const bigBuf = Buffer.from(bigLine, 'utf8');
      const tNd = performance.now();
      for (let off = 0; off < bigBuf.length; off += 65_536) {
        ndIn.write(bigBuf.subarray(off, Math.min(bigBuf.length, off + 65_536)));
      }
      ndIn.end();
      await ndCtrl.whenIdle();
      const ndMs = performance.now() - tNd;
      const ndText = Buffer.concat(ndChunks).toString('utf8');
      assert.ok(ndText.includes('"id":707'), `Expected response id=707 for 4 MiB chunked NDJSON, got: ${ndText.slice(0, 200)}`);
      assert.ok(ndCtrl.getConcatCount() <= 1, `Expected <= 1 Buffer.concat for chunked NDJSON, got ${ndCtrl.getConcatCount()}`);
      assert.ok(ndMs < 500, `Expected 4 MiB chunked NDJSON < 500 ms, got ${ndMs.toFixed(1)} ms`);
    }

    // H3-B-07: Reject conflicting, duplicate, bare-CR, obs-fold, and non-ASCII aliased Content-Length headers fail-closed with -32600
    for (const badHeader of [
      Buffer.from('Content-Length: 20\r\nContent-Length: 500\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
      Buffer.from('Content-Length: 40\r\nContent-Length: 40\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
      Buffer.from('Content-Length: 40\rContent-Length: 500\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
      Buffer.from('Content-Length: 40\r\n Content-Length: 500\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
      Buffer.concat([
        Buffer.from('X-Trace: 1\r\n', 'utf8'),
        Buffer.from([0xC3, 0xEF]), // high-bit bytes aliasing 'Co' under 7-bit ascii
        Buffer.from('ntent-Length: 40\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
      ]),
    ]) {
      const dIn = new PassThrough();
      const dOut = new PassThrough();
      const dChunks = [];
      dOut.on('data', c => dChunks.push(c));
      const dCtrl = attachStdioLoop(dIn, dOut);
      dIn.end(badHeader);
      await dCtrl.whenIdle();
      const dText = Buffer.concat(dChunks).toString('utf8');
      assert.ok(dText.includes('-32600'), `Expected -32600 on smuggled/duplicate Content-Length, got: ${dText}`);
    }

    // Standalone high-bit leading bytes must never alias 'Content-Length:' and must fail closed (-32700 or -32600)
    {
      const hIn = new PassThrough();
      const hOut = new PassThrough();
      const hChunks = [];
      hOut.on('data', c => hChunks.push(c));
      const hCtrl = attachStdioLoop(hIn, hOut);
      hIn.end(
        Buffer.concat([
          Buffer.from([0xC3, 0xEF]),
          Buffer.from('ntent-Length: 40\r\n\r\n{"jsonrpc":"2.0","id":1,"method":"ping"}', 'utf8'),
        ]),
      );
      await hCtrl.whenIdle();
      const hText = Buffer.concat(hChunks).toString('utf8');
      assert.equal(hText.includes('"result"'), false, `High-bit aliased header must never succeed: ${hText}`);
      assert.ok(hText.includes('-32700') || hText.includes('-32600'));
    }

    // H3-B-07: Exact maxFrameBytes Content-Length JSON-RPC body paired with MAX_HEADER_BYTES header must succeed cleanly
    {
      const cap = 4096;
      const basePrefix = '{"jsonrpc":"2.0","id":708,"method":"ping","params":{"p":"';
      const baseSuffix = '"}}';
      const body = `${basePrefix}${'x'.repeat(cap - basePrefix.length - baseSuffix.length)}${baseSuffix}`;
      assert.equal(Buffer.byteLength(body, 'utf8'), cap);
      const clLine = `Content-Length: ${cap}`;
      const padHeader = `X-Pad: ${'h'.repeat(8192 - clLine.length - 2 - 7)}`;
      const headerBlock = `${padHeader}\r\n${clLine}`;
      assert.equal(Buffer.byteLength(headerBlock, 'utf8'), 8192);
      const frame = `${headerBlock}\r\n\r\n${body}`;
      assert.equal(Buffer.byteLength(frame, 'utf8'), cap + 8192 + 4);
      const cIn = new PassThrough();
      const cOut = new PassThrough();
      const cChunks = [];
      cOut.on('data', c => cChunks.push(c));
      const cCtrl = attachStdioLoop(cIn, cOut, { maxFrameBytes: cap });
      cIn.end(Buffer.from(frame, 'utf8'));
      await cCtrl.whenIdle();
      const cText = Buffer.concat(cChunks).toString('utf8');
      assert.ok(cText.includes('"id":708'), `Expected legal maxFrameBytes + 8 KiB header body to succeed, got: ${cText}`);
      assert.equal(cText.includes('-32600'), false, 'Legal maxFrameBytes body must not emit -32600');
    }

    // H3-B-08: auditCodeHygiene catches dynamic import('./...') missing .js AND broken .js target; scanRepo rejects symlinks
    {
      const { auditCodeHygiene } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-code-hygiene.mjs')).href);
      const { scanRepo } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-public-leaks.mjs')).href);
      const { execFileSync } = await import('node:child_process');
      const { symlinkSync } = await import('node:fs');
      const hyDir = path.join(REPO_ROOT, `.test-h3b08-hygiene-${process.pid}`);
      try {
        mkdirSync(path.join(hyDir, 'src'), { recursive: true });
        writeFileSync(
          path.join(hyDir, 'src', 'bad.ts'),
          "export const a = () => import('./missingNoExt');\nexport const b = () => import('./missingTarget.js');\n",
        );
        const hyRes = auditCodeHygiene(hyDir);
        assert.equal(hyRes.ok, false);
        assert.ok(hyRes.findings.some(f => f.rule === 'missing-esm-js-extension'));
        assert.ok(hyRes.findings.some(f => f.rule === 'broken-relative-import'));

        // Verify scanRepo rejects repository symlinks/junctions fail-closed
        execFileSync('git', ['-C', hyDir, 'init', '-q']);
        writeFileSync(path.join(hyDir, 'real.txt'), 'clean\n');
        let createdLink = false;
        try {
          symlinkSync(path.join(hyDir, 'real.txt'), path.join(hyDir, 'link.txt'), 'file');
          createdLink = true;
        } catch {
          try {
            symlinkSync(path.join(hyDir, 'src'), path.join(hyDir, 'link-dir'), process.platform === 'win32' ? 'junction' : 'dir');
            createdLink = true;
          } catch {
            createdLink = false;
          }
        }
        if (createdLink) {
          const leakRes = scanRepo(hyDir);
          assert.equal(leakRes.ok, false);
          assert.ok(leakRes.findings.some(f => f.rule === 'symlink-not-allowed'));
        }
      } finally {
        rmSync(hyDir, { recursive: true, force: true });
      }
    }

    // H2-B-13 & H3-B-16: dynamic exact modern population count in MCP tool descriptions & v2.0.0 manifest parity
    assert.equal(CLI_VERSION, g25.G25_ENGINE_MANIFEST.version);
    assert.equal(SERVER_INFO.version, g25.G25_ENGINE_MANIFEST.version);
    assert.equal(SERVER_INFO.name, g25.G25_ENGINE_MANIFEST.packageName);
    assert.equal(CLI_VERSION, EXPECTED_ENGINE_VERSION);
    assert.equal(SERVER_INFO.name, 'open-human-genetics-engine');
    const estTool = MCP_TOOLS.find(t => t.name === 'g25_estimate_ancestry');
    assert.ok(estTool);
    const estDesc = estTool.inputSchema.properties.extended.description;
    assert.equal(estDesc.includes('7,600'), false, 'MCP description must never contain stale 7,600+ count');
    assert.ok(
      estDesc.includes(extCorpus.EXTENDED_CORPUS_STATS.totalModernCount.toLocaleString('en-US')),
      `Expected exact modern count in g25_estimate_ancestry description, got: ${estDesc}`,
    );

    // H2-B-13: unified leak scanner detects modern secret tokens, /home/ paths, and custom denylist terms
    const fakeSecretText = [
      'ASIA' + 'IOSFODNN7EXAMPLE',
      'sk-ant-api03-' + 'AAAABBBBCCCCDDDDEEEEFFFF0000',
      'sk-proj-' + 'AbCdEf_1234567890-XyZ987654',
      'AI' + 'zaSyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe',
      'npm_' + 'abcdefghijklmnopqrstuvwxyz0123456789',
      'pypi-' + 'AgEIcHlwaS5vcmcCJDEyMzQ1Njc4OTA',
      '/' + 'home/alice/private/key.pem',
      'contains-custom-secret-token-xyz',
    ].join('\n');
    const findings = scanText(fakeSecretText, 'fixture.txt', ['custom-secret-token-xyz']);
    const ruleIds = new Set(findings.map(f => f.rule));
    for (const expectedRule of [
      'aws-access-key',
      'openai-api-key',
      'google-api-key',
      'npm-token',
      'pypi-token',
      'local-os-path',
      'custom-denylist-term',
    ]) {
      assert.ok(ruleIds.has(expectedRule), `Expected leak scanner to detect ${expectedRule}`);
    }
  });
});
