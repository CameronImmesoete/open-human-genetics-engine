import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const argMod = await importDist('argTreeExplorer.js');
const archaicMod = await importDist('archaicDeserts.js');
const selMod = await importDist('selectionSvLab.js');
const licenseMeta = await importDist('licenseMeta.js');
const ohgeDecode = await importDist('ohgeDecode.js');
const ohgeCrypto = await importDist('ohgeCrypto.js');
const altEras = await importDist('alternativeModernEras.js');
const langAtlas = await importDist('languageAtlas.js');
const langShard = await importDist('languageAtlasShard.js');
const worldGeo = await importDist('worldGeo.js');
const genui = await importDist('genui/index.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

const STUDIO_14_FILES = ['argTreeExplorer.js', 'archaicDeserts.js', 'selectionSvLab.js'];
const STUDIO_14_SUBPATHS = [
  './arg-tree-explorer',
  './argTreeExplorer',
  './archaic-deserts',
  './archaicDeserts',
  './selection-sv-lab',
  './selectionSvLab',
];

const M60_FORBIDDEN_RE = new RegExp(
  [
    '(?:sub[-\\s_]?s', 'ah|SSA-Mix',
    'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
    '|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic',
    '|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?',
    '|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*',
    '|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*',
    '|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*',
    '|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*',
    '|lap', 'pish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])',
    '|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])',
    '|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?',
    '|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man)',
  ].join(''),
  'i',
);

function assertClose(actual, expected, tol = 1e-12, label = 'value') {
  assert.equal(typeof actual, 'number', `${label}: expected number, got ${typeof actual}`);
  assert.ok(Number.isFinite(actual), `${label}: expected finite value, got ${actual}`);
  assert.equal(Object.is(actual, -0), false, `${label}: signed negative zero detected`);
  const bound = tol * Math.max(1, Math.abs(expected));
  const diff = Math.abs(actual - expected);
  assert.ok(diff <= bound, `${label}: |${actual} - ${expected}| = ${diff} > ${bound}`);
}

function assertDeepFrozenFiniteNoNegZero(val, loc = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${loc}: non-finite number ${val}`);
    assert.equal(Object.is(val, -0), false, `${loc}: negative zero detected`);
    return;
  }
  if (val === null || typeof val !== 'object') return;
  assert.equal(Object.isFrozen(val), true, `${loc}: expected Object.isFrozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      assertDeepFrozenFiniteNoNegZero(val[i], `${loc}[${i}]`);
    }
    return;
  }
  for (const k of Object.keys(val)) {
    assertDeepFrozenFiniteNoNegZero(val[k], `${loc}.${k}`);
  }
}

function collectStrings(val, out = []) {
  if (typeof val === 'string') {
    out.push(val);
    return out;
  }
  if (val === null || typeof val !== 'object') return out;
  if (Array.isArray(val)) {
    for (const item of val) collectStrings(item, out);
    return out;
  }
  for (const v of Object.values(val)) collectStrings(v, out);
  return out;
}

function packRaw(str) {
  return deflateRawSync(Buffer.from(str, 'utf8'), { level: 9 }).toString('base64');
}

function buildLangEnvelope(obj) {
  const jsonBuf = Buffer.from(JSON.stringify(obj), 'utf8');
  const hdr = Buffer.alloc(12);
  hdr.writeUInt32LE(langShard.LANGUAGE_ATLAS_MAGIC, 0);
  hdr.writeUInt8(1, 4);
  hdr.writeUInt8(0, 5);
  hdr.writeUInt8(0, 6);
  hdr.writeUInt8(0, 7);
  hdr.writeUInt32LE(jsonBuf.length, 8);
  return deflateRawSync(Buffer.concat([hdr, jsonBuf]), { level: 9 }).toString('base64');
}

