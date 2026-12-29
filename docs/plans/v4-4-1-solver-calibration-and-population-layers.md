---
title: Engine v4.4.1 Universal Principled Solver Calibration and Population Layer API
audience: developer
last_reviewed: 2026-12-28
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.4.1: Universal Principled Solver Calibration and Population Layer API

## Problem Statement

1. **Barycentric Lever Drift in Parent-Granularity Map Solves:** Unweighted single-centroid collapse across heterogeneous parent groups combined with rank-1 penalty conditioning and unpruned collinear simplex fits caused continental targets across Europe and other regions to absorb spurious lever-arm ancestry shares (for example, West, North, Central, and South German targets receiving 15% to 25% spurious Slavic or Balkan weight).
2. **Dedicated Trans-Regional Community Map Layers:** Continuous spatial Kriging models smooth gradients across neighboring regional populations, whereas historical trans-regional community networks (such as Jewish, Romani, Anatolian and Pontic Greek, and post-1492 trans-Atlantic communities) require dedicated per-epoch map layers with scholarly, non-stigmatizing vocabulary and sparse `network-pins` rendering when fewer than four anchors are present.

## Universal Design

### Part A: Principled Ancestry-Model Solver (`src/principledSolver.ts`, `src/solver.ts`)

Zero hardcoded per-population fixes, clamps, or country-specific branches:

- **Subgroup-Stratified `min(sqrt(count_s), cap)`-Capped Parent Centroids (`weightedStratifiedCentroid`):** Computes each subgroup's centroid first, then combines constituent subgroups with `min(sqrt(count_s), 2)` stratum weights so heavily sampled subregions cannot pull parent centroids off-center.
- **Hierarchical Sub-Centroid Simplex Fitting with Parent Aggregation:** In `parent` granularity mode, `computeMapAncestryPies` fits the constrained simplex on constituent subgroup centroids (preserving every parent's multi-region 25D convex hull) and aggregates `parentShare = sum(subShares)`.
- **Full-Rank Distance-Weighted Tikhonov Regularization (`solveRegularizedSimplex`):** Adds diagonal SPD conditioning `lambda * sum(d_i^2 * w_i^2)` across all `K - 1` simplex directions using precomputed Gram matrices and active-index sparse evaluation.
- **Regret-Gated Parsimonious Backward Elimination (`solveHierarchicalParsimoniousFit`):** Iteratively prunes minor collinear sources from the shrinking active support when removal raises 25D Euclidean residual by at most the empirical noise floor (`0.0028` in parent mode) or exceeds cardinality cap (`K_max = 4` parent / `6` subgroup), followed by a multi-pass full-panel far-corner lever check (`d >= max(0.145, 4.5 * d_min)`, `share >= 9.5%`, `regret <= 0.0045`).

### Part B: Inclusive `PopulationLayerId` API (`src/populationLayers.ts`, `src/types.ts`, `src/worldScopes.ts`, `src/kriging.ts`, `src/advancedMaps.ts`, `src/territories.ts`)

- Exports `PopulationLayerId` (`regional`, `jewish-europe`, `romani-europe`, `anatolian-greek`, `trans-atlantic-diaspora`), `PopulationLayerRenderMode` (`kriging` | `network-pins`), `PopulationLayerAvailability`, `POPULATION_LAYER_DEFINITIONS`, `POPULATION_LAYER_METHODOLOGY_NOTE`, scholarly alias `isTransRegionalCommunity`, `classifyPopulationLayer`, and `getAvailablePopulationLayers`.
- Uses scholarly non-stigmatizing vocabulary (`Regional Clines` and `Trans-Regional Communities`) with zero stigmatizing descriptors.
- Threads optional `populationLayer = 'regional'` across Kriging heatmaps, People Group Territories, RGB Blend, Hybrid Territories, and Predominant Y-DNA and mtDNA maps, preserving default `'regional'` behavior while switching sparse non-regional layers (`n < 4`) to `renderMode: 'network-pins'` with cited anchors instead of over-interpolating continental Kriging.

## Verification

- `tests/solverCalibrationAndLayers.test.mjs` verifies zero hardcoded population branches in `src/principledSolver.ts`, stratified centroid invariance, Tikhonov SPD conditioning, synthetic admixture preservation, multi-epoch European and global calibration, scholarly vocabulary compliance, and sparse `network-pins` behavior across all five layers.
- All 10 local repository gates (`npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`) pass cleanly at `0 B` eager root FLJS (`dist/index.js = 1,176 B`) and `prior59 <= 2,875,391 B`.
