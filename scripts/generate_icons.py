"""Regenerate the PWA's PNG icons using only the Python standard library."""

from pathlib import Path
import argparse
import struct
import zlib


def chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def make_icon(size: int) -> bytes:
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            px, py = x * 512 / size, y * 512 / size
            color = (36, 75, 107)
            # Simple S/ mark, matching the understated website palette.
            if (125 <= py <= 152 and 150 <= px <= 302
                    or 242 <= py <= 269 and 150 <= px <= 302
                    or 359 <= py <= 386 and 150 <= px <= 302
                    or 152 <= py <= 242 and 125 <= px <= 153
                    or 269 <= py <= 359 and 299 <= px <= 327):
                color = (255, 255, 255)
            if abs(px - (386 - (py - 145) * 0.18)) <= 11 and 145 <= py <= 386:
                color = (225, 156, 126)
            rows.extend(color)
    return b"\x89PNG\r\n\x1a\n" + chunk(
        b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    ) + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b"")


def make_splash(width: int, height: int) -> bytes:
    size = min(width, height) // 3
    icon = make_icon(size)
    # make_icon uses a single IDAT chunk starting after the 33-byte PNG header.
    length = struct.unpack(">I", icon[33:37])[0]
    pixels = zlib.decompress(icon[41:41 + length])
    left, top = (width - size) // 2, (height - size) // 2
    background = bytes((36, 75, 107))
    full_row = b"\0" + background * width
    rows = bytearray(full_row * top)
    for row in range(size):
        start = row * (size * 3 + 1) + 1
        rows.extend(b"\0" + background * left + pixels[start:start + size * 3]
                    + background * (width - left - size))
    rows.extend(full_row * (height - top - size))
    return b"\x89PNG\r\n\x1a\n" + chunk(
        b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    ) + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b"")


def native_icons(root: Path) -> None:
    resources = root / "android" / "app" / "src" / "main" / "res"
    for density, size in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        for name in ("ic_launcher.png", "ic_launcher_round.png"):
            (resources / f"mipmap-{density}" / name).write_bytes(make_icon(size))
    assets = root / "ios" / "App" / "App" / "Assets.xcassets"
    (assets / "AppIcon.appiconset" / "AppIcon-512@2x.png").write_bytes(make_icon(1024))
    cache = {}
    for image in [*resources.glob("drawable*/splash.png"), *assets.glob("Splash.imageset/*.png")]:
        data = image.read_bytes()
        dimensions = struct.unpack(">II", data[16:24])
        if dimensions not in cache:
            cache[dimensions] = make_splash(*dimensions)
        image.write_bytes(cache[dimensions])
    print("Generated Android/iOS launcher icons and splash screens")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--native", action="store_true", help="Also regenerate Android/iOS assets")
    arguments = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    directory = root / "frontend" / "icons"
    for size in (192, 512):
        (directory / f"icon-{size}.png").write_bytes(make_icon(size))
        print(f"Generated icon-{size}.png")
    if arguments.native:
        native_icons(root)
