"""Generate a fake "phone" full of test material for trying Doppel safely.

Creates ./playground with photos, bursts, screenshots, songs, videos, junk,
old files, big files — and duplicate copies of each — plus an Android/data
folder that the safety shield must refuse to touch.

Usage:  python make_playground.py [dest]
"""

import math
import os
import random
import shutil
import struct
import sys
import time
import wave

RNG = random.Random(2026)
TWO_YEARS = 2 * 365 * 86400


def _photo(path, w, h, seed, noise=40):
    from PIL import Image
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = (int(x * 5 + y * 3 + seed * 17) % 256,
                        int(x * 2 + y * 7 + seed * 31) % 256,
                        int(x * 11 + y + seed * 13) % 256)
    for _ in range(noise * (w // 64)):
        px[rng.randrange(w), rng.randrange(h)] = tuple(rng.randrange(256) for _ in range(3))
    return img


def _save_photo(path, seed, w=480, h=360, quality=88, brightness=None, size=None, noise=40):
    from PIL import ImageEnhance
    img = _photo(path, w, h, seed, noise=noise)
    if brightness:
        img = ImageEnhance.Brightness(img).enhance(brightness)
    if size:
        img = img.resize(size)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, quality=quality)


def _copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(src, dst)


def _make_wav(path, freq, seconds=3.0, rate=8000):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        frames = b"".join(
            struct.pack("<h", int(12000 * math.sin(2 * math.pi * freq * t / rate)))
            for t in range(int(rate * seconds)))
        w.writeframes(frames)


def _make_mp3(path, title, artist, body):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    frames = b""
    for key, val in ((b"TIT2", title), (b"TPE1", artist)):
        raw = val.encode("utf-8") + b"\x00"
        frames += key + struct.pack(">I", len(raw)) + b"\x00\x00" + bytes([3]) + raw
    header = b"ID3\x03\x00\x00" + bytes([
        (len(frames) >> 21) & 0x7F, (len(frames) >> 14) & 0x7F,
        (len(frames) >> 7) & 0x7F, len(frames) & 0x7F])
    open(path, "wb").write(header + frames + b"\xff\xfb\x90\x00" + body)


def _make_mp4(path, dims=(640, 360), payload=b"", seconds=12.5):
    mvhd = b"mvhd" + bytes([0]) + b"\x00\x00\x00" + struct.pack(">II", 0, 0)
    mvhd += struct.pack(">II", 1000, int(seconds * 1000)) + b"\x00" * 80
    w, h = dims
    tkhd = b"tkhd" + bytes([0]) + b"\x00\x00\x00" + b"\x00" * 72 + struct.pack(">II", w << 16, h << 16)
    body_mvhd = struct.pack(">I", 8 + len(mvhd)) + mvhd
    body_tkhd = struct.pack(">I", 8 + len(tkhd)) + tkhd
    moov_body = body_mvhd + body_tkhd
    moov_atom = struct.pack(">I", 8 + len(moov_body)) + b"moov" + moov_body
    ftyp = struct.pack(">I", 20) + b"ftyp" + b"isom" + b"\x00\x00\x00\x00" + b"isom"
    mdat = struct.pack(">I", 8 + len(payload)) + b"mdat" + payload
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "wb").write(ftyp + moov_atom + mdat)


