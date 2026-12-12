"""loopfilm.py : the idle glow of a frost tower's three tiers as the yard draws it (shadow, body, strip cell over it), on
snow, at in-game size (1x, from the @1x copies) and at 2x (the @2x files) side by side; 32 cells at 13.3 a second
(one cell every 3 ticks of the yard's 40, as the resource buildings), one loop = 2.4 s. Also runs the loop check.

    uv run --no-project --with numpy --with pillow python -I loopfilm.py <name> <out.mp4>
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ASSETS = ROOT / "server" / "public" / "assets"
NAME, OUT = sys.argv[1], Path(sys.argv[2])
B = ASSETS / "buildings" / NAME
rows = [json.loads(l) for l in (HERE / "rows" / f"{NAME}.jsonl").read_text().splitlines() if '"state"' not in l]
snow = Image.open(ASSETS / "yardbg/snow/layer1.webp").convert("RGB")


def ground(w, h, scale):
    t = snow.resize((snow.width * scale // 2, snow.height * scale // 2), Image.LANCZOS)
    bg = Image.new("RGB", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.paste(t, (x, y))
    return bg


def name_at(file, scale):
    return file if scale == 2 else file.replace("@2x", "@1x")


def frame(cell, scale):
    slot, up, down = 110 * scale, 116 * scale, 60 * scale
    bg = ground(slot * len(rows), up + down, scale)
    for i, r in enumerate(rows):
        ox, oy = i * slot + slot // 2 - 10 * scale, up
        if r["shadow"]:
            sh = Image.open(B / r["shadow"][0]).convert("L")
            sh = sh.resize((sh.width * scale, sh.height * scale), Image.BILINEAR)
            x, y = ox + r["shadow"][1] * scale, oy + r["shadow"][2] * scale
            reg = np.asarray(bg.crop((x, y, x + sh.width, y + sh.height))).astype("float32")
            reg *= (np.asarray(sh).astype("float32") / 255)[..., None]
            bg.paste(Image.fromarray(reg.astype("uint8")), (x, y))
        body = Image.open(B / name_at(r["body"][0], scale)).convert("RGBA")
        bg.paste(body, (ox + r["body"][1] * scale, oy + r["body"][2] * scale), body)
        f, sx, sy, w, h, n = r["anim"]
        st = Image.open(B / name_at(f, scale)).convert("RGBA")
        cols = st.width // (w * scale)
        c = st.crop(((cell % cols) * w * scale, (cell // cols) * h * scale,
                     (cell % cols + 1) * w * scale, (cell // cols + 1) * h * scale))
        bg.paste(c, (ox + sx * scale, oy + sy * scale), c)
    return bg


TOL = int(sys.argv[3]) if len(sys.argv) > 3 else 12
n = rows[0]["anim"][5]
with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    for i in range(n):
        one, two = frame(i, 1), frame(i, 2)
        sheet = Image.new("RGB", (one.width + two.width + 16, two.height), (24, 24, 24))
        sheet.paste(one, (0, two.height - one.height))
        sheet.paste(two, (one.width + 16, 0))
        sheet.save(td / f"f{i:03d}.png")
        if i == 0:
            sheet.save(OUT.with_suffix(".png"))
    # the loop check on the 2x frames: what changes over the loop
    a0 = np.asarray(Image.open(td / "f000.png")).astype("int16")
    moved = np.zeros(a0.shape[:2], bool)
    for i in range(1, n):
        moved |= np.abs(np.asarray(Image.open(td / f"f{i:03d}.png")).astype("int16") - a0).max(axis=2) > TOL
    red = Image.open(td / "f000.png").convert("RGB")
    arr = np.asarray(red).copy()
    arr[moved] = (255, 0, 0)
    Image.fromarray(arr).save(OUT.with_name(OUT.stem + "-loopdiff.png"))
    ys, xs = np.nonzero(moved)
    print("loop check: changing px", int(moved.sum()), "box", (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "40/3", "-i", str(td / "f%03d.png"),
                    "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16",
                    str(OUT)], check=True)
print(OUT)
