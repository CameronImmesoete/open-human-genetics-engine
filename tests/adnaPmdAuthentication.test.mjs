/**
 * v4.8.5 Ancient DNA Post-Mortem Deamination (PMD) Authentication & Contamination Suite
 * (`m94-s24-gen-adna-pmd-authentication`, `./adna-pmd-authentication`):
 *   1. 0 B eager root FLJS, <= 450 LOC cap, 180 exports, G25-free closure, zero-preprint DOIs
 *   2. Briggs et al. (2007, PNAS) 4-parameter MLE recovery, UDG diagnostics, & boundary guards
 *   3. Skoglund et al. (2014, PNAS) per-read PMDS LLR analytical parity & batch stats
 *   4. Male X-chr (Rasmussen 2011 / ANGSD) & mtDNA (Renaud 2015) contamination MLE + 95% Wilson/profile CIs
 *   5. Fail-closed authenticateAncientSample verdicts (male/female, non-UDG/UDG-half/UDG-full)
 *   6. CLI `adna-pmd-authentication` (59 commands) & MCP `ohge_adna_pmd_authentication` / `g25_*` alias (53 tools)
 */

import assert from 'node:assert/strict';
import { EXPECTED_CLI_COMMAND_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as g25 from '../dist/index.js';
import * as pmd from '../dist/adnaPmdAuthentication.js';
import * as ohgeDecode from '../dist/ohgeDecode.js';
import * as provenance from '../dist/provenance.js';
import { runCli } from '../bin/g25-cli.mjs';
import { MCP_TOOLS, handleMcpMessage } from '../bin/g25-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const PREPRINT_DOI_RE = /^10\.(?:1101|21203|31219|31234|48550)\//i;

/** Independent closed-form Briggs et al. (2007) oracle (non-circular against dist/adnaPmdAuthentication.js). */
function refBriggsRate(z, end, p, L) {
  const pSs = 0.5 * ((1 - p.lambda) ** (z - 1));
  const dsTerm = end === '5p' ? (1 - p.nu) ** (z - 1) : 1 - ((1 - p.nu) ** (L - z));
  return Math.min(1, Math.max(0, pSs * p.deltaS + (1 - pSs) * dsTerm * p.deltaD));
}

function collectTransitiveJsDeps(entryAbs, visited = new Set()) {
  if (visited.has(entryAbs) || !existsSync(entryAbs)) return visited;
  visited.add(entryAbs);
  const src = readFileSync(entryAbs, 'utf8');
  const re = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+\.js)['"]|\bimport\s*\(\s*['"](\.[^'"]+\.js)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    collectTransitiveJsDeps(path.resolve(path.dirname(entryAbs), m[1] || m[2]), visited);
  }
  return visited;
}

function assertDeepFrozenNoNegZero(val, label) {
  if (typeof val === 'number') {
    assert.ok(!Object.is(val, -0), `${label} contains -0`);
    return;
  }
  if (val === null || typeof val !== 'object') return;
  assert.ok(Object.isFrozen(val), `${label} must be frozen`);
  if (Array.isArray(val)) {
    val.forEach((v, i) => assertDeepFrozenNoNegZero(v, `${label}[${i}]`));
  } else {
    for (const [k, v] of Object.entries(val)) assertDeepFrozenNoNegZero(v, `${label}.${k}`);
  }
}

