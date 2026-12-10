"""Recoverable trash for approved deletions.

Deleted files are moved into ``<scan-root>/.ai-dedup-trash/<scan-id>/`` (same
filesystem, so moves are cheap) together with a manifest.json that allows
restoring them later. "Empty trash" is the only permanent operation.
"""

from __future__ import annotations

import json
import shutil
import time
from pathlib import Path

from .config import is_protected

TRASH_DIR_NAME = ".ai-dedup-trash"


class TrashError(Exception):
    pass


def _unique_dest(dest: Path) -> Path:
    if not dest.exists():
        return dest
    stem, suffix = dest.stem, dest.suffix
    for i in range(1, 10_000):
        cand = dest.with_name(f"{stem}.restored-{i}{suffix}")
        if not cand.exists():
            return cand
    raise TrashError(f"Cannot find a free name near {dest}")


class Trash:
    def __init__(self, root: Path) -> None:
        self.root = Path(root)
        self.base = self.root / TRASH_DIR_NAME

    # -- internals ----------------------------------------------------------
    def _session(self, scan_id: str) -> Path:
        return self.base / scan_id

    def _manifest(self, scan_id: str) -> Path:
        return self._session(scan_id) / "manifest.json"

    def _load(self, scan_id: str) -> list[dict]:
        mp = self._manifest(scan_id)
        if not mp.exists():
            return []
        try:
            return json.loads(mp.read_text()).get("entries", [])
        except (OSError, json.JSONDecodeError):
            return []

    def _save(self, scan_id: str, entries: list[dict]) -> None:
        mp = self._manifest(scan_id)
        mp.parent.mkdir(parents=True, exist_ok=True)
        mp.write_text(json.dumps({"entries": entries}, indent=1))

    # -- operations ---------------------------------------------------------
    def move(self, scan_id: str, src: Path) -> dict:
        """Move one file into the trash; returns the manifest entry."""
        src = Path(src)
        try:
            rel = src.relative_to(self.root)
        except ValueError:
            raise TrashError(f"{src} is outside the scan root")
        reason = is_protected(src)
        if reason:
            raise TrashError(f"Refused to delete {src}: {reason}")
        dest = _unique_dest(self._session(scan_id) / rel)
        dest.parent.mkdir(parents=True, exist_ok=True)
        size = src.stat().st_size
        shutil.move(str(src), str(dest))
        entry = {
            "orig": str(src),
            "trash": str(dest),
            "rel": str(rel),
            "size": size,
            "ts": time.time(),
        }
        entries = self._load(scan_id)
        entries.append(entry)
        self._save(scan_id, entries)
        return entry

    def list(self, scan_id: str) -> list[dict]:
        return self._load(scan_id)

    def restore(self, scan_id: str, items: list[str] | None = None) -> dict:
        """Restore selected entries (by trash path) or all when items is empty."""
        entries = self._load(scan_id)
        wanted = set(items or [])
        kept: list[dict] = []
        restored: list[str] = []
        errors: list[str] = []
        for e in entries:
            if wanted and e["trash"] not in wanted:
                kept.append(e)
                continue
            src = Path(e["trash"])
            dest = Path(e["orig"])
            try:
                if not src.exists():
                    errors.append(f"missing in trash: {src}")
                    continue
                if dest.exists():
                    dest = _unique_dest(dest)
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(src), str(dest))
                restored.append(str(dest))
            except OSError as exc:
                errors.append(f"{src}: {exc}")
                kept.append(e)
        self._save(scan_id, kept)
        return {"restored": restored, "errors": errors, "remaining": len(kept)}

    def empty(self, scan_id: str) -> dict:
        session = self._session(scan_id)
        entries = self._load(scan_id)
        freed = sum(e.get("size", 0) for e in entries)
        if session.exists():
            shutil.rmtree(session)
        return {"removed": len(entries), "freed": freed}
