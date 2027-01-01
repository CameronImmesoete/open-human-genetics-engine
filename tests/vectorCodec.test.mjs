import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { constants as zlibConstants, deflateRawSync, inflateRawSync } from 'node:zlib';

import * as g25 from '../dist/index.js';
import {
  createLazyG25VectorDecoder,
  decodeDeltaZigZagVarintPolygons,
  decodeG25VectorsFromBase64,
  decodeSingleG25Vector,
  DELTA_ZIGZAG_POLY_MAGIC,
  encodeDeltaZigZagVarintPolygons,
  encodeG25VectorsToBase64,
  G25_BYTES_PER_VECTOR,
  G25_INT16_SCALE,
  G25_MAX_ABS_COORD,
} from '../dist/vectorCodec.js';
import {
  decodeBase64ToBytes,
  decodeUtf8Bytes,
  inflateRaw,
  inflateRawBase64,
} from '../dist/inflateRaw.js';
import {
  decodeAncientShardTsv,
  decodeCompressedShardPayload,
  decodeDeltaZigZagG25Vectors,
  decodeModernShardTsv,
  decodeRawKeySpec,
  formatShardDisplay,
  SHARD_COORD_SCALE,
  SHARD_PAYLOAD_MAGIC,
  slugifyShardToken,
} from '../dist/shardDecode.js';

describe('Int16 Base64 fixed-point G25 vector codec (src/vectorCodec.ts)', () => {
  it('round-trips real modern & ancient G25 vectors (including Sub-Saharan PC1 ~ -0.64) within 1.25e-5 per axis', () => {
    assert.equal(G25_INT16_SCALE, 40_000);
    assert.equal(G25_MAX_ABS_COORD, 0.8);
    assert.equal(G25_BYTES_PER_VECTOR, 50);

    const sampleVecs = [
      ...g25.MODERN_POPULATIONS.map(p => p.coords),
      ...g25.ANCIENT_COHORTS.slice(0, 60).map(c => c.coords),
    ];
    const b64 = encodeG25VectorsToBase64(sampleVecs);
    assert.equal(b64.length % 4, 0);

    const decoded = decodeG25VectorsFromBase64(b64, sampleVecs.length);
    assert.equal(decoded.length, sampleVecs.length);

    let maxErr = 0;
    for (let i = 0; i < sampleVecs.length; i++) {
      assert.equal(decoded[i].length, g25.G25_DIMENSIONS);
      for (let k = 0; k < g25.G25_DIMENSIONS; k++) {
        const err = Math.abs(decoded[i][k] - sampleVecs[i][k]);
        if (err > maxErr) maxErr = err;
        assert.ok(err <= 1.25e-5 + 1e-12, `quantization error ${err} exceeded 1.25e-5 at vec ${i} axis ${k}`);
      }
    }
    assert.ok(maxErr <= 1.25e-5 + 1e-12);

    // Re-encoding decoded vectors must be bit-for-bit idempotent
    const b64Second = encodeG25VectorsToBase64(decoded);
    assert.equal(b64Second, b64);
  });

  it('handles empty, boundary (+/-0.80), and all Base64 padding remainders (0, 1, 2 bytes) plus O(1) single-vector decode', () => {
    assert.equal(encodeG25VectorsToBase64([]), '');
    assert.deepEqual(decodeG25VectorsFromBase64('', 0), []);

    const edgeVec = Array.from({ length: 25 }, (_, i) => {
      if (i === 0) return -0.8;
      if (i === 1) return 0.8;
      if (i === 2) return 0;
      if (i === 3) return -0.000025;
      if (i === 4) return 0.000025;
      return Number((((i - 12) / 20) * 0.5).toFixed(6));
    });

    // Test counts 1..7 to exercise all byte-length mod 3 remainders (50%3=2, 100%3=1, 150%3=0, etc.)
    for (const count of [1, 2, 3, 4, 5, 6, 7]) {
      const vecs = Array.from({ length: count }, (_, idx) =>
        edgeVec.map((v, k) => Math.max(-0.8, Math.min(0.8, v + (idx * 0.001 - k * 0.0001)))),
      );
      const b64 = encodeG25VectorsToBase64(vecs);
      const all = decodeG25VectorsFromBase64(b64, count);
      assert.equal(all.length, count);
      for (let i = 0; i < count; i++) {
        const single = decodeSingleG25Vector(b64, i, count);
        assert.deepEqual(single, all[i]);
        const singleAuto = decodeSingleG25Vector(b64, i);
        assert.deepEqual(singleAuto, all[i]);
      }
    }

    // Lazy decoder memoizes the decoded array
    const b64Lazy = encodeG25VectorsToBase64([edgeVec, edgeVec]);
    const getLazy = createLazyG25VectorDecoder(b64Lazy, 2);
    const first = getLazy();
    const second = getLazy();
    assert.strictEqual(first, second);
    assert.equal(first.length, 2);
    assert.equal(first[0][0], -0.8);
    assert.equal(first[0][1], 0.8);
  });

  it('fails closed on out-of-range coordinates, NaN/Infinity, wrong dimensions, truncated/corrupted Base64, and bad indices', () => {
    const validVec = new Array(25).fill(0.05);

    const overMax = [...validVec];
    overMax[0] = 0.8001;
    assert.throws(() => encodeG25VectorsToBase64([overMax]), RangeError);

    const underMin = [...validVec];
    underMin[4] = -0.85;
    assert.throws(() => encodeG25VectorsToBase64([underMin]), RangeError);

    const withNaN = [...validVec];
    withNaN[12] = Number.NaN;
    assert.throws(() => encodeG25VectorsToBase64([withNaN]), RangeError);

    const withInf = [...validVec];
    withInf[24] = Number.POSITIVE_INFINITY;
    assert.throws(() => encodeG25VectorsToBase64([withInf]), RangeError);

    assert.throws(() => encodeG25VectorsToBase64([validVec.slice(0, 24)]), RangeError);
    assert.throws(() => encodeG25VectorsToBase64([[...validVec, 0]]), RangeError);

    const b64 = encodeG25VectorsToBase64([validVec, validVec]);

    // Truncated / misaligned / wrong count
    assert.throws(() => decodeG25VectorsFromBase64(b64.slice(0, -1), 2), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(b64.slice(0, -4), 2), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(b64, 1), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(b64, 3), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(b64, -1), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(b64, 1.5), RangeError);

    // Invalid Base64 alphabet characters (ASCII symbol and non-ASCII)
    assert.throws(() => decodeG25VectorsFromBase64(`!${b64.slice(1)}`, 2), RangeError);
    assert.throws(() => decodeG25VectorsFromBase64(`\u00e9${b64.slice(1)}`, 2), RangeError);

    // Illegal interior '=' padding
    const badPad = `${b64.slice(0, 10)}=${b64.slice(11)}`;
    assert.throws(() => decodeG25VectorsFromBase64(badPad, 2), RangeError);

    // Non-canonical trailing bits on 1-padding ('=') and 2-padding ('==') payloads
    const oneVecB64 = encodeG25VectorsToBase64([validVec]); // 50 bytes -> 68 chars ending in '='
    assert.equal(oneVecB64.endsWith('='), true);
    const badTrail1 = `${oneVecB64.slice(0, -2)}B=`; // 'B' has low 2 bits = 01 (non-canonical)
    assert.throws(() => decodeG25VectorsFromBase64(badTrail1, 1), RangeError);

    const twoVecB64 = encodeG25VectorsToBase64([validVec, validVec]); // 100 bytes -> 136 chars ending in '=='
    assert.equal(twoVecB64.endsWith('=='), true);
    const badTrail2 = `${twoVecB64.slice(0, -3)}B==`; // 'B' has low 4 bits != 0 (non-canonical)
    assert.throws(() => decodeG25VectorsFromBase64(badTrail2, 2), RangeError);

    // Single-vector decode bounds and validation
    assert.throws(() => decodeSingleG25Vector(b64, -1), RangeError);
    assert.throws(() => decodeSingleG25Vector(b64, 2), RangeError);
    assert.throws(() => decodeSingleG25Vector(b64, 0, 1), RangeError);
    assert.throws(() => decodeSingleG25Vector(b64, 0.5), RangeError);
    assert.throws(() => decodeSingleG25Vector('AAAA', 0), RangeError); // 3 bytes, not a multiple of 50
  });
});

