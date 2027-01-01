import assert from 'node:assert/strict';
import { EXPECTED_DATASET_LICENSE_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SRC_DIR = path.join(REPO_ROOT, 'src');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);

const g25 = await imp('index.js');
const ohge = await imp('ohgeDecode.js');
const licenseMeta = await imp('licenseMeta.js');
const hor = await imp('centromereHorDynamics.js');
const xpar = await imp('xparDosageEvolution.js');
const mito = await imp('mitonuclearDisequilibrium.js');
const roh = await imp('rohEndogamyLab.js');
const pcaMiss = await imp('pcaMissingnessLab.js');
const qpadm = await imp('qpadmFdrSslAuditor.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;

const V320_DIST_FILES = [
  'centromereHorDynamics.js',
  'xparDosageEvolution.js',
  'mitonuclearDisequilibrium.js',
  'rohEndogamyLab.js',
  'pcaMissingnessLab.js',
  'qpadmFdrSslAuditor.js',
];

const V320_SUBPATHS = [
  './centromere-hor-dynamics',
  './centromereHorDynamics',
  './xpar-dosage-evolution',
  './xparDosageEvolution',
  './mitonuclear-disequilibrium',
  './mitonuclearDisequilibrium',
  './roh-endogamy-lab',
  './rohEndogamyLab',
  './pca-missingness-lab',
  './pcaMissingnessLab',
  './qpadm-fdr-ssl-auditor',
  './qpadmFdrSslAuditor',
];

function traceTransitiveDistClosure(entryFile) {
  const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const visited = new Set();
  const stack = [path.join(DIST_DIR, entryFile)];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const code = readFileSync(cur, 'utf8');
    impRe.lastIndex = 0;
    let m;
    while ((m = impRe.exec(code)) !== null) {
      stack.push(path.resolve(path.dirname(cur), m[1]));
    }
  }
  return [...visited].map(p => path.relative(REPO_ROOT, p).replace(/\\/g, '/')).sort();
}

function assertClose(actual, expected, tol = 1e-6, label = 'val') {
  assert.equal(typeof actual, 'number', `${label}: expected number`);
  assert.ok(Number.isFinite(actual), `${label}: non-finite ${actual}`);
  assert.equal(Object.is(actual, -0), false, `${label}: negative zero`);
  const diff = Math.abs(actual - expected);
  const bound = tol * Math.max(1, Math.abs(expected));
  assert.ok(diff <= bound, `${label}: |${actual} - ${expected}| = ${diff} > ${bound}`);
}

function assertDeepFrozenFiniteNoNegZero(val, loc = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${loc}: non-finite ${val}`);
    assert.equal(Object.is(val, -0), false, `${loc}: negative zero`);
    return;
  }
  if (val === null || typeof val !== 'object') return;
  assert.equal(Object.isFrozen(val), true, `${loc}: expected frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenFiniteNoNegZero(val[i], `${loc}[${i}]`);
    return;
  }
  for (const k of Object.keys(val)) assertDeepFrozenFiniteNoNegZero(val[k], `${loc}.${k}`);
}

function countLoc(filePath) {
  return readFileSync(filePath, 'utf8').split(/\r?\n/).length;
}

