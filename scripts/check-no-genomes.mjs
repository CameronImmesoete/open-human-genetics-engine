#!/usr/bin/env node
/**
 * Format-agnostic fail-closed raw-genome leak detector (`N21-GEN-03`, hardened `H19-B-V29-05`).
 * Blocks VCF (with/without headers), 4/5-col tabular rsID microarray exports (UTF-8/BOM/UTF-16,
 * chr-prefixed, TSV/CSV/space/semicolon), PLINK 1/2 (.bed/.pgen/.bim/.fam), BAM/CRAM/SAM/FASTQ,
 * and opaque archives (.zip/.gz/.bgz/.bz2/.tar/.7z/.rar/.xz/.zst + magic), verifies true magic
 * on allowlisted binary extensions, samples head+mid+tail windows, and scans untracked files.
 * Strictly zero consumer genetics vendor brand globs.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.cache', 'coverage']);
const ALLOWLIST_BINARY_EXTS = new Set(['.ohge', '.deflate', '.woff2', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico']);
const CURATED_RSID_FILES = new Set([
  'src/rsidExplorerShard.ts', 'src/rsidExplorerNonClinicalShard.ts', 'src/rsidExplorer.ts',
  'src/rsidExplorerNonClinical.ts', 'src/traitsCatalog.ts', 'src/genome.ts', 'src/parsers.ts',
  'scripts/build-rsid-explorer-shard.mjs', 'scripts/build-rsid-nonclinical-shard.mjs', 'scripts/refresh-traits-snapshot.mjs',
]);
const FORBIDDEN_GENOME_EXTS = new Set(['.vcf', '.bcf', '.bed', '.bim', '.fam', '.pgen', '.pvar', '.psam', '.bam', '.cram', '.sam', '.fastq', '.fq']);
const FORBIDDEN_ARCHIVE_EXTS = new Set(['.zip', '.gz', '.bgz', '.tgz', '.tar', '.7z', '.rar', '.bz2', '.xz', '.zst']);
const RSID_ROW_RE = /^\s*"?(?:rs|i)\d{2,}"?(?:[\t,; ]+"?(?:chr)?(?:\d{1,2}|X|Y|XY|MT|M|2[3-6])"?[\t,; ]+"?\d{1,10}"?[\t,; ]+"?(?:[ACGTDI0-]{1,2}|[ACGTDI0-]"?[\t,; ]+"?[ACGTDI0-])"?)\s*$/i;
const VCF_HDR_RE = /^##fileformat=VCF/m;
const VCF_COL_RE = /^#CHROM\tPOS\tID\tREF\tALT\b/m;
const VCF_DATA_RE = /^(?:chr)?(?:\d{1,2}|X|Y|MT|M)\t\d+\t(?:rs\d+|\.)\t[ACGTN]+\t[ACGTN.,*]+\t/i;
const SAM_HDR_RE = /^@HD\tVN:/m;
const SAM_SQ_RE = /^@SQ\tSN:/m;
const FASTQ_SEQ_RE = /^[ACGTNacgtn]{20,}$/;
const WIN_BYTES = 64 * 1024;
const ROW_THRESHOLD = 25;

const normRel = rel => rel.replace(/\\/g, '/').replace(/^\.\//, '');

function collectFiles(absRoot) {
  if (existsSync(path.join(absRoot, '.git'))) {
    try {
      const out = execFileSync('git', ['-C', absRoot, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return [...new Set(out.split('\0').filter(Boolean).map(normRel))].sort();
    } catch { /* fallback */ }
  }
  const files = [];
  const walk = dir => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) files.push(normRel(path.relative(absRoot, full)));
    }
  };
  walk(absRoot);
  return files.sort();
}

function readSampleWindows(fullPath) {
  const fd = openSync(fullPath, 'r');
  try {
    const size = statSync(fullPath).size;
    if (size <= WIN_BYTES * 2) {
      const buf = Buffer.alloc(size);
      return [size > 0 ? buf.subarray(0, readSync(fd, buf, 0, size, 0)) : buf];
    }
    const offs = [0, Math.max(0, Math.floor((size - WIN_BYTES) / 2)), Math.max(0, size - WIN_BYTES)];
    return offs.map(pos => {
      const buf = Buffer.alloc(WIN_BYTES);
      return buf.subarray(0, readSync(fd, buf, 0, WIN_BYTES, pos));
    });
  } finally {
    closeSync(fd);
  }
}

