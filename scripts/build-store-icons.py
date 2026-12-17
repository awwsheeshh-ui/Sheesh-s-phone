#!/usr/bin/env python3
"""Build one square, equally sized Shytstore icon per app.

Every listing must show the app's own artwork: raster logos are copied and
scaled from the app's existing brand asset, and the three apps that never had a
raster asset get their icon drawn from the mark they already use in their own
UI (Refocus' green mascot, Lyf Pro's progress ring, Griply's grip bars).

Output: web/assets/logos/<app-id>.png (256×256, transparent outside the shape) — the
single logo folder every surface reads through web/js/logos.js.
Run from the repository root:  python3 scripts/build-store-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "web" / "assets"
OUT = SRC / "logos"
SIZE = 256

# Apps that already ship a raster logo: reuse it verbatim.
RASTER = {
    # Goals ships the red mountain-and-flag mark the user supplied; it is already
    # canonical in web/assets/logos/ and is never re-derived.
    "goals": "logos/goals.png",
    "nightmare": "logos/neetmare.png",
    "syllabus-tracker": "logos/syllabus-tracker.png",
    "music-v2": "logos/music-v2.png",
}
# Apps whose only brand asset is vector: the SVG itself is used in listings, so
# nothing is generated here on purpose (no stand-in art).
VECTOR_ONLY = {"notes", "toolbox", "manifest-it"}


def squarish(img: Image.Image) -> Image.Image:
    img = img.convert("RGBA")
    side = min(img.size)
    if img.size[0] != img.size[1]:
        left = (img.size[0] - side) // 2
        top = (img.size[1] - side) // 2
        img = img.crop((left, top, left + side, top + side))
    return img.resize((SIZE, SIZE), Image.LANCZOS)


def rounded(img: Image.Image, radius: int) -> Image.Image:
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.size[0] - 1, img.size[1] - 1), radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def canvas(bg: tuple) -> Image.Image:
    return Image.new("RGBA", (SIZE, SIZE), bg + (255,))


def draw_refocus() -> Image.Image:
    """The mascot Refocus already renders inside its own app."""
    img = canvas((19, 32, 15))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((38, 44, 218, 196), radius=48, fill=(126, 217, 87, 255))
    d.rounded_rectangle((38, 150, 218, 214), radius=48, fill=(126, 217, 87, 255))
    d.line((70, 48, 190, 48), fill=(75, 156, 50, 255), width=8)
    for cx in (96, 160):
        d.ellipse((cx - 30, 96, cx + 30, 156), fill=(255, 255, 255, 255))
    for cx in (100, 156):
        d.ellipse((cx - 14, 116, cx + 14, 144), fill=(27, 42, 20, 255))
    d.arc((104, 150, 152, 182), start=20, end=160, fill=(27, 42, 20, 255), width=8)
    return rounded(img, 58)


def draw_lyf_pro() -> Image.Image:
    """Lyf Pro's progress ring on its dark brand tile."""
    img = canvas((9, 27, 25))
    d = ImageDraw.Draw(img)
    d.ellipse((44, 44, 212, 212), outline=(35, 66, 62, 255), width=18)
    d.arc((44, 44, 212, 212), start=-90, end=150, fill=(45, 212, 191, 255), width=18)
    d.ellipse((104, 104, 152, 152), fill=(240, 169, 76, 255))
    return rounded(img, 58)


def draw_griply() -> Image.Image:
    """Griply's grip bars in its mint palette."""
    img = canvas((23, 43, 42))
    d = ImageDraw.Draw(img)
    for i, width in enumerate((132, 104, 76)):
        top = 76 + i * 40
        d.rounded_rectangle((62, top, 62 + width, top + 22), radius=11, fill=(85, 214, 165, 255))
    d.rounded_rectangle((62, 76, 84, 118), radius=11, fill=(85, 214, 165, 255))
    return rounded(img, 58)


DRAWN = {"re-focus": draw_refocus, "lyf-pro": draw_lyf_pro, "griply": draw_griply}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for app, name in RASTER.items():
        squarish(Image.open(SRC / name)).save(OUT / f"{app}.png")
    for app, draw in DRAWN.items():
        draw().save(OUT / f"{app}.png")
    made = sorted(p.name for p in OUT.glob("*.png"))
    print("store icons:", ", ".join(made))
    print("vector-only (used as-is):", ", ".join(sorted(VECTOR_ONLY)))


if __name__ == "__main__":
    main()
