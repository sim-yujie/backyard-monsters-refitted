"""Game atlases for Krampus's Ice Shards, the Glacier Volley (owner's pick, 1 Dec 2026), one per look.

Writes server/public/assets/fx/iceshard.<look>.webp and web/src/game/attack/iceShard/iceShardAtlas.json
({look: {size, cells: {name: [x, y, w, h]}, pivots: {name: [px, py]}}}).

  uv run --no-project --with numpy --with pillow python -I kit/build_atlas.py
"""
import json, os
import numpy as np
from PIL import Image

IS = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
WT = os.path.normpath(IS + '../..') + '/'
OUT_IMG = WT + 'server/public/assets/fx/'
OUT_JSON = WT + 'web/src/game/attack/iceShard/'
JOBS = {'modern': 'mb2-volley', 'classic': 'cb2-volley'}
PIECE = 160
HARPOON = 200
# pivot (share of width, share of height) or 'mid-left' / 'mid-right' (the paint's middle row at that end)
PIVOTS = {
    'puff-a': (0.5, 0.5), 'puff-b': (0.5, 0.5),
    'muzzle1': (0.3, 'mid'), 'muzzle2': (0.3, 'mid'), 'muzzle3': (0.3, 'mid'), 'chips': (0.5, 0.5),
    'shatter1': (0.5, 0.65), 'shatter2': (0.5, 0.65), 'shatter3': (0.5, 0.6), 'shatter4': (0.5, 0.6),
}


def mid_row(im, x0f, x1f):
    a = np.asarray(im.getchannel('A')).astype(np.float32)
    x0 = int(a.shape[1] * x0f)
    sl = a[:, x0:max(x0 + 1, int(a.shape[1] * x1f))]
    ys = np.arange(a.shape[0])[:, None]
    return float((sl * ys).sum() / max(1.0, sl.sum()))


def fit(im, h=None, side=None):
    k = (h / im.height) if h else (side / max(im.size))
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def pack(items, width=2048, gap=2):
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
    for look, job in JOBS.items():
        d = IS + f'pieces/{job}/'
        names = sorted(f[:-4] for f in os.listdir(d) if f.endswith('.png'))
        items, pivots = {}, {}
        for n in names:
            im = Image.open(d + n + '.png').convert('RGBA')
            if n.startswith('harpoon'):
                p = fit(im, side=HARPOON)
                items[n] = p
                pivots[n] = [p.width - 2, round(mid_row(p, 0.9, 1.0), 1)]
                continue
            p = fit(im, side=PIECE)
            items[n] = p
            px, py = PIVOTS[n]
            pivots[n] = [round(p.width * px, 1), round(mid_row(p, 0, 0.3) if py == 'mid' else p.height * py, 1)]
        place, size = pack(items)
        atlas = Image.new('RGBA', size, (0, 0, 0, 0))
        for n, (x, y, w, h) in place.items():
            atlas.paste(items[n], (x, y))
        path = OUT_IMG + f'iceshard.{look}.webp'
        atlas.save(path, 'WEBP', quality=88, method=6)
        data[look] = {'size': list(size), 'cells': {n: list(v) for n, v in sorted(place.items())},
                      'pivots': dict(sorted(pivots.items()))}
        print(look, job, size, os.path.getsize(path) // 1024, 'KB')
    json.dump(data, open(OUT_JSON + 'iceShardAtlas.json', 'w'), indent=1)


if __name__ == '__main__':
    build()
