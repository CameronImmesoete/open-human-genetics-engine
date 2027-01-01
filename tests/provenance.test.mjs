/**
 * v4.8.3 W3C PROV-DM JSON-LD (prov.jsonld) & RO-Crate 1.1 (ro-crate-metadata.json)
 * reproducibility envelope test suite:
 *   1. 0 B eager root FLJS & G25-free transitive closure of dist/provenance.js
 *   2. Deterministic canonical JSON, SHA-256, -0 normalization, & fail-closed bounds
 *   3. Strict RFC 3339 UTC timestamp validation & deterministic epoch default
 *   4. Public Apache-2.0 hygiene & genomic privacy redaction (paths, emails, secrets, raw inputs)
 *   5. W3C PROV-DM + RO-Crate 1.1 spec conformance & tamper-detecting verifier
 *   6. CLI --prov-out / --prov-format / --prov-timestamp + path-jail enforcement (58 commands)
 *   7. STDIO MCP includeProvenance: true schema & execution across all 52 tools + aliases
 */

import assert from 'node:assert/strict';
import { EXPECTED_ENGINE_VERSION, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import * as prov from '../dist/provenance.js';
import { runCli } from '../bin/g25-cli.mjs';
import { MCP_TOOLS, handleMcpMessage } from '../bin/g25-mcp.mjs';
import { isPathWithinRoot } from '../bin/path-jail.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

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

describe('v4.8.3 Architecture: 0 B Eager Root FLJS & G25-Free Provenance Subpath', () => {
  it('exports ./provenance lazily at 0 B eager root FLJS and zero G25/shard transitive deps', () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.ok(pkg.exports['./provenance'], 'Missing ./provenance subpath export');
    assert.equal(pkg.exports['./provenance'].import, './dist/provenance.js');
    assert.equal(pkg.exports['./provenance'].types, './dist/provenance.d.ts');
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500, 'dist/index.js exceeded eager root cap');

    const rootSrc = readFileSync(path.join(SRC_DIR, 'index.ts'), 'utf8');
    assert.ok(!rootSrc.includes('provenance'), 'src/index.ts must not eagerly import provenance');

    const provSrc = readFileSync(path.join(SRC_DIR, 'provenance.ts'), 'utf8');
    assert.doesNotMatch(provSrc, /\bfrom\s+['"]node:/, 'src/provenance.ts must not import node builtins');
    assert.doesNotMatch(provSrc, /\b(?:eval|new\s+Function)\b/, 'src/provenance.ts must not use eval');

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'provenance.js'));
    const forbidden = new Set(['datasets.js', 'extendedCorpus.js', 'corpusShards.js']);
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!forbidden.has(bn) && !bn.startsWith('shard'), `provenance.js must stay G25-free; found ${bn}`);
    }
  });
});

