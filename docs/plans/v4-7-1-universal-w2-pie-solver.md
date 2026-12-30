---
title: Engine v4.7.1 Universal Saturating Wasserstein-2 Proximal-Source Prior, Geodesic Dispersion, and Subgroup Parsimony Calibration
audience: both
last_reviewed: 2026-12-30
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.7.1: Universal Saturating Wasserstein-2 Proximal-Source Prior, Geodesic Dispersion, and Subgroup Parsimony Calibration

## Goal

Eliminate opposite-hull noise hijacking and over-splitting across all Map Explore ancestry pie charts, Hybrid Territories, RGB Blend maps, and Migration Flow maps in both `parent` and `subgroup` granularities across all seven world scopes and all epochs, using strictly universal convex mathematics with zero hardcoded per-population overrides, clamps, or special-case rules.

## Root Cause

In `v4.4.1` through `v4.7.0`, `src/principledSolver.ts` ran with:

- `DEFAULT_DISTANCE_PRIOR_LAMBDA = 0` (zero linear proximal-source transport penalty).
- `DEFAULT_TIKHONOV_LAMBDA = 0.015` (pure quadratic `w_i^2` regularization, which mathematically penalizes concentrating weight on one close source and rewards splitting weight across distant opposing hull corners because `w_1^2 + w_2^2 < (w_1 + w_2)^2`).
- `DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS = 0` and subgroup bypasses `tikhonovLambda = 0.0001`, `distancePriorLambda = 0` inside `solveHierarchicalParsimoniousFit`, leaving subgroup-mode fits completely unregularized against hull-corner levers.
- Zero geographic dispersion tie-breaking when both target and source centroids carry WGS84 `(lat, lon)` coordinates.

As a result, an unregularized or pure-Tikhonov 25D simplex fit on European and non-European targets could cancel opposing distant vectors (for example `Baltic Iron Age` at `d = 0.108` paired with `Daco-Roman & Paleo-Balkan` at `d = 0.095` or `Alpine Roman` at `d = 0.066` on Central European targets) to chase `0.001-0.003` of sampling noise in higher principal components.

## Universal Mathematical Solution (`src/principledSolver.ts`, `src/solver.ts`, `src/types.ts`)

1. **Saturating Rational Wasserstein-2 Linear Proximal-Source Prior (`DEFAULT_DISTANCE_PRIOR_LAMBDA = 0.078`, `DEFAULT_DISTANCE_PRIOR_SCALE = 0.168`, `rationalDistancePriorCost`):**
   - By the Euclidean Bias-Variance / Wasserstein-2 Barycenter identity, `sum(w_i ||a_i - y||^2) = ||Aw - y||^2 + sum(w_i ||a_i - Aw||^2)`, so adding a linear distance-squared term directly penalizes within-mixture genetic dispersion variance without rewarding weight splitting.
   - To preserve genuine inter-continental migrations (`d >= 0.30`, such as East African ancestry in Levant/North Africa, Steppe/Turkic gene flow, or Trans-Atlantic/Andean mixtures) while retaining `>= 95%` exact quadratic `d^2` for `d <= 0.096` and `>= 82%` through intra-continental hull-corner noise (`d <= 0.14`, saturating at `95.4%` of `tau^2` by `d = 0.30`), the linear cost uses the smooth saturator `psi_tau(d^2) = d^2 / sqrt(1 + (d^2 / tau^2)^2)` (reducible to exact unbounded `d^2` when `distancePriorScale = Infinity`). Because `d_i` is fixed for each target `y`, the objective remains strictly convex in `w` with exact global KKT active-set optimality.
2. **Tiny Full-Rank SPD Tikhonov Conditioning (`DEFAULT_TIKHONOV_LAMBDA = 0.002`):**
   - Retains strict positive-definiteness and symmetric splitting of identical collinear sources without incentivizing distant hull-corner dispersion.
