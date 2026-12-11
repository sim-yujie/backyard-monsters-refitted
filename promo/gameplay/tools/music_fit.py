"""music_fit.py file...  Score 45 s windows for the gameplay beat sheet (11 Dec):
0-5 hook (already playing, not quiet), hit at 5, 5-15 build, 15-25 features, hit near 25, 25-38 climax (loudest),
38-45 end card (lower). Prints the section levels (dB RMS) and onset strength at 5/25/38 for the best windows."""
import sys, numpy as np
sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/archive/free-music/tools")
from analyze_lib import load, frames_db, seg, onset, SR
def hit(O, ofps, t):
    return O[int((t - 0.12) * ofps):int((t + 0.15) * ofps)].max()
def score(L, fps, O, ofps, s):
    g = lambda a, b: seg(L, fps, s + a, s + b)
    h, b, f, c, e = g(0, 5), g(5, 15), g(15, 25), g(25, 38), g(38, 45)
    tot = g(0, 45)
    h5, h25, h38 = hit(O, ofps, s + 5), hit(O, ofps, s + 25), hit(O, ofps, s + 38)
    sc = 2.0 * (c - max(b, f)) + 0.6 * (f - b) + 0.25 * min(h5, 15) + 0.35 * min(h25, 15) + 0.15 * min(h38, 15)
    if h < tot - 6: sc -= (tot - 6 - h)        # hook must already be going
    if c < max(h, b, f): sc -= 4               # climax must be the loudest part
    return sc, (h, b, f, c, e, h5, h25, h38)
for p in sys.argv[1:]:
    m = load(p); dur = len(m) / SR
    fps = 4; L = frames_db(m, SR // fps); O, ofps = onset(m)
    res = []
    for s in np.arange(0, max(0.01, dur - 45 + 0.01), 0.05):
        sc, info = score(L, fps, O, ofps, s); res.append((sc, s, info))
    res.sort(key=lambda r: -r[0]); shown = []
    for sc, s, info in res:
        if any(abs(s - x) < 6 for x in shown): continue
        shown.append(s)
        print('%-40s dur %5.1f win %6.2f score %5.1f | hook %5.1f build %5.1f feat %5.1f CLIMAX %5.1f end %5.1f | hit5 %4.1f hit25 %4.1f hit38 %4.1f' % ((p.split('/')[-1][:40], dur, s, sc) + info))
        if len(shown) >= 2: break
