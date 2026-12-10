"""Boot the Doppel server inside the Android app (called from Java)."""

import os
import sys
import threading


def start_server(port=8077):
    here = os.path.dirname(os.path.abspath(__file__))
    if here not in sys.path:
        sys.path.insert(0, here)
    os.environ.setdefault("DOPPEL_ROOT", "/sdcard")
    os.environ.setdefault("DOPPEL_STATE_DIR", os.path.expanduser("~"))
    from app.server import serve
    threading.Thread(target=serve, args=("127.0.0.1", int(port)), daemon=True).start()
    return True
