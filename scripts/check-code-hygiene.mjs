#!/usr/bin/env node
// Zero-dependency SAST and pure-TypeScript architecture gate for src/.
// Usage: node scripts/check-code-hygiene.mjs [rootDir]

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORBIDDEN_PATTERNS = [
  {
    id: 'forbidden-framework-import',
    detail: 'src/ must have zero React, Next.js, or Node builtin imports',
    re: /\b(?:from\s+['"](?:react|next(?:\/[^'"]*)?|node:[^'"]+)['"]|require\s*\(\s*['"](?:react|next|node:))/g,
  },
  {
    id: 'forbidden-network-or-dom',
    detail: 'src/ must be pure computation with zero network, DOM, or global browser calls',
    re: /\b(?:fetch|XMLHttpRequest|WebSocket|navigator\.sendBeacon|document\.|window\.)/g,
  },
  {
    id: 'forbidden-dynamic-eval',
    detail: 'Dynamic code execution and raw HTML sinks are prohibited',
    re: /\b(?:eval\s*\(|new\s+Function\s*\(|innerHTML|outerHTML|dangerouslySetInnerHTML)/g,
  },
  {
    id: 'forbidden-console-log',
    detail: 'Debug console output is disallowed in library src/',
    re: /\bconsole\.(?:log|debug|info|warn|error)\s*\(/g,
  },
  {
    id: 'forbidden-explicit-any',
    detail: 'Explicit any types are disallowed in strict library src/',
    re: /(?::\s*any\b|\bas\s+any\b|<any>)/g,
  },
];

const REL_SPECIFIER_RE = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
const DYNAMIC_REL_SPECIFIER_RE = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

function stripComments(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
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

function lineOfIndex(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function walkTsFiles(dir, srcRoot, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, srcRoot, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      out.push(path.relative(srcRoot, full).replace(/\\/g, '/'));
    }
  }
}

/**
 * Audit TypeScript library hygiene, ESM specifiers, dependency isolation, and acyclicity.
 * @param {string} rootDir
 */
export function auditCodeHygiene(rootDir) {
  const absRoot = path.resolve(rootDir);
  const srcDir = path.join(absRoot, 'src');
  const findings = [];

  if (!existsSync(srcDir) || !statSync(srcDir).isDirectory()) {
    return {
      ok: false,
      findings: [{ rule: 'src-missing', file: 'src', detail: `Missing src directory: ${srcDir}` }],
    };
  }

  const tsFiles = [];
  walkTsFiles(srcDir, srcDir, tsFiles);
  tsFiles.sort();

  const graph = new Map();

  for (const name of tsFiles) {
    const rel = `src/${name}`;
    const fullPath = path.join(srcDir, name);
    const fileDir = path.dirname(fullPath);
    const raw = readFileSync(fullPath, 'utf8');
    const code = stripComments(raw);
    const deps = [];

    for (const rule of FORBIDDEN_PATTERNS) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(code)) !== null) {
        findings.push({
          rule: rule.id,
          file: rel,
          detail: `Line ${lineOfIndex(code, m.index)}: ${rule.detail} (${m[0].trim()})`,
        });
      }
    }

    REL_SPECIFIER_RE.lastIndex = 0;
    let sm;
    while ((sm = REL_SPECIFIER_RE.exec(code)) !== null) {
      const spec = sm[1];
      if (!spec.endsWith('.js')) {
        findings.push({
          rule: 'missing-esm-js-extension',
          file: rel,
          detail: `Relative specifier "${spec}" must end with ".js" for NodeNext ESM compatibility`,
        });
        continue;
      }
      const targetTs = path.resolve(fileDir, `${spec.slice(0, -3)}.ts`);
      if (!existsSync(targetTs)) {
        findings.push({
          rule: 'broken-relative-import',
          file: rel,
          detail: `Relative specifier "${spec}" does not resolve to an existing .ts module`,
        });
        continue;
      }
      const depRel = path.relative(srcDir, targetTs).replace(/\\/g, '/');
      if (!depRel.startsWith('..')) {
        deps.push(depRel);
      }
    }

    DYNAMIC_REL_SPECIFIER_RE.lastIndex = 0;
    let dm;
    while ((dm = DYNAMIC_REL_SPECIFIER_RE.exec(code)) !== null) {
      const spec = dm[1];
      if (!spec.endsWith('.js')) {
        findings.push({
          rule: 'missing-esm-js-extension',
          file: rel,
          detail: `Dynamic relative import "${spec}" must end with ".js" for NodeNext ESM compatibility`,
        });
        continue;
      }
      const targetTs = path.resolve(fileDir, `${spec.slice(0, -3)}.ts`);
      if (!existsSync(targetTs)) {
        findings.push({
          rule: 'broken-relative-import',
          file: rel,
          detail: `Dynamic relative import "${spec}" does not resolve to an existing .ts module`,
        });
      }
    }

    graph.set(name, deps);
  }

  // Detect circular imports via DFS three-color marking.
  const state = new Map(); // 0/undefined=unvisited, 1=visiting, 2=visited
  const stack = [];
  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    for (const dep of graph.get(node) ?? []) {
      const depState = state.get(dep) ?? 0;
      if (depState === 1) {
        const cycle = [...stack.slice(stack.indexOf(dep)), dep].join(' -> ');
        findings.push({
          rule: 'circular-import',
          file: `src/${node}`,
          detail: `Circular module dependency detected: ${cycle}`,
        });
      } else if (depState === 0) {
        dfs(dep);
      }
    }
    stack.pop();
    state.set(node, 2);
  }
  for (const node of tsFiles) {
    if ((state.get(node) ?? 0) === 0) dfs(node);
  }

  return { ok: findings.length === 0, findings, checkedFiles: tsFiles.length };
}

function main() {
  const target = process.argv[2] ?? process.cwd();
  const result = auditCodeHygiene(target);
  if (!result.ok) {
    for (const f of result.findings) {
      console.error(`HYGIENE [${f.rule}] ${f.file} - ${f.detail}`);
    }
    process.exit(1);
  }
  console.log(`[check-code-hygiene] PASS (${result.checkedFiles} src/*.ts modules, 0 findings)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
