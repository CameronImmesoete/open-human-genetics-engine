/**
 * Windows-safe native realpath path jail for local genome and text file reads in CLI and MCP.
 * Enforces OHGE_ALLOWED_ROOT (with backwards-compatible G25_ALLOWED_ROOT fallback) or explicit
 * --allowed-root (CLI) with fail-closed PATH_OUTSIDE_ALLOWED_ROOT errors and normalized messages
 * that do not leak filesystem existence.
 */

import { closeSync, constants as fsConstants, fstatSync, lstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

export const PATH_OUTSIDE_ALLOWED_ROOT = 'PATH_OUTSIDE_ALLOWED_ROOT';

const GENERIC_OUTSIDE_MESSAGE =
  'Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: requested path is outside the allowed root directory.';

export class PathJailError extends Error {
  constructor(message, code = PATH_OUTSIDE_ALLOWED_ROOT, details = undefined) {
    super(message);
    this.name = 'PathJailError';
    this.code = code;
    this.details = details;
  }
}

function isWin32DevicePath(rawPath) {
  if (process.platform !== 'win32') return false;
  if (/^[\\/]{2}\.[\\/]/.test(rawPath)) return true;
  if (/^[\\/]{2}\?[\\/]/.test(rawPath)) {
    const rest = rawPath.slice(4);
    if (!/^UNC[\\/]/i.test(rest) && !/^[A-Za-z]:[\\/]/.test(rest)) return true;
  }
  return false;
}

function hasNtfsAlternateDataStream(rawPath) {
  if (process.platform !== 'win32') return false;
  let cleaned = rawPath;
  if (/^[\\/]{2}\?[\\/]UNC[\\/]/i.test(cleaned)) {
    cleaned = `\\\\${cleaned.slice(8)}`;
  } else if (/^[\\/]{2}[?.][\\/]/.test(cleaned)) {
    cleaned = cleaned.slice(4);
  }
  const hasDrivePrefix = /^[A-Za-z]:/.test(cleaned);
  const firstColon = cleaned.indexOf(':');
  if (firstColon === -1) return false;
  if (!hasDrivePrefix) return true;
  return cleaned.indexOf(':', 2) !== -1;
}

function normalizeForComparison(absPath) {
  if (process.platform === 'win32') {
    let cleaned = absPath;
    if (/^[\\/]{2}\?[\\/]UNC[\\/]/i.test(cleaned)) {
      cleaned = `\\\\${cleaned.slice(8)}`;
    } else if (/^[\\/]{2}\?[\\/]/.test(cleaned)) {
      cleaned = cleaned.slice(4);
    }
    return cleaned.toLowerCase();
  }
  return absPath;
}

/**
 * Return true iff canonical candidatePath sits equal to or strictly inside canonicalRoot.
 * Rejects prefix-sibling paths (e.g. /jail-evil vs /jail), Win32 device prefixes, NTFS ADS,
 * and cross-drive paths on Windows.
 */
export function isPathWithinRoot(candidatePath, canonicalRoot) {
  if (isWin32DevicePath(candidatePath) || hasNtfsAlternateDataStream(candidatePath)) {
    return false;
  }
  const normRoot = normalizeForComparison(canonicalRoot);
  const normCand = normalizeForComparison(candidatePath);
  if (!path.isAbsolute(normRoot) || !path.isAbsolute(normCand)) {
    return false;
  }
  const rel = path.relative(normRoot, normCand);
  if (rel === '') return true;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
    return false;
  }
  return true;
}

export function resolveCanonicalRoot(rawRoot) {
  if (typeof rawRoot !== 'string' || !rawRoot.trim() || rawRoot.includes('\0')) {
    throw new PathJailError(
      'Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: allowed root directory is invalid or unavailable.',
      PATH_OUTSIDE_ALLOWED_ROOT,
    );
  }
  let canonical;
  let stats;
  try {
    canonical = realpathSync.native(path.resolve(rawRoot));
    stats = statSync(canonical);
  } catch {
    throw new PathJailError(
      'Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: allowed root directory is invalid or unavailable.',
      PATH_OUTSIDE_ALLOWED_ROOT,
    );
  }
  if (!stats.isDirectory()) {
    throw new PathJailError(
      'Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: allowed root directory is invalid or unavailable.',
      PATH_OUTSIDE_ALLOWED_ROOT,
    );
  }
  return canonical;
}

