"""Frames from a film2.mjs fight, cropped round Fomor and his target and enlarged, side by side in one strip.

    python3 -I strip.py <film.webm> <out.png> [--at 1.0,1.6,2.2,2.8] [--crop 400,340,480,270] [--zoom 2] [--label TEXT]

`--at` is seconds after the camera settled on Fomor (the film's .json `centredAt`).
"""
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def opt(name, default):
    if name in sys.argv:
        return sys.argv[sys.argv.index(name) + 1]
    return default


def main():
    webm, out = sys.argv[1], sys.argv[2]
    times = [float(t) for t in opt("--at", "1.0,1.6,2.2,2.8").split(",")]
    x, y, w, h = (int(v) for v in opt("--crop", "400,340,480,270").split(","))
    zoom = float(opt("--zoom", "2"))
    label = opt("--label", "")
    meta = json.load(open(webm[: -len(".webm")] + ".json"))
    start = meta["centredAt"] / 1000
    tiles = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, t in enumerate(times):
            png = os.path.join(tmp, f"{i}.png")
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{start + t:.3f}", "-i", webm, "-frames:v", "1", png], check=True)
            im = Image.open(png).convert("RGB").crop((x, y, x + w, y + h))
            tiles.append(im.resize((round(w * zoom), round(h * zoom)), Image.LANCZOS))
    tw, th = tiles[0].size
    strip = Image.new("RGB", (tw * len(tiles), th))
    for i, t in enumerate(tiles):
        strip.paste(t, (i * tw, 0))
    if label:
        d = ImageDraw.Draw(strip)
        f = ImageFont.truetype(FONT, 26)
        box = d.textbbox((14, th - 44), label, font=f)
        d.rectangle((box[0] - 8, box[1] - 6, box[2] + 8, box[3] + 6), fill=(0, 0, 0))
        d.text((14, th - 44), label, font=f, fill=(255, 255, 255))
    strip.save(out)
    print(out, strip.size)


if __name__ == "__main__":
    main()
