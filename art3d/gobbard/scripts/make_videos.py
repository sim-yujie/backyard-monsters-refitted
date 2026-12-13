#!/usr/bin/env python3
"""Composite 4x transparent animation frames onto the Inferno lava ground and encode
1x and 4x H.264 MP4 loops (>= 6.0 s, even dimensions, yuv420p, crf 18, +faststart).

Usage:
  python3 scripts/make_videos.py [--fps 20]
"""
import argparse
import glob
import math
import os
import shutil
import subprocess
import sys
import tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(BASE, "..", ".."))
LAVA_PATH = os.path.join(REPO, "server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png")
REVIEW = os.path.join(BASE, "review")

sys.path.insert(0, HERE)
from pack_game_sheets import downscale_premul_lanczos


def make_lava_bg(w, h, tile_scale=1):
    t = Image.open(LAVA_PATH).convert("RGBA")
    if tile_scale != 1:
        t = t.resize((t.width * tile_scale, t.height * tile_scale), Image.LANCZOS)
    bg = Image.new("RGBA", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.alpha_composite(t, (x, y))
    return bg


def even_pad(n):
    return n + (n % 2)


def encode_action(action, fps):
    fdir = os.path.join(REVIEW, "frames", action)
    pngs = sorted(glob.glob(os.path.join(fdir, "*.png")))
    if not pngs:
        raise RuntimeError(f"No frames in {fdir}")
    n_frames = len(pngs)
    loop_sec = n_frames / float(fps)
    reps = max(1, math.ceil(6.0 / loop_sec))
    total_sec = reps * loop_sec

    im0 = Image.open(pngs[0]).convert("RGBA")
    w4, h4 = im0.size
    w1, h1 = round(w4 / 4.0), round(h4 / 4.0)

    # Pad to even dimensions (add a comfortable breathing margin on 1x too so lava ground frames the monster nicely)
    pad1 = 8
    W1 = even_pad(w1 + 2 * pad1)
    H1 = even_pad(h1 + 2 * pad1)
    ox1 = (W1 - w1) // 2
    oy1 = (H1 - h1) // 2

    pad4 = pad1 * 4
    W4 = even_pad(w4 + 2 * pad4)
    H4 = even_pad(h4 + 2 * pad4)
    ox4 = (W4 - w4) // 2
    oy4 = (H4 - h4) // 2

    bg1 = make_lava_bg(W1, H1, tile_scale=1)
    bg4 = make_lava_bg(W4, H4, tile_scale=4)

    for tag, W, H, ox, oy, bg, is_1x in (
        ("1x", W1, H1, ox1, oy1, bg1, True),
        ("4x", W4, H4, ox4, oy4, bg4, False),
    ):
        tmp = tempfile.mkdtemp(prefix=f"gobbard_{action}_{tag}_")
        try:
            for idx, p in enumerate(pngs):
                fr = Image.open(p).convert("RGBA")
                if is_1x:
                    fr = downscale_premul_lanczos(fr, w1, h1)
                comp = bg.copy()
                comp.alpha_composite(fr, (ox, oy))
                comp.convert("RGB").save(os.path.join(tmp, f"f{idx:04d}.png"))

            out_mp4 = os.path.join(REVIEW, f"gobbard-{action}-{tag}.mp4")
            cmd = [
                "ffmpeg", "-y", "-loglevel", "error",
                "-stream_loop", str(reps - 1),
                "-framerate", str(fps),
                "-i", os.path.join(tmp, "f%04d.png"),
                "-c:v", "libx264",
                "-pix_fmt", "yuv420p",
                "-crf", "18",
                "-movflags", "+faststart",
                out_mp4,
            ]
            subprocess.run(cmd, check=True)
            print(f"WROTE {out_mp4} ({W}x{H}, {n_frames}f x {reps} = {total_sec:.2f}s @ {fps}fps)")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fps", type=int, default=20)
    ap.add_argument("--actions", nargs="+", default=["idle", "walk", "attack"])
    args = ap.parse_args()
    for act in args.actions:
        encode_action(act, args.fps)


if __name__ == "__main__":
    main()
