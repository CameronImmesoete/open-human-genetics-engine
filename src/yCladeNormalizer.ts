/**
 * Pure, zero-import, G25-free canonical ISOGG-to-SNP Y-DNA normalizer and display prefix cleaner (`v3.4.2` / `m95-5`).
 * Shared across offline M89 `.ohge v2` shard compilation and runtime shard/map decoding so raw long-form
 * ISOGG paths, trailing uncertainty markers (`~`, `?`, `*`), and incomplete modern single-male spikes
 * never poison Y-DNA pie charts, heatmaps, or predominant clade territories.
 */

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** Authoritative 38 non-Other canonical subclade IDs matching `HAPLOGROUP_SUBCLADE_KEY` in `src/haplogroups.ts`. */
export const CANONICAL_Y_SUBCLADE_IDS: ReadonlySet<string> = new Set([
  'R1b-U106',
  'R1b-U152',
  'R1b-L21',
  'R1b-DF27',
  'R1b-Z2103',
  'R1b-Other',
  'I1-M253',
  'I2a2a-M223',
  'I2a-L621',
  'I2a1a-M26',
  'R1a-Z284',
  'R1a-M458',
  'R1a-Z280',
  'R1a-Z93',
  'E-V13',
  'E-M81',
  'E-Other',
  'J2b-L283',
  'J2a',
  'G2a',
  'N1c-Tat',
  'J1',
  'T',
  'Q',
  'O1a-M119',
  'O1b-M268',
  'O2-M122',
  'C2-M217',
  'C1-F3393',
  'D1a-M174',
  'H-M69',
  'L-M20',
  'R2-M479',
  'E-M2',
  'A-M13',
  'B-M60',
  'Q-M3',
  'M-P256',
]);

/** Detects raw long-form ISOGG paths (`R1b1a1b...`), trailing uncertainty markers (`~`, `?`, `*`). */
export const RAW_LONG_ISOGG_Y_CLADE_RE = /^[A-Z]\d[a-z]\d[a-z]\d|~|\?|\*$/;

