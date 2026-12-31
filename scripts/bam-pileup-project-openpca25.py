#!/usr/bin/env python3
"""
Deterministic, resumable EBI ENA / NCBI SRA `.bam.bai` HTTPS Range-Fetch
pseudo-haploid pileup caller and frozen OpenPCA-25 projector.

Zero external genomics binaries required (pure Python 3 stdlib + NumPy/SciPy):
- Streams BGZF blocks over HTTPS from allowlisted public INSDC hosts using
  `.bai` index virtual-offset byte spans covering only autosomes `chr1..chr22`.
- Stages temporary `.bai` files strictly inside an operator-supplied external
  `--stage-dir` outside the git repository, deleting them immediately in `finally`.
- Calls damage-trimmed (`2 bp` 5'/3' end-trim, `BQ >= 30`, `MQ >= 30`, mapped
  primary non-duplicate `flag & 0xF04 == 0`) deterministic reservoir pseudo-haploid
  alleles at the `250,856` frozen GRCh37 `OpenPCA-25` SNP coordinates and projects
  via vectorized `lsqproject` + `shrinkmode` (`scripts/project-openpca25-archives.py`).
"""

from __future__ import annotations

import argparse
import bisect
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import http.client
import importlib.util
import io
import json
import os
import re
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Sequence, Tuple

import numpy as np

_HERE = Path(__file__).resolve().parent
_REPO_ROOT = _HERE.parent.resolve()

_PROJ_SPEC = importlib.util.spec_from_file_location(
    "project_openpca25_archives", _HERE / "project-openpca25-archives.py"
)
assert _PROJ_SPEC and _PROJ_SPEC.loader
_PROJ = importlib.util.module_from_spec(_PROJ_SPEC)
_PROJ_SPEC.loader.exec_module(_PROJ)

DEFAULT_MIN_BQ = 30
DEFAULT_MIN_MQ = 30
DEFAULT_END_TRIM = 2
DEFAULT_MIN_BASIS_SNPS_INDIVIDUAL = 4_000
DEFAULT_MIN_BASIS_SNPS_LOWCOV_POOL = 2_000
BAM_EXCLUDE_FLAG_MASK = 0x004 | 0x100 | 0x200 | 0x400 | 0x800
ALLOWED_REMOTE_HOSTS = frozenset({
    "ftp.sra.ebi.ac.uk",
    "ftp-trace.ncbi.nlm.nih.gov",
    "www.ebi.ac.uk",
})
EMBARGOED_DOIS = frozenset({
    "10.1038/s41586-026-10358-1",
    "10.64898/2026.08.03.742615",
})
VALID_DOI_RE = re.compile(r"^10\.\d{4,9}/[-._;()/:A-Za-z0-9]+$")
PREPRINT_DOI_RE = re.compile(
    r"^(?:10\.1101/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d{6,})|10\.64898/|10\.21203/rs\.|10\.48550/arXiv|10\.31219/|10\.31234/|10\.2139/ssrn|10\.20944/)",
    re.IGNORECASE,
)
MAX_BGZF_UNCOMPRESSED = 65_536
MAX_BAM_REF_NAME_BYTES = 65_536
MAX_BAM_BLOCK_SIZE = 16 * 1024 * 1024
MAX_BAM_HEADER_FETCH_BYTES = 262_144
MAX_BAI_BYTES = 64 * 1024 * 1024

_BAM_SEQ_ALPHABET = "=ACMGRSVTWYHKDBN"
_NIBBLE_HI = [_BAM_SEQ_ALPHABET[(b >> 4) & 0xF] for b in range(256)]
_NIBBLE_LO = [_BAM_SEQ_ALPHABET[b & 0xF] for b in range(256)]


def assert_safe_stage_dir(stage_dir: Path) -> Path:
    resolved = stage_dir.resolve()
    try:
        resolved.relative_to(_REPO_ROOT)
        raise ValueError(f"Refusing to stage temporary files inside git repository: {resolved}")
    except ValueError as exc:
        if "Refusing to stage" in str(exc):
            raise
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def validate_primary_doi(raw_doi: str) -> str:
    doi = str(raw_doi or "").strip().lower()
    if not doi or not VALID_DOI_RE.match(doi) or doi in EMBARGOED_DOIS or PREPRINT_DOI_RE.match(doi):
        raise ValueError(f"Rejected invalid, preprint, or embargoed DOI: {raw_doi}")
    return doi


