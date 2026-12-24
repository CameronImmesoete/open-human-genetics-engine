/** Site averages: who may be averaged together, what waits for review, and what is carried over. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exclusionReason, isWithdrawn, markOn, outlierLabel, parseOutliers, readOutliers } from '../scripts/m89-archive-outliers.mjs';
import { parseReviews, readReviews } from '../scripts/m89-average-reviews.mjs';
import { averageRefusal, buildSiteAverages, carryOver, currentRefusal, isUnlikeRegion, refusal, withoutRelatives } from '../scripts/m89-site-averages.mjs';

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

  it('leaves out people an archive marks as outliers, unless a person checked them by name', () => {
    assert.deepEqual(['Uzbekistan_BA_o1', 'Spain_C-oSteppe.AG', 'Steppe_Maykop_outlier2', 'A;Italy_o.SG'].map(g => Boolean(outlierLabel(g))), [true, true, true, true]);
    assert.deepEqual(['France_Oise_LN', 'Spain_Greek_oLocal', 'Iznik_NonOutlier', 'Uzbekistan_BA-1', 'China_Ordos', 'Hungary_Avar-oLowEastAsia', 'Germany-oRelative'].map(outlierLabel), Array(7).fill(null));
    assert.equal(exclusionReason({ Group_Name: 'Uzbekistan_BA', AADR_Assessment: 'CRITICAL' }), 'rated CRITICAL');
    assert.deepEqual(['Hungary_Lombards-1', 'Hungary_Lombards-2.AG', 'Russia_Karasuk', undefined].map(isWithdrawn), [false, false, true, false]);
    assert.equal(outlierLabel('Hungary_Xiongnu-oHighEastAsia'), 'Hungary_Xiongnu-oHighEastAsia');
    const marks = parseOutliers('# header\nxxx001\tA_o1\t52.0\t13.0\n');
    assert.deepEqual([[52.1, 13], [41.7, 44.7]].map(([lat, lon]) => markOn(marks, ['xxx001'], { lat, lon })?.reason ?? null), ['A_o1', null]);
    const pins = cemetery('Uzbekistan_B', 5);
    const isMarkedOutlier = p => p === pins[4];
    assert.deepEqual(sizes(buildSiteAverages(pins, { isMarkedOutlier })), [4]);
    const review = { kind: 'new', decision: 'map', lat: 46.8, lon: 17.8, members: pins.map(p => p.groupId.split('_').at(-1)) };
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

  it('sends a genuine but regionally unusual cemetery to review instead of the map', () => {
    const region = Array.from({ length: 8 }, (_, i) => point({ lat: 45 + i * 0.4, lon: 16 + i * 0.3, coords: near(LOCAL, i) }));
    const [eastern] = buildSiteAverages(cemetery('Austria_Avar', 6, i => ({ coords: near(EASTERN, i) })), { neighbors: region }).averages;
    const [local] = buildSiteAverages(cemetery('Austria_Avar', 6), { neighbors: region }).averages;
    assert.deepEqual([eastern.status, local.status], ['review', 'map']);
    const [flagged] = buildSiteAverages(cemetery('Russia_Khvalynsk', 5, { isOutlier: true })).averages;
    assert.deepEqual([flagged.n, flagged.status], [5, 'review']);
    assert.equal(isUnlikeRegion(point({ coords: EASTERN }), region.slice(0, 3)), false);
  });
});

describe('averages carried over from the previous map', () => {
  const people = count => cemetery('Georgia_Klde', count);
  const carry = (published, map, known, areRelated) => carryOver(published, map, { peopleAt: () => known, areRelated });

  it('keeps an average that nothing else covers, and marks where it came from', () => {
    const { kept, covered } = carry([point({ lat: 41.7, lon: 43 })], [point()], people(4));
    assert.equal(covered.length, 0);
    assert.deepEqual([kept[0].origin, kept[0].status, kept[0].relativesChecked], ['carried-over', 'map', true]);
  });

  it('drops an average only when the same place, period, and region is covered', () => {
    assert.equal(carry([point()], [point({ lat: 46.9 })], people(4)).covered.length, 1);
    for (const elsewhere of [{ lat: 48 }, { dateMeanCe: 750 }, { epoch: 'medieval' }]) {
      assert.equal(carry([point()], [point(elsewhere)], people(4)).kept.length, 1, JSON.stringify(elsewhere));
    }
    const hun = point({ groupId: 'Hungary_Hun', dateMeanCe: 425 });
    assert.equal(carry([hun], [point({ culture: 'avar', dateMeanCe: 500 })], people(4)).kept.length, 1);
    assert.equal(carry([hun], [point({ culture: '', dateMeanCe: 500 })], people(4)).covered.length, 1);
  });

  it('never shows one family as a population, and holds back averages whose people are unknown', () => {
    const family = carry([point()], [], people(4), () => true);
    assert.deepEqual([family.kept.length, family.refused[0].reason], [0, 'mostly-relatives']);
    const [unknown] = carry([point()], [], people(1)).kept;
    assert.deepEqual([unknown.status, unknown.relativesChecked], ['review', false]);
  });

  it('refuses the dead of a battle and people picked for their ancestry, and shows one population once', () => {
    const names = ['Denmark_Alken_Enge_SiteMean', 'Poland_IA_(Baltic_Profile)_(n=5)', 'Poland_X-oSteppe'];
    const out = carry(names.map((groupId, i) => point({ groupId, lat: 40 + i * 2 })), [], people(4));
    assert.deepEqual(out.refused.map(x => x.reason), ['not-resident', 'chosen-by-ancestry', 'outlier-or-enclave']);
    const fine = [['Netherlands_Valkenburg_Roman', 9], ['Bulgaria_Mursalevo', 9], ['Poland_Lad_(Baltic_Profile)_(n=4)', 4]];
    assert.deepEqual(fine.map(([groupId, listed]) => averageRefusal(point({ groupId, n: 4 }), listed)), [null, null, null]);
    const [small, large, other] = [point({ n: 4, groupId: 'A' }), point({ n: 9, groupId: 'B' }), point({ n: 3, groupId: 'C', coords: EASTERN })];
    const pair = carry([small, large, other], [], people(4));
    assert.deepEqual([pair.kept.map(k => k.groupId), pair.covered.map(c => c.row.groupId)], [['B', 'C'], ['A']]);
  });
});

describe('decisions made by hand', () => {
  const row = (over = {}) => ({
    kind: 'published', label: 'Portugal_X', lat: 46.8, lon: 17.8, year: 560, decision: 'map', people: 9, unrelated: 9, trueSite: 'Santarem', trueLat: 39.2, trueLon: -8.7,
    trueYear: 1250, minYear: 1200, maxYear: 1300, trueDoi: '10.1000/true', members: [], reason: 'listed', source: '10.1000/true', ...over,
  });
  const decide = (review, map = []) => carryOver([point({ groupId: 'Portugal_X' })], map, { peopleAt: () => [], reviews: [review] });

  it('corrects the place, period, and study before testing whether the map already covers it', () => {
    const [k] = decide(row()).kept;
    assert.deepEqual([k.status, k.epoch, k.lat, k.site, k.primaryDoi, k.original.lat], ['map', 'medieval', 39.2, 'Santarem', '10.1000/true', 46.8]);
    assert.equal(decide(row(), [point({ lat: 39.2, lon: -8.7, dateMeanCe: 1250, epoch: 'medieval' })]).covered.length, 1);
    assert.deepEqual(['pins', 'out'].map(decision => decide(row({ decision })).refused[0].reason), ['pins-only', 'unsupported']);
    assert.equal(decide(row({ year: 561 })).kept[0].status, 'review');
  });

  it('confirms a waiting cemetery only while its people are the ones that were checked', () => {
    const flagged = cemetery('Russia_K', 6, { isOutlier: true });
    const [settled] = buildSiteAverages(flagged, { reviews: [row({ kind: 'new', members: ['szo0x', 'szo1x', 'szo2x', 'szo3x'] })] }).averages;
    assert.deepEqual([settled.status, settled.n, settled.dateMeanCe, settled.cal14cMaxCe], ['map', 4, 1250, 1300]);
    const [waiting] = buildSiteAverages(flagged, { reviews: [row({ kind: 'new', members: ['szo0x', 'szo1x', 'szo2x'] })] }).averages;
    assert.deepEqual([waiting.status, waiting.n], ['review', 6]);
  });

  it('can keep a point of the current corpus off the map', () => {
    const review = row({ kind: 'current', decision: 'pins' });
    assert.equal(currentRefusal({ groupId: 'Portugal_X', lat: 46.8, lon: 17.8 }, [review]), review);
    assert.equal(currentRefusal({ groupId: 'Portugal_X', lat: 48, lon: 17.8 }, [review]), null);
  });

  it('needs a reason, a source, and three unrelated people for every point it puts on the map', () => {
    const head = ['kind', 'label', 'lat', 'lon', 'year', 'decision', 'unrelated', 'members', 'reason', 'source'];
    const parse = over => parseReviews([head, Object.values({ kind: 'published', label: 'A', lat: 1, lon: 2, year: 3, decision: 'map', unrelated: 3, members: '', reason: 'r', source: 's', ...over })].map(l => l.join('\t')).join('\n'));
    assert.equal(parse({}).length, 1);
    for (const bad of [{ decision: 'maybe' }, { unrelated: 2 }, { reason: '' }, { source: '' }]) assert.throws(() => parse(bad), /review line 2/);
    const all = readReviews();
    assert.equal(new Set(all.map(r => [r.kind, r.label, r.lat, r.lon, r.year].join('|'))).size, all.length);
    assert.ok(all.every(r => /^10\.\d{4,}\//.test(r.source)));
  });
});
