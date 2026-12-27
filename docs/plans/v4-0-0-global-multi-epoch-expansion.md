---
title: Engine v4.0.0 Global Multi-Epoch Ancient DNA Expansion and 3-Tier Site-Stratum Architecture
audience: both
last_reviewed: 2026-12-27
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.0.0: Global Multi-Epoch Ancient DNA Expansion and 3-Tier Site-Stratum Anchors

## Goal

Expand global ancient DNA spatial anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`) on top of the frozen Sovereign Apache-2.0 `OpenPCA-25` coordinate basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`) while preserving strict zero-anomaly anti-bullseye guarantees and `<= 2,200,000 B` `.ohge v2` shard payload.

## Architecture and Empirical Results

### 1. Full 238-Archive OpenPCA-25 Projection

- Harvested and projected all `238` open Poseidon archive packages (`AADR_v66_p1_1240K`, all `22` Minotaur Archive packages, and all `215` Community Archive packages including `2020_Margaryan_Viking`, `2021_Papac_CentralEurope`, `2021_PattersonNature`, `2022_Gretzinger_AngloSaxons`, `2019_Narasimhan_centralSouthAsia`, `2019_Antonio_AncientRome`, `2020_AgranatTamir_LevantBA`, `2020_Nakatsuka_Andes`, and `2020_Fernandes_Caribbean`) onto the immutable `OpenPCA-25` basis via vectorized `lsqproject` + `shrinkmode` (`43,452` total projected records: `31,715` ancient, `11,737` modern).
- Upgraded **`17,186`** ancient named burials (including **`+126`** net-new verified archive-ledger burials) and **`637`** modern population centroids (up from `429` in `v3.6.0`) to native `OpenPCA-25` (`basisCode = 3`, `open_pane_25d`), with zero basis mixing against segregated legacy `official_g25_25d` (`basisCode = 1`).

### 2. Zero-Anomaly 3-Tier Site-Stratum Anchor Hierarchy (`src/siteStratumPool.ts`)

Replaces the blunt `n >= 3` cliff with a statistically calibrated 3-tier Empirical Bayes hierarchy (`Q-01..Q-18`):

- **Tier 1 (`tier1_site_pool`, `SitePool_T1_*`, `1,094` active anchors):** `n >= 3` unrelated sites (`>= 50k` SNPs, `alpha_lsq >= 0.990`, contamination `<= 3.0%`, C14 span `<= 500 yr`, direct-edge kinship MIS pruned, `<= 10 km` complete-linkage spatial & `<= 200 yr` DP temporal partition, `d_25 = 0.075` UPGMA mixed-cemetery split, iterative `> 2.5 MAD` local trim with `0.004` floor, Ledoit-Wolf MCD regional Mahalanobis `D_M^2 <= 29.59` with symmetric local corroboration + cross-scope margin `>= -0.025`). Weight `w = n_eff / (n_eff + 3.0)`.
- **Tier 2 (`tier2_concordant_pair`, `SitePool_T2_*`, `462` active anchors):** `n = 2` concordant unrelated local pairs (both `>= 100k` SNPs or curated legacy pair, contamination `<= 2.5%`, C14 span `<= 400 yr`, pairwise `d_25 <= 0.045`, regional Mahalanobis `D_M^2 <= 22.0` with local corroboration + same-epoch `k = 5` geodesic neighbor concordance + cross-scope margin `>= -0.025`). Weight `w = 2.0 / (2.0 + 5.0)`.
- **Tier 3 (`tier3_regional_concordant_fill`, `SitePool_T3_*`, `444` active anchors):** `n = 1` high-coverage (`>= 200k` SNPs, contamination `<= 2.0%`, C14 span `<= 400 yr`, zero outlier/migrant/enclave flags) gap-fill sites strictly `> 60 km` from every active Tier 1/2 AND already-admitted Tier 3 anchor in the same `(epoch, worldScope)` cell, requiring `>= 2` certified same-epoch Tier 1/2 regional reference anchors (zero cross-epoch shrinkage), passing `D_M^2 <= 18.0` (with tight local corroboration `<= 0.045`), same-epoch `k = 5` geodesic neighbor concordance (`d_25 <= min(0.070, 2.2 * sigma_k5)`), cross-scope margin `>= -0.025`, Empirical Bayes shrinkage (`alpha = 0.65`) toward same-epoch `mu_k5`, and post-admission LOO geodesic consistency (`<= 0.075`). Weight `w = 1.0 / (1.0 + 7.0)`.
- **Quarantine Rule (`Q-18`, `quarantined_traveler`):** All flagged outliers, migrants (including CamelCase `*Migrant` tags), enclaves, hospital/battlefield/invading-army/war-bog deposits (`NapoleonArmy`, `StJohnsHospital`, `Alken Enge` / `BogWar`), and discordant candidates stay in the clickable named-burial layer with `excludeFromKde = true` and proven IEEE-754 `0.000000` Kriging/KDE delta.

