"""
Gobbard's (IC9) monster card, both looks, from one Codex sol painting.

Usage (from the repo root; needs pillow and numpy, e.g. `uv run --with numpy --with pillow python ...`):

    python art-samples/gobbard-card/make.py [--out-web DIR] [--out-server DIR]

Reads, next to this file:

    IC9-new2.png   the card painting, 3:2 on the painted grey ground, as the
                   other monsters' sources for web/tools/gen-portraits.py
    IC9-cut.png    the same painting with the ground and shadow turned flat
                   magenta (#FF00FF), for the Classic cut-out

Writes, as the other Inferno monsters have them:

    web/public/portraits/IC9.webp                    Modern card, 360x240
    web/public/portraits/IC9-icon.webp               Modern icon, 112 square
    server/public/assets/monsters/IC9-portrait.jpg   Classic card, 180x120
    server/public/assets/monsters/IC9-small.png      Classic icon, 45x40,
                                                     cut out, no ground
"""

from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]

spec = importlib.util.spec_from_file_location("gen_portraits", REPO / "web" / "tools" / "gen-portraits.py")
gen = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(gen)

CLASSIC_CARD = (180, 120)
CLASSIC_SMALL = (45, 40)


def magenta_alpha(rgb: np.ndarray) -> np.ndarray:
    """Alpha from a magenta ground: 0 on magenta, 1 well away from it, soft between."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # How magenta a pixel is: red and blue high, green low.
    key = np.clip((np.minimum(r, b) - g) / 255.0, 0, 1)
    alpha = np.clip(1.0 - (key - 0.25) / 0.45, 0, 1)
    return alpha


def despill(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Takes the magenta cast off the edge pixels: what red and blue share above green."""
    out = rgb.copy()
    edge = alpha < 0.999
    spill = np.clip(np.minimum(out[..., 0], out[..., 2]) - out[..., 1], 0, None) * edge
    out[..., 0] -= spill
    out[..., 2] -= spill
    return out


def classic_small(cut: Image.Image) -> Image.Image:
    """The creature alone, trimmed and fitted into 45x40 as the Flash small icons are (touching two edges)."""
    rgb = np.asarray(cut.convert("RGB"), dtype=float)
    alpha = magenta_alpha(rgb)
    rgb = despill(rgb, alpha)
    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    # Shrink a little alpha fringe, then trim to the creature.
    a = img.getchannel("A").filter(ImageFilter.MinFilter(3))
    img.putalpha(a)
    box = a.point(lambda v: 255 if v > 40 else 0).getbbox() or (0, 0, img.width, img.height)
    creature = img.crop(box)
    scale = min(CLASSIC_SMALL[0] / creature.width, CLASSIC_SMALL[1] / creature.height)
    size = (max(1, round(creature.width * scale)), max(1, round(creature.height * scale)))
    # Premultiplied resize so no dark or magenta halo comes back.
    pre = np.asarray(creature, dtype=float)
    pre[..., :3] *= pre[..., 3:4] / 255.0
    small = Image.fromarray(pre.astype(np.uint8), "RGBA").resize(size, Image.LANCZOS)
    arr = np.asarray(small, dtype=float)
    a2 = arr[..., 3:4]
    arr[..., :3] = np.where(a2 > 0, arr[..., :3] * 255.0 / np.maximum(a2, 1), 0)
    small = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    small = small.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=2))
    out = Image.new("RGBA", CLASSIC_SMALL, (0, 0, 0, 0))
    out.paste(small, ((CLASSIC_SMALL[0] - size[0]) // 2, (CLASSIC_SMALL[1] - size[1]) // 2), small)
    return out


def icon_square(painting: Image.Image) -> Image.Image:
    """gen-portraits' icon square, but for a creature wider than the painting is tall.

    Gobbard fills the card's width as IC1-IC8 do, so a square round him is taller than the painting:
    the plain grey ground is carried up above the painting (its top rows repeated) so the whole creature
    fits, as the other Inferno icons show their whole creature.
    """
    left, top, right, bottom = gen.creature_box(painting)
    side = min(round(max(right - left, bottom - top) * 1.06), painting.width)
    if side <= painting.height:
        return gen.icon_crop(painting)
    extra = side - painting.height
    rgb = np.asarray(painting.convert("RGB"))
    band = rgb[:24].mean(axis=0, keepdims=True).astype(np.uint8)  # the ground's colour along the top, per column
    tall = Image.fromarray(np.concatenate([np.repeat(band, extra, axis=0), rgb], axis=0), "RGB")
    cx = (left + right) / 2
    x = int(min(max(cx - side / 2, 0), painting.width - side))
    return tall.crop((x, 0, x + side, side))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-web", type=Path, default=REPO / "web" / "public" / "portraits")
    parser.add_argument("--out-server", type=Path, default=REPO / "server" / "public" / "assets" / "monsters")
    parser.add_argument("--painting", type=Path, default=HERE / "IC9-new2.png")
    parser.add_argument("--cut", type=Path, default=HERE / "IC9-cut.png")
    args = parser.parse_args()

    painting = Image.open(args.painting).convert("RGB")
    args.out_web.mkdir(parents=True, exist_ok=True)
    args.out_server.mkdir(parents=True, exist_ok=True)

    # Modern: exactly as web/tools/gen-portraits.py makes IC1-IC8.
    ImageOps.fit(painting, gen.CARD, Image.LANCZOS).save(args.out_web / "IC9.webp", "WEBP", **gen.WEBP)
    icon_square(painting).resize((gen.ICON, gen.ICON), Image.LANCZOS).save(args.out_web / "IC9-icon.webp", "WEBP", **gen.WEBP)

    # Classic: the Flash cards are 180x120 JPEGs of the same kind of painting, crisper at that size.
    card = ImageOps.fit(painting, CLASSIC_CARD, Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=0.8, percent=45, threshold=2))
    card.save(args.out_server / "IC9-portrait.jpg", "JPEG", quality=95, subsampling=0, optimize=True)
    if args.cut.exists():
        classic_small(Image.open(args.cut)).save(args.out_server / "IC9-small.png", optimize=True)
    else:
        print(f"no {args.cut.name}: IC9-small.png left as it is")
    for path in (args.out_web / "IC9.webp", args.out_web / "IC9-icon.webp", args.out_server / "IC9-portrait.jpg", args.out_server / "IC9-small.png"):
        if path.exists():
            print(f"{path}  {Image.open(path).size}  {path.stat().st_size} B")


if __name__ == "__main__":
    main()
