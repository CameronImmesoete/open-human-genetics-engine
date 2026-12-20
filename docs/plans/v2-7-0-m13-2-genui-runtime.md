---
title: Engine v2.7.0 Plan - M13-2 Native GenUI Declarative Runtime
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.7.0 Plan: Native GenUI Declarative Runtime (`m13-2`)

## Scope and Invariants

Ship `open-human-genetics-engine v2.7.0` (`m13-2`) adding the strictly lazy `./genui` declarative runtime (`src/genui/*.ts`, `8` pure TypeScript modules, `8` new subpath exports `114 -> 122`) at `0 B` eager root First-Load JS (`dist/index.js` unchanged at `1,176 B`, `prior59` untouched at `2,873,387 B <= 2,875,391 B`, `v2.2` lazy JS at `80,836 B <= 85,000 B`, zero runtime dependencies).

## Deliverables

1. **Closed 14-Component Declarative AST & Validator (`src/genui/schema.ts`, `src/genui/validator.ts`):**
   - `GENUI_SCHEMA_VERSION = 'genui.scene.v1'` and `GENUI_AST_LIMITS` (`maxDepth: 6`, `maxNodes: 64`, `maxTableCells: 180`, `maxTotalTextChars: 12_000`, `maxControlsPerBar: 12`, `maxHrefChars: 512`).
   - Closed 14-widget allowlist (`MetricStrip`, `AdmixtureBar`, `PcaMiniPlot`, `AtlasSnapshot`, `LineageStoryboard`, `TraitCard`, `RsidExplorerCard`, `CalculatorScenarioCard`, `CitationLedger`, `CaveatBanner`, `ComparisonTable`, `ControlBar`, `LocalFileDropzone`, `AudioSignalDeck`) with null-prototype re-materialization, deep `Object.freeze`, `-0` normalization, row-width parity, `AdmixtureBar` `sum <= 100.5`, unique `continentalAf.pop`, and per-segment `https://doi.org/` encoding rejecting `EMBARGOED_DOI_SET`.
   - `U081` anti-breakage primitives: FIPS 180-4 `createFrozenSnapshot` and `compareFrozenSnapshotToLive`, bounded `upcastGenUiScene` (`v0 -> v1`, idempotent `v1`, Layer 3 degraded fallback on `v1.x`, fail-closed on `v2+`), and 128-bit WebCrypto nonce-fenced `buildAgentRepairPrompt` with top-3 Levenshtein catalog suggestions.
2. **Privacy Firewall & Conduct Gate (`src/genui/privacy.ts`):**
   - Unified `H7-B-01` / `H3-B-06` delimiter-bounded `containsRawCoordinateVectorHardened`, Gate D `assertNoGenomicLeak` (allowing public `RsidExplorerCard` ref/alt prose while blocking personal SNP genotypes, 4-column DTC rows, headers, filenames, chromosome intervals, 25D coordinate dumps, and `ramOnlyTainted: true`), `H3-B-05` `quotePosixSingle` / `formatCoarseDistanceBand` / `stripGhostCoords` / `redactAiContextBlock`, and `auditGenUiConduct` (NFKC + confusable + leetspeak normalization, `AUTHOR_IMPERSONATION`, `M60` balanced terminology, and biological-determinism blocks).
3. **`M26` Storyboard Compiler, 10 Live Engine Builders, & Zero-JS Exporters (`src/genui/storyboard.ts`, `src/genui/builders.ts`, `src/genui/exporters.ts`, `src/genui/codec.ts`):**
   - `compileLineageStoryboard` with exact quadratic-to-cubic Bezier elevation (`h = min(8.0, 0.18 * L)`, `1e-3` deg rounding).
   - Typed builders for all 10 engine domains (`admixture`, `mtdna`, `ydna`, `prehistoric-atlas`, `demographics`, `m64-shards`, `rsid-explorer`, `pane`, `frame-lite`, `phylotree`) plus `validateGenUiCitations` unioning core, `M64`, `rsidExplorer`, Studio 11, and Language Atlas registries while blocking `EMBARGOED_DOI_SET` and historical-figure clade swaps.
   - Accessible SVG (`role="img"`, zero script or `foreignObject`), Markdown, and zero-JS CSP Print-Out HTML with forced white-paper `@media print` and immutable top/bottom Dual-Credit Cartouche.
   - Pure-TS `#genui=` codec (`10`-byte `GU` + CRC-32 envelope, pure-TS LZ77 fixed-Huffman raw-DEFLATE compressor, `1,600 B` hash budget, and fail-closed `48x` / `64 KiB` decompression-bomb guard across sync `inflateRaw` and async streaming `DecompressionStream`).
4. **Registry, Recursive Hygiene Audit, & CLI/MCP Tools (`src/licenseMeta.ts`, `scripts/`, `bin/`):**
   - Registers `genuiRuntime` (`Apache-2.0`, `commercialSafe: true`) in `src/licenseMeta.ts` (`30` total entries, `CanonicalDatasetId` unchanged at `9`).
   - Upgrades `scripts/check-code-hygiene.mjs` and `scripts/check-repo-policy.mjs` to recursively audit `src/**/*.ts`.
   - Wires fail-closed MCP tool `ohge_render_genui` (`+ g25_render_genui` alias; `36` tools) and CLI subcommand `genui` (`42` commands) through shared `bin/genui-runner.mjs`.

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/genui.test.mjs`
- `npm pack --dry-run --json` and `gitleaks protect --staged --no-banner`
