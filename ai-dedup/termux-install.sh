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
pkg update -y 2>&1 | tail -1
pkg install -y python python-numpy python-pillow 2>&1 | tail -1

echo
echo "      Verifying:"
python - <<'PYEOF'
import importlib, sys
ok = True
for m in ("numpy", "PIL"):
    try:
        mod = importlib.import_module(m)
        print(f"      {m}: OK {getattr(mod, '__version__', '')}")
    except BaseException as e:
        ok = False
        print(f"      {m}: FAILED -> {type(e).__name__}: {e}")
if not ok:
    print()
    print("      A library is broken. In Termux this is usually a package")
    print("      mismatch (it can also break curl), fixed by:")
    print()
    print("          pkg upgrade -y")
    print()
    print("      Then run 'bash termux-install.sh' again.")
    sys.exit(1)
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
