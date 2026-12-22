/**
 * Pure zero-import leaf module for PhyloTree Build 17 maternal macro-clade and subclade normalization.
 * Shared by `src/mtdna.ts` and the strictly G25-free `./phylotree-auditor` subpath (`H19-B-01`).
 */

/** Canonical macro-clade union covering PhyloTree Build 17 maternal roots across all 7 world regions. */
export const MTDNA_MACRO_CLADES = [
  'H',
  'HV',
  'V',
  'U',
  'K',
  'J',
  'T',
  'I',
  'W',
  'X',
  'N',
  'R',
  'L0',
  'L1',
  'L2',
  'L3',
  'M',
  'D',
  'C',
  'G',
  'Z',
  'A',
  'B',
  'F',
  'E',
  'P',
  'Q',
  'O',
  'S',
  'Other',
] as const;

export type MtDnaMacroClade = (typeof MTDNA_MACRO_CLADES)[number];

/** Canonical 74-entry PhyloTree Build 17 subclade -> macro-clade lookup table. */
export const MTDNA_SUBCLADE_TO_MACRO: ReadonlyMap<string, MtDnaMacroClade> = new Map<string, MtDnaMacroClade>([
  ['H1', 'H'], ['H2', 'H'], ['H3', 'H'], ['H5', 'H'], ['H6', 'H'], ['H7', 'H'], ['H-Other', 'H'],
  ['HV', 'HV'], ['HV0', 'HV'], ['V', 'V'],
  ['U5a', 'U'], ['U5b', 'U'], ['U4', 'U'], ['U2e', 'U'], ['U2-SAS', 'U'], ['U3', 'U'], ['U6', 'U'], ['U7', 'U'], ['U8', 'U'],
  ['K1a', 'K'], ['K1b', 'K'], ['K1c', 'K'], ['K2', 'K'],
  ['J1c', 'J'], ['J1b', 'J'], ['J2', 'J'],
  ['T1a', 'T'], ['T2b', 'T'], ['T2c', 'T'], ['T2-Other', 'T'],
  ['I', 'I'], ['W', 'W'], ['X2', 'X'], ['X2a', 'X'],
  ['N1a', 'N'], ['N9-Y', 'N'], ['N-Other', 'N'],
  ['R0a', 'R'], ['R-SAS', 'R'], ['R-Other', 'R'],
  ['L0d-k', 'L0'], ['L0a-f', 'L0'], ['L1b', 'L1'], ['L1c', 'L1'], ['L2a', 'L2'], ['L2-Other', 'L2'],
  ['L3e', 'L3'], ['L3-Other', 'L3'], ['L4-L6', 'Other'],
  ['M2-M6', 'M'], ['M1', 'M'], ['M7', 'M'], ['M8-M9', 'M'], ['M-Other', 'M'],
  ['D1', 'D'], ['D4', 'D'], ['D4h3a', 'D'], ['D5', 'D'],
  ['C1', 'C'], ['C4-C5', 'C'], ['G2', 'G'], ['Z', 'Z'],
  ['A2', 'A'], ['A-EAS', 'A'], ['B2', 'B'], ['B4', 'B'], ['B5', 'B'],
  ['F1', 'F'], ['E1', 'E'], ['P', 'P'], ['Q', 'Q'], ['O', 'O'], ['S', 'S'], ['Other', 'Other'],
]);

const VALID_PHYLOTREE_TOKEN_RE = /^(?:HV|JT|[A-Z])(?:\d+[a-z0-9]*)?$/i;

const MACRO_BASAL_SUBCLADE_MAP: Readonly<Partial<Record<MtDnaMacroClade, string>>> = {
  H: 'H-Other',
  HV: 'HV',
  T: 'T2-Other',
  N: 'N-Other',
  R: 'R-Other',
  M: 'M-Other',
  L2: 'L2-Other',
  L3: 'L3-Other',
};

