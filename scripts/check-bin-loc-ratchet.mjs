#!/usr/bin/env node
/**
 * Monolith LOC ratchet for `bin/` CLI and MCP entrypoints (`N21-GEN-03`).
 * Prevents unbounded growth in `bin/g25-cli.mjs` and `bin/g25-mcp.mjs` and enforces
 * modular decomposition for any new files added under `bin/`.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_BIN_LOC_CAPS = Object.freeze({
  'bin/g25-cli.mjs': 4900,
  'bin/g25-mcp.mjs': 5450,
  combinedCliMcpMax: 10350,
  otherBinFileMax: 1500,
  totalBinLocMax: 12000,
  totalBinBytesMax: 600_000,
});

function countLines(filePath) {
  const txt = readFileSync(filePath, 'utf8');
  return txt.length === 0 ? 0 : txt.split(/\r?\n/).length;
}

function isBinScript(fullPath, name) {
  if (/\.(?:[cm]?[jt]sx?)$/.test(name)) return true;
  if (path.extname(name) === '') {
    const head = readFileSync(fullPath, 'utf8').slice(0, 128);
    return /^#!.*\b(?:node|ts-node|tsx|deno|bun)\b/.test(head);
  }
  return false;
}

function walkBinFiles(dir, rootDir, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkBinFiles(full, rootDir, out);
    else if (ent.isFile() && isBinScript(full, ent.name)) {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
}

export function auditBinLocRatchet(rootDir, caps = DEFAULT_BIN_LOC_CAPS) {
  const absRoot = path.resolve(rootDir);
  const binDir = path.join(absRoot, 'bin');
  const findings = [];
  const counts = {};
  if (!existsSync(binDir) || !statSync(binDir).isDirectory()) {
    return { ok: false, counts, findings: [{ rule: 'bin-dir-missing', file: 'bin', detail: 'Missing bin/ directory' }] };
  }
  const files = [];
  walkBinFiles(binDir, absRoot, files);
  files.sort();
  let totalLoc = 0;
  let totalBytes = 0;
  for (const rel of files) {
    const full = path.join(absRoot, rel);
    const loc = countLines(full);
    totalLoc += loc;
    totalBytes += statSync(full).size;
    counts[rel] = loc;
    if (Object.hasOwn(caps, rel)) {
      if (loc > caps[rel]) findings.push({ rule: 'bin-monolith-ratchet', file: rel, detail: `${rel} has ${loc} LOC > ${caps[rel]}` });
    } else if (loc > caps.otherBinFileMax) {
      findings.push({ rule: 'bin-helper-loc-cap', file: rel, detail: `${rel} has ${loc} LOC > ${caps.otherBinFileMax}` });
    }
  }
  for (const req of ['bin/g25-cli.mjs', 'bin/g25-mcp.mjs']) {
    if (!Object.hasOwn(counts, req)) findings.push({ rule: 'bin-entrypoint-missing', file: req, detail: `Required entrypoint ${req} is missing` });
  }
  const cliLoc = counts['bin/g25-cli.mjs'] ?? 0;
  const mcpLoc = counts['bin/g25-mcp.mjs'] ?? 0;
  if (cliLoc + mcpLoc > caps.combinedCliMcpMax) findings.push({ rule: 'bin-combined-ratchet', file: 'bin/', detail: `Combined CLI+MCP LOC (${cliLoc + mcpLoc}) > ${caps.combinedCliMcpMax}` });
  if (totalLoc > caps.totalBinLocMax) findings.push({ rule: 'bin-total-loc-ratchet', file: 'bin/', detail: `Total bin/ LOC (${totalLoc}) > ${caps.totalBinLocMax}` });
  if (totalBytes > caps.totalBinBytesMax) findings.push({ rule: 'bin-total-bytes-ratchet', file: 'bin/', detail: `Total bin/ bytes (${totalBytes}) > ${caps.totalBinBytesMax}` });
  return { ok: findings.length === 0, counts, totalLoc, totalBytes, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] ?? process.cwd();
  const res = auditBinLocRatchet(target);
  if (!res.ok) {
    for (const f of res.findings) console.error(`BIN-LOC [${f.rule}] ${f.file}: ${f.detail}`);
    process.exit(1);
  }
  const cli = res.counts['bin/g25-cli.mjs'] ?? 0;
  const mcp = res.counts['bin/g25-mcp.mjs'] ?? 0;
  console.log(
    `[check-bin-loc-ratchet] PASS (cli=${cli}/${DEFAULT_BIN_LOC_CAPS['bin/g25-cli.mjs']}, mcp=${mcp}/${DEFAULT_BIN_LOC_CAPS['bin/g25-mcp.mjs']}, combined=${cli + mcp}/${DEFAULT_BIN_LOC_CAPS.combinedCliMcpMax})`,
  );
}
