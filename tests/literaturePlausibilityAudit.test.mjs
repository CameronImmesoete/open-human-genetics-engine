import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as g25 from '../dist/index.js';
import * as corpusShards from '../dist/corpusShards.js';

const ALL_SCOPES = g25.PLANETARY_AUDIT_SCOPES;
const ALL_EPOCHS = g25.PLANETARY_AUDIT_EPOCHS;

describe('v4.7.1 Gate A: Planetary Prototype Purity, 28-Cell Pairwise Separation & Curated Centroid SHA-256 Parity', () => {
  it('retires legacy Known Group Pinning by default (DEFAULT_KNOWN_GROUP_PINNING === false) while keeping opt-in pinning functional', () => {
    assert.equal(g25.DEFAULT_KNOWN_GROUP_PINNING, false);
    const defaultPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
    });
    const unpinnedPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      knownGroupPinning: false,
    });
    const pinnedPies = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'parent',
      worldScope: 'europe',
      knownGroupPinning: true,
    });
    assert.equal(defaultPies.length, unpinnedPies.length);
    for (let i = 0; i < Math.min(25, defaultPies.length); i++) {
      assert.deepEqual(defaultPies[i].slices, unpinnedPies[i].slices);
      assert.equal(defaultPies[i].appliedPins, undefined, 'Default unpinned mode must apply 0 hardcoded pins');
    }
    assert.ok(
      pinnedPies.some(p => Array.isArray(p.appliedPins) && p.appliedPins.length > 0),
      'Explicit knownGroupPinning: true must emit non-empty appliedPins on pinned targets',
    );
  });

  it('audits all 28 (worldScope x ancientEpoch) cells with zero silent skips, zero collapsed parent pairs (<0.010), and deterministic SHA-256 curated centroid export', () => {
    const report = g25.auditPrototypePurityAndSeparation(g25.ANCIENT_COHORTS);
    assert.equal(report.engineVersion, g25.G25_ENGINE_MANIFEST.version);
    assert.equal(report.cellCount, 28, 'Gate A must audit all 7 scopes x 4 ancient epochs = 28 cells');
    assert.ok(report.totalCohortsAudited >= 450, `Expected >= 450 preset-mapped cohorts audited, got ${report.totalCohortsAudited}`);

    const seen = new Set();
    for (const cell of report.cells) {
      const key = `${cell.scope}|${cell.epoch}`;
      assert.ok(!seen.has(key), `Duplicate Gate A cell ${key}`);
      seen.add(key);
      assert.ok(cell.parentCount >= 2, `${key}: expected >= 2 active parent prototypes, got ${cell.parentCount}`);
      assert.ok(
        cell.minParentDistance >= 0.010,
        `${key}: collapsed parent pair ${cell.closestParentPair?.join(' <-> ')} at d=${cell.minParentDistance.toFixed(4)} < 0.010`,
      );
      assert.deepEqual(cell.collapsedPairs, [], `${key}: unexpected collapsed pairs`);
    }
    for (const sc of ALL_SCOPES) {
      for (const ep of ALL_EPOCHS) {
        assert.ok(seen.has(`${sc}|${ep}`), `Missing Gate A cell ${sc}|${ep}`);
      }
    }

    // Universal filter catches synthetic cross-parent misassignment including exact-rival clones (dRival === 0)
    const synth = [
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `a_${i}`,
        parentGroup: 'Alpha',
        subgroup: 'AlphaCore',
        coords: [0.10 + i * 0.001, ...new Array(24).fill(0)],
      })),
      {
        id: 'a_misassigned',
        parentGroup: 'Alpha',
        subgroup: 'AlphaCore',
        coords: [0.202, ...new Array(24).fill(0)],
      },
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `b_${i}`,
        parentGroup: 'Beta',
        subgroup: 'BetaCore',
        coords: [0.20 + i * 0.001, ...new Array(24).fill(0)],
      })),
    ];
    const filtered = g25.filterPurePrototypeCohorts(synth);
    const misRec = filtered.quarantined.find(q => q.id === 'a_misassigned' && q.nearestRivalParent === 'Beta');
    assert.ok(misRec, 'Universal silhouette filter must quarantine exact-rival misassigned synthetic cohort');
    assert.ok(Number.isFinite(misRec.silhouetteRatio) && misRec.silhouetteRatio > 1.25, 'Exact-rival clone must report finite severe silhouetteRatio > 1.25');
    assert.ok(!filtered.kept.some(c => c.id === 'a_misassigned'));

    // Survival-floor branch must always keep passing cohorts ahead of failing exact-rival cohorts
    const fallbackSynth = [
      { id: 'p_ok', parentGroup: 'Alpha', subgroup: 'SubA', coords: [0.10, ...new Array(24).fill(0)] },
      { id: 'p_rival_exact', parentGroup: 'Alpha', subgroup: 'SubA', coords: [0.30, ...new Array(24).fill(0)] },
      { id: 'p_rival_near1', parentGroup: 'Alpha', subgroup: 'SubA', coords: [0.28, ...new Array(24).fill(0)] },
      { id: 'p_rival_near2', parentGroup: 'Alpha', subgroup: 'SubA', coords: [0.25, ...new Array(24).fill(0)] },
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `beta_${i}`,
        parentGroup: 'Beta',
        subgroup: 'SubB',
        coords: [0.30, ...new Array(24).fill(0)],
      })),
    ];
    const fb = g25.filterPurePrototypeCohorts(fallbackSynth);
    assert.ok(fb.kept.some(c => c.id === 'p_ok'), 'Survival floor must preserve passing cohort');
    assert.ok(!fb.kept.some(c => c.id === 'p_rival_exact'), 'Survival floor must not keep exact-rival clone over passing/closer cohorts');

    // Deterministic curated epoch centroid export with pure-TS SHA-256 parity bound to engineVersion
    const exp1 = g25.exportCuratedEpochCentroids(g25.ANCIENT_COHORTS);
    const exp2 = g25.exportCuratedEpochCentroids(g25.ANCIENT_COHORTS);
    assert.equal(exp1.schemaVersion, 'curated-epoch-centroids-v1');
    assert.equal(exp1.engineVersion, g25.G25_ENGINE_MANIFEST.version);
    assert.equal(exp1.cellCount, 28);
    assert.ok(exp1.totalEntries >= 200, `Expected >= 200 curated centroid entries, got ${exp1.totalEntries}`);
    assert.equal(
      exp1.entries.filter(e => e.worldScope === 'europe' && e.epoch === 'copper_bronze' && /Funnelbeaker|Globular Amphora/.test(e.parentGroup)).length,
      0,
      'europe/copper_bronze curated export must match preset membership with zero Neolithic TRB/GAC leakage',
    );
    assert.match(exp1.sha256, /^[0-9a-f]{64}$/);
    assert.equal(exp1.sha256, exp2.sha256, 'exportCuratedEpochCentroids SHA-256 must be strictly deterministic');
  });
});

