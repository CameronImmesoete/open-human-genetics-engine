---
title: Release v4.12.0 Reference-Free EM Genome Polarization (diem) and Exact SFS Misidentification Auditor
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.12.0: Reference-Free EM Genome Polarization (`diem`) and Exact SFS Misidentification Auditor

## Objective

Ship a strictly lazy, G25-free, zero-dependency pure-ES2022 TypeScript module (`src/diemGenomePolarization.ts`, `410 <= 420` LOC, exported via `./diem-genome-polarization` and `./diemGenomePolarization`) paired with the shared pure-TS Studio 45 Wave 1 CLI/MCP registry (`src/toolRegistryV5.ts`, `+0` LOC in `bin/`).

## Algorithmic Scope and Explicit Excisions

1. **Reference-Free EM Genome Polarization (`polarizeGenomeDiem`):**
   - Clean-room Apache-2.0 implementation of Setter, Lohse & Baird (2026, `10.1093/g3journal/jkag140`) over unpolarized biallelic dosage matrices (`0`, `1`, `2`, `-1`/`null`, bounded `N <= 256`, `L <= 4,096`, `maxIter <= 200`, `tol >= 1e-12`).
   - Symmetric `Beta(alphaPrior, alphaPrior)` Laplace/Dirichlet pseudocount smoothing (`alphaPrior > 0`) eliminates `log(0)` singularities on sparse pseudo-haploid ancient DNA matrices.
   - Explicit per-individual ploidy vector (`1` pseudo-haploid vs `2` diploid, rejecting heterozygote calls on `ploidy = 1`).
   - Marker-sign-flip-invariant initialization and closed-form EM M-step guaranteeing strictly non-decreasing log-posterior ascent (`L^(t+1) >= L^(t) - 1e-12`) plus deterministic canonical `{0 <-> 1}` orientation anchoring (`hybridIndex[anchor] <= 0.5`).
   - Emits per-marker polarity, posterior flip probability, Diagnostic Index (`DI_j`), log-likelihood ratio support (`S_j`), sorted individual hybrid indices, and polarized chromosome-painting tracks.
2. **Exact Ancestral-Misidentification (`epsilon`) Unfolded-SFS Linear Inversion (`applyAncestralMisidentification`, `invertMisidentifiedSfs`):**
   - Clean-room Apache-2.0 analytical forward operator `M(eps)` and exact inverse `M(eps)^(-1)` grounded in `10.1093/molbev/msae070` with spectral condition number `kappa = 1 / (1 - 2*eps)`, high-frequency derived-tail false-positive fraction, mass-conserving non-negative projection `sfsTrueNonNegative`, and `illConditionedWarning` whenever `eps >= 0.25` or any raw inverted bin `< -1e-12`.
   - **Explicit Excision:** Gamma-DFE (`S_d`, `b`) and McDonald-Kreitman adaptive `alpha` fitting are strictly omitted (`gammaDfeAndMkAlphaExcised: true`).
3. **Zero-`bin/`-Growth Shared Registry (`src/toolRegistryV5.ts`):**
   - Hooked into `src/agent/{cli,mcp}FrontierRouter.ts`, registering CLI `diem-genome-polarization` (`60` commands) and MCP `ohge_diem_genome_polarization` / `g25_diem_genome_polarization` (`54` tools) at **`+0` `bin/` LOC** (`9,152 / 12,000` unchanged).

## Verification

- `tests/diemGenomePolarization.test.mjs` (`6` tests; `40` test files / `514` total tests): `100%` polarity recovery on randomly flipped 2-barrier admixed cohorts, monotonic EM trace, sparse `40%`-missing pseudo-haploid stability, `< 1e-10` exact SFS inversion for `eps in [0, 0.25)`, `eps = 0.30` ill-conditioned warning and mass-conserving projection, `0 B` eager root FLJS, G25-free closure, `v2.2` lazy JS `<= 85,000 B`, `51` `licenseMeta` entries, `38` zero-preprint DOI tables, and CLI/MCP fail-closed dispatch.
- Full local gates: `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
