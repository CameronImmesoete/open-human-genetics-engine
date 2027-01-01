import assert from 'node:assert/strict';
import { EXPECTED_DATASET_LICENSE_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_M89_CORPUS_VERSION } from './helpers/parityManifest.mjs';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const M64_DIR = path.join(REPO_ROOT, 'shards', 'm64');
const M73_DIR = path.join(REPO_ROOT, 'shards', 'm73');
const M89_DIR = path.join(REPO_ROOT, 'shards', 'm89');

const imp = f => import(pathToFileURL(path.join(DIST_DIR, f)).href);
const g25 = await imp('index.js');
const ohge = await imp('ohgeDecode.js');
const m64Manifest = await imp('m64Manifest.js');
const m64Citations = await imp('m64Citations.js');
const m64Loader = await imp('m64Loader.js');
const m73Manifest = await imp('m73Manifest.js');
const m73Loader = await imp('m73Loader.js');
const m89Manifest = await imp('m89Manifest.js');
const m89Citations = await imp('m89Citations.js');
const m89Loader = await imp('m89Loader.js');
const mca = await imp('multiComponentAffinity.js');
const rsidFull = await imp('rsidExplorer.js');
const rsidNc = await imp('rsidExplorerNonClinical.js');
const licenseMeta = await imp('licenseMeta.js');
const { auditCompetitorBrandPolicy } = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-repo-policy.mjs')).href
);

const { readLedger, reconcileWithLedger } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'm89-archive-reconcile.mjs')).href);

const PREPRINT_DOI_RE =
  /^(?:10\.1101\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898\/|10\.21203\/rs\.|10\.48550\/arXiv|10\.31219\/|10\.2139\/ssrn|10\.20944\/)/i;

