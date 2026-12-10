"""Doppel HTTP server — standard library only.

The whole app runs on Python's built-in http server plus Pillow/NumPy, so it
works everywhere Python runs (desktop, Termux on Android, servers) with no
compiled dependencies and any modern Python version.
"""

from __future__ import annotations

import io
import json
import mimetypes
import os
import re
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image

from .config import APP_NAME, APP_VERSION, is_protected, load_state, save_state
from .scanner import ScanJob, run_scan
from .trash import Trash, TrashError
from . import tools as tools_mod

JOBS: dict[str, ScanJob] = {}
_LOCK = threading.Lock()
_THUMB_CACHE: dict[tuple[str, int, int], bytes] = {}

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


class HTTPError(Exception):
    def __init__(self, status: int, msg: str) -> None:
        super().__init__(msg)
        self.status = status
        self.msg = msg


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _get_job(scan_id: str) -> ScanJob:
    job = JOBS.get(scan_id)
    if job is None:
        raise HTTPError(404, f"Unknown scan: {scan_id}")
    return job


def _abs(p: str) -> str:
    return os.path.abspath(os.path.expanduser(p))


def _under_root(path_str: str, root: Path) -> bool:
    try:
        Path(path_str).relative_to(root)
        return True
    except ValueError:
        return False


def _need(cond: bool, msg: str) -> None:
    if not cond:
        raise HTTPError(400, msg)


def _platform() -> str:
    if os.environ.get("PREFIX", "").startswith("/data/data/com.termux"):
        return "android"
    if os.path.isdir("/sdcard") and os.path.isdir("/data/data"):
        return "android"      # the bundled Android (APK) build
    return "other"


def _quick_roots() -> list[dict]:
    """Friendly scan targets shown as one-tap buttons in the UI."""
    out: list[dict] = []

    def add(label: str, path: str) -> None:
        p = Path(path).expanduser()
        try:
            if p.is_dir():
                out.append({"label": label, "path": str(p)})
        except OSError:
            pass

    if _platform() == "android":
        add("All phone storage", "/sdcard")
        add("Camera photos", "/sdcard/DCIM")
        add("Pictures", "/sdcard/Pictures")
        add("Download", "/sdcard/Download")
        add("Documents", "/sdcard/Documents")
        add("Music", "/sdcard/Music")
        try:  # a physical SD card shows up as /storage/XXXX-XXXX
            for child in Path("/storage").iterdir():
                if re.fullmatch(r"[0-9A-F]{4}-[0-9A-F]{4}", child.name):
                    add("SD card", str(child))
        except OSError:
            pass
    else:
        add("Home folder", str(Path.home()))
        add("Whole computer", "/")
    return out


