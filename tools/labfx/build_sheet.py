"""Cuts one Lab ability's painted sheet for the game from Codex sol's paintings.

    python3 -I tools/labfx/build_sheet.py art-samples/labfx/<take>/<id>/cut.json [--preview out.png]

cut.json (paths relative to the cut.json's folder):

    {
      "id": "C4", "take": "b",
      "oneLook": true,                      # all light pieces: one sheet, <id>.webp, for both looks
      "cells": [
        {"name": "whip", "job": "whip-2", "grid": [2, 2], "index": 1, "kind": "light", "gamma": 0.6},
        {"name": "fang", "job": "../../b-light", "grid": [3, 2], "index": 1, "kind": "light", "gamma": 0.6},
        {"name": "gore", "job": {"modern": "gore-m", "classic": "gore-c"}, "grid": [2, 2], "index": 0,
         "kind": "solid", "despill": false}
      ]
    }

- "light": painted white on black (sol's <job>/sheet.png); alpha from brightness, laid on in code as
  tinted paint over a dark ink copy. "gamma" under 1 makes soft strokes denser (take B uses 0.6).
- "solid": painted on flat magenta, keyed out; a Modern and a Classic painting ("job" per look).
  "despill": true for pieces with no pink of their own (dust, dirt).
- "grid" is the painting's columns x rows; "index" counts across then down from 0.
- "fit" (optional, px): the piece's longest side in its 192 px cell (176 by default).

Writes server/public/assets/fx/labfx/<take>/<id>.webp (oneLook) or <id>.modern.webp and <id>.classic.webp,
cells of 192 px in the order given, 6 across at most, and prints the sheet's TypeScript (cells, columns,
reach) to paste into web/src/game/attack/labFx/abilities/<id>.ts. Reach: the farthest pixel with alpha over
8 from the cell's middle, as a share of half the cell (the larger of the two looks).
With --preview, also writes the sheet over a mid-grey and a grass-green ground, for checking by eye.

The sol paintings (sheet.png) are not kept in git (art-samples/.gitignore): only the webp the game uses is.
"""
import json
import math
import os
import subprocess
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WT = os.path.abspath(os.path.join(HERE, "..", ".."))
CELL = 192
FIT = 176
MAX_COLS = 6


def artlib():
    """The game-art skill's helpers (magenta keying), from the main checkout's .claude folder."""
    common = subprocess.run(["git", "-C", WT, "rev-parse", "--git-common-dir"], capture_output=True, text=True).stdout.strip()
    main = os.path.dirname(os.path.abspath(os.path.join(WT, common)))
    sys.path.insert(0, os.environ.get("GAME_ART_SCRIPTS", os.path.join(main, ".claude/skills/game-art/scripts")))
    import artlib as lib  # noqa: E402

    return lib


def grid_cell(sheet, cols, rows, index):
    w, h = sheet.width // cols, sheet.height // rows
    c, r = index % cols, index // cols
    return sheet.crop((c * w, r * h, (c + 1) * w, (r + 1) * h))


def fit(piece, size):
    box = piece.getbbox()
    if not box:
        return Image.new("RGBA", (CELL, CELL))
    piece = piece.crop(box)
    z = min(size / piece.width, size / piece.height)
    piece = piece.resize((max(1, round(piece.width * z)), max(1, round(piece.height * z))), Image.LANCZOS)
    out = Image.new("RGBA", (CELL, CELL))
    out.alpha_composite(piece, ((CELL - piece.width) // 2, (CELL - piece.height) // 2))
    return out


def light(path, cols, rows, index, gamma):
    c = grid_cell(Image.open(path).convert("RGB"), cols, rows, index)
    grey = c.convert("L")
    # Black is see-through; the faint haze Codex leaves on the ground is dropped.
    alpha = grey.point(lambda v: 0 if v < 12 else round(255 * (min(255, (v - 12) * 1.08) / 255) ** gamma))
    white = Image.new("RGBA", c.size, (255, 255, 255, 0))
    white.putalpha(alpha)
    return white


def solid(lib, path, cols, rows, index, despill):
    sheet = lib.key(Image.open(path), connected=True)
    return lib.clean(grid_cell(sheet, cols, rows, index), despill=despill)


def reach(tile):
    px = tile.getchannel("A").load()
    best = 0.0
    for y in range(CELL):
        for x in range(CELL):
            if px[x, y] > 8:
                best = max(best, math.hypot(x + 0.5 - CELL / 2, y + 0.5 - CELL / 2))
    return best / (CELL / 2)


def main():
    spec_path = os.path.abspath(sys.argv[1])
    preview = sys.argv[sys.argv.index("--preview") + 1] if "--preview" in sys.argv else None
    spec = json.load(open(spec_path))
    base = os.path.dirname(spec_path)
    looks = ["one"] if spec.get("oneLook") else ["modern", "classic"]
    lib = None
    tiles = {look: [] for look in looks}
    for cell in spec["cells"]:
        cols, rows = cell["grid"]
        for look in looks:
            job = cell["job"][look if look != "one" else "modern"] if isinstance(cell["job"], dict) else cell["job"]
            path = os.path.join(base, job, "sheet.png")
            if cell["kind"] == "light":
                piece = light(path, cols, rows, cell["index"], cell.get("gamma", 1.0))
            else:
                lib = lib or artlib()
                piece = solid(lib, path, cols, rows, cell["index"], cell.get("despill", False))
            tiles[look].append(fit(piece, cell.get("fit", FIT)))
    n = len(spec["cells"])
    columns = min(MAX_COLS, n)
    out_dir = os.path.join(WT, "server/public/assets/fx/labfx", spec["take"])
    os.makedirs(out_dir, exist_ok=True)
    reaches = [0.0] * n
    for look, row in tiles.items():
        atlas = Image.new("RGBA", (columns * CELL, (n + columns - 1) // columns * CELL))
        for i, tile in enumerate(row):
            atlas.alpha_composite(tile, ((i % columns) * CELL, (i // columns) * CELL))
            reaches[i] = max(reaches[i], reach(tile))
        name = f"{spec['id']}.webp" if look == "one" else f"{spec['id']}.{look}.webp"
        out = os.path.join(out_dir, name)
        atlas.save(out, "WEBP", quality=90, method=6, exact=True)
        print(out, atlas.size, os.path.getsize(out), "bytes")
        if preview:
            for ground, suffix in (((96, 96, 96, 255), "grey"), ((88, 128, 56, 255), "grass")):
                bg = Image.new("RGBA", atlas.size, ground)
                bg.alpha_composite(atlas)
                stem, ext = os.path.splitext(preview)
                bg.convert("RGB").save(f"{stem}-{look}-{suffix}{ext}")
    names = [cell["name"] for cell in spec["cells"]]
    print("\n  sheet: {")
    print(f"    cells: [{', '.join(json.dumps(x) for x in names)}],")
    print(f"    columns: {columns},")
    if spec.get("oneLook"):
        print("    oneLook: true,")
    print("    reach: { " + ", ".join(f"{x}: {r:.3f}" for x, r in zip(names, reaches)) + " },")
    print("  },")


if __name__ == "__main__":
    main()
