/** Modular v3.3.0 CLI sub-router for the 2 strictly lazy G25-free Studio 23 frontier modules. */
import { jsonFlag, numFlag } from './v320-cli.mjs';

export const V330_COMMAND_NAMES = Object.freeze(['structured-coalescent-iicr', 'adna-capture-bias', 'adna-pmd-authentication']);
export const V330_COMMAND_FLAGS = Object.freeze({
  'structured-coalescent-iicr': new Set(['mode', 'ne-post', 'ne-a', 'ne-b', 'ne-anc', 't1', 't2', 'gamma', 'm-ab', 'm-ba', 'gen-years', 'time', 'input-json']),
  'adna-capture-bias': new Set(['mode', 'pa', 'pb', 'pc', 'pd', 'delta-a', 'delta-b', 'delta-c', 'delta-d', 'se', 'scheme', 'hop-rate', 'target-endog', 'lane-endog', 'libraries', 'complexity', 'reads', 'threshold', 'target-loci', 'input-json']),
  'adna-pmd-authentication': new Set(['mode', 'treatment', 'sex', 'frag-len', 'seq-err', 'discordant', 'total', 'q-alt', 'threshold', 'input-json']),
});
export const V330_HELP_LINES = Object.freeze([
  '  structured-coalescent-iicr        Lazy Cousins 2025 cobraa 3-epoch 4-state CTMC, exact IICR(t), & O(K) SMC-prime LRT (--mode ctmc|iicr|lrt ...)',
  '  adna-capture-bias                 Lazy clean-room aDNA capture Delta f4 linear/quadratic skew, cross-panel VIF, UDI hopping, & LW yield (--mode skew|vif|hopping|yield|panels ...)',
  '  adna-pmd-authentication           Lazy Briggs 2007 4-param PMD MLE, Skoglund 2014 PMDS scorer, & X/mtDNA contamination MLE (--mode briggs|pmds|contamination|authenticate ...)',
]);

