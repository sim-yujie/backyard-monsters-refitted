"""desk_sheet.py (round 3): the ONE desk sheet. Row 1 = the overworld walls 1-5 (the yardstick), then one row per ladder
(big labels): Blocks 1-5 at 3x in Modern, the Modern wall in the game, Blocks 1-5 at 3x in Classic, the Classic wall.
Walls: yardtester's Inferno yard (own DB copy), Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3, via ?blocks=l1|l2|l3.
Needs film.mjs's shots in <worktree>/.shots/blocks-r3/game/. -> sheets/desk-blocks-r3.png"""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

SHOTS = b.ROOT / ".shots/blocks-r3/game"
OW = b.IW.parent / "walls"
BG = (40, 26, 22)
FB = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
FH = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
LADDERS = [("l1", "sol: 1st", "3 steel spikes | 4 ivory bone with horns | 5 molten magma in a black iron frame"),
           ("l2", "sol: 2nd", "3 steel spikes | 4 teal stone with copper bands | 5 red-hot iron with bone horns and a peak"),
           ("l3", "sol: 3rd", "3 steel spikes | 4 teal stone wedge | 5 brass furnace with a lava pool")]
CROP = (260, 200, 760, 580)  # the wall in the 1280x800 shot
BW, BH = 150, 200            # one block cell at 3x
WALL = (500, 380)
GAP = 30
COLS = [5 * BW, WALL[0], 5 * BW, WALL[0]]
W = GAP + sum(COLS) + GAP * 4
ROWH = 70 + WALL[1] + 40
OWH = 70 + BH + 50


def half(im):
    return im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")


def ladder_pics(key, classic):
    if classic:
        low = [Image.open(b.IW / f"top.{n}.v2.png").convert("RGBA") for n in (1, 2, 3)]
        return low + [Image.open(b.IW / f"options/top.k{key}{lv}.png").convert("RGBA") for lv in (4, 5)]
    low = [half(im) for im, _, _ in b.LOW]
    return low + [half(b.levels(key)[lv][0]) for lv in (4, 5)]


def strip(pics):
    s = Image.new("RGBA", (5 * BW, BH), BG + (255,))
    for n, p in enumerate(pics):
        p = p.resize((p.width * 3, p.height * 3), Image.LANCZOS)
        s.alpha_composite(p, (n * BW + (BW - p.width) // 2, BH - 10 - p.height))
    return s


S = Image.new("RGBA", (W, 110 + OWH + ROWH * len(LADDERS)), BG + (255,))
d = ImageDraw.Draw(S)
d.text((GAP, 18), "Inferno Block ladders, round 3: every step a new material and shape. Left to right: Modern Block 1-5 (3x) |"
       " Modern wall in the game | Classic Block 1-5 (3x) | Classic wall in the game", font=FS, fill=(235, 215, 195))
d.text((GAP, 54), "Walls: yardtester's Inferno yard, Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3 (dev switch ?blocks=l1|l2|l3)."
       " Blocks 1-3 are today's, unchanged.", font=FS, fill=(190, 170, 150))


def labels(y0, h):
    for n in range(5):
        for base in (GAP, GAP + COLS[0] + COLS[1] + 2 * GAP):
            d.text((base + n * BW + BW // 2 - 6, y0 + h + 2), str(n + 1), font=FS, fill=(200, 180, 160))


# yardstick row
y = 110
d.text((GAP, y + 4), "Overworld walls", font=FB, fill=(255, 236, 210))
d.text((GAP + d.textlength("Overworld walls", font=FB) + 24, y + 18), "the yardstick: crate, concrete, patterned stone, gold, black diamond",
       font=FH, fill=(230, 170, 90))
y0 = y + 66
S.alpha_composite(strip([half(Image.open(OW / f"top.3d{n}@2x.webp").convert("RGBA")) for n in range(1, 6)]), (GAP, y0))
OWF = ["top.1.png", "top.2.png", "top.3.png", "top.4.v2.png", "top.5.png"]
S.alpha_composite(strip([Image.open(OW / f).convert("RGBA") for f in OWF]), (GAP + COLS[0] + COLS[1] + 2 * GAP, y0))
labels(y0, BH)
for i, (key, rank, line) in enumerate(LADDERS):
    y = 110 + OWH + i * ROWH
    d.line((GAP, y - 6, W - GAP, y - 6), fill=(90, 60, 50), width=2)
    name = f"Ladder {key[1:]}  {b.LADDERS[key][0].replace('->', '>')}"
    d.text((GAP, y + 4), name, font=FB, fill=(255, 236, 210))
    tw = d.textlength(name, font=FB)
    d.text((GAP + tw + 24, y + 18), f"{rank}   {line}", font=FH, fill=(230, 170, 90))
    y0 = y + 66; x = GAP
    pieces = [strip(ladder_pics(key, False)), Image.open(SHOTS / f"{key}-modern.png").convert("RGBA").crop(CROP),
              strip(ladder_pics(key, True)), Image.open(SHOTS / f"{key}-classic.png").convert("RGBA").crop(CROP)]
    for n, p in enumerate(pieces):
        S.alpha_composite(p, (x, y0 + (WALL[1] - p.height if n % 2 == 0 else 0)))
        x += COLS[n] + GAP
    labels(y0, WALL[1])
out = b.HERE / "sheets/desk-blocks-r3.png"
S.convert("RGB").save(out, optimize=True)
print(out, S.size)
