#!/usr/bin/env python3
"""Paint a soft ground shadow under every cell of a repainted champion sheet.

The Flash champion sheets carried a baked drop shadow on the grass; the
repaints were painted without one ("No shadows, no ground"). A stocky champion
still reads as standing, but Krallen, long-legged and seen from the side, looked
as if she floated over the yard (owner, 2026-10-25). This puts back a contact
shadow in the style of the creep repaints (Fang, Bandito): a soft dark ellipse
on the ground under the feet, behind the body.

The ellipse is measured from the body itself, per heading: the spread of the
body's lower half gives its width, the paws its centre, taken as the median
over the heading's run frames, and again over its attack frames, so it stays
put while she runs and follows her when she lunges. Nothing else in the cell
changes, and the anchor stays where it was.

Korath (korath_1..6) gets the same: like her, its Flash sheets had the shadow
baked in and its repaints are painted without one (owner, 2026-10-28). So do
Krallen's five per-level 3D sheets (krallen_1-3d .. krallen_5-3d), rendered
from the model with the ground left out (owner, 2026-12-07).

A sheet is kept on disk in one of two ways, and that decides which copies this
tool rewrites:

  painted   `<name>-repaint@Nx.png`, with `@2x` and 1x made from it by
            `sheet_copies.py`. The shadow goes on the painted sheet; the copies
            are made again from it afterwards.
  rendered  `<name>-3d@4x.png`, `@2x` and 1x each rendered at their own size.
            Each is shadowed where it lies, so no rendered pixel is resampled
            and nothing but transparent pixels can change.

Either way the ellipse is measured once, in 1x pixels, and drawn at each copy's
own scale, so the shadow matches across High, Medium and Low.

Run it once, on a sheet that has no shadow yet (it refuses a sheet it has
already shadowed). A painted sheet is quantised with libimagequant like the
other repaints; a rendered sheet keeps the colours it was rendered with. Korath
5 and 6 are then packed into the 2x sheet the game draws (`pack-sheet.py`):

  uv run --no-project --with imagequant --with pillow --with numpy --with scipy \
    python web/tools/add-champ-ground-shadow.py krallen_1_rev_65
"""
import importlib.util
import os
import sys
from pathlib import Path

import imagequant
import numpy as np
from PIL import Image, PngImagePlugin
from scipy.ndimage import gaussian_filter

ASSETS = Path(__file__).resolve().parents[2] / "server/public/assets/monsters"
OUT = Path(os.environ.get("SHADOW_OUT", ASSETS))  # write elsewhere to try settings
MARK = "bymr-ground-shadow"

COLUMNS = 16
# Krallen's rows: run 0-9, attack 10-15 (`monsterSpriteData.ts` G5_1-G5_3, and
# `krallen3dTrial.ts` for the 3D sheets, which keep the same layout).
# Each cycle gets its own ellipse, so a lunge keeps the shadow under her.
_KRALLEN = {"run": range(0, 10), "attack": range(10, 16)}
# name: (1x cell width, 1x cell height, cycles, scale of the biggest sheet), as in monsterSpriteData.ts
# (Korath, G4_1-G4_6: walk from row 0, then the attack; levels 5 and 6 also stomp, rows 20-29; levels 4-6 are painted at 3x).
SHEETS = {
    "krallen_1_rev_65": (130, 80, _KRALLEN, 4),
    "krallen_2_rev_65": (131, 90, _KRALLEN, 4),
    "krallen_3_rev_65": (142, 100, _KRALLEN, 4),
    "korath_1": (72, 49, {"walk": range(0, 8), "attack": range(8, 17)}, 4),
    "korath_2": (119, 81, {"walk": range(0, 8), "attack": range(8, 17)}, 4),
    "korath_3": (128, 102, {"walk": range(0, 9), "attack": range(9, 18)}, 4),
    "korath_4": (153, 123, {"walk": range(0, 10), "attack": range(10, 20)}, 3),
    "korath_5": (199, 162, {"walk": range(0, 10), "attack": range(10, 20), "stomp": range(20, 30)}, 3),
    "korath_6": (202, 167, {"walk": range(0, 10), "attack": range(10, 20), "stomp": range(20, 30)}, 3),
    # Krallen in 3D, one sheet a level, cells as in `krallen3dTrial.ts`.
    "krallen_1-3d": (92, 70, _KRALLEN, 4),
    "krallen_2-3d": (108, 84, _KRALLEN, 4),
    "krallen_3-3d": (116, 94, _KRALLEN, 4),
    "krallen_4-3d": (134, 108, _KRALLEN, 4),
    "krallen_5-3d": (164, 126, _KRALLEN, 4),
}

# Shadow look, in 1x pixels: a little darker than the creep repaints' shadows,
# as the yard's dark grass swallowed a lighter one.
OPACITY = 0.58
SOFTNESS = 1.25  # gaussian sigma
LOWER = 0.5  # the share of the body's height, from the feet up, whose spread gives the width
TRIM = 8  # percent of those pixels left out at each side, so a thin tail or claw does not stretch it
ASPECT = 0.32  # ellipse height over width, the yard's ground plane
DROP = 1.0  # centre this far below the middle of the column bottoms


def footprint(alpha):
    """(cx, cy, rx, ry) of the ground under one cell's body, 1x units, or None."""
    body = alpha >= 128
    rows = np.where(body.any(1))[0]
    if len(rows) == 0:
        return None
    top, feet = rows.min(), rows.max()
    low = body.copy()
    low[: int(feet - LOWER * max(1, feet - top))] = False
    xs = np.where(low)[1]
    x0, x1 = np.percentile(xs, TRIM), np.percentile(xs, 100 - TRIM)
    # The lowest painted pixel of each column across that width: paws near the
    # viewer at the bottom, far paws and belly higher up, the ground between.
    lowest = np.array([np.where(body[:, c])[0].max() for c in range(int(x0), int(x1) + 1) if body[:, c].any()])
    rx = (x1 - x0) / 2 + 2
    ry = max(rx * ASPECT, (feet - np.percentile(lowest, 10)) / 2 + 1.5)
    return ((x0 + x1) / 2, (feet + np.percentile(lowest, 10)) / 2 + DROP, rx, ry)


