import assert from 'node:assert/strict';
import { EXPECTED_DATASET_LICENSE_COUNT } from './helpers/parityManifest.mjs';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const mca = await importDist('multiComponentAffinity.js');
const extendedCorpus = await importDist('extendedCorpus.js');
const worldScopes = await importDist('worldScopes.js');
const worldGeo = await importDist('worldGeo.js');
const selMod = await importDist('selectionSvLab.js');
const argMod = await importDist('argTreeExplorer.js');
const altEras = await importDist('alternativeModernEras.js');
const gedMod = await importDist('gedmatch.js');
const langAtlas = await importDist('languageAtlas.js');
const langShard = await importDist('languageAtlasShard.js');
const ncMod = await importDist('rsidExplorerNonClinical.js');
const ncShard = await importDist('rsidExplorerNonClinicalShard.js');
const licenseMeta = await importDist('licenseMeta.js');
const ohgeDecode = await importDist('ohgeDecode.js');
const { deflateRawSync } = await import('node:zlib');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);

function toAffinityRefs(pops) {
  return pops.map(p => ({
    id: p.id,
    label: p.display,
    macroGroup: p.macroGroup,
    worldScope: p.worldScope,
    lat: p.lat,
    lon: p.lon,
    coords: p.coords,
  }));
}

function blendCoords(weightedList) {
  const dims = weightedList[0][0].length;
  const out = new Array(dims).fill(0);
  for (const [vec, w] of weightedList) {
    for (let k = 0; k < dims; k++) out[k] += vec[k] * w;
  }
  return out;
}

