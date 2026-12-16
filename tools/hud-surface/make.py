"""Art for the new HUD's surface proposals (hud-new-surface.css), made with code, no AI images.

python3 tools/hud-surface/make.py  ->  web/public/ui/hud-surface/
  scrap-rim.webp, flash-rim.webp  the window frames (skin/*/frame.webp) with their middle cut
                                  out (flood fill from the centre, stopped by the frame's dark
                                  inner line and the bones' outlines), for a frame over a surface
  brushed.png                     a seamless brushed-steel grain (grey, alpha), Modern
  grain.png                       a seamless wood grain (brown-black, alpha), Classic
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SKIN = os.path.join(ROOT, "web", "public", "ui", "skin")
OUT = os.path.join(ROOT, "web", "public", "ui", "hud-surface")
os.makedirs(OUT, exist_ok=True)
KEY = (255, 0, 255)


def rim(look, thresh, grow):
    src = Image.open(os.path.join(SKIN, look, "frame.webp")).convert("RGBA")
    rgb = src.convert("RGB")
    w, h = rgb.size
    ImageDraw.floodfill(rgb, (w // 2, h // 2), KEY, thresh=thresh)
    # The keyed middle, grown a little so no light fringe stays on the inner line.
    mask = Image.new("L", (w, h), 0)
    mp, rp = mask.load(), rgb.load()
    for y in range(h):
        for x in range(w):
            if rp[x, y] == KEY:
                mp[x, y] = 255
    mask = mask.filter(ImageFilter.MaxFilter(grow))
    out = src.copy()
    op, mp = out.load(), mask.load()
    for y in range(h):
        for x in range(w):
            if mp[x, y]:
                r, g, b, a = op[x, y]
                op[x, y] = (r, g, b, 0)
    out.save(os.path.join(OUT, f"{look}-rim.webp"), lossless=True, quality=100)
    print("rim", look, out.size)


def tileable_noise(size, fx, fy, seed, octaves=3):
    """Value noise that wraps at the tile's edges; fx, fy = cells across and down."""
    rnd = random.Random(seed)
    total = [[0.0] * size for _ in range(size)]
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        cx, cy = fx * (2**o), fy * (2**o)
        grid = [[rnd.random() for _ in range(cx)] for _ in range(cy)]
        for y in range(size):
            gy = y * cy / size
            y0 = int(gy) % cy
            y1 = (y0 + 1) % cy
            ty = gy - int(gy)
            ty = ty * ty * (3 - 2 * ty)
            row = total[y]
            for x in range(size):
                gx = x * cx / size
                x0 = int(gx) % cx
                x1 = (x0 + 1) % cx
                tx = gx - int(gx)
                tx = tx * tx * (3 - 2 * tx)
                a = grid[y0][x0] + (grid[y0][x1] - grid[y0][x0]) * tx
                b = grid[y1][x0] + (grid[y1][x1] - grid[y1][x0]) * tx
                row[x] += amp * (a + (b - a) * ty)
        norm += amp
        amp *= 0.5
    return [[v / norm for v in r] for r in total]


def brushed():
    """Fine horizontal streaks (long along x, short along y) plus a little speckle."""
    size = 256
    streak = tileable_noise(size, 2, 96, 7, octaves=2)
    speck = tileable_noise(size, 64, 64, 11, octaves=2)
    im = Image.new("LA", (size, size))
    p = im.load()
    for y in range(size):
        for x in range(size):
            v = 0.75 * streak[y][x] + 0.25 * speck[y][x]
            # Light and dark streaks over a mid grey: the CSS layers it at low opacity.
            lum = int(128 + (v - 0.5) * 1.3 * 127)
            lum = max(0, min(255, lum))
            alpha = int(min(110, abs(v - 0.5) * 2 * 160))
            p[x, y] = (lum, alpha)
    im.save(os.path.join(OUT, "brushed.png"), optimize=True)
    print("brushed", im.size)


def grain():
    """Wavy lengthwise wood grain: rings bent by low noise, darker lines on clear."""
    size = 256
    warp = tileable_noise(size, 3, 4, 23, octaves=3)
    fine = tileable_noise(size, 8, 128, 29, octaves=2)
    im = Image.new("RGBA", (size, size))
    p = im.load()
    for y in range(size):
        for x in range(size):
            # 10 grain lines down the tile, each bent by the warp; wraps since 10 and the warp tile.
            t = (y / size) * 10 + warp[y][x] * 2.0
            line = 0.5 + 0.5 * math.cos(t * 2 * math.pi)
            line = line**10
            v = 0.55 * line + 0.45 * fine[y][x]
            alpha = int(max(0, min(255, (v - 0.18) * 255 * 1.3)))
            p[x, y] = (20, 8, 0, alpha)
    im.save(os.path.join(OUT, "grain.png"), optimize=True)
    print("grain", im.size)


rim("scrap", 70, 5)
rim("flash", 60, 7)
brushed()
grain()
