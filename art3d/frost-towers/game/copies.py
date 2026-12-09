"""copies.py : the Low and Medium Quality copies (@1x, @1.5x) of the frost defences' @2x pictures, made by the game's
own `web/tools/building-copies/make_copies.py` (same shrink, same cell-by-cell strips). Their rows are not in the game's
tables yet, so `list-art.ts` cannot list them; once they are wired, re-running list-art.ts + make_copies.py writes the
same files and adds them to `buildingArtCopiesData.ts`.

    uv run --no-project --with pillow python -I copies.py
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "web/tools/building-copies"))
import make_copies as M  # noqa: E402

for rows_file in sorted((HERE / "rows").glob("*.jsonl")):
    name = rows_file.stem
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    for line in rows_file.read_text().splitlines():
        r = json.loads(line)
        pics = [(r["top"][0], None)]
        if "body" in r:
            pics.append((r["body"][0], None))
        if "anim" in r:
            pics.append((r["anim"][0], (r["anim"][3], r["anim"][4])))
        if "turret" in r:
            pics.append((r["turret"]["body"][0], None))
            pics.append((r["turret"]["strip"][0], (r["turret"]["strip"][3], r["turret"]["strip"][4])))
        if "fire" in r:
            pics.append((r["fire"]["strip"][0], (r["fire"]["strip"][3], r["fire"]["strip"][4])))
        for file, cell in pics:
            use = {"strips": [{"w": cell[0], "h": cell[1]}] if cell else [], "frames": [], "whole": False}
            M.one((f"assets/buildings/{name}/{file}", use))
            print(name, file, "1.5x" if M.medium_ok(use) else "1x only")
