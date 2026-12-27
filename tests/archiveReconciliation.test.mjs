/**
 * Archive reconciliation: a person the checks recognise is counted once. The first suite
 * pins each rule on small synthetic ledgers; the second runs the shipped shards against the ledger.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { placeFromLabel, placeProblems, readBorders, readLocalities } from '../scripts/m89-place-check.mjs';
import { cleanDoi, libraryOwner, mergePeople, olderNames, prepareRecords, sharedLibraries, splitMixedNumbers, statedDuplicates } from '../scripts/build-m89-archive-ledger.mjs';
import { adoptArchiveContext, adoptLabelCitation, correctPlaces, correctPunicDates, harvestArchivePins, placeByLabel } from '../scripts/m89-archive-harvest.mjs';
import { isAssumedDate, isMisdated, labelConflictsWithDate, settleAssumedDates } from '../scripts/m89-dates.mjs';
import {
  AADR_DESCRIPTOR_DOI,
  canonicalId,
  namesBurial,
  parseLedger,
  peopleNamedTwice,
  personKey,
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
const labels = out => out.rows.map(r => r.groupId);
const drops = out => out.changes.map(c => [c.row.groupId, c.reason]);

describe('archive reconciliation rules', () => {
  it('drops averages of unnamed people and burials without a name, whatever the archives list', () => {
    const rows = [row('England_EMA_buk001', 1), row('England_Kent_SiteMean', 4), row('England_Kent', 1), row('English_Kent', 40, { epoch: 'modern' })];
    const out = reconcileWithLedger(rows, people(9));
    assert.deepEqual(drops(out), [['England_Kent_SiteMean', 'unnamed-average'], ['England_Kent', 'unnamed']]);
    assert.equal(out.unrepresented.length, 8, 'the other eight people stay free for rows that name them');
    assert.equal(reconcileUntilStable(rows, people(9)).rows.length, 2);
    assert.equal(reconcileWithLedger(out.rows, people(9)).changes.length, 0, 'a second run changes nothing');
  });

  it('tells a burial with a name from a group, a culture, or a truncated label', () => {
    const named = ['Austria_N_LBK.AG_i24282_ag_bc_5', 'England_Edix_Hill_EarlyAngloSaxon_584_ad_575_cov', 'Portugal_Algarve_Medieval_PT_24178', 'Germany_Bonn_t2_beethoven', 'Hungary_Bela_of_Macso', 'Nepal_1500BP_p450CE_s35', 'China_Qianweigou_LateMing_m4n_ad_1660_co', 'Greenland_Saqqaq_inuk', 'China_Hami_TangDynasty_m1_3_ad_750_co', 'Iceland_Christian_DAV-A8', 'Hungary_Hun_SEI-5'];
    const unnamed = ['Armenia_LBA_Keti', 'Germany_LN_Wartberg_o2', 'Spain_EN_w5', 'Hungary_Avar_Period_(East_Asian-Mixed_Profile)_o1', 'MP_brc', 'SP', 'Bulgaria_N_published_p6000BCE', 'Peru_Chincha_LH.SG_-_Bongers_2020', 'Bolivia_Carangas_1000-1470_CE', 'Argentina_Pampas_6800BP', 'Ukraine_Eneolithic_Usatove_ukraine_odesa'];
    assert.deepEqual(named.filter(id => !namesBurial(row(id, 1))), []);
    assert.deepEqual(unnamed.filter(id => namesBurial(row(id, 1))), []);
  });

  it('reads a plain library number as a hint that must fit the place or the date', () => {
    const grike = person('i3056', { lat: 54.2, lon: -2.4, date: 719, lo: 660, hi: 780 });
    const at = (groupId, over) => row(groupId, 1, { coords: null, ...over });
    const matched = (r, p) => reconcileWithLedger([r], [p]).personByPin.has(r);
    const ribblesdale = at('England_Ribblesdale_s3056', { lat: 54.2, lon: -2.4, dateMeanCe: 719 });
    assert.ok(matched(ribblesdale, grike));
    assert.deepEqual(drops(reconcileWithLedger([ribblesdale, at('England_EMA_i3056', { lat: 54.2, lon: -2.4, dateMeanCe: 719, coords: [] })], [grike])), [['England_Ribblesdale_s3056', 'same-person']]);
    assert.ok(matched(at('England_Medieval_s3056', { lat: 53.2, lon: -0.5, dateMeanCe: 719 }), grike), 'the date fits');
    const neolithic = person('i3010', { lat: 52.7, lon: 0.6, date: -3576, lo: -3700, hi: -3500 });
    assert.ok(!matched(at('England_Sedgeford_p700CE_s3010', { lat: 56.1, lon: 0.55, dateMeanCe: 700 }), neolithic), 'a grave number');
    // The archives list library S30303 of an English skeleton, and I30303 is somebody in China.
    const english = person('i21388', { ids: ['i21388', 's30303'] });
    assert.ok(!matched(at('China_Sanlihe_Longshan_i30303', { country: 'China', lat: 36.2, lon: 120, dateMeanCe: -2154, cal14cMinCe: -2200, cal14cMaxCe: -2100 }), english));
    assert.ok(matched(at('England_EMA_i30303'), english));
  });

  it('keeps one pin per person across CGG spellings, preferring calibrated coordinates', () => {
    assert.equal(canonicalId('CGG_2_107435'), canonicalId('cgg107435'));
    const out = reconcileWithLedger(
      [row('Denmark_IA_cgg_2_107435', 1, { coords: null }), row('Denmark_Roman_IA_cgg107435_ad_2', 1)],
      [person('cgg107435')],
    );
    assert.deepEqual(labels(out), ['Denmark_Roman_IA_cgg107435_ad_2']);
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
    assert.deepEqual(check({ dateMeanCe: 950, cal14cMinCe: 900, cal14cMaxCe: 1000 }), [[false, true]], 'the two ranges do not meet');
    assert.deepEqual(check({ dateMeanCe: -650, cal14cMinCe: -700, cal14cMaxCe: -600 }), [[false, true]]);
    const undated = row('Colombia_i23722', 1);
    const known = reconcileWithLedger([undated], [person('i23722', { date: NaN, lo: NaN, hi: NaN })]).personByPin;
    assert.deepEqual([known.size, pinsAgainstRecord(known).length], [1, 0], 'a record without a date contradicts nothing');
    // However large the error, a worldwide accession still names the person.
    assert.deepEqual(check({ dateMeanCe: -20000, cal14cMinCe: -20100, cal14cMaxCe: -19900, epoch: 'prehistoric' }), [[false, true]]);
    assert.deepEqual(check({ lat: 25, lon: 60 }), [[true, false]]);
    const yana = row('Russia_Yana RHS_yana1', 1, { dateMeanCe: 630 });
    const { personByPin } = reconcileWithLedger([yana], [person('yana1', { date: -30000, lo: -30100, hi: -29900 })]);
    assert.equal(pinsAgainstRecord(personByPin).length, 1);
  });

  it('knows a person whose name has no digit, at the right site and date only', () => {
    const mota = person('=mota', { date: -2520, lo: -2576, hi: -2465 });
    const at = (groupId, over) => row(groupId, 1, { dateMeanCe: -2520, cal14cMinCe: -2600, cal14cMaxCe: -2400, ...over });
    const { changes } = reconcileWithLedger([at('Ethiopia_Mota_Cave_i5950'), at('Ethiopia_Mota_Cave'), at('Ethiopia_4500BP_mota')], [mota]);
    assert.equal(changes.length, 2);
    const medieval = row('Ethiopia_Medieval_Mota_o1', 1, { dateMeanCe: 1150, cal14cMinCe: 1100, cal14cMaxCe: 1200, primaryDoi: '10.1000/newer' });
    assert.equal(reconcileWithLedger([medieval], [mota]).personByPin.size, 0);
  });

  it('drops a burial known only by a word when it repeats another one', () => {
    const at = x => Array.from({ length: 25 }, (_, d) => Number((x * Math.sin(d + 1)).toFixed(4)));
    const newer = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'], country: 'Germany' };
    const known = row('Germany_EN_LBK_lbk380', 1, { ...newer, coords: at(0.03), dateMeanCe: -5100 });
    const word = (x, over) => row('Germany_EN_Hof_stuttgart', 1, { ...newer, coords: at(x), dateMeanCe: -5000, ...over });
    const count = other => drops(reconcileWithLedger([known, other], [])).length;
    assert.equal(count(word(0.034)), 1, 'two versions of one genome');
    assert.equal(count(word(0.045)), 0, 'another person of the site');
    assert.equal(count(word(0.034, { lat: 53, dateMeanCe: -4000 })), 0, 'another place and time needs a closer match');
    assert.equal(count(word(0.032, { lat: 53, country: 'NE Germany', dateMeanCe: -6500, cal14cMinCe: -10000, cal14cMaxCe: -3001 })), 1, 'a row dated only by its period');
    const levant = { ...newer, lat: 31.7, lon: 34.6, dateMeanCe: -1200 };
    const pair = [row('Israel_Ashkelon_IAI_ash066', 1, { ...levant, country: 'Israel', coords: at(0.05) }), row('Levant_IAI_Philistine_ashkelon', 1, { ...levant, country: 'Levant', lat: 32.4, coords: at(0.052) })];
    assert.equal(drops(reconcileWithLedger(pair, [])).length, 1, 'a region is compared with the countries in it');
  });

  it('reads through the tags that a study adds to a sample name', () => {
    const niemcza = person('pca0133', { date: 950, lo: 900, hi: 1000 });
    const twice = ['Poland_IA_p950CE_pca0133', 'Poland_MA_Slav_p950CE_pca0133maniemc'].map(id => row(id, 1, { dateMeanCe: 950, primaryDoi: `10.1000/${id.length}` }));
    assert.deepEqual(reconcileWithLedger(twice, [niemcza]).changes.map(c => [c.row, c.reason]), [[twice[1], 'same-person']]);
    const chyl = row('Poland_BA_Trzciniec_chyl23_551trzc', 1);
    assert.equal(reconcileWithLedger([chyl], [person('poz551')]).personByPin.size, 1);
    const ashkelon = row('Levant_Ashkelon_LBA_ash34', 1, { country: 'Levant' });
    assert.equal(reconcileWithLedger([ashkelon], [person('ash034')]).personByPin.size, 1);
    const extract = date => reconcileWithLedger([row('Iran_Parthian_irn24w', 1, { dateMeanCe: date, cal14cMinCe: date - 50, cal14cMaxCe: date + 50 })], [person('irn24', { date: 600 })]).personByPin.size;
    assert.deepEqual([extract(700), extract(1500)], [1, 0], 'a bare name is only a hint, so the date must agree');
  });

  it('drops a numbered pin that no study claims when place, date, and coordinates repeat a known person', () => {
    const coords = Array.from({ length: 25 }, (_, d) => Number((0.03 * Math.sin(d + 1)).toFixed(4)));
    const known = row('Belgium_EarlyMedieval_st0132', 1, { coords, dateMeanCe: 878 });
    const grave = date => row('Belgium_Sint-Truiden_olv944', 1, { coords, dateMeanCe: date, primaryDoi: AADR_DESCRIPTOR_DOI });
    const dropped = date => reconcileWithLedger([known, grave(date)], [person('st0132', { date: 878 })]).changes.length;
    assert.deepEqual([dropped(872), dropped(600)], [1, 0]);
  });

  it('holds back a row without a person when its own dates contradict its label', () => {
    const at = (groupId, date) => row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date - 50, cal14cMaxCe: date + 40 });
    const wrong = [at('Austria_EBA_Unetice_Hill', 490), at('Czechia_IA_La_Tene_o1', 1751)];
    const fine = [at('Vietnam_BA_DongSon', 3), at('Turkey_Medieval_(Anatolian_BA_Profile)', 1000), at('China_LBA_IA_x1', 260), at('England_EBA_i21306', -197)];
    assert.deepEqual(settleAssumedDates([...wrong, ...fine], new Map([[fine[3], person('i21306', { date: -197 })]])).held, wrong);
  });

  it('replaces a made-up date with the record, or else with the whole period', () => {
    const made = (groupId, date, epoch) => row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date - 75, cal14cMaxCe: date + 75, epoch });
    const known = made('Germany_Mesolithic_Falkenstein', -5000, 'prehistoric');
    const unknown = made('Mongolia_IA_Sagly', -200, 'iron_age');
    const iceAge = made('France_UP_Gravettian_Ormesson', -5000, 'prehistoric');
    const measured = row('Austria_N_LBK_i1', 1, { dateMeanCe: -5000, cal14cMinCe: -5210, cal14cMaxCe: -4850, epoch: 'prehistoric' });
    assert.deepEqual([known, unknown, iceAge, measured].map(isAssumedDate), [true, true, true, false]);
    const { held, archive, period } = settleAssumedDates([known, unknown, iceAge, measured], new Map([[known, person('x1', { date: -7211, lo: -7472, hi: -7042 })]]));
    assert.deepEqual([held, archive, period], [[iceAge], 1, 1]);
    const middles = [[-2400, 1200], [-250, 550], [525, 225], [1100, 350]].map(([date, half]) => row('Croatia_Site', 1, { dateMeanCe: date, cal14cMinCe: date - half, cal14cMaxCe: date + half }));
    assert.ok(middles.every(isAssumedDate), 'the middle of a period with half its length either way');
    assert.equal(isAssumedDate({ ...middles[2], groupId: 'Hungary_Hegyko_p525CE_s1' }), false);
    const goth = made('Romania_Ostrogoth_Hill', 1150, 'medieval');
    settleAssumedDates([goth], new Map());
    assert.deepEqual([goth.epoch, goth.cal14cMinCe, goth.cal14cMaxCe], ['migration', 250, 849], 'the label allows one period only');
    assert.deepEqual([known.dateMeanCe, known.cal14cMinCe, unknown.cal14cMinCe, unknown.cal14cMaxCe], [-7211, -7472, -800, 249]);
    const misdated = groupId => isMisdated(row(groupId, 1, { dateMeanCe: -5000, cal14cMinCe: -5100, cal14cMaxCe: -4900 }));
    assert.deepEqual(['Georgia_UP_Dzudzuana', 'Germany_Medieval_x1', 'Germany_Bavaria_N', 'Spain_Navarra_N', 'England_Monkton_up_Wimborne_N', 'Italy_Grotta_Romanelli', 'Eneolithic-Medieval_p5000BCE_x1'].map(misdated), [true, true, false, false, false, false, false]);
  });

  it('moves a row to the site its label names, but not to a namesake abroad', () => {
    const ledger = [person('m1', { lat: 43.531, lon: 16.26, place: 'trogir' }), person('m2', { lat: 37.983, lon: -1.117, place: 'sannicolas' })];
    const at = (groupId, country, lat, lon) => row(groupId, 1, { country, site: country, lat, lon });
    const trogir = at('Croatia_Roman_Empire_Trogir_(East_Med_Profile)', 'Croatia', 45.102, 15.82);
    const island = at('USA_SanNicolas_p175CE', 'United States', 33.2, -119.5);
    const known = at('Croatia_Trogir_x7', 'Croatia', 45.102, 15.82);
    assert.equal(placeByLabel([trogir, island, known], ledger, r => r === known).moved, 1);
    assert.deepEqual([trogir.lat, trogir.site, island.lat, known.lat], [43.531, 'Trogir', 33.2, 45.102]);
    assert.equal(placeFromLabel(trogir, [], readLocalities(ledger), readBorders()), null);
    const beijing = row('China_Beijing_Qianweigou_LateQing_m1n', 1, { country: 'China', site: 'Baoding', lat: 38.87, lon: 115.46 });
    const borrowed = row('Austria_IA_Hallein_o2', 1, { country: 'Austria', site: 'Franzhausen', lat: 47.68, lon: 13.1, primaryDoi: AADR_DESCRIPTOR_DOI });
    assert.deepEqual(placeByLabel([beijing, borrowed], [], () => false), { moved: 1, renamed: 1 });
    assert.deepEqual([beijing.site, beijing.lat, borrowed.site, borrowed.lat], ['Qianweigou (Beijing)', 39.9, 'Hallein', 47.68]);
  });

  it('leaves burials of studies outside the archives alone', () => {
    const outside = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'], lat: 40, lon: 20 };
    const pins = ['cor_9', 'haras', 'i30906_1240k_b'].map(id => row(`Site_IA_${id}`, 1, outside));
    assert.equal(reconcileWithLedger(pins, people(3)).changes.length, 0);
  });

  it('counts a grave number the archives do not list as one of the people of that study and site', () => {
    const graves = ['grave12', 'grave13', 'grave14'].map(id => row(`England_EMA_${id}`, 1));
    const out = reconcileWithLedger([row('England_EMA_buk001', 1), ...graves], people(3));
    assert.deepEqual(drops(out), [['England_EMA_grave14', 'archive-count']]);
    assert.equal(out.unrepresented.length, 0);
    assert.equal(reconcileWithLedger([row('England_EMA_i99999', 1), ...people(1).map(p => row(`England_EMA_${p.ids[0]}`, 1))], people(1)).changes.length, 0, 'a worldwide number is a person of its own');
  });

  it('reports archive people whom two rows name', () => {
    const skeleton = person('i11048', { ids: ['i11048', 'i32545'] });
    const rows = [row('Russia_Rostovka_I11048', 1), row('Russia_Seima_i32545', 1), row('Russia_Rostovka_i11049', 1)];
    assert.deepEqual(peopleNamedTwice(rows, [skeleton, person('i11049')]).map(x => [x.person.ids[0], x.rows.length]), [['i11048', 2]]);
    assert.deepEqual(peopleNamedTwice(rows.slice(1), [skeleton, person('i11049')]), []);
  });

  it('drops a genome that its paper only reused when the original study is not known', () => {
    const reused = { primaryDoi: '10.1038/s41467-024-46161-7', dois: ['10.1038/s41467-024-46161-7'], coords: null };
    const { changes, personByPin } = reconcileWithLedger([row('Estonia_BA_xx14', 1, reused), row('Estonia_BA_yy15', 1, reused)], [person('yy15')]);
    assert.deepEqual([changes.map(c => [c.row.groupId, c.reason]), personByPin.size], [[['Estonia_BA_xx14', 'republished']], 1]);
  });

  it('reads a date limit from a period name, but not from a phase such as "C_IA_c"', () => {
    const at = (groupId, date) => isMisdated(row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date, cal14cMaxCe: date }));
    assert.deepEqual([at('Albania_Early_Modern_Bardhoc', -500), at('Slovakia_LIA_La_Tene', -5187), at('Norway_CA_Dagger_Period', 1200)], [true, true, true]);
    assert.deepEqual([at('Spain_C_IA_c', -2900), at('Albania_Early_Modern_Bardhoc', 1600), at('Slovakia_LIA_La_Tene', -200)], [false, false, false]);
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
    assert.equal(correctPlaces([lucena, bornholm, ...fine]), 2);
    for (const fixed of [lucena, bornholm]) assert.deepEqual(placeProblems(fixed, borders), [], fixed.groupId);
    const hospital = at('England_Cambridgeshire_Medieval_EarlyModern_jds146', 'United Kingdom', 'Cambridgeshire (England)', 52.205, 0.1225);
    assert.deepEqual([correctPlaces([hospital]), hospital.epoch, hospital.cal14cMaxCe], [1, 'medieval', 1511]);
    const bacho = at('Bulgaria_IUP_f6_620', 'Bulgaria', 'Bacho-Kiro Cave', 42.948, 24.43);
    assert.deepEqual([correctPlaces([bacho]), bacho.lon], [1, 25.4303], 'an archive position error is corrected in the corpus too');
    const exact = at('Denmark_Baltic_Bornholm_IA_cgg106751', 'Denmark', 'Slusegård', 54.9997, 14.9985);
    assert.equal(correctPlaces([exact]), 0, 'an island midpoint must not replace a known cemetery');
  });

  it('gives a named person the study that published them, and keeps a right citation', () => {
    const cited = ['10.1000/egypt', '10.1000/arc'];
    const pins = cited.map((doi, i) => row(`Anatolia_IA_i1473${i}`, 1, { primaryDoi: doi, dois: [doi] }));
    const known = pins.map((p, i) => ({ ids: [`i1473${i}`], lat: p.lat, lon: p.lon, date: p.dateMeanCe, lo: p.dateMeanCe, hi: p.dateMeanCe, dois: ['10.1000/arc'], site: p.site, places: ['dover'], country: p.country, group: p.groupId }));
    const counts = adoptArchiveContext(new Map(pins.map((p, i) => [p, known[i]])), known, pins, new Set(cited));
    assert.deepEqual([counts.citation, pins.map(p => p.primaryDoi)], [1, ['10.1000/arc', '10.1000/arc']]);
    const oise = { ...known[0], ids: ['oi1'], site: 'Les Marmousets', lat: 40 };
    const borrower = row('France_LaTene_i14730', 1, { site: 'Les Marmousets', primaryDoi: cited[1], dois: [cited[1]] });
    const owner = { ...known[0], site: 'Bucy-le-Long', places: ['bucylelong'] };
    const adopted = adoptArchiveContext(new Map([[borrower, owner]]), [owner, oise], [borrower], new Set(cited));
    assert.deepEqual([adopted.site, borrower.site], [1, 'Bucy-le-Long'], 'the site name belongs to another cemetery');
    const woman = row('Germany_BA_i14730', 1, { ySubcladeShares: { 'R-L2': 1 }, mtSubcladeShares: { N: 1 }, primaryDoi: cited[1], dois: [cited[1]] });
    const man = row('Germany_BA_i14731', 1, { ySubcladeShares: { 'R-L2': 1 }, mtSubcladeShares: { K1a: 1 }, primaryDoi: cited[1], dois: [cited[1]] });
    const sexed = [{ ...known[0], sex: 'F', mt: 'U4a' }, { ...known[1], sex: 'M', mt: 'k1a' }];
    assert.equal(adoptArchiveContext(new Map([[woman, sexed[0]], [man, sexed[1]]]), sexed, [woman, man], new Set(cited)).haplogroup, 2);
    assert.deepEqual([woman.ySubcladeShares, woman.mtSubcladeShares, man.ySubcladeShares, man.mtSubcladeShares], [undefined, undefined, { 'R-L2': 1 }, { K1a: 1 }]);
    const lineage = row('Mexico_i14731', 1, { ySubcladeShares: { I2a1a: 1 }, primaryDoi: cited[1], dois: [cited[1]] });
    adoptArchiveContext(new Map([[lineage, { ...known[1], sex: 'M', y: 'Q-M3' }]]), [{ ...known[1], sex: 'M', y: 'Q-M3' }], [lineage], new Set(cited));
    assert.equal(lineage.ySubcladeShares, undefined, 'the record has another main lineage');
    const namesake = row('Russia_Chelyabinsk_BA_j6', 1, { primaryDoi: cited[0], dois: [cited[0]] });
    const cambridge = { ...known[0], ids: ['j6'], lat: namesake.lat + 5 };
    assert.equal(adoptArchiveContext(new Map([[namesake, cambridge]]), [cambridge], [namesake], new Set(cited)).citation, 0);
  });

  it('takes the place and date of the record when a row does not fit it', () => {
    const cited = new Set([DOI]);
    const adopt = (over, facts) => {
      const r = row('Hungary_EMA_afm273', 1, over);
      const p = { ...person('afm273'), site: 'Farkas-major', places: ['farkasmajor'], country: 'United Kingdom', group: 'Hungary_EMA', ...facts };
      adoptArchiveContext(new Map([[r, p]]), [p], [r, row('England_x1', 1)], cited);
      return r;
    };
    assert.deepEqual([adopt({}).site, adopt({ lat: 51.4 }).lat], ['Farkas-major', 51.1]);
    const late = adopt({ dateMeanCe: 760, cal14cMinCe: 760, cal14cMaxCe: 800 });
    assert.deepEqual([late.dateMeanCe, late.cal14cMinCe, late.cal14cMaxCe], [600, 500, 700], 'outside the published range');
    const single = adopt({ dateMeanCe: 650, cal14cMinCe: 650, cal14cMaxCe: 650 });
    assert.deepEqual([single.dateMeanCe, single.cal14cMinCe, single.cal14cMaxCe], [650, 500, 700], 'a single year hides the range');
    assert.equal(adopt({ dateMeanCe: 650, cal14cMinCe: 640, cal14cMaxCe: 660 }).cal14cMinCe, 640, 'a narrower date can be the better one');
    const signless = adopt({ dateMeanCe: 690, cal14cMinCe: -700, cal14cMaxCe: 690 });
    assert.deepEqual([signless.cal14cMinCe, signless.cal14cMaxCe], [500, 700], 'the start lost its sign');
    assert.equal(adopt({ dateMeanCe: 300, cal14cMinCe: 280, cal14cMaxCe: 320 }, { dateDoubt: true }).dateMeanCe, 300, 'the archive doubts its own date');
  });

  it('restores the minus sign of burials at Kerkouane, and rejects a label of the wrong era', () => {
    const rows = [row('Tunisia Iron Age_p725CE_r11751_sg', 1, { site: 'Kerkouane', dateMeanCe: 728, cal14cMinCe: 678, cal14cMaxCe: 778 }), row('Tunisia_Punic_r11746', 1, { site: 'Kerkouene (Nabeul)', dateMeanCe: -535 })];
    assert.equal(correctPunicDates(rows), 1);
    assert.deepEqual([rows[0].groupId, rows[0].dateMeanCe, rows[0].cal14cMinCe, rows[0].cal14cMaxCe, rows[0].epoch], ['Tunisia Iron Age_p725BCE_r11751_sg', -728, -778, -678, 'iron_age']);
    assert.deepEqual([['CE_irn01', -330], ['CE_irn01', 330], ['BCE_irn29', -1700], ['BCE_irn29', 1700]].map(([id, date]) => labelConflictsWithDate(id, date)), [true, false, false, true]);
  });

  it('knows a burial by its grave or collection code within one study and site', () => {
    const buried = person('buk059', { codes: ['414'] });
    const at = over => row('England_Dover Buckland_p475CE_414', 1, { coords: null, dateMeanCe: 480, ...over });
    const matched = (r, l) => reconcileWithLedger([r], l).personByPin.has(r);
    assert.ok(matched(at(), [buried]));
    assert.ok(!matched(at({ primaryDoi: '10.1000/other' }), [buried]), 'every cemetery has such numbers');
    assert.ok(!matched(at({ lat: 53 }), [buried]));
    assert.ok(!matched(at(), [buried, person('buk060', { codes: ['414'] })]), 'two people fit');
    const graves = [person('uoo049', { codes: ['5773107'] }), person('uoo004', { codes: ['577326'] })];
    assert.ok(matched(row('Yuzhniy Oleniy Ostrov_p6025BCE_5773_107_grave', 1, { coords: null }), graves));
  });

  it('lets an AADR number outweigh a group name that is also the name of somebody else', () => {
    const [woman, man] = [person('latviamn2', { ids: ['latviamn2', 'i4631'] }), person('i4436')];
    const pin = row('Latvia_MN-2_i4436', 1);
    assert.equal(reconcileWithLedger([pin], [woman, man]).personByPin.get(pin), man);
  });

  it('knows a person by the second code that the study itself gives', () => {
    const loule = { lat: 37.14, lon: -8.02, date: 1300, lo: 1200, hi: 1400 };
    const at = { lat: 37.14, lon: -8.02, dateMeanCe: 1300, cal14cMinCe: 1250, cal14cMaxCe: 1350, epoch: 'medieval' };
    const out = reconcileWithLedger([row('Portugal_Algarve_LateMedieval_PT_24180', 1, at), row('Portugal_Islamic_lp115_1', 1, { ...at, coords: null })], [person('lp1151', loule), person('lp1156', loule)]);
    assert.deepEqual([labels(out), drops(out)], [['Portugal_Algarve_LateMedieval_PT_24180'], [['Portugal_Islamic_lp115_1', 'same-person']]]);
  });

  it('counts a number the archives miss in a series they list as a new person, but not a shortened name', () => {
    const listed = [person('da237'), person('vas792')];
    const kept = id => {
      const rows = [row('England_da237', 1), row('England_vas79_2', 1), row(`England_EMA_${id}`, 1, { coords: null })];
      return reconcileWithLedger(rows, listed).rows.length === 3;
    };
    assert.deepEqual([kept('da234'), kept('vas79'), kept('grave_12')], [true, false, false]);
  });

  it('leaves out names without coordinates when their study also has another series with them', () => {
    const at = { primaryDoi: '10.1000/outside', dois: ['10.1000/outside'] };
    const rows = [row('China_Fujia_hrr101', 1, at), row('China_Fujia_hrr102', 1, { ...at, coords: null }), row('China_Fujia_a119', 1, { ...at, coords: null })];
    rows[0].coords = [0.1];
    assert.deepEqual(drops(reconcileWithLedger(rows, [person('i1')], new Map())), [['China_Fujia_a119', 'second-name-series']]);
    const more = [...rows, row('China_Fujia_a120', 1, { ...at, coords: null }), row('China_Taosi_a7', 1, { ...at, coords: null, lat: 48 })];
    assert.equal(reconcileWithLedger(more, [person('i1')], new Map()).changes.length, 1, 'one name per row with coordinates, and none at another site');
  });

  it('cites a published study that only the group label identifies', () => {
    const rows = ['Bulgaria_AquaeCalidae_Gothic_i41150', 'Bulgaria_N_Krepost'].map(id => row(id, 1, { primaryDoi: AADR_DESCRIPTOR_DOI }));
    assert.equal(adoptLabelCitation(rows), 1);
    assert.deepEqual(rows.map(r => r.primaryDoi), ['10.3389/fgene.2026.1864752', AADR_DESCRIPTOR_DOI]);
  });

  it('cites the study that names the site of a burial, and leaves one with its own study alone', () => {
    const site = 'England_Cambridgeshire_Melbourn_Water_Lane_AngloSaxon';
    const own = '10.1038/s41586-022-05247-2';
    const rows = [row(`${site}_wlm006`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI }),
      row(`${site}_WLM027`, 1, { primaryDoi: own }), row(`${site}s_other`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI })];
    assert.equal(adoptLabelCitation(rows), 1);
    assert.deepEqual(rows.map(r => r.primaryDoi), ['10.1038/s41562-026-02631-0', own, AADR_DESCRIPTOR_DOI]);
  });

  it('never counts more people for a study than it published', () => {
    const doi = '10.1000/outside';
    const at = { primaryDoi: doi, dois: [doi] };
    const vector = x => Array.from({ length: 25 }, (_, i) => (i === 0 ? x : 0));
    const placed = [0.1, 0.2, 0.3].map((x, i) => row(`China_Fujia_hrr10${i}`, 1, { ...at, coords: vector(x) }));
    const unplaced = ['hrr201', 'hrr202', 'hrr203'].map(id => row(`China_Fujia_${id}`, 1, { ...at, coords: null }));
    const kept = (...sizes) => labels(reconcileWithLedger([...unplaced, ...placed], [person('i1')], new Map([[doi, sizes]])));
    const whole = people => ({ people, names: [''] });
    assert.equal(kept(whole(6)).length, 6);
    assert.deepEqual(kept(whole(3)), placed.map(r => r.groupId), 'people with coordinates stay first');
    assert.equal(kept(whole(6), { people: 1, names: ['_hrr20'] }).length, 4, 'one site of the study has a limit of its own');
  });

  it('holds back burials known only from a preprint, but keeps those a journal has published', () => {
    const arras = id => row(`England_EastYorkshire_Pocklington_Arras_IA_${id}`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI });
    const { rows, changes } = reconcileWithLedger([arras('i11033'), arras('i21262')], [person('i11033')]);
    assert.deepEqual(rows.map(r => r.groupId), ['England_EastYorkshire_Pocklington_Arras_IA_i11033']);
    assert.deepEqual(changes.map(c => c.reason), ['preprint-only']);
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
    assert.equal(cleanDoi('10.1101/2025.02.28.640770'), '10.1038/s41586-025-09064-1', 'the study that generated the genomes');
    assert.equal(cleanDoi('10.1101/2024.01.01.123456'), '');
  });

  it('merges one skeleton named differently by two archives only when its code is unambiguous', () => {
    const code = { codes: ['grave12'] };
    assert.equal(mergePeople([record(code), other(code)]).length, 1);
    assert.equal(mergePeople([record(code), other({ ...code, sex: 'F' })]).length, 2);
    const second = other({ ...code, key: 'study:G13', name: 'G13', names: ['g13'], ids: ['g13'] });
    assert.equal(mergePeople([record(code), other(code), second]).length, 3);
  });

  it('joins a skeleton that an archive renumbered, unless one release lists both numbers', () => {
    const now = record({ name: 'CHN004', mt: 'H91', skeletons: ['Grave #35, Burial 2 (AT_105, MONU_105)'] });
    const before = over => other({ name: 'I6226', names: ['i6226'], ids: ['i6226'], mt: 'H91', skeletons: ['AT_105, Grave #35, Burial 2, MONU_105'], ...over });
    assert.equal(mergePeople([now, before()]).length, 1);
    assert.equal(mergePeople([now, before({ mt: 'U5a1' })]).length, 2);
    assert.equal(mergePeople([now, before({ archive: 'aadr', pkg: 'aadr' })]).length, 2);
    assert.equal(mergePeople([now, before({ skeletons: ['Grave #35, Burial 2'] })]).length, 2, 'every cemetery has a grave 35');
  });

  it('joins two numbers that share a DNA library, but not twins, a shifted column, or people who differ', () => {
    const libraries = { 'S32545.Y1.E1.L1': 'i32545', 'GRG008.A0101': 'grg008', 'GRG102.A0101_merged': 'grg102', NEO202: 'neo202', 'ACGper19_S28_L001': '', e1l1p1: '', 'Shigatse0.9k': '' };
    for (const [library, owner] of Object.entries(libraries)) assert.equal(libraryOwner(library), owner, library);
    const old = record({ key: 'aadr:I11048', name: 'I11048', names: ['i11048'], ids: ['i11048'], mt: 'G2a1', libraries: ['S11048.E1.L1', 'S32545.Y1.E1.L1'] });
    const now = over => other({ name: 'I32545', names: ['i32545'], ids: ['i32545'], mt: 'G2a1', dois: ['10.1000/newer'], ...over });
    const count = list => mergePeople(list).length;
    assert.equal(count([old, now()]), 1);
    assert.equal(count([old, now({ sex: 'F' })]), 2);
    assert.equal(count([old, now({ mt: 'U5a' })]), 2);
    assert.equal(count([old, now({ isTwin: true })]), 2, 'twins share their DNA');
    const lab = (id, libraries, mt) => record({ key: `aadr:${id}`, name: id, names: [id], ids: [id], mt, libraries });
    assert.equal(count([lab('gln210', ['GRG008.A0101'], 'U5b'), lab('grg008', ['GRG008.A0101'], 'U5b')]), 1, 'both list one library');
    assert.equal(count([lab('i3134', ['S3133.E1.L1'], 'T2'), lab('i3133', ['S3132.E1.L1'], 'T2')]), 2, 'each line holds the library of the one above');
    assert.equal(count([lab('i3139', ['S3138.E1.L1'], 'K1a'), now({ name: 'I3138', names: ['i3138'], ids: ['i3138'], mt: '' })]), 2, 'nothing confirms the shifted line');
    const [person] = mergePeople([lab('i21388', ['S21388.E1.L1', 'S30303.Y1.E1.L1'], 'K1a')]);
    assert.deepEqual(person.ids, ['i21388', 's30303'], 'a library number is no individual number');
    const apart = [{ ...old, ids: ['i11048'], isTwin: false }, { ...now(), libraries: [] }];
    assert.equal(sharedLibraries(apart).length, 1);
    const kyiv = { dois: ['10.1126/sciadv.adr0695'], stems: [], codes: [] };
    assert.equal(count(prepareRecords([record({ ...kyiv, name: 'UKR055-I', names: ['ukr055i'], ids: ['ukr055i'] }), other({ ...kyiv, name: 'UKR055_LS25', names: ['ukr055ls25'], ids: ['ukr055ls25'] })])), 1);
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

  it('joins skeletons that were read as one by hand, but no namesake of another period', () => {
    const named = (id, doi, over) => record({ key: `k:${doi}`, name: id, names: [id], ids: [id], dois: [doi], date: -4475, lo: -4600, hi: -4350, ...over });
    const eneolithic = [named('i11030', '10.1000/a'), named('mur001', '10.1000/b')];
    assert.equal(mergePeople(eneolithic).length, 1);
    assert.equal(mergePeople([...eneolithic, named('mur001', '10.1000/c', { lat: NaN, lon: NaN, date: -1654, lo: -1700, hi: -1607 })]).length, 2);
  });

  it('reads the other names that older releases give a sample, but not relatives', () => {
    assert.deepEqual(olderNames({ Alternative_IDs: 'I7342; NEO248', Group_Name: 'Estonia_CordedWare_dup.NEO306.SG' }), ['i7342', 'neo248', 'neo306']);
    assert.deepEqual(olderNames({ Group_Name: 'Scotland_N_1d.rel.or.dup.I2657' }), []);
  });

  it('separates people whom an archive filed under one number', () => {
    const file = (AADR_Genetic_ID, AADR_Libraries, AADR_Skeletal_Code) => ({ AADR_Individual_ID: 'I12365', AADR_Genetic_ID, AADR_Libraries, AADR_Skeletal_Code });
    const split = splitMixedNumbers([file('I12365.AG', 'S12367.Y1.E1.L1', '57JM'), file('I12365_alt1.AG', 'S12365.Y1.E1.L1', '55JM'), file('I12365_d.AG', 'S12365.Y1.E1.L1,S12367.Y1.E1.L1', '55JM')]);
    assert.deepEqual(split.map(r => [r.AADR_Individual_ID, r.AADR_Skeletal_Code]), [['I12367', '57JM'], ['I12365', '55JM']], 'a sister and a brother');
  });

  it('prefers a radiocarbon date, and one corrected for old carbon', () => {
    const dated = (first, second) => {
      const [p] = mergePeople([record(first), other({ names: ['x001'], ids: ['x001'], ...second })]);
      return [p.date, p.lo, p.hi];
    };
    assert.deepEqual(dated({ date: 750, lo: 500, hi: 1000 }, { date: 520, lo: 430, hi: 600, isDirect: true }), [520, 430, 600]);
    const old = { date: -5508, lo: -5624, hi: -5482, isDirect: true };
    assert.deepEqual(dated(old, { date: -5347, lo: -5473, hi: -5222, isCarbonCorrected: true }), [-5347, -5473, -5222]);
    assert.deepEqual(dated(old, { date: -5900, lo: -6000, hi: -5800, isCarbonCorrected: true }), [-5508, -5624, -5482], 'old carbon never makes a bone look younger');
  });

  it('keeps samples that differ only by a final number apart, and corrects known archive slips', () => {
    const lp = (n, over) => other({ key: `study:LP111_${n}`, name: `LP111_${n}`, names: [`lp111${n}`], ids: [`lp111${n}`], stems: ['lp111'], ...over });
    assert.equal(mergePeople(prepareRecords([lp(2), lp(8)])).length, 2);
    const short = record({ key: 'aadr:LP111', names: ['lp111'], ids: ['lp111'], stems: [] });
    assert.equal(mergePeople(prepareRecords([lp(2), short])).length, 1);
    const [fixed] = prepareRecords([record({ stems: [], date: 671, lo: -790, hi: -550 })]);
    assert.equal(fixed.date, -670);
    const [zongri] = prepareRecords([record({ stems: [], date: -2383, lo: -24562, hi: -2298 })]);
    assert.deepEqual([zongri.date, zongri.lo], [-2383, -2456], 'one digit too many');
    const cabida = group => prepareRecords([record({ stems: [], group, date: 1150, lo: 500, hi: 1800, dois: ['10.1186/s13059-025-03707-2'] })])[0];
    assert.deepEqual([cabida('Portugal_BA').date, cabida('Portugal_BA').lo, cabida('Portugal_C').dateDoubt], [-1150, -1800, true], 'the minus sign is lost');
    const [boncuklu, cayonu] = prepareRecords(['Bon005', 'cay011'].map(name => record({ name, stems: [], site: 'Boncuklu', lat: 38.2153, lon: 39.7526 })));
    assert.deepEqual([boncuklu.lat, cayonu.lat, cayonu.site], [37.75, 38.2153, 'Çayönü']);
    const [altai] = prepareRecords([record({ name: 'RISE507', stems: [], site: 'Herxheim', country: 'Germany', lat: 49.1425, lon: 8.2193 })]);
    assert.deepEqual([altai.country, altai.lon, altai.ids.includes('rise507508')], ['Russia', 85.97, true]);
    const [primrose] = prepareRecords([record({ name: 'prs009-ALL_DATA.SG', stems: [], site: 'Midhowe Chambered Cairn', country: 'United Kingdom', lat: 59.15654, lon: -3.09914 })]);
    assert.deepEqual([primrose.site, primrose.country, primrose.lat], ['Primrose Grange', 'Ireland', 54.2469]);
    const [koksijde, cuba] = prepareRecords([record({ stems: [], site: 'Koksijde', lat: 2.64659, lon: 51.1105 }), record({ stems: [], site: 'Camagüey, Sierra de Cubitas', lat: 21.562, lon: 77.844 })]);
    assert.deepEqual([koksijde.lat, koksijde.lon, cuba.lon], [51.1105, 2.6466, -77.844]);
    const [zayukovo] = prepareRecords([record({ name: 'Lib7al', stems: [], site: 'Zayukovo-3 cemetery (Kabardino-Balkarian Republic, Baksan District)', country: 'Russia', lat: 53.316, lon: 36.133 })]);
    assert.deepEqual([zayukovo.lat, zayukovo.lon], [43.61, 43.33]);
  });

  it('never joins people by a shifted code, a dataset, or a name that two places and periods share', () => {
    const one = (n, over) => record({ key: `aadr:pn${n}`, name: `PN${n}`, names: [`pn${n}`], ids: [`pn${n}`], stems: [], ...over });
    assert.equal(mergePeople(prepareRecords([one(13), one(22, { codes: ['pn13'] }), one(35, { codes: ['pn22'] })])).length, 3);
    const far = { lat: 35, lon: 110, country: 'China' };
    const named = (doi, over) => other({ key: `b:${doi}`, names: ['ne1'], ids: ['ne1'], stems: [], dois: [doi], ...over });
    assert.equal(mergePeople(prepareRecords([one(1, { names: ['ne1'], ids: ['ne1'], dois: ['10.7910/dvn/ffidcw'] }), named('10.7910/dvn/ffidcw', far)])).length, 2);
    assert.equal(mergePeople(prepareRecords([one(1, { names: ['ne1'], ids: ['ne1'] }), named(DOI, { ...far, date: -3088, lo: -3100, hi: -3000 })])).length, 2);
    assert.equal(mergePeople(prepareRecords([one(1, { names: ['ne1'], ids: ['ne1'] }), named(DOI, far)])).length, 1, 'one study may misplace a person');
  });

  it('keeps people without numbered names, and folds two only when nothing speaks against it', () => {
    const plain = (name, over) => other({ key: `p:${name}`, name, names: [], ids: [], stems: [], ...over });
    const ids = list => mergePeople(prepareRecords(list)).map(p => p.ids);
    assert.deepEqual(ids([plain('Bichon')]), [['=bichon']]);
    assert.equal(ids([record({ stems: [] }), plain('Bichon')]).length, 1);
    assert.equal(ids([record({ stems: [] }), plain('C1'), plain('C2')]).length, 3);
  });

  it('gives a reused sample name the record of the right person', () => {
    const twins = [record({ ids: ['ne2'], places: ['example'], dois: ['10.1000/hungary'] }), record({ ids: ['ne2'], places: ['example'], date: 900, lo: 850, hi: 950, dois: ['10.1000/china'] })];
    const pin = row('Germany_EMA_ne2', 1, { country: 'Germany', lat: 50, lon: 10, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] });
    adoptArchiveContext(new Map([[pin, twins[0]]]), twins, [pin], new Set(['10.1000/hungary', '10.1000/china']));
    assert.equal(pin.primaryDoi, '10.1000/hungary');
  });

  it('harvests only provably new people and reports why the others were refused', () => {
    const corpus = [row('Germany_EMA_zzz999', 1, { country: 'Germany', lat: 52, lon: 11 }), row('Germany_EMA_x777', 1, { country: 'Germany', lat: 52.5, lon: 11 })];
    const base = { ...record({}), archives: ['aadr'] };
    const cases = {
      kept: base,
      quality: { ...base, ids: ['x002'], approved: false },
      'no-peer-reviewed-study-doi': { ...base, ids: ['x003'], dois: [AADR_DESCRIPTOR_DOI] },
      'no-coordinates': { ...base, ids: ['x004'], lat: 0, lon: 0 },
      'date-span': { ...base, ids: ['x005'], lo: -2000 },
      'date-in-doubt': { ...base, ids: ['x012'], dateDoubt: true },
      'label-date-conflict': { ...base, ids: ['x006'], group: 'Germany_Viking', date: -950, lo: -1000, hi: -900 },
      'possible-archive-twin': { ...base, ids: ['x007'], possibleTwin: true },
      'coordinates-far-from-country': { ...base, ids: ['x008'], lat: -30 },
      'no-ancient-date': { ...base, ids: ['x009'], date: 1900, lo: 1890, hi: 1910 },
      'possible-corpus-twin': { ...base, ids: ['x010'], lat: 52, lon: 11 },
      'name-not-unique': { ...base, ids: ['x011'], name: 'Grave' },
    };
    const everyone = Object.values(cases);
    const { pins, rejected } = harvestArchivePins(everyone, corpus, {
      unrepresented: new Set(everyone.map(personKey)), pins: new Set(),
    });
    assert.equal(pins.length, 1);
    assert.equal(pins[0].coords, null);
    assert.equal(pins[0].groupId, 'Germany_EMA_x001');
    const neighbors = ['x021', 'x022', 'x023'].map(id => ({ ...base, ids: [id], name: id.toUpperCase(), lat: 52, lon: 11 }));
    const crowded = harvestArchivePins(neighbors, corpus, { unrepresented: new Set(neighbors.map(personKey)), pins: new Set() });
    assert.deepEqual([crowded.pins.length, crowded.rejected], [2, { 'possible-corpus-twin': 1 }], 'one unmatched row can only be one of them');
    const free = [{ ...base, ids: ['x099'], name: 'X099', lat: 52.5, lon: 11 }, { ...cases['label-date-conflict'], name: 'X006', isDirect: true }];
    const found = harvestArchivePins(free, corpus, { unrepresented: new Set(free.map(personKey)), pins: new Set() });
    assert.deepEqual([found.pins.length, found.rejected], [2, {}], 'another number of one series is somebody else, and a radiocarbon date outweighs a label');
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
    const allDecoded = M89_SHARD_MANIFEST.shards.flatMap(
      e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows,
    );
    const sitePools = allDecoded.filter(r => r.epoch !== 'modern' && r.groupId.startsWith('SitePool_'));
    assert.ok(sitePools.length >= 2100, `expected >= 2100 compiled 3-Tier SitePool_ anchors, got ${sitePools.length}`);
    for (const sp of sitePools) {
      const tierOk = sp.groupId.startsWith('SitePool_T1_')
        ? sp.n >= 3 && sp.effectiveN >= 3.0
        : sp.groupId.startsWith('SitePool_T2_')
          ? sp.n === 2 && sp.effectiveN === 2.0
          : sp.groupId.startsWith('SitePool_T3_') && sp.n === 1 && sp.effectiveN === 1.0;
      assert.ok(tierOk && !sp.excludeFromKde, `invalid SitePool_ anchor ${sp.groupId}`);
    }
    const rows = allDecoded.filter(r => !(r.epoch !== 'modern' && r.groupId.startsWith('SitePool_')));
    const ledger = readLedger();
    assert.ok(ledger.length > 19_000, `ledger ${ledger.length}`);
    const { changes, personByPin } = reconcileWithLedger(rows, ledger);
    assert.deepEqual(rows.filter(r => r.epoch !== 'modern' && (r.n !== 1 || !(personByPin.has(r) || namesBurial(r)))).map(r => r.groupId), [], 'every non-SitePool ancient row is one named burial');
    assert.deepEqual(peopleNamedTwice(rows, ledger).map(x => x.rows.map(r => r.groupId)), []);
    const copies = rows.map(r => ({ ...r }));
    assert.equal(adoptLabelCitation(copies), 0, 'every row already cites the study its label names');
    const skeletons = Map.groupBy(rows.filter(r => r.n === 1 && /_[a-z]{3}0*\d+(?=_|$)/i.test(r.groupId)), r => {
      const [, letters, number] = /_([a-z]{3})0*(\d+)(?=_|$)/i.exec(r.groupId);
      return `${letters}${number}|${r.primaryDoi}|${r.country}`.toLowerCase();
    });
    assert.deepEqual([...skeletons].filter(([key, l]) => key.startsWith('gog') && l.length > 1).map(([key]) => key), []);
    assert.deepEqual(changes.map(c => `${c.reason}: ${c.row.groupId}`), []);

    // The gate shares its matching rules with the builder, so look for repeated people another way.
    const singles = rows.filter(r => r.n === 1);
    const numbered = Map.groupBy(
      singles.flatMap(r => [...r.groupId.matchAll(/(?<![a-z0-9])[si](\d{4,6})(?![a-z0-9])/gi)].map(m => ({ r, code: m[1] }))),
      x => x.code,
    );
    const repeated = [];
    for (const [code, list] of numbered) {
      const uniq = [...new Set(list.map(x => x.r))];
      for (let i = 0; i < uniq.length; i++) {
        const a = uniq[i];
        for (let j = i + 1; j < uniq.length; j++) {
          const b = uniq[j];
          const dLon = Math.min(Math.abs(a.lon - b.lon), 360 - Math.abs(a.lon - b.lon));
          if (Math.hypot(a.lat - b.lat, dLon) <= 2.5 && Math.abs(a.dateMeanCe - b.dateMeanCe) <= 1500) repeated.push(code);
        }
      }
    }
    assert.deepEqual(repeated, []);

    // The text on the package page has to match what ships.
    const { totalUniqueCohorts, totalUniqueIndividuals } = M89_SHARD_MANIFEST;
    const { description } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const ancient = rows.filter(r => r.epoch !== 'modern').reduce((s, r) => s + r.n, 0);
    for (const n of [totalUniqueCohorts, totalUniqueIndividuals, ancient]) assert.ok(description.includes(n.toLocaleString('en-US')), `description lacks ${n}`);

    // Dover Buckland was the case that exposed the double count: 182 corpus people for 74 burials.
    const atDover = r => Math.hypot(r.lat - 51.14, r.lon - 1.3) < 0.08;
    const dover = rows.filter(r => r.epoch !== 'modern' && atDover(r)).reduce((s, r) => s + r.n, 0);
    assert.ok(dover <= ledger.filter(atDover).length, `Dover ${dover}`);
  });

  it('fails when a double-counting pool is put back', () => {
    const ledger = parseLedger('# header\r\nbuk001,sk1\t51.1\t1.3\t600\t500\t700\t10.1000/example\tdover\r\n');
    assert.equal(ledger[0].place, 'dover');
    assert.deepEqual(parseLedger('x1\t51\t1\t600\t500\t700\t10.1000/a\tkent|dover')[0].places, ['kent', 'dover']);
    const { changes } = reconcileWithLedger([row('England_EMA_buk001', 1), row('England_Kent_SiteMean', 42)], ledger);
    assert.deepEqual(changes.map(c => [c.row.n, c.reason]), [[42, 'unnamed-average']]);
  });

  it('wraps gridIndex longitude buckets across the +-180 antimeridian', () => {
    // Unbordered region + |dt| = 200 (> 100 isClose threshold, <= 500 nearPlaced threshold) forces nearPlaced only.
    const vec = Array.from({ length: 25 }, (_, i) => (i + 1) * 0.001);
    const east = row('Polynesia_Medieval_beethoven', 1, {
      country: 'Polynesia', site: 'Lau', lat: -17.8, lon: 179.95, dateMeanCe: 1000, cal14cMinCe: 950, cal14cMaxCe: 1050, coords: vec,
    });
    const west = row('Polynesia_Medieval_beethoven_b', 1, {
      country: 'Polynesia', site: 'Lau', lat: -17.8, lon: -179.95, dateMeanCe: 1200, cal14cMinCe: 1150, cal14cMaxCe: 1250, coords: vec,
    });
    const twinOut = reconcileWithLedger([east, west], []);
    assert.equal(twinOut.rows.length, 1);
    assert.deepEqual(twinOut.changes.map(c => c.reason), ['same-person']);

    // Ledger person at +179.95 vs two unlisted study graves at -179.95 forces nearPeople across +-180.
    const ledger = [person('lau001', { lat: -17.8, lon: 179.95, date: 1100, lo: 1000, hi: 1200, place: 'lau' })];
    const g1 = row('Polynesia_Medieval_g1', 1, {
      country: 'Polynesia', site: 'Lau', lat: -17.8, lon: -179.95, dateMeanCe: 1100, cal14cMinCe: 1000, cal14cMaxCe: 1200, coords: null,
    });
    const g2 = row('Polynesia_Medieval_g2', 1, {
      country: 'Polynesia', site: 'Lau', lat: -17.8, lon: -179.95, dateMeanCe: 1100, cal14cMinCe: 1000, cal14cMaxCe: 1200, coords: null,
    });
    const archiveOut = reconcileWithLedger([g1, g2], ledger);
    assert.equal(archiveOut.rows.length, 1);
    assert.deepEqual(archiveOut.changes.map(c => [c.row.groupId, c.reason]), [['Polynesia_Medieval_g2', 'archive-count']]);
  });
});