def ellipses_of(small, fw, fh, cycles):
    """{(heading, cycle): (cx, cy, rx, ry)} in 1x pixels inside the cell, from the 1x alpha."""
    out = {}
    for c in range(COLUMNS):
        for cycle, rows in cycles.items():
            prints = [footprint(small[r * fh : (r + 1) * fh, c * fw : (c + 1) * fw]) for r in rows]
            prints = np.array([p for p in prints if p is not None])
            if len(prints) == 0:
                continue
            out[(c, cycle)] = tuple(np.median(prints, axis=0))
            cx, cy, rx, ry = out[(c, cycle)]
            print(f"heading {c:2d} {cycle:6s}: centre ({cx:5.1f}, {cy:5.1f}) radii ({rx:4.1f}, {ry:4.1f})")
    return out


def shadowed(img, ellipses, cycles, fw, fh, scale):
    """`img` with the shadows laid under its bodies, drawn at `scale` (the 1x ellipse, scaled).

    Only pixels the body does not already cover opaquely can change: a fully
    opaque pixel keeps its colour and its alpha exactly.
    """
    out = np.array(img.convert("RGBA"))
    cw, ch = round(fw * scale), round(fh * scale)
    rows_of = max(r.stop for r in cycles.values())
    assert out.shape[:2] == (ch * rows_of, cw * COLUMNS), f"{img.size} is not {COLUMNS} x {cw} x {ch} cells"
    # The ellipse is drawn inside one cell, so it can never reach a neighbour.
    yy, xx = np.mgrid[0:ch, 0:cw].astype(np.float32) / scale
    for (c, cycle), (cx, cy, rx, ry) in ellipses.items():
        inside = (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1).astype(np.float32)
        shade = (gaussian_filter(inside, SOFTNESS * scale) * OPACITY)[..., None]
        for r in cycles[cycle]:
            ys, xs = slice(r * ch, (r + 1) * ch), slice(c * cw, (c + 1) * cw)
            cell = out[ys, xs].astype(np.float32) / 255
            a = cell[..., 3:4]
            # Body over shadow (the shadow is black, so only alpha mixes in).
            alpha = a + shade * (1 - a)
            cell[..., :3] *= a / np.maximum(alpha, 1e-6)
            cell[..., 3:4] = alpha
            out[ys, xs] = (cell * 255 + 0.5).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def save(img, path, notes, quantise):
    """Writes the sheet, keeping its notes and adding the shadow mark."""
    info = PngImagePlugin.PngInfo()
    for key, value in {**notes, MARK: "1"}.items():
        info.add_text(key, value)
    if quantise:
        img = imagequant.quantize_pil_image(img, max_quality=95, min_quality=60)
    img.save(path, optimize=True, pnginfo=info)
    print("wrote", path.name, f"{path.stat().st_size / 1e6:.1f} MB")


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in SHEETS:
        sys.exit(f"usage: add-champ-ground-shadow.py <{'|'.join(SHEETS)}>")
    name = sys.argv[1]
    fw, fh, cycles, UP = SHEETS[name]
    ROWS = max(r.stop for r in cycles.values())
    # A rendered sheet is kept under its own name with every copy rendered; a painting carries `-repaint`.
    rendered = name.endswith("-3d")
    stem = name if rendered else f"{name}-repaint"
    path4 = ASSETS / f"{stem}@{UP}x.png"
    src = Image.open(path4)
    if MARK in getattr(src, "text", {}):
        sys.exit(f"{path4.name} already has its ground shadow")
    big = src.convert("RGBA")
    assert big.size == (fw * COLUMNS * UP, fh * ROWS * UP), big.size
    small = np.asarray(big.resize((fw * COLUMNS, fh * ROWS), Image.LANCZOS))[..., 3]
    ellipses = ellipses_of(small, fw, fh, cycles)

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import sheet_copies

    # A render keeps the colours it was rendered with: squeezing it to 256 would move every pixel.
    sheet = shadowed(big, ellipses, cycles, fw, fh, UP)
    save(sheet, OUT / path4.name, {}, quantise=not rendered)
    if rendered:
        # Every copy was rendered at its own size: shadow each where it lies, so
        # not one rendered pixel of the monster is resampled.
        for path, scale in zip(sheet_copies.copy_paths(path4), sheet_copies.copy_scales(path4)):
            copy = Image.open(path)
            notes = dict(getattr(copy, "text", {}))
            save(shadowed(copy, ellipses, cycles, fw, fh, float(scale)), OUT / path.name, notes, quantise=False)
        if OUT == ASSETS:
            sheet_copies.write_versions()
        return

    save(sheet.resize((fw * COLUMNS, fh * ROWS), Image.LANCZOS), OUT / f"{stem}.png", {}, quantise=True)
    # The Quality setting's half-size copy, from the shadowed sheet (the 1x above is the other).
    spec = importlib.util.spec_from_file_location("pack_sheet", Path(__file__).resolve().with_name("pack-sheet.py"))
    packer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(packer)
    if name in packer.PACKS and OUT == ASSETS:
        packer.pack(name)  # Korath 5 and 6: packed into the 2x sheet the game draws, with its copies
    else:
        sheet_copies.make_copies(OUT / path4.name)


if __name__ == "__main__":
    main()
