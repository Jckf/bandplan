#!/usr/bin/env python3
"""Draws the app icons (the same design as assets/favicon.svg) as PNG files.

    python3 tools/make_icons.py
"""
import pathlib
import struct
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "icons"
BACKGROUND = (0x0F, 0x2A, 0x33)
# x, y, width, height on a 32-unit grid, then colour: as in favicon.svg.
SHAPES = [
    (4, 7, 24, 5, (0x4F, 0xA3, 0xC7)),
    (4, 14, 24, 5, (0x6C, 0x7F, 0xD1)),
    (13, 7, 7, 12, (0xF5, 0xA8, 0x00)),
    (4, 21, 24, 4, (0xF2, 0xD3, 0x98)),
    (17, 4, 2, 24, (0xE0, 0x24, 0x5E)),
]


def png(size, scale):
    """scale < 1 shrinks the drawing towards the centre, for maskable icons."""
    rows = [[BACKGROUND] * size for _ in range(size)]
    unit, offset = size * scale / 32, size * (1 - scale) / 2
    for x, y, w, h, colour in SHAPES:
        for py in range(round(offset + y * unit), round(offset + (y + h) * unit)):
            for px in range(round(offset + x * unit), round(offset + (x + w) * unit)):
                rows[py][px] = colour
    raw = b"".join(b"\x00" + bytes(c for pixel in row for c in pixel) for row in rows)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, size, scale in (("icon-192.png", 192, 1), ("icon-512.png", 512, 1), ("icon-maskable-512.png", 512, 0.7)):
        (OUT / name).write_bytes(png(size, scale))
        print(name)


if __name__ == "__main__":
    main()
