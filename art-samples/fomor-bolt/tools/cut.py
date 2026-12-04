"""Cuts one sol painting of Fomor's bolt (6 columns x 3 rows: bolt loop, launch flash, impact burst) into a
game sheet of light pieces, the way tools/labfx/build_sheet.py cuts the Lab effects (alpha from brightness,
gamma 0.6, white on transparent, tinted and laid over an ink copy in code), but as FLIPBOOKS:

- one scale per part (never per frame), so a burst keeps its growth from frame to frame;
- the bolt's frames registered on the centroid of their bright core (alpha > 200), so the head does not
  jitter as the loop plays; the launch flash and impact burst keep the painting's own cell centre (sol centred
  them; their shards spread unevenly, so a per-frame centroid would make them wander);
- the bolt lies nose to the right (+x) with the middle of all its frames' extent at the cell's centre.

    python3 -I cut.py <job folder with sheet.png> <out folder> [--frames 6,6,6] [--skip bolt:0,launch:5]
                      [--from bolt=<job>,impact=<job>]

Writes <out>/fomor-bolt.webp (6 columns x 3 rows of 192 px cells, one row per part, unused cells empty),
<out>/frames/<part>-<n>.png and <out>/sheet.json (cells, frames, anchors, reach, painted extents).
"""
import json
import math
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "../../../tools/labfx")))
from build_sheet import light  # noqa: E402

CELL = 192
FIT = 176
COLS, ROWS = 6, 3
PARTS = ["bolt", "launch", "impact"]


def centroid(img, cut=200):
    a = img.getchannel("A").load()
    sx = sy = n = 0
    for y in range(img.height):
        for x in range(img.width):
            if a[x, y] > cut:
                sx += x
                sy += y
                n += 1
    if not n:
        return img.width / 2, img.height / 2
    return sx / n, sy / n


def extent(img, ax, ay, cut=8):
    """Bounding box (left, top, right, bottom) of alpha > cut, relative to the anchor (ax, ay)."""
    box = img.getchannel("A").point(lambda v: 255 if v > cut else 0).getbbox()
    if not box:
        return (0, 0, 0, 0)
    return (box[0] - ax, box[1] - ay, box[2] - ax, box[3] - ay)


def reach(tile):
    px = tile.getchannel("A").load()
    best = 0.0
    for y in range(CELL):
        for x in range(CELL):
            if px[x, y] > 8:
                best = max(best, math.hypot(x + 0.5 - CELL / 2, y + 0.5 - CELL / 2))
    return best / (CELL / 2)


def main():
    job, out = sys.argv[1], sys.argv[2]
    counts = [6, 6, 6]
    if "--frames" in sys.argv:
        counts = [int(x) for x in sys.argv[sys.argv.index("--frames") + 1].split(",")]
    skip = {}
    if "--skip" in sys.argv:
        for item in sys.argv[sys.argv.index("--skip") + 1].split(","):
            part, idx = item.split(":")
            skip.setdefault(part, set()).add(int(idx))
    os.makedirs(os.path.join(out, "frames"), exist_ok=True)
    painting = os.path.join(job, "sheet.png")
    # --from bolt=<job>,launch=<job>: a part cut from another painting of the same layout.
    sources = {}
    if "--from" in sys.argv:
        for item in sys.argv[sys.argv.index("--from") + 1].split(","):
            part, other = item.split("=")
            sources[part] = os.path.join(other, "sheet.png")
    atlas = Image.new("RGBA", (COLS * CELL, ROWS * CELL))
    meta = {"source": {p: os.path.relpath(sources.get(p, painting), out) for p in PARTS}, "cell": CELL, "columns": COLS, "rows": ROWS, "parts": {}}
    for row, part in enumerate(PARTS):
        pieces = []
        for col in range(COLS):
            if col in skip.get(part, set()):
                continue
            piece = light(sources.get(part, painting), COLS, ROWS, row * COLS + col, 0.6)
            pieces.append((col, piece))
        pieces = pieces[: counts[row]]
        if part == "bolt":
            anchors = [centroid(p) for _, p in pieces]
        else:
            anchors = [(p.width / 2, p.height / 2) for _, p in pieces]
        boxes = [extent(p, ax, ay) for (_, p), (ax, ay) in zip(pieces, anchors)]
        left = min(b[0] for b in boxes)
        top = min(b[1] for b in boxes)
        right = max(b[2] for b in boxes)
        bottom = max(b[3] for b in boxes)
        if part == "bolt":
            # The bolt's middle (of all frames' extent) goes to the cell's centre.
            mid = ((left + right) / 2, (top + bottom) / 2)
            half = max((right - left) / 2, (bottom - top) / 2)
        else:
            mid = (0.0, 0.0)
            half = max(-left, right, -top, bottom)
        scale = (FIT / 2) / half
        tiles = []
        for i, ((col, p), (ax, ay)) in enumerate(zip(pieces, anchors)):
            w, h = round(p.width * scale), round(p.height * scale)
            small = p.resize((w, h), Image.LANCZOS)
            ox = CELL / 2 - (ax + mid[0]) * scale
            oy = CELL / 2 - (ay + mid[1]) * scale
            tile = Image.new("RGBA", (CELL, CELL))
            tile.alpha_composite(small, (round(ox), round(oy)))
            tiles.append(tile)
            tile.save(os.path.join(out, "frames", f"{part}-{i}.png"))
            atlas.alpha_composite(tile, (i * CELL, row * CELL))
        # The drawn extent of all frames, in cell px from the cell's centre.
        ext = [
            round((left - mid[0]) * scale, 1),
            round((top - mid[1]) * scale, 1),
            round((right - mid[0]) * scale, 1),
            round((bottom - mid[1]) * scale, 1),
        ]
        meta["parts"][part] = {
            "row": row,
            "frames": len(tiles),
            "paintedColumns": [c for c, _ in pieces],
            "extent": ext,
            "reach": round(max(reach(t) for t in tiles), 3),
        }
    atlas.save(os.path.join(out, "fomor-bolt.webp"), "WEBP", quality=90, method=6, exact=True)
    json.dump(meta, open(os.path.join(out, "sheet.json"), "w"), indent=1)
    print(out, json.dumps(meta["parts"]))


if __name__ == "__main__":
    main()
