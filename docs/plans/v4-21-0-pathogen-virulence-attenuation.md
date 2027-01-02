---
title: "v4.21.0 Ancient Pathogen Virulence-Transmission Attenuation ODE & Invasion Eigenvalue Simulator"
audience: both
last_reviewed: 2027-01-02
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.21.0 Ancient Pathogen Virulence-Transmission Attenuation ODE & Invasion Eigenvalue Simulator

## Objective

Ship a strictly lazy, zero-dependency, G25-free, zero-COEP/WASM pure synchronous ES2022 educational and archaeogenetic mathematical modeling module under dual subpaths `./pathogen-virulence-attenuation` and `./pathogenVirulenceAttenuation` (`0 B` eager root FLJS, `+0 B` in `v2.2`, `<= 420` LOC, `+0` `bin/` LOC via `src/toolRegistryV5.ts`). Strictly non-clinical and non-biosecurity (`clinicalDiagnostic: false`, `biosecurityOrWetLabGuidance: false`, `illustrativeMathematicalModelOnly: true`).

## Design Summary

- **Module:** `src/pathogenVirulenceAttenuation.ts` (`<= 420` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports).
- **Virulence-Transmission Parameterization (`evaluatePlaStrainRates`):** Maps normalized pPCP1 `pla` copy fraction `c in [0, 1]` to transmission rate `beta(c)`, disease-induced mortality `alpha(c)`, removal rate `gamma + alpha(c)`, basic reproduction number `R0(c)`, mean infectious duration, and infection fatality ratio.
- **Exact Invasion Eigenvalue (`computeInvasionEigenvalue`):** Computes `lambda_inv = beta_2 * S* - (gamma_2 + alpha_2)` at susceptible threshold `S* = min(1, 1 / R0_1)` (or caller-supplied `S*`), plus optimal `pla` copy fraction `c*` maximizing `R0(c)`.
- **Bounded RK4 Coupled Two-Strain SIR-D Integrator (`simulateTwoStrainPlaOde`):** Integrates `(S, I_1, I_2, R, D)` with RK4 CFL stability guard (`dt * maxRate <= 0.5`), step/recording caps (`steps <= 20,000`, `<= 1,001` recorded points), conservative quasi-extinction cutoff transferring residual `I_k <= I_eps` to `R` and `D` in exact `gamma_k : alpha_k` proportion, and exact mass conservation `< 1e-10`.
- **Illustrative Sensitivity Presets (`PATHOGEN_ATTENUATION_PRESETS`, `runAttenuationPreset`):** Explicitly marked `illustrativeSensitivityOnly: true` and `clinicalOrBiosecurityGuidance: false`, separating `lnba_pre_bubonic` (Sun et al. 2026 `10.1038/s41467-026-75911-y`) from `first_pandemic_pla_depletion` and `second_pandemic_pla_depletion` (Sidhu et al. 2025 `10.1126/science.adt3880`).
- **CLI/MCP & Provenance:** Registered strictly inside `src/toolRegistryV5.ts` (`+0` `bin/` LOC; `67` CLI commands, `61` MCP tools); `2` Crossref-verified DOIs (`10.1126/science.adt3880`, `10.1038/s41467-026-75911-y`) enrolled in `scripts/check-archaeogenetics.mjs` (`47` zero-preprint DOI tables); `src/licenseMeta.ts` untouched (`+0 B` `v2.2` at `84,920 <= 85,000 B`, `56` datasets); `200` subpath exports.

## Verification

- `tests/pathogenVirulenceAttenuation.test.mjs` (`5` tests) verifies exact `lambda_inv` sign boundary (`> 0`, `= 0`, `< 0`), RK4 mass conservation `< 1e-10` across conservative quasi-extinction cutoffs, LNBA vs First/Second Pandemic preset separation, non-clinical/non-biosecurity guards, 4-mode CLI & STDIO MCP dispatch, `<= 420` LOC, `0 B` FLJS, `+0 B` `v2.2`, and `+0` `bin/` LOC.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
