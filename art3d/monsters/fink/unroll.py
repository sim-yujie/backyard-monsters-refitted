"""Run once: unrolls the portrait's painted shell, hole to rim, into colour and height for one half (paint/shell.npz)."""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from scipy.interpolate import PchipInterpolator

here = Path(__file__).parent
UP = 3
img = Image.open(here.parent/"refs/C4/portrait.png").convert("RGB")
img = img.resize((img.width*UP, img.height*UP), Image.Resampling.LANCZOS)
a = nd.gaussian_filter(np.asarray(img, float)/255, (1.5, 1.5, 0))
# From the front round our right side to the back: the lip of the hole and the outer rim, in portrait pixels.
inner = np.array([(544, 486), (572, 468), (598, 452), (622, 442), (636, 422), (641, 404), (632, 384), (617, 371), (603, 365), (592, 362), (580, 360), (576, 356)], float)
outer = np.array([(550, 513), (590, 504), (636, 508), (686, 512), (734, 480), (770, 427), (806, 400), (808, 352), (762, 336), (726, 303), (650, 301), (580, 302)], float)
centre = np.array([605, 408])
q = (outer-centre)/(1, .5)
turn = np.unwrap(np.arctan2(q[:, 1], q[:, 0]))
turn = (turn[0]-turn)/(turn[0]-turn[-1])*np.pi
H, W = 420, 900
c, ang = np.mgrid[0:1:H*1j, 0:np.pi:W*1j]
i = PchipInterpolator(turn, inner)(ang[0])
o = PchipInterpolator(turn, outer)(ang[0])
p = i+(o-i)*c[..., None]
at = [p[..., 1]*UP, p[..., 0]*UP]
lin = lambda x: np.where(x < .04045, x/12.92, ((np.clip(x, 0, 1)+.055)/1.055)**2.4)
rgb = np.stack([nd.map_coordinates(lin(a[..., k]), at, order=1, mode="nearest") for k in range(3)], -1)
lum = rgb @ [.3, .59, .11]
low = nd.gaussian_filter(lum, (70, 90), mode="nearest")
band = np.log(lum+.02)
height = nd.gaussian_filter(band, 6, mode="nearest")-nd.gaussian_filter(band, (52, 64), mode="nearest")
height = np.tanh(height*.95)*.75+.25*np.tanh(1.5*(nd.gaussian_filter(band, 2.5, mode="nearest")-nd.gaussian_filter(band, 9, mode="nearest")))
rgb = rgb*(.95+.3*np.clip(height, -1, 1)[..., None])*[1.08, 1.12, .78]*np.minimum((lum.mean()/low)**.4, 2)[..., None]
(here/"paint").mkdir(exist_ok=True)
np.savez_compressed(here/"paint/shell.npz", rgb=(rgb*255*4).clip(0, 65535).astype("u2"), height=(height*127).astype("i1"))
s = (np.clip(rgb, 0, 1)**(1/2.2)*255).astype("u1")
g = np.repeat(((height*.5+.5)*255).astype("u1")[..., None], 3, 2)
(here/"work").mkdir(exist_ok=True)
Image.fromarray(np.vstack((s, g))).save(here/"work/unrolled.png")