def normalize_ena_https_url(raw_url: str, *, allow_ftp_upgrade: bool = True) -> str:
    s = raw_url.strip()
    if allow_ftp_upgrade and s.startswith("ftp://"):
        s = "https://" + s[6:]
    elif allow_ftp_upgrade and not s.startswith("https://") and not s.startswith("http://"):
        s = "https://" + s.lstrip("/")
    parsed = urllib.parse.urlparse(s)
    if parsed.scheme != "https":
        raise ValueError(f"Only HTTPS remote BAM/BAI URLs are permitted: {raw_url}")
    if (parsed.hostname or "").lower() not in ALLOWED_REMOTE_HOSTS:
        raise ValueError(f"Host not on allowlist: {parsed.hostname}")
    return s


class _AllowlistedRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        abs_url = urllib.parse.urljoin(req.full_url, newurl)
        safe_url = normalize_ena_https_url(abs_url, allow_ftp_upgrade=False)
        return super().redirect_request(req, fp, code, msg, headers, safe_url)


_HTTPS_OPENER = urllib.request.OpenerDirector()
for _h in (
    urllib.request.UnknownHandler(),
    urllib.request.HTTPSHandler(),
    urllib.request.HTTPDefaultErrorHandler(),
    _AllowlistedRedirectHandler(),
    urllib.request.HTTPErrorProcessor(),
):
    _HTTPS_OPENER.add_handler(_h)


def normalize_autosome_name(name: str) -> int:
    s = name.strip()
    if s.lower().startswith("chr"):
        s = s[3:]
    if s.isdigit():
        c = int(s)
        if 1 <= c <= 22:
            return c
    return 0


def _read_exact(stream, n: int) -> bytes:
    chunks: List[bytes] = []
    rem = n
    while rem > 0:
        b = stream.read(rem)
        if not b:
            break
        chunks.append(b)
        rem -= len(b)
    return b"".join(chunks)


def _check_premature_http_eof(stream) -> None:
    rem = getattr(stream, "length", None)
    if isinstance(rem, int) and rem > 0:
        raise EOFError(f"Premature HTTP EOF with {rem} bytes remaining")


def iter_bgzf_blocks_from_stream(stream, allow_tail_eof: bool = False) -> Iterator[bytes]:
    """Yield CRC32-verified, 64 KiB-bounded decompressed BGZF block payloads sequentially."""
    while True:
        hdr = _read_exact(stream, 12)
        if not hdr:
            _check_premature_http_eof(stream)
            return
        if len(hdr) < 12:
            _check_premature_http_eof(stream)
            if allow_tail_eof:
                return
            raise ValueError("Truncated BGZF header")
        if hdr[0] != 31 or hdr[1] != 139 or hdr[2] != 8 or (hdr[3] & 4) == 0:
            raise ValueError("Invalid BGZF header signature")
        xlen = struct.unpack_from("<H", hdr, 10)[0]
        extra = _read_exact(stream, xlen)
        if len(extra) < xlen:
            _check_premature_http_eof(stream)
            if allow_tail_eof:
                return
            raise EOFError("Truncated BGZF extra subfields")
        bsize = -1
        pos = 0
        while pos + 4 <= xlen:
            slen = struct.unpack_from("<H", extra, pos + 2)[0]
            if extra[pos] == 66 and extra[pos + 1] == 67 and slen == 2 and pos + 6 <= xlen:
                bsize = struct.unpack_from("<H", extra, pos + 4)[0]
                break
            pos += 4 + slen
        cdata_len = bsize - xlen - 19
        if bsize < 0 or cdata_len < 0:
            raise ValueError("Invalid BGZF BC/BSIZE subfield")
        rest = _read_exact(stream, cdata_len + 8)
        if len(rest) < cdata_len + 8:
            _check_premature_http_eof(stream)
            if allow_tail_eof:
                return
            raise EOFError("Truncated BGZF payload")
        cdata = rest[:cdata_len]
        expected_crc, isize = struct.unpack_from("<II", rest, cdata_len)
        if isize > MAX_BGZF_UNCOMPRESSED:
            raise ValueError(f"BGZF block ISIZE exceeds 64 KiB limit: {isize}")
        if isize == 0 and cdata_len <= 2:
            continue
        dc = zlib.decompressobj(-15)
        payload = dc.decompress(cdata, MAX_BGZF_UNCOMPRESSED + 1)
        if len(payload) > MAX_BGZF_UNCOMPRESSED or dc.unconsumed_tail or not dc.eof or len(payload) != isize:
            raise ValueError("BGZF block decompressed size exceeds 64 KiB or mismatches ISIZE")
        if (zlib.crc32(payload) & 0xFFFFFFFF) != expected_crc:
            raise ValueError("BGZF block CRC32 mismatch")
        yield payload


