"""cut.py <sheet.png> <out folder> [cols rows]: keys sol's magenta sheet and cuts each cell to its visible pixels
(full size), as r<row>c<col>.png. Run with ~/.cache/bymr-art-venv/bin/python -I."""
import sys
from pathlib import Path
sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib as A
from PIL import Image

sheet, out = Path(sys.argv[1]), Path(sys.argv[2])
cols, rows = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (3, 3)
out.mkdir(parents=True, exist_ok=True)
im = A.key(Image.open(sheet).convert("RGBA"))
for n, c in enumerate(A.cells(im, cols, rows)):
    c = A.largest_blob_only(A.clean(c), 0.01)
    bb = c.getbbox()
    c = c.crop(bb)
    name = f"r{n // cols + 1}c{n % cols + 1}.png"
    c.save(out / name)
    print(name, c.size)
