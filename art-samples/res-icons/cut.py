"""Cuts a 2x2 Codex sheet into the four trial icons.

python3 -I cut.py <job folder> <set 1|2|3> <modern|classic> [--sat 0.9] [--gamma 1.1]
Writes <job>/cut/<key>.png (tight cut-out) and web/public/ui/resicons/d<set>-<look>-<key>.webp:
256 x 168 (twice the icon crop 128 x 84), the object fitted with a 4 px margin, centred.
"""
import argparse
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402

W = Path(__file__).resolve().parents[2]
OUT = W / "web/public/ui/resicons"
KEYS = ("r1", "r2", "r3", "r4")
BOX = (256, 168)
MARGIN = 4

ap = argparse.ArgumentParser()
ap.add_argument("job")
ap.add_argument("set")
ap.add_argument("look")
ap.add_argument("--sat", type=float, default=1.0)
ap.add_argument("--gamma", type=float, default=1.0)
ap.add_argument("--sheet", default="sheet.png")
a = ap.parse_args()

job = Path(a.job)
sheet = Image.open(job / a.sheet).convert("RGBA")
(job / "cut").mkdir(exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
for key, cell in zip(KEYS, artlib.cells(sheet, 2, 2)):
    # Putty is purple: no despill there, or its own colour would be pulled toward grey.
    im = artlib.clean(artlib.key(cell, connected=True), despill=key != "r3")
    im = artlib.largest_blob_only(im, min_share=0.01)
    if a.gamma != 1.0:
        im = artlib.gamma(im, a.gamma)
    if a.sat != 1.0:
        im = artlib.saturate(im, a.sat)
    im = im.crop(im.getbbox())
    im.save(job / "cut" / f"{key}.png")
    s = min((BOX[0] - 2 * MARGIN) / im.width, (BOX[1] - 2 * MARGIN) / im.height)
    fit = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    box = Image.new("RGBA", BOX, (0, 0, 0, 0))
    box.alpha_composite(fit, ((BOX[0] - fit.width) // 2, (BOX[1] - fit.height) // 2))
    dest = OUT / f"d{a.set}-{a.look}-{key}.webp"
    box.save(dest, "WEBP", lossless=True)
    print(dest, im.size, "->", fit.size)
