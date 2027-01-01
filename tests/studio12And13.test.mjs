import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const pathogens = await importDist('ancientPathogens.js');
const geneLang = await importDist('geneLanguageEntropy.js');
const ghostAnc = await importDist('ghostAncestors.js');
const paleodiet = await importDist('paleodietCnv.js');
const recomb = await importDist('recombinationAtlas.js');
const pangenome = await importDist('pangenomeBias.js');
const domesticate = await importDist('domesticateComigration.js');
const taphonomy = await importDist('adnaTaphonomy.js');
const licenseMeta = await importDist('licenseMeta.js');
const ohgeDecode = await importDist('ohgeDecode.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

function assertNear(actual, expected, tol, label) {
  assert.equal(typeof actual, 'number', `${label}: expected number, got ${typeof actual}`);
  assert.ok(Number.isFinite(actual), `${label}: expected finite value, got ${actual}`);
  const diff = Math.abs(actual - expected);
  assert.ok(diff <= tol, `${label}: |${actual} - ${expected}| = ${diff} > tolerance ${tol}`);
}

const STUDIO_12_13_FILES = [
  'ancientPathogens.js',
  'geneLanguageEntropy.js',
  'ghostAncestors.js',
  'paleodietCnv.js',
  'recombinationAtlas.js',
  'pangenomeBias.js',
  'domesticateComigration.js',
  'adnaTaphonomy.js',
];

const STUDIO_12_13_SUBPATHS = [
  './ancient-pathogens',
  './ancientPathogens',
  './gene-language-entropy',
  './geneLanguageEntropy',
  './ghost-ancestors',
  './ghostAncestors',
  './paleodiet-cnv',
  './paleodietCnv',
  './recombination-atlas',
  './recombinationAtlas',
  './pangenome-bias',
  './pangenomeBias',
  './domesticate-comigration',
  './domesticateComigration',
  './adna-taphonomy',
  './adnaTaphonomy',
];

const FORBIDDEN_DISPLAY_RE =
  /\b(?:sub[-\s]?sah(?:ar[a-z\u00c0-\u017f]*|\.)|SSA-Mixed|caucasoid|mongoloid|negroid|australoid|capoid|congoloid|pygm(?:y|ies)|bushm[ae]n|hottentot|gyps(?:y|ies)|eskimo|pala?eo[-\s]?eskimo|lapps?|negrito|pure[-\s]?blood(?:ed)?|master\s+race|racial\s+purity)\b/i;

describe('v2.5.0 Studio 12 & 13 Lazy Architecture, 0 B Eager FLJS, 110 Subpaths, & Byte Budgets', () => {
  it('enforces 0 B eager root FLJS, pure browser-ESM, 110 package exports, and strict byte ceilings across all tiers', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const file of STUDIO_12_13_FILES) {
      const stem = file.replace(/\.js$/, '');
      assert.equal(indexJs.includes(stem), false, `dist/index.js must not eagerly import ${stem}`);
    }
    assert.equal('computeWilsonCi95' in g25, false);
    assert.equal('computeGeneLanguageDiscordance' in g25, false);
    assert.equal('computeGhostAncestorCurve' in g25, false);
    assert.equal('computeC4DietFraction' in g25, false);
    assert.equal('computeAncestryTractPersistence' in g25, false);
    assert.equal('computeLinearReferenceBlindSpot' in g25, false);
    assert.equal('computeHumanDomesticateConcordance' in g25, false);
    assert.equal('computeArrheniusPreservation' in g25, false);

    const forbiddenRuntimeRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    let combinedStudio1213 = 0;
    for (const f of STUDIO_12_13_FILES) {
      const p = path.join(DIST_DIR, f);
      const code = readFileSync(p, 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
      combinedStudio1213 += statSync(p).size;
    }
    assert.ok(combinedStudio1213 <= 110_000, `Studio 12 & 13 lazy JS (${combinedStudio1213} B) exceeds 110,000 B cap`);

    // Verify all legacy byte ceilings remain untouched / strictly under cap
    const nonPriorSet = new Set([
      ...STUDIO_12_13_FILES,
      'rsidExplorer.js',
      'rsidExplorerShard.js',
      'rsidExplorerTypes.js',
      'openBasisPane.js',
      'frameMigration.js',
      'sexBiasedMobility.js',
      'phylotreeAuditor.js',
      'phylotreeAuditorShard.js',
      'parsers.js',
      'rsidExplorerNonClinical.js',
      'rsidExplorerNonClinicalShard.js',
      'licenseMeta.js',
      'ohgeCrypto.js',
      'ohgeDecode.js',
      'm64Manifest.js',
      'm64Citations.js',
      'm64Loader.js',
      'languageAtlas.js',
      'languageAtlasShard.js',
      'argTreeExplorer.js',
      'archaicDeserts.js',
      'selectionSvLab.js',
      'multiComponentAffinity.js',
      'ohgeV2.js',
      'm73Manifest.js',
      'm73Loader.js',
      'mtdnaMacroClade.js',
      'deltaZigZagCodec.js',
      'm89Manifest.js',
      'm89Citations.js',
      'm89Loader.js',
      'hervKPhylogeny.js',
      'imputationBiasLab.js',
      'multiAncestryFinemap.js',
      'radiocarbonCurvesShard.js',
      'radiocarbonReservoirBayes.js',
      'trackBProcrustes.js',
      'centromereHorDynamics.js',
      'xparDosageEvolution.js',
      'mitonuclearDisequilibrium.js',
      'rohEndogamyLab.js',
      'pcaMissingnessLab.js',
      'qpadmFdrSslAuditor.js',
      'structuredCoalescentIicr.js',
      'adnaCaptureBias.js', 'yCladeNormalizer.js', 'siteStratumPool.js',
      'principledSolver.js', 'populationLayers.js', 'provenance.js', 'metricIndex.js', 'adnaPmdAuthentication.js',
    ]);
    const allDistJs = readdirSync(DIST_DIR).filter(f => f.endsWith('.js'));
    const prior59Files = allDistJs.filter(f => !nonPriorSet.has(f));
    assert.equal(prior59Files.length, 59, `Expected 59 prior core dist/*.js files, got ${prior59Files.length}`);
    const prior59Bytes = prior59Files.reduce((sum, f) => sum + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(prior59Bytes <= 2_875_391, `prior59 (${prior59Bytes} B) exceeds 2,875,391 B ceiling`);

    const studio11Bytes = ['openBasisPane.js', 'frameMigration.js', 'sexBiasedMobility.js', 'phylotreeAuditor.js', 'phylotreeAuditorShard.js']
      .reduce((sum, f) => sum + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(studio11Bytes <= 120_000, `studio11 (${studio11Bytes} B) exceeds 120,000 B ceiling`);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((sum, f) => sum + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 (${v22Bytes} B) exceeds 85,000 B ceiling`);

    const m64Bytes = ['ohgeCrypto.js', 'ohgeDecode.js', 'm64Manifest.js', 'm64Citations.js', 'm64Loader.js']
      .reduce((sum, f) => sum + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(m64Bytes <= 110_000, `m64 (${m64Bytes} B) exceeds 110,000 B ceiling`);

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '4.10.0');
    assert.deepEqual(pkg.dependencies, {});
    assert.equal(Object.keys(pkg.exports).length, 180, 'Expected exact 180 subpath exports');
    for (const sp of STUDIO_12_13_SUBPATHS) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing export ${sp}`);
    }

    // Verify total dataset row count === 148 across all 8 modules
    const totalRows =
      pathogens.ANCIENT_PATHOGEN_TAXA.length +
      pathogens.ANCIENT_PATHOGEN_CURVE.length +
      geneLang.GENE_LANGUAGE_CASES.length +
      ghostAnc.GHOST_ANCESTOR_CURVE_25.length +
      ghostAnc.SUPER_GHOST_BENCHMARKS.length +
      paleodiet.PALEODIET_ISOTOPE_ENVELOPES.length +
      paleodiet.AMY1_COPY_TRAJECTORIES.length +
      paleodiet.MICROARRAY_CNV_BLIND_SPOTS.length +
      recomb.AUTOSOME_SEX_RECOMBINATION_MAPS.length +
      recomb.MATERNAL_AGE_CGER_CURVE.length +
      pangenome.REFERENCE_ERA_BENCHMARKS.length +
      pangenome.SUPERPOPULATION_ASCERTAINMENT.length +
      pangenome.CHALLENGING_STRUCTURAL_LOCI.length +
      domesticate.DOMESTICATE_CORRIDORS.length +
      taphonomy.REGIONAL_TAPHONOMY_M64_CROSSWALK.length +
      taphonomy.SEDADNA_DEPOSITIONAL_REGIMES.length;
    assert.equal(totalRows, 148);
  });

  it('verifies commercial-safe licenseMeta registration, null-prototype citation maps, zero embargoed DOIs, and M60 terminology', () => {
    assert.equal(licenseMeta.STUDIO_12_13_DATASET_IDS.length, 8);
    assert.equal(licenseMeta.STUDIO_12_13_LICENSE_ENTRIES.length, 8);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, 50);

    for (const id of licenseMeta.STUDIO_12_13_DATASET_IDS) {
      const meta = licenseMeta.getDatasetLicenseMeta(id);
      assert.equal(meta.commercialSafe, true);
      assert.equal(meta.version, '2.5.0');
      assert.ok(meta.primaryDois.length >= 1);
      assert.deepEqual(licenseMeta.validateDatasetLicenseMeta(meta), []);
      for (const sp of meta.subpaths) {
        assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath(sp)?.datasetId, id);
      }
    }

    // M60 terminology check on all decoded licenseMeta entries
    for (const entry of licenseMeta.DATASET_LICENSE_LIST) {
      assert.equal(
        FORBIDDEN_DISPLAY_RE.test(`${entry.title} ${entry.attribution}`),
        false,
        `M60 violation in licenseMeta ${entry.datasetId}`,
      );
    }

    // All 8 citation tables: null-prototype, valid https://doi.org/10.*, zero embargoed DOIs
    const citTables = [
      pathogens.ANCIENT_PATHOGENS_CITATIONS,
      geneLang.GENE_LANGUAGE_ENTROPY_CITATIONS,
      ghostAnc.GHOST_ANCESTORS_CITATIONS,
      paleodiet.PALEODIET_CNV_CITATIONS,
      recomb.RECOMBINATION_ATLAS_CITATIONS,
      pangenome.PANGENOME_BIAS_CITATIONS,
      domesticate.DOMESTICATE_COMIGRATION_CITATIONS,
      taphonomy.ADNA_TAPHONOMY_CITATIONS,
    ];
    const uniqueDois = new Set();
    for (const tbl of citTables) {
      assert.equal(Object.getPrototypeOf(tbl), null);
      assert.ok(Object.keys(tbl).length >= 1);
      for (const [key, rec] of Object.entries(tbl)) {
        assert.equal(rec.id, key);
        assert.equal(rec.url, `https://doi.org/${rec.doi}`);
        assert.match(rec.url, /^https:\/\/doi\.org\/10\./);
        assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(rec.doi.toLowerCase()), false, `Embargoed DOI ${rec.doi}`);
        uniqueDois.add(rec.doi);
      }
    }
    assert.equal(uniqueDois.size, 21, 'Expected 21 unique verified DOIs across Studio 12 & 13');

    // M60 check across all 148 dataset rows
    const serializedRows = JSON.stringify([
      pathogens.ANCIENT_PATHOGEN_TAXA,
      pathogens.ANCIENT_PATHOGEN_CURVE,
      geneLang.GENE_LANGUAGE_CASES,
      ghostAnc.SUPER_GHOST_BENCHMARKS,
      paleodiet.PALEODIET_ISOTOPE_ENVELOPES,
      paleodiet.AMY1_COPY_TRAJECTORIES,
      paleodiet.MICROARRAY_CNV_BLIND_SPOTS,
      recomb.AUTOSOME_SEX_RECOMBINATION_MAPS,
      pangenome.REFERENCE_ERA_BENCHMARKS,
      pangenome.SUPERPOPULATION_ASCERTAINMENT,
      pangenome.CHALLENGING_STRUCTURAL_LOCI,
      domesticate.DOMESTICATE_CORRIDORS,
      taphonomy.REGIONAL_TAPHONOMY_M64_CROSSWALK,
      taphonomy.SEDADNA_DEPOSITIONAL_REGIMES,
    ]);
    assert.equal(FORBIDDEN_DISPLAY_RE.test(serializedRows), false, 'M60 terminology violation in Studio 12/13 datasets');
  });
});

