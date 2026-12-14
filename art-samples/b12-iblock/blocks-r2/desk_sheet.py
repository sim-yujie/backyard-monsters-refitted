"""desk_sheet.py: the ONE desk sheet: options A-E as rows (big labels), Block 3-4-5 at 3x in Modern and Classic, and
each option's real in-game wall (yardtester's Inferno yard, Blocks 1-2-3-4-4-5-5 then 5-5-4-4, zoomed in, cropped)
in both looks. Needs the shots from film.mjs in <worktree>/.shots/blocks-r2/game/. -> sheets/desk-blocks-r2.png"""
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, ".")
import blocks as b

SHOTS = b.ROOT / ".shots/blocks-r2/game"
BG = (40, 26, 22)
FB = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 44)
FS = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
FH = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
ROWS = [("A", "current (Rising Forge)", "sol: 5th of 7"), ("B", "Furnace Grille", "sol: 1st"),
        ("C", "Iron Bastion", "sol: 2nd"), ("D", "Hall Forge", "sol: 3rd"), ("E", "Ember Obsidian", "sol: 4th")]
CROP = (260, 200, 760, 580)  # the wall in the 1280x800 shot
BW, BH = 150, 190            # one block cell at 3x
WALL = (500, 380)
GAP = 30
COLS = [3 * BW, WALL[0], 3 * BW, WALL[0]]
W = GAP + sum(COLS) + GAP * 4
ROWH = 60 + max(BH, WALL[1]) + 30


def classic_pic(L, lv):
    if lv == 3:
        return Image.open(b.IW / "top.3.v2.png").convert("RGBA")
    if L == "A":
        return Image.open(b.IW / f"top.k{lv}.png").convert("RGBA")
    return Image.open(b.IW / f"options/top.k{L.lower()}{lv}.png").convert("RGBA")


def modern_pic(L, lv):
    if lv == 3:
        return Image.open(b.IW / "top.3d3@2x.webp").convert("RGBA").resize((41, 44), Image.LANCZOS)
    im = b.option_levels(L)[lv][0]
    return im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")


def blocks_strip(pics):
    s = Image.new("RGBA", (3 * BW, BH), BG + (255,))
    for n, p in enumerate(pics):
        p = p.resize((p.width * 3, p.height * 3), Image.LANCZOS)
        s.alpha_composite(p, (n * BW + (BW - p.width) // 2, BH - 14 - p.height))
    return s


S = Image.new("RGBA", (W, 110 + ROWH * len(ROWS)), BG + (255,))
d = ImageDraw.Draw(S)
d.text((GAP, 18), "Inferno Block 4-5: more options. Left to right: Modern Block 3-4-5 (3x) | Modern wall in the game |"
       " Classic Block 3-4-5 (3x) | Classic wall in the game", font=FS, fill=(235, 215, 195))
d.text((GAP, 54), "Walls: yardtester's Inferno yard, Blocks 1-2-3-4-4-5-5 turning into 5-5-4-4 (options B-E through the dev"
       " switch ?blocks=b..e)", font=FS, fill=(190, 170, 150))
for i, (L, name, rank) in enumerate(ROWS):
    y = 110 + i * ROWH
    d.line((GAP, y - 6, W - GAP, y - 6), fill=(90, 60, 50), width=2)
    d.text((GAP, y + 4), f"{L}  {name}", font=FB, fill=(255, 236, 210))
    tw = d.textlength(f"{L}  {name}", font=FB)
    d.text((GAP + tw + 24, y + 18), rank, font=FH, fill=(230, 170, 90))
    y0 = y + 62; x = GAP
    pieces = [blocks_strip([modern_pic(L, lv) for lv in (3, 4, 5)]),
              Image.open(SHOTS / f"{L.lower()}-modern.png").convert("RGBA").crop(CROP),
              blocks_strip([classic_pic(L, lv) for lv in (3, 4, 5)]),
              Image.open(SHOTS / f"{L.lower()}-classic.png").convert("RGBA").crop(CROP)]
    for n, p in enumerate(pieces):
        S.alpha_composite(p, (x, y0 + (WALL[1] - p.height if n % 2 == 0 else 0)))
        if i == 0:
            pass
        x += COLS[n] + GAP
    for n, lv in enumerate((3, 4, 5)):
        for base in (GAP, GAP + COLS[0] + COLS[1] + 2 * GAP):
            d.text((base + n * BW + BW // 2 - 6, y0 + WALL[1] - 4), str(lv), font=FS, fill=(200, 180, 160))
out = b.HERE / "sheets/desk-blocks-r2.png"
S.convert("RGB").save(out, optimize=True)
print(out, S.size)
