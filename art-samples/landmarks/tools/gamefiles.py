"""gamefiles.py NAME [NAME ...] : a landmark's game files from its K=8 Blender render (landmark3d.py styled 70 8).

Writes into art-samples/landmarks/game/<name>/:
  <name>.modern@2x.webp, @1.5x, @1x   the model alone, cropped, at 2 / 1.5 / 1 px per game px (as the Wonders' files)
  <name>.modern-shadow.jpg            its rendered ground shadow on white at 1x (the game multiplies shadow JPEGs);
                                      also the Classic look's shadow (as the Wonders: the cast shadow of the same 3D)
gamefiles.py --shadow NAME ...        only the shadow and its offsets
  offsets.json                        the art-row offsets: picture and shadow top-left from the building's origin
                                      (the footprint's top corner), in game px
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DARK = 0.75          # darkest shadow ~64/255, as the Wonders' Modern shadows (Taj Mahal min 65)


def crop_box(alpha, k, thr=4):
    ys, xs = np.nonzero(alpha > thr)
    x0, y0 = (xs.min() // k) * k, (ys.min() // k) * k
    x1, y1 = -(-(xs.max() + 1) // k) * k, -(-(ys.max() + 1) // k) * k
    if ((x1 - x0) // k) % 2:          # even 1x width keeps the @2x / @1x pair exact
        x1 += k
    return x0, y0, x1, y1


def make(name):
    r = ROOT / "render" / name
    fr = json.loads((r / "frame-styled.json").read_text())
    k = fr["k"]
    fx, fy = fr["frame_from_origin"][:2]
    out = ROOT / "game" / name
    out.mkdir(parents=True, exist_ok=True)
    alone = Image.open(r / "alone.png").convert("RGBA")
    a = np.asarray(alone)[:, :, 3]
    x0, y0, x1, y1 = crop_box(a, k)
    ox = -fx * k                                    # the origin's column: crop symmetric about it (centred art)
    half = max(ox - x0, x1 - ox)
    half = -(-half // (2 * k)) * 2 * k if (half // k) % 2 else -(-half // k) * k
    x0, x1 = int(ox - half), int(ox + half)
    pic = alone.crop((x0, y0, x1, y1))
    w1, h1 = (x1 - x0) // k, (y1 - y0) // k
    for tag, f in (("2x", 2), ("1.5x", 1.5), ("1x", 1)):
        pic.resize((round(w1 * f), round(h1 * f)), Image.LANCZOS).save(out / f"{name}.modern@{tag}.webp",
                                                                       lossless=False, quality=92)
    offs = dict(top=[int(fx + x0 // k), int(fy + y0 // k)], top_size_1x=[int(w1), int(h1)])
    offs.update(shadow(name))
    (out / "offsets.json").write_text(json.dumps(offs, indent=1))
    print(name, offs)


def shadow(name):
    """<name>.modern-shadow.jpg from the wide shadow render (MODE shadow) when there is one: the styled frame cut
    tall landmarks' shadows off in a straight line on the right (desk landmarks-r2, 13 Dec 2026)."""
    r = ROOT / "render" / name
    wide = (r / "shadow-wide.png").exists()
    fr = json.loads((r / ("frame-shadow.json" if wide else "frame-styled.json")).read_text())
    k = fr["k"]
    fx, fy = fr["frame_from_origin"][:2]
    sh = np.asarray(Image.open(r / ("shadow-wide.png" if wide else "shadow.png")).convert("RGBA"))[:, :, 3]
    sh = sh.astype(float) / 255
    sh = ((sh - 0.08) / 0.92).clip(0, 1)            # drop the shadow catcher's faint sky occlusion
    sh[:k, -4 * k:] = 0                             # a stray dark pixel in the frame's top right corner (Cycles)
    sx0, sy0, sx1, sy1 = crop_box((sh * 255).astype(np.uint8), k, thr=8)
    assert sx1 < sh.shape[1] - k and sy1 < sh.shape[0] - k, f"{name}: the shadow still reaches the frame's edge"
    sh = sh[sy0:sy1, sx0:sx1]
    img = Image.fromarray((255 * (1 - DARK * sh)).clip(0, 255).astype(np.uint8))
    img = img.resize(((sx1 - sx0) // k, (sy1 - sy0) // k), Image.LANCZOS).convert("RGB")
    out = ROOT / "game" / name
    img.save(out / f"{name}.modern-shadow.jpg", quality=90)
    return dict(shadow=[int(fx + sx0 // k), int(fy + sy0 // k)], shadow_size=list(img.size))


if __name__ == "__main__":
    if sys.argv[1] == "--shadow":       # only the shadow (the pictures stay as they are)
        for n in sys.argv[2:]:
            f = ROOT / "game" / n / "offsets.json"
            offs = json.loads(f.read_text())
            offs.update(shadow(n))
            f.write_text(json.dumps(offs, indent=1))
            print(n, offs)
    else:
        for n in sys.argv[1:]:
            make(n)
