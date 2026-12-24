"""Frost copies of 3D sheets: the frost tribe's own recolour (`web/tools/frost-kit`), cell for cell.

`python frost.py [<monster> ...]` writes server/public/assets/monsters/frost/<sheet> for the eight frost monsters."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "web/tools/frost-kit"))
from frost_sheets import MON, OUT, write  # noqa: E402

FROST = ["pokey", "eye-ra", "ichi", "fang", "brain", "crabatron", "teratorn", "vorg"]
for name in sys.argv[1:] or FROST:
    for suffix, scale in (("@4x", 4), ("@2x", 2), ("", 1)):
        sheet = f"{name}-3d{suffix}.png"
        write(MON / sheet, OUT / sheet, scale, True)
