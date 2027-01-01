# Contributing to open-human-genetics-engine

## Outside contributions are closed; forks are welcome

Cameron Immesoete ([@CameronImmesoete](https://github.com/CameronImmesoete)) maintains this repository and does not accept outside contributions or external pull requests beyond the maintainer at this time.

The project is licensed under Apache-2.0. If you have an expansion, a new model, a dataset addition, or an improvement in mind, create and publish your own fork. Keep `LICENSE`, `NOTICE`, and `CITATION.cff` in your fork so the attribution stays intact.

## Maintainer and agent rules

The rest of this document applies to the maintainer and to automated contributors working in this repository (formerly `g25-ancestry-engine`). Licensed under **Apache-2.0** (`LICENSE`) with mandatory attribution preserved in `NOTICE` and `CITATION.cff`.

## Prerequisites

- Node `>=22.18.0` (matching `.node-version`)
- npm (`package-lock.json` only; no `yarn.lock`)
- Clean git worktree on a dedicated feature branch

## Public Engineering Standard

Every pull request merged into `main` satisfies eight non-negotiable standards:

1. **Small, single-purpose Tier 1/2/3 PRs:** Keep every pull request focused on one clear goal and sized to `<= 15` non-data files. Classify risk as Tier 1 (docs or narrow hygiene), Tier 2 (bounded feature or bug fix), or Tier 3 (statistical model, shard/dataset schema, security boundary, or multi-module architecture). When binary shards or archive ledgers expand the diff, isolate data rebuilds from unrelated refactors and list the file breakdown in the PR body.
2. **Primary-source provenance, open license, and checksums:** Every dataset, shard, citation, and archive input must trace to a verified peer-reviewed DOI or primary open archive (`Apache-2.0`, `CC0-1.0`, `CC-BY-4.0`, `BSD-3-Clause`, `ISC`, or public INSDC/AADR/Poseidon release) with pinned SHA-256 or MD5 checksums (`src/manifest.ts`, `src/licenseMeta.ts`, `scripts/poseidon-community-archive.lock.json`). Zero synthetic approximations, zero unrefereed preprints, zero embargoed DOIs, and zero orphan citations.
3. **Adversarial RED tests before implementation:** Write failing adversarial RED tests first to reproduce the defect, boundary condition, or hostile input before implementing the fix, then verify the tests turn GREEN. Any security, leak, or policy rule change requires a matching mutation/false-green test.
4. **Deterministic domain and statistical invariants:** Keep `src/` 100% pure TypeScript with zero runtime dependencies, zero React/Next/DOM/Node imports, zero network calls, and explicit `.js` ESM relative specifiers so both `NodeNext` (`dist/`) and TypeScript bundlers resolve cleanly. Preserve bit-identical numerical outputs and pass all 9 local gates in `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:archaeogenetics`, `check:no-genomes`, `check:bin-loc`, `check:leaks`) plus `gitleaks protect --staged --no-banner`.
5. **Independent code and math review before merge:** Complete an independent pre-merge review covering code correctness, statistical and archaeogenetic math, security/zero-leak hygiene, and prose accuracy with `0` open MEDIUM or higher findings before squash-merging into `main`.
6. **Continuous regression shielding:** Every fixed defect, numerical edge case, or corpus anomaly adds a permanent regression test in `tests/` or a fail-closed gate in `scripts/check-archaeogenetics.mjs` so the defect class stays permanently closed.
7. **Deterministic CPU-time benchmarking and cooperative job control:** Benchmark performance-critical algorithms with deterministic CPU time (`process.cpuUsage()` in Node.js, `time.process_time()` in Python) and algorithmic work counters (such as distance evaluations or pruning ratios) rather than flaky wall-clock thresholds under host load. Long-running MCP tools, batch matchers, and remote alignment harvesters must support cooperative cancellation (`notifications/cancelled`, `AbortSignal`, `threading.Event`) and bounded progress notifications (`notifications/progress`, `onProgress`).
8. **Clean-path worktrees and strict public Apache-2.0 diff scrub:** Work from clean physical worktree paths free of path-normalization collisions and inspect every `git diff origin/main` before opening a pull request to verify zero local OS paths, drive letters, personal IDs, emails, secrets, or internal tooling names.

## Workflow

1. **Plan first:** For new features, statistical models, dataset expansions, or contract changes, add or update a design plan under `docs/plans/<slug>.md` with required YAML frontmatter (`title`, `audience`, `last_reviewed`, `review_cadence_days`, `owner`).
2. **Write RED tests, then implement cleanly:** Add failing adversarial tests first, then implement pure-TypeScript code under `src/` with zero runtime dependencies and explicit `.js` ESM relative import specifiers.
3. **Verify primary-source scientific provenance:** Every ancient cohort in `src/datasets.ts`, `src/shard*.ts`, `src/prehistoricAtlasShard.ts`, `shards/m64/`, `shards/m73/`, and `shards/m89/` must map to a valid peer-reviewed DOI record (`src/citations.ts`, `src/m64Citations.ts`, `src/m89Citations.ts`), carry verified open-license metadata and pinned checksums where fetched, and leave zero orphan citations and zero synthetic approximations.
4. **Lock regression coverage:** Add deterministic unit, property/fuzz, performance, domain-invariant, and regression tests under `tests/` (including matrix invariants in `tests/mapMatrixAudit.test.mjs`) for every new feature or bug fix.
5. **Run all 9 local gates before pushing:**

```bash
npm run check:all
gitleaks protect --staged --no-banner
```

6. **Open a PR and complete independent review:** Fill out every section of `.github/PULL_REQUEST_TEMPLATE.md` with measured outputs, update `docs/STATE.md`, complete independent code, math, security, and prose review with `0` open MEDIUM or higher findings, resolve all review threads, and squash-merge into `main`.

## Mandatory Multi-Pass Every-Map Matrix Inspection Gate (`m20-9`)

Any pull request touching datasets, regional or epoch shards, presets, Known Group Pinning (`src/knownGroupPinning.ts`), People Group Territories (`src/territories.ts`), advanced maps (`src/advancedMaps.ts`), centroid solvers (`src/solver.ts`), or alternative modern demographic eras (`src/alternativeModernEras.ts`) must pass both:

1. **Automated Matrix Invariants (`tests/mapMatrixAudit.test.mjs`):** All `8` scopes x `4` ancient epochs x `2` granularities x `3` modern eras pass fail-closed checks for zero cross-epoch group leakage, zero `models: []` purity-rejected admission into Global centroids, zero dead/stale `availSet` pinning targets, zero `NaN` or empty land-grid cells, authentic regional geocoding, and MENA `modern_1900` Anatolia/Pontus retention.
2. **Multi-Pass Redundant Downstream Visual Inspection:** Complete independent visual inspection passes over rendered downstream map outputs before merge to confirm geographic truth across all scopes, epochs, granularities, and modern eras.

## Prohibited Changes

- Adding any runtime dependency to `package.json` `dependencies`
- Removing or weakening `LICENSE` (`Apache-2.0`), `NOTICE`, or `CITATION.cff`, or adding duplicate license files (`LICENSE.md`, `LICENSE.txt`, `LICENCE`, `COPYING`) or `yarn.lock`
- Weakening coverage thresholds, performance budgets, SAST checks, matrix invariants, or leak rules in `docs/QUALITY_CONTRACT.md`
- Committing non-public npm registry URLs, secrets, local OS paths, personal emails, or unverified citations
