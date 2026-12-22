#!/usr/bin/env node
// Zero-dependency repository governance and documentation policy gate.
// Usage: node scripts/check-repo-policy.mjs [rootDir]

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_FILES = [
  'AGENTS.md',
  '.github/CODEOWNERS',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/dependabot.yml',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'README.md',
  'LICENSE',
  'NOTICE',
  'CITATION.cff',
  'docs/STATE.md',
  'docs/QUALITY_CONTRACT.md',
  '.node-version',
  '.editorconfig',
];

export const REQUIRED_DIRS = ['docs/plans', 'src', 'tests', 'scripts'];

export const FORBIDDEN_ROOT_FILES = ['LICENSE.md', 'LICENSE.txt', 'LICENCE', 'COPYING', 'yarn.lock'];

export const REQUIRED_CHECK_ALL_GATES = [
  'npm run lint',
  'npm run typecheck',
  'npm run build',
  'npm run test:coverage',
  'npm run check:policy',
  'npm run check:archaeogenetics',
  'npm run check:no-genomes',
  'npm run check:bin-loc',
  'npm run check:leaks',
];

const SKIP_DOC_DIRS = new Set(['node_modules', 'dist', '.git', '.cache', 'coverage']);

const BANNED_FILLER_WORD_RE = new RegExp(
  [
    '\\b(?:',
    'act', 'ually',
    '|obvi', 'ously',
    '|ens', 'ure|ens', 'ures|ens', 'ured|ens', 'uring',
    '|rob', 'ust',
    '|straight', 'forward',
    '|compre', 'hensive',
    '|de', 'lve|de', 'lves|de', 'lved|de', 'lving',
    '|fos', 'ter|fos', 'ters|fos', 'tered|fos', 'tering',
    '|faci', 'litate|faci', 'litates|faci', 'litated|faci', 'litating',
    '|more', 'over',
    '|further', 'more',
    '|th', 'us',
    '|he', 'nce',
    '|there', 'by',
    '|whi', 'lst',
    '|amo', 'ngst',
    '|leve', 'rage|leve', 'rages|leve', 'raged|leve', 'raging',
    '|uti', 'lize|uti', 'lizes|uti', 'lized|uti', 'lizing',
    ')\\b',
  ].join(''),
  'gi',
);

const SAFE_PUBLIC_DOC_RULES = [
  {
    id: 'unsafe-public-doc-model',
    description: 'AI model name reference in repository doc',
    re: new RegExp(
      [
        '\\b(?:',
        'Claude\\s+', 'Opus',
        '|Claude\\s+', 'Sonnet',
        '|GPT', '-5',
        '|GPT', '-6',
        '|Gemini\\s+', '4',
        ')\\b',
      ].join(''),
      'gi',
    ),
  },
  {
    id: 'unsafe-public-doc-vuln-count',
    description: 'Explicit open vulnerability count in repository doc',
    re: new RegExp(['\\b\\d+\\s+open\\s+(?:Dependabot\\s+)?', 'alerts?\\b'].join(''), 'gi'),
  },
  {
    id: 'contradictory-oss-license',
    description: 'Contradictory open-source license claim (engine is Apache-2.0 with NOTICE attribution)',
    re: new RegExp(['\\b(?:MIT\\s+', 'License|GPLv?3)\\b'].join(''), 'gi'),
  },
];

