---
title: Release v4.11.1 Pure-TS bin/ Sub-Router Extraction and Test Parity Manifest Centralization
audience: both
last_reviewed: 2027-01-01
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.11.1: Pure-TS `bin/` Sub-Router Extraction and Test Parity Manifest Centralization

## Problem Statement

1. **`bin/` LOC Ratchet Saturation:** Prior to `v4.11.1`, `bin/` sat at `11,996 / 12,000` LOC (`4` LOC headroom; `bin/g25-mcp.mjs` at `5,417 / 5,450`, `bin/g25-cli.mjs` at `4,844 / 4,900`), leaving no safe room for new CLI/MCP commands without either weakening the ratchet or duplicating helper files inside `bin/`.
2. **Duplicated Version & Parity Literals Across Tests:** Package version, subpath export count, MCP tool count, CLI command count, dataset license count, and `nonPriorSet` core-module lists were duplicated across `19` test files, creating noisy multi-file churn on every release bump.

## Architecture Changes

1. **Pure-TypeScript `src/agent/` Registry and Frontier Sub-Router Layer (`0` `node:*` imports, `0 B` eager root FLJS):**
   - `src/agent/sharedEnums.ts`: Single source of truth for all `35` shared CLI/MCP domain enum lists, `VALID_*` Sets, and exact surrogate-pair-safe ES2022 `utf8ByteLength` (zero `Buffer` or `TextEncoder` globals).
   - `src/agent/mcpCoreToolSchemas.ts`: Pure-TS `buildCoreMcpTools(ctx)` and `CORE_OHGE_LEGACY_ALIASES` extracted verbatim from `bin/g25-mcp.mjs` (`1,472` net LOC reclaimed from `bin/g25-mcp.mjs`; `1,461` raw core-tool schema lines extracted).
   - `src/agent/mcpFrontierRouter.ts`: Pure-TS `V310`/`V320`/`V330` MCP tool schemas, mode allowlists, prototype-pollution/null/depth/byte-cap validators, and lazy dynamic dispatchers (`FRONTIER_MCP_TOOLS`, `executeFrontierMcpTool`).
   - `src/agent/cliRegistry.ts`: Pure-TS `BOOLEAN_FLAGS`, `GLOBAL_FLAGS`, `CORE_COMMAND_ALLOWED_FLAGS`, `parseCliArgv`, `validateCliCommandFlags`, and scalar/list parsers.
   - `src/agent/cliFrontierRouter.ts`: Pure-TS `V310`/`V320`/`V330` CLI command registries, JSON/numeric flag guards, and lazy dynamic dispatchers (`FRONTIER_CLI_COMMAND_NAMES`, `dispatchFrontierCli`).
   - `bin/v3{10,20,30}-{cli,mcp}.mjs` retained as thin compatibility re-export shims; `bin/` total LOC drops from `11,996` to `9,152` (**`2,844` LOC reclaimed**; `bin/g25-mcp.mjs` `5,417 -> 3,757`, `bin/g25-cli.mjs` `4,844 -> 4,278`), with `0 B` impact on `dist/index.js` and `prior59` untouched.
2. **Centralized Test Parity Manifest (`tests/helpers/parityManifest.mjs`):**
   - Exports pinned literals `EXPECTED_ENGINE_VERSION`, `EXPECTED_M89_CORPUS_VERSION`, `EXPECTED_EXPORT_COUNT`, `EXPECTED_MCP_TOOL_COUNT`, `EXPECTED_CLI_COMMAND_COUNT`, `EXPECTED_DATASET_LICENSE_COUNT`, `NON_PRIOR59_DIST_FILE_SET`, and `assertEnginePackageParity`.
   - Rewires all `19` test files to import pinned literals from `./helpers/parityManifest.mjs`, keeping strict non-tautological literal verification while collapsing future release parity updates to one file.

## Verification Plan

- `tests/agentSubRouters.test.mjs`: Verifies zero `node:*`/`Buffer` usage in `src/agent/`, `0 B` eager root FLJS, `bin/` LOC reclamation (`<= 9,600` LOC), exact UTF-8 byte lengths, fail-closed CLI/MCP validation edge cases, and centralized parity manifest alignment.
- Full local validation gates: `npm run check:pre-crs`, `npm run check:all`, and `gitleaks protect --staged --no-banner`.
