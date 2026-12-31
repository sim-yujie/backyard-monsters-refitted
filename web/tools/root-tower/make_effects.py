"""Draws one soft puff of Brukkarg War's swamp mist
(assets/effects/swamp-mist.webp).

    python3 web/tools/root-tower/make_effects.py
"""
from pathlib import Path
import random

from PIL import Image, ImageChops, ImageFilter

ASSETS = Path(__file__).resolve().parents[3] / "server/public/assets"


def mist():
    """Wisps: soft noise drawn out sideways, thinned to nothing at the edges."""
    size = 256
    rng = random.Random(901)
    noise = Image.new("L", (size, size), 0)
    for cells, share in ((4, 0.45), (8, 0.3), (16, 0.17), (32, 0.08)):
        w, h = cells // 2 + 2, cells + 2
        grid = Image.frombytes("L", (w, h), rng.randbytes(w * h)).resize((size, size), Image.BICUBIC)
        noise = ImageChops.add(noise, grid.point(lambda v, share=share: int(v * share)))
    wisps = noise.point(lambda v: max(0, min(255, int((v - 86) * 2.9))))
    fall = Image.radial_gradient("L").point(lambda v: int(255 * (1 - min(1, v / 178)) ** 1.1))
    alpha = ImageChops.multiply(wisps, fall).filter(ImageFilter.GaussianBlur(3))
    out = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    out.putalpha(alpha)
    return out


mist().save(ASSETS / "effects/swamp-mist.webp", quality=80)
