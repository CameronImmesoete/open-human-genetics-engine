# Agent Guidelines

## Repository Overview

Standalone, zero-runtime-dependency, 100% client-side pure TypeScript population genetics, Global25 (G25), and local microarray analysis engine (`open-human-genetics-engine` `v2.6.1`, formerly `g25-ancestry-engine`, `85` `src/` modules including `v2.6.1` `m28-20` Cycle 8 Probe Beta hardening `H8-B-01..06` removing embargoed DOI `10.1038/s41586-026-10358-1` from `src/citations.ts`, ETL scripts, and all cohorts with permanent `EMBARGOED_DOI_SET` assertions across all `6` core exported citation tables, `-Math.expm1` 53-bit precision + `g = 1..50` ceiling in `src/ghostAncestors.ts`, `[-40, 5]` endmember bounds + finite-span guard in `src/paleodietCnv.ts`, fail-closed CLI short-flag/positional/`--json` parsing in `bin/g25-cli.mjs`, uniform fail-closed MCP top-level and array-element `null` rejection in `bin/g25-mcp.mjs`, and `-0` normalization across Studio 12 and 13 (`src/geneLanguageEntropy.ts`, `src/domesticateComigration.ts`, `src/adnaTaphonomy.ts`, `src/recombinationAtlas.ts`, `src/ancientPathogens.ts`), keeping `prior59` at `2,869,941 B <= 2,875,391 B` and Studio 12/13 lazy JS at `92,496 B <= 110 KB` at `0 B` eager root FLJS; `v2.6.0` `m55-2` strictly lazy All-Epoch 4-Tier Glottolog 5.4 Language Atlas via `./language-atlas`, `./languageAtlas`, `./language-atlas-shard`, and `./languageAtlasShard` (`110 -> 114` exports, `496` verified nodes across `40` families / `89` subfamilies / `209` parent languages / `158` dialects, `11` canonical checkpoints + `early_modern` bridge, `8` concordance cases, `79,585 B <= 85 KB` lazy JS, `0 B` eager root FLJS, `CC-BY-4.0` `LANGUAGE_ATLAS_LICENSE_ENTRIES`, `29` total datasets in `src/licenseMeta.ts`) + `m38-3` dedicated national `modern_2026` total-resident composites bringing Top-30 UN WPP country coverage to `30/30` (`136` `modern_2026` regions, `54` cosmopolitan hubs, `876` verbatim `sourceId`s, `77` zero-orphan `PRIMARY_STATISTICAL_SOURCES`, `tests/languageAtlasAndM383.test.mjs`), `v2.5.0` Studio 12 and 13 frontier genetics modules `m63-2`/`m63-5`/`m69-2`/`m69-3` via `16` strictly lazy dual subpaths (`./ancient-pathogens`, `./gene-language-entropy`, `./ghost-ancestors`, `./paleodiet-cnv`, `./recombination-atlas`, `./pangenome-bias`, `./domesticate-comigration`, `./adna-taphonomy` + camelCase aliases, `148` clean-room rows, `24` verified golden vectors, `21` unique DOIs, `92,496 B <= 110 KB` lazy JS, `0 B` eager root FLJS, `100%` commercial-safe `STUDIO_12_13_LICENSE_ENTRIES`, `H8-A-02` zero-embargo `170`-DOI `rsidExplorerShard`, and `tests/studio12And13.test.mjs`), `v2.4.1` `m28-17` `H7-A-01..07` hardening on top of `v2.4.0` `M64` 10x sample expansion and fail-closed `.ohge` v1 binary shards via strictly lazy `./ohge-decode`, `./ohge-crypto`, `./m64-manifest`, `./m64-citations`, `./m64-loader`, and `./m64-shards/*` shipping `94` Tier 1B pooled `.ohge` shards under `shards/m64/` totaling `793,403 B <= 950 KB` raw and `97,815 B <= 110 KB` lazy JS at `0 B` eager root FLJS covering `+3,029` Track A 25D-deduplicated calibrated 25D G25 pooled cohorts / `+7,363` net-new individuals + `7,391` Track B open-basis pooled cohorts / `24,446` verified burials across all `7` epochs including `prehistoric` and `early_modern`, `344` zero-orphan zero-preprint live-verified peer-reviewed primary DOIs, `"prepack": "npm run build"`, `SharedArrayBuffer` fallback + per-caller `AbortSignal` isolation, `maxOpenPcaSamples = 50_000` with `unit_sum_rms_normalized` scaling in `src/openBasisPane.ts`, `M64DatasetId` aligned to shipped shard paths in `src/licenseMeta.ts`, and `tests/ohgeV1AndM64.test.mjs`, `v2.3.2` Cycle 5 Probe Alpha territory, Kriging, pincer, and taxonomy fixes `H5-A-01` to `H5-A-12` plus permanent 9-gate `G1..G9` oracle, `v2.3.1` Cycle 4 adversarial hardening across all 17 engine findings `H4-A-01` to `H4-A-17` plus CLI/MCP non-clinical and license-meta exposure, `v2.3.0` `m66-2` global territory plausibility hardening with cross-epoch diaspora quarantine, group-aware Kriging, parent-coherent subgroup dominance, far-corner pincer guard, permanent 188-checkpoint `tests/territoryPlausibilityAudit.test.mjs` oracle, and `m68-1`/`m68-3` 3-axis Migration and Iron Age Iberian subgroup upgrades at `0 B` eager FLJS regression, alongside the strictly lazy `v2.2.0` `m59-3` cross-app contract subpaths `./parsers`, `./rsid-explorer/non-clinical`, and `./license-meta` plus `./shardAfrica` alias and permanent `m60-2` decoded-shard terminology gate at `0 B` eager root FLJS, alongside the strictly lazy `v2.1.0` Studio 11 frontier subpaths `./open-basis-pane`, `./frame-migration`, `./sex-biased-mobility`, and `./phylotree-auditor` (`<= 120 KB` combined raw JS, `21.4 KB` MIT-licensed PhyloTree `17.3` raw-DEFLATE shard `<= 38 KB`, `0 B` eager root FLJS) alongside the strictly lazy `m30-1` `./rsid-explorer` subpath with `194` verified `GRCh37` SNPs, `170` live zero-embargo Crossref DOIs, `50` opt-in consent-gated loci, `22` Ancient DNA Map links, `7` educational multi-SNP haplotype interpreters, and `18` `OD-N5-01` `PHARMWATCH` unassayed-LoF coverage panels compiled to `<= 65 KB` raw and `0 B` eager root FLJS, keeping the `59` prior `dist/*.js` modules strictly `<= 2,875,391 B` after raw-DEFLATE compilation; `11,912` verified cited cohorts across `70,139` core-epoch individuals plus the lazy `m26-2` prehistoric atlas shard covering `6` radiocarbon-dated slices from `5500 to 1000 BCE` with `1,326` folded cohorts across `4,199` deduplicated individuals, `2,201` Y-DNA, and `3,790` mtDNA calls compiled to `133,801` bytes / `130.7 KiB` raw and `99,905` bytes / `97.6 KiB` gz in `dist/prehistoricAtlasShard.js`; `2,971` Y-DNA-enriched regional shard cohorts after Wave 5A+5B+5C expansion, mega-cemetery trimmed-mean folding, and `m35-2` Gate 3C/3D zero-bullseye quarantine; `10,758` real AADR `v66.p1` PASS ancient mtDNA burials across `1,925` sites + `190` core modern baselines mapped to `44` active peer-reviewed regional mtDNA profiles via lazy `loadMtDnaBaselines()` / `./mtdna-baselines` powering all `5` maternal mirror map modes across `30` macro / `74` PhyloTree Build 17 subclades in `src/mtdna.ts`; `35` presets, `34` `ModernParentGroup` / `76` `ModernSubgroup`, `14` RFC 1951 raw-DEFLATE binary leaf sub-shards each `<= 112.6 KiB` raw and `845.3 KB` combined raw plus bounded raw-DEFLATE core `dist/datasets.js` at `127.4 KB` and SHA-256 bit-exact raw-DEFLATE static tables; `56/56` global Known Group Pinning default ON, Migration Period default, Red Sea/Black Sea/Caspian 24-bit biogeographic barriers, shared `CANONICAL_GROUP_SWATCHES` `CIELAB Delta-E2000 >= 20` palette; `m38-2` + `m38-3` simulated worldwide `modern_2026` total-resident demographic composites with `136` land-snapped regions (`30/30` Top-30 UN WPP countries), `54` cosmopolitan metro hubs, `876` clean single-macroGroup `sourceId`s weighting peer-reviewed reference cohorts, fractional multi-source KDE, and plurality striping alongside `modern_1900` with `47` composites backed by `77` zero-orphan `PRIMARY_STATISTICAL_SOURCES`; `380` zero-embargo primary `G25_CITATIONS` / `532` unique DOIs across six core citation tables plus `344` verified peer-reviewed primary DOIs (`+60` net-new) in `./m64-citations`, `170` verified DOIs in `./rsid-explorer`, `21` unique DOIs across Studio 12 and 13, and `18` verified primary DOIs across the four Studio 11 citation tables; typed-array `analyzeDuoGenomes`, fail-closed dual `OHGE_ALLOWED_ROOT`/`G25_ALLOWED_ROOT` `O(N)` STDIO MCP server with `35` tools (`ohge-mcp` + `g25-mcp`) and `41`-command CLI (`open-human-genetics` + `g25-engine`), 1-to-4-channel RGB Blend with `Affinity` default and `%` alt mode, HYDE 3.3 + Natural Earth overlays, `< 50 ms` LRU cache bound, and lazy `367` Famous Historical Figures) powering [immesoete.cam/tools/g25/](https://immesoete.cam/tools/g25/). See [README.md](README.md) for API overview, [docs/QUALITY_CONTRACT.md](docs/QUALITY_CONTRACT.md) for authoritative quality, security, coverage, and performance minimums, and [docs/STATE.md](docs/STATE.md) for shipped architecture and local verification gates.

## Open-Source License and Mandatory Attribution

`open-human-genetics-engine` (formerly `g25-ancestry-engine`) is licensed under **Apache-2.0** (`LICENSE`) with mandatory Section 4(d) attribution in `NOTICE` crediting Cam Immesoete (`https://immesoete.cam`) and `CITATION.cff` software citation metadata. `scripts/check-repo-policy.mjs` enforces `LICENSE` (`Apache-2.0`), `NOTICE`, `CITATION.cff`, and `package.json` `"license": "Apache-2.0"` parity while forbidding duplicate license files (`LICENSE.md`, `LICENSE.txt`, `LICENCE`, `COPYING`). Downstream websites (such as `https://immesoete.cam`) maintain their own separate copyright posture.

## Monthly Batched Dependency Maintenance

`.github/dependabot.yml` runs strictly on a monthly schedule (`interval: monthly`, `open-pull-requests-limit: 1`) with single catch-all groups for `minor`/`patch` dev-dependency updates and `security-updates`, ignoring `semver-major` bumps so security and build tooling stay current without PR notification spam.

## Four-Way Checks-and-Balances Contract

Every change moves **Code, Tests, Docs, and Plan/STATE** together so none self-certifies:

1. **Code:** Strict, pure TypeScript under `src/` with zero React, Next.js, DOM, network, or Node builtin imports, zero runtime dependencies, and explicit `.js` relative ESM specifiers.
2. **Tests:** All 6 chained gates in `npm run check:all`, covering unit, integration, empirical benchmark, contract/schema, property/fuzz, performance budgets, determinism, mutation/false-green, and coverage gates.
3. **Docs:** Keep `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/QUALITY_CONTRACT.md`, and `.github/copilot-instructions.md` aligned with code and budgets.
4. **Plan/STATE:** Create or update `docs/plans/<slug>.md` for features and architecture changes, and keep `docs/STATE.md` current.

Every floor and budget in [`docs/QUALITY_CONTRACT.md`](docs/QUALITY_CONTRACT.md) is a minimum, never a ceiling. Never weaken, skip, or disable a gate. Presence is enforced by [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md), and truthfulness is verified through independent pre-merge review.

## PR Rules

- One PR per branch, one branch per task
- Start PRs as drafts and complete every section of `.github/PULL_REQUEST_TEMPLATE.md`
- Never close a PR to open a replacement; fix in place
- Never push or force-push directly to `main`
- Squash merge only (`main` keeps linear history)
- Branches auto-delete after merge
- Branch naming: `user/CameronImmesoete/<description>`

## Personal-Local CI Policy and Local Validation Gates

GitHub Actions is disabled for this personal repository, so local validation gates on Node `>=22.18.0` are authoritative and must pass before pushing:

```bash
npm run check:all
gitleaks protect --staged --no-banner
```

`npm run check:all` runs:

```bash
npm run lint
npm run typecheck
npm run build
npm run test:coverage
npm run check:policy
npm run check:leaks
```

## Public-Repo Security and Hygiene Rules

This repository is public:

- Never commit secrets, credentials, API tokens, private keys, AWS ARNs, or `.env` files
- Never embed local OS paths, enterprise hostnames, private package feeds, private repository names, personal email addresses, or `sourceMappingURL` comments
- Never include AI model names, internal workstation/tool names, or open vulnerability counts in Markdown files
- Keep `dependencies` empty (`{}`) and keep `package-lock.json` at `100%` `https://registry.npmjs.org/` provenance with integrity hashes
- Every ancient cohort added to `src/datasets.ts`, `src/shard*.ts`, or `src/prehistoricAtlasShard.ts` must cite a Crossref-verified peer-reviewed DOI in `src/citations.ts` (`380` primary entries, `532` unique DOIs across all six exported citation tables) with zero orphan citation IDs
- Maintain direct technical prose across all Markdown files (YAML frontmatter on every `docs/**/*.md`, zero em dashes, zero en dashes, zero spaced double hyphens, zero banned filler words)

## Mandatory Multi-Pass Every-Map Matrix Inspection Gate (`m20-9`)

Any pull request touching `src/datasets.ts`, `src/shard*.ts`, `scripts/build-aadr-v17-corpus.mjs`, model presets (`G25_MODEL_PRESETS`), `src/knownGroupPinning.ts`, `src/territories.ts`, `src/advancedMaps.ts`, `src/solver.ts`, or `src/alternativeModernEras.ts` must pass two paired gates before merge:

1. **Automated Every-Map Matrix Invariants (`tests/mapMatrixAudit.test.mjs`):** Runs inside `npm test` and `npm run test:coverage` across all `8` scopes (`europe`, `global`, `mena`, `south_asia`, `east_asia`, `southeast_asia`, `sub_saharan_africa`, `americas`) x all `4` ancient epochs (`copper_bronze`, `iron_age`, `migration`, `medieval`) x both granularities (`parent`, `subgroup`) x all `3` modern eras (`indigenous`, `modern_1900`, `modern_2026`). Enforces zero cross-epoch group leakage in Global centroids and Hybrid Territories, zero purity-rejected (`models: []`) admission into Global centroids, zero dead or stale `availSet` pinning targets in `src/knownGroupPinning.ts`, zero `NaN` or empty land-grid cells on Hybrid Territories, Predominant Y-DNA, and People Group Territories, authentic regional geocoding (`French Alsace`, `English Cornwall`, and audited European provincial cohorts), and MENA `modern_1900` Western Anatolia and Pontus retention.
2. **Multi-Pass Redundant Downstream Visual Inspection:** Render and visually audit the live downstream map surfaces across multiple independent passes (regional and global scopes, parent and subgroup granularities, ancient epochs, modern eras, and Y-DNA modes) before merging so cartographic drift, centroid misplacement, or visual regressions cannot slip past scalar unit tests.
