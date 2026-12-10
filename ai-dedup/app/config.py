"""Shared configuration for the Doppel duplicate cleaner."""

from __future__ import annotations

APP_NAME = "Doppel"
APP_VERSION = "1.2.1"

# Directories never descended into during a scan (matched case-insensitively).
SKIP_DIR_NAMES = {
    ".git", ".hg", ".svn", ".jj",
    "node_modules", "__pycache__", ".venv", "venv", ".tox",
    ".mypy_cache", ".pytest_cache", ".ruff_cache", ".cache",
    ".ai-dedup-trash",                      # our own trash area
    "$recycle.bin", "system volume information",
    "proc", "sys", "dev", "run",            # virtual/system filesystems
}

SCAN_DEFAULTS = {
    "include_hidden": False,   # files/dirs starting with '.'
    "min_size": 1,             # bytes; smaller files are ignored
    "image_threshold": 6,      # max Hamming distance (0-63) for near-duplicate images
    "text_threshold": 3,       # max Hamming distance for near-duplicate text
    "visual_enabled": False,   # OFF by default: real duplicates only. Opt in to
                               # also group photos that merely LOOK alike.
    "visual_threshold": 0.88,  # cosine similarity (0-1) for visual look-alikes
    "max_files": 200_000,      # safety cap
    "workers": 0,              # 0 = auto (min(8, cpus))
}

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tif", ".tiff"}

TEXT_EXTS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".log", ".xml", ".html", ".htm",
    ".css", ".js", ".ts", ".jsx", ".tsx", ".py", ".java", ".c", ".h", ".cpp",
    ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".sh", ".bat", ".ps1",
    ".yml", ".yaml", ".toml", ".ini", ".cfg", ".conf", ".sql", ".r", ".swift",
    ".kt", ".scala", ".lua", ".pl", ".vue", ".svelte",
}


# ---------------------------------------------------------------------------
# Protected paths: Doppel NEVER deletes (or even scans) these. Touching them
# can damage apps, app data, chat backups, or the operating system.
# ---------------------------------------------------------------------------

# Folder pairs anywhere in a path (e.g. ".../Android/data/...", ".../WhatsApp/Databases")
PROTECTED_PAIRS = {
    ("Android", "data"),       # app-private storage (app data, downloads, drafts)
    ("Android", "obb"),        # app expansion files (games break without these)
    ("WhatsApp", "Databases"), # chat backup databases
}

# Top-level system folders (only when they really are top-level: /data, /system, ...)
PROTECTED_TOP = {
    "system", "vendor", "product", "odm", "apex", "proc", "sys", "dev",
    "data", "acct", "config", "sbin", "efs", "preload", "carrier", "dsp",
    "firmware", "persist", "cache", "metadata", "asec", "obb",
    "etc", "bin", "usr", "lib", "lib64", "boot", "root", "var", "opt",
    "run", "snap", "srv",
}

# Folder names that are never touched wherever they appear
PROTECTED_ANY = {".ai-dedup-trash"}  # Doppel's own trash


def is_protected(path) -> str | None:
    """Return a human-readable reason if this path must never be deleted,
    or None if it is a normal user file."""
    p = str(path).replace("\\", "/")
    while "//" in p:
        p = p.replace("//", "/")
    absolute = p.startswith("/")
    if p.endswith("/"):
        p = p[:-1]
    parts: list[str] = []
    for x in p.split("/"):
        if x in ("", "."):
            continue
        if x == "..":
            if parts:
                parts.pop()
            continue
        parts.append(x)
    if not parts:
        return None

    for i in range(len(parts) - 1):
        if (parts[i], parts[i + 1]) in PROTECTED_PAIRS:
            return f"protected folder ({parts[i]}/{parts[i + 1]}) — could damage an app"

    for x in parts:
        if x in PROTECTED_ANY:
            return f"protected folder ({x})"

    if absolute and parts[0].lower() in PROTECTED_TOP:
        return f"protected system folder (/{parts[0]}) — could damage the phone"

    return None
