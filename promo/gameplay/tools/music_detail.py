"""music_detail.py file start  -> 1 s levels over a 45 s window and the strongest onsets (beats) in it."""
import sys, numpy as np
sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/archive/free-music/tools")
from analyze_lib import load, frames_db, seg, onset, SR
p, s = sys.argv[1], float(sys.argv[2])
m = load(p); fps = 4; L = frames_db(m, SR // fps); O, ofps = onset(m)
print(p.split('/')[-1], 'from', s)
print(' 1s levels:', ' '.join('%d' % round(seg(L, fps, s + t, s + t + 1)) for t in range(45)))
w = O[int(s * ofps):int((s + 45) * ofps)]
idx = [i for i in np.argsort(-w) if True][:400]; picked = []
for i in idx:
    if all(abs(i - j) > 0.4 * ofps for j in picked): picked.append(i)
    if len(picked) >= 22: break
print(' top onsets:', ' '.join('%.2f(%.0f)' % (i / ofps, w[i]) for i in sorted(picked)))
# tempo estimate from onset autocorrelation
ac = np.correlate(w - w.mean(), w - w.mean(), 'full')[len(w) - 1:]
lo, hi = int(0.33 * ofps), int(1.0 * ofps); lag = lo + np.argmax(ac[lo:hi])
print(' beat period %.3f s (%.1f bpm)' % (lag / ofps, 60 * ofps / lag))
