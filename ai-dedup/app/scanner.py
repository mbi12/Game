"""Scan orchestration: walk a root directory, hash files, detect duplicates."""

from __future__ import annotations

import os
import stat
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import detect
from .config import IMAGE_EXTS, SCAN_DEFAULTS, SKIP_DIR_NAMES, TEXT_EXTS


class ScanJob:
    """One scan run over a root directory. Safe to read from other threads."""

    def __init__(self, root: Path, opts: dict | None = None) -> None:
        self.id = uuid.uuid4().hex[:12]
        self.root = root
        o = dict(SCAN_DEFAULTS)
        o.update(opts or {})
        if not o["workers"]:
            o["workers"] = min(8, os.cpu_count() or 4)
        self.opts = o
        self.phase = "queued"           # queued|walking|hashing|analyzing|clustering|done|error
        self.counts = {"files": 0, "bytes": 0, "hashed": 0, "images": 0, "texts": 0}
        self.groups: list[dict] = []
        self.errors: list[str] = []
        self.current = ""
        self.started = time.time()
        self.finished: float | None = None
        self._lock = threading.Lock()

    # -- thread-safe snapshot ------------------------------------------------
    def status(self) -> dict:
        with self._lock:
            return {
                "scan_id": self.id,
                "root": str(self.root),
                "phase": self.phase,
                "counts": dict(self.counts),
                "current": self.current,
                "errors": list(self.errors[-10:]),
                "started": self.started,
                "finished": self.finished,
                "group_count": len(self.groups),
                "reclaimable": sum(g["reclaimable"] for g in self.groups),
                "duplicate_files": sum(len(g["files"]) - 1 for g in self.groups),
            }

    def snapshot_groups(self) -> list[dict]:
        with self._lock:
            return self.groups


def _classify(ext: str) -> str:
    if ext in IMAGE_EXTS:
        return "image"
    if ext in TEXT_EXTS:
        return "text"
    return "other"


def _should_skip_dir(name: str, include_hidden: bool) -> bool:
    if name.lower() in SKIP_DIR_NAMES:
        return True
    if not include_hidden and name.startswith("."):
        return True
    return False


def run_scan(job: ScanJob) -> None:
    try:
        _run_scan_inner(job)
    except Exception:  # pragma: no cover - defensive
        with job._lock:
            job.phase = "error"
            job.errors.append(traceback.format_exc(limit=8))
    finally:
        job.finished = time.time()


