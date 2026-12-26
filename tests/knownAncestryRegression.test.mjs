/**
 * `m99-1`: known-good regression suite for `Estimate G25 from known ancestry` and the Ordinary
 * Kriging distance surface. Inputs are public reference centroids only. No personal coordinates,
 * family labels, or commercial product names belong in this file.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EUROGENES_K13_COMPONENTS,
  MODERN_POPULATIONS,
  computeKrigingHeatmap,
  convertLegacyAdmixtureToSimulatedG25,
  estimateG25FromAncestryItems,
  euclideanDistance,
  parseLegacyAdmixtureOutput,
  prepareCentroidSimplex,
  solveCentroidSimplex,
} from '../dist/index.js';

const BW = 'mod_de_bw';
const ASHKENAZI_POLAND = 'mod_ashkenazi_poland';
const RHINELAND = { lon: [5, 11], lat: [47, 51.5] };
const BALKAN = { lon: [20, 29], lat: [41.5, 47.5] };
const byId = id => MODERN_POPULATIONS.find(p => p.id === id);

function estimate(parts) {
  const items = parts.map(([populationId, weight]) => ({
    query: byId(populationId).display,
    weight,
    populationId,
  }));
  const result = estimateG25FromAncestryItems(items, MODERN_POPULATIONS);
  assert.equal(result.ok, true);
  assert.equal(result.unresolved.length, 0);
  return result.coords;
}

function surface(coords) {
  const grid = computeKrigingHeatmap(coords, 'europe', 0.1, MODERN_POPULATIONS);
  const { cols, rows, bounds, values, landMask } = grid;
  const lonAt = i => bounds.minLon + ((i % cols) / (cols - 1)) * (bounds.maxLon - bounds.minLon);
  const latAt = i => bounds.maxLat - (Math.floor(i / cols) / (rows - 1)) * (bounds.maxLat - bounds.minLat);
  const isLand = i => Boolean(landMask[i]);
  const lowestIn = box => {
    let best = -1;
    for (let i = 0; i < values.length; i++) {
      const lon = lonAt(i);
      const lat = latAt(i);
      if (!isLand(i) || lon < box.lon[0] || lon > box.lon[1] || lat < box.lat[0] || lat > box.lat[1]) continue;
      if (best < 0 || values[i] < values[best]) best = i;
    }
    return { index: best, value: values[best], lon: lonAt(best), lat: latAt(best) };
  };
  /** Lowest threshold at which two cells join over land: the height of the pass between them. */
  const passLevel = (a, b) => {
    const parent = new Int32Array(values.length).fill(-1);
    const find = x => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    const order = [...values.keys()].filter(isLand).sort((x, y) => values[x] - values[y]);
    for (const i of order) {
      parent[i] = i;
      const c = i % cols;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (j >= 0 && j < values.length && parent[j] >= 0) parent[find(j)] = find(i);
      }
      if (parent[a] >= 0 && parent[b] >= 0 && find(a) === find(b)) return values[i];
    }
    return Infinity;
  };
  return { lowestIn, passLevel };
}

