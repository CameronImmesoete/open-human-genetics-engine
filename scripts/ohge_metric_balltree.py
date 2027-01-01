#!/usr/bin/env python3
"""
Exact metric-space Ball-Tree nearest-neighbor index in pure NumPy/Python for
50,000+ 25D population-genetics coordinate pools (`open-human-genetics-engine` v4.8.4).

Supports exact Euclidean (`L2`) and exact Mahalanobis (`sqrt((x - y)^T M (x - y))`,
via diagonal inverse-variance weights or SPD Cholesky precision matrix `M = L L^T`)
with guaranteed bit-exact distance parity and deterministic `(distance, index)`
tie-breaking against brute-force `O(N)` scans, plus cooperative cancellation
(`cancel_event`) and progress callbacks (`on_progress`).

Zero third-party dependencies beyond NumPy (already required by the offline
OpenPCA-25 projector). Run `python -B scripts/ohge_metric_balltree.py --self-test`
for deterministic correctness + 50,000 x 25D CPU-time (`time.process_time()`) benchmarks.
"""

from __future__ import annotations

import argparse
import heapq
import math
import sys
import threading
import time
from dataclasses import dataclass
from typing import Callable, List, Optional, Sequence, Tuple

import numpy as np

DEFAULT_LEAF_SIZE = 32
MAX_POINTS = 500_000
MAX_DIMS = 128
_PRUNE_EPS_FACTOR = 8.0 * float(np.finfo(np.float64).eps)


class MetricSearchCancelledError(RuntimeError):
    """Raised when a search or build is cancelled via a cooperative threading.Event."""


@dataclass(frozen=True)
class KnnResult:
    indices: np.ndarray
    distances: np.ndarray
    nodes_visited: int
    distance_evaluations: int
    pruned_nodes: int


@dataclass(frozen=True)
class BatchMatchResult:
    indices: np.ndarray
    distances: np.ndarray
    total_nodes_visited: int
    total_distance_evaluations: int
    total_pruned_nodes: int


def _check_cancelled(cancel_event: Optional[threading.Event]) -> None:
    if cancel_event is not None and cancel_event.is_set():
        raise MetricSearchCancelledError("Metric Ball-Tree operation cancelled.")


def _validate_2d(points: np.ndarray, name: str = "points") -> np.ndarray:
    arr = np.asarray(points, dtype=np.float64)
    if arr.ndim != 2 or arr.shape[0] < 1 or arr.shape[1] < 1:
        raise ValueError(f"{name} must be a non-empty 2D float array.")
    if arr.shape[0] > MAX_POINTS or arr.shape[1] > MAX_DIMS:
        raise ValueError(f"{name} shape {arr.shape} exceeds bounds ({MAX_POINTS}, {MAX_DIMS}).")
    if not np.all(np.isfinite(arr)):
        raise ValueError(f"{name} contains non-finite values.")
    return np.ascontiguousarray(arr, dtype=np.float64)


def _prepare_whitening(
    dims: int,
    metric: str = "euclidean",
    *,
    diag_precision: Optional[Sequence[float]] = None,
    precision_matrix: Optional[np.ndarray] = None,
) -> Tuple[str, Optional[np.ndarray], Optional[np.ndarray]]:
    if metric not in ("euclidean", "mahalanobis"):
        raise ValueError(f"Unsupported metric {metric!r}: expected 'euclidean' or 'mahalanobis'.")
    if metric == "euclidean":
        if diag_precision is not None or precision_matrix is not None:
            raise ValueError("diag_precision/precision_matrix require metric='mahalanobis'.")
        return ("euclidean", None, None)
    if diag_precision is not None and precision_matrix is not None:
        raise ValueError("Provide either diag_precision or precision_matrix, not both.")
    if diag_precision is not None:
        w = np.asarray(diag_precision, dtype=np.float64)
        if w.ndim != 1 or w.shape[0] != dims or not np.all(np.isfinite(w)) or np.any(w <= 0.0):
            raise ValueError(f"diag_precision must be a positive finite 1D vector of length {dims}.")
        return ("diag", np.sqrt(w), None)
    if precision_matrix is not None:
        M = np.asarray(precision_matrix, dtype=np.float64)
        if M.ndim != 2 or M.shape != (dims, dims) or not np.all(np.isfinite(M)):
            raise ValueError(f"precision_matrix must be a finite {dims}x{dims} matrix.")
        if not np.allclose(M, M.T, rtol=1e-10, atol=1e-12):
            raise ValueError("precision_matrix must be symmetric.")
        try:
            L = np.linalg.cholesky(M)
        except np.linalg.LinAlgError as exc:
            raise ValueError("precision_matrix is not symmetric positive definite.") from exc
        return ("cholesky", None, np.ascontiguousarray(L, dtype=np.float64))
    raise ValueError("Mahalanobis metric requires diag_precision or precision_matrix.")


