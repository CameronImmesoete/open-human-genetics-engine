/** Site averages: who may be averaged together, and what waits for review. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aadrPairs, familyNotePairs, groupNamePairs } from '../scripts/m89-archive-kinship.mjs';
import { exclusionReason, isWithdrawn, markOn, outlierLabel, parseOutliers, readOutliers } from '../scripts/m89-archive-outliers.mjs';
import { parseExclusions, parseReviews, readExclusions, readReviews } from '../scripts/m89-average-reviews.mjs';
import { buildSiteAverages, isUnlikeRegion, refusal, withoutRelatives } from '../scripts/m89-site-averages.mjs';

/** Two clearly different populations in 25D, with small personal differences. */
const LOCAL = Array.from({ length: 25 }, (_, d) => (d < 3 ? 0.12 - d * 0.02 : 0.004));
const EASTERN = LOCAL.map((v, d) => (d < 2 ? -0.35 : v));
const near = (center, i) => center.map((v, d) => v + 0.004 * Math.sin((i + 1) * (d + 1)));

function pin(groupId, i, over = {}) {
  return {
    groupId, n: 1, epoch: 'migration', worldScope: 'europe', country: 'Hungary', site: 'Szolad', lat: 46.8, lon: 17.8,
    dateMeanCe: 560, cal14cMinCe: 500, cal14cMaxCe: 620, primaryDoi: '10.1000/a', coords: near(LOCAL, i),
    isOutlier: false, isMinorityDiasporaEnclave: false, ...over,
  };
}

const cemetery = (label, count, over) => Array.from({ length: count }, (_, i) => pin(`${label}_szo${i}x`, i, typeof over === 'function' ? over(i) : over));
const sizes = out => out.averages.map(a => a.n).sort((a, b) => a - b);
const point = (over = {}) => ({ epoch: 'migration', worldScope: 'europe', lat: 46.8, lon: 17.8, dateMeanCe: 560, n: 9, coords: LOCAL, ...over });

