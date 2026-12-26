#!/usr/bin/env node
/**
 * Build-time helper to fetch and cache open-access 2023-2026 Poseidon Community Archive
 * .janno + .bib metadata files (for Y-DNA, coordinates, and BibTeX DOIs) into
 * <input-dir>/poseidon (never committed to the repository).
 *
 * Every file is read from one pinned upstream commit and verified against the SHA-256 digests in
 * `scripts/poseidon-community-archive.lock.json`. Any rejected name, URL, address, size, timeout,
 * or digest aborts the run with a non-zero exit code.
 *
 * Usage:
 *   node scripts/fetch-poseidon-ydna.mjs --input-dir <dir> [--refresh]
 *   node scripts/fetch-poseidon-ydna.mjs --update-lock <local community-archive clone>
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PACKAGE_NAME_RE,
  POSEIDON_COMMIT_SHA,
  POSEIDON_RAW_ROOT,
  PoseidonFetchError,
  fetchGuarded,
  fetchLockedFile,
  gitBlobSha1Hex,
  parseLockPath,
  resolveOutputPath,
  resolveSafeOutputDir,
  sha256Hex,
  writeVerifiedFile,
} from './poseidon-fetch-guard.mjs';

export const LOCK_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'poseidon-community-archive.lock.json',
);

function parseArgs(argv) {
  let inputDir = process.env.G25_AADR_V66_DIR ?? '';
  let refresh = false;
  let lockRepo = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input-dir' && i + 1 < argv.length) inputDir = argv[++i];
    else if (argv[i] === '--refresh') refresh = true;
    else if (argv[i] === '--update-lock' && i + 1 < argv.length) lockRepo = argv[++i];
  }
  return { inputDir, refresh, lockRepo };
}

export function readLock(lockPath = LOCK_PATH) {
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  if (lock.commit !== POSEIDON_COMMIT_SHA || !lock.files || typeof lock.files !== 'object') {
    throw new PoseidonFetchError('LOCK_MISMATCH', 'Poseidon lock file does not match the pinned commit');
  }
  return lock;
}

/** Pick one .janno and at most one .bib per eligible package, preferring the canonical file name. */
export function selectLockEntries(tree) {
  const byPkg = new Map();
  for (const item of tree) {
    const parts = String(item.path).split('/');
    if (item.type !== 'blob' || parts.length !== 2 || !PACKAGE_NAME_RE.test(parts[0])) continue;
    const ext = path.posix.extname(parts[1]);
    if (ext !== '.janno' && ext !== '.bib') continue;
    parseLockPath(item.path);
    const slot = byPkg.get(parts[0]) ?? {};
    if (!slot[ext] || parts[1] === `${parts[0]}${ext}`) slot[ext] = item;
    byPkg.set(parts[0], slot);
  }
  return [...byPkg.keys()]
    .sort()
    .filter(pkg => byPkg.get(pkg)['.janno'])
    .flatMap(pkg => ['.janno', '.bib'].map(ext => byPkg.get(pkg)[ext]).filter(Boolean));
}

/** Read the pinned tree from a local clone, where Git has already verified it against the commit. */
function readPinnedTree(repoDir) {
  const out = execFileSync('git', ['-C', repoDir, 'ls-tree', '-r', '-z', POSEIDON_COMMIT_SHA], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter(Boolean).map(line => {
    const [meta, filePath] = line.split('\t');
    const [, type, sha] = meta.split(' ');
    return { path: filePath, type, sha };
  });
}

async function updateLock(repoDir) {
  const files = {};
  for (const item of selectLockEntries(readPinnedTree(repoDir))) {
    const bytes = await fetchGuarded(`${POSEIDON_RAW_ROOT}/${item.path}`);
    // The pinned commit authenticates this blob ID, so the SHA-256 below inherits that trust.
    if (gitBlobSha1Hex(bytes) !== item.sha) {
      throw new PoseidonFetchError('DIGEST_MISMATCH', `Poseidon blob ID mismatch on ${item.path}`);
    }
    files[item.path] = sha256Hex(bytes);
  }
  writeFileSync(LOCK_PATH, `${JSON.stringify({ commit: POSEIDON_COMMIT_SHA, files }, null, 1)}\n`, 'utf8');
  console.log(`Poseidon lock updated: ${Object.keys(files).length} files at ${POSEIDON_COMMIT_SHA}.`);
}

export async function syncPoseidon({ inputDir, refresh = false, lock = readLock(), fetchOptions = {} }) {
  const poseidonDir = resolveSafeOutputDir(inputDir, 'poseidon');
  const counts = { downloaded: 0, cached: 0 };
  for (const [lockPath, digest] of Object.entries(lock.files)) {
    const { pkg, ext } = parseLockPath(lockPath);
    const outPath = resolveOutputPath(poseidonDir, pkg, ext);
    if (!refresh && existsSync(outPath) && sha256Hex(readFileSync(outPath)) === digest) {
      counts.cached++;
      continue;
    }
    const bytes = await fetchLockedFile(lockPath, digest, fetchOptions);
    writeVerifiedFile(poseidonDir, pkg, ext, bytes);
    counts.downloaded++;
  }
  return counts;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.lockRepo) return updateLock(args.lockRepo);
  if (!args.inputDir) {
    console.error('Usage: node scripts/fetch-poseidon-ydna.mjs --input-dir <dir> [--refresh] | --update-lock <clone>');
    process.exit(1);
  }
  const { downloaded, cached } = await syncPoseidon(args);
  console.log(`Poseidon sync complete: ${downloaded} files downloaded and verified, ${cached} cached.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
