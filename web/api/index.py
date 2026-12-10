"""Vercel serverless entry: the Doppel web app running on bundled demo data.

The demo data is generated into /tmp on a cold start, scans run synchronously
(serverless instances freeze after the response), and every file path is
clamped to the demo folder so a public URL can never touch the host.
"""

import os
import sys
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

DEMO_ROOT = "/tmp/doppel-demo"
os.environ["DOPPEL_STATE_DIR"] = "/tmp"
os.environ["DOPPEL_ROOT"] = DEMO_ROOT

# ---- demo data (once per instance) ----------------------------------------
if not os.path.isdir(DEMO_ROOT):
    from _demo_data import build
    build(DEMO_ROOT)

# ---- engine ---------------------------------------------------------------
from _app import server as srv  # noqa: E402

srv.STATIC_DIR = Path(HERE) / "_static"


def _under_demo(p) -> bool:
    try:
        real = os.path.realpath(str(p))
    except OSError:
        return False
    return real == DEMO_ROOT or real.startswith(DEMO_ROOT + os.sep)


class handler(srv.Handler):
    """Doppel's normal handler, sandboxed to the demo folder and made
    serverless-safe."""

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        fixed = {}
        for k in q:
            if k in ("path", "root", "p"):
                fixed[k] = q[k][0] if _under_demo(q[k][0]) else DEMO_ROOT
            else:
                fixed[k] = q[k][0]
        if any(fixed.get(k) != q[k][0] for k in q if k in ("path", "root", "p")):
            self.path = u.path + ("?" + urlencode(fixed) if fixed else "")
        super().do_GET()

    def _body(self):
        b = super()._body()
        if isinstance(b, dict):
            if "root" in b and not _under_demo(b.get("root", "")):
                b["root"] = DEMO_ROOT
            if isinstance(b.get("paths"), list):
                b["paths"] = [p for p in b["paths"] if _under_demo(p)]
        return b

    def _api_scan(self, body):
        # run the scan inside this request: a frozen instance would kill the
        # worker thread before it finished. Only the server module's thread
        # spawn is made synchronous — the scanner's ThreadPoolExecutor must
        # keep using real threads.
        real = srv.threading

        class _Shim:
            class Thread:
                def __init__(self, target=None, args=(), kwargs=None, daemon=None, **kw):
                    self._target = target
                    self._args = args or ()

                def start(self):
                    self._target(*self._args)

            def __getattr__(self, name):
                return getattr(real, name)

        srv.threading = _Shim()
        try:
            super()._api_scan(body)
        finally:
            srv.threading = real
