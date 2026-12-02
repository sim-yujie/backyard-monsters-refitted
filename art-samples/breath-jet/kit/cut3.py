"""Cut the colour-baked breath sheets (magenta ground, one per look) into pieces/<job>/<name>.png.

Pieces are found by the magenta gaps between them: rows of paint first, then the pieces along each row, read
left to right, top to bottom, and named by the take's LAYOUT.

  uv run --no-project --with numpy --with pillow --with scipy python -I kit/cut3.py <job> [<job> ...]
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import key_sheet, cut_box, bands, cols  # noqa: E402

BJ = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/'

# names in reading order, row by row
LAYOUT = {
    'torrent': [['cone-a'], ['cone-b'], ['mouth', 'splash-a', 'splash-b', 'embers'], ['billow-a', 'billow-b', 'smoke-a', 'smoke-b']],
    'belch': [['mouth', 'core-a', 'core-b', 'embers'], ['billow-a', 'billow-b', 'splash-a', 'splash-b'],
              ['smoke-a', 'smoke-b', 'tongue-a', 'tongue-b']],
    'wedge': [['cone4-a', 'cone4-b'], ['cone6-a', 'cone6-b'], ['mouth', 'splash-a', 'smoke-a', 'smoke-b', 'embers']],
}


def kind(job):
    j = job.split('-', 1)[1]
    return 'torrent' if 'torrent' in j else j.split('-')[0]


def cut(job):
    rgba, K = key_sheet(BJ + f'sol/{job}/sheet.png')
    H, W = rgba.shape[:2]
    lay = LAYOUT[kind(job)]
    rows = bands(rgba, 0, H, min_rows=30)
    out = BJ + f'pieces/{job}/'
    os.makedirs(out, exist_ok=True)
    info = {'rows_found': len(rows)}
    if len(rows) != len(lay):
        print(job, 'rows found', rows, 'expected', len(lay))
    for (y0, y1), names in zip(rows, lay):
        cs = cols(rgba, 0, W, y0, y1, min_cols=25)
        if len(cs) != len(names):
            # pieces that touch across a gap: fall back to equal slices
            print(job, 'row', (y0, y1), 'pieces found', len(cs), 'expected', len(names), '- equal slices')
            step = W / len(names)
            cs = [(int(i * step), int((i + 1) * step)) for i in range(len(names))]
        for (x0, x1), name in zip(cs, names):
            im = cut_box(rgba, (x0, y0, x1, y1), keep_specks=name.startswith('embers'))
            if im is not None:
                im.save(out + name + '.png')
                info[name] = im.size
    json.dump(info, open(out + 'sizes.json', 'w'))
    print(job, info)


if __name__ == '__main__':
    for j in sys.argv[1:]:
        cut(j)
