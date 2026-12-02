"""Side headings: the mouth at the front of the head (the silhouette's extreme along the facing, in a band around
the current mark's height), 3 px in. Writes a new table; prints moves.
  python -I front.py <in.json> <out.json> <frames per look, e.g. modern=0,6 classic=0,9> <levels e.g. 4,5,6>"""
import sys, json, math
sys.path.insert(0, '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors')
from sheets import cell, SHEETS, HEADING
import numpy as np
src, dst = sys.argv[1], sys.argv[2]
FR = {kv.split('=')[0]: [int(f) for f in kv.split('=')[1].split(',')] for kv in sys.argv[3].split(';')}
LEVELS = sys.argv[4].split(',')
SIDE = [4, 5, 6, 13, 14, 15]
BAND, IN = 9, 3
M = json.load(open(src))
for L in LEVELS:
    s = SHEETS[int(L)]
    for look, frames in FR.items():
        for c in SIDE:
            e = M[L][look][str(c)]
            if e['hidden']: continue
            sign = 1 if math.cos(math.radians(HEADING[c])) > 0 else -1
            for f in frames:
                cl, k = cell(int(L), look, c, 10 + f)
                a = np.asarray(cl)[..., 3] > 128
                mx, my = e['frames'][f]
                cy = (s['ay'] + my) * k
                y0, y1 = int(cy - BAND * k), int(cy + BAND * k)
                band = a[max(0, y0):y1]
                ys, xs = np.nonzero(band)
                if len(xs) == 0: continue
                ex = xs.max() if sign > 0 else xs.min()
                near = np.abs(xs - ex) <= 2 * k
                fy = ys[near].mean() + max(0, y0)
                nx = (ex - sign * IN * k) / k - s['ax']
                ny = fy / k - s['ay']
                new = [round(nx), round(ny)]
                print(f'L{L} {look:7} c{c:2} f{f} old {[mx, my]} new {new} d {new[0]-mx},{new[1]-my}')
                e['frames'][f] = new
json.dump(M, open(dst, 'w'), separators=(',', ':'))
