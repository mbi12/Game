#!/usr/bin/env python3
"""Doppel in your terminal — the app without a browser.

Run:  python doppel.py

A guided menu: pick what to scan, watch the progress, review duplicate
groups one by one and approve deletions. Deleted files go to a recoverable
trash; you choose at the end whether to empty it.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.config import APP_NAME, APP_VERSION          # noqa: E402
from app.scanner import ScanJob, run_scan             # noqa: E402
from app.trash import Trash                           # noqa: E402

ANDROID = (os.environ.get("PREFIX", "").startswith("/data/data/com.termux")
           or (os.path.isdir("/sdcard") and os.path.isdir("/data/data")))


def fmt_bytes(n: float) -> str:
    for u in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return f"{n:.1f} {u}" if u != "B" else f"{int(n)} B"
        n /= 1024
    return f"{n:.1f} TB"


def quick_targets() -> list[tuple[str, str]]:
    cand: list[tuple[str, str]] = []
    if ANDROID:
        cand = [
            ("All phone storage", "/sdcard"),
            ("Camera photos (DCIM)", "/sdcard/DCIM"),
            ("Pictures", "/sdcard/Pictures"),
            ("Download", "/sdcard/Download"),
            ("Documents", "/sdcard/Documents"),
            ("Music", "/sdcard/Music"),
        ]
    else:
        cand = [("Home folder", str(Path.home())), ("Whole computer", "/")]
    return [(label, p) for label, p in cand if Path(p).is_dir()]


def ask(prompt: str) -> str:
    try:
        return input(prompt).strip()
    except (EOFError, KeyboardInterrupt):
        print()
        print("Bye!")
        sys.exit(0)


def choose_root() -> Path | None:
    targets = quick_targets()
    print()
    print("What should I scan?")
    for i, (label, p) in enumerate(targets, 1):
        print(f"  {i}) {label:24} {p}")
    print(f"  {len(targets) + 1}) Type another folder path")
    print("  0) Exit")
    choice = ask("> ")
    if choice == "0":
        return None
    if choice == str(len(targets) + 1):
        choice = ask("Folder path > ")
    if choice.isdigit() and 1 <= int(choice) <= len(targets):
        return Path(targets[int(choice) - 1][1])
    if choice:
        p = Path(os.path.expanduser(choice))
        if p.is_dir():
            return p
        print(f"  Not a folder: {p}")
    return choose_root()


def choose_sensitivity() -> dict:
    print()
    print("AI sensitivity?  1) strict  2) balanced  3) loose  4) very loose  [2]")
    levels = {
        "1": {"image_threshold": 3, "text_threshold": 2, "visual_threshold": 0.93},
        "2": {"image_threshold": 6, "text_threshold": 3, "visual_threshold": 0.88},
        "3": {"image_threshold": 9, "text_threshold": 5, "visual_threshold": 0.84},
        "4": {"image_threshold": 13, "text_threshold": 7, "visual_threshold": 0.78},
    }
    return levels.get(ask("> ") or "2", levels["2"])


def show_progress(job: ScanJob) -> None:
    spinner = "|/-\\"
    i = 0
    last = ""
    while job.phase not in ("done", "error"):
        s = job.status()
        c = s["counts"]
        if s["phase"] == "analyzing" and c.get("to_analyze"):
            extra = f"analysed {c.get('analyzed', 0):,}/{c['to_analyze']:,}"
        else:
            extra = f"hashed {c['hashed']:,}"
        line = (f"  {spinner[i % 4]} {s['phase']:<11} "
                f"{c['files']:,} files, {fmt_bytes(c['bytes'])}, {extra}")
        if line != last:
            print("\r" + line[:90], end="", flush=True)
            last = line
        time.sleep(0.25)
        i += 1
    print("\r" + " " * 90, end="")
    s = job.status()
    print(f"\r  Scan complete: {s['counts']['files']:,} files "
          f"({fmt_bytes(s['counts']['bytes'])}), {s['group_count']} duplicate groups")
    for e in s["errors"][:3]:
        print(f"  note: {e}")


def review(job: ScanJob, trash: Trash) -> tuple[int, int]:
    """Walk through groups; returns (files_deleted, bytes_freed)."""
    groups = job.snapshot_groups()
    deleted = 0
    freed = 0
    for gi, g in enumerate(groups, 1):
        careful = not g.get("preselect", True)
        print()
        if g["kind"] == "visual":
            tag = "LOOK-ALIKE - similar picture, NOT necessarily a copy, review carefully"
        elif careful:
            tag = f"{g['label']} - review carefully"
        else:
            tag = g["label"]
        print(f"[{gi}/{len(groups)}] {len(g['files'])} files - {fmt_bytes(g['reclaimable'])} recoverable - {tag}")
        rec = g["recommended"]
        for fi, f in enumerate(g["files"], 1):
            star = " keep this one (best)" if f["path"] == rec else ""
            dims = f" {f['dims'][0]}x{f['dims'][1]}" if f.get("dims") else ""
            print(f"   {fi}) {f['rel']}  ({fmt_bytes(f['size'])},{dims}){star}")

        if careful:
            default_hint = "s = skip [default], numbers like 2,3"
        else:
            default_hint = "a = all except the best [default], s = skip, numbers like 2,3"
        ans = ask(f"   Delete what? {default_hint} > ")
        if ans == "" and not careful:
            ans = "a"
        if ans in ("", "s"):
            print("   skipped")
            continue
        if ans == "a":
            picks = [f for f in g["files"] if f["path"] != rec]
        else:
            idxs = []
            for tok in ans.replace(",", " ").split():
                if tok.isdigit() and 1 <= int(tok) <= len(g["files"]):
                    idxs.append(int(tok) - 1)
            picks = [g["files"][i] for i in idxs]
        if not picks:
            print("   nothing selected")
            continue

        for f in picks:
            try:
                entry = trash.move(job.id, Path(f["path"]))
                deleted += 1
                freed += f["size"]
                print(f"   moved to trash: {f['rel']}")
            except Exception as exc:
                print(f"   could not delete {f['rel']}: {exc}")
    return deleted, freed


def main() -> None:
    print("=" * 46)
    print(f"  {APP_NAME} {APP_VERSION} - AI duplicate cleaner")
    print("=" * 46)
    if ANDROID:
        print('  Note: "/sdcard" is your phone storage.')
    root = choose_root()
    if root is None:
        print("Bye!")
        return
    opts = choose_sensitivity()
    look = ask(
        "Also look for look-alike photos (similar pictures, not just copies)? y/N > "
    ).strip().lower()
    opts["visual_enabled"] = look == "y"

    print()
    print(f"Scanning {root} ...")
    job = ScanJob(root, opts)
    t = threading.Thread(target=run_scan, args=(job,), daemon=True)
    t.start()
    show_progress(job)
    t.join(timeout=1)

    if job.phase == "error":
        print("Scan failed:")
        for e in job.errors:
            print(e)
        return
    if not job.groups:
        print("No duplicates found here. Try a folder with more files, or a looser setting.")
        return

    trash = Trash(job.root)
    deleted, freed = review(job, trash)

    print()
    print("=" * 46)
    print(f"  Done. {deleted} files moved to trash ({fmt_bytes(freed)}).")
    if deleted:
        ans = ask("  Empty the trash now? PERMANENT delete, frees the space. y/N > ")
        if ans.lower() == "y":
            res = trash.empty(job.id)
            print(f"  Trash emptied: {res['removed']} files, {fmt_bytes(res['freed'])} freed for good.")
        else:
            print("  Trash kept - files can be restored from the web UI later.")
            print(f"  (inside {job.root}/.ai-dedup-trash/{job.id})")
    print("=" * 46)


if __name__ == "__main__":
    main()
