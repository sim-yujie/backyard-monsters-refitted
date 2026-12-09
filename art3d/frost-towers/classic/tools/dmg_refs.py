"""dmg_refs.py : reference sheets for the Codex damaged/destroyed calls (Classic take B), one per item.

    python3 tools/dmg_refs.py

refs/dmg-<item>.png: row 1 the approved Classic take B pictures (numbered 1-3: tiers), row 2 the approved Modern 3D
damaged looks of the same tiers and the one destroyed wreck (numbered 4-7), all at 3x their in-game size on grey.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent.parent
ROOT = HERE.parents[2]
ASSETS = ROOT / "server/public/assets/buildings"
FOLDER = {"spire": "frostspire", "beacon": "aurorabeacon", "hush": "hushtotem", "wall": "rimewall"}
Z = 3 / 2  # @2x -> 3x
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)


def big(p):
    im = Image.open(p).convert("RGBA")
    return im.resize((round(im.width * Z), round(im.height * Z)), Image.LANCZOS)


def sheet(item):
    f = ASSETS / FOLDER[item]
    if item == "wall":
        r1 = [big(HERE / "takeb/wall-block.game@2x.png")]
        r2 = [big(f / "top.3d1.damaged@2x.webp"), big(f / "top.3d1.destroyed@2x.webp")]
    else:
        r1 = [big(HERE / f"takeb/{item}-t{t}.game@2x.png") for t in (1, 2, 3)]
        r2 = [big(f / f"top.t{t}.damaged@2x.webp") for t in (1, 2, 3)] + [big(f / "top.t1.destroyed@2x.webp")]
    cw = max(i.width for i in r1 + r2) + 40
    h1, h2 = max(i.height for i in r1) + 60, max(i.height for i in r2) + 60
    out = Image.new("RGB", (cw * max(len(r1), len(r2)), h1 + h2), (150, 152, 160))
    d = ImageDraw.Draw(out)
    n = 1
    for y, h, row in ((0, h1, r1), (h1, h2, r2)):
        for i, im in enumerate(row):
            x = i * cw + (cw - im.width) // 2
            out.paste(im, (x, y + h - 20 - im.height), im)
            d.text((i * cw + 8, y + 6), str(n), fill=(20, 20, 20), font=FONT)
            n += 1
    out.save(HERE / f"refs/dmg-{item}.png")
    print(item, out.size)


for it in FOLDER:
    sheet(it)
