---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`, `H22-A-06`): **`29,191` unique cohorts and individual burial pins** (`+3,363` net cohorts, `1.13x` vs `v3.4.2`, `2.46x` vs live `v2.8.0`) covering **`91,022` exact deduplicated unique individuals** (`-12,858` net vs `v3.4.2` after purging `2,551` 1-LSB Track A vector clones, `620+` superseded `_SiteMean*`/placeholder-site/cross-track ancient legacy pools, `186` bin-stripped pooled placeholder-site duplicate pairs, `47` Italy `RMPR<N>` <-> `R<N>` duplicates, `17` AADR-flagged literal duplicate rows, `174` canonical CGG duplicates, `45` sign-flipped/double-BP Minotaur date defects, and legacy `_w5`/archive/multi-extract duplicates; zero double counting) and **`4,022` zero-duplicate KDE-active cohorts** across `94` `.ohge v2` shards + `shared-dict.ohge` (dropping `2` empty duplicate-only shards: `track-a-g25-pooled/prehistoric/south_asia.ohge` and `track-b-open-pooled/prehistoric/southeast_asia.ohge`), expanding `5/6` ancient/early-modern epochs and `3/7` macro-regions (`22/49` cells strictly expanded and `27` net-cleaned of pre-existing clones, superseded `_SiteMean*`/legacy pools, and duplicates), with zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`94`** (`48` TA + `46` TB) | `2` empty duplicate-only shards pruned |
| Total unique cohorts / individual pins | `25,828` | **`29,191`** | **`+3,363`** (`1.13x` vs `v3.4.2`, `2.46x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`24,120`** / **`75,227`** | **`+3,840` cohorts** / `-9,940` inds (zero clones/superseded pools) |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`5,071`** / **`15,795`** | `-477` cohorts / `-2,918` inds (`coords: null`, duplicate-pruned) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`91,022`** | `-12,858` net vs `v3.4.2` after purging clones and superseded `_SiteMean*`/legacy pools |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`4,022`** | `0` duplicate KDE pairs or superseded legacy pool double-weights |
| `shared-dict.ohge` bytes | `43,387 B` | **`28,381 B`** | **`-15,006 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,169,354 B`** | `48.48 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`142,938 B`** | `28.19 B/cohort` (vs `27.73 B/cohort`) |
| Total `.ohge v2` payload (`94` shards + dict) | `1,208,561 B` | **`1,340,673 B`** | **`+132,112 B`** (`<= 1,850,000 B` ceiling, `< 1.35 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`45.93 B/cohort`** | **`-0.86 B/cohort`** (`39.28 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000293`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `94` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`425`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,312` | `502 -> 488` | `1 -> 0` | `539 -> 627` | `8 -> 4` | `60 -> 40` | `155 -> 125` | **`4,560 -> 4,596`** (`1.01x`) |
| `copper_bronze` | `3,862 -> 3,636` | `708 -> 621` | `49 -> 75` | `1,184 -> 1,379` | `33 -> 29` | `46 -> 37` | `161 -> 129` | **`6,043 -> 5,906`** (`0.98x`) |
| `iron_age` | `2,238 -> 2,879` | `384 -> 427` | `96 -> 77` | `743 -> 850` | `72 -> 64` | `51 -> 45` | `191 -> 170` | **`3,775 -> 4,512`** (`1.20x`) |
| `migration` | `2,132 -> 3,767` | `169 -> 170` | `27 -> 34` | `234 -> 309` | `79 -> 92` | `38 -> 31` | `234 -> 220` | **`2,913 -> 4,623`** (`1.59x`) |
| `medieval` | `1,925 -> 2,716` | `114 -> 121` | `37 -> 31` | `271 -> 270` | `113 -> 96` | `96 -> 87` | `816 -> 841` | **`3,372 -> 4,162`** (`1.23x`) |
| `early_modern` | `135 -> 272` | `15 -> 22` | `12 -> 19` | `30 -> 230` | `63 -> 99` | `55 -> 94` | `141 -> 179` | **`451 -> 915`** (`2.03x`) |
| `modern` | `1,289 -> 1,244` | `979 -> 881` | `925 -> 887` | `626 -> 605` | `204 -> 203` | `535 -> 502` | `156 -> 155` | **`4,714 -> 4,477`** (`0.95x`) |
| **Region Total** | **`14,876 -> 17,826`** | **`2,871 -> 2,730`** | **`1,147 -> 1,123`** | **`3,627 -> 4,270`** | **`572 -> 587`** | **`881 -> 836`** | **`1,854 -> 1,819`** | **`25,828 -> 29,191`** (`1.13x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `622` disjoint `_sK` cemetery sub-strata and `324` `p25` `00`-bin KDE anchors for `4,022` zero-duplicate KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `5,071` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Single-Source-of-Truth Deduplication and Date Hygiene (`scripts/m89-dedup-helpers.mjs`, `scripts/build-m89-ohge-v2-shards.mjs`, `src/yCladeNormalizer.ts`):** Eliminates 3-way parity drift by importing all deduplication, accession, site-normalization, and linear O(L) regex helpers from `scripts/m89-dedup-helpers.mjs` across the compiler, `scripts/check-archaeogenetics.mjs`, and `tests/v350Wave3cScaling.test.mjs`. Tightens `clearModernSingleCladeSpike` to `n >= 2` (`H22-A-06`); repairs `12` sign-flipped BCE->CE Fischer 2022 French Iron Age (`10.1016/j.isci.2022.104094`), `33` BP-stored-as-BCE German Middle Neolithic (`10.1186/s13059-025-03509-6`), and `43` fallback `-200 BCE` `ITA_Rome_Imperial_*` dates; prunes all superseded `_SiteMean*`, `_(n=K)`, `_w5`, and placeholder-site ancient legacy pools symmetrically across Track A and Track B (including clamped `-3000 BCE` Chalcolithic `_SiteMean` pools and `China_Baligang_LN_Yangshao` cross-track overlaps) while reconciling contradicting `groupId (n=K) !== row.n` tags; canonicalizes Italy `RMPR<N>` <-> `italy:r<N>`, `cgg_2_xxxxxx -> cggxxxxxx`, dual-ID `_mer` merges (`joy006_029_mer`, `r37_r11115_mer`), `hgdp0xxxx`/`bon0xx`/`wc1`/`<tok>_iXXXX`, and strips `_rel<N>` kinship tags without creating bogus sample tokens; purges all AADR-flagged literal duplicate rows (`Possible_*_Duplicate`, `duplicateToWGS`); upgrades Track A vector dedup to exact `O(N)` 4-axis spatial buckets (`L_inf <= 0.00035` and `L2 < 0.0005`); enforces full PhyloTree Build 17 mtDNA clade validation (`259` macro-haplogroup `I` cohorts, `0` numeric/banned tokens) and zero orphan citations.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs` and `scripts/check-archaeogenetics.mjs`: both import `scripts/m89-dedup-helpers.mjs` directly and permanently enforce all `49` `7x7` Wave 3C coverage floors, exact `29,191` cohorts / `91,022` individuals / `425` zero-orphan DOIs across `94` shards, `>= 4,002` zero-duplicate KDE-active cohorts (`4,022` observed), `>= 250` mtDNA macro-haplogroup `I` cohorts (`259` observed) plus `+`/`@` PhyloTree subclades, `>= 607` disjoint `_sK` sub-strata (`622` observed), symmetric cross-shard and cross-track superseded ancient legacy pool enforcement (including `_SiteMean*`, `_w5`, and Track-A-pool/Track-B-unpooled symmetry) across `>= 10,000` indexed unpooled rows (`17,611` observed, `0` overlaps), `<= 1,850,000 B` (`<= 46.5 B/cohort`, `45.93` observed), `0.0000293 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` near-identical 25D Track A clones, `0` AADR literal duplicate rows (linear O(L) regex `< 50 ms`), `0` bin-stripped pooled placeholder duplicates, `0` prefix-superseded `n = 1` duplicates, `0` contradicting `groupId (n=K) !== row.n` tags, `0` sign-flipped Fischer 2022 / double-BP German MN / `-200 BCE` Imperial Rome dates, `0` modern `n >= 2` single-clade Y-DNA spikes (`H22-A-06`), and zero Y-DNA/display/date/vector defects.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
