/**
 * Archive reconciliation: a person the checks recognise is counted once. The first suite
 * pins each rule on small synthetic ledgers; the second runs the shipped shards against the ledger.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { placeProblems, readBorders } from '../scripts/m89-place-check.mjs';
import { cleanDoi, mergePeople, prepareRecords, statedDuplicates } from '../scripts/build-m89-archive-ledger.mjs';
import { adoptArchiveContext, adoptLabelCitation, adoptPoolCitation, correctPlaces, harvestArchivePins } from '../scripts/m89-archive-harvest.mjs';
import {
  AADR_DESCRIPTOR_DOI,
  canonicalId,
  parseLedger,
  pinsAgainstRecord,
  readLedger,
  reconcileUntilStable,
  reconcileWithLedger,
} from '../scripts/m89-archive-reconcile.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOI = '10.1000/example';

function person(id, over = {}) {
  return { ids: [id], lat: 51.1, lon: 1.3, date: 600, lo: 500, hi: 700, dois: [DOI], place: 'dover', ...over };
}

function row(groupId, n, over = {}) {
  return {
    groupId, display: groupId, n, effectiveN: n, epoch: 'migration', worldScope: 'europe',
    country: 'United Kingdom', site: 'Dover', lat: 51.1, lon: 1.3, dateMeanCe: 600, cal14cMinCe: 500, cal14cMaxCe: 700,
    primaryDoi: DOI, dois: [DOI], excludeFromKde: n < 3, coords: [], ...over,
  };
}

const people = count => Array.from({ length: count }, (_, i) => person(`buk${String(i + 1).padStart(3, '0')}`));
const summary = out => out.rows.map(r => [r.groupId, r.n]);

describe('archive reconciliation rules', () => {
  it('removes a pool whose people are all pinned, and shrinks one that is partly pinned', () => {
    const pins = [row('England_EMA_buk001', 1), row('England_EMA_buk002', 1)];
    const pool = row('England_Kent_SiteMean', 4, { site: 'United Kingdom' });
    assert.deepEqual(summary(reconcileWithLedger([...pins, pool], people(2))), [
      ['England_EMA_buk001', 1], ['England_EMA_buk002', 1],
    ]);
    const partly = reconcileWithLedger([...pins, row('England_Kent_(n=9)', 9)], people(5));
    assert.deepEqual(summary(partly).at(-1), ['England_Kent_(n=3)', 3]);
    assert.equal(partly.unrepresented.length, 0);
  });

  it('never lets two pools share the same people, and quarantines a pool that falls below three', () => {
    const out = reconcileWithLedger([row('England_A', 4), row('England_B', 4)], people(6));
    assert.deepEqual(summary(out), [['England_A', 4], ['England_B', 2]]);
    assert.equal(out.rows[1].excludeFromKde, true);
    assert.equal(out.rows[1].effectiveN, 2);
  });

  it('keeps one pin per person across CGG spellings, preferring calibrated coordinates', () => {
    assert.equal(canonicalId('CGG_2_107435'), canonicalId('cgg107435'));
    const out = reconcileWithLedger(
      [row('Denmark_IA_cgg_2_107435', 1, { coords: null }), row('Denmark_Roman_IA_cgg107435_ad_2', 1)],
      [person('cgg107435')],
    );
    assert.deepEqual(summary(out), [['Denmark_Roman_IA_cgg107435_ad_2', 1]]);
    assert.equal(out.changes[0].reason, 'same-person');
  });

  it('keeps distinct people whose labels differ only by sample number', () => {
    const out = reconcileWithLedger(
      [row('Albania_Medieval_i13834', 1), row('Albania_Medieval_i13836', 1)],
      [person('i13834'), person('i13836')],
    );
    assert.equal(out.changes.length, 0);
  });

  it('drops a second pin of one skeleton even when the archives list neither name', () => {
    const at = (groupId, over) => row(groupId, 1, { primaryDoi: '10.1000/newer', ...over });
    const cases = [
      ['Tunisia_Punic_p600BCE_i24040', 'Tunisia_Kerkouane_p600BCE_s24040_y1_e1_l'],
      ['Sweden_PittedWare_hem005', 'Sweden_Gotland_PittedWare_minus.SG_hem005_minus'],
      ['Hungary_MLSarmatian_afm_1255_mnt_a', 'Hungary_Sarmatian_afm_1255_ad_23'],
      ['Swiss_LN_p3025BCE_snpra45_fixedh', 'Switzerland_Swiss_LN_snpra45_fixedheader'],
    ];
    for (const [a, b] of cases) {
      const { changes } = reconcileWithLedger([at(a), at(b, { lat: 51.6, coords: null })], []);
      assert.deepEqual(changes.map(c => [c.row.groupId, c.reason]), [[b, 'same-person']]);
    }
    const distinct = [at('England_Sedgeford_p700CE_s3010'), at('England_N_i3010', { dateMeanCe: -3576, cal14cMinCe: -3700, cal14cMaxCe: -3500 })];
    assert.equal(reconcileWithLedger(distinct, []).changes.length, 0);
    assert.equal(reconcileWithLedger([at('China_IA_xjs1309_m7'), at('China_IA_xjs1309_m4')], []).changes.length, 0);
  });

  it('drops a named pin placed far away, and matches a reused name to the nearest person', () => {
    const casaCorona = person('crn002', { lat: 38.7, lon: -0.9 });
    const far = reconcileWithLedger(
      [row('Casa_Corona_crn002', 1, { lat: 38.7, lon: -0.9 }), row('Spain_Mesolithic_crn002', 1, { lat: 42.9, lon: -5.4 })],
      [casaCorona],
    );
    assert.equal(far.rows.length, 1);
    const latvia = person('lau001', { lat: 56.8, lon: 24.4 });
    const gotland = person('lau001', { lat: 57.3, lon: 18.6 });
    const viking = row('Sweden_Viking_lau001', 1, { lat: 57.3, lon: 18.6 });
    assert.equal(reconcileWithLedger([viking], [latvia, gotland]).personByPin.get(viking), gotland);
  });

  it('reports a named pin whose site or date contradicts its published record', () => {
    const check = over => {
      const pin = row('United_Kingdom_i26630', 1, over);
      const { personByPin } = reconcileWithLedger([pin], [person('i26630')]);
      return pinsAgainstRecord(personByPin).map(x => [x.place, x.date]);
    };
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ lat: 58.7 }), [[true, false]]);
    assert.deepEqual(check({ dateMeanCe: -650, cal14cMinCe: -700, cal14cMaxCe: -600 }), [[false, true]]);
  });

  it('leaves studies outside the archives alone unless a pool and its own pins overlap', () => {
    const outside = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'], lat: 40, lon: 20 };
    const pins = ['cor_9', 'haras', 'i30906_1240k_b'].map(id => row(`Site_IA_${id}`, 1, outside));
    assert.equal(reconcileWithLedger(pins, people(3)).changes.length, 0);
    const small = reconcileWithLedger([...pins, row('Site_IA', 3, outside)], people(3));
    assert.deepEqual(small.changes.map(c => [c.row.groupId, c.reason]), [['Site_IA', 'named-overlap']]);
    const large = reconcileWithLedger([...pins, row('Site_IA', 9, outside)], people(3));
    assert.deepEqual(summary(large), [['Site_IA', 9]]);
  });

  it('counts a study that the archives file under later papers against the same people', () => {
    const people = ['a01', 'a02', 'a03', 'a04'].map(id => person(id));
    const pins = people.slice(0, 3).map(p => row(`Denmark_IA_${p.ids[0]}`, 1));
    const average = doi => row('Denmark_Simonsborg_SiteMean', 3, { primaryDoi: doi, dois: [doi] });
    const kept = doi => reconcileUntilStable([...pins, average(doi)], people).rows.find(r => /Simonsborg/.test(r.groupId))?.n;
    assert.equal(kept('10.1038/s41586-025-09064-1'), 1);
    assert.equal(kept('10.1000/new-people'), 3);
  });

  it('finds a pool that restates pins under another name or place, and leaves separate people alone', () => {
    const at = i => Array.from({ length: 25 }, (_, d) => Number((0.03 * Math.sin((i + 1) * (d + 2) * 1.7)).toFixed(4)));
    const outside = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'], lat: 40, lon: 20 };
    const pins = Array.from({ length: 8 }, (_, i) => row(`Denmark_Langeland_Viking_x${i}a`, 1, { ...outside, coords: at(i) }));
    const average = list => at(0).map((_, d) => list.reduce((t, p) => t + p.coords[d], 0) / list.length);
    const pool = (groupId, n, coords, over) => row(groupId, n, { ...outside, coords, ...over });
    const removed = (...pools) => reconcileWithLedger([...pins, ...pools], []).changes.map(c => [c.row.groupId, c.reason]);
    const renamed = pool('Denmark_Kaagarden_Viking_SiteMean', 4, average(pins.slice(2, 6)), { lat: 40.1 });
    assert.deepEqual(removed(renamed), [['Denmark_Kaagarden_Viking_SiteMean', 'named-overlap']]);
    const moved = pool('Denmark_Langeland_Viking_SiteMean', 7, average(pins), { lat: 44 });
    assert.deepEqual(removed(moved), [['Denmark_Langeland_Viking_SiteMean', 'named-overlap']]);
    const misdated = pool('Denmark_Langeland_Viking_SiteMean', 4, average(pins.slice(0, 4)), { lat: 44, dateMeanCe: 60, cal14cMinCe: 0, cal14cMaxCe: 100 });
    assert.deepEqual(removed(misdated), [['Denmark_Langeland_Viking_SiteMean', 'named-overlap']], 'an exact match outweighs a poor date');
    assert.deepEqual(removed(pool('Denmark_Langeland_Viking_p600CE_s1', 4, at(40), { lat: 44 })), []);
    const outlier = row('Tibet_IA_Piyang_o', 1, { ...outside, coords: at(50) });
    assert.equal(reconcileWithLedger([outlier, pool('Tibet_IA_Piyang', 5, at(41), { lat: 40.5 })], []).changes.length, 0);
  });

  it('hands the study of a dropped average to its own pins', () => {
    const pins = ['mbv051', 'mbv052', 'mbv053'].map(id => row(`Sweden_Vasterhus_${id}`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI, lat: 59.3, lon: 18 }));
    const pool = row('Sweden_Vasterhus_SiteMean', 3, { primaryDoi: '10.1000/newer', lat: 63.2, lon: 14.5 });
    const { changes } = reconcileWithLedger([...pins, pool], []);
    assert.equal(adoptPoolCitation(changes), 3);
    assert.deepEqual(pins.map(p => p.primaryDoi), Array(3).fill('10.1000/newer'));
  });

  it('checks a row against its stated country, its label, and its site name', () => {
    const borders = readBorders();
    const at = (groupId, country, site, lat, lon) => row(groupId, 1, { country, site, lat, lon });
    const lucena = at('Spain_Cordoba_Lucena_i36197', 'Argentina', 'Cordoba', -31.417, -64.183);
    const bornholm = at('Denmark_Baltic_Bornholm_IA_cgg106751', 'Pakistan', 'Balti', 35.297, 75.633);
    const fujian = at('China_Fujian_LN_Tanshishan', 'China', 'Fujia', 37.105, 118.234);
    const swapped = at('Russia_Vyatichi_gor001', 'Russia', 'Puzhalova-gora', 42.68, 56.207);
    for (const wrong of [lucena, bornholm, fujian, swapped]) assert.notEqual(placeProblems(wrong, borders).length, 0, wrong.groupId);
    const fine = [
      at('China_C_xingyim11', 'China', 'Xingyi (Yunnan)', 24.19, 102.82), at('Poland_Legowo_Medieval_pca0165', 'Poland', 'Łęgowo', 52.79, 17.17),
      at('China_Shandong_LateDawenkou_N_g32008', 'China', 'Dawenkou', 35.973, 117.122), at('USA_Guam_Latte_i24239', 'Guam', 'Naton Beach Site', 13.52, 144.81),
      at('Austria_Avar_o3', 'Eastern Austria (Avar period)', 'Eastern Austria', 48, 16.7),
    ];
    for (const right of fine) assert.deepEqual(placeProblems(right, borders), [], right.groupId);
    assert.equal(correctPlaces([lucena, bornholm, fujian, ...fine]), 3);
    for (const fixed of [lucena, bornholm, fujian]) assert.deepEqual(placeProblems(fixed, borders), [], fixed.groupId);
    const exact = at('Denmark_Baltic_Bornholm_IA_cgg106751', 'Denmark', 'Slusegård', 54.9997, 14.9985);
    assert.equal(correctPlaces([exact]), 0, 'an island midpoint must not replace a known cemetery');
  });

  it('gives a named person the study that published them, and keeps a right citation', () => {
    const cited = ['10.1000/egypt', '10.1000/arc'];
    const pins = cited.map((doi, i) => row(`Anatolia_IA_i1473${i}`, 1, { primaryDoi: doi, dois: [doi] }));
    const known = pins.map((p, i) => ({ ids: [`i1473${i}`], lat: p.lat, lon: p.lon, date: p.dateMeanCe, lo: p.dateMeanCe, hi: p.dateMeanCe, dois: ['10.1000/arc'], site: p.site, country: p.country, group: p.groupId }));
    const counts = adoptArchiveContext(new Map(pins.map((p, i) => [p, known[i]])), known, pins, new Set(cited));
    assert.deepEqual([counts.citation, pins.map(p => p.primaryDoi)], [1, ['10.1000/arc', '10.1000/arc']]);
    const namesake = row('Russia_Chelyabinsk_BA_j6', 1, { primaryDoi: cited[0], dois: [cited[0]] });
    const cambridge = { ...known[0], ids: ['j6'], lat: namesake.lat + 5 };
    assert.equal(adoptArchiveContext(new Map([[namesake, cambridge]]), [cambridge], [namesake], new Set(cited)).citation, 0);
  });

  it('cites a published study that only the group label identifies', () => {
    const rows = ['Bulgaria_AquaeCalidae_Gothic_i41150', 'Bulgaria_N_Krepost'].map(id => row(id, 1, { primaryDoi: AADR_DESCRIPTOR_DOI }));
    assert.equal(adoptLabelCitation(rows), 1);
    assert.deepEqual(rows.map(r => r.primaryDoi), ['10.3389/fgene.2026.1864752', AADR_DESCRIPTOR_DOI]);
    const [seville, rhine] = ['Olalde2026_Rhine_VLBA020.AG', 'Olalde2026_Rhine_i1.AG'].map(id => row(id, 1, { primaryDoi: '10.1038/s41586-026-10111-8' }));
    assert.equal(adoptLabelCitation([seville, rhine]), 1);
    assert.deepEqual([seville.groupId, seville.primaryDoi], ['Spain_SW_Iberia_C_VLBA020.AG', '10.1126/sciadv.abi7038']);
  });

  it('holds back burials known only from a preprint, but keeps those a journal has published', () => {
    const arras = id => row(`England_EastYorkshire_Pocklington_Arras_IA_${id}`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI });
    const pool = row('England_EastYorkshire_Pocklington_Arras_IA_p225BCE_s1', 4, { primaryDoi: AADR_DESCRIPTOR_DOI });
    const { rows, changes } = reconcileWithLedger([arras('i11033'), arras('i21262'), pool], [person('i11033')]);
    assert.deepEqual(rows.map(r => r.groupId), ['England_EastYorkshire_Pocklington_Arras_IA_i11033']);
    assert.deepEqual(changes.map(c => c.reason), ['preprint-only', 'preprint-only']);
  });

  it('ignores modern rows and settles so that a second pass changes nothing', () => {
    const modern = row('English_Kent', 40, { epoch: 'modern' });
    const rows = [modern, row('England_A_(n=9)', 9), row('England_B', 5), row('England_EMA_buk001', 1)];
    const out = reconcileUntilStable(rows, people(7));
    assert.ok(out.rows.includes(modern));
    assert.equal(out.rows.filter(r => r.epoch !== 'modern').reduce((s, r) => s + r.n, 0), 7);
    assert.equal(reconcileWithLedger(out.rows, people(7)).changes.length, 0);
  });
});

describe('archive ledger and harvest', () => {
  const record = over => ({
    archive: 'aadr', pkg: 'aadr', key: 'aadr:x1', name: 'X001', names: ['x001'], ids: ['x001'], codes: [], lat: 50, lon: 10,
    date: 600, lo: 500, hi: 700, dois: [DOI], country: 'Germany', site: 'Example (Region)', group: 'Germany_EMA', sex: 'M',
    y: '', mt: '', approved: true, rejected: false, ...over,
  });
  const other = over => record({ archive: 'community', pkg: 'study', key: 'study:G12', name: 'G12', names: ['g12'], ids: ['g12'], ...over });

  it('accepts journal DOIs under 10.1101, upgrades known preprints, and rejects the rest', () => {
    assert.equal(cleanDoi('https://doi.org/10.1101/gr.276728.122'), '10.1101/gr.276728.122');
    assert.equal(cleanDoi('10.1101/2025.02.28.640770'), '10.1038/s41586-026-11198-9');
    assert.equal(cleanDoi('10.1101/2024.01.01.123456'), '');
  });

  it('merges one skeleton named differently by two archives only when its code is unambiguous', () => {
    const code = { codes: ['grave12'] };
    assert.equal(mergePeople([record(code), other(code)]).length, 1);
    assert.equal(mergePeople([record(code), other({ ...code, sex: 'F' })]).length, 2);
    const second = other({ ...code, key: 'study:G13', name: 'G13', names: ['g13'], ids: ['g13'] });
    assert.equal(mergePeople([record(code), other(code), second]).length, 3);
  });

  it('joins samples that an archive states to be one skeleton, but not twins or a denied match', () => {
    const says = AADR_Assessment_Warnings => statedDuplicates({ AADR_Assessment_Warnings });
    assert.deepEqual(says("skeletal code suggests may be a duplicate of I12491 but haven't yet checked genetically"), ['i12491']);
    assert.deepEqual(says('not.detected.as.a.duplicate.of.SB400B3_lib.SG.or.I5374.suggesting.contamination'), []);
    assert.deepEqual(statedDuplicates({ Relation_To: 'YPN033;YPN040', Relation_Degree: 'identical;first' }), ['ypn033']);
    assert.deepEqual(statedDuplicates({ Relation_To: 'A12', Relation_Degree: 'identical', Relation_Type: 'twin' }), []);
    const same = { dois: ['10.1000/other'], same: record({}).ids };
    assert.equal(mergePeople([record({}), other(same)]).length, 1);
    assert.equal(mergePeople([record({}), other({ ...same, lat: record({}).lat + 3 })]).length, 2);
    const swiss = (key, id, doi) => record({ key, name: id, names: [id], ids: [id], stems: [], codes: [], dois: [doi] });
    const pairs = [swiss('a', 'sx17', '10.1038/s41467-020-15560-x'), swiss('b', 'tu904sx17', '10.2144/btn-2020-0100'), swiss('c', 'aesch22', '10.1038/s41467-020-15560-x'), swiss('d', 'aes22', '10.2144/btn-2020-0100')];
    assert.equal(mergePeople(prepareRecords(pairs)).length, 2);
  });

  it('keeps samples that differ only by a final number apart, and corrects known archive slips', () => {
    const lp = (n, over) => other({ key: `study:LP111_${n}`, name: `LP111_${n}`, names: [`lp111${n}`], ids: [`lp111${n}`], stems: ['lp111'], ...over });
    assert.equal(mergePeople(prepareRecords([lp(2), lp(8)])).length, 2);
    const short = record({ key: 'aadr:LP111', names: ['lp111'], ids: ['lp111'], stems: [] });
    assert.equal(mergePeople(prepareRecords([lp(2), short])).length, 1);
    const [fixed] = prepareRecords([record({ stems: [], date: 671, lo: -790, hi: -550 })]);
    assert.equal(fixed.date, -670);
    const [boncuklu, cayonu] = prepareRecords(['Bon005', 'cay011'].map(name => record({ name, stems: [], site: 'Boncuklu', lat: 38.2153, lon: 39.7526 })));
    assert.deepEqual([boncuklu.lat, cayonu.lat], [37.75, 38.2153]);
    const [primrose] = prepareRecords([record({ name: 'prs009-ALL_DATA.SG', stems: [], site: 'Midhowe Chambered Cairn', country: 'United Kingdom', lat: 59.15654, lon: -3.09914 })]);
    assert.deepEqual([primrose.site, primrose.country, primrose.lat], ['Primrose Grange', 'Ireland', 54.2469]);
  });

  it('harvests only provably new people and reports why the others were refused', () => {
    const corpus = [row('Germany_EMA_zzz999', 1, { country: 'Germany', lat: 52, lon: 11 })];
    const base = { ...record({}), archives: ['aadr'] };
    const cases = {
      kept: base,
      quality: { ...base, ids: ['x002'], approved: false },
      'no-peer-reviewed-study-doi': { ...base, ids: ['x003'], dois: [AADR_DESCRIPTOR_DOI] },
      'no-coordinates': { ...base, ids: ['x004'], lat: 0, lon: 0 },
      'date-span': { ...base, ids: ['x005'], lo: -2000 },
      'label-date-conflict': { ...base, ids: ['x006'], group: 'Germany_Viking', date: -950, lo: -1000, hi: -900 },
      'possible-archive-twin': { ...base, ids: ['x007'], possibleTwin: true },
      'coordinates-far-from-country': { ...base, ids: ['x008'], lat: -30 },
      'no-ancient-date': { ...base, ids: ['x009'], date: 1900, lo: 1890, hi: 1910 },
      'possible-corpus-twin': { ...base, ids: ['x010'], lat: 52, lon: 11 },
    };
    const everyone = Object.values(cases);
    const { pins, rejected } = harvestArchivePins(everyone, corpus, {
      unrepresented: new Set(everyone.map(p => p.ids[0])), pins: new Set(),
    });
    assert.equal(pins.length, 1);
    assert.equal(pins[0].coords, null);
    assert.equal(pins[0].groupId, 'Germany_EMA_x001');
    delete cases.kept;
    assert.deepEqual(rejected, Object.fromEntries(Object.keys(cases).map(k => [k, 1])));
  });
});

describe('shipped M89 corpus against the archives', () => {
  it('needs no reconciliation and never counts a site above its published people', async () => {
    const imp = f => import(pathToFileURL(path.join(ROOT, 'dist', f)).href);
    const { M89_SHARD_MANIFEST } = await imp('m89Manifest.js');
    const loader = await imp('m89Loader.js');
    const read = p => new Uint8Array(readFileSync(path.join(ROOT, 'shards', 'm89', ...p.split('/'))));
    const dict = loader.decodeM89SharedDictBytes(read('shared-dict.ohge'));
    const rows = M89_SHARD_MANIFEST.shards.flatMap(
      e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows,
    );
    const ledger = readLedger();
    assert.ok(ledger.length > 19_000, `ledger ${ledger.length}`);
    const { changes } = reconcileWithLedger(rows, ledger);
    assert.deepEqual(changes.map(c => `${c.reason}: ${c.row.groupId}`), []);

    // The gate shares its matching rules with the builder, so look for repeated people another way.
    const singles = rows.filter(r => r.n === 1);
    const numbered = Map.groupBy(
      singles.flatMap(r => [...r.groupId.matchAll(/(?<![a-z0-9])[si](\d{4,6})(?![a-z0-9])/gi)].map(m => ({ r, code: m[1] }))),
      x => x.code,
    );
    const repeated = [];
    for (const [code, list] of numbered) {
      const [a, ...rest] = [...new Set(list.map(x => x.r))];
      for (const b of rest) {
        if (Math.hypot(a.lat - b.lat, a.lon - b.lon) <= 2.5 && Math.abs(a.dateMeanCe - b.dateMeanCe) <= 1500) repeated.push(code);
      }
    }
    assert.deepEqual(repeated, []);

    // Dover Buckland was the case that exposed the double count: 180 corpus people for 74 burials.
    const atDover = r => Math.hypot(r.lat - 51.14, r.lon - 1.3) < 0.08;
    const dover = rows.filter(r => r.epoch !== 'modern' && atDover(r)).reduce((s, r) => s + r.n, 0);
    assert.ok(dover <= ledger.filter(atDover).length, `Dover ${dover}`);
  });

  it('fails when a double-counting pool is put back', () => {
    const ledger = parseLedger('# header\r\nbuk001,sk1\t51.1\t1.3\t600\t500\t700\t10.1000/example\tdover\r\n');
    assert.equal(ledger[0].place, 'dover');
    const { changes } = reconcileWithLedger([row('England_EMA_buk001', 1), row('England_Kent_SiteMean', 42)], ledger);
    assert.deepEqual(changes.map(c => [c.from, c.to]), [[42, 0]]);
  });
});
