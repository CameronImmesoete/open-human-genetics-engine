---
title: Engine v4.4.0 Global Ancient and Modern DNA Expansion
audience: both
last_reviewed: 2026-12-28
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.4.0: Global Ancient and Modern DNA Expansion

## Goal

Expand zero-anomaly 3-Tier (`Q-01..Q-18`) ancient site-stratum anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`), while expanding native `OpenPCA-25` modern reference coverage on the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`, zero basis drift), keeping `.ohge v2` shard payload strictly compact (`<= 2,600,000 B`), zero Stage 5D same-site Tier-3 collisions, and exact `0.000000` quarantined-traveler KDE delta.

## Key Engineering Changes

### 1. Seven Open 2025-2026 CC0/CC-BY 1240K Ancient DNA Studies & Modern HO + Sudan Projections (`scripts/build-m89-site-averages.mjs`, `src/manifest.ts`, `src/licenseMeta.ts`, `NOTICE`)

- Projects seven open `CC0-1.0` / `CC-BY-4.0` 2025-2026 primary-source peer-reviewed ancient 1240K EIGENSTRAT datasets (`197` raw projected -> `176` curated passing ancient individuals after removing explicit QC-fail rows, `248,319-250,856 / 250,856` exact basis-SNP alignment, zero basis drift) onto the frozen `OpenPCA-25` basis (`13dda0ec...`):
  - **Psonis et al. (2026) *Genome Biology*** (`10.1186/s13059-026-03968-5`, `CC-BY-4.0`, `Zenodo 10848927`, `26` projected burials across Amvrakia, Tenea, and Ammotopos, Greece).
  - **O'Sullivan et al. (2026) *Genome Biology*** (`10.1186/s13059-026-04277-7`, `CC-BY-4.0`, `Zenodo 21991261`, `34` projected Late Iron Age and Early Medieval burials across southwestern Finland with exact first-degree kinship edges and `PRK001_ss_outlier` quarantine).
  - **Williams et al. (2026) *Genome Biology*** (`10.1186/s13059-026-04145-4`, `CC-BY-4.0`, `Zenodo 19963881`, `17` projected Bronze and Iron Age Mesopotamian burials from Bakr Awa, Shahrizor Plain, Iraq, graduating `iron_age/mena` 100% from legacy Track A to native `OpenPCA-25` Track B).
  - **Moon et al. (2026) *Science Advances*** (`10.1126/sciadv.ady8614`, `CC0-1.0`, `Dryad 10.5061/dryad.fj6q57489`, `69` projected / `48` passing Three-Kingdoms Korean burials from Imdang and Joyeong after removing `IJ_Remove` QC-fail rows).
  - **Lee et al. (2025) *Nature Communications*** (`10.1038/s41467-025-63789-1`, `CC-BY-4.0`, `27` projected Bronze Age, Iron Age, Xiongnu, Uyghur, and Mongol Empire burials across six geocoded sites in central Mongolia).
  - **Gill et al. (2025) *Science Advances*** (`10.1126/sciadv.adw8219`, `CC-BY-4.0`, `17` projected Early Neolithic and MLBA burials from Koken, Abai Region, eastern Kazakhstan, with explicit second-degree kinship and `_o1`/`_o2` outlier preservation).
  - **Zhao et al. (2026) *Genome Biology*** (`10.1186/s13059-026-03943-0`, `CC-BY-4.0`, `7` projected Bronze and Iron Age burials from Narensu, Tuoli County, northwestern Xinjiang).
- Projects two open `CC0-1.0` modern reference panels (`4,558` total modern individuals, zero basis drift):
  - **Harvard Reich Lab AADR `v62` Human Origins Modern (`AADR_v62_HO_Modern_not_in_1240K`, `CC0-1.0`)**: `4,316` modern individuals across `486` populations (`114,157` aligned basis SNPs, `alpha_lsq = 0.9993`).
  - **Hollfelder et al. (2017) *PLOS Genetics*** (`10.1371/journal.pgen.1006976`, `CC0-1.0`, `Zenodo 5002868`): `242` modern Northeast African individuals across `18` Sudanese, South Sudanese, and Eritrean populations (`187,426` aligned basis SNPs).
- Adds embedded library-stripped sample-ID matching in `candidateCidsForBurial`, exact `study-count` excess-only reconciliation pruning, `^Ignore_` modern centroid filtering, and exact `CC0-1.0` vs `CC-BY-4.0` SPDX preservation across all external archives, expanding native `OpenPCA-25` ancient named burials by `+158` (`17,425 -> 17,583`: `+71` net-new + `+87` upgraded in-place; **`21,374`** total named ancient burials, **`70,788`** unique individuals with zero double-counting, **`443`** zero-orphan DOIs) and expanding native `OpenPCA-25` modern reference rows from `653` to **`695`** (`+42` exact verified in-place upgrades: Southeast Asia modern `24 -> 45` [`+87.5%`], Africa modern `59 -> 73` [`+23.7%`]; `521` `CC0-1.0` + `174` `CC-BY-4.0`; `4,474` total modern rows).

### 2. Backward-Compatible `v4.4.0` Site-Stratum Pool Options (`src/siteStratumPool.ts`)

