---
title: Engine v4.3.0 Global Ancient and Modern DNA Expansion
audience: both
last_reviewed: 2026-12-27
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.3.0: Global Ancient and Modern DNA Expansion

## Goal

Expand zero-anomaly 3-Tier (`Q-01..Q-18`) ancient site-stratum anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`), while expanding native `OpenPCA-25` modern reference coverage on the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`, zero basis drift), keeping `.ohge v2` shard payload strictly compact (`<= 2,600,000 B`), zero Stage 5D same-site Tier-3 collisions, and exact `0.000000` quarantined-traveler KDE delta.

## Key Engineering Changes

### 1. Open 2026 Poseidon PR Projections, `_contam` Rejection, and Country-Scoped Modern Expansion (`scripts/build-m89-site-averages.mjs`, `src/manifest.ts`, `src/licenseMeta.ts`, `NOTICE`)

- Projects three open 2026 Poseidon Community Archive PR submissions (`#348`/`#349`/`#350`, converted from public ENA BAMs into PLINK format, `CC-BY-4.0`, `250,856 / 250,856` exact basis-SNP alignment, zero basis drift):
  - **Blöcher et al. (2026) *Nature*** (`2026_Blocher_RomanFrontier`, PR `#348`, `10.1038/s41586-026-10437-3`, `258` projected source individuals -> `174` shipped `OpenPCA-25` / `251` total named burials).
  - **Aydoğan et al. (2026) *Cell*** (`2026_Aydogan_ChalcolithicAnatolia`, PR `#349`, `10.1016/j.cell.2026.10.041`, `40` projected source individuals -> `24` shipped `OpenPCA-25` named burials).
  - **Moroni et al. (2026) *iScience*** (`2026_Moroni_Amiternum`, PR `#350`, `10.1016/j.isci.2026.117783`, `15` projected source individuals -> `1` shipped `OpenPCA-25` / `5` total named burials after hard-rejecting `_Contam_`).
