"""Packs the Goo Jam's four painted pieces (three caps, one puddle) into one sheet a look.

    python3 web/tools/goo-jam/make_sheet.py <folder with cap1..3.full.png, puddle.full.png> <out.webp>

Each piece is fitted into a 200 x 200 cell: a cap stands at the top, the puddle in the
middle (`web/src/game/attack/jamFx.ts` JAM_CELL, JAM_CAPS).
"""
import sys

from PIL import Image

CELL = 200
folder, out = sys.argv[1:3]
sheet = Image.new("RGBA", (CELL * 4, CELL))
for at, name in enumerate(("cap1", "cap2", "cap3", "puddle")):
    piece = Image.open(f"{folder}/{name}.full.png").convert("RGBA")
    scale = min((CELL - 4) / piece.width, (CELL - 4) / piece.height)
    piece = piece.resize((round(piece.width * scale), round(piece.height * scale)), Image.LANCZOS)
    y = 2 if name != "puddle" else (CELL - piece.height) // 2
    sheet.alpha_composite(piece, (at * CELL + (CELL - piece.width) // 2, y))
sheet.save(out, "WEBP", quality=90, method=6, exact=False)
