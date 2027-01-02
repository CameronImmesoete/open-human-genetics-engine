/**
 * Pure zero-dependency ES2022 K-Mer Likelihood Personalized Pangenome Haplotype Sampler
 * & Benchmark PanMixer Privacy-Leakage Auditor (`./personalized-pangenome-sampler`).
 * Clean-room Apache-2.0: BigInt canonical k-mers (k<=31), Poisson/NB scoring, exact
 * O(B*H^2) diploid Viterbi (K=2, H<=64), greedy subpanel sampler (K<=32, H<=512, B<=256),
 * and synthetic/benchmark PanMixer switch-obfuscation Pareto auditor.
 */
import type { CitationRecord } from './types.js';

export type CountLikelihoodModel = 'poisson' | 'negative_binomial';
export interface PangenomeBlockInput { readonly blockId: string; readonly hapKmers: readonly (readonly (string | bigint)[])[]; }
export interface DiploidViterbiInput {
  readonly haplotypeIds: readonly string[]; readonly blocks: readonly PangenomeBlockInput[];
  readonly sampleKmerCounts: Readonly<Record<string, number>>; readonly expectedCoverage: number;
  readonly errorRate?: number; readonly switchPenalty?: number; readonly model?: CountLikelihoodModel; readonly dispersionR?: number;
}
export interface DiploidViterbiResult {
  readonly pathIndices: readonly (readonly [number, number])[]; readonly pathHaplotypeIds: readonly (readonly [string, string])[];
  readonly perBlockLogLikelihoods: readonly number[]; readonly totalLogLikelihood: number; readonly totalSwitches: number;
  readonly model: CountLikelihoodModel; readonly guard: typeof PANGENOME_SAMPLER_GUARD;
}
export interface GreedySubpanelInput extends DiploidViterbiInput { readonly targetK: number; readonly irrelevantVariantPenalty?: number; }
export interface GreedyKCurvePoint {
  readonly k: number; readonly totalLogLikelihood: number; readonly sampleKmerRecall: number;
  readonly irrelevantVariantFalsePathRate: number; readonly switchCount: number; readonly objectiveScore: number;
}
export interface GreedySubpanelResult {
  readonly targetK: number; readonly optimalK: number; readonly selectedTracks: readonly (readonly number[])[];
  readonly selectedTrackHaplotypeIds: readonly (readonly string[])[]; readonly kCurve: readonly GreedyKCurvePoint[];
  readonly model: CountLikelihoodModel; readonly guard: typeof PANGENOME_SAMPLER_GUARD;
}
export interface PanMixerAuditInput {
  readonly haplotypeIds: readonly string[]; readonly blocks: readonly PangenomeBlockInput[];
  readonly obfuscationBudgets: readonly number[]; readonly syntheticOrBenchmarkPanelsOnly: boolean;
}
export interface PanMixerParetoPoint {
  readonly budget: number; readonly appliedSwitches: number; readonly singletonKmerFraction: number;
  readonly meanBlockShannonEntropy: number; readonly membershipInferenceAdvantageBound: number; readonly utilityCoverageRetention: number;
}
export interface PanMixerAuditResult {
  readonly syntheticOrBenchmarkPanelsOnly: true; readonly policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE';
  readonly benchmarkDisclaimer: typeof PANMIXER_BENCHMARK_DISCLAIMER; readonly paretoCurve: readonly PanMixerParetoPoint[];
  readonly guard: typeof PANGENOME_SAMPLER_GUARD;
}
export const PANMIXER_BENCHMARK_DISCLAIMER = 'Synthetic and benchmark pangenome panel re-identification audit only; does not provide cryptographic differential privacy or clinical data-release certification.' as const;
export const PANGENOME_SAMPLER_GUARD = Object.freeze({
  moduleId: 'studio-45-ohge-personalized-pangenome-sampler', policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE' as const,
  clinicalDiagnostic: false, noG25Fabrication: true, cleanRoomApache20: true, syntheticOrBenchmarkPanelsOnly: true, benchmarkDisclaimer: PANMIXER_BENCHMARK_DISCLAIMER,
});
export const PANGENOME_SAMPLER_CONSTANTS = Object.freeze({
  maxKmerLength: 31, maxSequenceLength: 65_536, maxViterbiHaplotypes: 64, maxHaplotypes: 512, maxBlocks: 256,
  minGreedyK: 2, maxGreedyK: 32, maxKmersPerHapBlock: 256, maxSampleKmers: 65_536, maxBudgets: 32,
  defaultErrorRate: 0.01, defaultSwitchPenalty: 5, defaultIrrelevantPenalty: 1, defaultDispersionR: 10,
});
export const PANGENOME_SAMPLER_CITATIONS: Readonly<Record<string, CitationRecord>> = Object.freeze({
  siren2024: Object.freeze({ id: 'siren2024', authors: 'Sirén J, Eskandar P, Ungaro MT, Hickey G, et al.', year: 2024, title: 'Personalized pangenome references', journal: 'Nature Methods', doi: '10.1038/s41592-024-02407-2', url: 'https://doi.org/10.1038/s41592-024-02407-2' }),
  blindenbach2026: Object.freeze({ id: 'blindenbach2026', authors: 'Blindenbach J, Soni S, Gürsoy G', year: 2026, title: 'Privacy-preserving pangenome graphs', journal: 'Nature Communications', doi: '10.1038/s41467-026-77591-0', url: 'https://doi.org/10.1038/s41467-026-77591-0' }),
});
const CTRL_RE = /[\u0000-\u001f\u007f]/;
const z0 = (x: number): number => (x === 0 ? 0 : x);
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function logGamma(z: number): number {
  if (z < 0.5) return logGamma(z + 1) - Math.log(z);
  let x = LANCZOS[0]; const zm1 = z - 1; for (let i = 1; i < LANCZOS.length; i++) x += LANCZOS[i] / (zm1 + i);
  const t = zm1 + 7.5; return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}
