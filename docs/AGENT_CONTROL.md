---
title: Agent Control, CLI, and Local MCP Server Guide
audience: both
last_reviewed: 2026-12-22
review_cadence_days: 90
owner: CameronImmesoete
---

# Agent Control, CLI, and Local MCP Server Guide

`open-human-genetics-engine` (formerly `g25-ancestry-engine`) exposes three local-first control surfaces for operators, researchers, and AI coding agents:

1. **Zero-Dependency Node CLI (`bin/g25-cli.mjs` + `bin/v310-cli.mjs` + `bin/v320-cli.mjs` + `bin/v330-cli.mjs` / `open-human-genetics`, backwards-compatible alias `g25-engine`):** deterministic command-line access (`58` commands, sharing `bin/shard-loader.mjs`, `bin/genui-runner.mjs`, `bin/v310-cli.mjs`, `bin/v320-cli.mjs`, `bin/v330-cli.mjs`, and `bin/path-jail.mjs`, with fail-closed rejection of unknown short flags, stray positionals, and missing flag values before `--json`, `--allowed-root` / dual `OHGE_ALLOWED_ROOT` or `G25_ALLOWED_ROOT` Windows-safe `fs.realpathSync.native` path jail, `--scope <worldScope>` across all `8` World Scopes, `--era indigenous|modern_1900|modern_2026`, `--include-periphery`, `'ancestral'` Y-DNA granularity, `structured-coalescent-iicr`, `adna-capture-bias`, `centromere-hor-dynamics`, `xpar-dosage-evolution`, `mitonuclear-disequilibrium`, `roh-endogamy-lab`, `pca-missingness-lab`, `qpadm-fdr-ssl-auditor`, `herv-k-phylogeny`, `imputation-bias-lab`, `multi-ancestry-finemap`, `radiocarbon-reservoir-bayes`, `track-b-procrustes`, `demographics`, `mtdna`, `prehistoric-atlas`, `rsid-explorer`, `open-basis-pane`, `frame-migration`, `sex-biased-mobility`, `phylotree-audit`, `m64-shards`, `ancient-pathogens`, `gene-language-entropy`, `ghost-ancestors`, `paleodiet-cnv`, `recombination-atlas`, `pangenome-bias`, `domesticate-comigration`, `adna-taphonomy`, `language-atlas`, `genui`, `arg-tree-explorer`, `archaic-deserts`, `selection-sv-lab`, `identifiability`, `chronology`, `duo-phase`, `atlas`, `trait-map`, and lazy `--extended` viewport-aware regional and Europe epoch sub-shard loading across `11,887` combined folded cohorts and `69,619` core-epoch individuals plus `96` cleaned Tier 1B `.ohge` v1 M64 pooled shards).
2. **Zero-Dependency Local STDIO MCP Server (`bin/g25-mcp.mjs` + `bin/v310-mcp.mjs` + `bin/v320-mcp.mjs` + `bin/v330-mcp.mjs` / `ohge-mcp`, backwards-compatible alias `g25-mcp`):** JSON-RPC 2.0 Model Context Protocol (`2024-11-05`) server exposing `52` typed tools over STDIO (supporting both strictly `O(N)` chunked NDJSON and multi-header `Content-Length:` framing rejecting duplicate headers with `-32600` and preserving exact `MAX_RPC_FRAME_BYTES` bodies across header overhead, uniform fail-closed `null` rejection on non-nullable JSON Schema properties and nested arrays/objects plus top-level `arguments: null`, `MAX_PENDING_REQUESTS = 64` `stdin.pause()`/`resume()` backpressure, fail-closed dual `OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` native realpath path jail rejecting unset roots or external paths with `PATH_OUTSIDE_ALLOWED_ROOT` and single-fd `O_NOFOLLOW` bounded file reads, `ohge_structured_coalescent_iicr`, `ohge_adna_capture_bias`, `ohge_centromere_hor_dynamics`, `ohge_xpar_dosage_evolution`, `ohge_mitonuclear_disequilibrium`, `ohge_roh_endogamy_lab`, `ohge_pca_missingness_lab`, `ohge_qpadm_fdr_ssl_auditor`, `ohge_herv_k_phylogeny`, `ohge_imputation_bias_lab`, `ohge_multi_ancestry_finemap`, `ohge_radiocarbon_reservoir_bayes`, `ohge_track_b_procrustes`, `ohge_modern_demographics`, `ohge_mtdna`, `ohge_prehistoric_atlas`, `ohge_rsid_explorer`, `ohge_open_basis_pane`, `ohge_frame_migration`, `ohge_sex_biased_mobility`, `ohge_phylotree_audit`, `ohge_m64_shards`, `ohge_ancient_pathogens`, `ohge_gene_language_entropy`, `ohge_ghost_ancestors`, `ohge_paleodiet_cnv`, `ohge_recombination_atlas`, `ohge_pangenome_bias`, `ohge_domesticate_comigration`, `ohge_adna_taphonomy`, `ohge_language_atlas`, `ohge_render_genui`, `ohge_arg_tree_explorer`, `ohge_archaic_deserts`, `ohge_selection_sv_lab` plus transparent `g25_*` / `ohge_*` alias resolution, and lazy shard/baseline loading) with zero external npm dependencies.
3. **Browser Agent Mode (`immesoete.cam/genetics/`):** structured in-tab control via `window.__G25_AGENT__`, WebMCP (`navigator.modelContext`), and a client-side Bring Your Own Key (BYOK) agent console running on the visitor's own credentials.

## 1. Local Installation and Build

Requires Node `>=22.18.0` (matching `.node-version`).

```bash
git clone https://github.com/CameronImmesoete/open-human-genetics-engine.git
cd open-human-genetics-engine
npm ci
npm run build
```

Verify the full local quality, security, and leak gate before distributing or linking binaries:

```bash
npm run check:all
```

Optional: link the package locally to put `open-human-genetics` (and legacy `g25-engine`) plus `ohge-mcp` (and legacy `g25-mcp`) on your `PATH`, or invoke the scripts directly with `node`:

```bash
npm link
open-human-genetics help
# Legacy alias also preserved:
g25-engine help
# Or run directly without linking:
node bin/g25-cli.mjs help
```

## 2. Node CLI Reference (`open-human-genetics` / `g25-engine` / `node bin/g25-cli.mjs`)

Every command accepts `--json` for structured JSON output and returns exit code `0` on success or exit code `1` with structured JSON error output on `stderr` when `--json` is set.