describe('Compact TSV shard decoder (src/shardDecode.ts)', () => {
  it('round-trips modern and ancient TSV payloads with prefix interning, Khoisan click pipes, scaled lat/lon, and deterministic IDs', () => {
    assert.equal(SHARD_COORD_SCALE, 1000);
    assert.equal(formatShardDisplay('Alsatian_Bas-Rhin_(n=44)'), 'Alsatian Bas-Rhin');
    assert.equal(slugifyShardToken('Éire / West-Flanders', 32), 'eire_west_flanders');
    assert.equal(slugifyShardToken('---', 16), 's');
    assert.equal(decodeRawKeySpec('0~I1234', ['Germany_BellBeaker']), 'Germany_BellBeaker_I1234');
    assert.equal(decodeRawKeySpec('0~', ['Standalone']), 'Standalone');
    assert.equal(decodeRawKeySpec('||Xegwi_(n=3)', []), '||Xegwi_(n=3)');

    // Empty TSV returns empty array cleanly
    assert.deepEqual(
      decodeModernShardTsv({
        scope: 'europe',
        tPrefix: [],
        tCountry: [],
        tModParent: [],
        tModSub: [],
        tCit: [],
        vectorsB64: '',
        tsv: '',
      }),
      [],
    );
    assert.deepEqual(
      decodeAncientShardTsv({
        scope: 'europe',
        tPrefix: [],
        tCountry: [],
        tAncParent: [],
        tAncSub: [],
        tDate: [],
        tCit: [],
        tPreset: [],
        tYShare: [],
        vectorsB64: '',
        tsv: '',
      }),
      [],
    );

    const v1 = g25.MODERN_POPULATIONS[0].coords;
    const v2 = g25.MODERN_POPULATIONS[1].coords;
    const v3 = g25.ANCIENT_COHORTS[0].coords;
    const b64Mod = encodeG25VectorsToBase64([v1, v2, v1]);
    const modTsv = [
      '0~S1\t0\t0\t0\t52500\t13400\t\t0',
      '||Xegwi_(n=3)\t1\t0\t0\t-26205\t28045\t3\t0\txmod_xegwi_override',
      'Belgian_Walloon_Brabant\t0\t0\t0\t50667\t4612\t0\t0\tx',
    ].join('\n');
    const decodedMod = decodeModernShardTsv({
      scope: 'europe',
      tPrefix: ['German_North'],
      tCountry: ['Germany', 'South Africa'],
      tModParent: ['Germanic'],
      tModSub: ['Northwest Germanic (North Sea)'],
      tCit: ['aadr_v66'],
      vectorsB64: b64Mod,
      tsv: modTsv,
    });
    assert.equal(decodedMod.length, 3);
    assert.equal(decodedMod[0].id, 'm17_germany_eu_0');
    assert.equal(decodedMod[0].rawKey, 'German_North_S1');
    assert.equal(decodedMod[0].n, 1);
    assert.equal(decodedMod[0].lat, 52.5);
    assert.equal(decodedMod[0].lon, 13.4);
    assert.equal(decodedMod[1].id, 'xmod_xegwi_override');
    assert.equal(decodedMod[1].rawKey, '||Xegwi_(n=3)');
    assert.equal(decodedMod[1].lat, -26.205);
    assert.equal(decodedMod[1].lon, 28.045);
    assert.equal(decodedMod[1].n, 3);
    assert.equal(decodedMod[2].id, 'xmod_belgian_walloon_brabant');
    assert.equal(decodedMod[2].n, undefined);

    // Ancient TSV including trailing empty fields (\t\t) on last row
    const b64Anc = encodeG25VectorsToBase64([v3, v3, v3]);
    const ancTsv = [
      '0~VK1\t0\t0\t0\t0\t\t55680\t12570\t0\t3\t0\t0',
      'Albania_Medieval_(n=4)\t0\t0\t0\t0\t4\t41330\t19820\t0\t3\t\t\tx',
      '0~VK2\t0\t0\t0\t0\t\t55680\t12570\t0\t2\t\t',
    ].join('\n');
    const decodedAnc = decodeAncientShardTsv({
      scope: 'europe',
      tPrefix: ['Denmark_Viking'],
      tCountry: ['Denmark'],
      tAncParent: ['Viking / Norse'],
      tAncSub: ['Medieval Danish'],
      tDate: ['~950 CE'],
      tCit: ['aadr_v66'],
      tPreset: ['medieval_europe'],
      tYShare: [{ 'I1-M253': 1 }],
      vectorsB64: b64Anc,
      tsv: ancTsv,
    });
    assert.equal(decodedAnc.length, 3);
    assert.equal(decodedAnc[0].id, 'a17_med_eu_0');
    assert.equal(decodedAnc[0].epoch, 'medieval');
    assert.equal(decodedAnc[0].period, 'Medieval');
    assert.deepEqual(decodedAnc[0].models, ['medieval_europe']);
    assert.deepEqual(decodedAnc[0].yHaplogroups, ['I1-M253']);
    assert.equal(decodedAnc[1].id, 'x_med_albania_medieval');
    assert.equal(decodedAnc[1].n, 4);
    assert.deepEqual(decodedAnc[1].models, []);
    assert.equal(decodedAnc[1].ySubcladeShares, undefined);
    // Last row trailing empty fields (\t\t) must NOT be trimmed away
    assert.equal(decodedAnc[2].id, 'a17_mig_eu_2');
    assert.equal(decodedAnc[2].epoch, 'migration');
    assert.deepEqual(decodedAnc[2].models, []);
    assert.equal(decodedAnc[2].ySubcladeShares, undefined);

    // Regression (review-engine-v18 #5): CRLF (\r\n) lines must not corrupt trailing 'x' modern IDs or empty ancient Y-DNA fields
    const crlfMod = decodeModernShardTsv({
      scope: 'europe',
      tPrefix: ['German_North'],
      tCountry: ['Germany'],
      tModParent: ['Germanic'],
      tModSub: ['Northwest Germanic (North Sea)'],
      tCit: ['aadr_v66'],
      vectorsB64: encodeG25VectorsToBase64([v1, v2]),
      tsv: [
        'Belgian_Walloon_Brabant\t0\t0\t0\t50667\t4612\t0\t0\tx',
        '0~S1\t0\t0\t0\t52500\t13400\t\t0',
      ].join('\r\n'),
    });
    assert.equal(crlfMod[0].id, 'xmod_belgian_walloon_brabant');
    assert.equal(crlfMod[1].id, 'm17_germany_eu_1');

    const crlfAnc = decodeAncientShardTsv({
      scope: 'europe',
      tPrefix: ['Denmark_Viking'],
      tCountry: ['Denmark'],
      tAncParent: ['Viking / Norse'],
      tAncSub: ['Medieval Danish'],
      tDate: ['~950 CE'],
      tCit: ['aadr_v66'],
      tPreset: ['medieval_europe'],
      tYShare: [{ 'I1-M253': 1 }],
      vectorsB64: encodeG25VectorsToBase64([v3, v3]),
      tsv: [
        '0~VK_NO_Y\t0\t0\t0\t0\t\t55680\t12570\t0\t2\t\t',
        '0~VK_WITH_Y\t0\t0\t0\t0\t2\t55680\t12570\t0\t3\t0\t0',
      ].join('\r\n'),
    });
    assert.equal(crlfAnc[0].ySubcladeShares, undefined);
    assert.deepEqual(crlfAnc[0].yHaplogroups, []);
    assert.deepEqual(crlfAnc[1].yHaplogroups, ['I1-M253']);
  });

  it('fails closed on corrupted TSV rows, bad prefix indices, invalid coordinates, and out-of-range table indices', () => {
    const b64One = encodeG25VectorsToBase64([g25.MODERN_POPULATIONS[0].coords]);
    assert.throws(() => decodeRawKeySpec('9~foo', ['only0']), RangeError);
    assert.throws(() => decodeRawKeySpec('bad~foo', ['only0']), RangeError);
    // Regression (review-engine-v18 #5): empty/whitespace/signed prefix indices must throw RangeError
    assert.throws(() => decodeRawKeySpec('~foo', ['only0']), RangeError);
    assert.throws(() => decodeRawKeySpec(' 0~foo', ['only0']), RangeError);
    assert.throws(() => decodeRawKeySpec('+0~foo', ['only0']), RangeError);
    assert.throws(() => decodeRawKeySpec('0x0~foo', ['only0']), RangeError);

    const baseMod = {
      scope: 'europe',
      tPrefix: [],
      tCountry: ['Germany'],
      tModParent: ['Germanic'],
      tModSub: ['Northwest Germanic (North Sea)'],
      tCit: ['aadr_v66'],
      vectorsB64: b64One,
    };
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'too\tfew\tcols' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t\t0\t0\t52000\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t 0\t0\t0\t52000\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t5\t0\t0\t52000\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t52000\t\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t95000\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t52.5\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t+52000\t13000\t\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t52000\t13000\t-2\t0' }), RangeError);
    assert.throws(() => decodeModernShardTsv({ ...baseMod, tsv: 'A\t0\t0\t0\t52000\t13000\t 2\t0' }), RangeError);

    const baseAnc = {
      scope: 'europe',
      tPrefix: [],
      tCountry: ['Denmark'],
      tAncParent: ['Viking / Norse'],
      tAncSub: ['Medieval Danish'],
      tDate: ['~950 CE'],
      tCit: ['aadr_v66'],
      tPreset: ['medieval_europe'],
      tYShare: [{ 'I1-M253': 1 }],
      vectorsB64: b64One,
    };
    assert.throws(() => decodeAncientShardTsv({ ...baseAnc, tsv: 'too\tfew\tcols' }), RangeError);
    assert.throws(
      () => decodeAncientShardTsv({ ...baseAnc, tsv: 'A\t0\t0\t0\t0\t0\t55000\t12000\t0\t3\t0\t0' }),
      RangeError,
    );
    assert.throws(
      () => decodeAncientShardTsv({ ...baseAnc, tsv: 'A\t0\t0\t0\t0\t1\t\t12000\t0\t3\t0\t0' }),
      RangeError,
    );
    assert.throws(
      () => decodeAncientShardTsv({ ...baseAnc, tsv: 'A\t0\t0\t0\t0\t1\t55000\t200000\t0\t3\t0\t0' }),
      RangeError,
    );
  });
});

