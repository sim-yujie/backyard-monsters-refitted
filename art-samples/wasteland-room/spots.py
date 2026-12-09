# Finds each yard's painted clearing near its guide point (the painting drifts a little from the guide):
# python3 spots.py <a|b|c> [bright]  -> spots-<n>.json {baseid: [x, y]} painting px, and a check picture. Pillow only.
import json, math, sys
from PIL import Image, ImageDraw, ImageFilter
n = sys.argv[1]
bright = float(sys.argv[2]) if len(sys.argv) > 2 else 200
C = {"a": (768, 530, 600, 375), "b": (768, 512, 450, 450), "c": (768, 520, 560, 440)}
cx, cy, rx, ry = C[n]
Y = json.load(open("yards.json"))
im = Image.open(f"jobs/{n}-bg/{n}-bg.png").convert("RGB")
g = im.convert("L").filter(ImageFilter.GaussianBlur(2)).load()
L = im.convert("L")
mean = L.filter(ImageFilter.BoxBlur(4)).load()
edges = L.filter(ImageFilter.FIND_EDGES).filter(ImageFilter.BoxBlur(3)).load()
px = im.load()
out = {}
for y in Y:
    gx, gy = cx + y["point"]["x"] * rx, cy + y["point"]["y"] * ry
    R = 70 if y["kind"] != "throne" else 40
    sx = sy = sw = 0.0
    for yy in range(max(0, int(gy - R)), min(im.height, int(gy + R))):
        for xx in range(max(0, int(gx - R)), min(im.width, int(gx + R))):
            r, gg, b = px[xx, yy]
            if g[xx, yy] > bright and max(r, gg, b) - min(r, gg, b) < 60 and edges[xx, yy] < 18:
                w = math.exp(-((xx - gx) ** 2 + (yy - gy) ** 2) / (2 * 40 ** 2))
                sx += xx * w; sy += yy * w; sw += w
    out[y["baseid"]] = [round(sx / sw), round(sy / sw)] if sw > 3 else [round(gx), round(gy)]
    if sw <= 3: print("miss", y["baseid"])
json.dump(out, open(f"spots-{n}.json", "w"))
d = ImageDraw.Draw(im)
for y in Y:
    gx, gy = cx + y["point"]["x"] * rx, cy + y["point"]["y"] * ry
    x, yy = out[y["baseid"]]
    d.line([gx, gy, x, yy], fill=(255, 255, 0), width=2)
    d.ellipse([gx - 4, gy - 4, gx + 4, gy + 4], fill=(255, 0, 0)); d.ellipse([x - 5, yy - 5, x + 5, yy + 5], fill=(0, 255, 0))
im.save(f"/tmp/claude-1000/s/149334206419/scratchpad/spots-{n}.png")
print("done", n)
