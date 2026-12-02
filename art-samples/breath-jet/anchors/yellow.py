"""Candidate mouth points: the biggest bright-yellow blob in the upper body, per heading and attack frame.
Run: uv run --no-project --with numpy --with pillow --with scipy python -I yellow.py <level> <look> <out.png>"""
import sys, json
sys.path.insert(0, '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors')
import numpy as np
from scipy import ndimage
from PIL import Image, ImageDraw
from sheets import SHEETS, cell, HEADING
level, look, out = int(sys.argv[1]), sys.argv[2], sys.argv[3]
s = SHEETS[level]
res = {}
Z = 2
tiles = []
for c in range(16):
    row_tiles = []
    for f in range(10):
        im, k = cell(level, look, c, s['atk'][0] + f)
        a = np.asarray(im).astype(int)
        R, G, B, A = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
        m = (R > 215) & (G > 170) & (B < 110) & (A > 200)
        lab, n = ndimage.label(m)
        best = None
        if n:
            sizes = ndimage.sum(m, lab, range(1, n + 1))
            i = int(np.argmax(sizes)) + 1
            ys, xs = np.nonzero(lab == i)
            best = (float(xs.mean()) / k - s['ax'], float(ys.mean()) / k - s['ay'], int(sizes[i - 1]))
        res[f'{c},{f}'] = best
        t = im.resize((int(im.width * Z / k), int(im.height * Z / k)))
        bg = Image.new('RGBA', t.size, (70, 80, 50, 255)); bg.alpha_composite(t)
        d = ImageDraw.Draw(bg)
        if best:
            X, Y = (best[0] + s['ax']) * Z, (best[1] + s['ay']) * Z
            d.ellipse((X - 4, Y - 4, X + 4, Y + 4), outline=(0, 255, 255, 255), width=2)
        d.text((3, 3), f'c{c}f{f}', fill=(255, 255, 255, 255))
        row_tiles.append(bg)
    tiles.append(row_tiles)
w, h = tiles[0][0].size
sheet = Image.new('RGBA', (w * 10, h * 16))
for c in range(16):
    for f in range(10):
        sheet.paste(tiles[c][f], (f * w, c * h))
sheet.save(out)
json.dump(res, open(out.replace('.png', '.json'), 'w'), indent=0)
