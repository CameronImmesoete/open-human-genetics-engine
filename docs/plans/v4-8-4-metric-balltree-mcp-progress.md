---
title: Release v4.8.4 Exact Metric-Space Ball-Tree Index and MCP Progress/Cancellation
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.8.4: Exact Metric-Space Ball-Tree Index and MCP Progress/Cancellation

## Goal

Add an exact metric-space Ball-Tree nearest-neighbor index across both the zero-dependency pure TypeScript library (`src/metricIndex.ts`, strictly lazy `./metric-index` / `./metricIndex`, `0 B` eager root FLJS, G25-free) and the pure-NumPy Python companion (`scripts/ohge_metric_balltree.py`) for `50,000+` `25D` coordinate pools, wire exact Euclidean and Mahalanobis k-NN + batch matching into CLI `closest` and MCP `g25_closest`, add MCP `2024-11-05` streaming `notifications/progress` and cooperative `notifications/cancelled` (`-32800`) support across STDIO JSON-RPC framing plus cooperative `cancel_event` and `on_progress` hooks in `scripts/bam-pileup-project-openpca25.py`, and codify CPU-time benchmarking, cooperative job control, and clean-path public diff hygiene in `CONTRIBUTING.md`, `.github/copilot-instructions.md`, and `docs/QUALITY_CONTRACT.md` Section 10 (`0` shard/corpus edits).

## Design

1. **Pure-TS Exact Metric-Space Ball-Tree & MCP Protocol Helpers (`src/metricIndex.ts`):**
   - Contiguous `Float64Array` storage (`N * D` floats) + `Int32Array` original index map + iterative Quickselect farthest-pair partitioning (`leafSize = 32` default) with conservative `8 * Number.EPSILON` triangle-inequality pruning margins.
   - Exact Euclidean (`L2`) and exact Mahalanobis (`diagPrecision` via `computeDiagonalPrecision` or full symmetric positive-definite `precisionMatrix` via pure-TS Cholesky `M = L L^T`) with bit-exact IEEE-754 distance parity and deterministic `(distance, index)` tie-breaking against `bruteForceKnn`.
   - Exposes `BallTreeIndex` (`knn`, `radiusSearch`, `batchKnn`), `pairwiseDistance`, `computeDiagonalPrecision`, `bruteForceKnn`, `filterClosestReferences`, `rankClosestReferences`, `MetricSearchCancelledError`, and pure MCP helpers (`extractMcpProgressToken`, `formatMcpProgressNotification`, `parseMcpCancelledNotification`, `McpCancellationRegistry`).
2. **Pure-NumPy Python Companion & Harvester Hooks (`scripts/ohge_metric_balltree.py`, `scripts/bam-pileup-project-openpca25.py`):**
   - `MetricBallTree` (`knn`, `radius_search`, `batch_match`), `distances`, and `brute_force_knn` with `50,000 x 25D` bit-exact parity, `>= 85%` distance pruning, and deterministic CPU-time (`time.process_time()`) self-test.
   - Optional `cancel_event` (`threading.Event`) and `on_progress` callbacks in `harvest_manifest`.
3. **CLI & STDIO MCP Wiring (`bin/g25-cli.mjs`, `bin/g25-mcp.mjs`, `bin/shard-loader.mjs`):**
   - CLI `closest`: optional `--metric euclidean|mahalanobis` and `--use-index auto|balltree|bruteforce`.
   - MCP `g25_closest` / `ohge_closest`: optional `targets` batch (`1..64`), `metric`, `diagPrecision`, and `useIndex`.
   - STDIO transport (`attachStdioLoop` + `handleMcpMessage`): immediate cooperative `notifications/cancelled` delivery before queued chain execution (`-32800` error) and `notifications/progress` frame streaming for valid `params._meta.progressToken` (`-32602` on malformed tokens).

## Verification

- `tests/metricIndex.test.mjs` (`7` tests across `4` suites covering `0 B` eager root FLJS, G25-free closure, Euclidean/Mahalanobis Cholesky & diagonal bit-exact parity against independent quadratic-form oracles, `50,000 x 25D` `process.cpuUsage()` & `time.process_time()` pruning benchmark, CLI & STDIO MCP progress/out-of-band cancellation over `PassThrough`, and Python `--self-test` + live `harvest_manifest` cancellation/progress execution).
- Full gates: `npm run check:pre-crs`, `npm run check:all` (all 9 gates, `37` test files / `494` tests), and `gitleaks protect --staged --no-banner`.
