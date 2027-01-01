import assert from 'node:assert/strict';
import { EXPECTED_CLI_COMMAND_COUNT, EXPECTED_DATASET_LICENSE_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_EXPORT_COUNT, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const g25 = await importDist('index.js');
const worldGeo = await importDist('worldGeo.js');
const altEras = await importDist('alternativeModernEras.js');
const langAtlas = await importDist('languageAtlas.js');
const langShard = await importDist('languageAtlasShard.js');
const licenseMeta = await importDist('licenseMeta.js');
const geneLang = await importDist('geneLanguageEntropy.js');
const { runCli } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-cli.mjs')).href);
const { handleMcpMessage, MCP_TOOLS } = await import(pathToFileURL(path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs')).href);

const FORBIDDEN_DISPLAY_RE = new RegExp(
  [
    '(?:sub[-\\s_]?s', 'ah|SSA-Mix',
    'ed|cauca', 'soid|mongo', 'loid|neg', 'roid|austra', 'loid|cap', 'oid|congo', 'loid|vedd', 'oid',
    '|hamito[-\\s_]?sem', 'itic|nilo[-\\s_]?ham', 'itic',
    '|pyg', 'm(?:y|ies|\\u00e4e[a-z]*|\\u00e9e?s?)|pigme', '[oa]s?',
    '|bush', 'm[ae]n|buschm', '[\\u00e4a]nn[a-z]*|boes', 'man[a-z]*|bosqui', 'man[oa]s?|bochi', 'man[a-z]*',
    '|hotten', 'tot[a-z]*|kaf', 'fir[a-z]*',
    '|gyp', 's(?:y|ies)|zigeu', 'ner[a-z]*|tsig', 'an[a-z]*|(?:^|[^a-z])git', 'an[oa]?s?|sigeu', 'ner[a-z]*',
    '|eski', 'mo[a-z]*|esqui', 'mau[a-z]*|esqui', 'mal[a-z]*',
    '|lap', 'pish|(?:^|[^a-z])lap', '(?:p(?:s|en?)?|[o\\u00f3]n[a-z]*)(?![a-z])',
    '|negri', 't[oa]s?|red', 'skin[a-z]*|(?:^|[^a-z])sq', 'uaw(?![a-z])',
    '|half[-\\s_]?br', 'eed|half[-\\s_]?ca', 'ste|pure[-\\s_]?bl', 'ood(?:ed)?',
    '|master\\s+ra', 'ce|racial\\s+pur', 'ity|subhu', 'man)',
  ].join(''),
  'i',
);

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function relLum(hex) {
  const c = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastRatio(a, b) {
  const l1 = relLum(a);
  const l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function rgbToLabFromArr([r8, g8, b8]) {
  const [r, g, b] = [r8, g8, b8].map(v => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = (r * 0.2126729 + g * 0.7151522 + b * 0.072175) / 1.0;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE2000Rgb(rgb1, rgb2) {
  const [L1, a1, b1] = rgbToLabFromArr(rgb1);
  const [L2, a2, b2] = rgbToLabFromArr(rgb2);
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (bv, ap) => (ap === 0 && bv === 0 ? 0 : ((Math.atan2(bv, ap) * 180) / Math.PI + 360) % 360);
  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * Math.PI) / 360);
  const Lmp = (L1 + L2) / 2;
  const Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hmp += h1p + h2p < 360 ? 360 : -360;
    hmp /= 2;
  }
  const T =
    1 -
    0.17 * Math.cos(((hmp - 30) * Math.PI) / 180) +
    0.24 * Math.cos(((2 * hmp) * Math.PI) / 180) +
    0.32 * Math.cos(((3 * hmp + 6) * Math.PI) / 180) -
    0.2 * Math.cos(((4 * hmp - 63) * Math.PI) / 180);
  const dTh = 30 * Math.exp(-Math.pow((hmp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(Math.pow(Cmp, 7) / (Math.pow(Cmp, 7) + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(Lmp - 50, 2)) / Math.sqrt(20 + Math.pow(Lmp - 50, 2));
  const SC = 1 + 0.045 * Cmp;
  const SH = 1 + 0.015 * Cmp * T;
  const RT = -Math.sin((2 * dTh * Math.PI) / 180) * RC;
  return Math.sqrt(
    Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH),
  );
}
// Machado 2009 severity=1.0 simulation matrices in linear RGB
const MACHADO = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
function simCvdRgb(hex, mode) {
  const lin = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const m = MACHADO[mode];
  return m.map(row => {
    const v = Math.max(0, Math.min(1, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]));
    const srgb = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, srgb)) * 255);
  });
}
function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildEnvelope(obj, opts = {}) {
  const jsonBuf = Buffer.from(JSON.stringify(obj), 'utf8');
  const hdr = Buffer.alloc(12);
  hdr.writeUInt32LE(opts.magic ?? langShard.LANGUAGE_ATLAS_MAGIC, 0);
  hdr.writeUInt8(opts.version ?? 1, 4);
  hdr.writeUInt8(opts.r5 ?? 0, 5);
  hdr.writeUInt8(opts.r6 ?? 0, 6);
  hdr.writeUInt8(opts.r7 ?? 0, 7);
  hdr.writeUInt32LE(opts.declaredLen ?? jsonBuf.length, 8);
  return deflateRawSync(Buffer.concat([hdr, jsonBuf]), { level: 9 }).toString('base64');
}

describe('v2.6.0 m55-2 Lazy Architecture, 0 B Eager Root FLJS, Subpaths, Attribution & Byte Budgets', () => {
  it('keeps languageAtlas strictly lazy (0 B eager FLJS), pure browser-ESM, CC-BY-4.0 attributed, and within byte caps', () => {
    const indexJs = readFileSync(path.join(DIST_DIR, 'index.js'), 'utf8');
    assert.equal(indexJs.includes('languageAtlas'), false, 'dist/index.js must not eagerly import languageAtlas');
    assert.equal('loadLanguageAtlas' in g25, false, 'root barrel must not export loadLanguageAtlas');
    assert.equal('LANGUAGE_ATLAS_SHARD_Z64' in g25, false, 'root barrel must not export language shard');

    const forbiddenRuntimeRe = /\b(?:require\s*\(|window\.|document\.|fetch\s*\(|eval\s*\(|new\s+Function\s*\()|['"]node:[a-z]/;
    for (const f of ['languageAtlas.js', 'languageAtlasShard.js']) {
      const code = readFileSync(path.join(DIST_DIR, f), 'utf8');
      assert.equal(forbiddenRuntimeRe.test(code), false, `dist/${f} must stay pure browser-ESM`);
    }

    const laBytes =
      statSync(path.join(DIST_DIR, 'languageAtlas.js')).size +
      statSync(path.join(DIST_DIR, 'languageAtlasShard.js')).size;
    assert.ok(laBytes <= 85_000, `Language Atlas lazy JS (${laBytes} B) exceeds 85,000 B cap`);

    const v22Bytes = ['parsers.js', 'rsidExplorerNonClinical.js', 'licenseMeta.js'].reduce(
      (s, f) => s + statSync(path.join(DIST_DIR, f)).size,
      0,
    );
    assert.ok(v22Bytes <= 85_000, `v2.2 lazy JS (${v22Bytes} B) exceeds 85,000 B cap`);

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.deepEqual(pkg.dependencies, {});
    assert.equal(Object.keys(pkg.exports).length, EXPECTED_EXPORT_COUNT);
    for (const sp of ['./language-atlas', './languageAtlas', './language-atlas-shard', './languageAtlasShard']) {
      assert.ok(pkg.exports[sp]?.import && pkg.exports[sp]?.types, `Missing package.json export ${sp}`);
    }

    // Strict CC-BY-4.0 Glottolog 5.4 attribution in licenseMeta & NOTICE
    assert.equal(licenseMeta.LANGUAGE_ATLAS_DATASET_IDS.length, 1);
    assert.equal(licenseMeta.LANGUAGE_ATLAS_LICENSE_ENTRIES.length, 1);
    assert.equal(licenseMeta.DATASET_LICENSE_LIST.length, EXPECTED_DATASET_LICENSE_COUNT);
    const meta = licenseMeta.getDatasetLicenseMeta('languageAtlas');
    assert.equal(meta.spdx, 'CC-BY-4.0');
    assert.equal(meta.commercialSafe, true);
    assert.equal(meta.version, '2.6.0');
    assert.match(meta.attribution, /Glottolog 5\.4/);
    assert.deepEqual(licenseMeta.validateDatasetLicenseMeta(meta), []);
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./language-atlas')?.datasetId, 'languageAtlas');
    assert.equal(licenseMeta.getDatasetLicenseMetaBySubpath('./languageAtlas')?.datasetId, 'languageAtlas');

    const notice = readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.match(notice, /Glottolog 5\.4.*CC-BY-4\.0/);
    assert.match(notice, /10\.5281\/zenodo\.10804357/);
  });
});

describe('v2.6.0 m55-2 496-Node Graph, Epoch, Glottocode, Land-Mask, M60, & Color/CVD Invariants', () => {
  it('verifies 496/496 nodes, 0 cycles, 0 orphans, 0 cross-branch Glottocode collisions, 0 epoch/anc inversions, 496/496 land PASS, and 0 M60 violations', () => {
    const ds = langAtlas.loadLanguageAtlas();
    const summary = langAtlas.getLanguageAtlasSummary();

    assert.equal(ds.families.length, 40);
    assert.equal(summary.livingFamiliesCount, 31);
    assert.equal(summary.ancientIsolatesCount, 9);
    assert.equal(ds.subfamilies.length, 89);
    assert.equal(ds.parentLanguages.length, 209);
    assert.equal(ds.dialects.length, 158);
    assert.equal(ds.allNodes.length, 496);
    assert.equal(summary.totalNodes, 496);
    assert.equal(ds.epochCheckpoints.length, 11);
    assert.equal(summary.extendedEpochCount, 12);
    assert.equal(ds.concordanceCaseStudies.length, 8);

    // Exact checkpoint node counts matching audited language-taxonomy-4tier.json
    const expectedEpochCounts = {
      S1: 75,
      S1b: 80,
      S2: 87,
      S3: 105,
      S4: 128,
      S5: 154,
      iron_age: 191,
      migration: 187,
      medieval: 337,
      modern_1900: 387,
      modern_2026: 382,
    };
    for (const [ep, count] of Object.entries(expectedEpochCounts)) {
      assert.equal(langAtlas.getLanguageNodesByEpoch(ep).length, count, `Epoch ${ep} node count mismatch`);
    }
    const emNodes = langAtlas.getLanguageNodesByEpoch('early_modern');
    assert.ok(emNodes.length >= 250 && emNodes.length <= 496, `early_modern bridge count ${emNodes.length}`);
    const emIdSet = new Set(emNodes.map(n => n.id));
    for (const n of emNodes) {
      if ('parentId' in n) {
        assert.ok(emIdSet.has(n.parentId), `early_modern child ${n.id} missing parent ${n.parentId}`);
      }
    }

    const byId = new Map();
    const worldPolys = worldGeo.indexPolygons(worldGeo.polygonsForRegion('world'));
    const epochOrder = new Map(langAtlas.LANGUAGE_EPOCH_CHECKPOINT_IDS.map((id, i) => [id, i]));
    const glottoRe = /^[a-z]{4}[0-9]{4}$/;
    const isoRe = /^[a-z]{3}$/;

    for (const n of ds.allNodes) {
      assert.equal(byId.has(n.id), false, `Duplicate ID ${n.id}`);
      byId.set(n.id, n);
      assert.match(n.glottocode, glottoRe, `Invalid Glottocode ${n.glottocode} on ${n.id}`);
      if ('iso' in n && n.iso) assert.match(n.iso, isoRe, `Invalid ISO 639-3 ${n.iso} on ${n.id}`);
      assert.equal(
        worldGeo.isPointOnLand(n.c[1], n.c[0], worldPolys),
        true,
        `Node ${n.id} (${n.c[0]}, ${n.c[1]}) failed worldGeo.isPointOnLand`,
      );
      const prose = `${n.id} ${n.name} ${'note' in n ? n.note : ''} ${'script' in n && n.script ? n.script : ''}`;
      assert.equal(FORBIDDEN_DISPLAY_RE.test(prose), false, `M60 violation on ${n.id}: ${prose}`);
    }
    for (const c of ds.concordanceCaseStudies) {
      assert.equal(
        FORBIDDEN_DISPLAY_RE.test(`${c.id} ${c.region} ${c.headline} ${c.mechanismNote}`),
        false,
        `M60 violation on case ${c.id}`,
      );
    }

    // 0 orphan parents, 0 hierarchy cycles, 0 parent-child epoch containment violations
    for (const n of ds.allNodes) {
      if ('parentId' in n) {
        const p = byId.get(n.parentId);
        assert.ok(p, `Orphan parentId ${n.parentId} on ${n.id}`);
        assert.equal(p.tier, n.tier - 1, `Tier mismatch between ${p.id} and ${n.id}`);
        const pEp = new Set(p.epochs);
        for (const ep of n.epochs) {
          assert.ok(pEp.has(ep), `Parent-child epoch violation: ${n.id} has ${ep} absent from ${p.id}`);
        }
      }
      // Walk to root without cycle
      const visited = new Set([n.id]);
      let cur = n;
      while ('parentId' in cur) {
        cur = byId.get(cur.parentId);
        assert.equal(visited.has(cur.id), false, `Hierarchy cycle at ${n.id}`);
        visited.add(cur.id);
      }
      assert.equal(cur.tier, 1);
    }

    // 0 anc cycles and 0 anc chronology inversions
    for (const l of ds.parentLanguages) {
      if (l.anc) {
        const prev = byId.get(l.anc);
        assert.ok(prev && prev.tier === 3, `Broken anc ${l.anc} on ${l.id}`);
        const curMin = Math.min(...l.epochs.map(e => epochOrder.get(e)));
        const prevMin = Math.min(...prev.epochs.map(e => epochOrder.get(e)));
        assert.ok(prevMin <= curMin, `Chronology inversion: ${l.id} (${curMin}) predates ${prev.id} (${prevMin})`);
      }
      const seen = new Set([l.id]);
      let cur = l;
      while (cur.anc) {
        assert.equal(seen.has(cur.anc), false, `Cycle in anc at ${l.id}`);
        seen.add(cur.anc);
        cur = byId.get(cur.anc);
      }
    }

    // 0 cross-branch Glottocode collisions across attested & reconstructed clades; homs1234 verified
    const westArm = langAtlas.getLanguageNodeById('dial_hy_western_1900');
    assert.ok(westArm && westArm.glottocode === 'homs1234');
    const subOf = n => {
      let cur = n;
      while (cur) {
        if (cur.tier === 2) return cur.id;
        cur = 'parentId' in cur ? byId.get(cur.parentId) : undefined;
      }
      return undefined;
    };
    const isAncNode = (a, b) => {
      let cur = b;
      while ('parentId' in cur) {
        if (cur.parentId === a.id) return true;
        cur = byId.get(cur.parentId);
      }
      return false;
    };
    const byGc = new Map();
    for (const n of ds.allNodes) {
      const arr = byGc.get(n.glottocode) ?? [];
      arr.push(n);
      byGc.set(n.glottocode, arr);
    }
    for (const [gc, arr] of byGc.entries()) {
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i];
          const b = arr[j];
          const sameBranch = (subOf(a) !== undefined && subOf(a) === subOf(b)) || isAncNode(a, b) || isAncNode(b, a);
          assert.equal(sameBranch, true, `Cross-branch Glottocode collision "${gc}": ${a.id} vs ${b.id}`);
        }
      }
    }

    // H9-A-04 & H9-A-07: fam_eskaleut rename, neutral substrate umbrella, zero drav1251/mino1236 collisions, Old Prussian early_modern bridge
    assert.equal(langAtlas.getLanguageNodeById('fam_eskimo_aleut'), undefined);
    const eskaleut = langAtlas.getLanguageNodeById('fam_eskaleut');
    assert.ok(eskaleut && eskaleut.name === 'Inuit-Yupik-Unangan (Eskaleut)');
    assert.equal(langAtlas.getLanguageNodeById('sub_ea_inuit_yupik')?.parentId, 'fam_eskaleut');

    assert.equal(langAtlas.getLanguageNodeById('fam_pictish_substrate'), undefined);
    const indusCrumb = langAtlas.getLanguageHierarchyBreadcrumb('lang_indus_harappan');
    assert.ok(indusCrumb);
    assert.equal(indusCrumb.family.id, 'fam_prehistoric_substrates');
    assert.equal(indusCrumb.family.name, 'Unclassified Prehistoric and Ancient Substrates');
    assert.equal(/pictish/i.test(indusCrumb.family.name), false, 'Indus Harappan must never be parented under Pictish');
    const preGreekCrumb = langAtlas.getLanguageHierarchyBreadcrumb('lang_pre_greek_aegean');
    assert.equal(preGreekCrumb?.family.id, 'fam_prehistoric_substrates');
    assert.equal(
      langAtlas.lookupLanguageByGlottocode('drav1251').every(n => langAtlas.getLanguageHierarchyBreadcrumb(n.id)?.family.id === 'fam_dravidian'),
      true,
      'drav1251 must stay exclusively inside fam_dravidian',
    );
    assert.equal(
      langAtlas.lookupLanguageByGlottocode('mino1236').every(n => langAtlas.getLanguageHierarchyBreadcrumb(n.id)?.family.id === 'fam_minoan'),
      true,
      'mino1236 must stay exclusively inside fam_minoan',
    );
    assert.equal(emIdSet.has('lang_old_prussian'), true, 'Old Prussian (1545-1561 catechisms, ~1700 CE extinction) must be active in early_modern');
    assert.equal(langAtlas.resolveEpochAttestation(langAtlas.getLanguageNodeById('lang_old_prussian'), 1561), 'attested_written');

    // Cross-module alignment with Studio 12 geneLanguageEntropy cases
    for (const row of geneLang.GENE_LANGUAGE_CASES) {
      const node = langAtlas.getLanguageNodeById(row.m55NodeId);
      assert.ok(node, `geneLanguageEntropy case ${row.id} references missing m55NodeId ${row.m55NodeId}`);
      assert.equal(node.glottocode, row.glottocode, `Glottocode mismatch on ${row.m55NodeId}`);
      assert.ok(langAtlas.getLanguageNodeById(row.m55FamilyId), `Missing m55FamilyId ${row.m55FamilyId}`);
    }
  });

  it('verifies 496/496 WCAG >= 4.55:1 + SC 1.4.11 Light/Dark rims >= 4.56:1 and 40-family CIEDE2000 >= 20.13 + Machado CVD', () => {
    const ds = langAtlas.loadLanguageAtlas();
    const lightSurfaces = ['#ffffff', '#f7f8fc', '#eef2f9'];
    const darkSurfaces = ['#0f172a', '#0b0d47', '#010133'];

    for (const n of ds.allNodes) {
      const actualInkCr = contrastRatio(n.bg, n.ink);
      assert.ok(actualInkCr >= 4.54, `${n.id} ink contrast ${actualInkCr.toFixed(2)} < 4.54`);
      assert.ok(n.wcag >= 4.55, `${n.id} recorded wcag ${n.wcag} < 4.55`);
      const minLightRim = Math.min(...lightSurfaces.map(s => contrastRatio(n.borderLight, s)));
      const minDarkRim = Math.min(...darkSurfaces.map(s => contrastRatio(n.borderDark, s)));
      assert.ok(minLightRim >= 4.55, `${n.id} borderLight contrast ${minLightRim.toFixed(2)} < 4.55`);
      assert.ok(minDarkRim >= 4.55, `${n.id} borderDark contrast ${minDarkRim.toFixed(2)} < 4.55`);
      assert.ok(n.borderContrastLight >= 4.56 && n.borderContrastDark >= 4.56);
    }

    // 40 Tier 1 families: unique slots 0..39, unique hexes, global DE00 >= 20.13, adjacent Machado CVD
    const slots = new Set();
    const hexes = new Set();
    let minGlobalDe = Infinity;
    let minProtan = Infinity;
    let minDeutan = Infinity;
    let minTritan = Infinity;
    let adjPairs = 0;

    for (let i = 0; i < ds.families.length; i++) {
      const a = ds.families[i];
      assert.equal(slots.has(a.slot), false, `Duplicate family slot ${a.slot}`);
      slots.add(a.slot);
      assert.equal(hexes.has(a.bg), false, `Duplicate family hex ${a.bg}`);
      hexes.add(a.bg);
      for (let j = i + 1; j < ds.families.length; j++) {
        const b = ds.families[j];
        const de = deltaE2000Rgb(hexToRgb(a.bg), hexToRgb(b.bg));
        if (de < minGlobalDe) minGlobalDe = de;
        const distKm = haversineKm(a.c[0], a.c[1], b.c[0], b.c[1]);
        const coOccurs = a.epochs.some(ep => b.epochs.includes(ep));
        if (coOccurs && (a.sc === b.sc || distKm <= 3500)) {
          adjPairs++;
          const dp = deltaE2000Rgb(simCvdRgb(a.bg, 'protan'), simCvdRgb(b.bg, 'protan'));
          const dd = deltaE2000Rgb(simCvdRgb(a.bg, 'deutan'), simCvdRgb(b.bg, 'deutan'));
          const dt = deltaE2000Rgb(simCvdRgb(a.bg, 'tritan'), simCvdRgb(b.bg, 'tritan'));
          if (dp < minProtan) minProtan = dp;
          if (dd < minDeutan) minDeutan = dd;
          if (dt < minTritan) minTritan = dt;
        }
      }
    }
    assert.equal(slots.size, 40);
    assert.ok(minGlobalDe >= 20.13, `Global 40-family min DE00 ${minGlobalDe.toFixed(4)} < 20.13`);
    assert.equal(adjPairs, 187, `Expected exact 187 co-occurring adjacent/same-scope pairs after H10-B-03 centroid relocation, got ${adjPairs}`);
    assert.ok(minProtan >= 11.5, `Adjacent Protan min DE00 ${minProtan.toFixed(2)} < 11.5 (hard gate >= 10.0)`);
    assert.ok(minDeutan >= 11.8, `Adjacent Deutan min DE00 ${minDeutan.toFixed(2)} < 11.8 (hard gate >= 10.0)`);
    assert.ok(minTritan >= 9.4, `Adjacent Tritan min DE00 ${minTritan.toFixed(2)} < 9.4 (hard gate >= 8.0)`);
  });

  it('exercises full 4-tier query, lineage, year, attestation, search, and fail-closed bomb/corrupt shard guards', () => {
    assert.equal(langAtlas.getLanguageNodesByTier(1).length, 40);
    assert.equal(langAtlas.getLanguageNodesByTier(2).length, 89);
    assert.equal(langAtlas.getLanguageNodesByTier(3).length, 209);
    assert.equal(langAtlas.getLanguageNodesByTier(4).length, 158);
    assert.throws(() => langAtlas.getLanguageNodesByTier(5), RangeError);

    // Hierarchy traversal & breadcrumb
    const ieKids = langAtlas.getLanguageChildren('fam_indo_european');
    assert.equal(ieKids.length, 14);
    const ieSubtree = langAtlas.getLanguageSubtree('fam_indo_european');
    assert.equal(ieSubtree.length, 1 + 14 + 85 + 96);
    assert.deepEqual(langAtlas.getLanguageChildren(''), []);
    assert.deepEqual(langAtlas.getLanguageSubtree('unknown_id'), []);

    const crumb = langAtlas.getLanguageHierarchyBreadcrumb('dial_de_alemannic');
    assert.ok(crumb);
    assert.equal(crumb.family.id, 'fam_indo_european');
    assert.equal(crumb.subfamily?.id, 'sub_ie_germanic');
    assert.equal(crumb.parentLanguage?.id, 'lang_german');
    assert.equal(crumb.dialect?.id, 'dial_de_alemannic');
    assert.equal(crumb.chain.length, 4);
    assert.equal(langAtlas.getLanguageHierarchyBreadcrumb('missing'), undefined);

    // Diachronic ancestry chain & descendants
    const engChain = langAtlas.getDiachronicAncestryChain('lang_english');
    assert.ok(engChain);
    assert.deepEqual(
      engChain.ancestorsRootToNode.map(n => n.id),
      ['lang_pie', 'lang_proto_germanic', 'lang_old_english', 'lang_english'],
    );
    assert.equal(engChain.predecessor?.id, 'lang_old_english');
    const pieDesc = langAtlas.getDiachronicDescendants('lang_pie');
    assert.ok(pieDesc.some(n => n.id === 'lang_english') && pieDesc.some(n => n.id === 'lang_french'));
    assert.equal(langAtlas.getDiachronicAncestryChain('fam_indo_european'), undefined);
    assert.ok(langAtlas.getDiachronicAncestryChain('dial_de_alemannic'));
    assert.deepEqual(langAtlas.getDiachronicDescendants('fam_indo_european'), []);

    // Glottocode & ISO 639-3 lookups + Swatches + Search + Concordance cases
    assert.ok(langAtlas.lookupLanguageByGlottocode('HOMS1234').some(n => n.id === 'dial_hy_western_1900'));
    assert.deepEqual(langAtlas.lookupLanguageByGlottocode(''), []);
    assert.ok(langAtlas.lookupLanguageByIso6393('ENG').some(n => n.id === 'lang_english'));
    assert.deepEqual(langAtlas.lookupLanguageByIso6393(''), []);
    const sw = langAtlas.getLanguageSwatch('fam_indo_european');
    assert.ok(sw && sw.slot === 17 && sw.bg === '#0600c9' && sw.borderLight === '#0600c9' && sw.borderDark === '#7774e1');
    assert.equal(langAtlas.getLanguageSwatch('missing'), undefined);
    assert.equal(langAtlas.listLanguageConcordanceCases().length, 8);
    assert.ok(langAtlas.listLanguageConcordanceCases('fam_uralic').some(c => c.id === 'case_hungary'));

    // Epoch filtering & year resolution & attestation
    const euS3 = langAtlas.getLanguageNodesByEpoch('S3', { tier: 3, scope: 'europe', attestation: 'reconstructed_consensus' });
    assert.ok(euS3.length >= 1 && euS3.every(n => n.tier === 3 && n.worldScope === 'europe' && n.att === 'reconstructed_consensus'));
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('bad_epoch'), RangeError);
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('S3', { tier: 9 }), RangeError);
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('S3', { scope: 'mars' }), RangeError);
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('S3', { attestation: 'fake' }), RangeError);

    const sumerian = langAtlas.getLanguageNodeById('lang_sumerian');
    const mycenaean = langAtlas.getLanguageNodeById('lang_mycenaean_greek');
    const pictish = langAtlas.getLanguageNodeById('lang_pictish');
    assert.equal(langAtlas.resolveEpochAttestation(sumerian, -3150), 'attested_written');
    assert.equal(langAtlas.resolveEpochAttestation(mycenaean, -2400), 'reconstructed_consensus');
    assert.equal(langAtlas.resolveEpochAttestation(mycenaean, -1400), 'attested_written');
    assert.equal(langAtlas.resolveEpochAttestation(pictish, 450), 'hypothesized_substrate');
    assert.throws(() => langAtlas.resolveEpochAttestation(sumerian, Number.NaN), RangeError);
    assert.throws(() => langAtlas.resolveEpochAttestation(sumerian, 99999), RangeError);
    assert.throws(() => langAtlas.resolveEpochAttestation(sumerian, -20000), RangeError);
    assert.throws(() => langAtlas.resolveEpochAttestation({ att: 'bogus', firstCe: 1000 }, 500), RangeError);
    assert.throws(() => langAtlas.resolveEpochAttestation(null, 500), RangeError);

    // Tiers 1, 2, and 4 carry no date of their own, so without a derived one every family read as written in 5000 BCE
    const attested = nodes => nodes.filter(n => n.att === 'attested_written');
    assert.deepEqual(attested(langAtlas.loadLanguageAtlas().allNodes).filter(n => n.firstCe === undefined), []);
    for (const [yearCe, written, active] of [[-5000, 0, 21], [-3150, 2, 24], [-1750, 7, 32], [-400, 10, 37]]) {
      const epoch = langAtlas.resolveLinguisticYear(yearCe).effectiveEpoch;
      const families = langAtlas.getLanguageNodesByEpoch(epoch, { tier: 1 });
      const shown = families.filter(n => langAtlas.resolveEpochAttestation(n, yearCe) === 'attested_written');
      assert.deepEqual([shown.length, families.length], [written, active], `families attested written at ${yearCe}`);
    }
    const earliestWritten = nodes => Math.min(...attested(nodes.filter(n => n.tier === 3)).map(n => n.firstCe));
    for (const id of ['fam_indo_european', 'sub_ie_germanic']) {
      assert.equal(langAtlas.getLanguageNodeById(id).firstCe, earliestWritten(langAtlas.getLanguageSubtree(id)));
    }
    const northumbrian = langAtlas.getLanguageNodeById('dial_ang_northumbrian');
    assert.equal(northumbrian.firstCe, langAtlas.getLanguageNodeById(northumbrian.parentId).firstCe);
    assert.equal(langAtlas.resolveEpochAttestation(northumbrian, 450), 'reconstructed_consensus');

    assert.equal(langAtlas.resolveLinguisticYear(-5500).effectiveEpoch, 'S1');
    assert.equal(langAtlas.resolveLinguisticYear(1675).isEarlyModernBridge, true);
    assert.equal(langAtlas.resolveLinguisticYear(1675).effectiveEpoch, 'early_modern');
    assert.equal(langAtlas.resolveLinguisticYear(2026).effectiveEpoch, 'modern_2026');
    assert.throws(() => langAtlas.resolveLinguisticYear(9999), RangeError);

    const hits = langAtlas.searchLanguageAtlas('Alemannic', { epoch: 'modern_2026', tier: 4, scope: 'eu', limit: 5 });
    assert.ok(hits.some(n => n.id === 'dial_de_alemannic'));
    assert.equal(langAtlas.searchLanguageAtlas('', { limit: 10 }).length, 10);
    assert.throws(() => langAtlas.searchLanguageAtlas(123), RangeError);
    assert.throws(() => langAtlas.searchLanguageAtlas('a', { limit: 0 }), RangeError);
    assert.throws(() => langAtlas.searchLanguageAtlas('a', { tier: 0 }), RangeError);
    assert.throws(() => langAtlas.searchLanguageAtlas('a', { attestation: 'x' }), RangeError);

    // Fail-closed DEFLATE bomb and corrupt envelope checks
    const bombBuf = Buffer.alloc(1024 * 1024, 0);
    const bombZ64 = deflateRawSync(bombBuf, { level: 9 }).toString('base64');
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(bombZ64), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(langShard.LANGUAGE_ATLAS_SHARD_Z64, -1), RangeError);
    assert.throws(
      () => langShard.decodeLanguageAtlasShardPayload(langShard.LANGUAGE_ATLAS_SHARD_Z64, langShard.LANGUAGE_ATLAS_MAX_INFLATED_BYTES + 1),
      RangeError,
    );
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(deflateRawSync(Buffer.alloc(4)).toString('base64')), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope({ e: [], f: [], s: [], l: [], d: [], c: [] }, { magic: 0x12345678 })), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope({ e: [], f: [], s: [], l: [], d: [], c: [] }, { version: 2 })), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope({ e: [], f: [], s: [], l: [], d: [], c: [] }, { r5: 1 })), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope({ e: [], f: [], s: [], l: [], d: [], c: [] }, { declaredLen: 999 })), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope([])), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(buildEnvelope({ e: [] })), RangeError);

    // Prototype pollution / broken parent / bad epochMask / cycle checks via decodeLanguageAtlasFromShard
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['__proto__', 'Bad', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [],
            l: [],
            d: [],
            c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 9, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [],
            d: [],
            c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [
              ['lang_a', 'LA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', null, '', 1],
              ['lang_b', 'LB', 0, 'abcd1235', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', null, '', 0],
            ],
            d: [],
            c: [],
          }),
        ),
      RangeError,
    );
    // Review R1 regression: null tuples, empty epochs, bad coords, non-string glottocode, non-array familyIdxs, and parent-child epoch violation all throw RangeError
    assert.throws(() => langAtlas.decodeLanguageAtlasFromShard(buildEnvelope({ e: [], f: [], s: [], l: [], d: [], c: [] })), RangeError);
    assert.throws(() => langAtlas.decodeLanguageAtlasFromShard(buildEnvelope({ e: [null], f: [], s: [], l: [], d: [], c: [] })), RangeError);
    assert.throws(
      () => langAtlas.decodeLanguageAtlasFromShard(buildEnvelope({ e: [['S1', 'Early', '5500', -5000, null]], f: [null], s: [], l: [], d: [], c: [] })),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', null, 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 999, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 3, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [],
            c: [['case_x', 'R', 'high_concordance', '#000000', 1, 'H', 'N', 'not_an_array']],
          }),
        ),
      RangeError,
    );
    // Review R2 regression: prototype keys on attCode/scCode, non-string id, non-numeric slot/wcag/contrast all throw RangeError
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 'toString', 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 'map', 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [[null, 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 'badslot', '#000000', 1, 'badwcag', '#000000', '#ffffff', null, null, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );

    // H9-A-05 regressions: non-string payload, corrupt JSON, glottocode/iso/hex/wcag/duplicate checkpoint/anc inversion, null options
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(null), RangeError);
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(123), RangeError);
    const corruptJsonHdr = Buffer.alloc(12);
    corruptJsonHdr.writeUInt32LE(langShard.LANGUAGE_ATLAS_MAGIC, 0);
    corruptJsonHdr.writeUInt8(1, 4);
    corruptJsonHdr.writeUInt32LE(3, 8);
    const corruptJsonZ64 = deflateRawSync(Buffer.concat([corruptJsonHdr, Buffer.from('{[{', 'utf8')]), { level: 9 }).toString('base64');
    assert.throws(() => langShard.decodeLanguageAtlasShardPayload(corruptJsonZ64), RangeError);
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', '__proto__', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '__proto__']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, 'nothex', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, -999, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null], ['S1', 'Dup', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null], ['S1b', 'Mid', '4500', -4500, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 3, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 3, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [
              ['lang_early', 'Early', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', null, '', 1],
              ['lang_late', 'Late', 0, 'abcd1235', 0, 2, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', null, '', -1],
            ],
            d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('S1', null), RangeError);
    assert.throws(() => langAtlas.getLanguageNodesByEpoch('S1', []), RangeError);
    assert.throws(() => langAtlas.searchLanguageAtlas('eng', null), RangeError);
    assert.throws(() => langAtlas.searchLanguageAtlas('eng', []), RangeError);
    // Review R1 F-02: non-string note/script, malformed/out-of-range firstCe, duplicate family slot, duplicate case id
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, 123, '']],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [
              ['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', ''],
              ['fam_b', 'B', 'abcd1235', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', ''],
            ],
            s: [], l: [], d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [['lang_a', 'LA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', 'bad', '', -1]],
            d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [['lang_a', 'LA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', 999999, '', -1]],
            d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [['sub_a', 'SA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10]],
            l: [['lang_a', 'LA', 0, 'abcd1234', 0, 1, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', null, 123, -1]],
            d: [], c: [],
          }),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        langAtlas.decodeLanguageAtlasFromShard(
          buildEnvelope({
            e: [['S1', 'Early', '5500', -5000, null]],
            f: [['fam_a', 'A', 'abcd1234', 0, 0, 1, 0, 0, 0, 0, '#000000', 1, 10, '#000000', '#ffffff', 10, 10, '', '']],
            s: [], l: [], d: [],
            c: [
              ['case_dup', 'R', 'high_concordance', '#000000', 1, 'H', 'N', [0]],
              ['case_dup', 'R', 'high_concordance', '#000000', 1, 'H', 'N', [0]],
            ],
          }),
        ),
      RangeError,
    );
  });
});