describe('v4.8.5 Architecture: 0 B Eager Root FLJS, <=450 LOC, 180 Exports, G25-Free Closure, & Verified DOIs', () => {
  it('exports ./adna-pmd-authentication lazily at 0 B FLJS with zero G25/shard deps and verified non-preprint DOIs', () => {
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    assert.equal(pkg.exports['./adna-pmd-authentication'].import, './dist/adnaPmdAuthentication.js');
    assert.equal(pkg.exports['./adna-pmd-authentication'].types, './dist/adnaPmdAuthentication.d.ts');
    assert.equal(pkg.exports['./adnaPmdAuthentication'].import, './dist/adnaPmdAuthentication.js');
    assert.equal(pkg.exports['./adnaPmdAuthentication'].types, './dist/adnaPmdAuthentication.d.ts');
    assert.ok(existsSync(path.join(DIST_DIR, 'adnaPmdAuthentication.d.ts')));
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const rootSrc = readFileSync(path.join(SRC_DIR, 'index.ts'), 'utf8');
    assert.ok(!rootSrc.includes('adnaPmdAuthentication'), 'src/index.ts must not eagerly import adnaPmdAuthentication');

    const modSrc = readFileSync(path.join(SRC_DIR, 'adnaPmdAuthentication.ts'), 'utf8');
    const loc = modSrc.split(/\r?\n/).length;
    assert.ok(loc <= 450, `src/adnaPmdAuthentication.ts LOC (${loc}) > 450`);
    assert.doesNotMatch(modSrc, /\bfrom\s+['"]node:/);
    assert.doesNotMatch(modSrc, /\b(?:eval|new\s+Function)\b/);

    const deps = collectTransitiveJsDeps(path.join(DIST_DIR, 'adnaPmdAuthentication.js'));
    const forbidden = new Set(['datasets.js', 'extendedCorpus.js', 'corpusShards.js']);
    for (const dep of deps) {
      const bn = path.basename(dep);
      assert.ok(!forbidden.has(bn) && !bn.startsWith('shard'), `G25-free violation: reached ${bn}`);
    }

    assert.equal(pmd.ADNA_PMD_AUTH_GUARD.policyNoticeId, 'NON_CLINICAL_FDA_POLICY_NOTICE');
    assert.equal(pmd.ADNA_PMD_AUTH_GUARD.clinicalDiagnostic, false);
    assert.equal(pmd.ADNA_PMD_AUTH_GUARD.noG25Fabrication, true);
    const citList = Object.values(pmd.ADNA_PMD_AUTH_CITATIONS);
    assert.equal(citList.length, 5);
    for (const c of citList) {
      assert.ok(c.doi && !PREPRINT_DOI_RE.test(c.doi), `Preprint DOI forbidden: ${c.doi}`);
      assert.ok(!ohgeDecode.EMBARGOED_DOI_SET.has(c.doi.toLowerCase()), `Embargoed DOI forbidden: ${c.doi}`);
    }
  });
});

describe('v4.8.5 Briggs (2007) 4-Parameter MLE & Skoglund (2014) PMDS Analytical Parity', () => {
  it('recovers exact synthetic Briggs (2007) parameters across standard and long-overhang regimes using an independent oracle', () => {
    const L = 60;
    const eps = 0.001;
    const positions = [1, 2, 3, 4, 5, 7, 10, 15, 25];
    const mkRow = (pos, end, truth, n = 50_000) => {
      const d = refBriggsRate(pos, end, truth, L);
      assert.ok(Math.abs(pmd.briggsDeaminationRate(pos, end, truth, L) - d) < 1e-15);
      const pObs = d * (1 - eps) + (1 - d) * eps;
      return { pos, mismatches: Math.round(pObs * n), total: n };
    };

    for (const truth of [
      { deltaS: 0.60, deltaD: 0.02, lambda: 0.35, nu: 0.02 },
      { deltaS: 0.65, deltaD: 0.025, lambda: 0.10, nu: 0.03 },
      { deltaS: 0.90, deltaD: 0.02, lambda: 0.10, nu: 0.02 },
      { deltaS: 0.55, deltaD: 0.02, lambda: 0.05, nu: 0.02 },
    ]) {
      const fit = pmd.fitBriggsDeaminationModel({
        fivePrimeCt: positions.map(z => mkRow(z, '5p', truth)),
        threePrimeGa: positions.map(z => mkRow(z, '3p', truth)),
        fragmentLength: L,
        seqError: eps,
      });
      assertDeepFrozenNoNegZero(fit, 'briggsFit');
      assert.ok(Math.abs(fit.parameters.deltaS - truth.deltaS) < 0.02, `lam=${truth.lambda} deltaS=${fit.parameters.deltaS}`);
      assert.ok(Math.abs(fit.parameters.deltaD - truth.deltaD) < 0.005, `lam=${truth.lambda} deltaD=${fit.parameters.deltaD}`);
      assert.ok(Math.abs(fit.parameters.lambda - truth.lambda) < 0.02, `lam=${truth.lambda} got=${fit.parameters.lambda}`);
      assert.ok(Math.abs(fit.parameters.nu - truth.nu) < 0.015, `lam=${truth.lambda} nu=${fit.parameters.nu}`);
      assert.ok(fit.fitRmse < 0.001, `fitRmse=${fit.fitRmse}`);
      assert.ok(fit.lrtStatistic > 1000);
      assert.equal(fit.libraryDiagnostic, 'non_udg');
    }

    // UDG-half profile: strong decay at pos 2 relative to pos 1
    const udgHalf = pmd.fitBriggsDeaminationModel({
      fivePrimeCt: [
        { pos: 1, mismatches: 90, total: 1000 },
        { pos: 2, mismatches: 12, total: 1000 },
        { pos: 3, mismatches: 3, total: 1000 },
        { pos: 10, mismatches: 2, total: 1000 },
      ],
      fragmentLength: 60,
      seqError: 0.001,
    });
    assert.equal(udgHalf.libraryDiagnostic, 'udg_half');

    // Modern / undamaged profile snaps cleanly to zero-damage null
    const modern = pmd.fitBriggsDeaminationModel({
      fivePrimeCt: [
        { pos: 1, mismatches: 1, total: 1000 },
        { pos: 2, mismatches: 1, total: 1000 },
        { pos: 10, mismatches: 1, total: 1000 },
      ],
      fragmentLength: 60,
      seqError: 0.001,
    });
    assert.equal(modern.parameters.deltaS, 0);
    assert.equal(modern.parameters.deltaD, 0);
    assert.equal(modern.lrtStatistic, 0);
    assert.equal(modern.libraryDiagnostic, 'udg_full_or_modern');

    // Conservation & invalid end rejection
    assert.equal(pmd.briggsDeaminationRate(1, '5p', { deltaS: 0, deltaD: 0, lambda: 0.35, nu: 0.2 }, 60), 0);
    assert.equal(pmd.briggsDeaminationRate(10, '3p', { deltaS: 0, deltaD: 0, lambda: 0.35, nu: 0.2 }, 60), 0);
    assert.throws(() => pmd.briggsDeaminationRate(1, 'both', { deltaS: 0.5, deltaD: 0.01, lambda: 0.3, nu: 0.01 }, 60), RangeError);

    // Fail-closed validation (empty, overflow, duplicate, non-object/array)
    assert.throws(() => pmd.fitBriggsDeaminationModel({ fivePrimeCt: [] }), RangeError);
    assert.throws(() => pmd.fitBriggsDeaminationModel([]), TypeError);
    assert.throws(() => pmd.fitBriggsDeaminationModel({ fivePrimeCt: [{ pos: 1, mismatches: 10, total: 5 }] }), RangeError);
    assert.throws(() => pmd.fitBriggsDeaminationModel({ fivePrimeCt: [{ pos: 1, mismatches: 1, total: 10 }, { pos: 1, mismatches: 2, total: 10 }] }), RangeError);
  });

  it('matches analytical Skoglund (2014) 5p/3p PMDS log-likelihood ratios, skips transversions, rejects duplicates, and verifies batch stats', () => {
    const bp = { deltaS: 0.60, deltaD: 0.02, lambda: 0.35, nu: 0.02 };
    const piPoly = 0.001;
    const eps = 0.001;
    const pM = 1 - (1 - piPoly) * (1 - eps);
    const d5 = refBriggsRate(1, '5p', bp, 60);
    const pA5 = 1 - (1 - d5) * (1 - pM);
    const d3 = refBriggsRate(2, '3p', bp, 60);
    const pA3 = 1 - (1 - d3) * (1 - pM);

    const rHit5 = pmd.scoreReadPmds(
      { readId: 'R_hit5', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T', baseQuality: 30 }] },
      { briggs: bp, fragmentLength: 60, polymorphismRate: piPoly, defaultSeqError: eps },
    );
    assert.ok(Math.abs(rHit5.pmdsScore - Math.log(pA5 / pM)) < 1e-12);
    assert.equal(rHit5.passesThreshold, true);

    const rHit3 = pmd.scoreReadPmds(
      { readId: 'R_hit3', sites: [{ posFrom3p: 2, refBase: 'G', readBase: 'A', baseQuality: 30 }] },
      { briggs: bp, fragmentLength: 60, polymorphismRate: piPoly, defaultSeqError: eps },
    );
    assert.ok(Math.abs(rHit3.pmdsScore - Math.log(pA3 / pM)) < 1e-12);

    const rMatch = pmd.scoreReadPmds(
      { readId: 'R_match', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'C', baseQuality: 30 }] },
      { briggs: bp, fragmentLength: 60, polymorphismRate: piPoly, defaultSeqError: eps },
    );
    assert.ok(Math.abs(rMatch.pmdsScore - Math.log((1 - pA5) / (1 - pM))) < 1e-12);
    assert.equal(rMatch.passesThreshold, false);

    // Transversions (C->A, G->T) are uninformative and skipped cleanly
    const rTransv = pmd.scoreReadPmds(
      { readId: 'R_tv', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'A' }, { posFrom3p: 1, refBase: 'G', readBase: 'T' }] },
      { briggs: bp, fragmentLength: 60 },
    );
    assert.equal(rTransv.sitesEvaluated, 0);
    assert.equal(rTransv.pmdsScore, 0);

    // Lower baseQuality reduces PMDS evidence
    const rLowQ = pmd.scoreReadPmds(
      { readId: 'R_lowQ', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T', baseQuality: 10 }] },
      { briggs: bp, fragmentLength: 60, polymorphismRate: piPoly, defaultSeqError: eps },
    );
    assert.ok(rLowQ.pmdsScore < rHit5.pmdsScore);

    // Batch mean & median (both even and odd read counts)
    const evenBatch = pmd.scoreReadsPmdsBatch(
      [
        { readId: 'R1', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }, { posFrom3p: 1, refBase: 'G', readBase: 'A' }] },
        { readId: 'R2', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'C' }, { posFrom3p: 1, refBase: 'G', readBase: 'G' }] },
      ],
      { briggs: bp, fragmentLength: 60, pmdsThreshold: 3.0 },
    );
    assertDeepFrozenNoNegZero(evenBatch, 'evenBatch');
    const s1 = evenBatch.reads[0].pmdsScore, s2 = evenBatch.reads[1].pmdsScore;
    assert.ok(Math.abs(evenBatch.meanPmds - (s1 + s2) / 2) < 1e-12);
    assert.ok(Math.abs(evenBatch.medianPmds - (s1 + s2) / 2) < 1e-12);

    const oddBatch = pmd.scoreReadsPmdsBatch(
      [
        { readId: 'R1', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }] },
        { readId: 'R2', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'C' }] },
        { readId: 'R3', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }, { posFrom3p: 1, refBase: 'G', readBase: 'A' }] },
      ],
      { briggs: bp, fragmentLength: 60, pmdsThreshold: 3.0 },
    );
    const sortedOdd = oddBatch.reads.map(r => r.pmdsScore).sort((a, b) => a - b);
    assert.ok(Math.abs(oddBatch.medianPmds - sortedOdd[1]) < 1e-12);
    assert.ok(Math.abs(oddBatch.meanPmds - (sortedOdd[0] + sortedOdd[1] + sortedOdd[2]) / 3) < 1e-12);

    // Fail-closed: missing coordinate, duplicate site pos, null/array options, empty batch
    assert.throws(() => pmd.scoreReadPmds({ sites: [{ refBase: 'C', readBase: 'T' }] }, { briggs: bp }), RangeError);
    assert.throws(() => pmd.scoreReadPmds({ sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }, { posFrom5p: 1, refBase: 'C', readBase: 'T' }] }, { briggs: bp }), RangeError);
    assert.throws(() => pmd.scoreReadPmds({ sites: [] }, null), TypeError);
    assert.throws(() => pmd.scoreReadsPmdsBatch([], { briggs: bp }), RangeError);
    assert.throws(() => pmd.scoreReadsPmdsBatch([{ sites: [] }], []), TypeError);
  });
});

