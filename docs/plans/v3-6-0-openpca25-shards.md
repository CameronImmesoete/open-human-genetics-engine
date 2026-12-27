---
title: Engine v3.6.0 Sovereign OpenPCA-25 Basis and Site-Stratum M89 Shards
audience: both
last_reviewed: 2026-12-26
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v3.6.0: Sovereign Apache-2.0 OpenPCA-25 Basis and Dense M89 `.ohge v2` Site-Stratum Shards

## Goal

Eliminate third-party closed coordinate lock-in on the M89 ancient DNA atlas by constructing a deterministic, Apache-2.0 clean-room 25-dimensional archaeogenetic coordinate basis (`OpenPCA-25`, `openpca25_1kgp_hgdp_sgdp_v1`, `basisCode = 3`), projecting all open `>= 30,000`-SNP AADR `v66.p1` and Poseidon Community/Minotaur burials into native `OpenPCA-25`, and compiling clean, named-burial-backed `n >= 3` site-stratum Kriging/KDE map anchors (`SitePool_*`, `excludeFromKde = false`) with zero basis mixing and zero weakened quality gates.

## Architecture and Empirical Results

### 1. Sovereign Apache-2.0 `OpenPCA-25` Basis (`scripts/build-openpca25-basis.py`)

- Pure Python 3.12 + NumPy/SciPy PLINK 1.9 binary (`.bed`/`.bim`/`.fam`, both `ACGT` and numeric `1234` allele coding) and EIGENSTRAT (`.geno`/`.snp`/`.ind`) reader with zero external binary dependencies.
- Reference panel (`openpca25_1kgp_hgdp_sgdp_v1`): unrestricted modern diploid WGS from `1000 Genomes` + `HGDP` + `SGDP` (`2,426` stratified candidates capped at `<= 40`/population across `210` populations, `179` relatives removed by vectorized KING kinship `phi < 0.0884` -> **`2,247` unrelated diploid individuals across `209` global populations**).
- Autosomal biallelic `1240K` SNP QC (`MAF >= 0.01`, missingness `<= 2%`) yielded `974,691` SNPs; per-chromosome sliding-window LD pruning (`window=200`, `step=25`, `r^2 <= 0.2`) yielded **`M = 250,856`** basis SNPs.
- Exact double-precision Gram SVD (`K = 25`, `traceG = 2454.40685867`, full-trace `unit_sum_rms_normalized` scaling matching `src/openBasisPane.ts`):
  - Orthonormality error `||V^T V - I_25||_max = 1.33e-14`
  - Reference max coordinate `|x| = 1.5229 <= 3.2767` (`.ohge v2` bound)
  - Empirical 50k-SNP `lsqproject` recovery slope `alpha_50k = 1.0009`
  - Natural Wright's `F_ST` Euclidean scale parity: mean L2 norm `0.2819` (`1.035x` legacy G25 `0.2723`)
  - Immutable `paneBasisSha256`: `13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`

### 2. Full Open Archive Projection (`scripts/project-openpca25-archives.py`)

- Projected `33,161` QC-passing records (`25,064` ancient, `8,097` modern; `458` low-alpha `< 0.985` dropped by Wiener shrinkmode) across `64` open Poseidon archives (`AADR_v66_p1_1240K`, `22` Minotaur Archive packages, and `41` Community Archive packages including `1000G`, `HGDP`, `SGDP`, all 2024-2026 mega-cohorts, and 11 pre-2024 cohorts) using vectorized `lsqproject` + `shrinkmode`.
- Enforced strict male-only chrX contamination (`ANGSD`/`hapCon` ignored on diploid females) and statistically honest 95%-CI bounds so wide low-read intervals containing `0%` do not falsely reject clean `Pass` skeletons.
- Matched and projected **`16,951`** ancient named burials + **`429`** modern population centroids into native `OpenPCA-25` (`basisCode = 3`), with **`0`** stranded QC-passing (`>= 30,000`-SNP, `alpha_lsq >= 0.985`) AADR archive burials (`932` low-SNP `< 30,000` + `238` low-alpha `< 0.985` + `169` non-AADR rows withheld from coordinates per `Q-12`).

### 3. Clean `n >= 3` Site-Stratum Anchors & `.ohge v2` Shards (`scripts/build-m89-site-averages.mjs`)

- Compiled clean `n >= 3` site-stratum anchors via `src/siteStratumPool.ts` enforcing all quality gates (`>= 50k` Tier-1 SNPs, `<= 3.0%` contamination, verified C14 span `<= 500 yr`, direct-edge 1st/2nd-degree kinship pruning, complete-linkage `<= 10 km` / `<= 200 yr` partitioning, culture + `d_25 = 0.075` mixed-cemetery split, iterative `> 2.5 MAD` local trim with `0.004` floor, Ledoit-Wolf regional Mahalanobis `D_M^2 > 29.59` + cross-scope margin guard, hard `effectiveN >= 3.0`, Empirical Bayes weight `effectiveN / (effectiveN + 5.0)`).
- Strict basis segregation (`m11-7` Gate 0): `track_b` (`basisCode = 3`, `open_pane_25d`) holds native `OpenPCA-25` burials + **`959`** native `OpenPCA-25` `SitePool_*` anchors; `track_a` (`basisCode = 1`, `official_g25_25d`) holds residual non-archive 2025-2026 legacy Track A burials + **`150`** segregated `SitePool_*` anchors, totaling **`1,109`** clean active `n >= 3` ancient site-stratum anchors (`prehistoric: 185`, `copper_bronze: 286`, `iron_age: 212`, `migration: 202`, `medieval: 167`, `early_modern: 57`).
- Note on unfiltered spatial ceiling vs QC-passing anchors: the prior `--dry-run` placeholder `zeroVec25` simulation reported `1,451` spatial groups because zero-vector inputs incur zero `< 50k` SNP exclusions (`1,525` low-SNP burials), zero `> 2.5 MAD` 25D straggler trims (`737` burials), zero direct-edge kinship prunings, zero contamination exclusions, and zero regional Mahalanobis quarantines. Enforcing all quality gates honestly without weakening any threshold yields `1,109` verified anchors (`+20.0%` over `v3.5.0` Track A's `925`; Medieval `+36.9%`, Iron Age `+36.5%`; `1.74x` over legacy M64's `639`).
- Packed into `89` `.ohge v2` shards + `shared-dict.ohge` = **`1,231,993 B`** (`<= 1,650,000 B`, `46.28 B/row`, 25D quantization RMSE **`0.0000251 <= 0.00015`**, `26,621` total rows covering `70,452` unique individuals with zero double-counting, `438` zero-orphan DOIs, exact `0.000000` isolated/outlier KDE delta, and `0 B` eager root FLJS).

## Verification

- `npm run check:all` (all 9 chained gates)
- `npm run check:spatial-coverage`
- `python scripts/build-openpca25-basis.py --self-test`
- `python scripts/project-openpca25-archives.py --self-test`
- `gitleaks protect --staged --no-banner`
