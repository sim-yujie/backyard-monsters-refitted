"""Cuts a 3x2 sheet on flat green (row 1 closed, row 2 open) into RGBA pictures: python cut.py m1 c2 ...
Green, not the skill's magenta: the Pokey spikes are purple. Needs numpy and scipy. Writes cut/<sheet>-<a|b|c>-<closed|open>.png
at the sheet's own size, all on one 512 canvas so closed and open keep their places."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = Path(__file__).parent
KEY = np.array([0, 255, 0], float)


def key(rgb):
    p = rgb.astype(float)
    k = p[..., 1] - np.maximum(p[..., 0], p[..., 2])          # greenness: 255 on the ground, <= 0 on red, gold, brown
    solid = nd.binary_erosion(k < 12, iterations=1)           # sure object, a pixel in from the edge
    lab, n = nd.label(k < 12)
    size = nd.sum(k < 12, lab, range(1, n + 1))
    solid &= np.isin(lab, 1 + np.flatnonzero(size > 150))
    near = nd.distance_transform_edt(~solid, return_distances=True, return_indices=True)
    dist, idx = near
    inner = p[idx[0], idx[1]]                                 # the nearest sure colour
    d = inner - KEY
    a = np.clip(((p - KEY) * d).sum(-1) / (d * d).sum(-1), 0, 1)
    a[solid] = 1
    a[dist > 4] = 0
    a = np.where(a < 0.04, 0, a)
    lab, n = nd.label(a < 0.95)                               # pinholes of green inside the art (an air hole, a bow's loop)
    for i, part in enumerate(nd.find_objects(lab), 1):
        spot = lab[part] == i
        if spot.sum() < 90 and spot.shape[0] < 40:
            a[part][spot] = 1
    out = np.where(solid[..., None], p, inner)                # edge pixels take the inside colour: no green rim
    return np.dstack([out, a * 255]).round().astype(np.uint8)


if __name__ == "__main__":
    (HERE / "cut").mkdir(exist_ok=True)
    for name in sys.argv[1:]:
        sheet = np.array(Image.open(HERE / name / "sheet.png").convert("RGB"))
        assert sheet.shape == (1024, 1536, 3), sheet.shape
        for r, state in enumerate(("closed", "open")):
            for c, design in enumerate("abc"):
                im = Image.fromarray(key(sheet[r * 512:r * 512 + 512, c * 512:c * 512 + 512]), "RGBA")
                im.save(HERE / "cut" / f"{name}-{design}-{state}.png")
                print(name, design, state, im.getchannel("A").point(lambda v: 255 * (v > 40)).getbbox())
