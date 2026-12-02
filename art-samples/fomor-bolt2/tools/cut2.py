"""Cuts one sol painting of a round-2 Fomor bolt (full colour on flat chroma green, 6 columns x 3 rows: bolt loop,
launch flash, impact burst) into the game sheet the code expects (`web/src/game/attack/fomorBolt/fomorBoltFx.ts`,
`DESIGNS`): 6 x 3 cells of 192 px, one row per part, each part fitted to FIT (176 px) with ONE scale per part:

- bolt: nose to the right; every frame registered on its nose (rightmost solid column) and the middle of its solid
  rows, the nose put at the fitted extent's right edge (x = +88 from the cell centre);
- launch: the root (leftmost solid column over all frames) at the fitted extent's left edge (x = -88), the painting's
  own vertical cell middle kept, so the frames do not wander;
- impact: the painting's own cell centre at the cell centre.

The green is removed by un-mixing (alpha from how far green rises above red and blue, colour un-blended from the
measured key), so soft glows and smoke keep their own colour without a green fringe. Code cuts only; it never paints.

    python3 -I cut2.py <sheet.png> <out folder> <game webp> [--skip bolt:0,launch:5] [--from launch=<sheet.png>]

Writes <game webp>, <out>/sheet.json, <out>/frames/<part>-<n>.png and <out>/preview.png (the sheet on grass, sand
and dark stone, 2x).
"""
import json
import os
import sys

from PIL import Image, ImageMath

CELL = 192
FIT = 176
COLS, ROWS = 6, 3
PARTS = ["bolt", "launch", "impact"]


def unkey(img):
    """RGBA from a chroma-green painting (Pillow only: float channel maths)."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    # The key: the median of the four corners' 24 px squares.
    px = []
    for x0, y0 in ((0, 0), (w - 24, 0), (0, h - 24), (w - 24, h - 24)):
        px.extend(rgb.crop((x0, y0, x0 + 24, y0 + 24)).get_flattened_data())
    key = [sorted(c[i] for c in px)[len(px) // 2] for i in range(3)]
    spill_key = float(key[1] - max(key[0], key[2]))
    r, g, b = (c.convert("F") for c in rgb.split())
    lm = ImageMath.lambda_eval
    # Alpha from how far green rises above red and blue; faint haze and key noise go, cores stay solid.
    alpha = lm(lambda e: (1 - e["min"](e["max"]((e["g"] - e["max"](e["r"], e["b"])) / spill_key, 0), 1) - 0.06) / 0.88,
               r=r, g=g, b=b)
    alpha = lm(lambda e: e["min"](e["max"](e["a"], 0), 1), a=alpha)
    safe = lm(lambda e: e["max"](e["a"], 0.001), a=alpha)
    chans = []
    for c, k in zip((r, g, b), key):
        f = lm(lambda e: e["min"](e["max"]((e["c"] - (1 - e["a"]) * k) / e["s"], 0), 255), c=c, a=alpha, s=safe)
        chans.append(f)
    # No green may stay above the dimmer of red and blue (the effects hold no green at all).
    chans[1] = lm(lambda e: e["min"](e["g"], e["min"](e["r"], e["b"])), g=chans[1], r=chans[0], b=chans[2])
    a8 = lm(lambda e: e["a"] * 255, a=alpha).convert("L")
    out = Image.merge("RGBA", [c.convert("L") for c in chans] + [a8])
    # Fully see-through pixels carry no colour.
    clear = Image.new("RGBA", out.size, (0, 0, 0, 0))
    out = Image.composite(out, clear, a8.point(lambda v: 255 if v > 0 else 0))
    return out, key


def cell(img, index):
    col, row = index % COLS, index // COLS
    x0 = round(col * img.width / COLS)
    x1 = round((col + 1) * img.width / COLS)
    y0 = round(row * img.height / ROWS)
    y1 = round((row + 1) * img.height / ROWS)
    return img.crop((x0, y0, x1, y1))


def solid_box(piece, cut=128):
    return piece.getchannel("A").point(lambda v: 255 if v > cut else 0).getbbox()


def any_box(piece, cut=10):
    return piece.getchannel("A").point(lambda v: 255 if v > cut else 0).getbbox()


def edge_touch(piece, cut=40):
    """Whether paint reaches the cell's edge (a piece crossing into its neighbour)."""
    m = piece.getchannel("A").point(lambda v: 255 if v > cut else 0)
    w, h = m.size
    edges = [m.crop((0, 0, w, 1)), m.crop((0, h - 1, w, h)), m.crop((0, 0, 1, h)), m.crop((w - 1, 0, w, h))]
    return any(e.getbbox() for e in edges)


