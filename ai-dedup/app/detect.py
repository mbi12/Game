"""Core duplicate-detection algorithms.

Three detection layers:
  * SHA-256 content hashing  -> byte-identical files
  * Perceptual hashing (pHash) -> visually similar images (resized, cropped,
    re-encoded, slightly filtered copies)
  * SimHash over token shingles -> near-identical text documents

Clustering uses union-find over the pairwise relations, with LSH banding to
keep the number of comparisons manageable for large collections.
"""

from __future__ import annotations

import hashlib
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image


# ---------------------------------------------------------------------------
# Exact hashing
# ---------------------------------------------------------------------------

def sha256_file(path: str | Path, chunk_size: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(chunk_size), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Perceptual image hashing (DCT-based pHash)
# ---------------------------------------------------------------------------

_DCT_CACHE: dict[int, np.ndarray] = {}


def _dct_matrix(n: int) -> np.ndarray:
    m = _DCT_CACHE.get(n)
    if m is None:
        k = np.arange(n, dtype=np.float64).reshape(-1, 1)
        t = np.arange(n, dtype=np.float64).reshape(1, -1)
        m = np.cos(np.pi * (t + 0.5) * k / n)
        m[0, :] *= math.sqrt(1.0 / n)
        m[1:, :] *= math.sqrt(2.0 / n)
        _DCT_CACHE[n] = m
    return m


def phash_image(img: Image.Image, hash_size: int = 8, highfreq_factor: int = 4) -> int:
    """Return a 64-bit perceptual hash of a PIL image."""
    n = hash_size * highfreq_factor  # 32x32 analysis window
    gray = img.convert("L").resize((n, n), Image.Resampling.LANCZOS)
    px = np.asarray(gray, dtype=np.float64)
    d = _dct_matrix(n)
    low = (d @ px @ d.T)[:hash_size, :hash_size]
    med = float(np.median(low))
    bits = 0
    for i in range(hash_size):
        row = low[i]
        for j in range(hash_size):
            if row[j] > med:
                bits |= 1 << (i * hash_size + j)
    return bits


def phash_file(path: str | Path) -> tuple[int, tuple[int, int]]:
    """Return (phash, (width, height)) for an image file."""
    with Image.open(path) as img:
        dims = img.size
        return phash_image(img), dims


# ---------------------------------------------------------------------------
# Text SimHash
# ---------------------------------------------------------------------------

_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")


def simhash_text(text: str) -> int:
    """64-bit SimHash over 3-token shingles."""
    tokens = [t.lower() for t in _TOKEN_RE.findall(text)]
    if len(tokens) < 3:
        shingles = [s for s in tokens] or ["\u0000empty"]
    else:
        shingles = [" ".join(tokens[i:i + 3]) for i in range(len(tokens) - 2)]
    vec = [0] * 64
    for s in shingles:
        h = int.from_bytes(hashlib.blake2b(s.encode("utf-8"), digest_size=8).digest(), "big")
        for b in range(64):
            vec[b] += 1 if (h >> b) & 1 else -1
    out = 0
    for b in range(64):
        if vec[b] > 0:
            out |= 1 << b
    return out


def simhash_file(path: str | Path, max_bytes: int = 2 << 20) -> int:
    with open(path, "rb") as f:
        data = f.read(max_bytes)
    return simhash_text(data.decode("utf-8", errors="ignore"))


# ---------------------------------------------------------------------------
# Similarity + clustering
# ---------------------------------------------------------------------------

def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def candidate_pairs(hashes: list[int], num_bands: int = 8) -> set[tuple[int, int]]:
    """LSH banding: any pair sharing at least one identical band becomes a
    candidate for an exact Hamming check. With 8 bands of 8 bits, pairs with
    distance <= 7 are guaranteed to be found; larger distances are found
    probabilistically."""
    width = 64 // num_bands
    buckets: dict[tuple[int, int], list[int]] = {}
    for idx, h in enumerate(hashes):
        for b in range(num_bands):
            key = (b, (h >> (b * width)) & ((1 << width) - 1))
            buckets.setdefault(key, []).append(idx)
    out: set[tuple[int, int]] = set()
    for idxs in buckets.values():
        if len(idxs) < 2 or len(idxs) > 1024:
            continue
        for i in range(len(idxs)):
            a = idxs[i]
            for j in range(i + 1, len(idxs)):
                b = idxs[j]
                out.add((a, b) if a < b else (b, a))
    return out


class _DSU:
    def __init__(self, n: int) -> None:
        self._p = list(range(n))

    def find(self, x: int) -> int:
        while self._p[x] != x:
            self._p[x] = self._p[self._p[x]]
            x = self._p[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self._p[rb] = ra


def cluster(n: int, relations) -> list[list[int]]:
    """Group indices 0..n-1 into connected components (size >= 2)."""
    dsu = _DSU(n)
    for a, b in relations:
        dsu.union(a, b)
    groups: dict[int, list[int]] = {}
    for i in range(n):
        groups.setdefault(dsu.find(i), []).append(i)
    return [g for g in groups.values() if len(g) > 1]
