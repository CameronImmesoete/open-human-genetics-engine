import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(moduleFile) {
  return import(pathToFileURL(path.join(DIST_DIR, moduleFile)).href);
}

const g25 = await importDist('index.js');
const explorer = await importDist('rsidExplorer.js');
const explorerShard = await importDist('rsidExplorerShard.js');
const ohgeDecode = await importDist('ohgeDecode.js');
const { inflateRawBase64 } = await importDist('inflateRaw.js');

function buildFramedPayload(metaObj, ciTsv, mkTsv) {
  const metaBuf = Buffer.from(JSON.stringify(metaObj), 'utf8');
  const ciBuf = Buffer.from(ciTsv, 'utf8');
  const mkBuf = Buffer.from(mkTsv, 'utf8');
  const hdr = Buffer.alloc(12);
  hdr.write('RSID', 0, 4, 'ascii');
  hdr.writeUInt32LE(metaBuf.length, 4);
  hdr.writeUInt32LE(ciBuf.length, 8);
  return deflateRawSync(Buffer.concat([hdr, metaBuf, ciBuf, mkBuf]), { level: 9 }).toString('base64');
}

describe('m30-1: Clean-Room Local Zero-Upload rsID Explorer (./rsid-explorer)', () => {
  it('verifies lazy raw-DEFLATE shard budget (<= 65 KB Base64, 0 B eager root FLJS), SHA-256 bit-exact round-trip, 194 SNPs, 170 zero-orphan zero-embargo DOIs, and zero TRAITS_CATALOG discrepancies', () => {
    // Strictly lazy: root dist/index.js must NEVER eagerly import rsidExplorer or rsidExplorerShard
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('rsidExplorer'), false, 'dist/index.js must have 0 B eager rsID Explorer imports');
    assert.equal('loadRsidExplorerCatalog' in g25, false, 'root barrel must not eagerly export loadRsidExplorerCatalog');

    // Bounded Base64 & compiled shard file size <= 65 KB
    assert.ok(
      explorerShard.RSID_EXPLORER_DELTA_B64.length <= 65_000,
      `Base64 payload ${explorerShard.RSID_EXPLORER_DELTA_B64.length} exceeds 65,000 B cap`,
    );
    const shardFileSize = statSync(path.join(DIST_DIR, 'rsidExplorerShard.js')).size;
    assert.ok(
      shardFileSize <= 65_536,
      `dist/rsidExplorerShard.js (${shardFileSize} B) exceeds 65,536 B ceiling`,
    );
    assert.equal(explorer.RSID_EXPLORER_MAX_INFLATED_BYTES % 4096, 0, 'maxInflatedBytes must be 4 KiB-aligned');

    // SHA-256 bit-exact raw-DEFLATE verification
    const inflated = inflateRawBase64(
      explorerShard.RSID_EXPLORER_DELTA_B64,
      explorer.RSID_EXPLORER_MAX_INFLATED_BYTES,
    );
    const actualSha = createHash('sha256').update(inflated).digest('hex');
    assert.equal(actualSha, explorer.RSID_EXPLORER_PAYLOAD_SHA256);
    assert.ok(
      explorer.RSID_EXPLORER_MAX_INFLATED_BYTES / inflated.length <= 1.55,
      `Ceiling ratio ${(explorer.RSID_EXPLORER_MAX_INFLATED_BYTES / inflated.length).toFixed(3)} exceeds 1.55x`,
    );

    const cat = explorer.loadRsidExplorerCatalog();
    assert.strictEqual(explorer.loadRsidExplorerCatalog(), cat, 'loadRsidExplorerCatalog must memoize');
    assert.equal(cat.genomeBuild, 'GRCh37/hg19');
    assert.equal(cat.domains.length, 8);
    assert.equal(cat.chipProfiles.length, 9);
    assert.equal(cat.pharmwatchPanels.length, 18);
    assert.equal(cat.haplotypeInterpreters.length, 5);
    assert.equal(cat.markers.length, 194);

    // Null-prototype hardening on citations and marker genotype maps
    assert.equal(Object.getPrototypeOf(cat.citations), null);
    for (const m of cat.markers) {
      assert.equal(Object.getPrototypeOf(m.genotypes), null);
      assert.match(m.rsid, /^rs\d+$/);
    }

    // 170 live Crossref DOIs, 0 orphans, 0 embargoed DOIs (H8-A-02), every marker DOI resolves
    const citationKeys = Object.keys(cat.citations);
    assert.equal(citationKeys.length, 170);
    for (const [id, cit] of Object.entries(cat.citations)) {
      assert.equal(
        ohgeDecode.EMBARGOED_DOI_SET.has(cit.doi.toLowerCase()),
        false,
        `H8-A-02: rsID Explorer citation "${id}" must never reference embargoed DOI ${cit.doi}`,
      );
    }
    const hfeMarker = cat.markers.find(m => m.rsid === 'rs1800562');
    const slcMarker = cat.markers.find(m => m.rsid === 'rs1050152');
    assert.ok(hfeMarker && slcMarker);
    assert.equal(hfeMarker.doiIds.includes('mathieson_2015_selection'), true);
    assert.equal(slcMarker.doiIds.includes('mathieson_2015_selection'), true);
    assert.equal(cat.citations.mathieson_2015_selection.doi, '10.1038/nature16152');
    assert.equal('akbari_2026' in cat.citations, false);
    const referenced = new Set(cat.cleanRoomProvenance.coreReferenceDoiIds);
    for (const panel of cat.pharmwatchPanels) {
      for (const id of panel.doiIds) {
        assert.ok(cat.citations[id], `PHARMWATCH ${panel.gene} missing citation ${id}`);
        referenced.add(id);
      }
    }
    const rsidSet = new Set();
    let overlapCount = 0;
    let consentGatedCount = 0;
    let palindromicCount = 0;
    let ancientMapCount = 0;
    const traitMapIds = new Set(g25.TRAIT_MAP_CATALOG.map(t => t.id));
    const traitsByRsid = new Map(g25.TRAITS_CATALOG.map(t => [t.rsid, t]));
    const STAR_DIPLOTYPE_RE =
      /\*[0-9]+[A-Za-z0-9]*\/\*[0-9]+[A-Za-z0-9]*|\b(?:Normal|Poor|Intermediate|Rapid|Ultra-?rapid)\s+Metabolizer\b/i;
    const STAR_TITLE_RE =
      /\*[0-9]+[A-Za-z0-9]*\/\*[0-9]+[A-Za-z0-9]*|\*[0-9]+[A-Za-z0-9]*(?![A-Za-z0-9:])|\b(?:Normal|Poor|Intermediate|Rapid|Ultra-?rapid)\s+Metabolizer\b/i;

    for (const m of cat.markers) {
      assert.equal(rsidSet.has(m.rsid), false, `Duplicate rsID ${m.rsid}`);
      rsidSet.add(m.rsid);
      if (m.clinicalConsentGate) consentGatedCount++;
      if (m.isPalindromic) palindromicCount++;
      if (m.ancientMapId) {
        ancientMapCount++;
        assert.ok(traitMapIds.has(m.ancientMapId), `Unknown ancientMapId ${m.ancientMapId} on ${m.rsid}`);
      }
      // AF consistency: global within continental range and no common variants with missing SAS=0
      const contAfs = [m.af.EUR, m.af.AFR, m.af.EAS, m.af.SAS, m.af.AMR];
      assert.ok(
        m.af.global >= Math.min(...contAfs) - 1e-6 && m.af.global <= Math.max(...contAfs) + 1e-6,
        `af.global (${m.af.global}) out of continental envelope on ${m.rsid}`,
      );
      if (m.af.global >= 0.05) {
        assert.ok(m.af.SAS > 0, `Common variant ${m.rsid} (global=${m.af.global}) must not encode missing SAS as 0`);
      }
      const cleanTitle = m.title.replace(/\bHLA-[A-Z0-9-]+\*[0-9:]+\b/gi, '');
      assert.equal(STAR_TITLE_RE.test(cleanTitle), false, `OD-N5-01 star-allele leakage in title of ${m.rsid}: ${m.title}`);
      for (const gt of Object.values(m.genotypes)) {
        assert.equal(
          STAR_DIPLOTYPE_RE.test(`${gt.label} ${gt.summary}`),
          false,
          `OD-N5-01 star-allele leakage in ${m.rsid}: ${gt.label}`,
        );
      }
      for (const id of m.doiIds) {
        const cit = cat.citations[id];
        assert.ok(cit, `Missing citation ${id} on ${m.rsid}`);
        assert.ok(cit.url.startsWith('https://doi.org/10.'), `Non-DOI citation URL ${cit.url}`);
        referenced.add(id);
      }
      if (m.engineOverlap === 'traits_catalog') {
        overlapCount++;
        const base = traitsByRsid.get(m.rsid);
        assert.ok(base, `Overlap marker ${m.rsid} missing in TRAITS_CATALOG`);
        assert.equal(String(base.chrom).toUpperCase(), m.chrom);
        assert.equal(base.posHg19, m.posHg19);
        assert.equal(base.ref, m.ref);
        assert.equal(base.alt, m.alt);
      }
    }

    assert.equal(overlapCount, 116);
    assert.equal(consentGatedCount, 103);
    assert.equal(palindromicCount, 28);
    assert.equal(ancientMapCount, 22);
    const orphans = citationKeys.filter(id => !referenced.has(id));
    assert.deepEqual(orphans, [], 'Expected 0 orphan DOIs');

    // Unified unique SNP count across TRAITS_CATALOG + rsidExplorerCatalog === 258
    const unified = new Set([...g25.TRAITS_CATALOG.map(m => m.rsid), ...cat.markers.map(m => m.rsid)]);
    assert.equal(unified.size, 258);
  });

  it('rejects 1,015x DEFLATE bombs, invalid caps, malformed headers, and __proto__ pollution fail-closed', () => {
    const oneMiB = Buffer.alloc(1024 * 1024, 0);
    const bomb = deflateRawSync(oneMiB, { level: 9 });
    assert.ok(oneMiB.length / bomb.length >= 1000);
    const bombB64 = bomb.toString('base64');

    assert.throws(() => explorer.decodeRsidExplorerPayload(bombB64), RangeError);
    assert.throws(() => explorer.decodeRsidExplorerPayload(bombB64, -1), RangeError);
    assert.throws(() => explorer.decodeRsidExplorerPayload(bombB64, 0), RangeError);
    assert.throws(() => explorer.decodeRsidExplorerPayload(bombB64, 3_000_000), RangeError);

    // Bad magic header
    const badMagic = deflateRawSync(Buffer.from('NOPE123456789012', 'utf8')).toString('base64');
    assert.throws(() => explorer.decodeRsidExplorerPayload(badMagic), RangeError);

    // Truncated header
    const shortBuf = deflateRawSync(Buffer.from('RSID123', 'utf8')).toString('base64');
    assert.throws(() => explorer.decodeRsidExplorerPayload(shortBuf), RangeError);

    // Null metadata fields
    const nullMeta = buildFramedPayload({ v: null, ms: 'm30-1', gb: 'GRCh37/hg19' }, 'a\tA\t2020\tT\tJ\t10.1/x', '');
    assert.throws(() => explorer.decodeRsidExplorerPayload(nullMeta), RangeError);

    // Prototype pollution (__proto__ citation ID and __proto__ rsID)
    const validMeta = {
      v: '1.0.0',
      ms: 'm30-1',
      gb: 'GRCh37/hg19',
      sc: '+',
      pr: ['clean', []],
      bn: ['p', 'n', 'w'],
      dom: [['pharmacogenomics', 'PGx', 'PGx', 1]],
      et: ['A', 'B', 'C'],
      cp: [['wgs_vcf', 8, 'WGS', 'WGS', 4500000, 'now']],
      sg: ['Sub'],
      pw: [],
      hp: [],
    };
    const protoCit = buildFramedPayload(validMeta, '__proto__\tAuth\t2020\tTitle\tJ\t10.1/x', '');
    assert.throws(() => explorer.decodeRsidExplorerPayload(protoCit), RangeError);

    const protoRsid = buildFramedPayload(
      validMeta,
      'c1\tAuth\t2020\tTitle\tJ\t10.1/x',
      '__proto__\t2\tGENE\t1\t100\tA\tG\tG\t0\t0\t0\t0\t256\tT\tM\tAA\x1fL\x1fS\x1f0\t1000,1000,1000,1000,1000,1000\t0\t',
    );
    assert.throws(() => explorer.decodeRsidExplorerPayload(protoRsid), RangeError);
  });

  it('normalizes reverse-strand non-palindromic SNPs, refuses to auto-flip palindromic SNPs, detects palindromic canary flips, and calls chrX ploidy', () => {
    // rs4244285 is G>A (non-palindromic); reverse-strand C/T must normalize to AG with strandNormalized: true
    // rs16891982 is C>G (palindromic); CC must NOT be auto-flipped and must carry palindromicCaution: true
    // rs334 is T>A (palindromic); AA must NOT be auto-flipped
    const map = new Map([
      ['rs4244285', 'CT'],
      ['rs16891982', 'CC'],
      ['rs334', 'AA'],
      ['rs1800795', 'CC'],
      ['rs523349', 'GG'],
      ['rs1050828', 'T'],
      ['rs6152', 'G'],
    ]);
    const res = explorer.analyzeRsidExplorer(map, {
      unlockSensitive: true,
      dominantAncestry: 'AFR',
    });

    const cyp = res.calls.find(c => c.marker.rsid === 'rs4244285');
    assert.ok(cyp);
    assert.equal(cyp.genotype, 'AG');
    assert.equal(cyp.strandNormalized, true);
    assert.equal(cyp.palindromicCaution, false);

    const slc = res.calls.find(c => c.marker.rsid === 'rs16891982');
    assert.ok(slc);
    assert.equal(slc.genotype, 'CC');
    assert.equal(slc.strandNormalized, false);
    assert.equal(slc.palindromicCaution, true);
    assert.ok(slc.palindromicWarning && slc.palindromicWarning.includes('Palindromic'));

    const hbb = res.calls.find(c => c.marker.rsid === 'rs334');
    assert.ok(hbb);
    assert.equal(hbb.genotype, 'AA');
    assert.equal(hbb.strandNormalized, false);
    assert.equal(hbb.palindromicCaution, true);

    // African canary flip audit: rs1800795=CC + rs523349=GG flags flip suspicion
    assert.equal(res.strandQc.palindromicCanaryFlipSuspected, true);
    // Hemizygous 1-letter chrX calls -> XY_hemizygous_signal
    assert.equal(res.strandQc.chrXPloidyCall, 'XY_hemizygous_signal');

    const g6pd = res.calls.find(c => c.marker.rsid === 'rs1050828');
    assert.ok(g6pd && g6pd.isMatched);
    assert.equal(g6pd.genotype, 'T');

    // XX diploid signal when chrX sentinel is heterozygous
    const xxRes = explorer.analyzeRsidExplorer(new Map([['rs6152', 'AG'], ['rs5934505', 'CT']]));
    assert.equal(xxRes.strandQc.chrXPloidyCall, 'XX_diploid_signal');

    // East African MCM6 rs145946881 (-14010G>C, GRCh37 + C>G palindromic) must NOT auto-flip GG -> CC
    const eaLct = explorer.analyzeRsidExplorer(new Map([['rs145946881', 'GG']]));
    const eaCall = eaLct.calls.find(c => c.marker.rsid === 'rs145946881');
    assert.ok(eaCall && eaCall.isMatched);
    assert.equal(eaCall.genotype, 'GG');
    assert.equal(eaCall.strandNormalized, false);
    assert.equal(eaCall.palindromicCaution, true);
    assert.ok(eaLct.haplotypes.find(h => h.id === 'lct_lactase')?.summaryLabel.includes('East African -14010*C (2x)'));

    // Southern European normal forward-strand genotypes must NOT falsely trigger palindromicCanaryFlipSuspected (EUR & default global)
    const eurNormal = explorer.analyzeRsidExplorer(
      new Map([['rs1800795', 'CC'], ['rs523349', 'GG'], ['rs16891982', 'GG']]),
      { dominantAncestry: 'EUR' },
    );
    assert.equal(eurNormal.strandQc.palindromicCanaryFlipSuspected, false);
    const globalNormal = explorer.analyzeRsidExplorer(
      new Map([['rs1800795', 'CC'], ['rs523349', 'GG'], ['rs16891982', 'GG']]),
    );
    assert.equal(globalNormal.strandQc.palindromicCanaryFlipSuspected, false);
    const eurFlipped = explorer.analyzeRsidExplorer(
      new Map([['rs1800795', 'CC'], ['rs523349', 'GG'], ['rs16891982', 'CC']]),
      { dominantAncestry: 'EUR' },
    );
    assert.equal(eurFlipped.strandQc.palindromicCanaryFlipSuspected, true);

    // Locked consent-gated G6PD heterozygosity must NOT leak through strandQc.chrXPloidyCall
    const lockedG6pd = explorer.analyzeRsidExplorer(
      new Map([['rs6152', 'GG'], ['rs5934505', 'CC'], ['rs1050828', 'CT']]),
    );
    assert.equal(lockedG6pd.strandQc.chrXPloidyCall, 'undetermined');
    const unlockedG6pd = explorer.analyzeRsidExplorer(
      new Map([['rs6152', 'GG'], ['rs5934505', 'CC'], ['rs1050828', 'CT']]),
      { unlockSensitive: true },
    );
    assert.equal(unlockedG6pd.strandQc.chrXPloidyCall, 'XX_diploid_signal');

    // South Asian common variants must NOT be falsely flagged rare
    const sasCommon = explorer.analyzeRsidExplorer(
      new Map([['rs10741657', 'AG'], ['rs713598', 'CG'], ['rs505922', 'CT']]),
      { dominantAncestry: 'SAS' },
    );
    for (const rsid of ['rs10741657', 'rs713598', 'rs505922']) {
      assert.equal(sasCommon.calls.find(c => c.marker.rsid === rsid)?.isRareInUserAncestry, false);
    }
  });

  it('enforces multi-format parser parity across 23andMe, AncestryDNA, MyHeritage/FTDNA CSV, and VCF (rsID and ID="." coordinate fallback)', () => {
    const extraRsids = explorer.getRsidExplorerRsids();
    const coordFallback = explorer.getRsidExplorerCoordFallback();

    const text23 = [
      '# This data file generated by 23andMe',
      'rsid\tchromosome\tposition\tgenotype',
      'rs4988235\t2\t136608646\tAG',
      'rs4244285\t10\t96541616\tGA',
      'rs1868092\t2\t46614202\tGA',
    ].join('\n');

    const textAnc = [
      '#AncestryDNA raw data download',
      'rsid\tchromosome\tposition\tallele1\tallele2',
      'rs4988235\t2\t136608646\tA\tG',
      'rs4244285\t10\t96541616\tG\tA',
      'rs1868092\t2\t46614202\tG\tA',
    ].join('\n');

    const textCsv = [
      'RSID,CHROMOSOME,POSITION,RESULT',
      '"rs4988235","2","136608646","AG"',
      '"rs4244285","10","96541616","GA"',
      '"rs1868092","2","46614202","GA"',
    ].join('\n');

    const textVcf = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tSAMPLE1',
      'chr2\t136608646\trs4988235\tG\tA\t100\tPASS\t.\tGT:DP\t0/1:35',
      '10\t96541616\t.\tG\tA\t100\tPASS\t.\tGT:DP\t0|1:42',
      'chr2\t46614202\t.\tG\tA\t100\tPASS\t.\tDP:GT\t30:0/1',
      'chrY\t14969634\t.\tA\tG\t100\tPASS\t.\tGT\t1',
      'chrMT\t73\t.\tA\tG\t100\tPASS\t.\tGT\t./.',
    ].join('\n');

    const p23 = g25.parseRawGenomeText(text23, { extraRsids });
    const pAnc = g25.parseRawGenomeText(textAnc, { extraRsids });
    const pCsv = g25.parseRawGenomeText(textCsv, { extraRsids });
    const pVcf = g25.parseRawGenomeText(textVcf, { extraRsids, coordFallback });

    assert.equal(pVcf.vendor, 'wgs_vcf');
    assert.equal(pVcf.calledSnps, 4);
    assert.equal(pVcf.noCallSnps, 1);
    assert.equal(pVcf.hasYChromosome, true);

    // Direct ParsedRawGenome and plain Record inputs match Map input identically
    const directRes = explorer.analyzeRsidExplorer(pVcf, { unlockSensitive: true });
    const recRes = explorer.analyzeRsidExplorer(pVcf.panelGenotypes, { unlockSensitive: true });
    assert.equal(directRes.matchedCount, 3);
    assert.equal(recRes.matchedCount, 3);

    const summarize = parsed => {
      const r = explorer.analyzeRsidExplorer(g25.toGenotypeMap(parsed), { unlockSensitive: true });
      return r.calls
        .filter(c => c.isMatched)
        .map(c => [c.marker.rsid, c.genotype, c.annotation?.impact]);
    };

    const refSummary = summarize(p23);
    assert.equal(refSummary.length, 3);
    assert.deepEqual(summarize(pAnc), refSummary);
    assert.deepEqual(summarize(pCsv), refSummary);
    assert.deepEqual(summarize(pVcf), refSummary);

    // Malformed half-empty VCF GT fields must NOT fabricate homozygous REF, and multi-ID rsID;COSM must resolve
    const edgeVcf = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS1',
      'chr2\t136608646\trs4988235\tG\tA\t100\tPASS\t.\tGT\t0/',
      'chr19\t45411941\trs429358\tT\tC\t100\tPASS\t.\tGT\t/',
      'chr10\t96541616\trs4244285\tG\tA\t100\tPASS\t.\tGT\t/1',
      'chr1\t11856378\trs1801133\tG\tA\t100\tPASS\t.\tGT\t|',
      'chr2\t136608646\tCOSM123;rs4988235\tG\tA\t100\tPASS\t.\tGT\t0/1',
    ].join('\n');
    const pEdge = g25.parseRawGenomeText(edgeVcf, { extraRsids });
    assert.equal(pEdge.noCallSnps, 4);
    assert.equal(pEdge.calledSnps, 1);
    assert.deepEqual(pEdge.panelGenotypes, { rs4988235: 'GA' });

    // Explicit non-matching rsID at a catalog GRCh37 coordinate must NEVER trigger coordFallback or overwrite a catalog rsID
    const collisionVcf = [
      '##fileformat=VCFv4.2',
      '#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tS1',
      'chr2\t136608646\trs999999999\tG\tA\t100\tPASS\t.\tGT\t1/1',
    ].join('\n');
    const pCollision = g25.parseRawGenomeText(collisionVcf, { extraRsids, coordFallback });
    assert.equal(pCollision.panelGenotypes.rs4988235, undefined);
  });

  it('enforces 103-marker opt-in consent gate with zero search side-channel leakage and single-locus unlock', () => {
    const gtMap = new Map([
      ['rs429358', 'CC'], // APOE e4/e4 (consent-gated)
      ['rs7412', 'CC'], // APOE (consent-gated)
      ['rs1800562', 'AA'], // HFE C282Y/C282Y (consent-gated)
      ['rs4988235', 'AA'], // MCM6 lactase (not gated)
    ]);

    // Locked default: consent-gated genotypes concealed, search cannot leak them
    const locked = explorer.analyzeRsidExplorer(gtMap);
    assert.equal(locked.consentGatedTotalCount, 103);
    assert.equal(locked.consentGatedMatchedCount, 3);
    assert.equal(locked.consentGatedHiddenCount, 3);

    const lockedApoe = locked.calls.find(c => c.marker.rsid === 'rs429358');
    assert.ok(lockedApoe && lockedApoe.isMatched && lockedApoe.isGatedHidden);
    assert.equal(lockedApoe.genotype, null);
    assert.equal(lockedApoe.annotation, null);

    // Search for the user's hidden genotype string must NOT match rs1800562 when locked
    const sideChannelHits = explorer.searchRsidExplorerCalls(locked.calls, {
      query: 'rs1800562 Tyr282/Tyr282',
    });
    assert.equal(sideChannelHits.length, 0, 'Hidden consent-gated genotype must not match personal annotation search');

    // Single-locus unlock reveals HFE while keeping APOE concealed
    const partial = explorer.analyzeRsidExplorer(gtMap, { unlockedRsids: ['rs1800562'] });
    const hfeCall = partial.calls.find(c => c.marker.rsid === 'rs1800562');
    const apoeStillLocked = partial.calls.find(c => c.marker.rsid === 'rs429358');
    assert.equal(hfeCall?.isGatedHidden, false);
    assert.equal(hfeCall?.genotype, 'AA');
    assert.equal(apoeStillLocked?.isGatedHidden, true);
    assert.equal(apoeStillLocked?.genotype, null);
    assert.equal(partial.haplotypes.find(h => h.id === 'apoe_isoform')?.status, 'gated');
    // Single-locus unlock of HFE when rs1799945 is absent must NOT deadlock hfe_compound in 'gated'
    const hfePartial = partial.haplotypes.find(h => h.id === 'hfe_compound');
    assert.equal(hfePartial?.status, 'partial');
    assert.equal(hfePartial?.isGatedHidden, false);
    assert.ok(hfePartial?.summaryLabel.includes('H63D unassayed'));

    // Locked consent-gated markers must NEVER leak carrier heterozygosity via pharmwatchCoverage.multiHetRsids
    const lockedCarrier = explorer.analyzeRsidExplorer(
      new Map([
        ['rs3918290', 'CT'],
        ['rs75527207', 'CT'],
        ['rs1142345', 'CT'],
        ['rs1800460', 'CT'],
      ]),
    );
    for (const panel of lockedCarrier.pharmwatchCoverage) {
      assert.deepEqual(panel.multiHetRsids, [], `Locked panel ${panel.gene} must not leak heterozygous rsIDs`);
      assert.equal(panel.multiHetUnphasedWarning, false);
    }
  });

  it('computes OD-N5-01 PHARMWATCH unassayed-LoF coverage across all 18 panels, detects Mar 2026 reduced exports, and flags unphased multi-het', () => {
    const cat = explorer.loadRsidExplorerCatalog();

    // Simulated AncestryDNA Mar 2026 reduced export: populate all chipMask bit-5 markers
    const mar2026Bit = 1 << 5;
    const mar2026Map = new Map();
    for (const m of cat.markers) {
      if ((m.chipMask & mar2026Bit) !== 0) {
        mar2026Map.set(m.rsid, `${m.ref}${m.ref}`);
      }
    }
    const marRes = explorer.analyzeRsidExplorer(mar2026Map);
    assert.equal(marRes.strandQc.mar2026ReducedExportDetected, true);
    assert.equal(marRes.strandQc.probableChipProfile, 'ancestry_mar2026');
    assert.equal(marRes.pharmwatchCoverage.length, 18);

    const dpyd = marRes.pharmwatchCoverage.find(p => p.gene === 'DPYD');
    const brca1 = marRes.pharmwatchCoverage.find(p => p.gene === 'BRCA1');
    assert.ok(dpyd && brca1);
    assert.equal(dpyd.assayedInFileCount, 0);
    assert.equal(dpyd.estimatedLofCoveragePct, 0);
    assert.equal(brca1.assayedInFileCount, 0);
    assert.equal(brca1.estimatedLofCoveragePct, 0);

    // Double heterozygote TPMT -> multiHetUnphasedWarning === true and zero star-allele diplotype strings
    const tpmtRes = explorer.analyzeRsidExplorer(
      new Map([
        ['rs1142345', 'CT'],
        ['rs1800460', 'CT'],
      ]),
      { unlockSensitive: true },
    );
    const tpmtPanel = tpmtRes.pharmwatchCoverage.find(p => p.gene === 'TPMT');
    assert.ok(tpmtPanel);
    assert.equal(tpmtPanel.assayedInFileCount, 2);
    assert.equal(tpmtPanel.multiHetUnphasedWarning, true);
    assert.equal(tpmtPanel.multiHetRsids.length, 2);
    for (const panel of tpmtRes.pharmwatchCoverage) {
      assert.equal(/\*\d+\/\*\d+|Normal Metabolizer|Poor Metabolizer/i.test(panel.statusBanner), false);
    }
  });

  it('evaluates all educational multi-SNP haplotype interpreters (APOE, LCT, MTHFR, TAS2R38, HFE, HLA-DQ, ABO) and 22 Ancient DNA deep links', () => {
    const gtMap = new Map([
      // APOE unphased e2/e4 (CT + CT)
      ['rs429358', 'CT'],
      ['rs7412', 'CT'],
      // LCT European + East African sweeps (GRCh37 + strand C>G at rs145946881)
      ['rs4988235', 'AG'],
      ['rs145946881', 'CG'],
      // MTHFR compound het
      ['rs1801133', 'AG'],
      ['rs1801131', 'GT'],
      // TAS2R38 PAV/PAV
      ['rs713598', 'GG'],
      ['rs1726866', 'GG'],
      ['rs10246939', 'CC'],
      // HFE C282Y/H63D compound
      ['rs1800562', 'AG'],
      ['rs1799945', 'CG'],
      // HLA-DQ2.5 + DQ8
      ['rs2187668', 'CT'],
      ['rs7454108', 'CT'],
      ['rs7775228', 'TT'],
      // ABO Group AB proxy
      ['rs505922', 'CC'],
      ['rs8176746', 'GT'],
    ]);

    const res = explorer.analyzeRsidExplorer(gtMap, { unlockSensitive: true });
    assert.equal(res.ancientMapLinkedCount, 22);
    assert.equal(res.ancientMapLinks.length, 22);
    assert.ok(res.ancientMapLinks.every(l => l.hashUrl.startsWith('#tab=explore&mode=trait_maps&trait=')));

    const byId = new Map(res.haplotypes.map(h => [h.id, h]));
    assert.ok(byId.get('apoe_isoform')?.summaryLabel.includes('e2/e4'));
    assert.equal(byId.get('apoe_isoform')?.unphasedCaveat, true);

    assert.ok(byId.get('lct_lactase')?.summaryLabel.includes('European -13910*T'));
    assert.ok(byId.get('lct_lactase')?.summaryLabel.includes('East African -14010*C'));

    assert.ok(byId.get('mthfr_folate')?.summaryLabel.includes('Compound Heterozygote'));
    assert.equal(byId.get('mthfr_folate')?.unphasedCaveat, true);

    assert.ok(byId.get('tas2r38_bitter')?.summaryLabel.includes('PAV/PAV'));
    assert.ok(byId.get('hfe_compound')?.summaryLabel.includes('C282Y/H63D'));
    assert.equal(byId.get('hfe_compound')?.unphasedCaveat, true);
    assert.ok(byId.get('celiac_hla_dq')?.summaryLabel.includes('HLA-DQ2.5'));
    assert.ok(byId.get('celiac_hla_dq')?.summaryLabel.includes('HLA-DQ8'));
    assert.ok(byId.get('abo_blood_proxy')?.summaryLabel.includes('Group AB'));

    // APOE e3/e3 & e4/e4 & TAS2R38 AVI/AVI & ABO Group O spot checks
    const res2 = explorer.analyzeRsidExplorer(
      new Map([
        ['rs429358', 'TT'],
        ['rs7412', 'CC'],
        ['rs713598', 'CC'],
        ['rs1726866', 'AA'],
        ['rs10246939', 'TT'],
        ['rs505922', 'TT'],
        ['rs8176746', 'GG'],
      ]),
      { unlockSensitive: true },
    );
    const byId2 = new Map(res2.haplotypes.map(h => [h.id, h]));
    assert.equal(byId2.get('apoe_isoform')?.summaryLabel, 'e3/e3');
    assert.ok(byId2.get('tas2r38_bitter')?.summaryLabel.includes('AVI/AVI'));
    assert.ok(byId2.get('abo_blood_proxy')?.summaryLabel.includes('Group O'));

    // Fast search, filtering, and sort modes (< 25 ms)
    const t0 = performance.now();
    const warfarinHits = explorer.searchRsidExplorerCalls(res.calls, {
      query: 'warfarin Tier A',
      domain: 'pharmacogenomics',
    });
    const elapsed = performance.now() - t0;
    assert.ok(warfarinHits.length >= 2, 'Expected warfarin Tier A matches in pharmacogenomics');
    assert.ok(elapsed < 25, `Expected search < 25 ms, got ${elapsed.toFixed(2)} ms`);

    const byTier = explorer.searchRsidExplorerCalls(res.calls, {
      evidenceTier: 'Tier A',
      sortBy: 'evidence_tier',
    });
    assert.ok(byTier.length > 0 && byTier.every(c => c.marker.evidenceTier === 'Tier A'));

    const byPos = explorer.searchRsidExplorerCalls(res.calls, {
      chrom: 'chr6',
      sortBy: 'chrom_pos',
    });
    assert.ok(byPos.length > 0 && byPos.every(c => c.marker.chrom === '6'));
    for (let i = 1; i < byPos.length; i++) {
      assert.ok(byPos[i].marker.posHg19 >= byPos[i - 1].marker.posHg19);
    }

    const byGene = explorer.searchRsidExplorerCalls(res.calls, {
      palindromicOnly: true,
      sortBy: 'gene_alpha',
    });
    assert.equal(byGene.length, 28);

    // Unknown chipFilter must fail closed to [] instead of mapping to 23andme_v3
    assert.deepEqual(
      explorer.searchRsidExplorerCalls(res.calls, { chipFilter: 'bogus_chip' }),
      [],
    );

    // Partial HFE, MTHFR, and HLA-DQ must never fabricate reference calls for unassayed loci
    const partialOnly = explorer.analyzeRsidExplorer(
      new Map([['rs1799945', 'CC'], ['rs1801131', 'TT'], ['rs2187668', 'CC']]),
      { unlockSensitive: true },
    );
    const pMap = new Map(partialOnly.haplotypes.map(h => [h.id, h]));
    assert.equal(pMap.get('hfe_compound')?.status, 'partial');
    assert.ok(pMap.get('hfe_compound')?.summaryLabel.includes('C282Y unassayed'));
    assert.equal(pMap.get('mthfr_folate')?.status, 'partial');
    assert.ok(pMap.get('mthfr_folate')?.summaryLabel.includes('C677T unassayed'));
    assert.equal(pMap.get('celiac_hla_dq')?.status, 'partial');
    assert.ok(pMap.get('celiac_hla_dq')?.interpretation.includes('Unassayed') || pMap.get('celiac_hla_dq')?.interpretation.includes('unassayed'));

    const ancientOnly = explorer.searchRsidExplorerCalls(res.calls, {
      ancientMapOnly: true,
      chipFilter: '23andme_v5',
    });
    assert.ok(ancientOnly.length >= 19 && ancientOnly.every(c => Boolean(c.ancientMapId)));

    const matchedNotable = explorer.analyzeRsidExplorer(gtMap, {
      unlockSensitive: true,
      ancestryShares: { EUR: 0.9, AFR: 0.1 },
      filter: { matchedOnly: true, rareOrNotableOnly: true },
    });
    assert.ok(matchedNotable.filteredCalls.length > 0);
    assert.ok(matchedNotable.filteredCalls.every(c => c.isMatched && (c.isNotable || c.isRareInUserAncestry)));

    // Exercise additional haplotype branches (e2/e2, e2/e3, e3/e4, e4/e4, partial, recombinant TAS2R38, HFE C282Y/C282Y & ref, MTHFR 677TT & ref, LCT ancestral, ABO A & B)
    const variants = [
      { map: [['rs429358', 'TT'], ['rs7412', 'TT'], ['rs1800562', 'AA'], ['rs1799945', 'CC'], ['rs1801133', 'AA'], ['rs1801131', 'TT'], ['rs4988235', 'GG'], ['rs713598', 'CG'], ['rs1726866', 'AG'], ['rs10246939', 'CT'], ['rs505922', 'CT'], ['rs8176746', 'GG']], expectApoe: 'e2/e2', expectHfe: 'C282Y/C282Y', expectMthfr: '677T/T', expectTas: 'PAV/AVI', expectAbo: 'Group A' },
      { map: [['rs429358', 'TT'], ['rs7412', 'CT'], ['rs1800562', 'GG'], ['rs1799945', 'GG'], ['rs1801133', 'GG'], ['rs1801131', 'GG'], ['rs41380347', 'AC'], ['rs713598', 'GG'], ['rs1726866', 'AA'], ['rs10246939', 'TT'], ['rs505922', 'CT'], ['rs8176746', 'GT']], expectApoe: 'e2/e3', expectHfe: 'H63D/H63D', expectMthfr: '1298C/C', expectTas: 'recombinant', expectAbo: 'Group B' },
      { map: [['rs429358', 'CT'], ['rs7412', 'CC'], ['rs1800562', 'GG'], ['rs1799945', 'CC'], ['rs1801133', 'GG'], ['rs1801131', 'TT'], ['rs505922', 'CC'], ['rs8176746', 'TT']], expectApoe: 'e3/e4', expectHfe: 'Reference', expectMthfr: 'Reference', expectAbo: 'B/B' },
      { map: [['rs429358', 'CC'], ['rs7412', 'CC'], ['rs1800562', 'AG'], ['rs1799945', 'CC'], ['rs1801133', 'AG'], ['rs1801131', 'TT'], ['rs505922', 'CC'], ['rs8176746', 'GG']], expectApoe: 'e4/e4', expectHfe: 'C282Y Single', expectMthfr: '677C/T Single', expectAbo: 'A/A' },
      { map: [['rs429358', 'TT'], ['rs713598', 'GG'], ['rs505922', 'CT'], ['rs1800562', 'GG'], ['rs1799945', 'CG'], ['rs1801133', 'GG'], ['rs1801131', 'GT']], expectApoe: 'Partial', expectHfe: 'H63D Single', expectMthfr: '1298A/C', expectTas: 'Partial', expectAbo: 'Partial' },
    ];
    for (const v of variants) {
      const r = explorer.analyzeRsidExplorer(new Map(v.map), { unlockSensitive: true });
      const m = new Map(r.haplotypes.map(h => [h.id, h.summaryLabel]));
      if (v.expectApoe) assert.ok(m.get('apoe_isoform')?.includes(v.expectApoe), `got ${m.get('apoe_isoform')}`);
      if (v.expectHfe) assert.ok(m.get('hfe_compound')?.includes(v.expectHfe), `got ${m.get('hfe_compound')}`);
      if (v.expectMthfr) assert.ok(m.get('mthfr_folate')?.includes(v.expectMthfr), `got ${m.get('mthfr_folate')}`);
      if (v.expectTas) assert.ok(m.get('tas2r38_bitter')?.includes(v.expectTas), `got ${m.get('tas2r38_bitter')}`);
      if (v.expectAbo) assert.ok(m.get('abo_blood_proxy')?.includes(v.expectAbo), `got ${m.get('abo_blood_proxy')}`);
    }
  });
});
