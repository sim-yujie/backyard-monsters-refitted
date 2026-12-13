"""final_sheet.py: one sheet of the real in-game shots (film.mjs, yardtester's Inferno yard in blocks_final_db): the test
wall (Blocks 1-2-3-4-4-5-5) healthy, damaged and destroyed in Modern and Classic, cropped and enlarged 2x; Upgrade walls'
"Raise to" levels and the build menu's Block tile in both looks; the art itself beside Block 3 at 4x."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

S = Path("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/.shots/blocks-final")
ART = Path("/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/inferno-yard-art/work-art/final/new.png")
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
F2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 40)
WALL = (270, 215, 710, 590)
def crop(name, box, z=2):
    im = Image.open(S / name).convert("RGB").crop(box)
    return im.resize((im.width * z, im.height * z), Image.LANCZOS)
tiles = []
for state in ("healthy", "damaged", "destroyed"):
    tiles.append([(f"{state} - {look}", crop(f"wall-{state}-{look}.png", WALL)) for look in ("modern", "classic")])
raise_row = [(f"Upgrade walls - {look}", crop(f"raise-h-{look}.png", (40, 185, 415, 320))) for look in ("modern", "classic")]
build_row = [(f"Build menu (Block tile, level 1) - {look}", crop(f"build-h-{look}.png", (140, 480, 266, 672))) for look in ("modern", "classic")]
art = Image.open(ART).convert("RGB")
pad, lab = 24, 40
colw = max(t.width for row in tiles for _, t in row)
W = pad + 2 * (colw + pad)
rows = tiles + [raise_row, build_row]
H = 90 + sum(max(t.height for _, t in r) + lab + pad for r in rows) + art.height + lab + pad
out = Image.new("RGB", (max(W, art.width + 2 * pad), H), (28, 30, 34))
d = ImageDraw.Draw(out)
d.text((pad, 24), "Inferno Blocks 4-5 (take A), in game: yardtester, Inferno yard", font=F2, fill="white")
y = 90
for r in rows:
    h = max(t.height for _, t in r)
    for i, (name, t) in enumerate(r):
        x = pad + i * (colw + pad)
        d.text((x, y), name, font=F, fill=(255, 210, 120)); out.paste(t, (x, y + lab))
    y += h + lab + pad
d.text((pad, y), "The pictures: Block 3 | Block 4 | Block 5, each healthy / damaged / destroyed (top Modern, bottom Classic), 2x-4x", font=F, fill=(255, 210, 120))
out.paste(art, (pad, y + lab))
out.save(S / "sheet-blocks-final.png", optimize=True)
print(out.size)
