---
title: Release v4.8.3 W3C PROV-DM JSON-LD and RO-Crate 1.1 Reproducibility Envelopes
audience: both
last_reviewed: 2026-12-31
review_cadence_days: 90
owner: CameronImmesoete
---

# Release v4.8.3: W3C PROV-DM JSON-LD and RO-Crate 1.1 Reproducibility Envelopes

## Goal

Provide deterministic, pure-TypeScript, zero-dependency scientific reproducibility envelopes conforming to **W3C PROV-DM JSON-LD (`prov.jsonld`)** and **RO-Crate 1.1 (`ro-crate-metadata.json`)** across the library (`./provenance`), all `58` CLI commands (opt-in `--prov-out`), and all `52` STDIO MCP tools (opt-in `includeProvenance: true`), while keeping `0 B` eager root FLJS delta, zero corpus/shard modifications, and strict public Apache-2.0 privacy hygiene.

## Design

1. **Strictly Lazy Pure-TS Module (`src/provenance.ts`, exported via `./provenance`):**
   - Zero Node/DOM/React/Next/network imports and zero `datasets.js`/`shard*.js` transitive imports (100% G25-free).
   - Pure-TS UTF-8 encoding + FIPS 180-4 SHA-256 (`src/ohgeCrypto.ts`) over sorted-key canonical JSON (`canonicalizeJson`, `-0 -> 0` normalization, fail-closed rejection of `NaN`/`Infinity`, cycles, depth `> 64`, and prototype-pollution keys).
   - Deterministic corpus SHA-256 manifest snapshot (`buildCorpusManifestSnapshot`) over `OHGE_ENGINE_MANIFEST` + `M89_SHARD_MANIFEST` (`OpenPCA-25` basis SHA-256, `shared-dict.ohge`, all `86` M89 shards, and AADR MD5/DOI).
   - Fail-closed public hygiene firewall (`sanitizeProvenanceParameters`) replacing local OS paths, emails, secret prefixes, oversized payloads, and raw genomic/file parameters (`file`, `target`, `coords`, `genomeText`, etc.) with deterministic SHA-256 digests, and stripping provenance meta-flags so opting in never perturbs `inputSha256`.
   - Strict RFC 3339 UTC timestamp validation (`normalizeProvenanceTimestamp`) defaulting to deterministic epoch `'1970-01-01T00:00:00Z'` (`timestampMode: 'deterministic_epoch'`) when omitted.
   - Complete W3C PROV-DM JSON-LD (`prov.jsonld`), RO-Crate 1.1 (`ro-crate-metadata.json`), and tamper-detecting cross-link verifier (`verifyProvenanceEnvelope`).
2. **CLI and STDIO MCP Opt-In Wiring (`bin/provenance-io.mjs`, `bin/g25-cli.mjs`, `bin/g25-mcp.mjs`, `bin/path-jail.mjs`, `bin/shard-loader.mjs`):**
   - CLI: global opt-in `--prov-out <path>`, `--prov-format <both|prov|rocrate>`, and `--prov-timestamp <RFC3339-UTC>` across all `58` commands, enforcing native-realpath `OHGE_ALLOWED_ROOT`/`--allowed-root` and symlink rejection via `bin/path-jail.mjs`.
   - MCP: central schema wrapper `attachProvenanceSchema` and `executeTool` hook adding opt-in `includeProvenance`, `provenanceFormat`, and `provenanceTimestamp` across all `52` tools (including legacy `g25_*` / `ohge_*` aliases and delegated `v3.1.0`-`v3.3.0` tools) with zero output overhead when omitted.
   - Deduplicated lazy module loaders in `bin/shard-loader.mjs` so total `bin/` LOC stays strictly within the existing `12,000` ratchet without weakening any gate.

## Verification

- `tests/provenance.test.mjs` covering `0 B` eager root FLJS, G25-free closure, canonical JSON/SHA-256/timestamp boundaries, public hygiene redaction, W3C PROV-DM & RO-Crate 1.1 verification + tamper detection, CLI `--prov-out` determinism + path-jail/symlink rejection, and MCP `includeProvenance: true` across all `52` tool schemas + live core/delegated execution.
- Full local gates: `npm run check:pre-crs`, `npm run check:all` (all 9 chained gates), and `gitleaks protect --staged --no-banner`.
