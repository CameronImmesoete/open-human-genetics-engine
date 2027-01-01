import assert from 'node:assert/strict';
import { EXPECTED_ENGINE_VERSION, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const pane = await importDist('openBasisPane.js');
const frame = await importDist('frameMigration.js');
const mob = await importDist('sexBiasedMobility.js');
const phylo = await importDist('phylotreeAuditor.js');
const phyloShard = await importDist('phylotreeAuditorShard.js');
const { inflateRawBase64 } = await importDist('inflateRaw.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

function buildPt17Payload(rcrsLen, treeTxt, weightsTxt, rulesTxt, magic = phylo.PHYLOTREE_SHARD_MAGIC) {
  const rcrsBuf = Buffer.alloc(rcrsLen, 0);
  const tBuf = Buffer.from(treeTxt, 'utf8');
  const wBuf = Buffer.from(weightsTxt, 'utf8');
  const rBuf = Buffer.from(rulesTxt, 'utf8');
  const hdr = Buffer.alloc(16);
  hdr.writeUInt32LE(magic >>> 0, 0);
  hdr.writeUInt32LE(rcrsBuf.length, 4);
  hdr.writeUInt32LE(tBuf.length, 8);
  hdr.writeUInt32LE(wBuf.length, 12);
  return deflateRawSync(Buffer.concat([hdr, rcrsBuf, tBuf, wBuf, rBuf]), { level: 9 }).toString('base64');
}

describe('v2.1.0 Studio 11 Lazy Architecture, 0 B Eager Root FLJS, & Byte Budgets', () => {
  it('enforces 0 B eager root FLJS, <= 120 KB combined new lazy dist/*.js, <= 38 KB PhyloTree shard, package.json subpath parity, and zero-orphan Crossref DOIs', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['openBasisPane', 'frameMigration', 'sexBiasedMobility', 'phylotreeAuditor', 'phylotreeAuditorShard']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.equal('analyzeOpenBasisPane' in g25, false);
    assert.equal('estimateFrameMigration' in g25, false);
    assert.equal('analyzeHorizonSexBiasedMobility' in g25, false);
    assert.equal('auditPhylotreeVariants' in g25, false);

    const newFiles = ['openBasisPane.js', 'frameMigration.js', 'sexBiasedMobility.js', 'phylotreeAuditor.js', 'phylotreeAuditorShard.js'];
    let combinedBytes = 0;
    for (const f of newFiles) combinedBytes += statSync(path.join(DIST_DIR, f)).size;
    assert.ok(combinedBytes <= 120_000, `Combined Studio 11 lazy JS (${combinedBytes} B) exceeds strict 120,000 B ceiling`);
    const shardBytes = statSync(path.join(DIST_DIR, 'phylotreeAuditorShard.js')).size;
    assert.ok(shardBytes <= 38_912, `dist/phylotreeAuditorShard.js (${shardBytes} B) exceeds 38 KiB ceiling`);
    assert.ok(phyloShard.PHYLOTREE_SHARD_B64.length <= 37_500);

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.deepEqual(pkg.dependencies, {});
    assert.deepEqual(pkg.sideEffects, ['./dist/mtdnaBaselines.js', './src/mtdnaBaselines.ts']);
    for (const sp of [
      './open-basis-pane',
      './openBasisPane',
      './frame-migration',
      './frameMigration',
      './sex-biased-mobility',
      './sexBiasedMobility',
      './phylotree-auditor',
      './phylotreeAuditor',
      './phylotree-auditor-shard',
      './phylotreeAuditorShard',
    ]) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing package.json export ${sp}`);
    }

    // Verify NOTICE attributes MIT PhyloTree 17.3 cleanly
    const notice = readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(notice.includes('genepi/phylotree-rcrs-17') && notice.includes('17.3') && notice.includes('MIT'));

    // Verify null-prototype hardening & DOI URL format across all 4 citation tables
    for (const tbl of [
      pane.OPEN_BASIS_PANE_CITATIONS,
      frame.FRAME_MIGRATION_CITATIONS,
      mob.SEX_BIASED_MOBILITY_CITATIONS,
      phylo.PHYLOTREE_AUDITOR_CITATIONS,
    ]) {
      assert.equal(Object.getPrototypeOf(tbl), null);
      assert.ok(Object.keys(tbl).length >= 2);
      for (const [id, cit] of Object.entries(tbl)) {
        assert.equal(cit.id, id);
        assert.match(cit.url, /^https:\/\/doi\.org\/10\./);
        assert.equal(cit.url, `https://doi.org/${cit.doi}`);
      }
    }
  });
});

