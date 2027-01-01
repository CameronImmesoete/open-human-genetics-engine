/**
 * v4.8.4 Exact Metric-Space Ball-Tree Index & MCP Streaming Progress / Cancellation Tests:
 *   1. 0 B eager root FLJS, 178 exports (./metric-index, ./metricIndex), G25-free closure
 *   2. Bit-exact Euclidean & Mahalanobis (diagonal + full SPD Cholesky) k-NN & radiusSearch parity
 *   3. 50,000 x 25D population manifold CPU-time (process.cpuUsage()) + >=85% pruning benchmark
 *   4. Cooperative cancellation & progress callbacks on TS Ball-Tree + CLI closest flags
 *   5. STDIO MCP notifications/progress streaming & notifications/cancelled (-32800) over PassThrough
 *   6. Pure-NumPy Python scripts/ohge_metric_balltree.py --self-test (time.process_time()) &
 *      scripts/bam-pileup-project-openpca25.py harvest_manifest cancel_event/on_progress hooks
 */

import assert from 'node:assert/strict';
import { EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT } from './helpers/parityManifest.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import * as mi from '../dist/metricIndex.js';
import { runCli } from '../bin/g25-cli.mjs';
import { attachStdioLoop, handleMcpMessage } from '../bin/g25-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function collectTransitiveJsDeps(entryAbs, visited = new Set()) {
  if (visited.has(entryAbs) || !existsSync(entryAbs)) return visited;
  visited.add(entryAbs);
  const src = readFileSync(entryAbs, 'utf8');
  const re = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+\.js)['"]|\bimport\s*\(\s*['"](\.[^'"]+\.js)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const rel = m[1] || m[2];
    collectTransitiveJsDeps(path.resolve(path.dirname(entryAbs), rel), visited);
  }
  return visited;
}

describe('v4.8.4 Architecture: 0 B Eager Root FLJS & G25-Free Metric Index Subpath', () => {
  it('exports ./metric-index and ./metricIndex lazily at 0 B eager root FLJS and zero G25/shard deps', () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(pkg.exports['./metric-index'].import, './dist/metricIndex.js');
    assert.equal(pkg.exports['./metric-index'].types, './dist/metricIndex.d.ts');
    assert.equal(pkg.exports['./metricIndex'].import, './dist/metricIndex.js');
    assert.equal(pkg.exports['./metricIndex'].types, './dist/metricIndex.d.ts');
    assert.ok(existsSync(path.join(DIST_DIR, 'metricIndex.d.ts')), 'Missing dist/metricIndex.d.ts');
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500, 'dist/index.js exceeded eager root cap');

    const rootSrc = readFileSync(path.join(SRC_DIR, 'index.ts'), 'utf8');
    assert.ok(!rootSrc.includes('metricIndex'), 'src/index.ts must not eagerly import metricIndex');

    const miSrc = readFileSync(path.join(SRC_DIR, 'metricIndex.ts'), 'utf8');
    assert.doesNotMatch(miSrc, /\bfrom\s+['"]node:/, 'src/metricIndex.ts must not import node builtins');
    assert.doesNotMatch(miSrc, /\b(?:eval|new\s+Function)\b/, 'src/metricIndex.ts must not use eval');

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'metricIndex.js'));
    const forbidden = new Set(['datasets.js', 'extendedCorpus.js', 'corpusShards.js']);
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!forbidden.has(bn) && !bn.startsWith('shard'), `metricIndex.js must stay G25-free; found ${bn}`);
    }
  });
});