describe('v4.8.5 Contamination MLE (Wilson + Profile CIs) & Combined Fail-Closed Authenticity Verdicts', () => {
  it('computes exact X-chr/mtDNA contamination MLE, 95% Wilson & profile-likelihood CIs, and guards non-boolean applicable', () => {
    const clean = pmd.estimateDiscordanceContamination({ discordantReads: 0, totalReads: 1000, seqError: 0.001, expectedDiscordantFreq: 1.0 });
    assertDeepFrozenNoNegZero(clean, 'cleanContam');
    assert.equal(clean.mle, 0);
    assert.equal(clean.wilsonCi95Lower, 0);
    assert.equal(clean.profileCi95Lower, 0);
    assert.ok(clean.wilsonCi95Upper > 0 && clean.wilsonCi95Upper < 0.01);
    assert.ok(clean.profileCi95Upper > 0 && clean.profileCi95Upper < 0.01);
    assert.equal(clean.status, 'PASS');

    // Interior contamination case: verify exact Wilson score bounds & profile-likelihood deviance == chi2_{1,0.95}
    const contam = pmd.estimateDiscordanceContamination({ discordantReads: 60, totalReads: 1000, seqError: 0.001, expectedDiscordantFreq: 0.5 });
    const slope = 0.5 * (1 - 2 * 0.001);
    const expectedMle = (0.06 - 0.001) / slope;
    assert.ok(Math.abs(contam.mle - expectedMle) < 1e-12);
    const z = 1.959963984540054, pHat = 0.06, denom = 1 + (z * z) / 1000;
    const wCenter = (pHat + (z * z) / 2000) / denom;
    const wHalf = (z * Math.sqrt((pHat * (1 - pHat) + (z * z) / 4000) / 1000)) / denom;
    assert.ok(Math.abs(contam.wilsonCi95Lower - (wCenter - wHalf - 0.001) / slope) < 1e-12);
    assert.ok(Math.abs(contam.wilsonCi95Upper - (wCenter + wHalf - 0.001) / slope) < 1e-12);
    assert.equal(contam.status, 'FAIL');
    const ll = c => {
      const p = 0.001 + c * slope;
      return 60 * Math.log(p) + 940 * Math.log(1 - p);
    };
    const dLo = 2 * (ll(contam.mle) - ll(contam.profileCi95Lower));
    const dHi = 2 * (ll(contam.mle) - ll(contam.profileCi95Upper));
    assert.ok(Math.abs(dLo - 3.841458820694124) < 1e-4, `profile lower deviance=${dLo}`);
    assert.ok(Math.abs(dHi - 3.841458820694124) < 1e-4, `profile upper deviance=${dHi}`);

    const fem = pmd.estimateDiscordanceContamination({ discordantReads: 450, totalReads: 1000, expectedDiscordantFreq: 0.5 }, false);
    assert.equal(fem.applicable, false);
    assert.equal(fem.status, 'NOT_APPLICABLE');
    assert.throws(() => pmd.estimateDiscordanceContamination({ discordantReads: 1, totalReads: 100 }, 'false'), TypeError);
  });

  it('covers complete PASS/WARN/FAIL authenticity matrix and fail-closed briggsFit security validation', () => {
    const ancientBriggs = {
      fivePrimeCt: [{ pos: 1, mismatches: 310, total: 1000 }, { pos: 2, mismatches: 205, total: 1000 }, { pos: 10, mismatches: 22, total: 1000 }],
      threePrimeGa: [{ pos: 1, mismatches: 305, total: 1000 }, { pos: 10, mismatches: 19, total: 1000 }],
    };
    const passMale = pmd.authenticateAncientSample({
      libraryTreatment: 'non_udg',
      sex: 'male',
      briggsInput: ancientBriggs,
      xChrContamination: { discordantReads: 2, totalReads: 1000, expectedDiscordantFreq: undefined },
      mtDnaContamination: { discordantReads: 3, totalReads: 1000 },
    });
    assertDeepFrozenNoNegZero(passMale, 'passMale');
    assert.equal(passMale.verdict, 'PASS');
    assert.equal(passMale.xChrContamination.expectedDiscordantFreq, 0.5);

    // Contamination-driven WARN and FAIL for both X-chr and mtDNA
    const warnX = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', sex: 'male', briggsInput: ancientBriggs, xChrContamination: { discordantReads: 16, totalReads: 1000 } });
    assert.equal(warnX.verdict, 'WARN');
    const failX = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', sex: 'male', briggsInput: ancientBriggs, xChrContamination: { discordantReads: 40, totalReads: 1000 } });
    assert.equal(failX.verdict, 'FAIL');
    const warnMt = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', sex: 'female', briggsInput: ancientBriggs, mtDnaContamination: { discordantReads: 30, totalReads: 1000 } });
    assert.equal(warnMt.verdict, 'WARN');
    const failMt = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', sex: 'female', briggsInput: ancientBriggs, mtDnaContamination: { discordantReads: 70, totalReads: 1000 } });
    assert.equal(failMt.verdict, 'FAIL');

    // Weak terminal 5p C->T excess (< 3%) triggers WARN; low PMDS passing fraction (< 5%) triggers WARN
    const weakExcess = pmd.authenticateAncientSample({
      libraryTreatment: 'udg_half',
      sex: 'unknown',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 28, total: 1000 }, { pos: 2, mismatches: 6, total: 1000 }, { pos: 15, mismatches: 3, total: 1000 }] },
    });
    assert.equal(weakExcess.verdict, 'WARN');
    const lowPmds = pmd.authenticateAncientSample({
      libraryTreatment: 'non_udg',
      sex: 'male',
      briggsInput: ancientBriggs,
      pmdsReads: [{ readId: 'R_mod', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'C' }] }],
    });
    assert.equal(lowPmds.verdict, 'WARN');

    // UDG-half PASS vs FAIL; insufficient observations (< 50) FAIL; modern contaminant FAIL
    const passUdgHalf = pmd.authenticateAncientSample({
      libraryTreatment: 'udg_half',
      sex: 'unknown',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 85, total: 1000 }, { pos: 2, mismatches: 12, total: 1000 }, { pos: 15, mismatches: 3, total: 1000 }] },
    });
    assert.equal(passUdgHalf.verdict, 'PASS');
    const failLowObs = pmd.authenticateAncientSample({
      libraryTreatment: 'non_udg',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 10, total: 20 }] },
    });
    assert.equal(failLowObs.verdict, 'FAIL');
    const failModern = pmd.authenticateAncientSample({
      libraryTreatment: 'non_udg',
      sex: 'male',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 1, total: 1000 }, { pos: 10, mismatches: 1, total: 1000 }] },
    });
    assert.equal(failModern.verdict, 'FAIL');

    // Female with high heterozygous X discordance is NOT falsely flagged as contaminated
    const passFemale = pmd.authenticateAncientSample({
      libraryTreatment: 'non_udg',
      sex: 'female',
      briggsInput: ancientBriggs,
      xChrContamination: { discordantReads: 480, totalReads: 1000 },
      mtDnaContamination: { discordantReads: 2, totalReads: 1000 },
    });
    assert.equal(passFemale.xChrContamination.applicable, false);
    assert.equal(passFemale.verdict, 'PASS');

    // UDG-full WITHOUT applicable contamination QC elevates to WARN (never fail-open PASS); WITH clean mtDNA QC -> PASS
    const udgFullNoQc = pmd.authenticateAncientSample({
      libraryTreatment: 'udg_full',
      sex: 'female',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 1, total: 1000 }, { pos: 10, mismatches: 1, total: 1000 }] },
      xChrContamination: { discordantReads: 400, totalReads: 1000 },
    });
    assert.equal(udgFullNoQc.verdict, 'WARN');
    const udgFullCleanMt = pmd.authenticateAncientSample({
      libraryTreatment: 'udg_full',
      sex: 'unknown',
      briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 1, total: 1000 }, { pos: 10, mismatches: 1, total: 1000 }] },
      mtDnaContamination: { discordantReads: 2, totalReads: 1000 },
    });
    assert.equal(udgFullCleanMt.verdict, 'PASS');
    assert.equal(pmd.authenticateAncientSample({ libraryTreatment: 'non_udg' }).verdict, 'FAIL');

    // Security regressions: forged briggsFit rejected, unfrozen valid briggsFit not mutated, frozen -0 normalized
    assert.throws(() => pmd.authenticateAncientSample({ briggsFit: { parameters: {} } }), RangeError);
    assert.throws(() => pmd.authenticateAncientSample({ briggsFit: null }), TypeError);
    const unfrozenFit = { ...passMale.briggsFit, parameters: { ...passMale.briggsFit.parameters } };
    const fromFit = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', briggsFit: unfrozenFit });
    assert.equal(fromFit.verdict, 'PASS');
    assert.equal(Object.isFrozen(unfrozenFit), false, 'caller briggsFit must not be mutated');
    const frozenNegZero = Object.freeze({ ...unfrozenFit, fitRmse: -0, parameters: Object.freeze({ ...unfrozenFit.parameters, nu: -0 }) });
    const fromFrozen = pmd.authenticateAncientSample({ libraryTreatment: 'non_udg', briggsFit: frozenNegZero });
    assertDeepFrozenNoNegZero(fromFrozen, 'fromFrozenNegZero');
  });
});

