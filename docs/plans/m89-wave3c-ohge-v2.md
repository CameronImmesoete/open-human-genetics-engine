---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`): **`36,983` unique cohorts and individual burial pins** (`+11,155` net cohorts, `1.43x` vs `v3.4.2`, `3.10x` vs live `v2.8.0`) covering **`108,026` exact deduplicated unique individuals** (`+4,146` net individuals, zero double counting) across all `7` epochs and `7` macro-regions (`96` `.ohge v2` shards + `shared-dict.ohge`), with `47/49` epoch-by-region cells strictly `>= v3.4.2` (and `2` ancient African cells cleaned of `4` duplicate rows while total African coverage grew `881 -> 1,057`, `1.20x`), zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`96`** (`49` TA + `47` TB) | Exact shard topology preserved |
| Total unique cohorts / individual pins | `25,828` | **`36,983`** | **`+11,155`** (`1.43x` vs `v3.4.2`, `3.10x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`28,747`** / **`88,431`** | **`+8,467` cohorts** / **`+3,264` inds** |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`8,236`** / **`19,595`** | **`+2,688` cohorts** / **`+882` inds** (`coords: null`) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`108,026`** | **`+4,146` individuals** (`0` double counting) |
| `shared-dict.ohge` bytes | `43,387 B` | **`31,510 B`** | **`-11,877 B`** smaller shared dictionary (numeric mtDNA purged) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,335,027 B`** | `46.44 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`190,835 B`** | `23.17 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`96` shards + dict) | `1,208,561 B` | **`1,557,372 B`** | **`+348,811 B`** (`<= 1,850,000 B` ceiling, `< 1.56 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`42.11 B/cohort`** | **`-4.68 B/cohort`** (`31.27 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `96` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`432`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 4,245` | `502 -> 646` | `1 -> 1` | `539 -> 805` | `8 -> 9` | `60 -> 60` | `155 -> 171` | **`4,560 -> 5,937`** (`1.30x`) |
| `copper_bronze` | `3,862 -> 4,826` | `708 -> 815` | `49 -> 83` | `1,184 -> 1,708` | `33 -> 40` | `46 -> 45` | `161 -> 182` | **`6,043 -> 7,699`** (`1.27x`) |
| `iron_age` | `2,238 -> 3,596` | `384 -> 557` | `96 -> 103` | `743 -> 1,010` | `72 -> 75` | `51 -> 52` | `191 -> 238` | **`3,775 -> 5,631`** (`1.49x`) |
| `migration` | `2,132 -> 4,728` | `169 -> 191` | `27 -> 38` | `234 -> 357` | `79 -> 125` | `38 -> 35` | `234 -> 293` | **`2,913 -> 5,767`** (`1.98x`) |
| `medieval` | `1,925 -> 3,575` | `114 -> 176` | `37 -> 37` | `271 -> 338` | `113 -> 113` | `96 -> 120` | `816 -> 1,040` | **`3,372 -> 5,399`** (`1.60x`) |
| `early_modern` | `135 -> 328` | `15 -> 25` | `12 -> 19` | `30 -> 242` | `63 -> 106` | `55 -> 112` | `141 -> 214` | **`451 -> 1,046`** (`2.32x`) |
| `modern` | `1,289 -> 1,485` | `979 -> 1,156` | `925 -> 1,078` | `626 -> 713` | `204 -> 253` | `535 -> 633` | `156 -> 186` | **`4,714 -> 5,504`** (`1.17x`) |
| **Region Total** | **`14,876 -> 22,783`** | **`2,871 -> 3,566`** | **`1,147 -> 1,359`** | **`3,627 -> 5,173`** | **`572 -> 721`** | **`881 -> 1,057`** | **`1,854 -> 2,324`** | **`25,828 -> 36,983`** (`1.43x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `8,236` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`):** Prunes superseded legacy `p100` pooled rows overlapping Wave 3C `p25`/individual unpooled cemeteries, deduplicates bin-renamed cohort pairs, extends sample-ID deduplication to `CGG_2_xxxxxx` and site-variant `n = 1` duplicates across both tracks, enforces strict PhyloTree mtDNA clade validation on `mtSubcladeShares` (purging `940` numeric coverage floats and `rCRS`/`Hindet` tokens), broadens the `Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire` (`1450 CE`) date guard, makes `truncLead` prefix expansion collision-safe against `normGeo.country`, and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `36,983` cohorts / `108,026` individuals / `432` zero-orphan DOIs, `<= 1,850,000 B` (`< 43 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` ancient pooled-vs-unpooled overlaps, `0` bin-renamed or `CGG_2_`/`n = 1` duplicates, `0` numeric/invalid mtDNA keys, and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-01..03`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
