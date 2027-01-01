/**
 * Release v3.3.0 test suite:
 *   1. All 8 Cycle #20 Probe Beta regression fixes (H20-B-V32-01..08)
 *   2. Studio #23 Module 1 (./structured-coalescent-iicr, m93-s23-gen-cobraa-iicr)
 *   3. Studio #23 Module 2 (./adna-capture-bias, m93-s23-gen-capture-skew-lab)
 *   4. Architecture, 26/26 G25-free transitive firewall, 0 B eager root FLJS,
 *      50 licenseMeta entries, LOC caps, CLI (58 cmds) & MCP (52 tools) guards.
 */

import assert from 'node:assert/strict';
import { EXPECTED_CLI_COMMAND_COUNT, EXPECTED_DATASET_LICENSE_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runCli } from '../bin/g25-cli.mjs';
import { MCP_TOOLS, handleMcpMessage } from '../bin/g25-mcp.mjs';
import * as g25 from '../dist/index.js';
import * as licenseMeta from '../dist/licenseMeta.js';
import * as ohgeDecode from '../dist/ohgeDecode.js';
import * as cenHor from '../dist/centromereHorDynamics.js';
import * as xparDos from '../dist/xparDosageEvolution.js';
import * as mitoDis from '../dist/mitonuclearDisequilibrium.js';
import * as rohLab from '../dist/rohEndogamyLab.js';
import * as pcaMiss from '../dist/pcaMissingnessLab.js';
import * as qpadmAud from '../dist/qpadmFdrSslAuditor.js';
import * as cobraa from '../dist/structuredCoalescentIicr.js';
import * as capBias from '../dist/adnaCaptureBias.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;
const M84_BRAND_RE = /\b(?:23andMe|AncestryDNA|MyHeritage|FamilyTreeDNA|FTDNA|LivingDNA|Illustrativ(?:e)?DNA|GEDmatch|Vahaduo|Nebula\s*Genomics|Sequencing\.com)\b/i;

const FIREWALLED_26_DIST_FILES = [
  'rsidExplorerNonClinical.js', 'multiComponentAffinity.js', 'openBasisPane.js',
  'argTreeExplorer.js', 'archaicDeserts.js', 'selectionSvLab.js',
  'languageAtlas.js', 'phylotreeAuditor.js', 'ohgeV2.js', 'ohgeDecode.js',
  'm64Loader.js', 'm73Loader.js', 'm89Loader.js',
  'hervKPhylogeny.js', 'imputationBiasLab.js', 'multiAncestryFinemap.js',
  'radiocarbonReservoirBayes.js', 'trackBProcrustes.js',
  'centromereHorDynamics.js', 'xparDosageEvolution.js', 'mitonuclearDisequilibrium.js',
  'rohEndogamyLab.js', 'pcaMissingnessLab.js', 'qpadmFdrSslAuditor.js',
  'structuredCoalescentIicr.js', 'adnaCaptureBias.js',
];
const FORBIDDEN_G25_FILES = new Set([
  'citations.js', 'datasets.js', 'extendedCorpus.js', 'corpusShards.js',
  'parser.js', 'solver.js', 'pca.js', 'kriging.js', 'territories.js',
  'vectorCodec.js', 'genome.js', 'mtdna.js',
]);

function countLoc(filePath) {
  return readFileSync(filePath, 'utf8').split(/\r?\n/).length;
}

function assertDeepFrozenNoNegZero(val, label = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label} must be finite (got ${val})`);
    assert.ok(!Object.is(val, -0), `${label} must not be -0`);
    return;
  }
  if (!val || typeof val !== 'object') return;
  assert.ok(Object.isFrozen(val), `${label} must be frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`);
    return;
  }
  for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`);
}

function collectTransitiveJsDeps(entryAbs, visited = new Set()) {
  if (visited.has(entryAbs) || !existsSync(entryAbs)) return visited;
  visited.add(entryAbs);
  const txt = readFileSync(entryAbs, 'utf8');
  const re = /(?:from\s+['"](\.[^'"]+\.js)['"]|import\s*\(\s*['"](\.[^'"]+\.js)['"]\s*\))/g;
  for (const m of txt.matchAll(re)) {
    const rel = m[1] || m[2];
    if (rel) collectTransitiveJsDeps(path.resolve(path.dirname(entryAbs), rel), visited);
  }
  return visited;
}

async function callMcp(name, args) {
  return handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
}

function parseMcpData(resp) {
  assert.equal(resp.error, undefined, `MCP protocol error: ${JSON.stringify(resp.error)}`);
  assert.equal(resp.result.isError, false, `MCP tool returned isError: ${JSON.stringify(resp.result)}`);
  return JSON.parse(resp.result.content[0].text);
}