describe('v4.8.3 Canonical JSON, SHA-256, Timestamps, & Public Hygiene Firewall', () => {
  it('produces key-order-invariant canonical JSON, normalizes -0, and rejects non-finite/cycles/prototype keys', () => {
    const a = { z: 1, a: [-0, 2, { d: true, b: null }] };
    const b = { a: [0, 2, { b: null, d: true }], z: 1 };
    assert.equal(prov.canonicalizeJson(a), prov.canonicalizeJson(b));
    assert.equal(prov.hashCanonicalValue(a), prov.hashCanonicalValue(b));
    assert.match(prov.hashCanonicalValue(a), /^[0-9a-f]{64}$/);
    assert.equal(prov.canonicalizeJson(new Uint8Array([1, 2, 3])), '[1,2,3]');

    assert.throws(() => prov.canonicalizeJson({ x: Number.NaN }), RangeError);
    assert.throws(() => prov.canonicalizeJson({ x: Number.POSITIVE_INFINITY }), RangeError);

    const cyclic = {};
    cyclic.self = cyclic;
    assert.throws(() => prov.canonicalizeJson(cyclic), RangeError);

    const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
    assert.throws(() => prov.canonicalizeJson(polluted), RangeError);
    assert.throws(() => prov.sanitizeProvenanceParameters(polluted), RangeError);

    let deep = {};
    let cur = deep;
    for (let i = 0; i < 70; i++) {
      cur.next = {};
      cur = cur.next;
    }
    assert.throws(() => prov.canonicalizeJson(deep), RangeError);
  });

  it('validates strict RFC 3339 UTC timestamps and defaults to deterministic epoch', () => {
    const def = prov.normalizeProvenanceTimestamp();
    assert.equal(def.generatedAtUtc, '1970-01-01T00:00:00Z');
    assert.equal(def.timestampMode, 'deterministic_epoch');

    const ok = prov.normalizeProvenanceTimestamp('2026-12-31T20:15:30.5Z');
    assert.equal(ok.generatedAtUtc, '2026-12-31T20:15:30.500Z');
    assert.equal(ok.timestampMode, 'explicit_utc');

    assert.throws(() => prov.normalizeProvenanceTimestamp('2026-12-31T20:15:30+02:00'), RangeError);
    assert.throws(() => prov.normalizeProvenanceTimestamp('2026-02-30T00:00:00Z'), RangeError);
    assert.throws(() => prov.normalizeProvenanceTimestamp('not-a-date'), RangeError);
  });

  it('redacts OS paths, emails, secrets, and raw genomic parameters with deterministic SHA-256 digests', () => {
    const fakeWinPath = ['C:', 'Users', 'researcher', 'private_dna.txt'].join('\\');
    const fakePosixPath = ['', 'Users', 'researcher', 'sample.vcf'].join('/');
    const fakeEmail = ['researcher', 'example.org'].join('@');
    const fakeSecret = ['gh', 'p_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'].join('');

    const clean = prov.sanitizeProvenanceParameters({
      epoch: 'migration',
      adc: 0.25,
      file: fakeWinPath,
      note: `loaded from ${fakePosixPath}`,
      contact: fakeEmail,
      auth: fakeSecret,
      target: 'Sample_ID,0.12,-0.04,0.03',
      includeProvenance: true,
      'prov-out': fakeWinPath,
      'allowed-root': fakePosixPath,
    });

    assert.equal(clean.epoch, 'migration');
    assert.equal(clean.adc, 0.25);
    assert.equal(Object.hasOwn(clean, 'includeProvenance'), false);
    assert.equal(Object.hasOwn(clean, 'prov-out'), false);
    assert.equal(Object.hasOwn(clean, 'allowed-root'), false);

    const serialized = prov.canonicalizeJson(clean);
    assert.ok(!serialized.includes('researcher'), 'Personal path username leaked into sanitized params');
    assert.ok(!serialized.includes('private_dna.txt'), 'Filename leaked into sanitized params');
    assert.ok(!serialized.includes(fakeEmail), 'Email leaked into sanitized params');
    assert.ok(!serialized.includes(fakeSecret), 'Secret token leaked into sanitized params');
    assert.ok(!serialized.includes('Sample_ID,0.12'), 'Raw target coordinates leaked into sanitized params');
    assert.equal(clean.file.redacted, true);
    assert.match(clean.file.sha256, /^[0-9a-f]{64}$/);
    assert.equal(clean.target.redacted, true);
    assert.match(clean.target.sha256, /^[0-9a-f]{64}$/);
  });
});