def main():
    args = [a for a in sys.argv[1:]]
    flags = {}
    for name in ("--skip", "--from"):
        if name in args:
            i = args.index(name)
            flags[name] = args[i + 1]
            del args[i : i + 2]
    painting, out, webp = args
    os.makedirs(os.path.join(out, "frames"), exist_ok=True)
    skip = {}
    for item in filter(None, flags.get("--skip", "").split(",")):
        part, idx = item.split(":")
        skip.setdefault(part, set()).add(int(idx))
    sources = {p: painting for p in PARTS}
    for item in filter(None, flags.get("--from", "").split(",")):
        part, other = item.split("=")
        sources[part] = other
    keyed = {}
    for src in set(sources.values()):
        keyed[src] = unkey(Image.open(src))
    atlas = Image.new("RGBA", (COLS * CELL, ROWS * CELL))
    meta = {"source": {p: os.path.relpath(sources[p], out) for p in PARTS}, "cell": CELL, "fit": FIT,
            "key": list(keyed[painting][1]), "parts": {}}
    warnings = []
    for row, part in enumerate(PARTS):
        sheet = keyed[sources[part]][0]
        pieces = []
        for col in range(COLS):
            if col in skip.get(part, set()):
                continue
            p = cell(sheet, row * COLS + col)
            if edge_touch(p):
                warnings.append(f"{part} column {col} touches its cell edge")
            pieces.append((col, p))
        # Anchors in each piece's own px.
        if part == "bolt":
            anchors = []
            for _, p in pieces:
                sb = solid_box(p) or any_box(p)
                nose = (any_box(p, 60) or sb)[2]
                anchors.append((nose, (sb[1] + sb[3]) / 2))
        elif part == "launch":
            left = min((any_box(p, 60) or (p.width / 2, 0, 0, 0))[0] for _, p in pieces)
            anchors = [(left, p.height / 2) for _, p in pieces]
        else:
            anchors = [(p.width / 2, p.height / 2) for _, p in pieces]
        boxes = []
        for (_, p), (ax, ay) in zip(pieces, anchors):
            bx = any_box(p) or (0, 0, 1, 1)
            boxes.append((bx[0] - ax, bx[1] - ay, bx[2] - ax, bx[3] - ay))
        left = min(b[0] for b in boxes)
        top = min(b[1] for b in boxes)
        right = max(b[2] for b in boxes)
        bottom = max(b[3] for b in boxes)
        vert = max(-top, bottom)
        if part == "bolt":
            # Nose (anchor x = 0) at +FIT/2; the body back to `left`.
            scale = min(FIT / (-left), (FIT / 2) / vert)
            place = (FIT / 2, 0.0)
        elif part == "launch":
            scale = min(FIT / right, (FIT / 2) / vert)
            place = (-FIT / 2, 0.0)
        else:
            scale = (FIT / 2) / max(-left, right, vert)
            place = (0.0, 0.0)
        tiles = []
        for i, ((col, p), (ax, ay)) in enumerate(zip(pieces, anchors)):
            w, h = max(1, round(p.width * scale)), max(1, round(p.height * scale))
            small = p.resize((w, h), Image.LANCZOS)
            ox = CELL / 2 + place[0] - ax * scale
            oy = CELL / 2 + place[1] - ay * scale
            tile = Image.new("RGBA", (CELL, CELL))
            ox, oy = round(ox), round(oy)
            tile.alpha_composite(small, (max(0, ox), max(0, oy)), (max(0, -ox), max(0, -oy)))
            tiles.append(tile)
            tile.save(os.path.join(out, "frames", f"{part}-{i}.png"))
            atlas.alpha_composite(tile, (i * CELL, row * CELL))
        ext = [round(left * scale + place[0], 1), round(top * scale, 1), round(right * scale + place[0], 1), round(bottom * scale, 1)]
        meta["parts"][part] = {"row": row, "frames": len(tiles), "paintedColumns": [c for c, _ in pieces],
                               "scale": round(scale, 4), "extent": ext}
    os.makedirs(os.path.dirname(webp), exist_ok=True)
    atlas.save(webp, "WEBP", quality=92, method=6, exact=True)
    meta["warnings"] = warnings
    json.dump(meta, open(os.path.join(out, "sheet.json"), "w"), indent=1)
    # Preview: the atlas on grass, sand and dark stone, 2x.
    grounds = [(92, 88, 40), (176, 150, 96), (48, 44, 52)]
    rows = []
    for g in grounds:
        bg = Image.new("RGBA", atlas.size, g + (255,))
        bg.alpha_composite(atlas)
        rows.append(bg)
    prev = Image.new("RGBA", (atlas.width, atlas.height * 3))
    for i, r in enumerate(rows):
        prev.paste(r, (0, i * atlas.height))
    prev.convert("RGB").save(os.path.join(out, "preview.png"))
    print(webp, json.dumps(meta["parts"]), "WARN: " + "; ".join(warnings) if warnings else "")


if __name__ == "__main__":
    main()