async function runV330Command(command, f, CliError) {
  const n = (k, d) => numFlag(f[k], d, k, CliError);
  const j = k => jsonFlag(f[k], k, CliError);
  const mode = f.mode;
  if (command === 'structured-coalescent-iicr') {
    const m = await import('../dist/structuredCoalescentIicr.js');
    const md = mode ?? 'ctmc';
    const demo = () => ({ nePostAdmixture: n('ne-post', 15000), nePopA: n('ne-a', 15000), nePopB: n('ne-b', 10000), neAncestral: n('ne-anc', 15000), admixtureTimeT1: n('t1', 10345), divergenceTimeT2: n('t2', 51724), admixtureFractionGamma: n('gamma', 0.2), migrationRateAtoB: n('m-ab', 0), migrationRateBtoA: n('m-ba', 0), generationTimeYears: n('gen-years', 29) });
    if (md === 'ctmc') { const d = m.evaluateCobraaCtmc(f['input-json'] !== undefined ? j('input-json') : demo()); return { data: d, text: `cobraa CTMC: peak IICR=${Math.round(d.peakIicrNe)}, E[TMRCA]=${Math.round(d.expectedTmrcaGenerations)} gen` }; }
    if (md === 'iicr') { const d = m.evaluateCobraaIicrAt(f['input-json'] !== undefined ? j('input-json') : demo(), n('time', 25000)); return { data: d, text: `IICR(t=${d.timeGenerations} gen)=${d.iicrNe.toFixed(1)} (epoch ${d.epoch})` }; }
    if (md === 'lrt') { const d = m.evaluateSmcPrimeStructuredLrt(j('input-json')); return { data: d, text: `SMC-prime LRT=${d.lrtStatistic.toFixed(4)}, df=${d.degreesOfFreedom}, p=${d.pValue.toFixed(4)}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'adna-capture-bias') {
    const m = await import('../dist/adnaCaptureBias.js');
    const md = mode ?? 'skew';
    if (md === 'skew') { const d = m.decomposeCaptureF4Skew(f['input-json'] !== undefined ? j('input-json') : { pA: n('pa', 0.5), pB: n('pb', 0.5), pC: n('pc', 0.5), pD: n('pd', 0.5), deltaA: n('delta-a', 0.05), deltaB: n('delta-b', 0), deltaC: n('delta-c', 0.05), deltaD: n('delta-d', 0), ...(f.se !== undefined ? { standardError: n('se') } : {}) }); return { data: d, text: `Capture Delta f4=${d.deltaF4.toFixed(6)} (lin=${d.linearTerm.toFixed(6)}, quad=${d.quadraticTerm.toFixed(6)})` }; }
    if (md === 'vif') { const d = m.computeCrossPanelPoolingVif(j('input-json')); return { data: d, text: `Cross-panel VIF=${d.combinedVif.toFixed(4)} (${d.poolingAdvisory})` }; }
    if (md === 'hopping') { const d = m.evaluateIndexHoppingAdvisory(f['input-json'] !== undefined ? j('input-json') : { indexingScheme: f.scheme ?? 'unique_dual_udi', perReadHopRate: n('hop-rate', 0.01), targetEndogenousFraction: n('target-endog', 0.01), laneMeanEndogenousFraction: n('lane-endog', 0.2), multiplexedLibrariesM: n('libraries', 24) }); return { data: d, text: `Index-hopping (${d.indexingScheme}): contam=${(d.effectiveEndogenousContamination * 100).toFixed(4)}% (${d.riskLevel})` }; }
    if (md === 'yield') { const d = m.evaluateLanderWatermanYield(f['input-json'] !== undefined ? j('input-json') : { libraryComplexityMolecules: n('complexity', 1_000_000), sequencedTargetReads: n('reads', 500_000), marginalYieldThreshold: n('threshold', 0.1), ...(f['target-loci'] !== undefined ? { targetLociCount: n('target-loci') } : {}) }); return { data: d, text: `Lander-Waterman: unique=${Math.round(d.expectedUniqueMolecules)}, dU/dR=${d.marginalYieldDerivative.toFixed(4)}` }; }
    if (md === 'panels') { const d = { constants: m.ADNA_CAPTURE_BIAS_CONSTANTS, panels: m.CAPTURE_PANEL_DESCRIPTORS, guard: m.ADNA_CAPTURE_BIAS_GUARD }; return { data: d, text: `Capture panels: ${d.panels.length}` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  if (command === 'adna-pmd-authentication') {
    const m = await import('../dist/adnaPmdAuthentication.js');
    const md = mode ?? 'authenticate';
    const thr = f.threshold !== undefined ? { pmdsThreshold: n('threshold') } : {};
    const demo = () => ({ fivePrimeCt: [{ pos: 1, mismatches: 310, total: 1000 }, { pos: 2, mismatches: 205, total: 1000 }, { pos: 3, mismatches: 138, total: 1000 }, { pos: 10, mismatches: 23, total: 1000 }, { pos: 20, mismatches: 16, total: 1000 }], threePrimeGa: [{ pos: 1, mismatches: 305, total: 1000 }, { pos: 2, mismatches: 202, total: 1000 }, { pos: 10, mismatches: 19, total: 1000 }], fragmentLength: n('frag-len', 60), seqError: n('seq-err', 0.001) });
    if (md === 'briggs') { const d = m.fitBriggsDeaminationModel(f['input-json'] !== undefined ? j('input-json') : demo()); return { data: d, text: `Briggs MLE: deltaS=${d.parameters.deltaS.toFixed(4)}, diag=${d.libraryDiagnostic}` }; }
    if (md === 'pmds') { const p = j('input-json'); if (!p || typeof p !== 'object' || Array.isArray(p) || !p.options || typeof p.options !== 'object' || Array.isArray(p.options)) throw new CliError('pmds --input-json must be an object with reads and options', 'INVALID_ARGUMENT'); const d = m.scoreReadsPmdsBatch(p.reads, { ...p.options, ...thr }); return { data: d, text: `PMDS: ${d.passingReadCount}/${d.readCount} >= ${d.pmdsThreshold}` }; }
    if (md === 'contamination') { if (f.sex !== undefined && f.sex !== 'male' && f.sex !== 'female' && f.sex !== 'unknown') throw new CliError(`Invalid sex "${f.sex}"`, 'INVALID_ARGUMENT'); const d = m.estimateDiscordanceContamination(f['input-json'] !== undefined ? j('input-json') : { discordantReads: n('discordant', 5), totalReads: n('total', 1000), seqError: n('seq-err', 0.001), expectedDiscordantFreq: n('q-alt', 1.0) }, f.sex !== 'female'); return { data: d, text: `Contam MLE=${(d.mle * 100).toFixed(3)}% (${d.status})` }; }
    if (md === 'authenticate') { const raw = f['input-json'] !== undefined ? j('input-json') : { libraryTreatment: f.treatment ?? 'non_udg', sex: f.sex ?? 'male', briggsInput: demo(), xChrContamination: { discordantReads: n('discordant', 4), totalReads: n('total', 1000) } }; if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CliError('authenticate --input-json must be an object', 'INVALID_ARGUMENT'); const d = m.authenticateAncientSample({ ...raw, ...thr }); return { data: d, text: `aDNA Auth: ${d.verdict} (${d.reasons[0]})` }; }
    throw new CliError(`Invalid mode "${md}" for ${command}`, 'INVALID_ARGUMENT');
  }
  throw new CliError(`Unknown v3.3.0 command "${command}"`, 'UNKNOWN_COMMAND');
}

export async function dispatchV330Cli(command, flags, CliError) {
  try { return await runV330Command(command, flags, CliError); } catch (err) {
    if (err instanceof CliError) throw err;
    if (err instanceof RangeError || err instanceof TypeError) throw new CliError(err.message, 'INVALID_ARGUMENT');
    throw err;
  }
}
