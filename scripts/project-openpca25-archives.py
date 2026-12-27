#!/usr/bin/env python3
"""
Deterministic OpenPCA-25 archive projector (pure Python 3.12 + NumPy/SciPy).

Projects ancient and modern individuals from AADR v66.p1, Poseidon Community Archive,
and Poseidon Minotaur Archive packages onto a frozen Apache-2.0 OpenPCA-25 basis
using vectorized least-squares projection (`lsqproject`) + `shrinkmode` posterior
variance regularization, enforcing Q-12 SNP coverage / alpha_lsq / contamination /
kinship metadata extraction.

Usage:
  python scripts/project-openpca25-archives.py --cache-dir <dir> [--basis-dir <dir>] [--out <jsonl>]
  python scripts/project-openpca25-archives.py --self-test
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
import re
import time
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from scipy import linalg as sp_linalg

_HERE = Path(__file__).resolve().parent
_SPEC = importlib.util.spec_from_file_location("build_openpca25_basis", _HERE / "build-openpca25-basis.py")
assert _SPEC and _SPEC.loader
_BASIS = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_BASIS)

TIER1_MIN_SNPS = 50_000
TIER2_MIN_SNPS = 30_000
TIER1_MIN_BASIS_SNPS = 8_000
TIER2_MIN_BASIS_SNPS = 4_000
FULL_1240K_AUTOSOMAL_SNPS = 1_150_639
TIER1_MIN_ALPHA = 0.990
TIER2_MIN_ALPHA = 0.985
MAX_PANE_ABS = 3.2767

_COMPLEMENT = {"A": "T", "T": "A", "C": "G", "G": "C"}
_PALINDROMIC = {("A", "T"), ("T", "A"), ("C", "G"), ("G", "C")}
_DEGREE_MAP = {
    "identical": 0.0,
    "same": 0.0,
    "twin": 0.0,
    "first": 1.0,
    "1": 1.0,
    "1st": 1.0,
    "second": 2.0,
    "2": 2.0,
    "2nd": 2.0,
    "first-second": 1.5,
    "third": 3.0,
    "3": 3.0,
    "3rd": 3.0,
}


def canonical_id(val: str) -> str:
    s = re.sub(r"\.(?:AG|SG|DG|TW|HO|AA|EC|SDG|WGA)\b.*$", "", str(val or ""), flags=re.IGNORECASE)
    s = re.sub(r"[^a-z0-9]+", "", s.lower())
    s = re.sub(r"^cgg2(\d{6})$", r"cgg\1", s)
    return s


def load_frozen_basis(basis_dir: Path) -> Tuple[Dict[str, object], Dict[str, np.ndarray]]:
    meta = json.loads((basis_dir / "openpca25_meta.json").read_text(encoding="utf-8"))
    npz = np.load(basis_dir / "openpca25_basis.npz", allow_pickle=False)
    data = {k: npz[k] for k in npz.files}
    recomputed = _BASIS.compute_basis_sha256(
        meta["paneReferencePanelId"],
        meta["paneScaleMode"],
        int(meta["paneSampleCount"]),
        data["chr"],
        data["pos"],
        data["a1"].tolist(),
        data["a2"].tolist(),
        data["af"],
        data["eigenvalues"],
        float(data["trace_g"]),
        data["loadings_V"],
    )
    if recomputed != meta["paneBasisSha256"]:
        raise ValueError(
            f"Basis SHA-256 mismatch: computed {recomputed} != meta {meta['paneBasisSha256']}"
        )
    return meta, data


def align_package_snps(
    pkg_chrs: np.ndarray,
    pkg_poss: np.ndarray,
    pkg_a1s: Sequence[str],
    pkg_a2s: Sequence[str],
    basis_chr_pos: Dict[Tuple[int, int], int],
    basis_a1s: Sequence[str],
    basis_a2s: Sequence[str],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Match package SNPs to frozen OpenPCA-25 basis SNPs by (chr, pos) and alleles."""
    p_idx: List[int] = []
    b_idx: List[int] = []
    flips: List[bool] = []
    seen_basis = set()
    for j in range(len(pkg_chrs)):
        c = int(pkg_chrs[j])
        if c == 0:
            continue
        bi = basis_chr_pos.get((c, int(pkg_poss[j])))
        if bi is None or bi in seen_basis:
            continue
        pa1, pa2 = pkg_a1s[j], pkg_a2s[j]
        ba1, ba2 = basis_a1s[bi], basis_a2s[bi]
        if not pa1 or not pa2 or pa1 == pa2:
            continue
        if pa1 == ba1 and pa2 == ba2:
            seen_basis.add(bi)
            p_idx.append(j)
            b_idx.append(bi)
            flips.append(False)
        elif pa1 == ba2 and pa2 == ba1:
            seen_basis.add(bi)
            p_idx.append(j)
            b_idx.append(bi)
            flips.append(True)
        elif (ba1, ba2) not in _PALINDROMIC:
            ca1, ca2 = _COMPLEMENT.get(pa1, ""), _COMPLEMENT.get(pa2, "")
            if ca1 == ba1 and ca2 == ba2:
                seen_basis.add(bi)
                p_idx.append(j)
                b_idx.append(bi)
                flips.append(False)
            elif ca1 == ba2 and ca2 == ba1:
                seen_basis.add(bi)
                p_idx.append(j)
                b_idx.append(bi)
                flips.append(True)
    return (
        np.array(p_idx, dtype=np.int32),
        np.array(b_idx, dtype=np.int32),
        np.array(flips, dtype=bool),
    )


