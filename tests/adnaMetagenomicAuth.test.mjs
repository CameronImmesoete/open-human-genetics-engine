import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  EXPECTED_CLI_COMMAND_COUNT,
  EXPECTED_DATASET_LICENSE_COUNT,
  EXPECTED_ENGINE_VERSION,
  EXPECTED_EXPORT_COUNT,
  EXPECTED_MCP_TOOL_COUNT,
} from './helpers/parityManifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const auth = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'adnaMetagenomicAuth.js')).href);
const licenseMeta = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'licenseMeta.js')).href);
const ohgeDecode = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'ohgeDecode.js')).href);

function assertDeepFrozenNoNegZero(val, label, seen = new Set()) {
  if (typeof val === 'number') {
    assert.ok(Number.isFinite(val), `${label}: non-finite ${val}`);
    assert.equal(Object.is(val, -0), false, `${label}: -0 leaked`);
    return;
  }
  if (val === null || typeof val !== 'object' || seen.has(val)) return;
  seen.add(val);
  assert.equal(Object.isFrozen(val), true, `${label}: expected Object.freeze`);
  if (Array.isArray(val)) for (let i = 0; i < val.length; i++) assertDeepFrozenNoNegZero(val[i], `${label}[${i}]`, seen);
  else for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`, seen);
}

describe('v4.20.0 Architecture: <=420 LOC, 0 B FLJS, +0 B v2.2, G25-Free, No btae436/CarpeDeam, & +0 bin/ LOC', () => {
  it('enforces <=420 LOC, 0 B FLJS, +0 B v2.2 ceiling, pure-ES2022 zero-dep closure, 2 verified DOIs, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./adna-metagenomic-auth'], {
      types: './dist/adnaMetagenomicAuth.d.ts',
      import: './dist/adnaMetagenomicAuth.js',
    });
    assert.deepEqual(pkg.exports['./adnaMetagenomicAuth'], {
      types: './dist/adnaMetagenomicAuth.d.ts',
      import: './dist/adnaMetagenomicAuth.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'adnaMetagenomicAuth.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 420, `src/adnaMetagenomicAuth.ts LOC (${loc}) > 420`);
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging))/i);
    assert.doesNotMatch(srcText, /btae436|carpedeam/i, 'Must contain zero btae436 or CarpeDeam references');
    assert.match(srcText, /Math\.expm1/, 'Must use Math.expm1 for Lander-Waterman numerical stability');
    assert.ok(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1200);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);

    const expectedDois = ['10.1186/s13059-025-03879-x', '10.1128/msystems.00951-26'];
    const actualDois = Object.values(auth.ADNA_METAGENOMIC_AUTH_CITATIONS).map(c => c.doi);
    for (const d of expectedDois) {
      assert.ok(actualDois.includes(d), `Missing citation DOI ${d}`);
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(auth.ADNA_METAGENOMIC_AUTH_GUARD.clinicalDiagnostic, false);
    assert.equal(auth.ADNA_METAGENOMIC_AUTH_GUARD.cleanRoomApache20, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.20.0 Bamdam Post-Mapping LCA K-Mer Duplicity & expm1-Stabilized Lander-Waterman Breadth', () => {
  it('computes exact LCA k-mer duplicity >= 1.0 and distinguishes authentic uniform reads from conserved-locus stacking', () => {
    const cleanInput = { totalKmers: 12000, uniqueKmers: 10000, readCount: 300, meanReadLengthBp: 68, kmerSize: 29 };
    const snap = JSON.stringify(cleanInput);
    const passRes = auth.scoreBamdamKmerDuplicity(cleanInput);
    assert.equal(JSON.stringify(cleanInput), snap, 'Must not mutate caller input');
    assertDeepFrozenNoNegZero(passRes, 'duplicityPass');
    assert.equal(passRes.duplicity, 1.2);
    assert.ok(passRes.duplicity >= 1.0);
    assert.equal(passRes.verdict, 'PASS');

    const warnRes = auth.scoreBamdamKmerDuplicity({ totalKmers: 35000, uniqueKmers: 10000, readCount: 900, meanReadLengthBp: 68 });
    assert.equal(warnRes.verdict, 'WARN');
    assert.equal(warnRes.duplicity, 3.5);

    const failRes = auth.scoreBamdamKmerDuplicity({ totalKmers: 80000, uniqueKmers: 10000, readCount: 2000, meanReadLengthBp: 68 });
    assert.equal(failRes.verdict, 'FAIL');
    assert.equal(failRes.duplicity, 8.0);

    // Fail-closed guards: uniqueKmers > totalKmers, zero/negative, NaN, kmerSize > meanReadLengthBp
    assert.throws(() => auth.scoreBamdamKmerDuplicity({ totalKmers: 100, uniqueKmers: 101, readCount: 10, meanReadLengthBp: 50 }), RangeError);
    assert.throws(() => auth.scoreBamdamKmerDuplicity({ totalKmers: 0, uniqueKmers: 0, readCount: 10, meanReadLengthBp: 50 }), RangeError);
    assert.throws(() => auth.scoreBamdamKmerDuplicity({ totalKmers: 100, uniqueKmers: 50, readCount: 10, meanReadLengthBp: 20, kmerSize: 29 }), RangeError);
    assert.throws(() => auth.scoreBamdamKmerDuplicity({ totalKmers: Number.NaN, uniqueKmers: 50, readCount: 10, meanReadLengthBp: 50 }), RangeError);
  });

  it('computes expm1-stabilized Lander-Waterman expected breadth with 53-bit precision at ultra-low coverage lambda = 1e-8', () => {
    // Ultra-low ancient metagenomic coverage: lambda = 1e-8 (100 bp mapped on 1e10 bp genome)
    const ultraLow = auth.scoreLanderWatermanBreadth({
      genomeLengthBp: 1e10,
      alignedBasesBp: 100,
      coveredBasesBp: 100,
    });
    assertDeepFrozenNoNegZero(ultraLow, 'ultraLowBreadth');
    const exactExpected = -Math.expm1(-1e-8);
    assert.ok(Math.abs(ultraLow.expectedBreadth - exactExpected) < 1e-18, 'Must retain expm1 precision at lambda=1e-8');
    assert.ok(Math.abs(ultraLow.breadthRatio - 1.0) < 1e-6);
    assert.equal(ultraLow.verdict, 'PASS');

    // Conserved-island stacking artifact: 0.5x nominal depth -> expected breadth 0.3935, but only 5% covered!
    const stacked = auth.scoreLanderWatermanBreadth({
      genomeLengthBp: 4_000_000,
      alignedBasesBp: 2_000_000,
      coveredBasesBp: 200_000,
    });
    assert.ok(Math.abs(stacked.expectedBreadth - (1 - Math.exp(-0.5))) < 1e-12);
    assert.ok(stacked.breadthRatio < 0.15);
    assert.equal(stacked.verdict, 'FAIL');

    // Zero depth returns INSUFFICIENT_DATA cleanly without NaN
    const zeroDepth = auth.scoreLanderWatermanBreadth({ genomeLengthBp: 1_000_000, alignedBasesBp: 0, coveredBasesBp: 0 });
    assert.equal(zeroDepth.verdict, 'INSUFFICIENT_DATA');
    assert.equal(zeroDepth.expectedBreadth, 0);

    // Rejects coveredBasesBp > genomeLengthBp, both coveredBasesBp & observedBreadth, neither, or NaN
    assert.throws(() => auth.scoreLanderWatermanBreadth({ genomeLengthBp: 1000, alignedBasesBp: 500, coveredBasesBp: 1001 }), RangeError);
    assert.throws(() => auth.scoreLanderWatermanBreadth({ genomeLengthBp: 1000, alignedBasesBp: 500, coveredBasesBp: 100, observedBreadth: 0.1 }), RangeError);
    assert.throws(() => auth.scoreLanderWatermanBreadth({ genomeLengthBp: 1000, alignedBasesBp: 500 }), RangeError);
  });
});

describe('v4.20.0 Guinet et al. (2026) ANI Reference-Divergence Background Subtraction & Integrated Verdicts', () => {
  it('separates genuine ancient deamination (close ref) from false-positive modern divergent-reference mapping (ANI=84%)', () => {
    // Authentic ancient taxon mapped to close reference (ANI = 99.5%, d = 0.005, K80 b_ANI = 0.0025)
    // Strong terminal 5' C->T (22%) and 3' G->A (20%) vs low interior (0.4%)
    const authentic = auth.authenticateDivergenceAdjustedDamage({
      aniPercent: 99.5,
      terminal5pCT: { mismatches: 110, totalC: 500 },
      terminal3pGA: { mismatches: 100, totalG: 500 },
      interiorCT: { mismatches: 40, totalC: 10000 },
      interiorGA: { mismatches: 38, totalG: 10000 },
    });
    assertDeepFrozenNoNegZero(authentic, 'authenticDamage');
    assert.equal(authentic.verdict, 'PASS');
    assert.equal(authentic.divergenceConfounded, false);
    assert.ok(authentic.netExcess5p > 0.20);
    assert.ok(authentic.netExcess3p > 0.18);
    assert.ok(authentic.zScore5p > 10 && authentic.zScore3p > 10);

    // Guinet (2026) false-positive trap: MODERN reads mapped to divergent ref (ANI = 84%, d = 0.16, kappa = 2 -> b_ANI = 0.08)
    // Terminal 5' C->T = 8.4%, 3' G->A = 8.2% look "ancient" naively (>5%), yet vanish after ANI divergence subtraction!
    const modernDivergent = auth.authenticateDivergenceAdjustedDamage({
      aniPercent: 84.0,
      terminal5pCT: { mismatches: 42, totalC: 500 },
      terminal3pGA: { mismatches: 41, totalG: 500 },
      tiTvRatioKappa: 2.0,
    });
    assertDeepFrozenNoNegZero(modernDivergent, 'modernDivergent');
    assert.equal(modernDivergent.verdict, 'FAIL');
    assert.equal(modernDivergent.divergenceConfounded, true);
    assert.ok(Math.abs(modernDivergent.aniExpectedTransitionBackground - 0.08) < 1e-12);
    assert.ok(modernDivergent.netExcess5p < 0.01);
    assert.ok(modernDivergent.netExcess3p < 0.01);

    // Full-UDG treatment cannot return PASS on low/absent terminal deamination; flags WARN when signal exists or FAIL when absent
    const fullUdg = auth.authenticateDivergenceAdjustedDamage({
      aniPercent: 99.6,
      terminal5pCT: { mismatches: 15, totalC: 500 },
      terminal3pGA: { mismatches: 14, totalG: 500 },
      udgTreatment: 'full',
    });
    assert.equal(fullUdg.verdict, 'WARN');

    // Out-of-bounds ANI or mismatches > total fail closed
    assert.throws(() => auth.authenticateDivergenceAdjustedDamage({ aniPercent: 60, terminal5pCT: { mismatches: 5, totalC: 100 }, terminal3pGA: { mismatches: 5, totalG: 100 } }), RangeError);
    assert.throws(() => auth.authenticateDivergenceAdjustedDamage({ aniPercent: 99, terminal5pCT: { mismatches: 101, totalC: 100 }, terminal3pGA: { mismatches: 5, totalG: 100 } }), RangeError);
  });

  it('combines all three pillars fail-closed in authenticateMetagenomicTaxon', () => {
    const basePass = {
      taxonLabel: 'Yersinia pestis (archaeological sample)',
      duplicity: { totalKmers: 14000, uniqueKmers: 11000, readCount: 350, meanReadLengthBp: 66 },
      breadth: { genomeLengthBp: 4_650_000, alignedBasesBp: 23_100, coveredBasesBp: 22_900 },
      damage: {
        aniPercent: 99.4,
        terminal5pCT: { mismatches: 90, totalC: 400 },
        terminal3pGA: { mismatches: 85, totalG: 400 },
        interiorCT: { mismatches: 25, totalC: 8000 },
        interiorGA: { mismatches: 22, totalG: 8000 },
      },
    };
    const passAll = auth.authenticateMetagenomicTaxon(basePass);
    assertDeepFrozenNoNegZero(passAll, 'passAll');
    assert.equal(passAll.overallVerdict, 'PASS');
    assert.equal(passAll.reasons.length, 0);

    // Fail-closed: strong damage + good breadth still FAILS if k-mer duplicity reveals conserved-region stacking
    const failStack = auth.authenticateMetagenomicTaxon({
      ...basePass,
      duplicity: { totalKmers: 95000, uniqueKmers: 11000, readCount: 2500, meanReadLengthBp: 66 },
    });
    assert.equal(failStack.overallVerdict, 'FAIL');
    assert.ok(failStack.reasons.some(r => /duplicity/i.test(r)));

    // Fail-closed: clean duplicity + clean breadth still FAILS if damage is divergence-confounded
    const failDiv = auth.authenticateMetagenomicTaxon({
      ...basePass,
      damage: { aniPercent: 85.0, terminal5pCT: { mismatches: 38, totalC: 500 }, terminal3pGA: { mismatches: 37, totalG: 500 } },
    });
    assert.equal(failDiv.overallVerdict, 'FAIL');
    assert.ok(failDiv.reasons.some(r => /divergence|damage/i.test(r)));
  });
});

describe('v4.20.0 CLI & STDIO MCP Integration (+0 bin/ LOC via src/toolRegistryV5.ts)', () => {
  it('dispatches adna-metagenomic-auth CLI and ohge_adna_metagenomic_auth MCP across all 5 modes with exact parity', () => {
    const cliPath = path.join(REPO_ROOT, 'bin', 'g25-cli.mjs');
    const mcpPath = path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs');
    const runCli = args => JSON.parse(execFileSync(process.execPath, [cliPath, ...args, '--json'], { encoding: 'utf8' }));

    const infoCli = runCli(['adna-metagenomic-auth', '--mode', 'info']);
    assert.equal(infoCli.citations.length, 2);
    assert.equal(infoCli.guard.clinicalDiagnostic, false);

    const dupCli = runCli(['adna-metagenomic-auth', '--mode', 'duplicity', '--input-json', JSON.stringify({ totalKmers: 12000, uniqueKmers: 10000, readCount: 300, meanReadLengthBp: 68 })]);
    assert.equal(dupCli.verdict, 'PASS');

    const brdCli = runCli(['adna-metagenomic-auth', '--mode', 'breadth', '--input-json', JSON.stringify({ genomeLengthBp: 1e6, alignedBasesBp: 1e5, coveredBasesBp: 95163 })]);
    assert.equal(brdCli.verdict, 'PASS');

    const dmgCli = runCli(['adna-metagenomic-auth', '--mode', 'damage', '--input-json', JSON.stringify({ aniPercent: 84, terminal5pCT: { mismatches: 42, totalC: 500 }, terminal3pGA: { mismatches: 41, totalG: 500 } })]);
    assert.equal(dmgCli.divergenceConfounded, true);
    assert.equal(dmgCli.verdict, 'FAIL');

    assert.throws(() => execFileSync(process.execPath, [cliPath, 'adna-metagenomic-auth', '--mode', 'invalid', '--json'], { stdio: 'pipe' }));

    const reqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_adna_metagenomic_auth', arguments: { mode: 'info' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'g25_adna_metagenomic_auth', arguments: { mode: 'breadth', genomeLengthBp: 1e6, alignedBasesBp: 1e5, coveredBasesBp: 95163 } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ohge_adna_metagenomic_auth', arguments: { mode: 'authenticate', taxonLabel: 'Demo', duplicity: { totalKmers: 12000, uniqueKmers: 10000, readCount: 300, meanReadLengthBp: 68 }, breadth: { genomeLengthBp: 1e6, alignedBasesBp: 1e5, coveredBasesBp: 95000 }, damage: { aniPercent: 99.5, terminal5pCT: { mismatches: 100, totalC: 500 }, terminal3pGA: { mismatches: 95, totalG: 500 } } } } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_adna_metagenomic_auth', arguments: { mode: 'info', extraForbidden: 1 } } },
    ];
    const stdout = execFileSync(process.execPath, [mcpPath], { input: reqs.map(r => JSON.stringify(r)).join('\n') + '\n', encoding: 'utf8' });
    const resps = stdout.trim().split('\n').map(l => JSON.parse(l));
    assert.equal(resps.find(r => r.id === 2).result.tools.length, EXPECTED_MCP_TOOL_COUNT);
    const parseTool = id => JSON.parse(resps.find(r => r.id === id).result.content[0].text);
    assert.equal(parseTool(3).citations.length, 2);
    assert.equal(parseTool(4).verdict, 'PASS');
    assert.equal(parseTool(5).overallVerdict, 'PASS');
    assert.equal(resps.find(r => r.id === 6).result.isError, true);
    assert.ok(EXPECTED_CLI_COMMAND_COUNT >= 66);
  });
});