def _whiten_matrix(
    arr: np.ndarray,
    mode: str,
    diag_sqrt: Optional[np.ndarray],
    chol_lower: Optional[np.ndarray],
) -> np.ndarray:
    if mode == "euclidean":
        out = arr.copy()
    elif mode == "diag":
        assert diag_sqrt is not None
        out = arr * diag_sqrt[None, :]
    else:
        assert chol_lower is not None
        # z = x @ L so ||z_a - z_b||_2^2 = (a - b)^T (L L^T) (a - b)
        out = arr @ chol_lower
    if not np.all(np.isfinite(out)):
        raise ValueError("Whitened coordinates overflowed float64.")
    out[out == 0.0] = 0.0
    return np.ascontiguousarray(out, dtype=np.float64)


def distances(
    a: np.ndarray,
    b: np.ndarray,
    *,
    metric: str = "euclidean",
    diag_precision: Optional[Sequence[float]] = None,
    precision_matrix: Optional[np.ndarray] = None,
) -> np.ndarray:
    """Exact pairwise distances from matrix `a` (M x D) or vector (D,) to `b` (N x D)."""
    b2 = _validate_2d(b, "b")
    a_arr = np.asarray(a, dtype=np.float64)
    single = a_arr.ndim == 1
    a2 = _validate_2d(a_arr[None, :] if single else a_arr, "a")
    if a2.shape[1] != b2.shape[1]:
        raise ValueError(f"Dimension mismatch: a has {a2.shape[1]}, b has {b2.shape[1]}.")
    mode, diag_sqrt, chol_lower = _prepare_whitening(
        b2.shape[1], metric, diag_precision=diag_precision, precision_matrix=precision_matrix
    )
    wa = _whiten_matrix(a2, mode, diag_sqrt, chol_lower)
    wb = _whiten_matrix(b2, mode, diag_sqrt, chol_lower)
    # Exact sum((wa - wb)^2) avoiding catastrophic cancellation in ||a||^2 + ||b||^2 - 2a.b
    out = np.empty((wa.shape[0], wb.shape[0]), dtype=np.float64)
    for i in range(wa.shape[0]):
        diff = wb - wa[i]
        out[i] = np.sqrt(np.einsum("ij,ij->i", diff, diff))
    return out[0] if single else out


def brute_force_knn(
    points: np.ndarray,
    query: np.ndarray,
    k: int,
    *,
    metric: str = "euclidean",
    diag_precision: Optional[Sequence[float]] = None,
    precision_matrix: Optional[np.ndarray] = None,
) -> KnnResult:
    """Exact O(N) brute-force k-NN oracle with deterministic (distance, index) tie-breaking."""
    pts = _validate_2d(points, "points")
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:
        raise ValueError("k must be a positive integer.")
    q = np.asarray(query, dtype=np.float64)
    if q.ndim != 1 or q.shape[0] != pts.shape[1] or not np.all(np.isfinite(q)):
        raise ValueError(f"query must be a finite 1D vector of length {pts.shape[1]}.")
    d = distances(q, pts, metric=metric, diag_precision=diag_precision, precision_matrix=precision_matrix)
    eff_k = min(k, pts.shape[0])
    order = np.lexsort((np.arange(pts.shape[0], dtype=np.int64), d))[:eff_k]
    return KnnResult(
        indices=order.astype(np.int64, copy=False),
        distances=d[order].astype(np.float64, copy=False),
        nodes_visited=1,
        distance_evaluations=int(pts.shape[0]),
        pruned_nodes=0,
    )