export function resolveWithNearestNativeAncestor(absPath) {
  const tail = [];
  let current = absPath;
  for (let depth = 0; depth < 256; depth++) {
    try {
      const canonicalAncestor = realpathSync.native(current);
      return tail.length === 0 ? canonicalAncestor : path.join(canonicalAncestor, ...tail);
    } catch {
      try {
        if (lstatSync(current).isSymbolicLink()) return null;
      } catch {
        // Not a symlink; keep walking up to the nearest existing ancestor.
      }
      const parent = path.dirname(current);
      if (parent === current) return null;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
  return null;
}

/**
 * Determine the active allowed-root setting:
 * explicit CLI override > OHGE_ALLOWED_ROOT env var > legacy G25_ALLOWED_ROOT env var.
 */
export function getEffectiveAllowedRoot(options = {}) {
  if (options.explicitAllowedRoot) {
    return { active: true, rawRoot: options.allowedRoot ?? '' };
  }
  if (typeof options.allowedRoot === 'string' && options.allowedRoot.length > 0) {
    return { active: true, rawRoot: options.allowedRoot };
  }
  const ohgeRoot = process.env.OHGE_ALLOWED_ROOT;
  if (typeof ohgeRoot === 'string' && ohgeRoot.length > 0) {
    return { active: true, rawRoot: ohgeRoot };
  }
  const legacyRoot = process.env.G25_ALLOWED_ROOT;
  if (typeof legacyRoot === 'string' && legacyRoot.length > 0) {
    return { active: true, rawRoot: legacyRoot };
  }
  return { active: false, rawRoot: null };
}

/**
 * Resolve and read a local UTF-8 text file safely under optional native-realpath path jail
 * and byte-size cap. Never leaks arbitrary filesystem existence outside the allowed root.
 */
export function readLocalFileJailed(filePath, maxBytes, label, options = {}) {
  if (!filePath || typeof filePath !== 'string' || !filePath.trim()) {
    throw new PathJailError(`Missing file path for ${label}.`, 'MISSING_FILE');
  }
  if (filePath.includes('\0')) {
    throw new PathJailError('File path must not contain NUL bytes.', 'INVALID_PATH');
  }
  if (isWin32DevicePath(filePath) || hasNtfsAlternateDataStream(filePath)) {
    throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
  }

  const rootCfg = getEffectiveAllowedRoot(options);
  if (!rootCfg.active && options.requireAllowedRoot === true) {
    throw new PathJailError(
      'Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: OHGE_ALLOWED_ROOT (or legacy G25_ALLOWED_ROOT) must be set to read local files.',
      PATH_OUTSIDE_ALLOWED_ROOT,
    );
  }
  const canonicalRoot = rootCfg.active ? resolveCanonicalRoot(rootCfg.rawRoot) : null;
  const resolved = path.resolve(filePath);

  let canonicalPath;
  try {
    canonicalPath = realpathSync.native(resolved);
  } catch (err) {
    if (canonicalRoot !== null) {
      // Fail closed on dangling/looping symlinks without probing external targets.
      try {
        if (lstatSync(resolved).isSymbolicLink()) {
          throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
        }
      } catch (lstatErr) {
        if (lstatErr instanceof PathJailError) throw lstatErr;
      }

      const reconstructed = resolveWithNearestNativeAncestor(resolved);
      if (!reconstructed || !isPathWithinRoot(reconstructed, canonicalRoot)) {
        throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
      }

      const errCode = err && typeof err === 'object' ? err.code : '';
      if (errCode !== 'ENOENT' && errCode !== 'ENOTDIR') {
        throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
      }
    }
    throw new PathJailError(
      `Cannot read ${label} file: requested file is missing or unreadable.`,
      'FILE_NOT_FOUND',
    );
  }

  if (canonicalRoot !== null && !isPathWithinRoot(canonicalPath, canonicalRoot)) {
    throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
  }

  // Open a single file descriptor with O_NOFOLLOW (where supported) and fstat+read strictly from that fd
  // so symlink TOCTOU swaps and unbounded /proc or growing-file reads cannot bypass the cap.
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
  let fd;
  try {
    fd = openSync(canonicalPath, openFlags);
  } catch (err) {
    const code = err && typeof err === 'object' ? err.code : '';
    if (code === 'ELOOP' && canonicalRoot !== null) {
      throw new PathJailError(GENERIC_OUTSIDE_MESSAGE, PATH_OUTSIDE_ALLOWED_ROOT);
    }
    throw new PathJailError(
      `Cannot read ${label} file: requested file is missing or unreadable.`,
      'FILE_NOT_FOUND',
    );
  }

  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      throw new PathJailError(`Target path for ${label} is not a regular file.`, 'NOT_A_FILE');
    }
    if (stats.size > maxBytes) {
      const capMb = (maxBytes / (1024 * 1024)).toFixed(0);
      const actualMb = (stats.size / (1024 * 1024)).toFixed(2);
      throw new PathJailError(
        `File "${path.basename(canonicalPath)}" is ${actualMb} MB, exceeding the ${capMb} MB safety cap for ${label}.`,
        'FILE_TOO_LARGE',
        { sizeBytes: stats.size, maxBytes },
      );
    }

    const chunks = [];
    let totalRead = 0;
    const chunkBuf = Buffer.allocUnsafe(Math.min(65_536, Math.max(4096, maxBytes + 1)));
    while (true) {
      const remaining = maxBytes + 1 - totalRead;
      const toRead = Math.min(chunkBuf.length, remaining);
      const n = readSync(fd, chunkBuf, 0, toRead, null);
      if (n === 0) break;
      totalRead += n;
      if (totalRead > maxBytes) {
        const capMb = (maxBytes / (1024 * 1024)).toFixed(0);
        const actualMb = (totalRead / (1024 * 1024)).toFixed(2);
        throw new PathJailError(
          `File "${path.basename(canonicalPath)}" is ${actualMb} MB, exceeding the ${capMb} MB safety cap for ${label}.`,
          'FILE_TOO_LARGE',
          { sizeBytes: totalRead, maxBytes },
        );
      }
      chunks.push(Buffer.from(chunkBuf.subarray(0, n)));
    }

    const rawBuf = chunks.length === 0 ? Buffer.alloc(0) : chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, totalRead);
    return {
      fileName: path.basename(canonicalPath),
      sizeBytes: totalRead,
      text: rawBuf.toString('utf8'),
    };
  } finally {
    closeSync(fd);
  }
}