describe('v2.8.0 m70-2 Studio 14 Lazy Architecture, 0 B Eager Root FLJS, 128 Subpaths, Budgets, LicenseMeta & Embargo Guard', () => {
  it('enforces 0 B eager FLJS, browser-ESM purity, strict byte budgets, licenseMeta parity, zero embargoed DOIs, and M60 compliance', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(statSync(path.join(DIST_DIR, 'index.js')).size, 1176);
    for (const f of STUDIO_14_FILES) {
      const stem = f.replace(/\.js$/, '');
      assert.equal(indexJs.includes(stem), false, `dist/index.js must never eagerly import ${stem}`);
    }
    assert.equal('simulateArgTreeSequence' in g25, false);
    assert.equal('computeArchaicTractDecay' in g25, false);
    assert.equal('simulateTimeVariantSelection' in g25, false);

    const forbiddenRuntimeRe = /\b(?:require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()|['"]node:[a-z]/;
    const caps = { 'argTreeExplorer.js': 15_000, 'archaicDeserts.js': 14_000, 'selectionSvLab.js': 16_000 };
    let totalS14 = 0;
    for (const f of STUDIO_14_FILES) {
      const p = path.join(DIST_DIR, f);
      const code = readFileSync(p, 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
      const bytes = statSync(p).size;
      assert.ok(bytes <= caps[f], `dist/${f} (${bytes} B) exceeds ${caps[f]} B ceiling`);
      totalS14 += bytes;
    }
    assert.ok(totalS14 <= 45_000, `Studio 14 combined lazy JS (${totalS14} B) exceeds 45,000 B ceiling`);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js'].reduce(
      (s, f) => s + statSync(path.join(DIST_DIR, f)).size,
      0,
    );
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) exceeds 85,000 B ceiling`);

    const laBytes = statSync(path.join(DIST_DIR, 'languageAtlas.js')).size + statSync(path.join(DIST_DIR, 'languageAtlasShard.js')).size;
    assert.ok(laBytes <= 85_000, `languageAtlas lazy JS (${laBytes} B) exceeds 85,000 B ceiling`);

    const nonPriorSet = new Set([
      ...STUDIO_14_FILES,
      'ancientPathogens.js', 'geneLanguageEntropy.js', 'ghostAncestors.js', 'paleodietCnv.js',
      'recombinationAtlas.js', 'pangenomeBias.js', 'domesticateComigration.js', 'adnaTaphonomy.js',
      'rsidExplorer.js', 'rsidExplorerShard.js', 'rsidExplorerTypes.js',
      'openBasisPane.js', 'frameMigration.js', 'sexBiasedMobility.js',
      'phylotreeAuditor.js', 'phylotreeAuditorShard.js',
      'parsers.js', 'rsidExplorerNonClinical.js', 'rsidExplorerNonClinicalShard.js', 'licenseMeta.js',
      'ohgeCrypto.js', 'ohgeDecode.js', 'm64Manifest.js', 'm64Citations.js', 'm64Loader.js',
      'languageAtlas.js', 'languageAtlasShard.js', 'multiComponentAffinity.js',
      'ohgeV2.js', 'm73Manifest.js', 'm73Loader.js',
      'mtdnaMacroClade.js', 'deltaZigZagCodec.js', 'm89Manifest.js', 'm89Citations.js', 'm89Loader.js',
      'hervKPhylogeny.js', 'imputationBiasLab.js', 'multiAncestryFinemap.js',
      'radiocarbonCurvesShard.js', 'radiocarbonReservoirBayes.js', 'trackBProcrustes.js',
      'centromereHorDynamics.js', 'xparDosageEvolution.js', 'mitonuclearDisequilibrium.js',
      'rohEndogamyLab.js', 'pcaMissingnessLab.js', 'qpadmFdrSslAuditor.js',
      'structuredCoalescentIicr.js', 'adnaCaptureBias.js', 'yCladeNormalizer.js', 'siteStratumPool.js',
      'principledSolver.js', 'populationLayers.js', 'provenance.js', 'metricIndex.js', 'adnaPmdAuthentication.js',
    ]);
    const prior59Files = readdirSync(DIST_DIR).filter(f => f.endsWith('.js') && !nonPriorSet.has(f));
    assert.equal(prior59Files.length, 59);
    const prior59Bytes = prior59Files.reduce((s, f) => s + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(prior59Bytes <= 2_875_391, `prior59 (${prior59Bytes} B) exceeds 2,875,391 B ceiling`);

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '4.11.0');
    assert.deepEqual(pkg.dependencies, {});
    assert.equal(Object.keys(pkg.exports).length, 180);
    for (const sp of STUDIO_14_SUBPATHS) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing export ${sp}`);
    }

    // licenseMeta contract (9-key CanonicalDatasetId untouched, total 48)
    assert.equal(licenseMeta.CANONICAL_DATASET_IDS.length, 9);
    assert.equal(licenseMeta.STUDIO_14_DATASET_IDS.length, 3);
    assert.equal(licenseMeta.STUDIO_14_LICENSE_ENTRIES.length, 3);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, 50);
    for (const id of licenseMeta.STUDIO_14_DATASET_IDS) {
      const meta = licenseMeta.getDatasetLicenseMeta(id);
      assert.equal(meta.commercialSafe, true);
      assert.equal(meta.version, '2.8.0');
      assert.ok(meta.primaryDois.length >= 5);
      assert.deepEqual(licenseMeta.validateDatasetLicenseMeta(meta), []);
      for (const sp of meta.subpaths) {
        assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath(sp)?.datasetId, id);
      }
    }

    // H8-B-01: EMBARGOED_DOI_SET + EMBARGOED_DOI_SHA256_SET zero-hit proof across all Studio 14 DOIs
    assert.ok(ohgeDecode.EMBARGOED_DOI_SHA256_SET instanceof Set);
    assert.equal(ohgeDecode.EMBARGOED_DOI_SHA256_SET.size, ohgeDecode.EMBARGOED_DOI_SET.size);
    for (const emb of ohgeDecode.EMBARGOED_DOI_SET) {
      const digest = ohgeCrypto.bytesToHex(ohgeCrypto.sha256BytesSync(new TextEncoder().encode(emb)));
      assert.equal(ohgeDecode.EMBARGOED_DOI_SHA256_SET.has(digest), true);
    }

    // Null-prototype citation registries, deep-frozen exports, 0 embargo hits, 0 M60 hits
    const citMaps = [
      argMod.ARG_TREE_EXPLORER_CITATIONS,
      archaicMod.ARCHAIC_DESERTS_CITATIONS,
      selMod.SELECTION_SV_CITATIONS,
    ];
    const allDois = new Set();
    for (const cmap of citMaps) {
      assert.equal(Object.getPrototypeOf(cmap), null);
      assertDeepFrozenFiniteNoNegZero(cmap, 'citations');
      for (const c of Object.values(cmap)) {
        allDois.add(c.doi);
        assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(c.doi), false, `Embargoed DOI found: ${c.doi}`);
        const dHex = ohgeCrypto.bytesToHex(ohgeCrypto.sha256BytesSync(new TextEncoder().encode(c.doi)));
        assert.equal(ohgeDecode.EMBARGOED_DOI_SHA256_SET.has(dHex), false, `Embargoed DOI SHA-256 found: ${c.doi}`);
      }
    }
    assert.equal(allDois.size, 19, 'Expected 19 unique verified DOIs across Studio 14');

    for (const constant of [
      argMod.ARG_TREE_EXPLORER_GUARD,
      archaicMod.ARCHAIC_DESERT_GUARD,
      archaicMod.CANONICAL_ARCHAIC_DESERTS,
      selMod.SELECTION_SV_GUARD,
      selMod.CANONICAL_SELECTION_PRESETS,
      selMod.SCHLOISSNIG_2025_BENCHMARKS,
      selMod.SV_CLASS_RECALL_BENCHMARKS,
      licenseMeta.STUDIO_14_LICENSE_ENTRIES,
    ]) {
      assertDeepFrozenFiniteNoNegZero(constant, 'studio14_const');
      for (const txt of collectStrings(constant)) {
        assert.equal(M60_FORBIDDEN_RE.test(txt), false, `M60 violation in Studio 14 string: "${txt}"`);
      }
    }
    assert.equal(argMod.ARG_TREE_EXPLORER_GUARD.clinicalClaimsPermitted, false);
    assert.equal(archaicMod.ARCHAIC_DESERT_GUARD.clinicalClaimsPermitted, false);
    assert.equal(selMod.SELECTION_SV_GUARD.clinicalClaimsPermitted, false);
  });
});

