"""cmp_still.py <out.png> <label=path[:k]>... : pictures side by side on Classic snow grey, each at 2 px a 1x px (a
render at k render px a 1x px is shrunk by k/2), then everything 2x. Also prints mean brightness / saturation."""
import sys

import numpy as np
from PIL import Image, ImageDraw


def load(spec):
    p, _, k = spec.partition(":")
    im = Image.open(p).convert("RGBA")
    bb = im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    im = im.crop(bb)
    k = float(k or 2)
    if k != 2:
        im = im.convert("RGBa").resize((round(im.width * 2 / k), round(im.height * 2 / k)), Image.LANCZOS).convert("RGBA")
    return im


def stats(im):
    a = np.asarray(im).astype(float) / 255
    m = a[..., 3] > 0.5
    rgb = a[..., :3][m]
    mx, mn = rgb.max(1), rgb.min(1)
    lum = (0.299 * rgb[:, 0] + 0.587 * rgb[:, 1] + 0.114 * rgb[:, 2])
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    return f"lum {lum.mean()*100:.0f}% p5 {np.percentile(lum,5)*100:.0f} p95 {np.percentile(lum,95)*100:.0f} sat {sat.mean()*100:.0f}% rgb {np.round(rgb.mean(0)*255).astype(int).tolist()}"


out = sys.argv[1]
items = [(s.split("=", 1)[0], load(s.split("=", 1)[1])) for s in sys.argv[2:]]
Z = 2
W = sum(i.width * Z + 16 for _, i in items) + 16
H = max(i.height * Z for _, i in items) + 40
o = Image.new("RGB", (W, H), (172, 176, 186))
d = ImageDraw.Draw(o)
x = 16
for lab, im in items:
    print(lab, im.size, stats(im))
    b = im.resize((im.width * Z, im.height * Z), Image.LANCZOS)
    o.paste(b, (x, H - 8 - b.height), b)
    d.text((x, 4), lab, fill=(0, 0, 0))
    x += b.width + 16
o.save(out)