function normalizeSingleTokenToSubclade(rawTok: string): string | null {
  let t = rawTok.trim();
  if (!t || t === '..' || /^n\/?a$/i.test(t) || t === '-' || t.includes('?')) return null;
  if (t.includes("'")) return null;
  if (MTDNA_SUBCLADE_TO_MACRO.has(t)) return t;
  if (/^(?:r?CRS)$/i.test(t)) return 'H2';
  if (/^pre[- ]?hv/i.test(t)) return 'HV';
  if (/^pre[- ]?v(?:$|\d|\W)/i.test(t)) return 'HV0';
  if (/^pre[- ]?jt/i.test(t)) return 'Other';
  t = t.replace(/(?:[+(@*!]|_\d).*$/, '').trim();
  if (!t || !VALID_PHYLOTREE_TOKEN_RE.test(t)) return null;
  if (/^hv/i.test(t)) t = 'HV' + t.slice(2);
  else if (/^jt/i.test(t)) t = 'JT' + t.slice(2);
  else t = t[0].toUpperCase() + t.slice(1);

  if (/^JT/i.test(t)) return 'Other';
  if (/^HV0(?!\d)/i.test(t)) return 'HV0';
  if (/^HV/i.test(t)) return 'HV';
  if (/^V(?:\d|$)/i.test(t)) return 'V';
  if (/^H1(?!\d)/i.test(t)) return 'H1';
  if (/^H2(?!\d)/i.test(t)) return 'H2';
  if (/^H3(?!\d)/i.test(t)) return 'H3';
  if (/^H5(?!\d)/i.test(t)) return 'H5';
  if (/^H6(?!\d)/i.test(t)) return 'H6';
  if (/^H7(?!\d)/i.test(t)) return 'H7';
  if (/^H(?:\d|$)/i.test(t)) return 'H-Other';

  if (/^U5a/i.test(t)) return 'U5a';
  if (/^U5b/i.test(t)) return 'U5b';
  if (/^U5(?!\d)/i.test(t)) return 'U5a';
  if (/^U4(?!\d)/i.test(t)) return 'U4';
  if (/^U2e/i.test(t)) return 'U2e';
  if (/^U2[abc]/i.test(t)) return 'U2-SAS';
  if (/^U2(?!\d)/i.test(t)) return 'U2e';
  if (/^U3(?!\d)/i.test(t)) return 'U3';
  if (/^U6(?!\d)/i.test(t)) return 'U6';
  if (/^U7(?!\d)/i.test(t)) return 'U7';
  if (/^U8b1b/i.test(t)) return 'K1a';
  if (/^U(?:\d|$)/i.test(t)) return 'U8';

  if (/^K1a/i.test(t)) return 'K1a';
  if (/^K1b/i.test(t)) return 'K1b';
  if (/^K1c/i.test(t)) return 'K1c';
  if (/^K2(?!\d)/i.test(t)) return 'K2';
  if (/^K(?:\d|$)/i.test(t)) return 'K1a';

  if (/^J1c/i.test(t)) return 'J1c';
  if (/^J1b/i.test(t)) return 'J1b';
  if (/^J2(?!\d)/i.test(t)) return 'J2';
  if (/^J(?:\d|$)/i.test(t)) return 'J1c';

  if (/^T1(?!\d)/i.test(t)) return 'T1a';
  if (/^T2b/i.test(t)) return 'T2b';
  if (/^T2c/i.test(t)) return 'T2c';
  if (/^T(?:\d|$)/i.test(t)) return 'T2-Other';

  if (/^I(?:\d|$)/i.test(t)) return 'I';
  if (/^W(?:\d|$)/i.test(t)) return 'W';
  if (/^X2a/i.test(t)) return 'X2a';
  if (/^X(?:\d|$)/i.test(t)) return 'X2';

  if (/^N9(?!\d)|^Y(?:\d|$)/i.test(t)) return 'N9-Y';
  if (/^N1(?:[ab]|(?!\d))/i.test(t)) return 'N1a';
  if (/^N(?:\d|$)/i.test(t)) return 'N-Other';

  if (/^R0(?!\d)/i.test(t)) return 'R0a';
  if (/^R(?:[5678]|3[012])(?!\d)/i.test(t)) return 'R-SAS';
  if (/^R(?:\d|$)/i.test(t)) return 'R-Other';

  if (/^L0[dk]/i.test(t)) return 'L0d-k';
  if (/^L0(?!\d)/i.test(t)) return 'L0a-f';
  if (/^L1b/i.test(t)) return 'L1b';
  if (/^L1c/i.test(t)) return 'L1c';
  if (/^L1(?!\d)/i.test(t)) return 'L1b';
  if (/^L2a/i.test(t)) return 'L2a';
  if (/^L2(?!\d)/i.test(t)) return 'L2-Other';
  if (/^L3e/i.test(t)) return 'L3e';
  if (/^L3(?!\d)/i.test(t)) return 'L3-Other';
  if (/^L[456](?!\d)/i.test(t)) return 'L4-L6';
  if (/^L(?:\d|$)/i.test(t)) return 'Other';

  if (/^M1(?!\d)/i.test(t)) return 'M1';
  if (/^M7(?!\d)/i.test(t)) return 'M7';
  if (/^M[89](?!\d)/i.test(t)) return 'M8-M9';
  if (/^M(?:[23456]|18|3[0-9]|4[019]|5[02378]|65)(?!\d)/i.test(t)) return 'M2-M6';
  if (/^M(?:\d|$)/i.test(t)) return 'M-Other';

  if (/^D1(?!\d)/i.test(t)) return 'D1';
  if (/^D4h3a/i.test(t)) return 'D4h3a';
  if (/^D5(?!\d)/i.test(t)) return 'D5';
  if (/^D(?:\d|$)/i.test(t)) return 'D4';

  if (/^C1(?!\d)/i.test(t)) return 'C1';
  if (/^C(?:\d|$)/i.test(t)) return 'C4-C5';

  if (/^G(?:\d|$)/i.test(t)) return 'G2';
  if (/^Z(?:\d|$)/i.test(t)) return 'Z';

  if (/^A2(?!\d)/i.test(t)) return 'A2';
  if (/^A(?:\d|$)/i.test(t)) return 'A-EAS';

  if (/^B2(?!\d)/i.test(t)) return 'B2';
  if (/^B5(?!\d)/i.test(t)) return 'B5';
  if (/^B(?:\d|$)/i.test(t)) return 'B4';

  if (/^F(?:\d|$)/i.test(t)) return 'F1';
  if (/^E(?:\d|$)/i.test(t)) return 'E1';
  if (/^P(?:\d|$)/i.test(t)) return 'P';
  if (/^Q(?:\d|$)/i.test(t)) return 'Q';
  if (/^O(?:\d|$)/i.test(t)) return 'O';
  if (/^S(?:\d|$)/i.test(t)) return 'S';

  return null;
}

function parseRawMtDnaTokens(rawCall: string): readonly string[] | null {
  if (!rawCall || typeof rawCall !== 'string') return null;
  const trimmed = rawCall.trim();
  if (!trimmed || trimmed === '..' || /^n\/?a\b/i.test(trimmed) || trimmed.includes('?')) return null;
  const cleaned = trimmed.replace(/\s+\(\d+[^)]*\)/g, '').replace(/\s+or\s+/gi, '/');
  const tokens = cleaned
    .split(/[;/,]+/)
    .map(s => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const resolved: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const words = tokens[i].split(/\s+/);
    if (words.length > 1 && !words[1].startsWith('(')) return null;
    const sub = normalizeSingleTokenToSubclade(words[0]);
    if (!sub) return null;
    resolved.push(sub);
  }
  return resolved;
}

