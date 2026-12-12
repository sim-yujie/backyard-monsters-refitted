"""Lifts Codex's footprint trails off their flat grey ground into transparent decals (no pixel painted here).

    python3 lift_prints.py prints/m1/prints-m.png --out game/prints/m1 --look modern --print-width 18

The sheet is 2 x 2 cells (A clawed, B hooves, C frozen, D dragged), each a trail of prints pressed into a
flat grey (#808080-ish) ground. Every pixel is "un-blended" from the ground colour (colour-to-alpha): the
ground becomes fully transparent, darker hollows become dark see-through shading, lighter packed-snow rims
light see-through shading, so the decal works on the Classic white snow and the Modern blue snow alike.
--print-width is one print's in-game width in px (the @2x files are twice it). Writes per concept X:
  prints-X.<look>-trail@2x.png        the whole trail as painted (bottom-left print first)
  prints-X.<look>-p1@2x.png ... pN    each print alone (connected pieces, bottom-left to top-right)
  prints-X.<look>.json                each print's offset in the trail (@2x px) and the trail size
"""
import argparse
import json
import os

from PIL import Image, ImageFilter

NAMES = ["A", "B", "C", "D"]


def ground_colour(cell):
    """The ground: the most common colour of the cell's border (Codex keeps it flat but not exactly #808080)."""
    w, h = cell.size
    px = cell.load()
    counts = {}
    for x in range(0, w, 3):
        for y in (2, 6, h - 3, h - 7):
            k = tuple(v // 2 * 2 for v in px[x, y][:3])
            counts[k] = counts.get(k, 0) + 1
    return max(counts, key=counts.get)


def lift(cell, g):
    """Colour-to-alpha against ground colour g."""
    cell = cell.convert("RGB")
    out = Image.new("RGBA", cell.size)
    src, dst = cell.load(), out.load()
    for y in range(cell.height):
        for x in range(cell.width):
            o = src[x, y]
            a = 0.0
            for c in range(3):
                d = o[c] - g[c]
                span = (255 - g[c]) if d > 0 else g[c]
                a = max(a, abs(d) / max(1, span))
            if a < 0.035:
                dst[x, y] = (0, 0, 0, 0)
                continue
            col = tuple(max(0, min(255, round(g[c] + (o[c] - g[c]) / a))) for c in range(3))
            dst[x, y] = (*col, round(255 * min(1.0, a)))
    return out


def pieces(im, min_px=400):
    """Connected pieces of the decal (alpha > 20 grown by 6 px, so a print and its rim stay one), largest first."""
    m = im.getchannel("A").point(lambda v: 255 if v > 20 else 0).filter(ImageFilter.MaxFilter(13))
    w, h = m.size
    px = m.load()
    seen = bytearray(w * h)
    boxes = []
    for y in range(0, h):
        for x in range(0, w):
            if px[x, y] and not seen[y * w + x]:
                stack, n, box = [(x, y)], 0, [x, y, x, y]
                seen[y * w + x] = 1
                while stack:
                    cx, cy = stack.pop()
                    n += 1
                    box = [min(box[0], cx), min(box[1], cy), max(box[2], cx), max(box[3], cy)]
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny] and not seen[ny * w + nx]:
                            seen[ny * w + nx] = 1
                            stack.append((nx, ny))
                if n >= min_px:
                    boxes.append((box[0], box[1], box[2] + 1, box[3] + 1))
    return boxes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("--out", required=True)
    ap.add_argument("--look", required=True)
    ap.add_argument("--print-width", type=float, default=18)
    ap.add_argument("--names", default="A,B,C,D", help="the 4 cells' names (a sheet of 4 versions of one trail: B1,B2,B3,B4)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    sheet = Image.open(a.sheet).convert("RGB")
    cw, ch = sheet.width // 2, sheet.height // 2
    for i, name in enumerate(a.names.split(",")):
        cell = sheet.crop(((i % 2) * cw, (i // 2) * ch, (i % 2 + 1) * cw, (i // 2 + 1) * ch))
        g = ground_colour(cell)
        dec = lift(cell, g)
        dec = dec.crop(dec.getbbox())
        boxes = sorted(pieces(dec), key=lambda b: (b[0] + b[2]) / 2 - (b[1] + b[3]) / 2)
        # one print's width: the median piece width (a dragged trail joins into one piece; then a fifth of it)
        widths = sorted(b[2] - b[0] for b in boxes)
        pw = widths[len(widths) // 2] if len(boxes) >= 3 else dec.width / 5 * 0.9
        s = 2 * a.print_width / pw
        big = dec.resize((round(dec.width * s), round(dec.height * s)), Image.LANCZOS)
        base = f"prints-{name}.{a.look}"
        big.save(os.path.join(a.out, f"{base}-trail@2x.png"))
        meta = {"trail": list(big.size), "ground": list(g), "prints": []}
        if len(boxes) >= 3:
            for k, b in enumerate(boxes):
                bb = [round(v * s) for v in b]
                big.crop(bb).save(os.path.join(a.out, f"{base}-p{k + 1}@2x.png"))
                meta["prints"].append({"file": f"{base}-p{k + 1}@2x.png", "at": bb[:2], "size": [bb[2] - bb[0], bb[3] - bb[1]]})
        json.dump(meta, open(os.path.join(a.out, f"{base}.json"), "w"), indent=1)
        print(base, "ground", g, "trail", big.size, "prints", len(meta["prints"]))


if __name__ == "__main__":
    main()
