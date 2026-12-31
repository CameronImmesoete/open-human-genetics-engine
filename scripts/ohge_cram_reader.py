#!/usr/bin/env python3
"""
Pure-Python CRAM v3.0/3.1 + `.crai` index parser and slice decoder (zero third-party
pip dependencies; stdlib `zlib`, `bz2`, `lzma`, `struct`).

Supports RAW (0), GZIP (1), BZIP2 (2), and LZMA (3) CRAM block compression with strict
CRC-32 verification and decompression-bomb caps, and fails closed with clear diagnostics
(`UnsupportedCramCodecError`, `MissingCramReferenceError`) on unsupported codecs
(rANS 4x8/Nx16, arith, fqzcomp, tok3) or missing external reference sequences.

Primary citation:
- Bonfield (2022), "CRAM 3.1: advances in the CRAM file format",
  Bioinformatics, DOI 10.1093/bioinformatics/btac010
"""

from __future__ import annotations

import argparse
import bz2
from dataclasses import dataclass
import hashlib
import io
import lzma
from pathlib import Path
import stat
import struct
import tempfile
from typing import Callable, Dict, Iterator, List, Optional, Sequence, Tuple
import zlib

MAX_CRAI_COMPRESSED_BYTES = 64 * 1024 * 1024
MAX_CRAI_RAW_BYTES = 128 * 1024 * 1024
MAX_CRAM_CONTAINER_BYTES = 64 * 1024 * 1024
MAX_CRAM_CONTAINER_RAW_BYTES = 128 * 1024 * 1024
MAX_CRAM_BLOCK_RAW_BYTES = 32 * 1024 * 1024
MAX_CRAM_RECORDS_PER_SLICE = 2_000_000
MAX_CRAM_READ_LENGTH = 1_048_576
MAX_CRAM_FEATURES_PER_READ = 65_536
MAX_CRAM_SLICE_TOTAL_BASES = 64 * 1024 * 1024
MAX_CRAM_SLICE_TOTAL_FEATURES = 16 * 1024 * 1024
MAX_CRAM_SLICE_TOTAL_TAGS = 16 * 1024 * 1024
MAX_CRAM_SLICE_TOTAL_BYTES = 64 * 1024 * 1024
MAX_CRAM_CONTAINER_FAI_MD5_BYTES = 300_000_000
MAX_CRAM_CONTAINER_HUFF_SYMS = 262_144
MAX_CRAM_COMP_HEADER_BYTES = 1 * 1024 * 1024
MAX_CRAM_TD_KEYS_PER_ENTRY = 256
MAX_FAI_INDEX_BYTES = 16 * 1024 * 1024
MAX_FAI_FETCH_BYTES = 16 * 1024 * 1024
RCRS_LEN = 16_569
DEFAULT_CRAI_COALESCE_GAP = 256 * 1024

CRAM_CODEC_NAMES: Dict[int, str] = {
    0: "raw",
    1: "gzip",
    2: "bzip2",
    3: "lzma",
    4: "rANS_4x8",
    5: "rANS_Nx16",
    6: "arith",
    7: "fqzcomp",
    8: "tok3",
}
CRAM_CONTENT_TYPE_NAMES: Dict[int, str] = {
    0: "FILE_HEADER",
    1: "COMPRESSION_HEADER",
    2: "MAPPED_SLICE_HEADER",
    3: "UNMAPPED_SLICE_HEADER",
    4: "EXTERNAL_DATA",
    5: "CORE_DATA",
}
_DEFAULT_SUB_MATRIX = bytes([0x1B, 0x1B, 0x1B, 0x1B, 0x1B])
_SM_ROWS = ("A", "C", "G", "T", "N")
_SM_ALTS = {
    "A": ("C", "G", "T", "N"),
    "C": ("A", "G", "T", "N"),
    "G": ("A", "C", "T", "N"),
    "T": ("A", "C", "G", "N"),
    "N": ("A", "C", "G", "T"),
}


class UnsupportedCramCodecError(ValueError):
    """Fail-closed error raised when a CRAM block uses a non-stdlib codec (e.g. rANS/fqzcomp/tok3)."""

    def __init__(self, method: int, content_type: int) -> None:
        self.method = method
        self.codec_name = CRAM_CODEC_NAMES.get(method, f"unknown({method})")
        self.content_type_name = CRAM_CONTENT_TYPE_NAMES.get(content_type, str(content_type))
        super().__init__(
            f"Unsupported CRAM block codec '{self.codec_name}' (method={method}, "
            f"content_type={self.content_type_name}); pure-Python reader supports raw(0), "
            f"gzip(1), bzip2(2), and lzma(3) only"
        )


class MissingCramReferenceError(ValueError):
    """Fail-closed error raised when a reference-compressed CRAM slice has no available reference."""


@dataclass(frozen=True)
class CraiEntry:
    ref_id: int
    align_start: int
    align_span: int
    container_offset: int
    slice_offset: int
    slice_size: int


@dataclass(frozen=True)
class CramBlock:
    method: int
    content_type: int
    content_id: int
    raw_data: bytes


@dataclass(frozen=True)
class CramContainer:
    ref_seq_id: int
    starting_pos: int
    alignment_span: int
    num_records: int
    blocks: Tuple[CramBlock, ...]
    is_eof: bool


@dataclass(frozen=True)
class DecodedCramRead:
    chrom: int
    pos0: int
    mapq: int
    flag: int
    seq: str
    qual: bytes
    cigar_ops: Tuple[Tuple[int, int], ...]
    ref_bases: Optional[Tuple[Optional[str], ...]]


def read_itf8(buf: bytes, off: int) -> Tuple[int, int]:
    if off >= len(buf):
        raise EOFError("Truncated ITF-8 integer")
    b0 = buf[off]
    if (b0 & 0x80) == 0:
        return b0, off + 1
    if (b0 & 0x40) == 0:
        if off + 2 > len(buf):
            raise EOFError("Truncated 2-byte ITF-8")
        return ((b0 & 0x3F) << 8) | buf[off + 1], off + 2
    if (b0 & 0x20) == 0:
        if off + 3 > len(buf):
            raise EOFError("Truncated 3-byte ITF-8")
        return ((b0 & 0x1F) << 16) | (buf[off + 1] << 8) | buf[off + 2], off + 3
    if (b0 & 0x10) == 0:
        if off + 4 > len(buf):
            raise EOFError("Truncated 4-byte ITF-8")
        return ((b0 & 0x0F) << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3], off + 4
    if off + 5 > len(buf):
        raise EOFError("Truncated 5-byte ITF-8")
    u = ((b0 & 0x0F) << 28) | (buf[off + 1] << 20) | (buf[off + 2] << 12) | (buf[off + 3] << 4) | (buf[off + 4] & 0x0F)
    return (u - 0x100000000 if u >= 0x80000000 else u), off + 5


def encode_itf8(val: int) -> bytes:
    if val < -0x80000000 or val > 0xFFFFFFFF:
        raise ValueError(f"ITF-8 value out of 32-bit range: {val}")
    u = val & 0xFFFFFFFF
    if 0 <= val < (1 << 7):
        return bytes([u])
    if 0 <= val < (1 << 14):
        return bytes([0x80 | (u >> 8), u & 0xFF])
    if 0 <= val < (1 << 21):
        return bytes([0xC0 | (u >> 16), (u >> 8) & 0xFF, u & 0xFF])
    if 0 <= val < (1 << 28):
        return bytes([0xE0 | (u >> 24), (u >> 16) & 0xFF, (u >> 8) & 0xFF, u & 0xFF])
    return bytes([0xF0 | ((u >> 28) & 0xF), (u >> 20) & 0xFF, (u >> 12) & 0xFF, (u >> 4) & 0xFF, u & 0xF])


def read_ltf8(buf: bytes, off: int) -> Tuple[int, int]:
    if off >= len(buf):
        raise EOFError("Truncated LTF-8 integer")
    b0 = buf[off]
    n = 0
    mask = 0x80
    while n < 8 and (b0 & mask):
        n += 1
        mask >>= 1
    if off + 1 + n > len(buf):
        raise EOFError("Truncated LTF-8 payload")
    if n == 8:
        return int.from_bytes(buf[off + 1 : off + 9], "big", signed=True), off + 9
    val = b0 & ((1 << (7 - n)) - 1)
    for i in range(n):
        val = (val << 8) | buf[off + 1 + i]
    return val, off + 1 + n


def encode_ltf8(val: int) -> bytes:
    if val < 0 or val >= (1 << 56):
        return b"\xFF" + int(val).to_bytes(8, "big", signed=True)
    for n in range(8):
        if val < (1 << (7 * (n + 1))):
            lead = (0xFF00 >> n) & 0xFF if n > 0 else 0
            out = bytearray(1 + n)
            out[0] = lead | (val >> (8 * n))
            for i in range(n):
                out[1 + i] = (val >> (8 * (n - 1 - i))) & 0xFF
            return bytes(out)
    return b"\xFF" + int(val).to_bytes(8, "big", signed=True)


def parse_crai_index(crai_gz_bytes: bytes) -> List[CraiEntry]:
    """O(N) bomb-guarded parser for single- or multi-member BGZF/gzip `.crai` 6-column TSV indices."""
    n_in = len(crai_gz_bytes)
    if n_in > MAX_CRAI_COMPRESSED_BYTES:
        raise ValueError(f"CRAI index exceeds {MAX_CRAI_COMPRESSED_BYTES} B compressed cap")
    mv = memoryview(crai_gz_bytes)
    chunks: List[bytes] = []
    total_raw = 0
    pos = 0
    step = 65_536
    while pos < n_in:
        dc = zlib.decompressobj(16 + zlib.MAX_WBITS)
        member_start = pos
        while not dc.eof:
            if pos >= n_in:
                raise ValueError("Truncated gzip member in CRAI index")
            end_p = min(n_in, pos + step)
            budget = (MAX_CRAI_RAW_BYTES - total_raw) + 1
            part = dc.decompress(mv[pos:end_p], budget)
            pos = end_p
            total_raw += len(part)
            if total_raw > MAX_CRAI_RAW_BYTES or dc.unconsumed_tail:
                raise ValueError("CRAI index decompression exceeded 128 MiB bomb ceiling")
            if part:
                chunks.append(part)
        pos -= len(dc.unused_data)
        if pos <= member_start:
            raise ValueError("Malformed non-advancing gzip member in CRAI index")
    raw = b"".join(chunks)
    entries: List[CraiEntry] = []
    for line in raw.decode("ascii", errors="strict").splitlines():
        s = line.strip()
        if not s:
            continue
        parts = s.split("\t")
        if len(parts) != 6:
            raise ValueError(f"Malformed CRAI row (expected 6 columns, got {len(parts)})")
        ref_id, a_start, a_span, c_off, s_off, s_sz = (int(x) for x in parts)
        if c_off < 0 or s_off < 0 or s_sz < 0:
            raise ValueError(f"Negative CRAI offset or slice size: {parts}")
        entries.append(CraiEntry(ref_id, a_start, a_span, c_off, s_off, s_sz))
    return entries


