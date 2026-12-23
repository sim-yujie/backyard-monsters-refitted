"""Draws the PLACEHOLDER pictures of Brukkarg's Root Tower (type 170): a squat
swamp tree with claw roots and glowing eyes, whole, damaged and destroyed, and
their shadows. Stand-ins until the painted tower is picked: to swap it, save the
painted files over these in server/public/assets/buildings/roottower/, correct
the offsets in web/src/game/yard/rootTowerArt.ts, and run
web/tools/building-copies/make_copies.py for the smaller copies.

    python3 web/tools/root-tower/make_placeholder.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[3] / "server/public/assets/buildings/roottower"
S = 8  # drawn at 8 px a world px, saved at 2
W, H = 84, 104  # world px; the anchor (the footprint's top corner) is at (42, 62)
AX, AY = 42, 62
BARK, BARK_DARK, BARK_LIGHT = (92, 74, 44), (48, 38, 24), (134, 112, 66)
MOSS, MOSS_DARK, MOSS_LIGHT = (84, 116, 42), (44, 66, 26), (134, 164, 62)
EYE = (190, 255, 90)
FOOT = AY + 21  # the trunk's foot, a little past the footprint's middle


def limb(d, points, start, end, fill, outline=BARK_DARK):
    """A tapering limb through `points` (world px)."""
    steps = 40
    for grow, colour in ((1.4, outline), (0, fill)):
        for i in range(steps * (len(points) - 1) + 1):
            k, f = divmod(i / steps, 1)
            k = int(k)
            a, b = points[k], points[min(k + 1, len(points) - 1)]
            f = f * f * (3 - 2 * f)
            x, y = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f
            r = start + (end - start) * i / (steps * (len(points) - 1)) + grow
            d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=colour)


def blob(d, x, y, r, colour, squash=0.72):
    d.ellipse([(x - r) * S, (y - r * squash) * S, (x + r) * S, (y + r * squash) * S], fill=colour)


def roots(d, rng, count=9):
    for i in range(count):
        a = math.pi * 2 * i / count + 0.2
        far = 25 + rng.random() * 6
        x, y = AX + math.cos(a) * far, FOOT - 4 + math.sin(a) * far * 0.5
        mid = (AX + math.cos(a) * far * 0.55, FOOT - 9 + math.sin(a) * far * 0.3)
        limb(d, [(AX + math.cos(a) * 6, FOOT - 9), mid, (x, y)], 4.2, 1.1, BARK)


def tree(state):
    img = Image.new("RGBA", (W * S, H * S))
    d = ImageDraw.Draw(img)
    rng = random.Random(170)
    roots(d, rng)
    if state == "destroyed":
        limb(d, [(AX, FOOT - 2), (AX - 1, FOOT - 13)], 12, 10, BARK)
        blob(d, AX - 1, FOOT - 15, 9, BARK_LIGHT, 0.5)
        blob(d, AX - 1, FOOT - 15, 5, BARK, 0.5)
        limb(d, [(AX + 10, FOOT + 2), (AX + 24, FOOT + 6)], 4, 2.4, BARK)
        blob(d, AX - 16, FOOT + 3, 6, MOSS_DARK)
        blob(d, AX + 14, FOOT - 3, 5, MOSS)
        return img
    top = FOOT - 50
    limb(d, [(AX, FOOT - 2), (AX - 3, FOOT - 22), (AX + 1, top + 12)], 12, 9, BARK)
    for dx in (-5, 0, 5):
        d.line([((AX + dx) * S, (FOOT - 6) * S), ((AX + dx * 0.7 - 2) * S, (FOOT - 30) * S)], fill=BARK_DARK, width=int(0.8 * S))
    d.line([((AX - 8) * S, (FOOT - 8) * S), ((AX - 9) * S, (FOOT - 28) * S)], fill=BARK_LIGHT, width=int(1.4 * S))
    # Two arms ending in root claws.
    for side in (-1, 1):
        if state == "damaged" and side == 1:
            limb(d, [(AX + 6, FOOT - 27), (AX + 14, FOOT - 31)], 4, 3, BARK)
            continue
        hand = (AX + side * 27, FOOT - 27)
        limb(d, [(AX + side * 6, FOOT - 27), (AX + side * 19, FOOT - 37), hand], 4.4, 2.6, BARK)
        for finger in (-6, 0, 6):
            limb(d, [hand, (hand[0] + finger * 0.8 + side * 2, hand[1] + 10 - abs(finger) * 0.3)], 1.7, 0.6, BARK)
    crown = [(-15, 6, 13), (15, 5, 13), (0, 8, 14), (-9, -3, 13), (10, -4, 12), (0, -9, 12)]
    if state == "damaged":
        crown = [crown[0], crown[2], crown[3]]
    for grow, colour, up in ((1.4, MOSS_DARK, 0), (0, MOSS, 0), (-5, MOSS_LIGHT, 3)):
        for x, y, r in crown:
            blob(d, AX + x - (up * 0.6), top + 9 + y - up, max(2, r + grow), colour)
    for x in (-19, -10, 3, 12, 20):
        if state == "damaged" and x > 5:
            continue
        limb(d, [(AX + x, top + 16), (AX + x + 1, top + 24 + rng.random() * 7)], 1.3, 0.5, MOSS, MOSS_DARK)
    # The face: two lit eyes and a jagged mouth.
    for x in (-5, 4):
        blob(d, AX + x - 1, FOOT - 25, 3.6, (20, 26, 10), 0.9)
        blob(d, AX + x - 1, FOOT - 25, 2.3, EYE if state != "damaged" or x < 0 else (70, 90, 40), 0.8)
    mouth = [(-8, -17), (-4, -15), (-1, -18), (3, -15), (7, -18), (5, -11), (-6, -11)]
    d.polygon([((AX + x) * S, (FOOT + y) * S) for x, y in mouth], fill=(22, 18, 10))
    return img


def shadow(state):
    """A multiply shadow on white, as the other buildings' jpgs."""
    img = Image.new("L", (W * S // 4, H * S // 4), 255)
    d = ImageDraw.Draw(img)
    s = S // 4
    reach = 30 if state != "destroyed" else 26
    d.ellipse([(AX - reach) * s, (FOOT - 15) * s, (AX + reach + 6) * s, (FOOT + 15) * s], fill=120)
    img = img.filter(ImageFilter.GaussianBlur(3 * s))
    return img.resize((W, H), Image.LANCZOS).convert("RGB")


OUT.mkdir(parents=True, exist_ok=True)
for state in ("", "damaged", "destroyed"):
    name = f"top.t1{'.' + state if state else ''}@2x.webp"
    tree(state).resize((W * 2, H * 2), Image.LANCZOS).save(OUT / name, quality=92)
    shadow(state).save(OUT / f"shadow.t1{'.' + state if state else ''}.jpg", quality=88)
print("wrote", OUT)