const PLACEHOLDER_OR_GARBAGE_RE =
  /^(?:\d+|sb\d.*|can'?t|n\/?a(?:\s*\(.*\))?|na|none|other|unknown|female|male|not\s+determined|not\s+enough\s+data|no[_\s-]*data|low\.?cov|\.\.+|-+|\?+)$/i;

const BASAL_UNRESOLVED_RE =
  /^(?:A|A0|A00|A0-T|A1|A1a|A1b|A1b1|BT|C|CF|CT|DE|E|F|F2|F3|F\/K|G|G\/G2|G1[a-z0-9-]*|G2|G2b[a-z0-9-]*|H|H2[a-z0-9-]*|H3[a-z0-9-]*|HIJK|I|IJ|IJK|I2|I2a|I2a1|I2a1a|I2a1a2|I2a1b|I2a1b2[a-z0-9]*|I2a2|J|J2|J2b|J2b1[a-z0-9-]*|J2b-M205|K|K2[a-z0-9]*|M|N|N1|N1a|N1a2[a-z0-9]*|N1b[a-z0-9]*|NO|O|P|P1|R|R1|R1a|R1a1|R1a1a|R1a1a1|R1a1a1b|R1a1'2-Z645|S|B3)$/i;

/** Returns true if a Y-DNA key contains a raw long-form ISOGG path or trailing uncertainty marker. */
export function isRawLongIsoggYClade(key: string): boolean {
  return typeof key === 'string' && RAW_LONG_ISOGG_Y_CLADE_RE.test(key.trim());
}

function stripTrailingNoiseLinear(input: string): string {
  // O(L) mutation-suffix cut without backtracking on multiline `:...\n`
  const colonIdx = input.indexOf(':');
  const noColon = colonIdx >= 0 ? input.slice(0, colonIdx) : input;

  // O(L) removal of `(x...)` exclusions and `(-)` markers without regex backtracking
  let clean = '';
  let i = 0;
  while (i < noColon.length) {
    if (noColon[i] === '(') {
      const next = noColon[i + 1];
      if (next === 'x' || next === 'X' || (next === '-' && (noColon[i + 2] === ')' || i + 2 === noColon.length))) {
        const close = noColon.indexOf(')', i + 1);
        i = close >= 0 ? close + 1 : noColon.length;
        continue;
      }
    }
    clean += noColon[i++];
  }

  // O(L) backwards trim of trailing uncertainty / whitespace / punctuation noise `[~?*+.\s-]`
  let end = clean.length;
  while (end > 0) {
    const ch = clean.charCodeAt(end - 1);
    if (
      ch === 0x7e /* ~ */ ||
      ch === 0x3f /* ? */ ||
      ch === 0x2a /* * */ ||
      ch === 0x2b /* + */ ||
      ch === 0x2e /* . */ ||
      ch === 0x2d /* - */ ||
      ch <= 0x20 ||
      ch === 0xa0
    ) {
      end--;
    } else {
      break;
    }
  }
  return clean.slice(0, end).trim();
}

/**
 * Deterministically normalize any raw ISOGG path, SNP shorthand, or legacy Y-DNA key into one of
 * the 38 canonical `HAPLOGROUP_SUBCLADE_KEY` IDs, or `null` for placeholders, garbage, and
 * unresolved basal root nodes.
 */
export function normalizeYCladeKey(rawKey: string, worldScope?: string): string | null {
  if (typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  if (!trimmed || FORBIDDEN_KEYS.has(trimmed)) return null;
  if (CANONICAL_Y_SUBCLADE_IDS.has(trimmed)) return trimmed;
  if (PLACEHOLDER_OR_GARBAGE_RE.test(trimmed)) return null;

  const s = stripTrailingNoiseLinear(trimmed);
  if (!s || FORBIDDEN_KEYS.has(s) || PLACEHOLDER_OR_GARBAGE_RE.test(s)) return null;
  if (CANONICAL_Y_SUBCLADE_IDS.has(s)) return s;

  // Explicit SNP aliases first (before basal check so e.g. `J1-M267` or `T-M184` resolve cleanly)
  if (s === 'J1-M267' || /^J1-M267\//i.test(s)) return 'J1';
  if (s === 'T-M184') return 'T';
  if (s === 'I1' || /^I1(?:[a-z]|-)/i.test(s)) return 'I1-M253';
  if (s === 'D' || /^D1(?:$|[a-z-])/i.test(s) || /^D-(?:M174|F1031|M55|M15|P99|F19133|Z31599|Y15407)$/i.test(s)) {
    return 'D1a-M174';
  }
  if (BASAL_UNRESOLVED_RE.test(s)) return null;

  // R1b subclades (ISOGG 15.73 + legacy ISOGG + SNP shorthand; trailing \b prevents hijacking R-Z93/Z94/Z92/L260)
  if (
    /^R1b/i.test(s) ||
    /^R1-M269/i.test(s) ||
    /^R-(?:U106|S21|M405|Z2265|BY30097|Z381|Z156|Z301|L48|Z9|Z30|Z326|S263|S1200|S1161|Z372|Z347|FGC3861|Z18|DF98|DF96|U152|S28|PF6570|PF6527|L2|Z56|Z36|Z192|Z193|BY3544|DF90|L21|S145|M529|DF13|DF49|DF21|DF23|DF63|Z253|Z255|Z251|L513|M222|CTS4466|CTS2501|S7402|BY33655|A11001|A1101|A626|A7208|DF27|S250|Z195|Z196|M167|SRY2627|Z209|ZZ12|Z262|Y14300|BY250|Z2103|Z2105|Z2106|Z2108|Z2109|CTS1078|M12149|KMS67|Y5592|PF7562|PF7563|M269|M270|L51|L52|L151|L23|P312|P297|L754|V88|M73|DF19|DF99|L238|V1636|V2219|L617|CTS1450|CTS7556|PF6517)\b/i.test(
      s,
    )
  ) {
    if (
      /^R1b1a1b1a1a1/i.test(s) ||
      /^R1b1a2a1a1/i.test(s) ||
      /(?:^|[-/])(?:U106|S21|M405|Z2265|BY30097|Z381|Z156|Z301|L48|Z9|Z30|Z326|S263|S1200|S1161|Z372|Z347|FGC3861|Z18|DF98|DF96)\b/i.test(
        s,
      )
    ) {
      return 'R1b-U106';
    }
    if (
      /^R1b1a1b1a1a2b/i.test(s) ||
      /(?:^|[-/])(?:U152|S28|PF6570|PF6527|L2|Z56|Z36|Z192|Z193|BY3544|DF90)\b/i.test(s)
    ) {
      return 'R1b-U152';
    }
    if (
      /^R1b1a1b1a1a2c/i.test(s) ||
      /(?:^|[-/])(?:L21|S145|M529|DF13|DF49|DF21|DF23|DF63|Z253|Z255|Z251|L513|M222|CTS4466|CTS2501|S7402|BY33655|A11001|A1101|A626|A7208)\b/i.test(
        s,
      )
    ) {
      return 'R1b-L21';
    }
    if (
      /^R1b1a1b1a1a2a/i.test(s) ||
      /(?:^|[-/])(?:DF27|S250|Z195|Z196|M167|SRY2627|Z209|ZZ12|Z262|Y14300|BY250)\b/i.test(s)
    ) {
      return 'R1b-DF27';
    }
    if (
      /^R1b1a1b1b/i.test(s) ||
      /(?:^|[-/])(?:Z2103|Z2105|CTS1078|M12149|Z2106|Z2108|Z2109|KMS67|Y5592|PF7562|PF7563)\b/i.test(s)
    ) {
      return 'R1b-Z2103';
    }
    return 'R1b-Other';
  }

  // R1a deep subclades (unresolved basal R1a / M417 / Z645 / Z283 return null to prevent false subclade inflation)
  if (
    /^R1a/i.test(s) ||
    /^R-(?:Z284|S4458|L448|YP386|CTS4179|S5301|S5153|YP1301|YP971|M458|PF7521|PF6155|L260|CTS11962|L1029|YP417|YP418|YP515|YP4647|YP1337|YP613|Z280|S204|CTS1211|Z92|YP237|Y35|CTS3402|S24902|Y2613|YP340|YP351|CTS1070|YP4258|YP6213|S6285|Z93|Z94|Z2124|Z2125|Z2123|Y934|S23592|YP1455|F992|L657|YP5018|B111)\b/i.test(
      s,
    )
  ) {
    if (
      /^R1a1a1b1a3/i.test(s) ||
      /(?:^|[-/])(?:Z284|S4458|L448|YP386|CTS4179|S5301|S5153|YP1301|YP971)\b/i.test(s)
    ) {
      return 'R1a-Z284';
    }
    if (
      /^R1a1a1b1a1/i.test(s) ||
      /(?:^|[-/])(?:M458|PF7521|PF6155|L260|CTS11962|L1029|YP417|YP418|YP515|YP4647|YP1337|YP613)\b/i.test(s)
    ) {
      return 'R1a-M458';
    }
    if (
      /^R1a1a1b1a2/i.test(s) ||
      /(?:^|[-/])(?:Z280|S204|CTS1211|Z92|YP237|Y35|CTS3402|S24902|Y2613|YP340|YP351|CTS1070|YP4258|YP6213|S6285)\b/i.test(
        s,
      )
    ) {
      return 'R1a-Z280';
    }
    if (
      /^R1a1a1b2/i.test(s) ||
      /^R1a2/i.test(s) ||
      /(?:^|[-/])(?:Z93|Z94|Z2124|Z2125|Z2123|Y934|S23592|YP1455|F992|L657|YP5018|B111)\b/i.test(s)
    ) {
      return 'R1a-Z93';
    }
    return null;
  }

  // R2
  if (/^R2/i.test(s) || /^R-(?:M479|M124|Y3370|Y3403)\b/i.test(s)) return 'R2-M479';

  // I1 & I2 (ISOGG v15.73 + legacy)
  if (
    /^I-(?:M253|DF29|L121|Z58|Z59|Z60|Z63|L22|L813|YSC261|S18331|Y3979|CTS2208|CTS11603|Z141)\b/i.test(s)
  ) {
    return 'I1-M253';
  }
  if (/^I2/i.test(s) || /^I-/i.test(s)) {
    if (/^I2a1a1/i.test(s) || /(?:^|[-/])(?:M26|L158|L160|PF4088|Z105)\b/i.test(s)) {
      return 'I2a1a-M26';
    }
    if (
      /^I2a1a2b/i.test(s) ||
      /(?:^|[-/])(?:L621|CTS10228|Y3120|S17250|PH908|Z17855|CTS4002|Y4460|Y3549|S14887|L623)\b/i.test(s)
    ) {
      return 'I2a-L621';
    }
    if (
      /^I2a1b1/i.test(s) ||
      /^I2a2[ab]/i.test(s) ||
      /(?:^|[-/])(?:M223|L801|Z161|CTS616|M284|L701|L699|Y3709|Z78|Z170|PF692|CTS10057|L1195|L1229|Y3684|L287|S21825|PF3715|M436|L596|CTS595|Y10720|L258)\b/i.test(
        s,
      )
    ) {
      return 'I2a2a-M223';
    }
    return null;
  }

  // E clades
  if (/^E[12]/i.test(s) || /^E-/i.test(s)) {
    if (
      /^E1b1b1a1b1/i.test(s) ||
      /(?:^|[-/])(?:V13|CTS5856|Z1057|BY3880|BY4518|CTS9320|Z5017|Z5018|L241|CTS1273|S12033|Y16729|Y3762|PH1173)\b/i.test(
        s,
      )
    ) {
      return 'E-V13';
    }
    if (/^E1b1b1b1a/i.test(s) || /(?:^|[-/])(?:M81|M183|PF2546|MZ20|Z5009)\b/i.test(s)) {
      return 'E-M81';
    }
    if (
      /^E1b1a/i.test(s) ||
      /(?:^|[-/])(?:M2|V38|M180|U174|U175|L485|Z5994|P252|M191)\b/i.test(s)
    ) {
      return 'E-M2';
    }
    if (
      /^E1b1b/i.test(s) ||
      /^E1b/i.test(s) ||
      /^E2/i.test(s) ||
      /^E-(?:M78|M123|M34|M84|V12|V22|V32|M215|M310|M35|L618)/i.test(s)
    ) {
      return 'E-Other';
    }
    return null;
  }

  // J clades
  if (
    /^J1/i.test(s) ||
    /^J-(?:M267|P58|Z2331|Z2317|Y2919|BY78446|ZS6592|BY94|Y4349|Y5321|Z2223|L620)\b/i.test(s)
  ) {
    return 'J1';
  }
  if (
    /^J2b2a/i.test(s) ||
    (/^J(?:2b|-)/i.test(s) &&
      /(?:^|[-/])(?:L283|Z622|Z597|Z631|Z2507|CTS11760|Z1297|Y15058|Z600|Z1043|Z38241|M241|Y23094|Z8272)\b/i.test(
        s,
      ))
  ) {
    return 'J2b-L283';
  }
  if (
    /^J2a/i.test(s) ||
    /^J\/J2a/i.test(s) ||
    /^J-(?:M410|L26|PF5119|PH1795|M67|M92|Z7515|Y13341|Y7010|Y13128|Z2397|Z6048)\b/i.test(s)
  ) {
    return 'J2a';
  }

  // G2a
  if (
    /^G2a/i.test(s) ||
    /^G2-(?:P287|PF3147|L91)/i.test(s) ||
    /^G-(?:P15|L497|Z1903|PF3239|PF3378|PF3376|PF3359|PF3147|PF3148|Z1823|CTS796|CTS4803|U1|L30|L13|L91|Z6494|Z6679|Y7538|FGC12126)\b/i.test(
      s,
    )
  ) {
    return 'G2a';
  }

  // N1c-Tat (ISOGG 15.73 N1a1 + legacy N1c / N3)
  if (
    /^N1a1/i.test(s) ||
    /^N1c/i.test(s) ||
    /^N3/i.test(s) ||
    /^N-(?:Tat|M46|M178|L708|L1026|Z1936|VL29|M2019|F4205|L550|L392|L729|Y16313|CTS6967|F1419|Y5005|Z19813)\b/i.test(s)
  ) {
    return 'N1c-Tat';
  }

  // O clades (including legacy ISOGG O3 -> O2-M122)
  if (/^O1a/i.test(s) || /^O-(?:M119|M110|F78|F140|CTS5726)\b/i.test(s)) return 'O1a-M119';
  if (/^O1b/i.test(s) || /^O-(?:M268|M95|M176|PK4|M1368|M1283|Z39485|P31)\b/i.test(s)) return 'O1b-M268';
  if (
    /^O2/i.test(s) ||
    /^O3/i.test(s) ||
    /^O-(?:M122|M324|M134|M117|F11|F444|CTS4658|M1706|BY164485|CTS1642|CTS5308)\b/i.test(s)
  ) {
    return 'O2-M122';
  }

  // C clades (including legacy ISOGG C3 and Fudan Cα/Cβ -> C2-M217)
  if (
    /^C2/i.test(s) ||
    /^C3/i.test(s) ||
    /^C[\u03b1\u03b2]/i.test(s) ||
    /^C-(?:M217|F1067|L1373|F1756|F3830|F1699|F11330|M48|M407|M504|P39|F1396)\b/i.test(s)
  ) {
    return 'C2-M217';
  }
  if (/^C1/i.test(s) || /^C-(?:F3393|M8|V20|F1370|B65|M38|M208|K108|V86|Z38888)\b/i.test(s)) {
    return 'C1-F3393';
  }

  // Q clades (ISOGG 15.73 Q1b1a1a + legacy Q1a2a1a1 + Q*-M3/M848/Z780 -> Q-M3; all other Q -> Q)
  if (
    /^Q1b1a1a/i.test(s) ||
    /^Q1a2a1a1/i.test(s) ||
    (/^Q/i.test(s) && /(?:^|[-/])(?:M3|M848|Z780)\b/i.test(s))
  ) {
    return 'Q-M3';
  }
  if (/^Q(?:$|[12](?:$|[a-z-])|-)/i.test(s)) return 'Q';

  // South Asian, Near Eastern, African, and Near Oceanian clades (digit boundaries avoid matching SNPs like M269, L51, S145)
  if (/^H1(?:$|[a-z-])/i.test(s) || /^H-(?:M69|M52|M82|L901|Z5890|M2914|Z4361|M3061|Apt)\b/i.test(s)) {
    return 'H-M69';
  }
  if (/^L(?:$|1(?:$|[a-z-])|2(?:[a-z]|-L595)|-)/i.test(s)) return 'L-M20';
  if (/^T(?:$|1(?:$|[a-z-])|-)/i.test(s)) return 'T';
  if (
    /^A1b1b2/i.test(s) ||
    /^A[23](?:$|[a-z-])/i.test(s) ||
    /^A-(?:M13|M51|M32|M118|V148|P289|L419)\b/i.test(s)
  ) {
    return 'A-M13';
  }
  if (/^B[12](?:$|[a-z-])/i.test(s) || s === 'B' || /^B-(?:M60|M112|M150|Y18023)\b/i.test(s)) return 'B-M60';
  if (/^[MS]-(?:P256|B254|B255|M186|M4|P353)\b/i.test(s)) return 'M-P256';
  if (
    (worldScope === undefined || worldScope === 'southeast_asia' || worldScope === 'global') &&
    (/^M1(?:$|[a-z-])/i.test(s) || /^M2[a-z-]/i.test(s) || /^S1(?:$|[a-z-])/i.test(s))
  ) {
    return 'M-P256';
  }

  return null;
}

export interface NormalizeYSharesOptions {
  readonly worldScope?: string;
  readonly epoch?: string;
  readonly n?: number;
  readonly clearModernSingleCladeSpike?: boolean;
  readonly preserveMinorOther?: boolean;
}

/**
 * Normalize a raw Y-DNA subclade share map to canonical SNP clade keys, aggregating colliding
 * ISOGG sub-strings, re-normalizing frequencies to sum to `1.0` (4-decimal fixed precision, zero `-0`),
 * dropping `Other >= 0.99` / empty maps, and optionally clearing incomplete modern `n >= 2` single-clade spikes.
 */
export function normalizeYSubcladeShares(
  rawShares: Readonly<Record<string, number>> | undefined | null,
  options: NormalizeYSharesOptions = {},
): Readonly<Record<string, number>> | undefined {
  if (!rawShares || typeof rawShares !== 'object' || Array.isArray(rawShares)) return undefined;
  const acc = new Map<string, number>();
  let total = 0;
  let nonOtherTotal = 0;

  for (const [rawKey, rawVal] of Object.entries(rawShares)) {
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal <= 0) continue;
    const trimmed = rawKey.trim();
    if (!trimmed || FORBIDDEN_KEYS.has(trimmed)) continue;
    if (trimmed === 'Other') {
      if (options.preserveMinorOther) {
        acc.set('Other', (acc.get('Other') ?? 0) + rawVal);
        total += rawVal;
      }
      continue;
    }
    const canon = normalizeYCladeKey(trimmed, options.worldScope);
    if (!canon) continue;
    acc.set(canon, (acc.get(canon) ?? 0) + rawVal);
    total += rawVal;
    nonOtherTotal += rawVal;
  }

  if (acc.size === 0 || total <= 0 || nonOtherTotal <= 0) return undefined;
  const otherRaw = acc.get('Other') ?? 0;
  if (otherRaw / total >= 0.99) return undefined;

  // Clear incomplete modern n >= 2 single-clade 100% Y-DNA spikes (m95-5 + H22-A-06) so sparse AADR subsamples never poison maps
  if (
    options.clearModernSingleCladeSpike &&
    options.epoch === 'modern' &&
    typeof options.n === 'number' &&
    options.n >= 2
  ) {
    const nonOtherKeys = [...acc.keys()].filter(k => k !== 'Other');
    if (nonOtherKeys.length === 1 && (acc.get(nonOtherKeys[0]) ?? 0) / total >= 0.99) {
      return undefined;
    }
  }

  // Deterministic ASCII code-point quantization to 1e-4 summing cleanly to 1.0000
  const entries = [...acc.entries()]
    .map(([k, v]) => [k, Math.round((v / total) * 10_000)] as [string, number])
    .filter(([, q]) => q > 0)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (entries.length === 0) return undefined;

  let qSum = 0;
  let maxIdx = 0;
  for (let i = 0; i < entries.length; i++) {
    qSum += entries[i][1];
    if (entries[i][1] > entries[maxIdx][1]) maxIdx = i;
  }
  const diff = 10_000 - qSum;
  if (diff !== 0 && entries[maxIdx][1] + diff > 0) {
    entries[maxIdx][1] += diff;
  }

  // Post-quantization Other >= 0.99 and modern single-clade 100% spike guards (CRS-V342-06 + H22-A-06)
  let qOther = 0;
  let qNonOtherCount = 0;
  let qOnlyNonOther = 0;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i][0] === 'Other') {
      qOther += entries[i][1];
    } else {
      qNonOtherCount++;
      qOnlyNonOther = entries[i][1];
    }
  }
  if (qNonOtherCount === 0 || qOther >= 9900) return undefined;
  if (
    options.clearModernSingleCladeSpike &&
    options.epoch === 'modern' &&
    typeof options.n === 'number' &&
    options.n >= 2 &&
    qNonOtherCount === 1 &&
    qOnlyNonOther >= 9900
  ) {
    return undefined;
  }

  const out: Record<string, number> = {};
  for (const [k, q] of entries) {
    const val = q / 10_000;
    out[k] = val === 0 ? 0 : val;
  }
  return Object.freeze(out);
}