describe('v2.6.0 m38-3 Top-30 UN WPP Countries 30/30 (100%) Dedicated modern_2026 Coverage & Invariants', () => {
  const TOP30_DIRECT_MAP = [
    ['India', ['m2026_in_mumbai_west', 'm2026_in_delhi_north', 'm2026_in_bengaluru_south', 'm2026_in_northeast']],
    ['China', ['m2026_cn_pearl_shanghai', 'm2026_cn_xinjiang', 'm2026_cn_tibet']],
    ['United States', ['m2026_us_nyc', 'm2026_us_socal', 'm2026_us_texas_triangle']],
    ['Indonesia', ['m2026_indonesia']],
    ['Pakistan', ['m2026_pakistan']],
    ['Nigeria', ['m2026_nigeria']],
    ['Brazil', ['m2026_br_southeast', 'm2026_br_northeast']],
    ['Bangladesh', ['m2026_bangladesh']],
    ['Russia', ['m2026_ru_moscow', 'm2026_ru_provincial', 'm2026_ru_siberia_fe']],
    ['Ethiopia', ['m2026_ethiopia']],
    ['Mexico', ['m2026_mx_central']],
    ['Japan', ['m2026_jp_tokyo_osaka']],
    ['Egypt', ['m2026_egypt']],
    ['Philippines', ['m2026_philippines']],
    ['DR Congo', ['m2026_dr_congo']],
    ['Vietnam', ['m2026_vietnam']],
    ['Iran', ['m2026_iran']],
    ['Turkey', ['m2026_tr_istanbul', 'm2026_tr_anatolia_se']],
    ['Germany', ['m2026_de_frankfurt', 'm2026_de_berlin', 'm2026_de_ruhr']],
    ['Tanzania', ['m2026_tanzania']],
    ['Thailand', ['m2026_thailand_bkk']],
    ['United Kingdom', ['m2026_uk_london', 'm2026_uk_birmingham']],
    ['France', ['m2026_fr_paris', 'm2026_fr_marseille']],
    ['South Africa', ['m2026_za_gauteng', 'm2026_za_western_cape', 'm2026_za_kzn']],
    ['Italy', ['m2026_it_north_rome', 'm2026_it_south']],
    ['Kenya', ['m2026_kenya']],
    ['Myanmar', ['m2026_myanmar']],
    ['Colombia', ['m2026_colombia']],
    ['Sudan', ['m2026_sudan']],
    ['Uganda', ['m2026_uganda']],
  ];

  const NEW_15_IDS = [
    'm2026_indonesia',
    'm2026_pakistan',
    'm2026_nigeria',
    'm2026_bangladesh',
    'm2026_ethiopia',
    'm2026_philippines',
    'm2026_dr_congo',
    'm2026_vietnam',
    'm2026_iran',
    'm2026_tanzania',
    'm2026_kenya',
    'm2026_myanmar',
    'm2026_colombia',
    'm2026_sudan',
    'm2026_uganda',
  ];

  it('verifies all 30/30 Top-30 UN WPP countries have dedicated national/sub-national modern_2026 composites passing land, cohort, weight, and source gates', () => {
    const built2026 = altEras.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS);
    const comps = built2026.filter(altEras.isAlternativeModernComposite);
    const byId = new Map(comps.map(c => [c.id, c]));
    const modById = new Map(g25.MODERN_POPULATIONS.map(p => [p.id, p]));
    const worldPolys = worldGeo.indexPolygons(worldGeo.polygonsForRegion('world'));

    assert.equal(TOP30_DIRECT_MAP.length, 30);
    assert.equal(comps.length, 136);
    assert.equal(altEras.ALTERNATIVE_MODERN_ERA_COUNTS.modern_2026, 136);
    assert.equal(altEras.ALTERNATIVE_MODERN_ERA_COUNTS.primarySources, 77);

    // Every single Top-30 UN WPP country has >= 1 dedicated direct composite with exact country name
    for (const [country, ids] of TOP30_DIRECT_MAP) {
      for (const id of ids) {
        const comp = byId.get(id);
        assert.ok(comp, `Missing Top-30 composite ${id} for ${country}`);
        assert.equal(comp.country, country, `Composite ${id} must map directly to "${country}", got "${comp.country}"`);
      }
    }

    // All 15 newly added m38-3 national composites pass strict demographic, land, cohort, and M60 checks
    for (const id of NEW_15_IDS) {
      const comp = byId.get(id);
      assert.ok(comp, `Missing m38-3 composite ${id}`);
      assert.equal(comp.regionTier, 'national');
      assert.equal(comp.alternativeEra, 'modern_2026');
      assert.ok(comp.primarySourceUrl.startsWith('https://'));
      assert.ok(comp.surveyYear >= 2024 && comp.surveyYear <= 2026);
      assert.ok(comp.constituents.length >= 4, `${id} must blend >= 4 cited cohorts`);
      assert.equal(worldGeo.isPointOnLand(comp.lon, comp.lat, worldPolys), true, `${id} failed isPointOnLand`);
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${comp.display} ${comp.primarySourceName}`), false, `M60 hit in ${id}`);

      let wSum = 0;
      for (const c of comp.constituents) {
        assert.ok(modById.has(c.sourceId), `${id} references unknown cohort ${c.sourceId}`);
        assert.equal(FORBIDDEN_DISPLAY_RE.test(c.label), false, `M60 hit in ${id} label ${c.label}`);
        wSum += c.weight;
      }
      assert.ok(Math.abs(wSum - 1) <= 1e-6, `${id} weight sum ${wSum} != 1.000`);
      assert.ok(comp.ySubcladeShares && Object.keys(comp.ySubcladeShares).length >= 3);
    }

    // Verify key total-resident diaspora / refugee attributions per U185/U186
    assert.match(byId.get('m2026_iran').constituents.map(c => c.label).join(' '), /3\.8M Afghan/);
    assert.match(byId.get('m2026_pakistan').constituents.map(c => c.label).join(' '), /2\.1M Afghan/);
    assert.match(byId.get('m2026_colombia').constituents.map(c => c.label).join(' '), /2\.85M Venezuelan/);
    assert.match(byId.get('m2026_uganda').constituents.map(c => c.label).join(' '), /South Sudanese/);
    assert.equal(byId.get('m2026_colombia').isCosmopolitanMultiOrigin, true);
    assert.equal(byId.get('m2026_sudan').isCosmopolitanMultiOrigin, true);

    // H9-A-02: Myanmar and Sudan composites resolve to native Tibeto-Burman and Sahelian/Nubian subgroups
    const myanmar = byId.get('m2026_myanmar');
    assert.equal(myanmar.subgroup, 'Tibeto-Burman (Mainland SEA)');
    assert.equal(myanmar.subgroupShares['Tibeto-Burman (Mainland SEA)'], 0.56);
    assert.equal(myanmar.subgroupShares['Tai-Kadai (Mainland SEA)'], undefined);
    const sudan = byId.get('m2026_sudan');
    assert.equal(sudan.subgroup, 'Sahelian, Nubian & Sudanese Arab');
    assert.equal(sudan.subgroupShares['Sahelian, Nubian & Sudanese Arab'], 0.42);
    assert.equal(sudan.subgroupShares['Horn of Africa (Cushitic & Ethiosemitic)'], undefined);
    const sudanSahel = byId.get('m2026_sudan_sahel');
    assert.equal(sudanSahel.subgroup, 'Sahelian, Nubian & Sudanese Arab');
    assert.equal(sudanSahel.subgroupShares['Horn of Africa (Cushitic & Ethiosemitic)'], undefined);

    // Prior 3 shared regional hubs preserved with 0 regressions
    for (const kept of ['m2026_ea_urban_refugee', 'm2026_co_ve', 'm2026_sudan_sahel']) {
      assert.ok(byId.has(kept), `Existing shared composite ${kept} must remain preserved`);
    }

    // Fail-closed A26 compact decoder checks (incl. R1 empty/NaN/truncated/trailing-comma guards)
    const badA26 = s => deflateRawSync(Buffer.from(s, 'utf8'), { level: 9 }).toString('base64');
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(badA26('A26\nbad')), RangeError);
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\na\x1dbad_row\x1d\x1d\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\na\x1d__proto__\tn\tu\t2025\x1d\x1d\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1dx\tD\tC\t\t\t\t\t\t\t0\x1fL\x1f\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\tnan\x1d\x1dx\tD\tC\t0\tnan\tnan\t0\t0\t\t0\x1fL\x1fnan\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1dx\tD\tC\t0\t1\t2\t0\t0\t\t0\x1fL\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1dx\tD\tC\t0\t1\t2\t0\t0\t0,\t0\x1fL\x1f10000\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1d\x1donly\tfive\t0\t0\tnote')),
      RangeError,
    );
    // Review R2 regression: whitespace numbers and trailing commas in ids / compositeIds fail closed
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t \x1d\x1dx\tD\tC\t \t \t \t \t \t\t0\x1fL\x1f \x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0,\x1ds0\tN\thttps://a.test\t2025\x1d\x1d\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1d\x1dr0\tC\t0\t0\tnote\tid0,')),
      RangeError,
    );
    // H9-A-05: tightened 81920 cap, non-string/corrupt JSON, unknown era, null options, bad coords/weights/__proto__ IDs
    assert.equal(altEras.ALTERNATIVE_MODERN_ERAS_MAX_INFLATED_BYTES, 81_920);
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(null), RangeError);
    assert.throws(() => altEras.decodeAlternativeModernErasPayload(badA26('{bad_json')), RangeError);
    assert.throws(() => altEras.buildAlternativeModernPopulations('bogus_era', g25.MODERN_POPULATIONS), RangeError);
    assert.throws(() => altEras.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS, null), RangeError);
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1dx\tD\tC\t0\t999\t0\t0\t0\t\t0\x1fL\x1f10000\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1dx\tD\tC\t0\t10\t0\t0\t0\t\t0\x1fL\x1f-5000\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\n__proto__\x1ds0\tN\thttps://a.test\t2025\x1d\x1d\x1d')),
      RangeError,
    );
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1d\x1d__proto__\tD\tC\t0\t10\t0\t0\t0\t\t0\x1fL\x1f10000\x1d')),
      RangeError,
    );
    // Review R1 F-01 & F-03: JSON fallback strict bounds/prototype checks, A26 m1900Specs macro/subgroup keys, and partial baseModern declaredSubgroup guard
    assert.throws(
      () => altEras.decodeAlternativeModernErasPayload(badA26('A26\nid0\x1ds0\tN\thttps://a.test\t2025\x1dspec0\trk\tD\tC\t__proto__\t__proto__\t0\t10\t10\t0\t\t\t0\x1fL\x1f10000\x1d\x1d')),
      RangeError,
    );
    assert.throws(
      () =>
        altEras.decodeAlternativeModernErasPayload(
          badA26(
            JSON.stringify({
              sources: { s0: { id: 's0', name: 'N', url: 'https://a.test', surveyYear: 2025 } },
              m1900Specs: [],
              m2026Tuples: [['__proto__', 'D', 'C', 'europe', 999, 999, 's0', 'national', null, [['mod_french', 'L', -5]]]],
              m1900Manifest: [],
            }),
          ),
        ),
      RangeError,
    );
    assert.throws(
      () =>
        altEras.decodeAlternativeModernErasPayload(
          badA26(
            JSON.stringify({
              sources: { s0: { id: 's0', name: 123, url: null, surveyYear: -999 } },
              m1900Specs: [],
              m2026Tuples: [],
              m1900Manifest: [],
            }),
          ),
        ),
      RangeError,
    );
    const partialBase = g25.MODERN_POPULATIONS.filter(p => p.id !== 'mod_thai' && p.id !== 'mod_amhara');
    const partialBuilt = altEras.buildAlternativeModernPopulations('modern_2026', partialBase);
    for (const id of ['m2026_myanmar', 'm2026_sudan', 'm2026_sudan_sahel']) {
      const comp = partialBuilt.find(p => p.id === id);
      assert.ok(comp && Object.hasOwn(comp.subgroupShares, comp.subgroup), `${id} partial base subgroup ${comp?.subgroup} must exist in subgroupShares`);
    }
  });
});

describe('v2.6.0 Read-Only CLI (41 commands) & MCP (35 tools + g25_language_atlas alias) Integration', () => {
  it('executes language-atlas CLI and ohge_language_atlas / g25_language_atlas MCP tools cleanly and fails closed', async () => {
    const helpRes = await runCli(['help', '--json']);
    assert.equal(helpRes.exitCode, 0);
    assert.equal(helpRes.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);
    assert.ok(helpRes.data.commands.includes('language-atlas'));

    const cliSummary = await runCli(['language-atlas', '--mode', 'summary', '--json']);
    assert.equal(cliSummary.exitCode, 0);
    assert.equal(cliSummary.data.summary.totalNodes, 496);

    const cliGlotto = await runCli(['language-atlas', '--glottocode', 'homs1234', '--json']);
    assert.equal(cliGlotto.exitCode, 0);
    assert.equal(cliGlotto.data.nodes[0].id, 'dial_hy_western_1900');

    const cliIso = await runCli(['language-atlas', '--iso', 'eng', '--json']);
    assert.equal(cliIso.exitCode, 0);
    assert.ok(cliIso.data.nodes.some(n => n.id === 'lang_english'));

    const cliLineage = await runCli(['language-atlas', '--mode', 'lineage', '--node-id', 'lang_english', '--year-ce', '1675', '--json']);
    assert.equal(cliLineage.exitCode, 0);
    assert.equal(cliLineage.data.lineage.ancestorsRootToNode.length, 4);
    assert.equal(cliLineage.data.resolvedAttestation, 'attested_written');

    const cliYear = await runCli(['language-atlas', '--mode', 'year', '--year-ce', '1675', '--json']);
    assert.equal(cliYear.exitCode, 0);
    assert.equal(cliYear.data.resolution.effectiveEpoch, 'early_modern');

    const cliConc = await runCli(['language-atlas', '--mode', 'concordance', '--json']);
    assert.equal(cliConc.exitCode, 0);
    assert.equal(cliConc.data.count, 8);

    const cliSearch = await runCli(['language-atlas', '--epoch', 'S2', '--tier', '3', '--attestation', 'attested_written', '--json']);
    assert.equal(cliSearch.exitCode, 0);
    assert.equal(cliSearch.data.totalMatched, 3);
    const s2WrittenAtMidpoint = cliSearch.data.nodes.filter(
      n => langAtlas.resolveEpochAttestation(n, -3150) === 'attested_written',
    );
    assert.equal(s2WrittenAtMidpoint.length, 2);

    const cliBad = await runCli(['language-atlas', '--mode', 'node', '--node-id', 'no_such_node', '--json']);
    assert.equal(cliBad.exitCode, 1);

    // Review R1 regression: --scope / --attestation infer mode="nodes" and invalid/conflicting filters fail closed
    const cliScopeOnly = await runCli(['language-atlas', '--scope', 'europe', '--json']);
    assert.equal(cliScopeOnly.exitCode, 0);
    assert.equal(cliScopeOnly.data.mode, 'nodes');
    assert.ok(cliScopeOnly.data.totalMatched > 0 && cliScopeOnly.data.nodes.every(n => n.worldScope === 'europe'));

    const cliAttOnly = await runCli(['language-atlas', '--attestation', 'hypothesized_substrate', '--json']);
    assert.equal(cliAttOnly.exitCode, 0);
    assert.equal(cliAttOnly.data.mode, 'nodes');
    assert.equal(cliAttOnly.data.totalMatched, 8);

    assert.equal((await runCli(['language-atlas', '--scope', 'mars', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--glottocode', 'indo1319', '--epoch', 'bogus', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--mode', 'node', '--node-id', 'lang_english', '--year-ce', '99999', '--json'])).exitCode, 1);
    const cliGlottoFiltered = await runCli(['language-atlas', '--glottocode', 'indo1319', '--tier', '3', '--json']);
    assert.equal(cliGlottoFiltered.exitCode, 0);
    assert.equal(cliGlottoFiltered.data.count, 1);
    assert.equal(cliGlottoFiltered.data.nodes[0].id, 'lang_pie');
    // Review R2 regression: combined glottocode+iso intersection, empty filters, and empty node-id fail closed
    const cliBothDisjoint = await runCli(['language-atlas', '--glottocode', 'homs1234', '--iso', 'eng', '--json']);
    assert.equal(cliBothDisjoint.exitCode, 0);
    assert.equal(cliBothDisjoint.data.count, 0);
    assert.equal((await runCli(['language-atlas', '--glottocode', 'homs1234', '--iso', '', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--epoch', '', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--scope', '   ', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--attestation', '', '--json'])).exitCode, 1);
    assert.equal((await runCli(['language-atlas', '--node-id', '', '--json'])).exitCode, 1);

    // MCP ohge_language_atlas & g25_language_atlas alias
    assert.equal(MCP_TOOLS.length, EXPECTED_MCP_TOOL_COUNT);
    assert.ok(MCP_TOOLS.some(t => t.name === 'ohge_language_atlas'));

    const callMcp = async (name, args) => {
      const resp = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      });
      return { isError: resp.result.isError, payload: JSON.parse(resp.result.content[0].text) };
    };

    const mSum = await callMcp('ohge_language_atlas', { mode: 'summary' });
    assert.equal(mSum.isError, false);
    assert.equal(mSum.payload.summary.totalNodes, 496);

    const mAlias = await callMcp('g25_language_atlas', { glottocode: 'homs1234' });
    assert.equal(mAlias.isError, false);
    assert.equal(mAlias.payload.nodes[0].id, 'dial_hy_western_1900');

    const mIso = await callMcp('ohge_language_atlas', { iso: 'lat' });
    assert.equal(mIso.isError, false);
    assert.ok(mIso.payload.nodes.some(n => n.id === 'lang_latin'));

    const mNode = await callMcp('ohge_language_atlas', { mode: 'lineage', nodeId: 'lang_french', yearCe: 1100 });
    assert.equal(mNode.isError, false);
    assert.equal(mNode.payload.lineage.ancestorsRootToNode[0].id, 'lang_pie');

    const mYear = await callMcp('ohge_language_atlas', { mode: 'year', yearCe: 1675 });
    assert.equal(mYear.isError, false);
    assert.equal(mYear.payload.resolution.effectiveEpoch, 'early_modern');

    const mConc = await callMcp('ohge_language_atlas', { mode: 'concordance', nodeId: 'fam_uralic' });
    assert.equal(mConc.isError, false);
    assert.ok(mConc.payload.cases.some(c => c.id === 'case_hungary'));

    const mFilter = await callMcp('ohge_language_atlas', { epoch: 'early_modern', tier: 1, scope: 'europe', limit: 10 });
    assert.equal(mFilter.isError, false);
    assert.ok(mFilter.payload.returned >= 1);

    const mErr = await callMcp('ohge_language_atlas', { mode: 'node', nodeId: 'does_not_exist' });
    assert.equal(mErr.isError, true);

    // Review R1 regression: MCP scope/attestation inference, yearCe bounds/type, empty glottocode, and combined filters
    const mScopeOnly = await callMcp('ohge_language_atlas', { scope: 'europe' });
    assert.equal(mScopeOnly.isError, false);
    assert.equal(mScopeOnly.payload.mode, 'nodes');
    assert.ok(mScopeOnly.payload.totalMatched > 0 && mScopeOnly.payload.nodes.every(n => n.worldScope === 'europe'));

    const mAttOnly = await callMcp('ohge_language_atlas', { attestation: 'hypothesized_substrate' });
    assert.equal(mAttOnly.isError, false);
    assert.equal(mAttOnly.payload.mode, 'nodes');
    assert.equal(mAttOnly.payload.totalMatched, 8);

    assert.equal((await callMcp('ohge_language_atlas', { attestation: 'bogus' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { mode: 'node', nodeId: 'lang_english', yearCe: 'bad' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { mode: 'node', nodeId: 'lang_english', yearCe: 99999 })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { glottocode: 'indo1319', epoch: 'bogus', tier: 99 })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { glottocode: '', epoch: 'S2' })).isError, true);
    const mGlottoFiltered = await callMcp('ohge_language_atlas', { glottocode: 'indo1319', tier: 1 });
    assert.equal(mGlottoFiltered.isError, false);
    assert.equal(mGlottoFiltered.payload.count, 1);
    assert.equal(mGlottoFiltered.payload.nodes[0].id, 'fam_indo_european');
    // Review R2 regression: combined glottocode+iso intersection, empty filters, empty nodeId, null yearCe fail closed
    const mBothDisjoint = await callMcp('ohge_language_atlas', { glottocode: 'homs1234', iso: 'eng' });
    assert.equal(mBothDisjoint.isError, false);
    assert.equal(mBothDisjoint.payload.count, 0);
    assert.equal((await callMcp('ohge_language_atlas', { glottocode: 'homs1234', iso: '' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { epoch: '' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { scope: '   ' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { attestation: '' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { nodeId: '' })).isError, true);
    assert.equal((await callMcp('ohge_language_atlas', { mode: 'node', nodeId: 'lang_english', yearCe: null })).isError, true);

    // H9-A-03: fail-closed null rejection on every typed MCP arg, empty nodeId in concordance, and cross-mode filter validation on MCP & CLI
    for (const badMcpArgs of [
      { tier: null },
      { mode: 'nodes', tier: null },
      { mode: null },
      { query: null },
      { mode: 'nodes', limit: null },
      { mode: 'concordance', nodeId: '' },
      { mode: 'concordance', nodeId: '   ' },
      { mode: 'concordance', nodeId: null },
      { mode: 'summary', tier: 99 },
      { mode: 'summary', epoch: 'bogus' },
      { mode: 'summary', yearCe: 99999 },
      { mode: 'year', yearCe: 1675, tier: 99 },
      { mode: 'concordance', tier: 99 },
    ]) {
      assert.equal(
        (await callMcp('ohge_language_atlas', badMcpArgs)).isError,
        true,
        `MCP ohge_language_atlas must reject ${JSON.stringify(badMcpArgs)}`,
      );
    }
    for (const badCliArgv of [
      ['language-atlas', '--mode', 'concordance', '--node-id', '', '--json'],
      ['language-atlas', '--mode', 'concordance', '--node-id', '   ', '--json'],
      ['language-atlas', '--mode', 'summary', '--tier', '99', '--json'],
      ['language-atlas', '--mode', 'summary', '--epoch', 'bogus', '--json'],
      ['language-atlas', '--mode', 'summary', '--year-ce', 'NaN', '--json'],
      ['language-atlas', '--mode', 'summary', '--year-ce', '99999', '--json'],
      ['language-atlas', '--mode', 'year', '--year-ce', '1675', '--tier', '99', '--json'],
      ['language-atlas', '--mode', 'concordance', '--scope', 'mars', '--json'],
    ]) {
      assert.equal(
        (await runCli(badCliArgv)).exitCode,
        1,
        `CLI ${badCliArgv.join(' ')} must exit 1`,
      );
    }
  });
});
