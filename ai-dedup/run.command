#!/usr/bin/env bash
# Doppel - AI Duplicate Cleaner launcher (macOS / Linux)
set -e
cd "$(dirname "$0")"

echo "============================================"
echo "  Doppel - AI Duplicate Cleaner"
echo "============================================"
echo

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 was not found on this computer."
  echo "Install it from https://www.python.org/downloads/ (or your"
  echo "package manager, e.g. 'sudo apt install python3 python3-venv'),"
  echo "then run this file again."
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "Setting up Doppel, first run only - this takes a minute..."
  echo
  python3 -m venv .venv
  .venv/bin/python -m pip install --upgrade pip --quiet
  .venv/bin/python -m pip install -r requirements.txt --quiet
  echo
  echo "Setup complete."
  echo
fi

echo "Starting Doppel. Your browser will open at http://localhost:8000"
echo "Press Ctrl+C to stop the app."
echo
exec .venv/bin/python run.py --port 8000