function traceTransitiveDistClosure(entryFile) {
  const impRe = /(?:import|export)\s+(?:[^'"]*\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const visited = new Set();
  const stack = [path.join(DIST_DIR, entryFile)];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    const code = readFileSync(cur, 'utf8');
    impRe.lastIndex = 0;
    let m;
    while ((m = impRe.exec(code)) !== null) {
      stack.push(path.resolve(path.dirname(cur), m[1]));
    }
  }
  return [...visited].map(p => path.relative(REPO_ROOT, p).replace(/\\/g, '/')).sort();
}

describe('v4.7.0 M89 Multi-Epoch .ohge v2 Shards (30,706 Rows / 70,981 Unique Individuals / 446 DOIs)', () => {
  it('enforces 0 B eager root FLJS, pure browser-ESM, package.json subpath parity, and licenseMeta registration', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    for (const mod of ['m89Manifest', 'm89Citations', 'm89Loader', 'ohgeV2', 'deltaZigZagCodec']) {
      assert.equal(indexJs.includes(mod), false, `dist/index.js must not eagerly import ${mod}`);
    }
    assert.ok(statSync(path.join(DIST_DIR, 'index.js')).size <= 1500);

    const forbiddenRuntimeRe = /\b(?:node:|require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()/;
    for (const f of ['m89Manifest.js', 'm89Citations.js', 'm89Loader.js', 'mtdnaMacroClade.js', 'deltaZigZagCodec.js']) {
      const code = readFileSync(path.join(DIST_DIR, f), 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must remain pure browser-ESM`);
    }

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    for (const sp of [
      './m89-manifest',
      './m89Manifest',
      './m89-citations',
      './m89Citations',
      './m89-loader',
      './m89Loader',
      './m89-shards/*',
      './shards/m89/*',
    ]) {
      assert.ok(pkg.exports[sp], `Missing package.json export ${sp}`);
    }

    const m89Meta = licenseMeta.getDatasetLicenseMeta('m89Wave3aShards');
    assert.equal(m89Meta.spdx, 'CC-BY-4.0');
    assert.equal(m89Meta.commercialSafe, true);
    assert.equal(m89Meta.version, m89Manifest.M89_SHARD_MANIFEST.version);
    assert.ok(
        m89Meta.title.includes('30,833 Rows') &&
        m89Meta.title.includes('71,215 Unique Individuals') &&
        m89Meta.title.includes('452 DOIs'),
    );
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./m89-loader')?.datasetId, 'm89Wave3aShards');
    assert.equal(
      licenseMeta.getDatasetLicenseMetaBySubpath('./m89-shards/track-a-g25-pooled/medieval/europe.ohge')?.datasetId,
      'm89Wave3aShards',
    );
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
  });

  it('decodes all 85 .ohge v2 shards + shared-dict.ohge with exact v4.9.0 3-Tier OpenPCA-25 counts, RMSE <= 0.00015, 0.000000 KDE delta, and 452 zero-orphan DOIs', async () => {
    const manifest = m89Manifest.M89_SHARD_MANIFEST;
    assert.equal(Object.isFrozen(manifest), true);
    assert.equal(Object.isFrozen(manifest.byEpoch), true);
    assert.equal(Object.isFrozen(manifest.byScope), true);
    assert.equal(manifest.version, EXPECTED_M89_CORPUS_VERSION);
    assert.equal(manifest.deliveryTier, 'wave4_openpca25_3tier_ohge_v2');
    assert.equal(manifest.shards.length, 85);
    assert.equal(manifest.totalUniqueCohorts, 30833);
    assert.equal(manifest.totalUniqueIndividuals, 71215);
    assert.equal(manifest.activeSiteAnchors, 4835);
    assert.equal(manifest.openPca25SiteAnchors, 4315);
    assert.ok((manifest.byScope?.south_asia ?? 0) >= 1101);
    assert.ok((manifest.byScope?.sub_saharan_africa ?? 0) >= 759);
    assert.ok((manifest.byScope?.americas ?? 0) >= 1669);
    assert.ok(manifest.byEpoch.copper_bronze >= 4985);
    assert.ok(manifest.byEpoch.migration >= 4242);
    assert.ok(manifest.byEpoch.medieval >= 3664);
    assert.ok(manifest.totalOhgeBytes <= 2_600_000, `M89 bytes ${manifest.totalOhgeBytes} > 2,600,000`);
    assert.ok(manifest.vectorRmse25d <= 0.00015, `M89 25D RMSE ${manifest.vectorRmse25d} > 0.00015`);
    assert.equal(m89Citations.M89_CITATION_COUNT, 452);
    assert.equal(Object.keys(m89Citations.M89_CITATIONS).length, 452);

    const readDiskM89 = async rel => new Uint8Array(readFileSync(path.join(M89_DIR, ...rel.split('/'))));
    m89Loader.clearM89ShardCache();
    const sharedDict = await m89Loader.loadM89SharedDictWithReader(readDiskM89);
    assert.equal(sharedDict.dictHash32, m89Manifest.M89_SHARED_DICT_INTEGRITY.dictHash32);

    const seenIds = new Set();
    const usedDois = new Set();
    const taSampleIds = new Set();
    const tbSampleIds = [];
    const allRows = [];
    const sampleIdRe = /(?<![A-Za-z0-9])(i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4})(?![A-Za-z0-9])/gi;
    const byScope = {};
    const byEpoch = {};
    let totalRows = 0;
    let totalInds = 0;
    let totalBytes = statSync(path.join(M89_DIR, 'shared-dict.ohge')).size;

    for (const entry of manifest.shards) {
      assert.equal(m89Loader.resolveM89ShardPath(entry.track, entry.epoch, entry.worldScope), entry.shardPath);
      const raw = await readDiskM89(entry.shardPath);
      totalBytes += raw.length;
      const dec = m89Loader.decodeM89ShardBytes(entry.shardPath, raw, sharedDict);
      assert.equal(Object.isFrozen(dec), true);
      assert.equal(Object.isFrozen(dec.pooledRows), true);
      assert.equal(dec.pooledRows.length, entry.rows);

      let activeAll = 0;
      let activeValid = 0;
      for (const r of dec.pooledRows) {
        const isSitePool = entry.epoch !== 'modern' && r.groupId.startsWith('SitePool_');
        if (!isSitePool) {
          allRows.push(r);
          totalInds += r.n;
        }
        totalRows++;
        byScope[entry.worldScope] = (byScope[entry.worldScope] ?? 0) + 1;
        byEpoch[entry.epoch] = (byEpoch[entry.epoch] ?? 0) + 1;
        assert.equal(seenIds.has(r.id), false, `Duplicate global ID ${r.id}`);
        seenIds.add(r.id);
        assert.equal(/^GenomeAsia_/i.test(r.groupId), false, `Forbidden GenomeAsia row ${r.id}`);
        assert.equal(r.country.length <= 3 && r.country !== 'UAE', false, `Truncated country ${r.country} on ${r.id}`);
        assert.equal(/^(?:ND|NA|N\/A|NONE|UNKNOWN)$/i.test(r.groupId), false, `Placeholder groupId ${r.groupId} on ${r.id}`);
        assert.equal(r.lon > 0 && /\b(?:Cuba|Mexico)\b/i.test(r.country), false, `Sign-flipped Americas row ${r.id}`);
        const sTxt = `${r.id} ${r.groupId} ${r.display} ${r.site}`;
        const toks = [];
        sampleIdRe.lastIndex = 0;
        let sm;
        while ((sm = sampleIdRe.exec(sTxt)) !== null) toks.push(sm[1].toLowerCase());
        if (entry.track === 'track_a') {
          for (const t of toks) taSampleIds.add(t);
        } else if (toks.length > 0 && !isSitePool) {
          tbSampleIds.push([r.id, toks]);
        }
        assert.equal(Object.is(r.lat, -0), false);
        assert.equal(Object.is(r.lon, -0), false);
        if (entry.track === 'track_a') {
          assert.ok(Array.isArray(r.coords) && r.coords.length === 25);
          for (const c of r.coords) assert.equal(Object.is(c, -0), false);
        } else if (r.coords !== null) {
          assert.equal(dec.header.basisCode, 3);
          assert.equal(r.coords.length, 25);
          for (const c of r.coords) assert.equal(Object.is(c, -0), false);
        }
        const validKde =
          !r.isOutlier &&
          !r.isMinorityDiasporaEnclave &&
          (isSitePool || (entry.epoch === 'modern' && r.n >= 3 && r.effectiveN >= 3.0));
        if (!validKde) {
          assert.equal(r.excludeFromKde, true, `Row ${r.id} must be excluded from KDE`);
        }
        if (!r.excludeFromKde) {
          activeAll += r.effectiveN;
          if (validKde) {
            activeValid += r.effectiveN;
          }
        }
        for (const d of r.dois) {
          assert.equal(d, d.toLowerCase(), `Non-lowercase DOI ${d}`);
          assert.equal(PREPRINT_DOI_RE.test(d), false, `Preprint DOI ${d}`);
          assert.equal(ohge.EMBARGOED_DOI_SET.has(d), false, `Embargoed DOI ${d}`);
          assert.ok(m89Citations.resolveM89CitationByDoi(d), `Orphan DOI ${d}`);
          usedDois.add(d);
        }
      }
      assert.equal(Math.abs(activeAll - activeValid), 0, `Non-zero KDE delta on ${entry.shardPath}`);
    }

    // Labels can share a sample name by accident. The ledger proves which rows are different people.
    const proven = new Set([...reconcileWithLedger(allRows, readLedger()).personByPin.keys()].map(r => r.id));
    for (const [tbId, toks] of tbSampleIds.filter(([id]) => !proven.has(id))) {
      assert.equal(toks.some(t => taSampleIds.has(t)), false, `Cross-track sample-ID duplicate on ${tbId}: ${toks.join(',')}`);
    }

    assert.equal(totalRows, 30833);
    assert.equal(totalInds, 71215);
    const licMod = await import('../dist/licenseMeta.js');
    const m89Lic = licMod.DATASET_LICENSE_REGISTRY.m89Wave3aShards;
    assert.equal(m89Lic.version, manifest.version);
    for (const v470Doi of [
      '10.1038/s41598-026-66094-z',
      '10.3389/fgene.2026.1864752',
      '10.1038/s41586-025-08793-7',
      '10.1126/sciadv.abo3609',
      '10.1186/s13059-026-03968-5',
      '10.1186/s13059-026-04277-7',
      '10.1186/s13059-026-04145-4',
      '10.1126/sciadv.ady8614',
      '10.1038/s41467-025-63789-1',
      '10.1126/sciadv.adw8219',
      '10.1186/s13059-026-03943-0',
      '10.1371/journal.pgen.1006976',
      '10.1186/s13059-025-03707-2',
      '10.1002/ajpa.70351',
      '10.1038/s42003-025-08073-0',
      '10.1016/j.ajhg.2024.10.022',
      '10.1016/j.isci.2025.113086',
    ]) {
      assert.ok(m89Lic.primaryDois.includes(v470Doi), `m89Wave3aShards.primaryDois missing v4.7.0 DOI ${v470Doi}`);
    }
    assert.deepEqual(byScope, manifest.byScope);
    assert.deepEqual(byEpoch, manifest.byEpoch);
    assert.ok(byScope.south_asia >= 1101);
    assert.ok(byScope.sub_saharan_africa >= 759);
    assert.ok(byScope.americas >= 1669);
    assert.ok(byEpoch.copper_bronze >= 4985);
    assert.ok(byEpoch.migration >= 4242);
    assert.ok(byEpoch.medieval >= 3664);
    assert.equal(totalBytes, manifest.totalOhgeBytes);
    assert.equal(usedDois.size, 452);
  });

  it('returns immutable defensive clones from cached loadM89ShardWithReader and enforces AbortSignal isolation + fail-closed SRI', async () => {
    const readDiskM89 = async rel => new Uint8Array(readFileSync(path.join(M89_DIR, ...rel.split('/'))));
    m89Loader.clearM89ShardCache();
    let readCalls = 0;
    const countedReader = async rel => {
      readCalls++;
      return readDiskM89(rel);
    };

    const a = await m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', countedReader);
    const b = await m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', countedReader);
    assert.equal(readCalls, 2, 'shared-dict.ohge + shard read once and memoized');
    assert.notStrictEqual(a, b, 'cached hits must return distinct defensive clones');
    assert.notStrictEqual(a.pooledRows, b.pooledRows);
    assert.equal(Object.isFrozen(a), true);
    assert.equal(Object.isFrozen(b.pooledRows[0]), true);

    // AbortSignal rejection (pre-aborted)
    const preAborted = new AbortController();
    preAborted.abort('cancelled');
    await assert.rejects(
      () => m89Loader.loadM89ShardWithReader('track_b', 'early_modern', 'europe', readDiskM89, { signal: preAborted.signal }),
      err => err && err.name === 'AbortError',
    );

    // F-01: Concurrent two-caller AbortSignal isolation during delayed shared-dict.ohge load
    m89Loader.clearM89ShardCache();
    let releaseDict;
    const dictGate = new Promise(r => { releaseDict = r; });
    const delayedReader = async rel => {
      if (rel === 'shared-dict.ohge') await dictGate;
      return readDiskM89(rel);
    };
    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const p1 = m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', delayedReader, { signal: ac1.signal });
    const p2 = m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', delayedReader, { signal: ac2.signal });
    ac1.abort('caller1_cancel');
    await assert.rejects(() => p1, err => err && err.name === 'AbortError');
    releaseDict();
    const ok2 = await p2;
    assert.ok(ok2.pooledRows.length > 0, 'Caller 2 must succeed when Caller 1 aborts during shared-dict load');

    // F-02: Unvalidated caller-supplied sharedDict fails synchronously without poisoning cache for concurrent callers
    const realDict = await m89Loader.loadM89SharedDictWithReader(readDiskM89);
    m89Loader.clearM89ShardCache();
    const badDict = { ...realDict, dictHash32: 12345 };
    await assert.rejects(
      () => m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', readDiskM89, { sharedDict: badDict }),
      RangeError,
    );
    const cleanAfterBad = await m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', readDiskM89);
    assert.ok(cleanAfterBad.pooledRows.length > 0);

    // Tampered SRI fails closed
    const validBytes = await readDiskM89('track-a-g25-pooled/early_modern/europe.ohge');
    const tampered = new Uint8Array(validBytes);
    tampered[tampered.length - 1] ^= 0xff;
    await assert.rejects(
      () => m89Loader.loadM89ShardWithReader('track_a', 'early_modern', 'europe', async rel => (rel === 'shared-dict.ohge' ? readDiskM89(rel) : tampered), { cache: false }),
      RangeError,
    );

    const batch = await m89Loader.loadM89ShardsWithReader(
      [
        { track: 'track_a', epoch: 'early_modern', worldScope: 'europe' },
        { track: 'track_b', epoch: 'early_modern', worldScope: 'europe' },
      ],
      readDiskM89,
    );
    assert.equal(batch.length, 2);
  });
});

describe('v3.0.0 Deliverable B (m28-44): Cycle 18 & 19 Engine Hardening Regression Suite (H18-B-06..08, H19-B-01..10)', () => {
  it('H18-B-06: analyzeDuoGenomes deduplicates discordant probes symmetrically and preserves self-identity (0 IBS0)', () => {
    const linesA = ['# rsid\tchromosome\tposition\tgenotype'];
    for (let i = 0; i < 25; i++) {
      const bp = 1_000_000 + i * 400_000;
      linesA.push(`rs_hom_${i}\t1\t${bp}\tAA`);
    }
    // Discordant duplicate multi-probe coordinate at chr1:6,000,000
    linesA.push('rs_dup_1\t1\t6000000\tAA');
    linesA.push('rs_dup_2\t1\t6000000\tGG');
    const textA = linesA.join('\n');

    const selfRes = g25.analyzeDuoGenomes(textA, textA);
    assert.equal(selfRes.kinship.ibs0Count, 0, 'Self-comparison must produce 0 IBS0 despite discordant duplicate probe');
    assert.equal(selfRes.sharedSegments.length, 1);
    assert.ok(selfRes.totalSharedCm >= 9.0, `Expected unbroken >= 9 cM self segment, got ${selfRes.totalSharedCm}`);

    const linesB = ['# rsid\tchromosome\tposition\tgenotype'];
    for (let i = 0; i < 25; i++) {
      const bp = 1_000_000 + i * 400_000;
      linesB.push(`rs_hom_${i}\t1\t${bp}\t${i % 4 === 0 ? 'AG' : 'AA'}`);
    }
    linesB.push('rs_dup_b\t1\t6000000\tAA');
    const textB = linesB.join('\n');

    const ab = g25.analyzeDuoGenomes(textA, textB);
    const ba = g25.analyzeDuoGenomes(textB, textA);
    assert.equal(ab.kinship.ibs0Count, ba.kinship.ibs0Count);
    assert.equal(ab.kinship.kinshipPhi, ba.kinship.kinshipPhi);
    assert.equal(ab.totalSharedCm, ba.totalSharedCm);
  });

  it('H18-B-07: fitPcaModel and identifiability Jacobi solvers rotate small-scale (5e-8) rank-1 clouds accurately', () => {
    const vNeg = Array(25).fill(-5e-8);
    const vPos = Array(25).fill(5e-8);
    const pca = g25.fitPcaModel([vNeg, vPos]);
    assert.ok(pca.varianceExplained10[0] > 0.999999, `Expected PC1 variance ~1.0, got ${pca.varianceExplained10[0]}`);
    for (let k = 0; k < 25; k++) {
      assert.ok(Math.abs(Math.abs(pca.components10[0][k]) - 0.2) < 1e-9, `PC1[${k}] = ${pca.components10[0][k]}`);
    }

    // Collinear small-scale sources in identifiability Gram matrix
    const s1 = { group: 'S1', coords: Array(25).fill(5e-8) };
    const s2 = { group: 'S2', coords: Array(25).fill(5e-8) };
    const idAudit = g25.computeSourceIdentifiability([s1, s2], Array(25).fill(5e-8));
    assert.ok(idAudit.conditionNumber >= 1e6 || !Number.isFinite(idAudit.conditionNumber));
    assert.equal(idAudit.effectiveRank, 1);

    // F-03: Subnormal finite vectors (1e-310) must not overflow 1/maxRawAbs into NaN
    const subPca = g25.fitPcaModel([Array(25).fill(-1e-310), Array(25).fill(1e-310)]);
    assert.equal(Number.isFinite(subPca.varianceExplained10[0]), true);
    assert.equal(Number.isFinite(subPca.components10[0][0]), true);
  });

  it('H18-B-08: estimateAdmixtureClock never inverts confidenceInterval95 or places point estimate outside CI', () => {
    const twoTractChroms = [
      { chrom: 1, segments: [{ ancestry: 'EUR_NFE', startBp: 1, endBp: 240_000_001, snpCount: 100 }] },
      { chrom: 2, segments: [{ ancestry: 'EUR_NFE', startBp: 1, endBp: 240_000_001, snpCount: 100 }] },
    ];
    const r2 = g25.estimateAdmixtureClock(twoTractChroms, {
      genomeWideShares: { EUR_NFE: 0.05, AFR: 0.95 },
      minTractCm: 15,
    });
    assert.ok(r2.estimatedGenerations !== null && r2.confidenceInterval95 !== null);
    assert.ok(r2.confidenceInterval95[0] <= r2.estimatedGenerations, `CI low ${r2.confidenceInterval95[0]} > est ${r2.estimatedGenerations}`);
    assert.ok(r2.estimatedGenerations <= r2.confidenceInterval95[1], `est ${r2.estimatedGenerations} > CI high ${r2.confidenceInterval95[1]}`);

    const fortyTracts = Array.from({ length: 20 }, (_, i) => ({
      chrom: i + 1,
      segments: [
        { ancestry: 'EUR_NFE', startBp: 1, endBp: 340_136_055, snpCount: 100 },
        { ancestry: 'EUR_NFE', startBp: 340_136_056, endBp: 680_272_110, snpCount: 100 },
      ],
    }));
    const r40 = g25.estimateAdmixtureClock(fortyTracts, {
      genomeWideShares: { EUR_NFE: 0.02, AFR: 0.98 },
      minTractCm: 0,
    });
    assert.ok(r40.estimatedGenerations !== null && r40.confidenceInterval95 !== null);
    assert.ok(r40.confidenceInterval95[0] <= r40.estimatedGenerations);
    assert.ok(r40.estimatedGenerations <= r40.confidenceInterval95[1]);
  });

  it('H19-B-01 & H19-B-05: enforces 100% transitive-AST G25-free closure across ALL 13 firewalled subpaths and shrinks ./phylotree-auditor to < 100 KB', () => {
    const forbiddenG25 = new Set([
      'dist/citations.js',
      'dist/datasets.js',
      'dist/extendedCorpus.js',
      'dist/corpusShards.js',
      'dist/parser.js',
      'dist/solver.js',
      'dist/pca.js',
      'dist/kriging.js',
      'dist/territories.js',
      'dist/vectorCodec.js',
      'dist/genome.js',
      'dist/mtdna.js',
    ]);
    const firewalledEntries = [
      'rsidExplorerNonClinical.js',
      'multiComponentAffinity.js',
      'openBasisPane.js',
      'argTreeExplorer.js',
      'archaicDeserts.js',
      'selectionSvLab.js',
      'languageAtlas.js',
      'phylotreeAuditor.js',
      'ohgeV2.js',
      'ohgeDecode.js',
      'm64Loader.js',
      'm73Loader.js',
      'm89Loader.js',
    ];
    for (const entry of firewalledEntries) {
      const closure = traceTransitiveDistClosure(entry);
      for (const rel of closure) {
        assert.equal(
          forbiddenG25.has(rel) || rel.startsWith('dist/shard'),
          false,
          `Firewalled subpath ${entry} transitively imported G25 module ${rel}`,
        );
      }
    }

    // H19-B-01 payload verification: ./phylotree-auditor closure drops from 1.09 MB to < 100 KB
    const phyloClosure = traceTransitiveDistClosure('phylotreeAuditor.js');
    const phyloBytes = phyloClosure.reduce((acc, rel) => acc + statSync(path.join(REPO_ROOT, rel)).size, 0);
    assert.ok(phyloBytes < 100_000, `./phylotree-auditor closure ${phyloBytes} B must be < 100,000 B (was 1.09 MB)`);

    // H19-B-05: zero hardcoded Eurogenes_Davidski_Official in dist/ohgeDecode.js
    const ohgeJs = readFileSync(path.join(DIST_DIR, 'ohgeDecode.js'), 'utf8');
    assert.equal(ohgeJs.includes('Eurogenes_Davidski_Official'), false);
    assert.equal(ohgeJs.includes('vectorCodec'), false);
  });

  it('H19-B-02: excludes rs1042713 (ADRB2) and rs17602729 (AMPD1) from ./rsid-explorer/non-clinical while keeping them opt-in gated in ./rsid-explorer', () => {
    const nc = rsidNc.loadNonClinicalRsidCatalog();
    assert.equal(nc.markers.length, 89);
    assert.equal(nc.excludedCount, 105);
    assert.equal(nc.markers.some(m => m.rsid === 'rs1042713'), false);
    assert.equal(nc.markers.some(m => m.rsid === 'rs17602729'), false);
    const fto = nc.markers.find(m => m.rsid === 'rs9939609');
    assert.ok(fto);
    for (const ann of Object.values(fto.genotypes)) {
      assert.equal(/BMI-risk/i.test(`${ann.label} ${ann.summary}`), false);
    }

    const full = rsidFull.loadRsidExplorerCatalog();
    assert.equal(full.markers.find(m => m.rsid === 'rs1042713')?.clinicalConsentGate, true);
    assert.equal(full.markers.find(m => m.rsid === 'rs17602729')?.clinicalConsentGate, true);
  });

  it('H19-B-04 & H19-B-07: multiComponentAffinity rejects 1e308 window bounds, resolves Gaussian underflow dominance in log-space, and wraps antimeridian peaks', () => {
    const refs = [
      { id: 'c0', label: 'Comp 0', macroGroup: 'G0', worldScope: 'europe', lat: 10, lon: 179, coords: [0, 0] },
      { id: 'c1', label: 'Comp 1', macroGroup: 'G1', worldScope: 'east_asia', lat: 10, lon: -179, coords: [1, 0] },
    ];
    // H19-B-04: unsafe integer 1e308 rejected cleanly
    assert.throws(
      () =>
        mca.evaluateWindowedMultiComponentAffinity(
          [{ chrom: 'chr1', startBp: 0, endBp: 1e308, coords: [0.05, 0.05] }],
          refs,
        ),
      RangeError,
    );
    assert.throws(
      () =>
        mca.evaluateWindowedMultiComponentAffinity(
          [{ chrom: 'chr1', startBp: 0, endBp: 1000, snpCount: 1e308, coords: [0.05, 0.05] }],
          refs,
        ),
      RangeError,
    );

    // H19-B-07a: Gaussian tail underflow dominance
    const surf = mca.evaluateMultiComponentAffinitySurface(
      [
        { id: 'c0', label: 'Comp 0', macroGroup: 'G0', worldScope: 'europe', lat: 10, lon: 179, weight: 0.6, coords: [0, 0], distanceToTarget: 0.5 },
        { id: 'c1', label: 'Comp 1', macroGroup: 'G1', worldScope: 'east_asia', lat: 10, lon: -179, weight: 0.4, coords: [1, 0], distanceToTarget: 0.5 },
      ],
      [{ id: 'r_far', label: 'Far', macroGroup: 'G1', worldScope: 'east_asia', lat: 10, lon: 179, coords: [0.8, 0] }],
      { sigma: 0.005 },
    );
    assert.equal(surf.referenceScores[0].dominantComponentId, 'c1');

    // H19-B-07b: Antimeridian continuity (ref at lon=179 lights up grid cell at lon=-179, 2 deg away)
    const antSurf = {
      components: [{ id: 'c0', label: 'Pacific', weight: 1, coords: [0, 0] }],
      referenceScores: [
        {
          id: 'futuna',
          label: 'Futuna',
          macroGroup: 'Oceanic',
          worldScope: 'southeast_asia',
          lat: -14,
          lon: 179,
          weightedMaxAffinity: 1,
          weightedSumAffinity: 1,
          probabilisticUnionAffinity: 1,
          dominantComponentId: 'c0',
          dominantComponentWeight: 1,
          minDistance: 0,
          componentAffinities: [1],
        },
      ],
    };
    const grid = mca.evaluateMultiComponentGeoGrid(
      antSurf,
      { minLat: -16, maxLat: -12, minLon: -180, maxLon: -176 },
      { rows: 5, cols: 5, spatialRadiusDeg: 4 },
    );
    // Row 2 (lat=-14), Col 1 (lon=-179) is 2 deg across antimeridian from lon=+179
    const valAcross = grid.values[2 * 5 + 1];
    assert.ok(valAcross > 0.85, `Expected antimeridian-wrapped affinity > 0.85, got ${valAcross}`);

    // H19-B-07c: Unchecked lat/lon bounds & unknown dominantComponentId fail closed
    assert.throws(
      () =>
        mca.evaluateMultiComponentGeoGrid(
          { ...antSurf, referenceScores: [{ ...antSurf.referenceScores[0], lat: 95 }] },
          { minLat: -16, maxLat: -12, minLon: -180, maxLon: -176 },
        ),
      RangeError,
    );
    assert.throws(
      () =>
        mca.evaluateMultiComponentGeoGrid(
          { ...antSurf, referenceScores: [{ ...antSurf.referenceScores[0], dominantComponentId: 'unknown_id' }] },
          { minLat: -16, maxLat: -12, minLon: -180, maxLon: -176 },
        ),
      RangeError,
    );
  });

  it('H19-B-03, H19-B-08, H19-B-09, H19-B-10: M64/M73 shards purge GenomeAsia, unquarantine _O[a-z]+, dedupe eLife DOI, label Levant, freeze/clone, and normalize -0', async () => {
    // H19-B-08: M64_CITATIONS has zero duplicate DOI casings & Occitanie n=21 is active
    const lowerKeys = Object.keys(m64Citations.M64_CITATIONS).map(k => k.toLowerCase());
    assert.equal(new Set(lowerKeys).size, lowerKeys.length, 'Duplicate DOI casing in M64_CITATIONS');
    assert.equal(Object.hasOwn(m64Citations.M64_CITATIONS, '10.7554/eLife.79714'), false);
    assert.equal(Object.hasOwn(m64Citations.M64_CITATIONS, '10.7554/elife.79714'), true);

    const readM64 = async rel => new Uint8Array(readFileSync(path.join(M64_DIR, ...rel.split('/'))));
    m64Loader.clearM64ShardCache();
    const preEurB = await m64Loader.loadM64ShardWithReader('track_b', 'prehistoric', 'europe', readM64);
    const preEurB2 = await m64Loader.loadM64ShardWithReader('track_b', 'prehistoric', 'europe', readM64);
    assert.notStrictEqual(preEurB, preEurB2, 'H19-B-10: cached loadM64ShardWithReader must return defensive clones');
    assert.equal(Object.isFrozen(preEurB), true);
    const occ = preEurB.pooledRows.find(r => r.groupId === 'France_Occitanie_Gard_AvendelaBoucle_N');
    assert.ok(occ, 'France_Occitanie_Gard_AvendelaBoucle_N must be present');
    assert.equal(occ.isOutlier, false);
    assert.equal(occ.excludeFromKde, false);

    // H19-B-09: Mount Gerizim / Samaritan / Druze in M64 & M73 are Levant, never Israel
    const m64ModMena = await m64Loader.loadM64ShardWithReader('track_b', 'modern', 'mena', readM64);
    for (const r of m64ModMena.pooledRows) {
      assert.equal(/^GenomeAsia_/i.test(r.groupId), false);
      if (/Gerizim|Samaritan|Druze/i.test(`${r.site} ${r.groupId} ${r.display}`)) {
        assert.equal(r.country, 'Levant', `Expected Levant on ${r.id}, got ${r.country}`);
      }
    }
    const readM73 = async rel => new Uint8Array(readFileSync(path.join(M73_DIR, ...rel.split('/'))));
    m73Loader.clearM73ShardCache();
    const m73ModMena = await m73Loader.loadM73ShardWithReader('track_b', 'modern', 'mena', readM73);
    const m73ModMena2 = await m73Loader.loadM73ShardWithReader('track_b', 'modern', 'mena', readM73);
    assert.notStrictEqual(m73ModMena, m73ModMena2, 'H19-B-10: cached loadM73ShardWithReader must return defensive clones');
    for (const r of m73ModMena.pooledRows) {
      assert.equal(/^GenomeAsia_/i.test(r.groupId), false);
      if (/Gerizim|Samaritan|Druze/i.test(`${r.site} ${r.groupId} ${r.display}`)) {
        assert.equal(r.country, 'Levant', `Expected Levant on M73 ${r.id}, got ${r.country}`);
      }
    }

    // H19-B-10: validateOhgeRowDates enforces Pleistocene lower bound -500,000
    assert.throws(() => ohge.validateOhgeRowDates(-600_000, -600_000, -600_000), RangeError);

    // H19-B-09: auditCompetitorBrandPolicy scans src/**/*.ts prose while preserving machine keys
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'ohge-brand-'));
    try {
      const fakeSrc = path.join(tmp, 'src');
      writeFileSync(path.join(tmp, 'dummy.md'), '', 'utf8');
      const fsMod = await import('node:fs');
      fsMod.mkdirSync(fakeSrc, { recursive: true });
      writeFileSync(path.join(fakeSrc, 'bad.ts'), '// Supports 23andMe, AncestryDNA, and Vahaduo vendor exports\nexport const x = 1;\n', 'utf8');
      writeFileSync(path.join(fakeSrc, 'ok.ts'), "export type RawGenomeVendor = '23andme' | 'ancestrydna';\nexport const x = {\n  snpediaUrl: 'https://www.snpedia.com/index.php/rs1',\n};\n", 'utf8');
      const badFindings = auditCompetitorBrandPolicy(tmp, ['src/bad.ts']);
      const okFindings = auditCompetitorBrandPolicy(tmp, ['src/ok.ts']);
      assert.ok(badFindings.length >= 3, 'F-04: Must flag brand prose even on lines containing the word vendor');
      assert.equal(okFindings.length, 0, 'Must preserve machine keys in src/ok.ts');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
