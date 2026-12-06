"""Daydream's bubble pictures (web/public/ui/daydream/) from the cut takes in large/.

usage (from this folder): uv run --no-project --with numpy --with scipy --with pillow python -I make.py [take,take,...]
Writes daydream-<take>-<side>.webp for sides 48, 96 and 144 (1x, 2x and 3x of the dock picture's
45 px), each fitted, centred and sharpened as web/tools/game-icons/make.py does.
"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "web" / "tools" / "game-icons"))
from make import fit  # noqa: E402

TAKES = ["moon", "dreamer", "dusk"]
SIDES = (48, 96, 144)
OUT = REPO / "web" / "public" / "ui" / "daydream"


def main(takes=TAKES):
    from PIL import Image

    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for take in takes:
        im = Image.open(HERE / "large" / f"{take}.png").convert("RGBA")
        for side in SIDES:
            path = OUT / f"daydream-{take}-{side}.webp"
            fit(im, side, 1).save(path, "WEBP", quality=90, alpha_quality=100, method=6)
            total += path.stat().st_size
    print(f"{len(takes)} takes x {len(SIDES)} sides, {total / 1024:.1f} KB")


if __name__ == "__main__":
    main(*([sys.argv[1].split(",")] if len(sys.argv) > 1 else []))
