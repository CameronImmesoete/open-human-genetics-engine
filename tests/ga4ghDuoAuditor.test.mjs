/**
 * Studio #45 Wave 1 (v4.15.0): GA4GH Data Use Ontology (DUO v2.0) Machine-Readable
 * Consent & Transitive Cohort-Pooling Policy Engine (`./ga4gh-duo-auditor`).
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
} from './helpers/parityManifest.mjs';

import * as g25 from '../dist/index.js';
import * as licenseMeta from '../dist/licenseMeta.js';
import * as ohgeDecode from '../dist/ohgeDecode.js';
import * as duo from '../dist/ga4ghDuoAuditor.js';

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

function assertDeepFrozenNoNegZero(val, label = 'root') {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val) && !Object.is(val, -0), `${label} invalid number ${val}`);
    return;
  }
  if (!val || typeof val !== 'object') return;
  assert.ok(Object.isFrozen(val), `${label} must be frozen`);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`);
    return;
  }
  for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`);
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

describe('v4.15.0 Architecture: <=360 LOC, 0 B FLJS, G25-Free Closure, LicenseMeta, & +0 bin/ LOC', () => {
  it('enforces <=360 LOC, 0 B FLJS, G25-free closure, 4 verified DOIs, v2.2 <=85KB, and bin/ ratchet', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    assert.ok(pkg.exports['./ga4gh-duo-auditor']?.import);
    assert.ok(pkg.exports['./ga4ghDuoAuditor']?.types);

    const srcRaw = readFileSync(path.join(SRC_DIR, 'ga4ghDuoAuditor.ts'), 'utf8');
    const loc = srcRaw.split(/\r?\n/).length;
    assert.ok(loc <= 360, `src/ga4ghDuoAuditor.ts LOC (${loc}) > 360`);
    assert.doesNotMatch(srcRaw, /\b(?:node:|require\s*\(|process\.|Buffer\b|fetch\s*\(|document\.|window\.)/);
    assert.equal(srcRaw.includes('validateDatasetLicenseMeta'), false, 'Must not duplicate validateDatasetLicenseMeta');

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('ga4ghDuoAuditor'), false);
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'ga4ghDuoAuditor.js'));
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!FORBIDDEN_G25_FILES.has(bn) && !bn.startsWith('shard'), `Reached forbidden G25 dep ${bn}`);
    }

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((s, f) => s + statSync(path.join(DIST_DIR, f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) > 85,000 B`);

    const meta = licenseMeta.getDatasetLicenseMeta('ga4ghDuoAuditor');
    licenseMeta.assertCommercialSafeLicenseMeta(meta);
    for (const expectedDoi of ['10.3233/sw-243583', '10.1016/j.xgen.2023.100381', '10.1016/j.xgen.2021.100028', '10.1016/j.xgen.2021.100031']) {
      assert.ok(meta.primaryDois.includes(expectedDoi), `Missing DOI ${expectedDoi}`);
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(expectedDoi.toLowerCase()), false);
    }

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.15.0 GA4GH DUO v2.0 Exact Semilattice Algebra (Commutativity, Associativity, Idempotency)', () => {
  it('verifies meet(A,B)===meet(B,A), meet(meet(A,B),C)===meet(A,meet(B,C)), and meet(A,A)===A across all DUO states', () => {
    const elements = [
      duo.normalizeDuoPolicy({ permission: 'DUO:0000004' }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000042', modifiers: ['DUO:0000019'] }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000006', modifiers: ['DUO:0000018'] }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000007', diseaseScope: 'MONDO:0005015', modifiers: ['DUO:0000024'], moratoriumUntil: '2027-06-01' }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000007', diseaseScope: 'MONDO:0004975', modifiers: ['DUO:0000029'] }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000006', modifiers: ['DUO:0000016', 'DUO:0000022'], geographicRegions: ['EU', 'US'] }),
      duo.normalizeDuoPolicy({ permission: 'DUO:0000042', modifiers: ['DUO:0000022', 'DUO:0000024'], geographicRegions: ['US', 'CA'], moratoriumUntil: '2028-01-15' }),
    ];

    for (const A of elements) {
      assertDeepFrozenNoNegZero(A, 'normA');
      assert.deepEqual(duo.meetDuoPolicies(A, A), A, 'Idempotency failed');
      for (const B of elements) {
        const ab = duo.meetDuoPolicies(A, B);
        const ba = duo.meetDuoPolicies(B, A);
        assert.deepEqual(ab, ba, 'Commutativity failed');
        for (const C of elements) {
          const ab_c = duo.meetDuoPolicies(ab, C);
          const a_bc = duo.meetDuoPolicies(A, duo.meetDuoPolicies(B, C));
          assert.deepEqual(ab_c, a_bc, 'Associativity failed');
        }
      }
    }
  });
});

describe('v4.15.0 Transitive Cohort-Pooling Audit, Commercial/Moratorium/Embargo Blocks, & W3C ODRL Receipts', () => {
  it('blocks GRU ^ NPUNP commercial redistribution citing offending studyId and enforces MOR expiration boundary', () => {
    const cohorts = [
      { studyId: 'ohge_open_ref', permission: 'DUO:0000004', primaryDois: ['10.1038/s41586-019-1042-5'] },
      { studyId: 'ega_controlled_1', permission: 'DUO:0000042', modifiers: ['DUO:0000018'] },
    ];
    const snapshot = JSON.stringify(cohorts);

    const comm = duo.auditCohortPooling({
      cohorts,
      intendedUse: { purpose: 'general_research', commercialRedistribution: true, evaluationDateIso: '2027-01-01' },
    });
    assert.equal(JSON.stringify(cohorts), snapshot, 'Must not mutate caller cohorts');
    assertDeepFrozenNoNegZero(comm, 'commBlock');
    assert.equal(comm.allowed, false);
    assert.equal(comm.reason, 'non_profit_restriction_blocks_commercial');
    assert.deepEqual(comm.offendingStudyIds, ['ega_controlled_1']);
    assert.equal(comm.pre_screen_only, true);
    assert.match(comm.legal_disclaimer, /does not constitute legal advice or replace institutional DAC\/IRB/);

    // Non-commercial research on the same pool succeeds with verified W3C JSON-LD 1.1 / ODRL receipt
    const nonComm = duo.auditCohortPooling({
      cohorts,
      intendedUse: { purpose: 'general_research', commercialRedistribution: false, evaluationDateIso: '2027-01-01' },
    });
    assertDeepFrozenNoNegZero(nonComm, 'nonCommPass');
    assert.equal(nonComm.allowed, true);
    assert.equal(nonComm.odrlReceipt['@type'], 'odrl:Policy');
    assert.match(nonComm.odrlReceipt.receiptSha256, /^[0-9a-f]{64}$/);

    // Active MOR blocks before moratoriumUntil and permits strictly after expiration
    const morCohorts = [
      { studyId: 'ohge_open', permission: 'DUO:0000004' },
      { studyId: 'mor_study', permission: 'DUO:0000042', modifiers: ['DUO:0000024'], moratoriumUntil: '2027-06-01' },
    ];
    const beforeMor = duo.auditCohortPooling({
      cohorts: morCohorts,
      intendedUse: { purpose: 'general_research', commercialRedistribution: false, evaluationDateIso: '2027-05-31' },
    });
    assert.equal(beforeMor.allowed, false);
    assert.equal(beforeMor.reason, 'active_moratorium');
    assert.deepEqual(beforeMor.offendingStudyIds, ['mor_study']);

    const afterMor = duo.auditCohortPooling({
      cohorts: morCohorts,
      intendedUse: { purpose: 'general_research', commercialRedistribution: false, evaluationDateIso: '2027-06-02' },
    });
    assert.equal(afterMor.allowed, true);
  });

  it('fails closed on unknown DUO:* CURIEs, unmatched DS MONDO scopes, geographic conflicts, and EMBARGOED_DOI_SET hits', () => {
    const unknownCurie = duo.auditCohortPooling({
      cohorts: [{ studyId: 'bad_curie_study', permission: 'DUO:9999999' }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assertDeepFrozenNoNegZero(unknownCurie, 'unknownCurie');
    assert.equal(unknownCurie.allowed, false);
    assert.equal(unknownCurie.reason, 'unrecognized_duo_curie');
    assert.deepEqual(unknownCurie.offendingStudyIds, ['bad_curie_study']);
    assert.equal(unknownCurie.pre_screen_only, true);

    const dsMismatch = duo.auditCohortPooling({
      cohorts: [
        { studyId: 'ds_a', permission: 'DUO:0000007', diseaseScope: 'MONDO:0005015' },
        { studyId: 'ds_b', permission: 'DUO:0000007', diseaseScope: 'MONDO:0004975' },
      ],
      intendedUse: { purpose: 'disease_specific', diseaseScope: 'MONDO:0005015', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(dsMismatch.allowed, false);
    assert.equal(dsMismatch.reason, 'unmatched_disease_scope');

    const dsWrongUse = duo.auditCohortPooling({
      cohorts: [{ studyId: 'ds_a', permission: 'DUO:0000007', diseaseScope: 'MONDO:0005015' }],
      intendedUse: { purpose: 'disease_specific', diseaseScope: 'MONDO:0004975', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(dsWrongUse.allowed, false);
    assert.equal(dsWrongUse.reason, 'unmatched_disease_scope');

    const dsMatch = duo.auditCohortPooling({
      cohorts: [{ studyId: 'ds_a', permission: 'DUO:0000007', diseaseScope: 'MONDO:0005015' }],
      intendedUse: { purpose: 'disease_specific', diseaseScope: 'MONDO:0005015', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(dsMatch.allowed, true);

    // Geographic restriction conflict
    const geoBlock = duo.auditCohortPooling({
      cohorts: [
        { studyId: 'g1', permission: 'DUO:0000042', modifiers: ['DUO:0000022'], geographicRegions: ['EU'] },
        { studyId: 'g2', permission: 'DUO:0000042', modifiers: ['DUO:0000022'], geographicRegions: ['JP'] },
      ],
      intendedUse: { purpose: 'general_research', executionRegion: 'EU', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(geoBlock.allowed, false);
    assert.equal(geoBlock.reason, 'geographic_restriction_conflict');

    // Read-only EMBARGOED_DOI_SET check
    const embDoi = [...ohgeDecode.EMBARGOED_DOI_SET][0];
    const embBlock = duo.auditCohortPooling({
      cohorts: [{ studyId: 'emb_study', permission: 'DUO:0000004', primaryDois: [embDoi] }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(embBlock.allowed, false);
    assert.equal(embBlock.reason, 'embargoed_doi_blocked');
    assert.deepEqual(embBlock.offendingStudyIds, ['emb_study']);
  });

  it('enforces DUO:0000029 RTN, GSO modifier/HMB isolation, ODRL receipt determinism & UID non-collision, DoS caps, and strict meetDuoPolicies guards', () => {
    // DUO:0000029 = RTN succeeds with duty; DUO:0000012 (RS) fails closed
    const rtnOk = duo.auditCohortPooling({
      cohorts: [{ studyId: 'rtn_s', permission: 'DUO:0000042', modifiers: ['DUO:0000029'] }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(rtnOk.allowed, true);
    assert.equal(rtnOk.pooledPolicy.returnToResourceRequired, true);
    assert.ok(rtnOk.odrlReceipt['odrl:duty'].includes('duo:0000029 (RTN)'));

    const rsFail = duo.auditCohortPooling({
      cohorts: [{ studyId: 'rs_s', permission: 'DUO:0000042', modifiers: ['DUO:0000012'] }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(rsFail.allowed, false);
    assert.equal(rsFail.reason, 'unrecognized_duo_curie');

    // GSO as modifier on HMB/DS; HMB blocks non-biomedical genetic_study & general_research; GSO requires geneticStudy
    const hmbGenBlock = duo.auditCohortPooling({
      cohorts: [{ studyId: 'hmb_s', permission: 'DUO:0000006' }],
      intendedUse: { purpose: 'genetic_study', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(hmbGenBlock.allowed, false);
    assert.equal(hmbGenBlock.reason, 'purpose_narrower_than_intended_use');

    const hmbGsoNonGen = duo.auditCohortPooling({
      cohorts: [{ studyId: 'hmb_gso', permission: 'DUO:0000006', modifiers: ['DUO:0000016'] }],
      intendedUse: { purpose: 'biomedical', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(hmbGsoNonGen.allowed, false);
    assert.equal(hmbGsoNonGen.reason, 'genetics_only_restriction');

    const hmbGsoOk = duo.auditCohortPooling({
      cohorts: [{ studyId: 'hmb_gso', permission: 'DUO:0000006', modifiers: ['DUO:0000016'] }],
      intendedUse: { purpose: 'biomedical', geneticStudy: true, evaluationDateIso: '2027-01-01' },
    });
    assert.equal(hmbGsoOk.allowed, true);

    // Research-only blocks commercial_product; missing DS scope fails closed; inclusive MOR equality blocks
    const resComm = duo.auditCohortPooling({
      cohorts: [{ studyId: 'gru_s', permission: 'DUO:0000042' }],
      intendedUse: { purpose: 'commercial_product', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(resComm.allowed, false);
    assert.equal(resComm.reason, 'research_only_blocks_commercial_product');

    const badDs = duo.auditCohortPooling({
      cohorts: [{ studyId: 'bad_ds', permission: 'DUO:0000007' }],
      intendedUse: { purpose: 'disease_specific', diseaseScope: 'MONDO:0005015', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(badDs.allowed, false);
    assert.equal(badDs.reason, 'missing_or_invalid_disease_scope');

    const eqMor = duo.auditCohortPooling({
      cohorts: [{ studyId: 'eq_mor', permission: 'DUO:0000042', modifiers: ['DUO:0000024'], moratoriumUntil: '2027-06-01' }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-06-01' },
    });
    assert.equal(eqMor.allowed, false);
    assert.equal(eqMor.reason, 'active_moratorium');

    // Precise offendingStudyIds on executionRegion mismatch
    const regPrecise = duo.auditCohortPooling({
      cohorts: [
        { studyId: 'ok_us', permission: 'DUO:0000042', modifiers: ['DUO:0000022'], geographicRegions: ['EU', 'US'] },
        { studyId: 'only_eu', permission: 'DUO:0000042', modifiers: ['DUO:0000022'], geographicRegions: ['EU'] },
      ],
      intendedUse: { purpose: 'general_research', executionRegion: 'US', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(regPrecise.allowed, false);
    assert.deepEqual(regPrecise.offendingStudyIds, ['only_eu']);

    // ODRL receipt determinism across repeated & permuted cohort orders + UID '+' non-collision
    const r1 = duo.auditCohortPooling({
      cohorts: [{ studyId: 'a+b', permission: 'DUO:0000004' }, { studyId: 'c', permission: 'DUO:0000042' }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    const r1Perm = duo.auditCohortPooling({
      cohorts: [{ studyId: 'c', permission: 'DUO:0000042' }, { studyId: 'a+b', permission: 'DUO:0000004' }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    const r2 = duo.auditCohortPooling({
      cohorts: [{ studyId: 'a', permission: 'DUO:0000004' }, { studyId: 'b+c', permission: 'DUO:0000042' }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(r1.odrlReceipt.receiptSha256, r1Perm.odrlReceipt.receiptSha256);
    assert.notEqual(r1.odrlReceipt['odrl:uid'], r2.odrlReceipt['odrl:uid']);
    assert.notEqual(r1.odrlReceipt.receiptSha256, r2.odrlReceipt.receiptSha256);

    // Fail-closed policy precedence: unknown CURIE beats later cohort's invalid ISO date
    const prec = duo.auditCohortPooling({
      cohorts: [
        { studyId: 's0', permission: 'DUO:9999999' },
        { studyId: 's1', permission: 'DUO:0000042', modifiers: ['DUO:0000024'], moratoriumUntil: '2026-02-30' },
      ],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    });
    assert.equal(prec.allowed, false);
    assert.equal(prec.reason, 'unrecognized_duo_curie');

    // DoS caps, non-string primaryDois, invalid ISO date, and malformed meetDuoPolicies throw RangeError
    assert.throws(() => duo.normalizeDuoPolicy({ permission: 'DUO:0000042', modifiers: ['DUO:0000024'], moratoriumUntil: '2026-02-30' }), RangeError);
    assert.throws(() => duo.auditCohortPooling({
      cohorts: [{ studyId: 'dos_m', permission: 'DUO:0000042', modifiers: Array(17).fill('DUO:0000019') }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    }), RangeError);
    assert.throws(() => duo.auditCohortPooling({
      cohorts: [{ studyId: 'bad_doi', permission: 'DUO:0000004', primaryDois: [123] }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    }), RangeError);
    assert.throws(() => duo.auditCohortPooling({
      cohorts: [{ studyId: 'dos_d', permission: 'DUO:0000004', primaryDois: Array(65).fill('10.1000/a') }],
      intendedUse: { purpose: 'general_research', evaluationDateIso: '2027-01-01' },
    }), RangeError);
    assert.throws(() => duo.meetDuoPolicies({ basePermission: 'DUO:0000004' }, { basePermission: 'DUO:0000004' }), RangeError);
  });
});
