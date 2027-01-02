import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
const croissant = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'croissantRai.js')).href);
const m89ManifestMod = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'm89Manifest.js')).href);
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

describe('v4.19.0 Architecture: <=410 LOC, 0 B FLJS, +0 B v2.2, G25-Free & Zero-HYDE Closure, & +0 bin/ LOC', () => {
  it('enforces <=410 LOC, 0 B FLJS, exact +0 B v2.2 ceiling, ohgeCrypto SHA-256, zero HYDE imports, 2 verified DOIs, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./croissant-rai'], {
      types: './dist/croissantRai.d.ts',
      import: './dist/croissantRai.js',
    });
    assert.deepEqual(pkg.exports['./croissantRai'], {
      types: './dist/croissantRai.d.ts',
      import: './dist/croissantRai.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'croissantRai.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 410, `src/croissantRai.ts LOC (${loc}) > 410`);
    assert.match(srcText, /from\s+['"]\.\/ohgeCrypto\.js['"]/, 'Must use src/ohgeCrypto.ts for synchronous SHA-256');
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging|hyde))/i);
    assert.doesNotMatch(srcText, /\bhyde\b/i, 'Must have zero HYDE 3.3 references or imports in src/croissantRai.ts');
    assert.ok(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1200, 'dist/index.js must stay <= 1200 B');

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);

    const expectedDois = ['10.1145/3650203.3663326', '10.52202/079017-2610'];
    const actualDois = Object.values(croissant.CROISSANT_RAI_CITATIONS).map(c => c.doi);
    for (const d of expectedDois) {
      assert.ok(actualDois.includes(d), `Missing citation DOI ${d}`);
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(croissant.CROISSANT_RAI_GUARD.croissantSpecVersion, '1.0');
    assert.equal(croissant.CROISSANT_RAI_GUARD.raiSpecVersion, '1.0');
    assert.equal(croissant.CROISSANT_RAI_GUARD.zeroHydeImportsInSrc, true);
    assert.equal(croissant.CROISSANT_RAI_GUARD.clinicalDiagnostic, false);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.19.0 MLCommons Croissant v1.0 + RAI v1.0 Compilation, ohgeCrypto SHA-256, & Foreign Keys', () => {
  it('compiles full OpenPCA-25 M89 shard catalog into deterministic W3C JSON-LD 1.1 Croissant v1.0 + RAI descriptor', () => {
    const manifest = m89ManifestMod.M89_SHARD_MANIFEST;
    const input = {
      name: 'OHGE OpenPCA-25 Global Reference Shards',
      datePublished: '2027-01-02T00:00:00Z',
      dataBiases: ['Caller note: tropical rainforest and high-latitude Holocene preservation gaps remain under-sampled.'],
      dataLimitations: ['Caller note: pooled population centroids cannot represent individual genetic ancestry.'],
      extraFiles: [
        {
          id: 'file/readme-notes',
          name: 'openpca25-release-notes.txt',
          description: 'OpenPCA-25 shard release notes',
          contentUrl: 'https://github.com/CameronImmesoete/open-human-genetics-engine/blob/main/README.md',
          encodingFormat: 'text/plain',
          utf8Content: 'OpenPCA-25 Apache-2.0 reproducible shard catalog\n',
        },
      ],
    };
    const snap = JSON.stringify(input);
    const res1 = croissant.compileCroissantRaiDescriptor(input);
    const res2 = croissant.compileCroissantRaiDescriptor(input);
    assert.equal(JSON.stringify(input), snap, 'Must not mutate caller input');
    assertDeepFrozenNoNegZero(res1, 'compileResult');

    assert.equal(res1.descriptorSha256, res2.descriptorSha256);
    assert.match(res1.descriptorSha256, /^[0-9a-f]{64}$/);
    const doc = res1.descriptor;
    assert.equal(doc['@type'], 'sc:Dataset');
    assert.equal(doc['@context']['@vocab'], 'https://schema.org/');
    assert.equal(doc['@context'].cr, 'http://mlcommons.org/croissant/');
    assert.equal(doc['@context'].rai, 'http://mlcommons.org/croissant/RAI/');
    assert.deepEqual(doc.conformsTo, [
      'http://mlcommons.org/croissant/1.0',
      'http://mlcommons.org/croissant/RAI/1.0',
    ]);

    // 1 shared-dict + 85 M89 shards + 1 extraFile = 87 FileObjects + 1 cr:FileSet covering all 85 shards
    assert.equal(doc.distribution.length, manifest.shards.length + 3);
    assert.equal(res1.summary.shardCount, manifest.shards.length);
    assert.equal(res1.summary.fileObjectCount, manifest.shards.length + 2);
    const fileSetObj = doc.distribution.find(f => f['@type'] === 'cr:FileSet');
    assert.ok(fileSetObj);
    assert.equal(fileSetObj['@id'], 'fileset/m89-ohge-v2');
    assert.equal(fileSetObj.containedIn.length, manifest.shards.length);
    assert.ok(doc.recordSet[2].field.every(f => f.source?.fileSet?.['@id'] === 'fileset/m89-ohge-v2'));

    // Verify synchronous ohgeCrypto SHA-256 matches Node crypto byte-for-byte
    const expectedExtraHash = crypto
      .createHash('sha256')
      .update('OpenPCA-25 Apache-2.0 reproducible shard catalog\n', 'utf8')
      .digest('hex');
    const extraObj = doc.distribution.find(f => f['@id'] === 'file/readme-notes');
    assert.ok(extraObj);
    assert.equal(extraObj.sha256, expectedExtraHash);
    assert.equal(croissant.computeFileObjectSha256(new Uint8Array([1, 2, 3, 4])),
      crypto.createHash('sha256').update(Buffer.from([1, 2, 3, 4])).digest('hex'));

    // Verify RecordSets, typed Fields, keys, segregated Track A vs Track B basis rows, and foreign keys
    assert.equal(doc.recordSet.length, 3);
    const rsIds = doc.recordSet.map(r => r['@id']);
    assert.deepEqual(rsIds, ['rs/basis', 'rs/shards', 'rs/cohorts']);
    assert.equal(res1.summary.foreignKeyCount, 3);
    const basisIds = doc.recordSet[0].data.map(r => r.basis_id);
    assert.deepEqual(basisIds, ['official_g25_25d', 'openpca25_1kgp_hgdp_sgdp_v1']);
    const trackARows = doc.recordSet[1].data.filter(r => r.track === 'track_a');
    const trackBRows = doc.recordSet[1].data.filter(r => r.track === 'track_b');
    assert.ok(trackARows.length > 0 && trackARows.every(r => r.basis_id === 'official_g25_25d'));
    assert.ok(trackBRows.length > 0 && trackBRows.every(r => r.basis_id === 'openpca25_1kgp_hgdp_sgdp_v1'));

    // Manifest-derived + caller-supplied rai:dataBiases
    assert.ok(doc['rai:dataBiases'].length >= 4);
    assert.ok(doc['rai:dataBiases'].some(b => /regional sampling skew/i.test(b)));
    assert.ok(doc['rai:dataBiases'].some(b => /epoch/i.test(b)));
    assert.ok(doc['rai:dataBiases'].some(b => /tropical rainforest/i.test(b)));

    // Validate compiled descriptor offline including SHA-256 match
    const val = croissant.validateCroissantRaiDescriptor(doc, { expectedSha256: res1.descriptorSha256 });
    assertDeepFrozenNoNegZero(val, 'validateResult');
    assert.equal(val.valid, true, `Unexpected validation errors: ${val.errors.join('; ')}`);
    assert.equal(val.verifiedSha256, true);
    assert.equal(val.foreignKeyCount, 3);
    assert.equal(val.errors.length, 0);
  });

  it('supports deterministic shard filtering by epoch, worldScope, track, and maxShards while rejecting sensitive leaks', () => {
    const filtered = croissant.compileCroissantRaiDescriptor({
      epochs: ['migration'],
      worldScopes: ['europe', 'south_asia'],
      tracks: ['track_a'],
      maxShards: 4,
    });
    assert.ok(filtered.summary.shardCount >= 1 && filtered.summary.shardCount <= 4);
    assert.deepEqual(filtered.descriptor.recordSet[0].data.map(r => r.basis_id), ['official_g25_25d']);
    assert.ok(filtered.descriptor.recordSet[1].data.every(r => r.basis_id === 'official_g25_25d'));
    const val = croissant.validateCroissantRaiDescriptor(filtered.descriptor, { expectedSha256: filtered.descriptorSha256 });
    assert.equal(val.valid, true);
    assert.equal(croissant.validateCroissantRaiDescriptor(filtered.descriptor, null).valid, false);

    // Rejects reserved FileSet ID collision, OS paths, emails, secrets, and invalid filters fail-closed
    assert.throws(() => croissant.compileCroissantRaiDescriptor({
      maxShards: 1,
      extraFiles: [{ id: 'fileset/m89-ohge-v2', name: 'x', description: 'x', contentUrl: 'https://example.org/x', encodingFormat: 'text/plain', utf8Content: 'x' }],
    }), RangeError);
    const synthPath = ['C:', 'Us' + 'ers', 'synth_tester', 'data.ohge'].join('\\');
    const synthEmail = ['synth_tester', 'example.org'].join('@');
    assert.throws(() => croissant.compileCroissantRaiDescriptor({ dataBiases: [`Bias at ${synthPath}`] }), RangeError);
    assert.throws(() => croissant.compileCroissantRaiDescriptor({ dataLimitations: [`Contact ${synthEmail}`] }), RangeError);
    assert.throws(() => croissant.compileCroissantRaiDescriptor({ epochs: ['invalid_epoch'] }), RangeError);
    assert.throws(() => croissant.compileCroissantRaiDescriptor({ baseUrl: 'http://insecure.example.org/' }), RangeError);
    assert.throws(() => croissant.compileCroissantRaiDescriptor({ maxShards: 0 }), RangeError);
  });
});

