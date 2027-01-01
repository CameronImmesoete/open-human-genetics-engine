import assert from 'node:assert/strict';
import { EXPECTED_ENGINE_VERSION } from './helpers/parityManifest.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32 as zlibCrc32, deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SHARDS_DIR = path.join(REPO_ROOT, 'shards', 'm64');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const extCorpus = await importDist('extendedCorpus.js');
const prehistoricShard = await importDist('prehistoricAtlasShard.js');
const ohgeCrypto = await importDist('ohgeCrypto.js');
const ohge = await importDist('ohgeDecode.js');
const m64Manifest = await importDist('m64Manifest.js');
const m64Citations = await importDist('m64Citations.js');
const m64Loader = await importDist('m64Loader.js');
const pane = await importDist('openBasisPane.js');
const licenseMeta = await importDist('licenseMeta.js');
const { decodeDeltaZigZagVectors } = await importDist('vectorCodec.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

function encodeZigZagPlane(vectors, dims, scale) {
  const n = vectors.length;
  if (n === 0 || dims === 0) return Buffer.alloc(0);
  const hi = Buffer.alloc(n * dims);
  const lo = Buffer.alloc(n * dims);
  let pos = 0;
  for (let k = 0; k < dims; k++) {
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const q = Math.floor(vectors[i][k] * scale + 0.5);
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

function buildSyntheticOhge({
  magic = ohge.OHGE_MAGIC,
  formatVersion = 1,
  headerFlags = ohge.OHGE_FLAG_HAS_VECTOR_PLANE | ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG | ohge.OHGE_FLAG_DATES_NORMALIZED_V1,
  basisCode = 1,
  epochCode = 0,
  scopeCode = 0,
  vectorDims = 25,
  vectorScale = 10_000,
  rowCount = 1,
  sectionMagic = ohge.OHGE_TRACK_A_SECTION_MAGIC,
  tablesRaw = null,
  tablesObj = {
    s: ['TestSite'],
    c: ['Italy'],
    g: ['Italy_Test'],
    d: ['10.7910/DVN/FFIDCW'],
    l: ['CC0-1.0'],
  },
  tsvLines = ['row_0\t\t0\t0\t0\t45000\t12000\t1\t\t-1500\t-1600\t-1400\t0\t0\t\t0\t\t\t\t'],
  vectors = [new Array(25).fill(0.01234)],
  sparseMask = null,
  declaredInflatedLen = null,
  declaredCompLen = null,
  corruptCrc = false,
  corruptSha = false,
  trailingByte = false,
} = {}) {
  const tablesBuf = tablesRaw !== null ? Buffer.from(tablesRaw, 'utf8') : Buffer.from(JSON.stringify(tablesObj), 'utf8');
  const tsvBuf = Buffer.from(tsvLines.join('\n'), 'utf8');
  const vecPlane = vectorDims > 0 ? encodeZigZagPlane(vectors, vectorDims, vectorScale) : Buffer.alloc(0);
  const vecBuf = sparseMask ? Buffer.concat([Buffer.from(sparseMask), vecPlane]) : vecPlane;

  const dir = Buffer.alloc(16);
  dir.writeUInt32LE(sectionMagic >>> 0, 0);
  dir.writeUInt32LE(tablesBuf.length, 4);
  dir.writeUInt32LE(tsvBuf.length, 8);
  dir.writeUInt32LE(vecBuf.length, 12);

  const inner = Buffer.concat([dir, tablesBuf, tsvBuf, vecBuf]);
  const inflatedSha = createHash('sha256').update(inner).digest();
  if (corruptSha) inflatedSha[0] ^= 0xff;
  const comp = deflateRawSync(inner, { level: 9 });
  let crc = zlibCrc32(comp) >>> 0;
  if (corruptCrc) crc = (crc ^ 0xdeadbeef) >>> 0;

  const hdr = Buffer.alloc(64);
  hdr.writeUInt32LE(magic >>> 0, 0);
  hdr.writeUInt16LE(formatVersion, 4);
  hdr.writeUInt16LE(headerFlags, 6);
  hdr[8] = basisCode;
  hdr[9] = epochCode;
  hdr[10] = scopeCode;
  hdr[11] = vectorDims;
  hdr.writeUInt32LE(vectorScale, 12);
  hdr.writeUInt32LE(rowCount, 16);
  hdr.writeUInt32LE(declaredInflatedLen ?? inner.length, 20);
  hdr.writeUInt32LE(declaredCompLen ?? comp.length, 24);
  hdr.writeUInt32LE(crc, 28);
  inflatedSha.copy(hdr, 32);

  const parts = [hdr, comp];
  if (trailingByte) parts.push(Buffer.from([0xaa]));
  return new Uint8Array(Buffer.concat(parts));
}

describe('v2.4.1 Lazy .ohge v1 Architecture, 0 B Eager Root FLJS, Pure ESM, & Byte Budgets', () => {
  it('enforces 0 B eager root FLJS, browser-ESM purity, subpath parity, prepack build hook (H7-A-04), and strict raw .ohge + JS byte budgets', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['ohgeCrypto', 'ohgeDecode', 'm64Manifest', 'm64Citations', 'm64Loader']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.equal('decodeOhgeShard' in g25, false);
    assert.equal('M64_SHARD_MANIFEST' in g25, false);
    assert.equal('M64_CITATIONS' in g25, false);

    const forbiddenRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    let m64RuntimeJsBytes = 0;
    for (const f of ['ohgeCrypto.js', 'ohgeDecode.js', 'm64Manifest.js', 'm64Citations.js', 'm64Loader.js']) {
      const p = path.join(DIST_DIR, f);
      const code = readFileSync(p, 'utf8');
      assert.equal(forbiddenRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
      m64RuntimeJsBytes += statSync(p).size;
    }
    assert.ok(m64RuntimeJsBytes <= 110_000, `M64 lazy runtime JS (${m64RuntimeJsBytes} B) exceeds 110,000 B ceiling`);

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.deepEqual(pkg.dependencies, {});
    assert.equal(pkg.scripts.prepack, 'npm run build', 'H7-A-04: prepack must run npm run build');
    assert.ok(pkg.files.includes('dist'));
    assert.ok(pkg.files.includes('shards'));
    for (const sp of [
      './ohge-decode',
      './ohgeDecode',
      './ohge-crypto',
      './ohgeCrypto',
      './m64-manifest',
      './m64Manifest',
      './m64-citations',
      './m64Citations',
      './m64-loader',
      './m64Loader',
      './m64-shards/manifest',
      './m64-shards/citations',
      './m64-shards/loader',
    ]) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing package.json export ${sp}`);
    }
    assert.equal(pkg.exports['./m64-shards/*'], './shards/m64/*');

    // Tier 1B raw .ohge shard total strictly <= 950 KB (793,403 B actual)
    let rawOhgeTotal = 0;
    for (const entry of m64Manifest.M64_SHARD_MANIFEST.shards) {
      const sz = statSync(path.join(SHARDS_DIR, ...entry.shardPath.split('/'))).size;
      assert.equal(sz, entry.ohgeFileBytes, `Disk size mismatch on ${entry.shardPath}`);
      rawOhgeTotal += sz;
    }
    assert.equal(rawOhgeTotal, m64Manifest.M64_SHARD_MANIFEST.totalOhgeBytes);
    assert.ok(rawOhgeTotal <= 950_000, `Total Tier 1B .ohge bytes (${rawOhgeTotal} B) exceeds 950,000 B ceiling`);
  });
});

describe('v2.4.0 .ohge v1 Binary Codec: 16+ Adversarial Fail-Closed Tests & Sync/Async SHA-256 Parity', () => {
  it('verifies pure-TS SHA-256 & CRC-32 bit-exactness, async WebCrypto + non-HTTPS fallback, and generalized decodeDeltaZigZagVectors', async () => {
    for (const len of [0, 1, 55, 56, 63, 64, 65, 128, 4097]) {
      const buf = new Uint8Array(len);
      for (let i = 0; i < len; i++) buf[i] = (i * 41 + 13) & 0xff;
      const gotSha = ohgeCrypto.bytesToHex(ohgeCrypto.sha256BytesSync(buf));
      const expSha = createHash('sha256').update(buf).digest('hex');
      assert.equal(gotSha, expSha, `SHA-256 parity failed at len=${len}`);
      assert.equal(ohgeCrypto.crc32Bytes(buf), zlibCrc32(buf) >>> 0, `CRC-32 parity failed at len=${len}`);
      assert.equal(ohgeCrypto.verifyOhgeFileSha256Sync(buf, expSha), true);
      assert.equal(await ohgeCrypto.verifyOhgeFileSha256(buf, expSha), true);
    }
    // Verify pure-TS fallback when crypto.subtle is unavailable (non-HTTPS LAN / file://),
    // when input is backed by a SharedArrayBuffer, or when subtle.digest rejects (H7-A-03)
    const sample = new Uint8Array([1, 2, 3, 4, 5]);
    const expHex = createHash('sha256').update(sample).digest('hex');
    const sab = new SharedArrayBuffer(64);
    const sabView = new Uint8Array(sab);
    for (let i = 0; i < 64; i++) sabView[i] = i;
    const sabExpHex = createHash('sha256').update(new Uint8Array(sabView)).digest('hex');
    assert.equal(ohgeCrypto.verifyOhgeFileSha256Sync(sabView, sabExpHex), true);
    assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sabView, sabExpHex), true);
    assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sabView, '0'.repeat(64)), false);

    const origCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
      assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sample, expHex), true);
      assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sample, '0'.repeat(64)), false);
      Object.defineProperty(globalThis, 'crypto', {
        value: {
          subtle: {
            async digest() {
              throw new DOMException('NotSupportedError', 'NotSupportedError');
            },
          },
        },
        configurable: true,
      });
      assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sample, expHex), true);
      assert.equal(await ohgeCrypto.verifyOhgeFileSha256(sample, '0'.repeat(64)), false);
    } finally {
      if (origCrypto) Object.defineProperty(globalThis, 'crypto', origCrypto);
    }
    assert.throws(() => ohgeCrypto.hexToBytes32('not-hex'), RangeError);
    assert.throws(() => ohgeCrypto.crc32Bytes(sample, -1, 2), RangeError);
    assert.equal(ohgeCrypto.constantTimeEqual32(new Uint8Array(31), new Uint8Array(32)), false);

    // Generalized decodeDeltaZigZagVectors (16D scale 10_000)
    const vecs16 = [
      Array.from({ length: 16 }, (_, k) => (k - 8) * 0.15),
      Array.from({ length: 16 }, (_, k) => (8 - k) * 0.12),
    ];
    const enc16 = encodeZigZagPlane(vecs16, 16, 10_000);
    const dec16 = decodeDeltaZigZagVectors(new Uint8Array(enc16), 0, 2, 16, 10_000);
    for (let i = 0; i < 2; i++) {
      for (let k = 0; k < 16; k++) {
        assert.ok(Math.abs(dec16[i][k] - vecs16[i][k]) <= 5.0e-5);
      }
    }
    assert.throws(() => decodeDeltaZigZagVectors(new Uint8Array(enc16), 0, 2, 0, 10_000), RangeError);
    assert.throws(() => decodeDeltaZigZagVectors(new Uint8Array(enc16), 0, 2, 16, 0), RangeError);
  });

  it('round-trips pooled, sparse-vector, Open-Basis PANE 16D, Track A individual (27-col), and Track B individual (26-col) shards with Int16 error <= 5.0e-5', () => {
    // 1. Pooled dense 25D with exact Int16 error <= 5.0e-5 + Base64 helper
    const origVec = Array.from({ length: 25 }, (_, k) => Number(((k - 12) * 0.0314159).toFixed(6)));
    const pooledBin = buildSyntheticOhge({
      vectors: [origVec],
      tablesObj: {
        s: ['SiteA'],
        c: ['Germany'],
        g: ['Germany_IA'],
        d: ['10.7910/DVN/FFIDCW', '10.1038/s41597-024-03031-7'],
        l: ['CC-BY-4.0'],
        ys: [{ 'R1b-U106': 0.6, 'I1-M253': 0.4 }],
        mts: [{ H1: 1.0 }],
        hz: ['early_neolithic'],
        m68: ['North Germanic'],
      },
      tsvLines: ['pool_0\t~P\t0\t0\t0\t52500\t13400\t4\t350\t-500\t-600\t-400\t0\t0\t1\t0\t0\t0\t0\t0'],
    });
    const decPooled = ohge.decodeOhgeShardBase64(Buffer.from(pooledBin).toString('base64'));
    assert.equal(decPooled.pooledRows.length, 1);
    assert.equal(decPooled.pooledRows[0].display, 'Germany SiteA (Germany_IA) (n=4)');
    assert.equal(decPooled.pooledRows[0].effectiveN, 3.5);
    assert.deepEqual(decPooled.pooledRows[0].dois, ['10.7910/DVN/FFIDCW', '10.1038/s41597-024-03031-7']);
    for (let k = 0; k < 25; k++) {
      assert.ok(Math.abs(decPooled.pooledRows[0].coords[k] - origVec[k]) <= 5.0001e-5);
    }

    // 2. Track B Open-Basis PANE 16D sparse-vector shard (rowCount=2, row 0 has vector, row 1 null -> mask 0b01)
    const basisHashA = 'a'.repeat(64);
    const basisHashB = 'b'.repeat(64);
    const pane16A = buildSyntheticOhge({
      headerFlags:
        ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS |
        ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
        ohge.OHGE_FLAG_HAS_SPARSE_VECTOR_MASK |
        ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG |
        ohge.OHGE_FLAG_DATES_NORMALIZED_V1,
      basisCode: 2,
      vectorDims: 16,
      rowCount: 2,
      sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
      tablesObj: {
        s: ['Rome'],
        c: ['Italy'],
        g: ['Italy_Imperial'],
        d: ['10.7910/DVN/FFIDCW'],
        l: ['CC0-1.0'],
        meta: {
          paneScaleMode: 'unit_sum_rms_normalized',
          paneBasisSha256: basisHashA,
          paneReferencePanelId: 'aadr_v66_ho_16d',
          paneSampleCount: 24447,
        },
      },
      tsvLines: [
        'p16_0\t~C\t0\t0\t0\t41900\t12500\t2\t\t100\t50\t150\t0\t0\t\t0\t\t\t\t',
        'p16_1\t~~Custom\t0\t0\t0\t41900\t12500\t1\t\t120\t\t\t0\t0\t\t0\t\t\t\t',
      ],
      vectors: [Array.from({ length: 16 }, (_, k) => (k - 8) * 0.1)],
      sparseMask: [0x01],
    });
    const decPaneA = ohge.decodeOhgeShard(pane16A);
    assert.equal(decPaneA.paneMeta.paneBasisSha256, basisHashA);
    assert.equal(decPaneA.pooledRows[0].coords.length, 16);
    assert.equal(decPaneA.pooledRows[1].coords, null);
    assert.equal(decPaneA.pooledRows[1].display, '~Custom');
    assert.equal(ohge.assertMatchingPaneBasis([decPaneA]), basisHashA);

    const pane16B = buildSyntheticOhge({
      headerFlags:
        ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS |
        ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
        ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG |
        ohge.OHGE_FLAG_DATES_NORMALIZED_V1,
      basisCode: 2,
      vectorDims: 16,
      rowCount: 1,
      sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
      tablesObj: {
        s: ['Rome'],
        c: ['Italy'],
        g: ['Italy_Imperial'],
        d: ['10.7910/DVN/FFIDCW'],
        l: ['CC0-1.0'],
        meta: {
          paneScaleMode: 'unit_sum_rms_normalized',
          paneBasisSha256: basisHashB,
          paneReferencePanelId: 'other_panel',
          paneSampleCount: 1000,
        },
      },
      tsvLines: ['p16_2\t\t0\t0\t0\t41900\t12500\t1\t\t100\t\t\t0\t0\t\t0\t\t\t\t'],
      vectors: [new Array(16).fill(0.05)],
    });
    assert.throws(() => ohge.assertMatchingPaneBasis([decPaneA, ohge.decodeOhgeShard(pane16B)]), RangeError);

    // 3. Track A Individual (27-col) & Track B Individual (26-col) round-trip
    const indA = buildSyntheticOhge({
      headerFlags:
        ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
        ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
        ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG |
        ohge.OHGE_FLAG_DATES_NORMALIZED_V1,
      basisCode: 1,
      vectorDims: 25,
      rowCount: 1,
      tablesObj: {
        s: ['SiteX'],
        c: ['Denmark'],
        g: ['Denmark_Viking'],
        d: ['10.1038/s41586-020-2688-8'],
        l: ['CC-BY-4.0'],
        a: ['AADR_v66.p1'],
        y: ['I1-M253'],
        mt: ['H1a'],
        or: ['tag_outlier_migrant'],
        kc: ['kin_01'],
        gs: ['Official_Calibrated_25D'],
      },
      tsvLines: ['ind_0\tVK001\tVK001.SG\t\t0\t0\t0\t55680\t12570\t950\t900\t1000\t3\t650000\t100\t0\t50\t0\t0\t0\t0\t0\t0\t\t\t0\tDenmark_VK001'],
      vectors: [new Array(25).fill(0.02)],
    });
    const decIndA = ohge.decodeOhgeShard(indA);
    assert.equal(decIndA.individualRows.length, 1);
    assert.equal(decIndA.individualRows[0].g25Source, 'Official_Calibrated_25D');
    assert.equal(decIndA.individualRows[0].kinshipWeight, 0.5);

    const indB = buildSyntheticOhge({
      headerFlags: ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS | ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL | ohge.OHGE_FLAG_DATES_NORMALIZED_V1,
      basisCode: 0,
      vectorDims: 0,
      vectorScale: 0,
      rowCount: 1,
      sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
      tablesObj: {
        s: ['SiteY'],
        c: ['Greece'],
        g: ['Greece_EBA'],
        d: ['10.1016/j.cell.2021.03.039'],
        l: ['CC0-1.0'],
        a: ['AADR_v66.p1'],
        e: ['PRJEB37782'],
      },
      tsvLines: ['ind_b0\tKou01\t\t\t0\t0\t0\t36938\t25607\t-2300\t-2600\t-2000\t112\t95000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0'],
      vectors: [],
    });
    const decIndB = ohge.decodeOhgeShard(indB);
    assert.equal(decIndB.individualRows[0].enaAccession, 'PRJEB37782');
    assert.equal(decIndB.individualRows[0].tier, 'tier2_30k_99k');
    assert.equal(decIndB.individualRows[0].hasOfficialG25, true);
  });

  it('rejects all 16+ adversarial corruption, security, H6-A-04, H6-A-09, and H6-A-13 attack vectors fail-closed', () => {
    // 1. Truncated header (< 64 bytes)
    assert.throws(() => ohge.decodeOhgeShard(new Uint8Array(32)), RangeError);

    // 2. Invalid magic ("G25\x01")
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ magic: 0x01353247 })), RangeError);

    // 3. Unsupported formatVersion (2)
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ formatVersion: 2 })), RangeError);

    // 4. Reserved header flags set (0x0040)
    assert.throws(
      () => ohge.decodeOhgeShard(buildSyntheticOhge({ headerFlags: 0x0040 | ohge.OHGE_FLAG_HAS_VECTOR_PLANE | ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG })),
      RangeError,
    );

    // 5. DEFLATE bomb / lying header inflatedByteLength
    const valid = buildSyntheticOhge();
    const hdr = ohge.parseOhgeHeader(valid);
    assert.throws(
      () => ohge.decodeOhgeShard(buildSyntheticOhge({ declaredInflatedLen: hdr.inflatedByteLength - 1 })),
      RangeError,
    );

    // 6. DEFLATE bomb / maxOutputLength cap exceeded
    assert.throws(() => ohge.decodeOhgeShard(valid, { maxOutputLength: hdr.inflatedByteLength - 1 }), RangeError);
    assert.throws(() => ohge.decodeOhgeShard(valid, { maxOutputLength: -1 }), RangeError);

    // 7. Corrupt compressed body CRC-32 mismatch (checked BEFORE inflateRaw)
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ corruptCrc: true })), /CRC-32/);

    // 8. Corrupt inflated SHA-256 mismatch + expectedFileSha256 mismatch
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ corruptSha: true })), /SHA-256/);
    assert.throws(() => ohge.decodeOhgeShard(valid, { expectedFileSha256: '0'.repeat(64) }), /SHA-256/);

    // 9. Prototype pollution keys (__proto__, constructor, prototype) in JSON tables
    for (const poisonKey of ['__proto__', 'constructor', 'prototype']) {
      const poisonedJson = `{"${poisonKey}":{"polluted":1},"s":["A"],"c":["Italy"],"g":["G"],"d":["10.7910/DVN/FFIDCW"],"l":["CC0-1.0"]}`;
      assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ tablesRaw: poisonedJson })), /Prototype pollution/);
    }

    // 10. G25 coordinate out of range (0.85 > 0.80)
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ vectors: [new Array(25).fill(0.85)] })), /out of range/);

    // 11a. PANE coordinate out of range (-3.2768 via Int16 -32768 with valid tables.meta)
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags: ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS | ohge.OHGE_FLAG_HAS_VECTOR_PLANE | ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            basisCode: 2,
            vectorDims: 16,
            sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
            tablesObj: {
              s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'],
              meta: {
                paneScaleMode: 'unit_sum_rms_normalized',
                paneBasisSha256: 'c'.repeat(64),
                paneReferencePanelId: 'aadr_16d',
                paneSampleCount: 1000,
              },
            },
            vectors: [[-3.2768, ...new Array(15).fill(0.1)]],
          }),
        ),
      /Vector coord out of range/,
    );

    // 11b. Open-Basis PANE shard missing required tables.meta fails closed
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags: ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS | ohge.OHGE_FLAG_HAS_VECTOR_PLANE | ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            basisCode: 2,
            vectorDims: 16,
            sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
            vectors: [new Array(16).fill(0.1)],
          }),
        ),
      /tables\.meta/,
    );

    // 12. Trailing unconsumed bytes & truncated compressed body
    assert.throws(() => ohge.decodeOhgeShard(buildSyntheticOhge({ trailingByte: true })), /Compressed length mismatch/);
    assert.throws(() => ohge.decodeOhgeShard(valid.subarray(0, valid.length - 1)), /Compressed length mismatch/);

    // 13. H6-A-09: Non-zero trailing padding bits in sparse vector bitmap (rowCount=9 -> 2 mask bytes, bit 1 of byte 1 is padding)
    const nineLines = Array.from({ length: 9 }, (_, i) => `r_${i}\t\t0\t0\t0\t45000\t12000\t1\t\t-1500\t\t\t0\t0\t\t0\t\t\t\t`);
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags:
              ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
              ohge.OHGE_FLAG_HAS_SPARSE_VECTOR_MASK |
              ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            rowCount: 9,
            tsvLines: nineLines,
            vectors: [new Array(25).fill(0.01)],
            sparseMask: [0x01, 0x02], // bit 1 of byte 1 is unused padding for rowCount=9!
          }),
        ),
      /non-zero trailing padding bits/,
    );

    // 14. H6-A-09: Vector flags forbidden when vectorDims === 0
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags: ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS | ohge.OHGE_FLAG_HAS_SPARSE_VECTOR_MASK,
            basisCode: 0,
            vectorDims: 0,
            vectorScale: 0,
            sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
            vectors: [],
          }),
        ),
      /H6-A-09/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags: ohge.OHGE_FLAG_TRACK_B_OPEN_BASIS | ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            basisCode: 0,
            vectorDims: 0,
            vectorScale: 0,
            sectionMagic: ohge.OHGE_TRACK_B_SECTION_MAGIC,
            vectors: [],
          }),
        ),
      /H6-A-09/,
    );

    // 15. H6-A-04: Opposite-sign BCE/CE dates fail closed (and direct validateOhgeRowDates)
    assert.throws(() => ohge.validateOhgeRowDates(662, -780, -540), /H6-A-04/);
    assert.throws(() => ohge.validateOhgeRowDates(-500, 100, 300), /H6-A-04/);
    assert.throws(() => ohge.validateOhgeRowDates(2030, 2000, 2030), RangeError);
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            tsvLines: ['bad_date\t\t0\t0\t0\t45000\t12000\t1\t\t662\t-780\t-540\t0\t0\t\t0\t\t\t\t'],
          }),
        ),
      /H6-A-04/,
    );

    // 16. H6-A-09 / H6-A-13: Expanded haplogroup placeholder rejection
    for (const badHap of ['female', 'NA', 'n/a (female)', 'not enough data', 'no_data', 'low.cov', 'M3a1b..', '..']) {
      assert.equal(ohge.isHaplogroupPlaceholder(badHap), true, `Must flag placeholder "${badHap}"`);
    }
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            tablesObj: {
              s: ['SiteA'],
              c: ['Italy'],
              g: ['Italy_IA'],
              d: ['10.7910/DVN/FFIDCW'],
              l: ['CC0-1.0'],
              ys: [{ female: 1.0 }],
            },
            tsvLines: ['r0\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t0\t0\t\t0\t0\t\t\t'],
          }),
        ),
      /Placeholder haplogroup/,
    );

    // Extra fail-closed semantic checks: forbidden SPDX, embargoed DOI, unquarantined outlier, unknown g25Source
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            tablesObj: { s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC-BY-NC-4.0'] },
          }),
        ),
      /SPDX/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            tablesObj: { s: ['A'], c: ['Italy'], g: ['G'], d: ['10.1038/s41586-026-10358-1'], l: ['CC0-1.0'] },
          }),
        ),
      /Embargoed DOI/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            tsvLines: ['r0\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t1\t0\t\t0\t\t\t\t'], // isOutlier=1, excludeFromKde=0
          }),
        ),
      /Unquarantined/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags:
              ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
              ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
              ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            tablesObj: {
              s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
              gs: ['FakeSimulatedSheet'],
            },
            tsvLines: ['i0\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\tG'],
          }),
        ),
      /g25Source/,
    );
    // Individual prototype-key id/masterId/geneticId and M60 g25Label fail closed
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags:
              ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
              ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
              ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            tablesObj: {
              s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
              gs: ['Official_Calibrated_25D'],
            },
            tsvLines: ['__proto__\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\tG'],
          }),
        ),
      /Invalid id\/masterId\/geneticId/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags:
              ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
              ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
              ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            tablesObj: {
              s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
              gs: ['Official_Calibrated_25D'],
            },
            tsvLines: ['i0\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\t'],
          }),
        ),
      /Invalid g25Label/,
    );
    // H7-A-06: rowFlags bounds, individual weight bounds (1..100), duplicate row.id rejection, and expanded M60_GUARD_RE
    for (const badPoolFlags of [8, 65528, 4294967296]) {
      assert.throws(
        () =>
          ohge.decodeOhgeShard(
            buildSyntheticOhge({
              tsvLines: [`r0\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t${badPoolFlags}\t0\t\t0\t\t\t\t`],
            }),
          ),
        /Out-of-range pooled rowFlags/,
      );
    }
    for (const badIndFlags of [128, 4294967296]) {
      assert.throws(
        () =>
          ohge.decodeOhgeShard(
            buildSyntheticOhge({
              headerFlags:
                ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
                ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
                ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
              tablesObj: {
                s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
                gs: ['Official_Calibrated_25D'],
              },
              tsvLines: [`i0\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t${badIndFlags}\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\tG`],
            }),
          ),
        /Out-of-range individual rowFlags/,
      );
    }
    for (const [q100, k100, expRe] of [
      [0, 100, /Out-of-range qualityWeight100/],
      [101, 100, /Out-of-range qualityWeight100/],
      [99999, 100, /Out-of-range qualityWeight100/],
      [100, 0, /Out-of-range kinshipWeight100/],
      [100, 101, /Out-of-range kinshipWeight100/],
    ]) {
      assert.throws(
        () =>
          ohge.decodeOhgeShard(
            buildSyntheticOhge({
              headerFlags:
                ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
                ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
                ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
              tablesObj: {
                s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
                gs: ['Official_Calibrated_25D'],
              },
              tsvLines: [`i0\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t${q100}\t\t${k100}\t\t\t\t0\t0\t0\t\t\t0\tG`],
            }),
          ),
        expRe,
      );
    }
    // Duplicate row.id rejection in pooled & individual shards
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            rowCount: 2,
            tsvLines: [
              'same_id\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t0\t0\t\t0\t\t\t\t',
              'same_id\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t0\t0\t\t0\t\t\t\t',
            ],
            vectors: [new Array(25).fill(0.01), new Array(25).fill(0.02)],
          }),
        ),
      /Duplicate pooled row id/,
    );
    assert.throws(
      () =>
        ohge.decodeOhgeShard(
          buildSyntheticOhge({
            headerFlags:
              ohge.OHGE_FLAG_GRANULARITY_INDIVIDUAL |
              ohge.OHGE_FLAG_HAS_VECTOR_PLANE |
              ohge.OHGE_FLAG_AXIS_TRANSPOSED_ZIGZAG,
            rowCount: 2,
            tablesObj: {
              s: ['A'], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'], a: ['AADR_v66.p1'],
              gs: ['Official_Calibrated_25D'],
            },
            tsvLines: [
              'dup_ind\tM0\tM0\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\tG',
              'dup_ind\tM1\tM1\t\t0\t0\t0\t45000\t12000\t-500\t\t\t0\t500000\t100\t\t100\t\t\t\t0\t0\t0\t\t\t0\tG',
            ],
            vectors: [new Array(25).fill(0.01), new Array(25).fill(0.02)],
          }),
        ),
      /Duplicate individual row id/,
    );
    // Expanded M60_GUARD_RE tokens in tables.s and in row.id
    const m60Tokens = [
      ['Cap', 'oidGroup'].join(''),
      ['Congo', 'loidType'].join(''),
      ['Lapp', 'ishSite'].join(''),
      ['Pure', 'Blooded'].join(''),
      ['Vedd', 'oidSample'].join(''),
      ['Sub', 'Sah.Group'].join(''),
      ['Sub', 'SahGroup'].join(''),
    ];
    for (const tok of m60Tokens) {
      assert.throws(
        () =>
          ohge.decodeOhgeShard(
            buildSyntheticOhge({
              tablesObj: { s: [tok], c: ['Italy'], g: ['G'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'] },
            }),
          ),
        /M60 banned term/,
        `tables.s must reject ${tok}`,
      );
      assert.throws(
        () =>
          ohge.decodeOhgeShard(
            buildSyntheticOhge({
              tsvLines: [`id_${tok}\t\t0\t0\t0\t45000\t12000\t1\t\t-500\t\t\t0\t0\t\t0\t\t\t\t`],
            }),
          ),
        /M60 banned term in row id/,
        `pooled row.id must reject ${tok}`,
      );
    }

    // Negative false-positive guard: legitimate Roman province name Mauretania_Tingitana must pass
    const romanSite = ohge.decodeOhgeShard(
      buildSyntheticOhge({
        tablesObj: { s: ['Mauretania_Tingitana'], c: ['Morocco'], g: ['Morocco_Roman'], d: ['10.7910/DVN/FFIDCW'], l: ['CC0-1.0'] },
      }),
    );
    assert.equal(romanSite.pooledRows[0].site, 'Mauretania_Tingitana');

    // Manifest prototype-pollution rejection, array rejection on trackA/trackB, & deep immutability
    const badManifestZ64 = deflateRawSync(Buffer.from('{"__proto__":{},"shards":[]}', 'utf8')).toString('base64');
    assert.throws(() => m64Manifest.decodeM64ManifestPayload(badManifestZ64), /Prototype pollution/);
    const arrTrackZ64 = deflateRawSync(
      Buffer.from('{"schemaVersion":"x","version":"2.4.1","deliveryTier":"tier1b_pooled","trackA":[],"trackB":{},"shards":[]}', 'utf8'),
    ).toString('base64');
    assert.throws(() => m64Manifest.decodeM64ManifestPayload(arrTrackZ64), /Malformed M64 manifest/);
    assert.equal(Object.isFrozen(m64Manifest.M64_SHARD_MANIFEST.shards), true);
    assert.equal(Object.isFrozen(m64Manifest.M64_SHARD_MANIFEST.shards[0]), true);
  });
});

describe('v2.4.1 M64 Full 94-Shard Corpus Cross-Check, H7-A-01..07 Gates, H6-A-10, H6-A-14, & CLI/MCP Integration', () => {
  const readDiskShard = async shardPath => new Uint8Array(readFileSync(path.join(SHARDS_DIR, ...shardPath.split('/'))));

  it('decodes and SHA-256-verifies all 94 committed .ohge shards with H7-A-01 25D dedup, H7-A-02 diaspora quarantine, H7-A-05 zero preprints, and H7-A-07 exact effectiveN + whitespace', async () => {
    m64Loader.clearM64ShardCache();
    const manifest = m64Manifest.M64_SHARD_MANIFEST;
    assert.equal(manifest.version, '3.0.0');
    assert.equal(manifest.totalShards, 96);
    assert.equal(manifest.trackA.shardCount, 48);
    assert.equal(manifest.trackA.totalRows, 2897);
    assert.equal(manifest.trackA.totalIndividuals, 7226);
    assert.equal(manifest.trackA.totalEffectiveN, 6684.35);
    assert.equal(manifest.trackB.shardCount, 48);
    assert.equal(manifest.trackB.totalRows, 7023);
    assert.equal(manifest.trackB.totalIndividuals, 23730);
    assert.equal(manifest.trackB.totalEffectiveN, 21976.71);
    assert.equal(manifest.combinedUniqueDois, 341);

    // Null-prototype hardening on integrity manifest and M64_CITATIONS
    assert.equal(Object.getPrototypeOf(m64Manifest.OHGE_SHARD_INTEGRITY_MANIFEST), null);
    assert.equal(Object.getPrototypeOf(m64Citations.M64_CITATIONS), null);
    assert.equal(Object.keys(m64Citations.M64_CITATIONS).length, 343);
    assert.equal(m64Citations.M64_CITATION_COUNT, 343);
    assert.equal(m64Citations.M64_NET_NEW_DOI_COUNT, 60);
    assert.equal(m64Citations.resolveM64CitationByDoi('10.1038/s41586-026-10358-1'), undefined);
    assert.ok(m64Citations.resolveM64CitationByDoi('10.1016/j.cell.2021.03.039'));
    assert.ok(m64Citations.resolveM64CitationByDoi('10.1016/J.CELL.2021.03.039'));
    // H7-A-05: Upgraded published peer-reviewed DOIs present & zero preprint DOIs
    assert.ok(m64Citations.resolveM64CitationByDoi('10.1038/s41586-021-03336-2'));
    assert.ok(m64Citations.resolveM64CitationByDoi('10.1126/sciadv.adq5864'));
    assert.equal(m64Citations.resolveM64CitationByDoi('10.1101/2020.03.25.004606'), undefined);
    assert.equal(m64Citations.resolveM64CitationByDoi('10.1101/2024.05.29.596386'), undefined);
    assert.equal(m64Citations.resolveM64CitationByDoi('10.64898/2026.03.24.713889'), undefined);
    assert.equal(m64Citations.resolveM64CitationByDoi('10.21203/rs.3.rs-1993191/v1'), undefined);
    assert.equal(m64Citations.resolveM64CitationByDoi(''), undefined);

    const preprintDoiRe =
      /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn)/i;
    const preprintJournalRe = /\b(?:bioRxiv|medRxiv|preprint|Research\s+Square|arXiv)\b/i;
    for (const [doi, rec] of Object.entries(m64Citations.M64_CITATIONS)) {
      assert.equal(rec.doi, doi);
      assert.equal(preprintDoiRe.test(doi), false, `H7-A-05: preprint DOI forbidden in M64_CITATIONS: ${doi}`);
      assert.equal(preprintJournalRe.test(rec.journal), false, `H7-A-05: preprint journal forbidden: ${rec.journal}`);
      assert.ok(rec.authors.length > 0 && rec.title.length > 0 && rec.journal.length > 0 && rec.year >= 1950);
      assert.equal(rec.url, `https://doi.org/${doi}`);
    }

    // Collect all legacy v2.6.1 cohort IDs & 13,238 25D vectors for H7-A-01 coordinate deduplication gate
    const v232All = [
      ...g25.ANCIENT_COHORTS,
      ...g25.MODERN_POPULATIONS,
      ...extCorpus.EXTENDED_ANCIENT_COHORTS,
      ...extCorpus.EXTENDED_MODERN_POPULATIONS,
      ...prehistoricShard.getPrehistoricAtlasCohorts(),
    ];
    const legacyIds = new Set(v232All.map(c => c.id));
    const v232Coords = v232All.map(c => c.coords);
    assert.equal(v232Coords.length, 13213);

    const m60CompoundRe = new RegExp(
      [
        '(?:sub[-\\s_]?s', 'ah|SSA-Mix',
        'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
        '|pyg', 'm(?:y|ies)|bush', 'm[ae]n|hotten', 'tot|gyp', 's(?:y|ies)|eski',
        'mo|negri', 'to|lapp', 'ish|pure[-\\s_]?bl', 'ood(?:ed)?|master\\s+race|racial\\s+purity)',
      ].join(''),
      'i',
    );
    const qcBypassRe = /(?:[-_]QCremove\b|^Ignore_|contam(?:inated)?|fail\.due\.to\.|preQC|(?:^|[-_.])dup(?:\.|[-_]|$))/i;
    const badWsRe = /\s{2,}|^\s|\s$|\s\)|,\)/;
    const diasporaMustQuarantineRe =
      /(?:^|[\s_-])(?:CEU|ASW|ACB|MXL)(?:$|[._\s-])|^GenomeAsia_USA_|^GenomeAsia_Singapore_(?:Indian|Burmese|Igorot)$|(?:^|_)Colonial_(?:African|European)(?:$|_)/i;

    const seenTrackAIds = new Set();
    const seenTrackBIds = new Set();
    const usedDois = new Set();
    let taRows = 0;
    let tbRows = 0;
    let taEff100Total = 0;
    let tbEff100Total = 0;
    let roopkundFound = 0;
    let dunganTashkentChecked = 0;
    let hawaiianChecked = 0;
    let saintMartinChecked = 0;
    let singaporeDiasporaChecked = 0;

    for (const entry of manifest.shards) {
      const resolvedPath = m64Loader.resolveM64ShardPath(entry.track, entry.epoch, entry.worldScope);
      assert.equal(resolvedPath, entry.shardPath);
      const decoded = await m64Loader.loadM64ShardWithReader(entry.track, entry.epoch, entry.worldScope, readDiskShard);
      assert.equal(decoded.pooledRows.length, entry.rows);

      let shardEff100 = 0;
      for (const row of decoded.pooledRows) {
        assert.equal(legacyIds.has(row.id), false, `M64 cohort ${row.id} overlaps legacy v2.3.2 ID`);
        shardEff100 += Math.round(row.effectiveN * 100);

        // H7-A-07: Zero repeated/leading/trailing/pre-paren whitespace in site, country, or display
        assert.equal(badWsRe.test(row.site), false, `H7-A-07 whitespace defect in site on ${row.id}: "${row.site}"`);
        assert.equal(badWsRe.test(row.country), false, `H7-A-07 whitespace defect in country on ${row.id}: "${row.country}"`);
        assert.equal(badWsRe.test(row.display), false, `H7-A-07 whitespace defect in display on ${row.id}: "${row.display}"`);

        if (entry.track === 'track_a') {
          assert.equal(seenTrackAIds.has(row.id), false, `Duplicate Track A ID ${row.id}`);
          seenTrackAIds.add(row.id);
          assert.equal(row.coords.length, 25);
          // H7-A-01: Permanent 25D coordinate deduplication gate vs all 13,304 v2.3.2 vectors
          const rc = row.coords;
          for (let vi = 0; vi < v232Coords.length; vi++) {
            const ref = v232Coords[vi];
            const d0 = Math.abs(rc[0] - ref[0]);
            if (d0 > 0.002) continue;
            const d1 = Math.abs(rc[1] - ref[1]);
            if (d1 > 0.002) continue;
            let maxAxis = d0 > d1 ? d0 : d1;
            let sq = d0 * d0 + d1 * d1;
            for (let k = 2; k < 25; k++) {
              const df = Math.abs(rc[k] - ref[k]);
              if (df > maxAxis) maxAxis = df;
              sq += df * df;
            }
            assert.ok(maxAxis > 1e-4, `H7-A-01 exact half-LSB 25D duplicate on ${row.id} (maxAxis=${maxAxis})`);
            assert.ok(sq > 0.002 * 0.002, `H7-A-01 partial-overlap 25D duplicate on ${row.id} (d=${Math.sqrt(sq)})`);
          }
          taRows++;
        } else {
          assert.equal(seenTrackBIds.has(row.id), false, `Duplicate Track B ID ${row.id}`);
          seenTrackBIds.add(row.id);
          assert.equal(row.coords, null);
          tbRows++;
        }

        const textBlob = `${row.id} ${row.display} ${row.site} ${row.country} ${row.groupId} ${row.m68Subgroup ?? ''}`;
        assert.equal(m60CompoundRe.test(textBlob), false, `M60 leak on ${row.id}: ${textBlob}`);
        assert.equal(qcBypassRe.test(row.groupId), false, `QC leak on ${row.id}: ${row.groupId}`);
        assert.equal(licenseMeta.isCommercialSafeSpdx(row.spdx), true, `Unsafe SPDX ${row.spdx} on ${row.id}`);
        if (row.isOutlier || row.isMinorityDiasporaEnclave) {
          assert.equal(row.excludeFromKde, true, `Unquarantined outlier/diaspora on ${row.id}`);
        }
        if (/Roopkund/i.test(`${row.groupId} ${row.display}`)) {
          roopkundFound++;
          assert.equal(row.excludeFromKde, true, `Roopkund traveler ${row.id} must be quarantined from KDE`);
        }
        if (/Greenland_.*Norse/i.test(row.groupId)) {
          assert.equal(row.excludeFromKde, true, `Greenland Norse ${row.id} must be quarantined from KDE`);
        }
        // H7-A-02: Unified diaspora enclave quarantine & Honolulu re-geocoding
        if (diasporaMustQuarantineRe.test(row.groupId)) {
          assert.equal(row.isMinorityDiasporaEnclave, true, `H7-A-02 diaspora flag required on ${row.id} (${row.groupId})`);
          assert.equal(row.excludeFromKde, true, `H7-A-02 excludeFromKde required on ${row.id} (${row.groupId})`);
        }
        if (row.groupId === 'Dungan' && row.country === 'Uzbekistan') {
          dunganTashkentChecked++;
          assert.equal(row.isMinorityDiasporaEnclave, true);
          assert.equal(row.excludeFromKde, true);
        }
        if (row.groupId === 'GenomeAsia_USA_Hawaiian') {
          hawaiianChecked++;
          assert.ok(Math.abs(row.lat - 21.307) < 0.05 && Math.abs(row.lon - (-157.858)) < 0.05, 'H7-A-02 Hawaiian must be geocoded to Honolulu, not Kansas');
          assert.equal(row.isMinorityDiasporaEnclave, true);
          assert.equal(row.excludeFromKde, true);
        }
        if (row.groupId === 'SaintMartin_Colonial_African' && entry.track === 'track_b') {
          saintMartinChecked++;
          assert.equal(row.n, 3, 'H7-A-02 SaintMartin_Colonial_African must unify into single quarantined n=3 cohort');
          assert.equal(row.isMinorityDiasporaEnclave, true);
          assert.equal(row.excludeFromKde, true);
        }
        if (/^GenomeAsia_Singapore_(?:Indian|Burmese|Igorot)$/.test(row.groupId)) {
          singaporeDiasporaChecked++;
          assert.equal(row.isMinorityDiasporaEnclave, true);
          assert.equal(row.excludeFromKde, true);
        }
        if (Math.abs(row.lat - 39.83) < 0.05 && Math.abs(row.lon - (-98.58)) < 0.05) {
          assert.equal(row.excludeFromKde, true, `H7-A-02 Kansas US centroid panel ${row.id} must be quarantined from KDE`);
        }
        for (const d of row.dois) {
          assert.ok(m64Citations.M64_CITATIONS[d], `Missing M64 citation ${d} for ${row.id}`);
          usedDois.add(d);
        }
      }

      // H7-A-07: Exact 0.00 parity between decoded effectiveN sum and manifest entry
      assert.equal(
        shardEff100 / 100,
        entry.effectiveN,
        `H7-A-07 effectiveN mismatch on ${entry.shardPath}: decoded=${shardEff100 / 100} vs manifest=${entry.effectiveN}`,
      );
      if (entry.track === 'track_a') taEff100Total += shardEff100;
      else tbEff100Total += shardEff100;
    }

    assert.equal(taRows, 2897);
    assert.equal(tbRows, 7023);
    assert.equal(taEff100Total / 100, manifest.trackA.totalEffectiveN);
    assert.equal(tbEff100Total / 100, manifest.trackB.totalEffectiveN);
    assert.ok(roopkundFound >= 1, 'Expected Roopkund-B cohorts present and quarantined');
    assert.equal(dunganTashkentChecked, 1, 'Expected Uzbekistan Tashkent Dungan quarantined');
    assert.equal(hawaiianChecked, 0, 'H19-B-03: GenomeAsia_USA_Hawaiian purged');
    assert.equal(saintMartinChecked, 1, 'Expected unified SaintMartin_Colonial_African quarantined');
    assert.equal(singaporeDiasporaChecked, 0, 'H19-B-03: GenomeAsia Singapore rows purged');
    assert.equal(usedDois.size, 341, 'All 341 M64 citations must be actively referenced across the 96 shards (0 orphans)');

    // H7-A-03: Per-caller AbortSignal isolation on loadM64ShardWithReader (both signal option and independent abortable readers)
    m64Loader.clearM64ShardCache();
    const realPreEur = readFileSync(path.join(SHARDS_DIR, 'track-a-g25-pooled', 'prehistoric', 'europe.ohge'));
    let sharedReadCalls = 0;
    const delayedSharedReader = async () => {
      sharedReadCalls++;
      await new Promise(resolve => setTimeout(resolve, 35));
      return new Uint8Array(realPreEur);
    };
    const acSharedA = new AbortController();
    const acSharedB = new AbortController();
    const pSharedA = m64Loader.loadM64ShardWithReader('track_a', 'prehistoric', 'europe', delayedSharedReader, { signal: acSharedA.signal });
    const pSharedB = m64Loader.loadM64ShardWithReader('track_a', 'prehistoric', 'europe', delayedSharedReader, { signal: acSharedB.signal });
    acSharedA.abort();
    const [resSharedA, resSharedB] = await Promise.allSettled([pSharedA, pSharedB]);
    assert.equal(resSharedA.status, 'rejected');
    assert.equal(resSharedB.status, 'fulfilled');
    assert.equal(sharedReadCalls, 1, 'Shared cache must invoke readBytes once while isolating Caller A abort');

    // Pre-aborted signal rejects immediately without calling reader
    const preAborted = new AbortController();
    preAborted.abort();
    let preAbortedCalls = 0;
    await assert.rejects(
      () =>
        m64Loader.loadM64ShardWithReader(
          'track_a',
          'prehistoric',
          'europe',
          async () => {
            preAbortedCalls++;
            return new Uint8Array(realPreEur);
          },
          { cache: false, signal: preAborted.signal },
        ),
      err => err && err.name === 'AbortError',
    );
    assert.equal(preAbortedCalls, 0);
    await assert.rejects(
      () => m64Loader.loadM64MultiShardPane([], readDiskShard, { signal: preAborted.signal }),
      err => err && err.name === 'AbortError',
    );

    // Independent abortable reader closures: Caller A aborting its reader must not poison Callers B & C (coalesced retry)
    m64Loader.clearM64ShardCache();
    const acIndA = new AbortController();
    const acIndB = new AbortController();
    const acIndC = new AbortController();
    let indRetryCalls = 0;
    const mkAbortableReader = (sig, trackRetry = false) => async () => {
      if (trackRetry) indRetryCalls++;
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, 35);
        sig.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
      return new Uint8Array(realPreEur);
    };
    const pIndA = m64Loader.loadM64ShardWithReader('track_a', 'prehistoric', 'europe', mkAbortableReader(acIndA.signal));
    const pIndB = m64Loader.loadM64ShardWithReader('track_a', 'prehistoric', 'europe', mkAbortableReader(acIndB.signal, true));
    const pIndC = m64Loader.loadM64ShardWithReader('track_a', 'prehistoric', 'europe', mkAbortableReader(acIndC.signal, true));
    acIndA.abort();
    const [resIndA, resIndB, resIndC] = await Promise.allSettled([pIndA, pIndB, pIndC]);
    assert.equal(resIndA.status, 'rejected');
    assert.equal(resIndB.status, 'fulfilled');
    assert.equal(resIndC.status, 'fulfilled');
    assert.equal(indRetryCalls, 1, 'Peer waiters B and C must coalesce onto one retry after Caller A aborts');

    // Multi-shard pane helper & fail-closed SRI mismatch on loader
    const multiRes = await m64Loader.loadM64MultiShardPane(
      [
        { track: 'track_a', epoch: 'medieval', worldScope: 'europe' },
        { track: 'track_b', epoch: 'early_modern', worldScope: 'south_asia' },
      ],
      readDiskShard,
    );
    assert.equal(multiRes.shards.length, 2);
    assert.equal(multiRes.paneBasisSha256, null);

    await assert.rejects(
      () =>
        m64Loader.loadM64ShardWithReader(
          'track_a',
          'medieval',
          'europe',
          async () => new Uint8Array(64),
          { cache: false },
        ),
      /byte length/,
    );
    const realMedBytes = readFileSync(path.join(SHARDS_DIR, 'track-a-g25-pooled', 'medieval', 'europe.ohge'));
    const badShaBytes = new Uint8Array(realMedBytes);
    badShaBytes[badShaBytes.length - 1] ^= 0xff;
    await assert.rejects(
      () =>
        m64Loader.loadM64ShardWithReader(
          'track_a',
          'medieval',
          'europe',
          async () => badShaBytes,
          { cache: false },
        ),
      /SHA-256 SRI/,
    );
    assert.throws(() => m64Loader.decodeM64ShardBytes('nonexistent.ohge', new Uint8Array(64)), RangeError);
  });

  it('verifies H6-A-10 (openBasisPane maxOpenPcaSamples >= 50_000 + unit_sum_rms_normalized), H6-A-14 (M64DatasetId), and CLI/MCP read-only commands', async () => {
    // H6-A-10: openBasisPane upgrades
    assert.ok(pane.OPEN_BASIS_PANE_CONSTANTS.maxOpenPcaSamples >= 50_000);
    assert.equal(pane.OPEN_BASIS_PANE_CONSTANTS.openPane16dScaleMode, 'unit_sum_rms_normalized');
    assert.equal(pane.OPEN_BASIS_PANE_CONSTANTS.openPane16dDimensions, 16);
    assert.equal(pane.OPEN_BASIS_PANE_CONSTANTS.openPane16dVectorScale, 10_000);
    // Unit-norm eigenvectors u_{i,k} scaled via unit_sum_rms_normalized have E[||x_i||^2] = 1.0
    const s = 1 / Math.sqrt(2);
    const rmsEvec = `#eigvals: 3.0 1.0\nS1 ${s} ${s} PopA\nS2 ${-s} ${-s} PopB\n`;
    const rmsBundle = pane.parseSmartpcaEvec(rmsEvec, { scaleMode: 'unit_sum_rms_normalized' });
    assert.equal(rmsBundle.scaleMode, 'unit_sum_rms_normalized');
    assert.equal(rmsBundle.scaled, true);
    const avgNormSq =
      rmsBundle.samples.reduce((acc, smp) => acc + smp.coords.reduce((a, v) => a + v * v, 0), 0) /
      rmsBundle.samples.length;
    assert.ok(Math.abs(avgNormSq - 1.0) < 1e-12, `Expected E[||x_i||^2]=1.0, got ${avgNormSq}`);

    // H6-A-14: M64DatasetId entries registered & commercial-safe
    assert.equal(licenseMeta.M64_DATASET_IDS.length, 6);
    assert.equal(licenseMeta.M64_LICENSE_ENTRIES.length, 6);
    for (const id of licenseMeta.M64_DATASET_IDS) {
      const meta = licenseMeta.getDatasetLicenseMeta(id);
      assert.equal(meta.commercialSafe, true);
      assert.deepEqual(licenseMeta.validateDatasetLicenseMeta(meta), []);
    }
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./ohge-decode')?.datasetId, 'm64OhgeFormatCodec');
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./ohge-crypto')?.datasetId, 'm64OhgeFormatCodec');
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./ohgeCrypto')?.datasetId, 'm64OhgeFormatCodec');
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m64-shards/track-a-g25-pooled/prehistoric/europe.ohge')?.datasetId,
      'm64PrehistoricExpansion',
    );
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m64-shards/track-b-pane-pooled-meta/early_modern/europe.ohge')?.datasetId,
      'm64EarlyModernCorpus',
    );
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m64-shards/track-a-g25-pooled/medieval/europe.ohge')?.datasetId,
      'm64TrackACalibratedG25',
    );
    const tbMedMeta = licenseMeta.getDatasetLicenseMetaBySubpath('./m64-shards/track-b-pane-pooled-meta/medieval/europe.ohge');
    assert.equal(tbMedMeta?.datasetId, 'm64TrackBPoseidonAndPrimaryCcBy');
    assert.equal(tbMedMeta?.spdx, 'CC-BY-4.0');
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./shards/m64/track-b-pane-pooled-meta/medieval/europe.ohge')?.datasetId,
      'm64TrackBPoseidonAndPrimaryCcBy',
    );
    // H7-A-07: m64TrackBAadrCore subpaths must align with shipped shards/m64/ directories (zero dead track-b-aadr-core/*)
    const aadrCoreMeta = licenseMeta.getDatasetLicenseMeta('m64TrackBAadrCore');
    assert.deepEqual(aadrCoreMeta.subpaths, [
      './m64-shards/track-b-pane-pooled-meta/*',
      './shards/m64/track-b-pane-pooled-meta/*',
    ]);
    for (const entry of licenseMeta.M64_LICENSE_ENTRIES) {
      for (const sp of entry.subpaths) {
        if (sp.endsWith('/*')) {
          const relDir = sp.replace(/^\.\/(?:m64-shards|shards\/m64)\//, '').replace(/\/\*$/, '');
          assert.ok(
            statSync(path.join(SHARDS_DIR, ...relDir.split('/'))).isDirectory(),
            `H7-A-07 dead shard wildcard subpath on ${entry.datasetId}: ${sp}`,
          );
        }
      }
    }
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m64-shards/track-a-g25-pooled/../secret'),
      undefined,
    );

    // CLI read-only m64-shards + catalog --kind m64-shards + empty-flag rejection
    const cliEmptyTrack = await runCli(['m64-shards', '--track=', '--json']);
    assert.equal(cliEmptyTrack.exitCode, 1);
    const cliMan = await runCli(['m64-shards', '--mode', 'manifest', '--track', 'track_a', '--json']);
    assert.equal(cliMan.exitCode, 0, cliMan.stderr);
    assert.equal(cliMan.data.matchedShards, 48);
    assert.equal(cliMan.data.totalShards, 96);

    const cliShard = await runCli([
      'm64-shards', '--mode', 'shard', '--track', 'track_a', '--epoch', 'early_modern', '--scope', 'europe', '--limit', '5', '--json',
    ]);
    assert.equal(cliShard.exitCode, 0, cliShard.stderr);
    assert.equal(cliShard.data.header.epoch, 'early_modern');
    assert.ok(cliShard.data.returnedCount >= 1 && cliShard.data.returnedCount <= 5);

    const cliCit = await runCli(['m64-shards', '--mode', 'citations', '--query', '10.1016/j.cell.2021.03.039', '--json']);
    assert.equal(cliCit.exitCode, 0, cliCit.stderr);
    assert.equal(cliCit.data.totalCitations, 343);
    assert.ok(cliCit.data.matchedCount >= 1);

    const cliCat = await runCli(['catalog', '--kind', 'm64-shards', '--json']);
    assert.equal(cliCat.exitCode, 0, cliCat.stderr);
    assert.equal(cliCat.data.manifest.totalShards, 96);

    // MCP read-only ohge_m64_shards + g25_m64_shards alias + g25_catalog m64_shards
    const mcpMan = await handleMcpMessage({
      jsonrpc: '2.0', id: 301, method: 'tools/call',
      params: { name: 'ohge_m64_shards', arguments: { mode: 'manifest', track: 'track_b' } },
    });
    const mcpManData = JSON.parse(mcpMan.result.content[0].text);
    assert.equal(mcpManData.matchedShards, 48);

    const mcpAlias = await handleMcpMessage({
      jsonrpc: '2.0', id: 302, method: 'tools/call',
      params: { name: 'g25_m64_shards', arguments: { mode: 'shard', track: 'track_b', epoch: 'medieval', scope: 'europe', limit: 5 } },
    });
    const mcpAliasData = JSON.parse(mcpAlias.result.content[0].text);
    assert.equal(mcpAliasData.header.track, 'track_b');
    assert.equal(mcpAliasData.returnedCount, 5);

    const mcpCit = await handleMcpMessage({
      jsonrpc: '2.0', id: 303, method: 'tools/call',
      params: { name: 'ohge_m64_shards', arguments: { mode: 'citations', query: '10.1016/j.cell.2021.03.039' } },
    });
    assert.equal(JSON.parse(mcpCit.result.content[0].text).totalCitations, 343);
    assert.ok(JSON.parse(mcpCit.result.content[0].text).matchedCount >= 1);

    const mcpCat = await handleMcpMessage({
      jsonrpc: '2.0', id: 304, method: 'tools/call',
      params: { name: 'g25_catalog', arguments: { kind: 'm64_shards' } },
    });
    assert.equal(JSON.parse(mcpCat.result.content[0].text).manifest.totalShards, 96);
  });
});