/**
 * Normalize a raw PhyloTree / AADR mtDNA call string into its canonical PhyloTree Build 17
 * deep subclade ID, failing closed to `null` on invalid, union-apostrophe, or conflicting calls.
 */
export function normalizeMtDnaSubclade(rawCall: string): string | null {
  const resolved = parseRawMtDnaTokens(rawCall);
  if (!resolved || resolved.length === 0) return null;
  const firstMacro = MTDNA_SUBCLADE_TO_MACRO.get(resolved[0]);
  if (!firstMacro) return null;
  let allSameSub = true;
  for (let i = 1; i < resolved.length; i++) {
    if (MTDNA_SUBCLADE_TO_MACRO.get(resolved[i]) !== firstMacro) return null;
    if (resolved[i] !== resolved[0]) allSameSub = false;
  }
  if (allSameSub) return resolved[0];
  return MACRO_BASAL_SUBCLADE_MAP[firstMacro] ?? null;
}

/**
 * Normalize any raw mtDNA haplogroup call string into one of the 30 canonical macro-clades,
 * or `null` when missing, uncertain, union-apostrophe, or macro-conflicting.
 */
export function normalizeMtDnaMacroClade(rawCall: string): MtDnaMacroClade | null {
  const resolved = parseRawMtDnaTokens(rawCall);
  if (!resolved || resolved.length === 0) return null;
  const firstMacro = MTDNA_SUBCLADE_TO_MACRO.get(resolved[0]);
  if (!firstMacro) return null;
  for (let i = 1; i < resolved.length; i++) {
    if (MTDNA_SUBCLADE_TO_MACRO.get(resolved[i]) !== firstMacro) return null;
  }
  return firstMacro;
}
