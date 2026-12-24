"""Overview pages for choosing: `python overview/make.py` from art3d/monsters, with the kit's Python."""
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "kit"))
from common import Monster  # noqa: E402
from compare import grass  # noqa: E402

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
layouts = json.loads((ROOT / "kit/layouts.json").read_text())
folders = {json.loads(f.read_text())["id"]: f.parent for f in ROOT.glob("*/monster.json")}
order = [i for i in [f"C{n}" for n in range(1, 13)] + ["C12Gold"] + [f"C{n}" for n in range(13, 20)]
         + [f"IC{n}" for n in range(1, 9)] if i in folders]
print(len(order), "monsters")

# Portrait left, 3D right.
W, H = 780, 390 + 44
per_page = 12
big = ImageFont.truetype(FONT, 26)
for page in range(0, len(order), per_page):
    ids = order[page:page + per_page]
    rows = -(-len(ids) // 3)
    out = Image.new("RGB", (W * 3, H * rows), (34, 34, 32))
    draw = ImageDraw.Draw(out)
    for k, i in enumerate(ids):
        pic = Image.open(folders[i] / "review/portrait-vs-3d.jpg").convert("RGB")
        pic.thumbnail((W - 12, H - 50), Image.LANCZOS)
        x, y = k % 3 * W, k // 3 * H
        out.paste(pic, (x + (W - pic.width) // 2, y + 6))
        draw.text((x + W // 2, y + H - 24), layouts[i]["name"], font=big, fill="white", anchor="mm")
    out.save(HERE / f"portrait-vs-3d-page-{page // per_page + 1}.jpg", quality=88)
    print(out.size)

# Real battle size on grass: painted above, 3D below; front, side, back, strike from the side.
small = ImageFont.truetype(FONT, 11)
CW, CH, COLS = 390, 220, 4
rows = -(-len(order) // COLS)
out = grass((CW * COLS, CH * rows), 1)
draw = ImageDraw.Draw(out)
for k, i in enumerate(order):
    m = Monster(folders[i])
    x, y = k % COLS * CW, k // COLS * CH
    draw.rectangle((x, y, x + CW - 1, y + CH - 1), outline=(60, 80, 45))
    draw.text((x + 6, y + 4), layouts[i]["name"], font=small, fill="white")
    turn = m.dirs / 4
    hit = 5 if m.layout["rows"] == 8 else 9
    views = [(0, round(turn)), (0, 0), (0, round(turn * 3)), (hit, 0)]
    for r in (0, 1):
        sheet = Image.open(m.sheet(1, r == 0)).convert("RGBA")
        for c, (row, col) in enumerate(views):
            cell = m.crop(sheet, 1, row, col, painting=r == 0)
            out.paste(cell, (x + 8 + c * 94 + (94 - m.w) // 2, y + 112 + r * 102 - m.h), cell)
out.save(HERE / "battle-size-painted-over-3d.jpg", quality=93)
print(out.size)