Preserves 100% default backward compatibility and full Q-06 `0.004` MAD trimming, Stage 5D same-site Tier-3 collision suppression (`<= 1.0 km`, `<= 100 yr`), sliding-100yr cap (`<= 4`), and Stage 5E spatial LOO ceilings while adding four strictly opt-in `CompileSiteStratumPoolsOptions` fields:

- `allowTier2CoverageInTier2Pairs`: admits `30,000 <= snpCount < 50,000` (`alpha_lsq >= 0.985`, `contam <= 2.5%`) PASS burials into concordant `n = 2` Tier-2 pairs (`>= 60k` combined SNPs, `d_25 <= 0.065`) passing full Stage 5A/5B/5C/5E LOO verification.
- `allowTier2CoverageInTier3GapFill`: admits `30,000 <= snpCount < 50,000` (`alpha_lsq >= 0.985`, `contam <= 2.0%`) PASS burials as Tier-3 gap fills strictly passing Stage 5A/5B/5D/5E LOO and `alpha = 0.65` same-epoch Empirical Bayes shrinkage.
- `allowSubStratumWithTier3`: allows `subStratumSpanYears` (`100 yr`) splits on `n >= 4` multi-century pools to retain `> 100 yr`-separated Tier-3 strata alongside at least one surviving Tier-1 stratum or at least two surviving Tier-2 pairs (never downgrading a Tier-1 pool into T2+T3).
- `localCorroborationMaxKm`: bounded corroboration radius in `[200, 1500]` km (`1200 km` in `V440_POOL_OPTIONS`) for wide macro-regions while strictly enforcing `crossScopeMargin >= -0.025` and Stage 5C/5D/5E spatial LOO bounds.

## Before vs After Active 3-Tier Ancient Site-Stratum Anchor Counts

| Dimension | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | `v4.1.0` (3-Tier) | `v4.2.0` (3-Tier) | `v4.3.0` (3-Tier) | `v4.4.0` (3-Tier) | Gain vs `v4.3.0` |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Total Active Ancient Anchors** | **1,109** | **2,000** | **3,605** | **4,346** | **4,606** | **4,832** | **+4.9% (+226)** |
| Tier 1 (`n >= 3`) | 1,109 | 1,094 | 1,266 | 1,263 | 1,327 | 1,348 | +1.6% |
| Tier 2 (`n = 2`) | 0 | 462 | 678 | 741 | 809 | 865 | +6.9% |
| Tier 3 (`n = 1`) | 0 | 444 | 1,661 | 2,342 | 2,470 | 2,619 | +6.0% |
| Native `OpenPCA-25` (`basisCode = 3`) | 959 | 1,797 | 3,130 | 3,818 | 4,054 | 4,288 | +5.8% |
| Segregated Legacy G25 (`basisCode = 1`) | 150 | 203 | 475 | 528 | 552 | 544 | -1.4% (graduated) |
| Prehistoric | 185 | 381 | 669 | 866 | 900 | 927 | +3.0% |
| Copper / Bronze Age | 286 | 527 | 961 | 1,176 | 1,249 | 1,334 | +6.8% |
| Iron Age | 212 | 380 | 722 | 858 | 897 | 936 | +4.3% |
| Migration Period | 202 | 322 | 548 | 632 | 679 | 705 | +3.8% |
| Medieval | 167 | 297 | 549 | 622 | 680 | 723 | +6.3% |
| Early Modern | 57 | 93 | 156 | 192 | 201 | 207 | +3.0% |
| Europe | 712 | 1,207 | 2,230 | 2,621 | 2,783 | 2,905 | +4.4% |
| MENA | 107 | 181 | 280 | 352 | 374 | 400 | +7.0% |
| South Asia | 6 | 9 | 24 | 34 | 36 | 38 | +5.6% |
| East Asia | 161 | 341 | 610 | 729 | 767 | 806 | +5.1% |
| Southeast Asia | 24 | 34 | 56 | 93 | 95 | 102 | +7.4% |
| Africa (`sub_saharan_africa`) | 8 | 12 | 29 | 59 | 62 | 67 | +8.1% |
| Americas | 91 | 216 | 376 | 458 | 489 | 514 | +5.1% |

## Payload and Verification

- `shards/m89/`: `88` `.ohge v2` shards (`iron_age/mena` graduated 100% from Legacy Track A to native `OpenPCA-25` Track B) + `shared-dict.ohge` = **`1,480,799 B`** (`<= 2,600,000 B`, `48.27 B/row`), 25D quantization RMSE **`0.0000260 <= 0.00015`**, **`30,680`** total rows (`21,374` named ancient burials [`17,583` native `OpenPCA-25`] + `4,832` active 3-Tier ancient anchors + `4,474` modern rows [`695` native `OpenPCA-25`]), **`70,788`** unique individuals, `443` zero-orphan DOIs, and `0 B` eager root FLJS.
- `scripts/check-spatial-coverage.mjs`: `ok = true`, `4,823` active anchors LOO-audited across all multi-anchor (`N >= 2`) partitions (`maxT1 = 0.4988`, `maxT2 = 0.1923`, `maxT3 = 0.2033`), `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`.
- Full local gates: `npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`.