describe('v4.19.0 Adversarial Offline Structural Validator (Zero-Throw Fail-Closed)', () => {
  it('rejects tampered SHA-256, dangling foreign keys, broken FileObject refs, bad dataTypes, missing RAI, cycles, & leaks', () => {
    const compiled = croissant.compileCroissantRaiDescriptor({ maxShards: 3 });
    const clone = () => JSON.parse(JSON.stringify(compiled.descriptor));

    // 1. Tampered SHA-256
    const badSha = croissant.validateCroissantRaiDescriptor(compiled.descriptor, {
      expectedSha256: '0'.repeat(64),
    });
    assert.equal(badSha.valid, false);
    assert.equal(badSha.verifiedSha256, false);
    assert.ok(badSha.errors.some(e => /sha-?256/i.test(e)));

    // 2. Dangling foreign key reference
    const danglingFk = clone();
    danglingFk.recordSet[2].field[1].references = { field: { '@id': 'rs/nonexistent/id' } };
    const fkRes = croissant.validateCroissantRaiDescriptor(danglingFk);
    assert.equal(fkRes.valid, false);
    assert.ok(fkRes.errors.some(e => /foreign key|references/i.test(e)));

    // 3. Self-referencing RecordSet foreign key
    const selfFk = clone();
    selfFk.recordSet[2].field[1].references = { field: { '@id': 'rs/cohorts/cohort_id' } };
    const selfFkRes = croissant.validateCroissantRaiDescriptor(selfFk);
    assert.equal(selfFkRes.valid, false);
    assert.ok(selfFkRes.errors.some(e => /self-referencing/i.test(e)));

    // 4. Dangling FileObject source reference
    const badSrc = clone();
    badSrc.recordSet[2].field[0].source = { fileObject: { '@id': 'file/missing.ohge' }, extract: { column: 'cohort_id' } };
    const srcRes = croissant.validateCroissantRaiDescriptor(badSrc);
    assert.equal(srcRes.valid, false);
    assert.ok(srcRes.errors.some(e => /fileObject/i.test(e)));

    // 5. Invalid Field dataType & invalid FileObject sha256
    const badType = clone();
    badType.recordSet[0].field[0].dataType = 'sc:ArbitraryScript';
    badType.distribution[0].sha256 = 'NOT-A-VALID-SHA256';
    const typeRes = croissant.validateCroissantRaiDescriptor(badType);
    assert.equal(typeRes.valid, false);
    assert.ok(typeRes.errors.some(e => /dataType/i.test(e)));
    assert.ok(typeRes.errors.some(e => /sha256/i.test(e)));

    // 6. Missing RAI conformsTo and empty rai:dataBiases
    const badRai = clone();
    badRai.conformsTo = ['http://mlcommons.org/croissant/1.0'];
    badRai['rai:dataBiases'] = [];
    const raiRes = croissant.validateCroissantRaiDescriptor(badRai);
    assert.equal(raiRes.valid, false);
    assert.ok(raiRes.errors.some(e => /RAI/i.test(e)));
    assert.ok(raiRes.errors.some(e => /rai:dataBiases/i.test(e)));

    // 7. Prototype pollution, cyclic object, NaN/function with expectedSha256, missing key, unsafe URL, long RAI text, & leaks never throw
    const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
    assert.equal(croissant.validateCroissantRaiDescriptor(polluted).valid, false);
    const cyc = clone();
    cyc.self = cyc;
    const cycRes = croissant.validateCroissantRaiDescriptor(cyc);
    assert.equal(cycRes.valid, false);
    assert.ok(cycRes.errors.some(e => /cyclic/i.test(e)));

    const nanDoc = clone();
    nanDoc.recordSet[0].data[0].sample_count = Number.NaN;
    const nanRes = croissant.validateCroissantRaiDescriptor(nanDoc, { expectedSha256: '0'.repeat(64) });
    assert.equal(nanRes.valid, false);
    assert.ok(nanRes.errors.some(e => /non-finite/i.test(e)));

    const fnDoc = clone();
    fnDoc.extraFn = () => 1;
    const fnRes = croissant.validateCroissantRaiDescriptor(fnDoc, { expectedSha256: '0'.repeat(64) });
    assert.equal(fnRes.valid, false);
    assert.ok(fnRes.errors.some(e => /non-JSON/i.test(e)));

    const noKey = clone();
    noKey.recordSet[0].key = [];
    noKey.url = 'javascript:alert(1)';
    const noKeyRes = croissant.validateCroissantRaiDescriptor(noKey);
    assert.equal(noKeyRes.valid, false);
    assert.ok(noKeyRes.errors.some(e => /key/i.test(e)));
    assert.ok(noKeyRes.errors.some(e => /url/i.test(e)));

    const longUrl = 'https://example.org/' + 'a'.repeat(430);
    const longUrlCompiled = croissant.compileCroissantRaiDescriptor({ maxShards: 2, url: longUrl });
    assert.equal(croissant.validateCroissantRaiDescriptor(longUrlCompiled.descriptor, { expectedSha256: longUrlCompiled.descriptorSha256 }).valid, true);
    const longRaiDoc = clone();
    longRaiDoc['rai:dataBiases'][0] = 'a'.repeat(346) + 'https://example.org/dataset/openpca25 ' + 'x'.repeat(260);
    assert.equal(croissant.validateCroissantRaiDescriptor(longRaiDoc).valid, true);
    longRaiDoc['rai:dataBiases'][0] += ' ' + ['C:', 'Us' + 'ers', 'late_leak', 'raw.vcf'].join('\\');
    assert.equal(croissant.validateCroissantRaiDescriptor(longRaiDoc).valid, false);

    // Non-string dataType with null toString/valueOf must never throw
    const badDataTypeObj = clone();
    badDataTypeObj.recordSet[0].field[0].dataType = { toString: null, valueOf: null };
    const dtObjRes = croissant.validateCroissantRaiDescriptor(badDataTypeObj);
    assert.equal(dtObjRes.valid, false);
    assert.ok(dtObjRes.errors.some(e => /dataType/i.test(e)));

    // Dual source (valid fileObject + dangling fileSet) must be rejected
    const dualSrc = clone();
    dualSrc.recordSet[2].field[0].source = { fileObject: { '@id': 'file/shared-dict' }, fileSet: { '@id': 'fileset/missing' }, extract: { column: 'cohort_id' } };
    assert.equal(croissant.validateCroissantRaiDescriptor(dualSrc).valid, false);

    const leaked = clone();
    leaked['rai:dataBiases'].push(['C:', 'Us' + 'ers', 'leak_user', 'raw.vcf'].join('\\'));
    const leakRes = croissant.validateCroissantRaiDescriptor(leaked);
    assert.equal(leakRes.valid, false);
    assert.ok(leakRes.errors.some(e => /sensitive|provenance/i.test(e)));

    for (const bad of [null, undefined, 42, 'str', []]) {
      const r = croissant.validateCroissantRaiDescriptor(bad);
      assert.equal(r.valid, false);
    }
  });
});