describe('v3.3.0 Architecture: 0 B Eager Root FLJS, 26/26 G25-Free Firewall, LOC Caps, 50 LicenseMeta, Zero Preprints', () => {
  it('enforces 0 B eager root FLJS, 180 exports, 50 licenseMeta entries, LOC caps, and 26/26 G25-free closure', () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.equal(licenseMeta.V330_DATASET_IDS.length, 2);
    assert.equal(licenseMeta.V330_LICENSE_ENTRIES.length, 2);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500, 'dist/index.js > 1500 B');

    const rootSrc = readFileSync(path.join(SRC_DIR, 'index.ts'), 'utf8');
    for (const mod of ['structuredCoalescentIicr', 'adnaCaptureBias']) {
      assert.ok(!rootSrc.includes(mod), `src/index.ts must not eagerly import ${mod}`);
    }

    assert.ok(countLoc(path.join(SRC_DIR, 'structuredCoalescentIicr.ts')) <= 440, 'structuredCoalescentIicr.ts > 440 LOC');
    assert.ok(countLoc(path.join(SRC_DIR, 'adnaCaptureBias.ts')) <= 420, 'adnaCaptureBias.ts > 420 LOC');

    for (const [sp, target] of Object.entries(pkg.exports)) {
      if (sp.includes('*')) continue;
      assert.ok(existsSync(path.join(REPO_ROOT, target.import)), `Missing import ${target.import}`);
      assert.ok(existsSync(path.join(REPO_ROOT, target.types)), `Missing types ${target.types}`);
    }

    assert.equal(FIREWALLED_26_DIST_FILES.length, 26);
    for (const distFile of FIREWALLED_26_DIST_FILES) {
      const entryAbs = path.join(DIST_DIR, distFile);
      const deps = collectTransitiveJsDeps(entryAbs);
      for (const dep of deps) {
        const bn = path.basename(dep);
        assert.ok(!FORBIDDEN_G25_FILES.has(bn) && !bn.startsWith('shard'), `G25-free module ${distFile} reached forbidden ${bn}`);
      }
    }

    for (const srcFile of ['structuredCoalescentIicr.ts', 'adnaCaptureBias.ts']) {
      const raw = readFileSync(path.join(SRC_DIR, srcFile), 'utf8');
      assert.doesNotMatch(raw, /\bfrom\s+['"]node:/, `${srcFile} must not import node builtins`);
      assert.doesNotMatch(raw, /\b(?:eval|new\s+Function)\b/, `${srcFile} must not use dynamic codegen`);
      assert.doesNotMatch(raw, M84_BRAND_RE, `${srcFile} must not leak consumer DNA brand names`);
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    for (const id of licenseMeta.V330_DATASET_IDS) {
      const meta = licenseMeta.getDatasetLicenseMeta(id);
      licenseMeta.assertCommercialSafeLicenseMeta(meta);
      assert.equal(meta.commercialSafe, true);
      assert.ok(meta.primaryDois.length >= 1);
      for (const doi of meta.primaryDois) {
        assert.ok(!PREPRINT_DOI_RE.test(doi), `Preprint DOI forbidden: ${doi}`);
        assert.ok(!ohgeDecode.EMBARGOED_DOI_SET.has(doi.toLowerCase()), `Embargoed DOI forbidden: ${doi}`);
      }
    }
    assert.equal(licenseMeta.getDatasetLicenseMeta('structuredCoalescentIicr').spdx, 'CC-BY-4.0');
    assert.equal(licenseMeta.getDatasetLicenseMeta('adnaCaptureBias').spdx, 'Apache-2.0');
    assert.equal(cobraa.COBRAA_IICR_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(cobraa.COBRAA_IICR_GUARD.noG25Fabrication, true);
    assert.equal(cobraa.COBRAA_IICR_GUARD.noDemesYamlOverlap, true);
    assert.equal(capBias.ADNA_CAPTURE_BIAS_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(capBias.ADNA_CAPTURE_BIAS_GUARD.noG25Fabrication, true);
    assert.equal(capBias.ADNA_CAPTURE_BIAS_GUARD.cleanRoomApache20Fence, true);
    assert.equal(capBias.ADNA_CAPTURE_BIAS_GUARD.copiedUpstreamCodeOrDataTables, false);
  });
});

describe('Cycle #20 Probe Beta Regressions (H20-B-V32-01..08)', () => {
  it('H20-B-V32-01: enforces effectiveSizeNe >= 0.5 in simulateHexagonalSslCoancestry', () => {
    assert.throws(() => qpadmAud.simulateHexagonalSslCoancestry({ rings: 1, migrationRate: 0.1, effectiveSizeNe: 0.4, generations: 1 }), RangeError);
    assert.throws(() => qpadmAud.simulateHexagonalSslCoancestry({ rings: 1, migrationRate: 0.1, effectiveSizeNe: 0.1, generations: 5 }), RangeError);
    const ok = qpadmAud.simulateHexagonalSslCoancestry({ rings: 1, migrationRate: 0.1, effectiveSizeNe: 0.5, generations: 50 });
    assertDeepFrozenNoNegZero(ok, 'sslNe05');
    assert.ok(ok.coancestryF[0][0] <= 1.0 && ok.coancestryF[0][0] >= 0);
    assert.ok(ok.minEigenvalueC >= -1e-12);
  });

  it('H20-B-V32-02: compacts empty rows and uses Int32Array labels in evaluateMitonuclearTau', () => {
    const base = mitoDis.evaluateMitonuclearTau({ table: [[50, 10], [10, 50]], permutations: 200, seed: 42 });
    const withEmpty = mitoDis.evaluateMitonuclearTau({ table: [[50, 10], [10, 50], [0, 0]], permutations: 200, seed: 42 });
    assert.equal(withEmpty.degreesOfFreedom, base.degreesOfFreedom);
    assert.equal(withEmpty.degreesOfFreedom, 1);
    assert.ok(Math.abs(withEmpty.lightMargolinCTau - base.lightMargolinCTau) < 1e-12);
    assert.ok(Math.abs(withEmpty.cTauHeuristicPValue - base.cTauHeuristicPValue) < 1e-12);
    assert.equal(withEmpty.unbalancedRowMarginalsWarning, false);

    // Sparse 32,770-row null table must not wrap Int16 row index into a false positive
    const sparse = Array.from({ length: 32770 }, () => [0, 0]);
    sparse[0] = [51, 49];
    sparse[32769] = [49, 51];
    const spRes = mitoDis.evaluateMitonuclearTau({ table: sparse, permutations: 200, seed: 42 });
    assert.equal(spRes.degreesOfFreedom, 1);
    assert.equal(spRes.significantAtAlpha, false);
    assert.ok(spRes.permutationPValue > 0.2, `Expected null permP > 0.2, got ${spRes.permutationPValue}`);
  });

  it('H20-B-V32-03: computes exact log-space Garwood Poisson CI lower bound for small lambda', () => {
    const ciTiny = cenHor.exactPoissonCi95(1e-14);
    assert.equal(ciTiny.lower, 0);
    assert.ok(ciTiny.lower <= 1e-14 && ciTiny.upper > 1e-14);

    const ci01 = cenHor.exactPoissonCi95(0.1);
    assert.ok(Math.abs(ci01.lower - 5.7885e-17) / 5.7885e-17 < 0.01, `Expected ~5.79e-17, got ${ci01.lower}`);

    const ci005 = cenHor.exactPoissonCi95(0.05);
    assert.ok(Math.abs(ci005.lower - 5.318e-33) / 5.318e-33 < 0.01, `Expected ~5.32e-33, got ${ci005.lower}`);
  });

  it('H20-B-V32-04: eliminates HOR diffusion cancellation at large a, guards overflow, fixes s=0 at barrier, rejects non-array queries', () => {
    const far = cenHor.evaluateHorArrayDiffusion({ initialMonomers: 100000200, minBarrierMonomers: 200, uxoRatePerGen: 1, stepMonomers: 1, generations: 1 });
    assert.ok(Math.abs(far.reflectedSdMonomers - 1) < 1e-12, `Expected SD=1, got ${far.reflectedSdMonomers}`);
    assert.equal(far.reflectedMeanMonomers, 100000200);

    assert.throws(
      () => cenHor.evaluateHorArrayDiffusion({ initialMonomers: 2000, minBarrierMonomers: 200, uxoRatePerGen: 1e200, stepMonomers: 1e200, generations: 1e200, queryMonomers: [200] }),
      RangeError,
    );
    const atBarrier = cenHor.evaluateHorArrayDiffusion({ initialMonomers: 200, minBarrierMonomers: 200, uxoRatePerGen: 0, stepMonomers: 12, generations: 0 });
    assert.equal(atBarrier.barrierDistanceSigmas, 0);
    assert.throws(
      () => cenHor.evaluateHorArrayDiffusion({ initialMonomers: 2000, minBarrierMonomers: 200, uxoRatePerGen: 0.01, stepMonomers: 12, generations: 10, queryMonomers: 123 }),
      RangeError,
    );
  });

  it('H20-B-V32-05: validates weights sum=1, sigmaBlock symmetry, and scale-relative Cholesky pivot in qpAdm propagation', () => {
    assert.throws(
      () => qpadmAud.propagateQpAdmResidualCovariance({ weights: [0.4, 999], residualVector: [0.001, -0.001], diagonalOmega: [1e-4, 1e-4] }),
      RangeError,
    );
    const asymBlock = [
      [1e-4, 5e-5, 0, 0], [0, 1e-4, 0, 0],
      [0, 0, 1e-4, 0], [0, 0, 0, 1e-4],
    ];
    assert.throws(
      () => qpadmAud.propagateQpAdmResidualCovariance({ weights: [0.4, 0.6], residualVector: [0.001, -0.001], sigmaBlock: asymBlock }),
      RangeError,
    );
    const smallSpd = qpadmAud.propagateQpAdmResidualCovariance({ weights: [0.4, 0.6], residualVector: [1e-7, -1e-7, 0.5e-7], diagonalOmega: [1e-13, 1e-13, 1e-13] });
    assertDeepFrozenNoNegZero(smallSpd, 'smallSpd');
    assert.ok(smallSpd.chiSquareQ > 0 && smallSpd.pValue > 0 && smallSpd.pValue <= 1);
  });

  it('H20-B-V32-06: guards finite overflows and malformed inputs across all 5 modules with RangeError', () => {
    const bigSex = xparDos.computeSexRatioNeXToNeA({ femaleNe: 1e200, maleNe: 1e200 });
    assert.equal(bigSex.neAutosomal, 2e200);
    assert.equal(bigSex.neX, 1.5e200);
    assert.equal(bigSex.ratioNeXToNeA, 0.75);
    assert.throws(() => xparDos.evaluateXciDosageVariance({ escapeFraction: 0.5, ohnoUpregulation: 1e200 }), RangeError);
    assert.throws(() => xparDos.evaluateEparCrossoverShift({ canonicalPar1Mb: 1e-308, extensionKb: 0 }), RangeError);

    assert.throws(() => rohLab.computeBackgroundRohBinExpectation(1e-300, 0.04, 0.08), RangeError);
    assert.throws(() => rohLab.computeBackgroundRohBinExpectation(500, 0.04, 0.08, [-1, NaN]), RangeError);
    assert.throws(() => rohLab.computeExpectedRohSpectrum({ effectiveSizeNe: 500, bins: [null] }), RangeError);

    assert.throws(() => pcaMiss.computeConfidenceEllipses2d([[1e308, 0], [0, 1e308]]), RangeError);
    assert.throws(() => pcaMiss.computeConfidenceEllipses2d([null, [0, 1]]), RangeError);
    assert.throws(() => pcaMiss.computeConfidenceEllipses2d([[1, 100], [-100, 1]]), RangeError);
    const vP3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.2, 0.3], [0.1, 0.4, 0.5], [0.3, 0.3, 0.8]];
    const vQ3 = [[0.1], [0.1], [10], [0.2], [0.2], [10]];
    assert.throws(() => pcaMiss.computeExactPcaMissingness({ vP: vP3, vQ: vQ3, lambdaQ: [1e308], fOut: 1.86 }), RangeError);

    assert.throws(() => cenHor.evaluateCompartmentMutability({ compartments: [{ id: 'x', label: 'X', callableLengthBp: 0, ratePerBpPerGen: 1e300 }], baselineEuchromatinRate: 1e-300 }), RangeError);
    assert.throws(() => cenHor.computeHorFoldRange(1e-300, 1e300), RangeError);

    assert.throws(() => qpadmAud.computeSslF4([[NaN, 0], [0, 1]], 0, 1, 0, 1), RangeError);
    assert.throws(() => qpadmAud.computeSslF4(null, 0, 1, 0, 1), RangeError);
    assert.throws(() => qpadmAud.simulateHexagonalSslCoancestry({ transitionMatrixP: 'abc', effectiveSizeNe: 100, generations: 1 }), RangeError);
    assert.throws(() => qpadmAud.simulateHexagonalSslCoancestry({ transitionMatrixP: [[0.9, 0.1], [0.1, 0.9]], initialCoancestry: [[0.1, 0.9], [0.9, 0.1]], effectiveSizeNe: 100, generations: 1 }), RangeError);
    assert.throws(() => qpadmAud.evaluateBox2SpatialOptimality({ target: [0, 0], sources: [[1, 0], [-1, 0]], maxIdealSymmetricDistance: -5 }), RangeError);
    assert.throws(() => qpadmAud.evaluateQpAdmRotatingFdr({ preStudyOdds: 0.2, fpr: 0.05, fnr: 0.1, power: 0.2 }), RangeError);
  });

  it('H20-B-V32-07 & H20-B-V32-08: CLI default odds, empty --lambda-json rejection, prototype-pollution rejection, and Crossref authors', async () => {
    const defFdr = await runCli(['qpadm-fdr-ssl-auditor', '--json']);
    assert.equal(defFdr.exitCode, 0, `Default qpadm-fdr-ssl-auditor failed: ${defFdr.stderr}`);
    assert.equal(JSON.parse(defFdr.stdout).preStudyOdds, qpadmAud.QPADM_FDR_SSL_CONSTANTS.empiricalPreStudyOddsBenchmark);

    const emptyLam = await runCli(['pca-missingness-lab', '--mode', 'expected', '--lambda-json', '', '--json']);
    assert.equal(emptyLam.exitCode, 1);
    assert.match(emptyLam.stderr, /INVALID_ARGUMENT/);

    const cliProto = await runCli(['pca-missingness-lab', '--mode', 'exact', '--input-json', '{"__proto__":{"polluted":1}}', '--json']);
    assert.equal(cliProto.exitCode, 1);
    assert.match(cliProto.stderr, /INVALID_ARGUMENT/);

    const badObj = JSON.parse('{"mode":"mutability","compartments":[{"__proto__":{"x":1},"id":"a","label":"A","callableLengthBp":10,"ratePerBpPerGen":1e-8}]}');
    const rBad1 = await callMcp('ohge_centromere_hor_dynamics', badObj);
    assert.equal(rBad1.result.isError, true);
    assert.match(rBad1.result.content[0].text, /Forbidden key/);

    const badCtor = JSON.parse('{"mode":"ideogram","segments":[{"constructor":{"prototype":{"x":1}},"chr":1,"startCm":0,"endCm":5}]}');
    const rBad2 = await callMcp('ohge_roh_endogamy_lab', badCtor);
    assert.equal(rBad2.result.isError, true);
    assert.match(rBad2.result.content[0].text, /Forbidden key/);

    // H20-B-V32-08 Crossref author strings
    assert.ok(xparDos.XPAR_DOSAGE_CITATIONS.fu2025ajhg.authors.includes('Tukiainen, T.'));
    assert.ok(rohLab.ROH_ENDOGAMY_CITATIONS.silva2024pcbi.authors.includes('Willoughby, J. R.'));
    assert.ok(rohLab.ROH_ENDOGAMY_CITATIONS.skourtanioti2025cell.authors.includes('et al.'));
    assert.ok(rohLab.ROH_ENDOGAMY_CITATIONS.wang2025nature.authors.includes('et al.'));
    assert.ok(rohLab.ROH_ENDOGAMY_CITATIONS.minn2025jhg.authors.includes('et al.'));
  });
});

describe('Studio #23 Module 1 (./structured-coalescent-iicr): Cousins 2025 cobraa CTMC, IICR(t), & O(K) SMC-prime LRT', () => {
  const cousinsModel = {
    nePostAdmixture: 15000, nePopA: 15000, nePopB: 10000, neAncestral: 15000,
    admixtureTimeT1: 10345, divergenceTimeT2: 51724, admixtureFractionGamma: 0.2,
  };

  it('matches exact panmictic limit, reproduces Cousins 2025 IICR hump, and preserves 4-state probability with migration', () => {
    const pan = cobraa.evaluateCobraaCtmc({ ...cousinsModel, nePopB: 15000, admixtureFractionGamma: 0 });
    assertDeepFrozenNoNegZero(pan, 'panCtmc');
    assert.equal(pan.isPanmicticLimit, true);
    assert.ok(Math.abs(pan.expectedTmrcaGenerations - 30000) < 1e-6);
    for (const pt of pan.trajectory) {
      assert.ok(Math.abs(pt.iicrNe - 15000) < 1e-9);
      assert.ok(Math.abs(pt.pAA + pt.pBB + pt.pAB + pt.pCoalesced - 1) < 1e-12);
    }

    const struct = cobraa.evaluateCobraaCtmc(cousinsModel);
    assertDeepFrozenNoNegZero(struct, 'cousinsCtmc');
    assert.equal(struct.isPanmicticLimit, false);
    assert.ok(struct.peakIicrInflationRatio > 2.0, `Expected IICR hump > 2x, got ${struct.peakIicrInflationRatio}`);
    const atT1 = cobraa.evaluateCobraaIicrAt(cousinsModel, 10345);
    assert.equal(atT1.epoch, 2);
    assert.ok(Math.abs(atT1.pAB - Math.exp(-10345 / 30000) * 2 * 0.2 * 0.8) < 1e-12);
    const atT2 = cobraa.evaluateCobraaIicrAt(cousinsModel, 51724);
    assert.equal(atT2.epoch, 3);
    assert.equal(atT2.iicrNe, 15000);

    const withMig = cobraa.evaluateCobraaCtmc({ ...cousinsModel, migrationRateAtoB: 1e-5, migrationRateBtoA: 2e-5 });
    assertDeepFrozenNoNegZero(withMig, 'migCtmc');
    for (let i = 0; i < withMig.trajectory.length; i++) {
      const pt = withMig.trajectory[i];
      assert.ok(Math.abs(pt.pAA + pt.pBB + pt.pAB + pt.pCoalesced - 1) < 1e-11);
      if (i > 0) assert.ok(pt.survivalS <= withMig.trajectory[i - 1].survivalS + 1e-12);
    }
  });

  it('runs O(K) prefix-sum SMC-prime LRT with exact null identity and < 20 ms at max K=16, L=2000', () => {
    const sampleHets = Array.from({ length: 120 }, (_, i) => (i % 5 === 0 ? 18 : 4));
    const nullLrt = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: sampleHets, windowSizeBp: 10000,
      structuredModel: { ...cousinsModel, admixtureFractionGamma: 0 }, numTimeBinsK: 10,
    });
    assertDeepFrozenNoNegZero(nullLrt, 'nullLrt');
    assert.equal(nullLrt.lrtStatistic, 0);
    assert.equal(nullLrt.pValue, 1);
    assert.equal(nullLrt.prefixSumOrderK, true);

    // Deep-coalescence windows (reflecting AB uncoalesced tracts across T2 = 1.5 Ma) strongly favor structured model
    const deepHets = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 18 : 20));
    const altLrt = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: deepHets, windowSizeBp: 10000, structuredModel: cousinsModel, numTimeBinsK: 12,
    });
    assertDeepFrozenNoNegZero(altLrt, 'altLrt');
    assert.ok(altLrt.lrtStatistic > 10 && altLrt.pValue < 0.01 && altLrt.structuredFavoredAt05 === true);

    const maxHets = Array.from({ length: 2000 }, (_, i) => (i % 7 === 0 ? 15 : 5));
    const isCov = process.execArgv.some(a => a.includes('coverage'));
    const ceilingMs = isCov ? 80 : 20;
    const t0 = performance.now();
    const maxRes = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: maxHets, windowSizeBp: 10000, structuredModel: cousinsModel, numTimeBinsK: 16,
    });
    const elapsedMs = performance.now() - t0;
    assertDeepFrozenNoNegZero(maxRes, 'maxLrt');
    assert.ok(elapsedMs < ceilingMs, `O(K) SMC-prime LRT at K=16, L=2000 took ${elapsedMs.toFixed(2)} ms >= ${ceilingMs} ms`);

    assert.throws(() => cobraa.evaluateSmcPrimeStructuredLrt({ observedHets: maxHets, windowSizeBp: 10000, structuredModel: cousinsModel, numTimeBinsK: 17 }), RangeError);
    assert.throws(() => cobraa.evaluateSmcPrimeStructuredLrt({ observedHets: new Array(2001).fill(1), windowSizeBp: 10000, structuredModel: cousinsModel }), RangeError);
    assert.throws(() => cobraa.evaluateCobraaCtmc({ ...cousinsModel, admixtureTimeT1: 60000, divergenceTimeT2: 50000 }), RangeError);
    assert.throws(() => cobraa.evaluateCobraaCtmc({ ...cousinsModel, nePopA: 0.4 }), RangeError);

    // CRS-R1-01: huge norm (s > 30) with migration never leaks NaN
    const hugeMig = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 1e10, nePopA: 1e10, nePopB: 1e10, neAncestral: 1e10,
      admixtureTimeT1: 0, divergenceTimeT2: 4e9, admixtureFractionGamma: 0.5, migrationRateAtoB: 1, migrationRateBtoA: 1,
    }, 2e9);
    assertDeepFrozenNoNegZero(hugeMig, 'hugeMig');
    assert.ok(hugeMig.survivalS > 0.9 && hugeMig.survivalS < 0.99);

    // CRS-R1-02: exact Van Loan migration TMRCA integral (2-deme island Ne=100, m=0.1 -> ~402.50, zero +1194% Simpson blowup)
    const island = cobraa.evaluateCobraaCtmc({
      nePostAdmixture: 100, nePopA: 100, nePopB: 100, neAncestral: 100,
      admixtureTimeT1: 0, divergenceTimeT2: 1_000_000, admixtureFractionGamma: 0.5, migrationRateAtoB: 0.1, migrationRateBtoA: 0.1,
    });
    assertDeepFrozenNoNegZero(island, 'islandCtmc');
    assert.ok(Math.abs(island.expectedTmrcaGenerations - 402.5) < 0.1, `Expected ~402.50, got ${island.expectedTmrcaGenerations}`);
    const tinyM = cobraa.evaluateCobraaCtmc({
      nePostAdmixture: 1000, nePopA: 1000, nePopB: 1000, neAncestral: 1000,
      admixtureTimeT1: 0, divergenceTimeT2: 500_000, admixtureFractionGamma: 0, migrationRateAtoB: 1e-12, migrationRateBtoA: 1e-12,
    });
    assert.ok(Math.abs(tinyM.expectedTmrcaGenerations - 2000.002) < 1e-3, `Expected ~2000.002, got ${tinyM.expectedTmrcaGenerations}`);

    // CRS-R1-03: isPanmicticLimit false when migration active, and gamma=1 panmictic null yields exact LRT=0
    const migNotPan = cobraa.evaluateCobraaCtmc({ ...cousinsModel, admixtureFractionGamma: 0, migrationRateAtoB: 1e-4, migrationRateBtoA: 1e-4 });
    assert.equal(migNotPan.isPanmicticLimit, false);
    const gamma1Null = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: sampleHets, windowSizeBp: 10000,
      structuredModel: { ...cousinsModel, admixtureFractionGamma: 1 }, numTimeBinsK: 10,
    });
    assert.equal(gamma1Null.lrtStatistic, 0);
    assert.equal(gamma1Null.pValue, 1);

    // CRS-R1-04 & CRS-R1-05: extreme-scale finite guards & sparse-array hole RangeError
    assert.throws(() => qpadmAud.propagateQpAdmResidualCovariance({ weights: [0.5, 0.5], residualVector: [1e200, 1e200], diagonalOmega: [1, 1] }), RangeError);
    assert.throws(() => cenHor.evaluateHorArrayDiffusion({ initialMonomers: 200, minBarrierMonomers: 200, uxoRatePerGen: 1e-300, stepMonomers: 1e-160, generations: 1 }), RangeError);
    const sparseLoci = new Array(2);
    sparseLoci[0] = { pA: 0.5, pB: 0.5, pC: 0.5, pD: 0.5 };
    assert.throws(() => capBias.decomposeCaptureF4Skew({ loci: sparseLoci, deltaA: 0.01, deltaB: 0, deltaC: 0, deltaD: 0 }), RangeError);
    const sparsePanels = new Array(2);
    sparsePanels[0] = { panelId: 'a', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 };
    assert.throws(() => capBias.computeCrossPanelPoolingVif({ panels: sparsePanels }), RangeError);

    // CRS-R2-01: s >= 1024 and norm > MAX_VALUE/4 terminate cleanly with exact coalescence and exact TMRCA (2.25)
    const extremeS = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 0.5, nePopA: 0.5, nePopB: 0.5, neAncestral: 0.5,
      admixtureTimeT1: 0, divergenceTimeT2: 7e306, admixtureFractionGamma: 0.5, migrationRateAtoB: 1, migrationRateBtoA: 1,
    }, 6e306);
    assertDeepFrozenNoNegZero(extremeS, 'extremeS');
    assert.equal(extremeS.survivalS, 0);
    assert.equal(extremeS.pCoalesced, 1);
    const extremeCtmc = cobraa.evaluateCobraaCtmc({
      nePostAdmixture: 0.5, nePopA: 0.5, nePopB: 0.5, neAncestral: 0.5,
      admixtureTimeT1: 0, divergenceTimeT2: 6e306, admixtureFractionGamma: 0.5, migrationRateAtoB: 1, migrationRateBtoA: 1,
      timeGridGenerations: [0, 10, 6e306],
    });
    assert.ok(Math.abs(extremeCtmc.expectedTmrcaGenerations - 2.25) < 1e-9, `Expected 2.25, got ${extremeCtmc.expectedTmrcaGenerations}`);
    const maxNormS = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 0.5, nePopA: 0.5, nePopB: 0.5, neAncestral: 0.5,
      admixtureTimeT1: 0, divergenceTimeT2: 2e307, admixtureFractionGamma: 0.5, migrationRateAtoB: 1, migrationRateBtoA: 1, generationTimeYears: 1,
    }, 1e307);
    assert.equal(maxNormS.survivalS, 0);

    // CRS-R2-02: overflowing AIC/BIC/deltaAic throws RangeError
    assert.throws(() => cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: new Array(200).fill(0), windowSizeBp: 1e7, mutationRatePerBpPerGen: 0.05, recombinationRatePerBpPerGen: 0,
      structuredModel: { nePostAdmixture: 1e301, nePopA: 1e301, nePopB: 1e301, neAncestral: 1e301, admixtureTimeT1: 0, divergenceTimeT2: 1e301, admixtureFractionGamma: 0.2 },
      numTimeBinsK: 4,
    }), RangeError);

    // CRS-R2-03 & CRS-R2-04: Box 2 finite/normalized angles & sparse-array hole RangeError across modules
    assert.throws(() => qpadmAud.evaluateBox2SpatialOptimality({ target: [-1e308, 0], sources: [[1e308, 0], [0, 1e308]] }), RangeError);
    const bigAngle = qpadmAud.evaluateBox2SpatialOptimality({ target: [0, 0], sources: [[1e200, 0], [0, 1e200]] });
    assert.ok(Math.abs(bigAngle.minStsAngleDeg - 90) < 1e-9 && Math.abs(bigAngle.maxStsAngleDeg - 90) < 1e-9);
    const spW = new Array(2); spW[1] = 1;
    assert.throws(() => qpadmAud.propagateQpAdmResidualCovariance({ weights: spW, residualVector: [0.01, 0.02], diagonalOmega: [1, 1] }), RangeError);
    const spSrc = new Array(2); spSrc[0] = [1, 0];
    assert.throws(() => qpadmAud.evaluateBox2SpatialOptimality({ target: [0, 0], sources: spSrc }), RangeError);
    const spP = new Array(2); spP[0] = [1, 0];
    assert.throws(() => qpadmAud.simulateHexagonalSslCoancestry({ transitionMatrixP: spP, effectiveSizeNe: 100, generations: 1 }), RangeError);
    const spQ = new Array(2); spQ[0] = 200;
    assert.throws(() => cenHor.evaluateHorArrayDiffusion({ initialMonomers: 200, minBarrierMonomers: 200, uxoRatePerGen: 0, stepMonomers: 12, generations: 0, queryMonomers: spQ }), RangeError);
  });
});