| Command | Purpose | Key Flags |
|---|---|---|
| `help` | Print command summary | `--json` |
| `catalog` | Query world scopes, epochs, groups, trait maps, modern populations, ancient cohorts, stats, `license_meta`, or `m64_shards` manifest | `--kind`, `--scope`, `--epoch`, `--query`, `--limit`, `--extended` |
| `list-epochs` | List all 5 map epochs and cohort counts | `--scope`, `--extended`, `--json` |
| `list-groups` | List comparison groups | `--epoch iron_age`, `--granularity parent\|subgroup`, `--scope`, `--include-periphery`, `--extended` |
| `list-haplogroups` | List Macro (`11` Europe / `22` Global), Deep Subclade (`25` Europe / `39` Global), or Ancestral Y-DNA keys | `--granularity macro\|subclade\|ancestral`, `--scope`, `--include-periphery` |
| `list-traits` | List `180` verified SNP trait markers (`10` domains, `34` subgroups) | `--category physical\|nutrition_fitness\|sleep_neuro\|pharmacogenomics\|health_awareness` |
| `list-historical` | List all `14` verified peer-reviewed sequenced historical figures | `--json` |
| `territories` | Compute People Groups territorial horizons across all `5` epochs and modern demographic eras | `--epoch`, `--era indigenous\|modern_1900\|modern_2026`, `--granularity parent\|subgroup`, `--region`, `--scope`, `--include-periphery`, `--extended` |
| `admixture` | Run 16-run simplex admixture fit across all `35` presets | `--target`, `--scope`, `--preset`, `--granularity`, `--adc`, `--exclude`, `--add`, `--include-periphery` |
| `ghost` | Subtract one component and refit residual ghost | `--target`, `--subtract`, `--scope`, `--preset`, `--granularity`, `--adc` |
| `closest` | Rank closest modern and/or ancient populations | `--target`, `--period all\|modern\|ancient`, `--scope`, `--limit`, `--query`, `--extended` |
| `kriging` | Net Greater declustered Ordinary Kriging distance summary (top 12 anchors + contour count) | `--target`, `--epoch`, `--era indigenous\|modern_1900\|modern_2026`, `--region`, `--scope`, `--max-dist`, `--include-periphery`, `--include-grid`, `--extended` |
| `pies` | Geographic ancestry pie breakdowns (parent or subgroup on all 5 epochs and modern demographic eras) | `--epoch`, `--era indigenous\|modern_1900\|modern_2026`, `--basis`, `--region`, `--scope`, `--granularity`, `--adc`, `--include-periphery`, `--limit` |
| `ydna` | Single- or multi-clade Net Greater global Y-DNA Kriging frequency summary | `--clades`, `--epoch`, `--granularity macro\|subclade\|ancestral`, `--region`, `--scope`, `--include-periphery`, `--extended` |
| `migration` | First-derivative temporal migration flow (`t1 -> t2`) | `--from`, `--to`, `--group` + `--basis` + `--adc` OR `--clades`, `--granularity`, `--region`, `--scope`, `--include-periphery` |
| `trait-map` | Geographic & temporal Trait Map Kriging surface and group breakdown (`15` traits) | `--trait`, `--epoch`, `--region`, `--scope`, `--granularity`, `--include-periphery`, `--include-grid`, `--extended`, `--limit` |
| `gedmatch` | Convert pasted K13/K15/K36 admixture output to simulated G25 | `--input` OR `--file`, `--kit`, `--allowed-root` |
| `estimate-ancestry` | Estimate weighted-average G25 from known ancestry percentages or dialects | `--input`, `--label`, `--extended` |
| `genome` | Local 4-column TSV / 5-column split-allele / CSV / VCF genome analysis (40 MB cap) | `--file` OR `--demo`, `--allowed-root` |
| `identifiability` | Gram `kappa(A)`, collinear pairs, 5-pt ADC sparkline, Frank-Wolfe missing ghosts, and `qpAdm` R script | `--target`, `--preset`, `--granularity`, `--adc`, `--exclude`, `--add`, `--max-ghosts`, `--right-outgroups`, `--extended` |
| `chronology` | IntCal20 radiocarbon window (`61`-bin histogram + Urnfield/Hallstatt notes) and optional `12`-bin burial timeline | `--center-year`, `--half-window`, `--target`, `--top-k`, `--scope`, `--region`, `--limit`, `--extended` |
| `duo-phase` | Local 2-file KING kinship, shared IBS segments, Mendelian duo phasing + parental G25 ghosts, mtDNA macro scan, admixture clock, and sex-bias index | `--primary` OR `--primary-demo`, `--relative` OR `--relative-demo`, `--primary-label`, `--relative-label`, `--allowed-root` |
| `atlas` | Multi-epoch autosomal/Y-DNA/mtDNA migration arrow atlas or Hybrid Territory / RGB Blend / Predominant Y-DNA & mtDNA summary | `--mode`, `--kind`, `--step-mode`, `--from`, `--to`, `--epoch`, `--era`, `--basis`, `--keys`, `--granularity`, `--region`, `--scope`, `--max-arrows`, `--extended` |
| `demographics` | Inspect simulated `modern_1900` (`47`) or `modern_2026` (`136` total-resident regions covering `30/30` Top-30 UN WPP countries / `54` cosmopolitan hubs) demographic composites | `--era modern_2026\|modern_1900`, `--scope`, `--include-strata`, `--query`, `--limit` |
| `mtdna` | Run lazy 5-mode maternal mtDNA (`haplogroups`, `subclades`, `diversity`, `era_shift`, `dominance`) + `sex_bias` contrast | `--mode`, `--epoch`, `--from`, `--to`, `--clades`, `--y-clades`, `--granularity`, `--metric`, `--region`, `--scope`, `--extended` |
| `prehistoric-atlas` | Query lazy M26-2 6-slice `S1..S5` Prehistoric Atlas (`manifest`, `horizon_table`, `support_mask`, `contact_grid`, `lineage_vectors`, `full_timeline`) | `--mode`, `--slice`, `--from-slice`, `--to-slice`, `--region`, `--scope`, `--min-individuals`, `--max-vectors`, `--adc` |
| `rsid-explorer` | Run lazy clean-room local `194`-SNP rsID Explorer + `18` `PHARMWATCH` panels + `7` haplotype interpreters | `--file` OR `--demo` OR `--catalog-only`, `--domain`, `--tier`, `--query`, `--unlock-sensitive`, `--allowed-root` |
| `open-basis-pane` | Run lazy `smartpca` `.evec`/`.eval` bridge, `K=2..25` NNLS stability sweep, PANE split-time bounds, and `M`-SNP floor | `--target`, `--preset`, `--evec-file`, `--eval-file`, `--scale-mode`, `--snp-count`, `--min-rank`, `--max-rank`, `--allowed-root` |
| `frame-migration` | Run lazy `FRAME-Lite` (`2 <= d <= 12`) directed structured-coalescent asymmetric migration estimator | `--source prehistoric\|ancient\|modern`, `--slice`, `--epoch`, `--scope`, `--group-by`, `--max-demes`, `--bootstraps`, `--enforce-chronology` |
| `sex-biased-mobility` | Run lazy macro `F_ST^Y` vs `F_ST^mt` patrilocality/matrilocality & `m_f/m_m` mobility lab | `--source prehistoric\|corpus`, `--slice`, `--epoch`, `--scope`, `--estimator weir_cockerham\|hudson`, `--min-site-n`, `--permutations` |
| `phylotree-audit` | Run lazy MIT-licensed PhyloTree `17.3` rCRS Kulczynski & back-mutation/aDNA-damage auditor | `--variants` OR `--file` OR `--demo`, `--range full\|hvr1\|hvr1_hvr2`, `--max-candidates`, `--allowed-root` |
| `m64-shards` | Inspect lazy M64 `.ohge` v1 Tier 1B pooled shards (`96`), SHA-256 SRI manifest, and `343` verified peer-reviewed primary DOIs | `--mode manifest\|shard\|citations`, `--track track_a\|track_b`, `--epoch`, `--scope`, `--query`, `--include-quarantined`, `--limit` |
| `ancient-pathogens` | Query lazy Studio 12 ancient Eurasian paleopathology atlas (`OD-N12-04` historical-only), Wilson 95% CIs, and logistic emergence curve | `--region`, `--years-bp`, `--hits`, `--skeletons` |
| `gene-language-entropy` | Compute lazy Studio 12 gene-language normalized Shannon entropy, isolation logit shift, and `D_GL` discordance (`12` Glottolog `5.4` cases) | `--scope`, `--dg`, `--dl`, `--baseline-entropy`, `--delta-z` |
| `ghost-ancestors` | Compute lazy Studio 12 genealogical vs genetic ancestors (`3,537 cM`, `g = 1..50`), Fibonacci X-ancestors, and Chang super-ghost equilibrium | `--max-gen`, `--pop-n`, `--autosomes`, `--map-morgans`, `--gen-years` |
| `paleodiet-cnv` | Query lazy Studio 12 IsoArcH `delta13C`/`delta15N` paleodiet envelopes, C4 mixing, `AMY1` trajectories, and DTC CNV blind-spot audit | `--d13c`, `--d15n`, `--cn-start`, `--cn-end`, `--t-start-bp`, `--t-end-bp` |
| `recombination-atlas` | Compute lazy Studio 13 deCODE 22-autosome sex-specific CO/NCO recombination, maternal-age CGER, and ancestry-tract persistence | `--female-meioses`, `--male-meioses`, `--segment-mb`, `--chr`, `--rate-scale` |
| `pangenome-bias` | Inspect lazy Studio 13 `HPRC2` pangenome linear-reference blind spots and superpopulation ascertainment (`OD-N13-02` `GRCh37`-safe) | `--superpop`, `--linear-pct`, `--pangenome-pct`, `--baseline-unreliable`, `--improved-unreliable` |
| `domesticate-comigration` | Query lazy Studio 13 Eurasian ancient sheep and dog co-migration corridors and concordance `C_HD` (`OD-N13-03` annual snapshot) | `--species`, `--delta-h`, `--delta-d` |
| `adna-taphonomy` | Compute lazy Studio 13 Arrhenius aDNA thermal-age kinetics, `sedaDNA` enrichment, and `7`-region `M64` deficit crosswalk | `--region`, `--temp-c`, `--burial-age`, `--adsorption` |
| `language-atlas` | Query lazy 4-Tier Glottolog 5.4 Language Atlas (`496` nodes, `11` checkpoints + `early_modern` bridge incl. Old Prussian, diachronic `anc` chains, Glottocode/ISO `639-3`, WCAG/CVD swatches, `8` concordance cases; upfront filter validation and fail-closed empty `--node-id` handling across all modes) | `--mode`, `--tier`, `--epoch`, `--scope`, `--attestation`, `--node-id`, `--glottocode`, `--iso`, `--query`, `--year-ce`, `--limit` |
| `genui` | Compile lazy CSP-strict `GenUiSceneV1` declarative brief (`14` closed widgets, `10` engine sources), accessible SVG, Print-Out Markdown/HTML, citation audit, and `#genui=` share hash (`bin/genui-runner.mjs`) | `--source`, `--format json\|svg\|markdown\|html`, `--theme`, `--include-private-coords`, `--target`, `--file`, `--allowed-root`, `--preset`, `--adc`, `--epoch`, `--slice`, `--region`, `--scope`, `--era`, `--granularity`, `--track`, `--non-clinical`, `--variants` |
| `arg-tree-explorer` | Simulate lazy Studio 14 deterministic Hudson coalescent-with-recombination ARG (`n <= 12`), succinct edge table, canonical Newick trees, SPR transitions, and TMRCA profile | `--n`, `--length-bp`, `--rho`, `--seed`, `--include-edges` |
| `archaic-deserts` | Compute lazy Studio 14 Pleistocene archaic tract decay, `45..49 ka` pulse dating (`26..32 yr/gen`), purifying-selection ODE (`-Math.expm1`, continuous `1 - p0` limit), and `5` canonical Neanderthal deserts | `--mode tract\|pulse\|ode\|catalog`, `--m`, `--r`, `--generations`, `--threshold-mb`, `--sample-age-bp`, `--mean-tract-mb`, `--gen-years`, `--p0`, `--s`, `--p-target` |
| `selection-sv-lab` | Integrate lazy Studio 14 diploid Wright-Fisher time-variant selection `s(t)` trajectories (`4` unembargoed presets) and Schloissnig 2025 SV/VNTR blind spots | `--mode selection\|sv-blindspot\|sv-classes\|presets`, `--p0`, `--h`, `--epochs-json`, `--long-read`, `--short-read`, `--snp-array`, `--preset` |
| `herv-k-phylogeny` | Query lazy `99`-provirus HERV-K (HML-2) catalogue (`5q11.2` marked unconfirmed), compute JC69/K2P LTR insertion age with `95%` Poisson CI, simulate 3-state solo-LTR excision, and run autosomal (`df = 3`) or X-linked `De9` (`df = 5`) HWE (`bin/v310-cli.mjs`) | `--mode catalogue\|age\|excision\|hwe`, `--ltr-length`, `--transitions`, `--transversions`, `--model`, `--mu`, `--empty`, `--provirus`, `--solo-ltr`, `--excision-rate`, `--generations`, `--ploidy`, `--counts-json` |
| `imputation-bias-lab` | Estimate lazy low-coverage aDNA (`0.05x..4.0x`) `GLIMPSE2`/`QUILT2` imputation `r^2`, heterozygosity shrinkage, `< 20k SNPs / 10 Mb` cliff, and `-alpha_pull * f_3` attraction vs `p_T(1 - p_T)` variance (`bin/v310-cli.mjs`) | `--mode evaluate\|compare\|curve`, `--coverage`, `--maf`, `--region`, `--method`, `--snps-per-10mb`, `--f3`, `--target-freq` |
| `multi-ancestry-finemap` | Run lazy exact nonsingular Woodbury `z_j`-form `MultiSuSiE` `IBSS` fine-mapping, `CS_95` shrinkage, and LD 4th-moment breakage across non-clinical evolutionary presets or custom JSON (`bin/v310-cli.mjs`) | `--mode presets\|preset\|run`, `--preset`, `--input-json` |
| `radiocarbon-reservoir-bayes` | Calibrate uncalibrated `14C BP` dates against lazy CC-BY-4.0 `IntCal20`/`Marine20`/`SHCal20` curves with `Delta R`, `%Marine`, `delta13C`/`delta15N` trophic mixing, `sigma_fm` propagation, `68.3%`/`95.4%` HPD, and exact `O(k * G)` chains (`bin/v310-cli.mjs`) | `--mode calibrate\|trophic\|chain`, `--c14-bp`, `--c14-sigma`, `--curve`, `--marine-fraction`, `--marine-sigma`, `--delta-r`, `--delta-r-sigma`, `--d13c`, `--d15n`, `--min-cal-bp`, `--max-cal-bp`, `--chain-json` |
| `track-b-procrustes` | Inspect Open-Basis Track B orthogonal Procrustes `basisCode = 3` (`open_basis_procrustes_pca`) constants or run deterministic stratified `K`-fold CV against M89 `Q-11` (`< 0.0040` RMSE) (`bin/v310-cli.mjs`) | `--mode info\|cv`, `--anchors-json`, `--folds` |
| `centromere-hor-dynamics` | Evaluate T2T/HPRC2 centromeric alpha-satellite HOR array diffusion (method-of-images barrier), exact Garwood Poisson CIs, parental DNM split, and `Yq12` mutability (`bin/v320-cli.mjs`) | `--mode mutability\|parental\|diffusion\|ci`, `--paternal-age`, `--maternal-age`, `--initial-monomers`, `--min-barrier`, `--uxo-rate`, `--step-monomers`, `--generations`, `--lambda` |
| `xpar-dosage-evolution` | Compute Wright-Caballero `N_e,X / N_e,A`, unified XCI escape `XI_combined(e)` / Ohno `u_hat`, and `115 kb` `ePAR` crossover shift across `>= 18` origins / `9` Y-haplogroups (`bin/v320-cli.mjs`) | `--mode sex-ratio\|xci\|epar\|presets`, `--female-ne`, `--male-ne`, `--escape`, `--ohno-u`, `--observed-xi`, `--par1-mb`, `--extension-kb`, `--y-haplogroup` |
| `mitonuclear-disequilibrium` | Compute ploidy-aware mitonuclear Goodman-Kruskal `tau` with authoritative seeded stratified Monte Carlo permutations and admixed sex-biased discordance (`bin/v320-cli.mjs`) | `--mode tau\|discordance`, `--table-json`, `--permutations`, `--seed`, `--female-a`, `--male-a`, `--mt-a`, `--mt-b`, `--nuc-a`, `--nuc-b`, `--generations` |
| `roh-endogamy-lab` | Run probability-conserving `(1 - F) * lambda_bg + lambda_rec` ROH deconvolution, `F_ROH`/`N_e` comparison (personal-upload `m <= 5` lock), and 22-autosome deCODE cM ideogram (`bin/v320-cli.mjs`) | `--mode spectrum\|deconvolve\|ideogram`, `--ne`, `--loop-m`, `--shared-ancestors`, `--counts-json`, `--context`, `--segments-json`, `--snps` |
| `pca-missingness-lab` | Evaluate Zabel (`10.1186/s12864-025-11728-1`) Eq. 15/24 SmartPCA missing-data `Sigma_P`, `f_out = 1.86` scaling, `68/95/99%` ellipses, and `8` AADR benchmarks (`bin/v320-cli.mjs`) | `--mode benchmarks\|expected\|exact`, `--d-eff`, `--missing-rate`, `--lambda-json`, `--f-out`, `--input-json` |
| `qpadm-fdr-ssl-auditor` | Audit Flegontova (`10.1093/genetics/iyaf047`) Eq. 1 `qpAdm` rotating-screen `FDR`, Box 2 geometry, full `Sigma_block` covariance, and 2D hexagonal SSL coancestry (`bin/v320-cli.mjs`) | `--mode fdr\|box2\|propagate\|ssl`, `--odds`, `--proxies-m`, `--sources-k`, `--true-models`, `--fpr`, `--fnr`, `--power`, `--rings`, `--migration-rate`, `--ne`, `--generations`, `--input-json` |
| `structured-coalescent-iicr` | Evaluate Cousins (`10.1038/s41588-025-02117-1`) `cobraa` 3-epoch 4-state diploid CTMC, exact `IICR(t)`, and `O(K)` prefix-sum floating-lineage SMC-prime `LRT` (`K <= 16`, `L <= 2000`; `bin/v330-cli.mjs`) | `--mode ctmc\|iicr\|lrt`, `--ne-post`, `--ne-a`, `--ne-b`, `--ne-anc`, `--t1`, `--t2`, `--gamma`, `--m-ab`, `--m-ba`, `--gen-years`, `--time`, `--input-json` |
| `adna-capture-bias` | Run clean-room ancient DNA capture `Delta f4` linear and quadratic skew decomposition, cross-panel pooling `VIF`, `UDI` index-hopping advisory, and Lander-Waterman yield derivative (`bin/v330-cli.mjs`) | `--mode skew\|vif\|hopping\|yield\|panels`, `--pa`, `--pb`, `--pc`, `--pd`, `--delta-a`, `--delta-b`, `--delta-c`, `--delta-d`, `--se`, `--scheme`, `--hop-rate`, `--target-endog`, `--lane-endog`, `--libraries`, `--complexity`, `--reads`, `--threshold`, `--target-loci`, `--input-json` |

