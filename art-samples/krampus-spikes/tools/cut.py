"""Cut a Krampus-spikes take (takes/<job>/sheet.png, 6 x 3 pieces painted on magenta) into pieces under cut/<job>/.

Every connected blob of paint goes to the grid cell its weight centre falls in (a painting rarely keeps the grid to
the pixel), so a piece made of separate bits (a crack, snow) stays whole. Writes <name>.png per cell, pieces.json
({name: {w, h, pivot: [x, y]}}) and preview.png (every piece on grey, pivot marked).

  uv run --no-project --with numpy --with pillow --with scipy python -I tools/cut.py <job> [<job> ...]

The option is the job's second word (m-a-1 -> a); options a and b are GROUND designs (upright spikes and cluster,
pivot at the bottom middle), c and d MID-AIR (spikes point right, pivot at the base on the left; the cluster's at its
middle).
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
sys.path.insert(0, os.path.normpath(HERE + '../ice-shard/kit'))
from key import key_sheet  # noqa: E402

NAMES = [['charge1', 'charge2', 'spike1', 'spike2', 'spike3', 'spike4'],
         ['cluster1', 'cluster2', 'cluster3', 'shatter1', 'shatter2', 'shatter3'],
         ['crack1', 'crack2', 'flash', 'mist', 'sparkle', 'chips']]
GROUND = {'a', 'b'}


def pivot(al, name, ground):
    """The pivot in piece px: where the piece meets the ground / the line / its middle."""
    h, w = al.shape
    ys, xs = np.nonzero(al > 0.25)
    if len(xs) == 0:
        return [w / 2, h / 2]
    if ground and (name.startswith('spike') or name.startswith('cluster') or name.startswith('shatter')):
        bottom = ys.max()
        band = ys >= bottom - max(4, (bottom - ys.min()) * 0.12)
        return [float(xs[band].mean()), float(bottom)]
    if not ground and name.startswith('spike'):
        left = xs.min()
        band = xs <= left + max(4, (xs.max() - left) * 0.15)
        return [float(left + 2), float(ys[band].mean())]
    # weight centre for the round pieces
    wy, wx = ndimage.center_of_mass(al)
    if name.startswith('cluster') or name.startswith('shatter') or name in ('flash', 'charge1', 'charge2'):
        return [float((xs.min() + xs.max()) / 2 * 0.5 + wx * 0.5), float((ys.min() + ys.max()) / 2 * 0.5 + wy * 0.5)]
    return [float(wx), float(wy)]


def cut(job):
    option = job.split('-')[1]
    ground = option in GROUND
    rgba, _ = key_sheet(HERE + f'takes/{job}/sheet.png')
    H, W = rgba.shape[:2]
    al = rgba[..., 3].astype(np.float32) / 255
    lab, n = ndimage.label(ndimage.binary_dilation(al > 0.05, iterations=2))
    weights = ndimage.sum(al, lab, range(1, n + 1))
    centres = ndimage.center_of_mass(al, lab, range(1, n + 1))
    cw, ch = W / 6, H / 3
    owner = np.zeros(n + 1, dtype=np.int32) - 1
    for i, (cy, cx) in enumerate(centres):
        if weights[i] < 6:  # specks
            continue
        owner[i + 1] = int(min(2, cy // ch)) * 6 + int(min(5, cx // cw))
    # Specks: a blob under 2% of its cell's biggest is dropped, except in the cells made of bits.
    bits = {'sparkle', 'chips', 'shatter2', 'shatter3', 'crack1', 'crack2', 'charge2'}
    for cell in range(18):
        ids = np.nonzero(owner == cell)[0]
        if len(ids) < 2:
            continue
        big = max(weights[i - 1] for i in ids)
        floor = 0.003 if NAMES[cell // 6][cell % 6] in bits else 0.02
        for i in ids:
            if weights[i - 1] < floor * big:
                owner[i] = -1
    # A mist painted over into the snow's cell (it happens): the snow cell's biggest blob is the mist.
    mist, snow = 2 * 6 + 3, 2 * 6 + 4
    if not (owner == mist).any():
        ids = np.nonzero(owner == snow)[0]
        if len(ids) > 1:
            owner[ids[int(np.argmax([weights[i - 1] for i in ids]))]] = mist
    out = HERE + f'cut/{job}/'
    os.makedirs(out, exist_ok=True)
    meta = {}
    tiles = []
    for cell in range(18):
        name = NAMES[cell // 6][cell % 6]
        mask = np.isin(lab, np.nonzero(owner == cell)[0])
        ys, xs = np.nonzero(mask & (al > 0.03))
        if len(xs) == 0:
            print(job, 'EMPTY', name)
            continue
        y0, y1, x0, x1 = max(0, ys.min() - 3), min(H, ys.max() + 4), max(0, xs.min() - 3), min(W, xs.max() + 4)
        p = rgba[y0:y1, x0:x1].copy()
        p[..., 3] = (p[..., 3] * mask[y0:y1, x0:x1]).astype(np.uint8)
        piece = Image.fromarray(p, 'RGBA')
        piece.save(out + name + '.png')
        pv = pivot(p[..., 3].astype(np.float32) / 255, name, ground)
        meta[name] = {'w': piece.width, 'h': piece.height, 'pivot': [round(pv[0], 1), round(pv[1], 1)], 'sheet': [int(x0), int(y0)]}
        tiles.append((name, piece, pv))
    json.dump(meta, open(out + 'pieces.json', 'w'), indent=1)
    # preview: the pieces on mid grey in the grid, pivots marked
    prev = Image.new('RGBA', (W // 2, H // 2), (96, 92, 80, 255))
    for name, piece, pv in tiles:
        r, c = next((ri, row.index(name)) for ri, row in enumerate(NAMES) if name in row)
        s = 0.5
        im = piece.resize((max(1, int(piece.width * s)), max(1, int(piece.height * s))), Image.LANCZOS)
        ox = int(c * cw * s + (cw * s - im.width) / 2)
        oy = int(r * ch * s + (ch * s - im.height) / 2)
        prev.alpha_composite(im, (max(0, ox), max(0, oy)))
        d = ImageDraw.Draw(prev)
        px, py = ox + pv[0] * s, oy + pv[1] * s
        d.ellipse((px - 3, py - 3, px + 3, py + 3), outline=(255, 40, 40, 255))
        d.text((c * cw * s + 4, r * ch * s + 2), name, fill=(255, 255, 255, 255))
    prev.convert('RGB').save(out + 'preview.png')
    print(job, len(meta), 'pieces')


if __name__ == '__main__':
    for j in sys.argv[1:]:
        cut(j)
