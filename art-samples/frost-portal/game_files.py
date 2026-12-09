"""Game files for the Frostmaw portal takes: cut-<look>/<take>@2x.png -> top.<take>.<look>@2x.webp, and the art rows.
Run from this folder: python3 game_files.py modern|classic"""
import sys
from pathlib import Path
from PIL import Image

look = sys.argv[1]
src = Path(f"cut-{'m' if look == 'modern' else 'c'}")
out = Path(__file__).resolve().parents[2] / "server/public/assets/buildings/frostportal"
out.mkdir(parents=True, exist_ok=True)
SINK = 22  # 1x px of the picture's foot below the spot: the base's front edge comes towards the viewer
for take in "abcd":
    im = Image.open(src / f"{take}@2x.png").convert("RGBA")
    w, h = im.size
    if w % 2:
        im = im.crop((0, 0, w - 1, h)); w -= 1
    if h % 2:
        im = im.crop((0, 0, w, h - 1)); h -= 1
    name = f"top.{take}.{look}@2x.webp"
    im.save(out / name, "WEBP", quality=90, method=6)
    print(f'{take}: {{ file: "{name}", x: {-(w // 4)}, y: {-(h // 2) + SINK} }},  # {w // 2}x{h // 2}')