### Admixture Modeling and Ghost Subtraction

`--target` accepts a modern population ID (such as `mod_de_ni`), an ancient cohort ID (such as `ger_n_dk_zealand`), or a 25D Global25 CSV line.

```bash
# Inspect epochs and Iron Age subgroups
node bin/g25-cli.mjs list-epochs --json
node bin/g25-cli.mjs list-groups --epoch iron_age --granularity subgroup

# Subgroup admixture fit with custom group removal and addition
node bin/g25-cli.mjs admixture \
  --target mod_de_ni \
  --preset european_iron_age \
  --granularity subgroup \
  --adc 0 \
  --exclude Hellenic,Anatolian \
  --json

# Subtract a component to compute residual Ghost G25 coordinates
node bin/g25-cli.mjs ghost \
  --target mod_de_ni \
  --subtract Slavic \
  --preset european_iron_age \
  --granularity parent \
  --json

# Rank closest ancient cohorts matching Denmark
node bin/g25-cli.mjs closest \
  --target mod_de_ni \
  --period ancient \
  --query Denmark \
  --limit 10 \
  --json
```

### Multi-Select Y-DNA Frequency Heatmaps

```bash
# List deep subclade keys with colors and synonyms
node bin/g25-cli.mjs list-haplogroups --granularity subclade --json

# Combine Germanic-associated deep subclades across Modern Europe
node bin/g25-cli.mjs ydna \
  --clades I1-M253,R1b-U106,I2a2a-M223,R1a-Z284 \
  --epoch modern \
  --granularity subclade \
  --region europe \
  --json
```

