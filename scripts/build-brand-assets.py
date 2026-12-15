#!/usr/bin/env python3
"""Rebuild every launcher icon, splash screen and in-app mark from the one
original brand artwork in assets/brand/.

The source picture is never redrawn or re-generated: it is only ever scaled
(keeping its 1:1 aspect ratio) and placed on the brand tile, so what ships in
the APK is the user-supplied artwork itself.

Run from the repository root:  python3 scripts/build-brand-assets.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "brand" / "sheesh-logo-source.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
WEB_ASSETS = ROOT / "web" / "assets"

# Sampled from the artwork's own background so tiles blend with the drawing.
TILE = (242, 229, 221)
SPLASH_BG = (10, 10, 12)

MIPMAPS = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FOREGROUNDS = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}


def art(size: int) -> Image.Image:
    """The artwork itself, scaled to `size` with its aspect ratio intact."""
    img = Image.open(SRC).convert("RGBA")
    side = min(img.size)
    if img.size[0] != img.size[1]:  # keep the square crop centred, never stretched
        left = (img.size[0] - side) // 2
        top = (img.size[1] - side) // 2
        img = img.crop((left, top, left + side, top + side))
    return img.resize((size, size), Image.LANCZOS)


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def circle_mask(size: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    return mask


def tile(size: int, *, circle: bool = False) -> Image.Image:
    """The artwork on the brand tile, with a small breathing margin."""
    canvas = Image.new("RGBA", (size, size), TILE + (255,))
    inset = max(1, round(size * 0.02))
    art_size = size - inset * 2
    canvas.paste(art(art_size), (inset, inset))
    mask = circle_mask(size) if circle else rounded_mask(size, round(size * 0.22))
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(canvas, (0, 0), mask)
    return out


def adaptive_foreground(size: int) -> Image.Image:
    """108dp adaptive layer: the tile sits inside the 72dp safe circle."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = round(size * 0.78)
    chip = tile(inner)
    offset = (size - inner) // 2
    canvas.paste(chip, (offset, offset), chip)
    return canvas


def splash(width: int, height: int) -> Image.Image:
    canvas = Image.new("RGBA", (width, height), SPLASH_BG + (255,))
    side = round(min(width, height) * 0.34)
    chip = tile(side)
    canvas.paste(chip, ((width - side) // 2, (height - side) // 2), chip)
    return canvas


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"brand artwork missing: {SRC}")
    for density, size in MIPMAPS.items():
        folder = RES / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        tile(size).save(folder / "ic_launcher.png")
        tile(size, circle=True).save(folder / "ic_launcher_round.png")
    for density, size in FOREGROUNDS.items():
        adaptive_foreground(size).save(RES / f"mipmap-{density}" / "ic_launcher_foreground.png")
    for path in sorted(RES.glob("drawable-*/splash.png")):
        with Image.open(path) as existing:
            width, height = existing.size
        splash(width, height).save(path)
    WEB_ASSETS.mkdir(parents=True, exist_ok=True)
    tile(768).save(WEB_ASSETS / "sheesh-phone-logo.png")
    tile(512).save(ROOT / "assets" / "brand" / "sheesh-phone-icon-512.png")
    print("brand assets rebuilt from", SRC.relative_to(ROOT))


if __name__ == "__main__":
    main()
