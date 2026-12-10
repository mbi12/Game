"""Core duplicate-detection algorithms.

Three detection layers:
  * SHA-256 content hashing  -> byte-identical files
  * Perceptual hashing (pHash) -> visually similar images (resized, cropped,
    re-encoded, slightly filtered copies)
  * SimHash over token shingles -> near-identical text documents
  * Visual descriptors (colour layout, HSV, gradients, texture) -> images
    that LOOK alike

NumPy accelerates the image math when available, but is OPTIONAL: a
pure-Python path computes the same results without it (important on Android
/ Termux where NumPy's binary can be broken). Pillow is the only hard
requirement.
"""

from __future__ import annotations

import hashlib
import math
import re
from pathlib import Path

from PIL import Image

try:  # optional accelerator
    import numpy as np
    HAS_NUMPY = True
except Exception:  # ImportError, dlopen failures, ...
    np = None
    HAS_NUMPY = False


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

_DCT_CACHE = {}


def _dct_matrix(n: int):
    """Orthonormal DCT-II basis, as a NumPy array (or nested lists)."""
    m = _DCT_CACHE.get(n)
    if m is None:
        if HAS_NUMPY:
            k = np.arange(n, dtype=np.float64).reshape(-1, 1)
            t = np.arange(n, dtype=np.float64).reshape(1, -1)
            m = np.cos(np.pi * (t + 0.5) * k / n)
            m[0, :] *= math.sqrt(1.0 / n)
            m[1:, :] *= math.sqrt(2.0 / n)
        else:
            m = [[0.0] * n for _ in range(n)]
            for k in range(n):
                ck = math.sqrt(1.0 / n) if k == 0 else math.sqrt(2.0 / n)
                row = m[k]
                for t in range(n):
                    row[t] = ck * math.cos(math.pi * (t + 0.5) * k / n)
        _DCT_CACHE[n] = m
    return m


def _phash_np(px, hash_size: int, n: int) -> int:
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