describe('v1.9.0 Core datasets.ts Int16 Base64 + micro-residual exactness & size budget', () => {
  it('restores exact 6-decimal core ancient & modern vectors with 0-ULP round-trip and keeps dist/datasets.js <= 330 KB', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const datasetsBytes = statSync(path.join(repoRoot, 'dist', 'datasets.js')).size;
    assert.ok(
      datasetsBytes <= 330 * 1024,
      `dist/datasets.js is ${datasetsBytes} bytes (${(datasetsBytes / 1024).toFixed(1)} KB), exceeding 330 KB ceiling`,
    );

    const baseAncient = decodeG25VectorsFromBase64(g25.CORE_ANCIENT_VECS_B64, g25.ANCIENT_COHORTS.length);
    const baseModern = decodeG25VectorsFromBase64(g25.CORE_MODERN_VECS_B64, g25.MODERN_POPULATIONS.length);
    assert.equal(baseAncient.length, 511);
    assert.equal(baseModern.length, 190);

    let maxAncientResidual = 0;
    for (let i = 0; i < g25.ANCIENT_COHORTS.length; i++) {
      const exact = g25.ANCIENT_COHORTS[i].coords;
      const quant = baseAncient[i];
      for (let k = 0; k < g25.G25_DIMENSIONS; k++) {
        assert.ok(Number.isFinite(exact[k]));
        const microRound = Math.round(exact[k] * 1_000_000) / 1_000_000;
        assert.equal(exact[k], microRound, `0-ULP 6-decimal exactness mismatch at ancient[${i}][${k}]`);
        const res = Math.abs(exact[k] - quant[k]);
        if (res > maxAncientResidual) maxAncientResidual = res;
        assert.ok(res <= 1.25e-5 + 1e-9, `ancient micro-residual ${res} exceeded half-LSB 1.25e-5 at [${i}][${k}]`);
      }
    }
    assert.ok(maxAncientResidual > 0 && maxAncientResidual <= 1.25e-5 + 1e-9);

    let maxModernResidual = 0;
    for (let i = 0; i < g25.MODERN_POPULATIONS.length; i++) {
      const exact = g25.MODERN_POPULATIONS[i].coords;
      const quant = baseModern[i];
      for (let k = 0; k < g25.G25_DIMENSIONS; k++) {
        assert.ok(Number.isFinite(exact[k]));
        const microRound = Math.round(exact[k] * 1_000_000) / 1_000_000;
        assert.equal(exact[k], microRound, `0-ULP 6-decimal exactness mismatch at modern[${i}][${k}]`);
        const res = Math.abs(exact[k] - quant[k]);
        if (res > maxModernResidual) maxModernResidual = res;
        assert.ok(res <= 1.25e-5 + 1e-9, `modern micro-residual ${res} exceeded half-LSB 1.25e-5 at [${i}][${k}]`);
      }
    }
    assert.ok(maxModernResidual > 0 && maxModernResidual <= 1.25e-5 + 1e-9);

    // Re-encoding exact core vectors to Int16 Base64 reproduces CORE_*_VECS_B64 identically
    assert.equal(
      encodeG25VectorsToBase64(g25.ANCIENT_COHORTS.map(c => c.coords)),
      g25.CORE_ANCIENT_VECS_B64,
    );
    assert.equal(
      encodeG25VectorsToBase64(g25.MODERN_POPULATIONS.map(p => p.coords)),
      g25.CORE_MODERN_VECS_B64,
    );
  });
});