describe('v4.8.4 Exact Metric-Space Ball-Tree (Euclidean & Mahalanobis Bit-Exact Parity + Bounds)', () => {
  it('matches brute-force O(N) bit-for-bit on Euclidean, diagonal Mahalanobis, full SPD Cholesky Mahalanobis, duplicates, and radiusSearch', () => {
    const rand = mulberry32(484001);
    const dims = 25;
    const pts = Array.from({ length: 600 }, () =>
      Array.from({ length: dims }, () => (rand() - 0.5) * 0.2),
    );
    // Exact duplicate coordinates to test deterministic (distance, index) tie-breaking
    pts[12] = [...pts[4]];
    pts[250] = [...pts[4]];

    const treeEuc = mi.buildBallTreeIndex(pts, { leafSize: 16, metric: 'euclidean' });
    // Boundary k=2 tie-breaking on 3 zero-distance duplicates [4, 12, 250] must deterministically keep [4, 12]
    const tieK2 = treeEuc.knn(pts[4], 2);
    assert.deepEqual(tieK2.neighbors.map(n => n.index), [4, 12]);
    assert.deepEqual(tieK2.neighbors.map(n => n.distance), [0, 0]);

    // Multi-leaf non-zero equidistant tie set (40 > leafSize=8 points at exact radius r=0.5) with k=5 < 40
    const eqPts = Array.from({ length: 40 }, (_, idx) => {
      const v = new Array(40).fill(0);
      v[idx] = 0.5;
      return v;
    });
    const eqTree = mi.buildBallTreeIndex(eqPts, { leafSize: 8, metric: 'euclidean' });
    const eqRes = eqTree.knn(new Array(40).fill(0), 5);
    assert.deepEqual(eqRes.neighbors.map(n => n.index), [0, 1, 2, 3, 4]);
    assert.ok(eqRes.neighbors.every(n => Object.is(n.distance, 0.5)));

    for (let qIdx = 0; qIdx < 12; qIdx++) {
      const q = qIdx === 0 ? pts[4] : Array.from({ length: dims }, () => (rand() - 0.5) * 0.2);
      const bt = treeEuc.knn(q, 10);
      const bf = mi.bruteForceKnn(pts, q, 10, { metric: 'euclidean' });
      assert.equal(bt.neighbors.length, bf.neighbors.length);
      for (let i = 0; i < bf.neighbors.length; i++) {
        assert.equal(bt.neighbors[i].index, bf.neighbors[i].index);
        assert.ok(Object.is(bt.neighbors[i].distance, bf.neighbors[i].distance), 'Euclidean distance must be bit-exact');
      }
    }

    // Independent direct quadratic-form oracles (do NOT share metricIndex whitening code)
    const directDiagDist = (a, b, w) => {
      let s = 0;
      for (let j = 0; j < a.length; j++) {
        const d = a[j] - b[j];
        s += w[j] * d * d;
      }
      return Math.sqrt(s);
    };
    const directQuadDist = (a, b, M) => {
      const diff = a.map((v, j) => v - b[j]);
      let s = 0;
      for (let i = 0; i < diff.length; i++) {
        for (let j = 0; j < diff.length; j++) s += diff[i] * M[i][j] * diff[j];
      }
      return Math.sqrt(s);
    };

    // Diagonal inverse-variance Mahalanobis + independent quadratic-form oracle + radiusSearch
    const diagPrecision = mi.computeDiagonalPrecision(pts);
    assert.equal(diagPrecision.length, dims);
    const treeDiag = mi.buildBallTreeIndex(pts, { leafSize: 16, metric: 'mahalanobis', diagPrecision });
    for (let qIdx = 0; qIdx < 8; qIdx++) {
      const q = Array.from({ length: dims }, () => (rand() - 0.5) * 0.2);
      const bt = treeDiag.knn(q, 8);
      const bf = mi.bruteForceKnn(pts, q, 8, { metric: 'mahalanobis', diagPrecision });
      assert.deepEqual(bt.neighbors, bf.neighbors);
      for (const n of bt.neighbors) {
        const refD = directDiagDist(q, pts[n.index], diagPrecision);
        assert.ok(Math.abs(n.distance - refD) <= 1e-12 * (1 + refD), 'Diagonal Mahalanobis diverged from direct oracle');
      }
    }
    const diagRadMax = treeDiag.knn(pts[0], 10).neighbors[9].distance;
    const diagRadRes = treeDiag.radiusSearch(pts[0], diagRadMax);
    const diagRadExp = pts
      .map((p, idx) => ({ idx, d: mi.pairwiseDistance(pts[0], p, { metric: 'mahalanobis', diagPrecision }) }))
      .filter(x => x.d <= diagRadMax)
      .sort((a, b) => (a.d !== b.d ? a.d - b.d : a.idx - b.idx));
    assert.deepEqual(diagRadRes.neighbors.map(n => n.index), diagRadExp.map(x => x.idx));
    for (let i = 0; i < diagRadExp.length; i++) {
      assert.ok(Object.is(diagRadRes.neighbors[i].distance, diagRadExp[i].d));
    }

    // Full symmetric positive-definite 25x25 precision matrix M = A^T A + 1.5 I
    const A = Array.from({ length: dims }, () => Array.from({ length: dims }, () => (rand() - 0.5) * 0.3));
    const M = Array.from({ length: dims }, (_, i) =>
      Array.from({ length: dims }, (__, j) => {
        let s = i === j ? 1.5 : 0;
        for (let k = 0; k < dims; k++) s += A[k][i] * A[k][j];
        return s;
      }),
    );
    const treeChol = mi.buildBallTreeIndex(pts, { leafSize: 16, metric: 'mahalanobis', precisionMatrix: M });
    for (let qIdx = 0; qIdx < 8; qIdx++) {
      const q = Array.from({ length: dims }, () => (rand() - 0.5) * 0.2);
      const bt = treeChol.knn(q, 8);
      const bf = mi.bruteForceKnn(pts, q, 8, { metric: 'mahalanobis', precisionMatrix: M });
      assert.deepEqual(bt.neighbors, bf.neighbors);
      assert.ok(Object.is(bt.neighbors[0].distance, mi.pairwiseDistance(q, pts[bt.neighbors[0].index], { metric: 'mahalanobis', precisionMatrix: M })));
      const oracleD = directQuadDist(q, pts[bt.neighbors[0].index], M);
      assert.ok(Math.abs(bt.neighbors[0].distance - oracleD) <= 1e-11 * (1 + oracleD), 'Cholesky Mahalanobis diverged from direct (q-p)^T M (q-p) oracle');
    }
    const cholZeroRad = treeChol.radiusSearch(pts[4], 0);
    assert.deepEqual(cholZeroRad.neighbors.map(n => n.index), [4, 12, 250]);
    const cholEmptyRad = treeChol.radiusSearch(new Array(dims).fill(5), 0.01);
    assert.equal(cholEmptyRad.neighbors.length, 0);

    // 3-way Dutch National Flag partition non-DoS on 20,000 duplicate-projection points
    const dupPts = Array.from({ length: 20_000 }, (_, i) => (i === 0 ? [1, 0, 0] : [0, 0, 0]));
    const dupCpu0 = process.cpuUsage();
    const dupTree = mi.buildBallTreeIndex(dupPts, { leafSize: 16 });
    const dupCpu = process.cpuUsage(dupCpu0);
    assert.equal(dupTree.knn([1, 0, 0], 1).neighbors[0].index, 0);
    assert.ok(dupCpu.user + dupCpu.system < 1_000_000, '3-way DNF build must stay linear on duplicates');

    // Fail-closed validation bounds, overflow rejection, empty-pool validation, & registry eviction
    assert.throws(() => mi.buildBallTreeIndex([]), RangeError);
    assert.throws(() => mi.buildBallTreeIndex([[1, Number.NaN]]), RangeError);
    assert.throws(() => mi.buildBallTreeIndex([[1, 2]], { metric: 'mahalanobis' }), RangeError);
    assert.throws(() => mi.buildBallTreeIndex([[1, 2]], { metric: 'mahalanobis', diagPrecision: [1, 0] }), RangeError);
    assert.throws(() => mi.buildBallTreeIndex([[1, 2]], { metric: 'mahalanobis', precisionMatrix: [[1, 2], [0, 1]] }), RangeError);
    assert.throws(() => mi.buildBallTreeIndex([[1, 2]], { metric: 'mahalanobis', precisionMatrix: [[1, 2], [2, 1]] }), RangeError);
    assert.throws(() => mi.pairwiseDistance([1e200, 0], [1e200, 0], { metric: 'mahalanobis', diagPrecision: [1e300, 1] }), RangeError);
    assert.throws(() => mi.computeDiagonalPrecision([[1e200, 0], [-1e200, 0]]), RangeError);
    assert.throws(() => mi.rankClosestReferences([], [[0, 0]], 5, { metric: 'euclidean', diagPrecision: [-1, 1] }), RangeError);
    assert.throws(() => treeEuc.knn([1, 2], 5), RangeError);
    assert.throws(() => treeEuc.knn(pts[0], 0), RangeError);
    assert.throws(() => treeEuc.radiusSearch(pts[0], -0.1), RangeError);

    const reg = new mi.McpCancellationRegistry(2);
    reg.register('a');
    reg.register('b');
    reg.cancel('c');
    reg.register('c');
    assert.equal(reg.activeCount, 2, 'earlyCancelled promotion must respect maxEntries cap');
  });

  it('verifies 50,000 x 25D Ball-Tree bit-exactness, >=85% pruning, and deterministic CPU-time (process.cpuUsage)', () => {
    const rand = mulberry32(484050);
    const nPool = 50_000;
    const dims = 25;
    // Structured 25D PCA population manifold with decaying component variances
    const scales = Array.from({ length: dims }, (_, j) => 0.18 * Math.pow(0.004 / 0.18, j / (dims - 1)));
    const centers = Array.from({ length: 120 }, () =>
      Array.from({ length: dims }, (_, j) => (rand() - 0.5) * 2 * scales[j]),
    );
    const pool = new Array(nPool);
    for (let i = 0; i < nPool; i++) {
      const c = centers[Math.floor(rand() * centers.length)];
      const vec = new Float64Array(dims);
      for (let j = 0; j < dims; j++) {
        vec[j] = c[j] + (rand() - 0.5) * 0.012 * (scales[j] / scales[0]);
      }
      pool[i] = vec;
    }

    const queries = Array.from({ length: 20 }, () => {
      const base = pool[Math.floor(rand() * nPool)];
      const q = new Float64Array(dims);
      for (let j = 0; j < dims; j++) q[j] = base[j] + (rand() - 0.5) * 0.002;
      return q;
    });

    const tree = mi.buildBallTreeIndex(pool, { leafSize: 32, metric: 'euclidean' });

    const cpuBtStart = process.cpuUsage();
    const batch = tree.batchKnn(queries, 10);
    const btCpu = process.cpuUsage(cpuBtStart);
    const btCpuUs = btCpu.user + btCpu.system;

    const cpuBfStart = process.cpuUsage();
    const bfResults = queries.map(q => mi.bruteForceKnn(pool, q, 10, { metric: 'euclidean' }));
    const bfCpu = process.cpuUsage(cpuBfStart);
    const bfCpuUs = bfCpu.user + bfCpu.system;

    for (let i = 0; i < queries.length; i++) {
      assert.deepEqual(batch.results[i].neighbors, bfResults[i].neighbors, `50k x 25D parity mismatch at query ${i}`);
    }

    const pruneRatio = 1 - batch.totalDistanceEvaluations / (nPool * queries.length);
    assert.ok(pruneRatio >= 0.85, `Expected >= 85% distance pruning on 50k x 25D manifold, got ${(pruneRatio * 100).toFixed(2)}%`);
    assert.ok(batch.totalPrunedNodes > 0, 'Expected non-zero pruned Ball-Tree nodes on 50k x 25D manifold');
    assert.ok(
      bfCpuUs === 0 || btCpuUs < bfCpuUs,
      `Expected Ball-Tree CPU (${btCpuUs} us) < brute-force CPU (${bfCpuUs} us) on 50k x 25D manifold`,
    );
  });

  it('supports cooperative AbortSignal cancellation (pre-aborted and mid-batch) and streaming progress callbacks in BallTreeIndex', () => {
    const pts = Array.from({ length: 100 }, (_, i) => [i * 0.01, i * 0.02, -i * 0.01]);
    const abortedSignal = { aborted: true, reason: 'client requested abort' };
    assert.throws(() => mi.buildBallTreeIndex(pts, { signal: abortedSignal }), mi.MetricSearchCancelledError);

    const buildProgress = [];
    const tree = mi.buildBallTreeIndex(pts, {
      leafSize: 8,
      onProgress: ev => buildProgress.push(ev),
    });
    assert.equal(buildProgress.length, 1);
    assert.equal(buildProgress[0].progress, 100);

    const batchProgress = [];
    const res = tree.batchKnn(pts.slice(0, 12), 5, {
      progressInterval: 4,
      onProgress: ev => batchProgress.push(ev),
    });
    assert.equal(res.results.length, 12);
    assert.deepEqual(batchProgress.map(e => e.progress), [4, 8, 12]);

    assert.throws(() => tree.batchKnn(pts.slice(0, 5), 5, { signal: abortedSignal }), mi.MetricSearchCancelledError);

    // Mid-batch cooperative cancellation triggered from onProgress callback
    const liveSignal = { aborted: false, reason: 'mid-batch stop' };
    let seenBeforeAbort = 0;
    assert.throws(
      () =>
        tree.batchKnn(pts.slice(0, 12), 5, {
          progressInterval: 3,
          signal: liveSignal,
          onProgress: ev => {
            seenBeforeAbort = ev.progress;
            if (ev.progress >= 3) liveSignal.aborted = true;
          },
        }),
      mi.MetricSearchCancelledError,
    );
    assert.equal(seenBeforeAbort, 3);
  });
});

