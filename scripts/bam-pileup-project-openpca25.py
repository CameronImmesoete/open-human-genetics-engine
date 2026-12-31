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
    raw = str(raw_doi or "").strip()
    if "%" in raw:
        raise ValueError(f"Rejected percent-encoded DOI: {raw_doi}")
    doi = re.sub(r"^(?:doi:[ \t]*|https?://(?:dx\.)?doi\.org/)", "", raw, flags=re.IGNORECASE).strip().lower()
    trimmed = doi.rstrip(".,;:/")
    if (
        not doi
        or not VALID_DOI_RE.match(doi)
        or PREPRINT_DOI_RE.match(doi)
        or any(
            doi == emb or trimmed == emb or doi.startswith(emb + "/")
            for emb in EMBARGOED_DOIS
        )
    ):
        raise ValueError(f"Rejected invalid, preprint, or embargoed DOI: {raw_doi}")
    return doi


def normalize_ena_https_url(raw_url: str, *, allow_ftp_upgrade: bool = True) -> str:
    s = raw_url.strip()
    if not s or any(ord(ch) <= 0x20 or ord(ch) == 0x7F for ch in s):
        raise ValueError(f"Control or whitespace characters forbidden in URL: {raw_url}")
    low = s.lower()
    if allow_ftp_upgrade and low.startswith("ftp://"):
        s = "https://" + s[6:]
    elif allow_ftp_upgrade and not low.startswith("https://") and not low.startswith("http://"):
        s = "https://" + s.lstrip("/")
    parsed = urllib.parse.urlparse(s)
    if parsed.scheme != "https":
        raise ValueError(f"Only HTTPS remote BAM/BAI URLs are permitted: {raw_url}")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError(f"Userinfo forbidden in remote URL: {raw_url}")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError(f"Malformed port in remote URL: {raw_url}") from exc
    if port not in (None, 443):
        raise ValueError(f"Only default HTTPS port 443 is permitted: {port}")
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


RANGE_CHUNK_BYTES = 2 * 1024 * 1024
_CONTENT_RANGE_RE = re.compile(r"^bytes\s+(\d+)-(\d+)/(\d+|\*)$", re.IGNORECASE)


def _http_open(url: str, byte_range: Optional[Tuple[int, int]] = None, timeout: int = 120):
    safe = normalize_ena_https_url(url)
    last_exc: Optional[Exception] = None
    for attempt in range(4):
        headers = {"User-Agent": "ohge-bam-pileup/4.8.1"}
        if byte_range is not None:
            headers["Range"] = f"bytes={byte_range[0]}-{byte_range[1]}" if byte_range[1] >= 0 else f"bytes={byte_range[0]}-"
        try:
            return _HTTPS_OPENER.open(urllib.request.Request(safe, headers=headers), timeout=timeout)
        except urllib.error.HTTPError as exc:
            last_exc = exc
            exc.close()
            if exc.code == 416:
                raise
            if attempt < 3:
                time.sleep(1.5 * (attempt + 1))
        except (urllib.error.URLError, http.client.HTTPException, OSError) as exc:
            last_exc = exc
            if attempt < 3:
                time.sleep(1.5 * (attempt + 1))
    assert last_exc is not None
    raise last_exc


