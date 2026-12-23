/**
 * Shared single-source-of-truth deduplication, normalization, and provenance helpers
 * imported identically by `scripts/build-m89-ohge-v2-shards.mjs`,
 * `scripts/check-archaeogenetics.mjs`, and `tests/v350Wave3cScaling.test.mjs`.
 *
 * Eliminates 3-way parity drift (`CRS-R8-05`) and enforces linear O(L) regexes.
 */

export const SAMPLE_ID_TOKEN_RE =
  /(?<![A-Za-z0-9])(i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|ktl\d{3}|maj\d{3}|ma\d{4}|als\d{3}|flr\d{3}|aln\d{3}|da\d{3}|sz\d{2,3}|cl\d{2,3}|cgg_\d_\d{5,6}|cgg\d{5,6}|hgdp\d{5}|can\d{3}|poz\d{2,4}|mk\d{3,4}|a22\d{3}|rmpr\d{1,4}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})(?![A-Za-z0-9])/gi;

export const AADR_LIB_SID_RE =
  /(?<![A-Za-z0-9])(s\d{4,6})(?=_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)|(?:\.[a-z]+)?(?:_p\d{1,5}B?CE)?(?:_t2)?(?:_|$))/gi;

export const COUNTRY_SCOPED_LAB_RE = /(?<![A-Za-z0-9])(r\d{4,5}|bon\d{3}|wc\d{1,2})(?![A-Za-z0-9])/gi;
export const ITALY_R_LAB_RE = /(?<![A-Za-z0-9])r(\d{1,5})(?![A-Za-z0-9])/gi;

export const GLOBAL_ACCESSION_RE =
  /^(?:i\d{4,6}|vk\d{1,4}|rise\d{1,4}|neo\d{1,4}|cgg\d{5,6}|hgdp\d{5}|(?:err|ers|srr)\d{6,9}|(?:hg|na)\d{5})$/i;

// Linear O(L) bounded literal-duplicate detector (zero quadratic backtracking on repeated `possible_`)
export const LITERAL_DUP_GROUP_RE = /(?:possible_[a-z0-9-]{1,36}(?:_[a-z0-9-]{1,16})?_duplicate|duplicatetowgs)/i;

export const NON_SAMPLE_SUFFIX_RE =
  /^(?:\d{2,5}(?:bp|bce|ce|ad|bc)|[pstov]\d{1,2}|(?:e|m|l)?(?:ba|ia|n|ca|ma|ha)|mlba|ppn[ab]?|whg|ehg|chg|shg|ane|lsa|hg|up|sg|ag|dg|ho|tw|o\d{1,2}|w5|mnt|wga|sdg|bam|flink|sitemean)$/i;

