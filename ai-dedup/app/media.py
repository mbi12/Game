"""Media metadata probing (pure stdlib) for duplicate videos and songs.

`probe(path)` reads just enough of the container header to learn duration and
dimensions without decoding any audio/video. `same_media(a, b)` compares
sampled chunks of two files so we can spot the same clip/song saved with
different tags or a rewritten container ("re-muxed").

Supported: MP4/MOV/M4A/3GP (atoms), MKV/WebM (EBML), AVI (RIFF), WAV (RIFF),
MP3 (ID3 + frame header estimate), FLAC (STREAMINFO + comments). Everything
else degrades gracefully to None.
"""

from __future__ import annotations

import os
import struct

# ---------------------------------------------------------------------------
# container probes
# ---------------------------------------------------------------------------


def _probe_mp4(f, size: int) -> dict:
    """Walk top-level ISO-BMFF atoms for mvhd (duration) and tkhd (dimensions)."""
    duration = None
    width = height = None
    pos = 0
    while pos + 8 <= size and pos < 1 << 22:
        f.seek(pos)
        head = f.read(8)
        if len(head) < 8:
            break
        atom_size, atom_type = struct.unpack(">I4s", head)
        if atom_size == 1:
            big = f.read(8)
            if len(big) < 8:
                break
            atom_size = struct.unpack(">Q", big)[0]
            hdr = 16
        elif atom_size == 0:
            atom_size = size - pos
            hdr = 8
        else:
            hdr = 8
        if atom_size < hdr:
            break
        if atom_type == b"moov":
            # scan inside moov for mvhd / tkhd (bounded)
            limit = min(atom_size, 1 << 20)
            data = f.read(limit - hdr)
            for i in range(0, len(data) - 8):
                at = data[i:i + 4]
                if at == b"mvhd":
                    try:
                        ver = data[i + 4]
                        if ver == 1:
                            ts, du = struct.unpack(">IQ", data[i + 24:i + 36])
                        else:
                            ts, du = struct.unpack(">II", data[i + 16:i + 24])
                        if ts:
                            duration = du / ts
                    except struct.error:
                        pass
                elif at == b"tkhd":
                    try:
                        ver = data[i + 4]
                        off = i + (92 if ver == 1 else 80)
                        if off + 8 <= len(data):
                            w, h = struct.unpack(">II", data[off:off + 8])
                            w, h = w >> 16, h >> 16
                            if 0 < w < 100_000 and 0 < h < 100_000:
                                width, height = w, h
                    except struct.error:
                        pass
            break
        pos += atom_size
    out = {}
    if duration:
        out["duration"] = float(duration)
    if width and height:
        out["width"], out["height"] = int(width), int(height)
    return out


def _probe_mkv(f, size: int) -> dict:
    """EBML: find Segment > Info > TimecodeScale + Duration."""
    head = f.read(min(size, 1 << 20))
    duration = None
    scale = 1_000_000  # default ns

    def _find(buf: bytes, eid: bytes):
        return buf.find(eid)

    i = _find(head, b"\x15\x49\xa9\x66")  # Info
    if i >= 0:
        j = _find(head[i:i + 4096], b"\x2a\xd7\xb1")  # TimecodeScale
        if j >= 0:
            k = i + j + 3
            val = 0
            while k < len(head) and k < i + j + 12:
                val = (val << 8) | head[k]
                k += 1
            if val > 0:
                scale = val
        j = _find(head[i:i + 4096], b"\x44\x89")  # Duration (float)
        if j >= 0:
            k = i + j + 2
            sizeb = head[k] & 0x0F if k < len(head) else 0
            k += 1
            raw = head[k:k + sizeb]
            try:
                if sizeb == 4:
                    duration = struct.unpack(">f", raw)[0]
                elif sizeb == 8:
                    duration = struct.unpack(">d", raw)[0]
            except struct.error:
                pass
    out = {}
    if duration and duration > 0:
        out["duration"] = float(duration) * scale / 1e9
    return out


def _probe_avi(f, size: int) -> dict:
    head = f.read(min(size, 64 * 1024))
    i = head.find(b"avih")
    out = {}
    if i >= 0 and i + 32 <= len(head):
        try:
            _, _, _, _, w, h = struct.unpack("<IIIIII", head[i + 8:i + 32])
            if 0 < w < 100_000 and 0 < h < 100_000:
                out["width"], out["height"] = w, h
        except struct.error:
            pass
    return out


def _probe_wav(f, size: int) -> dict:
    head = f.read(128)
    out = {}
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        i = head.find(b"fmt ")
        if i >= 0 and i + 24 <= len(head):
            try:
                _, channels, rate, _, _, bits = struct.unpack("<HHIIHH", head[i + 8:i + 24])
                data_bytes = size - 44
                if rate and channels and bits:
                    out["duration"] = data_bytes / (rate * channels * bits / 8)
            except struct.error:
                pass
    return out