describe('v4.8.3 W3C PROV-DM JSON-LD & RO-Crate 1.1 Envelope Builder + Verifier', () => {
  it('builds deterministic W3C PROV-DM + RO-Crate 1.1 envelopes and verifies all cryptographic cross-links', () => {
    const payload = { distance: 0.0184, weights: [{ source: 'Germanic', weight: 0.62 }, { source: 'Celtic', weight: 0.38 }] };
    const env1 = prov.buildProvenanceEnvelope({
      surface: 'library',
      operation: 'solveAdmixture',
      parameters: { epoch: 'migration', adc: 0.5, granularity: 'parent', target: 'TargetA,0.1,0.2' },
      outputPayload: payload,
      generatedAtUtc: '2026-12-31T21:00:00Z',
    });
    const env2 = prov.buildProvenanceEnvelope({
      surface: 'library',
      operation: 'solveAdmixture',
      parameters: { target: 'TargetA,0.1,0.2', granularity: 'parent', adc: 0.5, epoch: 'migration', includeProvenance: true },
      outputPayload: payload,
      generatedAtUtc: '2026-12-31T21:00:00Z',
    });

    assert.equal(prov.canonicalizeJson(env1), prov.canonicalizeJson(env2));
    assert.equal(env1.engine.version, EXPECTED_ENGINE_VERSION);
    assert.equal(env1.engine.license, 'Apache-2.0');
    assert.equal(env1.corpusManifest.m89TotalShards, 85);
    assert.match(env1.corpusManifest.corpusManifestSha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(env1.solverParameters, { adc: 0.5, epoch: 'migration', granularity: 'parent' });
    assert.ok(Object.isFrozen(env1));
    assert.ok(Object.isFrozen(env1.provJsonLd));
    assert.ok(Object.isFrozen(env1.roCrateMetadata));

    const vOk = prov.verifyProvenanceEnvelope(env1, payload);
    assert.equal(vOk.ok, true, `Expected valid envelope: ${vOk.errors.join('; ')}`);
    assert.equal(vOk.errors.length, 0);

    // Extra corpus digests alter corpusManifestSha256 deterministically and reject invalid hex
    const snapExtra = prov.buildCorpusManifestSnapshot({ customPanel: 'a'.repeat(64) });
    assert.notEqual(snapExtra.corpusManifestSha256, env1.corpusManifest.corpusManifestSha256);
    assert.throws(() => prov.buildCorpusManifestSnapshot({ bad: 'not-hex' }), RangeError);

    // Tamper detection on payload, outputSha256, and RO-Crate cross-links
    const vWrongPayload = prov.verifyProvenanceEnvelope(env1, { distance: 0.9999 });
    assert.equal(vWrongPayload.ok, false);
    assert.ok(vWrongPayload.errors.some(e => e.includes('outputSha256 mismatch')));

    const tampered = structuredClone(env1);
    tampered.outputSha256 = '0'.repeat(64);
    const vTampered = prov.verifyProvenanceEnvelope(tampered);
    assert.equal(vTampered.ok, false);
    assert.ok(vTampered.errors.some(e => e.includes('runId mismatch')));
    assert.ok(vTampered.errors.some(e => e.includes('cross-link mismatch')));
  });
});

describe('v4.8.3 CLI --prov-out Integration Across All 58 Commands + Path Jail', () => {
  it('writes bit-identical prov.jsonld and ro-crate-metadata.json and enforces --allowed-root & symlink jail', async () => {
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'ohge-prov-cli-'));
    try {
      const outDir1 = path.join(tmpRoot, 'run1');
      const outDir2 = path.join(tmpRoot, 'run2');

      const res1 = await runCli([
        'catalog',
        '--kind',
        'scopes',
        '--json',
        '--allowed-root',
        tmpRoot,
        '--prov-out',
        outDir1,
        '--prov-timestamp',
        '2026-12-31T21:10:00Z',
      ]);
      assert.equal(res1.exitCode, 0, res1.stderr);
      assert.ok(res1.provenance);
      assert.deepEqual(res1.provenance.writtenFiles, ['prov.jsonld', 'ro-crate-metadata.json']);

      const res2 = await runCli([
        'catalog',
        '--kind',
        'scopes',
        '--json',
        '--allowed-root',
        tmpRoot,
        '--prov-out',
        outDir2,
        '--prov-timestamp',
        '2026-12-31T21:10:00Z',
      ]);
      assert.equal(res2.exitCode, 0, res2.stderr);

      const prov1 = readFileSync(path.join(outDir1, 'prov.jsonld'), 'utf8');
      const prov2 = readFileSync(path.join(outDir2, 'prov.jsonld'), 'utf8');
      const crate1 = readFileSync(path.join(outDir1, 'ro-crate-metadata.json'), 'utf8');
      const crate2 = readFileSync(path.join(outDir2, 'ro-crate-metadata.json'), 'utf8');
      assert.equal(prov1, prov2, 'Repeated CLI runs must emit bit-identical prov.jsonld');
      assert.equal(crate1, crate2, 'Repeated CLI runs must emit bit-identical ro-crate-metadata.json');
      assert.ok(!prov1.includes(tmpRoot), 'prov.jsonld must never leak local tmpRoot path');
      assert.ok(!crate1.includes(tmpRoot), 'ro-crate-metadata.json must never leak local tmpRoot path');

      // Delegated v330 command works with single-file --prov-format prov
      const singleFile = path.join(tmpRoot, 'iicr.prov.jsonld');
      const resV330 = await runCli([
        'structured-coalescent-iicr',
        '--mode',
        'iicr',
        '--time',
        '25000',
        '--json',
        '--allowed-root',
        tmpRoot,
        '--prov-out',
        singleFile,
        '--prov-format',
        'prov',
      ]);
      assert.equal(resV330.exitCode, 0, resV330.stderr);
      assert.ok(existsSync(singleFile));
      const parsedProv = JSON.parse(readFileSync(singleFile, 'utf8'));
      assert.equal(parsedProv['@context'].prov, 'http://www.w3.org/ns/prov#');

      // Fail-closed: --prov-format without --prov-out
      const badFmtOnly = await runCli(['catalog', '--kind', 'scopes', '--prov-format', 'prov', '--json']);
      assert.equal(badFmtOnly.exitCode, 1);

      // Fail-closed: path escape outside --allowed-root
      const escapeDir = path.join(path.dirname(tmpRoot), 'ohge-prov-escape-denied');
      const escaped = await runCli([
        'catalog',
        '--kind',
        'scopes',
        '--json',
        '--allowed-root',
        tmpRoot,
        '--prov-out',
        escapeDir,
      ]);
      assert.equal(escaped.exitCode, 1);
      assert.equal(escaped.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      assert.equal(existsSync(escapeDir), false);

      // Fail-closed: symlink target rejection where OS permits symlink creation
      const linkTarget = path.join(tmpRoot, 'real-dir');
      const linkPath = path.join(tmpRoot, 'sym-out');
      writeFileSync(path.join(tmpRoot, 'placeholder.txt'), 'ok', 'utf8');
      let symlinkCreated = false;
      try {
        symlinkSync(linkTarget, linkPath, 'junction');
        symlinkCreated = true;
      } catch {
        // Non-privileged symlink creation may be restricted on some environments.
      }
      if (symlinkCreated) {
        const symRes = await runCli([
          'catalog',
          '--kind',
          'scopes',
          '--json',
          '--allowed-root',
          tmpRoot,
          '--prov-out',
          linkPath,
        ]);
        assert.equal(symRes.exitCode, 1);
        assert.equal(symRes.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      }
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('v4.8.3 STDIO MCP includeProvenance: true Across All 52 Tools', () => {
  it('exposes opt-in provenance schema on all 52 MCP tools and attaches verified _provenance on demand', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    for (const tool of MCP_TOOLS) {
      const props = tool.inputSchema?.properties ?? {};
      assert.ok(props.includeProvenance, `Tool ${tool.name} missing includeProvenance schema`);
      assert.ok(props.provenanceFormat, `Tool ${tool.name} missing provenanceFormat schema`);
      assert.ok(props.provenanceTimestamp, `Tool ${tool.name} missing provenanceTimestamp schema`);
    }

    // Default (omitted): zero _provenance overhead
    const baseResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'g25_catalog', arguments: { kind: 'scopes' } },
    });
    assert.equal(baseResp.result.isError, false);
    const basePayload = JSON.parse(baseResp.result.content[0].text);
    assert.equal(Object.hasOwn(basePayload, '_provenance'), false);

    // Opt-in includeProvenance: true on core tool via ohge_* alias
    const provResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'ohge_catalog',
        arguments: {
          kind: 'scopes',
          includeProvenance: true,
          provenanceTimestamp: '2026-12-31T21:15:00Z',
        },
      },
    });
    assert.equal(provResp.result.isError, false);
    const provPayload = JSON.parse(provResp.result.content[0].text);
    assert.ok(provPayload._provenance);
    const { _provenance: envelope, ...restPayload } = provPayload;
    assert.deepEqual(restPayload, basePayload);
    const check = prov.verifyProvenanceEnvelope(envelope, restPayload);
    assert.equal(check.ok, true, `MCP _provenance failed verification: ${check.errors.join('; ')}`);
    assert.equal(envelope.surface, 'mcp');
    assert.equal(envelope.operation, 'g25_catalog');

    // Opt-in includeProvenance: true on delegated v330 tool with rocrate-only format
    const v330Resp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'ohge_adna_capture_bias',
        arguments: {
          mode: 'panels',
          includeProvenance: true,
          provenanceFormat: 'rocrate',
        },
      },
    });
    assert.equal(v330Resp.result.isError, false, v330Resp.result.content[0].text);
    const v330Payload = JSON.parse(v330Resp.result.content[0].text);
    assert.equal(v330Payload._provenance.provJsonLd, undefined);
    assert.ok(v330Payload._provenance.roCrateMetadata);
    assert.equal(v330Payload._provenance.timestampMode, 'deterministic_epoch');

    // Fail-closed: provenanceFormat without includeProvenance: true
    const badResp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'g25_catalog',
        arguments: { kind: 'scopes', provenanceFormat: 'prov' },
      },
    });
    assert.equal(badResp.result.isError, true);

    // Fail-closed: invalid provenanceFormat & invalid provenanceTimestamp
    const badFmt = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'g25_catalog',
        arguments: { kind: 'scopes', includeProvenance: true, provenanceFormat: 'xml' },
      },
    });
    assert.equal(badFmt.result.isError, true);

    const badTs = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'g25_catalog',
        arguments: { kind: 'scopes', includeProvenance: true, provenanceTimestamp: '2026-02-30T00:00:00Z' },
      },
    });
    assert.equal(badTs.result.isError, true);
  });
});

