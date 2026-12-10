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


class DSU:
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
    dsu = DSU(n)
    for a, b in relations:
        dsu.union(a, b)
    groups: dict[int, list[int]] = {}
    for i in range(n):
        groups.setdefault(dsu.find(i), []).append(i)
    return [g for g in groups.values() if len(g) > 1]


# ---------------------------------------------------------------------------
# Visual (content-based) image features
# ---------------------------------------------------------------------------
# A compact global descriptor built from what an image LOOKS like:
#   * 4x4 colour-layout grid   -> composition / where colours sit
#   * HSV statistics           -> overall colour identity
#   * gradient orientation     -> coarse structure / edges
#   * neighbour-count texture  -> fine texture
# Blocks are separately normalized and weighted, the result is one
# L2-normalized vector: similarity = plain cosine.

def _rgb_to_hsv_np(arr: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    hue = (np.arctan2(np.sqrt(3.0) * (g - b), 2.0 * r - g - b) / (2.0 * np.pi)) % 1.0
    return hue.astype(np.float32), s.astype(np.float32), mx.astype(np.float32)


def visual_features(img: Image.Image, size: int = 64) -> np.ndarray:
    """Return a unit-norm visual descriptor for a PIL image."""
    rgb = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.asarray(rgb, dtype=np.float32) / 255.0

    # 1) colour layout: 4x4 grid of mean RGB
    grid = arr.reshape(4, size // 4, 4, size // 4, 3).mean(axis=(1, 3)).reshape(-1)

    # 2) HSV histograms
    h, s, v = _rgb_to_hsv_np(arr)
    hsv = np.concatenate([
        np.histogram(h, bins=24, range=(0.0, 1.0))[0].astype(np.float32),
        np.histogram(s, bins=8, range=(0.0, 1.0))[0].astype(np.float32),
        np.histogram(v, bins=8, range=(0.0, 1.0))[0].astype(np.float32),
    ])

    # 3) gradient-orientation histogram (structure)
    gray = arr.mean(axis=2)
    gx = np.empty_like(gray)
    gy = np.empty_like(gray)
    gx[:, 1:-1] = (gray[:, 2:] - gray[:, :-2]) * 0.5
    gx[:, 0] = gray[:, 1] - gray[:, 0]
    gx[:, -1] = gray[:, -1] - gray[:, -2]
    gy[1:-1, :] = (gray[2:, :] - gray[:-2, :]) * 0.5
    gy[0, :] = gray[1, :] - gray[0, :]
    gy[-1, :] = gray[-1, :] - gray[-2, :]
    mag = np.sqrt(gx * gx + gy * gy)
    ang = (np.arctan2(gy, gx) + np.pi) / (2.0 * np.pi)
    ob = np.clip((ang * 12).astype(np.int32), 0, 11)
    grad = np.bincount(ob.ravel(), weights=mag.ravel(), minlength=12).astype(np.float32)

    # 4) coarse texture: count of neighbours darker than the centre
    g32 = gray[::2, ::2]
    c = g32[1:-1, 1:-1]
    count = np.zeros(c.shape, dtype=np.int32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            count += (g32[1 + dy:g32.shape[0] - 1 + dy, 1 + dx:g32.shape[1] - 1 + dx] >= c)
    lbp = np.bincount(count.ravel(), minlength=9).astype(np.float32)

    blocks = []
    for vec, w in ((grid, 2.2), (hsv, 1.6), (grad, 1.0), (lbp, 0.8)):
        nrm = float(np.linalg.norm(vec))
        blocks.append(vec / nrm * w if nrm > 0 else vec * w)
    feat = np.concatenate(blocks)
    nrm = float(np.linalg.norm(feat))
    return (feat / nrm if nrm > 0 else feat).astype(np.float32)


def image_features_file(path: str | Path) -> tuple[int, tuple[int, int], np.ndarray]:
    """(phash, (w, h), visual descriptor) with a single image open."""
    with Image.open(path) as img:
        return phash_image(img), img.size, visual_features(img)


# ---------------------------------------------------------------------------
# ORB local-feature verification (optional, needs OpenCV)
# ---------------------------------------------------------------------------

_ORB = None


def _cv2():
    try:
        import cv2  # noqa: PLC0415
        return cv2
    except ImportError:
        return None


def orb_descriptors(path: str | Path):
    """ORB descriptors for an image, or None when unavailable."""
    global _ORB
    cv2 = _cv2()
    if cv2 is None:
        return None
    try:
        data = np.fromfile(str(path), dtype=np.uint8)
        img = cv2.imdecode(data, cv2.IMREAD_GRAYSCALE)
        if img is None:
            return None
        h, w = img.shape[:2]
        scale = 720.0 / max(h, w)
        if scale < 1.0:
            img = cv2.resize(img, (int(w * scale), int(h * scale)))
        if _ORB is None:
            _ORB = cv2.ORB_create(nfeatures=400)
        _kp, des = _ORB.detectAndCompute(img, None)
        return des
    except Exception:
        return None


def orb_match_bonus(des_a, des_b) -> float:
    """Similarity bonus when two images show STRONG local-feature agreement
    (same object/scene texture even under crop, rotation or scaling). Kept
    deliberately strict — repetitive structures produce spurious matches."""
    cv2 = _cv2()
    if cv2 is None or des_a is None or des_b is None:
        return 0.0
    if len(des_a) < 60 or len(des_b) < 60:
        return 0.0
    try:
        bf = cv2.BFMatcher(cv2.NORM_HAMMING)
        matches = bf.knnMatch(des_a, des_b, k=2)
    except Exception:
        return 0.0
    good = 0
    for pair in matches:
        if len(pair) == 2 and pair[0].distance < 0.75 * pair[1].distance:
            good += 1
    ratio = good / min(len(des_a), len(des_b))
    if good >= 85 and ratio >= 0.30:
        return 0.15
    return 0.0
