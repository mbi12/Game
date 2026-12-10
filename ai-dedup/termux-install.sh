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

echo "[1/3] Checking Python and Pillow..."
pkg update -y 2>&1 | tail -1
pkg install -y python python-pillow 2>&1 | tail -1

echo
echo "      Verifying (numpy is optional):"
python - <<'PYEOF'
import importlib, sys

# Pillow is required
try:
    mod = importlib.import_module("PIL")
    print(f"      Pillow: OK {getattr(mod, '__version__', '')}")
except BaseException as e:
    print(f"      Pillow: FAILED -> {type(e).__name__}: {e}")
    print()
    print("      Pillow is required. Try:   pkg install -y python-pillow")
    sys.exit(1)

# NumPy is an optional accelerator (the app runs fine without it)
try:
    mod = importlib.import_module("numpy")
    print(f"      numpy:  OK {getattr(mod, '__version__', '')} (fast mode)")
except BaseException as e:
    print(f"      numpy:  not usable ({type(e).__name__}) - that is OK!")
    print("              The app still runs (AI analysis is a bit slower).")
    print("              To enable fast mode later, fix Termux packages with:")
    print()
    print("                  pkg upgrade -y")
PYEOF

echo
if [ -d "$HOME/storage/shared" ]; then
    echo "[2/3] Phone storage already set up - skipping."
else
    echo "[2/3] Requesting phone storage access."
    echo "      If a system dialog appears, tap ALLOW/OK."
    echo "      If the terminal asks (y/n), type y and press Enter."
    termux-setup-storage || true
fi

echo
echo "[3/3] All checks passed."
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