class MetricBallTree:
    """Exact metric-space Ball-Tree in pure NumPy supporting Euclidean and Mahalanobis k-NN."""

    def __init__(
        self,
        points: np.ndarray,
        *,
        leaf_size: int = DEFAULT_LEAF_SIZE,
        metric: str = "euclidean",
        diag_precision: Optional[Sequence[float]] = None,
        precision_matrix: Optional[np.ndarray] = None,
        cancel_event: Optional[threading.Event] = None,
        on_progress: Optional[Callable[[int, int, str], None]] = None,
    ) -> None:
        pts = _validate_2d(points, "points")
        if not isinstance(leaf_size, int) or isinstance(leaf_size, bool) or leaf_size < 1 or leaf_size > 4096:
            raise ValueError("leaf_size must be an integer in [1, 4096].")
        self.count, self.dims = pts.shape
        self.leaf_size = leaf_size
        self.metric = metric
        self._mode, self._diag_sqrt, self._chol_lower = _prepare_whitening(
            self.dims, metric, diag_precision=diag_precision, precision_matrix=precision_matrix
        )

        _check_cancelled(cancel_event)
        data = _whiten_matrix(pts, self._mode, self._diag_sqrt, self._chol_lower)
        orig_idx = np.arange(self.count, dtype=np.int64)

        max_nodes = min(2 * self.count + 1, max(4, 4 * math.ceil(self.count / max(1, leaf_size)) + 8))
        node_start = np.empty(max_nodes, dtype=np.int64)
        node_end = np.empty(max_nodes, dtype=np.int64)
        node_left = np.full(max_nodes, -1, dtype=np.int64)
        node_right = np.full(max_nodes, -1, dtype=np.int64)
        node_radius = np.zeros(max_nodes, dtype=np.float64)
        node_centers = np.zeros((max_nodes, self.dims), dtype=np.float64)

        node_start[0] = 0
        node_end[0] = self.count
        next_id = 1
        stack = [0]
        built = 0

        while stack:
            if (built & 63) == 0:
                _check_cancelled(cancel_event)
            nid = stack.pop()
            s = int(node_start[nid])
            e = int(node_end[nid])
            n = e - s
            sl = data[s:e]
            center = sl.mean(axis=0)
            node_centers[nid] = center
            diff_c = sl - center
            d2_c = np.einsum("ij,ij->i", diff_c, diff_c)
            p1_rel = int(np.argmax(d2_c))
            max_sq = float(d2_c[p1_rel])
            node_radius[nid] = math.sqrt(max_sq)
            built += 1

            if n <= leaf_size or max_sq == 0.0:
                continue

            diff_p1 = sl - sl[p1_rel]
            d2_p1 = np.einsum("ij,ij->i", diff_p1, diff_p1)
            p2_rel = int(np.argmax(d2_p1))
            if float(d2_p1[p2_rel]) <= 0.0:
                continue

            axis = sl[p2_rel] - sl[p1_rel]
            proj = sl @ axis
            mid_rel = n >> 1
            part = np.argpartition(proj, mid_rel)
            data[s:e] = sl[part]
            orig_idx[s:e] = orig_idx[s:e][part]

            lid = next_id
            rid = next_id + 1
            next_id += 2
            if next_id > node_start.shape[0]:
                new_cap = node_start.shape[0] * 2
                node_start = np.resize(node_start, new_cap)
                node_end = np.resize(node_end, new_cap)
                node_left = np.pad(node_left, (0, new_cap - node_left.shape[0]), constant_values=-1)
                node_right = np.pad(node_right, (0, new_cap - node_right.shape[0]), constant_values=-1)
                node_radius = np.resize(node_radius, new_cap)
                new_centers = np.zeros((new_cap, self.dims), dtype=np.float64)
                new_centers[: node_centers.shape[0]] = node_centers
                node_centers = new_centers

            node_left[nid] = lid
            node_right[nid] = rid
            node_start[lid] = s
            node_end[lid] = s + mid_rel
            node_start[rid] = s + mid_rel
            node_end[rid] = e
            stack.append(rid)
            stack.append(lid)

        self.node_count = next_id
        self._data = np.ascontiguousarray(data)
        self._orig_idx = orig_idx
        self._node_start = node_start[:next_id].copy()
        self._node_end = node_end[:next_id].copy()
        self._node_left = node_left[:next_id].copy()
        self._node_right = node_right[:next_id].copy()
        self._node_radius = node_radius[:next_id].copy()
        self._node_centers = np.ascontiguousarray(node_centers[:next_id].copy())

        if on_progress is not None:
            on_progress(self.count, self.count, f"Built {self.metric} Ball-Tree ({self.count} points)")

    def _whiten_query(self, query: np.ndarray) -> np.ndarray:
        q = np.asarray(query, dtype=np.float64)
        if q.ndim != 1 or q.shape[0] != self.dims or not np.all(np.isfinite(q)):
            raise ValueError(f"query must be a finite 1D vector of length {self.dims}.")
        return _whiten_matrix(q[None, :], self._mode, self._diag_sqrt, self._chol_lower)[0]

    def knn(
        self,
        query: np.ndarray,
        k: int,
        *,
        cancel_event: Optional[threading.Event] = None,
    ) -> KnnResult:
        """Exact k-NN query using triangle-inequality hypersphere pruning."""
        if not isinstance(k, int) or isinstance(k, bool) or k < 1:
            raise ValueError("k must be a positive integer.")
        wq = self._whiten_query(query)
        eff_k = min(k, self.count)

        # Max-heap via negated (distance, index) tuples so worst candidate sits at heap[0].
        heap: List[Tuple[float, int]] = []
        n_start = self._node_start
        n_end = self._node_end
        n_left = self._node_left
        n_right = self._node_right
        n_rad = self._node_radius
        n_cen = self._node_centers
        data = self._data
        orig_idx = self._orig_idx

        diff0 = n_cen[0] - wq
        root_lb = max(0.0, math.sqrt(float(np.dot(diff0, diff0))) - float(n_rad[0]))
        stack: List[Tuple[int, float]] = [(0, root_lb)]

        nodes_visited = 0
        distance_evaluations = 0
        pruned_nodes = 0
        worst_dist = math.inf

        while stack:
            if (nodes_visited & 255) == 0:
                _check_cancelled(cancel_event)
            nid, lb = stack.pop()
            if lb > worst_dist + _PRUNE_EPS_FACTOR * (1.0 + worst_dist + float(n_rad[nid])):
                pruned_nodes += 1
                continue
            nodes_visited += 1
            lid = int(n_left[nid])
            if lid == -1:
                s = int(n_start[nid])
                e = int(n_end[nid])
                diff = data[s:e] - wq
                d2 = np.einsum("ij,ij->i", diff, diff)
                distance_evaluations += e - s
                if len(heap) == eff_k:
                    # Exact upper bound filter in C before sqrt/Python loop; keep boundary ties (<=).
                    cand_pos = np.flatnonzero(d2 <= worst_dist * worst_dist * (1.0 + 1e-12) + 1e-30)
                    if cand_pos.size == 0:
                        continue
                    dists = np.sqrt(d2[cand_pos])
                    idxs = orig_idx[s + cand_pos]
                else:
                    dists = np.sqrt(d2)
                    idxs = orig_idx[s:e]
                for di, oi in zip(dists.tolist(), idxs.tolist()):
                    if di == 0.0:
                        di = 0.0
                    cand = (-di, -oi)
                    if len(heap) < eff_k:
                        heapq.heappush(heap, cand)
                        if len(heap) == eff_k:
                            worst_dist = -heap[0][0]
                    elif cand > heap[0]:
                        heapq.heapreplace(heap, cand)
                        worst_dist = -heap[0][0]
                continue

            rid = int(n_right[nid])
            dl_v = n_cen[lid] - wq
            dr_v = n_cen[rid] - wq
            lb_l = max(0.0, math.sqrt(float(np.dot(dl_v, dl_v))) - float(n_rad[lid]))
            lb_r = max(0.0, math.sqrt(float(np.dot(dr_v, dr_v))) - float(n_rad[rid]))
            if lb_l <= lb_r:
                if lb_r <= worst_dist + _PRUNE_EPS_FACTOR * (1.0 + worst_dist + float(n_rad[rid])):
                    stack.append((rid, lb_r))
                else:
                    pruned_nodes += 1
                if lb_l <= worst_dist + _PRUNE_EPS_FACTOR * (1.0 + worst_dist + float(n_rad[lid])):
                    stack.append((lid, lb_l))
                else:
                    pruned_nodes += 1
            else:
                if lb_l <= worst_dist + _PRUNE_EPS_FACTOR * (1.0 + worst_dist + float(n_rad[lid])):
                    stack.append((lid, lb_l))
                else:
                    pruned_nodes += 1
                if lb_r <= worst_dist + _PRUNE_EPS_FACTOR * (1.0 + worst_dist + float(n_rad[rid])):
                    stack.append((rid, lb_r))
                else:
                    pruned_nodes += 1

        sorted_pairs = sorted(((-neg_d, -neg_i) for neg_d, neg_i in heap), key=lambda x: (x[0], x[1]))
        out_dists = np.array([p[0] for p in sorted_pairs], dtype=np.float64)
        out_idxs = np.array([p[1] for p in sorted_pairs], dtype=np.int64)
        return KnnResult(
            indices=out_idxs,
            distances=out_dists,
            nodes_visited=nodes_visited,
            distance_evaluations=distance_evaluations,
            pruned_nodes=pruned_nodes,
        )

    def radius_search(
        self,
        query: np.ndarray,
        max_distance: float,
        *,
        cancel_event: Optional[threading.Event] = None,
    ) -> KnnResult:
        """Exact radius search returning all neighbors with distance <= max_distance."""
        if (
            isinstance(max_distance, bool)
            or not isinstance(max_distance, (int, float))
            or not math.isfinite(max_distance)
            or max_distance < 0.0
        ):
            raise ValueError("max_distance must be a finite non-negative number.")
        wq = self._whiten_query(query)
        n_start = self._node_start
        n_end = self._node_end
        n_left = self._node_left
        n_right = self._node_right
        n_rad = self._node_radius
        n_cen = self._node_centers
        data = self._data
        orig_idx = self._orig_idx

        stack = [0]
        matches: List[Tuple[float, int]] = []
        nodes_visited = 0
        distance_evaluations = 0
        pruned_nodes = 0

        while stack:
            if (nodes_visited & 255) == 0:
                _check_cancelled(cancel_event)
            nid = stack.pop()
            dc_v = n_cen[nid] - wq
            lb = max(0.0, math.sqrt(float(np.dot(dc_v, dc_v))) - float(n_rad[nid]))
            if lb > max_distance + _PRUNE_EPS_FACTOR * (1.0 + max_distance + float(n_rad[nid])):
                pruned_nodes += 1
                continue
            nodes_visited += 1
            lid = int(n_left[nid])
            if lid == -1:
                s = int(n_start[nid])
                e = int(n_end[nid])
                diff = data[s:e] - wq
                dists = np.sqrt(np.einsum("ij,ij->i", diff, diff))
                distance_evaluations += e - s
                mask = dists <= max_distance
                if np.any(mask):
                    idxs = orig_idx[s:e][mask]
                    ds = dists[mask]
                    for i in range(ds.shape[0]):
                        matches.append((float(ds[i]), int(idxs[i])))
            else:
                stack.append(int(n_right[nid]))
                stack.append(lid)

        matches.sort(key=lambda x: (x[0], x[1]))
        return KnnResult(
            indices=np.array([m[1] for m in matches], dtype=np.int64),
            distances=np.array([m[0] for m in matches], dtype=np.float64),
            nodes_visited=nodes_visited,
            distance_evaluations=distance_evaluations,
            pruned_nodes=pruned_nodes,
        )

    def batch_match(
        self,
        queries: np.ndarray,
        k: int,
        *,
        cancel_event: Optional[threading.Event] = None,
        on_progress: Optional[Callable[[int, int, str], None]] = None,
    ) -> BatchMatchResult:
        """Exact batch k-NN with cooperative cancellation and progress callbacks."""
        q2 = _validate_2d(queries, "queries")
        if q2.shape[1] != self.dims:
            raise ValueError(f"queries dimensionality {q2.shape[1]} != index dimensionality {self.dims}.")
        if not isinstance(k, int) or isinstance(k, bool) or k < 1:
            raise ValueError("k must be a positive integer.")
        eff_k = min(k, self.count)
        m = q2.shape[0]
        if m * eff_k > 10_000_000:
            raise ValueError(f"batch_match output size ({m} x {eff_k}) exceeds 10,000,000 cell cap.")
        out_idx = np.empty((m, eff_k), dtype=np.int64)
        out_dist = np.empty((m, eff_k), dtype=np.float64)
        tot_vis = 0
        tot_eval = 0
        tot_pruned = 0
        interval = max(1, m // 10)
        for i in range(m):
            _check_cancelled(cancel_event)
            r = self.knn(q2[i], eff_k, cancel_event=cancel_event)
            out_idx[i] = r.indices
            out_dist[i] = r.distances
            tot_vis += r.nodes_visited
            tot_eval += r.distance_evaluations
            tot_pruned += r.pruned_nodes
            if on_progress is not None and ((i + 1) % interval == 0 or i + 1 == m):
                on_progress(i + 1, m, f"Matched {i + 1}/{m} queries ({self.metric} Ball-Tree)")
        return BatchMatchResult(
            indices=out_idx,
            distances=out_dist,
            total_nodes_visited=tot_vis,
            total_distance_evaluations=tot_eval,
            total_pruned_nodes=tot_pruned,
        )


def _run_self_test() -> None:
    rng = np.random.default_rng(20261231)

    # 1. Exact Euclidean bit-exact parity + deterministic tie-breaking on duplicates
    pts_small = rng.normal(0.0, 0.05, size=(1000, 25))
    pts_small[10] = pts_small[5]
    pts_small[99] = pts_small[5]
    tree_euc = MetricBallTree(pts_small, leaf_size=16, metric="euclidean")
    for qi in range(15):
        q = pts_small[5] if qi == 0 else rng.normal(0.0, 0.05, size=(25,))
        bt = tree_euc.knn(q, 10)
        bf = brute_force_knn(pts_small, q, 10, metric="euclidean")
        assert np.array_equal(bt.indices, bf.indices), f"Euclidean index mismatch at q={qi}"
        assert np.array_equal(bt.distances, bf.distances), f"Euclidean distance not bit-exact at q={qi}"

    # 2. Exact Mahalanobis (diagonal + full SPD Cholesky precision matrix) bit-exact parity
    diag_w = rng.uniform(0.5, 4.0, size=(25,))
    tree_diag = MetricBallTree(pts_small, leaf_size=16, metric="mahalanobis", diag_precision=diag_w)
    A = rng.normal(0.0, 0.2, size=(25, 25))
    M = A.T @ A + np.eye(25) * 1.5
    tree_chol = MetricBallTree(pts_small, leaf_size=16, metric="mahalanobis", precision_matrix=M)
    for qi in range(10):
        q = rng.normal(0.0, 0.05, size=(25,))
        bt_d = tree_diag.knn(q, 8)
        bf_d = brute_force_knn(pts_small, q, 8, metric="mahalanobis", diag_precision=diag_w)
        assert np.array_equal(bt_d.indices, bf_d.indices)
        assert np.array_equal(bt_d.distances, bf_d.distances)
        bt_c = tree_chol.knn(q, 8)
        bf_c = brute_force_knn(pts_small, q, 8, metric="mahalanobis", precision_matrix=M)
        assert np.array_equal(bt_c.indices, bf_c.indices)
        assert np.array_equal(bt_c.distances, bf_c.distances)

    # 3. Radius search exactness
    q_rad = pts_small[0]
    rad_val = float(tree_euc.knn(q_rad, 12).distances[-1])
    rad_res = tree_euc.radius_search(q_rad, rad_val)
    all_d = distances(q_rad, pts_small, metric="euclidean")
    expected_mask = np.where(all_d <= rad_val)[0]
    assert set(rad_res.indices.tolist()) == set(expected_mask.tolist())

    # 4. Cooperative cancellation + progress callback
    ev = threading.Event()
    ev.set()
    try:
        tree_euc.batch_match(pts_small[:5], 5, cancel_event=ev)
        raise AssertionError("Expected MetricSearchCancelledError")
    except MetricSearchCancelledError:
        pass
    progress_log: List[Tuple[int, int]] = []
    bm = tree_euc.batch_match(pts_small[:10], 5, on_progress=lambda cur, tot, _m: progress_log.append((cur, tot)))
    assert bm.indices.shape == (10, 5)
    assert progress_log[-1] == (10, 10)

    # 5. 50,000 x 25D clustered human-genetics manifold CPU-time (`time.process_time()`) + pruning verification
    # Real 25D PCA human ancestry space lies on a ~6-8D structured population manifold with decaying eigenvalues.
    n_pool = 50_000
    eig_scales = np.geomspace(0.18, 0.004, 25)
    centers = rng.normal(0.0, 1.0, size=(120, 25)) * eig_scales[None, :]
    assign = rng.integers(0, 120, size=n_pool)
    pool_50k = centers[assign] + rng.normal(0.0, 0.006, size=(n_pool, 25)) * (eig_scales / eig_scales[0])[None, :]

    t0 = time.process_time()
    tree_50k = MetricBallTree(pool_50k, leaf_size=32, metric="euclidean")
    build_cpu_s = time.process_time() - t0

    queries_50k = pool_50k[rng.integers(0, n_pool, size=20)] + rng.normal(0.0, 0.001, size=(20, 25))
    t1 = time.process_time()
    bt_batch = tree_50k.batch_match(queries_50k, 10)
    bt_cpu_s = time.process_time() - t1

    t2 = time.process_time()
    bf_results = [brute_force_knn(pool_50k, queries_50k[qi], 10, metric="euclidean") for qi in range(20)]
    bf_cpu_s = time.process_time() - t2
    for qi, bf in enumerate(bf_results):
        assert np.array_equal(bt_batch.indices[qi], bf.indices), f"50k parity index mismatch at q={qi}"
        assert np.array_equal(bt_batch.distances[qi], bf.distances), f"50k parity distance mismatch at q={qi}"

    prune_ratio = 1.0 - (bt_batch.total_distance_evaluations / float(n_pool * 20))
    assert prune_ratio >= 0.85, f"Expected >= 85% distance pruning on 50k 25D manifold, got {prune_ratio:.4f}"
    assert bt_batch.total_pruned_nodes > 0
    if bf_cpu_s > 0.0:
        assert bt_cpu_s < bf_cpu_s, f"Expected Ball-Tree CPU ({bt_cpu_s:.4f}s) < brute-force CPU ({bf_cpu_s:.4f}s)"
    print(
        f"[BALLTREE SELF-TEST PASS] pool=50000x25D build_cpu={build_cpu_s:.3f}s "
        f"bt_20q_cpu={bt_cpu_s * 1000:.2f}ms ({bt_cpu_s * 50:.3f}ms/q) "
        f"bf_20q_cpu={bf_cpu_s * 1000:.2f}ms prune={prune_ratio * 100:.2f}%"
    )


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Exact metric-space Ball-Tree (Euclidean & Mahalanobis).")
    parser.add_argument("--self-test", action="store_true", help="Run deterministic parity and 50k x 25D CPU-time self-test.")
    args = parser.parse_args(argv)
    if args.self_test:
        _run_self_test()
        return 0
    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