function detectBinaryMagic(head) {
  if (head.length < 3) return null;
  if (head[0] === 0x6c && head[1] === 0x1b && head[2] <= 0x10) {
    return { rule: 'plink-magic', detail: `PLINK binary magic detected (0x6c 0x1b 0x${head[2].toString(16)})` };
  }
  if (head.length >= 4 && head[0] === 0x43 && head[1] === 0x52 && head[2] === 0x41 && head[3] === 0x4d) return { rule: 'cram-magic', detail: 'CRAM alignment magic detected' };
  if (head.length >= 4 && head[0] === 0x42 && head[1] === 0x43 && head[2] === 0x46 && head[3] === 0x02) return { rule: 'bcf-magic', detail: 'BCF binary variant magic detected' };
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05) && (head[3] === 0x04 || head[3] === 0x06)) return { rule: 'opaque-archive-magic', detail: 'ZIP archive magic detected (fail-closed)' };
  if (head[0] === 0x1f && head[1] === 0x8b) return { rule: 'opaque-archive-magic', detail: 'GZIP/BGZF/BAM magic detected (fail-closed)' };
  if (head[0] === 0x42 && head[1] === 0x5a && head[2] === 0x68) return { rule: 'opaque-archive-magic', detail: 'BZIP2 archive magic detected (fail-closed)' };
  if (head.length >= 6 && head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf && head[4] === 0x27 && head[5] === 0x1c) return { rule: 'opaque-archive-magic', detail: '7z archive magic detected (fail-closed)' };
  if (head.length >= 4 && head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return { rule: 'opaque-archive-magic', detail: 'RAR archive magic detected (fail-closed)' };
  if (head.length >= 6 && head[0] === 0xfd && head[1] === 0x37 && head[2] === 0x7a && head[3] === 0x58 && head[4] === 0x5a && head[5] === 0x00) return { rule: 'opaque-archive-magic', detail: 'XZ archive magic detected (fail-closed)' };
  if (head.length >= 4 && head[0] === 0x28 && head[1] === 0xb5 && head[2] === 0x2f && head[3] === 0xfd) return { rule: 'opaque-archive-magic', detail: 'ZSTD archive magic detected (fail-closed)' };
  if (head.length >= 262 && head.subarray(257, 262).toString('ascii') === 'ustar') return { rule: 'opaque-archive-magic', detail: 'POSIX TAR archive magic detected (fail-closed)' };
  return null;
}

function matchesAllowlistMagic(ext, head) {
  if (ext === '.ohge') return head.length >= 4 && ((head[0] === 0x4f && head[1] === 0x48 && head[2] === 0x47 && head[3] === 0x45) || (head[0] === 0x4f && head[1] === 0x47 && head[2] === 0x53 && head[3] === 0x44));
  if (ext === '.woff2') return head.length >= 4 && head[0] === 0x77 && head[1] === 0x4f && head[2] === 0x46 && head[3] === 0x32;
  if (ext === '.png') return head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  if (ext === '.jpg' || ext === '.jpeg') return head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (ext === '.gif') return head.length >= 4 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38;
  if (ext === '.webp') return head.length >= 12 && head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP';
  if (ext === '.ico') return head.length >= 4 && head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01 && head[3] === 0x00;
  return false; // .deflate falls through to magic + text inspection
}

