---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`): **`36,123` unique cohorts and individual burial pins** (`+10,295` net cohorts, `1.40x` vs `v3.4.2`, `3.04x` vs live `v2.8.0`) covering **`108,203` exact deduplicated unique individuals** (`+4,323` net individuals, zero double counting) and **`5,092` KDE-active cohorts** (`+158` vs `v3.4.2`'s `4,934`) across all `7` epochs and `7` macro-regions (`96` `.ohge v2` shards + `shared-dict.ohge`), with all `7/7` epochs and all `7/7` macro-regions expanding in cohort density (`40/49` cells strictly expanded, `2` unchanged, and `7` deduplicated by `1` to `12` cohorts from strict sample-ID, multi-extract, and cross-continental swap hygiene), zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`96`** (`49` TA + `47` TB) | Exact shard topology preserved |
| Total unique cohorts / individual pins | `25,828` | **`36,123`** | **`+10,295`** (`1.40x` vs `v3.4.2`, `3.04x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`28,685`** / **`88,843`** | **`+8,405` cohorts** / **`+3,676` inds** |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`7,438`** / **`19,360`** | **`+1,890` cohorts** / **`+647` inds** (`coords: null`) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`108,203`** | **`+4,323` individuals** (`0` double counting) |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`5,092`** | **`+158` active KDE anchors** (strict growth vs `v3.4.2`) |
| `shared-dict.ohge` bytes | `43,387 B` | **`33,316 B`** | **`-10,071 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,333,565 B`** | `46.49 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`183,182 B`** | `24.63 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`96` shards + dict) | `1,208,561 B` | **`1,550,063 B`** | **`+341,502 B`** (`<= 1,850,000 B` ceiling, `< 1.56 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`42.91 B/cohort`** | **`-3.88 B/cohort`** (`33.17 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `96` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`430`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,952` | `502 -> 604` | `1 -> 1` | `539 -> 763` | `8 -> 9` | `60 -> 56` | `155 -> 168` | **`4,560 -> 5,553`** (`1.22x`) |
| `copper_bronze` | `3,862 -> 4,659` | `708 -> 797` | `49 -> 87` | `1,184 -> 1,664` | `33 -> 39` | `46 -> 44` | `161 -> 149` | **`6,043 -> 7,439`** (`1.23x`) |
| `iron_age` | `2,238 -> 3,540` | `384 -> 540` | `96 -> 101` | `743 -> 990` | `72 -> 70` | `51 -> 49` | `191 -> 219` | **`3,775 -> 5,509`** (`1.46x`) |
| `migration` | `2,132 -> 4,746` | `169 -> 187` | `27 -> 39` | `234 -> 351` | `79 -> 112` | `38 -> 35` | `234 -> 277` | **`2,913 -> 5,747`** (`1.97x`) |
| `medieval` | `1,925 -> 3,600` | `114 -> 175` | `37 -> 37` | `271 -> 335` | `113 -> 112` | `96 -> 108` | `816 -> 1,000` | **`3,372 -> 5,367`** (`1.59x`) |
| `early_modern` | `135 -> 330` | `15 -> 25` | `12 -> 19` | `30 -> 237` | `63 -> 107` | `55 -> 101` | `141 -> 199` | **`451 -> 1,018`** (`2.26x`) |
| `modern` | `1,289 -> 1,481` | `979 -> 1,154` | `925 -> 1,076` | `626 -> 710` | `204 -> 250` | `535 -> 633` | `156 -> 186` | **`4,714 -> 5,490`** (`1.16x`) |
| **Region Total** | **`14,876 -> 22,308`** | **`2,871 -> 3,482`** | **`1,147 -> 1,360`** | **`3,627 -> 5,050`** | **`572 -> 699`** | **`881 -> 1,026`** | **`1,854 -> 2,198`** | **`25,828 -> 36,123`** (`1.40x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `740` disjoint `_sK` cemetery sub-strata and `390` Wave 3C `p25` `00`-bin KDE anchors for `5,092` total KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `7,438` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`):** Uses explicit Wave 3C row-ID provenance (`^w3c`) with a structural `--from-existing-shards` fallback to prune superseded legacy pooled rows without deleting Wave 3C `p25` `00`-bin KDE anchors or disjoint `_sK` sub-strata, prunes carried-forward unsuffixed `n = 1` rows duplicating sample-suffixed `n = 1` burials (within-track and cross-track) while guarding site-variant `n = 1` deduplication by placeholder-site plus `<= 0.05 deg` proximity so distinct named cemeteries are never merged, extends sample-ID deduplication to `CGG_2_xxxxxx`, AADR multi-extract/multi-library `s\d{4,6}_y*_e*(_l*)?` rows, `_b*e*l*` library tags, and country-scoped lab IDs while preserving specific peer-reviewed paper DOIs over generic AADR fallback, rejects raw DOI-slug metadata and `Iraq_BakrAwa` date anachronisms, enforces full PhyloTree Build 17 mtDNA clade validation (preserving `317` macro-haplogroup `I` cohorts and `+`/`-`/`@`/`*`/`'` subclades while purging numeric coverage floats and `rCRS`/`Hindet`), broadens the `Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire` (`1450 CE`) date guard, makes `truncLead` and 3-char `site` expansion collision-safe against explicit allowed-country sets, and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `36,123` cohorts / `108,203` individuals / `430` zero-orphan DOIs, `>= 4,934` KDE-active cohorts (`5,092` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`317` observed) plus `+`/`@` PhyloTree subclades, `>= 700` disjoint `_sK` sub-strata (`740` observed), non-vacuous structural legacy-pool overlap enforcement (`>= 10,000` indexed unpooled rows; `17,594` observed, `0` overlaps), `<= 1,850,000 B` (`< 43 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` bin-renamed / `CGG_2_` / AADR multi-extract / unsuffixed-vs-suffixed / placeholder-site proximity `n = 1` duplicates, `0` raw DOI-slug or 3-char truncated `site` leaks, `0` numeric/invalid mtDNA keys, and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-R2-01..06`, `CODE-V350-R3-01..03`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
