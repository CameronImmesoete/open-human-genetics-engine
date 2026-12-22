---
title: Standalone Extraction of g25-ancestry-engine
audience: both
last_reviewed: 2026-12-13
review_cadence_days: 180
owner: CameronImmesoete
---

# Standalone Extraction of g25-ancestry-engine

## Motivation

The Global25 population genetics engine, curated 135-cohort ancient reference corpus (`42` peer-reviewed studies), 94 geographically anchored modern averages, 25D cyclic Jacobi PCA solver, and pure-TypeScript Ordinary Kriging contour renderer have zero React, Next.js, or DOM dependencies. Publishing the computational engine as its own standalone, agentic-first repository (`CameronImmesoete/g25-ancestry-engine`) cleanly separates reusable population-genetics computation from website UI presentation while allowing [immesoete.cam](https://immesoete.cam/genetics/) to invoke a pinned revision directly.

## Architecture Decisions

1. **Zero Runtime Dependencies (`dependencies: {}`):** Keeps browser bundles compact, avoids server execution, and eliminates transitive runtime CVE churn. Only `typescript` exists in `devDependencies` (100% `https://registry.npmjs.org/` provenance, zero transitive packages).
2. **Dual ESM + Direct-Source Resolution:** Every relative import inside `src/*.ts` uses an explicit `.js` extension (`./types.js`, `./datasets.js`, etc.). Strict `NodeNext` `tsc` emits standards-compliant ESM `.js` + `.d.ts` files under `dist/`, and downstream TypeScript bundlers can also import `src/*.ts` directly via a pinned Git submodule without an extra build pipeline step.
3. **Four-Way Governance & Local Verification:** Mirrors the personal-local CI posture with squash-only merges, hardened `main` branch protection, anti-license posture (no `LICENSE` file), YAML-frontmattered docs, SAST/acyclicity linting, public-leak scanning, mutation tests, and `>= 85%` coverage thresholds enforced by `npm run check:all`.

## Rollout Plan

1. Verify `npm run check:all`, `gitleaks`, and independent Security/Zero-Leak + Code/Math reviews locally before creating the public GitHub repository.
2. Create `CameronImmesoete/g25-ancestry-engine` as public, push the verified initial `main` commit using a GitHub noreply author email, disable Actions per personal-local CI policy, apply squash-only merge settings and hardened `main` branch protection, and run the bootstrap compliance audit.
3. Mount `CameronImmesoete/g25-ancestry-engine` at a pinned commit inside the website consumer via Git submodule and verify live production deployment on `https://immesoete.cam`.