describe('v4.8.4 CLI & STDIO MCP Ball-Tree, Streaming notifications/progress, & Cooperative notifications/cancelled', () => {
  it('wires CLI closest --use-index balltree, --metric mahalanobis, and underscore query folding parity', async () => {
    const bf = await runCli(['closest', '--target', 'mod_de_ni', '--limit', '10', '--use-index', 'bruteforce', '--json']);
    const bt = await runCli(['closest', '--target', 'mod_de_ni', '--limit', '10', '--use-index', 'balltree', '--json']);
    assert.equal(bf.exitCode, 0, bf.stderr);
    assert.equal(bt.exitCode, 0, bt.stderr);
    assert.deepEqual(bt.data.matches, bf.data.matches);
    assert.equal(bt.data.indexMeta.indexKind, 'balltree');
    assert.ok(bt.data.indexMeta.nodesVisited >= 1);

    // Underscore query parity between default computeClosestPopulations and metricIndex filterClosestReferences
    const qDef = await runCli(['closest', '--target', 'mod_de_ni', '--query', 'Bell_Beaker', '--limit', '5', '--json']);
    const qBt = await runCli(['closest', '--target', 'mod_de_ni', '--query', 'Bell_Beaker', '--limit', '5', '--use-index', 'balltree', '--json']);
    assert.equal(qDef.exitCode, 0, qDef.stderr);
    assert.equal(qBt.exitCode, 0, qBt.stderr);
    assert.ok(qDef.data.matches.length > 0, 'Expected Bell_Beaker underscore query matches');
    assert.deepEqual(qBt.data.matches, qDef.data.matches);

    const mahBt = await runCli(['closest', '--target', 'mod_de_ni', '--limit', '5', '--metric', 'mahalanobis', '--use-index', 'balltree', '--json']);
    const mahBf = await runCli(['closest', '--target', 'mod_de_ni', '--limit', '5', '--metric', 'mahalanobis', '--use-index', 'bruteforce', '--json']);
    assert.equal(mahBt.exitCode, 0, mahBt.stderr);
    assert.equal(mahBf.exitCode, 0, mahBf.stderr);
    assert.equal(mahBt.data.indexMeta.metric, 'mahalanobis');
    assert.deepEqual(mahBt.data.matches, mahBf.data.matches);

    // Zero-match Mahalanobis filter returns 0 matches cleanly without throwing
    const mahEmptyCli = await runCli(['closest', '--target', 'mod_de_ni', '--metric', 'mahalanobis', '--query', 'zzz_nonexistent_pop_xyz', '--json']);
    assert.equal(mahEmptyCli.exitCode, 0, mahEmptyCli.stderr);
    assert.equal(mahEmptyCli.data.count, 0);
    assert.deepEqual(mahEmptyCli.data.matches, []);
  });

  it('streams MCP 2024-11-05 notifications/progress frames and handles out-of-band notifications/cancelled (-32800) over STDIO framing', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const frames = [];
    let buf = '';
    output.on('data', chunk => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) frames.push(JSON.parse(line));
      }
    });

    const loop = attachStdioLoop(input, output);

    // 1. Batch g25_closest with _meta.progressToken emits notifications/progress frames before final response
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 101,
      method: 'tools/call',
      params: {
        name: 'ohge_closest',
        _meta: { progressToken: 'prog-batch-1' },
        arguments: {
          targets: ['mod_de_ni', 'mod_irish', 'mod_it_laz'],
          limit: 5,
          useIndex: 'balltree',
        },
      },
    })}\n`);

    // 2. Out-of-band cancellation: enqueue request AFTER 101, then send notifications/cancelled AFTER both requests!
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 'req-cancel-queued',
      method: 'tools/call',
      params: {
        name: 'g25_closest',
        arguments: { target: 'mod_de_ni', limit: 5, useIndex: 'balltree' },
      },
    })}\n`);
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      method: 'notifications/cancelled',
      params: { requestId: 'req-cancel-queued', reason: 'operator aborted queued request' },
    })}\n`);

    // 3. Subsequent Mahalanobis & underscore-query requests on the same STDIO stream succeed cleanly
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 102,
      method: 'tools/call',
      params: {
        name: 'g25_closest',
        arguments: { target: 'mod_de_ni', limit: 5, metric: 'mahalanobis', useIndex: 'balltree' },
      },
    })}\n`);
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 103,
      method: 'tools/call',
      params: {
        name: 'g25_closest',
        arguments: { target: 'mod_de_ni', limit: 5, metric: 'mahalanobis', useIndex: 'bruteforce' },
      },
    })}\n`);
    input.write(`${JSON.stringify({
      jsonrpc: '2.0',
      id: 104,
      method: 'tools/call',
      params: {
        name: 'g25_closest',
        arguments: { target: 'mod_de_ni', query: 'Bell_Beaker', limit: 5, useIndex: 'balltree' },
      },
    })}\n`);

    input.end();
    await loop.whenIdle();

    const progressFrames = frames.filter(f => f.method === 'notifications/progress');
    assert.ok(progressFrames.length >= 2, `Expected >= 2 notifications/progress frames, got ${progressFrames.length}`);
    assert.ok(progressFrames.every(f => f.params.progressToken === 'prog-batch-1'));

    const batchRespIdx = frames.findIndex(f => f.id === 101);
    const firstProgIdx = frames.findIndex(f => f.method === 'notifications/progress');
    assert.ok(firstProgIdx >= 0 && firstProgIdx < batchRespIdx, 'Progress notifications must arrive before final tool response');
    assert.equal(frames[batchRespIdx].result.isError, false, frames[batchRespIdx].result.content[0].text);
    const batchPayload = JSON.parse(frames[batchRespIdx].result.content[0].text);
    assert.equal(batchPayload.batchCount, 3);
    assert.equal(batchPayload.indexKind, 'balltree');
    assert.equal(batchPayload.results.length, 3);

    const cancelResp = frames.find(f => f.id === 'req-cancel-queued');
    assert.ok(cancelResp && cancelResp.error, 'Out-of-band cancelled request must return JSON-RPC error');
    assert.equal(cancelResp.error.code, mi.MCP_CANCELLED_ERROR_CODE);
    assert.equal(frames.filter(f => f.method === 'notifications/cancelled').length, 0);

    const mahBtPayload = JSON.parse(frames.find(f => f.id === 102).result.content[0].text);
    const mahBfPayload = JSON.parse(frames.find(f => f.id === 103).result.content[0].text);
    assert.equal(mahBtPayload.metric, 'mahalanobis');
    assert.deepEqual(mahBtPayload.matches, mahBfPayload.matches);

    const queryPayload = JSON.parse(frames.find(f => f.id === 104).result.content[0].text);
    assert.ok(queryPayload.matches.length > 0, 'MCP g25_closest must fold underscore queries identically');

    // Table-driven malformed _meta / progressToken cases fail closed with -32602
    const badMetas = [
      [],
      { progressToken: '' },
      { progressToken: ' tok ' },
      { progressToken: 'tok\r\n' },
      { progressToken: 'a'.repeat(129) },
      { progressToken: 1.5 },
      { progressToken: { bad: 1 } },
    ];
    for (let i = 0; i < badMetas.length; i++) {
      const badTok = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 200 + i,
        method: 'tools/call',
        params: { name: 'g25_closest', _meta: badMetas[i], arguments: { target: 'mod_de_ni' } },
      });
      assert.equal(badTok.error?.code, -32602, `Expected -32602 for bad _meta case ${i}`);
    }

    // Invalid diagPrecision fails closed on MCP g25_closest; unmatched Mahalanobis query returns 0 matches cleanly
    const badDiag = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 250,
      method: 'tools/call',
      params: { name: 'g25_closest', arguments: { target: 'mod_de_ni', metric: 'mahalanobis', diagPrecision: [-1] } },
    });
    assert.equal(badDiag.result.isError, true);

    const emptyMahMcp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 251,
      method: 'tools/call',
      params: { name: 'g25_closest', arguments: { target: 'mod_de_ni', metric: 'mahalanobis', query: 'zzz_nonexistent_pop_xyz' } },
    });
    assert.equal(emptyMahMcp.result.isError, false);
    assert.equal(JSON.parse(emptyMahMcp.result.content[0].text).count, 0);
  });
});

describe('v4.8.4 Pure-NumPy Python Ball-Tree & Harvester Cooperative Cancellation', () => {
  it('passes scripts/ohge_metric_balltree.py --self-test (50k x 25D CPU-time + bit-exact parity) and executes live harvest_manifest cancel_event/on_progress', () => {
    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    const out = execFileSync(pyBin, ['-B', path.join(REPO_ROOT, 'scripts', 'ohge_metric_balltree.py'), '--self-test'], {
      encoding: 'utf8',
      timeout: 90_000,
    });
    assert.match(out, /\[BALLTREE SELF-TEST PASS\]/);
    assert.match(out, /pool=50000x25D/);

    // Live execution of harvest_manifest with pre-set cancel_event & mid-run cancel_event + on_progress
    const pyScript = `
