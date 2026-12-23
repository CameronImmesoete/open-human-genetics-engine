---
title: M89 Wave 3C Individual-Level and Multi-Archive .ohge v2 Scaling Plan (v3.5.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3C Individual-Level and Multi-Archive `.ohge v2` Scaling (`v3.5.0`)

## Scope

Upgrade the strictly lazy `M89` `.ohge v2` columnar binary archaeogenetic atlas under `shards/m89/` from Wave 3B (`v3.4.2`: `25,828` cohorts / `103,880` unique individuals / `1,208,561 B`) to verified Wave 3C (`v3.5.0`, `m89-5`, `H22-A-06`): **`34,748` unique cohorts and individual burial pins** (`+8,920` net cohorts, `1.35x` vs `v3.4.2`, `2.92x` vs live `v2.8.0`) covering **`106,536` exact deduplicated unique individuals** (`+2,656` net individuals, zero double counting) and **`5,047` KDE-active cohorts** (`+113` vs `v3.4.2`'s `4,934`) across all `7` epochs and `7` macro-regions (`95` `.ohge v2` shards + `shared-dict.ohge`, dropping empty `track-b-open-pooled/prehistoric/southeast_asia.ohge` after deduplicating its `2` `_mnt` rows against Track A `Leang_Panninge_gup001`), with all `7/7` epochs and all `7/7` macro-regions expanding in cohort density (`38/49` cells strictly expanded, `2` unchanged, and `9` deduplicated by `1` to `25` cohorts from strict sample-ID, archive-suffix, multi-extract, and cross-continental swap hygiene), zero anomaly regressions, `0 B` eager root FLJS (`dist/index.js <= 1,500 B`), and `26/26` G25-free firewalled subpaths intact.

## Shipped Architecture and Compression Curve

| Metric | `v3.4.2` Baseline | `v3.5.0` Wave 3C | Delta / Notes |
| :--- | ---: | ---: | :--- |
| M89 `.ohge v2` shards | `96` (`49` TA + `47` TB) | **`95`** (`49` TA + `46` TB) | Empty `track-b/prehistoric/southeast_asia.ohge` pruned after `_mnt` dedup |
| Total unique cohorts / individual pins | `25,828` | **`34,748`** | **`+8,920`** (`1.35x` vs `v3.4.2`, `2.92x` vs `v2.8.0`) |
| Track A calibrated 25D cohorts / individuals | `20,280` / `85,167` | **`28,344`** / **`88,348`** | **`+8,064` cohorts** / **`+3,181` inds** |
| Track B open metadata cohorts / individuals | `5,548` / `18,713` | **`6,404`** / **`18,188`** | **`+856` cohorts** / **`-525` inds** (`coords: null`, duplicate-pruned) |
| Exact unique individuals (`sum(row.n)`) | `103,880` | **`106,536`** | **`+2,656` individuals** (`0` double counting) |
| Active KDE cohorts (`excludeFromKde = false`) | `4,934` | **`5,047`** | **`+113` active KDE anchors** (strict growth vs `v3.4.2`) |
| `shared-dict.ohge` bytes | `43,387 B` | **`33,279 B`** | **`-10,108 B`** smaller shared dictionary (numeric mtDNA purged, PhyloTree Build 17 preserved) |
| Track A `.ohge v2` shard bytes | `1,011,314 B` | **`1,321,150 B`** | `46.61 B/cohort` (down from `49.87 B/cohort`) |
| Track B `.ohge v2` shard bytes | `153,860 B` | **`167,188 B`** | `26.11 B/cohort` (down from `27.73 B/cohort`) |
| Total `.ohge v2` payload (`95` shards + dict) | `1,208,561 B` | **`1,521,617 B`** | **`+313,056 B`** (`<= 1,850,000 B` ceiling, `< 1.53 MB`) |
| Compressed density (`B/cohort`) | `46.79 B/cohort` | **`43.79 B/cohort`** | **`-3.00 B/cohort`** (`35.10 B` marginal cost per added cohort) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `0.0000298` | **`0.0000294`** | `<= 0.00015` (max axis error `0.00005`) |
| `n < 3` / outlier / diaspora KDE surface delta | `0.000000` | **`0.000000`** | Exact IEEE-754 zero across all `95` shards |
| Canonical peer-reviewed DOIs (`src/m89Citations.ts`) | `432` | **`429`** | `0` preprints, `0` embargoed, `0` orphans, `0` HTML entities |

## Complete `7 Epochs x 7 Macro-Regions` Before/After Matrix (`v3.4.2` -> `v3.5.0`)

*(Machine scope key `sub_saharan_africa` appears strictly inside code cells; display prose refers to West, East, Central, and Southern Africa.)*

| Epoch | `europe` | `mena` | `south_asia` | `east_asia` | `southeast_asia` | `sub_saharan_africa` | `americas` | Epoch Total (`v3.4.2` -> `v3.5.0`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `prehistoric` | `3,295 -> 3,677` | `502 -> 582` | `1 -> 1` | `539 -> 757` | `8 -> 7` | `60 -> 45` | `155 -> 159` | **`4,560 -> 5,228`** (`1.15x`) |
| `copper_bronze` | `3,862 -> 4,401` | `708 -> 791` | `49 -> 85` | `1,184 -> 1,629` | `33 -> 39` | `46 -> 43` | `161 -> 136` | **`6,043 -> 7,124`** (`1.18x`) |
| `iron_age` | `2,238 -> 3,465` | `384 -> 529` | `96 -> 101` | `743 -> 973` | `72 -> 68` | `51 -> 49` | `191 -> 176` | **`3,775 -> 5,361`** (`1.42x`) |
| `migration` | `2,132 -> 4,481` | `169 -> 187` | `27 -> 35` | `234 -> 352` | `79 -> 109` | `38 -> 34` | `234 -> 239` | **`2,913 -> 5,437`** (`1.87x`) |
| `medieval` | `1,925 -> 3,486` | `114 -> 175` | `37 -> 37` | `271 -> 328` | `113 -> 109` | `96 -> 100` | `816 -> 904` | **`3,372 -> 5,139`** (`1.52x`) |
| `early_modern` | `135 -> 312` | `15 -> 25` | `12 -> 19` | `30 -> 236` | `63 -> 104` | `55 -> 96` | `141 -> 185` | **`451 -> 977`** (`2.17x`) |
| `modern` | `1,289 -> 1,474` | `979 -> 1,154` | `925 -> 1,076` | `626 -> 710` | `204 -> 250` | `535 -> 632` | `156 -> 186` | **`4,714 -> 5,482`** (`1.16x`) |
| **Region Total** | **`14,876 -> 21,296`** | **`2,871 -> 3,443`** | **`1,147 -> 1,354`** | **`3,627 -> 4,985`** | **`572 -> 686`** | **`881 -> 999`** | **`1,854 -> 1,985`** | **`25,828 -> 34,748`** (`1.35x`) |

## Key Engineering Mechanisms and Fail-Closed Provenance

1. **Hybrid KDE-Anchor and Individual-Level Burial Unpooling (`m89-5`):** Ancient cemeteries and radiocarbon-dated burial groups are binned at `25`-year calibrated C14 resolution. Multi-burial sites (`n >= 6`) retain unbiased median `n = 4` KDE-eligible anchor strata (`excludeFromKde = false`, `effectiveN >= 3.0`, preserving `668` disjoint `_sK` cemetery sub-strata and `347` `p25` `00`-bin KDE anchors for `5,047` total KDE-active cohorts) while exposing the remaining dated burials as individually inspectable `n = 1` pins (`excludeFromKde = true`, exact `0.000000` KDE surface delta, zero individual double counting).
2. **Empirical Non-Centroid Site Geocoding and Multi-Archive Harvest:** Recovers verified AADR `v66.p1`, Poseidon Community and Minotaur Archive, peer-reviewed 2020 to 2026 open-access human archaeogenetic tables, and official calibrated 25D burial records using tight-cluster (`<= 2.5 deg`) empirical excavation and district coordinates with Natural Earth 1:50m land masking and zero country or capital centroid dumps.
3. **Fail-Closed Track B Procrustes `Q-11` Discipline (`m11-7` Gate 0):** Uncalibrated external 25D coordinate lists evaluated through `src/trackBProcrustes.ts` (`10`-fold stratified CV RMSE `0.0114` to `0.0169 >= 0.0040`) failed closed and were excluded. All `6,404` Track B cohorts remain strictly `basisCode = 0` (`metadata_only`, `coords: null`) with zero synthetic 25D vectors.
4. **Compiler and Hygiene Hardening (`scripts/build-m89-ohge-v2-shards.mjs`, `src/yCladeNormalizer.ts`):** Tightens `clearModernSingleCladeSpike` to `n >= 2` (`H22-A-06`) so sparse `n = 2..4` modern single-clade 100% Y-DNA spikes are cleared while keeping 25D autosomal coordinates intact; uses non-self-pruning explicit Wave 3C row-ID provenance (`^w3c`) with a structural `--from-existing-shards` fallback to prune superseded legacy pooled rows without deleting Wave 3C `p25` `00`-bin KDE anchors or disjoint `_s[1-9]\d?$` sub-strata; iteratively strips Minotaur (`_mnt`/`_ss_mnt`), bare MPI-EVA/Poseidon library, `.AG`/`.SG`/`.DG`, `_w5`, `_p0CE`, twin-extract, replicate `_1`, and truncated Wave 3C suffixes with NFD diacritic site folding while preserving study-disambiguated compound tokens (`*_saag`, `*_srubnay`); prunes carried-forward unsuffixed `n = 1` rows duplicating sample-suffixed `n = 1` burials (within-track and cross-track) while guarding site-variant `n = 1` deduplication by placeholder-site plus `<= 0.05 deg` proximity; extends sample-ID deduplication to `CGG_2_xxxxxx`, bounded `_e\d{1,2}` and `_p`-aware AADR multi-extract/multi-library `s\d{4,6}` rows (preserving 5-digit `E09569` IDs), `_b*e*l*` library tags, multi-letter/underscored/single-token sample IDs, and country-scoped lab IDs while preserving specific peer-reviewed paper DOIs over generic AADR fallback; rejects raw DOI-slug metadata and `Iraq_BakrAwa` date anachronisms; enforces full PhyloTree Build 17 mtDNA clade validation (preserving `305` macro-haplogroup `I` cohorts and `+`/`-`/`@`/`*`/`'` subclades while purging numeric coverage floats and `rCRS`/`Hindet`); broadens the `Belgium_Late_Medieval-Early_Modern_Holy_Roman_Empire` (`1450 CE`) date guard; makes `truncLead` and 3-char `site` expansion collision-safe against explicit allowed-country sets; and enforces zero orphan citations post-deduplication.

## Verification Gates

- `tests/v350Wave3cScaling.test.mjs`: permanently enforces all `49` `7x7` Wave 3C coverage floors, exact `34,748` cohorts / `106,536` individuals / `429` zero-orphan DOIs across `95` shards, `>= 4,934` KDE-active cohorts (`5,047` observed), `>= 260` mtDNA macro-haplogroup `I` cohorts (`305` observed) plus `+`/`@` PhyloTree subclades, `>= 660` disjoint `_sK` sub-strata (`668` observed), non-vacuous structural legacy-pool overlap enforcement (`>= 10,000` indexed unpooled rows; `18,240` observed, `0` overlaps), `<= 1,850,000 B` (`< 44 B/cohort`), `0.0000294 <= 0.00015` 25D RMSE, `0.000000` KDE delta, `0` bin-renamed / `CGG_2_` / AADR multi-extract / trailing-token / unsuffixed-vs-suffixed / placeholder-site proximity `n = 1` duplicates, `0` raw DOI-slug or 3-char truncated `site` leaks, `0` numeric/invalid mtDNA keys, `0` modern `n >= 2` single-clade Y-DNA spikes (`H22-A-06`), and zero Y-DNA/display/date/vector defects.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3C `7x7` floors, `CODE-V350-R2-01..06`, `CODE-V350-R3-01..03`, `CODE-V350-R4-01..04`, `CODE-V350-R5-01..02`, `H22-A-06`, `H21-A-01..06`, and `m95-5` invariants alongside M64, M73, and all `36` zero-preprint citation tables.
- Full `npm run check:all` (`28` test suites, `367` tests), `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
