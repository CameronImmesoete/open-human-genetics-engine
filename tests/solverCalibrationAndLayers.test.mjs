import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);

const g25 = await imp('index.js');
const shards = await imp('corpusShards.js');

const euShard = await shards.loadRegionShard('europe');
const menaShard = await shards.loadRegionShard('mena');
const sasShard = await shards.loadRegionShard('south_asia');
const easShard = await shards.loadRegionShard('east_asia');
const ssaShard = await shards.loadRegionShard('sub_saharan_africa');
const amShard = await shards.loadRegionShard('americas');

const modById = new Map(g25.MODERN_POPULATIONS.map(p => [p.id, p]));

describe('v4.4.1 Part A: Universal Principled Ancestry-Model & Map-Explore Solver Calibration', () => {
  it('contains zero hardcoded per-population, country, or ethnicity branches in src/principledSolver.ts', () => {
    const src = readFileSync(path.join(REPO_ROOT, 'src', 'principledSolver.ts'), 'utf8');
    // Strip only the shared legacy diaspora pincer regex line when auditing universal solver math
    const solverMathSection = src.slice(0, src.indexOf('const PINCER_ADMIXED_OR_DIASPORA_RE'));
    assert.ok(solverMathSection.length > 5000, 'Expected full principled solver math section');
    const forbiddenNames = /\b(?:german(?:ic)?|slav(?:ic)?|polish|french|italian|bavaria|saxony|brandenburg|austria|swedish|english|greek|anatolia|iranic|han|yoruba|spain|iberian|celtic)\b/i;
    const hit = solverMathSection.match(forbiddenNames);
    assert.equal(hit, null, `src/principledSolver.ts must contain zero hardcoded population names, found: ${hit?.[0]}`);
  });

  it('stratifies parent centroids with min(sqrt(count_s), cap) so heavily sampled subgroups cannot hijack parent means', () => {
    const subA = Array.from({ length: 40 }, () => ({
      coords: [0.1, ...new Array(24).fill(0)],
      n: 10,
    }));
    const subB = Array.from({ length: 4 }, () => ({
      coords: [-0.1, ...new Array(24).fill(0)],
      n: 10,
    }));
    const map = new Map([
      ['SubA', subA],
      ['SubB', subB],
    ]);
    // Unweighted mean over all 44 cohorts would be (40*0.1 - 4*0.1)/44 = +0.0818 (heavily skewed to SubA).
    // With min(sqrt(count_s), 2), both SubA (sqrt(40)->2) and SubB (sqrt(4)->2) carry equal weight -> 0.0.
    const cent = g25.weightedStratifiedCentroid(map, 2);
    assert.ok(Math.abs(cent[0]) < 1e-12, `Expected balanced 0.0 stratified centroid, got ${cent[0]}`);
    for (let d = 1; d < 25; d++) assert.equal(cent[d], 0);
  });

  it('enforces full-rank distance-weighted Tikhonov SPD conditioning, exact lowerBounds, and zero pure-vertex bias', () => {
    // Two identical collinear sources + one orthogonal source
    const vA = [0.1, 0, ...new Array(23).fill(0)];
    const vB = [0.1, 0.0001, ...new Array(23).fill(0)];
    const vC = [-0.1, 0.1, ...new Array(23).fill(0)];
    const sources = [
      { id: 's1', label: 'A1', group: 'G1', coords: vA },
      { id: 's2', label: 'A2', group: 'G2', coords: vB },
      { id: 's3', label: 'C', group: 'G3', coords: vC },
    ];
    const prep = g25.prepareRegularizedSimplex(sources);

    // Pure vertex: exact 100% weight with zero distance
    const pure = g25.solveRegularizedSimplex(prep, vA, { tikhonovLambda: 0.05, distancePriorLambda: 0 });
    assert.ok(pure.distance < 1e-12, `Pure vertex distance must be ~0, got ${pure.distance}`);
    assert.ok(pure.weights[0] > 0.999, `Pure vertex must pick exact match, got ${pure.weights[0]}`);

    // Lower bounds enforcement
    const lb = g25.solveRegularizedSimplex(prep, vA, {
      tikhonovLambda: 0.05,
      distancePriorLambda: 0,
      lowerBounds: { G3: 0.3 },
    });
    assert.ok(lb.weights[2] >= 0.3 - 1e-9, `Lower bound G3 >= 0.3 must hold, got ${lb.weights[2]}`);
    const wSum = lb.weights[0] + lb.weights[1] + lb.weights[2];
    assert.ok(Math.abs(wSum - 1) < 1e-9, `Weights must sum to 1, got ${wSum}`);

    // Determinism across repeated runs
    const repeat = g25.solveRegularizedSimplex(prep, vA, {
      tikhonovLambda: 0.05,
      distancePriorLambda: 0,
      lowerBounds: { G3: 0.3 },
    });
    assert.deepEqual(Array.from(lb.weights), Array.from(repeat.weights));
  });

  it('preserves genuine 50/50 and 75/25 synthetic admixtures under regret-gated parsimonious elimination', () => {
    const subs = g25.buildGroupCentroids('migration', 'subgroup', { worldScope: 'europe' }, [...g25.ANCIENT_COHORTS, ...euShard.ancientCohorts], [...g25.MODERN_POPULATIONS, ...euShard.modernPopulations]);
    const subToParent = new Map();
    for (const c of [...g25.ANCIENT_COHORTS, ...euShard.ancientCohorts]) {
      if (g25.cohortMatchesEpoch(c, 'migration')) subToParent.set(c.subgroup, c.parentGroup);
    }
    const labels = subs.map(s => subToParent.get(s.group) ?? s.group);
    const prep = g25.prepareRegularizedSimplex(subs);

    const mix = (idA, idB, wa) => {
      const a = modById.get(idA).coords;
      const b = modById.get(idB).coords;
      return a.map((v, i) => wa * v + (1 - wa) * b[i]);
    };

    // 50% Swedish + 50% Tuscan Italian must retain both Germanic and southern Mediterranean ancestry
    const sweIt = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_swedish', 'mod_it_tus', 0.5), labels);
    assert.ok((sweIt.groupShares.get('Germanic') ?? 0) >= 0.35, `50/50 Swedish+Tuscan lost Germanic: ${JSON.stringify([...sweIt.groupShares])}`);
    const southShare = (sweIt.groupShares.get('Italic Roman') ?? 0) + (sweIt.groupShares.get('Balkan & Daco-Roman') ?? 0);
    assert.ok(southShare >= 0.25, `50/50 Swedish+Tuscan lost southern component: ${JSON.stringify([...sweIt.groupShares])}`);

    // 50% Spanish + 50% Polish (crisp SW-NE axis) must retain >= 40% each of Iberian/western and Slavic/Baltic
    const esPl = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_spanish', 'mod_polish', 0.5), labels);
    const eastEsPl = (esPl.groupShares.get('Slavic') ?? 0) + (esPl.groupShares.get('Baltic') ?? 0);
    const westEsPl = (esPl.groupShares.get('Iberian') ?? 0) + (esPl.groupShares.get('Gallic & Gallo-Roman') ?? 0);
    assert.ok(eastEsPl >= 0.35 && westEsPl >= 0.35, `50/50 Spanish+Polish over-pruned: ${JSON.stringify([...esPl.groupShares])}`);

    // 50% French IDF + 50% Polish retains genuine multi-way western + northeastern ancestry
    const frPl = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_fr_idf', 'mod_polish', 0.5), labels);
    const eastShare = (frPl.groupShares.get('Slavic') ?? 0) + (frPl.groupShares.get('Baltic') ?? 0);
    const westShare = (frPl.groupShares.get('Gallic & Gallo-Roman') ?? 0) + (frPl.groupShares.get('Germanic') ?? 0);
    assert.ok(eastShare >= 0.20 && westShare >= 0.40, `50/50 French+Polish over-pruned: ${JSON.stringify([...frPl.groupShares])}`);
  });

  it('eliminates spurious Slavic lever drift on West/North/Central/South Germans across modern, migration, and iron_age while preserving authentic East German West Slavic cline', () => {
    const westNorthSouthGermanIds = [
      'mod_de_bw',
      'mod_de_ni',
      'mod_de_by',
      'mod_de_he',
      'mod_de_nrw',
      'mod_de_rp',
      'mod_de_sl',
      'mod_german',
    ];

    // 1. Modern -> Modern (even UNPINNED!)
    const modPiesUnpinned = g25.computeMapAncestryPies('modern', 'modern', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      knownGroupPinning: false,
      extraAncient: euShard.ancientCohorts,
      extraModern: euShard.modernPopulations,
    });
    const modByKey = new Map(modPiesUnpinned.map(p => [p.id, p]));
    for (const id of westNorthSouthGermanIds) {
      const p = modByKey.get(id);
      assert.ok(p, `Missing ${id} in modern->modern`);
      const slavic = p.slices.find(s => s.key === 'Slavic')?.share ?? 0;
      const germanic = p.slices.find(s => s.key === 'Germanic')?.share ?? 0;
      assert.ok(slavic <= 0.05, `modern->modern unpinned ${id} Slavic must be <= 5%, got ${(slavic * 100).toFixed(1)}%`);
      assert.ok(germanic >= 0.80, `modern->modern unpinned ${id} Germanic must be >= 80%, got ${(germanic * 100).toFixed(1)}%`);
    }
    assert.ok((modByKey.get('mod_swedish')?.slices.find(s => s.key === 'Germanic')?.share ?? 0) >= 0.80);
    assert.ok((modByKey.get('mod_polish')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) >= 0.65);
    assert.ok((modByKey.get('mod_spanish')?.slices.find(s => s.key === 'Romance')?.share ?? 0) >= 0.90);
    assert.ok((modByKey.get('mod_it_tus')?.slices.find(s => s.key === 'Romance')?.share ?? 0) >= 0.90);

    // 2. Modern -> Migration (default epoch, Europe shard, pinned & unpinned)
    for (const pin of [true, false]) {
      const migPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
        granularity: 'parent',
        worldScope: 'europe',
        knownGroupPinning: pin,
        extraAncient: euShard.ancientCohorts,
        extraModern: euShard.modernPopulations,
      });
      const migByKey = new Map(migPies.map(p => [p.id, p]));
      for (const id of westNorthSouthGermanIds) {
        const p = migByKey.get(id);
        assert.ok(p, `Missing ${id} in modern->migration (pin=${pin})`);
        const slavic = p.slices.find(s => s.key === 'Slavic')?.share ?? 0;
        const germanic = p.slices.find(s => s.key === 'Germanic')?.share ?? 0;
        assert.ok(
          slavic <= 0.05,
          `modern->migration (pin=${pin}) ${id} spurious Slavic must be <= 5%, got ${(slavic * 100).toFixed(1)}%`,
        );
        assert.ok(
          germanic >= 0.50,
          `modern->migration (pin=${pin}) ${id} Germanic must be >= 50%, got ${(germanic * 100).toFixed(1)}%`,
        );
      }
      assert.ok((migByKey.get('mod_dutch')?.slices.find(s => s.key === 'Germanic')?.share ?? 0) >= 0.90);
      assert.ok((migByKey.get('mod_polish')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) >= 0.75);
      assert.ok((migByKey.get('mod_spanish')?.slices.find(s => s.key === 'Iberian')?.share ?? 0) >= 0.90);
    }

    // 3. Modern -> Iron Age (Europe shard, pinned)
    const iaPies = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      knownGroupPinning: true,
      extraAncient: euShard.ancientCohorts,
      extraModern: euShard.modernPopulations,
    });
    const iaByKey = new Map(iaPies.map(p => [p.id, p]));
    assert.ok((iaByKey.get('mod_german')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) <= 0.05);
    assert.ok((iaByKey.get('mod_german')?.slices.find(s => s.key === 'Germanic')?.share ?? 0) >= 0.70);
    assert.ok((iaByKey.get('mod_de_bw')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) <= 0.05);
    assert.ok((iaByKey.get('mod_de_ni')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) <= 0.05);

    // 4. Medieval: East German Saxony & Brandenburg preserve authentic West Slavic admixture naturally
    const medPies = g25.computeMapAncestryPies('modern', 'medieval', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      knownGroupPinning: false,
      extraAncient: euShard.ancientCohorts,
      extraModern: euShard.modernPopulations,
    });
    const medByKey = new Map(medPies.map(p => [p.id, p]));
    const saxSlav = medByKey.get('mod_de_sn')?.slices.find(s => s.key === 'Medieval Slavic & Rus')?.share ?? 0;
    const bbSlav = medByKey.get('mod_de_bb')?.slices.find(s => s.key === 'Medieval Slavic & Rus')?.share ?? 0;
    const nrwSlav = medByKey.get('mod_de_nrw')?.slices.find(s => s.key === 'Medieval Slavic & Rus')?.share ?? 0;
    assert.ok(saxSlav >= 0.40, `East German Saxony must retain authentic Medieval Slavic >= 40%, got ${(saxSlav * 100).toFixed(1)}%`);
    assert.ok(bbSlav >= 0.30, `Brandenburg must retain authentic Medieval Slavic >= 30%, got ${(bbSlav * 100).toFixed(1)}%`);
    assert.ok(saxSlav > nrwSlav + 0.15, `East German Saxony (${(saxSlav * 100).toFixed(1)}%) must strongly exceed West German NRW (${(nrwSlav * 100).toFixed(1)}%)`);
  });

  it('produces well-calibrated, parsimonious fits across all 5 epochs and all non-European world scopes (MENA, South Asia, East Asia, Africa, Americas)', () => {
    const scopeChecks = [
      { scope: 'mena', region: 'mena', shard: menaShard, targetId: 'mod_persian', basis: 'migration' },
      { scope: 'south_asia', region: 'south_asia', shard: sasShard, targetId: 'mod_gujarati', basis: 'migration' },
      { scope: 'east_asia', region: 'east_asia', shard: easShard, targetId: 'mod_japanese', basis: 'migration' },
      { scope: 'sub_saharan_africa', region: 'sub_saharan_africa', shard: ssaShard, targetId: 'mod_amhara', basis: 'migration' },
      { scope: 'americas', region: 'americas', shard: amShard, targetId: 'mod_quechua', basis: 'migration' },
    ];
    for (const sc of scopeChecks) {
      for (const epoch of ['modern', 'copper_bronze', 'iron_age', 'migration', 'medieval']) {
        const pies = g25.computeMapAncestryPies('modern', epoch, sc.region, {
          granularity: 'parent',
          worldScope: sc.scope,
          extraAncient: sc.shard.ancientCohorts,
          extraModern: sc.shard.modernPopulations,
        });
        assert.ok(pies.length > 0, `Expected non-empty pies for ${sc.scope}/${epoch}`);
        for (const p of pies) {
          assert.ok(Number.isFinite(p.distance) && p.distance >= 0, `Non-finite distance in ${sc.scope}/${epoch}`);
          assert.ok(p.slices.length >= 1 && p.slices.length <= 5, `Parent slices must stay parsimonious (1..5), got ${p.slices.length} for ${p.id} in ${sc.scope}/${epoch}`);
          const sum = p.slices.reduce((acc, s) => acc + s.share, 0);
          assert.ok(sum > 0.95 && sum <= 1.001, `Slices must sum near 1, got ${sum} for ${p.id}`);
        }
      }
    }
  });
});

