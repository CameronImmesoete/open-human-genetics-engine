---
title: Engine v4.6.0 Global Map Resolution and Ancient DNA Expansion
audience: both
last_reviewed: 2026-12-29
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.6.0: Global Map Resolution and Ancient DNA Expansion

## Goal

Deliver two paired upgrades on top of `v4.5.0`:

1. **Global Map Grid Resolution Upgrade (`region === 'world'` across all 8 map solvers):** Upgrade default global (`region === 'world'`) solver grid resolutions by `3.9x` to `8.5x` pixels while preserving exact regional defaults (`europe`, `mena`, etc.) for zero regional pixel regression and preserving explicit caller `gridSize` overrides. Export `DEFAULT_GLOBAL_KRIGING_GRID_SIZE` and eliminate redundant land-mask rasterization in `src/advancedMaps.ts` by sharing `getCachedLandMaskForEpoch`.
2. **Zero-Embargo OpenPCA-25 Ancient DNA Expansion and Pooled-Coverage Stratum Rescue:** Stream and project Jakobsson et al. (2025) *Nature* (`10.1038/s41586-025-09811-4`, `Zenodo 17295109`, `CC-BY-4.0`, Southern Africa, `230,288` aligned basis SNPs), project `1,632` previously unprojected `15k-30k` SNP and low-alpha ancient burials across `241` open archives onto the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`13dda0ec...`, zero basis drift), calibrate `265` undated `.janno` radiocarbon measurements via `IntCal20`/`SHCal20` (`src/radiocarbonReservoirBayes.ts`), expand `RECOVERED_VERIFIED_SITES` from `74` to `108` border-verified sites, implement opt-in principled multi-burial pooled-coverage rescue (`allowPooledLowCoverageTier1` in `src/siteStratumPool.ts`), enforce exact `aadr-archive`-scoped embargoed-library blocking (`0` embargoed `10.1038/s41586-026-10358-1` genotypes), and add a SHA-pinned Apache-2.0 `.github/workflows/ci.yml`.

## Key Engineering Changes

### 1. High-Resolution Global (`region === 'world'`) Map Solver Grids

| Solver Module | Previous `world` Default | `v4.6.0` `world` Default | Pixel Gain | Regional Default Preserved |
|---|---:|---:|---:|---:|
| `src/kriging.ts` | `216x136` | `480x240` (`DEFAULT_GLOBAL_KRIGING_GRID_SIZE`) | `3.92x` | `216x136` |
| `src/territories.ts` | `200x120` | `440x220` | `4.03x` | `168x108` |
| `src/advancedMaps.ts` (RGB / Hybrid / Predominant) | `200x120` | `440x220` | `4.03x` | `144x92` |
| `src/advancedMaps.ts` (Multi-Epoch Atlas) | `120x76` | `320x160` | `5.61x` | `120x76` |
| `src/haplogroups.ts` | `168x108` | `400x200` | `4.41x` | `168x108` |
| `src/traitMaps.ts` | `168x108` | `400x200` | `4.41x` | `168x108` |
| `src/migration.ts` | `140x90` | `360x180` | `5.14x` | `140x90` |
| `src/mtdna.ts` (Freq / Diversity / Sex-Biased) | `120x72` / `100x60` | `320x160` | `5.93x-8.53x` | `64x44` / `56x38` |
| `src/prehistoricAtlas.ts` | `144x72` (`sigma 480`, `decluster 1.2`) | `360x180` (`sigma 420`, `decluster 0.9`) | `6.25x` | `96x64` (`eurasia 120x72`) |

### 2. Principled Multi-Burial Pooled-Coverage Stratum Rescue (`src/siteStratumPool.ts`)

- Adds strictly opt-in, default-off `allowPooledLowCoverageTier1` (plus range-validated `pooledLowCovMinBurialSnps = 15,000`, `pooledLowCovMinSumSnps = 60,000`, `pooledLowCovMaxMad25d = 0.012`, `pooledLowCovMaxMedDist25d = 0.045`, and `pooledLowCovMinAlphaLsq = 0.94`).
- Sub-30k burials never enter Tier-2 pairs or Tier-3 single-burial gap fill; Pass 3 admits a `tier1_site_pool` anchor strictly when `n >= 3` unrelated, contamination-clean (`<= 3.0%`), same-site (`<= 1.0 km`), same-century (`<= 100 yr`) burials achieve pooled `sum(snpCount) >= 60,000`, radial centroid distance `medD <= 0.045`, dispersion `MAD <= 0.012`, and pass Stage 5A/5B/5E leave-one-out geodesic `k = 5` verification with `0.000000` quarantined-traveler KDE delta.
- Allows `allowTier3SubStratumSplit` to resolve `> 100 yr`-separated non-Tier-2 pairs (`minSplitClusterLen = 2`) while preserving 100% of unsplit Tier-1 pools and Tier-2 pairs.

