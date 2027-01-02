---
title: Release v4.14.0 Associative Overdominance and Repulsion Pseudo-Overdominance Falsifier
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.14.0: Associative Overdominance (AOD) and Repulsion-Phase POD vs True Balancing-Selection Falsifier

## Objective

Ship a strictly lazy, G25-free, zero-dependency pure-ES2022 module (`src/associativeOverdominanceFalsifier.ts`, `356 <= 420` LOC, `./associative-overdominance-falsifier` and `./associativeOverdominanceFalsifier`) registered in `src/toolRegistryV5.ts` at **`+0` `bin/` LOC** (`9,152 / 12,000` unchanged).

## Algorithmic Scope and Explicit Carve-Out

1. **Structured-Population BGS-to-AOD Sign-Flip Classifier (`classifyBgsToAodRegime`):**
   - Grounded in Lesturgie, Blanckaert & Sousa (2026, `10.1093/g3journal/jkag316`), labeled explicitly as `modelClass: "asymptotic_diffusion_approximation"`, emitting `intermediateHriUncertaintyBand: true` whenever `0.25 <= Ne*s*h <= 2.5`.
   - Recovers exact classical additive Hudson-Kaplan BGS decay `exp(-Ud / (2*(0.5*s + r))) < 1.0` at `h = 0.5` with zero AOD lift, and flips to `regime: "AOD"` (`bEff > 1.0`) under recessive drift (`h < 0.25`, `Ne*s*h << 0.25`) with restricted migration.
   - **Mandatory Carve-Out:** General BGS `B(t)` maps and structured-island `F_ST` are strictly excluded (`generalBgsAndIslandFstCarvedOut: true`).
2. **Exact Two-Locus Diploid Repulsion-Phase POD Solver (`solveTwoLocusPod`):**
   - Grounded in Salson et al. (2025, `10.1038/s41467-025-61529-z`), computing exact `s_POD = s*(1 - 2*h)`, `r_crit = s*(1 - 2*h)/2`, analytical Jacobian eigenvalues at `p* = 0.5` and fixation boundaries `p = 0, 1`, deterministic diploid repulsion recurrence, and local `ROHet` heterozygosity inflation ratio.
3. **True Balancing-Selection vs AOD/POD Falsifier Scorecard (`scoreBalancingSelectionFalsifier`):**
   - Grounded in Ruzicka et al. (2025, `10.1111/brv.70103`), scoring `pi/pi_0`, Tajima's `D`, recombination `cM/Mb`, deleterious variant density enrichment, local `ROHet` inflation, and trans-species polymorphism.

## Verification

- `tests/associativeOverdominanceFalsifier.test.mjs` (`4` tests; `42` test files / `523` total tests): exact `h = 0.5` additive BGS limit, `Ne*s*h = 1.0` HRI caution flag, `Ne*s*h = 0.05, h = 0.05` AOD sign-flip, exact `r < r_crit` persistence vs `r > r_crit` fixation collapse, scorecard separation, `0 B` FLJS, G25-free closure, `v2.2` lazy JS `<= 85,000 B`, `53` datasets, `40` DOI tables, and CLI/MCP dispatch at `+0` `bin/` LOC.
- Full local gates: `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
