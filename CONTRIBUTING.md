# Contributing to open-human-genetics-engine

## Outside contributions are closed; forks are welcome

Cameron Immesoete ([@CameronImmesoete](https://github.com/CameronImmesoete)) maintains this repository and does not accept outside contributions or external pull requests at this time.

The project is licensed under Apache-2.0. If you have an expansion, a new model, a dataset addition, or an improvement in mind, create and publish your own fork. Keep `LICENSE`, `NOTICE`, and `CITATION.cff` in your fork so the attribution stays intact.

## Maintainer and agent rules

The rest of this document applies to the maintainer and to autonomous agents working in this repository (formerly `g25-ancestry-engine`). Licensed under **Apache-2.0** (`LICENSE`) with mandatory attribution preserved in `NOTICE` and `CITATION.cff`.

## Prerequisites

- Node `>=22.18.0` (matching `.node-version`)
- npm (`package-lock.json` only; no `yarn.lock`)
- Clean git worktree on a feature branch named `user/CameronImmesoete/<description>`

## Workflow

1. **Plan first:** For new features, statistical models, dataset expansions, or contract changes, add or update a design plan under `docs/plans/<slug>.md` with required YAML frontmatter (`title`, `audience`, `last_reviewed`, `review_cadence_days`, `owner`).
2. **Implement cleanly:** Keep `src/` 100% pure TypeScript with zero runtime dependencies, zero React/Next/DOM/Node imports, zero network calls, and explicit `.js` ESM relative import specifiers so both `NodeNext` (`dist/`) and TypeScript bundlers resolve cleanly.
3. **Verify scientific provenance:** Every ancient cohort in `src/datasets.ts`, `src/shard*.ts`, and `src/prehistoricAtlasShard.ts` must map to a valid peer-reviewed DOI record in `src/citations.ts` (`376` zero-preprint primary entries, `527` unique DOIs across all six exported citation tables), and every citation record must be referenced by at least one cohort.
4. **Expand tests with behavior:** Add deterministic unit, property/fuzz, performance, and regression tests in `tests/engine.test.mjs` (and matrix invariants in `tests/mapMatrixAudit.test.mjs`) for every new feature or bug fix. Any security, leak, or policy rule change requires a matching mutation/false-green test.
5. **Run all local gates before pushing:**

```bash
npm run check:all
gitleaks protect --staged --no-banner
```

6. **Open a draft PR:** Fill out every section of `.github/PULL_REQUEST_TEMPLATE.md` with measured outputs, update `docs/STATE.md`, complete independent pre-merge review, resolve all review threads, and squash-merge into `main`.

## Mandatory Multi-Pass Every-Map Matrix Inspection Gate (`m20-9`)

Any pull request touching datasets, regional or epoch shards, presets, Known Group Pinning (`src/knownGroupPinning.ts`), People Group Territories (`src/territories.ts`), advanced maps (`src/advancedMaps.ts`), centroid solvers (`src/solver.ts`), or alternative modern demographic eras (`src/alternativeModernEras.ts`) must pass both:

1. **Automated Matrix Invariants (`tests/mapMatrixAudit.test.mjs`):** All `8` scopes x `4` ancient epochs x `2` granularities x `3` modern eras pass fail-closed checks for zero cross-epoch group leakage, zero `models: []` purity-rejected admission into Global centroids, zero dead/stale `availSet` pinning targets, zero `NaN` or empty land-grid cells, authentic regional geocoding, and MENA `modern_1900` Anatolia/Pontus retention.
2. **Multi-Pass Redundant Downstream Visual Inspection:** Complete independent visual inspection passes over rendered downstream map outputs before merge to confirm geographic truth across all scopes, epochs, granularities, and modern eras.

## Prohibited Changes

- Adding any runtime dependency to `package.json` `dependencies`
- Removing or weakening `LICENSE` (`Apache-2.0`), `NOTICE`, or `CITATION.cff`, or adding duplicate license files (`LICENSE.md`, `LICENSE.txt`, `LICENCE`, `COPYING`) or `yarn.lock`
- Weakening coverage thresholds, performance budgets, SAST checks, matrix invariants, or leak rules in `docs/QUALITY_CONTRACT.md`
- Committing non-public npm registry URLs, secrets, local OS paths, personal emails, or unverified citations