3. **Smooth Saturating Universal Geodesic Dispersion Tie-Breaker (`DEFAULT_GEODESIC_PRIOR_LAMBDA = 3.5e-5`, `DEFAULT_GEODESIC_SCALE_KM = 1500`, `haversineDistanceKm`, `geodesicSaturationPenalty`, `weightedStratifiedGeoCentroid`):**
   - Attaches stratified spherical-mean `(lat, lon)` coordinates (antimeridian-safe via 3D unit-sphere vectors) to every `SourceSample` centroid emitted by `buildGroupCentroids`.
   - Adds `lambda_geo * (g_i^2 / (g_i^2 + g_0^2))` to `linCost[i]` whenever both target and source carry valid WGS84 coordinates. Bounded strictly below `(0.006)^2` in squared-G25 units, it breaks pure-noise near-collinear ties in favor of geographically proximate sources while never overriding genuine long-distance migrations (`50/50` trans-oceanic mixtures recover within `< 0.1%`).
4. **Calibrated Parent & Non-Zero Subgroup Parsimony + Extreme-Far Dust Pruning (`DEFAULT_PARSIMONY_REGRET_EPS = 0.0018`, `DEFAULT_SUBGROUP_PARSIMONY_REGRET_EPS = 0.0008`):**
   - Removes the legacy subgroup bypass so both `parent` and `subgroup` modes use Rational-W2, SPD Tikhonov, geodesic dispersion, and regret-gated parsimonious backward elimination.
   - Refits cleanly whenever sub-`0.005` non-protected dust groups exist and prunes extreme-far `< 2%` dust (`d >= max(0.28, 8 * minDist)`) inside `solveHierarchicalParsimoniousFit`, eliminating cross-oceanic residual dust on global RGB Blend maps (`0.000000` Oceanian leak on Americas).
5. **Default Retirement of Legacy Per-Population Pinning, Universal Core-Prototype Purity, and Deterministic Curated Centroid Export (`src/knownGroupPinning.ts`, `src/principledSolver.ts`, `src/solver.ts`, `tests/literaturePlausibilityAudit.test.mjs`):**
   - Sets `DEFAULT_KNOWN_GROUP_PINNING = false` across `computeMapAncestryPies` and downstream map surfaces so all default fits rely purely on universal convex geometry with zero hardcoded floors or blocklists (`knownGroupPinning: true` remains available as an explicit opt-in).
   - Decouples pure biogeographic barriers (Black Sea / Greater Caucasus, Darien Gap trans-isthmus, and pre-1492 Western Hemisphere Bering Strait via `buildWesternHemisphereBeringMask`) from `knownGroupPinning`.
   - Adds `filterPurePrototypeCohorts` (`DEFAULT_PROTOTYPE_SILHOUETTE_ALPHA = 0.45`, zero population/region/epoch hardcoding), `buildFilteredSourceCentroids`, `exportCuratedEpochCentroids` (deterministic 28-cell curated subgroup centroids with pure-TS FIPS 180-4 SHA-256 parity digest bound to `G25_ENGINE_MANIFEST.version`), and `auditPrototypePurityAndSeparation` (Gate A across all 28 `(worldScope, epoch)` cells) paired with `tests/literaturePlausibilityAudit.test.mjs` (Gate B: `117` strictly unpinned peer-reviewed global benchmarks across all seven world scopes and all five epochs).

## Seven-Continent Before vs After Verification Summary

