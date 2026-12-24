/**
 * Explain what happens to every point of a published map when the next version replaces it: kept,
 * covered by a new average, carried over, waiting for review, or removed, with the reason in words.
 */

import { AADR_DESCRIPTOR_DOI, reconcileUntilStable, reconcileWithLedger } from './m89-archive-reconcile.mjs';
import { groupStem } from './m89-pool-overlap.mjs';

const EVIDENCE_KM = 50;
const STUDY_KM = 100;
const DATE_SLACK_YEARS = 200;
/** Two averages this close are the same people published twice, allowing for rounding. */
const SAME_AVERAGE = 0.0015;

const lonGap = d => Math.abs(((d + 540) % 360) - 180);
const km = (a, b) => Math.hypot(a.lat - b.lat, lonGap(a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
const distance = (a, b) => Math.sqrt(a.reduce((t, x, d) => t + (x - b[d]) ** 2, 0));
const isDateBin = row => /_p\d+B?CE|_s\d+$/.test(row.groupId);

function inDate(row, person) {
  return Math.min(person.lo, person.date) - DATE_SLACK_YEARS <= Math.max(row.cal14cMaxCe, row.dateMeanCe) &&
    Math.max(person.hi, person.date) + DATE_SLACK_YEARS >= Math.min(row.cal14cMinCe, row.dateMeanCe);
}

/** Give every point that should not stay a reason. Points without one are independent. */
export function findUnsound(points, ledger) {
  const reasons = new Map();
  const drop = (row, reason, other = null) => reasons.has(row) || reasons.set(row, { reason, other });
  const left = () => points.filter(p => !reasons.has(p));

  const byDoi = new Map();
  for (const person of ledger) for (const doi of person.dois) (byDoi.get(doi) ?? byDoi.set(doi, []).get(doi)).push(person);
  for (const row of points) {
    const study = row.primaryDoi === AADR_DESCRIPTOR_DOI ? [] : byDoi.get(row.primaryDoi);
    // A study the archives do not hold cannot be checked, which is not evidence against it.
    if (!study || study.some(p => km(p, row) <= STUDY_KM)) continue;
    if (!ledger.some(p => Math.abs(p.lat - row.lat) < 1 && km(p, row) <= EVIDENCE_KM && inDate(row, p))) {
      drop(row, study.length > 0 ? 'no-record-there' : 'site-unproven');
    }
  }

  const bySize = left().sort((a, b) => b.n - a.n);
  bySize.forEach((a, i) => {
    for (const b of bySize.slice(i + 1)) {
      if (!reasons.has(a) && a.country === b.country && Math.abs(a.dateMeanCe - b.dateMeanCe) <= 400 && distance(a.coords, b.coords) < SAME_AVERAGE) drop(b, 'repeat', a);
    }
  });

  // The archive count is tested twice: together, then alone. Failing only together means sharing people.
  const keyOf = r => [r.groupId.replace(/\(n=\d+\)/g, ''), r.lat, r.lon, r.dateMeanCe].join('|');
  const passing = rows => new Set(rows.filter(r => r.n >= 3).map(keyOf));
  const together = passing(reconcileUntilStable(left(), ledger).rows);
  const batches = [];
  for (const row of left().filter(r => !together.has(keyOf(r)))) {
    const batch = batches.find(b => b.every(q => Math.abs(q.lat - row.lat) + lonGap(q.lon - row.lon) > 9 && q.primaryDoi !== row.primaryDoi));
    if (batch) batch.push(row);
    else batches.push([row]);
  }
  for (const batch of batches) {
    const alone = passing(reconcileWithLedger(batch, ledger).rows);
    for (const row of batch) drop(row, alone.has(keyOf(row)) ? 'repeat' : 'too-many-people');
  }

  for (const row of left().filter(r => !isDateBin(r))) {
    const bins = left().filter(q => q !== row && isDateBin(q) && q.country === row.country && groupStem(q.groupId) === groupStem(row.groupId) && Math.abs(q.dateMeanCe - row.dateMeanCe) <= 400);
    if (bins.length > 0 && bins.reduce((t, q) => t + q.n, 0) * 2 >= row.n) drop(row, 'repeat', bins[0]);
  }
  return reasons;
}

/** What can happen to a point: a plain name, what it means, and the sentence shown on its row. */
export const OUTCOMES = {
  'carried-over': ['Kept', 'The published average stays because no newer one covers its place and period.', () => 'Stays as it is. No newer average covers this place and period.'],
  moved: ['Kept, moved to its true place or date', 'The people are real, but the map showed them in the wrong place or period. A study or archive confirms the right one.', (o, v) => v.reason],
  covered: ['Replaced by a newer average', 'A new average of named burials, or another published one, already shows this place and period.', (o, v) => `${v ? `${v.reason} ` : ''}Shown now by ${nameOf(o)} (${o.n} people, about ${yearText(o.dateMeanCe)}).`],
  repeat: ['Removed, the same people twice', 'Another point already shows the same people. Drawing them twice would make a place look better sampled than it is.', o => `The same people are already shown by another point${o ? ` (${o.groupId})` : ' at this site'}.`],
  'pins-only': ['Shown as a point, does not color the map', 'The people are real, but the average does not describe one local population, or a needed check is not possible yet.', (o, v) => v.reason],
  'not-resident': ['Shown as a point, not local people', 'The dead of a battle, a plague pit, or a disaster do not stand for the people who lived there.', () => 'These people died together or came from elsewhere, so they do not stand for the local population.'],
  'chosen-by-ancestry': ['Shown as a point, people picked by ancestry', 'Someone grouped these people because their ancestry looked alike. Such a group cannot show what a place was like.', () => 'Its people were picked for their ancestry, so it cannot show what this place was like.'],
  'outlier-or-enclave': ['Shown as a point, outliers', 'The authors marked these people as unlike their own community.', () => 'The authors marked these people as unlike their own community.'],
  'no-record-there': ['Left out, no record of anyone there', 'We searched the public archives of ancient DNA. The cited study has people elsewhere, but nobody within 100 km of this point, and no other study has anyone there in this period.', () => 'The cited study has no one within 100 km of this point, and no other study has anyone here in this period.'],
  'too-many-people': ['Left out, more people than the archives list', 'The point claims more people than any study found at this place. It returns if a source proves the number.', () => 'It claims more people than the archives list at this place.'],
  'site-unproven': ['Left out, no study named', 'The point cites only the general archive, which does not say who was buried there.', () => 'Its source does not name a study, and nothing else confirms the place.'],
  unsupported: ['Left out, checked by hand and not supported', 'We looked for these people in the cited study and in the archives and did not find them.', (o, v) => v.reason],
  'mostly-relatives': ['Removed, one family', 'Fewer than three of its people are unrelated, so it shows a family and not a population.', () => 'Its people are close relatives, so they cannot stand for a population.'],
  'people-unknown': ['Waiting for review, people not listed', 'The point seems sound, but the people behind it are not listed yet, so relatives cannot be ruled out.', () => 'The people behind it are not listed, so relatives cannot be ruled out.'],
  'unlike-region': ['Waiting for review, unlike its region', 'It differs strongly from its region and period. It stays visible as a point until a person has checked it.', () => 'It differs strongly from its region and period. It stays visible as a point until a person confirms it.'],
};
const nameOf = o => (o.members || !o.groupId ? o.site : o.groupId);
const MOVED_KM = 10;
const MOVED_YEARS = 50;

/** One entry per published point. `carried` is the result of carryOver for the independent points. */
export function describeChanges(points, reasons, carried) {
  const placeKey = r => [r.groupId, r.lat, r.lon, r.dateMeanCe].join('|');
  const outcomes = new Map([...reasons].map(([row, { reason, other }]) => [placeKey(row), { outcome: reason, other }]));
  for (const { row, cover, review } of carried.covered) outcomes.set(placeKey(row), { outcome: 'covered', other: cover, review, now: cover });
  for (const { row, reason, review } of carried.refused) outcomes.set(placeKey(row), { outcome: reason, review });
  for (const k of carried.kept) {
    const row = k.original ?? k;
    const hasMoved = km(row, k) > MOVED_KM || Math.abs(row.dateMeanCe - k.dateMeanCe) > MOVED_YEARS;
    outcomes.set(placeKey(row), { outcome: k.reviewReason ?? (hasMoved ? 'moved' : 'carried-over'), review: k.review, now: k });
  }
  return points.map(row => {
    const { outcome, other = null, review, now } = outcomes.get(placeKey(row));
    return {
      label: row.groupId, country: row.country, site: row.site, period: row.epoch, region: row.worldScope, year: row.dateMeanCe,
      people: row.n, study: row.primaryDoi, lat: row.lat, lon: row.lon, outcome, result: OUTCOMES[outcome][0], explanation: OUTCOMES[outcome][2](other, review),
      newPlace: now ? (now.site || row.site) : '', newYear: now ? now.dateMeanCe : '', movedKm: now ? Math.round(km(row, now)) : '', checkedIn: review?.source ?? '',
    };
  });
}

/** One sentence with the total per outcome, largest first. */
export function summarize(entries) {
  const totals = [...Map.groupBy(entries, e => e.result)].sort((a, b) => b[1].length - a[1].length);
  const moved = entries.filter(e => e.movedKm > MOVED_KM).length;
  return `${entries.length.toLocaleString('en')} points are on the live map. ${totals.map(([name, list]) => `${name}: ${list.length.toLocaleString('en')}`).join('. ')}. ${moved} of them are now shown more than ${MOVED_KM} km from the old place.`;
}

const cellText = v => `"${String(v).replace(/"/g, '""').replace(/^([=+\-@])/, (m, c) => (typeof v === 'number' ? c : `'${c}`))}"`;

export function toCsv(entries) {
  const head = Object.keys(entries[0]);
  return `\ufeff${[head.join(','), ...entries.map(e => head.map(k => cellText(e[k])).join(','))].join('\r\n')}\r\n`;
}

const escapeHtml = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const PLAIN = {
  mena: 'Near East and North Africa', europe: 'Europe', south_asia: 'South Asia', east_asia: 'East Asia', southeast_asia: 'Southeast Asia and Oceania', sub_saharan_africa: 'Africa south of the Sahara', americas: 'Americas',
  prehistoric: 'Prehistory', copper_bronze: 'Copper and Bronze Age', iron_age: 'Iron Age', migration: 'Migration Age', medieval: 'Middle Ages', early_modern: 'Early modern',
};
const yearText = y => (y === '' ? '' : y < 0 ? `${-y} BCE` : `${y} CE`);

/** A single offline page with a filter, readable without color and by keyboard. */
export function toHtml(entries, title) {
  const totals = [...Map.groupBy(entries, e => e.outcome)].sort((a, b) => b[1].length - a[1].length);
  const columns = [['period', 'Period'], ['region', 'Region'], ['country', 'Country'], ['label', 'Point'], ['year', 'Year'], ['people', 'People'], ['result', 'What happens'], ['explanation', 'Why'], ['newPlace', 'Shown now at'], ['movedKm', 'Moved (km)'], ['study', 'Study cited'], ['checkedIn', 'Checked in']];
  const cell = (e, k) => escapeHtml(k === 'period' || k === 'region' ? PLAIN[e[k]] ?? e[k] : k === 'year' ? yearText(e[k]) : e[k]);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:2rem;color:#1a1a1a;background:#fff}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #bbb;padding:.4rem .6rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}thead th{position:sticky;top:0;background:#eee}dt{font-weight:600;margin-top:.6rem}dd{margin:0}input,select{font:inherit;padding:.4rem;margin:0 1rem 1rem 0}@media(prefers-color-scheme:dark){body{color:#eee;background:#181818}thead th{background:#333}}</style></head>
<body><h1>${escapeHtml(title)}</h1>
<p><strong>${escapeHtml(summarize(entries))}</strong></p>
<h2>What the results mean</h2>
<dl>${totals.map(([k, v]) => `<dt>${escapeHtml(OUTCOMES[k][0])} (${v.length})</dt><dd>${escapeHtml(OUTCOMES[k][1])}</dd>`).join('')}</dl>
<h2>Every point</h2>
<label>Search <input id="q" type="search"></label><label>Show <select id="o"><option value="">All points</option><option value="+moved">Points that change place</option>${totals.map(([k]) => `<option value="${k}">${escapeHtml(OUTCOMES[k][0])}</option>`).join('')}</select></label> <span id="n" role="status"></span>
<table><thead><tr>${columns.map(([, name]) => `<th scope="col">${name}</th>`).join('')}</tr></thead><tbody>
${entries.map(e => `<tr data-o="${e.outcome}"${e.movedKm > MOVED_KM ? ' data-m' : ''}>${columns.map(([k]) => `<td>${cell(e, k)}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>
<script>const q=document.getElementById('q'),o=document.getElementById('o'),n=document.getElementById('n'),r=[...document.querySelectorAll('tbody tr')].map(e=>[e,e.textContent.toLowerCase()]);function f(){let c=0;for(const[e,t]of r){const s=(!o.value||(o.value==='+moved'?'m' in e.dataset:e.dataset.o===o.value))&&t.includes(q.value.toLowerCase());e.hidden=!s;c+=s}n.textContent=c+' points'}q.oninput=o.onchange=f;f()</script></body></html>
`;
}