describe('Studio 12 Golden Vectors (12/12) & Hostile Input Guards (N12-GEN-01..04)', () => {
  it('N12-GEN-01 (./ancient-pathogens): passes all 3 golden vectors, OD-N12-04 non-medical guard, curve parity, and hostile guards', () => {
    assert.equal(pathogens.ANCIENT_PATHOGENS_GUARD.operatorDecisionId, 'OD-N12-04');
    assert.equal(pathogens.ANCIENT_PATHOGENS_GUARD.nonMedicalHistoricalOnly, true);
    assert.equal(pathogens.ANCIENT_PATHOGENS_GUARD.clinicalClaimsPermitted, false);

    // GV 1: gv_n12_01_wilson_pre_emergence (tol 1e-6)
    const w0 = pathogens.computeWilsonCi95(0, 114);
    assertNear(w0.pHat, 0.0, 1e-6, 'gv_n12_01_wilson_pre_emergence pHat');
    assertNear(w0.ciLow, 0.0, 1e-6, 'gv_n12_01_wilson_pre_emergence ciLow');
    assertNear(w0.ciHigh, 0.032599, 1e-6, 'gv_n12_01_wilson_pre_emergence ciHigh');

    // GV 2: gv_n12_01_wilson_steppe_peak (tol 1e-6)
    const wPeak = pathogens.computeWilsonCi95(68, 164);
    assertNear(wPeak.pHat, 0.414634, 1e-6, 'gv_n12_01_wilson_steppe_peak pHat');
    assertNear(wPeak.ciLow, 0.34203, 1e-6, 'gv_n12_01_wilson_steppe_peak ciLow');
    assertNear(wPeak.ciHigh, 0.491146, 1e-6, 'gv_n12_01_wilson_steppe_peak ciHigh');

    // GV 3: gv_n12_01_logistic_inflection (tol 1e-6)
    assertNear(pathogens.evaluateZoonoticInflectionCurve(10000), 9.3e-5, 1e-6, 'logistic 10000 BP');
    assertNear(pathogens.evaluateZoonoticInflectionCurve(6500), 0.154839, 1e-6, 'logistic 6500 BP');
    assertNear(pathogens.evaluateZoonoticInflectionCurve(6000), 0.31, 1e-6, 'logistic 6000 BP');
    assertNear(pathogens.evaluateZoonoticInflectionCurve(5000), 0.558155, 1e-6, 'logistic 5000 BP');

    // Every stored curve row matches exact Wilson CI
    for (const row of pathogens.ANCIENT_PATHOGEN_CURVE) {
      const w = pathogens.computeWilsonCi95(row.zoonoticHits, row.skeletonCount);
      assertNear(w.pHat, row.zoonoticRate, 1e-6, `curve ${row.id} rate`);
      assertNear(w.ciLow, row.zoonoticWilson95Ci[0], 1e-6, `curve ${row.id} ciLow`);
      assertNear(w.ciHigh, row.zoonoticWilson95Ci[1], 1e-6, `curve ${row.id} ciHigh`);
    }
    assert.equal(pathogens.filterPathogenBinsByRegion('all').length, 12);
    assert.equal(pathogens.filterPathogenBinsByRegion('pontic_caspian_steppe').length, 3);

    // Hostile inputs
    assert.throws(() => pathogens.computeWilsonCi95(-1, 10), RangeError);
    assert.throws(() => pathogens.computeWilsonCi95(11, 10), RangeError);
    assert.throws(() => pathogens.computeWilsonCi95(1, 0), RangeError);
    assert.throws(() => pathogens.computeWilsonCi95(Number.NaN, 10), RangeError);
    assert.throws(() => pathogens.computeWilsonCi95(1, 10, Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => pathogens.evaluateZoonoticInflectionCurve(-1), RangeError);
    assert.throws(() => pathogens.evaluateZoonoticInflectionCurve(Number.NaN), RangeError);
    assert.throws(() => pathogens.evaluateZoonoticInflectionCurve(5000, { ceiling: 0 }), RangeError);
    assert.throws(() => pathogens.evaluateZoonoticInflectionCurve(5000, { slope: -0.1 }), RangeError);
    assert.throws(() => pathogens.evaluateZoonoticInflectionCurve(5000, { inflectionBp: -5 }), RangeError);
    assert.throws(() => pathogens.filterPathogenBinsByRegion('__proto__'), RangeError);
    assert.throws(() => pathogens.filterPathogenBinsByRegion('mars'), RangeError);
  });

  it('N12-GEN-02 (./gene-language-entropy): passes all 3 golden vectors, 12-case parity, and hostile guards', () => {
    // GV 4: gv_n12_02_entropy_bounds (tol 1e-6)
    assertNear(geneLang.computeNormalizedShannonEntropy([0.25, 0.25, 0.25, 0.25]), 1.0, 1e-6, 'entropy uniform4');
    assertNear(geneLang.computeNormalizedShannonEntropy([1.0, 0.0, 0.0, 0.0]), 0.0, 1e-6, 'entropy degenerate4');
    assertNear(geneLang.computeNormalizedShannonEntropy([0.7, 0.2, 0.05, 0.05]), 0.62839, 1e-6, 'entropy skewed4');

    // GV 5: gv_n12_02_pnas_logit_shift (tol 1e-6)
    const h1Mid = geneLang.predictEntropyUnderIsolationShift(0.5, 1.0, 0.11);
    assertNear(h1Mid, 0.527472, 1e-6, 'logit shift H1_mid');
    assertNear((h1Mid - 0.5) * 100, 2.74723, 1e-5, 'logit shift deltaMidPct');
    const h1Spread = geneLang.predictEntropyUnderIsolationShift(0.35, 1.0, 0.11);
    assertNear(h1Spread, 0.375419, 1e-6, 'logit shift H1_spread');
    assertNear((h1Spread - 0.35) * 100, 2.541878, 1e-5, 'logit shift deltaSpreadPct');

    // GV 6: gv_n12_02_dgl_bounds_and_classes (tol 1e-6)
    const hungary = geneLang.computeGeneLanguageDiscordance(0.24, 0.82);
    assertNear(hungary.dGl, 0.58, 1e-6, 'hungary D_GL');
    assert.equal(hungary.classification, 'elite_dominance_language_shift');
    const basque = geneLang.computeGeneLanguageDiscordance(0.56, 0.18);
    assertNear(basque.dGl, -0.38, 1e-6, 'basque D_GL');
    assert.equal(basque.classification, 'linguistic_continuity_through_admixture');
    const bantu = geneLang.computeGeneLanguageDiscordance(0.76, 0.84);
    assertNear(bantu.dGl, 0.08, 1e-6, 'bantu D_GL');
    assert.equal(bantu.classification, 'demic_codispersal_concordant');

    // Verify all 12 curated cases match formula
    for (const c of geneLang.GENE_LANGUAGE_CASES) {
      const res = geneLang.computeGeneLanguageDiscordance(c.geneticTurnoverDg, c.linguisticTurnoverDl);
      assertNear(res.dGl, c.discordanceDgl, 1e-6, `case ${c.id} dGl`);
      assert.equal(res.classification, c.classification, `case ${c.id} class`);
    }
    assert.equal(geneLang.filterGeneLanguageCasesByScope('all').length, 12);
    assert.equal(geneLang.filterGeneLanguageCasesByScope('eu').length, 4);

    // Decimal IEEE-754 boundary cases (0.69 - 0.34 = 0.34999999999999998)
    assert.equal(geneLang.computeGeneLanguageDiscordance(0.34, 0.69).classification, 'elite_dominance_language_shift');
    assert.equal(geneLang.computeGeneLanguageDiscordance(0.69, 0.34).classification, 'linguistic_continuity_through_admixture');

    // Hostile inputs
    assert.throws(() => geneLang.computeNormalizedShannonEntropy([]), RangeError);
    assert.throws(() => geneLang.computeNormalizedShannonEntropy([1.0]), RangeError);
    assert.throws(() => geneLang.computeNormalizedShannonEntropy([-0.1, 1.1]), RangeError);
    assert.throws(() => geneLang.computeNormalizedShannonEntropy([0.5, Number.NaN]), RangeError);
    assert.throws(() => geneLang.computeNormalizedShannonEntropy([0.2, 0.2]), RangeError);
    assert.throws(() => geneLang.predictEntropyUnderIsolationShift(0, 1), RangeError);
    assert.throws(() => geneLang.predictEntropyUnderIsolationShift(1, 1), RangeError);
    assert.throws(() => geneLang.predictEntropyUnderIsolationShift(0.5, Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => geneLang.predictEntropyUnderIsolationShift(0.5, 1, Number.NaN), RangeError);
    assert.throws(() => geneLang.computeGeneLanguageDiscordance(-0.1, 0.5), RangeError);
    assert.throws(() => geneLang.computeGeneLanguageDiscordance(0.5, 1.1), RangeError);
    assert.throws(() => geneLang.filterGeneLanguageCasesByScope('constructor'), RangeError);
  });

  it('N12-GEN-03 (./ghost-ancestors): passes all 3 golden vectors, fragmentation monotonicity, and hostile guards', () => {
    const curve = ghostAnc.computeGhostAncestorCurve(25);
    assert.equal(curve.length, 25);

    // GV 7: gv_n12_03_blocks_and_ghost_curve (tol 1e-4)
    const expMap = {
      1: { blocks: 44.0, geneticAncestors: 2.0, ghostProbability: 0.0 },
      5: { blocks: 326.96, geneticAncestors: 31.9988, ghostProbability: 3.7e-5 },
      7: { blocks: 468.44, geneticAncestors: 124.7052, ghostProbability: 0.025741 },
      10: { blocks: 680.66, geneticAncestors: 497.2296, ghostProbability: 0.514424 },
      15: { blocks: 1034.36, geneticAncestors: 1018.205, ghostProbability: 0.968927 },
      20: { blocks: 1388.06, geneticAncestors: 1387.1417, ghostProbability: 0.998677 },
      25: { blocks: 1741.76, geneticAncestors: 1741.7148, ghostProbability: 0.999948 },
    };
    for (const [gStr, exp] of Object.entries(expMap)) {
      const pt = curve[Number(gStr) - 1];
      assertNear(pt.expectedAutosomalBlocks, exp.blocks, 1e-4, `g${gStr} blocks`);
      assertNear(pt.expectedGeneticAncestors, exp.geneticAncestors, 1e-4, `g${gStr} geneticAncestors`);
      assertNear(pt.ghostProbability, exp.ghostProbability, 1e-4, `g${gStr} ghostProbability`);
    }

    // GV 8: gv_n12_03_chang_fixed_point (tol 1e-6)
    const sStar = ghostAnc.solveChangUniversalAncestorFraction();
    assertNear(sStar, 0.796812, 1e-6, 'Chang s*');
    assertNear(Math.abs(1 - sStar - Math.exp(-2 * sStar)), 0.0, 1e-6, 'Chang residual');

    // GV 9: gv_n12_03_fibonacci_x_and_chang_times (tol 1e-4)
    const g10 = curve[9];
    assert.equal(g10.xAncestorsXX, 144);
    assert.equal(g10.xAncestorsXY, 89);
    const eq1e6 = ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 1_000_000 });
    assertNear(eq1e6.tMrcaGen, 19.9316, 1e-4, 'T_MRCA N=1e6');
    assertNear(eq1e6.tIdenticalAncestorsGen, 35.2789, 1e-4, 'T_IA N=1e6');

    // Higher chromosomal fragmentation reduces single-individual ghost fraction at T_IA
    const eqC1 = ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 10_000, autosomesC: 1 });
    const eqC46 = ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 10_000, autosomesC: 46 });
    assert.ok(eqC1.singleIndividualGhostFractionAtTIa > eqC46.singleIndividualGhostFractionAtTIa);

    // H8-B-02: -Math.expm1 eliminates catastrophic cancellation (E[G] <= B at g=38..50) and supports g=1..50
    const curve50 = ghostAnc.computeGhostAncestorCurve(50);
    assert.equal(curve50.length, 50);
    for (const pt of curve50) {
      assert.ok(
        pt.expectedGeneticAncestors <= pt.expectedAutosomalBlocks,
        `g=${pt.generation}: E[G]=${pt.expectedGeneticAncestors} exceeded B=${pt.expectedAutosomalBlocks}`,
      );
    }
    assertNear(curve50[39].expectedGeneticAncestors, 2802.8599964274938, 1e-10, 'H8-B-02 g=40 expm1 precision');
    assertNear(curve50[49].expectedGeneticAncestors, 3510.25999999453, 1e-10, 'H8-B-02 g=50 expm1 precision');
    const tinyMap = ghostAnc.computeGhostAncestorCurve(40, { autosomesC: 1, mapLengthMorgans: 1e-6 })[39];
    assert.ok(tinyMap.expectedGeneticAncestors <= tinyMap.expectedAutosomalBlocks);
    assertNear(tinyMap.expectedGeneticAncestors, 2.000077999998181, 1e-12, 'H8-B-02 tiny map precision');

    // Hostile inputs
    assert.throws(() => ghostAnc.computeGhostAncestorCurve(0), RangeError);
    assert.throws(() => ghostAnc.computeGhostAncestorCurve(51), RangeError);
    assert.throws(() => ghostAnc.computeGhostAncestorCurve(10, { autosomesC: 0 }), RangeError);
    assert.throws(() => ghostAnc.computeGhostAncestorCurve(10, { mapLengthMorgans: -1 }), RangeError);
    assert.throws(() => ghostAnc.computeGhostAncestorCurve(10, { generationYears: Number.NaN }), RangeError);
    assert.throws(() => ghostAnc.solveChangUniversalAncestorFraction(0), RangeError);
    assert.throws(() => ghostAnc.computeSuperGhostEquilibrium(null), RangeError);
    assert.throws(() => ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 1 }), RangeError);
    assert.throws(() => ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 1000, autosomesC: -5 }), RangeError);
    assert.throws(() => ghostAnc.computeSuperGhostEquilibrium({ effectivePopN: 1000, mapLengthMorgans: 0 }), RangeError);
  });

  it('N12-GEN-04 (./paleodiet-cnv): passes all 3 golden vectors, DTC CNV blind-spot audit, and hostile guards', () => {
    // GV 10: gv_n12_04_c4_mixing (tol 1e-6)
    assertNear(paleodiet.computeC4DietFraction(-20.0), 0.041667, 1e-6, 'C4 neolithicC3');
    assertNear(paleodiet.computeC4DietFraction(-14.5), 0.5, 1e-6, 'C4 midpointMix');
    assertNear(paleodiet.computeC4DietFraction(-10.5), 0.833333, 1e-6, 'C4 eastAsianMillet');
    assertNear(paleodiet.computeC4DietFraction(-9.2), 0.941667, 1e-6, 'C4 mesoamericanMaize');

    // GV 11: gv_n12_04_mahalanobis_envelope (tol 1e-6)
    const ranked = paleodiet.rankPaleodietEnvelopes(-18.8, 12.1);
    assert.equal(ranked.length, 8);
    assert.equal(ranked[0].envelopeId, 'steppe_pastoralist_dairy');
    assertNear(ranked[0].mahalanobisDistance, 0.0, 1e-6, 'Mahalanobis steppe');
    const neo = ranked.find(r => r.envelopeId === 'neolithic_c3_cereal');
    assert.ok(neo);
    assertNear(neo.mahalanobisDistance, 3.630258, 1e-6, 'Mahalanobis neolithicC3');

    // GV 12: gv_n12_04_amy1_rate_per_gen (tol 1e-6)
    const amyRate = paleodiet.computeAmy1ExpansionRatePerGen(4.0, 7.2, 12000, 3000, 28);
    assertNear(amyRate, 0.00995556, 1e-6, 'AMY1 expansion rate per gen');

    // DTC blind-spot audit invariant
    const dtcRows = paleodiet.MICROARRAY_CNV_BLIND_SPOTS.filter(r => r.vendor !== 'LongRead_WGS_Benchmark');
    assert.equal(dtcRows.length, 3);
    for (const r of dtcRows) assert.equal(r.canCallAmy1Cnv, false);
    assert.equal(paleodiet.MICROARRAY_CNV_BLIND_SPOTS.find(r => r.vendor === 'LongRead_WGS_Benchmark')?.canCallAmy1Cnv, true);

    // Hostile inputs (incl. H8-B-03 endmember bounds [-40, 5] & float64 overflow guard)
    assert.throws(() => paleodiet.computeC4DietFraction(Number.NaN), RangeError);
    assert.throws(() => paleodiet.computeC4DietFraction(-15, -8.5, -20.5), RangeError);
    assert.throws(() => paleodiet.computeC4DietFraction(-15, Number.NaN, -8.5), RangeError);
    assert.throws(() => paleodiet.computeC4DietFraction(-15, -1e308, 1e308), RangeError);
    assert.throws(() => paleodiet.computeC4DietFraction(-15, -41, -8.5), RangeError);
    assert.throws(() => paleodiet.computeC4DietFraction(-15, -20.5, 6), RangeError);
    assert.throws(() => paleodiet.rankPaleodietEnvelopes(-99, 10), RangeError);
    assert.throws(() => paleodiet.rankPaleodietEnvelopes(-18, Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(0, 7, 12000, 3000), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(4, -1, 12000, 3000), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(4, 7, 0, 0), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(4, 7, 3000, 12000), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(4, 7, 12000, 3000, 0), RangeError);
    assert.throws(() => paleodiet.computeAmy1ExpansionRatePerGen(4, 7.2, 1e-320, 0, 100), RangeError);
  });
});

