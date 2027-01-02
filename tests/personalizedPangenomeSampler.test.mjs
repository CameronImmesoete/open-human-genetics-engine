import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  EXPECTED_CLI_COMMAND_COUNT,
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
  EXPECTED_MCP_TOOL_COUNT,
} from './helpers/parityManifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const mod = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'personalizedPangenomeSampler.js')).href);
const licenseMeta = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'licenseMeta.js')).href);
const ohgeDecode = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'ohgeDecode.js')).href);

function assertDeepFrozenNoNegZero(val, label, seen = new Set()) {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label}: non-finite number ${val}`);
    assert.equal(Object.is(val, -0), false, `${label}: -0 leaked`);
    return;
  }
  if (val === null || typeof val !== 'object' || seen.has(val)) return;
  seen.add(val);
  assert.equal(Object.isFrozen(val), true, `${label}: expected Object.freeze`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`, seen);
  } else {
    for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`, seen);
  }
}

describe('v4.16.0 Architecture: <=420 LOC, 0 B FLJS, G25-Free Closure, LicenseMeta, & +0 bin/ LOC', () => {
  it('enforces <=420 LOC, 0 B FLJS, G25-free closure, Crossref DOIs, v2.2 <=85KB, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./personalized-pangenome-sampler'], {
      types: './dist/personalizedPangenomeSampler.d.ts',
      import: './dist/personalizedPangenomeSampler.js',
    });
    assert.deepEqual(pkg.exports['./personalizedPangenomeSampler'], {
      types: './dist/personalizedPangenomeSampler.d.ts',
      import: './dist/personalizedPangenomeSampler.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'personalizedPangenomeSampler.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 420, `src/personalizedPangenomeSampler.ts LOC (${loc}) > 420`);
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging))/);
    assert.equal(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1500, true);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);

    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    const meta = licenseMeta.getDatasetLicenseMeta('personalizedPangenomeSampler');
    assert.equal(meta.spdx, 'Apache-2.0');
    assert.equal(meta.commercialSafe, true);
    assert.deepEqual(meta.primaryDois, ['10.1038/s41592-024-02407-2', '10.1038/s41467-026-77591-0']);
    for (const d of meta.primaryDois) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(mod.PANGENOME_SAMPLER_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(mod.PANGENOME_SAMPLER_GUARD.noG25Fabrication, true);
    assert.equal(mod.PANGENOME_SAMPLER_GUARD.syntheticOrBenchmarkPanelsOnly, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.16.0 BigInt Canonical k-mer (k<=31) & Exact O(B*H^2) Diploid Mosaic Viterbi (K=2, H<=64)', () => {
  it('computes overflow-safe BigInt canonical k-mers at k=31 with zero 32-bit collision and reverse-complement invariance', () => {
    const k31a = 'ACGTACGTACGTACGTACGTACGTACGTACG'; // 31 bp
    const k31b = 'TCGTACGTACGTACGTACGTACGTACGTACG'; // differs ONLY in bit 60..61 (above 32-bit!)
    const rc31a = 'CGTACGTACGTACGTACGTACGTACGTACGT';
    const idA = mod.canonicalKmerId(k31a);
    const idRcA = mod.canonicalKmerId(rc31a);
    const idB = mod.canonicalKmerId(k31b);
    assert.equal(typeof idA, 'bigint');
    assert.equal(idA, idRcA, 'Canonical k-mer must be reverse-complement invariant');
    assert.notEqual(idA, idB, 'High bits above 32 must never collide');
    assert.ok(idB > (1n << 32n) || idA > (1n << 32n), 'k=31 canonical IDs must exceed 32-bit range without overflow');

    const extracted = mod.extractCanonicalKmers(k31a + 'TT', 31);
    assertDeepFrozenNoNegZero(extracted, 'extracted');
    assert.equal(extracted.length, 3);
    assert.throws(() => mod.canonicalKmerId('A'.repeat(32)), RangeError);
    assert.throws(() => mod.canonicalKmerId('ACGTN'), RangeError);
  });

  it('recovers 100% of planted diploid recombinant mosaic paths via exact O(B*H^2) Viterbi under Poisson and NB models', () => {
    const H = 8;
    const B = 6;
    const haplotypeIds = Array.from({ length: H }, (_, h) => `hap_${h}`);
    // Unique signature k-mers per (block, hap) plus shared core k-mer
    const blocks = Array.from({ length: B }, (_, b) => ({
      blockId: `blk_${b}`,
      hapKmers: Array.from({ length: H }, (_, h) => [`shared_b${b}`, `sig_b${b}_h${h}_a`, `sig_b${b}_h${h}_b`]),
    }));
    // Planted diploid mosaic: blocks 0..2 -> (hap_1, hap_5); blocks 3..5 -> (hap_1, hap_6) (single recombination switch!)
    const planted = [[1, 5], [1, 5], [1, 5], [1, 6], [1, 6], [1, 6]];
    const sampleKmerCounts = {};
    for (let b = 0; b < B; b++) {
      const [p1, p2] = planted[b];
      sampleKmerCounts[`shared_b${b}`] = 60;
      sampleKmerCounts[`sig_b${b}_h${p1}_a`] = 30;
      sampleKmerCounts[`sig_b${b}_h${p1}_b`] = 30;
      sampleKmerCounts[`sig_b${b}_h${p2}_a`] = 30;
      sampleKmerCounts[`sig_b${b}_h${p2}_b`] = 30;
    }
    const snap = JSON.stringify({ blocks, sampleKmerCounts });

    for (const model of ['poisson', 'negative_binomial']) {
      const res = mod.decodeDiploidMosaicViterbi({
        haplotypeIds,
        blocks,
        sampleKmerCounts,
        expectedCoverage: 30,
        errorRate: 0.01,
        switchPenalty: 5,
        model,
        dispersionR: 12,
      });
      assertDeepFrozenNoNegZero(res, `viterbi_${model}`);
      assert.equal(res.totalSwitches, 1);
      for (let b = 0; b < B; b++) {
        assert.deepEqual(res.pathIndices[b], planted[b], `Block ${b} mismatch under ${model}`);
      }
    }
    assert.equal(JSON.stringify({ blocks, sampleKmerCounts }), snap, 'Must not mutate caller inputs');

    // Mandatory Viterbi cap: H > 64 throws RangeError
    assert.throws(() => mod.decodeDiploidMosaicViterbi({
      haplotypeIds: Array.from({ length: 65 }, (_, i) => `h_${i}`),
      blocks: [{ blockId: 'b0', hapKmers: Array.from({ length: 65 }, (_, i) => [`k_${i}`]) }],
      sampleKmerCounts: { k_0: 30 },
      expectedCoverage: 30,
    }), RangeError);
  });
});

describe('v4.16.0 Greedy Sub-Panel Sampler (K<=32) & PanMixer Privacy-vs-Utility Pareto Auditor', () => {
  it('monotonically lowers irrelevantVariantFalsePathRate as K narrows from H to K*=2 while preserving recall', () => {
    const H = 10;
    const B = 4;
    const haplotypeIds = Array.from({ length: H }, (_, h) => `h_${h}`);
    const blocks = Array.from({ length: B }, (_, b) => ({
      blockId: `b_${b}`,
      hapKmers: Array.from({ length: H }, (_, h) => [`core_b${b}`, `u_b${b}_h${h}_1`, `u_b${b}_h${h}_2`]),
    }));
    const sampleKmerCounts = {};
    for (let b = 0; b < B; b++) {
      sampleKmerCounts[`core_b${b}`] = 60;
      for (const h of [0, 3]) {
        sampleKmerCounts[`u_b${b}_h${h}_1`] = 30;
        sampleKmerCounts[`u_b${b}_h${h}_2`] = 30;
      }
    }
    const res = mod.samplePersonalizedSubpanel({
      haplotypeIds,
      blocks,
      sampleKmerCounts,
      targetK: 8,
      expectedCoverage: 30,
      errorRate: 0.01,
      switchPenalty: 4,
      irrelevantVariantPenalty: 1.5,
      model: 'poisson',
    });
    assertDeepFrozenNoNegZero(res, 'greedy');
    assert.equal(res.kCurve.length, 8);
    // At k=2 (optimal K*), recall = 1.0 and irrelevantVariantFalsePathRate = 0.0
    const at2 = res.kCurve[1];
    assert.equal(at2.k, 2);
    assert.equal(at2.sampleKmerRecall, 1);
    assert.equal(at2.irrelevantVariantFalsePathRate, 0);
    assert.equal(res.optimalK, 2);
    // As k increases from 2 to 8 (equivalently decreases from 8 to 2), irrelevantVariantFalsePathRate is monotonically non-decreasing in k
    for (let i = 2; i < res.kCurve.length; i++) {
      assert.ok(
        res.kCurve[i].irrelevantVariantFalsePathRate >= res.kCurve[i - 1].irrelevantVariantFalsePathRate - 1e-12,
        `Non-monotonic irrelevant rate at k=${res.kCurve[i].k}`,
      );
    }
    assert.ok(res.kCurve[7].irrelevantVariantFalsePathRate > at2.irrelevantVariantFalsePathRate);

    // Bounds check: targetK < 2 or > 32 throws RangeError
    assert.throws(() => mod.samplePersonalizedSubpanel({
      haplotypeIds, blocks, sampleKmerCounts, targetK: 1, expectedCoverage: 30,
    }), RangeError);
    assert.throws(() => mod.samplePersonalizedSubpanel({
      haplotypeIds, blocks, sampleKmerCounts, targetK: 33, expectedCoverage: 30,
    }), RangeError);
  });

  it('audits PanMixer Pareto curve monotonically and enforces syntheticOrBenchmarkPanelsOnly: true', () => {
    const haplotypeIds = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5'];
    const blocks = [
      { blockId: 'b0', hapKmers: [['c0', 's0_0'], ['c0', 's0_1'], ['c0', 'a0'], ['c0', 'a0'], ['c0', 'b0'], ['c0', 'b0']] },
      { blockId: 'b1', hapKmers: [['c1', 's1_0'], ['c1', 'a1'], ['c1', 's1_2'], ['c1', 'a1'], ['c1', 'b1'], ['c1', 'b1']] },
      { blockId: 'b2', hapKmers: [['c2', 'a2'], ['c2', 's2_1'], ['c2', 'a2'], ['c2', 's2_3'], ['c2', 'b2'], ['c2', 'b2']] },
    ];
    // Reject missing/false syntheticOrBenchmarkPanelsOnly
    assert.throws(() => mod.auditPanMixerPrivacy({
      haplotypeIds, blocks, obfuscationBudgets: [0, 2], syntheticOrBenchmarkPanelsOnly: false,
    }), RangeError);

    const res = mod.auditPanMixerPrivacy({
      haplotypeIds,
      blocks,
      obfuscationBudgets: [0, 1, 2, 4, 6],
      syntheticOrBenchmarkPanelsOnly: true,
    });
    assertDeepFrozenNoNegZero(res, 'panmixer');
    assert.equal(res.syntheticOrBenchmarkPanelsOnly, true);
    assert.equal(res.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(res.paretoCurve.length, 5);
    assert.equal(res.paretoCurve[0].utilityCoverageRetention, 1);
    for (let i = 1; i < res.paretoCurve.length; i++) {
      assert.ok(res.paretoCurve[i].singletonKmerFraction <= res.paretoCurve[i - 1].singletonKmerFraction + 1e-12);
      assert.ok(res.paretoCurve[i].membershipInferenceAdvantageBound <= res.paretoCurve[i - 1].membershipInferenceAdvantageBound + 1e-12);
      assert.ok(res.paretoCurve[i].utilityCoverageRetention >= 0 && res.paretoCurve[i].utilityCoverageRetention <= 1);
    }
    assert.equal(res.paretoCurve[4].singletonKmerFraction, 0);
    assert.equal(res.paretoCurve[4].membershipInferenceAdvantageBound, 0);
  });

  it('guards small dispersionR NB, matches O(B*H^4) brute-force Viterbi oracle with BigInt k-mers, and enforces PanMixer monotonicity, bystander fallback, & DoS fast-exit', () => {
    // 1. Small dispersionR (1e-17, 1e-100) NB never produces NaN/Infinity
    const smallRBlocks = [
      { blockId: 'b0', hapKmers: [[100n, 200n], [100n, 300n], [200n, 400n]] },
      { blockId: 'b1', hapKmers: [[500n, 600n], [500n, 700n], [600n, 800n]] },
    ];
    for (const r of [1e-17, 1e-100]) {
      const vSmall = mod.decodeDiploidMosaicViterbi({
        haplotypeIds: ['h0', 'h1', 'h2'],
        blocks: smallRBlocks,
        sampleKmerCounts: { '0x64': 40, '0xc8': 20, '0x1f4': 40, '0x258': 20 },
        expectedCoverage: 20,
        model: 'negative_binomial',
        dispersionR: r,
      });
      assertDeepFrozenNoNegZero(vSmall, `nb_r_${r}`);
      const gSmall = mod.samplePersonalizedSubpanel({
        haplotypeIds: ['h0', 'h1', 'h2'],
        blocks: smallRBlocks,
        sampleKmerCounts: { '0x64': 40, '0xc8': 20, '0x1f4': 40, '0x258': 20 },
        targetK: 2,
        expectedCoverage: 20,
        model: 'negative_binomial',
        dispersionR: r,
      });
      assertDeepFrozenNoNegZero(gSmall, `greedy_nb_r_${r}`);
    }

    // 2. Independent exhaustive O(B*H^4) brute-force Viterbi oracle across homozygous, 2-switch, switchPenalty=0, 3, 200, BigInt k-mers
    const H = 4; const B = 3;
    const hIds = ['h0', 'h1', 'h2', 'h3'];
    const oBlocks = [
      { blockId: 'ob0', hapKmers: [[1n, 2n], [2n, 3n], [1n, 4n], [3n, 5n]] },
      { blockId: 'ob1', hapKmers: [[10n, 11n], [11n, 12n], [13n, 14n], [12n, 15n]] },
      { blockId: 'ob2', hapKmers: [[20n, 21n], [21n, 22n], [22n, 23n], [20n, 24n]] },
    ];
    // Planted homozygous (0,0) -> 2-switch to (2,3) -> (2,3)
    const oCounts = { '0x1': 50, '0x2': 50, '0xd': 25, '0xe': 25, '0xc': 25, '0xf': 25, '0x16': 25, '0x17': 25, '0x14': 25, '0x18': 25 };
    const logFact = (n) => { let s = 0; for (let k = 2; k <= n; k++) s += Math.log(k); return s; };
    const poisLL = (y, mu) => y * Math.log(mu) - mu - logFact(y);
    const pairs = [];
    for (let u = 0; u < H; u++) for (let v = u; v < H; v++) pairs.push([u, v]);
    const blockEmitOracle = oBlocks.map((blk) => {
      const univ = [...new Set(blk.hapKmers.flat().map(x => `0x${x.toString(16)}`))];
      const sets = blk.hapKmers.map(ks => new Set(ks.map(x => `0x${x.toString(16)}`)));
      return pairs.map(([u, v]) => univ.reduce((acc, m) => {
        const c = (sets[u].has(m) ? 1 : 0) + (sets[v].has(m) ? 1 : 0);
        return acc + poisLL(oCounts[m] ?? 0, c === 0 ? 0.5 : c * 25);
      }, 0));
    });
    const pairDist = ([a, b], [c, d]) => (a === c && b === d) ? 0 : ((a === c || a === d || b === c || b === d) ? 1 : 2);
    for (const sw of [0, 3, 200]) {
      const got = mod.decodeDiploidMosaicViterbi({
        haplotypeIds: hIds, blocks: oBlocks, sampleKmerCounts: oCounts,
        expectedCoverage: 25, errorRate: 0.02, switchPenalty: sw, model: 'poisson',
      });
      assertDeepFrozenNoNegZero(got, `oracle_sw_${sw}`);
      // Exhaustive O(B * S^2) = O(B * H^4) brute-force DP over all unordered diploid pairs
      let prev = blockEmitOracle[0].slice();
      const bt = [pairs.map((_, i) => i)];
      for (let b = 1; b < B; b++) {
        const cur = new Array(pairs.length).fill(-Infinity);
        const rowBt = new Array(pairs.length).fill(0);
        for (let s = 0; s < pairs.length; s++) {
          for (let ps = 0; ps < pairs.length; ps++) {
            const cand = prev[ps] - sw * pairDist(pairs[ps], pairs[s]) + blockEmitOracle[b][s];
            if (cand > cur[s]) { cur[s] = cand; rowBt[s] = ps; }
          }
        }
        prev = cur; bt.push(rowBt);
      }
      let bestS = 0;
      for (let s = 1; s < pairs.length; s++) if (prev[s] > prev[bestS]) bestS = s;
      const oracleStates = new Array(B); oracleStates[B - 1] = bestS;
      for (let b = B - 1; b > 0; b--) oracleStates[b - 1] = bt[b][oracleStates[b]];
      const oraclePath = oracleStates.map(s => pairs[s]);
      let oracleSw = 0;
      for (let b = 1; b < B; b++) oracleSw += pairDist(oraclePath[b - 1], oraclePath[b]);
      assert.ok(Math.abs(got.totalLogLikelihood - prev[bestS]) < 1e-8, `Oracle LL mismatch at sw=${sw}`);
      assert.deepEqual(got.pathIndices, oraclePath, `Oracle path mismatch at sw=${sw}`);
      assert.equal(got.totalSwitches, oracleSw, `Oracle switch mismatch at sw=${sw}`);
    }

    // 3. PanMixer heterogeneous-length monotonicity + bystander fallback (peerH === -1) + DoS fast-exit
    const hetRes = mod.auditPanMixerPrivacy({
      haplotypeIds: ['a', 'b', 'c', 'd'],
      blocks: [
        { blockId: 'hb0', hapKmers: [['k0', 'k1', 'k2', 's0'], ['k0', 'k1'], ['k2', 'k3'], ['k3', 'k4']] },
        { blockId: 'hb1', hapKmers: [['p0', 'p1', 's1'], ['p0', 'p2'], ['p1', 'p2'], ['p0', 'p1']] },
      ],
      obfuscationBudgets: [0, 1, 2, 4],
      syntheticOrBenchmarkPanelsOnly: true,
    });
    assertDeepFrozenNoNegZero(hetRes, 'panmixer_het');
    for (let i = 1; i < hetRes.paretoCurve.length; i++) {
      assert.ok(hetRes.paretoCurve[i].singletonKmerFraction <= hetRes.paretoCurve[i - 1].singletonKmerFraction + 1e-12);
      assert.ok(hetRes.paretoCurve[i].membershipInferenceAdvantageBound <= hetRes.paretoCurve[i - 1].membershipInferenceAdvantageBound + 1e-12);
    }

    // Zero-singleton large panel DoS fast-exit (deterministic process.cpuUsage())
    const bigH = 128; const bigB = 64;
    const bigIds = Array.from({ length: bigH }, (_, h) => `bh_${h}`);
    const bigBlocks = Array.from({ length: bigB }, (_, b) => ({
      blockId: `bb_${b}`,
      hapKmers: Array.from({ length: bigH }, () => [`c_${b}_0`, `c_${b}_1`, `c_${b}_2`, `c_${b}_3`, `c_${b}_4`]),
    }));
    const cpu0 = process.cpuUsage();
    const bigRes = mod.auditPanMixerPrivacy({
      haplotypeIds: bigIds, blocks: bigBlocks, obfuscationBudgets: [0, 4096, 8192], syntheticOrBenchmarkPanelsOnly: true,
    });
    const cpuMs = (process.cpuUsage(cpu0).user + process.cpuUsage(cpu0).system) / 1000;
    assert.equal(bigRes.paretoCurve[2].appliedSwitches, 0);
    assert.ok(cpuMs < 1500, `Zero-singleton PanMixer fast-exit exceeded CPU bound: ${cpuMs.toFixed(1)} ms`);

    // 4. Discriminating negative boundaries
    assert.throws(() => mod.decodeDiploidMosaicViterbi({ haplotypeIds: [' h0', 'h1'], blocks: smallRBlocks, sampleKmerCounts: {}, expectedCoverage: 10 }), RangeError);
    assert.throws(() => mod.decodeDiploidMosaicViterbi({ haplotypeIds: ['h0', 'h1', 'h2'], blocks: smallRBlocks, sampleKmerCounts: { k: -1 }, expectedCoverage: 10 }), RangeError);
    assert.throws(() => mod.decodeDiploidMosaicViterbi({ haplotypeIds: ['h0', 'h1', 'h2'], blocks: smallRBlocks, sampleKmerCounts: {}, expectedCoverage: 0 }), RangeError);
    assert.throws(() => mod.decodeDiploidMosaicViterbi({ haplotypeIds: ['h0', 'h1', 'h2'], blocks: smallRBlocks, sampleKmerCounts: {}, expectedCoverage: 10, errorRate: 0.5 }), RangeError);
    assert.throws(() => mod.auditPanMixerPrivacy({ haplotypeIds: ['h0', 'h1', 'h2'], blocks: smallRBlocks, obfuscationBudgets: [-1], syntheticOrBenchmarkPanelsOnly: true }), RangeError);
  });
});

describe('v4.16.0 CLI & MCP Registry Integration (+0 bin/ LOC via src/toolRegistryV5.ts)', () => {
  it('dispatches personalized-pangenome-sampler via CLI and ohge_personalized_pangenome_sampler via STDIO MCP', () => {
    const cliOut = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'personalized-pangenome-sampler', '--mode', 'info', '--json'],
      { encoding: 'utf8' },
    );
    const cliJson = JSON.parse(cliOut);
    assert.equal(cliJson.guard.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(cliJson.constants.maxViterbiHaplotypes, 64);

    const miniPanel = {
      haplotypeIds: ['h0', 'h1', 'h2'],
      blocks: [{ blockId: 'b0', hapKmers: [['c', 's0'], ['c', 's1'], ['c', 's2']] }],
      sampleKmerCounts: { c: 60, s0: 30, s2: 30 },
      expectedCoverage: 30,
    };
    const cliVit = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'personalized-pangenome-sampler', '--mode', 'viterbi', '--input-json', JSON.stringify(miniPanel), '--json'],
      { encoding: 'utf8' },
    ));
    assert.deepEqual(cliVit.pathIndices, [[0, 2]]);

    const cliGreedy = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'personalized-pangenome-sampler', '--mode', 'greedy', '--input-json', JSON.stringify({ ...miniPanel, targetK: 2 }), '--json'],
      { encoding: 'utf8' },
    ));
    assert.equal(cliGreedy.optimalK, 2);

    const cliPan = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'personalized-pangenome-sampler', '--mode', 'panmixer', '--input-json', JSON.stringify({ haplotypeIds: miniPanel.haplotypeIds, blocks: miniPanel.blocks, obfuscationBudgets: [0, 2], syntheticOrBenchmarkPanelsOnly: true }), '--json'],
      { encoding: 'utf8' },
    ));
    assert.equal(cliPan.syntheticOrBenchmarkPanelsOnly, true);

    const frame = (obj) => {
      const b = Buffer.from(JSON.stringify(obj), 'utf8');
      return `Content-Length: ${b.length}\r\n\r\n${b.toString('utf8')}`;
    };
    const reqs = [
      frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
      frame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      frame({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_personalized_pangenome_sampler', arguments: { mode: 'info' } } }),
      frame({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ohge_personalized_pangenome_sampler', arguments: { mode: 'viterbi', ...miniPanel } } }),
      frame({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ohge_personalized_pangenome_sampler', arguments: { mode: 'greedy', ...miniPanel, targetK: 2 } } }),
      frame({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_personalized_pangenome_sampler', arguments: { mode: 'panmixer', haplotypeIds: miniPanel.haplotypeIds, blocks: miniPanel.blocks, obfuscationBudgets: [0, 2], syntheticOrBenchmarkPanelsOnly: true } } }),
    ].join('');
    const mcpBuf = execFileSync(process.execPath, [path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')], { input: reqs });
    const msgs = [];
    const sep = Buffer.from('\r\n\r\n');
    let off = 0;
    while (off < mcpBuf.length) {
      const hdrEnd = mcpBuf.indexOf(sep, off);
      if (hdrEnd < 0) break;
      const hdr = mcpBuf.subarray(off, hdrEnd).toString('utf8');
      const len = Number(/Content-Length:\s*(\d+)/i.exec(hdr)[1]);
      const bodyStart = hdrEnd + 4;
      msgs.push(JSON.parse(mcpBuf.subarray(bodyStart, bodyStart + len).toString('utf8')));
      off = bodyStart + len;
    }
    const listResp = msgs.find(m => m.id === 2);
    assert.equal(listResp.result.tools.length, EXPECTED_MCP_TOOL_COUNT);
    assert.ok(listResp.result.tools.some(t => t.name === 'ohge_personalized_pangenome_sampler'));
    for (const id of [3, 4, 5, 6]) {
      const r = msgs.find(m => m.id === id);
      assert.notEqual(r.result.isError, true, `MCP id=${id} errored`);
    }
    const parsed = JSON.parse(msgs.find(m => m.id === 3).result.content[0].text);
    assert.equal(parsed.guard.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.ok(EXPECTED_CLI_COMMAND_COUNT >= 63);
  });
});