### First-Derivative Temporal Migration Flows

Compute `deltaZ(x, y) = Z(toEpoch) - Z(fromEpoch)` and curved migration expansion vectors for either an autosomal ancestry group or a Y-DNA clade combination:

```bash
# Autosomal group expansion from Iron Age to Modern Europe
node bin/g25-cli.mjs migration \
  --from iron_age \
  --to modern \
  --group "North Germanic" \
  --basis iron_age \
  --granularity subgroup \
  --region europe \
  --json

# Multi-clade Y-DNA expansion from Copper & Bronze Age to Modern Europe
node bin/g25-cli.mjs migration \
  --from copper_bronze \
  --to modern \
  --clades I1-M253,R1b-U106 \
  --granularity subclade \
  --region europe \
  --json
```

### Legacy K13 / K15 / K36 Simulated G25 Conversion

All component conversions run strictly locally with zero outbound network calls. Paste a local K13, K15, or K36 component percentage table or delimited CSV line:

```bash
# Convert a single-line K13 CSV locally
node bin/g25-cli.mjs gedmatch \
  --input "A123456,44.12,25.43,12.10,6.55,6.20,1.10,1.20,0.80,0.90,0.60,0.40,0.30,0.30" \
  --kit A123456 \
  --json

# Or read a saved local text export
node bin/g25-cli.mjs gedmatch --file ./k13-components.txt --kit A123456 --json
```

