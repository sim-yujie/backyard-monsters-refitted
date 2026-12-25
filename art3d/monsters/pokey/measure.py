"""Eyes and spikes of today's painting beside ours, in pixels of the 4x sheet. `python pokey/measure.py [draft]` from art3d/monsters."""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
paint = Image.open("../../server/public/assets/monsters/pokey-anim@4x.png").convert("RGBA")
ours = Image.open("pokey/sheets/pokey-3d@4x.png").convert("RGBA")

def parts(cell):
    a = np.asarray(cell).astype(float); solid = a[..., 3] > 200
    h, s, v = np.moveaxis(np.asarray(cell.convert("RGB").convert("HSV")).astype(float), -1, 0); h = h*360/255
    solid = nd.binary_fill_holes(nd.binary_closing(solid & ((v > 60) | (s > 90)), iterations=1))
    blue = solid & (h > 190) & (h < 235) & (s > 70)
    # Whatever an opening of 22 px takes off the outline is spike.
    lab, n = nd.label(solid); body = lab == 1+np.argmax(nd.sum(solid, lab, range(1, n+1)))
    yy, xx = np.mgrid[-11:12, -11:12]; ball = nd.binary_opening(body, xx**2+yy**2 <= 121)
    far = nd.distance_transform_edt(~ball)*(body & ~ball)
    tips = [far[lab2 == k].max() for lab2, m in [nd.label(far > 1.5)] for k in range(1, m+1)]
    return blue.sum(), (body & ~ball).sum(), np.mean(sorted(tips)[-6:]) if tips else 0, np.ptp(np.nonzero(ball)[1])+1, len(tips)

for name, get in (("painting", lambda r, c: paint.crop((c*144, r*116, c*144+144, r*116+116))),
                  ("3D sheet", lambda r, c: ours.crop((c*144, r*116, c*144+144, r*116+116)))):
    for r, cols in ((0, (3, 6, 8, 10, 13)), (3, (3, 6, 8, 10, 13)), (0, (18, 22, 26))):
        t = np.array([parts(get(r, c)) for c in cols]).mean(0)
        print(f"{name:9} row {r} cols {cols[0]:2}-{cols[-1]:2}  eye px {t[0]:5.0f}  spike px {t[1]:5.0f}  six longest tips {t[2]:4.1f}  body wide {t[3]:4.1f}  tips {t[4]:.0f}")