const DOUBLED_LEADING_WORD_RE = /^([A-Z][a-z]+)\s+\1\b/;

/**
 * Strip repeated leading country tokens from cohort display names (e.g.
 * `"France France Basque (n=10)"` -> `"France Basque (n=10)"`,
 * `"Central African Republic Central African Republic Biaka (n=6)"` -> `"Central African Republic Biaka (n=6)"`,
 * `"United Kingdom United Kingdom of Great Britain..."` -> `"United Kingdom of Great Britain..."`).
 */
export function dedupeLeadingCountryPrefix(display: string, country?: string): string {
  let out = String(display).trim();
  const c = typeof country === 'string' ? country.trim() : '';
  for (let guard = 0; guard < 4; guard++) {
    let changed = false;
    if (c.length > 0 && out.startsWith(c)) {
      let sepEnd = c.length;
      while (sepEnd < out.length && out.charCodeAt(sepEnd) <= 0x20) sepEnd++;
      if (sepEnd > c.length && out.startsWith(c, sepEnd)) {
        const afterDup = sepEnd + c.length;
        const nextCh = afterDup < out.length ? out[afterDup] : '';
        if (afterDup === out.length || !/[A-Za-z0-9]/.test(nextCh)) {
          out = out.slice(sepEnd).trim();
          changed = true;
        }
      }
    }
    const m = DOUBLED_LEADING_WORD_RE.exec(out);
    if (m) {
      out = out.slice(m[0].length - m[1].length).trim();
      changed = true;
    }
    if (!changed) break;
  }
  return out;
}
