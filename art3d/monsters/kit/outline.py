"""Silhouette step: the 3D outline laid over the painted sprite at eight headings.

`python outline.py ../<monster> [rows]` writes work/<output>/outline.png (painting dimmed, its outline yellow, ours red) and prints for
each heading the overlap, height and mass against the painting. Do this with the blocked-out model, before any detail.
"""
import argparse

import numpy as np
from PIL import Image, ImageFilter

from common import Monster


def body(cell):
    return cell.getchannel("A").point(lambda a: 255 if a > 150 else 0)


def height(mask):
    box = mask.getbbox()
    return box[3] - box[1] if box else 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("monster")
    parser.add_argument("rows", nargs="?", default="")
    args = parser.parse_args()
    m = Monster(args.monster)
    hit = m.layout["animations"]["attack"]["first"] + m.layout["strikeFrame"]
    rows = [int(r) for r in args.rows.split(",")] if args.rows else [0, hit]
    columns = [round(i*m.dirs/8) % m.dirs for i in range(8)]
    names = ("side R", "", "front", "", "side L", "", "rear", "")
    with Image.open(m.sheet(4)) as a, Image.open(m.sheet(4, True)) as b:
        ours, painted = a.convert("RGBA"), b.convert("RGBA")
    w, h = m.w*4, m.h*4
    board = Image.new("RGB", (8*w, len(rows)*h), (92, 134, 48))
    low = []
    for y, r in enumerate(rows):
        for x, c in enumerate(columns):
            new, old = m.crop(ours, 4, r, c), m.crop(painted, 4, r, c, True)
            one, two = body(new), body(old)
            dim = old.copy()
            dim.putalpha(old.getchannel("A").point(lambda v: v*2//5))
            board.paste(dim, (x*w, y*h), dim)
            for mask, colour in ((two, (255, 225, 40)), (one, (235, 30, 30))):
                edge = Image.fromarray(np.asarray(mask) - np.asarray(mask.filter(ImageFilter.MinFilter(5))))
                board.paste(colour, (x*w, y*h), edge)
            p, q = np.asarray(one) > 0, np.asarray(two) > 0
            iou = (p & q).sum() / max(1, (p | q).sum())
            tall, mass = height(one)/max(1, height(two)), p.sum()/max(1, q.sum())
            flag = iou < .62 or not .87 <= tall <= 1.15 or not .8 <= mass <= 1.25
            if flag:
                low.append((r, c))
            print(f"row {r:2} column {c:2} {names[x]:7} overlap {iou*100:3.0f}%  height {tall*100:4.0f}%  mass {mass*100:4.0f}%{'  <- look' if flag else ''}")
    board.save(m.work / "outline.png")
    print(f"OUTLINE {'OK' if not low else 'LOOK AT ' + ' '.join(f'r{r}c{c}' for r, c in low)}  {m.work / 'outline.png'}")


if __name__ == "__main__":
    main()