describe('v2.8.0 N14-GEN-01 (./arg-tree-explorer): All 7 Verified Golden Vectors (GEN01-V1..V7)', () => {
  it('matches GEN01-V1..V5 and GEN01-V7 bit-for-bit on Newick, bytes, SPR, edges, and TMRCA (<= 1e-12)', () => {
    const cases = [
      {
        id: 'GEN01-V1',
        input: { n: 4, lengthBp: 10000, rho: 0, seed: 42 },
        expected: {
          nodeCount: 7, coalescentEvents: 3, recombinationEvents: 0, numLocalTrees: 1, sprTransitionCount: 0,
          succinctEdgeCount: 6, explicitEdgeCount: 6, edgeCompressionRatio: 1.0, succinctTableBytes: 152, explicitNewickBytes: 68,
          firstTreeNewick: '((0:0.217224,(2:0.153176,3:0.153176):0.064049):2.006003,1:2.223227);',
          meanTmrca: 2.2232270438520016, minTmrca: 2.2232270438520016, maxTmrca: 2.2232270438520016,
          expectedMeanTmrca: 1.5, expectedAncestralBreakpoints: 0.0,
        },
      },
      {
        id: 'GEN01-V2',
        input: { n: 2, lengthBp: 10000, rho: 4, seed: 101 },
        expected: {
          nodeCount: 5, coalescentEvents: 4, recombinationEvents: 3, numLocalTrees: 3, sprTransitionCount: 0,
          succinctEdgeCount: 6, explicitEdgeCount: 6, edgeCompressionRatio: 1.0, succinctTableBytes: 136, explicitNewickBytes: 72,
          firstTreeNewick: '(0:1.115294,1:1.115294);',
          meanTmrca: 1.2342582099670525, minTmrca: 1.1152942897194795, maxTmrca: 1.32713169599006,
          expectedMeanTmrca: 1.0, expectedAncestralBreakpoints: 4.0,
        },
      },
      {
        id: 'GEN01-V3',
        input: { n: 6, lengthBp: 50000, rho: 6, seed: 314 },
        expected: {
          nodeCount: 25, coalescentEvents: 32, recombinationEvents: 27, numLocalTrees: 20, sprTransitionCount: 8,
          succinctEdgeCount: 61, explicitEdgeCount: 200, edgeCompressionRatio: 3.278688524590164, succinctTableBytes: 1176, explicitNewickBytes: 2240,
          firstTreeNewick: '(((0:0.680755,5:0.680755):0.480102,((1:0.095854,2:0.095854):0.031236,3:0.127089):1.033767):1.353773,4:2.514630);',
          meanTmrca: 2.4883430456181617, minTmrca: 0.8659779350549633, maxTmrca: 5.7310946733250505,
          expectedMeanTmrca: 1.6666666666666667, expectedAncestralBreakpoints: 13.7,
        },
      },
      {
        id: 'GEN01-V4',
        input: { n: 12, lengthBp: 100000, rho: 8, seed: 777 },
        expected: {
          nodeCount: 44, coalescentEvents: 42, recombinationEvents: 31, numLocalTrees: 24, sprTransitionCount: 14,
          succinctEdgeCount: 99, explicitEdgeCount: 528, edgeCompressionRatio: 5.333333333333333, succinctTableBytes: 1936, explicitNewickBytes: 5904,
          firstTreeNewick: '(((((0:0.082492,(8:0.051496,11:0.051496):0.030996):0.309910,(((1:0.010172,2:0.010172):0.130744,3:0.140916):0.235009,(4:0.020296,10:0.020296):0.355629):0.016478):0.280862,9:0.673265):0.088269,(5:0.620884,6:0.620884):0.140650):0.746494,7:1.508028);',
          meanTmrca: 1.4369882774508143, minTmrca: 1.2888293749228077, maxTmrca: 1.6137521995191024,
          expectedMeanTmrca: 1.8333333333333333, expectedAncestralBreakpoints: 24.15901875901876,
        },
      },
      {
        id: 'GEN01-V5',
        input: { n: 8, lengthBp: 200000, rho: 15, seed: 9001 },
        expected: {
          nodeCount: 40, coalescentEvents: 45, recombinationEvents: 38, numLocalTrees: 31, sprTransitionCount: 15,
          succinctEdgeCount: 108, explicitEdgeCount: 434, edgeCompressionRatio: 4.018518518518518, succinctTableBytes: 2048, explicitNewickBytes: 4836,
          firstTreeNewick: '((((0:0.205714,7:0.205714):0.229414,(1:0.051170,6:0.051170):0.383958):0.038856,(3:0.028310,4:0.028310):0.445674):0.673070,(2:0.156151,5:0.156151):0.990903);',
          meanTmrca: 1.7048839391149748, minTmrca: 1.1470543186396893, maxTmrca: 6.626818733922273,
          expectedMeanTmrca: 1.75, expectedAncestralBreakpoints: 38.892857142857146,
        },
      },
      {
        id: 'GEN01-V7',
        input: { n: 4, lengthBp: 20000, rho: 6, seed: 1337 },
        expected: {
          nodeCount: 13, coalescentEvents: 16, recombinationEvents: 13, numLocalTrees: 9, sprTransitionCount: 3,
          succinctEdgeCount: 30, explicitEdgeCount: 54, edgeCompressionRatio: 1.8, succinctTableBytes: 584, explicitNewickBytes: 612,
          firstTreeNewick: '(0:0.437789,((1:0.011325,3:0.011325):0.156846,2:0.168171):0.269618);',
          meanTmrca: 1.874146376780562, minTmrca: 0.43778898730069404, maxTmrca: 3.0554822988417434,
          expectedMeanTmrca: 1.5, expectedAncestralBreakpoints: 11.0,
        },
      },
    ];

    for (const { id, input, expected } of cases) {
      const actual = argMod.simulateArgTreeSequence(input);
      assertDeepFrozenFiniteNoNegZero(actual, id);
      assert.equal(actual.n, input.n);
      assert.equal(actual.lengthBp, input.lengthBp);
      assert.equal(actual.seed, input.seed);
      assert.equal(actual.nodeTimes.length, expected.nodeCount);
      assert.equal(actual.edges.length, expected.succinctEdgeCount);
      assert.equal(actual.localTrees.length, expected.numLocalTrees);
      assert.equal(actual.firstTreeNewick, expected.firstTreeNewick, `${id}.firstTreeNewick`);
      assert.equal(actual.localTrees[0].topologyChangedFromPrev, false);
      assert.equal(
        actual.localTrees.filter(t => t.topologyChangedFromPrev).length,
        expected.sprTransitionCount,
      );
      for (const [k, v] of Object.entries(expected)) {
        if (typeof v === 'number') assertClose(actual[k], v, 1e-12, `${id}.${k}`);
        else assert.equal(actual[k], v, `${id}.${k}`);
      }
    }

    // Negative zero rho normalization
    const negZeroRho = argMod.simulateArgTreeSequence({ n: 4, lengthBp: 10000, rho: -0, seed: 42 });
    assert.equal(Object.is(negZeroRho.rho, -0), false);
    assert.equal(Object.is(negZeroRho.expectedAncestralBreakpoints, -0), false);
  });

  it('rejects all 6 GEN01-V6 boundary inputs plus malformed params fail-closed with RangeError', () => {
    const badInputs = [
      { n: 1, lengthBp: 10000, rho: 1, seed: 1 },
      { n: 13, lengthBp: 10000, rho: 1, seed: 1 },
      { n: 4, lengthBp: 50, rho: 1, seed: 1 },
      { n: 4, lengthBp: 10000, rho: -0.1, seed: 1 },
      { n: 4, lengthBp: 10000, rho: 51, seed: 1 },
      { n: 4, lengthBp: 10000, rho: 1, seed: -1 },
      { n: 4, lengthBp: 10000, rho: Number.NaN, seed: 1 },
      { n: 4, lengthBp: 10000, rho: Number.POSITIVE_INFINITY, seed: 1 },
      { n: 4, lengthBp: 10000, rho: 1, seed: 4294967296 },
      null,
      [],
    ];
    for (const bad of badInputs) {
      assert.throws(() => argMod.simulateArgTreeSequence(bad), RangeError);
    }
    assert.throws(() => argMod.createMulberry32(-1), RangeError);
    assert.throws(() => argMod.createMulberry32(1.5), RangeError);
  });
});

