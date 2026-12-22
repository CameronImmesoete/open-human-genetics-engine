import {
  G25_DIMENSIONS,
  type G25Vector,
  type GedmatchCalculatorId,
  type GedmatchG25SimulationResult,
  type GedmatchParseOutcome,
  type GedmatchParseResult,
  type ModernPopulation,
} from './types.js';
import { MODERN_POPULATIONS } from './datasets.js';
import { averageVectors, formatG25Line } from './parser.js';

export const ADMIXTURE_PARSER_MAX_INPUT_BYTES = 262_144 as const;
export const ADMIXTURE_PARSER_MAX_LINES = 4_096 as const;

export const ADMIXTURE_CONVERTER_DISCLAIMER =
  'This workbench runs 100% locally and never connects to third-party heritage admixture services or transmits kit identifiers. Paste a local K13, K15, or K36 component percentage table or delimited CSV line to compute a deterministic simulated 25D coordinate approximation (exploratory educational estimate, not identical to official calibrated 25D coordinates).';

export const GEDMATCH_DISCLAIMER = ADMIXTURE_CONVERTER_DISCLAIMER;

export const EUROGENES_K13_COMPONENTS: readonly string[] = [
  'North_Atlantic',
  'Baltic',
  'West_Med',
  'West_Asian',
  'East_Med',
  'Red_Sea',
  'South_Asian',
  'East_Asian',
  'Siberian',
  'Amerindian',
  'Oceanian',
  'Northeast_African',
  'Sub-Saharan',
];

export const EUROGENES_K15_COMPONENTS: readonly string[] = [
  'North_Sea',
  'Atlantic',
  'Baltic',
  'Eastern_Euro',
  'West_Med',
  'West_Asian',
  'East_Med',
  'Red_Sea',
  'South_Asian',
  'Southeast_Asian',
  'Siberian',
  'Amerindian',
  'Oceanian',
  'Northeast_African',
  'Sub-Saharan',
];

export const EUROGENES_K36_COMPONENTS: readonly string[] = [
  'Amerindian',
  'Arabian',
  'Armenian',
  'Basque',
  'Central_African',
  'Central_Euro',
  'East_African',
  'East_Asian',
  'East_Balkan',
  'East_Central_Asian',
  'East_Central_Euro',
  'East_Med',
  'Eastern_Euro',
  'Fennoscandian',
  'French',
  'Iberian',
  'Indo-Chinese',
  'Italian',
  'Malayan',
  'Near_Eastern',
  'North_African',
  'North_Atlantic',
  'North_Caucasian',
  'North_Sea',
  'Northeast_African',
  'Oceanian',
  'Omotic',
  'Pygmy',
  'Siberian',
  'South_Asian',
  'South_Central_Asian',
  'South_Chinese',
  'Volga-Ural',
  'West_African',
  'West_Caucasian',
  'West_Med',
];

function normalizeCompKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function sanitizeKitNumber(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned.slice(0, 24);
}

const K13_KEY_MAP = new Map(EUROGENES_K13_COMPONENTS.map(c => [normalizeCompKey(c), c]));
const K15_KEY_MAP = new Map(EUROGENES_K15_COMPONENTS.map(c => [normalizeCompKey(c), c]));
const K36_KEY_MAP = new Map(EUROGENES_K36_COMPONENTS.map(c => [normalizeCompKey(c), c]));