import importlib.util, json, pathlib, sys, tempfile, threading
import numpy as np
sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'scripts'))})
spec = importlib.util.spec_from_file_location("bam_proj", ${JSON.stringify(path.join(REPO_ROOT, 'scripts', 'bam-pileup-project-openpca25.py'))})
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
with tempfile.TemporaryDirectory() as td:
    root = pathlib.Path(td)
    basis_dir = root / "basis"
    basis_dir.mkdir()
    stage_dir = root / "stage"
    stage_dir.mkdir()
    n_snps = 128
    chrs = np.ones(n_snps, dtype=np.int16)
    poss = np.arange(1000, 1000 + n_snps * 10, 10, dtype=np.int32)
    a1 = np.array(["A"] * n_snps)
    a2 = np.array(["G"] * n_snps)
    af = np.full(n_snps, 0.25, dtype=np.float64)
    evals = np.linspace(10.0, 1.0, 25, dtype=np.float64)
    trace_g = float(n_snps)
    loadings_V = np.zeros((n_snps, 25), dtype=np.float64)
    sha = mod._PROJ._BASIS.compute_basis_sha256("test_panel", "unit_sum_rms_normalized", 100, chrs, poss, a1.tolist(), a2.tolist(), af, evals, trace_g, loadings_V)
    (basis_dir / "openpca25_meta.json").write_text(json.dumps({"paneReferencePanelId": "test_panel", "paneScaleMode": "unit_sum_rms_normalized", "paneSampleCount": 100, "paneBasisSha256": sha, "snpCount": n_snps}), encoding="utf-8")
    np.savez(basis_dir / "openpca25_basis.npz", chr=chrs, pos=poss, a1=a1, a2=a2, af=af, eigenvalues=evals, trace_g=np.array(trace_g), loadings_V=loadings_V)
    samples = [
        {"sampleId": "S1", "package": "pkg", "primaryDoi": "10.1038/s41586-025-08793-7", "groupName": "G1", "country": "Libya", "site": "Site1", "lat": 25.0, "lon": 10.0, "dateMedian": -5000, "dateStart": -5100, "dateStop": -4900, "runs": [{"bamUrl": "https://ftp.sra.ebi.ac.uk/fake1.bam"}]},
        {"sampleId": "S2", "package": "pkg", "primaryDoi": "10.1038/s41586-025-08793-7", "groupName": "G2", "country": "Libya", "site": "Site2", "lat": 25.0, "lon": 10.0, "dateMedian": -5000, "dateStart": -5100, "dateStop": -4900, "runs": [{"bamUrl": "https://ftp.sra.ebi.ac.uk/fake2.bam"}]},
    ]
    mf = root / "manifest.json"
    mf.write_text(json.dumps(samples), encoding="utf-8")
    out1 = root / "out1.jsonl"
    ev1 = threading.Event(); ev1.set()
    calls1 = []
    prog1 = []
    c1 = mod.harvest_manifest(mf, basis_dir, stage_dir, out1, workers=1, stream_fn=lambda *a, **k: calls1.append(1), cancel_event=ev1, on_progress=lambda cur, tot, msg: prog1.append((cur, tot, msg)))
    assert c1["cancelled"] == 2 and len(calls1) == 0, f"Pre-cancel failed: {c1} {calls1}"
    assert not pathlib.Path(str(out1) + ".checkpoint.json").exists(), "Cancelled samples must not pollute checkpoint"
    assert prog1 == [(1, 2, "S1:cancelled"), (2, 2, "S2:cancelled")], f"Bad progress1: {prog1}"

    # Mid-run cancel: sample 1 runs stream_fn and sets cancel_event so sample 2 cancels cooperatively
    out2 = root / "out2.jsonl"
    ev2 = threading.Event()
    calls2 = []
    prog2 = []
    def _mid_stream(*a, **k):
        calls2.append(1)
        ev2.set()
    c2 = mod.harvest_manifest(mf, basis_dir, stage_dir, out2, workers=1, stream_fn=_mid_stream, cancel_event=ev2, on_progress=lambda cur, tot, msg: prog2.append((cur, tot, msg)))
    assert len(calls2) == 1 and c2["cancelled"] == 1 and len(prog2) == 2 and prog2[1][2] == "S2:cancelled", f"Mid-cancel failed: {c2} {prog2}"
    print("HARVEST_LIVE_CANCEL_OK")
`;
    const probe = execFileSync(pyBin, ['-B', '-c', pyScript], { encoding: 'utf8', timeout: 30_000 });
    assert.match(probe, /HARVEST_LIVE_CANCEL_OK/);
  });
});
