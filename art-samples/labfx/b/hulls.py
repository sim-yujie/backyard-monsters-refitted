"""Prints each cell's outline (its convex hull, a few points) for batch 1's area moves.

    python3 -I art-samples/labfx/b/hulls.py art-samples/labfx/b/<id>/cut.json

Reads the sheet build_sheet.py wrote (server/public/assets/fx/labfx/b/<id>[.<look>].webp) and prints, per cell,
the convex hull of its painted pixels (alpha over 8; both looks together), simplified to at most 12 points, in
the same units as `reach`: x right, y down, from the cell's middle, as shares of half the cell. The farthest point
of a piece laid anywhere, turned any way, is one of these points, so `abilities/area.ts` can keep a shock-arc or
a crack inside the true reach exactly, not by its farthest pixel whichever way it turns (which under-fills).
The hull is pushed out by one pixel, so it never under-reports.
"""
import json
import math
import os
import sys

from PIL import Image

CELL = 192
HALF = CELL / 2


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def hull(points):
    pts = sorted(set(points))
    if len(pts) <= 2:
        return pts
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def simplify(poly, most):
    """Drops the hull's flattest corners until `most` are left, each drop pushing its neighbours out so the
    smaller polygon still holds the whole painting."""
    poly = list(poly)
    while len(poly) > most:
        best, at = None, 0
        for i in range(len(poly)):
            a, b, c = poly[i - 1], poly[i], poly[(i + 1) % len(poly)]
            area = abs(cross(a, b, c))
            if best is None or area < best:
                best, at = area, i
        a, b, c = poly[at - 1], poly[at], poly[(at + 1) % len(poly)]
        # The dropped corner's distance from the new edge a-c: push a and c out by it, away from the middle.
        ac = math.hypot(c[0] - a[0], c[1] - a[1]) or 1
        gap = abs(cross(a, c, b)) / ac
        nx, ny = (c[1] - a[1]) / ac, -(c[0] - a[0]) / ac
        mx = sum(p[0] for p in poly) / len(poly)
        my = sum(p[1] for p in poly) / len(poly)
        if (b[0] - mx) * nx + (b[1] - my) * ny < 0:
            nx, ny = -nx, -ny
        i0, i2 = (at - 1) % len(poly), (at + 1) % len(poly)
        poly[i0] = (a[0] + nx * gap, a[1] + ny * gap)
        poly[i2] = (c[0] + nx * gap, c[1] + ny * gap)
        del poly[at]
    return poly


def main():
    spec_path = os.path.abspath(sys.argv[1])
    spec = json.load(open(spec_path))
    wt = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    out = os.path.join(wt, "server/public/assets/fx/labfx", spec["take"])
    files = [f"{spec['id']}.webp"] if spec.get("oneLook") else [f"{spec['id']}.modern.webp", f"{spec['id']}.classic.webp"]
    sheets = [Image.open(os.path.join(out, f)).convert("RGBA") for f in files]
    columns = min(6, len(spec["cells"]))
    print("  hull: {")
    for i, cell in enumerate(spec["cells"]):
        pts = []
        for sheet in sheets:
            ox, oy = (i % columns) * CELL, (i // columns) * CELL
            a = sheet.crop((ox, oy, ox + CELL, oy + CELL)).getchannel("A").load()
            for y in range(CELL):
                for x in range(CELL):
                    if a[x, y] > 8:
                        # The pixel's four corners, so the hull holds the whole pixel.
                        for dx in (0, 1):
                            for dy in (0, 1):
                                pts.append((x + dx - HALF, y + dy - HALF))
        poly = simplify(hull(pts), int(sys.argv[sys.argv.index("--points") + 1]) if "--points" in sys.argv else 12)
        # One pixel out from the middle, so rounding never under-reports.
        poly = [(x + (1 if x > 0 else -1), y + (1 if y > 0 else -1)) for x, y in poly]
        text = ", ".join(f"[{x / HALF:.3f}, {y / HALF:.3f}]" for x, y in poly)
        print(f"    {json.dumps(cell['name'])}: [{text}],")
    print("  },")


if __name__ == "__main__":
    main()