class BufferedUncompressedReader:
    def __init__(self, block_iter: Iterator[bytes]) -> None:
        self._iter = block_iter
        self._buf = bytearray()
        self._off = 0
        self._eof = False

    def read(self, n: int) -> bytes:
        if n <= 0:
            return b""
        while len(self._buf) - self._off < n and not self._eof:
            if self._off > 131_072:
                del self._buf[: self._off]
                self._off = 0
            try:
                blk = next(self._iter)
                if blk:
                    self._buf.extend(blk)
            except StopIteration:
                self._eof = True
        take = min(n, len(self._buf) - self._off)
        out = bytes(self._buf[self._off : self._off + take])
        self._off += take
        return out


def _read_u32(reader: BufferedUncompressedReader) -> int:
    raw = reader.read(4)
    if len(raw) < 4:
        raise EOFError("Truncated BAM header uint32")
    return struct.unpack("<I", raw)[0]


def parse_bam_header(reader: BufferedUncompressedReader) -> Dict[int, int]:
    if reader.read(4) != b"BAM\x01":
        raise ValueError("Invalid BAM magic")
    l_text = _read_u32(reader)
    if l_text > 64 * 1024 * 1024:
        raise ValueError(f"Unreasonable BAM header length: {l_text}")
    if l_text and len(reader.read(l_text)) < l_text:
        raise EOFError("Truncated BAM header text")
    n_ref = _read_u32(reader)
    if n_ref > 1_000_000:
        raise ValueError(f"Unreasonable BAM ref count: {n_ref}")
    ref_to_chr: Dict[int, int] = {}
    for ref_id in range(n_ref):
        l_name = _read_u32(reader)
        if l_name > MAX_BAM_REF_NAME_BYTES:
            raise ValueError(f"Unreasonable BAM reference name length: {l_name}")
        raw_name = reader.read(l_name)
        if len(raw_name) < l_name:
            raise EOFError("Truncated BAM reference name")
        _ = _read_u32(reader)
        c = normalize_autosome_name(raw_name.rstrip(b"\x00").decode("ascii", errors="ignore"))
        if c > 0:
            ref_to_chr[ref_id] = c
    return ref_to_chr


def parse_bai_autosome_span(
    bai_bytes: bytes,
    autosome_ref_ids: Sequence[int],
) -> Optional[Tuple[int, int, int]]:
    """Return `(min_coffset, min_uoffset, max_coffset_padded)` for `autosome_ref_ids`."""
    n_bytes = len(bai_bytes)
    if n_bytes < 8 or bai_bytes[:4] != b"BAI\x01":
        raise ValueError("Invalid BAI magic")
    n_ref = struct.unpack_from("<I", bai_bytes, 4)[0]
    off = 8
    auto_set = set(autosome_ref_ids)
    min_vo: Optional[int] = None
    max_c = 0
    for ref_id in range(n_ref):
        if off + 4 > n_bytes:
            raise EOFError("Truncated BAI reference table")
        n_bin = struct.unpack_from("<I", bai_bytes, off)[0]
        off += 4
        is_auto = ref_id in auto_set
        for _ in range(n_bin):
            if off + 8 > n_bytes:
                raise EOFError("Truncated BAI bin header")
            bin_id, n_chunk = struct.unpack_from("<II", bai_bytes, off)
            off += 8
            chunk_bytes = n_chunk * 16
            if off + chunk_bytes > n_bytes:
                raise EOFError("Truncated BAI bin chunks")
            if is_auto and bin_id != 37450:
                for k in range(n_chunk):
                    c_beg, c_end = struct.unpack_from("<QQ", bai_bytes, off + k * 16)
                    if min_vo is None or c_beg < min_vo:
                        min_vo = c_beg
                    e_off = c_end >> 16
                    if e_off > max_c:
                        max_c = e_off
            off += chunk_bytes
        if off + 4 > n_bytes:
            raise EOFError("Truncated BAI linear index count")
        n_intv = struct.unpack_from("<I", bai_bytes, off)[0]
        off += 4 + n_intv * 8
        if off > n_bytes:
            raise EOFError("Truncated BAI linear index entries")
    if min_vo is None:
        return None
    return (min_vo >> 16, min_vo & 0xFFFF, max_c + 65_536)