export function normSite(site) {
  return String(site).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function normAlnum(s) {
  return normSite(s).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function normSiteBase(site) {
  return normSite(site).split(/[(\[,]/)[0].replace(/[^a-z0-9]+/g, ' ').trim();
}

function extractParenTokens(site) {
  const s = normSite(site);
  const out = [];
  const re = /\(([^()]{2,80})\)/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    for (const part of m[1].split(/[,/]/)) {
      const t = part.replace(/[^a-z0-9]+/g, ' ').trim();
      if (t.length >= 3) out.push(t);
    }
  }
  return out;
}

export function canonicalizeCggToken(tok) {
  const m = /^cgg_\d_(\d{5,6})$/i.exec(tok);
  return m ? `cgg${m[1]}` : tok.toLowerCase();
}

export function stripLibAndProcSuffixes(groupId) {
  // CODE-V350-R6..R9: normalize explicit same-prefix twin-extract / _mer merges, kinship _rel<N>, _SiteMean*,
  // _(n=K), and .SG_s19_<id>_[12]_sg BEFORE stripping _t2 so kinship tags like "to_pcw061_t2_pcw062",
  // digit-suffixed site prefixes (Primrose13_prs013_merged, OAI011_I0792_merge), and sub-indices (pg2012_699) stay intact.
  let s = String(groupId)
    .replace(/\.(?:ag|sg|dg|sdg|ho|wga)(?=_|$)/gi, '')
    .replace(/_sitemean(?:_[a-z0-9]+)?(?=_|$)/gi, '')
    .replace(/_\(n=\d+\)(?=_|$)/gi, '')
    .replace(/_rel\d{1,4}(?:_\d{1,4})*(?=_|$)/gi, '')
    .replace(/_wcomponent_(\d{1,2})(?:_s)?(?=_|$)/gi, '_wc$1')
    .replace(/(^|_)(?:s19_)?(0ls\d{2}|viii5)_[12](?=_sg|_|$)/gi, '$1$2')
    .replace(/_s_([A-Za-z]{3,12})_(\d)(?=_dg|_|$)/gi, '_$1$2')
    .replace(/(^|_)(vk\d{1,4})_v\d{1,4}_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi, '$1$2')
    .replace(/(^|_)(r\d{1,5})_r\d{1,5}_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi, '$1$2')
    .replace(/(^|_)([A-Za-z]{2,8})(\d{2,6})_(?:\2\d{2,6}|\d{3})_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi, '$1$2$3')
    .replace(/(^|_)([A-Za-z]{2,8})(\d{3,6})_(\2\d{2,6}|\d{3})(?=_|$)/gi, (m, pfx, alpha, num, second, offset, full) => {
      if (alpha.toLowerCase() === 'rel') return m;
      const ctx = full.slice(Math.max(0, offset - 3), offset + pfx.length).toLowerCase();
      if (ctx.endsWith('to_') || ctx === 'to_') return m;
      if (/^\d{3}$/.test(second)) {
        const tailNum = Number(num.slice(-3));
        const secNum = Number(second);
        if (!/^0\d{2}$/.test(second) && Math.abs(secNum - tailNum) > 25) return m;
      }
      return `${pfx}${alpha}${num}`;
    });
  let prev;
  do {
    prev = s;
    s = s
      .replace(/_(?:y\d+_)?e\d{1,2}(?:_l\d*)?(?=_|$)/gi, '')
      .replace(/_b\d+e\d+l\d*(?=_|$)/gi, '')
      .replace(/_(?:ss_)?mnt?(?=_|$)/gi, '')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-f]0\d{3}(?:_[abtp])?(?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[a-z]_\d_\d(?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_10bp?(?=_|$)/gi, '$1$2')
      .replace(
        /(^|_)([A-Za-z]{1,16}\d{1,9}[A-Za-z0-9]{0,6})_(?:brucken|bruecken|antiqui(?:ty)?|gorokho(?:vo)?|suzdal|france|italy|viking|actual)(?=_|$)/gi,
        '$1$2',
      )
      .replace(/_ss_a\d+(?=_|$)/gi, '')
      .replace(/_tf\d+_\d+_[a-z](?=_|$)/gi, '')
      .replace(/_bam_(?:bc?|fixe?d?|sort(?:ed)?)(?=_|$)/gi, '')
      .replace(/_sorted_b(?=_|$)/gi, '')
      .replace(/_minus_sg?(?=_|$)/gi, '')
      .replace(/_b_c(?=_|$)/gi, '')
      .replace(/_(?:new_)?v2(?=_|$)/gi, '')
      .replace(
        /_(?:pmd|mer(?:g(?:ed|e_b|e_s|e)?)?|wnon?(?:udg?|u)?|wn|nonudg|noudg|udg|snpca|snpa|all_dat|publishe(?:d(?:_all)?)?|enhance|t2|w5|sg|wgs|wga|sdg|dg|ag|bam|flink|petrous|v62|mix|new|renamed|sweden|cov?|c\d{4}_[ab]|lp\d+_\d+|ad(?:_\d+)?|bc(?:_\d+)?)(?=_|$)/gi,
        '',
      )
      .replace(/(^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,6})_[kodbca](?=_|$)/gi, '$1$2')
      .replace(/(^|_)([A-Za-z]{1,16}\d{3,9}[A-Za-z0-9]{0,6})_[swm](?=_|$)/gi, '$1$2')
      .replace(/_+$/, '');
  } while (s !== prev);
  return s;
}

export function stripC14BinOnly(groupId) {
  return String(groupId)
    .replace(/_t2(?=_|$)/gi, '')
    .replace(/_p\d{1,5}B?CE/gi, '')
    .replace(/_+$/, '');
}

export function stripC14BinAndSubTags(groupId) {
  let s = stripLibAndProcSuffixes(groupId);
  let prev;
  do {
    prev = s;
    s = stripLibAndProcSuffixes(s.replace(/_s[1-9]\d?$/i, '').replace(/_p\d{1,5}B?CE/gi, '').replace(/_+$/, ''));
  } while (s !== prev);
  return s;
}

export function extractTrailingSampleToken(groupId) {
  const stripped = stripC14BinAndSubTags(groupId)
    .replace(/([A-Za-z0-9])\(([A-Za-z0-9]{2,12})\)/g, '$1_$2')
    .replace(/([A-Za-z0-9])[-.]([A-Za-z0-9])/g, '$1_$2');
  const cggM = /(?:^|_)(cgg_\d_\d{5,6})$/i.exec(stripped);
  if (cggM) return canonicalizeCggToken(cggM[1]);
  const studyTokM = /(?:^|_)([A-Za-z]{2,8}\d{2,5}_(?:saag|i))$/i.exec(stripped);
  if (studyTokM) return studyTokM[1].toLowerCase();
  // CODE-V350-R10-01: capture 3-part burial+skeleton sub-IDs (e.g. blg_m13_89) and Baligang blg_h/m codes
  // while strictly rejecting NON_SAMPLE_SUFFIX_RE period/outlier tokens (EBA, LN, IA, MLBA, o1) and 2-token country_M0xxx strings.
  const burialM = /(?:^|_)([A-Za-z]{2,4})_([mMhH]\d{1,4})(?:_([A-Za-z0-9]{1,5}))?$/.exec(stripped);
  if (
    burialM &&
    burialM[0].startsWith('_') &&
    !NON_SAMPLE_SUFFIX_RE.test(burialM[1]) &&
    (!burialM[3] || (!NON_SAMPLE_SUFFIX_RE.test(burialM[3]) && /\d/.test(burialM[3]))) &&
    (burialM[3] || /^blg$/i.test(burialM[1]))
  ) {
    return `${burialM[1]}_${burialM[2]}${burialM[3] ? `_${burialM[3]}` : ''}`.toLowerCase();
  }
  const hyphTokM =
    /(?:^|_)([A-Za-z]{2}_[A-Za-z]{1,2}\d[A-Za-z]\d{1,3}|[A-Za-z]{2,4}\d{2,4}_[A-Za-z]{2,4}\d{2,4}|[A-Za-z]{2,6}\d{1,4}_\d{4}|[A-Za-z]\d{3,6}_[A-Za-z]\d{3,6}_\d{1,2})$/i.exec(
      stripped,
    );
  if (hyphTokM) return hyphTokM[1].toLowerCase();
  const rep1M = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(stripped);
  if (rep1M && rep1M[1].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1M[1])) return rep1M[1].toLowerCase();
  const usSubM = /(?:^|_)([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6}_\d{1,3}(?:_[A-Za-z])?)$/i.exec(stripped);
  if (usSubM && !NON_SAMPLE_SUFFIX_RE.test(usSubM[1])) return usSubM[1].toLowerCase();
  const idx = stripped.lastIndexOf('_');
  const tail = idx < 0 ? stripped : stripped.slice(idx + 1);
  if (!tail || NON_SAMPLE_SUFFIX_RE.test(tail)) return null;
  if (
    /^[A-Za-z]{2,16}\d{1,9}[A-Za-z0-9]{0,12}$/.test(tail) ||
    /^[A-Za-z]\d{2,9}$/.test(tail) ||
    /^\d{1,4}[A-Za-z]{1,4}\d{1,6}$/.test(tail)
  ) {
    return canonicalizeCggToken(tail);
  }
  return null;
}

export function baseGroupWithoutSample(groupId, n) {
  const s = stripC14BinAndSubTags(groupId);
  if (n !== 1) return s.toLowerCase();
  const cgg = /^(.*)_cgg_\d_\d{5,6}$/i.exec(s);
  if (cgg) return cgg[1].toLowerCase();
  const rep1 = /^(.*)_([A-Za-z]{2,16}\d{1,9}[A-Za-z]{0,6})_1$/i.exec(s);
  if (rep1 && rep1[2].length >= 4 && !NON_SAMPLE_SUFFIX_RE.test(rep1[2])) return rep1[1].toLowerCase();
  const tok = extractTrailingSampleToken(groupId);
  if (!tok) return s.toLowerCase();
  const cut = s.length - tok.length - 1;
  return cut > 0 ? s.slice(0, cut).toLowerCase() : s.toLowerCase();
}

export function hasSampleSuffix(r) {
  return r.n === 1 && baseGroupWithoutSample(r.groupId, 1) !== stripC14BinAndSubTags(r.groupId).toLowerCase();
}

export function collapseDupTail(s) {
  return s.replace(/_([a-z]{4,})_\1$/i, '_$1');
}

export function extractSampleIdTokens(row) {
  const cleanGid = stripLibAndProcSuffixes(row.groupId);
  const txt = `${row.id} ${row.groupId} ${cleanGid} ${row.display} ${row.site}`;
  const out = new Set();
  SAMPLE_ID_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = SAMPLE_ID_TOKEN_RE.exec(txt)) !== null) {
    const raw = m[1].toLowerCase();
    // CODE-V350-R9-03: canonicalize RMPR<N> <-> italy:r<N> (Antonio et al. 2019 Rome/Italy individuals)
    const rmprM = /^rmpr(\d{1,4})$/.exec(raw);
    if (rmprM) {
      out.add(`italy:r${rmprM[1]}`);
    } else {
      out.add(canonicalizeCggToken(raw));
    }
  }
  const vkMerRe = /(?:^|_)vk\d{1,4}_v(\d{1,4})_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi;
  while ((m = vkMerRe.exec(row.groupId)) !== null) {
    out.add(`vk${m[1]}`);
  }
  AADR_LIB_SID_RE.lastIndex = 0;
  while ((m = AADR_LIB_SID_RE.exec(`${row.groupId} ${row.display}`)) !== null) {
    out.add(m[1].toLowerCase());
  }
  if (Number(row.n) === 1 && row.country) {
    const cLow = String(row.country).trim().toLowerCase();
    COUNTRY_SCOPED_LAB_RE.lastIndex = 0;
    while ((m = COUNTRY_SCOPED_LAB_RE.exec(`${cleanGid} ${row.display}`)) !== null) {
      out.add(`${cLow}:${m[1].toLowerCase()}`);
    }
    // CODE-V350-R9-03: Italy R1..R99999 lab IDs (guarded against R1a/R1b haplogroups by (?![A-Za-z0-9]))
    if (cLow === 'italy') {
      ITALY_R_LAB_RE.lastIndex = 0;
      while ((m = ITALY_R_LAB_RE.exec(`${cleanGid} ${row.groupId}`)) !== null) {
        out.add(`italy:r${m[1]}`);
      }
    }
    // CODE-V350-R9-02 & R9-03: emit BOTH merged IDs from dual-ID _mer merges (e.g. joy006_029_mer -> joy006 + joy029, r37_r11115_mer -> r37 + r11115)
    const dualMerRe = /(?:^|_)([A-Za-z]{1,8})(\d{1,6})_(?:\1(\d{1,6})|(\d{3}))_mer(?:g(?:ed|e_b|e_s|e)?)?(?=_|$)/gi;
    while ((m = dualMerRe.exec(row.groupId)) !== null) {
      const pfx = m[1].toLowerCase();
      if (pfx === 'rel') continue;
      const n1 = m[2];
      const n2 = m[3] ?? m[4];
      if (pfx.length >= 2 || (cLow === 'italy' && pfx === 'r')) {
        out.add(`${cLow}:${pfx}${n1}`);
        out.add(`${cLow}:${pfx}${n2}`);
      }
    }
    const preAadrRe = /(?:^|_)([A-Za-z]{2,6}\d{2,5})_i\d{4,6}(?=_|$)/gi;
    while ((m = preAadrRe.exec(cleanGid)) !== null) {
      if (!NON_SAMPLE_SUFFIX_RE.test(m[1])) out.add(`${cLow}:${m[1].toLowerCase()}`);
    }
    const twinRe = /(?:^|_)([A-Za-z]{2,8})(\d{3,6})_(\1\d{3,6})(?=_|$)/gi;
    while ((m = twinRe.exec(row.groupId)) !== null) {
      if (m[1].toLowerCase() === 'rel') continue;
      const tokStart = m.index + (m[0].startsWith('_') ? 1 : 0);
      const prefixBefore = tokStart >= 3 ? row.groupId.slice(tokStart - 3, tokStart).toLowerCase() : '';
      if (prefixBefore === 'to_') continue;
      out.add(`${cLow}:${(m[1] + m[2]).toLowerCase()}`);
      out.add(`${cLow}:${m[3].toLowerCase()}`);
    }
  }
  return out;
}

