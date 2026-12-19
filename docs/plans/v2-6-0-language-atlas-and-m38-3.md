---
title: Engine v2.6.0 Language Atlas and Top-30 Modern 2026 Completion Plan
audience: both
last_reviewed: 2026-12-19
review_cadence_days: 90
owner: CameronImmesoete
---

# Engine v2.6.0 Language Atlas and Top-30 Modern 2026 Completion Plan

## Goal

Release `open-human-genetics-engine v2.6.0` combining two hardened milestones with `0 B` eager root First-Load JS regression and `prior59 <= 2,875,391 B`:

1. **`m55-2`:** Strictly lazy All-Epoch 4-Tier Glottolog `5.4` Global Language Atlas (`./language-atlas`, `./languageAtlas`, `./language-atlas-shard`, `./languageAtlasShard`; `110 -> 114` exports) packing all `496` verified nodes, `11` canonical linguistic checkpoints plus continuous `early_modern` bridge, diachronic `anc` lineage chains, Glottocode and ISO `639-3` lookup, verified WCAG/SC 1.4.11/CVD swatches, `8` concordance case studies, and strict `CC-BY-4.0` attribution.
2. **`m38-3` (`U186`):** Dedicated national total-resident `modern_2026` demographic composites in `src/alternativeModernEras.ts` for all `10` previously unmapped (`Indonesia`, `Pakistan`, `Nigeria`, `Bangladesh`, `Philippines`, `DR Congo`, `Vietnam`, `Iran`, `Tanzania`, `Myanmar`) and `5` shared-regional (`Ethiopia`, `Kenya`, `Colombia`, `Sudan`, `Uganda`) Top-30 UN WPP countries, lifting direct Top-30 UN WPP `modern_2026` coverage to `30/30` (`100%`) with `0` `G1..G9` territory plausibility regressions.

## Deliverables

- **`scripts/build-language-atlas-shard.mjs` & `src/languageAtlasShard.ts`:** Deterministic offline compiler verifying `496/496` interior land coordinates via `worldGeo.isPointOnLand`, `0` duplicate IDs/cycles/orphan parents, `0` cross-branch Glottocode collisions (`dial_hy_western_1900 = homs1234`), `0` parent-child epoch violations, `0` `anc` chronology inversions, `0` M60 hits, and `496/496` WCAG `>= 4.55:1` + SC 1.4.11 rims `>= 4.56:1`, emitting a fail-closed `"G25L"` RFC-1951 raw-DEFLATE binary shard (`28,518 B` compressed, `41,652 B` compiled JS, `77,824 B` 4 KiB-aligned bomb ceiling).
- **`src/languageAtlas.ts`:** Pure browser-ESM zero-dependency query API (`37,933 B` compiled JS; `79,585 B <= 85 KB` combined lazy JS) exposing 4-tier tree traversal, all `12` epoch queries (`S1..modern_2026` + `early_modern`), `resolveEpochAttestation`, `resolveLinguisticYear`, `lookupLanguageByGlottocode`, `lookupLanguageByIso6393`, `getDiachronicAncestryChain`, `getDiachronicDescendants`, `getLanguageSwatch`, `searchLanguageAtlas`, `listLanguageConcordanceCases`, and `LANGUAGE_ATLAS_CITATIONS`.
- **`src/licenseMeta.ts` & `NOTICE`:** Registered `languageAtlas` (`LANGUAGE_ATLAS_LICENSE_ENTRIES`, `CC-BY-4.0`, Glottolog `5.4`, CLDF, WALS Online, ISO `639-3`; `29` total entries, `v2.2` lazy JS `80,332 B <= 85 KB`) and added explicit third-party attribution to `NOTICE`.
- **`src/alternativeModernEras.ts` (`m38-3`):** Expanded `modern_2026` from `121` to `136` total-resident composites (`54` cosmopolitan hubs, `876` verbatim `MODERN_POPULATIONS` `sourceId` references summing to `1.0000`, `77` zero-orphan `PRIMARY_STATISTICAL_SOURCES`, `79` maintenance manifest entries) via collision-free `"A26\n"` raw-DEFLATE compaction (`prior59 = 2,875,301 B <= 2,875,391 B`).
- **CLI & MCP Parity (`bin/shard-loader.mjs`, `bin/g25-cli.mjs`, `bin/g25-mcp.mjs`):** Added read-only `language-atlas` CLI command (`40 -> 41`) and read-only `ohge_language_atlas` MCP tool with `g25_language_atlas` alias (`34 -> 35`).
- **Verification Suite (`tests/languageAtlasAndM383.test.mjs`):** Locks all `m55-2` graph, chronology, Glottocode, land-mask, M60, WCAG/CVD, and fail-closed bomb invariants, all `30/30` Top-30 UN WPP `modern_2026` composites, and CLI/MCP integration.

## Verification Gates

- `npm run check:all` (`lint`, `typecheck`, `build`, `test:coverage >= 85%`, `check:policy`, `check:leaks`)
- `node --disallow-code-generation-from-strings --test tests/languageAtlasAndM383.test.mjs tests/overlays-eras.test.mjs tests/vectorCodec.test.mjs tests/studio12And13.test.mjs tests/v22Contracts.test.mjs tests/terminologyPolicy.test.mjs`
- `npm pack --dry-run --json`
- Independent whole-candidate `code-review-swarm` (`CODE >= 95/100 PASS`, `PROSE >= 95/100 PASS`, `0` Critical/High/Medium)
- `M34` `actions_enabled: false` verified on GitHub API