function logCountPmf(y: number, mu: number, model: CountLikelihoodModel, r: number): number {
  const m = Math.max(1e-12, mu);
  if (y === 0) return model === 'poisson' ? -m : r * (Math.log(r) - Math.log(r + m));
  return model === 'poisson' ? y * Math.log(m) - m - logGamma(y + 1) : logGamma(y + r) - logGamma(r) - logGamma(y + 1) + r * (Math.log(r) - Math.log(r + m)) + y * (Math.log(m) - Math.log(r + m));
}
function baseCode(ch: number): bigint {
  if (ch === 65 || ch === 97) return 0n; if (ch === 67 || ch === 99) return 1n;
  if (ch === 71 || ch === 103) return 2n; if (ch === 84 || ch === 116) return 3n;
  throw new RangeError('Sequence must contain strictly A/C/G/T bases.');
}
export function canonicalKmerId(kmer: string): bigint {
  if (typeof kmer !== 'string' || kmer.length < 1 || kmer.length > PANGENOME_SAMPLER_CONSTANTS.maxKmerLength) throw new RangeError(`k-mer length must be in 1..${PANGENOME_SAMPLER_CONSTANTS.maxKmerLength}.`);
  let fwd = 0n; let rev = 0n; const k = kmer.length;
  for (let i = 0; i < k; i++) { fwd = (fwd << 2n) | baseCode(kmer.charCodeAt(i)); rev = (rev << 2n) | (baseCode(kmer.charCodeAt(k - 1 - i)) ^ 3n); }
  return fwd <= rev ? fwd : rev;
}
export function extractCanonicalKmers(sequence: string, k: number): readonly string[] {
  if (typeof sequence !== 'string' || sequence.length === 0 || sequence.length > PANGENOME_SAMPLER_CONSTANTS.maxSequenceLength) throw new RangeError(`sequence must be 1..${PANGENOME_SAMPLER_CONSTANTS.maxSequenceLength} bp.`);
  if (!Number.isInteger(k) || k < 1 || k > PANGENOME_SAMPLER_CONSTANTS.maxKmerLength || sequence.length < k) throw new RangeError(`k must be an integer in 1..${PANGENOME_SAMPLER_CONSTANTS.maxKmerLength} and <= sequence.length.`);
  const mask = (1n << BigInt(2 * k)) - 1n; const rcShift = BigInt(2 * (k - 1));
  let fwd = 0n; let rev = 0n; const out: string[] = [];
  for (let i = 0; i < sequence.length; i++) {
    const c = baseCode(sequence.charCodeAt(i)); fwd = ((fwd << 2n) | c) & mask; rev = (rev >> 2n) | ((c ^ 3n) << rcShift);
    if (i + 1 >= k) out.push(`0x${(fwd <= rev ? fwd : rev).toString(16)}`);
  }
  return Object.freeze(out);
}