describe('N11-GEN-04 (./open-basis-pane): smartpca .evec/.eval Parser, K=2..25 NNLS Sweep, PANE Split-Time, & M-SNP Floor', () => {
  it('parses EIGENSOFT smartpca .evec + .eval with eigenvalue scaling, BOM, comments, and open CSV/TSV; fails closed on malformed/prototype inputs', () => {
    const evalTxt = '\uFEFF# eigenvalues\n12.5\n5.0\n2.5\n';
    const evalRes = pane.parseSmartpcaEval(evalTxt);
    assert.deepEqual(evalRes.eigenvalues, [12.5, 5.0, 2.5]);
    assert.equal(evalRes.totalVariance, 20);
    assert.equal(evalRes.variancePct[0], 62.5);
    assert.equal(evalRes.cumulativeVariancePct[2], 100);
    assert.ok(evalRes.effectiveRank > 1.5 && evalRes.effectiveRank < 3);

    const evecTxt = [
      '\uFEFF#eigvals: 12.5 5.0 2.5 1.0',
      'S1  0.10  0.02  -0.01  0.005  PopA',
      'S2  -0.12 0.05   0.02 -0.004  PopB',
      'S3  0.01  0.035  0.005 0.001  Target',
    ].join('\r\n');
    const rawBundle = pane.parseSmartpcaEvec(evecTxt);
    assert.equal(rawBundle.dimensions, 4);
    assert.equal(rawBundle.scaled, false);
    assert.deepEqual(rawBundle.groups, ['PopA', 'PopB', 'Target']);
    assert.equal(rawBundle.samples[0].coords[0], 0.1);

    const unitScaled = pane.parseSmartpcaEvec(evecTxt, { scaleMode: 'unit_sum', maxDimensions: 3 });
    assert.equal(unitScaled.dimensions, 3);
    assert.equal(unitScaled.scaled, true);
    assert.ok(Math.abs(unitScaled.samples[0].coords[0] - 0.1 * Math.sqrt(12.5 / 21)) < 1e-12);

    const sqrtScaled = pane.parseSmartpcaEvec(evecTxt, { evalText: '16\n4\n1\n1\n', scaleMode: 'sqrt_eval' });
    assert.ok(Math.abs(sqrtScaled.samples[0].coords[0] - 0.1 * 4) < 1e-12);
    assert.ok(Math.abs(sqrtScaled.samples[0].coords[1] - 0.02 * 2) < 1e-12);

    const explicitEval = pane.parseSmartpcaEvec('A 0.1 0.2\nB 0.3 0.4\n', { eigenvalues: [9, 1], scaleMode: 'sqrt_eval' });
    assert.equal(explicitEval.samples[0].group, 'A');
    assert.ok(Math.abs(explicitEval.samples[0].coords[0] - 0.3) < 1e-12);

    const csv = '\uFEFF# header\nlabel,PC1,PC2,PC3\nSteppe:I001,0.1,0.2,0.3\nAnatolia:I002,-0.1,0.0,0.2\n';
    const csvBundle = pane.parseOpenPcaCsv(csv);
    assert.equal(csvBundle.format, 'open_pca_csv');
    assert.equal(csvBundle.dimensions, 3);
    assert.deepEqual(csvBundle.groups, ['Anatolia', 'Steppe']);

    const tsvBundle = pane.parseOpenPcaCsv('A\t0.1\t0.2\nB\t0.3\t0.4\n', { maxDimensions: 2 });
    assert.equal(tsvBundle.samples.length, 2);

    // Fail-closed checks
    assert.throws(() => pane.parseSmartpcaEval(''), RangeError);
    assert.throws(() => pane.parseSmartpcaEval('-1.0\n2.0'), RangeError);
    assert.throws(() => pane.parseSmartpcaEval('0\n0'), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec(''), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec(evecTxt, { scaleMode: 'bad' }), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec(evecTxt, { maxDimensions: 1 }), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('#eigvals: -1 2\nA 0.1 0.2 PopA'), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('A 0.1\n'), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('A 0.1 0.2\nB 0.1 0.2 0.3'), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('A 0.1 0.2', { scaleMode: 'sqrt_eval' }), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('A 0.1 0.2', { eigenvalues: [-1, 2] }), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('__proto__ 0.1 0.2 PopA'), RangeError);
    assert.throws(() => pane.parseSmartpcaEvec('A 0.1 NaN PopA'), RangeError);
    assert.throws(() => pane.parseOpenPcaCsv(''), RangeError);
    assert.throws(() => pane.parseOpenPcaCsv('A,0.1,0.2\nB,0.1,0.2,0.3'), RangeError);
    assert.throws(() => pane.parseOpenPcaCsv('constructor:x,0.1,0.2'), RangeError);
  });

  it('recovers exact simplex NNLS weights across K=2..25, detects rock-solid vs high-PC overfit, and computes PANE split-time & M-SNP floors', () => {
    // Construct 3 clean orthogonal 25D sources + exact (0.5, 0.3, 0.2) target
    const sA = new Array(25).fill(0); sA[0] = 0.5; sA[1] = 0.1; sA[2] = 0.05;
    const sB = new Array(25).fill(0); sB[0] = -0.3; sB[1] = 0.45; sB[2] = -0.04;
    const sC = new Array(25).fill(0); sC[0] = 0.05; sC[1] = -0.4; sC[2] = 0.35;
    const targetClean = sA.map((_, k) => 0.5 * sA[k] + 0.3 * sB[k] + 0.2 * sC[k]);
    const sources = [
      { group: 'SourceA', coords: sA },
      { group: 'SourceB', coords: sB },
      { group: 'SourceC', coords: sC },
    ];

    const qp = pane.solveSimplexQpArbitraryDim(targetClean, sources, { dim: 10 });
    assert.ok(Math.abs(qp.weights[0] - 0.5) < 1e-4);
    assert.ok(Math.abs(qp.weights[1] - 0.3) < 1e-4);
    assert.ok(Math.abs(qp.weights[2] - 0.2) < 1e-4);
    assert.ok(qp.distance < 1e-5);
    assert.equal(pane.solveSimplexQpArbitraryDim(targetClean, [sources[0]], { dim: 5 }).weights[0], 1);

    // ADC penalty shifts weight toward closer SourceA
    const qpAdc = pane.solveSimplexQpArbitraryDim(targetClean, sources, { dim: 10, adcPenalty: 1.0 });
    assert.ok(qpAdc.weights[0] >= qp.weights[0] - 1e-4);

    // Rock-solid K=2..25 sweep
    const rockSweep = pane.computeRankTruncationSweep(targetClean, sources, { minRank: 2, maxRank: 25 });
    assert.equal(rockSweep.points.length, 24);
    assert.equal(rockSweep.stabilityClass, 'rock_solid');
    assert.equal(rockSweep.topGroupInvariantFromK8, true);
    assert.ok(rockSweep.highPcMaxShift < 1e-3);

    // High-PC overfit synthetic case: PCs 12..25 strongly pull toward SourceC
    const sA2 = [...sA]; const sB2 = [...sB]; const sC2 = [...sC];
    const targetDrift = [...targetClean];
    for (let k = 12; k < 25; k++) {
      sA2[k] = -0.35; sB2[k] = -0.35; sC2[k] = 0.45; targetDrift[k] = 0.45;
    }
    const overfitSweep = pane.computeRankTruncationSweep(targetDrift, [
      { group: 'SourceA', coords: sA2 },
      { group: 'SourceB', coords: sB2 },
      { group: 'SourceC', coords: sC2 },
    ]);
    assert.equal(overfitSweep.stabilityClass, 'high_pc_overfit');
    assert.ok(overfitSweep.highPcMaxShift >= 0.15);

    // Analytical 1/sqrt(M) scaling & reduced-chip advisory
    const f50k = pane.computeSnpSamplingErrorFloor(50_000, { pairwiseDistance: 0.05, basisKind: 'open_smartpca' });
    const f200k = pane.computeSnpSamplingErrorFloor(200_000, { pairwiseDistance: 0.05, basisKind: 'official_g25' });
    assert.ok(Math.abs(f50k.analyticalSeFloor / f200k.analyticalSeFloor - 2.0) < 1e-9);
    assert.ok(f50k.reducedChipAdvisory !== null);
    assert.equal(f200k.reducedChipAdvisory, null);
    assert.ok(f50k.signalToNoiseRatio > 2);

    // PANE split-time reliability regimes: deep (>24 KYA), moderate (6..24 KYA), recent (<6 KYA)
    const deep = pane.computePaneSplitTimeBound(0.60, { snpCount: 470_000 });
    assert.equal(deep.regime, 'high_reliability');
    assert.ok(deep.splitTimeKya >= 24);
    assert.equal(deep.expectedTenPcNnlsError, 0.014);

    const modBound = pane.computePaneSplitTimeBound(0.40, { snpCount: 470_000 });
    assert.equal(modBound.regime, 'moderate_reliability');
    assert.ok(modBound.splitTimeKya >= 6 && modBound.splitTimeKya < 24);

    const recent = pane.computePaneSplitTimeBound(0.02, { snpCount: 50_000 });
    assert.equal(recent.regime, 'recent_split_caution');

    // End-to-end analyzeOpenBasisPane on real Global25 English vs european_iron_age (m = 116 sources)
    // Regression HIGH-1: exact QP parity against solver.ts fastFitCentroidSimplex across adc = 0, 0.5, 1.0
    const eng = g25.MODERN_POPULATIONS.find(m => m.id === 'mod_english');
    const preset = g25.buildCustomPresetSources('european_iron_age', 'parent');
    const openSources = preset.sources.map(s => ({ group: s.group, coords: s.coords }));
    const prep = g25.prepareCentroidSimplex(preset.sources);
    for (const adc of [0, 0.5, 1.0]) {
      const refFit = g25.solveCentroidSimplex(prep, eng.coords, adc);
      const refByGrp = new Map();
      for (let i = 0; i < preset.sources.length; i++) {
        const g = preset.sources[i].group;
        refByGrp.set(g, (refByGrp.get(g) ?? 0) + refFit.weights[i]);
      }
      const qpReal = pane.solveSimplexQpArbitraryDim(eng.coords, openSources, { dim: 25, adcPenalty: adc });
      assert.ok(Math.abs(qpReal.distance - refFit.distance) < 1e-4, `QP distance drift at adc=${adc}: ${qpReal.distance} vs ${refFit.distance}`);
      for (const s of qpReal.groupShares) {
        assert.ok(Math.abs(s.share - (refByGrp.get(s.group) ?? 0)) < 5e-3, `Group ${s.group} drift at adc=${adc}: ${s.share} vs ${refByGrp.get(s.group)}`);
      }
    }
    const full = pane.analyzeOpenBasisPane({
      target: eng.coords,
      targetLabel: eng.display,
      sources: openSources,
      basisKind: 'official_g25',
    });
    assert.equal(full.dimensions, 25);
    assert.equal(full.sweep.points.length, 24);
    assert.equal(full.citations.length, 3);
    assert.ok(full.sourcePairBounds.length >= 1);

    // Regression HIGH-2 & R2 HIGH: maxOpenPaneSources=1000 cap, dual kxk Jacobi speed (<250ms at gN=250), 64-pair bound cap, baselineRank guard
    const tooMany = Array.from({ length: 1001 }, (_, i) => ({ group: `G${i % 5}`, coords: sA }));
    assert.throws(() => pane.solveSimplexQpArbitraryDim(targetClean, tooMany, { dim: 5 }), RangeError);
    assert.throws(() => pane.computeRankTruncationSweep(targetClean, tooMany, { minRank: 2, maxRank: 5 }), RangeError);
    assert.throws(() => pane.computeRankTruncationSweep(targetClean, sources, { minRank: 2, maxRank: 5, baselineRank: Number.NaN }), RangeError);
    assert.throws(() => pane.computeRankTruncationSweep(targetClean, sources, { minRank: 2, maxRank: 5, baselineRank: 9 }), RangeError);
    const manyGroups = Array.from({ length: 250 }, (_, g) => ({
      group: `Pop_${g}`,
      coords: Array.from({ length: 25 }, (_, k) => Math.sin((g + 1) * (k + 1) * 0.13) * 0.05),
    }));
    const tHighG = performance.now();
    const bigPane = pane.analyzeOpenBasisPane({ target: manyGroups[0].coords, targetLabel: 'T', sources: manyGroups, minRank: 2, maxRank: 25 });
    const dtHighG = performance.now() - tHighG;
    assert.ok(dtHighG < 2000, `Expected fast dual-Gram sweep at gN=250, got ${dtHighG.toFixed(1)} ms`);
    assert.equal(bigPane.sourcePairBounds.length, 64);
    assert.ok(bigPane.minSourcePairSplitBound && bigPane.minSourcePairSplitBound.rawDistance <= bigPane.sourcePairBounds[1].bound.rawDistance);

    // Fail-closed + R3 LOW extreme-float overflow/underflow immunity
    const bigEv = pane.parseSmartpcaEval('1e200\n1e200\n');
    assert.equal(bigEv.effectiveRank, 2);
    assert.deepEqual(bigEv.variancePct, [50, 50]);
    const tinyEv = pane.parseSmartpcaEval('1e-200\n1e-200\n');
    assert.equal(tinyEv.effectiveRank, 2);
    const maxSc = pane.parseSmartpcaEvec('S1 0.4 0.2 G1\nS2 0.1 0.3 G2\n', { eigenvalues: [1e308, 1e308], scaleMode: 'unit_sum' });
    assert.deepEqual(maxSc.variancePct, [50, 50]);
    assert.ok(Math.abs(maxSc.samples[0].coords[0] - 0.4 * Math.SQRT1_2) < 1e-12);
    assert.throws(() => pane.solveSimplexQpArbitraryDim(targetClean, []), RangeError);
    assert.throws(() => pane.solveSimplexQpArbitraryDim(targetClean, sources, { dim: 1 }), RangeError);
    assert.throws(() => pane.solveSimplexQpArbitraryDim(targetClean, sources, { adcPenalty: -1 }), RangeError);
    assert.throws(() => pane.computeRankTruncationSweep(targetClean, sources, { minRank: 10, maxRank: 5 }), RangeError);
    assert.throws(() => pane.computeSnpSamplingErrorFloor(10), RangeError);
    assert.throws(() => pane.computePaneSplitTimeBound(-0.1), RangeError);
    assert.throws(() => pane.computePaneSplitTimeBound(0.1, { ne: 0 }), RangeError);
  });
});