### 3. Before vs After Active Site-Stratum Anchor Counts

| Dimension | `v3.5.0` Track A | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | Gain vs `v3.6.0` |
|---|---:|---:|---:|---:|
| **Total Active Anchors** | **925** | **1,109** | **2,000** | **+80.3% (`2.16x` vs `v3.5.0`)** |
| Prehistoric | 164 | 185 | 381 | +105.9% (`2.06x`) |
| Copper / Bronze Age | 243 | 286 | 527 | +84.3% (`1.84x`) |
| Iron Age | 155 | 212 | 380 | +79.2% (`1.79x`) |
| Migration Period | 190 | 202 | 322 | +59.4% (`1.59x`) |
| Medieval | 122 | 167 | 297 | +77.8% (`1.78x`) |
| Early Modern | 51 | 57 | 93 | +63.2% (`1.63x`) |
| Europe | - | 712 | 1,207 | +69.5% (`1.70x`) |
| MENA | - | 107 | 181 | +69.2% (`1.69x`) |
| South Asia | - | 6 | 9 | +50.0% (`1.50x`) |
| East Asia | - | 161 | 341 | +111.8% (`2.12x`) |
| Southeast Asia | - | 24 | 34 | +41.7% (`1.42x`) |
| Africa (`sub_saharan_africa`) | - | 8 | 12 | +50.0% (`1.50x`) |
| Americas | - | 91 | 216 | +137.4% (`2.37x`) |

### 4. `.ohge v2` Payload & Permanent Geodesic Anti-Anomaly CI Gate

- `shards/m89/`: `89` `.ohge v2` shards + `shared-dict.ohge` = **`1,304,462 B`** (`<= 2,200,000 B`, `47.20 B/row`), 25D quantization RMSE **`0.0000255 <= 0.00015`**, `27,638` total rows (`21,164` named burials + `2,000` active 3-Tier anchors [`1,094` T1 / `462` T2 / `444` T3; `1,797` OpenPCA-25 + `203` Legacy G25] + `4,474` modern rows), `70,578` unique individuals with zero double-counting, `438` zero-orphan DOIs, and `0 B` eager root FLJS.
- `scripts/check-spatial-coverage.mjs`: Audits all `42` `(epoch x worldScope)` cells with leave-one-out (LOO) geodesic `k = 5` residual checks across all `N >= 2` partitions (`1,992` active anchors audited: `maxT1 = 0.2798`, `maxT2 = 0.1028`, `maxT3 = 0.0746`), verified non-preprint DOI checks on every anchor, monotonic `sigma_K` fade, and exact `0.000000` quarantined-traveler KDE delta.

## Verification

- `npm run check:all` (all 9 chained gates)
- `npm run check:spatial-coverage`
- `python scripts/build-openpca25-basis.py --self-test`
- `python scripts/project-openpca25-archives.py --self-test`
- `gitleaks protect --staged --no-banner`
