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
const bco = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'biocomputeBco.js')).href);
const prov = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'provenance.js')).href);
const licenseMeta = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'licenseMeta.js')).href);
const ohgeDecode = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'ohgeDecode.js')).href);

function assertDeepFrozenNoNegZero(val, label, seen = new Set()) {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label}: non-finite ${val}`);
    assert.equal(Object.is(val, -0), false, `${label}: -0 leaked`);
    return;
  }
  if (val === null || typeof val !== 'object' || seen.has(val)) return;
  seen.add(val);
  assert.equal(Object.isFrozen(val), true, `${label}: expected Object.freeze`);
  if (Array.isArray(val)) for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`, seen);
  else for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`, seen);
}

describe('v4.18.0 Architecture: <=410 LOC, 0 B FLJS, +0 B v2.2, G25-Free Closure, & +0 bin/ LOC', () => {
  it('enforces <=410 LOC, 0 B FLJS, exact +0 B v2.2 ceiling, provenance composition, 4 verified DOIs, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./biocompute-bco'], {
      types: './dist/biocomputeBco.d.ts',
      import: './dist/biocomputeBco.js',
    });
    assert.deepEqual(pkg.exports['./biocomputeBco'], {
      types: './dist/biocomputeBco.d.ts',
      import: './dist/biocomputeBco.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'biocomputeBco.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 410, `src/biocomputeBco.ts LOC (${loc}) > 410`);
    assert.match(srcText, /from\s+['"]\.\/provenance\.js['"]/, 'Must compose directly over src/provenance.ts');
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging))/);
    assert.equal(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1500, true);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);

    const expectedDois = ['10.5334/dsj-2026-024', '10.1093/database/baab008', '10.1093/bib/bbad375', '10.1371/journal.pbio.3000099'];
    const actualDois = Object.values(bco.BIOCOMPUTE_BCO_CITATIONS).map(c => c.doi);
    for (const d of expectedDois) {
      assert.ok(actualDois.includes(d), `Missing citation DOI ${d}`);
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(bco.BIOCOMPUTE_BCO_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(bco.BIOCOMPUTE_BCO_GUARD.ieee2791Compliant, true);
    assert.equal(bco.BIOCOMPUTE_BCO_GUARD.bcoSchemaVersion, '1.4.2');

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.18.0 IEEE 2791-2020 BioCompute Object (BCO v1.4.2) Compilation, JCS Etag, & Provenance Redaction', () => {
  it('compiles deterministic IEEE 2791-2020 BCO directly over src/provenance.ts with RFC 8785 JCS SHA-256 etag and zero raw leaks', () => {
    const synthPath = ['C:', 'Us' + 'ers', 'synth_tester', 'genome.txt'].join('\\');
    const synthEmail = ['synth_tester', 'example.org'].join('@');
    const env = prov.buildProvenanceEnvelope({
      surface: 'library',
      operation: 'fit-admixture',
      parameters: {
        preset: 'europe_migration',
        adc: 0.25,
        filePath: synthPath,
        email: synthEmail,
      },
      solverParameters: { tikhonovLambda: 0.002, maxSources: 8 },
      outputPayload: { distance: 0.0142, shares: { Germanic: 0.62, Celtic: 0.38 } },
      generatedAtUtc: '2027-01-01T12:00:00Z',
    });

    const input = {
      envelope: env,
      name: 'European Migration Period Admixture Benchmark',
      usabilityStatements: ['Reproducible non-clinical ancient DNA admixture modeling run on public reference cohorts.'],
      contributors: [{ name: 'Research Team', contribution: ['authoredBy'] }],
      keywords: ['population-genetics', 'archaeogenetics', 'openpca-25'],
      empiricalError: { '25d_rmse': 0.0000261, loo_k5_max_t2: 0.2179 },
      algorithmicError: { simplex_duality_gap_tol: 1e-12, tikhonov_lambda: 0.002 },
    };
    const snap = JSON.stringify(input);
    const doc1 = bco.compileBioComputeBco(input);
    const doc2 = bco.compileBioComputeBco(input);
    assert.equal(JSON.stringify(input), snap, 'Must not mutate caller input');
    assertDeepFrozenNoNegZero(doc1, 'bcoDoc');
    assert.equal(doc1.spec_version, 'https://w3id.org/ieee/ieee-2791-schema/2791object.json');
    assert.match(doc1.etag, /^[0-9a-f]{64}$/);
    assert.equal(doc1.etag, doc2.etag, 'RFC 8785 JCS SHA-256 etag must be deterministic');

    // Verify provenance.ts redaction carried through with zero OS path or email leakage
    const serialized = JSON.stringify(doc1);
    assert.equal(serialized.includes('synth_tester'), false);
    assert.equal(serialized.includes('genome.txt'), false);
    assert.ok(doc1.parametric_domain.some(p => p.param === 'adc' && p.value === '0.25'));
    assert.ok(doc1.parametric_domain.some(p => p.param === 'solver.tikhonovLambda' && p.value === '0.002'));
    assert.equal(doc1.error_domain.empirical_error['25d_rmse'], 0.0000261);
    assert.equal(doc1.error_domain.algorithmic_error.simplex_duality_gap_tol, 1e-12);

    // Offline validator confirms schema, semantics, and exact JCS etag
    const v = bco.validateBioComputeBco(doc1);
    assertDeepFrozenNoNegZero(v, 'bcoValid');
    assert.equal(v.valid, true);
    assert.equal(v.verifiedEtag, true);
    assert.equal(v.clinicalOverclaimDetected, false);
    assert.deepEqual(v.errors, []);

    // Tampering with parametric_domain or error_domain fails etag verification fail-closed
    const tampered = { ...doc1, error_domain: { ...doc1.error_domain, empirical_error: { '25d_rmse': 0.5 } } };
    const tv = bco.validateBioComputeBco(tampered);
    assert.equal(tv.valid, false);
    assert.equal(tv.verifiedEtag, false);
  });

  it('enforces assertNoClinicalOverclaim and fail-closed BCO v1.4.2 schema/semantic/redaction validation', () => {
    assert.throws(() => bco.assertNoClinicalOverclaim('This pipeline is FDA-cleared for clinical diagnosis of cancer.'), RangeError);
    assert.throws(() => bco.assertNoClinicalOverclaim('510(k) cleared medical diagnostic report to prescribe medication.'), RangeError);
    assert.doesNotThrow(() => bco.assertNoClinicalOverclaim('Research and educational population-genetics workflow only; not FDA-cleared and not a clinical diagnostic.'));

    // Compiler refuses clinical overclaim in usabilityStatements or name
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'cli', operation: 'fit', parameters: { preset: 'europe' }, outputPayload: { ok: true } },
      name: 'FDA-Approved Clinical Diagnostic Pipeline',
      usabilityStatements: ['Population benchmark'],
      contributors: [{ name: 'Analyst', contribution: ['authoredBy'] }],
      empiricalError: { rmse: 0.001 },
      algorithmicError: { tol: 1e-12 },
    }), RangeError);

    // Validator catches null, circular, missing domains, clinical overclaim, and inverted timestamps without throwing
    assert.equal(bco.validateBioComputeBco(null).valid, false);
    const circ = { spec_version: 'https://w3id.org/ieee/ieee-2791-schema/2791object.json', object_id: 'https://immesoete.cam/genetics/bco/x', etag: 'a'.repeat(64) };
    circ.self = circ;
    assert.equal(bco.validateBioComputeBco(circ).valid, false);

    const baseDoc = bco.compileBioComputeBco({
      provenanceOptions: { surface: 'mcp', operation: 'ohge_closest', parameters: { metric: 'euclidean' }, outputPayload: { k: 5 }, generatedAtUtc: '2027-01-01T00:00:00Z' },
      name: 'Nearest Reference Cohort Benchmark',
      usabilityStatements: ['Non-clinical historical genetic affinity audit.'],
      contributors: [{ name: 'Open Genetics Maintainer', contribution: ['authoredBy'] }],
      empiricalError: { metric_rmse: 0 },
      algorithmicError: { prune_exact: 'true' },
    });
    const overclaimed = { ...baseDoc, usability_domain: [...baseDoc.usability_domain, 'This workflow is FDA-approved for clinical diagnosis.'] };
    const ov = bco.validateBioComputeBco(overclaimed);
    assert.equal(ov.valid, false);
    assert.equal(ov.clinicalOverclaimDetected, true);

    // Forged envelope rejected fail-closed via verifyProvenanceEnvelope
    assert.throws(() => bco.compileBioComputeBco({
      envelope: { runId: 'forged', inputSha256: 'a'.repeat(64), outputSha256: 'b'.repeat(64), engine: { spdxLicenseUrl: 'http://evil', repositoryUrl: 'http://evil', packageName: 'x', version: '1' }, corpusManifest: { corpusManifestSha256: 'c'.repeat(64) } },
      name: 'Forged Env Test', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);

    // Missing & inverted timestamps, missing domains, prototype-pollution key, unredacted affiliation, error_domain overclaim, missing notice
    const noTs = { ...baseDoc, provenance_domain: { ...baseDoc.provenance_domain, created: undefined, modified: undefined } };
    assert.equal(bco.validateBioComputeBco(noTs).valid, false);
    const invTs = { ...baseDoc, provenance_domain: { ...baseDoc.provenance_domain, created: '2027-01-02T00:00:00Z', modified: '2027-01-01T00:00:00Z' } };
    assert.equal(bco.validateBioComputeBco(invTs).valid, false);
    const noIo = { ...baseDoc, io_domain: undefined };
    assert.equal(bco.validateBioComputeBco(noIo).valid, false);
    const protoBad = JSON.parse(`{"__proto__":{"polluted":true}}`);
    assert.equal(bco.validateBioComputeBco(protoBad).valid, false);
    const badAff = {
      ...baseDoc,
      provenance_domain: {
        ...baseDoc.provenance_domain,
        contributors: [{ name: 'A', contribution: ['authoredBy'], affiliation: ['user', 'example.org'].join('@'), orcid: 'bad-orcid' }],
      },
    };
    const affRes = bco.validateBioComputeBco(badAff);
    assert.equal(affRes.valid, false);
    assert.ok(affRes.errors.some(e => e.includes('orcid')));
    const errOver = { ...baseDoc, error_domain: { ...baseDoc.error_domain, algorithmic_error: { note: 'FDA-cleared clinical diagnostic.' } } };
    const errOverRes = bco.validateBioComputeBco(errOver);
    assert.equal(errOverRes.valid, false);
    assert.equal(errOverRes.clinicalOverclaimDetected, true);
    const noNotice = { ...baseDoc, usability_domain: ['Plain research statement without mandatory notice.'] };
    assert.equal(bco.validateBioComputeBco(noNotice).valid, false);

    // Oversized nested parameter (>512 chars serialized) compiles and round-trips through validateBioComputeBco cleanly
    const bigNested = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`param_key_${i}`, `value_entry_${i}_benchmark`]));
    const bigDoc = bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'big-params', parameters: { nested: bigNested }, outputPayload: { ok: true }, generatedAtUtc: '2027-01-01T00:00:00Z' },
      name: 'Oversized Nested Parameter Round-Trip',
      usabilityStatements: ['Verifies oversized parametric digest round-trip.'],
      contributors: [{ name: 'Maintainer', contribution: ['authoredBy'] }],
      empiricalError: { rmse: 0.001 }, algorithmicError: { tol: 1e-12 },
    });
    const bigVal = bco.validateBioComputeBco(bigDoc);
    assert.equal(bigVal.valid, true);
    assert.equal(bigVal.verifiedEtag, true);

    // Fractional-second RFC 3339 ordering ('.' < 'Z' ASCII trap): valid chronological passes, inverted fails
    const recomputeEtag = (doc) => prov.sha256Utf8Hex(prov.canonicalizeJson({
      provenance_domain: doc.provenance_domain, usability_domain: doc.usability_domain,
      description_domain: doc.description_domain, execution_domain: doc.execution_domain,
      parametric_domain: doc.parametric_domain, io_domain: doc.io_domain, error_domain: doc.error_domain,
    }));
    const validFrac = { ...baseDoc, provenance_domain: { ...baseDoc.provenance_domain, created: '2027-01-01T00:00:00Z', modified: '2027-01-01T00:00:00.500Z' } };
    validFrac.etag = recomputeEtag(validFrac);
    assert.equal(bco.validateBioComputeBco(validFrac).valid, true);
    const invFrac = { ...baseDoc, provenance_domain: { ...baseDoc.provenance_domain, created: '2027-01-01T00:00:00.999Z', modified: '2027-01-01T00:00:00Z' } };
    invFrac.etag = recomputeEtag(invFrac);
    assert.equal(bco.validateBioComputeBco(invFrac).valid, false);

    // Nested-key email redaction round-trips cleanly; >128-char key, >64-char version, and sensitive objectId fail closed
    const nestedKeyEmail = ['nested_user', 'example.org'].join('@');
    const nestedKeyDoc = bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'nested-key', parameters: { nested: { [nestedKeyEmail]: 1 } }, outputPayload: { ok: true }, generatedAtUtc: '2027-01-01T00:00:00Z' },
      name: 'Nested Key Hygiene', usabilityStatements: ['Redacts nested object keys.'],
      contributors: [{ name: 'Maintainer', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    });
    assert.equal(JSON.stringify(nestedKeyDoc).includes('nested_user'), false);
    assert.equal(bco.validateBioComputeBco(nestedKeyDoc).valid, true);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'long-key', parameters: { ['k'.repeat(130)]: 1 }, outputPayload: { ok: true } },
      name: 'Long Key', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'long-ver', parameters: { a: 1 }, outputPayload: { ok: true } },
      name: 'Long Ver', version: 'v'.repeat(70), usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'bad-oid', parameters: { a: 1 }, outputPayload: { ok: true } },
      objectId: 'https://example.org/bco/' + nestedKeyEmail,
      name: 'Bad OID', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);

    // Object-key hygiene & clinical-overclaim rejection in error_domain, environment_variables, and provenance_domain.version
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'bad-ek', parameters: { a: 1 }, outputPayload: { ok: true } },
      name: 'Bad Err Key', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { [nestedKeyEmail]: 0.1 }, algorithmicError: { a: 0 },
    }), RangeError);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'bad-ek2', parameters: { a: 1 }, outputPayload: { ok: true } },
      name: 'Bad Err Key 2', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { 'FDA-approved clinical diagnosis': 0.1 }, algorithmicError: { a: 0 },
    }), RangeError);
    const badEnvKey = { ...baseDoc, execution_domain: { ...baseDoc.execution_domain, environment_variables: { [nestedKeyEmail]: 'ok' } } };
    badEnvKey.etag = recomputeEtag(badEnvKey);
    assert.equal(bco.validateBioComputeBco(badEnvKey).valid, false);
    const badVerOver = { ...baseDoc, provenance_domain: { ...baseDoc.provenance_domain, version: 'FDA-approved clinical diagnostic' } };
    badVerOver.etag = recomputeEtag(badVerOver);
    const badVerRes = bco.validateBioComputeBco(badVerOver);
    assert.equal(badVerRes.valid, false);
    assert.equal(badVerRes.clinicalOverclaimDetected, true);

    // Compile-time overclaim rejection in parameters, solverParameters, and objectId
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'p-over', parameters: { note: 'FDA-approved clinical diagnosis' }, outputPayload: { ok: true } },
      name: 'Param Over', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'sp-over', parameters: { a: 1 }, solverParameters: { mode: 'FDA-cleared medical diagnostic' }, outputPayload: { ok: true } },
      name: 'Solver Param Over', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);
    assert.throws(() => bco.compileBioComputeBco({
      provenanceOptions: { surface: 'library', operation: 'oid-over', parameters: { a: 1 }, outputPayload: { ok: true } },
      objectId: 'https://example.org/bco/fda-approved',
      name: 'OID Over', usabilityStatements: ['Test'], contributors: [{ name: 'A', contribution: ['authoredBy'] }],
      empiricalError: { e: 0 }, algorithmicError: { a: 0 },
    }), RangeError);
  });
});

describe('v4.18.0 CLI & MCP Registry Integration (+0 bin/ LOC via src/toolRegistryV5.ts)', () => {
  it('dispatches biocompute-bco via CLI and ohge_biocompute_bco via STDIO MCP across all 4 modes', () => {
    const cliInfo = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'info', '--json'],
      { encoding: 'utf8' },
    ));
    assert.equal(cliInfo.guard.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(cliInfo.constants.bcoSchemaVersion, '1.4.2');

    // CLI check-overclaim: clean passes; affirmative overclaim and missing/non-string text fail closed
    const cliChkOk = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'check-overclaim', '--input-json', JSON.stringify({ text: 'Non-clinical research only.' }), '--json'],
      { encoding: 'utf8' },
    ));
    assert.equal(cliChkOk.ok, true);
    assert.throws(() => execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'check-overclaim', '--input-json', '{}', '--json'],
      { stdio: 'pipe' },
    ));
    assert.throws(() => execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'check-overclaim', '--input-json', JSON.stringify({ text: 'FDA-approved clinical diagnosis' }), '--json'],
      { stdio: 'pipe' },
    ));

    const compilePayload = {
      provenanceOptions: { surface: 'cli', operation: 'fit', parameters: { preset: 'europe_migration' }, outputPayload: { ok: true }, generatedAtUtc: '2027-01-01T00:00:00Z' },
      name: 'CLI BCO Smoke Test',
      usabilityStatements: ['Research reproducibility test.'],
      contributors: [{ name: 'Maintainer', contribution: ['authoredBy'] }],
      empiricalError: { rmse: 0.0001 },
      algorithmicError: { tol: 1e-12 },
    };
    const cliBco = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'compile', '--input-json', JSON.stringify(compilePayload), '--json'],
      { encoding: 'utf8' },
    ));
    assert.match(cliBco.etag, /^[0-9a-f]{64}$/);

    const cliVal = JSON.parse(execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), 'biocompute-bco', '--mode', 'validate', '--input-json', JSON.stringify({ bco: cliBco }), '--json'],
      { encoding: 'utf8' },
    ));
    assert.equal(cliVal.valid, true);
    assert.equal(cliVal.verifiedEtag, true);

    const frame = (obj) => {
      const b = Buffer.from(JSON.stringify(obj), 'utf8');
      return `Content-Length: ${b.length}\r\n\r\n${b.toString('utf8')}`;
    };
    const reqs = [
      frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } }),
      frame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      frame({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_biocompute_bco', arguments: { mode: 'info' } } }),
      frame({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ohge_biocompute_bco', arguments: { mode: 'compile', ...compilePayload } } }),
      frame({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ohge_biocompute_bco', arguments: { mode: 'validate', bco: cliBco } } }),
      frame({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_biocompute_bco', arguments: { mode: 'check_overclaim', text: 'Educational archaeogenetics analysis only.' } } }),
    ].join('');
    const mcpBuf = execFileSync(process.execPath, [path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')], { input: reqs });
    const msgs = [];
    const sep = Buffer.from('\r\n\r\n');
    let off = 0;
    while (off < mcpBuf.length) {
      const hdrEnd = mcpBuf.indexOf(sep, off);
      if (hdrEnd < 0) break;
      const len = Number(/Content-Length:\s*(\d+)/i.exec(mcpBuf.subarray(off, hdrEnd).toString('utf8'))[1]);
      const bodyStart = hdrEnd + 4;
      msgs.push(JSON.parse(mcpBuf.subarray(bodyStart, bodyStart + len).toString('utf8')));
      off = bodyStart + len;
    }
    const listResp = msgs.find(m => m.id === 2);
    assert.equal(listResp.result.tools.length, EXPECTED_MCP_TOOL_COUNT);
    assert.ok(listResp.result.tools.some(t => t.name === 'ohge_biocompute_bco'));
    for (const id of [3, 4, 5, 6]) {
      assert.notEqual(msgs.find(m => m.id === id).result.isError, true, `MCP id=${id} errored`);
    }
    assert.ok(EXPECTED_CLI_COMMAND_COUNT >= 64);
  });
});