function assertDeepFrozenNoNegZero(val, loc = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${loc}: non-finite number ${val}`);
    assert.equal(Object.is(val, -0), false, `${loc}: negative zero detected`);
    return;
  }
  if (val === null || typeof val !== 'object') return;
  assert.equal(Object.isFrozen(val), true, `${loc}: expected frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${loc}[${i}]`);
    return;
  }
  for (const k of Object.keys(val)) assertDeepFrozenNoNegZero(val[k], `${loc}.${k}`);
}

describe('v2.8.2 PR-V7-C1 Mandatory Transitive-AST G25-Free Firewall & H13-B-04 Zero-Clinical Subpath', () => {
  it('enforces zero transitive imports of G25_CITATIONS or G25 coordinate modules and zero BSD-3-Clause/ISC metadata on all 8 G25-free subpaths', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const g25FreeSubpaths = [
      './rsid-explorer/non-clinical',
      './rsid-explorer/non-clinical-shard',
      './arg-tree-explorer',
      './archaic-deserts',
      './selection-sv-lab',
      './language-atlas',
      './mtdna-baselines',
      './multi-component-affinity',
    ];
    const forbiddenG25Modules = new Set([
      'dist/citations.js',
      'dist/datasets.js',
      'dist/extendedCorpus.js',
      'dist/corpusShards.js',
      'dist/parser.js',
      'dist/solver.js',
      'dist/pca.js',
      'dist/kriging.js',
      'dist/territories.js',
      'dist/rsidExplorer.js',
      'dist/rsidExplorerShard.js',
      'dist/traitsCatalog.js',
      'dist/traitCitations.js',
    ]);
    const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+)['"]/g;

    for (const sp of g25FreeSubpaths) {
      assert.ok(pkg.exports[sp]?.import, `Missing package export ${sp}`);
      const visited = new Set();
      const stack = [path.resolve(REPO_ROOT, pkg.exports[sp].import)];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (visited.has(cur)) continue;
        visited.add(cur);
        const code = readFileSync(cur, 'utf8');
        assert.equal(code.includes('G25_CITATIONS'), false, `${sp} (${cur}) must never reference G25_CITATIONS`);
        impRe.lastIndex = 0;
        let m;
        while ((m = impRe.exec(code)) !== null) {
          stack.push(path.resolve(path.dirname(cur), m[1]));
        }
      }
      const relFiles = [...visited].map(p => path.relative(REPO_ROOT, p).replace(/\\/g, '/'));
      for (const rel of relFiles) {
        assert.equal(
          forbiddenG25Modules.has(rel) || rel.startsWith('dist/shard'),
          false,
          `${sp} must never transitively import G25 or clinical module "${rel}"`,
        );
      }

      // License metadata check: strict non-undefined registration + zero BSD-3-Clause / ISC contamination
      const meta = licenseMeta.getDatasetLicenseMetaBySubpath(sp);
      assert.ok(meta, `G25-free subpath ${sp} must be explicitly registered in src/licenseMeta.ts`);
      assert.notEqual(meta.spdx, 'BSD-3-Clause', `${sp} must not carry BSD-3-Clause`);
      assert.notEqual(meta.spdx, 'ISC', `${sp} must not carry ISC`);
      assert.equal(meta.commercialSafe, true);
    }

    // H13-B-04: ./rsid-explorer/non-clinical re-exports searchRsidExplorerCalls & shard has 0 clinical bytes
    assert.equal(typeof ncMod.searchRsidExplorerCalls, 'function');
    const ncCat = ncMod.loadNonClinicalRsidCatalog();
    assert.equal(ncCat.markers.length, 89);
    assert.equal(ncCat.excludedCount, 105);
    assert.equal(ncCat.excludedRsids.length, 0);
    const ncShardCode = readFileSync(path.join(DIST_DIR, 'rsidExplorerNonClinicalShard.js'), 'utf8');
    assert.equal(ncShardCode.includes('rs429358'), false);
    assert.equal(ncShardCode.includes('rs3892097'), false);
    assert.equal(ncShardCode.includes('G25_CITATIONS'), false);

    // 0 B eager root FLJS
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('multiComponentAffinity'), false);
    assert.equal(indexJs.includes('rsidExplorerNonClinical'), false);
    assert.equal('decomposeAncestryComponents' in g25, false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1200);
  });
});

describe('v2.8.2 m84-2 (./multi-component-affinity): Golden Single, 2-Way Intercontinental, 4-Way Admixed, Windowed & GeoGrid Tests', () => {
  const allRefs = toAffinityRefs(g25.MODERN_POPULATIONS);
  const byId = new Map(allRefs.map(r => [r.id, r]));

  it('recovers exact single-ancestry profiles (Irish, Japanese, Yoruba) without false midpoint flags', () => {
    for (const id of ['mod_irish', 'mod_japanese', 'mod_yoruba']) {
      const target = byId.get(id);
      assert.ok(target, `Missing ${id}`);
      const dec = mca.decomposeAncestryComponents(target.coords, allRefs);
      assertDeepFrozenNoNegZero(dec, `single.${id}.dec`);
      assert.equal(dec.components.length, 1);
      assert.equal(dec.components[0].id, id);
      assert.ok(Math.abs(dec.components[0].weight - 1) < 1e-6);
      assert.equal(dec.midpointArtifactDetected, false);
      assert.equal(dec.isIntercontinentalAdmixed, false);

      const surf = mca.evaluateMultiComponentAffinitySurface(dec.components, allRefs);
      assertDeepFrozenNoNegZero(surf, `single.${id}.surf`);
      assert.equal(surf.componentPeaks.length, 1);
      assert.equal(surf.componentPeaks[0].peakReferenceId, id);
      assert.ok(Math.abs(surf.componentPeaks[0].peakAffinity - 1) < 1e-9);
      assert.equal(surf.midpointArtifactMitigated, false);
    }
  });

  it('recovers all 3 golden 2-way intercontinental admixed profiles (Irish+Japanese, German+Yoruba, Polish+Indigenous Mexican) and eliminates midpoint artifacts', () => {
    const cases = [
      { name: 'Irish+Japanese', a: 'mod_irish', b: 'mod_japanese' },
      { name: 'German+Yoruba', a: 'mod_german', b: 'mod_yoruba' },
      { name: 'Polish+IndigenousMexican', a: 'mod_polish', b: 'mod_zapotec' },
    ];
    for (const c of cases) {
      const ra = byId.get(c.a);
      const rb = byId.get(c.b);
      assert.ok(ra && rb, `Missing refs for ${c.name}`);
      const mixed = blendCoords([[ra.coords, 0.5], [rb.coords, 0.5]]);

      const dec = mca.decomposeAncestryComponents(mixed, allRefs, { maxComponents: 4, minComponentShare: 0.05 });
      assertDeepFrozenNoNegZero(dec, `twoWay.${c.name}.dec`);
      assert.equal(dec.isIntercontinentalAdmixed, true, `${c.name} must be flagged intercontinental`);
      assert.equal(dec.midpointArtifactDetected, true, `${c.name} must detect single-centroid midpoint artifact`);
      assert.ok(dec.residualDistance < 1e-4, `${c.name} residual ${dec.residualDistance} too high`);
      assert.ok(dec.distanceReductionRatio > 0.95, `${c.name} distance reduction ${dec.distanceReductionRatio} too low`);

      const compById = new Map(dec.components.map(x => [x.id, x]));
      assert.ok(compById.has(c.a), `${c.name} missing component ${c.a}`);
      assert.ok(compById.has(c.b), `${c.name} missing component ${c.b}`);
      assert.ok(Math.abs(compById.get(c.a).weight - 0.5) < 0.03, `${c.name} weight A off`);
      assert.ok(Math.abs(compById.get(c.b).weight - 0.5) < 0.03, `${c.name} weight B off`);

      // Evaluate all 3 blend modes
      for (const blendMode of ['weighted_max', 'weighted_sum', 'probabilistic_union']) {
        const surf = mca.evaluateMultiComponentAffinitySurface(dec.components, allRefs, { blendMode });
        assertDeepFrozenNoNegZero(surf, `twoWay.${c.name}.${blendMode}`);
        assert.equal(surf.midpointArtifactMitigated, true);
        const peakIds = new Set(surf.componentPeaks.map(pk => pk.peakReferenceId));
        assert.equal(peakIds.has(c.a), true);
        assert.equal(peakIds.has(c.b), true);
        for (const pk of surf.componentPeaks) {
          assert.ok(pk.peakAffinity >= 0.99, `${c.name} peak ${pk.peakReferenceId} affinity ${pk.peakAffinity}`);
        }
      }
    }
  });

  it('recovers a 4-way intercontinental admixed profile (25% Irish + 25% Japanese + 25% Yoruba + 25% Indigenous Mexican) and projects onto geographic grid', () => {
    const quadIds = ['mod_irish', 'mod_japanese', 'mod_yoruba', 'mod_zapotec'];
    const quadRefs = quadIds.map(id => byId.get(id));
    const quadTarget = blendCoords(quadRefs.map(r => [r.coords, 0.25]));

    const dec = mca.decomposeAncestryComponents(quadTarget, allRefs, { maxComponents: 4, minComponentShare: 0.05 });
    assertDeepFrozenNoNegZero(dec, 'quad.dec');
    assert.equal(dec.components.length, 4);
    assert.equal(dec.distinctWorldScopeCount, 4);
    assert.equal(dec.isIntercontinentalAdmixed, true);
    assert.ok(dec.effectiveComponentCount >= 3.8);
    assert.ok(dec.residualDistance < 1e-3);

    const compMap = new Map(dec.components.map(c => [c.id, c.weight]));
    for (const id of quadIds) {
      assert.ok(compMap.has(id), `4-way missing ${id}`);
      assert.ok(Math.abs(compMap.get(id) - 0.25) < 0.03, `4-way ${id} weight=${compMap.get(id)}`);
    }

    const surf = mca.evaluateMultiComponentAffinitySurface(dec.components, allRefs);
    assertDeepFrozenNoNegZero(surf, 'quad.surf');
    assert.equal(surf.componentPeaks.length, 4);
    for (const pk of surf.componentPeaks) {
      assert.ok(quadIds.includes(pk.peakReferenceId));
      assert.ok(pk.peakAffinity >= 0.99);
    }

    const grid = mca.evaluateMultiComponentGeoGrid(surf, { minLat: -60, maxLat: 75, minLon: -180, maxLon: 180 }, { rows: 18, cols: 36 });
    assertDeepFrozenNoNegZero(grid, 'quad.grid');
    assert.equal(grid.values.length, 18 * 36);
    assert.ok(grid.maxValue > 0.5);
    assert.ok(grid.activeCellCount >= 20);
    const seenDomComps = new Set(grid.dominantComponentIndex.filter(x => x >= 0));
    assert.equal(seenDomComps.size, 4, 'All 4 continental homelands must appear on the multi-component geo grid');
  });

  it('performs local windowed / panel ancestry decomposition and rejects malformed inputs fail-closed with RangeError', () => {
    const quadIds = ['mod_irish', 'mod_japanese', 'mod_yoruba', 'mod_maya'];
    const windows = quadIds.map((id, i) => ({
      windowId: `chr${i + 1}_seg`,
      chrom: String(i + 1),
      startBp: 1_000_000,
      endBp: 21_000_000,
      snpCount: 2500,
      coords: byId.get(id).coords,
    }));
    const winRes = mca.evaluateWindowedMultiComponentAffinity(windows, allRefs);
    assertDeepFrozenNoNegZero(winRes, 'windowed.quad');
    assert.equal(winRes.totalWindows, 4);
    assert.equal(winRes.totalSpanBp, 80_000_000);
    assert.equal(winRes.decomposition.components.length, 4);
    assert.equal(winRes.decomposition.distinctWorldScopeCount, 4);
    for (const c of winRes.decomposition.components) {
      assert.ok(Math.abs(c.weight - 0.25) < 1e-9);
      assert.equal(c.windowCount, 1);
    }

    // Citations & guard checks (0 embargoed DOIs)
    assert.equal(Object.getPrototypeOf(mca.MULTI_COMPONENT_AFFINITY_CITATIONS), null);
    assert.equal(mca.MULTI_COMPONENT_AFFINITY_GUARD.clinicalClaimsPermitted, false);
    for (const c of Object.values(mca.MULTI_COMPONENT_AFFINITY_CITATIONS)) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(c.doi.toLowerCase()), false);
    }

    // Fail-closed RangeError guards
    assert.throws(() => mca.decomposeAncestryComponents([], allRefs), RangeError);
    assert.throws(() => mca.decomposeAncestryComponents([Number.NaN, 0], allRefs), RangeError);
    assert.throws(() => mca.decomposeAncestryComponents([0.1, 0.2], []), RangeError);
    assert.throws(() => mca.decomposeAncestryComponents(byId.get('mod_irish').coords, allRefs, { maxComponents: 0 }), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([], allRefs), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface(winRes.decomposition.components, allRefs, { sigma: 0 }), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface(winRes.decomposition.components, allRefs, { blendMode: 'bogus' }), RangeError);
    assert.throws(() => mca.evaluateMultiComponentGeoGrid(null), RangeError);
    assert.throws(() => mca.evaluateWindowedMultiComponentAffinity([], allRefs), RangeError);
    const oneWindow = coords => [{ chrom: '1', startBp: 0, endBp: 100, coords }];
    const irishCoords = byId.get('mod_irish').coords;
    assert.throws(() => mca.evaluateWindowedMultiComponentAffinity(oneWindow(irishCoords.map(() => 0)), allRefs), /no ancestry signal/);
    assert.throws(() => mca.evaluateWindowedMultiComponentAffinity(oneWindow(irishCoords.map(v => v * 10)), allRefs), /do not fit/);
    assert.throws(() => mca.evaluateWindowedMultiComponentAffinity([{ chrom: '1', startBp: 100, endBp: 50, coords: byId.get('mod_irish').coords }], allRefs), RangeError);
  });
});

describe('H23-B-04 & H23-B-09: extended-corpus recovery, input guards, and affinity grid', () => {
  const coreRefs = toAffinityRefs(g25.MODERN_POPULATIONS);
  // Core panel plus the 1,395 best-sampled eligible extended references
  const extendedRefs = [
    ...coreRefs,
    ...toAffinityRefs(
      worldScopes
        .filterIndigenousModernPopulations(extendedCorpus.EXTENDED_MODERN_POPULATIONS)
        .filter(p => !worldScopes.isMinorityDiasporaEnclave(p))
        .sort((a, b) => (b.n ?? 1) - (a.n ?? 1) || (a.id < b.id ? -1 : 1))
        .slice(0, 1395),
    ),
  ];
  const byId = new Map(coreRefs.map(r => [r.id, r]));
  const component = (id, weight) => ({ ...byId.get(id), weight, distanceToTarget: 0.1 });

  it('recovers every source continent of 2-way, 3-way, and 4-way mixes on the extended corpus', () => {
    const sourceSets = [
      ['mod_irish', 'mod_yoruba', 'mod_japanese', 'mod_zapotec'],
      ['mod_polish', 'mod_luhya', 'mod_korean', 'mod_karitiana'],
    ];
    for (const shares of [[0.6, 0.4], [0.7, 0.2, 0.1], [0.4, 0.35, 0.25], [0.25, 0.25, 0.25, 0.25]]) {
      for (const ids of sourceSets) {
        for (let shift = 0; shift < ids.length; shift++) {
          const sources = shares.map((share, i) => [byId.get(ids[(i + shift) % ids.length]), share]);
          const name = sources.map(([r, share]) => `${r.id}:${share}`).join(' + ');
          const dec = mca.decomposeAncestryComponents(blendCoords(sources.map(([r, w]) => [r.coords, w])), extendedRefs);
          for (const [r, share] of sources) {
            const got = dec.components.filter(c => c.worldScope === r.worldScope).reduce((a, c) => a + c.weight, 0);
            assert.ok(Math.abs(got - share) < 0.02, `${name}: ${r.worldScope} share ${got}, expected ${share}`);
          }
        }
      }
    }
  });

  it('flags a midpoint only when the nearest single reference is unrelated to every component', () => {
    const decompose = mix => mca.decomposeAncestryComponents(blendCoords(mix), extendedRefs);
    const irish = byId.get('mod_irish').coords;

    // The nearest reference is a close relative of the 90% component, so nothing misleading happened
    const mostlyIrish = decompose([[irish, 0.9], [byId.get('mod_yoruba').coords, 0.1]]);
    assert.deepEqual(mostlyIrish.components.map(c => c.id), ['mod_irish', 'mod_yoruba']);
    assert.notEqual(mostlyIrish.singleCentroidTopId, 'mod_irish');
    assert.equal(mostlyIrish.midpointArtifactDetected, false);
    const mostlyIrishSurface = mca.evaluateMultiComponentAffinitySurface(mostlyIrish.components, extendedRefs);
    assert.equal(mostlyIrishSurface.midpointArtifactMitigated, false);

    // An even Irish and Japanese mix lands beside a steppe population that is neither
    const even = decompose([[irish, 0.5], [byId.get('mod_japanese').coords, 0.5]]);
    assert.deepEqual(new Set(even.components.map(c => c.id)), new Set(['mod_irish', 'mod_japanese']));
    assert.equal(even.midpointArtifactDetected, true);
  });

  it('refuses all-zero and badly scaled targets, and warns when a target looks unscaled', () => {
    const irish = byId.get('mod_irish').coords;
    const scaled = factor => irish.map(v => v * factor);
    for (const refs of [coreRefs, extendedRefs]) {
      assert.throws(() => mca.decomposeAncestryComponents(irish.map(() => 0), refs), /no ancestry signal/);
      assert.throws(() => mca.decomposeAncestryComponents(scaled(2), refs), /do not fit this reference panel: error 0\.2/);
      assert.throws(() => mca.decomposeAncestryComponents(scaled(10), refs), RangeError);
    }
    const accepted = mca.decomposeAncestryComponents(scaled(2), coreRefs, { maxRelativeFitError: 2 });
    assert.ok(accepted.relativeFitError > 0.35);
    assert.throws(() => mca.decomposeAncestryComponents(irish, coreRefs, { maxRelativeFitError: 0 }), RangeError);

    assert.equal(mca.decomposeAncestryComponents(scaled(0.2), coreRefs).looksUnscaled, true);
    assert.equal(mca.decomposeAncestryComponents(irish, coreRefs).looksUnscaled, false);
  });

  it('keeps ocean cells empty with a land mask and leaves land cells unchanged', () => {
    const bounds = worldGeo.MAP_REGION_BOUNDS.europe;
    const size = { rows: 44, cols: 64 };
    const surface = mca.evaluateMultiComponentAffinitySurface([component('mod_irish', 1)], extendedRefs);
    const landMask = worldGeo.getCachedLandMaskForEpoch('europe', size.cols, size.rows, bounds);
    const open = mca.evaluateMultiComponentGeoGrid(surface, bounds, size);
    const masked = mca.evaluateMultiComponentGeoGrid(surface, bounds, { ...size, landMask });
    const ocean = [...landMask.keys()].filter(i => !landMask[i]);

    assert.ok(ocean.some(i => open.values[i] > 0), 'fixture must shade ocean without a mask');
    assert.ok(ocean.every(i => masked.values[i] === 0 && masked.dominantComponentIndex[i] === -1));
    assert.ok(masked.values.every((v, i) => !landMask[i] || v === open.values[i]));
    assert.deepEqual([open.maskedCellCount, masked.maskedCellCount], [0, ocean.length]);

    const polygons = worldGeo.indexPolygons(worldGeo.polygonsForRegion('europe'));
    const isLand = (lon, lat) => worldGeo.isPointOnLand(lon, lat, polygons);
    const predicate = mca.evaluateMultiComponentGeoGrid(surface, bounds, { ...size, landMask: isLand });
    assert.deepEqual(predicate.values, masked.values);

    for (const bad of [landMask.slice(1), [...landMask], 'land', null]) {
      assert.throws(() => mca.evaluateMultiComponentGeoGrid(surface, bounds, { ...size, landMask: bad }), RangeError);
    }
  });

  it('draws a 5% ancestry as visible but minor at the default weight exponent', () => {
    const surface = mca.evaluateMultiComponentAffinitySurface(
      [component('mod_irish', 0.95), component('mod_yoruba', 0.05)],
      extendedRefs,
    );
    const peak = surface.referenceScores.find(r => r.id === 'mod_yoruba').weightedMaxAffinity;
    assert.ok(peak > 0.05 && peak < 0.15, `5% ancestry peaks at ${peak} of the maximum`);
  });

  it('matches a direct evaluation of every reference and cell bit for bit', () => {
    const components = [component('mod_irish', 0.5), component('mod_japanese', 0.3), component('mod_yoruba', 0.2)];
    // Two references with equal scores at one location, so the tie must go to the first of them
    const twins = ['twin_a', 'twin_b'].map((id, i) => ({ ...byId.get(i ? 'mod_yoruba' : 'mod_irish'), id, lat: 5, lon: 0 }));
    const refs = [...extendedRefs.slice(0, 600), ...twins];
    const bounds = { minLat: -60, maxLat: 75, minLon: -180, maxLon: 180 };
    const [rows, cols, radius] = [30, 60, 8];

    for (const weightExponent of [0, 0.75]) {
      const surface = mca.evaluateMultiComponentAffinitySurface(components, refs, { weightExponent });
      const raw = r => Math.max(...components.map(c => {
        const d2 = c.coords.reduce((a, v, k) => a + (v - r.coords[k]) ** 2, 0);
        return Math.pow(c.weight, weightExponent) * Math.exp(-d2 / (2 * surface.sigma ** 2));
      }));
      const top = Math.max(...refs.map(raw));
      const refById = new Map(refs.map(r => [r.id, r]));
      for (const s of surface.referenceScores) {
        assert.ok(Math.abs(s.weightedMaxAffinity - raw(refById.get(s.id)) / top) < 1e-12, s.id);
      }

      for (const blendMode of ['weighted_max', 'weighted_sum', 'probabilistic_union']) {
        const grid = mca.evaluateMultiComponentGeoGrid(surface, bounds, { rows, cols, spatialRadiusDeg: radius, blendMode });
        const field = { weighted_max: 'weightedMaxAffinity', weighted_sum: 'weightedSumAffinity', probabilistic_union: 'probabilisticUnionAffinity' }[blendMode];
        const order = components.map(c => c.id);
        for (let cell = 0; cell < rows * cols; cell++) {
          const lat = bounds.maxLat - (Math.floor(cell / cols) / (rows - 1)) * (bounds.maxLat - bounds.minLat);
          const lon = bounds.minLon + ((cell % cols) / (cols - 1)) * (bounds.maxLon - bounds.minLon);
          const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
          let best = 0;
          let owner = -1;
          for (const s of surface.referenceScores) {
            const gap = Math.abs(lon - s.lon);
            const dLat = lat - s.lat;
            const dLon = (gap > 180 ? 360 - gap : gap) * cosLat;
            const d2 = dLat * dLat + dLon * dLon;
            if (s[field] < 0.02 || d2 > (radius * 3.5) * (radius * 3.5)) continue;
            const v = s[field] * Math.exp(-d2 * (1 / (2 * radius * radius)));
            if (v > best) {
              best = v;
              owner = order.indexOf(s.dominantComponentId);
            }
          }
          assert.equal(grid.values[cell], best, `${blendMode} value at cell ${cell}`);
          assert.equal(grid.dominantComponentIndex[cell], best >= 0.05 ? owner : -1, `${blendMode} owner at cell ${cell}`);
        }
      }
    }
  });
});

describe('v2.8.2 H13-A-01..04 & m28-35 Hardening Regressions', () => {
  it('H13-A-01..04: fixes meanFitnessAtEnd 0-lag, stationary reversedDirection, SV blind-spot guards, argTreeExplorer -0 seed, isHttpsUrl/baseModern, and CLI epoch parity', async () => {
    // 1. meanFitnessAtEnd evaluated strictly at endP (0-lag, NOT p_{endGen-1})
    const sel = selMod.simulateTimeVariantSelection({
      p0: 0.1,
      h: 0.5,
      epochs: [{ label: 'step', generations: 10, s: 0.2 }],
    });
    const ep = sel.epochSummaries[0];
    const expectedEndWBar = 1 + ep.s * ep.endP * (ep.endP + 2 * 0.5 * (1 - ep.endP));
    assert.ok(Math.abs(ep.meanFitnessAtEnd - expectedEndWBar) < 1e-12, 'meanFitnessAtEnd must reflect endP with 0-gen lag');

    // 2. Stationary trajectories (p0 = 0 or p0 = 1) must report reversedDirection === false even when s flips sign
    const stat0 = selMod.simulateTimeVariantSelection({
      p0: 0,
      h: 0.5,
      epochs: [
        { label: 'pos', generations: 20, s: 0.05 },
        { label: 'neg', generations: 20, s: -0.05 },
      ],
    });
    assert.equal(stat0.reversedDirection, false);
    const stat1 = selMod.simulateTimeVariantSelection({
      p0: 1,
      h: 0.5,
      epochs: [
        { label: 'pos', generations: 20, s: 0.05 },
        { label: 'neg', generations: 20, s: -0.05 },
      ],
    });
    assert.equal(stat1.reversedDirection, false);

    // 3. summarizeSvClassBlindSpots rejects unknown svClass, embargoed DOI, and javascript: URLs
    assert.throws(
      () => selMod.summarizeSvClassBlindSpots([{ svClass: 'unknown_class', label: 'X', illustrativeShortReadRecallRate: 0.5, illustrativeSnpArrayTagRate: 0.1, primaryDoi: '10.1038/s41586-025-09290-7' }]),
      RangeError,
    );
    assert.throws(
      () => selMod.summarizeSvClassBlindSpots([{ svClass: 'deletion_50bp_plus', label: 'javascript:alert(1)', illustrativeShortReadRecallRate: 0.5, illustrativeSnpArrayTagRate: 0.1, primaryDoi: '10.1038/s41586-025-09290-7' }]),
      RangeError,
    );
    assert.throws(
      () => selMod.summarizeSvClassBlindSpots([{ svClass: 'deletion_50bp_plus', label: 'Valid', illustrativeShortReadRecallRate: 0.5, illustrativeSnpArrayTagRate: 0.1, primaryDoi: 'javascript:alert(1)' }]),
      RangeError,
    );
    assert.throws(
      () => selMod.summarizeSvClassBlindSpots([{ svClass: 'deletion_50bp_plus', label: 'Valid', illustrativeShortReadRecallRate: 0.5, illustrativeSnpArrayTagRate: 0.1, primaryDoi: '10.1038/s41586-026-10358-1' }]),
      RangeError,
    );

    // 4. argTreeExplorer normalizes -0 seed to +0
    const negZeroSeed = argMod.simulateArgTreeSequence({ n: 3, lengthBp: 1000, rho: -0, seed: -0 });
    assert.equal(Object.is(negZeroSeed.seed, -0), false);
    assert.equal(negZeroSeed.seed, 0);

    // 5. alternativeModernEras rejects malformed baseModern elements with RangeError
    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_2026', [null]), RangeError);

    // 6. CLI selection-sv-lab rejects unknown keys in --epochs-json (parity with MCP)
    const badCliEpoch = await runCli([
      'selection-sv-lab', '--mode', 'selection', '--p0', '0.1',
      '--epochs-json', '[{"label":"ok","generations":10,"s":0.01,"extra":99}]', '--json',
    ]);
    assert.equal(badCliEpoch.exitCode, 1);

    // 7. m28-35 admixture parser size cap (256 KiB / 4,096 lines) & neutral disclaimer
    const oversized = 'A123,' + '1,'.repeat(140_000);
    const bigRes = gedMod.parseLegacyAdmixtureOutput(oversized);
    assert.equal(bigRes.ok, false);
    assert.equal(bigRes.reason, 'input_too_large');
    assert.equal(gedMod.ADMIXTURE_CONVERTER_DISCLAIMER.toLowerCase().includes('gedmatch'), false);

    // 8. m28-35 within-tier Glottocode uniqueness across all 4 tiers in Language Atlas
    const ds = langAtlas.loadLanguageAtlas();
    for (const tier of [1, 2, 3, 4]) {
      const seen = new Set();
      for (const n of ds.allNodes) {
        if (n.tier !== tier) continue;
        assert.equal(seen.has(n.glottocode), false, `Duplicate Glottocode ${n.glottocode} in tier ${tier} (${n.id})`);
        seen.add(n.glottocode);
      }
    }
    assert.equal(ds.summary.totalNodes, 496);
  });

  it('CRS-R1 #1-#7 hardening: crafted RSNC payloads, embargoed DOI URL variants, multi-line brand policy, MCA validation/geoGrid blendMode/mixed units, licenseMeta 34, baseModern fields, and non-catalog search', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const os = await import('node:os');
    const { auditCompetitorBrandPolicy } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-repo-policy.mjs')).href);

    function encodeRsnc(metaObj, ciLines, mkLines) {
      const mBuf = Buffer.from(JSON.stringify(metaObj), 'utf8');
      const cBuf = Buffer.from(ciLines.join('\n'), 'utf8');
      const mkBuf = Buffer.from(mkLines.join('\n'), 'utf8');
      const raw = Buffer.alloc(12 + mBuf.length + cBuf.length + mkBuf.length);
      raw.write('RSNC', 0, 4, 'ascii');
      raw.writeUInt32LE(mBuf.length, 4);
      raw.writeUInt32LE(cBuf.length, 8);
      mBuf.copy(raw, 12);
      cBuf.copy(raw, 12 + mBuf.length);
      mkBuf.copy(raw, 12 + mBuf.length + cBuf.length);
      return deflateRawSync(raw, { level: 9 }).toString('base64');
    }

    const baseMeta = {
      v: '2.8.2',
      gb: 'GRCh37/hg19',
      ex: 103,
      dom: [['pigmentation_morphology', 'Pigmentation', 'Pigment']],
      cp: [['generic_v1', 0, 'Generic', 'Array', 600000, '2020']],
      hp: [['tas2r38_bitter', 'TAS2R38', ['rs713598'], 'Non-clinical taste']],
      sg: ['Eye Color'],
    };
    const validCi = ['c1\tAuthor\t2020\tTitle\tJournal\t10.1038/s41586-025-09290-7'];
    const validMk = ['rs12913832\tHERC2\t15\t28365618\tA\tG\tG\t0\t2\t0\t0\t0\t1\tEye color\tEnhancer\tGG\x1fBlue\x1fBlue eyes\x1f0\t5000,8000,100,100,500,1500\t0\t'];

    // #1: Real RSNC deflate-framed payloads hit exact schema/embargo/clinical guards (never early inflate failure)
    const okDecoded = ncShard.decodeNonClinicalRsidShard(encodeRsnc(baseMeta, validCi, validMk));
    assert.equal(okDecoded.markers.length, 1);
    assert.throws(
      () => ncShard.decodeNonClinicalRsidShard(encodeRsnc(baseMeta, ['c1\tA\t2020\tT\tJ\t10.1038/s41586-026-10358-1/full'], validMk)),
      /Embargoed DOI/,
    );
    assert.throws(
      () => ncShard.decodeNonClinicalRsidShard(encodeRsnc({ ...baseMeta, dom: [['pigmentation_morphology', 123, null]] }, validCi, validMk)),
      /Bad RSNC domain/,
    );
    assert.throws(
      () => ncShard.decodeNonClinicalRsidShard(encodeRsnc({ ...baseMeta, hp: [['apoe_e2_e3_e4', 'APOE', ['rs429358'], 'clinical']] }, validCi, validMk)),
      /Bad RSNC haplotype/,
    );
    assert.throws(
      () => ncShard.decodeNonClinicalRsidShard(encodeRsnc({ ...baseMeta, cp: [['generic_v1', 'bad_bit', 'Generic', 'Array', 600000, '2020']] }, validCi, validMk)),
      /Bad RSNC chip/,
    );
    assert.throws(
      () => ncShard.decodeNonClinicalRsidShard(encodeRsnc(baseMeta, validCi, ['rs1\tG\t1\t100\tA\tG\tG\t0\t0\t0\t0\t0\t1\tT\tM\tGG\x1fL\x1fS\x1f0\t5000,5000,5000,5000,5000,5000\t0\t'])),
      /Bad RSNC marker/,
    );

    // #2: summarizeSvClassBlindSpots blocks bare 10.xxxx embargoed DOI bypasses (suffix, slash, query, semicolon, /./)
    for (const badDoi of [
      '10.1038/s41586-026-10358-1/',
      '10.1038/s41586-026-10358-1/full',
      '10.1038/s41586-026-10358-1;x',
      '10.1038/./s41586-026-10358-1',
    ]) {
      assert.throws(
        () => selMod.summarizeSvClassBlindSpots([{
          svClass: 'deletion_50bp_plus',
          label: 'Valid',
          illustrativeShortReadRecallRate: 0.5,
          illustrativeSnpArrayTagRate: 0.1,
          primaryDoi: badDoi,
        }]),
        /embargoed|RangeError/i,
        `Expected bare embargoed DOI variant ${badDoi} to throw RangeError`,
      );
    }
    // Specifically verify canonical suffix hits the embargo branch (not VALID_DOI_RE)
    assert.throws(
      () => selMod.summarizeSvClassBlindSpots([{
        svClass: 'deletion_50bp_plus',
        label: 'Valid',
        illustrativeShortReadRecallRate: 0.5,
        illustrativeSnpArrayTagRate: 0.1,
        primaryDoi: '10.1038/s41586-026-10358-1/full',
      }]),
      /embargoed/i,
    );

    // #3: auditCompetitorBrandPolicy catches multi-line MCP descriptions and rejects // bypasses inside string literals
    const { mkdirSync } = await import('node:fs');
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ohge-brand-'));
    try {
      mkdirSync(path.join(tmpDir, 'bin'), { recursive: true });
      const badMcp = [
        'const TOOLS = [{',
        "  name: 'ohge_demo',",
        "  description: 'Line 1 intro ' +",
        "    'compare with ' +",
        "    '23andMe // fake comment inside literal',",
        '}];',
      ].join('\n');
      writeFileSync(path.join(tmpDir, 'bin', 'mcp-sample.mjs'), badMcp, 'utf8');
      const f = auditCompetitorBrandPolicy(tmpDir, ['bin/mcp-sample.mjs']);
      assert.ok(f.length >= 1, 'Multi-line brand leak inside MCP description must be flagged');
      assert.equal(f[0].rule, 'competitor-brand-prose');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // #4: multiComponentAffinity full validation, overflow cap, GeoGrid blendMode, and mixed window units
    const irish = toAffinityRefs([g25.MODERN_POPULATIONS.find(p => p.id === 'mod_irish')])[0];
    const refs2 = toAffinityRefs(g25.MODERN_POPULATIONS.slice(0, 6));
    assert.throws(() => mca.decomposeAncestryComponents(irish.coords.map(() => 1e200), refs2), RangeError);
    assert.throws(() => mca.decomposeAncestryComponents(irish.coords, refs2, null), RangeError);
    const dec = mca.decomposeAncestryComponents(irish.coords, refs2);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface(dec.components, refs2, null), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([{ ...dec.components[0], weight: 0 }], refs2), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([{ ...dec.components[0], coords: [NaN] }], refs2), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([{ ...dec.components[0], id: '   ' }], refs2), RangeError);

    // GeoGrid blendMode actually changes output when two close components overlap & rejects invalid blendMode
    const closePair = [
      { id: 'c1', label: 'A', macroGroup: 'European', worldScope: 'europe', lat: refs2[0].lat, lon: refs2[0].lon, weight: 0.5, distanceToTarget: 0.01, coords: refs2[0].coords },
      { id: 'c2', label: 'B', macroGroup: 'European', worldScope: 'europe', lat: refs2[1].lat, lon: refs2[1].lon, weight: 0.5, distanceToTarget: 0.01, coords: refs2[1].coords },
    ];
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([{ ...closePair[0], lat: 95 }], refs2), RangeError);
    assert.throws(() => mca.evaluateMultiComponentAffinitySurface([{ ...closePair[0], distanceToTarget: -0.1 }], refs2), RangeError);
    const surf2 = mca.evaluateMultiComponentAffinitySurface(closePair, refs2);
    assert.throws(() => mca.evaluateMultiComponentGeoGrid(surf2, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, { blendMode: 'bogus' }), RangeError);
    assert.throws(() => mca.evaluateMultiComponentGeoGrid(surf2, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, null), RangeError);
    const gMax = mca.evaluateMultiComponentGeoGrid(surf2, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, { rows: 6, cols: 8, blendMode: 'weighted_max' });
    const gSum = mca.evaluateMultiComponentGeoGrid(surf2, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, { rows: 6, cols: 8, blendMode: 'weighted_sum' });
    const gOr = mca.evaluateMultiComponentGeoGrid(surf2, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, { rows: 6, cols: 8, blendMode: 'probabilistic_union' });
    assert.ok(gMax.values.some((v, i) => Math.abs(v - gSum.values[i]) > 1e-6), 'GeoGrid blendMode weighted_max vs weighted_sum must differ on overlapping components');
    assert.ok(gMax.values.some((v, i) => Math.abs(v - gOr.values[i]) > 1e-6), 'GeoGrid blendMode weighted_max vs probabilistic_union must differ on overlapping components');
    // Overriding blendMode='weighted_max' on a surface built with 'weighted_sum' must match a 'weighted_max' surface bit-for-bit
    const surfSum = mca.evaluateMultiComponentAffinitySurface(closePair, refs2, { blendMode: 'weighted_sum' });
    const gMaxFromSum = mca.evaluateMultiComponentGeoGrid(surfSum, { minLat: 35, maxLat: 65, minLon: -15, maxLon: 35 }, { rows: 6, cols: 8, blendMode: 'weighted_max' });
    assert.deepEqual(gMaxFromSum.values, gMax.values);

    // Mixed snpCount / bp-span units must fail closed with RangeError
    assert.throws(
      () => mca.evaluateWindowedMultiComponentAffinity([
        { chrom: '1', startBp: 1000, endBp: 2000, snpCount: 500, coords: refs2[0].coords },
        { chrom: '2', startBp: 1000, endBp: 2000, coords: refs2[1].coords },
      ], refs2),
      RangeError,
    );
    assert.throws(
      () => mca.evaluateWindowedMultiComponentAffinity([
        { chrom: '1', startBp: 1000, endBp: 2000, coords: refs2[0].coords },
      ], refs2, null),
      RangeError,
    );

    // #5: licenseMeta explicit registration for both new subpaths
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./rsid-explorer/non-clinical-shard')?.datasetId, 'rsidExplorer');
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./multi-component-affinity')?.datasetId, 'multiComponentAffinity');
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./multiComponentAffinity')?.spdx, 'Apache-2.0');

    // #6: alternativeModernEras rejects baseModern elements with empty id or non-finite 25D coords
    const zeros25 = new Array(25).fill(0);
    const nan25 = [Number.NaN, ...new Array(24).fill(0)];
    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_2026', [{ id: '', coords: zeros25 }]), RangeError);
    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_2026', [{ id: 'ok', coords: nan25 }]), RangeError);

    // #7: searchRsidExplorerCalls handles non-catalog non-clinical synthetic calls cleanly and drops clinicalConsentGate calls
    const syntheticNonClinicalCall = {
      marker: { rsid: 'rs99999999', gene: 'MYGENE', title: 'Synthetic Trait', domain: 'sensory_taste', subgroup: 'test', chrom: '1', posHg19: 1000, evidenceTier: 'replicated_gwas', mechanism: 'test', chipMask: 1, isPalindromic: false, clinicalConsentGate: false },
      genotype: 'AG',
      annotation: null,
      isMatched: true,
      isNotable: false,
      isRareInUserAncestry: false,
      isGatedHidden: false,
    };
    const syntheticClinicalCall = {
      ...syntheticNonClinicalCall,
      marker: { ...syntheticNonClinicalCall.marker, rsid: 'rs429358', gene: 'APOE', clinicalConsentGate: true },
    };
    assert.equal(ncMod.searchRsidExplorerCalls([syntheticNonClinicalCall], { query: 'MYGENE' }).length, 1);
    assert.equal(ncMod.searchRsidExplorerCalls([syntheticClinicalCall], { query: 'APOE' }).length, 0);
  });
});
