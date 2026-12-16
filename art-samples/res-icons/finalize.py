"""Writes the game's resource icons (direction 1, "Cleaner piles", owner's pick 16 Dec 2026).

python3 -I finalize.py
Reads the tight cut-outs (take B of round 1; Classic Goo from the round-2 touch-up r2-goo, take 2) and writes
web/public/ui/resicons/<modern|classic>/<twigs|pebbles|putty|goo>.webp: 256 x 168 (twice the 128 x 84 box
every layout was made for), the object fitted with a margin, centred across by its outline and down by its
optical middle (halfway between its outline's middle and its paint's centre of mass), so a box centred on
a line of text puts the picture's middle on that line. Prints each file's placement.
"""
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402

D = Path(__file__).resolve().parent
W = D.parents[1]
OUT = W / "web/public/ui/resicons"
BOX = (256, 168)
MARGIN = 4
NAMES = {"r1": "twigs", "r2": "pebbles", "r3": "putty", "r4": "goo"}


def r2_goo():
    """Take 2 (right half) of the Classic Goo touch-up: a deeper green rim, a thicker tail."""
    sheet = Image.open(D / "r2-goo/sheet.png").convert("RGBA")
    cell = artlib.cells(sheet, 2, 1)[1]
    im = artlib.clean(artlib.key(cell, connected=True))
    im = artlib.largest_blob_only(im, min_share=0.01)
    im = im.crop(im.getbbox())
    im.save(D / "r2-goo/cut-r4.png")
    return im


def source(look, key):
    if look == "classic" and key == "r4":
        return r2_goo()
    return Image.open(D / f"d1-{look}-b/cut/{key}.png").convert("RGBA")


def mass_y(im):
    """The alpha-weighted centre of the picture, down from its top, in its own pixels."""
    a = im.getchannel("A").tobytes()
    hist_rows = [sum(a[y * im.width : (y + 1) * im.width]) for y in range(im.height)]
    total = sum(hist_rows)
    return sum(y * v for y, v in enumerate(hist_rows)) / total


def place(im):
    bbox = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    im = im.crop(bbox)
    # Optical middle, down from the top, as a share of the height.
    optical = (0.5 + mass_y(im) / im.height) / 2
    s = min((BOX[0] - 2 * MARGIN) / im.width, (BOX[1] - 2 * MARGIN) / im.height)
    while True:
        w, h = round(im.width * s), round(im.height * s)
        top = round(BOX[1] / 2 - optical * h)
        if top >= 2 and top + h <= BOX[1] - 2:
            break
        s *= 0.99
    fit = im.resize((w, h), Image.LANCZOS)
    box = Image.new("RGBA", BOX, (0, 0, 0, 0))
    box.alpha_composite(fit, ((BOX[0] - w) // 2, top))
    return box, (w, h, top, round(optical, 3))


for look in ("modern", "classic"):
    (OUT / look).mkdir(parents=True, exist_ok=True)
    for key, name in NAMES.items():
        box, info = place(source(look, key))
        dest = OUT / look / f"{name}.webp"
        box.save(dest, "WEBP", lossless=True)
        print(dest.relative_to(W), "w,h,top,optical =", info)
