"""Refine the mouth anchor on the breath frames from the grin's yellow, calibrated per heading on frame 0.
  python -I grin.py <out.json> ; writes a copy of korathMouth.json with the beat frames moved, and prints the moves."""
import sys, json
sys.path.insert(0, '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors')
from sheets import cell, SHEETS
import numpy as np
SRC = '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/web/src/game/attack/breath/korathMouth.json'
M = json.load(open(SRC))
BEAT = {'modern': 6, 'classic': 9}
R = 14  # search half-window, world px

def grin(level, look, col, frame, guess):
    s = SHEETS[level]; cl, k = cell(level, look, col, 10 + frame)
    a = np.asarray(cl).astype(int)
    gx, gy = (s['ax'] + guess[0]) * k, (s['ay'] + guess[1]) * k
    x0, x1 = int(gx - R*k), int(gx + R*k); y0, y1 = int(gy - R*k), int(gy + R*k)
    x0, y0 = max(0, x0), max(0, y0)
    win = a[y0:y1, x0:x1]
    r, g, b, al = win[..., 0], win[..., 1], win[..., 2], win[..., 3]
    m = (r > 200) & (g > 185) & (b < 150) & (al > 200)
    n = int(m.sum())
    if n < 3 * k * k: return None, n
    ys, xs = np.nonzero(m)
    return ((xs.mean() + x0) / k - s['ax'], (ys.mean() + y0) / k - s['ay']), n

moves = []
for L in ('4', '5', '6'):
    for look in ('modern', 'classic'):
        f = BEAT[look]
        for c in range(16):
            e = M[L][look][str(c)]
            if e['hidden']: continue
            rest = e['frames'][0]; old = e['frames'][f]
            g0, n0 = grin(int(L), look, c, 0, rest)
            g1, n1 = grin(int(L), look, c, f, old)
            if g0 is None or g1 is None:
                moves.append((L, look, c, old, None, n0, n1)); continue
            new = [round(g1[0] + rest[0] - g0[0]), round(g1[1] + rest[1] - g0[1])]
            moves.append((L, look, c, old, new, n0, n1))
            e['frames'][f] = new
for mv in moves:
    L, look, c, old, new, n0, n1 = mv
    d = None if new is None else (new[0]-old[0], new[1]-old[1])
    print(f'L{L} {look:7} c{c:2} old {old} new {new} d {d} px {n0}/{n1}')
json.dump(M, open(sys.argv[1], 'w'), separators=(',', ':'))