def compute_crai_target_spans(
    entries: Sequence[CraiEntry],
    target_ref_ids: Sequence[int],
    coalesce_gap: int = DEFAULT_CRAI_COALESCE_GAP,
) -> List[Tuple[int, Optional[int]]]:
    """Return minimal coalesced `(start_byte, end_byte_inclusive_or_None)` container spans for target refs."""
    t_set = set(target_ref_ids)
    all_c_offs = sorted({e.container_offset for e in entries})
    next_off_map = {all_c_offs[i]: all_c_offs[i + 1] for i in range(len(all_c_offs) - 1)}
    raw_spans: List[Tuple[int, Optional[int]]] = []
    for e in entries:
        if e.ref_id not in t_set:
            continue
        nxt = next_off_map.get(e.container_offset)
        est_end: Optional[int] = (nxt - 1) if nxt is not None else None
        raw_spans.append((e.container_offset, est_end))
    if not raw_spans:
        return []
    raw_spans.sort(key=lambda sp: (sp[0], -1 if sp[1] is None else sp[1]))
    merged: List[Tuple[int, Optional[int]]] = [raw_spans[0]]
    for s0, e0 in raw_spans[1:]:
        ps, pe = merged[-1]
        if pe is None:
            continue
        if s0 <= pe + coalesce_gap + 1:
            merged[-1] = (ps, None if e0 is None else max(pe, e0))
        else:
            merged.append((s0, e0))
    return merged


def _read_exact_stream(stream, n: int) -> bytes:
    out: List[bytes] = []
    rem = n
    while rem > 0:
        chunk = stream.read(rem)
        if not chunk:
            break
        out.append(chunk)
        rem -= len(chunk)
    return b"".join(out)


def parse_cram_file_definition(raw26: bytes) -> Tuple[int, int, str]:
    if len(raw26) < 26 or raw26[:4] != b"CRAM":
        raise ValueError("Invalid CRAM file magic")
    major, minor = raw26[4], raw26[5]
    if major != 3 or minor not in (0, 1):
        raise ValueError(f"Unsupported CRAM format version {major}.{minor} (supported: 3.0, 3.1)")
    fid = raw26[6:26].rstrip(b"\x00").decode("ascii", errors="ignore")
    return major, minor, fid


def _decompress_cram_block(method: int, content_type: int, cdata: bytes, raw_size: int) -> bytes:
    if method not in (0, 1, 2, 3):
        raise UnsupportedCramCodecError(method, content_type)
    if raw_size < 0 or raw_size > MAX_CRAM_BLOCK_RAW_BYTES:
        raise ValueError(f"CRAM block raw_size out of bounds: {raw_size}")
    # CRAM v3.0/3.1 spec §5: 0-byte uncompressed blocks are empty irrespective of method
    if raw_size == 0 and len(cdata) == 0:
        return b""
    if method == 0:
        if len(cdata) != raw_size:
            raise ValueError(f"RAW CRAM block length mismatch: {len(cdata)} != {raw_size}")
        return cdata
    if method == 1:
        dc = zlib.decompressobj(16 + zlib.MAX_WBITS)
        out = dc.decompress(cdata, raw_size + 1)
        if len(out) != raw_size or dc.unconsumed_tail or not dc.eof:
            raise ValueError("GZIP CRAM block size mismatch or bomb ceiling exceeded")
        return out
    if method == 2:
        dc_bz = bz2.BZ2Decompressor()
        out = dc_bz.decompress(cdata, max_length=raw_size + 1)
        if len(out) != raw_size or not dc_bz.eof or dc_bz.unused_data:
            raise ValueError("BZIP2 CRAM block size mismatch or bomb ceiling exceeded")
        return out
    dc_xz = lzma.LZMADecompressor(memlimit=MAX_CRAM_BLOCK_RAW_BYTES * 2)
    out = dc_xz.decompress(cdata, max_length=raw_size + 1)
    if len(out) != raw_size or not dc_xz.eof or dc_xz.unused_data:
        raise ValueError("LZMA CRAM block size mismatch or bomb ceiling exceeded")
    return out


def _read_stream_itf8(stream, acc: bytearray) -> int:
    b0_raw = _read_exact_stream(stream, 1)
    if not b0_raw:
        raise EOFError("Truncated CRAM container header ITF-8")
    b0 = b0_raw[0]
    acc.append(b0)
    if (b0 & 0x80) == 0:
        return b0
    extra_n = 1 if (b0 & 0x40) == 0 else (2 if (b0 & 0x20) == 0 else (3 if (b0 & 0x10) == 0 else 4))
    rest = _read_exact_stream(stream, extra_n)
    if len(rest) < extra_n:
        raise EOFError("Truncated CRAM container header ITF-8 tail")
    acc.extend(rest)
    val, _ = read_itf8(bytes([b0]) + rest, 0)
    return val


def _read_stream_ltf8(stream, acc: bytearray) -> int:
    b0_raw = _read_exact_stream(stream, 1)
    if not b0_raw:
        raise EOFError("Truncated CRAM container header LTF-8")
    b0 = b0_raw[0]
    acc.append(b0)
    n, m = 0, 0x80
    while n < 8 and (b0 & m):
        n += 1
        m >>= 1
    rest = _read_exact_stream(stream, n) if n else b""
    if len(rest) < n:
        raise EOFError("Truncated CRAM container header LTF-8 tail")
    acc.extend(rest)
    val, _ = read_ltf8(bytes([b0]) + rest, 0)
    return val


def read_cram_container(stream) -> Optional[CramContainer]:
    """Read & CRC32-verify one CRAM v3.0/3.1 container from a sequential byte stream."""
    len_raw = _read_exact_stream(stream, 4)
    if not len_raw:
        return None
    if len(len_raw) < 4:
        raise EOFError("Truncated CRAM container length")
    hdr_acc = bytearray(len_raw)
    c_len = struct.unpack("<i", len_raw)[0]
    if c_len < 0 or c_len > MAX_CRAM_CONTAINER_BYTES:
        raise ValueError(f"CRAM container length out of bounds: {c_len}")
    ref_seq_id = _read_stream_itf8(stream, hdr_acc)
    starting_pos = _read_stream_itf8(stream, hdr_acc)
    align_span = _read_stream_itf8(stream, hdr_acc)
    num_records = _read_stream_itf8(stream, hdr_acc)
    _ = _read_stream_ltf8(stream, hdr_acc)
    _ = _read_stream_ltf8(stream, hdr_acc)
    num_blocks = _read_stream_itf8(stream, hdr_acc)
    n_landmarks = _read_stream_itf8(stream, hdr_acc)
    if num_blocks < 0 or num_blocks > 4096 or n_landmarks < 0 or n_landmarks > 4096:
        raise ValueError(f"Unreasonable CRAM container counts: blocks={num_blocks}, landmarks={n_landmarks}")
    for _ in range(n_landmarks):
        _read_stream_itf8(stream, hdr_acc)
    crc_raw = _read_exact_stream(stream, 4)
    if len(crc_raw) < 4:
        raise EOFError("Truncated CRAM container header CRC32")
    expected_crc = struct.unpack("<I", crc_raw)[0]
    if (zlib.crc32(hdr_acc) & 0xFFFFFFFF) != expected_crc:
        raise ValueError("CRAM container header CRC32 mismatch")

    payload = _read_exact_stream(stream, c_len)
    if len(payload) < c_len:
        raise EOFError("Truncated CRAM container payload")
    is_eof = ref_seq_id == -1 and num_records == 0 and starting_pos == 4542278
    if is_eof:
        return CramContainer(ref_seq_id, starting_pos, align_span, 0, (), True)

    blocks: List[CramBlock] = []
    off = 0
    total_raw_bytes = 0
    for _ in range(num_blocks):
        if off + 2 > c_len:
            raise EOFError("Truncated CRAM block header")
        b_start = off
        method, ctype = payload[off], payload[off + 1]
        off += 2
        cid, off = read_itf8(payload, off)
        comp_sz, off = read_itf8(payload, off)
        raw_sz, off = read_itf8(payload, off)
        if comp_sz < 0 or off + comp_sz + 4 > c_len:
            raise EOFError("Truncated CRAM block body or CRC32")
        cdata = payload[off : off + comp_sz]
        off += comp_sz
        b_crc = struct.unpack_from("<I", payload, off)[0]
        if (zlib.crc32(payload[b_start:off]) & 0xFFFFFFFF) != b_crc:
            raise ValueError(f"CRAM block CRC32 mismatch (content_id={cid})")
        off += 4
        if raw_sz < 0 or total_raw_bytes + raw_sz > MAX_CRAM_CONTAINER_RAW_BYTES:
            raise ValueError(f"CRAM container cumulative decompressed bytes exceed {MAX_CRAM_CONTAINER_RAW_BYTES} B cap")
        raw_data = _decompress_cram_block(method, ctype, cdata, raw_sz)
        total_raw_bytes += len(raw_data)
        blocks.append(CramBlock(method, ctype, cid, raw_data))
    return CramContainer(ref_seq_id, starting_pos, align_span, num_records, tuple(blocks), False)


def parse_cram_sam_header_info(container0: CramContainer) -> Dict[int, Tuple[str, int]]:
    """Extract `@SQ` ref_id -> `(SN, LN)` map from CRAM Container 0."""
    hdr_block = next((b for b in container0.blocks if b.content_type == 0), None)
    if hdr_block is None or len(hdr_block.raw_data) < 4:
        raise ValueError("Missing SAM FILE_HEADER block in CRAM container 0")
    sam_len = struct.unpack_from("<I", hdr_block.raw_data, 0)[0]
    if 4 + sam_len > len(hdr_block.raw_data):
        raise ValueError("Truncated SAM header text in CRAM container 0")
    sam_text = hdr_block.raw_data[4 : 4 + sam_len].decode("utf-8", errors="ignore")
    info: Dict[int, Tuple[str, int]] = {}
    ref_id = 0
    for line in sam_text.splitlines():
        if not line.startswith("@SQ\t"):
            continue
        sn = ""
        ln_val = 0
        for field in line.split("\t")[1:]:
            if field.startswith("SN:"):
                sn = field[3:]
            elif field.startswith("LN:") and field[3:].isdigit():
                ln_val = int(field[3:])
        info[ref_id] = (sn, ln_val)
        ref_id += 1
    return info


