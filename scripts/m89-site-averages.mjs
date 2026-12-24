/**
 * Site averages for the map. Single burials stay off the density surfaces, so the map needs averages,
 * and each one here covers one place, one narrow period, and one population. Nobody belongs to two.
 * Averages describe people the corpus already counts, so they never add to its totals.
 *
 * Every average has a status: "map" may color a surface, "review" waits for a person to look at it.
 */

export const DEFAULT_RULES = Object.freeze({
  placeKm: 10, spanYears: 200, dateWidthYears: 500, splitDistance: 0.075, trimMads: 3, maxSpread: 0.045, minPeople: 3,
  coverKm: 25, coverYears: 150, regionKm: 500, regionYears: 300, regionMinimum: 5, regionMads: 4,
});

const EPOCHS = ['prehistoric', 'copper_bronze', 'iron_age', 'migration', 'medieval', 'early_modern'];

/** The dead at these places came from elsewhere or died together, so they do not stand for local people. */
const NOT_RESIDENT_RE = /battle|tollense|alken|mass[ _]?grave|napoleon|shipwreck|black[ _]?death|pogrom|crusader|hospital|mursa|roopkund|gladiator|sacrific|(?:^|_)army/i;
/** Tags that authors gave to outliers. The letter after "o" is a capital or digit, so "_Oise" does not match. */
const OUTLIER_TAG_RE = /[-_.]o(?:\d|[A-Z]|_|$)/;
/** Words for an outlier, a newcomer, or an average instead of one local person. */
const NOT_LOCAL_RE = /(?<!non)outlier|african|migrant|foreign|profile\)|date_conflict|country_uncertain/i;

/** Named cultures that can share a cemetery without being one population. */
const CULTURES = Object.entries({
  gac: /^(?:globularamphora|gac)$/, corded: /^(?:cordedware|corded|cwc)$/, beaker: /^(?:bellbeaker|beaker)$/,
  unetice: /^(?:proto|staro)?unetice$/, avar: /avar$/, lombard: /^(?:langobards?|lombards?|longobards?)$/,
  sarmatian: /sarmatian$/, hun: /^e?huns?$/, conqueror: /^conqueror$/, slav: /^slav(?:ic)?$/, punic: /^(?:punic|phoenician)$/,
  greek: /^(?:greek|hellenistic|classical)$/, scythian: /^(?:scythian|saka)$/, islamic: /^(?:islamic|muslim|moorish)$/,
  visigoth: /^visigoth(?:ic)?$/, xiongnu: /xiongnu$/, turkic: /^(?:turkic|turk|uyghur)$/, forager: /^(?:mesolithic|hg|whg|ehg|meso)$/,
  jewish: /^jewish$/, khazar: /^khazar$/,
});

export function cultureOf(groupId) {
  const words = groupId.toLowerCase().split(/[_\-\s/]+/);
  return CULTURES.filter(([, re]) => words.some(w => re.test(w))).map(([name]) => name).join('+');
}