export function isPlaceholderSite(r) {
  const s = normSite(r.site);
  const c = normSite(r.country);
  if (
    !s ||
    s === c ||
    s === 'unknown' ||
    s === 'other' ||
    s === 'othereurope' ||
    s === 'united kingdom of great britain and northern ireland' ||
    (c === 'united kingdom' && /^united kingdom\b/.test(s))
  ) {
    return true;
  }
  const sAlnum = normAlnum(r.site);
  const gAlnum = normAlnum(r.groupId);
  const gStripAlnum = normAlnum(stripC14BinAndSubTags(r.groupId));
  if (sAlnum === gAlnum || sAlnum === gStripAlnum) return true;
  if (/^(?:central|northern|southern|eastern|western|north|south|east|west)\s+/.test(s) && s.includes(c)) {
    return true;
  }
  if (s.startsWith(`${c} `) && s.includes(gAlnum.slice(0, 12))) return true;
  return false;
}

export function isSameOrPlaceholderSite(a, b) {
  if (isPlaceholderSite(a) || isPlaceholderSite(b)) return true;
  const sa = normSite(a.site);
  const sb = normSite(b.site);
  if (sa === sb) return true;
  // 80-char truncated site prefix match (e.g. Track B truncated site string)
  if (sa.length >= 30 && sb.length >= 30 && (sa.startsWith(sb) || sb.startsWith(sa))) return true;
  const ba = normSiteBase(a.site);
  const bb = normSiteBase(b.site);
  if (ba.length >= 4 && ba === bb) return true;
  // Region-only site matching a parenthesized region in the partner row (e.g. "Abkhazia" vs "Sukhum (Abkhazia)")
  const aAlnum = normAlnum(a.site);
  const bAlnum = normAlnum(b.site);
  if (aAlnum.length >= 4 && !a.site.includes('(') && extractParenTokens(b.site).includes(aAlnum)) return true;
  if (bAlnum.length >= 4 && !b.site.includes('(') && extractParenTokens(a.site).includes(bAlnum)) return true;
  // Reversed word-order identical site labels (e.g. "Northern Bolikhamsay, Pha Faen" vs "Pha Faen (Northern Bolikhamsay)")
  if (aAlnum.length >= 8 && bAlnum.length >= 8) {
    const aSet = [...new Set(aAlnum.split(' '))].sort().join(' ');
    const bSet = [...new Set(bAlnum.split(' '))].sort().join(' ');
    if (aSet === bSet) return true;
  }
  return false;
}

