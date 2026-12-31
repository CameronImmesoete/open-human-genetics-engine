#!/usr/bin/env python3
"""
Post-mortem deamination (5'/3' C->T and G->A) authenticity gate and simultaneous
uniparental chrY (Y-DNA) / chrM (mtDNA PhyloTree 17.3 rCRS) callers for streamed
BAM/CRAM alignments. 100% pure Python 3 stdlib (zero third-party pip packages).

Primary citations:
- Briggs et al. (2007), PNAS, DOI 10.1073/pnas.0704665104
- Ginolhac et al. (2011), mapDamage, Bioinformatics, DOI 10.1093/bioinformatics/btr347
- Renaud et al. (2015), Schmutzi, Genome Biology, DOI 10.1186/s13059-015-0776-0
- van Oven (2015), PhyloTree Build 17, DOI 10.1016/j.fsigss.2015.09.155
- Ralf et al. (2018), Yleaf, Mol Biol Evol, DOI 10.1093/molbev/msy080
"""

from __future__ import annotations

import argparse
from array import array
import base64
import bisect
from dataclasses import dataclass
import hashlib
from pathlib import Path
import re
import struct
import threading
from typing import Dict, List, Optional, Sequence, Tuple
import zlib

_HERE = Path(__file__).resolve().parent
_REPO_ROOT = _HERE.parent.resolve()

_COMPLEMENT = {"A": "T", "T": "A", "C": "G", "G": "C"}
_BASE_TO_IDX = {"A": 0, "C": 1, "G": 2, "T": 3}
_IDX_TO_BASE = ("A", "C", "G", "T")

EMBARGOED_DOIS = frozenset({
    "10.1038/s41586-026-10358-1",
    "10.64898/2026.08.03.742615",
})
VALID_DOI_RE = re.compile(r"^10\.\d{4,9}/[-._;()/:A-Za-z0-9]+$")
PREPRINT_DOI_RE = re.compile(
    r"^(?:10\.1101/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898/|10\.21203/rs\.|10\.48550/arXiv|10\.31219/|10\.31234/|10\.2139/ssrn|10\.20944/)",
    re.IGNORECASE,
)

VALID_LIBRARY_TREATMENTS = frozenset({"non_udg", "udg_half", "udg_full", "modern"})
DEFAULT_PMD_MIN_TERM_OBS = 50
DEFAULT_PMD_MIN_5P_CT = 0.03
DEFAULT_PMD_MIN_3P_GA = 0.03
DEFAULT_PMD_MIN_EXCESS = 0.015
DEFAULT_PMD_MIN_DAMAGED_READS = 2
DEFAULT_UDG_HALF_MIN_OBS = 20
DEFAULT_UDG_HALF_MIN_RATE = 0.015
DEFAULT_UDG_HALF_MIN_EXCESS = 0.010

# Exact 28 verified GRCh37 chrY SNPs matching OHGE src/traitsCatalog.ts (YDNA_SNP_PANEL)
# and canonical subclade IDs in src/yCladeNormalizer.ts.
# Tuple: (pos0_hg19, rsid, snp_name, clade_id, depth, ancestral, derived, parent_snp)
YDNA_GRCH37_PANEL: Tuple[Tuple[int, str, str, str, int, str, str, Optional[str]], ...] = tuple(
    sorted(
        (
            (15022706, "rs9341296", "M253", "I1-M253", 3, "C", "T", None),
            (16638803, "rs17307294", "M438", "I2", 1, "A", "G", None),
            (21717306, "rs367573274", "M223", "I2a2a-M223", 3, "G", "A", "M438"),
            (21763754, "rs781198385", "L801", "I2a2a-M223", 4, "A", "C", "M223"),
            (18760080, "rs536596864", "L621", "I2a-L621", 3, "G", "A", "M438"),
            (21865820, "rs2032629", "M26", "I2a1a-M26", 3, "G", "A", "M438"),
            (22739366, "rs9786153", "M269", "R1b", 1, "T", "C", None),
            (22157310, "rs34276300", "P312", "R1b-Other", 2, "C", "A", "M269"),
            (8796077, "rs16981293", "U106", "R1b-U106", 3, "C", "T", "M269"),
            (15333148, "rs1236440", "U152", "R1b-U152", 3, "C", "T", "P312"),
            (15654427, "rs11799226", "L21", "R1b-L21", 3, "C", "G", "P312"),
            (14902413, "rs20321", "M222", "R1b-L21", 4, "G", "A", "L21"),
            (8533734, "rs17316771", "M417", "R1a", 1, "G", "A", None),
            (24366463, "rs375323198", "M458", "R1a-M458", 3, "A", "G", "M417"),
            (8717195, "rs767265794", "Z284", "R1a-Z284", 3, "C", "G", "M417"),
            (7552355, "rs566323605", "Z93", "R1a-Z93", 3, "G", "A", "M417"),
            (21893302, "rs368977028", "M78", "E1b1b", 2, "C", "T", None),
            (6842262, "rs368031074", "V13", "E-V13", 3, "G", "A", "M78"),
            (21892571, "rs2032640", "M81", "E-M81", 3, "C", "T", None),
            (14969633, "rs2032604", "M172", "J2", 1, "T", "G", None),
            (6932662, "rs774409727", "L283", "J2b-L283", 3, "C", "G", "M241"),
            (15018458, "rs8179022", "M241", "J2b-L283", 2, "G", "A", "M172"),
            (22741817, "rs9341313", "M267", "J1", 2, "T", "G", None),
            (23244025, "rs370167410", "P15", "G2a", 2, "C", "T", None),
            (17423319, "rs35141399", "L497", "G2a", 3, "C", "T", "P15"),
            (14922582, "rs34442126", "M46", "N1c-Tat", 2, "T", "C", None),
            (15018581, "rs8179021", "M242", "Q", 2, "C", "T", None),
            (14898162, "rs20320", "M184", "T", 2, "G", "A", None),
        ),
        key=lambda row: row[0],
    )
)
_YDNA_POS0 = [r[0] for r in YDNA_GRCH37_PANEL]
_YDNA_PARENT_BY_SNP: Dict[str, Optional[str]] = {r[2]: r[7] for r in YDNA_GRCH37_PANEL}


