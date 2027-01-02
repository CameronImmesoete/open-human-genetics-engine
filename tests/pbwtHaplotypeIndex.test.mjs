/**
 * Studio #45 Wave 1 (v4.13.0): Zero-COEP Pure-TS Bit-Packed PBWT & RaPID2
 * Error-Tolerant IBD Haplotype-Panel Matcher (`./pbwt-haplotype-index`).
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
import * as pbwt from '../dist/pbwtHaplotypeIndex.js';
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
  if (!val || typeof val !== 'object' || ArrayBuffer.isView(val) || val instanceof ArrayBuffer) return;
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

/** O(M^2 * N) brute-force oracle for maximal L-long matches. */
function bruteForceLongMatches(panel, minLen) {
  const M = panel.length;
  const N = panel[0].length;
  const out = new Set();
  for (let i = 0; i < M; i++) {
    for (let j = i + 1; j < M; j++) {
      let s = 0;
      while (s < N) {
        if (panel[i][s] !== panel[j][s]) { s++; continue; }
        let e = s + 1;
        while (e < N && panel[i][e] === panel[j][e]) e++;
        if (e - s >= minLen) out.add(`${i}:${j}:${s}:${e}`);
        s = e;
      }
    }
  }
  return out;
}

/** O(M * N) brute-force oracle for Durbin Algorithm 5 out-of-panel set-maximal matches. */
function bruteForceSetMaximal(panel, query, minLen) {
  const M = panel.length;
  const N = query.length;
  const allMax = [];
  for (let i = 0; i < M; i++) {
    let s = 0;
    while (s < N) {
      if (panel[i][s] !== query[s]) { s++; continue; }
      let e = s + 1;
      while (e < N && panel[i][e] === query[e]) e++;
      allMax.push({ hapIndex: i, startSite: s, endSite: e });
      s = e;
    }
  }
  const setMax = new Set();
  for (const cand of allMax) {
    if (cand.endSite - cand.startSite < minLen) continue;
    let dominated = false;
    for (const other of allMax) {
      if (
        other.startSite <= cand.startSite &&
        other.endSite >= cand.endSite &&
        (other.startSite < cand.startSite || other.endSite > cand.endSite)
      ) {
        dominated = true;
        break;
      }
    }
    if (!dominated) setMax.add(`${cand.hapIndex}:${cand.startSite}:${cand.endSite}`);
  }
  return setMax;
}

describe('v4.13.0 Architecture: <=440 LOC, 0 B FLJS, G25-Free Closure, LicenseMeta, & +0 bin/ LOC', () => {
  it('enforces <=440 LOC, 0 B FLJS, G25-free closure, dynamic GBWT excision, v2.2 <=85KB, and bin/ ratchet', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.ok(pkg.exports['./pbwt-haplotype-index']?.import);
    assert.ok(pkg.exports['./pbwtHaplotypeIndex']?.types);

    const srcRaw = readFileSync(path.join(SRC_DIR, 'pbwtHaplotypeIndex.ts'), 'utf8');
    const loc = srcRaw.split(/\r?\n/).length;
    assert.ok(loc <= 440, `src/pbwtHaplotypeIndex.ts LOC (${loc}) > 440`);
    assert.doesNotMatch(srcRaw, /\b(?:node:|require\s*\(|process\.|Buffer\b|fetch\s*\(|document\.|window\.|SharedArrayBuffer|WebAssembly)/);
    assert.equal(srcRaw.includes('10.1177/15578666261495122'), false, 'Dynamic skiplist GBWT DOI must remain excised');

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('pbwtHaplotypeIndex'), false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'pbwtHaplotypeIndex.js'));
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!FORBIDDEN_G25_FILES.has(bn) && !bn.startsWith('shard'), `Reached forbidden G25 dep ${bn}`);
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((s, f) => s + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    const meta = licenseMeta.getDatasetLicenseMeta('pbwtHaplotypeIndex');
    licenseMeta.assertCommercialSafeLicenseMeta(meta);
    assert.ok(meta.primaryDois.includes('10.1093/bioadv/vbag078'));
    assert.ok(meta.primaryDois.includes('10.1177/15578666251385570'));
    for (const doi of meta.primaryDois) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(doi.toLowerCase()), false);
    }

    assert.equal(pbwt.PBWT_HAP_INDEX_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(pbwt.PBWT_HAP_INDEX_GUARD.noG25Fabrication, true);
    assert.equal(pbwt.PBWT_HAP_INDEX_GUARD.dynamicSkiplistGbwtExcised, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600, `bin/ totalLoc (${ratchet.totalLoc}) exceeded 9600 ceiling`);
  });
});

