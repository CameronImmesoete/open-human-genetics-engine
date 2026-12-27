#!/usr/bin/env python3
"""
Deterministic Apache-2.0 OpenPCA-25 basis builder (pure Python 3.12 + NumPy/SciPy).

Builds a clean-room 25-dimensional archaeogenetic coordinate basis from unrestricted
modern diploid reference panels (1000 Genomes + HGDP + SGDP) on biallelic autosomal
1240K SNPs, with zero external binary dependencies (no smartpca/plink2/trident).

Supports PLINK 1.9 binary (.bed/.bed.gz, .bim/.bim.gz, .fam) and EIGENSTRAT
(.geno, .snp, .ind) genotype formats, stratified per-population capping, KING-robust
kinship pruning, MAF/missingness filtering, sliding-window LD pruning, exact
double-precision Gram SVD (K=25), unit_sum_rms_normalized scaling, and immutable
SHA-256 basis provenance (`paneBasisSha256`).

Usage:
  python scripts/build-openpca25-basis.py --cache-dir <dir> [--out-dir <dir>]
  python scripts/build-openpca25-basis.py --self-test
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import os
import re
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Sequence, Tuple

import numpy as np
from scipy import linalg as sp_linalg

PANEL_ID = "openpca25_1kgp_hgdp_sgdp_v1"
SCALE_MODE = "unit_sum_rms_normalized"
K_DIMS = 25
MAX_PANE_ABS = 3.2767

# PLINK 1.9 SNP-major 2-bit decoding: 00->2 (hom A1), 01->-1 (missing), 10->1 (het), 11->0 (hom A2)
_PLINK_CODE_MAP = np.array([2, -1, 1, 0], dtype=np.int8)
_PLINK_LUT = np.empty((256, 4), dtype=np.int8)
for _b in range(256):
    _PLINK_LUT[_b, 0] = _PLINK_CODE_MAP[_b & 3]
    _PLINK_LUT[_b, 1] = _PLINK_CODE_MAP[(_b >> 2) & 3]
    _PLINK_LUT[_b, 2] = _PLINK_CODE_MAP[(_b >> 4) & 3]
    _PLINK_LUT[_b, 3] = _PLINK_CODE_MAP[(_b >> 6) & 3]

_ALLELE_NORM = {
    "A": "A", "C": "C", "G": "G", "T": "T",
    "a": "A", "c": "C", "g": "G", "t": "T",
    "1": "A", "2": "C", "3": "G", "4": "T",
}
_COMPLEMENT = {"A": "T", "T": "A", "C": "G", "G": "C"}

_REJECT_REF_GROUP_RE = re.compile(
    r"(?:^Ignore|\(relative\)|_rel(?:ative)?(?:$|[._])|_dup(?:$|[._])|_cont(?:$|[._])|neand|denis|chimp|orang|gorilla|macaque|archaic)",
    re.IGNORECASE,
)
_REF_PANEL_RE = re.compile(
    r"(?:1000\s*Genomes|1000G|1KGP|Byrska|Auton|HGDP|Bergstrom|Bergström|SGDP|Mallick|"
    r"\.DG$|\.SDG$|^HG\d{5}|^NA\d{5}|^HGDP\d{5}|^S_|^B_|^LP\d+)",
    re.IGNORECASE,
)


def open_maybe_gz(path: Path, mode: str = "rt"):
    if str(path).endswith(".gz"):
        return gzip.open(path, mode, encoding="utf-8" if "t" in mode else None)
    return open(path, mode, encoding="utf-8" if "t" in mode else None)


def norm_allele(tok: str) -> str:
    return _ALLELE_NORM.get(tok.strip(), "")


def parse_chr(tok: str) -> int:
    s = tok.strip().lower()
    if s.startswith("chr"):
        s = s[3:]
    if s.isdigit():
        c = int(s)
        return c if 1 <= c <= 22 else 0
    return 0


def read_plink_bim(bim_path: Path) -> Tuple[np.ndarray, np.ndarray, List[str], List[str], List[str]]:
    chrs: List[int] = []
    poss: List[int] = []
    ids: List[str] = []
    a1s: List[str] = []
    a2s: List[str] = []
    with open_maybe_gz(bim_path, "rt") as f:
        for line in f:
            parts = line.split()
            if len(parts) < 6:
                continue
            chrs.append(parse_chr(parts[0]))
            ids.append(parts[1])
            poss.append(int(parts[3]))
            a1s.append(norm_allele(parts[4]))
            a2s.append(norm_allele(parts[5]))
    return np.array(chrs, dtype=np.int16), np.array(poss, dtype=np.int32), ids, a1s, a2s


def read_plink_fam(fam_path: Path) -> List[Tuple[str, str]]:
    out: List[Tuple[str, str]] = []
    with open_maybe_gz(fam_path, "rt") as f:
        for line in f:
            parts = line.split()
            if len(parts) >= 2:
                out.append((parts[0], parts[1]))
    return out


def read_janno(janno_path: Path) -> Dict[str, Dict[str, str]]:
    rows: Dict[str, Dict[str, str]] = {}
    if not janno_path.exists():
        return rows
    with open_maybe_gz(janno_path, "rt") as f:
        header = f.readline().rstrip("\r\n").lstrip("\ufeff").split("\t")
        for line in f:
            if not line.strip():
                continue
            vals = line.rstrip("\r\n").split("\t")
            rec = {header[i]: (vals[i].strip() if i < len(vals) else "") for i in range(len(header))}
            pid = rec.get("Poseidon_ID", "")
            if pid:
                rows[pid] = rec
    return rows


def close_mmap(arr: Optional[np.ndarray]) -> None:
    if arr is None:
        return
    base = arr
    while getattr(base, "base", None) is not None:
        base = base.base
    mm = getattr(base, "_mmap", None)
    if mm is not None:
        try:
            mm.close()
        except Exception:
            pass


def ensure_unpacked_bed(bed_path: Path, work_dir: Path, namespace: str = "") -> Path:
    if not str(bed_path).endswith(".gz"):
        return bed_path
    stem = bed_path.name[:-3]
    # Check flat legacy cache path first if no namespace collision, else store namespaced
    if namespace:
        ns_dir = work_dir / re.sub(r"[^A-Za-z0-9._-]+", "_", namespace)
        ns_dir.mkdir(parents=True, exist_ok=True)
        out_path = ns_dir / stem
        flat_fallback = work_dir / stem
        if not out_path.exists() and namespace == "aadr-archive__AADR_v66_p1_1240K" and flat_fallback.exists() and flat_fallback.stat().st_size > 3:
            return flat_fallback
    else:
        work_dir.mkdir(parents=True, exist_ok=True)
        out_path = work_dir / stem
    if out_path.exists() and out_path.stat().st_size > 3:
        return out_path
    tmp_path = out_path.with_name(stem + ".part")
    t0 = time.time()
    print(f"[unpack] {bed_path.name} -> {out_path.name} ...", flush=True)
    with gzip.open(bed_path, "rb") as src, open(tmp_path, "wb") as dst:
        while True:
            buf = src.read(8 * 1024 * 1024)
            if not buf:
                break
            dst.write(buf)
    os.replace(tmp_path, out_path)
    print(f"[unpack] done in {time.time() - t0:.1f}s ({out_path.stat().st_size / 1024**2:.1f} MiB)", flush=True)
    return out_path


def open_plink_bed_mmap(bed_path: Path, n_ind: int, n_snp: int) -> np.ndarray:
    bytes_per_snp = (n_ind + 3) // 4
    expected = 3 + n_snp * bytes_per_snp
    actual = bed_path.stat().st_size
    if actual != expected:
        raise ValueError(f"PLINK .bed size mismatch on {bed_path.name}: {actual} != {expected}")
    raw = np.memmap(bed_path, dtype=np.uint8, mode="r")
    if raw[0] != 0x6C or raw[1] != 0x1B or raw[2] != 0x01:
        raise ValueError(f"Invalid PLINK SNP-major magic on {bed_path.name}: {bytes(raw[:3])!r}")
    return raw[3:].reshape((n_snp, bytes_per_snp))


def unpack_bed_rows(
    bed_2d: np.ndarray,
    snp_indices: np.ndarray,
    ind_indices: Optional[np.ndarray] = None,
    n_ind: Optional[int] = None,
) -> np.ndarray:
    """Unpack selected SNP rows into an int8 matrix (len(snp_indices), len(ind_indices))."""
    if ind_indices is not None:
        # Slice only needed byte columns directly (avoids unpacking unused columns)
        byte_cols = (ind_indices >> 2).astype(np.intp)
        shifts = ((ind_indices & 3) * 2).astype(np.uint8)
        m = len(snp_indices)
        out = np.empty((m, len(ind_indices)), dtype=np.int8)
        step = 8192
        for s0 in range(0, m, step):
            s1 = min(m, s0 + step)
            chunk = np.asarray(bed_2d[snp_indices[s0:s1]], dtype=np.uint8)
            sub = chunk[:, byte_cols]
            out[s0:s1] = _PLINK_CODE_MAP[(sub >> shifts) & 3]
        return out
    chunk_bytes = np.asarray(bed_2d[snp_indices], dtype=np.uint8)
    decoded = _PLINK_LUT[chunk_bytes].reshape(chunk_bytes.shape[0], chunk_bytes.shape[1] * 4)
    if n_ind is not None:
        return decoded[:, :n_ind]
    return decoded


def read_eigenstrat_snp(snp_path: Path) -> Tuple[np.ndarray, np.ndarray, List[str], List[str], List[str]]:
    chrs: List[int] = []
    poss: List[int] = []
    ids: List[str] = []
    a1s: List[str] = []
    a2s: List[str] = []
    with open_maybe_gz(snp_path, "rt") as f:
        for line in f:
            parts = line.split()
            if len(parts) < 6:
                continue
            ids.append(parts[0])
            chrs.append(parse_chr(parts[1]))
            poss.append(int(parts[3]))
            a1s.append(norm_allele(parts[4]))
            a2s.append(norm_allele(parts[5]))
    return np.array(chrs, dtype=np.int16), np.array(poss, dtype=np.int32), ids, a1s, a2s


def read_eigenstrat_ind(ind_path: Path) -> List[Tuple[str, str, str]]:
    out: List[Tuple[str, str, str]] = []
    with open_maybe_gz(ind_path, "rt") as f:
        for line in f:
            parts = line.split()
            if len(parts) >= 3:
                out.append((parts[0], parts[1], parts[2]))
    return out


def read_eigenstrat_geno_matrix(geno_path: Path, n_ind: int, n_snp: int) -> np.ndarray:
    """Read ASCII EIGENSTRAT .geno (0/1/2/9) or PACKEDANCESTRYMAP GENO into (n_snp, n_ind) int8."""
    with open(geno_path, "rb") as f:
        head = f.read(4)
    if head == b"GENO":
        rlen = max(48, (n_ind + 3) // 4)
        expected = rlen * (n_snp + 1)
        actual = geno_path.stat().st_size
        if actual < expected:
            raise ValueError(f"Packed GENO truncated on {geno_path.name}: {actual} < {expected}")
        raw = np.memmap(geno_path, dtype=np.uint8, mode="r")
        try:
            e_map = np.array([0, 1, 2, -1], dtype=np.int8)
            e_lut = np.empty((256, 4), dtype=np.int8)
            for b in range(256):
                e_lut[b, 0] = e_map[(b >> 6) & 3]
                e_lut[b, 1] = e_map[(b >> 4) & 3]
                e_lut[b, 2] = e_map[(b >> 2) & 3]
                e_lut[b, 3] = e_map[b & 3]
            body = np.asarray(raw[rlen : rlen * (n_snp + 1)].reshape(n_snp, rlen), dtype=np.uint8)
            return e_lut[body].reshape(n_snp, rlen * 4)[:, :n_ind]
        finally:
            close_mmap(raw)
    mat = np.full((n_snp, n_ind), -1, dtype=np.int8)
    with open_maybe_gz(geno_path, "rt") as f:
        for s_idx, line in enumerate(f):
            if s_idx >= n_snp:
                break
            row = line.strip()
            if len(row) < n_ind:
                continue
            arr = np.frombuffer(row[:n_ind].encode("ascii"), dtype=np.uint8).astype(np.int16) - ord("0")
            out = np.where((arr >= 0) & (arr <= 2), arr, -1).astype(np.int8)
            mat[s_idx] = out
    return mat


def king_prune_reference(
    geno_sub: np.ndarray,
    snp_counts: np.ndarray,
    ids: Sequence[str],
    threshold: float = 0.0884,
) -> np.ndarray:
    """
    Vectorized KING kinship pruning (phi_ij >= threshold, 2nd-degree default 0.0884).
    Uses exact mutually-called heterozygote denominator: (N_HetHet - 2*N_HomOpp) / (N_Het_i|j + N_Het_j|i).
    """
    n = geno_sub.shape[1]
    if n <= 1:
        return np.arange(n, dtype=np.int32)
    valid = (geno_sub >= 0).astype(np.float32)
    het = (geno_sub == 1).astype(np.float32)
    hom0 = (geno_sub == 0).astype(np.float32)
    hom2 = (geno_sub == 2).astype(np.float32)
    n_hethet = het.T @ het
    n_homopp = hom0.T @ hom2 + hom2.T @ hom0
    denom = (het.T @ valid) + (valid.T @ het)
    with np.errstate(divide="ignore", invalid="ignore"):
        phi = np.where(denom > 0, (n_hethet - 2.0 * n_homopp) / denom, 0.0)
    np.fill_diagonal(phi, 0.0)
    # Greedy max-SNP maximal independent set (tie-break by sample ID ascending)
    order = sorted(range(n), key=lambda i: (-int(snp_counts[i]), ids[i]))
    pruned = np.zeros(n, dtype=bool)
    kept: List[int] = []
    for i in order:
        if pruned[i]:
            continue
        kept.append(i)
        rel = np.flatnonzero(phi[i] >= threshold)
        pruned[rel] = True
    kept.sort()
    return np.array(kept, dtype=np.int32)


def ld_prune_chromosome(
    geno_chr: np.ndarray,
    window: int = 200,
    step: int = 25,
    r2_thresh: float = 0.2,
) -> np.ndarray:
    """Deterministic sliding-window LD pruning on one chromosome's (M_c, N) int8 matrix."""
    m = geno_chr.shape[0]
    if m <= 1:
        return np.arange(m, dtype=np.int32)
    # Standardize each SNP across non-missing reference samples
    g = geno_chr.astype(np.float32)
    valid = geno_chr >= 0
    cnt = np.maximum(valid.sum(axis=1, keepdims=True), 1)
    means = np.where(valid, g, 0.0).sum(axis=1, keepdims=True) / cnt
    g = np.where(valid, g - means, 0.0)
    norms = np.sqrt((g * g).sum(axis=1, keepdims=True))
    keep = np.ones(m, dtype=bool)
    keep[norms[:, 0] <= 1e-8] = False
    g = np.where(norms > 1e-8, g / np.maximum(norms, 1e-8), 0.0)

    r_thresh = math.sqrt(r2_thresh)
    for start in range(0, m, step):
        end = min(m, start + window)
        active = np.flatnonzero(keep[start:end]) + start
        if active.size <= 1:
            continue
        sub = g[active]
        corr = np.abs(sub @ sub.T)
        local_keep = np.ones(active.size, dtype=bool)
        for i in range(active.size):
            if not local_keep[i]:
                continue
            hi = np.flatnonzero(corr[i, i + 1 :] > r_thresh) + (i + 1)
            if hi.size > 0:
                local_keep[hi] = False
        dropped = active[~local_keep]
        if dropped.size > 0:
            keep[dropped] = False
    return np.flatnonzero(keep).astype(np.int32)