describe('Studio 13 Golden Vectors (12/12) & Hostile Input Guards (N13-GEN-01..04)', () => {
  it('N13-GEN-01 (./recombination-atlas): passes all 3 golden vectors, chr 1..22 persistence, and hostile guards', () => {
    // GV 13: gv_n13_01_sex_tract_decay_g5 (tol 1e-6)
    const mat5 = recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 0, segmentLengthMb: 10 });
    const pat5 = recomb.computeAncestryTractPersistence({ femaleMeioses: 0, maleMeioses: 5, segmentLengthMb: 10 });
    assertNear(mat5.expectedTractLengthMb, 13.067727, 1e-6, 'pureMaternalMeanMb');
    assertNear(pat5.expectedTractLengthMb, 20.535, 1e-6, 'purePaternalMeanMb');
    assertNear(pat5.expectedTractLengthMb / mat5.expectedTractLengthMb, 1.571429, 1e-6, 'paternalToMaternalLengthRatio');
    assertNear(mat5.survivalProbabilityAtLength, 0.46522, 1e-6, 'pureMaternalSurv10Mb');
    assertNear(pat5.survivalProbabilityAtLength, 0.614483, 1e-6, 'purePaternalSurv10Mb');

    // GV 14: gv_n13_01_coldspot_persistence (tol 1e-5)
    const avg10 = recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 5, segmentLengthMb: 10, localRateScale: 1.0 });
    const cold10 = recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 5, segmentLengthMb: 10, localRateScale: 0.2 });
    assertNear(avg10.expectedTractLengthMb, 7.98583333, 1e-5, 'meanMbAvg');
    assertNear(cold10.expectedTractLengthMb, 39.92916667, 1e-5, 'meanMbColdspot');
    assertNear(cold10.expectedTractLengthMb / avg10.expectedTractLengthMb, 5.0, 1e-5, 'coldspot persistenceRatio');

    // GV 15: gv_n13_01_map_totals_and_cger (tol 1e-6)
    const femaleSum = recomb.AUTOSOME_SEX_RECOMBINATION_MAPS.reduce((a, r) => a + r.femaleCm, 0);
    const maleSum = recomb.AUTOSOME_SEX_RECOMBINATION_MAPS.reduce((a, r) => a + r.maleCm, 0);
    const sexAvgSum = recomb.AUTOSOME_SEX_RECOMBINATION_MAPS.reduce((a, r) => a + r.sexAvgCm, 0);
    assertNear(femaleSum, 4400.0, 1e-6, 'femaleTotalCm');
    assertNear(maleSum, 2800.0, 1e-6, 'maleTotalCm');
    assertNear(sexAvgSum, 3537.0, 1e-6, 'sexAvgTotalCm');
    const cger20 = recomb.MATERNAL_AGE_CGER_CURVE.find(b => b.maternalAgeYr === 20);
    const cger40 = recomb.MATERNAL_AGE_CGER_CURVE.find(b => b.maternalAgeYr === 40);
    assert.ok(cger20 && cger40);
    assertNear(cger40.cgerNcoToCoRatio / cger20.cgerNcoToCoRatio, 2.8, 1e-6, 'cgerRatioFoldIncrease');

    // Chromosome-specific path
    const chr19 = recomb.computeAncestryTractPersistence({ femaleMeioses: 3, maleMeioses: 2, segmentLengthMb: 5, chr: 19 });
    assert.ok(chr19.expectedTractLengthMb > 0 && chr19.survivalProbabilityAtLength > 0 && chr19.survivalProbabilityAtLength < 1);
    assert.equal(recomb.getAutosomeRecombinationProfile(19).chr, 19);

    // Hostile inputs
    assert.throws(() => recomb.getAutosomeRecombinationProfile(0), RangeError);
    assert.throws(() => recomb.getAutosomeRecombinationProfile(23), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence(null), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: 0, maleMeioses: 0, segmentLengthMb: 10 }), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: -1, maleMeioses: 5, segmentLengthMb: 10 }), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: Number.NaN, segmentLengthMb: 10 }), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 0, segmentLengthMb: -1 }), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 0, segmentLengthMb: 10, localRateScale: 0 }), RangeError);
    assert.throws(() => recomb.computeAncestryTractPersistence({ femaleMeioses: 5, maleMeioses: 0, segmentLengthMb: 10, chr: 99 }), RangeError);
    assert.throws(
      () => recomb.computeAncestryTractPersistence({ femaleMeioses: Number.MIN_VALUE, maleMeioses: 0, segmentLengthMb: 10, localRateScale: Number.MIN_VALUE }),
      RangeError,
    );
  });

  it('N13-GEN-02 (./pangenome-bias): passes all 3 golden vectors, OD-N13-02 GRCh37 policy, and hostile guards', () => {
    assert.equal(pangenome.PANGENOME_COORDINATE_POLICY.operatorDecisionId, 'OD-N13-02');
    assert.equal(pangenome.PANGENOME_COORDINATE_POLICY.rsidExplorerBuild, 'GRCh37/hg19');
    assert.equal(pangenome.PANGENOME_COORDINATE_POLICY.personalWgsUpload, false);

    // GV 16: gv_n13_02_hprc2_error_reduction (tol 1e-6)
    const relErrRed = pangenome.computeUnreliableReductionRatio(6.9, 3.1);
    assertNear(relErrRed, 0.550725, 1e-6, 'relativeErrorReduction');
    assertNear(
      pangenome.PANGENOME_BIAS_CONSTANTS.hprc2MultiallelicSvPct /
        pangenome.PANGENOME_BIAS_CONSTANTS.thousandGenomesMultiallelicSvPct,
      4.166667,
      1e-6,
      'multiallelicSvGainRatio',
    );
    assertNear(
      pangenome.PANGENOME_BIAS_CONSTANTS.hprc2DifficultRegionsPct -
        pangenome.PANGENOME_BIAS_CONSTANTS.linearDifficultRegionsPct,
      6.4,
      1e-6,
      'difficultRegionsDeltaPct',
    );

    // GV 17: gv_n13_02_linear_blind_spot (tol 1e-6)
    assertNear(pangenome.computeLinearReferenceBlindSpot(78.5, 99.43), 0.2105, 1e-6, 'grch37BlindSpotFraction');
    assertNear(pangenome.computeLinearReferenceBlindSpot(84.2, 99.43), 0.153173, 1e-6, 'grch38BlindSpotFraction');

    // GV 18: gv_n13_02_ascertainment_gap (tol 1e-6)
    const gap = pangenome.computeAscertainmentGap('EUR', 'AFR');
    assertNear(gap.captureGap, 0.19, 1e-6, 'EUR-AFR captureGap');
    assertNear(gap.hetDistortionSpread, 0.2, 1e-6, 'EUR-AFR hetDistortionSpread');

    // Hostile inputs
    assert.throws(() => pangenome.getSuperpopulationAscertainment('__proto__'), RangeError);
    assert.throws(() => pangenome.getSuperpopulationAscertainment('XYZ'), RangeError);
    assert.throws(() => pangenome.computeLinearReferenceBlindSpot(-1), RangeError);
    assert.throws(() => pangenome.computeLinearReferenceBlindSpot(99.9, 99.43), RangeError);
    assert.throws(() => pangenome.computeLinearReferenceBlindSpot(80, 0), RangeError);
    assert.throws(() => pangenome.computeUnreliableReductionRatio(0, 3.1), RangeError);
    assert.throws(() => pangenome.computeUnreliableReductionRatio(6.9, -1), RangeError);
    assert.throws(() => pangenome.computeUnreliableReductionRatio(Number.NaN, 3.1), RangeError);
    assert.throws(() => pangenome.computeUnreliableReductionRatio(Number.MIN_VALUE, 100), RangeError);
  });

  it('N13-GEN-03 (./domesticate-comigration): passes all 3 golden vectors, 10-corridor parity, OD-N13-03 policy, and hostile guards', () => {
    assert.equal(domesticate.DOMESTICATE_SNAPSHOT_POLICY.operatorDecisionId, 'OD-N13-03');
    assert.equal(domesticate.DOMESTICATE_SNAPSHOT_POLICY.runtimeNetworkCalls, 0);

    // GV 19: gv_n13_03_demic_comigration (tol 1e-6)
    const r1 = domesticate.computeHumanDomesticateConcordance(0.55, 0.525);
    assertNear(r1.cHd, 0.975, 1e-6, 'demic cHd');
    assertNear(r1.deltaHd, -0.025, 1e-6, 'demic deltaHd');
    assert.equal(r1.classification, 'demic_comigration');

    // GV 20: gv_n13_03_trade_diffusion (tol 1e-6)
    const r2 = domesticate.computeHumanDomesticateConcordance(0.15, 0.62);
    assertNear(r2.cHd, 0.53, 1e-6, 'trade cHd');
    assertNear(r2.deltaHd, 0.47, 1e-6, 'trade deltaHd');
    assert.equal(r2.classification, 'domesticate_trade_diffusion');

    // GV 21: gv_n13_03_local_herd_adoption (tol 1e-6)
    const r3 = domesticate.computeHumanDomesticateConcordance(0.68, 0.22);
    assertNear(r3.cHd, 0.54, 1e-6, 'adoption cHd');
    assertNear(r3.deltaHd, -0.46, 1e-6, 'adoption deltaHd');
    assert.equal(r3.classification, 'human_migration_local_herd_adoption');

    // Every one of 10 corridors matches formula & classification
    for (const c of domesticate.DOMESTICATE_CORRIDORS) {
      const res = domesticate.computeHumanDomesticateConcordance(c.humanTurnoverDeltaH, c.domesticateTurnoverDeltaD);
      assertNear(res.cHd, c.concordanceChd, 1e-6, `corridor ${c.id} cHd`);
      assertNear(res.deltaHd, c.decouplingDeltaHd, 1e-6, `corridor ${c.id} deltaHd`);
      assert.equal(res.classification, c.classification, `corridor ${c.id} class`);
    }
    assert.equal(domesticate.filterCorridorsBySpecies('all').length, 10);
    assert.equal(domesticate.filterCorridorsBySpecies('ovis_aries').length, 5);
    assert.equal(domesticate.filterCorridorsBySpecies('canis_familiaris').length, 5);

    // Decimal IEEE-754 boundary cases (0.29 - 0.04 = 0.24999999999999997) + H8-B-06 -0 normalization
    assert.equal(domesticate.computeHumanDomesticateConcordance(0.04, 0.29).classification, 'domesticate_trade_diffusion');
    assert.equal(domesticate.computeHumanDomesticateConcordance(0.29, 0.04).classification, 'human_migration_local_herd_adoption');
    assert.equal(domesticate.computeHumanDomesticateConcordance(0.35, 0.35).classification, 'demic_comigration');
    const negZeroDom = domesticate.computeHumanDomesticateConcordance(0, -0);
    assert.equal(Object.is(negZeroDom.deltaHd, -0), false);
    assert.equal(Object.is(negZeroDom.deltaHd, 0), true);
    const negZeroDom2 = domesticate.computeHumanDomesticateConcordance(-0, 1);
    assert.equal(Object.is(negZeroDom2.cHd, -0), false);
    const negZeroGl = geneLang.computeGeneLanguageDiscordance(0, -0);
    assert.equal(Object.is(negZeroGl.dGl, -0), false);
    assert.equal(Object.is(negZeroGl.dG, -0), false);
    assert.equal(Object.is(negZeroGl.dL, -0), false);
    assert.equal(Object.is(negZeroGl.absDiscordance, -0), false);
    // Whole-class sibling -0 checks across Studio 12/13 (adnaTaphonomy, recombinationAtlas, ancientPathogens)
    const negZeroTaph = taphonomy.computeArrheniusPreservation(-0, -0);
    assert.equal(Object.is(negZeroTaph.tempC, -0), false);
    assert.equal(Object.is(negZeroTaph.thermalAgeEquivalentAt10CYr, -0), false);
    const negZeroRecF = recomb.computeAncestryTractPersistence({ femaleMeioses: -0, maleMeioses: 1, segmentLengthMb: 10 });
    assert.equal(Object.is(negZeroRecF.femaleMeioses, -0), false);
    const negZeroRecM = recomb.computeAncestryTractPersistence({ femaleMeioses: 1, maleMeioses: -0, segmentLengthMb: 10 });
    assert.equal(Object.is(negZeroRecM.maleMeioses, -0), false);
    const negZeroWilson = pathogens.computeWilsonCi95(-0, 100);
    assert.equal(Object.is(negZeroWilson.pHat, -0), false);

    // Hostile inputs
    assert.throws(() => domesticate.computeHumanDomesticateConcordance(-0.01, 0.5), RangeError);
    assert.throws(() => domesticate.computeHumanDomesticateConcordance(0.5, 1.01), RangeError);
    assert.throws(() => domesticate.computeHumanDomesticateConcordance(Number.NaN, 0.5), RangeError);
    assert.throws(() => domesticate.filterCorridorsBySpecies('prototype'), RangeError);
    assert.throws(() => domesticate.filterCorridorsBySpecies('bos_taurus'), RangeError);
  });

  it('N13-GEN-04 (./adna-taphonomy): passes all 3 golden vectors, regional crosswalk parity, adsorption kinetics, and hostile guards', () => {
    assert.equal(taphonomy.ADNA_TAPHONOMY_SNAPSHOT_POLICY.operatorDecisionId, 'OD-N13-03');
    assert.equal(taphonomy.ADNA_TAPHONOMY_SNAPSHOT_POLICY.runtimeNetworkCalls, 0);

    // GV 22: gv_n13_04_arrhenius_half_lives (tol 1e-3)
    const expTemps = [
      [-5.0, 3.6285e-5, 19102.8599],
      [0.0, 0.000102936, 6733.7707],
      [10.0, 0.0007417686, 934.452],
      [13.1, 0.0013304169, 521.0],
      [17.0, 0.0027257263, 254.2982],
      [26.0, 0.0132836687, 52.1804],
      [28.0, 0.0186460674, 37.1739],
    ];
    for (const [tempC, expK, expHalf] of expTemps) {
      const res = taphonomy.computeArrheniusPreservation(tempC, 200);
      assertNear(res.rateConstantYrInv, expK, 1e-6, `Arrhenius k(${tempC} C)`);
      assertNear(res.halfLifeYr, expHalf, 1e-3, `Arrhenius t1/2(${tempC} C)`);
    }

    // GV 23: gv_n13_04_permafrost_vs_tropical_ratio (tol 1e-3)
    const perm200 = taphonomy.computeArrheniusPreservation(-5.0, 200);
    const trop200 = taphonomy.computeArrheniusPreservation(26.0, 200);
    const trop2000 = taphonomy.computeArrheniusPreservation(26.0, 2000);
    assertNear(perm200.halfLifeYr / trop200.halfLifeYr, 366.0926, 1e-3, 'permafrostToTropicalHalfLifeRatio');
    assertNear(trop2000.thermalAgeEquivalentAt10CYr, 35816.206, 1e-2, 'tropical2000YrEquivalentAt10C');
    assertNear(trop200.survivingFraction, 0.070177, 1e-4, 'survivingFractionTropical200Yr');
    assertNear(perm200.survivingFraction, 0.992769, 1e-4, 'survivingFractionPermafrost200Yr');

    // GV 24: gv_n13_04_sedadna_enrichment_and_m64_contrast (tol 1e-5)
    const siltVsSand = taphonomy.computeSedaDnaEnrichmentRatio(
      'lacustrine_laminated_silt',
      'alluvial_laminated_sand',
    );
    assertNear(siltVsSand, 2.515219, 1e-5, 'siltToSandRatio');
    const africaRow = taphonomy.getRegionalTaphonomyRow('africa');
    const europeRow = taphonomy.getRegionalTaphonomyRow('europe');
    assertNear(africaRow.m64BronzeDeficitMult / europeRow.m64BronzeDeficitMult, 62.772727, 1e-5, 'africaToEuropeBronzeDeficitRatio');

    // Crosswalk kinetic parity + mineral adsorption slows decay
    for (const row of taphonomy.REGIONAL_TAPHONOMY_M64_CROSSWALK) {
      const kRes = taphonomy.computeArrheniusPreservation(row.meanAnnualTempC, 1000);
      assertNear(kRes.arrheniusHalfLifeYr ?? kRes.halfLifeYr, row.arrheniusHalfLifeYr, 1e-2, `crosswalk ${row.regionId}`);
    }
    const adsorbed = taphonomy.computeArrheniusPreservation(26.0, 200, 0.85);
    assert.ok(adsorbed.survivingFraction > trop200.survivingFraction);

    // Hostile inputs
    assert.throws(() => taphonomy.getRegionalTaphonomyRow('__proto__'), RangeError);
    assert.throws(() => taphonomy.getRegionalTaphonomyRow('antarctica'), RangeError);
    assert.throws(() => taphonomy.computeSedaDnaEnrichmentRatio('__proto__', 'alluvial_laminated_sand'), RangeError);
    assert.throws(() => taphonomy.computeSedaDnaEnrichmentRatio('lacustrine_laminated_silt', 'unknown'), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(-61, 1000), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(81, 1000), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(Number.NaN, 1000), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(10, -1), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(10, 1000, -0.1), RangeError);
    assert.throws(() => taphonomy.computeArrheniusPreservation(10, 1000, 1.0), RangeError);
  });
});