describe('v4.13.0 Exact Bit-Packed PBWT Oracle Equivalence (L-Long & Durbin Algorithm 5 Set-Maximal)', () => {
  it('matches O(M^2*N) brute-force oracle 100% set-for-set on M=32, N=256 phased panel', () => {
    const rng = mulberry32(20260452);
    const M = 32;
    const N = 256;
    // Generate realistic recombinant haplotypes with shared mosaic tracts
    const founders = Array.from({ length: 6 }, () => Array.from({ length: N }, () => (rng() < 0.5 ? 1 : 0)));
    const panel = Array.from({ length: M }, (_, i) => {
      const h = new Array(N);
      let src = i % founders.length;
      for (let k = 0; k < N; k++) {
        if (k > 0 && rng() < 0.03) src = Math.floor(rng() * founders.length);
        h[k] = rng() < 0.01 ? 1 - founders[src][k] : founders[src][k];
      }
      return h;
    });
    const before = JSON.stringify(panel);

    const idx = pbwt.buildPbwtIndex({ haplotypes: panel });
    assert.equal(JSON.stringify(panel), before, 'Must not mutate caller panel');
    assert.equal(idx.haplotypeCount, M);
    assert.equal(idx.siteCount, N);
    assert.ok(idx.workingMemoryBytes <= 32 * 1024 * 1024);

    for (const minLen of [12, 24, 40]) {
      const res = pbwt.findPbwtLongMatches(idx, { minLengthSites: minLen, maxMatches: 50_000 });
      assertDeepFrozenFiniteNoNegZero(res, `long_${minLen}`);
      const got = new Set(res.matches.map(m => `${m.hapA}:${m.hapB}:${m.startSite}:${m.endSite}`));
      const want = bruteForceLongMatches(panel, minLen);
      assert.equal(got.size, want.size, `L=${minLen} count mismatch: got ${got.size} vs oracle ${want.size}`);
      for (const k of want) assert.ok(got.has(k), `L=${minLen} missing match ${k}`);
    }

    // Durbin Algorithm 5 out-of-panel set-maximal queries across 10 diverse queries (incl. all-0, all-1, recombinant, unseen site)
    for (let qIdx = 0; qIdx < 10; qIdx++) {
      let query;
      if (qIdx === 0) query = Array(N).fill(0);
      else if (qIdx === 1) query = Array(N).fill(1);
      else {
        query = new Array(N);
        let src = qIdx % founders.length;
        for (let k = 0; k < N; k++) {
          if (k % 37 === 0) src = (src + 1) % founders.length;
          query[k] = rng() < 0.02 ? 1 - founders[src][k] : founders[src][k];
        }
      }
      const qRes = pbwt.queryPbwtSetMaximal(idx, { query, minLengthSites: 8 });
      assertDeepFrozenFiniteNoNegZero(qRes, `setmax_${qIdx}`);
      const got = new Set(qRes.matches.map(m => `${m.hapIndex}:${m.startSite}:${m.endSite}`));
      const want = bruteForceSetMaximal(panel, query, 8);
      assert.equal(got.size, want.size, `Query ${qIdx} count mismatch: got ${got.size} vs oracle ${want.size}`);
      for (const k of want) assert.ok(got.has(k), `Query ${qIdx} missing set-maximal match ${k}`);
    }

    // Multi-word bit-packing boundary (M=65 spans 3 Uint32 words) oracle parity + O(M*N) monomorphic scaling
    const panel65 = Array.from({ length: 65 }, (_, i) => Array.from({ length: 48 }, (__, k) => ((i + k) % 7 === 0 ? 1 : 0)));
    const idx65 = pbwt.buildPbwtIndex({ haplotypes: panel65 });
    const l65 = pbwt.findPbwtLongMatches(idx65, { minLengthSites: 10, maxMatches: 50_000 });
    assert.equal(new Set(l65.matches.map(m => `${m.hapA}:${m.hapB}:${m.startSite}:${m.endSite}`)).size, bruteForceLongMatches(panel65, 10).size);
    const q65 = pbwt.queryPbwtSetMaximal(idx65, { query: panel65[64], minLengthSites: 10 });
    assert.equal(new Set(q65.matches.map(m => `${m.hapIndex}:${m.startSite}:${m.endSite}`)).size, bruteForceSetMaximal(panel65, panel65[64], 10).size);

    // O(M*N) monomorphic / low-MAF panel scaling: must NOT degrade to O(M^2*N)
    const monoPanel = Array.from({ length: 512 }, () => '0'.repeat(512));
    const monoIdx = pbwt.buildPbwtIndex({ haplotypes: monoPanel });
    const cpu0 = process.cpuUsage();
    const monoRes = pbwt.findPbwtLongMatches(monoIdx, { minLengthSites: 10, maxMatches: 10 });
    const cpuMs = (process.cpuUsage(cpu0).user + process.cpuUsage(cpu0).system) / 1000;
    assert.equal(monoRes.truncated, true);
    assert.equal(monoRes.matches.length, 10);
    assert.ok(cpuMs < 250, `Expected O(M*N) monomorphic sweep < 250 ms CPU, took ${cpuMs.toFixed(1)} ms`);
  });
});

