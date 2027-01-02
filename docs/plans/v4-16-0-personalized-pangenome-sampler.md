---
title: "v4.16.0 K-Mer Likelihood Personalized Pangenome Haplotype Sampler & PanMixer Benchmark Auditor"
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# v4.16.0 K-Mer Likelihood Personalized Pangenome Haplotype Sampler & PanMixer Benchmark Auditor

## Objective

Ship a pure zero-dependency ES2022 personalized pangenome haplotype sampler and synthetic/benchmark `PanMixer` privacy-vs-utility Pareto auditor under strictly lazy dual subpaths `./personalized-pangenome-sampler` and `./personalizedPangenomeSampler` (`0 B` eager root FLJS, G25-free transitive closure, `<= 420` LOC, zero COEP/WASM, `+0` `bin/` LOC via `src/toolRegistryV5.ts`).

## Design Summary

- **Module:** `src/personalizedPangenomeSampler.ts` (`412 <= 420` LOC, `0` Node/DOM/network imports, `0` G25/cohort imports).
- **Overflow-Safe `BigInt` Canonical `k`-mers:** `canonicalKmerId` and `extractCanonicalKmers` encode `k in [1, 31]` strictly in `BigInt` (`62`-bit mask, reverse-complement invariant, zero signed 32-bit `<<` overflow).
- **Exact `O(B * H^2)` Diploid Mosaic Viterbi (`decodeDiploidMosaicViterbi`):** Strictly capped at `K = 2, H <= 64, B <= 256` with differential per-block Poisson and Negative-Binomial (Lanczos log-gamma) emission scoring and factored `0`/`1`/`2`-switch DP transitions.
- **Iterative Greedy Sub-Panel Sampler (`samplePersonalizedSubpanel`):** General `K in [2, 32], H <= 512, B <= 256` single-track `O(B * H)` marginal log-likelihood minus block-switch and irrelevant-variant penalty selection returning full `kCurve` recall, `irrelevantVariantFalsePathRate`, and `optimalK`.
- **PanMixer Privacy-vs-Utility Pareto Auditor (`auditPanMixerPrivacy`):** Strictly requires `syntheticOrBenchmarkPanelsOnly: true` and attaches `NON_CLINICAL_FDA_POLICY_NOTICE` plus non-DP/non-clinical benchmark disclaimer; computes `singletonKmerFraction`, `meanBlockShannonEntropy`, `membershipInferenceAdvantageBound`, and `utilityCoverageRetention` across switch-obfuscation budgets without introducing bystander singletons.
- **CLI/MCP & Provenance:** Registered strictly inside `src/toolRegistryV5.ts` (`+0` `bin/` LOC; `63` CLI commands, `57` MCP tools); `2` Crossref-verified DOIs (`10.1038/s41592-024-02407-2`, `10.1038/s41467-026-77591-0`) enrolled in `src/licenseMeta.ts` (`55` datasets, `v2.2` lazy JS `84,871 <= 85,000 B`) and `scripts/check-archaeogenetics.mjs` (`42` tables).

## Verification

- `tests/personalizedPangenomeSampler.test.mjs` (`7` tests) verifies `k = 31` `BigInt` canonical invariance/non-collision, `100%` planted diploid mosaic Viterbi recovery under Poisson & NB (`H > 64` rejected, small-`dispersionR` guard, & brute-force oracle parity), greedy `irrelevantVariantFalsePathRate` monotonicity, PanMixer Pareto monotonicity (heterogeneous lengths, bystander fallback, & zero-singleton fast-exit) & `syntheticOrBenchmarkPanelsOnly: true` guard, CLI/MCP 4-mode dispatch, `<= 420` LOC, `0 B` FLJS, and `v2.2 <= 85 KB`.
- Full validation through `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
