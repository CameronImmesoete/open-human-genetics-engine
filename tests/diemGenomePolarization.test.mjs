/**
 * Studio #45 Wave 1 (v4.12.0): Reference-Free EM Genome Polarization (diem)
 * & Exact Ancestral-Misidentification (epsilon) Unfolded-SFS Inversion Auditor
 * (`./diem-genome-polarization`, `./diemGenomePolarization`).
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
import * as diem from '../dist/diemGenomePolarization.js';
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

describe('v4.12.0 Architecture: 0 B Eager FLJS, <=420 LOC, G25-Free Closure, LicenseMeta, & Zero bin/ LOC Growth', () => {
  it('enforces <=420 LOC, 0 B FLJS, G25-free transitive closure, clean-room DOIs, v2.2 <=85KB, and bin/ ratchet', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.ok(pkg.exports['./diem-genome-polarization']?.import);
    assert.ok(pkg.exports['./diemGenomePolarization']?.types);

    const srcRaw = readFileSync(path.join(SRC_DIR, 'diemGenomePolarization.ts'), 'utf8');
    const loc = srcRaw.split(/\r?\n/).length;
    assert.ok(loc <= 420, `src/diemGenomePolarization.ts LOC (${loc}) > 420`);
    assert.doesNotMatch(srcRaw, /\b(?:node:|require\s*\(|process\.|Buffer\b|fetch\s*\(|document\.|window\.)/);

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('diemGenomePolarization'), false);
    assert.equal(indexJs.includes('toolRegistryV5'), false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'diemGenomePolarization.js'));
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!FORBIDDEN_G25_FILES.has(bn) && !bn.startsWith('shard'), `Reached forbidden G25 dep ${bn}`);
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((s, f) => s + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    const meta = licenseMeta.getDatasetLicenseMeta('diemGenomePolarization');
    licenseMeta.assertCommercialSafeLicenseMeta(meta);
    assert.ok(meta.primaryDois.includes('10.1093/g3journal/jkag140'));
    assert.ok(meta.primaryDois.includes('10.1093/molbev/msae070'));
    for (const doi of meta.primaryDois) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(doi.toLowerCase()), false);
    }

    assert.equal(diem.DIEM_POLARIZATION_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(diem.DIEM_POLARIZATION_GUARD.noG25Fabrication, true);
    assert.equal(diem.DIEM_POLARIZATION_GUARD.gammaDfeAndMkAlphaExcised, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600, `bin/ totalLoc (${ratchet.totalLoc}) exceeded 9600 ceiling`);
  });
});

describe('v4.12.0 Reference-Free EM Genome Polarization (diem): 100% Polarity Recovery & Pseudo-Haploid Sparsity', () => {
  it('recovers 100% exact marker polarity on randomly flipped 2-barrier admixed cohorts with monotonic EM ascent', () => {
    const rng = mulberry32(20260451);
    const trueHybrid = [0.02, 0.04, 0.06, 0.12, 0.25, 0.35, 0.5, 0.65, 0.78, 0.88, 0.94, 0.97, 0.98, 0.99];
    const N = trueHybrid.length;
    const L = 80;
    const trueFlips = Array.from({ length: L }, () => (rng() < 0.5 ? 1 : 0));

    const genotypes = Array.from({ length: N }, (_, i) => {
      const h = trueHybrid[i];
      return Array.from({ length: L }, (__, j) => {
        const a1 = rng() < h ? 1 : 0;
        const a2 = rng() < h ? 1 : 0;
        const unflipped = a1 + a2;
        return trueFlips[j] === 1 ? 2 - unflipped : unflipped;
      });
    });
    const snapshotBefore = JSON.stringify(genotypes);

    const res = diem.polarizeGenomeDiem({
      genotypes,
      individualIds: trueHybrid.map((_, i) => `sample_${i}`),
      anchorIndividualId: 'sample_0',
      alphaPrior: 0.5,
    });

    assert.equal(JSON.stringify(genotypes), snapshotBefore, 'Must not mutate caller genotypes');
    assertDeepFrozenFiniteNoNegZero(res, 'polarizeGenomeDiem');
    assert.equal(res.converged, true);
    assert.ok(res.iterations >= 1 && res.iterations <= 200);
    assert.equal(res.anchorIndividualId, 'sample_0');

    // Strictly non-decreasing EM log-posterior at every iteration
    for (let t = 1; t < res.logLikelihoodTrace.length; t++) {
      assert.ok(
        res.logLikelihoodTrace[t] >= res.logLikelihoodTrace[t - 1] - 1e-12,
        `EM log-likelihood decreased at iter ${t}: ${res.logLikelihoodTrace[t]} < ${res.logLikelihoodTrace[t - 1]}`,
      );
    }

    // 100% exact marker polarity recovery (modulo canonical anchor)
    let exactMatches = 0;
    for (let j = 0; j < L; j++) {
      if (res.markers[j].polarity === trueFlips[j]) exactMatches += 1;
      assert.ok(res.markers[j].support >= 0);
    }
    assert.equal(exactMatches, L, `Expected 100% polarity recovery (${L}/${L}), got ${exactMatches}/${L}`);

    // Sorted hybrid indices preserve the 2-barrier cline and canonical anchor <= 0.5
    const anchorInd = res.individuals.find(x => x.individualId === 'sample_0');
    assert.ok(anchorInd && anchorInd.hybridIndex <= 0.5);
    for (let i = 1; i < res.individuals.length; i++) {
      assert.ok(res.individuals[i].hybridIndex >= res.individuals[i - 1].hybridIndex);
    }
    assert.ok(res.individuals[0].hybridIndex < 0.2);
    assert.ok(res.individuals[N - 1].hybridIndex > 0.8);
    assert.equal(res.paintingTracks.length, N);
    assert.equal(res.paintingTracks[0].dosages.length, L);
  });

  it('handles sparse pseudo-haploid aDNA matrices (ploidy=1, 40% missingness) cleanly with zero NaN/-Infinity', () => {
    const rng = mulberry32(4500199);
    const trueH = [0.05, 0.08, 0.15, 0.3, 0.7, 0.85, 0.92, 0.96];
    const N = trueH.length;
    const L = 60;
    const flips = Array.from({ length: L }, () => (rng() < 0.5 ? 1 : 0));
    const ploidy = Array.from({ length: N }, () => 1);
    const genotypes = Array.from({ length: N }, (_, i) =>
      Array.from({ length: L }, (__, j) => {
        if (rng() < 0.4) return null;
        const call = rng() < trueH[i] ? 2 : 0;
        return flips[j] === 1 ? 2 - call : call;
      }),
    );

    const res = diem.polarizeGenomeDiem({ genotypes, ploidy, alphaPrior: 0.5 });
    assertDeepFrozenFiniteNoNegZero(res, 'pseudoHaploidDiem');
    assert.equal(res.converged, true);
    for (let t = 1; t < res.logLikelihoodTrace.length; t++) {
      assert.ok(res.logLikelihoodTrace[t] >= res.logLikelihoodTrace[t - 1] - 1e-12);
    }
    for (const ind of res.individuals) {
      assert.equal(ind.ploidy, 1);
      assert.ok(ind.hybridIndex > 0 && ind.hybridIndex < 1);
    }

    // Fail-closed: heterozygote call (1) on ploidy=1 individual must throw RangeError
    const badHaploid = genotypes.map(r => [...r]);
    badHaploid[0][0] = 1;
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: badHaploid, ploidy }), RangeError);
  });

  it('enforces DoS caps and malformed input rejection fail-closed', () => {
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2]] }), RangeError); // N < 2
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0], [2]] }), RangeError); // L < 2
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 3]] }), RangeError); // invalid allele 3
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 0]], alphaPrior: 0 }), RangeError);
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 0]], alphaPrior: 1e-16 }), RangeError);
    // Small valid alphaPrior=1e-6 on large/monomorphic matrices stays strictly finite (zero NaN/-Infinity)
    const tinyAlpha = diem.polarizeGenomeDiem({ genotypes: [Array(200).fill(0), Array(200).fill(2)], alphaPrior: 1e-6 });
    assertDeepFrozenFiniteNoNegZero(tinyAlpha, 'tinyAlpha');
    const monoTiny = diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 2], [2, 2]], alphaPrior: 1e-6 });
    assertDeepFrozenFiniteNoNegZero(monoTiny, 'monoTiny');
    // Explicit sign-flip invariance: unflipped vs arbitrary marker-flipped matrix produce identical hybrid indices & LL
    const baseMat = [[0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [2, 2, 1, 2, 2, 2], [2, 2, 2, 2, 2, 2]];
    const flippedMat = baseMat.map(row => row.map((v, j) => (j % 2 === 1 ? 2 - v : v)));
    const rBase = diem.polarizeGenomeDiem({ genotypes: baseMat });
    const rFlip = diem.polarizeGenomeDiem({ genotypes: flippedMat });
    assert.ok(Math.abs(rBase.finalLogLikelihood - rFlip.finalLogLikelihood) < 1e-12);
    for (let i = 0; i < 4; i++) assert.ok(Math.abs(rBase.individuals[i].hybridIndex - rFlip.individuals[i].hybridIndex) < 1e-12);
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 0]], maxIter: 201 }), RangeError);
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 0]], tol: 1e-15 }), RangeError);
    assert.throws(() => diem.polarizeGenomeDiem({ genotypes: [[0, 2], [2, 0]], anchorIndividualId: 'missing' }), RangeError);
  });
});

describe('v4.12.0 Exact Ancestral-Misidentification (epsilon) Unfolded-SFS Linear Matrix Inversion', () => {
  it('inverts M(eps) to < 1e-10 for eps in [0, 0.25) and flags illConditionedWarning at eps >= 0.25', () => {
    const sfsTrue = [420, 210, 140, 105, 84, 70, 60, 52, 46]; // n=10 (9 derived bins)
    for (const eps of [0, 0.02, 0.08, 0.15, 0.24]) {
      const fwd = diem.applyAncestralMisidentification({ sfsTrue, epsilon: eps });
      assertDeepFrozenFiniteNoNegZero(fwd, `fwd_${eps}`);
      const inv = diem.invertMisidentifiedSfs({ sfsObserved: fwd.sfsObserved, epsilon: eps });
      assertDeepFrozenFiniteNoNegZero(inv, `inv_${eps}`);
      assert.equal(inv.illConditionedWarning, false);
      assert.ok(Math.abs(inv.conditionNumber - 1 / (1 - 2 * eps)) < 1e-12);
      for (let i = 0; i < sfsTrue.length; i++) {
        assert.ok(Math.abs(inv.sfsTrueRaw[i] - sfsTrue[i]) < 1e-10, `Bin ${i} mismatch at eps=${eps}`);
        assert.ok(Math.abs(inv.sfsTrueNonNegative[i] - sfsTrue[i]) < 1e-10);
      }
      if (eps > 0) {
        assert.ok(inv.highFreqTailFalsePositiveFraction > 0 && inv.highFreqTailFalsePositiveFraction < 1);
      }
    }

    // Exact highFreqTailFalsePositiveFraction: uniform SFS at eps=0.20 -> exact 0.20; neutral 1/i at eps=0.10 -> exact 63.0/151.2
    const unifFwd = diem.applyAncestralMisidentification({ sfsTrue: [100, 100, 100, 100, 100], epsilon: 0.20 });
    const unifInv = diem.invertMisidentifiedSfs({ sfsObserved: unifFwd.sfsObserved, epsilon: 0.20 });
    assert.ok(Math.abs(unifInv.highFreqTailFalsePositiveFraction - 0.20) < 1e-12);
    const neutFwd = diem.applyAncestralMisidentification({ sfsTrue, epsilon: 0.10 });
    const neutInv = diem.invertMisidentifiedSfs({ sfsObserved: neutFwd.sfsObserved, epsilon: 0.10 });
    assert.ok(Math.abs(neutInv.highFreqTailFalsePositiveFraction - 63.0 / 151.2) < 1e-12);

    // Exact eps = 0.25 warning threshold (kappa = 2.0, illConditionedWarning = true)
    const eps25Fwd = diem.applyAncestralMisidentification({ sfsTrue, epsilon: 0.25 });
    const eps25Inv = diem.invertMisidentifiedSfs({ sfsObserved: eps25Fwd.sfsObserved, epsilon: 0.25 });
    assert.equal(eps25Inv.illConditionedWarning, true);
    assert.ok(Math.abs(eps25Inv.conditionNumber - 2.0) < 1e-12);

    // Noisy high-epsilon SFS (eps = 0.30) triggers illConditionedWarning + non-negative mass-conserving projection
    const noisyObs = [500, 180, 90, 60, 50, 40, 30, 10, 5];
    const noisyInv = diem.invertMisidentifiedSfs({ sfsObserved: noisyObs, epsilon: 0.30 });
    assertDeepFrozenFiniteNoNegZero(noisyInv, 'noisyInv');
    assert.equal(noisyInv.illConditionedWarning, true);
    assert.ok(noisyInv.negativeBinCount >= 1);
    assert.ok(Math.abs(noisyInv.conditionNumber - 2.5) < 1e-12);
    for (const v of noisyInv.sfsTrueNonNegative) assert.ok(v >= 0);
    const sumObs = noisyObs.reduce((a, b) => a + b, 0);
    const sumNn = noisyInv.sfsTrueNonNegative.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sumNn - sumObs) < 1e-9);

    // Fail-closed bounds
    assert.throws(() => diem.invertMisidentifiedSfs({ sfsObserved: [10, 5], epsilon: 0.5 }), RangeError);
    assert.throws(() => diem.invertMisidentifiedSfs({ sfsObserved: [10, 5], epsilon: -0.01 }), RangeError);
    assert.throws(() => diem.invertMisidentifiedSfs({ sfsObserved: [10, -1], epsilon: 0.05 }), RangeError);
    assert.throws(() => diem.invertMisidentifiedSfs({ sfsObserved: [10], epsilon: 0.05 }), RangeError);
  });
});

describe('v4.12.0 CLI & STDIO MCP Dispatch via src/toolRegistryV5.ts (+0 bin/ LOC)', () => {
  it('executes CLI diem-genome-polarization and MCP ohge_diem_genome_polarization + g25_* alias cleanly', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(help.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);

    const cliInfo = await runCli(['diem-genome-polarization', '--mode', 'info', '--json']);
    assert.equal(cliInfo.exitCode, 0);
    assert.equal(JSON.parse(cliInfo.stdout).guard.gammaDfeAndMkAlphaExcised, true);

    const cliSfs = await runCli([
      'diem-genome-polarization', '--mode', 'sfs-invert',
      '--input-json', JSON.stringify({ sfsObserved: [400, 200, 100, 80], epsilon: 0.1 }),
      '--json',
    ]);
    assert.equal(cliSfs.exitCode, 0);
    assert.ok(Math.abs(JSON.parse(cliSfs.stdout).conditionNumber - 1.25) < 1e-12);

    const mcpRes = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'g25_diem_genome_polarization',
        arguments: { mode: 'polarize', genotypes: [[0, 2, 0, 2], [0, 2, 0, 2], [2, 0, 2, 0], [2, 0, 2, 0]] },
      },
    });
    assert.equal(mcpRes.result.isError, false);
    const mcpPayload = JSON.parse(mcpRes.result.content[0].text);
    assert.equal(mcpPayload.converged, true);
    assert.equal(mcpPayload.markers.length, 4);

    const cliPol = await runCli([
      'diem-genome-polarization', '--mode', 'polarize',
      '--input-json', JSON.stringify({ genotypes: [[0, 2, 0, 2], [0, 2, 0, 2], [2, 0, 2, 0], [2, 0, 2, 0]] }),
      '--json',
    ]);
    assert.equal(cliPol.exitCode, 0);
    const cliFwd = await runCli([
      'diem-genome-polarization', '--mode', 'sfs-forward',
      '--input-json', JSON.stringify({ sfsTrue: [100, 50, 25, 10], epsilon: 0.1 }),
      '--json',
    ]);
    assert.equal(cliFwd.exitCode, 0);
    const mcpInfo = await handleMcpMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'ohge_diem_genome_polarization', arguments: { mode: 'info' } } });
    assert.equal(mcpInfo.result.isError, false);
    const mcpFwd = await handleMcpMessage({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'ohge_diem_genome_polarization', arguments: { mode: 'sfs_forward', sfsTrue: [100, 50, 25], epsilon: 0.1 } } });
    assert.equal(mcpFwd.result.isError, false);
    const mcpInv = await handleMcpMessage({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'ohge_diem_genome_polarization', arguments: { mode: 'sfs_invert', sfsObserved: [91, 50, 34], epsilon: 0.1 } } });
    assert.equal(mcpInv.result.isError, false);

    // Fail-closed unknown mode & prototype pollution on both CLI and MCP
    const badCliMode = await runCli(['diem-genome-polarization', '--mode', 'bogus', '--json']);
    assert.equal(badCliMode.exitCode, 1);
    assert.match(JSON.parse(badCliMode.stderr).error, /Invalid mode "bogus"/);
    const cliProto = await runCli(['diem-genome-polarization', '--mode', 'sfs-invert', '--input-json', '{"__proto__":{"bad":1}}', '--json']);
    assert.equal(cliProto.exitCode, 1);
    assert.match(cliProto.stderr, /Forbidden key/);
    const badMcp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'ohge_diem_genome_polarization', arguments: { mode: 'gamma_dfe' } },
    });
    assert.equal(badMcp.result.isError, true);
    const mcpProto = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'ohge_diem_genome_polarization', arguments: JSON.parse('{"mode":"info","__proto__":{"bad":1}}') },
    });
    assert.equal(mcpProto.result.isError, true);
  });
});
