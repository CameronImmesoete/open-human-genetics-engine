/**
 * Find group averages that restate people who also have their own pins. The archives cannot reveal
 * this for studies they do not hold, so it is read from the corpus itself: from the group label and
 * from the coordinates, because the average of the pins reproduces the published average.
 */

/** Largest group whose members are searched for exactly. */
export const MAX_EXACT_POOL = 5;
/** Real matches measure at most 0.0003, and unrelated groups at least 0.0013. */
const EXACT_DISTANCE = 0.0005;
/** Distance between two averages, relative to what two separate samples of one population would show. */
const RESTATED_RATIO = 0.6;
const LABEL_YEARS = 400;
/** An exact match is proof by itself, so a poorly dated average may still be compared with its own group. */
const EXACT_YEARS = 1000;
const NEARBY_DEG = 0.15;
const KEY_SIZE = 0.006;
const KEY_DIMS = 6;
const TABLE_MASK = (1 << 17) - 1;
const MAX_COMBINATIONS = 40_000;

const lonGap = d => Math.abs(((d + 540) % 360) - 180);
const years = (a, b) => Math.abs(a.dateMeanCe - b.dateMeanCe);
const isPlaced = r => Boolean(r.coords?.length);

/** "_o" and "_oSteppe" mark people the authors left out of the main group. */
const OUTLIER_TAG_RE = /^o(?:\d*$|[A-Z])/;
/** A sample name starts in lowercase or with a digit, while a capital starts a named subgroup. */
const startsSample = part => /^[a-z0-9]/.test(part) && !OUTLIER_TAG_RE.test(part);

/** Group name without pool sizes, date bins, strata, or library suffixes. */
export function groupStem(groupId) {
  return String(groupId)
    .replace(/_?\(n=\d+\)/g, '')
    .replace(/_SiteMean(?:_[A-Za-z0-9]+)?(?=_|$)/i, '')
    .replace(/_p\d{1,5}B?CE(?=_|$)/g, '')
    .replace(/\.(?:AG|SG|DG|TW|HO)(?=_|$)/gi, '')
    .replace(/_(?:s\d{1,2}|w5)$/i, '');
}

function countCombinations(m, k) {
  let total = 1;
  for (let i = 0; i < k; i++) total = (total * (m - i)) / (i + 1);
  return total;
}

/** Every set of `size` pins, with the sums that the grid lookup needs. */
function combinations(pins, size) {
  const count = Math.round(countCombinations(pins.length, size));
  const members = new Uint16Array(count * size);
  const sums = new Float64Array(count * KEY_DIMS);
  const pick = Array.from({ length: size }, (_, i) => i);
  for (let c = 0; c < count; c++) {
    for (let i = 0; i < size; i++) {
      members[c * size + i] = pick[i];
      for (let d = 0; d < KEY_DIMS; d++) sums[c * KEY_DIMS + d] += pins[pick[i]].coords[d];
    }
    let i = size - 1;
    while (i >= 0 && pick[i] === pins.length - size + i) i--;
    if (i < 0) break;
    pick[i]++;
    for (let j = i + 1; j < size; j++) pick[j] = pick[j - 1] + 1;
  }
  return { count, sums, members: c => members.subarray(c * size, (c + 1) * size) };
}

