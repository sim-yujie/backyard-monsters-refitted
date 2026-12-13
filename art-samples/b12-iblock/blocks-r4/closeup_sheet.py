"""closeup_sheet.py (round 4): the in-game walls up close. For l3 (round 3), l3a and l3b: the wall of film.mjs's shots
(yardtester's Inferno yard, own DB copy) cropped tight and enlarged 2x, Modern left, Classic right.
-> sheets/closeup-blocks-r4.png. Run from this folder."""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

SHOTS = b.ROOT / ".shots/blocks-r4/game"
CROP = (330, 230, 720, 560)  # the 1-2-3-4-4-5-5 / 5-5-4-4-3 wall in the 1280x800 shot
Z, GAP, HEAD = 2, 24, 70
cw, ch = (CROP[2] - CROP[0]) * Z, (CROP[3] - CROP[1]) * Z
BG = (40, 26, 22)
FB = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 40)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 26)
ROWS = [("l3", "l3: Ladder 3, round 3"), ("l3a", f"l3a: polished take {b.WIRED['l3a'][1].upper()}"),
        ("l3b", f"l3b: polished take {b.WIRED['l3b'][1].upper()}")]
W = GAP * 3 + cw * 2
S = Image.new("RGB", (W, 90 + len(ROWS) * (HEAD + ch + GAP)), BG)
d = ImageDraw.Draw(S)
d.text((GAP, 24), "In the game, up close (2x): Modern left, Classic right. yardtester's Inferno yard, "
       "Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3.", font=FS, fill=(235, 215, 195))
for i, (key, title) in enumerate(ROWS):
    y = 90 + i * (HEAD + ch + GAP)
    d.text((GAP, y + 10), title, font=FB, fill=(255, 236, 210))
    for j, look in enumerate(("modern", "classic")):
        im = Image.open(SHOTS / f"{key}-{look}.png").convert("RGB").crop(CROP).resize((cw, ch), Image.LANCZOS)
        S.paste(im, (GAP + j * (cw + GAP), y + HEAD))
out = b.HERE / "sheets/closeup-blocks-r4.png"
S.save(out, optimize=True)
print(out, S.size)