describe('v4.19.0 CLI & STDIO MCP Integration (+0 bin/ LOC via src/toolRegistryV5.ts)', () => {
  it('dispatches croissant-rai CLI across all 4 modes and fails closed on invalid modes', () => {
    const cliPath = path.join(REPO_ROOT, 'bin', 'g25-cli.mjs');
    const runCli = args => JSON.parse(execFileSync(process.execPath, [cliPath, ...args, '--json'], { encoding: 'utf8' }));

    const infoOut = runCli(['croissant-rai', '--mode', 'info']);
    assert.equal(infoOut.guard.croissantSpecVersion, '1.0');
    assert.equal(infoOut.citations.length, 2);

    const compOut = runCli(['croissant-rai', '--mode', 'compile', '--input-json', JSON.stringify({ maxShards: 2 })]);
    assert.equal(compOut.summary.shardCount, 2);
    assert.match(compOut.descriptorSha256, /^[0-9a-f]{64}$/);

    const valOut = runCli([
      'croissant-rai',
      '--mode',
      'validate',
      '--input-json',
      JSON.stringify({ descriptor: compOut.descriptor, expectedSha256: compOut.descriptorSha256 }),
    ]);
    assert.equal(valOut.valid, true);
    assert.equal(valOut.verifiedSha256, true);

    const badShaCli = runCli([
      'croissant-rai',
      '--mode',
      'validate',
      '--input-json',
      JSON.stringify({ descriptor: compOut.descriptor, expectedSha256: '' }),
    ]);
    assert.equal(badShaCli.valid, false);
    assert.equal(badShaCli.verifiedSha256, false);

    const hashOut = runCli([
      'croissant-rai',
      '--mode',
      'hash-file',
      '--input-json',
      JSON.stringify({ utf8Content: 'ohge-croissant-check' }),
    ]);
    assert.equal(hashOut.sha256, crypto.createHash('sha256').update('ohge-croissant-check', 'utf8').digest('hex'));

    assert.throws(() => execFileSync(process.execPath, [cliPath, 'croissant-rai', '--mode', 'bogus', '--json'], { stdio: 'pipe' }));
  });

  it('dispatches ohge_croissant_rai and g25_croissant_rai alias via STDIO MCP with exact parity counts', () => {
    const mcpPath = path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs');
    const compiled = croissant.compileCroissantRaiDescriptor({ maxShards: 2 });
    const reqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_croissant_rai', arguments: { mode: 'info' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ohge_croissant_rai', arguments: { mode: 'compile', maxShards: 2 } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'g25_croissant_rai', arguments: { mode: 'validate', descriptor: compiled.descriptor, expectedSha256: compiled.descriptorSha256 } } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_croissant_rai', arguments: { mode: 'hash_file', utf8Content: 'ohge-croissant-check' } } },
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'ohge_croissant_rai', arguments: { mode: 'info', extraForbidden: true } } },
    ];
    const stdout = execFileSync(process.execPath, [mcpPath], {
      input: reqs.map(r => JSON.stringify(r)).join('\n') + '\n',
      encoding: 'utf8',
    });
    const resps = stdout.trim().split('\n').map(l => JSON.parse(l));
    const listResp = resps.find(r => r.id === 2);
    assert.equal(listResp.result.tools.length, EXPECTED_MCP_TOOL_COUNT);
    assert.ok(listResp.result.tools.some(t => t.name === 'ohge_croissant_rai'));

    const parseTool = id => JSON.parse(resps.find(r => r.id === id).result.content[0].text);
    assert.equal(parseTool(3).guard.croissantSpecVersion, '1.0');
    assert.equal(parseTool(4).summary.shardCount, 2);
    assert.equal(parseTool(5).valid, true);
    assert.equal(parseTool(5).verifiedSha256, true);
    assert.equal(parseTool(6).sha256, crypto.createHash('sha256').update('ohge-croissant-check', 'utf8').digest('hex'));
    assert.equal(resps.find(r => r.id === 7).result.isError, true);

    const cliMod = execFileSync(process.execPath, [path.join(REPO_ROOT, 'bin', 'g25-cli.mjs'), '--help'], { encoding: 'utf8' });
    assert.ok(cliMod.includes('croissant-rai'));
    assert.equal(EXPECTED_CLI_COMMAND_COUNT, 65);
  });
});
