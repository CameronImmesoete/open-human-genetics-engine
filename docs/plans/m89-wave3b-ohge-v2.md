---
title: M89 Wave 3B .ohge v2 Shards Plan (v3.4.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3B `.ohge v2` Shards (`v3.4.0`)

## Scope

Upgrade the bundled strictly lazy `M89` `.ohge v2` binary archaeogenetic atlas under `shards/m89/` from Wave 3A (`22,847` cohorts / `95,949` unique individuals / `431` DOIs) to verified Wave 3B (`26,100` cohorts after pruning `110` cross-track individual sample-ID duplicates / `104,331` exact deduplicated unique individuals / `432` canonical lowercase-deduped peer-reviewed DOIs, with `823` truncated 3-letter country prefixes expanded, `12` sign-flipped Cuban/Mexican longitudes repaired, placeholder `ND` quarantined, and misrouted India/Africa/MENA/Portugal cohorts re-routed) while keeping `dist/index.js` at `0 B` eager root FLJS (`<= 1,500 B`), `26/26` G25-free firewalled subpaths, `175` subpath exports, `50` commercial-safe datasets in `src/licenseMeta.ts`, and `v2.2` lazy JS `<= 85,000 B`.

## Shipped Architecture and Metrics

| Metric | Target / Budget | Shipped (`v3.4.0`) |
| :--- | :--- | :--- |
| M89 `.ohge v2` shards + shared dictionary | `96` shards + `shared-dict.ohge`, `<= 1,250,000 B` | `96` shards (`49` Track A `1,009,290 B` + `47` Track B `157,645 B`) + `shared-dict.ohge` (`63,147 B`) = **`1,230,082 B`** (`47.13 B/cohort`) |
| Wave 3B unique cohorts and individuals | `>= 26,000` cohorts / `>= 104,000` unique individuals | **`26,100`** (`20,522` Track A / `85,576` inds + `5,578` deduplicated Track B / `18,755` inds = **`104,331`**) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `<= 0.00015` | **`0.0000298`** (max axis error `0.00005`) |
| M89 canonical peer-reviewed DOIs | `432`, `0` preprints, `0` embargoed, `0` orphans | **`432`** (`0` preprints, `0` embargoed, `0` duplicate casings, `0` orphans) |
| Regional and epoch lift checkpoints | `south_asia >= 1,043`, `sub_saharan_africa >= 863`, `americas >= 1,861`, `copper_bronze`, `migration`, `medieval` | **`south_asia = 1,161`** (`+426` vs Wave 3A, `0` `GenomeAsia_*` or capital dumps), **`sub_saharan_africa = 889`**, **`americas = 1,873`**, **`copper_bronze = 6,148`**, **`migration = 2,867`**, **`medieval = 3,424`** |
| Cross-track sample-ID dedup and scope routing | `0` cross-track sample-ID dups, `0` truncated countries, `0` misrouted/sign-flipped rows | **`0` cross-track sample-ID dups** (`110` pruned), **`0` truncated 3-letter countries** (`823` expanded), **`0` sign-flipped/misrouted rows** |
| `n < 3` / outlier / diaspora KDE delta | `0.000000` | **`0.000000`** |
| Firewalled G25-free subpaths | `26/26` subpaths, zero G25 runtime imports | **`26/26` verified clean** by transitive-AST closure test |
| Eager root FLJS (`dist/index.js`) and `v2.2` lazy JS | `<= 1,500 B` / `<= 85,000 B` | **`1,176 B` / PASS** (`0 B` eager delta) |

## Verification Gates

- `tests/v300M89AndHardening.test.mjs`: decodes all `96` `.ohge v2` shards + `shared-dict.ohge`, asserts exact cohort (`26,100`), individual (`104,331`), DOI (`432`), frozen `byScope` (`south_asia = 1,161`, `sub_saharan_africa = 889`, `americas = 1,873`), and `byEpoch` (`copper_bronze = 6,148`, `migration = 2,867`, `medieval = 3,424`) totals, zero `GenomeAsia_*`, zero truncated 3-letter countries, zero placeholder `ND` labels, zero cross-track sample-ID duplicates, zero sign-flipped Americas rows, `0.000000` KDE delta, `<= 1,250,000 B` payload cap, `0 B` eager root FLJS, and fail-closed SRI + `AbortSignal` isolation.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3B `.ohge v2` shard invariants, cross-track sample-ID dedup, worldScope/hemisphere routing, Q-13 country/capital centroid bans, zero preprints across all `36` citation tables, and `0.000000` KDE delta.
- `npm run check:all`, `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
