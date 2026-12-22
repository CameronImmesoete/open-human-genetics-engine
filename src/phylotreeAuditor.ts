import type { CitationRecord, ParsedRawGenome, RawGenomeVendor } from './types.js';
import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';
import { MAX_GENOME_LINES } from './genome.js';
import { normalizeMtDnaMacroClade, type MtDnaMacroClade } from './mtdna.js';
import {
  PHYLOTREE_MAX_INFLATED_BYTES,
  PHYLOTREE_PAYLOAD_SHA256,
  PHYLOTREE_SHARD_B64,
  PHYLOTREE_SHARD_MAGIC,
  PHYLOTREE_SHARD_META,
} from './phylotreeAuditorShard.js';

export { PHYLOTREE_MAX_INFLATED_BYTES, PHYLOTREE_PAYLOAD_SHA256, PHYLOTREE_SHARD_MAGIC, PHYLOTREE_SHARD_META };

const cit = (id: string, authors: string, year: number, title: string, journal: string, doi: string): CitationRecord => ({ id, authors, year, title, journal, doi, url: `https://doi.org/${doi}` });

export const PHYLOTREE_AUDITOR_CITATIONS: Readonly<Record<string, CitationRecord>> = (() => {
  const r = Object.create(null) as Record<string, CitationRecord>;
  r.andrews1999 = cit('andrews1999', 'Andrews, R. M., Kubacka, I., Chinnery, P. F., ..., & Howell, N.', 1999, 'Reanalysis and revision of the Cambridge reference sequence for human mitochondrial DNA', 'Nature Genetics', '10.1038/13779');
  r.vanoven2009 = cit('vanoven2009', 'van Oven, M., & Kayser, M.', 2009, 'Updated comprehensive phylogenetic tree of global human mitochondrial DNA variation', 'Human Mutation', '10.1002/humu.20921');
  r.vanoven2015 = cit('vanoven2015', 'van Oven, M.', 2015, 'PhyloTree Build 17: Growing the human mitochondrial DNA tree', 'Forensic Science International: Genetics Supplement Series', '10.1016/j.fsigss.2015.09.155');
  r.soares2009 = cit('soares2009', 'Soares, P., Ermini, L., Thomson, N., ..., & Richards, M. B.', 2009, 'Correcting for Purifying Selection: An Improved Human Mitochondrial Molecular Clock', 'The American Journal of Human Genetics', '10.1016/j.ajhg.2009.05.001');
  r.weissensteiner2016haplogrep2 = cit('weissensteiner2016haplogrep2', 'Weissensteiner, H., Pacher, D., Kloss-Brandstatter, A., ..., & Schonherr, S.', 2016, 'HaploGrep 2: mitochondrial haplogroup classification in the era of high-throughput sequencing', 'Nucleic Acids Research', '10.1093/nar/gkw233');
  r.schonherr2023haplogrep3 = cit('schonherr2023haplogrep3', 'Schonherr, S., Weissensteiner, H., Kronenberg, F., & Forer, L.', 2023, 'Haplogrep 3 - an interactive haplogroup classification and analysis platform', 'Nucleic Acids Research', '10.1093/nar/gkad284');
  r.briggs2007adna = cit('briggs2007adna', 'Briggs, A. W., Stenzel, U., Johnson, P. L. F., ..., & Paabo, S.', 2007, 'Patterns of damage in genomic DNA sequences from a Neandertal', 'Proceedings of the National Academy of Sciences', '10.1073/pnas.0704665104');
  return Object.freeze(r);
})();

export const PHYLOTREE_NON_CLINICAL_NOTICE =
  'Educational maternal phylogeny and ancient-DNA auditing only (MIT-licensed PhyloTree 17.3 rCRS backbone, 100% client-side, zero upload). Non-clinical; never evaluates disease pathogenicity.';

export const PHYLOTREE_EXCLUDED_HOTSPOTS: ReadonlySet<string> = new Set([
  '309.1C', '309.2C', '309.3C', '315.1C', '315.2C', '523d', '524d', '3107d',
  '16182C', '16183C', '16193.1C', '16193.2C', '16519C', '16519T', '16519A', '16519G',
]);

const MAX_CAP = 2 * 1024 * 1024;
const RCRS_LEN = 16569;
const RCRS_BYTES = Math.ceil(RCRS_LEN / 4);
const DEF_W = 10;
const REC_THRESH = 3.5;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const BASES: readonly ('A' | 'C' | 'G' | 'T')[] = ['A', 'C', 'G', 'T'];

