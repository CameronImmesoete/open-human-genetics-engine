---
title: v4.7.2 Universal Efron-Morris Calibration and Regional Surface Huber Damping
audience: both
last_reviewed: 2026-12-30
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.7.2 Universal Efron-Morris Calibration and Regional Surface Huber Damping

## Objective

Deliver a universal, zero-hardcoding solver and spatial-interpolation calibration follow-up on top of `v4.7.1` across all seven world scopes, all five epochs, and both `parent` and `subgroup` granularities:

1. **Smooth Sample-Size-Aware Ancient Efron-Morris Empirical Bayes Pooling (`src/principledSolver.ts`, `src/types.ts`):** Add `DEFAULT_JAMES_STEIN_SIGMA = 0.015` and optional `SourceSample.sampleCount` (`makeStratifiedCentroidSample`) wired into `buildHierarchicalFitPanel` strictly for ancient parent-mode panels (with explicit optional `isAncientPanelOverride` parameter and `anc_centroid_*` fallback). Computes smooth variance-weighted Empirical Bayes shrinkage (`sigma_s^2 = sigma_ind^2 / max(1, n_s)`, `B_s = sigma_s^2 / (sigma_s^2 + tau_p^2)` where `tau_p^2 = mean_s(||a_sub - a_par||^2)`), stabilizing sparse (`n = 1..10`) noisy ancient subgroups smoothly toward their parent prototype with no sample-count step thresholds (applying a `B_s > 0.02` deadband) while leaving well-sampled (`n >= 50`) regional clines, modern-epoch `mod_centroid_*` panels, and subgroup-granularity maps untouched and keeping `DEFAULT_PARSIMONY_REGRET_EPS = 0.0018`, `DEFAULT_DISTANCE_PRIOR_LAMBDA = 0.078`, `DEFAULT_DISTANCE_PRIOR_SCALE = 0.168`, `DEFAULT_TIKHONOV_LAMBDA = 0.002`, and `DEFAULT_GEODESIC_PRIOR_LAMBDA = 3.5e-5` intact.
2. **Universal Regional Surface Local-Neighborhood Huber Damping and Local Multi-Sample Gross-Error Screening (`src/principledSolver.ts`, `src/advancedMaps.ts`, `src/kriging.ts`):**
   - Harden `filterModernSurfaceAnchors` in `src/kriging.ts` to exclude `m17_*` cohorts from the trusted `nonM17Anchors` / `isMultiAvg` reference pool, guard nullish/non-string `id` entries, retain the proven solo `n <= 1` `K = 6` MAD screen, and add a tight local gross-error screen (`<= 2.2 deg`, same `macroGroup`, `dSelf > 0.22`, `> 4.5 MAD`) for multi-sample `m17_*` cohorts so zero authentic regional or indigenous populations are dropped across all seven scopes (screening only `2` cross-continental mis-geocoded Russian cohorts).
   - Add hardened `O(N log N)` `dampRegionalSurfaceOutliers` in `src/principledSolver.ts` (pole-safe `maxLonDelta`, upfront finite non-negative row validation, hard DoS caps `neighborK <= 64`, `numKeys <= 512`, `maxRadiusKm <= 2500`, `Object.hasOwn` option parsing, `localMedDev <= 0.18` border guard, and closest-neighbor unanimity `minNeighborSelfTv >= threshold`) wired into `computeHybridTerritoryMap` (`src/advancedMaps.ts`) strictly for secondary `m17_*` sub-town anchors on `epoch === 'modern' && populationLayer === 'regional' && !hasModern2026Composites`, keeping canonical `mod_*` regional averages, primary `xmod_*` indigenous/ethnic cohorts, islands, and sharp borders untouched.
3. **Expanded Planetary Benchmarks, Hybrid Continuity Gate, and Adversarial Regression Tests (`tests/literaturePlausibilityAudit.test.mjs`, `tests/solverCalibrationAndLayers.test.mjs`):** Preserve 100% of strict `v4.7.1` peer-reviewed Gate B thresholds (`123` strictly unpinned global benchmarks including `Lower Saxony (Mod & Mig)` and `German BW (IA)`), add a 4-epoch Hybrid Territories regional continuity gate (`Ellwangen` vs `Stuttgart` and `Lower Saxony`), and add adversarial tests for polar latitude damping (`88.5 N`), hostile DoS/NaN/Infinity/short-row inputs, primary `xmod_*` preservation, closest-neighbor border preservation, multi-sample `m17_*` local gross-error screening, and explicit `isAncientPanelOverride`.

## Validation Criteria

- `npm run check:all` passes all nine chained gates (`lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:archaeogenetics`, `check:no-genomes`, `check:bin-loc`, `check:leaks`).
- `npm run check:spatial-coverage` passes with zero regressions.
- `dist/index.js` remains `1,176 B` (`0 B` eager root FLJS) and `prior59` stays within `<= 2,875,391 B`.
- `gitleaks protect --staged --no-banner` reports zero findings.