class BasisSnpLookup:
    def __init__(self, basis_data: Dict[str, np.ndarray]) -> None:
        chrs, poss = basis_data["chr"], basis_data["pos"]
        a1s, a2s = basis_data["a1"].tolist(), basis_data["a2"].tolist()
        self.total_snps = len(chrs)
        self.by_chr: Dict[int, Tuple[List[int], List[int], List[str], List[str]]] = {}
        tmp: Dict[int, List[Tuple[int, int, str, str]]] = {c: [] for c in range(1, 23)}
        for idx in range(self.total_snps):
            c = int(chrs[idx])
            if 1 <= c <= 22:
                tmp[c].append((int(poss[idx]) - 1, idx, str(a1s[idx]), str(a2s[idx])))
        for c, rows in tmp.items():
            rows.sort(key=lambda r: r[0])
            self.by_chr[c] = ([r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows], [r[3] for r in rows])


def _reservoir_accept(seed_prefix: bytes, snp_idx: int, obs_count: int) -> bool:
    if obs_count <= 1:
        return True
    h = hashlib.blake2b(seed_prefix + struct.pack("<II", snp_idx, obs_count), digest_size=8).digest()
    return (struct.unpack("<Q", h)[0] % obs_count) == 0


def pileup_bam_stream_into_genotypes(
    reader: BufferedUncompressedReader,
    ref_to_chr: Dict[int, int],
    lookup: BasisSnpLookup,
    sample_seed: str,
    geno_out: np.ndarray,
    obs_counts: np.ndarray,
    min_bq: int = DEFAULT_MIN_BQ,
    min_mq: int = DEFAULT_MIN_MQ,
    end_trim: int = DEFAULT_END_TRIM,
) -> Dict[str, int]:
    seed_prefix = hashlib.sha256(sample_seed.encode("utf-8")).digest()[:12]
    n_reads = n_passed = n_obs = 0
    seen_auto = False
    max_auto_ref = max(ref_to_chr.keys()) if ref_to_chr else -1
    unpack_core = struct.Struct("<iiBBHHHIiii").unpack_from
    unpack_u32 = struct.Struct("<I").unpack_from

    while True:
        sz_raw = reader.read(4)
        if len(sz_raw) < 4:
            break
        block_size = unpack_u32(sz_raw, 0)[0]
        if block_size > MAX_BAM_BLOCK_SIZE:
            raise ValueError(f"BAM record block_size exceeds 16 MiB cap: {block_size}")
        rec = reader.read(block_size)
        if len(rec) < block_size or block_size < 32:
            break
        n_reads += 1
        ref_id, pos, l_rname, mapq, _, n_cig, flag, l_seq, _, _, _ = unpack_core(rec, 0)
        if ref_id < 0:
            if seen_auto:
                break
            continue
        chrom = ref_to_chr.get(ref_id, 0)
        if chrom == 0:
            if seen_auto and ref_id > max_auto_ref:
                break
            continue
        seen_auto = True
        if (
            (flag & BAM_EXCLUDE_FLAG_MASK) != 0
            or mapq < min_mq
            or mapq == 255
            or l_seq <= 2 * end_trim
            or n_cig == 0
        ):
            continue
        cig_off = 32 + l_rname
        seq_off = cig_off + n_cig * 4
        qual_off = seq_off + ((l_seq + 1) >> 1)
        if qual_off + l_seq > block_size:
            continue
        chr_pos, chr_idx, chr_a1, chr_a2 = lookup.by_chr[chrom]
        if not chr_pos or pos > chr_pos[-1]:
            continue
        k = bisect.bisect_left(chr_pos, pos)
        n_chr = len(chr_pos)
        if k >= n_chr:
            continue
        ref_pos, q_pos, max_qp, counted = pos, 0, l_seq - end_trim, False
        for ci in range(n_cig):
            cig = unpack_u32(rec, cig_off + ci * 4)[0]
            op, op_len = cig & 0xF, cig >> 4
            if op in (0, 7, 8):
                seg_end = ref_pos + op_len
                while k < n_chr and chr_pos[k] < ref_pos:
                    k += 1
                while k < n_chr and chr_pos[k] < seg_end:
                    qp = q_pos + (chr_pos[k] - ref_pos)
                    bq_val = rec[qual_off + qp] if end_trim <= qp < max_qp else 0
                    if end_trim <= qp < max_qp and min_bq <= bq_val < 255:
                        if not counted:
                            n_passed += 1
                            counted = True
                        b = rec[seq_off + (qp >> 1)]
                        base = _NIBBLE_LO[b] if (qp & 1) else _NIBBLE_HI[b]
                        a1, a2 = chr_a1[k], chr_a2[k]
                        if base == a1 or base == a2:
                            s_idx = chr_idx[k]
                            c_new = int(obs_counts[s_idx]) + 1
                            obs_counts[s_idx] = c_new
                            n_obs += 1
                            if _reservoir_accept(seed_prefix, s_idx, c_new):
                                geno_out[s_idx] = 2 if base == a1 else 0
                    k += 1
                ref_pos, q_pos = seg_end, q_pos + op_len
            elif op in (1, 4):
                q_pos += op_len
            elif op in (2, 3):
                ref_pos += op_len
                while k < n_chr and chr_pos[k] < ref_pos:
                    k += 1
    return {"readsScanned": n_reads, "readsOverlappingBasis": n_passed, "alleleObservations": n_obs}