# ---------------------------------------------------------------------------
# request handler
# ---------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Doppel"

    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    # -- response helpers ---------------------------------------------------
    def _json(self, obj, status: int = 200) -> None:
        data = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _err(self, status: int, msg: str) -> None:
        self._json({"detail": msg}, status)

    def _bytes(self, data: bytes, ctype: str, cache: str = "no-cache") -> None:
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(data)

    def _file(self, path: Path, ctype: str | None = None) -> None:
        if not path.is_file():
            raise HTTPError(404, f"Not found: {path.name}")
        if ctype is None:
            ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        self._bytes(path.read_bytes(), ctype)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        try:
            obj = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            raise HTTPError(400, "Invalid JSON body")
        _need(isinstance(obj, dict), "Body must be a JSON object")
        return obj

    # -- routing ------------------------------------------------------------
    def do_GET(self) -> None:
        try:
            u = urlparse(self.path)
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            p = u.path

            if p == "/":
                return self._file(STATIC_DIR / "index.html", "text/html; charset=utf-8")
            if p.startswith("/static/"):
                rel = p[len("/static/"):]
                target = (STATIC_DIR / rel).resolve()
                if not str(target).startswith(str(STATIC_DIR.resolve())):
                    raise HTTPError(404, "Not found")
                return self._file(target)
            if p == "/api/config":
                return self._api_config()
            if p == "/api/browse":
                return self._api_browse(q.get("path", "/"))
            if p == "/api/thumb":
                return self._api_thumb(q.get("scan_id", ""), q.get("p", ""))
            if p == "/api/state":
                return self._json(load_state())
            if p == "/api/media":
                return self._api_media(q)
            if p == "/api/tools/biggest":
                return self._json({"items": tools_mod.biggest_files(
                    q.get("path", "/"), int(q.get("limit", "100")))})
            if p == "/api/tools/sizes":
                return self._json({"items": tools_mod.folder_sizes(q.get("path", "/"))})
            if p == "/api/tools/old":
                return self._json({"items": tools_mod.old_files(
                    q.get("path", "/"), int(q.get("days", "180")))})
            if p == "/api/tools/junk":
                return self._json(tools_mod.junk_find(q.get("path", "/")))
            if p == "/api/tools/recent":
                return self._json({"items": tools_mod.recent_dupes(
                    q.get("path", "/"), int(q.get("days", "7")))})

            m = re.fullmatch(r"/api/scan/([A-Za-z0-9]+)", p)
            if m:
                return self._json(_get_job(m.group(1)).status())
            m = re.fullmatch(r"/api/scan/([A-Za-z0-9]+)/groups", p)
            if m:
                job = _get_job(m.group(1))
                return self._json({"scan_id": job.id, "phase": job.phase,
                                   "groups": job.snapshot_groups()})
            m = re.fullmatch(r"/api/scan/([A-Za-z0-9]+)/trash", p)
            if m:
                job = _get_job(m.group(1))
                return self._json({"scan_id": job.id, "entries": Trash(job.root).list(job.id)})

            raise HTTPError(404, "Not found")
        except HTTPError as e:
            self._err(e.status, e.msg)
        except Exception:
            self._err(500, traceback.format_exc(limit=4))

    def do_POST(self) -> None:
        try:
            p = urlparse(self.path).path
            if p == "/api/scan":
                return self._api_scan(self._body())
            if p == "/api/delete":
                return self._api_delete(self._body())
            if p == "/api/trash/restore":
                return self._api_trash_op(self._body(), restore=True)
            if p == "/api/trash/empty":
                return self._api_trash_op(self._body(), restore=False)
            if p == "/api/tools/delete":
                return self._api_tools_delete(self._body())
            if p == "/api/tools/rmdir":
                return self._api_tools_rmdir(self._body())
            if p == "/api/state":
                return self._api_state_save(self._body())
            raise HTTPError(404, "Not found")
        except HTTPError as e:
            self._err(e.status, e.msg)
        except Exception:
            self._err(500, traceback.format_exc(limit=4))

    # -- API endpoints ------------------------------------------------------
    def _api_config(self) -> None:
        self._json({
            "app": APP_NAME,
            "version": APP_VERSION,
            "default_root": os.environ.get("DOPPEL_ROOT") or str(Path.home()),
            "home": str(Path.home()),
            "platform": _platform(),
            "quick_roots": _quick_roots(),
            "state": load_state(),
        })

    def _api_browse(self, path: str) -> None:
        d = Path(os.path.expanduser(path or "/"))
        try:
            d = d.resolve(strict=True)
        except (FileNotFoundError, RuntimeError):
            raise HTTPError(400, f"Not a directory: {path}")
        if not d.is_dir():
            raise HTTPError(400, f"Not a directory: {d}")
        try:
            children = sorted(d.iterdir(), key=lambda e: (not e.is_dir(), e.name.lower()))
        except PermissionError:
            raise HTTPError(403, f"Permission denied: {d}")
        entries = []
        for child in children[:1000]:
            try:
                is_dir = child.is_dir()
            except OSError:
                continue
            entries.append({"name": child.name, "is_dir": is_dir})
        self._json({
            "path": str(d),
            "parent": str(d.parent) if d.parent != d else None,
            "entries": entries,
        })

    def _api_scan(self, body: dict) -> None:
        root_str = body.get("root")
        _need(isinstance(root_str, str) and root_str.strip(), "'root' is required")
        root = Path(root_str.strip()).expanduser()
        try:
            root = root.resolve(strict=True)
        except FileNotFoundError:
            raise HTTPError(400, f"Root does not exist: {root_str}")
        if not root.is_dir():
            raise HTTPError(400, f"Root must be a directory: {root}")

        def num(key, default, lo, hi, cast):
            v = body.get(key, default)
            if v is None:
                v = default
            _need(isinstance(v, (int, float)) and not isinstance(v, bool),
                  f"'{key}' must be a number")
            v = cast(v)
            _need(lo <= v <= hi, f"'{key}' must be between {lo} and {hi}")
            return v

        def flag(key, default):
            v = body.get(key, default)
            _need(isinstance(v, bool), f"'{key}' must be true or false")
            return v

        opts = {
            "include_hidden": flag("include_hidden", False),
            "min_size": num("min_size", 1, 0, 1 << 40, int),
            "image_threshold": num("image_threshold", 6, 0, 32, int),
            "text_threshold": num("text_threshold", 3, 0, 32, int),
            "visual_enabled": flag("visual_enabled", False),
            "visual_threshold": num("visual_threshold", 0.88, 0.5, 0.995, float),
            "video_enabled": flag("video_enabled", True),
            "song_enabled": flag("song_enabled", True),
            "photo_clutter": flag("photo_clutter", False),
            "max_files": num("max_files", 200_000, 1, 2_000_000, int),
        }
        job = ScanJob(root, opts)
        with _LOCK:
            JOBS[job.id] = job
        threading.Thread(target=run_scan, args=(job,), daemon=True).start()
        self._json({"scan_id": job.id})

    def _api_thumb(self, scan_id: str, p: str) -> None:
        job = _get_job(scan_id)
        ap = _abs(p)
        if not _under_root(ap, job.root):
            raise HTTPError(400, "Path outside scan root")
        path = Path(ap)
        if not path.is_file():
            raise HTTPError(404, "Not a file")
        try:
            st = path.stat()
        except OSError:
            raise HTTPError(404, "Unavailable")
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
                raise HTTPError(415, "Not a readable image")
            if len(_THUMB_CACHE) > 2000:
                _THUMB_CACHE.clear()
            _THUMB_CACHE[key] = data
        self._bytes(data, "image/jpeg", cache="private, max-age=3600")

    def _api_delete(self, body: dict) -> None:
        scan_id = body.get("scan_id", "")
        paths = body.get("paths")
        mode = body.get("mode", "trash")
        _need(isinstance(scan_id, str) and scan_id, "'scan_id' is required")
        _need(isinstance(paths, list) and all(isinstance(x, str) for x in paths),
              "'paths' must be a list of strings")
        _need(mode in ("trash", "permanent"), "mode must be 'trash' or 'permanent'")
        job = _get_job(scan_id)
        if job.phase not in ("done", "error"):
            raise HTTPError(409, "Scan is still running")
        root = job.root

        allowed: dict[str, str] = {}
        for g in job.snapshot_groups():
            for f in g["files"]:
                allowed[f["path"]] = g["id"]

        selected: set[str] = set()
        rejected: list[dict] = []
        for p in paths:
            ap = _abs(p)
            reason = is_protected(ap)
            if reason:
                rejected.append({"path": p, "reason": reason})
            elif ap not in allowed:
                rejected.append({"path": p, "reason": "not part of this scan's duplicates"})
            elif not _under_root(ap, root):
                rejected.append({"path": p, "reason": "outside scan root"})
            else:
                selected.add(ap)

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
                if mode == "trash":
                    entry = trash.move(job.id, src)
                    deleted.append({"path": ap, "size": size, "trashed_to": entry["trash"]})
                else:
                    src.unlink()
                    deleted.append({"path": ap, "size": size, "permanently_deleted": True})
                freed += size
            except (OSError, TrashError) as exc:
                rejected.append({"path": ap, "reason": str(exc)})

        _write_widget_state(root, last_clean=freed)
        self._json({
            "deleted": deleted,
            "deleted_count": len(deleted),
            "freed": freed,
            "mode": mode,
            "rejected": rejected,
        })

    def _api_trash_op(self, body: dict, restore: bool) -> None:
        scan_id = body.get("scan_id", "")
        items = body.get("items", [])
        _need(isinstance(scan_id, str) and scan_id, "'scan_id' is required")
        _need(isinstance(items, list) and all(isinstance(x, str) for x in items),
              "'items' must be a list of strings")
        job = _get_job(scan_id)
        trash = Trash(job.root)
        try:
            if restore:
                self._json(trash.restore(scan_id, items or None))
            else:
                self._json(trash.empty(scan_id))
        except TrashError as exc:
            raise HTTPError(400, str(exc))

    # -- media preview & tools ----------------------------------------------

    def _api_media(self, q: dict) -> None:
        p = _abs(q.get("p", ""))
        rid = q.get("scan_id", "")
        if rid:
            root = _get_job(rid).root
        else:
            root = Path(_abs(q.get("root", "/")))
        _need(_under_root(p, root), "outside root")
        _need(not is_protected(p), "protected path")
        path = Path(p)
        _need(path.is_file(), "not a file")
        ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    if m.group(2):
                        end = min(int(m.group(2)), size - 1)
                else:
                    start = max(0, size - int(m.group(2)))
                status = 206
        end = max(start, end)
        with open(path, "rb") as f:
            f.seek(start)
            data = f.read(end - start + 1)
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Accept-Ranges", "bytes")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        self.wfile.write(data)

    def _api_tools_delete(self, body: dict) -> None:
        root = Path(_abs(body.get("root", "")))
        paths = body.get("paths")
        mode = body.get("mode", "trash")
        _need(root.is_dir(), "root must be an existing directory")
        _need(isinstance(paths, list) and all(isinstance(x, str) for x in paths),
              "'paths' must be a list of strings")
        _need(mode in ("trash", "permanent"), "mode must be 'trash' or 'permanent'")
        deleted: list[dict] = []
        rejected: list[dict] = []
        freed = 0
        trash = Trash(root)
        for p in paths:
            ap = _abs(p)
            reason = is_protected(ap)
            if reason:
                rejected.append({"path": p, "reason": reason})
                continue
            if not _under_root(ap, root):
                rejected.append({"path": p, "reason": "outside root"})
                continue
            src = Path(ap)
            if not src.is_file():
                rejected.append({"path": p, "reason": "no longer exists"})
                continue
            try:
                size = src.stat().st_size
                if mode == "trash":
                    entry = trash.move("tools", src)
                    deleted.append({"path": ap, "size": size, "trashed_to": entry["trash"]})
                else:
                    src.unlink()
                    deleted.append({"path": ap, "size": size, "permanently_deleted": True})
                freed += size
            except (OSError, TrashError) as exc:
                rejected.append({"path": p, "reason": str(exc)})
        _write_widget_state(root, last_clean=freed)
        self._json({"deleted": deleted, "deleted_count": len(deleted),
                    "freed": freed, "rejected": rejected})

    def _api_tools_rmdir(self, body: dict) -> None:
        root = Path(_abs(body.get("root", "")))
        paths = body.get("paths")
        _need(root.is_dir(), "root must be an existing directory")
        _need(isinstance(paths, list) and all(isinstance(x, str) for x in paths),
              "'paths' must be a list of strings")
        removed: list[str] = []
        rejected: list[dict] = []
        for p in paths:
            ap = _abs(p)
            reason = is_protected(ap)
            d = Path(ap)
            if reason:
                rejected.append({"path": p, "reason": reason})
            elif not _under_root(ap, root):
                rejected.append({"path": p, "reason": "outside root"})
            elif not d.is_dir():
                rejected.append({"path": p, "reason": "not a folder"})
            elif any(d.iterdir()):
                rejected.append({"path": p, "reason": "folder is not empty"})
            else:
                try:
                    d.rmdir()
                    removed.append(ap)
                except OSError as exc:
                    rejected.append({"path": p, "reason": str(exc)})
        self._json({"removed": removed, "removed_count": len(removed), "rejected": rejected})

    def _api_state_save(self, body: dict) -> None:
        state = load_state()
        if "exclusions" in body:
            ex = body["exclusions"]
            _need(isinstance(ex, list) and all(isinstance(x, str) for x in ex),
                  "'exclusions' must be a list of strings")
            state["exclusions"] = ex
        if "trash_auto_days" in body:
            state["trash_auto_days"] = int(body["trash_auto_days"])
        save_state(state)
        self._json(state)


# ---------------------------------------------------------------------------
# entry point
# ---------------------------------------------------------------------------


def _write_widget_state(root, last_clean: float = 0.0) -> None:
    """Best-effort state file for the Android home-screen widget."""
    try:
        import shutil as _sh
        d = os.environ.get("DOPPEL_STATE_DIR") or os.path.expanduser("~")
        du = _sh.disk_usage(str(root))
        state = {"free_bytes": du.free, "total_bytes": du.total,
                 "last_clean": last_clean, "ts": time.time()}
        with open(os.path.join(d, "doppel-widget.json"), "w", encoding="utf-8") as f:
            json.dump(state, f)
    except Exception:
        pass

def serve(host: str = "127.0.0.1", port: int = 8000) -> None:
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    shown = "127.0.0.1" if host in ("0.0.0.0", "::") else host
    print(f"Doppel {APP_VERSION} running at http://{shown}:{port}/  (Ctrl+C to stop)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()
