---
title: M89 Wave 3B .ohge v2 Shards Plan (v3.4.0)
audience: developer
last_reviewed: 2026-12-22
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3B `.ohge v2` Shards (`v3.4.0`)

## Scope

Upgrade the bundled strictly lazy `M89` `.ohge v2` binary archaeogenetic atlas under `shards/m89/` from Wave 3A (`22,847` cohorts / `95,949` unique individuals / `431` DOIs) to verified Wave 3B (`26,210` cohorts / `104,441` exact deduplicated unique individuals / `432` canonical lowercase-deduped peer-reviewed DOIs) while keeping `dist/index.js` at `0 B` eager root FLJS (`<= 1,500 B`), `26/26` G25-free firewalled subpaths, `175` subpath exports, `50` commercial-safe datasets in `src/licenseMeta.ts`, and `v2.2` lazy JS `<= 85,000 B`.

## Shipped Architecture and Metrics

| Metric | Target / Budget | Shipped (`v3.4.0`) |
| :--- | :--- | :--- |
| M89 `.ohge v2` shards + shared dictionary | `96` shards + `shared-dict.ohge`, `<= 1,250,000 B` | `96` shards (`49` Track A `1,010,614 B` + `47` Track B `153,741 B`) + `shared-dict.ohge` (`63,279 B`) = **`1,227,634 B`** (`46.84 B/cohort`) |
| Wave 3B unique cohorts and individuals | `26,210` cohorts / `104,441` individuals | **`26,210`** (`20,522` Track A / `85,576` inds + `5,688` Track B / `18,865` inds = **`104,441`**) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `<= 0.00015` | **`0.0000298`** (max axis error `0.00005`) |
| M89 canonical peer-reviewed DOIs | `432`, `0` preprints, `0` embargoed, `0` orphans | **`432`** (`0` preprints, `0` embargoed, `0` duplicate casings, `0` orphans) |
| Regional and epoch lift checkpoints | `south_asia = 1,043`, `sub_saharan_africa = 863`, `copper_bronze = 6,179`, `migration = 2,890`, `medieval = 3,431` | **`south_asia = 1,043`** (`+308` vs Wave 3A, `0` `GenomeAsia_*` or capital dumps), **`sub_saharan_africa = 863`**, **`copper_bronze = 6,179`**, **`migration = 2,890`**, **`medieval = 3,431`** |
| `n < 3` / outlier / diaspora KDE delta | `0.000000` | **`0.000000`** |
| Firewalled G25-free subpaths | `26/26` subpaths, zero G25 runtime imports | **`26/26` verified clean** by transitive-AST closure test |
| Eager root FLJS (`dist/index.js`) and `v2.2` lazy JS | `<= 1,500 B` / `<= 85,000 B` | **`1,176 B` / PASS** (`0 B` eager delta) |

## Verification Gates

- `tests/v300M89AndHardening.test.mjs`: decodes all `96` `.ohge v2` shards + `shared-dict.ohge`, asserts exact cohort (`26,210`), individual (`104,441`), DOI (`432`), scope (`south_asia = 1,043`, `sub_saharan_africa = 863`), and epoch (`copper_bronze = 6,179`, `migration = 2,890`, `medieval = 3,431`) totals, zero `GenomeAsia_*`, `0.000000` KDE delta, `<= 1,250,000 B` payload cap, `0 B` eager root FLJS, and fail-closed SRI + `AbortSignal` isolation.
- `scripts/check-archaeogenetics.mjs`: enforces all Wave 3B `.ohge v2` shard invariants, Q-13 country/capital centroid bans, zero preprints across all `36` citation tables, and `0.000000` KDE delta.
- `npm run check:all`, `node --disallow-code-generation-from-strings --test`, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
