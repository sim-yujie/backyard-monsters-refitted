#!/usr/bin/env python3
"""Packs neon's Krampus ice spike pieces into the game's sheets (krampus-ridge, 2 Dec 2026).

Reads art-samples/krampus-spikes-3d/out/pieces/ (manifest.json, rgba/, black/: rendered at 4 px per game px) and
writes, in the repo:
  server/public/assets/fx/krampusspikes/ridge.modern.webp        High   (2 atlas px per game px for crisp pieces,
                                                                        1 for soft ones: crack, mist, glow)
  server/public/assets/fx/krampusspikes/ridge.modern@0.5x.webp   Medium (half of High)
  server/public/assets/fx/krampusspikes/ridge.modern@0.25x.webp  Low    (a quarter)
  web/src/game/attack/krampusSpikes/spikesAtlas.json             cells in High px: [x, y, w, h, pivotX, pivotY, k],
                                                                        k = game px per High px
Cells are named <piece>_<frame> (normal blend) and <piece>_<frame>.b (on-black copy, for added light: its alpha is
taken from its brightness so it packs beside the others). Every cell sits on a multiple of 4 with a 4 px gutter, so
the Medium and Low copies frame exactly the same cells.

Usage: python3 art-samples/krampus-ridge/tools/build_atlas.py [--repo <worktree>] [--sheet out/sheet.png]
"""
import argparse
import json
from pathlib import Path

from PIL import Image

RENDER_PER_GAME = 4
# atlas px per game px at High, by piece family (the rest: 2)
SOFT = {"crack": 1, "mist": 1, "glow": 1}
GUTTER = 4
MAX_W = 1024


def density(name: str) -> float:
    return SOFT.get(name.split("_")[0], 2)


def from_black(im: Image.Image) -> Image.Image:
    """An on-black render as straight-alpha RGBA: alpha = brightness, colour = colour / alpha."""
    rgb = im.convert("RGB")
    px = rgb.load()
    out = Image.new("RGBA", rgb.size)
    po = out.load()
    w, h = rgb.size
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            a = max(r, g, b)
            if a <= 2:
                po[x, y] = (0, 0, 0, 0)
            else:
                po[x, y] = (min(255, r * 255 // a), min(255, g * 255 // a), min(255, b * 255 // a), a)
    return out


def up4(v: int) -> int:
    return (v + 3) // 4 * 4


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=str(Path(__file__).resolve().parents[3]))
    ap.add_argument("--sheet", default="")
    args = ap.parse_args()
    repo = Path(args.repo)
    src = repo / "art-samples/krampus-spikes-3d/out/pieces"
    manifest = json.loads((src / "manifest.json").read_text())
    cells = []  # (name, image, pivot, k)
    for piece, info in sorted(manifest["pieces"].items()):
        d = density(piece)
        f = d / RENDER_PER_GAME
        pw, ph = info["pivot"]
        for frame in range(info["frames"]):
            for copy in info["copies"]:
                path = src / copy / f"{piece}_{frame}.png"
                im = Image.open(path)
                im = from_black(im) if copy == "black" else im.convert("RGBA")
                # scale first (keeps the pivot exact), then trim to what shows
                size = (max(1, round(im.width * f)), max(1, round(im.height * f)))
                im = im.resize(size, Image.LANCZOS)
                box = im.getchannel("A").point(lambda a: 255 if a > 2 else 0).getbbox()
                if box is None:
                    box = (0, 0, 1, 1)
                im = im.crop(box)
                pivot = (pw * f - box[0], ph * f - box[1])
                name = f"{piece}_{frame}" + (".b" if copy == "black" else "")
                cells.append((name, im, pivot, 1 / d))
    # shelf pack, tallest first
    order = sorted(cells, key=lambda c: (-up4(c[1].height), -c[1].width))
    placed = {}
    x = y = shelf = 0
    for name, im, pivot, k in order:
        w = up4(im.width) + GUTTER
        h = up4(im.height) + GUTTER
        if x + w > MAX_W:
            x = 0
            y += shelf
            shelf = 0
        placed[name] = (x, y, im, pivot, k)
        x += w
        shelf = max(shelf, h)
    height = up4(y + shelf)
    width = MAX_W
    sheet = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    out_cells = {}
    for name, (cx, cy, im, pivot, k) in sorted(placed.items()):
        sheet.paste(im, (cx, cy))
        out_cells[name] = [cx, cy, im.width, im.height, round(pivot[0], 1), round(pivot[1], 1), k]
    fx = repo / "server/public/assets/fx/krampusspikes"
    fx.mkdir(parents=True, exist_ok=True)
    sheet.save(fx / "ridge.modern.webp", "WEBP", quality=88, method=6)
    sheet.resize((width // 2, height // 2), Image.LANCZOS).save(fx / "ridge.modern@0.5x.webp", "WEBP", quality=88, method=6)
    sheet.resize((width // 4, height // 4), Image.LANCZOS).save(fx / "ridge.modern@0.25x.webp", "WEBP", quality=90, method=6)
    atlas = {"size": [width, height], "cells": out_cells}
    (repo / "web/src/game/attack/krampusSpikes/spikesAtlas.json").write_text(json.dumps(atlas, indent=0) + "\n")
    if args.sheet:
        grey = Image.new("RGBA", sheet.size, (90, 90, 90, 255))
        grey.alpha_composite(sheet)
        grey.save(args.sheet)
    for q in ("ridge.modern.webp", "ridge.modern@0.5x.webp", "ridge.modern@0.25x.webp"):
        p = fx / q
        w, h = Image.open(p).size
        print(f"{q}: {w}x{h}, {p.stat().st_size // 1024} KB, GPU {w * h * 4 * 4 // 3 // 1024} KB with mipmaps")
    print(f"{len(out_cells)} cells")


if __name__ == "__main__":
    main()
