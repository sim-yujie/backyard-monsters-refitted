"""Cuts a Codex sheet of equal cells (flat magenta) into transparent, trimmed pictures at Codex resolution.

    python3 tools/cut3.py <job> <name,name,name> [--cols 3 --rows 1] [--min-share 0.004] [--gamma G]

Writes cut/<name>.png for each cell ('-' skips one), cut/<name>.box.json (where the trimmed picture sat in
its cell: left, top, right, bottom in Codex px, to place a damaged look where the intact one beside it stood) and prints each piece's size and tone
(brightness / saturation / darkest 5 %, at in-game size for a picture `--width` px wide when given).
Uses the game-art skill's keyer (artlib.key / clean). Small detached pieces (rubble) are kept unless
smaller than --min-share of the biggest piece.
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402
from PIL import Image  # noqa: E402

HERE = Path(__file__).resolve().parents[1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("job")
    ap.add_argument("names")
    ap.add_argument("--cols", type=int, default=3)
    ap.add_argument("--rows", type=int, default=1)
    ap.add_argument("--min-share", type=float, default=0.004)
    ap.add_argument("--gamma", type=float, default=1.0)
    ap.add_argument("--width", type=int, default=0, help="in-game width for the tone numbers")
    a = ap.parse_args()
    sheet = artlib.key(Image.open(HERE / "jobs" / a.job / f"{a.job}.png"))
    out = HERE / "cut"
    out.mkdir(exist_ok=True)
    for name, cell in zip(a.names.split(","), artlib.cells(sheet, a.cols, a.rows)):
        if name == "-":
            continue
        c = artlib.largest_blob_only(artlib.clean(cell, 40), a.min_share)
        box = c.getchannel("A").getbbox()
        c = c.crop(box)
        (out / f"{name}.box.json").write_text(json.dumps(list(box)) + "\n")
        if a.gamma != 1.0:
            c = artlib.gamma(c, a.gamma)
        c.save(out / f"{name}.png")
        tone = artlib.stats(artlib.scale(c, a.width / c.width)) if a.width else ""
        print(f"{name}: {c.width}x{c.height} {tone}")


if __name__ == "__main__":
    main()
