#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#   Doppel - AI Duplicate Cleaner: installer for Termux (Android)
#
#   Normally you do NOT run this by hand - the setup instructions in
#   ANDROID.md run it for you. It checks that all parts are present
#   and installs anything missing.
# ============================================================
set -e

echo "============================================"
echo "  Doppel - Android (Termux) installer"
echo "============================================"
echo

echo "[1/3] Checking Python and libraries..."
pkg update -y >/dev/null 2>&1 || true
pkg install -y python >/dev/null 2>&1 || true
pkg install -y python-numpy python-pillow >/dev/null 2>&1 || true

MISSING=""
python -c "import numpy" 2>/dev/null || MISSING="$MISSING numpy"
python -c "import PIL" 2>/dev/null || MISSING="$MISSING pillow"
if [ -n "$MISSING" ]; then
    echo "      Installing$MISSING with pip (takes a few minutes)..."
    python -m pip install --upgrade pip >/dev/null 2>&1 || true
    for p in $MISSING; do python -m pip install "$p"; done
fi

echo "[2/3] Requesting access to your phone storage."
echo "      A system dialog may appear - tap ALLOW/OK."
termux-setup-storage >/dev/null 2>&1 || true

echo "[3/3] Verifying..."
python - <<'PYEOF'
import importlib, sys
missing = []
for m in ("numpy", "PIL"):
    try:
        importlib.import_module(m)
    except ImportError:
        missing.append(m)
if missing:
    print("Still missing:", ", ".join(missing))
    sys.exit(1)
print("All parts ready - Doppel runs on plain Python + NumPy + Pillow.")
PYEOF

echo
echo "============================================"
echo "  Installation complete!"
echo "============================================"
echo
echo "Start the app with:"
echo
echo "    python run.py --root /sdcard --no-open"
echo
echo "Then open Chrome and go to:  http://127.0.0.1:8000"
echo
echo "Tip: in Chrome's menu (tap the 3 dots) choose"
echo "     'Add to Home screen' to get a Doppel app icon."
echo "     Keep Termux open while using the app."