/** The pins whose average equals the pool's coordinates, or null. Both halves of the sum are matched through a grid. */
export function exactMembers(pool, candidates) {
  const n = pool.n;
  const half = n >> 1;
  let pins = candidates;
  while (pins.length > n && countCombinations(pins.length, n - half) > MAX_COMBINATIONS) {
    pins = pins.slice(0, Math.floor(pins.length * 0.9));
  }
  if (pins.length < n) return null;
  const cell = x => Math.floor(x / KEY_SIZE);
  const mix = (hash, value) => Math.imul(hash ^ value, 0x9e3779b1) ^ (hash >>> 15);
  const small = combinations(pins, half);
  const first = new Int32Array(TABLE_MASK + 1).fill(-1);
  const next = new Int32Array(small.count).fill(-1);
  for (let c = 0; c < small.count; c++) {
    let hash = 0;
    for (let d = 0; d < KEY_DIMS; d++) hash = mix(hash, cell(small.sums[c * KEY_DIMS + d]));
    next[c] = first[hash & TABLE_MASK];
    first[hash & TABLE_MASK] = c;
  }
  const limit = EXACT_DISTANCE ** 2;
  const slack = EXACT_DISTANCE * n;
  const large = combinations(pins, n - half);
  const rest = new Float64Array(KEY_DIMS);
  const least = new Float64Array(KEY_DIMS).fill(Infinity);
  const most = new Float64Array(KEY_DIMS).fill(-Infinity);
  for (let i = 0; i < small.sums.length; i++) {
    least[i % KEY_DIMS] = Math.min(least[i % KEY_DIMS], small.sums[i] - slack);
    most[i % KEY_DIMS] = Math.max(most[i % KEY_DIMS], small.sums[i] + slack);
  }
  const fits = c => {
    for (let d = 0; d < KEY_DIMS; d++) if (Math.abs(small.sums[c * KEY_DIMS + d] - rest[d]) > slack) return false;
    return true;
  };
  const averagesToPool = members => {
    let error = 0;
    for (let d = 0; d < pool.coords.length && error < limit; d++) {
      let sum = 0;
      for (const m of members) sum += pins[m].coords[d];
      error += (sum / n - pool.coords[d]) ** 2;
    }
    return error < limit;
  };
  // Visit every grid cell the missing half could fall in, given the rounding slack.
  const search = (g, d, hash) => {
    if (d < KEY_DIMS) {
      const last = cell(rest[d] + slack);
      for (let i = cell(rest[d] - slack); i <= last; i++) {
        const found = search(g, d + 1, mix(hash, i));
        if (found) return found;
      }
      return null;
    }
    for (let c = first[hash & TABLE_MASK]; c >= 0; c = next[c]) {
      if (!fits(c)) continue;
      const members = [...large.members(g), ...small.members(c)];
      if (new Set(members).size === n && averagesToPool(members)) return members.map(m => pins[m]);
    }
    return null;
  };
  for (let g = 0; g < large.count; g++) {
    let isInReach = true;
    for (let d = 0; d < KEY_DIMS && isInReach; d++) {
      rest[d] = pool.coords[d] * n - large.sums[g * KEY_DIMS + d];
      isInReach = rest[d] >= least[d] && rest[d] <= most[d];
    }
    if (!isInReach) continue;
    const found = search(g, 0, 0);
    if (found) return found;
  }
  return null;
}

/** Pins already ruled out for a pool. Later passes only remove pins, so the search need not repeat. */
const ruledOut = new WeakMap();

function findExact(pool, candidates) {
  if (candidates.length < pool.n) return null;
  const known = ruledOut.get(pool);
  if (known && candidates.every(p => known.has(p))) return null;
  const members = exactMembers(pool, candidates);
  if (!members) ruledOut.set(pool, new Set(candidates));
  return members;
}

/** True when the average of the pins sits closer to the pool than a separate sample would. */
function sameAverage(pool, pins, ratio = RESTATED_RATIO, limit = Infinity) {
  const placed = pins.filter(isPlaced);
  if (!isPlaced(pool) || placed.length < 3) return false;
  const mean = pool.coords.map((_, d) => placed.reduce((t, p) => t + p.coords[d], 0) / placed.length);
  const gap = v => v.reduce((t, x, d) => t + (x - mean[d]) ** 2, 0);
  const spread = placed.reduce((t, p) => t + gap(p.coords), 0) / (placed.length - 1);
  return gap(pool.coords) < Math.min(limit ** 2, ratio ** 2 * spread * (1 / pool.n + 1 / placed.length));
}

