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
    for (let d = 0; d < KEY_DIMS; d++) rest[d] = pool.coords[d] * n - large.sums[g * KEY_DIMS + d];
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
function sameAverage(pool, pins) {
  const placed = pins.filter(isPlaced);
  if (!isPlaced(pool) || placed.length < 3) return false;
  const mean = pool.coords.map((_, d) => placed.reduce((t, p) => t + p.coords[d], 0) / placed.length);
  const gap = v => v.reduce((t, x, d) => t + (x - mean[d]) ** 2, 0);
  const spread = placed.reduce((t, p) => t + gap(p.coords), 0) / (placed.length - 1);
  return gap(pool.coords) < RESTATED_RATIO ** 2 * spread * (1 / pool.n + 1 / placed.length);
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