def _http_open(url: str, byte_range: Optional[Tuple[int, int]] = None, timeout: int = 120):
    safe = normalize_ena_https_url(url)
    cur_range = byte_range
    last_exc: Optional[Exception] = None
    for attempt in range(4):
        headers = {"User-Agent": "ohge-bam-pileup/4.8.0"}
        if cur_range is not None:
            headers["Range"] = f"bytes={cur_range[0]}-{cur_range[1]}" if cur_range[1] >= 0 else f"bytes={cur_range[0]}-"
        try:
            return _HTTPS_OPENER.open(urllib.request.Request(safe, headers=headers), timeout=timeout)
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code == 416 and cur_range is not None:
                cur_range = (cur_range[0], -1) if cur_range[0] > 0 else None
                continue
            if attempt < 3:
                time.sleep(1.5 * (attempt + 1))
        except (urllib.error.URLError, OSError) as exc:
            last_exc = exc
            if attempt < 3:
                time.sleep(1.5 * (attempt + 1))
    assert last_exc is not None
    raise last_exc


def stream_remote_bam_into_genotypes(
    bam_url: str,
    bai_url: Optional[str],
    stage_dir: Path,
    lookup: BasisSnpLookup,
    sample_seed: str,
    geno_out: np.ndarray,
    obs_counts: np.ndarray,
    min_bq: int = DEFAULT_MIN_BQ,
    min_mq: int = DEFAULT_MIN_MQ,
    end_trim: int = DEFAULT_END_TRIM,
    timeout: int = 120,
) -> Dict[str, object]:
    safe_stage = assert_safe_stage_dir(stage_dir)
    safe_bam = normalize_ena_https_url(bam_url)
    safe_bai = normalize_ena_https_url(bai_url) if bai_url else None
    tmp_files: List[Path] = []
    t0 = time.time()
    try:
        with _http_open(safe_bam, (0, MAX_BAM_HEADER_FETCH_BYTES - 1), timeout=timeout) as r:
            hdr_chunk = r.read(MAX_BAM_HEADER_FETCH_BYTES)
        ref_to_chr = parse_bam_header(
            BufferedUncompressedReader(iter_bgzf_blocks_from_stream(io.BytesIO(hdr_chunk), allow_tail_eof=True))
        )
        if not ref_to_chr:
            raise ValueError(f"No GRCh37 autosomes in BAM header: {safe_bam}")
        span: Optional[Tuple[int, int, int]] = None
        if safe_bai:
            bai_tmp = safe_stage / f"tmp_{hashlib.sha256(safe_bai.encode()).hexdigest()[:16]}.bai"
            tmp_files.append(bai_tmp)
            with _http_open(safe_bai, None, timeout=timeout) as br:
                bai_bytes = _read_exact(br, MAX_BAI_BYTES + 1)
                if len(bai_bytes) > MAX_BAI_BYTES:
                    raise ValueError(f"BAI index exceeds {MAX_BAI_BYTES} B cap: {safe_bai}")
                _check_premature_http_eof(br)
            bai_tmp.write_bytes(bai_bytes)
            span = parse_bai_autosome_span(bai_bytes, list(ref_to_chr.keys()))
        byte_range = (span[0], span[2]) if span else None
        with _http_open(safe_bam, byte_range, timeout=timeout) as resp:
            status = getattr(resp, "status", 206 if byte_range is not None else 200)
            is_partial = byte_range is not None and status == 206
            reader = BufferedUncompressedReader(
                iter_bgzf_blocks_from_stream(resp, allow_tail_eof=is_partial)
            )
            if is_partial and span is not None and span[0] > 0:
                if span[1] > 0:
                    _ = reader.read(span[1])
            else:
                ref_to_chr = parse_bam_header(reader)
            stats = pileup_bam_stream_into_genotypes(
                reader, ref_to_chr, lookup, sample_seed, geno_out, obs_counts, min_bq, min_mq, end_trim
            )
        stats["elapsedSec"] = round(time.time() - t0, 2)
        return stats
    finally:
        for p in tmp_files:
            try:
                if p.exists():
                    p.unlink()
            except OSError:
                pass