def _run_scan_inner(job: ScanJob) -> None:
    opts = job.opts
    workers = int(opts["workers"])

    # ---- 1. walk -----------------------------------------------------------
    with job._lock:
        job.phase = "walking"
    files: list[tuple[str, int, float]] = []      # (path, size, mtime)
    for dirpath, dirnames, filenames in os.walk(job.root, followlinks=False):
        dirnames[:] = sorted(
            d for d in dirnames if not _should_skip_dir(d, opts["include_hidden"])
        )
        for name in filenames:
            if not opts["include_hidden"] and name.startswith("."):
                continue
            full = os.path.join(dirpath, name)
            try:
                st = os.lstat(full)
            except OSError as exc:
                with job._lock:
                    job.errors.append(f"{full}: {exc}")
                continue
            if not stat.S_ISREG(st.st_mode):
                continue
            if st.st_size < int(opts["min_size"]):
                continue
            files.append((full, st.st_size, st.st_mtime))
            with job._lock:
                job.counts["files"] += 1
                job.counts["bytes"] += st.st_size
                job.current = full
            if len(files) >= int(opts["max_files"]):
                with job._lock:
                    job.errors.append(
                        f"Stopped after reaching max_files={opts['max_files']}"
                    )
                break
        else:
            continue
        break

    n = len(files)
    if n == 0:
        with job._lock:
            job.phase = "done"
            job.groups = []
        return

    # ---- 2. exact hashing --------------------------------------------------
    with job._lock:
        job.phase = "hashing"
    digests: list[str] = [""] * n

    def _hash_one(i_path: tuple[int, tuple[str, int, float]]) -> None:
        i, (path, _, _) = i_path
        digests[i] = detect.sha256_file(path)
        with job._lock:
            job.counts["hashed"] += 1
            job.current = path

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(_hash_one, enumerate(files)))

    # ---- 3. perceptual / text analysis ------------------------------------
    with job._lock:
        job.phase = "analyzing"
    kinds = [ _classify(Path(p).suffix.lower()) for p, _, _ in files ]
    phashes: list[int | None] = [None] * n
    shashes: list[int | None] = [None] * n
    dims: list[tuple[int, int] | None] = [None] * n

    def _analyze_one(i: int) -> None:
        path = files[i][0]
        try:
            if kinds[i] == "image":
                ph, d = detect.phash_file(path)
                phashes[i] = ph
                dims[i] = d
                with job._lock:
                    job.counts["images"] += 1
            elif kinds[i] == "text":
                shashes[i] = detect.simhash_file(path)
                with job._lock:
                    job.counts["texts"] += 1
        except Exception as exc:
            with job._lock:
                job.errors.append(f"{path}: {exc}")

    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(_analyze_one, range(n)))

    # ---- 4. clustering -----------------------------------------------------
    with job._lock:
        job.phase = "clustering"

    relations: list[tuple[int, int]] = []

    # 4a. exact duplicates (identical SHA-256)
    by_hash: dict[str, int] = {}
    for i, d in enumerate(digests):
        anchor = by_hash.get(d)
        if anchor is None:
            by_hash[d] = i
        else:
            relations.append((anchor, i))

    # 4b. near-duplicate images (perceptual hash)
    img_idx = [i for i in range(n) if phashes[i] is not None]
    if len(img_idx) >= 2:
        local = [phashes[i] for i in img_idx]  # type: ignore[misc]
        for a, b in detect.candidate_pairs(local):
            ia, ib = img_idx[a], img_idx[b]
            if detect.hamming(local[a], local[b]) <= int(opts["image_threshold"]):
                relations.append((ia, ib))

    # 4c. near-duplicate text (SimHash)
    txt_idx = [i for i in range(n) if shashes[i] is not None]
    if len(txt_idx) >= 2:
        local = [shashes[i] for i in txt_idx]  # type: ignore[misc]
        for a, b in detect.candidate_pairs(local):
            ia, ib = txt_idx[a], txt_idx[b]
            if detect.hamming(local[a], local[b]) <= int(opts["text_threshold"]):
                relations.append((ia, ib))

    clusters = detect.cluster(n, relations)

    # ---- 5. build group records ------------------------------------------
    groups: list[dict] = []
    for members in clusters:
        metas = []
        for i in members:
            path, size, mtime = files[i]
            metas.append({
                "path": path,
                "rel": os.path.relpath(path, job.root),
                "size": size,
                "mtime": mtime,
                "ext": Path(path).suffix.lower(),
                "kind": kinds[i],
                "hash": digests[i],
                "dims": dims[i],
            })

        hashes = {m["hash"] for m in metas}
        all_images = all(m["kind"] == "image" for m in metas)
        all_text = all(m["kind"] == "text" for m in metas)

        worst = 0
        if len(hashes) > 1 and all_images:
            idx_in = [i for i in members if phashes[i] is not None]
            for a in range(len(idx_in)):
                for b in range(a + 1, len(idx_in)):
                    worst = max(worst, detect.hamming(phashes[idx_in[a]], phashes[idx_in[b]]))  # type: ignore[index]
            kind = "near-image"
        elif len(hashes) > 1 and all_text:
            idx_in = [i for i in members if shashes[i] is not None]
            for a in range(len(idx_in)):
                for b in range(a + 1, len(idx_in)):
                    worst = max(worst, detect.hamming(shashes[idx_in[a]], shashes[idx_in[b]]))  # type: ignore[index]
            kind = "near-text"
        elif len(hashes) > 1:
            kind = "mixed"
        else:
            kind = "exact"

        if kind == "exact":
            label = "Identical"
        elif kind in ("near-image", "near-text"):
            if worst <= 3:
                label = "Nearly identical"
            elif worst <= 8:
                label = "Very similar"
            else:
                label = "Similar"
        else:
            label = "Related"

        # recommend which copy to keep: best resolution/size, then oldest
        def keep_key(m: dict):
            px = 0
            if m["dims"]:
                px = m["dims"][0] * m["dims"][1]
            return (-px, -m["size"], m["mtime"])

        recommended = min(metas, key=keep_key)
        total = sum(m["size"] for m in metas)
        reclaimable = total - max(m["size"] for m in metas)

        metas.sort(key=lambda m: (m["path"] != recommended["path"], -m["size"], m["rel"]))
        groups.append({
            "id": f"g{len(groups)}",
            "kind": kind,
            "label": label,
            "distance": worst,
            "reclaimable": reclaimable,
            "total_size": total,
            "recommended": recommended["path"],
            "files": metas,
        })

    groups.sort(key=lambda g: (-g["reclaimable"], -len(g["files"])))
    for i, g in enumerate(groups):
        g["id"] = f"g{i}"

    with job._lock:
        job.groups = groups
        job.phase = "done"
        job.current = ""
