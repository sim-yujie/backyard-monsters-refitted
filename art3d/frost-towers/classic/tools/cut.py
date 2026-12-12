"""Cuts a Codex concept sheet (flat magenta) into transparent pictures.

    python tools/cut.py <job> <cols> <rows> <names,...> <in-game height of the tallest per row, or a comma list per row> [--connected] [--zoom Z]

Writes cut/<name>.png (full Codex resolution, trimmed) and cut/<name>.game@2x.png: each ROW is scaled as one
group so its tallest piece is the given in-game height (at 2x), and the others keep Codex's relative sizes
(tiers grow as drawn). --zoom Z instead scales every piece by the same factor Z (in-game px per sheet px), for
pieces whose sizes must match across rows (trap armed/burst). --cells a,b,... gives every cell its own in-game
height (or width, as wNN), here the approved Modern still's measured size, so Classic and Modern stand the same size. --heights a,b,c gives each COLUMN its own
in-game height (wall run / corner / single block, whose sizes Codex draws inconsistently). Uses the game-art skill's keyer (artlib.key / clean).
"""
import os
import sys

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402
from PIL import Image  # noqa: E402

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def green_key(im):
    """Keys flat bright green out with a soft edge and removes green spill (the object has no green at all)."""
    im = im.convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            d = g - max(r, b)
            if d > 110:
                px[x, y] = (0, 0, 0, 0)
            elif d > 35:
                t = (d - 35) / 75
                px[x, y] = (r, max(r, b), b, int(255 * (1 - t)))
            elif d > 8:
                px[x, y] = (r, max(r, b) + 8, b, a)
    return im


def band_key(im, px_band=4):
    """--band: after the connected key, key and despill magenta only within px_band px of the transparent
    background (pink rims inside rings, fur-tip fringes), leaving an object's inner violets (Hush Totem's crystal
    and runes) untouched (neon-out-r1.md: magenta keying damages them)."""
    from PIL import ImageFilter
    clear = im.getchannel("A").point(lambda v: 255 if v < 8 else 0).filter(ImageFilter.MaxFilter(px_band * 2 + 1))
    band, px = clear.load(), im.load()
    for y in range(im.height):
        for x in range(im.width):
            if not band[x, y]:
                continue
            r, g, b, a = px[x, y]
            m = min(r, b) - g
            if a == 0:
                continue
            if m > 130:
                px[x, y] = (0, 0, 0, 0)
            elif m > 40:
                t = min(1.0, (m - 40) / 90)
                px[x, y] = (r, g, min(b, g + 20), int(a * (1 - t * 0.85)))
    return im


def main():
    job, cols, rows, names, top = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4].split(","), [int(x) for x in sys.argv[5].split(",")]
    connected = "--connected" in sys.argv
    src = os.path.join(HERE, "jobs", job, f"{job}.png")
    if not os.path.exists(src):
        pngs = [f for f in os.listdir(os.path.join(HERE, "jobs", job)) if f.endswith(".png")]
        src = os.path.join(HERE, "jobs", job, pngs[0])
    if "--green" in sys.argv:  # a sheet painted on bright green (#00FF00): the Hush Totem redo, whose violets magenta eats
        sheet = green_key(Image.open(src))
        connected = True  # no magenta despill below (it would grey the violets)
    else:
        sheet = artlib.key(Image.open(src), connected=connected or "--band" in sys.argv)
    if "--band" in sys.argv:
        sheet = band_key(sheet)
        connected = True  # inner violets stay: no global despill below
    out = os.path.join(HERE, "cut")
    os.makedirs(out, exist_ok=True)
    pieces = []
    cells = artlib.cells(sheet, cols, rows)
    if "--splits" in sys.argv:  # one-row sheet whose pieces reach into the next cell: cut at these x positions instead
        xs = [0] + [int(v) for v in sys.argv[sys.argv.index("--splits") + 1].split(",")] + [sheet.width]
        cells = [sheet.crop((xs[i], 0, xs[i + 1], sheet.height)) for i in range(len(xs) - 1)]
    for name, cell in zip(names, cells):
        c = artlib.clean(cell, 40, despill=not connected)
        box = c.getchannel("A").getbbox()
        c = c.crop(box) if box else c
        pieces.append((name, c, box))
        c.save(os.path.join(out, f"{name}.png"))
    for r in range(rows):
        row = pieces[r * cols:(r + 1) * cols]
        tallest = max(p[1].height for p in row)
        z = top[min(r, len(top) - 1)] * 2 / tallest
        if "--zoom" in sys.argv:
            z = float(sys.argv[sys.argv.index("--zoom") + 1]) * 2
        for col, (name, c, box) in enumerate(row):
            if "--cells" in sys.argv:  # one in-game size per cell: 84 = height 84 px, w28 = width 28 px
                v = sys.argv[sys.argv.index("--cells") + 1].split(",")[r * cols + col]
                z = int(v[1:]) * 2 / c.width if v.startswith("w") else int(v) * 2 / c.height
            elif "--heights" in sys.argv:
                z = int(sys.argv[sys.argv.index("--heights") + 1].split(",")[col]) * 2 / c.height
            g = artlib.scale(c, z)
            g = artlib.clean(g, 24, despill=not connected)
            g.save(os.path.join(out, f"{name}.game@2x.png"))
            print(f"{name}: cell box {box}, in-game {g.width // 2}x{g.height // 2}, stats {artlib.stats(artlib.scale(g, 0.5))}")


if __name__ == "__main__":
    main()
