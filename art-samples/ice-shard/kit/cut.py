"""Cut an Ice Shards sheet (sol/<job>/sheet.png, painted on magenta) into pieces under pieces/<job>/.

Each row of the sheet is split at the empty columns between its pieces; the names come from the take's layout.
  uv run --no-project --with numpy --with pillow --with scipy python -I kit/cut.py <job> [<job> ...]
"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import key_sheet, cut_box  # noqa: E402

IS = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
# take: rows of (y0, y1, names left to right, keep specks)
LAYOUT = {
    'a': [(0, 320, ['cone1', 'cone2'], False), (320, 640, ['cone3', 'cone4'], False),
          (640, 1024, ['muzzle', 'crescent', 'puff-a', 'puff-b', 'splinters'], True)],
    'b': [(0, 330, ['harpoon1', 'harpoon2', 'harpoon3'], False),
          (330, 650, ['muzzle1', 'muzzle2', 'muzzle3', 'puff-a', 'puff-b'], True),
          (650, 1024, ['shatter1', 'shatter2', 'shatter3', 'shatter4', 'chips'], True)],
}


def splits(alpha, y0, y1, n):
    """n column ranges in rows y0..y1, cut at the widest empty gaps."""
    col = (alpha[y0:y1] > 0.08).sum(axis=0) > 0
    col = ndimage.binary_closing(col, iterations=3)
    lab, k = ndimage.label(col)
    runs = [(s[0].start, s[0].stop) for s in ndimage.find_objects(lab)]
    while len(runs) > n:  # merge across the narrowest gap
        gaps = [runs[i + 1][0] - runs[i][1] for i in range(len(runs) - 1)]
        i = int(np.argmin(gaps))
        runs[i:i + 2] = [(runs[i][0], runs[i + 1][1])]
    return runs


def cut(job):
    take = 'a' if '-lance' in job else 'b'
    rgba, K = key_sheet(IS + f'sol/{job}/sheet.png')
    alpha = rgba[..., 3].astype(np.float32) / 255
    out = IS + f'pieces/{job}/'
    os.makedirs(out, exist_ok=True)
    for y0, y1, names, specks in LAYOUT[take]:
        runs = splits(alpha, y0, y1, len(names))
        if len(runs) != len(names):
            raise SystemExit(f'{job}: row {y0}-{y1} has {len(runs)} pieces, wanted {len(names)}: {runs}')
        for (x0, x1), name in zip(runs, names):
            im = cut_box(rgba, (max(0, x0 - 2), y0, min(rgba.shape[1], x1 + 2), y1), keep_specks=specks)
            im.save(out + name + '.png')
            print(job, name, im.size)


if __name__ == '__main__':
    for job in sys.argv[1:]:
        cut(job)
