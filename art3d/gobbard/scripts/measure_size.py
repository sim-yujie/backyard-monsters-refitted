"""Gobbard's body size at 1x against Grokus, Sabnox and King Wormzer (the game's Modern Inferno sheets).

Usage (from art3d/gobbard/):
  python3 scripts/measure_size.py                                   # the three Inferno monsters only
  python3 scripts/measure_size.py <sheet@4x.png> <cellW1x> <cellH1x> <columns> [row]
      e.g. sheets/game/gobbard-anim@4x.png 64 56 30 0
           sheets/gobbard-L1-idle@4x.png 88 88 16 0   (the round 2 16-heading sheet)

Body = pixels with alpha > 128 (the baked ground shadows of the Inferno sheets stay below ~96, so they do not
count). Measured on the @4x sheet and divided by 4 (1x pixels). Prints, per monster, the box at the front-left
heading (30 headings: column 11, 132 deg; 16 headings: column 4, 135 deg), the largest box over all headings and
the mean body area over all headings. Gobbard's target (owner 13 Dec 2026: "make it smaller"): about King
Wormzer's size and never bigger than the largest of the three.
"""
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None

HERE = Path(__file__).resolve().parent.parent
ASSETS = HERE.parents[1] / "server" / "public" / "assets" / "monsters"
INFERNO = {"grokus": (68, 51), "sabnox": (58, 48), "kingwormzer": (68, 56)}


def body_box(cell):
    mask = cell.getchannel("A").point(lambda v: 255 if v > 128 else 0)
    box = mask.getbbox()
    if not box:
        return 0.0, 0.0, 0.0
    return (box[2] - box[0]) / 4, (box[3] - box[1]) / 4, mask.histogram()[255] / 16


def measure(name, path, w1, h1, columns, row=0):
    sheet = Image.open(path).convert("RGBA")
    w, h = w1 * 4, h1 * 4
    boxes = [body_box(sheet.crop((c * w, row * h, (c + 1) * w, (row + 1) * h))) for c in range(columns)]
    front = 11 if columns == 30 else 4 if columns == 16 else 0
    fw, fh, _ = boxes[front]
    mw = max(b[0] for b in boxes)
    mh = max(b[1] for b in boxes)
    area = sum(b[2] for b in boxes) / columns
    print(f"{name:14} front-left (col {front:2}) {fw:5.1f} x {fh:4.1f}   largest {mw:5.1f} x {mh:4.1f}   mean area {area:6.0f} px")
    return dict(front=(fw, fh), largest=(mw, mh), area=area)


def main():
    for name, (w1, h1) in INFERNO.items():
        measure(name, ASSETS / f"{name}-anim@4x.png", w1, h1, 30)
    if len(sys.argv) >= 5:
        path, w1, h1, cols = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
        row = int(sys.argv[5]) if len(sys.argv) > 5 else 0
        measure("gobbard", path, w1, h1, cols, row)


if __name__ == "__main__":
    main()