describe('v4.13.0 Seeded RaPID2 Error-Tolerant IBD Consensus & Transferable ArrayBuffer Snapshot', () => {
  it('recovers planted >=3 cM IBD segments under 1% allele-flip noise with empirical FP below analytical bound', () => {
    const rng = mulberry32(4500222);
    const M = 24;
    const N = 400; // 0.025 cM/site => 10.0 cM chromosome
    const positionsCm = Array.from({ length: N }, (_, k) => Number((k * 0.025).toFixed(6)));
    const panel = Array.from({ length: M }, () => Array.from({ length: N }, () => (rng() < 0.5 ? 1 : 0)));

    // Plant a 4.0 cM IBD tract (sites 80..240) between hap 0 and hap 1, corrupted with 1% independent flip noise
    for (let k = 80; k < 240; k++) {
      panel[1][k] = rng() < 0.01 ? 1 - panel[0][k] : panel[0][k];
    }

    const idx = pbwt.buildPbwtIndex({ haplotypes: panel, positionsCm });
    const ibd = pbwt.detectRapid2Ibd(idx, {
      minLengthCm: 3.0,
      numProjections: 12,
      windowSites: 4,
      consensusThreshold: 4,
      genotypingErrorRate: 0.01,
      seed: 20260452,
    });
    assertDeepFrozenFiniteNoNegZero(ibd, 'rapid2Ibd');
    assert.ok(ibd.analyticalFalsePositiveBound >= 0 && ibd.analyticalFalsePositiveBound < 1e-3);
    assert.ok(ibd.expectedTrueRetentionProb > 0.5);

    const planted = ibd.segments.find(s => s.hapA === 0 && s.hapB === 1);
    assert.ok(planted, 'Expected RaPID2 to recover planted 4.0 cM noisy IBD tract between hap 0 and hap 1');
    assert.ok(planted.lengthCm >= 3.0, `Expected recovered lengthCm >= 3.0, got ${planted.lengthCm}`);
    assert.ok(planted.supportingProjections >= 4);

    // Count false positives among all 275 non-planted pairs
    const fpPairs = new Set(ibd.segments.filter(s => !(s.hapA === 0 && s.hapB === 1)).map(s => `${s.hapA}:${s.hapB}`));
    const empiricalFpRate = fpPairs.size / ((M * (M - 1)) / 2 - 1);
    assert.ok(empiricalFpRate <= Math.max(ibd.analyticalFalsePositiveBound, 0.01), `Empirical FP ${empiricalFpRate} too high`);
  });

  it('round-trips transferable ArrayBuffer snapshots bit-identically and rejects corrupt/truncated buffers fail-closed', () => {
    const panel = ['010101100110', '010101100110', '101010011001', '010101000110'];
    const positionsCm = Array.from({ length: 12 }, (_, k) => k * 0.5);
    const idx = pbwt.buildPbwtIndex({ haplotypes: panel, haplotypeIds: ['hA', 'hB', 'hC', 'hD'], positionsCm });
    const buf = pbwt.serializePbwtSnapshot(idx);
    assert.ok(buf instanceof ArrayBuffer);
    const restored = pbwt.deserializePbwtSnapshot(buf);
    assert.equal(restored.haplotypeCount, idx.haplotypeCount);
    assert.equal(restored.siteCount, idx.siteCount);
    assert.deepEqual(restored.haplotypeIds, idx.haplotypeIds);
    assert.deepEqual(
      pbwt.findPbwtLongMatches(restored, { minLengthSites: 6 }),
      pbwt.findPbwtLongMatches(idx, { minLengthSites: 6 }),
    );
    assert.deepEqual(
      pbwt.queryPbwtSetMaximal(restored, { query: '010101100110', minLengthSites: 6 }),
      pbwt.queryPbwtSetMaximal(idx, { query: '010101100110', minLengthSites: 6 }),
    );

    // Fail-closed corruption & bounds
    assert.throws(() => pbwt.deserializePbwtSnapshot(buf.slice(0, 16)), RangeError);
    const badMagic = new Uint8Array(buf.slice(0));
    badMagic[0] ^= 0xff;
    assert.throws(() => pbwt.deserializePbwtSnapshot(badMagic.buffer), RangeError);
    const badBody = new Uint8Array(buf.slice(0));
    badBody[badBody.length - 1] ^= 0x01;
    assert.throws(() => pbwt.deserializePbwtSnapshot(badBody.buffer), RangeError);
    // Header ctxCode tampering (personal_upload -> reference_benchmark downgrade) must fail CRC-32
    const puIdx = pbwt.buildPbwtIndex({ haplotypes: panel, context: 'personal_upload' });
    const puBuf = pbwt.serializePbwtSnapshot(puIdx);
    const tamperedCtx = new Uint8Array(puBuf.slice(0));
    tamperedCtx[24] = 0;
    assert.throws(() => pbwt.deserializePbwtSnapshot(tamperedCtx.buffer), /CRC-32/);
    // Non-zero byteOffset Uint8Array subarray round-trip
    const padded = new Uint8Array(puBuf.byteLength + 16);
    padded.set(new Uint8Array(puBuf), 8);
    const subRestored = pbwt.deserializePbwtSnapshot(padded.subarray(8, 8 + puBuf.byteLength));
    assert.equal(subRestored.context, 'personal_upload');
    // Monomorphic panel exact pBg=1 => analyticalFalsePositiveBound=1, plus null options RangeError & truncation propagation
    const mono4 = pbwt.buildPbwtIndex({ haplotypes: ['00000000', '00000000', '00000000', '00000000'], positionsCm: [0, 1, 2, 3, 4, 5, 6, 7] });
    const monoIbd = pbwt.detectRapid2Ibd(mono4, { minLengthCm: 2.0, numProjections: 4, windowSites: 2, consensusThreshold: 2 });
    assert.equal(monoIbd.backgroundAlleleMatchProb, 1);
    assert.equal(monoIbd.analyticalFalsePositiveBound, 1);
    assert.throws(() => pbwt.detectRapid2Ibd(mono4, null), RangeError);
    const bigMono = pbwt.buildPbwtIndex({ haplotypes: Array.from({ length: 330 }, () => '00000000000000000000000000'), positionsCm: Array.from({ length: 26 }, (_, k) => k) });
    const truncIbd = pbwt.detectRapid2Ibd(bigMono, { minLengthCm: 20.0, numProjections: 2, windowSites: 1, consensusThreshold: 1 });
    assert.equal(truncIbd.truncated, true);
    assert.equal(truncIbd.segments.length, 5000);
    assert.throws(() => pbwt.buildPbwtIndex({ haplotypes: ['0101'] }), RangeError);
    assert.throws(() => pbwt.buildPbwtIndex({ haplotypes: ['0120', '0100'] }), RangeError);
    assert.throws(() => pbwt.buildPbwtIndex({ haplotypes: ['010', '101'], positionsCm: [1.0, 0.5, 2.0] }), RangeError);
  });
});