def project_genotypes_on_basis(
    geno_vec: np.ndarray,
    basis_data: Dict[str, np.ndarray],
    min_basis_snps: int = DEFAULT_MIN_BASIS_SNPS_LOWCOV_POOL,
) -> Tuple[Optional[List[float]], int, int, float]:
    n_basis = len(geno_vec)
    called = int(np.sum(geno_vec >= 0))
    scale_1240k = _PROJ.FULL_1240K_AUTOSOMAL_SNPS / float(n_basis)
    if called < min_basis_snps:
        return None, called, int(round(called * scale_1240k)), 0.0

    def single_chunk():
        yield 0, n_basis, geno_vec.reshape(n_basis, 1)

    coords, snp_counts, alpha_lsq = _PROJ.project_batch_lsq_shrink(
        single_chunk(), basis_data["loadings_V"], basis_data["af"], basis_data["sd"],
        basis_data["eigenvalues"], float(basis_data["sigma_e2"]), n_basis,
        float(basis_data["proj_scalar"]), 1, int(len(basis_data["ref_ids"])), min_snps=min_basis_snps,
    )
    if np.any(~np.isfinite(coords[0])):
        return None, called, 0, 0.0
    m_i = int(snp_counts[0])
    return [round(float(v), 6) for v in coords[0]], m_i, int(round(m_i * scale_1240k)), round(float(alpha_lsq[0]), 6)


def harvest_manifest(
    manifest_path: Path, basis_dir: Path, stage_dir: Path, out_jsonl: Path,
    min_bq: int = DEFAULT_MIN_BQ, min_mq: int = DEFAULT_MIN_MQ, end_trim: int = DEFAULT_END_TRIM,
    workers: int = 4,
) -> Dict[str, int]:
    safe_stage = assert_safe_stage_dir(stage_dir)
    meta, basis_data = _PROJ.load_frozen_basis(basis_dir)
    lookup = BasisSnpLookup(basis_data)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    samples = manifest if isinstance(manifest, list) else manifest.get("samples", [])
    done_ids = set()
    if out_jsonl.exists():
        with out_jsonl.open("r", encoding="utf-8") as fin:
            for line in fin:
                if line.strip():
                    sid0 = json.loads(line).get("sampleId")
                    if sid0:
                        done_ids.add(str(sid0))
    pending = []
    skipped_done = 0
    for entry in samples:
        sid = str(entry["sampleId"]).strip()
        if sid in done_ids:
            skipped_done += 1
            continue
        doi = validate_primary_doi(entry.get("primaryDoi") or "")
        pending.append((entry, sid, doi))

    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    write_lock = threading.Lock()
    counts = {"projected": 0, "skippedDone": skipped_done, "skippedLowCov": 0, "errors": 0}

    def _run_one(item: Tuple[dict, str, str]) -> None:
        entry, sid, doi = item
        geno = np.full(lookup.total_snps, -1, dtype=np.int8)
        obs = np.zeros(lookup.total_snps, dtype=np.int32)
        runs = entry.get("runs") or [{"bamUrl": entry["bamUrl"], "baiUrl": entry.get("baiUrl")}]
        try:
            for attempt in range(2):
                geno.fill(-1)
                obs.fill(0)
                try:
                    for run in runs:
                        stream_remote_bam_into_genotypes(
                            run["bamUrl"], run.get("baiUrl"), safe_stage, lookup,
                            f"{sid}|{doi}", geno, obs, min_bq, min_mq, end_trim,
                        )
                    break
                except (urllib.error.URLError, http.client.HTTPException, OSError, EOFError, ValueError, zlib.error):
                    if attempt == 1:
                        raise
                    time.sleep(2.0)
            coords, b_snps, s_1240k, alpha = project_genotypes_on_basis(geno, basis_data)
            if coords is None or s_1240k < 15_000:
                with write_lock:
                    counts["skippedLowCov"] += 1
                    print(f"  [LOWCOV] {sid}: basisSnps={b_snps} (~{s_1240k} 1240K)", flush=True)
                return
            is_t1 = s_1240k >= 50_000 and b_snps >= 8_000 and alpha >= 0.990
            rec = {
                "archive": str(entry.get("archive") or "ena-bam-v480"),
                "package": str(entry["package"]),
                "primaryDoi": doi,
                "sampleId": sid,
                "canonicalIds": sorted({_PROJ.canonical_id(sid)} | {_PROJ.canonical_id(x) for x in entry.get("altIds", []) if x}),
                "groupName": str(entry["groupName"]),
                "dateType": str(entry.get("dateType") or "C14"),
                "sex": str(entry.get("sex") or ""),
                "assessment": "Pass",
                "country": str(entry["country"]),
                "site": str(entry["site"]),
                "lat": str(entry["lat"]),
                "lon": str(entry["lon"]),
                "dateMedian": str(entry["dateMedian"]),
                "dateStart": str(entry["dateStart"]),
                "dateStop": str(entry["dateStop"]),
                "yHaplogroup": str(entry.get("yHaplogroup") or ""),
                "mtHaplogroup": str(entry.get("mtHaplogroup") or ""),
                "snpCount": s_1240k,
                "basisSnpCount": b_snps,
                "alphaLsq": alpha,
                "lowCoverageFlag": not is_t1,
                "mtContaminationPct": entry.get("mtContaminationPct"),
                "chrXContaminationPct": entry.get("chrXContaminationPct"),
                "kinshipEdges": entry.get("kinshipEdges") or [],
                "enaAccession": str(entry.get("enaAccession") or ""),
                "paneBasisSha256": str(meta["paneBasisSha256"]),
                "coords": coords,
            }
            with write_lock:
                with out_jsonl.open("a", encoding="utf-8") as fout:
                    fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                counts["projected"] += 1
                print(f"  [OK] {sid} ({entry['country']}): basisSnps={b_snps} (~{s_1240k} 1240K) alpha={alpha:.5f}", flush=True)
        except Exception as exc:
            with write_lock:
                counts["errors"] += 1
                print(f"  [ERR] {sid}: {exc}", flush=True)

    max_w = max(1, min(8, int(workers)))
    if max_w == 1 or len(pending) <= 1:
        for item in pending:
            _run_one(item)
    else:
        with ThreadPoolExecutor(max_workers=max_w) as ex:
            futs = [ex.submit(_run_one, item) for item in pending]
            for f in as_completed(futs):
                f.result()
    return counts