### Local Raw Genome Painting, Y-DNA Scan, and Trait Calls

All raw DNA parsing runs strictly in local memory with zero network calls and a hard `40 MB` file size cap:

```bash
# Run a synthetic demo profile (nw_european_m223 | balkan_ev13 | admixed_eur_eas | admixed_eur_afr)
node bin/g25-cli.mjs genome --demo nw_european_m223 --json

# Analyze a local 4-column TSV, 5-column split-allele TSV, 4-column CSV, or VCF export on your machine
node bin/g25-cli.mjs genome --file ./raw-dna-export.txt --json

# Inspect available verified trait markers
node bin/g25-cli.mjs list-traits --category nutrition_fitness --json
```

## 3. Local STDIO MCP Server (`bin/g25-mcp.mjs`)

`bin/g25-mcp.mjs` speaks MCP JSON-RPC 2.0 (`protocolVersion: "2024-11-05"`) over `stdin`/`stdout` with zero runtime dependencies. It accepts both newline-delimited JSON (NDJSON) and LSP-style `Content-Length:` headers, and reserves `stdout` exclusively for protocol frames.

### Exposed MCP Tools (`52`)

All `52` tools support transparent `ohge_*` and `g25_*` alias resolution so legacy callers remain 100% compatible.

| Tool | Purpose |
|---|---|
| `g25_catalog` | Query world scopes, epochs, comparison groups, Y-DNA keys, `180` traits, `15` Trait Maps, modern populations, verified historical figures, `license_meta`, or `m64_shards` manifest (`scope` filters any World Scope; `includePeriphery: true` expands adjacent groups/clades; `extended: true` loads only the matching regional or Europe epoch sub-shard or the full `11,887`-cohort corpus lazily) |
| `g25_admixture` | Run 16-run simplex admixture modeling with custom group edits, `includePeriphery`, and ADC |
| `g25_ghost` | Subtract one fitted group and re-model residual ghost coordinates |
| `g25_closest` | Rank closest modern and/or ancient populations with optional query filter and `extended: true` |
| `g25_kriging_summary` | Net Greater Ordinary Kriging distance summary (stats, contour count, nearest 12 anchors, optional `era`, `includePeriphery`, and `extended: true`) |
| `g25_map_pies` | Cross-epoch geographic ancestry pie breakdowns with optional `era` and `includePeriphery` |
| `g25_ydna_heatmap` | Single- or multi-clade Net Greater Y-DNA Kriging frequency summary across 5 epochs (`macro`, `subclade`, or `ancestral`, optional `includePeriphery` and `extended: true`) |
| `g25_territories` | People Groups territorial sampling horizons and boundaries across all 5 epochs (`parent` or `subgroup`, optional `era` and `includePeriphery`) |
| `g25_migration_flow` | First-derivative temporal change and migration expansion vectors (with optional `includePeriphery` and `adc`) |
| `g25_trait_map` | Net Greater Ordinary Kriging geographic and temporal allele frequency surface plus Parent/Subgroup breakdown and epoch deltas for any of the `15` canonical Trait Maps |
| `g25_gedmatch_convert` | Local Eurogenes K13/K15/K36 to simulated G25 conversion |
| `g25_estimate_ancestry` | Estimate weighted-average G25 coordinates from known ancestry percentages, fractions, or regional/dialect names |
| `g25_analyze_raw_genome` | Local raw DNA QC, 22-chromosome painting, Y-DNA call, and `180`-trait scan (`<= 40 MB`, enforces `OHGE_ALLOWED_ROOT` or `G25_ALLOWED_ROOT` path jail) |
| `g25_identifiability` | Gram `kappa(A)`, eigenvalues, collinear source pairs, 5-point ADC sensitivity sparkline, 16-run `ensembleSpread`, Frank-Wolfe missing-ghost suggestions, and ADMIXTOOLS 2 `qpAdm` R script |
| `g25_chronology` | Continuous IntCal20 radiocarbon window (`61`-bin density histogram + Urnfield/Hallstatt notes) plus optional `12`-bin closest ancient burial timeline |
| `g25_duo_phase` | Local 2-file KING kinship, shared IBS segments, Mendelian duo phasing + simulated parental G25 ghosts, `23`-clade mtDNA macro scan, admixture clock, and sex-biased admixture index (enforces `OHGE_ALLOWED_ROOT` or `G25_ALLOWED_ROOT`) |
| `g25_migration_atlas` | Multi-epoch autosomal, Y-DNA, or mtDNA migration arrow atlas (`full_chain` or `single_step`, homelands, Bezier arrows) plus Hybrid Territory, RGB Blend, Predominant Y-DNA, and Predominant mtDNA cartographic summaries (with optional `era`) |
| `ohge_modern_demographics` | Inspect simulated `modern_1900` (`47`) or `modern_2026` (`136` total-resident regions covering `30/30` Top-30 UN WPP countries / `54` cosmopolitan hubs) demographic composites backed by `77` primary statistical sources (`g25_modern_demographics` alias supported) |
| `ohge_mtdna` | Lazy-loaded 5-mode maternal mtDNA (`haplogroups`, `subclades`, `diversity`, `era_shift`, `dominance`) + `sex_bias` Y-DNA vs mtDNA turnover contrast (`g25_mtdna` alias supported) |
| `ohge_prehistoric_atlas` | Lazy-loaded M26-2 6-slice `S1..S5` Prehistoric Atlas (`manifest`, `horizon_table`, `support_mask`, `contact_grid`, `lineage_vectors`, `full_timeline`, `g25_prehistoric_atlas` alias supported) |
| `ohge_rsid_explorer` | Lazy-loaded clean-room local `194`-SNP rsID Explorer across `8` domains with `105`-locus opt-in consent gating (plus standalone zero-clinical `89`-SNP `./rsid-explorer/non-clinical`), `22` Ancient DNA links, `7` haplotype interpreters, and `18` `PHARMWATCH` panels (`OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` jailed; `g25_rsid_explorer` alias supported) |
| `ohge_open_basis_pane` | Lazy-loaded `smartpca` `.evec`/`.eval` bridge (`2 MB` cap, `OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` jailed for `evecFilePath`/`evalFilePath`), exact `K = 2..25` NNLS weight-trajectory stability and Gram condition-number sweep, PANE split-time bounds, and `M`-SNP floor (`g25_open_basis_pane` alias supported) |
| `ohge_frame_migration` | Lazy-loaded `FRAME-Lite` (`2 <= d <= 12`) directed structured-coalescent asymmetric migration estimator (`M[source -> sink] != M[sink -> source]`, asymmetry indices, identifiability status, bootstrap 95% CIs; `g25_frame_migration` alias supported) |
| `ohge_sex_biased_mobility` | Lazy-loaded matched-resolution macro `F_ST^Y` vs `F_ST^mt` (Weir-Cockerham and Hudson), Nei `H_mt / H_Y`, Wright-Seielstad `m_f / m_m`, and permutation `p`-values + 95% CIs across M26-2 `S1..S5` and AADR corpora (`g25_sex_biased_mobility` alias supported) |
| `ohge_phylotree_audit` | Lazy-loaded MIT-licensed PhyloTree `17.3` rCRS mitochondrial Kulczynski, hotspot/back-mutation, and ancient-DNA `C -> T` / `G -> A` cytosine deamination auditor on variant lists, demo profiles, or jailed `filePath` raw genomes (`g25_phylotree_audit` alias supported) |
| `ohge_m64_shards` | Read-only lazy inspection of all `96` Tier 1B `.ohge` v1 M64 pooled shards (`manifest`, `shard`, `citations`), SHA-256 SRI integrity manifest, and `343` verified peer-reviewed primary DOIs (`g25_m64_shards` alias supported) |
| `ohge_ancient_pathogens` | Read-only lazy Studio 12 ancient Eurasian paleopathology atlas (`OD-N12-04` non-medical historical framing), Wilson 95% CIs, and zoonotic inflection curve (`g25_ancient_pathogens` alias supported) |
| `ohge_gene_language_entropy` | Read-only lazy Studio 12 gene-language structural entropy, homozygosity logit shift, and `D_GL` discordance (`g25_gene_language_entropy` alias supported) |
| `ohge_ghost_ancestors` | Read-only lazy Studio 12 `3,537 cM` genealogical vs genetic ancestors, Fibonacci X-ancestors, and Chang super-ghost equilibrium (`g25_ghost_ancestors` alias supported) |
| `ohge_paleodiet_cnv` | Read-only lazy Studio 12 IsoArcH `delta13C`/`delta15N` paleodiet envelopes, C4 mixing, `AMY1` trajectories, and DTC CNV blind-spot audit (`g25_paleodiet_cnv` alias supported) |
| `ohge_recombination_atlas` | Read-only lazy Studio 13 deCODE 22-autosome sex-specific CO/NCO recombination, maternal-age CGER, and ancestry-tract persistence (`g25_recombination_atlas` alias supported) |
| `ohge_pangenome_bias` | Read-only lazy Studio 13 `HPRC2` pangenome linear-reference blind spots and superpopulation ascertainment (`OD-N13-02` `GRCh37`-safe; `g25_pangenome_bias` alias supported) |
| `ohge_domesticate_comigration` | Read-only lazy Studio 13 Eurasian ancient sheep and dog co-migration corridors and `C_HD` concordance (`OD-N13-03` annual snapshot; `g25_domesticate_comigration` alias supported) |
| `ohge_adna_taphonomy` | Read-only lazy Studio 13 Arrhenius aDNA thermal-age kinetics, `sedaDNA` depositional enrichment, and `M64` regional crosswalk (`g25_adna_taphonomy` alias supported) |
| `ohge_language_atlas` | Read-only lazy 4-Tier Glottolog 5.4 Language Atlas (`496` nodes, `11` checkpoints + `early_modern` bridge incl. Old Prussian, diachronic `anc` chains, Glottocode/ISO `639-3`, WCAG/CVD swatches, and `8` concordance cases; explicit `null` rejection, upfront cross-mode filter validation, fail-closed empty `nodeId` in `concordance`, and `g25_language_atlas` alias supported) |
| `ohge_render_genui` | Lazy CSP-strict `GenUiSceneV1` declarative brief compiler (`10` engine sources via `bin/genui-runner.mjs`), accessible SVG, Print-Out Markdown/HTML, unified citation/conduct audit, `#genui=` share hash (`<= 1,600 B`), privacy redaction default (`includePrivateCoords: false`), `OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` path jail for `params.file`, and `g25_render_genui` alias supported |
| `ohge_arg_tree_explorer` | Lazy Studio 14 deterministic Hudson coalescent-with-recombination ARG (`n <= 12`), minimal succinct edge table, canonical Newick trees, SPR transitions, compression ratio, and `expectedAncestralBreakpoints` (`g25_arg_tree_explorer` alias supported) |
| `ohge_archaic_deserts` | Lazy Studio 14 Pleistocene archaic tract decay, radiocarbon-anchored `45..49 ka` pulse dating (`26..32 yr/gen`), logistic purifying-selection ODE (`-Math.expm1`, continuous `1 - p0` limit), and `5` canonical modern human Neanderthal deserts with Zlatý kůň `chr1` caveat (`g25_archaic_deserts` alias supported) |
| `ohge_selection_sv_lab` | Lazy Studio 14 diploid Wright-Fisher time-variant directional selection `s(t)` and dominance `h` integrator (`4` unembargoed presets) plus Schloissnig et al. (2025) matched short-read SV/VNTR blind-spot comparator and 5-class recall summary (`g25_selection_sv_lab` alias supported) |
| `ohge_herv_k_phylogeny` | Lazy `99`-provirus HERV-K (HML-2) catalogue (`5q11.2` unconfirmed), JC69/K2P 5-prime/3-prime LTR molecular clock with `95%` Poisson CI, 3-state solo-LTR excision, and autosomal (`df = 3`) / X-linked `De9` (`df = 5`) HWE (`bin/v310-mcp.mjs`, `g25_herv_k_phylogeny` alias supported) |
| `ohge_imputation_bias_lab` | Lazy low-coverage aDNA (`0.05x..4.0x`) `GLIMPSE2`/`QUILT2` imputation bias, `< 20k SNPs / 10 Mb` density cliff, heterozygosity shrinkage, `-alpha_pull * f_3` attraction vs `p_T(1 - p_T)` variance, and fail-closed QC TSV audit (`bin/v310-mcp.mjs`, `g25_imputation_bias_lab` alias supported) |
| `ohge_multi_ancestry_finemap` | Lazy exact nonsingular Woodbury `z_j`-form `MultiSuSiE` `IBSS` multi-ancestry fine-mapping (`w_{j,k} = 0` safe), `CS_95` shrinkage, LD 4th-moment breakage, and non-clinical evolutionary presets (`bin/v310-mcp.mjs`, `g25_multi_ancestry_finemap` alias supported) |
| `ohge_radiocarbon_reservoir_bayes` | Lazy Bayesian `IntCal20`/`Marine20`/`SHCal20` mixed-diet reservoir calibrator (`Delta R`, `%Marine`, `delta13C`/`delta15N`, `sigma_fm`, multi-modal `68.3%`/`95.4%` HPD, exact `O(k * G)` log-space DP chains; `bin/v310-mcp.mjs`, `g25_radiocarbon_reservoir_bayes` alias supported) |
| `ohge_track_b_procrustes` | Lazy Open-Basis Track B orthogonal Procrustes alignment and deterministic stratified `K`-fold CV enforcing `Q-11` (`< 0.0040` RMSE) and `m11-7` Gate 0 `basisCode = 3` (`open_basis_procrustes_pca`; `bin/v310-mcp.mjs`, `g25_track_b_procrustes` alias supported) |
| `ohge_centromere_hor_dynamics` | Lazy T2T/HPRC2 centromeric HOR array diffusion (method-of-images kinetochore barrier), exact Garwood Poisson `95%` CIs, parental DNM splits, and `Yq12` mutability (`bin/v320-mcp.mjs`, `g25_centromere_hor_dynamics` alias supported) |
| `ohge_xpar_dosage_evolution` | Lazy Wright-Caballero `N_e,X / N_e,A`, unified XCI escape dosage variance `XI_combined(e)` and Ohno `u_hat`, and `115 kb` `ePAR` crossover shift across `>= 18` origins / `9` Y-haplogroups (`bin/v320-mcp.mjs`, `g25_xpar_dosage_evolution` alias supported) |
| `ohge_mitonuclear_disequilibrium` | Lazy ploidy-aware mitonuclear Goodman-Kruskal `tau` with authoritative seeded stratified Monte Carlo permutation `p`-values and admixed sex-biased discordance; oocyte bottleneck severed (`bin/v320-mcp.mjs`, `g25_mitonuclear_disequilibrium` alias supported) |
| `ohge_roh_endogamy_lab` | Lazy probability-conserving `(1 - F) * lambda_bg + lambda_rec` single-genome ROH deconvolution, personal-upload `m <= 5` bioethics hard lock, and 22-autosome deCODE cM ideogram (`bin/v320-mcp.mjs`, `g25_roh_endogamy_lab` alias supported) |
| `ohge_pca_missingness_lab` | Lazy Zabel (`10.1186/s12864-025-11728-1`) Eq. 15/24 SmartPCA missing-data `Sigma_P`, `f_out = 1.86` scaling, `68/95/99%` confidence ellipses, and `8` AADR Table 1 benchmarks (`bin/v320-mcp.mjs`, `g25_pca_missingness_lab` alias supported) |
| `ohge_qpadm_fdr_ssl_auditor` | Lazy Flegontova (`10.1093/genetics/iyaf047`) Eq. 1 `qpAdm` rotating-screen `FDR`, Box 2 geometry, full `Sigma_block` covariance propagation, and corrected 2D hexagonal SSL coancestry (`bin/v320-mcp.mjs`, `g25_qpadm_fdr_ssl_auditor` alias supported) |
| `ohge_structured_coalescent_iicr` | Lazy Cousins (`10.1038/s41588-025-02117-1`) `cobraa` 3-epoch 4-state diploid CTMC, exact `IICR(t)`, and `O(K)` prefix-sum floating-lineage SMC-prime `LRT` (`K <= 16`, `L <= 2000`; `bin/v330-mcp.mjs`, `g25_structured_coalescent_iicr` alias supported) |
| `ohge_adna_capture_bias` | Lazy clean-room ancient DNA capture `Delta f4` linear and quadratic skew decomposition, cross-panel pooling `VIF`, `UDI` index-hopping advisory, and Lander-Waterman marginal yield derivative (`bin/v330-mcp.mjs`, `g25_adna_capture_bias` alias supported) |