class _ResumableRangeStream:
    """Fetches a remote byte span in bounded Range chunks, retrying transient TLS/HTTP EOFs per chunk."""

    def __init__(
        self,
        url: str,
        start: int,
        end: Optional[int],
        chunk_bytes: int = RANGE_CHUNK_BYTES,
        timeout: int = 120,
        opener=_http_open,
        retry_base_sec: float = 1.0,
    ) -> None:
        self._url = url
        self._start = max(0, int(start))
        self._pos = self._start
        self._end = int(end) if end is not None and end >= 0 else None
        self._chunk_bytes = max(4096, int(chunk_bytes))
        self._timeout = timeout
        self._opener = opener
        self._retry_base_sec = max(0.0, float(retry_base_sec))
        self._buf = b""
        self._off = 0
        self._eof = False
        self._fallback_resp = None
        self.is_partial = False
        try:
            self._fill()
        except Exception:
            self.close()
            raise

    def _read_fallback_chunk(self, resp, pos: Optional[int] = None) -> bytes:
        cur_pos = self._pos if pos is None else pos
        max_take = self._chunk_bytes
        if self._end is not None:
            rem_span = self._end - cur_pos + 1
            if rem_span <= 0:
                return b""
            max_take = min(max_take, rem_span)
        data = resp.read(max_take)
        if not data:
            _check_premature_http_eof(resp)
        return data

    def _fill(self) -> None:
        if self._eof:
            return
        if self._fallback_resp is not None:
            if self._end is not None and self._pos > self._end:
                self._eof = True
                self.close()
                self._buf, self._off = b"", 0
                return
            data = self._read_fallback_chunk(self._fallback_resp)
            if not data:
                self._eof = True
                self.close()
            else:
                self._pos += len(data)
                if self._end is not None and self._pos > self._end:
                    self._eof = True
                    self.close()
            self._buf, self._off = data, 0
            return
        if self._end is not None and self._pos > self._end:
            self._eof = True
            self._buf, self._off = b"", 0
            return
        req_end = self._pos + self._chunk_bytes - 1
        if self._end is not None:
            req_end = min(req_end, self._end)
        last_exc: Optional[Exception] = None
        for attempt in range(6):
            try:
                resp = self._opener(self._url, (self._pos, req_end), timeout=self._timeout)
                status = getattr(resp, "status", 206)
                if status != 206:
                    if status == 200 and self._pos == self._start:
                        try:
                            data = self._read_fallback_chunk(resp, pos=0)
                        except Exception:
                            try:
                                resp.close()
                            except OSError:
                                pass
                            raise
                        self.is_partial = False
                        if not data:
                            try:
                                resp.close()
                            except OSError:
                                pass
                            self._pos = 0
                            self._eof = True
                        else:
                            self._pos = len(data)
                            if self._end is not None and self._pos > self._end:
                                try:
                                    resp.close()
                                except OSError:
                                    pass
                                self._eof = True
                            else:
                                self._fallback_resp = resp
                        self._buf, self._off = data, 0
                        return
                    try:
                        resp.close()
                    except OSError:
                        pass
                    raise EOFError(f"Expected HTTP 206 for range chunk, got {status}")
                with resp:
                    self.is_partial = True
                    hdrs = getattr(resp, "headers", None)
                    cr = hdrs.get("Content-Range", "") if hdrs is not None else ""
                    m = _CONTENT_RANGE_RE.match(cr.strip()) if cr else None
                    if not m:
                        raise EOFError(f"Missing or malformed Content-Range on HTTP 206: {cr!r}")
                    cr_start, cr_end, cr_tot = int(m.group(1)), int(m.group(2)), m.group(3)
                    if cr_start != self._pos or cr_end < cr_start or cr_end > req_end:
                        raise EOFError(
                            f"Invalid Content-Range bounds {cr_start}-{cr_end} for requested {self._pos}-{req_end}"
                        )
                    tot_end: Optional[int] = None
                    if cr_tot != "*":
                        tot = int(cr_tot)
                        if tot <= cr_end:
                            raise EOFError(f"Invalid Content-Range total {tot} <= end {cr_end}")
                        tot_end = tot - 1
                    expected_len = cr_end - cr_start + 1
                    data = _read_exact(resp, expected_len)
                    _check_premature_http_eof(resp)
                    if len(data) != expected_len:
                        raise EOFError(f"Short HTTP 206 chunk: expected {expected_len}, got {len(data)}")
                if tot_end is not None:
                    self._end = tot_end if self._end is None else min(self._end, tot_end)
                self._pos += len(data)
                if self._end is not None and self._pos > self._end:
                    self._eof = True
                self._buf, self._off = data, 0
                return
            except urllib.error.HTTPError as exc:
                exc.close()
                if exc.code == 416:
                    if self._pos > self._start:
                        self._eof = True
                        self._buf, self._off = b"", 0
                        return
                    raise
                last_exc = exc
                if attempt < 5 and self._retry_base_sec > 0:
                    time.sleep(self._retry_base_sec * (attempt + 1))
            except (urllib.error.URLError, http.client.HTTPException, OSError, EOFError) as exc:
                last_exc = exc
                if attempt < 5 and self._retry_base_sec > 0:
                    time.sleep(self._retry_base_sec * (attempt + 1))
        assert last_exc is not None
        raise last_exc

    def read(self, n: int) -> bytes:
        if n <= 0:
            return b""
        out: List[bytes] = []
        rem = n
        while rem > 0:
            avail = len(self._buf) - self._off
            if avail == 0:
                if self._eof:
                    break
                self._fill()
                avail = len(self._buf) - self._off
                if avail == 0:
                    break
            take = min(rem, avail)
            out.append(self._buf[self._off : self._off + take])
            self._off += take
            rem -= take
        return b"".join(out)

    def close(self) -> None:
        if self._fallback_resp is not None:
            try:
                self._fallback_resp.close()
            except OSError:
                pass
            self._fallback_resp = None

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.close()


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
    assert_safe_stage_dir(stage_dir)
    safe_bam = normalize_ena_https_url(bam_url)
    safe_bai = normalize_ena_https_url(bai_url) if bai_url else None
    t0 = time.time()
    with _http_open(safe_bam, (0, MAX_BAM_HEADER_FETCH_BYTES - 1), timeout=timeout) as r:
        hdr_chunk = r.read(MAX_BAM_HEADER_FETCH_BYTES)
    ref_to_chr = parse_bam_header(
        BufferedUncompressedReader(iter_bgzf_blocks_from_stream(io.BytesIO(hdr_chunk), allow_tail_eof=True))
    )
    if not ref_to_chr:
        raise ValueError(f"No GRCh37 autosomes in BAM header: {safe_bam}")
    span: Optional[Tuple[int, int, int]] = None
    if safe_bai:
        with _ResumableRangeStream(safe_bai, 0, MAX_BAI_BYTES, timeout=timeout) as br:
            bai_bytes = _read_exact(br, MAX_BAI_BYTES + 1)
            if len(bai_bytes) > MAX_BAI_BYTES:
                raise ValueError(f"BAI index exceeds {MAX_BAI_BYTES} B cap: {safe_bai}")
        span = parse_bai_autosome_span(bai_bytes, list(ref_to_chr.keys()))
    r_start = span[0] if span else 0
    r_end = span[2] if span else None
    with _ResumableRangeStream(safe_bam, r_start, r_end, timeout=timeout) as resp:
        is_partial = span is not None and resp.is_partial
        reader = BufferedUncompressedReader(
            iter_bgzf_blocks_from_stream(resp, allow_tail_eof=(r_end is not None))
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


def project_genotypes_on_basis(
    geno_vec: np.ndarray,
    basis_data: Dict[str, np.ndarray],
    min_basis_snps: int = DEFAULT_MIN_BASIS_SNPS_LOWCOV_POOL,
) -> Tuple[Optional[List[float]], int, int, float]:
    n_basis = len(geno_vec)
    obs = geno_vec >= 0
    m_i = int(np.sum(obs))
    scale_1240k = _PROJ.FULL_1240K_AUTOSOMAL_SNPS / float(n_basis)
    if m_i < min_basis_snps:
        return None, m_i, int(round(m_i * scale_1240k)), 0.0

    # Exact single-sample normal system A = V_O^T V_O (O(m_i * K) RAM, avoiding 326 MiB batch V_tri)
    sd_obs = np.asarray(basis_data["sd"][obs], dtype=np.float64)
    if np.any(~np.isfinite(sd_obs)) or np.any(sd_obs <= 0.0):
        return None, m_i, 0, 0.0
    v_obs = np.asarray(basis_data["loadings_V"][obs], dtype=np.float64)
    z_obs = (geno_vec[obs].astype(np.float64) - 2.0 * basis_data["af"][obs]) / sd_obs
    k = v_obs.shape[1]
    a_mat = v_obs.T @ v_obs
    a_mat[np.diag_indices(k)] += 1e-9
    b_vec = v_obs.T @ z_obs
    try:
        c_lsq = np.linalg.solve(a_mat, b_vec)
    except np.linalg.LinAlgError:
        c_lsq, *_ = np.linalg.lstsq(a_mat, b_vec, rcond=None)
    evals = np.asarray(basis_data["eigenvalues"], dtype=np.float64)
    n_ref = int(len(basis_data["ref_ids"]))
    sigma_e2 = float(basis_data["sigma_e2"])
    noise_var = max(0.0, (float(n_ref) / float(n_basis)) * (float(n_basis) / float(m_i) - 1.0) * sigma_e2)
    gamma = evals / (evals + noise_var)
    eval_sum = float(np.sum(evals))
    a_i = float(np.sum(evals * gamma) / eval_sum) if eval_sum > 0 else 0.0
    x_i = np.clip((c_lsq * gamma) * float(basis_data["proj_scalar"]), -_PROJ.MAX_PANE_ABS, _PROJ.MAX_PANE_ABS)
    if np.any(~np.isfinite(x_i)):
        return None, m_i, 0, 0.0
    coords_out = [0.0 if (rv := round(float(v), 6)) == 0.0 else rv for v in x_i]
    return coords_out, m_i, int(round(m_i * scale_1240k)), round(a_i, 6)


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
    # Verify exact numerical parity & edge cases for low-RAM single-sample Gram path vs batch project_batch_lsq_shrink
    import math
    for bad_url in (
        "https://ftp.sra.ebi.ac.uk:8443/a.bam",
        "https://user:pass" + "@" + "ftp.sra.ebi.ac.uk/a.bam",
        "https://ftp.sra.ebi.ac.uk/a.bam\r\nX:1",
    ):
        try:
            normalize_ena_https_url(bad_url)
            raise AssertionError(f"Expected ValueError for {bad_url}")
        except ValueError:
            pass
    for bad_doi in ("10.1038/s41586-026-10358-1/suppl", "doi:10.1038/s41586-026-10358-1", "10.1038%2Fs41586-026-10358-1"):
        try:
            validate_primary_doi(bad_doi)
            raise AssertionError(f"Expected ValueError for {bad_doi}")
        except ValueError:
            pass

    rng = np.random.default_rng(42)
    m_syn, k_syn = 128, 25
    v_syn = rng.normal(0.0, 0.1, size=(m_syn, k_syn)).astype(np.float32)
    af_syn = rng.uniform(0.1, 0.9, size=m_syn)
    sd_syn = np.sqrt(2.0 * af_syn * (1.0 - af_syn))
    ev_syn = np.linspace(12.0, 1.0, k_syn, dtype=np.float64)
    syn_basis = {
        "loadings_V": v_syn, "af": af_syn, "sd": sd_syn, "eigenvalues": ev_syn,
        "sigma_e2": 0.95, "proj_scalar": 0.05, "ref_ids": np.arange(100),
    }
    for miss_p in (0.0, 0.8):
        g_syn = rng.choice([-1, 0, 2], size=m_syn, p=[miss_p, (1.0 - miss_p) / 2, (1.0 - miss_p) / 2]).astype(np.int8)
        c_single, ms_i, s1240k, a_single = project_genotypes_on_basis(g_syn, syn_basis, min_basis_snps=10)
        c_batch, mb_i, a_batch = _PROJ.project_batch_lsq_shrink(
            [(0, m_syn, g_syn.reshape(m_syn, 1))], v_syn, af_syn, sd_syn, ev_syn, 0.95, m_syn, 0.05, 1, 100, min_snps=10
        )
        expected_1240k = int(round(ms_i * (_PROJ.FULL_1240K_AUTOSOMAL_SNPS / float(m_syn))))
        assert c_single is not None and ms_i == int(mb_i[0]) and s1240k == expected_1240k
        assert np.max(np.abs(np.array(c_single) - c_batch[0])) < 5e-6 and abs(a_single - float(a_batch[0])) < 5e-6
        if miss_p == 0.0:
            assert abs(a_single - 1.0) < 1e-6
    # Low-coverage rejection, clipping, zero-SD non-finite guard, singular lstsq fallback, and zero -0.0
    g_low = np.full(m_syn, -1, dtype=np.int8)
    g_low[:5] = 2
    c_lo, m_lo, s_lo, a_lo = project_genotypes_on_basis(g_low, syn_basis, min_basis_snps=10)
    assert c_lo is None and m_lo == 5 and s_lo == int(round(5 * _PROJ.FULL_1240K_AUTOSOMAL_SNPS / float(m_syn))) and a_lo == 0.0
    tiny_basis = {**syn_basis, "proj_scalar": 1e-9}
    c_tiny, *_ = project_genotypes_on_basis(np.zeros(m_syn, dtype=np.int8), tiny_basis, min_basis_snps=10)
    assert c_tiny is not None and all(math.copysign(1.0, x) > 0 for x in c_tiny if x == 0.0)
    huge_basis = {**syn_basis, "proj_scalar": 1e6}
    c_huge, *_ = project_genotypes_on_basis(np.full(m_syn, 2, dtype=np.int8), huge_basis, min_basis_snps=10)
    assert c_huge is not None and max(abs(x) for x in c_huge) <= _PROJ.MAX_PANE_ABS + 1e-6
    zero_sd = sd_syn.copy()
    zero_sd[0] = 0.0
    assert project_genotypes_on_basis(np.zeros(m_syn, dtype=np.int8), {**syn_basis, "sd": zero_sd}, min_basis_snps=10) == (None, m_syn, 0, 0.0)
    v_sing = np.tile(v_syn[:, :1], (1, k_syn))
    c_sing, *_ = project_genotypes_on_basis(np.zeros(m_syn, dtype=np.int8), {**syn_basis, "loadings_V": v_sing}, min_basis_snps=10)
    assert c_sing is not None and all(math.isfinite(x) for x in c_sing)
    # Deterministically exercise except np.linalg.LinAlgError -> np.linalg.lstsq fallback and verify parity
    orig_solve = np.linalg.solve
    def _raise_singular(_a, _b):
        raise np.linalg.LinAlgError("forced singular")
    try:
        np.linalg.solve = _raise_singular
        c_lstsq, *_ = project_genotypes_on_basis(np.zeros(m_syn, dtype=np.int8), {**syn_basis, "loadings_V": v_sing}, min_basis_snps=10)
    finally:
        np.linalg.solve = orig_solve
    assert c_lstsq is not None and np.max(np.abs(np.array(c_lstsq) - np.array(c_sing))) < 5e-6

    # Verify _ResumableRangeStream: short-chunk (length=None), Content-Range bounds, HTTP 200 fallback, 416, retries
    payload = bytes(range(256)) * 40
    class _MockResp(io.BytesIO):
        def __init__(self, b: bytes, cr: str = "", status: int = 206, rem: Optional[int] = 0, fail_read: bool = False):
            super().__init__(b)
            self.status = status
            self.headers = {"Content-Range": cr} if cr else {}
            self.length = rem
            self.fail_read = fail_read
            self.was_closed = False
        def read(self, n: int = -1) -> bytes:
            if self.fail_read:
                raise OSError("simulated read error")
            return super().read(n)
        def close(self) -> None:
            self.was_closed = True
            super().close()
    # 1) Short 206 body with length=None: pin exact retried byte ranges + permanent short-body EOFError
    calls = {"n": 0}
    req_ranges: List[Tuple[int, int]] = []
    def _short_body_opener(_url, br, timeout=10):
        s0, e0 = br
        req_ranges.append((s0, e0))
        e1 = min(e0, len(payload) - 1)
        calls["n"] += 1
        if calls["n"] == 2:
            return _MockResp(payload[s0 : s0 + 5], f"bytes {s0}-{e1}/{len(payload)}", rem=None)
        return _MockResp(payload[s0 : e1 + 1], f"bytes {s0}-{e1}/{len(payload)}", rem=0)
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 100, 9000, chunk_bytes=4096, opener=_short_body_opener, retry_base_sec=0.0) as rs:
        got = _read_exact(rs, 10000)
    assert got == payload[100:9001] and req_ranges == [(100, 4195), (4196, 8291), (4196, 8291), (8292, 9000)], req_ranges
    try:
        _ResumableRangeStream(
            "https://ftp.sra.ebi.ac.uk/x.bam", 0, 4095, chunk_bytes=4096,
            opener=lambda _u, _br, timeout=10: _MockResp(payload[:5], "bytes 0-4095/5000", rem=None), retry_base_sec=0.0,
        )
        raise AssertionError("Expected EOFError on permanently short 206 body")
    except EOFError:
        pass
    # 2) Reject missing, malformed, mismatched-start, oversized (full body), inverted (at matching start), and tot<=cr_end Content-Range
    for st_pos, bad_cr, body in (
        (0, "", payload[:5000]),
        (0, "bytes bad", payload[:5000]),
        (0, "bytes 10-4095/9000", payload[:5000]),
        (0, "bytes 0-9999/10000", payload),
        (100, "bytes 100-99/1000", payload[:5000]),
        (0, "bytes 0-100/100", payload[:5000]),
        (0, "bytes 0-100/50", payload[:5000]),
    ):
        try:
            _ResumableRangeStream(
                "https://ftp.sra.ebi.ac.uk/x.bam", st_pos, 5000, chunk_bytes=4096,
                opener=lambda _u, _br, timeout=10, _cr=bad_cr, _b=body: _MockResp(_b, _cr), retry_base_sec=0.0,
            )
            raise AssertionError(f"Expected EOFError for Content-Range {bad_cr!r} at start={st_pos}")
        except EOFError:
            pass
    # 3) HTTP 200 fallback (bounded by end, multi-chunk, start==0 AND start>0, closed cleanly) + failed HTTP 200 closed before 206 retry
    r200 = _MockResp(payload, "", status=200, rem=0)
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 0, 5000, chunk_bytes=4096, opener=lambda _u, _br, timeout=10: r200, retry_base_sec=0.0) as rs200:
        assert rs200.is_partial is False and _read_exact(rs200, 9000) == payload[:5001]
    assert r200.was_closed
    r200_off = _MockResp(payload, "", status=200, rem=0)
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 2000, 5000, chunk_bytes=4096, opener=lambda _u, _br, timeout=10: r200_off, retry_base_sec=0.0) as rs200_off:
        assert rs200_off.is_partial is False and _read_exact(rs200_off, 9000) == payload[:5001]
    assert r200_off.was_closed
    # Verify HTTP 200 fallback with start>0 + mid-BGZF-block end cutoff decodes autosome header & reads cleanly with allow_tail_eof=True
    tail_blk = _pack_bgzf(b"Z" * 2048)
    bam_200 = _pack_bgzf(hdr) + _pack_bgzf(recs) + tail_blk
    cut_end = len(bam_200) - (len(tail_blk) // 2)
    r200_bam = _MockResp(bam_200, "", status=200, rem=0)
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 20, cut_end, chunk_bytes=4096, opener=lambda _u, _br, timeout=10: r200_bam, retry_base_sec=0.0) as rb200:
        rdr200 = BufferedUncompressedReader(iter_bgzf_blocks_from_stream(rb200, allow_tail_eof=True))
        ref200 = parse_bam_header(rdr200)
        g200, o200 = np.full(3, -1, np.int8), np.zeros(3, np.int32)
        pileup_bam_stream_into_genotypes(rdr200, ref200, BasisSnpLookup(basis), "selftest", g200, o200)
        assert g200.tolist() == [2, 2, 0] and o200.tolist() == [1, 1, 1]
    assert r200_bam.was_closed
    bad_200 = _MockResp(b"", "", status=200, fail_read=True)
    c_mix = {"n": 0}
    def _mix_200_206(_u, br, timeout=10):
        c_mix["n"] += 1
        if c_mix["n"] == 1:
            return bad_200
        s0, e0 = br
        e1 = min(e0, 5000)
        return _MockResp(payload[s0 : e1 + 1], f"bytes {s0}-{e1}/5001")
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 0, 5000, chunk_bytes=4096, opener=_mix_200_206, retry_base_sec=0.0) as rsmix:
        assert _read_exact(rsmix, 9000) == payload[:5001] and bad_200.was_closed
    # 4) Resumed chunk HTTP 200 rejected & closed; HTTP 416 clean EOF at pos > start vs error at pos == start
    r_resumed_200 = _MockResp(payload, "", status=200)
    c_res = {"n": 0}
    def _resumed_200_opener(_u, br, timeout=10):
        c_res["n"] += 1
        if c_res["n"] == 1:
            return _MockResp(payload[:4096], "bytes 0-4095/*")
        return r_resumed_200
    try:
        with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 0, 8191, chunk_bytes=4096, opener=_resumed_200_opener, retry_base_sec=0.0) as rsr:
            _read_exact(rsr, 8192)
        raise AssertionError("Expected EOFError on resumed HTTP 200")
    except EOFError:
        assert r_resumed_200.was_closed
    def _eof_416_opener(_u, br, timeout=10):
        if br[0] == 0:
            return _MockResp(payload[:4096], "bytes 0-4095/*")
        raise urllib.error.HTTPError(_u, 416, "Range Not Satisfiable", {}, io.BytesIO(b""))
    with _ResumableRangeStream("https://ftp.sra.ebi.ac.uk/x.bam", 0, 8191, chunk_bytes=4096, opener=_eof_416_opener, retry_base_sec=0.0) as rs416:
        assert _read_exact(rs416, 8192) == payload[:4096]
    try:
        _ResumableRangeStream(
            "https://ftp.sra.ebi.ac.uk/x.bam", 0, 4095, chunk_bytes=4096,
            opener=lambda _u, _br, timeout=10: (_ for _ in ()).throw(urllib.error.HTTPError(_u, 416, "Range", {}, io.BytesIO(b""))),
            retry_base_sec=0.0,
        )
        raise AssertionError("Expected HTTPError 416 at start offset")
    except urllib.error.HTTPError as exc:
        assert exc.code == 416
    print(f"[SELF-TEST PASS] {st}")


def main() -> None:
    ap = argparse.ArgumentParser(description="EBI ENA .bam.bai Range-Fetch Pseudo-Haploid OpenPCA-25 Projector")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--manifest", type=Path)
    ap.add_argument("--basis-dir", type=Path, default=os.environ.get("OHGE_OPENPCA25_BASIS_DIR") or None)
    ap.add_argument("--stage-dir", type=Path, default=os.environ.get("OHGE_BAM_STAGE_DIR") or None)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--min-bq", type=int, default=DEFAULT_MIN_BQ)
    ap.add_argument("--min-mq", type=int, default=DEFAULT_MIN_MQ)
    ap.add_argument("--trim", type=int, default=DEFAULT_END_TRIM)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    if args.self_test:
        run_self_test()
        return
    if not args.manifest or not args.out or args.basis_dir is None or args.stage_dir is None:
        ap.error("--manifest, --out, --basis-dir, and --stage-dir are required")
    print(json.dumps(harvest_manifest(args.manifest, args.basis_dir, args.stage_dir, args.out, args.min_bq, args.min_mq, args.trim, args.workers)))


if __name__ == "__main__":
    main()