export interface PhylotreeNode {
  readonly index: number;
  readonly name: string;
  readonly parentIndex: number;
  readonly depth: number;
  readonly macroClade: MtDnaMacroClade;
  readonly branchPolys: readonly string[];
  readonly expectedPolys: readonly string[];
  readonly expectedPosArray: readonly number[];
  readonly expectedWeightTotal: number;
  readonly reversionMarkers: readonly string[];
}
export interface PhylotreeIndelRule { readonly errorTokens: readonly string[]; readonly expectedTokens: readonly string[]; }
export interface PhylotreeBackbone {
  readonly meta: typeof PHYLOTREE_SHARD_META;
  readonly rcrsBytes: Uint8Array;
  readonly nodes: readonly PhylotreeNode[];
  readonly nodeByName: ReadonlyMap<string, PhylotreeNode>;
  readonly weights: ReadonlyMap<string, number>;
  readonly indelRules: readonly PhylotreeIndelRule[];
}
export interface ParsedRcrsVariants {
  readonly sampleId: string | null;
  readonly scoringVariants: readonly string[];
  readonly hotspotVariants: readonly string[];
  readonly referenceMatches: readonly string[];
  readonly ignoredTokens: readonly string[];
  readonly normalizedRulesApplied: readonly { readonly from: string; readonly to: string }[];
  readonly hsdRange?: string | null;
}
export interface RawGenomeMtExtraction {
  readonly vendor: RawGenomeVendor;
  readonly hasMtDna: boolean;
  readonly mtLinesScanned: number;
  readonly calledPositions: number;
  readonly variants: readonly string[];
  readonly assayedPositions: ReadonlySet<number>;
  readonly truncated: boolean;
  readonly note: string;
}
export interface VariantAuditEntry {
  readonly variant: string;
  readonly pos: number;
  readonly rcrsBase: string;
  readonly weight: number;
  readonly isHotspot: boolean;
  readonly isRecurrent: boolean;
  readonly deaminationType: 'C->T' | 'G->A' | null;
}
export interface AdnaDeaminationAudit {
  readonly totalDeaminationTransitions: number;
  readonly expectedDeaminationTransitions: readonly string[];
  readonly privateDeaminationTransitions: readonly VariantAuditEntry[];
  readonly privateExtraSnpCount: number;
  readonly privateDeaminationFraction: number;
  readonly riskLevel: 'low' | 'moderate' | 'high';
  readonly damageMaskedTopHaplogroup: string | null;
  readonly damageMaskedQuality: number | null;
  readonly callStableAfterDamageMask: boolean;
  readonly note: string;
}
export interface PhylotreeCandidateHit {
  readonly haplogroup: string;
  readonly macroClade: MtDnaMacroClade;
  readonly kulczynskiQuality: number;
  readonly unweightedKulczynski: number;
  readonly recallWeighted: number;
  readonly precisionWeighted: number;
  readonly foundCount: number;
  readonly expectedCount: number;
  readonly sampleCount: number;
  readonly foundExpected: readonly VariantAuditEntry[];
  readonly missingExpected: readonly VariantAuditEntry[];
  readonly privateExtra: readonly VariantAuditEntry[];
  readonly lineagePath: readonly string[];
  readonly reversionMarkersOnLineage: readonly string[];
}
export interface PhylotreeAuditOptions {
  readonly sampleId?: string;
  readonly assayedPositions?: ReadonlySet<number>;
  readonly rangePreset?: 'full' | 'hvr1' | 'hvr1_hvr2';
  readonly maxCandidates?: number;
}
export interface PhylotreeAuditResult {
  readonly sampleId: string;
  readonly treeVersion: string;
  readonly backboneBranchCount: number;
  readonly backboneResolutionNote: string;
  readonly rangeMode: 'full_mtgenome' | 'hvr1' | 'hvr1_hvr2' | 'microarray_assayed_mask';
  readonly assayedPositionCount: number;
  readonly parsedInput: ParsedRcrsVariants;
  readonly topHit: PhylotreeCandidateHit;
  readonly candidates: readonly PhylotreeCandidateHit[];
  readonly hotspotAudit: readonly VariantAuditEntry[];
  readonly recurrentMutationsAudit: readonly VariantAuditEntry[];
  readonly adnaDamageAudit: AdnaDeaminationAudit;
  readonly nonClinicalNotice: string;
  readonly citations: readonly CitationRecord[];
}

let cachedBackbone: PhylotreeBackbone | null = null;