describe('v2.8.0 N14-GEN-03 (./archaic-deserts): All 7 Verified Golden Vectors (GEN03-V1..V7)', () => {
  it('matches GEN03-V1..V5 and GEN03-V7 including -Math.expm1 cancellation guard and 1-p0 limit continuity', () => {
    // GEN03-V1
    const v1 = archaicMod.computeArchaicTractDecay({ m: 0.029, rMorgansPerMb: 0.01, generations: 80, thresholdMb: 1.0 });
    assertDeepFrozenFiniteNoNegZero(v1, 'GEN03-V1');
    assertClose(v1.rateLambdaPerMb, 0.7670899999999999, 1e-12, 'GEN03-V1.rateLambdaPerMb');
    assertClose(v1.expectedTractMb, 1.3036279967148576, 1e-12, 'GEN03-V1.expectedTractMb');
    assertClose(v1.expectedTractCm, 1.3036279967148576, 1e-12, 'GEN03-V1.expectedTractCm');
    assertClose(v1.survivalProbAtThreshold, 0.4643623986634878, 1e-12, 'GEN03-V1.survivalProbAtThreshold');
    assertClose(v1.cdfBelowThreshold, 0.5356376013365123, 1e-12, 'GEN03-V1.cdfBelowThreshold');

    // GEN03-V2
    const v2 = archaicMod.estimateAdmixturePulseDate({
      sampleAgeBp: 45000, meanTractMb: 1.3036279967148576, m: 0.029, rMorgansPerMb: 0.01, genYears: 29,
    });
    assertDeepFrozenFiniteNoNegZero(v2, 'GEN03-V2');
    assertClose(v2.inferredGenerations, 80, 1e-12, 'GEN03-V2.inferredGenerations');
    assertClose(v2.pulseAgeBp, 47320, 1e-12, 'GEN03-V2.pulseAgeBp');
    assertClose(v2.pulseAgeMinBp, 47080, 1e-12, 'GEN03-V2.pulseAgeMinBp');
    assertClose(v2.pulseAgeBaselineBp, 47320, 1e-12, 'GEN03-V2.pulseAgeBaselineBp');
    assertClose(v2.pulseAgeMaxBp, 47560, 1e-12, 'GEN03-V2.pulseAgeMaxBp');
    assertClose(v2.generationSensitivitySpanYr, 480, 1e-12, 'GEN03-V2.generationSensitivitySpanYr');

    // GEN03-V3
    const v3 = archaicMod.computeArchaicTractDecay({ m: 0.02, rMorgansPerMb: 0.01, generations: 1620, thresholdMb: 0.05 });
    assertDeepFrozenFiniteNoNegZero(v3, 'GEN03-V3');
    assertClose(v3.rateLambdaPerMb, 15.8662, 1e-12, 'GEN03-V3.rateLambdaPerMb');
    assertClose(v3.expectedTractMb, 0.06302706382120483, 1e-12, 'GEN03-V3.expectedTractMb');
    assertClose(v3.survivalProbAtThreshold, 0.4523450524536302, 1e-12, 'GEN03-V3.survivalProbAtThreshold');
    assertClose(v3.cdfBelowThreshold, 0.5476549475463698, 1e-12, 'GEN03-V3.cdfBelowThreshold');

    // GEN03-V4
    const v4 = archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 0.04244655586545047, generations: 80, pTarget: 0.001 });
    assertDeepFrozenFiniteNoNegZero(v4, 'GEN03-V4');
    assertClose(v4.ancestryAtT, 0.0009999996714366109, 1e-12, 'GEN03-V4.ancestryAtT');
    assertClose(v4.purgedFraction, 0.9655172527090824, 1e-12, 'GEN03-V4.purgedFraction');
    assertClose(v4.purgedRatePerSt, 0.2843332141510004, 1e-12, 'GEN03-V4.purgedRatePerSt');
    assertClose(v4.generationsToClear, 79.99999225161316, 1e-12, 'GEN03-V4.generationsToClear');
    assert.equal(v4.clearedAtT, true);
    assert.equal(v4.canonicalDesertCount, 5);
    assert.equal(v4.zlatyKunExceptionCount, 1);

    // GEN03-V5: -Math.expm1 guard at s = 1e-12
    const v5 = archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 1e-12, generations: 1, pTarget: 0.001 });
    assertDeepFrozenFiniteNoNegZero(v5, 'GEN03-V5');
    assertClose(v5.ancestryAtT, 0.028999999999971843, 1e-12, 'GEN03-V5.ancestryAtT');
    assertClose(v5.purgedFraction, 9.709999999995426e-13, 1e-12, 'GEN03-V5.purgedFraction');
    assertClose(v5.purgedRatePerSt, 0.9709999999995426, 1e-12, 'GEN03-V5.purgedRatePerSt');
    assertClose(v5.generationsToClear, 3395724140343.703, 1e-12, 'GEN03-V5.generationsToClear');
    assert.equal(v5.clearedAtT, false);

    // GEN03-V7: analytical 1 - p0 continuity at t = 0 and s*t < 1e-15
    const atZero = archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 0.04, generations: 0, pTarget: 0.001 });
    const atTiny = archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 1e-12, generations: 1e-10, pTarget: 0.001 });
    assertDeepFrozenFiniteNoNegZero(atZero, 'GEN03-V7.zero');
    assertDeepFrozenFiniteNoNegZero(atTiny, 'GEN03-V7.tiny');
    assertClose(atZero.purgedRatePerSt, 0.971, 1e-12, 'GEN03-V7.atZero');
    assertClose(atZero.purgedFraction, 0, 1e-12, 'GEN03-V7.atZeroFraction');
    assertClose(atTiny.purgedRatePerSt, 0.971, 1e-12, 'GEN03-V7.atTiny');
    assert.equal(Math.abs(atZero.purgedRatePerSt - atTiny.purgedRatePerSt), 0);

    // 5 canonical deserts + Zlaty kun chr1 exception
    assert.equal(archaicMod.CANONICAL_ARCHAIC_DESERTS.length, 5);
    assert.equal(archaicMod.CANONICAL_ARCHAIC_DESERTS.filter(d => d.zlatyKunException).length, 1);
    assert.equal(archaicMod.CANONICAL_ARCHAIC_DESERTS.find(d => d.id === 'chr1_desert')?.zlatyKunException, true);
  });

  it('rejects all 14 GEN03-V6 boundary and subnormal cases plus null inputs fail-closed with RangeError', () => {
    const badCases = [
      () => archaicMod.computeArchaicTractDecay({ m: 0, rMorgansPerMb: 0.01, generations: 80 }),
      () => archaicMod.computeArchaicTractDecay({ m: 0.5, rMorgansPerMb: 0.01, generations: 80 }),
      () => archaicMod.computeArchaicTractDecay({ m: 0.029, rMorgansPerMb: 0.01, generations: 1 }),
      () => archaicMod.estimateAdmixturePulseDate({ sampleAgeBp: 45000, meanTractMb: 1.3, m: 0.029, rMorgansPerMb: 0.01, genYears: 25 }),
      () => archaicMod.estimateAdmixturePulseDate({ sampleAgeBp: 45000, meanTractMb: 1.3, m: 0.029, rMorgansPerMb: 0.01, genYears: 33 }),
      () => archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 0, generations: 80, pTarget: 0.001 }),
      () => archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 0.04, generations: 80, pTarget: 0.029 }),
      () => archaicMod.computeArchaicTractDecay({ m: 0.029, rMorgansPerMb: 1e-320, generations: 80 }),
      () => archaicMod.computeArchaicTractDecay({ m: 0.029, rMorgansPerMb: 1e-308, generations: 1.0001 }),
      () => archaicMod.computeArchaicTractDecay({ m: 0.029, rMorgansPerMb: 0.01, generations: 1.000000000001 }),
      () => archaicMod.estimateAdmixturePulseDate({ sampleAgeBp: 45000, meanTractMb: 1e-320, m: 0.029, rMorgansPerMb: 1e-320, genYears: 29 }),
      () => archaicMod.estimateAdmixturePulseDate({ sampleAgeBp: 45000, meanTractMb: 1e-308, m: 0.029, rMorgansPerMb: 0.01, genYears: 29 }),
      () => archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 1e-320, generations: 1, pTarget: 0.001 }),
      () => archaicMod.evaluateDesertPurgingOde({ p0: 0.029, s: 1e-300, generations: 1e-30, pTarget: 0.001 }),
      () => archaicMod.computeArchaicTractDecay(null),
      () => archaicMod.estimateAdmixturePulseDate(null),
      () => archaicMod.evaluateDesertPurgingOde(null),
    ];
    for (const fn of badCases) {
      assert.throws(fn, RangeError);
    }
  });
});

