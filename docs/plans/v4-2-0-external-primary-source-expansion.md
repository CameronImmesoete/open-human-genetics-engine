---
title: Engine v4.2.0 External Primary-Source Ancient DNA Expansion and Deep-Divergence 3-Tier Calibration
audience: both
last_reviewed: 2026-12-27
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.2.0: External Primary-Source Ancient DNA Expansion and Deep-Divergence 3-Tier Calibration

## Goal

Expand zero-anomaly 3-Tier (`Q-01..Q-18`) ancient site-stratum anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`) on the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`, zero basis drift) by integrating newly published external primary-source open genotype releases alongside scientifically calibrated 3-tier site-stratum pooling, while keeping `.ohge v2` shard payload strictly compact (`<= 2,600,000 B`) and enforcing `0.000000` quarantined-traveler KDE delta.

## Key Engineering Changes

### 1. External Primary-Source Projection and Zero-Orphan Crossref Citation Expansion (`scripts/build-m89-site-averages.mjs`, `src/m89Citations.ts`)

- Integrates the open `CC-BY-4.0` METU Archaeogenomics Dataset (November 2026 pseudohaploid EIGENSTRAT release, `10.5281/zenodo.24549841`) projected onto the exact frozen `OpenPCA-25` basis (`126,601` basis-aligned SNPs, verified against overlapping AADR controls at median `d_25 = 0.0197 < 0.025`, zero basis drift) via `--extra-projections`.
- Adds Crossref HTTP-200 live-verified primary peer-reviewed DOIs (including Koptekin et al. 2025 *Science* `10.1126/science.adr3326`) with automatic zero-orphan `src/m89Citations.ts` emission (`441` canonical lowercase-deduped DOIs, zero preprints, zero embargoed DOIs, zero orphan citations).
- Adds `+20` net-new verified `OpenPCA-25` ancient named burials and upgrades `+21` existing legacy/low-SNP burials to native `OpenPCA-25` (`17,230` native `OpenPCA-25` ancient named burials, `21,187` total named ancient burials, `70,601` unique individuals with zero double-counting verified by `reconcileWithLedger`).
- Expands verified published archaeological site coordinate recovery across all open archives with full `scripts/country-borders.json` validation.

### 2. Backward-Compatible Validated `v4.2.0` Site-Stratum Pool Calibration (`src/siteStratumPool.ts`, `scripts/check-spatial-coverage.mjs`)

Preserves 100% default backward compatibility while introducing three strictly opt-in, default-`false` `CompileSiteStratumPoolsOptions` fields and exporting `DEEP_DIVERGENCE_LOO_CEILINGS`:

- `allowDistinctTemporalStrataAtSameSite`: when `tier3MinGapKm === 0`, suppresses exact-coordinate Tier-3 duplicates only when an active anchor already sits at the same `(lat, lon)` within the same temporal window (`|delta_date| <= maxTemporalSpanYears`), preserving distinct historical periods at multi-period towns and cemeteries.
- `useP001MahalanobisForTier23`: aligns Tier-2 and Tier-3 regional Mahalanobis rejection to the `chi2_{10}(0.999) = 29.59` (`p = 0.001`) threshold rather than `22.0` (Tier-2, `p = 0.015`) and `18.0` (Tier-3, `p = 0.055`), eliminating false rejections of peripheral indigenous populations while retaining strict `k = 5` geodesic concordance, `crossScopeMargin >= -0.025`, and Stage 5E LOO convergence.
- `calibrateDeepDivergenceScopes` and `DEEP_DIVERGENCE_LOO_CEILINGS`: calibrates `k = 5` and Stage 5E LOO geodesic ceilings for `sub_saharan_africa` (`T1 <= 0.95`, `T2 <= 0.50`, `T3 <= 0.25`), `southeast_asia` (`T1 <= 0.55`, `T2 <= 0.38`, `T3 <= 0.22`), and `south_asia` (`T1 <= 0.40`, `T2 <= 0.14`, `T3 <= 0.12`), where `OpenPCA-25` PC1 (Out-of-Africa) and PC2 (West/East/Oceania) produce large authentic inter-site phylogenetic spans across `500-4,000 km`, recovering replicated indigenous cemeteries (such as Kulubnarti Christian Nubia and Talasiu Lapita Tonga) while keeping Europe, MENA, East Asia, and Americas at exact `v4.1.0` ceilings (`0.40 / 0.110 / 0.075`) and enforcing `crossScopeMargin >= -0.025` globally to quarantine cross-continental travelers.
- Refines `maxSiteRadiusKm` to `2.5 km` in `V420_POOL_OPTIONS` to preserve distinct neighboring archaeological sites rather than merging cemeteries up to `10 km` apart.

## Before vs After Active Site-Stratum Anchor Counts

| Dimension | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | `v4.1.0` (3-Tier) | `v4.2.0` (3-Tier) | Gain vs `v4.1.0` |
|---|---:|---:|---:|---:|---:|
| **Total Active Anchors** | **1,109** | **2,000** | **3,605** | **4,346** | **+20.6% (+741)** |
| Tier 1 (`n >= 3`) | 1,109 | 1,094 | 1,266 | 1,263 | -0.2% |
| Tier 2 (`n = 2`) | 0 | 462 | 678 | 741 | +9.3% |
| Tier 3 (`n = 1`) | 0 | 444 | 1,661 | 2,342 | +41.0% |
| Prehistoric | 185 | 381 | 669 | 866 | +29.4% |
| Copper / Bronze Age | 286 | 527 | 961 | 1,176 | +22.4% |
| Iron Age | 212 | 380 | 722 | 858 | +18.8% |
| Migration Period | 202 | 322 | 548 | 632 | +15.3% |
| Medieval | 167 | 297 | 549 | 622 | +13.3% |
| Early Modern | 57 | 93 | 156 | 192 | +23.1% |
| Europe | 712 | 1,207 | 2,230 | 2,621 | +17.5% |
| MENA | 107 | 181 | 280 | 352 | +25.7% |
| South Asia | 6 | 9 | 24 | 34 | +41.7% |
| East Asia | 161 | 341 | 610 | 729 | +19.5% |
| Southeast Asia | 24 | 34 | 56 | 93 | +66.1% |
| Africa (`sub_saharan_africa`) | 8 | 12 | 29 | 59 | +103.4% (`2.03x`) |
| Americas | 91 | 216 | 376 | 458 | +21.8% |

## Payload and Verification

- `shards/m89/`: `89` `.ohge v2` shards + `shared-dict.ohge` = **`1,447,904 B`** (`<= 2,600,000 B`, `48.25 B/row`), 25D quantization RMSE **`0.0000258 <= 0.00015`**, `30,007` total rows (`21,187` named burials + `4,346` active 3-Tier anchors [`3,818` native `OpenPCA-25` + `528` segregated Legacy G25] + `4,474` modern rows), `70,601` unique individuals, `441` zero-orphan DOIs, and `0 B` eager root FLJS.
- `scripts/check-spatial-coverage.mjs`: `ok = true`, `4,337` active anchors LOO-audited across all multi-anchor (`N >= 2`) partitions (`maxT1 = 0.4987`, `maxT2 = 0.2179`, `maxT3 = 0.1602`), `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`.
- Full local gates: `npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`.
