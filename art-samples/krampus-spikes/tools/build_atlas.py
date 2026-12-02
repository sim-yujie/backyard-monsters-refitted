"""Game atlases for the Krampus-spikes trial: one per option and look, from the picked takes' cut pieces.

Writes server/public/assets/fx/krampusspikes/<option>.<look>.webp and
web/src/game/attack/krampusSpikes/spikesAtlas.json ({option: {look: {size, cells: {name: [x, y, w, h]},
pivots: {name: [px, py]}}}}). Every piece of a sheet is shrunk by the same SCALE, so the cluster's and shatter's
frames keep the sizes they were painted at relative to each other.

  uv run --no-project --with numpy --with pillow python -I tools/build_atlas.py
"""
import json, os
from PIL import Image

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
WT = os.path.normpath(HERE + '../..') + '/'
OUT_IMG = WT + 'server/public/assets/fx/krampusspikes/'
OUT_JSON = WT + 'web/src/game/attack/krampusSpikes/spikesAtlas.json'
# the picked take per option and look (cut/<job>/)
PICKS = json.load(open(HERE + 'tools/picks.json'))
SCALE = 0.62
WIDTH = 1024
PAD = 3


def pack(pieces):
    """Shelf packing, tallest first: {name: (x, y)} and the sheet size."""
    order = sorted(pieces, key=lambda n: -pieces[n].height)
    x = y = shelf = 0
    at = {}
    for n in order:
        im = pieces[n]
        if x + im.width + PAD > WIDTH:
            x, y, shelf = 0, y + shelf + PAD, 0
        at[n] = (x, y)
        x += im.width + PAD
        shelf = max(shelf, im.height)
    return at, (WIDTH, y + shelf)


def main():
    os.makedirs(OUT_IMG, exist_ok=True)
    atlas = {}
    for option, looks in PICKS.items():
        atlas[option] = {}
        for look, job in looks.items():
            meta = json.load(open(HERE + f'cut/{job}/pieces.json'))
            pieces, pivots = {}, {}
            for name, m in meta.items():
                im = Image.open(HERE + f'cut/{job}/{name}.png').convert('RGBA')
                w, h = max(1, round(im.width * SCALE)), max(1, round(im.height * SCALE))
                pieces[name] = im.resize((w, h), Image.LANCZOS)
                pivots[name] = [round(m['pivot'][0] * w / im.width, 1), round(m['pivot'][1] * h / im.height, 1)]
            at, size = pack(pieces)
            sheet = Image.new('RGBA', size, (0, 0, 0, 0))
            for n, im in pieces.items():
                sheet.alpha_composite(im, at[n])
            path = OUT_IMG + f'{option}.{look}.webp'
            sheet.save(path, 'WEBP', quality=88, method=6, alpha_quality=95)
            atlas[option][look] = {
                'size': list(size),
                'cells': {n: [at[n][0], at[n][1], pieces[n].width, pieces[n].height] for n in sorted(pieces)},
                'pivots': {n: pivots[n] for n in sorted(pieces)},
            }
            print(option, look, job, size, os.path.getsize(path) // 1024, 'KB')
    json.dump(atlas, open(OUT_JSON, 'w'), indent=1)


if __name__ == '__main__':
    main()
