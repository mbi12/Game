#!/data/data/com.termux/files/usr/bin/bash
# ============================================================
#   Doppel - AI Duplicate Cleaner: installer for Termux (Android)
#
#   How to use (on your phone):
#     1. Install "Termux" from F-Droid:  https://f-droid.org/packages/com.termux/
#     2. Open Termux and run:   bash termux-install.sh
#        (if the app folder is in Downloads, see ANDROID.md)
# ============================================================
set -e

echo "============================================"
echo "  Doppel - Android (Termux) installer"
echo "============================================"
echo
echo "[1/5] Updating package manager..."
pkg update -y

echo "[2/5] Installing Python and image libraries..."
pkg install -y python
pkg install -y python-numpy python-pillow 2>/dev/null || true

echo "[3/5] Requesting access to your phone storage."
echo "      A system dialog will appear - tap ALLOW."
echo "      (This lets Doppel scan your photos and files.)"
termux-setup-storage >/dev/null 2>&1 || true

echo "[4/5] Installing app dependencies (first time only, few minutes)..."
python -m pip install --upgrade pip >/dev/null 2>&1 || true
python -m pip install "pydantic==1.10.15" "fastapi==0.109.2" "uvicorn==0.27.1"
if ! python -c "import PIL" 2>/dev/null; then python -m pip install pillow; fi
if ! python -c "import numpy" 2>/dev/null; then python -m pip install numpy; fi

echo "[5/5] Checking installation..."
python - <<'PYEOF'
import importlib, sys
missing = []
for m in ("fastapi", "uvicorn", "PIL", "numpy", "pydantic"):
    try:
        importlib.import_module(m)
    except ImportError:
        missing.append(m)
if missing:
    print("Still missing:", ", ".join(missing))
    sys.exit(1)
print("All dependencies ready.")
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
echo "Tip: in Chrome menu choose 'Add to Home screen' to get"
echo "     a Doppel app icon on your phone."
echo "Keep Termux running while you use the app."
