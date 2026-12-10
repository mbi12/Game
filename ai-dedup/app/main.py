"""Doppel — AI duplicate cleaner. FastAPI app + REST API."""

from __future__ import annotations

import io
import os
import threading
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from . import detect
from .config import APP_NAME, APP_VERSION
from .scanner import ScanJob, run_scan
from .trash import Trash, TrashError

app = FastAPI(title=APP_NAME, version=APP_VERSION)

JOBS: dict[str, ScanJob] = {}
_LOCK = threading.Lock()
_THUMB_CACHE: dict[tuple[str, int, int], bytes] = {}

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

class ScanRequest(BaseModel):
    root: str
    include_hidden: bool = False
    min_size: int = Field(default=1, ge=0)
    image_threshold: int = Field(default=6, ge=0, le=32)
    text_threshold: int = Field(default=3, ge=0, le=32)
    visual_enabled: bool = True
    visual_threshold: float = Field(default=0.88, ge=0.5, le=0.995)
    max_files: int = Field(default=200_000, ge=1, le=2_000_000)


class DeleteRequest(BaseModel):
    scan_id: str
    paths: list[str]
    mode: str = "trash"          # validated in the endpoint (works on pydantic v1+v2)


class TrashRequest(BaseModel):
    scan_id: str
    items: list[str] = []          # trash paths; empty = all


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _get_job(scan_id: str) -> ScanJob:
    job = JOBS.get(scan_id)
    if job is None:
        raise HTTPException(404, f"Unknown scan: {scan_id}")
    return job


def _abs(p: str) -> str:
    return os.path.abspath(os.path.expanduser(p))


def _under_root(path_str: str, root: Path) -> bool:
    try:
        Path(path_str).relative_to(root)
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------------------
# Static + config
# ---------------------------------------------------------------------------

@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/config")
def config() -> dict:
    return {
        "app": APP_NAME,
        "version": APP_VERSION,
        "default_root": os.environ.get("DOPPEL_ROOT") or str(Path.home()),
        "home": str(Path.home()),
    }


@app.get("/api/browse")
def browse(path: str = "/") -> dict:
    """List a directory of the machine the server runs on (root-first browsing)."""
    d = Path(os.path.expanduser(path or "/"))
    try:
        d = d.resolve(strict=True)
    except (FileNotFoundError, RuntimeError):
        raise HTTPException(400, f"Not a directory: {path}")
    if not d.is_dir():
        raise HTTPException(400, f"Not a directory: {d}")
    entries = []
    try:
        children = sorted(d.iterdir(), key=lambda e: (not e.is_dir(), e.name.lower()))
    except PermissionError:
        raise HTTPException(403, f"Permission denied: {d}")
    for child in children[:1000]:
        try:
            is_dir = child.is_dir()
        except OSError:
            continue
        entries.append({"name": child.name, "is_dir": is_dir})
    return {
        "path": str(d),
        "parent": str(d.parent) if d.parent != d else None,
        "entries": entries,
    }


# ---------------------------------------------------------------------------
# Scanning
# ---------------------------------------------------------------------------

@app.post("/api/scan")
def start_scan(req: ScanRequest) -> dict:
    root = Path(os.path.expanduser(req.root))
    try:
        root = root.resolve(strict=True)
    except FileNotFoundError:
        raise HTTPException(400, f"Root does not exist: {req.root}")
    if not root.is_dir():
        raise HTTPException(400, f"Root must be a directory: {root}")

    opts = req.model_dump(exclude={"root"})
    job = ScanJob(root, opts)
    with _LOCK:
        JOBS[job.id] = job
    threading.Thread(target=run_scan, args=(job,), daemon=True).start()
    return {"scan_id": job.id}


@app.get("/api/scan/{scan_id}")
def scan_status(scan_id: str) -> dict:
    return _get_job(scan_id).status()


@app.get("/api/scan/{scan_id}/groups")
def scan_groups(scan_id: str) -> dict:
    job = _get_job(scan_id)
    return {"scan_id": scan_id, "phase": job.phase, "groups": job.snapshot_groups()}