Replace `/path/to/open-human-genetics-engine/bin/g25-mcp.mjs` below with the absolute path to your local clone after running `npm run build`. To enable local file reads in `g25_analyze_raw_genome`, `g25_duo_phase`, `ohge_rsid_explorer`, `ohge_open_basis_pane` (`evecFilePath`/`evalFilePath`), `ohge_phylotree_audit` (`filePath`), and `ohge_render_genui` (`params.file`), set `OHGE_ALLOWED_ROOT` (or legacy `G25_ALLOWED_ROOT`) to your local directory (`g25-mcp.mjs` fails closed with `PATH_OUTSIDE_ALLOWED_ROOT` when neither variable is set; synthetic demo profiles, inline texts, and catalog browse work without setting it).

### GitHub Copilot CLI

Add an entry to your Copilot CLI MCP configuration (`~/.copilot/mcp-config.json`):

```json
{
  "mcpServers": {
    "open-human-genetics-engine": {
      "type": "local",
      "command": "node",
      "args": ["/path/to/open-human-genetics-engine/bin/g25-mcp.mjs"],
      "env": { "OHGE_ALLOWED_ROOT": "/path/to/allowed/genomes" },
      "tools": ["*"]
    }
  }
}
```

### VS Code Copilot (`.vscode/mcp.json`)