### 3. Zero-Embargo OpenPCA-25 Harvest and Rebuilt M89 `.ohge v2` Atlas (`shards/m89/`)

- Streams Jakobsson et al. (2025) *Nature* (`10.1038/s41586-025-09811-4`, `Zenodo 17295109`, `CC-BY-4.0`, Southern Africa, `230,288` aligned basis SNPs), projects `1,632` `15k-30k` / low-alpha burials across `241` archives, calibrates `265` undated `.janno` C14 burials with `IntCal20`/`SHCal20`, expands `RECOVERED_VERIFIED_SITES` to `108` border-verified sites, expands `PACKAGE_VERIFIED_DOI` to `47` verified packages, and enforces exact `aadr-archive`-scoped `blockedSampleIds` purging `76` genuinely embargoed `10.1038/s41586-026-10358-1` libraries without collaterally blocking independent published 2014-2025 Poseidon libraries.
- Rebuilds `86` `.ohge v2` shards + `shared-dict.ohge` (`1,501,718 B <= 2,600,000 B`, `48.99 B/row`, 25D RMSE `0.0000260 <= 0.00015`): **`30,656`** total rows (`21,426` named ancient burials [**`18,317`** native `OpenPCA-25`, **`+787`**] + **`4,756`** active zero-embargo 3-Tier site-stratum anchors [`1,351` T1 / `813` T2 / `2,592` T3; `4,219` native `OpenPCA-25` + `537` Legacy G25] + `4,474` modern rows [**`700`** native `OpenPCA-25`, **`+11`**]), **`70,840`** unique individuals with zero double-counting, **`443`** zero-orphan live Crossref HTTP-200 DOIs, **`4,747`** LOO-audited anchors, exact **`0.000000`** KDE delta, and **`0 B`** eager root FLJS.

## Before vs After Active 3-Tier Ancient Anchors

| Dimension | `v4.5.0` | `v4.6.0` | Delta |
|---|---:|---:|---:|
| **Active 3-Tier Ancient Anchors** | **4,789** | **4,756** | **-33 (after purging embargoed/preprint libraries & Q-06 kin splits)** |
| Native `OpenPCA-25` Ancient Burials | 17,530 | 18,317 | +787 (+4.5%) |
| Native `OpenPCA-25` Active Anchors | 4,248 | 4,219 | -29 |
| Native `OpenPCA-25` Modern Rows | 689 | 700 | +11 |
| Total Rows / Unique Individuals | 30,631 / 70,782 | 30,656 / 70,840 | +25 / +58 |
| Prehistoric / Copper-Bronze / Iron Age | 929 / 1,306 / 923 | 919 / 1,294 / 920 | -10 / -12 / -3 |
| Migration / Medieval / Early Modern | 699 / 721 / 211 | 695 / 718 / 210 | -4 / -3 / -1 |
| Europe / MENA / South Asia / East Asia | 2,874 / 400 / 38 / 799 | 2,857 / 395 / 37 / 793 | -17 / -5 / -1 / -6 |
| SE Asia / Africa / Americas | 103 / 67 / 508 | 101 / 67 / 506 | -2 / 0 / -2 |
| `.ohge v2` Shard Payload (`<= 2,600,000 B`) | 1,475,604 B (88 shards) | 1,501,718 B (86 shards) | +26,114 B |

## Remaining Physical Ceiling

The global Allen Ancient DNA Resource (`AADR v66.p1`, `Zenodo 24136690` census) contains `3,664` total archaeological sites and `16,496` passing ancient individuals worldwide across `43,925 BCE` to `1890 CE`. With `98.4%` (`5,384 / 5,473`) of 2024-2026 cataloged `>= 30k` ancient individuals already projected and `4,756` zero-embargo site-stratum anchors (`+29.8%` above AADR v66.p1 total sites), further multi-fold density gains in sparse regions (South Asia, Africa, Southeast Asia, and Medieval/Migration/Bronze Eurasia) depend on newly sequenced wet-lab ancient genomes deposited under open `CC0`/`CC-BY`/`MIT` genotype licenses rather than controlled-access raw read archives.
