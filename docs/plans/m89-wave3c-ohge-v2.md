---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`, `H22-A-06`): **`30,574` unique cohorts and individual burial pins** (`+4,746` net cohorts, `1.18x` vs `v3.4.2`, `2.57x` vs live `v2.8.0`) covering **`97,206` exact deduplicated unique individuals** (`-6,674` net vs `v3.4.2` after purging `2,591` 1-LSB Track A vector clones, `104` superseded placeholder-site and cross-track ancient legacy pools, `123` bin-stripped pooled placeholder-site duplicate pairs, `17` AADR-flagged literal duplicate rows, `174` canonical CGG duplicates, `45` sign-flipped/double-BP Minotaur date defects, and archive/multi-extract/trailing-site duplicates; zero double counting) and **`4,558` zero-duplicate KDE-active cohorts** across `94` `.ohge v2` shards + `shared-dict.ohge` (dropping `2` empty duplicate-only shards: `track-a-g25-pooled/prehistoric/south_asia.ohge` and `track-b-open-pooled/prehistoric/southeast_asia.ohge`), expanding all `6` ancient/early-modern epochs and `4/7` macro-regions (`25/49` cells strictly expanded and `24` net-cleaned of pre-existing clones, superseded legacy pools, and duplicates), with zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`94`** (`48` TA + `46` TB) | `2` empty duplicate-only shards pruned |
| Total unique cohorts / individual pins | `25,828` | **`30,574`** | **`+4,746`** (`1.18x` vs `v3.4.2`, `2.57x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`24,844`** / **`80,649`** | **`+4,564` cohorts** / `-4,518` inds (zero clones/superseded pools) |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`5,730`** / **`16,557`** | **`+182` cohorts** / `-2,156` inds (`coords: null`, duplicate-pruned) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`97,206`** | `-6,674` net vs `v3.4.2` after purging clones and superseded pools |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`4,558`** | `0` duplicate KDE pairs or superseded legacy pool double-weights |
| `shared-dict.ohge` bytes | `43,387 B` | **`29,816 B`** | **`-13,571 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,198,102 B`** | `48.23 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`156,303 B`** | `27.28 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`94` shards + dict) | `1,208,561 B` | **`1,384,221 B`** | **`+175,660 B`** (`<= 1,850,000 B` ceiling, `< 1.39 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`45.27 B/cohort`** | **`-1.52 B/cohort`** (`37.01 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `94` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`427`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,405` | `502 -> 535` | `1 -> 0` | `539 -> 671` | `8 -> 4` | `60 -> 40` | `155 -> 138` | **`4,560 -> 4,793`** (`1.05x`) |
| `copper_bronze` | `3,862 -> 3,849` | `708 -> 662` | `49 -> 81` | `1,184 -> 1,447` | `33 -> 30` | `46 -> 37` | `161 -> 129` | **`6,043 -> 6,235`** (`1.03x`) |
| `iron_age` | `2,238 -> 3,043` | `384 -> 455` | `96 -> 81` | `743 -> 884` | `72 -> 64` | `51 -> 46` | `191 -> 172` | **`3,775 -> 4,745`** (`1.26x`) |
| `migration` | `2,132 -> 4,011` | `169 -> 172` | `27 -> 34` | `234 -> 334` | `79 -> 94` | `38 -> 31` | `234 -> 225` | **`2,913 -> 4,901`** (`1.68x`) |
| `medieval` | `1,925 -> 2,948` | `114 -> 130` | `37 -> 31` | `271 -> 283` | `113 -> 105` | `96 -> 98` | `816 -> 874` | **`3,372 -> 4,469`** (`1.33x`) |
| `early_modern` | `135 -> 300` | `15 -> 22` | `12 -> 19` | `30 -> 230` | `63 -> 100` | `55 -> 95` | `141 -> 182` | **`451 -> 948`** (`2.10x`) |
| `modern` | `1,289 -> 1,244` | `979 -> 884` | `925 -> 890` | `626 -> 605` | `204 -> 203` | `535 -> 502` | `156 -> 155` | **`4,714 -> 4,483`** (`0.95x`) |
| **Region Total** | **`14,876 -> 18,800`** | **`2,871 -> 2,860`** | **`1,147 -> 1,136`** | **`3,627 -> 4,454`** | **`572 -> 600`** | **`881 -> 849`** | **`1,854 -> 1,875`** | **`25,828 -> 30,574`** (`1.18x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `633` disjoint `_sK` cemetery sub-strata and `324` `p25` `00`-bin KDE anchors for `4,558` zero-duplicate KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `5,730` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Single-Source-of-Truth Deduplication and Date Hygiene (`scripts/m89-dedup-helpers.mjs`, `scripts/build-m89-ohge-v2-shards.mjs`, `src/yCladeNormalizer.ts`):** Eliminates 3-way parity drift by importing all deduplication, accession, site-normalization, and linear O(L) regex helpers from `scripts/m89-dedup-helpers.mjs` across the compiler, `scripts/check-archaeogenetics.mjs`, and `tests/v350Wave3cScaling.test.mjs`. Tightens `clearModernSingleCladeSpike` to `n >= 2` (`H22-A-06`); repairs `12` sign-flipped BCE->CE Fischer 2022 French Iron Age (`10.1016/j.isci.2022.104094`) and `33` BP-stored-as-BCE German Middle Neolithic (`10.1186/s13059-025-03509-6`) Minotaur dates; prunes all superseded ancient legacy pools (both exact-site and placeholder/same-base-site `<= 0.05 deg`, within-track and cross-track); purges all AADR-flagged literal duplicate rows (`Possible_*_Duplicate`, `duplicateToWGS`); deduplicates bin-stripped (`_pYYYY(B)CE`) pooled (`n >= 2`) placeholder/same-base-site/parenthesized-region proximity pairs (`|dt| <= 25`, `<= 0.05 deg`) while preserving distinct named cemeteries; upgrades Track A vector dedup to exact `O(N)` 4-axis spatial buckets (`L_inf <= 0.00035` and `L2 < 0.0005`); canonicalizes `cgg_2_xxxxxx -> cggxxxxxx` and registers `hgdp0xxxx`/`bon0xx`/`wc1`/`vk347_v348_mer`/`<tok>_iXXXX`; scopes generic trailing tokens by `|dt| <= 1000` (or `<= 1500` at `<= 0.05 deg`); guards same-prefix `_mer` and `to_` kinship merges with exact `tokStart`; normalizes parenthesized/hyphen/dot burial IDs (`TU918(SX32)`, `XW-M1R18`) and strips `_bam`/`_flink`/`_ad`/`_wga`/`_sdg`/`_petrous`/`_v62`/post-sample descriptors; adds O(1) spatial-cell prefix-superseded `n = 1` pruning (digit-suffixed sites, non-digit echo suffixes like `Kennewick`/`Sidelkino`, reversed site token sets like `Pha Faen`); and enforces full PhyloTree Build 17 mtDNA clade validation (`268` macro-haplogroup `I` cohorts, `0` numeric/banned tokens) and zero orphan citations.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs` and `scripts/check-archaeogenetics.mjs`: both import `scripts/m89-dedup-helpers.mjs` directly and permanently enforce all `49` `7x7` Wave 3C coverage floors, exact `30,574` cohorts / `97,206` individuals / `427` zero-orphan DOIs across `94` shards, `>= 4,540` zero-duplicate KDE-active cohorts (`4,558` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`268` observed) plus `+`/`@` PhyloTree subclades, `>= 620` disjoint `_sK` sub-strata (`633` observed), cross-shard and cross-track superseded ancient legacy pool enforcement across `>= 10,000` indexed unpooled rows (`18,245` observed, `0` overlaps), `<= 1,850,000 B` (`<= 45.5 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` near-identical 25D Track A clones, `0` AADR literal duplicate rows (linear O(L) regex `< 50 ms`), `0` bin-stripped pooled placeholder duplicates, `0` prefix-superseded `n = 1` duplicates, `0` sign-flipped Fischer 2022 / double-BP German MN dates, `0` modern `n >= 2` single-clade Y-DNA spikes (`H22-A-06`), and zero Y-DNA/display/date/vector defects.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