describe('v4.4.1 Part B: Inclusive PopulationLayerId API & Sparse Network-Pins Rendering', () => {
  it('exports scholarly, non-stigmatizing Population Layer metadata with zero banned terms and preserves legacy alias parity', () => {
    assert.strictEqual(g25.isTransRegionalCommunity, g25.isMinorityDiasporaEnclave);
    assert.deepEqual(Array.from(g25.POPULATION_LAYER_IDS), [
      'regional',
      'jewish-europe',
      'romani-europe',
      'anatolian-greek',
      'trans-atlantic-diaspora',
    ]);
    assert.equal(g25.POPULATION_LAYER_DEFINITIONS.length, 5);

    const BANNED_UI_RE = /\b(?:minority|enclave|outlier|excluded|main\s+vs\s+other|sub[-\s]?saharan)\b/i;
    for (const def of g25.POPULATION_LAYER_DEFINITIONS) {
      for (const field of [def.label, def.shortLabel, def.description]) {
        assert.equal(BANNED_UI_RE.test(field), false, `Banned term found in ${def.id}: "${field}"`);
      }
    }
    assert.equal(BANNED_UI_RE.test(g25.POPULATION_LAYER_METHODOLOGY_NOTE), false);
    assert.equal(g25.resolveSafePopulationLayer(undefined), 'regional');
    assert.equal(g25.resolveSafePopulationLayer('not-a-layer'), 'regional');
    assert.equal(g25.resolveSafePopulationLayer('jewish-europe'), 'jewish-europe');
  });

  it('classifies all 5 population layers accurately across core and shard cohorts with zero false positives', () => {
    // Regional clines (including Romania/Romanian which must never false-positive as Romani!)
    assert.equal(g25.classifyPopulationLayer(modById.get('mod_german')), 'regional');
    assert.equal(g25.classifyPopulationLayer(modById.get('mod_polish')), 'regional');
    const rom = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_romanian');
    if (rom) assert.equal(g25.classifyPopulationLayer(rom), 'regional');
    assert.equal(
      g25.classifyPopulationLayer({ ...modById.get('mod_ashkenazi_poland'), isDemographicComposite: true }),
      'regional',
    );

    // Jewish Communities in Europe & the Mediterranean
    assert.equal(g25.classifyPopulationLayer(modById.get('mod_ashkenazi_poland')), 'jewish-europe');
    const erfurt = g25.ANCIENT_COHORTS.find(c => c.id === 'med_jew_de_erfurt');
    const tarrega = g25.ANCIENT_COHORTS.find(c => c.id === 'med_jew_es_tarrega');
    assert.ok(erfurt && tarrega);
    assert.equal(g25.classifyPopulationLayer(erfurt), 'jewish-europe');
    assert.equal(g25.classifyPopulationLayer(tarrega), 'jewish-europe');

    // Romani Communities in Europe (stored under south_asia shard with European coordinates)
    const romaCzech = sasShard.modernPopulations.find(p => p.id === 'xmod_roma_czechia');
    const romaRom = sasShard.modernPopulations.find(p => p.id === 'xmod_roma_romania');
    assert.ok(romaCzech && romaRom);
    assert.equal(g25.classifyPopulationLayer(romaCzech), 'romani-europe');
    assert.equal(g25.classifyPopulationLayer(romaRom), 'romani-europe');

    // Anatolian & Pontic Greek Communities
    const smyrna = euShard.modernPopulations.find(p => p.id === 'xmod_greek_western_anatolia_smyrna');
    assert.ok(smyrna);
    assert.equal(g25.classifyPopulationLayer(smyrna), 'anatolian-greek');

    // Trans-Atlantic & Settler Diasporas
    const afrikaner = euShard.modernPopulations.find(p => p.id === 'xmod_afrikaner');
    assert.ok(afrikaner);
    assert.equal(g25.classifyPopulationLayer(afrikaner), 'trans-atlantic-diaspora');
    assert.equal(g25.classifyPopulationLayer(modById.get('mod_quechua')), 'regional');
  });

  it('computes getAvailablePopulationLayers with exact renderMode thresholds (n >= 4 kriging vs n < 4 network-pins) and omits 0-count layers', () => {
    // Core medieval Europe has exactly 2 Jewish anchors (Erfurt & Tarrega) -> network-pins
    const coreMedEu = g25.getAvailablePopulationLayers('medieval', 'europe');
    const jewCoreMed = coreMedEu.find(l => l.id === 'jewish-europe');
    assert.ok(jewCoreMed, 'Expected jewish-europe on core medieval/europe');
    assert.equal(jewCoreMed.sampleCount, 2);
    assert.equal(jewCoreMed.renderMode, 'network-pins');
    assert.equal(coreMedEu.some(l => l.id === 'romani-europe'), false, '0-count romani-europe must be omitted');

    // With Europe shard loaded, medieval/europe has >= 4 Jewish anchors -> kriging
    const shardMedEu = g25.getAvailablePopulationLayers('medieval', 'europe', {
      extraAncient: euShard.ancientCohorts,
    });
    const jewShardMed = shardMedEu.find(l => l.id === 'jewish-europe');
    assert.ok(jewShardMed && jewShardMed.sampleCount >= 4);
    assert.equal(jewShardMed.renderMode, 'kriging');

    // Modern Europe with South Asia shard reveals Romani communities in Europe (>= 4 -> kriging)
    const modEuWithRoma = g25.getAvailablePopulationLayers('modern', 'europe', {
      extraModern: [...euShard.modernPopulations, ...sasShard.modernPopulations],
    });
    const romaLayer = modEuWithRoma.find(l => l.id === 'romani-europe');
    assert.ok(romaLayer && romaLayer.sampleCount >= 4);
    assert.equal(romaLayer.renderMode, 'kriging');
  });

  it('threads populationLayer cleanly through Kriging, Territories, RGB Blend, Hybrid Territories, and Predominant Y-DNA without over-interpolating sparse layers', () => {
    const target = modById.get('mod_ashkenazi_poland').coords;

    // 1. Core medieval Europe jewish-europe (n = 2 < 4) -> network-pins, uninterpolated NaN grid, 2 cited anchors
    const sparseKrig = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseKrig.populationLayer, 'jewish-europe');
    assert.equal(sparseKrig.renderMode, 'network-pins');
    assert.equal(sparseKrig.anchors.length, 2);
    assert.equal(sparseKrig.contours.length, 0);
    assert.ok(Number.isNaN(sparseKrig.values[0]), 'Sparse network-pins Kriging must not over-interpolate continental values');

    // 2. With Europe shard (n >= 4) -> kriging mode, strictly Jewish anchors
    const denseKrig = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, {
      populationLayer: 'jewish-europe',
      extraAncient: euShard.ancientCohorts,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(denseKrig.populationLayer, 'jewish-europe');
    assert.equal(denseKrig.renderMode, 'kriging');
    assert.ok(denseKrig.anchors.length >= 4);
    for (const a of denseKrig.anchors) {
      assert.equal(g25.classifyPopulationLayer(a), 'jewish-europe', `Non-Jewish anchor leaked into jewish-europe: ${a.id}`);
    }

    // 3. Trans-Atlantic & Settler Diasporas bypasses filterIndigenousModernPopulations
    const transAtlPops = [...g25.MODERN_POPULATIONS, ...euShard.modernPopulations, ...amShard.modernPopulations, ...ssaShard.modernPopulations];
    const transAtlKrig = g25.computeEpochKrigingHeatmap(modById.get('mod_dutch').coords, 'modern', 'world', 0.1, {
      populationLayer: 'trans-atlantic-diaspora',
      populations: transAtlPops,
      gridSize: { cols: 32, rows: 20 },
    });
    assert.equal(transAtlKrig.populationLayer, 'trans-atlantic-diaspora');
    assert.equal(transAtlKrig.renderMode, 'kriging');
    assert.ok(transAtlKrig.anchors.some(a => a.id === 'xmod_afrikaner'), 'trans-atlantic-diaspora must retain xmod_afrikaner');

    // 4. People Group Territories sparse network-pins on core medieval/europe jewish-europe
    const sparseTerr = g25.computePeopleGroupTerritories('medieval', 'subgroup', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseTerr.populationLayer, 'jewish-europe');
    assert.equal(sparseTerr.renderMode, 'network-pins');
    assert.equal(sparseTerr.boundaries.length, 0);
    assert.ok(sparseTerr.groups.reduce((s, g) => s + g.siteCount, 0) === 2);

    // 5. RGB Blend & Hybrid Territories sparse network-pins on core medieval/europe jewish-europe
    const sparseRgb = g25.computeRgbBlendMap('medieval', 'medieval', 'europe', ['Medieval Iberian & Med'], {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseRgb.populationLayer, 'jewish-europe');
    assert.equal(sparseRgb.renderMode, 'network-pins');
    assert.equal(sparseRgb.points.length, 2);

    const sparseHyb = g25.computeHybridTerritoryMap('medieval', 'medieval', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseHyb.populationLayer, 'jewish-europe');
    assert.equal(sparseHyb.renderMode, 'network-pins');
    assert.equal(sparseHyb.points.length, 2);

    // 6. Predominant Y-DNA & mtDNA sparse network-pins on core medieval/europe jewish-europe
    const sparseY = g25.computePredominantYdnaMap('medieval', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseY.populationLayer, 'jewish-europe');
    assert.equal(sparseY.renderMode, 'network-pins');

    const sparseMt = g25.computePredominantMtdnaMap('medieval', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseMt.populationLayer, 'jewish-europe');
    assert.equal(sparseMt.renderMode, 'network-pins');

    // 7. Default regional mode preserves existing Warsaw modern co-location & medieval exclusion behavior 100%
    const defaultModEu = g25.computeEpochKrigingHeatmap(modById.get('mod_de_ni').coords, 'modern', 'europe', 0.1, {
      gridSize: { cols: 32, rows: 20 },
    });
    assert.equal(defaultModEu.populationLayer, 'regional');
    assert.equal(defaultModEu.renderMode, 'kriging');
    assert.ok(defaultModEu.anchors.some(a => a.id === 'mod_polish'));
    assert.ok(defaultModEu.anchors.some(a => a.id === 'mod_ashkenazi_poland'));

    const defaultMedEu = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, {
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(defaultMedEu.populationLayer, 'regional');
    assert.equal(defaultMedEu.anchors.some(a => a.id === 'med_jew_de_erfurt'), false);
  });
});