const distance = (a, b) => Math.sqrt(a.reduce((t, x, d) => t + (x - b[d]) ** 2, 0));
const lonGap = d => Math.abs(((d + 540) % 360) - 180);
const km = (a, b) => Math.hypot(a.lat - b.lat, lonGap(a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
const years = (a, b) => Math.abs(a.dateMeanCe - b.dateMeanCe);
const meanOf = pins => pins[0].coords.map((_, d) => pins.reduce((t, p) => t + p.coords[d], 0) / pins.length);
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const medianCoords = rows => rows[0].coords.map((_, d) => median(rows.map(r => r.coords[d])));

/**
 * Why a burial may not enter an average, or null. The corpus's own outlier flag compares a person with
 * the region, which would discard whole cemeteries, so flagged people are allowed here and the finished
 * average goes to review when they are the majority.
 */
export function refusal(pin, isPlaced, rules = DEFAULT_RULES) {
  if (pin.n !== 1 || !pin.coords?.length) return 'no-coordinates';
  if (pin.isMinorityDiasporaEnclave || OUTLIER_TAG_RE.test(pin.groupId) || NOT_LOCAL_RE.test(pin.groupId)) return 'outlier-or-enclave';
  if (NOT_RESIDENT_RE.test(`${pin.site} ${pin.groupId}`)) return 'not-resident';
  if (!isPlaced(pin)) return 'site-not-documented';
  const width = pin.cal14cMaxCe - pin.cal14cMinCe;
  return width > rules.dateWidthYears * (pin.epoch === 'prehistoric' ? 2 : 1) ? 'date-too-wide' : null;
}

/** Groups in which every burial lies within the limit of every other, so a chain of sites cannot merge. */
function groupByPlace(pins, limit) {
  const groups = [];
  for (const pin of [...pins].sort((a, b) => a.lat - b.lat || a.lon - b.lon || compare(a.groupId, b.groupId))) {
    let best = null;
    let bestKm = Infinity;
    for (const g of groups) {
      if (Math.abs(g.points[0].lat - pin.lat) > limit / 50) continue;
      const far = Math.max(...g.points.map(p => km(p, pin)));
      if (far <= limit && far < bestKm) {
        best = g;
        bestKm = far;
      }
    }
    if (!best) {
      best = { pins: [], points: [] };
      groups.push(best);
    }
    best.pins.push(pin);
    if (!best.points.some(p => p.lat === pin.lat && p.lon === pin.lon)) best.points.push(pin);
  }
  return groups.map(g => g.pins);
}

/** Split one place by date: place the most people, then use the fewest windows, then the narrowest. */
function groupByDate(pins, span, minPeople) {
  const s = [...pins].sort((a, b) => a.dateMeanCe - b.dateMeanCe || compare(a.groupId, b.groupId));
  const best = [{ people: 0, windows: 0, width: 0, from: -1 }];
  for (let i = 1; i <= s.length; i++) {
    best[i] = { ...best[i - 1], from: -1 };
    for (let j = i - minPeople; j >= 0 && s[i - 1].dateMeanCe - s[j].dateMeanCe <= span; j--) {
      const c = { people: best[j].people + i - j, windows: best[j].windows + 1, width: best[j].width + s[i - 1].dateMeanCe - s[j].dateMeanCe, from: j };
      const b = best[i];
      if (c.people > b.people || (c.people === b.people && (c.windows < b.windows || (c.windows === b.windows && c.width < b.width)))) best[i] = c;
    }
  }
  const out = [];
  for (let i = s.length; i > 0; ) {
    if (best[i].from < 0) i--;
    else {
      out.push(s.slice(best[i].from, i));
      i = best[i].from;
    }
  }
  return out;
}

/** Two named cultures never share an average. Burials without a culture may join only a single one. */
function groupByCulture(pins) {
  const named = Map.groupBy(pins, p => cultureOf(p.groupId));
  return [...named.keys()].filter(Boolean).length > 1 ? [...named.values()] : [pins];
}

/** Average linkage in 25D: stop merging once the two closest groups are further apart than the limit. */
function groupByAncestry(pins, limit) {
  const groups = pins.map(p => [p]);
  const gaps = pins.map(a => pins.map(b => distance(a.coords, b.coords)));
  while (groups.length > 1) {
    let [x, y, least] = [0, 1, Infinity];
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) if (gaps[i][j] < least) [x, y, least] = [i, j, gaps[i][j]];
    }
    if (least > limit) break;
    const [a, b] = [groups[x].length, groups[y].length];
    for (let k = 0; k < groups.length; k++) {
      if (k !== x && k !== y) gaps[x][k] = gaps[k][x] = (a * gaps[x][k] + b * gaps[y][k]) / (a + b);
    }
    groups[x] = groups[x].concat(groups[y]);
    groups.splice(y, 1);
    gaps.splice(y, 1);
    for (const row of gaps) row.splice(y, 1);
  }
  return groups;
}

/**
 * Leave out close relatives of people already kept, so three siblings do not pass for a population.
 * Starting with the least connected people keeps the most of a large pedigree.
 */
export function withoutRelatives(people, areRelated) {
  const links = new Map(people.map(p => [p, people.filter(q => q !== p && areRelated(p, q)).length]));
  const kept = [];
  for (const p of [...people].sort((a, b) => links.get(a) - links.get(b))) {
    if (links.get(p) === 0 || !kept.some(k => areRelated(p, k))) kept.push(p);
  }
  return kept;
}

function withoutStragglers(pins, mads) {
  let kept = pins;
  for (let round = 0; round < 5 && kept.length >= 3; round++) {
    const center = medianCoords(kept);
    const gaps = kept.map(p => distance(p.coords, center));
    const middle = median(gaps);
    // The floor stops a very tight trio from rejecting a normal fourth person.
    const limit = middle + mads * Math.max(1.4826 * median(gaps.map(g => Math.abs(g - middle))), 0.004);
    const next = kept.filter((_, i) => gaps[i] <= limit);
    if (next.length === kept.length) break;
    kept = next;
  }
  return kept;
}

function averageRow(members) {
  const [first] = members;
  const coords = meanOf(members);
  const commonest = [...Map.groupBy(members, p => p.site)].sort((a, b) => b[1].length - a[1].length || compare(a[0], b[0]))[0][0];
  return {
    origin: 'pins', epoch: first.epoch, worldScope: first.worldScope, country: first.country, site: commonest,
    lat: median(members.map(p => p.lat)), lon: median(members.map(p => p.lon)), n: members.length,
    dateMeanCe: Math.round(median(members.map(p => p.dateMeanCe))),
    cal14cMinCe: Math.min(...members.map(p => p.cal14cMinCe)), cal14cMaxCe: Math.max(...members.map(p => p.cal14cMaxCe)),
    dois: [...new Set(members.map(p => p.primaryDoi))].sort(), coords, members,
    spread: Math.sqrt(members.reduce((t, p) => t + distance(p.coords, coords) ** 2, 0) / (members.length - 1)),
    flaggedShare: members.filter(p => p.isOutlier).length / members.length,
    culture: members.map(p => cultureOf(p.groupId)).find(Boolean) ?? '',
  };
}