Create or update `.vscode/mcp.json` in your workspace (or user MCP settings):

```json
{
  "servers": {
    "open-human-genetics-engine": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/open-human-genetics-engine/bin/g25-mcp.mjs"],
      "env": { "OHGE_ALLOWED_ROOT": "/path/to/allowed/genomes" }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

Add the server block under `mcpServers` in `claude_desktop_config.json` and restart Claude Desktop:

```json
{
  "mcpServers": {
    "open-human-genetics-engine": {
      "command": "node",
      "args": ["/path/to/open-human-genetics-engine/bin/g25-mcp.mjs"],
      "env": { "OHGE_ALLOWED_ROOT": "/path/to/allowed/genomes" }
    }
  }
}
```

### Codex CLI

Register the local STDIO MCP server in your Codex configuration (`~/.codex/config.toml`):

```toml
[mcp_servers.open_human_genetics_engine]
command = "node"
args = ["/path/to/open-human-genetics-engine/bin/g25-mcp.mjs"]
env = { OHGE_ALLOWED_ROOT = "/path/to/allowed/genomes" }
```

Or add it via the Codex CLI:

```bash
codex mcp add open_human_genetics_engine -- node /path/to/open-human-genetics-engine/bin/g25-mcp.mjs
```

## 4. Browser Agent Mode on `immesoete.cam/genetics/`

When using the hosted workbench at `https://immesoete.cam/genetics/`, browser-based agents can drive the interactive app without fragile DOM scraping through three client-side layers:

- **`window.__G25_AGENT__` JavaScript Control Surface:** exposes deterministic methods on the page window to inspect active workbench state, load a target population or G25 vector, adjust preset/granularity/ADC/group exclusions, switch map epochs or multi-selected Y-DNA clades, run migration flows, and read structured JSON results directly from the live React state.
- **WebMCP (`navigator.modelContext`):** registers browser-native tool schemas matching the local MCP tools so WebMCP-capable browser assistants can discover and execute workbench operations in-tab.
- **BYOK Client-Side Agent Console:** lets visitors bring their own LLM provider API key (for example `YOUR_API_KEY` entered interactively in the browser panel). Credentials stay strictly in ephemeral client-side session memory, are never logged or proxied by `immesoete.cam`, and tool calls execute locally in the visitor's browser tab against `window.__G25_AGENT__`.

## 5. Privacy, Path Jail, Copyright, and Non-Medical Scope

- **100% Local Privacy Boundary and Native-Realpath Path Jail (`OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` / `--allowed-root`):** Both `bin/g25-cli.mjs` and `bin/g25-mcp.mjs` execute strictly in local Node memory with zero outbound network calls, zero telemetry, and zero uploads. Raw genome reads are limited to regular local files up to `40 MB` (and `smartpca` `.evec`/`.eval` files or inline payloads to `2 MB`) via single-fd `O_RDONLY | O_NOFOLLOW` non-TOCTOU bounded reads (`bin/path-jail.mjs`). In `bin/g25-mcp.mjs`, `OHGE_ALLOWED_ROOT` (with backwards-compatible fallback to `G25_ALLOWED_ROOT`) fails closed (`requireAllowedRoot: true`) so `g25_analyze_raw_genome`, `g25_duo_phase`, `ohge_rsid_explorer`, `ohge_open_basis_pane` (`evecFilePath`/`evalFilePath`), `ohge_phylotree_audit` (`filePath`), and `ohge_render_genui` (`params.file`) reject local file reads unless an allowed root is configured and the resolved realpath sits inside that canonical directory. In `bin/g25-cli.mjs`, passing `--allowed-root <dir>` or setting `OHGE_ALLOWED_ROOT` / `G25_ALLOWED_ROOT` enforces the same `fs.realpathSync.native` path jail across `genome`, `gedmatch --file`, `duo-phase`, `rsid-explorer --file`, `open-basis-pane --evec-file/--eval-file`, `phylotree-audit --file`, and `genui --file`, blocking directory traversal, prefix-sibling bypasses, Windows junctions, and symlinks with normalized `PATH_OUTSIDE_ALLOWED_ROOT` errors that do not reveal whether external paths exist. Never commit raw DNA exports, personal kit numbers, or API keys to Git.
- **Copyright and License:** Licensed under **Apache-2.0** (`LICENSE`) with mandatory Section 4(d) attribution preserved in `NOTICE` (crediting Cam Immesoete and `https://immesoete.cam`) and software citation metadata in `CITATION.cff`.
- **Scientific and Non-Medical Boundaries:**
  - Global25 admixture models, ghost profiles, Ordinary Kriging heatmaps, and migration vectors are exploratory population-genetics summaries of cited reference averages.
  - Legacy K13/K15/K36 component conversions yield deterministic **simulated G25** approximations and are not identical to official calibrated Global25 coordinates.
  - Y-DNA subclade maps trace only a single direct paternal line and never define nationality, language, or total ancestry.
  - Raw genome chromosome painting and SNP trait/pharmacogenomics annotations are educational literature summaries only. They are not clinical genetic tests, medical diagnoses, or treatment advice. Consult a qualified clinician or genetic counselor for medical decisions.
