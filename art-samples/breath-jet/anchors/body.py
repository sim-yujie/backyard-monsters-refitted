"""Body shift per attack frame: centroid of the solid body (alpha > 200, the ground shadow left out) relative to frame 0,
in world px. Prints JSON {level: {look: {col: [[dx, dy] x 10]}}}."""
import sys, json
sys.path.insert(0, '/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors')
import numpy as np
from PIL import Image
from sheets import SHEETS, cell
out = {}
for level in (4, 5, 6):
    s = SHEETS[level]
    for look in ('classic', 'modern'):
        for c in range(16):
            cs = []
            for f in range(10):
                im, k = cell(level, look, c, s['atk'][0] + f)
                a = np.asarray(im)[..., 3] > 200
                ys, xs = np.nonzero(a)
                # upper body only: the top 70% of the solid mask, so the feet and the lower arm do not pull it
                top, bot = ys.min(), ys.max()
                keep = ys < top + 0.7 * (bot - top)
                cs.append([float(xs[keep].mean()) / k - s['ax'], float(ys[keep].mean()) / k - s['ay'], float(top) / k - s['ay']])
            out.setdefault(str(level), {}).setdefault(look, {})[str(c)] = [[round(v, 1) for v in p] for p in cs]
json.dump(out, open('/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/anchors/body.json', 'w'))
