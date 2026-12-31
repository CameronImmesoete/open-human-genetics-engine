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
const { DEFAULT_JAMES_STEIN_SIGMA, buildHierarchicalFitPanel, dampRegionalSurfaceOutliers } = await imp('principledSolver.js');
const shards = await imp('corpusShards.js');

const euShard = await shards.loadRegionShard('europe');
const menaShard = await shards.loadRegionShard('mena');
const sasShard = await shards.loadRegionShard('south_asia');
const easShard = await shards.loadRegionShard('east_asia');
const seaShard = await shards.loadRegionShard('southeast_asia');
const ssaShard = await shards.loadRegionShard('sub_saharan_africa');
const amShard = await shards.loadRegionShard('americas');

const modById = new Map(g25.MODERN_POPULATIONS.map(p => [p.id, p]));

describe('v4.4.1 Part A: Universal Principled Ancestry-Model & Map-Explore Solver Calibration', () => {
  it('contains zero hardcoded per-population, country, or ethnicity branches across all of src/principledSolver.ts', () => {
    const src = readFileSync(path.join(REPO_ROOT, 'src', 'principledSolver.ts'), 'utf8');
    // Strip ONLY the shared legacy diaspora pincer regex declaration and subgroup check,
    // leaving 100% of solver, parsimony, far-corner, and pincer math audited.
    const audited = src
      .replace(/const PINCER_ADMIXED_OR_DIASPORA_RE\s*=[\s\S]*?;\r?\n/, '')
      .replace(/export function isAdmixedOrDiasporaPincerTarget\([\s\S]*?\r?\n\}\r?\n/, '');
    assert.ok(audited.length > 20000, 'Expected full src/principledSolver.ts to be audited');
    const forbiddenNames = /\b(?:german(?:ic)?|slav(?:ic)?|polish|french|italian|bavaria|saxony|brandenburg|austria|swedish|english|greek|anatolia|iranic|han|yoruba|spain|iberian|celtic)\b/i;
    const hit = audited.match(forbiddenNames);
    assert.equal(hit, null, `src/principledSolver.ts must contain zero hardcoded population names, found: ${hit?.[0]}`);
  });

  it('stratifies parent centroids with min(sqrt(count_s), cap) for both saturated and unsaturated strata', () => {
    const subA = Array.from({ length: 40 }, () => ({
      coords: [0.1, ...new Array(24).fill(0)],
      n: 10,
    }));
    const subB = Array.from({ length: 4 }, () => ({
      coords: [-0.1, ...new Array(24).fill(0)],
      n: 10,
    }));
    // Saturated case: sqrt(40)->2 and sqrt(4)->2 -> balanced 0.0
    const centSat = g25.weightedStratifiedCentroid(
      new Map([
        ['SubA', subA],
        ['SubB', subB],
      ]),
      2,
    );
    assert.ok(Math.abs(centSat[0]) < 1e-12, `Expected balanced 0.0 stratified centroid, got ${centSat[0]}`);
    for (let d = 1; d < 25; d++) assert.equal(centSat[d], 0);

    // Unsaturated case: count=1 (w=1) at -0.1 vs count=4 (w=2) at +0.1 -> exact weighted mean +0.1/3
    const centUnsat = g25.weightedStratifiedCentroid(
      new Map([
        ['Small', [{ coords: [-0.1, ...new Array(24).fill(0)] }]],
        ['Medium', Array.from({ length: 4 }, () => ({ coords: [0.1, ...new Array(24).fill(0)] }))],
      ]),
      2,
    );
    const expectedUnsat = (2 * 0.1 - 1 * 0.1) / 3;
    assert.ok(
      Math.abs(centUnsat[0] - expectedUnsat) < 1e-12,
      `Unsaturated min(sqrt(count), 2) must equal ${expectedUnsat}, got ${centUnsat[0]}`,
    );
  });

  it('enforces full-rank Tikhonov SPD conditioning, analytic s=2 and s=3 KKT steps, NaN/prototype guards, and mask-aware lowerBounds', () => {
    // 1. Interior collinear tie-breaking: two identical sources at [0.1, 0] + orthogonal source at [0, 0.1]
    //    Target [0.05, 0.05]: at lambda=0 the two identical sources are rank-deficient; with lambda>0 SPD splits them symmetrically.
    const vCol = [0.1, 0, ...new Array(23).fill(0)];
    const vOrth = [0, 0.1, ...new Array(23).fill(0)];
    const vThird = [-0.1, 0.05, ...new Array(23).fill(0)];
    const colSources = [
      { id: 'c1', label: 'C1', group: 'G1', coords: vCol },
      { id: 'c2', label: 'C2', group: 'G2', coords: vCol },
      { id: 'c3', label: 'C3', group: 'G3', coords: vOrth },
    ];
    const colPrep = g25.prepareRegularizedSimplex(colSources);
    const midTarget = [0.05, 0.05, ...new Array(23).fill(0)];
    const spdMid = g25.solveRegularizedSimplex(colPrep, midTarget, {
      tikhonovLambda: 0.05,
      distancePriorLambda: 0,
    });
    const unregMid = g25.solveRegularizedSimplex(colPrep, midTarget, {
      tikhonovLambda: 0,
      distancePriorLambda: 0,
    });
    assert.ok(
      Math.abs(spdMid.weights[0] - spdMid.weights[1]) < 1e-9 && spdMid.weights[0] > 0.2,
      `Tikhonov SPD must split identical collinear sources symmetrically, got [${Array.from(spdMid.weights)}]`,
    );
    assert.ok(
      Math.abs(spdMid.weights[0] - unregMid.weights[0]) > 0.05,
      `Tikhonov SPD must strictly differ from rank-deficient lambda=0 solution`,
    );

    // 2. Analytic s=2 and s=3 exact first-order KKT stationarity check (unbounded W2, Rational-W2, geodesic, adcPenalty > 0)
    const verifyKktStationarity = (
      prepObj,
      targetVec,
      sol,
      lamTik,
      lamLin,
      adcPen,
      distScale = g25.DEFAULT_DISTANCE_PRIOR_SCALE,
      geoOpts = null,
    ) => {
      const n = prepObj.k;
      const g = new Array(n).fill(0);
      const halfAdc = 0.5 * adcPen;
      const dSq = new Array(n);
      const pen = new Array(n);
      let sp = 0;
      for (let i = 0; i < n; i++) {
        let sumSq = 0;
        for (let d = 0; d < 25; d++) {
          const diff = prepObj.sources[i].coords[d] - targetVec[d];
          sumSq += diff * diff;
        }
        dSq[i] = sumSq;
        pen[i] = halfAdc * Math.sqrt(sumSq);
        sp += sol.weights[i] * pen[i];
      }
      const yDotA = new Array(n);
      for (let i = 0; i < n; i++) {
        let dot = 0;
        for (let d = 0; d < 25; d++) dot += prepObj.sources[i].coords[d] * targetVec[d];
        yDotA[i] = dot;
      }
      for (let i = 0; i < n; i++) {
        let gw = 0;
        for (let j = 0; j < n; j++) gw += prepObj.gram[i * n + j] * sol.weights[j];
        let geoLin = 0;
        if (geoOpts && Number.isFinite(prepObj.sources[i].lat) && Number.isFinite(prepObj.sources[i].lon)) {
          const km = g25.haversineDistanceKm(geoOpts.targetLat, geoOpts.targetLon, prepObj.sources[i].lat, prepObj.sources[i].lon);
          geoLin = geoOpts.geodesicPriorLambda * g25.geodesicSaturationPenalty(km, geoOpts.geodesicScaleKm);
        }
        const linTerm = lamLin * g25.rationalDistancePriorCost(dSq[i], distScale) + geoLin;
        g[i] = 2 * (gw + lamTik * dSq[i] * sol.weights[i] - yDotA[i] + sp * pen[i]) + linTerm;
      }
      const activeIdx = [];
      for (let i = 0; i < n; i++) if (sol.weights[i] > 1e-9) activeIdx.push(i);
      assert.ok(activeIdx.length >= 2, `Expected multi-source KKT active set, got ${activeIdx.length}`);
      const gRef = g[activeIdx[0]];
      for (const a of activeIdx) {
        assert.ok(Math.abs(g[a] - gRef) < 1e-9, `KKT active gradient mismatch |g[${a}]-g[${activeIdx[0]}]|=${Math.abs(g[a] - gRef)}`);
      }
      for (let i = 0; i < n; i++) {
        if (sol.weights[i] <= 1e-9) {
          assert.ok(g[i] >= gRef - 1e-9, `KKT dual feasibility violated at inactive ${i}: g=${g[i]} < gRef=${gRef}`);
        }
      }
    };

    const triSources = [
      { id: 't1', label: 'T1', group: 'A', coords: [0.1, 0, 0, ...new Array(22).fill(0)], lat: 50, lon: 10 },
      { id: 't2', label: 'T2', group: 'B', coords: [0, 0.1, 0, ...new Array(22).fill(0)], lat: 48, lon: 2 },
      { id: 't3', label: 'T3', group: 'C', coords: [0, 0, 0.1, ...new Array(22).fill(0)], lat: 52, lon: 20 },
      { id: 't4', label: 'T4', group: 'D', coords: vThird, lat: 40, lon: 35 },
    ];
    const triPrep = g25.prepareRegularizedSimplex(triSources);
    // s=2 interior target with unbounded distancePriorScale=Infinity
    const s2Target = [0.06, 0.04, 0, ...new Array(22).fill(0)];
    const s2Unbounded = g25.solveRegularizedSimplex(triPrep, s2Target, {
      tikhonovLambda: 0.02,
      distancePriorLambda: 0.015,
      distancePriorScale: Infinity,
      adcPenalty: 0.25,
    });
    assert.ok(s2Unbounded.weights[0] > 0.5 && s2Unbounded.weights[1] > 0.3 && s2Unbounded.weights[2] < 1e-9 && s2Unbounded.weights[3] < 1e-9);
    verifyKktStationarity(triPrep, s2Target, s2Unbounded, 0.02, 0.015, 0.25, Infinity);

    // s=2 interior target with default Rational-W2 + smooth geodesic dispersion
    const s2GeoOpts = { targetLat: 50.5, targetLon: 9.5, geodesicPriorLambda: 5e-5, geodesicScaleKm: 1500 };
    const s2 = g25.solveRegularizedSimplex(triPrep, s2Target, {
      tikhonovLambda: 0.02,
      distancePriorLambda: 0.078,
      adcPenalty: 0.25,
      ...s2GeoOpts,
    });
    assert.ok(s2.weights[0] > 0.5 && s2.weights[1] > 0.3 && s2.weights[2] < 1e-9 && s2.weights[3] < 1e-9);
    verifyKktStationarity(triPrep, s2Target, s2, 0.02, 0.078, 0.25, g25.DEFAULT_DISTANCE_PRIOR_SCALE, s2GeoOpts);

    // s=3 interior target (exercises analytic s=3 KKT formula directly with Rational-W2)
    const s3Target = [0.04, 0.035, 0.025, ...new Array(22).fill(0)];
    const s3 = g25.solveRegularizedSimplex(triPrep, s3Target, {
      tikhonovLambda: 0.015,
      distancePriorLambda: 0.078,
      adcPenalty: 0.25,
    });
    assert.ok(s3.weights[0] > 0.35 && s3.weights[1] > 0.3 && s3.weights[2] > 0.15 && s3.weights[3] < 1e-9);
    const s3Sum = s3.weights[0] + s3.weights[1] + s3.weights[2] + s3.weights[3];
    assert.ok(Math.abs(s3Sum - 1) < 1e-12);
    verifyKktStationarity(triPrep, s3Target, s3, 0.015, 0.078, 0.25, g25.DEFAULT_DISTANCE_PRIOR_SCALE);

    // 2b. NaN maxSources/regretEps sanitization + parent-aggregated activeGroups <= maxSources cap
    const splitSources = [
      { id: 'p1', label: 'P1', group: 'GA', coords: [0.1, 0, 0, 0, 0, ...new Array(20).fill(0)] },
      { id: 'p2', label: 'P2', group: 'GB', coords: [0, 0.1, 0, 0, 0, ...new Array(20).fill(0)] },
      { id: 'p3', label: 'P3', group: 'GC', coords: [0, 0, 0.1, 0, 0, ...new Array(20).fill(0)] },
      { id: 'p4', label: 'P4', group: 'GD', coords: [0, 0, 0, 0.1, 0, ...new Array(20).fill(0)] },
      { id: 'p5a', label: 'P5a', group: 'GE1', coords: [0, 0, 0, 0, 0.1, 0.005, ...new Array(19).fill(0)] },
      { id: 'p5b', label: 'P5b', group: 'GE2', coords: [0, 0, 0, 0, 0.1, -0.005, ...new Array(19).fill(0)] },
    ];
    const splitPrep = g25.prepareRegularizedSimplex(splitSources);
    const splitLabels = ['GA', 'GB', 'GC', 'GD', 'GE', 'GE'];
    // GE gets 0.008 total split ~0.004 + ~0.004 across its two sub-centroids (each < 0.005 individually!)
    const splitTarget = [0.248 * 0.1, 0.248 * 0.1, 0.248 * 0.1, 0.248 * 0.1, 0.008 * 0.1, ...new Array(20).fill(0)];
    const splitFit = g25.solveHierarchicalParsimoniousFit(splitPrep, splitTarget, splitLabels, {
      tikhonovLambda: 0.001,
      regretEps: Number.NaN,
      maxSources: Number.NaN,
    });
    const visibleSplitGroups = [...splitFit.groupShares.values()].filter(v => v >= 0.005);
    assert.ok(
      visibleSplitGroups.length <= g25.DEFAULT_PARSIMONY_MAX_SOURCES,
      `Parent-aggregated activeGroups + NaN maxSources must cap slices <= 4, got ${visibleSplitGroups.length}: ${JSON.stringify([...splitFit.groupShares])}`,
    );

    // 3. Lower bounds + excludedMask conflict guard + NaN sanitization + prototype-pollution immunity
    const exclMask = new Uint8Array([1, 0, 0, 0]);
    const lbExcl = g25.solveRegularizedSimplex(triPrep, s3Target, {
      tikhonovLambda: Number.NaN,
      distancePriorLambda: Number.NaN,
      adcPenalty: Number.NaN,
      lowerBounds: { A: 0.4, B: 0.3 },
      excludedMask: exclMask,
    });
    assert.equal(lbExcl.weights[0], 0, 'Excluded source must never receive lowerBounds floor');
    assert.ok(lbExcl.weights[1] >= 0.3 - 1e-9, `Allowed lowerBound B >= 0.3 must hold, got ${lbExcl.weights[1]}`);
    const lbSum = lbExcl.weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(lbSum - 1) < 1e-9, `NaN options must sanitize to finite unit-sum simplex, got ${lbSum}`);

    // Prototype pollution check on lowerBounds
    Object.defineProperty(Object.prototype, 'A', {
      value: 0.9,
      enumerable: true,
      configurable: true,
    });
    try {
      const cleanFit = g25.solveRegularizedSimplex(triPrep, [0, 0.1, 0, ...new Array(22).fill(0)], {
        lowerBounds: {},
      });
      assert.ok(cleanFit.weights[0] < 0.01, `Inherited Object.prototype key leaked into lowerBounds: ${cleanFit.weights[0]}`);
    } finally {
      delete Object.prototype.A;
    }

    // Determinism across repeated runs
    const repeat = g25.solveRegularizedSimplex(triPrep, s3Target, {
      tikhonovLambda: 0.015,
      distancePriorLambda: 0.078,
      adcPenalty: 0.25,
    });
    assert.deepEqual(Array.from(s3.weights), Array.from(repeat.weights));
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

    // 50% Swedish + 50% Tuscan Italian
    const sweIt = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_swedish', 'mod_it_tus', 0.5), labels);
    assert.ok((sweIt.groupShares.get('Germanic') ?? 0) >= 0.35, `50/50 Swedish+Tuscan lost Germanic: ${JSON.stringify([...sweIt.groupShares])}`);
    const southShare = (sweIt.groupShares.get('Italic Roman') ?? 0) + (sweIt.groupShares.get('Balkan & Daco-Roman') ?? 0);
    assert.ok(southShare >= 0.25, `50/50 Swedish+Tuscan lost southern component: ${JSON.stringify([...sweIt.groupShares])}`);

    // 50% Spanish + 50% Polish
    const esPl = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_spanish', 'mod_polish', 0.5), labels);
    const eastEsPl = (esPl.groupShares.get('Slavic') ?? 0) + (esPl.groupShares.get('Baltic') ?? 0);
    const westEsPl = (esPl.groupShares.get('Iberian') ?? 0) + (esPl.groupShares.get('Gallic & Gallo-Roman') ?? 0);
    assert.ok(eastEsPl >= 0.35 && westEsPl >= 0.35, `50/50 Spanish+Polish over-pruned: ${JSON.stringify([...esPl.groupShares])}`);

    // 75% Spanish + 25% Polish (verifies genuine 25% northeastern component survives regret-gated parsimony)
    const es75Pl25 = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_spanish', 'mod_polish', 0.75), labels);
    const east25 = (es75Pl25.groupShares.get('Slavic') ?? 0) + (es75Pl25.groupShares.get('Baltic') ?? 0);
    const west75 = (es75Pl25.groupShares.get('Iberian') ?? 0) + (es75Pl25.groupShares.get('Gallic & Gallo-Roman') ?? 0);
    assert.ok(east25 >= 0.10 && west75 >= 0.70, `75/25 Spanish+Polish over-pruned: ${JSON.stringify([...es75Pl25.groupShares])}`);

    // 75% Polish + 25% Spanish (symmetric 75/25 across non-overlapping NE-SW parents)
    const pl75Es25 = g25.solveHierarchicalParsimoniousFit(prep, mix('mod_polish', 'mod_spanish', 0.75), labels);
    const east75 = (pl75Es25.groupShares.get('Slavic') ?? 0) + (pl75Es25.groupShares.get('Baltic') ?? 0);
    const west25 = (pl75Es25.groupShares.get('Iberian') ?? 0) + (pl75Es25.groupShares.get('Gallic & Gallo-Roman') ?? 0);
    assert.ok(east75 >= 0.55 && west25 >= 0.15, `75/25 Polish+Spanish over-pruned: ${JSON.stringify([...pl75Es25.groupShares])}`);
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

    // 2. Modern -> Migration (default epoch, Europe shard, pinned & unpinned; parent & subgroup)
    // v4.7.1 Rational-W2 eliminates Baltic, Balkan & Daco-Roman, Alpine Roman, and Insular Celtic
    // opposite-hull hijacking across every German state while preserving the authentic W->E Slavic cline.
    const westSwGermanIds = ['mod_de_bw', 'mod_de_nrw', 'mod_de_rp', 'mod_de_sl'];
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
        const germanic = p.slices.find(s => s.key === 'Germanic')?.share ?? 0;
        const baltic = p.slices.find(s => s.key === 'Baltic')?.share ?? 0;
        const balkan = p.slices.find(s => s.key === 'Balkan & Daco-Roman')?.share ?? 0;
        const insular = p.slices.find(s => s.key === 'Insular Celtic')?.share ?? 0;
        const italic = p.slices.find(s => s.key === 'Italic Roman')?.share ?? 0;
        assert.ok(baltic <= 0.02, `modern->migration (pin=${pin}) ${id} spurious Baltic must be <= 2%, got ${(baltic * 100).toFixed(1)}%`);
        assert.ok(balkan <= 0.02, `modern->migration (pin=${pin}) ${id} spurious Balkan must be <= 2%, got ${(balkan * 100).toFixed(1)}%`);
        assert.ok(insular <= 0.02, `modern->migration (pin=${pin}) ${id} spurious Insular Celtic must be <= 2%, got ${(insular * 100).toFixed(1)}%`);
        assert.ok(italic <= 0.02, `modern->migration (pin=${pin}) ${id} spurious Italic Roman must be <= 2%, got ${(italic * 100).toFixed(1)}%`);
        assert.ok(
          germanic >= 0.70,
          `modern->migration (pin=${pin}) ${id} Germanic must be >= 70%, got ${(germanic * 100).toFixed(1)}%`,
        );
      }
      for (const id of westSwGermanIds) {
        const slavic = migByKey.get(id)?.slices.find(s => s.key === 'Slavic')?.share ?? 0;
        assert.ok(slavic <= 0.05, `modern->migration (pin=${pin}) West/SW German ${id} Slavic must be <= 5%, got ${(slavic * 100).toFixed(1)}%`);
      }
      assert.ok((migByKey.get('mod_de_bw')?.slices.find(s => s.key === 'Gallic & Gallo-Roman')?.share ?? 0) >= 0.08);
      assert.ok((migByKey.get('mod_de_sn')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) >= 0.40);
      assert.ok((migByKey.get('mod_de_bb')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) >= 0.25);
      assert.ok((migByKey.get('mod_dutch')?.slices.find(s => s.key === 'Germanic')?.share ?? 0) >= 0.90);
      assert.ok((migByKey.get('mod_polish')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) >= 0.80);
      assert.ok((migByKey.get('mod_spanish')?.slices.find(s => s.key === 'Iberian')?.share ?? 0) >= 0.90);
    }

    // 2b. Modern -> Migration subgroup mode (pinned): zero Baltic Iron Age / Alpine Roman / Daco-Roman / Brythonic on Germans
    const migSubPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      knownGroupPinning: true,
      extraAncient: euShard.ancientCohorts,
      extraModern: euShard.modernPopulations,
    });
    const migSubByKey = new Map(migSubPies.map(p => [p.id, p]));
    for (const id of ['mod_german', 'mod_de_by', 'mod_de_bw', 'mod_de_nrw', 'mod_de_ni']) {
      const p = migSubByKey.get(id);
      assert.ok(p, `Missing ${id} in modern->migration subgroup`);
      assert.ok(p.slices.length <= g25.DEFAULT_SUBGROUP_PARSIMONY_MAX_SOURCES);
      const balticIa = p.slices.find(s => s.key === 'Baltic Iron Age')?.share ?? 0;
      const alpine = p.slices.find(s => s.key === 'Alpine Roman')?.share ?? 0;
      const daco = p.slices.find(s => s.key === 'Daco-Roman & Paleo-Balkan')?.share ?? 0;
      const bryth = p.slices.find(s => s.key === 'Brythonic (Britain & Wales)')?.share ?? 0;
      assert.ok(balticIa <= 0.02, `subgroup ${id} Baltic Iron Age must be <= 2%, got ${(balticIa * 100).toFixed(1)}%`);
      assert.ok(alpine <= 0.02, `subgroup ${id} Alpine Roman must be <= 2%, got ${(alpine * 100).toFixed(1)}%`);
      assert.ok(daco <= 0.02, `subgroup ${id} Daco-Roman must be <= 2%, got ${(daco * 100).toFixed(1)}%`);
      const maxBryth = id === 'mod_de_by' ? 0.12 : 0.02;
      assert.ok(bryth <= maxBryth, `subgroup ${id} Brythonic must be <= ${(maxBryth * 100).toFixed(0)}%, got ${(bryth * 100).toFixed(1)}%`);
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
    assert.ok((iaByKey.get('mod_german')?.slices.find(s => s.key === 'Germanic')?.share ?? 0) >= 0.55);
    assert.ok((iaByKey.get('mod_german')?.slices.find(s => s.key === 'Continental Celtic')?.share ?? 0) >= 0.20);
    assert.ok((iaByKey.get('mod_german')?.slices.find(s => s.key === 'Baltic')?.share ?? 0) <= 0.02);
    assert.ok((iaByKey.get('mod_de_bw')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) <= 0.05);
    assert.ok((iaByKey.get('mod_de_nrw')?.slices.find(s => s.key === 'Slavic')?.share ?? 0) <= 0.05);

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

  it('produces well-calibrated, strictly parsimonious (<=4) fits across all 5 epochs and all 6 non-European world scopes', () => {
    const scopeChecks = [
      { scope: 'mena', region: 'mena', shard: menaShard, targetId: 'mod_persian', expectedRe: /Iran|Plateau|Mesopotam|Anatoli|Caucas/i },
      { scope: 'south_asia', region: 'south_asia', shard: sasShard, targetId: 'mod_gujarati', expectedRe: /South Asian|Indus|Indo-Aryan|Dravid|Ganget|Indian/i },
      { scope: 'east_asia', region: 'east_asia', shard: easShard, targetId: 'mod_japanese', expectedRe: /Japan|Jomon|Yayoi|Kofun|East Asian|Korean/i },
      { scope: 'southeast_asia', region: 'southeast_asia', shard: seaShard, targetId: 'mod_vietnamese', expectedRe: /Austroasiatic|Kra-Dai|Southeast Asian|Vietnamese|Austronesian|Sinitic/i },
      { scope: 'sub_saharan_africa', region: 'sub_saharan_africa', shard: ssaShard, targetId: 'mod_amhara', expectedRe: /Horn|Cushitic|Ethio|Nubian|East African|Semitic/i },
      { scope: 'americas', region: 'americas', shard: amShard, targetId: 'mod_quechua', expectedRe: /Andean|South American|Amerindian|Inca/i },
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
          assert.ok(
            p.slices.length >= 1 && p.slices.length <= g25.DEFAULT_PARSIMONY_MAX_SOURCES,
            `Parent slices must strictly respect maxSources (${g25.DEFAULT_PARSIMONY_MAX_SOURCES}), got ${p.slices.length} for ${p.id} in ${sc.scope}/${epoch}`,
          );
          const sum = p.slices.reduce((acc, s) => acc + s.share, 0);
          assert.ok(sum > 0.95 && sum <= 1.001, `Slices must sum near 1, got ${sum} for ${p.id}`);
        }
        if (epoch === 'modern') {
          const anchor = pies.find(p => p.id === sc.targetId);
          assert.ok(anchor, `Expected anchor ${sc.targetId} in ${sc.scope}/modern`);
          const topSlice = anchor.slices[0];
          assert.ok(
            topSlice && topSlice.share >= 0.45 && sc.expectedRe.test(topSlice.key),
            `${sc.scope}/modern ${sc.targetId} expected top match ${sc.expectedRe} >= 45%, got ${JSON.stringify(anchor.slices)}`,
          );
        }
      }
    }
  });

  it('v4.7.1: enforces Saturating Rational-W2 prior, smooth geodesic dispersion, spherical antimeridian centroids, and 7-continent zero-hijack & long-distance migration recovery', () => {
    // 1. Calibrated universal constants invariants (no zero-W2 or zero-subgroup-parsimony regressions)
    assert.ok(g25.DEFAULT_DISTANCE_PRIOR_LAMBDA > 0.05 && g25.DEFAULT_DISTANCE_PRIOR_LAMBDA <= 0.15);
    assert.ok(g25.DEFAULT_DISTANCE_PRIOR_SCALE > 0.10 && g25.DEFAULT_DISTANCE_PRIOR_SCALE <= 0.25);
    assert.ok(g25.DEFAULT_TIKHONOV_LAMBDA > 0 && g25.DEFAULT_TIKHONOV_LAMBDA <= 0.005);
    assert.ok(g25.DEFAULT_GEODESIC_PRIOR_LAMBDA > 0 && g25.DEFAULT_GEODESIC_PRIOR_LAMBDA <= 1e-4);
    assert.ok(g25.DEFAULT_GEODESIC_SCALE_KM >= 1000 && g25.DEFAULT_GEODESIC_SCALE_KM <= 2000);
    assert.ok(g25.DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS > 0 && g25.DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS <= 0.0015);

    // 2. Pure helper invariants: Rational-W2 saturation (incl. extreme-float overflow), haversine WGS84 bounds, geodesic saturation (overflow/underflow), spherical antimeridian mean
    assert.equal(g25.rationalDistancePriorCost(0), 0);
    assert.equal(g25.rationalDistancePriorCost(-1), 0);
    assert.equal(g25.rationalDistancePriorCost(Number.NaN), 0);
    assert.equal(g25.rationalDistancePriorCost(0.04, Infinity), 0.04);
    const localCost = g25.rationalDistancePriorCost(0.0025, 0.168); // d = 0.05
    assert.ok(localCost > 0.00248 && localCost < 0.0025, `Local d=0.05 must match exact d^2 within 1%, got ${localCost}`);
    const farCost = g25.rationalDistancePriorCost(0.25, 0.168); // d = 0.50
    assert.ok(farCost < 0.168 * 0.168 && farCost > 0.025, `Inter-continental d=0.50 must saturate below tau^2, got ${farCost}`);
    const hugeRat = g25.rationalDistancePriorCost(1e200, 0.168);
    assert.ok(Math.abs(hugeRat - 0.168 * 0.168) < 1e-12, `Extreme distSq must saturate to tau^2, got ${hugeRat}`);

    assert.equal(g25.haversineDistanceKm(0, 0, 0, 0), 0);
    assert.equal(g25.haversineDistanceKm(Number.NaN, 0, 0, 0), 0);
    assert.equal(g25.haversineDistanceKm(95, 0, 0, 0), 0);
    assert.equal(g25.haversineDistanceKm(0, 190, 0, 0), 0);
    assert.equal(g25.haversineDistanceKm(1e308, 0, -1e308, 0), 0);
    const eqQuarter = g25.haversineDistanceKm(0, 0, 0, 90);
    assert.ok(Math.abs(eqQuarter - 10007.5) < 5, `Quarter equator must be ~10007.5 km, got ${eqQuarter}`);
    assert.equal(g25.geodesicSaturationPenalty(0), 0);
    assert.equal(g25.geodesicSaturationPenalty(-10), 0);
    assert.ok(Math.abs(g25.geodesicSaturationPenalty(1500, 1500) - 0.5) < 1e-12);
    assert.ok(g25.geodesicSaturationPenalty(20000, 1500) < 1);
    assert.equal(g25.geodesicSaturationPenalty(1e200, 1500), 1);
    assert.equal(g25.geodesicSaturationPenalty(1e-200, 1e-200), 0.5);

    // Antimeridian spherical centroid wraps around +-180 instead of averaging to 0°!
    const antiCent = g25.weightedStratifiedGeoCentroid(
      new Map([
        ['East', [{ coords: new Array(25).fill(0), lat: 10, lon: 179 }]],
        ['West', [{ coords: new Array(25).fill(0), lat: 10, lon: -179 }]],
      ]),
    );
    assert.ok(antiCent && Math.abs(Math.abs(antiCent.lon) - 180) < 1e-6 && Math.abs(antiCent.lat - 10) < 0.1);
    assert.equal(
      g25.weightedStratifiedGeoCentroid(new Map([['Bad', [{ coords: new Array(25).fill(0), lat: 999, lon: 0 }]]])),
      undefined,
    );

    // 3. Smooth geodesic tie-breaking resolves genetically identical sources to the proximate source
    //    (with far_tie deliberately placed at index 0 so lowest-index tie-breaking cannot fake a pass!)
    //    while NEVER overriding a genuine long-distance genetic signal or favoring an unlocated source!
    const identicalVec = [0.05, 0.05, ...new Array(23).fill(0)];
    const distantVec = [0.35, -0.25, ...new Array(23).fill(0)];
    const geoSources = [
      { id: 'far_tie', label: 'FarTie', group: 'FarTie', coords: identicalVec, lat: -35, lon: 150 },
      { id: 'near', label: 'Near', group: 'Near', coords: identicalVec, lat: 50, lon: 10 },
      { id: 'unloc', label: 'Unloc', group: 'Unloc', coords: identicalVec },
      { id: 'far_real', label: 'FarReal', group: 'FarReal', coords: distantVec, lat: -35, lon: 150 },
    ];
    const geoPrep = g25.prepareRegularizedSimplex(geoSources);
    const tieSol = g25.solveRegularizedSimplex(geoPrep, identicalVec, {
      tikhonovLambda: 0.002,
      distancePriorLambda: 0.078,
      targetLat: 50.1,
      targetLon: 10.1,
    });
    assert.ok(
      tieSol.weights[1] > 0.99 && tieSol.weights[0] < 0.01 && tieSol.weights[2] < 0.01,
      `Proximate source at index 1 must beat index-0 far_tie and unlocated source, got [${Array.from(tieSol.weights)}]`,
    );

    // Genuine 50/50 trans-oceanic mixture (target at 50N, 10E; 50% Near + 50% FarReal 16,000 km away!)
    const transOceanMix = identicalVec.map((v, i) => 0.5 * v + 0.5 * distantVec[i]);
    const migSol = g25.solveRegularizedSimplex(geoPrep, transOceanMix, {
      tikhonovLambda: 0.002,
      distancePriorLambda: 0.078,
      targetLat: 50.1,
      targetLon: 10.1,
    });
    assert.ok(
      migSol.weights[3] >= 0.48 &&
        migSol.weights[0] + migSol.weights[1] + migSol.weights[2] >= 0.48 &&
        migSol.weights[1] - migSol.weights[0] > 0.1,
      `Bounded geodesic + Rational-W2 must preserve 50/50 trans-oceanic migration while favoring near over far_tie by >10%, got [${Array.from(migSol.weights)}]`,
    );

    // 3b. Dedicated isolated sub-0.5% hasDustGroup + extreme-far [0.5%, 2%) isExtremeFarDust unit tests
    //     (regretEps: 0, maxSources: 5 so neither maxSources nor backward parsimony masks either branch)
    const dustSources = [
      { id: 'd0', label: 'D0', group: 'LocalA', coords: [0.01, 0, 0, 0, ...new Array(21).fill(0)] },
      { id: 'd1', label: 'D1', group: 'LocalB', coords: [-0.01, 0.01, 0, 0, ...new Array(21).fill(0)] },
      { id: 'd2', label: 'D2', group: 'LocalC', coords: [0, -0.01, 0.01, 0, ...new Array(21).fill(0)] },
      { id: 'd3', label: 'D3', group: 'LocalD', coords: [0, 0, -0.01, 0.01, ...new Array(21).fill(0)] },
      { id: 'd4', label: 'D4', group: 'FarDust', coords: [0, 0, 0, 0, 0.4, ...new Array(20).fill(0)] },
    ];
    const dustPrep = g25.prepareRegularizedSimplex(dustSources);
    const dustLabels = dustSources.map(s => s.group);
    const dustTargetSubHalfPct = [0.003, 0.002, 0.001, 0.001, 0.0035, ...new Array(20).fill(0)];
    const rawSubHalf = g25.solveRegularizedSimplex(dustPrep, dustTargetSubHalfPct, { distancePriorLambda: 0.078 });
    assert.ok(
      rawSubHalf.weights[4] > 0.0005 && rawSubHalf.weights[4] < 0.005,
      `Expected sub-0.5% raw dust weight, got ${rawSubHalf.weights[4]}`,
    );
    const dustFit = g25.solveHierarchicalParsimoniousFit(dustPrep, dustTargetSubHalfPct, dustLabels, {
      distancePriorLambda: 0.078,
      regretEps: 0,
      maxSources: 5,
    });
    assert.equal(dustFit.groupShares.get('FarDust') ?? 0, 0, 'Sub-0.5% dust group must be refit to 0');

    const dustTargetExtremeFar = [0.003, 0.002, 0.001, 0.001, 0.006, 0.015, ...new Array(19).fill(0)];
    const rawExtremeFar = g25.solveRegularizedSimplex(dustPrep, dustTargetExtremeFar, { distancePriorLambda: 0.078 });
    assert.ok(
      rawExtremeFar.weights[4] >= 0.005 && rawExtremeFar.weights[4] < 0.02,
      `Expected extreme-far [0.5%, 2%) raw dust weight, got ${rawExtremeFar.weights[4]}`,
    );
    const extremeFarFit = g25.solveHierarchicalParsimoniousFit(dustPrep, dustTargetExtremeFar, dustLabels, {
      distancePriorLambda: 0.078,
      regretEps: 0,
      maxSources: 5,
    });
    assert.equal(extremeFarFit.groupShares.get('FarDust') ?? 0, 0, 'Extreme-far [0.5%, 2%) dust at d=0.40 must be pruned to 0');

    // 4. All 6 non-European continents + Europe Migration zero hull-corner hijacking checks
    const menaMig = g25.computeMapAncestryPies('modern', 'migration', 'mena', {
      granularity: 'parent', worldScope: 'mena', extraAncient: menaShard.ancientCohorts, extraModern: menaShard.modernPopulations,
    });
    const persian = menaMig.find(p => p.id === 'mod_persian');
    assert.ok(
      persian &&
        (persian.slices.find(s => s.key === 'Sasanian Iran')?.share ?? 0) >= 0.35 &&
        (persian.slices.find(s => s.key === 'Late Antique North Africa')?.share ?? 0) <= 0.02,
    );

    const sasMig = g25.computeMapAncestryPies('modern', 'migration', 'south_asia', {
      granularity: 'parent', worldScope: 'south_asia', extraAncient: sasShard.ancientCohorts, extraModern: sasShard.modernPopulations,
    });
    const tamil = sasMig.find(p => p.id === 'mod_tamil');
    assert.ok(
      tamil &&
        (tamil.slices.find(s => s.key === 'Late Antique South Asia')?.share ?? 0) >= 0.94 &&
        (tamil.slices.find(s => s.key === 'Himalayan IA')?.share ?? 0) <= 0.06,
    );

    const easMig = g25.computeMapAncestryPies('modern', 'migration', 'east_asia', {
      granularity: 'parent', worldScope: 'east_asia', extraAncient: easShard.ancientCohorts, extraModern: easShard.modernPopulations,
    });
    const tibetan = easMig.find(p => p.id === 'mod_tibetan');
    assert.ok(
      tibetan &&
        (tibetan.slices.find(s => s.key === 'Sixteen Kingdoms & Northern Wei')?.share ?? 0) >= 0.94 &&
        (tibetan.slices.find(s => /Steppe/i.test(s.key))?.share ?? 0) <= 0.05,
    );

    const seaMig = g25.computeMapAncestryPies('modern', 'migration', 'southeast_asia', {
      granularity: 'parent', worldScope: 'southeast_asia', extraAncient: seaShard.ancientCohorts, extraModern: seaShard.modernPopulations,
    });
    const thai = seaMig.find(p => p.id === 'mod_thai');
    assert.ok(
      thai &&
        (thai.slices.find(s => /Oceanian|Lapita/i.test(s.key))?.share ?? 0) <= 0.02 &&
        (thai.slices.find(s => /Sahul|Melanesian/i.test(s.key))?.share ?? 0) <= 0.04,
    );

    const ssaMig = g25.computeMapAncestryPies('modern', 'migration', 'sub_saharan_africa', {
      granularity: 'parent', worldScope: 'sub_saharan_africa', extraAncient: ssaShard.ancientCohorts, extraModern: ssaShard.modernPopulations,
    });
    const san = ssaMig.find(p => p.id === 'mod_san');
    assert.ok(san && san.slices[0]?.key === 'Southern African Forager' && san.slices[0].share >= 0.80);

    const amMig = g25.computeMapAncestryPies('modern', 'migration', 'americas', {
      granularity: 'parent', worldScope: 'americas', extraAncient: amShard.ancientCohorts, extraModern: amShard.modernPopulations,
    });
    const maya = amMig.find(p => p.id === 'mod_maya');
    assert.ok(maya && maya.slices[0]?.key === 'Mesoamerican & Caribbean Ancient' && maya.slices[0].share >= 0.80);

    // 5. Real trans-continental synthetic admixture recovery (50/50 AND 95/5 verifying Rational-W2 saturation vs unbounded W2!)
    const globMod = g25.buildGroupCentroids('modern', 'parent', { worldScope: 'global' }, g25.ANCIENT_COHORTS, g25.MODERN_POPULATIONS);
    const globPrep = g25.prepareRegularizedSimplex(globMod);
    const globLabels = globMod.map(s => s.group);
    const mixCoords = (a, b, wa) => a.map((v, i) => wa * v + (1 - wa) * b[i]);
    const spaYor = g25.solveHierarchicalParsimoniousFit(
      globPrep,
      mixCoords(modById.get('mod_spanish').coords, modById.get('mod_yoruba').coords, 0.5),
      globLabels,
      { targetLat: 18.5, targetLon: -70.0 },
    );
    const spaYorIb = (spaYor.groupShares.get('Romance') ?? 0) + (spaYor.groupShares.get('Vasconic') ?? 0);
    assert.ok(spaYorIb >= 0.45 && (spaYor.groupShares.get('West African') ?? 0) >= 0.45);
    const spaQue = g25.solveHierarchicalParsimoniousFit(
      globPrep,
      mixCoords(modById.get('mod_spanish').coords, modById.get('mod_quechua').coords, 0.5),
      globLabels,
      { targetLat: -12.0, targetLon: -77.0 },
    );
    const spaQueIb = (spaQue.groupShares.get('Romance') ?? 0) + (spaQue.groupShares.get('Vasconic') ?? 0);
    const amShare = [...spaQue.groupShares.entries()].filter(([k]) => /Amerind|Andean|Mesoamer/i.test(k)).reduce((s, [, v]) => s + v, 0);
    assert.ok(spaQueIb >= 0.45 && amShare >= 0.45);

    // 95/5 Spanish + Yoruba proves Rational-W2 (tau=0.168) preserves small inter-continental signal where unbounded scale=Infinity collapses it!
    const spa95Yor5Vec = mixCoords(modById.get('mod_spanish').coords, modById.get('mod_yoruba').coords, 0.95);
    const rat95 = g25.solveHierarchicalParsimoniousFit(globPrep, spa95Yor5Vec, globLabels, { targetLat: 40.4, targetLon: -3.7 });
    const unb95 = g25.solveHierarchicalParsimoniousFit(globPrep, spa95Yor5Vec, globLabels, { distancePriorScale: Infinity, targetLat: 40.4, targetLon: -3.7 });
    assert.ok((rat95.groupShares.get('West African') ?? 0) >= 0.03, `Rational-W2 must preserve 5% trans-continental admixture, got ${rat95.groupShares.get('West African')}`);
    assert.ok((unb95.groupShares.get('West African') ?? 0) < 0.015, `Unbounded W2 baseline expected to under-recover 5% trans-continental admixture`);
  });

  it('v4.7.2: enforces sample-size-aware Efron-Morris pooling, hardened m17_* Huber damping, polar bounds, DoS guards, and local multi-sample m17_* gross-error screening', () => {
    assert.ok(DEFAULT_JAMES_STEIN_SIGMA > 0 && DEFAULT_JAMES_STEIN_SIGMA <= 0.05);
    assert.ok(g25.DEFAULT_PARSIMONY_REGRET_EPS >= 0.0010 && g25.DEFAULT_PARSIMONY_REGRET_EPS <= 0.0020);

    // 1. Synthetic m17_* sub-town bullseye surrounded by consistent regional neighbors gets smoothly Huber-damped,
    //    while canonical mod_* averages, primary xmod_* ethnic cohorts, isolated anchors, and borders are preserved!
    const pts = [
      { id: 'mod_center', lat: 48.6, lon: 9.0 },
      { id: 'mod_east', lat: 48.8, lon: 11.5 },
      { id: 'xmod_n1', lat: 49.4, lon: 9.8 },
      { id: 'xmod_n2', lat: 48.2, lon: 10.2 },
      { id: 'm17_town_spike', lat: 48.96, lon: 10.13 },
      { id: 'xmod_indigenous', lat: 49.0, lon: 10.0 },
      { id: 'mod_island', lat: 42.1, lon: 9.1 },
    ];
    const shares = [
      new Float32Array([0.75, 0.25]),
      new Float32Array([0.70, 0.30]),
      new Float32Array([0.78, 0.22]),
      new Float32Array([0.72, 0.28]),
      new Float32Array([0.20, 0.80]),
      new Float32Array([0.15, 0.85]),
      new Float32Array([0.05, 0.95]),
    ];
    const dampedClean = dampRegionalSurfaceOutliers(pts.slice(0, 5).concat([pts[6]]), shares.slice(0, 5).concat([shares[6]]));
    assert.strictEqual(dampedClean[0], shares[0]);
    assert.strictEqual(dampedClean[5], shares[6]);
    assert.ok(dampedClean[4][0] > 0.50 && dampedClean[4][0] < 0.68, `Expected smooth Huber-damped share in (0.50, 0.68) below median 0.735, got ${dampedClean[4][0]}`);
    assert.ok(Math.abs(dampedClean[4][0] + dampedClean[4][1] - 1) < 1e-5);
    assert.ok(Math.abs(shares[4][0] - 0.20) < 1e-6, 'Input shareMatrix must remain immutable');

    // Mutation-sensitive prefix guard checks: isolated mod_* and xmod_* outliers surrounded ONLY by
    // discordant [0.70..0.78] neighbors (no agreeing m17_* neighbor) must remain strictly untouched (===)!
    const isolatedModOut = dampRegionalSurfaceOutliers(
      pts.slice(0, 4).concat([{ id: 'mod_isolated_outlier', lat: 48.96, lon: 10.13 }]),
      shares.slice(0, 4).concat([shares[5]]),
    );
    assert.strictEqual(isolatedModOut[4], shares[5], 'Isolated canonical mod_* anchor must never be damped');
    const isolatedXmodOut = dampRegionalSurfaceOutliers(
      pts.slice(0, 4).concat([pts[5]]),
      shares.slice(0, 4).concat([shares[5]]),
    );
    assert.strictEqual(isolatedXmodOut[4], shares[5], 'Isolated primary xmod_* cohort must never be damped');

    // Closest-neighbor unanimity guard: when even ONE local neighbor agrees with m17_*, preserve border cline!
    const dampedWithIndig = dampRegionalSurfaceOutliers(pts, shares);
    assert.strictEqual(dampedWithIndig[5], shares[5], 'Primary xmod_* indigenous cohort must never be damped');
    assert.strictEqual(dampedWithIndig[4], shares[4], 'Closest-neighbor agreement must preserve minority cline');

    // Polar latitude (|lat| = 88.5 deg) must find true haversine neighbors across wide longitude differences
    const polarPts = [
      { id: 'mod_p1', lat: 88.5, lon: 0 },
      { id: 'mod_p2', lat: 88.5, lon: 90 },
      { id: 'mod_p3', lat: 88.5, lon: 180 },
      { id: 'mod_p4', lat: 88.5, lon: -90 },
      { id: 'm17_pole_spike', lat: 88.8, lon: 45 },
    ];
    const polarShares = [
      new Float32Array([0.85, 0.15]),
      new Float32Array([0.82, 0.18]),
      new Float32Array([0.86, 0.14]),
      new Float32Array([0.84, 0.16]),
      new Float32Array([0.10, 0.90]),
    ];
    const polarOut = dampRegionalSurfaceOutliers(polarPts, polarShares);
    assert.ok(polarOut[4][0] > 0.55, `Polar spike at 88.8N must be damped via pole-safe maxLonDelta, got ${polarOut[4][0]}`);

    // Hostile DoS / null / NaN / Infinity / short-row / non-string-id guards with vLen >= 5 valid anchors
    // so the DoS-capped neighbor allocation and damping loop actually execute and damp the valid m17_* outlier!
    assert.doesNotThrow(() => {
      const hostilePts = [
        null,
        { id: 123, lat: 48.6, lon: 9.0 },
        { id: 'm17_nan_coord', lat: Number.NaN, lon: 9.0 },
        { id: 'mod_a', lat: 48.6, lon: 9.0 },
        { id: 'mod_b', lat: 48.8, lon: 10.5 },
        { id: 'xmod_c', lat: 49.4, lon: 9.8 },
        { id: 'xmod_d', lat: 48.2, lon: 10.2 },
        { id: 'm17_valid_spike', lat: 48.96, lon: 10.13 },
        { id: 'mod_short', lat: 48.7, lon: 9.2 },
        { id: 'm17_inf', lat: 48.65, lon: 9.05 },
        { id: 'm17_nan_share', lat: 48.75, lon: 9.15 },
      ];
      const hostileShares = [
        new Float32Array([1, 0]),
        new Float32Array([1, 0]),
        new Float32Array([0.1, 0.9]),
        new Float32Array([0.75, 0.25]),
        new Float32Array([0.72, 0.28]),
        new Float32Array([0.78, 0.22]),
        new Float32Array([0.74, 0.26]),
        new Float32Array([0.15, 0.85]),
        new Float32Array([0.8]),
        new Float32Array([Infinity, 0]),
        new Float32Array([Number.NaN, 0.5]),
      ];
      const hostileOut = dampRegionalSurfaceOutliers(hostilePts, hostileShares, {
        neighborK: 1e9,
        maxRadiusKm: 1e6,
        minNeighbors: Number.NaN,
      });
      assert.equal(hostileOut.length, hostileShares.length);
      assert.notStrictEqual(hostileOut, hostileShares, 'DoS-capped loop must execute on vLen >= 5 valid anchors');
      assert.ok(Number.isFinite(hostileOut[7][0]) && hostileOut[7][0] > 0.50 && hostileOut[7][0] < 0.68, `Valid m17_* outlier must be damped cleanly under hostile peers, got ${hostileOut[7][0]}`);
      assert.strictEqual(hostileOut[9], hostileShares[9], 'Invalid Infinity row must be skipped rather than rewritten');
      assert.strictEqual(hostileOut[10], hostileShares[10], 'Invalid NaN row must be skipped rather than rewritten');
    });
    const nullOptsOut = dampRegionalSurfaceOutliers(polarPts, polarShares, null);
    assert.ok(Number.isFinite(nullOptsOut[4][0]) && nullOptsOut[4][0] > 0.55, 'Null options must fall back to defaults and damp polar spike');

    // 2. Multi-sample (n = 22) m17_* extreme gross local 25D outlier (> 0.22, <= 2.2 deg, same group) is screened,
    //    while clean cohorts and distinct-group indigenous populations are retained!
    const baseVec = [0.13, 0.13, 0.06, ...new Array(22).fill(0)];
    const outlierVec = [-0.20, -0.20, -0.10, ...new Array(22).fill(0)];
    const surfacePool = [
      { id: 'mod_nb1', lat: 48.6, lon: 9.0, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'mod_nb2', lat: 48.8, lon: 11.5, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'mod_nb3', lat: 49.4, lon: 9.8, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'mod_nb4', lat: 48.2, lon: 10.2, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'mod_nb5', lat: 49.8, lon: 8.8, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'mod_nb6', lat: 47.9, lon: 9.5, n: 30, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
      { id: 'm17_multi_outlier', lat: 48.96, lon: 10.13, n: 22, country: 'Germany', macroGroup: 'Germanic', coords: outlierVec },
      { id: 'm17_distinct_group', lat: 48.96, lon: 10.13, n: 15, country: 'Germany', macroGroup: 'Distinct', coords: outlierVec },
      { id: 'm17_multi_clean', lat: 49.05, lon: 10.25, n: 22, country: 'Germany', macroGroup: 'Germanic', coords: baseVec },
    ];
    const screened = g25.filterModernSurfaceAnchors(surfacePool);
    assert.equal(screened.some(a => a.id === 'm17_multi_outlier'), false, 'Multi-sample m17_* gross local outlier must be screened');
    assert.equal(screened.some(a => a.id === 'm17_distinct_group'), true, 'Distinct-group multi-sample m17_* must be retained');
    assert.equal(screened.some(a => a.id === 'm17_multi_clean'), true, 'Clean multi-sample m17_* cohort must be retained');

    // 3. Smooth sample-size-aware Efron-Morris pooling pools sparse n=1 ancient subgroups strongly while
    //    leaving well-sampled n=200 subgroups virtually untouched, and honors explicit isAncientPanelOverride!
    const parCustom = [{ id: 'custom_par', label: 'P', group: 'P', coords: [0.10, ...new Array(24).fill(0)] }];
    const parAnc = [{ id: 'anc_centroid_P', label: 'P', group: 'P', coords: [0.10, ...new Array(24).fill(0)] }];
    const subC = [
      { id: 's_tiny', label: 'S1', group: 'S1', coords: [0.12, ...new Array(24).fill(0)], sampleCount: 1 },
      { id: 's_big', label: 'S2', group: 'S2', coords: [0.08, ...new Array(24).fill(0)], sampleCount: 200 },
    ];
    const s2p = new Map([['S1', 'P'], ['S2', 'P']]);
    const ancExplicit = buildHierarchicalFitPanel(parCustom, subC, s2p, true);
    const ancByPrefix = buildHierarchicalFitPanel(parAnc, subC, s2p);
    const modExplicitOff = buildHierarchicalFitPanel(parAnc, subC, s2p, false);
    assert.ok(ancExplicit.fitSources[0].coords[0] < 0.115 && ancExplicit.fitSources[0].coords[0] > 0.105, 'Explicit true override must pool sparse n=1 ancient subgroup toward parent');
    assert.ok(ancByPrefix.fitSources[0].coords[0] < 0.115 && ancByPrefix.fitSources[0].coords[0] > 0.105, 'Default anc_centroid_* fallback must pool sparse n=1 subgroup toward parent');
    assert.equal(ancExplicit.fitSources[1].coords[0], 0.08, 'Well-sampled n=200 subgroup must remain untouched');
    assert.equal(modExplicitOff.fitSources[0].coords[0], 0.12, 'Explicit false override must disable pooling even on anc_centroid_* parent IDs');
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
    assert.ok(rom, 'Expected mod_romanian in MODERN_POPULATIONS');
    assert.equal(g25.classifyPopulationLayer(rom), 'regional');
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

    // Anatolian & Pontic Greek Communities (must NEVER misclassify Pontic Steppe Alans, Khazars, or Pontic Ukrainians!)
    const smyrna = euShard.modernPopulations.find(p => p.id === 'xmod_greek_western_anatolia_smyrna');
    assert.ok(smyrna);
    assert.equal(g25.classifyPopulationLayer(smyrna), 'anatolian-greek');
    const alan = g25.ANCIENT_COHORTS.find(c => c.id === 'mig_stp_ru_chechnya_alan');
    const khazar = g25.ANCIENT_COHORTS.find(c => c.id === 'mig_stp_ru_samara_khazar');
    const ukrPontic = euShard.modernPopulations.find(p => p.id === 'm17_ukraine_eu_821');
    assert.ok(alan && khazar && ukrPontic);
    assert.equal(g25.classifyPopulationLayer(alan), 'regional');
    assert.equal(g25.classifyPopulationLayer(khazar), 'regional');
    assert.equal(g25.classifyPopulationLayer(ukrPontic), 'regional');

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

    // MENA land-mask alignment: European Romani in Spain/Balkans must NOT appear under MENA
    const modMenaLayers = g25.getAvailablePopulationLayers('modern', 'mena', {
      extraModern: [...menaShard.modernPopulations, ...sasShard.modernPopulations],
    });
    assert.equal(
      modMenaLayers.some(l => l.id === 'romani-europe'),
      false,
      'European Romani sites outside MENA must not appear in getAvailablePopulationLayers(modern, mena)',
    );

    // Medieval MENA: European Jewish cohorts are masked out (undefined), while anatolian-greek (network-pins)
    // and modern MENA jewish-europe must match Kriging and Territories unconditionally.
    const medMenaExtra = [...euShard.ancientCohorts, ...menaShard.ancientCohorts];
    const medMenaLayers = g25.getAvailablePopulationLayers('medieval', 'mena', {
      extraAncient: medMenaExtra,
    });
    assert.equal(
      medMenaLayers.find(l => l.id === 'jewish-europe'),
      undefined,
      'European medieval Jewish cohorts must be excluded by MENA land mask',
    );
    const medMenaGrk = medMenaLayers.find(l => l.id === 'anatolian-greek');
    assert.ok(medMenaGrk && medMenaGrk.sampleCount >= 1 && medMenaGrk.sampleCount < 4);
    assert.equal(medMenaGrk.renderMode, 'network-pins');
    const medMenaGrkKrig = g25.computeEpochKrigingHeatmap(
      modById.get('mod_gr_att').coords,
      'medieval',
      'mena',
      0.1,
      { populationLayer: 'anatolian-greek', extraAncient: medMenaExtra, gridSize: { cols: 24, rows: 16 } },
    );
    assert.equal(medMenaGrkKrig.renderMode, medMenaGrk.renderMode);
    assert.equal(medMenaGrkKrig.anchors.length, medMenaGrk.sampleCount);

    const modMenaExtra = [...euShard.modernPopulations, ...menaShard.modernPopulations, ...sasShard.modernPopulations];
    const modMenaAllLayers = g25.getAvailablePopulationLayers('modern', 'mena', {
      extraModern: modMenaExtra,
    });
    const modMenaJew = modMenaAllLayers.find(l => l.id === 'jewish-europe');
    assert.ok(modMenaJew && modMenaJew.sampleCount >= 4 && modMenaJew.renderMode === 'kriging');
    const modMenaJewKrig = g25.computeEpochKrigingHeatmap(
      modById.get('mod_ashkenazi_poland').coords,
      'modern',
      'mena',
      0.1,
      { populationLayer: 'jewish-europe', extraModern: modMenaExtra, gridSize: { cols: 24, rows: 16 } },
    );
    const modMenaJewTerr = g25.computePeopleGroupTerritories('modern', 'parent', 'mena', {
      populationLayer: 'jewish-europe',
      extraModern: modMenaExtra,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(modMenaJewKrig.renderMode, modMenaJew.renderMode);
    assert.equal(modMenaJewKrig.anchors.length, modMenaJew.sampleCount);
    assert.equal(modMenaJewTerr.renderMode, modMenaJew.renderMode);
    assert.equal(
      modMenaJewTerr.groups.reduce((s, g) => s + g.siteCount, 0),
      modMenaJew.sampleCount,
      'Territories site count on MENA jewish-europe must match getAvailablePopulationLayers exactly',
    );
  });

  it('threads populationLayer cleanly through Kriging, Territories, RGB Blend, Hybrid Territories, and Predominant Y-DNA without over-interpolating sparse layers', async () => {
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
    assert.ok(sparseKrig.values.every(v => Number.isNaN(v)), 'Sparse network-pins Kriging must leave entire grid uninterpolated (NaN)');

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
    // 5. RGB Blend & Hybrid Territories sparse network-pins + landMask cache immutability
    const sparseRgb = g25.computeRgbBlendMap('medieval', 'medieval', 'europe', ['Medieval Iberian & Med'], {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseRgb.populationLayer, 'jewish-europe');
    assert.equal(sparseRgb.renderMode, 'network-pins');
    assert.equal(sparseRgb.points.length, 2);
    assert.ok(sparseRgb.channelGrids[0].every(v => v === 0), 'Sparse network-pins RGB channelGrid must be zeroed');
    const origLandCount = sparseRgb.landMask.reduce((acc, v) => acc + (v ? 1 : 0), 0);
    assert.ok(origLandCount > 0);
    sparseRgb.landMask.fill(0);
    const sparseRgb2 = g25.computeRgbBlendMap('medieval', 'medieval', 'europe', ['Medieval Iberian & Med'], {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(
      sparseRgb2.landMask.reduce((acc, v) => acc + (v ? 1 : 0), 0),
      origLandCount,
      'Mutating network-pins landMask must never corrupt ADVANCED_LAND_MASK_CACHE',
    );

    const sparseHyb = g25.computeHybridTerritoryMap('medieval', 'medieval', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseHyb.populationLayer, 'jewish-europe');
    assert.equal(sparseHyb.renderMode, 'network-pins');
    assert.equal(sparseHyb.points.length, 2);

    // 5b. Cross-epoch & dense non-regional Hybrid & RGB admixture preserve full sourceBasis panel
    const crossEpochJewHyb = g25.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      populationLayer: 'jewish-europe',
      extraAncient: euShard.ancientCohorts,
      extraModern: [...euShard.modernPopulations, ...menaShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(crossEpochJewHyb.renderMode, 'kriging');
    assert.ok(crossEpochJewHyb.points.length >= 4, `Expected >=4 modern->migration jewish-europe Hybrid points, got ${crossEpochJewHyb.points.length}`);
    assert.ok(crossEpochJewHyb.groups.length >= 2, 'Cross-epoch jewish-europe Hybrid must preserve multi-group reference basis');

    const crossEpochJewRgb = g25.computeRgbBlendMap('modern', 'migration', 'europe', ['Italic Roman', 'Germanic'], {
      metric: 'admixture',
      populationLayer: 'jewish-europe',
      extraAncient: euShard.ancientCohorts,
      extraModern: [...euShard.modernPopulations, ...menaShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(crossEpochJewRgb.renderMode, 'kriging');
    assert.ok(crossEpochJewRgb.points.length >= 4);

    const crossEpochRomaHyb = g25.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      populationLayer: 'romani-europe',
      extraAncient: euShard.ancientCohorts,
      extraModern: [...euShard.modernPopulations, ...sasShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(crossEpochRomaHyb.renderMode, 'kriging');
    assert.ok(crossEpochRomaHyb.points.length >= 4, `Expected >=4 romani-europe Hybrid points, got ${crossEpochRomaHyb.points.length}`);

    const transAtlHyb = g25.computeHybridTerritoryMap('modern', 'modern', 'americas', {
      populationLayer: 'trans-atlantic-diaspora',
      extraModern: [...euShard.modernPopulations, ...amShard.modernPopulations, ...ssaShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(transAtlHyb.renderMode, 'kriging');
    assert.ok(transAtlHyb.points.length >= 10, `Expected >=10 trans-atlantic-diaspora Americas Hybrid points, got ${transAtlHyb.points.length}`);

    // 5c. Sparse non-regional affinity & uniparental layers must NEVER leak out-of-region anchors
    const noLeakAff = g25.computeRgbBlendMap('modern', 'migration', 'europe', ['Germanic'], {
      metric: 'affinity',
      populationLayer: 'trans-atlantic-diaspora',
      extraModern: [...euShard.modernPopulations, ...amShard.modernPopulations, ...ssaShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(noLeakAff.renderMode, 'network-pins');
    assert.ok(noLeakAff.points.length < 4, `trans-atlantic-diaspora on Europe must not pull Americas anchors, got ${noLeakAff.points.length}`);

    const noLeakY = g25.computePredominantYdnaMap('modern', 'americas', {
      populationLayer: 'anatolian-greek',
      extraModern: [...euShard.modernPopulations, ...amShard.modernPopulations],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(noLeakY.renderMode, 'network-pins');
    assert.equal(noLeakY.points.length, 0, 'anatolian-greek on Americas must not leak European/Anatolian Y-DNA anchors');

    // 6. Predominant Y-DNA & mtDNA sparse network-pins + AADR ancient mtDNA isolation
    await g25.loadMtDnaBaselines();
    const sparseY = g25.computePredominantYdnaMap('medieval', 'europe', {
      populationLayer: 'jewish-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(sparseY.populationLayer, 'jewish-europe');
    assert.equal(sparseY.renderMode, 'network-pins');

    const romaAncientMt = g25.computePredominantMtdnaMap('medieval', 'europe', {
      populationLayer: 'romani-europe',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(romaAncientMt.populationLayer, 'romani-europe');
    assert.equal(romaAncientMt.renderMode, 'network-pins');
    assert.equal(romaAncientMt.points.length, 0, 'AADR regional ancient mtDNA sites must not leak into medieval romani-europe');

    // 6b. Modern trans-atlantic-diaspora & cross-scope MENA anatolian-greek must survive uniparental Y-DNA & mtDNA maps
    const syntheticTransAtl = {
      ...euShard.modernPopulations.find(p => p.id === 'xmod_afrikaner'),
      id: 'xmod_afrikaner_uniparental_test',
      lat: -33.9,
      lon: 18.4,
      ySubcladeShares: { 'R1b-U106': 0.55, 'I1': 0.45 },
      mtSubcladeShares: { 'H1': 0.6, 'U5': 0.4 },
    };
    const transAtlY = g25.computePredominantYdnaMap('modern', 'world', {
      populationLayer: 'trans-atlantic-diaspora',
      extraModern: [syntheticTransAtl],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(transAtlY.points.some(p => p.id === 'xmod_afrikaner_uniparental_test'), 'trans-atlantic-diaspora Y-DNA must retain modern post-1492 populations');

    const transAtlMt = g25.computePredominantMtdnaMap('modern', 'world', {
      populationLayer: 'trans-atlantic-diaspora',
      extraModern: [syntheticTransAtl],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(transAtlMt.points.some(p => p.id === 'xmod_afrikaner_uniparental_test'), 'trans-atlantic-diaspora mtDNA must retain modern post-1492 populations');

    const trabzonBase = euShard.modernPopulations.find(p => p.id === 'm17_turkey_eu_562');
    assert.ok(trabzonBase, 'Expected m17_turkey_eu_562 in Europe shard');
    const trabzonWithMt = {
      ...trabzonBase,
      id: 'm17_turkey_eu_562_mt_test',
      mtSubcladeShares: { 'H1': 0.5, 'J1': 0.5 },
    };
    const menaAnatGrkMt = g25.computePredominantMtdnaMap('modern', 'mena', {
      populationLayer: 'anatolian-greek',
      includePeriphery: false,
      extraModern: [...menaShard.modernPopulations, trabzonWithMt],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(
      menaAnatGrkMt.points.some(p => p.id === 'm17_turkey_eu_562_mt_test'),
      'Cross-scope MENA anatolian-greek mtDNA must retain in-bounds Anatolian Greek sites with worldScope=europe',
    );

    // 7. End-to-end LRU cache isolation (regional -> non-regional -> regional) & invalid populationLayer fallback
    const cacheOpts = { extraAncient: euShard.ancientCohorts, gridSize: { cols: 24, rows: 16 } };
    const regBefore = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, cacheOpts);
    const jewMid = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, { ...cacheOpts, populationLayer: 'jewish-europe' });
    const regAfter = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, cacheOpts);
    assert.equal(regBefore.populationLayer, 'regional');
    assert.equal(jewMid.populationLayer, 'jewish-europe');
    assert.equal(regAfter.populationLayer, 'regional');
    assert.equal(regAfter.anchors.length, regBefore.anchors.length);
    assert.notEqual(jewMid.anchors.length, regBefore.anchors.length);

    for (const badLayer of ['__proto__', 'constructor', 'not-a-layer']) {
      const kBad = g25.computeEpochKrigingHeatmap(target, 'medieval', 'europe', 0.1, { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      const tBad = g25.computePeopleGroupTerritories('medieval', 'parent', 'europe', { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      const rBad = g25.computeRgbBlendMap('medieval', 'medieval', 'europe', ['Medieval Iberian & Med'], { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      const hBad = g25.computeHybridTerritoryMap('medieval', 'medieval', 'europe', { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      const yBad = g25.computePredominantYdnaMap('medieval', 'europe', { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      const mBad = g25.computePredominantMtdnaMap('medieval', 'europe', { populationLayer: badLayer, gridSize: { cols: 20, rows: 12 } });
      for (const r of [kBad, tBad, rBad, hBad, yBad, mBad]) {
        assert.equal(r.populationLayer, 'regional', `Invalid populationLayer "${badLayer}" must fall back to regional`);
      }
    }

    // 8. Default regional mode preserves existing Warsaw modern co-location & medieval exclusion behavior 100%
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
