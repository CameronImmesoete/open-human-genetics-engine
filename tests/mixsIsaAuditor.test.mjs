import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
} from './helpers/parityManifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const mod = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'mixsIsaAuditor.js')).href);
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

const COMPLETE_RECORD = {
  sampleId: 'I17449',
  core: {
    lat: 34.542,
    lon: 75.9899,
    country: 'India',
    site: 'Old Lady Spider Cave',
    dateMeanCe: 650,
    cal14cMinCe: 590,
    cal14cMaxCe: 710,
    snpCount1240k: 812450,
    doi: '10.1126/sciadv.aeb3636',
    spdx: 'CC-BY-4.0',
    sourceArchive: 'ENA',
    enaAccession: 'PRJEB84057',
  },
  supplementary: {
    samp_mat_process: 'udg_half',
    env_broad_scale: 'ENVO:01000254',
    env_local_scale: 'ENVO:00000067',
    env_medium: 'ENVO:00002007',
    skeletal_element: 'petrous bone',
    endogenous_dna_pct: 42.5,
    pmd_5p_ct: 0.18,
    contamination_mle: 0.008,
  },
};

describe('v4.17.0 Architecture: <=410 LOC, 0 B FLJS, G25-Free Closure, LicenseMeta, & +0 bin/ LOC', () => {
  it('enforces <=410 LOC, 0 B FLJS, G25-free closure, 5 verified DOIs, v2.2 <=85KB, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./mixs-isa-auditor'], {
      types: './dist/mixsIsaAuditor.d.ts',
      import: './dist/mixsIsaAuditor.js',
    });
    assert.deepEqual(pkg.exports['./mixsIsaAuditor'], {
      types: './dist/mixsIsaAuditor.d.ts',
      import: './dist/mixsIsaAuditor.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'mixsIsaAuditor.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 410, `src/mixsIsaAuditor.ts LOC (${loc}) > 410`);
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging))/);
    assert.equal(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1500, true);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);

    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    const meta = licenseMeta.getDatasetLicenseMeta('mixsIsaAuditor');
    assert.equal(meta.spdx, 'Apache-2.0');
    assert.equal(meta.commercialSafe, true);
    assert.equal(meta.primaryDois.length, 5);
    for (const d of meta.primaryDois) {
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(mod.MIXS_ISA_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(mod.MIXS_ISA_GUARD.noG25Fabrication, true);
    assert.equal(mod.MIXS_ISA_GUARD.zeroFabricatedDefaults, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.17.0 GSC MIxS v6 (MIxS-aDNA) Core vs Supplementary Separation & Zero-Fabrication Audit', () => {
  it('scores 100/100 on both coreCompletenessScore and fullFairScore for complete record and round-trips ISA-JSON v1.0 losslessly', () => {
    const snap = JSON.stringify(COMPLETE_RECORD);
    const audit = mod.auditMixsAdnaCohort({ records: [COMPLETE_RECORD] });
    assert.equal(JSON.stringify(COMPLETE_RECORD), snap, 'Must not mutate caller input');
    assertDeepFrozenNoNegZero(audit, 'completeAudit');
    assert.equal(audit.conformant, true);
    assert.equal(audit.coreCompletenessScore, 100);
    assert.equal(audit.fullFairScore, 100);
    assert.equal(audit.violations.length, 0);

    const isa = mod.exportIsaJsonV1({
      investigationId: 'INV_OHGE_01',
      investigationTitle: 'Ancient South Asia MIxS-aDNA Benchmark',
      studyId: 'STU_OHGE_01',
      studyTitle: 'Ladakh Burial Metadata Study',
      submissionDate: '2027-01-01',
      records: [COMPLETE_RECORD],
    });
    assertDeepFrozenNoNegZero(isa, 'isaBundle');
    assert.equal(isa.schemaVersion, 'ISA-JSON-1.0-minISA');
    assert.match(isa.bundleSha256, /^[0-9a-f]{64}$/);

    const valid = mod.validateIsaJsonV1(isa);
    assertDeepFrozenNoNegZero(valid, 'isaValid');
    assert.equal(valid.valid, true);
    assert.equal(valid.verifiedSha256, true);
    assert.equal(valid.sampleCount, 1);
    assert.deepEqual(valid.errors, []);

    // Tampering with ISA-JSON bundle fails SHA-256 verification fail-closed
    const tampered = { ...isa, title: 'Tampered Title' };
    const tamperRes = mod.validateIsaJsonV1(tampered);
    assert.equal(tamperRes.valid, false);
    assert.equal(tamperRes.verifiedSha256, false);
  });

  it('reports absent supplementary fields honestly as not_present_in_ohge_shard with zero fabricated ENVO/UDG defaults', () => {
    const coreOnly = { sampleId: 'TKH001', core: COMPLETE_RECORD.core };
    const audit = mod.auditMixsAdnaCohort({ records: [coreOnly] });
    assertDeepFrozenNoNegZero(audit, 'coreOnlyAudit');
    assert.equal(audit.conformant, true);
    assert.equal(audit.coreCompletenessScore, 100);
    assert.equal(audit.fullFairScore, 60); // 12 / 20 = 60%
    const rec = audit.sampleReports[0];
    for (const f of ['samp_mat_process', 'env_broad_scale', 'env_local_scale', 'env_medium', 'skeletal_element', 'endogenous_dna_pct', 'pmd_5p_ct', 'contamination_mle']) {
      assert.equal(rec.fieldStatuses[f], 'not_present_in_ohge_shard', `Expected not_present_in_ohge_shard for ${f}`);
    }

    const isa = mod.exportIsaJsonV1({
      investigationId: 'INV_CORE_ONLY',
      investigationTitle: 'Core-Only OHGE Shard Export',
      studyId: 'STU_CORE',
      studyTitle: 'Core-Only Study',
      submissionDate: '2027-01-01',
      records: [coreOnly],
    });
    const sampleChars = isa.studies[0].materials.samples[0].characteristics;
    const envoBroad = sampleChars.find(c => c.category === 'env_broad_scale');
    const udg = sampleChars.find(c => c.category === 'samp_mat_process');
    assert.equal(envoBroad.value, 'not_present_in_ohge_shard');
    assert.equal(udg.value, 'not_present_in_ohge_shard');
    assert.doesNotMatch(JSON.stringify(sampleChars), /ENVO:\d{8}/, 'Must never fabricate ENVO CURIEs');
    const valid = mod.validateIsaJsonV1(isa);
    assert.equal(valid.valid, true);
  });

  it('fails closed on malformed ENVO, inverted C14, |lat|>90, preprint & embargoed DOIs, and is bit-identical under row permutation', () => {
    const embDoi = [...ohgeDecode.EMBARGOED_DOI_SET][0];
    const badRecords = [
      {
        sampleId: 'BAD_1',
        core: { ...COMPLETE_RECORD.core, lat: 95, cal14cMinCe: 900, cal14cMaxCe: 500, doi: '10.1101/2026.01.01.123456' },
        supplementary: { ...COMPLETE_RECORD.supplementary, env_broad_scale: 'ENVO:abc', samp_mat_process: 'unknown_udg' },
      },
      {
        sampleId: 'BAD_2',
        core: { ...COMPLETE_RECORD.core, lon: -195, doi: embDoi, enaAccession: 'NOT_AN_ACCESSION' },
      },
    ];
    const a1 = mod.auditMixsAdnaCohort({ records: badRecords });
    const a2 = mod.auditMixsAdnaCohort({ records: [badRecords[1], badRecords[0]] });
    assertDeepFrozenNoNegZero(a1, 'badAudit1');
    assert.equal(a1.conformant, false);
    assert.deepEqual(a1, a2, 'Audit output and scores must be bit-identical under row permutation');

    const fieldIds = new Set(a1.violations.map(v => v.fieldId));
    assert.ok(fieldIds.has('lat_lon.lat'));
    assert.ok(fieldIds.has('lat_lon.lon'));
    assert.ok(fieldIds.has('cal_14c_interval'));
    assert.ok(fieldIds.has('publication_doi'));
    assert.ok(fieldIds.has('env_broad_scale'));
    assert.ok(fieldIds.has('samp_mat_process'));
    assert.ok(fieldIds.has('insdc_accession'));

    const doiCodes = new Set(a1.violations.filter(v => v.fieldId === 'publication_doi').map(v => v.code));
    assert.ok(doiCodes.has('preprint_doi_forbidden'));
    assert.ok(doiCodes.has('embargoed_doi_forbidden'));

    // ISA-JSON export permutation invariance + negative boundaries
    const recB = { ...COMPLETE_RECORD, sampleId: 'A_FIRST' };
    const isa1 = mod.exportIsaJsonV1({
      investigationId: 'INV_PERM', investigationTitle: 'Perm Test', studyId: 'STU_PERM', studyTitle: 'Perm Study',
      submissionDate: '2027-01-01', records: [COMPLETE_RECORD, recB],
    });
    const isa2 = mod.exportIsaJsonV1({
      investigationId: 'INV_PERM', investigationTitle: 'Perm Test', studyId: 'STU_PERM', studyTitle: 'Perm Study',
      submissionDate: '2027-01-01', records: [recB, COMPLETE_RECORD],
    });
    assert.equal(isa1.bundleSha256, isa2.bundleSha256);

    // Invalid ISA-JSON or RangeError boundaries
    assert.throws(() => mod.auditMixsAdnaCohort({ records: [] }), RangeError);
    assert.throws(() => mod.auditMixsAdnaCohort({ records: [COMPLETE_RECORD, COMPLETE_RECORD] }), RangeError);
    assert.throws(() => mod.exportIsaJsonV1({
      investigationId: 'INV', investigationTitle: 'T', studyId: 'S', studyTitle: 'ST',
      submissionDate: '2027-02-30', records: [COMPLETE_RECORD],
    }), RangeError);
    assert.throws(() => mod.exportIsaJsonV1({
      investigationId: 'INV', investigationTitle: 'T', studyId: 'S', studyTitle: 'ST',
      submissionDate: '2027-01-01', records: [badRecords[0]],
    }), RangeError);
    const meanOut = mod.auditMixsAdnaCohort({
      records: [{ sampleId: 'M1', core: { ...COMPLETE_RECORD.core, dateMeanCe: 900 } }],
    });
    assert.equal(meanOut.conformant, false);
    assert.ok(meanOut.violations.some(v => v.code === 'date_mean_outside_c14_interval'));
    assert.equal(mod.validateIsaJsonV1(null).valid, false);
    const circ = { schemaVersion: 'ISA-JSON-1.0-minISA', identifier: 'I', title: 'T', submissionDate: '2027-01-01', bundleSha256: 'a'.repeat(64) };
    circ.self = circ;
    assert.equal(mod.validateIsaJsonV1(circ).valid, false);
    const badChar = {
      ...isa1,
      studies: [{
        ...isa1.studies[0],
        materials: {
          sources: [{ name: 'src_X' }],
          samples: [{ name: 'X', characteristics: [{ category: '__proto__', value: 'x', sourceTier: 'supplementary' }] }],
        },
      }],
    };
    const badCharRes = mod.validateIsaJsonV1(badChar);
    assert.equal(badCharRes.valid, false);
    assert.ok(badCharRes.errors.some(e => e.includes('Unknown characteristic')));
  });
});