def project_batch_lsq_shrink(
    geno_chunk_iter,
    V_aligned: np.ndarray,
    af_aligned: np.ndarray,
    sd_aligned: np.ndarray,
    evals: np.ndarray,
    sigma_e2: float,
    total_basis_snps: int,
    proj_scalar: float,
    n_samples: int,
    n_ref: int,
    ind_block: int = 4096,
    min_snps: int = TIER2_MIN_BASIS_SNPS,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Vectorized streaming lsqproject + shrinkmode over SNP chunks.
    Accumulates exact symmetric (25, 25) normal matrix A_i = V_{O_i}^T V_{O_i} (325 upper-tri entries)
    and RHS b_i = V_{O_i}^T z_{O_i} via large float32 BLAS SGEMM blocks into float64 accumulators.
    """
    k = V_aligned.shape[1]
    iu, ju = np.triu_indices(k)
    n_tri = len(iu)
    A_tri = np.zeros((n_samples, n_tri), dtype=np.float64)
    b_all = np.zeros((n_samples, k), dtype=np.float64)
    snp_counts = np.zeros(n_samples, dtype=np.int32)
    chunk_num = 0

    for s0, s1, g_chunk in geno_chunk_iter:
        chunk_num += 1
        Vc = V_aligned[s0:s1]
        Vc32 = Vc.astype(np.float32)
        afc32 = (2.0 * af_aligned[s0:s1]).astype(np.float32)
        inv_sd32 = (1.0 / sd_aligned[s0:s1]).astype(np.float32)
        V_tri = (Vc32[:, iu] * Vc32[:, ju]).astype(np.float32)
        for i0 in range(0, n_samples, ind_block):
            i1 = min(n_samples, i0 + ind_block)
            gb = g_chunk[:, i0:i1]
            valid = gb >= 0
            snp_counts[i0:i1] += valid.sum(axis=0, dtype=np.int32)
            vf = valid.T.astype(np.float32)
            Zb = np.where(valid, (gb.astype(np.float32) - afc32[:, None]) * inv_sd32[:, None], 0.0)
            b_all[i0:i1] += (Zb.T @ Vc32).astype(np.float64)
            A_tri[i0:i1] += (vf @ V_tri).astype(np.float64)
        if n_samples >= 5000 and (chunk_num % 6 == 0 or s1 == V_aligned.shape[0]):
            print(f"    [chunk] {s1}/{V_aligned.shape[0]} SNPs processed", flush=True)

    coords = np.full((n_samples, k), np.nan, dtype=np.float64)
    alpha_lsq = np.zeros(n_samples, dtype=np.float64)
    m_tot = float(total_basis_snps)
    eval_sum = float(np.sum(evals))
    eye_k = 1e-9 * np.eye(k)

    for i in range(n_samples):
        m_i = int(snp_counts[i])
        if m_i < min_snps:
            continue
        Ai = np.empty((k, k), dtype=np.float64)
        Ai[iu, ju] = A_tri[i]
        Ai[ju, iu] = A_tri[i]
        Ai += eye_k
        try:
            c_lsq = sp_linalg.solve(Ai, b_all[i], assume_a="pos")
        except sp_linalg.LinAlgError:
            c_lsq, *_ = np.linalg.lstsq(Ai, b_all[i], rcond=None)
        # Exact Wiener / SmartPCA shrinkmode posterior factor:
        # Var(c_k) = (M / N_ref) * lambda_k; Var(c_lsq,k - c_k) = (M / m_i - 1) * sigma_e2
        # => gamma_k = lambda_k / (lambda_k + (N_ref / M) * (M / m_i - 1) * sigma_e2)
        noise_var = max(0.0, (float(n_ref) / m_tot) * (m_tot / float(m_i) - 1.0) * sigma_e2)
        gamma = evals / (evals + noise_var)
        # Exact total variance-retention factor E[x_hat^T x_true] / E[||x_true||^2]
        a_i = float(np.sum(evals * gamma) / eval_sum) if eval_sum > 0 else 0.0
        alpha_lsq[i] = a_i
        x_i = np.clip((c_lsq * gamma) * proj_scalar, -MAX_PANE_ABS, MAX_PANE_ABS)
        x_i = np.where(x_i == 0.0, 0.0, x_i)
        coords[i] = x_i

    return coords, snp_counts, alpha_lsq


def _parse_ci_bounds(raw: str) -> Optional[Tuple[float, float]]:
    if not raw or raw in ("..", "n/a") or "n/a" in raw.lower():
        return None
    m = re.findall(r"[+-]?\d+(?:\.\d+)?", raw)
    if not m:
        return None
    lo = float(m[0])
    hi = float(m[1]) if len(m) > 1 else lo
    if not (math.isfinite(lo) and math.isfinite(hi)):
        return None
    return (min(lo, hi), max(lo, hi))


def parse_janno_contamination(rec: Dict[str, str]) -> Tuple[Optional[float], Optional[float]]:
    """Extract (mt_contam_pct, chrX_contam_pct), strictly guarding ANGSD/hapCon X-contam to males only."""
    sex = (rec.get("Genetic_Sex", "") or rec.get("AADR_Molecular_Sex", "")).strip().upper()
    mt_pct: Optional[float] = None
    x_pct: Optional[float] = None

    # AADR v66.p1 95% CI columns: use midpoint only when CI is tight (<= 0.03);
    # otherwise use the statistically supported lower bound so wide low-read CIs like [0, 0.4319]
    # (where 0% lies inside the 95% CI) do not falsely reject clean Pass skeletons.
    mt_ci = _parse_ci_bounds(rec.get("AADR_mtDNA_Match_Consensus", ""))
    if mt_ci is not None and 0.0 <= mt_ci[0] and mt_ci[1] <= 1.0:
        width = mt_ci[1] - mt_ci[0]
        auth = 0.5 * (mt_ci[0] + mt_ci[1]) if width <= 0.03 else mt_ci[1]
        mt_pct = (1.0 - auth) * 100.0
    if sex == "M":
        for col in ("AADR_ANGSD_MoM95CI", "AADR_hapCon_95CI"):
            ci = _parse_ci_bounds(rec.get(col, ""))
            if ci is None or ci[1] < 0.0:
                continue
            lo_c = max(0.0, min(1.0, ci[0]))
            hi_c = max(0.0, min(1.0, ci[1]))
            width = hi_c - lo_c
            if lo_c == 0.0 and width > 0.05:
                pct = 0.0
            else:
                pct = (0.5 * (lo_c + hi_c) if width <= 0.03 else lo_c) * 100.0
            x_pct = pct if x_pct is None else max(x_pct, pct)

    raw_c = rec.get("Contamination", "")
    if not raw_c or raw_c.lower() in ("n/a", ".."):
        return mt_pct, x_pct
    meas = rec.get("Contamination_Meas", "").lower()
    note = rec.get("Contamination_Note", "").lower()

    vals = [v.strip() for v in raw_c.split(";")]
    meass = [m.strip() for m in meas.split(";")] if meas else [""] * len(vals)
    notes = [n.strip() for n in note.split(";")] if note else [""] * len(vals)

    for idx, v_str in enumerate(vals):
        try:
            v = float(v_str)
        except ValueError:
            continue
        if not math.isfinite(v) or v < 0:
            continue
        m_lbl = meass[idx] if idx < len(meass) else (meass[0] if meass else "")
        n_lbl = notes[idx] if idx < len(notes) else (notes[0] if notes else "")
        tag = f"{m_lbl} {n_lbl}"
        is_x = ("angsd" in tag) or ("xcontam" in tag) or ("chrx" in tag) or ("x_" in tag)
        is_mt = ("contammix" in tag) or ("schmutzi" in tag) or ("mt" in tag)
        if is_x and sex != "M":
            continue
        # Poseidon .janno stores Contamination as a percentage (0..100) or proportion (0..1).
        # contamMix authenticity scores in [0.5, 1.0] convert via (1 - v) * 100.
        if "contammix" in tag and 0.5 <= v <= 1.0:
            pct = (1.0 - v) * 100.0
        elif v < 1.0:
            pct = v * 100.0
        else:
            pct = min(100.0, v)
        if pct < 0 or pct > 100:
            continue
        if is_x:
            x_pct = pct if x_pct is None else max(x_pct, pct)
        elif is_mt:
            mt_pct = pct if mt_pct is None else max(mt_pct, pct)
        elif sex == "M" and pct <= 50.0:
            x_pct = pct if x_pct is None else max(x_pct, pct)
    return mt_pct, x_pct


def parse_janno_kinship(rec: Dict[str, str], self_cids: Sequence[str] = ()) -> List[Dict[str, object]]:
    edges: List[Dict[str, object]] = []
    seen = set()
    self_set = set(self_cids)

    # Standard Poseidon Relation_To / Relation_Degree
    rel_to = rec.get("Relation_To", "")
    rel_deg = rec.get("Relation_Degree", "")
    if rel_to and rel_to.lower() not in ("n/a", ".."):
        targets = [t.strip() for t in rel_to.split(";") if t.strip() and t.strip().lower() not in ("n/a", "..")]
        degs = [d.strip().lower() for d in rel_deg.split(";")] if rel_deg else []
        for idx, tgt in enumerate(targets):
            d_str = degs[idx] if idx < len(degs) else (degs[0] if degs else "")
            deg = _DEGREE_MAP.get(d_str)
            if deg is None:
                m = re.search(r"([0-9]+(?:\.[0-9]+)?)", d_str)
                deg = float(m.group(1)) if m else 2.0
            tc = canonical_id(tgt)
            if deg <= 2.5 and tc and tc not in self_set and tc not in seen:
                seen.add(tc)
                edges.append({"targetId": tgt, "targetCanonical": tc, "degree": deg})

    # AADR v66.p1 AADR_Family_Relations (e.g. "1.0d:cay004:cay027;2.5d:cay008:cay013")
    fam_rel = rec.get("AADR_Family_Relations", "")
    if fam_rel and fam_rel.lower() not in ("n/a", ".."):
        for tok in re.split(r"[;,\s]+", fam_rel):
            m = re.match(r"^([0-9]+(?:\.[0-9]+)?)d:([^:]+):([^:]+)$", tok.strip(), flags=re.IGNORECASE)
            if not m:
                continue
            deg = float(m.group(1))
            if deg > 2.5:
                continue
            for raw_id in (m.group(2), m.group(3)):
                tc = canonical_id(raw_id)
                if tc and tc not in self_set and tc not in seen:
                    seen.add(tc)
                    edges.append({"targetId": raw_id, "targetCanonical": tc, "degree": deg})
    return edges


def parse_poseidon_yml(yml_path: Path) -> Dict[str, str]:
    info: Dict[str, str] = {}
    for line in yml_path.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^\s*(title|format|genoFile|snpFile|indFile|jannoFile|bibFile)\s*:\s*(.+?)\s*$", line)
        if m:
            info[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    return info


def safe_pkg_file(pkg_dir: Path, rel: str) -> Optional[Path]:
    """Resolve a POSEIDON.yml relative path fail-closed inside pkg_dir (blocks traversal & dirs)."""
    if not rel or os.path.isabs(rel) or rel.startswith(("/", "\\")):
        return None
    root = pkg_dir.resolve()
    cand = (root / rel).resolve()
    if not cand.is_relative_to(root) or not cand.is_file():
        return None
    return cand


def project_poseidon_package(
    pkg_dir: Path,
    archive_name: str,
    work_dir: Path,
    basis_chr_pos: Dict[Tuple[int, int], int],
    basis_data: Dict[str, np.ndarray],
    basis_a1s: Sequence[str],
    basis_a2s: Sequence[str],
    snp_chunk: int = 8192,
) -> List[Dict[str, object]]:
    yml = pkg_dir / "POSEIDON.yml"
    if not yml.is_file():
        return []
    info = parse_poseidon_yml(yml)
    fmt = info.get("format", "PLINK").upper()
    geno_file = safe_pkg_file(pkg_dir, info.get("genoFile", ""))
    snp_file = safe_pkg_file(pkg_dir, info.get("snpFile", ""))
    ind_file = safe_pkg_file(pkg_dir, info.get("indFile", ""))
    janno_file = safe_pkg_file(pkg_dir, info.get("jannoFile", ""))
    if geno_file is None or snp_file is None or ind_file is None:
        return []

    janno = _BASIS.read_janno(janno_file) if janno_file is not None else {}
    if fmt == "PLINK":
        fam = _BASIS.read_plink_fam(ind_file)
        sample_ids = [iid for _, iid in fam]
        sample_groups = [fid for fid, _ in fam]
        p_chrs, p_poss, _, p_a1s, p_a2s = _BASIS.read_plink_bim(snp_file)
    else:
        inds = _BASIS.read_eigenstrat_ind(ind_file)
        sample_ids = [x[0] for x in inds]
        sample_groups = [x[2] for x in inds]
        p_chrs, p_poss, _, p_a1s, p_a2s = _BASIS.read_eigenstrat_snp(snp_file)

    n_ind = len(sample_ids)
    n_snp = len(p_chrs)
    if n_ind == 0 or n_snp == 0:
        return []

    p_idx, b_idx, flips = align_package_snps(
        p_chrs, p_poss, p_a1s, p_a2s, basis_chr_pos, basis_a1s, basis_a2s
    )
    if len(p_idx) < TIER2_MIN_BASIS_SNPS:
        print(f"  [SKIP] {pkg_dir.name}: only {len(p_idx)} basis-aligned SNPs", flush=True)
        return []

    V_al = basis_data["loadings_V"][b_idx]
    af_al = basis_data["af"][b_idx]
    sd_al = basis_data["sd"][b_idx]

    if fmt == "PLINK":
        bed_path = _BASIS.ensure_unpacked_bed(geno_file, work_dir, namespace=f"{archive_name}__{pkg_dir.name}")
        bytes_per_snp = (n_ind + 3) // 4
        expected = 3 + n_snp * bytes_per_snp
        if bed_path.stat().st_size != expected:
            raise ValueError(f"PLINK .bed size mismatch on {bed_path.name}: {bed_path.stat().st_size} != {expected}")

        def chunk_iter():
            # p_idx is strictly ascending; stream sequentially in contiguous OS reads
            n_al = len(p_idx)
            with open(bed_path, "rb") as f_bed:
                magic = f_bed.read(3)
                if magic != b"\x6c\x1b\x01":
                    raise ValueError(f"Invalid PLINK SNP-major magic on {bed_path.name}")
                s0 = 0
                while s0 < n_al:
                    s1 = min(n_al, s0 + snp_chunk)
                    p_lo = int(p_idx[s0])
                    p_hi = int(p_idx[s1 - 1]) + 1
                    span = p_hi - p_lo
                    # If span is huge (e.g. gap across chromosomes), split at a smaller chunk
                    if span > snp_chunk * 12 and s1 - s0 > 2048:
                        s1 = s0 + 2048
                        p_hi = int(p_idx[s1 - 1]) + 1
                        span = p_hi - p_lo
                    f_bed.seek(3 + p_lo * bytes_per_snp)
                    raw_buf = f_bed.read(span * bytes_per_snp)
                    arr_b = np.frombuffer(raw_buf, dtype=np.uint8).reshape(span, bytes_per_snp)
                    rel_rows = p_idx[s0:s1] - p_lo
                    sel_b = arr_b[rel_rows]
                    g = _BASIS._PLINK_LUT[sel_b].reshape(s1 - s0, bytes_per_snp * 4)[:, :n_ind].copy()
                    fl = flips[s0:s1]
                    if np.any(fl):
                        rows = g[fl]
                        g[fl] = np.where(rows >= 0, 2 - rows, -1)
                    yield s0, s1, g
                    s0 = s1
    else:
        eg_mat = _BASIS.read_eigenstrat_geno_matrix(geno_file, n_ind, n_snp)

        def chunk_iter():
            for s0 in range(0, len(p_idx), snp_chunk):
                s1 = min(len(p_idx), s0 + snp_chunk)
                g = eg_mat[p_idx[s0:s1]].copy()
                fl = flips[s0:s1]
                if np.any(fl):
                    rows = g[fl]
                    g[fl] = np.where(rows >= 0, 2 - rows, -1)
                yield s0, s1, g

    t0 = time.time()
    n_ref = int(len(basis_data["ref_ids"]))
    coords, snp_counts, alpha_lsq = project_batch_lsq_shrink(
        chunk_iter(),
        V_al,
        af_al,
        sd_al,
        basis_data["eigenvalues"],
        float(basis_data["sigma_e2"]),
        int(len(basis_data["af"])),
        float(basis_data["proj_scalar"]),
        n_ind,
        n_ref,
    )
    dt = time.time() - t0
    m_basis_total = float(len(basis_data["af"]))
    scale_to_1240k = float(FULL_1240K_AUTOSOMAL_SNPS) / max(1.0, m_basis_total)

    records: List[Dict[str, object]] = []
    tier1 = 0
    tier2 = 0
    for i, sid in enumerate(sample_ids):
        m_i = int(snp_counts[i])
        a_i = float(alpha_lsq[i])
        if m_i < TIER2_MIN_BASIS_SNPS or a_i < TIER2_MIN_ALPHA or np.any(~np.isfinite(coords[i])):
            continue
        rec = janno.get(sid, {})
        raw_1240k = rec.get("AADR_SNPs_1240k", "") or rec.get("Nr_SNPs", "")
        snp_1240k = 0
        if raw_1240k and raw_1240k.lower() not in ("n/a", ".."):
            try:
                snp_1240k = int(float(raw_1240k))
            except ValueError:
                snp_1240k = 0
        if snp_1240k <= 0:
            snp_1240k = int(round(m_i * scale_to_1240k))
        if snp_1240k < TIER2_MIN_SNPS:
            continue
        is_t1 = (snp_1240k >= TIER1_MIN_SNPS) and (m_i >= TIER1_MIN_BASIS_SNPS) and (a_i >= TIER1_MIN_ALPHA)
        if is_t1:
            tier1 += 1
        else:
            tier2 += 1
        mt_c, x_c = parse_janno_contamination(rec)
        alt_ids = [
            a.strip()
            for a in rec.get("Alternative_IDs", "").split(";")
            if a.strip() and a.strip().lower() not in ("n/a", "..")
        ]
        for extra_col in ("Individual_ID", "AADR_Individual_ID", "AADR_Genetic_ID", "AADR_Skeletal_Code"):
            v = rec.get(extra_col, "").strip()
            if v and v.lower() not in ("n/a", "..", "unknown"):
                alt_ids.append(v)
        all_cids = sorted({c for c in [canonical_id(sid)] + [canonical_id(a) for a in alt_ids] if c})
        kin_edges = parse_janno_kinship(rec, all_cids)
        records.append(
            {
                "archive": archive_name,
                "package": pkg_dir.name,
                "sampleId": sid,
                "canonicalIds": all_cids,
                "groupName": rec.get("Group_Name", "") or sample_groups[i],
                "dateType": rec.get("Date_Type", ""),
                "sex": rec.get("Genetic_Sex", "") or rec.get("AADR_Molecular_Sex", ""),
                "assessment": rec.get("AADR_Assessment", ""),
                "country": rec.get("Country", "") or rec.get("AADR_Political_Entity", ""),
                "site": rec.get("Site", "") or rec.get("Location", "") or rec.get("AADR_Locality", ""),
                "lat": rec.get("Latitude", ""),
                "lon": rec.get("Longitude", ""),
                "dateMedian": rec.get("Date_BC_AD_Median", ""),
                "dateStart": rec.get("Date_BC_AD_Start", ""),
                "dateStop": rec.get("Date_BC_AD_Stop", ""),
                "yHaplogroup": rec.get("Y_Haplogroup", "") or rec.get("AADR_Y_Haplogroup_Terminal_Mutation", ""),
                "mtHaplogroup": rec.get("MT_Haplogroup", "") or rec.get("AADR_mtDNA_Haplogroup", ""),
                "snpCount": snp_1240k,
                "basisSnpCount": m_i,
                "alphaLsq": round(a_i, 6),
                "lowCoverageFlag": not is_t1,
                "mtContaminationPct": round(mt_c, 4) if mt_c is not None else None,
                "chrXContaminationPct": round(x_c, 4) if x_c is not None else None,
                "kinshipEdges": kin_edges,
                "coords": [round(float(v), 6) for v in coords[i]],
            }
        )
    print(
        f"  [PROJ] {archive_name}/{pkg_dir.name}: N={n_ind}, aligned={len(p_idx)}, "
        f"tier1={tier1}, tier2={tier2} ({dt:.1f}s)",
        flush=True,
    )
    return records


def run_self_test() -> None:
    """Verify lsqproject + shrinkmode recovery, allele alignment, and female ANGSD guard."""
    rng = np.random.default_rng(7)
    n_ind, n_snp = 60, 1200
    base_p = rng.uniform(0.2, 0.8, size=n_snp)
    geno = np.empty((n_snp, n_ind), dtype=np.int8)
    for pop in range(3):
        p_pop = np.clip(base_p + rng.normal(0.0, 0.14, size=n_snp), 0.05, 0.95)
        geno[:, pop * 20 : (pop + 1) * 20] = rng.binomial(2, p_pop[:, None], size=(n_snp, 20)).astype(np.int8)
    svd = _BASIS.compute_exact_svd_basis(
        None, geno, np.arange(n_snp, dtype=np.int32), np.arange(n_ind, dtype=np.int32), k_dims=25
    )
    coords, cnts, alphas = project_batch_lsq_shrink(
        [(0, n_snp, geno)],
        svd["V"],
        svd["af"],
        svd["sd"],
        svd["eigenvalues"],
        float(svd["sigma_e2"]),
        n_snp,
        float(svd["proj_scalar"]),
        n_ind,
        n_ind,
        min_snps=100,
    )
    max_diff = float(np.max(np.abs(coords - svd["ref_coords"])))
    assert max_diff < 1e-6, f"Complete-data lsqproject mismatch: {max_diff}"
    assert np.all(cnts == n_snp) and np.all(alphas >= 0.999999)

    # Verify non-vacuous shrinkmode regularization under 75% missingness
    geno_miss = geno.copy()
    geno_miss[n_snp // 4 :, :] = -1
    _, cnts_m, alphas_m = project_batch_lsq_shrink(
        [(0, n_snp, geno_miss)],
        svd["V"],
        svd["af"],
        svd["sd"],
        svd["eigenvalues"],
        float(svd["sigma_e2"]),
        n_snp,
        float(svd["proj_scalar"]),
        n_ind,
        n_ind,
        min_snps=100,
    )
    assert np.all(cnts_m == n_snp // 4) and np.all(alphas_m < 0.999), f"shrinkmode must attenuate under 75% missingness: {alphas_m[0]}"

    # Verify safe_pkg_file refuses path traversal and empty strings
    assert safe_pkg_file(_HERE, "../package.json") is None
    assert safe_pkg_file(_HERE, "") is None
    assert safe_pkg_file(_HERE, ".") is None

    mt_f, x_f = parse_janno_contamination(
        {"Genetic_Sex": "F", "Contamination": "0.30", "Contamination_Meas": "ANGSD", "Contamination_Note": "ANGSD_Xcontam"}
    )
    assert mt_f is None and x_f is None, "Female ANGSD_Xcontam must be ignored"
    mt_m, x_m = parse_janno_contamination(
        {"Genetic_Sex": "M", "Contamination": "0.005", "Contamination_Meas": "ANGSD", "Contamination_Note": "ANGSD_Xcontam"}
    )
    assert x_m is not None and abs(x_m - 0.5) < 1e-6, f"Male ANGSD_Xcontam failed: {x_m}"
    print(f"[SELF-TEST PASS] lsqproject exact recovery max_diff={max_diff:.2e}, female ANGSD guard ok")


def main() -> None:
    ap = argparse.ArgumentParser(description="Project open Poseidon/AADR archives onto OpenPCA-25.")
    ap.add_argument("--cache-dir", type=Path, help="External scratch directory containing archives/")
    ap.add_argument("--basis-dir", type=Path, help="Directory holding openpca25_basis.npz + meta JSON")
    ap.add_argument("--out", type=Path, help="Output JSONL path for projected records")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()

    if args.self_test:
        run_self_test()
        return
    if not args.cache_dir:
        ap.error("--cache-dir is required unless --self-test is set")

    basis_dir = args.basis_dir or (args.cache_dir / "openpca25-basis")
    out_path = args.out or (args.cache_dir / "openpca25-projections" / "openpca25_projections.jsonl")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    work_dir = args.cache_dir / "work"

    meta, basis_data = load_frozen_basis(basis_dir)
    print(
        f"[BASIS] Verified {meta['paneReferencePanelId']} sha256={meta['paneBasisSha256'][:16]}... "
        f"(N_ref={meta['paneSampleCount']}, M={meta['snpCount']})",
        flush=True,
    )
    b_chrs = basis_data["chr"]
    b_poss = basis_data["pos"]
    b_a1s = basis_data["a1"].tolist()
    b_a2s = basis_data["a2"].tolist()
    basis_chr_pos: Dict[Tuple[int, int], int] = {
        (int(b_chrs[i]), int(b_poss[i])): i for i in range(len(b_chrs))
    }

    archives_root = args.cache_dir / "archives"
    pkg_list: List[Tuple[str, Path]] = []
    aadr_pkg = archives_root / "AADR_v66_p1_1240K"
    if (aadr_pkg / "POSEIDON.yml").exists():
        pkg_list.append(("aadr-archive", aadr_pkg))
    for arch in ("minotaur-archive", "community-archive"):
        adir = archives_root / arch
        if adir.exists():
            for child in sorted(adir.iterdir()):
                if child.is_dir() and (child / "POSEIDON.yml").exists():
                    pkg_list.append((arch, child))

    print(f"[PROJECT] Found {len(pkg_list)} Poseidon packages to project", flush=True)
    t0 = time.time()
    total_recs = 0
    tmp_out = out_path.with_suffix(".jsonl.part")
    with open(tmp_out, "w", encoding="utf-8") as fout:
        for arch, pdir in pkg_list:
            recs = project_poseidon_package(
                pdir, arch, work_dir, basis_chr_pos, basis_data, b_a1s, b_a2s
            )
            for r in recs:
                fout.write(json.dumps(r, separators=(",", ":")) + "\n")
            total_recs += len(recs)
    os.replace(tmp_out, out_path)
    print(f"[DONE] Projected {total_recs} archive records in {time.time() - t0:.1f}s -> {out_path}", flush=True)


if __name__ == "__main__":
    main()