def is_valid_primary_doi(raw_doi: str) -> bool:
    """Validate canonical peer-reviewed non-preprint non-embargoed DOI."""
    raw = str(raw_doi or "").strip()
    if not raw or "%" in raw:
        return False
    doi = re.sub(r"^(?:doi:[ \t]*|https?://(?:dx\.)?doi\.org/)", "", raw, flags=re.IGNORECASE).strip().lower()
    trimmed = doi.rstrip(".,;:/")
    if (
        not doi
        or not VALID_DOI_RE.match(doi)
        or PREPRINT_DOI_RE.match(doi)
        or any(doi == emb or trimmed == emb or doi.startswith(emb + "/") for emb in EMBARGOED_DOIS)
    ):
        return False
    return True


def is_female_sex(sex: object) -> bool:
    """Return True when metadata explicitly declares biological female (F/XX)."""
    s = str(sex or "").strip().lower()
    return s in ("f", "female", "xx")

_BAM_AUX_SCALAR_SIZES = {
    ord("A"): 1,
    ord("c"): 1,
    ord("C"): 1,
    ord("s"): 2,
    ord("S"): 2,
    ord("i"): 4,
    ord("I"): 4,
    ord("f"): 4,
}
_MD_TOKEN_RE = re.compile(r"(\d+|\^[A-Za-z]+|[A-Za-z])")

RCRS_LEN = 16569
RCRS_PACKED_BYTES = (RCRS_LEN + 3) // 4
PT17_MAGIC = 0x37315450
PHYLOTREE_EXCLUDED_HOTSPOTS = frozenset({
    "309.1C", "309.2C", "309.3C", "315.1C", "315.2C", "523d", "524d", "3107d",
    "16182C", "16183C", "16193.1C", "16193.2C", "16519C", "16519T", "16519A", "16519G",
})
_HOTSPOT_RE = re.compile(r"^(?:16519[ACGT]|(?:309|315|16193)\.\d+C)$")
_SNP_POLY_RE = re.compile(r"^(\d+)([ACGT])$")


def extract_bam_md_tag(rec: bytes, aux_off: int) -> Optional[str]:
    """Extract SAM/BAM `MD:Z` auxiliary tag string from a BAM record buffer."""
    n = len(rec)
    off = aux_off
    while off + 3 <= n:
        tag0, tag1, vtype = rec[off], rec[off + 1], rec[off + 2]
        off += 3
        if vtype in _BAM_AUX_SCALAR_SIZES:
            step = _BAM_AUX_SCALAR_SIZES[vtype]
            if off + step > n:
                return None
            off += step
        elif vtype in (ord("Z"), ord("H")):
            end = rec.find(b"\x00", off)
            if end < 0:
                return None
            if tag0 == ord("M") and tag1 == ord("D") and vtype == ord("Z"):
                return rec[off:end].decode("ascii", errors="ignore")
            off = end + 1
        elif vtype == ord("B"):
            if off + 5 > n:
                return None
            sub = rec[off]
            step = _BAM_AUX_SCALAR_SIZES.get(sub, 0)
            if step == 0:
                return None
            cnt = struct.unpack_from("<I", rec, off + 1)[0]
            off += 5 + cnt * step
            if off > n:
                return None
        else:
            return None
    return None


