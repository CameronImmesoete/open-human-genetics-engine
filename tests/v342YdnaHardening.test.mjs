/**
 * Release v3.4.2 (`m95-5`) Y-DNA Canonical ISOGG-to-SNP Normalization, Modern Single-Male Spike Removal,
 * Doubled Country Prefix Deduplication, and Zero-Other Y-DNA Map Admission Regression Suite.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const g25 = await imp('index.js');
const haplo = await imp('haplogroups.js');
const m89Manifest = await imp('m89Manifest.js');
const m89Loader = await imp('m89Loader.js');
const shardDecode = await imp('shardDecode.js');
const corpusShards = await imp('corpusShards.js');

const RAW_ISOGG_RE = /^[A-Z]\d[a-z]\d[a-z]\d|~|\?|\*$/;
const DOUBLED_WORD_PREFIX_RE = /^([A-Z][a-z]+)\s+\1\b/;
const CANONICAL_NON_OTHER_SUBCLADES = new Set(
  haplo.HAPLOGROUP_SUBCLADE_KEY.map(k => k.id).filter(id => id !== 'Other'),
);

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

describe('v3.4.2 m95-5: Canonical ISOGG-to-SNP Y-DNA Normalizer', () => {
  it('exports normalizeYCladeKey and normalizeYSubcladeShares from dist/yCladeNormalizer.js and dist/haplogroups.js', async () => {
    const norm = await imp('yCladeNormalizer.js');
    assert.equal(typeof norm.normalizeYCladeKey, 'function');
    assert.equal(typeof norm.normalizeYSubcladeShares, 'function');
    assert.equal(haplo.normalizeYCladeKey, norm.normalizeYCladeKey);
    assert.equal(haplo.normalizeYSubcladeShares, norm.normalizeYSubcladeShares);

    const cases = [
      ['R1b1a1b1a1a2a1a1a1*', 'R1b-DF27'],
      ['R1b1a1b1a1a2a1a1a1', 'R1b-DF27'],
      ['R1b1a1b1a1a1b1a1a', 'R1b-U106'],
      ['R1b1a1b1a1a1*', 'R1b-U106'],
      ['R1b1a1b1a1a2c1', 'R1b-L21'],
      ['R-DF13', 'R1b-L21'],
      ['R1b1a1b1a1a2b1', 'R1b-U152'],
      ['R-L2', 'R1b-U152'],
      ['R1b1a1b1b3a1a', 'R1b-Z2103'],
      ['R1b1a1b1a1a2', 'R1b-Other'],
      ['R-P312', 'R1b-Other'],
      ['R1b-M269', 'R1b-Other'],
      ['R1a1a1b2a1a2c2d1~', 'R1a-Z93'],
      ['R1a1a1b1a1a1c1g1~', 'R1a-M458'],
      ['R1a1a1b1a2b3a', 'R1a-Z280'],
      ['R1a1a1b1a3a1', 'R1a-Z284'],
      ['I1a2a1a1a5a1a2a~', 'I1-M253'],
      ['I1', 'I1-M253'],
      ['I2a1a1b1~', 'I2a1a-M26'],
      ['I2a1a2b1a1', 'I2a-L621'],
      ['I2a1b1a1a1', 'I2a2a-M223'],
      ['I2a2-L699', 'I2a2a-M223'],
      ['J1a2a1a2d2b2b2c4b1c3a1a1~', 'J1'],
      ['J2a1a4b', 'J2a'],
      ['J2b2a1a1a1b~', 'J2b-L283'],
      ['E1b1b1a1b1a6a1~', 'E-V13'],
      ['E1b1b1b1a1', 'E-M81'],
      ['E1b1a1a1a2a1a2a', 'E-M2'],
      ['E1b1b1b2a1a~', 'E-Other'],
      ['E-M78', 'E-Other'],
      ['E-M123', 'E-Other'],
      ['G2a2b2a1a1b', 'G2a'],
      ['N1a1a1a1a3a2', 'N1c-Tat'],
      ['N3a3a-L550', 'N1c-Tat'],
      ['Q1b1a1a1e1a', 'Q-M3'],
      ['Q1b1a3a~', 'Q'],
      ['Q-L54', 'Q'],
      ['O2a2b1a1a1a4a1', 'O2-M122'],
      ['O3a2c1a', 'O2-M122'],
      ['O1b1a1a1', 'O1b-M268'],
      ['O1a1a1a2b', 'O1a-M119'],
      ['C2a1a', 'C2-M217'],
      ['C3f1', 'C2-M217'],
      ['Cα1b1b2c', 'C2-M217'],
      ['C1a2', 'C1-F3393'],
      ['D1a1a1a', 'D1a-M174'],
      ['D', 'D1a-M174'],
      ['T1a1a1b2b', 'T'],
      ['L1a2a', 'L-M20'],
      ['H1a1a4b1', 'H-M69'],
      ['R2a2a', 'R2-M479'],
      ['B2a1a1a1a2', 'B-M60'],
      ['A1b1b2a', 'A-M13'],
      ['M1a1a2a1', 'M-P256', 'southeast_asia'],
      ['S1a1b1d', null, 'europe'],
      ['M1', null, 'europe'],
      ['H2', null],
      ['H2c1a~', null],
      ['10847', null],
      ['SB604A2_S2_L002', null],
      ["can't", null],
      ['CT', null],
      ['F', null],
      ['Other', null],
      ['?', null],
      ['M269', null],
      ['L51', null],
      ['L21', null],
      ['S145', null],
      ['L2', null],
      ['M2', null],
      ['L283', null],
      ['M241', null],
      ['Z600', null],
      ['J2a-Z600', 'J2a'],
      ['G-M241', null],
      ['R-Z93', 'R1a-Z93'],
      ['R-Z94', 'R1a-Z93'],
      ['R-Z92', 'R1a-Z280'],
      ['R-L260', 'R1a-M458'],
      ['Q1b1a2-Z780', 'Q-M3'],
      ['Q1a3a-M3', 'Q-M3'],
      ['S-B254', 'M-P256', 'global'],
      ['M-M186', 'M-P256', 'europe'],
      ['__proto__', null],
      ['constructor', null],
      ['prototype', null],
    ];
    for (const [raw, exp, scope] of cases) {
      assert.equal(norm.normalizeYCladeKey(raw, scope), exp, `normalizeYCladeKey(${raw}, ${scope})`);
    }

    const merged = norm.normalizeYSubcladeShares({
      'R1b1a1b1a1a2a1a1a1*': 0.3,
      'R1b1a1b1a1a2a2a~': 0.2,
      'R1b1a1b1a1a1b1a1a': 0.3,
      '10847': 0.2,
    });
    assert.ok(merged);
    assert.deepEqual(Object.keys(merged).sort(), ['R1b-DF27', 'R1b-U106']);
    assert.ok(Math.abs(merged['R1b-DF27'] - 0.625) < 1e-4);
    assert.ok(Math.abs(merged['R1b-U106'] - 0.375) < 1e-4);
    assert.ok(Math.abs(merged['R1b-DF27'] + merged['R1b-U106'] - 1.0) < 1e-3);
    assert.equal(norm.normalizeYSubcladeShares({ Other: 1, CT: 0.5, '10847': 0.5 }), undefined);
    assert.equal(
      norm.normalizeYSubcladeShares(
        { 'R1b1a1b1a1a2a1a1a1*': 1 },
        { epoch: 'modern', n: 10, clearModernSingleCladeSpike: true },
      ),
      undefined,
    );
    assert.equal(norm.isRawLongIsoggYClade('R1b1a1b1a1a2a1a1a1'), true);
    assert.equal(norm.isRawLongIsoggYClade('R1b-DF27'), false);
    assert.equal(norm.dedupeLeadingCountryPrefix('France France Basque (n=10)', 'France'), 'France Basque (n=10)');
    assert.equal(
      norm.dedupeLeadingCountryPrefix('Central African Republic Central African Republic Biaka (n=6)', 'Central African Republic'),
      'Central African Republic Biaka (n=6)',
    );
    assert.equal(norm.dedupeLeadingCountryPrefix('France France', 'France'), 'France');
    assert.equal(norm.dedupeLeadingCountryPrefix('France France.LN.SG_p3300BCE (n=3)', 'France'), 'France.LN.SG_p3300BCE (n=3)');
    assert.equal(norm.dedupeLeadingCountryPrefix('France  France Basque', 'France'), 'France Basque');
    assert.equal(norm.dedupeLeadingCountryPrefix('United Kingdom United Kingdom.LN', 'United Kingdom'), 'United Kingdom.LN');
    assert.equal(norm.dedupeLeadingCountryPrefix('South Africa South Africa_2000BP', 'South Africa'), 'South Africa_2000BP');

    // CRS-V342-06: post-quantization modern spike & Other>=0.99 boundary
    assert.equal(
      norm.normalizeYSubcladeShares(
        { 'R1b-DF27': 0.99999, 'R1b-U106': 0.00001 },
        { epoch: 'modern', n: 10, clearModernSingleCladeSpike: true },
      ),
      undefined,
    );
    assert.equal(
      norm.normalizeYSubcladeShares(
        { Other: 0.98996, 'R1b-U106': 0.00502, 'I1-M253': 0.00502 },
        { preserveMinorOther: true },
      ),
      undefined,
    );
    // Prototype-pollution keys & zero -0 check
    const safeShares = norm.normalizeYSubcladeShares({ __proto__: 0.5, constructor: 0.2, 'R1b-DF27': 0.5, 'R1b-U106': 0.5 });
    assert.deepEqual(safeShares, { 'R1b-DF27': 0.5, 'R1b-U106': 0.5 });
    for (const v of Object.values(safeShares)) assert.equal(Object.is(v, -0), false);

    // CRS-V342-02: linear O(L) ReDoS immunity on 40k trailing punctuation & multiline colons
    const t0 = performance.now();
    assert.equal(norm.normalizeYCladeKey('R1b' + '.'.repeat(40_000) + 'x'), 'R1b-Other');
    assert.equal(norm.normalizeYCladeKey('~'.repeat(40_000) + 'a'), null);
    assert.equal(norm.normalizeYCladeKey(':'.repeat(40_000) + '\nx'), null);
    assert.ok(performance.now() - t0 < 200, 'normalizeYCladeKey must stay strictly linear O(L)');
  });
});

describe('v3.4.2 m95-5 + H22-A-06: All 93 M89 .ohge v2 Shards Y-DNA & Display Hygiene', () => {
  it('contains 0 raw ISOGG keys, 0 Other>=0.99 rows, 0 modern n>=2 single-clade spikes, and 0 doubled country prefixes', () => {
    const { dict, rows } = loadAllDecodedM89Rows();
    assert.equal(rows.length, 25745);

    for (const sh of dict.yShares) {
      for (const k of Object.keys(sh)) {
        assert.equal(RAW_ISOGG_RE.test(k), false, `Raw ISOGG/tilde/wildcard Y key in sharedDict: ${k}`);
        assert.equal(CANONICAL_NON_OTHER_SUBCLADES.has(k), true, `Non-canonical Y key in sharedDict: ${k}`);
      }
    }

    const byDisplay = new Map();
    for (const { entry, r } of rows) {
      let arr = byDisplay.get(r.display);
      if (!arr) { arr = []; byDisplay.set(r.display, arr); }
      arr.push({ entry, r });
      assert.equal(
        DOUBLED_WORD_PREFIX_RE.test(r.display),
        false,
        `Doubled word prefix on ${r.id}: "${r.display}"`,
      );
      assert.equal(
        r.display.startsWith(`${r.country} ${r.country} `),
        false,
        `Doubled country prefix on ${r.id}: "${r.display}"`,
      );
      if (!r.ySubcladeShares) continue;
      const ks = Object.keys(r.ySubcladeShares);
      for (const k of ks) {
        assert.equal(RAW_ISOGG_RE.test(k), false, `Raw ISOGG key "${k}" on ${r.id}`);
        assert.equal(CANONICAL_NON_OTHER_SUBCLADES.has(k), true, `Non-canonical Y key "${k}" on ${r.id}`);
      }
      if (entry.epoch === 'modern' && r.n >= 2 && ks.length === 1) {
        assert.fail(`Modern n>=2 single-clade 100% Y-DNA spike on ${r.id} (${r.display}): ${ks[0]}`);
      }
      const macro = haplo.rollupSubcladesToMacro(r.ySubcladeShares);
      const anc = haplo.rollupSubcladesToAncestral(r.ySubcladeShares);
      assert.ok((macro.Other ?? 0) < 0.99, `Macro Other>=0.99 on ${r.id}`);
      assert.ok((anc.Other ?? 0) < 0.99, `Ancestral Other>=0.99 on ${r.id}`);
    }

    // Specific live-caught Basque, Orcadian, Japanese, Ami, Uyghur, and Biaka regression checks (CODE-V350-05)
    for (const disp of [
      'France Basque (n=10)',
      'United Kingdom Orkney (Scotland) Orcadian (n=10)',
      'Japan Japanese (n=6)',
      'Taiwan Ami (n=10)',
      'China Yili Uyghur (n=5)',
    ]) {
      const hits = byDisplay.get(disp) ?? [];
      assert.ok(hits.length > 0, `Expected cohort "${disp}" present`);
      for (const hit of hits) {
        assert.equal(hit.r.ySubcladeShares, undefined, `Incomplete modern spike "${disp}" (${hit.r.id}) must have cleared ySubcladeShares`);
        assert.equal(Array.isArray(hit.r.coords) && hit.r.coords.length === 25, true, `"${disp}" (${hit.r.id}) must retain 25D G25 coords`);
      }
    }
    const biaka = rows.find(({ entry, r }) => entry.epoch === 'modern' && r.country === 'Central African Republic' && /Biaka/i.test(r.display));
    assert.ok(biaka, 'Expected Central African Republic Biaka modern cohort present');
    assert.equal(biaka.r.display.startsWith('Central African Republic Central African Republic'), false);
  });
});

describe('v3.4.2 m95-5: Runtime Y-DNA Map Builders & Shard Decoder Firewall', () => {
  it('excludes Other>=0.99 rows and normalizes raw ISOGG inputs for Basque and Orcadian across all Y-DNA map modes', async () => {
    const eur = await corpusShards.loadRegionShard('europe');
    const syntheticOrcadian = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'test_orcadian_isogg',
      rawKey: 'Scottish_Orkney_Test',
      display: 'United Kingdom - Orkney (Scotland) Orcadian',
      country: 'United Kingdom',
      worldScope: 'europe',
      lat: 59.0,
      lon: -3.0,
      n: 10,
      ySubcladeShares: { R1b1a1b1a1a1b1a1a: 1.0 },
    };
    const syntheticBasque = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'test_basque_isogg',
      rawKey: 'French_Basque_Test',
      display: 'France - Basque',
      country: 'France',
      worldScope: 'europe',
      lat: 43.3,
      lon: -1.3,
      n: 10,
      ySubcladeShares: { 'R1b1a1b1a1a2a1a1a1*': 1.0 },
    };
    const syntheticOtherOnly = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'test_other_only',
      rawKey: 'Other_Only_Test',
      display: 'Other Only Cohort',
      country: 'Germany',
      worldScope: 'europe',
      lat: 51.0,
      lon: 10.0,
      n: 10,
      ySubcladeShares: { Other: 1.0 },
    };

    for (const gran of ['macro', 'subclade', 'ancestral']) {
      const pts = haplo.computeHaplogroupMapPoints('modern', gran, 'europe', {
        worldScope: 'europe',
        extraModern: [...eur.modernPopulations, syntheticOrcadian, syntheticBasque, syntheticOtherOnly],
      });
      assert.equal(pts.some(p => p.id === 'test_other_only'), false, `Other=100% row leaked in ${gran}`);
      for (const pt of pts) {
        const otherSlice = pt.slices.find(s => s.key === 'Other')?.share ?? 0;
        assert.ok(otherSlice < 0.99, `Other>=0.99 leaked in ${gran} on ${pt.id}`);
        for (const sl of pt.slices) {
          assert.equal(RAW_ISOGG_RE.test(sl.key), false, `Raw ISOGG key "${sl.key}" leaked in ${gran} on ${pt.id}`);
        }
      }
      const orc = pts.find(p => p.id === 'test_orcadian_isogg');
      const bsq = pts.find(p => p.id === 'test_basque_isogg');
      assert.ok(orc && bsq);
      if (gran === 'subclade') {
        assert.equal(orc.dominantClade, 'R1b-U106');
        assert.equal(bsq.dominantClade, 'R1b-DF27');
      } else if (gran === 'ancestral') {
        assert.equal(orc.dominantClade, 'Germanic');
        assert.equal(bsq.dominantClade, 'Iberian & Vasconic');
      } else {
        assert.equal(orc.dominantClade, 'R1b');
        assert.equal(bsq.dominantClade, 'R1b');
      }

      const mapRes = g25.computePredominantYdnaMap('modern', 'europe', {
        granularity: gran,
        worldScope: 'europe',
        extraModern: [...eur.modernPopulations, syntheticOrcadian, syntheticBasque, syntheticOtherOnly],
        gridSize: { cols: 48, rows: 32 },
      });
      assert.equal(mapRes.points.some(p => p.id === 'test_other_only'), false, `Other=100% leaked into predominant map (${gran})`);
      for (const pt of mapRes.points) {
        const otherSlice = pt.slices.find(s => s.key === 'Other')?.share ?? 0;
        assert.ok(otherSlice < 0.99, `Predominant Y-DNA map (${gran}) admitted Other>=0.99 on ${pt.id}`);
      }
    }

    // Verify regional ancient Other=100% rows (e.g. a17_cop_eu_718) are also filtered out of Y-DNA maps
    const ancPts = haplo.computeHaplogroupMapPoints('copper_bronze', 'subclade', 'europe', {
      worldScope: 'europe',
      extraAncient: eur.ancientCohorts,
    });
    for (const pt of ancPts) {
      const otherSlice = pt.slices.find(s => s.key === 'Other')?.share ?? 0;
      assert.ok(otherSlice < 0.99, `Ancient Other>=0.99 leaked on ${pt.id}`);
    }

    // Verify shardDecode normalizes raw ISOGG keys and drops Other-only shares at decode time
    const zeroVecB64 = Buffer.alloc(50).toString('base64');
    const decodedMod = shardDecode.decodeModernShardTsv({
      scope: 'europe',
      tPrefix: ['Test'],
      tCountry: ['France'],
      tModParent: ['Western & Central European'],
      tModSub: ['Iberian & Basque'],
      tCit: ['olalde2019'],
      tYShare: [{ 'R1b1a1b1a1a2a1a1a1~': 1 }, { Other: 1 }],
      vectorsB64: Buffer.alloc(100).toString('base64'),
      tsv: '0~Basque\t0\t0\t0\t43300\t-1300\t10\t0\tmod_t0\t0\n0~Other\t0\t0\t0\t43400\t-1200\t10\t0\tmod_t1\t1',
    });
    assert.deepEqual(decodedMod[0].ySubcladeShares, { 'R1b-DF27': 1 });
    assert.equal(decodedMod[1].ySubcladeShares, undefined);

    // CRS-V342-04: decodeAncientShardTsv never leaks raw ISOGG/garbage keys via Other fallback
    const decodedAnc = shardDecode.decodeAncientShardTsv({
      scope: 'europe',
      tPrefix: ['Test'],
      tCountry: ['France'],
      tAncParent: ['Bell Beaker'],
      tAncSub: ['Bell Beaker'],
      tDate: ['2400-2000 BCE'],
      tCit: ['olalde2018'],
      tPreset: ['europe_copper_bronze'],
      tYShare: [
        { Other: 0.995, 'R1b1a1b1a1a2a1a1a1*': 0.005 },
        { Other: 0.5, '10847': 0.5 },
        { Other: 0 },
      ],
      vectorsB64: Buffer.alloc(150).toString('base64'),
      tsv: [
        '0~Anc0\t0\t0\t0\t0\t1\t43300\t-1300\t0\t0\t0\t0\tanc_t0',
        '0~Anc1\t0\t0\t0\t0\t1\t43400\t-1200\t0\t0\t0\t1\tanc_t1',
        '0~Anc2\t0\t0\t0\t0\t1\t43500\t-1100\t0\t0\t0\t2\tanc_t2',
      ].join('\n'),
    });
    assert.deepEqual(decodedAnc[0].ySubcladeShares, { Other: 1 });
    assert.deepEqual(decodedAnc[0].yHaplogroups, ['Other']);
    assert.deepEqual(decodedAnc[1].ySubcladeShares, { Other: 1 });
    assert.equal(decodedAnc[2].ySubcladeShares, undefined);
    void zeroVecB64;
  });
});