function decodeSampleText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le').replace(/^\uFEFF/, '');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const sw = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) { sw[i - 2] = buf[i + 1]; sw[i - 1] = buf[i]; }
    return sw.toString('utf16le').replace(/^\uFEFF/, '');
  }
  const lim = Math.min(buf.length, 1024);
  let evenZero = 0, oddZero = 0;
  for (let i = 0; i < lim; i++) if (buf[i] === 0) { if ((i & 1) === 0) evenZero++; else oddZero++; }
  if (lim >= 16 && oddZero > lim * 0.25 && evenZero < lim * 0.05) return buf.toString('utf16le').replace(/^\uFEFF/, '');
  if (lim >= 16 && evenZero > lim * 0.25 && oddZero < lim * 0.05) {
    const sw = Buffer.allocUnsafe(buf.length & ~1);
    for (let i = 0; i + 1 < sw.length; i += 2) { sw[i] = buf[i + 1]; sw[i + 1] = buf[i]; }
    return sw.toString('utf16le').replace(/^\uFEFF/, '');
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

function scanTextForGenomes(text, rel, isTestFile) {
  if (VCF_HDR_RE.test(text) || VCF_COL_RE.test(text)) {
    if (!isTestFile) return { rule: 'vcf-content', detail: 'VCF header detected outside unit tests' };
    const vcfRows = text.split(/\r?\n/).filter(l => VCF_DATA_RE.test(l)).length;
    if (vcfRows >= ROW_THRESHOLD) return { rule: 'vcf-content', detail: `VCF fixture has ${vcfRows} >= ${ROW_THRESHOLD} variant rows` };
  }
  if (!isTestFile && SAM_HDR_RE.test(text) && SAM_SQ_RE.test(text)) return { rule: 'sam-content', detail: 'SAM alignment header detected' };
  const lines = text.split(/\r?\n/);
  let rsidRows = 0, vcfDataRows = 0, fastqBlocks = 0;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (RSID_ROW_RE.test(ln) && ++rsidRows >= ROW_THRESHOLD) return { rule: 'tabular-rsid-microarray', detail: `Detected >= ${ROW_THRESHOLD} tabular rsID genotype rows` };
    if (VCF_DATA_RE.test(ln) && ++vcfDataRows >= ROW_THRESHOLD) return { rule: 'vcf-data-rows', detail: `Detected >= ${ROW_THRESHOLD} headerless VCF variant rows` };
    if (!isTestFile && ln.startsWith('@') && i + 3 < lines.length && FASTQ_SEQ_RE.test(lines[i + 1]) && lines[i + 2].startsWith('+') && lines[i + 3].length === lines[i + 1].length) {
      i += 3;
      if (++fastqBlocks >= 5) return { rule: 'fastq-content', detail: 'FASTQ read blocks detected' };
    }
  }
  return null;
}

export function auditFileForGenomes(absRoot, rel) {
  const full = path.join(absRoot, rel);
  let lst;
  try { lst = lstatSync(full); } catch { return null; }
  if (!lst.isFile()) return null;
  const ext = path.extname(rel).toLowerCase();
  if (FORBIDDEN_GENOME_EXTS.has(ext)) return { rule: 'forbidden-genome-ext', file: rel, detail: `Raw genome extension "${ext}" prohibited` };
  if (FORBIDDEN_ARCHIVE_EXTS.has(ext)) return { rule: 'forbidden-archive-ext', file: rel, detail: `Opaque archive extension "${ext}" prohibited (fail-closed)` };
  if (CURATED_RSID_FILES.has(rel)) return null;

  const windows = readSampleWindows(full);
  const head = windows[0];
  if (ALLOWLIST_BINARY_EXTS.has(ext) && ext !== '.deflate') {
    if (matchesAllowlistMagic(ext, head)) return null;
    return { rule: 'spoofed-allowlist-ext', file: rel, detail: `Allowlisted extension "${ext}" failed magic-byte verification` };
  }
  const magicHit = detectBinaryMagic(head);
  if (magicHit) return { rule: magicHit.rule, file: rel, detail: magicHit.detail };

  const isTestFile = rel.startsWith('tests/') && rel.endsWith('.test.mjs');
  for (const win of windows) {
    const hit = scanTextForGenomes(decodeSampleText(win), rel, isTestFile);
    if (hit) return { rule: hit.rule, file: rel, detail: hit.detail };
  }
  return null;
}

export function auditNoGenomes(rootDir) {
  const absRoot = path.resolve(rootDir);
  const files = collectFiles(absRoot);
  const findings = [];
  for (const rel of files) {
    const hit = auditFileForGenomes(absRoot, rel);
    if (hit) findings.push(hit);
  }
  return { ok: findings.length === 0, checkedFiles: files.length, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = auditNoGenomes(process.argv[2] ?? process.cwd());
  if (!res.ok) {
    for (const f of res.findings) console.error(`NO-GENOMES [${f.rule}] ${f.file}: ${f.detail}`);
    process.exit(1);
  }
  console.log(`[check-no-genomes] PASS (${res.checkedFiles} files scanned, 0 raw-genome/archive leaks)`);
}