describe('v2.8.0 N14-GEN-04 (./selection-sv-lab): All 7 Verified Golden Vectors (GEN04-V1..V7)', () => {
  it('matches GEN04-V1..V5 and GEN04-V7 including Schloissnig 2025 matched short-read SV medians and 5-class blind spots', () => {
    // GEN04-V1: Neutral invariance and +0 normalization
    const v1 = selMod.simulateTimeVariantSelection({
      p0: 0.25, h: 0.5, epochs: [{ label: 'neutral_epoch', generations: 100, s: -0 }],
    });
    assertDeepFrozenFiniteNoNegZero(v1, 'GEN04-V1');
    assertClose(v1.finalFrequency, 0.25, 1e-12, 'GEN04-V1.finalFrequency');
    assertClose(v1.netDeltaFrequency, 0, 1e-12, 'GEN04-V1.netDeltaFrequency');
    assert.equal(v1.reversedDirection, false);
    assertClose(v1.epochSummaries[0].meanFitnessAtEnd, 1, 1e-12, 'GEN04-V1.wBar');

    // GEN04-V2: LCT rs4988235 intensification
    const lctPreset = selMod.CANONICAL_SELECTION_PRESETS.find(p => p.id === 'LCT_rs4988235');
    assert.ok(lctPreset);
    const v2 = selMod.simulateTimeVariantSelection({ p0: lctPreset.p0, h: lctPreset.h, epochs: lctPreset.epochs });
    assertDeepFrozenFiniteNoNegZero(v2, 'GEN04-V2');
    assertClose(v2.finalFrequency, 0.2377156716359143, 1e-12, 'GEN04-V2.finalFrequency');
    assertClose(v2.netDeltaFrequency, 0.21771567163591432, 1e-12, 'GEN04-V2.netDeltaFrequency');
    assert.equal(v2.peakGeneration, 280);
    assert.equal(v2.reversedDirection, false);
    assertClose(v2.epochSummaries[0].endP, 0.024315415257950033, 1e-12, 'GEN04-V2.ep0');
    assertClose(v2.epochSummaries[1].endP, 0.16618678691955974, 1e-12, 'GEN04-V2.ep1');

    // GEN04-V3: HFE rs1800562 reversal
    const hfePreset = selMod.CANONICAL_SELECTION_PRESETS.find(p => p.id === 'HFE_rs1800562_HLA_context');
    assert.ok(hfePreset);
    const v3 = selMod.simulateTimeVariantSelection({ p0: hfePreset.p0, h: hfePreset.h, epochs: hfePreset.epochs });
    assertDeepFrozenFiniteNoNegZero(v3, 'GEN04-V3');
    assertClose(v3.peakFrequency, 0.038969028772804365, 1e-12, 'GEN04-V3.peakFrequency');
    assert.equal(v3.peakGeneration, 100);
    assertClose(v3.finalFrequency, 0.019290130478859423, 1e-12, 'GEN04-V3.finalFrequency');
    assert.equal(v3.reversedDirection, true);

    // GEN04-V4: Dominance asymmetry
    const dom = selMod.simulateTimeVariantSelection({ p0: 0.05, h: 1.0, epochs: [{ label: 'p', generations: 50, s: 0.05 }] });
    const add = selMod.simulateTimeVariantSelection({ p0: 0.05, h: 0.5, epochs: [{ label: 'p', generations: 50, s: 0.05 }] });
    const rec = selMod.simulateTimeVariantSelection({ p0: 0.05, h: 0.0, epochs: [{ label: 'p', generations: 50, s: 0.05 }] });
    assertClose(dom.finalFrequency, 0.29482831315473607, 1e-12, 'GEN04-V4.dom');
    assertClose(add.finalFrequency, 0.15282601003142385, 1e-12, 'GEN04-V4.add');
    assertClose(rec.finalFrequency, 0.05669213543440134, 1e-12, 'GEN04-V4.rec');
    assert.ok(dom.finalFrequency > add.finalFrequency && add.finalFrequency > rec.finalFrequency);

    // GEN04-V5: Schloissnig et al. (2025) matched short-read SV medians (9,963 AFR / 8,540 non-AFR)
    const bm = selMod.SCHLOISSNIG_2025_BENCHMARKS;
    assert.equal(bm.africanShortReadMedianSvs, 9963);
    assert.equal(bm.nonAfricanShortReadMedianSvs, 8540);
    const afr = selMod.computeSvBlindSpotMetrics({
      longReadCount: bm.africanMedianSvs, shortReadCount: bm.africanShortReadMedianSvs, snpArrayCount: bm.snpArrayDirectTagSvs,
    });
    const nonAfr = selMod.computeSvBlindSpotMetrics({
      longReadCount: bm.nonAfricanMedianSvs, shortReadCount: bm.nonAfricanShortReadMedianSvs, snpArrayCount: bm.snpArrayDirectTagSvs,
    });
    assertDeepFrozenFiniteNoNegZero(afr, 'GEN04-V5.afr');
    assertDeepFrozenFiniteNoNegZero(nonAfr, 'GEN04-V5.nonAfr');
    assertClose(afr.shortReadRecall, 0.4156618966164629, 1e-12, 'GEN04-V5.afr.srRecall');
    assertClose(afr.shortReadBlindSpotFraction, 0.5843381033835371, 1e-12, 'GEN04-V5.afr.srBlind');
    assertClose(afr.shortReadMissedCount, 14006, 1e-12, 'GEN04-V5.afr.missed');
    assertClose(afr.longReadDiscoveryGainVsShortRead, 2.4058014654220616, 1e-12, 'GEN04-V5.afr.gain');
    assertClose(nonAfr.shortReadRecall, 0.44255583769497847, 1e-12, 'GEN04-V5.nonAfr.srRecall');
    assertClose(nonAfr.shortReadBlindSpotFraction, 0.5574441623050215, 1e-12, 'GEN04-V5.nonAfr.srBlind');
    assertClose(nonAfr.shortReadMissedCount, 10757, 1e-12, 'GEN04-V5.nonAfr.missed');
    assertClose(nonAfr.longReadDiscoveryGainVsShortRead, 2.2596018735362997, 1e-12, 'GEN04-V5.nonAfr.gain');
    assertClose(bm.africanVsNonAfricanExcessRatio, 1.2421101725656838, 1e-12, 'GEN04-V5.excessRatio');
    assertClose((nonAfr.shortReadRecall - afr.shortReadRecall) * 100, 2.689394107851556, 1e-12, 'GEN04-V5.gapPp');

    // GEN04-V7: summarizeSvClassBlindSpots 5 classes + 4 invalid benchmark arrays rejected
    const classes = selMod.summarizeSvClassBlindSpots();
    assertDeepFrozenFiniteNoNegZero(classes, 'GEN04-V7');
    assert.equal(classes.length, 5);
    const vntr = classes.find(c => c.svClass === 'vntr_tandem_repeat');
    assert.ok(vntr);
    assertClose(vntr.shortReadBlindSpotFraction, 0.86, 1e-12, 'GEN04-V7.vntr.srBlind');
    assertClose(vntr.longReadDiscoveryGainVsShortRead, 7.142857142857142, 1e-12, 'GEN04-V7.vntr.gain');
    for (const badBm of [
      [],
      [{ svClass: 'bad_sr_zero', label: 'Bad', illustrativeShortReadRecallRate: 0, illustrativeSnpArrayTagRate: 0 }],
      [{ svClass: 'bad_sr_gt1', label: 'Bad', illustrativeShortReadRecallRate: 1.2, illustrativeSnpArrayTagRate: 0.01 }],
      [{ svClass: 'bad_arr_gt_sr', label: 'Bad', illustrativeShortReadRecallRate: 0.2, illustrativeSnpArrayTagRate: 0.3 }],
    ]) {
      assert.throws(() => selMod.summarizeSvClassBlindSpots(badBm), RangeError);
    }
  });

  it('rejects all 10 GEN04-V6 fail-closed selection/SV bounds and embargoed SHA-256 checks', () => {
    const badCalls = [
      () => selMod.simulateTimeVariantSelection({ p0: 1.1, h: 0.5, epochs: [{ label: 'a', generations: 10, s: 0.01 }] }),
      () => selMod.simulateTimeVariantSelection({ p0: 0.2, h: 0.5, epochs: [{ label: 'a', generations: 10, s: -1.0 }] }),
      () => selMod.simulateTimeVariantSelection({ p0: 0.2, h: 0.5, epochs: [] }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 0, shortReadCount: 100, snpArrayCount: 10 }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 1000, shortReadCount: 1500, snpArrayCount: 10 }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 1e308, shortReadCount: 1e-308, snpArrayCount: 0 }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 1e10, shortReadCount: 100, snpArrayCount: 10 }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 100, shortReadCount: 1e-9, snpArrayCount: 0 }),
      () => selMod.computeSvBlindSpotMetrics({ longReadCount: 100, shortReadCount: 10, snpArrayCount: 50 }),
      () => selMod.simulateTimeVariantSelection(null),
      () => selMod.computeSvBlindSpotMetrics(null),
    ];
    for (const fn of badCalls) {
      assert.throws(fn, RangeError);
    }
    assert.equal(
      ohgeDecode.EMBARGOED_DOI_SHA256_SET.has('5e274587453001783c8a186921c541f5670d0287c1cd9a0dd54f0106224a4451'),
      true,
    );
  });
});