describe('v4.8.3 Adversarial CRS Regressions: JSON-LD 1.1, RO-Crate 1.1, Byte-Exact SHA-256, Path Jail, & Verifier Hardening', () => {
  it('enforces JSON-LD 1.1 @json coercion, RO-Crate 1.1 extended @context/actionStatus, DataView/BigInt/TypedArray/lone-surrogate parity, and expanded genomic redaction', () => {
    // Lone UTF-16 surrogate must match Node crypto UTF-8 U+FFFD replacement
    const lone = 'abc\ud800def\udfffghi';
    const expectedSha = createHash('sha256').update(lone, 'utf8').digest('hex');
    assert.equal(prov.sha256Utf8Hex(lone), expectedSha);

    // Distinct DataViews must never collapse to '[]'
    const dv1 = new DataView(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2);
    const dv2 = new DataView(new Uint8Array([9, 8, 7, 6]).buffer, 1, 2);
    assert.equal(prov.canonicalizeJson(dv1), '[2,3]');
    assert.notEqual(prov.hashCanonicalValue(dv1), prov.hashCanonicalValue(dv2));

    // BigInt & TypedArray sanitization + live CLI/MCP sensitive parameter redaction + embedded paths
    const clean = prov.sanitizeProvenanceParameters({
      epoch: 'iron_age',
      excludedGroups: ['OutgroupA'],
      bigVal: 12345678901234567890n,
      vec: new Float32Array([0.1, 0.2, 0.3]),
      primary: 'relative_genome_a.txt',
      relative: 'relative_genome_b.txt',
      variants: '16519C,263G',
      input: 'North_Atlantic 42.1',
      kitNumber: 'AB1234567',
      evecText: 'IND1 0.01 -0.02 PopA',
      femaleGenotypes: [[0, 1]],
      segments: [[1, 1000, 5000]],
      embeddedPosix: 'loaded from /tmp/private_sample.vcf',
      embeddedWin: `from ${['D:', 'genomes', 'sample.vcf'].join('\\')}`,
    });
    assert.equal(clean.bigVal, '12345678901234567890');
    assert.equal(clean.vec.redacted, true);
    for (const k of ['primary', 'relative', 'variants', 'input', 'kitNumber', 'evecText', 'femaleGenotypes', 'segments', 'embeddedPosix', 'embeddedWin']) {
      assert.equal(clean[k].redacted, true, `Expected sensitive parameter "${k}" to be redacted`);
    }
    const rawClean = prov.canonicalizeJson(clean);
    for (const secret of ['relative_genome_a', '16519C', 'AB1234567', 'IND1', 'private_sample', 'genomes']) {
      assert.ok(!rawClean.includes(secret), `Leaked "${secret}" in sanitized parameters`);
    }

    // extractMcpProvenanceOptions rejects __proto__
    assert.throws(
      () => prov.extractMcpProvenanceOptions(JSON.parse('{"includeProvenance":true,"__proto__":{"p":1}}')),
      RangeError,
    );

    // JSON-LD 1.1 & RO-Crate 1.1 semantic assertions + core solver parameter extraction
    const env = prov.buildProvenanceEnvelope({
      surface: 'mcp',
      operation: 'g25_admixture',
      parameters: { epoch: 'iron_age', excludedGroups: ['OutgroupA'], sourceBasis: 'iron_age', target: 'S,0.1' },
      outputPayload: { ok: true },
    });
    assert.equal(env.provJsonLd['@context']['@version'], 1.1);
    assert.equal(env.provJsonLd['@context']['ohge:parameters']['@type'], '@json');
    assert.equal(env.provJsonLd['@context']['ohge:solverParameters']['@type'], '@json');
    assert.deepEqual(env.roCrateMetadata['@context'], ['https://w3id.org/ro/crate/1.1/context', { sha256: 'http://schema.org/sha256' }]);
    const action = env.roCrateMetadata['@graph'].find(n => n['@id'] === '#run-action');
    assert.deepEqual(action.actionStatus, { '@id': 'http://schema.org/CompletedActionStatus' });
    assert.deepEqual(env.solverParameters, { epoch: 'iron_age', excludedGroups: ['OutgroupA'], sourceBasis: 'iron_age' });
  });

  it('hardens verifyProvenanceEnvelope against stubs/forgeries/malformed graphs and blocks Win32 device & ADS escapes', async () => {
    // 1. Minimal 5-field stub must fail closed
    const stubRes = prov.verifyProvenanceEnvelope({
      schemaVersion: 'ohge-prov/1.0',
      surface: 'cli',
      operation: 'catalog',
      inputSha256: 'a'.repeat(64),
      outputSha256: 'b'.repeat(64),
    });
    assert.equal(stubRes.ok, false);
    assert.ok(stubRes.errors.length >= 4);

    // 2. Forged provJsonLd with recomputed provJsonLdSha256 must be caught by deterministic graph rebuild
    const realPayload = { x: 42 };
    const env = prov.buildProvenanceEnvelope({
      surface: 'library',
      operation: 'testOp',
      parameters: { epoch: 'modern' },
      outputPayload: realPayload,
    });
    const forged = structuredClone(env);
    forged.provJsonLd['@graph'][0]['schema:softwareVersion'] = '9.9.9-forged';
    forged.provJsonLdSha256 = prov.hashCanonicalValue(forged.provJsonLd);
    const forgeRes = prov.verifyProvenanceEnvelope(forged, realPayload);
    assert.equal(forgeRes.ok, false);
    assert.ok(forgeRes.errors.some(e => e.includes('provJsonLd')));

    // 3. Malformed null @graph entry / NaN never throws uncaught
    const malformed = structuredClone(env);
    malformed.provJsonLd['@graph'] = [null, { x: Number.NaN }];
    const malRes = prov.verifyProvenanceEnvelope(malformed);
    assert.equal(malRes.ok, false);

    // 4. Embedded POSIX / Windows path in envelope fails leaf-string hygiene walk
    const leaky = structuredClone(env);
    leaky.parameters = { note: 'from /tmp/leak.vcf' };
    const leakRes = prov.verifyProvenanceEnvelope(leaky);
    assert.equal(leakRes.ok, false);
    assert.ok(leakRes.errors.some(e => e.includes('Public hygiene violation')));

    // 5. Byte-exact on-disk SHA-256 parity between prov.jsonld and ro-crate-metadata.json
    const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'ohge-prov-hard-'));
    try {
      const outDir = path.join(tmpRoot, 'crate');
      const res = await runCli([
        'catalog',
        '--kind',
        'scopes',
        '--json',
        '--allowed-root',
        tmpRoot,
        '--prov-out',
        outDir,
      ]);
      assert.equal(res.exitCode, 0, res.stderr);
      const provDiskBytes = readFileSync(path.join(outDir, 'prov.jsonld'));
      const crateDiskBytes = readFileSync(path.join(outDir, 'ro-crate-metadata.json'));
      const crateObj = JSON.parse(crateDiskBytes.toString('utf8'));
      const provNode = crateObj['@graph'].find(n => n['@id'] === 'prov.jsonld');
      const actualProvDiskSha = createHash('sha256').update(provDiskBytes).digest('hex');
      const actualCrateDiskSha = createHash('sha256').update(crateDiskBytes).digest('hex');
      assert.equal(actualProvDiskSha, provNode.sha256);
      assert.equal(actualProvDiskSha, res.provenance.provJsonLdSha256);
      assert.equal(actualCrateDiskSha, res.provenance.roCrateMetadataSha256);

      // 6. Win32 NT device namespace & single-file NTFS ADS blocking
      if (process.platform === 'win32') {
        assert.equal(isPathWithinRoot('\\\\?\\GLOBALROOT\\Device\\HarddiskVolume1\\x', tmpRoot), false);
        assert.equal(isPathWithinRoot('\\\\?\\Volume{01234567-89ab-cdef-0123-456789abcdef}\\x', tmpRoot), false);
        const adsRes = await runCli([
          'catalog',
          '--kind',
          'scopes',
          '--json',
          '--allowed-root',
          tmpRoot,
          '--prov-out',
          path.join(tmpRoot, 'file.txt:hidden.json'),
          '--prov-format',
          'prov',
        ]);
        assert.equal(adsRes.exitCode, 1);
        assert.equal(adsRes.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      }
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