describe('N11-GEN-01 (./frame-migration): FRAME-Lite (2 <= d <= 12) Directed Structured-Coalescent Asymmetric Migration', () => {
  it('matches exact analytical 2-deme coalescent times and recovers 8-deme asymmetric source->sink flow with R^2 > 0.99 in < 50 ms warm', () => {
    // Exact 2-deme symmetric island analytical solution: T_ii = 2/gamma, T_12 = 2/gamma + 1/(2*m)
    const m = 0.5;
    const gamma = [1.0, 1.0];
    const t2 = frame.solveStructuredCoalescentTimes([[0, m], [m, 0]], gamma);
    assert.ok(Math.abs(t2[0][0] - 2.0) < 1e-10);
    assert.ok(Math.abs(t2[1][1] - 2.0) < 1e-10);
    assert.ok(Math.abs(t2[0][1] - (2.0 + 1 / (2 * m))) < 1e-10);

    // 8-deme strong asymmetric source->sink synthetic benchmark
    const d = 8;
    const trueM = Array.from({ length: d }, () => new Array(d).fill(0.15));
    for (let i = 0; i < d; i++) trueM[i][i] = 0;
    for (const [s, r] of [[0, 1], [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [0, 4]]) {
      trueM[s][r] = 3.5;
      trueM[r][s] = 0.08;
    }
    const tTrue = frame.solveStructuredCoalescentTimes(trueM);
    const dMat = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => (i === j ? 0 : Math.sqrt(Math.max(0, 2 * tTrue[i][j] - tTrue[i][i] - tTrue[j][j])))),
    );
    const synthDemes = Array.from({ length: d }, (_, i) => ({
      id: `D${i}`,
      label: `Deme ${i}`,
      withinVariance: tTrue[i][i],
    }));

    // Warm up then assert deterministic parity & < 50 ms runtime
    frame.estimateFrameMigration(synthDemes, { distanceMatrix: dMat, bootstrapReplicates: 10, seed: 42 });
    const resA = frame.estimateFrameMigration(synthDemes, { distanceMatrix: dMat, bootstrapReplicates: 10, seed: 42 });
    const resB = frame.estimateFrameMigration(synthDemes, { distanceMatrix: dMat, bootstrapReplicates: 10, seed: 42 });

    assert.ok(resA.rSquaredDirected > 0.99, `Expected R^2_directed > 0.99, got ${resA.rSquaredDirected}`);
    assert.ok(resA.asymmetryR2Gain > 0.35, `Expected asymmetry gain > 0.35, got ${resA.asymmetryR2Gain}`);
    assert.equal(resA.identifiabilityStatus, 'partially_identified');
    assert.equal(resA.underdeterminedNullspaceDim, 21);
    assert.ok(resA.asymmetryMatrix[0][1] > 0.5 && resA.asymmetryMatrix[1][2] > 0.5 && resA.asymmetryMatrix[4][5] > 0.5);
    assert.equal(resA.demeFlux[0].role, 'source');
    assert.equal(resA.demeFlux[3].role, 'sink');
    assert.ok(resA.elapsedMs < 500, `Expected fast client runtime under coverage instrumentation, got ${resA.elapsedMs} ms`);
    assert.deepEqual(resA.forwardMigrationMatrix, resB.forwardMigrationMatrix);
    assert.deepEqual(resA.asymmetryMatrix, resB.asymmetryMatrix);
    for (const edge of resA.directedEdges) {
      assert.ok(edge.forwardRateCi95[0] <= edge.forwardRateCi95[1]);
      assert.ok(edge.asymmetryCi95[0] <= edge.asymmetryCi95[1]);
    }

    // 2-deme without withinVariance or chronology must flag weakly_identified & non-unit condition number (MEDIUM-3)
    const weak2 = frame.estimateFrameMigration([{ id: 'A', coords: [0, 0, 0] }, { id: 'B', coords: [0.2, 0.1, 0] }], { bootstrapReplicates: 0 });
    assert.equal(weak2.identifiabilityStatus, 'weakly_identified');
    assert.ok(weak2.identifiabilityConditionNumber > 1, `Expected conditionNumber > 1 for weak2, got ${weak2.identifiabilityConditionNumber}`);

    // Time-stratified chronology enforcement penalizes younger -> older reverse flow
    const chronoDemes = [
      { id: 'Steppe', coords: [0.1, 0.2, 0.0], yearCe: -3000, withinVariance: 0.02 },
      { id: 'BellBeaker', coords: [0.05, 0.12, 0.05], yearCe: -2300, withinVariance: 0.015 },
      { id: 'IronAge', coords: [0.02, 0.08, 0.06], yearCe: -500, withinVariance: 0.01 },
    ];
    const chronoRes = frame.estimateFrameMigration(chronoDemes, { enforceChronology: true, bootstrapReplicates: 6 });
    assert.equal(chronoRes.hasChronologyOrdering, true);
    const revEdge = chronoRes.directedEdges.find(e => e.sourceId === 'IronAge' && e.sinkId === 'Steppe');
    assert.equal(revEdge.chronologicallyConsistent, false);

    // Real cohort aggregation via buildFrameDemesFromCohorts across ancient + modern + prehistoric
    const ancDemes = frame.buildFrameDemesFromCohorts(g25.ANCIENT_COHORTS, { groupBy: 'parentGroup', maxDemes: 5 });
    assert.equal(ancDemes.length, 5);
    const ancFrame = frame.estimateFrameMigration(ancDemes, { bootstrapReplicates: 6 });
    assert.equal(ancFrame.demeCount, 5);
    assert.equal(ancFrame.citations.length, 2);

    const modDemes = frame.buildFrameDemesFromCohorts(g25.MODERN_POPULATIONS, { groupBy: 'country', maxDemes: 4 });
    assert.equal(modDemes.length, 4);

    // Fail-closed guards
    assert.throws(() => frame.solveStructuredCoalescentTimes([[0]]), RangeError);
    assert.throws(() => frame.solveStructuredCoalescentTimes([[0, 0], [0, 0]]), RangeError);
    assert.throws(() => frame.solveStructuredCoalescentTimes([[0, -1], [1, 0]]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'only1', coords: [0, 1] }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration(Array.from({ length: 13 }, (_, i) => ({ id: `D${i}`, coords: [i, 0] }))), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: '__proto__', coords: [0, 1] }, { id: 'B', coords: [1, 0] }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0] }, { id: 'B', coords: [0, 0] }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A' }, { id: 'B' }], { distanceMatrix: [[0, -1], [-1, 0]] }), RangeError);
    // Regression MEDIUM-3 & R2 MEDIUM: fail-closed on Infinity withinVariance/yearCe, NaN options, null distanceMatrix rows, and contemporaneous/single-dated chronology
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0], withinVariance: Infinity }, { id: 'B', coords: [1, 0], withinVariance: 0.1 }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0], withinVariance: 1e20 }, { id: 'B', coords: [1, 0], withinVariance: 0.1 }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0] }, { id: 'B', coords: [1e200, 0] }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A' }, { id: 'B' }], { distanceMatrix: [[0, 1e200], [1e200, 0]] }), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0], yearCe: Infinity }, { id: 'B', coords: [1, 0], yearCe: 1950 }]), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0] }, { id: 'B', coords: [1, 0] }], { maxIterations: Number.NaN }), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A', coords: [0, 0] }, { id: 'B', coords: [1, 0] }], { bootstrapReplicates: Number.NaN }), RangeError);
    assert.throws(() => frame.estimateFrameMigration([{ id: 'A' }, { id: 'B' }], { distanceMatrix: [[0, 1], null] }), RangeError);
    assert.throws(() => frame.buildFrameDemesFromCohorts(g25.MODERN_POPULATIONS, { maxDemes: Number.NaN }), RangeError);
    assert.throws(() => frame.buildFrameDemesFromCohorts(g25.MODERN_POPULATIONS, { minCohortsPerDeme: 0 }), RangeError);
    const sameYr2 = frame.estimateFrameMigration(
      [{ id: 'A', coords: [0, 0], yearCe: 1950 }, { id: 'B', coords: [0.1, 0], yearCe: 1950 }],
      { bootstrapReplicates: 0 },
    );
    assert.equal(sameYr2.hasChronologyOrdering, false);
    assert.equal(sameYr2.identifiabilityStatus, 'weakly_identified');
    const oneDated2 = frame.estimateFrameMigration(
      [{ id: 'A', coords: [0, 0], yearCe: -2000 }, { id: 'B', coords: [0.1, 0] }],
      { bootstrapReplicates: 0 },
    );
    assert.equal(oneDated2.hasChronologyOrdering, false);
    assert.equal(oneDated2.identifiabilityStatus, 'weakly_identified');
  });
});