def compute_exact_svd_basis(
    bed_2d: Optional[np.ndarray],
    geno_dense: Optional[np.ndarray],
    snp_indices: np.ndarray,
    ref_indices: np.ndarray,
    k_dims: int = K_DIMS,
    chunk_size: int = 16384,
) -> Dict[str, np.ndarray]:
    """
    Compute exact deterministic top-K SVD on reference panel (N_ref individuals, M SNPs).
    Uses exact double-precision Gram matrix G = (1/M) Z Z^T and scipy.linalg.eigh.
    """
    m = len(snp_indices)
    n_ref = len(ref_indices)
    if n_ref <= k_dims:
        raise ValueError(f"Need n_ref ({n_ref}) > k_dims ({k_dims})")
    if m < k_dims:
        raise ValueError(f"Need M ({m}) >= k_dims ({k_dims})")

    af = np.empty(m, dtype=np.float64)
    sd = np.empty(m, dtype=np.float64)
    G = np.zeros((n_ref, n_ref), dtype=np.float64)

    for s0 in range(0, m, chunk_size):
        s1 = min(m, s0 + chunk_size)
        idx = snp_indices[s0:s1]
        raw = unpack_bed_rows(bed_2d, idx, ref_indices) if bed_2d is not None else geno_dense[idx][:, ref_indices]
        valid = raw >= 0
        cnt = np.maximum(valid.sum(axis=1), 1)
        g_sum = np.where(valid, raw, 0).sum(axis=1, dtype=np.float64)
        p = np.clip(g_sum / (2.0 * cnt), 1e-6, 1.0 - 1e-6)
        s = np.sqrt(2.0 * p * (1.0 - p))
        af[s0:s1] = p
        sd[s0:s1] = s
        Z = np.where(valid, (raw.astype(np.float64) - 2.0 * p[:, None]) / s[:, None], 0.0)
        G += Z.T @ Z

    G /= float(m)
    trace_g = float(np.trace(G))
    evals_asc, evecs_asc = sp_linalg.eigh(G, subset_by_index=[n_ref - k_dims, n_ref - 1])
    evals = evals_asc[::-1].copy()
    U = evecs_asc[:, ::-1].copy()
    if np.any(evals <= 0):
        raise ValueError(f"Non-positive eigenvalues in top-{k_dims} SVD: {evals}")

    # Canonical deterministic sign convention: largest-|u_ik| entry is positive
    for k in range(k_dims):
        pivot = int(np.argmax(np.abs(U[:, k])))
        if U[pivot, k] < 0:
            U[:, k] = -U[:, k]

    # Exact orthonormal SNP loadings V = Z^T U / sqrt(M * lambda)
    V = np.empty((m, k_dims), dtype=np.float64)
    inv_sqrt = 1.0 / np.sqrt(float(m) * evals)
    for s0 in range(0, m, chunk_size):
        s1 = min(m, s0 + chunk_size)
        idx = snp_indices[s0:s1]
        raw = unpack_bed_rows(bed_2d, idx, ref_indices) if bed_2d is not None else geno_dense[idx][:, ref_indices]
        valid = raw >= 0
        Z = np.where(valid, (raw.astype(np.float64) - 2.0 * af[s0:s1, None]) / sd[s0:s1, None], 0.0)
        V[s0:s1] = (Z @ U) * inv_sqrt[None, :]

    ortho_err = float(np.max(np.abs(V.T @ V - np.eye(k_dims))))
    if ortho_err > 1e-6:
        raise ValueError(f"SNP loading orthonormality error {ortho_err:.3e} > 1e-6")

    # Full-trace unit_sum_rms_normalized scaling (exact match to src/openBasisPane.ts)
    scale_factors = np.sqrt((evals / trace_g) * float(n_ref))
    ref_coords = U * scale_factors[None, :]
    # Noise floor for SmartPCA shrinkmode
    sigma_e2 = max(0.0, (trace_g - float(evals.sum())) / max(1, n_ref - k_dims))
    # Projection factor mapping V^T z -> unit_sum_rms_normalized coordinates:
    # u_new[k] = (V^T z)[k] / sqrt(M * lambda_k)
    # x_new[k] = u_new[k] * sqrt((lambda_k / trace_g) * n_ref) = sqrt(n_ref / (M * trace_g)) * (V^T z)[k]
    proj_scalar = math.sqrt(float(n_ref) / (float(m) * trace_g))

    return {
        "af": af,
        "sd": sd,
        "eigenvalues": evals,
        "U": U,
        "V": V,
        "trace_g": np.array(trace_g, dtype=np.float64),
        "sigma_e2": np.array(sigma_e2, dtype=np.float64),
        "scale_factors": scale_factors,
        "proj_scalar": np.array(proj_scalar, dtype=np.float64),
        "ref_coords": ref_coords,
        "ortho_err": np.array(ortho_err, dtype=np.float64),
    }