export function parseGedmatchAdmixture(rawText: string, kitNumberInput?: string): GedmatchParseOutcome {
  if (typeof rawText !== 'string') return { ok: false, reason: 'empty', detail: 'Paste K13, K15, or K36 output.' };
  if (rawText.length > ADMIXTURE_PARSER_MAX_INPUT_BYTES) return { ok: false, reason: 'input_too_large', detail: 'Input exceeds 256 KiB cap.' };
  const trimmed = rawText.trim();
  if (!trimmed) return { ok: false, reason: 'empty', detail: 'Paste K13, K15, or K36 output.' };
  let detectedKit = sanitizeKitNumber(kitNumberInput);
  const kitMatch = trimmed.match(/kit(?:\s*(?:number|#|no\.?))?\s*[:=]?\s*([A-Za-z]{1,3}\d{4,10})/i);
  if (!detectedKit && kitMatch) detectedKit = sanitizeKitNumber(kitMatch[1]);
  const rawLines = trimmed.split(/\r?\n/);
  if (rawLines.length > ADMIXTURE_PARSER_MAX_LINES) return { ok: false, reason: 'input_too_large', detail: 'Input exceeds 4,096 line cap.' };
  const lines = rawLines.map(l => l.trim()).filter(Boolean);
  const namedValues = new Map<string, number>();
  for (const line of lines) {
    const m = line.match(/^([A-Za-z][A-Za-z0-9 _-]{1,36}?)[\s,:;\t]+([0-9]+(?:[.,][0-9]+)?|-)\s*(?:Pct|%)?$/i);
    if (!m) continue;
    const key = normalizeCompKey(m[1]);
    const val = m[2] === '-' ? 0 : Number(m[2].replace(',', '.'));
    if (Number.isFinite(val) && val >= 0 && val <= 100) {
      namedValues.set(key, val);
    }
  }

  const scoreNamed = (
    compList: readonly string[],
    keyMap: ReadonlyMap<string, string>,
  ): { readonly matched: number; readonly values: readonly number[]; readonly rec: Record<string, number> } => {
    const rec: Record<string, number> = {};
    let matched = 0;
    for (const c of compList) rec[c] = 0;
    for (const [normKey, val] of namedValues.entries()) {
      const canonical = keyMap.get(normKey);
      if (canonical) {
        rec[canonical] = val;
        matched++;
      }
    }
    return { matched, values: compList.map(c => rec[c]), rec };
  };

  if (namedValues.size >= 4) {
    const s36 = scoreNamed(EUROGENES_K36_COMPONENTS, K36_KEY_MAP);
    const s15 = scoreNamed(EUROGENES_K15_COMPONENTS, K15_KEY_MAP);
    const s13 = scoreNamed(EUROGENES_K13_COMPONENTS, K13_KEY_MAP);

    let chosen: { id: GedmatchCalculatorId; list: readonly string[]; res: ReturnType<typeof scoreNamed> } | null = null;
    if (s36.matched >= 8 && s36.matched > s15.matched && s36.matched > s13.matched) {
      chosen = { id: 'eurogenes_k36', list: EUROGENES_K36_COMPONENTS, res: s36 };
    } else if (namedValues.has('northsea') || namedValues.has('easterneuro') || s15.matched > s13.matched) {
      if (s15.matched >= 6) chosen = { id: 'eurogenes_k15', list: EUROGENES_K15_COMPONENTS, res: s15 };
    } else if (s13.matched >= 6) {
      chosen = { id: 'eurogenes_k13', list: EUROGENES_K13_COMPONENTS, res: s13 };
    }

    if (chosen) {
      const rawSum = chosen.res.values.reduce((a, b) => a + b, 0);
      if (rawSum < 50 || rawSum > 106) {
        return {
          ok: false,
          reason: 'invalid_sum',
          detail: `Component percentages summed to ${rawSum.toFixed(2)}% (expected ~100%).`,
        };
      }
      const normVals = chosen.res.values.map(v => (v / rawSum) * 100);
      const normRec: Record<string, number> = {};
      chosen.list.forEach((name, idx) => {
        normRec[name] = Number(normVals[idx].toFixed(2));
      });
      const label = detectedKit ? `Admixture_${detectedKit}_${chosen.id.toUpperCase()}` : `Admixture_${chosen.id.toUpperCase()}`;
      return {
        ok: true,
        calculator: chosen.id,
        kitNumber: detectedKit,
        label,
        rawSum: Number(rawSum.toFixed(2)),
        components: normRec,
        orderedValues: normVals,
      };
    }
  }

  // Path 2: CSV / semicolon / tab lines (skipping optional header row and handling European decimal commas under `;` / `\t`)
  const delimitedLines = lines.filter(l => l.includes(';') || l.includes('\t') || l.includes(','));
  const candidateLines = delimitedLines.length > 0 ? delimitedLines : lines;
  for (const dataLine of candidateLines) {
    const sep = dataLine.includes(';') ? ';' : dataLine.includes('\t') ? '\t' : ',';
    const tokens = dataLine.split(sep).map(t => t.trim()).filter(t => t.length > 0);
    if (tokens.length < 13) continue;

    const parseNumToken = (tok: string): number => {
      const cleaned = tok.replace('%', '').trim();
      return Number(sep === ',' ? cleaned : cleaned.replace(',', '.'));
    };

    let csvLabel = detectedKit;
    let numTokens = tokens;
    if (tokens.length > 0 && !Number.isFinite(parseNumToken(tokens[0]))) {
      csvLabel = sanitizeKitNumber(csvLabel || tokens[0]);
      numTokens = tokens.slice(1);
    }

    const nums = numTokens.map(parseNumToken);
    if (nums.every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      let calc: { id: GedmatchCalculatorId; list: readonly string[] } | null = null;
      if (nums.length === 13) calc = { id: 'eurogenes_k13', list: EUROGENES_K13_COMPONENTS };
      else if (nums.length === 15) calc = { id: 'eurogenes_k15', list: EUROGENES_K15_COMPONENTS };
      else if (nums.length === 36) calc = { id: 'eurogenes_k36', list: EUROGENES_K36_COMPONENTS };

      if (calc) {
        const rawSum = nums.reduce((a, b) => a + b, 0);
        if (rawSum < 50 || rawSum > 106) {
          return {
            ok: false,
            reason: 'invalid_sum',
            detail: `CSV values summed to ${rawSum.toFixed(2)}% (expected ~100%).`,
          };
        }
        const normVals = nums.map(v => (v / rawSum) * 100);
        const normRec: Record<string, number> = {};
        calc.list.forEach((name, idx) => {
          normRec[name] = Number(normVals[idx].toFixed(2));
        });
        const kit = sanitizeKitNumber(csvLabel);
        const label = kit ? `Admixture_${kit}_${calc.id.toUpperCase()}` : `Admixture_${calc.id.toUpperCase()}`;
        return {
          ok: true,
          calculator: calc.id,
          kitNumber: kit,
          label,
          rawSum: Number(rawSum.toFixed(2)),
          components: normRec,
          orderedValues: normVals,
        };
      }
    }
  }

  return {
    ok: false,
    reason: 'unrecognized_format',
    detail: 'Could not recognize K13 (13), K15 (15), or K36 (36) component percentages. Paste either a named component table or a delimited CSV line.',
  };
}

export const parseLegacyAdmixtureOutput = parseGedmatchAdmixture;

// Component-to-modern-G25 regional anchor mapping for deterministic client-side G25 simulation
const COMPONENT_ANCHOR_IDS: Readonly<Record<string, readonly string[]>> = {
  // K13 / K15 / shared
  North_Atlantic: ['mod_irish', 'mod_scottish', 'mod_english', 'mod_dutch'],
  North_Sea: ['mod_danish', 'mod_norwegian', 'mod_nl_fr', 'mod_de_sh'],
  Atlantic: ['mod_basque', 'mod_es_ast', 'mod_fr_bret', 'mod_irish'],
  Baltic: ['mod_lithuanian', 'mod_latvian', 'mod_estonian', 'mod_polish'],
  Eastern_Euro: ['mod_russian', 'mod_belarusian', 'mod_ukrainian', 'mod_ru_vol'],
  West_Med: ['mod_it_sar', 'mod_basque', 'mod_fr_cor'],
  West_Asian: ['mod_georgian', 'mod_armenian', 'mod_tr_trb'],
  East_Med: ['mod_lebanese', 'mod_gr_cyp', 'mod_gr_crete', 'mod_it_cal'],
  Red_Sea: ['mod_saudi', 'mod_egyptian', 'mod_eg_copt'],
  South_Asian: ['mod_gujarati', 'mod_punjabi', 'mod_bengali'],
  East_Asian: ['mod_han', 'mod_korean', 'mod_japanese'],
  Southeast_Asian: ['mod_vietnamese', 'mod_han'],
  Siberian: ['mod_kazakh', 'mod_saami', 'mod_tatar'],
  Amerindian: ['mod_maya', 'mod_quechua'],
  Oceanian: ['mod_papuan'],
  Northeast_African: ['mod_amhara', 'mod_oromo'],
  'Sub-Saharan': ['mod_yoruba', 'mod_mandinka'],
  // K36-specific refined components
  Arabian: ['mod_saudi'],
  Armenian: ['mod_armenian'],
  Basque: ['mod_basque'],
  Central_African: ['mod_yoruba'],
  Central_Euro: ['mod_austrian', 'mod_czech', 'mod_de_by'],
  East_African: ['mod_oromo', 'mod_amhara'],
  East_Balkan: ['mod_bulgarian', 'mod_romanian', 'mod_macedonian'],
  East_Central_Asian: ['mod_kazakh', 'mod_uzbek'],
  East_Central_Euro: ['mod_polish', 'mod_ukrainian', 'mod_slovak'],
  Fennoscandian: ['mod_finnish', 'mod_swedish', 'mod_norwegian'],
  French: ['mod_fr_idf', 'mod_fr_norm', 'mod_fr_ara'],
  Iberian: ['mod_spanish', 'mod_portuguese'],
  'Indo-Chinese': ['mod_vietnamese'],
  Italian: ['mod_it_tus', 'mod_it_laz', 'mod_it_pie'],
  Malayan: ['mod_vietnamese'],
  Near_Eastern: ['mod_syrian', 'mod_lebanese', 'mod_palestinian'],
  North_African: ['mod_moroccan', 'mod_tunisian', 'mod_kabyle'],
  North_Caucasian: ['mod_georgian', 'mod_tr_trb'],
  Omotic: ['mod_oromo'],
  Pygmy: ['mod_yoruba'],
  South_Central_Asian: ['mod_persian', 'mod_punjabi', 'mod_uzbek'],
  South_Chinese: ['mod_han', 'mod_vietnamese'],
  'Volga-Ural': ['mod_tatar', 'mod_ru_vol', 'mod_karelian'],
  West_African: ['mod_mandinka', 'mod_yoruba'],
  West_Caucasian: ['mod_georgian'],
};

/**
 * Deterministically project parsed 13-, 15-, or 36-component admixture calculator percentages
 * onto a simulated 25D Global25 vector using regional modern population anchors.
 */
export function convertGedmatchToSimulatedG25(
  parsed: GedmatchParseResult,
  populations: readonly ModernPopulation[] = MODERN_POPULATIONS,
): GedmatchG25SimulationResult {
  const popById = new Map(populations.map(p => [p.id, p.coords]));
  const fallbackVec = populations[0]?.coords ?? (new Array(G25_DIMENSIONS).fill(0) as unknown as G25Vector);

  const acc = new Array<number>(G25_DIMENSIONS).fill(0);
  let wTotal = 0;

  for (const [compName, pct] of Object.entries(parsed.components)) {
    if (!Number.isFinite(pct) || pct <= 0) continue;
    const anchorIds = Object.hasOwn(COMPONENT_ANCHOR_IDS, compName)
      ? COMPONENT_ANCHOR_IDS[compName]
      : undefined;
    const vecs: G25Vector[] = [];
    if (anchorIds) {
      for (const id of anchorIds) {
        const v = popById.get(id);
        if (v) vecs.push(v);
      }
    }
    const proto = vecs.length > 0 ? averageVectors(vecs) : fallbackVec;
    const w = pct / 100;
    for (let k = 0; k < G25_DIMENSIONS; k++) {
      acc[k] += w * proto[k];
    }
    wTotal += w;
  }

  const coords = (
    wTotal > 0 ? acc.map(v => Number((v / wTotal).toFixed(6))) : [...fallbackVec]
  ) as unknown as G25Vector;

  const topComponents = Object.entries(parsed.components)
    .filter(([, pct]) => pct > 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, pct]) => ({ name, pct }));

  return {
    calculator: parsed.calculator,
    kitNumber: parsed.kitNumber,
    label: parsed.label,
    isSimulatedG25: true,
    coords,
    g25Line: formatG25Line(parsed.label, coords, 6),
    topComponents,
    disclaimer: ADMIXTURE_CONVERTER_DISCLAIMER,
  };
}

export const convertLegacyAdmixtureToSimulatedG25 = convertGedmatchToSimulatedG25;