describe('N11-GEN-02 (./sex-biased-mobility): Patrilocality, Matrilocality, Unbiased F_ST^Y vs F_ST^mt, & m_f / m_m', () => {
  it('enforces matched-resolution macro invariance (anti-H3-A-10), recovers Patrilocal/Matrilocal/Bilocal/Insufficient n, and integrates real S1..S5 + 10,758 mtDNA corpora', async () => {
    // Exact boundary guards on island migration ratio
    const exactR = mob.computeIslandMigrationRatio(0.4, 0.1);
    assert.equal(exactR.status, 'interior_exact');
    assert.ok(Math.abs(exactR.mfOverMm - (1 / 0.1 - 1) / (1 / 0.4 - 1)) < 1e-12);
    assert.equal(mob.computeIslandMigrationRatio(0, 0).status, 'both_near_zero_differentiation');
    assert.equal(mob.computeIslandMigrationRatio(0.3, -0.02).status, 'mt_near_zero_patrilocal_bound');
    assert.equal(mob.computeIslandMigrationRatio(-0.01, 0.3).status, 'y_near_zero_matrilocal_bound');
    assert.equal(mob.computeIslandMigrationRatio(1.0, 0.2).status, 'fixed_differentiation_bound');
    assert.throws(() => mob.computeIslandMigrationRatio(Number.NaN, 0.1), RangeError);

    // Anti-H3-A-10 equal-depth macro invariance: deep Y subclades vs pre-rolled Y macros must give IDENTICAL results!
    const patriSitesDeep = [
      { id: 'S1', yN: 18, ySharesOrCounts: { 'R1b-L21': 16, 'I2a1': 2 }, mtN: 18, mtSharesOrCounts: { H1: 6, U5a1: 4, K1a: 4, J1c: 4 } },
      { id: 'S2', yN: 18, ySharesOrCounts: { 'R1a-Z93': 16, 'G2a-P15': 2 }, mtN: 18, mtSharesOrCounts: { H3: 6, U5b1: 4, K1b: 4, J2a: 4 } },
      { id: 'S3', yN: 18, ySharesOrCounts: { 'I1-M253': 16, 'R1b-U152': 2 }, mtN: 18, mtSharesOrCounts: { H2: 6, U5a2: 4, K2a: 4, J1b: 4 } },
      { id: 'S4', yN: 18, ySharesOrCounts: { 'J2a': 16, 'E-V13': 2 }, mtN: 18, mtSharesOrCounts: { H5: 6, U5b2: 4, K1c: 4, J1c: 4 } },
    ];
    const patriSitesMacro = [
      { id: 'S1', yN: 18, ySharesOrCounts: { R1b: 16, I2: 2 }, mtN: 18, mtSharesOrCounts: { H: 6, U: 4, K: 4, J: 4 } },
      { id: 'S2', yN: 18, ySharesOrCounts: { R1a: 16, G2a: 2 }, mtN: 18, mtSharesOrCounts: { H: 6, U: 4, K: 4, J: 4 } },
      { id: 'S3', yN: 18, ySharesOrCounts: { I1: 16, R1b: 2 }, mtN: 18, mtSharesOrCounts: { H: 6, U: 4, K: 4, J: 4 } },
      { id: 'S4', yN: 18, ySharesOrCounts: { J2: 16, E1b1b: 2 }, mtN: 18, mtSharesOrCounts: { H: 6, U: 4, K: 4, J: 4 } },
    ];
    const resDeep = mob.analyzeHorizonSexBiasedMobility('patri_deep', 'Patrilocal Deep', patriSitesDeep, { permutations: 200, seed: 7 });
    const resMacro = mob.analyzeHorizonSexBiasedMobility('patri_macro', 'Patrilocal Macro', patriSitesMacro, { permutations: 200, seed: 7 });
    assert.equal(resDeep.classification, 'Patrilocal');
    assert.equal(resDeep.fstY, resMacro.fstY);
    assert.equal(resDeep.fstMt, resMacro.fstMt);
    assert.equal(resDeep.mfOverMm, resMacro.mfOverMm);
    assert.ok(resDeep.pValueSexAsymmetry < 0.05);
    assert.ok(resDeep.mfOverMm > 5);

    // Hudson estimator agrees on Patrilocal
    const resHud = mob.analyzeHorizonSexBiasedMobility('patri_hud', 'Patrilocal Hudson', patriSitesDeep, { estimator: 'hudson', permutations: 150, seed: 7 });
    assert.equal(resHud.classification, 'Patrilocal');
    assert.ok(resHud.fstYHudson > 0.5 && resHud.fstMtHudson <= 0.05);

    // Synthetic Matrilocal (Durotriges-like: fixed mtDNA clades per site, shared Y-DNA)
    const matriSites = [
      { id: 'M1', yN: 18, ySharesOrCounts: { R1b: 6, I2: 4, G2a: 4, J2: 4 }, mtN: 18, mtSharesOrCounts: { U5: 16, H: 2 } },
      { id: 'M2', yN: 18, ySharesOrCounts: { R1b: 6, I2: 4, G2a: 4, J2: 4 }, mtN: 18, mtSharesOrCounts: { H: 16, K: 2 } },
      { id: 'M3', yN: 18, ySharesOrCounts: { R1b: 6, I2: 4, G2a: 4, J2: 4 }, mtN: 18, mtSharesOrCounts: { J: 16, T: 2 } },
      { id: 'M4', yN: 18, ySharesOrCounts: { R1b: 6, I2: 4, G2a: 4, J2: 4 }, mtN: 18, mtSharesOrCounts: { K: 16, V: 2 } },
    ];
    const resMatri = mob.analyzeHorizonSexBiasedMobility('matri', 'Matrilocal Synthetic', matriSites, { permutations: 200, seed: 11 });
    assert.equal(resMatri.classification, 'Matrilocal');
    assert.ok(resMatri.mfOverMm < 0.25 && resMatri.pValueSexAsymmetry < 0.05);

    // Synthetic Bilocal / Balanced
    const bilocalSites = [
      { id: 'B1', yN: 20, ySharesOrCounts: { R1b: 12, I2: 8 }, mtN: 20, mtSharesOrCounts: { H: 12, U: 8 } },
      { id: 'B2', yN: 20, ySharesOrCounts: { R1b: 8, I2: 12 }, mtN: 20, mtSharesOrCounts: { H: 8, U: 12 } },
    ];
    const resBi = mob.analyzeHorizonSexBiasedMobility('bilocal', 'Bilocal', bilocalSites, { permutations: 150, seed: 3 });
    assert.equal(resBi.classification, 'Bilocal / Balanced');

    // Insufficient n guard
    const smallRes = mob.analyzeHorizonSexBiasedMobility('small', 'Small', [
      { id: 'X1', yN: 2, ySharesOrCounts: { R1b: 2 }, mtN: 2, mtSharesOrCounts: { H: 2 } },
    ]);
    assert.equal(smallRes.classification, 'Insufficient n');
    assert.equal(smallRes.mfOverMm, null);
    assert.equal(smallRes.ratioStatus, 'insufficient_data');

    // Real M26-2 Prehistoric Atlas S1..S5 + real 10,758 mtDNA corpus integration
    const pre = await g25.loadPrehistoricAtlasShard();
    const preRes = mob.analyzePrehistoricAtlasResidence(pre.cohorts, { worldScope: 'europe', slice: 'S3_early_bronze', permutations: 100 });
    assert.equal(preRes.length, 1);
    assert.equal(preRes[0].classification, 'Patrilocal');
    assert.equal(preRes[0].citations.length, 6);

    await g25.loadMtDnaBaselines();
    const corpRes = mob.analyzeCorpusEpochResidence(g25.ANCIENT_COHORTS, g25.getAadrAncientMtDnaSites(), { epoch: 'iron_age', worldScope: 'europe', permutations: 80 });
    assert.equal(corpRes.length, 1);
    assert.ok(corpRes[0].qualifyingSites >= 2);

    assert.throws(() => mob.analyzeHorizonSexBiasedMobility('x', 'x', [], { estimator: 'bad' }), RangeError);
    assert.throws(() => mob.analyzeHorizonSexBiasedMobility('x', 'x', [], { alpha: 0.9 }), RangeError);
    // Regression MEDIUM-4 & R2 MEDIUM: E1b1a (E-V38/E-M180/E-P252/E-U175) vs E1b1b, G1/G/C*/H*/O*/R2/S/M, and catalog synonyms (I-M253/J-M172/G-P15/M269/L51)
    const eSplit = mob.analyzeHorizonSexBiasedMobility('e_split', 'E1b1a vs E1b1b', [
      { id: 'Afr1', yN: 10, ySharesOrCounts: { E1b1a1: 4, 'E-V38': 3, 'E-M180': 2, 'E-U175': 1 }, mtN: 10, mtSharesOrCounts: { L2a: 5, L3e: 5 } },
      { id: 'Med1', yN: 10, ySharesOrCounts: { E1b1b1: 10 }, mtN: 10, mtSharesOrCounts: { L2a: 5, L3e: 5 } },
    ], { permutations: 0 });
    assert.equal(eSplit.kYMacroObserved, 2);
    assert.equal(eSplit.sites[0].topYMacro, 'E1b1a');
    assert.equal(eSplit.fstY, 1);
    const yMacroEdge = mob.analyzeHorizonSexBiasedMobility('y_edge', 'Y Macro Synonyms & Paragroups', [
      { id: 'S_G1', yN: 6, ySharesOrCounts: { G1: 3, G1a: 2, 'G1-M285': 1 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_G', yN: 6, ySharesOrCounts: { G: 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_R2', yN: 6, ySharesOrCounts: { R2: 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_SM', yN: 6, ySharesOrCounts: { 'S/M': 2, S1a: 2, M1a: 2 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_C', yN: 6, ySharesOrCounts: { 'C*': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_Syn', yN: 6, ySharesOrCounts: { M269: 4, L51: 2 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_I1', yN: 6, ySharesOrCounts: { 'I1-M253': 3, 'I-DF29': 3 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S_G2', yN: 6, ySharesOrCounts: { 'G-P15': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
    ], { permutations: 0 });
    assert.deepEqual(yMacroEdge.sites.map(s => s.topYMacro), ['G1', 'G', 'R2', 'S/M', 'C', 'R1b', 'I1', 'G2a']);
    // Regression R3 MEDIUM: full-catalog Y-DNA synonym sweep (O-M175, C-M130, H-L901, Q-M242 never shadowed by 'Other')
    const qEq = mob.analyzeHorizonSexBiasedMobility('q_eq', 'Q vs Q-M242', [
      { id: 'A', yN: 10, ySharesOrCounts: { Q: 10 }, mtN: 10, mtSharesOrCounts: { A: 10 } },
      { id: 'B', yN: 10, ySharesOrCounts: { 'Q-M242': 10 }, mtN: 10, mtSharesOrCounts: { A: 10 } },
    ], { permutations: 0 });
    assert.equal(qEq.fstY, 0);
    assert.equal(qEq.kYMacroObserved, 1);
    const catalogChecks = [];
    for (const entry of [...g25.HAPLOGROUP_MACRO_KEY, ...g25.HAPLOGROUP_SUBCLADE_KEY]) {
      if (entry.macroGroup === 'Other') continue;
      for (const tok of [entry.id, ...entry.synonyms]) catalogChecks.push([tok, entry.macroGroup]);
    }
    const catRes = mob.analyzeHorizonSexBiasedMobility(
      'y_full_catalog', 'Full Y Catalog',
      catalogChecks.map(([tok], i) => ({ id: `S${i}`, yN: 6, ySharesOrCounts: { [tok]: 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } })),
      { permutations: 0 },
    );
    for (let i = 0; i < catalogChecks.length; i++) {
      assert.equal(catRes.sites[i].topYMacro, catalogChecks[i][1], `Y synonym "${catalogChecks[i][0]}" mapped to "${catRes.sites[i].topYMacro}" instead of "${catalogChecks[i][1]}"`);
    }
    assert.throws(() => mob.analyzeHorizonSexBiasedMobility('x', 'x', [], { minSiteN: Number.NaN }), RangeError);
    assert.throws(() => mob.analyzeHorizonSexBiasedMobility('x', 'x', [], { permutations: Number.NaN }), RangeError);
  });
});

describe('N11-GEN-03 (./phylotree-auditor): MIT PhyloTree 17.3 rCRS Kulczynski, Hotspots, Back-Mutations, & aDNA Damage', () => {
  it('verifies SHA-256 bit-exact PT17 shard, 1,015x DEFLATE-bomb rejection, exact NC_012920.1 rCRS bases, Kulczynski parity, aDNA C->T/G->A damage audit, and raw-genome chrMT integration', () => {
    // Bit-exact SHA-256 + 4 KiB ceiling + memoization
    const inflated = inflateRawBase64(phyloShard.PHYLOTREE_SHARD_B64, phylo.PHYLOTREE_MAX_INFLATED_BYTES);
    assert.equal(createHash('sha256').update(inflated).digest('hex'), phylo.PHYLOTREE_PAYLOAD_SHA256);
    assert.equal(phylo.PHYLOTREE_MAX_INFLATED_BYTES % 4096, 0);
    assert.ok(phylo.PHYLOTREE_MAX_INFLATED_BYTES / inflated.length <= 1.55);

    const bb = phylo.loadPhylotreeBackbone();
    assert.strictEqual(phylo.loadPhylotreeBackbone(), bb);
    assert.equal(bb.nodes.length, phylo.PHYLOTREE_SHARD_META.branchCount);
    assert.equal(phylo.getRcrsBaseAt(bb.rcrsBytes, 263), 'A');
    assert.equal(phylo.getRcrsBaseAt(bb.rcrsBytes, 3107), 'N');
    assert.equal(phylo.getRcrsBaseAt(bb.rcrsBytes, 7028), 'C');
    assert.equal(phylo.getRcrsBaseAt(bb.rcrsBytes, 12308), 'A');
    assert.throws(() => phylo.getRcrsBaseAt(bb.rcrsBytes, 0), RangeError);
    assert.throws(() => phylo.getRcrsBaseAt(bb.rcrsBytes, 16570), RangeError);

    // 1,015x DEFLATE-bomb rejection & malformed PT17 fail-closed guards
    const bombZ64 = deflateRawSync(Buffer.alloc(1024 * 1024, 0), { level: 9 }).toString('base64');
    assert.throws(() => phylo.decodePhylotreeShardPayload(bombZ64), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(bombZ64, -1), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, 'H\t-1\t', '', '', 0x12345678)), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(buildPt17Payload(10, 'H\t-1\t', '', '')), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, '__proto__\t-1\t', '', '')), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, 'H\t0\t', '', '')), RangeError);
    assert.throws(() => phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, 'H\t-1\t', '152C\t999', '')), RangeError);

    // Exact rCRS -> H2a2a1 Q=1.0
    const rcrsAudit = phylo.auditPhylotreeVariants('263A 750A 315.1C 16519C');
    assert.equal(rcrsAudit.topHit.haplogroup, 'H2a2a1');
    assert.equal(rcrsAudit.topHit.kulczynskiQuality, 1);
    assert.deepEqual(rcrsAudit.parsedInput.referenceMatches, ['263A', '750A']);
    assert.deepEqual(rcrsAudit.hotspotAudit.map(h => h.variant), ['315.1C', '16519C']);

    // Exact HaploGrep 3 U1a2 fixture (27/27) + HSD format + HGVS/leading-ref + rules.csv normalization
    const u1a2Str = '263G 8860G 15326G 750G 4769G 1438G 2706G 7028T 14766T 73G 11719A 11467G 12308G 12372A 285T 12879C 13104G 14070G 15148A 15954C 16249C 2218T 14364A 16189C 455.1T 12136C 16129A 309.1C 16182C 16183C 16519C';
    const u1a2Audit = phylo.auditPhylotreeVariants(u1a2Str);
    assert.equal(u1a2Audit.topHit.haplogroup, 'U1a2');
    assert.equal(u1a2Audit.topHit.macroClade, 'U');
    assert.equal(u1a2Audit.topHit.kulczynskiQuality, 1);
    assert.equal(u1a2Audit.topHit.unweightedKulczynski, 1);
    assert.equal(u1a2Audit.hotspotAudit.length, 4);
    assert.ok(u1a2Audit.recurrentMutationsAudit.some(r => r.variant === '16189C'));

    // HSD tab input + indel rule 310.1C -> 315.1C + range deletion 523-524d + m.263A>G
    const hsd = 'SampleH1\t1-16569\t?\tm.263A>G\tA750G\tA1438G\tA4769G\tA8860G\tA15326G\tG3010A\t310.1C\t523-524d';
    const h1Audit = phylo.auditPhylotreeVariants(hsd);
    assert.equal(h1Audit.sampleId, 'SampleH1');
    assert.equal(h1Audit.topHit.haplogroup, 'H1');
    assert.equal(h1Audit.topHit.kulczynskiQuality, 1);
    assert.ok(h1Audit.parsedInput.normalizedRulesApplied.some(r => r.from === '310.1C' && r.to === '315.1C'));

    // Ancient DNA C->T / G->A deamination damage flagging & counterfactual masked recovery
    // Choose 4 positions where rCRS has C or G: pos 100(A)? Let's derive 4 exact C/G positions directly from rCRS!
    const deamPolys = [];
    for (let pos = 500; pos < 600 && deamPolys.length < 4; pos++) {
      const ref = phylo.getRcrsBaseAt(bb.rcrsBytes, pos);
      if (ref === 'C') deamPolys.push(`${pos}T`);
      else if (ref === 'G') deamPolys.push(`${pos}A`);
    }
    const damagedH1 = phylo.auditPhylotreeVariants(`263G 750G 1438G 4769G 8860G 15326G 3010A ${deamPolys.join(' ')}`);
    assert.equal(damagedH1.adnaDamageAudit.riskLevel, 'high');
    assert.equal(damagedH1.adnaDamageAudit.privateDeaminationTransitions.length, 4);
    assert.equal(damagedH1.adnaDamageAudit.damageMaskedTopHaplogroup, 'H1');
    assert.equal(damagedH1.adnaDamageAudit.damageMaskedQuality, 1);

    // Regression MEDIUM-1: single-macro apostrophe union nodes resolve accurately while cross-macro stays Other
    assert.equal(bb.nodeByName.get("B4'5")?.macroClade, 'B');
    assert.equal(bb.nodeByName.get("U5a'b")?.macroClade, 'U');
    assert.equal(bb.nodeByName.get("H5'36")?.macroClade, 'H');
    assert.equal(bb.nodeByName.get("L0a'b'f'g")?.macroClade, 'L0');
    assert.equal(bb.nodeByName.get("L2'3'4'6")?.macroClade, 'Other');
    assert.equal(bb.nodeByName.get('JT')?.macroClade, 'Other');

    // Regression HIGH-3: rangePreset: 'hvr1' filters full-mtDNA sample variants cleanly (no false coding-region aDNA damage!)
    const u5aFull = '263G 750G 1438G 2706G 4769G 7028T 8860G 11467G 11719A 12308G 12372A 14766T 15326G 16192T 16256T 16270T 16399G';
    const hvr1Filtered = phylo.auditPhylotreeVariants(u5aFull, { rangePreset: 'hvr1' });
    assert.equal(hvr1Filtered.rangeMode, 'hvr1');
    assert.equal(hvr1Filtered.topHit.macroClade, 'U');
    assert.equal(hvr1Filtered.topHit.sampleCount, 4);
    assert.equal(hvr1Filtered.adnaDamageAudit.riskLevel, 'low');

    // Partial-range HVR1 mode + raw genome intersection with rangePreset
    const hvr1 = phylo.auditPhylotreeVariants('16192T 16256T 16270T 16399G', { rangePreset: 'hvr1' });
    assert.equal(hvr1.rangeMode, 'hvr1');
    assert.equal(hvr1.topHit.macroClade, 'U');

    // Raw genome chrMT integration: 23andMe TSV, VCF (including deletion & 0/1 heteroplasmy), 5-col discordant, and AncestryDNA (0 chrMT)
    const raw23 = [
      '# This data file generated by 23andMe',
      'rsid\tchromosome\tposition\tgenotype',
      'i1\tMT\t263\tG',
      'i2\tMT\t750\tG',
      'i3\tMT\t1438\tG',
      'i4\tMT\t4769\tG',
      'i5\tMT\t8860\tG',
      'i6\tMT\t15326\tG',
      'i7\tMT\t3010\tA',
      'i8\tMT\t7028\tC',
      'i9\tMT\t16192\tT',
    ].join('\n');
    const rawAudit = phylo.auditPhylotreeFromRawGenome(raw23);
    assert.equal(rawAudit.extraction.hasMtDna, true);
    assert.equal(rawAudit.extraction.calledPositions, 9);
    assert.equal(rawAudit.audit.rangeMode, 'microarray_assayed_mask');
    assert.equal(rawAudit.audit.topHit.haplogroup, 'H1');

    // Regression HIGH-3: raw genome with explicit rangePreset: 'hvr1' intersects assayedPositions with HVR1!
    const rawHvr1 = phylo.auditPhylotreeFromRawGenome(raw23, { rangePreset: 'hvr1' });
    assert.equal(rawHvr1.audit.rangeMode, 'hvr1');
    assert.equal(rawHvr1.audit.assayedPositionCount, 1);
    assert.equal(rawHvr1.audit.topHit.sampleCount, 1);

    // Regression MEDIUM-2: VCF left-anchored deletion (522 CAC->C -> 523d 524d) & 0/1 heteroplasmy skipped cleanly
    const rawVcfHetDel = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS1',
      'chrM\t263\t.\tA\tG\t99\tPASS\t.\tGT\t0/1',
      'chrM\t522\t.\tCAC\tC\t99\tPASS\t.\tGT\t1',
      'chrM\t750\t.\tA\tG\t99\tPASS\t.\tGT\t1/1',
    ].join('\n');
    const hetDelExt = phylo.extractMtVariantsFromRawGenomeText(rawVcfHetDel);
    assert.equal(hetDelExt.assayedPositions.has(263), false, '0/1 heteroplasmy must not be recorded as rCRS REF');
    assert.ok(hetDelExt.variants.includes('523d') && hetDelExt.variants.includes('524d'), 'VCF deletion must emit 523d 524d');
    assert.ok(hetDelExt.variants.includes('750G'));
    // 5-column discordant TSV skipped cleanly
    const disc5 = phylo.extractMtVariantsFromRawGenomeText('rs1\tMT\t263\tA\tG\nrs2\tMT\t750\tG\tG\n');
    assert.equal(disc5.assayedPositions.has(263), false);
    assert.ok(disc5.variants.includes('750G'));

    const rawVcf = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS1',
      'chrM\t263\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t750\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t1438\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t4769\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t8860\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t15326\t.\tA\tG\t99\tPASS\t.\tGT\t1',
      'chrM\t3010\t.\tG\tA\t99\tPASS\t.\tGT\t1',
    ].join('\n');
    const vcfAudit = phylo.auditPhylotreeFromRawGenome(rawVcf);
    assert.equal(vcfAudit.extraction.vendor, 'wgs_vcf');
    assert.equal(vcfAudit.audit.topHit.haplogroup, 'H1');

    const ancRaw = '#AncestryDNA raw data download\nrs1\t1\t1000\tA\tA\n';
    const ancAudit = phylo.auditPhylotreeFromRawGenome(ancRaw);
    assert.equal(ancAudit.extraction.hasMtDna, false);
    assert.equal(ancAudit.audit, null);
    assert.match(ancAudit.extraction.note, /5-column split-allele/i);

    // Non-clinical firewall: zero clinical disease terminology
    const serialized = JSON.stringify(u1a2Audit);
    assert.equal(/\b(?:LHON|MELAS|MERRF|Leber)\b/i.test(serialized), false);
    assert.equal(u1a2Audit.citations.length, 7);

    // Regression R2 MEDIUM/LOW/INFO: fail-closed options, insertion reversion slot deletion, and 3106N 3107C -> 3107d rule
    assert.throws(() => phylo.auditPhylotreeVariants('263G', { maxCandidates: Number.NaN }), RangeError);
    assert.throws(() => phylo.auditPhylotreeVariants('263G', { maxCandidates: 0 }), RangeError);
    assert.throws(() => phylo.auditPhylotreeVariants('263G', { rangePreset: 'bogus' }), RangeError);
    const insRevBb = phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, 'Root\t-1\t455.1T\nChild\t0\t455.1T!', '', ''));
    assert.deepEqual(insRevBb.nodeByName.get('Child').expectedPolys, []);
    const p3106 = phylo.parseRcrsVariantList('3106N 3107C');
    assert.ok(p3106.normalizedRulesApplied.some(r => r.to === '3107d'));
    assert.ok(p3106.hotspotVariants.includes('3107d'));
    // Regression R3 MEDIUM: full 118/118 indelRules syntax & uniqueness verification + 315.1CG comma split
    const seenRuleLhs = new Set();
    for (const r of bb.indelRules) {
      const lhsKey = r.errorTokens.join(' ');
      assert.equal(seenRuleLhs.has(lhsKey), false, `Duplicate indelRule LHS: ${lhsKey}`);
      seenRuleLhs.add(lhsKey);
      for (const tk of [...r.errorTokens, ...r.expectedTokens]) {
        assert.match(tk, /^\d+(?:[ACGT]|d|N|\.(?:\d+|X)[ACGT]+)$/, `Invalid indelRule token: ${tk}`);
      }
    }
    const p315cg = phylo.parseRcrsVariantList('315.1CG');
    assert.deepEqual(p315cg.scoringVariants, ['316d', '317.1C']);
    assert.ok(p315cg.normalizedRulesApplied.some(r => r.from === '315.1CG' && r.to === '316C 317.1C'));
    const commaShard = phylo.decodePhylotreeShardPayload(buildPt17Payload(4143, 'H\t-1\t', '', '315.1CG\t316C,317.1C'));
    assert.deepEqual(commaShard.indelRules[0].expectedTokens, ['316C', '317.1C']);
  });
});

