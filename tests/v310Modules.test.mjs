import assert from 'node:assert/strict';
import { EXPECTED_DATASET_LICENSE_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const g25 = await imp('index.js');
const ohge = await imp('ohgeDecode.js');
const ohgeV2 = await imp('ohgeV2.js');
const licenseMeta = await imp('licenseMeta.js');
const hervk = await imp('hervKPhylogeny.js');
const impLab = await imp('imputationBiasLab.js');
const finemap = await imp('multiAncestryFinemap.js');
const rcCurves = await imp('radiocarbonCurvesShard.js');
const rcBayes = await imp('radiocarbonReservoirBayes.js');
const procrustes = await imp('trackBProcrustes.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;

const V310_DIST_FILES = [
  'hervKPhylogeny.js',
  'imputationBiasLab.js',
  'multiAncestryFinemap.js',
  'radiocarbonCurvesShard.js',
  'radiocarbonReservoirBayes.js',
  'trackBProcrustes.js',
];

const V310_SUBPATHS = [
  './herv-k-phylogeny',
  './hervKPhylogeny',
  './imputation-bias-lab',
  './imputationBiasLab',
  './multi-ancestry-finemap',
  './multiAncestryFinemap',
  './radiocarbon-reservoir-bayes',
  './radiocarbonReservoirBayes',
  './radiocarbon-curves-shard',
  './radiocarbonCurvesShard',
  './track-b-procrustes',
  './trackBProcrustes',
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

function assertClose(actual, expected, tol = 1e-9, label = 'val') {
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('v3.1.0 Architecture: 0 B Eager Root FLJS, 18/18 G25-Free Firewall, Subpaths, LicenseMeta, Zero Preprints', () => {
  it('enforces 0 B eager root FLJS, pure browser-ESM, 159 exports, 42 licenseMeta entries, and 18/18 G25-free transitive closure', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);
    for (const f of V310_DIST_FILES) {
      const stem = f.replace(/\.js$/, '');
      assert.equal(indexJs.includes(stem), false, `dist/index.js must not import ${stem}`);
    }

    const forbiddenRuntimeRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    for (const f of V310_DIST_FILES) {
      const code = readFileSync(path.join(DIST_DIR, f), 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
    }

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    for (const sp of V310_SUBPATHS) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing export ${sp}`);
    }

    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.equal(licenseMeta.V310_DATASET_IDS.length, 5);
    assert.equal(licenseMeta.V310_LICENSE_ENTRIES.length, 5);
    for (const id of licenseMeta.V310_DATASET_IDS) {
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
    const firewalled18 = [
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
    ];
    assert.equal(firewalled18.length, 18);
    for (const entry of firewalled18) {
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
      hervk.HERV_K_PHYLOGENY_CITATIONS,
      impLab.IMPUTATION_BIAS_CITATIONS,
      finemap.MULTI_ANCESTRY_FINEMAP_CITATIONS,
      rcBayes.RADIOCARBON_RESERVOIR_CITATIONS,
      procrustes.TRACK_B_PROCRUSTES_CITATIONS,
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

describe('Module 1 (./herv-k-phylogeny, N21-GEN-05): 99-Provirus HERV-K (HML-2) Clock, Solo-LTR Excision, & Ploidy-Aware HWE', () => {
  it('verifies 99-provirus catalogue metadata, 4 intact-ORF loci, and 5q11.2 unconfirmed status', () => {
    assert.equal(hervk.HERV_K_CATALOGUE_SUMMARY.totalProviruses, 99);
    assert.deepEqual(hervk.HERV_K_CATALOGUE_SUMMARY.intactOrfPolymorphicIds, ['K113', 'K115', 'K119', 'De9']);
    const locus5q = hervk.HERV_K_KEY_LOCI.find(l => l.locus === '5q11.2');
    assert.ok(locus5q, '5q11.2 must be present in HERV_K_KEY_LOCI');
    assert.equal(locus5q.confirmedSoloLtrDimorphism, false);
    assert.equal(locus5q.status, 'unconfirmed_solo_ltr_dimorphism');
    const de9 = hervk.HERV_K_KEY_LOCI.find(l => l.id === 'De9');
    assert.equal(de9?.ploidy, 'x_linked');
    assert.equal(hervk.HERV_K_PHYLOGENY_GUARD.nonClinicalPaleovirologyOnly, true);
    assert.equal(hervk.HERV_K_PHYLOGENY_GUARD.clinicalClaimsPermitted, false);
  });

  it('computes exact JC69 and K2P 5-prime/3-prime LTR insertion age, 95% Poisson CI, gene-conversion warning, and log-domain saturation guard', () => {
    const L = 968;
    const mu = 1.3e-9;
    const jc = hervk.estimateLtrInsertionAge({ ltrLengthBp: L, transitions: 4, transversions: 1, model: 'jc69', muPerSitePerYear: mu });
    const expectedDJc = -0.75 * Math.log(1 - (4 / 3) * (5 / L));
    assertClose(jc.divergence, expectedDJc, 1e-12, 'JC69 divergence');
    assertClose(jc.ageYears, expectedDJc / (2 * mu), 1e-10, 'JC69 ageYears');
    assert.ok(jc.ageCi95Years[0] > 0 && jc.ageCi95Years[0] < jc.ageYears && jc.ageYears < jc.ageCi95Years[1]);
    assertDeepFrozenFiniteNoNegZero(jc, 'jc');

    const k2p = hervk.estimateLtrInsertionAge({ ltrLengthBp: L, transitions: 4, transversions: 1, model: 'k2p', muPerSitePerYear: mu });
    const expectedDK2p = -0.5 * Math.log(1 - 8 / L - 1 / L) - 0.25 * Math.log(1 - 2 / L);
    assertClose(k2p.divergence, expectedDK2p, 1e-12, 'K2P divergence');
    assertClose(k2p.ageYears, expectedDK2p / (2 * mu), 1e-10, 'K2P ageYears');

    const zeroSub = hervk.estimateLtrInsertionAge({ ltrLengthBp: L, transitions: 0, transversions: 0, model: 'jc69', muPerSitePerYear: mu });
    assert.equal(zeroSub.ageYears, 0);
    assert.equal(zeroSub.ageCi95Years[0], 0);
    assert.equal(zeroSub.geneConversionWarning, true);
    const kHiExpected = -Math.log(0.025);
    const dHiExpected = -0.75 * Math.log(1 - (4 / 3) * (kHiExpected / L));
    assertClose(zeroSub.ageCi95Years[1], dHiExpected / (2 * mu), 1e-10, 'k=0 JC69 upper CI');
    const zeroK2p = hervk.estimateLtrInsertionAge({ ltrLengthBp: L, transitions: 0, transversions: 0, model: 'k2p', muPerSitePerYear: mu });
    assert.equal(zeroK2p.geneConversionWarning, true);
    assert.ok(zeroK2p.ageCi95Years[1] > zeroSub.ageCi95Years[1]);

    assert.throws(() => hervk.estimateLtrInsertionAge({ ltrLengthBp: 968, transitions: 400, transversions: 400, model: 'jc69' }), RangeError);
    assert.throws(() => hervk.estimateLtrInsertionAge({ ltrLengthBp: 968, transitions: 350, transversions: 300, model: 'k2p' }), RangeError);
    assert.throws(() => hervk.estimateLtrInsertionAge({ ltrLengthBp: 968, transitions: NaN, transversions: 0 }), RangeError);
  });

  it('computes exact 3-state solo-LTR excision trajectory and ploidy-aware HWE (autosomal df=3 and X-linked De9 df=5)', () => {
    const traj = hervk.simulateSoloLtrExcisionTrajectory({
      initialEmpty: 0.2,
      initialProvirus: 0.8,
      initialSoloLtr: 0,
      excisionRatePerGen: 0.01,
      generations: 100,
    });
    assertClose(traj.finalStates.empty, 0.2, 1e-12, 'empty');
    assertClose(traj.finalStates.provirus, 0.8 * Math.pow(0.99, 100), 1e-12, 'provirus');
    assertClose(traj.finalStates.soloLtr, 0.8 * (1 - Math.pow(0.99, 100)), 1e-12, 'soloLtr');
    assertClose(traj.finalStates.empty + traj.finalStates.provirus + traj.finalStates.soloLtr, 1, 1e-12, 'sum');

    const hweAuto = hervk.evaluateThreeStateHwe({
      ploidy: 'autosomal',
      genotypes: { EE: 160, EP: 240, ES: 240, PP: 90, PS: 180, SS: 90 },
    });
    assert.equal(hweAuto.degreesOfFreedom, 3);
    assertClose(hweAuto.chiSquare, 0, 1e-12, 'auto chi2');
    assertClose(hweAuto.pValue, 1, 1e-12, 'auto pValue');

    const hweX = hervk.evaluateThreeStateHwe({
      ploidy: 'x_linked',
      femaleGenotypes: { EE: 160, EP: 240, ES: 240, PP: 90, PS: 180, SS: 90 },
      maleGenotypes: { E: 200, P: 150, S: 150 },
    });
    assert.equal(hweX.degreesOfFreedom, 5);
    assertClose(hweX.chiSquare, 0, 1e-12, 'x-linked chi2');
    assertClose(hweX.pValue, 1, 1e-12, 'x-linked pValue');

    const hweDeviant = hervk.evaluateThreeStateHwe({
      ploidy: 'autosomal',
      genotypes: { EE: 400, EP: 10, ES: 10, PP: 280, PS: 20, SS: 280 },
    });
    assert.ok(hweDeviant.chiSquare > 100 && hweDeviant.pValue < 1e-6);
  });
});

describe('Module 2 (./imputation-bias-lab, N21-GEN-02): aDNA Coverage Cliff, Heterozygosity Shrinkage, & -alpha_pull * f_3 Bias', () => {
  it('enforces exact -alpha_pull * f_3 attraction, p_T(1-p_T) pseudo-haploid variance, monotonicity, and Vi 2025 <20k/10Mb cliff', () => {
    const low = impLab.evaluateImputationBias({
      coverageX: 0.1,
      maf: 0.01,
      macroRegion: 'africa',
      method: 'glimpse2',
      snpsPer10Mb: 45_000,
      f3ReferenceOutgroupTarget: 0.08,
      targetAlleleFreq: 0.2,
    });
    const high = impLab.evaluateImputationBias({
      coverageX: 2.0,
      maf: 0.01,
      macroRegion: 'africa',
      method: 'glimpse2',
      snpsPer10Mb: 45_000,
      f3ReferenceOutgroupTarget: 0.08,
      targetAlleleFreq: 0.2,
    });
    assertClose(low.referenceAttractionBiasF3, -low.alphaPull * 0.08, 1e-12, 'exact -alpha_pull * f3');
    assertClose(low.pseudoHaploidVariance, 0.2 * 0.8, 1e-12, 'exact p_T(1-p_T)');
    assert.ok(high.rSquared > low.rSquared, 'r^2 must increase with coverage');
    assert.ok(high.heterozygosityShrinkage < low.heterozygosityShrinkage, 'het shrinkage must decrease with coverage');
    assert.ok(high.alphaPull < low.alphaPull, 'reference pull must decrease with coverage');
    assert.equal(low.recommendation, 'use_pseudohaploid_instead');
    assertDeepFrozenFiniteNoNegZero(low, 'low');

    const cliff = impLab.evaluateImputationBias({
      coverageX: 1.5,
      maf: 0.2,
      macroRegion: 'europe',
      method: 'quilt2',
      snpsPer10Mb: 15_000,
      f3ReferenceOutgroupTarget: 0.04,
    });
    assert.equal(cliff.densityCliffTriggered, true);
    assert.equal(cliff.recommendation, 'use_pseudohaploid_instead');
    assert.ok(impLab.IMPUTATION_BIAS_GUARD.vi2025ScopeNote.includes('SLiM4'));

    const cmp = impLab.compareGlimpse2VsQuilt2({ coverageX: 0.25, maf: 0.005, macroRegion: 'east_asia' });
    assert.ok(cmp.glimpse2.rSquared > 0 && cmp.quilt2.rSquared > 0);
    const curve = impLab.buildCoverageCliffCurve('europe', 0.05, 'glimpse2');
    assert.ok(curve.points.length >= 6);
    for (let i = 1; i < curve.points.length; i++) {
      assert.ok(curve.points[i].rSquared >= curve.points[i - 1].rSquared);
    }
  });

  it('parses local QC TSVs fail-closed and rejects non-finite or oversize inputs', () => {
    const tsv = [
      'sample_id\tcoverage_x\tmaf\tmacro_region\tmethod\tsnps_per_10mb\tf3_ref',
      'S_low\t0.15\t0.02\teurope\tglimpse2\t40000\t0.05',
      'S_good\t1.50\t0.15\teurope\tquilt2\t55000\t0.02',
    ].join('\n');
    const parsed = impLab.parseImputationQcTsv(tsv);
    assert.equal(parsed.samples.length, 2);
    assert.equal(parsed.samples[0].evaluation.recommendation, 'use_pseudohaploid_instead');
    assert.equal(parsed.samples[1].evaluation.recommendation, 'pass_diploid_imputation');

    assert.throws(() => impLab.evaluateImputationBias({ coverageX: NaN, maf: 0.05, macroRegion: 'europe', method: 'glimpse2' }), RangeError);
    assert.throws(() => impLab.parseImputationQcTsv('a'.repeat(70_000)), RangeError);
    assert.throws(() => impLab.parseImputationQcTsv('sample_id\tcoverage_x\n__proto__\t1.0'), RangeError);
  });
});

describe('Module 3 (./multi-ancestry-finemap, N21-GEN-06): Nonsingular Woodbury MultiSuSiE IBSS & LD 4th-Moment Breakage', () => {
  it('matches exact analytical Woodbury log BF_j and remains strictly nonsingular when w_{j,kk} = 0', () => {
    const bf1 = finemap.computeWoodburySingleEffectLogBf([5.0], [100], [[0.04]]);
    const expectedLogBf = -0.5 * Math.log(5) + 10.0;
    assertClose(bf1.logBf, expectedLogBf, 1e-12, '1D Woodbury logBf');

    const bfMissing = finemap.computeWoodburySingleEffectLogBf(
      [5.0, 999.0],
      [100, 0],
      [
        [0.04, 0.032],
        [0.032, 0.04],
      ],
    );
    assertClose(bfMissing.logBf, expectedLogBf, 1e-12, 'missing-ancestry w_k=0 Woodbury logBf');
    assertDeepFrozenFiniteNoNegZero(bfMissing, 'bfMissing');
  });

  it('shrinks CS_95 when a second ancestry breaks a tight LD block and rejects singular/non-PSD/NaN LD matrices', () => {
    const makeBlockLd = (p, blk, rho) =>
      Array.from({ length: p }, (_, i) =>
        Array.from({ length: p }, (_, j) => (i === j ? 1 : blk.includes(i) && blk.includes(j) ? rho : 0.05)),
      );
    const p = 8;
    const R1 = makeBlockLd(p, [1, 2, 3, 4], 0.98);
    const R2 = makeBlockLd(p, [1, 2, 3, 4], 0.35);
    const z1 = R1[2].map(r => r * 7.5);
    const z2 = R2[2].map(r => r * 7.0);

    const res = finemap.runMultiAncestryFinemap({
      ancestryLabels: ['Ancestry_A', 'Ancestry_B'],
      zScoresByAncestry: [z1, z2],
      ldMatrices: [R1, R2],
      sampleSizes: [10_000, 10_000],
      maxEffectsL: 2,
      priorVariance: 0.01,
      priorCorrelation: 0.85,
      coverage: 0.95,
    });
    assertDeepFrozenFiniteNoNegZero(res, 'finemap');
    assert.ok(res.pips[2] > 0.95, `Expected causal SNP 2 PIP > 0.95, got ${res.pips[2]}`);
    assert.ok(res.credibleSets.length >= 1);
    assert.equal(res.credibleSets[0].snpIndices.includes(2), true);
    assert.ok(res.credibleSets[0].size <= 2);
    assert.ok(res.singleAncestryBaselines[0].primaryCsSize >= 3, 'Single tight-LD ancestry CS95 should be >= 3');
    assert.ok(res.csShrinkageRatio < 1.0, 'Multi-ancestry CS95 must shrink vs single-ancestry');
    assert.ok(res.ldFourthMomentDiagnostic.crossAncestryBreakageRatio < 1.0);

    // Preset smoke test
    assert.equal(finemap.EVOLUTIONARY_FINEMAP_PRESETS.length, 4);
    const presetRes = finemap.runMultiAncestryFinemap(finemap.EVOLUTIONARY_FINEMAP_PRESETS[0].input);
    assert.ok(presetRes.credibleSets.length >= 1);

    // Singular, non-PSD, asymmetric, NaN LD guards
    const singularR = [
      [1, 1],
      [1, 1],
    ];
    assert.throws(() => finemap.validateLdMatrix(singularR, { rejectSingular: true }), RangeError);
    assert.throws(
      () =>
        finemap.validateLdMatrix([
          [1, 0.9, 0.9],
          [0.9, 1, -0.9],
          [0.9, -0.9, 1],
        ]),
      RangeError,
    );
    assert.throws(() => finemap.validateLdMatrix([[1, NaN], [NaN, 1]]), RangeError);
    assert.throws(() => finemap.validateLdMatrix([[1, 0.2], [0.5, 1]]), RangeError);
  });
});

describe('Module 4 (./radiocarbon-reservoir-bayes, N22-GEN-08): Bayesian IntCal20/Marine20/SHCal20 Reservoir & O(k*G) Chains', () => {
  it('loads lazy RFC-1951 deflated CC-BY-4.0 IntCal20/Marine20/SHCal20 Holocene curves cleanly under 22 KB raw JS', () => {
    const shardBytes = statSync(path.join(DIST_DIR, 'radiocarbonCurvesShard.js')).size;
    assert.ok(shardBytes <= 22_000, `radiocarbonCurvesShard.js (${shardBytes} B) exceeds 22,000 B`);
    const curves = rcCurves.loadRadiocarbonCurves();
    assert.equal(curves.intcal20.calBp[0], 0);
    assert.equal(curves.intcal20.calBp[curves.intcal20.calBp.length - 1], 14000);
    assert.equal(curves.marine20.calBp[0], 0);
    assert.equal(curves.shcal20.calBp[0], 0);
    // Marine20 Holocene offset > 300 14C yr older than IntCal20 at 1000 cal BP
    const i1000 = rcCurves.interpolateCalibrationCurve(curves.intcal20, 1000);
    const m1000 = rcCurves.interpolateCalibrationCurve(curves.marine20, 1000);
    assert.ok(m1000.c14Bp - i1000.c14Bp >= 350 && m1000.c14Bp - i1000.c14Bp <= 650);
  });

  it('calibrates mixed-diet dates with sigma_fm widening, trophic d13C/d15N estimation, Hallstatt plateau, and O(k*G) chains', () => {
    const terr = rcBayes.calibrateRadiocarbonDate({ c14Bp: 1000, c14Sigma: 25, atmosphericCurve: 'intcal20', marineFraction: 0 });
    const mixedZeroSig = rcBayes.calibrateRadiocarbonDate({
      c14Bp: 1000,
      c14Sigma: 25,
      atmosphericCurve: 'intcal20',
      marineFraction: 0.4,
      marineFractionSigma: 0,
      deltaR: 0,
      deltaRSigma: 30,
    });
    const mixedWithSig = rcBayes.calibrateRadiocarbonDate({
      c14Bp: 1000,
      c14Sigma: 25,
      atmosphericCurve: 'intcal20',
      marineFraction: 0.4,
      marineFractionSigma: 0.1,
      deltaR: 0,
      deltaRSigma: 30,
    });
    assertDeepFrozenFiniteNoNegZero(mixedWithSig, 'mixedWithSig');
    assert.ok(mixedZeroSig.medianCalBp < terr.medianCalBp - 120, '40% marine diet must shift calibrated date younger');
    assert.ok(mixedWithSig.hpd95TotalSpanYears > mixedZeroSig.hpd95TotalSpanYears * 1.25, 'sigma_fm must widen 95.4% HPD');
    assert.ok(mixedWithSig.hpd68Intervals.length >= 1 && mixedWithSig.hpd95Intervals.length >= 1);

    // Hallstatt plateau (2470 +/- 20 BP)
    const hallstatt = rcBayes.calibrateRadiocarbonDate({ c14Bp: 2470, c14Sigma: 20, atmosphericCurve: 'intcal20' });
    assert.ok(hallstatt.hpd95TotalSpanYears >= 150, `Expected wide Hallstatt HPD, got ${hallstatt.hpd95TotalSpanYears}`);

    // Trophic d13C/d15N mixing
    const trophic = rcBayes.estimateDietaryMarineFraction({ delta13C: -16.5, delta15N: 12.5 });
    assert.ok(trophic.marineFraction > 0.3 && trophic.marineFraction < 0.7 && trophic.marineFractionSigma > 0);

    // SHCal20 support
    const sh = rcBayes.calibrateRadiocarbonDate({ c14Bp: 1200, c14Sigma: 30, atmosphericCurve: 'shcal20' });
    assert.ok(sh.medianCalBp > 900 && sh.medianCalBp < 1300);

    // Exact O(k*G) ordered stratigraphic chain: t_0 (older) > t_1 > t_2 (younger)
    const chain = rcBayes.calibrateOrderedStratigraphicChain([
      { id: 'layer_bottom', c14Bp: 1120, c14Sigma: 35 },
      { id: 'layer_middle', c14Bp: 1100, c14Sigma: 35 },
      { id: 'layer_top', c14Bp: 1080, c14Sigma: 35 },
    ]);
    assertDeepFrozenFiniteNoNegZero(chain, 'chain');
    assert.equal(chain.strata.length, 3);
    assert.ok(chain.strata[0].medianCalBp > chain.strata[1].medianCalBp);
    assert.ok(chain.strata[1].medianCalBp > chain.strata[2].medianCalBp);
    assert.ok(chain.agreementIndex > 0 && chain.agreementIndex <= 1.5);

    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: NaN, c14Sigma: 20 }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 1000, c14Sigma: 0 }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 1000, c14Sigma: 20, marineFraction: 1.5 }), RangeError);
  });
});

describe('Module 5 (./track-b-procrustes, m89-4): Orthogonal Procrustes, 10-Fold CV RMSE < 0.0040, & .ohge v2 basisCode=3', () => {
  it('recovers a 25D orthogonal transform, passes 10-fold stratified CV RMSE < 0.0040, enforces basisCode=3, and round-trips .ohge v2', () => {
    const rng = mulberry32(3102026);
    const D = 25;
    // Build a deterministic 25D orthogonal rotation via product of Givens rotations
    const Rtrue = Array.from({ length: D }, (_, i) => Array.from({ length: D }, (_, j) => (i === j ? 1 : 0)));
    for (let step = 0; step < 30; step++) {
      const p = (step * 7) % D;
      const q = (p + 1 + (step % (D - 1))) % D;
      const th = (rng() - 0.5) * 1.4;
      const c = Math.cos(th);
      const s = Math.sin(th);
      for (let i = 0; i < D; i++) {
        const a = Rtrue[i][p];
        const b = Rtrue[i][q];
        Rtrue[i][p] = c * a - s * b;
        Rtrue[i][q] = s * a + c * b;
      }
    }
    const scopes = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
    const scaleTrue = 1.07;
    const shiftTrue = Array.from({ length: D }, (_, k) => (k - 12) * 0.0015);
    const anchors = [];
    for (let i = 0; i < 140; i++) {
      const scope = scopes[i % scopes.length];
      const openCoords = Array.from({ length: D }, (_, k) => (rng() - 0.5) * (0.14 / Math.sqrt(k + 1)));
      const targetCoords = Array.from({ length: D }, (_, j) => {
        let acc = shiftTrue[j];
        for (let k = 0; k < D; k++) acc += openCoords[k] * Rtrue[k][j] * scaleTrue;
        return acc + (rng() - 0.5) * 0.0004;
      });
      anchors.push({ id: `anc_${String(i).padStart(3, '0')}`, worldScope: scope, openCoords, targetCoords });
    }

    const cv = procrustes.crossValidateTrackBProcrustes(anchors, { folds: 10, allowScaling: true });
    assertDeepFrozenFiniteNoNegZero(cv, 'cv');
    assert.equal(cv.basisCode, 3);
    assert.equal(cv.basisLabel, 'open_basis_procrustes_pca');
    assert.notEqual(cv.basisLabel, 'official_g25_25d');
    assert.ok(cv.fullModel.orthogonalityError < 1e-10, `orthogonalityError ${cv.fullModel.orthogonalityError}`);
    assert.ok(cv.globalCvRmse < 0.0040, `globalCvRmse ${cv.globalCvRmse} >= 0.0040`);
    assert.equal(cv.passesGlobalRmseGate, true);
    assert.equal(cv.passesRegionRmseGate, true);
    assert.equal(cv.passesQ11Gate, true);
    assert.equal(cv.quarantinedSampleIds.length, 0);

    // Project a held-out coordinate
    const proj = procrustes.projectTrackBProcrustes(anchors[0].openCoords, cv.fullModel);
    assert.equal(proj.basisCode, 3);
    assert.equal(proj.basisLabel, 'open_basis_procrustes_pca');
    assert.equal(proj.coords.length, 25);

    // Build OhgeV2PaneMeta and round-trip through .ohge v2 codec (basisCode = 3)
    const paneMeta = procrustes.buildTrackBProcrustesPaneMeta(cv.fullModel, cv, {
      paneReferencePanelId: 'aadr_v66p1_1000g_hgdp_open_1240k',
      paneBasisSha256: 'a'.repeat(64),
      paneSampleCount: 3800,
    });
    assert.equal(paneMeta.basisLabel, 'open_basis_procrustes_pca');
    assert.equal(paneMeta.procrustesCvFolds, 10);
    assert.ok(paneMeta.procrustesCvRmse < 0.0040);

    const row = {
      id: 'tb_proc_0',
      display: 'Germany SiteP Germany_Proc (n=4)',
      epoch: 'medieval',
      worldScope: 'europe',
      country: 'Germany',
      site: 'SiteP',
      groupId: 'Germany_Proc',
      lat: 51.2,
      lon: 10.4,
      n: 4,
      effectiveN: 4,
      dateMeanCe: 1100,
      cal14cMinCe: 1020,
      cal14cMaxCe: 1180,
      isOutlier: false,
      excludeFromKde: false,
      isMinorityDiasporaEnclave: false,
      primaryDoi: '10.1038/s41597-024-03031-7',
      dois: ['10.1038/s41597-024-03031-7'],
      spdx: 'CC0-1.0',
      m26Horizon: null,
      m68Subgroup: null,
      coords: proj.coords,
    };
    const encoded = ohgeV2.encodeOhgeV2Shard([row], {
      track: 'track_b',
      basisKind: 'open_pane_25d',
      epoch: 'medieval',
      worldScope: 'europe',
      paneMeta,
      compressRaw: buf => new Uint8Array(deflateRawSync(buf, { level: 9 })),
    });
    const decoded = ohgeV2.decodeOhgeV2Shard(encoded);
    assert.equal(decoded.header.basisCode, 3);
    assert.equal(decoded.header.basisKind, 'open_pane_25d');
    assert.equal(decoded.paneMeta?.basisLabel, 'open_basis_procrustes_pca');
    assert.equal(decoded.paneMeta?.procrustesTransformSha256, cv.fullModel.transformSha256);
    assert.equal(decoded.pooledRows[0].coords?.length, 25);

    // Gate 0 fail-closed: reject official_g25_25d label on basisCode=3 paneMeta
    assert.throws(
      () =>
        ohgeV2.encodeOhgeV2Shard([row], {
          track: 'track_b',
          basisKind: 'open_pane_25d',
          epoch: 'medieval',
          worldScope: 'europe',
          paneMeta: { ...paneMeta, basisLabel: 'official_g25_25d' },
        }),
      RangeError,
    );

    // High-noise dataset fails Q-11 CV RMSE < 0.0040 gate and buildTrackBProcrustesPaneMeta rejects fail-closed
    const noisyAnchors = anchors.slice(0, 40).map((a, idx) => ({
      ...a,
      targetCoords: a.targetCoords.map((v, k) => v + (idx % 2 === 0 ? 0.015 : -0.015) * ((k % 3) - 1)),
    }));
    const noisyCv = procrustes.crossValidateTrackBProcrustes(noisyAnchors, { folds: 5 });
    assert.equal(noisyCv.passesGlobalRmseGate, false);
    assert.throws(
      () =>
        procrustes.buildTrackBProcrustesPaneMeta(noisyCv.fullModel, noisyCv, {
          paneReferencePanelId: 'noisy_panel',
          paneBasisSha256: 'b'.repeat(64),
          paneSampleCount: 40,
        }),
      RangeError,
    );
  });
});

describe('v3.1.0 CLI & MCP Sub-Router Integration', () => {
  it('executes all 5 new v3.1.0 CLI commands and MCP tools cleanly', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);

    const c1 = await runCli(['herv-k-phylogeny', '--mode', 'age', '--ltr-length', '968', '--transitions', '4', '--transversions', '1']);
    assert.equal(c1.exitCode, 0);
    assert.ok(c1.data.ageYears > 1_000_000);
    assert.equal((await runCli(['herv-k-phylogeny', '--mode', 'catalogue'])).exitCode, 0);
    assert.equal((await runCli(['herv-k-phylogeny', '--mode', 'excision', '--generations', '50'])).exitCode, 0);
    assert.equal(
      (
        await runCli([
          'herv-k-phylogeny',
          '--mode',
          'hwe',
          '--counts-json',
          JSON.stringify({ genotypes: { EE: 160, EP: 240, ES: 240, PP: 90, PS: 180, SS: 90 } }),
        ])
      ).exitCode,
      0,
    );

    const c2 = await runCli(['imputation-bias-lab', '--mode', 'evaluate', '--coverage', '0.5', '--maf', '0.05', '--region', 'europe', '--method', 'glimpse2']);
    assert.equal(c2.exitCode, 0);
    assert.ok(c2.data.rSquared > 0);
    assert.equal((await runCli(['imputation-bias-lab', '--mode', 'compare', '--coverage', '0.5', '--maf', '0.05'])).exitCode, 0);
    assert.equal((await runCli(['imputation-bias-lab', '--mode', 'curve', '--region', 'europe', '--maf', '0.05'])).exitCode, 0);

    const c3 = await runCli(['multi-ancestry-finemap', '--mode', 'preset', '--preset', 'OCA2_HERC2']);
    assert.equal(c3.exitCode, 0);
    assert.ok(c3.data.credibleSets.length >= 1);
    assert.equal((await runCli(['multi-ancestry-finemap', '--mode', 'presets'])).exitCode, 0);

    const c4 = await runCli(['radiocarbon-reservoir-bayes', '--mode', 'calibrate', '--c14-bp', '1000', '--c14-sigma', '25', '--marine-fraction', '0.4', '--marine-sigma', '0.1']);
    assert.equal(c4.exitCode, 0);
    assert.ok(c4.data.hpd95Intervals.length >= 1);
    assert.equal((await runCli(['radiocarbon-reservoir-bayes', '--mode', 'trophic', '--d13c', '-16.5', '--d15n', '12.5'])).exitCode, 0);
    assert.equal(
      (
        await runCli([
          'radiocarbon-reservoir-bayes',
          '--mode',
          'chain',
          '--chain-json',
          JSON.stringify([
            { id: 'b', c14Bp: 1120, c14Sigma: 30 },
            { id: 't', c14Bp: 1080, c14Sigma: 30 },
          ]),
        ])
      ).exitCode,
      0,
    );

    const c5 = await runCli(['track-b-procrustes', '--mode', 'info']);
    assert.equal(c5.exitCode, 0);
    assert.equal(c5.data.basisCode, 3);
    assert.equal(c5.data.basisLabel, 'open_basis_procrustes_pca');

    for (const [tool, args] of [
      ['ohge_herv_k_phylogeny', { mode: 'catalogue' }],
      ['g25_herv_k_phylogeny', { mode: 'age', ltrLengthBp: 968, transitions: 2, transversions: 1 }],
      ['ohge_herv_k_phylogeny', { mode: 'excision', initialEmpty: 0.2, initialProvirus: 0.8, initialSoloLtr: 0, excisionRatePerGen: 0.01, generations: 20 }],
      ['ohge_imputation_bias_lab', { mode: 'evaluate', coverageX: 1.0, maf: 0.05, macroRegion: 'europe', method: 'quilt2' }],
      ['g25_imputation_bias_lab', { mode: 'compare', coverageX: 0.5, maf: 0.05, macroRegion: 'europe' }],
      ['ohge_imputation_bias_lab', { mode: 'curve', macroRegion: 'europe', maf: 0.05, method: 'glimpse2' }],
      ['ohge_multi_ancestry_finemap', { mode: 'presets' }],
      ['g25_multi_ancestry_finemap', { mode: 'preset', presetId: 'EDAR' }],
      ['ohge_radiocarbon_reservoir_bayes', { mode: 'calibrate', c14Bp: 1000, c14Sigma: 25 }],
      ['g25_radiocarbon_reservoir_bayes', { mode: 'trophic', delta13C: -17.0 }],
      ['ohge_track_b_procrustes', { mode: 'info' }],
    ]) {
      const resp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: tool,
        method: 'tools/call',
        params: { name: tool, arguments: args },
      });
      assert.equal(resp.error, undefined, `MCP ${tool} failed: ${JSON.stringify(resp.error)}`);
      assert.equal(resp.result.isError, false, `MCP ${tool} returned isError: ${JSON.stringify(resp.result)}`);
    }
    const nullResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 'null_reject',
      method: 'tools/call',
      params: { name: 'ohge_herv_k_phylogeny', arguments: { mode: 'age', transitions: null } },
    });
    assert.equal(nullResp.result.isError, true);
  });

  it('locks Round 1 CRS adversarial hardening regressions across all 5 modules, ohgeV2, CLI, and MCP', async () => {
    // 1. Radiocarbon Early Holocene auto-window matches full [0, 14000] grid (zero truncation) + log-space reversed chain + bounds
    const ehAuto = rcBayes.calibrateRadiocarbonDate({ c14Bp: 10_000, c14Sigma: 25, atmosphericCurve: 'intcal20' });
    const ehFull = rcBayes.calibrateRadiocarbonDate({ c14Bp: 10_000, c14Sigma: 25, atmosphericCurve: 'intcal20', minCalBp: 0, maxCalBp: 14_000 });
    assertClose(ehAuto.medianCalBp, ehFull.medianCalBp, 1e-6, 'Early Holocene 10000 BP median');
    assert.ok(ehAuto.medianCalBp >= 11_350 && ehAuto.medianCalBp <= 11_600);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 13_500, c14Sigma: 25 }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 1000, c14Sigma: 25, minCalBp: -Infinity }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 1000, c14Sigma: 25, minCalBp: 0, maxCalBp: 1, gridStepYears: 5 }), RangeError);
    const revChain = rcBayes.calibrateOrderedStratigraphicChain([
      { id: 's0', c14Bp: 1000, c14Sigma: 25 },
      { id: 's1', c14Bp: 2380, c14Sigma: 25 },
      { id: 's2', c14Bp: 2380, c14Sigma: 25 },
    ]);
    assert.ok(revChain.strata[0].medianCalBp > revChain.strata[1].medianCalBp);
    assert.ok(revChain.strata[1].medianCalBp > revChain.strata[2].medianCalBp);

    // 2. MultiSuSiE bounds, post-ridge singular/non-PSD rejection, LD dim mismatch, |z| cap, exact iterations
    const R2 = [[1, 0.2], [0.2, 1]];
    const sing2 = [[1, 1], [1, 1]];
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[3, 1]], ldMatrices: [R2], sampleSizes: [1000], maxIterations: 1e9, tolerance: -1 }), RangeError);
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[3, 1]], ldMatrices: [R2], sampleSizes: [1000], minAbsCorr: NaN }), RangeError);
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[3, 1]], ldMatrices: [sing2], sampleSizes: [1000], ridgeLambda: 1e-300 }), RangeError);
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[3, 1, 0, 0]], ldMatrices: [R2], sampleSizes: [1000] }), RangeError);
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[1e155, 0]], ldMatrices: [R2], sampleSizes: [1000] }), RangeError);
    assert.throws(() => finemap.computeMultiPopulationLdFourthMoment([]), RangeError);
    const nonConv = finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[4, 1]], ldMatrices: [R2], sampleSizes: [1000], maxEffectsL: 1, maxIterations: 1, tolerance: 1e-12 });
    assert.equal(nonConv.iterations, 1);

    // 3. Imputation Bias Lab quilt2 strict monotonicity across 0.59x -> 0.60x
    const q59 = impLab.evaluateImputationBias({ coverageX: 0.59, maf: 0.05, macroRegion: 'europe', method: 'quilt2' });
    const q60 = impLab.evaluateImputationBias({ coverageX: 0.60, maf: 0.05, macroRegion: 'europe', method: 'quilt2' });
    assert.ok(q60.rSquared > q59.rSquared, `quilt2 rSquared must be monotone across 0.59->0.60 (${q59.rSquared} -> ${q60.rSquared})`);

    // 4. HERV-K log1p half-life, subnormal mu rejection, non-inverting near-saturation CI
    const tinyExc = hervk.simulateSoloLtrExcisionTrajectory({ initialEmpty: 0.2, initialProvirus: 0.8, initialSoloLtr: 0, excisionRatePerGen: 1e-20, generations: 10 });
    assert.ok(Number.isFinite(tinyExc.provirusHalfLifeGenerations) && tinyExc.provirusHalfLifeGenerations > 0);
    assert.throws(() => hervk.estimateLtrInsertionAge({ ltrLengthBp: 968, transitions: 1, transversions: 0, muPerSitePerYear: 1e-320 }), RangeError);
    const nearSat = hervk.estimateLtrInsertionAge({ ltrLengthBp: 9999, transitions: 5000, transversions: 2499, model: 'jc69' });
    assert.ok(nearSat.ageCi95Years[1] >= nearSat.ageYears);

    // 5. Track B Procrustes & ohgeV2 fail-closed hardening
    const oneD = procrustes.fitOrthogonalProcrustes([[0], [1]], [[0], [-1]], { allowReflection: false, allowScaling: true });
    assert.ok(oneD.scale >= 0);
    assert.throws(() => procrustes.fitOrthogonalProcrustes([[1e80, 0], [-1e80, 0]], [[1e80, 0], [-1e80, 0]]), RangeError);
    assert.throws(() => procrustes.fitOrthogonalProcrustes([[0, 1], [1, 0]], [[0, 1], [1, 0]], { allowScaling: 'false' }), RangeError);
    const row16 = {
      id: 'tb_16_0', display: 'Germany SiteP Germany_16 (n=4)', epoch: 'medieval', worldScope: 'europe',
      country: 'Germany', site: 'SiteP', groupId: 'Germany_16', lat: 51.2, lon: 10.4, n: 4, effectiveN: 4,
      dateMeanCe: 1100, cal14cMinCe: 1020, cal14cMaxCe: 1180, isOutlier: false, excludeFromKde: false,
      isMinorityDiasporaEnclave: false, primaryDoi: '10.1038/s41597-024-03031-7', dois: ['10.1038/s41597-024-03031-7'],
      spdx: 'CC0-1.0', m26Horizon: null, m68Subgroup: null, coords: Array(16).fill(0.01),
    };
    assert.throws(
      () => ohgeV2.encodeOhgeV2Shard([row16], {
        track: 'track_b', basisKind: 'open_pane_16d', epoch: 'medieval', worldScope: 'europe',
        paneMeta: { paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: 'a'.repeat(64), paneReferencePanelId: 'p', paneSampleCount: 100, basisLabel: 'open_basis_procrustes_pca', procrustesMethod: 'orthogonal_procrustes_25d', procrustesCvFolds: 10, procrustesCvRmse: 0.001, procrustesAnchorCount: 100, procrustesTransformSha256: 'b'.repeat(64) },
      }),
      RangeError,
    );
    const row25 = { ...row16, coords: Array(25).fill(0.01) };
    assert.throws(
      () => ohgeV2.encodeOhgeV2Shard([row25], {
        track: 'track_b', basisKind: 'open_pane_25d', epoch: 'medieval', worldScope: 'europe',
        paneMeta: { paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: 'a'.repeat(64), paneReferencePanelId: 'p', paneSampleCount: 100, basisLabel: 'open_basis_procrustes_pca' },
      }),
      RangeError,
    );

    // 6. CLI & MCP hardening: --d13c forwarding, empty-string flag rejection, --ploidy precedence, nested-null & cross-mode MCP rejection
    const cliD13 = await runCli(['radiocarbon-reservoir-bayes', '--mode', 'calibrate', '--c14-bp', '1000', '--c14-sigma', '25', '--d13c', '-15', '--d15n', '15']);
    assert.equal(cliD13.exitCode, 0);
    assert.ok(cliD13.data.marineFraction > 0.5 && cliD13.data.medianCalBp < 700);
    const cliEmpty = await runCli(['herv-k-phylogeny', '--mode', 'age', '--transitions', '']);
    assert.equal(cliEmpty.exitCode, 1);
    assert.equal(cliEmpty.data.code, 'INVALID_ARGUMENT');
    const cliPloidy = await runCli(['herv-k-phylogeny', '--mode', 'hwe', '--ploidy', 'autosomal', '--counts-json', JSON.stringify({ ploidy: 'x_linked', genotypes: { EE: 160, EP: 240, ES: 240, PP: 90, PS: 180, SS: 90 } })]);
    assert.equal(cliPloidy.exitCode, 0);
    assert.equal(cliPloidy.data.ploidy, 'autosomal');
    const mcpCrossMode = await handleMcpMessage({ jsonrpc: '2.0', id: 'xm', method: 'tools/call', params: { name: 'ohge_herv_k_phylogeny', arguments: { mode: 'catalogue', transitions: 5 } } });
    assert.equal(mcpCrossMode.result.isError, true);
    const mcpNestedNull = await handleMcpMessage({ jsonrpc: '2.0', id: 'nn', method: 'tools/call', params: { name: 'ohge_radiocarbon_reservoir_bayes', arguments: { mode: 'chain', strata: [{ c14Bp: 1000, c14Sigma: 25, minCalBp: null }, { c14Bp: 900, c14Sigma: 25 }] } } });
    assert.equal(mcpNestedNull.result.isError, true);

    // 7. Round 2 adversarial regressions (R2B-01..05)
    assert.throws(
      () => ohgeV2.encodeOhgeV2Shard([row16], {
        track: 'track_b', basisKind: 'open_pane_16d', epoch: 'medieval', worldScope: 'europe',
        paneMeta: { paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: 'a'.repeat(64), paneReferencePanelId: 'p', paneSampleCount: 100, basisLabel: 'open_pane_25d' },
      }),
      RangeError,
    );
    const subExc = hervk.simulateSoloLtrExcisionTrajectory({ initialEmpty: 0.2, initialProvirus: 0.8, initialSoloLtr: 0, excisionRatePerGen: 1e-320, generations: 10 });
    assert.equal(subExc.provirusHalfLifeGenerations, null);
    assert.throws(() => procrustes.projectTrackBProcrustes([1e308], oneD), RangeError);
    assert.throws(
      () => procrustes.buildTrackBProcrustesPaneMeta(
        { basisCode: 3, basisLabel: 'open_basis_procrustes_pca', dimensions: 25, transformSha256: 'c'.repeat(64) },
        { basisCode: 3, basisLabel: 'open_basis_procrustes_pca', dimensions: 25, folds: 10, anchorCount: 20, globalCvRmse: -Infinity, regionCvRmse: {}, passesGlobalRmseGate: true, passesRegionRmseGate: true, passesQ11Gate: true, fullModel: { transformSha256: 'c'.repeat(64) } },
        { paneReferencePanelId: 'p', paneBasisSha256: 'a'.repeat(64), paneSampleCount: 100 },
      ),
      RangeError,
    );
    assert.throws(() => finemap.runMultiAncestryFinemap({ zScoresByAncestry: [[3, 1]], ldMatrices: [R2], sampleSizes: [1000], missingMask: [[1, 0]] }), RangeError);

    // 8. Cycle #20 pre-flight adversarial regressions (H20-A-V31-01..07)
    // H20-A-V31-01: Unobserved SNP (sum_k w = 0) gets exact PIP === 0 and never emits CS_95
    const I4 = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => (i === j ? 1 : 0)));
    const unobsRes = finemap.runMultiAncestryFinemap({
      zScoresByAncestry: [[0, 0, 0, 0], [0, 0, 0, 0]],
      ldMatrices: [I4, I4],
      sampleSizes: [25_000, 25_000],
      missingMask: [[true, false, false, false], [true, false, false, false]],
      maxEffectsL: 1,
    });
    assert.equal(unobsRes.pips[0], 0);
    assert.equal(unobsRes.credibleSets.length, 0);

    // H20-A-V31-02: Pure-null z=0 gets PIP === 0; OCA2_HERC2 null SNPs < 0.01; no duplicate CS95; p=2 high-LD valid CS95 retained
    const nullRes = finemap.runMultiAncestryFinemap({
      zScoresByAncestry: [Array(8).fill(0), Array(8).fill(0)],
      ldMatrices: [finemap.EVOLUTIONARY_FINEMAP_PRESETS[0].input.ldMatrices[0], finemap.EVOLUTIONARY_FINEMAP_PRESETS[0].input.ldMatrices[1]],
      sampleSizes: [10_000, 10_000],
      maxEffectsL: 5,
    });
    assert.deepEqual(nullRes.pips, Array(8).fill(0));
    assert.equal(nullRes.credibleSets.length, 0);
    const ocaL5 = finemap.runMultiAncestryFinemap({ ...finemap.EVOLUTIONARY_FINEMAP_PRESETS[0].input, maxEffectsL: 5 });
    assert.ok(ocaL5.pips[0] < 0.01 && ocaL5.pips[7] < 0.01, `Null SNPs inflated: ${ocaL5.pips}`);
    const dupCheck = finemap.runMultiAncestryFinemap({ ...finemap.EVOLUTIONARY_FINEMAP_PRESETS[0].input, priorVariance: 0.0001, maxEffectsL: 3 });
    const sigs = dupCheck.credibleSets.map(c => [...c.snpIndices].sort((a, b) => a - b).join(','));
    assert.equal(new Set(sigs).size, sigs.length, 'Duplicate credible sets detected');
    const p2HighLd = finemap.runMultiAncestryFinemap({
      zScoresByAncestry: [[8, 7.9]],
      ldMatrices: [[[1, 0.99], [0.99, 1]]],
      sampleSizes: [10_000],
      maxEffectsL: 1,
    });
    assert.equal(p2HighLd.credibleSets.length, 1);
    assert.equal(p2HighLd.credibleSets[0].size, 2);

    // H20-A-V31-03: Scale-invariant leverage 0 <= h_ii <= 1 (1e4 rank-3 25D & 1e-5 3D) + one-sided Jacobi SVD preserving 1e-8 singular axis reflection
    const rank3Anchors = Array.from({ length: 20 }, (_, i) => {
      const a = ((i % 5) - 2) * 1e4;
      const b = (Math.floor(i / 5) - 1.5) * 1e4;
      const c = ((i % 3) - 1) * 1e4;
      const openCoords = Array.from({ length: 25 }, (_, k) => (k === 0 ? a : k === 1 ? b : k === 2 ? c : 0));
      return { id: `r3_${i}`, worldScope: 'europe', openCoords, targetCoords: openCoords };
    });
    const r3Cv = procrustes.crossValidateTrackBProcrustes(rank3Anchors, { folds: 5 });
    let sumLevR3 = 0;
    for (const d of r3Cv.sampleDiagnostics) {
      assert.ok(d.leverage >= 0 && d.leverage <= 1 + 1e-12, `Leverage OOB: ${d.leverage}`);
      sumLevR3 += d.leverage;
    }
    assertClose(sumLevR3, 4.0, 1e-6, 'rank-3 + intercept leverage sum === 4');
    const tiny3d = Array.from({ length: 20 }, (_, i) => {
      const x = [((i % 5) - 2) * 1e-5, (Math.floor(i / 5) - 1.5) * 1e-5, ((i % 3) - 1) * 1e-5];
      return { id: `t3_${i}`, worldScope: 'europe', openCoords: x, targetCoords: x };
    });
    const t3Cv = procrustes.crossValidateTrackBProcrustes(tiny3d, { folds: 5 });
    assertClose(t3Cv.sampleDiagnostics.reduce((s, d) => s + d.leverage, 0), 4.0, 1e-6, '1e-5 full-rank 3D + intercept leverage sum === 4');
    const svdX = Array.from({ length: 30 }, (_, i) => [Math.cos(i), Math.sin(i), Math.cos(2 * i) * 0.5, Math.sin(3 * i) * 1e-8]);
    const svdY = svdX.map(v => [v[0], v[1], v[2], -v[3]]);
    const svdM = procrustes.fitOrthogonalProcrustes(svdX, svdY, { allowScaling: false, allowReflection: true });
    assertClose(svdM.rotationMatrix[3][3], -1.0, 1e-6, 'One-sided Jacobi SVD preserves 1e-8 singular-axis reflection');

    // H20-A-V31-04: Lower-bound radiocarbon support guard (> 5 sigma rejected)
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 0, c14Sigma: 10, marineFraction: 1.0, deltaR: 1500 }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ c14Bp: 0, c14Sigma: 10, atmosphericCurve: 'intcal20' }), RangeError);

    // H20-A-V31-05: Negative diagonal variance in priorCovV & |r| > 1 in LD matrix rejected
    assert.throws(() => finemap.computeWoodburySingleEffectLogBf([2, 2], [1e5, 1e5], [[1e-6, 0], [0, -5e-9]]), RangeError);
    assert.throws(() => finemap.validateLdMatrix([[1, 1 + 5e-8], [1 + 5e-8, 1]]), RangeError);

    // H20-A-V31-06: ohgeV2 basisCode=2 allows open_pane_16d, projectTrackBProcrustes rejects official_g25_25d model
    const enc16Ok = ohgeV2.encodeOhgeV2Shard([row16], {
      track: 'track_b', basisKind: 'open_pane_16d', epoch: 'medieval', worldScope: 'europe',
      paneMeta: { paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: 'a'.repeat(64), paneReferencePanelId: 'p', paneSampleCount: 100, basisLabel: 'open_pane_16d' },
    });
    assert.equal(ohgeV2.decodeOhgeV2Shard(enc16Ok).paneMeta?.basisLabel, 'open_pane_16d');
    assert.throws(() => procrustes.projectTrackBProcrustes([0.1, 0.2], { basisCode: 1, basisLabel: 'official_g25_25d', dimensions: 2, scale: 1, translation: [0, 0], rotationMatrix: [[1, 0], [0, 1]] }), RangeError);

    // H20-A-V31-07: UTF-8 byte cap (3-byte EUR chars) & sampleId length/control-char cap
    assert.throws(() => impLab.parseImputationQcTsv(`sample_id\tcoverage_x\n${'€'.repeat(25_000)}\t1.0`), RangeError);
    assert.throws(() => impLab.parseImputationQcTsv(`sample_id\tcoverage_x\n${'a'.repeat(129)}\t1.0`), RangeError);

    // 9. Round 3 adversarial regressions (R3B-01..04)
    // R3B-01 & R3A-01: High w*V rank-1 & diagonal Woodbury evaluated with zero-subtraction B*B^T spectral factorization
    const hiWvOpp = finemap.computeWoodburySingleEffectLogBf([5, -5], [1e12, 1e12], [[1e5, 1e5], [1e5, 1e5]]);
    const exactLogDet = Math.log1p(2e17);
    assertClose(hiWvOpp.logDet, exactLogDet, 1e-11, 'R3B-01 high w*V logDet');
    assertClose(hiWvOpp.logBf, -0.5 * exactLogDet, 1e-10, 'R3B-01 opposite-sign z on rank-1 V has zero quad');
    assertClose(hiWvOpp.posteriorMean[0], 0, 1e-12, 'R3A-01 opposite-sign posteriorMean[0]');
    assertClose(hiWvOpp.posteriorVarianceDiag[0], 5e-13, 1e-9, 'R3A-01 high w*V posteriorVarianceDiag[0]');
    const hiWvSame = finemap.computeWoodburySingleEffectLogBf([5, 5], [1e10, 1e10], [[1e6, 1e6], [1e6, 1e6]]);
    assert.ok(Number.isFinite(hiWvSame.logBf) && hiWvSame.logBf > 0);
    assertClose(hiWvSame.posteriorVarianceDiag[0], 5e-11, 1e-9, 'R3A-01 hiWvSame posteriorVarianceDiag');
    const hiWvAsym = finemap.computeWoodburySingleEffectLogBf([5, 5], [5e11, 1e12], [[1e5, 1e5], [1e5, 1e5]]);
    const expAsymMu = (1e5 * (Math.sqrt(5e11) + Math.sqrt(1e12)) * 5) / (1 + 1.5e17);
    assertClose(hiWvAsym.posteriorMean[0], expAsymMu, 1e-9, 'R3A-01 asymmetric rank-1 posteriorMean');
    assertClose(hiWvAsym.posteriorVarianceDiag[0], 1e5 / (1 + 1.5e17), 1e-9, 'R3A-01 asymmetric rank-1 posteriorVarianceDiag');
    const hiWvDiag = finemap.computeWoodburySingleEffectLogBf([5, 5], [1e12, 1e12], [[1e5, 0], [0, 1e5]]);
    assertClose(hiWvDiag.posteriorVarianceDiag[0], 1e5 / (1 + 1e17), 1e-9, 'R3A-01 diagonal high w*V posteriorVarianceDiag');
    assert.throws(() => finemap.computeWoodburySingleEffectLogBf([5, 5], [1e12, 1e12], [[1e5, 1e5 + 5e-8], [1e5 + 5e-8, 1e5]]), RangeError);

    // R3B-02: buildTrackBProcrustesPaneMeta rejects maxSampleResidual > 0.0050 or NaN even if quarantinedSampleIds is empty
    assert.throws(
      () => procrustes.buildTrackBProcrustesPaneMeta(
        { basisCode: 3, basisLabel: 'open_basis_procrustes_pca', dimensions: 25, transformSha256: 'c'.repeat(64) },
        { basisCode: 3, basisLabel: 'open_basis_procrustes_pca', dimensions: 25, folds: 10, anchorCount: 20, globalCvRmse: 0.002, maxSampleResidual: 0.012, regionCvRmse: { europe: 0.002 }, quarantinedSampleIds: [], passesGlobalRmseGate: true, passesRegionRmseGate: true, passesQ11Gate: true, fullModel: { transformSha256: 'c'.repeat(64) } },
        { paneReferencePanelId: 'p', paneBasisSha256: 'a'.repeat(64), paneSampleCount: 100 },
      ),
      RangeError,
    );

    // R3B-03: ohgeV2 validatePaneMeta requires procrustesAnchorCount >= procrustesCvFolds * 2
    assert.throws(
      () => ohgeV2.encodeOhgeV2Shard([row25], {
        track: 'track_b', basisKind: 'open_pane_25d', epoch: 'medieval', worldScope: 'europe',
        paneMeta: { paneScaleMode: 'unit_sum_rms_normalized', paneBasisSha256: 'a'.repeat(64), paneReferencePanelId: 'p', paneSampleCount: 100, basisLabel: 'open_basis_procrustes_pca', procrustesMethod: 'orthogonal_procrustes_25d', procrustesCvFolds: 10, procrustesCvRmse: 0.001, procrustesAnchorCount: 2, procrustesTransformSha256: 'b'.repeat(64) },
      }),
      RangeError,
    );

    // R3B-04: calibrateRadiocarbonDate rejects non-string or control-char id
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ id: 12345, c14Bp: 1000, c14Sigma: 25 }), RangeError);
    assert.throws(() => rcBayes.calibrateRadiocarbonDate({ id: '__proto__', c14Bp: 1000, c14Sigma: 25 }), RangeError);
  });
});