| Scope / Target (`modern -> migration`, pinned) | `v4.7.0` Baseline (`W2 = 0`, `subReg = 0`) | `v4.7.1` Rational-W2 (`W2 = 0.078`, `tau = 0.168`, `geo = 3.5e-5`) |
|---|---|---|
| Europe `mod_german` (parent) | Germanic `72.4%`, Balkan `14.9%`, Baltic `12.6%` | Germanic `79.8%`, Slavic `20.2%` (`0%` Baltic, `0%` Balkan, `0%` Alpine, `0%` Insular Celtic) |
| Europe `mod_german` (subgroup) | Elbe `40.0%`, Brythonic `14.8%`, Daco-Roman `13.6%`, Baltic IA `13.4%`, North Sea `12.7%`, North Germanic `5.6%` | Elbe `62.3%`, Sclaveni `20.2%`, North Sea `17.5%` (`0%` Baltic IA, `0%` Alpine, `0%` Daco-Roman, `0%` Brythonic) |
| Europe `mod_de_bw` (subgroup) | Elbe `40.0%`, Alpine Roman `27.8%`, Brythonic `13.5%`, North Germanic `10.3%`, Baltic IA `7.2%` | Elbe `64.9%`, Northern Gallic `23.8%`, Sclaveni `11.3%` (`0%` Baltic IA, `0%` Alpine, `0%` Brythonic) |
| Europe `mod_de_nrw` (parent) | Germanic `94.8%`, Baltic `5.2%` | Germanic `100.0%` (`0%` Baltic, `0%` Balkan, `0%` Slavic) |
| Europe `mod_de_sn` (parent) | Germanic `56.3%`, Baltic `26.9%`, Balkan `16.8%`, Slavic `0%` | Germanic `51.8%`, Slavic `48.2%` (`0%` Baltic, `0%` Balkan) |
| Europe `mod_english` (subgroup) | North Sea `49.3%`, Brythonic `25.0%`, Weser-Rhine `14.0%`, Daco-Roman `7.3%`, S. Gallo-Romance `4.1%` | North Sea `55.4%`, Brythonic `25.0%`, Northern Gallic `19.6%` (`0%` Daco-Roman) |
| Europe `mod_polish` (subgroup) | Venethi `60.0%`, Baltic IA `27.1%`, Balkan Roman `8.1%`, Daco-Roman `3.6%`, Antes `1.2%` | Venethi `60.0%`, Antes `30.8%`, Baltic IA `9.2%` (`0%` Balkan Roman, `0%` Daco-Roman) |
| MENA `mod_persian` (parent) | Sasanian `55.0%`, Caucasus `21.4%`, Levant `16.3%`, North Africa `7.3%` | Sasanian `55.0%`, Caucasus `22.5%`, Levant `17.2%`, North Africa `5.2%` |
| MENA `mod_syrian` (subgroup, `adc=0.25`) | Fit distance `d < 0.01` | Fit distance `d = 0.00991 < 0.01` (genuine distant admixture preserved) |
| South Asia `mod_tamil` (parent) | Late Antique South Asia `94.6%`, Himalayan IA `5.4%` | Late Antique South Asia `95.0%`, Himalayan IA `5.0%` |
| East Asia `mod_tibetan` (parent) | Sixteen Kingdoms `95.8%`, Steppe `4.2%` | Sixteen Kingdoms `96.7%`, Steppe `3.3%` |
| SE Asia `mod_thai` (parent) | Mainland SEA `78.8%`, Island SEA `16.6%`, Oceanian/Lapita `4.5%` | Mainland SEA `87.5%`, Island SEA `12.5%` (`0%` Oceanian/Lapita) |
| Africa `mod_san` (parent) | Southern African Forager `100.0%` | Southern African Forager `100.0%` |
| Americas `mod_maya` & `xmod_pima` | Maya `100.0%` (`xmod_pima` global Oceanian `0.0%`) | Maya `100.0%`, `xmod_pima` global Oceanian `0.000000` |
| Synthetic `75/25 Spanish + Polish` | Iberian `53.8%`, Gallic `34.9%`, Baltic `11.2%`, Slavic `0%` | Iberian `71.6%`, Slavic `28.4%` (`0%` Baltic) |
| Synthetic `50/50 Spanish + Yoruba` (Global) | Romance + Vasconic `48.7%`, West African `51.3%` | Romance + Vasconic `48.7%`, West African `51.3%` |
