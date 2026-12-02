"""White-out check for Fomor's bolt (a MOCK measure, not filmed): 8 bolts crowded on one spot, and 8 impact
bursts stacked on one target, laid over a real plate, today's look vs the new pieces. The near-white share ADDED over the plate
(pixels near-white with the shots that were not without them) is tools/labfx/whiteout.py's own measure (value > 0.9 and saturation < 0.15) over a fixed window round the spot.

Today's look is today's drawFomorBolt geometry (creepFx.ts: glow circle r*1.8 at 0.3, body r at 0.95, core
r*0.45 at 1; the landing ring and core) redrawn with Pillow at 4x and shrunk, for the measure only.

    python3 -I whiteout_mock.py <plate.png> <x,y> <look> <cutdir> [--save <prefix>]
"""
import math
import os
import random
import sys

from PIL import Image, ImageChops, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "../../../tools/labfx")))
import lay  # noqa: E402
from whiteout import share, white  # noqa: E402

GLOW, BODY, CORE = (0xD2, 0x3C, 0xFF), (0xFF, 0x5A, 0xD2), (0xFF, 0xE2, 0xF7)
SS = 4


def today_layer(size, draws):
    """draws: list of ('orb', x, y, r) / ('ring', x, y, r, width, alpha, core_r, core_alpha) in window px."""
    big = Image.new("RGBA", (size[0] * SS, size[1] * SS))
    for d in draws:
        layer = Image.new("RGBA", big.size)
        g = ImageDraw.Draw(layer)
        if d[0] == "orb":
            _, x, y, r = d
            for rr, col, a in ((r * 1.8, GLOW, 0.3), (r, BODY, 0.95), (r * 0.45, CORE, 1.0)):
                sub = Image.new("RGBA", big.size)
                ImageDraw.Draw(sub).ellipse([(x - rr) * SS, (y - rr) * SS, (x + rr) * SS, (y + rr) * SS], fill=col + (round(255 * a),))
                layer.alpha_composite(sub)
        else:
            _, x, y, r, w, a, cr, ca = d
            g.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], outline=BODY + (round(255 * a),), width=max(1, round(w * SS)))
            sub = Image.new("RGBA", big.size)
            if cr > 0:
                ImageDraw.Draw(sub).ellipse([(x - cr) * SS, (y - cr) * SS, (x + cr) * SS, (y + cr) * SS], fill=CORE + (round(255 * ca),))
            layer.alpha_composite(sub)
        big.alpha_composite(layer)
    return big.resize(size, Image.LANCZOS)


def added(img, plate):
    """Share of the window that is near-white in `img` but was not in the plate (the shot's own white)."""
    return share(ImageChops.multiply(white(img), ImageChops.invert(white(plate))))


def main():
    plate_path, at, look, cut = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    save = sys.argv[sys.argv.index("--save") + 1] if "--save" in sys.argv else None
    cx, cy = (float(v) for v in at.split(","))
    win = 96
    box = (round(cx - win / 2), round(cy - win / 2), round(cx + win / 2), round(cy + win / 2))
    plate = Image.open(plate_path).convert("RGB").crop(box)
    kit = {p: lay.frames(cut, p) for p in ("bolt", "launch", "impact")}
    rnd = random.Random(7)
    spots = [(win / 2 + rnd.uniform(-6, 6), win / 2 + rnd.uniform(-6, 6), rnd.uniform(-30, 30)) for _ in range(8)]
    results = {}
    # Bolts: 8 in flight crowded on the spot, each a different frame of the loop.
    today = plate.copy().convert("RGBA")
    today.alpha_composite(today_layer(plate.size, [("orb", x, y, 5.5) for x, y, _ in spots]))
    new = plate.copy()
    for i, (x, y, ang) in enumerate(spots):
        lay.place(new, kit["bolt"][i % len(kit["bolt"])], look, lay.SIZES["bolt"], (x, y), ang + 60, t=0.5)
    results["8 bolts"] = (added(today.convert("RGB"), plate), added(new, plate))
    if save:
        today.convert("RGB").resize((win * 3, win * 3), Image.LANCZOS).save(f"{save}-bolts-today.png")
        new.resize((win * 3, win * 3), Image.LANCZOS).save(f"{save}-bolts-new.png")
    # Impacts: 8 bursts stacked on the target, at the first 8 frame steps of the burst (today: ring stages).
    today = plate.copy().convert("RGBA")
    draws = []
    for i in range(8):
        b = (i % 6) / 6
        draws.append(("ring", win / 2 + spots[i][0] / 8 - 6, win / 2 + spots[i][1] / 8 - 6, 5.5 * (1 + b * 2.4), 2.5 * (1 - b) + 0.5, 0.9 * (1 - b), 5.5 * (1 - b), 1 - b))
    today.alpha_composite(today_layer(plate.size, draws))
    new = plate.copy()
    for i in range(8):
        f = kit["impact"][min(i % 6, len(kit["impact"]) - 1)]
        lay.place(new, f, look, lay.SIZES["impact"], (win / 2 + spots[i][0] / 8 - 6, win / 2 + spots[i][1] / 8 - 6), 0, t=(i % 6) / 5)
    results["8 impacts"] = (added(today.convert("RGB"), plate), added(new, plate))
    if save:
        today.convert("RGB").resize((win * 3, win * 3), Image.LANCZOS).save(f"{save}-impacts-today.png")
        new.resize((win * 3, win * 3), Image.LANCZOS).save(f"{save}-impacts-new.png")
    base = share(white(plate))
    print(f"{look} {os.path.basename(cut)} window {win}x{win} px at 100%, plate alone {base * 100:.2f}% near-white")
    for k, (t, n) in results.items():
        print(f"  {k:10s} near-white added: today {t * 100:5.2f}%   new {n * 100:5.2f}%")


if __name__ == "__main__":
    main()
