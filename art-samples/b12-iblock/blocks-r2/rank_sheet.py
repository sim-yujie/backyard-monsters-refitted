"""rank_sheet.py [letters] [out] [concepts]: options A-G as rows, Block 1-5 at 3x and at game size, on Inferno ground. -> sheets/options-all.png"""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

BG = (52, 30, 26, 255)
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
low = [(Image.open(b.IW / f"top.3d{n}@2x.webp").convert("RGBA"), *o) for n, o in ((1, (-24, -6)), (2, (-21, -10)), (3, (-20, -24)))]
Z = 1.5  # 2x art at 1.5 = 3x game size
CW, ROWH, LBL = 180, 230, 640
letters = sys.argv[1] if len(sys.argv) > 1 else "ABCDEFG"
CON = len(sys.argv) > 3 and sys.argv[3] == "concepts"
names = {"A": "current", **{k: v[0] for k, v in (b.CONCEPTS if CON else b.OPTIONS).items()}}
S = Image.new("RGBA", (LBL + 5 * CW + 40 + 5 * 60 + 40, 70 + ROWH * len(letters)), BG)
d = ImageDraw.Draw(S)
d.text((20, 18), "Block 1-5 per option: 3x (left), game size (right)", font=f, fill=(240, 220, 200))
for i, L in enumerate(letters):
    y0 = 70 + i * ROWH; base = y0 + ROWH - 40
    d.text((20, y0 + 70), f"{L}  {names[L]}", font=F, fill=(255, 236, 210))
    lv = low + [b.option_levels(L, CON)[4], b.option_levels(L, CON)[5]]
    for n, (im, ox, oy) in enumerate(lv):
        big = im.resize((round(im.width * Z), round(im.height * Z)), Image.LANCZOS)
        cx = LBL + n * CW + CW // 2
        # anchor point (0,0) of the tile at (cx, base - 20*3)
        S.alpha_composite(big, (round(cx + ox * 3), round(base - 60 + oy * 3)))
        one = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
        gx = LBL + 5 * CW + 40 + n * 60 + 30
        S.alpha_composite(one, (gx + ox, base - 20 + oy))
        d.text((cx - 8, base + 6), str(n + 1), font=f, fill=(200, 180, 160))
S.convert("RGB").save(sys.argv[2] if len(sys.argv) > 2 else "sheets/options-all.png")
print(S.size)
