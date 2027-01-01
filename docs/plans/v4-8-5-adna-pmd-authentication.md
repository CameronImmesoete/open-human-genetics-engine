---
title: Release v4.8.5 Ancient DNA Post-Mortem Deamination Authentication and Contamination Estimation
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.8.5: Ancient DNA Post-Mortem Deamination Authentication and Contamination Estimation

## Goal

Ship `src/adnaPmdAuthentication.ts` (`m94-s24-gen-adna-pmd-authentication`, strictly lazy G25-free `./adna-pmd-authentication` and `./adnaPmdAuthentication` subpaths, `<= 450` LOC, `0 B` eager root FLJS, zero runtime dependencies, zero shard/corpus edits) delivering pure zero-dependency TypeScript ancient DNA authentication and contamination estimation across library, CLI (`adna-pmd-authentication`, `59` commands), and STDIO MCP (`ohge_adna_pmd_authentication` + `g25_adna_pmd_authentication` alias, `53` tools).

## Design

1. **Briggs et al. (2007, PNAS) 4-Parameter Post-Mortem Deamination MLE (`briggsDeaminationRate`, `fitBriggsDeaminationModel`):**
   - Models 5' C->T and 3' G->A terminal overhang deamination (`deltaS`), interior double-stranded deamination (`deltaD`), geometric overhang decay (`lambda`), and nick-translation asymmetry (`nu`) with explicit sequencing-error baseline `seqError`.
   - Fits exact binomial MLE via deterministic coarse multi-start + coordinate golden-section refinement, computes null-model LRT, AIC, BIC, fit RMSE, and library-treatment diagnostic (`non_udg`, `udg_half`, `udg_full_or_modern`, `inconclusive`).
2. **Skoglund et al. (2014, PNAS) Per-Read PMDS Authenticity Scorer (`scoreReadPmds`, `scoreReadsPmdsBatch`):**
   - Computes exact per-read log-likelihood ratio `PMDS = sum ln[P(obs | ancient, Briggs) / P(obs | modern, poly + seq_err)]` with per-base Phred quality conversion (`10^(-Q/10)`) and batch mean/median/passing-fraction summary.
3. **Male Hemizygous X-Chromosome & mtDNA Consensus Contamination MLE (`estimateDiscordanceContamination`, `authenticateAncientSample`):**
   - Computes exact constrained contamination MLE `c_hat in [0, 1]` from discordant read counts under `p_disc(c) = eps + c * q_alt * (1 - 2 * eps)` alongside exact 95% Wilson score CIs and 95% profile-likelihood ratio CIs (`chi2_{1,0.95}`), marking diploid female X tests `NOT_APPLICABLE`.
   - Combines Briggs PMD, Skoglund PMDS, and X/mtDNA contamination bounds into a fail-closed `PASS`/`WARN`/`FAIL` verdict respecting `non_udg`, `udg_half`, and `udg_full` library treatments.
4. **Citations & Hygiene:**
   - All 5 primary citations (`10.1073/pnas.0704665104`, `10.1073/pnas.1318934111`, `10.1126/science.1211177`, `10.1186/s12859-014-0356-4`, `10.1186/s13059-015-0776-0`) are registered in `ADNA_PMD_AUTH_CITATIONS` and scanned by `scripts/check-archaeogenetics.mjs` (`37`-table zero-preprint DOI gate).

## Verification

- `tests/adnaPmdAuthentication.test.mjs` (`6` tests across `4` suites covering `0 B` FLJS, `<= 450` LOC cap, `180` exports, G25-free closure, Briggs synthetic parameter recovery & UDG diagnostics, analytical Skoglund PMDS parity, Wilson + profile-likelihood CI deviance verification, male/female & UDG verdict matrix, and CLI/MCP 4-mode dispatch).
- Full local gates: `npm run check:pre-crs`, `npm run check:all` (`38` test files, `500` tests), and `gitleaks protect --staged --no-banner`.
