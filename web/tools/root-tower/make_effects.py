"""Draws Brukkarg War's small pictures: the flags on his Twin Teslas and Burning
Lasers (assets/buildings/brukkarg/) and one soft puff of the swamp mist
(assets/effects/swamp-mist.webp).

    python3 web/tools/root-tower/make_effects.py
"""
from pathlib import Path
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ASSETS = Path(__file__).resolve().parents[3] / "server/public/assets"
FONT = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
S = 16  # px drawn a world px
W, H = 24, 34


def flag(kind):
    img = Image.new("RGBA", (W * S, H * S))
    d = ImageDraw.Draw(img)

    def poly(points, fill):
        d.polygon([(x * S, y * S) for x, y in points], fill=fill)

    dark = (30, 26, 18)
    d.line([(3.6 * S, 2 * S), (3.6 * S, 33 * S)], fill=dark, width=int(3.4 * S))
    d.line([(3.6 * S, 2.6 * S), (3.6 * S, 32.4 * S)], fill=(214, 200, 160), width=int(1.8 * S))
    cloth = [(4, 3), (23, 4), (20, 10), (23, 18), (4, 20)]
    poly(cloth, dark)
    inner = [(5, 4.4), (21, 5.3), (18.6, 10), (21, 16.9), (5, 18.6)]
    poly(inner, (62, 128, 44) if kind == "twin" else (176, 48, 22))
    if kind == "twin":
        # "x2", never two bolts side by side: those read as the SS sign.
        for size, x, text in ((8.6, 8.6, "x"), (12, 14.6, "2")):
            font = ImageFont.truetype(str(FONT), int(size * S))
            d.text((x * S, 15.6 * S), text, font=font, fill=(240, 255, 170), anchor="ms", stroke_width=int(0.7 * S), stroke_fill=dark)
    else:
        poly([(11.6, 5), (15, 9.4), (16.4, 8.6), (16.8, 13), (14.4, 16.8), (9.2, 16.8), (6.8, 13), (8.2, 9), (9.8, 10.4)], (255, 190, 60))
        poly([(11.8, 9.6), (13.8, 12.6), (13.4, 16.4), (10.2, 16.4), (9.6, 13.2)], (255, 246, 190))
    return img.resize((W * 2, H * 2), Image.LANCZOS)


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


(ASSETS / "buildings/brukkarg").mkdir(parents=True, exist_ok=True)
for kind in ("twin", "burn"):
    name = "twin.v2" if kind == "twin" else kind
    flag(kind).save(ASSETS / f"buildings/brukkarg/flag.{name}@2x.webp", quality=92)
mist().save(ASSETS / "effects/swamp-mist.webp", quality=80)
