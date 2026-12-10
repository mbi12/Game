"""Scan orchestration: walk a root directory, hash files, detect duplicates."""

from __future__ import annotations

import os
import re
import stat
import threading
import time
import traceback
import uuid
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import detect
from . import media
from .config import (
    AUDIO_EXTS, IMAGE_EXTS, SCAN_DEFAULTS, SKIP_DIR_NAMES, TEXT_EXTS, VIDEO_EXTS,
    is_protected, load_state,
)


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
        self.counts = {"files": 0, "bytes": 0, "hashed": 0, "images": 0, "texts": 0,
                       "to_analyze": 0, "analyzed": 0}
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
    if ext in VIDEO_EXTS:
        return "video"
    if ext in AUDIO_EXTS:
        return "audio"
    return "other"


def _should_skip_dir(name: str, include_hidden: bool) -> bool:
    if name.lower() in SKIP_DIR_NAMES:
        return True
    if not include_hidden and name.startswith("."):
        return True
    return False


_SCREENSHOT_RE = re.compile(r"screenshot|screen[_-]?shot|screenrecord|screen[_-]?rec", re.I)


def _seq_stem(name: str) -> str | None:
    """'IMG_20260101_120001' -> 'img_20260101_', or None when no numeric tail."""
    stem = os.path.splitext(name)[0]
    m = re.match(r"^(.*?)(\d+)$", stem)
    return m.group(1).lower() if m and m.group(1) else None