def build(dest):
    dest = os.path.abspath(dest)
    if os.path.isdir(dest):
        shutil.rmtree(dest)

    # --- photos: real duplicates (copy / resized / brightness-edited) --------
    _save_photo(f"{dest}/DCIM/Camera/photo-sunset.jpg", 1)
    _copy(f"{dest}/DCIM/Camera/photo-sunset.jpg", f"{dest}/DCIM/Camera/photo-sunset - copy.jpg")
    _save_photo(f"{dest}/DCIM/Camera/photo-sunset-small.jpg", 1, size=(240, 180))
    _save_photo(f"{dest}/DCIM/Camera/photo-sunset-brighter.jpg", 1, brightness=1.08)
    _save_photo(f"{dest}/DCIM/Camera/photo-beach.jpg", 2)
    _copy(f"{dest}/DCIM/Camera/photo-beach.jpg", f"{dest}/Pictures/photo-beach-copy.jpg")
    _save_photo(f"{dest}/DCIM/Camera/city.jpg", 3)
    _save_photo(f"{dest}/DCIM/Camera/city-recompressed.jpg", 3, quality=55)

    # burst family (near frames, sequential names)
    for k in range(3):
        _save_photo(f"{dest}/DCIM/Camera/IMG_20260101_12000{k + 1}.jpg", 4 + k * 0.01, noise=30)

    # screenshot pair (near-identical)
    _save_photo(f"{dest}/Pictures/Screenshots/Screenshot_20260110_0930.png", 9, w=360, h=640)
    _save_photo(f"{dest}/Pictures/Screenshots/Screenshot_20260110_0930_2.png", 9, w=360, h=640, noise=42)

    # --- songs: exact copy + same song different quality + retagged ---------
    _make_wav(f"{dest}/Music/song-alpha.wav", 440)
    _copy(f"{dest}/Music/song-alpha.wav", f"{dest}/Music/song-alpha (1).wav")
    _make_mp3(f"{dest}/Music/song-beta.mp3", "Beta Nights", "Playground Band", bytes(RNG.randrange(256) for _ in range(60000)))
    _make_mp3(f"{dest}/Music/song-beta-128.mp3", "Beta Nights", "Playground Band", bytes(RNG.randrange(256) for _ in range(55000)))
    body = bytes(RNG.randrange(256) for _ in range(50000))
    _make_mp3(f"{dest}/Music/song-gamma.mp3", "Gamma", "Playground Band", body)
    _make_mp3(f"{dest}/Music/song-gamma-retagged.mp3", "Gamma (Remastered)", "Playground Band", body)

    # --- videos: same clip re-muxed + one different --------------------------
    payload = bytes(RNG.randrange(256) for _ in range(300000))
    _make_mp4(f"{dest}/Movies/clip.mp4", payload=payload)
    _make_mp4(f"{dest}/Movies/clip-remux.mp4", payload=payload[:280000])
    _make_mp4(f"{dest}/Movies/clip-other.mp4", dims=(1280, 720),
              payload=bytes(RNG.randrange(256) for _ in range(300000)))

    # --- downloads: duplicates, junk, old files, big file --------------------
    zip_bytes = bytes(RNG.randrange(256) for _ in range(200000))
    os.makedirs(f"{dest}/Download", exist_ok=True)
    open(f"{dest}/Download/OpenLiberty-demo.zip", "wb").write(zip_bytes)
    os.makedirs(f"{dest}/WhatsApp/Media/WhatsApp Documents", exist_ok=True)
    open(f"{dest}/WhatsApp/Media/WhatsApp Documents/OpenLiberty-demo.zip", "wb").write(zip_bytes)
    open(f"{dest}/Download/notes.txt", "w").write("remember to test Doppel\n" * 40)
    _copy(f"{dest}/Download/notes.txt", f"{dest}/Download/notes - copy.txt")
    open(f"{dest}/Download/huge-file.bin", "wb").write(b"\x00" * (12 * 1024 * 1024))
    open(f"{dest}/Download/movie.part", "wb").write(b"partial" * 1000)
    open(f"{dest}/Download/Thumbs.db", "wb").write(b"junk" * 100)
    old = f"{dest}/Download/old-report.txt"
    open(old, "w").write("very old report\n" * 50)
    os.utime(old, (time.time() - TWO_YEARS, time.time() - TWO_YEARS))
    os.makedirs(f"{dest}/DCIM/EmptyAlbum", exist_ok=True)

    # --- the SHIELD test: app folder holding a copy of a photo ---------------
    _copy(f"{dest}/DCIM/Camera/photo-sunset.jpg",
          f"{dest}/Android/data/com.example.game/files/photo-sunset.jpg")

    print(f"playground ready at {dest}")
    print("  try: scan everything, Tools (big files / junk / old), Settings, Safe clean")
    print("  shield test: the copy in Android/data must NEVER appear in results")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "playground"))
