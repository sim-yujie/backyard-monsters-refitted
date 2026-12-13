"""rank_sheet.py [ids, comma-separated] [out] [concepts]: overworld walls 1-5 (yardstick) then one row per ladder, Blocks 1-5 at 3x
(left) and game size (right), on Inferno ground. Run from this folder."""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

BG = (52, 30, 26, 255)
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 40)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
Z = 1.5
CW, ROWH, LBL = 180, 240, 900
ids = (sys.argv[1] if len(sys.argv) > 1 else "1,2,3,4,5,6").split(",")
CON = len(sys.argv) > 3 and sys.argv[3] == "concepts"
names = {k: v[0] for k, v in (b.CONCEPTS if CON else b.LADDERS).items()}
OW = b.IW.parent / "walls"
S = Image.new("RGBA", (LBL + 5 * CW + 40 + 5 * 60 + 40, 70 + ROWH * (len(ids) + 1)), BG)
d = ImageDraw.Draw(S)
d.text((20, 18), "Level 1-5: 3x (left), game size (right). Top row = overworld walls, the yardstick", font=f, fill=(240, 220, 200))
rows = [("Overworld walls", [(Image.open(OW / f"top.3d{n}@2x.webp").convert("RGBA"), -21, -21) for n in range(1, 6)])]
for k in ids:
    lv = b.levels(k, CON)
    rows.append((f"Ladder {k.lstrip('l')}  {names[k]}", b.LOW + [lv[4], lv[5]]))
for i, (name, lv) in enumerate(rows):
    y0 = 70 + i * ROWH; base = y0 + ROWH - 40
    d.text((20, y0 + 80), name, font=F, fill=(255, 236, 210))
    for n, (im, ox, oy) in enumerate(lv):
        big = im.resize((round(im.width * Z), round(im.height * Z)), Image.LANCZOS)
        cx = LBL + n * CW + CW // 2
        S.alpha_composite(big, (round(cx + ox * 3), round(base - 60 + oy * 3)))
        one = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
        gx = LBL + 5 * CW + 40 + n * 60 + 30
        S.alpha_composite(one, (gx + ox, base - 20 + oy))
        d.text((cx - 8, base + 6), str(n + 1), font=f, fill=(200, 180, 160))
S.convert("RGB").save(sys.argv[2] if len(sys.argv) > 2 else "sheets/ladders-all.png")
print(S.size)
