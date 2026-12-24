/** Release checks for the map averages: every one must follow from burials the corpus ships. */

import { readFileSync } from 'node:fs';

/** Corpus and layer both store coordinates to four decimals, so an honest mean can differ by this much. */
const ROUNDING = 0.00011;

/** Burial labels by layer row. */
export function readAudit(file) {
  return new Map(readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [row, ...labels] = line.split('\t');
    return [Number(row), labels];
  }));
}

/** Why the layer cannot ship, one sentence per problem. */
export function mapAverageProblems(layer, audit, pins) {
  const problems = [];
  const byLabel = Map.groupBy(pins, p => p.groupId);
  const used = new Map();
  for (const [i, a] of layer.entries()) {
    const name = `${a.site} (${a.dateMeanCe})`;
    if (a.origin !== 'pins') {
      if (audit.has(i) || !a.label) problems.push(`${name}: a published average needs a label and no burial list`);
      continue;
    }
    const labels = audit.get(i) ?? [];
    if (labels.length !== a.n || a.n < 3) problems.push(`${name}: ${labels.length} burials listed for n = ${a.n}`);
    const members = labels.map(label => byLabel.get(label)?.find(p => p.coords && p.epoch === a.epoch));
    if (members.includes(undefined)) {
      problems.push(`${name}: ${labels[members.indexOf(undefined)]} is not a calibrated burial of the corpus`);
      continue;
    }
    for (const label of labels) {
      if (used.has(label)) problems.push(`${label} is in two averages: ${used.get(label)} and ${name}`);
      used.set(label, name);
    }
    const isMean = a.coords.every((c, d) => Math.abs(c - members.reduce((t, p) => t + p.coords[d], 0) / members.length) <= ROUNDING);
    if (!isMean) problems.push(`${name}: coordinates are not the mean of its burials`);
  }
  return problems;
}
