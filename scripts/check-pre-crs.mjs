#!/usr/bin/env node
/**
 * Fast (<3s) deterministic pre-review linter (`npm run check:pre-crs`).
 * Default mode audits all files changed vs `origin/main` (plus staged and untracked
 * files) alongside constant-time repo contract & `bin/` LOC checks in <1s.
 * Pass `--full` to sweep every tracked and untracked file across the entire repository.
 *
 * Mechanical gates enforced:
 *  1. Pure-TypeScript `src/` hygiene (zero React/Next/DOM/Node/eval/any, `.js` ESM specifiers)
 *  2. Governance, Apache-2.0/NOTICE/CITATION parity, YAML frontmatter, prose, M60 & competitor-brand policy
 *  3. Format-agnostic raw-genome & opaque-archive leak guard (`N21-GEN-03`)
 *  4. CLI/MCP `bin/` LOC monolith ratchet (full check)
 *  5. Public-leak & npmjs lockfile provenance scanner (`scripts/check-public-leaks.mjs`)
 *  6. Python script syntax (`compile()`) & zero hardcoded OS drive-letter paths
 */

import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { auditBinLocRatchet } from './check-bin-loc-ratchet.mjs';
import { auditCodeHygiene } from './check-code-hygiene.mjs';
import { auditFileForGenomes, auditNoGenomes } from './check-no-genomes.mjs';
import { scanLockfileRegistry, scanRepo, scanText } from './check-public-leaks.mjs';
import {
  auditCompetitorBrandPolicy,
  auditRepoPolicy,
  auditTerminologyPolicy,
  FORBIDDEN_ROOT_FILES,
  REQUIRED_CHECK_ALL_GATES,
  REQUIRED_FILES,
} from './check-repo-policy.mjs';

