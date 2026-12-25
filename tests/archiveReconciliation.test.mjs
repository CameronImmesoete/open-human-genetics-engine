/**
 * Archive reconciliation: a person the checks recognise is counted once. The first suite
 * pins each rule on small synthetic ledgers; the second runs the shipped shards against the ledger.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { placeFromLabel, placeProblems, readBorders, readLocalities, siteOfAverage } from '../scripts/m89-place-check.mjs';
import { cleanDoi, mergePeople, prepareRecords, statedDuplicates } from '../scripts/build-m89-archive-ledger.mjs';
import { adoptArchiveContext, adoptLabelCitation, adoptPoolCitation, citeBackingStudy, correctPlaces, harvestArchivePins, placeByLabel } from '../scripts/m89-archive-harvest.mjs';
import { isAssumedDate, isMisdated, redateByPeople, settleAssumedDates } from '../scripts/m89-dates.mjs';
import { findRestatedAverages } from '../scripts/m89-pool-overlap.mjs';
import {
  AADR_DESCRIPTOR_DOI,
  canonicalId,
  parseLedger,
  personKey,
  pinsAgainstRecord,
  readLedger,
  reconcileUntilStable,
  reconcileWithLedger,
  unbackedAverages,
  unlimitedStudies,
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
    const partly = reconcileWithLedger([...pins, row('England_Kent_(n=5)', 5)], people(5));
    assert.deepEqual(summary(partly).at(-1), ['England_Kent_(n=3)', 3]);
    assert.equal(partly.unrepresented.length, 0);
    const mostly = reconcileWithLedger([...pins, row('England_Kent_(n=9)', 9)], people(5));
    assert.deepEqual([mostly.rows.length, mostly.unrepresented.length], [2, 3], 'an average of nine is no record of three');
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

  it('drops an unnamed burial that repeats a named pin, whatever its date', () => {
    const at = x => Array.from({ length: 25 }, (_, d) => Number((x * Math.sin(d + 1)).toFixed(4)));
    const newer = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'] };
    const named = row('Germany_Drigge_Mesolithic_dri001', 1, { ...newer, coords: at(0.03), dateMeanCe: -5194 });
    const same = row('Germany_Mesolithic_Drigge', 1, { ...newer, coords: at(0.032), dateMeanCe: -2000 });
    const cousin = row('Germany_Mesolithic_Hill', 1, { primaryDoi: '10.1000/third', dois: ['10.1000/third'], coords: at(0.045), dateMeanCe: -5194 });
    assert.deepEqual(reconcileWithLedger([named, same, cousin], []).changes.map(c => c.row), [same]);
    const region = { country: 'NE Germany', dateMeanCe: -6500, cal14cMinCe: -10000, cal14cMaxCe: -3001 };
    const loose = row('Germany_Mesolithic_Coast', 1, { ...newer, ...region, coords: at(0.0321) });
    assert.deepEqual(reconcileWithLedger([{ ...named, country: 'Germany' }, loose], []).changes.map(c => c.row), [loose], 'a region counts as its country');
    const dated = row('Croatia_Velim_SiteMean', 1, { ...newer, country: 'Croatia', coords: at(0.05) });
    const undated = row('Croatia_Early_Medieval_Velim', 1, { ...newer, country: 'Croatia', coords: at(0.0505), cal14cMinCe: 250, cal14cMaxCe: 849 });
    assert.deepEqual(reconcileWithLedger([dated, undated], []).changes.map(c => c.row), [undated], 'two unnamed records of one burial');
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
    const grave = date => row('Belgium_Sint-Truiden_olv143', 1, { coords, dateMeanCe: date, primaryDoi: AADR_DESCRIPTOR_DOI });
    const dropped = date => reconcileWithLedger([known, grave(date)], [person('st0132', { date: 878 })]).changes.length;
    assert.deepEqual([dropped(872), dropped(600)], [1, 0]);
  });

  it('holds back a row without a person when its own dates contradict its label', () => {
    const at = (groupId, date) => row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date - 50, cal14cMaxCe: date + 40 });
    const wrong = [at('Austria_EBA_Unetice_Hill', 490), at('Czechia_IA_La_Tene_o1', 1751)];
    const fine = [at('Vietnam_BA_DongSon', 3), at('Turkey_Medieval_(Anatolian_BA_Profile)', 1000), at('China_LBA_IA_x1', 260), at('England_EBA_i21306', -197)];
    assert.deepEqual(settleAssumedDates([...wrong, ...fine], () => [], r => r === fine[3]).held, wrong);
  });

  it('replaces a made-up date with the record, or else with the whole period', () => {
    const made = (groupId, date, epoch) => row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date - 75, cal14cMaxCe: date + 75, epoch });
    const known = made('Germany_Mesolithic_Falkenstein', -5000, 'prehistoric');
    const unknown = made('Mongolia_IA_Sagly', -200, 'iron_age');
    const iceAge = made('France_UP_Gravettian_Ormesson', -5000, 'prehistoric');
    const measured = row('Austria_N_LBK_i1', 1, { dateMeanCe: -5000, cal14cMinCe: -5210, cal14cMaxCe: -4850, epoch: 'prehistoric' });
    assert.deepEqual([known, unknown, iceAge, measured].map(isAssumedDate), [true, true, true, false]);
    const { held, archive, period } = settleAssumedDates([known, unknown, iceAge, measured], r => (r === known ? [person('x1', { date: -7211, lo: -7472, hi: -7042 })] : []));
    assert.deepEqual([held, archive, period], [[iceAge], 1, 1]);
    const middles = [[-2400, 1200], [-250, 550], [525, 225], [1100, 350]].map(([date, half]) => row('Croatia_Site', 5, { dateMeanCe: date, cal14cMinCe: date - half, cal14cMaxCe: date + half }));
    assert.ok(middles.every(isAssumedDate), 'the middle of a period with half its length either way');
    assert.equal(isAssumedDate({ ...middles[2], groupId: 'Hungary_Hegyko_p525CE_s1' }), false);
    const goth = made('Romania_Ostrogoth_Hill', 1150, 'medieval');
    settleAssumedDates([goth], () => []);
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
    const salt = row('Austria_IA_La_Tene_Durrnberg', 1, { country: 'Austria', site: 'Wels', lat: 48.16, lon: 14.03 });
    const borrowed = row('Austria_IA_Hallein_o2', 1, { country: 'Austria', site: 'Franzhausen', lat: 47.68, lon: 13.1, primaryDoi: AADR_DESCRIPTOR_DOI });
    assert.deepEqual(placeByLabel([salt, borrowed], [], () => false), { moved: 1, renamed: 1 });
    assert.deepEqual([salt.site, salt.lat, borrowed.site, borrowed.lat], ['Dürrnberg (Hallein)', 47.67, 'Hallein', 47.68]);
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

  it('counts the averages of a study that pools published genomes against the same people', () => {
    const people = ['a01', 'a02', 'a03', 'a04'].map(id => person(id));
    const pins = people.slice(0, 2).map(p => row(`Denmark_IA_${p.ids[0]}`, 1));
    const average = doi => row('Denmark_Simonsborg_SiteMean', 3, { primaryDoi: doi, dois: [doi] });
    const kept = doi => reconcileUntilStable([...pins, average(doi)], people).rows.find(r => /Simonsborg/.test(r.groupId))?.n;
    assert.equal(kept('10.1038/s41586-025-09064-1'), 2);
    assert.equal(kept('10.1000/new-people'), 3);
  });

  it('keeps an average without a known site only when the archives list that many people nobody else uses', () => {
    const general = { country: 'Haiti', site: 'Haiti', lat: 19.05, lon: -72.4, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] };
    const haiti = (id, over) => person(id, { lat: 19.7, lon: -72.1, place: 'fortliberte', ...over });
    // Somebody elsewhere who lists the AADR paper must not make that paper a study.
    const elsewhere = person('g1', { lat: 13.4, lon: 144.7, place: 'naton', dois: [AADR_DESCRIPTOR_DOI] });
    const pins = ['i12575', 'i12576'].map(id => row(`Haiti_Ceramic_${id}`, 1, { country: 'Haiti', lat: 19.7, lon: -72.1 }));
    const run = extra => {
      const ledger = [haiti('i12575'), haiti('i12576'), elsewhere, ...extra];
      const rows = [...pins, row('Haiti_Ceramic', 2, general)];
      const out = reconcileWithLedger(rows, ledger);
      return [out.rows.find(r => r.groupId === 'Haiti_Ceramic')?.n ?? 0, unbackedAverages(rows, out, ledger).length];
    };
    assert.deepEqual(run([]), [0, 1], 'both people have their own pins');
    assert.deepEqual(run([haiti('i90001')]), [1, 1]);
    assert.deepEqual(run([haiti('i90001'), haiti('i90002')]), [2, 0]);
    assert.deepEqual(run([haiti('i90001', { lat: 21.5, lon: -78 }), haiti('i90002', { lat: 21.5, lon: -78 })]), [0, 1], 'people of Cuba do not count');
  });

  it('reads a site from the label of a row that cites only the AADR paper', () => {
    const near = Array.from({ length: 25 }, (_, d) => (d < 2 ? 0.12 : 0.01));
    const ledger = [person('i15706', { lat: 41.05, lon: 20.05, place: 'albania', places: ['albania', 'pazhok2'] }), person('g1', { lat: 13.4, lon: 144.7, dois: [AADR_DESCRIPTOR_DOI] })];
    const pin = row('Albania_EMod_i15706', 1, { country: 'Albania', lat: 41.05, lon: 20.05, coords: near });
    const single = shift => row('Albania_Early_Modern_Pazhok', 1, { country: 'Albania', site: 'Albania', lat: 41.6, lon: 20.4, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI], coords: near.map((v, d) => (d === 3 ? v + shift : v)) });
    assert.deepEqual(reconcileWithLedger([pin, single(0.0123)], ledger).rows.map(r => r.groupId), ['Albania_EMod_i15706']);
    assert.equal(reconcileWithLedger([pin, single(0.05)], ledger).rows.length, 2, 'another person of the same village stays');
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

  it('finds an average of single burials wherever in the country it stands', () => {
    const at = i => Array.from({ length: 25 }, (_, d) => Number((0.03 * Math.sin((i + 1) * (d + 2) * 1.7)).toFixed(4)));
    const pins = Array.from({ length: 12 }, (_, i) => row(`Ukraine_Scythian_x${i}`, 1, { country: 'Ukraine', lat: 48, lon: 35, coords: at(i) }));
    const average = (n, list, over) => row('Ukraine_IA_Kut', n, { country: 'Ukraine', lat: 49.1, lon: 31.6, coords: at(0).map((_, d) => list.reduce((t, p) => t + p.coords[d], 0) / list.length), ...over });
    const found = (r, isKnown) => findRestatedAverages([...pins, r], isKnown).map(x => [x.row === r, x.members.length]);
    assert.deepEqual(found(average(3, pins.slice(4, 7))), [[true, 3]]);
    assert.deepEqual(found(average(11, pins)), [[true, 12]], 'a whole cemetery');
    assert.deepEqual(found(average(10, pins.slice(1, 11))), [[true, 10]], 'a cemetery without two of its people');
    assert.deepEqual(found(average(8, pins.slice(0, 8))), [], 'too few of its people to be sure');
    assert.deepEqual(found(average(3, pins.slice(4, 7), { country: 'Romania' })), []);
    assert.deepEqual(found(row('Ukraine_IA_Kut', 3, { country: 'Ukraine', coords: at(40) })), []);
    const single = average(1, pins.slice(2, 4), { cal14cMinCe: -800, cal14cMaxCe: 249 });
    assert.deepEqual(found(single), [[true, 2]], 'a burial dated only by period can be an average too');
    assert.deepEqual(found(single, r => r === single), []);
    const center = average(1, pins.slice(0, 11), { lat: 48, lon: 35 });
    assert.deepEqual(found(center, r => r !== center), [[true, 12]], 'no single person sits at the average of a cemetery');
    assert.deepEqual(found(row('Ukraine_IA_Kut', 1, { country: 'Ukraine', lat: 48, lon: 35, coords: at(40) }), r => pins.includes(r)), []);
  });

  it('drops a genome that its paper only reused when the original study is not known', () => {
    const reused = { primaryDoi: '10.1038/s41467-024-46161-7', dois: ['10.1038/s41467-024-46161-7'], coords: null };
    const { changes, personByPin } = reconcileWithLedger([row('Estonia_BA_xx14', 1, reused), row('Estonia_BA_yy15', 1, reused)], [person('yy15')]);
    assert.deepEqual([changes.map(c => [c.row.groupId, c.reason]), personByPin.size], [[['Estonia_BA_xx14', 'republished']], 1]);
  });

  it('drops an average of reused genomes even when the archives have people to spare', () => {
    const doi = '10.1038/s41586-024-08409-6';
    const average = id => row(id, 3, { primaryDoi: doi, dois: [doi] });
    assert.deepEqual(reconcileWithLedger([average('MD_p700CE')], people(6)).changes.map(c => c.reason), ['republished']);
    assert.equal(reconcileWithLedger([average('England_EMA')], people(6)).rows.length, 1);
  });

  it('counts a named site even when the average carries a wrong date', () => {
    const ledger = ['tzb01', 'tzb02'].map(id => person(id, { place: 'tuzovskiebugry', places: ['tuzovskiebugry'], date: -3700, lo: -4000, hi: -3500 }));
    const pins = ledger.map(p => row(`Altai_Eneolithic_${p.ids[0]}`, 1, { epoch: 'prehistoric', dateMeanCe: -3700, cal14cMinCe: -4000, cal14cMaxCe: -3500 }));
    const spare = ['xab01', 'xab02'].map(id => person(id, { place: 'elsewhere', date: -1900, lo: -2000, hi: -1800 }));
    const average = row('Altai_Eneolithic_Tuzovskie_Bugry', 2, { epoch: 'copper_bronze', dateMeanCe: -1900, cal14cMinCe: -3000, cal14cMaxCe: -801 });
    assert.deepEqual(reconcileWithLedger([...pins, average], [...ledger, ...spare]).rows, pins);
  });

  it('reads a date limit from a period name, but not from a phase such as "C_IA_c"', () => {
    const at = (groupId, date) => isMisdated(row(groupId, 1, { dateMeanCe: date, cal14cMinCe: date, cal14cMaxCe: date }));
    assert.deepEqual([at('Albania_Early_Modern_Bardhoc', -500), at('Slovakia_LIA_La_Tene', -5187), at('Norway_CA_Dagger_Period', 1200)], [true, true, true]);
    assert.deepEqual([at('Spain_C_IA_c', -2900), at('Albania_Early_Modern_Bardhoc', 1600), at('Slovakia_LIA_La_Tene', -200)], [false, false, false]);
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
    const bacho = at('Bulgaria_IUP_f6_620', 'Bulgaria', 'Bacho-Kiro Cave', 42.948, 24.43);
    assert.deepEqual([correctPlaces([bacho]), bacho.lon], [1, 25.4303], 'an archive position error is corrected in the corpus too');
    const exact = at('Denmark_Baltic_Bornholm_IA_cgg106751', 'Denmark', 'Slusegård', 54.9997, 14.9985);
    assert.equal(correctPlaces([exact]), 0, 'an island midpoint must not replace a known cemetery');
  });

  it('gives a named person the study that published them, and keeps a right citation', () => {
    const cited = ['10.1000/egypt', '10.1000/arc'];
    const pins = cited.map((doi, i) => row(`Anatolia_IA_i1473${i}`, 1, { primaryDoi: doi, dois: [doi] }));
    const known = pins.map((p, i) => ({ ids: [`i1473${i}`], lat: p.lat, lon: p.lon, date: p.dateMeanCe, lo: p.dateMeanCe, hi: p.dateMeanCe, dois: ['10.1000/arc'], site: p.site, country: p.country, group: p.groupId }));
    const counts = adoptArchiveContext(new Map(pins.map((p, i) => [p, known[i]])), known, pins, new Set(cited));
    assert.deepEqual([counts.citation, pins.map(p => p.primaryDoi)], [1, ['10.1000/arc', '10.1000/arc']]);
    const oise = { ...known[0], ids: ['oi1'], site: 'Les Marmousets', lat: 40 };
    const borrower = row('France_LaTene_i14730', 1, { site: 'Les Marmousets', primaryDoi: cited[1], dois: [cited[1]] });
    const owner = { ...known[0], site: 'Bucy-le-Long' };
    const adopted = adoptArchiveContext(new Map([[borrower, owner]]), [owner, oise], [borrower], new Set(cited));
    assert.deepEqual([adopted.site, borrower.site], [1, 'Bucy-le-Long'], 'the site name belongs to another cemetery');
    const woman = row('Germany_BA_i14730', 1, { ySubcladeShares: { 'R-L2': 1 }, mtSubcladeShares: { N: 1 }, primaryDoi: cited[1], dois: [cited[1]] });
    const man = row('Germany_BA_i14731', 1, { ySubcladeShares: { 'R-L2': 1 }, mtSubcladeShares: { K1a: 1 }, primaryDoi: cited[1], dois: [cited[1]] });
    const sexed = [{ ...known[0], sex: 'F', mt: 'U4a' }, { ...known[1], sex: 'M', mt: 'k1a' }];
    assert.equal(adoptArchiveContext(new Map([[woman, sexed[0]], [man, sexed[1]]]), sexed, [woman, man], new Set(cited)).haplogroup, 2);
    assert.deepEqual([woman.ySubcladeShares, woman.mtSubcladeShares, man.ySubcladeShares, man.mtSubcladeShares], [undefined, undefined, { 'R-L2': 1 }, { K1a: 1 }]);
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

  it('cites the study that names the site of an average, and leaves a burial with its own study alone', () => {
    const site = 'England_Cambridgeshire_Melbourn_Water_Lane_AngloSaxon';
    const own = '10.1038/s41586-022-05247-2';
    const rows = [row(`${site}_p625CE_s1`, 4, { primaryDoi: AADR_DESCRIPTOR_DOI }), row(`${site}_wlm006`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI }),
      row(`${site}_WLM027`, 1, { primaryDoi: own }), row(`${site}s_other`, 1, { primaryDoi: AADR_DESCRIPTOR_DOI })];
    assert.equal(adoptLabelCitation(rows), 2);
    assert.deepEqual(rows.map(r => r.primaryDoi), ['10.1038/s41562-026-02631-0', '10.1038/s41562-026-02631-0', own, AADR_DESCRIPTOR_DOI]);
  });

  it('counts an average against the site its label names, not against its neighbors', () => {
    const at = (id, place, lat) => person(id, { place, places: [place], lat, lon: 11.8 });
    const steuden = ['s1', 's2', 's3'].map(id => at(id, 'steudenmelmesdorf', 51.42));
    const ledger = [...steuden, ...['n1', 'n2', 'n3'].map(id => at(id, 'niederwunsch', 51.35))];
    const pins = steuden.map(p => row(`Germany_SP_${p.ids[0]}`, 1, { country: 'Germany', lat: 51.42, lon: 11.8 }));
    const average = row('Germany_Elbe_Slav_Steuden', 3, { country: 'Germany', lat: 51.35, lon: 11.8 });
    assert.equal(siteOfAverage(average, readLocalities(ledger)).name, 'steudenmelmesdorf');
    assert.deepEqual(reconcileWithLedger([...pins, average], ledger).rows.map(r => r.groupId), pins.map(r => r.groupId));
    assert.equal(reconcileWithLedger([average], ledger).rows[0].n, 3);
  });

  it('leaves an average to its own study when that study published enough people there', () => {
    const own = ['i1', 'i2'].map(id => person(id));
    const others = ['x1', 'x2'].map(id => person(id, { dois: ['10.1000/other'] }));
    const pins = own.map(p => row(`England_Dover_${p.ids[0]}`, 1));
    const average = row('England_EarlyMedieval', 2);
    assert.deepEqual(reconcileWithLedger([...pins, average], [...own, ...others]).rows, pins, 'people of another study cannot back it');
    const elsewhere = person('i9', { lat: 55 });
    assert.equal(citeBackingStudy([average], () => others, [...others, elsewhere], new Set(['10.1000/other'])), 1);
    assert.equal(average.primaryDoi, '10.1000/other');
    assert.equal(citeBackingStudy([row('England_EarlyMedieval', 2)], () => others, [...others, ...own], new Set(['10.1000/other'])), 0);
  });

  it('never dates an average by people from elsewhere', () => {
    const undated = () => row('Slovakia_LIA_La_Tene', 2, { country: 'Slovakia', lat: 48.7, lon: 19.5, epoch: 'iron_age', dateMeanCe: -250, cal14cMinCe: -800, cal14cMaxCe: 300 });
    const [near, far] = [48.7, 46].map(lat => person('i1', { lat, lon: 19.5, date: -300, lo: -350, hi: -250 }));
    const [dated, open] = [undated(), undated()];
    settleAssumedDates([dated], () => [near]);
    settleAssumedDates([open], () => [far]);
    assert.deepEqual([dated.dateMeanCe, open.cal14cMinCe, open.cal14cMaxCe], [-300, -800, 249]);
  });

  it('never backs an average with people from the far end of its country', () => {
    const zhou = row('China_Henan_ZhouDynasty', 2, { country: 'China', lat: 35.6, lon: 114.2, dateMeanCe: -500, cal14cMinCe: -550, cal14cMaxCe: -450, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] });
    const at = (lat, lon) => ['zho01', 'zho02'].map(id => person(id, { lat, lon, date: -500, lo: -600, hi: -400, place: 'elsewhere' }));
    assert.equal(reconcileWithLedger([zhou], at(43.8, 87.6)).rows.length, 0);
    assert.equal(reconcileWithLedger([zhou], at(36.5, 117)).rows.length, 1);
  });

  it('gives an average the dates of its people when its own miss them all', () => {
    const kumsay = groupId => row(groupId, 2, { dateMeanCe: -1750, cal14cMinCe: -1750, cal14cMaxCe: -1750, epoch: 'copper_bronze' });
    const people = [-3000, -2900].map((date, i) => person(`kum0${i}`, { date, lo: date - 50, hi: date + 50 }));
    const [plain, binned] = [kumsay('Kazakhstan_EBA_Kumsay'), kumsay('Kazakhstan_EBA_Kumsay_p1750BCE')];
    assert.equal(redateByPeople([plain, binned], () => people, () => false), 1);
    assert.deepEqual([plain.dateMeanCe, plain.cal14cMinCe, plain.cal14cMaxCe, binned.dateMeanCe], [-2950, -3050, -2850, -1750]);
  });

  it('never counts more people for a study than it published', () => {
    const doi = '10.1000/outside';
    const at = { primaryDoi: doi, dois: [doi] };
    const vector = x => Array.from({ length: 25 }, (_, i) => (i === 0 ? x : 0));
    const placed = [0.1, 0.2, 0.3].map((x, i) => row(`China_Fujia_hrr10${i}`, 1, { ...at, coords: vector(x) }));
    const stratum = row('China_Fujia_South_s1', 4, { ...at, coords: vector(0.7) });
    const whole = row('China_Fujia_SiteMean', 31, { ...at, lat: 53, lon: -2, coords: vector(-0.5) });
    const unplaced = ['a119', 'a120', 'a121'].map(id => row(`China_Fujia_${id}`, 1, { ...at, coords: null }));
    const repeat = row('China_Fujia_Dawenkou', 2, { ...at, coords: vector(-0.9) });
    const limits = { sizes: new Map([[doi, [{ people: 9, names: [''] }, { people: 1, names: ['_a1'] }]]]), withheld: new Map([['China_Fujia_Dawenkou', 'repeats-study']]) };
    const { rows, changes } = reconcileWithLedger([...unplaced, repeat, whole, stratum, ...placed], [person('i1')], limits);
    assert.equal(rows.reduce((sum, r) => sum + r.n, 0), 8, 'one site of the study has a limit of its own');
    assert.deepEqual(rows.filter(r => r.coords).map(r => r.groupId), [stratum, ...placed].map(r => r.groupId), 'people with coordinates stay first');
    assert.deepEqual(new Set(changes.map(c => c.reason)), new Set(['repeats-study', 'named-overlap', 'study-count']));
    const alone = reconcileWithLedger([row('Germany_Ellwangen', 10, at)], [person('i1')], limits);
    assert.deepEqual(alone.rows.map(r => r.n), [9], 'an average of ten samples from nine people counts nine');
    assert.equal(reconcileWithLedger(rows, [person('i1')], limits).changes.length, 0, 'a second run changes nothing');
    assert.deepEqual(unlimitedStudies([stratum], [person('i1')], { sizes: new Map() }), [doi]);
    assert.deepEqual(unlimitedStudies([stratum], [person('i1')], limits), []);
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
    const rows = [modern, row('England_A_(n=2)', 2), row('England_B', 5), row('England_EMA_buk001', 1)];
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
    const twins = [record({ ids: ['ne2'], dois: ['10.1000/hungary'] }), record({ ids: ['ne2'], date: 900, lo: 850, hi: 950, dois: ['10.1000/china'] })];
    const pin = row('Germany_EMA_ne2', 1, { country: 'Germany', lat: 50, lon: 10, primaryDoi: AADR_DESCRIPTOR_DOI, dois: [AADR_DESCRIPTOR_DOI] });
    adoptArchiveContext(new Map([[pin, twins[0]]]), twins, [pin], new Set(['10.1000/hungary', '10.1000/china']));
    assert.equal(pin.primaryDoi, '10.1000/hungary');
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
      unrepresented: new Set(everyone.map(personKey)), pins: new Set(),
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
    const settled = reconcileWithLedger(rows, ledger);
    const { changes } = settled;
    assert.deepEqual(unbackedAverages(rows, settled, ledger).map(r => r.groupId), []);
    const copies = rows.map(r => ({ ...r }));
    assert.equal(adoptLabelCitation(copies), 0, 'every row already cites the study its label names');
    for (const label of ['Austria_EBA_Unterwolbling_Pottenbrunn', 'China_Shandong_HP_Tang_Dynasty_Fudamen', 'China_Guizhou_HP_Ming_Dynasty_Songshan']) {
      assert.ok(rows.some(r => r.groupId.startsWith(label) && r.n > 1), `${label} was deleted before it got its study`);
    }
    const skeletons = Map.groupBy(rows.filter(r => r.n === 1 && /_[a-z]{3}0*\d+(?=_|$)/i.test(r.groupId)), r => {
      const [, letters, number] = /_([a-z]{3})0*(\d+)(?=_|$)/i.exec(r.groupId);
      return `${letters}${number}|${r.primaryDoi}|${r.country}`.toLowerCase();
    });
    assert.deepEqual([...skeletons].filter(([key, l]) => key.startsWith('gog') && l.length > 1).map(([key]) => key), []);
    assert.deepEqual(unlimitedStudies(rows, ledger), [], 'every study with averages has a head count or an archive list');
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
    assert.deepEqual(changes.map(c => [c.from, c.to]), [[42, 0]]);
  });
});