describe('Pure-TS RFC 1951 raw-DEFLATE decoder (src/inflateRaw.ts) & compressed binary shard envelope', () => {
  it('round-trips empty, stored (level 0), fixed-Huffman, dynamic-Huffman (level 9), long RLE/32KB-distance, and pseudo-random payloads identically to Node zlib', () => {
    // 1. Empty payload
    const emptyZ = deflateRawSync(Buffer.alloc(0), { level: 9 });
    assert.deepEqual(inflateRaw(emptyZ), new Uint8Array(0));
    assert.deepEqual(inflateRaw(emptyZ, 0), new Uint8Array(0));
    assert.deepEqual(inflateRawBase64(emptyZ.toString('base64')), new Uint8Array(0));

    // 2. Stored (uncompressed block type 0) including multi-block > 65535 bytes
    const storedInput = new Uint8Array(70_000);
    for (let i = 0; i < storedInput.length; i++) storedInput[i] = (i * 131 + 17) & 0xff;
    const storedZ = deflateRawSync(storedInput, { level: 0 });
    assert.deepEqual(inflateRaw(storedZ), storedInput);

    // 3. Fixed Huffman (block type 1 via Z_FIXED)
    const fixedInput = Buffer.from(
      'Germany_BellBeaker_I0001\t0\t1\t2\t51234\t11456\t1\t0\t0\t0\t0\n'.repeat(120),
      'utf8',
    );
    const fixedZ = deflateRawSync(fixedInput, {
      level: 6,
      strategy: zlibConstants.Z_FIXED,
    });
    assert.deepEqual(Buffer.from(inflateRaw(fixedZ)), fixedInput);

    // 4. Dynamic Huffman (level 9) with > 32 KB distances, 258-byte max matches, and overlapping LZ77 runs
    const dynamicChunks = [];
    for (let i = 0; i < 400; i++) {
      dynamicChunks.push(`Row_${String(i).padStart(4, '0')}\t${'A'.repeat(280)}\t${(i * 97) % 1000}\n`);
    }
    const dynamicInput = Buffer.from(dynamicChunks.join('') + dynamicChunks[0] + dynamicChunks[10], 'utf8');
    const dynamicZ = deflateRawSync(dynamicInput, { level: 9 });
    assert.deepEqual(Buffer.from(inflateRaw(dynamicZ)), dynamicInput);
    assert.deepEqual(Buffer.from(inflateRawBase64(dynamicZ.toString('base64'))), dynamicInput);

    // 5. High-entropy deterministic PRNG payload across levels 0, 1, 6, 9 (exercises stored + dynamic + multi-block)
    const randBuf = new Uint8Array(48_000);
    let seed = 0x12345678;
    for (let i = 0; i < randBuf.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      randBuf[i] = (seed >>> 24) & 0xff;
    }
    for (const level of [0, 1, 6, 9]) {
      const z = deflateRawSync(randBuf, { level });
      assert.deepEqual(inflateRaw(z), randBuf);
    }

    // 6. Huffman-only (no LZ77 matches -> empty distance tree edge case in dynamic blocks)
    const huffOnlyInput = Buffer.from('abracadabra'.repeat(150) + 'xyz0123456789', 'utf8');
    const huffOnlyZ = deflateRawSync(huffOnlyInput, {
      level: 9,
      strategy: zlibConstants.Z_HUFFMAN_ONLY,
    });
    assert.deepEqual(Buffer.from(inflateRaw(huffOnlyZ)), huffOnlyInput);

    // 7. Single-byte and small inputs across all Base64 padding remainders
    for (const len of [0, 1, 2, 3, 4, 5, 17, 63, 257]) {
      const b = new Uint8Array(len);
      for (let i = 0; i < len; i++) b[i] = (i * 29 + 7) & 0xff;
      assert.deepEqual(decodeBase64ToBytes(Buffer.from(b).toString('base64')), b);
      const z = deflateRawSync(b, { level: 9 });
      assert.deepEqual(inflateRawBase64(z.toString('base64')), b);
    }

    // 8. Pure-ES2022 strict UTF-8 decoder across 1-, 2-, 3-, and 4-byte code points
    const utf8Sample = 'ASCII + Éire + Płock + Trøndelag + 中原 + 🧬🚀';
    const utf8Bytes = new Uint8Array(Buffer.from(utf8Sample, 'utf8'));
    assert.equal(decodeUtf8Bytes(utf8Bytes), utf8Sample);
    assert.equal(decodeUtf8Bytes(new Uint8Array(0)), '');
    // Multi-chunk (> 4096 code units) including 4-byte astral pair right at chunk boundary 4095
    const boundaryUtf8 = 'a'.repeat(4095) + '🧬' + 'b'.repeat(10);
    assert.equal(decodeUtf8Bytes(new Uint8Array(Buffer.from(boundaryUtf8, 'utf8'))), boundaryUtf8);
  });

  it('fails closed on corrupt DEFLATE streams, reserved blocks, bad stored NLEN, zip-bomb caps, trailing garbage, bad Base64, and invalid UTF-8', () => {
    // Empty stream & invalid maxOutputBytes
    assert.throws(() => inflateRaw(new Uint8Array(0)), RangeError);
    assert.throws(() => inflateRaw(new Uint8Array([0x03, 0x00]), -1), RangeError);

    // Reserved block type 3 (BFINAL=1, BTYPE=11 -> 0b111 = 0x07)
    assert.throws(() => inflateRaw(new Uint8Array([0x07])), RangeError);

    // Stored block with bad NLEN check (BFINAL=1, BTYPE=00 -> 0x01, LEN=4, NLEN=0)
    assert.throws(() => inflateRaw(new Uint8Array([0x01, 0x04, 0x00, 0x00, 0x00, 1, 2, 3, 4])), RangeError);
    // Stored block truncated header & truncated payload
    assert.throws(() => inflateRaw(new Uint8Array([0x01, 0x04, 0x00])), RangeError);
    assert.throws(() => inflateRaw(new Uint8Array([0x01, 0x04, 0x00, 0xfb, 0xff, 1, 2])), RangeError);

    // Truncated stream (valid deflate with final byte sliced off)
    const validZ = deflateRawSync(Buffer.from('Hello Global25 Population Genetics '.repeat(30), 'utf8'), { level: 9 });
    assert.throws(() => inflateRaw(validZ.subarray(0, validZ.length - 2)), RangeError);

    // Trailing garbage byte appended after valid stream
    const withTrailing = new Uint8Array(validZ.length + 2);
    withTrailing.set(validZ);
    withTrailing[validZ.length] = 0xaa;
    withTrailing[validZ.length + 1] = 0xbb;
    assert.throws(() => inflateRaw(withTrailing), RangeError);

    // Zip-bomb / output limit rejection
    assert.throws(() => inflateRaw(validZ, 16), RangeError);

    // Invalid dynamic header (hlit = 30+257 = 287 > 286): BFINAL=1, BTYPE=10 (0b101), HLIT=30 (0b11110)
    // bits LSB-first: 1, 0, 1, 0, 1, 1, 1, 1 -> 0b11110101 = 0xf5
    assert.throws(() => inflateRaw(new Uint8Array([0xf5, 0x00, 0x00, 0x00])), RangeError);

    // Invalid back-reference distance > outPos in fixed block:
    // BFINAL=1, BTYPE=01 (0b011 = 3 bits), then sym 257 (7-bit code 0000001 -> reversed 1000000), dist 0 (5 bits 00000)
    assert.throws(() => inflateRaw(new Uint8Array([0x03 | (0x40 << 3) & 0xff, 0x02, 0x00])), RangeError);

    // Malformed Base64 inputs
    assert.throws(() => decodeBase64ToBytes('ABC'), RangeError);
    assert.throws(() => decodeBase64ToBytes('!AAA'), RangeError);
    assert.throws(() => decodeBase64ToBytes('AA!A'), RangeError);
    assert.throws(() => decodeBase64ToBytes('AB=='), RangeError); // non-canonical trailing bits
    assert.throws(() => decodeBase64ToBytes('AAB='), RangeError); // non-canonical trailing bits

    // Malformed UTF-8 sequences
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xff])), RangeError);
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xc2])), RangeError);
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xc2, 0x20])), RangeError);
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xe0, 0x80, 0x80])), RangeError); // overlong
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xed, 0xa0, 0x80])), RangeError); // surrogate U+D800
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xf4, 0x90, 0x80, 0x80])), RangeError); // > U+10FFFF
    assert.throws(() => decodeUtf8Bytes(new Uint8Array([0xf0, 0x9f])), RangeError); // truncated 4-byte
  });

  it('round-trips ZigZag-delta byte-plane Int16 vectors and compressed binary shard payloads (G25\\x01) with 0-ULP parity and fail-closed checks', () => {
    const modVecs = [g25.MODERN_POPULATIONS[0].coords, g25.MODERN_POPULATIONS[1].coords];
    const ancVecs = [g25.ANCIENT_COHORTS[0].coords, g25.ANCIENT_COHORTS[1].coords];

    function encodeDeltaZigZag(vecs) {
      const n = vecs.length;
      if (n === 0) return Buffer.alloc(0);
      const hi = Buffer.alloc(n * 25);
      const lo = Buffer.alloc(n * 25);
      let pos = 0;
      for (let k = 0; k < 25; k++) {
        let prev = 0;
        for (let i = 0; i < n; i++) {
          const q = Math.round(vecs[i][k] * G25_INT16_SCALE);
          let diff = q - prev;
          if (diff > 32767) diff -= 65536;
          else if (diff < -32768) diff += 65536;
          prev = q;
          const zz = ((diff << 1) ^ (diff >> 31)) & 0xffff;
          hi[pos] = (zz >>> 8) & 0xff;
          lo[pos] = zz & 0xff;
          pos++;
        }
      }
      return Buffer.concat([hi, lo]);
    }

    // Verify exact 0-ULP identity with decodeG25VectorsFromBase64 (including +/-0.80 extreme jumps)
    const extremeA = new Array(25).fill(-0.8);
    const extremeB = new Array(25).fill(0.8);
    const testVecs = [...modVecs, extremeA, extremeB, ...ancVecs];
    const zzBuf = encodeDeltaZigZag(testVecs);
    const decodedZZ = decodeDeltaZigZagG25Vectors(zzBuf, 0, testVecs.length);
    const refStd = decodeG25VectorsFromBase64(encodeG25VectorsToBase64(testVecs), testVecs.length);
    assert.deepEqual(decodedZZ, refStd);
    assert.deepEqual(decodeDeltaZigZagG25Vectors(new Uint8Array(0), 0, 0), []);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(10), 0, 1), RangeError);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(10), 0, -1), RangeError);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(50), Number.NaN, 1), RangeError);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(50), 0.5, 1), RangeError);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(50), Number.POSITIVE_INFINITY, 1), RangeError);
    assert.throws(() => decodeDeltaZigZagG25Vectors(new Uint8Array(50), -1, 1), RangeError);

    // Full G25\x01 binary envelope round-trip
    const tablesBuf = Buffer.from(
      JSON.stringify({
        p: ['German_North', 'Denmark_Viking'],
        c: ['Germany', 'Denmark'],
        mp: ['Germanic'],
        ms: ['Northwest Germanic (North Sea)'],
        ci: ['aadr_v66'],
        ap: ['Viking / Norse'],
        as: ['Medieval Danish'],
        d: ['~950 CE'],
        pr: ['medieval_europe'],
        y: [{ 'I1-M253': 1 }],
      }),
      'utf8',
    );
    const modTsvBuf = Buffer.from(
      ['0~S1\t0\t0\t0\t52500\t13400\t\t0', '0~S2\t0\t0\t0\t53000\t10000\t5\t0\txmod_canary\t0'].join('\n'),
      'utf8',
    );
    const ancTsvBuf = Buffer.from(
      ['1~VK1\t0\t0\t1\t0\t\t55680\t12570\t0\t3\t0\t0', '1~VK2\t0\t0\t1\t0\t2\t55680\t12570\t0\t3\t\t'].join('\n'),
      'utf8',
    );
    const hdr = Buffer.alloc(24);
    hdr.writeUInt32LE(SHARD_PAYLOAD_MAGIC, 0);
    hdr.writeUInt32LE(tablesBuf.length, 4);
    hdr.writeUInt32LE(modTsvBuf.length, 8);
    hdr.writeUInt32LE(ancTsvBuf.length, 12);
    hdr.writeUInt32LE(2, 16);
    hdr.writeUInt32LE(2, 20);
    const rawEnv = Buffer.concat([hdr, tablesBuf, modTsvBuf, ancTsvBuf, encodeDeltaZigZag(modVecs), encodeDeltaZigZag(ancVecs)]);
    const z64 = deflateRawSync(rawEnv, { level: 9 }).toString('base64');

    const decoded = decodeCompressedShardPayload('europe', z64);
    assert.equal(decoded.modernPopulations.length, 2);
    assert.equal(decoded.ancientCohorts.length, 2);
    assert.equal(decoded.modernPopulations[1].id, 'xmod_canary');
    assert.deepEqual(decoded.modernPopulations[1].ySubcladeShares, { 'I1-M253': 1 });
    assert.equal(decoded.ancientCohorts[0].id, 'a17_med_eu_0');
    assert.deepEqual(decoded.ancientCohorts[0].coords, decodeG25VectorsFromBase64(encodeG25VectorsToBase64(ancVecs), 2)[0]);

    // Corrupt magic / truncated header / mismatched length fail closed
    const badMagic = Buffer.from(rawEnv);
    badMagic[0] = 0x00;
    assert.throws(
      () => decodeCompressedShardPayload('europe', deflateRawSync(badMagic, { level: 9 }).toString('base64')),
      RangeError,
    );
    assert.throws(
      () => decodeCompressedShardPayload('europe', deflateRawSync(Buffer.alloc(10), { level: 9 }).toString('base64')),
      RangeError,
    );
    const badCount = Buffer.from(rawEnv);
    badCount.writeUInt32LE(99, 16);
    assert.throws(
      () => decodeCompressedShardPayload('europe', deflateRawSync(badCount, { level: 9 }).toString('base64')),
      RangeError,
    );

    // Untrusted / prototype scope keys fail closed across all shard decoders
    for (const badScope of ['toString', '__proto__', 'constructor', 'invalid_scope']) {
      assert.throws(() => decodeCompressedShardPayload(badScope, z64), RangeError);
      assert.throws(
        () =>
          decodeModernShardTsv({
            scope: badScope,
            tPrefix: ['A'],
            tCountry: ['X'],
            tModParent: ['Germanic'],
            tModSub: ['Northwest Germanic (North Sea)'],
            tCit: ['aadr_v66'],
            vectorsB64: encodeG25VectorsToBase64([modVecs[0]]),
            tsv: '0~S1\t0\t0\t0\t52500\t13400\t1\t0',
          }),
        RangeError,
      );
      assert.throws(
        () =>
          decodeAncientShardTsv({
            scope: badScope,
            tPrefix: ['A'],
            tCountry: ['X'],
            tAncParent: ['Germanic'],
            tAncSub: ['North Germanic'],
            tDate: ['~500 CE'],
            tCit: ['aadr_v66'],
            tPreset: ['migration_period_europe'],
            tYShare: [{ 'I1-M253': 1 }],
            vectorsB64: encodeG25VectorsToBase64([ancVecs[0]]),
            tsv: '0~S1\t0\t0\t0\t0\t1\t55000\t12000\t0\t2\t0\t0',
          }),
        RangeError,
      );
    }

    // Malformed compressed JSON table element types fail closed with RangeError
    const makeBadTblEnv = tblObj => {
      const tb = Buffer.from(JSON.stringify(tblObj), 'utf8');
      const h = Buffer.alloc(24);
      h.writeUInt32LE(SHARD_PAYLOAD_MAGIC, 0);
      h.writeUInt32LE(tb.length, 4);
      h.writeUInt32LE(0, 8);
      h.writeUInt32LE(0, 12);
      h.writeUInt32LE(0, 16);
      h.writeUInt32LE(0, 20);
      return deflateRawSync(Buffer.concat([h, tb]), { level: 9 }).toString('base64');
    };
    const validEmptyTbl = { p: [], c: [], mp: [], ms: [], ci: [], ap: [], as: [], d: [], pr: [], y: [] };
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv({ ...validEmptyTbl, p: [42] })), RangeError);
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv({ ...validEmptyTbl, y: [null] })), RangeError);
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv({ ...validEmptyTbl, y: [42] })), RangeError);
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv({ ...validEmptyTbl, y: [['bad']] })), RangeError);
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv({ ...validEmptyTbl, y: [{ 'I1': 'bad' }] })), RangeError);
    assert.throws(() => decodeCompressedShardPayload('europe', makeBadTblEnv([])), RangeError);
  });
});

