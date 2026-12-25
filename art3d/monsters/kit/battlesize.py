"""Battle size: today's painting beside the 3D sheet, on dark, light and snowy ground.

`python battlesize.py ../<monster> [--draft] [--before <older sheet@4x.png>] [--cells 0,10 9,2 ...]` -> review/battle-size.png
Each cell at the largest zoom (the 4x sheet, enlarged) and in its corner at normal zoom (the 1x sheet, enlarged twice).
`--draft` takes test cells (`render.py --draft --clean`) through the same finish as the sheets."""
import argparse

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from common import Monster
from pack import finish, shadow

GROUNDS = {"dark": (62, 84, 40), "light": (186, 178, 142), "snow": (132, 147, 172)}

parser = argparse.ArgumentParser()
parser.add_argument("monster")
parser.add_argument("--draft", action="store_true")
parser.add_argument("--before")
parser.add_argument("--cells", nargs="+", default=["0,2", "0,10", "0,22", "9,10"])
args = parser.parse_args()
m = Monster(args.monster)
cells = [tuple(map(int, c.split(","))) for c in args.cells]


def sheet(path4, path1=None):
    big = Image.open(path4).convert("RGBA")
    small = Image.open(path1).convert("RGBA") if path1 else big.resize((big.width//4, big.height//4), Image.Resampling.LANCZOS)
    return lambda r, c, s: {4: big, 1: small}[s].crop((c*m.w*s, r*m.h*s, (c+1)*m.w*s, (r+1)*m.h*s))


def draft(r, c, s):
    im = Image.open(m.work / "draft" / m.cell(r, c).name).convert("RGBA").resize((m.w*s, m.h*s), Image.Resampling.LANCZOS)
    lit = finish(im.convert("RGB"), **m.config.get("finish", {}))
    sharp = lit.filter(ImageFilter.UnsharpMask(radius=.85, percent={4: 95, 1: 70}[s], threshold=2))
    alpha = im.getchannel("A")
    body = Image.merge("RGBA", (*Image.composite(sharp, lit, alpha.point(lambda a: 255 if a == 255 else 0)).split(), alpha))
    return Image.alpha_composite(shadow(m, s, 0 < r < m.rows), body)


looks = [("Today's painting", sheet(m.sheet(4, True), m.sheet(1, True)))]
if args.before:
    looks.append(("3D before", sheet(args.before)))
looks.append(("3D test shot" if args.draft else "3D now", draft if args.draft else sheet(m.sheet(4), m.sheet(1))))
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
w, h = m.w*6, m.h*6                                              # 4x cell enlarged 1.5 times
W = Image.new("RGB", (130+len(cells)*(w+6), len(GROUNDS)*len(looks)*(h+6)), (25, 25, 25))
d = ImageDraw.Draw(W)
y = 0
for ground, colour in GROUNDS.items():
    noise = np.random.default_rng(3).normal(0, 5, (m.h, m.w, 1))
    turf = Image.fromarray(np.clip(np.array(colour)+noise, 0, 255).astype("u1")).resize((w, h), Image.Resampling.BICUBIC)
    for label, get in looks:
        d.multiline_text((6, y+8), label.replace(" ", "\n")+f"\n({ground})", fill="white", font=font)
        for i, (r, c) in enumerate(cells):
            tile = turf.copy()
            big = get(r, c, 4).resize((w, h), Image.Resampling.LANCZOS)
            tile.paste(big, (0, 0), big)
            small = get(r, c, 1)
            small = small.resize((m.w*2, m.h*2), Image.Resampling.NEAREST)
            tile.paste(small, (2, 2), small)
            W.paste(tile, (130+i*(w+6), y))
        y += h+6
out = m.folder / "review/battle-size.png"
W.save(out)
print(out, W.size)