def reconstruct_ref_bases_from_md(
    md_str: str,
    read_seq: str,
    cigar_ops: Sequence[Tuple[int, int]],
) -> Optional[List[Optional[str]]]:
    """Reconstruct reference bases aligned to each query position using BAM `MD:Z` + CIGAR."""
    if not md_str:
        return None
    l_seq = len(read_seq)
    # Build aligned query indices consuming reference (M/=/X) and reference deletions (D)
    aligned_q_indices: List[Optional[int]] = []
    q_pos = 0
    total_del = 0
    max_del = len(md_str)
    for op, op_len in cigar_ops:
        if op_len < 0:
            return None
        if op in (0, 7, 8):
            if q_pos + op_len > l_seq:
                return None
            for i in range(op_len):
                aligned_q_indices.append(q_pos + i)
            q_pos += op_len
        elif op in (1, 4):
            if q_pos + op_len > l_seq:
                return None
            q_pos += op_len
        elif op == 2:
            total_del += op_len
            if total_del > max_del:
                return None
            for _ in range(op_len):
                aligned_q_indices.append(None)
        elif op in (3, 5, 6):
            continue
        else:
            return None
    if q_pos != l_seq:
        return None

    ref_by_q: List[Optional[str]] = [None] * l_seq
    ai = 0
    n_ai = len(aligned_q_indices)
    pos = 0
    for m in _MD_TOKEN_RE.finditer(md_str):
        if m.start() != pos:
            return None
        pos = m.end()
        tok = m.group(1)
        if tok[0].isdigit():
            run = int(tok)
            if ai + run > n_ai:
                return None
            for _ in range(run):
                qi = aligned_q_indices[ai]
                ai += 1
                if qi is None:
                    return None
                ch = read_seq[qi]
                ref_by_q[qi] = ch if ch in _BASE_TO_IDX else None
        elif tok[0] == "^":
            del_len = len(tok) - 1
            if ai + del_len > n_ai:
                return None
            for _ in range(del_len):
                if aligned_q_indices[ai] is not None:
                    return None
                ai += 1
        else:
            if ai >= n_ai:
                return None
            qi = aligned_q_indices[ai]
            ai += 1
            if qi is None:
                return None
            ch = tok.upper()
            ref_by_q[qi] = ch if ch in _BASE_TO_IDX else None
    if pos != len(md_str) or ai != n_ai:
        return None
    return ref_by_q


