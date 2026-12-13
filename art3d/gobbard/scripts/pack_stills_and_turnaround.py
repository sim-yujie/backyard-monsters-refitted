#!/usr/bin/env python3
"""Downsample 4x stills to 1x, stitch turnaround-8.png & turnaround-8@1x.png,
report exact 1x visible body dimensions, and build self-inspection contact strips in work/.
Zero image modification/overpainting — strictly clean LANCZOS scaling and grid layout.
"""
import glob
import os
import sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
REVIEW = os.path.join(BASE, "review")
WORK = os.path.join(BASE, "work")
REPO = os.path.abspath(os.path.join(BASE, "..", ".."))
LAVA_PATH = os.path.join(REPO, "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png")

sys.path.insert(0, HERE)
from pack_game_sheets import downscale_premul_lanczos


def downsample_4x_to_1x(src_4x, dst_1x):
    im = Image.open(src_4x).convert("RGBA")
    w1, h1 = round(im.width / 4), round(im.height / 4)
    im1 = downscale_premul_lanczos(im, w1, h1)
    im1.save(dst_1x)
    bb = im1.getchannel("A").getbbox()
    bw, bh = (bb[2] - bb[0], bb[3] - bb[1]) if bb else (0, 0)
    print(f"1x {os.path.basename(dst_1x):24s}: canvas={im1.size} visible_body_1x={bw}x{bh} px")
    return im1, (bw, bh)


def make_turnaround():
    tdir = os.path.join(WORK, "turnaround_cells")
    cols = list(range(0, 16, 2))
    cells = [Image.open(os.path.join(tdir, f"c{c:02d}.png")).convert("RGBA") for c in cols]
    cw, ch = cells[0].size
    # 2x4 grid at 4x (clean transparent PNG; compose_desk.py composites it over lava!)
    grid4 = Image.new("RGBA", (cw * 4, ch * 2), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        r, k = divmod(i, 4)
        grid4.alpha_composite(c, (k * cw, r * ch))
    p4 = os.path.join(REVIEW, "turnaround-8.png")
    grid4.save(p4)
    print(f"WROTE {p4} size={grid4.size}")

    # 1x turnaround
    c1w, c1h = round(cw / 4), round(ch / 4)
    grid1 = Image.new("RGBA", (c1w * 4, c1h * 2), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        r, k = divmod(i, 4)
        grid1.alpha_composite(downscale_premul_lanczos(c, c1w, c1h), (k * c1w, r * c1h))
    p1 = os.path.join(REVIEW, "turnaround-8@1x.png")
    grid1.save(p1)
    print(f"WROTE {p1} size={grid1.size}")


def make_inspect_strips():
    """Build quick visual self-inspection sheets in work/ (on lava bg) to inspect key frames & 1x scale."""
    lava_tile = Image.open(LAVA_PATH).convert("RGBA")

    def lava_bg(w, h, sc=2):
        t = lava_tile.resize((lava_tile.width * sc, lava_tile.height * sc), Image.LANCZOS) if sc != 1 else lava_tile
        bg = Image.new("RGBA", (w, h))
        for y in range(0, h, t.height):
            for x in range(0, w, t.width):
                bg.alpha_composite(t, (x, y))
        return bg

    for act in ("idle", "walk", "attack"):
        pngs = sorted(glob.glob(os.path.join(REVIEW, "frames", act, "*.png")))
        if not pngs:
            continue
        # Pick up to 8 evenly spaced frames for quick visual inspection
        if len(pngs) > 8:
            idxs = [round(i * (len(pngs) - 1) / 7.0) for i in range(8)]
            pick = [pngs[i] for i in idxs]
        else:
            pick = pngs
        ims = [Image.open(p).convert("RGBA") for p in pick]
        w, h = ims[0].size
        bg = lava_bg(w * len(ims), h, sc=2)
        for i, im in enumerate(ims):
            bg.alpha_composite(im, (i * w, 0))
        dst = os.path.join(WORK, f"inspect_{act}_strip.png")
        bg.convert("RGB").save(dst)
        print(f"WROTE {dst} ({len(ims)} frames)")


def main():
    downsample_4x_to_1x(os.path.join(REVIEW, "modern-still@4x.png"), os.path.join(REVIEW, "modern-still@1x.png"))
    downsample_4x_to_1x(os.path.join(REVIEW, "classic-still@4x.png"), os.path.join(REVIEW, "classic-still@1x.png"))
    make_turnaround()
    make_inspect_strips()


if __name__ == "__main__":
    main()