describe('Studio #23 Module 2 (./adna-capture-bias): Clean-Room Delta f4 Skew, Cross-Panel VIF, UDI Hopping, & Lander-Waterman Yield', () => {
  it('decomposes Delta f4 exactly into linearTerm (O(delta)) and quadraticTerm (O(delta^2))', () => {
    // Symmetric null tree with shared capture bias on A and C -> pure quadratic O(delta^2) attraction
    const pureQuad = capBias.decomposeCaptureF4Skew({
      pA: 0.5, pB: 0.5, pC: 0.5, pD: 0.5, deltaA: 0.05, deltaB: 0, deltaC: 0.05, deltaD: 0, standardError: 0.0001,
    });
    assertDeepFrozenNoNegZero(pureQuad, 'pureQuad');
    assert.equal(pureQuad.baselineF4, 0);
    assert.equal(pureQuad.linearTerm, 0);
    assert.ok(Math.abs(pureQuad.quadraticTerm - 0.000625) < 1e-15);
    assert.equal(pureQuad.dominantSkewOrder, 'quadratic_O_delta2');
    assert.equal(pureQuad.spuriousAttractionWarning, true);

    // Asymmetric single-panel skew -> pure linear O(delta) term
    const pureLin = capBias.decomposeCaptureF4Skew({
      pA: 0.5, pB: 0.5, pC: 0.8, pD: 0.2, deltaA: 0.05, deltaB: 0, deltaC: 0, deltaD: 0,
    });
    assertDeepFrozenNoNegZero(pureLin, 'pureLin');
    assert.equal(pureLin.quadraticTerm, 0);
    assert.ok(Math.abs(pureLin.linearTerm - 0.015) < 1e-15);
    assert.equal(pureLin.dominantSkewOrder, 'linear_O_delta');

    // Multi-locus exact identity: biasedF4 === baselineF4 + linearTerm + quadraticTerm
    const multi = capBias.decomposeCaptureF4Skew({
      loci: [
        { pA: 0.2, pB: 0.7, pC: 0.4, pD: 0.6 },
        { pA: 0.8, pB: 0.3, pC: 0.1, pD: 0.9 },
      ],
      deltaA: 0.04, deltaB: -0.02, deltaC: 0.03, deltaD: 0.01,
    });
    assertDeepFrozenNoNegZero(multi, 'multiSkew');
    assert.ok(Math.abs(multi.biasedF4 - (multi.baselineF4 + multi.linearTerm + multi.quadraticTerm)) < 1e-15);
    assert.throws(() => capBias.decomposeCaptureF4Skew({ pA: 0.5, pB: 0.5, pC: 0.5, pD: 0.5, deltaA: 0.6, deltaB: 0, deltaC: 0, deltaD: 0 }), RangeError);
  });

  it('computes exact cross-panel VIF, UDI index-hopping protection, and Lander-Waterman yield derivative', () => {
    const homoVif = capBias.computeCrossPanelPoolingVif({
      panels: [
        { panelId: 'capture_1240k', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0.01 },
        { panelId: 'capture_twist', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0.01 },
      ],
    });
    assertDeepFrozenNoNegZero(homoVif, 'homoVif');
    assert.equal(homoVif.combinedVif, 1);
    assert.equal(homoVif.poolingAdvisory, 'safe_homogeneous');

    const hetVif = capBias.computeCrossPanelPoolingVif({
      panels: [
        { panelId: 'capture_1240k', sampleWeight: 0.5, withinPanelVariance: 0.0004, biasOffset: 0.03, targetCoverageFraction: 0.9 },
        { panelId: 'shotgun_wgs', sampleWeight: 0.5, withinPanelVariance: 0.0004, biasOffset: 0.0, targetCoverageFraction: 1.0 },
      ],
      sharedOverlapFraction: 0.76,
    });
    assertDeepFrozenNoNegZero(hetVif, 'hetVif');
    assert.ok(Math.abs(hetVif.betweenPanelVariance - 0.000225) < 1e-12);
    assert.ok(Math.abs(hetVif.heterogeneityVif - 1.5625) < 1e-12);
    assert.ok(Math.abs(hetVif.overlapLossVif - 0.95 / 0.76) < 1e-12);
    assert.equal(hetVif.poolingAdvisory, 'severe_cross_panel_bias');

    const singleHop = capBias.evaluateIndexHoppingAdvisory({
      indexingScheme: 'single_index', perReadHopRate: 0.01, targetEndogenousFraction: 0.005, laneMeanEndogenousFraction: 0.5, multiplexedLibrariesM: 24,
    });
    const udiHop = capBias.evaluateIndexHoppingAdvisory({
      indexingScheme: 'unique_dual_udi', perReadHopRate: 0.01, targetEndogenousFraction: 0.005, laneMeanEndogenousFraction: 0.5, multiplexedLibrariesM: 24,
    });
    assertDeepFrozenNoNegZero(singleHop, 'singleHop');
    assertDeepFrozenNoNegZero(udiHop, 'udiHop');
    assert.equal(singleHop.riskLevel, 'high');
    assert.equal(udiHop.riskLevel, 'low');
    assert.ok(udiHop.udiProtectionFoldReduction > 1000);

    const lw = capBias.evaluateLanderWatermanYield({
      libraryComplexityMolecules: 1_000_000, sequencedTargetReads: 1_000_000, marginalYieldThreshold: 0.1, targetLociCount: 1_233_013,
    });
    assertDeepFrozenNoNegZero(lw, 'lwYield');
    assert.ok(Math.abs(lw.marginalYieldDerivative - Math.exp(-1)) < 1e-12);
    const eps = 1;
    const lwPlus = capBias.evaluateLanderWatermanYield({ libraryComplexityMolecules: 1_000_000, sequencedTargetReads: 1_000_000 + eps });
    const numDeriv = (lwPlus.expectedUniqueMolecules - lw.expectedUniqueMolecules) / eps;
    assert.ok(Math.abs(numDeriv - lw.marginalYieldDerivative) < 1e-6);

    const lwTiny = capBias.evaluateLanderWatermanYield({ libraryComplexityMolecules: 1e12, sequencedTargetReads: 100 });
    assert.ok(Math.abs(lwTiny.duplicationFraction - 0.5e-10) < 1e-16);
    assert.throws(() => capBias.evaluateLanderWatermanYield({ libraryComplexityMolecules: 0, sequencedTargetReads: 100 }), RangeError);
  });
});