interface ValidPanel {
  readonly H: number; readonly B: number; readonly haplotypeIds: readonly string[];
  readonly blockIds: readonly string[]; readonly blockKmerIds: readonly (readonly string[])[];
  readonly hapBlockIdx: readonly (readonly (readonly number[])[])[];
}
function checkSafeId(v: unknown, label: string, seen: Set<string>): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 128 || v !== v.trim() || CTRL_RE.test(v) || seen.has(v)) {
    throw new RangeError(`${label} must be a unique trimmed safe string.`);
  }
  seen.add(v); return v;
}
function normalizeKmerKey(v: unknown): string {
  if (typeof v === 'bigint') {
    if (v < 0n || v >= (1n << 62n)) throw new RangeError('BigInt k-mer ID must be in [0, 2^62).');
    return `0x${v.toString(16)}`;
  }
  if (typeof v === 'string' && v.length > 0 && v.length <= 128 && v === v.trim() && !CTRL_RE.test(v)) return v;
  throw new RangeError('k-mer ID must be a non-empty trimmed string or non-negative BigInt (< 2^62).');
}
function validatePanel(haplotypeIds: unknown, blocks: unknown, maxH: number): ValidPanel {
  if (!Array.isArray(haplotypeIds) || haplotypeIds.length < 2 || haplotypeIds.length > maxH) throw new RangeError(`haplotypeIds must contain 2..${maxH} entries.`);
  const H = haplotypeIds.length; const seenH = new Set<string>();
  const hIds = haplotypeIds.map((id, h) => checkSafeId(id, `haplotypeIds[${h}]`, seenH));
  if (!Array.isArray(blocks) || blocks.length < 1 || blocks.length > PANGENOME_SAMPLER_CONSTANTS.maxBlocks) throw new RangeError(`blocks must contain 1..${PANGENOME_SAMPLER_CONSTANTS.maxBlocks} entries.`);
  const B = blocks.length; const seenB = new Set<string>();
  const blockIds: string[] = []; const blockKmerIds: string[][] = []; const hapBlockIdx: number[][][] = [];
  for (let b = 0; b < B; b++) {
    const blk = blocks[b];
    if (!blk || typeof blk !== 'object' || Array.isArray(blk)) throw new RangeError(`blocks[${b}] must be an object.`);
    const rec = blk as PangenomeBlockInput;
    blockIds.push(checkSafeId(rec.blockId, `blocks[${b}].blockId`, seenB));
    if (!Array.isArray(rec.hapKmers) || rec.hapKmers.length !== H) throw new RangeError(`blocks[${b}].hapKmers must have length H=${H}.`);
    const kMap = new Map<string, number>(); const kList: string[] = []; const hLists: number[][] = [];
    for (let h = 0; h < H; h++) {
      const rawK = rec.hapKmers[h];
      if (!Array.isArray(rawK) || rawK.length > PANGENOME_SAMPLER_CONSTANTS.maxKmersPerHapBlock) throw new RangeError(`blocks[${b}].hapKmers[${h}] out of bounds.`);
      const seenLocal = new Set<number>(); const idxList: number[] = [];
      for (const rk of rawK) {
        const key = normalizeKmerKey(rk);
        let idx = kMap.get(key);
        if (idx === undefined) { idx = kList.length; kMap.set(key, idx); kList.push(key); }
        if (!seenLocal.has(idx)) { seenLocal.add(idx); idxList.push(idx); }
      }
      idxList.sort((a, c) => a - c); hLists.push(idxList);
    }
    blockKmerIds.push(kList); hapBlockIdx.push(hLists);
  }
  return { H, B, haplotypeIds: hIds, blockIds, blockKmerIds, hapBlockIdx };
}
function checkFiniteRange(v: unknown, label: string, min: number, max: number, minInclusive: boolean): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || (minInclusive ? v < min : v <= min) || v > max) {
    throw new RangeError(`${label} out of range.`);
  }
  return v;
}
function validateModelParams(sampleKmerCounts: unknown, expectedCoverage: unknown, errorRate: unknown, switchPenalty: unknown, model: unknown, dispersionR: unknown) {
  if (!sampleKmerCounts || typeof sampleKmerCounts !== 'object' || Array.isArray(sampleKmerCounts)) throw new RangeError('sampleKmerCounts must be a plain object.');
  const keys = Object.keys(sampleKmerCounts as Record<string, unknown>);
  if (keys.length > PANGENOME_SAMPLER_CONSTANTS.maxSampleKmers) throw new RangeError('sampleKmerCounts exceeds maxSampleKmers.');
  const counts = new Map<string, number>();
  for (const k of keys) {
    const v = (sampleKmerCounts as Record<string, unknown>)[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1_000_000_000) throw new RangeError(`sampleKmerCounts["${k}"] must be a non-negative integer.`);
    counts.set(k, v);
  }
  const lambda = checkFiniteRange(expectedCoverage, 'expectedCoverage', 0, 1e6, false);
  const eps = checkFiniteRange(errorRate ?? PANGENOME_SAMPLER_CONSTANTS.defaultErrorRate, 'errorRate', 0, 0.25, false);
  const sw = checkFiniteRange(switchPenalty ?? PANGENOME_SAMPLER_CONSTANTS.defaultSwitchPenalty, 'switchPenalty', 0, 1e6, true);
  const mdl: CountLikelihoodModel = model === undefined ? 'poisson' : (model as CountLikelihoodModel);
  if (mdl !== 'poisson' && mdl !== 'negative_binomial') throw new RangeError('model must be "poisson" or "negative_binomial".');
  const r = checkFiniteRange(dispersionR ?? PANGENOME_SAMPLER_CONSTANTS.defaultDispersionR, 'dispersionR', 0, 1e6, false);
  return { counts, lambda, lambda0: Math.max(1e-6, eps * lambda), switchPenalty: sw, model: mdl, r };
}