function u32le(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

export function getRcrsBaseAt(rcrsBytes: Uint8Array, pos: number): 'A' | 'C' | 'G' | 'T' | 'N' {
  if (!Number.isInteger(pos) || pos < 1 || pos > RCRS_LEN) throw new RangeError(`Bad rCRS pos`);
  if (pos === 3107) return 'N';
  const i = pos - 1;
  return BASES[(rcrsBytes[i >>> 2] >>> ((i & 3) * 2)) & 3];
}
function polyPos(poly: string): number {
  let n = 0; let i = 0;
  while (i < poly.length) { const c = poly.charCodeAt(i) - 48; if (c < 0 || c > 9) break; n = n * 10 + c; i++; }
  return i > 0 ? n : 0;
}
export function isExcludedHotspotVariant(v: string): boolean {
  return PHYLOTREE_EXCLUDED_HOTSPOTS.has(v) || /^16519[ACGT]$/.test(v) || /^(?:309|315|16193)\.\d+C$/.test(v);
}
function resolveNodeMacro(nm: string): MtDnaMacroClade {
  const d = normalizeMtDnaMacroClade(nm); if (d) return d;
  if (!nm.includes("'")) return 'Other';
  const sg = nm.split("'"), f = normalizeMtDnaMacroClade(sg[0]); if (!f) return 'Other';
  const bL = sg[0].replace(/[a-z]+$/, ''), bD = sg[0].replace(/\d+$/, '');
  for (let i = 1; i < sg.length; i++) { const s = sg[i]; if (!s || normalizeMtDnaMacroClade(/^[A-Z]/.test(s) ? s : /^[a-z]/.test(s) ? `${bL}${s}` : `${bD}${s}`) !== f) return 'Other'; }
  return f;
}
function deamType(v: string, rcrs: Uint8Array): 'C->T' | 'G->A' | null {
  const m = v.match(/^(\d+)([ACGT])$/);
  const pos = m ? Number(m[1]) : 0;
  if (!m || pos < 1 || pos > RCRS_LEN || pos === 3107) return null;
  const ref = getRcrsBaseAt(rcrs, pos);
  return ref === 'C' && m[2] === 'T' ? 'C->T' : ref === 'G' && m[2] === 'A' ? 'G->A' : null;
}

export function decodePhylotreeShardPayload(payloadB64: string, maxB: number = PHYLOTREE_MAX_INFLATED_BYTES): PhylotreeBackbone {
  if (!Number.isInteger(maxB) || maxB <= 0 || maxB > MAX_CAP) throw new RangeError('Bad maxInflatedBytes');
  const b = inflateRawBase64(payloadB64, maxB);
  if (b.length < 16 || u32le(b, 0) !== PHYLOTREE_SHARD_MAGIC) throw new RangeError('Bad PT17 header');
  const rL = u32le(b, 4), tL = u32le(b, 8), wL = u32le(b, 12);
  if (rL !== RCRS_BYTES || 16 + rL + tL + wL > b.length) throw new RangeError('Bad PT17 lengths');
  const rB = b.slice(16, 16 + rL), tO = 16 + rL, wO = tO + tL, uO = wO + wL, ws = new Map<string, number>(), ir: PhylotreeIndelRule[] = [];
  for (const l of decodeUtf8Bytes(b.subarray(wO, uO)).split('\n')) {
    if (!l) continue; const t = l.indexOf('\t'), w = t > 0 ? Number(l.slice(t + 1)) : Number.NaN;
    if (t <= 0 || !Number.isFinite(w) || w <= 0 || w > 100) throw new RangeError('Bad PT17 weight');
    ws.set(l.slice(0, t), w / 10);
  }
  for (const l of decodeUtf8Bytes(b.subarray(uO)).split('\n')) {
    const t = l.indexOf('\t'); if (t <= 0) continue;
    const er = l.slice(0, t).split(/[\s,]+/).filter(Boolean), ex = l.slice(t + 1).split(/[\s,]+/).filter(Boolean);
    if (er.length && ex.length) ir.push({ errorTokens: er, expectedTokens: ex });
  }
  ir.sort((a, x) => x.errorTokens.length - a.errorTokens.length);
  const tT = decodeUtf8Bytes(b.subarray(tO, wO)), ls = tT ? tT.split('\n') : [];
  if (!ls.length) throw new RangeError('Empty PT17 tree');
  const ns: PhylotreeNode[] = new Array(ls.length), byN = new Map<string, PhylotreeNode>(), sts: Map<string, string>[] = new Array(ls.length), rvs: string[][] = new Array(ls.length);
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i], t1 = l.indexOf('\t'), t2 = t1 >= 0 ? l.indexOf('\t', t1 + 1) : -1;
    if (t1 <= 0 || t2 < 0) throw new RangeError('Bad PT17 row');
    const nm = l.slice(0, t1).replace(/\s+/g, ' ').trim(), pI = Number(l.slice(t1 + 1, t2));
    if (!nm || FORBIDDEN.has(nm) || !Number.isInteger(pI) || pI < -1 || pI >= i) throw new RangeError('Bad PT17 node');
    const bp = l.slice(t2 + 1).split(' ').filter(Boolean), st = pI >= 0 ? new Map(sts[pI]) : new Map<string, string>(), rv = pI >= 0 ? [...rvs[pI]] : [];
    for (const rw of bp) {
      const m = rw.match(/^(\d+)(.*)$/); if (!m) continue;
      const p = Number(m[1]), rs = m[2], rf = p >= 1 && p <= RCRS_LEN ? getRcrsBaseAt(rB, p) : '', cl = rs.replace(/!+$/, ''), sl = cl.startsWith('.') ? `${p}:${cl}` : String(p);
      if (rs.endsWith('!')) { rv.push(rw); if (cl === rf || !cl || st.get(sl) === `${p}${cl}`) st.delete(sl); else st.set(sl, `${p}${cl}`); }
      else if (rs === rf) st.delete(sl); else st.set(sl, rw);
    }
    sts[i] = st; rvs[i] = rv;
    const eP: string[] = [], eA: number[] = []; let eW = 0;
    for (const p of st.values()) if (!isExcludedHotspotVariant(p)) { eP.push(p); eA.push(polyPos(p)); eW += ws.get(p) ?? DEF_W; }
    const nd: PhylotreeNode = { index: i, name: nm, parentIndex: pI, depth: pI >= 0 ? ns[pI].depth + 1 : 0, macroClade: resolveNodeMacro(nm), branchPolys: bp, expectedPolys: eP, expectedPosArray: eA, expectedWeightTotal: eW, reversionMarkers: rv };
    ns[i] = nd; if (!byN.has(nm)) byN.set(nm, nd);
  }
  return { meta: PHYLOTREE_SHARD_META, rcrsBytes: rB, nodes: ns, nodeByName: byN, weights: ws, indelRules: ir };
}

