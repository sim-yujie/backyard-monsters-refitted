"""Cuts a 3-cell top row on flat green into out/<take>/items/<names>.full.png.
uv run --with numpy --with scipy --with pillow python -I tools/cut_green.py <sheet> <take> name1,name2,name3"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage
sheet, take, names = sys.argv[1], sys.argv[2], sys.argv[3].split(",")
rgb = np.asarray(Image.open(sheet).convert("RGB")).astype(np.float32)
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
m = g - np.maximum(r, b)
alpha = 1 - np.clip((m - 40) / 90, 0, 1)
out = rgb.copy()
edge = (alpha < 1) & (alpha > 0)
out[..., 1] = np.where(m > 10, np.maximum(r, b) + 6, g)  # despill green
rgba = np.dstack([out, alpha * 255]).clip(0, 255).astype(np.uint8)
h, w = alpha.shape
for i, n in enumerate(names):
    x0, x1 = i * w // 3, (i + 1) * w // 3
    a = alpha[: h // 2, x0:x1] > 0.05
    ys, xs = np.nonzero(a)
    crop = Image.fromarray(rgba[: h // 2, x0:x1]).crop((xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3))
    crop.save(f"out/{take}/items/{n}.full.png")
    print(n, crop.size)
