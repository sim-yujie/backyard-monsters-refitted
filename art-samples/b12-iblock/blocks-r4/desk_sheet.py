"""desk_sheet.py (round 4): the ONE desk sheet. Row 1 = the overworld walls 1-5 (the yardstick), then Ladder 3 as in round 3
and the two takes wired as l3a / l3b (big labels): Blocks 1-5 at 3x in Modern, the Modern wall in the game, Blocks 1-5 at 3x
in Classic, the Classic wall. Walls: yardtester's Inferno yard (own DB copy), Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3.
Needs film.mjs's shots in <worktree>/.shots/blocks-r4/game/<id>-<look>.png. -> sheets/desk-blocks-r4.png"""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

SHOTS = b.ROOT / ".shots/blocks-r4/game"
OW = b.IW.parent / "walls"
BG = (40, 26, 22)
FB = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
FH = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
ROWS = [  # (dev switch id, take folder, title, line)
    ("l3", "l3", "l3: Ladder 3, round 3", "3 steel spikes | 4 teal stone wedge | 5 gold block, black collar, lava pool"),
] + [(k, b.WIRED[k], f"{k}: Ladder 3 polished, take {b.WIRED[k][1].upper()}", b.LINES[b.WIRED[k]]) for k in ("l3a", "l3b")]
CROP = (250, 210, 750, 590)  # the wall in the 1280x800 shot
BW, BH = 150, 200
WALL = (500, 380)
GAP = 30
COLS = [5 * BW, WALL[0], 5 * BW, WALL[0]]
W = GAP + sum(COLS) + GAP * 4
ROWH = 70 + WALL[1] + 40
OWH = 70 + BH + 50


def half(im):
    return im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")


def ladder_pics(key, folder, classic):
    if classic:
        low = [Image.open(b.IW / f"top.{n}.v2.png").convert("RGBA") for n in (1, 2, 3)]
        return low + [Image.open(b.IW / f"options/top.k{key}{lv}.png").convert("RGBA") for lv in (4, 5)]
    return [half(im) for im, _, _ in b.LOW] + [half(b.levels(folder)[lv][0]) for lv in (4, 5)]


def strip(pics):
    s = Image.new("RGBA", (5 * BW, BH), BG + (255,))
    for n, p in enumerate(pics):
        p = p.resize((p.width * 3, p.height * 3), Image.LANCZOS)
        s.alpha_composite(p, (n * BW + (BW - p.width) // 2, BH - 10 - p.height))
    return s


S = Image.new("RGBA", (W, 110 + OWH + ROWH * len(ROWS)), BG + (255,))
d = ImageDraw.Draw(S)
d.text((GAP, 18), "Inferno Blocks, round 4: Ladder 3 (Deepstone > Sunforge) polished. Left to right: Modern Block 1-5 (3x) |"
       " Modern wall in the game | Classic Block 1-5 (3x) | Classic wall in the game", font=FS, fill=(235, 215, 195))
d.text((GAP, 54), "Walls: yardtester's Inferno yard, Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4-3 (dev switch ?blocks=l3|l3a|l3b)."
       " Blocks 1-3 are today's, unchanged.", font=FS, fill=(190, 170, 150))


def labels(y0, h):
    for n in range(5):
        for base in (GAP, GAP + COLS[0] + COLS[1] + 2 * GAP):
            d.text((base + n * BW + BW // 2 - 6, y0 + h + 2), str(n + 1), font=FS, fill=(200, 180, 160))


y = 110
d.text((GAP, y + 4), "Overworld walls", font=FB, fill=(255, 236, 210))
d.text((GAP + d.textlength("Overworld walls", font=FB) + 24, y + 18), "the yardstick: crate, concrete, patterned stone, gold, black diamond",
       font=FH, fill=(230, 170, 90))
y0 = y + 66
S.alpha_composite(strip([half(Image.open(OW / f"top.3d{n}@2x.webp").convert("RGBA")) for n in range(1, 6)]), (GAP, y0))
OWF = ["top.1.png", "top.2.png", "top.3.png", "top.4.v2.png", "top.5.png"]
S.alpha_composite(strip([Image.open(OW / f).convert("RGBA") for f in OWF]), (GAP + COLS[0] + COLS[1] + 2 * GAP, y0))
labels(y0, BH)
for i, (key, folder, title, line) in enumerate(ROWS):
    y = 110 + OWH + i * ROWH
    d.line((GAP, y - 6, W - GAP, y - 6), fill=(90, 60, 50), width=2)
    d.text((GAP, y + 4), title, font=FB, fill=(255, 236, 210))
    tw = d.textlength(title, font=FB)
    d.text((GAP + tw + 24, y + 18), line, font=FH, fill=(230, 170, 90))
    y0 = y + 66; x = GAP
    pieces = [strip(ladder_pics(key, folder, False)), Image.open(SHOTS / f"{key}-modern.png").convert("RGBA").crop(CROP),
              strip(ladder_pics(key, folder, True)), Image.open(SHOTS / f"{key}-classic.png").convert("RGBA").crop(CROP)]
    for n, p in enumerate(pieces):
        S.alpha_composite(p, (x, y0 + (WALL[1] - p.height if n % 2 == 0 else 0)))
        x += COLS[n] + GAP
    labels(y0, WALL[1])
out = b.HERE / "sheets/desk-blocks-r4.png"
S.convert("RGB").save(out, optimize=True)
print(out, S.size)