// M60 Balanced Terminology & Scientific-Truth rules (en/de/af/fr/es).
const M60_FORBIDDEN_PROSE_RULES = [
  {
    id: 'm60-sub-saharan-prose',
    description: 'Use Africa(n) or exact region instead of Sub-Saharan in user-facing text',
    re: /\bsub[-\s]?sah(?:ar[a-z\u00c0-\u017f]*|\.)/gi,
  },
  {
    id: 'm60-racial-archaic',
    description: 'Dated 19th-century or colonial anthropological term in user-facing text',
    re: /\b(?:caucasoid|mongoloid|negroid|australoid|capoid|congoloid|hamito[-\s]?semitic|nilo[-\s]?hamitic|pygm(?:y|ies|\u00e4e[a-z]*|\u00e9e?s?)|pigme[oa]s?|bushm[ae]n|buschm[\u00e4a]nn[a-z]*|boesman[a-z]*|bosquiman[oa]s?|bochiman[a-z]*|hottentot[a-z]*|kaffir[a-z]*|gyps(?:y|ies)|zigeuner[a-z]*|tsigan[a-z]*|gitan[oa]?s?|sigeuner[a-z]*|eskimo[a-z]*|esquimau[a-z]*|esquimal[a-z]*|lapps?|lappish|lapons?|lappen?|lap[o\u00f3]n[a-z]*|negrit[oa]s?|veddoid|redskin[a-z]*|squaw|half[-\s]?breed|half[-\s]?caste|pure[-\s]?blood(?:ed)?|racial\s+purity|master\s+race|subhuman)\b/gi,
  },
  {
    id: 'm60-conflated-subgroup-ui',
    description: 'Retired conflated subgroup label must not appear in user-facing presets or copy',
    re: /\b(?:Anatolian\s+Turkish\s*&\s*Cypriot|Levantine\s*&\s*Jewish\s+Diaspora)\b/g,
  },
  {
    id: 'm60-ssa-mixed-display',
    description: 'Use African-Mixed rather than SSA-Mixed in user-facing labels',
    re: /\bSSA-Mixed\b/g,
  },
];

// Files exempt from plaintext user-facing prose scan (verbatim bibliographies, inbound parsers, upstream AADR raw-key ETL mappers, and rule definitions).
const M60_EXEMPT_FILES = new Set([
  'src/citations.ts',
  'src/m64Citations.ts',
  'src/traitCitations.ts',
  'src/gedmatch.ts',
  'scripts/check-repo-policy.mjs',
  'scripts/build-rsid-explorer-shard.mjs',
  'scripts/build-aadr-v17-corpus.mjs',
  'scripts/build-extended-corpus.mjs',
  'scripts/build-m64-ohge-shards.mjs',
  'scripts/build-m73-ohge-shards.mjs',
  'scripts/audit-corpus-anomalies.mjs',
]);