export function normBasePrefix(g) {
  return stripC14BinAndSubTags(g)
    .toLowerCase()
    .replace(/([a-z0-9])\(([a-z0-9]{2,12})\)/g, '$1_$2')
    .replace(/[-.]+/g, '_');
}

export function isPrefixSupersededN1(shortRow, sa, longRow, sb) {
  if (shortRow.id === longRow.id) return false;
  if (sb.length <= sa.length || !sb.startsWith(sa)) return false;
  if (Math.abs(shortRow.dateMeanCe - longRow.dateMeanCe) > 100) return false;
  if (Math.hypot(shortRow.lat - longRow.lat, shortRow.lon - longRow.lon) > 0.05) return false;
  if (sb[sa.length] === '_') {
    const tail = sb.slice(sa.length + 1);
    if (/\d/.test(tail)) return true;
    // Non-digit single-individual echo suffix (e.g. USA_WA_Kennewick_kennewick, Russia_Sidelkino_HG_sidelkino)
    const saTokens = sa.split('_').filter(t => t.length >= 4);
    return tail.length >= 4 && saTokens.includes(tail);
  }
  return sa.length >= 16 && /^[a-z0-9]+$/i.test(sb.slice(sa.length)) && /\d/.test(sb.slice(Math.max(0, sa.length - 6)));
}

