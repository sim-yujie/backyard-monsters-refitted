"""rank_sheet.py [out]: for sol's ranking. Row 1 = overworld walls 1-5 (yardstick); then Ladder 3 round 3 and takes A-C:
Blocks 1-5 at 3x, at game size, and a touching run 1-2-3-4-4-5-5 at game size (x2 next to it). Run from this folder."""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

BG = (52, 30, 26, 255)
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 36)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
Z = 1.5
CW, ROWH, LBL = 170, 250, 620
RUNW = 260
OW = b.IW.parent / "walls"
rows = [("Overworld walls", [(Image.open(OW / f"top.3d{n}@2x.webp").convert("RGBA"), -21, -21) for n in range(1, 6)])]
rows.append(("Ladder 3, round 3", b.LOW + [b.levels("l3")[4], b.levels("l3")[5]]))
for k, name in b.TAKES.items():
    lv = b.levels(k)
    rows.append((f"Take {k[1].upper()}", b.LOW + [lv[4], lv[5]]))
X1 = LBL + 5 * CW + 30          # game-size singles
X2 = X1 + 5 * 60 + 40           # touching run, game size
X3 = X2 + RUNW + 40             # touching run, 2x
S = Image.new("RGBA", (X3 + 2 * RUNW + 20, 70 + ROWH * len(rows)), BG)
d = ImageDraw.Draw(S)
d.text((20, 18), "Blocks 1-5 at 3x | game size | a touching run 1-2-3-4-4-5-5 at game size | the same run x2", font=f, fill=(240, 220, 200))


def run(lv, scale):
    """touching blocks along the yard's X axis: each next block 20 px right, 10 px down (game px)."""
    seq = [0, 1, 2, 3, 3, 4, 4]
    c = Image.new("RGBA", (RUNW * scale, 200 * scale))
    for i, n in enumerate(seq):
        im, ox, oy = lv[n]
        one = im.resize((im.width * scale // 2, im.height * scale // 2), Image.LANCZOS)
        c.alpha_composite(one, ((30 + 20 * i + ox) * scale, (60 + 10 * i + oy) * scale))
    return c


for i, (name, lv) in enumerate(rows):
    y0 = 70 + i * ROWH; base = y0 + ROWH - 40
    d.text((20, y0 + 90), name, font=F, fill=(255, 236, 210))
    for n, (im, ox, oy) in enumerate(lv):
        big = im.resize((round(im.width * Z), round(im.height * Z)), Image.LANCZOS)
        cx = LBL + n * CW + CW // 2
        S.alpha_composite(big, (round(cx + ox * 3), round(base - 60 + oy * 3)))
        one = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
        S.alpha_composite(one, (X1 + n * 60 + 30 + ox, base - 20 + oy))
        d.text((cx - 8, base + 6), str(n + 1), font=f, fill=(200, 180, 160))
    S.alpha_composite(run(lv, 1), (X2, y0 + 20))
    r2 = run(lv, 2).crop((0, 40, 2 * RUNW, 40 + ROWH - 10))
    S.alpha_composite(r2, (X3, y0))
S.convert("RGB").save(sys.argv[1] if len(sys.argv) > 1 else "sheets/rank-takes.png")
print(S.size)
