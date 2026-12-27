---
title: Engine v4.1.0 Global Ancient DNA Expansion and Validated 3-Tier Site-Stratum Architecture
audience: both
last_reviewed: 2026-12-27
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.1.0: Global Ancient DNA Expansion and Validated 3-Tier Site-Stratum Anchors

## Goal

Expand certified zero-anomaly ancient DNA spatial anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`) on the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`) while preserving all `Q-01..Q-18` anti-anomaly invariants, leave-one-out (LOO) geodesic residual bounds, `0.000000` outlier KDE delta, and compact `.ohge v2` shard payload (`<= 2,200,000 B`).

## Key Engineering Changes

### 1. Backward-Compatible Validated `v4.1.0` Site-Stratum Pool Options (`src/siteStratumPool.ts`)

Preserves 100% default backward compatibility while introducing strictly bounded, fail-closed `CompileSiteStratumPoolsOptions`:

- `tier2MinSnps` and `tier3MinSnps` (fail-closed `RangeError` if `< 50,000`, aligning Tier 2 and Tier 3 to the `>= 50,000` 1240k SNP `alpha_lsq >= 0.990` standard while keeping strict contamination ceilings `<= 2.5%` / `<= 2.0%`).
- `tier2MaxPairwiseDistance25d` (bounded in `(0, 0.065]`, strictly below the `0.075` mixed-cemetery UPGMA cut).
- `maxNonPrehistoricC14SpanYears` and `tier23MaxNonPrehistoricC14SpanYears` (bounded in `(0, 1000]` to admit single-epoch contextual archaeological periods such as Iron Age Mustang/Manang, Bronze Age Mesopotamia, and Medieval Denmark without admitting wildly cross-epoch spans).
- `allowLegacyTrackATier3` (opt-in admission of segregated published legacy `basisCode = 1` burials into Tier 3 under identical `D_M^2`, cross-scope, `k = 5`, EB shrinkage, and LOO gates).
- `tier3LocalCorroborationD25` (bounded in `(0, 0.065]`, aligning peripheral regional sub-cluster corroboration with local geodesic concordance).
- `allowSparseCrossEpochReference` (multi-pass Tier 3 admission: sparse `< 3` Tier 1/2 cells draw temporally adjacent `|delta_epoch| <= 1` same-scope Tier 1/2 references strictly for concordance checks with zero cross-epoch EB coordinate shrinkage [`ebShrinkageAlpha = 1.0`]; Pass 2 re-evaluates against same-epoch `[cellActiveT12, admittedT3]`; Pass 3 permits distinct-site mutual corroboration `> max(maxSiteRadiusKm, tier3MinGapKm)` and `<= 600 km` with `d_25 <= 0.065` while strictly enforcing `tier3MinGapKm` and blocking dense-cell Mahalanobis echo-chambers).
- **Stage 5E Full 3-Tier LOO Convergence:** Extends post-admission same-epoch LOO geodesic `k = 5` verification across all three tiers (`T1 <= 0.40`, `T2 <= 0.110`, `T3 <= 0.075`, up to 8 convergence rounds), guaranteeing every active anchor in multi-anchor (`N >= 2`) partitions passes `scripts/check-spatial-coverage.mjs` with zero spikes (`3,596` LOO-audited anchors across all multi-anchor partitions; `9` anchors sit in single-anchor partitions).

### 2. Archive Metadata Rescue, Case-Sensitive Flag Cleanup, and Crossref-Verified Citations (`scripts/build-m89-site-averages.mjs`, `src/m89Citations.ts`)

- Clears `2,124` stale pre-`OpenPCA-25` legacy `isOutlier = true` flags on non-outlier-labeled burials using strictly case-sensitive outlier regex (`GENUINE_OUTLIER_LABEL_RE`) paired with case-insensitive migrant detection (`GENUINE_MIGRANT_LABEL_RE`) so genuine `OpenPCA-25` 25D statistical guards evaluate every clean burial on actual coordinates while capital-O place names (`Orkney`, `Oise`, `OkuziniCave`) stay clean and all labeled outliers, migrants, and quarantine contexts remain hard-quarantined (`0.000000` KDE delta).
- Refreshes stale radiocarbon `[cal14cMinCe, cal14cMaxCe]` intervals from authoritative `AADR v66.p1` / Poseidon `.janno` bounds whenever tighter and consistent with `dateMeanCe`.
- Adds Crossref HTTP-200 verified primary DOIs (`10.1038/s41598-022-26799-3` Changmai et al. 2022 Protohistoric Cambodia; `10.1038/s42003-022-04190-2` Scorrano et al. 2022 San Teodoro Sicily), expanding `src/m89Citations.ts` to **`440`** zero-orphan DOIs and ingesting `+3` net-new verified OpenPCA-25 named burials (`17,189` native OpenPCA-25 ancient burials; `21,167` total named ancient burials; `70,581` unique individuals).

## Before vs After Active Site-Stratum Anchor Counts

| Dimension | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | `v4.1.0` (3-Tier) | Gain vs `v4.0.0` |
|---|---:|---:|---:|---:|
| **Total Active Anchors** | **1,109** | **2,000** | **3,605** | **+80.3% (`1.80x`)** |
| Tier 1 (`n >= 3`) | 1,109 | 1,094 | 1,266 | +15.7% |
| Tier 2 (`n = 2`) | 0 | 462 | 678 | +46.8% |
| Tier 3 (`n = 1`) | 0 | 444 | 1,661 | +274.1% |
| Prehistoric | 185 | 381 | 669 | +75.6% |
| Copper / Bronze Age | 286 | 527 | 961 | +82.4% |
| Iron Age | 212 | 380 | 722 | +90.0% |
| Migration Period | 202 | 322 | 548 | +70.2% |
| Medieval | 167 | 297 | 549 | +84.8% |
| Early Modern | 57 | 93 | 156 | +67.7% |
| Europe | 712 | 1,207 | 2,230 | +84.8% |
| MENA | 107 | 181 | 280 | +54.7% |
| South Asia | 6 | 9 | 24 | +166.7% (`2.67x`) |
| East Asia | 161 | 341 | 610 | +78.9% |
| Southeast Asia | 24 | 34 | 56 | +64.7% |
| Africa (`sub_saharan_africa`) | 8 | 12 | 29 | +141.7% (`2.42x`) |
| Americas | 91 | 216 | 376 | +74.1% |

## Payload and Verification

- `shards/m89/`: `89` `.ohge v2` shards + `shared-dict.ohge` = **`1,408,187 B`** (`<= 2,200,000 B`, `48.15 B/row`), 25D quantization RMSE **`0.0000257 <= 0.00015`**, `29,246` total rows (`21,167` named burials + `3,605` active 3-Tier anchors [`3,130` native `OpenPCA-25` + `475` segregated Legacy G25] + `4,474` modern rows), `70,581` unique individuals, `440` zero-orphan DOIs, and `0 B` eager root FLJS.
- `scripts/check-spatial-coverage.mjs`: `ok = true`, `3,596` active anchors LOO-audited across all multi-anchor (`N >= 2`) partitions (`maxT1 = 0.3520 <= 0.42`, `maxT2 = 0.1031 <= 0.115`, `maxT3 = 0.0747 <= 0.080`), `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`.
- Full local gates: `npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`.