describe('v4.8.5 CLI (59 commands) & STDIO MCP (53 tools) adna-pmd-authentication Dispatch', () => {
  it('executes CLI and MCP adna-pmd-authentication across all 4 modes, overrides, provenance verification, and fail-closed guards', async () => {
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    const help = await runCli(['help', '--json']);
    assert.equal(help.exitCode, 0);
    assert.equal(JSON.parse(help.stdout).commands.length, EXPECTED_CLI_COMMAND_COUNT);

    const briggsJson = JSON.stringify({ fivePrimeCt: [{ pos: 1, mismatches: 300, total: 1000 }, { pos: 2, mismatches: 190, total: 1000 }, { pos: 10, mismatches: 20, total: 1000 }] });
    for (const argv of [
      ['adna-pmd-authentication', '--mode', 'briggs', '--json'],
      ['adna-pmd-authentication', '--mode', 'briggs', '--input-json', briggsJson, '--json'],
      ['adna-pmd-authentication', '--mode', 'contamination', '--discordant', '4', '--total', '1000', '--json'],
      ['adna-pmd-authentication', '--mode', 'authenticate', '--treatment', 'non_udg', '--sex', 'male', '--json'],
    ]) {
      const r = await runCli(argv);
      assert.equal(r.exitCode, 0, `${argv.join(' ')}: ${r.stderr}`);
    }

    // CLI --threshold override wired into pmds and fail-closed CLI flag guards
    const pmdsInput = JSON.stringify({
      reads: [{ readId: 'R1', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }] }],
      options: { briggs: { deltaS: 0.6, deltaD: 0.02, lambda: 0.35, nu: 0.02 } },
    });
    const cliPmds = await runCli(['adna-pmd-authentication', '--mode', 'pmds', '--input-json', pmdsInput, '--json']);
    assert.equal(cliPmds.exitCode, 0, cliPmds.stderr);
    assert.equal(cliPmds.data.passingReadCount, 1);
    const cliPmdsStrict = await runCli(['adna-pmd-authentication', '--mode', 'pmds', '--input-json', pmdsInput, '--threshold', '9.0', '--json']);
    assert.equal(cliPmdsStrict.exitCode, 0, cliPmdsStrict.stderr);
    assert.equal(cliPmdsStrict.data.pmdsThreshold, 9);
    assert.equal(cliPmdsStrict.data.passingReadCount, 0);

    for (const badArgv of [
      ['adna-pmd-authentication', '--mode', 'contamination', '--sex', 'bogus', '--json'],
      ['adna-pmd-authentication', '--mode', 'contamination', '--total', '10.5', '--json'],
      ['adna-pmd-authentication', '--mode', 'pmds', '--input-json', '[]', '--json'],
    ]) {
      const r = await runCli(badArgv);
      assert.notEqual(r.exitCode, 0, `expected non-zero exit for ${badArgv.join(' ')}`);
    }

    // MCP all 4 modes: briggs, pmds, contamination, authenticate (+ verified provenance envelope)
    const mcpBriggs = await handleMcpMessage({
      jsonrpc: '2.0', id: 10, method: 'tools/call',
      params: { name: 'ohge_adna_pmd_authentication', arguments: { mode: 'briggs', fivePrimeCt: [{ pos: 1, mismatches: 300, total: 1000 }, { pos: 10, mismatches: 20, total: 1000 }] } },
    });
    assert.equal(mcpBriggs.result.isError, false);
    assert.ok(JSON.parse(mcpBriggs.result.content[0].text).parameters.deltaS > 0.3);

    const mcpPmds = await handleMcpMessage({
      jsonrpc: '2.0', id: 11, method: 'tools/call',
      params: { name: 'ohge_adna_pmd_authentication', arguments: { mode: 'pmds', reads: [{ readId: 'R1', sites: [{ posFrom5p: 1, refBase: 'C', readBase: 'T' }] }], briggs: { deltaS: 0.6, deltaD: 0.02, lambda: 0.35, nu: 0.02 }, pmdsThreshold: 3 } },
    });
    assert.equal(mcpPmds.result.isError, false);
    assert.equal(JSON.parse(mcpPmds.result.content[0].text).passingReadCount, 1);

    const mcpContam = await handleMcpMessage({
      jsonrpc: '2.0', id: 12, method: 'tools/call',
      params: { name: 'ohge_adna_pmd_authentication', arguments: { mode: 'contamination', discordantReads: 10, totalReads: 1000, applicable: false } },
    });
    assert.equal(mcpContam.result.isError, false);
    assert.equal(JSON.parse(mcpContam.result.content[0].text).status, 'NOT_APPLICABLE');

    const mcpAuth = await handleMcpMessage({
      jsonrpc: '2.0', id: 13, method: 'tools/call',
      params: {
        name: 'g25_adna_pmd_authentication',
        arguments: {
          mode: 'authenticate',
          libraryTreatment: 'non_udg',
          sex: 'male',
          briggsInput: { fivePrimeCt: [{ pos: 1, mismatches: 300, total: 1000 }, { pos: 2, mismatches: 195, total: 1000 }, { pos: 10, mismatches: 20, total: 1000 }] },
          mtDnaContamination: { discordantReads: 2, totalReads: 1000 },
          includeProvenance: true,
        },
      },
    });
    assert.equal(mcpAuth.result.isError, false, mcpAuth.result.content[0].text);
    const authPayload = JSON.parse(mcpAuth.result.content[0].text);
    assert.equal(authPayload.verdict, 'PASS');
    assert.ok(authPayload._provenance);
    assert.equal(provenance.verifyProvenanceEnvelope(authPayload._provenance).ok, true);

    // MCP fail-closed checks: forged briggsFit, non-boolean applicable, bogus mode
    for (const badArgs of [
      { mode: 'bogus' },
      { mode: 'authenticate', briggsFit: { parameters: {} } },
      { mode: 'contamination', discordantReads: 1, totalReads: 100, applicable: 'false' },
    ]) {
      const r = await handleMcpMessage({
        jsonrpc: '2.0', id: 14, method: 'tools/call',
        params: { name: 'ohge_adna_pmd_authentication', arguments: badArgs },
      });
      assert.equal(r.result.isError, true, `expected MCP isError for ${JSON.stringify(badArgs)}`);
    }
  });
});