describe('v4.7.1 Gate B: Planetary Peer-Reviewed Literature Plausibility Benchmark (>= 100 Unpinned Global Cases across 7 Scopes x 5 Epochs, Audit-Only)', () => {
  it('passes >= 100 unpinned (knownGroupPinning: false) peer-reviewed benchmarks spanning all 7 world scopes x all 4 ancient epochs + modern', async () => {
    const loadedShards = {};
    for (const sc of ALL_SCOPES) {
      loadedShards[sc] = await corpusShards.loadRegionShard(sc);
    }

    const pieCache = new Map();
    const getPies = (scope, epoch, useShard = true) => {
      const key = `${scope}|${epoch}|${useShard ? 'sh' : 'core'}`;
      if (!pieCache.has(key)) {
        const sh = loadedShards[scope];
        const pies = g25.computeMapAncestryPies('modern', epoch, scope, {
          granularity: 'parent',
          worldScope: scope,
          knownGroupPinning: false,
          extraAncient: useShard ? sh.ancientCohorts : [],
          extraModern: sh.modernPopulations,
        });
        pieCache.set(key, new Map(pies.map(p => [p.id, p])));
      }
      return pieCache.get(key);
    };

    const share = (pie, ...keys) => {
      let s = 0;
      for (const k of keys) s += pie.slices.find(sl => sl.key === k)?.share ?? 0;
      return s;
    };

    /**
     * Audit-only peer-reviewed literature benchmarks (NEVER solver constraints!).
     * Citations: Margaryan 2020, Rodriguez-Varela 2023, Allentoft 2024, Gretzinger 2022/2025,
     * Fischer 2022, Patterson 2022, Veeramah 2018, Antonio 2019, Lazaridis 2016/2022, Haber 2017/2020,
     * Narasimhan 2019, Wang 2021, Yang 2020, Cooke 2021, Jeong 2020, Lipson 2018/2020/2022,
     * McColl 2018, Skoglund 2016/2017, Prendergast 2019, Moreno-Mayar 2018, Posth 2018, Nakatsuka 2020.
     */
    const benchmarks = [
      // ===================== EUROPE (38 cases across all 5 epochs) =====================
      // Europe Migration (curated core prototypes + shard checks, strictly unpinned)
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_danish', label: 'Danish (Mig core)', check: p => share(p, 'Germanic') >= 0.90 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_norwegian', label: 'Norwegian (Mig core)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_dutch', label: 'Dutch (Mig core)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_swedish', label: 'Swedish (Mig core)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Baltic', 'Finnic') <= 0.12 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_belgian', label: 'Belgian (Mig core)', check: p => share(p, 'Gallic & Gallo-Roman', 'Germanic') >= 0.85 && share(p, 'Iberian') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_be_wf', label: 'Belgian W.Fl (Mig core)', check: p => share(p, 'Gallic & Gallo-Roman', 'Germanic') >= 0.85 && share(p, 'Iberian') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_fr_hdf', label: 'French HdF (Mig core)', check: p => share(p, 'Gallic & Gallo-Roman', 'Germanic') >= 0.80 && share(p, 'Insular Celtic') <= 0.15 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_fr_paca', label: 'French Provence (Mig core)', check: p => share(p, 'Gallic & Gallo-Roman', 'Italic Roman') >= 0.80 && share(p, 'Balkan & Daco-Roman') <= 0.08 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_at_tyr', label: 'Austrian Tyrol (Mig core)', check: p => share(p, 'Gallic & Gallo-Roman', 'Germanic', 'Italic Roman') >= 0.75 && share(p, 'Iberian') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_de_bw', label: 'German BW (Mig core)', check: p => share(p, 'Germanic') >= 0.50 && share(p, 'Gallic & Gallo-Roman', 'Italic Roman') >= 0.15 && share(p, 'Slavic') <= 0.10 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_de_bb', label: 'German BB (Mig core)', check: p => share(p, 'Germanic') >= 0.50 && share(p, 'Slavic') >= 0.20 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_de_sn', label: 'German SN (Mig core)', check: p => share(p, 'Slavic') >= 0.30 && share(p, 'Germanic') >= 0.25 && share(p, 'Insular Celtic') <= 0.10 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_english', label: 'English (Mig core)', check: p => share(p, 'Germanic', 'Insular Celtic', 'Gallic & Gallo-Roman') >= 0.90 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_irish', label: 'Irish (Mig core)', check: p => share(p, 'Insular Celtic') >= 0.50 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_polish', label: 'Polish (Mig core)', check: p => share(p, 'Slavic') >= 0.80 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_czech', label: 'Czech (Mig core)', check: p => share(p, 'Slavic') >= 0.45 && share(p, 'Germanic') >= 0.20 },
      { sc: 'europe', ep: 'migration', sh: false, id: 'mod_spanish', label: 'Spanish (Mig core)', check: p => share(p, 'Iberian') >= 0.85 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_it_tus', label: 'Italian Tuscany (Mig shard)', check: p => share(p, 'Italic Roman') >= 0.50 },
      // Europe Migration (full shard unpinned)
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_danish', label: 'Danish (Mig shard)', check: p => share(p, 'Germanic') >= 0.90 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_norwegian', label: 'Norwegian (Mig shard)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_de_nrw', label: 'German NRW (Mig shard)', check: p => share(p, 'Germanic') >= 0.70 && share(p, 'Slavic') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_belgian', label: 'Belgian (Mig shard)', check: p => share(p, 'Gallic & Gallo-Roman', 'Germanic') >= 0.85 && share(p, 'Iberian') <= 0.05 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_fr_paca', label: 'French Provence (Mig shard)', check: p => share(p, 'Gallic & Gallo-Roman', 'Italic Roman') >= 0.80 && share(p, 'Balkan & Daco-Roman') <= 0.08 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_polish', label: 'Polish (Mig shard)', check: p => share(p, 'Slavic') >= 0.75 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_spanish', label: 'Spanish (Mig shard)', check: p => share(p, 'Iberian') >= 0.90 },
      { sc: 'europe', ep: 'migration', sh: true, id: 'mod_irish', label: 'Irish (Mig shard)', check: p => share(p, 'Insular Celtic') >= 0.70 },
      // Europe Copper/Bronze, Iron Age, Medieval, Modern (unpinned)
      { sc: 'europe', ep: 'copper_bronze', sh: true, id: 'mod_swedish', label: 'Swedish (CB)', check: p => share(p, 'Unetice & Nordic BA', 'Central & Atlantic BA', 'Corded Ware') >= 0.85 },
      { sc: 'europe', ep: 'copper_bronze', sh: true, id: 'mod_norwegian', label: 'Norwegian (CB)', check: p => share(p, 'Unetice & Nordic BA', 'Central & Atlantic BA', 'Corded Ware') >= 0.85 },
      { sc: 'europe', ep: 'iron_age', sh: true, id: 'mod_swedish', label: 'Swedish (IA)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.03 && share(p, 'Finnic', 'Baltic') <= 0.12 },
      { sc: 'europe', ep: 'iron_age', sh: true, id: 'mod_danish', label: 'Danish (IA)', check: p => share(p, 'Germanic') >= 0.90 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'iron_age', sh: true, id: 'mod_german', label: 'German (IA)', check: p => share(p, 'Germanic') >= 0.50 && share(p, 'Continental Celtic') >= 0.15 && share(p, 'Slavic') <= 0.18 },
      { sc: 'europe', ep: 'medieval', sh: true, id: 'mod_swedish', label: 'Swedish (Med)', check: p => share(p, 'Viking / Norse') >= 0.85 && share(p, 'Medieval Slavic & Rus') <= 0.05 },
      { sc: 'europe', ep: 'medieval', sh: true, id: 'mod_danish', label: 'Danish (Med)', check: p => share(p, 'Viking / Norse') >= 0.90 },
      { sc: 'europe', ep: 'medieval', sh: true, id: 'mod_belgian', label: 'Belgian (Med)', check: p => share(p, 'Medieval Western Euro') >= 0.80 },
      { sc: 'europe', ep: 'medieval', sh: true, id: 'mod_de_sn', label: 'German SN (Med)', check: p => share(p, 'Medieval Slavic & Rus') >= 0.40 },
      { sc: 'europe', ep: 'modern', sh: true, id: 'mod_swedish', label: 'Swedish (Mod)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.03 },
      { sc: 'europe', ep: 'modern', sh: true, id: 'mod_german', label: 'German (Mod)', check: p => share(p, 'Germanic') >= 0.85 && share(p, 'Slavic') <= 0.05 },
      { sc: 'europe', ep: 'modern', sh: true, id: 'mod_belgian', label: 'Belgian (Mod)', check: p => share(p, 'Romance', 'Germanic') >= 0.90 },

      // ===================== MENA (17 cases across all 5 epochs) =====================
      { sc: 'mena', ep: 'copper_bronze', sh: true, id: 'mod_egyptian', label: 'Egyptian (CB)', check: p => share(p, 'North African & Egyptian BA') >= 0.55 },
      { sc: 'mena', ep: 'copper_bronze', sh: true, id: 'mod_lebanese', label: 'Lebanese (CB)', check: p => share(p, 'Levantine BA', 'Anatolian BA') >= 0.75 },
      { sc: 'mena', ep: 'copper_bronze', sh: true, id: 'mod_turkish', label: 'Turkish (CB)', check: p => share(p, 'Anatolian BA', 'Caucasian BA') >= 0.80 },
      { sc: 'mena', ep: 'copper_bronze', sh: true, id: 'mod_persian', label: 'Persian (CB)', check: p => share(p, 'Mesopotamian & Iranian BA') >= 0.65 },
      { sc: 'mena', ep: 'iron_age', sh: true, id: 'mod_egyptian', label: 'Egyptian (IA)', check: p => share(p, 'North African & Egyptian IA') >= 0.70 },
      { sc: 'mena', ep: 'iron_age', sh: true, id: 'mod_lebanese', label: 'Lebanese (IA)', check: p => share(p, 'Levantine IA') >= 0.55 },
      { sc: 'mena', ep: 'iron_age', sh: true, id: 'mod_persian', label: 'Persian (IA)', check: p => share(p, 'Iranian & Mesopotamian IA') >= 0.80 },
      { sc: 'mena', ep: 'migration', sh: true, id: 'mod_lebanese', label: 'Lebanese (Mig)', check: p => share(p, 'Byzantine Levant & Arabia') >= 0.70 },
      { sc: 'mena', ep: 'migration', sh: true, id: 'mod_syrian', label: 'Syrian (Mig)', check: p => share(p, 'Byzantine Levant & Arabia') >= 0.65 },
      { sc: 'mena', ep: 'migration', sh: true, id: 'mod_palestinian', label: 'Palestinian (Mig)', check: p => share(p, 'Byzantine Levant & Arabia', 'Late Antique Egypt & Nile') >= 0.75 },
      { sc: 'mena', ep: 'migration', sh: true, id: 'mod_saudi', label: 'Saudi (Mig)', check: p => share(p, 'Byzantine Levant & Arabia') >= 0.85 },
      { sc: 'mena', ep: 'migration', sh: true, id: 'mod_armenian', label: 'Armenian (Mig)', check: p => share(p, 'Late Antique Caucasus', 'Late Antique Anatolia', 'Byzantine Levant & Arabia') >= 0.90 },
      { sc: 'mena', ep: 'medieval', sh: true, id: 'mod_persian', label: 'Persian (Med)', check: p => share(p, 'Medieval Iran') >= 0.70 },
      { sc: 'mena', ep: 'medieval', sh: true, id: 'mod_lebanese', label: 'Lebanese (Med)', check: p => share(p, 'Medieval Levant & Arabia') >= 0.60 },
      { sc: 'mena', ep: 'modern', sh: true, id: 'mod_egyptian', label: 'Egyptian (Mod)', check: p => share(p, 'North African & Egyptian') >= 0.85 },
      { sc: 'mena', ep: 'modern', sh: true, id: 'mod_turkish', label: 'Turkish (Mod)', check: p => share(p, 'Anatolian & Turkic') >= 0.80 },
      { sc: 'mena', ep: 'modern', sh: true, id: 'mod_persian', label: 'Persian (Mod)', check: p => share(p, 'Iranic & Pamir') >= 0.85 },

      // ===================== SOUTH ASIA (14 cases across all 5 epochs) =====================
      { sc: 'south_asia', ep: 'copper_bronze', sh: true, id: 'mod_punjabi', label: 'Punjabi (CB)', check: p => share(p, 'Indus Periphery (IVC)', 'Iranian Plateau BA') >= 0.70 && share(p, 'Steppe MLBA (Sintashta / Andronovo)') >= 0.08 },
      { sc: 'south_asia', ep: 'copper_bronze', sh: true, id: 'mod_gujarati', label: 'Gujarati (CB)', check: p => share(p, 'Indus Periphery (IVC)') >= 0.70 },
      { sc: 'south_asia', ep: 'copper_bronze', sh: true, id: 'mod_tamil', label: 'Tamil (CB)', check: p => share(p, 'Indus Periphery (IVC)') >= 0.70 },
      { sc: 'south_asia', ep: 'copper_bronze', sh: true, id: 'mod_munda', label: 'Munda (CB)', check: p => share(p, 'Indus Periphery (IVC)') >= 0.45 && share(p, 'Himalayan BA') >= 0.20 },
      { sc: 'south_asia', ep: 'iron_age', sh: true, id: 'mod_punjabi', label: 'Punjabi (IA)', check: p => share(p, 'Swat Valley IA') >= 0.80 },
      { sc: 'south_asia', ep: 'iron_age', sh: true, id: 'mod_bengali', label: 'Bengali (IA)', check: p => share(p, 'Swat Valley IA') >= 0.65 && share(p, 'Himalayan IA') >= 0.10 },
      { sc: 'south_asia', ep: 'migration', sh: true, id: 'mod_punjabi', label: 'Punjabi (Mig)', check: p => share(p, 'Swat Valley IA', 'Late Antique South Asia') >= 0.85 },
      { sc: 'south_asia', ep: 'migration', sh: true, id: 'mod_gujarati', label: 'Gujarati (Mig)', check: p => share(p, 'Late Antique South Asia') >= 0.85 },
      { sc: 'south_asia', ep: 'migration', sh: true, id: 'mod_tamil', label: 'Tamil (Mig)', check: p => share(p, 'Late Antique South Asia') >= 0.85 },
      { sc: 'south_asia', ep: 'medieval', sh: true, id: 'mod_punjabi', label: 'Punjabi (Med)', check: p => share(p, 'Medieval Gandhara & Ghaznavid') >= 0.80 },
      { sc: 'south_asia', ep: 'medieval', sh: true, id: 'mod_tamil', label: 'Tamil (Med)', check: p => share(p, 'Medieval North India') >= 0.80 },
      { sc: 'south_asia', ep: 'modern', sh: true, id: 'mod_punjabi', label: 'Punjabi (Mod)', check: p => share(p, 'Indo-Aryan & Dardic') >= 0.80 },
      { sc: 'south_asia', ep: 'modern', sh: true, id: 'mod_tamil', label: 'Tamil (Mod)', check: p => share(p, 'Dravidian & Peninsular') >= 0.85 },
      { sc: 'south_asia', ep: 'modern', sh: true, id: 'mod_munda', label: 'Munda (Mod)', check: p => share(p, 'Himalayan & Munda') >= 0.50 },

      // ===================== EAST ASIA (15 cases across all 5 epochs) =====================
      { sc: 'east_asia', ep: 'copper_bronze', sh: true, id: 'mod_han', label: 'Han North (CB)', check: p => share(p, 'Yellow River LN-BA') >= 0.75 },
      { sc: 'east_asia', ep: 'copper_bronze', sh: true, id: 'mod_han_south', label: 'Han South (CB)', check: p => share(p, 'Yellow River LN-BA') >= 0.45 && share(p, 'Southern China & Taiwan LN') >= 0.20 },
      { sc: 'east_asia', ep: 'copper_bronze', sh: true, id: 'mod_japanese', label: 'Japanese (CB)', check: p => share(p, 'Yellow River LN-BA') >= 0.60 && share(p, 'Jomon & Japanese Archipelago') >= 0.10 },
      { sc: 'east_asia', ep: 'copper_bronze', sh: true, id: 'mod_mongol', label: 'Mongol (CB)', check: p => share(p, 'Eastern Steppe BA') >= 0.40 },
      { sc: 'east_asia', ep: 'iron_age', sh: true, id: 'mod_han', label: 'Han North (IA)', check: p => share(p, 'Han & Warring States') >= 0.85 },
      { sc: 'east_asia', ep: 'iron_age', sh: true, id: 'mod_japanese', label: 'Japanese (IA)', check: p => share(p, 'Han & Warring States', 'Yayoi Japan') >= 0.85 && share(p, 'Yayoi Japan') >= 0.20 },
      { sc: 'east_asia', ep: 'iron_age', sh: true, id: 'mod_tibetan', label: 'Tibetan (IA)', check: p => share(p, 'Tibetan Plateau IA') >= 0.75 },
      { sc: 'east_asia', ep: 'migration', sh: true, id: 'mod_japanese', label: 'Japanese (Mig)', check: p => share(p, 'Three Kingdoms Korea & Kofun Japan') >= 0.85 },
      { sc: 'east_asia', ep: 'migration', sh: true, id: 'mod_korean', label: 'Korean (Mig)', check: p => share(p, 'Three Kingdoms Korea & Kofun Japan') >= 0.85 },
      { sc: 'east_asia', ep: 'medieval', sh: true, id: 'mod_han', label: 'Han North (Med)', check: p => share(p, 'Tang & Song China') >= 0.85 },
      { sc: 'east_asia', ep: 'medieval', sh: true, id: 'mod_japanese', label: 'Japanese (Med)', check: p => share(p, 'Medieval Japan') >= 0.85 },
      { sc: 'east_asia', ep: 'medieval', sh: true, id: 'mod_tibetan', label: 'Tibetan (Med)', check: p => share(p, 'Medieval Tibetan Empire') >= 0.85 },
      { sc: 'east_asia', ep: 'medieval', sh: true, id: 'mod_mongol', label: 'Mongol (Med)', check: p => share(p, 'Medieval Mongol & Uygur Steppe') >= 0.80 },
      { sc: 'east_asia', ep: 'modern', sh: true, id: 'mod_han_south', label: 'Han South (Mod)', check: p => share(p, 'Sinitic') >= 0.85 },
      { sc: 'east_asia', ep: 'modern', sh: true, id: 'mod_mongol', label: 'Mongol (Mod)', check: p => share(p, 'Steppe Mongolic & Turkic') >= 0.85 },

      // ===================== SOUTHEAST ASIA (11 cases across all 5 epochs) =====================
      { sc: 'southeast_asia', ep: 'copper_bronze', sh: true, id: 'mod_thai', label: 'Thai (CB)', check: p => share(p, 'Mainland SEA Ancient') >= 0.80 },
      { sc: 'southeast_asia', ep: 'copper_bronze', sh: true, id: 'mod_papuan', label: 'Papuan (CB)', check: p => share(p, 'Sahul & Melanesian') >= 0.90 },
      { sc: 'southeast_asia', ep: 'iron_age', sh: true, id: 'mod_vietnamese', label: 'Vietnamese (IA)', check: p => share(p, 'Mainland SEA Ancient') >= 0.80 },
      { sc: 'southeast_asia', ep: 'iron_age', sh: true, id: 'mod_papuan', label: 'Papuan (IA)', check: p => share(p, 'Sahul & Melanesian') >= 0.90 },
      { sc: 'southeast_asia', ep: 'migration', sh: true, id: 'mod_filipino', label: 'Filipino (Mig)', check: p => share(p, 'Island SEA & Taiwan Ancient', 'Oceanian & Lapita Ancient') >= 0.80 },
      { sc: 'southeast_asia', ep: 'migration', sh: true, id: 'mod_thai', label: 'Thai (Mig)', check: p => share(p, 'Mainland SEA Ancient') >= 0.70 },
      { sc: 'southeast_asia', ep: 'migration', sh: true, id: 'mod_papuan', label: 'Papuan (Mig)', check: p => share(p, 'Sahul & Melanesian') >= 0.90 },
      { sc: 'southeast_asia', ep: 'medieval', sh: true, id: 'mod_papuan', label: 'Papuan (Med)', check: p => share(p, 'Sahul & Melanesian') >= 0.90 },
      { sc: 'southeast_asia', ep: 'modern', sh: true, id: 'mod_filipino', label: 'Filipino (Mod)', check: p => share(p, 'Austronesian & Island SEA') >= 0.55 },
      { sc: 'southeast_asia', ep: 'modern', sh: true, id: 'mod_vietnamese', label: 'Vietnamese (Mod)', check: p => share(p, 'Mainland Southeast Asian') >= 0.85 },
      { sc: 'southeast_asia', ep: 'modern', sh: true, id: 'mod_papuan', label: 'Papuan (Mod)', check: p => share(p, 'Oceanian & Papuan') >= 0.90 },

      // ===================== SUB-SAHARAN AFRICA (14 cases across all 5 epochs) =====================
      { sc: 'sub_saharan_africa', ep: 'copper_bronze', sh: true, id: 'mod_amhara', label: 'Amhara (CB)', check: p => share(p, 'East African Pastoralist & Cushitic') >= 0.85 },
      { sc: 'sub_saharan_africa', ep: 'copper_bronze', sh: true, id: 'mod_oromo', label: 'Oromo (CB)', check: p => share(p, 'East African Pastoralist & Cushitic') >= 0.85 },
      { sc: 'sub_saharan_africa', ep: 'iron_age', sh: true, id: 'mod_yoruba', label: 'Yoruba (IA)', check: p => share(p, 'East & Southern African Bantu IA') >= 0.75 },
      { sc: 'sub_saharan_africa', ep: 'iron_age', sh: true, id: 'mod_luhya', label: 'Luhya (IA)', check: p => share(p, 'East & Southern African Bantu IA') >= 0.80 },
      { sc: 'sub_saharan_africa', ep: 'iron_age', sh: true, id: 'mod_xhosa', label: 'Xhosa (IA)', check: p => share(p, 'East & Southern African Bantu IA') >= 0.60 && share(p, 'Southern African Forager') >= 0.08 },
      { sc: 'sub_saharan_africa', ep: 'migration', sh: true, id: 'mod_yoruba', label: 'Yoruba (Mig)', check: p => share(p, 'East & Southern African Bantu IA') >= 0.85 },
      { sc: 'sub_saharan_africa', ep: 'migration', sh: true, id: 'mod_amhara', label: 'Amhara (Mig)', check: p => share(p, 'East African Pastoralist & Cushitic') >= 0.85 },
      { sc: 'sub_saharan_africa', ep: 'migration', sh: true, id: 'mod_san', label: 'San (Mig)', check: p => share(p, 'Southern African Forager') >= 0.90 },
      { sc: 'sub_saharan_africa', ep: 'medieval', sh: true, id: 'mod_yoruba', label: 'Yoruba (Med)', check: p => share(p, 'West & Central African Atlantic') >= 0.85 },
      { sc: 'sub_saharan_africa', ep: 'medieval', sh: true, id: 'mod_mandinka', label: 'Mandinka (Med)', check: p => share(p, 'West & Central African Atlantic') >= 0.80 },
      { sc: 'sub_saharan_africa', ep: 'medieval', sh: true, id: 'mod_luhya', label: 'Luhya (Med)', check: p => share(p, 'East & Southern African Bantu IA') >= 0.80 },
      { sc: 'sub_saharan_africa', ep: 'medieval', sh: true, id: 'mod_xhosa', label: 'Xhosa (Med)', check: p => share(p, 'West & Central African Atlantic', 'East & Southern African Bantu IA') >= 0.65 && share(p, 'Southern African Forager') >= 0.12 },
      { sc: 'sub_saharan_africa', ep: 'modern', sh: true, id: 'mod_yoruba', label: 'Yoruba (Mod)', check: p => share(p, 'West African') >= 0.75 },
      { sc: 'sub_saharan_africa', ep: 'modern', sh: true, id: 'mod_amhara', label: 'Amhara (Mod)', check: p => share(p, 'East African (Cushitic & Nilotic)') >= 0.85 },

      // ===================== AMERICAS (11 cases across all 5 epochs) =====================
      { sc: 'americas', ep: 'copper_bronze', sh: true, id: 'mod_maya', label: 'Maya (CB)', check: p => share(p, 'Mesoamerican & Caribbean Ancient') >= 0.65 },
      { sc: 'americas', ep: 'copper_bronze', sh: true, id: 'mod_quechua', label: 'Quechua (CB)', check: p => share(p, 'Andean Ancient') >= 0.70 },
      { sc: 'americas', ep: 'copper_bronze', sh: true, id: 'mod_athabaskan', label: 'Athabaskan (CB)', check: p => share(p, 'North American & Arctic Ancient') >= 0.80 },
      { sc: 'americas', ep: 'iron_age', sh: true, id: 'mod_maya', label: 'Maya (IA)', check: p => share(p, 'Mesoamerican & Caribbean Ancient') >= 0.80 },
      { sc: 'americas', ep: 'iron_age', sh: true, id: 'mod_karitiana', label: 'Karitiana (IA)', check: p => share(p, 'Andean Ancient', 'South American Lowland & Cone') >= 0.85 },
      { sc: 'americas', ep: 'migration', sh: true, id: 'mod_maya', label: 'Maya (Mig)', check: p => share(p, 'Mesoamerican & Caribbean Ancient') >= 0.80 },
      { sc: 'americas', ep: 'medieval', sh: true, id: 'mod_maya', label: 'Maya (Med)', check: p => share(p, 'Mesoamerican & Caribbean Ancient') >= 0.80 },
      { sc: 'americas', ep: 'medieval', sh: true, id: 'mod_athabaskan', label: 'Athabaskan (Med)', check: p => share(p, 'North American & Arctic Ancient') >= 0.85 },
      { sc: 'americas', ep: 'modern', sh: true, id: 'mod_maya', label: 'Maya (Mod)', check: p => share(p, 'Mesoamerican') >= 0.65 },
      { sc: 'americas', ep: 'modern', sh: true, id: 'mod_quechua', label: 'Quechua (Mod)', check: p => share(p, 'Andean & South American') >= 0.55 },
      { sc: 'americas', ep: 'modern', sh: true, id: 'mod_karitiana', label: 'Karitiana (Mod)', check: p => share(p, 'Andean & South American') >= 0.85 },
    ];

    assert.ok(benchmarks.length >= 100, `Gate B must cover >= 100 planetary benchmarks, got ${benchmarks.length}`);
    const scopesCovered = new Set(benchmarks.map(b => b.sc));
    const epochsCovered = new Set(benchmarks.map(b => b.ep));
    assert.equal(scopesCovered.size, 7, 'Gate B must cover all 7 world scopes');
    assert.equal(epochsCovered.size, 5, 'Gate B must cover all 4 ancient epochs + modern');

    const failures = [];
    for (const bm of benchmarks) {
      const pieMap = getPies(bm.sc, bm.ep, bm.sh);
      const pie = pieMap.get(bm.id);
      if (!pie) {
        failures.push(`${bm.label} (${bm.sc}/${bm.ep}): missing ${bm.id}`);
        continue;
      }
      if (pie.appliedPins && pie.appliedPins.length > 0) {
        failures.push(`${bm.label}: appliedPins must be empty in unpinned Gate B`);
      }
      if (!bm.check(pie)) {
        const desc = pie.slices.map(s => `${s.key}:${(s.share * 100).toFixed(1)}%`).join(', ');
        failures.push(`${bm.label} [${bm.sc}/${bm.ep}]: d=${pie.distance.toFixed(4)} | ${desc}`);
      }
    }
    assert.deepEqual(failures, [], `Gate B planetary literature failures (${failures.length}/${benchmarks.length}):\n${failures.join('\n')}`);

    // Unpinned subgroup-granularity checks (verifying objective-regret parsimony never evicts dominant proximal sources)
    const euSh = loadedShards.europe;
    const euSubUnpinned = g25.computeMapAncestryPies('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      knownGroupPinning: false,
      extraAncient: euSh.ancientCohorts,
      extraModern: euSh.modernPopulations,
    });
    const subById = new Map(euSubUnpinned.map(p => [p.id, p]));
    const germSub = subById.get('mod_german');
    const bySub = subById.get('mod_de_by');
    const bwSub = subById.get('mod_de_bw');
    const nrwSub = subById.get('mod_de_nrw');
    const engSub = subById.get('mod_english');
    assert.ok(germSub && share(germSub, 'East Germanic', 'West Germanic (North Sea)', 'West Germanic (Elbe)', 'West Germanic (Weser-Rhine)') >= 0.70);
    assert.ok(bySub && share(bySub, 'East Germanic', 'West Germanic (Elbe)', 'West Germanic (Weser-Rhine)') >= 0.50);
    assert.ok(bwSub && share(bwSub, 'East Germanic', 'West Germanic (Elbe)', 'West Germanic (Weser-Rhine)') >= 0.60 && share(bwSub, 'Northern Gallic & Gallo-Roman') >= 0.10);
    assert.ok(nrwSub && share(nrwSub, 'West Germanic (Elbe)', 'West Germanic (North Sea)', 'West Germanic (Weser-Rhine)') >= 0.70);
    assert.ok(engSub && share(engSub, 'West Germanic (Weser-Rhine)', 'West Germanic (North Sea)', 'Brythonic (Britain & Wales)', 'Northern Gallic & Gallo-Roman') >= 0.90);

    // Unpinned world-map biogeographic barrier checks (zero false Western Hemisphere masking on Polynesia, Greenland Norse, Tonga Lapita, or canonical Athabaskan)
    const worldMod = g25.computeMapAncestryPies('modern', 'modern', 'world', {
      granularity: 'parent',
      worldScope: 'global',
      knownGroupPinning: false,
      extraModern: [...euSh.modernPopulations, ...loadedShards.southeast_asia.modernPopulations],
    });
    const wmById = new Map(worldMod.map(p => [p.id, p]));
    assert.ok(share(wmById.get('mod_samoan'), 'Oceanian & Papuan', 'Austronesian & Island SEA') >= 0.90, 'World mod_samoan must stay Oceanian/Austronesian, never Mesoamerican');
    assert.ok(share(wmById.get('mod_athabaskan'), 'North American & Arctic') >= 0.90, 'World mod_athabaskan must match canonical North American & Arctic');

    const worldMed = g25.computeMapAncestryPies('medieval', 'medieval', 'world', {
      granularity: 'parent',
      worldScope: 'global',
      knownGroupPinning: false,
      extraAncient: [...euSh.ancientCohorts, ...loadedShards.southeast_asia.ancientCohorts],
    });
    const wMedById = new Map(worldMed.map(p => [p.id, p]));
    assert.ok(share(wMedById.get('med_vik_gl_eastern'), 'Viking / Norse', 'Medieval Insular') >= 0.90, 'World med_vik_gl_eastern must stay Viking/Insular, never Native American');

    const worldIa = g25.computeMapAncestryPies('iron_age', 'iron_age', 'world', {
      granularity: 'parent',
      worldScope: 'global',
      knownGroupPinning: false,
      extraAncient: [...loadedShards.southeast_asia.ancientCohorts],
    });
    const wIaById = new Map(worldIa.map(p => [p.id, p]));
    const lapita = wIaById.get('sea_ia_to_lapita');
    assert.ok(
      lapita &&
        share(lapita, 'Taiwan & Southern Coastal IA', 'Oceanian & Lapita Ancient', 'Island SEA & Taiwan Ancient', 'Mainland SEA Ancient') >= 0.90 &&
        share(lapita, 'North American & Arctic Ancient', 'Mesoamerican & Caribbean Ancient', 'Andean Ancient', 'South American Lowland & Cone') === 0,
      'World sea_ia_to_lapita must stay Austronesian/Oceanian/SEA with 0% Native American',
    );
  });
});
