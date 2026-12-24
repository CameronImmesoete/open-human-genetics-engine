/** Kinship records from the archives, and the list that explains every point leaving a published map. */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aadrPairs, communityPairs, parseKinship, readKinship, relatedness } from '../scripts/m89-archive-kinship.mjs';
import { AADR_DESCRIPTOR_DOI } from '../scripts/m89-archive-reconcile.mjs';
import { OUTCOMES, describeChanges, findUnsound, toCsv, toHtml } from '../scripts/m89-map-changes.mjs';

describe('archive kinship', () => {
  it('reads close pairs from both archive formats and ignores distant ones', () => {
    assert.deepEqual(aadrPairs('1.0d daughter-mother:AV1:AV2,2.5d:CL102:CL84,3.0d:CL1:CL2'), [['AV1', 'AV2'], ['CL102', 'CL84']]);
    assert.deepEqual(aadrPairs('n/a'), []);
    assert.deepEqual(communityPairs('SZ1', 'SZ2;SZ3;SZ4', 'first;third;second'), [['SZ1', 'SZ2'], ['SZ1', 'SZ4']]);
  });

  it('answers in both directions for people with several sample names', () => {
    const areRelated = relatedness(parseKinship('# header\nav1\tav2\n'), p => p.ids);
    const [a, b, c] = [['x9', 'av1'], ['av2'], ['av3']].map(ids => ({ ids }));
    assert.deepEqual([areRelated(a, b), areRelated(b, a), areRelated(a, c)], [true, true, false]);
    assert.ok(readKinship().size > 4000);
  });
});

describe('changes to a published map', () => {
  const vector = i => Array.from({ length: 25 }, (_, d) => 0.05 * Math.sin((i + 1) * (d + 1.3)));
  const point = (groupId, i, over = {}) => ({
    groupId, display: groupId, n: 4, effectiveN: 4, epoch: 'migration', worldScope: 'europe', country: 'Hungary', site: 'Szolad', lat: 46.8, lon: 17.8,
    dateMeanCe: 560, cal14cMinCe: 500, cal14cMaxCe: 620, primaryDoi: '10.1000/outside', dois: ['10.1000/outside'], coords: vector(i), excludeFromKde: false, ...over,
  });
  const person = (id, over = {}) => ({ ids: [id], lat: 46.8, lon: 17.8, date: 560, lo: 500, hi: 620, dois: ['10.1000/known'], place: 'szolad', ...over });
  const people = (count, over) => Array.from({ length: count }, (_, i) => person(`szo${i}x`, over));
  const why = (points, ledger) => [...findUnsound(points, ledger)].map(([p, r]) => [p.groupId, r.reason, r.other?.groupId ?? null]);

  it('names the point that a repeated average duplicates', () => {
    const [a, renamed] = [point('Hungary_Szolad', 1, { n: 9 }), point('Hungary_Balaton_SiteMean', 1)];
    assert.deepEqual(why([a, renamed], []), [['Hungary_Balaton_SiteMean', 'repeat', 'Hungary_Szolad']]);
    const [summary, bin] = [point('Hungary_Avar', 2), point('Hungary_Avar_p550CE', 3, { n: 3 })];
    assert.deepEqual(why([summary, bin], []), [['Hungary_Avar', 'repeat', 'Hungary_Avar_p550CE']]);
  });

  it('tells sharing people apart from claiming too many', () => {
    const known = { primaryDoi: '10.1000/known', dois: ['10.1000/known'] };
    assert.deepEqual(why([point('A_x', 1, known), point('B_x', 2, known)], people(5)).map(x => x[1]), ['repeat']);
    assert.deepEqual(why([point('A_x', 1, known)], people(2)).map(x => x[1]), ['too-many-people']);
    assert.deepEqual(why([point('A_x', 1, known), point('B_x', 2, known)], people(8)), []);
  });

  it('asks for proof of a site only when the archives could have confirmed it', () => {
    const known = { primaryDoi: '10.1000/known', dois: ['10.1000/known'], lat: 10, lon: 40 };
    assert.deepEqual(why([point('A_x', 1, known)], people(5)).map(x => x[1]), ['no-record-there']);
    assert.deepEqual(why([point('A_x', 1, { ...known, primaryDoi: AADR_DESCRIPTOR_DOI })], people(5)).map(x => x[1]), ['site-unproven']);
    assert.deepEqual(why([point('A_x', 1, { lat: 10, lon: 40 })], people(5)), []);
  });

  it('explains every point once, in a table that is safe to open', () => {
    const [gone, covered, kept, waiting, moved] = ['=Gone', 'Covered', 'Kept', '<b>Waiting', 'Moved'].map((id, i) => point(id, i));
    const review = { reason: 'The study lists these people farther south.', source: '10.1000/s' };
    const entries = describeChanges([gone, covered, kept, waiting, moved], new Map([[gone, { reason: 'repeat', other: covered }]]), {
      covered: [{ row: covered, cover: point('New', 9, { site: 'Szolad' }) }], refused: [],
      kept: [{ ...kept, reviewReason: null }, { ...waiting, reviewReason: 'people-unknown' }, { ...moved, lat: 45.8, original: moved, review, reviewReason: null }],
    });
    assert.deepEqual(entries.map(e => e.outcome), ['repeat', 'covered', 'carried-over', 'people-unknown', 'moved']);
    assert.deepEqual([entries[4].movedKm, entries[4].explanation, entries[4].checkedIn], [111, review.reason, '10.1000/s']);
    assert.ok(entries.every(e => e.explanation.length > 20));
    assert.ok(toCsv(entries).includes(`"'=Gone"`));
    const page = toHtml(entries, 'Changes');
    assert.ok(page.includes('&lt;b&gt;Waiting') && !page.includes('<b>Waiting') && !/https?:\/\//.test(page));
    assert.match(page, /<p><strong>5 points are on the live map\. .*1 of them are now shown more than 10 km/);
    assert.equal(page.match(/ data-m>/g).length, 1);
  });

  it('explains every result in words, without the internal codes', () => {
    for (const [code, [name, meaning]] of Object.entries(OUTCOMES)) {
      assert.ok(meaning.length > 40 && !(code.includes('-') && `${name} ${meaning}`.includes(code)), code);
    }
  });
});