class PmdAuthenticityProfiler:
    """Tracks biological 5' C->T and 3' G->A (plus ssDNA 3' C->T) terminal deamination vs interior."""

    def __init__(self) -> None:
        self.five_prime_c_total = 0
        self.five_prime_ct = 0
        self.three_prime_g_total = 0
        self.three_prime_ga = 0
        self.three_prime_c_total = 0
        self.three_prime_ct = 0
        self.interior_c_total = 0
        self.interior_ct = 0
        self.interior_g_total = 0
        self.interior_ga = 0
        self.reads_profiled = 0
        self.source_counts: Dict[str, int] = {}

    def observe_aligned_read(
        self,
        read_seq: str,
        qual: Sequence[int],
        flag: int,
        ref_bases: Sequence[Optional[str]],
        min_bq: int = 20,
        source: str = "md_tag",
    ) -> None:
        l_seq = len(read_seq)
        if l_seq < 12 or len(qual) < l_seq or len(ref_bases) < l_seq:
            return
        left_idx = -1
        for i in range(l_seq):
            if ref_bases[i] is not None:
                left_idx = i
                break
        right_idx = -1
        for i in range(l_seq - 1, -1, -1):
            if ref_bases[i] is not None:
                right_idx = i
                break
        if left_idx < 0 or right_idx - left_idx < 10:
            return
        is_rev = (flag & 0x10) != 0
        five_idx = right_idx if is_rev else left_idx
        three_idx = left_idx if is_rev else right_idx

        def _bio_pair(idx: int) -> Optional[Tuple[str, str]]:
            bq = qual[idx]
            if bq < min_bq or bq == 255:
                return None
            rb = ref_bases[idx]
            ob = read_seq[idx]
            if rb not in _BASE_TO_IDX or ob not in _BASE_TO_IDX:
                return None
            if is_rev:
                return _COMPLEMENT[rb], _COMPLEMENT[ob]
            return rb, ob

        p5 = _bio_pair(five_idx)
        if p5 is not None and p5[0] == "C":
            self.five_prime_c_total += 1
            if p5[1] == "T":
                self.five_prime_ct += 1

        p3 = _bio_pair(three_idx)
        if p3 is not None:
            if p3[0] == "G":
                self.three_prime_g_total += 1
                if p3[1] == "A":
                    self.three_prime_ga += 1
            elif p3[0] == "C":
                self.three_prime_c_total += 1
                if p3[1] == "T":
                    self.three_prime_ct += 1

        for idx in range(left_idx + 5, right_idx - 4):
            pi = _bio_pair(idx)
            if pi is None:
                continue
            if pi[0] == "C":
                self.interior_c_total += 1
                if pi[1] == "T":
                    self.interior_ct += 1
            elif pi[0] == "G":
                self.interior_g_total += 1
                if pi[1] == "A":
                    self.interior_ga += 1

        self.reads_profiled += 1
        self.source_counts[source] = self.source_counts.get(source, 0) + 1

    def evaluate_authenticity(
        self,
        *,
        library_treatment: str = "non_udg",
        date_type: str = "C14",
        primary_doi: str = "",
        min_terminal_obs: int = DEFAULT_PMD_MIN_TERM_OBS,
        min_5p_ct: float = DEFAULT_PMD_MIN_5P_CT,
        min_3p_ga: float = DEFAULT_PMD_MIN_3P_GA,
        min_excess: float = DEFAULT_PMD_MIN_EXCESS,
    ) -> Dict[str, object]:
        mode = str(library_treatment or "non_udg").strip().lower()
        if str(date_type or "").strip().lower() == "modern" and mode == "non_udg":
            mode = "modern"
        if mode not in VALID_LIBRARY_TREATMENTS:
            raise ValueError(f"Unknown libraryTreatment: {library_treatment!r}")

        r5_ct = self.five_prime_ct / self.five_prime_c_total if self.five_prime_c_total > 0 else 0.0
        r3_ga = self.three_prime_ga / self.three_prime_g_total if self.three_prime_g_total > 0 else 0.0
        r3_ct = self.three_prime_ct / self.three_prime_c_total if self.three_prime_c_total > 0 else 0.0
        int_ct = self.interior_ct / self.interior_c_total if self.interior_c_total > 0 else 0.0
        int_ga = self.interior_ga / self.interior_g_total if self.interior_g_total > 0 else 0.0
        ex5_ct = max(0.0, r5_ct - int_ct)
        ex3_ga = max(0.0, r3_ga - int_ga)
        ex3_ct = max(0.0, r3_ct - int_ct)
        has_valid_doi = is_valid_primary_doi(primary_doi)

        authenticated = False
        status = "REJECT_NO_TERMINAL_PMD"
        symbol = "[FAIL]"
        reason = "No ancient 5'/3' terminal deamination signature detected (possible modern contamination)"

        if mode == "modern":
            if has_valid_doi:
                authenticated = True
                status = "PASS_MODERN_EXEMPT"
                symbol = "[EXEMPT]"
                reason = "Explicitly flagged modern sample with verified primary DOI"
            else:
                status = "REJECT_EXEMPTION_MISSING_DOI"
                reason = "Modern exemption requires a valid non-preprint non-embargoed primary DOI"
        elif mode == "udg_full":
            if has_valid_doi:
                authenticated = True
                status = "PASS_UDG_FULL_EXEMPT"
                symbol = "[EXEMPT]"
                reason = "Explicitly declared UDG-full library with verified primary DOI"
            else:
                status = "REJECT_EXEMPTION_MISSING_DOI"
                reason = "UDG-full exemption requires a valid non-preprint non-embargoed primary DOI"
        else:
            req_obs = DEFAULT_UDG_HALF_MIN_OBS if mode == "udg_half" else max(1, int(min_terminal_obs))
            req_5p = DEFAULT_UDG_HALF_MIN_RATE if mode == "udg_half" else float(min_5p_ct)
            req_3p = DEFAULT_UDG_HALF_MIN_RATE if mode == "udg_half" else float(min_3p_ga)
            req_ex = DEFAULT_UDG_HALF_MIN_EXCESS if mode == "udg_half" else float(min_excess)
            req_dmg = DEFAULT_PMD_MIN_DAMAGED_READS
            max_obs = max(self.five_prime_c_total, self.three_prime_g_total, self.three_prime_c_total)
            if max_obs < req_obs:
                status = "REJECT_INSUFFICIENT_PMD_OBS"
                reason = f"Insufficient terminal reference observations ({max_obs} < {req_obs}); fail-closed"
            elif (
                (self.five_prime_c_total >= req_obs and self.five_prime_ct >= req_dmg and r5_ct >= req_5p and ex5_ct >= req_ex)
                or (self.three_prime_g_total >= req_obs and self.three_prime_ga >= req_dmg and r3_ga >= req_3p and ex3_ga >= req_ex)
                or (self.three_prime_c_total >= req_obs and self.three_prime_ct >= req_dmg and r3_ct >= req_5p and ex3_ct >= req_ex)
            ):
                authenticated = True
                status = "PASS_ANCIENT_PMD"
                symbol = "[PASS]"
                reason = (
                    f"Authenticated ancient terminal PMD: 5' C->T={r5_ct:.3f} (excess {ex5_ct:.3f}), "
                    f"3' G->A={r3_ga:.3f} (excess {ex3_ga:.3f})"
                )

        return {
            "authenticated": authenticated,
            "status": status,
            "symbol": symbol,
            "libraryTreatment": mode,
            "readsProfiled": self.reads_profiled,
            "fivePrimeCObs": self.five_prime_c_total,
            "fivePrimeCtRate": round(r5_ct, 5),
            "fivePrimeCtExcess": round(ex5_ct, 5),
            "threePrimeGObs": self.three_prime_g_total,
            "threePrimeGaRate": round(r3_ga, 5),
            "threePrimeGaExcess": round(ex3_ga, 5),
            "threePrimeCObs": self.three_prime_c_total,
            "threePrimeCtRate": round(r3_ct, 5),
            "interiorCtRate": round(int_ct, 5),
            "interiorGaRate": round(int_ga, 5),
            "sources": dict(self.source_counts),
            "reason": reason,
        }