def _pack_bgzf(payload: bytes) -> bytes:
    comp = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-15)
    cdata = comp.compress(payload) + comp.flush()
    bsize = 18 + len(cdata) + 8 - 1
    hdr = bytes([31, 139, 8, 4, 0, 0, 0, 0, 0, 255, 6, 0, 66, 67, 2, 0]) + struct.pack("<H", bsize)
    return hdr + cdata + struct.pack("<II", zlib.crc32(payload) & 0xFFFFFFFF, len(payload) & 0xFFFFFFFF)


def _make_bam_rec(ref_id: int, pos0: int, mapq: int, flag: int, seq: str, bq: int, cigar_ops: Sequence[Tuple[int, int]]) -> bytes:
    lut = {c: i for i, c in enumerate(_BAM_SEQ_ALPHABET)}
    enc = bytearray((len(seq) + 1) >> 1)
    for i, ch in enumerate(seq):
        v = lut.get(ch.upper(), 15)
        enc[i >> 1] |= v if (i & 1) else (v << 4)
    cigar = b"".join(struct.pack("<I", (ln << 4) | op) for op, ln in cigar_ops)
    body = struct.pack("<iiBBHHHIiii", ref_id, pos0, 3, mapq, 4681, len(cigar_ops), flag, len(seq), -1, -1, 0) + b"r1\x00" + cigar + bytes(enc) + bytes([bq] * len(seq))
    return struct.pack("<I", len(body)) + body