export function decodeDiploidMosaicViterbi(input: DiploidViterbiInput): DiploidViterbiResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('decodeDiploidMosaicViterbi requires an object.');
  const { H, B, haplotypeIds, blockKmerIds, hapBlockIdx } = validatePanel(input.haplotypeIds, input.blocks, PANGENOME_SAMPLER_CONSTANTS.maxViterbiHaplotypes);
  const { counts, lambda, lambda0, switchPenalty, model, r } = validateModelParams(input.sampleKmerCounts, input.expectedCoverage, input.errorRate, input.switchPenalty, input.model, input.dispersionR);
  const S = (H * (H + 1)) / 2;
  const pairU = new Int32Array(S); const pairV = new Int32Array(S);
  for (let u = 0, s = 0; u < H; u++) for (let v = u; v < H; v++, s++) { pairU[s] = u; pairV[s] = v; }
  let dpPrev = new Float64Array(S); let dpCurr = new Float64Array(S);
  const bestRowPrev = new Float64Array(H); const bestRowArg = new Int32Array(H);
  const back = new Int32Array(B * S); const emitTable: Float64Array[] = [];

  for (let b = 0; b < B; b++) {
    const kIds = blockKmerIds[b]; const M = kIds.length;
    const d1 = new Float64Array(M); const d2 = new Float64Array(M);
    let baseLL = 0;
    for (let m = 0; m < M; m++) {
      const y = counts.get(kIds[m]) ?? 0; const l0 = logCountPmf(y, lambda0, model, r);
      baseLL += l0; d1[m] = logCountPmf(y, lambda, model, r) - l0; d2[m] = logCountPmf(y, 2 * lambda, model, r) - l0;
    }
    const emit = new Float64Array(S); const hLists = hapBlockIdx[b];
    for (let s = 0; s < S; s++) {
      const a = hLists[pairU[s]]; const c = hLists[pairV[s]];
      let ll = baseLL; let i = 0; let j = 0;
      while (i < a.length && j < c.length) {
        if (a[i] === c[j]) { ll += d2[a[i++]]; j++; } else if (a[i] < c[j]) ll += d1[a[i++]]; else ll += d1[c[j++]];
      }
      while (i < a.length) ll += d1[a[i++]]; while (j < c.length) ll += d1[c[j++]];
      emit[s] = ll;
    }
    emitTable.push(emit);
    if (b === 0) { for (let s = 0; s < S; s++) { dpCurr[s] = emit[s]; back[s] = s; } }
    else {
      bestRowPrev.fill(-Infinity); bestRowArg.fill(0); let bestGlobal = -Infinity; let bestGlobalArg = 0;
      for (let s = 0; s < S; s++) {
        const val = dpPrev[s]; const u = pairU[s]; const v = pairV[s];
        if (val > bestRowPrev[u]) { bestRowPrev[u] = val; bestRowArg[u] = s; }
        if (val > bestRowPrev[v]) { bestRowPrev[v] = val; bestRowArg[v] = s; }
        if (val > bestGlobal) { bestGlobal = val; bestGlobalArg = s; }
      }
      const rowOff = b * S;
      for (let s = 0; s < S; s++) {
        const u = pairU[s]; const v = pairV[s]; let best = dpPrev[s]; let arg = s;
        const c1 = bestRowPrev[u] - switchPenalty; if (c1 > best) { best = c1; arg = bestRowArg[u]; }
        const c2 = bestRowPrev[v] - switchPenalty; if (c2 > best) { best = c2; arg = bestRowArg[v]; }
        const c3 = bestGlobal - 2 * switchPenalty; if (c3 > best) { best = c3; arg = bestGlobalArg; }
        dpCurr[s] = emit[s] + best; back[rowOff + s] = arg;
      }
    }
    const tmp = dpPrev; dpPrev = dpCurr; dpCurr = tmp;
  }
  let bestS = 0;
  for (let s = 1; s < S; s++) if (dpPrev[s] > dpPrev[bestS]) bestS = s;
  const states = new Int32Array(B); states[B - 1] = bestS;
  for (let b = B - 1; b > 0; b--) states[b - 1] = back[b * S + states[b]];
  let totalSwitches = 0;
  const pathIndices: (readonly [number, number])[] = [];
  const pathHaplotypeIds: (readonly [string, string])[] = [];
  const perBlockLL: number[] = [];
  for (let b = 0; b < B; b++) {
    const s = states[b]; const u = pairU[s]; const v = pairV[s];
    pathIndices.push(Object.freeze([u, v] as const));
    pathHaplotypeIds.push(Object.freeze([haplotypeIds[u], haplotypeIds[v]] as const));
    perBlockLL.push(z0(emitTable[b][s]));
    if (b > 0) {
      const ps = states[b - 1]; const pu = pairU[ps]; const pv = pairV[ps];
      if (u !== pu || v !== pv) totalSwitches += (u === pu || u === pv || v === pu || v === pv) ? 1 : 2;
    }
  }
  return Object.freeze({
    pathIndices: Object.freeze(pathIndices), pathHaplotypeIds: Object.freeze(pathHaplotypeIds),
    perBlockLogLikelihoods: Object.freeze(perBlockLL), totalLogLikelihood: z0(dpPrev[bestS]),
    totalSwitches, model, guard: PANGENOME_SAMPLER_GUARD,
  });
}

