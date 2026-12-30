import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

const datasets = await importDist('datasets.js');
const solver = await importDist('solver.js');
const advancedMaps = await importDist('advancedMaps.js');
const territories = await importDist('territories.js');
const pinning = await importDist('knownGroupPinning.js');
const altEras = await importDist('alternativeModernEras.js');
const worldScopes = await importDist('worldScopes.js');
const worldGeo = await importDist('worldGeo.js');
const extendedCorpus = await importDist('extendedCorpus.js');
const shardEuropeModern = await importDist('shardEuropeModern.js');
const kriging = await importDist('kriging.js');
const haplogroups = await importDist('haplogroups.js');
const traitMaps = await importDist('traitMaps.js');
const migration = await importDist('migration.js');
const epochDensity = await importDist('epochDensity.js');
const g25Index = await importDist('index.js');
const corpusShards = await importDist('corpusShards.js');

const ALL_SCOPES = [
  'europe',
  'global',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];
const REGIONAL_SCOPES = ALL_SCOPES.filter(s => s !== 'global');
const ANCIENT_EPOCHS = ['copper_bronze', 'iron_age', 'migration', 'medieval'];
const GRANULARITIES = ['parent', 'subgroup'];
const MODERN_ERAS = ['indigenous', 'modern_1900', 'modern_2026'];

const SCOPE_TO_REGION = {
  europe: 'europe',
  global: 'world',
  mena: 'mena',
  south_asia: 'south_asia',
  east_asia: 'east_asia',
  southeast_asia: 'southeast_asia',
  sub_saharan_africa: 'sub_saharan_africa',
  americas: 'americas',
};

const POPULATIONS_BY_ERA = {
  indigenous: datasets.MODERN_POPULATIONS,
  modern_1900: altEras.buildAlternativeModernPopulations('modern_1900', datasets.MODERN_POPULATIONS),
  modern_2026: altEras.buildAlternativeModernPopulations('modern_2026', datasets.MODERN_POPULATIONS),
};

const PRESET_BY_ID = new Map(datasets.G25_MODEL_PRESETS.map(p => [p.id, p]));

/** Authoritative epoch-pure group sets across all 7 regional presets for each ancient epoch and granularity. */
function buildAllowedEpochGroupSets() {
  const allowed = {};
  for (const epoch of ANCIENT_EPOCHS) {
    allowed[epoch] = { parent: new Set(), subgroup: new Set() };
    const regionalPresetIds = new Set();
    for (const scope of REGIONAL_SCOPES) {
      const presetId = worldScopes.epochToPresetIdForScope(epoch, scope);
      regionalPresetIds.add(presetId);
      const preset = PRESET_BY_ID.get(presetId);
      if (preset) {
        for (const g of preset.parentOrder) allowed[epoch].parent.add(g);
        for (const g of preset.subgroupOrder) allowed[epoch].subgroup.add(g);
      }
    }
    for (const c of extendedCorpus.ALL_ANCIENT_COHORTS) {
      if (!solver.cohortMatchesEpoch(c, epoch)) continue;
      if (c.models.some(m => regionalPresetIds.has(m))) {
        allowed[epoch].parent.add(c.parentGroup);
        allowed[epoch].subgroup.add(c.subgroup);
      }
    }
  }
  return allowed;
}

const ALLOWED_EPOCH_GROUPS = buildAllowedEpochGroupSets();

function assertFiniteFloatArray(arr, label) {
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), `${label}[${i}] is non-finite (${arr[i]})`);
  }
}