def _phash_py(data: list[int], hash_size: int, n: int) -> int:
    d = _dct_matrix(n)
    # separable DCT: rows, then columns
    tmp = [0.0] * (n * n)
    for k in range(n):
        brow = d[k]
        base = k * n
        for j in range(n):
            s = 0.0
            for i in range(n):
                s += brow[i] * data[i * n + j]
            tmp[base + j] = s
    out = [0.0] * (hash_size * hash_size)
    for k in range(hash_size):
        for j in range(hash_size):
            s = 0.0
            for i in range(n):
                s += d[j][i] * tmp[k * n + i]
            out[k * hash_size + j] = s
    med = sorted(out)
    threshold = (med[hash_size * hash_size // 2 - 1] + med[hash_size * hash_size // 2]) / 2.0
    bits = 0
    for i in range(hash_size * hash_size):
        if out[i] > threshold:
            bits |= 1 << i
    return bits


def phash_image(img: Image.Image, hash_size: int = 8, highfreq_factor: int = 4) -> int:
    """Return a 64-bit perceptual hash of a PIL image."""
    n = hash_size * highfreq_factor  # 32x32 analysis window
    gray = img.convert("L").resize((n, n), Image.Resampling.LANCZOS)
    if HAS_NUMPY:
        return _phash_np(np.asarray(gray, dtype=np.float64), hash_size, n)
    return _phash_py(list(gray.getdata()), hash_size, n)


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
# Visual (content-based) image features
# ---------------------------------------------------------------------------
# A compact global descriptor built from what an image LOOKS like:
#   * 4x4 colour-layout grid   -> composition / where colours sit
#   * HSV statistics           -> overall colour identity
#   * gradient orientation     -> coarse structure / edges
#   * neighbour-count texture  -> fine texture
# Blocks are separately normalized and weighted, the result is one
# L2-normalized vector: similarity = plain cosine.

_WEIGHTS = (2.2, 1.6, 1.0, 0.8)


def _rgb_to_hsv_py(r: float, g: float, b: float):
    mx = max(r, g, b)
    mn = min(r, g, b)
    d = mx - mn
    s = 0.0 if mx <= 1e-6 else d / mx
    h = (math.atan2(math.sqrt(3.0) * (g - b), 2.0 * r - g - b) / (2.0 * math.pi)) % 1.0
    return h, s, mx


def _norm_block(vec: list[float], w: float) -> list[float]:
    nrm = math.sqrt(sum(v * v for v in vec))
    if nrm > 0:
        vec = [v / nrm * w for v in vec]
    return vec


def _visual_features_py(img: Image.Image, size: int = 64) -> list[float]:
    rgb = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    pix = list(rgb.getdata())

    # 1) colour layout: 4x4 grid of mean RGB
    step = size // 4
    grid: list[float] = []
    for by in range(4):
        for bx in range(4):
            rs = gs = bs = 0.0
            cnt = 0
            for y in range(by * step, (by + 1) * step):
                row = y * size
                for x in range(bx * step, (bx + 1) * step):
                    r, g, b = pix[row + x]
                    rs += r
                    gs += g
                    bs += b
                    cnt += 1
            grid += [rs / cnt / 255.0, gs / cnt / 255.0, bs / cnt / 255.0]

    # 2) HSV histograms
    hh = [0.0] * 24
    hs = [0.0] * 8
    hv = [0.0] * 8
    gray = [0.0] * (size * size)
    for idx, (r, g, b) in enumerate(pix):
        r, g, b = r / 255.0, g / 255.0, b / 255.0
        h, s, v = _rgb_to_hsv_py(r, g, b)
        hh[min(23, int(h * 24))] += 1
        hs[min(7, int(s * 8))] += 1
        hv[min(7, int(v * 8))] += 1
        gray[idx] = (r + g + b) / 3.0
    hsv = hh + hs + hv

    # 3) gradient-orientation histogram (structure)
    grad = [0.0] * 12
    for y in range(size):
        row = y * size
        ym = max(y - 1, 0) * size
        yp = min(y + 1, size - 1) * size
        for x in range(size):
            xm = max(x - 1, 0)
            xp = min(x + 1, size - 1)
            if x == 0 or x == size - 1:
                gx = gray[row + xp] - gray[row + xm]
            else:
                gx = (gray[row + xp] - gray[row + xm]) * 0.5
            if y == 0 or y == size - 1:
                gy = gray[yp + x] - gray[ym + x]
            else:
                gy = (gray[yp + x] - gray[ym + x]) * 0.5
            mag = math.sqrt(gx * gx + gy * gy)
            if mag > 0:
                ang = (math.atan2(gy, gx) + math.pi) / (2.0 * math.pi)
                b = min(11, int(ang * 12))
                grad[b] += mag

    # 4) coarse texture: count of neighbours darker than the centre
    half = size // 2
    lbp = [0.0] * 9
    for y in range(1, half - 1):
        row = y * half
        for x in range(1, half - 1):
            c = gray[(2 * y) * size + 2 * x]
            count = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dy == 0 and dx == 0:
                        continue
                    if gray[(2 * (y + dy)) * size + 2 * (x + dx)] >= c:
                        count += 1
            lbp[count] += 1

    feat: list[float] = []
    for vec, w in zip((grid, hsv, grad, lbp), _WEIGHTS):
        feat += _norm_block(vec, w)
    nrm = math.sqrt(sum(v * v for v in feat))
    if nrm > 0:
        feat = [v / nrm for v in feat]
    return feat


def _visual_features_np(img: Image.Image, size: int = 64):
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
    for vec, w in zip((grid, hsv, grad, lbp), _WEIGHTS):
        nrm = float(np.linalg.norm(vec))
        blocks.append(vec / nrm * w if nrm > 0 else vec * w)
    feat = np.concatenate(blocks)
    nrm = float(np.linalg.norm(feat))
    return (feat / nrm if nrm > 0 else feat).astype(np.float32)


def _rgb_to_hsv_np(arr):
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    hue = (np.arctan2(np.sqrt(3.0) * (g - b), 2.0 * r - g - b) / (2.0 * np.pi)) % 1.0
    return hue.astype(np.float32), s.astype(np.float32), mx.astype(np.float32)


def visual_features(img: Image.Image, size: int = 64):
    """Return a unit-norm visual descriptor (NumPy array or list of floats)."""
    if HAS_NUMPY:
        return _visual_features_np(img, size)
    return _visual_features_py(img, size)


def image_features_file(path: str | Path):
    """(phash, (w, h), visual descriptor) with a single image open."""
    with Image.open(path) as img:
        return phash_image(img), img.size, visual_features(img)


# ---------------------------------------------------------------------------
# Vector similarity helpers (dual NumPy / pure-Python)
# ---------------------------------------------------------------------------

def vec_dot(a, b) -> float:
    if HAS_NUMPY and isinstance(a, np.ndarray):
        return float(a @ b)
    return sum(x * y for x, y in zip(a, b))


# ---- banded Simhash-style signature for fast candidate search ---------------

_SIG_BITS = 24
_BANDS = 8
_BITS_PER_BAND = 3  # 8 bands x 3 bits = 24 signature bits
_SIG_PROJS: list[list[float]] | None = None


def _sig_projections() -> list[list[float]]:
    global _SIG_PROJS
    if _SIG_PROJS is None:
        import random as _rnd

        rng = _rnd.Random(20260501)
        _SIG_PROJS = [
            [rng.uniform(-1.0, 1.0) for _ in range(32)] for _ in range(_SIG_BITS)
        ]
    return _SIG_PROJS


def _signature(vec) -> int:
    """24-bit signature from sign of fixed random projections of a pooled vec."""
    d = len(vec)
    k = 32
    if d > k:
        step = d / k
        rv = [
            sum(float(vec[t]) for t in range(int(b * step), max(int(b * step) + 1, int((b + 1) * step))))
            for b in range(k)
        ]
    else:
        rv = [float(x) for x in vec]
    projs = _sig_projections()
    sig = 0
    for bit in range(_SIG_BITS):
        p = projs[bit]
        s = 0.0
        for t in range(len(rv)):
            s += rv[t] * p[t]
        if s >= 0:
            sig |= 1 << bit
    return sig


def visual_candidate_pairs(vecs: list, loose: float, cap: int = 200_000):
    """Index pairs (score, i, j) with cosine >= loose, sorted desc.

    Small inputs score every pair exactly. Larger ones use banded Simhash-style
    signatures to pick candidates, then score only those exactly — linear memory
    and roughly linear time, instead of comparing every possible pair (which
    froze for minutes-to-hours on phone-sized photo collections).
    """
    m = len(vecs)
    pairs: list[tuple[float, int, int]] = []
    if m < 2:
        return pairs

    def _score(cand: list[tuple[int, int]]) -> None:
        for i, j in cand:
            s = vec_dot(vecs[i], vecs[j])
            if s >= loose:
                pairs.append((s, i, j))

    if m <= 400:
        _score([(i, j) for i in range(m) for j in range(i + 1, m)])
    else:
        sigs = [_signature(v) for v in vecs]
        buckets: dict[tuple[int, int], list[int]] = {}
        for idx, sig in enumerate(sigs):
            for b in range(_BANDS):
                key = (b, (sig >> (b * _BITS_PER_BAND)) & ((1 << _BITS_PER_BAND) - 1))
                buckets.setdefault(key, []).append(idx)
        seen: set[tuple[int, int]] = set()
        cand: list[tuple[int, int]] = []
        for members in buckets.values():
            for a in range(len(members)):
                for b in range(a + 1, len(members)):
                    i, j = members[a], members[b]
                    key = (i, j) if i < j else (j, i)
                    if key not in seen:
                        seen.add(key)
                        cand.append(key)
                        if len(cand) >= cap:
                            break
                if len(cand) >= cap:
                    break
            if len(cand) >= cap:
                break
        _score(cand)
    pairs.sort(key=lambda t: -t[0])
    return pairs[:cap]


def min_pair_similarity(vecs: list) -> float:
    """Lowest pairwise cosine in a small group (used for group labels)."""
    m = len(vecs)
    worst = 1.0
    for i in range(m):
        for j in range(i + 1, m):
            worst = min(worst, vec_dot(vecs[i], vecs[j]))
    return worst


# ---------------------------------------------------------------------------
# ORB local-feature verification (optional, needs OpenCV + NumPy)
# ---------------------------------------------------------------------------

_ORB = None


def _cv2():
    if not HAS_NUMPY:
        return None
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
