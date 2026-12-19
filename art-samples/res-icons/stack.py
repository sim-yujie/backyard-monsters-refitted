"""Stacks the in-game crops: today and each direction, one picture per look and kind.

python3 -I stack.py   -> shots/compare-<kind>-<look>.png for kind in desk-bar, phone-bar, desk-panel
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

D = Path(__file__).resolve().parent / "shots"
G = D / "game"
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
SETS = [("today", "Today"), ("d1", "Direction 1: cleaner piles"), ("d2", "Direction 2: one object each"),
        ("d3", "Direction 3: stockroom")]

for kind, suffix, across in (("desk-bar", "@2x", False), ("phone-bar", "@3x", False), ("desk-panel", "@2x", True)):
    for look in ("modern", "classic"):
        ims = [(label, Image.open(G / f"{s}-{look}-{kind}{suffix}.png").convert("RGB")) for s, label in SETS
               if (G / f"{s}-{look}-{kind}{suffix}.png").exists()]
        if not ims:
            continue
        if kind == "desk-panel":  # only the cost rows and the price, not the empty art box
            ims = [(label, im.crop((0, int(im.height * 0.62), im.width, int(im.height * 0.78)))) for label, im in ims]
        lab = 44
        if across:
            w = sum(im.width for _, im in ims) + 16 * (len(ims) - 1)
            h = max(im.height for _, im in ims) + lab
            out = Image.new("RGB", (w, h), (30, 30, 34))
            x = 0
            for label, im in ims:
                ImageDraw.Draw(out).text((x + 8, 6), label.split(":")[0], fill="white", font=F)
                out.paste(im, (x, lab))
                x += im.width + 16
        else:
            w = max(im.width for _, im in ims)
            h = sum(im.height + lab for _, im in ims)
            out = Image.new("RGB", (w, h), (30, 30, 34))
            y = 0
            for label, im in ims:
                ImageDraw.Draw(out).text((8, y + 6), label, fill="white", font=F)
                out.paste(im, (0, y + lab))
                y += im.height + lab
        dest = D / f"compare-{kind}-{look}.png"
        out.save(dest)
        print(dest, out.size)