export function pooledDatesCollide(a, b) {
  const dt = Math.abs(a.dateMeanCe - b.dateMeanCe);
  if (dt <= 25) return true;
  const smA = /_sitemean(?:_[a-z0-9]+)?(?=_|$)/i.test(a.groupId);
  const smB = /_sitemean(?:_[a-z0-9]+)?(?=_|$)/i.test(b.groupId);
  if (!smA && !smB) return false;
  if (dt <= 150) return true;
  if (a.dateMeanCe >= b.cal14cMinCe - 50 && a.dateMeanCe <= b.cal14cMaxCe + 50) return true;
  if (b.dateMeanCe >= a.cal14cMinCe - 50 && b.dateMeanCe <= a.cal14cMaxCe + 50) return true;
  if (smA && a.dateMeanCe === -3000 && b.dateMeanCe >= -5500 && b.dateMeanCe <= -2850) return true;
  if (smB && b.dateMeanCe === -3000 && a.dateMeanCe >= -5500 && a.dateMeanCe <= -2850) return true;
  return false;
}

export function scopedTokensCollide(prevRow, curRow) {
  const dt = Math.abs(prevRow.dateMeanCe - curRow.dateMeanCe);
  if (dt <= 1000) return true;
  return dt <= 1500 && Math.hypot(prevRow.lat - curRow.lat, prevRow.lon - curRow.lon) <= 0.05;
}

