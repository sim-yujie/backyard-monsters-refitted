"""Size sheet: today's piles, round 1's direction 1 and the final icons at 16/24/32/64 px tall,
on dark, light and look-B pills.

python3 -I size_sheet.py <out.png> [sets...]   (sets: today, r1, final; default all three; one section per look)
"""
import io
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W = Path(__file__).resolve().parents[2]
ICONS = W / "web/public/ui/resicons"
TODAY = W / "server/public/assets/popups"
KEYS = ("r1", "r2", "r3", "r4")
TODAY_FILE = {"r1": "twigs", "r2": "pebbles", "r3": "putty", "r4": "goo"}
PILL = {"r1": (200, 116, 31), "r2": (127, 155, 184), "r3": (178, 90, 224), "r4": (98, 194, 42)}
DARK, LIGHT = (34, 34, 40), (243, 231, 207)
SIZES = (16, 24, 32, 64)
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
font = ImageFont.truetype(F, 16)
big = ImageFont.truetype(F, 22)

out = Path(sys.argv[1])
sets = sys.argv[2:] or ["today", "r1", "final"]
NAMES = {"r1": "twigs", "r2": "pebbles", "r3": "putty", "r4": "goo"}
LABEL = {"today": "Today", "r1": "Round 1", "final": "Final"}


def art(s, look, key):
    if s == "today":
        return Image.open(TODAY / f"resource{TODAY_FILE[key]}.png").convert("RGBA").crop((0, 22, 128, 106))
    if s == "r1":
        data = subprocess.run(["git", "-C", str(W), "show", f"5cb396ffa:web/public/ui/resicons/d1-{look}-{key}.webp"],
                              capture_output=True, check=True).stdout
        return Image.open(io.BytesIO(data)).convert("RGBA")
    return Image.open(ICONS / look / f"{NAMES[key]}.webp").convert("RGBA")


def at(im, h):
    return im.resize((round(h * 128 / 84), h), Image.LANCZOS)


GAP = 10
PANEL_W = 4 * (round(64 * 128 / 84) + GAP) + GAP
ROW_H = sum(SIZES) + GAP * (len(SIZES) + 1)
LABEL_W = 150


def panel(s, look, bg):
    p = Image.new("RGBA", (PANEL_W, ROW_H), DARK if bg == "dark" else LIGHT if bg == "light" else (52, 46, 40))
    d = ImageDraw.Draw(p)
    y = GAP
    for h in SIZES:
        x = GAP
        for key in KEYS:
            ic = at(art(s, look, key), h)
            if bg == "pill":
                d.rounded_rectangle((x - 3, y - 2, x + ic.width + 3, y + h + 2), radius=(h + 4) // 2, fill=PILL[key])
            p.alpha_composite(ic, (x, y))
            x += round(64 * 128 / 84) + GAP
        y += h + GAP
    return p


rows = []
for look in ("modern", "classic"):
    rows.append(("title", f"{look.upper()} look", None))
    for s in sets:
        rows.append(("row", s, look))

width = LABEL_W + 3 * (PANEL_W + GAP)
height = sum(40 if kind == "title" else ROW_H + GAP for kind, *_ in rows) + 40
sheet = Image.new("RGBA", (width, height), (70, 70, 76))
d = ImageDraw.Draw(sheet)
d.text((LABEL_W, 8), "on dark", fill="white", font=font)
d.text((LABEL_W + PANEL_W + GAP, 8), "on light", fill="white", font=font)
d.text((LABEL_W + 2 * (PANEL_W + GAP), 8), "on look-B pill colours   (rows: 16, 24, 32, 64 px tall)", fill="white", font=font)
y = 34
for kind, s, look in rows:
    if kind == "title":
        d.text((8, y + 8), s, fill=(255, 220, 120), font=big)
        y += 40
        continue
    d.text((8, y + ROW_H // 2 - 10), LABEL[s], fill="white", font=font)
    for i, bg in enumerate(("dark", "light", "pill")):
        sheet.alpha_composite(panel(s, look, bg), (LABEL_W + i * (PANEL_W + GAP), y))
    y += ROW_H + GAP
sheet.convert("RGB").save(out)
print(out, sheet.size)
