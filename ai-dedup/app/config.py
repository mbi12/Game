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
