---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`): **`36,903` unique cohorts and individual burial pins** (`+11,075` net cohorts, `1.43x` vs `v3.4.2`, `3.10x` vs live `v2.8.0`) covering **`108,998` exact deduplicated unique individuals** (`+5,118` net individuals, zero double counting) and **`5,099` KDE-active cohorts** (`+165` vs `v3.4.2`'s `4,934`) across all `7` epochs and `7` macro-regions (`96` `.ohge v2` shards + `shared-dict.ohge`), with all `7/7` epochs and all `7/7` macro-regions expanding in cohort density (`42/49` cells strictly expanded, `2` unchanged, and `5` deduplicated by `1` to `8` cohorts from strict sample-ID and cross-continental swap hygiene), zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`96`** (`49` TA + `47` TB) | Exact shard topology preserved |
| Total unique cohorts / individual pins | `25,828` | **`36,903`** | **`+11,075`** (`1.43x` vs `v3.4.2`, `3.10x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`28,802`** / **`88,963`** | **`+8,522` cohorts** / **`+3,796` inds** |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`8,101`** / **`20,035`** | **`+2,553` cohorts** / **`+1,322` inds** (`coords: null`) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`108,998`** | **`+5,118` individuals** (`0` double counting) |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`5,099`** | **`+165` active KDE anchors** (strict growth vs `v3.4.2`) |
| `shared-dict.ohge` bytes | `43,387 B` | **`33,290 B`** | **`-10,097 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,337,407 B`** | `46.43 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`190,533 B`** | `23.52 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`96` shards + dict) | `1,208,561 B` | **`1,561,230 B`** | **`+352,669 B`** (`<= 1,850,000 B` ceiling, `< 1.57 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`42.31 B/cohort`** | **`-4.48 B/cohort`** (`31.84 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `96` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`430`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 4,253` | `502 -> 636` | `1 -> 1` | `539 -> 806` | `8 -> 9` | `60 -> 59` | `155 -> 170` | **`4,560 -> 5,934`** (`1.30x`) |
| `copper_bronze` | `3,862 -> 4,734` | `708 -> 812` | `49 -> 87` | `1,184 -> 1,712` | `33 -> 42` | `46 -> 45` | `161 -> 153` | **`6,043 -> 7,585`** (`1.26x`) |
| `iron_age` | `2,238 -> 3,592` | `384 -> 546` | `96 -> 102` | `743 -> 1,011` | `72 -> 75` | `51 -> 54` | `191 -> 236` | **`3,775 -> 5,616`** (`1.49x`) |
| `migration` | `2,132 -> 4,767` | `169 -> 189` | `27 -> 39` | `234 -> 357` | `79 -> 114` | `38 -> 37` | `234 -> 290` | **`2,913 -> 5,793`** (`1.99x`) |
| `medieval` | `1,925 -> 3,610` | `114 -> 176` | `37 -> 37` | `271 -> 336` | `113 -> 112` | `96 -> 117` | `816 -> 1,039` | **`3,372 -> 5,427`** (`1.61x`) |
| `early_modern` | `135 -> 330` | `15 -> 25` | `12 -> 19` | `30 -> 241` | `63 -> 108` | `55 -> 111` | `141 -> 208` | **`451 -> 1,042`** (`2.31x`) |
| `modern` | `1,289 -> 1,485` | `979 -> 1,156` | `925 -> 1,078` | `626 -> 713` | `204 -> 254` | `535 -> 634` | `156 -> 186` | **`4,714 -> 5,506`** (`1.17x`) |
| **Region Total** | **`14,876 -> 22,771`** | **`2,871 -> 3,540`** | **`1,147 -> 1,363`** | **`3,627 -> 5,176`** | **`572 -> 714`** | **`881 -> 1,057`** | **`1,854 -> 2,282`** | **`25,828 -> 36,903`** (`1.43x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `740` disjoint `_sK` cemetery sub-strata and `390` Wave 3C `p25` `00`-bin KDE anchors for `5,099` total KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `8,101` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`):** Uses explicit Wave 3C row-ID provenance (`^w3c`) to prune superseded legacy pooled rows without deleting Wave 3C `p25` `00`-bin KDE anchors or disjoint `_sK` sub-strata, guards `n = 1` site-variant deduplication by placeholder-site plus `<= 0.05 deg` proximity so distinct named cemeteries are never merged, extends sample-ID deduplication to `CGG_2_xxxxxx`, AADR multi-library `s\d{4,6}_e*_l*` rows, and country-scoped lab IDs while preserving specific peer-reviewed paper DOIs over generic AADR fallback, rejects raw DOI-slug metadata and `Iraq_BakrAwa` date anachronisms, enforces full PhyloTree Build 17 mtDNA clade validation (preserving `317` macro-haplogroup `I` cohorts and `+`/`-`/`@`/`*`/`'` subclades while purging numeric coverage floats and `rCRS`/`Hindet`), broadens the `Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire` (`1450 CE`) date guard, makes `truncLead` and 3-char `site` expansion collision-safe against explicit allowed-country sets, and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `36,903` cohorts / `108,998` individuals / `430` zero-orphan DOIs, `>= 4,934` KDE-active cohorts (`5,099` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`317` observed) plus `+`/`@` PhyloTree subclades, `>= 700` disjoint `_sK` sub-strata (`740` observed), `<= 1,850,000 B` (`< 43 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` legacy pooled-vs-unpooled overlaps, `0` bin-renamed / `CGG_2_` / AADR multi-library / placeholder-site proximity `n = 1` duplicates, `0` raw DOI-slug or 3-char truncated `site` leaks, `0` numeric/invalid mtDNA keys, and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-R2-01..06`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
