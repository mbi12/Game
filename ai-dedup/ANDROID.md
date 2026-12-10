# Doppel on Android

Doppel is a local app with real access to your files. You can now use it three
ways on Android — pick whichever fits you. The easiest is the installable app.

---

## Option A — install the app (easiest — no browser at all)

A real Android app: download, install, tap the icon. No Termux, no Chrome,
no typing commands.

**Step 1 — on your phone, open this link and download the file:**

```
https://github.com/mbi12/Game/raw/arena/825bca5c-game/dist/Doppel-Android-v1.0.0.apk
```

**Step 2 — tap the downloaded file to install it.**
If Android says installation is not allowed, tap **Settings** on that message
and allow your browser (or Files) to **Install unknown apps**, then tap
Install. (This appears for any app installed outside the Play Store.)

**Step 3 — open "Doppel" and allow the permission it asks for.**
It asks for **All files access** (Files and media) — that is what lets it see
your photos and documents. Without it, it cannot scan anything.

**Step 4 — tap a scan target (for example "Camera photos") and press Scan.**

That's it — it behaves like any normal app. If the home screen ever appears
blank, close the app and open it again (it takes a second to start up).

---

## Option B — Termux terminal mode (no browser)

If you already have Doppel inside Termux, you can use the guided menus
instead of the browser:

```sh
python doppel.py
```

It asks what to scan and how strict to be, shows progress, then walks you
group by group: press **a** to remove the duplicates (it keeps the best copy),
**s** to skip, or type numbers like `2,3` to pick specific files. Deleted
files still go to the recoverable trash.

---

## Option C — run it ON your phone (Termux + browser) — full features

This runs the whole app on your Android phone: scan your photos/files, see
duplicates, and delete them with the recoverable trash. The app downloads
itself inside Termux — no file copying needed.

> **What is Termux?** A free terminal app that lets your phone run tools like
> Python. Get it from F-Droid (the Play Store version is outdated):
> **https://f-droid.org/packages/com.termux/**

**Step 1 — open Termux and paste this (install the runtime):**

```sh
pkg update && pkg install -y python python-numpy python-pillow
```

**Step 2 — paste this (download the app with Python and set it up):**

```sh
cd ~ && python -c "
import urllib.request, time
urls=['https://github.com/mbi12/Game/raw/arena/825bca5c-game/dist/Doppel-AI-Duplicate-Cleaner-v1.2.0.zip','https://raw.githubusercontent.com/mbi12/Game/arena/825bca5c-game/dist/Doppel-AI-Duplicate-Cleaner-v1.2.0.zip']
ok=0
for u in urls*3:
    try:
        urllib.request.urlretrieve(u,'doppel.zip')
        if open('doppel.zip','rb').read(2)==b'PK': ok=1; print('Download complete'); break
    except Exception as e: print('retry:',e); time.sleep(2)
assert ok, 'Download failed'
"
```

**Step 3 — unpack and install:**

```sh
cd ~ && python -m zipfile -e doppel.zip . && cd Doppel && bash termux-install.sh
```

If Android shows a file-access dialog, tap **Allow**.

**Step 4 — start the app:**

```sh
python run.py --root /sdcard --no-open
```

Now open **Chrome** and go to: **http://127.0.0.1:8000**

**Step 5 — make it feel like an app:** in Chrome's menu (⋮) tap **Add to
Home screen** — a Doppel icon appears on your phone and opens full-screen.

To stop the app, switch to Termux and press **Ctrl+C** (or close Termux).
To start it again later, open Termux and run:

```sh
cd ~/Doppel && python run.py --root /sdcard --no-open
```

**Notes**
- **`/sdcard` IS your phone's internal storage** on Android (confusing name,
  but it's where DCIM/Camera photos, Pictures, Download, Documents and app
  files live). Scanning `/sdcard` scans the phone itself. The app shows
  one-tap buttons (Camera photos, Pictures, Download, SD card, ...) to pick
  exactly what to scan; a real memory card appears as its own "SD card"
  button (`/storage/XXXX-XXXX`).
- Doppel never uploads anything. All scanning happens on your phone.
- **NumPy is optional.** If Termux's numpy is broken on your device
  (`cannot locate symbol` errors), the app still runs — it just analyses
  images a little slower. `pkg upgrade -y` repairs numpy and a broken
  `curl` whenever you have the data budget.

### If the download fails

- **`CANNOT LINK EXECUTABLE` or `cannot locate symbol` errors** — your Termux
  packages are out of sync (common after a partial update; it can break
  `curl`, `numpy`, etc.). Repair with:

  ```sh
  pkg upgrade -y
  ```

  For Doppel this is only a speed-up: the app runs even when numpy is
  broken (it falls back to pure-Python mode automatically).

- **The installer seems stuck** — it may be asking a hidden `(y/n)` question.
  Type `y` and press Enter. If nothing happens, press **Ctrl+C** and run
  `bash termux-install.sh` again (the latest version shows its questions).

- **Download the zip in Chrome instead** (it goes to the `Download` folder),
  then copy and unpack it — no `unzip` needed:

  ```sh
  termux-setup-storage
  cp /sdcard/Download/Doppel-AI-Duplicate-Cleaner-*.zip ~/doppel.zip
  cd ~ && python -m zipfile -e doppel.zip . && cd Doppel && bash termux-install.sh
  ```

  If `cp` says the file is not there, check the real name with
  `ls /sdcard/Download/` — some browsers save under a slightly different name;
  copy it with `cp /sdcard/Download/<name> ~/doppel.zip` instead.

---

## Option D — run it on a computer, use it from your phone

If you have a PC/laptop available, run Doppel there and open it from your
phone's browser over the same Wi-Fi:

1. On the computer: `python run.py --host 0.0.0.0` (from the Doppel folder).
2. On the phone, open `http://<computer-ip>:8000` (the terminal prints the
   address, e.g. `http://192.168.1.10:8000`).
3. Tap **Add to Home screen** for the app icon. The phone UI is mobile-ready.

The scanning then happens on the computer — use Option A to clean the phone's
own storage.

---

## About the installable app

- The APK is a **debug build** (self-signed), which is why Android asks about
  "unknown apps" — normal for apps installed outside the Play Store.
- The app contains the exact same Doppel engine as the Termux version,
  including the recoverable trash and all safety checks.
- The Termux options remain here as fallback: they run the identical engine
  and are handy if you prefer the terminal or your device blocks APK installs.
