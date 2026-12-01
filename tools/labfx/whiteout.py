"""White-out measure for crowd clips: per frame (12 a second, 5 s from the drop), the share of the fight
window's pixels that are near-white (bright and colourless). Take B's crowd rule: a 30-monster crowd stays
near today's look (rings: ~3.8% at 200%), never a white blur (B before tuning: 7.7%).

    python3 -I tools/labfx/whiteout.py <run> [<run> ...]     (film.mjs --out names in $LABFX_SHOTS/raw)

All runs are measured in the same window (panels.py's). PIL only, no numpy.
"""
import os
import statistics
import subprocess
import sys

from PIL import Image, ImageChops

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from panels import RAW, load, window  # noqa: E402


def white(im):
    """Bright (value > 0.9) and colourless (saturation < 0.15)."""
    _, s, v = im.convert("HSV").split()
    return ImageChops.multiply(v.point(lambda x: 255 if x > 229 else 0), s.point(lambda x: 255 if x < 38 else 0))


def share(mask):
    h = mask.histogram()
    return h[255] / max(1, sum(h))


def frames(run, d, w, h, x, y):
    cmd = ["ffmpeg", "-loglevel", "error", "-ss", f"{d['filmStart'] / 1000:.2f}", "-t", "5", "-i",
           os.path.join(RAW, run + ".webm"), "-vf", f"crop={w}:{h}:{x}:{y},fps=12", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    n = w * h * 3
    return [Image.frombytes("RGB", (w, h), raw[i : i + n]) for i in range(0, len(raw) - n + 1, n)]


if __name__ == "__main__":
    runs = sys.argv[1:]
    datas = [load(run) for run in runs]
    w, h, x, y = window(datas, None)
    for run, d in zip(runs, datas):
        shares = sorted(share(white(f)) for f in frames(run, d, w, h, x, y))
        p95 = shares[min(len(shares) - 1, int(0.95 * len(shares)))]
        print(f"{run:36s} near-white mean {statistics.mean(shares) * 100:5.1f}%  p95 {p95 * 100:5.1f}%  max {shares[-1] * 100:5.1f}%")
