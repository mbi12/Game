"""Extra tools: biggest files, storage map, old files, junk sweep,
recent-download duplicate check, and trash auto-purge.

Everything here walks metadata only (except the duplicate check, which hashes
size-matching candidates) and always respects protected paths.
"""

from __future__ import annotations

import os
import time
from pathlib import Path

from .config import is_protected
from .detect import sha256_file
from .trash import TRASH_DIR_NAME

JUNK_NAMES = {".ds_store", "thumbs.db", "desktop.ini"}
JUNK_EXTS = {".tmp", ".part", ".crdownload", ".download", ".opdownload", ".cache"}


def _walk_files(root: Path, max_files: int = 300_000):
    """Yield (path, size, mtime) for regular files, skipping protected paths."""
    count = 0
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [d for d in dirnames if not is_protected(os.path.join(dirpath, d))]
        for name in filenames:
            full = os.path.join(dirpath, name)
            if is_protected(full):
                continue
            try:
                st = os.lstat(full)
            except OSError:
                continue
            if not os.path.isfile(full):
                continue
            yield full, st.st_size, st.st_mtime
            count += 1
            if count >= max_files:
                return


def biggest_files(root: str, limit: int = 100) -> list[dict]:
    items = [
        {"path": p, "size": s, "mtime": m}
        for p, s, m in _walk_files(Path(root))
    ]
    items.sort(key=lambda x: -x["size"])
    return items[:limit]


def folder_sizes(root: str, max_depth: int = 2) -> list[dict]:
    """Sizes of folders at depth 1..max_depth, largest first (storage map)."""
    rootp = Path(root)
    totals: dict[str, int] = {}

    def _rel_depth(p: str) -> int:
        try:
            return len(Path(p).relative_to(rootp).parts)
        except ValueError:
            return 99

    for p, s, _ in _walk_files(rootp):
        rel = Path(p).relative_to(rootp)
        for d in range(1, min(max_depth, len(rel.parts)) + 1):
            key = str(rel.parts[:d])
            totals[key] = totals.get(key, 0) + s
    out = [
        {"folder": k.replace("'", "").replace("(", "").replace(")", "").replace(",", "/"),
         "size": v}
        for k, v in totals.items()
    ]
    out.sort(key=lambda x: -x["size"])
    return out[:60]


def old_files(root: str, days: int = 180, limit: int = 200) -> list[dict]:
    cutoff = time.time() - days * 86400
    items = [
        {"path": p, "size": s, "mtime": m}
        for p, s, m in _walk_files(Path(root))
        if m < cutoff
    ]
    items.sort(key=lambda x: -x["size"])
    return items[:limit]


def junk_find(root: str, limit: int = 500) -> dict:
    """Categorized junk: empty folders, zero-byte files, partial downloads."""
    rootp = Path(root)
    empty_dirs: list[str] = []
    for dirpath, dirnames, filenames in os.walk(rootp, followlinks=False):
        dirnames[:] = [d for d in dirnames if not is_protected(os.path.join(dirpath, d))]
        if dirpath != str(rootp) and not dirnames and not filenames:
            if not is_protected(dirpath):
                empty_dirs.append(dirpath)
    zero: list[dict] = []
    partials: list[dict] = []
    litter: list[dict] = []
    for p, s, m in _walk_files(rootp):
        ext = os.path.splitext(p)[1].lower()
        name = os.path.basename(p).lower()
        if s == 0:
            zero.append({"path": p, "size": s, "mtime": m})
        elif ext in JUNK_EXTS:
            partials.append({"path": p, "size": s, "mtime": m})
        elif name in JUNK_NAMES:
            litter.append({"path": p, "size": s, "mtime": m})
    return {
        "empty_folders": empty_dirs[:limit],
        "zero_byte": zero[:limit],
        "partial_downloads": partials[:limit],
        "litter": litter[:limit],
    }


def recent_dupes(root: str, days: int = 7, limit: int = 100) -> list[dict]:
    """Files from the last `days` that already exist elsewhere in the tree
    (same size, then same content hash)."""
    rootp = Path(root)
    cutoff = time.time() - days * 86400
    by_size: dict[int, list[str]] = {}
    recent: list[tuple[str, int, float]] = []
    for p, s, m in _walk_files(rootp):
        by_size.setdefault(s, []).append(p)
        if m >= cutoff:
            recent.append((p, s, m))
    recent.sort(key=lambda x: -x[2])
    out: list[dict] = []
    for p, s, m in recent[:limit]:
        cands = [c for c in by_size.get(s, []) if c != p]
        if not cands:
            continue
        h = sha256_file(p)
        for c in cands:
            if c == p:
                continue
            if sha256_file(c) == h:
                out.append({"path": p, "size": s, "mtime": m, "existing": c})
                break
    return out


def purge_old_trash(root: str, days: int) -> int:
    """Delete trash sessions older than `days` (0 = never). Returns freed bytes."""
    if days <= 0:
        return 0
    base = Path(root) / TRASH_DIR_NAME
    if not base.is_dir():
        return 0
    cutoff = time.time() - days * 86400
    freed = 0
    for session in sorted(base.iterdir()):
        try:
            if not session.is_dir():
                continue
            newest = max(
                (os.lstat(str(f)).st_mtime for f in session.rglob("*") if f.is_file()),
                default=0.0,
            )
            if newest and newest < cutoff:
                for f in session.rglob("*"):
                    if f.is_file():
                        try:
                            freed += f.stat().st_size
                        except OSError:
                            pass
                import shutil
                shutil.rmtree(session, ignore_errors=True)
        except OSError:
            continue
    return freed