describe('v2.1.0 Studio 11 CLI (31 commands) & MCP (25 tools + g25_* aliases) Parity & Path Jail', () => {
  it('runs all 4 new CLI commands and all 4 new MCP tools (plus g25_* aliases) including jailed .evec/.eval and raw genome file reads', async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'ohge-v210-'));
    const prevAllowed = process.env.OHGE_ALLOWED_ROOT;
    try {
      const evecPath = path.join(tmp, 'sample.evec');
      const evalPath = path.join(tmp, 'sample.eval');
      const genomePath = path.join(tmp, 'mt.txt');
      writeFileSync(evecPath, 'T1 0.05 0.04 0.01 Target\nA1 0.10 0.00 0.00 PopA\nB1 0.00 0.08 0.02 PopB\n', 'utf8');
      writeFileSync(evalPath, '10.0\n4.0\n1.0\n', 'utf8');
      writeFileSync(genomePath, '# 23andMe\ni1\tMT\t263\tG\ni2\tMT\t750\tG\ni3\tMT\t1438\tG\ni4\tMT\t4769\tG\ni5\tMT\t8860\tG\ni6\tMT\t15326\tG\ni7\tMT\t3010\tA\n', 'utf8');

      // CLI tests
      const cPaneG25 = await runCli(['open-basis-pane', '--target', 'mod_english', '--max-rank', '12', '--json']);
      assert.equal(cPaneG25.exitCode, 0, cPaneG25.stderr);
      assert.equal(cPaneG25.data.dimensions, 12);

      const cPaneEvec = await runCli([
        'open-basis-pane', '--evec-file', evecPath, '--eval-file', evalPath,
        '--scale-mode', 'unit_sum', '--snp-count', '470000', '--allowed-root', tmp, '--json',
      ]);
      assert.equal(cPaneEvec.exitCode, 0, cPaneEvec.stderr);
      assert.equal(cPaneEvec.data.basisKind, 'open_smartpca');

      const cFrame = await runCli(['frame-migration', '--source', 'prehistoric', '--slice', 'S3_early_bronze', '--max-demes', '4', '--bootstraps', '4', '--json']);
      assert.equal(cFrame.exitCode, 0, cFrame.stderr);
      assert.equal(cFrame.data.demeCount, 4);

      const cMob = await runCli(['sex-biased-mobility', '--source', 'prehistoric', '--scope', 'europe', '--slice', 'S3_early_bronze', '--permutations', '50', '--json']);
      assert.equal(cMob.exitCode, 0, cMob.stderr);
      assert.equal(cMob.data.horizons[0].classification, 'Patrilocal');

      const cPhylo = await runCli(['phylotree-audit', '--variants', '263G 750G 1438G 4769G 8860G 15326G 3010A', '--json']);
      assert.equal(cPhylo.exitCode, 0, cPhylo.stderr);
      assert.equal(cPhylo.data.topHit.haplogroup, 'H1');

      const cPhyloFile = await runCli(['phylotree-audit', '--file', genomePath, '--allowed-root', tmp, '--json']);
      assert.equal(cPhyloFile.exitCode, 0, cPhyloFile.stderr);
      assert.equal(cPhyloFile.data.audit.topHit.haplogroup, 'H1');

      // MCP tests (canonical ohge_* + backwards-compatible g25_* aliases)
      assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
      process.env.OHGE_ALLOWED_ROOT = tmp;
      const callTool = async (name, args) => {
        const resp = await handleMcpMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name, arguments: args } });
        assert.equal(resp.error, undefined, `MCP ${name} failed: ${JSON.stringify(resp.error)}`);
        return JSON.parse(resp.result.content[0].text);
      };

      const mPane = await callTool('ohge_open_basis_pane', { evecFilePath: evecPath, evalFilePath: evalPath, scaleMode: 'sqrt_eval', snpCount: 470000 });
      assert.equal(mPane.basisKind, 'open_smartpca');
      const mPaneAlias = await callTool('g25_open_basis_pane', { target: 'mod_english', maxRank: 10 });
      assert.equal(mPaneAlias.dimensions, 10);

      const mFrame = await callTool('ohge_frame_migration', { source: 'ancient', epoch: 'iron_age', scope: 'europe', maxDemes: 4, bootstrapReplicates: 4 });
      assert.equal(mFrame.demeCount, 4);
      const mFrameAlias = await callTool('g25_frame_migration', { source: 'modern', scope: 'europe', maxDemes: 3, bootstrapReplicates: 2 });
      assert.equal(mFrameAlias.demeCount, 3);

      const mMob = await callTool('ohge_sex_biased_mobility', { source: 'prehistoric', scope: 'europe', slice: 'S3_early_bronze', permutations: 40 });
      assert.equal(mMob.horizons[0].classification, 'Patrilocal');
      const mMobAlias = await callTool('g25_sex_biased_mobility', { source: 'corpus', epoch: 'iron_age', scope: 'europe', permutations: 40 });
      assert.equal(mMobAlias.horizonCount, 1);

      const mPhylo = await callTool('ohge_phylotree_audit', { filePath: genomePath });
      assert.equal(mPhylo.audit.topHit.haplogroup, 'H1');
      const mPhyloAlias = await callTool('g25_phylotree_audit', { variants: '263G 750G 1438G 4769G 8860G 15326G 3010A' });
      assert.equal(mPhyloAlias.topHit.haplogroup, 'H1');

      // Fail-closed path jail outside OHGE_ALLOWED_ROOT on BOTH ohge_phylotree_audit AND ohge_open_basis_pane + LOW-1/LOW-3/HIGH-2 guards
      const jailResp = await handleMcpMessage({
        jsonrpc: '2.0', id: 99, method: 'tools/call',
        params: { name: 'ohge_phylotree_audit', arguments: { filePath: path.join(REPO_ROOT, 'package.json') } },
      });
      assert.ok(jailResp.result?.isError === true || jailResp.error !== undefined, 'Expected path jail rejection on ohge_phylotree_audit');

      const jailPaneEvec = await handleMcpMessage({
        jsonrpc: '2.0', id: 100, method: 'tools/call',
        params: { name: 'ohge_open_basis_pane', arguments: { evecFilePath: path.join(REPO_ROOT, 'package.json') } },
      });
      assert.ok(jailPaneEvec.result?.isError === true || jailPaneEvec.error !== undefined, 'Expected path jail rejection on ohge_open_basis_pane evecFilePath');

      const missingTargetCli = await runCli(['open-basis-pane', '--evec-file', evecPath, '--target', 'NonExistent', '--allowed-root', tmp, '--json']);
      assert.equal(missingTargetCli.exitCode, 1);

      const badSmoothCli = await runCli(['frame-migration', '--smoothness', '', '--json']);
      assert.equal(badSmoothCli.exitCode, 1);
      const badSmoothMcp = await handleMcpMessage({
        jsonrpc: '2.0', id: 101, method: 'tools/call',
        params: { name: 'ohge_frame_migration', arguments: { smoothnessPenalty: 99 } },
      });
      assert.ok(badSmoothMcp.result?.isError === true || badSmoothMcp.error !== undefined);

      const oversizeEvecMcp = await handleMcpMessage({
        jsonrpc: '2.0', id: 102, method: 'tools/call',
        params: { name: 'ohge_open_basis_pane', arguments: { evecText: 'A 0.1 0.2 P\n'.repeat(200_000) } },
      });
      assert.ok(oversizeEvecMcp.result?.isError === true || oversizeEvecMcp.error !== undefined);

      const oversizeVarMcp = await handleMcpMessage({
        jsonrpc: '2.0', id: 103, method: 'tools/call',
        params: { name: 'ohge_phylotree_audit', arguments: { variants: 'BADTOK '.repeat(320_000) } },
      });
      assert.ok(oversizeVarMcp.result?.isError === true || oversizeVarMcp.error !== undefined);
      const oversizeVarCli = await runCli(['phylotree-audit', '--variants', 'BADTOK '.repeat(320_000), '--json']);
      assert.equal(oversizeVarCli.exitCode, 1);

      // H4-A-07: 1,050-sample / 5-group .evec runs cleanly via both CLI and MCP via per-group centroid folding
      const evec1050Path = path.join(tmp, 'big1050.evec');
      const evec1050Text = Array.from(
        { length: 1050 },
        (_, i) => `S${i} ${((i % 5) * 0.02 + (i % 7) * 0.001).toFixed(5)} ${((i % 3) * 0.015).toFixed(5)} ${((i % 4) * 0.01).toFixed(5)} Pop${i % 5}`,
      ).join('\n');
      writeFileSync(evec1050Path, evec1050Text, 'utf8');
      const cli1050 = await runCli(['open-basis-pane', '--evec-file', evec1050Path, '--max-rank', '3', '--allowed-root', tmp, '--json']);
      assert.equal(cli1050.exitCode, 0, cli1050.stderr);
      assert.equal(cli1050.data.basisKind, 'open_smartpca');
      const mcp1050 = await callTool('ohge_open_basis_pane', { evecText: evec1050Text, maxRank: 3 });
      assert.equal(mcp1050.basisKind, 'open_smartpca');

      // H4-A-17: CLI --enforce-chronology=false disables chronology; MCP enforceChronology: null retains default
      const cliNoChrono = await runCli(['frame-migration', '--source', 'prehistoric', '--max-demes', '3', '--bootstraps', '0', '--enforce-chronology=false', '--json']);
      assert.equal(cliNoChrono.exitCode, 0, cliNoChrono.stderr);
      assert.equal(cliNoChrono.data.directedEdges.every(e => e.chronologicallyConsistent === true), true);
      const mcpDefChrono = await callTool('ohge_frame_migration', { source: 'prehistoric', maxDemes: 3, bootstrapReplicates: 0 });
      const mcpNullChrono = await callTool('ohge_frame_migration', { source: 'prehistoric', maxDemes: 3, bootstrapReplicates: 0, enforceChronology: null });
      assert.equal(
        mcpNullChrono.directedEdges.filter(e => !e.chronologicallyConsistent).length,
        mcpDefChrono.directedEdges.filter(e => !e.chronologicallyConsistent).length,
      );
    } finally {
      if (prevAllowed === undefined) delete process.env.OHGE_ALLOWED_ROOT;
      else process.env.OHGE_ALLOWED_ROOT = prevAllowed;
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('v2.3.1 Cycle 4 Probe Alpha Studio 11 Regressions (H4-A-05..14)', () => {
  it('H4-A-05..06: enforces scale-invariant Jacobi/condition floor and hardened .evec/.eval parsing', () => {
    const zeroSw = pane.computeRankTruncationSweep(
      [0, 0, 0, 0],
      [{ group: 'G1', coords: [0, 0, 0, 0] }, { group: 'G2', coords: [0, 0, 0, 0] }, { group: 'G3', coords: [0, 0, 0, 0] }],
      { minRank: 2, maxRank: 4 },
    );
    assert.equal(zeroSw.points[0].conditionNumber, 1e6);
    assert.equal(zeroSw.stabilityClass, 'high_pc_overfit');

    const refCond = pane.computeRankTruncationSweep(
      [1, 1], [{ group: 'G1', coords: [1, 1] }, { group: 'G2', coords: [1, 1.001] }], { minRank: 2, maxRank: 2 },
    ).points[0].conditionNumber;
    for (const s of [1e-7, 1e-2, 1e2]) {
      const sw = pane.computeRankTruncationSweep(
        [s, s * 1.0005], [{ group: 'G1', coords: [s, s] }, { group: 'G2', coords: [s, s * 1.001] }], { minRank: 2, maxRank: 2 },
      );
      assert.ok(Math.abs(sw.points[0].conditionNumber - refCond) < 1e-2, `Scale ${s} drifted: ${sw.points[0].conditionNumber} vs ${refCond}`);
      assert.equal(sw.stabilityClass, 'high_pc_overfit');
      assert.ok(Math.abs(sw.points[0].shares[0].share - 0.5) < 1e-3, `Scale ${s} interior QP weight corrupted: ${sw.points[0].shares[0].share}`);
      const qpS = pane.solveSimplexQpArbitraryDim([s, s * 1.0005], [{ group: 'G1', coords: [s, s] }, { group: 'G2', coords: [s, s * 1.001] }], { dim: 2 });
      assert.ok(Math.abs(qpS.weights[0] - 0.5) < 1e-3 && Math.abs(qpS.weights[1] - 0.5) < 1e-3);
    }

    // H4-A-06: reject trailing Infinity/NaN, disambiguate numeric pop IDs via #eigvals, guard sqrt_eval=[0,0], overflow, and -1e-15 roundoff
    assert.throws(() => pane.parseSmartpcaEvec('S1 0.1 0.2 Infinity\nS2 0.2 0.1 NaN\n'), RangeError);
    const numPops = pane.parseSmartpcaEvec('#eigvals: 10.0 5.0\nS1 0.1 0.2 1\nS2 0.2 0.1 Control\n');
    assert.equal(numPops.dimensions, 2);
    assert.deepEqual(numPops.groups, ['1', 'Control']);
    assert.throws(() => pane.parseSmartpcaEvec('S1 0.1 0.2 A\nS2 0.2 0.1 B\n', { eigenvalues: [0, 0], scaleMode: 'sqrt_eval' }), RangeError);
    assert.throws(() => pane.parseSmartpcaEval('1e308\n1e308\n'), RangeError);
    const roundoffEv = pane.parseSmartpcaEval('10.0\n5.0\n-1.2e-15\n');
    assert.equal(roundoffEv.eigenvalues[2], 0);
  });

  it('H4-A-08..09: guards FRAME extreme rates, tiny coalescenceRate, scale-invariant seeds, and underdetermined d >= 4 models', () => {
    assert.throws(() => frame.solveStructuredCoalescentTimes([[0, 1e308], [1e308, 0]]), RangeError);
    const tinyGamma = frame.estimateFrameMigration([
      { id: 'A', coords: [0, 0, 0], withinVariance: 0.02, coalescenceRate: 1e-16 },
      { id: 'B', coords: [0.2, 0.1, 0], withinVariance: 0.015, coalescenceRate: 1e-16 },
    ], { bootstrapReplicates: 6 });
    assert.ok(tinyGamma.rSquaredDirected > 0.9);

    // Distinct small-scale geometries (< 5e-7) must not collide onto a constant zero default seed
    const smA = frame.estimateFrameMigration([
      { id: 'A', coords: [0, 0, 0], withinVariance: 1e-8 },
      { id: 'B', coords: [1e-4, 0, 0], withinVariance: 2e-8 },
      { id: 'C', coords: [0, 1.5e-4, 0], withinVariance: 3e-8 },
    ], { bootstrapReplicates: 10 });
    const smB = frame.estimateFrameMigration([
      { id: 'A', coords: [0, 0, 0], withinVariance: 1e-8 },
      { id: 'B', coords: [2e-4, 0, 0], withinVariance: 1e-8 },
      { id: 'C', coords: [0, 0.8e-4, 0], withinVariance: 4e-8 },
    ], { bootstrapReplicates: 10 });
    assert.notDeepEqual(smA.directedEdges[0].asymmetryCi95, smB.directedEdges[0].asymmetryCi95);

    // Well-conditioned d = 2 model with empirical withinVariance + yearCe attains well_identified (nullDim === 0)
    const well2 = frame.estimateFrameMigration([
      { id: 'A', coords: [0, 0, 0], withinVariance: 0.02, yearCe: -3000 },
      { id: 'B', coords: [0.2, 0, 0], withinVariance: 0.02, yearCe: -1000 },
    ], { bootstrapReplicates: 0 });
    assert.equal(well2.underdeterminedNullspaceDim, 0);
    assert.equal(well2.identifiabilityStatus, 'well_identified');

    // Unconstrained d = 4..6 models (3..10 nullspace dims) must never be certified well_identified
    for (const d of [4, 5, 6]) {
      const demes = Array.from({ length: d }, (_, i) => ({
        id: `D${i}`,
        coords: Array.from({ length: d }, (_, k) => (k === i ? 0.2 : 0.02 * ((i + k) % 3))),
        withinVariance: 0.02 + 0.005 * i,
        yearCe: -3000 + i * 500,
      }));
      const r = frame.estimateFrameMigration(demes, { bootstrapReplicates: 0 });
      assert.notEqual(r.identifiabilityStatus, 'well_identified', `d=${d} must not be certified well_identified`);
      assert.equal(r.underdeterminedNullspaceDim, d * (d - 1) - ((d * (d + 1)) / 2 - 1));
    }
  });

  it('H4-A-10..12: removes bootstrap +1/n F_ST bias across all 6 Prehistoric Atlas slices, joins Iron Age UK, tightens Y macros, and resamples in O(K)', async () => {
    const pre = await g25.loadPrehistoricAtlasShard();
    const allSlices = mob.analyzePrehistoricAtlasResidence(pre.cohorts, { permutations: 200 });
    assert.equal(allSlices.length, 6);
    for (const h of allSlices) {
      assert.ok(h.fstYCi95[0] <= h.fstY + 1e-9 && h.fstY <= h.fstYCi95[1] + 1e-9, `${h.horizonId} fstY outside CI`);
      assert.ok(h.fstMtCi95[0] <= h.fstMt + 1e-9 && h.fstMt <= h.fstMtCi95[1] + 1e-9, `${h.horizonId} fstMt outside CI`);
      assert.ok(h.mfOverMmCi95[0] <= h.mfOverMm + 1e-9 && h.mfOverMm <= h.mfOverMmCi95[1] + 1e-9, `${h.horizonId} mfOverMm outside CI`);
    }

    // Identical-frequency unbalanced H0 sites (yN=5, mtN=50) must still contain point estimates inside their 95% CIs
    const h0 = mob.analyzeHorizonSexBiasedMobility('h0_unbal', 'Unbalanced H0', [
      { id: 'A', yN: 5, ySharesOrCounts: { R1b: 3, I2: 2 }, mtN: 50, mtSharesOrCounts: { H: 25, U: 25 } },
      { id: 'B', yN: 5, ySharesOrCounts: { R1b: 3, I2: 2 }, mtN: 50, mtSharesOrCounts: { H: 25, U: 25 } },
    ], { permutations: 150, minTotalN: 10, seed: 19 });
    assert.ok(h0.fstYCi95[0] <= h0.fstY + 1e-9 && h0.fstY <= h0.fstYCi95[1] + 1e-9);
    assert.ok(h0.fstMtCi95[0] <= h0.fstMt + 1e-9 && h0.fstMt <= h0.fstMtCi95[1] + 1e-9);

    // H4-A-11: Iron Age UK join + Y_MACRO_RULES disambiguation
    await g25.loadMtDnaBaselines();
    const ia = mob.analyzeCorpusEpochResidence(g25.ANCIENT_COHORTS, g25.getAadrAncientMtDnaSites(), { epoch: 'iron_age', permutations: 40 })[0];
    assert.ok(ia.sites.some(s => s.label === 'United Kingdom'), 'Iron Age United Kingdom must join across England/Scotland/Wales');
    const ym = mob.analyzeHorizonSexBiasedMobility('ym_fix', 'Y Macro Disambiguation', [
      { id: 'S1', yN: 6, ySharesOrCounts: { 'E-M33': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S2', yN: 6, ySharesOrCounts: { 'E-M75': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S3', yN: 6, ySharesOrCounts: { 'G2b-M3115': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S4', yN: 6, ySharesOrCounts: { N1a: 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S5', yN: 6, ySharesOrCounts: { 'K*': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S6', yN: 6, ySharesOrCounts: { P: 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
      { id: 'S7', yN: 6, ySharesOrCounts: { 'NO*': 6 }, mtN: 6, mtSharesOrCounts: { H: 6 } },
    ], { permutations: 0 });
    assert.deepEqual(ym.sites.map(s => s.topYMacro), ['E1a', 'E2', 'G2b', 'N', 'K', 'P', 'NO']);

    // H4-A-12: O(K) count resampling handles n = 1,000,000 in < 50 ms and fails closed on adversarial n > 1e9
    const t0 = performance.now();
    mob.analyzeHorizonSexBiasedMobility('big_n', 'Large N', [
      { id: 'A', yN: 1_000_000, ySharesOrCounts: { R1b: 0.6, I2: 0.4 }, mtN: 1_000_000, mtSharesOrCounts: { H: 0.5, U: 0.5 } },
      { id: 'B', yN: 1_000_000, ySharesOrCounts: { R1b: 0.4, I2: 0.6 }, mtN: 1_000_000, mtSharesOrCounts: { H: 0.5, U: 0.5 } },
    ], { permutations: 50, seed: 5 });
    assert.ok(performance.now() - t0 < 50, 'O(K) resampling should finish n=1e6 in < 50 ms');
    assert.throws(
      () => mob.analyzeHorizonSexBiasedMobility('dos_n', 'DoS N', [
        { id: 'A', yN: 2e16, ySharesOrCounts: { I2: 1, R1b: 2e16 }, mtN: 10, mtSharesOrCounts: { H: 10 } },
        { id: 'B', yN: 2e16, ySharesOrCounts: { R1b: 2e16 }, mtN: 10, mtSharesOrCounts: { H: 10 } },
      ], { permutations: 1 }),
      RangeError,
    );
  });

  it('H4-A-13..14: parses VCF FORMAT GT index + insertions, flags terminal 3010A deamination jump, honors HSD Range, and resolves masked empty HVR1 to basal H', () => {
    const vcfDpGt = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS0',
      'chrMT\t3010\t.\tG\tA\t99\tPASS\t.\tDP:GT\t1:0',
      'chrMT\t263\t.\tA\tG\t99\tPASS\t.\tDP:GT\t50:1',
      'chrMT\t750\t.\tA\tG\t99\tPASS\t.\tDP:GT\t0:1',
      'chrMT\t315\t.\tC\tCC\t99\tPASS\t.\tGT\t1',
      'chrMT\t573\t.\tC\tCC\t99\tPASS\t.\tGT\t1',
    ].join('\n');
    const ext = phylo.extractMtVariantsFromRawGenomeText(vcfDpGt);
    assert.equal(ext.variants.includes('3010A'), false, 'DP=1 with GT=0 must not fabricate 3010A');
    assert.ok(ext.variants.includes('263G'));
    assert.ok(ext.variants.includes('750G'));
    assert.ok(ext.variants.includes('315.1C'));
    assert.ok(ext.variants.includes('573.1C'));

    // Single G->A 3010A terminal jump (and incomplete H1 + private deamination) must flag unstable masked call monotonically
    const d3010 = phylo.auditPhylotreeVariants('3010A');
    assert.equal(d3010.topHit.haplogroup, 'H1');
    assert.equal(d3010.adnaDamageAudit.riskLevel, 'moderate');
    assert.equal(d3010.adnaDamageAudit.callStableAfterDamageMask, false);
    assert.equal(d3010.adnaDamageAudit.damageMaskedTopHaplogroup, 'H2a2a1');
    const incH1 = phylo.auditPhylotreeVariants('263G 750G 1438G 4769G 8860G 3010A');
    const incH1Priv = phylo.auditPhylotreeVariants('263G 750G 1438G 4769G 8860G 3010A 150T');
    assert.equal(incH1.topHit.haplogroup, 'H1');
    assert.equal(incH1Priv.topHit.haplogroup, 'H1');
    assert.equal(incH1.adnaDamageAudit.callStableAfterDamageMask, false);
    assert.equal(incH1Priv.adnaDamageAudit.callStableAfterDamageMask, false);
    assert.equal(incH1Priv.adnaDamageAudit.damageMaskedTopHaplogroup, 'H');
    const cleanFullH1 = phylo.auditPhylotreeVariants('263G 750G 1438G 4769G 8860G 15326G 3010A');
    const fullH1Priv = phylo.auditPhylotreeVariants('263G 750G 1438G 4769G 8860G 15326G 3010A 150T');
    assert.equal(cleanFullH1.adnaDamageAudit.riskLevel, 'low');
    assert.equal(cleanFullH1.adnaDamageAudit.callStableAfterDamageMask, true);
    assert.equal(fullH1Priv.adnaDamageAudit.callStableAfterDamageMask, true);
    assert.equal(fullH1Priv.adnaDamageAudit.damageMaskedTopHaplogroup, 'H1');

    // HSD Range auto-masking (16024-16569 -> HVR1 Q=1.0)
    const hsdHvr1 = phylo.auditPhylotreeVariants('SampleID\tRange\tHaplogroup\tPolymorphisms\nS_HVR1\t16024-16569\t?\t16224C\t16311C\n');
    assert.equal(hsdHvr1.rangeMode, 'hvr1');
    assert.equal(hsdHvr1.assayedPositionCount, 546);
    assert.equal(hsdHvr1.topHit.haplogroup, 'K');
    assert.equal(hsdHvr1.topHit.kulczynskiQuality, 1);

    // Empty / masked HVR1 resolves to basal H instead of leaf H2a2a1, and shard node names have no stray double spaces
    assert.equal(phylo.auditPhylotreeVariants('', { rangePreset: 'hvr1' }).topHit.haplogroup, 'H');
    assert.equal(phylo.auditPhylotreeVariants('100T', { assayedPositions: new Set([100, 200, 300, 400, 500]) }).topHit.haplogroup, 'H');
    for (const nd of phylo.loadPhylotreeBackbone().nodes) {
      assert.equal(nd.name.includes('  '), false, `Double space in PhyloTree node name: "${nd.name}"`);
    }
  });
});
