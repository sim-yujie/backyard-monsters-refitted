"""Cuts a Codex 2x2 concept sheet (flat magenta) into transparent pictures, sized like the real building.

    python3 tools/cut.py <job> <name,name,name,name> <in-game width> [--widths a,b,c,d] [--sheet file.png] [--gamma G]

Cells are A top-left, B top-right, C bottom-left, D bottom-right. Writes cut/<name>.png (Codex resolution,
trimmed) and cut/<name>.game@2x.png (each piece scaled so its visible width is the in-game width, at 2x).
Widths: Town Hall takes 156 (real Town Hall 8-10: 154-164 wide), Silo 70 (real silo 70), Throne see make.sh.
A name of '-' skips that cell. Uses the game-art skill's keyer (artlib.key / clean). --gamma > 1 darkens
(Classic tone match), applied after the cut.
"""
import argparse
import os
import sys

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402
from PIL import Image  # noqa: E402

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("job")
    ap.add_argument("names")
    ap.add_argument("width", type=int)
    ap.add_argument("--widths")
    ap.add_argument("--sheet")
    ap.add_argument("--gamma", type=float, default=1.0)
    ap.add_argument("--cols", type=int, default=2)
    ap.add_argument("--rows", type=int, default=2)
    a = ap.parse_args()
    d = os.path.join(HERE, "jobs", a.job)
    src = a.sheet or next(os.path.join(d, f) for f in sorted(os.listdir(d)) if f.endswith(".png"))
    sheet = artlib.key(Image.open(src))
    names = a.names.split(",")
    widths = [int(x) for x in a.widths.split(",")] if a.widths else [a.width] * len(names)
    out = os.path.join(HERE, "cut")
    os.makedirs(out, exist_ok=True)
    for name, w, cell in zip(names, widths, artlib.cells(sheet, a.cols, a.rows)):
        if name == "-":
            continue
        c = artlib.clean(cell, 40)
        c = artlib.largest_blob_only(c, 0.004)
        box = c.getchannel("A").getbbox()
        c = c.crop(box)
        if a.gamma != 1.0:
            c = artlib.gamma(c, a.gamma)
        c.save(os.path.join(out, f"{name}.png"))
        g = artlib.clean(artlib.scale(c, w * 2 / c.width), 24)
        g.save(os.path.join(out, f"{name}.game@2x.png"))
        print(f"{name}: cell box {box}, in-game {g.width / 2:.0f}x{g.height / 2:.0f}, stats {artlib.stats(artlib.scale(g, 0.5))}")


if __name__ == "__main__":
    main()