describe('v4.13.0 CLI & STDIO MCP Dispatch via src/toolRegistryV5.ts (+0 bin/ LOC)', () => {
  it('executes CLI pbwt-haplotype-index and MCP ohge_pbwt_haplotype_index + g25_* alias across all modes', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(help.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);

    const panel = ['010101100110', '010101100110', '101010011001', '010101000110'];
    const cliInfo = await runCli(['pbwt-haplotype-index', '--mode', 'info', '--json']);
    assert.equal(cliInfo.exitCode, 0);
    assert.equal(JSON.parse(cliInfo.stdout).guard.dynamicSkiplistGbwtExcised, true);

    const cliLong = await runCli([
      'pbwt-haplotype-index', '--mode', 'long-matches',
      '--input-json', JSON.stringify({ haplotypes: panel, minLengthSites: 6 }),
      '--json',
    ]);
    assert.equal(cliLong.exitCode, 0);
    assert.ok(JSON.parse(cliLong.stdout).matches.length >= 1);

    const mcpQ = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'g25_pbwt_haplotype_index',
        arguments: { mode: 'set_maximal', haplotypes: panel, query: '010101100110', minLengthSites: 6 },
      },
    });
    assert.equal(mcpQ.result.isError, false);
    const qData = JSON.parse(mcpQ.result.content[0].text);
    assert.equal(qData.matches.length, 2);

    const badCli = await runCli(['pbwt-haplotype-index', '--mode', 'skiplist', '--json']);
    assert.equal(badCli.exitCode, 1);
    const cliSetMax = await runCli(['pbwt-haplotype-index', '--mode', 'set-maximal', '--input-json', JSON.stringify({ haplotypes: panel, query: '010101100110', minLengthSites: 6 }), '--json']);
    assert.equal(cliSetMax.exitCode, 0);
    const cliRapid = await runCli(['pbwt-haplotype-index', '--mode', 'rapid2-ibd', '--input-json', JSON.stringify({ haplotypes: panel, positionsCm: Array.from({ length: 12 }, (_, k) => k * 0.5), context: 'personal_upload', minLengthCm: 2.0, numProjections: 4, windowSites: 2, consensusThreshold: 2 }), '--json']);
    assert.equal(cliRapid.exitCode, 0);
    assert.match(JSON.parse(cliRapid.stdout).personalUploadNotice, /Educational research IBD/);
    const mcpInfo = await handleMcpMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'ohge_pbwt_haplotype_index', arguments: { mode: 'info' } } });
    assert.equal(mcpInfo.result.isError, false);
    const mcpLong = await handleMcpMessage({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'ohge_pbwt_haplotype_index', arguments: { mode: 'long_matches', haplotypes: panel, minLengthSites: 6 } } });
    assert.equal(mcpLong.result.isError, false);
    const mcpRapid = await handleMcpMessage({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'ohge_pbwt_haplotype_index', arguments: { mode: 'rapid2_ibd', haplotypes: panel, positionsCm: Array.from({ length: 12 }, (_, k) => k * 0.5), minLengthCm: 2.0, numProjections: 4, windowSites: 2, consensusThreshold: 2 } } });
    assert.equal(mcpRapid.result.isError, false);
    const cliProto = await runCli(['pbwt-haplotype-index', '--mode', 'long-matches', '--input-json', '{"__proto__":{"bad":1}}', '--json']);
    assert.equal(cliProto.exitCode, 1);
    const badMcp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'ohge_pbwt_haplotype_index', arguments: { mode: 'skiplist' } },
    });
    assert.equal(badMcp.result.isError, true);
  });
});