describe('v2.5.0 Read-Only CLI (40 commands) & MCP (34 tools + g25_* aliases) Integration', () => {
  it('executes all 8 Studio 12 & 13 CLI commands and MCP tools cleanly and fails closed on invalid arguments', async () => {
    const cliCases = [
      ['ancient-pathogens', '--region', 'pontic_caspian_steppe', '--years-bp', '5000', '--hits', '68', '--skeletons', '164', '--json'],
      ['gene-language-entropy', '--scope', 'eu', '--dg', '0.24', '--dl', '0.82', '--baseline-entropy', '0.5', '--delta-z', '1', '--json'],
      ['ghost-ancestors', '--max-gen', '10', '--pop-n', '1000000', '--json'],
      ['paleodiet-cnv', '--d13c', '-18.8', '--d15n', '12.1', '--cn-start', '4', '--cn-end', '7.2', '--t-start-bp', '12000', '--t-end-bp', '3000', '--json'],
      ['recombination-atlas', '--female-meioses', '0', '--male-meioses', '5', '--segment-mb', '10', '--json'],
      ['pangenome-bias', '--superpop', 'AFR', '--linear-pct', '78.5', '--baseline-unreliable', '6.9', '--improved-unreliable', '3.1', '--json'],
      ['domesticate-comigration', '--species', 'ovis_aries', '--delta-h', '0.55', '--delta-d', '0.525', '--json'],
      ['adna-taphonomy', '--region', 'africa', '--temp-c', '-5', '--burial-age', '200', '--json'],
    ];
    for (const argv of cliCases) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI ${argv[0]} failed: ${res.stderr}`);
      assert.ok(res.data && typeof res.data === 'object');
    }
    const badCli = await runCli(['adna-taphonomy', '--temp-c', 'not-a-number', '--json']);
    assert.equal(badCli.exitCode, 1);

    // H8-B-02 CLI/MCP: maxGeneration up to 50 succeeds and 51 fails closed
    const cliG50 = await runCli(['ghost-ancestors', '--max-gen', '50', '--json']);
    assert.equal(cliG50.exitCode, 0, cliG50.stderr);
    assert.equal(cliG50.data.curve.length, 50);
    assert.equal((await runCli(['ghost-ancestors', '--max-gen', '51', '--json'])).exitCode, 1);

    // H8-B-04: unknown single-dash flags, stray positionals, and missing flag value before --json fail closed in JSON
    const badShortFlag = await runCli(['ancient-pathogens', '-r', 'pontic_caspian_steppe', '--json']);
    assert.equal(badShortFlag.exitCode, 1);
    assert.equal(JSON.parse(badShortFlag.stderr).code, 'UNKNOWN_FLAG');

    const badPositional = await runCli(['ancient-pathogens', 'stray-positional', '--json']);
    assert.equal(badPositional.exitCode, 1);
    assert.equal(JSON.parse(badPositional.stderr).code, 'UNKNOWN_ARGUMENT');

    const missingBeforeJson = await runCli(['adna-taphonomy', '--temp-c', '--json']);
    assert.equal(missingBeforeJson.exitCode, 1);
    assert.equal(JSON.parse(missingBeforeJson.stderr).code, 'MISSING_FLAG_VALUE');

    const missingBeforeJsonOne = await runCli(['adna-taphonomy', '--temp-c', '--json=1']);
    assert.equal(missingBeforeJsonOne.exitCode, 1);
    assert.equal(JSON.parse(missingBeforeJsonOne.stderr).code, 'MISSING_FLAG_VALUE');

    // Negative numbers as flag values must still parse cleanly after H8-B-04
    const negValCli = await runCli(['adna-taphonomy', '--temp-c', '-5', '--burial-age', '200', '--json']);
    assert.equal(negValCli.exitCode, 0, negValCli.stderr);

    // C-1 / C-4: Unpaired CLI companion flags fail closed with MISSING_REQUIRED_FLAG
    for (const unpaired of [
      ['ancient-pathogens', '--hits', '10', '--json'],
      ['gene-language-entropy', '--dg', '0.5', '--json'],
      ['gene-language-entropy', '--delta-z', '999', '--json'],
      ['paleodiet-cnv', '--d15n', '999', '--json'],
      ['paleodiet-cnv', '--cn-start', '4', '--json'],
      ['pangenome-bias', '--pangenome-pct', '-5', '--json'],
      ['pangenome-bias', '--baseline-unreliable', '6.9', '--json'],
      ['domesticate-comigration', '--delta-h', '0.5', '--json'],
    ]) {
      const r = await runCli(unpaired);
      assert.equal(r.exitCode, 1, `Expected CLI fail-closed on ${unpaired.join(' ')}`);
      assert.equal(JSON.parse(r.stderr).code, 'MISSING_REQUIRED_FLAG');
    }

    // C-2: Paternal-only --male-meioses 5 defaults femaleMeioses to 0
    const patOnlyCli = await runCli(['recombination-atlas', '--male-meioses', '5', '--segment-mb', '10', '--json']);
    assert.equal(patOnlyCli.exitCode, 0);
    assert.equal(patOnlyCli.data.persistence.femaleMeioses, 0);
    assert.equal(patOnlyCli.data.persistence.maleMeioses, 5);
    assertNear(patOnlyCli.data.persistence.expectedTractLengthMb, 20.535, 1e-6, 'CLI paternal-only tract length');

    assert.equal(MCP_TOOLS.length, 53);
    const mcpCases = [
      { name: 'ohge_ancient_pathogens', arguments: { region: 'pontic_caspian_steppe', yearsBp: 6000, hits: 0, skeletons: 114 } },
      { name: 'g25_gene_language_entropy', arguments: { scope: 'af', geneticTurnoverDg: 0.76, linguisticTurnoverDl: 0.84, baselineEntropy: 0.35 } },
      { name: 'ohge_ghost_ancestors', arguments: { maxGeneration: 10, effectivePopN: 1000000 } },
      { name: 'g25_paleodiet_cnv', arguments: { delta13C: -18.8, delta15N: 12.1, cnStart: 4, cnEnd: 7.2, tStartBp: 12000, tEndBp: 3000 } },
      { name: 'ohge_recombination_atlas', arguments: { femaleMeioses: 5, maleMeioses: 0, segmentLengthMb: 10, chr: 6 } },
      { name: 'g25_pangenome_bias', arguments: { superpopulation: 'EUR', linearCoveragePct: 84.2, baselineUnreliablePct: 6.9, improvedUnreliablePct: 3.1 } },
      { name: 'ohge_domesticate_comigration', arguments: { species: 'canis_familiaris', humanTurnoverDeltaH: 0.15, domesticateTurnoverDeltaD: 0.62 } },
      { name: 'g25_adna_taphonomy', arguments: { regionId: 'africa', tempC: 26, burialAgeYr: 2000 } },
    ];
    let id = 900;
    for (const tc of mcpCases) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: tc });
      assert.equal(resp.result.isError, false, `MCP ${tc.name} failed: ${resp.result.content[0].text}`);
    }
    // C-2 MCP: paternal-only { maleMeioses: 5 } defaults femaleMeioses to 0
    const patOnlyMcp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 950,
      method: 'tools/call',
      params: { name: 'ohge_recombination_atlas', arguments: { maleMeioses: 5 } },
    });
    assert.equal(patOnlyMcp.result.isError, false);
    const patMcpBody = JSON.parse(patOnlyMcp.result.content[0].text);
    assert.equal(patMcpBody.persistence.femaleMeioses, 0);
    assert.equal(patMcpBody.persistence.maleMeioses, 5);

    // C-1 MCP: Unpaired dependent or paired arguments fail closed
    for (const badParams of [
      { name: 'ohge_adna_taphonomy', arguments: { tempC: 999 } },
      { name: 'ohge_ancient_pathogens', arguments: { hits: 5 } },
      { name: 'ohge_gene_language_entropy', arguments: { geneticTurnoverDg: 0.4 } },
      { name: 'ohge_gene_language_entropy', arguments: { deltaHomozygositySd: 999 } },
      { name: 'ohge_paleodiet_cnv', arguments: { delta15N: 999 } },
      { name: 'ohge_paleodiet_cnv', arguments: { cnStart: 4 } },
      { name: 'ohge_pangenome_bias', arguments: { pangenomeCoveragePct: -5 } },
      { name: 'ohge_pangenome_bias', arguments: { baselineUnreliablePct: 6.9 } },
      { name: 'ohge_domesticate_comigration', arguments: { humanTurnoverDeltaH: 0.5 } },
    ]) {
      const badMcp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: id++,
        method: 'tools/call',
        params: badParams,
      });
      assert.equal(badMcp.result.isError, true, `Expected MCP fail-closed on ${JSON.stringify(badParams)}`);
    }

    // H8-B-02 MCP: maxGeneration 50 succeeds, 51 fails closed
    const mcpG50 = await handleMcpMessage({
      jsonrpc: '2.0',
      id: id++,
      method: 'tools/call',
      params: { name: 'ohge_ghost_ancestors', arguments: { maxGeneration: 50 } },
    });
    assert.equal(mcpG50.result.isError, false);
    assert.equal(JSON.parse(mcpG50.result.content[0].text).curve.length, 50);
    const mcpG51 = await handleMcpMessage({
      jsonrpc: '2.0',
      id: id++,
      method: 'tools/call',
      params: { name: 'ohge_ghost_ancestors', arguments: { maxGeneration: 51 } },
    });
    assert.equal(mcpG51.result.isError, true);

    // H8-B-05: Uniform fail-closed null rejection across all 8 Studio 12/13 MCP tools
    for (const nullParams of [
      { name: 'ohge_ancient_pathogens', arguments: { region: null } },
      { name: 'ohge_gene_language_entropy', arguments: { scope: null } },
      { name: 'ohge_ghost_ancestors', arguments: { maxGeneration: null } },
      { name: 'ohge_paleodiet_cnv', arguments: { delta13C: null } },
      { name: 'ohge_recombination_atlas', arguments: { femaleMeioses: null } },
      { name: 'ohge_recombination_atlas', arguments: { maleMeioses: null } },
      { name: 'ohge_pangenome_bias', arguments: { superpopulation: null } },
      { name: 'ohge_domesticate_comigration', arguments: { species: null } },
      { name: 'ohge_adna_taphonomy', arguments: { tempC: null } },
      { name: 'ohge_mtdna', arguments: { yCladeIds: [null] } },
    ]) {
      const nullResp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: id++,
        method: 'tools/call',
        params: nullParams,
      });
      assert.equal(nullResp.result.isError, true, `Expected H8-B-05 fail-closed null rejection for ${JSON.stringify(nullParams)}`);
    }
  });
});
