/**
 * Single centralized parity manifest for package version, shard corpus version,
 * subpath export count, MCP tool count, CLI command count, and dataset license count.
 *
 * Every release bumps these pinned literals here instead of across 17+ test files,
 * while preserving strict non-tautological literal verification.
 */

import assert from 'node:assert/strict';

export const EXPECTED_ENGINE_VERSION = '4.21.0';
export const EXPECTED_M89_CORPUS_VERSION = '4.11.0';
export const EXPECTED_EXPORT_COUNT = 200;
export const EXPECTED_MCP_TOOL_COUNT = 61;
export const EXPECTED_CLI_COMMAND_COUNT = 67;
export const EXPECTED_DATASET_LICENSE_COUNT = 56;

export const NON_PRIOR59_DIST_FILES = Object.freeze([
  'ancientPathogens.js', 'geneLanguageEntropy.js', 'ghostAncestors.js', 'paleodietCnv.js',
  'recombinationAtlas.js', 'pangenomeBias.js', 'domesticateComigration.js', 'adnaTaphonomy.js',
  'rsidExplorer.js', 'rsidExplorerShard.js', 'rsidExplorerTypes.js',
  'openBasisPane.js', 'frameMigration.js', 'sexBiasedMobility.js',
  'phylotreeAuditor.js', 'phylotreeAuditorShard.js',
  'parsers.js', 'rsidExplorerNonClinical.js', 'rsidExplorerNonClinicalShard.js', 'licenseMeta.js',
  'ohgeCrypto.js', 'ohgeDecode.js', 'm64Manifest.js', 'm64Citations.js', 'm64Loader.js',
  'languageAtlas.js', 'languageAtlasShard.js',
  'argTreeExplorer.js', 'archaicDeserts.js', 'selectionSvLab.js', 'multiComponentAffinity.js',
  'ohgeV2.js', 'm73Manifest.js', 'm73Loader.js',
  'mtdnaMacroClade.js', 'deltaZigZagCodec.js', 'm89Manifest.js', 'm89Citations.js', 'm89Loader.js',
  'hervKPhylogeny.js', 'imputationBiasLab.js', 'multiAncestryFinemap.js',
  'radiocarbonCurvesShard.js', 'radiocarbonReservoirBayes.js', 'trackBProcrustes.js',
  'centromereHorDynamics.js', 'xparDosageEvolution.js', 'mitonuclearDisequilibrium.js',
  'rohEndogamyLab.js', 'pcaMissingnessLab.js', 'qpadmFdrSslAuditor.js',
  'structuredCoalescentIicr.js', 'adnaCaptureBias.js', 'yCladeNormalizer.js', 'siteStratumPool.js',
  'principledSolver.js', 'populationLayers.js', 'provenance.js', 'metricIndex.js', 'adnaPmdAuthentication.js',
  'diemGenomePolarization.js', 'toolRegistryV5.js', 'pbwtHaplotypeIndex.js', 'associativeOverdominanceFalsifier.js', 'ga4ghDuoAuditor.js', 'personalizedPangenomeSampler.js', 'mixsIsaAuditor.js', 'biocomputeBco.js', 'croissantRai.js', 'adnaMetagenomicAuth.js', 'pathogenVirulenceAttenuation.js',
]);

export const NON_PRIOR59_DIST_FILE_SET = new Set(NON_PRIOR59_DIST_FILES);

export const PARITY_MANIFEST = Object.freeze({
  engineVersion: EXPECTED_ENGINE_VERSION,
  m89CorpusVersion: EXPECTED_M89_CORPUS_VERSION,
  exportCount: EXPECTED_EXPORT_COUNT,
  mcpToolCount: EXPECTED_MCP_TOOL_COUNT,
  cliCommandCount: EXPECTED_CLI_COMMAND_COUNT,
  datasetLicenseCount: EXPECTED_DATASET_LICENSE_COUNT,
});

export function assertEnginePackageParity(pkg, manifest, options = {}) {
  assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
  if (options.checkManifest !== false) {
    assert.ok(manifest && typeof manifest === 'object', 'Expected defined engine manifest object');
    assert.equal(manifest.version, EXPECTED_ENGINE_VERSION);
  }
  if (options.checkExports !== false) {
    assert.equal(
      Object.keys(pkg.exports).length,
      EXPECTED_EXPORT_COUNT,
      `Expected exact ${EXPECTED_EXPORT_COUNT} subpath exports`,
    );
  }
}