export function samplePersonalizedSubpanel(input: GreedySubpanelInput): GreedySubpanelResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('samplePersonalizedSubpanel requires an object.');
  const { H, B, haplotypeIds, blockKmerIds, hapBlockIdx } = validatePanel(input.haplotypeIds, input.blocks, PANGENOME_SAMPLER_CONSTANTS.maxHaplotypes);
  const { counts, lambda, lambda0, switchPenalty, model, r } = validateModelParams(input.sampleKmerCounts, input.expectedCoverage, input.errorRate, input.switchPenalty, input.model, input.dispersionR);
  const { targetK } = input;
  if (!Number.isInteger(targetK) || targetK < PANGENOME_SAMPLER_CONSTANTS.minGreedyK || targetK > PANGENOME_SAMPLER_CONSTANTS.maxGreedyK || targetK > H) {
    throw new RangeError(`targetK must be an integer in [${PANGENOME_SAMPLER_CONSTANTS.minGreedyK}, min(${PANGENOME_SAMPLER_CONSTANTS.maxGreedyK}, H=${H})].`);
  }
  const irrPen = checkFiniteRange(input.irrelevantVariantPenalty ?? PANGENOME_SAMPLER_CONSTANTS.defaultIrrelevantPenalty, 'irrelevantVariantPenalty', 0, 1e6, true);
  const blockY = blockKmerIds.map(ks => ks.map(k => counts.get(k) ?? 0));
  let totalPresent = 0;
  for (let b = 0; b < B; b++) for (const y of blockY[b]) if (y > 0) totalPresent++;
  const panelCopy = blockKmerIds.map(ks => new Int32Array(ks.length));
  const used = Array.from({ length: B }, () => new Uint8Array(H));
  const selectedTracks: (readonly number[])[] = []; const selectedTrackIds: (readonly string[])[] = [];
  const kCurve: GreedyKCurvePoint[] = []; let cumulativeSwitches = 0;

  for (let t = 1; t <= targetK; t++) {
    let dpPrev = new Float64Array(H); let dpCurr = new Float64Array(H); const back = new Int32Array(B * H);
    for (let b = 0; b < B; b++) {
      const yArr = blockY[b]; const cArr = panelCopy[b]; const hLists = hapBlockIdx[b];
      let bestPrev = -Infinity; let bestPrevH = 0;
      if (b > 0) for (let h = 0; h < H; h++) if (dpPrev[h] > bestPrev) { bestPrev = dpPrev[h]; bestPrevH = h; }
      for (let h = 0; h < H; h++) {
        if (used[b][h]) { dpCurr[h] = -Infinity; back[b * H + h] = bestPrevH; continue; }
        let gain = 0;
        for (const m of hLists[h]) {
          const y = yArr[m]; const c = cArr[m];
          gain += logCountPmf(y, (c + 1) * lambda, model, r) - logCountPmf(y, c === 0 ? lambda0 : c * lambda, model, r);
          if (c === 0 && y === 0) gain -= irrPen;
        }
        if (b === 0) { dpCurr[h] = gain; back[h] = h; }
        else {
          let best = dpPrev[h]; let arg = h;
          const swVal = bestPrev - switchPenalty; if (swVal > best) { best = swVal; arg = bestPrevH; }
          dpCurr[h] = gain + best; back[b * H + h] = arg;
        }
      }
      const tmp = dpPrev; dpPrev = dpCurr; dpCurr = tmp;
    }
    let bestH = 0;
    for (let h = 1; h < H; h++) if (dpPrev[h] > dpPrev[bestH]) bestH = h;
    const track = new Array<number>(B); track[B - 1] = bestH;
    for (let b = B - 1; b > 0; b--) track[b - 1] = back[b * H + track[b]];
    for (let b = 0; b < B; b++) {
      used[b][track[b]] = 1;
      for (const m of hapBlockIdx[b][track[b]]) panelCopy[b][m]++;
      if (b > 0 && track[b] !== track[b - 1]) cumulativeSwitches++;
    }
    selectedTracks.push(Object.freeze([...track]));
    selectedTrackIds.push(Object.freeze(track.map(h => haplotypeIds[h])));
    let totalLL = 0; let coveredPresent = 0; let coveredAbsent = 0; let totalCovered = 0;
    for (let b = 0; b < B; b++) {
      const yArr = blockY[b]; const cArr = panelCopy[b];
      for (let m = 0; m < yArr.length; m++) {
        const c = cArr[m]; const y = yArr[m];
        totalLL += logCountPmf(y, c === 0 ? lambda0 : c * lambda, model, r);
        if (c > 0) { totalCovered++; if (y > 0) coveredPresent++; else coveredAbsent++; }
      }
    }
    kCurve.push(Object.freeze({
      k: t, totalLogLikelihood: z0(totalLL), sampleKmerRecall: z0(totalPresent === 0 ? 1 : coveredPresent / totalPresent),
      irrelevantVariantFalsePathRate: z0(totalCovered === 0 ? 0 : coveredAbsent / totalCovered),
      switchCount: cumulativeSwitches, objectiveScore: z0(totalLL - irrPen * coveredAbsent),
    }));
  }
  let optimalK = 2; let bestObj = -Infinity;
  for (let i = 1; i < kCurve.length; i++) if (kCurve[i].objectiveScore > bestObj) { bestObj = kCurve[i].objectiveScore; optimalK = kCurve[i].k; }
  return Object.freeze({
    targetK, optimalK, selectedTracks: Object.freeze(selectedTracks),
    selectedTrackHaplotypeIds: Object.freeze(selectedTrackIds), kCurve: Object.freeze(kCurve),
    model, guard: PANGENOME_SAMPLER_GUARD,
  });
}

