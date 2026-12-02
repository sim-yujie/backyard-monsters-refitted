"""Game atlases for the Breath of Fire jet (the Cinder-Wedge, take a: owner's pick 1 Dec 2026), one per look.
Take b (Magma Furnace Torrent, jobs m7-torrent/c7-torrent) was dropped then; its pieces stay under pieces/.

Writes server/public/assets/fx/breath.<look>.webp and web/src/game/attack/breath/breathAtlas.json
({look: {size, cells: {name: [x, y, w, h]}, pivots: {name: [px, py]}}}), and the mouth table
web/src/game/attack/breath/korathMouth.json from anchors/anchors.json.

Cones are stored as 4 crops of their wide front (keep 30/45/65/100% of the length), each with its cut end faded,
so code picks the one that is squashed least for the span (a sub-texture cannot fade its own cut).

  uv run --no-project --with numpy --with pillow python -I kit/build_atlas.py
"""
import json, os
import numpy as np
from PIL import Image

BJ = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/'
WT = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/'
OUT_IMG = WT + 'server/public/assets/fx/'
OUT_JSON = WT + 'web/src/game/attack/breath/'
T = dict(jobs={'modern': 'm9-wedge', 'classic': 'c9-wedge'}, cones=['cone4-a', 'cone4-b', 'cone6-a', 'cone6-b'],
         mouth_crop=0.18, rest=['splash-a', 'smoke-a', 'smoke-b', 'embers'])
KEEPS = (0.3, 0.45, 0.65, 1.0)
CONE_H = 150
PIECE = 150


def fade_left(im, frac):
    a = np.asarray(im).copy()
    n = a.shape[1]
    f = max(2, int(n * frac))
    r = np.ones(n, np.float32)
    r[:f] = np.linspace(0, 1, f) ** 0.8
    a[..., 3] = (a[..., 3].astype(np.float32) * r[None, :]).astype(np.uint8)
    return Image.fromarray(a, 'RGBA')


def mid_row(im, x0f, x1f):
    a = np.asarray(im.getchannel('A')).astype(np.float32)
    sl = a[:, int(a.shape[1] * x0f):max(int(a.shape[1] * x0f) + 1, int(a.shape[1] * x1f))]
    ys = np.arange(a.shape[0])[:, None]
    return float((sl * ys).sum() / max(1.0, sl.sum()))


def fit(im, h=None, side=None):
    k = (h / im.height) if h else (side / max(im.size))
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def pack(items, width=2048, gap=2):
    """Shelf packing, tallest first. items: {name: image}; returns placements and the atlas size."""
    order = sorted(items, key=lambda n: -items[n].height)
    x = y = shelf = 0
    place = {}
    for n in order:
        w, h = items[n].size
        if x + w > width:
            x, y, shelf = 0, y + shelf + gap, 0
        place[n] = (x, y, w, h)
        x += w + gap
        shelf = max(shelf, h)
    return place, (width, y + shelf)


def build():
    os.makedirs(OUT_IMG, exist_ok=True)
    os.makedirs(OUT_JSON, exist_ok=True)
    data = {}
    for look, job in T['jobs'].items():
        src = lambda n: Image.open(BJ + f'pieces/{job}/{n}.png').convert('RGBA')  # noqa: E731
        items, pivots = {}, {}
        for cone in T['cones']:
            full = fit(src(cone), h=CONE_H)
            for keep in KEEPS:
                w = int(full.width * keep)
                c = full.crop((full.width - w, 0, full.width, full.height))
                c = fade_left(c, 0.18 if keep < 1 else 0.04)
                name = f'{cone}@{int(keep * 100)}'
                items[name] = c
                pivots[name] = [0, round(mid_row(c, 0, 0.15), 1)]
        m = src('mouth')
        if T['mouth_crop']:
            m = m.crop((int(m.width * T['mouth_crop']), 0, m.width, m.height))
        m = fade_left(fit(m, side=PIECE), 0.15)
        items['mouth'] = m
        pivots['mouth'] = [round(m.width * 0.05, 1), round(mid_row(m, 0, 0.3), 1)]
        for n in T['rest']:
            p = fit(src(n), side=PIECE)
            items[n] = p
            pivots[n] = [round(p.width * (0.42 if n.startswith('splash') else 0.5), 1), round(p.height / 2, 1)]
        place, size = pack(items)
        atlas = Image.new('RGBA', size, (0, 0, 0, 0))
        for n, (x, y, w, h) in place.items():
            atlas.paste(items[n], (x, y))
        atlas.save(OUT_IMG + f'breath.{look}.webp', 'WEBP', quality=88, method=6)
        data[look] = {'size': list(size), 'cells': {n: list(v) for n, v in sorted(place.items())},
                      'pivots': dict(sorted(pivots.items()))}
        print(look, size, os.path.getsize(OUT_IMG + f'breath.{look}.webp') // 1024, 'KB')
    json.dump(data, open(OUT_JSON + 'breathAtlas.json', 'w'), indent=1)

    a = json.load(open(BJ + 'anchors/anchors.json'))
    mouth = {L: {look: {c: {'hidden': v['hidden'], 'frames': v['frames']} for c, v in cols.items()}
                 for look, cols in looks.items()} for L, looks in a.items()}
    json.dump(mouth, open(OUT_JSON + 'korathMouth.json', 'w'), separators=(',', ':'))


if __name__ == '__main__':
    build()