def _mp3_duration_and_tags(f, size: int) -> dict:
    f.seek(0)
    head = f.read(10)
    out: dict = {}
    pos = 0
    if head[:3] == b"ID3":
        flags = head[5]
        sync = 0
        for b in head[6:10]:
            sync = (sync << 7) | (b & 0x7F)
        f.seek(0)
        blob = f.read(min(sync + 64 * 1024, 1 << 20))
        out.update(_id3_tags(blob))
        pos = sync + 10 if not (flags & 0x10) else sync + 20
    # first MPEG frame for bitrate estimate
    f.seek(min(pos, size - 4))
    frame = f.read(4)
    if len(frame) == 4 and frame[0] == 0xFF and (frame[1] & 0xE0) == 0xE0:
        bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        bi = (frame[2] >> 4) & 0x0F
        if 0 < bi < len(bitrates):
            out["duration"] = (size - pos) * 8 / (bitrates[bi] * 1000)
    return out


def _id3_tags(blob: bytes) -> dict:
    out = {}
    for frame, key in ((b"TIT2", "title"), (b"TPE1", "artist"), (b"TALB", "album")):
        i = blob.find(frame)
        if i < 0 or i + 11 > len(blob):
            continue
        enc = blob[i + 10]
        ln = struct.unpack(">I", blob[i + 4:i + 8])[0]
        raw = blob[i + 11:i + 10 + ln]
        try:
            text = raw.decode("utf-16" if enc in (1, 2) else "utf-8", "ignore")
        except Exception:
            text = ""
        text = text.strip("\x00").strip()
        if text:
            out[key] = text
    return out


def _probe_flac(f, size: int) -> dict:
    head = f.read(min(size, 1 << 20))
    out: dict = {}
    if head[:4] == b"fLaC" and len(head) > 42:
        block = head[4:]
        if (block[0] & 0x7F) == 0:  # STREAMINFO
            try:
                rate = (block[10] << 12) | (block[11] << 4) | (block[12] >> 4)
                total = ((block[13] & 0x0F) << 32) | struct.unpack(">I", block[14:18])[0]
                if rate and total:
                    out["duration"] = total / rate
            except struct.error:
                pass
    # vorbis comments (plain UTF-8 KEY=value) for tags
    for key, name in (("TITLE=", "title"), ("ARTIST=", "artist"), ("ALBUM=", "album")):
        i = head.find(key.encode())
        if i >= 0:
            end = head.find(b"\x00", i)
            val = head[i + len(key):end if end > 0 else i + 128].decode("utf-8", "ignore").strip()
            if val:
                out[name] = val
    return out


_VIDEO_EXT = {".mp4", ".m4v", ".mov", ".3gp", ".m4a", ".mkv", ".webm", ".avi"}
_AUDIO_EXT = {".mp3", ".flac", ".wav"}


def probe(path: str) -> dict:
    """Best-effort {duration, width, height, title, artist, album} for media files."""
    ext = os.path.splitext(path)[1].lower()
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            if ext in {".mp4", ".m4v", ".mov", ".3gp", ".m4a"}:
                return _probe_mp4(f, size)
            if ext in {".mkv", ".webm"}:
                return _probe_mkv(f, size)
            if ext == ".avi":
                return _probe_avi(f, size)
            if ext == ".wav":
                return _probe_wav(f, size)
            if ext == ".mp3":
                return _mp3_duration_and_tags(f, size)
            if ext == ".flac":
                return _probe_flac(f, size)
    except OSError:
        pass
    return {}


# ---------------------------------------------------------------------------
# sampled body comparison: same media with different tags / rewritten container
# ---------------------------------------------------------------------------

_WINDOW = 8192
_POSITIONS = (0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85)


def same_media(a: str, b: str, min_hits: int = 6) -> bool:
    """True when most sampled windows of A appear in B. Windows are read at the
    same absolute offsets shifted by (size_b - size_a), so re-tagged MP3s and
    re-muxed MP4s (constant payload shift) still match."""
    try:
        sa = os.path.getsize(a)
        sb = os.path.getsize(b)
        if not (0.5 <= sa / max(1, sb) <= 2.0):
            return False
        shift = sb - sa
        hits = 0
        with open(a, "rb") as fa, open(b, "rb") as fb:
            for frac in _POSITIONS:
                pa = int(sa * frac)
                fa.seek(pa)
                wa = fa.read(_WINDOW)
                if not wa:
                    continue
                got = False
                for off in (pa + shift, pa, pa + shift - 2 * _WINDOW, pa + shift + 2 * _WINDOW):
                    if off < 0:
                        continue
                    fb.seek(off)
                    if fb.read(_WINDOW) == wa:
                        got = True
                        break
                if got:
                    hits += 1
        return hits >= min_hits
    except OSError:
        return False
