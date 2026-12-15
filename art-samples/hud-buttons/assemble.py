# One-base-plate style (lead, 15 Dec): every button = the SAME painted base plate + its painted icon + its painted word,
# all three pieces painted by Codex (sheet in <kit>/sheet.png, cut into <kit>/out). Only the icon and the word change.
#   python3 assemble.py d-oneplate/modern-t1 modern d-oneplate
# The three words share ONE scale (identical letter height); the plate is found by its colour.
import sys
from PIL import Image
kit, look, style = sys.argv[1:4]
base = Image.open(f"{kit}/out/base.full.png").convert("RGBA")
W, H = base.size
px = base.load()
def is_plate(c):
    r, g, b, al = c
    if al <= 200:
        return False
    return (r > 170 and g > 120 and b < 110) if look == "modern" else (r > 140 and g < 80 and b < 80)
plate = [[is_plate(px[x, y]) for x in range(W)] for y in range(H)]
rows = [sum(row) for row in plate]
# The plate is the widest band of plate colour: keep rows where it spans most of its widest row.
band = [y for y in range(H) if rows[y] > max(rows) * 0.6]
py0, py1 = min(band), max(band)
colsum = [sum(plate[y][x] for y in range(py0, py1 + 1)) for x in range(W)]
cols = [x for x in range(W) if colsum[x] > (py1 - py0) * 0.6]
px0, px1 = min(cols), max(cols)
print(f"plate x {px0}-{px1} y {py0}-{py1} in base {base.size}")
top = base.getbbox()[1]
words = {n: Image.open(f"{kit}/out/word-{n}.full.png").convert("RGBA") for n in ["map", "build", "more"]}
pw, ph = px1 - px0, py1 - py0
s = min(ph * 0.92 / max(w.height for w in words.values()), pw * 0.88 / max(w.width for w in words.values()))
face_h = py0 - top
for n in ["map", "build", "more"]:
    out = base.copy()
    icon = Image.open(f"{kit}/out/icon-{n}.full.png").convert("RGBA")
    k = min(base.width * 0.50 / icon.width, face_h * 0.72 / icon.height)
    icon = icon.resize((round(icon.width * k), round(icon.height * k)), Image.LANCZOS)
    cy = top + face_h * 0.56
    out.alpha_composite(icon, (round(base.width / 2 - icon.width / 2), round(cy - icon.height / 2)))
    w = words[n].resize((round(words[n].width * s), round(words[n].height * s)), Image.LANCZOS)
    out.alpha_composite(w, (round((px0 + px1) / 2 - w.width / 2), round((py0 + py1) / 2 - w.height / 2)))
    bb = out.getbbox(); out = out.crop(bb)
    out.save(f"{kit}/out/{n}.full.png")
    h = 160 if n == "build" else 120
    import os; os.makedirs(f"{style}/{look}", exist_ok=True)
    out.resize((round(out.width * h / out.height), h), Image.LANCZOS).save(f"{style}/{look}/{n}@2x.png")
print("ok", style, look)
