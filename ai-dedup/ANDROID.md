# Doppel on Android

Doppel is a local app with real access to your files, and Android only allows
that through one of the setups below. Pick whichever fits you.

---

## Option A — run it ON your phone (Termux) — full features

This runs the whole app on your Android phone: scan your photos/files, see
duplicates, and delete them with the recoverable trash.

> **What is Termux?** It is a free terminal app from F-Droid that lets your
> phone run tools like Python. It is not in the Play Store (that version is
> outdated) — get it here:
> **https://f-droid.org/packages/com.termux/**

1. **Install Termux** from the F-Droid link above and open it.

2. **Get the app onto the phone.** Download the Doppel zip in Chrome (it goes
   to `Downloads`). Then in Termux, paste this (one line at a time):

   ```sh
   pkg update
   pkg install python unzip
   termux-setup-storage
   ```

   Tap **Allow** when Android asks for file access.

   ```sh
   cp /sdcard/Download/Doppel-AI-Duplicate-Cleaner-*.zip ~
   cd ~
   unzip Doppel-AI-Duplicate-Cleaner-*.zip
   cd Doppel
   ```

3. **Install the app** (first time only, a few minutes):

   ```sh
   bash termux-install.sh
   ```

4. **Start Doppel:**

   ```sh
   python run.py --root /sdcard --no-open
   ```

   Now open **Chrome** and go to: **http://127.0.0.1:8000**

5. **Make it feel like an app:** in Chrome's menu (⋮) tap **Add to Home
   screen** — a Doppel icon appears on your phone and opens full-screen.

6. To stop the app, switch to Termux and press **Ctrl+C** (or close Termux).
   To start it again later, open Termux and run:

   ```sh
   cd ~/Doppel && python run.py --root /sdcard --no-open
   ```

**Notes**
- The scan root `/sdcard` covers your phone storage (DCIM, Pictures,
  Downloads, documents...). You can also pick any folder in the app's Browse.
- The *visual look-alike* AI works in a lighter mode on phones (no OpenCV);
  exact and near-duplicate detection are identical to the desktop version.
- Doppel never uploads anything. All scanning happens on your phone.

---

## Option B — run it on a computer, use it from your phone

If you have a PC/laptop available, run Doppel there and open it from your
phone's browser over the same Wi-Fi:

1. On the computer: `python run.py --host 0.0.0.0` (from the Doppel folder).
2. On the phone, open `http://<computer-ip>:8000` (the terminal prints the
   address, e.g. `http://192.168.1.10:8000`).
3. Tap **Add to Home screen** for the app icon. The phone UI is mobile-ready.

The scanning then happens on the computer — use Option A to clean the phone's
own storage.

---

## Why is there no .apk to install?

A true Android APK must be compiled with the Android SDK from Google, which is
not available in the environment where Doppel is built. The Termux setup above
gives you the same result — the complete app running on your phone — with one
extra installation step. If you want a branded APK later, the project is open
in the repository and can be wrapped (e.g. with a WebView shell) by anyone with
Android Studio.
