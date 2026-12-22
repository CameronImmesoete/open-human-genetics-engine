## Summary

<!-- Describe what this PR changes, why it is needed, and how it preserves pure-TypeScript client-side execution. -->

## Code Changes

- <!-- Key modules, algorithms, datasets, or scripts modified -->

## Mandatory Local Verification Gates

GitHub Actions is disabled for this personal repository; all local gates on Node `>=22.18.0` are authoritative and must pass cleanly before merge:

- [ ] `npm run lint` (`scripts/check-code-hygiene.mjs`: zero framework/DOM/network/eval/any/cycle violations, valid `.js` ESM specifiers)
- [ ] `npm run typecheck` (`tsc --noEmit` clean in strict `NodeNext` mode)
- [ ] `npm run build` (`dist/*.js` and `dist/*.d.ts` emitted cleanly with zero source maps)
- [ ] `npm run test:coverage` (unit, integration, empirical benchmark, schema/contract, `tests/mapMatrixAudit.test.mjs` every-map matrix invariants, property/fuzz, performance budgets, determinism, mutation, and `>= 85%` coverage thresholds)
- [ ] `npm run check:policy` (governance files, YAML frontmatter, writing style, safe-if-public doc rules, competitor-brand policy, Apache-2.0/NOTICE/CITATION parity, zero runtime dependencies, `check:all` ratchet)
- [ ] `npm run check:archaeogenetics` (`scripts/check-archaeogenetics.mjs`: 1900 CE Prussia `< 5%` Gothic, Polish Thracian `< 3%`, non-Lusatian Slavic territories, Roopkund-B 100% `excludeFromKde`, Morocco-in-Spain `= 0`, Sudan `<= 22.5 N`, exact `0.000000` `n = 1` KDE delta)
- [ ] `npm run check:leaks` (tracked and untracked repo files, zero secrets/OS paths/personal emails/source maps, `100%` `https://registry.npmjs.org/` lockfile provenance with integrity hashes)
- [ ] `gitleaks protect --staged --no-banner` (`0` findings)

<!-- Paste measured command outputs, test counts, coverage percentages, and latency timings here. -->

## Mandatory Multi-Pass Every-Map Matrix Inspection Gate (`m20-9`)

Required whenever a PR touches datasets, shards, presets, pinning (`src/knownGroupPinning.ts`), territories (`src/territories.ts`), advanced maps (`src/advancedMaps.ts`), centroid solvers (`src/solver.ts`), or demographic eras (`src/alternativeModernEras.ts`):

- [ ] `tests/mapMatrixAudit.test.mjs` passed across all `8` scopes x `4` ancient epochs x `2` granularities x `3` modern eras (`0` cross-epoch leaks, `0` `models: []` global admissions, `0` dead/stale `availSet` pins, `0` `NaN`/empty land cells, authentic regional geocoding, MENA `modern_1900` Anatolia/Pontus retained)
- [ ] Multi-pass redundant downstream visual inspection completed across rendered map views with `0` unaddressed cartographic anomalies

## Feature-Expansion and Ratchet Confirmation

- [ ] No gate, coverage floor, or latency budget in `docs/QUALITY_CONTRACT.md` was weakened, bypassed, or disabled
- [ ] New behavior includes deterministic regression tests (and mutation tests for security, leak, or policy changes)
- [ ] Any new ancient cohorts include verified peer-reviewed DOI citations in `src/citations.ts` with zero orphan references

## Documentation and Four-Way Sync

- [ ] Four-way sync verified: Code, Tests, Docs (`README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/QUALITY_CONTRACT.md`), and Plan/STATE (`docs/plans/<slug>.md`, `docs/STATE.md`)
- [ ] Safe-if-public prose verified on all touched Markdown files (YAML frontmatter on `docs/**/*.md`, zero banned dashes or filler words, zero private repo names or internal host references)

## Pre-Merge Review and Rollback

- [ ] Independent Code, Math, and Security/Zero-Leak review completed with `0` open MEDIUM or higher findings
- **Risks:** <!-- Note any downstream consumer API, numerical parity, or dataset impacts -->
- **Rollback:** Revert the squash commit on `main`.
