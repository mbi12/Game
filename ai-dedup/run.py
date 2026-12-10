#!/usr/bin/env python3
"""Run the Doppel duplicate cleaner.

Usage:
    python run.py [--host 127.0.0.1] [--port 8000] [--root /path/to/folder]

The web UI talks to this process, which has direct filesystem access — run it
on the machine whose files you want to clean (your PC or a server).
"""

from __future__ import annotations

import argparse
import os


def main() -> None:
    parser = argparse.ArgumentParser(description="Doppel — AI duplicate cleaner")
    parser.add_argument("--host", default="127.0.0.1",
                        help="Bind address (default 127.0.0.1; use 0.0.0.0 to expose on the network)")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--root", default=None,
                        help="Prefill this folder as the scan root in the UI")
    args = parser.parse_args()

    if args.root:
        os.environ["DOPPEL_ROOT"] = os.path.abspath(os.path.expanduser(args.root))

    import uvicorn
    uvicorn.run("app.main:app", host=args.host, port=args.port)


if __name__ == "__main__":
    main()