function prepareM60ScanLine(relPath, rawLine) {
  if (rawLine.includes('m60-allow:')) return null;
  // Structured bibliography title/citation fields remain verbatim.
  if (/^\s*title:\s*['"]/.test(rawLine) && (/citations?/i.test(relPath) || relPath === 'src/mtdna.ts')) {
    return null;
  }
  if (relPath === 'src/ancestryEstimator.ts' && rawLine.includes("'sub saharan african'")) return null;
  if (rawLine.includes('legacy fallback alias') || rawLine.includes('legacy compat key')) return null;

  // Strip ONLY exact backward-compatible internal machine identifiers (never bypass the whole line).
  let scan = rawLine
    .replace(/\bsub_saharan_africa\w*/g, ' ')
    .replace(/\bshardSubSaharanAfrica\b/g, ' ');

  // In Markdown docs, inline code spans (`...`) documenting policy rules or internal IDs are not prose.
  if (relPath.endsWith('.md')) {
    scan = scan.replace(/`[^`]*`/g, ' ');
  }
  return scan;
}

const LONG_BASE64_PAYLOAD_RE = /[A-Za-z0-9+/=]{2000,}/;

const COMPETITOR_BRAND_RE = new RegExp(
  [
    '\\b(?:',
    '23and', 'Me',
    '|Ancestry', 'DNA',
    '|My', 'Heritage',
    '|Family', 'TreeDNA',
    '|FT', 'DNA',
    '|Living\\s?', 'DNA',
    '|GED', 'match',
    '|Eu', 'pedia',
    '|SN', 'Pedia',
    '|Nebula\\s+', 'Genomics',
    '|Illustrative\\s*', 'DNA',
    '|Vaha', 'duo',
    '|Tellme', 'Gen',
    '|24', 'Genetics',
    '|MyTrue', 'Ancestry',
    '|Prome', 'thease',
    '|Sequencing\\.com',
    ')\\b',
  ].join(''),
  'gi',
);

const COMPETITOR_BRAND_SKIP_DOCS = new Set(['CHANGELOG.md']);

export function auditCompetitorBrandPolicy(absRoot, targetRelPaths) {
  const findings = [];
  for (const rel of targetRelPaths) {
    if (COMPETITOR_BRAND_SKIP_DOCS.has(rel) || rel.startsWith('docs/plans/')) continue;
    const full = path.join(absRoot, rel);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    const rawLines = readFileSync(full, 'utf8').split(/\r?\n/);
    let inFence = false;
    let inMultilineDesc = false;
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (rel.endsWith('.md') && /^\s*```/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (line.includes('brand-allow:')) continue;
      let scan = line;
      if (rel.endsWith('.md')) {
        scan = scan.replace(/`[^`]*`/g, ' ');
      } else if (rel.startsWith('bin/')) {
        if (/\bdescription:\s*$/.test(line)) {
          inMultilineDesc = true;
          continue;
        }
        if (inMultilineDesc) {
          if (/^\s*(?:\+\s*)?['"`]/.test(line)) {
            if (!/\+\s*$/.test(line)) inMultilineDesc = false;
          } else {
            inMultilineDesc = false;
            continue;
          }
        } else if (/\bdescription:\s*['"`]/.test(line)) {
          if (/\+\s*$/.test(line)) inMultilineDesc = true;
        } else if (!/^\s*'\s+[a-z0-9-]+\s+/.test(line)) {
          continue;
        }
        // Strip leading backward-compatible CLI subcommand name column before scanning help prose.
        scan = line.replace(/^(\s*'\s+)[a-z0-9-]+(\s+)/, '$1$2');
      } else if (rel.startsWith('src/') && rel.endsWith('.ts')) {
        // Skip Base64 binary payloads (audited via decoded shard tests).
        if (line.length > 4000 && LONG_BASE64_PAYLOAD_RE.test(line)) continue;
        // Preserve machine-key TypeScript types, parser format-sniffer modules, privacy regexes, and compat exports.
        if (
          rel === 'src/parsers.ts' ||
          rel === 'src/genui/privacy.ts' ||
          /^\s*export\s+\*\s+from\s+['"]\.\/gedmatch\.js['"]/.test(line) ||
          /^\s*(?:export\s+)?type\s+(?:RawGenomeVendor|ChipProfileId)\b/.test(line) ||
          /^\s*(?:readonly\s+)?snpediaUrl\s*:/.test(line)
        ) {
          continue;
        }
        // Strip only exact machine-key vendor literal assignments/comparisons and format-sniffer .includes(...) calls
        // without skipping arbitrary comments or prose lines that happen to contain the word "vendor" (`F-04`).
        scan = scan
          .replace(/\.includes\(\s*['"](?:23andme|ancestrydna|myheritage|family\s*tree\s*dna|ftdna|living\s*dna)['"]\s*\)/gi, ' ')
          .replace(/\b(?:vendorHint|pVendorHint|rVendorHint|primaryVendor|relativeVendor|vendor|vd)\s*(?:===?|!==?|=|:)\s*['"](?:23andme|ancestrydna|myheritage_ftdna|myheritage|ftdna|livingdna)['"]/gi, ' ')
          .replace(/(?:\?|:)\s*['"](?:23andme|ancestrydna|myheritage_ftdna|myheritage|ftdna|livingdna)['"]/gi, ' ');
      } else {
        continue;
      }
      COMPETITOR_BRAND_RE.lastIndex = 0;
      let m;
      while ((m = COMPETITOR_BRAND_RE.exec(scan)) !== null) {
        findings.push({
          rule: 'competitor-brand-prose',
          file: rel,
          detail: `Line ${i + 1}: use neutral format/genetics naming instead of competitor brand "${m[0]}"`,
        });
      }
    }
  }
  return findings;
}

export function auditTerminologyPolicy(absRoot, targetRelPaths) {
  const findings = [];
  for (const rel of targetRelPaths) {
    if (M60_EXEMPT_FILES.has(rel)) continue;
    const full = path.join(absRoot, rel);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    const rawLines = readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      // Skip only Base64 binary payloads in .ts files (audited via decoded tests); never skip Markdown lines.
      if (rel.endsWith('.ts') && line.length > 4000 && LONG_BASE64_PAYLOAD_RE.test(line)) continue;
      const scan = prepareM60ScanLine(rel, line);
      if (scan === null) continue;
      for (const rule of M60_FORBIDDEN_PROSE_RULES) {
        rule.re.lastIndex = 0;
        let m;
        while ((m = rule.re.exec(scan)) !== null) {
          findings.push({
            rule: rule.id,
            file: rel,
            detail: `Line ${i + 1}: ${rule.description}: "${m[0]}"`,
          });
        }
      }
    }
  }
  return findings;
}

function normalizeRelPath(relPath) {
  return relPath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function walkMarkdownDir(dir, absRoot, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DOC_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdownDir(full, absRoot, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(normalizeRelPath(path.relative(absRoot, full)));
    }
  }
}

export function discoverMarkdownDocs(absRoot) {
  const root = path.resolve(absRoot);
  const found = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      found.push(entry.name);
    }
  }
  for (const sub of ['docs', '.github']) {
    const subDir = path.join(root, sub);
    if (existsSync(subDir) && statSync(subDir).isDirectory()) {
      walkMarkdownDir(subDir, root, found);
    }
  }
  return [...new Set(found)].sort();
}

function stripCodeAndComments(markdown) {
  const lines = markdown.split(/\r?\n/);
  const out = [];
  let inFence = false;
  let inFrontMatter = false;
  let inHtmlComment = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (i === 0 && raw.trim() === '---') {
      inFrontMatter = true;
      out.push('');
      continue;
    }
    if (inFrontMatter) {
      if (raw.trim() === '---') inFrontMatter = false;
      out.push('');
      continue;
    }
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      out.push('');
      continue;
    }
    if (inFence) {
      out.push('');
      continue;
    }
    let line = raw;
    if (inHtmlComment) {
      const endIdx = line.indexOf('-->');
      if (endIdx === -1) {
        out.push('');
        continue;
      }
      line = line.slice(endIdx + 3);
      inHtmlComment = false;
    }
    line = line.replace(/<!--[\s\S]*?-->/g, ' ');
    const openIdx = line.indexOf('<!--');
    if (openIdx !== -1) {
      line = line.slice(0, openIdx);
      inHtmlComment = true;
    }
    if (/^\s*(?:---|---+\s*)$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) {
      out.push('');
      continue;
    }
    out.push(line.replace(/`[^`]*`/g, ' '));
  }
  return out;
}

function validateDocFrontmatter(text, rel, findings) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    findings.push({
      rule: 'missing-doc-frontmatter',
      file: rel,
      detail: 'Document under docs/ must start with YAML frontmatter (---)',
    });
    return;
  }
  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) {
    findings.push({
      rule: 'missing-doc-frontmatter',
      file: rel,
      detail: 'Unclosed YAML frontmatter block',
    });
    return;
  }

  const fields = new Map();
  for (let i = 1; i < endIdx; i++) {
    const match = lines[i].match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (match) {
      fields.set(match[1].toLowerCase(), match[2].trim().replace(/^['"]|['"]$/g, ''));
    }
  }

  const requiredKeys = ['title', 'audience', 'last_reviewed', 'review_cadence_days', 'owner'];
  const missing = requiredKeys.filter(k => !fields.get(k));
  if (missing.length > 0) {
    findings.push({
      rule: 'missing-doc-frontmatter',
      file: rel,
      detail: `YAML frontmatter missing required field(s): ${missing.join(', ')}`,
    });
    return;
  }

  const reviewed = fields.get('last_reviewed') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewed)) {
    findings.push({
      rule: 'missing-doc-frontmatter',
      file: rel,
      detail: `YAML frontmatter last_reviewed must use YYYY-MM-DD format (got "${reviewed}")`,
    });
  }

  const cadence = fields.get('review_cadence_days') ?? '';
  if (!/^[1-9]\d*$/.test(cadence)) {
    findings.push({
      rule: 'missing-doc-frontmatter',
      file: rel,
      detail: `YAML frontmatter review_cadence_days must be a positive integer (got "${cadence}")`,
    });
  }
}

function validatePackageContracts(absRoot, findings) {
  const pkgPath = path.join(absRoot, 'package.json');
  if (!existsSync(pkgPath) || !statSync(pkgPath).isFile()) {
    findings.push({
      rule: 'missing-check-all-gate',
      file: 'package.json',
      detail: 'package.json is missing',
    });
    return;
  }
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    findings.push({
      rule: 'missing-check-all-gate',
      file: 'package.json',
      detail: `Invalid package.json: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  const runtimeDeps = pkg?.dependencies && typeof pkg.dependencies === 'object' ? Object.keys(pkg.dependencies) : [];
  if (runtimeDeps.length > 0) {
    findings.push({
      rule: 'non-zero-runtime-deps',
      file: 'package.json',
      detail: `Engine must remain zero-runtime-dependency (found: ${runtimeDeps.join(', ')})`,
    });
  }

  if (pkg?.license !== 'Apache-2.0') {
    findings.push({
      rule: 'invalid-package-license',
      file: 'package.json',
      detail: `package.json license must be "Apache-2.0" (got "${String(pkg?.license ?? '')}")`,
    });
  }

  const noticePath = path.join(absRoot, 'NOTICE');
  if (existsSync(noticePath) && statSync(noticePath).isFile()) {
    const noticeTxt = readFileSync(noticePath, 'utf8');
    if (!noticeTxt.includes('Cam Immesoete') || !noticeTxt.includes('immesoete.cam')) {
      findings.push({
        rule: 'invalid-notice-attribution',
        file: 'NOTICE',
        detail: 'NOTICE must credit Cam Immesoete and link to https://immesoete.cam',
      });
    }
  }

  const checkAll = typeof pkg?.scripts?.['check:all'] === 'string' ? pkg.scripts['check:all'] : '';
  for (const gate of REQUIRED_CHECK_ALL_GATES) {
    if (!checkAll.includes(gate)) {
      findings.push({
        rule: 'missing-check-all-gate',
        file: 'package.json',
        detail: `scripts["check:all"] must include "${gate}"`,
      });
    }
  }
}

export function auditRepoPolicy(rootDir) {
  const absRoot = path.resolve(rootDir);
  const findings = [];

  if (!existsSync(absRoot) || !statSync(absRoot).isDirectory()) {
    return {
      ok: false,
      findings: [{ rule: 'root-missing', file: '.', detail: `Directory does not exist: ${absRoot}` }],
    };
  }

  for (const rel of REQUIRED_FILES) {
    const full = path.join(absRoot, rel);
    if (!existsSync(full) || !statSync(full).isFile()) {
      findings.push({
        rule: 'required-file-missing',
        file: rel,
        detail: `Required governance file is missing: ${rel}`,
      });
    }
  }

  for (const rel of REQUIRED_DIRS) {
    const full = path.join(absRoot, rel);
    if (!existsSync(full) || !statSync(full).isDirectory()) {
      findings.push({
        rule: 'required-dir-missing',
        file: rel,
        detail: `Required directory is missing: ${rel}`,
      });
    }
  }

  const forbiddenRootSet = new Set(FORBIDDEN_ROOT_FILES.map(f => f.toLowerCase()));
  for (const entry of readdirSync(absRoot, { withFileTypes: true })) {
    if (forbiddenRootSet.has(entry.name.toLowerCase())) {
      findings.push({
        rule: 'forbidden-file-present',
        file: entry.name,
        detail: `Forbidden root file must not exist: ${entry.name}`,
      });
    }
  }

  validatePackageContracts(absRoot, findings);

  const discoveredDocs = discoverMarkdownDocs(absRoot);
  for (const rel of discoveredDocs) {
    const full = path.join(absRoot, rel);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    const text = readFileSync(full, 'utf8');
    const rawLines = text.split(/\r?\n/);

    if (rel.startsWith('docs/')) {
      validateDocFrontmatter(text, rel, findings);
    }

    for (let i = 0; i < rawLines.length; i++) {
      for (const rule of SAFE_PUBLIC_DOC_RULES) {
        rule.re.lastIndex = 0;
        let m;
        while ((m = rule.re.exec(rawLines[i])) !== null) {
          findings.push({
            rule: rule.id,
            file: rel,
            detail: `Line ${i + 1}: ${rule.description}: "${m[0]}"`,
          });
        }
      }
    }

    const proseLines = stripCodeAndComments(text);
    for (let i = 0; i < proseLines.length; i++) {
      const line = proseLines[i];
      if (line.includes('\u2014')) {
        findings.push({ rule: 'banned-dash', file: rel, detail: `Line ${i + 1}: em dash (U+2014) disallowed` });
      }
      if (line.includes('\u2013')) {
        findings.push({ rule: 'banned-dash', file: rel, detail: `Line ${i + 1}: en dash (U+2013) disallowed` });
      }
      if (/(?:^|\s)--(?:\s|$)/.test(line)) {
        findings.push({ rule: 'banned-dash', file: rel, detail: `Line ${i + 1}: spaced double hyphen disallowed` });
      }
      BANNED_FILLER_WORD_RE.lastIndex = 0;
      let wm;
      while ((wm = BANNED_FILLER_WORD_RE.exec(line)) !== null) {
        findings.push({
          rule: 'banned-filler-word',
          file: rel,
          detail: `Line ${i + 1}: banned filler word "${wm[0]}" disallowed`,
        });
      }
    }
  }

  // M60 balanced terminology policy scan across src/**/*.ts, scripts/*.mjs, and discovered Markdown docs.
  const m60Targets = [...discoveredDocs];
  const srcDir = path.join(absRoot, 'src');
  if (existsSync(srcDir) && statSync(srcDir).isDirectory()) {
    const walkSrcTs = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkSrcTs(full);
        } else if (entry.isFile() && entry.name.endsWith('.ts')) {
          m60Targets.push(normalizeRelPath(path.relative(absRoot, full)));
        }
      }
    };
    walkSrcTs(srcDir);
  }
  const scriptsDir = path.join(absRoot, 'scripts');
  if (existsSync(scriptsDir) && statSync(scriptsDir).isDirectory()) {
    for (const entry of readdirSync(scriptsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.mjs')) {
        m60Targets.push(`scripts/${entry.name}`);
      }
    }
  }
  const m60Findings = auditTerminologyPolicy(absRoot, m60Targets);
  findings.push(...m60Findings);

  const srcTsTargets = m60Targets.filter(rel => rel.startsWith('src/') && rel.endsWith('.ts'));
  const brandTargets = [...discoveredDocs, 'bin/g25-cli.mjs', 'bin/g25-mcp.mjs', ...srcTsTargets];
  const brandFindings = auditCompetitorBrandPolicy(absRoot, brandTargets);
  findings.push(...brandFindings);

  return { ok: findings.length === 0, findings, docsChecked: discoveredDocs.length };
}

function main() {
  const target = process.argv[2] ?? process.cwd();
  const result = auditRepoPolicy(target);
  if (!result.ok) {
    for (const f of result.findings) {
      console.error(`POLICY [${f.rule}] ${f.file} - ${f.detail}`);
    }
    process.exit(1);
  }
  console.log(`[check-repo-policy] PASS (${result.docsChecked} docs checked, 0 findings)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