function pearson(a, b) {
  const mean = v => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

describe('m99-1 known-good G25 from known ancestry', () => {
  it('returns the exact weighted centroid average for single and mixed ancestry', () => {
    assert.deepEqual([...estimate([[BW, 100]])], [...byId(BW).coords]);
    const mixed = estimate([[BW, 75], [ASHKENAZI_POLAND, 25]]);
    for (let d = 0; d < 25; d++) {
      const expected = 0.75 * byId(BW).coords[d] + 0.25 * byId(ASHKENAZI_POLAND).coords[d];
      assert.ok(Math.abs(mixed[d] - expected) < 1e-12, `axis ${d}`);
    }
  });

  it('gives 100% German (Baden-Wuerttemberg) one Rhineland lobe with no Balkan basin', () => {
    const { lowestIn, passLevel } = surface(estimate([[BW, 100]]));
    const rhine = lowestIn(RHINELAND);
    const balkan = lowestIn(BALKAN);
    assert.ok(rhine.value < 0.015, `Rhineland minimum ${rhine.value}`);
    assert.ok(balkan.value > rhine.value + 0.02, `Balkan minimum ${balkan.value}`);
    // With no separate basin, the walk from the Balkans to the Rhineland never climbs.
    const climb = passLevel(balkan.index, rhine.index) - balkan.value;
    assert.ok(climb < 0.001, `unexpected Balkan basin of depth ${climb}`);
  });

  it('gives 75% Baden-Wuerttemberg + 25% Ashkenazi Jewish (Poland) a Rhineland and Balkan saddle', () => {
    const coords = estimate([[BW, 75], [ASHKENAZI_POLAND, 25]]);
    const { lowestIn, passLevel } = surface(coords);
    const rhine = lowestIn(RHINELAND);
    const balkan = lowestIn(BALKAN);
    assert.ok(Math.abs(rhine.value - 0.03) < 0.006, `Rhineland minimum ${rhine.value}`);
    assert.ok(Math.abs(balkan.value - 0.035) < 0.008, `Balkan minimum ${balkan.value}`);
    assert.ok(rhine.value < balkan.value, 'the Rhineland must stay the primary lobe');
    const depth = passLevel(balkan.index, rhine.index) - balkan.value;
    assert.ok(depth > 0.005, `Balkan basin depth ${depth}`);

    // The same two lobes, measured directly against the public centroids.
    const direct = id => euclideanDistance(coords, byId(id).coords);
    for (const id of ['mod_romanian', 'mod_bulgarian']) {
      assert.ok(direct(id) > 0.025 && direct(id) < 0.045, `${id} ${direct(id)}`);
    }
    assert.ok(Math.abs(direct(BW) - 0.03) < 0.006, `${BW} ${direct(BW)}`);
  });

  it('round-trips synthetic K13 to G25 across Europe reference anchors', () => {
    const simulate = shares => {
      const parsed = parseLegacyAdmixtureOutput(
        EUROGENES_K13_COMPONENTS.map(name => `${name} ${shares[name] ?? 0} Pct`).join('\n'),
      );
      assert.equal(parsed.ok, true);
      return [...convertLegacyAdmixtureToSimulatedG25(parsed).coords];
    };
    const componentVector = name =>
      convertLegacyAdmixtureToSimulatedG25({
        calculator: 'eurogenes_k13', kitNumber: null, label: name, components: { [name]: 100 },
      }).coords;
    const prepared = prepareCentroidSimplex(
      EUROGENES_K13_COMPONENTS.map(name => ({ id: name, label: name, group: name, coords: componentVector(name) })),
    );
    const outsideEurope = new Set([
      'Algeria', 'Armenia', 'Cyprus', 'Georgia', 'Iraq / Turkey', 'Lebanon', 'Syria', 'Tunisia', 'Turkey',
    ]);
    const europe = MODERN_POPULATIONS.filter(
      p => p.lon > -25 && p.lon < 45 && p.lat > 34 && p.lat < 72 && !outsideEurope.has(p.country),
    );
    assert.ok(europe.length >= 120, `Europe anchors ${europe.length}`);

    // Drifted or isolate populations that thirteen broad components cannot express within 0.015.
    const isolates = new Set([
      'mod_al_gheg', 'mod_al_tosk', 'mod_albanian', 'mod_basque', 'mod_es_ast', 'mod_fi_e', 'mod_fi_n',
      'mod_finnish', 'mod_gr_att', 'mod_it_sar', 'mod_karelian', 'mod_saami',
    ]);
    const exceeded = [];
    for (const p of europe) {
      const solved = solveCentroidSimplex(prepared, p.coords, 0);
      const shares = Object.fromEntries(
        EUROGENES_K13_COMPONENTS.map((name, i) => [name, Number((solved.weights[i] * 100).toFixed(2))]),
      );
      const simulated = simulate(shares);
      const r = pearson([...p.coords], simulated);
      const residual = euclideanDistance(p.coords, simulated);
      if (residual > 0.015) exceeded.push(p.id);
      if (isolates.has(p.id)) {
        assert.ok(r >= 0.96 && residual <= 0.065, `${p.id} r=${r} residual=${residual}`);
      } else {
        assert.ok(r >= 0.98, `${p.id} r=${r}`);
        assert.ok(residual <= 0.015, `${p.id} residual=${residual}`);
      }
    }
    assert.deepEqual(exceeded.sort(), [...isolates].sort());
  });
});