def parse_cram_sam_header_names(container0: CramContainer) -> Dict[int, str]:
    """Extract `@SQ` ref_id -> sequence name map from CRAM Container 0."""
    return {rid: sn for rid, (sn, _ln) in parse_cram_sam_header_info(container0).items()}


def parse_cram_sam_header_targets(
    container0: CramContainer,
    normalize_chrom_fn: Callable[[str], int],
) -> Dict[int, int]:
    """Extract `@SQ` ref_id -> target chromosome code map (requiring LN==16569 for rCRS chrM)."""
    ref_to_chr: Dict[int, int] = {}
    for ref_id, (sn, ln_val) in parse_cram_sam_header_info(container0).items():
        c = normalize_chrom_fn(sn)
        if c == 25 and ln_val != RCRS_LEN:
            continue
        if c > 0:
            ref_to_chr[ref_id] = c
    return ref_to_chr


class _BitReader:
    def __init__(self, data: bytes) -> None:
        self._data = data
        self._bit_pos = 0
        self._n_bits = len(data) * 8

    def read_bits(self, n: int) -> int:
        if n < 0 or n > 32:
            raise ValueError(f"Invalid CRAM bit read length: {n}")
        if n == 0:
            return 0
        if self._bit_pos + n > self._n_bits:
            raise EOFError("Truncated CRAM CORE bitstream")
        val = 0
        for _ in range(n):
            b = self._data[self._bit_pos >> 3]
            bit = (b >> (7 - (self._bit_pos & 7))) & 1
            val = (val << 1) | bit
            self._bit_pos += 1
        return val


class _ExtReader:
    def __init__(self, data: bytes) -> None:
        self.data = data
        self.off = 0

    def read_itf8(self) -> int:
        v, self.off = read_itf8(self.data, self.off)
        return v

    def read_byte(self) -> int:
        if self.off >= len(self.data):
            raise EOFError("Truncated CRAM EXTERNAL block byte")
        v = self.data[self.off]
        self.off += 1
        return v

    def read_bytes(self, n: int) -> bytes:
        if n < 0 or self.off + n > len(self.data):
            raise EOFError("Truncated or negative-length CRAM EXTERNAL block slice")
        out = self.data[self.off : self.off + n]
        self.off += n
        return out

    def read_until(self, stop_byte: int) -> bytes:
        idx = self.data.find(bytes([stop_byte]), self.off)
        if idx < 0:
            raise EOFError("Missing stop byte in CRAM BYTE_ARRAY_STOP series")
        out = self.data[self.off : idx]
        self.off = idx + 1
        return out


def _get_ext_reader(exts: Dict[int, _ExtReader], cid: int) -> _ExtReader:
    er = exts.get(cid)
    if er is None:
        raise EOFError(f"Missing CRAM EXTERNAL block content_id={cid} in slice")
    return er


def _build_huffman_decoder(params: bytes) -> Callable[[_BitReader], int]:
    off = 0
    n_sym, off = read_itf8(params, off)
    if n_sym < 0 or n_sym > 65_536:
        raise ValueError(f"Invalid CRAM Huffman symbol count: {n_sym}")
    syms = []
    for _ in range(n_sym):
        v, off = read_itf8(params, off)
        syms.append(v)
    n_len, off = read_itf8(params, off)
    if n_len != n_sym:
        raise ValueError(f"CRAM Huffman symbol/length count mismatch: {n_sym} != {n_len}")
    lens = []
    for _ in range(n_len):
        v, off = read_itf8(params, off)
        if v < 0 or v > 32:
            raise ValueError(f"Invalid CRAM Huffman codeword length: {v}")
        lens.append(v)
    if off != len(params):
        raise ValueError("Unexpected trailing bytes in CRAM Huffman parameters")
    if n_sym == 0:
        def _empty_huff(_br: _BitReader) -> int:
            raise ValueError("Attempted to decode from empty CRAM Huffman stream")
        return _empty_huff
    if len(syms) == 1 and lens == [0]:
        const_val = syms[0]
        return lambda _br: const_val
    if any(ln == 0 for ln in lens):
        raise ValueError("Invalid CRAM Huffman table with zero-length codewords")
    pairs = sorted(zip(lens, syms), key=lambda x: (x[0], x[1]))
    table: Dict[Tuple[int, int], int] = {}
    code, prev_len = 0, 0
    for ln, sym in pairs:
        code <<= (ln - prev_len)
        table[(ln, code)] = sym
        code += 1
        prev_len = ln
    max_len = pairs[-1][0]

    def _dec(br: _BitReader) -> int:
        c = 0
        for ln in range(1, max_len + 1):
            c = (c << 1) | br.read_bits(1)
            if (ln, c) in table:
                return table[(ln, c)]
        raise ValueError("Invalid CRAM canonical Huffman codeword")

    return _dec


def _get_cached_huffman(
    params: bytes,
    huff_cache: Optional[Dict[int, Callable[[_BitReader], int]]],
    huff_sym_budget: Optional[List[int]],
) -> Callable[[_BitReader], int]:
    pid = id(params)
    if huff_cache is not None and pid in huff_cache:
        return huff_cache[pid]
    if huff_sym_budget is not None:
        n_sym, _ = read_itf8(params, 0)
        if n_sym < 0 or huff_sym_budget[0] + n_sym > MAX_CRAM_CONTAINER_HUFF_SYMS:
            raise ValueError(f"CRAM container cumulative Huffman symbols exceed {MAX_CRAM_CONTAINER_HUFF_SYMS} cap")
        huff_sym_budget[0] += n_sym
    dec = _build_huffman_decoder(params)
    if huff_cache is not None:
        huff_cache[pid] = dec
    return dec


def _make_int_decoder(
    codec_id: int,
    params: bytes,
    core: _BitReader,
    exts: Dict[int, _ExtReader],
    huff_cache: Optional[Dict[int, Callable[[_BitReader], int]]] = None,
    huff_sym_budget: Optional[List[int]] = None,
) -> Callable[[], int]:
    if codec_id == 0:
        return lambda: 0
    if codec_id == 1:
        cid, _ = read_itf8(params, 0)
        return lambda: _get_ext_reader(exts, cid).read_itf8()
    if codec_id == 3:
        hdec = _get_cached_huffman(params, huff_cache, huff_sym_budget)
        return lambda: hdec(core)
    if codec_id == 6:
        offset, p2 = read_itf8(params, 0)
        nbits, _ = read_itf8(params, p2)
        if nbits < 0 or nbits > 32:
            raise ValueError(f"Invalid CRAM BETA nbits: {nbits}")
        return lambda: core.read_bits(nbits) - offset
    raise ValueError(f"Unsupported CRAM integer encoding codec_id={codec_id}")


def _make_byte_decoder(
    codec_id: int,
    params: bytes,
    core: _BitReader,
    exts: Dict[int, _ExtReader],
    huff_cache: Optional[Dict[int, Callable[[_BitReader], int]]] = None,
    huff_sym_budget: Optional[List[int]] = None,
) -> Callable[[], int]:
    if codec_id == 1:
        cid, _ = read_itf8(params, 0)
        return lambda: _get_ext_reader(exts, cid).read_byte()
    return _make_int_decoder(codec_id, params, core, exts, huff_cache, huff_sym_budget)


def _make_bytes_decoder(
    codec_id: int,
    params: bytes,
    core: _BitReader,
    exts: Dict[int, _ExtReader],
    budget_state: Optional[List[int]] = None,
    huff_cache: Optional[Dict[int, Callable[[_BitReader], int]]] = None,
    huff_sym_budget: Optional[List[int]] = None,
    bal_cache: Optional[Dict[int, Tuple[int, bytes, int, bytes]]] = None,
) -> Callable[[], bytes]:
    def _charge(n: int) -> None:
        if n < 0 or n > MAX_CRAM_READ_LENGTH:
            raise ValueError(f"CRAM byte-array length out of bounds: {n}")
        if budget_state is not None:
            budget_state[0] += n
            if budget_state[0] > MAX_CRAM_SLICE_TOTAL_BYTES:
                raise ValueError(f"CRAM slice cumulative decoded bytes exceed {MAX_CRAM_SLICE_TOTAL_BYTES} B cap")

    if codec_id == 0:
        return lambda: b""
    if codec_id == 5:
        if len(params) < 2:
            raise EOFError("Truncated CRAM BYTE_ARRAY_STOP params")
        stop_b = params[0]
        cid, _ = read_itf8(params, 1)
        def _stop_dec() -> bytes:
            out = _get_ext_reader(exts, cid).read_until(stop_b)
            _charge(len(out))
            return out
        return _stop_dec
    if codec_id == 4:
        pid = id(params)
        cached_bal = bal_cache.get(pid) if bal_cache is not None else None
        if cached_bal is None:
            off = 0
            l_cid, off = read_itf8(params, off)
            l_plen, off = read_itf8(params, off)
            if l_plen < 0 or off + l_plen > len(params):
                raise EOFError("Truncated CRAM BYTE_ARRAY_LEN length params")
            l_params = params[off : off + l_plen]
            off += l_plen
            v_cid, off = read_itf8(params, off)
            v_plen, off = read_itf8(params, off)
            if v_plen < 0 or off + v_plen > len(params):
                raise EOFError("Truncated CRAM BYTE_ARRAY_LEN value params")
            v_params = params[off : off + v_plen]
            cached_bal = (l_cid, l_params, v_cid, v_params)
            if bal_cache is not None:
                bal_cache[pid] = cached_bal
        l_cid, l_params, v_cid, v_params = cached_bal
        l_dec = _make_int_decoder(l_cid, l_params, core, exts, huff_cache, huff_sym_budget)
        if v_cid == 1:
            ecid, _ = read_itf8(v_params, 0)
            def _ext_len_dec() -> bytes:
                ln = l_dec()
                _charge(ln)
                return _get_ext_reader(exts, ecid).read_bytes(ln)
            return _ext_len_dec
        if v_cid == 3:
            bdec = _make_byte_decoder(v_cid, v_params, core, exts, huff_cache, huff_sym_budget)
            def _huff_len_dec() -> bytes:
                ln = l_dec()
                _charge(ln)
                return bytes(bdec() & 0xFF for _ in range(ln))
            return _huff_len_dec
        raise ValueError(f"Unsupported CRAM BYTE_ARRAY_LEN value codec={v_cid}")
    raise ValueError(f"Unsupported CRAM byte-array codec_id={codec_id}")


def _parse_map_block(raw: bytes, off: int) -> Tuple[int, int]:
    size, off = read_itf8(raw, off)
    if size < 0 or off + size > len(raw):
        raise EOFError("Truncated or negative-size CRAM compression header map")
    return off, off + size


