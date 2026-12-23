"""Draws Brukkarg War's small pictures: the flags on his Twin Teslas and Burning
Lasers (assets/buildings/brukkarg/) and one soft puff of the swamp mist
(assets/effects/swamp-mist.webp).

    python3 web/tools/root-tower/make_effects.py
"""
from pathlib import Path
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ASSETS = Path(__file__).resolve().parents[3] / "server/public/assets"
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
        for dx in (0, 6.2):
            bolt = [(8.6, 5.6), (6.4, 11.6), (8.6, 11.6), (7.4, 17), (11.6, 10), (9.4, 10), (11.4, 5.6)]
            poly([(x + dx, y) for x, y in bolt], (240, 255, 170))
    else:
        poly([(11.6, 5), (15, 9.4), (16.4, 8.6), (16.8, 13), (14.4, 16.8), (9.2, 16.8), (6.8, 13), (8.2, 9), (9.8, 10.4)], (255, 190, 60))
        poly([(11.8, 9.6), (13.8, 12.6), (13.4, 16.4), (10.2, 16.4), (9.6, 13.2)], (255, 246, 190))
    return img.resize((W * 2, H * 2), Image.LANCZOS)


def mist():
    size = 256
    rng = random.Random(901)
    img = Image.new("L", (size, size), 0)
    for _ in range(26):
        spot = Image.new("L", (size, size), 0)
        r = rng.randint(26, 54)
        x, y = 128 + rng.randint(-58, 58), 128 + rng.randint(-58, 58)
        ImageDraw.Draw(spot).ellipse([x - r, y - r, x + r, y + r], fill=rng.randint(28, 58))
        img = ImageChops.add(img, spot.filter(ImageFilter.GaussianBlur(16)))
    # Nothing left at the picture's edge, so no puff shows a square.
    edge = Image.new("L", (size, size), 0)
    ImageDraw.Draw(edge).ellipse([26, 26, 230, 230], fill=255)
    img = ImageChops.multiply(img, edge.filter(ImageFilter.GaussianBlur(20)))
    out = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    out.putalpha(img)
    return out


(ASSETS / "buildings/brukkarg").mkdir(parents=True, exist_ok=True)
for kind in ("twin", "burn"):
    flag(kind).save(ASSETS / f"buildings/brukkarg/flag.{kind}@2x.webp", quality=92)
mist().save(ASSETS / "effects/swamp-mist.webp", quality=80)
