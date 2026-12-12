"""strip_sheet.py <out.png> <folder> <tier> : the Classic turret and fire strips of a turning tower as the game cuts
them (rows from rows/<folder>.jsonl), on Classic snow grey at 2x: the body with the idle turret at 8 headings, then
each fire pose at 4 headings; and the take B painting and the Modern still beside the Classic still."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent.parent
A = HERE.parents[2] / "server/public/assets/buildings"
out, folder, tier = sys.argv[1], sys.argv[2], int(sys.argv[3])
row = next(json.loads(l) for l in (HERE / "rows" / f"{folder}.jsonl").read_text().splitlines()
           if json.loads(l).get("tier") == tier and "state" not in json.loads(l))
Z = 2                     # screen px a 1x px in the sheet (the @2x files at their own size)
OX, OY = 70, 150          # where the building's origin sits in each tile, 1x px
TW, TH = 140, 200


def tile(layers):
    t = Image.new("RGBA", (TW * Z, TH * Z), (172, 176, 186, 255))
    for im, x, y in layers:
        t.alpha_composite(im, ((OX + x) * Z, (OY + y) * Z))
    return t


body = Image.open(A / folder / row["turret"]["body"][0]).convert("RGBA")
bx, by = row["turret"]["body"][1:3]


def cell(spec, grid, i):
    f, x, y, w, h = spec[:5]
    s = Image.open(A / folder / f).convert("RGBA")
    c = s.crop(((i % grid) * w * 2, (i // grid) * h * 2, (i % grid + 1) * w * 2, (i // grid + 1) * h * 2))
    return c, x, y


tiles = []
for k in range(0, 32, 4):
    tiles.append((f"idle h{k}", tile([(body, bx, by), cell(row["turret"]["strip"], 8, k)])))
poses = row["fire"]["strip"][5] // 32
for p in range(poses):
    for k in (0, 8, 16, 24):
        tiles.append((f"fire p{p} h{k}", tile([(body, bx, by), cell(row["fire"]["strip"], 16, p * 32 + k)])))
top = Image.open(A / folder / row["top"][0]).convert("RGBA")
tiles.insert(0, ("Classic still", tile([(top, *row["top"][1:3])])))
key = {"snowballmortar": "mortar", "iciclelance": "lance"}[folder]
tb = Image.open(HERE / "takeb" / f"{key}-t{tier}.game@2x.png").convert("RGBA")
tiles.insert(1, ("take B painting", tile([(tb, row["top"][1] + (top.width - tb.width) // 4, row["top"][2] + (top.height - tb.height) // 2)])))
mod = Image.open(A / folder / f"top.t{tier}@2x.webp").convert("RGBA")
tiles.insert(2, ("Modern still", tile([(mod, *row["top"][1:3])])))
cols = 8
rows = -(-len(tiles) // cols)
sheet = Image.new("RGB", (cols * TW * Z, rows * (TH * Z + 30)), (30, 32, 40))
d = ImageDraw.Draw(sheet)
for i, (lab, t) in enumerate(tiles):
    x, y = (i % cols) * TW * Z, (i // cols) * (TH * Z + 30)
    sheet.paste(t.convert("RGB"), (x, y + 30))
    d.text((x + 6, y + 8), lab, fill=(240, 240, 240))
sheet.save(out)
print(out, sheet.size)