const WIN_DRIVE_PATH_RE = /(?:[A-Za-z]:\\|\b[A-Za-z]:\/)/;
const SKIP_TEXT_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.pdf', '.zip', '.gz', '.wasm', '.ohge',
]);
const BANNED_FILLER_RE = new RegExp(
  [
    '\\b(?:act', 'ually|obvi', 'ously|ens', 'ure|ens', 'ures|ens', 'ured|ens', 'uring',
    '|rob', 'ust|straight', 'forward|compre', 'hensive|de', 'lve|de', 'lves|de', 'lved|de', 'lving',
    '|fos', 'ter|fos', 'ters|fos', 'tered|fos', 'tering|faci', 'litate|faci', 'litates|faci', 'litated|faci', 'litating',
    '|more', 'over|further', 'more|th', 'us|he', 'nce|there', 'by|whi', 'lst|amo', 'ngst',
    '|leve', 'rage|leve', 'rages|leve', 'raged|leve', 'raging|uti', 'lize|uti', 'lizes|uti', 'lized|uti', 'lizing)\\b',
  ].join(''),
  'gi',
);
const UNSAFE_DOC_RULES = [
  { id: 'unsafe-public-doc-model', re: new RegExp(['\\b(?:Claude\\s+', 'Opus|Claude\\s+', 'Sonnet|GPT', '-5|GPT', '-6|Gemini\\s+', '4)\\b'].join(''), 'gi') },
  { id: 'unsafe-public-doc-vuln-count', re: new RegExp(['\\b\\d+\\s+open\\s+(?:Dependabot\\s+)?', 'alerts?\\b'].join(''), 'gi') },
  { id: 'contradictory-oss-license', re: new RegExp(['\\b(?:MIT\\s+', 'License|GPLv?3)\\b'].join(''), 'gi') },
];
const FORBIDDEN_TS_PATTERNS = [
  { id: 'forbidden-framework-import', re: /\b(?:from\s+['"](?:react|next(?:\/[^'"]*)?|node:[^'"]+)['"]|require\s*\(\s*['"](?:react|next|node:))/g },
  { id: 'forbidden-network-or-dom', re: /\b(?:fetch|XMLHttpRequest|WebSocket|navigator\.sendBeacon|document\.|window\.)/g },
  { id: 'forbidden-dynamic-eval', re: /\b(?:eval\s*\(|new\s+Function\s*\(|innerHTML|outerHTML|dangerouslySetInnerHTML)/g },
  { id: 'forbidden-console-log', re: /\bconsole\.(?:log|debug|info|warn|error)\s*\(/g },
  { id: 'forbidden-explicit-any', re: /(?::\s*any\b|\bas\s+any\b|<any>)/g },
];
const REL_SPEC_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
const DYN_SPEC_RE = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

const normRel = p => p.replace(/\\/g, '/').replace(/^\.\//, '');

function safeLstat(fullPath) {
  try {
    return lstatSync(fullPath);
  } catch {
    return null;
  }
}

function stripTsCommentsQuoteAware(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) { out += next; i += 2; continue; }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; out += ch; i++; continue; }
    if (ch === '/' && next === '/') { i += 2; while (i < source.length && source[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function discoverChangedFiles(absRoot) {
  if (!existsSync(path.join(absRoot, '.git'))) return null;
  const out = new Set();
  const addNul = txt => {
    for (const part of txt.split('\0')) {
      if (part) out.add(normRel(part));
    }
  };
  try {
    addNul(
      execFileSync('git', ['-C', absRoot, 'diff', '-z', '--name-only', '--diff-filter=ACMR', 'origin/main', '--'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    try {
      addNul(
        execFileSync('git', ['-C', absRoot, 'diff', '-z', '--name-only', '--diff-filter=ACMR', 'HEAD', '--'], {
          encoding: 'utf8',
          timeout: 5000,
          stdio: ['ignore', 'pipe', 'ignore'],
        }),
      );
    } catch {
      /* ignore unborn HEAD */
    }
  }
  try {
    addNul(
      execFileSync('git', ['-C', absRoot, 'ls-files', '-z', '--others', '--exclude-standard'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    /* ignore */
  }
  return [...out].filter(rel => safeLstat(path.join(absRoot, rel)) !== null).sort();
}

function auditChangedTsFiles(absRoot, tsFiles) {
  const findings = [];
  for (const rel of tsFiles) {
    const full = path.join(absRoot, rel);
    const lst = safeLstat(full);
    if (!lst || !lst.isFile()) continue;
    const code = stripTsCommentsQuoteAware(readFileSync(full, 'utf8'));
    for (const rule of FORBIDDEN_TS_PATTERNS) {
      rule.re.lastIndex = 0;
      const m = rule.re.exec(code);
      if (m) findings.push({ stage: 'code-hygiene', rule: rule.id, file: rel, detail: `Forbidden pattern "${m[0].trim()}"` });
    }
    const dir = path.dirname(full);
    for (const re of [REL_SPEC_RE, DYN_SPEC_RE]) {
      re.lastIndex = 0;
      let sm;
      while ((sm = re.exec(code)) !== null) {
        const spec = sm[1];
        if (!spec.endsWith('.js')) {
          findings.push({ stage: 'code-hygiene', rule: 'missing-esm-js-extension', file: rel, detail: `Specifier "${spec}" must end with ".js"` });
        } else if (!existsSync(path.resolve(dir, `${spec.slice(0, -3)}.ts`))) {
          findings.push({ stage: 'code-hygiene', rule: 'broken-relative-import', file: rel, detail: `Target for "${spec}" does not exist` });
        }
      }
    }
  }
  return findings;
}

function validateChangedDocFrontmatter(lines, rel, findings) {
  if (lines[0]?.trim() !== '---') {
    findings.push({ stage: 'repo-policy', rule: 'missing-doc-frontmatter', file: rel, detail: 'Missing YAML frontmatter' });
    return 0;
  }
  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') { endIdx = i; break; }
  }
  if (endIdx === -1) {
    findings.push({ stage: 'repo-policy', rule: 'missing-doc-frontmatter', file: rel, detail: 'Unclosed YAML frontmatter block' });
    return 0;
  }
  const fields = new Map();
  for (let i = 1; i < endIdx; i++) {
    const m = lines[i].match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (m) fields.set(m[1].toLowerCase(), m[2].trim().replace(/^['"]|['"]$/g, ''));
  }
  const missing = ['title', 'audience', 'last_reviewed', 'review_cadence_days', 'owner'].filter(k => !fields.get(k));
  if (missing.length > 0) {
    findings.push({ stage: 'repo-policy', rule: 'missing-doc-frontmatter', file: rel, detail: `YAML frontmatter missing: ${missing.join(', ')}` });
  }
  if (fields.get('last_reviewed') && !/^\d{4}-\d{2}-\d{2}$/.test(fields.get('last_reviewed'))) {
    findings.push({ stage: 'repo-policy', rule: 'missing-doc-frontmatter', file: rel, detail: 'last_reviewed must be YYYY-MM-DD' });
  }
  if (fields.get('review_cadence_days') && !/^[1-9]\d*$/.test(fields.get('review_cadence_days'))) {
    findings.push({ stage: 'repo-policy', rule: 'missing-doc-frontmatter', file: rel, detail: 'review_cadence_days must be positive int' });
  }
  return endIdx + 1;
}

function auditChangedMarkdown(absRoot, mdFiles) {
  const findings = [];
  for (const rel of mdFiles) {
    const full = path.join(absRoot, rel);
    const lst = safeLstat(full);
    if (!lst || !lst.isFile()) continue;
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    // Scan ALL raw lines (matching check-repo-policy.mjs) for unsafe public-doc tokens / contradictory licenses
    for (let i = 0; i < lines.length; i++) {
      for (const ur of UNSAFE_DOC_RULES) {
        ur.re.lastIndex = 0;
        const um = ur.re.exec(lines[i]);
        if (um) findings.push({ stage: 'repo-policy', rule: ur.id, file: rel, detail: `Line ${i + 1}: forbidden public-doc token "${um[0]}"` });
      }
    }
    let startLine = 0;
    if (rel.startsWith('docs/')) {
      startLine = validateChangedDocFrontmatter(lines, rel, findings);
    } else if (lines[0]?.trim() === '---') {
      const closeIdx = lines.indexOf('---', 1);
      if (closeIdx > 0) startLine = closeIdx + 1;
    }
    let inFence = false;
    let inHtmlComment = false;
    for (let i = startLine; i < lines.length; i++) {
      let ln = lines[i];
      if (/^\s*```/.test(ln)) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (inHtmlComment) {
        const endC = ln.indexOf('-->');
        if (endC === -1) continue;
        ln = ln.slice(endC + 3);
        inHtmlComment = false;
      }
      ln = ln.replace(/<!--[\s\S]*?-->/g, ' ');
      const openC = ln.indexOf('<!--');
      if (openC !== -1) { ln = ln.slice(0, openC); inHtmlComment = true; }
      if (/^\s*(?:---|---+\s*)$/.test(ln) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(ln)) continue;
      const clean = ln.replace(/`[^`]*`/g, ' ');
      if (/[\u2013\u2014]/.test(clean) || /(?:^|\s)--(?:\s|$)/.test(clean)) {
        findings.push({ stage: 'repo-policy', rule: 'banned-dash', file: rel, detail: `Line ${i + 1}: em/en dash or spaced double hyphen forbidden` });
      }
      BANNED_FILLER_RE.lastIndex = 0;
      const fm = BANNED_FILLER_RE.exec(clean);
      if (fm) findings.push({ stage: 'repo-policy', rule: 'banned-filler-word', file: rel, detail: `Line ${i + 1}: banned filler word "${fm[0]}"` });
    }
  }
  return findings;
}

function auditCitationAndNoticeParity(absRoot, pkgVersion = '') {
  const findings = [];
  let version = pkgVersion;
  if (!version) {
    const pkgPath = path.join(absRoot, 'package.json');
    if (existsSync(pkgPath)) {
      try { version = String(JSON.parse(readFileSync(pkgPath, 'utf8')).version ?? ''); } catch { /* handled elsewhere */ }
    }
  }
  const noticePath = path.join(absRoot, 'NOTICE');
  if (existsSync(noticePath)) {
    const notice = readFileSync(noticePath, 'utf8');
    if (!notice.includes('Cam Immesoete') || !notice.includes('https://immesoete.cam')) {
      findings.push({ stage: 'repo-policy', rule: 'notice-attribution', file: 'NOTICE', detail: 'NOTICE missing Section 4(d) attribution to Cam Immesoete / https://immesoete.cam' });
    }
  }
  const cffPath = path.join(absRoot, 'CITATION.cff');
  if (existsSync(cffPath)) {
    const cff = readFileSync(cffPath, 'utf8');
    if (!/^license:\s*Apache-2\.0\s*$/m.test(cff)) {
      findings.push({ stage: 'repo-policy', rule: 'citation-license-parity', file: 'CITATION.cff', detail: 'CITATION.cff must declare license: Apache-2.0' });
    }
    if (version && !new RegExp(`^version:\\s*${version.replace(/\./g, '\\.')}\\s*$`, 'm').test(cff)) {
      findings.push({ stage: 'repo-policy', rule: 'citation-version-parity', file: 'CITATION.cff', detail: `CITATION.cff version must match package.json (${version})` });
    }
  }
  return findings;
}

function auditFastContracts(absRoot) {
  const findings = [];
  for (const f of REQUIRED_FILES) {
    if (!existsSync(path.join(absRoot, f))) {
      findings.push({ stage: 'repo-policy', rule: 'missing-required-file', file: f, detail: `Required file missing: ${f}` });
    }
  }
  const rootEntriesLower = new Set(readdirSync(absRoot).map(n => n.toLowerCase()));
  for (const f of FORBIDDEN_ROOT_FILES) {
    if (rootEntriesLower.has(f.toLowerCase())) {
      findings.push({ stage: 'repo-policy', rule: 'forbidden-root-file', file: f, detail: `Forbidden root file present: ${f}` });
    }
  }
  let pkgVersion = '';
  const pkgPath = path.join(absRoot, 'package.json');
  if (existsSync(pkgPath)) {
    let pkg = null;
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    } catch (err) {
      findings.push({ stage: 'repo-policy', rule: 'invalid-package-json', file: 'package.json', detail: `Invalid JSON: ${String(err?.message ?? err)}` });
    }
    if (pkg) {
      pkgVersion = String(pkg.version ?? '');
      if (pkg.license !== 'Apache-2.0') {
        findings.push({ stage: 'repo-policy', rule: 'license-parity', file: 'package.json', detail: `Expected Apache-2.0, got ${pkg.license}` });
      }
      if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
        findings.push({ stage: 'repo-policy', rule: 'runtime-dependencies', file: 'package.json', detail: 'dependencies must remain empty {}' });
      }
      const ca = String(pkg.scripts?.['check:all'] ?? '');
      for (const gate of REQUIRED_CHECK_ALL_GATES) {
        if (!ca.includes(gate)) {
          findings.push({ stage: 'repo-policy', rule: 'missing-check-all-gate', file: 'package.json', detail: `check:all missing "${gate}"` });
        }
      }
    }
  }
  findings.push(...auditCitationAndNoticeParity(absRoot, pkgVersion));
  return findings;
}

function loadCustomDenylist(absRoot) {
  const terms = new Set();
  const envRaw = process.env.PUBLIC_LEAK_DENYLIST;
  if (typeof envRaw === 'string' && envRaw.trim().length > 0) {
    for (const part of envRaw.split(/[\r\n,;]+/)) {
      const c = part.trim();
      if (c && !c.startsWith('#')) terms.add(c);
    }
  }
  const localFile = path.join(absRoot, '.leak-denylist.local');
  if (existsSync(localFile) && statSync(localFile).isFile()) {
    for (const ln of readFileSync(localFile, 'utf8').split(/\r?\n/)) {
      const c = ln.trim();
      if (c && !c.startsWith('#')) terms.add(c);
    }
  }
  return [...terms];
}

function auditChangedGenomesAndLeaks(absRoot, files) {
  const findings = [];
  const customDenylist = loadCustomDenylist(absRoot);
  for (const rel of files) {
    if (rel === '.leak-denylist.local') continue;
    const full = path.join(absRoot, rel);
    const lst = safeLstat(full);
    if (!lst) continue;
    if (lst.isSymbolicLink()) {
      findings.push({ stage: 'public-leaks', rule: 'symlink-disallowed', file: rel, detail: 'Symlinks are forbidden' });
      continue;
    }
    if (!lst.isFile()) continue;
    const base = path.posix.basename(rel);
    if (/^\.env(?:\..+)?$/i.test(base) && base.toLowerCase() !== '.env.example') {
      findings.push({ stage: 'public-leaks', rule: 'env-file-disallowed', file: rel, detail: 'Environment secret file forbidden' });
      continue;
    }
    // 100% parity with check-no-genomes.mjs (64 KiB head/mid/tail windows, UTF-16LE/BE, allowlist magic, tests/ thresholds)
    const genomeHit = auditFileForGenomes(absRoot, rel);
    if (genomeHit) {
      findings.push({ stage: 'no-genomes', ...genomeHit });
      continue;
    }
    const ext = path.extname(rel).toLowerCase();
    if (SKIP_TEXT_EXTS.has(ext)) continue;
    const raw = readFileSync(full, 'utf8');
    if (base === 'package-lock.json') {
      for (const f of scanLockfileRegistry(raw, rel)) findings.push({ stage: 'public-leaks', ...f });
    }
    for (const f of scanText(raw, rel, customDenylist)) findings.push({ stage: 'public-leaks', ...f });
  }
  return findings;
}

function walkPyScripts(dir, absRoot, out) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkPyScripts(full, absRoot, out);
    else if (ent.isFile() && ent.name.endsWith('.py')) out.push(normRel(path.relative(absRoot, full)));
  }
}

function auditPythonScripts(absRoot, onlyRelPaths = null) {
  const scriptsDir = path.join(absRoot, 'scripts');
  const findings = [];
  if (!existsSync(scriptsDir)) return { pyCount: 0, compiled: false, findings };
  let pyRelFiles = [];
  if (onlyRelPaths) {
    pyRelFiles = onlyRelPaths.filter(r => r.startsWith('scripts/') && r.endsWith('.py')).sort();
  } else {
    walkPyScripts(scriptsDir, absRoot, pyRelFiles);
    pyRelFiles.sort();
  }

  const existingAbs = [];
  for (const rel of pyRelFiles) {
    const full = path.join(absRoot, rel);
    const lst = safeLstat(full);
    if (!lst || !lst.isFile()) continue;
    existingAbs.push(full);
    const lines = readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (WIN_DRIVE_PATH_RE.test(lines[i])) {
        findings.push({
          stage: 'python-scripts',
          rule: 'python-hardcoded-drive-path',
          file: rel,
          detail: `Line ${i + 1}: hardcoded OS drive-letter path is forbidden in public scripts`,
        });
      }
    }
  }

  let compiled = false;
  if (existingAbs.length > 0) {
    const pyBins = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python', 'py'];
    const checkCode = 'import sys\nfor p in sys.argv[1:]:\n compile(open(p, encoding="utf-8").read(), p, "exec")\n';
    let syntaxFailed = false;
    for (const pyBin of pyBins) {
      try {
        execFileSync(pyBin, ['-I', '-S', '-c', checkCode, ...existingAbs], {
          encoding: 'utf8',
          timeout: 15_000,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        compiled = true;
        break;
      } catch (err) {
        const msg = String(err?.stderr || err?.message || err).trim();
        if ((err && err.code === 'ENOENT') || /Microsoft Store|was not found; run without arguments/i.test(msg)) {
          continue;
        }
        syntaxFailed = true;
        findings.push({
          stage: 'python-scripts',
          rule: 'python-syntax-error',
          file: 'scripts/*.py',
          detail: msg,
        });
        break;
      }
    }
    if (!compiled && !syntaxFailed) {
      findings.push({
        stage: 'python-scripts',
        rule: 'python-runtime-missing',
        file: 'scripts/*.py',
        detail: 'No working Python 3 runtime found to verify Python script syntax (fail-closed)',
      });
    }
  }
  return { pyCount: existingAbs.length, compiled, findings };
}

export function runPreCrsAudit(rootDir = process.cwd(), { full = false } = {}) {
  const t0 = performance.now();
  const absRoot = path.resolve(rootDir);
  const changed = full ? null : discoverChangedFiles(absRoot);

  if (full || changed === null) {
    const findings = [];
    const add = (stage, list) => {
      for (const f of list ?? []) findings.push({ stage, rule: f.rule ?? stage, file: f.file ?? '', detail: f.detail ?? '' });
    };
    add('code-hygiene', auditCodeHygiene(absRoot).findings);
    add('repo-policy', auditRepoPolicy(absRoot).findings);
    findings.push(...auditCitationAndNoticeParity(absRoot));
    add('no-genomes', auditNoGenomes(absRoot).findings);
    add('bin-loc', auditBinLocRatchet(absRoot).findings);
    if (existsSync(path.join(absRoot, '.git'))) {
      add('public-leaks', scanRepo(absRoot).findings);
    } else {
      const walked = [];
      const walk = dir => {
        for (const ent of readdirSync(dir, { withFileTypes: true })) {
          if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist') continue;
          const fullP = path.join(dir, ent.name);
          if (ent.isDirectory()) walk(fullP);
          else walked.push(normRel(path.relative(absRoot, fullP)));
        }
      };
      walk(absRoot);
      findings.push(...auditChangedGenomesAndLeaks(absRoot, walked));
    }
    const pyRes = auditPythonScripts(absRoot, null);
    for (const f of pyRes.findings) findings.push(f);
    return {
      ok: findings.length === 0,
      mode: 'full',
      checkedFiles: -1,
      elapsedMs: Math.round(performance.now() - t0),
      pyCount: pyRes.pyCount,
      pyCompiled: pyRes.compiled,
      findings,
    };
  }

  const stageMs = {};
  const mark = (name, fn) => {
    const s = performance.now();
    const out = fn();
    stageMs[name] = Math.round(performance.now() - s);
    return out;
  };

  const findings = [];
  const regularChanged = changed.filter(r => safeLstat(path.join(absRoot, r))?.isFile());
  const proseTargets = regularChanged.filter(r => r.startsWith('src/') || r.startsWith('bin/') || r.endsWith('.md'));
  const m60Targets = regularChanged.filter(
    r => r.startsWith('src/') || r.startsWith('bin/') || r.endsWith('.md') || /^scripts\/[^/]+\.mjs$/.test(r),
  );
  findings.push(...mark('contracts', () => auditFastContracts(absRoot)));
  findings.push(...mark('ts', () => auditChangedTsFiles(absRoot, regularChanged.filter(r => r.startsWith('src/') && r.endsWith('.ts')))));
  findings.push(...mark('md', () => auditChangedMarkdown(absRoot, regularChanged.filter(r => r.endsWith('.md')))));
  mark('m60', () => { for (const f of auditTerminologyPolicy(absRoot, m60Targets)) findings.push({ stage: 'repo-policy', ...f }); });
  mark('brand', () => { for (const f of auditCompetitorBrandPolicy(absRoot, proseTargets)) findings.push({ stage: 'repo-policy', ...f }); });
  mark('binloc', () => { for (const f of auditBinLocRatchet(absRoot).findings) findings.push({ stage: 'bin-loc', ...f }); });
  findings.push(...mark('leaks', () => auditChangedGenomesAndLeaks(absRoot, changed)));
  const pyRes = mark('py', () => auditPythonScripts(absRoot, changed));
  findings.push(...pyRes.findings);

  return {
    ok: findings.length === 0,
    mode: 'diff',
    checkedFiles: changed.length,
    elapsedMs: Math.round(performance.now() - t0),
    stageMs,
    pyCount: pyRes.pyCount,
    pyCompiled: pyRes.compiled,
    findings,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const full = args.includes('--full');
  const target = args.find(a => !a.startsWith('--')) ?? process.cwd();
  const res = runPreCrsAudit(target, { full });
  if (!res.ok) {
    for (const f of res.findings) {
      console.error(`PRE-CRS [${f.stage}/${f.rule}] ${f.file}: ${f.detail}`);
    }
    console.error(`[check-pre-crs] FAIL (${res.findings.length} findings, mode=${res.mode}, ${res.elapsedMs} ms)`);
    process.exit(1);
  }
  console.log(
    `[check-pre-crs] PASS (mode=${res.mode}, files=${res.checkedFiles}, py=${res.pyCount}, ${res.elapsedMs} ms)`,
  );
}
