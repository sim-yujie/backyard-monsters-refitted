"""
Owner sheets for Gobbard's card: python sheets.py <repo> <before shots dir> <after shots dir> <out dir>

- cards-modern.png / cards-classic.png: IC1-IC9 cards in a row, 2x (Classic 4x), new Gobbard last.
- icons.png: IC1-IC9 Modern icons and Classic small icons, 3x, on grass and on dark.
- before-after.png: the Locker card and the Incubator tile, before (round 2 painted, rejected 14 Dec) vs after (round 3), both looks.
- crops/<shot>-<look>.png: each in-game shot cropped to the Monsters window, 2x enlarged.
Shots come from work/shots/shoot.mjs at device scale 2 (2560x1440).
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

repo, before, after, out = (Path(a) for a in sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
(out / "crops").mkdir(exist_ok=True)
try:
    FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)
except OSError:
    FONT = ImageFont.load_default()
DARK = (38, 34, 30)


def labelled(img: Image.Image, text: str) -> Image.Image:
    sheet = Image.new("RGB", (img.width, img.height + 44), DARK)
    sheet.paste(img.convert("RGB"), (0, 44))
    ImageDraw.Draw(sheet).text((10, 6), text, fill=(240, 235, 225), font=FONT)
    return sheet


def row(images: list[Image.Image], gap: int = 8) -> Image.Image:
    w = sum(i.width for i in images) + gap * (len(images) - 1)
    h = max(i.height for i in images)
    sheet = Image.new("RGB", (w, h), DARK)
    x = 0
    for i in images:
        sheet.paste(i.convert("RGB"), (x, 0))
        x += i.width + gap
    return sheet


def column(images: list[Image.Image], gap: int = 8) -> Image.Image:
    w = max(i.width for i in images)
    h = sum(i.height for i in images) + gap * (len(images) - 1)
    sheet = Image.new("RGB", (w, h), DARK)
    y = 0
    for i in images:
        sheet.paste(i.convert("RGB"), (0, y))
        y += i.height + gap
    return sheet


portraits = repo / "web/public/portraits"
monsters = repo / "server/public/assets/monsters"
ids = [f"IC{n}" for n in range(1, 10)]

modern = [Image.open(portraits / f"{i}.webp") for i in ids]
column([row(modern[:5]), row(modern[5:])]).save(out / "cards-modern.png")
classic = [Image.open(monsters / f"{i}-portrait.jpg").resize((360, 240), Image.NEAREST) for i in ids]
column([row(classic[:5]), row(classic[5:])]).save(out / "cards-classic.png")


def on(bg: tuple[int, int, int], im: Image.Image) -> Image.Image:
    base = Image.new("RGBA", im.size, bg + (255,))
    base.alpha_composite(im.convert("RGBA"))
    return base


icons = row([Image.open(portraits / f"{i}-icon.webp").resize((168, 168), Image.LANCZOS) for i in ids])
small = [Image.open(monsters / f"{i}-small.png").convert("RGBA").resize((135, 120), Image.NEAREST) for i in ids]
column([labelled(icons, "Modern icons (3x2 scale), IC1-IC9"),
        labelled(row([on((70, 130, 60), s) for s in small], 41), "Classic small icons (3x), on grass"),
        labelled(row([on((40, 36, 34), s) for s in small], 41), "Classic small icons (3x), on dark")]).save(out / "icons.png")

# Crops of the in-game shots: the Monsters window (device scale 2).
WINDOWS = {"locker": (520, 200, 2040, 1380), "hatch": (80, 200, 2480, 1340), "compound": (80, 200, 2480, 1340)}
CARD = {"locker": (1210, 500, 1960, 740), "hatch": (150, 820, 1680, 1040), "compound": (590, 770, 1640, 1030)}
for folder, tag in ((before, "before"), (after, "after")):
    for shot, box in WINDOWS.items():
        for look in ("modern", "classic"):
            path = folder / f"{shot}-{look}.png"
            if path.exists():
                Image.open(path).crop(box).save(out / "crops" / f"{shot}-{look}-{tag}.png")

pairs = []
for shot, box in CARD.items():
    for look in ("modern", "classic"):
        b, a = before / f"{shot}-{look}.png", after / f"{shot}-{look}.png"
        if b.exists() and a.exists():
            crop_b = Image.open(b).crop(box)
            crop_a = Image.open(a).crop(box)
            pairs.append(row([labelled(crop_b, f"Before (r2), {shot}, {look}"), labelled(crop_a, f"After (r3), {shot}, {look}")], 16))
if pairs:
    column(pairs, 16).save(out / "before-after.png")
print("sheets in", out)