class ChrYCaller:
    """Calls canonical Y-DNA haplogroups simultaneously from streamed chrY alignments."""

    def __init__(self) -> None:
        n = len(YDNA_GRCH37_PANEL)
        self.anc_counts = [0] * n
        self.der_counts = [0] * n
        self.reads_seen = 0

    def observe_aligned_segment(
        self,
        ref_pos0: int,
        q_pos: int,
        op_len: int,
        read_seq: str,
        qual: Sequence[int],
        end_trim: int,
        min_bq: int,
    ) -> None:
        seg_end = ref_pos0 + op_len
        if seg_end <= _YDNA_POS0[0] or ref_pos0 > _YDNA_POS0[-1]:
            return
        k = bisect.bisect_left(_YDNA_POS0, ref_pos0)
        max_qp = len(read_seq) - end_trim
        n_panel = len(YDNA_GRCH37_PANEL)
        while k < n_panel and _YDNA_POS0[k] < seg_end:
            qp = q_pos + (_YDNA_POS0[k] - ref_pos0)
            if end_trim <= qp < max_qp:
                bq = qual[qp]
                if min_bq <= bq < 255:
                    base = read_seq[qp]
                    anc, der = YDNA_GRCH37_PANEL[k][5], YDNA_GRCH37_PANEL[k][6]
                    if base == der:
                        self.der_counts[k] += 1
                    elif base == anc:
                        self.anc_counts[k] += 1
            k += 1

    def call_haplogroup(self) -> Dict[str, object]:
        by_snp: Dict[str, Tuple[int, int]] = {}
        derived_hits: List[Tuple[int, int, str, str, int, int]] = []
        called_markers = 0
        derived_markers = 0
        ancestral_markers = 0
        total_der = 0
        total_anc = 0

        for i, row in enumerate(YDNA_GRCH37_PANEL):
            anc_c, der_c = self.anc_counts[i], self.der_counts[i]
            by_snp[row[2]] = (anc_c, der_c)
            tot = anc_c + der_c
            if tot == 0:
                continue
            called_markers += 1
            total_anc += anc_c
            total_der += der_c
            if der_c >= 1 and (der_c / float(tot)) >= 0.75:
                derived_markers += 1
                derived_hits.append((row[4], der_c, row[3], row[2], anc_c, i))
            elif anc_c >= 1 and (anc_c / float(tot)) >= 0.75:
                ancestral_markers += 1

        # Guard single-read child noise when any transitive upstream ancestor SNP is confidently ancestral (>=2 anc, 0 der)
        filtered: List[Tuple[int, int, str, str, int, int]] = []
        for hit in derived_hits:
            conflict = False
            anc_snp = _YDNA_PARENT_BY_SNP.get(hit[3])
            seen_anc = set()
            while anc_snp and anc_snp not in seen_anc:
                seen_anc.add(anc_snp)
                if anc_snp in by_snp:
                    p_anc, p_der = by_snp[anc_snp]
                    if p_anc >= 2 and p_der == 0 and hit[1] < 2:
                        conflict = True
                        break
                anc_snp = _YDNA_PARENT_BY_SNP.get(anc_snp)
            if not conflict:
                filtered.append(hit)

        derived_markers = len(filtered)
        filtered.sort(key=lambda h: (-h[0], -h[1], h[2]))
        if not filtered:
            return {
                "haplogroup": "",
                "markersCalled": called_markers,
                "derivedMarkers": derived_markers,
                "ancestralMarkers": ancestral_markers,
                "derivedReads": total_der,
                "ancestralReads": total_anc,
                "callConfidence": 0.0,
                "evidence": [],
            }
        top = filtered[0]
        top_tot = top[1] + top[4]
        conf = round(top[1] / float(top_tot), 4) if top_tot > 0 else 0.0
        return {
            "haplogroup": top[2],
            "markersCalled": called_markers,
            "derivedMarkers": derived_markers,
            "ancestralMarkers": ancestral_markers,
            "derivedReads": total_der,
            "ancestralReads": total_anc,
            "callConfidence": conf,
            "evidence": [f"{h[3]}({h[2]}:{h[1]}/{h[1] + h[4]})" for h in filtered[:6]],
        }


@dataclass(frozen=True)
class PhylotreeNodePy:
    name: str
    depth: int
    expected_snps: Tuple[Tuple[int, str, float], ...]


@dataclass(frozen=True)
class Phylotree173Backbone:
    rcrs: str
    weights: Dict[str, float]
    nodes: Tuple[PhylotreeNodePy, ...]


_PHYLOTREE_CACHE: Optional[Phylotree173Backbone] = None
_PHYLOTREE_LOCK = threading.Lock()


def _is_excluded_mt_hotspot(variant: str) -> bool:
    return variant in PHYLOTREE_EXCLUDED_HOTSPOTS or bool(_HOTSPOT_RE.match(variant))