export function auditPanMixerPrivacy(input: PanMixerAuditInput): PanMixerAuditResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RangeError('auditPanMixerPrivacy requires an object.');
  if (input.syntheticOrBenchmarkPanelsOnly !== true) throw new RangeError('auditPanMixerPrivacy requires syntheticOrBenchmarkPanelsOnly: true.');
  const { H, B, blockKmerIds, hapBlockIdx } = validatePanel(input.haplotypeIds, input.blocks, PANGENOME_SAMPLER_CONSTANTS.maxHaplotypes);
  const budgets = input.obfuscationBudgets;
  if (!Array.isArray(budgets) || budgets.length === 0 || budgets.length > PANGENOME_SAMPLER_CONSTANTS.maxBudgets) {
    throw new RangeError(`obfuscationBudgets must contain 1..${PANGENOME_SAMPLER_CONSTANTS.maxBudgets} entries.`);
  }
  const maxAllowed = B * H; let maxBudget = 0;
  for (let i = 0; i < budgets.length; i++) {
    const m = budgets[i];
    if (!Number.isInteger(m) || m < 0 || m > maxAllowed) throw new RangeError(`obfuscationBudgets[${i}] must be in 0..${maxAllowed}.`);
    if (m > maxBudget) maxBudget = m;
  }
  const curLists: number[][][] = hapBlockIdx.map(bl => bl.map(hl => [...hl]));
  const kCounts: Int32Array[] = blockKmerIds.map(ks => new Int32Array(ks.length));
  const singCache = new Int32Array(B * H);
  let origDistinct = 0; let origTotalOcc = 0;
  const refreshBlockSing = (b: number): void => {
    const kc = kCounts[b]; const off = b * H;
    for (let h = 0; h < H; h++) {
      let s = 0; for (const m of curLists[b][h]) if (kc[m] === 1) s++;
      singCache[off + h] = s;
    }
  };
  for (let b = 0; b < B; b++) {
    for (let h = 0; h < H; h++) { origTotalOcc += curLists[b][h].length; for (const m of curLists[b][h]) kCounts[b][m]++; }
    for (let m = 0; m < kCounts[b].length; m++) if (kCounts[b][m] > 0) origDistinct++;
    refreshBlockSing(b);
  }
  const snapshotAt = (budget: number, appliedSwitches: number): PanMixerParetoPoint => {
    let singletonOcc = 0; let retainedDistinct = 0; let entropySum = 0;
    const hapSingletons = new Int32Array(H);
    for (let b = 0; b < B; b++) {
      const kc = kCounts[b]; for (let m = 0; m < kc.length; m++) if (kc[m] > 0) retainedDistinct++;
      const sigCounts = new Map<string, number>(); const off = b * H;
      for (let h = 0; h < H; h++) {
        const s = singCache[off + h]; singletonOcc += s; hapSingletons[h] += s;
        const sig = curLists[b][h].join(','); sigCounts.set(sig, (sigCounts.get(sig) ?? 0) + 1);
      }
      let hb = 0; for (const cnt of sigCounts.values()) { const p = cnt / H; hb -= p * Math.log2(p); }
      entropySum += hb;
    }
    let miaSum = 0; for (let h = 0; h < H; h++) miaSum += 1 - Math.exp(-hapSingletons[h]);
    return Object.freeze({
      budget, appliedSwitches,
      singletonKmerFraction: z0(origTotalOcc === 0 ? 0 : singletonOcc / origTotalOcc),
      meanBlockShannonEntropy: z0(entropySum / B),
      membershipInferenceAdvantageBound: z0(miaSum / H),
      utilityCoverageRetention: z0(origDistinct === 0 ? 1 : retainedDistinct / origDistinct),
    });
  };
  const uniqueBudgets = new Set(budgets); const byBudget = new Map<number, PanMixerParetoPoint>(); let applied = 0;
  if (uniqueBudgets.has(0)) byBudget.set(0, snapshotAt(0, 0));
  for (let step = 1; step <= maxBudget; step++) {
    let bestIdx = -1; let bestSing = 0;
    for (let idx = 0; idx < singCache.length; idx++) if (singCache[idx] > bestSing) { bestSing = singCache[idx]; bestIdx = idx; }
    if (bestSing === 0) {
      const terminal = snapshotAt(step, applied);
      for (const reqB of uniqueBudgets) {
        if (reqB >= step && !byBudget.has(reqB)) byBudget.set(reqB, Object.freeze({ ...terminal, budget: reqB }));
      }
      break;
    }
    const bestB = Math.floor(bestIdx / H); const bestH = bestIdx % H;
    const kc = kCounts[bestB]; const src = curLists[bestB][bestH]; const srcSet = new Set(src);
    let srcTwoCount = 0; for (const m of src) if (kc[m] === 2) srcTwoCount++;
    let peerH = -1; let peerScore = -1;
    for (let h = 0; h < H; h++) {
      if (h === bestH) continue;
      let shared = 0; let peerSing = 0; let matchedTwo = 0;
      for (const m of curLists[bestB][h]) {
        if (srcSet.has(m)) { shared++; if (kc[m] === 2) matchedTwo++; } if (kc[m] === 1) peerSing++; }
      if (matchedTwo < srcTwoCount) continue;
      if (shared * 2 + peerSing > peerScore) { peerScore = shared * 2 + peerSing; peerH = h; }
    }
    if (peerH >= 0) {
      for (const m of src) kc[m]--;
      curLists[bestB][bestH] = [...curLists[bestB][peerH]];
      for (const m of curLists[bestB][bestH]) kc[m]++;
    } else {
      const kept: number[] = []; for (const m of src) { if (kc[m] === 1) kc[m]--; else kept.push(m); }
      curLists[bestB][bestH] = kept;
    }
    refreshBlockSing(bestB);
    applied++;
    if (uniqueBudgets.has(step)) byBudget.set(step, snapshotAt(step, applied));
  }
  return Object.freeze({
    syntheticOrBenchmarkPanelsOnly: true, policyNoticeId: 'NON_CLINICAL_FDA_POLICY_NOTICE',
    benchmarkDisclaimer: PANMIXER_BENCHMARK_DISCLAIMER,
    paretoCurve: Object.freeze(budgets.map(b => byBudget.get(b)!)), guard: PANGENOME_SAMPLER_GUARD,
  });
}
