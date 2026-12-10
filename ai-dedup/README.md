# Doppel — AI Duplicate Cleaner

A self-hosted web app that scans a root folder or drive for **duplicate and
near-duplicate files**, shows them grouped for review, and deletes only the
copies you approve. Files go to a recoverable **trash** first — nothing is
erased without an explicit second step.

## Why self-hosted?

The app runs **on the machine whose files you want to clean** (your PC or a
server) so it has direct filesystem access: it reads your files in place and
deletes them where they live. Nothing is uploaded to the cloud. This is also
why it isn't deployed on serverless platforms (e.g. Vercel) — serverless
runtimes have no persistent filesystem to scan. Run it locally or on your own
server.

## Features

- **Exact duplicates** — SHA-256 content hashing (any file type).
- **AI near-duplicate images** — DCT perceptual hashing (pHash) finds resized,
  cropped, re-encoded, blurred or exposure-adjusted copies of the same photo.
- **AI visual look-alikes** — content-based image descriptors (colour layout,
  HSV statistics, gradient orientation, texture) identify images that *look
  alike* — the same scene or subject, even when they are different photos —
  with optional ORB local-feature verification for crops/rotations.
- **AI near-duplicate text** — SimHash over token shingles finds near-identical
  documents and source files, even with small edits.
- **Root browsing** — browse the server's filesystem starting at `/` and pick
  any folder or drive to scan.
- **Review-first deletion** — every group suggests the best copy to keep
  (highest resolution / largest file); you toggle KEEP/DELETE per file, and at
  least one copy must always survive.
- **Recoverable trash** — deletions move files to
  `<scan-root>/.ai-dedup-trash/<scan-id>/` with a manifest; restore any or all
  later, or empty the trash to free the space permanently.
- **Safety rails** — symlink-free walking, hidden/system directory skipping,
  path-containment checks on every deletion, last-copy protection per group.

## Quickstart

### Download & run (recommended)

1. Download the app zip (link in the repository release / `dist/` folder).
2. Unzip it anywhere on the computer whose files you want to clean.
3. Start it:
   - **Windows** — double-click `run.bat`
   - **macOS** — double-click `run.command`
   - **Linux** — run `bash run.sh`
4. The first run installs dependencies automatically, then your browser opens
   at `http://localhost:8000` — that is the app. Keep the terminal window open
   while using it.

*Requires Python 3.10+ (the launcher will point you to the installer if it is
missing).*

### On Android (phone)

See **[`ANDROID.md`](ANDROID.md)** — the recommended route runs the complete
app on your phone via the free Termux app (scan and clean your phone's own
storage), with a one-command installer (`termux-install.sh`). The web UI is a
mobile-first PWA: use **Add to Home screen** in Chrome and Doppel gets its own
full-screen app icon.

### Run from source

```bash
cd ai-dedup
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python run.py                      # http://127.0.0.1:8000
```

Useful flags:

```bash
python run.py --host 0.0.0.0 --port 8000     # expose on your network
python run.py --root /mnt/photos             # prefill the scan root
```

Try it without risking real files — generate a demo folder first:

```bash
python make_demo.py demo                     # creates ./demo with known duplicates
python run.py --root demo
```

## Using it

1. Enter a root folder (or click **Browse…** and navigate from `/`).
2. Pick the AI sensitivity: *strict* flags only near-identical files, *loose*
   also groups more loosely related ones. Toggle *Find visually similar
   images* on to group photos that look alike (same scene/subject), or off to
   limit results to true duplicates.
3. **Scan for duplicates** and watch the progress.
4. Review each group — ★ marks the suggested keeper. Toggle KEEP/DELETE.
   Visual look-alike groups never pre-select anything: you decide.
5. **Delete selected** → *Move to trash* (safe) or *Delete permanently*.
6. Open **Trash** any time to restore files or empty it permanently.

## How detection works

| Layer | Algorithm | Catches |
|---|---|---|
| Exact | SHA-256 chunked hashing | byte-identical files |
| Images | 64-bit pHash (32×32 DCT), Hamming distance ≤ threshold | resized, cropped, re-compressed, filtered copies |
| Visual | colour-layout / HSV / gradient / texture descriptors, cosine similarity + ORB verification, average-linkage clustering with a similarity floor | different photos that look alike: same scene, subject or style |
| Text | 64-bit SimHash (3-token shingles), Hamming distance ≤ threshold | documents with small edits, reformats |

Candidates are found via LSH banding and clustered with union-find, so large
collections stay fast (tens of thousands of files are fine).

**Visual groups are suggestions, not proven duplicates** — they are marked
*review manually* and nothing in them is pre-selected for deletion. True
duplicate groups (exact / near-duplicate) do pre-select the redundant copies.

## API sketch

| Endpoint | Purpose |
|---|---|
| `POST /api/scan` | start a scan `{root, image_threshold, …}` |
| `GET /api/scan/{id}` | progress + summary |
| `GET /api/scan/{id}/groups` | duplicate groups with metadata |
| `GET /api/thumb?scan_id&p=` | thumbnail for an image file |
| `POST /api/delete` | `{scan_id, paths, mode: trash\|permanent}` |
| `GET /api/scan/{id}/trash` · `POST /api/trash/restore` · `POST /api/trash/empty` | trash management |
| `GET /api/browse?path=` | directory listing for the folder picker |

## Requirements

Python 3.10+ · Pillow · NumPy — that is all (see `requirements.txt`). No
compiled dependencies, no frameworks: the server runs on Python's standard
library, so the app works on any modern Python — Windows, macOS, Linux and
Android (via Termux, see `ANDROID.md`). The interface is a mobile-first PWA.