export function loadPhylotreeBackbone(): PhylotreeBackbone {
  return (cachedBackbone ??= decodePhylotreeShardPayload(PHYLOTREE_SHARD_B64, PHYLOTREE_MAX_INFLATED_BYTES));
}

function normToken(rw: string): readonly string[] | null {
  const t = rw.trim().replace(/^["']|["']$/g, '').replace(/^m\./i, ''); if (!t) return null;
  let m = t.match(/^(\d+)-(\d+)(?:d|del)$/i);
  if (m) { const a = Number(m[1]), b = Number(m[2]); return a >= 1 && b >= a && b <= RCRS_LEN && b - a <= 20 ? Array.from({ length: b - a + 1 }, (_, k) => `${a + k}d`) : null; }
  m = t.match(/^(?:[ACGT])?(\d+)(?:[ACGT]?>([ACGT])|([ACGT])|(d|del|-)|\.(\d+|X)([ACGT]+)|(N))$/i);
  if (!m) return null;
  const p = Number(m[1]); if (p < 1 || p > RCRS_LEN) return null;
  return m[7] ? (p === 3106 ? ['3106N'] : null) : (m[2] || m[3]) ? [`${p}${(m[2] || m[3]).toUpperCase()}`] : m[4] ? [`${p}d`] : [`${p}.${m[5].toUpperCase()}${m[6].toUpperCase()}`];
}

function parseHsdRangeMask(rs: string | null | undefined): Set<number> | null {
  if (!rs) return null;
  const s = new Set<number>();
  for (const pt of rs.split(/[;,\s]+/)) {
    const m = pt.match(/^(\d+)-(\d+)$/); if (!m) continue;
    const a = Number(m[1]), b = Number(m[2]);
    if (a === 1 && b === RCRS_LEN) return null;
    if (a >= 1 && b >= a && b <= RCRS_LEN) for (let p = a; p <= b; p++) s.add(p);
  }
  return s.size > 0 && s.size < RCRS_LEN ? s : null;
}

export function parseRcrsVariantList(input: string | readonly string[], bb: PhylotreeBackbone = loadPhylotreeBackbone()): ParsedRcrsVariants {
  let sId: string | null = null, hR: string | null = null, tks: string[];
  if (Array.isArray(input)) tks = input.map(String);
  else {
    const t = String(input ?? '').trim();
    if (!t) return { sampleId: null, scoringVariants: [], hotspotVariants: [], referenceMatches: [], ignoredTokens: [], normalizedRulesApplied: [], hsdRange: null };
    const f = t.split(/\r?\n/).find(l => { const s = l.trim(); return s.length > 0 && s[0] !== '#' && !/^SampleID\t/i.test(s); }) ?? t;
    if (f.includes('\t') && /^\S+\t\d+-\d+/.test(f)) {
      const c = f.split('\t').map(x => x.trim()).filter(Boolean); sId = c[0] ?? null; hR = c[1] ?? null;
      tks = c.slice(c[2] && !/^\d/.test(c[2]) ? 3 : 2).flatMap(x => x.split(/[\s,;]+/)).filter(Boolean);
    } else tks = t.split(/\r?\n/).filter(l => !l.trim().startsWith('#')).join(' ').split(/[\s,;]+/).filter(Boolean);
  }
  const st = new Set<string>(), ig: string[] = [], nr: { from: string; to: string }[] = [], sc: string[] = [], hs: string[] = [], rm: string[] = [];
  for (const tk of tks) { const ex = normToken(tk); if (!ex) ig.push(tk); else for (const v of ex) st.add(v); }
  for (const r of bb.indelRules) if (r.errorTokens.every(e => st.has(e))) { for (const e of r.errorTokens) st.delete(e); for (const e of r.expectedTokens) st.add(e); nr.push({ from: r.errorTokens.join(' '), to: r.expectedTokens.join(' ') }); }
  for (const v of [...st].sort((a, b) => polyPos(a) - polyPos(b) || a.localeCompare(b))) {
    const sm = v.match(/^(\d+)([ACGT])$/);
    if (sm && Number(sm[1]) !== 3107 && getRcrsBaseAt(bb.rcrsBytes, Number(sm[1])) === sm[2]) { rm.push(v); continue; }
    (isExcludedHotspotVariant(v) ? hs : sc).push(v);
  }
  return { sampleId: sId, scoringVariants: sc, hotspotVariants: hs, referenceMatches: rm, ignoredTokens: ig, normalizedRulesApplied: nr, hsdRange: hR };
}

export function extractMtVariantsFromRawGenomeText(rawText: string, bb: PhylotreeBackbone = loadPhylotreeBackbone()): RawGenomeMtExtraction {
  if (typeof rawText !== 'string' || !rawText.length) return { vendor: 'unknown', hasMtDna: false, mtLinesScanned: 0, calledPositions: 0, variants: [], assayedPositions: new Set(), truncated: false, note: 'Empty genome.' };
  const isMt = (c: string) => /^(?:MT|M|26|CHRM|CHRMT)$/i.test(c.trim().replace(/^"|"$/g, ''));
  let vd: RawGenomeVendor = 'unknown', vcf = false, ln = 0, mL = 0, tr = false;
  const cd = new Map<number, string>(), ex = new Set<string>(), dA = new Set<number>(), N = rawText.length;
  for (let p = rawText.charCodeAt(0) === 0xfeff ? 1 : 0; p < N;) {
    if (ln >= MAX_GENOME_LINES) { tr = true; break; }
    let nl = rawText.indexOf('\n', p); if (nl === -1) nl = N;
    const s = rawText.slice(p, nl > p && rawText.charCodeAt(nl - 1) === 13 ? nl - 1 : nl).trim();
    p = nl + 1; ln++; if (!s) continue;
    if (s[0] === '#') {
      const lo = s.slice(0, 120).toLowerCase();
      if (lo.startsWith('##fileformat=vcf') || lo.startsWith('#chrom\tpos\tid\tref\talt')) { vcf = true; vd = 'wgs_vcf'; }
      else if (vd === 'unknown') vd = lo.includes('23andme') ? '23andme' : lo.includes('ancestrydna') ? 'ancestrydna' : (lo.includes('myheritage') || lo.includes('ftdna') || lo.includes('family tree dna')) ? 'myheritage_ftdna' : 'unknown';
      continue;
    }
    const dl = vcf || s.includes('\t') ? '\t' : s.includes(',') ? ',' : ' ', c = dl === ' ' ? s.split(/\s+/) : s.split(dl);
    if (vcf) {
      if (c.length < 10 || !isMt(c[0])) continue;
      mL++; const fl = c[6].trim(); if (fl && fl !== '.' && fl.toUpperCase() !== 'PASS') continue;
      const gi = c[8] === 'GT' || c[8].startsWith('GT:') ? 0 : c[8].split(':').indexOf('GT'); if (gi < 0) continue;
      const bp = Number(c[1]), gt = c[9].split(':')[gi] ?? '', gp = gt && !gt.includes('.') ? gt.split(/[\/|]/) : [];
      if (!Number.isInteger(bp) || bp < 1 || bp > RCRS_LEN || !gp.length || !gp.every(x => x === gp[0] && /^\d+$/.test(x))) continue;
      const rf = c[3].toUpperCase(), al = [rf, ...c[4].toUpperCase().split(',')][Number(gp[0])]; if (!al) continue;
      if (rf.length === 1 && /^[ACGT]$/.test(al)) cd.set(bp, al);
      else if (rf.length === 1 && al.length > 1 && al[0] === rf && /^[ACGT]+$/.test(al) && al.length <= 21) { cd.set(bp, rf); ex.add(`${bp}.1${al.slice(1)}`); }
      else if (rf.length > 1 && al.length === 1 && rf[0] === al && rf.length <= 21) for (let k = 1; k < rf.length && bp + k <= RCRS_LEN; k++) { ex.add(`${bp + k}d`); dA.add(bp + k); }
      continue;
    }
    if (c.length < 4 || !isMt(c[1])) continue;
    mL++; if (vd === 'unknown') vd = dl === ',' ? 'myheritage_ftdna' : c.length >= 5 ? 'ancestrydna' : 'generic_tsv';
    const bp = Number(c[2].trim().replace(/^"|"$/g, '')); if (!Number.isInteger(bp) || bp < 1 || bp > RCRS_LEN) continue;
    const a1 = c[3].trim().replace(/^"|"$/g, '').toUpperCase(); let b = '';
    if (c.length >= 5 && dl !== ',') {
      const a2 = c[4].trim().replace(/^"|"$/g, '').toUpperCase(), m1 = /^[0\-N]?$/.test(a1), m2 = /^[0\-N]?$/.test(a2);
      b = !m1 && !m2 ? (a1 === a2 && /^[ACGT]$/.test(a1) ? a1 : '') : !m1 && /^[ACGT]$/.test(a1) ? a1 : !m2 && /^[ACGT]$/.test(a2) ? a2 : '';
    } else b = /^[ACGT]$/.test(a1) ? a1 : a1.length === 2 && a1[0] === a1[1] && /^[ACGT]$/.test(a1[0]) ? a1[0] : '';
    if (b) cd.set(bp, b);
  }
  const vs: string[] = [...ex], aP = new Set<number>(dA);
  for (const [bp, b] of [...cd.entries()].sort((a, x) => a[0] - x[0])) { aP.add(bp); if (bp !== 3107 && getRcrsBaseAt(bb.rcrsBytes, bp) !== b) vs.push(`${bp}${b}`); }
  vs.sort((a, b) => polyPos(a) - polyPos(b) || a.localeCompare(b));
  const has = aP.size > 0;
  return { vendor: vd, hasMtDna: has, mtLinesScanned: mL, calledPositions: aP.size, variants: vs, assayedPositions: aP, truncated: tr, note: has ? `${vs.length} non-rCRS variant(s) across ${aP.size} chrMT sites.` : vd === 'ancestrydna' ? '5-column split-allele microarray exports omit chrMT; paste an rCRS variant list.' : 'No chrMT sites found.' };
}

function makeAudit(v: string, bb: PhylotreeBackbone): VariantAuditEntry {
  const pos = polyPos(v), isHotspot = isExcludedHotspotVariant(v), weight = isHotspot ? 0 : (bb.weights.get(v) ?? DEF_W);
  return { variant: v, pos, rcrsBase: pos >= 1 && pos <= RCRS_LEN ? getRcrsBaseAt(bb.rcrsBytes, pos) : '', weight, isHotspot, isRecurrent: !isHotspot && weight <= REC_THRESH, deaminationType: deamType(v, bb.rcrsBytes) };
}

const inPresetPos = (p: number, pr: 'full' | 'hvr1' | 'hvr1_hvr2') => pr === 'full' || (p >= 16024 && p <= 16569) || (pr === 'hvr1_hvr2' && p >= 1 && p <= 576);

function scoreTree(sSet: ReadonlySet<string>, bb: PhylotreeBackbone, mk: ReadonlySet<number> | null, pr: 'full' | 'hvr1' | 'hvr1_hvr2', mC: number): PhylotreeCandidateHit[] {
  const rs = mk !== null || pr !== 'full', ok = (p: number) => (!mk || mk.has(p)) && inPresetPos(p, pr),
    sA = rs ? [...sSet].filter(v => ok(polyPos(v))) : [...sSet], eS = new Set(sA), sW = sA.reduce((a, v) => a + (bb.weights.get(v) ?? DEF_W), 0),
    sc = bb.nodes.map(nd => {
      let eL = nd.expectedPolys, eW = nd.expectedWeightTotal, fn = 0, fW = 0;
      if (rs) { const f: string[] = []; eW = 0; for (let j = 0; j < nd.expectedPolys.length; j++) if (ok(nd.expectedPosArray[j])) { const py = nd.expectedPolys[j]; f.push(py); eW += bb.weights.get(py) ?? DEF_W; } eL = f; }
      for (const py of eL) if (eS.has(py)) { fn++; fW += bb.weights.get(py) ?? DEF_W; }
      const eN = eL.length, sN = sA.length, rc = eN ? (eW > 0 ? fW / eW : 0) : 1, pc = sN ? (sW > 0 ? fW / sW : 0) : 1,
        qW = !eN && !sN ? 1 : !eN || !sN ? 0.5 : 0.5 * (rc + pc), qU = !eN && !sN ? 1 : !eN || !sN ? 0.5 : 0.5 * (fn / eN + fn / sN);
      return { nd, qW, qU, rc, pc, fW, eN, fn, ms: eN - fn, eL };
    }).sort((a, b) => Math.abs(b.qW - a.qW) > 1e-9 ? b.qW - a.qW : Math.abs(b.fW - a.fW) > 1e-9 ? b.fW - a.fW : a.ms - b.ms || (rs && !a.eN && !b.eN ? a.nd.name.length - b.nd.name.length || a.nd.expectedPolys.length - b.nd.expectedPolys.length : a.nd.depth - b.nd.depth) || a.nd.name.localeCompare(b.nd.name));
  return sc.slice(0, mC).map(s => {
    const es = new Set(s.eL), fE: VariantAuditEntry[] = [], mE: VariantAuditEntry[] = [], lP: string[] = [];
    for (const p of s.eL) (eS.has(p) ? fE : mE).push(makeAudit(p, bb));
    for (let c = s.nd.index; c >= 0; c = bb.nodes[c].parentIndex) lP.unshift(bb.nodes[c].name);
    return { haplogroup: s.nd.name, macroClade: s.nd.macroClade, kulczynskiQuality: Number(s.qW.toFixed(6)), unweightedKulczynski: Number(s.qU.toFixed(6)), recallWeighted: Number(s.rc.toFixed(6)), precisionWeighted: Number(s.pc.toFixed(6)), foundCount: s.fn, expectedCount: s.eN, sampleCount: sA.length, foundExpected: fE, missingExpected: mE, privateExtra: sA.filter(p => !es.has(p)).map(p => makeAudit(p, bb)), lineagePath: lP, reversionMarkersOnLineage: s.nd.reversionMarkers };
  });
}

export function auditPhylotreeVariants(input: string | readonly string[], o: PhylotreeAuditOptions = {}): PhylotreeAuditResult {
  const pr = o.rangePreset ?? 'full', rM = o.maxCandidates ?? 5;
  if (pr !== 'full' && pr !== 'hvr1' && pr !== 'hvr1_hvr2') throw new RangeError('Bad rangePreset');
  if (typeof rM !== 'number' || !Number.isFinite(rM) || rM < 1) throw new RangeError('Bad maxCandidates');
  const bb = loadPhylotreeBackbone(), p = parseRcrsVariantList(input, bb), hM = !o.assayedPositions?.size && pr === 'full' ? parseHsdRangeMask(p.hsdRange) : null, mC = Math.max(1, Math.min(20, Math.round(rM)));
  let eP: 'full' | 'hvr1' | 'hvr1_hvr2' = pr, eM = o.assayedPositions?.size ? o.assayedPositions : hM;
  if (hM && pr === 'full') {
    if (hM.size === 546 && [...hM].every(x => x >= 16024 && x <= 16569)) { eP = 'hvr1'; eM = null; }
    else if (hM.size === 1122 && [...hM].every(x => (x >= 16024 && x <= 16569) || (x >= 1 && x <= 576))) { eP = 'hvr1_hvr2'; eM = null; }
  }
  const sS = new Set(p.scoringVariants), cs = scoreTree(sS, bb, eM, eP, mC), tH = cs[0],
    eD = tH.foundExpected.filter(e => e.deaminationType !== null).map(e => e.variant),
    pD = tH.privateExtra.filter(e => e.deaminationType !== null),
    pN = tH.privateExtra.filter(e => /^\d+[ACGT]$/.test(e.variant)).length, pF = pN > 0 ? pD.length / pN : 0;
  let rL: AdnaDeaminationAudit['riskLevel'] = pD.length >= 3 || (pD.length >= 2 && pF >= 0.6) ? 'high' : pD.length >= 1 ? 'moderate' : 'low',
    mH: string | null = null, mQ: number | null = null, st = true, tN = '';
  let mS = sS;
  if (pD.length) {
    const ns = new Set(sS); for (const d of pD) ns.delete(d.variant); mS = ns;
    const mh = scoreTree(mS, bb, eM, eP, 1)[0]; mH = mh.haplogroup; mQ = mh.kulczynskiQuality; st = mH === tH.haplogroup;
  }
  if (st && (tH.missingExpected.length > 0 || tH.foundCount <= 1)) {
    const tn = bb.nodeByName.get(tH.haplogroup), tf = tn ? tH.foundExpected.filter(e => tn.branchPolys.includes(e.variant)) : [], td = tf.filter(e => e.deaminationType !== null);
    if (tf.length && td.length === tf.length) {
      const ns = new Set(mS); for (const d of td) ns.delete(d.variant);
      const mh = scoreTree(ns, bb, eM, eP, 1)[0];
      if (mh.haplogroup !== tH.haplogroup) { mH = mh.haplogroup; mQ = mh.kulczynskiQuality; st = false; if (rL === 'low') rL = 'moderate'; tN = `Terminal C->T/G->A (${td.map(d => d.variant).join(', ')}) shifts call to ${mH} (Q=${mQ.toFixed(3)}).`; }
    }
  }
  return {
    sampleId: o.sampleId?.trim() || p.sampleId || 'mtDNA_Sample', treeVersion: bb.meta.treeVersion,
    backboneBranchCount: bb.nodes.length, backboneResolutionNote: `${bb.nodes.length}-branch MIT PhyloTree 17.3 rCRS-rooted (H2a2a1) backbone (full tree: 5,435 branches).`,
    rangeMode: eP !== 'full' ? eP : eM ? 'microarray_assayed_mask' : 'full_mtgenome',
    assayedPositionCount: eM ? (eP === 'full' ? eM.size : [...eM].filter(x => inPresetPos(x, eP)).length) : eP === 'hvr1' ? 546 : eP === 'hvr1_hvr2' ? 1122 : RCRS_LEN,
    parsedInput: p, topHit: tH, candidates: cs, hotspotAudit: p.hotspotVariants.map(v => makeAudit(v, bb)),
    recurrentMutationsAudit: [...tH.foundExpected, ...tH.privateExtra].filter(e => e.isRecurrent),
    adnaDamageAudit: {
      totalDeaminationTransitions: eD.length + pD.length, expectedDeaminationTransitions: eD, privateDeaminationTransitions: pD,
      privateExtraSnpCount: pN, privateDeaminationFraction: Number(pF.toFixed(4)), riskLevel: rL, damageMaskedTopHaplogroup: mH, damageMaskedQuality: mQ, callStableAfterDamageMask: st,
      note: tN || (pD.length ? `${pD.length} private C->T/G->A (${(pF * 100).toFixed(0)}%); masked=${mH} (Q=${mQ?.toFixed(3)}, stable=${String(st)}).` : 'Zero private C->T/G->A transitions (low aDNA damage risk).'),
    },
    nonClinicalNotice: PHYLOTREE_NON_CLINICAL_NOTICE, citations: Object.values(PHYLOTREE_AUDITOR_CITATIONS),
  };
}

export function auditPhylotreeFromRawGenome(rawGenomeText: string, o: Omit<PhylotreeAuditOptions, 'assayedPositions'> & { readonly parsedGenome?: ParsedRawGenome } = {}): { readonly extraction: RawGenomeMtExtraction; readonly audit: PhylotreeAuditResult | null } {
  const extraction = extractMtVariantsFromRawGenomeText(rawGenomeText, loadPhylotreeBackbone());
  return { extraction, audit: extraction.hasMtDna ? auditPhylotreeVariants(extraction.variants, { ...o, sampleId: o.sampleId ?? `raw_genome_${o.parsedGenome?.vendor ?? extraction.vendor}`, assayedPositions: extraction.assayedPositions }) : null };
}
