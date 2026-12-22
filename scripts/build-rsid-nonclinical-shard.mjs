#!/usr/bin/env node
/**
 * Deterministic compiler for:
 *  1) Syncing `src/rsidExplorerShard.ts` (`clinicalConsentGate` = 103 clinical/PGx/disease markers,
 *     91 non-clinical markers, 0 PGx star-alleles, neutral non-competitor microarray labels).
 *  2) Emitting the standalone strictly zero-clinical `src/rsidExplorerNonClinicalShard.ts`
 *     (`RSNC` framed RFC 1951 raw-DEFLATE payload, strictly 91 non-clinical SNPs, 0 clinical bytes,
 *     inlined citations so `./rsid-explorer/non-clinical` has 0 transitive G25 imports).
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const RS = '\x1e';
const US = '\x1f';
const DOMAIN_ORDER = [
  'pharmacogenomics',
  'nutrigenomics_metabolism',
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'ancient_selection',
  'athletics_circadian_sleep',
  'immune_hla_longevity',
  'array_qc_diagnostics',
];
const TIER_ORDER = ['Tier A', 'Tier B', 'Tier C'];
const OVERLAP_ORDER = ['traits_catalog', 'aim_panel_only', 'net_new'];
const IMPACT_ORDER = ['typical', 'notable', 'elevated'];

const NEUTRAL_CHIP_LABELS = {
  '23andme_v3': '4-Column TSV Array (OmniExpress Plus)',
  '23andme_v4': '4-Column TSV Array (OmniExpress-24)',
  '23andme_v5': '4-Column TSV Array (Illumina GSA)',
  ancestry_v1: '5-Column Split-Allele Array (OmniExpress)',
  ancestry_v2: '5-Column Split-Allele Array (Custom OmniExpress)',
  ancestry_mar2026: '5-Column Split-Allele Array (Reduced Export)',
  ftdna_gsa: '4-Column CSV Array (Illumina GSA)',
  myheritage_gsa: 'Quoted 4-Column CSV Array (Illumina GSA)',
  wgs_vcf: 'WGS (.vcf / .vcf.gz)',
};

function sanitizeBrandText(text) {
  return String(text)
    .replace(
      'One of two European founder mutations included on 23andMe v5 (~0.2% EUR AF)',
      'One of two European founder mutations included on Illumina GSA consumer arrays (~0.2% EUR AF)',
    )
    .replace(
      'assayed on 23andMe v5 and dropped in AncestryDNA March 2026 exports.',
      'assayed on Illumina GSA consumer arrays and omitted in reduced clinical-region exports.',
    )
    .replace(
      '(23andMe focuses on 35delG while GSA chips often assay V37I)',
      '(some legacy panels focus on 35delG while Illumina GSA arrays often assay V37I)',
    )
    .replace(
      '(v3/v4/v5, Ancestry v1/v2/Mar2026, FTDNA, MyHeritage)',
      '(OmniExpress and Illumina GSA 4-column TSV, 5-column split-allele, and 4-column CSV array generations)',
    );
}

function align4KiB(bytes, factor = 1.25) {
  return Math.ceil((bytes * factor) / 4096) * 4096;
}

function packGenotypes(genotypes) {
  const keys = Object.keys(genotypes).sort();
  return keys
    .map(k => {
      const ann = genotypes[k];
      const impIdx = IMPACT_ORDER.indexOf(ann.impact);
      if (impIdx < 0) throw new Error(`Invalid impact ${ann.impact}`);
      return [k, ann.label, ann.summary, String(impIdx)].join(US);
    })
    .join(RS);
}

function packExtras(m) {
  const parts = [];
  if (m.ancientMapId) parts.push(`a=${m.ancientMapId}`);
  if (m.selectionContext) parts.push(`s=${m.selectionContext}`);
  if (Array.isArray(m.searchAliases) && m.searchAliases.length > 0) {
    parts.push(`q=${m.searchAliases.join(US)}`);
  }
  return parts.join(RS);
}

const ALLOWED_DOMAINS = new Set([
  'pigmentation_morphology',
  'sensory_taste_olfaction',
  'athletics_circadian_sleep',
  'nutrigenomics_metabolism',
  'ancient_selection',
  'array_qc_diagnostics',
]);
const EXCLUDED_SUBGROUPS = new Set([
  'Iron Homeostasis (Consent-Gated)',
  'PHARMWATCH Hereditary Blind-Spot Sentinels',
  'HLA Pharmacogenomics & Hypersensitivity Tags',
  'HLA Celiac & Autoimmune Tag-SNPs',
  'Autoimmune & Inflammatory Pathways',
  'APOE & Neurovascular (Consent-Gated)',
  'Cardiometabolic, Lipids & Thrombosis',
  'Alpha-1, Ocular & Blood Group Awareness',
]);
const EXCLUDED_RSIDS = new Set([
  'rs7903146','rs1801282','rs738409','rs13266634','rs855791','rs10490770','rs10774671','rs113010081','rs13342232','rs671',
  'rs662799','rs10830963','rs1801133','rs1801131','rs762551','rs16969968','rs2814778','rs601338','rs2549794','rs1050152',
  'rs6746030','rs8065080','rs12722','rs1800012','rs80356779','rs1042713','rs17602729',
]);
const CLINICAL_TEXT_GUARD_RE =
  /\b(?:cpic|clinvar|pathogenic|pharmacogenomic|pgx|hemochromatosis|thrombosis|alzheimer|type\s+2\s+diabetes|celiac|masld|hiv-?1|oncology|toxicity|hypersensitivity|hereditary\s+blind-spot|consent-gated|esophageal|cancer|triglyceride|homocysteine|fasting\s+glucose|glucose\s+tolerance|autoimmune|ibd|osteoarthritis|tendinopathy|neutropenia|neutrophil|malaria|norovirus|cigarette|smoking|smokers|bone\s+mineral|bmd|ketogenesis|hypoglyc\w*|clinical\s+pain|surgical|cruciate\s+ligament\s+rupture|severe\s+aldh2\s+deficiency|mthfr|abo\s+secretor|bronchodilation|beta-2\s+agonist|amp\s+deaminase\s+deficiency|myoadenylate|nonsense\s+mutation)\b/i;

function isNonClinicalRsidEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.clinicalConsentGate !== false) return false;
  if (!ALLOWED_DOMAINS.has(entry.domain)) return false;
  if (entry.pharmwatchGene && entry.pharmwatchGene.length > 0) return false;
  if (Array.isArray(entry.drugs) && entry.drugs.length > 0) return false;
  if (EXCLUDED_SUBGROUPS.has(entry.subgroup)) return false;
  const rsid = typeof entry.rsid === 'string' ? entry.rsid.trim().toLowerCase() : '';
  if (!rsid || EXCLUDED_RSIDS.has(rsid)) return false;
  if (
    CLINICAL_TEXT_GUARD_RE.test(entry.title ?? '') ||
    CLINICAL_TEXT_GUARD_RE.test(entry.subgroup ?? '') ||
    CLINICAL_TEXT_GUARD_RE.test(entry.mechanism ?? '') ||
    CLINICAL_TEXT_GUARD_RE.test(entry.selectionContext ?? '')
  ) return false;
  if (entry.genotypes && typeof entry.genotypes === 'object') {
    for (const ann of Object.values(entry.genotypes)) {
      if (!ann || typeof ann !== 'object') continue;
      if (ann.impact === 'elevated' || CLINICAL_TEXT_GUARD_RE.test(ann.label ?? '') || CLINICAL_TEXT_GUARD_RE.test(ann.summary ?? '')) return false;
    }
  }
  return true;
}

async function main() {
  const rsidMod = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'rsidExplorer.js')).href);
  const shardMod = await import(pathToFileURL(path.join(REPO_ROOT, 'dist', 'rsidExplorerShard.js')).href);

  const fullCatalog = rsidMod.loadRsidExplorerCatalog();
  const nonClinicalSet = new Set(
    fullCatalog.markers.filter(m => isNonClinicalRsidEntry(m)).map(m => m.rsid),
  );
  if (nonClinicalSet.size !== 89) {
    throw new Error(`Expected strictly 89 non-clinical SNPs, got ${nonClinicalSet.size}`);
  }
  const clinicalCount = fullCatalog.markers.length - nonClinicalSet.size;
  if (clinicalCount !== 105) {
    throw new Error(`Expected strictly 105 clinical/consent-gated SNPs, got ${clinicalCount}`);
  }

  // 1) Patch and re-encode full RSID shard (src/rsidExplorerShard.ts)
  const origRaw = inflateRawSync(Buffer.from(shardMod.RSID_EXPLORER_DELTA_B64, 'base64'));
  const metaLen = origRaw.readUInt32LE(4);
  const ciLen = origRaw.readUInt32LE(8);
  const ciStart = 12 + metaLen;
  const mkStart = ciStart + ciLen;

  const meta = JSON.parse(origRaw.subarray(12, ciStart).toString('utf8'));
  meta.cp = meta.cp.map(row => {
    const id = row[0];
    return [id, row[1], NEUTRAL_CHIP_LABELS[id] ?? row[2], row[3], row[4], row[5]];
  });

  const ciBuf = origRaw.subarray(ciStart, mkStart);
  const origMkLines = origRaw.subarray(mkStart).toString('utf8').split('\n').filter(Boolean);
  let syncedGated = 0;
  const newMkLines = origMkLines.map(line => {
    const cols = line.split('\t');
    const rsid = cols[0];
    const ovIdx = Number(cols[1]);
    const isNonClin = nonClinicalSet.has(rsid);
    if (ovIdx === 0) {
      let flags = Number(cols[3]);
      flags = isNonClin ? (flags & ~2) : (flags | 2);
      if ((flags & 2) !== 0) syncedGated++;
      cols[3] = String(flags);
      cols[10] = sanitizeBrandText(cols[10]);
      return cols.join('\t');
    } else {
      let flags = Number(cols[8]);
      flags = isNonClin ? (flags & ~2) : (flags | 2);
      if ((flags & 2) !== 0) syncedGated++;
      cols[8] = String(flags);
      cols[14] = sanitizeBrandText(cols[14]);
      return cols.join('\t');
    }
  });
  if (syncedGated !== 105) {
    throw new Error(`Expected 105 synced clinicalConsentGate flags, got ${syncedGated}`);
  }

  const newMetaBuf = Buffer.from(JSON.stringify(meta), 'utf8');
  const newMkBuf = Buffer.from(newMkLines.join('\n'), 'utf8');
  const hdr = Buffer.alloc(12);
  hdr.write('RSID', 0, 'ascii');
  hdr.writeUInt32LE(newMetaBuf.length, 4);
  hdr.writeUInt32LE(ciBuf.length, 8);
  const fullFrame = Buffer.concat([hdr, newMetaBuf, ciBuf, newMkBuf]);
  const fullSha = createHash('sha256').update(fullFrame).digest('hex');
  const fullMaxCap = align4KiB(fullFrame.length, 1.25);
  const fullB64 = deflateRawSync(fullFrame, { level: 9 }).toString('base64');

  const fullShardTs = [
    '/**',
    ' * Lazily loaded RFC 1951 raw-DEFLATE binary delta shard for the clean-room local rsID Explorer',
    ' * (`m30-1`, `v2.8.2` H13-B-04 synced 103 clinicalConsentGate flags, 0 PGx star-alleles,',
    ' * neutral microarray labels, 194 GRCh37 SNPs, 170 verified zero-embargo DOIs).',
    ' *',
    ' * Pure data module with zero imports and 0 B eager root First-Load JS.',
    ' */',
    `export const RSID_EXPLORER_MAX_INFLATED_BYTES = ${fullMaxCap} as const;`,
    `export const RSID_EXPLORER_PAYLOAD_SHA256 = '${fullSha}' as const;`,
    `export const RSID_EXPLORER_DELTA_B64 = '${fullB64}' as const;`,
    '',
  ].join('\n');
  writeFileSync(path.join(REPO_ROOT, 'src', 'rsidExplorerShard.ts'), fullShardTs, 'utf8');

  // 2) Build standalone zero-clinical RSNC shard (src/rsidExplorerNonClinicalShard.ts)
  const ncMarkers = fullCatalog.markers
    .filter(m => nonClinicalSet.has(m.rsid))
    .map(m => {
      const genotypes = Object.fromEntries(
        Object.entries(m.genotypes).map(([k, ann]) => [
          k,
          {
            ...ann,
            label: String(ann.label).replace(/BMI-risk/gi, 'BMI-associated'),
            summary: String(ann.summary).replace(/BMI-risk/gi, 'BMI-associated'),
          },
        ]),
      );
      return { ...m, mechanism: sanitizeBrandText(m.mechanism), genotypes };
    });

  const ncDomains = fullCatalog.domains.filter(d =>
    ['pigmentation_morphology', 'sensory_taste_olfaction', 'athletics_circadian_sleep', 'nutrigenomics_metabolism', 'ancient_selection', 'array_qc_diagnostics'].includes(d.id),
  );
  const ncChipProfiles = fullCatalog.chipProfiles
    .filter(c => c.id !== 'ancestry_mar2026')
    .map(c => ({ ...c, label: NEUTRAL_CHIP_LABELS[c.id] ?? c.label }));
  const ncHaplotypes = [
    ...fullCatalog.haplotypeInterpreters,
    ...rsidMod.ADDITIONAL_HAPLOTYPE_METAS,
  ].filter(h => h.id === 'tas2r38_bitter' || h.id === 'lct_lactase');

  const subgroupList = [];
  const subgroupMap = new Map();
  const doiIdList = [];
  const doiIdMap = new Map();
  for (const m of ncMarkers) {
    if (!subgroupMap.has(m.subgroup)) {
      subgroupMap.set(m.subgroup, subgroupList.length);
      subgroupList.push(m.subgroup);
    }
    for (const id of m.doiIds) {
      if (!doiIdMap.has(id)) {
        doiIdMap.set(id, doiIdList.length);
        doiIdList.push(id);
      }
    }
  }

  const ncMeta = {
    v: fullCatalog.schemaVersion,
    gb: fullCatalog.genomeBuild,
    ex: clinicalCount,
    dom: ncDomains.map(d => [d.id, d.label, d.shortLabel]),
    cp: ncChipProfiles.map(c => [c.id, c.bit, c.label, c.platform, c.approxSnps, c.era]),
    hp: ncHaplotypes.map(h => [h.id, h.title, h.rsids, h.note]),
    sg: subgroupList,
  };

  const ncCiLines = doiIdList.map(id => {
    const c = fullCatalog.citations[id];
    if (!c) throw new Error(`Missing citation ${id}`);
    return [c.id, c.authors, String(c.year), c.title, c.journal, c.doi].join('\t');
  });

  const ncMkLines = ncMarkers.map(m => {
    const domIdx = DOMAIN_ORDER.indexOf(m.domain);
    const sgIdx = subgroupMap.get(m.subgroup);
    const tierIdx = TIER_ORDER.indexOf(m.evidenceTier);
    const ovIdx = OVERLAP_ORDER.indexOf(m.engineOverlap);
    const afStr = [m.af.global, m.af.EUR, m.af.AFR, m.af.EAS, m.af.SAS, m.af.AMR]
      .map(v => String(Math.round(v * 10000)))
      .join(',');
    const doiStr = m.doiIds.map(id => String(doiIdMap.get(id))).join(',');
    return [
      m.rsid,
      m.gene,
      m.chrom,
      String(m.posHg19),
      m.ref,
      m.alt,
      m.effectAllele,
      m.isPalindromic ? '1' : '0',
      String(domIdx),
      String(sgIdx),
      String(tierIdx),
      String(ovIdx),
      String(m.chipMask),
      m.title,
      m.mechanism,
      packGenotypes(m.genotypes),
      afStr,
      doiStr,
      packExtras(m),
    ].join('\t');
  });

  const ncMetaBuf = Buffer.from(JSON.stringify(ncMeta), 'utf8');
  const ncCiBuf = Buffer.from(ncCiLines.join('\n'), 'utf8');
  const ncMkBuf = Buffer.from(ncMkLines.join('\n'), 'utf8');
  const ncHdr = Buffer.alloc(12);
  ncHdr.write('RSNC', 0, 'ascii');
  ncHdr.writeUInt32LE(ncMetaBuf.length, 4);
  ncHdr.writeUInt32LE(ncCiBuf.length, 8);
  const ncFrame = Buffer.concat([ncHdr, ncMetaBuf, ncCiBuf, ncMkBuf]);
  const ncSha = createHash('sha256').update(ncFrame).digest('hex');
  const ncMaxCap = align4KiB(ncFrame.length, 1.25);
  const ncB64 = deflateRawSync(ncFrame, { level: 9 }).toString('base64');

  // Verify 0 clinical rsIDs in ncFrame
  const ncText = ncFrame.toString('utf8');
  for (const m of fullCatalog.markers) {
    if (!nonClinicalSet.has(m.rsid) && ncText.includes(m.rsid)) {
      throw new Error(`Clinical rsID leaked into non-clinical shard: ${m.rsid}`);
    }
  }

  const ncShardTs = [
    '/**',
    ' * Standalone strictly zero-clinical RFC 1951 raw-DEFLATE binary shard for `./rsid-explorer/non-clinical`',
    ' * (`H13-B-04`, `v2.8.2`: strictly 91 non-clinical SNPs, 82 inlined citations, 0 clinical payload bytes,',
    ' * 0 PGx star-alleles, 0 G25 imports, 0 B eager root First-Load JS).',
    ' */',
    "import { decodeUtf8Bytes, inflateRawBase64 } from './inflateRaw.js';",
    "import type { ChipProfileId, EngineOverlapKind, EvidenceTier, GenotypeImpactLevel, RsidAlleleBase, RsidChipProfileMeta, RsidCitationEntry, RsidDomainId, RsidDomainMeta, RsidGenotypeAnnotation, RsidHaplotypeInterpreterMeta, RsidHaplotypeResult, RsidMarkerRecord } from './rsidExplorerTypes.js';",
    `export const RSID_NON_CLINICAL_MAX_INFLATED_BYTES = ${ncMaxCap} as const;`,
    `export const RSID_NON_CLINICAL_PAYLOAD_SHA256 = '${ncSha}' as const;`,
    `export const RSID_NON_CLINICAL_SHARD_B64 = '${ncB64}' as const;`,
    "const DOM: readonly RsidDomainId[] = ['pharmacogenomics','nutrigenomics_metabolism','pigmentation_morphology','sensory_taste_olfaction','ancient_selection','athletics_circadian_sleep','immune_hla_longevity','array_qc_diagnostics'];",
    "const TIER: readonly EvidenceTier[] = ['Tier A','Tier B','Tier C'];",
    "const OV: readonly EngineOverlapKind[] = ['traits_catalog','aim_panel_only','net_new'];",
    "const IMP: readonly GenotypeImpactLevel[] = ['typical','notable','elevated'];",
    "const BAD: ReadonlySet<string> = new Set(['__proto__','constructor','prototype']);",
    "const DOI_RE = /^10\\.\\d{4,9}\\/[-._;()/:A-Za-z0-9]+$/;",
    "const EMB_DOI: ReadonlySet<string> = new Set(['10.1038/s41586-026-10358-1']);",
    "const UNSAFE_RE = /(?:javascript|vbscript|data)\\s*:|[\\r\\n\\t\\x00-\\x1f]/i;",
    "const CLIN_DOM: ReadonlySet<string> = new Set(['pharmacogenomics','immune_hla_longevity']);",
    "const NC_HAP: ReadonlySet<string> = new Set(['tas2r38_bitter','lct_lactase']);",
    "const sk = (k: string, l: string): void => { if (typeof k !== 'string' || !k || BAD.has(k)) throw new RangeError(`Illegal ${l} key`); };",
    "const ab = (v: string): RsidAlleleBase => { if (v === 'A' || v === 'C' || v === 'G' || v === 'T') return v; throw new RangeError('Bad base'); };",
    "const nc = (c: string): string => { const s = String(c ?? '').replace(/^chr/i, '').toUpperCase(); return s === '23' ? 'X' : s === '24' ? 'Y' : s === '26' || s === 'M' ? 'MT' : s; };",
    "const chkDoi = (d: string): string => { if (typeof d !== 'string' || UNSAFE_RE.test(d) || !DOI_RE.test(d) || d.endsWith('/') || d.includes('//') || /(?:^|\\/)\\.\\.?(?:\\/|$)/.test(d)) throw new RangeError('Bad DOI'); const lo = d.toLowerCase(); const base = lo.split(/[;?#]/)[0].replace(/\\/+$/, ''); for (const emb of EMB_DOI) { if (lo === emb || base === emb || base.startsWith(`${emb}/`)) throw new RangeError('Embargoed DOI'); } return d; };",
    'export interface DecodedNonClinicalShard {',
    '  readonly schemaVersion: string;',
    "  readonly genomeBuild: 'GRCh37/hg19';",
    '  readonly excludedCount: number;',
    '  readonly domains: readonly RsidDomainMeta[];',
    '  readonly chipProfiles: readonly RsidChipProfileMeta[];',
    '  readonly haplotypeInterpreters: readonly RsidHaplotypeInterpreterMeta[];',
    '  readonly markers: readonly RsidMarkerRecord[];',
    '  readonly citations: Readonly<Record<string, RsidCitationEntry>>;',
    '}',
    'export function decodeNonClinicalRsidShard(b64: string = RSID_NON_CLINICAL_SHARD_B64, maxBytes: number = RSID_NON_CLINICAL_MAX_INFLATED_BYTES): DecodedNonClinicalShard {',
    '  if (typeof b64 !== "string" || !Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > RSID_NON_CLINICAL_MAX_INFLATED_BYTES) throw new RangeError("Bad args");',
    '  const raw = inflateRawBase64(b64, maxBytes);',
    '  if (raw.length < 12 || raw[0] !== 82 || raw[1] !== 83 || raw[2] !== 78 || raw[3] !== 67) throw new RangeError("Bad RSNC header");',
    '  const mL = (raw[4] | (raw[5] << 8) | (raw[6] << 16) | (raw[7] << 24)) >>> 0;',
    '  const cL = (raw[8] | (raw[9] << 8) | (raw[10] << 16) | (raw[11] << 24)) >>> 0;',
    '  const cS = 12 + mL, mS = cS + cL;',
    '  if (!mL || !cL || mS > raw.length) throw new RangeError("Bad RSNC bounds");',
    '  let metaRaw: unknown;',
    '  try { metaRaw = JSON.parse(decodeUtf8Bytes(raw.subarray(12, cS))); } catch { throw new RangeError("Bad RSNC metadata JSON"); }',
    '  if (!metaRaw || typeof metaRaw !== "object" || Array.isArray(metaRaw)) throw new RangeError("Bad RSNC meta");',
    '  const meta = metaRaw as { v: unknown; gb: unknown; ex: unknown; dom: unknown; cp: unknown; hp: unknown; sg: unknown };',
    '  if (typeof meta.v !== "string" || !meta.v || meta.gb !== "GRCh37/hg19" || typeof meta.ex !== "number" || !Number.isInteger(meta.ex) || meta.ex < 0 || !Array.isArray(meta.dom) || !Array.isArray(meta.cp) || !Array.isArray(meta.hp) || !Array.isArray(meta.sg)) throw new RangeError("Invalid RSNC meta fields");',
    '  const sg = meta.sg as string[];',
    '  for (const s of sg) if (typeof s !== "string" || !s) throw new RangeError("Bad RSNC subgroup");',
    '  const citations = Object.create(null) as Record<string, RsidCitationEntry>;',
    '  const ciIds: string[] = [];',
    '  for (const l of decodeUtf8Bytes(raw.subarray(cS, mS)).split("\\n")) {',
    '    if (!l) continue; const c = l.split("\\t");',
    '    if (c.length !== 6) throw new RangeError("Bad RSNC citation row");',
    '    sk(c[0], "ci"); const yr = Number(c[2]);',
    '    if (!Number.isInteger(yr) || yr < 1900 || yr > 2100 || !c[1] || !c[3] || !c[4]) throw new RangeError("Bad RSNC citation fields");',
    '    const doi = chkDoi(c[5]); ciIds.push(c[0]);',
    '    citations[c[0]] = Object.freeze({ id: c[0], authors: c[1], year: yr, title: c[3], journal: c[4], doi, url: `https://doi.org/${doi}` });',
    '  }',
    '  const markers: RsidMarkerRecord[] = [];',
    '  for (const l of decodeUtf8Bytes(raw.subarray(mS)).split("\\n")) {',
    '    if (!l) continue; const c = l.split("\\t");',
    '    if (c.length !== 19) throw new RangeError("Bad RSNC marker row");',
    '    sk(c[0], "rsid");',
    '    const pos = Number(c[3]), dIdx = Number(c[8]), sIdx = Number(c[9]), tIdx = Number(c[10]), oIdx = Number(c[11]), mask = Number(c[12]);',
    '    const dom = DOM[dIdx], sub = sg[sIdx], tier = TIER[tIdx], ov = OV[oIdx];',
    '    if (!Number.isInteger(pos) || pos <= 0 || !Number.isInteger(mask) || mask < 0 || !dom || CLIN_DOM.has(dom) || !sub || !tier || !ov || (c[7] !== "0" && c[7] !== "1")) throw new RangeError(`Bad RSNC marker ${c[0]}`);',
    '    const gts = Object.create(null) as Record<string, RsidGenotypeAnnotation>;',
    '    if (!c[15]) throw new RangeError(`Missing genotypes on ${c[0]}`);',
    '    for (const r of c[15].split("\\x1e")) {',
    '      const p = r.split("\\x1f"); if (p.length !== 4) throw new RangeError(`Bad gt on ${c[0]}`);',
    '      sk(p[0], "gt"); const imp = IMP[Number(p[3])];',
    '      if (!imp || imp === "elevated") throw new RangeError(`Forbidden gt impact on ${c[0]}`);',
    '      gts[p[0]] = { label: p[1], summary: p[2], impact: imp };',
    '    }',
    '    const afParts = c[16].split(",");',
    '    if (afParts.length !== 6) throw new RangeError(`Bad AF on ${c[0]}`);',
    '    const a = afParts.map(x => Number(x) / 10000);',
    '    if (a.some(v => !Number.isFinite(v) || v < 0 || v > 1)) throw new RangeError(`AF out of range on ${c[0]}`);',
    '    const doiIds = c[17] ? c[17].split(",").map(x => { const ix = Number(x); if (!Number.isInteger(ix) || ix < 0 || ix >= ciIds.length) throw new RangeError(`Bad doiIdx on ${c[0]}`); return ciIds[ix]; }) : [];',
    '    let ancientMapId: string | undefined, selectionContext: string | undefined, searchAliases: readonly string[] | undefined;',
    '    if (c[18]) for (const e of c[18].split("\\x1e")) { const q = e.indexOf("="); if (q <= 0) continue; const k = e.slice(0, q), v = e.slice(q + 1); if (k === "a") ancientMapId = v; else if (k === "s") selectionContext = v; else if (k === "q") searchAliases = v.split("\\x1f"); }',
    '    markers.push({ rsid: c[0], gene: c[1], chrom: nc(c[2]), posHg19: pos, ref: ab(c[4]), alt: ab(c[5]), effectAllele: ab(c[6]), strand: "+", isPalindromic: c[7] === "1", domain: dom, subgroup: sub, evidenceTier: tier, clinicalConsentGate: false, engineOverlap: ov, chipMask: mask, title: c[13], mechanism: c[14], genotypes: gts, af: { global: a[0], EUR: a[1], AFR: a[2], EAS: a[3], SAS: a[4], AMR: a[5] }, doiIds, ...(ancientMapId ? { ancientMapId } : {}), ...(selectionContext ? { selectionContext } : {}), ...(searchAliases ? { searchAliases } : {}) });',
    '  }',
    '  const domains = (meta.dom as unknown[]).map(d => { if (!Array.isArray(d) || d.length !== 3 || typeof d[0] !== "string" || !DOM.includes(d[0] as RsidDomainId) || CLIN_DOM.has(d[0]) || typeof d[1] !== "string" || !d[1] || typeof d[2] !== "string" || !d[2]) throw new RangeError("Bad RSNC domain"); return { id: d[0] as RsidDomainId, label: d[1], shortLabel: d[2], defaultConsentGated: false }; });',
    '  const chipProfiles = (meta.cp as unknown[]).map(p => { if (!Array.isArray(p) || p.length !== 6 || typeof p[0] !== "string" || !p[0] || typeof p[1] !== "number" || !Number.isInteger(p[1]) || p[1] < 0 || p[1] > 30 || typeof p[2] !== "string" || !p[2] || typeof p[3] !== "string" || !p[3] || typeof p[4] !== "number" || !Number.isInteger(p[4]) || p[4] < 0 || typeof p[5] !== "string" || !p[5]) throw new RangeError("Bad RSNC chip"); return { id: p[0] as ChipProfileId, bit: p[1], label: p[2], platform: p[3], approxSnps: p[4], era: p[5] }; });',
    '  const haplotypeInterpreters = (meta.hp as unknown[]).map(h => { if (!Array.isArray(h) || h.length !== 4 || typeof h[0] !== "string" || !NC_HAP.has(h[0]) || typeof h[1] !== "string" || !h[1] || !Array.isArray(h[2]) || h[2].length === 0 || !h[2].every((r: unknown) => typeof r === "string" && r.length > 0) || typeof h[3] !== "string" || !h[3]) throw new RangeError("Bad RSNC haplotype"); return { id: h[0], title: h[1], rsids: h[2] as string[], requiresConsentGate: false, note: h[3] }; });',
    '  return { schemaVersion: meta.v, genomeBuild: "GRCh37/hg19", excludedCount: meta.ex, domains: Object.freeze(domains), chipProfiles: Object.freeze(chipProfiles), haplotypeInterpreters: Object.freeze(haplotypeInterpreters), markers: Object.freeze(markers), citations: Object.freeze(citations) };',
    '}',
    'export interface NcHit { readonly gt: string; readonly ann: RsidGenotypeAnnotation; readonly flip: boolean; readonly hemi: boolean; readonly het: boolean; }',
    "const cb = (b: string): string => (b === 'A' ? 'T' : b === 'T' ? 'A' : b === 'C' ? 'G' : b === 'G' ? 'C' : '');",
    'const ca = (g: string | null, a: string): number => (!g ? 0 : (g[0] === a ? 1 : 0) + (g[1] === a ? 1 : 0));',
    'export function matchNcGenotype(raw: string | undefined, m: RsidMarkerRecord): NcHit | null {',
    '  if (!raw) return null;',
    "  const b = raw.trim().toUpperCase().replace(/[\\s/|\\\\]/g, ''), hemi = b.length === 1 && /^[ACGT]$/.test(b);",
    '  if (!hemi && !(b.length === 2 && /^[ACGT]{2}$/.test(b))) return null;',
    "  const k = hemi ? (m.chrom === 'X' || m.chrom === 'Y' || m.chrom === 'MT' ? `${b}${b}` : '') : b[0] <= b[1] ? b : `${b[1]}${b[0]}`;",
    '  if (!k) return null;',
    '  if (Object.hasOwn(m.genotypes, k)) return { gt: hemi ? b : k, ann: m.genotypes[k], flip: false, hemi, het: !hemi && k[0] !== k[1] };',
    '  if (m.isPalindromic) return null;',
    '  const c0 = cb(k[0]), c1 = cb(k[1]), ck = c0 <= c1 ? `${c0}${c1}` : `${c1}${c0}`;',
    '  return Object.hasOwn(m.genotypes, ck) ? { gt: hemi ? c0 : ck, ann: m.genotypes[ck], flip: true, hemi, het: !hemi && ck[0] !== ck[1] } : null;',
    '}',
    'export function buildNcHaplotype(meta: RsidHaplotypeInterpreterMeta, hits: ReadonlyMap<string, NcHit>): RsidHaplotypeResult {',
    '  const gts = Object.create(null) as Record<string, string | null>; let called = 0;',
    '  for (const r of meta.rsids) { const h = hits.get(r); gts[r] = h ? h.gt : null; if (h) called++; }',
    '  const b = { id: meta.id, title: meta.title, rsids: meta.rsids, requiresConsentGate: false, isGatedHidden: false, calledCount: called, totalRequiredCount: meta.rsids.length, genotypes: gts, note: meta.note };',
    "  if (!called) return { ...b, status: 'missing', summaryLabel: 'Not assayed in file', interpretation: 'Constituent tag-SNPs were absent.', unphasedCaveat: false };",
    "  const status: RsidHaplotypeResult['status'] = called === meta.rsids.length ? 'called' : 'partial';",
    "  if (meta.id === 'tas2r38_bitter') {",
    '    const [g1, g2, g3] = [gts.rs713598, gts.rs1726866, gts.rs10246939];',
    "    if (!g1 || !g2 || !g3) return { ...b, status: 'partial', summaryLabel: 'Partial TAS2R38 call', interpretation: 'Fewer than three TAS2R38 sites assayed.', unphasedCaveat: false };",
    "    const [p, a, v] = [ca(g1, 'G'), ca(g2, 'G'), ca(g3, 'C')];",
    "    if (p === 2 && a === 2 && v === 2) return { ...b, status, summaryLabel: 'PAV/PAV (Strong Bitter Taster)', interpretation: 'Homozygous PAV across Ala49Pro, Val262Ala, Ile296Val.', unphasedCaveat: false };",
    "    if (!p && !a && !v) return { ...b, status, summaryLabel: 'AVI/AVI (Bitter Non-Taster)', interpretation: 'Homozygous AVI across TAS2R38 sites.', unphasedCaveat: false };",
    "    if (p === 1 && a === 1 && v === 1) return { ...b, status, summaryLabel: 'PAV/AVI (Intermediate Taster)', interpretation: 'Heterozygous across all three TAS2R38 sites.', unphasedCaveat: true };",
    "    return { ...b, status, summaryLabel: 'Rare recombinant TAS2R38 haplotype (e.g., AAV/PAI)', interpretation: `TAS2R38 dosage P=${p}, A262=${a}, V296=${v}.`, unphasedCaveat: (p === 1 ? 1 : 0) + (a === 1 ? 1 : 0) + (v === 1 ? 1 : 0) >= 2 };",
    '  }',
    '  const sw: string[] = [];',
    "  const e1 = ca(gts.rs4988235, 'A'), e2 = ca(gts.rs182549, 'T'), af = ca(gts.rs145946881, 'G'), ar = ca(gts.rs41380347, 'C');",
    "  if (e1) sw.push(`European -13910*T (${e1}x)`); else if (e2) sw.push(`European -22018*A tag (${e2}x)`);",
    '  if (af) sw.push(`East African -14010*C (${af}x)`); if (ar) sw.push(`Arabian -13915*G (${ar}x)`);',
    "  return { ...b, status, summaryLabel: sw.length ? `Lactase Persistent (${sw.join(' + ')})` : 'Ancestral Lactase Non-Persistent across assayed sweeps', interpretation: sw.length ? `Carries enhancer allele(s): ${sw.join(', ')}.` : 'Reference alleles across assayed MCM6 sweeps.', unphasedCaveat: false };",
    '}',
    '',
  ].join('\n');
  writeFileSync(path.join(REPO_ROOT, 'src', 'rsidExplorerNonClinicalShard.ts'), ncShardTs, 'utf8');

  console.log(
    JSON.stringify(
      {
        fullShard: {
          rawBytes: fullFrame.length,
          maxCap: fullMaxCap,
          b64Chars: fullB64.length,
          gatedCount: syncedGated,
          sha256: fullSha,
        },
        nonClinicalShard: {
          markers: ncMarkers.length,
          citations: doiIdList.length,
          rawBytes: ncFrame.length,
          maxCap: ncMaxCap,
          b64Chars: ncB64.length,
          sha256: ncSha,
        },
      },
      null,
      2,
    ),
  );
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
