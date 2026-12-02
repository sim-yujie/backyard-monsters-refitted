"""Follow Korath's mouth through the 10 attack frames of every heading.

marks: {level: {look: {col: [x, y]}}} in world px from the ground anchor, read on attack frame 0.
For each heading, a patch around the frame-0 mark is matched in every other frame (sum of squared
differences on colour over grey plus alpha), searched around the previous frame's point.
Run: uv run --no-project --with numpy --with pillow python -I track.py <level> <look> <out-prefix>"""
import sys, json
sys.path.insert(0, '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors')
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from PIL import Image, ImageDraw
from sheets import SHEETS, cell
level, look, prefix = int(sys.argv[1]), sys.argv[2], sys.argv[3]
marks = json.load(open('/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors/marks.json'))[str(level)][look]
s = SHEETS[level]
R, S = 11, int(sys.argv[4]) if len(sys.argv) > 4 else 30  # patch half-size and search radius, world px


def arr(im):
    a = np.asarray(im).astype(np.float32) / 255
    rgb = a[..., :3] * a[..., 3:4] + 0.35 * (1 - a[..., 3:4])
    return np.concatenate([rgb, a[..., 3:4]], axis=2)


out = {}
for c in range(16):
    frames = []
    for f in range(10):
        im, k = cell(level, look, c, s['atk'][0] + f)
        if k > 1:  # track at world scale: fast enough for a wide search
            im = im.resize((round(im.width / k), round(im.height / k)), Image.LANCZOS); k = 1
        frames.append((arr(im), k))
    k = frames[0][1]
    mx, my = marks[str(c)]
    px, py = (mx + s['ax']) * k, (my + s['ay']) * k
    r, sr = int(R * k), int(S * k)
    pad = lambda a: np.pad(a, ((r + sr, r + sr), (r + sr, r + sr), (0, 0)), constant_values=0.35)
    A0 = pad(frames[0][0]); o = r + sr
    tpl = A0[int(py) + o - r:int(py) + o + r + 1, int(px) + o - r:int(px) + o + r + 1]
    pts = [(mx, my)]
    cx, cy = px, py
    def search(A, cx, cy):
        cx, cy = int(np.clip(cx, 0, A.shape[1] - 2 * o - 1)), int(np.clip(cy, 0, A.shape[0] - 2 * o - 1))
        win = A[cy + o - r - sr:cy + o + r + sr + 1, cx + o - r - sr:cx + o + r + sr + 1]
        v = sliding_window_view(win, tpl.shape, axis=(0, 1, 2))[:, :, 0]
        ssd = ((v - tpl) ** 2).sum(axis=(2, 3, 4))
        # favour small moves a little, so a flat patch does not wander
        yy, xx = np.mgrid[-sr:sr + 1, -sr:sr + 1]
        ssd = ssd + 0.002 * ssd.mean() * (xx ** 2 + yy ** 2) / (k * k)
        iy, ix = np.unravel_index(np.argmin(ssd), ssd.shape)
        return ssd[iy, ix], cx + ix - sr, cy + iy - sr
    for f in range(1, 10):
        A = pad(frames[f][0])
        best = min(search(A, cx, cy), search(A, px, py))  # from the last point, or back at rest
        cx, cy = best[1], best[2]
        pts.append((cx / k - s['ax'], cy / k - s['ay']))
    out[c] = [[round(x, 1), round(y, 1)] for x, y in pts]

json.dump(out, open(prefix + '.json', 'w'))
# check sheet: per heading a row of 10 frames, the tracked point as a cyan ring
Z = 1.5
tiles = []
for c in range(16):
    for f in range(10):
        im, k = cell(level, look, c, s['atk'][0] + f)
        t = im.resize((int(im.width * Z / k), int(im.height * Z / k)))
        bg = Image.new('RGBA', t.size, (70, 80, 50, 255)); bg.alpha_composite(t)
        d = ImageDraw.Draw(bg)
        X, Y = (out[c][f][0] + s['ax']) * Z, (out[c][f][1] + s['ay']) * Z
        d.ellipse((X - 5, Y - 5, X + 5, Y + 5), outline=(0, 255, 255, 255), width=2)
        d.text((3, 3), f'c{c} f{f}', fill=(255, 255, 255, 255))
        tiles.append(bg)
w, h = tiles[0].size
for part in range(4):
    sheet = Image.new('RGBA', (w * 10, h * 4))
    for i in range(40):
        sheet.paste(tiles[part * 40 + i], ((i % 10) * w, (i // 10) * h))
    sheet.save(f'{prefix}-p{part}.png')
print('done', w, h)
