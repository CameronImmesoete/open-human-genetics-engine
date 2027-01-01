/**
 * Focused regression suite for v4.11.1 pure-TS `src/agent/` sub-router extraction
 * and centralized `tests/helpers/parityManifest.mjs`.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  EXPECTED_CLI_COMMAND_COUNT,
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
  EXPECTED_M89_CORPUS_VERSION,
  EXPECTED_MCP_TOOL_COUNT,
  NON_PRIOR59_DIST_FILE_SET,
  assertEnginePackageParity,
} from './helpers/parityManifest.mjs';

import * as g25 from '../dist/index.js';
import * as licenseMeta from '../dist/licenseMeta.js';
import * as m89Manifest from '../dist/m89Manifest.js';
import * as sharedEnums from '../dist/agent/sharedEnums.js';
import * as cliRegistry from '../dist/agent/cliRegistry.js';
import * as cliFrontier from '../dist/agent/cliFrontierRouter.js';
import * as mcpCoreSchemas from '../dist/agent/mcpCoreToolSchemas.js';
import * as mcpFrontier from '../dist/agent/mcpFrontierRouter.js';
import { CLI_VERSION, runCli } from '../bin/g25-cli.mjs';
import { MCP_TOOLS, SERVER_INFO } from '../bin/g25-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SRC_AGENT_DIR = path.join(REPO_ROOT, 'src', 'agent');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

class TestCliError extends Error {
  constructor(message, code = 'INVALID_ARGUMENT', details = undefined) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.details = details;
  }
}

describe('v4.11.1 Pure-TS src/agent/ Extraction, bin/ LOC Reclamation, and Centralized Parity Manifest', () => {
  it('enforces zero Node built-ins in src/agent/, 0 B eager root FLJS, and >= 2,000 LOC reclaimed in bin/', async () => {
    const agentFiles = readdirSync(SRC_AGENT_DIR).filter(f => f.endsWith('.ts')).sort();
    assert.deepEqual(agentFiles, [
      'cliFrontierRouter.ts',
      'cliRegistry.ts',
      'mcpCoreToolSchemas.ts',
      'mcpFrontierRouter.ts',
      'sharedEnums.ts',
    ]);

    for (const file of agentFiles) {
      const raw = readFileSync(path.join(SRC_AGENT_DIR, file), 'utf8');
      assert.doesNotMatch(raw, /\bfrom\s+['"]node:/, `src/agent/${file} must not import node:*`);
      assert.doesNotMatch(raw, /\bBuffer\./, `src/agent/${file} must not depend on Node Buffer`);
      const distJs = path.join(DIST_DIR, 'agent', file.replace(/\.ts$/, '.js'));
      assert.ok(existsSync(distJs), `Missing compiled dist/agent/${file.replace(/\.ts$/, '.js')}`);
    }

    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('agent/'), false, 'dist/index.js must not eagerly import dist/agent/*');
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500, 'dist/index.js must stay <= 1500 B');

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true, `bin/ LOC ratchet failed: ${JSON.stringify(ratchet.findings)}`);
    assert.ok(ratchet.totalLoc <= 9600, `Expected bin/ totalLoc <= 9600 after extraction, got ${ratchet.totalLoc}`);
    assert.ok(ratchet.counts['bin/g25-mcp.mjs'] <= 4100, `bin/g25-mcp.mjs should be <= 4100 LOC`);
    assert.ok(ratchet.counts['bin/g25-cli.mjs'] <= 4500, `bin/g25-cli.mjs should be <= 4500 LOC`);
  });

  it('matches centralized parityManifest across package.json, CITATION.cff, manifests, CLI, MCP, and prior59', async () => {
    assertEnginePackageParity(pkg, g25.G25_ENGINE_MANIFEST);
    assert.equal(CLI_VERSION, EXPECTED_ENGINE_VERSION);
    assert.equal(SERVER_INFO.version, EXPECTED_ENGINE_VERSION);
    assert.equal(m89Manifest.M89_SHARD_MANIFEST.version, EXPECTED_M89_CORPUS_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);

    const cff = readFileSync(path.join(REPO_ROOT, 'CITATION.cff'), 'utf8');
    assert.ok(cff.includes(`version: ${EXPECTED_ENGINE_VERSION}`), 'CITATION.cff version parity mismatch');

    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(help.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);

    const prior59 = readdirSync(DIST_DIR).filter(f => f.endsWith('.js') && !NON_PRIOR59_DIST_FILE_SET.has(f));
    assert.equal(prior59.length, 59);
  });

  it('computes exact UTF-8 byte lengths including 2/3/4-byte code points and lone surrogates', () => {
    for (const sample of ['', 'abc', 'caf\u00e9', 'Zlat\u00fd k\u016f\u0148', '\u{1F9EC}DNA', '\uD800x', '\uDC00']) {
      assert.equal(
        sharedEnums.utf8ByteLength(sample),
        Buffer.byteLength(sample, 'utf8'),
        `UTF-8 byte length mismatch for ${JSON.stringify(sample)}`,
      );
    }
  });

  it('enforces fail-closed CLI argv parsing, flag allowlists, and MCP prototype/depth/null/cap guards', async () => {
    const allFlags = cliRegistry.buildAllKnownFlags({
      ...cliRegistry.CORE_COMMAND_ALLOWED_FLAGS,
      ...cliFrontier.FRONTIER_CLI_COMMAND_FLAGS,
    });
    const parsed = cliRegistry.parseCliArgv(['closest', '--target=mod_english', '--extended=true', '--limit', '5'], allFlags, TestCliError);
    assert.equal(parsed.command, 'closest');
    assert.equal(parsed.flags.target, 'mod_english');
    assert.equal(parsed.flags.extended, true);
    assert.equal(parsed.flags.limit, '5');

    assert.throws(
      () => cliRegistry.parseCliArgv(['closest', '--not-a-flag'], allFlags, TestCliError),
      err => err instanceof TestCliError && err.code === 'UNKNOWN_FLAG',
    );
    assert.throws(
      () => cliRegistry.parseCliArgv(['closest', '--extended=maybe'], allFlags, TestCliError),
      err => err instanceof TestCliError && err.code === 'INVALID_BOOLEAN',
    );
    assert.throws(
      () => cliRegistry.parseCliArgv(['closest', '--limit'], allFlags, TestCliError),
      err => err instanceof TestCliError && err.code === 'MISSING_FLAG_VALUE',
    );
    assert.throws(
      () => cliRegistry.parseCliArgv(['closest', '-x'], allFlags, TestCliError),
      err => err instanceof TestCliError && err.code === 'UNKNOWN_FLAG',
    );
    assert.throws(
      () => cliFrontier.jsonFlag('{"__proto__":{"polluted":true}}', 'input-json', TestCliError),
      err => err instanceof TestCliError && /Forbidden key/.test(err.message),
    );
    assert.throws(
      () => mcpFrontier.assertSafeMcpArgs(JSON.parse('{"__proto__":1}'), 'arguments', 'ohge_test'),
      /Forbidden key/,
    );
    assert.throws(
      () => mcpFrontier.assertSafeMcpArgs({ nested: null }, 'arguments', 'ohge_test'),
      /Null value/,
    );
    assert.throws(
      () => mcpFrontier.validateInlineGenotypes({ rs123: 'TOOLONG' }),
      /Invalid genotype value/,
    );
    assert.equal(mcpFrontier.isFrontierMcpTool('ohge_adna_pmd_authentication'), true);
    assert.equal(mcpFrontier.isFrontierMcpTool('g25_catalog'), false);

    const coreTools = mcpCoreSchemas.buildCoreMcpTools({
      fmtTotalCohorts: '11,887',
      fmtTotalIndivs: '69,619',
      fmtTotalModern: '4,483',
      presetIds: ['european_iron_age'],
      traitMapIds: ['lactase_persistence'],
      genuiSourceList: ['admixture'],
      genuiFormatList: ['json'],
      genuiThemeList: ['navy-gold-light'],
    });
    assert.equal(coreTools.length + mcpFrontier.FRONTIER_MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);

    await assert.rejects(
      () => mcpFrontier.executeFrontierMcpTool('ohge_nonexistent_tool', { mode: 'x' }),
      /Unknown frontier MCP tool/,
    );
    await assert.rejects(
      () => cliFrontier.dispatchFrontierCli('nonexistent-frontier-cmd', {}, TestCliError),
      err => err instanceof TestCliError && err.code === 'UNKNOWN_COMMAND',
    );
  });
});
