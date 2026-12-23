---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`): **`37,890` unique cohorts and individual burial pins** (`+12,028` net cohorts, `1.47x` vs `v3.4.2`, `3.18x` vs live `v2.8.0`) covering **`111,746` exact deduplicated unique individuals** (`+7,866` net individuals) across all `7` epochs and `7` macro-regions (`96` `.ohge v2` shards + `shared-dict.ohge`), with monotonic growth across all `49/49` epoch-by-region cells, zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`96`** (`49` TA + `47` TB) | Exact shard topology preserved |
| Total unique cohorts / individual pins | `25,828` | **`37,890`** | **`+12,062`** (`1.47x` vs `v3.4.2`, `3.18x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`29,133`** / **`89,909`** | **`+8,853` cohorts** / **`+4,742` inds** |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`8,757`** / **`21,837`** | **`+3,209` cohorts** / **`+3,124` inds** (`coords: null`) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`111,746`** | **`+7,866` individuals** (`0` double counting) |
| `shared-dict.ohge` bytes | `43,387 B` | **`40,840 B`** | **`-2,547 B`** smaller shared dictionary |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,351,900 B`** | `46.40 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`200,500 B`** | `22.90 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`96` shards + dict) | `1,208,561 B` | **`1,593,240 B`** | **`+384,679 B`** (`<= 1,850,000 B` ceiling, `< 1.60 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`42.05 B/cohort`** | **`-4.74 B/cohort`** (`31.89 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `96` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`432`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 4,423` | `502 -> 657` | `1 -> 1` | `539 -> 825` | `8 -> 9` | `60 -> 62` | `155 -> 178` | **`4,560 -> 6,155`** (`1.35x`) |
| `copper_bronze` | `3,862 -> 4,955` | `708 -> 838` | `49 -> 88` | `1,184 -> 1,769` | `33 -> 42` | `46 -> 47` | `161 -> 187` | **`6,043 -> 7,926`** (`1.31x`) |
| `iron_age` | `2,238 -> 3,691` | `384 -> 574` | `96 -> 103` | `743 -> 1,054` | `72 -> 77` | `51 -> 54` | `191 -> 240` | **`3,775 -> 5,793`** (`1.53x`) |
| `migration` | `2,132 -> 4,861` | `169 -> 193` | `27 -> 39` | `234 -> 366` | `79 -> 137` | `38 -> 39` | `234 -> 298` | **`2,913 -> 5,933`** (`2.04x`) |
| `medieval` | `1,925 -> 3,649` | `114 -> 177` | `37 -> 39` | `271 -> 339` | `113 -> 118` | `96 -> 122` | `816 -> 1,060` | **`3,372 -> 5,504`** (`1.63x`) |
| `early_modern` | `135 -> 334` | `15 -> 25` | `12 -> 19` | `30 -> 243` | `63 -> 113` | `55 -> 119` | `141 -> 219` | **`451 -> 1,072`** (`2.38x`) |
| `modern` | `1,289 -> 1,485` | `979 -> 1,156` | `925 -> 1,078` | `626 -> 714` | `204 -> 254` | `535 -> 634` | `156 -> 186` | **`4,714 -> 5,507`** (`1.17x`) |
| **Region Total** | **`14,876 -> 23,398`** | **`2,871 -> 3,620`** | **`1,147 -> 1,367`** | **`3,627 -> 5,310`** | **`572 -> 750`** | **`881 -> 1,077`** | **`1,854 -> 2,368`** | **`25,828 -> 37,890`** (`1.47x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `8,757` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler Hardening (`scripts/build-m89-ohge-v2-shards.mjs`):** Broadens the `Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire` (`1450 CE`) date guard to cover St. Rombout's burials, unconditionally expands leading 3-letter truncated country prefixes in `display` for `dKind = 0` compression recovery, and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `37,890` cohorts / `111,746` individuals / `432` zero-orphan DOIs, `<= 1,850,000 B` (`< 43 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all`, `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
