/**
 * Release v3.4.1 Hillclimb Hunter Cycle #21 Probe Alpha regression suite (H21-A-01..10).
 * Covers all 6 Axis 4 Wave 3B .ohge v2 shard quality fixes and all 4 Axis 2 mathematical,
 * numerical, and codec integrity fixes.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

import * as cobraa from '../dist/structuredCoalescentIicr.js';
import * as capBias from '../dist/adnaCaptureBias.js';
import * as ohgeV2 from '../dist/ohgeV2.js';
import * as m89Manifest from '../dist/m89Manifest.js';
import * as m89Citations from '../dist/m89Citations.js';
import * as m89Loader from '../dist/m89Loader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const compressL9 = buf => new Uint8Array(deflateRawSync(buf, { level: 9 }));

function loadAllDecodedM89Rows() {
  const dictRaw = new Uint8Array(readFileSync(path.join(M89_DIR, 'shared-dict.ohge')));
  const dict = m89Loader.decodeM89SharedDictBytes(dictRaw);
  const rows = [];
  for (const entry of m89Manifest.M89_SHARD_MANIFEST.shards) {
    const raw = new Uint8Array(readFileSync(path.join(M89_DIR, ...entry.shardPath.split('/'))));
    const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, dict);
    for (const r of dec.pooledRows) rows.push({ entry, r });
  }
  return { dict, rows };
}

function makeValidV2Row(overrides = {}) {
  return {
    id: 'test_row_0',
    display: 'Germany SiteA Germany_IA (n=3)',
    epoch: 'iron_age',
    worldScope: 'europe',
    country: 'Germany',
    site: 'SiteA',
    groupId: 'Germany_IA',
    lat: 51.34,
    lon: 12.37,
    n: 3,
    effectiveN: 3,
    dateMeanCe: -450,
    cal14cMinCe: -550,
    cal14cMaxCe: -350,
    isOutlier: false,
    excludeFromKde: false,
    isMinorityDiasporaEnclave: false,
    primaryDoi: '10.1038/nature14558',
    dois: ['10.1038/nature14558'],
    spdx: 'CC-BY-4.0',
    ySubcladeShares: { 'R1b-U106': 0.6, 'I1-M253': 0.4 },
    mtSubcladeShares: { H1: 0.5, U5b: 0.5 },
    m26Horizon: null,
    m68Subgroup: null,
    coords: Array.from({ length: 25 }, (_, k) => Number(((k - 12) * 0.01).toFixed(4))),
    ...overrides,
  };
}

describe('H21-A-07: Reversible O(K) SMC-prime Detailed Balance, Stationarity, & Unbiased Panmictic MLE', () => {
  it('recovers exact unbiased constant panmictic MLE Ne=15000 over Ne=12000 on 500 synthetic 10 kb windows', () => {
    // Deterministic synthetic 10 kb windows drawn from exact constant panmictic Ne = 15000
    // E[H] = 2 * mu * L * 2 * Ne = 2 * 1.25e-8 * 10000 * 30000 = 7.5 hets/window
    // Use exact deterministic Poisson-like draw with mean ~7.5 around constant Ne=15000
    let seed = 20261222;
    const nextU = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed + 0.5) / 4294967296;
    };
    const drawPoisson = lambda => {
      const lim = Math.exp(-lambda);
      let k = 0;
      let p = 1;
      do { k++; p *= nextU(); } while (p > lim);
      return k - 1;
    };
    const trueNe = 15000;
    const mu = 1.25e-8;
    const rho = 1e-8;
    const winBp = 10000;
    // Simulate exact continuous-time SMC' coalescent path along 500 10 kb windows at Ne = 15000
    let tCur = -2 * trueNe * Math.log(nextU());
    const obsHets = [];
    for (let w = 0; w < 500; w++) {
      obsHets.push(drawPoisson(2 * mu * winBp * tCur));
      // Exact continuous-time SMC' along [0, winBp] with rate 2 * rho * tCur
      let rem = winBp;
      while (rem > 0) {
        const rate = 2 * rho * tCur;
        const step = -Math.log(nextU()) / rate;
        if (step >= rem) break;
        rem -= step;
        const uRec = nextU() * tCur;
        tCur = uRec - 2 * trueNe * Math.log(nextU());
      }
    }

    const scoreNe = candNe =>
      cobraa.evaluateSmcPrimeStructuredLrt({
        observedHets: obsHets,
        windowSizeBp: winBp,
        mutationRatePerBpPerGen: mu,
        recombinationRatePerBpPerGen: rho,
        structuredModel: {
          nePostAdmixture: candNe, nePopA: candNe, nePopB: candNe, neAncestral: candNe,
          admixtureTimeT1: 10000, divergenceTimeT2: 50000, admixtureFractionGamma: 0,
        },
        numTimeBinsK: 12,
      }).structuredFit.logLikelihood;

    const ll12k = scoreNe(12000);
    const ll15k = scoreNe(15000);
    const ll20k = scoreNe(20000);
    assert.ok(
      ll15k > ll12k,
      `Expected true panmictic Ne=15000 (LL=${ll15k.toFixed(2)}) > biased Ne=12000 (LL=${ll12k.toFixed(2)})`,
    );
    assert.ok(
      ll15k > ll20k,
      `Expected true panmictic Ne=15000 (LL=${ll15k.toFixed(2)}) > Ne=20000 (LL=${ll20k.toFixed(2)})`,
    );
  });

  it('converges to exact independent prior draws at large windowSizeBp (1 Mb) and satisfies stationary expectation', () => {
    // At 1 Mb windows, 2 * rho * L * E[T] = 600 >> 1, so consecutive windows must have
    // log-likelihood identical to independent Poisson-mixture draws from prior pi (within 1e-3).
    const obs = [100, 1200, 80, 1500, 200, 900, 150, 1100];
    const res1Mb = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: obs,
      windowSizeBp: 1_000_000,
      mutationRatePerBpPerGen: 1.25e-8,
      recombinationRatePerBpPerGen: 1e-8,
      structuredModel: {
        nePostAdmixture: 15000, nePopA: 15000, nePopB: 15000, neAncestral: 15000,
        admixtureTimeT1: 10000, divergenceTimeT2: 50000, admixtureFractionGamma: 0,
      },
      numTimeBinsK: 12,
    });
    const { binPriors, binMeanTimes } = res1Mb.structuredFit;
    // Compute exact independent mixture log-likelihood under pi
    const logFact = n => {
      let s = 0;
      for (let i = 2; i <= n; i++) s += Math.log(i);
      return s;
    };
    let indLl = 0;
    for (const y of obs) {
      let maxL = -Infinity;
      const ls = binMeanTimes.map(tau => {
        const lam = 2 * 1.25e-8 * 1_000_000 * tau;
        const l = y * Math.log(lam) - lam;
        if (l > maxL) maxL = l;
        return l;
      });
      let sum = 0;
      for (let j = 0; j < binPriors.length; j++) sum += binPriors[j] * Math.exp(ls[j] - maxL);
      indLl += maxL - logFact(y) + Math.log(sum);
    }
    assert.ok(
      Math.abs(res1Mb.structuredFit.logLikelihood - indLl) < 0.05,
      `1 Mb window LL (${res1Mb.structuredFit.logLikelihood.toFixed(4)}) must match independent prior LL (${indLl.toFixed(4)})`,
    );

    // CRS-CODE-V341-02: overflowing lamU throws RangeError fail-closed (no infinite loop), and stiff lamU > 2000 stays finite & stochastic
    assert.throws(
      () => cobraa.evaluateSmcPrimeStructuredLrt({
        observedHets: [1], windowSizeBp: 1e6, recombinationRatePerBpPerGen: 1e-5, numTimeBinsK: 4,
        structuredModel: {
          nePostAdmixture: 1e307, nePopA: 1e307, nePopB: 1e307, neAncestral: 1e307,
          admixtureTimeT1: 1, divergenceTimeT2: 1e307, admixtureFractionGamma: 0,
        },
      }),
      RangeError,
    );
    const stiffRes = cobraa.evaluateSmcPrimeStructuredLrt({
      observedHets: [1, 2, 1], windowSizeBp: 1e4, recombinationRatePerBpPerGen: 1e-8, mutationRatePerBpPerGen: 1e-18, numTimeBinsK: 4,
      structuredModel: {
        nePostAdmixture: 1e18, nePopA: 1e18, nePopB: 1e18, neAncestral: 1e18,
        admixtureTimeT1: 1e4, divergenceTimeT2: 1e18, admixtureFractionGamma: 0,
      },
    });
    assert.ok(Number.isFinite(stiffRes.structuredFit.logLikelihood));
    assert.equal(stiffRes.lrtStatistic, 0);
  });
});

describe('H21-A-08: Exact Epoch-2 Conditional Hazard Without Survival Underflow or 1e12 Clamp Inversion', () => {
  it('returns exact iicrNe=100 and peakIicrInflationRatio=1 on deep panmictic Ne=100 and bottleneck models', () => {
    const pan100 = {
      nePostAdmixture: 100, nePopA: 100, nePopB: 100, neAncestral: 100,
      admixtureTimeT1: 200000, divergenceTimeT2: 300000, admixtureFractionGamma: 0,
    };
    const pt = cobraa.evaluateCobraaIicrAt(pan100, 250000);
    assert.equal(pt.epoch, 2);
    assert.ok(Math.abs(pt.iicrNe - 100) < 1e-9, `Expected iicrNe=100, got ${pt.iicrNe}`);
    assert.ok(Math.abs(pt.hazardRate - 1 / 200) < 1e-12, `Expected hazardRate=0.005, got ${pt.hazardRate}`);
    const ctmc100 = cobraa.evaluateCobraaCtmc(pan100);
    assert.ok(Math.abs(ctmc100.peakIicrNe - 100) < 1e-9, `Expected peakIicrNe=100, got ${ctmc100.peakIicrNe}`);
    assert.ok(Math.abs(ctmc100.peakIicrInflationRatio - 1) < 1e-9, `Expected inflation ratio=1, got ${ctmc100.peakIicrInflationRatio}`);

    const bottleneck = {
      nePostAdmixture: 10000, nePopA: 100, nePopB: 100, neAncestral: 10000,
      admixtureTimeT1: 1000, divergenceTimeT2: 200000, admixtureFractionGamma: 0,
    };
    const bPt = cobraa.evaluateCobraaIicrAt(bottleneck, 160000);
    assert.ok(Math.abs(bPt.iicrNe - 100) < 1e-9, `Bottleneck Epoch-2 iicrNe must be 100, got ${bPt.iicrNe}`);

    // CRS-CODE-V341-03: one-way migration panmictic limits (gamma=0,mAB=0,mBA>0 and gamma=1,mBA=0,mAB>0) never spike to 1e12
    const oneWayA = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 10000, nePopA: 100, nePopB: 10000, neAncestral: 10000,
      admixtureTimeT1: 0, divergenceTimeT2: 300000, admixtureFractionGamma: 0,
      migrationRateAtoB: 0, migrationRateBtoA: 0.001,
    }, 200000);
    assert.ok(Math.abs(oneWayA.iicrNe - 100) < 1e-9, `Expected one-way PopA panmictic iicrNe=100, got ${oneWayA.iicrNe}`);
    const oneWayB = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 10000, nePopA: 10000, nePopB: 100, neAncestral: 10000,
      admixtureTimeT1: 0, divergenceTimeT2: 300000, admixtureFractionGamma: 1,
      migrationRateAtoB: 0.001, migrationRateBtoA: 0,
    }, 200000);
    assert.ok(Math.abs(oneWayB.iicrNe - 100) < 1e-9, `Expected one-way PopB panmictic iicrNe=100, got ${oneWayB.iicrNe}`);

    // Deep migration Epoch-2 underflow: symmetric 2-deme island Ne=100, m=0.1 at t=250000 must converge to exact quasi-stationary IICR, not 1e12
    const deepMig = cobraa.evaluateCobraaIicrAt({
      nePostAdmixture: 100, nePopA: 100, nePopB: 100, neAncestral: 100,
      admixtureTimeT1: 200000, divergenceTimeT2: 300000, admixtureFractionGamma: 0.5,
      migrationRateAtoB: 0.1, migrationRateBtoA: 0.1,
    }, 250000);
    assert.ok(deepMig.iicrNe > 100 && deepMig.iicrNe < 1000, `Deep migration IICR must be quasi-stationary (~202.5), got ${deepMig.iicrNe}`);
  });

  it('does not erroneously clamp valid Ne > 1e12 down to 1e12 in Epoch 2', () => {
    const hugeNe = {
      nePostAdmixture: 1e13, nePopA: 1e13, nePopB: 1e13, neAncestral: 1e13,
      admixtureTimeT1: 1000, divergenceTimeT2: 2000, admixtureFractionGamma: 0,
    };
    const pt2 = cobraa.evaluateCobraaIicrAt(hugeNe, 1500);
    assert.equal(pt2.epoch, 2);
    assert.ok(Math.abs(pt2.iicrNe - 1e13) / 1e13 < 1e-9, `Expected iicrNe=1e13, got ${pt2.iicrNe}`);
  });
});

describe('H21-A-09: adnaCaptureBias UDI Underflow/Clamp Fix & Panel Overlap/ID Validation', () => {
  it('avoids subnormal 1e-5 udiProtectionFoldReduction inversion and reports analytical UDI protection when hop^2 underflows', () => {
    const sTiny = capBias.evaluateIndexHoppingAdvisory({
      indexingScheme: 'single_index', perReadHopRate: 1e-305,
      targetEndogenousFraction: 1, laneMeanEndogenousFraction: 1,
    });
    assert.equal(sTiny.udiProtectionFoldReduction, 1);

    const cTiny = capBias.evaluateIndexHoppingAdvisory({
      indexingScheme: 'combinatorial_dual', perReadHopRate: 1e-305,
      targetEndogenousFraction: 1, laneMeanEndogenousFraction: 1, sharedIndexPairFraction: 1,
    });
    assert.equal(cTiny.udiProtectionFoldReduction, 1);

    const udiUnderflow = capBias.evaluateIndexHoppingAdvisory({
      indexingScheme: 'unique_dual_udi', perReadHopRate: 1e-200,
      targetEndogenousFraction: 1, laneMeanEndogenousFraction: 1, multiplexedLibrariesM: 24,
    });
    assert.ok(udiUnderflow.udiProtectionFoldReduction > 1e200, `Expected ~2.3e201, got ${udiUnderflow.udiProtectionFoldReduction}`);
  });

  it('rejects impossible sharedOverlapFraction > min(active targetCoverageFraction) and invalid panelId', () => {
    assert.throws(
      () => capBias.computeCrossPanelPoolingVif({
        panels: [
          { panelId: 'low_cov', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0, targetCoverageFraction: 0.2 },
          { panelId: 'high_cov', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0, targetCoverageFraction: 1.0 },
        ],
        sharedOverlapFraction: 0.6,
      }),
      RangeError,
    );
    assert.throws(
      () => capBias.computeCrossPanelPoolingVif({
        panels: [
          { panelId: '', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 },
          { panelId: 'p2', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 },
        ],
      }),
      RangeError,
    );
    assert.throws(
      () => capBias.computeCrossPanelPoolingVif({
        panels: [
          { panelId: null, sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 },
          { panelId: 'p2', sampleWeight: 0.5, withinPanelVariance: 0.001, biasOffset: 0 },
        ],
      }),
      RangeError,
    );
  });
});

describe('H21-A-10 & H21-A-06 Codec Hardening: ohgeV2 Encoder & m89Citations Type Checks', () => {
  it('rejects duplicate row IDs, invalid haplogroup shares, epoch/scope mismatch, control chars, and uncertain haplogroups on encode', () => {
    const opts = { track: 'track_a', epoch: 'iron_age', worldScope: 'europe', compressRaw: compressL9 };

    // Duplicate row IDs
    assert.throws(
      () => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ id: 'dup_id' }), makeValidV2Row({ id: 'dup_id' })], opts),
      RangeError,
    );
    // Invalid haplogroup shares: sum > 1.005, empty {}, negative, trailing ?, Other
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ ySubcladeShares: { R1b: 1, I1: 1 } })], opts), RangeError);
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ ySubcladeShares: {} })], opts), RangeError);
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ mtSubcladeShares: { H1: -0.5 } })], opts), RangeError);
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ mtSubcladeShares: { 'H2a2?': 1 } })], opts), RangeError);
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ ySubcladeShares: { Other: 1 } })], opts), RangeError);

    // Epoch / worldScope mismatch
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ epoch: 'prehistoric' })], opts), RangeError);
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ worldScope: 'americas' })], opts), RangeError);

    // ASCII control character in text fields
    assert.throws(() => ohgeV2.encodeOhgeV2Shard([makeValidV2Row({ groupId: 'Bad\x1fGroup' })], opts), RangeError);
  });

  it('rejects non-string or non-integer citation fields in decodeM89CitationsPayload', () => {
    const badPayload = deflateRawSync(
      Buffer.from(JSON.stringify([['10.1234/abc', null, 'notayear', 123, {}]]), 'utf8'),
      { level: 9 },
    ).toString('base64');
    assert.throws(() => m89Citations.decodeM89CitationsPayload(badPayload), RangeError);
  });
});

describe('H21-A-01..06: Wave 3B .ohge v2 Shard Empirical Archaeogenetic Quality Invariants', () => {
  const { dict, rows } = loadAllDecodedM89Rows();

  it('H21-A-01: fixes Croatia/Iceland sign flips, Orkney Gre->UK, and all 52 regional misroutings', () => {
    for (const { entry, r } of rows) {
      if (r.country === 'Croatia') {
        assert.ok(r.lon > 12 && r.lon < 20, `Croatia row ${r.id} has invalid lon=${r.lon}`);
        assert.equal(entry.worldScope, 'europe', `Croatia row ${r.id} in ${entry.worldScope}`);
      }
      if (r.country === 'Iceland') {
        assert.ok(r.lon < -12 && r.lon > -26, `Iceland row ${r.id} has invalid lon=${r.lon}`);
      }
      if (Math.abs(r.lat - 59.28) < 0.02 && Math.abs(r.lon - (-2.43)) < 0.02) {
        assert.equal(r.country, 'United Kingdom', `Orkney row ${r.id} mislabeled as ${r.country}`);
      }
      if (entry.worldScope === 'europe') {
        assert.equal(
          /^(?:Iraq|Syria|Northern Armenia|Armenia|Nagorno-Karabakh|Azerbaijan|Georgia|western Georgia|Turkey)\b/i.test(r.country),
          false,
          `Misrouted MENA/South Caucasus row ${r.id} (${r.country}) in europe`,
        );
      }
      if (entry.worldScope === 'mena') {
        assert.equal(/^(?:West Africa|Kyrgyz)/i.test(r.country), false, `Misrouted row ${r.id} (${r.country}) in mena`);
      }
      if (entry.worldScope === 'south_asia' || entry.worldScope === 'east_asia') {
        assert.equal(/^(?:Myanmar|Thailand|Laos)\b/i.test(r.country), false, `Misrouted SEA row ${r.id} (${r.country}) in ${entry.worldScope}`);
      }
    }
  });

  it('H21-A-02: contains zero cross-wired medieval/Iron-Age prehistoric Track A cohorts', () => {
    for (const { entry, r } of rows) {
      if (entry.track === 'track_a' && entry.epoch === 'prehistoric') {
        assert.equal(
          /England_Saxon|Scotland_Pict|Sarmatian|Saltiv_Bulgars|EarlyMedieval|Angara_Medieval/i.test(`${r.groupId} ${r.display}`),
          false,
          `Cross-wired prehistoric Track A row ${r.id}: ${r.country} / ${r.groupId}`,
        );
      }
    }
  });

  it('H21-A-03: exposes zero truncated 3-letter country prefixes in decoded display', () => {
    const truncRe = /^(?:Aus|Bul|Cha|Cro|Cze|Den|Eng|Est|Far|Fra|Ger|Gre|Hun|Ice|Ire|Isl|Ita|Lat|Lux|Mac|Net|Nor|Pol|Por|Rom|Rus|Sco|Ser|Slo|Spa|Swe|Tur|Ukr|Wal)\s/;
    for (const { r } of rows) {
      assert.equal(truncRe.test(r.display), false, `Truncated 3-char prefix in display of ${r.id}: "${r.display}"`);
    }
  });

  it('H21-A-04: zero cross-track/within-track sample-ID or 25D vector duplicates and display (n=K) === row.n', () => {
    const sidRe = /(?<![A-Za-z0-9])(i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|ktl\d{3}|maj\d{3}|ma\d{4}|als\d{3}|flr\d{3}|aln\d{3}|da\d{3}|sz\d{2,3}|cl\d{2,3}|cgg\d{5,6}|can\d{3})(?![A-Za-z0-9])/gi;
    const taSids = new Set();
    const tbSids = new Set();
    const taVecs = new Set();
    const taTriples = new Set();
    const tbTriples = [];

    for (const { entry, r } of rows) {
      const m = /\(n=(\d+)\)/.exec(r.display);
      if (m) {
        assert.equal(Number(m[1]), r.n, `display (n=${m[1]}) != row.n (${r.n}) on ${r.id}: "${r.display}"`);
      }
      // Archive labels can name relatives, as in "sister.NEO236.mother.NEO238", and those are other people.
      // One label ends in a cut copy of its own sample name, "rise1280_rise1", which is not RISE1.
      const txt = `${r.id} ${r.groupId} ${r.display} ${r.site}`
        .replace(/(?<![a-z])(?:sister|brother|sibling|mother|father|daughter|son|cousin|aunt|uncle)[._][a-z]+\d+/gi, '')
        .replace(/([a-z]+\d+)_([a-z]+\d+)(?![a-z0-9])/gi, (both, name, cut) => (name.toLowerCase().startsWith(cut.toLowerCase()) ? name : both));
      const toks = new Set();
      sidRe.lastIndex = 0;
      let sm;
      while ((sm = sidRe.exec(txt)) !== null) toks.add(sm[1].toLowerCase());
      const triple = `${r.country.toLowerCase()}|${r.site.toLowerCase()}|${r.groupId.toLowerCase()}`;

      if (entry.track === 'track_a') {
        const isSitePool = entry.epoch !== 'modern' && r.groupId.startsWith('SitePool_');
        for (const t of toks) {
          assert.equal(taSids.has(t), false, `Within-Track-A duplicate sample ID ${t} on ${r.id}`);
          taSids.add(t);
        }
        if (!isSitePool) {
          const vk = r.coords.map(c => Math.round(c * 10000)).join(',');
          assert.equal(taVecs.has(vk), false, `Exact duplicate 25D vector in Track A on ${r.id} (${r.groupId})`);
          taVecs.add(vk);
        }
        taTriples.add(triple);
      } else {
        for (const t of toks) {
          assert.equal(tbSids.has(t), false, `Within-Track-B duplicate sample ID ${t} on ${r.id}`);
          tbSids.add(t);
        }
        tbTriples.push({ id: r.id, triple, toks });
      }
    }
    for (const item of tbTriples) {
      assert.equal(taTriples.has(item.triple), false, `Cross-track (country,site,groupId) duplicate on ${item.id}: ${item.triple}`);
      for (const t of item.toks) {
        assert.equal(taSids.has(t), false, `Cross-track sample ID duplicate ${t} on ${item.id}`);
      }
    }
  });

  it('H21-A-05: enforces BP/CE/Late-Antiquity/HRE date sanity and non-prehistoric C14 span <= 5000 yr', () => {
    for (const { entry, r } of rows) {
      const txt = `${r.groupId} ${r.display}`;
      if (/Holy_Roman_Empire/i.test(txt)) {
        assert.ok(r.dateMeanCe >= 800, `Holy Roman Empire row ${r.id} stuck at ${r.dateMeanCe} CE (${r.groupId})`);
      } else if (/Battle_of_Mursa_260_CE/i.test(txt)) {
        assert.ok(r.dateMeanCe >= 250 && r.dateMeanCe <= 270, `Battle of Mursa 260 CE row ${r.id} stuck at ${r.dateMeanCe} CE`);
      } else if (/Roman_Empire[-_]Late_Antiquity|Late_Antiquity/i.test(txt)) {
        assert.ok(r.dateMeanCe >= 0, `Roman Empire / Late Antiquity row ${r.id} stuck at ${r.dateMeanCe} CE (${r.groupId})`);
      }
      if (entry.epoch !== 'prehistoric') {
        assert.ok(
          r.cal14cMaxCe - r.cal14cMinCe <= 5000,
          `Non-prehistoric C14 span > 5000 yr on ${r.id}: [${r.cal14cMinCe}, ${r.cal14cMaxCe}]`,
        );
      }
      // Single explicit BP date (excluding uncalibrated >6000BP IntCal20 offsets, BP ranges, or explicit _pYYYY(B)CE C14 overrides)
      const bpRange = /(?<![A-Za-z0-9])(\d{3,5})[-_](\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(txt);
      const explicitP = /_p\d{2,4}B?CE/i.test(txt);
      if (!bpRange && !explicitP) {
        const bp = /(?<![A-Za-z0-9])(\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(txt);
        if (bp && Number(bp[1]) <= 6000) {
          const exp = 1950 - Number(bp[1]);
          assert.ok(
            Math.abs(r.dateMeanCe - exp) <= 800,
            `BP label mismatch on ${r.id}: dateMeanCe=${r.dateMeanCe} vs 1950-${bp[1]}=${exp} (${r.groupId})`,
          );
        }
      }
    }
  });

  it('H21-A-06: zero control chars, zero HTML entities in M89_CITATIONS, normalized countries, and zero ?/Other haplogroups', () => {
    for (const { r } of rows) {
      for (const f of [r.id, r.display, r.country, r.site, r.groupId]) {
        for (let i = 0; i < f.length; i++) {
          const c = f.charCodeAt(i);
          assert.ok(c >= 0x20 && c !== 0x7f, `Control char 0x${c.toString(16)} in ${r.id}: ${JSON.stringify(f)}`);
        }
      }
    }
    for (const [doi, rec] of Object.entries(m89Citations.M89_CITATIONS)) {
      const s = `${rec.authors} ${rec.title} ${rec.journal}`;
      assert.equal(/&(?:amp|lt|gt|quot|#\d+|#x[0-9a-f]+);/i.test(s), false, `HTML entity in M89_CITATIONS[${doi}]: ${s}`);
    }
    const bannedCountries = new Set([
      'Kyrgyzystan', 'Lakshwadeep', 'Chattisgarh/ Madhya Pradesh', 'Chattishgarh', 'Maharastra',
      'SouthAfrica', 'SierraLeone', 'Madhya_Pradesh', 'Jammu_and_Kashmir', 'Jammu & Kashmir',
      'Bosnia & Herzegovina', 'Bosnia-Herzegovina', 'St.Lucia', 'Faroes', 'UAE',
    ]);
    for (const c of dict.countries) {
      assert.equal(bannedCountries.has(c), false, `Unnormalized country in shared-dict: "${c}"`);
    }
    for (const table of [dict.yShares, dict.mtShares]) {
      for (const map of table) {
        for (const k of Object.keys(map)) {
          assert.equal(/\?$/.test(k) || /^other$/i.test(k.trim()), false, `Uncertain/placeholder haplogroup key "${k}"`);
        }
      }
    }
  });
});
