/**
 * `SEC-S27-03`: adversarial tests for the build-time Poseidon fetcher. Every case feeds hostile
 * input through the real guard with injected DNS and fetch, and asserts nothing reaches disk.
 */

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  MAX_RESPONSE_BYTES,
  POSEIDON_COMMIT_SHA,
  POSEIDON_RAW_ROOT,
  assertAllowedUrl,
  assertPackageName,
  fetchGuarded,
  fetchLockedFile,
  isForbiddenAddress,
  resolveOutputPath,
  resolveSafeOutputDir,
  sha256Hex,
  writeVerifiedFile,
} from '../scripts/poseidon-fetch-guard.mjs';
import { readLock, selectLockEntries, syncPoseidon } from '../scripts/fetch-poseidon-ydna.mjs';

const PKG = '2024_Example';
const LOCK_KEY = `${PKG}/${PKG}.janno`;
const URL_OK = `${POSEIDON_RAW_ROOT}/${LOCK_KEY}`;
const BODY = Buffer.from('Poseidon_ID\tGroup_Name\nX001\tExample\n');
const publicDns = async () => [{ address: '185.199.108.133', family: 4 }];
const code = expected => err => err.code === expected;

describe('SEC-S27-03 Poseidon ETL guard', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'ohge-poseidon-'));
  });
  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('rejects path traversal and malformed package names before any path is built', () => {
    for (const name of [
      '2026_../../target', '2026_../../../target', '2026_..\\..\\..\\target', '../2026_x', '2026_', '2022_Old', '2027_Future',
      '2026_a/b', '2026_a\0', '2026_a\n', `2026_${'a'.repeat(101)}`, 'C:2026_x', null, 7,
    ]) {
      assert.throws(() => assertPackageName(name), code('INVALID_PACKAGE_NAME'), String(name));
      assert.throws(() => resolveOutputPath(dir, name, '.janno'), code('INVALID_PACKAGE_NAME'));
    }
    assert.equal(path.basename(resolveOutputPath(dir, PKG, '.janno')), `${PKG}.janno`);
  });

  it('aborts a sync whose lock names a traversal target and writes nothing', async () => {
    let fetched = 0;
    const lock = { commit: POSEIDON_COMMIT_SHA, files: { '2026_../../target/x.janno': sha256Hex(BODY) } };
    await assert.rejects(
      syncPoseidon({
        inputDir: dir,
        lock,
        fetchOptions: { lookupImpl: publicDns, fetchImpl: async () => { fetched++; return new Response(BODY); } },
      }),
      code('INVALID_LOCK_PATH'),
    );
    assert.equal(fetched, 0);
    assert.deepEqual(readdirSync(path.join(dir, 'poseidon')), []);
  });

  it('allows only canonical URLs under the pinned raw commit root', () => {
    assert.equal(assertAllowedUrl(URL_OK).href, URL_OK);
    for (const url of [
      'http://raw.githubusercontent.com/poseidon-framework/community-archive/master/a/a.janno',
      URL_OK.replace(POSEIDON_COMMIT_SHA, 'master'),
      URL_OK.replace('raw.githubusercontent.com', 'raw.githubusercontent.com.evil.test'),
      URL_OK.replace('https://', 'https://user@'),
      URL_OK.replace('poseidon-framework', 'someone-else'),
      `${POSEIDON_RAW_ROOT}/../../../other/repo/x.janno`,
      `${POSEIDON_RAW_ROOT}/%2e%2e/x.janno`,
      `${URL_OK}?token=1`,
      'https://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
      undefined,
    ]) {
      assert.throws(() => assertAllowedUrl(url), code('URL_NOT_ALLOWED'), String(url));
    }
  });

  it('refuses private, metadata, reserved, and IPv4-embedding addresses', async () => {
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
      '198.18.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00:ec2::254',
      '::ffff:169.254.169.254', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2002:a00:1::', '2001:db8::1', 'not-an-ip',
    ]) {
      assert.equal(isForbiddenAddress(ip), true, ip);
    }
    for (const ip of ['185.199.108.133', '8.8.8.8', '2606:50c0:8000::154']) {
      assert.equal(isForbiddenAddress(ip), false, ip);
    }
    let fetched = false;
    await assert.rejects(
      fetchGuarded(URL_OK, {
        // One public answer must not mask a private one in the same response.
        lookupImpl: async () => [...(await publicDns()), { address: '169.254.169.254', family: 4 }],
        fetchImpl: async () => { fetched = true; return new Response(BODY); },
      }),
      code('ADDRESS_NOT_PUBLIC'),
    );
    assert.equal(fetched, false);
  });

  it('never follows a cross-origin redirect to a second server', async () => {
    let victimHits = 0;
    const victim = createServer((_, res) => { victimHits++; res.end('secret'); });
    await new Promise(resolve => victim.listen(0, '127.0.0.1', resolve));
    const redirector = createServer((_, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${victim.address().port}/` });
      res.end();
    });
    await new Promise(resolve => redirector.listen(0, '127.0.0.1', resolve));
    try {
      const origin = `http://127.0.0.1:${redirector.address().port}/`;
      // Real fetch with the guard's own options, pointed at a local redirecting server.
      const viaLocal = init => fetch(origin, init);
      await assert.rejects(
        fetchGuarded(URL_OK, { lookupImpl: publicDns, fetchImpl: (_, init) => viaLocal(init) }),
        TypeError,
      );
      await assert.rejects(
        fetchGuarded(URL_OK, { lookupImpl: publicDns, fetchImpl: () => viaLocal({ redirect: 'manual' }) }),
        code('REDIRECT_REFUSED'),
      );
      assert.equal(victimHits, 0);
    } finally {
      victim.close();
      redirector.close();
    }
  });

  it('caps declared and streamed payloads and cancels an endless body', async () => {
    const run = res => fetchGuarded(URL_OK, { lookupImpl: publicDns, fetchImpl: async () => res });
    await assert.rejects(
      run(new Response('x', { headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } })),
      code('RESPONSE_TOO_LARGE'),
    );
    let cancelled = false;
    const endless = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(run(new Response(endless)), code('RESPONSE_TOO_LARGE'));
    assert.equal(cancelled, true);
    assert.equal((await run(new Response(new Uint8Array(MAX_RESPONSE_BYTES)))).length, MAX_RESPONSE_BYTES);
  });

  it('times out stalled DNS, headers, and bodies', async () => {
    const never = () => new Promise(() => {});
    const stalledBody = () => new Response(new ReadableStream({ pull: never }));
    for (const options of [
      { lookupImpl: never, fetchImpl: never },
      { lookupImpl: publicDns, fetchImpl: never },
      { lookupImpl: publicDns, fetchImpl: async () => stalledBody() },
    ]) {
      await assert.rejects(fetchGuarded(URL_OK, { ...options, timeoutMs: 40 }), code('FETCH_TIMEOUT'));
    }
  });

  it('rejects tampered bytes, replaces a tampered cache, and keeps verified files', async () => {
    const fetchOptions = { lookupImpl: publicDns, fetchImpl: async () => new Response(BODY) };
    await assert.rejects(fetchLockedFile(LOCK_KEY, sha256Hex(Buffer.from('other')), fetchOptions), code('DIGEST_MISMATCH'));
    await assert.rejects(fetchLockedFile(LOCK_KEY, undefined, fetchOptions), code('MISSING_DIGEST'));

    const lock = { commit: POSEIDON_COMMIT_SHA, files: { [LOCK_KEY]: sha256Hex(BODY) } };
    const outFile = path.join(dir, 'poseidon', `${PKG}.janno`);
    assert.deepEqual(await syncPoseidon({ inputDir: dir, lock, fetchOptions }), { downloaded: 1, cached: 0 });
    assert.deepEqual(await syncPoseidon({ inputDir: dir, lock, fetchOptions }), { downloaded: 0, cached: 1 });
    writeFileSync(outFile, 'tampered');
    assert.deepEqual(await syncPoseidon({ inputDir: dir, lock, fetchOptions }), { downloaded: 1, cached: 0 });
    assert.deepEqual(readFileSync(outFile), BODY);
  });

  it('ships a lock bound to the pinned commit and selects only eligible tree entries', () => {
    const lock = readLock();
    const keys = Object.keys(lock.files);
    assert.ok(keys.length > 0);
    assert.ok(Object.values(lock.files).every(d => /^[0-9a-f]{64}$/.test(d)));
    const blob = p => ({ path: p, type: 'blob', sha: '0' });
    assert.deepEqual(
      selectLockEntries([
        blob(`${PKG}/other.janno`), blob(LOCK_KEY), blob(`${PKG}/${PKG}.bib`), blob(`${PKG}/${PKG}.bed`),
        blob('2019_Old/2019_Old.janno'), blob(`${PKG}/nested/x.janno`), blob('2024_NoJanno/a.bib'),
      ]).map(e => e.path),
      [LOCK_KEY, `${PKG}/${PKG}.bib`],
    );
  });

  it('rejects symlinked poseidon directories and writes verified files atomically', async () => {
    const outsideDir = mkdtempSync(path.join(tmpdir(), 'ohge-outside-'));
    const trapInput = mkdtempSync(path.join(tmpdir(), 'ohge-trap-'));
    try {
      symlinkSync(outsideDir, path.join(trapInput, 'poseidon'), process.platform === 'win32' ? 'junction' : 'dir');
      assert.throws(() => resolveSafeOutputDir(trapInput, 'poseidon'), code('PATH_OUTSIDE_OUTPUT_DIR'));
      assert.throws(() => resolveSafeOutputDir(trapInput, '..'), code('PATH_OUTSIDE_OUTPUT_DIR'));
      let fetched = 0;
      const lock = { commit: POSEIDON_COMMIT_SHA, files: { [LOCK_KEY]: sha256Hex(BODY) } };
      await assert.rejects(
        syncPoseidon({
          inputDir: trapInput,
          lock,
          fetchOptions: { lookupImpl: publicDns, fetchImpl: async () => { fetched++; return new Response(BODY); } },
        }),
        code('PATH_OUTSIDE_OUTPUT_DIR'),
      );
      assert.equal(fetched, 0);
      assert.deepEqual(readdirSync(outsideDir), []);

      // Atomic write leaves no stray temp files and refuses pre-existing file symlinks when permitted.
      const cleanDir = resolveSafeOutputDir(outsideDir, 'poseidon');
      const written = writeVerifiedFile(cleanDir, PKG, '.janno', BODY);
      assert.deepEqual(readFileSync(written), BODY);
      assert.deepEqual(readdirSync(cleanDir), [`${PKG}.janno`]);

      const symPkg = '2024_SymTarget';
      const symTarget = path.join(outsideDir, 'secret.txt');
      writeFileSync(symTarget, 'keep');
      let fileSymlinkCreated = false;
      try {
        symlinkSync(symTarget, path.join(cleanDir, `${symPkg}.janno`), 'file');
        fileSymlinkCreated = true;
      } catch (err) {
        if (err.code !== 'EPERM') throw err;
      }
      if (fileSymlinkCreated) {
        assert.throws(() => resolveOutputPath(cleanDir, symPkg, '.janno'), code('PATH_OUTSIDE_OUTPUT_DIR'));
        assert.throws(() => writeVerifiedFile(cleanDir, symPkg, '.janno', BODY), code('PATH_OUTSIDE_OUTPUT_DIR'));
        assert.equal(readFileSync(symTarget, 'utf8'), 'keep');
      }
    } finally {
      rmSync(trapInput, { recursive: true, force: true });
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it('pins the validated IP into the default HTTPS transport lookup to prevent DNS rebinding', async () => {
    let dnsCalls = 0;
    const rebindingDns = async () => {
      dnsCalls++;
      // If the transport performed a second DNS lookup, it would receive a metadata address.
      return dnsCalls === 1
        ? [{ address: '185.199.108.133', family: 4 }]
        : [{ address: '169.254.169.254', family: 4 }];
    };
    const fakeRequest = ({ statusCode = 200, headers = {}, chunks = [BODY], premature = false }) => {
      let seenOpts;
      const requestImpl = (opts, cb) => {
        seenOpts = opts;
        const req = new EventEmitter();
        req.destroy = () => {};
        req.end = () => {
          const res = new EventEmitter();
          res.statusCode = statusCode;
          res.headers = headers;
          res.complete = !premature;
          res.resume = () => {};
          res.destroy = () => {};
          queueMicrotask(() => {
            cb(res);
            for (const c of chunks) res.emit('data', c);
            if (premature) res.emit('close');
            else res.emit('end');
          });
        };
        return req;
      };
      return { requestImpl, getOpts: () => seenOpts };
    };

    const ok = fakeRequest({});
    const out = await fetchGuarded(URL_OK, { lookupImpl: rebindingDns, requestImpl: ok.requestImpl });
    assert.deepEqual(out, BODY);
    assert.equal(dnsCalls, 1);
    assert.equal(ok.getOpts().servername, 'raw.githubusercontent.com');
    const singleResolved = await new Promise((resolve, reject) =>
      ok.getOpts().lookup('raw.githubusercontent.com', (err, addr, fam) => (err ? reject(err) : resolve([addr, fam]))),
    );
    assert.deepEqual(singleResolved, ['185.199.108.133', 4]);
    const allResolved = await new Promise((resolve, reject) =>
      ok.getOpts().lookup('raw.githubusercontent.com', { all: true }, (err, list) => (err ? reject(err) : resolve(list))),
    );
    assert.deepEqual(allResolved, [{ address: '185.199.108.133', family: 4 }]);

    await assert.rejects(
      fetchGuarded(URL_OK, { lookupImpl: publicDns, requestImpl: fakeRequest({ statusCode: 302 }).requestImpl }),
      code('REDIRECT_REFUSED'),
    );
    await assert.rejects(
      fetchGuarded(URL_OK, { lookupImpl: publicDns, requestImpl: fakeRequest({ statusCode: 404 }).requestImpl }),
      code('HTTP_STATUS'),
    );
    await assert.rejects(
      fetchGuarded(URL_OK, {
        lookupImpl: publicDns,
        requestImpl: fakeRequest({ headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } }).requestImpl,
      }),
      code('RESPONSE_TOO_LARGE'),
    );
    await assert.rejects(
      fetchGuarded(URL_OK, {
        lookupImpl: publicDns,
        maxBytes: 8,
        requestImpl: fakeRequest({ chunks: [Buffer.alloc(16)] }).requestImpl,
      }),
      code('RESPONSE_TOO_LARGE'),
    );
    await assert.rejects(
      fetchGuarded(URL_OK, { lookupImpl: publicDns, requestImpl: fakeRequest({ premature: true }).requestImpl }),
      code('FETCH_ABORTED'),
    );
  });
});