export function addN1Geo(map, r, nb) {
  const cLow = r.country.toLowerCase();
  const gk = `${cLow}|${r.primaryDoi}|${Math.floor(r.lat * 10)}|${Math.floor(r.lon * 10)}`;
  let arr = map.get(gk);
  if (!arr) { arr = []; map.set(gk, arr); }
  arr.push({ r, nb });
}

export function hasN1GeoMatch(map, r, nb, pred) {
  const cLow = r.country.toLowerCase();
  const glat = Math.floor(r.lat * 10);
  const glon = Math.floor(r.lon * 10);
  for (let dl = -1; dl <= 1; dl++) {
    for (let dn = -1; dn <= 1; dn++) {
      const arr = map.get(`${cLow}|${r.primaryDoi}|${glat + dl}|${glon + dn}`);
      if (arr && arr.some(e => pred(r, nb, e.r, e.nb))) return true;
    }
  }
  return false;
}

export function isLegacyPoolSuperseded(poolRow, unpooledBySiteKey, unpooledByBaseKey) {
  const cLow = poolRow.country.toLowerCase();
  const base = stripC14BinAndSubTags(poolRow.groupId).toLowerCase();
  const isClampedSiteMean = poolRow.dateMeanCe === -3000 && /_sitemean(?:_[a-z0-9]+)?(?=_|$)/i.test(poolRow.groupId);
  const inWindow = e =>
    e.id !== poolRow.id &&
    (Math.abs(e.dm - poolRow.dateMeanCe) <= 150 ||
      (e.dm >= poolRow.cal14cMinCe - 50 && e.dm <= poolRow.cal14cMaxCe + 50) ||
      (isClampedSiteMean && e.dm >= -5500 && e.dm <= -2850));
  const exactEntries = unpooledBySiteKey.get(`${cLow}|${normSite(poolRow.site)}|${base}|${poolRow.primaryDoi}`);
  if (exactEntries && exactEntries.some(inWindow)) return true;
  // CODE-V350-R8-01: catch placeholder-site / same-base-site legacy pools within <= 0.05 deg of unpooled rows
  const baseEntries = unpooledByBaseKey.get(`${cLow}|${base}|${poolRow.primaryDoi}`);
  if (
    baseEntries &&
    baseEntries.some(
      e =>
        inWindow(e) &&
        isSameOrPlaceholderSite(poolRow, e.r) &&
        Math.hypot(poolRow.lat - e.r.lat, poolRow.lon - e.r.lon) <= 0.05,
    )
  ) {
    return true;
  }
  return false;
}

