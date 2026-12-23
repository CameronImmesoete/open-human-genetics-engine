---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`, `H22-A-06`): **`31,378` unique cohorts and individual burial pins** (`+5,550` net cohorts, `1.21x` vs `v3.4.2`, `2.64x` vs live `v2.8.0`) covering **`100,166` exact deduplicated unique individuals** (`-3,714` net vs `v3.4.2` after purging `2,602` 1-LSB Track A vector clones, `92` pooled placeholder-site duplicate pairs, `17` AADR-flagged literal duplicate rows, `174` canonical CGG duplicates, and archive/multi-extract/trailing-site duplicates; zero double counting) and **`4,850` zero-duplicate KDE-active cohorts** across `94` `.ohge v2` shards + `shared-dict.ohge` (dropping `2` empty duplicate-only shards: `track-a-g25-pooled/prehistoric/south_asia.ohge` and `track-b-open-pooled/prehistoric/southeast_asia.ohge`), expanding all `6` ancient/early-modern epochs and `5/7` macro-regions (`26/49` cells strictly expanded, `1` unchanged, `22` net-cleaned of pre-existing clones and duplicates), with zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`94`** (`48` TA + `46` TB) | `2` empty duplicate-only shards pruned |
| Total unique cohorts / individual pins | `25,828` | **`31,378`** | **`+5,550`** (`1.21x` vs `v3.4.2`, `2.64x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`25,293`** / **`83,055`** | **`+5,013` cohorts** / `-2,112` inds (zero 1-LSB clones) |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`6,085`** / **`17,111`** | **`+537` cohorts** / `-1,602` inds (`coords: null`, duplicate-pruned) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`100,166`** | `-3,714` net vs `v3.4.2` after purging clones and placeholder duplicates |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`4,850`** | `0` duplicate KDE pairs (purged `93` 1-LSB + `54` pooled placeholder pairs) |
| `shared-dict.ohge` bytes | `43,387 B` | **`32,625 B`** | **`-10,762 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,217,568 B`** | `48.14 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`161,765 B`** | `26.58 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`94` shards + dict) | `1,208,561 B` | **`1,411,958 B`** | **`+203,397 B`** (`<= 1,850,000 B` ceiling, `< 1.42 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`45.00 B/cohort`** | **`-1.79 B/cohort`** (`36.65 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `94` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`427`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,579` | `502 -> 571` | `1 -> 0` | `539 -> 701` | `8 -> 5` | `60 -> 44` | `155 -> 147` | **`4,560 -> 5,047`** (`1.11x`) |
| `copper_bronze` | `3,862 -> 4,023` | `708 -> 706` | `49 -> 84` | `1,184 -> 1,502` | `33 -> 32` | `46 -> 38` | `161 -> 135` | **`6,043 -> 6,520`** (`1.08x`) |
| `iron_age` | `2,238 -> 3,074` | `384 -> 459` | `96 -> 81` | `743 -> 890` | `72 -> 64` | `51 -> 46` | `191 -> 174` | **`3,775 -> 4,788`** (`1.27x`) |
| `migration` | `2,132 -> 4,158` | `169 -> 172` | `27 -> 35` | `234 -> 336` | `79 -> 97` | `38 -> 33` | `234 -> 226` | **`2,913 -> 5,057`** (`1.74x`) |
| `medieval` | `1,925 -> 2,987` | `114 -> 130` | `37 -> 31` | `271 -> 284` | `113 -> 105` | `96 -> 98` | `816 -> 877` | **`3,372 -> 4,512`** (`1.34x`) |
| `early_modern` | `135 -> 305` | `15 -> 24` | `12 -> 19` | `30 -> 231` | `63 -> 103` | `55 -> 96` | `141 -> 184` | **`451 -> 962`** (`2.13x`) |
| `modern` | `1,289 -> 1,250` | `979 -> 886` | `925 -> 890` | `626 -> 605` | `204 -> 203` | `535 -> 502` | `156 -> 156` | **`4,714 -> 4,492`** (`0.95x`) |
| **Region Total** | **`14,876 -> 19,376`** | **`2,871 -> 2,948`** | **`1,147 -> 1,140`** | **`3,627 -> 4,549`** | **`572 -> 609`** | **`881 -> 857`** | **`1,854 -> 1,899`** | **`25,828 -> 31,378`** (`1.21x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `662` disjoint `_sK` cemetery sub-strata and `343` `p25` `00`-bin KDE anchors for `4,850` total zero-duplicate KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `6,085` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`, `src/yCladeNormalizer.ts`):** Tightens `clearModernSingleCladeSpike` to `n >= 2` (`H22-A-06`); purges all AADR-flagged literal biological/WGS duplicate rows (`Possible_*_Duplicate`, `duplicateToWGS`); deduplicates pooled (`n >= 2`) placeholder-site and shared-base-site proximity pairs (`<= 0.05 deg`, recognizing `United Kingdom of Great Britain and Northern Ireland`, `OtherEurope`, directional country names, and group-echoing site names while preserving distinct named cemeteries); upgrades Track A vector deduplication to an exact `O(N)` 4-axis spatial-bucket check rejecting near-identical clones (`L_inf <= 0.00035` and `L2 < 0.0005`, ranking pooled KDE-active cohorts first); canonicalizes `cgg_2_xxxxxx` to `cggxxxxxx` and registers `hgdp0xxxx` / `bon0xx` / `vk347_v348_mer` / `<tok>_iXXXX` accessions; scopes generic trailing sample tokens by `(country, |dt| <= 1000 yr)`; restricts MPI-EVA `_[a-f]0\d{3}`, multi-library `_[a-z]_\d_\d`, `_10bp?`, and post-sample site/period descriptors (`_brucken`, `_antiqui`, `_gorokho`, `_suzdal`, `_france`, `_viking`, `_actual`) strictly to tokens directly following a sample ID; preserves kinship tags (`to_pcw061_t2_pcw062` with exact `tokStart` guard), sub-indices (`pg2012_*`, `uc12_*`, `unta58_*`), and study-scoped tokens (`*_saag`, `ukr*_i`, `*_srubnay`); adds O(1) spatial-cell prefix-superseded `n = 1` pruning (handling digit-suffixed site names like `Xinhua3` / `HJGD1..4`, `unta58_68sk2`, and 80-char truncated site labels); enforces full PhyloTree Build 17 mtDNA clade validation (`299` macro-haplogroup `I` cohorts and `+`/`-`/`@`/`*`/`'` subclades, `0` numeric/banned tokens); and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `31,378` cohorts / `100,166` individuals / `427` zero-orphan DOIs across `94` shards, `>= 4,840` zero-duplicate KDE-active cohorts (`4,850` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`299` observed) plus `+`/`@` PhyloTree subclades, `>= 650` disjoint `_sK` sub-strata (`662` observed), non-vacuous structural legacy-pool overlap enforcement (`>= 10,000` indexed unpooled rows; `18,391` observed, `0` overlaps), `<= 1,850,000 B` (`<= 45.1 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` near-identical 25D Track A vector clones (`L_inf <= 0.00035` and `L2 < 0.0005`), `0` AADR literal duplicate rows, `0` pooled placeholder-site proximity duplicates, `0` prefix-superseded `n = 1` duplicates, `0` canonical CGG / HGDP / bin-renamed / AADR multi-extract / scoped trailing-token / unsuffixed-vs-suffixed / placeholder-site proximity `n = 1` duplicates, `0` raw DOI-slug or 3-char truncated `site` leaks, `0` numeric/invalid mtDNA keys, `0` modern `n >= 2` single-clade Y-DNA spikes (`H22-A-06`), and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-R2..R7`, `H22-A-06`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
