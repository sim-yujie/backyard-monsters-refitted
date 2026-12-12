"""Contact sheet of a take's cut sprites: solid ones on real grass and on dark, light ones added on dark.
python3 tools/contact.py <take> <out.png> [zoom]"""
import sys, os
from PIL import Image, ImageChops
sys.path.insert(0, os.path.dirname(__file__))
take, out = sys.argv[1], sys.argv[2]
z = float(sys.argv[3]) if len(sys.argv) > 3 else 1.5
d = f"out/{take}/items"
names = sorted(n[:-4] for n in os.listdir(d) if n.endswith(".png") and ".full" not in n)
import glob
g0 = Image.open(sorted(glob.glob("../../server/public/assets/yardbg/grass/*.png"))[0]).convert("RGB")
grass = Image.new("RGB", (400, 400)); [grass.paste(g0, (x, y)) for x in range(0, 400, g0.width) for y in range(0, 400, g0.height)]
solid = [n for n in names if not n.startswith(("glow", "pool", "firefly", "rain", "splash", "ripple", "snow", "gust", "glints", "cloud"))]
light = [n for n in names if n not in solid]
cell = 170
cols = 8
rows_s = -(-len(solid) // cols)
rows_l = -(-len(light) // cols)
W, H = cols * cell, (rows_s * 2 + rows_l) * cell
sheet = Image.new("RGB", (W, H), (20, 24, 40))
def tile_bg(kind):
    if kind == "grass":
        return grass.crop((0, 0, cell, cell))
    return Image.new("RGB", (cell, cell), (22, 28, 48))
def place(i, n, row0, kind):
    im = Image.open(f"{d}/{n}.png").convert("RGBA")
    zz = min(z, (cell - 10) / im.width, (cell - 10) / im.height)
    im = im.resize((max(1, round(im.width * zz)), max(1, round(im.height * zz))), Image.LANCZOS)
    bg = tile_bg(kind).convert("RGBA")
    x, y = (cell - im.width) // 2, (cell - im.height) // 2
    if kind == "add":
        layer = Image.new("RGB", (cell, cell), (0, 0, 0))
        rgb = Image.composite(im.convert("RGB"), Image.new("RGB", im.size), im.getchannel("A"))
        layer.paste(rgb, (x, y))
        bg = ImageChops.add(bg.convert("RGB"), layer).convert("RGBA")
    else:
        bg.alpha_composite(im, (x, y))
    sheet.paste(bg.convert("RGB"), ((i % cols) * cell, (row0 + i // cols) * cell))
for i, n in enumerate(solid): place(i, n, 0, "grass")
for i, n in enumerate(solid): place(i, n, rows_s, "dark")
for i, n in enumerate(light): place(i, n, rows_s * 2, "add")
sheet.save(out)
print(out, sheet.size)