describe('site averages from single burials', () => {
  it('averages one place and period, and never uses a person twice', () => {
    const pins = [...cemetery('Hungary_A', 5), ...cemetery('Hungary_B', 4, { lat: 47.6 }), ...cemetery('Hungary_C', 3, { dateMeanCe: 820, cal14cMinCe: 800, cal14cMaxCe: 840 })];
    const out = buildSiteAverages(pins);
    assert.deepEqual(sizes(out), [3, 4, 5]);
    const used = out.averages.flatMap(a => a.members);
    assert.equal(new Set(used).size, used.length);
  });

  it('separates named cultures even when their ancestry is similar, and splits unnamed newcomers by ancestry', () => {
    const cultures = buildSiteAverages([...cemetery('Hungary_Langobard', 4), ...cemetery('Hungary_Avar', 3)]);
    assert.deepEqual(sizes(cultures), [3, 4]);
    const newcomers = cemetery('Hungary_EMA', 3, i => ({ coords: near(EASTERN, i) })).map(p => ({ ...p, groupId: `${p.groupId}b` }));
    const mixed = buildSiteAverages([...cemetery('Hungary_EMA', 4), ...newcomers]);
    assert.deepEqual(sizes(mixed), [3, 4]);
    assert.ok(mixed.averages.every(a => a.spread < 0.03));
  });

  it('does not chain neighboring sites into one place', () => {
    const chain = [0, 0.07, 0.14, 0.21].flatMap((d, k) => cemetery(`Hungary_S${k}`, 3, { lat: 46.8 + d }));
    const out = buildSiteAverages(chain);
    assert.ok(out.averages.every(a => Math.max(...a.members.map(m => m.lat)) - Math.min(...a.members.map(m => m.lat)) < 0.1));
  });

  it('refuses people who do not stand for the local population, without rejecting ordinary names', () => {
    const why = (groupId, over) => refusal(pin(groupId, 0, over), () => true);
    assert.equal(why('Austria_N_LBK_oHG_i6912'), 'outlier-or-enclave');
    assert.equal(why('Serbia_Viminacium_African_v1'), 'outlier-or-enclave');
    assert.equal(why('Germany_Tollense_wez15'), 'not-resident');
    assert.equal(why('Hungary_Avar_i1', { cal14cMinCe: -200, cal14cMaxCe: 900 }), 'date-too-wide');
    assert.equal(refusal(pin('Hungary_i1', 0), () => false), 'site-not-documented');
    for (const fine of ['France_Hauts-de-France_Oise_LN_bur258', 'Turkey_Iznik_NonOutlier_i5']) assert.equal(why(fine), null, fine);
  });

  it('leaves out people an archive marks as outliers, unless a review names them', () => {
    assert.deepEqual(['Uzbekistan_BA_o1', 'Spain_C-oSteppe.AG', 'Steppe_Maykop_outlier2', 'A;Italy_o.SG', 'England_BA-olowEEF'].map(g => Boolean(outlierLabel(g))), Array(5).fill(true));
    assert.deepEqual(['France_Oise_LN', 'Spain_Greek_oLocal', 'Iznik_NonOutlier', 'Uzbekistan_BA-1', 'China_Ordos', 'Hungary_Avar-oLowEastAsia', 'Germany-oRelative'].map(outlierLabel), Array(7).fill(null));
    assert.equal(exclusionReason({ Group_Name: 'Uzbekistan_BA', AADR_Assessment: 'CRITICAL' }), 'rated CRITICAL');
    assert.deepEqual(['Hungary_Lombards-1', 'Hungary_Lombards-2.AG', 'Russia_Karasuk', undefined].map(isWithdrawn), [false, false, true, false]);
    assert.equal(outlierLabel('Hungary_Xiongnu-oHighEastAsia'), 'Hungary_Xiongnu-oHighEastAsia');
    const marks = parseOutliers('# header\nxxx001\tA_o1\t52.0\t13.0\n');
    assert.deepEqual([[52.1, 13], [41.7, 44.7]].map(([lat, lon]) => markOn(marks, ['xxx001'], { lat, lon })?.reason ?? null), ['A_o1', null]);
    const pins = cemetery('Uzbekistan_B', 5);
    const isMarkedOutlier = p => p === pins[4];
    assert.deepEqual(sizes(buildSiteAverages(pins, { isMarkedOutlier })), [4]);
    const review = { lat: 46.8, lon: 17.8, members: pins.map(p => p.groupId.split('_').at(-1)) };
    assert.deepEqual(sizes(buildSiteAverages(pins, { isMarkedOutlier, reviews: [review] })), [5]);
    assert.ok(readOutliers().size > 1000);
  });

  it('keeps unrelated people only, and as many of a large pedigree as possible', () => {
    const siblings = cemetery('Hungary_A', 3);
    const areRelated = (a, b) => siblings.includes(a) && siblings.includes(b);
    const family = buildSiteAverages(siblings, { areRelated });
    assert.deepEqual([family.averages.length, family.refused.relative], [0, 2]);
    // One parent linked to four children who are not close to each other: the children stay.
    const [parent, ...children] = cemetery('Hungary_P', 5);
    assert.deepEqual(withoutRelatives([parent, ...children], (a, b) => a === parent || b === parent), children);
  });

  it('reads relatives from every form the archives use', () => {
    assert.deepEqual(aadrPairs('1.0d daughter-mother:AV1:AV2,3.0d:CL102:CL84'), [['AV1', 'AV2']]);
    const notes = [
      ['Bohemia Family A (3 members) (2d: PRU002-PRU004 | 3d: PRU005-PRU002, PRU005-PRU004)', [['PRU002', 'PRU004']]],
      ['Szeged FamilyA(2Members)(2d:SZF-43-SZF-26)', [['SZF-43', 'SZF-26']]],
      ['England Family E (2 members) (I13752 and I5511 are siblings)', [['I13752', 'I5511']]],
      ['Cross Site Family B(2Members)(4+d:TMH-199-SZOD-829)', []],
    ];
    for (const [text, pairs] of notes) assert.deepEqual(familyNotePairs(text), pairs, text);
    assert.deepEqual(groupNamePairs('MIB011', 'Czech_EBA_Unetice_father.MIB012'), [['MIB011', 'MIB012']]);
    assert.deepEqual(groupNamePairs('X1', 'Hungary_Sonkad_IA'), []);
  });

  it('keeps victims and strangers out when their study says so', () => {
    const [rule] = parseExclusions('pattern\treason\tsource\n^Szolad\tkilled\t10.1000/a');
    const out = buildSiteAverages(cemetery('Hungary_A', 5), { isExcluded: p => rule.re.test(p.site) });
    assert.deepEqual([out.averages.length, out.refused['not-resident']], [0, 5]);
    assert.throws(() => parseExclusions('pattern\treason\tsource\n^Szolad\tkilled\t'), /lacks a reason or source/);
    assert.ok(readExclusions().some(x => x.re.test('Salme (Saare County) Estonia_EarlyViking_vk480')));
  });

  it('sends a genuine but regionally unusual cemetery to review instead of the map', () => {
    const region = Array.from({ length: 8 }, (_, k) => cemetery(`Austria_R${k}`, 3, i => ({ lat: 45 + k * 0.4, lon: 16 + k * 0.3, coords: near(LOCAL, k * 3 + i) }))).flat();
    const status = center => buildSiteAverages([...region, ...cemetery('Austria_Avar', 6, i => ({ lat: 46.5, lon: 18.5, coords: near(center, i) }))]).averages.find(a => a.n === 6).status;
    assert.deepEqual([status(EASTERN), status(LOCAL)], ['review', 'map']);
    const [flagged] = buildSiteAverages(cemetery('Russia_Khvalynsk', 5, { isOutlier: true })).averages;
    assert.deepEqual([flagged.n, flagged.status], [5, 'review']);
    const stranger = point({ coords: EASTERN, members: [] });
    assert.equal(isUnlikeRegion(stranger, [point(), point(), point()]), false, 'nothing to compare with');
    assert.equal(isUnlikeRegion(stranger, [point()], undefined, cemetery('Hungary_A', 6)), true, 'single burials stand in');
  });
});