/** Records of one country under one name, however the source wrote it. */
const countryKey = r => String(r.country).replace(/^Russia.*/, 'Russia').replace(/^East Kazakhstan$/, 'Kazakhstan').replace(/^.*Austria.*$/, 'Austria').replace(/^.*Slovakia.*$/, 'Slovakia');
/** Whole cemeteries are compared at this distance. Unrelated averages of ten people or more never came so close. */
const SAME_GROUP_DISTANCE = 0.003;
const SAME_GROUP_RATIO = 0.3;
/** Only one of 8,994 named people lies this close to the average of the others within 25 km and 500 years. */
const CENTER_DISTANCE = 0.012;
const CENTER_KM = 25;
const COMMON_WORD_RE = /^(?:early|late|middle|high|medieval|modern|roman|empire|period|culture|north|south|east|west|central|euro|ancient|mixed|europe|northern|southern|eastern|western|profile|bronze|iron|sitemean|antiquity|neolithic|mesolithic|eneolithic|chalcolithic)$/;
const labelWords = r => r.groupId.replace(/\([^()]*\)/g, '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[_\s\-.]+/)
  .filter(w => w.length >= 5 && !/\d/.test(w) && !COMMON_WORD_RE.test(w) && !r.country.toLowerCase().includes(w));
const kmApart = (a, b) => Math.hypot(a.lat - b.lat, lonGap(a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

/** Known people of a record's cemetery, or of the place or culture its label names, when the record sits at their average. */
function cemeteryAround(row, known) {
  const span = row.cal14cMaxCe - row.cal14cMinCe;
  const words = labelWords(row);
  const near = known.filter(k => kmApart(k.pin, row) <= CENTER_KM && years(k.pin, row) <= Math.max(500, span));
  const named = known.filter(k => words.some(w => k.text.includes(w)) && kmApart(k.pin, row) <= 800 && years(k.pin, row) <= Math.max(800, span));
  for (const group of [near, named]) {
    if (group.length < 3) continue;
    const gap = row.coords.reduce((t, x, d) => t + (x - group.reduce((s, k) => s + k.pin.coords[d], 0) / group.length) ** 2, 0);
    if (gap < CENTER_DISTANCE ** 2) return group.map(k => k.pin);
  }
  return null;
}
/** An average may leave out one or two people of its cemetery. Of 768 averages, only true repeats came this close. */
const LEFT_OUT = 2;
const LEFT_OUT_DISTANCE = 0.004;
const LEFT_OUT_YEARS = 800;
const MAX_LEFT_OUT_POOL = 40;

/** The people of one group whose average, without at most two of them, equals a larger average. */
function membersButFew(row, groups) {
  const limit = LEFT_OUT_DISTANCE ** 2;
  for (const group of groups) {
    const pins = group.filter(p => years(p, row) <= LEFT_OUT_YEARS);
    const extra = pins.length - row.n;
    if (extra < 0 || extra > LEFT_OUT) continue;
    const sum = row.coords.map((_, d) => pins.reduce((t, p) => t + p.coords[d], 0));
    const fits = left => sum.reduce((t, s, d) => t + ((s - left.reduce((u, p) => u + p.coords[d], 0)) / row.n - row.coords[d]) ** 2, 0) < limit;
    const choices = extra === 0 ? [[]] : extra === 1 ? pins.map(p => [p]) : pins.flatMap((p, i) => pins.slice(i + 1).map(q => [p, q]));
    const left = choices.find(fits);
    if (left) return pins.filter(p => !left.includes(p));
  }
  return null;
}
const coordinateGap = (a, b) => a.coords.reduce((t, x, d) => t + (x - b.coords[d]) ** 2, 0);

/**
 * Averages that equal the mean of single pins anywhere in the same country. A published average can
 * carry another site name or a rough position, so the search ignores both and relies on the
 * coordinates alone. A record of one person that equals the mean of two or three others, or that sits at
 * the average of its cemetery, is an average too, unless an archive names that person. A larger average is compared with
 * all pins of one site, and with the pins of one site or group without one or two of them. This search is slow, so it runs once per build.
 */
export function findRestatedAverages(rows, isKnown = () => false) {
  const placed = rows.filter(isPlaced);
  const singles = placed.filter(r => r.n === 1);
  const pins = Map.groupBy(singles, countryKey);
  const found = [];
  const sites = Map.groupBy(singles, p => `${countryKey(p)}|${p.lat}|${p.lon}`);
  const known = singles.filter(isKnown).map(pin => ({ pin, text: `${pin.groupId} ${pin.site}`.toLowerCase() }));
  const bySize = [...sites.values()].filter(g => g.length > MAX_EXACT_POOL * 0.8);
  const places = Map.groupBy(singles, p => `${countryKey(p)}|${p.lat.toFixed(1)}|${p.lon.toFixed(1)}`);
  const labels = Map.groupBy(singles, p => `${countryKey(p)}|${groupStem(p.groupId.replace(/_[^_]*$/, ''))}`);
  const groupsByCountry = Map.groupBy([...labels.values(), ...places.values()], g => countryKey(g[0]));
  for (const r of placed) {
    if (r.n > MAX_EXACT_POOL) {
      const label = `${groupStem(r.groupId)}_`;
      const groups = () => [(pins.get(countryKey(r)) ?? []).filter(p => p.groupId.startsWith(label)), ...(groupsByCountry.get(countryKey(r)) ?? [])];
      const members = bySize.find(g => countryKey(g[0]) === countryKey(r) && Math.abs(g.length - r.n) <= r.n * 0.2 && sameAverage(r, g, SAME_GROUP_RATIO, SAME_GROUP_DISTANCE)) ??
        (r.n <= MAX_LEFT_OUT_POOL ? membersButFew(r, groups()) : null);
      if (members) found.push({ row: r, members });
      continue;
    }
    if (r.n === 1 && isKnown(r)) continue;
    const cemetery = r.n === 1 ? cemeteryAround(r, known) : null;
    if (cemetery) {
      found.push({ row: r, members: cemetery });
      continue;
    }
    if (r.n === 1 && r.cal14cMaxCe - r.cal14cMinCe < LABEL_YEARS) continue;
    const near = (pins.get(countryKey(r)) ?? []).filter(p => p !== r).map(p => [coordinateGap(r, p), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    for (const n of r.n === 1 ? [2, 3] : [r.n]) {
      const members = near.length < n ? null : exactMembers({ ...r, n }, near);
      if (!members) continue;
      found.push({ row: r, members });
      break;
    }
  }
  return found;
}

/**
 * Index the pins once, then ask about one pool at a time. `members` are pins the pool restates for
 * certain. `sharedLabel` are pins of the same group that it probably includes.
 */
export function poolOverlapFinder(pins) {
  const byStem = new Map();
  const byCell = new Map();
  const put = (map, key, pin) => {
    const list = map.get(key);
    if (list) list.push(pin);
    else map.set(key, [pin]);
  };
  for (const pin of pins) {
    const parts = groupStem(pin.groupId).split('_');
    for (let i = 2; i <= parts.length; i++) {
      if (i === parts.length || startsSample(parts[i])) put(byStem, `${pin.country}|${parts.slice(0, i).join('_')}`, pin);
    }
    put(byCell, `${Math.floor(pin.lat)},${Math.floor(pin.lon)}`, pin);
  }
  const nearby = pool => {
    const out = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const p of byCell.get(`${Math.floor(pool.lat) + i},${Math.floor(pool.lon) + j}`) ?? []) {
          if (Math.hypot(p.lat - pool.lat, lonGap(p.lon - pool.lon)) <= NEARBY_DEG && years(p, pool) <= LABEL_YEARS) out.push(p);
        }
      }
    }
    return out;
  };
  return (pool, isLive = () => true) => {
    const group = (byStem.get(`${pool.country}|${groupStem(pool.groupId)}`) ?? []).filter(isLive);
    const labelled = group.filter(p => years(p, pool) <= LABEL_YEARS);
    if (pool.n > MAX_EXACT_POOL) return { members: sameAverage(pool, labelled) ? labelled : [], sharedLabel: labelled };
    const candidates = isPlaced(pool) ? [...new Set([...group.filter(p => years(p, pool) <= EXACT_YEARS), ...nearby(pool)])].filter(p => isPlaced(p) && isLive(p)) : [];
    const members = findExact(pool, candidates);
    if (members) return { members, sharedLabel: labelled };
    // Enough pins of this group exist to form the pool and none of them do, so it holds other people.
    const separate = isPlaced(pool) && labelled.filter(isPlaced).length >= pool.n;
    return { members: [], sharedLabel: separate ? [] : labelled };
  };
}
