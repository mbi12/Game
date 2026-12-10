#!/usr/bin/env python3
"""Generate a demo folder with duplicate & near-duplicate files for testing.

Usage:  python make_demo.py [target_dir]     (default: ./demo)
"""

from __future__ import annotations

import random
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter


def draw_photo(seed: int, size=(1280, 960)) -> Image.Image:
    rng = random.Random(seed)
    w, h = size
    img = Image.new("RGB", size)
    draw = ImageDraw.Draw(img)
    # gradient sky
    top = tuple(rng.randint(30, 220) for _ in range(3))
    bot = tuple(rng.randint(30, 220) for _ in range(3))
    for y in range(h):
        t = y / h
        c = tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3))
        draw.line([(0, y), (w, y)], fill=c)
    # shapes
    for _ in range(24):
        x, y = rng.randint(0, w), rng.randint(0, h)
        r = rng.randint(30, 190)
        color = tuple(rng.randint(0, 255) for _ in range(3))
        if rng.random() < 0.5:
            draw.ellipse([x - r, y - r, x + r, y + r], fill=color)
        else:
            draw.rectangle([x, y, x + r, y + int(r * 0.6)], fill=color)
    return img


def draw_beach(seed: int, size=(1280, 960)) -> Image.Image:
    """A beach scene with fixed palette/layout but seeded variation — two
    calls look like 'the same kind of photo' without sharing any pixels."""
    rng = random.Random(seed)
    w, h = size
    img = Image.new("RGB", size)
    draw = ImageDraw.Draw(img)
    horizon = int(h * 0.55)
    for y in range(horizon):
        t = y / horizon
        draw.line([(0, y), (w, y)],
                  fill=(int(250 - 60 * t), int(150 - 35 * t), int(110 - 25 * t)))
    sun_x = int(w * 0.62)
    draw.ellipse([sun_x, horizon * 0.35, sun_x + 150, horizon * 0.35 + 150],
                 fill=(255, 232, 185))
    for y in range(horizon, h):
        t = (y - horizon) / (h - horizon)
        draw.line([(0, y), (w, y)],
                  fill=(int(22 + 22 * t), int(68 + 55 * t), int(125 + 65 * t)))
    for _ in range(36):
        x, y = rng.randint(0, w), rng.randint(horizon + 25, h - 45)
        draw.line([(x, y), (x + rng.randint(45, 170), y)],
                  fill=(205, 225, 255), width=2)
    for _ in range(rng.randint(2, 4)):
        x, y = rng.randint(0, w - 220), rng.randint(25, horizon - 95)
        draw.ellipse([x, y, x + rng.randint(150, 290), y + 58],
                     fill=(252, 198, 168))
    for _ in range(rng.randint(3, 6)):
        x = rng.randint(0, w - 130)
        s = rng.randint(70, 150)
        draw.ellipse([x, h - s // 2, x + s, h + s // 2], fill=(58, 44, 52))
    return img


def save(img: Image.Image, path: Path, quality: int = 95) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.suffix.lower() in (".jpg", ".jpeg"):
        img.save(path, quality=quality)
    else:
        img.save(path)


def main() -> None:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("demo")
    if target.exists():
        shutil.rmtree(target)
    photos = target / "photos"
    docs = target / "docs"
    misc = target / "misc"
    photos.mkdir(parents=True, exist_ok=True)
    docs.mkdir(parents=True, exist_ok=True)
    misc.mkdir(parents=True, exist_ok=True)

    # ---- photos: two families of near-duplicates + exact copies ------------
    sunset = draw_photo(seed=7)
    save(sunset, photos / "sunset-original.jpg")
    shutil.copy(photos / "sunset-original.jpg", photos / "sunset - copy.jpg")        # exact
    save(sunset, photos / "sunset-recompressed.jpg", quality=45)                     # near (re-encode)
    save(sunset.resize((640, 480)), photos / "sunset-small.jpg")                     # near (resize)
    w, h = sunset.size
    save(sunset.crop((int(w * .08), int(h * .08), w, h)), photos / "sunset-crop.jpg")  # near (crop)
    save(sunset.filter(ImageFilter.GaussianBlur(2.5)), photos / "sunset-blur.jpg")   # near (blur)
    bright = ImageEnhance.Brightness(sunset).enhance(1.18)
    save(bright, photos / "sunset-brighter.jpg")                                     # near (exposure)

    city = draw_photo(seed=42)
    save(city, photos / "city-original.jpg")
    save(city, photos / "city-copy.jpg", quality=80)                                 # near (jpeg gen)

    abstract = draw_photo(seed=99)
    save(abstract, photos / "abstract.png")                                          # different scene
    save(abstract, photos / "abstract-converted.jpg", quality=90)                    # near (png->jpg)

    # rotated + cropped photo: breaks pHash, caught by the visual engine
    rot = sunset.rotate(14, expand=True, resample=Image.Resampling.BICUBIC)
    w2, h2 = rot.size
    save(rot.crop((int(w2 * .12), int(h2 * .12), int(w2 * .88), int(h2 * .88))),
         photos / "sunset-angled.jpg")

    # ---- visually similar family: same look, different drawings ------------
    save(draw_beach(11), photos / "beach-1.jpg")
    save(draw_beach(12), photos / "beach-2.jpg")
    b1 = draw_beach(11)
    b1r = b1.rotate(9, expand=True, resample=Image.Resampling.BICUBIC)
    w3, h3 = b1r.size
    save(b1r.crop((int(w3 * .1), int(h3 * .1), int(w3 * .9), int(h3 * .9))),
         photos / "beach-1-angled.jpg")

    # ---- docs: exact + near text duplicates --------------------------------
    report = (
        "Quarterly report\n\n"
        "Revenue grew steadily this quarter across all regions.\n"
        "Operating costs remained flat while headcount increased slightly.\n"
        "The board approved the new product roadmap for next year.\n"
        "Key risks include currency fluctuation and supply chain delays.\n"
        "We expect continued growth in the coming quarters.\n"
    ) * 6
    (docs / "report.txt").write_text(report)
    shutil.copy(docs / "report.txt", docs / "report - copy.txt")                     # exact
    shutil.copy(docs / "report.txt", docs / "report (1).txt")                        # exact
    (docs / "report-edited.txt").write_text(report.replace("steadily", "quickly", 1))   # near text

    notes = "# Meeting notes\n\n- discuss roadmap\n- review budget\n- plan hiring\n" * 8
    (docs / "notes.md").write_text(notes)
    shutil.copy(docs / "notes.md", docs / "notes-dup.md")                            # exact

    # ---- misc: exact binary duplicates ------------------------------------
    rng = random.Random(1)
    blob = bytes(rng.getrandbits(8) for _ in range(300_000))
    (misc / "archive.bin").write_bytes(blob)
    shutil.copy(misc / "archive.bin", misc / "archive - copy.bin")                   # exact

    print(f"Demo data written to {target.resolve()}")
    print("  photos: 1 exact pair + 6 near-duplicate sunset images, 2 more image families")
    print("          + beach look-alike family (visual AI) incl. a rotated variant")
    print("  docs:   3 identical reports + 1 near-text variant, 1 exact notes pair")
    print("  misc:   1 exact binary pair")


if __name__ == "__main__":
    main()
