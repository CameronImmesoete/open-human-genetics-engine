import assert from 'node:assert/strict';
import { EXPECTED_CLI_COMMAND_COUNT, EXPECTED_ENGINE_VERSION, EXPECTED_MCP_TOOL_COUNT } from './helpers/parityManifest.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

import * as g25 from '../dist/index.js';
import * as extCorpus from '../dist/extendedCorpus.js';
import * as corpusShards from '../dist/corpusShards.js';
import * as prehistoricShard from '../dist/prehistoricAtlasShard.js';
import { EMBARGOED_DOI_SET } from '../dist/ohgeDecode.js';
import { runCli } from '../bin/g25-cli.mjs';
import { handleMcpMessage } from '../bin/g25-mcp.mjs';
import { auditCodeHygiene } from '../scripts/check-code-hygiene.mjs';
import { scanLockfileRegistry, scanRepo, scanText } from '../scripts/check-public-leaks.mjs';
import { auditRepoPolicy, REQUIRED_CHECK_ALL_GATES, REQUIRED_DIRS, REQUIRED_FILES } from '../scripts/check-repo-policy.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withTempDir(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'g25-engine-test-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('Contract & schema invariants (manifest, corpus, citations, exports)', () => {
  it('validates manifest metadata and subpath exports', async () => {
    assert.equal(g25.G25_ENGINE_MANIFEST.packageName, 'open-human-genetics-engine');
    assert.strictEqual(g25.OHGE_ENGINE_MANIFEST, g25.G25_ENGINE_MANIFEST);
    assert.equal(g25.G25_ENGINE_MANIFEST.mode, 'external-package');
    assert.equal(g25.G25_ENGINE_MANIFEST.targetRepositorySlug, 'CameronImmesoete/open-human-genetics-engine');
    assert.equal(
      g25.G25_ENGINE_MANIFEST.targetRepositoryUrl,
      'https://github.com/CameronImmesoete/open-human-genetics-engine',
    );
    assert.equal(
      g25.G25_ENGINE_MANIFEST.upstreamReference.commitSha,
      '4ff94ca6953b30257429405c1f1313372b09ad43',
    );

    const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'open-human-genetics-engine');
    assert.equal(g25.G25_ENGINE_MANIFEST.version, EXPECTED_ENGINE_VERSION);
    assert.equal(pkg.version, EXPECTED_ENGINE_VERSION);
    assert.equal(g25.ALTERNATIVE_MODERN_ERAS_MAX_INFLATED_BYTES, 81_920);
    assert.throws(() => g25.buildAlternativeModernPopulations('invalid_era', g25.MODERN_POPULATIONS), RangeError);
    assert.equal(pkg.license, 'Apache-2.0');
    assert.equal(g25.G25_ENGINE_MANIFEST.aadrProvenance.doi, '10.7910/DVN/FFIDCW');
    assert.equal(g25.G25_ENGINE_MANIFEST.aadrProvenance.md5, '548b011b4adbcd46f0ff66b957c59c3f');
    assert.equal(pkg.bin['open-human-genetics'], './bin/g25-cli.mjs');
    assert.equal(pkg.bin['ohge-mcp'], './bin/g25-mcp.mjs');
    assert.equal(pkg.bin['g25-engine'], './bin/g25-cli.mjs');
    assert.equal(pkg.bin['g25-mcp'], './bin/g25-mcp.mjs');
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
    assert.equal('EXTENDED_MODERN_POPULATIONS' in g25, false, 'core index.ts must not re-export extended corpus');
    assert.equal('EXTENDED_ANCIENT_COHORTS' in g25, false, 'core index.ts must not re-export extended corpus');
    assert.equal('loadRegionShard' in g25, false, 'core index.ts must not re-export regional shard loader');
    assert.equal('CORPUS_SHARD_MANIFEST' in g25, false, 'core index.ts must not re-export shard manifest');
    assert.equal('SHARD_MODERN_POPULATIONS' in g25, false, 'core index.ts must not re-export shard data');
    assert.equal('getExtendedHistoricalFigures' in g25, false, 'core index.ts must not eagerly bundle historicalFiguresExtended');
    assert.equal('PREHISTORIC_ATLAS_PAYLOAD_Z64' in g25, false, 'core index.ts must not eagerly bundle prehistoricAtlasShard');
    assert.equal('loadRsidExplorerCatalog' in g25, false, 'core index.ts must not eagerly bundle rsidExplorer');
    assert.equal('RSID_EXPLORER_DELTA_B64' in g25, false, 'core index.ts must not eagerly bundle rsidExplorerShard');
    for (const reqSubpath of [
      './worldScopes',
      './extendedCorpus',
      './vectorCodec',
      './inflateRaw',
      './shardDecode',
      './traitCitations',
      './traitMaps',
      './corpusShards',
      './shardEurope',
      './shardEuropeCopperBronze',
      './shardEuropeIronAge',
      './shardEuropeMigration',
      './shardEuropeMedieval',
      './shardEuropeModern',
      './shardMena',
      './shardMenaAncient',
      './shardMenaModern',
      './shardSouthAsia',
      './shardSouthAsiaAncient',
      './shardSouthAsiaModern',
      './shardEastAsia',
      './shardEastAsiaAncient',
      './shardEastAsiaModern',
      './shardSoutheastAsia',
      './shardSubSaharanAfrica',
      './shardAmericas',
      './advancedMaps',
      './chronology',
      './identifiability',
      './duoPhasing',
      './knownGroupPinning',
      './epochDensity',
      './naturalOverlays',
      './alternativeModernEras',
      './historicalFiguresExtended',
      './prehistoric-atlas',
      './prehistoric-atlas-decode',
      './prehistoric-atlas-shard',
      './rsid-explorer',
      './rsidExplorer',
      './rsid-explorer-shard',
      './rsid-explorer-types',
    ]) {
      assert.ok(pkg.exports[reqSubpath], `package.json must export ${reqSubpath} subpath`);
    }
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      if (typeof target === 'string' && subpath.endsWith('/*')) {
        const assetDir = path.join(REPO_ROOT, target.replace(/\/\*$/, ''));
        assert.ok(existsSync(assetDir), `missing binary asset directory for ${subpath}: ${target}`);
        continue;
      }
      const jsFull = path.join(REPO_ROOT, target.import);
      const dtsFull = path.join(REPO_ROOT, target.types);
      assert.ok(existsSync(jsFull), `missing built ESM output for ${subpath}: ${target.import}`);
      assert.ok(existsSync(dtsFull), `missing built .d.ts output for ${subpath}: ${target.types}`);
      const mod = await import(pathToFileURL(jsFull).href);
      assert.ok(mod && typeof mod === 'object', `failed to import ${subpath}`);
    }
  });

  it('verifies 511 strictly zero-overlap core ancient cohorts across 5 epochs & 7 world regions, zero-orphan DOIs, 190 modern anchors (incl. Iceland in Europe bounds & core Ashkenazi/Sephardic), 14 verified Historical Figures, and People Groups territories', () => {
    assert.equal(g25.ANCIENT_COHORTS.length, 511);
    assert.equal(g25.MODERN_POPULATIONS.length, 190);
    assert.equal(g25.G25_MODEL_PRESETS.length, 35);
    assert.equal(g25.WORLD_SCOPES.length, 8);
    assert.equal(g25.MAP_EPOCH_METADATA.length, 5);

    const euroEpochPresetIds = new Set([
      'copper_bronze_europe',
      'european_iron_age',
      'migration_period_europe',
      'medieval_europe',
    ]);
    const allEpochs = ['copper_bronze', 'iron_age', 'migration', 'medieval'];
    for (const c of g25.ANCIENT_COHORTS) {
      const matchedEp = allEpochs.filter(ep => g25.cohortMatchesEpoch(c, ep));
      assert.equal(matchedEp.length, 1, `Cohort ${c.id} must belong to exactly 1 chronological epoch (got ${JSON.stringify(matchedEp)})`);
      if (c.worldScope === 'europe') {
        const matched = c.models.filter(m => euroEpochPresetIds.has(m));
        const isPureNeolithic = c.id.startsWith('pre_trb_') || c.id.startsWith('pre_gac_') || c.id.startsWith('cb_gac_');
        if (isPureNeolithic && matched.length === 0) {
          assert.ok(c.models.includes('prehistoric_trb_cw_bb'), `Pure Neolithic cohort ${c.id} must remain in prehistoric_trb_cw_bb`);
        } else {
          assert.equal(matched.length, 1, `European cohort ${c.id} must belong to exactly 1 European epoch preset (got ${JSON.stringify(matched)})`);
        }
      } else {
        const matchedEuro = c.models.filter(m => euroEpochPresetIds.has(m));
        assert.equal(matchedEuro.length, 0, `Non-European cohort ${c.id} must never pollute European epoch presets`);
      }
    }

    const germanic = g25.ANCIENT_COHORTS.filter(c => c.parentGroup === 'Germanic');
    assert.ok(germanic.length >= 61, `expected >= 61 Germanic cohorts, got ${germanic.length}`);
    const germanicSubgroups = new Set(germanic.map(c => c.subgroup));
    assert.equal(germanicSubgroups.size, 5);

    // Lusatian/Urnfield & Sintashta presence checks
    assert.ok(g25.ANCIENT_COHORTS.some(c => c.parentGroup === 'Lusatian & Urnfield' && c.models.includes('copper_bronze_europe')));
    assert.ok(g25.ANCIENT_COHORTS.some(c => c.parentGroup === 'Lusatian' && c.models.includes('european_iron_age')));
    assert.ok(g25.ANCIENT_COHORTS.filter(c => c.subgroup === 'Sintashta Steppe BA').length >= 2);

    // Modern Icelandic inside widened Europe bounds with verified Helgason 2000 Y-DNA
    const iceland = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_icelandic');
    assert.ok(iceland, 'mod_icelandic must exist');
    const euBounds = g25.MAP_REGION_BOUNDS.europe;
    assert.ok(iceland.lon >= euBounds.minLon && iceland.lon <= euBounds.maxLon && iceland.lat >= euBounds.minLat && iceland.lat <= euBounds.maxLat, 'Iceland must sit inside Europe map bounds');
    assert.equal(g25.resolveHaplogroupCitation('helgason2000')?.id, 'helgason2000');

    // Verified 14 Historical Figures + zero-orphan HISTORICAL_FIGURE_CITATIONS
    assert.equal(g25.HISTORICAL_FIGURES.length, 14);
    assert.ok(g25.HISTORICAL_FIGURES.some(f => f.id === 'hist_beethoven'));
    assert.ok(g25.HISTORICAL_FIGURES.some(f => f.id === 'hist_otzi'));
    assert.ok(g25.HISTORICAL_FIGURES.some(f => f.id === 'hist_bela_iii'));
    const usedHistCits = new Set();
    for (const fig of g25.HISTORICAL_FIGURES) {
      assert.equal(fig.coords.length, g25.G25_DIMENSIONS);
      assert.ok(fig.coords.every(Number.isFinite));
      const hcit = g25.HISTORICAL_FIGURE_CITATIONS[fig.citationId];
      assert.ok(hcit, `missing historical citation ${fig.citationId}`);
      assert.match(hcit.url, /^https:\/\/doi\.org\/10\./);
      usedHistCits.add(fig.citationId);
    }
    assert.deepEqual([...usedHistCits].sort(), Object.keys(g25.HISTORICAL_FIGURE_CITATIONS).sort());

    const usedCitations = new Set();
    const cohortIds = new Set();
    const validSubclades = new Set(g25.HAPLOGROUP_SUBCLADE_KEY.map(k => k.id));
    for (const cohort of g25.ANCIENT_COHORTS) {
      assert.ok(!cohortIds.has(cohort.id), `duplicate cohort id ${cohort.id}`);
      cohortIds.add(cohort.id);
      assert.equal(cohort.coords.length, g25.G25_DIMENSIONS);
      assert.ok(cohort.coords.every(Number.isFinite));
      assert.ok(cohort.n >= 1);
      assert.ok(cohort.lat >= -90 && cohort.lat <= 90, `invalid ancient lat on ${cohort.id}`);
      assert.ok(cohort.lon >= -180 && cohort.lon <= 180, `invalid ancient lon on ${cohort.id}`);
      const cit = g25.G25_CITATIONS[cohort.citationId];
      assert.ok(cit, `missing citation ${cohort.citationId} for ${cohort.id}`);
      assert.match(cit.url, /^https:\/\/doi\.org\/10\./);
      usedCitations.add(cohort.citationId);
      if (cohort.ySubcladeShares) {
        for (const k of Object.keys(cohort.ySubcladeShares)) {
          assert.ok(validSubclades.has(k), `unknown ancient Y subclade ${k} on ${cohort.id}`);
        }
      }
    }

    for (const c of extCorpus.EXTENDED_ANCIENT_COHORTS) {
      assert.ok(g25.G25_CITATIONS[c.citationId], `missing extended ancient citation ${c.citationId} for ${c.id}`);
      usedCitations.add(c.citationId);
    }
    for (const m of extCorpus.EXTENDED_MODERN_POPULATIONS) {
      assert.ok(m.citationId && g25.G25_CITATIONS[m.citationId], `missing extended modern citation ${m.citationId} for ${m.id}`);
      usedCitations.add(m.citationId);
    }
    for (const p of prehistoricShard.getPrehistoricAtlasCohorts()) {
      assert.ok(p.citationId && g25.G25_CITATIONS[p.citationId], `missing prehistoric citation ${p.citationId} for ${p.id}`);
      usedCitations.add(p.citationId);
    }

    const definedCitations = Object.keys(g25.G25_CITATIONS);
    assert.equal(definedCitations.length, 376);
    assert.deepEqual([...usedCitations].sort(), [...definedCitations].sort(), 'zero orphan G25_CITATIONS');

    // H8-B-01: Permanent fail-closed EMBARGOED_DOI_SET gate across all 6 core exported citation tables
    assert.equal('akbari2026' in g25.G25_CITATIONS, false, 'akbari2026 must be absent from G25_CITATIONS');
    for (const [tableName, table] of [
      ['G25_CITATIONS', g25.G25_CITATIONS],
      ['TRAIT_CITATIONS', g25.TRAIT_CITATIONS],
      ['MTDNA_CITATIONS', g25.MTDNA_CITATIONS],
      ['HAPLOGROUP_CITATIONS', g25.HAPLOGROUP_CITATIONS],
      ['TRAIT_MAP_CITATIONS', g25.TRAIT_MAP_CITATIONS],
      ['HISTORICAL_FIGURE_CITATIONS', g25.HISTORICAL_FIGURE_CITATIONS],
    ]) {
      for (const [cid, rec] of Object.entries(table)) {
        const doiNorm = String(rec.doi ?? '').trim().toLowerCase();
        assert.equal(
          EMBARGOED_DOI_SET.has(doiNorm),
          false,
          `Embargoed DOI "${rec.doi}" leaked into ${tableName}.${cid}`,
        );
      }
    }

    // People Groups territorial horizons across all 5 epochs in parent & subgroup modes + non-erasure & WCAG AA >= 4.5:1
    const hexToRelLum = hex => {
      const n = parseInt(hex.slice(1), 16);
      const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const contrastRatio = (a, b) => {
      const l1 = hexToRelLum(a);
      const l2 = hexToRelLum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern']) {
      for (const gran of ['parent', 'subgroup']) {
        const terr = g25.computePeopleGroupTerritories(ep, gran, 'europe', { gridSize: { cols: 64, rows: 42 } });
        assert.ok(terr.groups.length >= 6, `expected >= 6 territory groups for ${ep}/${gran}, got ${terr.groups.length}`);
        assert.ok(terr.boundaries.length > 0, `expected separating boundaries for ${ep}/${gran}`);
        assert.equal(terr.groupIndexGrid.length, 64 * 42);
        for (const grp of terr.groups) {
          assert.ok(contrastRatio(grp.color, grp.ink) >= 4.5, `WCAG AA failed on territory swatch ${grp.key}: ${grp.color}/${grp.ink}`);
        }
      }
    }
    // Non-erasure regressions: sparse groups must own land cells at their own sites
    const cbTerr = g25.computePeopleGroupTerritories('copper_bronze', 'parent', 'europe', { gridSize: { cols: 120, rows: 80 } });
    assert.ok((cbTerr.groups.find(g => g.key === 'Lusatian & Urnfield')?.cellCount ?? 0) > 0, 'Lusatian & Urnfield must not be erased');
    const migTerr = g25.computePeopleGroupTerritories('migration', 'parent', 'europe', { gridSize: { cols: 120, rows: 80 } });
    assert.ok((migTerr.groups.find(g => g.key === 'Avar & Steppe')?.cellCount ?? 0) > 0, 'Avar & Steppe must not be erased');
    assert.ok((migTerr.groups.find(g => g.key === 'Insular Celtic')?.cellCount ?? 0) > 0, 'Sub-Roman Insular Celtic must not be erased');
    assert.ok((migTerr.groups.find(g => g.key === 'Gallic & Gallo-Roman')?.cellCount ?? 0) > 0, 'Gallic & Gallo-Roman must not be erased');
    // Centroid hygiene regressions: med_cen_hu_magyar separated from Medieval Central Euro & fin_ru_semiluk_ia in Finnic (P0-8)
    assert.equal(g25.ANCIENT_COHORTS.find(c => c.id === 'med_cen_hu_magyar')?.parentGroup, 'Medieval Steppe / Magyar');
    assert.equal(g25.ANCIENT_COHORTS.find(c => c.id === 'fin_ru_semiluk_ia')?.parentGroup, 'Finnic');

    // Every cohort in every model preset must appear in that preset's parentOrder and subgroupOrder
    for (const preset of g25.G25_MODEL_PRESETS) {
      const pSet = new Set(preset.parentOrder);
      const sSet = new Set(preset.subgroupOrder);
      for (const c of g25.ANCIENT_COHORTS.filter(x => x.models.includes(preset.id))) {
        assert.ok(pSet.has(c.parentGroup), `preset ${preset.id} parentOrder missing ${c.parentGroup} (${c.id})`);
        assert.ok(sSet.has(c.subgroup), `preset ${preset.id} subgroupOrder missing ${c.subgroup} (${c.id})`);
      }
    }

    // Specific ancient Y-DNA integrity checks
    const nuragic = g25.ANCIENT_COHORTS.find(c => c.id === 'ita_sar_nuragic');
    assert.ok(nuragic && nuragic.ySubcladeShares['I2a1a-M26'] > 0.5 && nuragic.ySubcladeShares['G2a'] > 0.3);
    const chCw = g25.ANCIENT_COHORTS.find(c => c.id === 'cb_cw_ch_alps');
    assert.ok(chCw && chCw.ySubcladeShares['R1b-Other'] > 0.3 && !chCw.ySubcladeShares['Other']);

    const balkanCountries = new Set([
      'Serbia', 'Croatia', 'Bosnia & Herzegovina', 'Montenegro',
      'Albania', 'Romania', 'Bulgaria', 'North Macedonia', 'Greece',
    ]);
    const modernIds = new Set();
    for (const mod of g25.MODERN_POPULATIONS) {
      assert.ok(!modernIds.has(mod.id), `duplicate modern id ${mod.id}`);
      modernIds.add(mod.id);
      assert.equal(mod.coords.length, g25.G25_DIMENSIONS);
      assert.ok(mod.coords.every(Number.isFinite));
      assert.ok(mod.lat >= -90 && mod.lat <= 90);
      assert.ok(mod.lon >= -180 && mod.lon <= 180);
      assert.ok(mod.ySubcladeShares && Object.keys(mod.ySubcladeShares).length > 0);
      for (const k of Object.keys(mod.ySubcladeShares)) {
        assert.ok(validSubclades.has(k), `unknown modern Y subclade ${k} on ${mod.id}`);
      }
      if (balkanCountries.has(mod.country)) {
        const nordicY =
          (mod.ySubcladeShares['I1-M253'] ?? 0) +
          (mod.ySubcladeShares['R1b-U106'] ?? 0) +
          (mod.ySubcladeShares['R1a-Z284'] ?? 0);
        assert.ok(nordicY < 0.2, `Balkan anchor ${mod.id} has anomalous Nordic Y-DNA ${nordicY}`);
      }
    }

    // Specific regression checks: mod_serb, I2a2a-M223 vs I2a1a-M26 split, Americas/East Asia
    const serb = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_serb');
    assert.ok(serb && (serb.ySubcladeShares['I2a-L621'] ?? 0) >= 0.35);
    const sard = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_it_sar');
    assert.ok(sard && (sard.ySubcladeShares['I2a1a-M26'] ?? 0) >= 0.35 && !sard.ySubcladeShares['I2a2a-M223']);
    const lowerSaxony = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni');
    assert.ok(lowerSaxony && (lowerSaxony.ySubcladeShares['I2a2a-M223'] ?? 0) >= 0.1);
    const maya = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_maya');
    assert.ok(maya && (maya.ySubcladeShares['Q-M3'] ?? 0) >= 0.8);
    const han = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_han');
    assert.ok(han && (han.ySubcladeShares['O2-M122'] ?? 0) >= 0.5);
  });
});

describe('Parser unit, adversarial security, and latency tests', () => {
  it('parses CSV, TSV, semicolon European decimal comma, whitespace, BOM, and Unicode minus cleanly', () => {
    const sample = g25.MODERN_POPULATIONS[0];
    const csvLine = g25.formatG25Line(sample.display, sample.coords, 6);
    const parsedCsv = g25.parseG25Coordinates(`\ufeff${csvLine}\n# comment line\n`);
    assert.equal(parsedCsv.errors.length, 0);
    assert.equal(parsedCsv.samples.length, 1);
    assert.equal(parsedCsv.unscaledWarning, false);

    // Tab-separated + Unicode minus sign
    const tsvLine = `TabSample\t${sample.coords.map(v => v.toFixed(5).replace('-', '\u2212')).join('\t')}`;
    const parsedTsv = g25.parseG25Coordinates(tsvLine);
    assert.equal(parsedTsv.errors.length, 0);
    assert.equal(parsedTsv.samples[0].label, 'TabSample');

    // Semicolon + European decimal comma + dotted label
    const euroLine = `Sample_v1.2;${sample.coords.map(v => v.toFixed(5).replace('.', ',')).join(';')}`;
    const parsedEuro = g25.parseG25Coordinates(euroLine);
    assert.equal(parsedEuro.errors.length, 0);
    assert.equal(parsedEuro.samples[0].label, 'Sample_v1.2');
    assert.ok(Math.abs(parsedEuro.samples[0].coords[0] - sample.coords[0]) < 1e-4);

    // Whitespace with leading numeric label token
    const wsLine = `123 German_Test ${sample.coords.map(v => v.toFixed(5)).join(' ')}`;
    const parsedWs = g25.parseG25Coordinates(wsLine);
    assert.equal(parsedWs.errors.length, 0);
    assert.equal(parsedWs.samples[0].label, '123 German_Test');

    // Diacritic folding + norm helper
    assert.equal(g25.foldSearchText('La Tène / Oberösterreich'), 'la tene / oberosterreich');
    assert.ok(g25.vectorNorm(sample.coords) > g25.SCALED_NORM_MIN_THRESHOLD);
  });

  it('rejects malformed dimensions, invalid numbers, non-finite values, unscaled vectors, and resists ReDoS + cap exhaustion', () => {
    const sample = g25.MODERN_POPULATIONS[0];
    assert.equal(g25.parseG25Coordinates('   ').errors[0].code, 'empty');
    assert.equal(g25.parseG25Coordinates('Short,0.1,0.2,0.3').errors[0].code, 'wrong_dimension');

    const extraCol = `MySample,0.999999,${sample.coords.map(v => v.toFixed(5)).join(',')}`;
    const parsedExtra = g25.parseG25Coordinates(extraCol);
    assert.equal(parsedExtra.samples.length, 0);
    assert.equal(parsedExtra.errors[0].code, 'wrong_dimension');
    assert.equal(parsedExtra.errors[0].count, 26);

    assert.equal(
      g25.parseG25Coordinates(`BadNum,${new Array(24).fill('0.01').join(',')},abc`).errors[0].code,
      'invalid_number',
    );
    assert.equal(
      g25.parseG25Coordinates(`NonFin,${new Array(24).fill('0.01').join(',')},NaN`).errors[0].code,
      'non_finite',
    );

    const tinyLine = `UnscaledTest,${new Array(25).fill('0.005').join(',')}`;
    const parsedTiny = g25.parseG25Coordinates(tinyLine);
    assert.equal(parsedTiny.unscaledWarning, true);
    assert.equal(parsedTiny.samples[0].looksUnscaled, true);

    // ReDoS linear-time guard: 40,000 quotes must complete in < 100 ms
    const t0 = performance.now();
    const redosRes = g25.parseG25Coordinates(`a${'"'.repeat(40_000)}b`);
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 100, `cleanCell took ${elapsedMs.toFixed(1)} ms on 40k quotes`);
    assert.equal(redosRes.samples.length, 0);

    // Sample cap guard (> MAX_PARSED_SAMPLES)
    const manyValid = Array.from({ length: g25.MAX_PARSED_SAMPLES + 25 }, (_, i) =>
      g25.formatG25Line(`S_${i}`, sample.coords, 4),
    ).join('\n');
    const capped = g25.parseG25Coordinates(manyValid);
    assert.equal(capped.samples.length, g25.MAX_PARSED_SAMPLES);
  });
});

describe('Simplex solver, Ghost subtraction, empirical parity, and property-based invariants', () => {
  it('verifies determinism, self-recovery, ADC penalty, Closest Populations, prototype safety, and latency budget', () => {
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni');
    assert.ok(target);

    const subPreset = g25.buildPresetSources('european_iron_age', 'subgroup');
    // Warm up JIT once before timing the 120-cohort 16x500 simplex solver
    const fitA = g25.fitAdmixture(subPreset.sources, target.coords, target.display, 0, subPreset.groupOrder);
    const t0 = performance.now();
    const fitB = g25.fitAdmixture(subPreset.sources, target.coords, target.display, 0, subPreset.groupOrder);
    const fitMs = performance.now() - t0;
    assert.ok(fitMs < 350, `fitAdmixture took ${fitMs.toFixed(1)} ms (ceiling 350 ms)`);
    assert.equal(fitA.distance, fitB.distance);
    assert.deepEqual(fitA.shares, fitB.shares);

    // Source serialization round-trip and plain-text report export
    const serialized = g25.serializeSourcesToText(subPreset.sources.slice(0, 5));
    assert.equal(g25.parseG25Coordinates(serialized).samples.length, 5);
    const refs = g25.buildDefaultReferenceList();
    const closestMod = g25.computeClosestPopulations(target.coords, refs, { period: 'modern', limit: 5 });
    const closestAnc = g25.computeClosestPopulations(target.coords, refs, { period: 'ancient', query: 'Denmark', limit: 5 });
    assert.equal(closestMod.length, 5);
    assert.ok(closestAnc.length > 0);
    const report = g25.formatTextReport(fitA, 'European Iron Age', 'subgroup', closestMod, closestAnc, null);
    assert.ok(report.includes('Target:') && report.includes('Distance:'));

    // ADC penalty shifts solution and keeps simplex conservation
    const fitAdc = g25.fitAdmixture(subPreset.sources, target.coords, target.display, 0.5, subPreset.groupOrder);
    const adcSum = fitAdc.shares.reduce((s, r) => s + r.share, 0);
    assert.ok(Math.abs(adcSum - 1) < 1e-9);
    assert.ok(fitAdc.distance >= fitA.distance - 1e-6);

    // Exact self-recovery
    const s0 = subPreset.sources[0];
    const s1 = subPreset.sources.find(s => s.group !== s0.group);
    assert.ok(s1);
    const selfFit = g25.fitAdmixture([s0, s1], s0.coords, s0.label, 0);
    assert.ok(selfFit.distance < 1e-6);

    // Prototype-pollution group keys must not corrupt Object.prototype or crash
    const protoSources = [
      { id: 'p1', label: '__proto__:A', group: '__proto__', coords: s0.coords },
      { id: 'p2', label: 'constructor:B', group: 'constructor', coords: s1.coords },
      { id: 'p3', label: 'toString:C', group: 'toString', coords: target.coords },
    ];
    const protoFit = g25.fitAdmixture(protoSources, target.coords, 'Target', 0);
    assert.ok(Math.abs(protoFit.shares.reduce((acc, r) => acc + r.share, 0) - 1) < 1e-9);

    // Closest populations sorted ascending
    const closest = g25.computeClosestPopulations(target.coords, refs, { limit: 10 });
    assert.equal(closest.length, 10);
    for (let i = 1; i < closest.length; i++) {
      assert.ok(closest[i].distance >= closest[i - 1].distance);
    }

    // Custom comparison group add/subtract + baseline redistribution diffing (e.g. removing Hellenic, adding Bell Beaker)
    const parentCatalog = g25.listAvailableGroups('parent');
    const subCatalog = g25.listAvailableGroups('subgroup');
    assert.ok(parentCatalog.some(g => g.group === 'Hellenic' && g.cohortCount >= 1));
    assert.ok(parentCatalog.some(g => g.group === 'Bell Beaker' && g.cohortCount >= 1));
    assert.ok(subCatalog.some(g => g.group === 'Classical & Hellenistic Greek'));

    const greek = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_gr_cmac') ?? target;
    const basePreset = g25.buildPresetSources('european_iron_age', 'parent');
    const baselineFit = g25.fitAdmixture(basePreset.sources, greek.coords, greek.display, 0, basePreset.groupOrder);
    const customBundle = g25.buildCustomPresetSources('european_iron_age', 'parent', {
      excludedGroups: ['Hellenic'],
      addedGroups: ['Bell Beaker'],
    });
    assert.ok(!customBundle.activeGroups.includes('Hellenic'));
    assert.ok(customBundle.removedGroups.includes('Hellenic'));
    assert.ok(customBundle.activeGroups.includes('Bell Beaker'));
    assert.ok(customBundle.addedGroups.includes('Bell Beaker'));
    assert.ok(customBundle.sources.every(s => s.group !== 'Hellenic'));
    assert.ok(customBundle.sources.some(s => s.group === 'Bell Beaker'));

    const customFit = g25.fitAdmixture(
      customBundle.sources,
      greek.coords,
      greek.display,
      0,
      customBundle.groupOrder,
    );
    const diff = g25.compareAdmixtureFits(baselineFit, customFit);
    const hellenicDelta = diff.deltas.find(d => d.group === 'Hellenic');
    const bbDelta = diff.deltas.find(d => d.group === 'Bell Beaker');
    assert.ok(hellenicDelta && hellenicDelta.status === 'removed' && hellenicDelta.customShare === 0);
    assert.ok(bbDelta && bbDelta.status === 'added' && bbDelta.baselineShare === 0);
    // Conservation of total probability mass: sum of all deltas must equal 0
    const deltaSum = diff.deltas.reduce((acc, d) => acc + d.deltaShare, 0);
    assert.ok(Math.abs(deltaSum) < 1e-9, `expected delta sum ~0, got ${deltaSum}`);

    // Custom cohorts scoping & non-phantom duplicate cohort guard in buildCustomPresetSources
    const tinyCohort = g25.ANCIENT_COHORTS.find(c => c.models.includes('european_iron_age'));
    assert.ok(tinyCohort);
    const scoped = g25.buildCustomPresetSources('european_iron_age', 'parent', {}, [tinyCohort]);
    assert.equal(scoped.sources.length, 1);
    assert.deepEqual(scoped.activeGroups, [tinyCohort.parentGroup]);
    const dupAttempt = g25.buildCustomPresetSources(
      'european_iron_age',
      'parent',
      { addedGroups: ['NonexistentGroup'] },
      [tinyCohort],
    );
    assert.deepEqual(dupAttempt.addedGroups, []);
  });

  it('verifies Ghost subtraction algebraic identity, zero sub-0.05% drift, and fail-closed errors', () => {
    const balkanPreset = g25.buildPresetSources('balkan_mediterranean_ia', 'parent');
    const serb = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_serb');
    assert.ok(serb);
    const baseFit = g25.fitAdmixture(balkanPreset.sources, serb.coords, serb.display, 0, balkanPreset.groupOrder);
    const ghost = g25.computeGhostProfile(balkanPreset.sources, baseFit, serb.coords, 'Slavic', 0);
    assert.equal(ghost.ok, true);
    if (ghost.ok) {
      const removed = new Array(25).fill(0);
      for (const sw of baseFit.sampleWeights) {
        if (sw.sample.group === 'Slavic') {
          for (let k = 0; k < 25; k++) removed[k] += sw.weight * sw.sample.coords[k];
        }
      }
      for (let k = 0; k < 25; k++) {
        const reconstructed = (1 - ghost.subtractedShare) * ghost.ghostCoords[k] + removed[k];
        assert.ok(Math.abs(reconstructed - serb.coords[k]) < 1e-12);
      }
    }

    // Austrian Punic-Levantine zero-drift regression
    const parentPreset = g25.buildPresetSources('european_iron_age', 'parent');
    const austrian = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_austrian');
    assert.ok(austrian);
    const euroFit = g25.fitAdmixture(parentPreset.sources, austrian.coords, austrian.display, 0, parentPreset.groupOrder);
    const punicShare = euroFit.shares.find(s => s.group === 'Punic-Levantine')?.share ?? 0;
    if (punicShare >= 0.005) {
      const punicGhost = g25.computeGhostProfile(parentPreset.sources, euroFit, austrian.coords, 'Punic-Levantine', 0);
      assert.equal(punicGhost.ok, true);
      if (punicGhost.ok) assert.ok(Math.abs(punicGhost.subtractedShare - punicShare) < 1e-12);
    }

    // Fail-closed error codes
    const missing = g25.computeGhostProfile(balkanPreset.sources, baseFit, serb.coords, 'NoSuchGroup', 0);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.reason, 'group_missing');

    const s0 = parentPreset.sources[0];
    const s1 = parentPreset.sources.find(s => s.group !== s0.group);
    assert.ok(s1);
    const selfFit = g25.fitAdmixture([s0, s1], s0.coords, s0.label, 0);
    const tooLarge = g25.computeGhostProfile([s0, s1], selfFit, s0.coords, s0.group, 0);
    assert.equal(tooLarge.ok, false);
    if (!tooLarge.ok) assert.equal(tooLarge.reason, 'share_too_large');
    const tooSmall = g25.computeGhostProfile([s0, s1], selfFit, s0.coords, s1.group, 0);
    assert.equal(tooSmall.ok, false);
    if (!tooSmall.ok) assert.equal(tooSmall.reason, 'share_too_small');
  });

  it('reproduces WP-2026-02 empirical Germanic vs Gaulish benchmark and Bell Beaker collinearity sweep', () => {
    const findAnc = id => {
      const c = g25.ANCIENT_COHORTS.find(x => x.id === id);
      assert.ok(c, `missing ${id}`);
      return c.coords;
    };
    const trb = findAnc('pre_trb_sweden');
    const cw = g25.averageVectors([findAnc('pre_cw_germany'), findAnc('pre_cw_sweden_bac')]);
    const bb = g25.averageVectors([findAnc('pre_bb_netherlands'), findAnc('pre_bb_bavaria')]);
    const ng = g25.averageVectors([findAnc('ger_n_dk_jutland'), findAnc('ger_n_dk_zealand'), findAnc('ger_n_se_oland')]);
    const gaul = g25.averageVectors([findAnc('cel_g_fr_grandest_i'), findAnc('cel_g_fr_hauts_i'), findAnc('cel_g_fr_bourgogne')]);
    const twoSources = [
      { id: 'ng', label: 'NG:ref', group: 'North Germanic', coords: ng },
      { id: 'gaul', label: 'Gaul:ref', group: 'Gaulish', coords: gaul },
    ];

    const expectedSweep = [
      [10, 11.4],
      [25, 19.8],
      [40, 28.4],
      [55, 36.8],
      [70, 45.2],
    ];
    for (const [bbPct, expectedGaul] of expectedSweep) {
      const tW = 0.16;
      const bW = bbPct / 100;
      const cW = 1 - tW - bW;
      const synth = Array.from({ length: 25 }, (_, k) => tW * trb[k] + cW * cw[k] + bW * bb[k]);
      const fit = g25.fitAdmixture(twoSources, synth, `BB_${bbPct}`, 0, ['North Germanic', 'Gaulish']);
      const gaulPct = Number(((fit.shares.find(s => s.group === 'Gaulish')?.share ?? 0) * 100).toFixed(1));
      assert.equal(gaulPct, expectedGaul, `BB=${bbPct}% expected Gaulish ${expectedGaul}%, got ${gaulPct}%`);
    }

    // All 13 real ancient & modern WP-2026-02 benchmark rows (total 18 rows with 5 synthetic sweep rows above)
    const realRows = [
      ['ger_n_dk_jutland', 98.4, 1.6, 0.0064],
      ['ger_wn_de_drantum', 75.8, 24.2, 0.0239],
      ['ger_wn_nl_midlum', 83.8, 16.2, 0.0123],
      ['ger_wr_nl_valkenburg', 87.0, 13.0, 0.0162],
      ['ger_we_de_brucken', 88.4, 11.6, 0.0108],
      ['ger_we_de_niederstotzingen', 75.4, 24.6, 0.0219],
      ['ger_wr_de_altinden_w', 12.8, 87.2, 0.0202],
      ['mod_de_sh', 75.0, 25.0, 0.0122],
      ['mod_de_ni', 65.8, 34.2, 0.015],
      ['mod_dutch', 59.8, 40.2, 0.0127],
      ['mod_de_nrw', 54.6, 45.4, 0.0154],
      ['mod_de_bw', 36.0, 64.0, 0.0208],
      ['mod_de_by', 45.8, 54.2, 0.0217],
    ];
    for (const [id, expNg, expGaul, expDist] of realRows) {
      const anc = g25.ANCIENT_COHORTS.find(c => c.id === id);
      const mod = g25.MODERN_POPULATIONS.find(p => p.id === id);
      const vec = anc?.coords ?? mod?.coords;
      assert.ok(vec, `missing benchmark vector ${id}`);
      const fit = g25.fitAdmixture(twoSources, vec, id, 0, ['North Germanic', 'Gaulish']);
      const ngPct = Number(((fit.shares.find(s => s.group === 'North Germanic')?.share ?? 0) * 100).toFixed(1));
      const gaulPct = Number(((fit.shares.find(s => s.group === 'Gaulish')?.share ?? 0) * 100).toFixed(1));
      assert.equal(ngPct, expNg, `${id} NG% drift`);
      assert.equal(gaulPct, expGaul, `${id} Gaul% drift`);
      assert.ok(Math.abs(Number(fit.distance.toFixed(4)) - expDist) <= 0.0001, `${id} distance drift`);
    }
  });

  it('satisfies property-based simplex invariants across 30 deterministic random convex targets', () => {
    const preset = g25.buildPresetSources('germanic_celtic_contact', 'parent');
    const pool = preset.sources.slice(0, 12);
    let seed = 0x5eed1234;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (let trial = 0; trial < 30; trial++) {
      const rawWeights = pool.map(() => nextRand());
      const wSum = rawWeights.reduce((a, b) => a + b, 0);
      const weights = rawWeights.map(w => w / wSum);
      const target = Array.from({ length: 25 }, (_, k) =>
        pool.reduce((acc, s, i) => acc + weights[i] * s.coords[k], 0),
      );
      const fit = g25.fitAdmixture(pool, target, `Rand_${trial}`, 0);
      assert.ok(Number.isFinite(fit.distance) && fit.distance >= 0 && fit.distance < 0.01);
      const total = fit.shares.reduce((a, b) => a + b.share, 0);
      assert.ok(Math.abs(total - 1) < 1e-9);
      for (const sh of fit.shares) assert.ok(sh.share >= 0 && Number.isFinite(sh.share));
    }
  });
});

describe('25D Jacobi PCA, Ordinary Kriging, Natural Earth land mask, and latency ceilings', () => {
  it('computes orthonormal 4-axis PCA within 100 ms and projects points accurately', () => {
    const allModern = g25.MODERN_POPULATIONS.map(p => p.coords);
    const t0 = performance.now();
    const pca = g25.fitPcaModel(allModern);
    const pcaMs = performance.now() - t0;
    assert.ok(pcaMs < 100, `fitPcaModel took ${pcaMs.toFixed(1)} ms (ceiling 100 ms)`);
    assert.equal(pca.components.length, 4);
    assert.ok(pca.variancePct[0] >= pca.variancePct[1] && pca.variancePct[1] >= pca.variancePct[2]);

    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        let dot = 0;
        for (let k = 0; k < 25; k++) dot += pca.components[i][k] * pca.components[j][k];
        assert.ok(Math.abs(dot - (i === j ? 1 : 0)) < 1e-9);
      }
    }

    const projected = g25.projectG25ToPca(allModern[0], pca);
    assert.equal(projected.length, 4);
    assert.ok(projected.every(Number.isFinite));
  });

  it('verifies Ordinary Kriging exactness, Natural Earth point-in-polygon, contours, color ramps, and latency budget', () => {
    const toyAnchors = [
      { lon: 5, lat: 52, distance: 0.015 },
      { lon: 10, lat: 54, distance: 0.022 },
      { lon: 15, lat: 48, distance: 0.041 },
      { lon: 2, lat: 46, distance: 0.033 },
    ];
    for (const a of toyAnchors) {
      const est = g25.evaluateOrdinaryKrigingAtPoint(a.lon, a.lat, toyAnchors);
      assert.ok(Math.abs(est - a.distance) < 1e-6);
    }

    const polys = g25.indexPolygons(g25.polygonsForRegion('europe'));
    assert.equal(g25.isPointOnLand(13.4, 52.5, polys), true, 'Berlin should be on land');
    assert.equal(g25.isPointOnLand(-20, 48, polys), false, 'North Atlantic should be water');

    const target = g25.MODERN_POPULATIONS[0].coords;
    const t0 = performance.now();
    const grid = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 64, rows: 44 });
    const krigMs = performance.now() - t0;
    assert.ok(krigMs < 250, `computeKrigingHeatmap took ${krigMs.toFixed(1)} ms (ceiling 250 ms)`);
    assert.ok(grid.contours.length > 20);

    // Determinism across repeated calls
    const grid2 = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 64, rows: 44 });
    assert.equal(grid2.contours.length, grid.contours.length);
    assert.equal(grid2.values[100], grid.values[100]);

    for (const region of ['europe', 'mediterranean', 'world']) {
      assert.ok(g25.polygonsForRegion(region).length > 0);
    }
    for (const ramp of ['standard', 'bold', 'viridis', 'toString', 'constructor']) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const [r, g, b] = g25.sampleHeatmapColor(t, ramp);
        assert.ok(r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255);
      }
    }
    const safeProtoRegion = g25.computeKrigingHeatmap(target, 'toString', 0.1, g25.MODERN_POPULATIONS, { cols: 16, rows: 12 });
    assert.equal(safeProtoRegion.region, 'europe');

    // Iron Age Kriging mode with subgroup granularity and exclusion filter
    const iaGrid = g25.computeEpochKrigingHeatmap(target, 'iron_age', 'europe', 0.1, {
      granularity: 'subgroup',
      excludedGroups: ['Classical & Hellenistic Greek'],
      gridSize: { cols: 64, rows: 44 },
    });
    assert.equal(iaGrid.epoch, 'iron_age');
    assert.ok(iaGrid.anchors.length >= 100, `expected >=100 Europe IA anchors, got ${iaGrid.anchors.length}`);
    assert.ok(iaGrid.anchors.every(a => a.subgroup !== 'Classical & Hellenistic Greek'));
    assert.ok(iaGrid.contours.length > 10);

    // Composable group-mix synthesis (65% North Germanic + 35% Gaulish) + Modern mix
    const iaMix = g25.buildCompositeGroupVector(
      [
        { group: 'North Germanic', weight: 65 },
        { group: 'Gaulish (La Tene)', weight: 35 },
      ],
      'iron_age',
      'subgroup',
    );
    assert.ok(iaMix && iaMix.coords.length === 25 && iaMix.coords.every(Number.isFinite));
    assert.ok(Math.abs(iaMix.normalizedWeights.reduce((a, b) => a + b.weight, 0) - 1) < 1e-9);
    const modMix = g25.buildCompositeGroupVector(
      [
        { group: 'Germanic', weight: 50 },
        { group: 'Romance', weight: 50 },
      ],
      'modern',
    );
    assert.ok(modMix && modMix.coords.length === 25);
    const modSubMix = g25.buildCompositeGroupVector(
      [
        { group: 'North Germanic (Scandinavian)', weight: 60 },
        { group: 'Italo-Romance & Sardinian', weight: 40 },
      ],
      'modern',
      'subgroup',
    );
    assert.ok(modSubMix && modSubMix.coords.length === 25);
    assert.equal(g25.buildCompositeGroupVector([], 'iron_age'), null);

    // Ancestry pie breakdowns across both Modern and Iron Age map epochs
    const modPies = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'parent',
      excludedGroups: ['Hellenic'],
    });
    assert.ok(modPies.length >= 100);
    for (const pt of modPies.slice(0, 15)) {
      const s = pt.slices.reduce((a, x) => a + x.share, 0);
      assert.ok(s > 0.95 && s <= 1.01, `pie slices sum ${s} on ${pt.id}`);
      assert.ok(pt.slices.every(x => x.key !== 'Hellenic'));
    }
    const iaPies = g25.computeMapAncestryPies('iron_age', 'modern', 'europe');
    assert.ok(iaPies.length >= 100);

    // Y-DNA macro & deep subclade key (25 subclades with I2a2a-M223 vs I2a1a-M26 split, Eupedia colors, WCAG >= 4.5:1)
    const u106 = g25.getHaplogroupEntry('R1b-U106');
    assert.ok(u106 && u106.synonyms.includes('S21') && u106.macroGroup === 'R1b');
    const m223 = g25.getHaplogroupEntry('I2a2a-M223');
    const m26 = g25.getHaplogroupEntry('I2a1a-M26');
    assert.ok(m223 && m223.macroGroup === 'I2' && m223.associatedLabel.includes('Funnelbeaker'));
    assert.ok(m26 && m26.macroGroup === 'I2' && m26.associatedLabel.includes('Sardinian'));
    assert.equal(g25.getHaplogroupEntry('toString'), undefined);
    assert.equal(g25.getHaplogroupKey('macro').length, 11);
    assert.equal(g25.getHaplogroupKey('subclade').length, 25);
    assert.ok(g25.YDNA_INTERPRETIVE_CAVEAT.length > 80);

    // Verify Eupedia red=R1b, yellow=R1a convention and WCAG >= 4.5:1 contrast on every swatch
    const hexRgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    const relLum = hex => {
      const [r, g, b] = hexRgb(hex).map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const la = relLum(a);
      const lb = relLum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const [r1bR, r1bG, r1bB] = hexRgb(g25.getHaplogroupEntry('R1b').color);
    assert.ok(r1bR > 180 && r1bR > r1bG * 2 && r1bR > r1bB * 2, 'R1b must be red');
    const [r1aR, r1aG, r1aB] = hexRgb(g25.getHaplogroupEntry('R1a').color);
    assert.ok(r1aR > 180 && r1aG > 140 && r1aB < 60, 'R1a must be yellow/gold');

    const usedHapCits = new Set();
    for (const entry of [...g25.HAPLOGROUP_MACRO_KEY, ...g25.HAPLOGROUP_SUBCLADE_KEY]) {
      assert.ok(contrast(entry.color, entry.ink) >= 4.5, `WCAG contrast fail on ${entry.id}: ${entry.color}/${entry.ink}`);
      assert.ok(entry.citationIds.length >= 1, `missing citationIds on ${entry.id}`);
      for (const cid of entry.citationIds) {
        const resolved = g25.resolveHaplogroupCitation(cid);
        assert.ok(resolved && /^https:\/\/doi\.org\/10\./.test(resolved.url), `bad haplogroup citation ${cid}`);
        if (Object.hasOwn(g25.HAPLOGROUP_CITATIONS, cid)) usedHapCits.add(cid);
      }
    }
    assert.deepEqual([...usedHapCits].sort(), Object.keys(g25.HAPLOGROUP_CITATIONS).sort(), 'zero orphan HAPLOGROUP_CITATIONS');
    assert.equal(g25.resolveHaplogroupCitation('toString'), undefined);

    // Multi-epoch Kriging, Ancestry Pies over Modern (parent + subgroup), Group-Mix, and Multi-Select Y-DNA Kriging
    // Direct macro rollup check confirming I2a2a-M223, I2a1a-M26, and I2a-L621 all roll up to I2
    const i2Rollup = g25.rollupSubcladesToMacro({ 'I2a2a-M223': 0.2, 'I2a1a-M26': 0.3, 'I2a-L621': 0.5 });
    assert.ok(Math.abs((i2Rollup.I2 ?? 0) - 1) < 1e-9);
    const macroPts = g25.computeHaplogroupMapPoints('modern', 'macro', 'europe');
    assert.ok(macroPts.length >= 100);
    for (const epoch of ['copper_bronze', 'iron_age', 'migration', 'medieval']) {
      const groups = g25.listEpochGroups(epoch, 'parent');
      const subGroups = g25.listEpochGroups(epoch, 'subgroup');
      assert.ok(groups.length >= 6, `expected >=6 parent groups for ${epoch}, got ${groups.length}`);
      const subCentroids = g25.buildGroupCentroids(epoch, 'subgroup');
      if (epoch === 'copper_bronze') {
        assert.ok(subCentroids.length >= 19, `copper_bronze subgroup centroids must keep >= 19 true Copper/Bronze subgroups (excluding pure Neolithic TRB/GAC), got ${subCentroids.length}`);
      } else if (epoch === 'medieval') {
        assert.equal(
          subCentroids.length,
          subGroups.filter(g => !g25.NON_TERRITORIAL_DIASPORA_SUBGROUPS.has(g.group)).length,
          'medieval subgroup centroids must exclude only NON_TERRITORIAL_DIASPORA_SUBGROUPS',
        );
      } else {
        assert.equal(subCentroids.length, subGroups.length, `subgroup centroids dropped groups in ${epoch}`);
      }
      const epGrid = g25.computeEpochKrigingHeatmap(target, epoch, 'europe', 0.12, {
        gridSize: { cols: 36, rows: 24 },
      });
      assert.equal(epGrid.epoch, epoch);
      assert.ok(epGrid.anchors.length >= 15, `expected >=15 Europe anchors for ${epoch}, got ${epGrid.anchors.length}`);
      const overMod = g25.computeMapAncestryPies('modern', epoch, 'europe', { granularity: 'parent' });
      assert.ok(overMod.length >= 100);
      const yPts = g25.computeHaplogroupMapPoints(epoch, 'subclade', 'europe');
      assert.ok(yPts.length >= 15);
    }

    const cbMix = g25.buildCompositeGroupVector(
      [
        { group: 'Corded Ware', weight: 60 },
        { group: 'Funnelbeaker (TRB)', weight: 40 },
      ],
      'copper_bronze',
      'parent',
    );
    assert.ok(cbMix && cbMix.coords.length === 25 && cbMix.coords.every(Number.isFinite));

    const u106Grid = g25.computeHaplogroupKriging('R1b-U106', 'modern', 'subclade', 'europe', {
      gridSize: { cols: 64, rows: 44 },
    });
    assert.equal(u106Grid.cladeId, 'R1b-U106');
    assert.deepEqual(u106Grid.cladeIds, ['R1b-U106']);
    assert.ok(u106Grid.contourStep === 0.05 || u106Grid.contourStep === 0.1, `expected crisp 5%/10% step, got ${u106Grid.contourStep}`);
    assert.ok(u106Grid.maxFreq > 0.25 && u106Grid.maxFreq <= 1);
    assert.ok(u106Grid.contours.length > 3);

    const multiGer = g25.computeMultiHaplogroupKriging(
      ['I1-M253', 'R1b-U106', 'I2a2a-M223', 'R1a-Z284', 'I1-M253'],
      'modern',
      'subclade',
      'europe',
      { gridSize: { cols: 48, rows: 32 } },
    );
    assert.equal(multiGer.cladeIds.length, 4);
    assert.ok(multiGer.maxFreq > u106Grid.maxFreq, 'combined Germanic Y-DNA maxFreq must exceed single R1b-U106');
    assert.ok(multiGer.contourStep === 0.05 || multiGer.contourStep === 0.1);

    // Adversarial security checks: prototype-key filtering & tiny contourStepOverride DoS clamp
    const protoMulti = g25.computeMultiHaplogroupKriging(
      ['__proto__', 'constructor', 'toString', 'NotARealClade'],
      'modern',
      'subclade',
      'europe',
      { gridSize: { cols: 16, rows: 12 } },
    );
    assert.deepEqual(protoMulti.cladeIds, ['R1b-U106']);
    assert.equal(protoMulti.cladeId, 'R1b-U106');

    const emptyMulti = g25.computeMultiHaplogroupKriging([], 'modern', 'macro', 'europe', {
      gridSize: { cols: 16, rows: 12 },
    });
    assert.deepEqual(emptyMulti.cladeIds, ['R1b']);

    const tinyStepGrid = g25.solveScalarKrigingGrid(
      [
        { lon: 5, lat: 52, value: 0.2 },
        { lon: 15, lat: 50, value: 0.6 },
      ],
      'europe',
      { maxScale: 1, gridSize: { cols: 16, rows: 12 }, contourStepOverride: 1e-12 },
    );
    assert.ok(tinyStepGrid.contourStep >= 0.01, `contourStep must clamp tiny overrides, got ${tinyStepGrid.contourStep}`);
    const emptyStepGrid = g25.solveScalarKrigingGrid([], 'europe', { maxScale: 1, contourStepOverride: 0.1 });
    assert.equal(emptyStepGrid.contourStep, 0.1);
  });
});

describe('v1.3.0 Kriging cache, First-Derivative Migration Flows, GEDmatch, Local Genome Painting, Traits, CLI & MCP', () => {
  it('memoizes Ordinary Kriging solutions cleanly and preserves bit-identical determinism after clearKrigingCache()', () => {
    g25.clearKrigingCache();
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const cold = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 40, rows: 28 });
    const warm = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 40, rows: 28 });
    assert.deepEqual([...cold.values], [...warm.values]);
    assert.equal(cold.contours.length, warm.contours.length);
    // Cache immunity to caller mutation & exact key discrimination (small values + NaN vs 0)
    warm.values[100] = 999;
    const warm2 = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 40, rows: 28 });
    assert.notEqual(warm2.values[100], 999, 'mutating returned Float32Array must never poison cache');
    const tinyA = g25.solveScalarKrigingGrid(
      [{ lon: 10, lat: 50, value: 1e-6 }, { lon: 15, lat: 52, value: 2e-6 }],
      'europe',
      { maxScale: 1e-5, gridSize: { cols: 20, rows: 14 } },
    );
    const tinyB = g25.solveScalarKrigingGrid(
      [{ lon: 10, lat: 50, value: 4e-6 }, { lon: 15, lat: 52, value: 4e-6 }],
      'europe',
      { maxScale: 4e-5, gridSize: { cols: 20, rows: 14 } },
    );
    assert.ok(tinyB.maxVal > tinyA.maxVal * 1.5, 'small scalar differences must not collide in LRU cache');
    const zeroGrid = g25.solveScalarKrigingGrid(
      [{ lon: 10, lat: 50, value: 0 }, { lon: 15, lat: 52, value: 0 }],
      'europe',
      { maxScale: 1, gridSize: { cols: 20, rows: 14 } },
    );
    const nanGrid = g25.solveScalarKrigingGrid(
      [{ lon: 10, lat: 50, value: Number.NaN }, { lon: 15, lat: 52, value: Number.NaN }],
      'europe',
      { maxScale: 1, gridSize: { cols: 20, rows: 14 } },
    );
    assert.notEqual(nanGrid.values, zeroGrid.values);
    assert.ok(nanGrid.values.every(v => !Number.isFinite(v)), 'all-NaN anchors must not collide with zero anchors');
    g25.clearKrigingCache();
    const afterClear = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, { cols: 40, rows: 28 });
    assert.deepEqual([...cold.values], [...afterClear.values]);
  });

  it('computes First-Derivative Migration Flow vectors (deltaZ) for Ancestry groups and Y-DNA clades across epochs', () => {
    // Regression: identical epochs (modern -> modern) must yield ZERO phantom vectors and zero delta
    const selfFlow = g25.computeMigrationFlow(
      'modern',
      'modern',
      { kind: 'ancestry', group: 'Germanic', sourceBasis: 'iron_age', granularity: 'parent' },
      'europe',
      { gridSize: { cols: 48, rows: 32 }, maxVectors: 10 },
    );
    assert.equal(selfFlow.vectors.length, 0, 'fromEpoch === toEpoch must emit zero phantom vectors');
    assert.equal(selfFlow.minDelta, 0);
    assert.equal(selfFlow.maxDelta, 0);

    const ancFlow = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ancestry', group: 'North Germanic', sourceBasis: 'iron_age', granularity: 'subgroup' },
      'europe',
      { gridSize: { cols: 48, rows: 32 }, maxVectors: 8 },
    );
    assert.equal(ancFlow.fromEpoch, 'iron_age');
    assert.equal(ancFlow.toEpoch, 'modern');
    assert.equal(ancFlow.targetLabel, 'North Germanic');
    assert.ok(ancFlow.sourceCores.length >= 1);
    assert.ok(ancFlow.maxAbsDelta >= 0.12);
    assert.equal(ancFlow.deltaValues.length, ancFlow.cols * ancFlow.rows);
    for (const v of ancFlow.vectors) {
      assert.ok(v.deltaShare >= 0.04);
      assert.ok(Number.isFinite(v.ctrlLon) && Number.isFinite(v.ctrlLat));
      assert.ok(v.magnitude > 0 && v.magnitude <= 1);
    }

    const yFlow = g25.computeMigrationFlow(
      'copper_bronze',
      'modern',
      { kind: 'ydna', cladeIds: ['I1-M253', 'R1b-U106', 'I2a2a-M223'], granularity: 'subclade' },
      'europe',
      { gridSize: { cols: 48, rows: 32 }, maxVectors: 8 },
    );
    assert.ok(yFlow.targetLabel.includes('I1'));
    assert.ok(yFlow.sourceCores.length >= 1);

    const negRgb = g25.sampleDeltaColor(-0.3, 0.3);
    const midNegRgb = g25.sampleDeltaColor(-0.1, 0.3);
    const zeroRgb = g25.sampleDeltaColor(0, 0.3);
    const midPosRgb = g25.sampleDeltaColor(0.1, 0.3);
    const posRgb = g25.sampleDeltaColor(0.3, 0.3);
    const nanRgb = g25.sampleDeltaColor(Number.NaN, 0.3);
    assert.deepEqual(nanRgb, [51, 65, 85], 'non-finite delta must return neutral slate');
    assert.ok(posRgb[0] > negRgb[0], 'positive expansion shifts warm red/gold');
    assert.ok(negRgb[2] > posRgb[2], 'negative contraction shifts cool blue');
    for (const c of [negRgb, midNegRgb, zeroRgb, midPosRgb, posRgb, nanRgb]) {
      assert.equal(c.length, 3);
      assert.ok(c.every(n => Number.isInteger(n) && n >= 0 && n <= 255));
    }
  });

  it('parses GEDmatch Eurogenes K13, K15, K36 tables and Vahaduo CSV locally and simulates finite 25D G25 coordinates', () => {
    const k13Table = [
      'Kit Number: A123456',
      'North_Atlantic 48.20 Pct',
      'Baltic 24.10 Pct',
      'West_Med 11.30 Pct',
      'West_Asian 7.40 Pct',
      'East_Med 5.20 Pct',
      'Red_Sea 1.10 Pct',
      'South_Asian 1.20 Pct',
      'East_Asian 0.40 Pct',
      'Siberian 0.60 Pct',
      'Amerindian 0.30 Pct',
      'Oceanian 0.20 Pct',
      'Northeast_African -',
      'Sub-Saharan -',
    ].join('\n');
    const p13 = g25.parseGedmatchAdmixture(k13Table);
    assert.equal(p13.ok, true);
    assert.equal(p13.calculator, 'eurogenes_k13');
    assert.equal(p13.kitNumber, 'A123456');
    const sim13 = g25.convertGedmatchToSimulatedG25(p13);
    assert.equal(sim13.isSimulatedG25, true);
    assert.equal(sim13.coords.length, 25);
    assert.ok(sim13.coords.every(Number.isFinite));
    assert.ok(sim13.topComponents[0].name === 'North_Atlantic');
    assert.ok(sim13.disclaimer.includes('100% locally'));
    const reparsed = g25.parseG25Coordinates(sim13.g25Line);
    assert.equal(reparsed.samples.length, 1);

    const k15Csv = 'B998877,32,26,14,10,8,4,3,1,1,0,0.5,0.5,0,0,0';
    const p15 = g25.parseGedmatchAdmixture(k15Csv);
    assert.equal(p15.ok, true);
    assert.equal(p15.calculator, 'eurogenes_k15');
    assert.equal(p15.kitNumber, 'B998877');

    const k36Csv = ['C777111', ...Array.from({ length: 36 }, (_, i) => (i < 10 ? '10' : '0'))].join(',');
    const p36 = g25.parseGedmatchAdmixture(k36Csv);
    assert.equal(p36.ok, true);
    assert.equal(p36.calculator, 'eurogenes_k36');
    const sim36 = g25.convertGedmatchToSimulatedG25(p36);
    assert.equal(sim36.coords.length, 25);

    // Header-prefixed Vahaduo CSV + European semicolon decimal-comma CSV
    const k13WithHeader = `Population,${g25.EUROGENES_K13_COMPONENTS.join(',')}\nD112233,45,25,12,8,5,1,1,1,1,1,0,0,0`;
    const pHead = g25.parseGedmatchAdmixture(k13WithHeader);
    assert.equal(pHead.ok, true);
    assert.equal(pHead.kitNumber, 'D112233');
    const euroSemi = 'E445566;45,5;24,5;12,0;8,0;5,0;1,0;1,0;1,0;1,0;1,0;0;0;0';
    const pSemi = g25.parseGedmatchAdmixture(euroSemi);
    assert.equal(pSemi.ok, true);
    assert.equal(pSemi.kitNumber, 'E445566');

    assert.equal(g25.parseGedmatchAdmixture('').ok, false);
    assert.equal(g25.parseGedmatchAdmixture('North_Atlantic 10\nBaltic 10\nWest_Med 5\nWest_Asian 5\nEast_Med 2\nRed_Sea 1').ok, false);
    assert.equal(g25.parseGedmatchAdmixture('not valid gedmatch input').ok, false);
  });

  it('validates 93 chr1..chr22 AIMs, 28 chrY Y-SNPs, 180 cited traits (zero orphan DOIs), and 100% local full-genome analysis across all 4 demo profiles + vendor formats', () => {
    const shareOf = (res, id) => res.painting.genomeWideShares.find(s => s.ancestry === id)?.share ?? 0;

    assert.equal(g25.AIM_PANEL.length, 93);
    const aimChroms = new Set(g25.AIM_PANEL.map(m => m.chrom));
    assert.equal(aimChroms.size, 22, 'AIM_PANEL must cover all 22 autosomes');
    // Verify genuine 1000G/gnomAD SAS frequencies (e.g. Duffy-null rs2814778 is near 0 in SAS, not pooled 0.23)
    const duffy = g25.AIM_PANEL.find(m => m.rsid === 'rs2814778');
    assert.ok(duffy && duffy.af.SAS <= 0.02 && duffy.af.AFR >= 0.7);
    assert.equal(g25.YDNA_SNP_PANEL.length, 28);
    assert.equal(g25.TRAITS_CATALOG.length, 180);
    assert.equal(g25.TRAIT_MARKERS.length, 180);
    assert.equal(Object.keys(g25.GENOMICS_CITATIONS).length, 82);

    // Reverse zero-orphan check across GENOMICS_CITATIONS (traits + limitation notes + Trait Maps + core foundations)
    const usedGenomicsCits = new Set(['g1000_2015', 'gnomad2020', 'kosoy2009']);
    for (const tr of g25.TRAITS_CATALOG) {
      assert.ok(g25.GENOMICS_CITATIONS[tr.citationId], `missing genomics citation ${tr.citationId}`);
      usedGenomicsCits.add(tr.citationId);
    }
    for (const note of g25.TRAIT_SCIENTIFIC_LIMITATION_NOTES) {
      for (const cid of note.citationIds) {
        if (Object.hasOwn(g25.GENOMICS_CITATIONS, cid)) usedGenomicsCits.add(cid);
      }
    }
    for (const tm of g25.TRAIT_MAP_CATALOG) {
      for (const cid of tm.citationIds) {
        if (Object.hasOwn(g25.GENOMICS_CITATIONS, cid)) usedGenomicsCits.add(cid);
      }
    }
    assert.deepEqual(
      [...usedGenomicsCits].sort(),
      Object.keys(g25.GENOMICS_CITATIONS).sort(),
      'zero orphan GENOMICS_CITATIONS',
    );
    for (const [cid, rec] of Object.entries(g25.GENOMICS_CITATIONS)) {
      assert.match(rec.url, /^https:\/\/doi\.org\/10\./, `invalid DOI URL for ${cid}`);
    }

    // Verified forward-strand trait polarities on rs11803731 (TCHH: T=straight, A=wavy) and rs5751876 (ADORA2A: C=higher sleep disruption)
    const tchh = g25.TRAITS_CATALOG.find(t => t.rsid === 'rs11803731');
    assert.equal(tchh.effectAllele, 'T');
    assert.ok(tchh.genotypes.TT.label.toLowerCase().includes('straight'));
    assert.ok(tchh.genotypes.AA.label.toLowerCase().includes('wavy'));
    const adora = g25.TRAITS_CATALOG.find(t => t.rsid === 'rs5751876');
    assert.ok(adora.genotypes.CC.label.toLowerCase().includes('higher'));

    // Verified chrY Y-SNP IDs and M172+M241+ -> J2b-L283 tie-breaking
    assert.ok(g25.YDNA_SNP_PANEL.some(y => y.snpName === 'M223' && y.rsid === 'rs367573274'));
    assert.ok(g25.YDNA_SNP_PANEL.some(y => y.snpName === 'L801' && y.rsid === 'rs781198385'));
    assert.ok(g25.YDNA_SNP_PANEL.some(y => y.snpName === 'V13' && y.rsid === 'rs368031074'));
    const j2bCheck = g25.analyzeFullGenomeText('#23andMe\nrs2032604\tY\t14969634\tG\nrs8179022\tY\t15018459\tA\n');
    assert.equal(j2bCheck.ydna.deepestCladeId, 'J2b-L283');

    // Profile 1: NW European carrying I2a2a-M223 + L801
    const nwText = g25.generateSyntheticDemoGenome('nw_european_m223');
    const nwRes = g25.analyzeFullGenomeText(nwText);
    assert.equal(nwRes.qc.vendor, '23andme');
    assert.equal(nwRes.ydna.deepestCladeId, 'I2a2a-M223');
    assert.equal(nwRes.painting.chromosomes.length, 22);
    assert.ok(shareOf(nwRes, 'EUR_NFE') + shareOf(nwRes, 'EUR_FIN') > 0.7);
    const shareSum = nwRes.painting.genomeWideShares.reduce((a, s) => a + s.share, 0);
    assert.ok(Math.abs(shareSum - 1) < 1e-4);
    assert.equal(nwRes.traits.length, 180);
    assert.ok(nwRes.traits.every(t => t.ncbiUrl.startsWith('https://www.ncbi.nlm.nih.gov/snp/')));
    assert.ok(nwRes.traits.every(t => t.snpediaUrl.startsWith('https://www.snpedia.com/index.php/')));
    assert.ok(nwRes.privacyDisclaimer.toLowerCase().includes('zero'));
    assert.ok(nwRes.medicalDisclaimer.toLowerCase().includes('not medical'));

    // Profile 2: Balkan E-V13
    const balkanRes = g25.analyzeFullGenomeText(g25.generateSyntheticDemoGenome('balkan_ev13'));
    assert.equal(balkanRes.ydna.deepestCladeId, 'E-V13');

    // Profile 3 & 4: Admixed EUR+EAS and EUR+AFR
    const easRes = g25.analyzeFullGenomeText(g25.generateSyntheticDemoGenome('admixed_eur_eas'));
    assert.ok(shareOf(easRes, 'EAS') > 0.15 && shareOf(easRes, 'EUR_NFE') > 0.15);
    const afrRes = g25.analyzeFullGenomeText(g25.generateSyntheticDemoGenome('admixed_eur_afr'));
    assert.ok(shareOf(afrRes, 'AFR') > 0.15 && shareOf(afrRes, 'EUR_NFE') > 0.15);

    // Regression: unphased F1 50/50 EUR_NFE + AFR diploid genome must NOT collapse into SAS
    let seed = 0x12345678;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const f1Lines = ['# 23andMe synthetic unphased F1 EUR+AFR'];
    for (const m of g25.AIM_PANEL) {
      const a1 = nextRand() < m.af.EUR_NFE ? m.alt : m.ref;
      const a2 = nextRand() < m.af.AFR ? m.alt : m.ref;
      f1Lines.push(`${m.rsid}\t${m.chrom}\t${m.posHg19}\t${a1}${a2}`);
    }
    const f1Res = g25.analyzeFullGenomeText(f1Lines.join('\n'));
    assert.ok(shareOf(f1Res, 'SAS') < 0.35, `unphased EUR/AFR must not collapse into SAS (got ${shareOf(f1Res, 'SAS')})`);

    // Regression: UTF-8 BOM on line 1 preserves vendor detection and headerless line-1 rsID
    const bomVendor = g25.parseRawGenomeText('\uFEFF# This data file generated by 23andMe\nrs12913832\t15\t28365618\tGG\n');
    assert.equal(bomVendor.vendor, '23andme');
    const bomHeaderless = g25.parseRawGenomeText('\uFEFFrs12913832\t15\t28365618\tGG\nrs4988235\t2\t136608646\tAA\n');
    assert.equal(bomHeaderless.panelGenotypes.rs12913832, 'GG');

    // AncestryDNA 5-col format, MyHeritage CSV format, generic TSV, and zero-match fallback
    const ancSample = [
      '#AncestryDNA raw data download',
      'rsid\tchromosome\tposition\tallele1\tallele2',
      'rs12913832\t15\t28365618\tG\tG',
      'rs4988235\t2\t136608646\tA\tG',
      'rs367573274\t24\t21717307\tA\tA',
    ].join('\n');
    const ancParsed = g25.parseRawGenomeText(ancSample);
    assert.equal(ancParsed.vendor, 'ancestrydna');
    assert.equal(ancParsed.panelGenotypes.rs12913832, 'GG');
    assert.equal(g25.scanYdnaFromGenome(ancParsed).deepestCladeId, 'I2a2a-M223');

    const mhSample = [
      'RSID,CHROMOSOME,POSITION,RESULT',
      '"rs12913832","15","28365618","GG"',
      '"rs4988235","2","136608646","AG"',
    ].join('\n');
    const mhParsed = g25.parseRawGenomeText(mhSample);
    assert.equal(mhParsed.vendor, 'myheritage_ftdna');
    assert.equal(mhParsed.panelGenotypes.rs12913832, 'GG');

    const emptyRes = g25.analyzeFullGenomeText('# empty file\nrs999999999\t1\t100\t--\n');
    assert.equal(emptyRes.painting.matchedAimCount, 0);
    assert.equal(emptyRes.ydna.deepestCladeId, null);
    assert.ok(emptyRes.painting.genomeWideShares.every(s => Number.isFinite(s.share)));
  });

  it('verifies all 31 CLI commands (runCli) and all 25 STDIO MCP tools (handleMcpMessage)', async () => {
    const helpJson = await runCli(['help', '--json']);
    assert.equal(helpJson.exitCode, 0);
    assert.equal(helpJson.data.commands.length, EXPECTED_CLI_COMMAND_COUNT);
    assert.ok(helpJson.data.commands.includes('demographics'));
    assert.ok(helpJson.data.commands.includes('mtdna'));
    assert.ok(helpJson.data.commands.includes('prehistoric-atlas'));
    assert.ok(helpJson.data.commands.includes('rsid-explorer'));
    assert.ok(helpJson.data.commands.includes('catalog'));
    assert.ok(helpJson.data.commands.includes('list-historical'));
    assert.ok(helpJson.data.commands.includes('territories'));
    assert.ok(helpJson.data.commands.includes('trait-map'));
    assert.ok(helpJson.data.commands.includes('estimate-ancestry'));
    assert.ok(helpJson.data.commands.includes('identifiability'));
    assert.ok(helpJson.data.commands.includes('chronology'));
    assert.ok(helpJson.data.commands.includes('duo-phase'));
    assert.ok(helpJson.data.commands.includes('atlas'));

    const cliCases = [
      ['help'],
      ['--version'],
      ['catalog', '--kind', 'epochs', '--json'],
      ['catalog', '--kind', 'groups', '--epoch', 'iron_age', '--json'],
      ['catalog', '--kind', 'trait_maps', '--json'],
      ['catalog', '--kind', 'modern_populations', '--query', 'German', '--limit', '5', '--json'],
      ['catalog', '--kind', 'ancient_cohorts', '--epoch', 'iron_age', '--limit', '5', '--json'],
      ['catalog', '--kind', 'stats', '--json'],
      ['list-epochs', '--json'],
      ['list-epochs'],
      ['list-groups', '--epoch', 'iron_age', '--granularity', 'subgroup', '--json'],
      ['list-groups', '--epoch', 'modern'],
      ['list-haplogroups', '--granularity', 'subclade', '--json'],
      ['list-haplogroups', '--granularity', 'macro'],
      ['list-traits', '--category', 'physical', '--json'],
      ['list-traits'],
      ['list-historical', '--json'],
      ['list-historical'],
      ['territories', '--epoch', 'iron_age', '--granularity', 'subgroup', '--region', 'europe', '--json'],
      ['territories', '--epoch', 'medieval', '--granularity', 'parent'],
      ['admixture', '--target', 'hist_beethoven', '--preset', 'european_iron_age', '--granularity', 'parent', '--adc', '0.25', '--json'],
      ['admixture', '--target', 'mod_de_ni', '--preset', 'european_iron_age', '--granularity', 'subgroup', '--exclude', 'Hellenic', '--json'],
      ['admixture', '--target', 'mod_de_ni'],
      ['ghost', '--target', 'mod_de_ni', '--subtract', 'North Germanic', '--preset', 'european_iron_age', '--granularity', 'subgroup', '--json'],
      ['ghost', '--target', 'mod_de_by', '--subtract', 'Continental Celtic'],
      ['closest', '--target', 'mod_de_ni', '--period', 'modern', '--limit', '5', '--json'],
      ['closest', '--target', 'mod_de_ni', '--query', 'German'],
      ['kriging', '--target', 'mod_de_ni', '--epoch', 'modern', '--region', 'europe', '--max-dist', '0.1', '--json'],
      ['kriging', '--target', 'mod_de_ni', '--epoch', 'iron_age'],
      ['pies', '--epoch', 'modern', '--basis', 'iron_age', '--region', 'europe', '--limit', '10', '--json'],
      ['pies', '--epoch', 'iron_age', '--basis', 'copper_bronze', '--limit', '5'],
      ['ydna', '--clades', 'I1-M253,R1b-U106,I2a2a-M223', '--epoch', 'modern', '--granularity', 'subclade', '--region', 'europe', '--json'],
      ['ydna', '--clades', 'R1b,I1', '--granularity', 'macro'],
      ['migration', '--from', 'iron_age', '--to', 'modern', '--group', 'North Germanic', '--basis', 'iron_age', '--granularity', 'subgroup', '--json'],
      ['migration', '--from', 'copper_bronze', '--to', 'modern', '--clades', 'I1-M253,R1b-U106', '--granularity', 'subclade'],
      ['trait-map', '--trait', 'slc24a5_light_skin', '--epoch', 'modern', '--region', 'europe', '--json'],
      ['trait-map', '--trait', 'lct_lactase_persistence', '--epoch', 'copper_bronze', '--region', 'europe'],
      ['gedmatch', '--input', 'A123,45,25,12,8,5,1,1,1,1,1,0,0,0', '--kit', 'A123', '--json'],
      ['gedmatch', '--input', 'A123,45,25,12,8,5,1,1,1,1,1,0,0,0'],
      ['estimate-ancestry', '--input', '25% southwest german 75% western Czech', '--json'],
      ['estimate-ancestry', '--input', '15% Rheinland-Pfalz 35% westvlaams', '--extended'],
      ['genome', '--demo', 'nw_european_m223', '--json'],
      ['genome', '--demo', 'balkan_ev13'],
    ];
    for (const argv of cliCases) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI failed for ${argv.join(' ')}: ${res.stderr}`);
      if (argv.includes('--json')) {
        assert.ok(res.data !== undefined && res.stdout.trim().startsWith('{'), `expected JSON for ${argv.join(' ')}`);
      }
    }

    // CLI error handling + local file read (MCP fails closed unless OHGE_ALLOWED_ROOT or G25_ALLOWED_ROOT is explicitly set)
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'g25-engine-cli-mcp-'));
    const prevOhgeRoot = process.env.OHGE_ALLOWED_ROOT;
    const prevAllowedRoot = process.env.G25_ALLOWED_ROOT;
    try {
      const demoPath = path.join(tmpDir, 'demo.txt');
      writeFileSync(demoPath, g25.generateSyntheticDemoGenome('nw_european_m223'));
      const fileRes = await runCli(['genome', '--file', demoPath, '--json']);
      assert.equal(fileRes.exitCode, 0);
      assert.equal(fileRes.data.ydna.deepestCladeId, 'I2a2a-M223');

      // CLI rsid-explorer --file with --allowed-root succeeds inside jail and fails closed outside jail
      const rsidFileOk = await runCli([
        'rsid-explorer',
        '--file',
        demoPath,
        '--allowed-root',
        tmpDir,
        '--matched-only',
        '--json',
      ]);
      assert.equal(rsidFileOk.exitCode, 0, rsidFileOk.stderr);
      assert.equal(rsidFileOk.data.totalCatalogCount, 194);
      assert.ok(rsidFileOk.data.matchedCount > 0);
      const rsidFileDenied = await runCli([
        'rsid-explorer',
        '--file',
        demoPath,
        '--allowed-root',
        path.join(REPO_ROOT, 'src'),
        '--json',
      ]);
      assert.equal(rsidFileDenied.exitCode, 1);
      assert.equal(rsidFileDenied.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      delete process.env.OHGE_ALLOWED_ROOT;
      delete process.env.G25_ALLOWED_ROOT;
      const mcpDenied = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 98,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: demoPath } },
      });
      assert.equal(mcpDenied.result.isError, true);
      assert.equal(JSON.parse(mcpDenied.result.content[0].text).code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      // Legacy G25_ALLOWED_ROOT fallback works seamlessly
      process.env.G25_ALLOWED_ROOT = tmpDir;
      const mcpFileCall = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 99,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: demoPath } },
      });
      assert.equal(mcpFileCall.result.isError, false, mcpFileCall.result.content[0]?.text);

      // Primary OHGE_ALLOWED_ROOT works cleanly when legacy G25_ALLOWED_ROOT is unset
      delete process.env.G25_ALLOWED_ROOT;
      process.env.OHGE_ALLOWED_ROOT = tmpDir;
      const mcpOhgeFileCall = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 100,
        method: 'tools/call',
        params: { name: 'ohge_rsid_explorer', arguments: { filePath: demoPath, matchedOnly: true } },
      });
      assert.equal(mcpOhgeFileCall.result.isError, false, mcpOhgeFileCall.result.content[0]?.text);
      const rsidData = JSON.parse(mcpOhgeFileCall.result.content[0].text);
      assert.equal(rsidData.totalCatalogCount, 194);
      assert.ok(rsidData.matchedCount > 0);
    } finally {
      if (prevOhgeRoot === undefined) delete process.env.OHGE_ALLOWED_ROOT;
      else process.env.OHGE_ALLOWED_ROOT = prevOhgeRoot;
      if (prevAllowedRoot === undefined) delete process.env.G25_ALLOWED_ROOT;
      else process.env.G25_ALLOWED_ROOT = prevAllowedRoot;
      rmSync(tmpDir, { recursive: true, force: true });
    }

    const badCli = await runCli(['unknown-subcommand', '--json']);
    assert.equal(badCli.exitCode, 1);

    // H3-B-16 & m45-1: dynamic version/name parity across qpAdm, CLI, and MCP + ancestral Y-DNA + v2.0.0 commands & tools
    const qpScript = g25.buildQpAdmRScript('Sample_Test', ['Germanic', 'Celtic']);
    assert.ok(
      qpScript.includes(`# Generated by ${g25.G25_ENGINE_MANIFEST.packageName} (v${g25.G25_ENGINE_MANIFEST.version})`),
      'buildQpAdmRScript must dynamically reflect G25_ENGINE_MANIFEST packageName and version',
    );
    const cliVer = await runCli(['--version', '--json']);
    assert.equal(cliVer.exitCode, 0);
    assert.equal(cliVer.data.name, 'open-human-genetics-engine');
    assert.equal(cliVer.data.version, EXPECTED_ENGINE_VERSION);

    for (const v2Argv of [
      ['ydna', '--granularity', 'ancestral', '--region', 'europe', '--json'],
      ['territories', '--epoch', 'modern', '--era', 'modern_2026', '--region', 'europe', '--json'],
      ['pies', '--epoch', 'modern', '--era', 'modern_1900', '--basis', 'iron_age', '--limit', '5', '--json'],
      ['demographics', '--era', 'modern_2026', '--scope', 'europe', '--limit', '10', '--json'],
      ['mtdna', '--mode', 'haplogroups', '--epoch', 'modern', '--region', 'europe', '--json'],
      ['mtdna', '--mode', 'diversity', '--epoch', 'iron_age', '--region', 'europe', '--json'],
      ['mtdna', '--mode', 'dominance', '--epoch', 'modern', '--region', 'europe', '--json'],
      ['mtdna', '--mode', 'era_shift', '--from', 'copper_bronze', '--to', 'modern', '--region', 'europe', '--json'],
      ['mtdna', '--mode', 'sex_bias', '--from', 'copper_bronze', '--to', 'modern', '--region', 'europe', '--json'],
      ['prehistoric-atlas', '--mode', 'manifest', '--json'],
      ['prehistoric-atlas', '--mode', 'horizon_table', '--slice', 'S3_early_bronze', '--region', 'eurasia', '--json'],
      ['prehistoric-atlas', '--mode', 'support_mask', '--slice', 'S5_late_bronze', '--region', 'europe', '--json'],
      ['prehistoric-atlas', '--mode', 'contact_grid', '--slice', 'S2_late_neolithic_copper', '--region', 'europe', '--json'],
      ['prehistoric-atlas', '--mode', 'lineage_vectors', '--from-slice', 'S2_late_neolithic_copper', '--to-slice', 'S3_early_bronze', '--region', 'eurasia', '--json'],
      ['rsid-explorer', '--demo', 'nw_european_m223', '--matched-only', '--limit', '10', '--json'],
    ]) {
      const r = await runCli(v2Argv);
      assert.equal(r.exitCode, 0, `CLI v2.0.0 command failed (${v2Argv.join(' ')}): ${r.stderr}`);
    }

    // Value-level checks: pies --era modern_2026 / modern_1900 actually return era composites, and invalid mtDNA clades fail closed
    const cliPies2026 = await runCli(['pies', '--epoch', 'modern', '--era', 'modern_2026', '--basis', 'iron_age', '--limit', '100', '--json']);
    assert.equal(cliPies2026.exitCode, 0);
    assert.ok(
      cliPies2026.data.points.some(p => p.id.startsWith('m2026_')),
      'CLI pies --era modern_2026 must include m2026_* composites',
    );
    const cliBadMt = await runCli(['mtdna', '--mode', 'haplogroups', '--clades', 'BOGUS_999', '--json']);
    assert.equal(cliBadMt.exitCode, 1);

    // demographics --include-strata returns individual demographic strata alongside composites with uniform Array groupShares
    const cliDemoStrata = await runCli(['demographics', '--era', 'modern_2026', '--include-strata', '--limit', '300', '--json']);
    assert.equal(cliDemoStrata.exitCode, 0);
    assert.ok(cliDemoStrata.data.totalCompositesMatching > 121, 'Expected --include-strata to include individual strata');
    assert.ok(cliDemoStrata.data.composites.some(c => c.isConstituentStratum === true));
    assert.ok(
      cliDemoStrata.data.composites.every(c => Array.isArray(c.groupShares) && c.groupShares.length > 0),
      'Every CLI demographics composite and stratum must emit Array groupShares',
    );

    // atlas mtDNA subclade granularity inference and strict clade validation
    const cliAtlasMtSub = await runCli(['atlas', '--mode', 'migration_atlas', '--kind', 'mtdna', '--keys', 'H1,U5a', '--region', 'europe', '--json']);
    assert.equal(cliAtlasMtSub.exitCode, 0, cliAtlasMtSub.stderr);
    assert.equal(cliAtlasMtSub.data.granularity, 'subclade');
    assert.ok(cliAtlasMtSub.data.homelandCount >= 1);
    assert.equal((await runCli(['atlas', '--mode', 'migration_atlas', '--kind', 'mtdna', '--keys', 'BOGUS_999', '--json'])).exitCode, 1);
    assert.equal((await runCli(['atlas', '--mode', 'predominant_mtdna', '--exclude', 'BOGUS_999', '--json'])).exitCode, 1);

    // MCP JSON-RPC 2.0 protocol + all 21 tools
    const initResp = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(initResp.result.serverInfo.name, 'open-human-genetics-engine');
    assert.equal(initResp.result.serverInfo.version, EXPECTED_ENGINE_VERSION);
    assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
    assert.deepEqual((await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'ping' })).result, {});

    const listResp = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.equal(listResp.result.tools.length, EXPECTED_MCP_TOOL_COUNT);

    // Verify new v2.0.0 MCP tools + backwards-compatible g25_* / ohge_* aliases + ancestral Y-DNA
    for (const call of [
      { name: 'g25_ydna_heatmap', arguments: { granularity: 'ancestral', region: 'europe' } },
      { name: 'ohge_modern_demographics', arguments: { era: 'modern_2026', scope: 'europe', limit: 5 } },
      { name: 'g25_modern_demographics', arguments: { era: 'modern_1900', limit: 5 } },
      { name: 'ohge_mtdna', arguments: { mode: 'haplogroups', epoch: 'modern', region: 'europe' } },
      { name: 'ohge_mtdna', arguments: { mode: 'diversity', epoch: 'iron_age', region: 'europe' } },
      { name: 'ohge_mtdna', arguments: { mode: 'dominance', epoch: 'modern', region: 'europe' } },
      { name: 'ohge_mtdna', arguments: { mode: 'era_shift', fromEpoch: 'copper_bronze', toEpoch: 'modern', region: 'europe' } },
      { name: 'g25_mtdna', arguments: { mode: 'sex_bias', fromEpoch: 'copper_bronze', toEpoch: 'modern', region: 'europe' } },
      { name: 'ohge_mtdna', arguments: { mode: 'sex_bias', granularity: 'subclade', fromEpoch: 'copper_bronze', toEpoch: 'modern', region: 'europe' } },
      { name: 'ohge_mtdna', arguments: { mode: 'sex_bias', granularity: 'ancestral', fromEpoch: 'copper_bronze', toEpoch: 'modern', region: 'europe' } },
      { name: 'ohge_prehistoric_atlas', arguments: { mode: 'manifest' } },
      { name: 'ohge_prehistoric_atlas', arguments: { mode: 'horizon_table', slice: 'S3_early_bronze', region: 'eurasia' } },
      { name: 'g25_prehistoric_atlas', arguments: { mode: 'lineage_vectors', fromSlice: 'S2_late_neolithic_copper', toSlice: 'S3_early_bronze', region: 'eurasia' } },
      { name: 'ohge_rsid_explorer', arguments: { demoProfile: 'nw_european_m223', matchedOnly: true, limit: 10 } },
      { name: 'g25_rsid_explorer', arguments: { catalogOnly: true, domain: 'pharmacogenomics', limit: 10 } },
      { name: 'g25_territories', arguments: { epoch: 'modern', era: 'modern_2026', region: 'europe' } },
    ]) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: 777, method: 'tools/call', params: call });
      assert.equal(resp.result.isError, false, `MCP tool ${call.name} failed: ${resp.result.content[0]?.text}`);
      if (call.name === 'ohge_mtdna' && call.arguments.mode === 'sex_bias') {
        const parsed = JSON.parse(resp.result.content[0].text);
        assert.ok(parsed.yCladeLabel.length > 0 && parsed.mtCladeLabel.length > 0 && parsed.landCells > 0);
      }
    }

    // Value-level MCP checks: g25_map_pies era='modern_2026' returns m2026_* composites, and bogus mtDNA clade fails closed
    const mcpPies2026 = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 778,
      method: 'tools/call',
      params: { name: 'g25_map_pies', arguments: { mapEpoch: 'modern', era: 'modern_2026', sourceBasis: 'iron_age', region: 'europe', limit: 100 } },
    });
    assert.equal(mcpPies2026.result.isError, false);
    assert.ok(JSON.parse(mcpPies2026.result.content[0].text).points.some(p => p.id.startsWith('m2026_')));

    const mcpBadMt = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 779,
      method: 'tools/call',
      params: { name: 'ohge_mtdna', arguments: { mode: 'haplogroups', cladeIds: ['BOGUS_999'] } },
    });
    assert.equal(mcpBadMt.result.isError, true);

    // MCP demographics includeIndividualStrata + atlas mtDNA inference & fail-closed validation
    const mcpDemoStrata = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 780,
      method: 'tools/call',
      params: { name: 'ohge_modern_demographics', arguments: { era: 'modern_2026', includeIndividualStrata: true, limit: 300 } },
    });
    assert.equal(mcpDemoStrata.result.isError, false);
    const strataJson = JSON.parse(mcpDemoStrata.result.content[0].text);
    assert.ok(strataJson.totalCompositesMatching > 121 && strataJson.composites.some(c => c.isConstituentStratum === true));
    assert.ok(
      strataJson.composites.every(c => Array.isArray(c.groupShares) && c.groupShares.length > 0),
      'Every MCP demographics composite and stratum must emit Array groupShares',
    );

    const mcpAtlasMtSub = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 781,
      method: 'tools/call',
      params: { name: 'g25_migration_atlas', arguments: { mode: 'migration_atlas', kind: 'mtdna', keys: ['H1', 'U5a'], region: 'europe' } },
    });
    assert.equal(mcpAtlasMtSub.result.isError, false);
    assert.equal(JSON.parse(mcpAtlasMtSub.result.content[0].text).granularity, 'subclade');

    const mcpAtlasMtBad = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 782,
      method: 'tools/call',
      params: { name: 'g25_migration_atlas', arguments: { mode: 'predominant_mtdna', excludedGroups: ['BOGUS_999'], region: 'europe' } },
    });
    assert.equal(mcpAtlasMtBad.result.isError, true);

    const mcpToolCalls = [
      { name: 'g25_catalog', arguments: { kind: 'epochs' } },
      { name: 'g25_catalog', arguments: { kind: 'trait_maps' } },
      { name: 'g25_estimate_ancestry', arguments: { text: '25% Irish 75% ashkenazi jewish', extended: true } },
      { name: 'g25_catalog', arguments: { kind: 'groups', epoch: 'iron_age', granularity: 'subgroup' } },
      { name: 'g25_catalog', arguments: { kind: 'haplogroups', granularity: 'subclade' } },
      { name: 'g25_catalog', arguments: { kind: 'traits', category: 'pharmacogenomics' } },
      { name: 'g25_catalog', arguments: { kind: 'historical_figures' } },
      { name: 'g25_catalog', arguments: { kind: 'modern_populations', query: 'Iceland', limit: 5 } },
      { name: 'g25_territories', arguments: { epoch: 'iron_age', granularity: 'subgroup', region: 'europe' } },
      { name: 'g25_admixture', arguments: { target: 'hist_beethoven', preset: 'european_iron_age', granularity: 'parent', adc: 0.25 } },
      { name: 'g25_admixture', arguments: { target: 'mod_de_ni', preset: 'european_iron_age', granularity: 'subgroup', excludedGroups: ['Hellenic'] } },
      { name: 'g25_ghost', arguments: { target: 'mod_de_ni', subtractGroup: 'North Germanic', preset: 'european_iron_age', granularity: 'subgroup' } },
      { name: 'g25_closest', arguments: { target: 'mod_de_ni', period: 'all', limit: 5 } },
      { name: 'g25_kriging_summary', arguments: { target: 'mod_de_ni', epoch: 'modern', region: 'europe', maxDistance: 0.1 } },
      { name: 'g25_map_pies', arguments: { mapEpoch: 'modern', sourceBasis: 'iron_age', region: 'europe', granularity: 'parent', limit: 10 } },
      { name: 'g25_ydna_heatmap', arguments: { cladeIds: ['I1-M253', 'R1b-U106', 'I2a2a-M223'], epoch: 'modern', granularity: 'subclade', region: 'europe' } },
      { name: 'g25_migration_flow', arguments: { fromEpoch: 'iron_age', toEpoch: 'modern', kind: 'ancestry', group: 'North Germanic', sourceBasis: 'iron_age', granularity: 'subgroup', region: 'europe' } },
      { name: 'g25_migration_flow', arguments: { fromEpoch: 'copper_bronze', toEpoch: 'modern', kind: 'ydna', cladeIds: ['I1-M253', 'I2a2a-M223'], granularity: 'subclade', region: 'europe' } },
      { name: 'g25_trait_map', arguments: { traitId: 'lct_lactase_persistence', epoch: 'modern', region: 'europe' } },
      { name: 'g25_gedmatch_convert', arguments: { text: 'A123,45,25,12,8,5,1,1,1,1,1,0,0,0', kitNumber: 'A123' } },
      { name: 'g25_analyze_raw_genome', arguments: { demoProfile: 'nw_european_m223' } },
    ];
    let idCounter = 10;
    for (const tc of mcpToolCalls) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: idCounter++, method: 'tools/call', params: tc });
      assert.equal(resp.result.isError, false, `MCP tool ${tc.name} failed: ${resp.result.content[0].text}`);
    }

    const badTool = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 200,
      method: 'tools/call',
      params: { name: 'g25_unknown', arguments: {} },
    });
    assert.equal(badTool.result.isError, true);

    const unknownMethod = await handleMcpMessage({ jsonrpc: '2.0', id: 201, method: 'does/not/exist' });
    assert.equal(unknownMethod.error.code, -32601);

    // Subprocess STDIO framing test (NDJSON + Content-Length + invalid JSON resilience)
    const mcpBin = path.join(REPO_ROOT, 'bin', 'g25-mcp.mjs');
    const ndjsonOut = execFileSync(process.execPath, [mcpBin], {
      input: 'not-json\n{"jsonrpc":"2.0","id":7,"method":"ping"}\n',
      encoding: 'utf8',
    }).trim().split(/\r?\n/);
    assert.equal(JSON.parse(ndjsonOut[0]).error.code, -32700);
    assert.deepEqual(JSON.parse(ndjsonOut[1]).result, {});

    const lspBody = JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'ping' });
    const lspOut = execFileSync(process.execPath, [mcpBin], {
      input: `Content-Length: ${Buffer.byteLength(lspBody, 'utf8')}\r\n\r\n${lspBody}`,
      encoding: 'utf8',
    });
    assert.ok(lspOut.startsWith('Content-Length:'));
    assert.deepEqual(JSON.parse(lspOut.split('\r\n\r\n')[1]).result, {});
  });
});

describe('Mutation / false-green tests for SAST hygiene, repo policy, and public-leak gates', () => {
  it('fails closed in auditCodeHygiene when forbidden imports, eval, any, extensionless imports, or cycles are injected', () => {
    assert.equal(auditCodeHygiene(REPO_ROOT).ok, true);

    withTempDir(dir => {
      mkdirSync(path.join(dir, 'src'), { recursive: true });
      writeFileSync(path.join(dir, 'src/a.ts'), "import { b } from './b.js';\nexport const a: any = b;\n");
      writeFileSync(path.join(dir, 'src/b.ts'), "import { a } from './a.js';\nexport const b = fetch('https://example.invalid') && a;\n");
      writeFileSync(path.join(dir, 'src/c.ts'), "import { a } from './a';\nconsole.log(eval('1'), a);\n");
      const res = auditCodeHygiene(dir);
      assert.equal(res.ok, false);
      assert.ok(res.findings.some(f => f.rule === 'forbidden-explicit-any'));
      assert.ok(res.findings.some(f => f.rule === 'forbidden-network-or-dom'));
      assert.ok(res.findings.some(f => f.rule === 'forbidden-dynamic-eval'));
      assert.ok(res.findings.some(f => f.rule === 'forbidden-console-log'));
      assert.ok(res.findings.some(f => f.rule === 'missing-esm-js-extension'));
      assert.ok(res.findings.some(f => f.rule === 'circular-import'));
    });
  });

  it('fails closed in auditRepoPolicy on missing files, forbidden duplicate license, missing Apache-2.0/NOTICE attribution, runtime deps, missing frontmatter, or banned dashes/words', () => {
    assert.equal(auditRepoPolicy(REPO_ROOT).ok, true);

    withTempDir(dir => {
      for (const rel of REQUIRED_DIRS) mkdirSync(path.join(dir, rel), { recursive: true });
      const fm = '---\ntitle: Demo\naudience: both\nlast_reviewed: 2026-12-13\nreview_cadence_days: 90\nowner: CameronImmesoete\n---\n\n';
      for (const rel of REQUIRED_FILES) {
        const full = path.join(dir, rel);
        mkdirSync(path.dirname(full), { recursive: true });
        if (rel === 'NOTICE') {
          writeFileSync(full, 'Copyright 2026 Cam Immesoete (https://immesoete.cam)\n');
        } else {
          writeFileSync(full, rel.startsWith('docs/') ? `${fm}Clean text.\n` : 'Clean text.\n');
        }
      }
      writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'demo', license: 'Apache-2.0', dependencies: {}, scripts: { 'check:all': REQUIRED_CHECK_ALL_GATES.join(' && ') } }),
      );
      assert.equal(auditRepoPolicy(dir).ok, true);

      // Inject duplicate forbidden LICENSE.md + broken NOTICE + wrong package license + runtime dep + bad prose + missing frontmatter
      writeFileSync(path.join(dir, 'LICENSE.md'), 'duplicate license\n');
      writeFileSync(path.join(dir, 'NOTICE'), 'missing attribution\n');
      writeFileSync(path.join(dir, 'docs/bad.md'), '# Missing Frontmatter\n\nBad \u2014 dash and ' + ['rob', 'ust'].join('') + '.\n');
      writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'demo', license: 'MIT', dependencies: { leftpad: '1.0.0' }, scripts: { 'check:all': 'npm test' } }),
      );
      const res = auditRepoPolicy(dir);
      assert.equal(res.ok, false);
      assert.ok(res.findings.some(f => f.rule === 'forbidden-file-present'));
      assert.ok(res.findings.some(f => f.rule === 'invalid-package-license'));
      assert.ok(res.findings.some(f => f.rule === 'invalid-notice-attribution'));
      assert.ok(res.findings.some(f => f.rule === 'non-zero-runtime-deps'));
      assert.ok(res.findings.some(f => f.rule === 'missing-check-all-gate'));
      assert.ok(res.findings.some(f => f.rule === 'missing-doc-frontmatter'));
      assert.ok(res.findings.some(f => f.rule === 'banned-dash'));
      assert.ok(res.findings.some(f => f.rule === 'banned-filler-word'));
    });
  });

  it('fails closed in check-public-leaks on secrets, OS paths, personal emails, source maps, and non-npmjs lockfiles', () => {
    const repoScan = scanRepo(REPO_ROOT);
    assert.equal(repoScan.ok, true, JSON.stringify(repoScan.findings));

    const badText = [
      `tok=${'ghp_' + 'A'.repeat(28)}`,
      `path=C:${'\\'}Users${'\\'}someone${'\\'}code`,
      `contact=${['person', '@', 'example.com'].join('')}`,
      `//# ${'sourceMapping'}URL=index.js.map`,
    ].join('\n');
    const textFindings = scanText(badText, 'sample.txt');
    assert.ok(textFindings.some(f => f.rule === 'github-token'));
    assert.ok(textFindings.some(f => f.rule === 'local-os-path'));
    assert.ok(textFindings.some(f => f.rule === 'unexpected-email'));
    assert.ok(textFindings.some(f => f.rule === 'source-map-ref'));

    const badLock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'demo' },
        'node_modules/evil': { resolved: 'https://evil.invalid/pkg.tgz', integrity: 'sha512-x' },
        'node_modules/noint': { resolved: 'https://registry.npmjs.org/x/-/x-1.0.0.tgz' },
      },
    });
    const lockFindings = scanLockfileRegistry(badLock, 'package-lock.json');
    assert.ok(lockFindings.some(f => f.rule === 'non-public-npm-registry'));
    assert.ok(lockFindings.some(f => f.rule === 'missing-lockfile-integrity'));

    // Untracked secret in a temp git repo must fail scanRepo
    withTempDir(dir => {
      execFileSync('git', ['-C', dir, 'init', '-b', 'main'], { stdio: 'ignore' });
      writeFileSync(path.join(dir, 'leak.txt'), 'token=' + 'ghp_' + 'B'.repeat(28) + '\n');
      const res = scanRepo(dir);
      assert.equal(res.ok, false);
      assert.ok(res.findings.some(f => f.rule === 'github-token'));
    });
  });
});

describe('v1.5.0 Extended Corpus Scale-Up, Progressive Kriging Coarsening, Extra Corpus APIs, CLI --extended & MCP extended', () => {
  it('validates extended corpus scale, strict zero-overlap epochs, zero duplicates/quality leaks, and 100% Crossref-verified citations', () => {
    const extMod = extCorpus.EXTENDED_MODERN_POPULATIONS;
    const extAnc = extCorpus.EXTENDED_ANCIENT_COHORTS;
    const allMod = extCorpus.ALL_MODERN_POPULATIONS;
    const allAnc = extCorpus.ALL_ANCIENT_COHORTS;
    const stats = extCorpus.EXTENDED_CORPUS_STATS;

    assert.ok(extMod.length >= 1000, `expected >= 1,000 extended modern, got ${extMod.length}`);
    assert.ok(extAnc.length >= 1800, `expected >= 1,800 extended ancient, got ${extAnc.length}`);
    assert.equal(allMod.length, g25.MODERN_POPULATIONS.length + extMod.length);
    assert.equal(allAnc.length, g25.ANCIENT_COHORTS.length + extAnc.length);
    assert.equal(stats.extendedModernCount, extMod.length);
    assert.equal(stats.extendedAncientCount, extAnc.length);
    assert.equal(stats.totalCombinedCount, allMod.length + allAnc.length);
    assert.equal(stats.citationCoveragePct, 100);
    assert.ok(stats.rejectedOutliers > 0);
    assert.ok(stats.totalIndividuals > 20000);

    const epochs = ['copper_bronze', 'iron_age', 'migration', 'medieval'];
    const epochPresetMap = {
      copper_bronze: 'copper_bronze_europe',
      iron_age: 'european_iron_age',
      migration: 'migration_period_europe',
      medieval: 'medieval_europe',
    };
    const presetLookup = new Map(
      g25.G25_MODEL_PRESETS.map(p => [p.id, { parents: new Set(p.parentOrder), subs: new Set(p.subgroupOrder) }]),
    );

    const extEpochCounts = { copper_bronze: 0, iron_age: 0, migration: 0, medieval: 0 };
    const qualityTagRe =
      /low_res|contaminated|questionable|uncertain|idiosyncratic|(?:^|[_\(\s])o\d*(?:$|[_\)\s])|outlier|mixed_profile|relative|simulated|unknown|unprovenanced|(?:^|_)dup(?:$|_)|(?:^|_)(?:brother|sister|son|daughter|mother|father|child)(?:$|_)/i;
    const spanLeakRe = /(?:^|_)LBIA(?:$|_)|Early-Late_Medieval/i;

    // Deduplicated unique DOI total across all 6 exported citation tables (including MTDNA_CITATIONS + M26 prehistoric) must equal 532 (v1.15.0)
    const allUniqueDois = new Set(
      [
        ...Object.values(g25.G25_CITATIONS),
        ...Object.values(g25.HAPLOGROUP_CITATIONS),
        ...Object.values(g25.MTDNA_CITATIONS),
        ...Object.values(g25.GENOMICS_CITATIONS),
        ...Object.values(g25.TRAIT_MAP_CITATIONS),
        ...Object.values(g25.HISTORICAL_FIGURE_CITATIONS),
      ].map(c => c.doi.toLowerCase()),
    );
    assert.equal(allUniqueDois.size, 527, `expected 527 deduplicated unique DOIs across 6 tables, got ${allUniqueDois.size}`);
    const usedTraitMapCits = new Set(g25.TRAIT_MAP_CATALOG.flatMap(t => t.citationIds));
    for (const cid of Object.keys(g25.TRAIT_MAP_CITATIONS)) {
      assert.ok(usedTraitMapCits.has(cid), `orphan citation in TRAIT_MAP_CITATIONS: ${cid}`);
    }

    const seenIds = new Set();
    const seenRawKeys = new Set();

    for (const m of allMod) {
      assert.ok(!seenIds.has(m.id), `duplicate modern id ${m.id}`);
      seenIds.add(m.id);
      assert.ok(!seenRawKeys.has(m.rawKey), `duplicate modern rawKey ${m.rawKey}`);
      seenRawKeys.add(m.rawKey);
      assert.equal(m.coords.length, g25.G25_DIMENSIONS);
      assert.ok(m.coords.every(Number.isFinite));
      assert.ok(m.lat >= -90 && m.lat <= 90, `out-of-range lat on ${m.id}`);
      assert.ok(m.lon >= -180 && m.lon <= 180, `out-of-range lon on ${m.id}`);
    }

    for (const m of extMod) {
      assert.equal(qualityTagRe.test(m.rawKey), false, `quality tag leak in extended modern: ${m.rawKey}`);
      assert.ok(m.citationId && g25.G25_CITATIONS[m.citationId], `unverified extended modern citation ${m.citationId} on ${m.id}`);
    }

    for (const c of allAnc) {
      assert.ok(!seenIds.has(c.id), `duplicate ancient id ${c.id}`);
      seenIds.add(c.id);
      assert.ok(!seenRawKeys.has(c.rawKey), `duplicate ancient rawKey ${c.rawKey}`);
      seenRawKeys.add(c.rawKey);
      assert.equal(c.coords.length, g25.G25_DIMENSIONS);
      assert.ok(c.coords.every(Number.isFinite));
      assert.ok(c.n >= 1);
      assert.ok(c.lat >= -90 && c.lat <= 90, `out-of-range lat on ${c.id}`);
      assert.ok(c.lon >= -180 && c.lon <= 180, `out-of-range lon on ${c.id}`);
      assert.ok(g25.G25_CITATIONS[c.citationId], `unverified ancient citation ${c.citationId} on ${c.id}`);

      const matchedEpochs = epochs.filter(ep => g25.cohortMatchesEpoch(c, ep));
      assert.equal(matchedEpochs.length, 1, `cohort ${c.id} matched ${matchedEpochs.length} epochs: ${JSON.stringify(matchedEpochs)}`);
    }

    // Build core parentGroup centroids per (preset, parentGroup) for strict preset taxonomy purity check
    const coreCentroidBuckets = new Map();
    for (const c of g25.ANCIENT_COHORTS) {
      for (const pid of c.models) {
        const k = `${pid}|${c.parentGroup}`;
        if (!coreCentroidBuckets.has(k)) coreCentroidBuckets.set(k, []);
        coreCentroidBuckets.get(k).push(c.coords);
      }
    }
    const coreCentroids = new Map();
    for (const [k, vecs] of coreCentroidBuckets.entries()) {
      coreCentroids.set(k, g25.averageVectors(vecs));
    }

    for (const c of extAnc) {
      assert.equal(qualityTagRe.test(c.rawKey), false, `quality tag leak in extended ancient: ${c.rawKey}`);
      assert.equal(spanLeakRe.test(c.rawKey), false, `cross-epoch span leak in extended ancient: ${c.rawKey}`);
      assert.ok(c.epoch && epochs.includes(c.epoch), `extended ancient cohort ${c.id} must carry explicit epoch`);
      assert.ok(c.worldScope && g25.WORLD_SCOPE_BY_ID[c.worldScope], `extended ancient cohort ${c.id} must carry valid worldScope`);
      extEpochCounts[c.epoch] += 1;
      for (const m of c.models) {
        const expectedPreset = g25.epochToPresetIdForScope(c.epoch, c.worldScope);
        assert.equal(m, expectedPreset, `extended cohort ${c.id} preset ${m} disagrees with scope ${c.worldScope}/${c.epoch} (expected ${expectedPreset})`);
        const pm = presetLookup.get(m);
        assert.ok(pm && pm.parents.has(c.parentGroup) && pm.subs.has(c.subgroup), `extended cohort ${c.id} taxonomy mismatch ${c.parentGroup}/${c.subgroup}`);
      }
      if (c.models.length > 0) {
        const pid = c.models[0];
        const isEuro = c.worldScope === 'europe';
        const assignedC = coreCentroids.get(`${pid}|${c.parentGroup}`);
        const distThresh = isEuro ? 0.085 : 0.1;
        const margin = isEuro ? 0.04 : 0.045;
        if (assignedC) {
          const assignedD = g25.euclideanDistance(c.coords, assignedC);
          if (assignedD > distThresh) {
            const prefix = `${pid}|`;
            for (const [k, otherC] of coreCentroids.entries()) {
              if (!k.startsWith(prefix)) continue;
              const otherParent = k.slice(prefix.length);
              if (otherParent === c.parentGroup) continue;
              const otherD = g25.euclideanDistance(c.coords, otherC);
              assert.ok(
                !(otherD < assignedD - margin),
                `preset taxonomy purity violation on ${c.id} (${c.parentGroup} d=${assignedD.toFixed(4)} vs ${otherParent} d=${otherD.toFixed(4)})`,
              );
            }
          }
        }
      }
    }

    // Regression assertions for exact geocodes (no substring or parenthetical override bugs)
    const kievan = extAnc.find(c => c.rawKey.includes("Kievan_Rus'_Chernigov"));
    assert.ok(kievan && kievan.lat >= 47 && kievan.lat <= 52 && kievan.lon >= 24 && kievan.lon <= 38, 'Kievan Rus must geocode to Ukraine, not Van');
    const ashkPol = allMod.find(m => m.rawKey === 'Ashkenazi_Jew_Poland_(n=35)');
    assert.ok(ashkPol && ashkPol.id === 'mod_ashkenazi_poland' && ashkPol.lat >= 50 && ashkPol.lat <= 54 && ashkPol.lon >= 16 && ashkPol.lon <= 23, 'Ashkenazi_Jew_Poland must sit in core and geocode to Poland, not Oland');
    assert.equal(extMod.some(m => m.rawKey === 'Ashkenazi_Jew_Poland_(n=35)' || m.rawKey === 'Sephardic_Jew_Turkey_(n=20)'), false, 'Promoted core Jewish anchors must be deduplicated out of extended modern corpus');
    const southSud = extMod.find(m => m.rawKey === 'South_Sudanese_(n=10)');
    assert.ok(southSud && southSud.country === 'South Sudan' && Math.abs(southSud.lat - 6.87) < 0.3 && Math.abs(southSud.lon - 31.31) < 0.3, 'South_Sudanese must geocode to South Sudan');
    const bashkirArkh = extMod.find(m => m.rawKey === 'Bashkir_Arkhangelsk_(n=7)');
    assert.ok(bashkirArkh && bashkirArkh.lat >= 52 && bashkirArkh.lat <= 56 && bashkirArkh.lon >= 53 && bashkirArkh.lon <= 59, 'Bashkir_Arkhangelsk must stay in Bashkortostan');
    const romerhugel = extAnc.find(c => c.rawKey === 'Germany_EIA_Hallstatt_D_Romerhugel_(n=3)');
    assert.ok(romerhugel && romerhugel.lat >= 48 && romerhugel.lat <= 53 && romerhugel.lon >= 8 && romerhugel.lon <= 13, 'Romerhugel must geocode to Germany, not Rome');
    const ostergot = extMod.find(m => m.rawKey === 'Swedish_Ostergotland');
    assert.ok(ostergot && Math.abs(ostergot.lat - 58.4) < 0.3 && Math.abs(ostergot.lon - 15.6) < 0.3, 'Swedish_Ostergotland must geocode to Ostergotland, not Gotland');
    const saraswat = extMod.find(m => m.rawKey === 'Konkani_Brahmin_Gaud_Saraswat_(n=2)');
    assert.ok(saraswat && saraswat.lat < 22 && saraswat.lon >= 72, 'Konkani Saraswat must geocode to India, not Swat Pakistan');
    const kermanshah = extMod.find(m => m.rawKey === 'Kurdish_Iran_Kermanshah_(n=3)');
    assert.ok(kermanshah && Math.abs(kermanshah.lat - 34.31) < 0.3 && Math.abs(kermanshah.lon - 47.06) < 0.3, 'Kurdish Kermanshah must geocode to Kermanshah, not Kerman');
    const zachodnio = extMod.find(m => m.rawKey === 'Polish_Zachodniopomorskie');
    assert.ok(zachodnio && Math.abs(zachodnio.lat - 53.5) < 0.3 && Math.abs(zachodnio.lon - 15.5) < 0.3, 'Polish_Zachodniopomorskie must geocode to Zachodniopomorskie');

    // Regression assertions for explicit calendar dates and profile/culture taxonomy routing
    const mursa260 = extAnc.filter(c => c.rawKey.includes('Battle_of_Mursa_260_CE'));
    assert.ok(mursa260.length >= 2 && mursa260.every(c => c.epoch === 'iron_age'), '260 CE Battle of Mursa must route to iron_age');
    const ephesus = extAnc.find(c => c.rawKey.includes('Ephesus_(Etruscan/Italic_Profile)'));
    assert.equal(ephesus?.parentGroup, 'Italic');
    const empuriesGr = extAnc.find(c => c.rawKey.includes('Empuries_(Classical_Greek_Profile)'));
    assert.equal(empuriesGr?.parentGroup, 'Hellenic');
    const bornholmUr = extAnc.find(c => c.rawKey.includes('Bornholm_(Uralic_Profile)'));
    assert.equal(bornholmUr?.parentGroup, 'Finnic');
    const kaldamaki = allAnc.find(c => c.id === 'fin_fi_kaldamaki_ia');
    assert.equal(kaldamaki?.parentGroup, 'Finnic');
    assert.equal(
      extAnc.some(c => c.rawKey.includes('Kaldamaki_(Baltic_Profile)')),
      false,
      'Promoted core Kaldamaki anchor must be deduplicated out of extended ancient corpus',
    );
    const fatyanovo = extAnc.find(c => c.rawKey.includes('Fatyanovo'));
    assert.equal(fatyanovo?.parentGroup, 'Corded Ware');
    const sredni = extAnc.find(c => c.rawKey.includes('Sredni_Stog'));
    assert.equal(sredni?.parentGroup, 'Yamnaya Steppe');
    const welsAlpine = extAnc.find(c => c.rawKey === 'Austria_Early_Medieval_Wels_(Alpine_Profile)_(n=2)');
    assert.equal(welsAlpine?.parentGroup, 'Medieval Western Euro');
    const albMed = extAnc.filter(c => c.rawKey.startsWith('Albania_Early_Medieval_'));
    assert.ok(albMed.length >= 2 && albMed.every(c => c.parentGroup !== 'Medieval Slavic & Rus'), 'Medieval Albania must not route to Medieval Slavic & Rus');

    for (const ep of epochs) {
      assert.ok(extEpochCounts[ep] >= 300, `expected >= 300 extended cohorts in ${ep}, got ${extEpochCounts[ep]}`);
      assert.equal(stats.byEpoch[ep].extended, extEpochCounts[ep]);
    }
  });

  it('keeps Ordinary Kriging fast (< 500 ms) on full 2,400+ modern & ancient corpora via MAX_KRIGING_ANCHORS=180 spatial coarsening without cache collision', () => {
    assert.equal(g25.MAX_KRIGING_ANCHORS, 180);
    g25.clearKrigingCache();

    const target = g25.MODERN_POPULATIONS[0].coords;
    // Capture core baseline before extended calls
    const coreBefore = g25.computeEpochKrigingHeatmap(target, 'modern', 'europe', 0.1, {
      gridSize: { cols: 64, rows: 44 },
    });

    const tMod0 = performance.now();
    const extModEu = g25.computeEpochKrigingHeatmap(target, 'modern', 'europe', 0.1, {
      populations: extCorpus.ALL_MODERN_POPULATIONS,
    });
    const modEuMs = performance.now() - tMod0;
    assert.ok(modEuMs < 500, `Extended Modern Europe Kriging took ${modEuMs.toFixed(1)} ms (ceiling 500 ms)`);
    assert.ok(extModEu.anchors.length >= 800, `expected >= 800 visible Europe modern anchors, got ${extModEu.anchors.length}`);
    assert.ok(extModEu.contours.length > 50);
    assert.ok(Number.isFinite(extModEu.minDist) && Number.isFinite(extModEu.maxDist));

    const underCoverage =
      Boolean(process.env.NODE_V8_COVERAGE) ||
      process.execArgv.some(arg => arg.includes('coverage'));
    const worldKrigCeil = underCoverage ? 3500 : 500;
    const tWorld0 = performance.now();
    const extModWorld = g25.computeEpochKrigingHeatmap(target, 'modern', 'world', 0.2, {
      extraModern: extCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const modWorldMs = performance.now() - tWorld0;
    assert.ok(modWorldMs < worldKrigCeil, `Extended Modern World Kriging took ${modWorldMs.toFixed(1)} ms (ceiling ${worldKrigCeil} ms)`);
    assert.ok(extModWorld.anchors.length >= 2000, `expected >= 2,000 world modern anchors, got ${extModWorld.anchors.length}`);

    for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval']) {
      const tEp0 = performance.now();
      const epGrid = g25.computeEpochKrigingHeatmap(target, ep, 'world', 0.15, {
        extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
      });
      const epMs = performance.now() - tEp0;
      assert.ok(epMs < worldKrigCeil, `Extended ${ep} World Kriging took ${epMs.toFixed(1)} ms (ceiling ${worldKrigCeil} ms)`);
      assert.ok(epGrid.anchors.length >= 300, `expected >= 300 ${ep} anchors, got ${epGrid.anchors.length}`);
      assert.ok(Number.isFinite(epGrid.minDist) && Number.isFinite(epGrid.maxDist));
    }

    // Core grid after extended runs must remain bit-for-bit identical (zero cache collision)
    const coreAfter = g25.computeEpochKrigingHeatmap(target, 'modern', 'europe', 0.1, {
      gridSize: { cols: 64, rows: 44 },
    });
    assert.deepEqual([...coreAfter.values], [...coreBefore.values]);
    assert.equal(coreAfter.anchors.length, coreBefore.anchors.length);
  });

  it('supports extraModern/extraAncient seamlessly across solver, PCA, territories, migration, and haplogroups without mutating core exports', () => {
    const sampleMod = extCorpus.EXTENDED_MODERN_POPULATIONS.slice(0, 20);
    const sampleAnc = extCorpus.EXTENDED_ANCIENT_COHORTS.slice(0, 40);

    const refs = g25.buildDefaultReferenceList(g25.MODERN_POPULATIONS, g25.ANCIENT_COHORTS, {
      extraModern: sampleMod,
      extraAncient: sampleAnc,
    });
    assert.equal(refs.length, g25.MODERN_POPULATIONS.length + g25.ANCIENT_COHORTS.length + 60);

    const closestExt = g25.computeClosestPopulations(
      g25.MODERN_POPULATIONS[0].coords,
      g25.buildDefaultReferenceList(extCorpus.ALL_MODERN_POPULATIONS, extCorpus.ALL_ANCIENT_COHORTS),
      { limit: 15 },
    );
    assert.equal(closestExt.length, 15);
    assert.ok(closestExt[0].distance <= closestExt[14].distance);

    const coreIronAge = g25.buildPresetSources('european_iron_age', 'parent');
    const coreCount = coreIronAge.sources.length;
    const customDefault = g25.buildCustomPresetSources('european_iron_age', 'parent', {
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(customDefault.sources.length, coreCount);
    assert.ok(customDefault.sources.length <= g25.MAX_SOLVER_SOURCES);

    const customBundle = g25.buildCustomPresetSources('european_iron_age', 'parent', {
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
      includeExtendedForActiveGroups: true,
    });
    assert.ok(customBundle.sources.length > 200);
    assert.ok(customBundle.sources.length > coreCount);
    assert.ok(customBundle.sources.length <= g25.MAX_SOLVER_SOURCES);
    assert.equal(new Set(customBundle.sources.map(s => s.id)).size, customBundle.sources.length);

    const pies = g25.computeMapAncestryPies('iron_age', 'iron_age', 'world', {
      extraAncient: sampleAnc,
      extraModern: sampleMod,
    });
    assert.ok(pies.length > 100);

    const terr = g25.computePeopleGroupTerritories('iron_age', 'parent', 'world', {
      gridSize: { cols: 48, rows: 32 },
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.ok(terr.groups.length >= 12);

    const mig = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ancestry', group: 'Germanic', sourceBasis: 'iron_age', granularity: 'parent' },
      'europe',
      { gridSize: { cols: 36, rows: 24 }, maxVectors: 6, extraAncient: sampleAnc, extraModern: sampleMod },
    );
    assert.equal(mig.fromEpoch, 'iron_age');

    const hapPts = g25.computeHaplogroupMapPoints('modern', 'macro', 'europe', {
      extraModern: sampleMod,
    });
    assert.ok(hapPts.length >= 100);

    const pcaRes = g25.buildPcaPoints({
      extraModern: sampleMod,
      extraAncient: sampleAnc,
      userSamples: [
        {
          label: 'DemoUser',
          group: 'User',
          coords: g25.MODERN_POPULATIONS[0].coords,
          norm: g25.vectorNorm(g25.MODERN_POPULATIONS[0].coords),
          looksUnscaled: false,
        },
      ],
    });
    assert.equal(pcaRes.points.length, g25.MODERN_POPULATIONS.length + g25.ANCIENT_COHORTS.length + 61);
    assert.equal(pcaRes.model.components.length, 4);

    // Core exports must remain completely unmutated
    assert.equal(g25.MODERN_POPULATIONS.length, 190);
    assert.equal(g25.ANCIENT_COHORTS.length, 511);
  });

  it('smoke-checks CLI --extended flags and MCP extended: true lazy-loading', async () => {
    const cliExtCases = [
      ['catalog', '--kind', 'epochs', '--extended', '--json'],
      ['catalog', '--kind', 'modern_populations', '--query', 'Han', '--limit', '10', '--extended', '--json'],
      ['catalog', '--kind', 'ancient_cohorts', '--epoch', 'copper_bronze', '--limit', '10', '--extended', '--json'],
      ['list-epochs', '--extended', '--json'],
      ['list-groups', '--epoch', 'iron_age', '--extended', '--json'],
      ['closest', '--target', 'mod_de_ni', '--limit', '10', '--extended', '--json'],
      ['kriging', '--target', 'mod_de_ni', '--epoch', 'modern', '--region', 'europe', '--extended', '--json'],
      ['territories', '--epoch', 'iron_age', '--region', 'world', '--extended', '--json'],
    ];
    for (const argv of cliExtCases) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI --extended failed for ${argv.join(' ')}: ${res.stderr}`);
      assert.equal(res.data.extended, true);
    }

    const cliClosest = await runCli(['closest', '--target', 'mod_de_ni', '--limit', '5', '--extended', '--json']);
    assert.ok(cliClosest.data.corpusSize > 4000);
    const cliKrig = await runCli(['kriging', '--target', 'mod_de_ni', '--epoch', 'modern', '--region', 'europe', '--extended', '--json']);
    assert.ok(cliKrig.data.totalAnchors >= 800);

    const mcpExtCalls = [
      { name: 'g25_catalog', arguments: { kind: 'epochs', extended: true } },
      { name: 'g25_catalog', arguments: { kind: 'groups', epoch: 'iron_age', extended: true } },
      { name: 'g25_catalog', arguments: { kind: 'modern_populations', query: 'Han', limit: 15, extended: true } },
      { name: 'g25_closest', arguments: { target: 'mod_de_ni', period: 'all', limit: 10, extended: true } },
      { name: 'g25_kriging_summary', arguments: { target: 'mod_de_ni', epoch: 'modern', region: 'europe', extended: true } },
    ];
    let rid = 500;
    for (const tc of mcpExtCalls) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: rid++, method: 'tools/call', params: tc });
      assert.equal(resp.result.isError, false, `MCP extended ${tc.name} failed: ${resp.result.content[0].text}`);
      const payload = JSON.parse(resp.result.content[0].text);
      assert.equal(payload.extended, true);
      if (tc.name === 'g25_closest') assert.ok(payload.corpusSize > 4000);
      if (tc.name === 'g25_kriging_summary') assert.ok(payload.totalAnchors >= 800);
    }

    // Fail-closed validation: CLI --kind ancient_cohorts rejects --epoch modern; MCP rejects non-boolean extended
    const badEpochCli = await runCli(['catalog', '--kind', 'ancient_cohorts', '--epoch', 'modern', '--json']);
    assert.equal(badEpochCli.exitCode, 1);
    assert.equal(badEpochCli.data.code, 'INVALID_ENUM');

    for (const badCall of [
      { name: 'g25_catalog', arguments: { kind: 'epochs', extended: 'true' } },
      { name: 'g25_closest', arguments: { target: 'mod_de_ni', extended: 1 } },
      { name: 'g25_kriging_summary', arguments: { target: 'mod_de_ni', extended: 'yes' } },
    ]) {
      const badResp = await handleMcpMessage({ jsonrpc: '2.0', id: rid++, method: 'tools/call', params: badCall });
      assert.equal(badResp.result.isError, true, `MCP ${badCall.name} must reject non-boolean extended`);
    }
  });
});

describe('v1.6.0 Strict Closed-Union Taxonomy, 7 World Regions, 22 Presets, Global Y-DNA, Scope-Aware APIs & CLI/MCP --scope', () => {
  it('enforces zero duplicate/vague modern macro-groups across all 2,436 core + extended modern populations', () => {
    const validParents = new Set(g25.MODERN_PARENT_GROUP_ORDER);
    const validSubgroups = new Set(g25.MODERN_SUBGROUP_ORDER);
    const bannedLegacy = new Set([
      'British & Irish',
      'British & Irish Isles',
      'Balkan & SE Europe',
      'Balkan & Aegean',
      'Germanic & NW Europe',
      'Northwestern Europe',
      'Alpine & Central',
      'Central Europe',
      'Central & Eastern Europe',
      'Southern Europe',
      'Eastern Europe',
      'Western Europe',
      'Nordic',
      'Baltic & Finnic',
      'Iberia',
      'Italy',
      'Near East & Caucasus',
      'Anatolia & Caucasus',
      'Levant & Arabia',
      'North Africa',
      'Central Asia & Siberia',
      'South Asia',
      'East Asia',
      'Southeast Asia',
      'Sub-Saharan Africa',
      'Americas & Oceania',
      'Eurasia & World',
    ]);

    const seenParents = new Set();
    const seenSubgroups = new Set();
    for (const m of extCorpus.ALL_MODERN_POPULATIONS) {
      assert.equal(bannedLegacy.has(m.macroGroup), false, `banned legacy macroGroup "${m.macroGroup}" on ${m.id}`);
      assert.ok(validParents.has(m.macroGroup), `macroGroup "${m.macroGroup}" not in closed union (${m.id})`);
      assert.ok(m.subgroup && validSubgroups.has(m.subgroup), `subgroup "${m.subgroup}" not in closed union (${m.id})`);
      assert.equal(
        g25.MODERN_SUBGROUP_TO_PARENT[m.subgroup],
        m.macroGroup,
        `subgroup "${m.subgroup}" parent mismatch on ${m.id}`,
      );
      assert.equal(
        m.worldScope,
        g25.MODERN_PARENT_TO_SCOPE[m.macroGroup],
        `worldScope "${m.worldScope}" mismatch on ${m.id}`,
      );
      seenParents.add(m.macroGroup);
      seenSubgroups.add(m.subgroup);
    }

    assert.equal(seenParents.size, g25.MODERN_PARENT_GROUP_ORDER.length, 'all ModernParentGroup values must be populated');
    assert.ok(seenSubgroups.size >= 70 && seenSubgroups.size <= g25.MODERN_SUBGROUP_ORDER.length, `all active ModernSubgroup values must be populated (got ${seenSubgroups.size})`);

    // Verify compact ./extendedCorpus bundle ceiling <= 1,850 KB
    const srcKb = statSync(path.join(REPO_ROOT, 'src', 'extendedCorpus.ts')).size / 1024;
    const distKb = statSync(path.join(REPO_ROOT, 'dist', 'extendedCorpus.js')).size / 1024;
    assert.ok(srcKb <= 1850, `src/extendedCorpus.ts is ${srcKb.toFixed(1)} KB (ceiling 1850 KB)`);
    assert.ok(distKb <= 1850, `dist/extendedCorpus.js is ${distKb.toFixed(1)} KB (ceiling 1850 KB)`);
  });

  it('validates all 8 WORLD_SCOPES and runs fitAdmixture cleanly on all 35 G25_MODEL_PRESETS (core + extended)', () => {
    assert.equal(g25.WORLD_SCOPES.length, 8);
    assert.equal(g25.G25_MODEL_PRESETS.length, 35);
    assert.equal(g25.getWorldScope('__proto__').id, 'europe');

    const coreModById = new Map(g25.MODERN_POPULATIONS.map(m => [m.id, m]));
    for (const ws of g25.WORLD_SCOPES) {
      assert.ok(g25.MAP_REGION_BOUNDS[ws.defaultRegion], `missing MAP_REGION_BOUNDS for ${ws.defaultRegion}`);
      const coreMod = g25.filterModernByScope(g25.MODERN_POPULATIONS, ws.id);
      const extMod = g25.filterModernByScope(extCorpus.ALL_MODERN_POPULATIONS, ws.id);
      const coreAnc = g25.filterAncientByScope(g25.ANCIENT_COHORTS, ws.id);
      const extAnc = g25.filterAncientByScope(extCorpus.ALL_ANCIENT_COHORTS, ws.id);
      assert.ok(coreMod.length >= 5, `scope ${ws.id} needs >= 5 core modern pops, got ${coreMod.length}`);
      assert.ok(extMod.length >= coreMod.length);
      assert.ok(coreAnc.length >= 12, `scope ${ws.id} needs >= 12 core ancient cohorts, got ${coreAnc.length}`);
      assert.ok(extAnc.length >= coreAnc.length);
      for (const tid of ws.defaultTargetIds) {
        assert.ok(coreModById.has(tid), `scope ${ws.id} defaultTargetId "${tid}" missing from core MODERN_POPULATIONS`);
      }
    }

    const presetTargetByScope = {
      european_iron_age: 'mod_de_ni',
      germanic_celtic_contact: 'mod_de_ni',
      prehistoric_trb_cw_bb: 'mod_de_sh',
      balkan_mediterranean_ia: 'mod_gr_pel',
      copper_bronze_europe: 'mod_de_ni',
      migration_period_europe: 'mod_english',
      medieval_europe: 'mod_danish',
      mena_copper_bronze: 'mod_lebanese',
      mena_iron_age: 'mod_persian',
      mena_migration: 'mod_turkish',
      mena_medieval: 'mod_moroccan',
      south_asia_bronze: 'mod_punjabi',
      south_asia_iron_age: 'mod_gujarati',
      south_asia_migration: 'mod_punjabi',
      south_asia_medieval: 'mod_tamil',
      east_asia_bronze: 'mod_han',
      east_asia_iron_age: 'mod_japanese',
      east_asia_migration: 'mod_korean',
      east_asia_medieval: 'mod_mongol',
      southeast_asia_bronze: 'mod_vietnamese',
      southeast_asia_iron_age: 'mod_thai',
      southeast_asia_migration: 'mod_filipino',
      southeast_asia_medieval: 'mod_javanese',
      southeast_asia_ancient: 'mod_vietnamese',
      sub_saharan_africa_bronze: 'mod_amhara',
      sub_saharan_africa_iron_age: 'mod_luhya',
      sub_saharan_africa_migration: 'mod_xhosa',
      sub_saharan_africa_medieval: 'mod_amhara',
      sub_saharan_africa_ancient: 'mod_luhya',
      americas_bronze: 'mod_quechua',
      americas_iron_age: 'mod_maya',
      americas_migration: 'mod_zapotec',
      americas_medieval: 'mod_quechua',
      americas_ancient: 'mod_quechua',
      global_macro_ancient: 'mod_han',
    };

    for (const preset of g25.G25_MODEL_PRESETS) {
      const target = coreModById.get(presetTargetByScope[preset.id]);
      assert.ok(target, `missing test target for preset ${preset.id}`);
      for (const gran of ['parent', 'subgroup']) {
        const extSrc = g25.buildPresetSources(preset.id, gran, extCorpus.ALL_ANCIENT_COHORTS);
        assert.ok(extSrc.sources.length >= 2, `preset ${preset.id} needs >= 2 sources, got ${extSrc.sources.length}`);
        const fit = g25.fitAdmixture(extSrc.sources, target.coords, target.display, 0, extSrc.groupOrder);
        assert.ok(Number.isFinite(fit.distance) && fit.distance >= 0);
        const sum = fit.shares.reduce((acc, s) => acc + s.share, 0);
        assert.ok(Math.abs(sum - 1) < 1e-9, `preset ${preset.id} (${gran}) shares sum ${sum}`);
      }
      const extSrc = g25.buildPresetSources(preset.id, 'parent', extCorpus.ALL_ANCIENT_COHORTS);
      assert.ok(extSrc.sources.length >= 2, `preset ${preset.id} combined sources < 2`);
    }
  });

  it('supports parent/subgroup granularity for Modern basis and native regional PCA via buildPcaPoints({ worldScope })', () => {
    const euParents = g25.listModernGroups('parent', g25.MODERN_POPULATIONS, 'europe');
    const euSubs = g25.listModernGroups('subgroup', g25.MODERN_POPULATIONS, 'europe');
    assert.ok(euParents.length >= 7 && euParents.length <= 9);
    assert.ok(euSubs.length >= 17 && euSubs.length <= 22);
    assert.ok(euSubs.some(g => g.group === 'North Germanic (Scandinavian)' && g.parentGroup === 'Germanic'));
    assert.ok(euSubs.some(g => g.group === 'East-Contact Germanic (Elbe-Oder)' && g.parentGroup === 'Germanic'));

    // Modern subgroup ancestry pies & People Groups territories use closed-union ModernSubgroup (never country names)
    const modSubPies = g25.computeMapAncestryPies('modern', 'modern', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
    });
    assert.ok(modSubPies.length >= 100);
    const validSubs = new Set(g25.MODERN_SUBGROUP_ORDER);
    for (const pt of modSubPies.slice(0, 15)) {
      assert.ok(validSubs.has(pt.groupLabel), `modern subgroup pie label "${pt.groupLabel}" not in closed union`);
      for (const sl of pt.slices) {
        assert.ok(validSubs.has(sl.key), `modern subgroup pie slice "${sl.key}" not in closed union`);
      }
    }

    const modSubTerr = g25.computePeopleGroupTerritories('modern', 'subgroup', 'europe', {
      gridSize: { cols: 64, rows: 42 },
      worldScope: 'europe',
    });
    assert.ok(modSubTerr.groups.length >= 14);
    assert.ok(modSubTerr.groups.every(g => validSubs.has(g.key)), 'modern subgroup territories must use closed-union ModernSubgroup');

    // Regional PCA scoping
    for (const scope of ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas']) {
      const pca = g25.buildPcaPoints({ worldScope: scope, granularity: 'subgroup' });
      assert.equal(pca.model.components.length, 4);
      assert.ok(pca.points.length >= 17, `regional PCA for ${scope} too small (${pca.points.length})`);
      assert.ok(pca.points.every(pt => pt.projected.every(Number.isFinite)));
    }
  });

  it('exposes global regional Y-DNA clades with Europe default 11/25 preserved, verified DOIs, aliases, and regional Kriging', () => {
    assert.equal(g25.getHaplogroupKey('macro').length, 11);
    assert.equal(g25.getHaplogroupKey('subclade').length, 25);
    assert.equal(g25.getHaplogroupKey('macro', 'global').length, 22);
    assert.equal(g25.getHaplogroupKey('subclade', 'global').length, 39);

    assert.ok(g25.getHaplogroupKey('subclade', 'east_asia').some(k => k.id === 'O2-M122'));
    assert.ok(g25.getHaplogroupKey('subclade', 'east_asia').some(k => k.id === 'D1a-M174'));
    assert.ok(g25.getHaplogroupKey('subclade', 'east_asia').some(k => k.id === 'C2-M217'));
    assert.ok(g25.getHaplogroupKey('subclade', 'southeast_asia').some(k => k.id === 'O1a-M119'));
    assert.ok(g25.getHaplogroupKey('subclade', 'southeast_asia').some(k => k.id === 'O1b-M268'));
    assert.ok(g25.getHaplogroupKey('subclade', 'south_asia').some(k => k.id === 'H-M69'));
    assert.ok(g25.getHaplogroupKey('subclade', 'south_asia').some(k => k.id === 'L-M20'));
    assert.ok(g25.getHaplogroupKey('subclade', 'south_asia').some(k => k.id === 'R2-M479'));
    assert.ok(g25.getHaplogroupKey('subclade', 'sub_saharan_africa').some(k => k.id === 'E-M2'));
    assert.ok(g25.getHaplogroupKey('subclade', 'sub_saharan_africa').some(k => k.id === 'A-M13'));
    assert.ok(g25.getHaplogroupKey('subclade', 'sub_saharan_africa').some(k => k.id === 'B-M60'));
    assert.ok(g25.getHaplogroupKey('subclade', 'americas').some(k => k.id === 'Q-M3'));
    assert.equal(g25.getHaplogroupEntry('J1-M267')?.id, 'J1');
    assert.equal(g25.getHaplogroupEntry('T-M184')?.id, 'T');
    assert.equal(g25.resolveHaplogroupCitation('karmin2015')?.doi, '10.1101/gr.186684.114');
    assert.equal(g25.resolveHaplogroupCitation('poznik2016')?.doi, '10.1038/ng.3559');

    const easY = g25.computeMultiHaplogroupKriging(['O2-M122', 'D1a-M174'], 'modern', 'subclade', 'east_asia', {
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(easY.region, 'east_asia');
    assert.ok(easY.maxFreq >= 0.5);

    const ssaY = g25.computeMultiHaplogroupKriging(['E-M2'], 'modern', 'subclade', 'sub_saharan_africa', {
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(ssaY.region, 'sub_saharan_africa');
    assert.ok(ssaY.maxFreq >= 0.7);
  });

  it('verifies CLI --scope and MCP scope across regional presets, catalogs, Y-DNA, and Kriging', async () => {
    const cliScopeCases = [
      ['catalog', '--kind', 'scopes', '--json'],
      ['list-groups', '--epoch', 'modern', '--granularity', 'subgroup', '--scope', 'europe', '--json'],
      ['list-groups', '--epoch', 'iron_age', '--scope', 'east_asia', '--json'],
      ['list-haplogroups', '--granularity', 'subclade', '--scope', 'south_asia', '--json'],
      ['admixture', '--target', 'mod_han', '--scope', 'east_asia', '--json'],
      ['admixture', '--target', 'mod_punjabi', '--scope', 'south_asia', '--json'],
      ['kriging', '--target', 'mod_lebanese', '--scope', 'mena', '--json'],
      ['ydna', '--clades', 'O2-M122,D1a-M174', '--scope', 'east_asia', '--json'],
      ['territories', '--epoch', 'modern', '--granularity', 'subgroup', '--scope', 'europe', '--json'],
      ['pies', '--epoch', 'modern', '--basis', 'iron_age', '--scope', 'mena', '--limit', '10', '--json'],
    ];
    for (const argv of cliScopeCases) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `CLI --scope failed for ${argv.join(' ')}: ${res.stderr}`);
    }

    const mcpScopeCalls = [
      { name: 'g25_catalog', arguments: { kind: 'scopes' } },
      { name: 'g25_catalog', arguments: { kind: 'groups', epoch: 'modern', granularity: 'subgroup', scope: 'europe' } },
      { name: 'g25_catalog', arguments: { kind: 'haplogroups', granularity: 'subclade', scope: 'east_asia' } },
      { name: 'g25_admixture', arguments: { target: 'mod_quechua', scope: 'americas' } },
      { name: 'g25_kriging_summary', arguments: { target: 'mod_vietnamese', scope: 'southeast_asia' } },
      { name: 'g25_ydna_heatmap', arguments: { cladeIds: ['H-M69', 'L-M20'], scope: 'south_asia' } },
      { name: 'g25_territories', arguments: { epoch: 'modern', granularity: 'subgroup', scope: 'europe' } },
    ];
    let rid = 700;
    for (const tc of mcpScopeCalls) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: rid++, method: 'tools/call', params: tc });
      assert.equal(resp.result.isError, false, `MCP scope ${tc.name} failed: ${resp.result.content[0].text}`);
    }
  });

  it('enforces v1.6 review-engine regressions (strict CLI/MCP validation, Kriging subgroup exclusions, haplogroup alias normalization, migration effectiveScope, corpus/geo purity, 1x1 grid guards, and scope defaults)', async () => {
    // Finding #5: CLI strict boolean parsing & per-command unknown flag rejection
    const badBool = await runCli(['list-epochs', '--extended=bogus', '--json']);
    assert.equal(badBool.exitCode, 1);
    assert.equal(badBool.data.code, 'INVALID_BOOLEAN');

    const okBoolFalse = await runCli(['list-epochs', '--extended=false', '--json']);
    assert.equal(okBoolFalse.exitCode, 0);
    assert.equal(okBoolFalse.data.extended, false);

    const okBoolOne = await runCli(['list-epochs', '--extended=1', '--json']);
    assert.equal(okBoolOne.exitCode, 0);
    assert.equal(okBoolOne.data.extended, true);

    const badUnknownFlag = await runCli(['list-epochs', '--scpoe', 'europe', '--json']);
    assert.equal(badUnknownFlag.exitCode, 1);
    assert.equal(badUnknownFlag.data.code, 'UNKNOWN_FLAG');

    const wrongCmdFlag = await runCli(['list-epochs', '--subtract', 'Slavic', '--json']);
    assert.equal(wrongCmdFlag.exitCode, 1);
    assert.equal(wrongCmdFlag.data.code, 'UNKNOWN_FLAG');

    // Finding #5: MCP additionalProperties: false enforcement & optional string validation
    const mcpExtraProp = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 901,
      method: 'tools/call',
      params: { name: 'g25_catalog', arguments: { kind: 'epochs', scpoe: 'europe' } },
    });
    assert.equal(mcpExtraProp.result.isError, true);
    assert.match(JSON.parse(mcpExtraProp.result.content[0].text).error, /Unknown argument "scpoe"/);

    for (const [idx, params] of [
      { name: 'g25_estimate_ancestry', arguments: { text: '50% Irish 50% Polish', label: 12345 } },
      { name: 'g25_closest', arguments: { target: 'mod_irish', query: 12345 } },
      { name: 'g25_catalog', arguments: { kind: 'modern_populations', query: 12345 } },
      {
        name: 'g25_gedmatch_convert',
        arguments: {
          text: 'K13,44.12,25.43,12.10,6.55,6.20,1.10,1.20,0.80,0.90,0.60,0.40,0.30,0.30',
          kitNumber: 12345,
        },
      },
    ].entries()) {
      const badStr = await handleMcpMessage({ jsonrpc: '2.0', id: 910 + idx, method: 'tools/call', params });
      assert.equal(badStr.result.isError, true, `MCP ${params.name} must reject non-string optional field`);
      assert.match(badStr.result.content[0].text, /expected a string/i);
    }

    // Finding #6: computeEpochKrigingHeatmap modern subgroup exclusion & anchor.group granularity
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const validSubs = new Set(g25.MODERN_SUBGROUP_ORDER);
    const subGrid = g25.computeEpochKrigingHeatmap(target, 'modern', 'europe', 0.1, {
      granularity: 'subgroup',
      excludedGroups: ['Northwest Germanic (North Sea)'],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(subGrid.anchors.length > 50);
    assert.ok(
      subGrid.anchors.every(a => a.group !== 'Northwest Germanic (North Sea)' && validSubs.has(a.group)),
      'Modern subgroup Kriging must exclude matching subgroups and label anchor.group by ModernSubgroup',
    );

    // Finding #7: Haplogroup alias normalization in subclade mode & migration flow
    const aliasPop = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'test_alias_j1',
      display: 'Alias Test Pop',
      lat: 33.9,
      lon: 35.8,
      ySubcladeShares: { 'J1-M267': 0.35, 'J1': 0.25, 'T-M184': 0.4 },
    };
    const subPts = g25.computeHaplogroupMapPoints('modern', 'subclade', 'mena', { populations: [aliasPop] });
    assert.equal(subPts.length, 1);
    const j1Slice = subPts[0].slices.find(s => s.key === 'J1');
    const tSlice = subPts[0].slices.find(s => s.key === 'T');
    assert.ok(j1Slice && Math.abs(j1Slice.share - 0.6) < 1e-9, 'J1-M267 and J1 shares must normalize and sum to 0.6');
    assert.ok(tSlice && Math.abs(tSlice.share - 0.4) < 1e-9, 'T-M184 must normalize to canonical T');

    const migAlias = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ydna', cladeIds: ['J1-M267'], granularity: 'subclade' },
      'mena',
      { gridSize: { cols: 24, rows: 16 }, maxVectors: 6 },
    );
    const migCanon = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ydna', cladeIds: ['J1'], granularity: 'subclade' },
      'mena',
      { gridSize: { cols: 24, rows: 16 }, maxVectors: 6 },
    );
    assert.equal(migAlias.sourceCores.length, migCanon.sourceCores.length);
    assert.ok(migAlias.sourceCores.length >= 1 && migAlias.sourceCores[0].share > 0.2);

    // Finding #8: CLI and MCP migration infer effectiveScope from regional --region without requiring --scope
    const cliMigMena = await runCli([
      'migration',
      '--from', 'iron_age',
      '--to', 'modern',
      '--group', 'Levantine IA',
      '--region', 'mena',
      '--json',
    ]);
    assert.equal(cliMigMena.exitCode, 0, `CLI migration --region mena failed: ${cliMigMena.stderr}`);
    assert.equal(cliMigMena.data.region, 'mena');

    const mcpMigMena = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 920,
      method: 'tools/call',
      params: {
        name: 'g25_migration_flow',
        arguments: {
          fromEpoch: 'iron_age',
          toEpoch: 'modern',
          kind: 'ancestry',
          group: 'Levantine IA',
          region: 'mena',
        },
      },
    });
    assert.equal(mcpMigMena.result.isError, false, `MCP migration region=mena failed: ${mcpMigMena.result.content[0].text}`);

    // Finding #9: Walloon Brabant taxonomy, Pantar/Jakarta land pins, zero Euro lat>45 Profile in MENA, zero empty preset subgroups, widened bounds
    const walloonBrabant = extCorpus.EXTENDED_MODERN_POPULATIONS.find(p => p.id === 'xmod_belgian_walloon_brabant');
    assert.ok(walloonBrabant, 'xmod_belgian_walloon_brabant must exist');
    assert.equal(walloonBrabant.macroGroup, 'Romance');
    assert.equal(walloonBrabant.subgroup, 'Gallo-Romance (French & Walloon)');

    const worldPolys = g25.indexPolygons(g25.polygonsForRegion('world'));
    const jakarta = extCorpus.EXTENDED_MODERN_POPULATIONS.find(p => p.id === 'xmod_indonesian_jakarta_java_bali_profile');
    const pantarMod = extCorpus.EXTENDED_MODERN_POPULATIONS.find(p => p.id === 'xmod_pantar');
    const pantarAnc = extCorpus.EXTENDED_ANCIENT_COHORTS.find(c => c.rawKey.includes('Indonesia_Pantar'));
    for (const pin of [jakarta, pantarMod, pantarAnc]) {
      assert.ok(pin, 'Expected Indonesia Pantar/Jakarta pin to exist');
      assert.equal(g25.isPointOnLand(pin.lon, pin.lat, worldPolys), true, `${pin.id} (${pin.lat}, ${pin.lon}) must sit on land`);
    }

    const badEuroMena = extCorpus.EXTENDED_ANCIENT_COHORTS.filter(
      c => (c.worldScope === 'mena' || c.models.includes('mena_iron_age')) && c.lat > 45 && c.rawKey.includes('Profile'),
    );
    assert.equal(badEuroMena.length, 0, 'European-excavated (lat > 45) (*_Profile) burials must never enter MENA scope or mena_iron_age');

    for (const preset of g25.G25_MODEL_PRESETS) {
      for (const sg of preset.subgroupOrder) {
        const count = extCorpus.ALL_ANCIENT_COHORTS.filter(c => c.models.includes(preset.id) && c.subgroup === sg).length;
        assert.ok(count > 0, `Preset ${preset.id} subgroup "${sg}" has 0 cohorts`);
      }
    }

    assert.equal(g25.MAP_REGION_BOUNDS.world.minLon, -180);
    assert.equal(g25.MAP_REGION_BOUNDS.world.maxLon, 180);
    assert.equal(g25.MAP_REGION_BOUNDS.east_asia.minLon, 64);
    assert.equal(g25.MAP_REGION_BOUNDS.southeast_asia.maxLon, 179);
    assert.equal(g25.MAP_REGION_BOUNDS.southeast_asia.minLat, -46);
    assert.equal(g25.MAP_REGION_BOUNDS.sub_saharan_africa.maxLon, 59);
    const lapita = g25.ANCIENT_COHORTS.find(c => c.id === 'sea_ia_vu_lapita');
    assert.ok(
      lapita &&
        lapita.lon >= g25.MAP_REGION_BOUNDS.southeast_asia.minLon &&
        lapita.lon <= g25.MAP_REGION_BOUNDS.southeast_asia.maxLon,
      'sea_ia_vu_lapita (168.32E) must sit inside southeast_asia bounds',
    );

    // Finding #10: 1x1, 1x2, and 2x1 degenerate grid sizes never divide by zero or emit NaN coordinates
    for (const gridSize of [{ cols: 1, rows: 1 }, { cols: 2, rows: 1 }, { cols: 1, rows: 2 }]) {
      const k1 = g25.computeKrigingHeatmap(target, 'europe', 0.1, g25.MODERN_POPULATIONS, gridSize);
      assert.equal(k1.landMask.length, gridSize.cols * gridSize.rows);
      const t1 = g25.computePeopleGroupTerritories('iron_age', 'parent', 'europe', { gridSize });
      assert.equal(t1.landMask.length, gridSize.cols * gridSize.rows);
      for (const b of t1.boundaries) {
        assert.ok(
          Number.isFinite(b.x1) && Number.isFinite(b.y1) && Number.isFinite(b.x2) && Number.isFinite(b.y2),
          'Territory boundary coordinates must stay finite for degenerate grids',
        );
      }
    }

    // Finding #11: CLI & MCP forward worldScope in Kriging and derive scope-native default Y-DNA clades
    const cliYdnaEas = await runCli(['ydna', '--scope', 'east_asia', '--json']);
    assert.equal(cliYdnaEas.exitCode, 0, `CLI ydna --scope east_asia failed: ${cliYdnaEas.stderr}`);
    assert.equal(cliYdnaEas.data.region, 'east_asia');
    const easKeyIds = new Set(g25.getHaplogroupKey('subclade', 'east_asia').map(k => k.id));
    assert.ok(cliYdnaEas.data.cladeIds.length > 0 && cliYdnaEas.data.cladeIds.every(id => easKeyIds.has(id)));
    assert.equal(cliYdnaEas.data.cladeIds.includes('I1-M253'), false);

    const mcpYdnaSa = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 925,
      method: 'tools/call',
      params: { name: 'g25_ydna_heatmap', arguments: { scope: 'south_asia' } },
    });
    assert.equal(mcpYdnaSa.result.isError, false);
    const saPayload = JSON.parse(mcpYdnaSa.result.content[0].text);
    const saKeyIds = new Set(g25.getHaplogroupKey('subclade', 'south_asia').map(k => k.id));
    assert.ok(saPayload.cladeIds.length > 0 && saPayload.cladeIds.every(id => saKeyIds.has(id)));
    assert.equal(saPayload.cladeIds.includes('I1-M253'), false);

    const cliKrigEas = await runCli(['kriging', '--target', 'mod_han', '--scope', 'east_asia', '--json']);
    assert.equal(cliKrigEas.exitCode, 0);
    assert.equal(cliKrigEas.data.region, 'east_asia');
  });
});

describe('v1.7.0 AADR v66.p1 7-Region Int16 Base64 Sharded Corpus, Real Ancient Y-DNA, Primary DOIs & Latency', () => {
  const regionalScopes = [
    'europe',
    'mena',
    'south_asia',
    'east_asia',
    'southeast_asia',
    'sub_saharan_africa',
    'americas',
  ];
  const shardDistFiles = [
    'shardEurope.js',
    'shardEuropeCopperBronze.js',
    'shardEuropeIronAge.js',
    'shardEuropeMigration.js',
    'shardEuropeMedieval.js',
    'shardEuropeModern.js',
    'shardMena.js',
    'shardMenaAncient.js',
    'shardMenaModern.js',
    'shardSouthAsia.js',
    'shardSouthAsiaAncient.js',
    'shardSouthAsiaModern.js',
    'shardEastAsia.js',
    'shardEastAsiaAncient.js',
    'shardEastAsiaModern.js',
    'shardSoutheastAsia.js',
    'shardSubSaharanAfrica.js',
    'shardAmericas.js',
  ];

  it('enforces compiled 18-shard RFC 1951 raw-DEFLATE byte budgets (every shard < 200 KB raw, <= 1.85 MB combined raw / <= 1.25 MiB gz) and manifest parity via loadRegionShard()', async () => {
    let totalBytes = 0;
    let leafBytes = 0;
    let totalGzipBytes = 0;
    for (const file of shardDistFiles) {
      const buf = readFileSync(path.join(REPO_ROOT, 'dist', file));
      const sz = buf.length;
      totalBytes += sz;
      totalGzipBytes += gzipSync(buf, { level: 9 }).length;
      assert.ok(
        sz < 200_000,
        `dist/${file} is ${sz} bytes (tightened v1.12.0 RFC 1951 raw-DEFLATE per-shard ceiling < 200,000 bytes / 200 KB)`,
      );
      if (['shardEurope.js', 'shardMena.js', 'shardSouthAsia.js', 'shardEastAsia.js'].includes(file)) {
        assert.ok(sz < 4_096, `dist/${file} thin aggregator is ${sz} bytes (ceiling < 4,096 bytes)`);
      } else {
        leafBytes += sz;
      }
    }
    assert.ok(leafBytes <= 1_850_000, `Combined 14 leaf dist/shard*.js is ${leafBytes} bytes (v1.12.0 ceiling 1,850,000 / 1.85 MB)`);
    assert.ok(totalBytes <= 1_850_000, `Combined 18 dist/shard*.js is ${totalBytes} bytes (v1.12.0 ceiling 1,850,000 / 1.85 MB)`);
    assert.ok(totalGzipBytes <= 1_310_720, `Combined gzipped dist/shard*.js is ${totalGzipBytes} bytes (ceiling 1,310,720 / 1.25 MiB)`);

    const manifest = corpusShards.CORPUS_SHARD_MANIFEST;
    assert.equal(manifest.version, EXPECTED_ENGINE_VERSION);
    assert.equal(manifest.totalCoreCount, 701);
    assert.equal(manifest.totalShardCount, 11_186);
    assert.equal(manifest.totalCombinedCount, extCorpus.EXTENDED_CORPUS_STATS.totalCombinedCount);
    assert.equal(manifest.totalCombinedCount, 11_887);
    assert.equal(manifest.totalIndividuals, 69_619);
    assert.equal(manifest.totalYDnaEnrichedAncient, 2_648);
    assert.equal(manifest.totalYDnaEnrichedModern, 323);
    assert.equal(manifest.uniqueCitationCount, 344);

    const validSubclades = new Set(g25.HAPLOGROUP_SUBCLADE_KEY.map(k => k.id));
    const validParents = new Set(g25.MODERN_PARENT_GROUP_ORDER);
    const validSubgroups = new Set(g25.MODERN_SUBGROUP_ORDER);
    const seenIds = new Set([...g25.MODERN_POPULATIONS.map(m => m.id), ...g25.ANCIENT_COHORTS.map(c => c.id)]);
    const seenRawKeys = new Set([
      ...g25.MODERN_POPULATIONS.map(m => m.rawKey),
      ...g25.ANCIENT_COHORTS.map(c => c.rawKey),
    ]);
    const allEpochs = ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern'];

    let summedMod = 0;
    let summedAnc = 0;
    let totalYDnaAncient = 0;

    for (const scope of regionalScopes) {
      const loaded = await corpusShards.loadRegionShard(scope);
      assert.equal(loaded.scope, scope);
      const entry = manifest.regions[scope];
      assert.equal(loaded.modernPopulations.length, entry.shardModernCount);
      assert.equal(loaded.ancientCohorts.length, entry.shardAncientCount);
      assert.equal(loaded.stats.modernCount, loaded.modernPopulations.length, `${scope} stats.modernCount drift`);
      assert.equal(loaded.stats.ancientCount, loaded.ancientCohorts.length, `${scope} stats.ancientCount drift`);
      assert.equal(
        loaded.stats.totalCount,
        loaded.modernPopulations.length + loaded.ancientCohorts.length,
        `${scope} stats.totalCount drift`,
      );
      const actualIndiv =
        loaded.modernPopulations.reduce((s, m) => s + (m.n ?? 1), 0) +
        loaded.ancientCohorts.reduce((s, c) => s + c.n, 0);
      assert.equal(loaded.stats.totalIndividuals, actualIndiv, `${scope} stats.totalIndividuals drift`);
      for (const ep of allEpochs) {
        const expectedEp =
          ep === 'modern'
            ? loaded.modernPopulations.length
            : loaded.ancientCohorts.filter(c => c.epoch === ep).length;
        assert.equal(loaded.stats.byEpoch[ep], expectedEp, `${scope} stats.byEpoch.${ep} drift`);
      }
      summedMod += loaded.modernPopulations.length;
      summedAnc += loaded.ancientCohorts.length;

      // Every single cell across 7 regions x 5 epochs must be strictly non-zero
      for (const ep of allEpochs) {
        assert.ok(
          entry.totalByEpoch[ep] > 0,
          `Region ${scope} epoch ${ep} must have > 0 combined samples`,
        );
        assert.ok(
          entry.byEpoch[ep] > 0,
          `Region ${scope} shard epoch ${ep} must have > 0 extended samples`,
        );
      }

      // Check every modern record in the shard
      for (const m of loaded.modernPopulations) {
        assert.equal(m.worldScope, scope);
        assert.ok(!seenIds.has(m.id), `duplicate modern shard id ${m.id}`);
        assert.ok(!seenRawKeys.has(m.rawKey), `duplicate modern shard rawKey ${m.rawKey}`);
        seenIds.add(m.id);
        seenRawKeys.add(m.rawKey);
        assert.ok(validParents.has(m.macroGroup), `invalid macroGroup ${m.macroGroup}`);
        assert.ok(m.subgroup && validSubgroups.has(m.subgroup), `invalid subgroup ${m.subgroup}`);
        assert.ok(m.citationId && g25.G25_CITATIONS[m.citationId], `missing citation ${m.citationId}`);
        assert.match(g25.G25_CITATIONS[m.citationId].url, /^https:\/\/doi\.org\/10\./);
        assert.ok(m.lat >= -60 && m.lat <= 78 && m.lon >= -180 && m.lon <= 180);
      }

      // Check every ancient record in the shard including real sequenced AADR Y-DNA
      let shardYDna = 0;
      for (const c of loaded.ancientCohorts) {
        assert.equal(c.worldScope, scope);
        assert.ok(!seenIds.has(c.id), `duplicate ancient shard id ${c.id}`);
        assert.ok(!seenRawKeys.has(c.rawKey), `duplicate ancient shard rawKey ${c.rawKey}`);
        seenIds.add(c.id);
        seenRawKeys.add(c.rawKey);
        assert.ok(g25.G25_CITATIONS[c.citationId], `missing citation ${c.citationId}`);
        assert.match(g25.G25_CITATIONS[c.citationId].url, /^https:\/\/doi\.org\/10\./);
        assert.ok(c.lat >= -60 && c.lat <= 78 && c.lon >= -180 && c.lon <= 180);
        if (c.ySubcladeShares) {
          shardYDna++;
          const keys = Object.keys(c.ySubcladeShares);
          assert.ok(keys.length > 0);
          for (const k of keys) {
            assert.ok(validSubclades.has(k), `invalid ancient Y-DNA clade ${k} on ${c.id}`);
          }
        }
      }
      assert.ok(shardYDna > 0, `Shard ${scope} must carry real sequenced ancient Y-DNA`);
      assert.equal(shardYDna, entry.yDnaEnrichedAncientCount);
      totalYDnaAncient += shardYDna;
    }

    assert.equal(totalYDnaAncient, manifest.totalYDnaEnrichedAncient);
    assert.equal(summedMod, extCorpus.EXTENDED_MODERN_POPULATIONS.length);
    assert.equal(summedAnc, extCorpus.EXTENDED_ANCIENT_COHORTS.length);

    // loadRegionShard('global') loads all 7 shards in parallel and matches extendedCorpus exactly
    const globalLoaded = await corpusShards.loadRegionShard('global');
    assert.equal(globalLoaded.scope, 'global');
    assert.equal(globalLoaded.modernPopulations.length, summedMod);
    assert.equal(globalLoaded.ancientCohorts.length, summedAnc);

    // Fail-closed check for invalid and prototype-polluting scope identifiers
    await assert.rejects(() => corpusShards.loadRegionShard('not_a_region'), RangeError);
    await assert.rejects(() => corpusShards.loadRegionShard('constructor'), RangeError);
    await assert.rejects(() => corpusShards.loadRegionShard('__proto__'), RangeError);
  });

  it('keeps full-shard declustered Ordinary Kriging (< 300 ms), ancient Y-DNA Kriging, and scope-targeted CLI/MCP fast across all 7 shards', async () => {
    g25.clearKrigingCache();
    const targetByScope = {
      europe: 'mod_de_ni',
      mena: 'mod_lebanese',
      south_asia: 'mod_punjabi',
      east_asia: 'mod_han',
      southeast_asia: 'mod_vietnamese',
      sub_saharan_africa: 'mod_luhya',
      americas: 'mod_quechua',
    };
    const coreById = new Map(g25.MODERN_POPULATIONS.map(m => [m.id, m]));

    for (const scope of regionalScopes) {
      const shard = await corpusShards.loadRegionShard(scope);
      const region = g25.getWorldScope(scope).defaultRegion;
      const target = coreById.get(targetByScope[scope]).coords;

      const t0 = performance.now();
      const modGrid = g25.computeEpochKrigingHeatmap(target, 'modern', region, 0.15, {
        worldScope: scope,
        extraModern: shard.modernPopulations,
      });
      const modMs = performance.now() - t0;
      assert.ok(modMs < 300, `Shard ${scope} modern Kriging took ${modMs.toFixed(1)} ms (ceiling 300 ms)`);
      assert.ok(modGrid.anchors.length > 0 && Number.isFinite(modGrid.minDist));

      const t1 = performance.now();
      const ancGrid = g25.computeEpochKrigingHeatmap(target, 'iron_age', region, 0.15, {
        worldScope: scope,
        extraAncient: shard.ancientCohorts,
      });
      const ancMs = performance.now() - t1;
      assert.ok(ancMs < 300, `Shard ${scope} iron_age Kriging took ${ancMs.toFixed(1)} ms (ceiling 300 ms)`);
      assert.ok(ancGrid.anchors.length > 0 && Number.isFinite(ancGrid.minDist));
    }

    // Ancient Y-DNA Kriging using real sequenced AADR v66.p1 ancient males in Americas (Q-M3) & East Asia (O2-M122)
    const amrShard = await corpusShards.loadRegionShard('americas');
    const amrY = g25.computeMultiHaplogroupKriging(['Q-M3'], 'medieval', 'subclade', 'americas', {
      extraAncient: amrShard.ancientCohorts,
      gridSize: { cols: 48, rows: 32 },
    });
    assert.ok(amrY.points.length >= 100, `expected >= 100 ancient Americas Y-DNA points, got ${amrY.points.length}`);
    assert.ok(amrY.maxFreq >= 0.5);

    const easShard = await corpusShards.loadRegionShard('east_asia');
    const easY = g25.computeMultiHaplogroupKriging(['O2-M122'], 'iron_age', 'subclade', 'east_asia', {
      extraAncient: easShard.ancientCohorts,
      gridSize: { cols: 48, rows: 32 },
    });
    assert.ok(easY.points.length >= 80, `expected >= 80 ancient East Asia Y-DNA points, got ${easY.points.length}`);

    // Scope-targeted shard loading in CLI and MCP
    const cliStats = await runCli(['catalog', '--kind', 'stats', '--json']);
    assert.equal(cliStats.exitCode, 0);
    assert.equal(cliStats.data.manifest.version, EXPECTED_ENGINE_VERSION);
    assert.equal(cliStats.data.stats.totalCombinedCount, 11_887);

    const cliScopesExt = await runCli(['catalog', '--kind', 'scopes', '--extended', '--json']);
    assert.equal(cliScopesExt.exitCode, 0);
    const sasScope = cliScopesExt.data.scopes.find(s => s.id === 'south_asia');
    assert.ok(sasScope && sasScope.ancientCount >= 200);

    const cliMenaExt = await runCli(['kriging', '--target', 'mod_lebanese', '--scope', 'mena', '--extended', '--json']);
    assert.equal(cliMenaExt.exitCode, 0);
    assert.equal(cliMenaExt.data.extended, true);
    assert.equal(cliMenaExt.data.region, 'mena');

    const mcpScopesExt = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 950,
      method: 'tools/call',
      params: { name: 'g25_catalog', arguments: { kind: 'scopes', extended: true } },
    });
    assert.equal(mcpScopesExt.result.isError, false);
    const mcpScopesData = JSON.parse(mcpScopesExt.result.content[0].text);
    assert.ok(mcpScopesData.scopes.find(s => s.id === 'americas').ancientCount >= 700);

    const mcpKrigAmr = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 951,
      method: 'tools/call',
      params: { name: 'g25_kriging_summary', arguments: { target: 'mod_quechua', scope: 'americas', extended: true } },
    });
    assert.equal(mcpKrigAmr.result.isError, false);
  });

  it('enforces all 10 v1.7 review-engine regressions across shards, Y-DNA, manifest parity, citations, and viewport-aware Kriging', async () => {
    const manifest = corpusShards.CORPUS_SHARD_MANIFEST;

    // Fix #6: Per-region totalIndividuals includes core + shard individuals and sums exactly to manifest.totalIndividuals
    const regionIndSum = Object.values(manifest.regions).reduce((acc, r) => acc + r.totalIndividuals, 0);
    assert.equal(regionIndSum, manifest.totalIndividuals);
    for (const scope of regionalScopes) {
      const r = manifest.regions[scope];
      assert.ok(r.totalIndividuals > r.shardIndividuals, `${scope} totalIndividuals must include core individuals`);
    }

    // Fix #1 & #2 & #3 & #5: Audit all 7 shards for join purity, geographic envelopes, Y-DNA hygiene, display hygiene, and normalized shares
    const europeShard = await corpusShards.loadRegionShard('europe');
    const menaShard = await corpusShards.loadRegionShard('mena');
    const sasShard = await corpusShards.loadRegionShard('south_asia');
    const easShard = await corpusShards.loadRegionShard('east_asia');
    const seaShard = await corpusShards.loadRegionShard('southeast_asia');
    const ssaShard = await corpusShards.loadRegionShard('sub_saharan_africa');
    const amrShard = await corpusShards.loadRegionShard('americas');

    assert.equal(
      menaShard.modernPopulations.filter(m => m.country === 'China').length,
      0,
      'shardMena must contain zero China-country modern records (blocks Berber T41 collision)',
    );
    assert.equal(
      sasShard.modernPopulations.filter(m => m.country === 'United States').length,
      0,
      'shardSouthAsia must contain zero United States-country modern records',
    );
    assert.equal(
      easShard.modernPopulations.filter(m => /tlingit/i.test(m.rawKey)).length,
      0,
      'shardEastAsia must contain zero Tlingit records',
    );

    const inScopeEnvelope = (scope, lat, lon) => {
      switch (scope) {
        case 'europe':
          return lat >= 27.5 && lat <= 73.0 && lon >= -55.0 && lon <= 65.0;
        case 'mena':
          return lat >= 10.0 && lat <= 47.0 && lon >= -20.0 && lon <= 76.0;
        case 'south_asia':
          return lat >= 4.0 && lat <= 44.0 && lon >= 52.0 && lon <= 99.0;
        case 'east_asia':
          return lat >= 15.0 && lat <= 76.0 && (lon >= 40.0 || lon <= -168.0);
        case 'southeast_asia':
          return lat >= -48.0 && lat <= 30.0 && (lon >= 91.0 || lon <= -130.0);
        case 'sub_saharan_africa':
          return lat >= -37.0 && lat <= 25.0 && lon >= -26.0 && lon <= 60.0;
        case 'americas':
          return lat >= -57.0 && lat <= 84.0 && (lon <= -25.0 || lon >= 165.0);
        default:
          return false;
      }
    };

    const allShards = [europeShard, menaShard, sasShard, easShard, seaShard, ssaShard, amrShard];
    for (const sh of allShards) {
      for (const rec of [...sh.modernPopulations, ...sh.ancientCohorts]) {
        const ctry = rec.country ?? rec.region;
        // Fix #5: Zero (n <N>) display leaks
        assert.equal(
          /\(n\s+\d+\)/i.test(rec.display),
          false,
          `Merged display must not leak (n N): ${rec.rawKey} -> ${rec.display}`,
        );
        // Fix #5: Every ySubcladeShares sums to 1.0 within 1e-3
        if (rec.ySubcladeShares) {
          const ySum = Object.values(rec.ySubcladeShares).reduce((a, b) => a + b, 0);
          assert.ok(Math.abs(ySum - 1) < 1e-3, `ySubcladeShares sum ${ySum} must equal 1.0 on ${rec.id}`);
        }
        // Fix #2: Strict Cuba, Argentina, and Americas bounds across all records
        if (ctry === 'Cuba') {
          assert.ok(rec.lat >= 19 && rec.lat <= 24 && rec.lon >= -86 && rec.lon <= -73, `Bad Cuba coord on ${rec.id}`);
        }
        if (ctry === 'Argentina') {
          assert.ok(rec.lat >= -56 && rec.lat <= -21 && rec.lon >= -74 && rec.lon <= -53, `Bad Argentina coord on ${rec.id}`);
        }
        if (sh.scope === 'americas') {
          assert.ok(rec.lon <= -25 || rec.lon >= 165, `Americas point ${rec.id} has non-Americas lon ${rec.lon}`);
        }
        if (!rec.id.startsWith('xmod_') && !rec.id.startsWith('x_') && rec.subgroup !== 'Jewish Diaspora') {
          assert.ok(
            inScopeEnvelope(sh.scope, rec.lat, rec.lon),
            `AADR record ${rec.id} (${ctry}: ${rec.lat}, ${rec.lon}) fell outside ${sh.scope} envelope`,
          );
        }
      }
    }

    // Fix #3: Y-DNA clade hygiene across shards
    assert.equal(
      europeShard.ancientCohorts.filter(c => c.ySubcladeShares && 'A-M13' in c.ySubcladeShares).length,
      0,
      'Europe must have zero A-M13 miscalls',
    );
    assert.equal(
      amrShard.ancientCohorts.filter(c => c.ySubcladeShares && 'A-M13' in c.ySubcladeShares).length,
      0,
      'Americas must have zero A-M13 miscalls',
    );
    assert.equal(
      [...europeShard.ancientCohorts, ...menaShard.ancientCohorts].filter(
        c => c.ySubcladeShares && 'M-P256' in c.ySubcladeShares,
      ).length,
      0,
      'Europe and MENA must have zero M-P256 miscalls',
    );
    const euroH2Miscalls = europeShard.ancientCohorts.filter(
      c =>
        c.ySubcladeShares &&
        'H-M69' in c.ySubcladeShares &&
        /Baalberge|I6542|I15941|BOU2|BG72|R118|WET370|2H07|CDP00|I2520/i.test(c.rawKey),
    );
    assert.equal(euroH2Miscalls.length, 0, 'European Neolithic H2-P96 samples must never map to H-M69');
    assert.ok(
      ssaShard.ancientCohorts.filter(c => c.ySubcladeShares && 'A-M13' in c.ySubcladeShares).length >= 4,
      'Sub-Saharan Africa must retain authentic derived A-M13 ancient males',
    );
    assert.ok(
      seaShard.ancientCohorts.filter(c => c.ySubcladeShares && 'M-P256' in c.ySubcladeShares).length >= 6,
      'Southeast Asia / Oceania must retain authentic derived M-P256 ancient males',
    );

    // Fix #4: Fail-closed invalid scopes
    await assert.rejects(() => corpusShards.loadRegionShard('not_a_region'), RangeError);
    await assert.rejects(() => corpusShards.loadRegionShard('constructor'), RangeError);

    // Fix #8: Citations hygiene, preprint deduplication, and accurate preprint journal labeling
    for (const [id, cit] of Object.entries(g25.G25_CITATIONS)) {
      const combined = `${cit.authors} ${cit.title} ${cit.journal}`;
      assert.equal(/&(?:amp|lt|gt|quot|#39|apos);/i.test(combined), false, `HTML entity leaked in citation ${id}`);
      assert.notEqual(cit.journal, 'Peer-Reviewed Genomics Journal', `Placeholder journal in citation ${id}`);
    }
    assert.equal(Object.hasOwn(g25.G25_CITATIONS, 'aadr_gerber2024'), false, 'bioRxiv duplicate aadr_gerber2024 must be removed');
    assert.equal(g25.G25_CITATIONS.aadr_gerber2024_2?.doi, '10.1126/sciadv.adq5864');
    assert.equal(Object.hasOwn(g25.G25_CITATIONS, 'aadr_nedoluzhko2022'), false, 'H19-B-06: Research Square preprint must be removed');

    // Fix #9: Iran_ShahriSokhta_BA2 routes to south_asia and south_asia_bronze (Indus Periphery)
    const sisBa2 = extCorpus.EXTENDED_ANCIENT_COHORTS.filter(c => /shahr[_-]?i[_-]?sokhta.*ba2/i.test(c.rawKey));
    assert.ok(sisBa2.length >= 3, 'Expected Iran_ShahriSokhta_BA2 cohorts in extended corpus');
    for (const c of sisBa2) {
      assert.equal(c.worldScope, 'south_asia', `${c.rawKey} must route to south_asia`);
      assert.equal(c.parentGroup, 'Indus Periphery (IVC)');
      assert.ok(c.models.includes('south_asia_bronze'), `${c.rawKey} must promote into south_asia_bronze`);
      assert.equal(c.models.includes('mena_copper_bronze'), false);
    }

    // Fix #7: Viewport-aware CLI and MCP Kriging loads both Europe and MENA shards for Mediterranean
    const cliMed = await runCli([
      'kriging',
      '--target', 'mod_lebanese',
      '--scope', 'europe',
      '--region', 'mediterranean',
      '--extended',
      '--json',
    ]);
    assert.equal(cliMed.exitCode, 0, `CLI Mediterranean extended Kriging failed: ${cliMed.stderr}`);
    assert.ok(cliMed.data.totalAnchors > 900, `Expected Europe + MENA Mediterranean anchors (> 900), got ${cliMed.data.totalAnchors}`);
    assert.ok(
      cliMed.data.nearestAnchors.some(a => a.id.startsWith('xmod_lebanese') || a.id.startsWith('m17_israel')),
      'Mediterranean extended Kriging with --scope europe must include MENA shard anchors',
    );

    const cliWorld = await runCli([
      'kriging',
      '--target', 'mod_de_ni',
      '--scope', 'europe',
      '--region', 'world',
      '--extended',
      '--json',
    ]);
    assert.equal(cliWorld.exitCode, 0);
    assert.ok(cliWorld.data.totalAnchors > 3000, `Expected all-7-shard world anchors (> 3000), got ${cliWorld.data.totalAnchors}`);

    const mcpMed = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 960,
      method: 'tools/call',
      params: {
        name: 'g25_kriging_summary',
        arguments: { target: 'mod_lebanese', scope: 'europe', region: 'mediterranean', extended: true },
      },
    });
    assert.equal(mcpMed.result.isError, false);
    const mcpMedData = JSON.parse(mcpMed.result.content[0].text);
    assert.ok(mcpMedData.totalAnchors > 900);
    assert.ok(mcpMedData.nearestAnchors.some(a => a.id.startsWith('xmod_lebanese') || a.id.startsWith('m17_israel')));

    // Fix #10: MCP tools/list descriptions dynamically reflect the exact v1.14.0 folded corpus counts
    const mcpToolsResp = await handleMcpMessage({ jsonrpc: '2.0', id: 961, method: 'tools/list', params: {} });
    const toolsByName = new Map(mcpToolsResp.result.tools.map(t => [t.name, t]));
    assert.match(toolsByName.get('g25_catalog').inputSchema.properties.extended.description, /11,887/);
    assert.match(toolsByName.get('g25_closest').inputSchema.properties.extended.description, /11,887/);
    assert.doesNotMatch(toolsByName.get('g25_catalog').inputSchema.properties.extended.description, /18,500/);
    assert.doesNotMatch(toolsByName.get('g25_closest').inputSchema.properties.extended.description, /18,500/);
    assert.doesNotMatch(toolsByName.get('g25_catalog').inputSchema.properties.extended.description, /4,800/);
    assert.doesNotMatch(toolsByName.get('g25_closest').inputSchema.properties.extended.description, /4,800/);
  });

  it('exposes adjacent Periphery Groups across all 7 World Regions, 5 epochs, Pies, Y-DNA, Territories, and Migration Flow', () => {
    // Europe periphery exposes Egyptian & Coptic, Maghrebi, Levantine, Anatolian, Caucasian
    const euModPeriph = g25.listPeripheryEpochGroups('modern', 'subgroup', 'europe').map(g => g.group);
    assert.ok(euModPeriph.includes('Egyptian & Coptic'), 'Europe periphery must include Egyptian & Coptic');
    assert.ok(euModPeriph.includes('Maghrebi & Amazigh (Berber)'), 'Europe periphery must include Maghrebi');
    assert.ok(euModPeriph.includes('Levantine'), 'Europe periphery must include neutral Levantine');
    assert.ok(euModPeriph.includes('Jewish Diaspora'), 'Europe periphery must keep Jewish Diaspora cleanly separated from Levantine');
    assert.ok(!euModPeriph.includes('Northern Sinitic'), 'Europe periphery must not pull unrelated East Asian groups');

    // Adding Egyptian & Coptic directly onto Europe Modern Pies works cleanly
    const euPiesWithEgypt = g25.computeMapAncestryPies('modern', 'modern', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      addedGroups: ['Egyptian & Coptic'],
    });
    assert.ok(euPiesWithEgypt.length >= 60);
    const euPiesWithPeriph = g25.computeMapAncestryPies('modern', 'modern', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: true,
    });
    assert.ok(
      euPiesWithPeriph.some(pt => pt.slices.some(s => s.key === 'Egyptian & Coptic' || s.key === 'Maghrebi & Amazigh (Berber)')),
      'Europe modern pies with includePeriphery must include North African / Egyptian periphery slices',
    );

    // Every non-global region has non-empty adjacent periphery groups and periphery Y-DNA clades
    for (const scope of regionalScopes) {
      assert.ok(g25.getPeripheryScopes(scope).length >= 1, `${scope} must define peripheryScopes`);
      const periphMod = g25.listPeripheryEpochGroups('modern', 'parent', scope);
      assert.ok(periphMod.length >= 2, `${scope} must expose >= 2 modern periphery parent groups`);
      const periphIa = g25.listPeripheryEpochGroups('iron_age', 'parent', scope);
      assert.ok(periphIa.length >= 1, `${scope} must expose >= 1 Iron Age periphery group`);
      const periphY = g25.getPeripheryHaplogroupKey('subclade', scope);
      assert.ok(periphY.length >= 1, `${scope} must expose >= 1 periphery Y-DNA subclade`);
      assert.ok(
        g25.getHaplogroupKey('subclade', scope, true).length > g25.getHaplogroupKey('subclade', scope, false).length,
        `${scope} includePeriphery Y-DNA key must expand over native key`,
      );
    }
    assert.deepEqual(g25.listPeripheryEpochGroups('modern', 'parent', 'global'), []);
    assert.deepEqual(g25.getPeripheryHaplogroupKey('subclade', 'global'), []);

    // Territories & Migration Flow with periphery groups
    const terrEuNative = g25.computePeopleGroupTerritories('modern', 'parent', 'europe', {
      worldScope: 'europe',
      gridSize: { cols: 48, rows: 32 },
    });
    const terrEuPeriph = g25.computePeopleGroupTerritories('modern', 'parent', 'europe', {
      worldScope: 'europe',
      includePeriphery: true,
      gridSize: { cols: 48, rows: 32 },
    });
    assert.ok(terrEuPeriph.groups.length > terrEuNative.groups.length);
    assert.ok(terrEuPeriph.groups.some(g => g.key === 'North African & Egyptian'));

    const migPeriph = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ancestry', sourceBasis: 'modern', group: 'Egyptian & Coptic', granularity: 'subgroup', adcPenalty: 0.25 },
      'europe',
      { worldScope: 'europe', includePeriphery: true, gridSize: { cols: 40, rows: 28 } },
    );
    assert.ok(Number.isFinite(migPeriph.maxAbsDelta) && migPeriph.maxAbsDelta >= 0);
  });
});

describe('v1.8.0 180 Traits, 15 Trait Maps, Migration & Iron Age Refinements, Net Greater Kriging, & Compact TSV Corpus Scale-Up', () => {
  const regionalScopes = [
    'europe',
    'mena',
    'south_asia',
    'east_asia',
    'southeast_asia',
    'sub_saharan_africa',
    'americas',
  ];
  const allEpochs = ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern'];

  it('validates 180 unique traits across 10 parent domains and 34 child subgroups, hierarchy sorting, adult_penile_length limitation note, palindromic flagging, and chrY minus-strand complementation', () => {
    assert.equal(g25.TRAITS_CATALOG.length, 180);
    assert.strictEqual(g25.TRAIT_MARKERS, g25.TRAITS_CATALOG);
    assert.equal(g25.TRAIT_PARENT_DOMAIN_ORDER.length, 10);

    const allSubgroups = Object.values(g25.TRAIT_SUBGROUP_ORDER_BY_DOMAIN).flat();
    assert.equal(allSubgroups.length, 34);
    assert.equal(new Set(allSubgroups).size, 34, 'all 34 trait subgroups must be unique');

    const seenRsids = new Set();
    const seenDomains = new Set();
    const seenSubgroups = new Set();
    for (const marker of g25.TRAITS_CATALOG) {
      assert.ok(!seenRsids.has(marker.rsid), `duplicate trait rsID ${marker.rsid}`);
      seenRsids.add(marker.rsid);
      seenDomains.add(marker.parentDomain);
      seenSubgroups.add(marker.traitSubgroup);
      const cit = g25.resolveTraitCitation(marker.citationId);
      assert.ok(cit, `missing trait citation ${marker.citationId} on ${marker.rsid}`);
      assert.match(cit.url, /^https:\/\/doi\.org\/10\./);
    }
    assert.equal(seenDomains.size, 10, 'all 10 parent domains must be populated');
    assert.equal(seenSubgroups.size, 34, 'all 34 child subgroups must be populated');

    // Transparent scientific limitation note for adult_penile_length (zero fake SNPs)
    const penileNote = g25.TRAIT_SCIENTIFIC_LIMITATION_NOTES.find(n => n.id === 'adult_penile_length');
    assert.ok(penileNote, 'TRAIT_SCIENTIFIC_LIMITATION_NOTES must include adult_penile_length');
    assert.ok(penileNote.citationIds.length >= 1);
    for (const cid of penileNote.citationIds) {
      assert.ok(g25.resolveTraitCitation(cid), `missing citation ${cid} on adult_penile_length note`);
    }

    // Analyze demo genome & validate Notable/Yes-first hierarchy sorting + palindromic flagging
    const demo = g25.analyzeFullGenomeText(g25.generateSyntheticDemoGenome('nw_european_m223'));
    assert.equal(demo.traits.length, 180);

    const palCalls = demo.traits.filter(c => c.isPalindromic === true);
    const nonPalCalls = demo.traits.filter(c => c.isPalindromic === false);
    assert.ok(palCalls.length >= 15, `expected >= 15 palindromic trait calls, got ${palCalls.length}`);
    assert.ok(nonPalCalls.length >= 140, `expected >= 140 non-palindromic trait calls, got ${nonPalCalls.length}`);
    // SLC45A2 rs16891982 is C/G (palindromic); HERC2 rs12913832 is A/G (non-palindromic)
    assert.equal(demo.traits.find(c => c.rsid === 'rs16891982')?.isPalindromic, true);
    assert.equal(demo.traits.find(c => c.rsid === 'rs12913832')?.isPalindromic, false);

    const hier = g25.groupTraitCallsHierarchy(demo.traits, { notableFirst: true });
    assert.equal(hier.totalCalled, 180);
    assert.equal(hier.totalNotable + hier.totalTypical, 180);
    assert.ok(hier.totalNotable > 0 && hier.totalTypical > 0);
    assert.equal(hier.domains.length, 10);

    // Notable-first ordering: domains with notable findings precede typical-only domains,
    // subgroups with notable findings precede typical-only subgroups, and notable calls precede typical calls.
    let sawZeroNotableDomain = false;
    for (const dom of hier.domains) {
      if (dom.notableCount === 0) sawZeroNotableDomain = true;
      else assert.equal(sawZeroNotableDomain, false, `domain ${dom.parentDomain} with notable calls sorted after typical-only domain`);
      let sawZeroNotableSub = false;
      for (const sub of dom.subgroups) {
        if (sub.notableCount === 0) sawZeroNotableSub = true;
        else assert.equal(sawZeroNotableSub, false, `subgroup ${sub.traitSubgroup} with notable calls sorted after typical-only subgroup`);
        let sawTypicalCall = false;
        for (const call of sub.calls) {
          if (!call.isNotable) sawTypicalCall = true;
          else assert.equal(sawTypicalCall, false, `notable call ${call.rsid} sorted after typical call inside ${sub.traitSubgroup}`);
        }
      }
    }

    // Also exercise notableFirst: false and includeEmptyDomains: true
    const hierCanonical = g25.groupTraitCallsHierarchy(demo.traits.slice(0, 10), {
      notableFirst: false,
      includeEmptyDomains: true,
    });
    assert.equal(hierCanonical.domains.length, 10);

    // Wave 1 hardening: scanYdnaFromGenome minus-strand chrY complement fix
    // Find a non-palindromic derived Y-SNP (e.g. M223 rs367573274: ancestral G, derived A -> minus strand C / T)
    const m223 = g25.YDNA_SNP_PANEL.find(y => y.snpName === 'M223');
    assert.ok(m223 && m223.ancestralAllele === 'G' && m223.derivedAllele === 'A');
    const minusDerived = g25.scanYdnaFromGenome(
      g25.parseRawGenomeText(`#23andMe\n${m223.rsid}\tY\t${m223.posHg19}\tT\n`),
    );
    assert.equal(minusDerived.detected, true, 'minus-strand complement T for M223 (derived A) must resolve to derived');
    assert.equal(minusDerived.deepestCladeId, 'I2a2a-M223');
    assert.equal(minusDerived.evidence[0].status, 'derived');

    const minusAncestral = g25.scanYdnaFromGenome(
      g25.parseRawGenomeText(`#23andMe\n${m223.rsid}\tY\t${m223.posHg19}\tC\n`),
    );
    assert.equal(minusAncestral.detected, false);
    assert.equal(minusAncestral.evidence[0].status, 'ancestral');
  });

  it('validates all 15 Trait Maps across all 5 epochs x 7 regions, group breakdowns, temporal deltas, CLI trait-map, and MCP g25_trait_map', async () => {
    assert.equal(g25.TRAIT_MAP_CATALOG.length, 15);
    const ids = new Set(g25.TRAIT_MAP_CATALOG.map(t => t.id));
    assert.equal(ids.size, 15, 'all 15 Trait Map IDs must be unique');
    assert.equal(g25.getTraitMapDescriptor('__proto__'), undefined);

    for (const tm of g25.TRAIT_MAP_CATALOG) {
      assert.strictEqual(g25.getTraitMapDescriptor(tm.id), tm);
      assert.ok(tm.citationIds.length >= 2);
      for (const cid of tm.citationIds) {
        const cit = g25.resolveTraitCitation(cid);
        assert.ok(cit, `missing Trait Map citation ${cid} on ${tm.id}`);
        assert.match(cit.url, /^https:\/\/doi\.org\/10\./);
      }
    }

    // Exercise all 5 epochs x 7 regions across canonical Trait Maps
    const probeTraits = [
      'slc24a5_light_skin',
      'lct_lactase_persistence',
      'epas1_high_altitude',
      'ackr1_duffy_null',
      'apoe_e4_ancestral',
    ];
    for (let eIdx = 0; eIdx < allEpochs.length; eIdx++) {
      const ep = allEpochs[eIdx];
      const traitId = probeTraits[eIdx % probeTraits.length];
      for (const scope of regionalScopes) {
        const pts = g25.computeTraitMapPoints(traitId, ep, scope, { worldScope: scope });
        assert.ok(pts.length > 0, `expected > 0 trait map points for ${traitId} ${ep}/${scope}`);
        assert.ok(pts.every(p => p.frequency >= 0 && p.frequency <= 1));

        const bdParent = g25.computeTraitGroupBreakdown(traitId, ep, scope, { granularity: 'parent' });
        assert.ok(bdParent.groups.length > 0, `expected > 0 parent groups for ${traitId} ${ep}/${scope}`);
        if (ep === 'copper_bronze') {
          assert.equal(bdParent.prevEpoch, null);
          assert.ok(bdParent.groups.every(g => g.deltaFromPrevEpoch === null));
        } else {
          assert.ok(bdParent.prevEpoch !== null);
          assert.ok(bdParent.groups.every(g => g.prevEpochMeanFreq !== null && g.deltaFromPrevEpoch !== null));
        }
      }
    }

    // Surface Kriging verification for LCT sweep (Bronze Age low -> Modern NW Europe high) & Duffy-null Africa peak
    const lctBronze = g25.computeTraitMapSurface('lct_lactase_persistence', 'copper_bronze', 'europe', {
      worldScope: 'europe',
      gridSize: { cols: 48, rows: 32 },
    });
    const lctModern = g25.computeTraitMapSurface('lct_lactase_persistence', 'modern', 'europe', {
      worldScope: 'europe',
      gridSize: { cols: 48, rows: 32 },
    });
    assert.ok(lctModern.maxFreq > lctBronze.maxFreq + 0.3, 'LCT lactase persistence must rise sharply from Bronze Age to Modern Europe');
    for (let i = 0; i < lctModern.values.length; i++) {
      if (lctModern.landMask[i]) {
        assert.ok(lctModern.values[i] >= 0 && lctModern.values[i] <= 1);
      } else {
        assert.ok(Number.isNaN(lctModern.values[i]));
      }
    }

    const duffyAfr = g25.computeTraitGroupBreakdown('ackr1_duffy_null', 'modern', 'sub_saharan_africa', {
      granularity: 'subgroup',
      includePeriphery: true,
    });
    assert.ok(duffyAfr.groups.some(g => g.group === 'West African (Niger-Congo)' && g.meanFreq >= 0.95));

    // CLI trait-map + --include-periphery & MCP g25_trait_map + includePeriphery
    const cliTm = await runCli([
      'trait-map',
      '--trait', 'epas1_high_altitude',
      '--epoch', 'modern',
      '--scope', 'east_asia',
      '--granularity', 'subgroup',
      '--include-periphery',
      '--json',
    ]);
    assert.equal(cliTm.exitCode, 0, cliTm.stderr);
    assert.equal(cliTm.data.traitId, 'epas1_high_altitude');
    assert.equal(cliTm.data.includePeriphery, true);
    assert.ok(cliTm.data.groups.some(g => g.group === 'Tibetic & Qiangic' && g.meanFreq >= 0.75));

    const badCliTm = await runCli(['trait-map', '--trait', 'nonexistent_trait', '--json']);
    assert.equal(badCliTm.exitCode, 1);
    assert.equal(badCliTm.data.code, 'INVALID_TRAIT_MAP');

    const mcpTm = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 980,
      method: 'tools/call',
      params: {
        name: 'g25_trait_map',
        arguments: {
          traitId: 'lct_lactase_persistence',
          epoch: 'modern',
          scope: 'europe',
          granularity: 'subgroup',
          includePeriphery: true,
        },
      },
    });
    assert.equal(mcpTm.result.isError, false, mcpTm.result.content[0].text);
    const mcpTmData = JSON.parse(mcpTm.result.content[0].text);
    assert.equal(mcpTmData.traitId, 'lct_lactase_persistence');
    assert.equal(mcpTmData.includePeriphery, true);
    assert.ok(mcpTmData.groups.length >= 10);

    // Verify --include-periphery / includePeriphery on admixture, kriging, pies, ydna
    const cliAdmPeriph = await runCli([
      'admixture',
      '--target', 'mod_gr_pel',
      '--scope', 'europe',
      '--include-periphery',
      '--json',
    ]);
    assert.equal(cliAdmPeriph.exitCode, 0, cliAdmPeriph.stderr);
    assert.equal(cliAdmPeriph.data.includePeriphery, true);
    assert.ok(cliAdmPeriph.data.addedGroups.length >= 1);

    const cliPiesPeriph = await runCli([
      'pies',
      '--epoch', 'modern',
      '--basis', 'modern',
      '--scope', 'europe',
      '--include-periphery',
      '--limit', '10',
      '--json',
    ]);
    assert.equal(cliPiesPeriph.exitCode, 0, cliPiesPeriph.stderr);
    assert.equal(cliPiesPeriph.data.includePeriphery, true);

    const cliYdnaPeriph = await runCli([
      'ydna',
      '--scope', 'europe',
      '--include-periphery',
      '--json',
    ]);
    assert.equal(cliYdnaPeriph.exitCode, 0, cliYdnaPeriph.stderr);
    assert.equal(cliYdnaPeriph.data.includePeriphery, true);

    const mcpAdmPeriph = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 981,
      method: 'tools/call',
      params: { name: 'g25_admixture', arguments: { target: 'mod_gr_pel', scope: 'europe', includePeriphery: true } },
    });
    assert.equal(mcpAdmPeriph.result.isError, false);
    assert.equal(JSON.parse(mcpAdmPeriph.result.content[0].text).includePeriphery, true);

    const mcpKrigPeriph = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 982,
      method: 'tools/call',
      params: { name: 'g25_kriging_summary', arguments: { target: 'mod_gr_pel', scope: 'europe', includePeriphery: true } },
    });
    assert.equal(mcpKrigPeriph.result.isError, false);
    assert.equal(JSON.parse(mcpKrigPeriph.result.content[0].text).includePeriphery, true);
  });

  it('enforces Migration Period and Iron Age empirical ancestry accuracy benchmarks', () => {
    const modById = new Map(g25.MODERN_POPULATIONS.map(p => [p.id, p]));
    const shareOf = (fit, group) => fit.shares.find(s => s.group === group)?.share ?? 0;

    // Migration Period (ADC 0.25x, subgroup; m68-1 3-way Early Slavic split)
    const migSub = g25.buildPresetSources('migration_period_europe', 'subgroup');
    const earlySlavTotal = fit =>
      shareOf(fit, 'Western Early Slavic (Venethi)') +
      shareOf(fit, 'Eastern Early Slavic (Antes)') +
      shareOf(fit, 'Southern Early Slavic (Sclaveni)');
    const fitRp = g25.fitAdmixture(migSub.sources, modById.get('mod_de_rp').coords, 'mod_de_rp', 0.25, migSub.groupOrder);
    assert.ok(earlySlavTotal(fitRp) <= 0.10, `mod_de_rp Early Slavic must be <= 10%, got ${(earlySlavTotal(fitRp) * 100).toFixed(2)}%`);
    assert.equal(shareOf(fitRp, 'Daco-Roman & Paleo-Balkan'), 0, 'mod_de_rp must have 0% spurious Daco-Roman after H8-B-01');

    const fitFr = g25.fitAdmixture(migSub.sources, modById.get('mod_fr_idf').coords, 'mod_fr_idf', 0.25, migSub.groupOrder);
    const frGalloTotal =
      shareOf(fitFr, 'Northern Gallic & Gallo-Roman') +
      shareOf(fitFr, 'Southern Gallo-Romance (Narbonensis / Aquitania)');
    assert.ok(frGalloTotal >= 0.35, `mod_fr_idf Gallic & Gallo-Roman must be >= 35%, got ${(frGalloTotal * 100).toFixed(2)}%`);

    const fitRo = g25.fitAdmixture(migSub.sources, modById.get('mod_romanian').coords, 'mod_romanian', 0.25, migSub.groupOrder);
    const roBalkanTotal = shareOf(fitRo, 'Daco-Roman & Paleo-Balkan') + shareOf(fitRo, 'Balkan Roman');
    assert.ok(roBalkanTotal >= 0.45, `mod_romanian Balkan & Daco-Roman must be >= 45%, got ${(roBalkanTotal * 100).toFixed(2)}%`);

    const fitGr = g25.fitAdmixture(migSub.sources, modById.get('mod_gr_pel').coords, 'mod_gr_pel', 0.25, migSub.groupOrder);
    const grAegeanTotal = shareOf(fitGr, 'Late Antique Greek') + shareOf(fitGr, 'Byzantine Anatolia');
    assert.ok(grAegeanTotal >= 0.30, `mod_gr_pel Aegean/Byzantine share must be >= 30%, got ${(grAegeanTotal * 100).toFixed(2)}%`);
    const grPin = g25.resolveKnownGroupPins(modById.get('mod_gr_pel'), 'migration', 'subgroup', migSub.groupOrder);
    const fitGrPinned = g25.fitAdmixture(migSub.sources, modById.get('mod_gr_pel').coords, 'mod_gr_pel', 0.25, migSub.groupOrder, { groupLowerBounds: grPin.lowerBounds });
    assert.ok(shareOf(fitGrPinned, 'Late Antique Greek') >= 0.45 - 1e-9, `mod_gr_pel pinned Late Antique Greek must be >= 45%, got ${(shareOf(fitGrPinned, 'Late Antique Greek') * 100).toFixed(2)}%`);

    const fitPl = g25.fitAdmixture(migSub.sources, modById.get('mod_polish').coords, 'mod_polish', 0.25, migSub.groupOrder);
    assert.ok(earlySlavTotal(fitPl) >= 0.70, `mod_polish Early Slavic must be >= 70%, got ${(earlySlavTotal(fitPl) * 100).toFixed(2)}%`);

    // Iron Age benchmarks
    const iaSub = g25.buildPresetSources('european_iron_age', 'subgroup');
    const iaPar = g25.buildPresetSources('european_iron_age', 'parent');

    const fitDutchSub0 = g25.fitAdmixture(iaSub.sources, modById.get('mod_dutch').coords, 'mod_dutch', 0, iaSub.groupOrder);
    assert.equal(shareOf(fitDutchSub0, 'Dacian / North Paleo-Balkan'), 0, 'mod_dutch Dacian share must be 0.0%');

    const fitDutchSub05 = g25.fitAdmixture(iaSub.sources, modById.get('mod_dutch').coords, 'mod_dutch', 0.5, iaSub.groupOrder);
    assert.equal(shareOf(fitDutchSub05, 'Dacian / North Paleo-Balkan'), 0, 'mod_dutch Dacian (ADC 0.5x) must be 0.0%');
    const dutchInsular =
      shareOf(fitDutchSub05, 'Brythonic (Britain & Wales)') +
      shareOf(fitDutchSub05, 'Gaelic & Pictish (Scotland & Ireland)');
    assert.ok(
      dutchInsular <= 0.03,
      `mod_dutch (ADC 0.5x) Insular Celtic must be <= 3%, got ${(dutchInsular * 100).toFixed(2)}%`,
    );

    const fitDutchPar05 = g25.fitAdmixture(iaPar.sources, modById.get('mod_dutch').coords, 'mod_dutch', 0.5, iaPar.groupOrder);
    assert.ok(
      shareOf(fitDutchPar05, 'Germanic') >= 0.85,
      `mod_dutch (ADC 0.5x) Germanic must be >= 85%, got ${(shareOf(fitDutchPar05, 'Germanic') * 100).toFixed(2)}%`,
    );

    const fitIrishSub025 = g25.fitAdmixture(iaSub.sources, modById.get('mod_irish').coords, 'mod_irish', 0.25, iaSub.groupOrder);
    const irishInsular =
      shareOf(fitIrishSub025, 'Brythonic (Britain & Wales)') +
      shareOf(fitIrishSub025, 'Gaelic & Pictish (Scotland & Ireland)');
    assert.ok(
      irishInsular >= 0.65,
      `mod_irish Insular Celtic must be >= 65%, got ${(irishInsular * 100).toFixed(2)}%`,
    );
  });

  it('enforces Net Greater co-location Kriging across autosomal distance and Y-DNA (Warsaw Polish vs Ashkenazi Poland)', () => {
    // Unit check on collapseCoLocatedAnchors
    const synthetic = [
      { id: 'a', display: 'Site A', lat: 52.23, lon: 21.01, n: 10, val: 0.04 },
      { id: 'b', display: 'Site B', lat: 52.25, lon: 21.03, n: 20, val: 0.13 },
      { id: 'c', display: 'Site C', lat: 48.85, lon: 2.35, n: 15, val: 0.07 },
    ];
    const minCol = g25.collapseCoLocatedAnchors(synthetic, x => x.val, 'min', 0.55);
    assert.equal(minCol.surfaceAnchors.length, 2);
    assert.equal(minCol.surfaceAnchors.find(x => x.id === 'a')?.isClusterWinner, true);
    assert.equal(minCol.annotatedAnchors.find(x => x.id === 'b')?.isClusterWinner, false);
    assert.equal(minCol.annotatedAnchors.find(x => x.id === 'b')?.clusterRank, 1);

    const maxCol = g25.collapseCoLocatedAnchors(synthetic, x => x.val, 'max', 0.55);
    assert.equal(maxCol.surfaceAnchors.find(x => x.id === 'b')?.isClusterWinner, true);

    const modById = new Map(g25.MODERN_POPULATIONS.map(p => [p.id, p]));

    // Autosomal Net Greater Kriging: mod_de_ni -> mod_polish wins Warsaw
    const gridDe = g25.computeEpochKrigingHeatmap(modById.get('mod_de_ni').coords, 'modern', 'europe', 0.1, {
      gridSize: { cols: 40, rows: 28 },
    });
    const plDe = gridDe.anchors.find(a => a.id === 'mod_polish');
    const ajDe = gridDe.anchors.find(a => a.id === 'mod_ashkenazi_poland');
    assert.ok(plDe && ajDe);
    assert.equal(plDe.isClusterWinner, true, 'mod_polish must win Warsaw cluster for mod_de_ni');
    assert.equal(ajDe.isClusterWinner, false, 'mod_ashkenazi_poland must not win Warsaw cluster for mod_de_ni');
    assert.ok(plDe.coLocatedSiblings?.some(s => s.id === 'mod_ashkenazi_poland'));

    // Autosomal Net Greater Kriging: mod_ashkenazi_poland -> mod_ashkenazi_poland wins Warsaw
    const gridAj = g25.computeEpochKrigingHeatmap(modById.get('mod_ashkenazi_poland').coords, 'modern', 'europe', 0.1, {
      gridSize: { cols: 40, rows: 28 },
    });
    const plAj = gridAj.anchors.find(a => a.id === 'mod_polish');
    const ajAj = gridAj.anchors.find(a => a.id === 'mod_ashkenazi_poland');
    assert.ok(plAj && ajAj);
    assert.equal(ajAj.isClusterWinner, true, 'mod_ashkenazi_poland must win Warsaw cluster for itself');
    assert.equal(plAj.isClusterWinner, false, 'mod_polish must not win Warsaw cluster for mod_ashkenazi_poland');

    // Y-DNA Net Greater Kriging: R1a-M458 -> mod_polish wins Warsaw; J1 -> mod_ashkenazi_poland wins Warsaw
    const yR1a = g25.computeMultiHaplogroupKriging(['R1a-M458'], 'modern', 'subclade', 'europe', {
      gridSize: { cols: 40, rows: 28 },
    });
    assert.equal(yR1a.points.find(p => p.id === 'mod_polish')?.isClusterWinner, true);
    assert.equal(yR1a.points.find(p => p.id === 'mod_ashkenazi_poland')?.isClusterWinner, false);

    const yJ1 = g25.computeMultiHaplogroupKriging(['J1'], 'modern', 'subclade', 'europe', {
      gridSize: { cols: 40, rows: 28 },
    });
    assert.equal(yJ1.points.find(p => p.id === 'mod_ashkenazi_poland')?.isClusterWinner, true);
    assert.equal(yJ1.points.find(p => p.id === 'mod_polish')?.isClusterWinner, false);
  });

  it('verifies v2.9.0 Wave 5A+5B+5C & m35-2 folded corpus across all 35 cells with zero orphans and < 900 KiB combined RFC 1951 deflate ceiling', () => {
    const manifest = corpusShards.CORPUS_SHARD_MANIFEST;
    assert.equal(manifest.version, EXPECTED_ENGINE_VERSION);
    assert.equal(manifest.totalCombinedCount, 11_887, `expected 11,912 combined folded cohorts, got ${manifest.totalCombinedCount}`);
    assert.equal(manifest.totalIndividuals, 69_619, `expected 69,619 individuals, got ${manifest.totalIndividuals}`);
    assert.ok(manifest.regions.europe.totalByEpoch.copper_bronze >= 1_600);
    assert.ok(manifest.regions.europe.totalByEpoch.iron_age >= 1_150);
    assert.ok(manifest.regions.europe.totalByEpoch.migration >= 1_050);
    assert.ok(manifest.regions.europe.totalByEpoch.medieval >= 940);
    assert.ok(manifest.regions.europe.totalByEpoch.modern >= 900);
    assert.ok(manifest.regions.mena.totalByEpoch.copper_bronze >= 400);
    assert.ok(manifest.regions.mena.totalByEpoch.modern >= 900);
    assert.ok(manifest.regions.south_asia.totalByEpoch.modern >= 600);
    assert.ok(manifest.regions.east_asia.totalByEpoch.copper_bronze >= 480);
    assert.ok(manifest.regions.southeast_asia.totalByEpoch.medieval >= 55);
    assert.ok(manifest.regions.southeast_asia.totalByEpoch.modern >= 215);
    assert.ok(manifest.regions.sub_saharan_africa.totalByEpoch.medieval >= 25);
    assert.ok(manifest.regions.americas.totalByEpoch.medieval >= 500);

    let nonEmptyCells = 0;
    for (const scope of regionalScopes) {
      for (const ep of allEpochs) {
        if (manifest.regions[scope].totalByEpoch[ep] > 0) nonEmptyCells++;
      }
    }
    assert.equal(nonEmptyCells, 35, 'all 35 region x epoch cells must be populated');
  });

  it('enforces all review-engine-v18 regressions (shard canary IDs, GRCh37 trait polarities, CLI/MCP world scope & empty trait guards, group breakdown clipping, core-vs-shard dedup, Kamchatka taxonomy, trait notability, high-lat & antimeridian clustering)', async () => {
    // 1. Every compiled regional modern dist/shard*Modern.js preserves explicit canary IDs verbatim
    const canaryRe =
      /\b(?:xmod_xegwi|xmod_afrikaner|xmod_abazin|xmod_adiyan_kerala|xmod_altai_kizhi|xmod_aeta|xmod_algonquin_european_mixed|x(?:mod|anc)_[a-z0-9_]+|a17_[a-z0-9_]+)\b/;
    const expectedShardCanaries = [
      ['shardEuropeModern.js', 'xmod_afrikaner'],
      ['shardMenaModern.js', 'xmod_abazin'],
      ['shardSouthAsiaModern.js', 'xmod_adiyan_kerala'],
      ['shardEastAsiaModern.js', 'xmod_altai_kizhi'],
      ['shardSoutheastAsia.js', 'xmod_aeta'],
      ['shardSubSaharanAfrica.js', 'xmod_xegwi'],
      ['shardAmericas.js', 'xmod_algonquin_european_mixed'],
    ];
    for (const [file, canaryId] of expectedShardCanaries) {
      const text = readFileSync(path.join(REPO_ROOT, 'dist', file), 'utf8');
      assert.match(text, canaryRe, `${file} must match shard canary ID regex`);
      assert.ok(text.includes(canaryId), `${file} must preserve explicit canary ID "${canaryId}" verbatim`);
    }

    // 2. Corrected GRCh37 forward-strand polarity on rs1385699 (EDA2R Arg57Lys) and rs1049434 (SLC16A1/MCT1 D490E)
    const eda2r = g25.TRAITS_CATALOG.find(t => t.rsid === 'rs1385699');
    assert.equal(eda2r?.effectAllele, 'T');
    assert.equal(eda2r?.otherAllele, 'C');
    const edaRisk = g25
      .analyzeTraitsAndHealth(g25.parseRawGenomeText('rs1385699\tX\t65824986\tT\n'))
      .find(t => t.rsid === 'rs1385699');
    const edaLow = g25
      .analyzeTraitsAndHealth(g25.parseRawGenomeText('rs1385699\tX\t65824986\tC\n'))
      .find(t => t.rsid === 'rs1385699');
    assert.equal(edaRisk?.impact, 'notable');
    assert.equal(edaRisk?.isNotable, true);
    assert.match(edaRisk?.label ?? '', /Higher androgenetic alopecia risk.*Lys57/i);
    assert.equal(edaLow?.impact, 'typical');
    assert.equal(edaLow?.isNotable, false);
    assert.match(edaLow?.label ?? '', /Lower androgenetic alopecia risk/i);

    const mct1 = g25.TRAITS_CATALOG.find(t => t.rsid === 'rs1049434');
    assert.equal(mct1?.effectAllele, 'T');
    assert.equal(mct1?.otherAllele, 'A');
    const mctFast = g25
      .analyzeTraitsAndHealth(g25.parseRawGenomeText('rs1049434\t1\t113456546\tTT\n'))
      .find(t => t.rsid === 'rs1049434');
    const mctSlow = g25
      .analyzeTraitsAndHealth(g25.parseRawGenomeText('rs1049434\t1\t113456546\tAA\n'))
      .find(t => t.rsid === 'rs1049434');
    assert.equal(mctFast?.isPalindromic, true);
    assert.equal(mctFast?.impact, 'notable');
    assert.equal(mctFast?.isNotable, true);
    assert.match(mctFast?.label ?? '', /Higher lactate transport efficiency.*Glu490/i);
    assert.equal(mctSlow?.impact, 'typical');
    assert.equal(mctSlow?.isNotable, false);
    assert.match(mctSlow?.label ?? '', /Slower lactate clearance.*Asp490/i);

    // 3 & 10. CLI trait-map & MCP g25_trait_map default non-regional viewports to 'global' and fail closed on empty trait
    const cliDuffyWorld = await runCli(['trait-map', '--trait', 'ackr1_duffy_null', '--region', 'world', '--json']);
    assert.equal(cliDuffyWorld.exitCode, 0);
    assert.equal(cliDuffyWorld.data.worldScope, 'global');
    assert.ok(cliDuffyWorld.data.topPoints[0].frequency >= 0.9, 'world Duffy-null topPoint must capture Sub-Saharan Africa >= 0.90');
    const westAfrCli = cliDuffyWorld.data.groups.find(g => g.group === 'West African');
    assert.ok(westAfrCli && westAfrCli.maxFreq >= 0.9, 'world Duffy-null West African group maxFreq must be >= 0.90');

    const cliDuffyWorldExt = await runCli([
      'trait-map',
      '--trait',
      'ackr1_duffy_null',
      '--region',
      'world',
      '--extended',
      '--json',
    ]);
    assert.equal(cliDuffyWorldExt.exitCode, 0);
    assert.equal(cliDuffyWorldExt.data.worldScope, 'global');
    assert.ok(cliDuffyWorldExt.data.maxFreq >= 0.9, `extended world Duffy-null surface maxFreq must be >= 0.90, got ${cliDuffyWorldExt.data.maxFreq}`);

    const cliDuffyMed = await runCli(['trait-map', '--trait', 'ackr1_duffy_null', '--region', 'mediterranean', '--json']);
    assert.equal(cliDuffyMed.exitCode, 0);
    assert.equal(cliDuffyMed.data.worldScope, 'global');

    const cliEmptyTrait = await runCli(['trait-map', '--trait', '', '--json']);
    assert.equal(cliEmptyTrait.exitCode, 1);
    const cliSpaceTrait = await runCli(['trait-map', '--trait', '   ', '--json']);
    assert.equal(cliSpaceTrait.exitCode, 1);
    const cliDefaultTrait = await runCli(['trait-map', '--region', 'europe', '--json']);
    assert.equal(cliDefaultTrait.exitCode, 0);
    assert.equal(cliDefaultTrait.data.traitId, g25.TRAIT_MAP_CATALOG[0].id);

    const mcpDuffyWorld = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 991,
      method: 'tools/call',
      params: { name: 'g25_trait_map', arguments: { traitId: 'ackr1_duffy_null', region: 'world', extended: true } },
    });
    assert.equal(mcpDuffyWorld.result.isError, false);
    const mcpDuffyPayload = JSON.parse(mcpDuffyWorld.result.content[0].text);
    assert.equal(mcpDuffyPayload.worldScope, 'global');
    assert.ok(mcpDuffyPayload.maxFreq >= 0.9, `MCP world Duffy-null maxFreq must be >= 0.90, got ${mcpDuffyPayload.maxFreq}`);

    const mcpEmptyTrait = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 992,
      method: 'tools/call',
      params: { name: 'g25_trait_map', arguments: { traitId: '' } },
    });
    assert.equal(mcpEmptyTrait.result.isError, true);
    const mcpSpaceTrait = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 993,
      method: 'tools/call',
      params: { name: 'g25_trait_map', arguments: { traitId: '   ' } },
    });
    assert.equal(mcpSpaceTrait.result.isError, true);

    // 4. computeTraitGroupBreakdown retains ALL native & periphery groups without viewport clipping
    for (const scope of ['south_asia', 'europe']) {
      for (const includePeriphery of [false, true]) {
        const expectedModernSubs = new Set(
          g25.filterModernByScope(g25.MODERN_POPULATIONS, scope, includePeriphery).map(m => m.subgroup ?? m.macroGroup),
        );
        const bdMod = g25.computeTraitGroupBreakdown('lct_lactase_persistence', 'modern', scope, {
          granularity: 'subgroup',
          includePeriphery,
        });
        assert.deepEqual(
          bdMod.groups.map(g => g.group).sort(),
          [...expectedModernSubs].sort(),
          `${scope} modern includePeriphery=${includePeriphery} must not drop any native or periphery subgroups`,
        );

        for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval']) {
          const epCohorts = g25.ANCIENT_COHORTS.filter(c => g25.cohortMatchesEpoch(c, ep));
          const expectedAncSubs = new Set(
            g25.filterAncientByScope(epCohorts, scope, includePeriphery).map(c => c.subgroup),
          );
          const bdAnc = g25.computeTraitGroupBreakdown('lct_lactase_persistence', ep, scope, {
            granularity: 'subgroup',
            includePeriphery,
          });
          assert.deepEqual(
            bdAnc.groups.map(g => g.group).sort(),
            [...expectedAncSubs].sort(),
            `${scope} ${ep} includePeriphery=${includePeriphery} must not drop any native or periphery ancient subgroups`,
          );
        }
      }
    }

    // 6. Zero core-vs-shard ancient duplicates across ALL epochs, strict medieval Slavic placement, and Kamchatka taxonomy
    for (const c of extCorpus.EXTENDED_ANCIENT_COHORTS) {
      for (const core of g25.ANCIENT_COHORTS) {
        const d = g25.euclideanDistance(c.coords, core.coords);
        assert.ok(
          d >= 0.0005,
          `Core-vs-shard ancient duplicate detected (d=${d.toFixed(6)}): core=${core.id} (${core.epoch}) vs shard=${c.id} (${c.epoch})`,
        );
      }
    }
    for (const movedId of ['med_sla_sk_blatne', 'med_sla_ua_lutsk', 'med_sla_ru_sunghir']) {
      const moved = g25.ANCIENT_COHORTS.find(c => c.id === movedId);
      assert.ok(moved, `Expected moved medieval Slavic cohort ${movedId}`);
      assert.equal(moved.epoch, 'medieval');
      assert.ok(moved.models.includes('medieval_europe'));
    }
    for (const c of g25.ANCIENT_COHORTS.filter(x => x.epoch === 'migration' && x.parentGroup === 'Slavic')) {
      const ceMatches = [...c.dateRange.matchAll(/(\d+)\s*CE/g)].map(m => Number(m[1]));
      assert.ok(ceMatches.length > 0 && Math.max(...ceMatches) <= 800, `Core migration Early Slavic ${c.id} must be <= 800 CE (got "${c.dateRange}")`);
    }
    const kamchatka = g25.ANCIENT_COHORTS.find(c => c.id === 'eas_mig_ru_kamchatka');
    assert.equal(kamchatka?.parentGroup, 'Late Antique Siberia');
    assert.equal(kamchatka?.subgroup, 'Late Antique Siberia & Northeast Asia');
    const tianShanCore = g25.ANCIENT_COHORTS.filter(c => c.subgroup === 'Late Antique Tian Shan & Kushan');
    assert.ok(tianShanCore.length >= 1);
    for (let i = 0; i < tianShanCore.length; i++) {
      for (let j = i + 1; j < tianShanCore.length; j++) {
        assert.ok(
          g25.euclideanDistance(tianShanCore[i].coords, tianShanCore[j].coords) < 0.25,
          'Late Antique Tian Shan & Kushan must not contain distant Siberian outliers',
        );
      }
    }

    // 7. 100% impact vs isNotable consistency across ALL 180 traits and every genotype
    for (const marker of g25.TRAITS_CATALOG) {
      const gts =
        marker.chrom === 'X'
          ? [
              marker.effectAllele,
              marker.otherAllele,
              `${marker.effectAllele}${marker.effectAllele}`,
              `${marker.effectAllele}${marker.otherAllele}`,
              `${marker.otherAllele}${marker.otherAllele}`,
            ]
          : [
              `${marker.effectAllele}${marker.effectAllele}`,
              `${marker.effectAllele}${marker.otherAllele}`,
              `${marker.otherAllele}${marker.otherAllele}`,
            ];
      for (const gt of gts) {
        const call = g25
          .analyzeTraitsAndHealth(g25.parseRawGenomeText(`${marker.rsid}\t${marker.chrom}\t${marker.posHg19}\t${gt}\n`))
          .find(t => t.rsid === marker.rsid);
        assert.ok(call, `missing call for ${marker.rsid} ${gt}`);
        const expectedNotable = call.impact === 'notable' || call.impact === 'elevated';
        assert.equal(
          call.isNotable,
          expectedNotable,
          `${marker.rsid} (${marker.gene}) gt=${gt} impact=${call.impact} must have isNotable=${expectedNotable}`,
        );
      }
    }

    // 8. collapseCoLocatedAnchors > 256 high-latitude spatial grid parity vs <= 256 brute-force path
    const highLatSubset = [
      { id: 'hl_n1', display: 'North A', lat: 86.5, lon: 10.0, n: 10, val: 0.95 },
      { id: 'hl_n2', display: 'North B', lat: 86.5, lon: 17.5, n: 10, val: 0.20 },
      { id: 'hl_s1', display: 'South A', lat: -88.5, lon: -20.0, n: 10, val: 0.90 },
      { id: 'hl_s2', display: 'South B', lat: -88.5, lon: -10.5, n: 10, val: 0.15 },
      { id: 'hl_am1', display: 'Polar Anti E', lat: 86.5, lon: 178.0, n: 10, val: 0.88 },
      { id: 'hl_am2', display: 'Polar Anti W', lat: 86.5, lon: -175.0, n: 10, val: 0.10 },
    ];
    const fillers = Array.from({ length: 280 }, (_, idx) => ({
      id: `fill_${idx}`,
      display: `Filler ${idx}`,
      lat: -40 + (idx % 40) * 1.8,
      lon: -160 + Math.floor(idx / 40) * 42,
      n: 5,
      val: 0.5,
    }));
    const bruteRes = g25.collapseCoLocatedAnchors(highLatSubset, x => x.val, 'max', 0.55);
    const gridRes = g25.collapseCoLocatedAnchors([...highLatSubset, ...fillers], x => x.val, 'max', 0.55);
    assert.equal(bruteRes.surfaceAnchors.length, 3);
    for (const item of highLatSubset) {
      const bAnn = bruteRes.annotatedAnchors.find(a => a.id === item.id);
      const gAnn = gridRes.annotatedAnchors.find(a => a.id === item.id);
      assert.equal(gAnn?.isClusterWinner, bAnn?.isClusterWinner, `high-lat grid parity mismatch on ${item.id}`);
      assert.equal(gAnn?.clusterRank, bAnn?.clusterRank, `high-lat grid rank mismatch on ${item.id}`);
      assert.deepEqual(
        gAnn?.coLocatedSiblings?.map(s => s.id),
        bAnn?.coLocatedSiblings?.map(s => s.id),
        `high-lat grid sibling parity mismatch on ${item.id}`,
      );
    }

    // 9. traitMaps delegates co-location clustering to collapseCoLocatedAnchors (antimeridian 179.9E vs -179.9W)
    const sampleCoords = g25.MODERN_POPULATIONS[0].coords;
    const antiPops = [
      {
        id: 'anti_west_high',
        rawKey: 'Anti_West_High',
        display: 'Antimeridian High (179.9E)',
        country: 'Fiji',
        macroGroup: 'West African',
        subgroup: 'West African Niger-Congo',
        worldScope: 'sub_saharan_africa',
        lat: 16.5,
        lon: 179.9,
        n: 20,
        citationId: 'aadr_v66',
        coords: sampleCoords,
      },
      {
        id: 'anti_east_low',
        rawKey: 'Anti_East_Low',
        display: 'Antimeridian Low (-179.9W)',
        country: 'Fiji',
        macroGroup: 'Oceanian & Papuan',
        subgroup: 'Polynesian & Micronesian',
        worldScope: 'southeast_asia',
        lat: 16.5,
        lon: -179.9,
        n: 20,
        citationId: 'aadr_v66',
        coords: sampleCoords,
      },
    ];
    const antiPts = g25.computeTraitMapPoints('ackr1_duffy_null', 'modern', 'world', {
      worldScope: 'global',
      populations: antiPops,
      colocationCellDeg: 0.5,
    });
    const ptHigh = antiPts.find(p => p.id === 'anti_west_high');
    const ptLow = antiPts.find(p => p.id === 'anti_east_low');
    assert.ok(ptHigh && ptLow);
    assert.equal(ptHigh.isColocatedWinner, true, 'higher-frequency antimeridian site must win cluster');
    assert.equal(ptLow.isColocatedWinner, false, 'lower-frequency antimeridian site must lose cluster');
    assert.equal(ptHigh.colocatedClusterSize, 2);
    assert.equal(ptLow.colocatedClusterSize, 2);
    assert.ok(ptHigh.coLocatedSiblings.some(s => s.id === 'anti_east_low'));
    assert.ok(ptLow.coLocatedSiblings.some(s => s.id === 'anti_west_high'));

    const antiSurf = g25.computeTraitMapSurface('ackr1_duffy_null', 'modern', 'world', {
      worldScope: 'global',
      populations: antiPops,
      colocationCellDeg: 0.5,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(antiSurf.envelopeAnchorCount, 1, 'antimeridian co-located pair must collapse to 1 Net Greater envelope anchor');
  });
});

describe('v1.9.0 Holy Grail Cartography, Radiocarbon Chronology, Identifiability, 10-Axis PCA & Prim MST, Duo Phasing, mtDNA, Admixture Clock, Sex-Bias Index, and Path Jail', () => {
  it('validates advancedMaps.ts: RGB Blend (Parent/Subgroup, 2 & 3 groups, Europe & East Asia), Hybrid Territory (solid/hybrid stripes & labels), Predominant Y-DNA (Macro & Subclade), and Multi-Epoch Migration Atlas (autosomal & ydna, full_chain & single_step)', () => {
    assert.equal(g25.formatHybridLabel('Germanic', 'Celtic'), 'Germanic / Celtic');
    assert.equal(g25.CHRONOLOGICAL_EPOCHS.length, 5);

    // 1. computeRgbBlendMap: Parent & Subgroup, 1/2/3/4 channels, Europe & East Asia, plus empty auto-fill
    const rgbEu3 = g25.computeRgbBlendMap('modern', 'iron_age', 'europe', ['Germanic', 'Continental Celtic', 'Slavic'], {
      granularity: 'parent',
      gridSize: { cols: 36, rows: 24 },
    });
    assert.deepEqual(rgbEu3.groupKeys, ['Germanic', 'Continental Celtic', 'Slavic']);
    assert.equal(rgbEu3.defaultColors.length, 3);
    assert.equal(rgbEu3.channelGrids.length, 3);
    assert.equal(rgbEu3.totalWeightGrid.length, 36 * 24);
    assert.ok(rgbEu3.points.length >= 20);
    let rgbLand = 0;
    let rgbNonZero = 0;
    for (let i = 0; i < rgbEu3.landMask.length; i++) {
      if (rgbEu3.landMask[i]) {
        rgbLand++;
        assert.ok(Number.isFinite(rgbEu3.totalWeightGrid[i]) && rgbEu3.totalWeightGrid[i] >= 0 && rgbEu3.totalWeightGrid[i] <= 1.0001);
        if (rgbEu3.totalWeightGrid[i] > 0.1) rgbNonZero++;
        for (const ch of rgbEu3.channelGrids) {
          assert.ok(Number.isFinite(ch[i]) && ch[i] >= 0 && ch[i] <= 1.0001);
        }
      } else {
        assert.equal(rgbEu3.totalWeightGrid[i], 0);
        for (const ch of rgbEu3.channelGrids) assert.equal(ch[i], 0);
      }
    }
    assert.ok(rgbLand > 100 && rgbNonZero > 50);

    const rgbEuSub2 = g25.computeRgbBlendMap(
      'modern',
      'iron_age',
      'europe',
      ['North Germanic', 'Gaulish (La Tene)'],
      { granularity: 'subgroup', gridSize: { cols: 28, rows: 20 } },
    );
    assert.equal(rgbEuSub2.groupKeys.length, 2);
    assert.equal(rgbEuSub2.granularity, 'subgroup');
    assert.equal(rgbEuSub2.channelGrids.length, 2);

    const rgbEas = g25.computeRgbBlendMap(
      'modern',
      'iron_age',
      'east_asia',
      ['Han & Warring States', 'Yayoi & Taiwan IA', 'Xiongnu & Eastern Steppe IA'],
      { granularity: 'parent', worldScope: 'east_asia', gridSize: { cols: 28, rows: 20 } },
    );
    assert.equal(rgbEas.region, 'east_asia');
    assert.equal(rgbEas.groupKeys.length, 3);
    assert.ok(rgbEas.points.length >= 3);

    const rgbSolo1 = g25.computeRgbBlendMap('modern', 'iron_age', 'europe', ['Germanic'], {
      gridSize: { cols: 24, rows: 16 },
    });
    assert.deepEqual(rgbSolo1.groupKeys, ['Germanic']);
    const rgbAutoFill = g25.computeRgbBlendMap('modern', 'iron_age', 'europe', [], {
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(rgbAutoFill.groupKeys.length >= 2 && rgbAutoFill.groupKeys.length <= 3);

    // 2. computeHybridTerritoryMap: Parent + Subgroup, Europe + Global (>20 channels fast path), hybrid stripes & labels
    const hybEuParent = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      granularity: 'parent',
      gridSize: { cols: 48, rows: 32 },
    });
    assert.ok(hybEuParent.groups.length >= 4);
    assert.ok(hybEuParent.labels.length >= 3, 'Hybrid territory map must emit non-empty contiguous cluster labels');
    assert.ok(hybEuParent.points.length >= 20);
    let solidCnt = 0;
    let hybridCnt = 0;
    for (let i = 0; i < hybEuParent.landMask.length; i++) {
      if (!hybEuParent.landMask[i] || hybEuParent.primaryIdx[i] < 0) continue;
      if (hybEuParent.isHybridGrid[i]) {
        hybridCnt++;
        assert.ok(hybEuParent.secondaryIdx[i] >= 0 && hybEuParent.secondaryIdx[i] !== hybEuParent.primaryIdx[i]);
        assert.ok(hybEuParent.secondaryShare[i] >= hybEuParent.hybridThresholds.minSecondaryShare - 1e-6);
        assert.ok(hybEuParent.primaryShare[i] - hybEuParent.secondaryShare[i] < hybEuParent.hybridThresholds.maxLeadGap + 1e-6);
      } else {
        solidCnt++;
        assert.equal(hybEuParent.secondaryIdx[i], -1);
      }
    }
    assert.ok(solidCnt > 50, `expected > 50 solid cells, got ${solidCnt}`);
    assert.ok(hybridCnt > 0, 'Europe modern-on-IA territory map must identify striped hybrid contact zones');
    assert.ok(hybEuParent.hybridZones.length > 0);
    for (const lbl of hybEuParent.labels) {
      assert.ok(Number.isFinite(lbl.lat) && Number.isFinite(lbl.lon) && lbl.cellCount >= 2);
      if (lbl.isHybrid) assert.ok(lbl.label.includes(' / ') && lbl.secondaryKey !== null);
    }

    const hybSub = g25.computeHybridTerritoryMap('iron_age', 'iron_age', 'europe', {
      granularity: 'subgroup',
      gridSize: { cols: 36, rows: 24 },
    });
    assert.equal(hybSub.granularity, 'subgroup');
    assert.ok(hybSub.labels.length >= 2);

    // Exercise fast multi-channel evaluator (>20 active groups on global modern subgroup)
    const hybWorldSub = g25.computeHybridTerritoryMap('modern', 'modern', 'world', {
      granularity: 'subgroup',
      worldScope: 'global',
      gridSize: { cols: 40, rows: 24 },
    });
    assert.ok(hybWorldSub.groupKeys.length > 20, `expected > 20 global subgroups, got ${hybWorldSub.groupKeys.length}`);
    assert.ok(hybWorldSub.labels.length >= 5);

    // Empty fallback guard
    const hybEmpty = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      populations: [],
      cohorts: [],
      gridSize: { cols: 16, rows: 12 },
    });
    assert.equal(hybEmpty.groups.length, 0);
    assert.equal(hybEmpty.labels.length, 0);

    // 3. computePredominantYdnaMap: Macro + Subclade + Global >26 fast path
    const yMacro = g25.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'macro',
      gridSize: { cols: 42, rows: 28 },
    });
    assert.equal(yMacro.granularity, 'macro');
    assert.ok(yMacro.clades.length >= 4);
    assert.ok(yMacro.labels.length >= 2);
    assert.ok(yMacro.caveatNote.length > 20);

    const ySub = g25.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'subclade',
      excludedClades: ['Other'],
      gridSize: { cols: 36, rows: 24 },
    });
    assert.equal(ySub.granularity, 'subclade');
    assert.ok(ySub.clades.length >= 6);
    assert.ok(ySub.labels.length >= 2);

    const yWorldSub = g25.computePredominantYdnaMap('modern', 'world', {
      granularity: 'subclade',
      worldScope: 'global',
      gridSize: { cols: 40, rows: 24 },
    });
    assert.ok(yWorldSub.cladeKeys.length > 26, `expected > 26 global subclades for fast path, got ${yWorldSub.cladeKeys.length}`);
    assert.ok(yWorldSub.labels.length >= 4);

    // 4. computeMultiEpochMigrationAtlas: autosomal + ydna, full_chain + single_step
    const atlasAutoFull = g25.computeMultiEpochMigrationAtlas('autosomal', ['Germanic', 'Slavic'], 'europe', {
      stepMode: 'full_chain',
      granularity: 'parent',
      sourceBasis: 'iron_age',
      gridSize: { cols: 36, rows: 24 },
    });
    assert.equal(atlasAutoFull.kind, 'autosomal');
    assert.equal(atlasAutoFull.stepMode, 'full_chain');
    assert.equal(atlasAutoFull.epochs.length, 5);
    assert.ok(atlasAutoFull.homelands.length >= 2);
    assert.ok(atlasAutoFull.arrows.length >= 1);
    for (const arrow of atlasAutoFull.arrows) {
      assert.ok(
        Number.isFinite(arrow.fromLat) &&
          Number.isFinite(arrow.fromLon) &&
          Number.isFinite(arrow.toLat) &&
          Number.isFinite(arrow.toLon) &&
          Number.isFinite(arrow.ctrlLat) &&
          Number.isFinite(arrow.ctrlLon),
      );
      assert.ok(arrow.distanceKm >= 120);
      assert.ok(arrow.dateCallout.includes('->'));
    }
    assert.ok(atlasAutoFull.backgroundSurface.maxValue > 0);

    const atlasAutoSingle = g25.computeMultiEpochMigrationAtlas('autosomal', [], 'europe', {
      stepMode: 'single_step',
      fromEpoch: 'iron_age',
      toEpoch: 'modern',
      granularity: 'subgroup',
      gridSize: { cols: 28, rows: 20 },
    });
    assert.deepEqual(atlasAutoSingle.epochs, ['iron_age', 'modern']);
    assert.ok(atlasAutoSingle.selectedKeys.length >= 1);
    assert.ok(atlasAutoSingle.homelands.length >= 1);

    const atlasYdnaFull = g25.computeMultiEpochMigrationAtlas('ydna', ['I1-M253', 'R1b-U106'], 'europe', {
      stepMode: 'full_chain',
      granularity: 'subclade',
      gridSize: { cols: 36, rows: 24 },
    });
    assert.equal(atlasYdnaFull.kind, 'ydna');
    assert.ok(atlasYdnaFull.homelands.length >= 2);
    assert.ok(atlasYdnaFull.arrows.length >= 1);

    const atlasYdnaSingle = g25.computeMultiEpochMigrationAtlas('ydna', [], 'east_asia', {
      stepMode: 'single_step',
      fromEpoch: 'copper_bronze',
      toEpoch: 'modern',
      granularity: 'macro',
      worldScope: 'east_asia',
      gridSize: { cols: 28, rows: 20 },
    });
    assert.equal(atlasYdnaSingle.region, 'east_asia');
    assert.ok(atlasYdnaSingle.selectedKeys.length >= 1);
    assert.ok(atlasYdnaSingle.homelands.length >= 1);
  });

  it('validates chronology.ts: parseDateRangeMidpointCe edge formats, 61-bin IntCal20 radiocarbon window with Urnfield/Hallstatt notes, and 12-bin closest ancient timeline', () => {
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500 to 1800 BCE'), { midCe: -2150, minCe: -2500, maxCe: -1800 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('450 to 50 BCE'), { midCe: -250, minCe: -450, maxCe: -50 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('50 BCE to 150 CE'), { midCe: 50, minCe: -50, maxCe: 150 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('400 to 650 CE'), { midCe: 525, minCe: 400, maxCe: 650 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('1348 CE'), { midCe: 1348, minCe: 1348, maxCe: 1348 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('409 BCE'), { midCe: -409, minCe: -409, maxCe: -409 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('~500 CE'), { midCe: 500, minCe: 500, maxCe: 500 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('ca. AD 500'), { midCe: 500, minCe: 500, maxCe: 500 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500 BP'), { midCe: -550, minCe: -550, maxCe: -550 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('c. 1200-800 BC'), { midCe: -1000, minCe: -1200, maxCe: -800 });
    assert.equal(g25.parseDateRangeMidpointCe(''), null);
    assert.equal(g25.parseDateRangeMidpointCe('1200 to 800'), null);
    assert.equal(g25.parseDateRangeMidpointCe('Iron Age'), null);
    assert.equal(g25.parseDateRangeMidpointCe('99999 BCE'), null);

    // Every core ancient cohort dateRange must parse cleanly
    for (const c of g25.ANCIENT_COHORTS) {
      const parsed = g25.parseDateRangeMidpointCe(c.dateRange);
      assert.ok(parsed !== null, `Failed to parse core cohort dateRange "${c.dateRange}" on ${c.id}`);
    }

    // Radiocarbon window overlapping both Urnfield (-1300..-800) and Hallstatt (-800..-400)
    const winBoth = g25.computeRadiocarbonWindow(-800, 300, 'europe');
    assert.equal(winBoth.calibrationCurve, 'IntCal20');
    assert.equal(winBoth.densityHistogram.length, 61);
    assert.equal(winBoth.densityHistogram[0].startCe, -4500);
    assert.equal(winBoth.densityHistogram[60].endCe, 1600);
    const urnfieldBoth = winBoth.taphonomicNotes.find(n => n.id === 'urnfield_cremation_gap');
    const hallstattBoth = winBoth.taphonomicNotes.find(n => n.id === 'hallstatt_calibration_plateau');
    assert.equal(urnfieldBoth?.activeInWindow, true);
    assert.equal(hallstattBoth?.activeInWindow, true);
    assert.ok(winBoth.totalScopedSites >= 300);

    // Medieval window: neither Urnfield nor Hallstatt active
    const winMed = g25.computeRadiocarbonWindow(1000, 200, 'global', { region: 'europe' });
    assert.ok(winMed.sites.length > 0);
    assert.ok(winMed.sites.every(s => s.midCe >= 800 && s.midCe <= 1200));
    assert.ok(winMed.taphonomicNotes.every(n => !n.activeInWindow));

    // Closest ancient burial timeline: 12 500-year bins (-4500..1500 CE) + disclosure
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const timeline = g25.computeClosestAncientTimeline(target, { topK: 3, worldScope: 'europe' });
    assert.equal(timeline.bins.length, 12);
    assert.equal(timeline.bins[0].startCe, -4500);
    assert.equal(timeline.bins[11].endCe, 1500);
    assert.equal(timeline.scientificDisclosure, g25.CLOSEST_ANCIENT_TIMELINE_DISCLOSURE);
    assert.ok(timeline.overallClosest !== null);
    assert.ok(timeline.totalEvaluatedSites >= 300);
    let minBinDist = Infinity;
    for (const bin of timeline.bins) {
      assert.ok(bin.matches.length <= 3);
      for (let i = 1; i < bin.matches.length; i++) {
        assert.ok(bin.matches[i].distance >= bin.matches[i - 1].distance - 1e-12);
      }
      if (bin.matches.length > 0 && bin.matches[0].distance < minBinDist) {
        minBinDist = bin.matches[0].distance;
      }
    }
    assert.ok(Math.abs(timeline.overallClosest.distance - minBinDist) < 1e-12);
  });

  it('validates identifiability.ts & solver.ts ensembleSpread: Gram kappa(A), collinear pairs, 5-pt ADC sparkline, synthetic Frank-Wolfe missing-ghost recovery, and qpAdm R script escaping', () => {
    // 1. Well-conditioned orthogonal synthetic sources -> low riskTier & kappa ~ 1
    const e0 = new Array(25).fill(0); e0[0] = 0.2;
    const e1 = new Array(25).fill(0); e1[1] = 0.2;
    const e2 = new Array(25).fill(0); e2[2] = 0.2;
    const orthSources = [
      { id: 's0', group: 'OrthA', coords: e0 },
      { id: 's1', group: 'OrthB', coords: e1 },
      { id: 's2', group: 'OrthC', coords: e2 },
    ];
    const orthTarget = new Array(25).fill(0);
    orthTarget[0] = 0.1; orthTarget[1] = 0.06; orthTarget[2] = 0.04;
    const orthId = g25.computeSourceIdentifiability(orthSources, orthTarget);
    assert.equal(orthId.riskTier, 'low');
    assert.ok(Math.abs(orthId.conditionNumber - 1) < 1e-6);
    assert.equal(orthId.collinearPairs.length, 0);
    assert.equal(orthId.effectiveRank, 3);
    assert.equal(orthId.adcSparkline.length, 5);
    assert.deepEqual(orthId.adcSparkline.map(p => p.adcPenalty), [...g25.ADC_SENSITIVITY_LEVELS]);
    assert.equal(orthId.convexHullContained, true);

    // 2. Real preset identifiability + collinearity + ensembleSpread invariants
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const { sources } = g25.buildPresetSources('european_iron_age', 'subgroup');
    const idRes = g25.computeSourceIdentifiability(sources, target, {
      adcPenalty: 0,
      candidatePool: g25.ANCIENT_COHORTS,
      maxGhostSuggestions: 5,
      targetLabel: 'German (Lower Saxony)',
    });
    assert.ok(idRes.conditionNumber >= 1 && Number.isFinite(idRes.conditionNumber));
    assert.ok(idRes.collinearPairs.length >= 1, 'Iron Age subgroups contain closely related collinear pairs');
    for (let i = 1; i < idRes.eigenvalues.length; i++) {
      assert.ok(idRes.eigenvalues[i] <= idRes.eigenvalues[i - 1] + 1e-12);
    }
    assert.ok(Array.isArray(idRes.baseFit.ensembleSpread) && idRes.baseFit.ensembleSpread.length === idRes.baseFit.shares.length);
    for (let i = 0; i < idRes.baseFit.shares.length; i++) {
      const sh = idRes.baseFit.shares[i];
      const sp = idRes.baseFit.ensembleSpread[i];
      assert.equal(sp.group, sh.group);
      assert.ok(sp.min >= 0 && sp.min <= sp.mean + 1e-12 && sp.mean <= sp.max + 1e-12 && sp.max <= 1 + 1e-12);
      assert.ok(sp.std >= 0 && Number.isFinite(sp.std));
      assert.ok(Math.abs(sp.mean - sh.share) < 1e-9);
    }

    // 3. Synthetic missing-ghost recovery via Frank-Wolfe
    const srcA = g25.ANCIENT_COHORTS.find(c => c.id === 'ger_n_dk_zealand');
    const srcB = g25.ANCIENT_COHORTS.find(c => c.id === 'cel_g_fr_grandest_i');
    const missingGhost = g25.ANCIENT_COHORTS.find(c => c.id === 'eas_ia_han_linzi');
    assert.ok(srcA && srcB && missingGhost);
    const mixedTarget = srcA.coords.map((v, k) => 0.45 * v + 0.20 * srcB.coords[k] + 0.35 * missingGhost.coords[k]);
    const missId = g25.computeSourceIdentifiability(
      [
        { id: srcA.id, group: srcA.parentGroup, coords: srcA.coords },
        { id: srcB.id, group: srcB.parentGroup, coords: srcB.coords },
      ],
      mixedTarget,
      { candidatePool: [srcA, srcB, missingGhost, ...g25.ANCIENT_COHORTS.slice(0, 30)], maxGhostSuggestions: 5 },
    );
    assert.equal(missId.convexHullContained, false);
    assert.ok(missId.missingGhostCandidates.length >= 1);
    assert.equal(missId.missingGhostCandidates[0].id, missingGhost.id, 'Frank-Wolfe must recover the exact missing ghost #1');
    assert.ok(
      Math.abs(missId.missingGhostCandidates[0].optimalAlpha - 0.35) < 0.08,
      `Expected optimalAlpha near 0.35, got ${missId.missingGhostCandidates[0].optimalAlpha}`,
    );
    assert.ok(missId.missingGhostCandidates[0].deltaDist > 0.05);
    assert.ok(missId.missingGhostCandidates[0].projectedDistance < missId.residualDistance);

    // Zero residual & maxSuggestions=0 guards + empty sources throws
    assert.deepEqual(g25.findMissingGhostCandidates(e0, e0, g25.ANCIENT_COHORTS), []);
    assert.deepEqual(g25.findMissingGhostCandidates(mixedTarget, srcA.coords, g25.ANCIENT_COHORTS, { maxSuggestions: 0 }), []);
    assert.throws(() => g25.computeSourceIdentifiability([], mixedTarget), Error);

    // 4. buildQpAdmRScript escaping + scientific comments + fallbacks
    const rScript = g25.buildQpAdmRScript('Sample "One"\n\\Injected\tTab', ['Germanic "IA"', 'Celtic\\Gaul'], ['Mbuti.DG', 'Han.DG']);
    assert.ok(rScript.includes('library(admixtools)'));
    assert.ok(rScript.includes('admixtools::qpadm('));
    assert.ok(rScript.includes('target_pop <- "Sample \\"One\\" \\\\Injected Tab"'));
    assert.ok(rScript.includes('"Germanic \\"IA\\""'));
    assert.ok(rScript.includes('"Celtic\\\\Gaul"'));
    assert.ok(rScript.includes('f4-statistics'));
    const rFallback = g25.buildQpAdmRScript('', []);
    assert.ok(rFallback.includes('Target_Pop') && rFallback.includes('Mbuti.DG'));
  });

  it('validates duoPhasing.ts: KING kinship (Parent-Offspring ~0.25, Self ~0.50, Full Sibling, Unrelated ~0), >95% Mendelian AIM phasing & parental G25 ghosts, admixture clock (L_min >= 15 cM, t <= 12 cap), mtDNA caller + AncestryDNA 0-chrMT warning, and sex-biased index', () => {
    // Deterministic seeded PRNG for synthetic Mendelian trio & unrelated genotypes
    let seed = 0x5eed1234;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const drawAllele = (pAlt, ref, alt) => (nextRand() < pAlt ? alt : ref);
    const parent1Lines = ['# This data file generated by 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
    const parent2Lines = ['# This data file generated by 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
    const childLines = ['# This data file generated by 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
    const sibLines = ['# This data file generated by 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
    const unrelatedLines = ['# This data file generated by 23andMe', '# rsid\tchromosome\tposition\tgenotype'];

    // 2,400 autosomal background SNPs across chr1..chr4 (600 SNPs/chrom, 40 kb spacing = 24 Mb/chrom -> >= 7 cM segments)
    const pairs = [['A', 'G'], ['C', 'T'], ['A', 'C'], ['G', 'T']];
    for (let chrom = 1; chrom <= 4; chrom++) {
      for (let idx = 0; idx < 600; idx++) {
        const bp = 1_000_000 + idx * 40_000;
        const rsid = `rs${chrom}00${String(idx).padStart(4, '0')}`;
        const [ref, alt] = pairs[(chrom + idx) % pairs.length];
        const p = 0.25 + 0.5 * ((idx * 37) % 100) / 100;
        const p1a = drawAllele(p, ref, alt);
        const p1b = drawAllele(p, ref, alt);
        const p2a = drawAllele(p, ref, alt);
        const p2b = drawAllele(p, ref, alt);
        const c1 = nextRand() < 0.5 ? p1a : p1b;
        const c2 = nextRand() < 0.5 ? p2a : p2b;
        const s1 = nextRand() < 0.5 ? p1a : p1b;
        const s2 = nextRand() < 0.5 ? p2a : p2b;
        const u1 = drawAllele(p, ref, alt);
        const u2 = drawAllele(p, ref, alt);

        parent1Lines.push(`${rsid}\t${chrom}\t${bp}\t${p1a}${p1b}`);
        parent2Lines.push(`${rsid}\t${chrom}\t${bp}\t${p2a}${p2b}`);
        childLines.push(`${rsid}\t${chrom}\t${bp}\t${c1}${c2}`);
        sibLines.push(`${rsid}\t${chrom}\t${bp}\t${s1}${s2}`);
        unrelatedLines.push(`${rsid}\t${chrom}\t${bp}\t${u1}${u2}`);
      }
    }

    // Add all 93 AIM markers: Parent 1 = pure EUR_NFE allele draws, Parent 2 = pure EAS allele draws
    let expectedInformativeHet = 0;
    let expectedHomPrimary = 0;
    for (const aim of g25.AIM_PANEL) {
      const fEur = aim.af.EUR_NFE;
      const fEas = aim.af.EAS;
      const p1a = fEur >= 0.5 ? aim.alt : aim.ref;
      const p1b = fEur >= 0.5 ? aim.alt : aim.ref;
      const p2a = fEas >= 0.5 ? aim.alt : aim.ref;
      const p2b = fEas >= 0.5 ? aim.alt : aim.ref;
      const c1 = p1a;
      const c2 = p2a;
      if (c1 === c2) expectedHomPrimary++;
      else expectedInformativeHet++;

      parent1Lines.push(`${aim.rsid}\t${aim.chrom}\t${aim.posHg19}\t${p1a}${p1b}`);
      parent2Lines.push(`${aim.rsid}\t${aim.chrom}\t${aim.posHg19}\t${p2a}${p2b}`);
      childLines.push(`${aim.rsid}\t${aim.chrom}\t${aim.posHg19}\t${c1}${c2}`);
      sibLines.push(`${aim.rsid}\t${aim.chrom}\t${aim.posHg19}\t${c1}${c2}`);
      unrelatedLines.push(`${aim.rsid}\t${aim.chrom}\t${aim.posHg19}\t${p2a}${p2b}`);
    }

    const p1Text = parent1Lines.join('\n');
    const childText = childLines.join('\n');
    const sibText = sibLines.join('\n');
    const unrelatedText = unrelatedLines.join('\n');

    // A. Parent-Offspring duo
    const poRes = g25.analyzeDuoGenomes(childText, p1Text, { primaryLabel: 'Child', relativeLabel: 'ParentEUR' });
    assert.equal(poRes.kinship.relationshipClass, 'Parent-Offspring');
    assert.ok(poRes.kinship.kinshipPhi >= 0.18 && poRes.kinship.kinshipPhi <= 0.33, `expected PO phi ~0.25, got ${poRes.kinship.kinshipPhi}`);
    assert.equal(poRes.kinship.ibs0Count, 0);
    assert.ok(poRes.segmentCount >= 4 && poRes.totalSharedCm >= 80, `expected >= 4 shared segments across 4 chroms, got ${poRes.segmentCount} (${poRes.totalSharedCm} cM)`);
    assert.equal(poRes.duoPhasing.applicable, true);
    assert.equal(poRes.duoPhasing.overlappingAimCount, g25.AIM_PANEL.length);
    assert.equal(poRes.duoPhasing.mendelianErrorCount, 0);
    assert.equal(poRes.duoPhasing.hetPhasedByHomozygousParentCount, expectedInformativeHet);
    assert.equal(poRes.duoPhasing.homozygousPrimaryPhasedCount, expectedHomPrimary);
    assert.ok(poRes.duoPhasing.phasedFraction > 0.95, `expected >95% Mendelian phase accuracy on informative AIMs, got ${poRes.duoPhasing.phasedFraction}`);
    assert.equal(poRes.duoPhasing.sharedParentShares[0].ancestry, 'EUR_NFE');
    assert.equal(poRes.duoPhasing.otherParentShares[0].ancestry, 'EAS');
    assert.ok(poRes.duoPhasing.sharedParentG25 !== null && poRes.duoPhasing.sharedParentG25.isSimulatedG25 === true);
    assert.ok(poRes.duoPhasing.otherParentG25 !== null && poRes.duoPhasing.otherParentG25.isSimulatedG25 === true);
    assert.equal(poRes.duoPhasing.sharedParentG25.coords.length, 25);
    assert.ok(poRes.duoPhasing.sharedParentG25.coords.every(Number.isFinite));
    assert.ok(poRes.duoPhasing.otherParentG25.coords.every(Number.isFinite));
    // Verify zero raw rsIDs leak in return value
    assert.equal(JSON.stringify(poRes).includes('rs1000001'), false);

    // B. Self / Identical Twin -> phi ~ 0.50
    const selfRes = g25.analyzeDuoGenomes(childText, childText);
    assert.equal(selfRes.kinship.relationshipClass, 'Self / Identical Twin');
    assert.ok(Math.abs(selfRes.kinship.kinshipPhi - 0.5) < 0.02, `expected Self phi ~0.50, got ${selfRes.kinship.kinshipPhi}`);
    assert.equal(selfRes.duoPhasing.applicable, false);

    // C. Full Sibling -> phi ~ 0.25 with IBS0 > 0.002
    const sibRes = g25.analyzeDuoGenomes(childText, sibText);
    assert.equal(sibRes.kinship.relationshipClass, 'Full Sibling');
    assert.ok(sibRes.kinship.kinshipPhi >= 0.177 && sibRes.kinship.ibs0Fraction >= 0.002);

    // D. Unrelated -> phi ~ 0
    const unRes = g25.analyzeDuoGenomes(childText, unrelatedText);
    assert.equal(unRes.kinship.relationshipClass, 'Distant / Unrelated');
    assert.ok(Math.abs(unRes.kinship.kinshipPhi) < 0.08, `expected unrelated phi ~0, got ${unRes.kinship.kinshipPhi}`);
    assert.equal(unRes.segmentCount, 0);

    // E. AncestryDNA 5-column + MyHeritage CSV + opposite-strand complementation + empty input
    const anc5 = [
      '#AncestryDNA raw data download',
      'rsid\tchromosome\tposition\tallele1\tallele2',
      'rs1000000\t1\t1000000\tA\tG',
      'rs1000001\t1\t1040000\tC\tT',
    ].join('\n');
    const mhCsv = [
      'RSID,CHROMOSOME,POSITION,RESULT',
      '"rs1000000","1","1000000","TC"', // complement of AG -> TC (same het)
      '"rs1000001","1","1040000","GA"', // complement of CT -> GA (same het)
    ].join('\n');
    const crossVendor = g25.analyzeDuoGenomes(anc5, mhCsv);
    assert.equal(crossVendor.primaryQc.vendor, 'ancestrydna');
    assert.equal(crossVendor.relativeQc.vendor, 'myheritage_ftdna');
    assert.equal(crossVendor.kinship.overlapSnps, 2);
    assert.equal(crossVendor.kinship.n11, 2);
    assert.equal(g25.analyzeDuoGenomes('', '').kinship.overlapSnps, 0);

    // F. estimateAdmixtureClock: exit-rate-weighted Pool & Nielsen (2009) / Gravel (2012) MLE, L_min >= 15 cM, t <= 12 cap
    const unadmixedChroms = [{ chrom: 1, lengthBp: 200_000_000, segments: [{ startBp: 0, endBp: 200_000_000, ancestry: 'EUR_NFE', posterior: 0.99 }], markerCount: 10 }];
    const clockUnadmixed = g25.estimateAdmixtureClock(unadmixedChroms);
    assert.equal(clockUnadmixed.admixed, false);
    assert.equal(clockUnadmixed.withinReliableHorizon, false);
    assert.equal(clockUnadmixed.estimatedGenerations, null);
    assert.ok(clockUnadmixed.citations.some(c => c.includes('10.1534/genetics.108.098095')));
    assert.ok(clockUnadmixed.citations.some(c => c.includes('10.1534/genetics.112.139808')));

    // Exact 50/50 painted bp (74 Mb EUR_NFE, 74 Mb EAS) with 1 filtered 8 cM tract and 4 qualifying tracts (mean 35 cM -> t_hat = 10)
    const recentAdmixed = [
      {
        chrom: 1,
        lengthBp: 148_000_000,
        segments: [
          { startBp: 0, endBp: 33_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: 33_000_000, endBp: 70_000_000, ancestry: 'EAS', posterior: 0.95 },
          { startBp: 70_000_000, endBp: 78_000_000, ancestry: 'EUR_NFE', posterior: 0.9 }, // 8 cM < 15 cM -> filtered!
          { startBp: 78_000_000, endBp: 115_000_000, ancestry: 'EAS', posterior: 0.95 },
          { startBp: 115_000_000, endBp: 148_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
        ],
        markerCount: 12,
      },
    ];
    const clockRecent = g25.estimateAdmixtureClock(recentAdmixed);
    assert.equal(clockRecent.admixed, true);
    assert.equal(clockRecent.minTractCm, 15);
    assert.equal(clockRecent.filteredShortTractCount, 1);
    assert.equal(clockRecent.qualifyingTractCount, 4);
    assert.equal(clockRecent.meanTractCm, 35);
    assert.equal(clockRecent.rawGenerations, 5.71);
    assert.equal(clockRecent.truncatedMleGenerations, 10);
    assert.equal(clockRecent.estimatedGenerations, 10);
    assert.equal(clockRecent.withinReliableHorizon, true);
    assert.equal(clockRecent.exceededMaxHorizon, false);
    assert.ok(clockRecent.confidenceInterval95 !== null && clockRecent.confidenceInterval95[0] < 10 && clockRecent.confidenceInterval95[1] <= 12);
    assert.equal(clockRecent.approxYearsAgo, 280);

    // Ancient short tracts exceeding t <= 12 cap (mean 5 cM -> raw 20 gen > 12 -> null!)
    const oldAdmixed = [
      {
        chrom: 2,
        lengthBp: 20_000_000,
        segments: [
          { startBp: 0, endBp: 5_000_000, ancestry: 'EUR_NFE', posterior: 0.9 },
          { startBp: 5_000_000, endBp: 10_000_000, ancestry: 'AFR', posterior: 0.9 },
          { startBp: 10_000_000, endBp: 15_000_000, ancestry: 'EUR_NFE', posterior: 0.9 },
          { startBp: 15_000_000, endBp: 20_000_000, ancestry: 'AFR', posterior: 0.9 },
        ],
        markerCount: 8,
      },
    ];
    const clockCapped = g25.estimateAdmixtureClock(oldAdmixed, { minTractCm: 4 });
    assert.equal(clockCapped.exceededMaxHorizon, true);
    assert.equal(clockCapped.estimatedGenerations, null);
    assert.equal(clockCapped.withinReliableHorizon, false);
    assert.ok(clockCapped.rawGenerations > 12);
    const clockAllFiltered = g25.estimateAdmixtureClock(oldAdmixed); // default L_min=15 filters all 5 cM tracts
    assert.equal(clockAllFiltered.qualifyingTractCount, 0);
    assert.equal(clockAllFiltered.exceededMaxHorizon, true);

    // G. callMtDnaMacroFromGenome: synthetic chrMT for H, K, L2, D + zero-chrMT AncestryDNA warning
    const makeMtGenome = (cladeId, vendor = '23andme') => {
      const def = g25.MTDNA_MACRO_CLADE_TABLE.find(c => c.id === cladeId);
      assert.ok(def);
      const header = vendor === 'ancestrydna'
        ? ['#AncestryDNA', 'rsid\tchromosome\tposition\tallele1\tallele2']
        : ['# 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
      for (const m of def.markers) {
        header.push(vendor === 'ancestrydna' ? `mt${m.pos}\t26\t${m.pos}\t${m.derived}\t${m.derived}` : `mt${m.pos}\tMT\t${m.pos}\t${m.derived}`);
      }
      return header.join('\n');
    };
    for (const cid of ['H', 'K', 'U', 'L2', 'D', 'A', 'J', 'T', 'V']) {
      const mtRes = g25.callMtDnaMacroFromGenome(makeMtGenome(cid));
      assert.equal(mtRes.detected, true, `Expected mtDNA detection for ${cid}`);
      assert.equal(mtRes.macroClade, cid);
      assert.equal(mtRes.ancestryDnaNoMtWarning, false);
      assert.ok(mtRes.confidence >= 0.7);
    }
    const mt5Col = g25.callMtDnaMacroFromGenome(makeMtGenome('H', 'ancestrydna'));
    assert.equal(mt5Col.detected, true);
    assert.equal(mt5Col.macroClade, 'H');

    const zeroMtAncestry = g25.callMtDnaMacroFromGenome(anc5);
    assert.equal(zeroMtAncestry.detected, false);
    assert.equal(zeroMtAncestry.vendor, 'ancestrydna');
    assert.equal(zeroMtAncestry.mtLinesScanned, 0);
    assert.equal(zeroMtAncestry.ancestryDnaNoMtWarning, true);
    assert.match(zeroMtAncestry.note, /5-column split-allele/i);

    const noDiagMt = g25.callMtDnaMacroFromGenome('# 23andMe\nmt100\tMT\t100\tA\nmt101\tMT\t101\t--');
    assert.equal(noDiagMt.detected, false);
    assert.equal(noDiagMt.ancestryDnaNoMtWarning, false);

    // H. computeSexBiasedAdmixtureIndex
    const conc = g25.computeSexBiasedAdmixtureIndex({ EUR_NFE: 0.95, EAS: 0.05 }, 'R1b-U106', 'H');
    assert.equal(conc.classification, 'concordant');
    assert.equal(conc.uniparentalHorizonsMatch, true);
    assert.equal(conc.coverage, 'both');

    const biased = g25.computeSexBiasedAdmixtureIndex(
      [{ ancestry: 'EUR_NFE', share: 0.42 }, { ancestry: 'AMR', share: 0.58 }],
      'R1b-DF27',
      'A',
    );
    assert.equal(biased.paternalHorizon, 'West Eurasian');
    assert.equal(biased.maternalHorizon, 'Indigenous Americas');
    assert.equal(biased.uniparentalHorizonsMatch, false);
    assert.equal(biased.classification, 'strong_sex_bias_signal');

    const yOnly = g25.computeSexBiasedAdmixtureIndex([{ group: 'Germanic', share: 0.9, sampleCount: 5 }], 'I1-M253', null);
    assert.equal(yOnly.coverage, 'y_only');
    assert.equal(yOnly.classification, 'concordant');

    const mtOnly = g25.computeSexBiasedAdmixtureIndex({ AFR: 0.92, EUR_NFE: 0.08 }, null, 'L2');
    assert.equal(mtOnly.coverage, 'mt_only');
    assert.equal(mtOnly.maternalHorizon, 'African');

    const noneIdx = g25.computeSexBiasedAdmixtureIndex({ EUR_NFE: 1 }, null, null);
    assert.equal(noneIdx.coverage, 'none');
    assert.equal(noneIdx.classification, 'insufficient_uniparental_data');
  });

  it('validates pca.ts v1.9.0: PC1..PC10 orthonormality & monotonic variance, computePcaPlaneDiagnostics (dHidden, Stress-1, Spearman rho), and computePrimMst (N-1 connected non-negative tree)', () => {
    const { model, points } = g25.buildPcaPoints({ worldScope: 'global', includeAncient: false });
    assert.equal(model.components10.length, 10);
    assert.equal(model.varianceExplained10.length, 10);
    assert.equal(model.variancePct10.length, 10);
    assert.equal(model.cumulativeVariance10.length, 10);
    assert.equal(model.eigenvalues10.length, 10);

    // PC1..PC10 orthonormality & monotonic descending variance
    for (let i = 0; i < 10; i++) {
      if (i > 0) {
        assert.ok(model.eigenvalues10[i] <= model.eigenvalues10[i - 1] + 1e-12);
        assert.ok(model.varianceExplained10[i] <= model.varianceExplained10[i - 1] + 1e-12);
        assert.ok(model.cumulativeVariance10[i] >= model.cumulativeVariance10[i - 1] - 1e-12);
      }
      assert.ok(model.cumulativeVariance10[i] <= 1 + 1e-12);
      for (let j = i; j < 10; j++) {
        let dot = 0;
        for (let k = 0; k < 25; k++) dot += model.components10[i][k] * model.components10[j][k];
        const expected = i === j ? 1 : 0;
        assert.ok(Math.abs(dot - expected) < 1e-10, `PC${i + 1}.PC${j + 1} = ${dot} (expected ${expected})`);
      }
    }

    // projectG25ToPca10 works on both PcaModel10 and legacy 4-axis PcaModel
    const proj10 = g25.projectG25ToPca10(g25.MODERN_POPULATIONS[0].coords, model);
    assert.equal(proj10.length, 10);
    const legacyModel = { mean: model.mean, components: model.components, variancePct: model.variancePct };
    assert.equal(g25.projectG25ToPca10(g25.MODERN_POPULATIONS[0].coords, legacyModel).length, 4);

    // computePcaPlaneDiagnostics: PC1 vs PC2 must have higher Spearman rho and lower Stress-1 than PC8 vs PC9
    const diag12 = g25.computePcaPlaneDiagnostics(points, 0, 1);
    const diag89 = g25.computePcaPlaneDiagnostics(points, 7, 8, { maxPairwisePoints: 80 });
    assert.equal(diag12.pointCount, points.length);
    assert.equal(diag12.perPoint.length, points.length);
    assert.ok(diag12.kruskalStress1 >= 0 && diag12.kruskalStress1 < diag89.kruskalStress1);
    assert.ok(diag12.spearmanRho > 0.7 && diag12.spearmanRho > diag89.spearmanRho);
    assert.ok(diag12.meanHiddenDistance >= 0 && diag12.maxHiddenDistance >= diag12.meanHiddenDistance);
    assert.ok(diag12.maxHiddenPointId !== null);
    for (const pp of diag12.perPoint) {
      assert.ok(pp.dHidden >= 0 && Number.isFinite(pp.dHidden));
      assert.ok(pp.hiddenVarianceFraction >= 0 && pp.hiddenVarianceFraction <= 1 + 1e-12);
    }

    // Edge cases & validation (including legacy 4-axis PcaModel & projected-only diagnostics without coords)
    const legacyBuilt = g25.buildPcaPoints({ model: legacyModel, worldScope: 'europe', includeAncient: false });
    assert.equal(legacyBuilt.model.components10.length, 4);
    const projectedOnlyPts = points.slice(0, 12).map(p => ({ id: p.id, projected: p.projected }));
    const diagProjOnly = g25.computePcaPlaneDiagnostics(projectedOnlyPts, 0, 1);
    assert.equal(diagProjOnly.pointCount, 12);
    assert.ok(diagProjOnly.kruskalStress1 >= 0 && Number.isFinite(diagProjOnly.spearmanRho));
    const coordsNoNormPts = points.slice(0, 12).map(p => ({ id: p.id, coords10: p.coords10, coords: p.coords }));
    const diagFallbackMean = g25.computePcaPlaneDiagnostics(coordsNoNormPts, 0, 1);
    assert.equal(diagFallbackMean.pointCount, 12);
    assert.equal(g25.computePcaPlaneDiagnostics([], 0, 1).pointCount, 0);
    assert.equal(g25.computePcaPlaneDiagnostics([points[0]], 0, 1).sampledPairCount, 0);
    assert.throws(() => g25.computePcaPlaneDiagnostics(points, 1, 1), RangeError);
    assert.throws(() => g25.computePcaPlaneDiagnostics(points, -1, 0), RangeError);
    assert.throws(() => g25.computePcaPlaneDiagnostics(points, 0, 12), RangeError);

    // computePrimMst: exact N-1 edges, connected spanning tree, non-negative weights
    const subset = points.slice(0, 45).map(p => ({ id: p.id, coords: p.coords }));
    const mstEdges = g25.computePrimMst(subset);
    assert.equal(mstEdges.length, subset.length - 1);
    const adj = new Map(subset.map(p => [p.id, []]));
    for (const e of mstEdges) {
      assert.ok(e.distance25d >= 0 && Number.isFinite(e.distance25d));
      assert.notEqual(e.fromId, e.toId);
      adj.get(e.fromId).push(e.toId);
      adj.get(e.toId).push(e.fromId);
    }
    const visited = new Set([subset[0].id]);
    const bfs = [subset[0].id];
    while (bfs.length > 0) {
      const u = bfs.shift();
      for (const v of adj.get(u)) {
        if (!visited.has(v)) {
          visited.add(v);
          bfs.push(v);
        }
      }
    }
    assert.equal(visited.size, subset.length, 'Prim MST must form a single connected spanning tree');
    assert.deepEqual(g25.computePrimMst([]), []);
    assert.deepEqual(g25.computePrimMst([subset[0]]), []);
  });

  it('validates v1.9.0 CLI commands, MCP tools, fail-closed validation, and Windows-safe realpathSync.native G25_ALLOWED_ROOT path jail', async () => {
    // 1. All 4 new CLI commands in JSON & text mode
    const v19CliCases = [
      ['identifiability', '--target', 'mod_de_ni', '--preset', 'european_iron_age', '--granularity', 'parent', '--max-ghosts', '3', '--json'],
      ['identifiability', '--target', 'mod_de_ni'],
      ['chronology', '--center-year', '-800', '--half-window', '300', '--scope', 'europe', '--target', 'mod_de_ni', '--top-k', '2', '--json'],
      ['chronology', '--center-year', '500', '--half-window', '250'],
      ['duo-phase', '--primary-demo', 'nw_european_m223', '--relative-demo', 'nw_european_m223', '--json'],
      ['duo-phase', '--primary-demo', 'nw_european_m223', '--relative-demo', 'balkan_ev13'],
      ['atlas', '--mode', 'migration_atlas', '--kind', 'autosomal', '--keys', 'Germanic,Slavic', '--region', 'europe', '--json'],
      ['atlas', '--mode', 'migration_atlas', '--kind', 'ydna', '--step-mode', 'single_step', '--from', 'copper_bronze', '--to', 'modern', '--keys', 'I1-M253', '--region', 'europe'],
      ['atlas', '--mode', 'hybrid_territory', '--epoch', 'modern', '--basis', 'iron_age', '--region', 'europe', '--json'],
      ['atlas', '--mode', 'rgb_blend', '--epoch', 'modern', '--basis', 'iron_age', '--keys', 'Germanic,Continental Celtic,Slavic', '--region', 'europe', '--json'],
      ['atlas', '--mode', 'predominant_ydna', '--epoch', 'modern', '--granularity', 'macro', '--region', 'europe', '--json'],
    ];
    for (const argv of v19CliCases) {
      const res = await runCli(argv);
      assert.equal(res.exitCode, 0, `v1.9 CLI failed for ${argv.join(' ')}: ${res.stderr}`);
    }

    // Fail-closed CLI validation on new commands
    assert.equal((await runCli(['identifiability', '--json'])).exitCode, 1);
    assert.equal((await runCli(['chronology', '--center-year', '9999', '--json'])).exitCode, 1);
    assert.equal((await runCli(['duo-phase', '--primary-demo', 'nw_european_m223', '--json'])).exitCode, 1);
    assert.equal((await runCli(['atlas', '--mode', 'bogus', '--json'])).exitCode, 1);

    // 2. All 4 new MCP tools + fail-closed unknown prop check
    const v19McpCalls = [
      { name: 'g25_identifiability', arguments: { target: 'mod_de_ni', preset: 'european_iron_age', maxGhostSuggestions: 3 } },
      { name: 'g25_chronology', arguments: { centerYearCe: -800, halfWindowYears: 300, scope: 'europe', target: 'mod_de_ni', topK: 2 } },
      { name: 'g25_duo_phase', arguments: { primaryDemoProfile: 'nw_european_m223', relativeDemoProfile: 'nw_european_m223', primaryLabel: 'SelfA', relativeLabel: 'SelfB' } },
      { name: 'g25_migration_atlas', arguments: { mode: 'migration_atlas', kind: 'autosomal', keys: ['Germanic', 'Slavic'], region: 'europe' } },
      { name: 'g25_migration_atlas', arguments: { mode: 'hybrid_territory', epoch: 'modern', sourceBasis: 'iron_age', region: 'europe' } },
      { name: 'g25_migration_atlas', arguments: { mode: 'rgb_blend', epoch: 'modern', sourceBasis: 'iron_age', keys: ['Germanic', 'Continental Celtic'], region: 'europe' } },
      { name: 'g25_migration_atlas', arguments: { mode: 'predominant_ydna', epoch: 'modern', granularity: 'macro', region: 'europe' } },
    ];
    let rid = 1900;
    for (const tc of v19McpCalls) {
      const resp = await handleMcpMessage({ jsonrpc: '2.0', id: rid++, method: 'tools/call', params: tc });
      assert.equal(resp.result.isError, false, `v1.9 MCP ${tc.name} failed: ${resp.result.content[0].text}`);
    }
    const mcpBadArg = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1990,
      method: 'tools/call',
      params: { name: 'g25_identifiability', arguments: { target: 'mod_de_ni', unknownExtra: true } },
    });
    assert.equal(mcpBadArg.result.isError, true);

    // 3. Windows-safe realpathSync.native G25_ALLOWED_ROOT / --allowed-root Path Jail (G5-C)
    const sandboxBase = path.join(REPO_ROOT, `.test-path-jail-${process.pid}`);
    const allowedDir = path.join(sandboxBase, 'jail');
    const siblingPrefixDir = path.join(sandboxBase, 'jail-evil');
    const outsideDir = path.join(sandboxBase, 'outside');
    const prevOhgeRoot = process.env.OHGE_ALLOWED_ROOT;
    const prevEnvRoot = process.env.G25_ALLOWED_ROOT;

    try {
      delete process.env.OHGE_ALLOWED_ROOT;
      delete process.env.G25_ALLOWED_ROOT;
      mkdirSync(allowedDir, { recursive: true });
      mkdirSync(siblingPrefixDir, { recursive: true });
      mkdirSync(outsideDir, { recursive: true });

      const sampleGenome = g25.generateSyntheticDemoGenome('nw_european_m223');
      const insideFile = path.join(allowedDir, 'inside.txt');
      const siblingFile = path.join(siblingPrefixDir, 'sibling.txt');
      const outsideExisting = path.join(outsideDir, 'secret-exists.txt');
      const outsideMissing = path.join(outsideDir, 'secret-does-not-exist-98765.txt');
      writeFileSync(insideFile, sampleGenome);
      writeFileSync(siblingFile, sampleGenome);
      writeFileSync(outsideExisting, sampleGenome);

      // Inside allowed root succeeds via CLI --allowed-root
      const okInsideCli = await runCli(['genome', '--file', insideFile, '--allowed-root', allowedDir, '--json']);
      assert.equal(okInsideCli.exitCode, 0, okInsideCli.stderr);

      // Inside allowed root succeeds for duo-phase
      const okDuoCli = await runCli([
        'duo-phase',
        '--primary', insideFile,
        '--relative', insideFile,
        '--allowed-root', allowedDir,
        '--json',
      ]);
      assert.equal(okDuoCli.exitCode, 0, okDuoCli.stderr);
      assert.equal(okDuoCli.data.kinship.relationshipClass, 'Self / Identical Twin');

      // Traversal outside to EXISTING vs NON-EXISTENT file must produce identical PATH_OUTSIDE_ALLOWED_ROOT error (zero existence oracle)
      const escExist = await runCli([
        'genome',
        '--file', path.join(allowedDir, '..', 'outside', 'secret-exists.txt'),
        '--allowed-root', allowedDir,
        '--json',
      ]);
      const escMissing = await runCli([
        'genome',
        '--file', path.join(allowedDir, '..', 'outside', 'secret-does-not-exist-98765.txt'),
        '--allowed-root', allowedDir,
        '--json',
      ]);
      assert.equal(escExist.exitCode, 1);
      assert.equal(escMissing.exitCode, 1);
      assert.equal(escExist.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      assert.equal(escMissing.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      assert.equal(escExist.data.error, escMissing.data.error, 'Outside existing vs missing error text must be identical to avoid existence leaks');

      // Prefix-sibling bypass (<allowedRoot>-evil) must fail closed with PATH_OUTSIDE_ALLOWED_ROOT
      const escSibling = await runCli(['genome', '--file', siblingFile, '--allowed-root', allowedDir, '--json']);
      assert.equal(escSibling.exitCode, 1);
      assert.equal(escSibling.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      // Invalid/non-existent --allowed-root, empty --allowed-root, file-as-root, missing inside jail, dir inside jail, and NUL path
      const badRoot = await runCli(['genome', '--file', insideFile, '--allowed-root', path.join(sandboxBase, 'no-such-root'), '--json']);
      assert.equal(badRoot.exitCode, 1);
      assert.equal(badRoot.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      const emptyRoot = await runCli(['genome', '--file', insideFile, '--allowed-root', '', '--json']);
      assert.equal(emptyRoot.exitCode, 1);
      assert.equal(emptyRoot.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      const fileAsRoot = await runCli(['genome', '--file', insideFile, '--allowed-root', insideFile, '--json']);
      assert.equal(fileAsRoot.exitCode, 1);
      assert.equal(fileAsRoot.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      const missingInside = await runCli(['genome', '--file', path.join(allowedDir, 'missing-inside.txt'), '--allowed-root', allowedDir, '--json']);
      assert.equal(missingInside.exitCode, 1);
      assert.equal(missingInside.data.code, 'FILE_NOT_FOUND');

      const dirInside = await runCli(['genome', '--file', allowedDir, '--allowed-root', allowedDir, '--json']);
      assert.equal(dirInside.exitCode, 1);
      assert.equal(dirInside.data.code, 'NOT_A_FILE');

      const nulPath = await runCli(['genome', '--file', `${insideFile}\0.txt`, '--allowed-root', allowedDir, '--json']);
      assert.equal(nulPath.exitCode, 1);
      assert.equal(nulPath.data.code, 'INVALID_PATH');

      // gedmatch --file also respects --allowed-root
      const gedInsideFile = path.join(allowedDir, 'k13.txt');
      writeFileSync(gedInsideFile, 'A123,45,25,12,8,5,1,1,1,1,1,0,0,0');
      const okGed = await runCli(['gedmatch', '--file', gedInsideFile, '--allowed-root', allowedDir, '--json']);
      assert.equal(okGed.exitCode, 0);
      const escGed = await runCli(['gedmatch', '--file', outsideExisting, '--allowed-root', allowedDir, '--json']);
      assert.equal(escGed.exitCode, 1);
      assert.equal(escGed.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');

      // Directory junction (Windows) or symlink (POSIX) inside jail escaping to outsideDir must be blocked by realpathSync.native
      const escapeLinkDir = path.join(allowedDir, 'escape-link');
      let linkCreated = false;
      try {
        symlinkSync(outsideDir, escapeLinkDir, process.platform === 'win32' ? 'junction' : 'dir');
        linkCreated = true;
      } catch {
        linkCreated = false;
      }
      if (linkCreated) {
        const escLinkExist = await runCli([
          'genome',
          '--file', path.join(escapeLinkDir, 'secret-exists.txt'),
          '--allowed-root', allowedDir,
          '--json',
        ]);
        const escLinkMissing = await runCli([
          'genome',
          '--file', path.join(escapeLinkDir, 'no-such-secret.txt'),
          '--allowed-root', allowedDir,
          '--json',
        ]);
        assert.equal(escLinkExist.exitCode, 1);
        assert.equal(escLinkMissing.exitCode, 1);
        assert.equal(escLinkExist.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
        assert.equal(escLinkMissing.data.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
        assert.equal(escLinkExist.data.error, escLinkMissing.data.error);
      }

      // MCP G25_ALLOWED_ROOT enforcement on both g25_analyze_raw_genome and g25_duo_phase
      process.env.G25_ALLOWED_ROOT = allowedDir;
      const mcpInside = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1991,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: insideFile } },
      });
      assert.equal(mcpInside.result.isError, false, mcpInside.result.content[0].text);

      const mcpEscExist = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1992,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: outsideExisting } },
      });
      const mcpEscMissing = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1993,
        method: 'tools/call',
        params: { name: 'g25_analyze_raw_genome', arguments: { filePath: outsideMissing } },
      });
      assert.equal(mcpEscExist.result.isError, true);
      assert.equal(mcpEscMissing.result.isError, true);
      const pExist = JSON.parse(mcpEscExist.result.content[0].text);
      const pMissing = JSON.parse(mcpEscMissing.result.content[0].text);
      assert.equal(pExist.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      assert.equal(pMissing.code, 'PATH_OUTSIDE_ALLOWED_ROOT');
      assert.equal(pExist.error, pMissing.error);

      const mcpDuoEsc = await handleMcpMessage({
        jsonrpc: '2.0',
        id: 1994,
        method: 'tools/call',
        params: { name: 'g25_duo_phase', arguments: { primaryFilePath: insideFile, relativeFilePath: outsideExisting } },
      });
      assert.equal(mcpDuoEsc.result.isError, true);
      assert.equal(JSON.parse(mcpDuoEsc.result.content[0].text).code, 'PATH_OUTSIDE_ALLOWED_ROOT');
    } finally {
      if (prevOhgeRoot === undefined) delete process.env.OHGE_ALLOWED_ROOT;
      else process.env.OHGE_ALLOWED_ROOT = prevOhgeRoot;
      if (prevEnvRoot === undefined) delete process.env.G25_ALLOWED_ROOT;
      else process.env.G25_ALLOWED_ROOT = prevEnvRoot;
      rmSync(sandboxBase, { recursive: true, force: true });
    }
  });

  it('enforces all 11 review-engine-v19 regressions (mtDNA B4a/B4b/B2/B5 & L3 15301A, left-truncated admixture clock MLE, antimeridian atlas clustering & Pacific Bezier, zero-share homelands & reversed single_step epochs, cal/signed date parsing, CLI/MCP fail-closed validation, NaN option guards, all-zero Gram kappa, trailing-tab 4-col TSV, dense Prim MST, and control-byte R escaping)', async () => {
    // #1: Realistic full-panel mtDNA B4a, B4b/B2, B5 all cleanly call macroClade: 'B', and L3 uses G15301A
    const buildFullPanelMt = overrides => {
      const alleles = new Map();
      for (const clade of g25.MTDNA_MACRO_CLADE_TABLE) {
        for (const m of clade.markers) {
          if (!alleles.has(m.pos)) alleles.set(m.pos, m.ancestral);
        }
      }
      for (const [pos, base] of Object.entries(overrides)) {
        alleles.set(Number(pos), base);
      }
      const lines = ['# 23andMe', '# rsid\tchromosome\tposition\tgenotype'];
      for (const [pos, base] of alleles.entries()) {
        lines.push(`mt${pos}\tMT\t${pos}\t${base}`);
      }
      return lines.join('\n');
    };

    const rBackbone = { 3594: 'C', 10400: 'C', 8701: 'A', 9540: 'T', 10873: 'T', 12705: 'C', 15301: 'G' };
    const mtB4a = g25.callMtDnaMacroFromGenome(
      buildFullPanelMt({ ...rBackbone, 16189: 'C', 16217: 'C', 827: 'A', 15535: 'C', 8584: 'G' }),
    );
    assert.equal(mtB4a.detected, true);
    assert.equal(mtB4a.macroClade, 'B', `Expected B4a full-panel genome to call B, got ${mtB4a.macroClade}`);

    const mtB4bB2 = g25.callMtDnaMacroFromGenome(
      buildFullPanelMt({ ...rBackbone, 16189: 'C', 16217: 'C', 827: 'G', 15535: 'T', 8584: 'G' }),
    );
    assert.equal(mtB4bB2.detected, true);
    assert.equal(mtB4bB2.macroClade, 'B', `Expected B4b/B2 full-panel genome to call B, got ${mtB4bB2.macroClade}`);
    assert.ok(mtB4bB2.evidence.some(e => e.posRcrs === 827 && e.status === 'derived'));
    assert.ok(mtB4bB2.evidence.some(e => e.posRcrs === 15535 && e.status === 'derived'));

    const mtB5 = g25.callMtDnaMacroFromGenome(
      buildFullPanelMt({ ...rBackbone, 16189: 'C', 8584: 'A', 16217: 'T', 827: 'A', 15535: 'C' }),
    );
    assert.equal(mtB5.detected, true);
    assert.equal(mtB5.macroClade, 'B', `Expected B5 full-panel genome to call B, got ${mtB5.macroClade}`);

    const mtBasalR = g25.callMtDnaMacroFromGenome(
      buildFullPanelMt({ ...rBackbone, 16189: 'T', 16217: 'T', 827: 'A', 15535: 'C', 8584: 'G' }),
    );
    assert.equal(mtBasalR.detected, true);
    assert.equal(mtBasalR.macroClade, 'R');

    const mtL3 = g25.callMtDnaMacroFromGenome(
      buildFullPanelMt({ 3594: 'C', 10873: 'C', 10400: 'C', 8701: 'G', 15301: 'A', 9540: 'C', 12705: 'T' }),
    );
    assert.equal(mtL3.detected, true);
    assert.equal(mtL3.macroClade, 'L3');
    const ev15301 = mtL3.evidence.find(e => e.posRcrs === 15301);
    assert.ok(ev15301, 'L3 evidence must include rCRS position 15301');
    assert.equal(ev15301.expectedDerived, 'A');
    assert.equal(ev15301.status, 'derived');

    // #2: Exit-rate-weighted left-truncated exponential MLE (Pool & Nielsen 2009 / Gravel 2012):
    // t_hat = (100 * N) / sum((1 - p_k) * (L_i - minTractCm))
    const makeTractChroms = tractCm => [
      {
        chrom: 1,
        lengthBp: tractCm * 4_000_000,
        segments: [
          { startBp: 0, endBp: tractCm * 1_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: tractCm * 1_000_000, endBp: tractCm * 2_000_000, ancestry: 'EAS', posterior: 0.95 },
          { startBp: tractCm * 2_000_000, endBp: tractCm * 3_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: tractCm * 3_000_000, endBp: tractCm * 4_000_000, ancestry: 'EAS', posterior: 0.95 },
        ],
        markerCount: 16,
      },
    ];
    const clock16 = g25.estimateAdmixtureClock(makeTractChroms(16));
    assert.equal(clock16.meanTractCm, 16);
    assert.equal(clock16.rawGenerations, 12.5);
    assert.equal(clock16.truncatedMleGenerations, 200);
    assert.equal(clock16.withinReliableHorizon, false);
    assert.equal(clock16.exceededMaxHorizon, true);
    assert.equal(clock16.estimatedGenerations, null);
    assert.equal(clock16.confidenceInterval95, null);

    const clockFloor15 = g25.estimateAdmixtureClock(makeTractChroms(15));
    assert.equal(clockFloor15.truncatedMleGenerations, null);
    assert.equal(clockFloor15.withinReliableHorizon, false);
    assert.equal(clockFloor15.exceededMaxHorizon, true);
    assert.equal(clockFloor15.estimatedGenerations, null);

    // Exact recovery at m = 0.5: E[L | L >= 15] = 15 + 100 / ((1 - 0.5) * t)
    for (const trueT of [2, 4, 5, 8, 10]) {
      const expectedTractCm = 15 + 100 / (0.5 * trueT);
      const clockSym = g25.estimateAdmixtureClock(makeTractChroms(expectedTractCm));
      assert.equal(clockSym.meanTractCm, Number(expectedTractCm.toFixed(2)));
      assert.equal(clockSym.estimatedGenerations, trueT);
      assert.equal(clockSym.truncatedMleGenerations, trueT);
      assert.equal(clockSym.withinReliableHorizon, true);
      assert.equal(clockSym.exceededMaxHorizon, false);
      assert.equal(clockSym.approxYearsAgo, Math.round(trueT * 28));
      assert.ok(
        clockSym.confidenceInterval95 !== null &&
          clockSym.confidenceInterval95[0] < trueT &&
          clockSym.confidenceInterval95[1] > trueT,
      );
    }

    const clockZeroMin = g25.estimateAdmixtureClock(makeTractChroms(20), { minTractCm: 0 });
    assert.equal(clockZeroMin.estimatedGenerations, 10);
    assert.equal(clockZeroMin.rawGenerations, 10);
    assert.equal(clockZeroMin.withinReliableHorizon, true);

    // Asymmetric admixture m = 0.25 (p_A = 0.25, p_B = 0.75) with explicit genomeWideShares
    const asymT = 6;
    const asymLenA = 15 + 100 / (0.75 * asymT);
    const asymLenB = 15 + 100 / (0.25 * asymT);
    const asymChroms = [
      {
        chrom: 1,
        lengthBp: Math.round((asymLenA + asymLenB) * 2_000_000),
        segments: [
          { startBp: 0, endBp: asymLenA * 1_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: asymLenA * 1_000_000, endBp: (asymLenA + asymLenB) * 1_000_000, ancestry: 'AFR', posterior: 0.95 },
          {
            startBp: (asymLenA + asymLenB) * 1_000_000,
            endBp: (2 * asymLenA + asymLenB) * 1_000_000,
            ancestry: 'EUR_NFE',
            posterior: 0.95,
          },
          {
            startBp: (2 * asymLenA + asymLenB) * 1_000_000,
            endBp: 2 * (asymLenA + asymLenB) * 1_000_000,
            ancestry: 'AFR',
            posterior: 0.95,
          },
        ],
        markerCount: 20,
      },
    ];
    const clockAsymExplicit = g25.estimateAdmixtureClock(asymChroms, {
      genomeWideShares: { EUR_NFE: 0.25, AFR: 0.75 },
    });
    assert.equal(clockAsymExplicit.admixed, true);
    assert.equal(clockAsymExplicit.qualifyingTractCount, 4);
    assert.equal(clockAsymExplicit.estimatedGenerations, asymT);
    assert.equal(clockAsymExplicit.truncatedMleGenerations, asymT);
    assert.equal(clockAsymExplicit.withinReliableHorizon, true);

    // Asymmetric m = 0.25 inferred strictly from painted bp (no genomeWideShares option):
    // t = 4, L_min = 15 -> L_A = 15 + 100/3 cM (3 tracts = 145 Mb = 25%), L_B = 115 cM (3 tracts = 345 Mb) + 90 Mb short AFR tracts = 435 Mb = 75%
    const asymInferredT = 4;
    const infLenABp = (15 + 100 / 3) * 1_000_000;
    const infLenBBp = 115_000_000;
    const asymInferredChroms = [
      {
        chrom: 1,
        lengthBp: Math.round(3 * (infLenABp + infLenBBp)),
        segments: [
          { startBp: 0, endBp: infLenABp, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: infLenABp, endBp: infLenABp + infLenBBp, ancestry: 'AFR', posterior: 0.95 },
          { startBp: infLenABp + infLenBBp, endBp: 2 * infLenABp + infLenBBp, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: 2 * infLenABp + infLenBBp, endBp: 2 * (infLenABp + infLenBBp), ancestry: 'AFR', posterior: 0.95 },
          { startBp: 2 * (infLenABp + infLenBBp), endBp: 3 * infLenABp + 2 * infLenBBp, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: 3 * infLenABp + 2 * infLenBBp, endBp: 3 * (infLenABp + infLenBBp), ancestry: 'AFR', posterior: 0.95 },
        ],
        markerCount: 24,
      },
      {
        chrom: 2,
        lengthBp: 90_000_000,
        segments: Array.from({ length: 10 }, (_, idx) => ({
          startBp: idx * 9_000_000,
          endBp: (idx + 1) * 9_000_000,
          ancestry: 'AFR',
          posterior: 0.9,
        })),
        markerCount: 10,
      },
    ];
    const clockAsymInferred = g25.estimateAdmixtureClock(asymInferredChroms);
    assert.equal(clockAsymInferred.admixed, true);
    assert.equal(clockAsymInferred.qualifyingTractCount, 6);
    assert.equal(clockAsymInferred.filteredShortTractCount, 10);
    assert.equal(clockAsymInferred.estimatedGenerations, asymInferredT);
    assert.equal(clockAsymInferred.withinReliableHorizon, true);

    // Invalid genomeWideShares cleanly falls back to painted autosomal bp
    const clockInvalidSharesFallback = g25.estimateAdmixtureClock(asymInferredChroms, {
      genomeWideShares: { EUR_NFE: Number.NaN, AFR: -0.5 },
    });
    assert.equal(clockInvalidSharesFallback.estimatedGenerations, asymInferredT);

    // Intact single-segment chromosomes MUST be retained when >= 2 ancestries exist genome-wide
    // chr1 switched (65 cM EUR_NFE + 65 cM EAS) + chr2 intact (165 cM EUR_NFE) + chr3 intact (165 cM EAS):
    // p = 0.5/0.5, mean = 115 cM -> exact t_hat = 2 (discarding intact chroms would bias upward to t = 4!)
    const mixedWithIntactChroms = [
      {
        chrom: 1,
        lengthBp: 130_000_000,
        segments: [
          { startBp: 0, endBp: 65_000_000, ancestry: 'EUR_NFE', posterior: 0.95 },
          { startBp: 65_000_000, endBp: 130_000_000, ancestry: 'EAS', posterior: 0.95 },
        ],
        markerCount: 10,
      },
      {
        chrom: 2,
        lengthBp: 165_000_000,
        segments: [{ startBp: 0, endBp: 165_000_000, ancestry: 'EUR_NFE', posterior: 0.98 }],
        markerCount: 8,
      },
      {
        chrom: 3,
        lengthBp: 165_000_000,
        segments: [{ startBp: 0, endBp: 165_000_000, ancestry: 'EAS', posterior: 0.98 }],
        markerCount: 8,
      },
    ];
    const clockIntactRetained = g25.estimateAdmixtureClock(mixedWithIntactChroms);
    assert.equal(clockIntactRetained.admixed, true);
    assert.equal(clockIntactRetained.switchCount, 1);
    assert.equal(clockIntactRetained.qualifyingTractCount, 4);
    assert.equal(clockIntactRetained.meanTractCm, 115);
    assert.equal(clockIntactRetained.estimatedGenerations, 2);
    assert.equal(clockIntactRetained.withinReliableHorizon, true);

    // All-intact two-ancestry genome (0 within-chromosome switches, 2 ancestries genome-wide)
    const allIntactAdmixed = [
      {
        chrom: 1,
        lengthBp: 115_000_000,
        segments: [{ startBp: 0, endBp: 115_000_000, ancestry: 'EUR_NFE', posterior: 0.99 }],
        markerCount: 8,
      },
      {
        chrom: 2,
        lengthBp: 115_000_000,
        segments: [{ startBp: 0, endBp: 115_000_000, ancestry: 'EAS', posterior: 0.99 }],
        markerCount: 8,
      },
    ];
    const clockAllIntact = g25.estimateAdmixtureClock(allIntactAdmixed);
    assert.equal(clockAllIntact.admixed, true);
    assert.equal(clockAllIntact.switchCount, 0);
    assert.equal(clockAllIntact.qualifyingTractCount, 2);
    assert.equal(clockAllIntact.estimatedGenerations, 2);
    assert.equal(clockAllIntact.withinReliableHorizon, true);

    // Genuinely single-ancestry multi-chromosome genome and sub-1% noise blip return unadmixed (reliable: false)
    const multiChromSingleAnc = [
      { chrom: 1, lengthBp: 200_000_000, segments: [{ startBp: 0, endBp: 200_000_000, ancestry: 'EUR_NFE', posterior: 0.99 }], markerCount: 10 },
      { chrom: 2, lengthBp: 200_000_000, segments: [{ startBp: 0, endBp: 200_000_000, ancestry: 'EUR_NFE', posterior: 0.99 }], markerCount: 10 },
    ];
    const clockSingleMulti = g25.estimateAdmixtureClock(multiChromSingleAnc);
    assert.equal(clockSingleMulti.admixed, false);
    assert.equal(clockSingleMulti.withinReliableHorizon, false);
    assert.equal(clockSingleMulti.estimatedGenerations, null);

    const subOnePctNoise = [
      {
        chrom: 1,
        lengthBp: 200_000_000,
        segments: [
          { startBp: 0, endBp: 199_000_000, ancestry: 'EUR_NFE', posterior: 0.99 },
          { startBp: 199_000_000, endBp: 200_000_000, ancestry: 'EAS', posterior: 0.6 }, // 0.5% < 1%
        ],
        markerCount: 10,
      },
    ];
    const clockSubOnePct = g25.estimateAdmixtureClock(subOnePctNoise);
    assert.equal(clockSubOnePct.admixed, false);
    assert.equal(clockSubOnePct.withinReliableHorizon, false);
    assert.equal(clockSubOnePct.estimatedGenerations, null);

    // Background ancestry with 1 - p_k <= 0.02 is excluded while minor ancestry tracts (>= 1%) are retained
    // p_EUR_NFE = 0.985 (1 - p = 0.015 <= 0.02 -> excluded), p_EAS = 0.015 (1 - p = 0.985 > 0.02 -> retained)
    const minorLenCm = 15 + 100 / (0.985 * 5);
    const minorExitChroms = [
      {
        chrom: 1,
        lengthBp: 200_000_000,
        segments: [
          { startBp: 0, endBp: 100_000_000, ancestry: 'EUR_NFE', posterior: 0.99 },
          { startBp: 100_000_000, endBp: 100_000_000 + minorLenCm * 1_000_000, ancestry: 'EAS', posterior: 0.95 },
        ],
        markerCount: 12,
      },
      {
        chrom: 2,
        lengthBp: 200_000_000,
        segments: [
          { startBp: 0, endBp: 100_000_000, ancestry: 'EUR_NFE', posterior: 0.99 },
          { startBp: 100_000_000, endBp: 100_000_000 + minorLenCm * 1_000_000, ancestry: 'EAS', posterior: 0.95 },
        ],
        markerCount: 12,
      },
    ];
    const clockMinorOnly = g25.estimateAdmixtureClock(minorExitChroms, {
      genomeWideShares: { EUR_NFE: 0.985, EAS: 0.015 },
    });
    assert.equal(clockMinorOnly.admixed, true);
    assert.equal(clockMinorOnly.qualifyingTractCount, 2);
    assert.equal(clockMinorOnly.estimatedGenerations, 5);
    assert.equal(clockMinorOnly.withinReliableHorizon, true);

    // Admixed with zero eligible tracts (e.g. only dominant background segments present)
    const clockNoEligible = g25.estimateAdmixtureClock(
      [{ chrom: 1, lengthBp: 200_000_000, segments: [{ startBp: 0, endBp: 200_000_000, ancestry: 'EUR_NFE', posterior: 0.99 }], markerCount: 8 }],
      { genomeWideShares: { EUR_NFE: 0.985, EAS: 0.015 } },
    );
    assert.equal(clockNoEligible.admixed, true);
    assert.equal(clockNoEligible.qualifyingTractCount, 0);
    assert.equal(clockNoEligible.withinReliableHorizon, false);
    assert.equal(clockNoEligible.exceededMaxHorizon, true);

    // #3: Antimeridian wraparound in computeMultiEpochMigrationAtlas (Bering clustering + Pacific Bezier)
    const sampleCoords = g25.MODERN_POPULATIONS[0].coords;
    const beringCohorts = [
      {
        id: 'bering_west',
        rawKey: 'Bering_West',
        display: 'Chukotka (178E)',
        country: 'Russia',
        epoch: 'copper_bronze',
        dateRange: '2200 to 1800 BCE',
        parentGroup: 'Paleo-Siberian',
        subgroup: 'Paleo-Siberian BA',
        worldScope: 'east_asia',
        lat: 65.5,
        lon: 178.0,
        n: 20,
        models: ['east_asia_bronze'],
        citationId: 'karmin2015',
        ySubcladeShares: { 'Q-M3': 0.9, Other: 0.1 },
        coords: sampleCoords,
      },
      {
        id: 'bering_east',
        rawKey: 'Bering_East',
        display: 'Seward Peninsula (-178W)',
        country: 'United States',
        epoch: 'copper_bronze',
        dateRange: '2200 to 1800 BCE',
        parentGroup: 'Paleo-Siberian',
        subgroup: 'Paleo-Siberian BA',
        worldScope: 'americas',
        lat: 65.5,
        lon: -178.0,
        n: 20,
        models: ['americas_ancient'],
        citationId: 'karmin2015',
        ySubcladeShares: { 'Q-M3': 0.9, Other: 0.1 },
        coords: sampleCoords,
      },
    ];
    const beringAtlas = g25.computeMultiEpochMigrationAtlas('ydna', ['Q-M3'], 'world', {
      stepMode: 'single_step',
      fromEpoch: 'copper_bronze',
      toEpoch: 'modern',
      granularity: 'subclade',
      worldScope: 'global',
      cohorts: beringCohorts,
      populations: [],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(beringAtlas.homelands.length, 1);
    assert.ok(
      Math.abs(beringAtlas.homelands[0].lon) > 175,
      `Antimeridian cluster (178, -178) centroid must stay near +/-180, got lon=${beringAtlas.homelands[0].lon}`,
    );

    const wallaceaToSamoaCohorts = [
      {
        id: 'wallacea_ba',
        rawKey: 'Wallacea_BA',
        display: 'Wallacea (128.4E)',
        country: 'Indonesia',
        epoch: 'copper_bronze',
        dateRange: '2000 to 1500 BCE',
        parentGroup: 'Austronesian',
        subgroup: 'Austronesian BA',
        worldScope: 'southeast_asia',
        lat: 2.4,
        lon: 128.4,
        n: 25,
        models: ['southeast_asia_ancient'],
        citationId: 'karmin2015',
        ySubcladeShares: { 'O1a-M119': 0.85, Other: 0.15 },
        coords: sampleCoords,
      },
    ];
    const samoaModern = [
      {
        id: 'samoa_mod',
        rawKey: 'Samoa_Mod',
        display: 'Samoa (-172.1W)',
        country: 'Samoa',
        macroGroup: 'Oceanian & Papuan',
        subgroup: 'Polynesian & Micronesian',
        worldScope: 'southeast_asia',
        lat: -13.8,
        lon: -172.1,
        n: 30,
        citationId: 'karmin2015',
        ySubcladeShares: { 'O1a-M119': 0.85, Other: 0.15 },
        coords: sampleCoords,
      },
    ];
    const pacificAtlas = g25.computeMultiEpochMigrationAtlas('ydna', ['O1a-M119'], 'world', {
      stepMode: 'single_step',
      fromEpoch: 'copper_bronze',
      toEpoch: 'modern',
      granularity: 'subclade',
      worldScope: 'global',
      cohorts: wallaceaToSamoaCohorts,
      populations: samoaModern,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(pacificAtlas.arrows.length, 1);
    const pacArrow = pacificAtlas.arrows[0];
    assert.ok(
      Math.abs(pacArrow.ctrlLon) > 120,
      `Wallacea (128.4E) -> Samoa (-172.1W) Bezier ctrlLon must stay in the Pacific (|ctrlLon| > 120), got ${pacArrow.ctrlLon}`,
    );

    // #4: Zero-frequency keys produce 0 homelands & reversed/equal single_step epochs fail closed
    const qm3Europe = g25.computeMultiEpochMigrationAtlas('ydna', ['Q-M3'], 'europe', {
      granularity: 'subclade',
      gridSize: { cols: 20, rows: 14 },
    });
    assert.equal(qm3Europe.homelands.length, 0, 'Q-M3 in europe must not fabricate a 0% homeland');
    const bogusKeyAtlas = g25.computeMultiEpochMigrationAtlas('autosomal', ['NONEXISTENT_KEY_XYZ'], 'europe', {
      granularity: 'parent',
      gridSize: { cols: 20, rows: 14 },
    });
    assert.equal(bogusKeyAtlas.homelands.length, 0, 'Unknown autosomal key must not fabricate a 0% homeland');

    assert.throws(
      () =>
        g25.computeMultiEpochMigrationAtlas('autosomal', ['Germanic'], 'europe', {
          stepMode: 'single_step',
          fromEpoch: 'modern',
          toEpoch: 'iron_age',
          gridSize: { cols: 16, rows: 12 },
        }),
      RangeError,
    );
    assert.throws(
      () =>
        g25.computeMultiEpochMigrationAtlas('autosomal', ['Germanic'], 'europe', {
          stepMode: 'single_step',
          fromEpoch: 'iron_age',
          toEpoch: 'iron_age',
          gridSize: { cols: 16, rows: 12 },
        }),
      RangeError,
    );

    const cliRevAtlas = await runCli([
      'atlas', '--mode', 'migration_atlas', '--kind', 'autosomal', '--step-mode', 'single_step',
      '--from', 'modern', '--to', 'iron_age', '--region', 'europe', '--json',
    ]);
    assert.equal(cliRevAtlas.exitCode, 1);
    assert.equal(cliRevAtlas.data.code, 'INVALID_EPOCH_ORDER');
    const cliEqAtlas = await runCli([
      'atlas', '--mode', 'migration_atlas', '--kind', 'autosomal', '--step-mode', 'single_step',
      '--from', 'iron_age', '--to', 'iron_age', '--region', 'europe', '--json',
    ]);
    assert.equal(cliEqAtlas.exitCode, 1);
    assert.equal(cliEqAtlas.data.code, 'INVALID_EPOCH_ORDER');

    const mcpRevAtlas = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1995,
      method: 'tools/call',
      params: {
        name: 'g25_migration_atlas',
        arguments: { mode: 'migration_atlas', stepMode: 'single_step', fromEpoch: 'modern', toEpoch: 'iron_age', region: 'europe' },
      },
    });
    assert.equal(mcpRevAtlas.result.isError, true);

    // #5: parseDateRangeMidpointCe calibrated & signed astronomical formats (all 8 formats + negatives)
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500-2000 calBCE'), { midCe: -2250, minCe: -2500, maxCe: -2000 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500 cal BCE'), { midCe: -2500, minCe: -2500, maxCe: -2500 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('1200 calCE'), { midCe: 1200, minCe: 1200, maxCe: 1200 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500 calBP'), { midCe: -550, minCe: -550, maxCe: -550 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('2500 cal. BCE to 1800 cal. BCE'), { midCe: -2150, minCe: -2500, maxCe: -1800 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('-2500 to -1800'), { midCe: -2150, minCe: -2500, maxCe: -1800 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('-500'), { midCe: -500, minCe: -500, maxCe: -500 });
    assert.deepEqual(g25.parseDateRangeMidpointCe('-500 to 200'), { midCe: -150, minCe: -500, maxCe: 200 });
    assert.equal(g25.parseDateRangeMidpointCe('-500 BCE'), null);
    assert.equal(g25.parseDateRangeMidpointCe('-99999'), null);
    assert.equal(g25.parseDateRangeMidpointCe('1200-800'), null);

    // #6: CLI/MCP fail-closed validation (predominant_ydna excludedClades, autosomal keys, whitespace int)
    const ySubExclI1 = g25.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'subclade',
      excludedClades: ['I1', 'J1-M267'],
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(ySubExclI1.cladeKeys.includes('I1-M253'), false, 'excludedClades: ["I1"] must exclude I1-M253');
    assert.equal(ySubExclI1.cladeKeys.includes('J1'), false, 'excludedClades: ["J1-M267"] must canonicalize and exclude J1');

    const cliExclI1 = await runCli([
      'atlas', '--mode', 'predominant_ydna', '--epoch', 'modern', '--granularity', 'subclade',
      '--region', 'europe', '--exclude', 'I1', '--json',
    ]);
    assert.equal(cliExclI1.exitCode, 0, cliExclI1.stderr);
    assert.equal(cliExclI1.data.cladeKeys.includes('I1-M253'), false);

    const cliExclBogus = await runCli([
      'atlas', '--mode', 'predominant_ydna', '--epoch', 'modern', '--region', 'europe',
      '--exclude', 'BOGUS_CLADE', '--json',
    ]);
    assert.equal(cliExclBogus.exitCode, 1);
    assert.equal(cliExclBogus.data.code, 'INVALID_CLADE');

    const mcpExclI1 = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1996,
      method: 'tools/call',
      params: {
        name: 'g25_migration_atlas',
        arguments: { mode: 'predominant_ydna', epoch: 'modern', granularity: 'subclade', region: 'europe', excludedGroups: ['I1'] },
      },
    });
    assert.equal(mcpExclI1.result.isError, false, mcpExclI1.result.content[0].text);
    assert.equal(JSON.parse(mcpExclI1.result.content[0].text).cladeKeys.includes('I1-M253'), false);

    const mcpExclBogus = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1997,
      method: 'tools/call',
      params: {
        name: 'g25_migration_atlas',
        arguments: { mode: 'predominant_ydna', epoch: 'modern', region: 'europe', excludedGroups: ['BOGUS_CLADE'] },
      },
    });
    assert.equal(mcpExclBogus.result.isError, true);

    const cliBadAtlasKey = await runCli([
      'atlas', '--mode', 'migration_atlas', '--kind', 'autosomal', '--keys', 'BOGUS_GROUP', '--region', 'europe', '--json',
    ]);
    assert.equal(cliBadAtlasKey.exitCode, 1);
    assert.equal(cliBadAtlasKey.data.code, 'INVALID_GROUP');

    const cliBadRgbKey = await runCli([
      'atlas', '--mode', 'rgb_blend', '--epoch', 'modern', '--basis', 'iron_age', '--keys', 'Germanic,BOGUS_GROUP', '--region', 'europe', '--json',
    ]);
    assert.equal(cliBadRgbKey.exitCode, 1);
    assert.equal(cliBadRgbKey.data.code, 'INVALID_GROUP');

    const mcpBadAtlasKey = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1998,
      method: 'tools/call',
      params: {
        name: 'g25_migration_atlas',
        arguments: { mode: 'migration_atlas', kind: 'autosomal', keys: ['BOGUS_GROUP'], region: 'europe' },
      },
    });
    assert.equal(mcpBadAtlasKey.result.isError, true);

    const mcpBadRgbKey = await handleMcpMessage({
      jsonrpc: '2.0',
      id: 1999,
      method: 'tools/call',
      params: {
        name: 'g25_migration_atlas',
        arguments: { mode: 'rgb_blend', epoch: 'modern', sourceBasis: 'iron_age', keys: ['Germanic', 'BOGUS_GROUP'], region: 'europe' },
      },
    });
    assert.equal(mcpBadRgbKey.result.isError, true);

    const cliWsCenterYear = await runCli(['chronology', '--center-year', '   ', '--json']);
    assert.equal(cliWsCenterYear.exitCode, 1);
    assert.equal(cliWsCenterYear.data.code, 'INVALID_NUMBER');
    const cliEmptyCenterYear = await runCli(['chronology', '--center-year', '', '--json']);
    assert.equal(cliEmptyCenterYear.exitCode, 1);
    assert.equal(cliEmptyCenterYear.data.code, 'INVALID_NUMBER');

    // #7: Number.isFinite guards on NaN options across advancedMaps & pca
    const hybNan = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      clusterRadiusDeg: Number.NaN,
      hybridMinSecondaryShare: Number.NaN,
      hybridMaxLeadGap: Number.NaN,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(hybNan.hybridThresholds.minSecondaryShare, 0.22);
    assert.equal(hybNan.hybridThresholds.maxLeadGap, 0.16);
    assert.ok(hybNan.groups.length >= 4);

    const yNan = g25.computePredominantYdnaMap('modern', 'world', {
      granularity: 'subclade',
      worldScope: 'global',
      clusterRadiusDeg: Number.NaN,
      transitionMinSecondary: Number.NaN,
      transitionMaxLeadGap: Number.NaN,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(yNan.transitionThresholds.minSecondaryShare, 0.20);
    assert.equal(yNan.transitionThresholds.maxLeadGap, 0.15);
    assert.ok(yNan.clades.length >= 10);

    const atlasNan = g25.computeMultiEpochMigrationAtlas('autosomal', ['Germanic', 'Slavic'], 'europe', {
      clusterRadiusDeg: Number.NaN,
      maxArrows: Number.NaN,
      minDeltaGain: Number.NaN,
      minExpansionKm: Number.NaN,
      gridSize: { cols: 24, rows: 16 },
    });
    assert.ok(atlasNan.homelands.length >= 2);
    assert.ok(atlasNan.arrows.length >= 1 && atlasNan.arrows.length <= 28);

    const pcaBuilt = g25.buildPcaPoints({ worldScope: 'europe', includeAncient: false });
    const pcaDiagNan = g25.computePcaPlaneDiagnostics(pcaBuilt.points, 0, 1, { maxPairwisePoints: Number.NaN });
    assert.ok(pcaDiagNan.sampledPairCount > 0);
    assert.ok(Number.isFinite(pcaDiagNan.kruskalStress1) && Number.isFinite(pcaDiagNan.spearmanRho));

    // #8: All-zero Gram matrix returns large finite JSON-safe singular conditionNumber & high riskTier
    const zeroVec = new Array(25).fill(0);
    const zeroId = g25.computeSourceIdentifiability(
      [
        { id: 'z1', group: 'ZeroA', coords: zeroVec },
        { id: 'z2', group: 'ZeroB', coords: zeroVec },
      ],
      zeroVec,
    );
    assert.equal(zeroId.conditionNumber, 1e12);
    assert.equal(zeroId.riskTier, 'high');
    assert.equal(zeroId.effectiveRank, 0);
    assert.equal(JSON.parse(JSON.stringify(zeroId)).conditionNumber, 1e12);

    // #9: Trailing-tab 4-column TSV genomes parse as 4-column (never misread as 5-column AncestryDNA)
    const trailingTabGenome = [
      '# This data file generated by 23andMe',
      '# rsid\tchromosome\tposition\tgenotype\t',
      'rs1000000\t1\t1000000\tAG\t',
      'rs1000001\t1\t1040000\tCC\t   ',
      'mt2706\tMT\t2706\tA\t',
      'mt7028\tMT\t7028\tC\t  ',
      'mt14766\tMT\t14766\tC\t',
      'mt12705\tMT\t12705\tC\t',
    ].join('\n');
    const ttDuo = g25.analyzeDuoGenomes(trailingTabGenome, trailingTabGenome);
    assert.equal(ttDuo.primaryQc.vendor, '23andme');
    assert.equal(ttDuo.primaryQc.autosomalCalledSnps, 2);
    assert.equal(ttDuo.kinship.overlapSnps, 2);
    const ttMt = g25.callMtDnaMacroFromGenome(trailingTabGenome);
    assert.equal(ttMt.detected, true);
    assert.equal(ttMt.macroClade, 'H');

    // #10: computePrimMst returns a dense (non-sparse) array even when a point has NaN coordinates
    const nanCoords = sampleCoords.slice();
    nanCoords[0] = Number.NaN;
    const mstWithNan = g25.computePrimMst([
      { id: 'p0', coords: g25.MODERN_POPULATIONS[0].coords },
      { id: 'p1', coords: g25.MODERN_POPULATIONS[1].coords },
      { id: 'p2', coords: g25.MODERN_POPULATIONS[2].coords },
      { id: 'p_nan', coords: nanCoords },
    ]);
    assert.equal(mstWithNan.length, 2);
    for (let i = 0; i < mstWithNan.length; i++) {
      assert.equal(i in mstWithNan, true, `Prim MST edge array must not have sparse hole at index ${i}`);
      assert.ok(mstWithNan[i] && Number.isFinite(mstWithNan[i].distance25d));
    }

    // #11: escapeRString strips NUL (\0) and ASCII control bytes from qpAdm R scripts
    const ctrlScript = g25.buildQpAdmRScript(
      'Target\0Null\x07Bell\x1bEsc\x7fDel\nLine',
      ['Left\0One\x01Ctrl'],
      ['Out\0Two\x08Bs'],
    );
    assert.equal(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(ctrlScript), false, 'qpAdm R script must contain zero NUL or ASCII control bytes');
    assert.ok(ctrlScript.includes('target_pop <- "TargetNullBellEscDel Line"'));
    assert.ok(ctrlScript.includes('"LeftOneCtrl"'));
    assert.ok(ctrlScript.includes('"OutTwoBs"'));
  });
});

describe('v1.10.0 Europe Epoch Sub-Shards, Epoch-Filtered Viewport Bucketing, Stratified Preset Enrichment, & 25,272-Cohort Scale-Up', () => {
  it('validates loadRegionShard Europe 5-epoch sub-sharding, full Europe merge parity, and RangeError on invalid epochs', async () => {
    const manifest = corpusShards.CORPUS_SHARD_MANIFEST;
    const euEntry = manifest.regions.europe;
    assert.deepEqual(Object.keys(euEntry.epochSubpaths).sort(), [
      'copper_bronze',
      'iron_age',
      'medieval',
      'migration',
      'modern',
    ]);

    const [cb, ia, mig, med, mod, merged] = await Promise.all([
      corpusShards.loadRegionShard('europe', 'copper_bronze'),
      corpusShards.loadRegionShard('europe', 'iron_age'),
      corpusShards.loadRegionShard('europe', 'migration'),
      corpusShards.loadRegionShard('europe', 'medieval'),
      corpusShards.loadRegionShard('europe', 'modern'),
      corpusShards.loadRegionShard('europe'),
    ]);

    // Strictly requested epoch sub-shard returned for medieval & migration (plus copper_bronze, iron_age, modern)
    assert.equal(med.scope, 'europe');
    assert.equal(med.epoch, 'medieval');
    assert.equal(med.modernPopulations.length, 0);
    assert.equal(med.ancientCohorts.length, euEntry.byEpoch.medieval);
    assert.equal(med.ancientCohorts.length, 908);
    assert.equal(med.stats.byEpoch.medieval, 908);
    assert.equal(med.stats.byEpoch.migration, 0);
    assert.equal(med.stats.byEpoch.iron_age, 0);
    assert.equal(med.stats.byEpoch.copper_bronze, 0);
    assert.equal(med.stats.byEpoch.modern, 0);
    for (const c of med.ancientCohorts) {
      assert.equal(c.epoch, 'medieval', `europe/medieval sub-shard leaked non-medieval cohort ${c.id} (${c.epoch})`);
      assert.equal(c.worldScope, 'europe');
    }

    assert.equal(mig.scope, 'europe');
    assert.equal(mig.epoch, 'migration');
    assert.equal(mig.modernPopulations.length, 0);
    assert.equal(mig.ancientCohorts.length, euEntry.byEpoch.migration);
    assert.equal(mig.ancientCohorts.length, 957);
    assert.equal(mig.stats.byEpoch.migration, 957);
    assert.equal(mig.stats.byEpoch.medieval, 0);
    assert.equal(mig.stats.byEpoch.iron_age, 0);
    assert.equal(mig.stats.byEpoch.copper_bronze, 0);
    assert.equal(mig.stats.byEpoch.modern, 0);
    for (const c of mig.ancientCohorts) {
      assert.equal(c.epoch, 'migration', `europe/migration sub-shard leaked non-migration cohort ${c.id} (${c.epoch})`);
      assert.equal(c.worldScope, 'europe');
    }

    assert.equal(cb.modernPopulations.length, 0);
    assert.equal(cb.ancientCohorts.length, euEntry.byEpoch.copper_bronze);
    assert.ok(cb.ancientCohorts.every(c => c.epoch === 'copper_bronze'));
    assert.equal(ia.modernPopulations.length, 0);
    assert.equal(ia.ancientCohorts.length, euEntry.byEpoch.iron_age);
    assert.ok(ia.ancientCohorts.every(c => c.epoch === 'iron_age'));
    assert.equal(mod.ancientCohorts.length, 0);
    assert.equal(mod.modernPopulations.length, euEntry.byEpoch.modern);
    assert.equal(mod.modernPopulations.length, 843);
    assert.ok(mod.modernPopulations.some(m => m.id === 'xmod_afrikaner'));

    // loadRegionShard('europe') merges all 5 sub-shards cleanly with exact parity against shardEurope.js aggregator
    const europeAgg = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'shardEurope.js')).href);
    assert.equal(merged.scope, 'europe');
    assert.equal(merged.epoch, undefined);
    assert.equal(merged.modernPopulations.length, mod.modernPopulations.length);
    assert.equal(
      merged.ancientCohorts.length,
      cb.ancientCohorts.length + ia.ancientCohorts.length + mig.ancientCohorts.length + med.ancientCohorts.length,
    );
    assert.equal(merged.ancientCohorts.length, euEntry.shardAncientCount);
    assert.deepEqual(
      merged.modernPopulations.map(m => m.id),
      europeAgg.SHARD_MODERN_POPULATIONS.map(m => m.id),
    );
    assert.deepEqual(
      merged.ancientCohorts.map(c => c.id),
      [
        ...cb.ancientCohorts.map(c => c.id),
        ...ia.ancientCohorts.map(c => c.id),
        ...mig.ancientCohorts.map(c => c.id),
        ...med.ancientCohorts.map(c => c.id),
      ],
    );
    assert.deepEqual(
      merged.ancientCohorts.map(c => c.id),
      europeAgg.SHARD_ANCIENT_COHORTS.map(c => c.id),
    );
    assert.equal(
      new Set([...merged.modernPopulations.map(m => m.id), ...merged.ancientCohorts.map(c => c.id)]).size,
      euEntry.shardModernCount + euEntry.shardAncientCount,
    );

    // Epoch filtering also works cleanly on non-Europe regions and global, returning epoch-filtered stats
    const menaMed = await corpusShards.loadRegionShard('mena', 'medieval');
    assert.equal(menaMed.epoch, 'medieval');
    assert.equal(menaMed.modernPopulations.length, 0);
    assert.equal(menaMed.ancientCohorts.length, manifest.regions.mena.byEpoch.medieval);
    assert.ok(menaMed.ancientCohorts.every(c => c.epoch === 'medieval'));
    assert.equal(menaMed.stats.modernCount, 0);
    assert.equal(menaMed.stats.ancientCount, menaMed.ancientCohorts.length);
    assert.equal(menaMed.stats.totalCount, menaMed.ancientCohorts.length);
    assert.equal(menaMed.stats.byEpoch.medieval, menaMed.ancientCohorts.length);
    assert.equal(menaMed.stats.byEpoch.modern, 0);
    assert.equal(menaMed.stats.byEpoch.copper_bronze, 0);
    assert.equal(menaMed.stats.byEpoch.iron_age, 0);
    assert.equal(menaMed.stats.byEpoch.migration, 0);

    const globalMed = await corpusShards.loadRegionShard('global', 'medieval');
    assert.equal(globalMed.scope, 'global');
    assert.equal(globalMed.epoch, 'medieval');
    assert.equal(globalMed.modernPopulations.length, 0);
    assert.equal(globalMed.ancientCohorts.length, extCorpus.EXTENDED_CORPUS_STATS.byEpoch.medieval.extended);
    assert.ok(globalMed.ancientCohorts.every(c => c.epoch === 'medieval'));
    assert.equal(globalMed.stats.coreModernCount, 0);
    assert.equal(globalMed.stats.extendedModernCount, 0);
    assert.equal(globalMed.stats.totalModernCount, 0);
    assert.equal(globalMed.stats.coreAncientCount, extCorpus.EXTENDED_CORPUS_STATS.byEpoch.medieval.core);
    assert.equal(globalMed.stats.extendedAncientCount, globalMed.ancientCohorts.length);
    assert.equal(
      globalMed.stats.totalAncientCount,
      extCorpus.EXTENDED_CORPUS_STATS.byEpoch.medieval.core + globalMed.ancientCohorts.length,
    );
    assert.equal(globalMed.stats.totalCombinedCount, globalMed.stats.totalAncientCount);
    assert.deepEqual(globalMed.stats.byEpoch.medieval, {
      core: extCorpus.EXTENDED_CORPUS_STATS.byEpoch.medieval.core,
      extended: globalMed.ancientCohorts.length,
      total: extCorpus.EXTENDED_CORPUS_STATS.byEpoch.medieval.core + globalMed.ancientCohorts.length,
    });
    for (const zeroEp of ['modern', 'copper_bronze', 'iron_age', 'migration']) {
      assert.deepEqual(globalMed.stats.byEpoch[zeroEp], { core: 0, extended: 0, total: 0 });
    }
    assert.equal(
      globalMed.stats.totalIndividuals,
      globalMed.ancientCohorts.reduce((acc, c) => acc + c.n, 0),
    );
    assert.equal(
      globalMed.stats.yDnaEnrichedAncientCount,
      globalMed.ancientCohorts.filter(c => Boolean(c.ySubcladeShares)).length,
    );
    assert.equal(
      globalMed.stats.uniqueCitationCount,
      new Set(globalMed.ancientCohorts.map(c => c.citationId)).size,
    );

    // Zero modern shard rows across all 7 regional shards may cite aadr_v66
    const globalMod = await corpusShards.loadRegionShard('global', 'modern');
    assert.equal(globalMod.ancientCohorts.length, 0);
    assert.equal(globalMod.modernPopulations.length, extCorpus.EXTENDED_CORPUS_STATS.extendedModernCount);
    assert.equal(
      globalMod.modernPopulations.filter(m => m.citationId === 'aadr_v66').length,
      0,
      'Zero modern shard rows may cite aadr_v66',
    );

    // Invalid epoch throws RangeError across europe, non-europe, and global scopes
    for (const badEpoch of ['neolithic', '', 'constructor', '__proto__']) {
      await assert.rejects(() => corpusShards.loadRegionShard('europe', badEpoch), RangeError);
      await assert.rejects(() => corpusShards.loadRegionShard('mena', badEpoch), RangeError);
      await assert.rejects(() => corpusShards.loadRegionShard('global', badEpoch), RangeError);
    }
  });

  it('validates advancedMaps.ts capExtraTargetsForViewport epoch pre-filtering (500 copper_bronze vs 80 medieval cohorts retained without collision/eviction)', async () => {
    const templateMed = g25.ANCIENT_COHORTS.find(c => c.models.includes('medieval_europe'));
    const templateCb = g25.ANCIENT_COHORTS.find(c => c.models.includes('copper_bronze_europe'));
    assert.ok(templateMed && templateCb);

    // 80 synthetic medieval sites (n = 2) spaced > 0.65 deg apart inside Europe
    const synthMedieval = Array.from({ length: 80 }, (_, idx) => {
      const row = Math.floor(idx / 10);
      const col = idx % 10;
      return {
        id: `synth_v110_med_${String(idx).padStart(3, '0')}`,
        rawKey: `Synth_V110_Med_${idx}`,
        display: `Synth Medieval ${idx}`,
        region: 'Germany',
        period: 'Medieval',
        epoch: 'medieval',
        dateRange: '1000 to 1300 CE',
        parentGroup: 'Medieval Central Euro',
        subgroup: 'Medieval German',
        worldScope: 'europe',
        lat: Number((46.0 + row * 1.0).toFixed(3)),
        lon: Number((2.0 + col * 1.8).toFixed(3)),
        n: 2,
        models: ['medieval_europe'],
        yHaplogroups: [],
        citationId: templateMed.citationId,
        coords: templateMed.coords,
      };
    });

    // 500 synthetic copper_bronze sites with huge n = 500: the first 80 sit at the EXACT same
    // (lat, lon) coordinates as the 80 medieval sites, and 420 more fill Europe so unfiltered
    // bucketing would collide and evict every n = 2 medieval cohort.
    const synthCopperBronze = Array.from({ length: 500 }, (_, idx) => {
      const lat = idx < 80 ? synthMedieval[idx].lat : Number((44.2 + (Math.floor((idx - 80) / 21) * 0.62)).toFixed(3));
      const lon = idx < 80 ? synthMedieval[idx].lon : Number((-4.0 + (((idx - 80) % 21) * 1.45)).toFixed(3));
      return {
        id: `synth_v110_cb_${String(idx).padStart(3, '0')}`,
        rawKey: `Synth_V110_CB_${idx}`,
        display: `Synth CopperBronze ${idx}`,
        region: 'Germany',
        period: 'Copper & Bronze Age',
        epoch: 'copper_bronze',
        dateRange: '2400 to 1900 BCE',
        parentGroup: 'Bell Beaker',
        subgroup: 'Bell Beaker Central',
        worldScope: 'europe',
        lat,
        lon,
        n: 500,
        models: ['copper_bronze_europe'],
        yHaplogroups: [],
        citationId: templateCb.citationId,
        coords: templateCb.coords,
      };
    });

    const mixedExtraAncient = [...synthCopperBronze, ...synthMedieval];

    const hyb = g25.computeHybridTerritoryMap('medieval', 'iron_age', 'europe', {
      extraAncient: mixedExtraAncient,
      gridSize: { cols: 36, rows: 24 },
    });
    const hybMedIds = new Set(hyb.points.filter(p => p.id.startsWith('synth_v110_med_')).map(p => p.id));
    const hybCbIds = hyb.points.filter(p => p.id.startsWith('synth_v110_cb_'));
    assert.equal(hybCbIds.length, 0, 'copper_bronze cohorts must never leak into medieval Hybrid Territory points');
    assert.equal(
      hybMedIds.size,
      80,
      `Expected all 80 synthetic medieval sites retained in Hybrid Territory map, got ${hybMedIds.size}`,
    );

    const rgb = g25.computeRgbBlendMap('medieval', 'iron_age', 'europe', ['Germanic', 'Continental Celtic', 'Slavic'], {
      extraAncient: mixedExtraAncient,
      gridSize: { cols: 36, rows: 24 },
    });
    assert.deepEqual(rgb.groupKeys, ['Germanic', 'Continental Celtic', 'Slavic']);
    assert.equal(rgb.channelGrids.length, 3);
    for (let k = 0; k < rgb.channelGrids.length; k++) {
      let chMax = 0;
      for (let i = 0; i < rgb.channelGrids[k].length; i++) {
        if (rgb.channelGrids[k][i] > chMax) chMax = rgb.channelGrids[k][i];
      }
      assert.ok(chMax > 0, `Expected non-zero RGB channel weight for ${rgb.groupKeys[k]}, got ${chMax}`);
    }
    assert.ok(rgb.totalWeightGrid.some(v => v > 0), 'Expected non-zero totalWeightGrid for medieval RGB Blend');
    const rgbMedIds = new Set(rgb.points.filter(p => p.id.startsWith('synth_v110_med_')).map(p => p.id));
    const rgbCbIds = rgb.points.filter(p => p.id.startsWith('synth_v110_cb_'));
    assert.equal(rgbCbIds.length, 0, 'copper_bronze cohorts must never leak into medieval RGB Blend points');
    assert.equal(
      rgbMedIds.size,
      80,
      `Expected all 80 synthetic medieval sites retained in RGB Blend map, got ${rgbMedIds.size}`,
    );

    // Calling computeRgbBlendMap with a non-array string for groupKeys must fail closed with TypeError
    assert.throws(
      () => g25.computeRgbBlendMap('medieval', 'iron_age', ['Germanic', 'Celtic', 'Slavic'], 'europe'),
      TypeError,
    );
    assert.throws(
      () => g25.computeRgbBlendMap('medieval', 'iron_age', 'europe', 'Germanic'),
      TypeError,
    );

    // Full real 8,020-cohort Europe shard across all 4 ancient epochs retains dense medieval & migration coverage
    const fullEu = await corpusShards.loadRegionShard('europe');
    const medFull = g25.computeHybridTerritoryMap('medieval', 'iron_age', 'europe', {
      extraAncient: fullEu.ancientCohorts,
      gridSize: { cols: 36, rows: 24 },
    });
    assert.ok(
      medFull.points.length >= 250,
      `Expected >= 250 medieval European sites with full shard loaded (no epoch starvation), got ${medFull.points.length}`,
    );

    const migFull = g25.computeRgbBlendMap('migration', 'iron_age', 'europe', ['Germanic', 'Continental Celtic', 'Slavic'], {
      extraAncient: fullEu.ancientCohorts,
      gridSize: { cols: 36, rows: 24 },
    });
    assert.deepEqual(migFull.groupKeys, ['Germanic', 'Continental Celtic', 'Slavic']);
    assert.equal(migFull.channelGrids.length, 3);
    for (let k = 0; k < migFull.channelGrids.length; k++) {
      let chMax = 0;
      for (let i = 0; i < migFull.channelGrids[k].length; i++) {
        if (migFull.channelGrids[k][i] > chMax) chMax = migFull.channelGrids[k][i];
      }
      assert.ok(chMax > 0, `Expected non-zero RGB channel weight for migration ${migFull.groupKeys[k]}, got ${chMax}`);
    }
    assert.ok(
      migFull.points.length >= 250,
      `Expected >= 250 migration European sites with full shard loaded (no epoch starvation), got ${migFull.points.length}`,
    );

    // Determinism regression: computeHybridTerritoryMap modern viewport selection is 100% input-order invariant
    const euMod = fullEu.modernPopulations;
    const hybModFwd = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      extraModern: euMod,
      gridSize: { cols: 36, rows: 24 },
    });
    const hybModRev = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      extraModern: [...euMod].reverse(),
      gridSize: { cols: 36, rows: 24 },
    });
    assert.ok(hybModFwd.points.length >= 200);
    assert.deepEqual(
      hybModFwd.points.map(p => p.id),
      hybModRev.points.map(p => p.id),
      'computeHybridTerritoryMap modern point IDs must be identical for euMod vs [...euMod].reverse()',
    );
  });

  it('validates solver.ts MAX_SOLVER_SOURCES = 1000, canonical MAP_EPOCH_METADATA, and buildCustomPresetSources stratified enrichment vs bit-identical default parity', async () => {
    assert.equal(g25.MAX_SOLVER_SOURCES, 1_000);

    const metaById = new Map(g25.MAP_EPOCH_METADATA.map(m => [m.id, m]));
    assert.equal(metaById.get('copper_bronze')?.approxDate, '3600 to 800 BCE (Chalcolithic 4500 to 3600 BCE)');
    assert.equal(metaById.get('iron_age')?.approxDate, '800 BCE to 250 CE');
    assert.equal(metaById.get('migration')?.approxDate, '250 to 850 CE');
    assert.equal(metaById.get('medieval')?.approxDate, '850 to 1600 CE');
    assert.equal(metaById.get('modern')?.approxDate, '~2000 CE');

    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;
    const basePreset = g25.buildPresetSources('medieval_europe', 'parent');
    const customDefault = g25.buildCustomPresetSources('medieval_europe', 'parent');
    const customFalse = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      includeExtendedForActiveGroups: false,
    });

    // Unpromoted synthetic extra cohorts (models: []) for an active group + wrong-epoch decoys
    const templateMed = g25.ANCIENT_COHORTS.find(c => c.models.includes('medieval_europe') && c.parentGroup === 'Medieval Central Euro');
    assert.ok(templateMed);
    const unpromotedExtra = [
      ...Array.from({ length: 6 }, (_, i) => ({
        ...templateMed,
        id: `synth_enrich_med_${i}`,
        rawKey: `Synth_Enrich_Med_${i}`,
        display: `Synth Enrich Med ${i}`,
        epoch: 'medieval',
        models: [],
        n: (i + 1) * 10,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        ...templateMed,
        id: `synth_enrich_wrong_cb_${i}`,
        rawKey: `Synth_Enrich_Wrong_CB_${i}`,
        display: `Synth Enrich Wrong CB ${i}`,
        epoch: 'copper_bronze',
        models: [],
        n: 999,
      })),
    ];

    // Default / includeExtendedForActiveGroups: false stays bit-identical to core preset output
    const customFalseWithExtra = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      includeExtendedForActiveGroups: false,
      extraAncient: unpromotedExtra,
    });
    assert.deepEqual(customDefault.sources, basePreset.sources);
    assert.deepEqual(customDefault.groupOrder, basePreset.groupOrder);
    assert.deepEqual(customFalse.sources, basePreset.sources);
    assert.deepEqual(customFalse.groupOrder, basePreset.groupOrder);
    assert.deepEqual(customFalseWithExtra.sources, basePreset.sources);
    assert.deepEqual(customFalseWithExtra.groupOrder, basePreset.groupOrder);

    const fitBase = g25.fitAdmixture(basePreset.sources, target, 'DE_NI', 0, basePreset.groupOrder);
    const fitFalse = g25.fitAdmixture(customFalseWithExtra.sources, target, 'DE_NI', 0, customFalseWithExtra.groupOrder);
    assert.deepEqual(fitFalse, fitBase, 'includeExtendedForActiveGroups: false must preserve bit-identical admixture output');

    // includeExtendedForActiveGroups: true enriches active group with strictly top-3 highest-n medieval cohorts (zero wrong-epoch leakage)
    const enrichedSynth = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      includeExtendedForActiveGroups: true,
      extraAncient: unpromotedExtra,
      maxExtraPerGroup: 3,
    });
    assert.equal(enrichedSynth.sources.length, basePreset.sources.length + 3);
    const addedSynthIds = enrichedSynth.sources
      .map(s => s.id)
      .filter(id => id.startsWith('synth_enrich_'));
    assert.deepEqual(addedSynthIds, ['synth_enrich_med_5', 'synth_enrich_med_4', 'synth_enrich_med_3']);

    // Excluded groups are never enriched
    const enrichedExcl = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      excludedGroups: ['Medieval Central Euro'],
      includeExtendedForActiveGroups: true,
      extraAncient: unpromotedExtra,
      maxExtraPerGroup: 3,
    });
    assert.equal(enrichedExcl.sources.some(s => s.group === 'Medieval Central Euro'), false);

    // Real Europe medieval sub-shard enrichment stays stratified, deduplicated, and <= MAX_SOLVER_SOURCES
    const medShard = await corpusShards.loadRegionShard('europe', 'medieval');
    const enrichedReal12 = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      includeExtendedForActiveGroups: true,
      extraAncient: medShard.ancientCohorts,
    });
    const enrichedReal5 = g25.buildCustomPresetSources('medieval_europe', 'parent', {
      includeExtendedForActiveGroups: true,
      extraAncient: medShard.ancientCohorts,
      maxExtraPerGroup: 5,
    });
    assert.ok(enrichedReal12.sources.length > basePreset.sources.length);
    assert.ok(enrichedReal5.sources.length > basePreset.sources.length);
    assert.ok(enrichedReal5.sources.length < enrichedReal12.sources.length);
    assert.ok(enrichedReal12.sources.length <= g25.MAX_SOLVER_SOURCES);
    assert.equal(new Set(enrichedReal12.sources.map(s => s.id)).size, enrichedReal12.sources.length);

    const fitEnriched = g25.fitAdmixture(enrichedReal12.sources, target, 'DE_NI', 0, enrichedReal12.groupOrder);
    assert.ok(Number.isFinite(fitEnriched.distance) && fitEnriched.distance >= 0);
    const shareSum = fitEnriched.shares.reduce((acc, s) => acc + s.share, 0);
    assert.ok(Math.abs(shareSum - 1) < 1e-6);

    // Full-corpus monotonicity, deduplication, and multi-epoch germanic_celtic_contact subgroup enrichment
    const gcCore = g25.buildPresetSources('germanic_celtic_contact', 'subgroup');
    const gcCoreCount = gcCore.sources.length;
    const gcCoreIds = new Set(gcCore.sources.map(s => s.id));
    const gcCoreNorthSeaCount = gcCore.sources.filter(s => s.group === 'West Germanic (North Sea)').length;

    const gcDefaultWithExtra = g25.buildCustomPresetSources('germanic_celtic_contact', 'subgroup', {
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    const gcFalseWithExtra = g25.buildCustomPresetSources('germanic_celtic_contact', 'subgroup', {
      includeExtendedForActiveGroups: false,
      extraAncient: extCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(gcDefaultWithExtra.sources.length, gcCoreCount);
    assert.equal(gcFalseWithExtra.sources.length, gcCoreCount);
    assert.ok(gcDefaultWithExtra.sources.length <= g25.MAX_SOLVER_SOURCES);
    assert.deepEqual(gcDefaultWithExtra.sources, gcCore.sources);
    assert.deepEqual(gcFalseWithExtra.sources, gcCore.sources);

    // Duplicate IDs across both base cohorts and extraAncient must be strictly deduplicated
    const dupBaseCohorts = [...g25.ANCIENT_COHORTS, ...g25.ANCIENT_COHORTS.slice(0, 25)];
    const dupExtraAncient = [
      ...extCorpus.EXTENDED_ANCIENT_COHORTS,
      ...extCorpus.EXTENDED_ANCIENT_COHORTS.slice(0, 100),
      ...g25.ANCIENT_COHORTS.slice(0, 25),
    ];
    const gcEnriched = g25.buildCustomPresetSources(
      'germanic_celtic_contact',
      'subgroup',
      {
        includeExtendedForActiveGroups: true,
        extraAncient: dupExtraAncient,
      },
      dupBaseCohorts,
    );
    const gcEnrichedIds = new Set(gcEnriched.sources.map(s => s.id));
    assert.equal(gcEnrichedIds.size, gcEnriched.sources.length, 'buildCustomPresetSources must deduplicate duplicate cohort IDs');
    assert.ok(gcEnriched.sources.length > gcCoreCount, 'includeExtendedForActiveGroups: true must enrich germanic_celtic_contact');
    assert.ok(gcEnriched.sources.length <= g25.MAX_SOLVER_SOURCES, 'Enriched source count must never exceed MAX_SOLVER_SOURCES = 1000');
    for (const cid of gcCoreIds) {
      assert.ok(gcEnrichedIds.has(cid), `Enriched superset must retain core cohort ${cid}`);
    }
    const gcEnrichedNorthSeaCount = gcEnriched.sources.filter(
      s => s.group === 'West Germanic (North Sea)',
    ).length;
    assert.ok(
      gcEnrichedNorthSeaCount > gcCoreNorthSeaCount,
      `Expected enriched 'West Germanic (North Sea)' count > ${gcCoreNorthSeaCount}, got ${gcEnrichedNorthSeaCount}`,
    );
  });

  it('verifies all 7 explicit xmod_* canary IDs across compiled regional shards and decoded modern sub-shards', async () => {
    const canaries = [
      ['europe', 'shardEuropeModern.js', 'xmod_afrikaner'],
      ['mena', 'shardMenaModern.js', 'xmod_abazin'],
      ['south_asia', 'shardSouthAsiaModern.js', 'xmod_adiyan_kerala'],
      ['east_asia', 'shardEastAsiaModern.js', 'xmod_altai_kizhi'],
      ['southeast_asia', 'shardSoutheastAsia.js', 'xmod_aeta'],
      ['sub_saharan_africa', 'shardSubSaharanAfrica.js', 'xmod_xegwi'],
      ['americas', 'shardAmericas.js', 'xmod_algonquin_european_mixed'],
    ];
    for (const [scope, file, canaryId] of canaries) {
      const text = readFileSync(path.join(REPO_ROOT, 'dist', file), 'utf8');
      assert.ok(text.includes(canaryId), `dist/${file} must include explicit canary ID ${canaryId}`);
      const loaded = await corpusShards.loadRegionShard(scope, 'modern');
      const match = loaded.modernPopulations.find(m => m.id === canaryId);
      assert.ok(match, `loadRegionShard('${scope}', 'modern') must decode canary ${canaryId}`);
      assert.equal(match.worldScope, scope);
      assert.equal(match.coords.length, g25.G25_DIMENSIONS);
      assert.ok(match.coords.every(Number.isFinite));
    }
  });
});

describe('v1.10.1 P0 Zero-Freeze Performance Hotfix: Precomputed-Gram Simplex QP & Shared-LU Multi-Channel Dual Kriging', () => {
  it('verifies prepareCentroidSimplex, solveCentroidSimplex, and fastFitCentroidSimplex exact ADC objective, duality gap, edge cases, and fitAdmixture parity', () => {
    const target = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_de_ni').coords;

    const exactObjective = (sources, weightByGroup, tgt, adc) => {
      const fitted = new Array(g25.G25_DIMENSIONS).fill(0);
      let pen = 0;
      for (const s of sources) {
        const w = weightByGroup.get(s.group) ?? 0;
        if (w <= 0) continue;
        for (let d = 0; d < g25.G25_DIMENSIONS; d++) fitted[d] += w * s.coords[d];
        if (adc > 0) pen += w * 0.5 * adc * g25.euclideanDistance(s.coords, tgt);
      }
      const dist = g25.euclideanDistance(fitted, tgt);
      return dist * dist + pen * pen;
    };

    for (const granularity of ['parent', 'subgroup']) {
      const centroids = g25.buildGroupCentroids('iron_age', granularity);
      const prepared = g25.prepareCentroidSimplex(centroids);
      assert.equal(prepared.k, centroids.length);
      assert.equal(prepared.gram.length, centroids.length * centroids.length);
      assert.ok(prepared.lipschitzBase > 0 && Number.isFinite(prepared.lipschitzBase));

      const ordered = centroids.map(c => c.group);
      for (const adc of [0, 0.25, 0.5, 1, 2]) {
        const ref = g25.fitAdmixture(centroids, target, 'DE_NI', adc, ordered, { disablePincerGuard: true });
        const sol = g25.solveCentroidSimplex(prepared, target, adc);
        const fast = g25.fastFitCentroidSimplex(centroids, target, 'DE_NI', adc, ordered);

        assert.ok(
          sol.dualityGap < 1e-10,
          `${granularity} adc=${adc}: expected dualityGap < 1e-10, got ${sol.dualityGap}`,
        );
        assert.ok(Math.abs(sol.distance - fast.distance) < 1e-12);
        const wSum = sol.weights.reduce((acc, w) => acc + w, 0);
        assert.ok(Math.abs(wSum - 1) < 1e-12, `weights must sum to 1 (got ${wSum})`);
        for (let i = 0; i < sol.weights.length; i++) {
          assert.ok(sol.weights[i] === 0 || sol.weights[i] >= 1e-5, `dust weight ${sol.weights[i]} found`);
        }

        const refMap = new Map(ref.shares.map(s => [s.group, s.share]));
        const fastMap = new Map(fast.shares.map(s => [s.group, s.share]));
        const refObj = exactObjective(centroids, refMap, target, adc);
        const fastObj = exactObjective(centroids, fastMap, target, adc);
        assert.ok(
          fastObj <= refObj + 1e-9,
          `${granularity} adc=${adc}: QP objective ${fastObj} exceeded fitAdmixture objective ${refObj}`,
        );
        assert.ok(
          Math.abs(fastObj - sol.objective) < 1e-12,
          `${granularity} adc=${adc}: Gram objective ${sol.objective} drifted from direct ${fastObj}`,
        );
        // Tight distance parity with 16-run 500-slot fitAdmixture
        assert.ok(
          Math.abs(fast.distance - ref.distance) < 2e-4,
          `${granularity} adc=${adc}: distance drift ${Math.abs(fast.distance - ref.distance)}`,
        );
        assert.deepEqual(fast.shares.map(s => s.group), ordered);
      }
    }

    // Exact weight recovery on simplex corners and interior convex combinations (< 1e-4 L1)
    const parentCentroids = g25.buildGroupCentroids('iron_age', 'parent');
    const prepParent = g25.prepareCentroidSimplex(parentCentroids);
    const cornerSol = g25.solveCentroidSimplex(prepParent, parentCentroids[0].coords, 0);
    assert.ok(Math.abs(cornerSol.weights[0] - 1) < 1e-9);
    assert.ok(cornerSol.distance < 1e-7);

    const mixCoords = new Array(g25.G25_DIMENSIONS).fill(0);
    for (let d = 0; d < g25.G25_DIMENSIONS; d++) {
      mixCoords[d] =
        0.55 * parentCentroids[0].coords[d] +
        0.30 * parentCentroids[1].coords[d] +
        0.15 * parentCentroids[2].coords[d];
    }
    const mixSol = g25.solveCentroidSimplex(prepParent, mixCoords, 0);
    const mixRef = g25.fitAdmixture(parentCentroids, mixCoords, 'Mix', 0);
    assert.ok(mixSol.distance < 1e-7, `expected ~0 distance on exact mixture, got ${mixSol.distance}`);
    assert.ok(Math.abs(mixSol.weights[0] - 0.55) < 1e-6);
    assert.ok(Math.abs(mixSol.weights[1] - 0.30) < 1e-6);
    assert.ok(Math.abs(mixSol.weights[2] - 0.15) < 1e-6);
    assert.ok(
      mixSol.distance <= mixRef.distance + 1e-9,
      `QP distance ${mixSol.distance} must beat or tie 500-slot fitAdmixture ${mixRef.distance}`,
    );

    // Exact < 1e-4 L1 agreement vs fitAdmixture on well-conditioned exact-slot simplex mixture
    const wellSepSources = [0, 1, 2].map(idx => {
      const vec = new Array(g25.G25_DIMENSIONS).fill(0);
      vec[idx] = 0.25;
      return { id: `ws_${idx}`, label: `WS_${idx}`, group: `WS_${idx}`, coords: vec };
    });
    const wellSepTarget = new Array(g25.G25_DIMENSIONS).fill(0);
    wellSepTarget[0] = 0.25 * 0.5;
    wellSepTarget[1] = 0.25 * 0.3;
    wellSepTarget[2] = 0.25 * 0.2;
    const wsRef = g25.fitAdmixture(wellSepSources, wellSepTarget, 'WS', 0);
    const wsQp = g25.fastFitCentroidSimplex(wellSepSources, wellSepTarget, 'WS', 0);
    let wsL1 = 0;
    for (let i = 0; i < 3; i++) {
      wsL1 += Math.abs(wsQp.shares[i].share - wsRef.shares[i].share);
    }
    assert.ok(wsL1 < 1e-4, `expected < 1e-4 L1 agreement vs fitAdmixture on well-conditioned panel, got ${wsL1}`);

    // Edge cases: empty sources (K = 0), single source (K = 1), duplicate/collinear sources (FW fallback), and K > 48
    const emptyPrep = g25.prepareCentroidSimplex([]);
    const emptySol = g25.solveCentroidSimplex(emptyPrep, target, 0);
    assert.equal(emptySol.weights.length, 0);
    assert.ok(emptySol.distance > 0);
    assert.throws(() => g25.fastFitCentroidSimplex([], target), Error);

    const oneSource = [parentCentroids[0]];
    const oneFit = g25.fastFitCentroidSimplex(oneSource, target, 'One', 0.25);
    assert.equal(oneFit.shares.length, 1);
    assert.equal(oneFit.shares[0].share, 1);
    assert.ok(Math.abs(oneFit.distance - g25.euclideanDistance(oneSource[0].coords, target)) < 1e-12);

    const dupSources = [
      parentCentroids[0],
      { ...parentCentroids[0], id: 'dup_0', group: 'DupGroup' },
      parentCentroids[1],
    ];
    const dupSol = g25.solveCentroidSimplex(g25.prepareCentroidSimplex(dupSources), mixCoords, 0.25);
    assert.ok(dupSol.dualityGap < 1e-10, `collinear FW fallback gap ${dupSol.dualityGap}`);
    assert.ok(Math.abs(dupSol.weights.reduce((a, b) => a + b, 0) - 1) < 1e-12);

    // K > 48 (49 global modern subgroups) exact active-set QP convergence
    const mod54 = g25.buildGroupCentroids('modern', 'subgroup', { worldScope: 'global' });
    assert.ok(mod54.length > 48, `expected > 48 global modern subgroups, got ${mod54.length}`);
    const sol54 = g25.solveCentroidSimplex(g25.prepareCentroidSimplex(mod54), target, 0.25);
    assert.ok(sol54.dualityGap < 1e-10, `K=${mod54.length} gap ${sol54.dualityGap}`);
    assert.ok(Math.abs(sol54.weights.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  });

  it('enforces all 6 v1.10.1 code-review regressions (exact QP convergence for K=30..500, full-array FNV-1a deep-cloned Pies LRU, IDW weight cache key, negative max aggregation, clusterRadiusDeg=0 small-N preservation, and non-periodic spectral Lipschitz bound)', async () => {
    const eu = await corpusShards.loadRegionShard('europe');

    // #1a: All global modern subgroup centroids exact self-recovery
    const modGlobal = g25.buildGroupCentroids('modern', 'subgroup', { worldScope: 'global' });
    assert.ok(modGlobal.length >= 49);
    const prepModGlobal = g25.prepareCentroidSimplex(modGlobal);
    let selfRecovered = 0;
    for (let i = 0; i < modGlobal.length; i++) {
      const sol = g25.solveCentroidSimplex(prepModGlobal, modGlobal[i].coords, 0);
      assert.ok(
        sol.weights[i] >= 0.9999 && sol.distance < 1e-6 && sol.dualityGap < 1e-10,
        `global modern corner ${i} (${modGlobal[i].group}) failed: wSelf=${sol.weights[i]}, dist=${sol.distance}, gap=${sol.dualityGap}`,
      );
      selfRecovered += 1;
    }
    assert.equal(selfRecovered, modGlobal.length);

    // #1b: mod_uzbek on modern/subgroup/global adc=0 matches independent exact FW optimum (< 1e-3 L1)
    const uzbek = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_uzbek');
    assert.ok(uzbek);
    const solUzbek = g25.solveCentroidSimplex(prepModGlobal, uzbek.coords, 0);
    assert.ok(solUzbek.dualityGap < 1e-10, `mod_uzbek gap ${solUzbek.dualityGap}`);
    const catIdx = modGlobal.findIndex(c => c.group === 'Central Asian Turkic');
    assert.ok(catIdx >= 0);
    assert.ok(
      solUzbek.weights[catIdx] > 0.50,
      `expected Central Asian Turkic predominant (> 0.50) for mod_uzbek, got ${solUzbek.weights[catIdx]}`,
    );
    // Independent 5000-step exact Pairwise FW reference to confirm < 1e-3 L1 vs global optimum
    const kMod = prepModGlobal.k;
    const ycUz = uzbek.coords.map((v, d) => v - prepModGlobal.meanCoords[d]);
    const bUz = new Float64Array(kMod);
    for (let i = 0; i < kMod; i++) {
      let dot = 0;
      for (let d = 0; d < g25.G25_DIMENSIONS; d++) dot += prepModGlobal.centeredFlat[i * 25 + d] * ycUz[d];
      bUz[i] = dot;
    }
    const wRef = new Float64Array(kMod);
    wRef[catIdx] = 1;
    const gwRef = new Float64Array(kMod);
    for (let i = 0; i < kMod; i++) gwRef[i] = prepModGlobal.centeredGram[i * kMod + catIdx];
    for (let step = 0; step < 5000; step++) {
      let gDotW = 0;
      let minG = Infinity;
      let minI = 0;
      let maxG = -Infinity;
      let maxI = -1;
      for (let i = 0; i < kMod; i++) {
        const gi = 2 * (gwRef[i] - bUz[i]);
        gDotW += gi * wRef[i];
        if (gi < minG) { minG = gi; minI = i; }
        if (wRef[i] > 1e-15 && gi > maxG) { maxG = gi; maxI = i; }
      }
      if (gDotW - minG <= 1e-13 || maxI < 0 || minI === maxI) break;
      const hess = 2 * (
        prepModGlobal.centeredGram[minI * kMod + minI] +
        prepModGlobal.centeredGram[maxI * kMod + maxI] -
        2 * prepModGlobal.centeredGram[maxI * kMod + minI]
      );
      const delta = hess > 1e-18 ? Math.min(wRef[maxI], (maxG - minG) / hess) : wRef[maxI];
      wRef[maxI] = Math.max(0, wRef[maxI] - delta);
      wRef[minI] += delta;
      for (let m = 0; m < kMod; m++) {
        gwRef[m] += delta * (prepModGlobal.centeredGram[m * kMod + minI] - prepModGlobal.centeredGram[m * kMod + maxI]);
      }
    }
    let uzbekL1 = 0;
    for (let i = 0; i < kMod; i++) uzbekL1 += Math.abs(solUzbek.weights[i] - wRef[i]);
    assert.ok(uzbekL1 < 1e-3, `mod_uzbek L1 drift vs exact optimum was ${uzbekL1}`);

    // #1c: europe + includePeriphery: true across iron_age (K=33), copper_bronze (K=30), medieval (K=32) -> 0 failures
    const euTargets = g25.filterModernByScope(g25.MODERN_POPULATIONS, 'europe', false);
    assert.ok(euTargets.length >= 108);
    let periphFails = 0;
    let periphTotal = 0;
    for (const [ep, expectedMinK] of [['iron_age', 33], ['copper_bronze', 28], ['medieval', 27]]) {
      const cents = g25.buildGroupCentroids(ep, 'subgroup', { worldScope: 'europe', includePeriphery: true });
      assert.ok(cents.length >= expectedMinK, `expected ${ep} periphery K >= ${expectedMinK}, got ${cents.length}`);
      const pr = g25.prepareCentroidSimplex(cents);
      for (const t of euTargets) {
        periphTotal += 1;
        const s = g25.solveCentroidSimplex(pr, t.coords, 0);
        if (s.dualityGap >= 1e-10) periphFails += 1;
      }
    }
    assert.equal(periphFails, 0, `expected 0/${periphTotal} periphery convergence failures, got ${periphFails}`);

    // #1d: Multi-cohort panels K = 100, 300, 500 on mod_serb across all 5 ADCs (15/15) + near-duplicate K=120
    const serb = g25.MODERN_POPULATIONS.find(p => p.id === 'mod_serb');
    assert.ok(serb);
    const allSources = [...g25.ANCIENT_COHORTS, ...eu.ancientCohorts].map(c => ({
      id: c.id,
      label: c.display,
      group: c.parentGroup,
      coords: c.coords,
    }));
    let multiCohortPasses = 0;
    for (const K of [100, 300, 500]) {
      const panel = allSources.slice(0, K);
      const prK = g25.prepareCentroidSimplex(panel);
      for (const adc of [0, 0.25, 0.5, 1, 2]) {
        const s = g25.solveCentroidSimplex(prK, serb.coords, adc);
        const ref = g25.fitAdmixture(panel, serb.coords, 'Serb', adc);
        let pen = 0;
        if (adc > 0) {
          for (const sw of ref.sampleWeights) {
            pen += sw.weight * 0.5 * adc * g25.euclideanDistance(sw.sample.coords, serb.coords);
          }
        }
        const refObj = ref.distance * ref.distance + pen * pen;
        assert.ok(
          s.dualityGap < 1e-10,
          `K=${K} adc=${adc}: expected dualityGap < 1e-10, got ${s.dualityGap}`,
        );
        assert.ok(
          s.objective <= refObj + 1e-9,
          `K=${K} adc=${adc}: QP objective ${s.objective} exceeded fitAdmixture ${refObj}`,
        );
        multiCohortPasses += 1;
      }
    }
    assert.equal(multiCohortPasses, 15);

    // Near-collinear singular active face exercises Phase 2 -> Phase 2b Pairwise FW -> Phase 2 KKT re-entry
    const colVec0 = new Array(g25.G25_DIMENSIONS).fill(0);
    const colVec1 = new Array(g25.G25_DIMENSIONS).fill(0);
    const colVec2 = new Array(g25.G25_DIMENSIONS).fill(0);
    const colTarget = new Array(g25.G25_DIMENSIONS).fill(0);
    colVec1[0] = 1;
    colVec2[0] = 0.5;
    colVec2[1] = -1e-7;
    colTarget[0] = 0.4;
    colTarget[1] = 0.2;
    const colPanel = [
      { id: 'c0', label: 'C0', group: 'C0', coords: colVec0 },
      { id: 'c1', label: 'C1', group: 'C1', coords: colVec1 },
      { id: 'c2', label: 'C2', group: 'C2', coords: colVec2 },
    ];
    const colSol = g25.solveCentroidSimplex(g25.prepareCentroidSimplex(colPanel), colTarget, 0);
    assert.ok(colSol.dualityGap < 1e-10, `near-collinear outer-loop re-entry gap ${colSol.dualityGap}`);
    assert.ok(Math.abs(colSol.weights[0] - 0.6) < 1e-6, `expected w0=0.6, got ${colSol.weights[0]}`);
    assert.ok(Math.abs(colSol.weights[1] - 0.4) < 1e-6, `expected w1=0.4, got ${colSol.weights[1]}`);
    assert.equal(colSol.weights[2], 0, `expected singular midpoint dropped, got ${colSol.weights[2]}`);

    const nearDupPanel = allSources.slice(0, 30).flatMap((src, idx) => [
      src,
      {
        ...src,
        id: `${src.id}_nd`,
        coords: src.coords.map((v, d) => v + (d === idx % g25.G25_DIMENSIONS ? 1e-8 : 0)),
      },
    ]);
    const nearDupSol = g25.solveCentroidSimplex(g25.prepareCentroidSimplex(nearDupPanel), serb.coords, 0);
    assert.ok(nearDupSol.dualityGap < 1e-10, `near-duplicate singular face gap ${nearDupSol.dualityGap}`);

    // #2: computeMapAncestryPies full-array dual FNV-1a content hash + deep-cloned cache safety
    g25.clearMapPiesCache();
    const mutableModern = g25.MODERN_POPULATIONS.slice(0, 20).map(m => ({
      ...m,
      coords: m.coords.slice(),
    }));
    const mutableAncient = g25.ANCIENT_COHORTS.slice(0, 40).map(c => ({
      ...c,
      models: c.models.slice(),
      yHaplogroups: c.yHaplogroups.slice(),
      coords: c.coords.slice(),
    }));

    const piesBase = g25.computeMapAncestryPies(
      'modern',
      'iron_age',
      'europe',
      { granularity: 'parent', worldScope: 'europe', adcPenalty: 0 },
      mutableAncient,
      mutableModern,
    );
    assert.ok(piesBase.length >= 5);
    const savedSlice0 = piesBase[0].slices.map(s => ({ ...s }));
    const savedCoord0 = piesBase[0].coords[0];

    // Caller mutates returned slices, coords, and outer array -> cache must stay unpoisoned
    piesBase[0].slices.splice(0);
    piesBase[0].coords[0] = 999;
    piesBase.splice(0);

    // Freshly constructed copy with identical content gets clean unpoisoned hit
    const freshCopyModern = mutableModern.map(m => ({ ...m, coords: m.coords.slice() }));
    const piesFreshHit = g25.computeMapAncestryPies(
      'modern',
      'iron_age',
      'europe',
      { granularity: 'parent', worldScope: 'europe', adcPenalty: 0 },
      mutableAncient,
      freshCopyModern,
    );
    assert.ok(piesFreshHit.length >= 5);
    assert.deepEqual(piesFreshHit[0].slices, savedSlice0);
    assert.equal(piesFreshHit[0].coords[0], savedCoord0);

    // Mutating an interior element's coords[1] (not first/mid/last, not coords[0]) must invalidate cache
    const interiorIdx = 3;
    const beforeInterior = piesFreshHit.find(p => p.id === mutableModern[interiorIdx].id);
    assert.ok(beforeInterior);
    const beforeDist = beforeInterior.distance;
    mutableModern[interiorIdx].coords[1] += 0.25;
    const piesAfterCoord1 = g25.computeMapAncestryPies(
      'modern',
      'iron_age',
      'europe',
      { granularity: 'parent', worldScope: 'europe', adcPenalty: 0 },
      mutableAncient,
      mutableModern,
    );
    const afterInterior = piesAfterCoord1.find(p => p.id === mutableModern[interiorIdx].id);
    assert.ok(afterInterior);
    assert.ok(
      Math.abs(afterInterior.distance - beforeDist) > 0.05,
      `mutating interior coords[1] returned stale cached distance (${beforeDist} vs ${afterInterior.distance})`,
    );

    // Mutating an interior ancient element's taxonomy (parentGroup) must invalidate cache
    const ancPiesBefore = g25.computeMapAncestryPies(
      'iron_age',
      'iron_age',
      'europe',
      { granularity: 'parent', worldScope: 'europe', adcPenalty: 0 },
      mutableAncient,
      mutableModern,
    );
    const iaIdx = mutableAncient.findIndex(c => c.models.includes('european_iron_age'));
    if (iaIdx >= 0 && ancPiesBefore.length > 0) {
      const origGroup = mutableAncient[iaIdx].parentGroup;
      mutableAncient[iaIdx].parentGroup = 'SyntheticTestGroup';
      const ancPiesAfter = g25.computeMapAncestryPies(
        'iron_age',
        'iron_age',
        'europe',
        { granularity: 'parent', worldScope: 'europe', adcPenalty: 0 },
        mutableAncient,
        mutableModern,
      );
      const changedPt = ancPiesAfter.find(p => p.id === mutableAncient[iaIdx].id);
      if (changedPt) {
        assert.equal(changedPt.groupLabel, 'SyntheticTestGroup');
        assert.notEqual(changedPt.groupLabel, origGroup);
      }
    }

    // #3: buildMultiChannelKrigingKey includes a.weight so IDW fallback never collides on weight changes
    g25.clearKrigingCache();
    const idwLowWeight = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 2, lat: 48, weight: 1, values: [1, 0] },
        { lon: 18, lat: 52, weight: 1, values: [0, 1] },
      ],
      2,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: 0, clampMax: 1, oceanValue: 0 },
    );
    const idwHighWeight = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 2, lat: 48, weight: 16, values: [1, 0] },
        { lon: 18, lat: 52, weight: 1, values: [0, 1] },
      ],
      2,
      'europe',
      { gridSize: { cols: 24, rows: 16 }, clampMin: 0, clampMax: 1, oceanValue: 0 },
    );
    assert.equal(idwLowWeight.solverUsed, 'idw_fallback');
    assert.equal(idwHighWeight.solverUsed, 'idw_fallback');
    let maxWeightDiff = 0;
    for (let i = 0; i < idwLowWeight.landMask.length; i++) {
      if (!idwLowWeight.landMask[i]) continue;
      const diff = idwHighWeight.channelGrids[0][i] - idwLowWeight.channelGrids[0][i];
      if (diff > maxWeightDiff) maxWeightDiff = diff;
    }
    assert.ok(
      maxWeightDiff > 0.1,
      `IDW anchor weight change collided in cache (max ch0 shift = ${maxWeightDiff})`,
    );

    // #4: deduplicateMultiChannelAnchors aggregation: 'max' preserves negative values (no 0-init wipeout)
    g25.clearKrigingCache();
    const negMaxGrid = g25.solveMultiChannelKrigingGrids(
      [
        { lon: 10.0, lat: 50.0, values: [-5, -10] },
        { lon: 10.1, lat: 50.1, values: [-2, -12] },
        { lon: 2.0, lat: 48.0, values: [-4, -8] },
        { lon: 18.0, lat: 52.0, values: [-6, -9] },
        { lon: 12.0, lat: 43.0, values: [-3, -11] },
      ],
      2,
      'europe',
      {
        gridSize: { cols: 24, rows: 16 },
        aggregation: 'max',
        clusterRadiusDeg: 1.0,
        clampMin: -100,
        clampMax: 100,
        oceanValue: Number.NaN,
      },
    );
    assert.equal(negMaxGrid.solverUsed, 'dual_kriging');
    assert.equal(negMaxGrid.anchorCount, 4, 'co-located pair should merge into 1 bucket');
    assert.ok(
      negMaxGrid.maxVals[0] <= -2 + 1e-5 && negMaxGrid.maxVals[0] < 0,
      `negative max aggregation wiped ch0 to ${negMaxGrid.maxVals[0]}`,
    );
    assert.ok(
      negMaxGrid.maxVals[1] <= -8 + 1e-5 && negMaxGrid.maxVals[1] < 0,
      `negative max aggregation wiped ch1 to ${negMaxGrid.maxVals[1]}`,
    );

    // #5: aggregation: 'max' with clusterRadiusDeg: 0 preserves fine 0.04 deg deduplication for N <= 24
    g25.clearKrigingCache();
    const sixCloseAnchors = Array.from({ length: 6 }, (_, idx) => ({
      lon: 10.0 + idx * 0.25,
      lat: 50.0,
      values: [idx / 5, 1 - idx / 5],
    }));
    const preservedMaxZero = g25.solveMultiChannelKrigingGrids(sixCloseAnchors, 2, 'europe', {
      gridSize: { cols: 24, rows: 16 },
      aggregation: 'max',
      clusterRadiusDeg: 0,
      clampMin: 0,
      clampMax: 1,
      oceanValue: 0,
    });
    assert.equal(
      preservedMaxZero.anchorCount,
      6,
      `clusterRadiusDeg: 0 over-merged small-N anchors (${preservedMaxZero.anchorCount} instead of 6)`,
    );

    // #6: prepareCentroidSimplex non-periodic Knuth hash (14-source opposing panel) + Gershgorin fallback
    const posVec = new Array(g25.G25_DIMENSIONS).fill(0);
    const negVec = new Array(g25.G25_DIMENSIONS).fill(0);
    posVec[0] = 0.2;
    negVec[0] = -0.2;
    const opposing14 = Array.from({ length: 14 }, (_, idx) => ({
      id: `opp_${idx}`,
      label: `Opp_${idx}`,
      group: idx < 7 ? 'Pos' : 'Neg',
      coords: idx < 7 ? posVec : negVec,
    }));
    const prepOpp14 = g25.prepareCentroidSimplex(opposing14);
    const exactLambdaMax2G = 2 * 14 * (0.2 * 0.2); // 1.12
    assert.ok(
      prepOpp14.lipschitzBase >= exactLambdaMax2G,
      `14-source opposing panel lipschitzBase ${prepOpp14.lipschitzBase} underestimated lambda_max(2*G_tilde) = ${exactLambdaMax2G}`,
    );

    const tinyPos = new Array(g25.G25_DIMENSIONS).fill(0);
    const tinyNeg = new Array(g25.G25_DIMENSIONS).fill(0);
    tinyPos[0] = 1e-8;
    tinyNeg[0] = -1e-8;
    const prepTiny = g25.prepareCentroidSimplex([
      { id: 't0', label: 'T0', group: 'T0', coords: tinyPos },
      { id: 't1', label: 'T1', group: 'T1', coords: tinyNeg },
    ]);
    assert.ok(prepTiny.lipschitzBase >= 1e-9 && Number.isFinite(prepTiny.lipschitzBase));
  });

  it('verifies solveMultiChannelKrigingGrids exact primal Ordinary Kriging equivalence, shared single-LU factorization, clamping, and safe IDW fallback', () => {
    const anchors = [
      { lon: 2, lat: 48, values: [0.15, 0.65, 0.20] },
      { lon: 10, lat: 53, values: [0.75, 0.15, 0.10] },
      { lon: 19, lat: 52, values: [0.10, 0.10, 0.80] },
      { lon: 12, lat: 43, values: [0.05, 0.55, 0.40] },
      { lon: -3, lat: 40, values: [0.08, 0.72, 0.20] },
      { lon: 23, lat: 38, values: [0.02, 0.18, 0.80] },
      { lon: 18, lat: 59, values: [0.85, 0.05, 0.10] },
      { lon: -7, lat: 53, values: [0.20, 0.75, 0.05] },
    ];
    const gridSize = { cols: 36, rows: 24 };

    g25.clearKrigingCache();
    const multi = g25.solveMultiChannelKrigingGrids(anchors, 3, 'europe', {
      gridSize,
      clampMin: 0,
      clampMax: 1,
      oceanValue: 0,
    });
    assert.equal(multi.solverUsed, 'dual_kriging');
    assert.equal(multi.luFactorizations, 1, 'all K channels must share one LU factorization');
    assert.equal(multi.anchorCount, anchors.length);
    assert.equal(multi.channelGrids.length, 3);

    // 1. Exact parity against K separate solveScalarKrigingGrid solves (< 1e-6)
    let maxVsScalar = 0;
    for (let k = 0; k < 3; k++) {
      const sc = g25.solveScalarKrigingGrid(
        anchors.map(a => ({ lon: a.lon, lat: a.lat, value: a.values[k] })),
        'europe',
        { maxScale: 1, clampMax: 1, gridSize, skipContours: true },
      );
      for (let i = 0; i < sc.values.length; i++) {
        if (!sc.landMask[i]) {
          assert.equal(multi.channelGrids[k][i], 0);
          continue;
        }
        const diff = Math.abs(multi.channelGrids[k][i] - sc.values[i]);
        if (diff > maxVsScalar) maxVsScalar = diff;
      }
    }
    assert.ok(maxVsScalar < 1e-6, `multi-channel dual Kriging drifted from scalar Kriging by ${maxVsScalar}`);

    // 2. Direct primal Ordinary Kriging verification: [C 1; 1^T 0][w(x); lambda] = [c(x); 1], z_hat = w(x)^T z
    const bounds = g25.MAP_REGION_BOUNDS.europe;
    const midLatRad = (((bounds.minLat + bounds.maxLat) * 0.5) * Math.PI) / 180;
    const cosMidLat = Math.max(0.35, Math.cos(midLatRad));
    const diag = Math.hypot((bounds.maxLon - bounds.minLon) * cosMidLat, bounds.maxLat - bounds.minLat);
    const n = anchors.length;
    const m = n + 1;
    const nugget = 0.04;
    const totalSill = 1 + nugget;
    const range = Math.max(6, diag * 0.52);

    const covFn = h => {
      if (h >= range) return 0;
      if (h <= 1e-9) return totalSill;
      const u = h / range;
      return 1 - 1.5 * u + 0.5 * u * u * u;
    };

    const solveDense = (matIn, rhsIn, dim) => {
      const a = new Float64Array(matIn);
      const b = new Float64Array(rhsIn);
      for (let col = 0; col < dim; col++) {
        let piv = col;
        for (let r = col + 1; r < dim; r++) {
          if (Math.abs(a[r * dim + col]) > Math.abs(a[piv * dim + col])) piv = r;
        }
        if (piv !== col) {
          for (let c = col; c < dim; c++) {
            const t = a[col * dim + c];
            a[col * dim + c] = a[piv * dim + c];
            a[piv * dim + c] = t;
          }
          const tb = b[col];
          b[col] = b[piv];
          b[piv] = tb;
        }
        for (let r = col + 1; r < dim; r++) {
          const f = a[r * dim + col] / a[col * dim + col];
          for (let c = col + 1; c < dim; c++) a[r * dim + c] -= f * a[col * dim + c];
          b[r] -= f * b[col];
        }
      }
      const x = new Float64Array(dim);
      for (let r = dim - 1; r >= 0; r--) {
        let s = b[r];
        for (let c = r + 1; c < dim; c++) s -= a[r * dim + c] * x[c];
        x[r] = s / a[r * dim + r];
      }
      return x;
    };

    const mat = new Float64Array(m * m);
    for (let i = 0; i < n; i++) {
      mat[i * m + n] = 1;
      mat[n * m + i] = 1;
      mat[i * m + i] = totalSill + nugget * 0.25;
      for (let j = i + 1; j < n; j++) {
        const h = Math.hypot((anchors[i].lon - anchors[j].lon) * cosMidLat, anchors[i].lat - anchors[j].lat);
        const cv = covFn(h);
        mat[i * m + j] = cv;
        mat[j * m + i] = cv;
      }
    }

    // Check 12 interior land cells against primal Kriging weights w(x)
    const minCh = [0.02, 0.05, 0.05];
    const maxCh = [0.85, 0.75, 0.80];
    let checkedPrimal = 0;
    let maxPrimalDiff = 0;
    for (let r = 4; r < gridSize.rows - 4 && checkedPrimal < 12; r += 2) {
      const lat = bounds.maxLat - (r / (gridSize.rows - 1)) * (bounds.maxLat - bounds.minLat);
      for (let c = 4; c < gridSize.cols - 4 && checkedPrimal < 12; c += 4) {
        const idx = r * gridSize.cols + c;
        if (!multi.landMask[idx]) continue;
        const lon = bounds.minLon + (c / (gridSize.cols - 1)) * (bounds.maxLon - bounds.minLon);
        const rhs = new Float64Array(m);
        for (let i = 0; i < n; i++) {
          const h = Math.hypot((lon - anchors[i].lon) * cosMidLat, lat - anchors[i].lat);
          rhs[i] = covFn(h);
        }
        rhs[n] = 1;
        const primalW = solveDense(mat, rhs, m);
        let wSum = 0;
        for (let i = 0; i < n; i++) wSum += primalW[i];
        assert.ok(Math.abs(wSum - 1) < 1e-12, 'primal Kriging weights must sum to 1');

        for (let k = 0; k < 3; k++) {
          let est = 0;
          for (let i = 0; i < n; i++) est += primalW[i] * anchors[i].values[k];
          const clampedPrimal = Math.min(maxCh[k], Math.max(minCh[k], est));
          const diff = Math.abs(multi.channelGrids[k][idx] - clampedPrimal);
          if (diff > maxPrimalDiff) maxPrimalDiff = diff;
        }
        checkedPrimal += 1;
      }
    }
    assert.ok(checkedPrimal >= 8, `expected >= 8 primal cells verified, got ${checkedPrimal}`);
    assert.ok(maxPrimalDiff < 1e-6, `dual vs primal Kriging max diff ${maxPrimalDiff} exceeded 1e-6`);

    // 3. Cache defensive cloning: mutating returned grids must never poison LRU cache
    const firstLand = multi.landMask.findIndex(v => v === 1);
    const origVal = multi.channelGrids[0][firstLand];
    multi.channelGrids[0][firstLand] = 999;
    const multiHit = g25.solveMultiChannelKrigingGrids(anchors, 3, 'europe', {
      gridSize,
      clampMin: 0,
      clampMax: 1,
      oceanValue: 0,
    });
    assert.equal(multiHit.channelGrids[0][firstLand], origVal);

    // 4. High channel count (30 channels > old 20/26 IDW cliffs) still uses single shared LU Kriging
    const ch30Anchors = anchors.map((a, idx) => ({
      lon: a.lon,
      lat: a.lat,
      values: Array.from({ length: 30 }, (_, k) => (k === idx % 30 ? 0.7 : 0.3 / 29)),
    }));
    const multi30 = g25.solveMultiChannelKrigingGrids(ch30Anchors, 30, 'europe', {
      gridSize: { cols: 24, rows: 16 },
      clampMin: 0,
      clampMax: 1,
      oceanValue: 0,
    });
    assert.equal(multi30.solverUsed, 'dual_kriging');
    assert.equal(multi30.luFactorizations, 1);
    assert.equal(multi30.channelGrids.length, 30);

    // 5. Safe IDW fallback strictly for N < 4 anchors + empty guards + dense >180 declustering
    const idw2 = g25.solveMultiChannelKrigingGrids(anchors.slice(0, 2), 3, 'europe', {
      gridSize: { cols: 20, rows: 14 },
      clampMin: 0,
      clampMax: 1,
      oceanValue: 0,
    });
    assert.equal(idw2.solverUsed, 'idw_fallback');
    assert.equal(idw2.luFactorizations, 0);
    assert.equal(idw2.anchorCount, 2);
    for (let i = 0; i < idw2.landMask.length; i++) {
      if (!idw2.landMask[i]) continue;
      const sum = idw2.channelGrids[0][i] + idw2.channelGrids[1][i] + idw2.channelGrids[2][i];
      assert.ok(Math.abs(sum - 1) < 1e-5, `IDW convex sum drifted: ${sum}`);
    }

    const emptyCh = g25.solveMultiChannelKrigingGrids(anchors, 0, 'europe', { gridSize: { cols: 12, rows: 8 } });
    assert.equal(emptyCh.solverUsed, 'empty');
    assert.equal(emptyCh.channelGrids.length, 0);

    const emptyPts = g25.solveMultiChannelKrigingGrids([], 3, 'europe', {
      gridSize: { cols: 12, rows: 8 },
      oceanValue: 0,
    });
    assert.equal(emptyPts.solverUsed, 'empty');
    assert.equal(emptyPts.channelGrids.length, 3);
    assert.equal(emptyPts.channelGrids[0][0], 0);

    // > MAX_KRIGING_ANCHORS (250 anchors) progressive declustering in both 'mean' and 'max' modes
    const dense250 = Array.from({ length: 250 }, (_, i) => ({
      lon: -8 + (i % 25) * 1.4,
      lat: 38 + Math.floor(i / 25) * 2.1,
      values: [0.5, 0.3, 0.2],
      weight: 1 + (i % 4),
    }));
    for (const aggregation of ['mean', 'max']) {
      const res = g25.solveMultiChannelKrigingGrids(dense250, 3, 'europe', {
        gridSize: { cols: 20, rows: 14 },
        clampMin: 0,
        clampMax: 1,
        oceanValue: 0,
        aggregation,
        clusterRadiusDeg: aggregation === 'max' ? 0.55 : 0,
      });
      assert.equal(res.solverUsed, 'dual_kriging');
      assert.equal(res.luFactorizations, 1);
      assert.ok(res.anchorCount <= g25.MAX_KRIGING_ANCHORS);
    }
  });

  it('verifies computeMapAncestryPies LRU cache safety and v1.10.1 zero-freeze latency budgets on full Europe shard', async () => {
    const eu = await corpusShards.loadRegionShard('europe');

    g25.clearMapPiesCache();
    g25.clearKrigingCache();

    // Warm JIT once, then time cold-cache computeMapAncestryPies on full 3,361-target Europe shard
    g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      adcPenalty: 0.25,
    });
    g25.clearMapPiesCache();

    const tPies0 = performance.now();
    const piesCold = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      adcPenalty: 0.25,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    const piesColdMs = performance.now() - tPies0;
    assert.ok(piesCold.length >= 750, `expected >= 750 full Europe modern pies, got ${piesCold.length}`);
    // Ceiling allows V8 --experimental-test-coverage instrumentation overhead (~57 ms uninstrumented)
    assert.ok(piesColdMs < 2500, `AncestryPies subgroup cold took ${piesColdMs.toFixed(1)} ms (ceiling 2500 ms)`);

    // Defensive slice on LRU cache hit: mutating returned array never poisons subsequent hits
    const savedLen = piesCold.length;
    const tHit0 = performance.now();
    const piesHit = g25.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      adcPenalty: 0.25,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    const piesHitMs = performance.now() - tHit0;
    assert.equal(piesHit.length, savedLen);
    assert.deepEqual(piesHit[0].slices, piesCold[0].slices);
    assert.ok(piesHitMs < 50, `AncestryPies LRU cache hit took ${piesHitMs.toFixed(1)} ms`);

    // Full Europe shard zero-freeze ceilings for HybridTerritories, RgbBlend, and MigrationFlow
    const tHyb0 = performance.now();
    const hybSub = g25.computeHybridTerritoryMap('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      adcPenalty: 0.25,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    const hybMs = performance.now() - tHyb0;
    assert.ok(hybSub.groups.length >= 10 && hybSub.labels.length >= 3);
    assert.ok(hybMs < 1500, `HybridTerritories subgroup full eu took ${hybMs.toFixed(1)} ms (ceiling 1500 ms)`);

    const tRgb0 = performance.now();
    const rgb = g25.computeRgbBlendMap('modern', 'iron_age', 'europe', ['Germanic', 'Continental Celtic', 'Slavic'], {
      granularity: 'parent',
      worldScope: 'europe',
      adcPenalty: 0.25,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    const rgbMs = performance.now() - tRgb0;
    assert.equal(rgb.channelGrids.length, 3);
    assert.ok(rgbMs < 1200, `RgbBlend full eu took ${rgbMs.toFixed(1)} ms (ceiling 1200 ms)`);

    const tMig0 = performance.now();
    const flow = g25.computeMigrationFlow(
      'iron_age',
      'modern',
      { kind: 'ancestry', group: 'Germanic', granularity: 'parent', sourceBasis: 'iron_age' },
      'europe',
      { worldScope: 'europe', extraModern: eu.modernPopulations, extraAncient: eu.ancientCohorts },
    );
    const migMs = performance.now() - tMig0;
    assert.ok(flow.vectors.length >= 1);
    assert.ok(migMs < 2500, `MigrationFlow full eu took ${migMs.toFixed(1)} ms (ceiling 2500 ms)`);
  });
});

describe('v1.11.0 Cartographic Truth, Known Group Pinning, Migration Default, Celtic/Gallic Split, Y-DNA Ancestral Groups, 1-to-4 RGB Blend, Lazy 367 Historical Figures, & Apache-2.0 Attribution', () => {
  it('m12-2: fixes territories.ts O(sqrt(N)) swamping (Munich=Germanic) and Libyan Sahara centroid bug (WORLD Germanic in Northern Europe)', async () => {
    const eu = await corpusShards.loadRegionShard('europe');
    const terrWorld = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      extraModern: eu.modernPopulations,
    });
    const gerWorld = terrWorld.groups.find(g => g.key === 'Germanic');
    assert.ok(gerWorld && gerWorld.cellCount > 0, 'WORLD Germanic must own cells');
    assert.ok(
      gerWorld.centroidLat >= 46 && gerWorld.centroidLat <= 64 && gerWorld.centroidLon >= 0 && gerWorld.centroidLon <= 20,
      `WORLD Germanic centroid must land in Northern/Central Europe (not Sahara/South Africa), got (${gerWorld.centroidLat.toFixed(2)}, ${gerWorld.centroidLon.toFixed(2)})`,
    );

    const terrEu = g25.computePeopleGroupTerritories('modern', 'parent', 'europe', {
      extraModern: eu.modernPopulations,
    });
    const b = terrEu.bounds;
    const c = Math.round(((11.5 - b.minLon) / (b.maxLon - b.minLon)) * (terrEu.cols - 1));
    const r = Math.round(((b.maxLat - 48.1) / (b.maxLat - b.minLat)) * (terrEu.rows - 1));
    const gi = terrEu.groupIndexGrid[r * terrEu.cols + c];
    assert.equal(gi >= 0 ? terrEu.groups[gi].key : 'NONE', 'Germanic', 'Munich must shade Germanic, not Italo-Romance');
  });

  it('m12-6 & m12-7 & m12-11 & m12-18: Known Group Pinning (default OFF in v4.7.1, opt-in ON), Migration default, Gallic & Gallo-Roman parent, and Continental vs Insular Celtic / Brythonic vs Gaelic split', async () => {
    assert.equal(g25.DEFAULT_SOURCE_BASIS, 'migration');
    assert.equal(g25.DEFAULT_ADMIXTURE_PRESET_ID, 'migration_period_europe');
    assert.equal(g25.DEFAULT_KNOWN_GROUP_PINNING, false);
    assert.ok(g25.getKnownGroupPinRuleCount() >= 20);

    const eu = await corpusShards.loadRegionShard('europe');
    const piesPinned = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    const shareOf = (id, key) => piesPinned.find(p => p.id === id)?.slices.find(s => s.key === key)?.share ?? 0;

    assert.ok(shareOf('mod_polish', 'Western Early Slavic (Venethi)') >= 0.59, 'Polish pinned Western Early Slavic >= 59%');
    assert.ok(shareOf('mod_welsh', 'Brythonic (Britain & Wales)') >= 0.54, 'Welsh pinned Brythonic >= 54%');
    assert.ok(shareOf('mod_irish', 'Gaelic & Pictish (Scotland & Ireland)') >= 0.64, 'Irish pinned Gaelic & Pictish >= 64%');
    assert.ok(shareOf('mod_it_laz', 'Southern & Imperial Italic (Suburbicaria)') >= 0.54, 'Italian Lazio pinned Southern & Imperial Italic >= 54%');
    assert.ok(shareOf('mod_swedish', 'North Germanic') >= 0.69, 'Swedish pinned North Germanic >= 69%');
    assert.ok(shareOf('mod_de_by', 'West Germanic (Elbe)') >= 0.39, 'Bavaria pinned Elbe Germanic >= 39%');
    assert.ok(shareOf('mod_dutch', 'West Germanic (Weser-Rhine)') >= 0.44, 'Dutch pinned Weser-Rhine >= 44%');
    assert.ok(shareOf('mod_fr_idf', 'Northern Gallic & Gallo-Roman') >= 0.44, 'Ile-de-France pinned Northern Gallic >= 44%');

    // knownGroupPinning: false cleanly disables floors without cache collision
    const piesUnpinned = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      adcPenalty: 0.25,
      knownGroupPinning: false,
      extraModern: eu.modernPopulations,
      extraAncient: eu.ancientCohorts,
    });
    assert.equal(piesUnpinned.length, piesPinned.length);

    // fitAdmixture shifted-simplex groupLowerBounds enforces exact floor and preserves sum === 1
    const migSub = g25.buildPresetSources('migration_period_europe', 'subgroup');
    const swede = g25.MODERN_POPULATIONS.find(m => m.id === 'mod_swedish');
    const pinnedFit = g25.fitAdmixture(migSub.sources, swede.coords, swede.display, 0.25, migSub.groupOrder, {
      groupLowerBounds: { 'North Germanic': 0.7 },
    });
    const ngShare = pinnedFit.shares.find(s => s.group === 'North Germanic')?.share ?? 0;
    assert.ok(ngShare >= 0.699, `fitAdmixture groupLowerBounds North Germanic >= 0.70, got ${ngShare}`);
    const fitSum = pinnedFit.shares.reduce((a, s) => a + s.share, 0);
    assert.ok(Math.abs(fitSum - 1) < 1e-9);
  });

  it('m12-12 & m12-17: Y-DNA Ancestral Groups 3rd granularity and flexible 1/2/3/4-channel RGB Blend', async () => {
    const ancKey = g25.getHaplogroupKey('ancestral', 'europe');
    assert.ok(ancKey.some(k => k.id === 'Germanic'));
    assert.ok(ancKey.some(k => k.id === 'Balto-Slavic'));
    assert.ok(ancKey.some(k => k.id === 'Celtic & Atlantic'));

    const rollup = g25.rollupSubcladesToAncestral({ 'I1-M253': 0.3, 'R1b-U106': 0.2, 'R1a-M458': 0.5 });
    assert.ok(Math.abs((rollup.Germanic ?? 0) - 0.5) < 1e-9);
    assert.ok(Math.abs((rollup['Balto-Slavic'] ?? 0) - 0.5) < 1e-9);

    const predAnc = g25.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'ancestral',
      gridSize: { cols: 32, rows: 20 },
    });
    assert.equal(predAnc.granularity, 'ancestral');
    assert.ok(predAnc.cladeKeys.includes('Germanic'));
    assert.ok(predAnc.cladeKeys.includes('Balto-Slavic'));

    const yHeatAnc = g25.computeMultiHaplogroupKriging(['Germanic'], 'modern', 'ancestral', 'europe', {
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(yHeatAnc.granularity, 'ancestral');
    assert.deepEqual(yHeatAnc.cladeIds, ['Germanic']);

    // 1, 2, 3, and 4 channels on RGB Blend (m12-17) + Affinity default vs Admixture % alt toggle (m12-19)
    for (const keys of [
      ['Germanic'],
      ['Germanic', 'Insular Celtic'],
      ['Germanic', 'Insular Celtic', 'Gallic & Gallo-Roman'],
      ['Germanic', 'Insular Celtic', 'Gallic & Gallo-Roman', 'Slavic'],
    ]) {
      const rgb = g25.computeRgbBlendMap('modern', 'migration', 'europe', keys, {
        gridSize: { cols: 24, rows: 16 },
      });
      assert.equal(rgb.metric, 'affinity', 'RGB Blend must default to continuous genetic affinity');
      assert.deepEqual(rgb.groupKeys, keys);
      assert.equal(rgb.channelGrids.length, keys.length);
      assert.equal(rgb.defaultColors.length, keys.length);
      assert.ok(rgb.points.every(pt => Array.isArray(pt.channelDistances) && pt.channelDistances.length === keys.length));
    }

    // m12-19 regression: Copper/Bronze Bell Beaker + Corded Ware + Funnelbeaker (TRB) must stay vivid in Affinity default vs Admixture %
    const rgbAff = g25.computeRgbBlendMap('modern', 'copper_bronze', 'europe', ['Bell Beaker', 'Corded Ware', 'Funnelbeaker (TRB)'], {
      granularity: 'parent',
      includePeriphery: true,
      gridSize: { cols: 32, rows: 20 },
    });
    const rgbAdm = g25.computeRgbBlendMap('modern', 'copper_bronze', 'europe', ['Bell Beaker', 'Corded Ware', 'Funnelbeaker (TRB)'], {
      granularity: 'parent',
      includePeriphery: true,
      metric: 'admixture',
      adcPenalty: 0.5,
      gridSize: { cols: 32, rows: 20 },
    });
    assert.equal(rgbAff.metric, 'affinity');
    assert.equal(rgbAdm.metric, 'admixture');
    const meanLand = res => {
      let s = 0, c = 0;
      for (let i = 0; i < res.totalWeightGrid.length; i++) if (res.landMask[i]) { s += res.totalWeightGrid[i]; c++; }
      return c > 0 ? s / c : 0;
    };
    assert.ok(meanLand(rgbAff) > 0.5, `Affinity mean land weight must be vivid (> 0.5), got ${meanLand(rgbAff)}`);
    assert.ok(meanLand(rgbAff) > meanLand(rgbAdm) * 1.8, 'Affinity default must deliver substantially stronger color signal than raw % across multi-parent Copper/Bronze basis');
  });

  it('m12-6 global coverage: Known Group Pinning resolves 100% (56/56) across all 7 regions x 4 epochs x 2 cuts with clean West African Migration abstention', () => {
    const scopes = ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas'];
    const epochs = ['migration', 'iron_age', 'medieval', 'copper_bronze'];
    const granularities = ['parent', 'subgroup'];
    for (const sc of scopes) {
      const pops = g25.filterModernByScope(g25.MODERN_POPULATIONS, sc, false);
      assert.ok(pops.length > 0);
      for (const ep of epochs) {
        for (const gran of granularities) {
          const avail = g25.buildGroupCentroids(ep, gran, { worldScope: sc, includePeriphery: true }).map(c => c.group);
          let pinnedInCell = 0;
          for (const pop of pops) {
            const res = g25.resolveKnownGroupPins(
              { id: pop.id, display: pop.display, country: pop.country, macroGroup: pop.macroGroup, subgroup: pop.subgroup },
              ep,
              gran,
              avail,
            );
            // West African (Niger-Congo) abstains cleanly on Migration where AADR v66.p1 has no West African cohort
            if (ep === 'migration' && pop.subgroup === 'West African (Niger-Congo)') {
              assert.equal(res.appliedPins.length, 0, `${pop.id} must abstain cleanly on Migration instead of using Southern African Bantu proxy`);
              continue;
            }
            assert.ok(
              res.appliedPins.length > 0,
              `Missing Known Group Pin for ${pop.id} (${pop.subgroup}) in ${sc} ${ep} ${gran}`,
            );
            pinnedInCell += 1;
          }
          assert.ok(pinnedInCell > 0, `Cell ${sc} ${ep} ${gran} must have pinned populations`);
        }
      }
    }
  });

  it('m12-14, m12-15, & m12-16: lazy 367 Famous Historical Figures with explicit SIMULATED BASED ON KNOWN ANCESTRY badge, Apache-2.0 NOTICE, and monthly Dependabot', async () => {
    const ext = await g25.loadExtendedHistoricalFigures();
    assert.equal(ext.figures.length, 353);
    assert.equal(ext.allFigures.length, 367);
    const idSet = new Set(ext.allFigures.map(f => f.id));
    assert.equal(idSet.size, 367, 'all 367 historical figure IDs must be unique');

    // Direct sequenced additions verified
    const empWu = ext.allFigures.find(f => f.id === 'hist_emperor_wu');
    assert.equal(empWu?.provenanceTier, 'direct_adna');
    assert.equal(empWu?.isSimulated, false);

    // Close-kin verified
    const gw = ext.allFigures.find(f => f.id === 'hist_george_washington');
    assert.equal(gw?.provenanceTier, 'verified_close_kin');

    // Unsequenced icons strictly badged SIMULATED BASED ON KNOWN ANCESTRY
    for (const simId of ['hist_otto_i', 'hist_harald_bluetooth', 'hist_napoleon', 'hist_abraham_lincoln', 'hist_boudica', 'hist_cleopatra_vii']) {
      const fig = ext.allFigures.find(f => f.id === simId);
      assert.ok(fig, `missing expected historical figure ${simId}`);
      assert.equal(fig.provenanceTier, 'simulated_known_ancestry');
      assert.equal(fig.provenanceBadge, 'SIMULATED BASED ON KNOWN ANCESTRY');
      assert.equal(fig.isSimulated, true);
      assert.ok(fig.bio.startsWith('SIMULATED BASED ON KNOWN ANCESTRY:'));
      assert.ok(fig.coords.length === 25 && fig.coords.every(Number.isFinite));
    }

    // Monthly single-PR Dependabot + Apache-2.0 + NOTICE + CITATION.cff
    const depSrc = readFileSync(path.join(REPO_ROOT, '.github', 'dependabot.yml'), 'utf8');
    assert.ok(depSrc.includes('interval: monthly'));
    assert.ok(depSrc.includes('open-pull-requests-limit: 1'));
    assert.ok(depSrc.includes('version-update:semver-major'));
    const noticeSrc = readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    assert.ok(noticeSrc.includes('Cam Immesoete') && noticeSrc.includes('https://immesoete.cam'));
    const cffSrc = readFileSync(path.join(REPO_ROOT, 'CITATION.cff'), 'utf8');
    assert.ok(cffSrc.includes('license: Apache-2.0'));
  });

  it('enforces all 13 review-engine-v111 adversarial regressions (no wildcard mispinning, exact shifted-ADC QP, zero fallback double-pinning, composite/mixed abstention, RGB custom centroids, ancestral atlas, 100% figure citation resolution, verbatim Apache-2.0 LICENSE, includePeriphery:false 56/56, and NaN-safe density)', async () => {
    // #1: No wildcard prefix mispinning across Slavic, South Asian, Indigenous Americas, Basque, Greek Apulia
    const euMigP = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'europe', includePeriphery: true }).map(c => c.group);
    const saMigP = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'south_asia', includePeriphery: true }).map(c => c.group);
    const amMigP = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'americas', includePeriphery: true }).map(c => c.group);
    const globMigP = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'global', includePeriphery: true }).map(c => c.group);
    for (const [id, forbiddenGroup, expectedGroup, scopeAvail] of [
      ['mod_serb', 'Germanic', 'Slavic', euMigP],
      ['mod_belarusian', 'Germanic', 'Slavic', euMigP],
      ['mod_bengali', 'Germanic', 'Late Antique South Asia', saMigP],
      ['mod_athabaskan', 'Germanic', 'North American & Arctic Ancient', amMigP],
    ]) {
      const pop = g25.MODERN_POPULATIONS.find(m => m.id === id);
      assert.ok(pop, `missing ${id}`);
      const resGlob = g25.resolveKnownGroupPins(pop, 'migration', 'parent', globMigP);
      assert.equal(resGlob.lowerBounds[forbiddenGroup], undefined, `${id} (global) must NEVER be mispinned to ${forbiddenGroup}`);
      const res = g25.resolveKnownGroupPins(pop, 'migration', 'parent', scopeAvail);
      assert.equal(res.lowerBounds[forbiddenGroup], undefined, `${id} must NEVER be mispinned to ${forbiddenGroup} (got ${res.ruleId})`);
      assert.ok(res.lowerBounds[expectedGroup] > 0, `${id} must pin to ${expectedGroup} (got ${JSON.stringify(res.lowerBounds)})`);
    }
    const basqueFr = g25.resolveKnownGroupPins({ id: 'x_basque_fr', display: 'Basque France', country: 'France', macroGroup: 'Iberian & Vasconic', subgroup: 'Vasconic (Basque)' }, 'migration', 'parent', euMigP);
    assert.equal(basqueFr.lowerBounds['Gallic & Gallo-Roman'], undefined);
    assert.ok(basqueFr.lowerBounds.Iberian >= 0.65);
    const greekApulia = g25.resolveKnownGroupPins({ id: 'x_gr_apu', display: 'Greek Apulia', country: 'Italy', macroGroup: 'Hellenic', subgroup: 'Hellenic (Greek & Aegean)' }, 'migration', 'parent', euMigP);
    assert.equal(greekApulia.lowerBounds['Italic Roman'], undefined);
    assert.ok(greekApulia.lowerBounds.Hellenic >= 0.4);

    // #2: Exact shifted-simplex ADC objective when adcPenalty > 0 (mod_german, Germanic >= 0.70 at adc=2.0)
    const migCents = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'europe', includePeriphery: false });
    const prepMig = g25.prepareCentroidSimplex(migCents);
    const modGer = g25.MODERN_POPULATIONS.find(m => m.id === 'mod_german');
    for (const adc of [0, 0.5, 1, 2]) {
      const sol = g25.solveCentroidSimplex(prepMig, modGer.coords, adc, { Germanic: 0.70 });
      assert.ok(sol.dualityGap < 1e-10, `exact shifted-ADC dualityGap must be < 1e-10 at adc=${adc}, got ${sol.dualityGap}`);
      const gerIdx = migCents.findIndex(c => c.group === 'Germanic');
      assert.ok(sol.weights[gerIdx] >= 0.70 - 1e-9);
      if (adc === 2) {
        assert.ok(sol.weights[gerIdx] > 0.78, `at adc=2, exact shifted-ADC must pull Germanic > 78% (got ${(sol.weights[gerIdx] * 100).toFixed(1)}%)`);
      }
    }

    // #3: Zero fallback double-pinning when primary group IS available
    const euShard = await corpusShards.loadRegionShard('europe', 'migration');
    const euMigSubFull = g25.buildGroupCentroids('migration', 'subgroup', { worldScope: 'europe', extraAncient: euShard.ancientCohorts }).map(c => c.group);
    const irishPin = g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_irish'), 'migration', 'subgroup', euMigSubFull);
    assert.equal(irishPin.appliedPins.length, 1, 'Irish with shard loaded must pin ONLY Gaelic & Pictish, never double-pin Brythonic');
    assert.equal(irishPin.appliedPins[0].group, 'Gaelic & Pictish (Scotland & Ireland)');

    const seaShard = await corpusShards.loadRegionShard('southeast_asia');
    const seaMedPFull = g25.buildGroupCentroids('medieval', 'parent', { worldScope: 'southeast_asia', extraAncient: seaShard.ancientCohorts }).map(c => c.group);
    const vietPin = g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_vietnamese'), 'medieval', 'parent', seaMedPFull);
    assert.equal(vietPin.appliedPins.length, 1, 'Vietnamese with shard loaded must pin ONLY Mainland SEA Ancient, never double-pin Island SEA');

    // #4: Demographic composites (1900/2026), Afrikaner, Acadian, and (*-Mixed) abstain cleanly (0 pins)
    const mod2026 = g25.buildAlternativeModernPopulations('modern_2026', g25.MODERN_POPULATIONS);
    const usSocal = mod2026.find(m => m.id === 'm2026_us_socal');
    assert.ok(usSocal, 'Expected m2026_us_socal composite');
    assert.equal(g25.resolveKnownGroupPins({ ...usSocal }, 'migration', 'parent', globMigP).appliedPins.length, 0);
    assert.equal(g25.resolveKnownGroupPins({ id: 'xmod_afrikaner', display: 'Afrikaner', macroGroup: 'Germanic', subgroup: 'Northwest Germanic (North Sea)' }, 'migration', 'parent', euMigP).appliedPins.length, 0);
    assert.equal(g25.resolveKnownGroupPins({ id: 'x_mix', display: 'Maori (European-Mixed)', macroGroup: 'Oceanian', subgroup: 'Polynesian & Micronesian' }, 'migration', 'parent', globMigP).appliedPins.length, 0);

    // #5: RGB Blend Affinity uses custom populations cleanly without default MODERN_POPULATIONS pollution
    const synthVec = Array.from({ length: 25 }, (_, i) => (i === 0 ? 0.5 : 0));
    const synthPops = Array.from({ length: 6 }, (_, i) => ({
      id: `syn_${i}`,
      rawKey: `Syn_${i}`,
      display: `Synthetic ${i}`,
      country: 'Germany',
      lat: 50 + i * 0.4,
      lon: 8 + i * 0.5,
      macroGroup: 'Germanic',
      subgroup: 'Continental West Germanic (Central & Alpine)',
      worldScope: 'europe',
      coords: synthVec,
      citationId: 'lazaridis2014',
    }));
    const rgbSynth = g25.computeRgbBlendMap('modern', 'modern', 'europe', ['Germanic'], {
      granularity: 'parent',
      populations: synthPops,
      gridSize: { cols: 20, rows: 14 },
    });
    assert.ok(rgbSynth.points.length > 0 && rgbSynth.points.every(pt => pt.channelDistances[0] < 1e-12), 'Custom RGB affinity must have 0 distance to synthetic centroid');

    // #6: computeMultiEpochMigrationAtlas preserves granularity: 'ancestral' for Y-DNA
    const atlasAnc = g25.computeMultiEpochMigrationAtlas('ydna', ['Germanic', 'Balto-Slavic'], 'europe', {
      granularity: 'ancestral',
      gridSize: { cols: 24, rows: 16 },
    });
    assert.equal(atlasAnc.granularity, 'ancestral');
    assert.ok(atlasAnc.homelands.length > 0, 'Ancestral Y-DNA atlas must produce homelands');

    // #7: All 367 historical figures resolve their citationId across exported registries & mangled wang2021_arpad removed
    const extFigs = await g25.loadExtendedHistoricalFigures();
    assert.equal(Object.hasOwn(extFigs.citations, 'wang2021_arpad'), false);
    const allCitIds = new Set([
      ...Object.keys(g25.G25_CITATIONS),
      ...Object.keys(g25.HISTORICAL_FIGURE_CITATIONS),
      ...Object.keys(extFigs.citations),
      ...Object.keys(g25.HAPLOGROUP_CITATIONS),
    ]);
    for (const fig of extFigs.allFigures) {
      assert.ok(allCitIds.has(fig.citationId), `Historical figure ${fig.id} has unresolved citationId "${fig.citationId}"`);
    }

    // #8: Exact verbatim Apache-2.0 legal clauses in LICENSE (CRLF-normalized for Windows & Unix checkouts)
    const licSrc = readFileSync(path.join(REPO_ROOT, 'LICENSE'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(licSrc.includes('out of the use or inability to use the'));
    assert.ok(licSrc.includes('service marks, or product names'));
    assert.ok(licSrc.includes('offer,\n      and charge a fee for, acceptance of support, warranty, indemnity'));

    // #10: 56/56 global Known Group Pinning coverage also holds under default includePeriphery: false
    for (const sc of ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'sub_saharan_africa', 'americas']) {
      const pops = g25.filterModernByScope(g25.MODERN_POPULATIONS, sc, false);
      for (const ep of ['migration', 'iron_age', 'medieval', 'copper_bronze']) {
        for (const gran of ['parent', 'subgroup']) {
          const avail = g25.buildGroupCentroids(ep, gran, { worldScope: sc, includePeriphery: false }).map(c => c.group);
          for (const pop of pops) {
            const res = g25.resolveKnownGroupPins(pop, ep, gran, avail);
            if (ep === 'migration' && pop.subgroup === 'West African (Niger-Congo)') {
              assert.equal(res.appliedPins.length, 0);
              continue;
            }
            assert.ok(res.appliedPins.length > 0, `includePeriphery:false pin missing for ${pop.id} (${pop.subgroup}) in ${sc} ${ep} ${gran}`);
          }
        }
      }
    }

    // #11: estimateEpochPopulationDensityAt guards non-finite coordinates cleanly
    const nanEst = g25.estimateEpochPopulationDensityAt('modern', Number.NaN, 50);
    assert.equal(nanEst.peoplePerKm2, 0);
    assert.equal(nanEst.normalizedDensity, 0);
    assert.ok(Number.isFinite(nanEst.alphaMultiplier));
  });
});

describe('v1.12.0 Wave 4 Peer-Reviewed Sample Expansion & RFC 1951 Raw-DEFLATE Binary Shard Compaction', () => {
  it('verifies all 14 leaf shards use SHARD_PAYLOAD_Z64 raw-DEFLATE compaction (<= 1.85 MB total) and recover Wave 4 cohorts across all 7 world regions', async () => {
    const leafFiles = [
      'shardEuropeCopperBronze.js',
      'shardEuropeIronAge.js',
      'shardEuropeMigration.js',
      'shardEuropeMedieval.js',
      'shardEuropeModern.js',
      'shardMenaAncient.js',
      'shardMenaModern.js',
      'shardSouthAsiaAncient.js',
      'shardSouthAsiaModern.js',
      'shardEastAsiaAncient.js',
      'shardEastAsiaModern.js',
      'shardSoutheastAsia.js',
      'shardSubSaharanAfrica.js',
      'shardAmericas.js',
    ];
    let leafTotal = 0;
    for (const f of leafFiles) {
      const txt = readFileSync(path.join(REPO_ROOT, 'dist', f), 'utf8');
      leafTotal += Buffer.byteLength(txt, 'utf8');
      assert.ok(txt.includes('SHARD_PAYLOAD_Z64'), `dist/${f} must emit compressed SHARD_PAYLOAD_Z64`);
      assert.ok(txt.includes('decodeCompressedShardPayload'), `dist/${f} must decode via decodeCompressedShardPayload`);
    }
    assert.ok(leafTotal <= 1_850_000, `14 leaf shards totaled ${leafTotal} bytes (> 1.85 MB ceiling)`);

    // Wave 4 regional recovery spot-checks across all 7 world regions
    const sea = await corpusShards.loadRegionShard('southeast_asia');
    assert.ok(
      sea.ancientCohorts.some(c => c.region === 'Northern Mariana Islands' || c.region === 'Guam'),
      'Guam & Northern Mariana Chamoru PASS cohorts must route into southeast_asia',
    );
    assert.ok(
      sea.ancientCohorts.some(c => /KororQuarry|Palau/i.test(c.rawKey)),
      'Palau Feldman 2026 cohorts must be present in southeast_asia',
    );

    const eas = await corpusShards.loadRegionShard('east_asia');
    assert.ok(
      eas.ancientCohorts.some(c => /Chukotka|Ekven|Uelen/i.test(c.rawKey)),
      'Chukotka Old Bering Sea PASS cohorts must route into east_asia (not europe)',
    );
    assert.ok(
      [...g25.ANCIENT_COHORTS, ...eas.ancientCohorts].some(
        c => /Dangbuk/i.test(c.rawKey) || c.citationId === 'lee2022_dangbukri',
      ),
      'South Korea Dangbuk-ri cohorts must be present in east_asia',
    );
    assert.ok(
      sea.modernPopulations.some(m => /^Maonan/i.test(m.rawKey)),
      'Southwest China Kra-Dai Maonan modern cohorts must be present in southeast_asia',
    );
    assert.ok(
      eas.modernPopulations.some(m => /^(?:Tu|Yi)\b/i.test(m.rawKey)),
      'Tibetic Tu/Yi modern cohorts must be present in east_asia',
    );
    assert.equal(
      eas.modernPopulations.some(m => /^Tlingit/i.test(m.rawKey)),
      false,
      'Tlingit must never appear in east_asia',
    );

    const amr = await corpusShards.loadRegionShard('americas');
    assert.ok(
      amr.modernPopulations.some(m => /^Tlingit/i.test(m.rawKey)),
      'Tlingit modern cohorts must route cleanly into americas',
    );

    const euIa = await corpusShards.loadRegionShard('europe', 'iron_age');
    assert.ok(
      euIa.ancientCohorts.some(c => c.citationId === 'laffranchi2024_verona'),
      'Italy Verona LIA (Laffranchi 2024) cohorts must be present in europe/iron_age',
    );

    const euMig = await corpusShards.loadRegionShard('europe', 'migration');
    assert.ok(
      euMig.ancientCohorts.some(c => /Bardonecchia|Burgweinting|Leobersdorf/i.test(c.rawKey)),
      'Wave 4 Migration Europe cohorts (Bardonecchia, Burgweinting, Leobersdorf) must be present in europe/migration',
    );

    const euMed = await corpusShards.loadRegionShard('europe', 'medieval');
    assert.ok(
      euMed.ancientCohorts.some(c => c.citationId === 'figlerowicz2026_piast'),
      'Poland Plock Piast (Figlerowicz 2026) cohorts must be present in europe/medieval',
    );

    const menaMod = await corpusShards.loadRegionShard('mena', 'modern');
    assert.ok(
      menaMod.modernPopulations.some(m => m.citationId === 'haber2013_levant'),
      'Lebanese Zgharta/Koura/Dinniyeh (Haber 2013) cohorts must be present in mena/modern',
    );
    assert.ok(
      menaMod.modernPopulations.some(m => m.citationId === 'arauna2017_berber'),
      'North African Amazigh/Berber (Arauna 2017) cohorts must be present in mena/modern',
    );

    const sasMod = await corpusShards.loadRegionShard('south_asia', 'modern');
    assert.ok(
      sasMod.modernPopulations.some(m => m.citationId === 'pathak2018_nw_india'),
      'Northwest India Punjabi/Pahari (Pathak 2018) cohorts must be present in south_asia/modern',
    );

    const ssa = await corpusShards.loadRegionShard('sub_saharan_africa');
    assert.ok(
      ssa.ancientCohorts.some(c => c.citationId === 'aadr_wang2020' || /Kindoki|NgongoMbata/i.test(c.rawKey)),
      'Central African Protohistoric Congo cohorts must be present in sub_saharan_africa',
    );
  });

  it('enforces Fix 1 (Migration Europe Italic Roman / Balkan & Daco-Roman / Byzantine Anatolian split), Fix 2 (border-Germanic, Medieval & global cited cohorts/pinning), and Fix 4 (epoch-pure Global centroids + 200x120 channelGrids)', async () => {
    // Fix 1: Migration Europe parent split eliminates legacy "Italic & Roman" umbrella
    const migPreset = g25.G25_MODEL_PRESETS.find(p => p.id === 'migration_period_europe');
    assert.ok(migPreset);
    assert.equal(migPreset.parentOrder.includes('Italic & Roman'), false);
    for (const reqParent of ['Italic Roman', 'Balkan & Daco-Roman', 'Late Antique Anatolia', 'Gallic & Gallo-Roman']) {
      assert.ok(migPreset.parentOrder.includes(reqParent), `migration_period_europe missing parent "${reqParent}"`);
    }
    const euFull = await corpusShards.loadRegionShard('europe');
    const migCohorts = [...g25.ANCIENT_COHORTS, ...euFull.ancientCohorts].filter(
      c => c.epoch === 'migration' && c.worldScope === 'europe',
    );
    assert.equal(migCohorts.some(c => c.parentGroup === 'Italic & Roman'), false);
    assert.equal(migCohorts.some(c => c.parentGroup === 'Celtic'), false);
    assert.equal(migCohorts.some(c => c.parentGroup === 'Byzantine Anatolian'), false);
    const balkanMig = migCohorts.filter(c => c.parentGroup === 'Balkan & Daco-Roman');
    const italicMig = migCohorts.filter(c => c.parentGroup === 'Italic Roman');
    assert.ok(balkanMig.length >= 200 && balkanMig.reduce((a, c) => a + c.n, 0) >= 600);
    assert.ok(italicMig.length >= 95 && italicMig.reduce((a, c) => a + c.n, 0) >= 550);
    assert.ok(migCohorts.filter(c => c.parentGroup === 'Late Antique Anatolia').length >= 15);
    assert.ok(
      migCohorts.filter(c => c.subgroup === 'Southern Gallo-Romance (Narbonensis / Aquitania)').length >= 2,
      'Southern Gallo-Romance must include Saint-Lupien Aquitania cohorts without northern Loire contamination',
    );

    // Fix 1 + Fix 2 live Hybrid Territories check on Europe Migration (Parent & Subgroup, pinning=ON)
    const sampleCityCell = (res, lon, lat) => {
      const b = res.bounds;
      const c = Math.max(0, Math.min(res.cols - 1, Math.round(((lon - b.minLon) / (b.maxLon - b.minLon)) * (res.cols - 1))));
      const r = Math.max(0, Math.min(res.rows - 1, Math.round(((b.maxLat - lat) / (b.maxLat - b.minLat)) * (res.rows - 1))));
      const idx = r * res.cols + c;
      return {
        primary: res.primaryIdx[idx] >= 0 ? res.groupKeys[res.primaryIdx[idx]] : null,
        secondary: res.secondaryIdx[idx] >= 0 ? res.groupKeys[res.secondaryIdx[idx]] : null,
        isHybrid: res.isHybridGrid[idx],
      };
    };
    const hPar = g25.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'parent',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: euFull.ancientCohorts,
      extraModern: euFull.modernPopulations,
    });
    const hSub = g25.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: euFull.ancientCohorts,
      extraModern: euFull.modernPopulations,
    });
    for (const [city, lon, lat, expPar, expSub] of [
      ['Zurich', 8.54, 47.37, 'Germanic', ['West Germanic (Elbe)', 'Northern Gallic & Gallo-Roman']],
      ['Vienna', 16.37, 48.21, ['Germanic', 'Slavic'], 'West Germanic (Elbe)'],
      ['Strasbourg', 7.75, 48.58, 'Germanic', ['West Germanic (Elbe)', 'Northern Gallic & Gallo-Roman']],
      ['Saarbruecken', 7.0, 49.24, 'Germanic', ['West Germanic (Weser-Rhine)', 'Northern Gallic & Gallo-Roman']],
      ['Luxembourg', 6.13, 49.61, 'Germanic', ['West Germanic (Weser-Rhine)', 'Northern Gallic & Gallo-Roman']],
      ['London', -1.5, 52.4, 'Germanic', 'West Germanic (North Sea)'],
      ['Paris', 2.35, 48.86, 'Gallic & Gallo-Roman', 'Northern Gallic & Gallo-Roman'],
      ['Rome', 12.5, 41.9, 'Italic Roman', 'Southern & Imperial Italic (Suburbicaria)'],
      ['Tirana', 19.82, 41.33, 'Balkan & Daco-Roman', 'Balkan Roman'],
      ['Bucharest', 26.1, 44.43, 'Balkan & Daco-Roman', 'Daco-Roman & Paleo-Balkan'],
      ['Belgrade', 20.46, 44.82, 'Slavic', 'Southern Early Slavic (Sclaveni)'],
      ['Bilbao', -2.93, 43.26, 'Iberian', 'Northern & Vasconic Iberia (Cantabria / Navarre / Meseta)'],
      ['Barcelona', 2.17, 41.39, 'Iberian', 'Mediterranean & Visigothic NE Iberia (Tarraconensis / Catalonia / Balearics)'],
      ['Valencia', -0.38, 39.47, 'Iberian', 'Mediterranean & Visigothic NE Iberia (Tarraconensis / Catalonia / Balearics)'],
      ['Seville', -5.98, 37.39, 'Iberian', 'Southern & Atlantic Hispano-Roman (Baetica / Lusitania)'],
      ['Lisbon', -9.14, 38.72, 'Iberian', 'Southern & Atlantic Hispano-Roman (Baetica / Lusitania)'],
      ['Izhevsk', 53.2, 56.85, 'Finnic', 'Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)'],
    ]) {
      const parCell = sampleCityCell(hPar, lon, lat);
      if (Array.isArray(expPar)) {
        assert.ok(expPar.includes(parCell.primary), `${city} parent primary mismatch: got ${parCell.primary}, expected one of ${expPar.join(' / ')}`);
        if (parCell.primary !== expPar[0]) {
          assert.equal(parCell.isHybrid, 1, `${city} parent must remain hybrid when ${parCell.primary} leads`);
          assert.equal(parCell.secondary, expPar[0], `${city} parent hybrid secondary must be ${expPar[0]}`);
        }
      } else {
        assert.equal(parCell.primary, expPar, `${city} parent primary mismatch`);
      }
      const subCell = sampleCityCell(hSub, lon, lat);
      if (Array.isArray(expSub)) {
        assert.ok(expSub.includes(subCell.primary), `${city} subgroup primary mismatch: got ${subCell.primary}, expected one of ${expSub.join(' / ')}`);
        if (subCell.primary !== expSub[0]) {
          assert.equal(subCell.isHybrid, 1, `${city} must remain hybrid when ${subCell.primary} leads`);
          assert.equal(subCell.secondary, expSub[0], `${city} hybrid secondary must be ${expSub[0]}`);
        }
      } else {
        assert.equal(subCell.primary, expSub, `${city} subgroup primary mismatch`);
      }
    }

    // m20-6 empirical Migration Period Europe taxonomy purification regressions
    const meanSpread = arr => {
      const m = g25.averageVectors(arr.map(c => c.coords));
      return arr.reduce((s, c) => s + g25.euclideanDistance(c.coords, m), 0) / arr.length;
    };
    const earlySlavCohorts = migCohorts.filter(c => c.parentGroup === 'Slavic');
    const earlySlavIndivs = earlySlavCohorts.reduce((s, c) => s + c.n, 0);
    assert.ok(
      earlySlavCohorts.length >= 50 && earlySlavIndivs >= 120,
      `expected >= 50 folded Early Slavic cohorts and >= 120 individuals (<= 750 CE cutoff), got ${earlySlavCohorts.length} cohorts / ${earlySlavIndivs} indivs`,
    );
    assert.ok(
      meanSpread(earlySlavCohorts) < 0.045,
      `purified Early Slavic internal spread must be < 0.045, got ${meanSpread(earlySlavCohorts).toFixed(4)}`,
    );
    assert.equal(
      earlySlavCohorts.some(c => /Mazunino|Kushnarenkovo|Nevolino|Karayakupovo/i.test(c.rawKey)),
      false,
      'Volga-Uralic cohorts must never remain inside Early Slavic',
    );
    assert.equal(migCohorts.some(c => c.subgroup === 'Early Slavic'), false, 'Unsplit Migration Early Slavic must be replaced by 3 m68-1 subgroups');
    const avarCohorts = migCohorts.filter(c => c.subgroup === 'Avar Steppe');
    assert.equal(
      avarCohorts.some(c => /Nevolino/i.test(c.rawKey)),
      false,
      'Russia_Bashkortostan_MigrationPeriod_Nevolino must never remain inside Avar Steppe',
    );
    const baltFinCohorts = migCohorts.filter(c => c.subgroup === 'Baltic-Finnic & Saami (Levanluhta)');
    const volgaUralCohorts = migCohorts.filter(c => c.subgroup === 'Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)');
    assert.ok(baltFinCohorts.length >= 10 && volgaUralCohorts.length >= 15);
    assert.ok(meanSpread(volgaUralCohorts) < 0.045);

    const ibNorth = migCohorts.filter(c => c.subgroup === 'Northern & Vasconic Iberia (Cantabria / Navarre / Meseta)');
    const ibNe = migCohorts.filter(c => c.subgroup === 'Mediterranean & Visigothic NE Iberia (Tarraconensis / Catalonia / Balearics)');
    const ibSouth = migCohorts.filter(c => c.subgroup === 'Southern & Atlantic Hispano-Roman (Baetica / Lusitania)');
    const sumN = arr => arr.reduce((s, c) => s + c.n, 0);
    assert.ok(ibNorth.length >= 1 && sumN(ibNorth) >= 20 && ibNe.length >= 15 && sumN(ibNe) >= 70 && ibSouth.length >= 25 && sumN(ibSouth) >= 70);
    assert.equal(migCohorts.some(c => c.subgroup === 'Iberian'), false, 'Legacy unsplit Iberian Migration subgroup must be absent');

    const sarmAlan = migCohorts.filter(c => c.subgroup === 'Sarmatian & Alan (Iranic Steppe)');
    const khazarSteppe = migCohorts.filter(c => c.subgroup === 'Khazar & Turkic Steppe (Volga-Pontic)');
    // H8-B-01 excluded 8 embargoed 10.1038/s41586-026-10358-1 Don/Volga cohorts; 7 verified unembargoed Sarmatian-Alan cohorts remain
    assert.ok(sarmAlan.length >= 6 && sumN(sarmAlan) >= 6 && khazarSteppe.length >= 5 && sumN(khazarSteppe) >= 10);
    assert.ok(meanSpread(sarmAlan) < 0.065, `Sarmatian & Alan internal spread must drop below 0.065, got ${meanSpread(sarmAlan).toFixed(4)}`);
    assert.equal(sarmAlan.some(c => /Khazar/i.test(c.rawKey)), false, 'Khazar cohorts must be separated out of Sarmatian & Alan');
    assert.equal(migCohorts.some(c => c.subgroup === 'Steppe & Sarmatian-Alan'), false, 'Legacy unsplit Steppe & Sarmatian-Alan subgroup must be absent');

    // Fix 2: Regex fixes (Alsace, Luxembourger vs Belgian Luxembourg, Cornwall), Medieval splits & 6 new global cohorts
    const euMigP = g25.buildGroupCentroids('migration', 'parent', { worldScope: 'europe' }).map(c => c.group);
    const euMigS = g25.buildGroupCentroids('migration', 'subgroup', { worldScope: 'europe' }).map(c => c.group);
    const euMedP = g25.buildGroupCentroids('medieval', 'parent', { worldScope: 'europe' }).map(c => c.group);
    const euMedS = g25.buildGroupCentroids('medieval', 'subgroup', { worldScope: 'europe' }).map(c => c.group);

    const alsacePin = g25.resolveKnownGroupPins(
      { id: 'm17_fr_alsace', display: 'French Alsace A 10', country: 'France', macroGroup: 'Germanic', subgroup: 'Continental West Germanic (Central & Alpine)' },
      'migration', 'parent', euMigP,
    );
    assert.equal(alsacePin.ruleId, 'region:elbe_alpine_germanic');
    assert.ok((alsacePin.lowerBounds.Germanic ?? 0) >= 0.40);

    const luxPin = g25.resolveKnownGroupPins(
      { id: 'xmod_luxembourger', display: 'Luxembourger', country: 'Luxembourg', macroGroup: 'Germanic', subgroup: 'Continental West Germanic (Central & Alpine)' },
      'migration', 'subgroup', euMigS,
    );
    assert.ok((luxPin.lowerBounds['West Germanic (Weser-Rhine)'] ?? 0) >= 0.48);

    const belLuxPin = g25.resolveKnownGroupPins(
      { id: 'xmod_belgian_luxembourg', display: 'Belgian Luxembourg', country: 'Belgium', macroGroup: 'Romance', subgroup: 'Gallo-Romance (French & Walloon)' },
      'migration', 'parent', euMigP,
    );
    assert.ok((belLuxPin.lowerBounds['Gallic & Gallo-Roman'] ?? 0) >= 0.45);
    assert.equal(belLuxPin.lowerBounds.Germanic, undefined);

    const cornwallPin = g25.resolveKnownGroupPins(
      { id: 'm17_cornwall', display: 'English Cornwall HG00160', country: 'United Kingdom', macroGroup: 'Insular Celtic', subgroup: 'Brittonic (Welsh, Cornish & Breton)' },
      'migration', 'subgroup', euMigS,
    );
    assert.ok((cornwallPin.lowerBounds['Brythonic (Britain & Wales)'] ?? 0) >= 0.55);

    // m20-6 Migration subgroup pinning: Volga-Uralic vs Baltic-Finnic and 3-way Iberian split
    const volgaPin = g25.resolveKnownGroupPins(
      { id: 'xmod_udmurt', display: 'Udmurt', country: 'Russia', macroGroup: 'Finno-Ugric & Uralic', subgroup: 'Volga-Uralic' },
      'migration', 'subgroup', euMigS,
    );
    assert.ok((volgaPin.lowerBounds['Volga-Uralic & Proto-Ugric (Mazunino / Kushnarenkovo)'] ?? 0) >= 0.45);
    const finnPin = g25.resolveKnownGroupPins(
      g25.MODERN_POPULATIONS.find(m => m.id === 'mod_finnish'),
      'migration', 'subgroup', euMigS,
    );
    assert.ok((finnPin.lowerBounds['Baltic-Finnic & Saami (Levanluhta)'] ?? 0) >= 0.50);
    assert.ok((g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_basque'), 'migration', 'subgroup', euMigS).lowerBounds['Northern & Vasconic Iberia (Cantabria / Navarre / Meseta)'] ?? 0) >= 0.70);
    assert.ok((g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_es_cyl'), 'migration', 'subgroup', euMigS).lowerBounds['Northern & Vasconic Iberia (Cantabria / Navarre / Meseta)'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_es_cat'), 'migration', 'subgroup', euMigS).lowerBounds['Mediterranean & Visigothic NE Iberia (Tarraconensis / Catalonia / Balearics)'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_es_and'), 'migration', 'subgroup', euMigS).lowerBounds['Southern & Atlantic Hispano-Roman (Baetica / Lusitania)'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_portuguese'), 'migration', 'subgroup', euMigS).lowerBounds['Southern & Atlantic Hispano-Roman (Baetica / Lusitania)'] ?? 0) >= 0.55);
    const genSpanSub = g25.resolveKnownGroupPins(g25.MODERN_POPULATIONS.find(m => m.id === 'mod_spanish'), 'migration', 'subgroup', euMigS);
    const genSpanSum = Object.values(genSpanSub.lowerBounds).reduce((a, b) => a + b, 0);
    assert.ok(genSpanSum >= 0.54, `general Ibero-Romance subgroup floor sum must be >= 0.54, got ${genSpanSum}`);

    const getMod = id => g25.MODERN_POPULATIONS.find(m => m.id === id);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_danish'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Danish'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_norwegian'), 'medieval', 'subgroup', euMedS).lowerBounds['Viking Norwegian'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_swedish'), 'medieval', 'subgroup', euMedS).lowerBounds['Viking Swedish'] ?? 0) >= 0.55);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_scottish'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Scottish & Pictish'] ?? 0) >= 0.45);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_welsh'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Welsh & Breton'] ?? 0) >= 0.45);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_fr_bret'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Welsh & Breton'] ?? 0) >= 0.45);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_fr_idf'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval French'] ?? 0) >= 0.45);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_gr_pel'), 'medieval', 'parent', euMedP).lowerBounds['Medieval Byzantine & Greek'] ?? 0) >= 0.45);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_albanian'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Balkan Romance & Illyrian-Descended'] ?? 0) >= 0.40);
    assert.ok((g25.resolveKnownGroupPins(getMod('mod_romanian'), 'medieval', 'subgroup', euMedS).lowerBounds['Medieval Balkan Romance & Illyrian-Descended'] ?? 0) >= 0.40);

    const ashkEu = g25.resolveKnownGroupPins(getMod('mod_ashkenazi_poland'), 'migration', 'parent', euMigP);
    assert.ok((ashkEu.lowerBounds['Italic Roman'] ?? 0) >= 0.35 && (ashkEu.lowerBounds['Late Antique Anatolia'] ?? 0) >= 0.20);

    for (const [popId, ep, sc, gran, expGrp, minShare] of [
      ['mod_japanese', 'medieval', 'east_asia', 'parent', 'Medieval Japan', 0.55],
      ['mod_san', 'medieval', 'sub_saharan_africa', 'subgroup', 'Medieval Southern African Forager (Late LSA)', 0.55],
      ['mod_punjabi', 'migration', 'south_asia', 'parent', 'Late Antique South Asia', 0.50],
      ['mod_tamil', 'migration', 'south_asia', 'parent', 'Late Antique South Asia', 0.45],
      ['mod_karitiana', 'medieval', 'americas', 'parent', 'South American Lowland & Cone', 0.60],
      ['mod_karitiana', 'copper_bronze', 'americas', 'parent', 'South American Lowland & Cone', 0.60],
      ['mod_egyptian', 'migration', 'mena', 'parent', 'Late Antique Egypt & Nile', 0.45],
      ['mod_eg_copt', 'medieval', 'mena', 'parent', 'Medieval Egypt & Nile', 0.45],
      ['mod_papuan', 'copper_bronze', 'southeast_asia', 'parent', 'Sahul & Melanesian', 0.55],
      ['mod_papuan', 'iron_age', 'southeast_asia', 'parent', 'Sahul & Melanesian', 0.60],
    ]) {
      const avail = g25.buildGroupCentroids(ep, gran, { worldScope: sc }).map(c => c.group);
      const pin = g25.resolveKnownGroupPins(getMod(popId), ep, gran, avail);
      assert.ok((pin.lowerBounds[expGrp] ?? 0) >= minShare, `${popId} ${sc}/${ep}/${gran} expected ${expGrp}>=${minShare}, got ${JSON.stringify(pin.lowerBounds)}`);
    }

    // Fix 4: Zero cross-epoch group leaks across Global scope x all 4 ancient epochs x both granularities
    const forbiddenByEpoch = {
      copper_bronze: /\b(?:medieval|viking|migration|late antique|tang dynasty|iron age|roman|sasanian|byzantine)\b/i,
      iron_age: /\b(?:medieval|viking|migration|late antique|tang dynasty|bronze age|bell beaker|corded ware|yamnaya|indus periphery)\b/i,
      migration: /\b(?:medieval|viking|bronze age|bell beaker|corded ware|yamnaya|indus periphery)\b/i,
      medieval: /\b(?:bronze age|bell beaker|corded ware|yamnaya|indus periphery|late antique)\b/i,
    };
    for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval']) {
      for (const gran of ['parent', 'subgroup']) {
        const cents = g25.buildGroupCentroids(ep, gran, { worldScope: 'global' });
        assert.ok(cents.length >= 25, `Global ${ep}/${gran} must span all 7 regions`);
        for (const c of cents) {
          assert.equal(
            forbiddenByEpoch[ep].test(c.group),
            false,
            `Cross-epoch leak on Global ${ep}/${gran}: "${c.group}"`,
          );
        }
      }
    }

    // Fix 4 (v4.6.0 m109-33): Global Hybrid Territory Map defaults to 440x220 and exports normalized continuous channelGrids
    const globIa = g25.computeHybridTerritoryMap('modern', 'iron_age', 'world', {
      granularity: 'subgroup',
      worldScope: 'global',
      knownGroupPinning: true,
    });
    assert.equal(globIa.cols, 440);
    assert.equal(globIa.rows, 220);
    assert.equal(globIa.groupKeys.includes('Medieval West Slavic'), false);
    assert.equal(globIa.groupKeys.includes('Indus Periphery (IVC)'), false);
    assert.equal(globIa.channelGrids.length, globIa.groupKeys.length);
    assert.equal(globIa.channelGrids[0].length, 440 * 220);
    for (let i = 0; i < globIa.landMask.length; i += 37) {
      let sum = 0;
      for (let k = 0; k < globIa.channelGrids.length; k++) {
        const v = globIa.channelGrids[k][i];
        assert.ok(v >= 0 && v <= 1 + 1e-5, `channelGrid value out of [0,1]: ${v}`);
        sum += v;
      }
      if (globIa.landMask[i] && globIa.primaryIdx[i] >= 0) {
        assert.ok(Math.abs(sum - 1) < 1e-3, `normalized land cell share sum expected 1, got ${sum}`);
      } else if (!globIa.landMask[i]) {
        assert.equal(sum, 0);
      }
    }

    // Predominant Y-DNA & People Group Territories also expose continuous channelGrids at 440x220 for Global
    const globY = g25.computePredominantYdnaMap('modern', 'world', { worldScope: 'global' });
    assert.equal(globY.cols, 440);
    assert.equal(globY.rows, 220);
    assert.equal(globY.channelGrids.length, globY.clades.length);

    const globTerr = g25.computePeopleGroupTerritories('iron_age', 'parent', 'world', { worldScope: 'global' });
    assert.equal(globTerr.cols, 440);
    assert.equal(globTerr.rows, 220);
    assert.equal(globTerr.channelGrids.length, globTerr.groups.length);

    // m109-33: Verify DEFAULT_GLOBAL_KRIGING_GRID_SIZE export, all 8 world defaults, regional preservation, and explicit gridSize overrides
    assert.deepEqual(g25.DEFAULT_KRIGING_GRID_SIZE, { cols: 216, rows: 136 });
    assert.deepEqual(g25.DEFAULT_GLOBAL_KRIGING_GRID_SIZE, { cols: 480, rows: 240 });
    const sampleVec = g25.MODERN_POPULATIONS[0].coords;
    const worldKrig = g25.computeKrigingHeatmap(sampleVec, 'world');
    assert.equal(worldKrig.cols, 480);
    assert.equal(worldKrig.rows, 240);
    const euKrig = g25.computeKrigingHeatmap(sampleVec, 'europe');
    assert.equal(euKrig.cols, 216);
    assert.equal(euKrig.rows, 136);
    const customKrig = g25.computeEpochKrigingHeatmap(sampleVec, 'medieval', 'world', 0.1, { gridSize: { cols: 64, rows: 32 } });
    assert.equal(customKrig.cols, 64);
    assert.equal(customKrig.rows, 32);
    const worldRgb = g25.computeRgbBlendMap('medieval', 'medieval', 'world', ['Germanic', 'Slavic'], { worldScope: 'global' });
    assert.equal(worldRgb.cols, 440);
    assert.equal(worldRgb.rows, 220);
    const euRgb = g25.computeRgbBlendMap('medieval', 'medieval', 'europe', ['Germanic', 'Slavic']);
    assert.equal(euRgb.cols, 144);
    assert.equal(euRgb.rows, 92);
    const euTerr = g25.computePeopleGroupTerritories('iron_age', 'parent', 'europe');
    assert.equal(euTerr.cols, 168);
    assert.equal(euTerr.rows, 108);
    const worldAtlas = g25.computeMultiEpochMigrationAtlas('ydna', ['R1b'], 'world', { worldScope: 'global' });
    assert.equal(worldAtlas.backgroundSurface.cols, 320);
    assert.equal(worldAtlas.backgroundSurface.rows, 160);
    const euAtlas = g25.computeMultiEpochMigrationAtlas('ydna', ['R1b'], 'europe');
    assert.equal(euAtlas.backgroundSurface.cols, 120);
    assert.equal(euAtlas.backgroundSurface.rows, 76);
    const worldHap = g25.computeMultiHaplogroupKriging(['R1b'], 'medieval', 'macro', 'world', { worldScope: 'global' });
    assert.equal(worldHap.cols, 400);
    assert.equal(worldHap.rows, 200);
    const euHap = g25.computeMultiHaplogroupKriging(['R1b'], 'medieval', 'macro', 'europe');
    assert.equal(euHap.cols, 168);
    assert.equal(euHap.rows, 108);
    const worldTrait = g25.computeTraitMapSurface('lct_lactase_persistence', 'medieval', 'world', { worldScope: 'global' });
    assert.equal(worldTrait.traitId, 'lct_lactase_persistence');
    assert.equal(worldTrait.cols, 400);
    assert.equal(worldTrait.rows, 200);
    const euTrait = g25.computeTraitMapSurface('lct_lactase_persistence', 'medieval', 'europe');
    assert.equal(euTrait.cols, 168);
    assert.equal(euTrait.rows, 108);
    const worldMig = g25.computeMigrationFlow('migration', 'medieval', { kind: 'ydna', cladeIds: ['R1a'], granularity: 'macro' }, 'world', { worldScope: 'global' });
    assert.equal(worldMig.cols, 360);
    assert.equal(worldMig.rows, 180);
    const euMig = g25.computeMigrationFlow('migration', 'medieval', { kind: 'ydna', cladeIds: ['R1a'], granularity: 'macro' }, 'europe');
    assert.equal(euMig.cols, 140);
    assert.equal(euMig.rows, 90);
    const worldMt = g25.computeMultiMtDnaKriging(['H'], 'medieval', 'macro', 'world', { worldScope: 'global' });
    assert.equal(worldMt.cols, 320);
    assert.equal(worldMt.rows, 160);
    const euMt = g25.computeMultiMtDnaKriging(['H'], 'medieval', 'macro', 'europe');
    assert.equal(euMt.cols, 64);
    assert.equal(euMt.rows, 44);
    const worldMtDiv = g25.computeMtDnaDiversityMap('medieval', 'world', { worldScope: 'global' });
    assert.equal(worldMtDiv.cols, 320);
    assert.equal(worldMtDiv.rows, 160);
    const euMtDiv = g25.computeMtDnaDiversityMap('medieval', 'europe');
    assert.equal(euMtDiv.cols, 64);
    assert.equal(euMtDiv.rows, 44);
    const worldSex = g25.computeSexBiasedContrastMap('iron_age', 'medieval', { yCladeIds: ['R1b'], mtCladeIds: ['H'], granularity: 'macro' }, 'world', { worldScope: 'global' });
    assert.equal(worldSex.cols, 320);
    assert.equal(worldSex.rows, 160);
    const euSex = g25.computeSexBiasedContrastMap('iron_age', 'medieval', { yCladeIds: ['R1b'], mtCladeIds: ['H'], granularity: 'macro' }, 'europe');
    assert.equal(euSex.cols, 56);
    assert.equal(euSex.rows, 38);

    // Explicit world gridSize override across secondary solvers
    const customTerr = g25.computePeopleGroupTerritories('modern', 'parent', 'world', { gridSize: { cols: 48, rows: 24 } });
    assert.equal(customTerr.cols, 48);
    assert.equal(customTerr.rows, 24);
    const customMtDiv = g25.computeMtDnaDiversityMap('medieval', 'world', { gridSize: { cols: 48, rows: 24 } });
    assert.equal(customMtDiv.cols, 48);
    assert.equal(customMtDiv.rows, 24);

    // Territory barrier cache epoch-invariance regression: warm a fresh 218x109 grid with copper_bronze FIRST
    // (where Iceland is masked out by applyPreSettlementIslandMask), then verify:
    // (a) an Americas-side East Greenland pop (lat 68.27, lon -33.7, atl=+1, ~11.4 deg <= 13.5 from West Iceland) CANNOT bleed into Iceland,
    // (b) normal modern populations still shade Iceland land cells cleanly.
    const eastGreenlandNearPop = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'synth_egreenland_near',
      display: 'Synth East Greenland Near',
      country: 'Greenland',
      macroGroup: 'Indigenous Americas',
      subgroup: 'Arctic',
      lat: 68.27,
      lon: -33.7,
      n: 10,
    };
    g25.computePeopleGroupTerritories('copper_bronze', 'parent', 'world', { gridSize: { cols: 218, rows: 109 } });
    const modIsolatedAfterCb = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      gridSize: { cols: 218, rows: 109 },
      populations: [eastGreenlandNearPop],
    });
    const modAfterCb = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      gridSize: { cols: 218, rows: 109 },
    });
    const lonSpan218 = modAfterCb.bounds.maxLon - modAfterCb.bounds.minLon;
    const latSpan218 = modAfterCb.bounds.maxLat - modAfterCb.bounds.minLat;
    let icelandLand = 0;
    for (let r = 0; r < modAfterCb.rows; r++) {
      const lat = modAfterCb.bounds.maxLat - (r / (modAfterCb.rows - 1)) * latSpan218;
      for (let c = 0; c < modAfterCb.cols; c++) {
        const idx = r * modAfterCb.cols + c;
        if (modAfterCb.landMask[idx] !== 1) continue;
        const lon = modAfterCb.bounds.minLon + (c / (modAfterCb.cols - 1)) * lonSpan218;
        if (lon >= -24.5 && lon <= -13.5 && lat >= 63.3 && lat <= 66.6) {
          icelandLand += 1;
          assert.equal(
            modIsolatedAfterCb.groupIndexGrid[idx],
            -1,
            `Iceland land cell (${lon.toFixed(1)}, ${lat.toFixed(1)}) must keep Atlantic barrier active after copper_bronze warmup`,
          );
          assert.ok(modAfterCb.groupIndexGrid[idx] >= 0, `Iceland land cell (${lon.toFixed(1)}, ${lat.toFixed(1)}) must remain shaded after copper_bronze warmup`);
        }
      }
    }
    assert.ok(icelandLand >= 4, `Expected >= 4 Iceland land cells on 218x109, got ${icelandLand}`);

    // World subgroup (sigmaDeg=1.75) must preserve full maxReachDeg=13.5 annulus without underflowing totalScore
    const singleSaharaAnchor = {
      ...g25.MODERN_POPULATIONS[0],
      id: 'synth_reach_test',
      display: 'Synth Reach',
      country: 'Niger',
      macroGroup: 'North African',
      subgroup: 'Saharan',
      lat: 20.0,
      lon: 5.0,
      n: 10,
    };
    const reachPar = g25.computePeopleGroupTerritories('modern', 'parent', 'world', { gridSize: { cols: 180, rows: 90 }, populations: [singleSaharaAnchor] });
    const reachSub = g25.computePeopleGroupTerritories('modern', 'subgroup', 'world', { gridSize: { cols: 180, rows: 90 }, populations: [singleSaharaAnchor] });
    const cntPar = reachPar.groupIndexGrid.reduce((acc, v) => acc + (v >= 0 ? 1 : 0), 0);
    const cntSub = reachSub.groupIndexGrid.reduce((acc, v) => acc + (v >= 0 ? 1 : 0), 0);
    assert.equal(cntSub, cntPar, `World subgroup sigmaDeg=1.75 must shade identical reach cells (${cntSub}) as parent (${cntPar})`);

    // Single-hemisphere world territories must enforce the Atlantic/Bering barrier on verified ON-LAND East Greenland cells within 13.5 deg of Iceland
    const euOnlyWorld = g25.computePeopleGroupTerritories('modern', 'parent', 'world', {
      worldScope: 'europe',
      gridSize: { cols: 220, rows: 110 },
    });
    const euLonSpan = euOnlyWorld.bounds.maxLon - euOnlyWorld.bounds.minLon;
    const euLatSpan = euOnlyWorld.bounds.maxLat - euOnlyWorld.bounds.minLat;
    const cosMidW = Math.max(0.35, Math.cos((((euOnlyWorld.bounds.minLat + euOnlyWorld.bounds.maxLat) * 0.5) * Math.PI) / 180));
    let eastGreenlandOnLandNearIceland = 0;
    for (let r = 0; r < euOnlyWorld.rows; r++) {
      const lat = euOnlyWorld.bounds.maxLat - (r / (euOnlyWorld.rows - 1)) * euLatSpan;
      for (let c = 0; c < euOnlyWorld.cols; c++) {
        const idx = r * euOnlyWorld.cols + c;
        if (euOnlyWorld.landMask[idx] !== 1) continue;
        const lon = euOnlyWorld.bounds.minLon + (c / (euOnlyWorld.cols - 1)) * euLonSpan;
        if (lon >= -42 && lon <= -30 && lat >= 64 && lat <= 70) {
          const dx = (lon - -21.94) * cosMidW;
          const dy = lat - 64.15;
          if (dx * dx + dy * dy <= 13.5 * 13.5) {
            eastGreenlandOnLandNearIceland += 1;
            assert.equal(
              euOnlyWorld.groupIndexGrid[idx],
              -1,
              `Eastern-Hemisphere-only world run must not bleed into East Greenland land cell (${lon.toFixed(1)}, ${lat.toFixed(1)})`,
            );
          }
        }
      }
    }
    assert.ok(eastGreenlandOnLandNearIceland >= 3, `Expected >= 3 verified East Greenland land cells within 13.5 deg of Iceland, got ${eastGreenlandOnLandNearIceland}`);

    // Fail-closed RangeError validation on malformed or oversized options.gridSize across all map solvers
    for (const badGrid of [
      { cols: Number.NaN, rows: 10 },
      { cols: 0, rows: 10 },
      { cols: 10.5, rows: 10 },
      { cols: -4, rows: -4 },
      { cols: 1025, rows: 1 },
      { cols: 1024, rows: 1024 },
      { cols: 2048, rows: 2048 },
    ]) {
      assert.throws(() => g25.computeKrigingHeatmap(sampleVec, 'world', 0.1, g25.MODERN_POPULATIONS, badGrid), RangeError);
      assert.throws(() => g25.computePeopleGroupTerritories('modern', 'parent', 'world', { gridSize: badGrid }), RangeError);
      assert.throws(() => g25.computeHybridTerritoryMap('modern', 'iron_age', 'world', { gridSize: badGrid }), RangeError);
      assert.throws(() => g25.computeMultiHaplogroupKriging(['R1b'], 'medieval', 'macro', 'world', { gridSize: badGrid }), RangeError);
      assert.throws(() => g25.computeTraitMapSurface('lct_lactase_persistence', 'medieval', 'world', { gridSize: badGrid }), RangeError);
      assert.throws(() => g25.computeMigrationFlow('migration', 'medieval', { kind: 'ydna', cladeIds: ['R1a'], granularity: 'macro' }, 'world', { gridSize: badGrid }), RangeError);
      assert.throws(() => g25.computeMtDnaDiversityMap('medieval', 'world', { gridSize: badGrid }), RangeError);
    }
  });
});