describe('v3.2.0 Architecture: 0 B Eager Root FLJS, 24/24 G25-Free Firewall, LOC Caps, LicenseMeta, Zero Preprints', () => {
  it('enforces 0 B eager root FLJS, pure browser-ESM, 171 exports, 48 licenseMeta entries, LOC caps, and 24/24 G25-free closure', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);
    for (const f of V320_DIST_FILES) {
      const stem = f.replace(/\.js$/, '');
      assert.equal(indexJs.includes(stem), false, `dist/index.js must not import ${stem}`);
    }

    const forbiddenRuntimeRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    for (const f of V320_DIST_FILES) {
      const code = readFileSync(path.join(DIST_DIR, f), 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
    }

    // Strict source LOC ceilings mandated by prompt & Studio #22/#23 specs
    assert.ok(countLoc(path.join(SRC_DIR, 'centromereHorDynamics.ts')) <= 460, 'centromereHorDynamics.ts > 460 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'xparDosageEvolution.ts')) <= 440, 'xparDosageEvolution.ts > 440 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'mitonuclearDisequilibrium.ts')) <= 420, 'mitonuclearDisequilibrium.ts > 420 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'rohEndogamyLab.ts')) <= 420, 'rohEndogamyLab.ts > 420 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'pcaMissingnessLab.ts')) <= 360, 'pcaMissingnessLab.ts > 360 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'qpadmFdrSslAuditor.ts')) <= 420, 'qpadmFdrSslAuditor.ts > 420 LOC');

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    for (const sp of V320_SUBPATHS) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing export ${sp}`);
    }

    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.equal(licenseMeta.V320_DATASET_IDS.length, 6);
    assert.equal(licenseMeta.V320_LICENSE_ENTRIES.length, 6);
    for (const id of licenseMeta.V320_DATASET_IDS) {
      const meta = licenseMeta.getDatasetLicenseMeta(id);
      assert.equal(meta.commercialSafe, true);
      assert.deepEqual(licenseMeta.validateDatasetLicenseMeta(meta), []);
      for (const sp of meta.subpaths) {
        assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath(sp)?.datasetId, id);
      }
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js'].reduce(
      (s, f) => s + statSync(path.join(DIST_DIR, f)).size,
      0,
    );
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    const forbiddenG25 = new Set([
      'dist/citations.js',
      'dist/datasets.js',
      'dist/extendedCorpus.js',
      'dist/corpusShards.js',
      'dist/parser.js',
      'dist/solver.js',
      'dist/pca.js',
      'dist/kriging.js',
      'dist/territories.js',
      'dist/vectorCodec.js',
      'dist/genome.js',
      'dist/mtdna.js',
    ]);
    const firewalled24 = [
      'rsidExplorerNonClinical.js',
      'multiComponentAffinity.js',
      'openBasisPane.js',
      'argTreeExplorer.js',
      'archaicDeserts.js',
      'selectionSvLab.js',
      'languageAtlas.js',
      'phylotreeAuditor.js',
      'ohgeV2.js',
      'ohgeDecode.js',
      'm64Loader.js',
      'm73Loader.js',
      'm89Loader.js',
      'hervKPhylogeny.js',
      'imputationBiasLab.js',
      'multiAncestryFinemap.js',
      'radiocarbonReservoirBayes.js',
      'trackBProcrustes.js',
      'centromereHorDynamics.js',
      'xparDosageEvolution.js',
      'mitonuclearDisequilibrium.js',
      'rohEndogamyLab.js',
      'pcaMissingnessLab.js',
      'qpadmFdrSslAuditor.js',
    ];
    assert.equal(firewalled24.length, 24);
    for (const entry of firewalled24) {
      const closure = traceTransitiveDistClosure(entry);
      for (const rel of closure) {
        assert.equal(
          forbiddenG25.has(rel) || rel.startsWith('dist/shard'),
          false,
          `Firewalled subpath ${entry} transitively imported G25 module ${rel}`,
        );
      }
    }

    const citMaps = [
      hor.CENTROMERE_HOR_CITATIONS,
      xpar.XPAR_DOSAGE_CITATIONS,
      mito.MITONUCLEAR_DISEQUILIBRIUM_CITATIONS,
      roh.ROH_ENDOGAMY_CITATIONS,
      pcaMiss.PCA_MISSINGNESS_CITATIONS,
      qpadm.QPADM_FDR_SSL_CITATIONS,
    ];
    for (const cmap of citMaps) {
      assert.equal(Object.getPrototypeOf(cmap), null);
      assertDeepFrozenFiniteNoNegZero(cmap, 'citations');
      for (const c of Object.values(cmap)) {
        assert.equal(PREPRINT_DOI_RE.test(c.doi), false, `Preprint DOI: ${c.doi}`);
        assert.equal(ohge.EMBARGOED_DOI_SET.has(c.doi.toLowerCase()), false, `Embargoed DOI: ${c.doi}`);
      }
    }
  });
});

describe('Module 1 (./centromere-hor-dynamics, N22-GEN-02): Centromeric HOR Array & Yq12 Mutability', () => {
  it('verifies 37-fold chr10 HOR constant, compartment enrichments, exact non-negative Garwood Poisson CI, parental split, and reflected diffusion', () => {
    assert.equal(hor.CENTROMERE_HOR_CONSTANTS.logsdon2025MaxHorFoldRangeChr10, 37);
    assert.equal(hor.CENTROMERE_HOR_CONSTANTS.alphaSatelliteMonomerBp, 171);
    assert.equal(hor.CENTROMERE_HOR_GUARD.nonClinicalEvolutionaryGenomicsOnly, true);

    // Garwood exact Poisson CI never explodes negative at small lambda (0, 0.05, 0.5)
    for (const lam of [0, 0.05, 0.1, 0.5, 4.4, 25]) {
      const ci = hor.exactPoissonCi95(lam);
      assert.ok(ci.lower >= 0, `lambda=${lam}: lower=${ci.lower} < 0`);
      assert.ok(ci.upper > ci.lower && ci.upper >= lam);
      assert.equal(ci.method, lam < 10 ? 'garwood' : 'byar');
      assertDeepFrozenFiniteNoNegZero(ci, `ci(${lam})`);
    }
    assertClose(hor.exactPoissonCi95(0).upper, 3.688879454, 1e-6, 'Garwood k=0 upper');

    // Compartment mutability golden ratios vs euchromatin 1.20e-8
    const mut = hor.evaluateCompartmentMutability();
    const byId = new Map(mut.compartments.map(c => [c.id, c]));
    assertClose(byId.get('segmental_duplications').foldEnrichment, 2.2e-8 / 1.2e-8, 1e-6, 'SD fold');
    assertClose(byId.get('centromeric_alpha_satellite').foldEnrichment, 4.94e-8 / 1.2e-8, 1e-6, 'Centromere fold');
    assertClose(byId.get('yq12_heterochromatin').foldEnrichment, 3.86e-7 / 1.2e-8, 1e-6, 'Yq12 fold');
    assertDeepFrozenFiniteNoNegZero(mut, 'mut');

    // Explicit beta0Paternal / beta0Maternal split
    const split = hor.evaluateParentalAgeDnmSplit({
      paternalAge: 35,
      maternalAge: 30,
      beta0Paternal: 56,
      beta0Maternal: 18,
      betaPaternal: 1.5,
      betaMaternal: 0.4,
    });
    assertClose(split.expectedPaternal, 63.5, 1e-9, 'E_p');
    assertClose(split.expectedMaternal, 19.2, 1e-9, 'E_m');
    assertClose(split.paternalShare, 63.5 / 82.7, 1e-9, 'phi_p');
    assertDeepFrozenFiniteNoNegZero(split, 'split');

    // HOR reflected diffusion golden vector (r_uxo=0.02, delta_k=12, t=5000 -> unbounded SD = 120 monomers = 20.52 kb)
    const farBarrier = hor.evaluateHorArrayDiffusion({
      initialMonomers: 2000,
      minBarrierMonomers: 200,
      uxoRatePerGen: 0.02,
      stepMonomers: 12,
      generations: 5000,
    });
    assertClose(farBarrier.unboundedSdMonomers, 120, 1e-9, 'unbounded SD monomers');
    assertClose(farBarrier.unboundedSdKb, 20.52, 1e-9, 'unbounded SD kb');
    assert.equal(farBarrier.barrierEngaged, false);
    assertClose(farBarrier.reflectedMeanMonomers, 2000, 1e-6, 'far barrier mean');

    const nearBarrier = hor.evaluateHorArrayDiffusion({
      initialMonomers: 260,
      minBarrierMonomers: 200,
      uxoRatePerGen: 0.02,
      stepMonomers: 12,
      generations: 5000,
    });
    assert.equal(nearBarrier.barrierEngaged, true);
    assert.ok(nearBarrier.reflectedMeanMonomers > 260, 'reflected barrier pushes mean upward');
    assert.ok(nearBarrier.reflectedSdMonomers < nearBarrier.unboundedSdMonomers, 'reflected barrier compresses SD');
    assertDeepFrozenFiniteNoNegZero(nearBarrier, 'nearBarrier');

    // Bounds & NaN guards
    assert.throws(() => hor.exactPoissonCi95(-0.1), RangeError);
    assert.throws(() => hor.exactPoissonCi95(Number.NaN), RangeError);
    assert.throws(() => hor.evaluateParentalAgeDnmSplit({ paternalAge: 10, maternalAge: 30 }), RangeError);
    assert.throws(() => hor.evaluateHorArrayDiffusion({ initialMonomers: 100, minBarrierMonomers: 200, uxoRatePerGen: 0.02, stepMonomers: 12, generations: 100 }), RangeError);
  });
});

describe('Module 2 (./xpar-dosage-evolution, N22-GEN-03): Extended PAR1/ePAR & XCI Dosage Variance', () => {
  it('computes exact R_XA, unified XI_combined(e), Ohno u_hat, and 115 kb ePAR crossover shift across >= 18 origins / 9 Y-haplogroups', () => {
    assert.equal(xpar.XPAR_DOSAGE_CONSTANTS.minIndependentOrigins, 18);
    assert.equal(xpar.XPAR_DOSAGE_CONSTANTS.distinctYHaplogroups, 9);
    assert.equal(xpar.XPAR_DOSAGE_GUARD.individualXciSkewingOrFertilityCounselingPermitted, false);

    assertClose(xpar.computeSexRatioNeXToNeA({ femaleNe: 1000, maleNe: 1000 }).ratioNeXToNeA, 0.75, 1e-12, '1:1 R_XA');
    assertClose(xpar.computeSexRatioNeXToNeA({ femaleNe: 4000, maleNe: 1000 }).ratioNeXToNeA, 0.9375, 1e-12, '4:1 R_XA');
    assertClose(xpar.computeSexRatioNeXToNeA({ femaleNe: 250, maleNe: 1000 }).ratioNeXToNeA, 0.625, 1e-12, '1:4 R_XA');

    // Unified XI_combined(e) and Fu et al. 2025 u_hat = sqrt(0.034 / 0.013) = 1.617215
    const phiFu = (0.013 * 8) / 3;
    const fullXci = xpar.evaluateXciDosageVariance({
      escapeFraction: 0,
      ohnoUpregulation: 1,
      chrXVariantFraction: phiFu,
      observedXi: 0.034,
    });
    assertClose(fullXci.maleToFemalePerSnpVarianceRatio, 2.0, 1e-12, 'complete XCI M/F ratio');
    assertClose(fullXci.xiCombined, 0.013, 1e-12, 'complete XCI XI_combined');
    assertClose(fullXci.estimatedOhnoUpregulation, Math.sqrt(0.034 / 0.013), 1e-9, 'Fu 2025 u_hat');

    const fullEscape = xpar.evaluateXciDosageVariance({
      escapeFraction: 1,
      ohnoUpregulation: 1,
      chrXVariantFraction: phiFu,
    });
    assertClose(fullEscape.maleToFemalePerSnpVarianceRatio, 0.5, 1e-12, 'full escape M/F ratio');
    assertClose(fullEscape.xiCombined, 0.026, 1e-12, 'full escape XI_combined = 3*phi/4');
    assertDeepFrozenFiniteNoNegZero(fullEscape, 'fullEscape');

    // 115 kb ePAR crossover shift
    const shift = xpar.evaluateEparCrossoverShift({ canonicalPar1Mb: 2.7, extensionKb: 115, yHaplogroup: 'I2a' });
    assertClose(shift.canonicalDensityCmPerMb, 50 / 2.7, 1e-9, 'PAR1 density');
    assertClose(shift.extendedDensityCmPerMb, 50 / 2.815, 1e-9, 'ePAR density');
    assertClose(shift.fractionalDensityDilution, -0.115 / 2.815, 1e-9, 'dilution');
    assertClose(shift.extensionExpectedCm, (50 * 0.115) / 2.815, 1e-9, 'ePAR cM');
    assert.equal(shift.uniformCrossoverNullBaseline, true);
    assertDeepFrozenFiniteNoNegZero(shift, 'shift');

    assert.throws(() => xpar.computeSexRatioNeXToNeA({ femaleNe: 0, maleNe: 100 }), RangeError);
    assert.throws(() => xpar.evaluateXciDosageVariance({ escapeFraction: 1.2 }), RangeError);
    assert.throws(() => xpar.evaluateEparCrossoverShift({ canonicalPar1Mb: -1 }), RangeError);
  });
});

describe('Module 3 (./mitonuclear-disequilibrium, N22-GEN-07): Goodman-Kruskal tau & Admixed Discordance (Oocyte Bottleneck Severed)', () => {
  it('reproduces exact Goodman-Kruskal tau golden vector, runs seeded stratified permutations, flags unbalanced MAF, and severs oocyte bottleneck', () => {
    assert.equal(mito.MITONUCLEAR_DISEQUILIBRIUM_GUARD.oocyteBottleneckSevered, true);
    const srcText = readFileSync(path.join(SRC_DIR, 'mitonuclearDisequilibrium.ts'), 'utf8');
    assert.equal(/10\.1038\/s41588-024-01838-z/.test(srcText), false, 'Somatic bottleneck DOI must be severed');

    const res = mito.evaluateMitonuclearTau({
      table: [
        [70, 20, 10],
        [25, 60, 25],
        [5, 20, 65],
      ],
      permutations: 500,
      seed: 20261222,
    });
    assertClose(res.unconditionalGiniE1, 0.6644444444, 1e-7, 'E1');
    assertClose(res.conditionalGiniE2, 0.5033333333, 1e-7, 'E2');
    assertClose(res.tauNuclearGivenMt, 0.2424749164, 1e-7, 'tau');
    assertClose(res.lightMargolinCTau, 145.0, 1e-6, 'C_tau');
    assert.equal(res.degreesOfFreedom, 4);
    assert.equal(res.pValueSource, 'seeded_stratified_permutation');
    assert.ok(res.permutationPValue <= 0.01);
    assertDeepFrozenFiniteNoNegZero(res, 'mitoTau');

    // Deterministic reproducibility for same seed
    const res2 = mito.evaluateMitonuclearTau({
      table: [[70, 20, 10], [25, 60, 25], [5, 20, 65]],
      permutations: 500,
      seed: 20261222,
    });
    assert.equal(res.permutationPValue, res2.permutationPValue);

    // Unbalanced low-MAF table triggers warning; monomorphic nuclear locus returns tau=0, p=1
    const lowMaf = mito.evaluateMitonuclearTau({
      table: [[90, 91, 90], [9, 9, 10], [1, 0, 0]],
      permutations: 200,
      seed: 42,
    });
    assert.equal(lowMaf.unbalancedRowMarginalsWarning, true);
    const mono = mito.evaluateMitonuclearTau({ table: [[50, 50], [0, 0], [0, 0]], permutations: 100 });
    assert.equal(mono.tauNuclearGivenMt, 0);
    assert.equal(mono.permutationPValue, 1);

    // Stratified superpopulation test eliminates Simpson confounding
    const strat = mito.evaluateMitonuclearTau({
      strata: [
        [[40, 10], [10, 40]],
        [[10, 40], [40, 10]],
      ],
      permutations: 200,
      seed: 7,
    });
    assert.equal(strat.strataCount, 2);
    assertDeepFrozenFiniteNoNegZero(strat, 'strat');

    // Admixed sex-biased mitonuclear discordance
    const disc = mito.evaluateAdmixedSexBiasedDiscordance({
      femaleAdmixtureFraction: 0.8,
      maleAdmixtureFraction: 0.2,
      sourceAMtFreq: 0.9,
      sourceBMtFreq: 0.1,
      sourceANuclearFreq: 0.7,
      sourceBNuclearFreq: 0.2,
      generationsSinceAdmixture: 1,
    });
    assertClose(disc.autosomalSourceAShare, 0.5, 1e-12, 'q_auto');
    assertClose(disc.maternalMtSourceAShare, 0.8, 1e-12, 'q_mt');
    assertClose(disc.discordanceMtMinusAuto, 0.3, 1e-12, 'delta');
    assertClose(disc.gameticDisequilibriumD, 0.5 * 0.8 * 0.2 * 0.8 * 0.5, 1e-12, 'D_mtNuc F1');
    assertDeepFrozenFiniteNoNegZero(disc, 'disc');

    // Exact F1 cytonuclear LD counterexample (V320-CODE-03): fA=0.5, mA=0, pMtA=1, pMtB=0, pNucA=1, pNucB=0 -> D=0.125, r=1/sqrt(3)
    const f1Exact = mito.evaluateAdmixedSexBiasedDiscordance({
      femaleAdmixtureFraction: 0.5,
      maleAdmixtureFraction: 0,
      sourceAMtFreq: 1,
      sourceBMtFreq: 0,
      sourceANuclearFreq: 1,
      sourceBNuclearFreq: 0,
      generationsSinceAdmixture: 1,
    });
    assertClose(f1Exact.gameticDisequilibriumD, 0.125, 1e-12, 'F1 exact D=0.125');
    assertClose(f1Exact.normalizedCorrelationR, 1 / Math.sqrt(3), 1e-12, 'F1 exact r=1/sqrt(3)');

    assert.throws(() => mito.evaluateMitonuclearTau({ table: [[-1, 5], [5, 5]] }), RangeError);
    assert.throws(() => mito.evaluateMitonuclearTau({ table: [[1.5, 5], [5, 5]] }), RangeError);
  });
});

describe('Module 4 (./roh-endogamy-lab, N22-GEN-01): ROH Deconvolution, Probability Conservation, Bioethics Lock, & 22-Autosome Ideogram', () => {
  it('enforces exact (1-F)*lambda_bg + lambda_rec conservation, golden bin expectations, personal-upload m<=5 lock, and 5-class ideogram', () => {
    assert.equal(roh.ROH_ENDOGAMY_GUARD.personalUploadCloseKinshipHardLock, true);

    // Exact single-chromosome background integral golden check: N_e=500, g=1.60 M, [0.04, 0.08] M -> 0.36439234
    const bg1 = roh.computeBackgroundRohBinExpectation(500, 0.04, 0.08, [1.6]);
    assertClose(bg1, 0.36439234, 1e-6, 'single-chr rho_bg');

    // First-cousin loop (m=6, n_anc=2, F=0.0625) across 22 deCODE autosomes (G=35.37 M)
    const cousin = roh.computeExpectedRohSpectrum({ effectiveSizeNe: 5000, loopMeiosesM: 6, sharedAncestors: 2 });
    assertClose(cousin.wrightInbreedingF, 0.0625, 1e-12, 'cousin F');
    assertClose(cousin.recentBinExpectations[0], 2.6058, 1e-3, 'cousin 4-8 cM');
    assertClose(cousin.recentBinExpectations[3], 3.9121, 1e-3, 'cousin >=20 cM');
    // Conservation check: joint = (1 - F)*bg + rec
    for (let i = 0; i < 4; i++) {
      assertClose(
        cousin.jointBinExpectations[i],
        (1 - 0.0625) * cousin.backgroundBinExpectations[i] + cousin.recentBinExpectations[i],
        1e-12,
        `conservation bin ${i}`,
      );
    }
    assertDeepFrozenFiniteNoNegZero(cousin, 'cousin');

    // Small bottleneck N_e = 250 golden vector [15.6598, 2.9770, 1.5413, 0.8760]
    const bneck = roh.computeExpectedRohSpectrum({ effectiveSizeNe: 250 });
    assertClose(bneck.backgroundBinExpectations[0], 15.6598, 1e-3, 'Ne=250 4-8 cM');
    assertClose(bneck.backgroundBinExpectations[3], 0.8760, 1e-3, 'Ne=250 >=20 cM');

    // Deconvolution distinguishes recent cousin loop vs bottleneck, and hard-locks m<=5 on personal_upload
    const ancientFit = roh.deconvolveRohSpectrum({
      binCounts: [3, 2, 3, 4],
      context: 'ancient_benchmark',
    });
    assert.ok(ancientFit.loopModel !== null && ancientFit.loopModel.bestLoopMeiosesM >= 4);
    assert.ok(ancientFit.deltaG2 > 0);
    assertDeepFrozenFiniteNoNegZero(ancientFit, 'ancientFit');

    const personalFit = roh.deconvolveRohSpectrum({
      binCounts: [3, 2, 3, 4],
      context: 'personal_upload',
    });
    assert.equal(personalFit.personalUploadLockApplied, true);
    assert.equal(personalFit.loopModel, null);
    assertDeepFrozenFiniteNoNegZero(personalFit, 'personalFit');

    // 5-class + 22-autosome ideogram summary
    const ideo = roh.summarizeRohIdeogram({
      autosomalSnpsEvaluated: 120_000,
      segments: [
        { chr: 1, startCm: 10, endCm: 11.5 }, // 1-2 cM
        { chr: 1, startCm: 11.2, endCm: 13.5 }, // overlaps -> merged 10..13.5 = 3.5 cM (2-4)
        { chr: 2, startCm: 20, endCm: 26 }, // 6 cM (4-8)
        { chr: 6, startCm: 40, endCm: 51 }, // 11 cM (8-16)
        { chr: 15, startCm: 5, endCm: 25 }, // 20 cM (>16)
      ],
    });
    assert.equal(ideo.chromosomes.length, 22);
    assert.equal(ideo.underpoweredMarkerWarning, true);
    assert.equal(ideo.lengthClasses['2-4'].count, 1);
    assert.equal(ideo.lengthClasses['4-8'].count, 1);
    assert.equal(ideo.lengthClasses['8-16'].count, 1);
    assert.equal(ideo.lengthClasses['>16'].count, 1);
    assertClose(ideo.totalRohCm, 40.5, 1e-9, 'merged totalRohCm');
    assertClose(ideo.fRoh, 40.5 / 3537, 1e-9, 'fRoh');
    assertDeepFrozenFiniteNoNegZero(ideo, 'ideo');

    assert.throws(() => roh.computeExpectedRohSpectrum({ effectiveSizeNe: 500, loopMeiosesM: 2, sharedAncestors: 1 }), RangeError);
    assert.throws(() => roh.computeExpectedRohSpectrum({ effectiveSizeNe: 0 }), RangeError);
    // V320-CODE-01: O(1) logFactorial + bounded binCounts reject huge DoS payloads fail-closed
    assert.throws(() => roh.deconvolveRohSpectrum({ binCounts: [9007199254740991, 0, 0, 0], context: 'ancient_benchmark' }), RangeError);
  });
});

describe('Module 5 (./pca-missingness-lab, N23-GEN-01): Zabel Eq. 15/24 SmartPCA Missing-Data Covariance', () => {
  it('computes exact Eq. 15/24 Sigma_P, analytical D_eff without Wishart overshoot, 1.86x area scaling, 8 AADR benchmarks, and bounds guards', () => {
    assert.equal(pcaMiss.AADR_TABLE1_PCA_BENCHMARKS.length, 8);
    assertClose(pcaMiss.PCA_MISSINGNESS_CONSTANTS.defaultAncientPseudohaploidFOut, 1.86, 1e-12, 'f_out');

    // Analytical golden vectors: D_eff=60, P=2, Q=8, lambda_q=10/(q+1), f_out=1.86 (Wishart factor omitted!)
    const lambdas = Array.from({ length: 8 }, (_, q) => 10 / (q + 1));
    const r0 = pcaMiss.computeExpectedPcaMissingness({ effectiveIndependentLoci: 60, missingRate: 0, lambdaQ: lambdas, fOut: 1.86 });
    assert.equal(r0.expectedDiagVariance, 0);
    assert.equal(r0.isotropicHaarApproximation, true);
    assert.equal(r0.wishartOvershootOmitted, true);

    const r25 = pcaMiss.computeExpectedPcaMissingness({ effectiveIndependentLoci: 60, missingRate: 0.25, lambdaQ: lambdas, fOut: 1.86 });
    const r50 = pcaMiss.computeExpectedPcaMissingness({ effectiveIndependentLoci: 60, missingRate: 0.5, lambdaQ: lambdas, fOut: 1.86 });
    const r75 = pcaMiss.computeExpectedPcaMissingness({ effectiveIndependentLoci: 60, missingRate: 0.75, lambdaQ: lambdas, fOut: 1.86 });
    assertClose(r25.expectedDiagVariance, 0.28560533, 1e-5, 'r=0.25');
    assertClose(r50.expectedDiagVariance, 0.85681598, 1e-5, 'r=0.50');
    assertClose(r75.expectedDiagVariance, 2.57044756, 1e-5, 'r=0.75');

    // Area scales by exact 1.86x vs diploid f_out = 1.0
    const r50Dip = pcaMiss.computeExpectedPcaMissingness({ effectiveIndependentLoci: 60, missingRate: 0.5, lambdaQ: lambdas, fOut: 1.0 });
    assertClose(r50.ellipses.p95.area / r50Dip.ellipses.p95.area, 1.86, 1e-9, 'area 1.86x');
    assertClose(r50.ellipses.p95.semiMajor / r50Dip.ellipses.p95.semiMajor, Math.sqrt(1.86), 1e-9, 'axis sqrt(1.86)x');

    // Exact locus-loading Eq. 15/24 mode on orthonormal 20x4 DFT/Hadamard-like basis
    const D = 20;
    const basis = Array.from({ length: D }, (_, i) => {
      const a = Math.sqrt(2 / D);
      return [
        a * Math.cos((Math.PI * (i + 0.5) * 1) / D),
        a * Math.cos((Math.PI * (i + 0.5) * 2) / D),
        a * Math.cos((Math.PI * (i + 0.5) * 3) / D),
        a * Math.cos((Math.PI * (i + 0.5) * 4) / D),
      ];
    });
    // Zero missingness -> exact zero Sigma_P (<= 1e-28)
    const exactFull = pcaMiss.computeExactPcaMissingness({
      vP: basis.map(r => [r[0], r[1]]),
      vQ: basis.map(r => [r[2], r[3]]),
      lambdaQ: [8, 4],
      fOut: 1.86,
    });
    assert.ok(Math.abs(exactFull.sigmaP[0][0]) <= 1e-25 && Math.abs(exactFull.sigmaP[1][1]) <= 1e-25);
    assertDeepFrozenFiniteNoNegZero(exactFull, 'exactFull');

    // Missing 8 of 20 loci -> strictly positive PSD Sigma_P
    const sub = basis.slice(0, 12);
    const exactSub = pcaMiss.computeExactPcaMissingness({
      vP: sub.map(r => [r[0], r[1]]),
      vQ: sub.map(r => [r[2], r[3]]),
      lambdaQ: [8, 4],
      fOut: 1.86,
      mahalanobisDistance: 4.5,
    });
    assert.ok(exactSub.sigmaP[0][0] > 0 && exactSub.sigmaP[1][1] > 0);
    assert.equal(exactSub.oodWarning, true);
    assertDeepFrozenFiniteNoNegZero(exactSub, 'exactSub');

    // UNDERDETERMINED_PROJECTION when M < P + 3
    assert.throws(
      () => pcaMiss.computeExactPcaMissingness({ vP: sub.slice(0, 4).map(r => [r[0], r[1]]), vQ: sub.slice(0, 4).map(r => [r[2]]), lambdaQ: [5] }),
      /UNDERDETERMINED_PROJECTION/,
    );
    // Ill-conditioned / rank-deficient V_P*
    const collin = Array.from({ length: 10 }, () => [1, 1]);
    assert.throws(
      () => pcaMiss.computeExactPcaMissingness({ vP: collin, vQ: Array.from({ length: 10 }, (_, i) => [i + 1]), lambdaQ: [5] }),
      /ILL_CONDITIONED_PROJECTION/,
    );
  });
});

describe('Module 6 (./qpadm-fdr-ssl-auditor, N23-GEN-02): Flegontova Eq. 1 FDR, Box 2 Geometry, Full Sigma_block, & 2D Hex SSL', () => {
  it('reproduces exact Eq. 1 FDR, Box 2 max ST / min STS, full (1,-w)^T Sigma_block (1,-w), and Skeptic-corrected SSL coancestry', () => {
    // Eq. 1 golden vectors at R_odds = 0.215
    assertClose(qpadm.evaluateQpAdmRotatingFdr({ preStudyOdds: 0.215, fpr: 0.026, power: 0.12 }).fdr, 0.5019305, 1e-5, 'FDR 50.19%');
    assertClose(qpadm.evaluateQpAdmRotatingFdr({ preStudyOdds: 0.215, fpr: 0.026, power: 0.05 }).fdr, 0.7074830, 1e-5, 'FDR 70.75%');
    assertClose(qpadm.evaluateQpAdmRotatingFdr({ preStudyOdds: 0.215, fpr: 0.01, power: 0.05 }).fdr, 0.4819277, 1e-5, 'FDR 48.19%');

    const combFdr = qpadm.evaluateQpAdmRotatingFdr({ candidateProxiesM: 10, sourceCountK: 2, trueModelCount: 2, fpr: 0.02, fnr: 0.2 });
    assertClose(combFdr.preStudyOdds, 2 / 43, 1e-9, 'C(10,2)=45 odds');
    assertDeepFrozenFiniteNoNegZero(combFdr, 'combFdr');

    // Box 2 geometry
    const box2 = qpadm.evaluateBox2SpatialOptimality({
      target: [0, 0],
      sources: [[1, 0], [-1, 0], [0, 1]],
    });
    assertClose(box2.maxStDistance, 1.0, 1e-9, 'max ST');
    assertClose(box2.minStsAngleDeg, 90.0, 1e-9, 'min STS');
    assertDeepFrozenFiniteNoNegZero(box2, 'box2');

    // Full (1, -w)^T Sigma_block (1, -w) propagation (2-way model, R=4 -> m=3 equations, K=2 -> 1 free weight w1=0.4)
    const sigmaBlock = Array.from({ length: 6 }, (_, i) =>
      Array.from({ length: 6 }, (_, j) => (i === j ? 1e-4 : Math.abs(i - j) === 3 ? 2e-5 : 0)),
    );
    const prop = qpadm.propagateQpAdmResidualCovariance({
      weights: [0.4, 0.6],
      residualVector: [0.001, -0.002, 0.0015],
      sigmaBlock,
      designMatrixX: [[0.012], [-0.008], [0.019]],
    });
    // Exact diagonal: 1^2 * 1e-4 + (-0.4)^2 * 1e-4 + 2*1*(-0.4)*2e-5 = 1.0e-4 + 0.16e-4 - 0.16e-4 = 1.0e-4
    assertClose(prop.omega[0][0], 1e-4, 1e-12, 'exact (1,-w)^T Sigma_block (1,-w)');
    assert.equal(prop.knownDesignApproximation, false);
    assert.equal(prop.degreesOfFreedom, 2);
    assert.ok(prop.pValue > 0 && prop.pValue <= 1);
    assertDeepFrozenFiniteNoNegZero(prop, 'prop');

    // Rank deficiency guard when df < 1
    assert.throws(
      () => qpadm.propagateQpAdmResidualCovariance({ weights: [0.5, 0.5], residualVector: [0.01], diagonalOmega: [1e-4] }),
      /RANK_DEFICIENT_QPADM/,
    );

    // Skeptic-corrected 1-step SSL golden vector: F_1[0,0] = 0.645651
    const ssl1 = qpadm.simulateHexagonalSslCoancestry({
      transitionMatrixP: [[0.8, 0.2], [0.2, 0.8]],
      initialCoancestry: [[0.9, 0.1], [0.1, 0.9]],
      effectiveSizeNe: 100,
      mutationRateU: 1e-4,
      generations: 1,
      ancestralAlleleFreqP0: 0.5,
    });
    assertClose(ssl1.coancestryF[0][0], 0.645651, 1e-5, '1-step corrected SSL F_1[0,0]');
    assert.ok(ssl1.minEigenvalueC >= -1e-12);
    assertDeepFrozenFiniteNoNegZero(ssl1, 'ssl1');

    // 2D hexagonal lattice V=7 and V=19 with exact f4 extraction
    const hex7 = qpadm.simulateHexagonalSslCoancestry({
      rings: 1,
      migrationRate: 0.1,
      effectiveSizeNe: 200,
      mutationRateU: 1e-4,
      generations: 50,
    });
    assert.equal(hex7.demeCount, 7);
    assert.ok(hex7.minEigenvalueC >= -1e-12);
    const f4Val = qpadm.computeSslF4(hex7.covarianceC, 0, 1, 2, 3);
    assert.ok(Number.isFinite(f4Val));

    // V320-CODE-02: nChooseK bounds & safe-integer overflow guards prevent CPU DoS / Infinity leak
    assert.throws(() => qpadm.evaluateQpAdmRotatingFdr({ candidateProxiesM: 9007199254740991, sourceCountK: 4503599627370495, trueModelCount: 1, fpr: 0.02, power: 0.5 }), RangeError);
    assert.throws(() => qpadm.evaluateQpAdmRotatingFdr({ candidateProxiesM: 100, sourceCountK: 50, trueModelCount: 1, fpr: 0.02, power: 0.5 }), RangeError);
    // V320-CODE-04: initialCoancestry enforces [0, 1] bounds and symmetry
    assert.throws(() => qpadm.simulateHexagonalSslCoancestry({ transitionMatrixP: [[0.8, 0.2], [0.2, 0.8]], initialCoancestry: [[2, 0], [0, 2]], effectiveSizeNe: 100, generations: 1 }), RangeError);
    assert.throws(() => qpadm.simulateHexagonalSslCoancestry({ transitionMatrixP: [[0.8, 0.2], [0.2, 0.8]], initialCoancestry: [[0.5, 0.1], [0.4, 0.5]], effectiveSizeNe: 100, generations: 0 }), RangeError);
  });
});

describe('v3.2.0 CLI (56 commands) & MCP (50 tools) Dispatch + Fail-Closed Guards', () => {
  it('executes all 6 v3.2.0 CLI commands and MCP tools (including g25_* aliases) and rejects null/invalid modes', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);

    const cliChecks = [
      ['centromere-hor-dynamics', '--mode', 'mutability', '--json'],
      ['xpar-dosage-evolution', '--mode', 'epar', '--json'],
      ['mitonuclear-disequilibrium', '--mode', 'discordance', '--female-a', '0.8', '--male-a', '0.2', '--json'],
      ['roh-endogamy-lab', '--mode', 'spectrum', '--ne', '250', '--json'],
      ['pca-missingness-lab', '--mode', 'benchmarks', '--json'],
      ['qpadm-fdr-ssl-auditor', '--mode', 'fdr', '--odds', '0.215', '--fpr', '0.026', '--power', '0.12', '--json'],
    ];
    for (const argv of cliChecks) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI ${argv[0]} failed: ${res.stderr}`);
      const parsed = JSON.parse(res.stdout);
      assert.equal(typeof parsed, 'object');
      assert.notEqual(parsed, null);
    }

    // Exercise additional CLI modes + fail-closed invalid mode
    assert.equal((await runCli(['centromere-hor-dynamics', '--mode', 'parental', '--paternal-age', '35', '--maternal-age', '30', '--json'])).exitCode, 0);
    assert.equal((await runCli(['centromere-hor-dynamics', '--mode', 'diffusion', '--json'])).exitCode, 0);
    assert.equal((await runCli(['centromere-hor-dynamics', '--mode', 'ci', '--lambda', '0.5', '--json'])).exitCode, 0);
    assert.equal((await runCli(['xpar-dosage-evolution', '--mode', 'sex-ratio', '--female-ne', '4000', '--male-ne', '1000', '--json'])).exitCode, 0);
    assert.equal((await runCli(['xpar-dosage-evolution', '--mode', 'xci', '--escape', '0.2', '--observed-xi', '0.034', '--json'])).exitCode, 0);
    assert.equal((await runCli(['xpar-dosage-evolution', '--mode', 'presets', '--json'])).exitCode, 0);
    assert.equal((await runCli(['mitonuclear-disequilibrium', '--mode', 'tau', '--table-json', '[[70,20,10],[25,60,25],[5,20,65]]', '--permutations', '100', '--json'])).exitCode, 0);
    const rohCli1 = await runCli(['roh-endogamy-lab', '--mode', 'deconvolve', '--counts-json', '[3,2,3,4]', '--context', 'ancient_benchmark', '--shared-ancestors', '1', '--json']);
    assert.equal(rohCli1.exitCode, 0);
    assert.equal(JSON.parse(rohCli1.stdout).loopModel.sharedAncestors, 1);
    assert.equal((await runCli(['roh-endogamy-lab', '--mode', 'ideogram', '--segments-json', '[{"chr":1,"startMb":10,"endMb":25}]', '--snps', '600000', '--json'])).exitCode, 0);
    assert.equal((await runCli(['pca-missingness-lab', '--mode', 'expected', '--d-eff', '60', '--missing-rate', '0.5', '--json'])).exitCode, 0);
    assert.equal((await runCli(['qpadm-fdr-ssl-auditor', '--mode', 'ssl', '--rings', '2', '--generations', '10', '--json'])).exitCode, 0);
    assert.notEqual((await runCli(['pca-missingness-lab', '--mode', 'invalid-mode', '--json'])).exitCode, 0);

    // Extra module edge-case coverage: hor fold range, pca fIn Eq.23, qpadm diagonal approx & collinear warning & 19-deme hex
    assertClose(hor.computeHorFoldRange(10, 370), 37, 1e-12, 'chr10 37-fold');
    const exactFin = pcaMiss.computeExactPcaMissingness({
      vP: Array.from({ length: 12 }, (_, i) => [Math.cos((i + 1) * 0.4), Math.sin((i + 1) * 0.4)]),
      vQ: Array.from({ length: 12 }, (_, i) => [Math.cos((i + 1) * 0.9), Math.sin((i + 1) * 0.9)]),
      lambdaQ: [6, 3],
      fIn: Array.from({ length: 12 }, () => 1.86),
    });
    assertClose(exactFin.maxFOut, 1.86, 1e-6, 'fIn -> fOut Eq.23');
    const diagProp = qpadm.propagateQpAdmResidualCovariance({
      weights: [0.5, 0.5],
      residualVector: [0.001, -0.001, 0.002],
      diagonalOmega: [1e-4, 1e-4, 1e-4],
    });
    assert.equal(diagProp.knownDesignApproximation, true);
    const hex19 = qpadm.simulateHexagonalSslCoancestry({ rings: 2, migrationRate: 0.15, effectiveSizeNe: 150, generations: 10 });
    assert.equal(hex19.demeCount, 19);
    assert.ok(hex19.minEigenvalueC >= -1e-12);

    const mcpChecks = [
      ['ohge_centromere_hor_dynamics', { mode: 'mutability' }],
      ['g25_centromere_hor_dynamics', { mode: 'diffusion', initialMonomers: 2000, minBarrierMonomers: 200, uxoRatePerGen: 0.02, stepMonomers: 12, generations: 5000 }],
      ['ohge_xpar_dosage_evolution', { mode: 'sex_ratio', femaleNe: 4000, maleNe: 1000 }],
      ['ohge_mitonuclear_disequilibrium', { mode: 'tau', table: [[70, 20, 10], [25, 60, 25], [5, 20, 65]], permutations: 100, seed: 7 }],
      ['ohge_roh_endogamy_lab', { mode: 'deconvolve', binCounts: [3, 2, 3, 4], context: 'personal_upload' }],
      ['ohge_pca_missingness_lab', { mode: 'expected', effectiveIndependentLoci: 60, missingRate: 0.5, lambdaQ: [10, 5], fOut: 1.86 }],
      ['g25_qpadm_fdr_ssl_auditor', { mode: 'fdr', preStudyOdds: 0.215, fpr: 0.026, power: 0.12 }],
    ];
    for (const [tool, args] of mcpChecks) {
      const resp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: tool, arguments: args },
      });
      assert.equal(resp.error, undefined, `MCP ${tool} errored: ${JSON.stringify(resp.error)}`);
      assert.equal(resp.result.isError, false, `MCP ${tool} returned isError`);
    }

    // Fail-closed null & unknown-argument rejection
    const badNull = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'ohge_pca_missingness_lab', arguments: { mode: 'expected', missingRate: null } },
    });
    assert.equal(badNull.result.isError, true);
  });
});