describe('v3.3.0 CLI (58 commands) & MCP (52 tools) Dispatch + Fail-Closed Security Guards', () => {
  it('executes both v3.3.0 CLI commands and MCP tools (including g25_* aliases) and rejects forbidden keys / >256 KB payloads', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(JSON.parse(help.stdout).commands.length, EXPECTED_CLI_COMMAND_COUNT);

    for (const argv of [
      ['structured-coalescent-iicr', '--json'],
      ['structured-coalescent-iicr', '--mode', 'iicr', '--time', '25000', '--json'],
      ['structured-coalescent-iicr', '--mode', 'lrt', '--input-json', JSON.stringify({
        observedHets: [4, 5, 12, 3, 4], windowSizeBp: 10000,
        structuredModel: { nePostAdmixture: 15000, nePopA: 15000, nePopB: 10000, neAncestral: 15000, admixtureTimeT1: 10345, divergenceTimeT2: 51724, admixtureFractionGamma: 0.2 },
      }), '--json'],
      ['adna-capture-bias', '--json'],
      ['adna-capture-bias', '--mode', 'vif', '--input-json', JSON.stringify({
        panels: [{ panelId: 'capture_1240k', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0.02 }, { panelId: 'shotgun_wgs', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 }],
      }), '--json'],
      ['adna-capture-bias', '--mode', 'hopping', '--scheme', 'unique_dual_udi', '--json'],
      ['adna-capture-bias', '--mode', 'yield', '--complexity', '1000000', '--reads', '500000', '--json'],
      ['adna-capture-bias', '--mode', 'yield', '--input-json', JSON.stringify({ libraryComplexityMolecules: 200000, sequencedTargetReads: 100000 }), '--json'],
      ['adna-capture-bias', '--mode', 'panels', '--json'],
    ]) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI failed for ${argv.join(' ')}: ${res.stderr}`);
      assert.equal(typeof JSON.parse(res.stdout), 'object');
    }

    const r1 = parseMcpData(await callMcp('ohge_structured_coalescent_iicr', {
      mode: 'ctmc', nePostAdmixture: 15000, nePopA: 15000, nePopB: 10000, neAncestral: 15000, admixtureTimeT1: 10345, divergenceTimeT2: 51724, admixtureFractionGamma: 0.2,
    }));
    assert.ok(r1.peakIicrInflationRatio > 2);
    const r1Alias = parseMcpData(await callMcp('g25_structured_coalescent_iicr', {
      mode: 'iicr', nePostAdmixture: 15000, nePopA: 15000, nePopB: 10000, neAncestral: 15000, admixtureTimeT1: 10345, divergenceTimeT2: 51724, admixtureFractionGamma: 0.2, timeGenerations: 25000,
    }));
    assert.equal(r1Alias.epoch, 2);

    const r2 = parseMcpData(await callMcp('ohge_adna_capture_bias', { mode: 'panels' }));
    assert.equal(r2.panels.length, 4);
    const r2Alias = parseMcpData(await callMcp('g25_adna_capture_bias', { mode: 'yield', libraryComplexityMolecules: 1000000, sequencedTargetReads: 500000 }));
    assert.ok(r2Alias.marginalYieldDerivative > 0.6 && r2Alias.marginalYieldDerivative < 0.61);

    // Prototype pollution & >256 KB fail-closed rejection on CLI and MCP
    const cliProto = await runCli(['adna-capture-bias', '--mode', 'skew', '--input-json', '{"__proto__":{"bad":1}}', '--json']);
    assert.equal(cliProto.exitCode, 1);
    assert.match(cliProto.stderr, /INVALID_ARGUMENT/);

    const mcpProto = JSON.parse('{"mode":"skew","loci":[{"__proto__":{"bad":1},"pA":0.5,"pB":0.5,"pC":0.5,"pD":0.5}],"deltaA":0,"deltaB":0,"deltaC":0,"deltaD":0}');
    const rProto = await callMcp('ohge_adna_capture_bias', mcpProto);
    assert.equal(rProto.result.isError, true);
    assert.match(rProto.result.content[0].text, /Forbidden key/);

    const rNull = await callMcp('ohge_structured_coalescent_iicr', { mode: 'ctmc', nePostAdmixture: null });
    assert.equal(rNull.result.isError, true);
    assert.match(rNull.result.content[0].text, /null value/i);

    const rHuge = await callMcp('ohge_adna_capture_bias', { mode: 'skew', loci: new Array(10000).fill({ pA: 0.5, pB: 0.5, pC: 0.5, pD: 0.5 }), deltaA: 0, deltaB: 0, deltaC: 0, deltaD: 0 });
    assert.equal(rHuge.result.isError, true);
    assert.match(rHuge.result.content[0].text, /exceed/);
  });
});
