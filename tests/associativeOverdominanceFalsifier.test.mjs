/**
 * Studio #45 Wave 1 (v4.14.0): Associative Overdominance (AOD) & Repulsion-Phase
 * Pseudo-Overdominance (POD) vs True Balancing-Selection Falsifier
 * (`./associative-overdominance-falsifier`).
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  EXPECTED_CLI_COMMAND_COUNT,
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
  EXPECTED_MCP_TOOL_COUNT,
} from './helpers/parityManifest.mjs';

import * as g25 from '../dist/index.js';
import * as licenseMeta from '../dist/licenseMeta.js';
import * as ohgeDecode from '../dist/ohgeDecode.js';
import * as aod from '../dist/associativeOverdominanceFalsifier.js';
import { runCli } from '../bin/g25-cli.mjs';
import { MCP_TOOLS, handleMcpMessage } from '../bin/g25-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

const FORBIDDEN_G25_FILES = new Set([
  'citations.js', 'datasets.js', 'extendedCorpus.js', 'corpusShards.js',
  'parser.js', 'solver.js', 'pca.js', 'kriging.js', 'territories.js',
  'vectorCodec.js', 'genome.js', 'mtdna.js',
]);

function assertDeepFrozenFiniteNoNegZero(val, label = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label} must be finite (got ${val})`);
    assert.ok(!Object.is(val, -0), `${label} must not be -0`);
    return;
  }
  if (!val || typeof val !== 'object') return;
  assert.ok(Object.isFrozen(val), `${label} must be frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenFiniteNoNegZero(val[i], `${label}[${i}]`);
    return;
  }
  for (const [k, v] of Object.entries(val)) assertDeepFrozenFiniteNoNegZero(v, `${label}.${k}`);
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

describe('v4.14.0 Architecture: <=420 LOC, 0 B FLJS, G25-Free Closure, LicenseMeta, & +0 bin/ LOC', () => {
  it('enforces <=420 LOC, 0 B FLJS, G25-free closure, BGS/FST carve-out, v2.2 <=85KB, and bin/ ratchet', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.ok(pkg.exports['./associative-overdominance-falsifier']?.import);
    assert.ok(pkg.exports['./associativeOverdominanceFalsifier']?.types);

    const srcRaw = readFileSync(path.join(SRC_DIR, 'associativeOverdominanceFalsifier.ts'), 'utf8');
    const loc = srcRaw.split(/\r?\n/).length;
    assert.ok(loc <= 420, `src/associativeOverdominanceFalsifier.ts LOC (${loc}) > 420`);
    assert.doesNotMatch(srcRaw, /\b(?:node:|require\s*\(|process\.|Buffer\b|fetch\s*\(|document\.|window\.)/);

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('associativeOverdominanceFalsifier'), false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'associativeOverdominanceFalsifier.js'));
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!FORBIDDEN_G25_FILES.has(bn) && !bn.startsWith('shard'), `Reached forbidden G25 dep ${bn}`);
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((s, f) => s + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    const meta = licenseMeta.getDatasetLicenseMeta('associativeOverdominanceFalsifier');
    licenseMeta.assertCommercialSafeLicenseMeta(meta);
    assert.ok(meta.primaryDois.includes('10.1093/g3journal/jkag316'));
    assert.ok(meta.primaryDois.includes('10.1038/s41467-025-61529-z'));
    assert.ok(meta.primaryDois.includes('10.1111/brv.70103'));
    for (const doi of meta.primaryDois) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(doi.toLowerCase()), false);
    }

    assert.equal(aod.AOD_FALSIFIER_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(aod.AOD_FALSIFIER_GUARD.noG25Fabrication, true);
    assert.equal(aod.AOD_FALSIFIER_GUARD.generalBgsAndIslandFstCarvedOut, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.14.0 Structured-Population BGS->AOD Sign-Flip Classifier & Intermediate HRI Guard', () => {
  it('recovers exact additive BGS decay at h=0.5, flags intermediate HRI at Ne*s*h=1.0, and flips to AOD at Ne*s*h=0.05, h=0.05', () => {
    // 1. Additive limit h = 0.5 -> exact classical Hudson-Kaplan BGS (< 1.0, zero AOD lift)
    const add = aod.classifyBgsToAodRegime({
      recombinationRateR: 0.005,
      deleteriousMutationRateUd: 0.02,
      selectionCoeffS: 0.02,
      dominanceH: 0.5,
      effectiveSizeNe: 1000,
      migrationRateM: 0.001,
    });
    assertDeepFrozenFiniteNoNegZero(add, 'additiveBgs');
    assert.equal(add.modelClass, 'asymptotic_diffusion_approximation');
    assert.equal(add.regime, 'BGS');
    assert.equal(add.aodLogLift, 0);
    const expectedClassicBgs = Math.exp(-0.02 / (2 * (0.5 * 0.02 + 0.005)));
    assert.ok(Math.abs(add.bEff - expectedClassicBgs) < 1e-12);
    assert.ok(add.bEff < 1.0);
    assert.equal(add.intermediateHriUncertaintyBand, false);

    // 2. Intermediate HRI caution flag at Ne*s*h = 1.0 (and boundaries 0.25, 2.5)
    const midHri = aod.classifyBgsToAodRegime({
      recombinationRateR: 0.002,
      deleteriousMutationRateUd: 0.02,
      selectionCoeffS: 0.02,
      dominanceH: 0.05,
      effectiveSizeNe: 1000, // Ne*s*h = 1.0
      migrationRateM: 0.001,
    });
    assertDeepFrozenFiniteNoNegZero(midHri, 'midHri');
    assert.equal(midHri.intermediateHriUncertaintyBand, true);
    assert.ok(Math.abs(midHri.neSH - 1.0) < 1e-12);

    // 3. Recessive AOD sign-flip at Ne*s*h = 0.05, h = 0.05 -> regime === 'AOD' (bEff > 1)
    const aodReg = aod.classifyBgsToAodRegime({
      recombinationRateR: 0.002,
      deleteriousMutationRateUd: 0.02,
      selectionCoeffS: 0.01,
      dominanceH: 0.05,
      effectiveSizeNe: 100, // Ne*s*h = 0.05
      migrationRateM: 0.001,
    });
    assertDeepFrozenFiniteNoNegZero(aodReg, 'aodRegime');
    assert.equal(aodReg.regime, 'AOD');
    assert.ok(aodReg.bEff > 1.0, `Expected bEff > 1 in AOD regime, got ${aodReg.bEff}`);
    assert.equal(aodReg.intermediateHriUncertaintyBand, false);

    // High migration weakens AOD lift monotonically
    const highMig = aod.classifyBgsToAodRegime({
      recombinationRateR: 0.002,
      deleteriousMutationRateUd: 0.02,
      selectionCoeffS: 0.01,
      dominanceH: 0.05,
      effectiveSizeNe: 100,
      migrationRateM: 0.25,
    });
    assert.ok(highMig.aodLogLift < aodReg.aodLogLift);

    // Exact HRI boundaries: 0.25 and 2.5 are inside; 0.24 and 2.6 are outside
    assert.equal(aod.classifyBgsToAodRegime({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.05, effectiveSizeNe: 500, migrationRateM: 0 }).intermediateHriUncertaintyBand, true); // 0.25
    assert.equal(aod.classifyBgsToAodRegime({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.05, effectiveSizeNe: 5000, migrationRateM: 0 }).intermediateHriUncertaintyBand, true); // 2.5
    assert.equal(aod.classifyBgsToAodRegime({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.05, effectiveSizeNe: 5200, migrationRateM: 0 }).intermediateHriUncertaintyBand, false); // 2.6
    // Continuity at h=0.25 and h=0 finite stability
    const hZero = aod.classifyBgsToAodRegime({ recombinationRateR: 1e-12, deleteriousMutationRateUd: 0.5, selectionCoeffS: 1e-12, dominanceH: 0, effectiveSizeNe: 100, migrationRateM: 0 });
    assertDeepFrozenFiniteNoNegZero(hZero, 'hZeroMinRate');
    const h249 = aod.classifyBgsToAodRegime({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.249, effectiveSizeNe: 100, migrationRateM: 0.001 });
    const h250 = aod.classifyBgsToAodRegime({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.250, effectiveSizeNe: 100, migrationRateM: 0.001 });
    assert.ok(Math.abs(h249.bEff - h250.bEff) < 0.02, `Expected continuous transition at h=0.25, got ${h249.bEff} vs ${h250.bEff}`);

    // Fail-closed bounds including subnormal rejection
    assert.throws(() => aod.classifyBgsToAodRegime(null), RangeError);
    assert.throws(() => aod.classifyBgsToAodRegime({ recombinationRateR: 1e-320, deleteriousMutationRateUd: 0.5, selectionCoeffS: 0.01, dominanceH: 0, effectiveSizeNe: 100, migrationRateM: 0 }), RangeError);
    assert.throws(() => aod.classifyBgsToAodRegime({ recombinationRateR: 0, deleteriousMutationRateUd: 0.01, selectionCoeffS: 0.01, dominanceH: 0.1, effectiveSizeNe: 100, migrationRateM: 0 }), RangeError);
    assert.throws(() => aod.classifyBgsToAodRegime({ recombinationRateR: 0.01, deleteriousMutationRateUd: 0.01, selectionCoeffS: 0.01, dominanceH: 0.6, effectiveSizeNe: 100, migrationRateM: 0 }), RangeError);
  });
});

describe('v4.14.0 Exact Two-Locus Diploid Repulsion-Phase POD Recurrence & Jacobian Stability', () => {
  it('enforces exact r_crit = s*(1-2h)/2 boundary: persists for r < r_crit and collapses to fixation for r > r_crit', () => {
    // Additive h = 0.5 -> s_POD === 0, r_crit === 0
    const addPod = aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0.5, recombinationRateR: 0.001 });
    assertDeepFrozenFiniteNoNegZero(addPod, 'addPod');
    assert.equal(addPod.marginalHeterozygoteAdvantageSPod, 0);
    assert.equal(addPod.criticalRecombinationRCrit, 0);
    assert.equal(addPod.polymorphismPersists, false);

    // h = 0.05, s = 0.02 => s_POD = 0.018, r_crit = 0.009
    const below = aod.solveTwoLocusPod({
      selectionCoeffS: 0.02,
      dominanceH: 0.05,
      recombinationRateR: 0.004,
      initialFreqAb: 0.65,
      generations: 4000,
    });
    assertDeepFrozenFiniteNoNegZero(below, 'podBelow');
    assert.ok(Math.abs(below.marginalHeterozygoteAdvantageSPod - 0.018) < 1e-12);
    assert.ok(Math.abs(below.criticalRecombinationRCrit - 0.009) < 1e-12);
    assert.equal(below.polymorphismPersists, true);
    assert.ok(below.jacobianPolymorphicEigenvalue < 1);
    assert.ok(below.jacobianFixationEigenvalue > 1);
    assert.ok(Math.abs(below.finalFreqAb - 0.5) < 1e-4, `Expected convergence to 0.5, got ${below.finalFreqAb}`);
    assert.ok(below.rohetInflationRatio > 1.0);

    const above = aod.solveTwoLocusPod({
      selectionCoeffS: 0.02,
      dominanceH: 0.05,
      recombinationRateR: 0.015,
      initialFreqAb: 0.65,
      generations: 4000,
    });
    assertDeepFrozenFiniteNoNegZero(above, 'podAbove');
    assert.equal(above.polymorphismPersists, false);
    assert.ok(above.jacobianPolymorphicEigenvalue > 1);
    assert.ok(above.jacobianFixationEigenvalue < 1);
    assert.ok(above.finalFreqAb > 0.999, `Expected collapse to fixation (>0.999), got ${above.finalFreqAb}`);
    assert.ok(above.finalHeterozygosity < 0.002);

    // Early fixation reports exact generationsSimulated (< requested 2000), plus h=0 & p0=0.5 edge cases
    const fastFix = aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.5, generations: 2000 });
    assertDeepFrozenFiniteNoNegZero(fastFix, 'fastFix');
    assert.ok(fastFix.generationsSimulated < 50, `Expected actual early-fixation count < 50, got ${fastFix.generationsSimulated}`);
    const pHalf = aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0, recombinationRateR: 0.005, initialFreqAb: 0.5, generations: 100 });
    assert.equal(pHalf.polymorphismPersists, true);
    assert.equal(pHalf.generationsSimulated, 100);
    assert.throws(() => aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: -0.001 }), RangeError);
    assert.throws(() => aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.004, initialFreqAb: 1.0 }), RangeError);
    assert.throws(() => aod.solveTwoLocusPod({ selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.004, generations: 12.5 }), RangeError);
  });
});

describe('v4.14.0 Balancing-Selection vs AOD/POD Falsifier Scorecard & CLI/MCP Dispatch', () => {
  it('separates low-recombination deleterious-rich AOD/POD artifact from high-recombination TSP balancing selection', async () => {
    const artifact = aod.scoreBalancingSelectionFalsifier({
      piRatio: 2.4,
      tajimasD: 2.2,
      recombinationCmPerMb: 0.12,
      deleteriousVariantDensityPerMb: 28,
      genomeMeanDeleteriousDensityPerMb: 10,
      rohetInflationRatio: 2.1,
      transSpeciesPolymorphism: false,
    });
    assertDeepFrozenFiniteNoNegZero(artifact, 'artifact');
    assert.equal(artifact.verdict, 'LIKELY_AOD_POD_ARTIFACT');
    assert.ok(artifact.aodPodArtifactScore > artifact.trueBalancingSupportScore);

    const trueBal = aod.scoreBalancingSelectionFalsifier({
      piRatio: 3.1,
      tajimasD: 2.6,
      recombinationCmPerMb: 2.8,
      deleteriousVariantDensityPerMb: 4,
      genomeMeanDeleteriousDensityPerMb: 10,
      rohetInflationRatio: 1.05,
      transSpeciesPolymorphism: true,
    });
    assertDeepFrozenFiniteNoNegZero(trueBal, 'trueBal');
    assert.equal(trueBal.verdict, 'CONSISTENT_WITH_TRUE_BALANCING_SELECTION');
    assert.ok(trueBal.trueBalancingSupportScore > trueBal.aodPodArtifactScore);

    // CLI & MCP dispatch via src/toolRegistryV5.ts (+0 bin/ LOC)
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(help.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);

    const cliInfo = await runCli(['associative-overdominance-falsifier', '--mode', 'info', '--json']);
    assert.equal(cliInfo.exitCode, 0);
    assert.equal(JSON.parse(cliInfo.stdout).guard.generalBgsAndIslandFstCarvedOut, true);

    const cliReg = await runCli([
      'associative-overdominance-falsifier', '--mode', 'regime',
      '--input-json', JSON.stringify({ recombinationRateR: 0.002, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.01, dominanceH: 0.05, effectiveSizeNe: 100, migrationRateM: 0.001 }),
      '--json',
    ]);
    assert.equal(cliReg.exitCode, 0);
    assert.equal(JSON.parse(cliReg.stdout).regime, 'AOD');

    const cliPod = await runCli([
      'associative-overdominance-falsifier', '--mode', 'pod',
      '--input-json', JSON.stringify({ selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.004 }),
      '--json',
    ]);
    assert.equal(cliPod.exitCode, 0);
    assert.equal(JSON.parse(cliPod.stdout).polymorphismPersists, true);

    const cliScore = await runCli([
      'associative-overdominance-falsifier', '--mode', 'scorecard',
      '--input-json', JSON.stringify({ piRatio: 2.4, tajimasD: 2.2, recombinationCmPerMb: 0.12, deleteriousVariantDensityPerMb: 28 }),
      '--json',
    ]);
    assert.equal(cliScore.exitCode, 0);

    const mcpRes = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'g25_associative_overdominance_falsifier', arguments: { mode: 'pod', selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.015 } },
    });
    assert.equal(mcpRes.result.isError, false);
    assert.equal(JSON.parse(mcpRes.result.content[0].text).polymorphismPersists, false);

    const mcpInfo = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'ohge_associative_overdominance_falsifier', arguments: { mode: 'info' } } });
    assert.equal(mcpInfo.result.isError, false);
    const mcpReg = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_associative_overdominance_falsifier', arguments: { mode: 'regime', recombinationRateR: 0.005, deleteriousMutationRateUd: 0.02, selectionCoeffS: 0.02, dominanceH: 0.5, effectiveSizeNe: 1000, migrationRateM: 0.001 } } });
    assert.equal(mcpReg.result.isError, false);
    const mcpSc = await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ohge_associative_overdominance_falsifier', arguments: { mode: 'scorecard', piRatio: 2.5, tajimasD: 2.0, recombinationCmPerMb: 0.2, deleteriousVariantDensityPerMb: 25 } } });
    assert.equal(mcpSc.result.isError, false);

    const badCli = await runCli(['associative-overdominance-falsifier', '--mode', 'bgs_bmap', '--json']);
    assert.equal(badCli.exitCode, 1);
    const mixed = aod.scoreBalancingSelectionFalsifier({ piRatio: 1.1, tajimasD: 0.4, recombinationCmPerMb: 1.0, deleteriousVariantDensityPerMb: 10 });
    assert.equal(mixed.verdict, 'INCONCLUSIVE_MIXED_SIGNAL');
    assert.throws(() => aod.scoreBalancingSelectionFalsifier({ piRatio: -1, tajimasD: 0, recombinationCmPerMb: 1, deleteriousVariantDensityPerMb: 5 }), RangeError);
    assert.throws(() => aod.scoreBalancingSelectionFalsifier({ piRatio: 1, tajimasD: 0, recombinationCmPerMb: 1, deleteriousVariantDensityPerMb: 5, transSpeciesPolymorphism: 'yes' }), RangeError);

    const cliProto = await runCli(['associative-overdominance-falsifier', '--mode', 'pod', '--input-json', '{"__proto__":{"bad":1}}', '--json']);
    assert.equal(cliProto.exitCode, 1);
    const badMcp = await handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ohge_associative_overdominance_falsifier', arguments: { mode: 'bgs_bmap' } } });
    assert.equal(badMcp.result.isError, true);
    const badMcpKey = await handleMcpMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_associative_overdominance_falsifier', arguments: { mode: 'pod', selectionCoeffS: 0.02, dominanceH: 0.05, recombinationRateR: 0.004, piRatio: 2.0 } } });
    assert.equal(badMcpKey.result.isError, true);
  });
});