describe('v2.8.0 Studio 14 CLI (45 commands) & Fail-Closed MCP (39 tools + g25_* aliases)', () => {
  it('executes all 3 Studio 14 CLI commands cleanly and fails closed with exitCode 1 and JSON stderr', async () => {
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(help.data.commands.length, 59);
    assert.ok(help.data.commands.includes('arg-tree-explorer'));
    assert.ok(help.data.commands.includes('archaic-deserts'));
    assert.ok(help.data.commands.includes('selection-sv-lab'));

    const argCli = await runCli(['arg-tree-explorer', '--n', '6', '--length-bp', '50000', '--rho', '6', '--seed', '314', '--json']);
    assert.equal(argCli.exitCode, 0, argCli.stderr);
    assert.equal(argCli.data.numLocalTrees, 20);
    assert.equal(argCli.data.edges, undefined);

    const argCliEdges = await runCli(['arg-tree-explorer', '--n', '4', '--length-bp', '10000', '--rho', '0', '--seed', '42', '--include-edges', '--json']);
    assert.equal(argCliEdges.exitCode, 0);
    assert.equal(argCliEdges.data.edges.length, 6);

    const arcCat = await runCli(['archaic-deserts', '--mode', 'catalog', '--json']);
    assert.equal(arcCat.exitCode, 0);
    assert.equal(arcCat.data.deserts.length, 5);

    const arcTract = await runCli(['archaic-deserts', '--mode', 'tract', '--m', '0.029', '--generations', '80', '--json']);
    assert.equal(arcTract.exitCode, 0);
    assertClose(arcTract.data.result.expectedTractMb, 1.3036279967148576, 1e-12, 'cli.tract');

    const arcPulse = await runCli(['archaic-deserts', '--mode', 'pulse', '--sample-age-bp', '45000', '--mean-tract-mb', '1.3036279967148576', '--m', '0.029', '--json']);
    assert.equal(arcPulse.exitCode, 0);
    assertClose(arcPulse.data.result.pulseAgeBaselineBp, 47320, 1e-12, 'cli.pulse');

    const arcOde = await runCli(['archaic-deserts', '--mode', 'ode', '--p0', '0.029', '--s', '0.04244655586545047', '--generations', '80', '--json']);
    assert.equal(arcOde.exitCode, 0);
    assert.equal(arcOde.data.result.clearedAtT, true);

    const selPresets = await runCli(['selection-sv-lab', '--mode', 'presets', '--json']);
    assert.equal(selPresets.exitCode, 0);
    assert.equal(selPresets.data.presets.length, 4);

    const selClasses = await runCli(['selection-sv-lab', '--mode', 'sv-classes', '--json']);
    assert.equal(selClasses.exitCode, 0);
    assert.equal(selClasses.data.summaries.length, 5);

    const selSv = await runCli(['selection-sv-lab', '--mode', 'sv-blindspot', '--preset', 'african', '--json']);
    assert.equal(selSv.exitCode, 0);
    assertClose(selSv.data.result.shortReadMissedCount, 14006, 1e-12, 'cli.sv.african');

    const selRun = await runCli([
      'selection-sv-lab', '--mode', 'selection', '--p0', '0.01', '--h', '0.5',
      '--epochs-json', '[{"label":"bronze_age_rise","generations":100,"s":0.028},{"label":"post_bronze_reversal","generations":80,"s":-0.018}]',
      '--json',
    ]);
    assert.equal(selRun.exitCode, 0);
    assert.equal(selRun.data.result.reversedDirection, true);

    for (const badArgv of [
      ['arg-tree-explorer', '--n', '1', '--length-bp', '10000', '--rho', '1', '--seed', '1', '--json'],
      ['arg-tree-explorer', '--json'],
      ['archaic-deserts', '--mode', 'ode', '--p0', '0.029', '--s', '0', '--generations', '80', '--json'],
      ['archaic-deserts', '--json'],
      ['selection-sv-lab', '--mode', 'selection', '--p0', '0.2', '--epochs-json', 'not-json', '--json'],
      ['selection-sv-lab', '--mode', 'sv-blindspot', '--long-read', '100', '--short-read', '10', '--snp-array', '50', '--json'],
      // Cross-mode flag rejection & non-string epoch label rejection (CODE-01)
      ['archaic-deserts', '--mode', 'catalog', '--m', '0.029', '--json'],
      ['archaic-deserts', '--mode', 'tract', '--m', '0.029', '--generations', '80', '--p0', '0.02', '--json'],
      ['selection-sv-lab', '--mode', 'presets', '--p0', '0.1', '--json'],
      ['selection-sv-lab', '--mode', 'sv-classes', '--preset', 'african', '--json'],
      ['selection-sv-lab', '--mode', 'sv-blindspot', '--preset', 'african', '--p0', '0.1', '--json'],
      ['selection-sv-lab', '--mode', 'selection', '--p0', '0.1', '--epochs-json', '[{"label":123,"generations":10,"s":0.01}]', '--json'],
    ]) {
      const res = await runCli(badArgv);
      assert.equal(res.exitCode, 1);
      assert.equal(res.stdout, '');
      const parsedErr = JSON.parse(res.stderr);
      assert.equal(parsedErr.ok, false);
    }
  });

  it('executes all 3 Studio 14 MCP tools and g25_* aliases with strict null and schema fail-closed enforcement', async () => {
    assert.equal(MCP_TOOLS.length, 53);
    const callMcp = async (name, args) => {
      const resp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      });
      return { isError: resp.result.isError, payload: JSON.parse(resp.result.content[0].text) };
    };

    const rArg = await callMcp('ohge_arg_tree_explorer', { n: 4, lengthBp: 20000, rho: 6, seed: 1337 });
    assert.equal(rArg.isError, false);
    assert.equal(rArg.payload.numLocalTrees, 9);
    assert.equal(rArg.payload.explicitNewickBytes, 612);

    const rArgAlias = await callMcp('g25_arg_tree_explorer', { n: 4, lengthBp: 10000, rho: 0, seed: 42, includeEdges: true });
    assert.equal(rArgAlias.isError, false);
    assert.equal(rArgAlias.payload.edges.length, 6);

    const rArc = await callMcp('ohge_archaic_deserts', { mode: 'ode', p0: 0.029, s: 1e-12, generations: 1 });
    assert.equal(rArc.isError, false);
    assertClose(rArc.payload.result.purgedRatePerSt, 0.9709999999995426, 1e-12, 'mcp.archaic.ode');

    const rArcAlias = await callMcp('g25_archaic_deserts', { mode: 'catalog' });
    assert.equal(rArcAlias.isError, false);
    assert.equal(rArcAlias.payload.deserts.length, 5);

    const rSel = await callMcp('ohge_selection_sv_lab', { mode: 'sv_blindspot', ancestryGroup: 'non_african' });
    assert.equal(rSel.isError, false);
    assertClose(rSel.payload.result.shortReadMissedCount, 10757, 1e-12, 'mcp.sv.nonAfrican');

    const rSelAlias = await callMcp('g25_selection_sv_lab', {
      mode: 'selection', p0: 0.05, h: 1, epochs: [{ label: 'p', generations: 50, s: 0.05 }],
    });
    assert.equal(rSelAlias.isError, false);
    assertClose(rSelAlias.payload.result.finalFrequency, 0.29482831315473607, 1e-12, 'mcp.sel.dom');

    // Fail-closed null properties, null array elements, unknown keys, out-of-range values
    for (const [name, badArgs] of [
      ['ohge_arg_tree_explorer', { n: null, lengthBp: 10000, rho: 1, seed: 1 }],
      ['ohge_arg_tree_explorer', { n: 4, lengthBp: 10000, rho: 1, seed: 1, bogus: true }],
      ['ohge_archaic_deserts', { mode: 'tract', m: null, generations: 80 }],
      ['ohge_archaic_deserts', { mode: 'ode', p0: 0.029, s: 1e-320, generations: 1 }],
      ['ohge_selection_sv_lab', { mode: 'selection', p0: 0.2, epochs: [null] }],
      ['ohge_selection_sv_lab', { mode: 'selection', p0: 0.2, epochs: [{ generations: 10, s: 0.01, extra: 1 }] }],
      ['ohge_selection_sv_lab', { mode: 'selection', p0: 0.2, epochs: [{ label: 123, generations: 10, s: 0.01 }] }],
      ['ohge_selection_sv_lab', { mode: 'sv_blindspot', longReadCount: 100, shortReadCount: 10, snpArrayCount: 50 }],
      // Cross-mode MCP argument rejection (CODE-01)
      ['ohge_archaic_deserts', { mode: 'catalog', m: -5 }],
      ['ohge_archaic_deserts', { mode: 'tract', m: 0.029, generations: 80, p0: -999 }],
      ['ohge_archaic_deserts', { mode: 'ode', p0: 0.029, s: 0.04, generations: 80, m: -5 }],
      ['ohge_selection_sv_lab', { mode: 'presets', p0: -5 }],
      ['ohge_selection_sv_lab', { mode: 'presets', ancestryGroup: 'bogus' }],
      ['ohge_selection_sv_lab', { mode: 'sv_classes', p0: 99 }],
      ['ohge_selection_sv_lab', { mode: 'sv_blindspot', ancestryGroup: 'african', p0: 99 }],
      ['ohge_selection_sv_lab', { mode: 'selection', p0: 0.1, epochs: [{ generations: 10, s: 0.01 }], ancestryGroup: 'bogus' }],
    ]) {
      const bad = await callMcp(name, badArgs);
      assert.equal(bad.isError, true, `Expected isError=true for ${name} ${JSON.stringify(badArgs)}`);
    }
  });
});

