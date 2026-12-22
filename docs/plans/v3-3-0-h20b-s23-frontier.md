---
title: Release v3.3.0 Cycle 20 Hardening and Studio 23 Frontier Modules
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Release `v3.3.0`: Cycle 20 Hardening and Studio 23 Frontier Modules

## Scope and Architecture

Release `v3.3.0` fixes all `8` verified Cycle `#20` Probe Beta defects (`H20-B-V32-01..08`) across the `v3.2.0` modules and CLI/MCP sub-routers, and ships the remaining `2` strictly lazy, zero-dependency, pure ES2022 Studio `#23` Lane A modules. The transitive G25-free firewall expands from `24` to `26` subpaths while holding eager root First-Load JS at `0 B` (`dist/index.js` `1,176 B`), `prior59 <= 2,875,391 B`, and `v2.2` lazy JS `<= 85,000 B`.

## Part A: Cycle 20 Probe Beta Hardening (`H20-B-V32-01..08`)

1. **`H20-B-V32-01` (`src/qpadmFdrSslAuditor.ts`):** Enforces `effectiveSizeNe >= 0.5` in `simulateHexagonalSslCoancestry` so coalescent drift probability `1 / (2 * Ne)` stays in `(0, 1]` and never diverges `coancestryF` past `1.0` or to `NaN`.
2. **`H20-B-V32-02` (`src/mitonuclearDisequilibrium.ts`):** Compacts non-empty rows into `activeRows` before building `counts`, `minPosRow`, `degreesOfFreedom`, `lightMargolinCTau`, and permutation labels, and upgrades `nucLabels`/`mtLabels` from `Int16Array` to `Int32Array` to eliminate sparse-table index wraparound false positives.
3. **`H20-B-V32-03` (`src/centromereHorDynamics.ts`):** Rewrites `gammaQuantile` for `shape < 1` in log-space (`u = Math.log(x)`) with relative convergence so `exactPoissonCi95(lambda).lower` stays accurate down to `1e-300` and never exceeds `lambda`.
4. **`H20-B-V32-04` (`src/centromereHorDynamics.ts`):** Eliminates variance cancellation in `evaluateHorArrayDiffusion` for `a = (x0 - xMin) / s >= 9`, guards `unboundedSdMonomers` finiteness, sets `barrierDistanceSigmas = 0` when `s === 0 && x0 === xMin`, and throws `RangeError` for non-array `queryMonomers`.
5. **`H20-B-V32-05` (`src/qpadmFdrSslAuditor.ts`):** Validates `Math.abs(sum(weights) - 1) <= 1e-6`, validates `sigmaBlock` symmetry, and replaces the absolute `1e-12` Cholesky pivot floor with scale-relative `Math.max(1e-300, 1e-12 * maxDiag)` so small-scale SPD matrices (`1e-13` diagonal) do not falsely throw `RANK_DEFICIENT_QPADM`.
6. **`H20-B-V32-06` (`src/xparDosageEvolution.ts`, `src/rohEndogamyLab.ts`, `src/pcaMissingnessLab.ts`, `src/centromereHorDynamics.ts`, `src/qpadmFdrSslAuditor.ts`):** Adds overflow-safe `computeSexRatioNeXToNeA`, `ne >= 0.5` and `chromosomeMorgans`/`bins[i]` validation in `rohEndogamyLab`, full `sigmaP` and `sigma2x2` symmetry/finiteness checks in `pcaMissingnessLab`, `reqFinite` guards in `xparDosageEvolution` and `centromereHorDynamics`, and `computeSslF4`/`transitionMatrixP`/`initialCoancestry` PSD/`maxIdealSymmetricDistance > 0`/`fnr + power === 1` checks in `qpadmFdrSslAuditor`.
7. **`H20-B-V32-07` (`bin/v320-cli.mjs`, `bin/v320-mcp.mjs`):** Defaults `qpadm-fdr-ssl-auditor` CLI `--odds` to `0.215`, rejects empty `--lambda-json ""` fail-closed, recursively rejects prototype-pollution keys (`__proto__`, `constructor`, `prototype`), and maps `TypeError` from malformed payloads to `INVALID_ARGUMENT`.
8. **`H20-B-V32-08` (`src/xparDosageEvolution.ts`, `src/rohEndogamyLab.ts`):** Corrects all `5` Crossref-verified author strings (`fu2025ajhg`, `silva2024pcbi`, `skourtanioti2025cell`, `wang2025nature`, and `minn2025jhg`).

## Part B: Studio 23 Frontier Modules (`24 -> 26` G25-Free Subpaths)

1. **`./structured-coalescent-iicr` (`src/structuredCoalescentIicr.ts`, `m93-s23-gen-cobraa-iicr`, `<= 440` LOC):**
   - Pure ES2022 implementation of Cousins, Scally, & Durbin (*Nature Genetics* 2025, `57:856-864`, `10.1038/s41588-025-02117-1`, `CC-BY-4.0`) `cobraa` 3-epoch 4-state diploid structured-coalescent CTMC (`AA`, `BB`, `AB`, `C`), exact `IICR(t)` curve evaluator under deep ancestral divergence and pulse admixture (with optional migration via scaling-and-squaring `3x3` matrix exponential), and floating-lineage SMC-prime `LRT` with an `O(K)` prefix/suffix forward pass capped at `K <= 16` / `L <= 2000` (`< 20 ms`). Zero demes YAML overlap, `NON_CLINICAL_FDA_POLICY_NOTICE`, `noG25Fabrication: true`.
2. **`./adna-capture-bias` (`src/adnaCaptureBias.ts`, `m93-s23-gen-capture-skew-lab`, `<= 420` LOC):**
   - Clean-room `Apache-2.0` mathematical equations inspired by Davidson et al. (*Genome Biology* 2025, `26:190`, `10.1186/s13059-025-03622-6`; upstream article under `CC BY-NC-ND 4.0`, zero copied upstream code or data tables): exact `Delta f4` decomposition into `linearTerm` (`O(delta)`) and `quadraticTerm` (`O(delta^2)`), cross-panel pooling variance inflation factor (`VIF`, heterogeneity and overlap loss), Unique Dual Indexing (`UDI`) / index-hopping endogenous contamination advisory, and Lander-Waterman marginal sequencing yield derivative `dU/dR = exp(-R/C)`. Strictly non-clinical (`NON_CLINICAL_FDA_POLICY_NOTICE`), `noG25Fabrication: true`.

## Wiring and Verification Gates

- Extracts modular `bin/v330-cli.mjs` (`+2` CLI commands: `56 -> 58`) and `bin/v330-mcp.mjs` (`+2` MCP tools + `g25_*` aliases: `50 -> 52`, with recursive prototype-pollution key rejection and `256 KB` payload cap) while staying within `scripts/check-bin-loc-ratchet.mjs` ceilings.
- Extends `package.json` (`3.3.0`, `171 -> 175` exports), `src/licenseMeta.ts` (`48 -> 50` commercial-safe datasets with `v2.2` lazy JS `<= 85,000 B`), `scripts/check-archaeogenetics.mjs` (`34 -> 36` zero-preprint zero-embargo citation tables), and `tests/v330Modules.test.mjs`.
- Verified via `npm run check:all` (`9/9` gates), `node --disallow-code-generation-from-strings --test tests/v320Modules.test.mjs tests/v330Modules.test.mjs`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