@app.get("/api/thumb")
def thumbnail(scan_id: str, p: str) -> Response:
    job = _get_job(scan_id)
    ap = _abs(p)
    if not _under_root(ap, job.root):
        raise HTTPException(400, "Path outside scan root")
    path = Path(ap)
    if not path.is_file():
        raise HTTPException(404, "Not a file")
    try:
        st = path.stat()
    except OSError:
        raise HTTPException(404, "Unavailable")
    key = (ap, int(st.st_mtime), st.st_size)
    data = _THUMB_CACHE.get(key)
    if data is None:
        try:
            with Image.open(path) as img:
                img = img.convert("RGB")
                img.thumbnail((320, 320), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=80)
                data = buf.getvalue()
        except Exception:
            raise HTTPException(415, "Not a readable image")
        if len(_THUMB_CACHE) > 2000:
            _THUMB_CACHE.clear()
        _THUMB_CACHE[key] = data
    return Response(data, media_type="image/jpeg",
                    headers={"Cache-Control": "private, max-age=3600"})


# ---------------------------------------------------------------------------
# Deletion (review-first)
# ---------------------------------------------------------------------------

@app.post("/api/delete")
def delete_files(req: DeleteRequest) -> dict:
    job = _get_job(req.scan_id)
    if job.phase not in ("done", "error"):
        raise HTTPException(409, "Scan is still running")
    if req.mode not in ("trash", "permanent"):
        raise HTTPException(400, "mode must be 'trash' or 'permanent'")
    root = job.root

    allowed: dict[str, str] = {}
    for g in job.snapshot_groups():
        for f in g["files"]:
            allowed[f["path"]] = g["id"]

    selected: set[str] = set()
    rejected: list[dict] = []
    for p in req.paths:
        ap = _abs(p)
        if ap not in allowed:
            rejected.append({"path": p, "reason": "not part of this scan's duplicates"})
        elif not _under_root(ap, root):
            rejected.append({"path": p, "reason": "outside scan root"})
        else:
            selected.add(ap)

    # A group must keep at least one surviving copy.
    for g in job.snapshot_groups():
        members = {f["path"] for f in g["files"]}
        doomed = members & selected
        if doomed and len(members - doomed) == 0:
            selected -= doomed
            for p in doomed:
                rejected.append({"path": p, "reason": "would delete the last copy in its group"})

    trash = Trash(root)
    deleted: list[dict] = []
    freed = 0
    for ap in sorted(selected):
        src = Path(ap)
        if not src.is_file():
            rejected.append({"path": ap, "reason": "no longer exists"})
            continue
        try:
            size = src.stat().st_size
            if req.mode == "trash":
                entry = trash.move(job.id, src)
                deleted.append({"path": ap, "size": size, "trashed_to": entry["trash"]})
            else:
                src.unlink()
                deleted.append({"path": ap, "size": size, "permanently_deleted": True})
            freed += size
        except (OSError, TrashError) as exc:
            rejected.append({"path": ap, "reason": str(exc)})

    return {
        "deleted": deleted,
        "deleted_count": len(deleted),
        "freed": freed,
        "mode": req.mode,
        "rejected": rejected,
    }


# ---------------------------------------------------------------------------
# Trash management
# ---------------------------------------------------------------------------

@app.get("/api/scan/{scan_id}/trash")
def trash_list(scan_id: str) -> dict:
    job = _get_job(scan_id)
    return {"scan_id": scan_id, "entries": Trash(job.root).list(scan_id)}


@app.post("/api/trash/restore")
def trash_restore(req: TrashRequest) -> dict:
    job = _get_job(req.scan_id)
    try:
        return Trash(job.root).restore(req.scan_id, req.items or None)
    except TrashError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/trash/empty")
def trash_empty(req: TrashRequest) -> dict:
    job = _get_job(req.scan_id)
    try:
        return Trash(job.root).empty(req.scan_id)
    except TrashError as exc:
        raise HTTPException(400, str(exc))