describe('v2.8.0 Cycle 10 Probe Beta Engine Hardening Regressions (H10-B-01..04)', () => {
  it('H10-B-01: rejects javascript: URLs, empty A26 strings, and non-array baseModern with RangeError', () => {
    const a26JsUrl = packRaw('A26\nmod_french\x1ds1\tValid\tjavascript:alert(1)\t2026\x1d\x1dfoo\tDisp\tCtry\t0\t48\t2\t0\t0\t\t0\x1fF\x1f10000\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26JsUrl), RangeError);

    const a26EmptySrcName = packRaw('A26\nmod_french\x1ds1\t\thttps://example.org/data\t2026\x1d\x1dfoo\tDisp\tCtry\t0\t48\t2\t0\t0\t\t0\x1fF\x1f10000\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26EmptySrcName), RangeError);

    const a26EmptyDisp = packRaw('A26\nmod_french\x1ds1\tValid\thttps://example.org/data\t2026\x1d\x1dfoo\t\tCtry\t0\t48\t2\t0\t0\t\t0\x1fF\x1f10000\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26EmptyDisp), RangeError);

    const a26EmptyCtry = packRaw('A26\nmod_french\x1ds1\tValid\thttps://example.org/data\t2026\x1d\x1dfoo\tDisp\t\t0\t48\t2\t0\t0\t\t0\x1fF\x1f10000\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26EmptyCtry), RangeError);

    const a26Empty1900 = packRaw('A26\nmod_french\x1ds1\tValid\thttps://example.org/data\t2026\x1dm1\t\tDisp\tCtry\tGermanic\tNorth_Germanic\t0\t48\t2\t0\t\t\t0\x1fF\x1f10000\x1d\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26Empty1900), RangeError);

    const a26EmptyManifest = packRaw('A26\nmod_french\x1ds1\tValid\thttps://example.org/data\t2026\x1d\x1d\x1dr1\t\t0\t0\tnote\tc1');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26EmptyManifest), RangeError);

    const jsonJsUrl = packRaw(JSON.stringify({
      sources: { s1: { id: 's1', name: 'N', url: 'javascript:alert(1)', surveyYear: 2026 } },
      m1900Specs: [], m2026Tuples: [], m1900Manifest: [],
    }));
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(jsonJsUrl), RangeError);

    const jsonManifestHttpUrl = packRaw(JSON.stringify({
      sources: { s1: { id: 's1', name: 'N', url: 'https://example.org/s1', surveyYear: 2026 } },
      m1900Specs: [],
      m2026Tuples: [],
      m1900Manifest: [{
        regionId: 'r1', era: 'modern_1900', countryOrRegion: 'R', worldScope: 'europe',
        primaryStatisticalSource: 'N', primarySourceUrl: 'http://insecure.example.org',
        surveyYear: 1900, maintenanceNotes: 'note', compositeIds: ['c1'],
      }],
    }));
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(jsonManifestHttpUrl), RangeError);

    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_2026', null), RangeError);
    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_1900', 'not_array'), RangeError);

    // CODE-03: whitespace-only A26 strings and empty JSON maintenanceNotes fail closed
    const a26Ws = packRaw('A26\nmod_french\x1ds1\t   \thttps://example.org/data\t2026\x1d\x1dfoo\tDisp\tCtry\t0\t48\t2\t0\t0\t\t0\x1fF\x1f10000\x1d');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(a26Ws), RangeError);
    const jsonEmptyNote = packRaw(JSON.stringify({
      sources: { s1: { id: 's1', name: 'N', url: 'https://example.org/s1', surveyYear: 2026 } },
      m1900Specs: [], m2026Tuples: [],
      m1900Manifest: [{
        regionId: 'r1', era: 'modern_1900', countryOrRegion: 'R', worldScope: 'europe',
        primaryStatisticalSource: 'N', primarySourceUrl: 'https://example.org/s1',
        surveyYear: 1900, maintenanceNotes: '   ', compositeIds: ['c1'],
      }],
    }));
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(jsonEmptyNote), RangeError);

    // CODE-02: GenUI validator defaults track G25_ENGINE_MANIFEST.version (3.2.0) with zero false SHA-256 drift
    const snap28 = genui.createFrozenSnapshot('scene_v28', { b1: 1 }, { engineVersion: genui.OHGE_GENUI_PROVIDER_MANIFEST.engineVersion });
    assert.equal(snap28.engineVersion, '4.11.0');
    const drift28 = genui.compareFrozenSnapshotToLive('scene_v28', snap28, { b1: 1 });
    assert.equal(drift28.sha256Changed, false);
    const upV0 = genui.upcastGenUiScene({
      schemaVersion: 'genui.scene.v0',
      sceneId: 'legacy_v28',
      title: 'Legacy',
      nodes: [{ id: 'k1', type: 'MetricStrip', items: [{ label: 'N', value: '1' }] }],
    });
    assert.equal(upV0.scene.engineVersion, '4.11.0');
    const rep28 = genui.buildAgentRepairPrompt({ bad: true }, ['err']);
    assert.ok(rep28.prompt.includes('4.11.0'));
  });

  it('H10-B-02: rejects non-monotonic midpointCe checkpoints and negative/fractional tier3Attestation counts', () => {
    const nonMonotonic = buildLangEnvelope({
      e: [
        ['S1', 'Early', '5500', -4000, null],
        ['S1b', 'Mid', '4500', -5000, null],
      ],
      f: [], s: [], l: [], d: [], c: [],
    });
    assert.throws(() => langAtlas.decodeLanguageAtlasFromShard(nonMonotonic), RangeError);

    const equalMidpoints = buildLangEnvelope({
      e: [
        ['S1', 'Early', '5500', -5000, null],
        ['S1b', 'Mid', '4500', -5000, null],
      ],
      f: [], s: [], l: [], d: [], c: [],
    });
    assert.throws(() => langAtlas.decodeLanguageAtlasFromShard(equalMidpoints), RangeError);

    for (const badAtt of [[-5, 0, 0], [1, 0.5, 0], [0, 0, -1]]) {
      const env = buildLangEnvelope({
        e: [['S1', 'Early', '5500', -5000, badAtt]],
        f: [], s: [], l: [], d: [], c: [],
      });
      assert.throws(() => langAtlas.decodeLanguageAtlasFromShard(env), RangeError);
    }
  });

  it('H10-B-03: maps ISO 639-3 xpi exclusively to lang_pictish and relocates fam_prehistoric_substrates off Scotland onto land', () => {
    const xpiNodes = langAtlas.lookupLanguageByIso6393('xpi');
    assert.equal(xpiNodes.length, 1);
    assert.equal(xpiNodes[0].id, 'lang_pictish');

    const umbrella = langAtlas.getLanguageNodeById('fam_prehistoric_substrates');
    assert.ok(umbrella);
    assert.equal(umbrella.iso, undefined);
    assert.deepEqual(umbrella.c, [47, 8]);
    assert.notDeepEqual(umbrella.c, [57.1, -3.2]);

    const worldPolys = worldGeo.indexPolygons(worldGeo.polygonsForRegion('world'));
    assert.equal(worldGeo.isPointOnLand(umbrella.c[1], umbrella.c[0], worldPolys), true);

    // SHA-256 bit-exact envelope integrity check
    const rawEnv = inflateRawSync(Buffer.from(langShard.LANGUAGE_ATLAS_SHARD_Z64, 'base64'));
    assert.equal(rawEnv.length, langShard.LANGUAGE_ATLAS_SHARD_META.rawEnvelopeBytes);
    assert.equal(
      createHash('sha256').update(rawEnv).digest('hex'),
      langShard.LANGUAGE_ATLAS_SHARD_META.envelopeSha256,
    );
  });

  it('H10-B-04: rejects MCP arguments: null and forwards tier/scope/attestation filters in mode="year" on both MCP and CLI', async () => {
    const nullArgsResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 99,
      method: 'tools/call',
      params: { name: 'ohge_language_atlas', arguments: null },
    });
    assert.equal(nullArgsResp.result.isError, true);

    const nullArgsS14 = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 100,
      method: 'tools/call',
      params: { name: 'ohge_arg_tree_explorer', arguments: null },
    });
    assert.equal(nullArgsS14.result.isError, true);

    const expectedFiltered = langAtlas.getLanguageNodesByEpoch('early_modern', { scope: 'europe', tier: 3 }).length;
    assert.equal(expectedFiltered, 44);

    const mcpYearFiltered = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 101,
      method: 'tools/call',
      params: { name: 'ohge_language_atlas', arguments: { mode: 'year', yearCe: 1675, scope: 'europe', tier: 3 } },
    });
    assert.equal(mcpYearFiltered.result.isError, false);
    const mcpPayload = JSON.parse(mcpYearFiltered.result.content[0].text);
    assert.equal(mcpPayload.activeNodeCount, 44);
    assert.deepEqual(mcpPayload.filters, { tier: 3, scope: 'europe', attestation: null });

    const cliYearFiltered = await runCli(['language-atlas', '--mode', 'year', '--year-ce', '1675', '--scope', 'europe', '--tier', '3', '--json']);
    assert.equal(cliYearFiltered.exitCode, 0);
    assert.equal(cliYearFiltered.data.activeNodeCount, 44);
    assert.deepEqual(cliYearFiltered.data.filters, { tier: 3, scope: 'europe', attestation: null });
  });
});