def load_phylotree_173_backbone(repo_root: Path = _REPO_ROOT) -> Phylotree173Backbone:
    """Decode & SHA-256-verify OHGE's MIT PhyloTree 17.3 rCRS backbone shard using stdlib only."""
    global _PHYLOTREE_CACHE
    with _PHYLOTREE_LOCK:
        if _PHYLOTREE_CACHE is not None:
            return _PHYLOTREE_CACHE
        shard_path = repo_root / "src" / "phylotreeAuditorShard.ts"
        txt = shard_path.read_text(encoding="utf-8")
        m_b64 = re.search(r"PHYLOTREE_SHARD_B64\s*=\s*'([A-Za-z0-9+/=]+)'", txt)
        m_sha = re.search(r"PHYLOTREE_PAYLOAD_SHA256\s*=\s*'([0-9a-f]{64})'", txt)
        m_max = re.search(r"PHYLOTREE_MAX_INFLATED_BYTES\s*=\s*(\d+)", txt)
        if not (m_b64 and m_sha and m_max):
            raise ValueError("Unable to parse PhyloTree 17.3 constants from src/phylotreeAuditorShard.ts")
        max_b = int(m_max.group(1))
        comp = base64.b64decode(m_b64.group(1))
        dc = zlib.decompressobj(-15)
        raw = dc.decompress(comp, max_b + 1)
        if len(raw) > max_b or dc.unconsumed_tail or not dc.eof:
            raise ValueError("PhyloTree 17.3 shard exceeded max inflated byte ceiling")
        if hashlib.sha256(raw).hexdigest() != m_sha.group(1):
            raise ValueError("PhyloTree 17.3 shard SHA-256 mismatch")
        magic, r_len, t_len, w_len = struct.unpack_from("<IIII", raw, 0)
        if magic != PT17_MAGIC or r_len != RCRS_PACKED_BYTES or 16 + r_len + t_len + w_len > len(raw):
            raise ValueError("Malformed PT17 shard header")

        rcrs_packed = raw[16 : 16 + r_len]
        rcrs_chars = [
            "N" if pos0 == 3106 else _IDX_TO_BASE[(rcrs_packed[pos0 >> 2] >> ((pos0 & 3) * 2)) & 3]
            for pos0 in range(RCRS_LEN)
        ]
        rcrs = "".join(rcrs_chars)

        t_off = 16 + r_len
        w_off = t_off + t_len
        u_off = w_off + w_len
        weights: Dict[str, float] = {}
        for line in raw[w_off:u_off].decode("utf-8").split("\n"):
            if not line or "\t" not in line:
                continue
            k, v = line.split("\t", 1)
            weights[k] = float(v) / 10.0

        tree_lines = raw[t_off:w_off].decode("utf-8").split("\n")
        states: List[Dict[str, str]] = []
        depths: List[int] = []
        nodes: List[PhylotreeNodePy] = []
        for idx, line in enumerate(tree_lines):
            if not line:
                continue
            parts = line.split("\t", 2)
            if len(parts) < 3:
                continue
            name, p_idx, b_raw = parts[0].strip(), int(parts[1]), parts[2]
            st = dict(states[p_idx]) if p_idx >= 0 else {}
            depth = (depths[p_idx] + 1) if p_idx >= 0 else 0
            for tok in b_raw.split(" "):
                if not tok:
                    continue
                pm = re.match(r"^(\d+)(.*)$", tok)
                if not pm:
                    continue
                p1, rest = int(pm.group(1)), pm.group(2)
                rf = rcrs[p1 - 1] if 1 <= p1 <= RCRS_LEN else ""
                cl = rest.rstrip("!")
                slot = f"{p1}:{cl}" if cl.startswith(".") else str(p1)
                if rest.endswith("!"):
                    if cl == rf or not cl or st.get(slot) == f"{p1}{cl}":
                        st.pop(slot, None)
                    else:
                        st[slot] = f"{p1}{cl}"
                elif rest == rf:
                    st.pop(slot, None)
                else:
                    st[slot] = tok
            states.append(st)
            depths.append(depth)
            exp_snps: List[Tuple[int, str, float]] = []
            for poly in st.values():
                if _is_excluded_mt_hotspot(poly):
                    continue
                sm = _SNP_POLY_RE.match(poly)
                if sm:
                    p1 = int(sm.group(1))
                    if 1 <= p1 <= RCRS_LEN and p1 != 3107:
                        exp_snps.append((p1 - 1, poly, weights.get(poly, 10.0)))
            nodes.append(PhylotreeNodePy(name=name, depth=depth, expected_snps=tuple(exp_snps)))

        _PHYLOTREE_CACHE = Phylotree173Backbone(rcrs=rcrs, weights=weights, nodes=tuple(nodes))
        return _PHYLOTREE_CACHE


