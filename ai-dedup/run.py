#!/usr/bin/env python3
"""Run the Doppel duplicate cleaner.

Usage:
    python run.py [--host 127.0.0.1] [--port 8000] [--root /path/to/folder]

The web UI talks to this process, which has direct filesystem access — run it
on the machine whose files you want to clean (your PC, server, or Android
phone via Termux). Standard library + Pillow/NumPy only, so it starts fast.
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
    parser.add_argument("--no-open", action="store_true",
                        help="Do not open the web browser automatically")
    args = parser.parse_args()

    if args.root:
        os.environ["DOPPEL_ROOT"] = os.path.abspath(os.path.expanduser(args.root))

    if not args.no_open:
        import threading
        import time
        import webbrowser

        def _open_browser() -> None:
            time.sleep(1.5)
            webbrowser.open(f"http://127.0.0.1:{args.port}/")

        threading.Thread(target=_open_browser, daemon=True).start()

    from app.server import serve
    serve(args.host, args.port)


if __name__ == "__main__":
    main()
