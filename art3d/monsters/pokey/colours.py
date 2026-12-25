"""The colour of the spikes: today's painting beside our sheet, in pixels of the 4x sheet. `python pokey/colours.py` from art3d/monsters.
Spike = violet pixels of the body and rim, by hue; the pink hide, blue eyes and ivory teeth fall outside it."""
import sys
import colorsys
import numpy as np
from PIL import Image

CELLS = [(r, c) for r in (0, 2, 5, 9) for c in range(0, 30, 3)]


def spikes(cell):
    a = np.asarray(cell).astype(float)
    h, s, v = np.moveaxis(np.asarray(cell.convert("RGB").convert("HSV")).astype(float), -1, 0)
    h = h*360/255
    # Up to 328: ours leans further to pink than the painting. Skip the darkest outline pixels.
    return a[(a[..., 3] > 200) & (h > 255) & (h < 328) & (s > 45) & (v > 55)][:, :3]


def show(name, get):
    px = np.concatenate([spikes(get(r, c)) for r, c in CELLS])
    lum = px @ [.299, .587, .114]
    out = [f"{name:10} {len(px)/len(CELLS):5.0f} px"]
    for label, low, high in (("dark", 0, 30), ("middle", 30, 70), ("lit", 70, 100)):
        m = px[(lum >= np.percentile(lum, low)) & (lum <= np.percentile(lum, high))].mean(0)
        h, s, v = colorsys.rgb_to_hsv(*(m/255))
        out.append("%s #%02x%02x%02x h%3.0f s%3.0f v%3.0f" % (label, *m.round().astype(int), h*360, s*100, v*100))
    print("  ".join(out))


def sheet(path):
    im = Image.open(path).convert("RGBA")
    return lambda r, c: im.crop((c*144, r*116, c*144+144, r*116+116))


if __name__ == "__main__":
    show("painting", sheet("../../server/public/assets/monsters/pokey-anim@4x.png"))
    show("3D sheet", sheet(sys.argv[1] if len(sys.argv) > 1 else "pokey/sheets/pokey-3d@4x.png"))