class ChrMCaller:
    """Simultaneous chrM rCRS consensus caller, PhyloTree 17.3 scorer, and chrM PMD feeder."""

    def __init__(self, backbone: Optional[Phylotree173Backbone] = None) -> None:
        self.backbone = backbone or load_phylotree_173_backbone()
        self.counts = array("I", [0]) * (RCRS_LEN * 4)
        self.reads_seen = 0

    def observe_chrm_read(
        self,
        pos0: int,
        cigar_ops: Sequence[Tuple[int, int]],
        read_seq: str,
        qual: Sequence[int],
        flag: int,
        end_trim: int,
        min_bq: int,
        pmd_profiler: Optional[PmdAuthenticityProfiler] = None,
    ) -> None:
        l_seq = len(read_seq)
        if l_seq <= 0 or len(qual) < l_seq:
            return
        max_qp = l_seq - end_trim
        rcrs = self.backbone.rcrs
        ref_bases: Optional[List[Optional[str]]] = [None] * l_seq if pmd_profiler is not None else None
        r_pos, q_pos = pos0, 0
        counts = self.counts
        for op, op_len in cigar_ops:
            if op_len < 0:
                return
            if op in (0, 7, 8):
                if q_pos + op_len > l_seq:
                    return
                i_start = max(0, -r_pos)
                i_end = min(op_len, l_seq - q_pos, RCRS_LEN - r_pos)
                for i in range(i_start, i_end):
                    rp = r_pos + i
                    qp = q_pos + i
                    rb = rcrs[rp]
                    if ref_bases is not None and rb in _BASE_TO_IDX:
                        ref_bases[qp] = rb
                    if end_trim <= qp < max_qp:
                        bq = qual[qp]
                        if min_bq <= bq < 255:
                            bi = _BASE_TO_IDX.get(read_seq[qp])
                            if bi is not None:
                                counts[(rp << 2) | bi] += 1
                r_pos += op_len
                q_pos += op_len
            elif op in (1, 4):
                if q_pos + op_len > l_seq:
                    return
                q_pos += op_len
            elif op in (2, 3):
                r_pos += op_len
        self.reads_seen += 1
        if pmd_profiler is not None and ref_bases is not None:
            pmd_profiler.observe_aligned_read(
                read_seq, qual, flag, ref_bases, min_bq=min(min_bq, 20), source="chrm_rcrs"
            )

    def call_haplogroup(self, min_covered_positions: int = 50) -> Dict[str, object]:
        counts = self.counts
        covered_mask = bytearray(RCRS_LEN)
        covered_count = 0
        rcrs = self.backbone.rcrs
        sample_vars: Dict[str, float] = {}
        weights = self.backbone.weights
        het_sites = 0
        deep_sites = 0

        for pos0 in range(RCRS_LEN):
            base_off = pos0 << 2
            c0, c1, c2, c3 = counts[base_off], counts[base_off + 1], counts[base_off + 2], counts[base_off + 3]
            tot = c0 + c1 + c2 + c3
            if tot == 0:
                continue
            covered_mask[pos0] = 1
            covered_count += 1
            if pos0 == 3106:
                continue
            row = (c0, c1, c2, c3)
            top_i = 0
            top_c = c0
            sec_c = 0
            for idx_b in range(1, 4):
                v = row[idx_b]
                if v > top_c:
                    sec_c = top_c
                    top_c = v
                    top_i = idx_b
                elif v > sec_c:
                    sec_c = v
            if tot >= 4:
                deep_sites += 1
                if sec_c >= 2 and (sec_c / float(tot)) >= 0.15:
                    het_sites += 1
            if (top_c / float(tot)) >= 0.75:
                base = _IDX_TO_BASE[top_i]
                if base != rcrs[pos0]:
                    var = f"{pos0 + 1}{base}"
                    if not _is_excluded_mt_hotspot(var):
                        sample_vars[var] = weights.get(var, 10.0)

        if covered_count == 0:
            return {
                "haplogroup": "",
                "quality": 0.0,
                "coveredPositions": 0,
                "variantCount": 0,
                "heteroplasmyRate": 0.0,
                "consensusVariants": [],
            }

        het_rate = round(het_sites / float(deep_sites), 5) if deep_sites > 0 else 0.0
        if covered_count < min_covered_positions:
            return {
                "haplogroup": "",
                "quality": 0.0,
                "coveredPositions": covered_count,
                "variantCount": len(sample_vars),
                "heteroplasmyRate": het_rate,
                "consensusVariants": sorted(sample_vars.keys())[:25],
            }

        sample_w = sum(sample_vars.values())
        best_score = (-1.0, -1, -1_000_000, -1_000_000)
        best_name = ""
        for node in self.backbone.nodes:
            exp_w = 0.0
            found_w = 0.0
            found_n = 0
            for pos0, poly, w in node.expected_snps:
                if covered_mask[pos0]:
                    exp_w += w
                    if poly in sample_vars:
                        found_w += w
                        found_n += 1
            if exp_w == 0.0 and sample_w == 0.0:
                kulc = 1.0
            elif exp_w == 0.0 or sample_w == 0.0:
                kulc = 0.5
            else:
                kulc = 0.5 * ((found_w / exp_w) + (found_w / sample_w))
            cand = (round(kulc, 6), found_n, -len(node.expected_snps), -node.depth)
            if cand > best_score:
                best_score = cand
                best_name = node.name

        return {
            "haplogroup": best_name if best_score[0] >= 0.5 else "",
            "quality": round(max(0.0, best_score[0]), 4),
            "coveredPositions": covered_count,
            "variantCount": len(sample_vars),
            "heteroplasmyRate": het_rate,
            "consensusVariants": sorted(sample_vars.keys())[:25],
        }