- Adds `13` Crossref HTTP-200 verified peer-reviewed DOIs to build-time `EXTRA_VERIFIED_CITATIONS` for external projection matching (all `13` were already shipped in `v4.2.0`'s `src/m89Citations.ts`, keeping `441` canonical zero-orphan DOIs with zero preprints and zero embargoes).
- Fixes surgical canonical-ID deduplication, contextual `dateStart`/`dateStop` midpoint parsing, kinship-tag stripping from raw group labels, `_contam`/`_contaminated` rejection, `CC-BY-4.0` SPDX preservation across external rows and mixed-license anchors, and Y-DNA/mtDNA extraction, adding `+116` net-new verified `OpenPCA-25` named ancient burials (including `12` recovered published-coordinate burials) and upgrading overlapping burials to native `OpenPCA-25` (**`17,425`** native `OpenPCA-25` ancient named burials, **`21,303`** total named ancient burials, zero double-counting verified by `reconcileWithLedger`).
- Expands native `OpenPCA-25` modern reference rows from `637` to **`653`** (`+16` net verified in-place upgrades: `+18` strictly country/same-scope-verified existing cohort upgrades minus `2` pre-existing `_o` outlier clones cleared (`0` synthetic modern rows added); total `653` modern `OpenPCA-25` rows = `485` `CC0-1.0` + `168` `CC-BY-4.0` across all `7` scopes [`europe: 199`, `mena: 88`, `south_asia: 59`, `east_asia: 197`, `southeast_asia: 24`, `sub_saharan_africa: 59`, `americas: 27`]; **`4,474`** total modern rows) with preserved `_o`/`-o` outlier distinctness, zero modern double-counting, and zero cross-continental collisions.

### 2. Backward-Compatible `v4.3.0` Century-Scale Radiocarbon Sub-Strata & Tier-1 Coverage Pooling (`src/siteStratumPool.ts`, `scripts/check-archaeogenetics.mjs`)

Preserves 100% default backward compatibility (including `maxTemporalSpanYears >= 0`) and full Q-06 `0.004` MAD trimming and Stage 5A/5D Mahalanobis (`29.59`) strength while introducing two strictly opt-in `CompileSiteStratumPoolsOptions` fields:

- `subStratumSpanYears` (`100 yr`, validated in `[50, maxTemporalSpanYears]`): splits multi-century `n >= 4` site pools into archaeologically resolvable century-scale radiocarbon sub-strata ONLY when pre-verified that surviving sub-strata have mean dates separated by strictly `> subStratumSpanYears` and retain `>= 1` Tier-1 stratum (`n >= 3`) or (when `enableThreeTier` is enabled) `>= 2` valid Tier-2 pairs passing `passesTier2Burial` and `d_25 <= tier2MaxPairDist`, running direct-edge kinship MIS and Q-06 MAD trimming inside each sub-stratum so `kinPrunedCount`, `trimmedOutlierCount`, and `rawClusterSize` provenance remain exact.
- `allowTier2CoverageInTier1Pools`: admits `30,000 <= snpCount < 50,000` (`alpha_lsq >= 0.985`, `contam <= 3%`) PASS burials strictly into replicated `n >= 3` Tier-1 pools (`>= 90k` combined SNPs) while keeping Tier 2 and Tier 3 strictly `>= 50,000` SNPs (`alpha >= 0.990`).
- Tightens `HARD_REJECT_CORE_RE` to `_cont(?:am(?:inated)?)?(?:$|[._])`, pairs `maxSiteRadiusKm = 1.0 km` with curated horizon tags (`m68Subgroup`/`m26Horizon`), suppresses Stage 5D Tier-3 fill candidates within `<= maxSiteRadiusKm` (`1.0 km`) and `<= subStratumSpanYears` (`100 yr`) of any active Tier-1/2/3 anchor (while preserving distinct Tier-1/2 curated-horizon and mixed-cemetery UPGMA strata), adds `24`-round tie-order-invariant Stage 5E LOO convergence, and adds permanent CI gates in `scripts/check-archaeogenetics.mjs` for `_contam`, all-7-scope modern cross-continental PC1 sanity, modern `_o` outlier distinctness, modern same-scope duplicate prevention, Stage 5D same-site Tier-3 collision prevention, sliding-100yr cap (`<= 4`), and `row.dois` `CC-BY-4.0` SPDX parity.

## Before vs After Active 3-Tier Ancient Site-Stratum Anchor Counts

| Dimension | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | `v4.1.0` (3-Tier) | `v4.2.0` (3-Tier) | `v4.3.0` (3-Tier) | Gain vs `v4.2.0` |
|---|---:|---:|---:|---:|---:|---:|
| **Total Active Ancient Anchors** | **1,109** | **2,000** | **3,605** | **4,346** | **4,606** | **+6.0% (+260)** |
| Tier 1 (`n >= 3`) | 1,109 | 1,094 | 1,266 | 1,263 | 1,327 | +5.1% |
| Tier 2 (`n = 2`) | 0 | 462 | 678 | 741 | 809 | +9.2% |
| Tier 3 (`n = 1`) | 0 | 444 | 1,661 | 2,342 | 2,470 | +5.5% |
| Native `OpenPCA-25` (`basisCode = 3`) | 959 | 1,797 | 3,130 | 3,818 | 4,054 | +6.2% |
| Segregated Legacy G25 (`basisCode = 1`) | 150 | 203 | 475 | 528 | 552 | +4.5% |
| Prehistoric | 185 | 381 | 669 | 866 | 900 | +3.9% |
| Copper / Bronze Age | 286 | 527 | 961 | 1,176 | 1,249 | +6.2% |
| Iron Age | 212 | 380 | 722 | 858 | 897 | +4.5% |
| Migration Period | 202 | 322 | 548 | 632 | 679 | +7.4% |
| Medieval | 167 | 297 | 549 | 622 | 680 | +9.3% |
| Early Modern | 57 | 93 | 156 | 192 | 201 | +4.7% |
| Europe | 712 | 1,207 | 2,230 | 2,621 | 2,783 | +6.2% |
| MENA | 107 | 181 | 280 | 352 | 374 | +6.3% |
| South Asia | 6 | 9 | 24 | 34 | 36 | +5.9% |
| East Asia | 161 | 341 | 610 | 729 | 767 | +5.2% |
| Southeast Asia | 24 | 34 | 56 | 93 | 95 | +2.2% |
| Africa (`sub_saharan_africa`) | 8 | 12 | 29 | 59 | 62 | +5.1% |
| Americas | 91 | 216 | 376 | 458 | 489 | +6.8% |

## Payload and Verification

- `shards/m89/`: `89` `.ohge v2` shards + `shared-dict.ohge` = **`1,465,115 B`** (`<= 2,600,000 B`, `48.22 B/row`), 25D quantization RMSE **`0.0000259 <= 0.00015`**, **`30,383`** total rows (`21,303` named ancient burials + `4,606` active 3-Tier ancient anchors + `4,474` modern rows [`653` native `OpenPCA-25`]), **`70,717`** unique individuals, `441` zero-orphan DOIs, and `0 B` eager root FLJS.
- `scripts/check-spatial-coverage.mjs`: `ok = true`, `4,598` active anchors LOO-audited across all multi-anchor (`N >= 2`) partitions (`maxT1 = 0.4988`, `maxT2 = 0.2179`, `maxT3 = 0.1753`), `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`.
- Full local gates: `npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`.
