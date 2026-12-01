"""Cut a breath-jet sheet (sol/<take>/sheet.png) into kit pieces under pieces/<take>/.

Light sheets (white on black): the top half holds three long horizontal jet-body bands, the bottom half three
512x512 cells (mouth flare, tip, impact). Each piece is saved as a white PNG whose alpha is the painting's
brightness with gamma 0.6 (as tools/labfx/build_sheet.py cuts take-B light pieces), cropped to its strokes.
The slag sheet (magenta) is keyed instead: row 1 Modern, row 2 Classic, three pieces each.
Run: uv run --no-project --with numpy --with pillow --with scipy python -I kit/cut.py <take> [<take> ...]"""
import sys, os, json
import numpy as np
from PIL import Image
from scipy import ndimage
BJ = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/'


def light(a):
    lum = a[..., :3].max(axis=2) / 255.0
    lum = np.where(lum < 0.05, 0, (lum - 0.05) / 0.95)
    return np.power(lum, 0.6)


def save_light(alpha, path):
    ys, xs = np.nonzero(alpha > 0.02)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    al = alpha[y0:y1, x0:x1]
    out = np.zeros(al.shape + (4,), np.uint8)
    out[..., :3] = 255
    out[..., 3] = np.clip(al * 255, 0, 255).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(path)
    return [int(x1 - x0), int(y1 - y0)]


def cut_light(take):
    a = np.asarray(Image.open(BJ + f'sol/{take}/sheet.png').convert('RGB')).astype(np.float32)
    H, W = a.shape[:2]
    alpha = light(a)
    out = BJ + f'pieces/{take}/'
    os.makedirs(out, exist_ok=True)
    info = {}
    # bands: split the top half at the emptiest rows between strokes
    top = alpha[:H // 2]
    rows = (top > 0.05).sum(axis=1)
    lab, n = ndimage.label(rows > 3)
    spans = sorted([(sl[0].stop - sl[0].start, sl[0]) for sl in ndimage.find_objects(lab)], reverse=True)[:3]
    spans = sorted([s for _, s in spans], key=lambda s: s.start)
    for name, s in zip('abc', spans):
        band = top[max(0, s.start - 4):s.stop + 4]
        info[f'body-{name}'] = save_light(band, out + f'body-{name}.png')
    for name, i in zip(('mouth', 'tip', 'impact'), range(3)):
        cellw = W // 3
        cell = alpha[H // 2:, i * cellw:(i + 1) * cellw]
        info[name] = save_light(cell, out + f'{name}.png')
    json.dump(info, open(out + 'sizes.json', 'w'))
    print(take, info)


def cut_solid(take):
    a = np.asarray(Image.open(BJ + f'sol/{take}/sheet.png').convert('RGB')).astype(np.float32)
    H, W = a.shape[:2]
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # magenta key: how far the pixel is from pure magenta, softened at the edge
    mag = np.minimum(r, b) - g
    alpha = np.clip(1 - (mag - 60) / 90, 0, 1)
    # take the magenta out of edge pixels
    rgb = a.copy()
    spill = np.clip(np.minimum(r, b) - g, 0, None) * (1 - alpha)
    rgb[..., 0] -= spill; rgb[..., 2] -= spill
    out = BJ + f'pieces/{take}/'
    os.makedirs(out, exist_ok=True)
    names = ('glob', 'shard', 'cinders')
    for row, look in enumerate(('modern', 'classic')):
        for col, nm in enumerate(names):
            cw, ch = W // 3, H // 2
            al = alpha[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw]
            px = rgb[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw]
            ys, xs = np.nonzero(al > 0.05)
            y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
            o = np.zeros((y1 - y0, x1 - x0, 4), np.uint8)
            o[..., :3] = np.clip(px[y0:y1, x0:x1], 0, 255)
            o[..., 3] = (al[y0:y1, x0:x1] * 255).astype(np.uint8)
            Image.fromarray(o, 'RGBA').save(out + f'{nm}-{look}.png')
    print(take, 'solid cut')


for take in sys.argv[1:]:
    (cut_solid if 'slag' in take else cut_light)(take)