def _parse_td_entries(td_bytes: bytes) -> List[Tuple[int, ...]]:
    """Decode CRAM Preservation Map `TD` NUL-delimited 3-byte tag dictionaries."""
    if not td_bytes:
        return [()]
    entries: List[Tuple[int, ...]] = []
    cur: List[int] = []
    i = 0
    n = len(td_bytes)
    while i < n:
        if td_bytes[i] == 0:
            entries.append(tuple(cur))
            cur = []
            i += 1
        else:
            if i + 3 > n:
                raise EOFError("Truncated 3-byte tag entry in CRAM TD map")
            if len(cur) >= MAX_CRAM_TD_KEYS_PER_ENTRY:
                raise ValueError(f"CRAM TD entry exceeds {MAX_CRAM_TD_KEYS_PER_ENTRY} tag keys")
            key = (td_bytes[i] << 16) | (td_bytes[i + 1] << 8) | td_bytes[i + 2]
            cur.append(key)
            i += 3
    if cur or not entries:
        entries.append(tuple(cur))
    return entries


def _parse_compression_header(
    raw: bytes,
) -> Tuple[bytes, bool, bool, List[Tuple[int, ...]], Dict[bytes, Tuple[int, bytes]], Dict[int, Tuple[int, bytes]]]:
    off = 0
    p_off, p_end = _parse_map_block(raw, off)
    n_p, p_off = read_itf8(raw, p_off)
    if n_p < 0 or n_p > 4096:
        raise ValueError(f"Invalid CRAM preservation map entry count: {n_p}")
    sm = _DEFAULT_SUB_MATRIX
    ap_delta = True
    preserve_rn = True
    td_entries: List[Tuple[int, ...]] = [()]
    for _ in range(n_p):
        if p_off + 2 > p_end:
            raise EOFError("Truncated CRAM preservation map key")
        key = raw[p_off : p_off + 2]
        p_off += 2
        if key == b"SM":
            if p_off + 5 > p_end:
                raise EOFError("Truncated CRAM SM matrix")
            sm = raw[p_off : p_off + 5]
            p_off += 5
        elif key == b"AP":
            if p_off + 1 > p_end:
                raise EOFError("Truncated CRAM AP flag")
            ap_delta = raw[p_off] != 0
            p_off += 1
        elif key == b"RN":
            if p_off + 1 > p_end:
                raise EOFError("Truncated CRAM RN flag")
            preserve_rn = raw[p_off] != 0
            p_off += 1
        elif key in (b"QS", b"RR"):
            if p_off + 1 > p_end:
                raise EOFError("Truncated CRAM preservation flag")
            p_off += 1
        elif key == b"TD":
            td_len, p_off = read_itf8(raw, p_off)
            if td_len < 0 or p_off + td_len > p_end:
                raise EOFError("Truncated or negative CRAM TD dictionary")
            td_entries = _parse_td_entries(raw[p_off : p_off + td_len])
            p_off += td_len
        else:
            raise ValueError(f"Unsupported CRAM preservation map key: {key!r}")
    off = p_end

    d_off, d_end = _parse_map_block(raw, off)
    n_d, d_off = read_itf8(raw, d_off)
    if n_d < 0 or n_d > 4096:
        raise ValueError(f"Invalid CRAM data series map count: {n_d}")
    ds_map: Dict[bytes, Tuple[int, bytes]] = {}
    for _ in range(n_d):
        if d_off + 2 > d_end:
            raise EOFError("Truncated CRAM data series key")
        key = raw[d_off : d_off + 2]
        d_off += 2
        cid, d_off = read_itf8(raw, d_off)
        plen, d_off = read_itf8(raw, d_off)
        if plen < 0 or d_off + plen > d_end:
            raise EOFError("Truncated or negative CRAM data series params")
        ds_map[key] = (cid, raw[d_off : d_off + plen])
        d_off += plen
    off = d_end

    tag_map: Dict[int, Tuple[int, bytes]] = {}
    if off < len(raw):
        t_off, t_end = _parse_map_block(raw, off)
        n_t, t_off = read_itf8(raw, t_off)
        if n_t < 0 or n_t > 4096:
            raise ValueError(f"Invalid CRAM tag encoding map count: {n_t}")
        for _ in range(n_t):
            t_key, t_off = read_itf8(raw, t_off)
            t_cid, t_off = read_itf8(raw, t_off)
            t_plen, t_off = read_itf8(raw, t_off)
            if t_plen < 0 or t_off + t_plen > t_end:
                raise EOFError("Truncated or negative CRAM tag encoding params")
            tag_map[t_key] = (t_cid, raw[t_off : t_off + t_plen])
            t_off += t_plen
    return sm, ap_delta, preserve_rn, td_entries, ds_map, tag_map


def _decode_sub_matrix(sm_bytes: bytes) -> Dict[str, Tuple[str, str, str, str]]:
    out: Dict[str, Tuple[str, str, str, str]] = {}
    for i, ref_b in enumerate(_SM_ROWS):
        b = sm_bytes[i] if i < len(sm_bytes) else 0x1B
        alts = _SM_ALTS[ref_b]
        row = ["N", "N", "N", "N"]
        for j in range(4):
            code = (b >> (6 - 2 * j)) & 0x3
            row[code] = alts[j]
        out[ref_b] = (row[0], row[1], row[2], row[3])
    return out


