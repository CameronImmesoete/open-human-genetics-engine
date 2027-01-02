---
title: "v4.20.0 Bamdam Post-Mapping LCA K-Mer Duplicity, Lander-Waterman Breadth, & ANI Reference-Divergence aDNA Damage Authenticator"
audience: both
last_reviewed: 2027-01-02
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.20.0 Ancient Metagenomic Post-Mapping Authentication & Divergence-Adjusted Damage QC

## Objective

Ship a strictly lazy, zero-dependency, G25-free, zero-COEP/WASM pure synchronous ES2022 ancient metagenomics post-mapping authentication module under dual subpaths `./adna-metagenomic-auth` and `./adnaMetagenomicAuth` (`0 B` eager root FLJS, `+0 B` in `v2.2`, `<= 420` LOC, `+0` `bin/` LOC via `src/toolRegistryV5.ts`).

## Design Summary

- **Module:** `src/adnaMetagenomicAuth.ts` (`<= 420` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports).
- **Bamdam LCA K-Mer Duplicity (`scoreBamdamKmerDuplicity`, De Sanctis et al. 2025 `10.1186/s13059-025-03879-x`):** Computes exact k-mer duplicity (`totalKmers / uniqueKmers >= 1.0`), unique k-mer fraction, effective independent reads, and stacking ratio with configurable `PASS`/`WARN`/`FAIL` thresholds to expose conserved-region or PCR-duplicate stacking.
- **`expm1`-Stabilized Lander-Waterman Breadth Uniformity (`scoreLanderWatermanBreadth`):** Computes expected uniform breadth `1 - exp(-lambda)` via `-Math.expm1(-lambda)` (preserving 53-bit IEEE-754 precision at ultra-low `1e-8` ancient metagenomic depths), `log1p`-stabilized implied uniform depth, breadth ratio, and physical `coveredBasesBp <= alignedBasesBp` guards.
- **ANI Reference-Divergence Background Subtraction (`authenticateDivergenceAdjustedDamage`, Guinet et al. 2026 `10.1128/msystems.00951-26`):** Computes K80 analytical transition background `d * kappa / (kappa + 2)` from ANI divergence `d = (100 - ANI) / 100`, combines conservatively with optional interior C->T / G->A baselines, deconvolves net excess terminal damage `(p - b) / (1 - b)`, computes exact score / two-proportion z-scores and 95% Wilson intervals, and flags `divergenceConfounded` when ANI divergence alone erases naive terminal damage on divergent modern references.
- **Fail-Closed Integrated Taxon Authentication (`authenticateMetagenomicTaxon`):** Combines k-mer duplicity, breadth uniformity, and ANI-adjusted terminal damage fail-closed (`FAIL` on any failed pillar).
- **CLI/MCP & Provenance:** Registered strictly inside `src/toolRegistryV5.ts` (`+0` `bin/` LOC; `66` CLI commands, `60` MCP tools); `2` Crossref-verified DOIs (`10.1186/s13059-025-03879-x`, `10.1128/msystems.00951-26`) enrolled in `scripts/check-archaeogenetics.mjs` (`46` zero-preprint DOI tables); `src/licenseMeta.ts` untouched (`+0 B` `v2.2` at `84,920 <= 85,000 B`, `56` datasets); `198` subpath exports.

## Verification

- `tests/adnaMetagenomicAuth.test.mjs` (`6` tests) verifies Bamdam k-mer duplicity bounds and stacking rejection, `expm1` precision at `lambda = 1e-8` and conserved-island breadth collapse, Guinet (2026) divergent modern false-positive rejection (`ANI = 84%`), UDG treatment handling, integrated fail-closed verdicts, 5-mode CLI & STDIO MCP dispatch, `<= 420` LOC, `0 B` FLJS, `+0 B` `v2.2`, and `+0` `bin/` LOC.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
