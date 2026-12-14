"""Cut a Codex sheet of the 4 rune rings (2x2 cells on black) into game files.

python3 -I cut_rings.py <sheet.png> <look: modern|classic> <out dir> [--gain 1.0] [--floor 10] [--gamma 1=0.85,4=1.2]

Each cell's ring is found (its bright pixels, specks removed), centred and
scaled so the ring's outer edge is RUNE_FILL (0.84, runeArt.ts) of the picture's
width and height in a 2:1 picture: the game sizes the ring by the footprint
from that. Black stays black (drawn with additive light). Two sizes: `s`
416x208 (towers, Resource Pod) and `l` 832x416 (Under Hall), both @2x.
Writes sigil<N>-<s|l>.<look>@2x.webp and a vet picture <look>-cut.png.
"""

import sys
from pathlib import Path

from PIL import Image

FILL = 0.84
SIZES = {"s": (416, 208), "l": (832, 416)}


def ring_box(cell: Image.Image) -> tuple[int, int, int, int]:
    """The ring's box: rows and columns with enough lit pixels, so lone embers don't count."""
    lum = cell.convert("L").point(lambda v: 255 if v > 30 else 0)
    w, h = lum.size
    data = lum.tobytes()
    cols = [0] * w
    rows = [0] * h
    for y in range(h):
        row = data[y * w : (y + 1) * w]
        rows[y] = row.count(255)
        for x in range(w):
            if row[x]:
                cols[x] += 1
    xs = [x for x in range(w) if cols[x] >= 14]
    ys = [y for y in range(h) if rows[y] >= 20]
    if not xs or not ys:
        raise SystemExit("no ring found in a cell")
    return xs[0], ys[0], xs[-1] + 1, ys[-1] + 1


def main() -> None:
    args = sys.argv[1:]
    sheet_path, look, out = Path(args[0]), args[1], Path(args[2])
    gain = float(args[args.index("--gain") + 1]) if "--gain" in args else 1.0
    floor = int(args[args.index("--floor") + 1]) if "--floor" in args else 10
    # Per level tone, "1=0.85,4=1.2": below 1 lifts faint grooves, above 1 dims bands more than the bright marks.
    gammas = {}
    if "--gamma" in args:
        for part in args[args.index("--gamma") + 1].split(","):
            lv, g = part.split("=")
            gammas[int(lv)] = float(g)
    out.mkdir(parents=True, exist_ok=True)
    sheet = Image.open(sheet_path).convert("RGB")
    cw, ch = sheet.width // 2, sheet.height // 2
    vet = Image.new("RGB", (SIZES["l"][0] * 2, SIZES["l"][1] * 2))
    for level in range(1, 5):
        col, row = (level - 1) % 2, (level - 1) // 2
        cell = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
        # Black floor: Codex's "black" is a few levels up, which additive light would show as a box.
        cell = cell.point(lambda v: 0 if v <= floor else min(255, round((v - floor) * 255 / (255 - floor) * gain)))
        g = gammas.get(level, 1.0)
        if g != 1.0:
            cell = cell.point(lambda v: round(255 * (v / 255) ** g))
        x0, y0, x1, y1 = ring_box(cell)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        rw, rh = x1 - x0, y1 - y0
        for name, (w, h) in SIZES.items():
            # Scale each axis so the ring's box is FILL of the picture: a 2:1 ellipse whatever Codex drew.
            sx, sy = w * FILL / rw, h * FILL / rh
            src_w, src_h = w / sx, h / sy
            box = (cx - src_w / 2, cy - src_h / 2, cx + src_w / 2, cy + src_h / 2)
            pic = cell.transform((w, h), Image.Transform.EXTENT, box, Image.Resampling.BICUBIC, fillcolor=(0, 0, 0))
            pic = pic.point(lambda v: 0 if v < 2 else v)
            pic.save(out / f"sigil{level}-{name}.{look}@2x.webp", lossless=True, quality=100, method=6)
            if name == "l":
                vet.paste(pic, (col * w, row * h))
        print(f"level {level}: ring {rw}x{rh} (aspect {rw / rh:.2f}) at {cx:.0f},{cy:.0f}")
    vet.save(out / f"{look}-cut.png")


if __name__ == "__main__":
    main()
