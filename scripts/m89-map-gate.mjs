/** Release checks for the map averages: every one must follow from burials the corpus ships. */

/** Corpus and layer both store coordinates to four decimals, so an honest mean can differ by this much. */
const ROUNDING = 0.00011;

const FIELDS = ['epoch', 'worldScope', 'country', 'site', 'lat', 'lon', 'dateMeanCe', 'cal14cMinCe', 'cal14cMaxCe', 'dois', 'members', 'coords'];
const asStored = v => JSON.stringify(typeof v === 'number' ? Number(v.toFixed(4)) + 0 : Array.isArray(v) ? v.map(x => (typeof x === 'number' ? Math.round(x * 10_000) + 0 : x)) : v);

/** Every field in which the shipped layer differs from averages that were just rebuilt from the corpus, in the same order. */
export function staleAverages(layer, rebuilt) {
  if (layer.length !== rebuilt.length) return [`${layer.length} averages shipped, but the corpus gives ${rebuilt.length}`];
  return layer.flatMap((a, i) => FIELDS.filter(f => asStored(a[f]) !== asStored(rebuilt[i][f])).map(f => `${a.site} (${a.dateMeanCe}): ${f} does not follow from the corpus`));
}

/** Why the layer cannot ship, one sentence per problem. `rows` are the ancient rows of the corpus. */
export function mapAverageProblems(layer, rows) {
  const problems = [];
  const byLabel = Map.groupBy(rows, p => p.groupId);
  const used = new Map();
  for (const a of layer) {
    const name = `${a.site} (${a.dateMeanCe})`;
    if (a.members.length !== a.n || a.n < 3) problems.push(`${name}: ${a.members.length} burials listed for n = ${a.n}`);
    const members = a.members.map(label => byLabel.get(label)?.find(p => p.n === 1 && p.coords && p.epoch === a.epoch));
    if (members.includes(undefined)) {
      problems.push(`${name}: ${a.members[members.indexOf(undefined)]} is not a calibrated burial of the corpus`);
      continue;
    }
    for (const label of a.members) {
      if (used.has(label)) problems.push(`${label} is in two averages: ${used.get(label)} and ${name}`);
      used.set(label, name);
    }
    const isMean = a.coords.every((c, d) => Math.abs(c - members.reduce((t, p) => t + p.coords[d], 0) / members.length) <= ROUNDING);
    if (!isMean) problems.push(`${name}: coordinates are not the mean of its burials`);
  }
  return problems;
}
