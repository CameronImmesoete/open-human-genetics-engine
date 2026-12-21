---
title: Engine v2.8.1 Plan - Cycle 11 Probe Beta GenUI Security and Privacy Hardening (m28-27, H11-B-01..09)
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.8.1 Plan: Cycle 11 Probe Beta GenUI Security and Privacy Hardening (`m28-27`, `H11-B-01..09`)

## Scope and Invariants

Ship `open-human-genetics-engine v2.8.1` resolving all `9` verified findings (`2` `P0`, `4` `P1`, `3` `P2`) from the Cycle 11 Probe Beta adversarial audit of the lazy Native GenUI Declarative Runtime (`src/genui/*`, `bin/genui-runner.mjs`, `bin/g25-cli.mjs`) at `0 B` eager root First-Load JS (`dist/index.js` unchanged at `1,176 B`, `prior59` unchanged at `2,873,889 B <= 2,875,391 B`, `v2.2` lazy JS unchanged at `82,361 B <= 85,000 B`, `128` unchanged exports, zero runtime dependencies).

## Deliverables

1. **`H11-B-01` (`P0`, `src/genui/validator.ts`, `src/genui/privacy.ts`):** Validate every dynamic object key inside `cloneSafeUnknown` (`frozenSnapshot.blockOutputs`) and `ControlBar.controls[].presets[].values` via `readId` (enforcing `SAFE_ID_RE`, text budget accounting, control-char rejection, and `<= 64` chars), and emit every object key inside `collectStringLeaves` so both `scrubSceneForPrivacy` and `auditGenUiConduct` scan all keys.
2. **`H11-B-02` (`P0`, `src/genui/privacy.ts`, `src/genui/builders.ts`):** Replace partial delimiter splitting in `containsRawCoordinateVectorHardened` with regex numeric span extraction catching `~`, `*`, `@`, `^`, `+`, `'`, and contiguous negative runs (`-0.0123-0.0140-...`), run fixed-point percent-decoding up to `64` passes with mixed-`%` fallback, invoke coordinate and keyed-map scanning inside `assertNoGenomicLeak`, expand rsID/DTC/Y-SNP/filename patterns while disambiguating 2-letter gene symbols (`rs2282679 (gene GC)`) and requiring adjacent DTC header columns (zero false positives across all `194` `rsidExplorer` markers), and replace case-sensitive `val.includes('#target=')` in `redactAiContextBlock` with `/([#&?])target=[^\s&#]*/gi`.
3. **`H11-B-03` (`P1`, `src/genui/schema.ts`, `src/genui/validator.ts`, `src/genui/builders.ts`, `src/genui/exporters.ts`, `src/genui/privacy.ts`):** Add optional `fitDistanceBand` to `AdmixtureBarNode`, quantize private-target `AdmixtureBar.fitDistance` to coarse band midpoints (`0.0125`, `0.0375`, `0.075`) and render coarse bands in SVG/Markdown/HTML exporters when `privacyMode === 'private_redacted'`, coarsen private `PANE` sweep distances and `PhyloTree` candidate metrics when `includePrivateCoords === false`, and block `>= 12` high-precision non-geometry numeric entries across the entire scene and `frozenSnapshot.blockOutputs` in `private_redacted` mode.
4. **`H11-B-04` (`P1`, `src/genui/validator.ts`, `src/genui/builders.ts`, `src/genui/privacy.ts`):** Reject empty slash segments (`//`), trailing `/`, and `.`/`..` path segments before URL construction in `sanitizeExternalHref`, assert `URL.pathname` starts with `/10.\d{4,9}/`, check `EMBARGOED_DOI_SET` and `EMBARGOED_DOI_SHA256_SET` against normalized DOI paths, enforce canonical DOI checks in `buildM64ShardGenUiScene` and `validateGenUiCitations`, and scan every string leaf and key in `scrubSceneForPrivacy` and `auditGenUiConduct` via `containsEmbargoedDoi`.
5. **`H11-B-05` (`P1`, `src/genui/validator.ts`):** Validate `engineVersion` against `SEMVER_RE` and each `catalogIds` item against `SAFE_ID_RE` in `buildAgentRepairPrompt`, redact raw attacker values from validator error messages, and place `diagnostics` inside the 128-bit cryptographic nonce-fenced block so zero untrusted bytes appear above `startFence`.
6. **`H11-B-06` (`P1`, `src/genui/exporters.ts`, `src/genui/validator.ts`):** Escape Markdown link/bracket/HTML metacharacters (`\`, `[`, `]`, `(`, `)`, `` ` ``, `&lt;`, `&gt;`, and `|` in tables) and collapse `\r`/`\n` to spaces in `renderGenUiSceneMarkdown`, and reject `\r`/`\n` (`GENUI_NEWLINE_FORBIDDEN`) in single-line AST fields inside `validateGenUiSceneV1`.
7. **`H11-B-07` (`P2`, `src/genui/codec.ts`, `src/genui/schema.ts`, `src/genui/validator.ts`, `src/genui/privacy.ts`):** Validate `options.maxHashBytes` as an integer in `[64, MAX_GENUI_COMBINED_HASH_LENGTH]` in `decodeGenUiHash` and `decodeGenUiHashAsync`, reject non-zero trailing bits in `decodeBase64Url`, and consolidate lone UTF-16 surrogate replacement (`U+FFFD`) into shared `encodeUtf8Safe` (`src/genui/schema.ts`) used by `encodeUtf8Bytes`, `createFrozenSnapshot`, and DOI hashing.
8. **`H11-B-08` (`P2`, `src/genui/validator.ts`):** Enforce strict array+object nesting depth `<= 6` inside `frozenSnapshot.blockOutputs`, degrade invalid known-type `v1.x` nodes cleanly into Layer 3 `CaveatBanner` entries with collision-free unique `degraded_*` IDs inside `upcastGenUiScene`, validate `capturedAtIso`, `engineVersion`, and `aadrRelease` inside `createFrozenSnapshot`, and raise `maxNumericDiff` depth limit from `8` to `16`.
9. **`H11-B-09` (`P2`, `bin/genui-runner.mjs`, `bin/g25-cli.mjs`, `src/genui/storyboard.ts`, `src/genui/builders.ts`):** Enforce per-source allowed-key sets and strict non-empty string validation (`clade`, `focusCompositeId`, `variants`, `sampleId`, `target`, `preset`) in `bin/genui-runner.mjs`, wire `--clade`, `--focus-composite-id`, and `--sample-id` in `bin/g25-cli.mjs`, guard non-object transitions and out-of-range `lon`/`lat` endpoints (`[-180, 180]` / `[-85, 85]`) with `RangeError` in `src/genui/storyboard.ts`, and pad single-marker M64 `AtlasSnapshot` bounds around `(lon +/- 8, lat +/- 6)` clamped to map bounds.

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/genui.test.mjs`
- `npm pack --dry-run --json` and `gitleaks protect --staged --no-banner`
