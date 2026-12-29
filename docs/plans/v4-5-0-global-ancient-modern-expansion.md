---
title: Engine v4.5.0 Global Ancient and Modern DNA Expansion
audience: both
last_reviewed: 2026-12-28
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v4.5.0: Global Ancient and Modern DNA Expansion

## Goal

Expand zero-anomaly 3-Tier (`Q-01..Q-18`) ancient site-stratum anchor density across all six ancient epochs (`prehistoric`, `copper_bronze`, `iron_age`, `migration`, `medieval`, `early_modern`) and all seven regional scopes (`europe`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`), while expanding native `OpenPCA-25` ancient burial and modern Human Origins reference coverage on the frozen Sovereign Apache-2.0 `OpenPCA-25` basis (`openpca25_1kgp_hgdp_sgdp_v1`, `paneBasisSha256 = 13dda0ecea0a05d82edb500915962e498af0d5e9478e002c730af20edc115197`, zero basis drift), preserving all `v4.4.1` universal solver calibration and `PopulationLayerId` invariants, keeping `.ohge v2` shard payload strictly compact (`<= 2,600,000 B`), zero Stage 5D same-site Tier-3 collisions, and exact `0.000000` quarantined-traveler KDE delta.

## Key Engineering Changes

### 1. Tier-1 and Tier-2 Preserving Century-Resolution Sub-Stratum Splitting (`src/siteStratumPool.ts`)

Preserves 100% default backward compatibility (`allowTier3SubStratumSplit = false`), strict `<= 1000` yr non-prehistoric C14 span ceilings, strict `<= 0.065` `tier3LocalCorroborationD25` ceiling, Q-06 `0.004` MAD trimming, direct-edge kinship MIS pruning, Stage 5D same-site Tier-3 collision suppression (`<= 1.0 km`, `<= 100 yr`), sliding-100yr cap (`<= 4`), and Stage 5E spatial LOO ceilings while adding one strictly opt-in `CompileSiteStratumPoolsOptions` flag:

- `allowTier3SubStratumSplit`: when paired with `subStratumSpanYears` (`100 yr`) on multi-century sites (`rawCluster.length >= 3`, `maxD - minD > 100 yr`, gated on `enableThreeTier && tier3MinGapKm === 0 && allowDistinctTemporalStrataAtSameSite`), permits splitting `> 100 yr`-separated temporal strata including century-distinct Tier-3 burials while mathematically guaranteeing that no unsplit Tier-1 (`n >= 3`) pool or Tier-2 (`n = 2`) pair is ever degraded. Enforcing the Tier-1 preservation guard (`!unsplitFormsT1 || subT1Count >= 1`) retains `+19` replicated (`n >= 3`) multi-century cemeteries unsplit at Tier-1 rather than fracturing them into pairs of Tier-2 anchors (`15` active Tier-2 pairs consolidated into unsplit Tier-1 anchors + `4` sites rescued from split-Tier-2 quarantine, raising Tier-1 from `1,342` to `1,361`).

### 2. Archive Projection Upgrades, AADR v66 HO Modern Delta, and Reproducible Idempotency (`scripts/build-m89-site-averages.mjs`)

- Ingests offline `OpenPCA-25` projections of the previously skipped `2025_GnecchiRuscone_CarpathianBasinHunPeriod` (`35/35` Migration-period Hun burials, `10.1073/pnas.2418485122`, whose offline projection step bypassed a corrupt `.janno` `Nr_SNPs` header using observed aligned basis SNPs), `Altinisik et al. (2022) Science Advances` (`10.1126/sciadv.abo3609`, `CC-BY-4.0`, `Zenodo 7307294` Cayonu 1240K), and `+190` net-new modern individuals from `AADR_v66_p1_HO` (`CC0-1.0`, `114,157` aligned basis SNPs) onto the frozen `OpenPCA-25` basis (`13dda0ec...`, zero basis drift).
- Resolves BP-vs-BCE `.janno` date offsets (`<= 250 yr`, gated on `person !== null`) on authoritative ledger-matched prehistoric burials (upgrading `2025_daSilva_NeolithicHLA` LBK Trebur burials) and expands `RECOVERED_VERIFIED_SITES` from `34` to `74` country-checked peer-reviewed archaeological sites verified against `scripts/country-borders.json`.
- Adds a fail-closed fixed-point post-upgrade `reconcileWithLedger` pass that removes superseded `coords === null` `second-name-series` duplicate metadata rows exposed when an archive burial upgrades to native `OpenPCA-25` coordinates (`1` duplicate Tenea metadata row cleared -> `0` reconciliation diffs, `70,782` exact unique individuals with zero double-counting).
- Guards `useProjProv` site/coordinate harmonization against already-upgraded `track_b` rows so repeated rebuilds remain deterministic and idempotent.
- Expands native `OpenPCA-25` ancient named burials from `17,521` to **`17,530`** (`+9` verified upgrades) and native `OpenPCA-25` modern reference rows from `684` to **`689`** (`+5` verified in-place upgrades from `AADR_v66_p1_HO`; `4,474` modern rows).

### 3. Exhaustive Open-Archive Audit and Non-Negotiable Quality Gates

An audit across all `243` Poseidon packages (`AADR v66.p1 1240K` + `AADR v66.p1/v62 HO` + `215` Community Archive + `22` Minotaur + `3` 2026 PRs), METU Nov 2026, and `5,473` 2024-2026 cataloged `>= 30k` ancient individuals confirmed `98.4%` (`5,384 / 5,473`) coverage already projected in the corpus. Every remaining excluded record is intentionally withheld by non-negotiable scientific and legal gates:

- **Embargoed DOIs (`EMBARGOED_DOI_SET`):** `10.1038/s41586-026-10358-1` (`621` AADR rows) remains strictly blocked.
- **Unpublished Preprints (`PREPRINT_DOI_RE`):** All bioRxiv/medRxiv preprints remain strictly excluded; newly peer-reviewed publications (`10.1038/s41586-025-09064-1`, `10.1038/s41586-026-11198-9`, `10.1038/s41598-026-62891-8`, `10.1038/s41586-025-09811-4`, `10.1073/pnas.2418485122`, `10.1126/sciadv.adu9625`) are live Crossref HTTP-200 verified in `EXTRA_VERIFIED_CITATIONS`.
- **Q-12 Variance-Retention Floor (`alpha_lsq >= 0.985`):** `260` AADR `30k-40k` burials with `alpha_lsq < 0.985` remain withheld.
- **Contaminated, Undated, and QC-Fail Rows:** `_cont`/`_contam` burials, `AADR_Assessment = CRITICAL` rows, and undated `.janno` rows remain excluded.
- **Next External Harvest Queued:** Jakobsson et al. (2025) *Nature* (`10.1038/s41586-025-09811-4`, `CC-BY-4.0`, `Zenodo 17295109`, `28` ancient Southern African genomes across `14` sites, `7.81 GB` raw `.tped`) is cataloged with verified Extended Data Table 1 metadata for offline projection once full-file transfer completes.

## Before vs After Active 3-Tier Ancient Site-Stratum Anchor Counts

| Dimension | `v3.6.0` (`n >= 3`) | `v4.0.0` (3-Tier) | `v4.2.0` (3-Tier) | `v4.3.0` (3-Tier) | `v4.4.0` / `v4.4.1` | `v4.5.0` (3-Tier) | Gain vs `v4.4.1` |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Total Active Ancient Anchors** | **1,109** | **2,000** | **4,346** | **4,606** | **4,674** | **4,789** | **+2.5% (+115)** |
| Tier 1 (`n >= 3`) | 1,109 | 1,094 | 1,263 | 1,327 | 1,342 | 1,361 | +1.4% (+19) |
| Tier 2 (`n = 2`) | 0 | 462 | 741 | 809 | 842 | 816 | -3.1% (-26; 15 pairs retained unsplit at T1) |
| Tier 3 (`n = 1`) | 0 | 444 | 2,342 | 2,470 | 2,490 | 2,612 | +4.9% (+122) |
| Native `OpenPCA-25` (`basisCode = 3`) | 959 | 1,797 | 3,818 | 4,054 | 4,145 | 4,248 | +2.5% (+103) |
| Segregated Legacy G25 (`basisCode = 1`) | 150 | 203 | 528 | 552 | 529 | 541 | +2.3% (+12) |
| Prehistoric | 185 | 381 | 866 | 900 | 910 | 929 | +2.1% (+19) |
| Copper / Bronze Age | 286 | 527 | 1,176 | 1,249 | 1,267 | 1,306 | +3.1% (+39) |
| Iron Age | 212 | 380 | 858 | 897 | 903 | 923 | +2.2% (+20) |
| Migration Period | 202 | 322 | 632 | 679 | 682 | 699 | +2.5% (+17) |
| Medieval | 167 | 297 | 622 | 680 | 705 | 721 | +2.3% (+16) |
| Early Modern | 57 | 93 | 192 | 201 | 207 | 211 | +1.9% (+4) |
| Europe | 712 | 1,207 | 2,621 | 2,783 | 2,819 | 2,874 | +2.0% (+55) |
| MENA | 107 | 181 | 352 | 374 | 381 | 400 | +5.0% (+19) |
| South Asia | 6 | 9 | 34 | 36 | 37 | 38 | +2.7% (+1) |
| East Asia | 161 | 341 | 729 | 767 | 770 | 799 | +3.8% (+29) |
| Southeast Asia | 24 | 34 | 93 | 95 | 101 | 103 | +2.0% (+2) |
| Africa (`sub_saharan_africa`) | 8 | 12 | 59 | 62 | 66 | 67 | +1.5% (+1) |
| Americas | 91 | 216 | 458 | 489 | 500 | 508 | +1.6% (+8) |

## Payload and Verification

- `shards/m89/`: `88` `.ohge v2` shards + `shared-dict.ohge` = **`1,475,604 B`** (`<= 2,600,000 B`, `48.17 B/row`), 25D quantization RMSE **`0.0000260 <= 0.00015`**, **`30,631`** total rows (`21,368` named ancient burials [`17,530` native `OpenPCA-25`] + `4,789` active 3-Tier ancient anchors + `4,474` modern rows [`689` native `OpenPCA-25`]), **`70,782`** unique individuals with zero double-counting, `443` zero-orphan live Crossref HTTP-200 DOIs, `0` coordinate-envelope leaks, `0` reconciliation diffs, `0` non-prehistoric C14 span `> 1,000` yr anchors, and `0 B` eager root FLJS (`dist/index.js = 1,176 B`).
- `scripts/check-spatial-coverage.mjs`: `ok = true`, `4,780` active anchors LOO-audited across all multi-anchor (`N >= 2`) partitions (`maxT1 = 0.4988`, `maxT2 = 0.2179`, `maxT3 = 0.1753`), `maxIsolatedKdeDelta = 0.000000`, `monotonicVariance = true`.
- Full local gates: `npm run check:all`, `npm run check:spatial-coverage`, and `gitleaks protect --staged --no-banner`.
