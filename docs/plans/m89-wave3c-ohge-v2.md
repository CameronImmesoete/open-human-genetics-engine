---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`, `H22-A-06`): **`31,898` unique cohorts and individual burial pins** (`+6,070` net cohorts, `1.24x` vs `v3.4.2`, `2.68x` vs live `v2.8.0`) covering **`102,208` exact deduplicated unique individuals** (`-1,672` vs `v3.4.2` after purging `2,661` 1-LSB Track A clones, `174` canonical CGG duplicates, and legacy archive/multi-extract duplicates; zero double counting) and **`4,952` KDE-active cohorts** (`+18` vs `v3.4.2`'s `4,934`, even after removing `93` double-weighted KDE duplicate pairs) across `94` `.ohge v2` shards + `shared-dict.ohge` (dropping `2` empty duplicate-only shards: `track-a-g25-pooled/prehistoric/south_asia.ohge` and `track-b-open-pooled/prehistoric/southeast_asia.ohge`), expanding all `6` ancient/early-modern epochs and `6/7` macro-regions (`30/49` cells strictly expanded, `1` unchanged, `18` net-cleaned of pre-existing duplicates), with zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`94`** (`48` TA + `46` TB) | `2` empty duplicate-only shards pruned |
| Total unique cohorts / individual pins | `25,828` | **`31,898`** | **`+6,070`** (`1.24x` vs `v3.4.2`, `2.68x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`25,509`** / **`84,035`** | **`+5,229` cohorts** / `-1,132` inds (zero 1-LSB clones) |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`6,389`** / **`18,173`** | **`+841` cohorts** / `-540` inds (`coords: null`, duplicate-pruned) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`102,208`** | `-1,672` net vs `v3.4.2` after purging 1-LSB clones and duplicates |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`4,952`** | **`+18` active KDE anchors** (strict growth vs `v3.4.2`, `0` duplicate KDE pairs) |
| `shared-dict.ohge` bytes | `43,387 B` | **`32,798 B`** | **`-10,589 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,225,085 B`** | `48.03 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`167,212 B`** | `26.17 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`94` shards + dict) | `1,208,561 B` | **`1,425,095 B`** | **`+216,534 B`** (`<= 1,850,000 B` ceiling, `< 1.43 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`44.68 B/cohort`** | **`-2.11 B/cohort`** (`35.67 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `94` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`427`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,674` | `502 -> 579` | `1 -> 0` | `539 -> 718` | `8 -> 5` | `60 -> 45` | `155 -> 159` | **`4,560 -> 5,180`** (`1.14x`) |
| `copper_bronze` | `3,862 -> 4,069` | `708 -> 707` | `49 -> 85` | `1,184 -> 1,533` | `33 -> 33` | `46 -> 38` | `161 -> 136` | **`6,043 -> 6,601`** (`1.09x`) |
| `iron_age` | `2,238 -> 3,098` | `384 -> 462` | `96 -> 82` | `743 -> 899` | `72 -> 64` | `51 -> 46` | `191 -> 175` | **`3,775 -> 4,826`** (`1.28x`) |
| `migration` | `2,132 -> 4,220` | `169 -> 172` | `27 -> 35` | `234 -> 341` | `79 -> 102` | `38 -> 33` | `234 -> 230` | **`2,913 -> 5,133`** (`1.76x`) |
| `medieval` | `1,925 -> 3,020` | `114 -> 130` | `37 -> 31` | `271 -> 285` | `113 -> 106` | `96 -> 98` | `816 -> 895` | **`3,372 -> 4,565`** (`1.35x`) |
| `early_modern` | `135 -> 308` | `15 -> 24` | `12 -> 19` | `30 -> 235` | `63 -> 103` | `55 -> 96` | `141 -> 184` | **`451 -> 969`** (`2.15x`) |
| `modern` | `1,289 -> 1,288` | `979 -> 903` | `925 -> 904` | `626 -> 637` | `204 -> 212` | `535 -> 515` | `156 -> 165` | **`4,714 -> 4,624`** (`0.98x`) |
| **Region Total** | **`14,876 -> 19,677`** | **`2,871 -> 2,977`** | **`1,147 -> 1,156`** | **`3,627 -> 4,648`** | **`572 -> 625`** | **`881 -> 871`** | **`1,854 -> 1,944`** | **`25,828 -> 31,898`** (`1.24x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `668` disjoint `_sK` cemetery sub-strata and `345` `p25` `00`-bin KDE anchors for `4,952` total KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `6,389` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`, `src/yCladeNormalizer.ts`):** Tightens `clearModernSingleCladeSpike` to `n >= 2` (`H22-A-06`); upgrades Track A vector deduplication to an exact `O(N)` 4-axis spatial-bucket check rejecting 1-LSB near-identical clones (`L_inf <= 0.00025` and `L2 < 0.0005`, removing `2,661` clones including `93` double-weighted KDE pairs while ranking pooled KDE-active cohorts first); canonicalizes `cgg_2_xxxxxx` to `cggxxxxxx` (`0` CGG duplicates); scopes generic trailing sample tokens by `(country, |dt| <= 1000 yr)` while keeping global accessions (`I*`, `VK*`, `RISE*`, `NEO*`, `CGG*`, `ERR/ERS/SRR*`, `HG/NA*`) globally unique; restricts MPI-EVA `_[a-f]0\d{3}` library stripping strictly to tokens directly following a sample ID (preserving all `I0xxx`/`S0xxx`/`M0xxx` IDs); preserves kinship tags (`to_pcw061_t2_pcw062`), sub-indices (`pg2012_*`, `uc12_*`, `unta58_*`), and study-scoped tokens (`*_saag`, `ukr*_i`, `*_srubnay`); uses non-self-pruning explicit Wave 3C provenance (`^w3c`) with structural `--from-existing-shards` fallback and NFD site folding; enforces full PhyloTree Build 17 mtDNA clade validation (`303` macro-haplogroup `I` cohorts and `+`/`-`/`@`/`*`/`'` subclades, `0` numeric/banned tokens); and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `31,898` cohorts / `102,208` individuals / `427` zero-orphan DOIs across `94` shards, `>= 4,934` KDE-active cohorts (`4,952` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`303` observed) plus `+`/`@` PhyloTree subclades, `>= 660` disjoint `_sK` sub-strata (`668` observed), non-vacuous structural legacy-pool overlap enforcement (`>= 10,000` indexed unpooled rows; `18,442` observed, `0` overlaps), `<= 1,850,000 B` (`< 45 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` 1-LSB 25D Track A vector clones (`L_inf <= 0.00025` and `L2 < 0.0005`), `0` canonical CGG / bin-renamed / AADR multi-extract / scoped trailing-token / unsuffixed-vs-suffixed / placeholder-site proximity `n = 1` duplicates, `0` raw DOI-slug or 3-char truncated `site` leaks, `0` numeric/invalid mtDNA keys, `0` modern `n >= 2` single-clade Y-DNA spikes (`H22-A-06`), and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-R2..R6`, `H22-A-06`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