describe('H2-B-15 / H2-B-10: Delta-ZigZag Varint Polygon Codec, SHA-256 Bit-Exact Static Payloads & Bounded DEFLATE', () => {
  it('round-trips arbitrary and Natural Earth 1:50m polygons bit-exactly via Delta-ZigZag Varint and fails closed on corrupt streams', () => {
    assert.equal(DELTA_ZIGZAG_POLY_MAGIC, 0x50353247);

    const samplePolys = [
      [],
      [-180, -56, 0, 0, 179.99, 73.12, -179.45, -18.01],
      [12.34, 56.78, 12.34, 56.78, -0.01, 0.01],
    ];
    const encoded = encodeDeltaZigZagVarintPolygons(samplePolys, 100);
    assert.deepEqual(decodeDeltaZigZagVarintPolygons(encoded, 100), samplePolys);

    // Full 1,112-polygon Natural Earth 1:50m lossless round-trip
    const neBin = encodeDeltaZigZagVarintPolygons(g25.WORLD_LAND_POLYGONS, 100);
    assert.ok(neBin.length < 36_000, `Expected compact varint buffer < 36 KB, got ${neBin.length}`);
    const neDec = decodeDeltaZigZagVarintPolygons(neBin, 100);
    assert.deepEqual(neDec, g25.WORLD_LAND_POLYGONS);

    // Fail-closed validation on invalid inputs and malformed binary streams
    assert.throws(() => encodeDeltaZigZagVarintPolygons([[1, 2, 3]], 100), RangeError);
    assert.throws(() => encodeDeltaZigZagVarintPolygons([[Number.NaN, 1]], 100), RangeError);
    assert.throws(() => encodeDeltaZigZagVarintPolygons([[1, 2]], 0), RangeError);
    assert.throws(() => encodeDeltaZigZagVarintPolygons([[2e7, 0]], 100), RangeError);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(new Uint8Array(4), 100), RangeError);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(new Uint8Array(10), 0), RangeError);
    const badMagic = new Uint8Array(encoded);
    badMagic[0] = 0xff;
    assert.throws(() => decodeDeltaZigZagVarintPolygons(badMagic, 100), RangeError);
    // Trailing garbage rejected
    const withTrail = new Uint8Array(encoded.length + 1);
    withTrail.set(encoded);
    withTrail[encoded.length] = 0x00;
    assert.throws(() => decodeDeltaZigZagVarintPolygons(withTrail, 100), RangeError);
    // Truncated stream rejected
    assert.throws(() => decodeDeltaZigZagVarintPolygons(encoded.subarray(0, encoded.length - 1), 100), RangeError);
    // Non-canonical varint ([0x80, 0x00]) rejected
    const nonCanon = new Uint8Array([0x47, 0x32, 0x35, 0x50, 0x80, 0x00]);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(nonCanon, 100), RangeError);
    // Varint overflow (5th byte > 0x0f) rejected
    const overflow = new Uint8Array([0x47, 0x32, 0x35, 0x50, 0xff, 0xff, 0xff, 0xff, 0x10]);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(overflow, 100), RangeError);
    // Declared polygon count exceeding remaining bytes rejected
    const badPolyCount = new Uint8Array([0x47, 0x32, 0x35, 0x50, 0x7f, 0x00]);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(badPolyCount, 100), RangeError);
    // Declared vertex count exceeding remaining bytes rejected
    const badVertCount = new Uint8Array([0x47, 0x32, 0x35, 0x50, 0x01, 0x7f, 0x00]);
    assert.throws(() => decodeDeltaZigZagVarintPolygons(badVertCount, 100), RangeError);
  });

  it('verifies deterministic SHA-256 bit-exact parity for compiled worldGeo, traitsCatalog, naturalOverlays, and epochDensity', () => {
    const sha256 = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex');

    assert.equal(g25.WORLD_LAND_POLYGONS.length, 1112);
    assert.equal(
      sha256(g25.WORLD_LAND_POLYGONS),
      '0a753e6197f294424c2a1501db2c02d399d0127ba8173b256f93e5d2c31c0c7d',
    );
    assert.equal(
      sha256(g25.AIM_PANEL),
      '38ac435fdb53b25d08407c0e4967a234c019eb6801e5bb7bd34f5af95e132fbb',
    );
    assert.equal(
      sha256(g25.YDNA_SNP_PANEL),
      '2108492d61f03201743aa3433e6d0f9ee3337df1b57ea22695656c38cd05afdc',
    );
    assert.equal(
      sha256(g25.TRAIT_SCIENTIFIC_LIMITATION_NOTES),
      '5d3bfa2e11b20902916f0b3bc278b74c6a3c709dd0fa24e627eb623f4924f2f0',
    );
    assert.equal(
      sha256(g25.TRAITS_CATALOG),
      '9ead28e7325d9043b9d8b8e5c64523a853db8f0e48758e472b452e28d51faef9',
    );
    assert.equal(
      sha256(g25.getNaturalMapOverlays('world')),
      '140bbb79c231773c2ca9478c270b8d459a2238953e2e07f3000e6f12ab88d0e9',
    );
    assert.equal(
      sha256(Array.from(g25.computeEpochPopulationDensityOverlay('copper_bronze', 'world', 48, 32).estimatedPeoplePerKm2)),
      'f20ef74587e2afbeb8adad5dabc7b1122b8f71236a1dc810f88210915e5dddc7',
    );
    assert.equal(
      sha256(Array.from(g25.computeEpochPopulationDensityOverlay('modern_2026', 'world', 48, 32).estimatedPeoplePerKm2)),
      'c07e37bb006ae3be3ff9dc095016571fc881e7a9ad2eeb64c257102781254a1c',
    );
  });

  it('H2-B-10: rejects a 1,015x raw-DEFLATE bomb fail-closed under bounded maxOutputBytes and Node maxOutputLength', () => {
    const oneMiB = Buffer.alloc(1024 * 1024, 0);
    const bomb = deflateRawSync(oneMiB, { level: 9 });
    assert.ok(bomb.length < 2048, `Expected compact DEFLATE bomb, got ${bomb.length} bytes`);
    const bombB64 = bomb.toString('base64');

    assert.throws(() => inflateRaw(bomb, 65_536), RangeError);
    assert.throws(() => inflateRawBase64(bombB64, 65_536), RangeError);
    assert.throws(() => inflateRawSync(bomb, { maxOutputLength: 65_536 }), RangeError);
  });

  it('H3-A-17 (v1.15.1): verifies SHA-256 bit-exact parity, 1,015x DEFLATE-bomb rejection, and >= 400 KB raw dist reduction across compiled citations, historicalFiguresExtended, knownGroupPinning, alternativeModernEras, and traitCitations', async () => {
    const sha256 = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
    const histExt = await import('../dist/historicalFiguresExtended.js');
    const { readdirSync, statSync } = await import('node:fs');

    assert.equal(
      sha256(g25.G25_CITATIONS),
      '729cf758d51b79cd089a121c4e9a262bb41da2827d7fa6b636208d23994e242b',
    );
    assert.equal(
      sha256({
        citations: histExt.EXTENDED_HISTORICAL_FIGURE_CITATIONS,
        notice: histExt.EXTENDED_HISTORICAL_FIGURES_NOTICE,
        counts: histExt.EXTENDED_HISTORICAL_FIGURES_COUNTS,
        figures: histExt.getExtendedHistoricalFigures(),
      }),
      'a1aad820473d707c1da081f7e4f4a38f74bc9b030ebe27280761ac8af076165a',
    );
    assert.equal(
      sha256({
        sources: g25.PRIMARY_STATISTICAL_SOURCES,
        manifest: g25.ALTERNATIVE_MODERN_ERA_MAINTENANCE_MANIFEST,
        counts: g25.ALTERNATIVE_MODERN_ERA_COUNTS,
        m1900: g25.buildAlternativeModernPopulations('modern_1900', g25.MODERN_POPULATIONS),
        m2026: g25.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS),
        m2026Strata: g25.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS, {
          includeIndividualStrata: true,
        }),
      }),
      'e4e46743cf92648b265dc657ceeb165798eab352d0ae7e9926c8d879d671523b',
    );
    assert.equal(
      sha256({
        catalog: g25.TRAIT_CATALOG_CITATIONS,
        map: g25.TRAIT_MAP_CITATIONS,
        combined: g25.TRAIT_CITATIONS,
      }),
      'a02488399a315accfb0789b516822a08cfde0c2edfb819e799785ae88b172b2a',
    );

    // 1,015x DEFLATE-bomb rejection and invalid maxOutputBytes fail-closed across all 5 decoders
    const bombBuf = Buffer.alloc(1024 * 1024, 0);
    const bombRaw = deflateRawSync(bombBuf, { level: 9 });
    assert.ok(bombBuf.length / bombRaw.length >= 1000);
    const bombZ64 = bombRaw.toString('base64');
    assert.throws(() => g25.decodeCitationsPayload(bombZ64), RangeError);
    assert.throws(() => histExt.decodeExtendedHistoricalFiguresPayload(bombZ64), RangeError);
    assert.throws(() => g25.decodeKnownGroupPinningPayload(bombZ64), RangeError);
    assert.throws(() => g25.decodeAlternativeModernErasPayload(bombZ64), RangeError);
    assert.throws(() => g25.decodeTraitCitationsPayload(bombZ64), RangeError);
    assert.throws(() => g25.decodeCitationsPayload(bombZ64, -1), RangeError);
    assert.throws(() => histExt.decodeExtendedHistoricalFiguresPayload(bombZ64, -1), RangeError);
    assert.throws(() => g25.decodeKnownGroupPinningPayload(bombZ64, -1), RangeError);
    assert.throws(() => g25.decodeAlternativeModernErasPayload(bombZ64, -1), RangeError);
    assert.throws(() => g25.decodeTraitCitationsPayload(bombZ64, -1), RangeError);

    // Null/array field rejection and __proto__ prototype-pollution guard across all 5 decoders
    const encJson = obj => deflateRawSync(Buffer.from(JSON.stringify(obj), 'utf8')).toString('base64');
    const encHist = (meta) => {
      const metaBuf = Buffer.from(JSON.stringify(meta), 'utf8');
      const hdr = Buffer.alloc(8);
      hdr.writeUInt32LE(metaBuf.length, 0);
      hdr.writeUInt32LE(0, 4);
      return deflateRawSync(Buffer.concat([hdr, metaBuf])).toString('base64');
    };
    assert.throws(() => g25.decodeKnownGroupPinningPayload(encJson({ r: [], reg: null, mod: {}, anc: {} })), RangeError);
    assert.throws(() => g25.decodeKnownGroupPinningPayload(encJson({ r: [], reg: { ['__proto__']: {} }, mod: {}, anc: {} })), RangeError);
    assert.throws(() => g25.decodeAlternativeModernErasPayload(encJson({ sources: null, m1900Specs: [], m2026Tuples: [], m1900Manifest: [] })), RangeError);
    assert.throws(
      () =>
        g25.decodeAlternativeModernErasPayload(
          deflateRawSync(
            Buffer.from('{"sources":{"__proto__":{"name":"x","url":"https://x","surveyYear":2026}},"m1900Specs":[],"m2026Tuples":[],"m1900Manifest":[]}', 'utf8'),
          ).toString('base64'),
        ),
      RangeError,
    );
    assert.throws(() => g25.decodeCitationsPayload(encJson([['__proto__', 'A', 2020, 'T', 'J', '10.1/x']])), RangeError);
    assert.throws(() => g25.decodeCitationsPayload(encJson([null])), RangeError);
    assert.throws(() => g25.decodeTraitCitationsPayload(encJson({ c: [['__proto__', 'A', 2020, 'T', 'J', '10.1/x']], m: [] })), RangeError);
    assert.throws(() => histExt.decodeExtendedHistoricalFiguresPayload(encHist({ citations: [['__proto__', 'A', 2020, 'T', 'J', '10.1/x']], rows: [] })), RangeError);
    assert.equal(Object.getPrototypeOf(g25.G25_CITATIONS), null);
    assert.equal(Object.getPrototypeOf(g25.PRIMARY_STATISTICAL_SOURCES), null);
    for (const cap of [
      g25.G25_CITATIONS_MAX_INFLATED_BYTES,
      histExt.EXTENDED_HISTORICAL_FIGURES_MAX_INFLATED_BYTES,
      g25.KNOWN_GROUP_PINNING_MAX_INFLATED_BYTES,
      g25.ALTERNATIVE_MODERN_ERAS_MAX_INFLATED_BYTES,
      g25.TRAIT_CITATIONS_MAX_INFLATED_BYTES,
    ]) {
      assert.equal(cap % 4096, 0, `Expected 4 KiB-aligned ceiling, got ${cap}`);
    }

    // Enforce >= 400 KB net raw dist/*.js reduction below v1.15.0 baseline (3,275,391 B)
    // across all 59 core/existing modules (excluding strictly-lazy v2.0.0 m30-1 rsidExplorer*
    // and v2.1.0 Studio 11 frontier subpaths), and enforce strict raw byte ceilings on lazy shards.
    const distDir = new URL('../dist/', import.meta.url);
    const jsFiles = readdirSync(distDir).filter(f => f.endsWith('.js'));
    const lazySubpathFiles = new Set([
      'rsidExplorer.js',
      'rsidExplorerShard.js',
      'rsidExplorerTypes.js',
      'rsidExplorerNonClinical.js',
      'openBasisPane.js',
      'frameMigration.js',
      'sexBiasedMobility.js',
      'phylotreeAuditor.js',
      'phylotreeAuditorShard.js',
      'parsers.js',
      'licenseMeta.js',
      'ohgeCrypto.js',
      'ohgeDecode.js',
      'm64Manifest.js',
      'm64Citations.js',
      'm64Loader.js',
      'ancientPathogens.js',
      'geneLanguageEntropy.js',
      'ghostAncestors.js',
      'paleodietCnv.js',
      'recombinationAtlas.js',
      'pangenomeBias.js',
      'domesticateComigration.js',
      'adnaTaphonomy.js',
      'languageAtlas.js',
      'languageAtlasShard.js',
      'argTreeExplorer.js',
      'archaicDeserts.js',
      'selectionSvLab.js',
      'rsidExplorerNonClinicalShard.js',
      'multiComponentAffinity.js',
      'ohgeV2.js',
      'm73Manifest.js',
      'm73Loader.js',
      'mtdnaMacroClade.js',
      'deltaZigZagCodec.js',
      'm89Manifest.js',
      'm89Citations.js',
      'm89Loader.js',
      'hervKPhylogeny.js',
      'imputationBiasLab.js',
      'multiAncestryFinemap.js',
      'radiocarbonCurvesShard.js',
      'radiocarbonReservoirBayes.js',
      'trackBProcrustes.js',
      'centromereHorDynamics.js',
      'xparDosageEvolution.js',
      'mitonuclearDisequilibrium.js',
      'rohEndogamyLab.js',
      'pcaMissingnessLab.js',
      'qpadmFdrSslAuditor.js',
      'structuredCoalescentIicr.js',
      'adnaCaptureBias.js', 'yCladeNormalizer.js', 'siteStratumPool.js',
      'principledSolver.js', 'populationLayers.js', 'provenance.js', 'metricIndex.js', 'adnaPmdAuthentication.js',
    ]);
    let coreAndPriorJsBytes = 0;
    for (const f of jsFiles) {
      if (!lazySubpathFiles.has(f)) {
        coreAndPriorJsBytes += statSync(new URL(f, distDir)).size;
      }
    }
    assert.ok(
      coreAndPriorJsBytes <= 3_275_391 - 400_000,
      `Expected prior 59 dist/*.js <= 2,875,391 B (>= 400 KB reduction vs v1.15.0), got ${coreAndPriorJsBytes} B`,
    );
    const rsidShardBytes = statSync(new URL('rsidExplorerShard.js', distDir)).size;
    assert.ok(
      rsidShardBytes <= 65_536,
      `Expected lazy dist/rsidExplorerShard.js <= 65,536 B, got ${rsidShardBytes} B`,
    );
    const studio11Files = ['openBasisPane.js', 'frameMigration.js', 'sexBiasedMobility.js', 'phylotreeAuditor.js', 'phylotreeAuditorShard.js'];
    let studio11Bytes = 0;
    for (const f of studio11Files) studio11Bytes += statSync(new URL(f, distDir)).size;
    assert.ok(
      studio11Bytes <= 122_880,
      `Expected combined v2.1.0 Studio 11 lazy dist/*.js <= 122,880 B (120 KiB), got ${studio11Bytes} B`,
    );
    const phyloShardBytes = statSync(new URL('phylotreeAuditorShard.js', distDir)).size;
    assert.ok(
      phyloShardBytes <= 38_912,
      `Expected lazy dist/phylotreeAuditorShard.js <= 38,912 B (38 KiB), got ${phyloShardBytes} B`,
    );
  });
});
