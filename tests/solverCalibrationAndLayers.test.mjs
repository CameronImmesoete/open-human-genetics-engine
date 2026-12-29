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

    // 2. Analytic s=2 and s=3 exact first-order KKT stationarity check (tikhonovLambda, distancePriorLambda, adcPenalty > 0)
    const verifyKktStationarity = (prepObj, targetVec, sol, lamTik, lamLin, adcPen) => {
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
        g[i] = 2 * (gw + lamTik * dSq[i] * sol.weights[i] - yDotA[i] + sp * pen[i]) + lamLin * dSq[i];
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
      { id: 't1', label: 'T1', group: 'A', coords: [0.1, 0, 0, ...new Array(22).fill(0)] },
      { id: 't2', label: 'T2', group: 'B', coords: [0, 0.1, 0, ...new Array(22).fill(0)] },
      { id: 't3', label: 'T3', group: 'C', coords: [0, 0, 0.1, ...new Array(22).fill(0)] },
      { id: 't4', label: 'T4', group: 'D', coords: vThird },
    ];
    const triPrep = g25.prepareRegularizedSimplex(triSources);
    // s=2 interior target (exercises analytic s=2 KKT formula directly)
    const s2Target = [0.06, 0.04, 0, ...new Array(22).fill(0)];
    const s2 = g25.solveRegularizedSimplex(triPrep, s2Target, {
      tikhonovLambda: 0.02,
      distancePriorLambda: 0.015,
      adcPenalty: 0.25,
    });
    assert.ok(s2.weights[0] > 0.5 && s2.weights[1] > 0.3 && s2.weights[2] < 1e-9 && s2.weights[3] < 1e-9);
    verifyKktStationarity(triPrep, s2Target, s2, 0.02, 0.015, 0.25);

    // s=3 interior target (exercises analytic s=3 KKT formula directly)
    const s3Target = [0.04, 0.035, 0.025, ...new Array(22).fill(0)];
    const s3 = g25.solveRegularizedSimplex(triPrep, s3Target, {
      tikhonovLambda: 0.015,
      distancePriorLambda: 0.01,
      adcPenalty: 0.25,
    });
    assert.ok(s3.weights[0] > 0.35 && s3.weights[1] > 0.3 && s3.weights[2] > 0.2 && s3.weights[3] < 1e-9);
    const s3Sum = s3.weights[0] + s3.weights[1] + s3.weights[2] + s3.weights[3];
    assert.ok(Math.abs(s3Sum - 1) < 1e-12);
    verifyKktStationarity(triPrep, s3Target, s3, 0.015, 0.01, 0.25);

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
      distancePriorLambda: 0.01,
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