describe('m20-9: Permanent Every-Map Matrix Audit (8 scopes x 4 ancient epochs x 2 granularities x 3 modern eras)', () => {
  it('enforces zero cross-epoch group leakage and zero purity-rejected (models: []) admission in Global centroids', () => {
    // Synthetic purity-rejected outlier (models: []) must NEVER enter Global centroids
    const syntheticOutlier = {
      ...datasets.ANCIENT_COHORTS[0],
      id: 'x_synthetic_purity_rejected_outlier',
      rawKey: 'Synthetic_Purity_Rejected_Outlier',
      display: 'Synthetic Purity Rejected Outlier',
      parentGroup: 'Synthetic Purity Rejected Parent',
      subgroup: 'Synthetic Purity Rejected Subgroup',
      epoch: 'iron_age',
      models: [],
    };
    const extraWithOutlier = [...extendedCorpus.EXTENDED_ANCIENT_COHORTS, syntheticOutlier];

    for (const epoch of ANCIENT_EPOCHS) {
      for (const granularity of GRANULARITIES) {
        const centroids = solver.buildGroupCentroids(epoch, granularity, {
          worldScope: 'global',
          extraAncient: extraWithOutlier,
        });
        assert.ok(centroids.length >= 8, `global ${epoch} ${granularity} expected >= 8 centroids, got ${centroids.length}`);

        const allowedSet = ALLOWED_EPOCH_GROUPS[epoch][granularity];
        const names = centroids.map(c => c.group);

        // Zero purity-rejected outliers admitted
        assert.equal(
          names.includes('Synthetic Purity Rejected Parent'),
          false,
          `global ${epoch} ${granularity} admitted synthetic models:[] outlier parent`,
        );
        assert.equal(
          names.includes('Synthetic Purity Rejected Subgroup'),
          false,
          `global ${epoch} ${granularity} admitted synthetic models:[] outlier subgroup`,
        );
        // Specifically guard against real extended models:[] stale legacy names on Iron Age
        if (epoch === 'iron_age') {
          assert.equal(names.includes('Celtic'), false, 'global iron_age parent admitted purity-rejected legacy Celtic');
          assert.equal(
            names.includes('Insular Celtic (Brittonic)'),
            false,
            'global iron_age subgroup admitted purity-rejected legacy Insular Celtic (Brittonic)',
          );
        }

        // Every emitted centroid group must belong strictly to this epoch's regional presets
        for (const group of names) {
          assert.ok(
            allowedSet.has(group),
            `cross-epoch or unapproved group "${group}" leaked into global ${epoch} ${granularity} centroids`,
          );
        }

        // listEpochGroups must also exclude purity-rejected models:[] cohorts across global and europe scopes
        for (const sc of ['global', 'europe']) {
          const catalog = solver.listEpochGroups(
            epoch,
            granularity,
            [...datasets.ANCIENT_COHORTS, ...extraWithOutlier],
            datasets.MODERN_POPULATIONS,
            sc,
          );
          const catalogNames = catalog.map(e => e.group);
          assert.equal(catalogNames.includes('Synthetic Purity Rejected Parent'), false);
          assert.equal(catalogNames.includes('Synthetic Purity Rejected Subgroup'), false);
          if (epoch === 'iron_age') {
            assert.equal(catalogNames.includes('Celtic'), false, `${sc} listEpochGroups leaked legacy Celtic`);
            assert.equal(
              catalogNames.includes('Insular Celtic (Brittonic)'),
              false,
              `${sc} listEpochGroups leaked legacy Insular Celtic (Brittonic)`,
            );
          }
        }
      }
    }

    // Global buildGroupCentroids with addedGroups must NEVER admit models:[] purity-rejected cohorts
    const baseBaltic = solver
      .buildGroupCentroids('migration', 'parent', {
        worldScope: 'global',
        extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      })
      .find(c => c.group === 'Baltic');
    const addedBaltic = solver
      .buildGroupCentroids('migration', 'parent', {
        worldScope: 'global',
        extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
        addedGroups: ['Baltic'],
      })
      .find(c => c.group === 'Baltic');
    assert.ok(baseBaltic && addedBaltic);
    let balticDiffSq = 0;
    for (let k = 0; k < 25; k++) {
      const d = baseBaltic.coords[k] - addedBaltic.coords[k];
      balticDiffSq += d * d;
    }
    assert.ok(Math.sqrt(balticDiffSq) < 1e-12, `addedGroups shifted Global Migration Baltic by ${Math.sqrt(balticDiffSq)}`);

    // Cross-epoch addedGroups must reject models:[], respect parent exclusions, and deduplicate duplicate cohort IDs
    const dupCohort = datasets.ANCIENT_COHORTS.find(c => c.epoch === 'medieval' && c.parentGroup === 'Viking / Norse');
    assert.ok(dupCohort);
    const crossExcluded = solver.buildGroupCentroids('migration', 'subgroup', {
      worldScope: 'global',
      excludedGroups: ['Viking / Norse'],
      addedGroups: [dupCohort.subgroup],
      extraAncient: [dupCohort],
    });
    assert.equal(
      crossExcluded.some(c => c.group === dupCohort.subgroup),
      false,
      'cross-epoch addedGroups bypassed parent excludedGroups',
    );
    const crossSingle = solver
      .buildGroupCentroids('migration', 'subgroup', {
        worldScope: 'global',
        addedGroups: [dupCohort.subgroup],
      })
      .find(c => c.group === dupCohort.subgroup);
    const crossDup = solver
      .buildGroupCentroids('migration', 'subgroup', {
        worldScope: 'global',
        addedGroups: [dupCohort.subgroup],
        extraAncient: [dupCohort, syntheticOutlier],
      })
      .find(c => c.group === dupCohort.subgroup);
    assert.ok(crossSingle && crossDup);
    assert.deepEqual(crossDup.coords, crossSingle.coords, 'cross-epoch addedGroups failed to deduplicate cohort IDs');

    // computeMapAncestryPies('modern', 'iron_age', 'world') without worldScope infers 'global' (not Europe-only)
    const worldPiesDefault = solver.computeMapAncestryPies('modern', 'iron_age', 'world');
    const worldGroups = new Set();
    for (const pt of worldPiesDefault) {
      for (const s of pt.slices) worldGroups.add(s.key);
    }
    assert.ok(
      worldGroups.size >= 25,
      `computeMapAncestryPies('modern', 'iron_age', 'world') without worldScope emitted only ${worldGroups.size} groups`,
    );
  });

  it('lets Slavic and Baltic shares in eastern Germans come from the coordinates instead of forced floors', () => {
    const centroids = solver.buildGroupCentroids('migration', 'subgroup', { worldScope: 'europe' });
    const order = centroids.map(c => c.group);
    for (const id of ['mod_de_mv', 'mod_de_bb', 'mod_de_sn']) {
      const pop = datasets.MODERN_POPULATIONS.find(m => m.id === id);
      const pins = pinning.resolveKnownGroupPins({ ...pop, targetEpoch: 'modern' }, 'migration', 'subgroup', order);
      assert.equal(pins.ruleId, 'region:east_german_elbe_slavic');
      assert.deepEqual(Object.keys(pins.lowerBounds).filter(k => /Slavic|Baltic/.test(k)), [], id);
      const on = solver.fitAdmixture(centroids, pop.coords, id, 0, order, { groupLowerBounds: pins.lowerBounds });
      const off = solver.fitAdmixture(centroids, pop.coords, id, 0, order);
      assert.ok(on.distance <= off.distance + 0.001, `${id} pins cost too much fit: ${on.distance} vs ${off.distance}`);
      const gaelic = on.shares.find(s => s.group.startsWith('Gaelic'))?.share ?? 0;
      assert.ok(gaelic < 0.02, `${id} invented ${(gaelic * 100).toFixed(1)}% Gaelic & Pictish`);
    }
    const prussia = pinning.resolveKnownGroupPins(
      { id: 'x_east_prussia', display: 'East Prussia', subgroup: 'East-Contact Germanic (Elbe-Oder)' },
      'migration',
      'subgroup',
      order,
    );
    assert.equal(prussia.ruleId, 'region:prussian_baltic_german');
    assert.ok(prussia.lowerBounds['Baltic Iron Age'] > 0);
    assert.deepEqual(Object.keys(prussia.lowerBounds).filter(k => /Slavic/.test(k)), []);
  });

  it('never pins Alpine Roman on Swabian or Swiss Germans and never offers them the Gothic proxy', () => {
    const cat = pinning.getKnownGroupPinCatalog();
    for (const rule of ['elbe_alpine_germanic', 'swiss_german']) {
      for (const block of Object.values(cat.regionalPins[rule])) {
        for (const pin of Object.values(block).flat()) assert.notEqual(pin.group, 'Alpine Roman');
      }
    }
    const swiss = { id: 'mod_ch_de', display: 'Swiss (German)', macroGroup: 'Germanic', targetEpoch: 'modern' };
    assert.deepEqual(pinning.getExcludedSourceGroups(swiss, 'migration', 'subgroup'), ['East Germanic']);
    assert.deepEqual(pinning.getExcludedSourceGroups(swiss, 'migration', 'parent'), []);
    assert.deepEqual(pinning.getExcludedSourceGroups(swiss, 'medieval', 'subgroup'), []);
    const swede = { id: 'mod_swedish', display: 'Swedish', macroGroup: 'Germanic', targetEpoch: 'modern' };
    assert.deepEqual(pinning.getExcludedSourceGroups(swede, 'migration', 'subgroup'), []);
    const pies = solver.computeMapAncestryPies('modern', 'iron_age', 'europe', {
      granularity: 'subgroup',
      worldScope: 'europe',
      includePeriphery: true,
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const targets = [...datasets.MODERN_POPULATIONS, ...extendedCorpus.EXTENDED_MODERN_POPULATIONS].filter(
      p => p.id === 'mod_ch_de' || (p.macroGroup === 'Germanic' && /^(?:Germany|Austria)$/.test(p.country)),
    );
    assert.ok(targets.length >= 20, `only ${targets.length} German and Austrian targets`);
    assert.ok(targets.some(p => p.id === 'mod_de_sh') && targets.some(p => p.id === 'mod_de_nrw'));
    for (const { id } of targets) {
      const pie = pies.find(p => p.id === id);
      if (pie) assert.equal(pie.slices.find(s => s.key === 'East Germanic')?.share ?? 0, 0, id);
    }
    assert.throws(() => {
      cat.regionalPins.swiss_german.migration.subgroup[0].minShare = 0.9;
    }, TypeError);
  });

  it('attaches pin citations only from the verified registry and fails closed on unknown ones', () => {
    const dois = new Set(Object.values(g25Index.G25_CITATIONS).map(c => c.doi));
    const titles = new Map(Object.values(g25Index.G25_CITATIONS).map(c => [c.doi, c.title.replace(/siberia/gi, 'north Asia')]));
    const cat = pinning.getKnownGroupPinCatalog();
    for (const [label, table] of Object.entries(cat)) {
      for (const [rule, spec] of Object.entries(table)) {
        for (const pin of Object.values(spec).flatMap(b => Object.values(b).flat())) {
          assert.equal(pin.citation === undefined, pin.doi === undefined, `${label}:${rule}`);
          if (pin.doi) assert.ok(dois.has(pin.doi), `${rule} cites unregistered ${pin.doi}`);
          // "Siberia" contains "iberia", which once gave Siberian sources papers about Spain.
          if (/siberia|baikal/i.test(pin.group)) assert.doesNotMatch(titles.get(pin.doi) ?? '', /iberia(?!n ancestry)|Spain|Portugal/i, `${rule}: ${pin.group}`);
        }
      }
    }
    for (const [rule, spec] of Object.entries(cat.regionalPins)) {
      assert.ok(Object.values(spec).some(b => Object.values(b).flat().some(p => p.doi)), `${rule} has no cited pin`);
    }
    const danish = pinning.resolveKnownGroupPins(
      { id: 'mod_danish', display: 'Danish', macroGroup: 'Germanic', targetEpoch: 'modern' },
      'medieval',
      'subgroup',
      ['Medieval Danish'],
    );
    assert.equal(danish.appliedPins[0].doi, '10.1038/s41586-020-2688-8');
    assert.match(danish.appliedPins[0].citation, /^Margaryan et al\. 2020/);
    const pack = body => deflateRawSync(Buffer.from(JSON.stringify(body))).toString('base64');
    const spec = idx => ({
      r: ['why'],
      c: ['margaryan2020'],
      reg: { x: { migration: { p: [['Germanic', 0.4, 0, idx]] } } },
      mod: {},
      anc: {},
    });
    assert.ok(pinning.decodeKnownGroupPinningPayload(pack(spec(0))).regionalPins.x.migration.parent[0].doi);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack(spec(7))), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack(spec('map'))), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack(spec('constructor'))), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack({ ...spec(0), reg: { x: { migration: { p: [['Germanic', 0.4, 'map']] } } } })), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack({ ...spec(0), reg: { x: { migration: { p: [['Germanic', 0.4, 99]] } } } })), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack({ ...spec(0), r: [null] })), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack({ ...spec(0), c: 'bad' })), RangeError);
    assert.throws(() => pinning.decodeKnownGroupPinningPayload(pack({ ...spec(0), c: ['not_a_paper'] })), RangeError);
  });

  it('enforces zero dead/stale availSet pinning targets in src/knownGroupPinning.ts across all epochs and granularities', () => {
    const epAll = {
      copper_bronze: { parent: new Set(), subgroup: new Set() },
      iron_age: { parent: new Set(), subgroup: new Set() },
      migration: { parent: new Set(), subgroup: new Set() },
      medieval: { parent: new Set(), subgroup: new Set() },
    };
    const epCore = {
      copper_bronze: { parent: new Set(), subgroup: new Set() },
      iron_age: { parent: new Set(), subgroup: new Set() },
      migration: { parent: new Set(), subgroup: new Set() },
      medieval: { parent: new Set(), subgroup: new Set() },
    };
    for (const c of datasets.ANCIENT_COHORTS) {
      for (const ep of ANCIENT_EPOCHS) {
        if (solver.cohortMatchesEpoch(c, ep)) {
          epCore[ep].parent.add(c.parentGroup);
          epCore[ep].subgroup.add(c.subgroup);
        }
      }
    }
    for (const c of extendedCorpus.ALL_ANCIENT_COHORTS) {
      if (c.models.length === 0) continue;
      for (const ep of ANCIENT_EPOCHS) {
        if (solver.cohortMatchesEpoch(c, ep)) {
          epAll[ep].parent.add(c.parentGroup);
          epAll[ep].subgroup.add(c.subgroup);
        }
      }
    }

    const pinCatalog = pinning.getKnownGroupPinCatalog();
    let checkedPins = 0;
    const deadPins = [];
    const auditPinTable = (tableLabel, tableObj) => {
      for (const [entryKey, epochMap] of Object.entries(tableObj)) {
        for (const [ep, spec] of Object.entries(epochMap)) {
          if (!spec || !Object.hasOwn(epAll, ep)) continue;
          for (const field of ['parent', 'subgroup', 'fallbackParent', 'fallbackSubgroup']) {
            const pins = spec[field];
            if (!Array.isArray(pins)) continue;
            const gran = field === 'subgroup' || field === 'fallbackSubgroup' ? 'subgroup' : 'parent';
            for (const pin of pins) {
              checkedPins++;
              if (!epAll[ep][gran].has(pin.group)) {
                deadPins.push(`${tableLabel}:${entryKey} [${ep}.${field}]: "${pin.group}"`);
              }
            }
          }
        }
      }
    };
    auditPinTable('regional', pinCatalog.regionalPins);
    auditPinTable('modernSubgroup', pinCatalog.modernSubgroupPins);
    auditPinTable('ancientGroup', pinCatalog.ancientGroupPins);

    assert.ok(checkedPins >= 900, `expected >= 900 decoded KnownGroupPin entries audited, got ${checkedPins}`);
    assert.deepEqual(deadPins, [], `Found dead/stale availSet pinning targets:\n${deadPins.join('\n')}`);

    // Finding 2 regression checks:
    // 1. isCeltic accepts modern macroGroup 'Celtic & Insular'
    const welshMig = pinning.resolveKnownGroupPins(
      { id: 'mod_welsh', display: 'Welsh', macroGroup: 'Celtic & Insular', subgroup: 'Brittonic (Welsh, Cornish & Breton)' },
      'migration',
      'subgroup',
      [...epCore.migration.subgroup],
    );
    assert.equal(welshMig.ruleId, 'region:welsh_cornish_breton');
    assert.ok(welshMig.lowerBounds['Brythonic (Britain & Wales)'] >= 0.5);

    // 2. Welsh/Breton and Scottish abstain cleanly when their direct Medieval subgroup is excluded (never fall back to Medieval Irish)
    const medWithoutWelsh = [...epCore.medieval.subgroup].filter(g => g !== 'Medieval Welsh & Breton');
    const welshMedExcluded = pinning.resolveKnownGroupPins(
      { id: 'mod_welsh', display: 'Welsh', macroGroup: 'Celtic & Insular', subgroup: 'Brittonic (Welsh, Cornish & Breton)' },
      'medieval',
      'subgroup',
      medWithoutWelsh,
    );
    assert.equal(welshMedExcluded.lowerBounds['Medieval Irish'], undefined, 'Welsh must never pin to Medieval Irish');
    assert.equal(welshMedExcluded.appliedPins.length, 0);

    const medWithoutScot = [...epCore.medieval.subgroup].filter(g => g !== 'Medieval Scottish & Pictish');
    const scotMedExcluded = pinning.resolveKnownGroupPins(
      { id: 'mod_scottish', display: 'Scottish', macroGroup: 'Celtic & Insular', subgroup: 'Gaelic (Irish & Scottish)' },
      'medieval',
      'subgroup',
      medWithoutScot,
    );
    assert.equal(scotMedExcluded.lowerBounds['Medieval Irish'], undefined, 'Scottish must never pin to Medieval Irish');
    assert.equal(scotMedExcluded.appliedPins.length, 0);

    // 3. Americas Post-1492 Admixed on migration subgroup resolves Southern & Atlantic Hispano-Roman (not stale Iberian)
    const amerAdmixed = pinning.resolveKnownGroupPins(
      { id: 'test_latam', display: 'Puerto Rican', macroGroup: 'Americas Post-1492 Admixed', subgroup: 'Americas Post-1492 Admixed' },
      'migration',
      'subgroup',
      [...epCore.migration.subgroup],
    );
    assert.ok(
      amerAdmixed.lowerBounds['Southern & Atlantic Hispano-Roman (Baetica / Lusitania)'] > 0,
      'Americas Post-1492 Admixed must pin Southern & Atlantic Hispano-Roman on migration subgroup',
    );
    assert.equal(amerAdmixed.lowerBounds.Iberian, undefined);

    // 4. Kra-Dai & Hmong-Mien and Tibeto-Burman (Mainland SEA) resolve cleanly on core-only SEA medieval panels
    for (const seaSub of ['Kra-Dai & Hmong-Mien', 'Tibeto-Burman (Mainland SEA)']) {
      for (const gran of GRANULARITIES) {
        const seaPin = pinning.resolveKnownGroupPins(
          { id: 'test_sea', display: seaSub, macroGroup: 'Mainland Southeast Asian', subgroup: seaSub },
          'medieval',
          gran,
          [...epCore.medieval[gran]],
        );
        assert.ok(
          seaPin.appliedPins.length >= 1,
          `${seaSub} on core-only medieval ${gran} must resolve via SEA fallback`,
        );
      }
    }
    // Verify mod_pt_* prefix ID matching resolves region:iberian_south_atlantic without display fallback
    const migEuSubGroups = new Set(
      solver.listEpochGroups('migration', 'subgroup', datasets.ANCIENT_COHORTS, datasets.MODERN_POPULATIONS, 'europe').map(g => g.group),
    );
    const ptPin = pinning.resolveKnownGroupPins(
      { id: 'mod_pt_alg', display: 'Sample', macroGroup: 'Romance', subgroup: 'Ibero-Romance' },
      'migration',
      'subgroup',
      migEuSubGroups,
    );
    assert.equal(ptPin.ruleId, 'region:iberian_south_atlantic');
  });

  it('enforces authentic regional geocoding for French Alsace, English Cornwall, and European modern centroids plus MENA 1900 Anatolia retention', () => {
    const euModern = shardEuropeModern.SHARD_MODERN_POPULATIONS;

    // All French_Alsace cohorts sit in Alsace with folded individual count >= 38
    const allAlsace = euModern.filter(p => /^french_alsace/i.test(p.rawKey));
    assert.ok(allAlsace.length >= 1, `expected >= 1 folded French_Alsace cohort, got ${allAlsace.length}`);
    const alsaceIndivs = allAlsace.reduce((acc, r) => acc + (r.n ?? 1), 0);
    assert.ok(alsaceIndivs >= 38, `expected >= 38 French_Alsace individuals, got ${alsaceIndivs}`);
    for (const row of allAlsace) {
      assert.ok(
        row.lat >= 47.4 && row.lat <= 49.2 && row.lon >= 6.8 && row.lon <= 8.3,
        `French_Alsace ${row.id} (${row.rawKey}) misplaced at (${row.lat}, ${row.lon})`,
      );
    }

    // All English_Cornwall cohorts sit in Cornwall with folded individual count >= 13
    const allCornwall = euModern.filter(p => /^english_cornwall/i.test(p.rawKey));
    assert.ok(allCornwall.length >= 1, `expected >= 1 folded English_Cornwall cohort, got ${allCornwall.length}`);
    const cornwallIndivs = allCornwall.reduce((acc, r) => acc + (r.n ?? 1), 0);
    assert.ok(cornwallIndivs >= 13, `expected >= 13 English_Cornwall individuals, got ${cornwallIndivs}`);
    for (const row of allCornwall) {
      assert.ok(
        row.lon <= -4.0 && row.lat >= 49.9 && row.lat <= 50.9,
        `English_Cornwall ${row.id} (${row.rawKey}) misplaced at (${row.lat}, ${row.lon})`,
      );
    }

    // Verify other audited regional-label-at-centroid collisions are resolved
    for (const row of euModern) {
      if (/^french_brittany/i.test(row.rawKey)) {
        assert.ok(row.lon < 0 && row.lat >= 47.0, `French_Brittany ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^french_corsica/i.test(row.rawKey)) {
        assert.ok(row.lat <= 43.2 && row.lon >= 8.3, `French_Corsica ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^italian_campania/i.test(row.rawKey)) {
        assert.ok(row.lat <= 42.0, `Italian_Campania ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^italian_tuscany/i.test(row.rawKey)) {
        assert.ok(row.lat >= 42.3 && row.lat <= 44.5, `Italian_Tuscany ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^russian_smolensk/i.test(row.rawKey)) {
        assert.ok(row.lat <= 56.0, `Russian_Smolensk ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^ukrainian_zakarpattia/i.test(row.rawKey)) {
        assert.ok(row.lon <= 25.0, `Ukrainian_Zakarpattia ${row.id} at (${row.lat}, ${row.lon})`);
      }
      if (/^spanish_canar/i.test(row.rawKey)) {
        assert.ok(row.lat <= 30.0 && row.lon <= -13.0, `Spanish_Canarias ${row.id} at (${row.lat}, ${row.lon})`);
      }
    }

    // MENA modern_1900 retains Western Anatolia (Smyrna) & Pontus (Trabzon) while still plotting inside Europe bounds
    const pop1900 = POPULATIONS_BY_ERA.modern_1900;
    const mena1900 = worldScopes.filterModernByScope(pop1900, 'mena');
    const smyrna = mena1900.find(p => p.id === 'm1900_eu_smyrna_ionia');
    const pontus = mena1900.find(p => p.id === 'm1900_eu_pontus_trabzon');
    assert.ok(smyrna, 'MENA modern_1900 must retain m1900_eu_smyrna_ionia (Western Anatolia)');
    assert.ok(pontus, 'MENA modern_1900 must retain m1900_eu_pontus_trabzon (Pontus)');
    assert.equal(smyrna.worldScope, 'mena');
    assert.equal(pontus.worldScope, 'mena');

    const euBounds = worldGeo.MAP_REGION_BOUNDS.europe;
    for (const comp of [smyrna, pontus]) {
      assert.ok(
        comp.lat >= euBounds.minLat &&
          comp.lat <= euBounds.maxLat &&
          comp.lon >= euBounds.minLon &&
          comp.lon <= euBounds.maxLon,
        `${comp.id} must still sit inside MAP_REGION_BOUNDS.europe`,
      );
    }
    const eu1900Pies = solver.computeMapAncestryPies(
      'modern',
      'migration',
      'europe',
      { worldScope: 'europe' },
      datasets.ANCIENT_COHORTS,
      pop1900,
    );
    assert.ok(
      eu1900Pies.some(p => p.id === 'm1900_eu_smyrna_ionia'),
      'Europe modern_1900 ancestry pies must still plot m1900_eu_smyrna_ionia inside Europe bounds',
    );
    assert.ok(
      eu1900Pies.some(p => p.id === 'm1900_eu_pontus_trabzon'),
      'Europe modern_1900 ancestry pies must still plot m1900_eu_pontus_trabzon inside Europe bounds',
    );

    // Trieste/Istria 1900 cites Austro-Hungarian 1900 census and unused it_1901 is removed
    const trieste = pop1900.find(p => p.id === 'm1900_eu_istria_trieste');
    assert.ok(trieste && trieste.primarySourceName.includes('Austro-Hungarian'));
    assert.equal(Object.hasOwn(altEras.PRIMARY_STATISTICAL_SOURCES, 'it_1901'), false);
    assert.equal(altEras.ALTERNATIVE_MODERN_ERA_COUNTS.primarySources, 77);
  });

  it('audits Hybrid Territories across all 8 scopes x 4 ancient epochs x 2 granularities x 3 modern eras (192 cells) with zero cross-epoch leakage, zero NaN, and zero empty land cells', () => {
    const gridSize = { cols: 20, rows: 14 };
    let cellsChecked = 0;

    for (const scope of ALL_SCOPES) {
      const region = SCOPE_TO_REGION[scope];
      for (const epoch of ANCIENT_EPOCHS) {
        for (const granularity of GRANULARITIES) {
          const allowedSet = ALLOWED_EPOCH_GROUPS[epoch][granularity];
          for (const era of MODERN_ERAS) {
            const res = advancedMaps.computeHybridTerritoryMap('modern', epoch, region, {
              granularity,
              worldScope: scope,
              populations: POPULATIONS_BY_ERA[era],
              gridSize,
            });
            cellsChecked++;

            assert.ok(
              res.groups.length >= 1,
              `Hybrid ${scope}/${epoch}/${granularity}/${era} emitted 0 groups`,
            );
            assertFiniteFloatArray(res.primaryShare, `Hybrid ${scope}/${epoch}/${granularity}/${era} primaryShare`);
            assertFiniteFloatArray(res.secondaryShare, `Hybrid ${scope}/${epoch}/${granularity}/${era} secondaryShare`);
            for (let gIdx = 0; gIdx < res.channelGrids.length; gIdx++) {
              assertFiniteFloatArray(
                res.channelGrids[gIdx],
                `Hybrid ${scope}/${epoch}/${granularity}/${era} channelGrids[${gIdx}]`,
              );
            }

            // Zero cross-epoch group names
            for (const gKey of res.groupKeys) {
              assert.ok(
                allowedSet.has(gKey),
                `Hybrid ${scope}/${epoch}/${granularity}/${era} leaked cross-epoch group "${gKey}"`,
              );
            }

            // Zero empty land cells
            let landTotal = 0;
            let emptyLand = 0;
            for (let i = 0; i < res.landMask.length; i++) {
              if (res.landMask[i] === 1) {
                landTotal++;
                if (res.primaryIdx[i] < 0) emptyLand++;
              }
            }
            assert.ok(landTotal > 0, `Hybrid ${scope}/${epoch}/${granularity}/${era} had 0 land cells`);
            assert.equal(
              emptyLand,
              0,
              `Hybrid ${scope}/${epoch}/${granularity}/${era} left ${emptyLand}/${landTotal} empty land cells`,
            );
          }
        }
      }
    }

    assert.equal(cellsChecked, 192, `expected 8 x 4 x 2 x 3 = 192 Hybrid Territory cells, checked ${cellsChecked}`);

    // Also verify Global Hybrid Territories with full extended ancient shards loaded across all 4 ancient epochs x 2 granularities
    for (const epoch of ANCIENT_EPOCHS) {
      for (const granularity of GRANULARITIES) {
        const allowedSet = ALLOWED_EPOCH_GROUPS[epoch][granularity];
        const res = advancedMaps.computeHybridTerritoryMap('modern', epoch, 'world', {
          granularity,
          worldScope: 'global',
          populations: datasets.MODERN_POPULATIONS,
          extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
          gridSize,
        });
        assert.ok(res.groups.length >= 4);
        for (const gKey of res.groupKeys) {
          assert.ok(
            allowedSet.has(gKey),
            `Global extended Hybrid ${epoch}/${granularity} leaked cross-epoch or purity-rejected group "${gKey}"`,
          );
        }
        for (let i = 0; i < res.landMask.length; i++) {
          if (res.landMask[i] === 1) {
            assert.ok(res.primaryIdx[i] >= 0, `Global extended Hybrid ${epoch}/${granularity} empty land cell ${i}`);
            assert.ok(Number.isFinite(res.primaryShare[i]));
          }
        }
      }
    }
  });

  it('audits People Group Territories and Predominant Y-DNA across all 8 scopes, all epochs, both granularities, and all 3 modern eras with zero NaN and valid land coverage', () => {
    const gridSize = { cols: 20, rows: 14 };
    const EXTENDED_BY_EPOCH = Object.fromEntries(
      ANCIENT_EPOCHS.map(ep => [
        ep,
        [
          ...extendedCorpus.EXTENDED_ANCIENT_COHORTS.filter(c => solver.cohortMatchesEpoch(c, ep)),
          {
            ...datasets.ANCIENT_COHORTS[0],
            id: `x_synthetic_terr_outlier_${ep}`,
            parentGroup: 'Synthetic Territory Outlier Parent',
            subgroup: 'Synthetic Territory Outlier Subgroup',
            epoch: ep,
            models: [],
          },
        ],
      ]),
    );

    // People Group Territories: 8 scopes x 4 ancient epochs x 2 granularities + 8 scopes x 3 modern eras x 2 granularities
    const PREHISTORIC_CB_EXTRAS = new Set(['Funnelbeaker (TRB)', 'Globular Amphora']);
    for (const scope of ALL_SCOPES) {
      const region = SCOPE_TO_REGION[scope];
      for (const granularity of GRANULARITIES) {
        for (const epoch of ANCIENT_EPOCHS) {
          const terr = territories.computePeopleGroupTerritories(epoch, granularity, region, {
            worldScope: scope,
            gridSize,
            extraAncient: EXTENDED_BY_EPOCH[epoch],
          });
          assert.ok(terr.groups.length >= 1, `Territories ${scope}/${epoch}/${granularity} emitted 0 groups`);
          const allowedTerr = ALLOWED_EPOCH_GROUPS[epoch][granularity];
          for (const grp of terr.groups) {
            const ok =
              allowedTerr.has(grp.key) || (epoch === 'copper_bronze' && PREHISTORIC_CB_EXTRAS.has(grp.key));
            assert.ok(
              ok,
              `Territories ${scope}/${epoch}/${granularity} leaked unapproved/legacy group "${grp.key}"`,
            );
          }
          assertFiniteFloatArray(terr.confidenceGrid, `Territories ${scope}/${epoch}/${granularity} confidenceGrid`);
          if (terr.channelGrids) {
            for (let g = 0; g < terr.channelGrids.length; g++) {
              assertFiniteFloatArray(
                terr.channelGrids[g],
                `Territories ${scope}/${epoch}/${granularity} channelGrids[${g}]`,
              );
            }
          }
          let assignedLand = 0;
          for (let i = 0; i < terr.landMask.length; i++) {
            const idx = terr.groupIndexGrid[i];
            assert.ok(idx >= -1 && idx < terr.groups.length, `Territories ${scope}/${epoch}/${granularity} bad idx ${idx}`);
            if (terr.landMask[i] === 1 && idx >= 0) assignedLand++;
          }
          assert.ok(assignedLand > 0, `Territories ${scope}/${epoch}/${granularity} assigned 0 land cells`);
        }

        for (const era of MODERN_ERAS) {
          const terr = territories.computePeopleGroupTerritories('modern', granularity, region, {
            worldScope: scope,
            populations: POPULATIONS_BY_ERA[era],
            gridSize,
          });
          assert.ok(terr.groups.length >= 1, `Territories ${scope}/modern/${era}/${granularity} emitted 0 groups`);
          assertFiniteFloatArray(terr.confidenceGrid, `Territories ${scope}/modern/${era}/${granularity} confidenceGrid`);
          let assignedLand = 0;
          for (let i = 0; i < terr.landMask.length; i++) {
            if (terr.landMask[i] === 1 && terr.groupIndexGrid[i] >= 0) assignedLand++;
          }
          assert.ok(assignedLand > 0, `Territories ${scope}/modern/${era}/${granularity} assigned 0 land cells`);
        }
      }
    }

    // Predominant Y-DNA across all 8 scopes x (4 ancient epochs + 3 modern eras) x macro, subclade & ancestral
    for (const scope of ALL_SCOPES) {
      const region = SCOPE_TO_REGION[scope];
      for (const yGran of ['macro', 'subclade', 'ancestral']) {
        for (const epoch of ANCIENT_EPOCHS) {
          const yMap = advancedMaps.computePredominantYdnaMap(epoch, region, {
            granularity: yGran,
            worldScope: scope,
            extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
            gridSize,
          });
          assert.ok(yMap.clades.length >= 1, `Predominant Y-DNA ${scope}/${epoch}/${yGran} emitted 0 clades`);
          assertFiniteFloatArray(yMap.primaryShare, `Y-DNA ${scope}/${epoch}/${yGran} primaryShare`);
          assertFiniteFloatArray(yMap.secondaryShare, `Y-DNA ${scope}/${epoch}/${yGran} secondaryShare`);
          for (let c = 0; c < yMap.channelGrids.length; c++) {
            assertFiniteFloatArray(yMap.channelGrids[c], `Y-DNA ${scope}/${epoch}/${yGran} channelGrids[${c}]`);
          }
          let emptyLand = 0;
          let totalLand = 0;
          for (let i = 0; i < yMap.landMask.length; i++) {
            if (yMap.landMask[i] === 1) {
              totalLand++;
              if (yMap.primaryIdx[i] < 0) emptyLand++;
            }
          }
          assert.ok(totalLand > 0);
          assert.equal(emptyLand, 0, `Predominant Y-DNA ${scope}/${epoch}/${yGran} left ${emptyLand} empty land cells`);
        }

        for (const era of MODERN_ERAS) {
          const yMap = advancedMaps.computePredominantYdnaMap('modern', region, {
            granularity: yGran,
            worldScope: scope,
            populations: POPULATIONS_BY_ERA[era],
            gridSize,
          });
          assert.ok(yMap.clades.length >= 1, `Predominant Y-DNA ${scope}/modern/${era}/${yGran} emitted 0 clades`);
          assertFiniteFloatArray(yMap.primaryShare, `Y-DNA ${scope}/modern/${era}/${yGran} primaryShare`);
          assertFiniteFloatArray(yMap.secondaryShare, `Y-DNA ${scope}/modern/${era}/${yGran} secondaryShare`);
          for (let c = 0; c < yMap.channelGrids.length; c++) {
            assertFiniteFloatArray(yMap.channelGrids[c], `Y-DNA ${scope}/modern/${era}/${yGran} channelGrids[${c}]`);
          }
          let emptyLand = 0;
          let totalLand = 0;
          for (let i = 0; i < yMap.landMask.length; i++) {
            if (yMap.landMask[i] === 1) {
              totalLand++;
              if (yMap.primaryIdx[i] < 0) emptyLand++;
            }
          }
          assert.ok(totalLand > 0);
          assert.equal(emptyLand, 0, `Predominant Y-DNA ${scope}/modern/${era}/${yGran} left ${emptyLand} empty land cells`);
        }
      }
    }
  });
});

describe('v1.12.1 Blind Visual Scientific & Cartographic Regression Audit (All 10 Verified Fixes)', () => {
  const haplogroupsPromise = importDist('haplogroups.js');

  function sampleHybridPrimary(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, groupKeys } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const p = primaryIdx[r * cols + c];
    return p >= 0 ? groupKeys[p] : 'NONE';
  }

  function sampleYdnaPrimary(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, cladeKeys } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const p = primaryIdx[r * cols + c];
    return p >= 0 ? cladeKeys[p] : 'NONE';
  }

  function sampleTerrLabel(res, lat, lon) {
    const { bounds, cols, rows, groupIndexGrid, groups } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const g = groupIndexGrid[r * cols + c];
    return g >= 0 ? groups[g].label : 'NONE';
  }

  it('Fix 1: Modern, 1900 CE, and 2026 over Modern Macro-Groups preserve Germanic Scandinavia, Romance Italy/Spain, and Anatolian & Turkic Turkey', () => {
    // Direct census-weighted composite pinning verification
    const pop1900 = POPULATIONS_BY_ERA.modern_1900;
    const pop2026 = POPULATIONS_BY_ERA.modern_2026;
    const modById = new Map(datasets.MODERN_POPULATIONS.map(m => [m.id, m]));
    const resolveConst = comp =>
      comp.constituents.map(c => ({
        sourceId: c.sourceId,
        weight: c.weight,
        macroGroup: modById.get(c.sourceId)?.macroGroup,
        subgroup: modById.get(c.sourceId)?.subgroup,
      }));
    const euModGroups = ['Germanic', 'Celtic & Insular', 'Romance', 'Vasconic', 'Slavic', 'Baltic', 'Finno-Ugric & Uralic', 'Hellenic & Paleo-Balkan', 'Anatolian & Turkic'];
    const pom = pop1900.find(p => p.id === 'm1900_eu_pomerania');
    const de26 = pop2026.find(p => p.id === 'm2026_de_nw_rural');
    const pomPin = pinning.resolveKnownGroupPins({ ...pom, targetEpoch: 'modern', constituents: resolveConst(pom) }, 'modern', 'parent', euModGroups);
    const de26Pin = pinning.resolveKnownGroupPins({ ...de26, targetEpoch: 'modern', constituents: resolveConst(de26) }, 'modern', 'parent', euModGroups);
    assert.ok((pomPin.lowerBounds.Germanic ?? 0) >= 0.65, `m1900_eu_pomerania Germanic floor must be >= 0.65, got ${pomPin.lowerBounds.Germanic}`);
    assert.ok((de26Pin.lowerBounds.Germanic ?? 0) >= 0.55, `m2026_de_nw_rural Germanic floor must be >= 0.55, got ${de26Pin.lowerBounds.Germanic}`);

    for (const [label, pops, extraMod] of [
      ['Modern', datasets.MODERN_POPULATIONS, extendedCorpus.EXTENDED_MODERN_POPULATIONS],
      ['1900 CE', pop1900, undefined],
      ['2026', pop2026, undefined],
    ]) {
      const res = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'europe', {
        granularity: 'parent',
        populations: pops,
        extraModern: extraMod,
      });
      assert.equal(sampleHybridPrimary(res, 59.8, 16.0), 'Germanic', `${label} Sweden must be Germanic`);
      assert.equal(sampleHybridPrimary(res, 60.4, 10.5), 'Germanic', `${label} Norway must be Germanic`);
      assert.equal(sampleHybridPrimary(res, 56.0, 9.5), 'Germanic', `${label} Denmark must be Germanic`);
      assert.equal(sampleHybridPrimary(res, 41.9, 12.5), 'Romance', `${label} Rome must be Romance`);
      assert.equal(sampleHybridPrimary(res, 40.4, -3.7), 'Romance', `${label} Madrid must be Romance`);
      assert.equal(sampleHybridPrimary(res, 39.9, 32.9), 'Anatolian & Turkic', `${label} Ankara must be Anatolian & Turkic`);
      assert.equal(sampleHybridPrimary(res, 37.9, 32.5), 'Anatolian & Turkic', `${label} Konya must be Anatolian & Turkic`);
    }
  });

  it('Fix 2: 1900 CE People Groups Territories keep Albania/Thessaloniki Hellenic & Paleo-Balkan and Central Anatolia Anatolian & Turkic', () => {
    const pop1900 = POPULATIONS_BY_ERA.modern_1900;
    const salonica = pop1900.find(p => p.id === 'm1900_eu_thessaloniki');
    assert.equal(salonica.macroGroup, 'Hellenic & Paleo-Balkan');
    assert.equal(salonica.subgroup, 'Hellenic (Greek & Aegean)');

    for (const includePeriphery of [false, true]) {
      const terr = territories.computePeopleGroupTerritories('modern', 'parent', 'europe', {
        worldScope: 'europe',
        includePeriphery,
        populations: pop1900,
      });
      assert.equal(sampleTerrLabel(terr, 41.3, 19.8), 'Hellenic & Paleo-Balkan', `1900 Tirana (incP=${includePeriphery})`);
      assert.equal(sampleTerrLabel(terr, 40.6, 22.9), 'Hellenic & Paleo-Balkan', `1900 Thessaloniki (incP=${includePeriphery})`);
      assert.equal(sampleTerrLabel(terr, 39.9, 32.9), 'Anatolian & Turkic', `1900 Ankara (incP=${includePeriphery})`);
      assert.equal(sampleTerrLabel(terr, 37.9, 32.5), 'Anatolian & Turkic', `1900 Konya (incP=${includePeriphery})`);
      assert.equal(sampleTerrLabel(terr, 38.4, 27.2), 'Hellenic & Paleo-Balkan', `1900 Izmir Aegean coast (incP=${includePeriphery})`);
    }
  });

  it('Fix 3, Fix 4, & Fix 6: Migration Europe Rome/Turkey/Ukraine/Ireland/France, Iron Age Britain, strict cutoffs, and zero duplicate Global Migration Anatolian groups', () => {
    // Fix 6: Zero duplicate Anatolian groups in Global Migration centroids
    const globMigP = solver.buildGroupCentroids('migration', 'parent', {
      worldScope: 'global',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    }).map(c => c.group);
    const globMigS = solver.buildGroupCentroids('migration', 'subgroup', {
      worldScope: 'global',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    }).map(c => c.group);
    assert.equal(globMigP.includes('Byzantine Anatolian'), false, 'Global Migration parent must not duplicate Byzantine Anatolian');
    assert.equal(globMigP.includes('Late Antique Anatolia'), true, 'Global Migration parent must use Late Antique Anatolia');
    assert.equal(globMigS.includes('Byzantine Anatolian'), false, 'Global Migration subgroup must not duplicate Byzantine Anatolian');
    assert.equal(globMigS.includes('Byzantine Anatolia'), true, 'Global Migration subgroup must use Byzantine Anatolia');

    // Fix 4: Zero Viking/EarlyViking/Norse cohorts in migration, zero Anglo-Saxon cohorts in iron_age Britain
    const migAll = extendedCorpus.ALL_ANCIENT_COHORTS.filter(c => solver.cohortMatchesEpoch(c, 'migration'));
    assert.equal(
      migAll.filter(c => /(?:early)?viking|(?:^|[\s_\-.])norse(?:$|[\s_\-.])/i.test(`${c.rawKey} ${c.display}`)).length,
      0,
      'Migration epoch must contain zero Viking/EarlyViking/Norse cohorts',
    );
    const iaUk = extendedCorpus.ALL_ANCIENT_COHORTS.filter(
      c => solver.cohortMatchesEpoch(c, 'iron_age') && ['United Kingdom', 'England', 'Scotland', 'Wales', 'Ireland'].includes(c.region),
    );
    assert.equal(
      iaUk.filter(c => c.parentGroup === 'Germanic' || /anglo[-_]?saxon/i.test(c.rawKey)).length,
      0,
      'Iron Age Britain must contain zero Germanic/Anglo-Saxon cohorts',
    );

    // Fix 3 & 4: Migration-over-Migration Europe (Parent + Subgroup, legacy pinned territory contract)
    const migPar = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'europe', {
      granularity: 'parent',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    const migSub = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'europe', {
      granularity: 'subgroup',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(migPar, 41.9, 12.5), 'Italic Roman', 'Migration Rome parent');
    assert.equal(
      sampleHybridPrimary(migSub, 41.9, 12.5),
      'Southern & Imperial Italic (Suburbicaria)',
      'Migration Rome subgroup',
    );
    assert.equal(sampleHybridPrimary(migPar, 39.9, 32.9), 'Late Antique Anatolia', 'Migration Ankara parent');
    assert.equal(sampleHybridPrimary(migSub, 39.9, 32.9), 'Byzantine Anatolia', 'Migration Ankara subgroup');
    assert.equal(sampleHybridPrimary(migSub, 37.9, 32.5), 'Byzantine Anatolia', 'Migration Konya subgroup');
    assert.notEqual(sampleHybridPrimary(migPar, 49.5, 25.0), 'Late Antique Anatolia', 'Migration Western Ukraine must not be Anatolian');
    assert.equal(sampleHybridPrimary(migSub, 53.3, -6.5), 'Gaelic & Pictish (Scotland & Ireland)', 'Migration Dublin subgroup');
    assert.equal(sampleHybridPrimary(migSub, 52.0, -8.5), 'Gaelic & Pictish (Scotland & Ireland)', 'Migration Cork subgroup');
    assert.equal(sampleHybridPrimary(migSub, 49.0, -0.4), 'Northern Gallic & Gallo-Roman', 'Migration Normandy subgroup');
    assert.equal(sampleHybridPrimary(migSub, 47.4, 0.7), 'Northern Gallic & Gallo-Roman', 'Migration Loire subgroup');

    // Fix 4: Modern-over-Migration SW France = Southern Gallo-Romance, Normandy/Loire = Northern Gallic
    const modMigSub = advancedMaps.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'subgroup',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    assert.equal(sampleHybridPrimary(modMigSub, 49.0, -0.4), 'Northern Gallic & Gallo-Roman', 'Mod-over-Mig Normandy');
    assert.equal(sampleHybridPrimary(modMigSub, 47.4, 0.7), 'Northern Gallic & Gallo-Roman', 'Mod-over-Mig Loire');
    assert.equal(sampleHybridPrimary(modMigSub, 44.8, -0.5), 'Southern Gallo-Romance (Narbonensis / Aquitania)', 'Mod-over-Mig Bordeaux');
    assert.equal(sampleHybridPrimary(modMigSub, 43.6, 1.4), 'Southern Gallo-Romance (Narbonensis / Aquitania)', 'Mod-over-Mig Toulouse');
    assert.equal(sampleHybridPrimary(modMigSub, 43.5, 5.4), 'Southern Gallo-Romance (Narbonensis / Aquitania)', 'Mod-over-Mig Marseille');

    // Fix 4: Iron Age Britain Eastern England != West Germanic (North Sea)
    const iaSub = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'europe', {
      granularity: 'subgroup',
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    for (const [city, lat, lon] of [['Kent', 51.3, 1.0], ['Norfolk', 52.6, 1.3], ['Cambridge', 52.2, 0.1], ['London', 51.5, -0.1]]) {
      const winner = sampleHybridPrimary(iaSub, lat, lon);
      assert.equal(winner, 'Brythonic (Britain & Wales)', `Iron Age ${city} must be Brythonic, got ${winner}`);
    }
  });

  it('Fix 5: Predominant Y-DNA suppresses Bohemia J1 and Poland R1b-Z2103 outliers, restores Turkey J2a and Maghreb E-M81, and fixes Macro G2a label', async () => {
    const hap = await haplogroupsPromise;
    assert.equal(hap.getHaplogroupEntry('G2a')?.label, 'G2a (P15 / M201)');
    assert.equal(
      hap.HAPLOGROUP_MACRO_KEY.find(e => e.id === 'G2a')?.label,
      'G2a (P15 / M201)',
    );

    const yMacro = advancedMaps.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'macro',
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const ySub = advancedMaps.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'subclade',
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    const yAnc = advancedMaps.computePredominantYdnaMap('modern', 'europe', {
      granularity: 'ancestral',
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });

    assert.notEqual(sampleYdnaPrimary(yMacro, 50.1, 14.4), 'J1', 'Bohemia macro Y-DNA must not be J1');
    assert.notEqual(sampleYdnaPrimary(ySub, 50.1, 14.4), 'J1', 'Bohemia subclade Y-DNA must not be J1');
    assert.notEqual(sampleYdnaPrimary(ySub, 52.2, 21.0), 'R1b-Z2103', 'Central Poland subclade Y-DNA must not be R1b-Z2103');
    assert.equal(sampleYdnaPrimary(yMacro, 39.9, 32.9), 'J2', 'Ankara macro Y-DNA must be J2');
    assert.equal(sampleYdnaPrimary(ySub, 39.9, 32.9), 'J2a', 'Ankara subclade Y-DNA must be J2a (not E-V13)');
    assert.equal(sampleYdnaPrimary(ySub, 37.9, 32.5), 'J2a', 'Konya subclade Y-DNA must be J2a (not E-V13)');
    assert.equal(sampleYdnaPrimary(ySub, 34.1, -6.5), 'E-M81', 'Morocco subclade Y-DNA must be E-M81 (not R1b-DF27)');
    assert.equal(sampleYdnaPrimary(ySub, 36.5, 3.5), 'E-M81', 'Algeria subclade Y-DNA must be E-M81 (not R1b-DF27)');
    assert.equal(sampleYdnaPrimary(yAnc, 34.1, -6.5), 'Semitic & North African', 'Morocco ancestral Y-DNA must be Semitic & North African');
  });

  it('Fix 7, Fix 8, Fix 9, & Fix 10: South Asia barrier, SEA/Global Sahul, Modern/Migration Americas, Medieval Honshu/Kyushu Japan, and zero far-field reversion', () => {
    // Fix 7: South Asia IA & Migration keep sampled Northern India/Punjab Swat/Late Antique and never bleed Himalayan IA into lowland/peninsular/coastal cells
    const saIa = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'south_asia', {
      granularity: 'parent',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    const saMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'south_asia', {
      granularity: 'parent',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    for (const [city, lat, lon] of [['Delhi', 28.6, 77.2], ['Lahore', 31.5, 74.3]]) {
      assert.equal(sampleHybridPrimary(saIa, lat, lon), 'Swat Valley IA', `South Asia IA ${city}`);
      assert.equal(sampleHybridPrimary(saMig, lat, lon), 'Late Antique South Asia', `South Asia Migration ${city}`);
    }
    for (const [city, lat, lon] of [['Mumbai', 19.1, 72.9], ['Deccan', 17.0, 77.0], ['SriLanka', 7.8, 80.7]]) {
      assert.equal(sampleHybridPrimary(saIa, lat, lon), 'NONE', `South Asia IA unsampled ${city} cleanly masked`);
      assert.equal(sampleHybridPrimary(saMig, lat, lon), 'NONE', `South Asia Migration unsampled ${city} cleanly masked`);
    }
    assert.equal(sampleHybridPrimary(saIa, 29.0, 83.9), 'Himalayan IA', 'Mustang IA stays Himalayan IA');

    // Fix 8: SE Asia IA PNG = Sahul & Melanesian; SE Asia Migration Vanuatu/Australia Sahul = Sahul & Melanesian while unsampled far-field cells stay cleanly masked (never Island SEA)
    const seaIa = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'southeast_asia', {
      granularity: 'parent',
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(seaIa, -6.0, 144.0), 'Sahul & Melanesian', 'SEA iron_age PNG');
    assert.equal(sampleHybridPrimary(seaIa, -15.0, 134.0), 'NONE', 'SEA iron_age unsampled Northern Australia cleanly masked');
    const seaMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'southeast_asia', {
      granularity: 'parent',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(seaMig, -6.0, 144.0), 'NONE', 'SEA migration unsampled PNG cleanly masked');
    assert.equal(sampleHybridPrimary(seaMig, -15.0, 134.0), 'NONE', 'SEA migration unsampled Northern Australia cleanly masked');
    const globMigSahul = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'world', {
      granularity: 'parent',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(globMigSahul, -35.8, 144.4), 'Sahul & Melanesian', 'Global migration Murray-Darling Australia');

    // Fix 9: Modern Americas Peru/Bolivia = Andean & South American; Migration Patagonia = South American Lowland & Cone
    const amMod = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'americas', {
      granularity: 'parent',
      extraModern: extendedCorpus.EXTENDED_MODERN_POPULATIONS,
    });
    assert.equal(sampleHybridPrimary(amMod, -13.5, -72.0), 'Andean & South American', 'Modern Peru');
    assert.equal(sampleHybridPrimary(amMod, -16.5, -68.1), 'Andean & South American', 'Modern Bolivia');
    assert.equal(sampleHybridPrimary(amMod, -5.0, -63.0), 'Andean & South American', 'Modern Amazonia');
    assert.equal(sampleHybridPrimary(amMod, 19.4, -99.1), 'Mesoamerican', 'Modern Mexico');

    const amMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'americas', {
      granularity: 'parent',
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(amMig, -48.0, -70.0), 'South American Lowland & Cone', 'Migration Patagonia');
    assert.equal(sampleHybridPrimary(amMig, -54.0, -68.5), 'South American Lowland & Cone', 'Migration Tierra del Fuego');

    // Fix 10: Medieval East Asia Honshu & Kyushu shaded as Medieval Japan + Global IA sampled & void-masked sanity
    const eaMedTerr = territories.computePeopleGroupTerritories('medieval', 'parent', 'east_asia', {
      worldScope: 'east_asia',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleTerrLabel(eaMedTerr, 35.7, 139.5), 'Medieval Japan', 'Medieval Honshu Tokyo');
    assert.equal(sampleTerrLabel(eaMedTerr, 35.0, 135.7), 'Medieval Japan', 'Medieval Honshu Kyoto');
    assert.equal(sampleTerrLabel(eaMedTerr, 33.2, 130.8), 'Medieval Japan', 'Medieval Kyushu');

    const globIa = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'world', {
      granularity: 'parent',
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleHybridPrimary(globIa, 28.6, 77.2), 'Swat Valley IA', 'Global IA Delhi India');
    assert.equal(sampleHybridPrimary(globIa, -6.0, 144.0), 'Sahul & Melanesian', 'Global IA PNG');
    assert.equal(sampleHybridPrimary(globIa, -25.0, 134.0), 'NONE', 'Global IA unsampled Central Australia cleanly masked');
    assert.equal(sampleHybridPrimary(globIa, 63.0, 125.0), 'Siberian IA', 'Global IA Siberia Yakutia');
    assert.equal(sampleHybridPrimary(globIa, 27.0, 17.0), 'North African & Egyptian IA', 'Global IA Libya');
    assert.equal(sampleHybridPrimary(globIa, 6.0, 10.0), 'West & Central African Forager', 'Global IA Cameroon Shum Laka');
    assert.equal(sampleHybridPrimary(globIa, 15.0, -4.0), 'NONE', 'Global IA unsampled Mali cleanly masked');
  });
});

describe('m20-10: Systemic Elimination of n=1 Modern Individual Heatmap Spikes & Extreme Modern Subgroup Outliers Across All 7 World Regions', () => {
  function sampleScalarGrid(res, lat, lon) {
    const { bounds, cols, rows, values } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    return values[r * cols + c];
  }

  function sampleHybridPrimary(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, groupKeys } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const p = primaryIdx[r * cols + c];
    return p >= 0 ? groupKeys[p] : 'NONE';
  }

  it('purges or properly reclassifies all extreme n <= 2 (d > 0.12, z > 4.5) modern subgroup outliers across all 7 shards', async () => {
    const dist25 = (a, b) => {
      let s = 0;
      for (let i = 0; i < 25; i++) {
        const d = a[i] - b[i];
        s += d * d;
      }
      return Math.sqrt(s);
    };
    const mean25 = arr => {
      const out = new Array(25).fill(0);
      for (const p of arr) for (let i = 0; i < 25; i++) out[i] += p.coords[i];
      return out.map(v => v / arr.length);
    };

    const remainingExtreme = [];
    const allExtMod = [];
    for (const sc of REGIONAL_SCOPES) {
      const sh = await corpusShards.loadRegionShard(sc);
      allExtMod.push(...sh.modernPopulations);
      const scopedAll = [
        ...datasets.MODERN_POPULATIONS.filter(p => (p.worldScope || 'europe') === sc),
        ...sh.modernPopulations,
      ];
      const bySub = new Map();
      for (const p of scopedAll) {
        if (!bySub.has(p.subgroup)) bySub.set(p.subgroup, []);
        bySub.get(p.subgroup).push(p);
      }
      for (const [sub, arr] of bySub.entries()) {
        if (arr.length < 5) continue;
        const m = mean25(arr);
        const ds = arr.map(p => dist25(p.coords, m));
        const sorted = [...ds].sort((a, b) => a - b);
        const med = sorted[Math.floor(sorted.length / 2)];
        const mad = [...ds].map(d => Math.abs(d - med)).sort((a, b) => a - b)[Math.floor(sorted.length / 2)] || 0.005;
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i];
          const d = ds[i];
          const z = (d - med) / (1.4826 * mad);
          if ((p.n ?? 1) <= 2 && d > 0.12 && z > 4.5 && !p.id.startsWith('mod_')) {
            remainingExtreme.push(`${sc}|${sub}|${p.id}|${p.display}|n=${p.n}|d=${d.toFixed(4)}|z=${z.toFixed(1)}`);
          }
        }
      }
    }

    assert.deepEqual(
      remainingExtreme,
      [],
      `Found extreme n <= 2 modern subgroup outliers (d > 0.12, z > 4.5):\n${remainingExtreme.join('\n')}`,
    );

    // Explicit purge & reclassification spot checks
    const byId = new Map(allExtMod.map(p => [p.id, p]));
    assert.equal(byId.has('xmod_kom'), false, 'Corrupted cross-continent xmod_kom must be purged');
    assert.equal(byId.has('xmod_reunionese_creole'), false, 'Extreme n=1 outlier xmod_reunionese_creole must be purged');
    assert.equal(byId.has('xmod_afro_yemeni_shabwah'), false, 'Extreme n=2 outlier xmod_afro_yemeni_shabwah must be purged');
    assert.equal(
      allExtMod.some(p => /HG01527|HG01791/i.test(`${p.rawKey} ${p.display}`)),
      false,
      'Solo 1000G individuals HG01527 and HG01791 must be folded out of raw shards',
    );
    const euroArg = byId.get('xmod_euro_argentine');
    assert.ok(euroArg, 'xmod_euro_argentine should be preserved cleanly after reclassification');
    assert.equal(euroArg.subgroup, 'Americas Post-1492 Admixed');
    const nicMest = byId.get('xmod_nicaraguan_mestizo');
    assert.ok(nicMest, 'xmod_nicaraguan_mestizo should be preserved cleanly after reclassification');
    assert.equal(nicMest.subgroup, 'Americas Post-1492 Admixed');
    const baltiRows = allExtMod.filter(p => /^Balti\b/i.test(p.display));
    assert.ok(baltiRows.length >= 1, 'Balti folded cohort must exist in South Asia');
    for (const b of baltiRows) {
      assert.equal(b.worldScope, 'south_asia');
      assert.equal(b.subgroup, 'Northwest Indo-Aryan & Dardic');
    }
  });

  it('guarantees neither Spanish Extremadura HG01527 nor English HG01791 warps Distance Heatmap, Mix Heatmap, Hybrid Territories, or Y-DNA Heatmap even if synthetically injected', () => {
    const modById = new Map(datasets.MODERN_POPULATIONS.map(p => [p.id, p]));
    const dutch = modById.get('mod_dutch');
    const spanish = modById.get('mod_spanish');
    const yoruba = modById.get('mod_yoruba');
    assert.ok(dutch && spanish && yoruba);

    // Construct hostile synthetic n=1 HG01527 (at 39.0, -6.0) and HG01791 (at 51.5, -1.0) with extreme
    // divergent coordinates and 100% single-clade Y-DNA spikes right next to clean regional averages.
    const syntheticHg1527 = {
      id: 'm17_spain_eu_2884',
      rawKey: 'Spanish_Extremadura_HG01527',
      display: 'Spanish Extremadura HG01527',
      country: 'Spain',
      macroGroup: 'Romance',
      subgroup: 'Ibero-Romance',
      worldScope: 'europe',
      lat: 39.0,
      lon: -6.0,
      n: 1,
      citationId: 'aadr_v66',
      ySubcladeShares: { 'I2a2a-M223': 1.0 },
      coords: yoruba.coords,
    };
    const syntheticHg1791 = {
      id: 'm17_united_kingdom_eu_880',
      rawKey: 'English_HG01791',
      display: 'English HG01791',
      country: 'United Kingdom',
      macroGroup: 'Germanic',
      subgroup: 'Northwest Germanic (North Sea)',
      worldScope: 'europe',
      lat: 51.5,
      lon: -1.0,
      n: 1,
      citationId: 'aadr_v66',
      ySubcladeShares: { 'R1b-DF27': 1.0 },
      coords: yoruba.coords,
    };

    const euExt = shardEuropeModern.SHARD_MODERN_POPULATIONS;
    const euWithSpikes = [...euExt, syntheticHg1527, syntheticHg1791];
    const gridSize = { cols: 64, rows: 44 };

    // 1. Distance Heatmap & Mix Heatmap (Dutch, Spanish, and 50/50 Dutch+Spanish composite mix)
    const mixVec = dutch.coords.map((v, i) => 0.5 * (v + spanish.coords[i]));
    for (const [label, targetVec] of [
      ['Dutch', dutch.coords],
      ['Spanish', spanish.coords],
      ['Dutch+Spanish Mix', mixVec],
    ]) {
      const cleanGrid = kriging.computeEpochKrigingHeatmap(targetVec, 'modern', 'europe', 0.12, {
        extraModern: euExt,
        gridSize,
      });
      const spikedGrid = kriging.computeEpochKrigingHeatmap(targetVec, 'modern', 'europe', 0.12, {
        extraModern: euWithSpikes,
        gridSize,
      });
      const extClean = sampleScalarGrid(cleanGrid, 39.0, -6.0);
      const extSpiked = sampleScalarGrid(spikedGrid, 39.0, -6.0);
      const engClean = sampleScalarGrid(cleanGrid, 51.5, -1.0);
      const engSpiked = sampleScalarGrid(spikedGrid, 51.5, -1.0);
      assert.ok(
        Math.abs(extSpiked - extClean) < 1e-4,
        `${label} Extremadura (39.0,-6.0) warped by synthetic HG01527: clean=${extClean}, spiked=${extSpiked}`,
      );
      assert.ok(
        Math.abs(engSpiked - engClean) < 1e-4,
        `${label} Southern England (51.5,-1.0) warped by synthetic HG01791: clean=${engClean}, spiked=${engSpiked}`,
      );
      // Verify true local distance smoothness on Extremadura and Southern England
      if (label === 'Dutch') {
        assert.ok(engClean < 0.025, `Dutch target must remain close to Southern England (< 0.025), got ${engClean}`);
        assert.ok(extClean > 0.05 && extClean < 0.095, `Dutch target Extremadura distance must stay smooth (~0.075), got ${extClean}`);
      } else if (label === 'Spanish') {
        assert.ok(extClean < 0.028, `Spanish target must remain close to Extremadura (< 0.028), got ${extClean}`);
        assert.ok(engClean > 0.05 && engClean < 0.09, `Spanish target Southern England distance must stay smooth (~0.068), got ${engClean}`);
      }
    }

    // 2. Hybrid Territories (Modern over Migration & Modern over Modern): Extremadura & Southern England unwarped by HG01527/HG01791
    const hybClean = advancedMaps.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'parent',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      extraModern: euExt,
      gridSize: { cols: 48, rows: 32 },
    });
    const hybSpiked = advancedMaps.computeHybridTerritoryMap('modern', 'migration', 'europe', {
      granularity: 'parent',
      adcPenalty: 0.25,
      knownGroupPinning: true,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      extraModern: euWithSpikes,
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(sampleHybridPrimary(hybClean, 39.0, -6.0), 'Iberian');
    assert.equal(sampleHybridPrimary(hybSpiked, 39.0, -6.0), 'Iberian');
    assert.equal(sampleHybridPrimary(hybClean, 51.5, -1.0), 'Germanic');
    assert.equal(sampleHybridPrimary(hybSpiked, 51.5, -1.0), 'Germanic');

    const hybModClean = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'europe', {
      granularity: 'parent',
      knownGroupPinning: true,
      extraModern: euExt,
      gridSize: { cols: 48, rows: 32 },
    });
    const hybModSpiked = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'europe', {
      granularity: 'parent',
      knownGroupPinning: true,
      extraModern: euWithSpikes,
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(sampleHybridPrimary(hybModClean, 39.0, -6.0), 'Romance');
    assert.equal(sampleHybridPrimary(hybModSpiked, 39.0, -6.0), 'Romance');
    assert.equal(sampleHybridPrimary(hybModSpiked, 51.5, -1.0), sampleHybridPrimary(hybModClean, 51.5, -1.0));
    assert.equal(sampleHybridPrimary(hybModClean, 52.6, 1.3), 'Germanic');
    assert.equal(sampleHybridPrimary(hybModSpiked, 52.6, 1.3), 'Germanic');

    // 3. Y-DNA Frequency Heatmap: 100% single-clade spikes on HG01527 (I2a2a-M223) and HG01791 (R1b-DF27) must be suppressed
    const yI2Spiked = haplogroups.computeMultiHaplogroupKriging(['I2a2a-M223'], 'modern', 'subclade', 'europe', {
      extraModern: euWithSpikes,
      gridSize: { cols: 48, rows: 32 },
    });
    const extI2 = sampleScalarGrid(yI2Spiked, 39.0, -6.0);
    assert.ok(extI2 < 0.15, `Extremadura I2a2a-M223 must not spike from HG01527 (got ${extI2})`);

    const yDf27Spiked = haplogroups.computeMultiHaplogroupKriging(['R1b-DF27'], 'modern', 'subclade', 'europe', {
      extraModern: euWithSpikes,
      gridSize: { cols: 48, rows: 32 },
    });
    const engDf27 = sampleScalarGrid(yDf27Spiked, 51.5, -1.0);
    assert.ok(engDf27 < 0.22, `Southern England R1b-DF27 must not spike from HG01791 (got ${engDf27})`);
  });

  it('verifies collapseCoLocatedAnchors and filterModernSurfaceAnchors resist synthetic n=1 extreme outliers', () => {
    const anchors = [
      { id: 'norm_1', display: 'Normal 1', lat: 51.50, lon: -1.00, n: 15, val: 0.050 },
      { id: 'norm_2', display: 'Normal 2', lat: 51.52, lon: -1.02, n: 15, val: 0.052 },
      { id: 'norm_3', display: 'Normal 3', lat: 51.48, lon: -0.98, n: 15, val: 0.048 },
      { id: 'outlier_min', display: 'Solo Min Outlier', lat: 51.51, lon: -1.01, n: 1, val: 0.0005 },
    ];
    const minRes = kriging.collapseCoLocatedAnchors(anchors, a => a.val, 'min', 0.55);
    assert.equal(minRes.surfaceAnchors.length, 1);
    assert.notEqual(minRes.surfaceAnchors[0].id, 'outlier_min', 'n=1 extreme outlier must never win cluster over n=15 anchors');
    assert.ok(
      Math.abs(minRes.surfaceAnchors[0].surfaceValue - 0.05) < 0.003,
      `trimmed mean surfaceValue must resist n=1 min outlier, got ${minRes.surfaceAnchors[0].surfaceValue}`,
    );

    const maxAnchors = [
      { id: 'norm_1', display: 'Normal 1', lat: 39.00, lon: -6.00, n: 15, val: 0.050 },
      { id: 'norm_2', display: 'Normal 2', lat: 39.02, lon: -6.02, n: 15, val: 0.054 },
      { id: 'norm_3', display: 'Normal 3', lat: 38.98, lon: -5.98, n: 15, val: 0.046 },
      { id: 'outlier_max', display: 'Solo Max Outlier', lat: 39.01, lon: -6.01, n: 1, val: 0.99 },
    ];
    const maxRes = kriging.collapseCoLocatedAnchors(maxAnchors, a => a.val, 'max', 0.55);
    assert.equal(maxRes.surfaceAnchors.length, 1);
    assert.notEqual(maxRes.surfaceAnchors[0].id, 'outlier_max', 'n=1 extreme outlier must never win max cluster over n=15 anchors');
    assert.ok(
      Math.abs(maxRes.surfaceAnchors[0].surfaceValue - 0.05) < 0.003,
      `trimmed mean surfaceValue must resist n=1 max outlier, got ${maxRes.surfaceAnchors[0].surfaceValue}`,
    );

    // Direct unit check on filterModernSurfaceAnchors K=6 geographic-neighbor MAD screen (isolated n=1 outlier far from multi-sample averages)
    const normalVec = datasets.MODERN_POPULATIONS.find(p => p.id === 'mod_dutch').coords;
    const farVec = datasets.MODERN_POPULATIONS.find(p => p.id === 'mod_yoruba').coords;
    const isolatedTest = [
      { id: 'mod_n1', lat: 45.0, lon: 5.0, n: 20, country: 'France', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_n2', lat: 45.0, lon: 9.0, n: 20, country: 'Italy', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_n3', lat: 48.0, lon: 5.0, n: 20, country: 'France', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_n4', lat: 48.0, lon: 9.0, n: 20, country: 'Germany', macroGroup: 'Germanic', coords: normalVec },
      { id: 'mod_n5', lat: 43.0, lon: 7.0, n: 20, country: 'France', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_n6', lat: 50.0, lon: 7.0, n: 20, country: 'Germany', macroGroup: 'Germanic', coords: normalVec },
      { id: 'm17_isolated_outlier', lat: 46.5, lon: 7.0, n: 1, country: 'Switzerland', macroGroup: 'Germanic', coords: farVec },
      { id: 'm17_isolated_normal', lat: 46.6, lon: 7.1, n: 1, country: 'Switzerland', macroGroup: 'Germanic', coords: normalVec },
    ];
    const filtered = kriging.filterModernSurfaceAnchors(isolatedTest);
    assert.equal(filtered.some(a => a.id === 'm17_isolated_outlier'), false, 'K=6 geographic MAD screen must drop isolated n=1 extreme outlier');
    assert.equal(filtered.some(a => a.id === 'm17_isolated_normal'), true, 'K=6 geographic MAD screen must retain normal isolated n=1 anchor');

    // F6 regression: small pool (3 multi-sample + 1 co-located solo m17_* spike) must still filter out the solo spike
    const smallPool = [
      { id: 'mod_s1', lat: 39.0, lon: -6.0, n: 20, country: 'Spain', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_s2', lat: 40.4, lon: -3.7, n: 20, country: 'Spain', macroGroup: 'Romance', coords: normalVec },
      { id: 'mod_s3', lat: 37.4, lon: -6.0, n: 20, country: 'Spain', macroGroup: 'Romance', coords: normalVec },
      { id: 'm17_spain_small_spike', lat: 39.05, lon: -6.05, n: 1, country: 'Spain', macroGroup: 'Romance', coords: farVec },
    ];
    const smallFiltered = kriging.filterModernSurfaceAnchors(smallPool);
    assert.equal(smallFiltered.length, 3, 'filterModernSurfaceAnchors must drop co-located solo spike on a 3-multi + 1-solo pool');
    assert.equal(smallFiltered.some(a => a.id === 'm17_spain_small_spike'), false);

    // F6 regression: curated xmod_* average (n: undefined -> effN=2) co-located with lone n=1 outlier must not be diluted
    const curatedPair = [
      { id: 'xmod_spanish_extremadura', display: 'Spanish Extremadura', lat: 39.0, lon: -6.0, val: 0.03 },
      { id: 'm17_solo_extreme', display: 'Solo Extreme', lat: 39.01, lon: -6.01, n: 1, val: 0.90 },
    ];
    const curatedRes = kriging.collapseCoLocatedAnchors(curatedPair, a => a.val, 'min', 0.55);
    assert.equal(curatedRes.surfaceAnchors.length, 1);
    assert.equal(curatedRes.surfaceAnchors[0].id, 'xmod_spanish_extremadura');
    assert.ok(
      Math.abs(curatedRes.surfaceAnchors[0].surfaceValue - 0.03) < 1e-6,
      `curated xmod average (effN=2) must exclude co-located lone n=1 outlier, got ${curatedRes.surfaceAnchors[0].surfaceValue}`,
    );
  });
});

describe('m20-11: Pre-Settlement Uninhabited Island Masking Across All Epochs & Spatial Map Surfaces', () => {
  const ALL_SETTLEMENT_EPOCHS = [
    'paleolithic_mesolithic',
    'neolithic',
    'copper_bronze',
    'iron_age',
    'migration',
    'medieval',
    'modern',
    'modern_1900',
    'modern_2026',
  ];

  function sampleCellIdx(res, lat, lon) {
    const { bounds, cols, rows } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    return r * cols + c;
  }

  it('re-exports canonical island settlement predicates from index.ts and enforces verified historical settlement horizons without clipping inhabited neighbors', () => {
    assert.equal(typeof g25Index.isPreSettlementUninhabitedIsland, 'function');
    assert.equal(typeof g25Index.isLandSettledInEpoch, 'function');
    assert.equal(worldGeo.isPreSettlementUninhabitedIsland(Number.NaN, 64.9, 'iron_age'), false);
    assert.equal(worldGeo.isLandSettledInEpoch(Number.NaN, 64.9, 'iron_age'), false);

    // Iceland (settled 874 CE): uninhabited through migration, settled from medieval onward
    for (const ep of ['paleolithic_mesolithic', 'neolithic', 'copper_bronze', 'iron_age', 'migration']) {
      assert.equal(worldGeo.isPreSettlementUninhabitedIsland(-19.0, 64.9, ep), true, `Iceland must be uninhabited in ${ep}`);
      assert.equal(worldGeo.isLandSettledInEpoch(-19.0, 64.9, ep), false, `Iceland must not be settled in ${ep}`);
    }
    for (const ep of ['medieval', 'modern', 'modern_1900', 'modern_2026']) {
      assert.equal(worldGeo.isPreSettlementUninhabitedIsland(-19.0, 64.9, ep), false, `Iceland must be inhabited in ${ep}`);
      assert.equal(worldGeo.isLandSettledInEpoch(-19.0, 64.9, ep), true, `Iceland must be settled in ${ep}`);
    }

    // Faroe Islands (Norse settlement c. 825 CE): uninhabited through migration, settled from medieval onward
    for (const ep of ['copper_bronze', 'iron_age', 'migration']) {
      assert.equal(worldGeo.isLandSettledInEpoch(-6.8, 62.0, ep), false, `Faroes must be unsettled in ${ep}`);
    }
    for (const ep of ['medieval', 'modern', 'modern_1900', 'modern_2026']) {
      assert.equal(worldGeo.isLandSettledInEpoch(-6.8, 62.0, ep), true, `Faroes must be settled in ${ep}`);
    }

    // New Zealand (settled c. 1250 to 1300 CE): uninhabited through migration, settled in medieval and modern
    for (const ep of ['copper_bronze', 'iron_age', 'migration']) {
      assert.equal(worldGeo.isLandSettledInEpoch(174.8, -41.3, ep), false, `New Zealand must be unsettled in ${ep}`);
      assert.equal(worldGeo.isLandSettledInEpoch(171.5, -43.0, ep), false, `NZ South Island must be unsettled in ${ep}`);
    }
    for (const ep of ['medieval', 'modern', 'modern_1900', 'modern_2026']) {
      assert.equal(worldGeo.isLandSettledInEpoch(174.8, -41.3, ep), true, `New Zealand must be settled in ${ep}`);
    }

    // Madagascar and Comoros (including northern Grande Comore at -11.40, 43.29): uninhabited through iron_age, settled from migration onward
    for (const ep of ['copper_bronze', 'iron_age']) {
      assert.equal(worldGeo.isLandSettledInEpoch(46.5, -19.0, ep), false, `Madagascar must be unsettled in ${ep}`);
      assert.equal(worldGeo.isLandSettledInEpoch(43.29, -11.40, ep), false, `Northern Grande Comore must be unsettled in ${ep}`);
    }
    for (const ep of ['migration', 'medieval', 'modern', 'modern_1900', 'modern_2026']) {
      assert.equal(worldGeo.isLandSettledInEpoch(46.5, -19.0, ep), true, `Madagascar must be settled in ${ep}`);
      assert.equal(worldGeo.isLandSettledInEpoch(43.29, -11.40, ep), true, `Northern Grande Comore must be settled in ${ep}`);
    }

    // Azores, Madeira, Cape Verde, Mascarenes: uninhabited across all pre-modern ancient eras
    for (const [name, lon, lat] of [
      ['Azores', -28.0, 38.6],
      ['Madeira', -16.9, 32.7],
      ['Cape Verde', -23.6, 15.1],
      ['Mascarenes', 57.5, -20.2],
    ]) {
      for (const ep of ['paleolithic_mesolithic', 'neolithic', 'copper_bronze', 'iron_age', 'migration', 'medieval']) {
        assert.equal(worldGeo.isLandSettledInEpoch(lon, lat, ep), false, `${name} must be unsettled in ${ep}`);
      }
      for (const ep of ['modern', 'modern_1900', 'modern_2026']) {
        assert.equal(worldGeo.isLandSettledInEpoch(lon, lat, ep), true, `${name} must be settled in ${ep}`);
      }
    }

    // Falklands, Svalbard, Jan Mayen, Franz Josef Land, Galapagos: uninhabited through Indigenous modern, settled in 1900/2026
    for (const [name, lon, lat] of [
      ['Falklands', -59.0, -51.7],
      ['Svalbard', 15.6, 78.2],
      ['Jan Mayen', -8.5, 71.0],
      ['Franz Josef Land', 55.0, 80.6],
      ['Galapagos', -90.4, -0.6],
    ]) {
      for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern']) {
        assert.equal(worldGeo.isLandSettledInEpoch(lon, lat, ep), false, `${name} must be unsettled in ${ep}`);
      }
      for (const ep of ['modern_1900', 'modern_2026']) {
        assert.equal(worldGeo.isLandSettledInEpoch(lon, lat, ep), true, `${name} must be settled in ${ep}`);
      }
    }

    // Neighboring inhabited lands must NEVER be masked in any epoch
    for (const [name, lon, lat] of [
      ['Greenland', -51.7, 64.2],
      ['Scotland', -4.2, 57.5],
      ['Shetland', -1.3, 60.3],
      ['Orkney', -3.0, 59.0],
      ['Western Norway', 5.3, 60.4],
      ['Northern Norway Nordkapp', 25.8, 71.1],
      ['Novaya Zemlya', 56.0, 74.0],
      ['Canary Islands', -16.5, 28.3],
      ['Mainland Australia', 134.0, -25.0],
      ['Tasmania', 146.5, -42.0],
      ['Mainland Africa', 20.0, 0.0],
      ['Mainland South America', -70.0, -48.0],
    ]) {
      for (const ep of ALL_SETTLEMENT_EPOCHS) {
        assert.equal(worldGeo.isLandSettledInEpoch(lon, lat, ep), true, `${name} must remain settled in ${ep}`);
      }
    }
  });

  it('masks Iceland and New Zealand cells cleanly across Kriging, Territories, Hybrid Territories, RGB Blend, Y-DNA, Traits, Migration, and Epoch Density grids', () => {
    const dutchVec = datasets.MODERN_POPULATIONS.find(p => p.id === 'mod_dutch').coords;
    const euGrid = { cols: 72, rows: 48 };
    const worldGrid = { cols: 144, rows: 90 };

    for (const ep of ['copper_bronze', 'iron_age', 'migration', 'medieval', 'modern']) {
      const expectIcelandSettled = ep === 'medieval' || ep === 'modern';
      const expectedMask = expectIcelandSettled ? 1 : 0;

      // Europe grids
      const kEu = kriging.computeEpochKrigingHeatmap(dutchVec, ep, 'europe', 0.12, { gridSize: euGrid });
      const tEu = territories.computePeopleGroupTerritories(ep, 'parent', 'europe', { gridSize: euGrid });
      const hEu = advancedMaps.computeHybridTerritoryMap(ep, ep, 'europe', { gridSize: euGrid });
      const rEu = advancedMaps.computeRgbBlendMap(ep, ep, 'europe', [], { gridSize: euGrid });
      const yEu = haplogroups.computeHaplogroupKriging('R1b', ep, 'macro', 'europe', { gridSize: euGrid });
      const trEu = traitMaps.computeTraitMapSurface('herc2_blue_eyes', ep, 'europe', { gridSize: euGrid });
      const dEu = epochDensity.computeEpochPopulationDensityOverlay(ep, 'europe', euGrid.cols, euGrid.rows);

      const iceIdx = sampleCellIdx(kEu, 64.9, -19.0);
      const scoIdx = sampleCellIdx(kEu, 57.5, -4.2);

      assert.equal(kEu.landMask[iceIdx], expectedMask, `Kriging Europe Iceland mask in ${ep}`);
      assert.equal(Number.isNaN(kEu.values[iceIdx]), !expectIcelandSettled, `Kriging Europe Iceland NaN in ${ep}`);
      assert.equal(tEu.landMask[iceIdx], expectedMask, `Territories Europe Iceland mask in ${ep}`);
      assert.equal(tEu.groupIndexGrid[iceIdx] >= 0, expectIcelandSettled, `Territories Europe Iceland group in ${ep}`);
      assert.equal(hEu.landMask[iceIdx], expectedMask, `Hybrid Europe Iceland mask in ${ep}`);
      assert.equal(hEu.primaryIdx[iceIdx] >= 0, expectIcelandSettled, `Hybrid Europe Iceland primary in ${ep}`);
      assert.equal(rEu.landMask[iceIdx], expectedMask, `RGB Blend Europe Iceland mask in ${ep}`);
      assert.equal(yEu.landMask[iceIdx], expectedMask, `Y-DNA Europe Iceland mask in ${ep}`);
      assert.equal(Number.isNaN(yEu.values[iceIdx]), !expectIcelandSettled, `Y-DNA Europe Iceland NaN in ${ep}`);
      assert.equal(trEu.landMask[iceIdx], expectedMask, `TraitMap Europe Iceland mask in ${ep}`);
      assert.equal(Number.isNaN(trEu.values[iceIdx]), !expectIcelandSettled, `TraitMap Europe Iceland NaN in ${ep}`);
      assert.equal(dEu.landMask[iceIdx], expectedMask, `EpochDensity Europe Iceland mask in ${ep}`);
      assert.equal(dEu.estimatedPeoplePerKm2[iceIdx] > 0, expectIcelandSettled, `EpochDensity Europe Iceland density in ${ep}`);
      assert.equal(
        epochDensity.estimateEpochPopulationDensityAt(ep, -19.0, 64.9).peoplePerKm2 > 0,
        expectIcelandSettled,
        `estimateEpochPopulationDensityAt Iceland in ${ep}`,
      );

      // Scotland always settled
      assert.equal(kEu.landMask[scoIdx], 1, `Scotland Kriging settled in ${ep}`);
      assert.equal(hEu.landMask[scoIdx], 1, `Scotland Hybrid settled in ${ep}`);
      assert.equal(dEu.landMask[scoIdx], 1, `Scotland Density settled in ${ep}`);

      // Global grids: Iceland, New Zealand, Greenland, Australia
      const hWorld = advancedMaps.computeHybridTerritoryMap(ep, ep, 'world', { gridSize: worldGrid });
      const kWorld = kriging.computeEpochKrigingHeatmap(dutchVec, ep, 'world', 0.12, { gridSize: worldGrid });
      const wIceIdx = sampleCellIdx(hWorld, 64.9, -19.0);
      const wNzIdx = sampleCellIdx(hWorld, -43.0, 171.5);
      const wGrnIdx = sampleCellIdx(hWorld, 66.0, -45.0);
      const wAusIdx = sampleCellIdx(hWorld, -25.0, 134.0);

      assert.equal(hWorld.landMask[wIceIdx], expectedMask, `Global Hybrid Iceland mask in ${ep}`);
      assert.equal(kWorld.landMask[wIceIdx], expectedMask, `Global Kriging Iceland mask in ${ep}`);
      assert.equal(kWorld.landMask[wNzIdx], expectedMask, `Global Kriging NZ mask in ${ep}`);
      assert.equal(kWorld.landMask[wGrnIdx], 1, `Global Kriging Greenland settled in ${ep}`);
      assert.equal(kWorld.landMask[wAusIdx], 1, `Global Kriging Australia settled in ${ep}`);
      if (ep === 'modern') {
        assert.equal(hWorld.landMask[wNzIdx], 1, 'Global Hybrid NZ settled in modern');
        assert.equal(hWorld.landMask[wGrnIdx], 1, 'Global Hybrid Greenland settled in modern');
        assert.equal(hWorld.landMask[wAusIdx], 1, 'Global Hybrid Australia settled in modern');
      } else if (!expectIcelandSettled) {
        assert.equal(hWorld.landMask[wNzIdx], 0, `Global Hybrid NZ masked in ${ep}`);
      }
    }

    // Migration Flow: copper_bronze -> migration masks Iceland; migration -> medieval unmasks Iceland arrival
    const migUnsettled = migration.computeMigrationFlow(
      'copper_bronze',
      'migration',
      { kind: 'ydna', cladeIds: ['R1b'], granularity: 'macro' },
      'europe',
      { gridSize: euGrid },
    );
    const migSettled = migration.computeMigrationFlow(
      'migration',
      'medieval',
      { kind: 'ydna', cladeIds: ['R1b'], granularity: 'macro' },
      'europe',
      { gridSize: euGrid },
    );
    const mIceIdx = sampleCellIdx(migUnsettled, 64.9, -19.0);
    assert.equal(migUnsettled.landMask[mIceIdx], 0, 'Migration Flow CB->Migration must mask Iceland');
    assert.equal(Number.isNaN(migUnsettled.deltaValues[mIceIdx]), true, 'Migration Flow CB->Migration Iceland delta must be NaN');
    assert.equal(migSettled.landMask[mIceIdx], 1, 'Migration Flow Migration->Medieval must unmask settled Iceland');
    assert.ok(Number.isFinite(migSettled.deltaValues[mIceIdx]), 'Migration Flow Migration->Medieval Iceland delta must be finite');

    // F5 regression: Y-DNA Kriging and Trait Maps must resolve modern_1900 settlement epoch identically via populations OR extraModern
    const era1900Pops = POPULATIONS_BY_ERA.modern_1900;
    const yPop1900 = haplogroups.computeMultiHaplogroupKriging(['R1b'], 'modern', 'macro', 'americas', {
      populations: era1900Pops,
      gridSize: { cols: 84, rows: 54 },
    });
    const yExtra1900 = haplogroups.computeMultiHaplogroupKriging(['R1b'], 'modern', 'macro', 'americas', {
      extraModern: era1900Pops,
      gridSize: { cols: 84, rows: 54 },
    });
    assert.deepEqual(
      Array.from(yExtra1900.landMask),
      Array.from(yPop1900.landMask),
      'computeMultiHaplogroupKriging must resolve modern_1900 settlementEpoch from extraModern identically to populations',
    );
    const trPop1900 = traitMaps.computeTraitMapSurface('herc2_blue_eyes', 'modern', 'americas', {
      populations: era1900Pops,
      gridSize: { cols: 84, rows: 54 },
    });
    const trExtra1900 = traitMaps.computeTraitMapSurface('herc2_blue_eyes', 'modern', 'americas', {
      extraModern: era1900Pops,
      gridSize: { cols: 84, rows: 54 },
    });
    assert.deepEqual(
      Array.from(trExtra1900.landMask),
      Array.from(trPop1900.landMask),
      'computeTraitMapSurface must resolve modern_1900 settlementEpoch from extraModern identically to populations',
    );
  });
});

describe('m20-16: Indigenous Modern Americas, Oceania & Southern Africa Purity (Zero Post-1492 Colonial/Settler Spillover)', () => {
  const DISALLOWED_AMERICAS_INDIGENOUS_GROUPS = new Set([
    'Germanic',
    'Celtic & Insular',
    'Continental Celtic',
    'Insular Celtic',
    'Romance',
    'Iberian',
    'Italic Roman',
    'Italic',
    'Italic & Nuragic BA',
    'Medieval Iberian & Med',
    'Slavic',
    'Baltic',
    'Finno-Ugric & Uralic',
    'Hellenic & Paleo-Balkan',
    'West African',
    'Central & Southern Bantu',
    'East & Southern African Bantu IA',
    'West & Central African Atlantic',
    'West & Central African Forager',
    'Americas Post-1492 Admixed',
  ]);

  const ALLOWED_AMERICAS_INDIGENOUS_GROUPS = new Set([
    'North American & Arctic',
    'Mesoamerican',
    'Andean & South American',
    'North American & Arctic Ancient',
    'Mesoamerican & Caribbean Ancient',
    'Andean Ancient',
    'South American Lowland & Cone',
  ]);

  it('classifies colonial/settler/admixed cohorts cleanly via isPost1492ColonialOrAdmixed and preserves all genuine Indigenous cohorts plus modern_1900/modern_2026 composites', async () => {
    assert.equal(typeof g25Index.isPost1492ColonialOrAdmixed, 'function');
    assert.equal(typeof g25Index.filterIndigenousModernPopulations, 'function');
    assert.equal(
      worldScopes.WORLD_SCOPE_BY_ID.americas.modernParentOrder.includes('Americas Post-1492 Admixed'),
      false,
      'WORLD_SCOPES americas.modernParentOrder must exclude Americas Post-1492 Admixed',
    );

    const allShardMod = [];
    for (const sc of REGIONAL_SCOPES) {
      const sh = await corpusShards.loadRegionShard(sc);
      allShardMod.push(...sh.modernPopulations);
    }
    const byId = new Map([...datasets.MODERN_POPULATIONS, ...allShardMod].map(p => [p.id, p]));

    // Confirmed post-1492 settler, colonial, diaspora, and admixed cohorts must return true
    for (const id of [
      'xmod_anglo_american',
      'xmod_anglo_american_texas',
      'xmod_anglo_canadian_newfoundland_and_labrador',
      'xmod_irish_canadian_newfoundland_and_labrador',
      'xmod_french_canadian_quebec_quebecois',
      'xmod_french_american_louisiana_cajun',
      'xmod_african_american',
      'xmod_afro_barbadian',
      'xmod_afro_haitian',
      'xmod_afro_jamaican',
      'xmod_indo_trinidadian',
      'xmod_algonquin_european_mixed',
      'xmod_cree_european_mixed',
      'xmod_mexican_mestizo',
      'xmod_colombian_mestizo',
      'xmod_puerto_rican',
      'xmod_brazilian_branco',
      'xmod_euro_argentine',
      'xmod_german_brazilian',
      'xmod_afrikaner',
      'xmod_anglo_australian',
      'xmod_anglo_new_zealander',
      'xmod_coloured',
      'xmod_baster',
      'm17_united_states_am_114',
      'm17_greenland_am_101',
      'm17_greenland_am_102',
      'xmod_marquesan_nuku_hiva_east_asian_mixed',
      'xmod_marquesan_tahuata_east_asian_mixed',
      'xmod_micronesian_japanese_mixed',
    ]) {
      const pop = byId.get(id);
      assert.ok(pop, `expected cohort ${id} in corpus`);
      assert.equal(
        worldScopes.isPost1492ColonialOrAdmixed(pop),
        true,
        `${id} (${pop.display}) must be classified as post-1492 colonial/admixed`,
      );
    }

    // Genuine Indigenous cohorts across Americas, Oceania, and SSA must return false
    for (const id of [
      'mod_maya',
      'mod_zapotec',
      'mod_quechua',
      'mod_karitiana',
      'mod_athabaskan',
      'xmod_nahua',
      'xmod_mixtec',
      'xmod_pima',
      'xmod_surui',
      'xmod_aymara_bolivia',
      'xmod_chipewyan',
      'xmod_greenlander_east',
      'xmod_greenlander_west',
      'xmod_yukpa',
      'xmod_piapoco',
      'xmod_wichi',
      'xmod_mapuche_huilliche_chile',
      'xmod_australian_aboriginal',
      'mod_papuan',
      'mod_samoan',
      'xmod_tahitian',
      'mod_san',
      'mod_yoruba',
      'mod_xhosa',
    ]) {
      const pop = byId.get(id);
      assert.ok(pop, `expected Indigenous cohort ${id} in corpus`);
      assert.equal(
        worldScopes.isPost1492ColonialOrAdmixed(pop),
        false,
        `Genuine Indigenous cohort ${id} (${pop.display}) must not be excluded`,
      );
    }

    // Filtering an array of only colonial cohorts returns empty; modern_1900 / modern_2026 arrays pass through untouched
    const onlyColonial = worldScopes.filterIndigenousModernPopulations([
      byId.get('xmod_afrikaner'),
      byId.get('xmod_anglo_american'),
    ]);
    assert.equal(onlyColonial.length, 0);

    for (const era of ['modern_1900', 'modern_2026']) {
      const eraPops = POPULATIONS_BY_ERA[era];
      assert.equal(
        worldScopes.filterIndigenousModernPopulations(eraPops),
        eraPops,
        `${era} demographic composite array must pass through filterIndigenousModernPopulations untouched`,
      );
    }
  });

  it('guarantees 100% Indigenous Americas land cells (0 Germanic/European/African/Admixed) on both Americas and Global Hybrid Territories across all 5 source epochs, while preserving modern_1900 and modern_2026', async () => {
    const allShardMod = [];
    const allShardAnc = [];
    for (const sc of REGIONAL_SCOPES) {
      const sh = await corpusShards.loadRegionShard(sc);
      allShardMod.push(...sh.modernPopulations);
      allShardAnc.push(...sh.ancientCohorts);
    }

    function assertPureIndigenousAmericas(res, label) {
      const { bounds, cols, rows, primaryIdx, landMask, groupKeys } = res;
      let amLandCells = 0;
      const violations = [];
      for (let r = 0; r < rows; r++) {
        const lat = bounds.maxLat - (r / (rows - 1)) * (bounds.maxLat - bounds.minLat);
        for (let c = 0; c < cols; c++) {
          const lon = bounds.minLon + (c / (cols - 1)) * (bounds.maxLon - bounds.minLon);
          if (lon < -168 || lon > -33 || lat < -56 || lat > 71) continue;
          const idx = r * cols + c;
          if (!landMask[idx]) continue;
          amLandCells++;
          const winner = primaryIdx[idx] >= 0 ? groupKeys[primaryIdx[idx]] : 'NONE';
          if (
            DISALLOWED_AMERICAS_INDIGENOUS_GROUPS.has(winner) ||
            !ALLOWED_AMERICAS_INDIGENOUS_GROUPS.has(winner)
          ) {
            violations.push(`(${lat.toFixed(1)},${lon.toFixed(1)})=${winner}`);
          }
        }
      }
      assert.ok(amLandCells >= 500, `${label}: expected >= 500 Americas land cells, got ${amLandCells}`);
      assert.deepEqual(
        violations.slice(0, 20),
        [],
        `${label}: found ${violations.length}/${amLandCells} non-Indigenous Americas cells: ${violations.slice(0, 10).join(', ')}`,
      );
    }

    for (const srcEpoch of ['modern', 'medieval', 'migration', 'iron_age', 'copper_bronze']) {
      const amRes = advancedMaps.computeHybridTerritoryMap('modern', srcEpoch, 'americas', {
        worldScope: 'americas',
        extraModern: allShardMod,
        extraAncient: allShardAnc,
        gridSize: { cols: 72, rows: 50 },
      });
      assertPureIndigenousAmericas(amRes, `Americas Indigenous modern/${srcEpoch}`);

      const glRes = advancedMaps.computeHybridTerritoryMap('modern', srcEpoch, 'world', {
        worldScope: 'global',
        extraModern: allShardMod,
        extraAncient: allShardAnc,
        gridSize: { cols: 120, rows: 72 },
      });
      assertPureIndigenousAmericas(glRes, `Global Indigenous modern/${srcEpoch}`);

      // Also verify Australia/NZ has zero Germanic cells in Global Indigenous modern/modern
      if (srcEpoch === 'modern') {
        let nzAusGer = 0;
        for (let r = 0; r < glRes.rows; r++) {
          const lat = glRes.bounds.maxLat - (r / (glRes.rows - 1)) * (glRes.bounds.maxLat - glRes.bounds.minLat);
          for (let c = 0; c < glRes.cols; c++) {
            const lon = glRes.bounds.minLon + (c / (glRes.cols - 1)) * (glRes.bounds.maxLon - glRes.bounds.minLon);
            if (lon < 112 || lon > 180 || lat < -48 || lat > -10) continue;
            const idx = r * glRes.cols + c;
            if (!glRes.landMask[idx]) continue;
            const w = glRes.primaryIdx[idx] >= 0 ? glRes.groupKeys[glRes.primaryIdx[idx]] : 'NONE';
            if (w === 'Germanic') nzAusGer++;
          }
        }
        assert.equal(nzAusGer, 0, 'Global Indigenous modern Australia/NZ must have 0 Germanic cells');
      }
    }

    // Distance Heatmap (Dutch target) stays cold (> 0.40) across 100% of Americas and Greenland
    const dutchVec = datasets.MODERN_POPULATIONS.find(p => p.id === 'mod_dutch').coords;
    const kWorld = kriging.computeEpochKrigingHeatmap(dutchVec, 'modern', 'world', 0.12, {
      extraModern: allShardMod,
      gridSize: { cols: 144, rows: 90 },
    });
    let minDutchAmDist = Infinity;
    for (let r = 0; r < kWorld.rows; r++) {
      const lat = kWorld.bounds.maxLat - (r / (kWorld.rows - 1)) * (kWorld.bounds.maxLat - kWorld.bounds.minLat);
      for (let c = 0; c < kWorld.cols; c++) {
        const lon = kWorld.bounds.minLon + (c / (kWorld.cols - 1)) * (kWorld.bounds.maxLon - kWorld.bounds.minLon);
        if (lon < -168 || lon > -33 || lat < -56 || lat > 71) continue;
        const idx = r * kWorld.cols + c;
        if (!kWorld.landMask[idx]) continue;
        if (kWorld.values[idx] < minDutchAmDist) minDutchAmDist = kWorld.values[idx];
      }
    }
    assert.ok(minDutchAmDist > 0.4, `Dutch distance heatmap must stay cold across Americas+Greenland (> 0.40), got ${minDutchAmDist}`);

    // Alternative modern eras (modern_1900 and modern_2026) MUST still show European/African/Admixed demographics in Americas
    for (const era of ['modern_1900', 'modern_2026']) {
      const res = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'world', {
        worldScope: 'global',
        populations: POPULATIONS_BY_ERA[era],
        gridSize: { cols: 120, rows: 72 },
      });
      let gerCells = 0;
      let romCells = 0;
      for (let r = 0; r < res.rows; r++) {
        const lat = res.bounds.maxLat - (r / (res.rows - 1)) * (res.bounds.maxLat - res.bounds.minLat);
        for (let c = 0; c < res.cols; c++) {
          const lon = res.bounds.minLon + (c / (res.cols - 1)) * (res.bounds.maxLon - res.bounds.minLon);
          if (lon < -168 || lon > -33 || lat < -56 || lat > 71) continue;
          const idx = r * res.cols + c;
          if (!res.landMask[idx]) continue;
          const w = res.primaryIdx[idx] >= 0 ? res.groupKeys[res.primaryIdx[idx]] : 'NONE';
          if (w === 'Germanic') gerCells++;
          if (w === 'Romance') romCells++;
        }
      }
      assert.ok(gerCells >= 80, `${era} Global Americas must retain Germanic settler cells (>= 80), got ${gerCells}`);
      assert.ok(romCells >= 60, `${era} Global Americas must retain Romance settler cells (>= 60), got ${romCells}`);
    }

    // F1 regression: Hard barrier exclusion across Atlantic (all Greenland up to lat 83.6, Newfoundland) and Sahul (Western Australia/Perth)
    const yWorldIndig = advancedMaps.computePredominantYdnaMap('modern', 'world', {
      granularity: 'macro',
      extraModern: allShardMod,
      gridSize: { cols: 120, rows: 72 },
    });
    let r1bGreenlandAmericas = 0;
    for (let r = 0; r < yWorldIndig.rows; r++) {
      const lat = yWorldIndig.bounds.maxLat - (r / (yWorldIndig.rows - 1)) * (yWorldIndig.bounds.maxLat - yWorldIndig.bounds.minLat);
      for (let c = 0; c < yWorldIndig.cols; c++) {
        const lon = yWorldIndig.bounds.minLon + (c / (yWorldIndig.cols - 1)) * (yWorldIndig.bounds.maxLon - yWorldIndig.bounds.minLon);
        if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1) continue;
        const idx = r * yWorldIndig.cols + c;
        if (!yWorldIndig.landMask[idx]) continue;
        const winner = yWorldIndig.primaryIdx[idx] >= 0 ? yWorldIndig.cladeKeys[yWorldIndig.primaryIdx[idx]] : 'NONE';
        if (winner === 'R1b') r1bGreenlandAmericas++;
      }
    }
    assert.equal(r1bGreenlandAmericas, 0, 'World Modern Indigenous Predominant Y-DNA must have 0 R1b cells on Greenland/Americas');

    for (const ancEpoch of ['migration', 'iron_age']) {
      const ancWorld = advancedMaps.computeHybridTerritoryMap(ancEpoch, ancEpoch, 'world', {
        worldScope: 'global',
        extraAncient: allShardAnc,
        gridSize: { cols: 120, rows: 72 },
      });
      let euroGreenland = 0;
      let seaAustralia = 0;
      for (let r = 0; r < ancWorld.rows; r++) {
        const lat = ancWorld.bounds.maxLat - (r / (ancWorld.rows - 1)) * (ancWorld.bounds.maxLat - ancWorld.bounds.minLat);
        for (let c = 0; c < ancWorld.cols; c++) {
          const lon = ancWorld.bounds.minLon + (c / (ancWorld.cols - 1)) * (ancWorld.bounds.maxLon - ancWorld.bounds.minLon);
          const idx = r * ancWorld.cols + c;
          if (!ancWorld.landMask[idx]) continue;
          const w = ancWorld.primaryIdx[idx] >= 0 ? ancWorld.groupKeys[ancWorld.primaryIdx[idx]] : 'NONE';
          if (worldGeo.atlanticAmericasBarrierSide(lon, lat) === 1 && (w === 'Germanic' || w === 'Insular Celtic')) {
            euroGreenland++;
          }
          if (ancEpoch === 'iron_age' && lon >= 112 && lon <= 155 && lat >= -44 && lat <= -10 && w.includes('Island SEA')) {
            seaAustralia++;
          }
        }
      }
      assert.equal(euroGreenland, 0, `Global ${ancEpoch} Hybrid Territories must have 0 European cells on Greenland/Americas`);
      assert.equal(seaAustralia, 0, `Global ${ancEpoch} Hybrid Territories must have 0 Island SEA cells on Australia`);
    }

    const rgbWorld = advancedMaps.computeRgbBlendMap('modern', 'migration', 'world', ['Germanic', 'Slavic', 'North American & Arctic Ancient'], {
      metric: 'admixture',
      worldScope: 'global',
      extraModern: allShardMod,
      extraAncient: allShardAnc,
      gridSize: { cols: 120, rows: 72 },
    });
    const nfC = Math.round(((-52.9 - rgbWorld.bounds.minLon) / (rgbWorld.bounds.maxLon - rgbWorld.bounds.minLon)) * (rgbWorld.cols - 1));
    const nfR = Math.round(((rgbWorld.bounds.maxLat - 47.6) / (rgbWorld.bounds.maxLat - rgbWorld.bounds.minLat)) * (rgbWorld.rows - 1));
    const nfGerm = rgbWorld.channelGrids[0][nfR * rgbWorld.cols + nfC];
    assert.ok(nfGerm < 0.01, `World RGB Blend admixture mode must not leak Germanic onto Newfoundland, got ${nfGerm}`);

    // F1 regression: n < 4 evaluateMultiChannelIdw fallback enforces Atlantic barrier when farFieldIdw is true
    const idwBarrierRes = kriging.solveMultiChannelKrigingGrids(
      [
        { lon: -100, lat: 40, values: [1, 0], weight: 1 },
        { lon: 10, lat: 50, values: [0, 1], weight: 1 },
      ],
      2,
      'world',
      { farFieldIdw: true, gridSize: { cols: 36, rows: 24 }, clampMin: 0, clampMax: 1 },
    );
    assert.equal(idwBarrierRes.solverUsed, 'idw_fallback');
    const grnC = Math.round(((-42 - idwBarrierRes.bounds.minLon) / (idwBarrierRes.bounds.maxLon - idwBarrierRes.bounds.minLon)) * (idwBarrierRes.cols - 1));
    const grnR = Math.round(((idwBarrierRes.bounds.maxLat - 72) / (idwBarrierRes.bounds.maxLat - idwBarrierRes.bounds.minLat)) * (idwBarrierRes.rows - 1));
    assert.equal(idwBarrierRes.channelGrids[1][grnR * idwBarrierRes.cols + grnC], 0, 'n < 4 IDW fallback must block cross-Atlantic anchor on Greenland');

    // F2 regression: buildGroupCentroids with addedGroups=['Americas Post-1492 Admixed'] must not shift unrelated Indigenous centroids
    const baseCentroids = solver.buildGroupCentroids('modern', 'parent', {
      worldScope: 'global',
      extraModern: allShardMod,
    });
    const addedCentroids = solver.buildGroupCentroids('modern', 'parent', {
      worldScope: 'global',
      addedGroups: ['Americas Post-1492 Admixed'],
      extraModern: allShardMod,
    });
    assert.ok(addedCentroids.some(c => c.group === 'Americas Post-1492 Admixed'), 'Explicitly added Americas Post-1492 Admixed centroid must be present');
    const baseByGroup = new Map(baseCentroids.map(c => [c.group, c.coords]));
    for (const grp of ['North American & Arctic', 'Oceanian & Papuan', 'Southern African Forager', 'Andean & South American']) {
      const a = baseByGroup.get(grp);
      const b = addedCentroids.find(c => c.group === grp)?.coords;
      assert.ok(a && b, `expected centroid for ${grp}`);
      let sq = 0;
      for (let d = 0; d < a.length; d++) sq += (a[d] - b[d]) ** 2;
      assert.ok(Math.sqrt(sq) < 1e-12, `Adding Americas Post-1492 Admixed must not shift ${grp} centroid (delta=${Math.sqrt(sq)})`);
    }

    // F3 regression: listModernGroups and listEpochGroups('modern') must omit Americas Post-1492 Admixed in Indigenous mode and retain post-1492 groups in modern_1900
    const allModernMerged = [...datasets.MODERN_POPULATIONS, ...allShardMod];
    const amCatalog = worldScopes.listModernGroups('parent', allModernMerged, 'americas');
    const glCatalog = solver.listEpochGroups('modern', 'parent', datasets.ANCIENT_COHORTS, allModernMerged, 'global');
    assert.ok(amCatalog.some(g => g.group === 'North American & Arctic'), 'Indigenous americas catalog must include North American & Arctic');
    assert.equal(amCatalog.some(g => g.group === 'Americas Post-1492 Admixed'), false, 'Indigenous americas listModernGroups must omit Americas Post-1492 Admixed');
    assert.equal(glCatalog.some(g => g.group === 'Americas Post-1492 Admixed'), false, 'Indigenous global listEpochGroups must omit Americas Post-1492 Admixed');
    const era1900Catalog = worldScopes.listModernGroups('parent', POPULATIONS_BY_ERA.modern_1900, 'americas');
    assert.ok(era1900Catalog.some(g => g.group === 'Germanic'), 'modern_1900 americas catalog must retain Germanic composites');
    assert.ok(era1900Catalog.some(g => g.group === 'Romance'), 'modern_1900 americas catalog must retain Romance composites');
    const era1900ExtCatalog = worldScopes.listModernGroups('parent', [...POPULATIONS_BY_ERA.modern_1900, ...allShardMod], 'americas');
    assert.ok(era1900ExtCatalog.some(g => g.group === 'Americas Post-1492 Admixed'), 'shard-enriched modern_1900 americas catalog must retain Americas Post-1492 Admixed');

    // F4 regression: computeMapAncestryPies LRU cache signature must distinguish display and isDemographicComposite changes on identical id/coords
    solver.clearMapPiesCache();
    const samplePop = datasets.MODERN_POPULATIONS.find(p => p.id === 'mod_maya');
    assert.ok(samplePop);
    const popColonialDisplay = { ...samplePop, id: 'cache_probe_1', rawKey: 'Anglo_American', display: 'Anglo-American' };
    const popIndigDisplay = { ...samplePop, id: 'cache_probe_1', rawKey: 'Indigenous_North_American', display: 'Indigenous North American' };
    const popComposite = { ...popColonialDisplay, isDemographicComposite: true };
    const pies1 = solver.computeMapAncestryPies('modern', 'modern', 'americas', { worldScope: 'americas' }, datasets.ANCIENT_COHORTS, [popColonialDisplay]);
    const pies2 = solver.computeMapAncestryPies('modern', 'modern', 'americas', { worldScope: 'americas' }, datasets.ANCIENT_COHORTS, [popIndigDisplay]);
    const pies3 = solver.computeMapAncestryPies('modern', 'modern', 'americas', { worldScope: 'americas' }, datasets.ANCIENT_COHORTS, [popComposite]);
    assert.equal(pies1.length, 0, 'Colonial display entry must be filtered out in Indigenous mode');
    assert.equal(pies2.length, 1, 'Indigenous display entry with same id/coords must not hit stale colonial cache entry');
    assert.equal(pies3.length, 1, 'Demographic composite entry with same id/coords must not hit stale filtered cache entry');

    // R2-F1 regression: atlanticAmericasBarrierSide classifies Eastern Hemisphere (lon > -32) as -1 so Asian anchors never leap onto NE Greenland
    assert.equal(worldGeo.atlanticAmericasBarrierSide(68.4, 48.0), -1, 'Kazakhstan must be Eastern Hemisphere (-1)');
    assert.equal(worldGeo.atlanticAmericasBarrierSide(116.4, 39.9), -1, 'East Asia must be Eastern Hemisphere (-1)');
    assert.equal(worldGeo.atlanticAmericasBarrierSide(151.2, -33.9), -1, 'Australia must be Eastern Hemisphere (-1)');
    assert.equal(worldGeo.atlanticAmericasBarrierSide(-24.0, 72.0), 1, 'NE Greenland must be Americas side (1)');
    assert.equal(worldGeo.atlanticAmericasBarrierSide(-149.5, -17.5), -1, 'Central Pacific Polynesia must be Indo-Pacific (-1), isolated from Americas');

    for (const gran of ['parent', 'subgroup']) {
      const migWorldGrn = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'world', {
        granularity: gran,
        worldScope: 'global',
        extraAncient: allShardAnc,
        gridSize: { cols: 160, rows: 96 },
      });
      let asianGreenland = 0;
      for (let r = 0; r < migWorldGrn.rows; r++) {
        const lat = migWorldGrn.bounds.maxLat - (r / (migWorldGrn.rows - 1)) * (migWorldGrn.bounds.maxLat - migWorldGrn.bounds.minLat);
        for (let c = 0; c < migWorldGrn.cols; c++) {
          const lon = migWorldGrn.bounds.minLon + (c / (migWorldGrn.cols - 1)) * (migWorldGrn.bounds.maxLon - migWorldGrn.bounds.minLon);
          if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1 || lat < 60) continue;
          const idx = r * migWorldGrn.cols + c;
          if (!migWorldGrn.landMask[idx]) continue;
          const w = migWorldGrn.primaryIdx[idx] >= 0 ? migWorldGrn.groupKeys[migWorldGrn.primaryIdx[idx]] : 'NONE';
          if (/Rouran|Tian Shan|Kushan|Turkic|East Asian|Steppe/i.test(w)) asianGreenland++;
        }
      }
      assert.equal(asianGreenland, 0, `Global Migration (${gran}) must have 0 Asian/Steppe cells on Greenland`);
    }

    // R2-F2 regression: solveScalarKrigingGrid decouples Atlantic sides so zero Afro-Eurasian global mean leaks onto Greenland/Patagonia/Americas
    const synthScalar = kriging.solveScalarKrigingGrid(
      [
        { lon: -100, lat: 40, value: 0 },
        { lon: -95, lat: 20, value: 0 },
        { lon: -72, lat: -15, value: 0 },
        { lon: -65, lat: -35, value: 0 },
        { lon: 5, lat: 50, value: 1 },
        { lon: 15, lat: 52, value: 1 },
        { lon: 25, lat: 48, value: 1 },
        { lon: 10, lat: 44, value: 1 },
      ],
      'world',
      { maxScale: 1, clampMax: 1, atlanticBarrier: true, gridSize: { cols: 72, rows: 48 } },
    );
    let amrScalarCells = 0;
    let eurScalarCells = 0;
    for (let r = 0; r < synthScalar.rows; r++) {
      const lat = synthScalar.bounds.maxLat - (r / (synthScalar.rows - 1)) * (synthScalar.bounds.maxLat - synthScalar.bounds.minLat);
      for (let c = 0; c < synthScalar.cols; c++) {
        const idx = r * synthScalar.cols + c;
        if (!synthScalar.landMask[idx]) continue;
        const lon = synthScalar.bounds.minLon + (c / (synthScalar.cols - 1)) * (synthScalar.bounds.maxLon - synthScalar.bounds.minLon);
        const side = worldGeo.atlanticAmericasBarrierSide(lon, lat);
        if (side === 1) {
          amrScalarCells++;
          assert.ok(synthScalar.values[idx] < 1e-5, `Decoupled scalar Kriging leaked onto Americas/Greenland/Patagonia (${lat.toFixed(1)},${lon.toFixed(1)})=${synthScalar.values[idx]}`);
        } else if (side === -1) {
          eurScalarCells++;
          assert.ok(synthScalar.values[idx] > 0.99999, `Decoupled scalar Kriging diluted Eastern Hemisphere (${lat.toFixed(1)},${lon.toFixed(1)})=${synthScalar.values[idx]}`);
        }
      }
    }
    assert.ok(amrScalarCells >= 200 && eurScalarCells >= 400, `Expected global land coverage, got amr=${amrScalarCells}, eur=${eurScalarCells}`);

    // Live World Modern Trait Maps and Y-DNA Kriging must keep all Indigenous Americas/Greenland/Patagonia cells strictly within Americas anchor bounds
    for (const [traitId, maxAmr] of [
      ['slc24a5_light_skin', 0.045],
      ['herc2_blue_eyes', 0.015],
      ['epas1_high_altitude', 0.0085],
      ['adh1b_alcohol_flush', 0.021],
      ['abcc11_dry_earwax', 0.51],
      ['actn3_power_fiber', 0.365],
    ]) {
      const tSurf = traitMaps.computeTraitMapSurface(traitId, 'modern', 'world', {
        extraModern: allShardMod,
        gridSize: { cols: 96, rows: 60 },
      });
      let maxObservedAmr = 0;
      for (let r = 0; r < tSurf.rows; r++) {
        const lat = tSurf.bounds.maxLat - (r / (tSurf.rows - 1)) * (tSurf.bounds.maxLat - tSurf.bounds.minLat);
        for (let c = 0; c < tSurf.cols; c++) {
          const lon = tSurf.bounds.minLon + (c / (tSurf.cols - 1)) * (tSurf.bounds.maxLon - tSurf.bounds.minLon);
          if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1) continue;
          const idx = r * tSurf.cols + c;
          if (!tSurf.landMask[idx]) continue;
          if (tSurf.values[idx] > maxObservedAmr) maxObservedAmr = tSurf.values[idx];
        }
      }
      assert.ok(maxObservedAmr <= maxAmr, `World Modern Trait ${traitId} leaked into Americas/Greenland (max=${maxObservedAmr}, limit=${maxAmr})`);
    }
    for (const [clade, gran, ep] of [
      ['R1b', 'macro', 'modern'],
      ['I1', 'macro', 'modern'],
      ['O', 'macro', 'modern'],
      ['O', 'macro', 'iron_age'],
      ['C1-F3393', 'subclade', 'modern'],
      ['O2-M122', 'subclade', 'modern'],
    ]) {
      const ySurf = haplogroups.computeMultiHaplogroupKriging([clade], ep, gran, 'world', {
        extraModern: allShardMod,
        extraAncient: allShardAnc,
        gridSize: { cols: 96, rows: 60 },
      });
      let maxAmrClade = 0;
      for (let r = 0; r < ySurf.rows; r++) {
        const lat = ySurf.bounds.maxLat - (r / (ySurf.rows - 1)) * (ySurf.bounds.maxLat - ySurf.bounds.minLat);
        for (let c = 0; c < ySurf.cols; c++) {
          const lon = ySurf.bounds.minLon + (c / (ySurf.cols - 1)) * (ySurf.bounds.maxLon - ySurf.bounds.minLon);
          if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1) continue;
          const idx = r * ySurf.cols + c;
          if (!ySurf.landMask[idx]) continue;
          if (ySurf.values[idx] > maxAmrClade) maxAmrClade = ySurf.values[idx];
        }
      }
      assert.ok(maxAmrClade < 1e-4, `World ${ep} Y-DNA ${clade} leaked onto Indigenous Americas/Greenland (max=${maxAmrClade})`);
    }

    // R3-F1 regression: Predominant Y-DNA O channel and RGB Blend Oceanian & Papuan channel must stay 0 across Americas/Greenland
    const oIdx = yWorldIndig.cladeKeys.indexOf('O');
    if (oIdx >= 0) {
      let maxPredOAmr = 0;
      for (let r = 0; r < yWorldIndig.rows; r++) {
        const lat = yWorldIndig.bounds.maxLat - (r / (yWorldIndig.rows - 1)) * (yWorldIndig.bounds.maxLat - yWorldIndig.bounds.minLat);
        for (let c = 0; c < yWorldIndig.cols; c++) {
          const lon = yWorldIndig.bounds.minLon + (c / (yWorldIndig.cols - 1)) * (yWorldIndig.bounds.maxLon - yWorldIndig.bounds.minLon);
          if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1) continue;
          const idx = r * yWorldIndig.cols + c;
          if (!yWorldIndig.landMask[idx]) continue;
          if (yWorldIndig.channelGrids[oIdx][idx] > maxPredOAmr) maxPredOAmr = yWorldIndig.channelGrids[oIdx][idx];
        }
      }
      assert.ok(maxPredOAmr < 1e-4, `World Modern Predominant Y-DNA O leaked onto Americas/Greenland (max=${maxPredOAmr})`);
    }
    const rgbOceania = advancedMaps.computeRgbBlendMap(
      'modern',
      'modern',
      'world',
      ['Oceanian & Papuan', 'Germanic', 'North American & Arctic'],
      { metric: 'admixture', extraModern: allShardMod, gridSize: { cols: 72, rows: 45 } },
    );
    let maxOceaniaAmr = 0;
    for (let r = 0; r < rgbOceania.rows; r++) {
      const lat = rgbOceania.bounds.maxLat - (r / (rgbOceania.rows - 1)) * (rgbOceania.bounds.maxLat - rgbOceania.bounds.minLat);
      for (let c = 0; c < rgbOceania.cols; c++) {
        const lon = rgbOceania.bounds.minLon + (c / (rgbOceania.cols - 1)) * (rgbOceania.bounds.maxLon - rgbOceania.bounds.minLon);
        if (worldGeo.atlanticAmericasBarrierSide(lon, lat) !== 1) continue;
        const idx = r * rgbOceania.cols + c;
        if (!rgbOceania.landMask[idx]) continue;
        if (rgbOceania.channelGrids[0][idx] > maxOceaniaAmr) maxOceaniaAmr = rgbOceania.channelGrids[0][idx];
      }
    }
    assert.ok(maxOceaniaAmr < 1e-3, `World RGB Blend Oceanian & Papuan leaked onto Americas/Greenland (max=${maxOceaniaAmr})`);

    // R2-F3 regression: explicit opt-in addedGroups=['Americas Post-1492 Admixed'] and RGB Blend channels stay live while Indigenous targets stay pure
    const admixedCentroid = addedCentroids.find(c => c.group === 'Americas Post-1492 Admixed');
    assert.ok(admixedCentroid, 'expected Americas Post-1492 Admixed centroid from buildGroupCentroids');
    const synthTarget = {
      ...samplePop,
      id: 'optin_probe_target',
      rawKey: 'OptIn_Probe_Target',
      display: 'OptIn Probe Target',
      coords: admixedCentroid.coords,
    };
    const optInPies = solver.computeMapAncestryPies(
      'modern',
      'modern',
      'world',
      { worldScope: 'global', addedGroups: ['Americas Post-1492 Admixed'], extraModern: allShardMod, knownGroupPinning: false },
      datasets.ANCIENT_COHORTS,
      [synthTarget],
    );
    const probePie = optInPies.find(p => p.id === 'optin_probe_target');
    assert.ok(probePie, 'expected optin_probe_target in opt-in pie result');
    const admixedShare = probePie.slices.find(s => s.key === 'Americas Post-1492 Admixed')?.share ?? 0;
    assert.ok(admixedShare > 0.95, `Opt-in Americas Post-1492 Admixed centroid must solve on exact centroid target (> 0.95), got ${admixedShare}`);

    for (const metric of ['affinity', 'admixture']) {
      const rgbOptIn = advancedMaps.computeRgbBlendMap(
        'modern',
        'modern',
        'world',
        ['Americas Post-1492 Admixed', 'Germanic', 'North American & Arctic'],
        {
          metric,
          populations: metric === 'admixture' ? [...datasets.MODERN_POPULATIONS, synthTarget] : datasets.MODERN_POPULATIONS,
          extraModern: allShardMod,
          knownGroupPinning: false,
          gridSize: { cols: 48, rows: 30 },
        },
      );
      let maxAdmixedCh = 0;
      for (let i = 0; i < rgbOptIn.channelGrids[0].length; i++) {
        if (rgbOptIn.landMask[i] && rgbOptIn.channelGrids[0][i] > maxAdmixedCh) {
          maxAdmixedCh = rgbOptIn.channelGrids[0][i];
        }
      }
      if (metric === 'admixture') {
        const probePt = rgbOptIn.points.find(p => p.id === 'optin_probe_target');
        assert.ok(probePt && probePt.channelShares[0] > 0.95, `RGB Blend (admixture) probe target share must exceed 0.95, got ${probePt?.channelShares?.[0]}`);
      }
      assert.ok(maxAdmixedCh > 0.1, `RGB Blend (${metric}) explicit Americas Post-1492 Admixed channel must be live (> 0.1), got ${maxAdmixedCh}`);
    }

    // R3-F2 regression: computeMigrationFlow preserves explicit opt-in Americas Post-1492 Admixed centroid synthesis
    const migOptIn = migration.computeMigrationFlow(
      'medieval',
      'modern',
      { kind: 'ancestry', group: 'Americas Post-1492 Admixed', sourceBasis: 'modern' },
      'americas',
      { extraAncient: allShardAnc, extraModern: allShardMod, gridSize: { cols: 48, rows: 32 } },
    );
    let maxMigOptIn = 0;
    for (let i = 0; i < migOptIn.fromValues.length; i++) {
      if (migOptIn.landMask[i]) {
        if (migOptIn.fromValues[i] > maxMigOptIn) maxMigOptIn = migOptIn.fromValues[i];
        if (migOptIn.toValues[i] > maxMigOptIn) maxMigOptIn = migOptIn.toValues[i];
      }
    }
    assert.ok(maxMigOptIn > 0.2, `computeMigrationFlow explicit Americas Post-1492 Admixed opt-in must produce non-zero surface (> 0.2), got ${maxMigOptIn}`);
  });
});

describe('v1.12.2 Pass-2 Blind Visual Cartographic & Scientific Fixes (All 5 Engine Defects + Africa Scope Label)', () => {
  function sampleHybridCell(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, secondaryIdx, primaryShare, secondaryShare, landMask, groupKeys, channelGrids } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const idx = r * cols + c;
    const shares = {};
    for (let k = 0; k < groupKeys.length; k++) {
      shares[groupKeys[k]] = channelGrids[k][idx];
    }
    return {
      land: landMask[idx],
      primary: primaryIdx[idx] >= 0 ? groupKeys[primaryIdx[idx]] : 'NONE',
      secondary: secondaryIdx[idx] >= 0 ? groupKeys[secondaryIdx[idx]] : null,
      primaryShare: primaryShare[idx],
      secondaryShare: secondaryShare[idx],
      shares,
    };
  }

  function sampleTerrCell(res, lat, lon) {
    const { bounds, cols, rows, groupIndexGrid, groups } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const g = groupIndexGrid[r * cols + c];
    return g >= 0 ? groups[g].label : 'NONE';
  }

  it('Fix 1: Enforces support-radius void masking and sea-crossing resistance across Americas, Global, Europe (!includePeriphery), and SSA Hybrid Territories', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const allMod = extendedCorpus.EXTENDED_MODERN_POPULATIONS;

    // 1a. Americas & Global Iron Age / Migration: Greenland, Quebec, Ohio NEVER Mesoamerican/Caribbean; US SW NEVER Andean Ancient
    for (const [scope, reg] of [['americas', 'americas'], ['global', 'world']]) {
      for (const ep of ['iron_age', 'migration']) {
        const res = advancedMaps.computeHybridTerritoryMap(ep, ep, reg, {
          worldScope: scope,
          extraAncient: allAnc,
        });
        for (const [place, lat, lon] of [['Greenland', 64.2, -51.7], ['Quebec', 50.0, -70.0], ['Ohio', 40.0, -83.0]]) {
          const cell = sampleHybridCell(res, lat, lon);
          assert.equal(
            /Mesoamerican|Caribbean|Taino/i.test(cell.primary),
            false,
            `${scope}/${ep} ${place} must never be Mesoamerican/Caribbean (got ${cell.primary})`,
          );
          assert.ok(
            cell.primary === 'NONE' || /North American/i.test(cell.primary),
            `${scope}/${ep} ${place} must be masked NONE or Indigenous North American (got ${cell.primary})`,
          );
        }
        const swCell = sampleHybridCell(res, 35.0, -105.0);
        assert.notEqual(swCell.primary, 'Andean Ancient', `${scope}/${ep} California/Texas must never be Andean Ancient`);
      }
    }

    // 1b. Europe Hybrid Territories with includePeriphery=false cleanly masks North Africa and Levant while preserving Iberia/Sicily/Crete/Cyprus/Anatolia
    for (const [ep, basis] of [['modern', 'migration'], ['migration', 'migration'], ['iron_age', 'iron_age']]) {
      const res = advancedMaps.computeHybridTerritoryMap(ep, basis, 'europe', {
        worldScope: 'europe',
        includePeriphery: false,
        extraAncient: allAnc,
        extraModern: ep === 'modern' ? allMod : undefined,
      });
      for (const [place, lat, lon] of [['Morocco', 33.5, -7.5], ['Tunisia North', 36.0, 9.5], ['Tunisia South', 33.0, 10.0], ['Syria', 35.5, 38.0]]) {
        const cell = sampleHybridCell(res, lat, lon);
        assert.equal(cell.primary, 'NONE', `europe/${ep} (!includePeriphery) ${place} must be masked NONE (got ${cell.primary})`);
        assert.equal(cell.land, 0, `europe/${ep} (!includePeriphery) ${place} landMask must be 0`);
      }
      for (const [place, lat, lon] of [['Cadiz', 36.5, -6.2], ['Sicily', 37.5, 14.0], ['Crete', 35.2, 24.9], ['Cyprus', 35.0, 33.2], ['Ankara', 39.9, 32.9]]) {
        const cell = sampleHybridCell(res, lat, lon);
        assert.notEqual(cell.primary, 'NONE', `europe/${ep} (!includePeriphery) must preserve ${place}`);
      }
      for (const lbl of res.labels) {
        assert.equal(
          worldGeo.isNonEuropeanMedShore(lbl.lon, lbl.lat),
          false,
          `europe/${ep} (!includePeriphery) emitted label "${lbl.label}" on non-European shore (${lbl.lat}, ${lbl.lon})`,
        );
      }
    }

    // 1c. Global IA & Migration: Western Sahara/Mauritania and Senegal NEVER Iberian; Tunisia/Libya NEVER Late Antique Anatolia or Italic Roman
    for (const ep of ['iron_age', 'migration']) {
      const gl = advancedMaps.computeHybridTerritoryMap(ep, ep, 'world', {
        worldScope: 'global',
        extraAncient: allAnc,
      });
      assert.notEqual(sampleHybridCell(gl, 20.0, -14.0).primary, 'Iberian', `global/${ep} Mauritania must never be Iberian`);
      assert.notEqual(sampleHybridCell(gl, 14.7, -17.0).primary, 'Iberian', `global/${ep} Senegal must never be Iberian`);
      const libya = sampleHybridCell(gl, 32.0, 13.0).primary;
      assert.notEqual(libya, 'Late Antique Anatolia', `global/${ep} Libya must never be Late Antique Anatolia`);
      assert.notEqual(libya, 'Italic Roman', `global/${ep} Libya must never be Italic Roman`);
    }

    // 1c-bis. Review Finding 1: Bahamas islands east of Straits of Florida (-79.55W) stay Caribbean (-1), never bleeding onto Florida or Georgia in Medieval Americas/Global
    for (const [scope, reg] of [['americas', 'americas'], ['global', 'world']]) {
      const medRes = advancedMaps.computeHybridTerritoryMap('medieval', 'medieval', reg, {
        worldScope: scope,
        extraAncient: allAnc,
      });
      for (const [place, lat, lon] of [['Miami FL', 25.8, -80.2], ['Orlando FL', 28.5, -81.4], ['Jacksonville FL', 30.3, -81.7], ['Georgia US', 32.5, -83.5]]) {
        const cell = sampleHybridCell(medRes, lat, lon);
        assert.equal(
          /Mesoamerican|Caribbean|Taino|Andean/i.test(cell.primary),
          false,
          `${scope}/medieval ${place} must never bleed Caribbean or Andean from Bahamas (got ${cell.primary})`,
        );
        assert.equal(
          Boolean(cell.secondary && /Mesoamerican|Caribbean|Taino|Andean/i.test(cell.secondary)),
          false,
          `${scope}/medieval ${place} must not hybrid-stripe Caribbean or Andean from Bahamas (got ${cell.secondary})`,
        );
      }
    }
    assert.equal(worldGeo.caribbeanNorthAmericaBarrierSide(-77.35, 25.05), -1, 'Bahamas New Providence must be Caribbean (-1)');
    assert.equal(worldGeo.caribbeanNorthAmericaBarrierSide(-80.2, 25.8), 1, 'Miami Florida must be North America (+1)');

    // 1c-ter. Review Finding 2: Levantine overland continuity (Beirut/Sidon/Tyre/Jerusalem stay unsplit at medSide 0 -> Levantine IA in MENA IA; Sidon masked on europe !includePeriphery)
    assert.equal(worldGeo.crossesBiogeographicBarrier(35.5, 33.89, 35.2, 33.27, 'mena'), false, 'Beirut to Tyre overland must not cross sea barrier');
    assert.equal(worldGeo.crossesBiogeographicBarrier(35.37, 33.56, 35.21, 31.77, 'mena'), false, 'Sidon to Jerusalem overland must not cross sea barrier');
    assert.equal(worldGeo.isNonEuropeanMedShore(35.38, 33.46), true, 'Sidon Lebanon must be masked on non-periphery Europe');
    assert.equal(worldGeo.isNonEuropeanMedShore(34.59, 35.7), false, 'Eastern Cyprus Cape Andreas must remain preserved on Europe');
    const menaIa = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'mena', {
      worldScope: 'mena',
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(menaIa, 33.79, 35.5).primary, 'Levantine IA', 'MENA Iron Age Beirut must be Levantine IA');
    assert.equal(sampleHybridCell(menaIa, 33.42, 35.5).primary, 'Levantine IA', 'MENA Iron Age Sidon/Tyre must be Levantine IA');
    const medEuNoPeriph = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'mediterranean', {
      worldScope: 'europe',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(medEuNoPeriph, 33.46, 35.38).primary, 'NONE', 'Europe !includePeriphery on Mediterranean viewport must mask Sidon');

    // 1c-quater. Pass-2 Review Finding 1 (SPD per-barrier-subset Dual Kriging): zero Eastern Med / MENA / Gibraltar / Mandalay inversions
    const glIaSpd = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(glIaSpd, 39.4, 33.5).primary, 'Anatolian IA', 'Global IA Ankara must be Anatolian IA (not inverted Levantine)');
    assert.equal(sampleHybridCell(glIaSpd, 38.3, 31.7).primary, 'Anatolian IA', 'Global IA Konya must be Anatolian IA');
    assert.equal(sampleHybridCell(glIaSpd, 31.8, 35.3).primary, 'Levantine IA', 'Global IA Jerusalem must be Levantine IA');
    assert.equal(sampleHybridCell(glIaSpd, 34.0, 37.1).primary, 'Levantine IA', 'Global IA Damascus must be Levantine IA');
    assert.ok(
      (sampleHybridCell(glIaSpd, 29.6, 31.7).shares['North African & Egyptian IA'] ?? 0) >= 0.35,
      'Global IA Cairo must retain strong North African & Egyptian IA share (>= 35%, zero inversion)',
    );
    assert.equal(sampleHybridCell(glIaSpd, 27.0, 17.0).primary, 'North African & Egyptian IA', 'Global IA Libya must be North African & Egyptian IA');

    const menaMigSpd = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(menaMigSpd, 21.1, 30.7).primary, 'Late Antique Egypt & Nile', 'MENA Migration Kulubnarti must be Late Antique Egypt & Nile');
    assert.ok(
      (sampleHybridCell(menaMigSpd, 30.0, 31.2).shares['Late Antique Egypt & Nile'] ?? 0) >= 0.30,
      'MENA Migration Cairo must retain strong Late Antique Egypt & Nile share (>= 30%, zero inversion)',
    );
    assert.equal(sampleHybridCell(menaMigSpd, 33.9, 35.5).primary, 'Byzantine Levant & Arabia', 'MENA Migration Beirut must be Byzantine Levant & Arabia');
    assert.equal(sampleHybridCell(menaMigSpd, 31.8, 35.2).primary, 'Byzantine Levant & Arabia', 'MENA Migration Jerusalem must be Byzantine Levant & Arabia');

    const menaMedSpd = advancedMaps.computeHybridTerritoryMap('medieval', 'medieval', 'mena', {
      worldScope: 'mena',
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(menaMedSpd, 21.1, 30.7).primary, 'Medieval Egypt & Nile', 'MENA Medieval Kulubnarti must be Medieval Egypt & Nile');
    assert.ok(
      (sampleHybridCell(menaMedSpd, 30.0, 31.2).shares['Medieval Egypt & Nile'] ?? 0) >= 0.30,
      'MENA Medieval Cairo must retain strong Medieval Egypt & Nile share (>= 30%, zero inversion)',
    );
    assert.equal(sampleHybridCell(menaMedSpd, 33.9, 35.5).primary, 'Medieval Levant & Arabia', 'MENA Medieval Beirut must be Medieval Levant & Arabia');
    assert.equal(sampleHybridCell(menaMedSpd, 31.8, 35.2).primary, 'Medieval Levant & Arabia', 'MENA Medieval Jerusalem must be Medieval Levant & Arabia');

    const medCbSpd = advancedMaps.computeHybridTerritoryMap('copper_bronze', 'copper_bronze', 'mediterranean', {
      worldScope: 'europe',
      includePeriphery: true,
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(medCbSpd, 36.14, -5.35).primary, 'Iberian BA', 'Mediterranean Copper/Bronze Gibraltar must stay Iberian BA');

    const saModSpd = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'south_asia', {
      worldScope: 'south_asia',
      extraModern: allMod,
    });
    assert.equal(sampleHybridCell(saModSpd, 21.9, 96.1).primary, 'Himalayan & Munda', 'South Asia Modern Mandalay must stay Himalayan & Munda');

    // 1d. SSA Migration Hybrid Territories: unsampled West Africa (Senegal/Ghana/Nigeria) is NOT East African Pastoralist & Cushitic
    const ssaMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'sub_saharan_africa', {
      worldScope: 'sub_saharan_africa',
      extraAncient: allAnc,
    });
    for (const [place, lat, lon] of [['Ghana', 10.0, -5.0], ['Senegal', 14.7, -17.0], ['Nigeria', 9.0, 7.0]]) {
      const cell = sampleHybridCell(ssaMig, lat, lon);
      assert.notEqual(cell.primary, 'East African Pastoralist & Cushitic', `SSA Migration ${place} must not extrapolate East African Pastoralist`);
      assert.equal(cell.primary, 'NONE', `SSA Migration unsampled ${place} must be cleanly masked NONE`);
    }
    assert.equal(sampleHybridCell(ssaMig, 0.0, 36.0).primary, 'East African Pastoralist & Cushitic', 'SSA Migration sampled Kenya preserved');
  });

  it('Fix 2: Enforces continuous Pamir-Karakoram-Himalaya barrier with 0% Himalayan IA in coastal Balochistan/Oman and smooth central Pakistan transition', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    for (const ep of ['iron_age', 'migration']) {
      const sa = advancedMaps.computeHybridTerritoryMap(ep, ep, 'south_asia', {
        worldScope: 'south_asia',
        extraAncient: allAnc,
      });
      const bal = sampleHybridCell(sa, 25.5, 64.0);
      const oman = sampleHybridCell(sa, 23.0, 58.5);
      assert.equal(bal.shares['Himalayan IA'] ?? 0, 0, `South Asia ${ep} coastal Balochistan must have 0% Himalayan IA`);
      assert.equal(oman.shares['Himalayan IA'] ?? 0, 0, `South Asia ${ep} Oman must have 0% Himalayan IA`);
      assert.equal(oman.primary, 'NONE', `South Asia ${ep} Oman must be masked NONE`);

      // Verify smooth non-oscillating transition across Central Pakistan (lat=30, lon=66..76) with < 3% Himalayan IA
      const prevShares = [];
      for (let lon = 66; lon <= 76; lon += 1) {
        const cell = sampleHybridCell(sa, 30.0, lon);
        assert.ok((cell.shares['Himalayan IA'] ?? 0) < 0.03, `South Asia ${ep} central Pakistan (30, ${lon}) Himalayan share too high: ${cell.shares['Himalayan IA']}`);
        prevShares.push(cell.primaryShare);
      }
      // Verify no abrupt single-degree sawtooth jump > 0.35 across central Pakistan
      for (let i = 1; i < prevShares.length; i++) {
        assert.ok(
          Math.abs(prevShares[i] - prevShares[i - 1]) < 0.35,
          `South Asia ${ep} sawtooth jump across central Pakistan: ${prevShares.join(', ')}`,
        );
      }
    }
  });

  it('Fix 3: Unifies Global Iron Age Anatolian taxonomy to strictly one parent group (Anatolian IA) and zero self-hybrids', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const glIaParent = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'world', {
      granularity: 'parent',
      worldScope: 'global',
      extraAncient: allAnc,
    });
    const anatParentGroups = glIaParent.groupKeys.filter(g => /anatol/i.test(g));
    assert.deepEqual(anatParentGroups, ['Anatolian IA'], `Expected strictly 1 Global IA Anatolian parent group, got ${JSON.stringify(anatParentGroups)}`);
    assert.equal(
      glIaParent.hybridZones.some(z => /anatol/i.test(z.primaryKey) && /anatol/i.test(z.secondaryKey)),
      false,
      'Global IA must have 0 Anatolian/Anatolian self-hybrid zones',
    );

    const glIaSub = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'world', {
      granularity: 'subgroup',
      worldScope: 'global',
      extraAncient: allAnc,
    });
    const anatSubGroups = glIaSub.groupKeys.filter(g => /anatol/i.test(g));
    assert.deepEqual(anatSubGroups, ['Anatolian IA & Hellenistic'], `Expected strictly 1 Global IA Anatolian subgroup, got ${JSON.stringify(anatSubGroups)}`);
  });

  it('Fix 4: Enforces Sea of Japan / Korea Strait / La Perouse Strait isolation for Medieval Japan', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const eaMedTerr = territories.computePeopleGroupTerritories('medieval', 'parent', 'east_asia', {
      worldScope: 'east_asia',
      extraAncient: allAnc,
    });
    assert.notEqual(sampleTerrCell(eaMedTerr, 46.0, 136.0), 'Medieval Japan', 'Russian Primorye must never be Medieval Japan');
    assert.notEqual(sampleTerrCell(eaMedTerr, 43.5, 133.0), 'Medieval Japan', 'Vladivostok Primorye must never be Medieval Japan');
    assert.notEqual(sampleTerrCell(eaMedTerr, 50.0, 143.0), 'Medieval Japan', 'Sakhalin must never be Medieval Japan');
    assert.equal(sampleTerrCell(eaMedTerr, 35.7, 139.0), 'Medieval Japan', 'Honshu Tokyo must be Medieval Japan');
    assert.equal(sampleTerrCell(eaMedTerr, 33.2, 130.8), 'Medieval Japan', 'Kyushu must be Medieval Japan');
    const jpEntry = eaMedTerr.groups.find(g => g.label === 'Medieval Japan');
    assert.ok(jpEntry && jpEntry.centroidLat >= 32 && jpEntry.centroidLat <= 41 && jpEntry.centroidLon >= 132 && jpEntry.centroidLon <= 141,
      `Medieval Japan label centroid must sit on Japanese Archipelago, got (${jpEntry?.centroidLat}, ${jpEntry?.centroidLon})`);

    const eaMedHyb = advancedMaps.computeHybridTerritoryMap('medieval', 'medieval', 'east_asia', {
      worldScope: 'east_asia',
      extraAncient: allAnc,
    });
    assert.notEqual(sampleHybridCell(eaMedHyb, 46.0, 136.0).primary, 'Medieval Japan', 'Hybrid Primorye must never be Medieval Japan');
    assert.notEqual(sampleHybridCell(eaMedHyb, 50.0, 143.0).primary, 'Medieval Japan', 'Hybrid Sakhalin must never be Medieval Japan');
    assert.equal(sampleHybridCell(eaMedHyb, 35.7, 139.0).primary, 'Medieval Japan', 'Hybrid Honshu must be Medieval Japan');

    // Pass-2 Review Finding 2: East China Sea / Taiwan Strait seal keeps Medieval Japan & Jomon strictly off Taiwan and Mainland China
    for (const [place, lat, lon] of [
      ['Taipei Taiwan', 25.0, 121.5],
      ['Kaohsiung Taiwan', 22.6, 120.3],
      ['Fuzhou China', 26.1, 119.3],
      ['Wenzhou China', 28.0, 120.7],
      ['Hangzhou China', 30.3, 120.2],
      ['Wuhan China', 30.6, 114.3],
      ['Shijiazhuang China', 38.0, 114.5],
    ]) {
      assert.notEqual(sampleTerrCell(eaMedTerr, lat, lon), 'Medieval Japan', `Territories ${place} must never be Medieval Japan`);
      assert.notEqual(sampleHybridCell(eaMedHyb, lat, lon).primary, 'Medieval Japan', `Hybrid ${place} must never be Medieval Japan`);
      assert.notEqual(sampleHybridCell(eaMedHyb, lat, lon).secondary, 'Medieval Japan', `Hybrid ${place} must never hybridize with Medieval Japan`);
    }
    const glCb = advancedMaps.computeHybridTerritoryMap('copper_bronze', 'copper_bronze', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    });
    assert.notEqual(sampleHybridCell(glCb, 30.3, 120.2).primary, 'Jomon & Japanese Archipelago', 'Global CB Hangzhou must never be Jomon');
    assert.notEqual(sampleHybridCell(glCb, 28.0, 120.7).primary, 'Jomon & Japanese Archipelago', 'Global CB Wenzhou must never be Jomon');

    // Pass-3 Review Finding 1: computePeopleGroupTerritories enforces all 8 biogeographic barriers + non-European Med shore masking
    const amMedTerr = territories.computePeopleGroupTerritories('medieval', 'parent', 'americas', {
      worldScope: 'americas',
      extraAncient: allAnc,
    });
    for (const [city, lat, lon] of [['Orlando FL', 28.5, -81.4], ['Tampa FL', 27.9, -82.5], ['Jacksonville FL', 30.3, -81.7]]) {
      assert.notEqual(sampleTerrCell(amMedTerr, lat, lon), 'Mesoamerican & Caribbean Ancient', `Territories americas/medieval ${city} must not bleed across Straits of Florida`);
    }
    const saIaTerr = territories.computePeopleGroupTerritories('iron_age', 'parent', 'south_asia', {
      worldScope: 'south_asia',
      extraAncient: allAnc,
    });
    for (const [city, lat, lon] of [['Delhi', 28.6, 77.2], ['Lucknow', 26.8, 80.9], ['Patna', 25.6, 85.1]]) {
      assert.notEqual(sampleTerrCell(saIaTerr, lat, lon), 'Himalayan IA', `Territories south_asia/iron_age ${city} must not bleed Himalayan IA`);
    }
    const glIaTerr = territories.computePeopleGroupTerritories('iron_age', 'parent', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    });
    assert.notEqual(sampleTerrCell(glIaTerr, -3.5, 136.0), 'Island SEA & Taiwan Ancient', 'Territories global/iron_age West Papua must not bleed Island SEA');
    assert.notEqual(sampleTerrCell(glIaTerr, -12.5, 131.0), 'Island SEA & Taiwan Ancient', 'Territories global/iron_age Darwin must not bleed Island SEA');
    const euMigTerrNoPeriph = territories.computePeopleGroupTerritories('migration', 'parent', 'europe', {
      worldScope: 'europe',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    assert.equal(sampleTerrCell(euMigTerrNoPeriph, 35.5, 38.0), 'NONE', 'Territories europe/migration (!includePeriphery) must mask Syria');
    assert.equal(sampleTerrCell(euMigTerrNoPeriph, 33.9, 35.5), 'NONE', 'Territories europe/migration (!includePeriphery) must mask Lebanon');

    // Pass-3 Review Finding 2: solveMultiChannelKrigingGrids (farFieldIdw: true) reports solverUsed === 'idw_fallback' when all LU solves overflow/fail
    const overflowRes = kriging.solveMultiChannelKrigingGrids(
      [
        { lon: 5, lat: 50, values: [1e308], weight: 1 },
        { lon: 10, lat: 51, values: [-1e308], weight: 1 },
        { lon: 15, lat: 49, values: [1e308], weight: 1 },
        { lon: 20, lat: 52, values: [-1e308], weight: 1 },
      ],
      1,
      'europe',
      { farFieldIdw: true, gridSize: { cols: 12, rows: 8 }, clampMin: -1e308, clampMax: 1e308 },
    );
    assert.equal(overflowRes.solverUsed, 'idw_fallback', 'farFieldIdw all-LU-failure fallback must report solverUsed = idw_fallback');
  });

  it('Fix 5 & Fix 6: Regularizes Romania (< 15% Baltic), 1900 Warsaw (Slavic >= 72%), East Asia Migration Tibet/Qinghai, Americas Patagonia (>= 60%), and Africa scope label', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const allMod = extendedCorpus.EXTENDED_MODERN_POPULATIONS;

    // 5a. Modern & 2026 Romania: < 15% Baltic, modeled cleanly as Romance / Slavic / Hellenic & Paleo-Balkan
    const pop2026 = POPULATIONS_BY_ERA.modern_2026;
    for (const [label, pops, extraMod] of [['Modern', datasets.MODERN_POPULATIONS, allMod], ['2026', pop2026, undefined]]) {
      const eu = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'europe', {
        worldScope: 'europe',
        populations: pops,
        extraModern: extraMod,
      });
      for (const [city, lat, lon] of [['Bucharest', 44.4, 26.1], ['Transylvania', 46.5, 24.5]]) {
        const cell = sampleHybridCell(eu, lat, lon);
        assert.ok((cell.shares.Baltic ?? 0) < 0.15, `${label} Romania ${city} Baltic share must be < 15%, got ${cell.shares.Baltic}`);
        assert.notEqual(cell.secondary, 'Baltic', `${label} Romania ${city} must not form Romance/Baltic hybrid`);
      }
      const romPie = eu.points.find(p => p.id === 'mod_romanian');
      assert.ok(romPie, `${label} must include mod_romanian`);
      const baltPie = romPie.slices.find(s => s.key === 'Baltic')?.share ?? 0;
      assert.ok(baltPie < 0.15, `${label} mod_romanian Baltic share must be < 15%, got ${baltPie}`);
    }

    // 5b. 1900 CE Central Poland (Warsaw): Slavic stays dominant at >= 72% on Congress Poland composite with zero Hellenic bullseye
    const pop1900 = POPULATIONS_BY_ERA.modern_1900;
    const eu1900 = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'europe', {
      worldScope: 'europe',
      includePeriphery: false,
      populations: pop1900,
    });
    const warsawPie = eu1900.points.find(p => p.id === 'm1900_eu_congress_poland');
    assert.ok(warsawPie, '1900 Europe must include m1900_eu_congress_poland');
    const warsawSlavic = warsawPie.slices.find(s => s.key === 'Slavic')?.share ?? 0;
    assert.ok(warsawSlavic >= 0.72, `1900 Congress Poland Slavic share must be >= 72%, got ${warsawSlavic}`);
    for (const [city, lat, lon] of [['Warsaw', 52.23, 21.01], ['Lodz', 52.1, 19.3]]) {
      const cell = sampleHybridCell(eu1900, lat, lon);
      assert.equal(cell.primary, 'Slavic', `1900 ${city} must be Slavic, got ${cell.primary}`);
      assert.ok((cell.shares['Hellenic & Paleo-Balkan'] ?? 0) < 0.15, `1900 ${city} must not have Hellenic bullseye`);
    }

    // 5c. East Asia Migration Tibet / Qinghai / Sichuan: Three Kingdoms Korea & Kofun Japan never wins or stripes Tibet/Qinghai/Sichuan
    for (const targetEp of ['migration', 'modern']) {
      const ea = advancedMaps.computeHybridTerritoryMap(targetEp, 'migration', 'east_asia', {
        worldScope: 'east_asia',
        extraAncient: allAnc,
        extraModern: targetEp === 'modern' ? allMod : undefined,
      });
      for (const [place, lat, lon] of [['Tibet', 30.0, 91.0], ['Qinghai', 35.0, 98.0], ['Sichuan', 30.5, 104.0]]) {
        const cell = sampleHybridCell(ea, lat, lon);
        assert.notEqual(cell.primary, 'Three Kingdoms Korea & Kofun Japan', `EA ${targetEp}/mig ${place} must not be Korea/Japan`);
        assert.notEqual(cell.secondary, 'Three Kingdoms Korea & Kofun Japan', `EA ${targetEp}/mig ${place} must not hybridize with Korea/Japan`);
      }
    }

    // 5d. Modern Americas Patagonia / Tierra del Fuego / Pampas: South American Lowland & Cone >= 60% across both americas and global scopes
    for (const [scope, reg] of [['americas', 'americas'], ['global', 'world']]) {
      const res = advancedMaps.computeHybridTerritoryMap('modern', 'migration', reg, {
        worldScope: scope,
        knownGroupPinning: true,
        extraAncient: allAnc,
        extraModern: allMod,
      });
      for (const [place, lat, lon] of [['Patagonia', -48.0, -70.0], ['Tierra del Fuego', -54.0, -68.5], ['Pampas', -38.0, -65.0]]) {
        const cell = sampleHybridCell(res, lat, lon);
        assert.equal(cell.primary, 'South American Lowland & Cone', `${scope} Mod/Mig ${place} primary must be South American Lowland & Cone`);
        assert.ok(
          (cell.shares['South American Lowland & Cone'] ?? 0) >= 0.60,
          `${scope} Mod/Mig ${place} South American Lowland & Cone share must be >= 60%, got ${cell.shares['South American Lowland & Cone']}`,
        );
      }
    }

    // 6. User-directed scope label update: sub_saharan_africa displays as "Africa" while preserving internal ID
    const africaScope = worldScopes.getWorldScope('sub_saharan_africa');
    assert.equal(africaScope.id, 'sub_saharan_africa');
    assert.equal(africaScope.label, 'Africa');
    assert.equal(africaScope.shortLabel, 'Africa');
  });
});

describe('v1.12.3 Pass-3 Blind Visual Cartographic & Scientific Fixes (MENA European Exclusion, Caspian Barrier, & Americas Trans-Isthmus Restriction)', () => {
  function sampleHybridCell(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, secondaryIdx, primaryShare, secondaryShare, landMask, groupKeys, channelGrids } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const idx = r * cols + c;
    const shares = {};
    for (let k = 0; k < groupKeys.length; k++) {
      shares[groupKeys[k]] = channelGrids[k][idx];
    }
    return {
      land: landMask[idx],
      primary: primaryIdx[idx] >= 0 ? groupKeys[primaryIdx[idx]] : 'NONE',
      secondary: secondaryIdx[idx] >= 0 ? groupKeys[secondaryIdx[idx]] : null,
      primaryShare: primaryShare[idx],
      secondaryShare: secondaryShare[idx],
      shares,
    };
  }

  function sampleTerrCell(res, lat, lon) {
    const { bounds, cols, rows, groupIndexGrid, groups } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const g = groupIndexGrid[r * cols + c];
    return g >= 0 ? groups[g].label : 'NONE';
  }

  it('Fix 1: Excludes European landmass and northern Caspian steppe on MENA (!includePeriphery) and enforces Caspian Sea water-crossing barrier', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const allMod = extendedCorpus.EXTENDED_MODERN_POPULATIONS;

    // 1a. Direct unit checks on isEuropeanLandOutsideMena and caspianSeaBarrierSide re-exports
    assert.equal(typeof g25Index.isEuropeanLandOutsideMena, 'function');
    assert.equal(typeof g25Index.caspianSeaBarrierSide, 'function');
    assert.equal(worldGeo.isEuropeanLandOutsideMena(Number.NaN, 40.0), false);
    assert.equal(worldGeo.caspianSeaBarrierSide(Number.NaN, 40.0), 0);

    for (const [place, lat, lon] of [
      ['Madrid', 40.4, -3.7],
      ['Gibraltar', 36.14, -5.35],
      ['Rome', 41.9, 12.5],
      ['Sicily', 37.5, 14.0],
      ['Sardinia', 40.0, 9.0],
      ['Athens', 38.0, 23.7],
      ['Central Greece', 39.0, 22.0],
      ['Crete', 35.2, 24.9],
      ['Eastern Crete Zakros', 35.09, 26.25],
      ['Inland Eastern Bulgaria', 42.5, 27.47],
      ['Crimea', 45.0, 34.0],
      ['Western Kazakhstan', 44.5, 52.0],
      ['Northern Kazakhstan Steppe', 44.8, 55.0],
      ['Northern Kazakhstan Steppe High', 47.5, 55.0],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), true, `${place} must be excluded outside MENA`);
    }
    for (const [place, lat, lon] of [
      ['Morocco Casablanca', 33.5, -7.5],
      ['Morocco Tangier', 35.77, -5.8],
      ['Algiers', 36.75, 3.05],
      ['Tunis', 36.85, 10.32],
      ['Bizerte', 37.27, 9.87],
      ['Istanbul', 41.0, 29.0],
      ['Izmir', 38.4, 27.1],
      ['Anatolia', 39.0, 35.0],
      ['Cyprus', 35.0, 33.2],
      ['Damascus', 33.5, 36.3],
      ['Cairo', 30.0, 31.2],
      ['Tehran', 35.7, 51.4],
      ['Tbilisi', 41.7, 44.8],
      ['Baku', 40.4, 49.9],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), false, `${place} must be preserved inside MENA`);
    }

    assert.equal(worldGeo.caspianSeaBarrierSide(49.9, 40.4), -1, 'Baku sits west of Caspian (-1)');
    assert.equal(worldGeo.caspianSeaBarrierSide(48.62, 40.63), -1, 'Shamakhi Azerbaijan sits west of Caspian (-1)');
    assert.equal(worldGeo.caspianSeaBarrierSide(44.8, 41.7), -1, 'Tbilisi sits west of Caspian (-1)');
    assert.equal(worldGeo.caspianSeaBarrierSide(53.0, 40.0), 1, 'Turkmenbashi sits east of Caspian (+1)');
    assert.equal(worldGeo.caspianSeaBarrierSide(51.2, 43.6), 1, 'Mangystau sits east of Caspian (+1)');
    assert.equal(worldGeo.caspianSeaBarrierSide(51.4, 35.7), 0, 'Tehran sits on south overland bridge (0)');
    assert.equal(worldGeo.crossesBiogeographicBarrier(48.62, 40.63, 51.2, 43.6, 'mena'), true, 'Shamakhi to Mangystau crosses Caspian Sea');
    assert.equal(worldGeo.crossesBiogeographicBarrier(48.62, 40.63, 51.2, 43.6, 'world'), true, 'Global Shamakhi to Mangystau crosses Caspian Sea');
    assert.equal(worldGeo.crossesBiogeographicBarrier(48.62, 40.63, 51.4, 35.7, 'mena'), false, 'Shamakhi to Tehran overland south of Caspian');
    assert.equal(worldGeo.crossesBiogeographicBarrier(51.4, 35.7, 58.4, 37.9, 'mena'), false, 'Tehran to Ashgabat overland south/east of Caspian');

    // 1b. MENA Migration Hybrid Territories (includePeriphery=false vs includePeriphery=true counterfactuals)
    const menaMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    const menaMigPeriph = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      extraAncient: allAnc,
    });
    for (const [place, lat, lon] of [
      ['Madrid', 40.4, -3.7],
      ['Rome', 41.9, 12.5],
      ['Central Greece', 39.0, 22.0],
      ['Sicily', 37.5, 14.0],
      ['Crete', 35.2, 24.9],
      ['Inland Eastern Bulgaria', 42.5, 27.47],
      ['Northern Kazakhstan Steppe (44.8, 55.0)', 44.8, 55.0],
      ['Western Kazakhstan Steppe (44.5, 52.0)', 44.5, 52.0],
    ]) {
      const cell = sampleHybridCell(menaMig, lat, lon);
      assert.equal(cell.primary, 'NONE', `mena/migration (!includePeriphery) ${place} must be masked NONE (got ${cell.primary})`);
      assert.equal(cell.land, 0, `mena/migration (!includePeriphery) ${place} landMask must be 0`);
    }
    // Counterfactual check: these exact land cells are populated when includePeriphery=true (proving zero ocean/void false-greens)
    for (const [place, lat, lon] of [
      ['Madrid', 40.4, -3.7],
      ['Rome', 41.9, 12.5],
      ['Central Greece', 39.0, 22.0],
      ['Inland Eastern Bulgaria', 42.5, 27.47],
      ['Western Kazakhstan Steppe (44.5, 52.0)', 44.5, 52.0],
    ]) {
      const periphCell = sampleHybridCell(menaMigPeriph, lat, lon);
      assert.equal(periphCell.land, 1, `counterfactual includePeriphery=true ${place} must be real land`);
      assert.notEqual(periphCell.primary, 'NONE', `counterfactual includePeriphery=true ${place} must be populated`);
    }
    for (const pt of menaMig.points) {
      assert.equal(
        worldGeo.isEuropeanLandOutsideMena(pt.lon, pt.lat),
        false,
        `mena/migration (!includePeriphery) site ${pt.id} (${pt.lat}, ${pt.lon}) must be excluded`,
      );
    }
    for (const lbl of menaMig.labels) {
      assert.equal(
        worldGeo.isEuropeanLandOutsideMena(lbl.lon, lbl.lat),
        false,
        `mena/migration (!includePeriphery) label "${lbl.label}" must not appear outside MENA`,
      );
    }
    const mangystau = sampleHybridCell(menaMig, 43.6, 51.2);
    assert.equal(mangystau.land, 0, 'Mangystau north of 40.5N east of 51E must be masked when includePeriphery=false');
    assert.equal(mangystau.primary, 'NONE', 'Mangystau north of 40.5N east of 51E must be NONE when includePeriphery=false');
    const mangystauPeriph = sampleHybridCell(menaMigPeriph, 43.6, 51.2);
    assert.equal(mangystauPeriph.land, 1, 'Mangystau east of Caspian must remain populated land when includePeriphery=true');
    assert.notEqual(mangystauPeriph.primary, 'NONE', 'Mangystau east of Caspian must be populated when includePeriphery=true');
    assert.notEqual(
      mangystauPeriph.primary,
      'Late Antique Caucasus',
      'Caspian Sea barrier must prevent Caucasus sites from jumping east onto Mangystau',
    );
    for (const [place, lat, lon] of [
      ['Anatolia', 39.0, 35.0],
      ['Western Anatolia Izmir', 38.4, 27.1],
      ['Cyprus', 35.0, 33.2],
      ['Damascus', 33.5, 36.3],
      ['Cairo', 30.0, 31.2],
      ['Tehran', 35.7, 51.4],
      ['Tbilisi', 41.7, 44.8],
      ['Baku', 40.4, 49.9],
      ['Central Morocco Marrakech', 31.6, -8.0],
    ]) {
      const cell = sampleHybridCell(menaMig, lat, lon);
      assert.equal(cell.land, 1, `mena/migration (!includePeriphery) must preserve ${place} landMask`);
      assert.notEqual(cell.primary, 'NONE', `mena/migration (!includePeriphery) must populate ${place}`);
    }

    // 1c. MENA Modern-over-Migration & Copper/Bronze Hybrid Territories plus People Group Territories (!includePeriphery)
    const menaModMig = advancedMaps.computeHybridTerritoryMap('modern', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: allAnc,
      extraModern: allMod,
    });
    const menaModMigPeriph = advancedMaps.computeHybridTerritoryMap('modern', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      extraAncient: allAnc,
      extraModern: allMod,
    });
    for (const [place, lat, lon] of [
      ['Madrid', 40.4, -3.7],
      ['Rome', 41.9, 12.5],
      ['Central Greece', 39.0, 22.0],
      ['Inland Eastern Bulgaria', 42.5, 27.47],
      ['Northern Kazakhstan Steppe (44.8, 55.0)', 44.8, 55.0],
    ]) {
      const cell = sampleHybridCell(menaModMig, lat, lon);
      assert.equal(cell.primary, 'NONE', `mena/modern-over-migration (!includePeriphery) ${place} must be masked NONE`);
      assert.equal(cell.land, 0, `mena/modern-over-migration (!includePeriphery) ${place} landMask must be 0`);
      const periphCell = sampleHybridCell(menaModMigPeriph, lat, lon);
      assert.equal(periphCell.land, 1, `counterfactual mena/modern-over-migration includePeriphery=true ${place} must be real land`);
      assert.notEqual(periphCell.primary, 'NONE', `counterfactual mena/modern-over-migration includePeriphery=true ${place} must be populated`);
    }
    for (const [place, lat, lon] of [
      ['Morocco Casablanca', 33.5, -7.5],
      ['Algiers', 36.5, 3.1],
      ['Tunis', 36.5, 10.0],
      ['Anatolia', 39.0, 35.0],
      ['Damascus', 33.5, 36.3],
      ['Cairo', 30.0, 31.2],
      ['Tehran', 35.7, 51.4],
      ['Tbilisi', 41.7, 44.8],
    ]) {
      const cell = sampleHybridCell(menaModMig, lat, lon);
      assert.equal(cell.land, 1, `mena/modern-over-migration (!includePeriphery) must preserve ${place}`);
      assert.notEqual(cell.primary, 'NONE', `mena/modern-over-migration (!includePeriphery) must populate ${place}`);
    }

    const menaCb = advancedMaps.computeHybridTerritoryMap('copper_bronze', 'copper_bronze', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    assert.equal(sampleHybridCell(menaCb, 40.4, -3.7).primary, 'NONE', 'MENA Copper/Bronze Madrid masked');
    assert.equal(sampleHybridCell(menaCb, 41.9, 12.5).primary, 'NONE', 'MENA Copper/Bronze Rome masked');
    assert.equal(sampleHybridCell(menaCb, 39.0, 22.0).primary, 'NONE', 'MENA Copper/Bronze Greece masked');
    assert.equal(sampleHybridCell(menaCb, 33.5, -7.5).land, 1, 'MENA Copper/Bronze Morocco Casablanca preserved');
    assert.notEqual(sampleHybridCell(menaCb, 33.5, -7.5).primary, 'NONE', 'MENA Copper/Bronze Morocco Casablanca populated');

    const menaMigTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    const sampleTerrMask = (res, lat, lon) => {
      const { bounds, cols, rows, landMask } = res;
      const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
      const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
      return landMask[r * cols + c];
    };
    for (const [place, lat, lon] of [
      ['Madrid', 40.4, -3.7],
      ['Rome', 41.9, 12.5],
      ['Central Greece', 39.0, 22.0],
      ['Inland Eastern Bulgaria', 42.5, 27.47],
      ['Northern Kazakhstan Steppe (44.8, 55.0)', 44.8, 55.0],
    ]) {
      assert.equal(sampleTerrCell(menaMigTerr, lat, lon), 'NONE', `MENA Territories ${place} masked`);
      assert.equal(sampleTerrMask(menaMigTerr, lat, lon), 0, `MENA Territories ${place} landMask must be 0`);
    }
    assert.equal(sampleTerrCell(menaMigTerr, 39.0, 35.0), 'Late Antique Anatolia', 'MENA Territories Anatolia preserved');
    assert.equal(sampleTerrCell(menaMigTerr, 41.7, 44.8), 'Late Antique Caucasus', 'MENA Territories Tbilisi preserved');

    // Empty-input landMask parity on MENA and Europe (!includePeriphery) with includePeriphery=true counterfactuals
    const emptyMenaHyb = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      cohorts: [],
    });
    const emptyMenaHybPeriph = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      cohorts: [],
    });
    assert.equal(sampleHybridCell(emptyMenaHybPeriph, 41.9, 12.5).land, 1, 'Counterfactual empty MENA Hybrid Rome is real land');
    assert.equal(sampleHybridCell(emptyMenaHyb, 41.9, 12.5).land, 0, 'Empty MENA Hybrid masks Rome landMask');
    assert.equal(sampleHybridCell(emptyMenaHyb, 30.0, 31.2).land, 1, 'Empty MENA Hybrid preserves Cairo landMask');

    const emptyEuHyb = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'europe', {
      worldScope: 'europe',
      includePeriphery: false,
      cohorts: [],
    });
    const emptyEuHybPeriph = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'europe', {
      worldScope: 'europe',
      includePeriphery: true,
      cohorts: [],
    });
    for (const [place, lat, lon] of [['Northern Morocco', 34.5, -5.0], ['Syria', 35.5, 38.0]]) {
      assert.equal(sampleHybridCell(emptyEuHybPeriph, lat, lon).land, 1, `Counterfactual empty Europe Hybrid ${place} is real land`);
      assert.equal(sampleHybridCell(emptyEuHyb, lat, lon).land, 0, `Empty Europe Hybrid masks ${place} landMask`);
    }
    assert.equal(sampleHybridCell(emptyEuHyb, 41.9, 12.5).land, 1, 'Empty Europe Hybrid preserves Rome landMask');

    const emptyMenaTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      cohorts: [],
    });
    const emptyMenaTerrPeriph = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      cohorts: [],
    });
    assert.equal(sampleTerrMask(emptyMenaTerrPeriph, 41.9, 12.5), 1, 'Counterfactual empty MENA Territories Rome is real land');
    assert.equal(sampleTerrMask(emptyMenaTerr, 41.9, 12.5), 0, 'Empty MENA Territories masks Rome landMask');
    assert.equal(sampleTerrMask(emptyMenaTerr, 30.0, 31.2), 1, 'Empty MENA Territories preserves Cairo landMask');

    const emptyEuTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'europe', {
      worldScope: 'europe',
      includePeriphery: false,
      cohorts: [],
    });
    const emptyEuTerrPeriph = territories.computePeopleGroupTerritories('migration', 'parent', 'europe', {
      worldScope: 'europe',
      includePeriphery: true,
      cohorts: [],
    });
    const sampleEuTerrMask = (res, lat, lon) => {
      const { bounds, cols, rows, landMask } = res;
      const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
      const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
      return landMask[r * cols + c];
    };
    assert.equal(sampleEuTerrMask(emptyEuTerrPeriph, 35.5, 38.0), 1, 'Counterfactual empty Europe Territories Syria is real land');
    assert.equal(sampleEuTerrMask(emptyEuTerr, 35.5, 38.0), 0, 'Empty Europe Territories masks Syria landMask');
    assert.equal(sampleEuTerrMask(emptyEuTerr, 41.9, 12.5), 1, 'Empty Europe Territories preserves Rome landMask');
  });

  it('Fix 2: Blocks trans-Isthmus South American sources from North American ancient and modern-over-ancient sites and preserves cross-epoch subgroups', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;
    const allMod = extendedCorpus.EXTENDED_MODERN_POPULATIONS;

    assert.equal(typeof g25Index.isTransIsthmusNorthOfPanama, 'function');
    assert.equal(pinning.isTransIsthmusNorthOfPanama(Number.NaN, 36.5), false);
    assert.equal(pinning.isTransIsthmusNorthOfPanama(-119.5, 36.5), true, 'California is north of Panama');
    assert.equal(pinning.isTransIsthmusNorthOfPanama(-79.5, 9.0), true, 'Panama west of Darien Gap');
    assert.equal(pinning.isTransIsthmusNorthOfPanama(-69.64, 10.03), false, 'Venezuela is south/east of Darien Gap');
    assert.equal(pinning.isTransIsthmusNorthOfPanama(-72.5, -13.2), false, 'Peru is in South America');
    assert.equal(pinning.isTransIsthmusNorthOfPanama(-16.6, 28.3), false, 'Canary Islands are Old World');

    for (const [scope, reg] of [['global', 'world'], ['americas', 'americas']]) {
      for (const ep of ['iron_age', 'migration']) {
        const res = advancedMaps.computeHybridTerritoryMap(ep, ep, reg, {
          granularity: 'parent',
          worldScope: scope,
          knownGroupPinning: true,
          extraAncient: allAnc,
        });
        for (const [place, lat, lon] of [
          ['California', 36.5, -119.5],
          ['Nevada', 39.9, -118.5],
          ['Oregon', 44.0, -121.0],
        ]) {
          const cell = sampleHybridCell(res, lat, lon);
          assert.equal(cell.land, 1, `${scope}/${ep} ${place} must remain populated land`);
          assert.equal(
            cell.shares['Andean Ancient'] ?? 0,
            0,
            `${scope}/${ep} ${place} must have 0% Andean Ancient (got ${cell.shares['Andean Ancient']})`,
          );
          assert.equal(
            cell.shares['South American Lowland & Cone'] ?? 0,
            0,
            `${scope}/${ep} ${place} must have 0% South American Lowland & Cone (got ${cell.shares['South American Lowland & Cone']})`,
          );
          assert.equal(
            cell.primary,
            'North American & Arctic Ancient',
            `${scope}/${ep} ${place} primary must be North American & Arctic Ancient (got ${cell.primary})`,
          );
          assert.equal(
            cell.secondary,
            null,
            `${scope}/${ep} ${place} must win cleanly as solid territory (got secondary ${cell.secondary})`,
          );
        }

        for (const [place, lat, lon] of [['Utah', 40.0, -111.5], ['Arizona', 34.0, -111.5]]) {
          const cell = sampleHybridCell(res, lat, lon);
          assert.equal(cell.shares['Andean Ancient'] ?? 0, 0, `${scope}/${ep} ${place} must have 0% Andean Ancient`);
          assert.equal(cell.shares['South American Lowland & Cone'] ?? 0, 0, `${scope}/${ep} ${place} must have 0% South American Lowland & Cone`);
        }

        for (const pt of res.points) {
          if (pt.lon <= -55 && pt.lat >= 23) {
            for (const sl of pt.slices) {
              assert.equal(
                pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(sl.key),
                false,
                `${scope}/${ep} North American site ${pt.id} must not borrow South American group ${sl.key}`,
              );
            }
          }
        }

        const peru = sampleHybridCell(res, -13.2, -72.5);
        assert.equal(peru.primary, 'Andean Ancient', `${scope}/${ep} Peru must remain Andean Ancient`);
        assert.ok((peru.shares['Andean Ancient'] ?? 0) >= 0.75, `${scope}/${ep} Peru Andean Ancient share must be >= 75%`);
      }
    }

    // Modern-over-Iron-Age regression: North American Indigenous modern populations never borrow Andean or SA Lowland
    for (const [scope, reg] of [['global', 'world'], ['americas', 'americas']]) {
      const modIa = advancedMaps.computeHybridTerritoryMap('modern', 'iron_age', reg, {
        granularity: 'parent',
        worldScope: scope,
        extraAncient: allAnc,
        extraModern: allMod,
      });
      for (const [place, lat, lon] of [['New Mexico', 35.0, -106.0], ['Texas', 34.7, -103.0], ['Alaska', 61.5, -125.0]]) {
        const cell = sampleHybridCell(modIa, lat, lon);
        assert.equal(cell.shares['Andean Ancient'] ?? 0, 0, `${scope} modern/iron_age ${place} must have 0% Andean Ancient`);
        assert.equal(cell.shares['South American Lowland & Cone'] ?? 0, 0, `${scope} modern/iron_age ${place} must have 0% South American Lowland & Cone`);
      }
      const ath = modIa.points.find(p => p.id === 'mod_athabaskan');
      assert.ok(ath, `${scope} modern/iron_age must include mod_athabaskan`);
      assert.equal(ath.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)), false, 'mod_athabaskan must not borrow South American ancient sources');
      assert.equal(sampleHybridCell(modIa, -13.2, -72.5).primary, 'Andean Ancient', `${scope} modern/iron_age Peru stays Andean Ancient`);
    }

    // Zero-SA demographic composites north of Panama (e.g. m2026_us_west, m1900_mx_central) also retain 0% South American ancient slices
    const pop1900 = POPULATIONS_BY_ERA.modern_1900;
    const pop2026 = POPULATIONS_BY_ERA.modern_2026;
    const gl1900Mig = solver.computeMapAncestryPies('modern', 'migration', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    }, datasets.ANCIENT_COHORTS, pop1900);
    const mx1900 = gl1900Mig.find(p => p.id === 'm1900_mx_central');
    assert.ok(mx1900, 'global 1900/migration must include m1900_mx_central');
    assert.equal(
      mx1900.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
      false,
      'm1900_mx_central (0% SA constituents) must not borrow South American ancient sources',
    );
    const gl2026Mig = solver.computeMapAncestryPies('modern', 'migration', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    }, datasets.ANCIENT_COHORTS, pop2026);
    const usSocal2026 = gl2026Mig.find(p => p.id === 'm2026_us_socal');
    assert.ok(usSocal2026, 'global 2026/migration must include m2026_us_socal');
    assert.equal(
      usSocal2026.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
      false,
      'm2026_us_socal (0% SA constituents) must not borrow South American ancient sources',
    );
    const usTexas2026 = gl2026Mig.find(p => p.id === 'm2026_us_texas_triangle');
    assert.ok(usTexas2026, 'global 2026/migration must include m2026_us_texas_triangle');
    assert.equal(
      usTexas2026.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
      false,
      'm2026_us_texas_triangle (0% SA constituents) must not borrow South American ancient sources',
    );
    // Composites with documented South American constituents (m1900_caribbean: 5% mod_karitiana) retain SA slices
    const carib1900 = gl1900Mig.find(p => p.id === 'm1900_caribbean');
    assert.ok(carib1900, 'global 1900/migration must include m1900_caribbean');
    assert.equal(
      carib1900.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
      true,
      'm1900_caribbean with real South American constituent must remain unrestricted',
    );

    // Subgroup granularity check: Global Iron Age California & Nevada have 0% South American subgroup shares
    const glIaSub = advancedMaps.computeHybridTerritoryMap('iron_age', 'iron_age', 'world', {
      granularity: 'subgroup',
      worldScope: 'global',
      extraAncient: allAnc,
    });
    for (const [place, lat, lon] of [['California', 36.5, -119.5], ['Nevada', 39.9, -118.5]]) {
      const cell = sampleHybridCell(glIaSub, lat, lon);
      for (const saSub of [
        'Pre-Inca & Moche/Tiwanaku Andes',
        'Late Intermediate & Inca Horizon',
        'Northern Andes (Colombia / Muisca)',
        'Brazil Coastal & Amazonian',
        'Pampas & Patagonian Cone',
      ]) {
        assert.equal(cell.shares[saSub] ?? 0, 0, `global/iron_age subgroup ${place} must have 0% ${saSub}`);
      }
    }

    // Cross-epoch North American subgroup fidelity: Arctic/Beringian and SW/NE subgroups never get forced into California/Great Basin
    const cbOverIaSub = solver.computeMapAncestryPies('copper_bronze', 'iron_age', 'americas', {
      granularity: 'subgroup',
      worldScope: 'americas',
      extraAncient: allAnc,
    });
    const saqqaq = cbOverIaSub.find(p => p.id === 'amr_cb_gl_saqqaq');
    assert.ok(saqqaq, 'copper_bronze over iron_age subgroup must include amr_cb_gl_saqqaq');
    assert.equal(saqqaq.slices[0]?.key, 'Alaska Athabaskan & Beringian', 'Saqqaq must map to Alaska Athabaskan & Beringian');
    assert.ok(saqqaq.distance < 0.08, `Saqqaq fit distance must stay tight (< 0.08), got ${saqqaq.distance}`);

    const iaOverCbSub = solver.computeMapAncestryPies('iron_age', 'copper_bronze', 'americas', {
      granularity: 'subgroup',
      worldScope: 'americas',
      extraAncient: allAnc,
    });
    const dorset = iaOverCbSub.find(p => p.id === 'amr_ia_ca_dorset');
    assert.ok(dorset, 'iron_age over copper_bronze subgroup must include amr_ia_ca_dorset');
    assert.equal(dorset.slices[0]?.key, 'Alaska Athabaskan & Beringian', 'Dorset must map to Alaska Athabaskan & Beringian');
    assert.ok(dorset.distance < 0.08, `Dorset fit distance must stay tight (< 0.08), got ${dorset.distance}`);

    const medOverCbSub = solver.computeMapAncestryPies('medieval', 'copper_bronze', 'americas', {
      granularity: 'subgroup',
      worldScope: 'americas',
      knownGroupPinning: true,
      extraAncient: allAnc,
    });
    const chaco = medOverCbSub.find(p => p.id === 'amr_med_us_chaco');
    assert.ok(chaco, 'medieval over copper_bronze subgroup must include amr_med_us_chaco');
    assert.equal(chaco.slices[0]?.key, 'Southwest & Northeast (Chaco / Wendat)', 'Chaco Canyon must map to Southwest & Northeast (Chaco / Wendat)');

    // Medieval Na-Dene Athabaskan over earlier Paleo-Eskimo subgroup panels stays tight (< 0.05) with 0% Taino
    for (const [scope, reg] of [['global', 'world'], ['americas', 'americas']]) {
      for (const basis of ['copper_bronze', 'iron_age']) {
        const medSub = solver.computeMapAncestryPies('medieval', basis, reg, {
          granularity: 'subgroup',
          worldScope: scope,
          extraAncient: allAnc,
        });
        const athMed = medSub.find(p => p.id === 'amr_med_us_athabaskan');
        assert.ok(athMed, `${scope} medieval/${basis} subgroup must include amr_med_us_athabaskan`);
        assert.ok(athMed.distance < 0.05, `${scope} medieval/${basis} amr_med_us_athabaskan distance must be < 0.05, got ${athMed.distance}`);
        assert.equal(
          athMed.slices.some(s => /Caribbean Ceramic|Taino/i.test(s.key)),
          false,
          `${scope} medieval/${basis} amr_med_us_athabaskan must have 0% Caribbean Ceramic (Taino)`,
        );
        assert.equal(
          athMed.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
          false,
          `${scope} medieval/${basis} amr_med_us_athabaskan must have 0% South American subgroups`,
        );
      }
    }

    // Reverse direction: Paleo-Eskimo targets modeled over Medieval subgroup panels use symmetric 0.30 bound (< 0.10 fit distance)
    for (const [targetEp, cohortId] of [
      ['copper_bronze', 'amr_cb_gl_saqqaq'],
      ['iron_age', 'amr_ia_ca_dorset'],
    ]) {
      const paleoOverMedSub = solver.computeMapAncestryPies(targetEp, 'medieval', 'world', {
        granularity: 'subgroup',
        worldScope: 'global',
        extraAncient: allAnc,
      });
      const pt = paleoOverMedSub.find(p => p.id === cohortId);
      assert.ok(pt, `global ${targetEp}/medieval subgroup must include ${cohortId}`);
      assert.ok(pt.distance < 0.10, `global ${targetEp}/medieval ${cohortId} distance must be < 0.10, got ${pt.distance}`);
      assert.equal(
        pt.slices.some(s => pinning.TRANS_ISTHMUS_SOUTH_AMERICAN_GROUPS.has(s.key)),
        false,
        `global ${targetEp}/medieval ${cohortId} must have 0% South American subgroups`,
      );
    }

    // Earlier-over-Medieval parent continuity covers all 4 ancient source bases symmetrically
    for (const [targetEp, cohortId] of [
      ['migration', 'amr_mig_us_california'],
      ['iron_age', 'amr_ia_ca_dorset'],
      ['copper_bronze', 'amr_cb_gl_saqqaq'],
    ]) {
      const overMed = solver.computeMapAncestryPies(targetEp, 'medieval', 'world', {
        granularity: 'parent',
        worldScope: 'global',
        knownGroupPinning: true,
        extraAncient: allAnc,
      });
      const pt = overMed.find(p => p.id === cohortId);
      assert.ok(pt, `global ${targetEp}/medieval parent must include ${cohortId}`);
      assert.equal(pt.slices[0]?.key, 'North American & Arctic Ancient', `global ${targetEp}/medieval ${cohortId} must stay North American & Arctic Ancient`);
      assert.ok((pt.slices[0]?.share ?? 0) >= 0.75, `global ${targetEp}/medieval ${cohortId} North American share must be >= 0.75`);
    }
  });
});

describe('v1.12.4 Pass-4 Blind Visual Cartographic Fixes (Caspian Cutout, MENA Thrace/Kazakh Tightening, & Caribbean-South America Barrier)', () => {
  function sampleHybridCell(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, secondaryIdx, landMask, groupKeys, channelGrids } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const idx = r * cols + c;
    const shares = {};
    for (let k = 0; k < groupKeys.length; k++) {
      shares[groupKeys[k]] = channelGrids[k][idx];
    }
    return {
      land: landMask[idx],
      primary: primaryIdx[idx] >= 0 ? groupKeys[primaryIdx[idx]] : 'NONE',
      secondary: secondaryIdx[idx] >= 0 ? groupKeys[secondaryIdx[idx]] : null,
      shares,
    };
  }

  it('Fix 1: Cuts out the Caspian Sea as water across isPointOnLand and all surfaces while preserving 100% of shore cities and empirical cohorts', () => {
    assert.ok(Array.isArray(g25Index.CASPIAN_SEA_POLYGON), 'CASPIAN_SEA_POLYGON must be exported from index.js');
    assert.equal(typeof g25Index.isPointInCaspianSea, 'function', 'isPointInCaspianSea must be exported from index.js');
    assert.equal(g25Index.CASPIAN_SEA_POLYGON, worldGeo.CASPIAN_SEA_POLYGON);

    const poly = worldGeo.CASPIAN_SEA_POLYGON;
    assert.equal(poly.length % 2, 0, 'CASPIAN_SEA_POLYGON must store flat [lon, lat] pairs');
    const pairCount = poly.length / 2;
    const uniqueVerts = pairCount - 1;
    assert.equal(uniqueVerts, 37, `expected 37 unique vertices in CASPIAN_SEA_POLYGON, got ${uniqueVerts}`);
    assert.equal(poly[0], poly[poly.length - 2], 'CASPIAN_SEA_POLYGON must be closed (lon)');
    assert.equal(poly[1], poly[poly.length - 1], 'CASPIAN_SEA_POLYGON must be closed (lat)');

    // Clockwise orientation in north-up (lon, lat) space has strictly negative signed area
    let signedArea2 = 0;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (let i = 0; i < uniqueVerts; i++) {
      const x1 = poly[2 * i];
      const y1 = poly[2 * i + 1];
      const x2 = poly[2 * (i + 1)];
      const y2 = poly[2 * (i + 1) + 1];
      signedArea2 += x1 * y2 - x2 * y1;
      if (x1 < minLon) minLon = x1;
      if (x1 > maxLon) maxLon = x1;
      if (y1 < minLat) minLat = y1;
      if (y1 > maxLat) maxLat = y1;
    }
    assert.ok(signedArea2 < -40, `CASPIAN_SEA_POLYGON must be clockwise (negative signed area2, got ${signedArea2})`);
    assert.ok(minLon >= 46.5 && minLon <= 46.8, `Caspian minLon expected ~46.6E, got ${minLon}`);
    assert.ok(maxLon >= 54.0 && maxLon <= 54.2, `Caspian maxLon expected ~54.1E, got ${maxLon}`);
    assert.ok(minLat >= 36.5 && minLat <= 36.7, `Caspian minLat expected ~36.6N, got ${minLat}`);
    assert.ok(maxLat >= 46.9 && maxLat <= 47.2, `Caspian maxLat expected ~47.1N, got ${maxLat}`);

    // Zero self-intersections
    const ccw = (px, py, qx, qy, rx, ry) => (ry - py) * (qx - px) - (qy - py) * (rx - px);
    const segsIntersect = (ax, ay, bx, by, cx, cy, dx, dy) => {
      const d1 = ccw(ax, ay, bx, by, cx, cy);
      const d2 = ccw(ax, ay, bx, by, dx, dy);
      const d3 = ccw(cx, cy, dx, dy, ax, ay);
      const d4 = ccw(cx, cy, dx, dy, bx, by);
      return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
    };
    for (let i = 0; i < uniqueVerts; i++) {
      for (let j = i + 2; j < uniqueVerts; j++) {
        if (i === 0 && j === uniqueVerts - 1) continue;
        assert.equal(
          segsIntersect(
            poly[2 * i], poly[2 * i + 1], poly[2 * (i + 1)], poly[2 * (i + 1) + 1],
            poly[2 * j], poly[2 * j + 1], poly[2 * (j + 1)], poly[2 * (j + 1) + 1],
          ),
          false,
          `CASPIAN_SEA_POLYGON edges ${i} and ${j} must not self-intersect`,
        );
      }
    }

    assert.equal(worldGeo.isPointInCaspianSea(Number.NaN, 41.0), false);
    assert.equal(worldGeo.isPointInCaspianSea(50.5, Number.NaN), false);
    assert.equal(worldGeo.isPointInCaspianSea(10.0, 50.0), false);

    const indexedWorld = worldGeo.indexPolygons(worldGeo.WORLD_LAND_POLYGONS);
    for (const [place, lon, lat] of [
      ['Mid-Caspian North', 50.5, 41.0],
      ['Mid-Caspian South', 51.2, 39.5],
      ['Northern Caspian Basin', 50.0, 45.5],
      ['Southern Caspian Basin', 51.5, 38.0],
      ['Garabogazkol Lagoon', 53.5, 41.2],
    ]) {
      assert.equal(worldGeo.isPointInCaspianSea(lon, lat), true, `${place} must be inside Caspian Sea`);
      assert.equal(worldGeo.isPointOnLand(lon, lat, indexedWorld), false, `${place} must return isPointOnLand=false`);
    }

    for (const [city, lon, lat] of [
      ['Baku', 49.87, 40.41],
      ['Derbent', 48.29, 42.06],
      ['Bandar-e Anzali', 49.46, 37.47],
      ['Gorgan', 54.44, 36.84],
      ['Aktau', 51.17, 43.65],
      ['Astrakhan', 48.04, 46.35],
      ['Atyrau', 51.88, 47.11],
      ['Makhachkala', 47.50, 42.98],
      ['Turkmenbashi', 52.98, 40.02],
      ['Babolsar', 52.65, 36.70],
      ['Fort-Shevchenko', 50.26, 44.51],
    ]) {
      assert.equal(worldGeo.isPointInCaspianSea(lon, lat), false, `Shore city ${city} must stay outside Caspian Sea`);
      assert.equal(worldGeo.isPointOnLand(lon, lat, indexedWorld), true, `Shore city ${city} must stay on land`);
    }

    // Zero unique empirical cohorts or alternative modern composites across core, all regional shards, modern_1900, and modern_2026 fall inside Caspian water
    const uniqueSitesById = new Map();
    for (const s of [
      ...datasets.ANCIENT_COHORTS,
      ...datasets.MODERN_POPULATIONS,
      ...extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      ...extendedCorpus.EXTENDED_MODERN_POPULATIONS,
      ...POPULATIONS_BY_ERA.modern_1900,
      ...POPULATIONS_BY_ERA.modern_2026,
    ]) {
      uniqueSitesById.set(s.id, s);
    }
    const expectedEraComposites =
      altEras.ALTERNATIVE_MODERN_ERA_COUNTS.modern_1900 +
      altEras.ALTERNATIVE_MODERN_ERA_COUNTS.modern_2026;
    assert.equal(
      uniqueSitesById.size,
      extendedCorpus.EXTENDED_CORPUS_STATS.totalCombinedCount + expectedEraComposites,
      `expected all unique empirical cohorts plus ${expectedEraComposites} era composites`,
    );
    const droppedSites = [...uniqueSitesById.values()].filter(s => worldGeo.isPointInCaspianSea(s.lon, s.lat));
    assert.deepEqual(
      droppedSites.map(s => `${s.id}(${s.lon},${s.lat})`),
      [],
      'Zero real cohorts may fall inside isPointInCaspianSea',
    );

    // Mid-Caspian cells are masked (landMask === 0) on Kriging, Hybrid Territories, People Group Territories, RGB Blend, and Y-DNA
    const menaMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    for (const [place, lon, lat] of [['Mid-Caspian (50.5, 41.0)', 50.5, 41.0], ['Mid-Caspian (51.2, 39.5)', 51.2, 39.5]]) {
      const cell = sampleHybridCell(menaMig, lat, lon);
      assert.equal(cell.land, 0, `${place} must have landMask=0 on MENA Hybrid Territories`);
      assert.equal(cell.primary, 'NONE', `${place} must have primary=NONE on MENA Hybrid Territories`);
    }
    const sampleGridMask = (grid, lat, lon) => {
      const c = Math.max(0, Math.min(grid.cols - 1, Math.round(((lon - grid.bounds.minLon) / (grid.bounds.maxLon - grid.bounds.minLon)) * (grid.cols - 1))));
      const r = Math.max(0, Math.min(grid.rows - 1, Math.round(((grid.bounds.maxLat - lat) / (grid.bounds.maxLat - grid.bounds.minLat)) * (grid.rows - 1))));
      return grid.landMask[r * grid.cols + c];
    };
    const menaTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
    });
    assert.equal(sampleGridMask(menaTerr, 41.0, 50.5), 0, 'Mid-Caspian must be water on People Group Territories');
    assert.equal(sampleGridMask(menaTerr, 39.5, 51.2), 0, 'Mid-Caspian South must be water on People Group Territories');
    const menaKrig = kriging.computeKrigingHeatmap(datasets.MODERN_POPULATIONS[0].coords, 'mena', 0.12);
    assert.equal(sampleGridMask(menaKrig, 41.0, 50.5), 0, 'Mid-Caspian must be water on Kriging Heatmap');
    const menaY = advancedMaps.computePredominantYdnaMap('modern', 'mena', { granularity: 'macro' });
    assert.equal(sampleGridMask(menaY, 41.0, 50.5), 0, 'Mid-Caspian must be water on Predominant Y-DNA');
  });

  it('Fix 2: Masks European Thrace and Northern Kazakh steppe on MENA (!includePeriphery) while preserving Asian Anatolia, Caucasus, Iran, and Turkmenistan south of 40.5N', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;

    // Predicate checks for European Thrace and Kazakh steppe
    for (const [place, lon, lat] of [
      ['Edirne', 26.56, 41.68],
      ['Alexandroupoli', 25.87, 40.85],
      ['Tekirdag', 27.51, 40.98],
      ['Burgas', 27.47, 42.50],
      ['Mangystau/Aktau', 52.5, 43.0],
      ['Western Kazakhstan', 57.0, 42.5],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), true, `${place} must be masked outside MENA`);
    }

    // Predicate checks for preserved Asian Anatolia, Caucasus, Iran, and Turkmenistan south of 40.5N
    for (const [place, lon, lat] of [
      ['Troy', 26.24, 39.96],
      ['Canakkale', 26.41, 40.15],
      ['Izmir', 27.14, 38.42],
      ['Bursa', 29.06, 40.18],
      ['Asian Istanbul', 29.05, 41.00],
      ['Ankara', 32.86, 39.93],
      ['Tbilisi', 44.79, 41.72],
      ['Baku', 49.87, 40.41],
      ['Tehran', 51.39, 35.69],
      ['Ashgabat', 58.38, 37.95],
      ['Sasanian Iran Vestemin', 53.75, 36.25],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), false, `${place} must remain unmasked inside MENA`);
    }

    const menaMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: allAnc,
    });
    const menaMigPeriph = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      extraAncient: allAnc,
    });

    // Masked on MENA (!includePeriphery) and real land counterfactual when includePeriphery=true
    for (const [place, lon, lat] of [
      ['Edirne', 26.56, 41.68],
      ['Alexandroupoli', 25.87, 40.85],
      ['Tekirdag', 27.51, 40.98],
      ['Burgas', 27.47, 42.50],
      ['Mangystau/Aktau', 52.5, 43.0],
      ['Western Kazakhstan', 57.0, 42.5],
    ]) {
      const masked = sampleHybridCell(menaMig, lat, lon);
      assert.equal(masked.land, 0, `MENA (!periphery) ${place} must have landMask=0`);
      assert.equal(masked.primary, 'NONE', `MENA (!periphery) ${place} must have primary=NONE`);
      const periph = sampleHybridCell(menaMigPeriph, lat, lon);
      assert.equal(periph.land, 1, `Counterfactual MENA (periphery=true) ${place} must be real land`);
    }

    // Preserved Asian Anatolia, Caucasus, Iran, and Turkmenistan landmarks remain landMask === 1 and populated
    for (const [place, lon, lat] of [
      ['Canakkale', 26.41, 40.15],
      ['Izmir', 27.14, 38.42],
      ['Bursa', 29.06, 40.18],
      ['Ankara', 32.86, 39.93],
      ['Tbilisi', 44.79, 41.72],
      ['Baku', 49.87, 40.41],
      ['Tehran', 51.39, 35.69],
      ['Ashgabat', 58.38, 37.95],
      ['Sasanian Iran Vestemin', 53.75, 36.25],
    ]) {
      const preserved = sampleHybridCell(menaMig, lat, lon);
      assert.equal(preserved.land, 1, `MENA (!periphery) ${place} must keep landMask=1`);
      assert.notEqual(preserved.primary, 'NONE', `MENA (!periphery) ${place} must stay populated`);
    }

    // Exhaustive grid assertions on MENA migration (!includePeriphery)
    let northKazPainted = 0;
    let east51CaucPrimary = 0;
    let caspianTurkmenCaucAny = 0;
    let outsideMenaPainted = 0;
    for (let r = 0; r < menaMig.rows; r++) {
      const lat = menaMig.bounds.maxLat - (r / (menaMig.rows - 1)) * (menaMig.bounds.maxLat - menaMig.bounds.minLat);
      for (let c = 0; c < menaMig.cols; c++) {
        const lon = menaMig.bounds.minLon + (c / (menaMig.cols - 1)) * (menaMig.bounds.maxLon - menaMig.bounds.minLon);
        const idx = r * menaMig.cols + c;
        if (!menaMig.landMask[idx]) continue;
        if (worldGeo.isEuropeanLandOutsideMena(lon, lat)) outsideMenaPainted++;
        if (lon >= 51.0 && lat > 40.5) northKazPainted++;
        const p = menaMig.primaryIdx[idx] >= 0 ? menaMig.groupKeys[menaMig.primaryIdx[idx]] : 'NONE';
        const sec = menaMig.secondaryIdx[idx] >= 0 ? menaMig.groupKeys[menaMig.secondaryIdx[idx]] : null;
        if (lon >= 51.0 && p === 'Late Antique Caucasus') east51CaucPrimary++;
        if (lon >= 51.0 && lon <= 64.0 && (p === 'Late Antique Caucasus' || sec === 'Late Antique Caucasus')) {
          caspianTurkmenCaucAny++;
        }
      }
    }
    assert.equal(outsideMenaPainted, 0, 'MENA (!periphery) must paint 0 cells where isEuropeanLandOutsideMena is true');
    assert.equal(northKazPainted, 0, 'MENA (!periphery) must paint 0 cells east of 51.0E and north of 40.5N');
    assert.equal(east51CaucPrimary, 0, 'MENA migration east of 51.0E must have 0 Late Antique Caucasus primary cells');
    assert.equal(
      caspianTurkmenCaucAny,
      0,
      'MENA migration across Iran/Turkmenistan (51.0E..64.0E) must have 0 Late Antique Caucasus primary or secondary cells',
    );
  });

  it('Fix 3: Blocks Caribbean and Darien-Gap-to-Northern-South-America bleed across Kriging, IDW, Hybrid Territories, and People Group Territories', () => {
    const allAnc = extendedCorpus.EXTENDED_ANCIENT_COHORTS;

    assert.equal(typeof g25Index.caribbeanSouthAmericaBarrierSide, 'function');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(Number.NaN, 10.0), 0);
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-69.53, 18.71), 1, 'Dominican Republic must be Caribbean/Mesoamerica (+1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-66.54, 18.12), 1, 'Puerto Rico must be Caribbean/Mesoamerica (+1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-81.5, 23.04), 1, 'Cuba must be Caribbean/Mesoamerica (+1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-76.96, 26.53), 1, 'Northern Bahamas Abaco must be Caribbean/Mesoamerica (+1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-68.99, 12.17), 1, 'Curacao must be Caribbean/Mesoamerica (+1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-74.8, 10.9), -1, 'Northern Colombia must be SA (-1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-69.3, 10.1), -1, 'Northern Venezuela must be SA (-1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-74.1, 4.6), -1, 'Bogota Colombia must be SA (-1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-78.69, 1.45), -1, 'Coastal Ecuador must be SA (-1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-50.94, -5.76), -1, 'Brazil south of -5S must be SA (-1)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-79.5, 9.0), 1, 'Panama west of Darien Gap must be side +1');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-89.14, 14.84), 1, 'Honduras Copan must be side +1');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-83.98, 15.18), 1, 'Eastern Honduras Mosquito Coast must be side +1');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-83.98, 13.78), 1, 'Eastern Nicaragua Mosquito Coast must be side +1');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-80.2, 25.8), 0, 'Miami Florida stays neutral (0)');

    assert.equal(worldGeo.crossesBiogeographicBarrier(-69.53, 18.71, -69.3, 10.1, 'americas'), true, 'Dominican Republic to Venezuela crosses Caribbean Sea');
    assert.equal(worldGeo.crossesBiogeographicBarrier(-76.96, 26.53, -64.15, 10.99, 'americas'), true, 'Northern Bahamas to Venezuela crosses Caribbean Sea');
    assert.equal(worldGeo.crossesBiogeographicBarrier(-68.99, 12.17, -69.3, 10.1, 'americas'), true, 'Curacao to mainland Venezuela crosses Caribbean Sea');
    assert.equal(worldGeo.crossesBiogeographicBarrier(-66.54, 18.12, -74.8, 10.9, 'world'), true, 'Puerto Rico to Colombia crosses Caribbean Sea on world scope');
    assert.equal(worldGeo.crossesBiogeographicBarrier(-79.5, 9.0, -74.1, 4.6, 'americas'), true, 'Panama to Colombia crosses Darien Gap barrier');

    // Direct Multi-Channel Kriging (n >= 4) and IDW fallback (n < 4) isolation counterfactuals
    const krigIso = kriging.solveMultiChannelKrigingGrids(
      [
        { lon: -69.53, lat: 18.71, values: [1, 0], weight: 10 },
        { lon: -66.54, lat: 18.12, values: [1, 0], weight: 10 },
        { lon: -81.5, lat: 23.04, values: [1, 0], weight: 10 },
        { lon: -74.2, lat: 4.6, values: [0, 1], weight: 10 },
        { lon: -73.4, lat: 5.5, values: [0, 1], weight: 10 },
        { lon: -75.2, lat: -12.0, values: [0, 1], weight: 10 },
        { lon: -68.7, lat: -16.6, values: [0, 1], weight: 10 },
      ],
      2,
      'americas',
      { farFieldIdw: true, gridSize: { cols: 72, rows: 50 }, clampMin: 0, clampMax: 1 },
    );
    const idwIso = kriging.solveMultiChannelKrigingGrids(
      [
        { lon: -69.53, lat: 18.71, values: [1, 0], weight: 10 },
        { lon: -74.2, lat: 4.6, values: [0, 1], weight: 10 },
      ],
      2,
      'americas',
      { farFieldIdw: true, gridSize: { cols: 72, rows: 50 }, clampMin: 0, clampMax: 1 },
    );
    assert.equal(idwIso.solverUsed, 'idw_fallback');
    for (const [label, grid] of [['dual_kriging', krigIso], ['idw_fallback', idwIso]]) {
      let checkedVenCells = 0;
      for (let r = 0; r < grid.rows; r++) {
        const lat = grid.bounds.maxLat - (r / (grid.rows - 1)) * (grid.bounds.maxLat - grid.bounds.minLat);
        for (let c = 0; c < grid.cols; c++) {
          const lon = grid.bounds.minLon + (c / (grid.cols - 1)) * (grid.bounds.maxLon - grid.bounds.minLon);
          if (lon < -72.5 || lon > -64.0 || lat < 7.0 || lat > 11.5) continue;
          const idx = r * grid.cols + c;
          if (!grid.landMask[idx]) continue;
          checkedVenCells++;
          assert.equal(
            grid.channelGrids[0][idx],
            0,
            `${label} Caribbean anchor must have 0 bleed onto Venezuela (${lon.toFixed(1)}, ${lat.toFixed(1)})`,
          );
        }
      }
      assert.ok(checkedVenCells >= 3, `${label} must test >= 3 real Venezuela land cells`);
    }

    // Non-circular geographic shock counterfactual across americas/migration, world/migration, and americas/medieval:
    // select Caribbean islands (including Northern Bahamas & Curacao) and mainland South America (including Ecuador, Peru, & Brazil south of -5S)
    // by independent geographic rules, not by calling caribbeanSouthAmericaBarrierSide.
    const isIndependentCaribbeanIsland = (lon, lat) =>
      (lat >= 19.2 && lat <= 24.5 && lon >= -85.0 && lon <= -59.0) ||
      (lat >= 12.6 && lat < 19.2 && lon >= -80.0 && lon <= -59.0) ||
      (lat > 24.1 && lat <= 27.6 && lon > -79.55 && lon <= -69.5) ||
      (lat >= 11.9 && lat <= 12.6 && lon >= -69.5 && lon <= -68.0);
    const isIndependentMainlandSouthAmerica = (lon, lat) =>
      !isIndependentCaribbeanIsland(lon, lat) &&
      lon >= -81.5 &&
      lon <= -34.0 &&
      lat >= -55.0 &&
      lat <= 11.8 &&
      (lat < 7.0 || lon >= -77.0);

    const amMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'americas', {
      worldScope: 'americas',
      extraAncient: allAnc,
    });
    const amMed = advancedMaps.computeHybridTerritoryMap('medieval', 'medieval', 'americas', {
      worldScope: 'americas',
      knownGroupPinning: true,
      extraAncient: allAnc,
    });
    const worldMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'world', {
      worldScope: 'global',
      extraAncient: allAnc,
    });

    for (const [label, res, region] of [
      ['americas/migration', amMig, 'americas'],
      ['americas/medieval', amMed, 'americas'],
      ['world/migration', worldMig, 'world'],
    ]) {
      const baseAnchors = res.points.map(pt => ({
        lon: pt.lon,
        lat: pt.lat,
        weight: pt.n ?? 1,
        values: res.groupKeys.map(k => pt.slices.find(s => s.key === k)?.share ?? 0),
      }));
      let shockedCount = 0;
      const shockedAnchors = baseAnchors.map(a => {
        if (isIndependentCaribbeanIsland(a.lon, a.lat)) {
          shockedCount++;
          return { ...a, values: res.groupKeys.map((_, k) => (k === 0 ? 1 : 0)) };
        }
        return a;
      });
      const minShocked = region === 'world' ? 3 : 20;
      assert.ok(shockedCount >= minShocked, `${label} must shock >= ${minShocked} Caribbean island anchors, got ${shockedCount}`);

      const kBase = kriging.solveMultiChannelKrigingGrids(baseAnchors, res.groupKeys.length, region, {
        farFieldIdw: true,
        gridSize: { cols: res.cols, rows: res.rows },
        clampMin: 0,
        clampMax: 1,
      });
      const kShock = kriging.solveMultiChannelKrigingGrids(shockedAnchors, res.groupKeys.length, region, {
        farFieldIdw: true,
        gridSize: { cols: res.cols, rows: res.rows },
        clampMin: 0,
        clampMax: 1,
      });
      let maxSaDiff = 0;
      let checkedSa = 0;
      let checkedSouthOfMinus5 = 0;
      for (let r = 0; r < res.rows; r++) {
        const lat = res.bounds.maxLat - (r / (res.rows - 1)) * (res.bounds.maxLat - res.bounds.minLat);
        for (let c = 0; c < res.cols; c++) {
          const lon = res.bounds.minLon + (c / (res.cols - 1)) * (res.bounds.maxLon - res.bounds.minLon);
          if (!isIndependentMainlandSouthAmerica(lon, lat)) continue;
          const idx = r * res.cols + c;
          if (!res.landMask[idx]) continue;
          checkedSa++;
          if (lat < -5.0) checkedSouthOfMinus5++;
          for (let k = 0; k < res.groupKeys.length; k++) {
            const d = Math.abs(kBase.channelGrids[k][idx] - kShock.channelGrids[k][idx]);
            if (d > maxSaDiff) maxSaDiff = d;
          }
        }
      }
      assert.ok(checkedSa >= 100, `${label} expected >= 100 South America mainland cells, got ${checkedSa}`);
      assert.ok(checkedSouthOfMinus5 >= 50, `${label} expected >= 50 South America cells south of -5S, got ${checkedSouthOfMinus5}`);
      assert.ok(
        maxSaDiff < 1e-12,
        `${label}: perturbing all Caribbean pins (incl. Northern Bahamas & Curacao) must cause 0 change across mainland South America (got ${maxSaDiff})`,
      );
    }

    // On real americas/medieval hybrid territories, Northern Bahamas & Curacao isolation keeps northern Venezuela predominantly South American (not swamped by Mesoamerican)
    let medVenTotal = 0;
    let medVenSouthAmerican = 0;
    for (let r = 0; r < amMed.rows; r++) {
      const lat = amMed.bounds.maxLat - (r / (amMed.rows - 1)) * (amMed.bounds.maxLat - amMed.bounds.minLat);
      if (lat < 8.0 || lat > 11.5) continue;
      for (let c = 0; c < amMed.cols; c++) {
        const lon = amMed.bounds.minLon + (c / (amMed.cols - 1)) * (amMed.bounds.maxLon - amMed.bounds.minLon);
        if (lon < -72.0 || lon > -62.0) continue;
        const idx = r * amMed.cols + c;
        if (!amMed.landMask[idx]) continue;
        medVenTotal++;
        const primary = amMed.primaryIdx[idx] >= 0 ? amMed.groupKeys[amMed.primaryIdx[idx]] : 'NONE';
        if (primary === 'South American Lowland & Cone' || primary === 'Andean Ancient') {
          medVenSouthAmerican++;
        }
      }
    }
    assert.ok(medVenTotal >= 15, `americas/medieval expected >= 15 northern Venezuela cells, got ${medVenTotal}`);
    assert.ok(
      medVenSouthAmerican / medVenTotal >= 0.85,
      `americas/medieval northern Venezuela must be >= 85% South American (got ${medVenSouthAmerican}/${medVenTotal})`,
    );

    // On real americas/migration hybrid territories, northern Venezuela (~9.6N, -70W..-65W) wins Andean Ancient (never Mesoamerican), while Dominican Republic stays Mesoamerican
    let checkedVenMainland = 0;
    for (let r = 0; r < amMig.rows; r++) {
      const lat = amMig.bounds.maxLat - (r / (amMig.rows - 1)) * (amMig.bounds.maxLat - amMig.bounds.minLat);
      if (lat < 8.0 || lat > 10.2) continue;
      for (let c = 0; c < amMig.cols; c++) {
        const lon = amMig.bounds.minLon + (c / (amMig.cols - 1)) * (amMig.bounds.maxLon - amMig.bounds.minLon);
        if (lon < -70.0 || lon > -65.0) continue;
        const idx = r * amMig.cols + c;
        if (!amMig.landMask[idx]) continue;
        checkedVenMainland++;
        const primary = amMig.primaryIdx[idx] >= 0 ? amMig.groupKeys[amMig.primaryIdx[idx]] : 'NONE';
        assert.equal(
          primary,
          'Andean Ancient',
          `Americas migration Venezuela (${lon.toFixed(2)}, ${lat.toFixed(2)}) must win Andean Ancient, got ${primary}`,
        );
      }
    }
    assert.ok(checkedVenMainland >= 5, `expected >= 5 Venezuela mainland cells around ~10N, got ${checkedVenMainland}`);
    const domRep = sampleHybridCell(amMig, 18.71, -69.53);
    assert.equal(domRep.primary, 'Mesoamerican & Caribbean Ancient', 'Dominican Republic must remain Mesoamerican & Caribbean Ancient');

    // On Americas Migration People Group Territories, 100% of painted cells across northern Colombia/Venezuela (~9N..12N, -72.6W..-65W) are Andean Ancient
    const amTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'americas', {
      worldScope: 'americas',
      extraAncient: allAnc,
    });
    let terrVenCount = 0;
    for (let r = 0; r < amTerr.rows; r++) {
      const lat = amTerr.bounds.maxLat - (r / (amTerr.rows - 1)) * (amTerr.bounds.maxLat - amTerr.bounds.minLat);
      if (lat < 9.0 || lat > 12.0) continue;
      for (let c = 0; c < amTerr.cols; c++) {
        const lon = amTerr.bounds.minLon + (c / (amTerr.cols - 1)) * (amTerr.bounds.maxLon - amTerr.bounds.minLon);
        if (lon < -72.7 || lon > -65.0) continue;
        const idx = r * amTerr.cols + c;
        const g = amTerr.groupIndexGrid[idx];
        if (g < 0) continue;
        terrVenCount++;
        assert.equal(
          amTerr.groups[g].label,
          'Andean Ancient',
          `Americas Migration Territories northern Colombia/Venezuela (${lon.toFixed(2)}, ${lat.toFixed(2)}) must be Andean Ancient`,
        );
      }
    }
    assert.ok(terrVenCount >= 10, `expected >= 10 Venezuela territory cells, got ${terrVenCount}`);
  });
});

describe('v1.12.5 Pass-5 Blind Visual Cartographic Fixes (MENA Non-MENA Scope Exclusion, Kopet Dag/Transoxiana Masking, & Darien Gap Barrier)', () => {
  function sampleHybridCell(res, lat, lon) {
    const { bounds, cols, rows, primaryIdx, secondaryIdx, landMask, groupKeys } = res;
    const c = Math.max(0, Math.min(cols - 1, Math.round(((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * (cols - 1))));
    const r = Math.max(0, Math.min(rows - 1, Math.round(((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (rows - 1))));
    const idx = r * cols + c;
    return {
      land: landMask[idx],
      primary: primaryIdx[idx] >= 0 ? groupKeys[primaryIdx[idx]] : 'NONE',
      secondary: secondaryIdx[idx] >= 0 ? groupKeys[secondaryIdx[idx]] : null,
    };
  }

  function sampleGridMask(grid, lat, lon) {
    const c = Math.max(0, Math.min(grid.cols - 1, Math.round(((lon - grid.bounds.minLon) / (grid.bounds.maxLon - grid.bounds.minLon)) * (grid.cols - 1))));
    const r = Math.max(0, Math.min(grid.rows - 1, Math.round(((grid.bounds.maxLat - lat) / (grid.bounds.maxLat - grid.bounds.minLat)) * (grid.rows - 1))));
    return grid.landMask[r * grid.cols + c];
  }

  it('Fix 1: Excludes non-MENA Central Asian cohorts (eas_mig_ca_kushan) and Transoxiana from MENA-only surfaces while preserving Kopet Dag/Iran', async () => {
    assert.equal(typeof g25Index.isExcludedNonMenaCohort, 'function');

    const kushan = datasets.ANCIENT_COHORTS.find(c => c.id === 'eas_mig_ca_kushan');
    const vestemin = datasets.ANCIENT_COHORTS.find(c => c.id === 'mena_mig_irn_vestemin');
    assert.ok(kushan, 'expected eas_mig_ca_kushan in core ANCIENT_COHORTS');
    assert.ok(vestemin, 'expected mena_mig_irn_vestemin in core ANCIENT_COHORTS');
    assert.equal(worldScopes.isExcludedNonMenaCohort(kushan), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort(vestemin), false);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'eas_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'sas_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'sea_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'eu_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'amr_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'ssa_synthetic_probe' }), true);
    assert.equal(worldScopes.isExcludedNonMenaCohort({ id: 'custom_mena_probe' }), false);

    // Kopet Dag smooth diagonal & Transoxiana predicate verification
    for (const [place, lon, lat] of [
      ['Rabat Uzbekistan (eas_mig_ca_kushan)', 66.95, 38.10],
      ['Samarkand Uzbekistan', 66.96, 39.65],
      ['Tashkent Uzbekistan', 69.24, 41.30],
      ['Dushanbe Tajikistan', 68.78, 38.56],
      ['Mazar-i-Sharif Afghanistan', 67.11, 36.71],
      ['Kabul Northern Edge', 69.17, 34.53],
      ['Karakum North of Kopet Dag', 59.00, 40.00],
      ['Mangystau Aktau', 52.50, 43.00],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), true, `${place} must be masked outside MENA`);
    }
    for (const [place, lon, lat] of [
      ['Ashgabat', 58.38, 37.95],
      ['Mashhad', 59.61, 36.26],
      ['Tehran', 51.39, 35.69],
      ['Vestemin', 53.75, 36.25],
      ['Turkmenbashi', 53.00, 40.00],
      ['Baku', 49.87, 40.41],
      ['Tbilisi', 44.79, 41.72],
    ]) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(lon, lat), false, `${place} must stay unmasked inside MENA`);
    }

    const menaShard = await corpusShards.loadRegionShard('mena');
    const allMenaAnc = [...datasets.ANCIENT_COHORTS, ...menaShard.ancientCohorts];
    const ancById = new Map(allMenaAnc.map(c => [c.id, c]));

    const mena = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
    });
    const menaPeriph = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: true,
      granularity: 'parent',
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
    });

    assert.equal(
      mena.points.some(pt => pt.id === 'eas_mig_ca_kushan'),
      false,
      'eas_mig_ca_kushan must not appear in MENA-only Hybrid Territories points',
    );
    for (const pt of mena.points) {
      const ref = ancById.get(pt.id);
      assert.ok(ref, `expected cohort ${pt.id} in MENA/core corpus`);
      assert.equal(ref.worldScope, 'mena', `MENA-only Hybrid point ${pt.id} must have worldScope=mena`);
      assert.equal(worldGeo.isEuropeanLandOutsideMena(pt.lon, pt.lat), false, `MENA-only point ${pt.id} must sit inside MENA mask`);
    }

    // ZERO land cells east of 51.0E may have Late Antique Caucasus as primary OR secondary
    let east51CaucCells = 0;
    for (let r = 0; r < mena.rows; r++) {
      for (let c = 0; c < mena.cols; c++) {
        const lon = mena.bounds.minLon + (c / (mena.cols - 1)) * (mena.bounds.maxLon - mena.bounds.minLon);
        if (lon <= 51.0) continue;
        const idx = r * mena.cols + c;
        if (!mena.landMask[idx]) continue;
        const primary = mena.primaryIdx[idx] >= 0 ? mena.groupKeys[mena.primaryIdx[idx]] : 'NONE';
        const secondary = mena.secondaryIdx[idx] >= 0 ? mena.groupKeys[mena.secondaryIdx[idx]] : null;
        if (primary === 'Late Antique Caucasus' || secondary === 'Late Antique Caucasus') {
          east51CaucCells++;
        }
      }
    }
    assert.equal(east51CaucCells, 0, 'MENA migration east of 51.0E must have 0 Late Antique Caucasus primary or secondary cells');

    // ZERO labels east of 51.0E may contain Caucasus
    const east51CaucLabels = mena.labels.filter(l => l.lon > 51.0 && /caucasus/i.test(l.label));
    assert.deepEqual(east51CaucLabels, [], 'MENA migration east of 51.0E must have 0 Caucasus labels');

    // Preserved Iranian & Kopet Dag landmarks remain landMask === 1 and populated
    for (const [place, lon, lat] of [
      ['Ashgabat', 58.38, 37.95],
      ['Mashhad', 59.61, 36.26],
      ['Tehran', 51.39, 35.69],
      ['Vestemin', 53.75, 36.25],
    ]) {
      const cell = sampleHybridCell(mena, lat, lon);
      assert.equal(cell.land, 1, `MENA-only ${place} must stay unmasked (landMask=1)`);
      assert.notEqual(cell.primary, 'NONE', `MENA-only ${place} must remain populated`);
    }

    // Transoxiana masked on MENA-only, with includePeriphery=true proving real land counterfactual
    for (const [place, lon, lat] of [
      ['Rabat Uzbekistan', 66.95, 38.10],
      ['Samarkand', 66.96, 39.65],
      ['Dushanbe', 68.78, 38.56],
      ['Mazar-i-Sharif', 67.11, 36.71],
    ]) {
      const masked = sampleHybridCell(mena, lat, lon);
      assert.equal(masked.land, 0, `MENA-only ${place} must have landMask=0`);
      assert.equal(masked.primary, 'NONE', `MENA-only ${place} must have primary=NONE`);
      const periph = sampleHybridCell(menaPeriph, lat, lon);
      assert.equal(periph.land, 1, `Counterfactual MENA (includePeriphery=true) ${place} must be real land`);
    }

    // AddedGroups path excludes non-MENA target cohorts AND preserves exact multi-epoch & cross-epoch centroids
    const menaWithAdded = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Hellenic'],
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    assert.equal(
      menaWithAdded.points.some(pt => pt.id === 'eas_mig_ca_kushan'),
      false,
      'MENA-only Hybrid Territories with addedGroups must still exclude eas_mig_ca_kushan',
    );
    const refMigAddedPies = solver.computeMapAncestryPies('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Hellenic'],
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
    });
    const refByIdAdded = new Map(refMigAddedPies.map(p => [p.id, p]));
    let maxHellenicDiff = 0;
    for (const pt of menaWithAdded.points) {
      const ref = refByIdAdded.get(pt.id);
      assert.ok(ref, `expected ${pt.id} in reference MENA migration addedGroups pies`);
      const hShare = pt.slices.find(s => s.key === 'Hellenic')?.share ?? 0;
      const rShare = ref.slices.find(s => s.key === 'Hellenic')?.share ?? 0;
      maxHellenicDiff = Math.max(maxHellenicDiff, Math.abs(hShare - rShare));
    }
    assert.ok(
      maxHellenicDiff < 1e-9,
      `MENA-only addedGroups=['Hellenic'] must preserve exact multi-epoch centroid parity (maxDiff=${maxHellenicDiff})`,
    );

    // Cross-epoch addedGroups (Yamnaya Steppe, native masked Maykop & North Caucasus BA) stay active on IA/IA MENA-only
    const menaIaCrossEpoch = advancedMaps.computeRgbBlendMap(
      'iron_age',
      'iron_age',
      'mena',
      ['Yamnaya Steppe', 'Maykop & North Caucasus BA'],
      {
        worldScope: 'mena',
        includePeriphery: false,
        metric: 'admixture',
        granularity: 'subgroup',
        extraAncient: menaShard.ancientCohorts,
        gridSize: { cols: 48, rows: 32 },
      },
    );
    const maxYamnaya = Math.max(...menaIaCrossEpoch.points.map(p => p.shares['Yamnaya Steppe'] ?? 0));
    const maxMaykop = Math.max(...menaIaCrossEpoch.points.map(p => p.shares['Maykop & North Caucasus BA'] ?? 0));
    assert.ok(maxYamnaya > 0.2, `Cross-epoch Yamnaya Steppe addedGroup must stay active on MENA IA/IA (got ${maxYamnaya})`);
    assert.ok(maxMaykop > 0.2, `Cross-epoch Maykop & North Caucasus BA addedGroup must stay active on MENA IA/IA (got ${maxMaykop})`);
    assert.equal(
      menaIaCrossEpoch.points.some(pt => pt.id === 'mena_cb_cau_maykop'),
      false,
      'Cross-epoch Maykop centroid cohort must remain excluded from MENA IA/IA target points',
    );

    // Disjoint-epoch MENA-only addedGroups preserves masked North Caucasus epoch shard cohorts in centroid synthesis
    const menaMedMigAdded = advancedMaps.computeHybridTerritoryMap('medieval', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Medieval Caucasus'],
      extraAncient: menaShard.ancientCohorts,
      gridSize: { cols: 48, rows: 32 },
    });
    const refMedMigAdded = solver.computeMapAncestryPies('medieval', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Medieval Caucasus'],
      extraAncient: menaShard.ancientCohorts,
    });
    const refMedMigById = new Map(refMedMigAdded.map(p => [p.id, p]));
    let maxDisjointAddedDiff = 0;
    for (const pt of menaMedMigAdded.points) {
      const ref = refMedMigById.get(pt.id);
      assert.ok(ref, `expected ${pt.id} in reference medieval/migration addedGroups pies`);
      const hShare = pt.slices.find(s => s.key === 'Medieval Caucasus')?.share ?? 0;
      const rShare = ref.slices.find(s => s.key === 'Medieval Caucasus')?.share ?? 0;
      maxDisjointAddedDiff = Math.max(maxDisjointAddedDiff, Math.abs(hShare - rShare));
    }
    assert.ok(
      maxDisjointAddedDiff < 1e-9,
      `Disjoint-epoch MENA-only addedGroups=['Medieval Caucasus'] must preserve exact centroid parity (maxDiff=${maxDisjointAddedDiff})`,
    );
    assert.equal(
      menaMedMigAdded.points.some(pt => worldGeo.isEuropeanLandOutsideMena(pt.lon, pt.lat)),
      false,
      'Disjoint-epoch MENA-only addedGroups must exclude all outside-MENA target points',
    );

    // Cross-surface parity: RGB Blend (affinity & admixture), Predominant Y-DNA, and People Group Territories
    for (const metric of ['affinity', 'admixture']) {
      const rgb = advancedMaps.computeRgbBlendMap('migration', 'migration', 'mena', [], {
        worldScope: 'mena',
        includePeriphery: false,
        metric,
        extraAncient: menaShard.ancientCohorts,
        extraModern: menaShard.modernPopulations,
        gridSize: { cols: 72, rows: 48 },
      });
      assert.equal(rgb.points.some(pt => pt.id === 'eas_mig_ca_kushan'), false, `MENA RGB (${metric}) must exclude eas_mig_ca_kushan`);
      for (const pt of rgb.points) {
        const ref = ancById.get(pt.id);
        assert.equal(ref?.worldScope, 'mena', `MENA RGB (${metric}) point ${pt.id} must have worldScope=mena`);
      }
      assert.equal(sampleGridMask(rgb, 38.10, 66.95), 0, `MENA RGB (${metric}) must mask Rabat Uzbekistan`);
      assert.equal(sampleGridMask(rgb, 36.26, 59.61), 1, `MENA RGB (${metric}) must keep Mashhad unmasked`);
    }

    const rgbMod = advancedMaps.computeRgbBlendMap('modern', 'modern', 'mena', [], {
      worldScope: 'mena',
      includePeriphery: false,
      metric: 'affinity',
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    const allMenaMod = [...datasets.MODERN_POPULATIONS, ...menaShard.modernPopulations];
    const modById = new Map(allMenaMod.map(m => [m.id, m]));
    for (const pt of rgbMod.points) {
      assert.equal(modById.get(pt.id)?.worldScope, 'mena', `MENA Modern RGB point ${pt.id} must have worldScope=mena`);
    }
    assert.equal(sampleGridMask(rgbMod, 38.10, 66.95), 0, 'MENA Modern RGB must mask Transoxiana');

    const ydnaMig = advancedMaps.computePredominantYdnaMap('migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    assert.equal(ydnaMig.points.some(pt => pt.id === 'eas_mig_ca_kushan'), false, 'MENA Y-DNA must exclude eas_mig_ca_kushan');
    for (const pt of ydnaMig.points) {
      assert.equal(ancById.get(pt.id)?.worldScope, 'mena', `MENA Y-DNA point ${pt.id} must have worldScope=mena`);
    }
    assert.equal(sampleGridMask(ydnaMig, 38.10, 66.95), 0, 'MENA Y-DNA must mask Rabat Uzbekistan');
    assert.equal(sampleGridMask(ydnaMig, 36.26, 59.61), 1, 'MENA Y-DNA must keep Mashhad unmasked');

    // People Group Territories (both explicit worldScope='mena' and omitted worldScope on region='mena')
    for (const opts of [
      { worldScope: 'mena', includePeriphery: false, extraAncient: menaShard.ancientCohorts, gridSize: { cols: 72, rows: 48 } },
      { includePeriphery: false, extraAncient: menaShard.ancientCohorts, gridSize: { cols: 72, rows: 48 } },
    ]) {
      const terr = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', opts);
      const allSiteIds = terr.groups.flatMap(g => g.sites.map(s => s.id));
      assert.equal(allSiteIds.includes('eas_mig_ca_kushan'), false, 'MENA People Group Territories must exclude eas_mig_ca_kushan');
      assert.equal(sampleGridMask(terr, 38.10, 66.95), 0, 'MENA People Group Territories must mask Rabat Uzbekistan');
      assert.equal(sampleGridMask(terr, 36.26, 59.61), 1, 'MENA People Group Territories must keep Mashhad unmasked');
    }

    // Fail-closed synthetic-only non-MENA injection (proving zero fallback leakage)
    const onlyKushanHyb = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      cohorts: [kushan],
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(onlyKushanHyb.points.length, 0, 'MENA-only Hybrid Territories must admit 0 points when given only eas_mig_ca_kushan');
    const onlyKushanY = advancedMaps.computePredominantYdnaMap('migration', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      cohorts: [kushan],
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(onlyKushanY.points.length, 0, 'MENA-only Y-DNA must admit 0 points when given only eas_mig_ca_kushan');
    assert.equal(sampleGridMask(onlyKushanY, 38.10, 66.95), 0, 'Empty MENA-only Y-DNA must still mask Transoxiana');
    const onlyKushanTerr = territories.computePeopleGroupTerritories('migration', 'parent', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      cohorts: [kushan],
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(onlyKushanTerr.groups.length, 0, 'MENA-only People Group Territories must admit 0 groups when given only eas_mig_ca_kushan');

    // Sibling migration surfaces: computeMultiEpochMigrationAtlas (autosomal + ydna) & computeMigrationFlow (ydna + ancestry)
    const atlasAuto = advancedMaps.computeMultiEpochMigrationAtlas(
      'autosomal',
      ['Sasanian Iran', 'Late Antique Caucasus'],
      'mena',
      {
        worldScope: 'mena',
        includePeriphery: false,
        sourceBasis: 'migration',
        stepMode: 'single_step',
        fromEpoch: 'iron_age',
        toEpoch: 'migration',
        extraAncient: menaShard.ancientCohorts,
        extraModern: menaShard.modernPopulations,
        gridSize: { cols: 72, rows: 48 },
      },
    );
    for (const a of atlasAuto.arrows) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(a.fromLon, a.fromLat), false, `Atlas autosomal arrow origin (${a.fromLon},${a.fromLat}) must stay inside MENA`);
      assert.equal(worldGeo.isEuropeanLandOutsideMena(a.toLon, a.toLat), false, `Atlas autosomal arrow target (${a.toLon},${a.toLat}) must stay inside MENA`);
    }
    assert.equal(sampleGridMask(atlasAuto.backgroundSurface, 38.10, 66.95), 0, 'Atlas autosomal must mask Rabat Uzbekistan');
    assert.equal(sampleGridMask(atlasAuto.backgroundSurface, 38.00, 23.70), 0, 'Atlas autosomal must mask Athens');
    assert.equal(sampleGridMask(atlasAuto.backgroundSurface, 36.26, 59.61), 1, 'Atlas autosomal must keep Mashhad unmasked');

    const atlasY = advancedMaps.computeMultiEpochMigrationAtlas('ydna', ['J2', 'R1a'], 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      stepMode: 'single_step',
      fromEpoch: 'iron_age',
      toEpoch: 'migration',
      extraAncient: menaShard.ancientCohorts,
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    for (const a of atlasY.arrows) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(a.toLon, a.toLat), false, `Atlas Y-DNA arrow target (${a.toLon},${a.toLat}) must stay inside MENA`);
    }
    assert.equal(sampleGridMask(atlasY.backgroundSurface, 38.10, 66.95), 0, 'Atlas Y-DNA must mask Rabat Uzbekistan');

    const flowY = migration.computeMigrationFlow(
      'iron_age',
      'migration',
      { kind: 'ydna', cladeIds: ['R1a'], granularity: 'macro' },
      'mena',
      {
        worldScope: 'mena',
        includePeriphery: false,
        extraAncient: menaShard.ancientCohorts,
        extraModern: menaShard.modernPopulations,
        gridSize: { cols: 72, rows: 48 },
      },
    );
    for (const v of flowY.vectors) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(v.toLon, v.toLat), false, `Migration flow Y-DNA vector target (${v.toLon},${v.toLat}) must stay inside MENA`);
    }
    assert.equal(sampleGridMask(flowY, 38.10, 66.95), 0, 'Migration flow Y-DNA must mask Rabat Uzbekistan');
    assert.equal(sampleGridMask(flowY, 38.00, 23.70), 0, 'Migration flow Y-DNA must mask Athens');
    assert.equal(sampleGridMask(flowY, 36.26, 59.61), 1, 'Migration flow Y-DNA must keep Mashhad unmasked');

    const flowAnc = migration.computeMigrationFlow(
      'iron_age',
      'migration',
      { kind: 'ancestry', group: 'Sasanian Iran', sourceBasis: 'migration', granularity: 'parent' },
      'mena',
      {
        worldScope: 'mena',
        includePeriphery: false,
        extraAncient: menaShard.ancientCohorts,
        extraModern: menaShard.modernPopulations,
        gridSize: { cols: 72, rows: 48 },
      },
    );
    for (const v of flowAnc.vectors) {
      assert.equal(worldGeo.isEuropeanLandOutsideMena(v.toLon, v.toLat), false, `Migration flow ancestry vector target (${v.toLon},${v.toLat}) must stay inside MENA`);
    }
    assert.equal(sampleGridMask(flowAnc, 38.10, 66.95), 0, 'Migration flow ancestry must mask Rabat Uzbekistan');
    // Masked outside-MENA cells in computeMigrationFlow must clear fromValues, toValues, and deltaValues to NaN
    let flowCheckedOutside = 0;
    for (let r = 0; r < flowAnc.rows; r++) {
      const lat = flowAnc.bounds.maxLat - (r / (flowAnc.rows - 1)) * (flowAnc.bounds.maxLat - flowAnc.bounds.minLat);
      for (let c = 0; c < flowAnc.cols; c++) {
        const lon = flowAnc.bounds.minLon + (c / (flowAnc.cols - 1)) * (flowAnc.bounds.maxLon - flowAnc.bounds.minLon);
        if (!worldGeo.isEuropeanLandOutsideMena(lon, lat)) continue;
        const idx = r * flowAnc.cols + c;
        flowCheckedOutside++;
        assert.equal(flowAnc.landMask[idx], 0, 'Migration flow outside-MENA cell must have landMask=0');
        assert.equal(Number.isNaN(flowAnc.deltaValues[idx]), true, 'Migration flow outside-MENA cell must have deltaValues=NaN');
        assert.equal(Number.isNaN(flowAnc.fromValues[idx]), true, 'Migration flow outside-MENA cell must have fromValues=NaN');
        assert.equal(Number.isNaN(flowAnc.toValues[idx]), true, 'Migration flow outside-MENA cell must have toValues=NaN');
      }
    }
    assert.ok(flowCheckedOutside >= 200, `expected >= 200 outside-MENA cells checked on Migration Flow, got ${flowCheckedOutside}`);

    // Core-only MENA subgroup source centroids (Maykop > 43.8N, Khazar > 43.8N) stay intact while targets remain masked
    const coreCbSub = advancedMaps.computeHybridTerritoryMap('copper_bronze', 'copper_bronze', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      granularity: 'subgroup',
      gridSize: { cols: 48, rows: 32 },
    });
    assert.equal(
      coreCbSub.groupKeys.includes('Maykop & North Caucasus BA'),
      true,
      'Core-only MENA CB/CB subgroup must preserve Maykop & North Caucasus BA source centroid',
    );
    assert.equal(
      coreCbSub.points.some(pt => pt.id === 'mena_cb_cau_maykop'),
      false,
      'Core-only MENA CB/CB subgroup must still exclude mena_cb_cau_maykop (> 43.8N) from target points',
    );
    const shardMedPar = advancedMaps.computeHybridTerritoryMap('medieval', 'medieval', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: menaShard.ancientCohorts,
      gridSize: { cols: 48, rows: 32 },
    });
    const refMedPies = solver.computeMapAncestryPies('medieval', 'medieval', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: menaShard.ancientCohorts,
    });
    const hybCaucPt = shardMedPar.points.find(pt => pt.id === 'a17_med_mn_215');
    const refCaucPt = refMedPies.find(pt => pt.id === 'a17_med_mn_215');
    assert.ok(hybCaucPt && refCaucPt, 'expected a17_med_mn_215 in MENA Medieval points');
    const hybCaucShare = hybCaucPt.slices.find(s => s.key === 'Medieval Caucasus')?.share ?? 0;
    const refCaucShare = refCaucPt.slices.find(s => s.key === 'Medieval Caucasus')?.share ?? 0;
    assert.ok(refCaucShare > 0.35, `expected a17_med_mn_215 Medieval Caucasus > 0.35, got ${refCaucShare}`);
    assert.ok(
      Math.abs(hybCaucShare - refCaucShare) < 1e-9,
      `MENA Med/Med must preserve exact full-panel Medieval Caucasus centroid (${hybCaucShare} vs ${refCaucShare})`,
    );
    assert.equal(
      shardMedPar.points.some(pt => pt.id === 'mena_med_cau_khazar'),
      false,
      'MENA Med/Med must still exclude mena_med_cau_khazar (> 43.8N) from target points',
    );

    // MENA Modern RGB admixture & addedGroups must never re-inject suppressed n=1 singletons or bypass declustering
    const rgbModAdmix = advancedMaps.computeRgbBlendMap('modern', 'modern', 'mena', [], {
      worldScope: 'mena',
      includePeriphery: false,
      metric: 'admixture',
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    const retainedMenaModIds = new Set(
      kriging.filterModernSurfaceAnchors([...datasets.MODERN_POPULATIONS, ...menaShard.modernPopulations]).map(m => m.id),
    );
    const suppressedMenaSingletons = menaShard.modernPopulations.filter(m => !retainedMenaModIds.has(m.id));
    assert.ok(suppressedMenaSingletons.length >= 1, 'Expected at least one suppressed MENA n=1 modern singleton');
    for (const suppressed of suppressedMenaSingletons) {
      assert.equal(
        rgbModAdmix.points.some(pt => pt.id === suppressed.id),
        false,
        `MENA Modern RGB admixture must not re-inject suppressed n=1 singleton ${suppressed.id}`,
      );
    }
    const hybModBase = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    const hybModAdded = advancedMaps.computeHybridTerritoryMap('modern', 'modern', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Anatolian & Turkic', 'Iranic & Pamir'],
      extraModern: menaShard.modernPopulations,
      gridSize: { cols: 72, rows: 48 },
    });
    assert.equal(
      hybModAdded.points.length,
      hybModBase.points.length,
      'Passing native MENA addedGroups must not bypass viewport declustering or re-inject suppressed singletons',
    );

    // Combined-shard viewport budget protection: passing ALL extended shards must not evict MENA sites
    const rgbCombinedIa = advancedMaps.computeRgbBlendMap('iron_age', 'iron_age', 'mena', [], {
      worldScope: 'mena',
      includePeriphery: false,
      metric: 'admixture',
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      gridSize: { cols: 72, rows: 48 },
    });
    assert.ok(
      rgbCombinedIa.points.length >= 180,
      `MENA RGB admixture with combined shards must retain >= 180 folded MENA Iron Age sites (got ${rgbCombinedIa.points.length})`,
    );
    const hybCombinedCbAdded = advancedMaps.computeHybridTerritoryMap('copper_bronze', 'copper_bronze', 'mena', {
      worldScope: 'mena',
      includePeriphery: false,
      addedGroups: ['Aegean BA'],
      extraAncient: extendedCorpus.EXTENDED_ANCIENT_COHORTS,
      gridSize: { cols: 72, rows: 48 },
    });
    assert.ok(
      hybCombinedCbAdded.points.length >= 290,
      `MENA Hybrid Territories with addedGroups + combined shards must retain >= 290 folded Copper/Bronze sites (got ${hybCombinedCbAdded.points.length})`,
    );
    assert.equal(
      hybCombinedCbAdded.points.some(pt => pt.id === 'eas_mig_ca_kushan'),
      false,
      'MENA Hybrid Territories with addedGroups + combined shards must exclude non-MENA targets',
    );
  });

  it('Fix 2: Seals Darien Gap and Caribbean-to-Northern-South-America bleed across Americas and Global Hybrid Territories', async () => {
    // Side +1: Panama west of Darien Gap, Central America, Mesoamerica, and Caribbean islands
    for (const [place, lon, lat] of [
      ['Panama a17_mig_am_797', -79.50, 9.00],
      ['Panama a17_mig_am_791', -79.49, 9.01],
      ['Panama Azuero Peninsula', -80.50, 7.60],
      ['San Jose Costa Rica', -84.10, 9.90],
      ['Mexico City', -99.13, 19.43],
      ['Honduras Copan', -89.14, 14.84],
      ['Dominican Republic', -69.53, 18.71],
      ['Northern Bahamas Abaco', -76.96, 26.53],
      ['Curacao', -68.99, 12.17],
    ]) {
      assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(lon, lat), 1, `${place} must return +1`);
    }

    // Side -1: Mainland South America east/south of Darien Gap
    for (const [place, lon, lat] of [
      ['Cartagena Colombia', -75.50, 10.40],
      ['Barranquilla Colombia', -74.80, 11.00],
      ['Maracaibo Venezuela', -71.60, 10.60],
      ['Caracas Venezuela', -66.90, 10.50],
      ['Tunja/Boyaca a17_mig_am_453', -73.36, 5.55],
      ['Colombian Choco', -77.40, 7.50],
      ['Darien Seam Uraba West (-77.55, 8.65)', -77.55, 8.65],
      ['Darien Seam Uraba (-77.47, 8.63)', -77.47, 8.63],
      ['Darien Seam Coast (-77.45, 8.55)', -77.45, 8.55],
      ['Coastal Ecuador', -78.69, 1.45],
      ['Lima Peru', -77.04, -12.05],
    ]) {
      assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(lon, lat), -1, `${place} must return -1`);
    }

    // Side 0: North America & Northern Mexico (preserves Rio Grande overland continuity)
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-80.20, 25.80), 0, 'Miami Florida stays neutral (0)');
    assert.equal(worldGeo.caribbeanSouthAmericaBarrierSide(-100.00, 28.00), 0, 'Northern Mexico / Texas stays neutral (0)');
    assert.equal(
      worldGeo.crossesBiogeographicBarrier(-99.13, 19.43, -100.00, 28.00, 'americas'),
      false,
      'Central Mexico to Northern Mexico preserves overland Rio Grande continuity',
    );
    assert.equal(
      worldGeo.crossesBiogeographicBarrier(-79.50, 9.00, -75.50, 10.40, 'americas'),
      true,
      'Panama to Cartagena crosses Darien Gap barrier on americas',
    );
    assert.equal(
      worldGeo.crossesBiogeographicBarrier(-79.50, 9.00, -71.60, 10.60, 'world'),
      true,
      'Panama to Maracaibo crosses Darien Gap barrier on world',
    );

    const aShard = await corpusShards.loadRegionShard('americas');
    const amMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'americas', {
      worldScope: 'americas',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: aShard.ancientCohorts,
      extraModern: aShard.modernPopulations,
    });
    const worldMig = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'world', {
      worldScope: 'global',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: aShard.ancientCohorts,
      extraModern: aShard.modernPopulations,
    });

    // Verify Panama anchors are still genuinely present and Central America remains Mesoamerican
    assert.equal(amMig.points.some(pt => pt.id === 'a17_mig_am_597'), true, 'Panama PAPV_114 (a17_mig_am_597) must remain present on Americas Migration');
    assert.equal(amMig.points.some(pt => pt.id === 'a17_mig_am_603'), true, 'Panama PAPV_175 (a17_mig_am_603) must remain present on Americas Migration');
    assert.equal(
      sampleHybridCell(amMig, 9.90, -84.10).primary,
      'Mesoamerican & Caribbean Ancient',
      'Costa Rica Central America must remain Mesoamerican & Caribbean Ancient',
    );
    assert.equal(
      sampleHybridCell(amMig, 14.84, -89.14).primary,
      'Mesoamerican & Caribbean Ancient',
      'Honduras Copan Central America must remain Mesoamerican & Caribbean Ancient',
    );

    // Exhaustive northern Colombia & Venezuela check across BOTH Americas and Global scopes
    for (const [label, res, minCells] of [
      ['americas/migration', amMig, 15],
      ['world/migration', worldMig, 5],
    ]) {
      let checked = 0;
      let mesoPrimary = 0;
      let mesoSecondary = 0;
      for (let r = 0; r < res.rows; r++) {
        const lat = res.bounds.maxLat - (r / (res.rows - 1)) * (res.bounds.maxLat - res.bounds.minLat);
        if (lat < 7.0 || lat > 12.4) continue;
        for (let c = 0; c < res.cols; c++) {
          const lon = res.bounds.minLon + (c / (res.cols - 1)) * (res.bounds.maxLon - res.bounds.minLon);
          if (lon < -77.2 || lon > -60.0) continue;
          const idx = r * res.cols + c;
          if (!res.landMask[idx]) continue;
          checked++;
          const primary = res.primaryIdx[idx] >= 0 ? res.groupKeys[res.primaryIdx[idx]] : 'NONE';
          const secondary = res.secondaryIdx[idx] >= 0 ? res.groupKeys[res.secondaryIdx[idx]] : null;
          if (primary === 'Mesoamerican & Caribbean Ancient') mesoPrimary++;
          if (secondary === 'Mesoamerican & Caribbean Ancient') mesoSecondary++;
        }
      }
      assert.ok(checked >= minCells, `${label}: expected >= ${minCells} northern Colombia/Venezuela land cells, got ${checked}`);
      assert.equal(mesoPrimary, 0, `${label}: northern Colombia/Venezuela must have 0 Mesoamerican primary cells`);
      assert.equal(mesoSecondary, 0, `${label}: northern Colombia/Venezuela must have 0 Mesoamerican secondary cells`);
    }

    // Non-circular Darien Gap shock counterfactual: perturbing Panama + Central America causes 0 delta on mainland South America
    const baseAnchors = amMig.points.map(pt => ({
      lon: pt.lon,
      lat: pt.lat,
      weight: pt.n ?? 1,
      values: amMig.groupKeys.map(k => pt.slices.find(s => s.key === k)?.share ?? 0),
    }));
    let shockedCa = 0;
    const shockedAnchors = baseAnchors.map(a => {
      if (a.lon >= -118.0 && a.lon < -77.6 && a.lat >= 7.2 && a.lat <= 24.5) {
        shockedCa++;
        return { ...a, values: amMig.groupKeys.map((_, k) => (k === 0 ? 1 : 0)) };
      }
      return a;
    });
    assert.ok(shockedCa >= 5, `expected >= 5 Central America / Panama anchors to shock, got ${shockedCa}`);
    const kBase = kriging.solveMultiChannelKrigingGrids(baseAnchors, amMig.groupKeys.length, 'americas', {
      farFieldIdw: true,
      gridSize: { cols: amMig.cols, rows: amMig.rows },
      clampMin: 0,
      clampMax: 1,
    });
    const kShock = kriging.solveMultiChannelKrigingGrids(shockedAnchors, amMig.groupKeys.length, 'americas', {
      farFieldIdw: true,
      gridSize: { cols: amMig.cols, rows: amMig.rows },
      clampMin: 0,
      clampMax: 1,
    });
    let maxSaDelta = 0;
    let saChecked = 0;
    for (let r = 0; r < amMig.rows; r++) {
      const lat = amMig.bounds.maxLat - (r / (amMig.rows - 1)) * (amMig.bounds.maxLat - amMig.bounds.minLat);
      for (let c = 0; c < amMig.cols; c++) {
        const lon = amMig.bounds.minLon + (c / (amMig.cols - 1)) * (amMig.bounds.maxLon - amMig.bounds.minLon);
        if (!(lon >= -77.2 && lon <= -34.0 && lat >= -55.0 && lat <= 11.8)) continue;
        const idx = r * amMig.cols + c;
        if (!amMig.landMask[idx]) continue;
        saChecked++;
        for (let k = 0; k < amMig.groupKeys.length; k++) {
          const d = Math.abs(kBase.channelGrids[k][idx] - kShock.channelGrids[k][idx]);
          if (d > maxSaDelta) maxSaDelta = d;
        }
      }
    }
    assert.ok(saChecked >= 100, `expected >= 100 mainland South America cells, got ${saChecked}`);
    assert.ok(maxSaDelta < 1e-12, `perturbing Panama/Central America must cause 0 change in South America, got ${maxSaDelta}`);

    // Fine-grid Darien seam verification (no neutral 0 wedge at (-77.47, 8.63))
    const amFine = advancedMaps.computeHybridTerritoryMap('migration', 'migration', 'americas', {
      worldScope: 'americas',
      includePeriphery: false,
      granularity: 'parent',
      extraAncient: aShard.ancientCohorts,
      extraModern: aShard.modernPopulations,
      gridSize: { cols: 256, rows: 170 },
    });
    const seamCell = sampleHybridCell(amFine, 8.63, -77.47);
    assert.equal(seamCell.land, 1, 'Fine-grid Darien seam cell (-77.47, 8.63) must be real land');
    assert.notEqual(seamCell.primary, 'Mesoamerican & Caribbean Ancient', 'Fine-grid Darien seam cell must not bleed Mesoamerican primary');
    assert.notEqual(seamCell.secondary, 'Mesoamerican & Caribbean Ancient', 'Fine-grid Darien seam cell must not bleed Mesoamerican secondary');
  });
});





