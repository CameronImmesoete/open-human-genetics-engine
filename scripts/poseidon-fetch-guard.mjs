/**
 * Fail-closed network and filesystem guard for the build-time Poseidon Community Archive ETL
 * (`SEC-S27-03`). Package names, output paths, URLs, resolved addresses, response sizes,
 * response times, and content digests are all validated before a byte reaches disk.
 */

import { createHash, randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { lstatSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';
import { isPathWithinRoot } from '../bin/path-jail.mjs';

export const POSEIDON_COMMIT_SHA = '3d73382dd9ba8bc297a57effeb658fccd2d03780';
export const POSEIDON_RAW_ORIGIN_PREFIX =
  'https://raw.githubusercontent.com/poseidon-framework/community-archive/';
export const POSEIDON_RAW_ROOT = `${POSEIDON_RAW_ORIGIN_PREFIX}${POSEIDON_COMMIT_SHA}`;
export const PACKAGE_NAME_RE = /^202[3-6]_[A-Za-z0-9._-]{1,100}$/;
export const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const FETCH_TIMEOUT_MS = 15_000;

const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(?:janno|bib)$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const HEADERS = Object.freeze({
  'User-Agent': 'open-human-genetics-engine-etl/3.5.0 (https://immesoete.cam/genetics/)',
});

export class PoseidonFetchError extends Error {
  constructor(code, message) {
    super(`${message} [${code}]`);
    this.name = 'PoseidonFetchError';
    this.code = code;
  }
}

// RFC 6890 special-purpose registries plus multicast and the IPv6 forms that embed an IPv4 address.
const FORBIDDEN = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) {
  FORBIDDEN.addSubnet(net, bits, 'ipv4');
}
// Only 2000::/3 is global unicast, so everything outside it is refused below.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  FORBIDDEN.addSubnet(net, bits, 'ipv6');
}
const GLOBAL_UNICAST_V6 = new BlockList();
GLOBAL_UNICAST_V6.addSubnet('2000::', 3, 'ipv6');

export function isForbiddenAddress(address) {
  const family = isIP(address);
  if (family === 4) return FORBIDDEN.check(address, 'ipv4');
  if (family === 6) return !GLOBAL_UNICAST_V6.check(address, 'ipv6') || FORBIDDEN.check(address, 'ipv6');
  return true;
}

export function assertPackageName(name) {
  if (typeof name !== 'string' || !PACKAGE_NAME_RE.test(name)) {
    throw new PoseidonFetchError('INVALID_PACKAGE_NAME', 'Poseidon package name rejected');
  }
  return name;
}

/** Split a lock-file key such as `2024_Study/2024_Study.janno` into validated parts. */
export function parseLockPath(lockPath) {
  const parts = typeof lockPath === 'string' ? lockPath.split('/') : [];
  if (parts.length !== 2 || !FILE_NAME_RE.test(parts[1])) {
    throw new PoseidonFetchError('INVALID_LOCK_PATH', 'Poseidon lock path rejected');
  }
  return { pkg: assertPackageName(parts[0]), fileName: parts[1], ext: path.posix.extname(parts[1]) };
}

const SAFE_CHILD_DIR_RE = /^[A-Za-z0-9._-]+$/;

/**
 * Create or verify `<parentDir>/<childName>` without following a symbolic link on the child
 * directory or allowing its real path to escape `<parentDir>`.
 */
export function resolveSafeOutputDir(parentDir, childName = 'poseidon') {
  if (typeof childName !== 'string' || !SAFE_CHILD_DIR_RE.test(childName) || childName === '.' || childName === '..') {
    throw new PoseidonFetchError('PATH_OUTSIDE_OUTPUT_DIR', 'Poseidon output directory name rejected');
  }
  const parentReal = realpathSync.native(parentDir);
  const childPath = path.join(parentReal, childName);
  const st = lstatSync(childPath, { throwIfNoEntry: false });
  if (st) {
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new PoseidonFetchError('PATH_OUTSIDE_OUTPUT_DIR', 'Poseidon output directory is a symbolic link or non-directory');
    }
  } else {
    mkdirSync(childPath, { recursive: true });
  }
  const childReal = realpathSync.native(childPath);
  if (!isPathWithinRoot(childReal, parentReal) || path.dirname(childReal) !== parentReal) {
    throw new PoseidonFetchError('PATH_OUTSIDE_OUTPUT_DIR', 'Poseidon output directory escaped input root');
  }
  return childReal;
}

export function resolveOutputPath(outputDir, pkg, ext) {
  assertPackageName(pkg);
  if (ext !== '.janno' && ext !== '.bib') {
    throw new PoseidonFetchError('INVALID_EXTENSION', 'Poseidon output extension rejected');
  }
  const root = realpathSync.native(outputDir);
  const target = path.resolve(root, `${pkg}${ext}`);
  if (!isPathWithinRoot(target, root) || path.dirname(target) !== root) {
    throw new PoseidonFetchError('PATH_OUTSIDE_OUTPUT_DIR', 'Poseidon output path rejected');
  }
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new PoseidonFetchError('PATH_OUTSIDE_OUTPUT_DIR', 'Poseidon output path is a symbolic link');
  }
  return target;
}

/**
 * Write verified bytes atomically via an exclusive temporary file (`O_CREAT | O_EXCL`) inside
 * `outputDir` followed by `renameSync`, preventing partial writes and symlink-swap TOCTOU races.
 */
export function writeVerifiedFile(outputDir, pkg, ext, bytes) {
  const outPath = resolveOutputPath(outputDir, pkg, ext);
  const tmpPath = path.join(
    path.dirname(outPath),
    `.${path.basename(outPath)}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`,
  );
  try {
    writeFileSync(tmpPath, bytes, { flag: 'wx' });
    renameSync(tmpPath, outPath);
    return outPath;
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors if the temp file was never created or already moved.
    }
    throw err;
  }
}