describe('decisions made by hand', () => {
  const review = over => ({ lat: 46.8, lon: 17.8, trueYear: 1250, minYear: 1200, maxYear: 1300, ...over });

  it('confirms a waiting cemetery only while its people are the ones that were checked', () => {
    const flagged = cemetery('Russia_K', 6, { isOutlier: true });
    const [settled] = buildSiteAverages(flagged, { reviews: [review({ members: ['szo0x', 'szo1x', 'szo2x', 'szo3x'] })] }).averages;
    assert.deepEqual([settled.status, settled.n, settled.dateMeanCe, settled.cal14cMaxCe], ['map', 4, 1250, 1300]);
    const [waiting] = buildSiteAverages(flagged, { reviews: [review({ members: ['szo0x', 'szo1x', 'szo2x'] })] }).averages;
    assert.deepEqual([waiting.status, waiting.n], ['review', 6]);
  });

  it('needs a reason, a source, and three named people for every average it puts on the map', () => {
    const head = ['site', 'lat', 'lon', 'members', 'reason', 'source'];
    const parse = over => parseReviews([head, Object.values({ site: 'A', lat: 1, lon: 2, members: 'x1 x2 x3', reason: 'r', source: 's', ...over })].map(l => l.join('\t')).join('\n'));
    assert.deepEqual(parse({})[0].members, ['x1', 'x2', 'x3']);
    for (const bad of [{ members: 'x1 x2' }, { reason: '' }, { source: '' }]) assert.throws(() => parse(bad), /review line 2/);
    const all = readReviews();
    assert.equal(new Set(all.map(r => r.site)).size, all.length);
    assert.ok(all.every(r => /^10\.\d{4,}\//.test(r.source)));
  });
});
