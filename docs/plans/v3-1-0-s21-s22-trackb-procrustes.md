---
title: Release v3.1.0 Studio 21/22 Frontier Modules and Track B Open-Basis Procrustes
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Release `v3.1.0`: Studio 21/22 Frontier Modules and Track B Open-Basis Procrustes

## Scope and Architecture

Release `v3.1.0` adds five strictly lazy, zero-dependency, pure ES2022 TypeScript modules (plus one lazy RFC-1951 deflated radiocarbon calibration curve shard) that expand the transitive G25-free firewall from `13` to `18` subpaths while holding eager root First-Load JS at `0 B` (`dist/index.js` `1,176 B`) and keeping `prior59 <= 2,875,391 B` and `v2.2` lazy JS `<= 85,000 B`.

1. **`./herv-k-phylogeny` (`src/hervKPhylogeny.ts`, `N21-GEN-05` / `m87-s21-gen-hervk-phylogeny`):**
   - Peer-reviewed `99`-provirus HERV-K (HML-2) catalogue summary grounded in Kyriakou and Magiorkinis (2025, `10.1186/s13100-025-00359-8`), listing the `4` intact-ORF polymorphic loci (`K113`, `K115`, `K119`, `De9`) and marking `5q11.2` as `unconfirmed_solo_ltr_dimorphism`.
   - Exact Jukes-Cantor (`JC69`) and Kimura 2-Parameter (`K2P`) 5-prime/3-prime LTR molecular clock (`T = d_LTR / (2 * mu_LTR)`) with exact two-sided `95%` Poisson confidence intervals, gene-conversion warning flags, and fail-closed log-domain saturation guards.
   - Exact 3-state `{Empty, Provirus, Solo-LTR}` unidirectional excision trajectory model and ploidy-aware Hardy-Weinberg equilibrium tester (autosomal `df = 3` and X-linked hemizygous `De9` `df = 5`). Strictly non-clinical evolutionary paleovirology.
2. **`./imputation-bias-lab` (`src/imputationBiasLab.ts`, `N21-GEN-02` / `m87-s21-gen-imputation-bias-lab`):**
   - Empirical low-coverage (`0.05x..4.0x`, core `0.1x..2.0x`) `GLIMPSE2` versus `QUILT2` calibration curves across `7` macro-regions grounded in Li et al. (2025, `10.1038/s41467-025-67218-1`), Sousa da Mota et al. (2023, `10.1038/s41467-023-39202-0`), Rubinacci et al. (2023, `10.1038/s41588-023-01438-3`), and Davies et al. (2021, `10.1038/s41588-021-00877-0`).
   - Exact rare-allele MAF collapse, heterozygosity shrinkage, `< 20,000 SNPs / 10 Mb` marker-density cliff (with explicit Vi et al. 2025 `10.1111/1755-0998.70049` SLiM4 and hihi scope disclosure), `-alpha_pull * f_3(R; O, T)` reference attraction versus `p_T(1 - p_T)` pseudo-haploid variance trade-off, and fail-closed local QC TSV parser (`<= 64 KiB`, `<= 500` rows).
3. **`./multi-ancestry-finemap` (`src/multiAncestryFinemap.ts`, `N21-GEN-06` / `m87-s21-gen-multisuise-finemap`):**
   - Exact nonsingular Woodbury `z_j`-form MultiSuSiE single-effect log Bayes factor (`S_tilde = diag(sqrt(w_j)) V diag(sqrt(w_j))`, `log BF_j = -0.5 log det(I_K + S_tilde) + 0.5 z_j^T (I_K - (I_K + S_tilde)^{-1}) z_j`), well-defined even when `w_{j,k} = 0` for variants absent in an ancestry.
   - Iterative Bayesian Stepwise Selection (`IBSS`) for `L <= 5`, `K <= 4`, `p <= 64` SNPs computing exact `PIP`, purity-filtered `CS_95` credible sets, single-versus-multi-ancestry `CS_95` shrinkage ratio, and multi-population LD 4th-moment breakage diagnostics.
   - Fail-closed symmetric Jacobi eigenvalue LD matrix validation rejecting singular, non-PSD, asymmetric, non-unit-diagonal, and non-finite matrices, paired with `4` strictly non-clinical evolutionary cis-regulatory demo presets (`OCA2_HERC2`, `SLC24A5`, `EDAR`, `DARC_ACKR1`).
4. **`./radiocarbon-reservoir-bayes` (`src/radiocarbonReservoirBayes.ts` + `src/radiocarbonCurvesShard.ts`, `N22-GEN-08` / `m88-s22-gen-radiocarbon-reservoir-bayes`):**
   - Lazy RFC-1951 raw-DEFLATE Holocene (`0..14,000 cal BP`, 10-year official knots) calibration curve shard for `IntCal20` (`10.1017/RDC.2020.41`), `Marine20` (`10.1017/RDC.2020.68`), and `SHCal20` (`10.1017/RDC.2020.59`), licensed `CC-BY-4.0` and attributed in `NOTICE` and `src/licenseMeta.ts`.
   - Bayesian mixed-diet marine and freshwater reservoir calibrator (`Delta R`, `%Marine`, `delta13C`/`delta15N` trophic mixing, and `sigma_fm` dietary-fraction variance propagation), exact multi-modal `68.3%` and `95.4%` HPD intervals, and exact `O(k * G)` forward-backward dynamic-programming ordered stratigraphic chain solver.
5. **`./track-b-procrustes` (`src/trackBProcrustes.ts`, `m89-4` Wave 3B/3C foundation) and `.ohge v2` `basisCode = 3` codec metadata (`src/ohgeV2.ts`):**
   - Pure TypeScript scale-invariant Jacobi SVD orthogonal Procrustes solver (`Y_hat = (X - mu_X) s R + mu_Y`) with deterministic `SHA-256` transform digests and orthogonality residual verification (`||R^T R - I||_F < 1e-10`).
   - Deterministic stratified `K`-fold cross-validation (`10`-fold default) enforcing M89 `Q-11` gates: global CV RMSE `< 0.0040`, per-macro-region CV RMSE `< 0.0055`, per-sample residual `<= 0.0050`, and hat-matrix diagonal `h_ii <= 5 * D / N`.
   - Strict `m11-7` Gate 0 provenance enforcement: every Track B Procrustes projection and `.ohge v2` `OhgeV2PaneMeta` record carries `basisCode = 3` (`open_basis_procrustes_pca`) and rejects `official_g25_25d` fail-closed.

## Modular CLI/MCP Routing and Verification Gates

- Extracted `bin/v310-cli.mjs` (`+5` CLI commands: `45 -> 50`) and `bin/v310-mcp.mjs` (`+5` MCP tools + `g25_*` aliases: `39 -> 44`) so `bin/g25-cli.mjs` and `bin/g25-mcp.mjs` stay well below `scripts/check-bin-loc-ratchet.mjs` ceilings.
- Extended `src/licenseMeta.ts` (`37 -> 42` commercial-safe datasets), `package.json` (`147 -> 159` exports), and `scripts/check-archaeogenetics.mjs` (`23 -> 28` zero-preprint zero-embargo citation tables).
- Verified via `tests/v310Modules.test.mjs`, full `npm run check:all`, `node --disallow-code-generation-from-strings`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
