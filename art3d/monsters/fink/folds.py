"""Run once: broad winding folds for the shell's top, seen from above (paint/folds.npz). A labyrinth pattern is grown from the portrait's own
folds (`unroll.py`), so its lumps and valleys start where the painter put them and carry on, without a seam, over the half the portrait hides."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

here = Path(__file__).parent
N, HALF = 768, 13.0                                             # pixels, and battle units from the middle to the edge
WAVE = 1.8                                                     # from one ridge to the next, in battle units
rng = np.random.default_rng(4)
d = np.load(here/"paint/shell.npz")
chart = nd.gaussian_filter(d["height"]/127, (14, 18), mode="nearest")
y, x = np.mgrid[-HALF:HALF:N*1j, -HALF:HALF:N*1j]
# The shell's plan: a hole at the front, the rim an oval round the middle (see shell.py).
r = np.hypot((x+1.35)/9.3, y/9.5)
a = np.arctan2(y/9.5, (x+1.35)/9.3)
c = np.clip((r-.36)/.64, 0, 1)
h, w = chart.shape
seed = nd.map_coordinates(chart, [c*(h-1), np.abs(a)/np.pi*(w-1)], order=1)
seed *= np.where(a < 0, .35, 1)                                 # the hidden half finds its own way
soft = lambda s: (lambda n: n/n.std())(nd.gaussian_filter(rng.standard_normal((N, N)), s, mode="wrap"))
seed += .42*soft(12)
k = 2*np.pi*np.fft.fftfreq(N, 2*HALF/N)
k2 = k[None]**2+k[:, None]**2
k0 = (2*np.pi/WAVE)**2
linear = .32-(1-k2/k0)**2
u, dt = .5*seed, .35
for step in range(64):
    push = .1*seed*(step < 20)
    u = np.real(np.fft.ifft2(np.fft.fft2(u+dt*(push+.35*u**2-u**3))/(1-dt*linear)))
u = u/np.abs(u).max()+.13*soft(34)                              # some folds fat, some thin
at = np.indices((N, N))+np.stack([11*soft(30), 11*soft(30)])    # and none quite straight
u = nd.map_coordinates(u, at, order=1, mode="wrap")
u = nd.gaussian_filter(u, 2.2)
lo, hi = np.percentile(u, (9, 90))
u = np.clip((u-lo)/(hi-lo), 0, 1)
fold = nd.gaussian_filter(u, 1.2)
np.savez_compressed(here/"paint/folds.npz", fold=(fold*65535).astype("u2"), half=HALF)
Image.fromarray((fold*255).astype("u1")).save(here/"work/folds.png")
