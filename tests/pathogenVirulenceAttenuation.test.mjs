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
const pva = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'pathogenVirulenceAttenuation.js')).href);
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

describe('v4.21.0 Architecture: <=420 LOC, 0 B FLJS, +0 B v2.2, G25-Free, Non-Clinical Guard, & +0 bin/ LOC', () => {
  it('enforces <=420 LOC, 0 B FLJS, +0 B v2.2 ceiling, pure-ES2022 zero-dep closure, 2 verified DOIs, and +0 bin/ LOC', async () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.deepEqual(pkg.exports['./pathogen-virulence-attenuation'], {
      types: './dist/pathogenVirulenceAttenuation.d.ts',
      import: './dist/pathogenVirulenceAttenuation.js',
    });
    assert.deepEqual(pkg.exports['./pathogenVirulenceAttenuation'], {
      types: './dist/pathogenVirulenceAttenuation.d.ts',
      import: './dist/pathogenVirulenceAttenuation.js',
    });

    const srcText = fs.readFileSync(path.join(REPO_ROOT, 'src', 'pathogenVirulenceAttenuation.ts'), 'utf8');
    const loc = srcText.trimEnd().split(/\r?\n/).length;
    assert.ok(loc <= 420, `src/pathogenVirulenceAttenuation.ts LOC (${loc}) > 420`);
    assert.doesNotMatch(srcText, /from\s+['"](?:node:|.*(?:datasets|citations|shard|solver|kriging))/i);
    assert.ok(fs.statSync(path.join(REPO_ROOT, 'dist', 'index.js')).size <= 1200);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js']
      .reduce((acc, f) => acc + fs.statSync(path.join(REPO_ROOT, 'dist', f)).size, 0);
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS ${v22Bytes} > 85,000 B`);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);

    const expectedDois = ['10.1126/science.adt3880', '10.1038/s41467-026-75911-y'];
    const actualDois = Object.values(pva.PATHOGEN_ATTENUATION_CITATIONS).map(c => c.doi);
    for (const d of expectedDois) {
      assert.ok(actualDois.includes(d), `Missing citation DOI ${d}`);
      assert.equal(ohgeDecode.EMBARGOED_DOI_SET.has(d.toLowerCase()), false);
    }

    assert.equal(pva.PATHOGEN_ATTENUATION_GUARD.clinicalDiagnostic, false);
    assert.equal(pva.PATHOGEN_ATTENUATION_GUARD.biosecurityOrWetLabGuidance, false);
    assert.equal(pva.PATHOGEN_ATTENUATION_GUARD.illustrativeMathematicalModelOnly, true);

    const { auditBinLocRatchet } = await import(
      pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-bin-loc-ratchet.mjs')).href
    );
    const ratchet = auditBinLocRatchet(REPO_ROOT);
    assert.equal(ratchet.ok, true);
    assert.ok(ratchet.totalLoc <= 9600);
  });
});

describe('v4.21.0 Exact Invasion Eigenvalue lambda_inv & RK4 Coupled Two-Strain SIR-D Mass Conservation', () => {
  it('computes exact invasion eigenvalue lambda_inv = beta_2 * S* - (gamma_2 + alpha_2) with exact sign boundary', () => {
    const tradeOff = {
      betaMin: 0.20, betaMax: 0.55, etaBeta: 0.35,
      alphaMin: 0.04, alphaMax: 0.42, etaAlpha: 1.50,
      gamma: 0.08,
    };
    const invPos = pva.computeInvasionEigenvalue({
      residentPlaCopyFraction: 1.0,
      invaderPlaCopyFraction: 0.25,
      tradeOff,
    });
    assertDeepFrozenNoNegZero(invPos, 'invPos');
    const expectedSStar = 1 / invPos.residentR0;
    assert.ok(Math.abs(invPos.susceptibleThresholdSStar - expectedSStar) < 1e-12);
    const expectedLambda = invPos.invaderRates.beta * expectedSStar - (invPos.invaderRates.gamma + invPos.invaderRates.alpha);
    assert.ok(Math.abs(invPos.lambdaInv - expectedLambda) < 1e-12);
    assert.ok(invPos.lambdaInv > 0, 'Attenuated pla-depleted strain must have positive lambda_inv');
    assert.equal(invPos.canInvade, true);

    // Self-invasion of resident at S* = 1 / R0_1 must have exact lambda_inv = 0
    const invZero = pva.computeInvasionEigenvalue({
      residentPlaCopyFraction: 1.0,
      invaderPlaCopyFraction: 1.0,
      tradeOff,
    });
    assert.ok(Math.abs(invZero.lambdaInv) < 1e-12);
    assert.equal(invZero.canInvade, false);

    // Reverse invasion (high-pla trying to invade depleted resident equilibrium) must have lambda_inv < 0
    const invNeg = pva.computeInvasionEigenvalue({
      residentPlaCopyFraction: 0.25,
      invaderPlaCopyFraction: 1.0,
      tradeOff,
    });
    assert.ok(invNeg.lambdaInv < 0);
    assert.equal(invNeg.canInvade, false);

    // Rejects invalid bounds fail-closed
    assert.throws(() => pva.computeInvasionEigenvalue({ residentPlaCopyFraction: 1.5, invaderPlaCopyFraction: 0.2, tradeOff }), RangeError);
    assert.throws(() => pva.computeInvasionEigenvalue({ residentPlaCopyFraction: 1.0, invaderPlaCopyFraction: 0.2, tradeOff: { ...tradeOff, betaMax: 0.1 } }), RangeError);
  });

  it('integrates coupled two-strain SIR-D ODE via bounded RK4 with mass conservation < 1e-10 and exact quasi-extinction cutoff', () => {
    const input = {
      strain1PlaCopyFraction: 1.0,
      strain2PlaCopyFraction: 0.25,
      tradeOff: { betaMin: 0.20, betaMax: 0.55, etaBeta: 0.35, alphaMin: 0.04, alphaMax: 0.42, etaAlpha: 1.50, gamma: 0.08 },
      initialI1: 0.005,
      initialI2: 0.005,
      quasiExtinctionEps: 1e-5,
      dt: 0.05,
      steps: 4000,
      recordStride: 20,
    };
    const snap = JSON.stringify(input);
    const sim = pva.simulateTwoStrainPlaOde(input);
    assert.equal(JSON.stringify(input), snap, 'Must not mutate caller input');
    assertDeepFrozenNoNegZero(sim, 'sim');

    assert.ok(sim.maxMassConservationError < 1e-10, `Mass error ${sim.maxMassConservationError} >= 1e-10`);
    const last = sim.trajectory[sim.trajectory.length - 1];
    assert.ok(Math.abs(last.s + last.i1 + last.i2 + last.r + last.d - 1.0) < 1e-10);
    assert.ok(sim.trajectory.every(p => p.s >= 0 && p.i1 >= 0 && p.i2 >= 0 && p.r >= 0 && p.d >= 0));
    assert.equal(sim.strain1Extinct, true);
    assert.equal(sim.strain2Extinct, true);
    assert.ok(sim.strain2ExtinctTime > sim.strain1ExtinctTime, 'pla-depleted strain must persist longer than acute high-pla strain');
    assert.equal(sim.dominantStrain, 'strain2_pla_depleted');

    // Rejects unstable dt, excessive steps, seed <= quasiExtinctionEps, or initial sum > 1
    assert.throws(() => pva.simulateTwoStrainPlaOde({ ...input, dt: 1.0 }), RangeError);
    assert.throws(() => pva.simulateTwoStrainPlaOde({ ...input, steps: 50000 }), RangeError);
    assert.throws(() => pva.simulateTwoStrainPlaOde({ ...input, initialI1: 1e-6, quasiExtinctionEps: 1e-5 }), RangeError);
    assert.throws(() => pva.simulateTwoStrainPlaOde({ ...input, initialI1: 0.7, initialI2: 0.5 }), RangeError);
  });
});

describe('v4.21.0 Illustrative Sensitivity Presets (LNBA Pre-Bubonic vs First & Second Pandemic pla Depletion)', () => {
  it('separates pre-bubonic LNBA baseline from First and Second Pandemic pla-depletion persistence regimes', () => {
    const lnba = pva.runAttenuationPreset('lnba_pre_bubonic');
    const first = pva.runAttenuationPreset('first_pandemic_pla_depletion');
    const second = pva.runAttenuationPreset('second_pandemic_pla_depletion');
    assertDeepFrozenNoNegZero(lnba, 'lnba');
    assertDeepFrozenNoNegZero(first, 'first');
    assertDeepFrozenNoNegZero(second, 'second');

    assert.equal(lnba.preset.illustrativeSensitivityOnly, true);
    assert.equal(lnba.preset.lineageContext, 'pre_bubonic_lnba');
    assert.equal(first.preset.lineageContext, 'first_pandemic_bubonic_pla_depletion');
    assert.equal(second.preset.lineageContext, 'second_pandemic_bubonic_pla_depletion');

    assert.ok(first.invasion.lambdaInv > 0);
    assert.ok(second.invasion.lambdaInv > 0);
    assert.ok(first.simulation.maxMassConservationError < 1e-10);
    assert.ok(second.simulation.maxMassConservationError < 1e-10);
    assert.ok(lnba.simulation.maxMassConservationError < 1e-10);
    assert.equal(first.simulation.dominantStrain, 'strain2_pla_depleted');
    assert.equal(second.simulation.dominantStrain, 'strain2_pla_depleted');
    assert.ok(lnba.invasion.lambdaInv <= 0, 'LNBA pre-bubonic regime must separate from bubonic pla-depletion invasion');

    assert.throws(() => pva.runAttenuationPreset('nonexistent_preset'), RangeError);
  });
});

describe('v4.21.0 CLI & STDIO MCP Integration (+0 bin/ LOC via src/toolRegistryV5.ts)', () => {
  it('dispatches pathogen-virulence-attenuation CLI and ohge_pathogen_virulence_attenuation MCP across all 4 modes', () => {
    const cliPath = path.join(REPO_ROOT, 'bin', 'g25-cli.mjs');
    const mcpPath = path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs');
    const runCli = args => JSON.parse(execFileSync(process.execPath, [cliPath, ...args, '--json'], { encoding: 'utf8' }));

    const infoCli = runCli(['pathogen-virulence-attenuation', '--mode', 'info']);
    assert.equal(infoCli.citations.length, 2);
    assert.equal(infoCli.guard.clinicalDiagnostic, false);

    const presetCli = runCli(['pathogen-virulence-attenuation', '--mode', 'preset', '--input-json', JSON.stringify({ presetId: 'second_pandemic_pla_depletion' })]);
    assert.ok(presetCli.invasion.lambdaInv > 0);
    assert.ok(presetCli.simulation.maxMassConservationError < 1e-10);

    assert.throws(() => execFileSync(process.execPath, [cliPath, 'pathogen-virulence-attenuation', '--mode', 'bogus', '--json'], { stdio: 'pipe' }));

    const reqs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ohge_pathogen_virulence_attenuation', arguments: { mode: 'info' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'g25_pathogen_virulence_attenuation', arguments: { mode: 'preset', presetId: 'first_pandemic_pla_depletion' } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ohge_pathogen_virulence_attenuation', arguments: { mode: 'preset', presetId: 'lnba_pre_bubonic' } } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ohge_pathogen_virulence_attenuation', arguments: { mode: 'info', extraForbidden: true } } },
    ];
    const stdout = execFileSync(process.execPath, [mcpPath], { input: reqs.map(r => JSON.stringify(r)).join('\n') + '\n', encoding: 'utf8' });
    const resps = stdout.trim().split('\n').map(l => JSON.parse(l));
    assert.equal(resps.find(r => r.id === 2).result.tools.length, EXPECTED_MCP_TOOL_COUNT);
    const parseTool = id => JSON.parse(resps.find(r => r.id === id).result.content[0].text);
    assert.equal(parseTool(3).citations.length, 2);
    assert.ok(parseTool(4).invasion.lambdaInv > 0);
    assert.ok(parseTool(5).invasion.lambdaInv <= 0);
    assert.equal(resps.find(r => r.id === 6).result.isError, true);
    assert.ok(EXPECTED_CLI_COMMAND_COUNT >= 67);
  });
});
