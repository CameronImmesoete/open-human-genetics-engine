import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(file) {
  return import(pathToFileURL(path.join(DIST_DIR, file)).href);
}

const engine = await importDist('index.js');
const corpusShards = await importDist('corpusShards.js');
const prehistoricShard = await importDist('prehistoricAtlasShard.js');
const rsidExplorer = await importDist('rsidExplorer.js');
const histExt = await importDist('historicalFiguresExtended.js');
const { auditTerminologyPolicy } = await import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts', 'check-repo-policy.mjs')).href
);

// Permanent M60 forbidden user-facing display terms (en/de/af/fr/es).
const FORBIDDEN_DISPLAY_RE =
  /\b(?:sub[-\s]?sah(?:ar[a-z\u00c0-\u017f]*|\.)|SSA-Mixed|caucasoid|mongoloid|negroid|australoid|capoid|congoloid|pygm(?:y|ies)|bushm[ae]n|hottentot|gyps(?:y|ies)|eskimo|pala?eo[-\s]?eskimo|lapps?|negrito|pure[-\s]?blood(?:ed)?|master\s+race|racial\s+purity)\b/i;

describe('m60-2: Permanent M60 Balanced Terminology & Scientific-Truth Gate (decoded shards + APIs + source)', () => {
  it('emits zero forbidden display terms across World Scopes, Y-DNA, mtDNA, Duo Phasing, Trait Maps, Core Datasets, and Historical Figures', () => {
    for (const s of engine.WORLD_SCOPES) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${s.label} ${s.shortLabel} ${s.description}`), false, `WorldScope ${s.id}`);
    }
    assert.equal(engine.WORLD_SCOPES.find(s => s.id === 'sub_saharan_africa')?.label, 'Africa');

    for (const h of engine.getHaplogroupKey('macro', 'global')) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${h.label} ${h.horizon} ${h.explanation}`), false, `Y macro ${h.id}`);
    }
    for (const h of engine.getHaplogroupKey('subclade', 'global')) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${h.label} ${h.horizon} ${h.explanation}`), false, `Y subclade ${h.id}`);
    }
    for (const h of engine.getHaplogroupKey('ancestral', 'global')) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${h.label} ${h.explanation}`), false, `Y ancestral ${h.id}`);
      assert.equal(/\bCaucasian\b/.test(h.label), false, `Use Caucasus in ancestral Y-DNA label: ${h.label}`);
    }

    for (const m of engine.MTDNA_MACRO_KEY) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${m.label} ${m.associatedLabel} ${m.explanation}`), false, `mt macro ${m.id}`);
    }
    for (const m of engine.MTDNA_SUBCLADE_KEY) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${m.label} ${m.associatedLabel}`), false, `mt subclade ${m.id}`);
    }
    for (const c of engine.MTDNA_MACRO_CLADE_TABLE) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${c.label} ${c.horizon}`), false, `duoPhasing mt ${c.id}`);
    }

    for (const t of engine.TRAIT_MAP_CATALOG) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${t.title} ${t.selectionSummary}`), false, `TraitMap ${t.id}`);
    }

    for (const a of engine.ANCIENT_COHORTS) {
      assert.equal(
        FORBIDDEN_DISPLAY_RE.test(`${a.display} ${a.parentGroup} ${a.subgroup} ${a.period} ${a.region} ${a.dateRange}`),
        false,
        `Core ancient ${a.id}`,
      );
    }
    for (const m of engine.MODERN_POPULATIONS) {
      assert.equal(
        FORBIDDEN_DISPLAY_RE.test(`${m.display} ${m.country} ${m.macroGroup} ${m.subgroup}`),
        false,
        `Core modern ${m.id}`,
      );
    }
    assert.equal(
      engine.ANCIENT_COHORTS.find(a => a.id === 'amr_cb_gl_saqqaq')?.display,
      'Paleo-Inuit Saqqaq (Qeqertasussuk, West Greenland)',
    );
    assert.equal(
      engine.ANCIENT_COHORTS.find(a => a.id === 'amr_cb_gl_saqqaq')?.period,
      'Arctic Paleo-Inuit',
    );
    assert.equal(
      engine.MODERN_POPULATIONS.find(m => m.id === 'mod_kabyle')?.display,
      'Amazigh (Kabyle, Algeria)',
    );

    for (const p of engine.G25_MODEL_PRESETS) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${p.title} ${p.shortTitle} ${p.description}`), false, `Preset ${p.id}`);
    }

    for (const f of [...engine.HISTORICAL_FIGURES, ...histExt.getExtendedHistoricalFigures()]) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${f.name} ${f.region} ${f.notes ?? ''}`), false, `Figure ${f.id}`);
    }
  });

  it('emits zero forbidden terms across decoded Prehistoric Atlas horizons, 1900/2026 composites, 7 regional shards, and rsID Explorer', async () => {
    for (const c of prehistoricShard.getPrehistoricAtlasCohorts()) {
      assert.equal(FORBIDDEN_DISPLAY_RE.test(`${c.display} ${c.horizonLabel}`), false, `Prehistoric ${c.id}`);
    }

    for (const era of ['modern_1900', 'modern_2026']) {
      const pops = engine.buildAlternativeModernPopulations(era, engine.MODERN_POPULATIONS);
      for (const reg of pops) {
        assert.equal(FORBIDDEN_DISPLAY_RE.test(reg.display), false, `${era} ${reg.id}`);
        for (const cst of reg.constituents ?? []) {
          assert.equal(FORBIDDEN_DISPLAY_RE.test(cst.label), false, `${era} ${reg.id}:${cst.label}`);
          assert.equal(/\bCaucasian\b/.test(cst.label), false, `Use Caucasus in ${era} ${reg.id}:${cst.label}`);
        }
      }
    }

    const scopes = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
    for (const sc of scopes) {
      const shard = await corpusShards.loadRegionShard(sc);
      for (const m of shard.modernPopulations) {
        assert.equal(
          FORBIDDEN_DISPLAY_RE.test(`${m.display} ${m.country} ${m.macroGroup} ${m.subgroup}`),
          false,
          `Shard ${sc} modern ${m.id}: ${m.display}`,
        );
      }
      for (const a of shard.ancientCohorts) {
        assert.equal(
          FORBIDDEN_DISPLAY_RE.test(`${a.display} ${a.period} ${a.region} ${a.parentGroup} ${a.subgroup}`),
          false,
          `Shard ${sc} ancient ${a.id}: ${a.display}`,
        );
      }
    }

    // Verify display overrides keep rawKey & derived id 100% backward-compatible
    const eastAsia = await corpusShards.loadRegionShard('east_asia');
    const yupik = eastAsia.modernPopulations.find(m => m.id === 'm17_russia_ea_305');
    assert.ok(yupik);
    assert.equal(yupik.display, 'Siberian Yupik (Chukotka)');
    assert.equal(yupik.rawKey, 'Eskimo');

    const americas = await corpusShards.loadRegionShard('americas');
    const mayaMix = americas.modernPopulations.find(m => m.id === 'xmod_maya_european_ssa_mixed');
    assert.ok(mayaMix);
    assert.equal(mayaMix.display, 'Maya (European + African-Mixed)');

    // Verify MENA Druze & Samaritan are cleanly Levantine / Levant (never flattened under Israeli/Jewish)
    const mena = await corpusShards.loadRegionShard('mena');
    const druze = mena.modernPopulations.find(m => m.rawKey === 'Druze');
    const samaritan = mena.modernPopulations.find(m => m.rawKey === 'Samaritan');
    assert.ok(druze && samaritan);
    assert.equal(druze.subgroup, 'Levantine');
    assert.equal(druze.country, 'Levant');
    assert.equal(samaritan.subgroup, 'Levantine');
    assert.equal(samaritan.country, 'Levant');

    // H19-B-09: Verify M64, M73, and M89 .ohge shards also preserve Levant labeling for Mount Gerizim / Samaritan / Druze
    const { readFileSync } = await import('node:fs');
    const ohge = await importDist('ohgeDecode.js');
    const m64Loader = await importDist('m64Loader.js');
    const m73Loader = await importDist('m73Loader.js');
    const m89Loader = await importDist('m89Loader.js');
    const readRel = root => async rel => new Uint8Array(readFileSync(path.join(REPO_ROOT, 'shards', root, ...rel.split('/'))));
    for (const dec of [
      await m64Loader.loadM64ShardWithReader('track_b', 'modern', 'mena', readRel('m64')),
      await m73Loader.loadM73ShardWithReader('track_b', 'modern', 'mena', readRel('m73')),
      await m89Loader.loadM89ShardWithReader('track_b', 'modern', 'mena', readRel('m89')),
    ]) {
      for (const r of dec.pooledRows) {
        assert.equal(FORBIDDEN_DISPLAY_RE.test(`${r.display} ${r.country} ${r.site} ${r.groupId}`), false, `.ohge M60 ${r.id}`);
        if (/Gerizim|Samaritan|Druze/i.test(`${r.site} ${r.groupId} ${r.display}`)) {
          assert.equal(r.country, 'Levant', `.ohge H19-B-09 Levantine label on ${r.id}`);
        }
      }
    }
    void ohge;

    // Decoded rsID Explorer user-facing prose (titles, mechanisms, selectionContext, genotypes)
    const catalog = rsidExplorer.loadRsidExplorerCatalog();
    for (const mk of catalog.markers) {
      assert.equal(
        FORBIDDEN_DISPLAY_RE.test(`${mk.title} ${mk.mechanism} ${mk.selectionContext ?? ''}`),
        false,
        `rsID ${mk.rsid}`,
      );
      for (const ann of Object.values(mk.genotypes)) {
        assert.equal(FORBIDDEN_DISPLAY_RE.test(`${ann.label} ${ann.summary}`), false, `rsID ${mk.rsid} gt`);
      }
    }
  });

  it('protects Category B empirical historical/demographic facts, verbatim academic citations, and backward-compatible API keys', () => {
    const m1900 = engine.buildAlternativeModernPopulations('modern_1900', engine.MODERN_POPULATIONS);
    const m2026 = engine.buildAlternativeModernPopulations('modern_2026', engine.MODERN_POPULATIONS);

    // 1. Pre-1945 German-speaking populations across modern western/northern Poland remain preserved
    for (const id of ['m1900_eu_east_prussia', 'm1900_eu_pomerania', 'm1900_eu_silesia', 'm1900_eu_west_prussia_danzig']) {
      assert.ok(m1900.some(r => r.id === id), `Category B empirical 1900 CE region ${id} must remain preserved`);
    }

    // 2. South African European-descended (Afrikaner / British SA) & Coloured communities remain preserved
    const za2026 = m2026.filter(r => r.id.startsWith('m2026_za_'));
    assert.ok(za2026.length >= 2);
    const zaLabels = za2026.flatMap(r => (r.constituents ?? []).map(c => c.label)).join(' | ');
    assert.match(zaLabels, /Afrikaner/i);
    assert.match(zaLabels, /Coloured/i);

    // 3. Balanced, non-conflated Israel & Palestine 2026 total-resident demographic composite
    const ilPs = m2026.find(r => r.id === 'm2026_il_ps');
    assert.ok(ilPs);
    const ilPsLabels = (ilPs.constituents ?? []).map(c => c.label).join(' | ');
    assert.match(ilPsLabels, /Palestinian/i);
    assert.match(ilPsLabels, /Ashkenazi/i);
    assert.match(ilPsLabels, /Mizrahi/i);

    // 4. Verbatim primary academic citation titles remain unaltered
    assert.match(engine.MTDNA_CITATIONS.destrobisol2004.title, /Sub-Saharan Populations/);
    assert.match(
      Object.values(engine.G25_CITATIONS).map(c => c.title).join(' | '),
      /Palaeo-Eskimo genetic ancestry/,
    );
    const rsidCat = rsidExplorer.loadRsidExplorerCatalog();
    assert.match(Object.values(rsidCat.citations).map(c => c.title).join(' | '), /Oriental ALDH2/);

    // 5. Inbound GEDmatch parser keys & internal machine scope IDs remain 100% backward-compatible
    assert.ok(engine.WORLD_SCOPES.some(s => s.id === 'sub_saharan_africa'));
    const k13 = engine.parseGedmatchAdmixture(
      'North_Atlantic 40\nBaltic 25\nWest_Med 12\nWest_Asian 6\nEast_Med 5\nRed_Sea 2\nSouth_Asian 1\nEast_Asian 1\nSiberian 1\nAmerindian 2\nOceanian 0\nNortheast_African 0\nSub-Saharan 5',
    );
    assert.equal(k13.ok, true);
    assert.equal(k13.components['Sub-Saharan'], 5);
    assert.equal(k13.components.Amerindian, 2);
  });

  it('fails closed in auditTerminologyPolicy when forbidden terms are injected into prose or code (mutation test)', () => {
    const tmp = mkdtempSync(path.join(tmpdir(), 'm60-mut-'));
    try {
      writeFileSync(
        path.join(tmp, 'sample.ts'),
        [
          "export const bad1 = 'Sub-Saharan Africa';",
          "export const bad2 = 'Anatolian Turkish & Cypriot';",
          "export const bad3 = 'SSA-Mixed';",
          "export const bad4 = 'sub_saharan_africa Pygmy';",
          "export const bad5 = 'DOI: 10.1000/test Eskimo';",
          "export const ok1 = 'sub_saharan_africa';",
          "export const ok2 = 'Sub-Saharan'; // m60-allow: parser key",
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        path.join(tmp, 'long.md'),
        `${'word '.repeat(900)}Sub-Saharan Africa\n`,
        'utf8',
      );
      const findings = auditTerminologyPolicy(tmp, ['sample.ts', 'long.md']);
      assert.equal(findings.length, 6, `Expected exactly 6 mutation findings, got ${JSON.stringify(findings)}`);
      assert.ok(findings.some(f => f.rule === 'm60-sub-saharan-prose' && f.file === 'sample.ts'));
      assert.ok(findings.some(f => f.rule === 'm60-sub-saharan-prose' && f.file === 'long.md'));
      assert.ok(findings.some(f => f.rule === 'm60-conflated-subgroup-ui'));
      assert.ok(findings.some(f => f.rule === 'm60-ssa-mixed-display'));
      assert.ok(findings.some(f => f.rule === 'm60-racial-archaic' && f.detail.includes('Pygmy')));
      assert.ok(findings.some(f => f.rule === 'm60-racial-archaic' && f.detail.includes('Eskimo')));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
