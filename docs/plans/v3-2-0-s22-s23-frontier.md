---
title: Release v3.2.0 Studio 22 and Studio 23 Frontier Modules
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Release `v3.2.0`: Studio 22 and Studio 23 Frontier Modules

## Scope and Architecture

Release `v3.2.0` adds six strictly lazy, zero-dependency, pure ES2022 TypeScript modules that expand the transitive G25-free firewall from `18` to `24` subpaths while holding eager root First-Load JS at `0 B` (`dist/index.js` `1,176 B`), `prior59 <= 2,875,391 B`, and `v2.2` lazy JS `<= 85,000 B`.

1. **`./centromere-hor-dynamics` (`src/centromereHorDynamics.ts`, `N22-GEN-02` / `m88-s22-gen-centromere-hor-dynamics`):**
   - T2T/HPRC2 centromeric alpha-satellite higher-order repeat (HOR) array diffusion (`171 bp` monomer basis, `37`-fold chr10 array length variation per Logsdon et al., *Nature* 2025, `10.1038/s41586-025-09140-6`; `>= 4.1`-fold SNV increase and `45.8%` unalignable centromeric sequence per Logsdon et al., *Nature* 2024, `10.1038/s41586-024-07278-3`) with exact method-of-images reflected kinetochore barrier (`X_min > 0`).
   - Multi-compartment germline mutability (`1.20e-8` euchromatin, `2.20e-8` SD, `4.94e-8` centromere SNV, `3.86e-7` `Yq12` `DYZ1`/`DYZ2` heterochromatin per Porubsky et al., *Nature* 2025, `10.1038/s41586-025-08922-2`), exact non-negative Garwood Poisson `95%` confidence intervals for `lambda < 10` (Byar strictly for `lambda >= 10`), and explicit `beta0Paternal`/`beta0Maternal` parental-age DNM splits. Strictly non-clinical evolutionary genomics.
2. **`./xpar-dosage-evolution` (`src/xparDosageEvolution.ts`, `N22-GEN-03` / `m88-s22-gen-xpar-dosage-evolution`):**
   - Wright-Caballero `N_e,X / N_e,A = 9(N_f + N_m) / (8(2 N_m + N_f))`, unified X-chromosome inactivation (XCI) escape dosage-compensation variance `XI_combined(e) = u^2 * phi * (2 + d^2) / 8` (`d = 1 + e`) with Ohno upregulation estimator `u_hat(e)` grounded in Fu et al. (*AJHG* 2025, `10.1016/j.ajhg.2025.04.004`), and `115 kb` extended PAR1 (`ePAR`, `>= 18` independent origins across `9` Y-haplogroups per Poriswanish et al., *AJHG* 2025, `10.1016/j.ajhg.2025.01.026`) uniform-crossover null baseline with explicit hotspot caveat. Strictly non-clinical neutral anthropometric and demographic presets only.
3. **`./mitonuclear-disequilibrium` (`src/mitonuclearDisequilibrium.ts`, `N22-GEN-07` / `m88-s22-gen-mitonuclear-tau`):**
   - Ploidy-aware diploid-nuclear by haploid-mtDNA contingency Goodman-Kruskal `tau(N | M)` grounded in Gonzalez-Orozco et al. (*Scientific Reports* 2025, `10.1038/s41598-025-11696-2`) with authoritative deterministic seeded stratified Monte Carlo permutation `p`-values, Pearson chi-square diagnostic, and unbalanced-MAF Light-Margolin `C_tau` heuristic warning, paired with an admixed sex-biased mitonuclear discordance estimator. Per Studio `#22` Skeptic ruling, the oocyte germline bottleneck half and somatic mosaicism citation are strictly severed.
4. **`./roh-endogamy-lab` (`src/rohEndogamyLab.ts`, `N22-GEN-01` / `m88-s22-gen-roh-endogamy-ideogram`, `<= 420` LOC):**
   - Probability-conserving single-genome ROH length-spectrum deconvolution `(1 - F) * lambda_bg(N_e) + lambda_rec(m, n_anc)` over the `22` deCODE 2025 autosome maps (`3,537 cM`, `AUTOSOME_SEX_RECOMBINATION_MAPS`), Poisson deviance / `AIC` / segment-count `BIC` bottleneck-versus-mating-loop model comparison (`m >= 3`), personal-upload `m <= 5` bioethics hard lock, `5`-class (`1-2`, `2-4`, `4-8`, `8-16`, `>16 cM`) `F_ROH` breakdown, and 22-autosome ideogram segment summary grounded in Skourtanioti et al. (*Cell* 2025, `10.1016/j.cell.2025.07.013`), Wang et al. (*Nature* 2025, `10.1038/s41586-024-08418-5`), Silva et al. (*PLOS Comp. Biol.* 2024, `10.1371/journal.pcbi.1012566`), and Minn et al. (*J. Hum. Genet.* 2025, `10.1038/s10038-025-01331-3`).
5. **`./pca-missingness-lab` (`src/pcaMissingnessLab.ts`, `N23-GEN-01` / `m93-s23-gen-pca-missingness`, `<= 360` LOC):**
   - Zabel et al. (*BMC Genomics* 2025, `10.1186/s12864-025-11728-1`, `CC-BY-4.0`) Eqs. (5)/(10)/(15)/(22)-(24) SmartPCA missing-data projection covariance `Sigma_P = A_P diag(f_out * lambda_Q) A_P^T`, pseudohaploid variance inflation (`f_out = 1.86`), `68.27%`/`95%`/`99%` `chi^2_2` confidence ellipses, `8` AADR Table 1 benchmarks (`STR266b` through `I11710` of `540,247` SNPs), out-of-distribution warnings, and analytical without-replacement `D_eff` mode explicitly omitting the overshooting `(M - 1) / (M - P - 2)` Wishart factor (`isotropicHaarApproximation: true`).
6. **`./qpadm-fdr-ssl-auditor` (`src/qpadmFdrSslAuditor.ts`, `N23-GEN-02` / `m93-s23-gen-qpadm-fdr-ibd`, `<= 420` LOC):**
   - Flegontova et al. (*Genetics* 2025, `10.1093/genetics/iyaf047`, `CC-BY-4.0`) Eq. (1) rotating-screen `FDR` calibrator, Box 2 `max ST` distance and `min STS` angle spatial optimality evaluator, full `(1, -w)^T Sigma_block (1, -w)` covariance propagation with `knownDesignApproximation` and collinearity warnings, and Skeptic-corrected migration-then-drift 2D hexagonal stepping-stone lattice (SSL, `7` or `19` demes) coancestry recursion `F_{t+1} = (1 - u)^2 [F_mig + (1 / (2 N_e)) diag(1 - diag(F_mig))]` and exact `f_4` extraction.

## Modular CLI/MCP Routing and Verification Gates

- Extracted `bin/v320-cli.mjs` (`+6` CLI commands: `50 -> 56`) and `bin/v320-mcp.mjs` (`+6` MCP tools + `g25_*` aliases: `44 -> 50`) so `bin/g25-cli.mjs` and `bin/g25-mcp.mjs` remain comfortably within `scripts/check-bin-loc-ratchet.mjs` ceilings.
- Extended `src/licenseMeta.ts` (`42 -> 48` commercial-safe datasets while keeping `v2.2` lazy JS `<= 85,000 B`), `package.json` (`159 -> 171` exports), and `scripts/check-archaeogenetics.mjs` (`28 -> 34` zero-preprint zero-embargo citation tables).
- Verified via `tests/v320Modules.test.mjs`, full `npm run check:all`, `node --disallow-code-generation-from-strings`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