def run_self_test() -> None:
    for bad_call in (
        lambda: assert_safe_stage_dir(_REPO_ROOT / "tmp-bad"),
        lambda: normalize_ena_https_url("https://example.invalid/test.bam"),
        lambda: normalize_ena_https_url("ftp://ftp.sra.ebi.ac.uk/x.bam", allow_ftp_upgrade=False),
        lambda: validate_primary_doi("10.1038/s41586-026-10358-1"),
        lambda: validate_primary_doi("10.64898/2026.08.03.742615"),
        lambda: validate_primary_doi("10.64898/2026.03.24.713889"),
        lambda: validate_primary_doi("10.2139/ssrn.1234567"),
        lambda: validate_primary_doi("https://doi.org/10.1038/s41586-026-10358-1"),
    ):
        try:
            bad_call()
            raise AssertionError("Expected ValueError on hostile input")
        except ValueError:
            pass
    assert validate_primary_doi("10.1101/gr.123456.111") == "10.1101/gr.123456.111"
    hdr = b"BAM\x01" + struct.pack("<III", 0, 1, 5) + b"chr1\x00" + struct.pack("<I", 100_000)
    recs = (
        _make_bam_rec(0, 99, 37, 0, "AGAAACCCCC", 35, [(0, 10)]) +
        _make_bam_rec(0, 96, 37, 0, "AAAAGAAAAA", 20, [(0, 10)]) +
        _make_bam_rec(0, 96, 15, 0, "AAAAGAAAAA", 35, [(0, 10)]) +
        _make_bam_rec(0, 96, 255, 0, "AAAAGAAAAA", 35, [(0, 10)]) +
        _make_bam_rec(0, 96, 37, 0, "AAAAGAAAAA", 255, [(0, 10)]) +
        _make_bam_rec(0, 96, 37, 0x400, "AAAAGAAAAA", 35, [(0, 10)]) +
        _make_bam_rec(0, 96, 37, 0, "AAAAATTTTG", 35, [(0, 6), (2, 4), (0, 4)]) +
        _make_bam_rec(0, 105, 37, 0, "AAAAAAAAAA", 35, [(0, 10)])
    )
    bam = _pack_bgzf(hdr) + _pack_bgzf(recs) + _pack_bgzf(b"")
    basis = {"chr": np.array([1, 1, 1], np.int16), "pos": np.array([101, 105, 110], np.int32), "a1": np.array(["A", "C", "G"], "U1"), "a2": np.array(["G", "T", "A"], "U1")}
    reader = BufferedUncompressedReader(iter_bgzf_blocks_from_stream(io.BytesIO(bam)))
    ref_to_chr = parse_bam_header(reader)
    geno, obs = np.full(3, -1, np.int8), np.zeros(3, np.int32)
    st = pileup_bam_stream_into_genotypes(reader, ref_to_chr, BasisSnpLookup(basis), "selftest", geno, obs)
    assert ref_to_chr == {0: 1} and geno.tolist() == [2, 2, 0] and obs.tolist() == [1, 1, 1], (geno.tolist(), obs.tolist())
    # Verify premature HTTP EOF detection even when allow_tail_eof=True
    class _TruncHttp(io.BytesIO):
        length = 42
    try:
        list(iter_bgzf_blocks_from_stream(_TruncHttp(bam[:-10]), allow_tail_eof=True))
        raise AssertionError("Expected EOFError on premature HTTP EOF")
    except EOFError:
        pass
    # Verify >64 KiB BGZF decompression-bomb rejection (both raw ISIZE > 64 KiB AND forged ISIZE <= 64 KiB!)
    bomb_raw = _pack_bgzf(b"A" * 70_000)
    bomb_forged = bomb_raw[:-4] + struct.pack("<I", 65_536)
    for b_blk in (bomb_raw, bomb_forged):
        try:
            list(iter_bgzf_blocks_from_stream(io.BytesIO(b_blk)))
            raise AssertionError("Expected ValueError on >64 KiB BGZF bomb")
        except ValueError:
            pass
    bai = b"BAI\x01" + struct.pack("<IIIIQQI", 1, 1, 4681, 1, (512 << 16) | 24, 4096 << 16, 0)
    assert parse_bai_autosome_span(bai, [0]) == (512, 24, 4096 + 65_536)
    try:
        parse_bai_autosome_span(bai[:-2], [0])
        raise AssertionError("Expected EOFError on truncated BAI")
    except EOFError:
        pass
    print(f"[SELF-TEST PASS] {st}")


def main() -> None:
    ap = argparse.ArgumentParser(description="EBI ENA .bam.bai Range-Fetch Pseudo-Haploid OpenPCA-25 Projector")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--manifest", type=Path)
    ap.add_argument("--basis-dir", type=Path, default=Path(os.environ.get("OHGE_OPENPCA25_BASIS_DIR", "")))
    ap.add_argument("--stage-dir", type=Path, default=Path(os.environ.get("OHGE_BAM_STAGE_DIR", "")))
    ap.add_argument("--out", type=Path)
    ap.add_argument("--min-bq", type=int, default=DEFAULT_MIN_BQ)
    ap.add_argument("--min-mq", type=int, default=DEFAULT_MIN_MQ)
    ap.add_argument("--trim", type=int, default=DEFAULT_END_TRIM)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    if args.self_test:
        run_self_test()
        return
    if not args.manifest or not args.out or not str(args.basis_dir) or not str(args.stage_dir):
        ap.error("--manifest, --out, --basis-dir, and --stage-dir are required")
    print(json.dumps(harvest_manifest(args.manifest, args.basis_dir, args.stage_dir, args.out, args.min_bq, args.min_mq, args.trim, args.workers)))


if __name__ == "__main__":
    main()