class FaiReferenceReader:
    """Hardened pure-Python `.fa` + `.fa.fai` random-access reference slice reader."""

    def __init__(self, fasta_path: Path) -> None:
        self._fa = fasta_path.resolve()
        fai = Path(str(self._fa) + ".fai")
        if not self._fa.exists() or not stat.S_ISREG(self._fa.lstat().st_mode):
            raise FileNotFoundError(f"FASTA reference must be an existing regular file: {fasta_path}")
        if not fai.exists() or not stat.S_ISREG(fai.lstat().st_mode):
            raise FileNotFoundError(f"FASTA index (.fai) must be an existing regular file: {fai}")
        if fai.stat().st_size > MAX_FAI_INDEX_BYTES:
            raise ValueError(f"FASTA index (.fai) exceeds {MAX_FAI_INDEX_BYTES} B cap")
        self._idx: Dict[str, Tuple[int, int, int, int]] = {}
        for line in fai.read_text(encoding="ascii").splitlines():
            p = line.split("\t")
            if len(p) >= 5:
                seq_len, offset, line_blen, line_len = int(p[1]), int(p[2]), int(p[3]), int(p[4])
                if seq_len < 0 or offset < 0 or line_blen <= 0 or line_len < line_blen or line_len > line_blen + 2:
                    raise ValueError(f"Malformed .fai entry for {p[0]}: {p[1:5]}")
                self._idx[p[0]] = (seq_len, offset, line_blen, line_len)

    def _resolve_entry(self, ref_name: str) -> Optional[Tuple[int, int, int, int]]:
        entry = self._idx.get(ref_name)
        if entry is None:
            alt = ref_name[3:] if ref_name.lower().startswith("chr") else f"chr{ref_name}"
            entry = self._idx.get(alt)
        return entry

    def byte_span(self, ref_name: str, start0: int, length: int) -> int:
        """Return exact disk byte span (including FASTA newlines) for `[start0, start0 + length)`."""
        entry = self._resolve_entry(ref_name)
        if entry is None or start0 < 0 or length <= 0:
            return -1
        seq_len, offset, line_blen, line_len = entry
        if start0 >= seq_len:
            return 0
        e0 = min(seq_len, start0 + length)
        byte_start = offset + (start0 // line_blen) * line_len + (start0 % line_blen)
        byte_end = offset + ((e0 - 1) // line_blen) * line_len + ((e0 - 1) % line_blen) + 1
        return max(0, byte_end - byte_start)

    def fetch(self, ref_name: str, start0: int, length: int) -> Optional[str]:
        entry = self._resolve_entry(ref_name)
        if entry is None or start0 < 0 or length <= 0:
            return None
        seq_len, offset, line_blen, line_len = entry
        if start0 >= seq_len:
            return ""
        e0 = min(seq_len, start0 + length)
        byte_start = offset + (start0 // line_blen) * line_len + (start0 % line_blen)
        byte_end = offset + ((e0 - 1) // line_blen) * line_len + ((e0 - 1) % line_blen) + 1
        n_read = byte_end - byte_start
        if n_read < 0 or n_read > MAX_FAI_FETCH_BYTES:
            raise ValueError(f"FASTA reference fetch exceeds {MAX_FAI_FETCH_BYTES} B cap: {n_read}")
        with self._fa.open("rb") as f:
            f.seek(byte_start)
            raw = f.read(n_read)
        return raw.decode("ascii", errors="ignore").replace("\n", "").replace("\r", "").upper()

    def md5_span(self, ref_name: str, start0: int, length: int) -> Optional[bytes]:
        """Compute O(1)-RAM streaming MD5 over `[start0, min(seq_len, start0 + length))` in bounded chunks."""
        entry = self._resolve_entry(ref_name)
        if entry is None or start0 < 0 or length <= 0:
            return None
        seq_len, offset, line_blen, line_len = entry
        if start0 >= seq_len or length > MAX_CRAM_CONTAINER_FAI_MD5_BYTES:
            return None
        end_all = min(seq_len, start0 + length)
        h = hashlib.md5()
        chunk_bases = 4 * 1024 * 1024
        with self._fa.open("rb") as f:
            cur = start0
            while cur < end_all:
                e0 = min(end_all, cur + chunk_bases)
                b_start = offset + (cur // line_blen) * line_len + (cur % line_blen)
                b_end = offset + ((e0 - 1) // line_blen) * line_len + ((e0 - 1) % line_blen) + 1
                n_read = b_end - b_start
                if n_read < 0 or n_read > MAX_FAI_FETCH_BYTES:
                    raise ValueError(f"FASTA md5 chunk exceeds {MAX_FAI_FETCH_BYTES} B cap: {n_read}")
                f.seek(b_start)
                raw = f.read(n_read)
                bases = raw.replace(b"\n", b"").replace(b"\r", b"").upper()
                if len(bases) != (e0 - cur):
                    return None
                h.update(bases)
                cur = e0
        return h.digest()


def decode_cram_container_reads(
    container: CramContainer,
    ref_to_chr: Dict[int, int],
    *,
    rcrs_seq: Optional[str] = None,
    ref_names: Optional[Dict[int, str]] = None,
    fai_reader: Optional[FaiReferenceReader] = None,
) -> Iterator[DecodedCramRead]:
    """Decode aligned reads from one CRAM v3.0/3.1 container with fail-closed spec & reference checks."""
    if container.is_eof or not container.blocks:
        return
    comp_blk = next((b for b in container.blocks if b.content_type == 1), None)
    if comp_blk is None:
        return
    if len(comp_blk.raw_data) > MAX_CRAM_COMP_HEADER_BYTES:
        raise ValueError(f"CRAM compression header exceeds {MAX_CRAM_COMP_HEADER_BYTES} B cap")
    sm_bytes, ap_delta, preserve_rn, td_entries, ds_map, tag_map = _parse_compression_header(comp_blk.raw_data)
    sub_lut = _decode_sub_matrix(sm_bytes)

    i = 0
    blks = container.blocks
    n_blks = len(blks)
    byte_budget = [0]
    huff_cache: Dict[int, Callable[[_BitReader], int]] = {}
    bal_cache: Dict[int, Tuple[int, bytes, int, bytes]] = {}
    huff_sym_budget = [0]
    container_records = 0
    container_bases = 0
    container_feats = 0
    container_tags = 0
    container_fai_bytes = 0
    container_fai_md5_bytes = 0
    container_fai_calls = 0
    while i < n_blks:
        if blks[i].content_type != 2:
            i += 1
            continue
        sh = blks[i].raw_data
        off = 0
        s_ref_id, off = read_itf8(sh, off)
        s_start, off = read_itf8(sh, off)
        s_span, off = read_itf8(sh, off)
        s_nrec, off = read_itf8(sh, off)
        _, off = read_ltf8(sh, off)
        s_nblk, off = read_itf8(sh, off)
        n_cids, off = read_itf8(sh, off)
        if s_span < 0:
            raise ValueError(f"Negative CRAM slice alignment span: {s_span}")
        if s_nblk < 0 or i + 1 + s_nblk > n_blks:
            raise ValueError(f"Invalid CRAM slice block count: {s_nblk}")
        if n_cids < 0 or n_cids > 4096:
            raise ValueError(f"Invalid CRAM slice content_id count: {n_cids}")
        for _ in range(n_cids):
            _, off = read_itf8(sh, off)
        emb_ref_cid, off = read_itf8(sh, off)
        if off + 16 > len(sh):
            raise EOFError("Truncated CRAM slice header reference_md5")
        ref_md5 = sh[off : off + 16]
        if s_nrec < 0 or s_nrec > MAX_CRAM_RECORDS_PER_SLICE:
            raise ValueError(f"Unreasonable CRAM slice record count: {s_nrec}")
        container_records += s_nrec
        if container_records > MAX_CRAM_RECORDS_PER_SLICE:
            raise ValueError(f"CRAM container cumulative record count exceeds {MAX_CRAM_RECORDS_PER_SLICE} cap")

        slice_blocks = blks[i + 1 : i + 1 + s_nblk]
        i += 1 + s_nblk
        if s_ref_id == -1 or (s_ref_id >= 0 and s_ref_id not in ref_to_chr):
            continue
        if s_nrec == 0:
            continue

        core_blk = next((b for b in slice_blocks if b.content_type == 5), None)
        core_br = _BitReader(core_blk.raw_data if core_blk else b"")
        exts: Dict[int, _ExtReader] = {
            b.content_id: _ExtReader(b.raw_data) for b in slice_blocks if b.content_type == 4
        }
        emb_ref: Optional[str] = None
        if emb_ref_cid >= 0 and emb_ref_cid in exts:
            emb_ref = exts[emb_ref_cid].data.decode("ascii", errors="ignore").upper()

        # Fetch single-reference slice from .fai once when exact disk byte span fits <= MAX_FAI_FETCH_BYTES & container budget
        slice_fai_ref: Optional[str] = None
        if (
            emb_ref is None
            and s_ref_id >= 0
            and ref_to_chr.get(s_ref_id, 0) != 25
            and fai_reader is not None
            and ref_names
            and s_ref_id in ref_names
            and s_start >= 1
            and s_span > 0
        ):
            b_span = fai_reader.byte_span(ref_names[s_ref_id], s_start - 1, s_span)
            if 0 < b_span <= MAX_FAI_FETCH_BYTES:
                container_fai_calls += 1
                container_fai_bytes += b_span
                if container_fai_calls > 65_536 or container_fai_bytes > MAX_CRAM_SLICE_TOTAL_BYTES:
                    raise ValueError(f"CRAM container cumulative FAI fetch budget exceeded ({container_fai_bytes} B)")
                slice_fai_ref = fai_reader.fetch(ref_names[s_ref_id], s_start - 1, s_span)

        # CRAM v3.0/3.1 §8.6 & §11: verify non-zero 16-byte reference_md5 fail-closed on every active single-ref slice
        if s_ref_id >= 0 and ref_md5 != (b"\x00" * 16):
            actual_md5: Optional[bytes] = None
            has_ref_source = False
            if s_span == 0 or s_start < 1:
                raise ValueError(f"Invalid CRAM slice bounds (start={s_start}, span={s_span}) with non-zero reference_md5")
            if emb_ref is not None:
                has_ref_source = True
                if len(emb_ref) >= s_span:
                    actual_md5 = hashlib.md5(emb_ref[:s_span].encode("ascii")).digest()
            elif ref_to_chr.get(s_ref_id, 0) == 25 and rcrs_seq is not None:
                has_ref_source = True
                s0_idx = s_start - 1
                if 0 <= s0_idx < len(rcrs_seq):
                    actual_md5 = hashlib.md5(rcrs_seq[s0_idx : min(len(rcrs_seq), s0_idx + s_span)].encode("ascii")).digest()
            elif slice_fai_ref is not None:
                has_ref_source = True
                actual_md5 = hashlib.md5(slice_fai_ref[:s_span].encode("ascii")).digest()
            elif fai_reader is not None and ref_names and s_ref_id in ref_names:
                has_ref_source = True
                md5_b = fai_reader.byte_span(ref_names[s_ref_id], s_start - 1, s_span)
                if md5_b < 0:
                    raise ValueError(f"CRAM slice reference contig {ref_names[s_ref_id]!r} missing from .fai")
                container_fai_md5_bytes += md5_b
                if container_fai_md5_bytes > MAX_CRAM_CONTAINER_FAI_MD5_BYTES:
                    raise ValueError(f"CRAM container cumulative FAI MD5 budget exceeded ({container_fai_md5_bytes} B)")
                actual_md5 = fai_reader.md5_span(ref_names[s_ref_id], s_start - 1, s_span)
            if has_ref_source and actual_md5 != ref_md5:
                raise ValueError(
                    f"CRAM slice reference MD5 mismatch on ref_id={s_ref_id} start={s_start} span={s_span} "
                    "(wrong reference FASTA build or non-rCRS chrM)"
                )

        dec_int = lambda k, default=0: (
            _make_int_decoder(ds_map[k][0], ds_map[k][1], core_br, exts, huff_cache, huff_sym_budget) if k in ds_map else (lambda: default)
        )
        dec_byte = lambda k: (
            _make_byte_decoder(ds_map[k][0], ds_map[k][1], core_br, exts, huff_cache, huff_sym_budget) if k in ds_map else None
        )
        dec_bytes = lambda k: (
            _make_bytes_decoder(ds_map[k][0], ds_map[k][1], core_br, exts, byte_budget, huff_cache, huff_sym_budget, bal_cache)
            if k in ds_map
            else None
        )

        def _req_dec(fn, name: str):
            if fn is None:
                raise ValueError(f"Missing required CRAM data series '{name}' in compression header")
            return fn

        bf_fn, cf_fn, ri_fn, rl_fn = dec_int(b"BF"), dec_int(b"CF"), dec_int(b"RI", s_ref_id), dec_int(b"RL")
        ap_fn, mq_fn, fn_fn, fp_fn = dec_int(b"AP"), dec_int(b"MQ", 60), dec_int(b"FN"), dec_int(b"FP")
        rg_fn = dec_int(b"RG") if b"RG" in ds_map else None
        rn_fn = dec_bytes(b"RN")
        mf_fn = dec_int(b"MF") if b"MF" in ds_map else None
        ns_fn = dec_int(b"NS") if b"NS" in ds_map else None
        np_fn = dec_int(b"NP") if b"NP" in ds_map else None
        ts_fn = dec_int(b"TS") if b"TS" in ds_map else None
        nf_fn = dec_int(b"NF") if b"NF" in ds_map else None
        tl_fn = dec_int(b"TL") if b"TL" in ds_map else None
        tag_decoders: Dict[int, Callable[[], bytes]] = {}

        def _get_tag_decoder(tk: int) -> Callable[[], bytes]:
            td = tag_decoders.get(tk)
            if td is not None:
                return td
            spec = tag_map.get(tk)
            if spec is None:
                raise ValueError(f"Missing CRAM tag decoder for key 0x{tk:06x}")
            td = _make_bytes_decoder(spec[0], spec[1], core_br, exts, byte_budget, huff_cache, huff_sym_budget, bal_cache)
            tag_decoders[tk] = td
            return td
        hc_fn, pd_fn = dec_int(b"HC"), dec_int(b"PD")
        fc_fn, ba_fn, qs_fn, bs_fn = dec_byte(b"FC"), dec_byte(b"BA"), dec_byte(b"QS"), dec_byte(b"BS")
        dl_fn, rs_fn, sc_fn, in_fn, bb_fn = dec_int(b"DL"), dec_int(b"RS"), dec_bytes(b"SC"), dec_bytes(b"IN"), dec_bytes(b"BB")
        qq_fn = dec_bytes(b"QQ")

        prev_pos = s_start
        for _ in range(s_nrec):
            bf = bf_fn()
            cf = cf_fn()
            rid = ri_fn() if s_ref_id == -2 else s_ref_id
            rl = rl_fn()
            if rl < 0 or rl > MAX_CRAM_READ_LENGTH:
                raise ValueError(f"Invalid CRAM read length: {rl}")
            container_bases += rl
            if container_bases > MAX_CRAM_SLICE_TOTAL_BASES:
                raise ValueError(f"CRAM container cumulative read bases exceed {MAX_CRAM_SLICE_TOTAL_BASES} cap")
            ap_v = ap_fn()
            pos1 = (prev_pos + ap_v) if ap_delta else ap_v
            prev_pos = pos1
            if rg_fn is not None:
                rg_fn()
            if preserve_rn and rn_fn is not None:
                rn_fn()
            if (cf & 0x02) != 0:
                if mf_fn is not None:
                    mf_fn()
                if not preserve_rn and rn_fn is not None:
                    rn_fn()
                if ns_fn is not None:
                    ns_fn()
                if np_fn is not None:
                    np_fn()
                if ts_fn is not None:
                    ts_fn()
            elif (cf & 0x04) != 0 and nf_fn is not None:
                nf_fn()
            if tl_fn is not None:
                tl_idx = tl_fn()
                if tl_idx < 0 or tl_idx >= len(td_entries):
                    raise ValueError(f"CRAM TL index out of bounds: {tl_idx}")
                t_keys = td_entries[tl_idx]
                container_tags += len(t_keys)
                if container_tags > MAX_CRAM_SLICE_TOTAL_TAGS:
                    raise ValueError(f"CRAM container cumulative tags exceed {MAX_CRAM_SLICE_TOTAL_TAGS} cap")
                for t_key in t_keys:
                    _get_tag_decoder(t_key)()
            if (bf & 0x04) != 0:
                if (cf & 0x08) == 0 and ba_fn is not None:
                    for _ in range(rl):
                        ba_fn()
                if (cf & 0x01) != 0 and qs_fn is not None:
                    for _ in range(rl):
                        qs_fn()
                continue

            n_feat = fn_fn()
            if n_feat < 0 or n_feat > MAX_CRAM_FEATURES_PER_READ:
                raise ValueError(f"Invalid CRAM read feature count: {n_feat}")
            container_feats += n_feat
            if container_feats > MAX_CRAM_SLICE_TOTAL_FEATURES:
                raise ValueError(f"CRAM container cumulative features exceed {MAX_CRAM_SLICE_TOTAL_FEATURES} cap")
            feats: List[Tuple[int, int, object]] = []
            fpos = 0
            extra_ref_span = 0
            for _ in range(n_feat):
                fc = _req_dec(fc_fn, "FC")()
                fpos += fp_fn()
                ch = chr(fc)
                if ch == "B":
                    feats.append((fpos, fc, (chr(_req_dec(ba_fn, "BA")()), _req_dec(qs_fn, "QS")())))
                elif ch == "X":
                    feats.append((fpos, fc, _req_dec(bs_fn, "BS")()))
                elif ch == "Q":
                    feats.append((fpos, fc, _req_dec(qs_fn, "QS")()))
                elif ch == "b":
                    feats.append((fpos, fc, _req_dec(bb_fn, "BB")().decode("ascii", errors="ignore").upper()))
                elif ch == "q":
                    feats.append((fpos, fc, _req_dec(qq_fn, "QQ")()))
                elif ch == "D":
                    dv = dl_fn()
                    if dv < 0 or dv > MAX_CRAM_READ_LENGTH:
                        raise ValueError(f"Invalid CRAM deletion length: {dv}")
                    extra_ref_span += dv
                    feats.append((fpos, fc, dv))
                elif ch == "N":
                    nv = rs_fn()
                    if nv < 0 or nv > MAX_CRAM_READ_LENGTH:
                        raise ValueError(f"Invalid CRAM ref-skip length: {nv}")
                    extra_ref_span += nv
                    feats.append((fpos, fc, nv))
                elif ch == "I":
                    feats.append((fpos, fc, _req_dec(in_fn, "IN")().decode("ascii", errors="ignore").upper()))
                elif ch == "i":
                    feats.append((fpos, fc, chr(_req_dec(ba_fn, "BA")()).upper()))
                elif ch == "S":
                    feats.append((fpos, fc, _req_dec(sc_fn, "SC")().decode("ascii", errors="ignore").upper()))
                elif ch == "H":
                    feats.append((fpos, fc, hc_fn()))
                elif ch == "P":
                    feats.append((fpos, fc, pd_fn()))
                else:
                    raise ValueError(f"Unsupported CRAM read feature code '{ch}' ({fc})")

            mapq = mq_fn()
            preserve_qs = (cf & 0x01) != 0 and qs_fn is not None
            if preserve_qs:
                qual_arr = bytearray(qs_fn() & 0xFF for _ in range(rl))
            else:
                # CRAM v3.0/3.1: unstored qualities are missing (0xFF / 255), never fabricated Phred 35
                qual_arr = bytearray([255] * rl)

            chrom = ref_to_chr.get(rid, 0)
            if chrom == 0 or rl <= 0:
                continue
            if (cf & 0x08) != 0:
                yield DecodedCramRead(
                    chrom=chrom, pos0=pos1 - 1, mapq=mapq, flag=bf,
                    seq="N" * rl, qual=bytes([255] * rl), cigar_ops=((0, rl),), ref_bases=None,
                )
                continue

            # Zero-copy (ref_buf, ref_base0) reference window: O(rl) per read, never O(s_nrec * len(ref))
            ref_buf: Optional[str] = None
            ref_base0 = 0
            ref_offset0 = pos1 - 1
            if emb_ref is not None:
                rel0 = ref_offset0 - (s_start - 1)
                if 0 <= rel0 < len(emb_ref):
                    ref_buf, ref_base0 = emb_ref, rel0
            elif chrom == 25 and rcrs_seq is not None:
                if 0 <= ref_offset0 < len(rcrs_seq):
                    ref_buf, ref_base0 = rcrs_seq, ref_offset0
            elif slice_fai_ref is not None:
                rel0 = ref_offset0 - (s_start - 1)
                if 0 <= rel0 < len(slice_fai_ref):
                    ref_buf, ref_base0 = slice_fai_ref, rel0
            elif ref_offset0 >= 0 and not (s_ref_id >= 0 and s_span == 0) and fai_reader is not None and ref_names and rid in ref_names:
                need_span = rl + extra_ref_span
                req_b = fai_reader.byte_span(ref_names[rid], ref_offset0, need_span)
                if req_b > 0:
                    container_fai_calls += 1
                    container_fai_bytes += req_b
                    if container_fai_calls > 65_536 or container_fai_bytes > MAX_CRAM_SLICE_TOTAL_BYTES:
                        raise ValueError(f"CRAM container cumulative FAI fetch budget exceeded ({container_fai_bytes} B / {container_fai_calls} calls)")
                    ref_buf = fai_reader.fetch(ref_names[rid], ref_offset0, need_span)
                    ref_base0 = 0
            ref_buf_len = len(ref_buf) if ref_buf is not None else 0

            seq_chars: List[Optional[str]] = [None] * rl
            ref_chars: List[Optional[str]] = [None] * rl
            cigar_ops: List[Tuple[int, int]] = []
            q_cur, r_cur = 0, 0
            needs_ref = False

            def _fill_ref_match(target_q: int) -> None:
                nonlocal q_cur, r_cur, needs_ref
                if target_q <= q_cur:
                    return
                run = target_q - q_cur
                rb_off = ref_base0 + r_cur
                if ref_buf is None or rb_off + run > ref_buf_len:
                    needs_ref = True
                else:
                    for k in range(run):
                        rb = ref_buf[rb_off + k]
                        seq_chars[q_cur + k] = rb
                        ref_chars[q_cur + k] = rb
                cigar_ops.append((0, run))
                q_cur += run
                r_cur += run

            for fpos1, fc, fval in feats:
                ch = chr(fc)
                target_q = fpos1 - 1
                if target_q < 0 or target_q > rl:
                    raise ValueError(f"CRAM feature position out of read bounds: {fpos1} (rl={rl})")
                _fill_ref_match(target_q)
                if ch == "B":
                    base_c, q_v = fval  # type: ignore[misc]
                    if not (0 <= int(q_v) <= 255):
                        raise ValueError(f"CRAM quality byte out of range: {q_v}")
                    if q_cur < rl:
                        seq_chars[q_cur] = base_c.upper()
                        if not preserve_qs:
                            qual_arr[q_cur] = int(q_v)
                        if ref_buf is not None and ref_base0 + r_cur < ref_buf_len:
                            ref_chars[q_cur] = ref_buf[ref_base0 + r_cur]
                        cigar_ops.append((0, 1))
                        q_cur += 1
                        r_cur += 1
                elif ch == "X":
                    if ref_buf is None or ref_base0 + r_cur >= ref_buf_len:
                        needs_ref = True
                    elif q_cur < rl:
                        rb = ref_buf[ref_base0 + r_cur]
                        seq_chars[q_cur] = sub_lut.get(rb, sub_lut["N"])[int(fval) & 3]
                        ref_chars[q_cur] = rb
                        cigar_ops.append((0, 1))
                        q_cur += 1
                        r_cur += 1
                elif ch == "Q":
                    qv_i = int(fval)
                    if not (0 <= qv_i <= 255):
                        raise ValueError(f"CRAM Q feature quality out of range: {qv_i}")
                    if not preserve_qs and target_q < rl:
                        qual_arr[target_q] = qv_i
                elif ch == "b":
                    s_val = str(fval)
                    for k, bc in enumerate(s_val):
                        if q_cur + k < rl:
                            seq_chars[q_cur + k] = bc
                            if ref_buf is not None and ref_base0 + r_cur + k < ref_buf_len:
                                ref_chars[q_cur + k] = ref_buf[ref_base0 + r_cur + k]
                    cigar_ops.append((0, len(s_val)))
                    q_cur += len(s_val)
                    r_cur += len(s_val)
                elif ch == "q":
                    qb = bytes(fval)  # type: ignore[arg-type]
                    if not preserve_qs:
                        for k, qv in enumerate(qb):
                            if target_q + k < rl:
                                qual_arr[target_q + k] = qv
                elif ch == "D":
                    cigar_ops.append((2, int(fval)))
                    r_cur += int(fval)
                elif ch == "N":
                    cigar_ops.append((3, int(fval)))
                    r_cur += int(fval)
                elif ch in ("I", "i"):
                    s_val = str(fval)
                    for k, bc in enumerate(s_val):
                        if q_cur + k < rl:
                            seq_chars[q_cur + k] = bc
                    cigar_ops.append((1, len(s_val)))
                    q_cur += len(s_val)
                elif ch == "S":
                    s_val = str(fval)
                    for k, bc in enumerate(s_val):
                        if q_cur + k < rl:
                            seq_chars[q_cur + k] = bc
                    cigar_ops.append((4, len(s_val)))
                    q_cur += len(s_val)
            _fill_ref_match(rl)
            if needs_ref or any(c is None for c in seq_chars):
                raise MissingCramReferenceError(
                    f"CRAM slice ref_id={rid} pos={pos1} requires external reference FASTA "
                    "(supply --ref-fasta with .fai or use an embedded-reference CRAM)"
                )
            # SAM/BAM §1.4: if CF & 0x01 == 0 left any base unstored (255), fail closed uniformly for the entire read
            # so mismatch-only quality capture never creates 100% mismatch-only bias in PMD or pileup calling
            if not preserve_qs and 255 in qual_arr:
                qual_arr = bytearray([255] * rl)

            merged_cig: List[Tuple[int, int]] = []
            for op, ln in cigar_ops:
                if merged_cig and merged_cig[-1][0] == op:
                    merged_cig[-1] = (op, merged_cig[-1][1] + ln)
                elif ln > 0:
                    merged_cig.append((op, ln))

            yield DecodedCramRead(
                chrom=chrom,
                pos0=pos1 - 1,
                mapq=mapq,
                flag=bf,
                seq="".join(c or "N" for c in seq_chars),
                qual=bytes(qual_arr),
                cigar_ops=tuple(merged_cig),
                ref_bases=tuple(ref_chars) if ref_buf is not None else None,
            )


def _pack_cram_block(method: int, ctype: int, cid: int, raw: bytes) -> bytes:
    if method == 0:
        cdata = raw
    elif method == 1:
        cdata = zlib.compress(raw, level=6, wbits=16 + zlib.MAX_WBITS)
    elif method == 2:
        cdata = bz2.compress(raw)
    elif method == 3:
        cdata = lzma.compress(raw)
    else:
        cdata = raw
    body = bytes([method, ctype]) + encode_itf8(cid) + encode_itf8(len(cdata)) + encode_itf8(len(raw)) + cdata
    return body + struct.pack("<I", zlib.crc32(body) & 0xFFFFFFFF)


def _pack_cram_container(ref_id: int, start1: int, span: int, nrec: int, blocks: Sequence[bytes]) -> bytes:
    payload = b"".join(blocks)
    hdr = (
        struct.pack("<i", len(payload))
        + encode_itf8(ref_id)
        + encode_itf8(start1)
        + encode_itf8(span)
        + encode_itf8(nrec)
        + encode_ltf8(0)
        + encode_ltf8(0)
        + encode_itf8(len(blocks))
        + encode_itf8(0)
    )
    return hdr + struct.pack("<I", zlib.crc32(hdr) & 0xFFFFFFFF) + payload


def build_synthetic_cram_v30(
    sq_entries: Sequence[Tuple[str, int]],
    ref_id: int,
    slice_start1: int,
    embedded_ref: Optional[str],
    records: Sequence[Tuple[int, int, int, str, int]],
    *,
    minor: int = 0,
    block_method: int = 1,
    omit_embedded_ref_block: bool = False,
    preserve_rn: bool = True,
    preserve_qual: bool = True,
    include_core_tl_tags: bool = False,
    force_bad_md5: bool = False,
) -> Tuple[bytes, bytes]:
    """Build a valid CRAM v3.0/3.1 byte stream + gzipped `.crai` for deterministic `--self-test`."""
    fdef = b"CRAM" + bytes([3, minor]) + b"ohge-selftest".ljust(20, b"\x00")
    sam_txt = ("@HD\tVN:1.6\n" + "".join(f"@SQ\tSN:{n}\tLN:{ln}\n" for n, ln in sq_entries)).encode("utf-8")
    c0 = _pack_cram_container(0, 0, 0, 0, [_pack_cram_block(block_method, 0, 0, struct.pack("<I", len(sam_txt)) + sam_txt)])

    td_raw = b"\x00MDZ\x00" if include_core_tl_tags else b"\x00"
    p_body = (
        encode_itf8(4)
        + b"SM" + _DEFAULT_SUB_MATRIX
        + b"AP\x00"
        + b"RN" + (b"\x01" if preserve_rn else b"\x00")
        + b"TD" + encode_itf8(len(td_raw)) + td_raw
    )
    p_map = encode_itf8(len(p_body)) + p_body
    ext_specs = [
        (b"BF", 10), (b"CF", 11), (b"RL", 12), (b"AP", 13), (b"MQ", 14),
        (b"FC", 16), (b"FP", 17), (b"BA", 18), (b"QS", 19),
    ]
    if not include_core_tl_tags:
        ext_specs.append((b"FN", 15))
    # +1 unused DL external series +1 empty Huffman RS series (htslib pattern) + optional RN + optional TL/FN-in-CORE
    n_ds = len(ext_specs) + 2 + (1 if preserve_rn else 0) + (2 if include_core_tl_tags else 0)
    d_body = bytearray(encode_itf8(n_ds))
    for k, cid in ext_specs:
        par = encode_itf8(cid)
        d_body.extend(k + encode_itf8(1) + encode_itf8(len(par)) + par)
    dl_par = encode_itf8(99)
    d_body.extend(b"DL" + encode_itf8(1) + encode_itf8(len(dl_par)) + dl_par)
    d_body.extend(b"RS" + encode_itf8(3) + encode_itf8(2) + b"\x00\x00")  # empty Huffman n_sym=0
    if preserve_rn:
        if include_core_tl_tags:
            # BYTE_ARRAY_LEN with length BETA(0, 4) in CORE + value EXTERNAL(21) so skipping RN desyncs CORE!
            l_par = encode_itf8(0) + encode_itf8(4)
            v_par = encode_itf8(21)
            rn_par = encode_itf8(6) + encode_itf8(len(l_par)) + l_par + encode_itf8(1) + encode_itf8(len(v_par)) + v_par
            d_body.extend(b"RN" + encode_itf8(4) + encode_itf8(len(rn_par)) + rn_par)
        else:
            rn_par = b"\x00" + encode_itf8(21)
            d_body.extend(b"RN" + encode_itf8(5) + encode_itf8(len(rn_par)) + rn_par)
    if include_core_tl_tags:
        # TL in CORE (1-bit Huffman: sym 0->0, sym 1->1) immediately followed by FN in CORE (BETA 4-bit)
        tl_par = encode_itf8(2) + encode_itf8(0) + encode_itf8(1) + encode_itf8(2) + encode_itf8(1) + encode_itf8(1)
        d_body.extend(b"TL" + encode_itf8(3) + encode_itf8(len(tl_par)) + tl_par)
        fn_par = encode_itf8(0) + encode_itf8(4)
        d_body.extend(b"FN" + encode_itf8(6) + encode_itf8(len(fn_par)) + fn_par)
    d_map = encode_itf8(len(d_body)) + bytes(d_body)

    if include_core_tl_tags:
        mdz_key = (ord("M") << 16) | (ord("D") << 8) | ord("Z")
        t_par = b"\x00" + encode_itf8(22)
        t_body = encode_itf8(1) + encode_itf8(mdz_key) + encode_itf8(5) + encode_itf8(len(t_par)) + t_par
        t_map = encode_itf8(len(t_body)) + t_body
    else:
        t_map = encode_itf8(1) + encode_itf8(0)
    comp_hdr_blk = _pack_cram_block(block_method, 1, 0, p_map + d_map + t_map)

    ext_bufs: Dict[int, bytearray] = {cid: bytearray() for _, cid in ext_specs}
    rn_buf = bytearray()
    mdz_buf = bytearray()
    core_bits: List[int] = []
    max_end = slice_start1
    for rec_i, (pos1, mapq, flag, seq, bq) in enumerate(records):
        ext_bufs[10].extend(encode_itf8(flag))
        ext_bufs[11].extend(encode_itf8(0x01 if preserve_qual else 0x00))
        ext_bufs[12].extend(encode_itf8(len(seq)))
        ext_bufs[13].extend(encode_itf8(pos1))
        ext_bufs[14].extend(encode_itf8(mapq))
        if preserve_rn:
            rname = f"r{rec_i}".encode("ascii")
            if include_core_tl_tags:
                for shift in range(3, -1, -1):
                    core_bits.append((len(rname) >> shift) & 1)
                rn_buf.extend(rname)
            else:
                rn_buf.extend(rname + b"\x00")
        if include_core_tl_tags:
            has_tag = 1 if (rec_i % 2 == 1) else 0
            core_bits.append(has_tag)
            if has_tag:
                mdz_buf.extend(f"{len(seq)}\x00".encode("ascii"))
        diffs: List[Tuple[int, str]] = []
        for idx, ch in enumerate(seq):
            rel = (pos1 - slice_start1) + idx
            if embedded_ref is None or rel < 0 or rel >= len(embedded_ref) or embedded_ref[rel] != ch:
                diffs.append((idx + 1, ch))
        if include_core_tl_tags:
            assert len(diffs) < 16
            for shift in range(3, -1, -1):
                core_bits.append((len(diffs) >> shift) & 1)
        else:
            ext_bufs[15].extend(encode_itf8(len(diffs)))
        prev_fp = 0
        for fp1, ch in diffs:
            ext_bufs[16].append(ord("B"))
            ext_bufs[17].extend(encode_itf8(fp1 - prev_fp))
            prev_fp = fp1
            ext_bufs[18].append(ord(ch))
            ext_bufs[19].append(bq)
        if preserve_qual:
            ext_bufs[19].extend(bytes([bq] * len(seq)))
        max_end = max(max_end, pos1 + len(seq))

    core_bytes = bytearray((len(core_bits) + 7) // 8)
    for bi, bit in enumerate(core_bits):
        if bit:
            core_bytes[bi >> 3] |= 1 << (7 - (bi & 7))
    slice_data_blks = [_pack_cram_block(block_method, 5, 0, bytes(core_bytes))]
    cids = [0]
    for _, cid in ext_specs:
        slice_data_blks.append(_pack_cram_block(block_method, 4, cid, bytes(ext_bufs[cid])))
        cids.append(cid)
    if preserve_rn:
        slice_data_blks.append(_pack_cram_block(block_method, 4, 21, bytes(rn_buf)))
        cids.append(21)
    if include_core_tl_tags:
        slice_data_blks.append(_pack_cram_block(block_method, 4, 22, bytes(mdz_buf)))
        cids.append(22)
    emb_cid = -1
    if embedded_ref is not None and not omit_embedded_ref_block:
        emb_cid = 20
        slice_data_blks.append(_pack_cram_block(block_method, 4, emb_cid, embedded_ref.encode("ascii")))
        cids.append(emb_cid)

    span = max(1, max_end - slice_start1)
    if force_bad_md5:
        ref_md5 = b"\xDE\xAD\xBE\xEF" * 4
    elif embedded_ref is not None and len(embedded_ref) >= span:
        ref_md5 = hashlib.md5(embedded_ref[:span].encode("ascii")).digest()
    else:
        ref_md5 = b"\x00" * 16
    sh_body = (
        encode_itf8(ref_id) + encode_itf8(slice_start1) + encode_itf8(span) + encode_itf8(len(records))
        + encode_ltf8(0) + encode_itf8(len(slice_data_blks)) + encode_itf8(len(cids))
        + b"".join(encode_itf8(c) for c in cids) + encode_itf8(emb_cid) + ref_md5
    )
    sh_blk = _pack_cram_block(block_method, 2, 0, sh_body)
    c1 = _pack_cram_container(ref_id, slice_start1, span, len(records), [comp_hdr_blk, sh_blk, *slice_data_blks])
    eof_c = _pack_cram_container(-1, 4542278, 0, 0, [])

    c1_offset = len(fdef) + len(c0)
    slice_offset = len(comp_hdr_blk)
    slice_size = len(sh_blk) + sum(len(b) for b in slice_data_blks)
    crai_tsv = f"{ref_id}\t{slice_start1}\t{span}\t{c1_offset}\t{slice_offset}\t{slice_size}\n".encode("ascii")
    return fdef + c0 + c1 + eof_c, zlib.compress(crai_tsv, level=6, wbits=16 + zlib.MAX_WBITS)


def run_self_test() -> None:
    """Pure-stdlib deterministic self-test for CRAM v3.0/3.1, BGZF .crai, codecs, MD5, and security bounds."""
    def _norm(name: str) -> int:
        low = name.strip().lower()
        s = low[3:] if low.startswith("chr") else low
        if s.isdigit() and 1 <= int(s) <= 22:
            return int(s)
        if s == "y":
            return 24
        if s in ("m", "mt"):
            return 25
        return 0

    # 1. Multi-member BGZF .crai + multi-entry span coalescing + 0-byte CRAM block spec §5
    m1 = zlib.compress(b"0\t1\t1000\t100\t50\t200\n0\t1001\t1000\t400\t50\t200\n", 6, wbits=16 + zlib.MAX_WBITS)
    m2 = zlib.compress(b"1\t1\t1000\t900\t50\t500000\n2\t1\t1000\t600000\t50\t200\n", 6, wbits=16 + zlib.MAX_WBITS)
    ents = parse_crai_index(m1 + m2)
    assert len(ents) == 4 and ents[3].ref_id == 2
    spans = compute_crai_target_spans(ents, [0, 2], coalesce_gap=1024)
    assert spans == [(100, 899), (600000, None)], spans
    for m_empty in (0, 1, 2, 3):
        assert _decompress_cram_block(m_empty, 5, b"", 0) == b""

    # 2. CRAM v3.0/3.1 raw/gzip/bzip2/lzma with RN-in-CORE + TD/TL-Huffman + FN-in-CORE + empty Huffman RS + ref_md5
    emb_ref = "A" * 10 + "CGATCGATCGATCG" + "G" * 10
    recs = [(100, 40, 0, "TGATCGATCGATCA", 35), (100, 40, 0, "CGATCGATCGATCG", 35)]
    for minor, method in ((0, 0), (0, 1), (0, 2), (1, 3)):
        cb, _ = build_synthetic_cram_v30(
            [("chr1", 100_000), ("chrX", 100_000), ("chrY", 60_000_000), ("chrM", 16569), ("MT_yoruba", 16571)],
            0, 90, emb_ref, recs, minor=minor, block_method=method, preserve_rn=True, include_core_tl_tags=True,
        )
        bio = io.BytesIO(cb)
        assert parse_cram_file_definition(bio.read(26))[:2] == (3, minor)
        c0 = read_cram_container(bio)
        c1 = read_cram_container(bio)
        assert c0 is not None and c1 is not None
        rmap = parse_cram_sam_header_targets(c0, _norm)
        assert rmap == {0: 1, 2: 24, 3: 25}, rmap
        decoded = list(decode_cram_container_reads(c1, rmap))
        assert len(decoded) == 2 and decoded[0].seq == "TGATCGATCGATCA" and decoded[1].seq == "CGATCGATCGATCG"
        assert decoded[0].qual == bytes([35] * 14)

    # 3. Non-16569 chrM excluded; CF & 0x01 == 0 with mismatch B-feature resets entire read to 255 (no mismatch-only bias!)
    cb_noq, _ = build_synthetic_cram_v30(
        [("chr1", 100_000), ("chrM", 16571)], 0, 90, emb_ref, [(100, 40, 0, "TGATCGATCGATCA", 35)],
        block_method=0, preserve_qual=False,
    )
    bio_q = io.BytesIO(cb_noq)
    parse_cram_file_definition(bio_q.read(26))
    c0_q = read_cram_container(bio_q)
    c1_q = read_cram_container(bio_q)
    assert c0_q is not None and c1_q is not None
    rmap_q = parse_cram_sam_header_targets(c0_q, _norm)
    assert 1 not in rmap_q, "16571 bp Yoruban chrM must not map to rCRS chrom=25"
    dec_q = list(decode_cram_container_reads(c1_q, rmap_q))
    assert len(dec_q) == 1 and all(q == 255 for q in dec_q[0].qual), dec_q[0].qual

    # 4. Wrong reference_md5 rejected fail-closed
    cb_badmd5, _ = build_synthetic_cram_v30(
        [("chr1", 100_000)], 0, 90, emb_ref, recs, block_method=0, force_bad_md5=True
    )
    bm5 = io.BytesIO(cb_badmd5)
    parse_cram_file_definition(bm5.read(26))
    c0_m5, c1_m5 = read_cram_container(bm5), read_cram_container(bm5)
    assert c0_m5 is not None and c1_m5 is not None
    try:
        list(decode_cram_container_reads(c1_m5, parse_cram_sam_header_targets(c0_m5, _norm)))
        raise AssertionError("Expected ValueError on reference MD5 mismatch")
    except ValueError as exc:
        assert "MD5 mismatch" in str(exc), str(exc)

    # 5. Unsupported codecs (including arith=6), container & block CRC-32 tamper, signed-ITF8 / Huffman / BYTE_ARRAY_LEN / preservation bounds
    for bad_m, expected in ((4, "rANS_4x8"), (5, "rANS_Nx16"), (6, "arith"), (7, "fqzcomp"), (8, "tok3"), (99, "unknown(99)")):
        bc, _ = build_synthetic_cram_v30([("chr1", 100_000)], 0, 90, emb_ref, recs, block_method=bad_m)
        try:
            bi = io.BytesIO(bc)
            parse_cram_file_definition(bi.read(26))
            read_cram_container(bi)
            raise AssertionError(f"Expected UnsupportedCramCodecError for method={bad_m}")
        except UnsupportedCramCodecError as exc:
            assert expected in str(exc)

    gc, _ = build_synthetic_cram_v30([("chr1", 100_000)], 0, 90, emb_ref, recs, block_method=0)
    t_hdr = bytearray(gc)
    t_hdr[30] ^= 0x01
    try:
        bh = io.BytesIO(bytes(t_hdr))
        parse_cram_file_definition(bh.read(26))
        read_cram_container(bh)
        raise AssertionError("Expected header CRC32 error")
    except ValueError as exc:
        assert "container header CRC32 mismatch" in str(exc), str(exc)
    t_blk = bytearray(gc)
    t_blk[50] ^= 0x01
    try:
        bb = io.BytesIO(bytes(t_blk))
        parse_cram_file_definition(bb.read(26))
        read_cram_container(bb)
        raise AssertionError("Expected block CRC32 error")
    except ValueError as exc:
        assert "block CRC32 mismatch" in str(exc), str(exc)

    empty_h = _build_huffman_decoder(b"\x00\x00")
    huge_l_par = encode_itf8(1) + encode_itf8(2_000_000_000) + encode_itf8(1) + encode_itf8(0)
    zero_v_par = encode_itf8(1) + encode_itf8(65) + encode_itf8(1) + encode_itf8(0)
    bomb_bal = _make_bytes_decoder(
        4, encode_itf8(3) + encode_itf8(len(huge_l_par)) + huge_l_par + encode_itf8(3) + encode_itf8(len(zero_v_par)) + zero_v_par,
        _BitReader(b""), {}, [0],
    )
    bad_pmap = encode_itf8(3) + encode_itf8(1) + b"ZZ" + encode_itf8(1) + encode_itf8(0)
    for bad_fn in (
        lambda: empty_h(_BitReader(b"")),
        lambda: bomb_bal(),
        lambda: _parse_compression_header(bad_pmap),
        lambda: _BitReader(b"\x00" * 4).read_bits(-1),
        lambda: _BitReader(b"\x00" * 4).read_bits(33),
        lambda: _ExtReader(b"abcd").read_bytes(-2),
        lambda: _build_huffman_decoder(encode_itf8(1) + encode_itf8(0) + encode_itf8(1) + encode_itf8(64)),
    ):
        try:
            bad_fn()
            raise AssertionError("Expected ValueError/EOFError on hostile codec bound")
        except (ValueError, EOFError):
            pass

    # 6. FaiReferenceReader slice-level decoding, fail-closed MissingCramReferenceError without FAI, & malformed .fai rejection
    with tempfile.TemporaryDirectory(prefix="ohge-fai-test-") as td:
        fa = Path(td) / "ref.fa"
        fai = Path(td) / "ref.fa.fai"
        seq_str = "A" * 89 + emb_ref + "C" * 50
        fa_body = "\n".join(seq_str[i : i + 50] for i in range(0, len(seq_str), 50)) + "\n"
        fa.write_bytes(f">chr1\n{fa_body}".encode("ascii"))
        fai.write_bytes(f"chr1\t{len(seq_str)}\t6\t50\t51\n".encode("ascii"))
        fr = FaiReferenceReader(fa)
        assert fr.fetch("chr1", 89, len(emb_ref)) == emb_ref
        assert fr.byte_span("chr1", 89, len(emb_ref)) >= len(emb_ref)
        assert fr.md5_span("chr1", 89, len(emb_ref)) == hashlib.md5(emb_ref.encode("ascii")).digest()
        cb_ext, _ = build_synthetic_cram_v30(
            [("chr1", len(seq_str))], 0, 90, emb_ref, recs, block_method=0, omit_embedded_ref_block=True
        )
        bio_e = io.BytesIO(cb_ext)
        parse_cram_file_definition(bio_e.read(26))
        c0_e = read_cram_container(bio_e)
        c1_e = read_cram_container(bio_e)
        assert c0_e is not None and c1_e is not None
        t_e = parse_cram_sam_header_targets(c0_e, _norm)
        dec_e = list(decode_cram_container_reads(c1_e, t_e, ref_names=parse_cram_sam_header_names(c0_e), fai_reader=fr))
        assert len(dec_e) == 2 and dec_e[0].seq == "TGATCGATCGATCA"
        try:
            list(decode_cram_container_reads(c1_e, t_e))
            raise AssertionError("Expected MissingCramReferenceError without fai_reader")
        except MissingCramReferenceError:
            pass
        fai.write_bytes(b"chr1\t100\t6\t0\t51\n")
        try:
            FaiReferenceReader(fa)
            raise AssertionError("Expected ValueError on line_blen=0 .fai")
        except ValueError:
            pass
    print("[CRAM SELF-TEST PASS] v3.0/v3.1 BGZF-crai RN/TD/TL/FN-CORE refMD5 missing-QUAL-255 rCRS-16569 FAI-ok")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="OHGE Pure-Python CRAM v3.0/3.1 Reader Self-Test")
    ap.add_argument("--self-test", action="store_true")
    if ap.parse_args().self_test:
        run_self_test()
