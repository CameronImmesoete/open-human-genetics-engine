---
title: M89 Wave 3A .ohge v2 Shards and Cycle 18/19 Hardening Plan (v3.0.0)
audience: developer
last_reviewed: 2026-12-21
review_cadence_days: 30
owner: CameronImmesoete
---

# M89 Wave 3A `.ohge v2` Shards and Cycle 18/19 Hardening (`v3.0.0`)

## Scope

1. **Deliverable A (`m89-2`):** Compile the verified, Q-01..Q-16 anti-anomaly quarantined Wave 3A archaeogenetics corpus (`22,847` cohorts, `95,949` exact unique individuals, `431` canonical lowercase-deduped peer-reviewed DOIs) into strictly lazy `.ohge v2` columnar shards under `shards/m89/` (`96` shards + `shared-dict.ohge`) within `<= 1,150,000 B` total payload, exact 25D quantization RMSE `<= 0.00015`, `0.000000` `n < 3` and outlier KDE surface delta, and `0 B` eager root FLJS.
2. **Deliverable B (`m28-44`):** Remediate all `13` verified engine findings from Cycle 18 Probe Beta (`H18-B-06`, `H18-B-07`, `H18-B-08`) and Cycle 19 Probe Beta (`H19-B-01` through `H19-B-10`) with permanent regression gates.

## Shipped Architecture and Metrics

| Metric | Target / Budget | Shipped (`v3.0.0`) |
| :--- | :--- | :--- |
| M89 `.ohge v2` shards + shared dictionary | `96` shards + `shared-dict.ohge`, `<= 1,150,000 B` | `96` shards (`49` Track A + `47` Track B) + `shared-dict.ohge` (`53,175 B`) = **`1,125,602 B`** (`49.27 B/cohort`) |
| Wave 3A unique cohorts & individuals | `22,847` cohorts / `95,949` individuals | **`22,847`** (`19,427` TA / `83,354` inds + `3,420` TB / `12,595` inds = **`95,949`**) |
| Track A 25D quantization RMSE (`scale = 10,000`) | `<= 0.00015` | **`0.0000298`** (max axis error `0.00005`) |
| M89 canonical peer-reviewed DOIs | `431`, `0` preprints, `0` embargoed, `0` orphans | **`431`** (`0` preprints, `0` embargoed, `0` duplicate casings, `0` orphans) |
| `n < 3` / outlier / diaspora KDE delta | `0.000000` | **`0.000000`** |
| `./phylotree-auditor` transitive closure (`H19-B-01`) | `< 100 KB`, 100% G25-free | **`4` modules (`73,412 B` / `73.4 KB`)**, zero G25 imports (down from `1.09 MB`) |
| Firewalled G25-free subpaths (`H19-B-01`, `H19-B-05`) | `13` subpaths, zero G25 runtime imports | **`13/13` verified clean** by transitive-AST closure test |
| `./rsid-explorer/non-clinical` (`H19-B-02`) | `rs1042713` and `rs17602729` excluded | **`89` non-clinical / `105` clinical-gated SNPs** |
| Eager root FLJS (`dist/index.js`) & `prior59` | `<= 1,500 B` / `<= 2,875,391 B` | **`1,176 B` / PASS** (`0 B` eager delta) |
| Registered datasets & subpath exports | `37` datasets, `147` exports | **`37` commercial-safe datasets, `147` exports** |

## Verification Gates

- `tests/v300M89AndHardening.test.mjs`: focused unit and contract coverage for `m89-2` and all `13` `H18-B-06..08` + `H19-B-01..10` fixes.
- `npm run check:all`: lint, typecheck, clean build, full 22-file coverage suite (`>= 85%` lines/functions), `check:policy` (including `src/**/*.ts` competitor-brand scan), `check:archaeogenetics` (M64 + M73 + M89 + Q-13 centroids + global 23-table preprint DOI gate), `check:no-genomes`, `check:bin-loc`, and `check:leaks`.
- `node --disallow-code-generation-from-strings` across ESM subpaths, `npm pack --dry-run`, and `gitleaks protect --staged --no-banner`.
