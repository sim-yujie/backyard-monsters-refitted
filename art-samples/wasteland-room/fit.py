# Fits painting = guide * k + o per axis from spots-<name>.json (least squares, one pass dropping the worst 20%).
# python3 fit.py <name> <painting.png> <wide|tall>  -> the painting's centre and radii for web/src/game/wasteland/mapRoom.ts
import json, sys
from PIL import Image, ImageDraw
n, path, guide = sys.argv[1], sys.argv[2], sys.argv[3]
C = {"wide": (768, 530, 600, 375), "tall": (512, 780, 452, 400)}  # = guide.py
cx, cy, rx, ry = C[guide]
Y = json.load(open("yards.json")); S = json.load(open(f"spots-{n}.json"))
pairs = [((cx + y["point"]["x"] * rx, cy + y["point"]["y"] * ry), S[y["baseid"]]) for y in Y if y["kind"] != "throne"]
def fit(vals):
    m = len(vals); sx = sum(a for a, b in vals); sy = sum(b for a, b in vals)
    sxx = sum(a * a for a, b in vals); sxy = sum(a * b for a, b in vals)
    k = (m * sxy - sx * sy) / (m * sxx - sx * sx); return k, (sy - k * sx) / m
for _ in range(2):
    kx, ox = fit([(g[0], p[0]) for g, p in pairs]); ky, oy = fit([(g[1], p[1]) for g, p in pairs])
    err = sorted(pairs, key=lambda q: abs(q[0][0] * kx + ox - q[1][0]) + abs(q[0][1] * ky + oy - q[1][1]))
    pairs = err[: int(len(err) * 0.8)]
print(json.dumps({"kx": round(kx, 4), "ox": round(ox, 1), "ky": round(ky, 4), "oy": round(oy, 1)}))
# In concept terms: centre and radius on the painting.
print("centre", round(cx * kx + ox, 1), round(cy * ky + oy, 1), "radius", round(rx * kx, 1), round(ry * ky, 1))
im = Image.open(path).convert("RGB"); d = ImageDraw.Draw(im)
for y in Y:
    x = (cx + y["point"]["x"] * rx) * kx + ox; yy = (cy + y["point"]["y"] * ry) * ky + oy
    d.ellipse([x - 6, yy - 6, x + 6, yy + 6], fill=(255, 0, 0))
im.save(f"check-fit-{n}.png")