export function isCoveredByAncientPool(row, poolByBaseKey) {
  // CODE-V350-R9-04: symmetric check for Track B unpooled rows already covered by a calibrated 25D Track A pool
  const cLow = row.country.toLowerCase();
  const bases = new Set([
    baseGroupWithoutSample(row.groupId, row.n),
    stripC14BinAndSubTags(row.groupId).toLowerCase(),
  ]);
  for (const b of bases) {
    const pools = poolByBaseKey.get(`${cLow}|${b}|${row.primaryDoi}`);
    if (!pools) continue;
    for (const pool of pools) {
      if (pool.id === row.id) continue;
      const inTime =
        Math.abs(row.dateMeanCe - pool.dateMeanCe) <= 150 ||
        (row.dateMeanCe >= pool.cal14cMinCe - 50 && row.dateMeanCe <= pool.cal14cMaxCe + 50);
      if (inTime && isSameOrPlaceholderSite(pool, row) && Math.hypot(pool.lat - row.lat, pool.lon - row.lon) <= 0.05) {
        return true;
      }
    }
  }
  return false;
}

export function isW5PoolSuperseded(w5Row, nonW5ByCountryDoi) {
  // CODE-V350-R9-04: legacy Wave 5 (_w5) ancient pool superseded by same-DOI, <= 0.05 deg, same-window non-_w5 cohorts
  const list = nonW5ByCountryDoi.get(`${w5Row.country.toLowerCase()}|${w5Row.primaryDoi}`);
  if (!list) return false;
  return list.some(
    other =>
      other.id !== w5Row.id &&
      (Math.abs(other.dateMeanCe - w5Row.dateMeanCe) <= 150 ||
        (other.dateMeanCe >= w5Row.cal14cMinCe - 50 && other.dateMeanCe <= w5Row.cal14cMaxCe + 50)) &&
      isSameOrPlaceholderSite(w5Row, other) &&
      Math.hypot(w5Row.lat - other.lat, w5Row.lon - other.lon) <= 0.05,
  );
}

export function isW5N1Superseded(w5Row, suffixedN1BySiteDoi) {
  // CODE-V350-R9-04 & R10-03: unsuffixed legacy _w5 n=1 superseded by same-(country, normSiteBase, primaryDoi) suffixed n=1
  if (w5Row.n !== 1 || hasSampleSuffix(w5Row) || !/_w5(?=_|$)/i.test(w5Row.groupId)) return false;
  const sb = normSiteBase(w5Row.site);
  if (sb.length < 4) return false;
  const hits = suffixedN1BySiteDoi.get(`${w5Row.country.toLowerCase()}|${sb}|${w5Row.primaryDoi}`);
  return Boolean(
    hits &&
      hits.some(
        h =>
          h.id !== w5Row.id &&
          Math.abs(h.dateMeanCe - w5Row.dateMeanCe) <= 25 &&
          Math.hypot(h.lat - w5Row.lat, h.lon - w5Row.lon) <= 0.01,
      ),
  );
}