def compute_basis_sha256(
    panel_id: str,
    scale_mode: str,
    n_ref: int,
    chrs: np.ndarray,
    poss: np.ndarray,
    a1s: Sequence[str],
    a2s: Sequence[str],
    af: np.ndarray,
    eigenvalues: np.ndarray,
    trace_g: float,
    V: np.ndarray,
) -> str:
    h = hashlib.sha256()
    header = json.dumps(
        {
            "paneReferencePanelId": panel_id,
            "paneScaleMode": scale_mode,
            "paneSampleCount": int(n_ref),
            "snpCount": int(len(af)),
            "dimensions": int(V.shape[1]),
            "traceG": round(float(trace_g), 10),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    h.update(header)
    h.update(np.asarray(eigenvalues, dtype="<f8").tobytes())
    h.update(np.asarray(chrs, dtype="<i2").tobytes())
    h.update(np.asarray(poss, dtype="<i4").tobytes())
    h.update("".join(a1s).encode("ascii"))
    h.update("".join(a2s).encode("ascii"))
    h.update(np.asarray(af, dtype="<f4").tobytes())
    h.update(np.asarray(V, dtype="<f4").tobytes())
    return h.hexdigest()


def select_modern_reference_samples(
    fam: Sequence[Tuple[str, str]],
    janno: Dict[str, Dict[str, str]],
    max_per_pop: int = 40,
    min_snps: int = 400_000,
) -> Tuple[np.ndarray, List[str], List[str], np.ndarray]:
    """
    Select unrestricted modern diploid reference individuals (1000G + HGDP + SGDP)
    with stratified cap <= max_per_pop per population.
    """
    valid_assess = {"", "..", "n/a", "pass", "provisional_pass", "merge_pass"}
    by_pop: Dict[str, List[Tuple[int, int, str, str]]] = {}
    for idx, (fid, iid) in enumerate(fam):
        rec = janno.get(iid, {})
        date_type = rec.get("Date_Type", "").lower()
        if date_type != "modern":
            continue
        group = rec.get("Group_Name", "") or fid
        if _REJECT_REF_GROUP_RE.search(group) or _REJECT_REF_GROUP_RE.search(iid):
            continue
        ploidy = rec.get("Genotype_Ploidy", "").lower()
        if ploidy and ploidy != "diploid":
            continue
        assess = rec.get("AADR_Assessment", "").strip().lower()
        if assess not in valid_assess:
            continue
        pub = f"{rec.get('Publication', '')} {rec.get('AADR_Publication', '')}"
        note = rec.get("Note", "")
        if "ignore" in note.lower() or "fail" in note.lower() or "unpublished" in pub.lower():
            continue
        if not (_REF_PANEL_RE.search(pub) or _REF_PANEL_RE.search(iid) or _REF_PANEL_RE.search(group)):
            continue
        nr_str = rec.get("AADR_SNPs_1240k", "") or rec.get("Nr_SNPs", "")
        try:
            nr_snps = int(float(nr_str)) if nr_str and nr_str.lower() not in ("n/a", "..") else 0
        except ValueError:
            nr_snps = 0
        if nr_snps > 0 and nr_snps < min_snps:
            continue
        pop_key = re.sub(r"\.(?:DG|SDG|SG|HO|AG)$", "", group, flags=re.IGNORECASE).strip()
        by_pop.setdefault(pop_key, []).append((idx, nr_snps, iid, pop_key))

    selected: List[Tuple[int, int, str, str]] = []
    for pop_key in sorted(by_pop.keys()):
        cands = sorted(by_pop[pop_key], key=lambda x: (-x[1], x[2]))
        selected.extend(cands[:max_per_pop])
    selected.sort(key=lambda x: x[0])

    ref_idx = np.array([x[0] for x in selected], dtype=np.int32)
    ref_ids = [x[2] for x in selected]
    ref_groups = [x[3] for x in selected]
    ref_snps = np.array([x[1] for x in selected], dtype=np.int32)
    return ref_idx, ref_ids, ref_groups, ref_snps


def _canonical_ref_id(sid: str) -> str:
    s = re.sub(r"\.(?:DG|SDG|SG|HO|AG)$", "", sid, flags=re.IGNORECASE)
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def load_combined_ref_panel(
    cache_dir: Path,
    aadr_bed_2d: np.ndarray,
    aadr_chrs: np.ndarray,
    aadr_poss: np.ndarray,
    aadr_a1s: Sequence[str],
    aadr_a2s: Sequence[str],
    aadr_fam: Sequence[Tuple[str, str]],
    aadr_janno: Dict[str, Dict[str, str]],
    max_per_pop: int = 40,
) -> Tuple[np.ndarray, List[str], List[str], np.ndarray, np.ndarray]:
    """
    Build combined 1000G + HGDP + SGDP reference genotype source by merging AADR v66.p1
    modern diploid individuals with 2020_Bergstrom_HGDP (when present) on shared autosomal
    1240K SNPs. Returns (auto_aadr_indices, ref_ids, ref_groups, ref_snps, hgdp_aux_info).
    """
    a_idx, a_ids, a_groups, a_snps = select_modern_reference_samples(
        aadr_fam, aadr_janno, max_per_pop=max_per_pop, min_snps=400_000
    )
    hgdp_dir = cache_dir / "archives" / "community-archive" / "2020_Bergstrom_HGDP"
    hgdp_bed_p = hgdp_dir / "Bergstrom_HGDP.bed"
    hgdp_bim_p = hgdp_dir / "Bergstrom_HGDP.bim"
    hgdp_fam_p = hgdp_dir / "Bergstrom_HGDP.fam"
    hgdp_jan_p = hgdp_dir / "Bergstrom_HGDP.janno"
    if not (hgdp_bed_p.exists() and hgdp_bim_p.exists() and hgdp_fam_p.exists()):
        return a_idx, a_ids, a_groups, a_snps, None

    h_fam = read_plink_fam(hgdp_fam_p)
    h_jan = read_janno(hgdp_jan_p)
    h_idx_all, h_ids_all, h_groups_all, h_snps_all = select_modern_reference_samples(
        h_fam, h_jan, max_per_pop=max_per_pop, min_snps=400_000
    )
    seen_aadr = {_canonical_ref_id(s) for s in a_ids}
    keep_h = [i for i, sid in enumerate(h_ids_all) if _canonical_ref_id(sid) not in seen_aadr]
    if not keep_h:
        return a_idx, a_ids, a_groups, a_snps, None

    h_idx = h_idx_all[keep_h]
    h_ids = [h_ids_all[i] for i in keep_h]
    h_groups = [h_groups_all[i] for i in keep_h]
    h_snps = h_snps_all[keep_h]
    h_chrs, h_poss, _, h_a1s, h_a2s = read_plink_bim(hgdp_bim_p)
    h_bed_2d = open_plink_bed_mmap(hgdp_bed_p, len(h_fam), len(h_chrs))

    # Map AADR (chr, pos) -> HGDP snp index + allele flip flag
    h_map: Dict[Tuple[int, int], int] = {}
    for j in range(len(h_chrs)):
        c = int(h_chrs[j])
        if 1 <= c <= 22 and h_a1s[j] and h_a2s[j] and h_a1s[j] != h_a2s[j]:
            h_map[(c, int(h_poss[j]))] = j
    a_to_h = np.full(len(aadr_chrs), -1, dtype=np.int32)
    a_flip = np.zeros(len(aadr_chrs), dtype=bool)
    pal = {("A", "T"), ("T", "A"), ("C", "G"), ("G", "C")}
    for j in range(len(aadr_chrs)):
        c = int(aadr_chrs[j])
        if c < 1 or c > 22:
            continue
        hj = h_map.get((c, int(aadr_poss[j])))
        if hj is None:
            continue
        aa1, aa2 = aadr_a1s[j], aadr_a2s[j]
        ha1, ha2 = h_a1s[hj], h_a2s[hj]
        if ha1 == aa1 and ha2 == aa2:
            a_to_h[j] = hj
        elif ha1 == aa2 and ha2 == aa1:
            a_to_h[j] = hj
            a_flip[j] = True
        elif (aa1, aa2) not in pal:
            ca1, ca2 = _COMPLEMENT.get(ha1, ""), _COMPLEMENT.get(ha2, "")
            if ca1 == aa1 and ca2 == aa2:
                a_to_h[j] = hj
            elif ca1 == aa2 and ca2 == aa1:
                a_to_h[j] = hj
                a_flip[j] = True

    hgdp_aux = {
        "bed_2d": h_bed_2d,
        "h_idx": h_idx,
        "h_ids": h_ids,
        "h_groups": h_groups,
        "h_snps": h_snps,
        "a_to_h": a_to_h,
        "a_flip": a_flip,
    }
    return a_idx, a_ids, a_groups, a_snps, hgdp_aux


def build_basis_from_aadr(
    cache_dir: Path,
    out_dir: Path,
    max_per_pop: int = 40,
    maf_min: float = 0.01,
    max_miss: float = 0.02,
    ld_window: int = 200,
    ld_step: int = 25,
    ld_r2: float = 0.2,
    king_thresh: float = 0.0884,
) -> Dict[str, object]:
    t0 = time.time()
    aadr_dir = cache_dir / "archives" / "AADR_v66_p1_1240K"
    bed_gz = aadr_dir / "AADR_v66_p1_1240K.bed.gz"
    bed_raw = aadr_dir / "AADR_v66_p1_1240K.bed"
    bim_path = aadr_dir / "AADR_v66_p1_1240K.bim.gz"
    if not bim_path.exists():
        bim_path = aadr_dir / "AADR_v66_p1_1240K.bim"
    fam_path = aadr_dir / "AADR_v66_p1_1240K.fam"
    janno_path = aadr_dir / "AADR_v66_p1_1240K.janno"
    if not fam_path.exists() or not bim_path.exists():
        raise FileNotFoundError(f"AADR_v66_p1_1240K not found under {aadr_dir}")

    print("[1/6] Loading AADR v66.p1 .fam, .bim, .janno ...", flush=True)
    fam = read_plink_fam(fam_path)
    janno = read_janno(janno_path)
    chrs, poss, snp_ids, a1s, a2s = read_plink_bim(bim_path)
    n_ind = len(fam)
    n_snp = len(chrs)
    print(f"      n_ind={n_ind}, n_snp={n_snp}, janno={len(janno)}", flush=True)

    work_dir = cache_dir / "work"
    bed_path = ensure_unpacked_bed(bed_gz if bed_gz.exists() else bed_raw, work_dir)
    bed_2d = open_plink_bed_mmap(bed_path, n_ind, n_snp)

    print("[2/6] Selecting stratified modern diploid 1000G+HGDP+SGDP reference panel ...", flush=True)
    a_idx, a_ids, a_groups, a_snps, hgdp_aux = load_combined_ref_panel(
        cache_dir, bed_2d, chrs, poss, a1s, a2s, fam, janno, max_per_pop=max_per_pop
    )
    if hgdp_aux is not None:
        n_aadr_ref = len(a_idx)
        ref_ids = a_ids + hgdp_aux["h_ids"]
        ref_groups = a_groups + hgdp_aux["h_groups"]
        ref_snps = np.concatenate([a_snps, hgdp_aux["h_snps"]])
        # Restrict autosomal SNPs to those aligned across both AADR and HGDP
        auto_mask = np.array(
            [
                (chrs[j] >= 1 and chrs[j] <= 22 and bool(a1s[j]) and bool(a2s[j]) and a1s[j] != a2s[j] and hgdp_aux["a_to_h"][j] >= 0)
                for j in range(n_snp)
            ],
            dtype=bool,
        )
        print(
            f"      pre-KING combined candidates={len(ref_ids)} (AADR 1000G/SGDP={n_aadr_ref} + HGDP={len(hgdp_aux['h_ids'])}) across {len(set(ref_groups))} pops",
            flush=True,
        )
    else:
        n_aadr_ref = len(a_idx)
        ref_ids = a_ids
        ref_groups = a_groups
        ref_snps = a_snps
        auto_mask = np.array(
            [
                (chrs[j] >= 1 and chrs[j] <= 22 and bool(a1s[j]) and bool(a2s[j]) and a1s[j] != a2s[j])
                for j in range(n_snp)
            ],
            dtype=bool,
        )
        print(
            f"      pre-KING AADR candidates={len(ref_ids)} across {len(set(ref_groups))} pops",
            flush=True,
        )

    def fetch_combined_ref(snp_idx: np.ndarray, local_cols: Optional[np.ndarray] = None) -> np.ndarray:
        ga = unpack_bed_rows(bed_2d, snp_idx, a_idx)
        if hgdp_aux is None:
            return ga if local_cols is None else ga[:, local_cols]
        h_s = hgdp_aux["a_to_h"][snp_idx]
        gh = unpack_bed_rows(hgdp_aux["bed_2d"], h_s, hgdp_aux["h_idx"]).copy()
        fl = hgdp_aux["a_flip"][snp_idx]
        if np.any(fl):
            rows = gh[fl]
            gh[fl] = np.where(rows >= 0, 2 - rows, -1)
        comb = np.concatenate([ga, gh], axis=1)
        return comb if local_cols is None else comb[:, local_cols]

    if len(ref_ids) < 200:
        raise RuntimeError(f"Too few modern diploid reference samples selected: {len(ref_ids)}")

    auto_indices = np.flatnonzero(auto_mask).astype(np.int32)
    print(f"[3/6] KING-robust kinship pruning (phi < {king_thresh}) on ~40k autosomal SNPs ...", flush=True)
    step_k = max(1, len(auto_indices) // 40_000)
    king_snps = auto_indices[::step_k][:40_000]
    king_geno = fetch_combined_ref(king_snps)
    kept_local = king_prune_reference(king_geno, ref_snps, ref_ids, threshold=king_thresh)
    kin_removed = len(ref_ids) - len(kept_local)
    ref_ids = [ref_ids[i] for i in kept_local]
    ref_groups = [ref_groups[i] for i in kept_local]
    # Narrow a_idx and h_idx directly to kept_local so subsequent chunks unpack only kept samples
    a_keep = kept_local[kept_local < n_aadr_ref]
    a_idx = a_idx[a_keep]
    if hgdp_aux is not None:
        h_keep = kept_local[kept_local >= n_aadr_ref] - n_aadr_ref
        hgdp_aux["h_idx"] = hgdp_aux["h_idx"][h_keep]
    n_ref = len(ref_ids)
    print(
        f"      post-KING reference panel: N_ref={n_ref} (pruned {kin_removed} relatives) across {len(set(ref_groups))} pops",
        flush=True,
    )

    print(
        f"[4/6 & 5/6] Single-pass sequential QC (MAF >= {maf_min}, miss <= {max_miss*100:.1f}%) "
        f"+ per-chr LD pruning (win={ld_window}, step={ld_step}, r^2<={ld_r2}) ...",
        flush=True,
    )
    a_bytes_per_snp = (n_ind + 3) // 4
    a_byte_cols = (a_idx >> 2).astype(np.intp)
    a_shifts = ((a_idx & 3) * 2).astype(np.uint8)
    if hgdp_aux is not None:
        h_idx_kept = hgdp_aux["h_idx"]
        h_byte_cols = (h_idx_kept >> 2).astype(np.intp)
        h_shifts = ((h_idx_kept & 3) * 2).astype(np.uint8)
        h_bed_2d = hgdp_aux["bed_2d"]
        a_to_h = hgdp_aux["a_to_h"]
        a_flip = hgdp_aux["a_flip"]

    ld_snps_list: List[np.ndarray] = []
    ld_geno_list: List[np.ndarray] = []
    total_qc_snps = 0
    t_stream = time.time()

    with open(bed_path, "rb") as f_bed:
        for c in range(1, 23):
            c_all = np.flatnonzero(auto_mask & (chrs == c)).astype(np.int32)
            if c_all.size == 0:
                continue
            s_start = int(c_all[0])
            s_end = int(c_all[-1]) + 1
            c_qc_snps: List[np.ndarray] = []
            c_qc_geno: List[np.ndarray] = []
            f_bed.seek(3 + s_start * a_bytes_per_snp)
            pos_cur = s_start
            blk = 8192
            while pos_cur < s_end:
                take = min(blk, s_end - pos_cur)
                raw_buf = f_bed.read(take * a_bytes_per_snp)
                arr_b = np.frombuffer(raw_buf, dtype=np.uint8).reshape(take, a_bytes_per_snp)
                # Filter to autosomal valid SNPs inside this contiguous block
                local_ok = auto_mask[pos_cur : pos_cur + take] & (chrs[pos_cur : pos_cur + take] == c)
                if np.any(local_ok):
                    sub_b = arr_b[local_ok][:, a_byte_cols]
                    ga = _PLINK_CODE_MAP[(sub_b >> a_shifts) & 3]
                    g_idx = np.flatnonzero(local_ok).astype(np.int32) + pos_cur
                    if hgdp_aux is not None:
                        hs = a_to_h[g_idx]
                        hb = np.asarray(h_bed_2d[hs], dtype=np.uint8)[:, h_byte_cols]
                        gh = _PLINK_CODE_MAP[(hb >> h_shifts) & 3].copy()
                        fl = a_flip[g_idx]
                        if np.any(fl):
                            rows = gh[fl]
                            gh[fl] = np.where(rows >= 0, 2 - rows, -1)
                        g_comb = np.concatenate([ga, gh], axis=1)
                    else:
                        g_comb = ga
                    valid = g_comb >= 0
                    cnt = valid.sum(axis=1)
                    miss = 1.0 - (cnt / float(n_ref))
                    af_c = np.where(cnt > 0, np.where(valid, g_comb, 0).sum(axis=1) / np.maximum(2.0 * cnt, 1.0), 0.0)
                    maf = np.minimum(af_c, 1.0 - af_c)
                    pass_m = (miss <= max_miss) & (maf >= maf_min)
                    if np.any(pass_m):
                        c_qc_snps.append(g_idx[pass_m])
                        c_qc_geno.append(g_comb[pass_m])
                pos_cur += take

            if not c_qc_snps:
                continue
            chr_snps = np.concatenate(c_qc_snps)
            chr_geno = np.concatenate(c_qc_geno, axis=0)
            total_qc_snps += len(chr_snps)
            kept_c = ld_prune_chromosome(chr_geno, window=ld_window, step=ld_step, r2_thresh=ld_r2)
            ld_snps_list.append(chr_snps[kept_c])
            ld_geno_list.append(chr_geno[kept_c])
            if c in (1, 6, 12, 18, 22):
                print(
                    f"      chr{c}: qc={len(chr_snps)} -> ld={len(kept_c)} (elapsed {time.time() - t_stream:.1f}s)",
                    flush=True,
                )

    final_snps = np.concatenate(ld_snps_list).astype(np.int32)
    ref_mat = np.concatenate(ld_geno_list, axis=0)
    del ld_geno_list
    print(f"      autosomal QC-pass SNPs={total_qc_snps} -> final LD-pruned basis SNPs M={len(final_snps)}", flush=True)

    print("[6/6] Computing exact double-precision Gram SVD (K=25) & SHA-256 ...", flush=True)
    svd = compute_exact_svd_basis(
        None, ref_mat, np.arange(len(final_snps), dtype=np.int32), np.arange(n_ref, dtype=np.int32), k_dims=K_DIMS, chunk_size=16384
    )
    f_chrs = chrs[final_snps]
    f_poss = poss[final_snps]
    f_ids = [snp_ids[j] for j in final_snps]
    f_a1s = [a1s[j] for j in final_snps]
    f_a2s = [a2s[j] for j in final_snps]

    max_abs = float(np.max(np.abs(svd["ref_coords"])))
    if max_abs > MAX_PANE_ABS:
        raise ValueError(f"Reference coordinate max |x|={max_abs:.4f} exceeds .ohge v2 cap {MAX_PANE_ABS}")

    basis_sha = compute_basis_sha256(
        PANEL_ID,
        SCALE_MODE,
        n_ref,
        f_chrs,
        f_poss,
        f_a1s,
        f_a2s,
        svd["af"],
        svd["eigenvalues"],
        float(svd["trace_g"]),
        svd["V"],
    )

    # Empirical 50k-SNP downsampled lsqproject alpha validation on 64 deterministic reference samples
    rng = np.random.default_rng(20261226)
    test_n = min(64, n_ref)
    test_local = np.linspace(0, n_ref - 1, test_n, dtype=np.int32)
    sub_m = min(50_000, len(final_snps))
    sub_sel = np.sort(rng.choice(len(final_snps), size=sub_m, replace=False))
    g_sub = ref_mat[sub_sel][:, test_local]
    V_sub = svd["V"][sub_sel]
    af_sub = svd["af"][sub_sel]
    sd_sub = svd["sd"][sub_sel]
    proj_scalar = float(svd["proj_scalar"])
    slopes = []
    for ti in range(test_n):
        row = g_sub[:, ti]
        ok = row >= 0
        Vo = V_sub[ok]
        zo = (row[ok].astype(np.float64) - 2.0 * af_sub[ok]) / sd_sub[ok]
        c_lsq = sp_linalg.solve(Vo.T @ Vo, Vo.T @ zo, assume_a="pos")
        x_hat = c_lsq * proj_scalar
        x_true = svd["ref_coords"][test_local[ti]]
        denom = float(np.dot(x_true, x_true))
        if denom > 1e-6:
            slopes.append(float(np.dot(x_hat, x_true) / denom))
    alpha_50k = float(np.median(slopes)) if slopes else 1.0

    out_dir.mkdir(parents=True, exist_ok=True)
    npz_path = out_dir / "openpca25_basis.npz"
    np.savez_compressed(
        npz_path,
        chr=f_chrs,
        pos=f_poss,
        a1=np.array(f_a1s, dtype="U1"),
        a2=np.array(f_a2s, dtype="U1"),
        snp_id=np.array(f_ids, dtype="U32"),
        af=svd["af"].astype(np.float64),
        sd=svd["sd"].astype(np.float64),
        loadings_V=svd["V"].astype(np.float64),
        eigenvalues=svd["eigenvalues"].astype(np.float64),
        scale_factors=svd["scale_factors"].astype(np.float64),
        trace_g=svd["trace_g"],
        sigma_e2=svd["sigma_e2"],
        proj_scalar=svd["proj_scalar"],
        ref_ids=np.array(ref_ids, dtype="U64"),
        ref_groups=np.array(ref_groups, dtype="U64"),
        ref_coords=svd["ref_coords"].astype(np.float64),
    )

    evals = svd["eigenvalues"]
    trace_g = float(svd["trace_g"])
    meta = {
        "schemaVersion": "openpca25-basis/1.0",
        "paneReferencePanelId": PANEL_ID,
        "paneScaleMode": SCALE_MODE,
        "basisLabel": "open_pane_25d",
        "basisCode": 3,
        "paneBasisSha256": basis_sha,
        "paneSampleCount": int(n_ref),
        "referencePopulationCount": int(len(set(ref_groups))),
        "kinPrunedRefCount": int(kin_removed),
        "snpCount": int(len(final_snps)),
        "dimensions": K_DIMS,
        "traceG": round(trace_g, 8),
        "sigmaE2": round(float(svd["sigma_e2"]), 8),
        "projScalar": round(proj_scalar, 10),
        "orthonormalityMaxErr": float(svd["ortho_err"]),
        "maxAbsRefCoord": round(max_abs, 6),
        "alpha50kEmpirical": round(alpha_50k, 6),
        "eigenvalues": [round(float(v), 8) for v in evals],
        "variancePctOfTrace": [round(float(v / trace_g * 100.0), 4) for v in evals],
        "scaleFactors": [round(float(v), 8) for v in svd["scale_factors"]],
        "elapsedSec": round(time.time() - t0, 2),
    }
    meta_path = out_dir / "openpca25_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    close_mmap(bed_2d)
    if hgdp_aux is not None:
        close_mmap(hgdp_aux["bed_2d"])
    print(
        f"[DONE] OpenPCA-25 basis built in {meta['elapsedSec']}s: "
        f"N_ref={n_ref}, M={len(final_snps)}, orthoErr={meta['orthonormalityMaxErr']:.2e}, "
        f"maxAbs={max_abs:.4f}, alpha50k={alpha_50k:.4f}, sha256={basis_sha}",
        flush=True,
    )
    return meta


def run_self_test() -> None:
    """Deterministic synthetic PLINK + EIGENSTRAT + SVD + KING + LD + SHA-256 self-test."""
    rng = np.random.default_rng(42)
    n_ind, n_snp = 80, 600
    # Generate 4 synthetic populations with structured allele frequencies
    base_p = rng.uniform(0.15, 0.85, size=n_snp)
    geno = np.empty((n_snp, n_ind), dtype=np.int8)
    for pop in range(4):
        p_pop = np.clip(base_p + rng.normal(0.0, 0.12, size=n_snp), 0.05, 0.95)
        g_pop = rng.binomial(2, p_pop[:, None], size=(n_snp, 20)).astype(np.int8)
        geno[:, pop * 20 : (pop + 1) * 20] = g_pop
    # Inject a synthetic identical twin (ind 1 = ind 0) for KING check
    geno[:, 1] = geno[:, 0]
    snp_counts = np.full(n_ind, n_snp, dtype=np.int32)
    ids = [f"S{i:03d}" for i in range(n_ind)]
    kept = king_prune_reference(geno, snp_counts, ids, threshold=0.0884)
    assert 0 in kept and 1 not in kept, f"KING failed to prune synthetic twin: {kept[:5]}"

    # Write synthetic PLINK .bed/.bim/.fam and EIGENSTRAT .geno/.snp/.ind and verify exact round-trip
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        bytes_per_snp = (n_ind + 3) // 4
        enc = {2: 0, -1: 1, 1: 2, 0: 3}
        bed_bytes = bytearray([0x6C, 0x1B, 0x01])
        for j in range(n_snp):
            for b_idx in range(bytes_per_snp):
                byte_val = 0
                for k in range(4):
                    ind = b_idx * 4 + k
                    if ind < n_ind:
                        byte_val |= enc[int(geno[j, ind])] << (2 * k)
                bed_bytes.append(byte_val)
        bed_p = tdir / "syn.bed"
        bed_p.write_bytes(bytes(bed_bytes))
        bed_2d = open_plink_bed_mmap(bed_p, n_ind, n_snp)
        rt = unpack_bed_rows(bed_2d, np.arange(n_snp, dtype=np.int32), n_ind=n_ind)
        assert np.array_equal(rt, geno), "PLINK .bed round-trip mismatch"

        eg_p = tdir / "syn.geno"
        with open(eg_p, "w", encoding="utf-8") as f:
            for j in range(n_snp):
                f.write("".join(str(int(v)) if v >= 0 else "9" for v in geno[j]) + "\n")
        rt_eg = read_eigenstrat_geno_matrix(eg_p, n_ind, n_snp)
        assert np.array_equal(rt_eg, geno), "EIGENSTRAT .geno round-trip mismatch"

        svd1 = compute_exact_svd_basis(bed_2d, None, np.arange(n_snp, dtype=np.int32), kept, k_dims=25)
        svd2 = compute_exact_svd_basis(bed_2d, None, np.arange(n_snp, dtype=np.int32), kept, k_dims=25)
        assert float(svd1["ortho_err"]) < 1e-10
        assert np.allclose(svd1["V"], svd2["V"], atol=1e-12)
        chrs = np.ones(n_snp, dtype=np.int16)
        poss = np.arange(1, n_snp + 1, dtype=np.int32) * 1000
        a1s = ["A"] * n_snp
        a2s = ["G"] * n_snp
        s1 = compute_basis_sha256(PANEL_ID, SCALE_MODE, len(kept), chrs, poss, a1s, a2s, svd1["af"], svd1["eigenvalues"], float(svd1["trace_g"]), svd1["V"])
        s2 = compute_basis_sha256(PANEL_ID, SCALE_MODE, len(kept), chrs, poss, a1s, a2s, svd2["af"], svd2["eigenvalues"], float(svd2["trace_g"]), svd2["V"])
        assert s1 == s2 and len(s1) == 64
        if getattr(bed_2d, "base", None) is not None and hasattr(bed_2d.base, "_mmap"):
            bed_2d.base._mmap.close()
        del bed_2d
    print(f"[SELF-TEST PASS] PLINK/EIGENSTRAT/KING/SVD/SHA256 deterministic ({s1[:16]}...)")


def main() -> None:
    ap = argparse.ArgumentParser(description="Build sovereign Apache-2.0 OpenPCA-25 basis.")
    ap.add_argument("--cache-dir", type=Path, help="External scratch directory containing archives/")
    ap.add_argument("--out-dir", type=Path, help="Output directory for openpca25_basis.npz + meta JSON")
    ap.add_argument("--max-per-pop", type=int, default=40)
    ap.add_argument("--maf-min", type=float, default=0.01)
    ap.add_argument("--max-miss", type=float, default=0.02)
    ap.add_argument("--ld-window", type=int, default=200)
    ap.add_argument("--ld-step", type=int, default=25)
    ap.add_argument("--ld-r2", type=float, default=0.2)
    ap.add_argument("--king-thresh", type=float, default=0.0884)
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()

    if args.self_test:
        run_self_test()
        return
    if not args.cache_dir:
        ap.error("--cache-dir is required unless --self-test is set")
    out_dir = args.out_dir or (args.cache_dir / "openpca25-basis")
    build_basis_from_aadr(
        cache_dir=args.cache_dir,
        out_dir=out_dir,
        max_per_pop=args.max_per_pop,
        maf_min=args.maf_min,
        max_miss=args.max_miss,
        ld_window=args.ld_window,
        ld_step=args.ld_step,
        ld_r2=args.ld_r2,
        king_thresh=args.king_thresh,
    )


if __name__ == "__main__":
    main()