/**
 * True when an average is far from what its neighbors in the same period show. Such a cemetery can be
 * genuine, but it would color a whole region, so a person has to confirm it first.
 */
export function isUnlikeRegion(average, others, rules = DEFAULT_RULES) {
  const around = others.filter(o => o !== average && o.coords && km(o, average) <= rules.regionKm && years(o, average) <= rules.regionYears);
  if (around.length < rules.regionMinimum) return false;
  const center = medianCoords(around);
  const gaps = around.map(o => distance(o.coords, center));
  const usual = median(gaps);
  return distance(average.coords, center) > usual + rules.regionMads * Math.max(1.4826 * median(gaps.map(g => Math.abs(g - usual))), 0.01);
}

/**
 * Build averages from single burials. `isPlaced(pin)` must be true only for burials whose site is
 * documented, and `areRelated(a, b)` for first and second degree relatives. `neighbors` are the rows
 * already on the map. Refused burials are counted by reason.
 */
export function buildSiteAverages(rows, { isPlaced = () => true, areRelated = () => false, neighbors = [], rules = {} } = {}) {
  const r = { ...DEFAULT_RULES, ...rules };
  const refused = {};
  const count = (reason, people) => {
    if (people > 0) refused[reason] = (refused[reason] ?? 0) + people;
  };
  const eligible = rows.filter(p => {
    if (p.n !== 1 || p.epoch === 'modern') return false;
    const reason = refusal(p, isPlaced, r);
    if (reason) count(reason, 1);
    return !reason;
  });
  const averages = [];
  for (const epoch of EPOCHS) {
    for (const group of Map.groupBy(eligible.filter(p => p.epoch === epoch), p => p.worldScope).values()) {
      for (const place of groupByPlace(group, r.placeKm)) {
        const people = withoutRelatives(place, areRelated);
        count('relative', place.length - people.length);
        const windows = groupByDate(people, r.spanYears, r.minPeople);
        count('too-few-people', people.length - windows.reduce((t, w) => t + w.length, 0));
        for (const part of windows.flatMap(groupByCulture).flatMap(g => groupByAncestry(g, r.splitDistance))) {
          const members = withoutStragglers(part, r.trimMads);
          count('straggler', part.length - members.length);
          if (members.length < r.minPeople) {
            count('too-few-people', members.length);
            continue;
          }
          const average = averageRow(members);
          if (average.spread > r.maxSpread) count('too-spread-out', members.length);
          else averages.push(average);
        }
      }
    }
  }
  const all = [...neighbors, ...averages];
  for (const a of averages) {
    a.reviewReason = isUnlikeRegion(a, all, r) ? 'unlike-region' : a.flaggedShare >= 0.5 ? 'mostly-flagged' : null;
    a.status = a.reviewReason ? 'review' : 'map';
  }
  return { averages, refused, eligible: eligible.length };
}

/**
 * Keep a published average from the previous map when nothing else covers its place and period.
 * `peopleAt(row)` lists the known people behind it. Fewer than three unrelated ones cannot stand for a
 * population, and an average whose people are unknown waits for review.
 */
export function carryOver(published, mapRows, { peopleAt, areRelated = () => false, rules = {} }) {
  const r = { ...DEFAULT_RULES, ...rules };
  const cultureOfRow = m => m.culture ?? cultureOf(m.groupId ?? '');
  const covers = (m, row) => m.epoch === row.epoch && m.worldScope === row.worldScope && km(m, row) <= r.coverKm && years(m, row) <= r.coverYears &&
    (!cultureOfRow(m) || !cultureOfRow(row) || cultureOfRow(m) === cultureOfRow(row));
  const kept = [];
  const covered = [];
  const refused = [];
  for (const row of published) {
    const cover = mapRows.find(m => covers(m, row));
    if (cover) {
      covered.push({ row, cover });
      continue;
    }
    const people = peopleAt(row);
    if (people.length >= r.minPeople && withoutRelatives(people, areRelated).length < r.minPeople) {
      refused.push({ row, reason: 'mostly-relatives' });
      continue;
    }
    const reviewReason = people.length < r.minPeople ? 'people-unknown' : isUnlikeRegion(row, [...mapRows, ...published], r) ? 'unlike-region' : null;
    kept.push({ ...row, origin: 'carried-over', relativesChecked: people.length >= r.minPeople, status: reviewReason ? 'review' : 'map', reviewReason });
  }
  return { kept, covered, refused };
}