def _clutter_family(name_a: str, mtime_a: float, name_b: str, mtime_b: float) -> bool:
    """Same burst sequence (names with a shared stem + numeric tail, close in
    time) or both screenshots."""
    sa, sb = _seq_stem(name_a), _seq_stem(name_b)
    if sa is not None and sa == sb and abs(mtime_a - mtime_b) <= 600:
        return True
    return bool(_SCREENSHOT_RE.search(name_a) and _SCREENSHOT_RE.search(name_b))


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

    # ---- 0. optional trash auto-cleanup (user setting) ----------------------
    try:
        days = int(load_state().get("trash_auto_days", 0) or 0)
        if days > 0:
            from . import tools as _tools
            _tools.purge_old_trash(str(job.root), days)
    except Exception:
        pass

    # ---- 1. walk -----------------------------------------------------------
    with job._lock:
        job.phase = "walking"
    files: list[tuple[str, int, float]] = []      # (path, size, mtime)
    for dirpath, dirnames, filenames in os.walk(job.root, followlinks=False):
        dirnames[:] = sorted(
            d for d in dirnames
            if not _should_skip_dir(d, opts["include_hidden"])
            and not is_protected(os.path.join(dirpath, d))
        )
        for name in filenames:
            if not opts["include_hidden"] and name.startswith("."):
                continue
            full = os.path.join(dirpath, name)
            reason = is_protected(full)
            if reason:
                with job._lock:
                    job.counts["protected"] = job.counts.get("protected", 0) + 1
                continue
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

    # ---- 3. perceptual / visual / text analysis ----------------------------
    with job._lock:
        job.phase = "analyzing"
    kinds = [_classify(Path(p).suffix.lower()) for p, _, _ in files]
    with job._lock:
        job.counts["to_analyze"] = sum(
            1 for k in kinds if k in ("image", "text", "video", "audio"))
    phashes: list[int | None] = [None] * n
    shashes: list[int | None] = [None] * n
    dims: list[tuple[int, int] | None] = [None] * n
    visual_vecs: list[object | None] = [None] * n
    probes: list[dict | None] = [None] * n

    def _analyze_one(i: int) -> None:
        path = files[i][0]
        try:
            if kinds[i] == "image":
                ph, d, vec = detect.image_features_file(path)
                phashes[i] = ph
                dims[i] = d
                visual_vecs[i] = vec
                with job._lock:
                    job.counts["images"] += 1
                    job.counts["analyzed"] += 1
                    job.current = path
            elif kinds[i] == "text":
                shashes[i] = detect.simhash_file(path)
                with job._lock:
                    job.counts["texts"] += 1
                    job.counts["analyzed"] += 1
                    job.current = path
            elif kinds[i] in ("video", "audio"):
                pr = media.probe(path)
                probes[i] = pr
                if pr.get("width") and pr.get("height"):
                    dims[i] = (int(pr["width"]), int(pr["height"]))
                with job._lock:
                    job.counts["analyzed"] += 1
                    job.current = path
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

    # 4c2. same video / same song: container probing + sampled body comparison
    media_ev: dict[tuple[int, int], str] = {}
    for want in ("video", "audio"):
        if want == "video" and not opts.get("video_enabled", True):
            continue
        if want == "audio" and not opts.get("song_enabled", True):
            continue
        midx = [i for i in range(n) if kinds[i] == want]
        if len(midx) < 2:
            continue
        midx.sort(key=lambda i: files[i][1])
        checked = 0
        for a in range(len(midx)):
            ia = midx[a]
            pa, sa, _ = files[ia]
            pra = probes[ia] or {}
            da = pra.get("duration")
            for b in range(a + 1, len(midx)):
                ib = midx[b]
                pb, sb, _ = files[ib]
                if sb > sa * 2.5:
                    break
                ratio = sa / sb if sb else 0
                if ratio < 0.4:
                    continue
                prb = probes[ib] or {}
                db = prb.get("duration")
                dur_close = (da is None or db is None
                             or abs(float(da) - float(db)) <= max(1.0, 0.02 * max(float(da), float(db))))
                if not dur_close:
                    continue
                key = (ia, ib) if ia < ib else (ib, ia)
                if checked < 5000:
                    checked += 1
                    if media.same_media(pa, pb):
                        relations.append(key)
                        media_ev[key] = "body"
                        continue
                if want == "video" and da and db and dims[ia] and dims[ia] == dims[ib] \
                        and 0.5 <= ratio <= 2.0:
                    relations.append(key)
                    media_ev[key] = "heuristic"
                elif want == "audio":
                    ta = (str(pra.get("title", "")).strip().lower(),
                          str(pra.get("artist", "")).strip().lower())
                    tb = (str(prb.get("title", "")).strip().lower(),
                          str(prb.get("artist", "")).strip().lower())
                    if ta[0] and ta == tb:
                        relations.append(key)
                        media_ev[key] = "tags"

    # 4c3. screenshot & burst cleanup (opt-in): same folder, near frames
    clutter_pairs: set[tuple[int, int]] = set()
    if opts.get("photo_clutter", False):
        imgs = [i for i in range(n) if phashes[i] is not None]
        thr_c = int(opts["image_threshold"]) + 2
        for a in range(len(imgs)):
            ia = imgs[a]
            for b in range(a + 1, len(imgs)):
                ib = imgs[b]
                if abs(files[ia][2] - files[ib][2]) > 600:
                    continue
                if detect.hamming(phashes[ia], phashes[ib]) > thr_c:  # type: ignore[arg-type]
                    continue
                if os.path.dirname(files[ia][0]) != os.path.dirname(files[ib][0]):
                    continue
                if _clutter_family(
                        os.path.basename(files[ia][0]), files[ia][2],
                        os.path.basename(files[ib][0]), files[ib][2]):
                    key = (ia, ib) if ia < ib else (ib, ia)
                    relations.append(key)
                    clutter_pairs.add(key)

    dsu = detect.DSU(n)
    for a, b in relations:
        dsu.union(a, b)

    # 4d. visually similar images (content-based descriptors)
    visual_scores: dict[tuple[int, int], float] = {}
    if opts.get("visual_enabled", True):
        vis_idx = [i for i in range(n) if kinds[i] == "image" and visual_vecs[i] is not None]
        if len(vis_idx) >= 2:
            thr = float(opts.get("visual_threshold", 0.88))
            loose = max(0.5, thr - 0.12)

            # all cosine pairs above the loose floor (NumPy fast path or pure
            # Python), as (score, global i, global j) sorted strongest first
            cand = [
                (s, vis_idx[a], vis_idx[b])
                for s, a, b in detect.visual_candidate_pairs(
                    [visual_vecs[i] for i in vis_idx], loose)
            ]

            # ORB verification for pairs that just miss the threshold: strong
            # local-feature agreement (same object/scene under crop/rotation)
            # can push them over the line. Deliberately strict to avoid false
            # matches on repetitive structures.
            des_cache: dict[int, object] = {}
            verified = list(cand)
            band_lo = thr - 0.10
            marginal = [k for k, (s, _, _) in enumerate(verified) if band_lo <= s < thr]
            if len(marginal) <= 3000:

                def _des(gi: int):
                    if gi not in des_cache:
                        des_cache[gi] = detect.orb_descriptors(files[gi][0])
                    return des_cache[gi]

                for k in marginal[:3000]:
                    s, gi, gj = verified[k]
                    bonus = detect.orb_match_bonus(_des(gi), _des(gj))
                    if bonus:
                        verified[k] = (s + bonus, gi, gj)

            floor = max(0.5, thr - 0.08)
            for s, gi, gj in verified:
                if s >= floor:
                    key = (gi, gj) if gi < gj else (gj, gi)
                    if key not in visual_scores or visual_scores[key] < s:
                        visual_scores[key] = s

            # average-linkage merge with a similarity floor: two clusters join
            # only when no cross pair is clearly unrelated (below floor) and
            # the average cross similarity reaches the threshold. Keeps
            # look-alike groups coherent without chain-merging drift.
            vis_set = set(vis_idx)
            comps: dict[int, set[int]] = defaultdict(set)
            for i in range(n):
                comps[dsu.find(i)].add(i)
            for (gi, gj), s in sorted(visual_scores.items(), key=lambda kv: -kv[1]):
                ri, rj = dsu.find(gi), dsu.find(gj)
                if ri == rj:
                    continue
                a_set, b_set = comps.get(ri), comps.get(rj)
                if not a_set or not b_set:
                    continue
                cross: list[float] = []
                ok = True
                for a in a_set:
                    if a not in vis_set:
                        continue
                    for b in b_set:
                        if b not in vis_set:
                            continue
                        key = (a, b) if a < b else (b, a)
                        sc = visual_scores.get(key)
                        if sc is None:
                            ok = False
                            break
                        cross.append(sc)
                    if not ok:
                        break
                if ok and cross and sum(cross) / len(cross) >= thr:
                    dsu.union(ri, rj)
                    merged = comps.pop(ri, set()) | comps.pop(rj, set())
                    comps[dsu.find(ri)] = merged

    # collect final clusters
    final: dict[int, list[int]] = defaultdict(list)
    for i in range(n):
        final[dsu.find(i)].append(i)
    clusters = [c for c in final.values() if len(c) > 1]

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
        all_video = all(m["kind"] == "video" for m in metas)
        all_audio = all(m["kind"] == "audio" for m in metas)

        worst = 0
        similarity = None
        if len(hashes) == 1:
            kind, label = "exact", "Identical"
        elif all_video:
            kind = "near-video"
            evs = {media_ev[tuple(sorted((i, j)))] for i in members for j in members
                   if i < j and tuple(sorted((i, j))) in media_ev}
            label = ("Same video (only metadata differs)" if evs == {"body"}
                     else "Same video? (check carefully)")
        elif all_audio:
            kind = "near-audio"
            evs = {media_ev[tuple(sorted((i, j)))] for i in members for j in members
                   if i < j and tuple(sorted((i, j))) in media_ev}
            if evs == {"body"}:
                label = "Same song (only metadata differs)"
            elif evs == {"tags"}:
                label = "Same song (different quality)"
            else:
                label = "Same song? (check carefully)"
        elif all_images:
            idx_in = [i for i in members if phashes[i] is not None]
            for a in range(len(idx_in)):
                for b in range(a + 1, len(idx_in)):
                    worst = max(worst, detect.hamming(phashes[idx_in[a]], phashes[idx_in[b]]))  # type: ignore[index]
            if worst <= int(opts["image_threshold"]):
                kind = "near-image"
                label = "Nearly identical" if worst <= 3 else ("Very similar" if worst <= 8 else "Similar")
                if any(tuple(sorted((i, j))) in clutter_pairs
                       for i in members for j in members if i < j):
                    label = "Screenshot/burst series"
            else:
                kind = "visual"
                vis_members = [i for i in members if visual_vecs[i] is not None]
                if len(vis_members) >= 2:
                    similarity = detect.min_pair_similarity(
                        [visual_vecs[i] for i in vis_members])  # type: ignore[misc]
                else:
                    similarity = 0.0
                label = "Look-alike only"
        elif all_text:
            idx_in = [i for i in members if shashes[i] is not None]
            for a in range(len(idx_in)):
                for b in range(a + 1, len(idx_in)):
                    worst = max(worst, detect.hamming(shashes[idx_in[a]], shashes[idx_in[b]]))  # type: ignore[index]
            kind = "near-text"
            label = "Nearly identical" if worst <= 3 else ("Very similar" if worst <= 8 else "Similar")
        else:
            kind, label = "mixed", "Related"

        # recommend which copy to keep: best resolution, longest duration
        # (videos/songs), then biggest file, then oldest
        probe_by_path = {files[i][0]: (probes[i] or {}) for i in members}

        def keep_key(m: dict):
            pr = probe_by_path.get(m["path"], {})
            px = 0
            if m["dims"]:
                px = m["dims"][0] * m["dims"][1]
            dur = float(pr.get("duration") or 0)
            return (-px, -dur, -m["size"], m["mtime"])

        recommended = min(metas, key=keep_key)
        total = sum(m["size"] for m in metas)
        reclaimable = total - max(m["size"] for m in metas)

        metas.sort(key=lambda m: (m["path"] != recommended["path"], -m["size"], m["rel"]))
        groups.append({
            "id": f"g{len(groups)}",
            "kind": kind,
            "label": label,
            "distance": worst,
            "similarity": similarity,
            "reclaimable": reclaimable,
            "total_size": total,
            "recommended": recommended["path"],
            "preselect": kind in ("exact", "near-image", "near-text"),
            "files": metas,
        })

    groups.sort(key=lambda g: (-g["reclaimable"], -len(g["files"])))
    for i, g in enumerate(groups):
        g["id"] = f"g{i}"

    with job._lock:
        job.groups = groups
        job.phase = "done"
        job.current = ""