def run_self_test() -> None:
    """Pure-stdlib deterministic self-test for PMD authenticity, chrY, and chrM callers."""
    assert reconstruct_ref_bases_from_md("10", "A" * 10, [(0, 10), (2, 200_000_000)]) is None
    assert reconstruct_ref_bases_from_md("0C8G0", "TAAAAAAAAT", [(0, 10)]) == list("CAAAAAAAAG")
    pmd_rev = PmdAuthenticityProfiler()
    for i in range(60):
        dmg = (i % 10) == 0
        pmd_rev.observe_aligned_read(
            "AATACGATACGATA" if dmg else "AATACGATACGATG",
            [35] * 14,
            0x10,
            list("AATACGATACGATG"),
            source="md_tag",
        )
    rev_res = pmd_rev.evaluate_authenticity(library_treatment="non_udg", primary_doi="10.1038/s41586-025-08793-7")
    assert rev_res["authenticated"] is True and rev_res["fivePrimeCObs"] == 60 and rev_res["threePrimeGObs"] == 0, rev_res
    pmd_ss = PmdAuthenticityProfiler()
    for i in range(60):
        dmg = (i % 10) == 0
        pmd_ss.observe_aligned_read(
            "AATACGATACGATT" if dmg else "AATACGATACGATC",
            [35] * 14,
            0,
            list("AATACGATACGATC"),
            source="md_tag",
        )
    ss_res = pmd_ss.evaluate_authenticity(library_treatment="non_udg")
    assert ss_res["authenticated"] is True and ss_res["fivePrimeCObs"] == 0 and ss_res["threePrimeCObs"] == 60, ss_res
    pmd_unif = PmdAuthenticityProfiler()
    for i in range(60):
        dmg = (i % 10) == 0
        seq_u = "TATACAATTAACGATA" if dmg else "CATACGATCGACGATG"
        pmd_unif.observe_aligned_read(seq_u, [35] * 16, 0, list("CATACGATCGACGATG"), source="md_tag")
    unif_res = pmd_unif.evaluate_authenticity(library_treatment="non_udg")
    assert unif_res["authenticated"] is False and unif_res["fivePrimeCtExcess"] == 0.0 and unif_res["threePrimeGaExcess"] == 0.0, unif_res
    pmd_uh1 = PmdAuthenticityProfiler()
    for i in range(25):
        pmd_uh1.observe_aligned_read(
            "TATACGATACGATG" if i == 0 else "CATACGATACGATG", [35] * 14, 0, list("CATACGATACGATG")
        )
    assert pmd_uh1.evaluate_authenticity(library_treatment="udg_half")["authenticated"] is False
    pmd_uh2 = PmdAuthenticityProfiler()
    for i in range(40):
        pmd_uh2.observe_aligned_read(
            "TATACGATACGATG" if i < 2 else "CATACGATACGATG", [35] * 14, 0, list("CATACGATACGATG")
        )
    assert pmd_uh2.evaluate_authenticity(library_treatment="udg_half")["authenticated"] is True
    assert pmd_uh1.evaluate_authenticity(library_treatment="modern", primary_doi="10.1038/s41586-026-10358-1")["authenticated"] is False
    assert pmd_uh1.evaluate_authenticity(library_treatment="udg_full", primary_doi="not-a-doi")["authenticated"] is False
    assert pmd_uh1.evaluate_authenticity(library_treatment="non_udg", date_type="modern", primary_doi="10.1038/s41586-025-08793-7")["status"] == "PASS_MODERN_EXEMPT"
    cy_t = ChrYCaller()
    for _ in range(3):
        cy_t.observe_aligned_segment(22739362, 0, 9, "AAAATAAAA", [35] * 9, 2, 30)
    cy_t.observe_aligned_segment(14902409, 0, 9, "AAAAAAAAA", [35] * 9, 2, 30)
    r_t = cy_t.call_haplogroup()
    assert r_t["haplogroup"] == "" and r_t["derivedMarkers"] == 0, r_t
    cy_p = ChrYCaller()
    for _ in range(2):
        cy_p.observe_aligned_segment(22739362, 0, 9, "AAAACAAAA", [35] * 9, 2, 30)
        cy_p.observe_aligned_segment(22157306, 0, 9, "AAAACAAAA", [35] * 9, 2, 30)
    cy_p.observe_aligned_segment(15333144, 0, 9, "AAAATAAAA", [35] * 9, 2, 30)
    r_p = cy_p.call_haplogroup()
    assert r_p["haplogroup"] == "R1b" and r_p["derivedMarkers"] == 1, r_p
    bb = load_phylotree_173_backbone()
    cm_rcrs = ChrMCaller(bb)
    cm_rcrs.observe_chrm_read(0, [(0, 200_000_000)], "ACGTACGT", [35] * 8, 0, 2, 30)
    assert cm_rcrs.reads_seen == 0
    s60 = bb.rcrs[100:160]
    priv = "G" if s60[30] != "G" else "A"
    cm_rcrs.observe_chrm_read(100, [(0, 60)], s60[:30] + priv + s60[31:], [35] * 60, 0, 2, 30)
    r_m = cm_rcrs.call_haplogroup(min_covered_positions=50)
    assert r_m["haplogroup"] == "H2a2a1" and r_m["quality"] == 0.5, r_m
    print(f"[PMD-UNIPARENTAL SELF-TEST PASS] rev={rev_res['status']} ss={ss_res['status']} mt={r_m['haplogroup']}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="OHGE 5'/3' PMD Authenticity & Uniparental Self-Test")
    ap.add_argument("--self-test", action="store_true")
    if ap.parse_args().self_test:
        run_self_test()
