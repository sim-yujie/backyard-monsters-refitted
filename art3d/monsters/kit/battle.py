"""Battle sheets: the finished 3D sheets without their idle rows, as big on the graphics card as the paintings.

`python battle.py` makes all, `python battle.py zafreeti ...` some: <output>-battle{@4x,@2x,}.png beside each
installed sheet in server/public/assets/monsters (and in frost/ where there is a frost copy).
The rows left are pixel for pixel the same. `--dry` only prints the sizes."""
import json
import sys
from pathlib import Path

from PIL import Image

KIT = Path(__file__).resolve().parent
ASSETS = KIT.parents[2] / "server/public/assets/monsters"
IDLE = 8
args = [a for a in sys.argv[1:] if a != "--dry"]
dry = "--dry" in sys.argv
layouts = json.loads((KIT / "layouts.json").read_text())
full = lean = 0
for spec in sorted(KIT.parent.glob("*/monster.json")):
    if args and spec.parent.name not in args:
        continue
    job = json.loads(spec.read_text())
    cell = layouts[job["id"]]["cellH"]
    for folder in (ASSETS, ASSETS / "frost"):
        for suffix, scale in (("@4x", 4), ("@2x", 2), ("", 1)):
            source = folder / f"{job['output']}{suffix}.png"
            if not source.exists():
                continue
            sheet = Image.open(source)
            kept = sheet.crop((0, 0, sheet.width, sheet.height - IDLE * cell * scale))
            if folder == ASSETS and scale == 2:
                full, lean = full + sheet.width * sheet.height * 16 / 3e6, lean + kept.width * kept.height * 16 / 3e6
                print(f"{job['output']:20} {sheet.size} -> {kept.size}")
            if not dry:
                extra = {"transparency": sheet.info["transparency"]} if "transparency" in sheet.info else {}
                kept.save(source.with_name(f"{job['output']}-battle{suffix}.png"), optimize=True, **extra)
print(f"graphics memory at 2x, all together: {full:.0f} MB -> {lean:.0f} MB")