export function assertAllowedUrl(rawUrl) {
  const deny = () => new PoseidonFetchError('URL_NOT_ALLOWED', 'Poseidon download URL rejected');
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith(`${POSEIDON_RAW_ROOT}/`)) throw deny();
  const url = new URL(rawUrl);
  // A canonical URL round-trips unchanged; dot segments, credentials, ports and escapes do not.
  if (url.href !== rawUrl || /[%?#\\]/.test(rawUrl)) throw deny();
  return url;
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function gitBlobSha1Hex(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

async function readCapped(res, maxBytes) {
  const tooLarge = () => new PoseidonFetchError('RESPONSE_TOO_LARGE', `Poseidon response exceeds ${maxBytes} bytes`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) {
    await res.body?.cancel();
    throw tooLarge();
  }
  const chunks = [];
  let total = 0;
  if (res.body) {
    // Leaving the loop by throwing cancels the stream, so an endless body is never drained.
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > maxBytes) throw tooLarge();
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks, total);
}

function requestPinned(url, addresses, { requestImpl, signal, maxBytes }) {
  const primary = addresses[0];
  const pinnedLookup = (_host, opts, cb) => {
    const callback = typeof opts === 'function' ? opts : cb;
    const wantAll = typeof opts === 'object' && opts !== null && Boolean(opts.all);
    if (wantAll) {
      callback(null, addresses.map(a => ({ address: a.address, family: a.family })));
    } else {
      callback(null, primary.address, primary.family);
    }
  };
  return new Promise((resolve, reject) => {
    let settled = false;
    let req;
    const fail = err => {
      if (settled) return;
      settled = true;
      req?.destroy();
      reject(err);
    };
    req = requestImpl(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { ...HEADERS, Host: url.hostname },
        servername: url.hostname,
        lookup: pinnedLookup,
        signal,
      },
      res => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          fail(new PoseidonFetchError('REDIRECT_REFUSED', 'Poseidon redirect refused'));
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          fail(new PoseidonFetchError('HTTP_STATUS', `Poseidon request returned HTTP ${status}`));
          return;
        }
        const tooLarge = () =>
          new PoseidonFetchError('RESPONSE_TOO_LARGE', `Poseidon response exceeds ${maxBytes} bytes`);
        const declared = Number(res.headers['content-length'] ?? 0);
        if (declared > maxBytes) {
          res.destroy();
          fail(tooLarge());
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', chunk => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > maxBytes) {
            res.destroy();
            fail(tooLarge());
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve(Buffer.concat(chunks, total));
        });
        res.on('close', () => {
          if (!settled && !res.complete) {
            fail(new PoseidonFetchError('FETCH_ABORTED', 'Poseidon response ended prematurely'));
          }
        });
        res.on('error', fail);
      },
    );
    req.on('error', fail);
    req.end();
  });
}

/**
 * Fetch one allowlisted URL. Redirects, non-public addresses, oversize bodies, and slow responses
 * all reject. The default HTTPS transport pins the pre-validated IP address into the socket lookup
 * while keeping TLS SNI and certificate hostname verification for `raw.githubusercontent.com`,
 * eliminating DNS-rebinding TOCTOU between validation and connection.
 */
export async function fetchGuarded(rawUrl, options = {}) {
  const {
    fetchImpl,
    requestImpl = httpsRequest,
    lookupImpl = dnsLookup,
    maxBytes = MAX_RESPONSE_BYTES,
    timeoutMs = FETCH_TIMEOUT_MS,
  } = options;
  const url = assertAllowedUrl(rawUrl);
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new PoseidonFetchError('FETCH_TIMEOUT', `Poseidon request exceeded ${timeoutMs} ms`));
      controller.abort();
    }, timeoutMs);
  });
  const run = async () => {
    const addresses = await lookupImpl(url.hostname, { all: true });
    if (addresses.length === 0 || addresses.some(a => isForbiddenAddress(a.address))) {
      throw new PoseidonFetchError('ADDRESS_NOT_PUBLIC', 'Poseidon host resolved to a non-public address');
    }
    if (fetchImpl) {
      const res = await fetchImpl(url.href, { headers: HEADERS, redirect: 'error', signal: controller.signal });
      if (res.redirected || (res.status >= 300 && res.status < 400)) {
        await res.body?.cancel();
        throw new PoseidonFetchError('REDIRECT_REFUSED', 'Poseidon redirect refused');
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new PoseidonFetchError('HTTP_STATUS', `Poseidon request returned HTTP ${res.status}`);
      }
      return readCapped(res, maxBytes);
    }
    return requestPinned(url, addresses, { requestImpl, signal: controller.signal, maxBytes });
  };
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch one locked file and return its bytes only when the SHA-256 digest matches the lock. */
export async function fetchLockedFile(lockPath, expectedSha256, options = {}) {
  const { pkg, fileName } = parseLockPath(lockPath);
  if (typeof expectedSha256 !== 'string' || !SHA256_RE.test(expectedSha256)) {
    throw new PoseidonFetchError('MISSING_DIGEST', 'Poseidon lock entry has no SHA-256 digest');
  }
  const bytes = await fetchGuarded(`${POSEIDON_RAW_ROOT}/${pkg}/${fileName}`, options);
  if (sha256Hex(bytes) !== expectedSha256) {
    throw new PoseidonFetchError('DIGEST_MISMATCH', 'Poseidon file failed SHA-256 verification');
  }
  return bytes;
}