export function isCrossTrackSiteBaseN1Superseded(tbRow, taSuffixedN1BySite) {
  // CODE-V350-R9-04 & R10-03: unsuffixed Track B n=1 superseded by Track A suffixed n=1 at exact same normSiteBase
  if (tbRow.n !== 1 || hasSampleSuffix(tbRow)) return false;
  const sb = normSiteBase(tbRow.site);
  if (sb.length < 4) return false;
  const hits = taSuffixedN1BySite.get(`${tbRow.country.toLowerCase()}|${sb}`);
  return Boolean(
    hits &&
      hits.some(
        prev =>
          (prev.dateMeanCe === tbRow.dateMeanCe && Math.hypot(prev.lat - tbRow.lat, prev.lon - tbRow.lon) <= 0.005) ||
          (prev.primaryDoi === tbRow.primaryDoi &&
            Math.abs(prev.dateMeanCe - tbRow.dateMeanCe) <= 25 &&
            Math.hypot(prev.lat - tbRow.lat, prev.lon - tbRow.lon) <= 0.01),
      ),
  );
}

export function hasCrossSetSampleCollision(otherSampleIds, otherScopedMap, row, rowToks, rowTrailTok) {
  // CODE-V350-R10-02: symmetric 4-way cross-set collision check between extractSampleIdTokens (cLow:tok)
  // and extractTrailingSampleToken (cLow|tok) so dual-_mer, preAadrRe, and twinRe duplicates never evade gates.
  const cLow = row.country.toLowerCase();
  for (const tok of rowToks) {
    if (otherSampleIds.has(tok)) return tok;
    if (tok.includes(':')) {
      const scHits = otherScopedMap.get(tok.replace(':', '|'));
      if (scHits && scHits.some(prev => prev.id !== row.id && scopedTokensCollide(prev, row))) return tok;
    }
  }
  if (rowTrailTok) {
    if (GLOBAL_ACCESSION_RE.test(rowTrailTok)) {
      if (otherSampleIds.has(rowTrailTok)) return rowTrailTok;
    } else {
      const cScoped = `${cLow}:${rowTrailTok}`;
      if (otherSampleIds.has(cScoped)) return cScoped;
      const scHits = otherScopedMap.get(`${cLow}|${rowTrailTok}`);
      if (scHits && scHits.some(prev => prev.id !== row.id && scopedTokensCollide(prev, row))) return `${cLow}|${rowTrailTok}`;
    }
  }
  return null;
}

export function hasNear25dVec(vecBuckets, qCoords) {
  // Exact O(N) 4-axis spatial-bucket check for L_inf <= 0.00035 (|dq| <= 3) && L2 < 0.0005 (sum(dq^2) < 25)
  const b0Lo = Math.floor((qCoords[0] - 3) / 10), b0Hi = Math.floor((qCoords[0] + 3) / 10);
  const b1Lo = Math.floor((qCoords[1] - 3) / 10), b1Hi = Math.floor((qCoords[1] + 3) / 10);
  const b2Lo = Math.floor((qCoords[2] - 3) / 10), b2Hi = Math.floor((qCoords[2] + 3) / 10);
  const b3Lo = Math.floor((qCoords[3] - 3) / 10), b3Hi = Math.floor((qCoords[3] + 3) / 10);
  for (let b0 = b0Lo; b0 <= b0Hi; b0++) {
    for (let b1 = b1Lo; b1 <= b1Hi; b1++) {
      for (let b2 = b2Lo; b2 <= b2Hi; b2++) {
        for (let b3 = b3Lo; b3 <= b3Hi; b3++) {
          const list = vecBuckets.get(`${b0},${b1},${b2},${b3}`);
          if (!list) continue;
          for (const prev of list) {
            let sumSq = 0;
            let ok = true;
            for (let k = 0; k < 25; k++) {
              const d = qCoords[k] - prev.q[k];
              if (d > 3 || d < -3) { ok = false; break; }
              sumSq += d * d;
              if (sumSq >= 25) { ok = false; break; }
            }
            if (ok) return prev.row;
          }
        }
      }
    }
  }
  return null;
}

export function indexNear25dVec(vecBuckets, qCoords, row) {
  const bk = `${Math.floor(qCoords[0] / 10)},${Math.floor(qCoords[1] / 10)},${Math.floor(qCoords[2] / 10)},${Math.floor(qCoords[3] / 10)}`;
  let bl = vecBuckets.get(bk);
  if (!bl) { bl = []; vecBuckets.set(bk, bl); }
  bl.push({ q: qCoords, row });
}
