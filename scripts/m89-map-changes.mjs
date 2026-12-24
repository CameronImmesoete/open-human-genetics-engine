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

const WORDS = {
  repeat: o => `Removed. The same people are already shown by another point${o ? ` (${o.groupId})` : ' at this site'}.`,
  'too-many-people': () => 'Left out until proven. It claims more people than the archives list at this site.',
  'no-record-there': () => 'Left out until proven. No archive places anyone from this study or period here.',
  'site-unproven': () => 'Left out until proven. Its source does not name a study, and nothing else confirms the site.',
  'mostly-relatives': () => 'Removed. Its people are close relatives, so they cannot stand for a population.',
  covered: o => `Replaced. A newer average covers this place and period (${o.site}, ${o.n} people, ${o.dateMeanCe}).`,
  'carried-over': () => 'Kept. This published average is carried over because no newer one covers its place and period.',
  'people-unknown': () => 'Waiting for review. The published average is sound, but the people behind it are not listed, so relatives cannot be ruled out.',
  'unlike-region': () => 'Waiting for review. It differs strongly from its region and period. It stays visible as pins and does not color the map until a person confirms it.',
};

/** One entry per published point. `carried` is the result of carryOver for the independent points. */
export function describeChanges(points, reasons, carried) {
  const outcomes = new Map([...reasons].map(([row, { reason, other }]) => [row, [reason, other]]));
  for (const { row, cover } of carried.covered) outcomes.set(row, ['covered', cover]);
  for (const { row, reason } of carried.refused) outcomes.set(row, [reason, null]);
  const placeKey = r => [r.groupId, r.lat, r.lon, r.dateMeanCe].join('|');
  const kept = new Map(carried.kept.map(k => [placeKey(k), k.reviewReason ?? 'carried-over']));
  return points.map(row => {
    const [outcome, other] = outcomes.get(row) ?? [kept.get(placeKey(row)), null];
    return {
      label: row.groupId, country: row.country, site: row.site, period: row.epoch, region: row.worldScope, year: row.dateMeanCe,
      people: row.n, study: row.primaryDoi, lat: row.lat, lon: row.lon, outcome, explanation: WORDS[outcome](other),
    };
  });
}

const cellText = v => `"${String(v).replace(/"/g, '""').replace(/^([=+\-@])/, (m, c) => (typeof v === 'number' ? c : `'${c}`))}"`;

export function toCsv(entries) {
  const head = Object.keys(entries[0]);
  return `\ufeff${[head.join(','), ...entries.map(e => head.map(k => cellText(e[k])).join(','))].join('\r\n')}\r\n`;
}

const escapeHtml = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A single offline page with a filter, readable without color and by keyboard. */
export function toHtml(entries, title) {
  const totals = [...Map.groupBy(entries, e => e.outcome)].sort((a, b) => b[1].length - a[1].length);
  const columns = [['period', 'Period'], ['region', 'Region'], ['country', 'Country'], ['site', 'Site'], ['year', 'Year'], ['people', 'People'], ['explanation', 'What happens and why'], ['label', 'Label'], ['study', 'Study']];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:2rem;color:#1a1a1a;background:#fff}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #bbb;padding:.4rem .6rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{position:sticky;top:0;background:#eee}input,select{font:inherit;padding:.4rem;margin:0 1rem 1rem 0}@media(prefers-color-scheme:dark){body{color:#eee;background:#181818}th{background:#333}}</style></head>
<body><h1>${escapeHtml(title)}</h1>
<ul>${totals.map(([k, v]) => `<li><strong>${v.length}</strong> ${escapeHtml(k.replace(/-/g, ' '))}</li>`).join('')}</ul>
<label>Search <input id="q" type="search"></label><label>Outcome <select id="o"><option value="">All</option>${totals.map(([k]) => `<option value="${k}">${escapeHtml(k.replace(/-/g, ' '))}</option>`).join('')}</select></label> <span id="n" role="status"></span>
<table><thead><tr>${columns.map(([, name]) => `<th scope="col">${name}</th>`).join('')}</tr></thead><tbody>
${entries.map(e => `<tr data-o="${e.outcome}">${columns.map(([k]) => `<td>${escapeHtml(e[k])}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>
<script>const q=document.getElementById('q'),o=document.getElementById('o'),n=document.getElementById('n'),r=[...document.querySelectorAll('tbody tr')].map(e=>[e,e.textContent.toLowerCase()]);function f(){let c=0;for(const[e,t]of r){const s=(!o.value||e.dataset.o===o.value)&&t.includes(q.value.toLowerCase());e.hidden=!s;c+=s}n.textContent=c+' points'}q.oninput=o.onchange=f;f()</script></body></html>
`;
}
