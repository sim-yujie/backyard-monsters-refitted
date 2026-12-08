"""mortarfilm.py : the Snowball Mortar's throw and reload as the game files would play it (shadow, body, then the idle
turret strip's or the fire strip's cell for the heading, by mortar_export.py's FIRE_TIMELINE), its three tiers on snow,
at in-game size (1x copies) and 2x side by side, 60 frames at 24 a second = neon's 2.5 s loop. No projectile: the game
spawns its own at the release (fire pose 1, neon frame 12).

    uv run --no-project --with numpy --with pillow python -I mortarfilm.py <out.mp4> [cell] [building]

<building> iciclelance plays the Icicle Lance's shot the same way (48 frames at 20 a second; no flying icicle: the
game draws it from the release, neon frame 20).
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
NAME = sys.argv[3] if len(sys.argv) > 3 else "snowballmortar"
B = ASSETS / "buildings" / NAME
OUT = Path(sys.argv[1])
CELL = int(sys.argv[2]) if len(sys.argv) > 2 else 29
sys.path.insert(0, str(HERE))
rows = [json.loads(l) for l in (HERE / f"rows/{NAME}.jsonl").read_text().splitlines() if '"state"' not in l]
TIMELINE = rows[0]["fire"]["timeline"]
FRAMES = sum(t["neon_frames"] for t in TIMELINE)
FPS = round(TIMELINE[0]["neon_frames"] / TIMELINE[0]["seconds"])
snow = Image.open(ASSETS / "yardbg/snow/layer1.webp").convert("RGB")
CACHE = {}


def img(name, scale):
    key = (name, scale)
    if key not in CACHE:
        CACHE[key] = Image.open(B / (name if scale == 2 else name.replace("@2x", "@1x"))).convert("RGBA")
    return CACHE[key]


def ground(w, h, scale):
    t = snow.resize((snow.width * scale // 2, snow.height * scale // 2), Image.LANCZOS)
    bg = Image.new("RGB", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.paste(t, (x, y))
    return bg


def cell_of(entry, index, scale, columns):
    file, x, y, w, h, n = entry
    st = img(file, scale)
    c = st.crop(((index % columns) * w * scale, (index // columns) * h * scale,
                 (index % columns + 1) * w * scale, (index // columns + 1) * h * scale))
    return c, x, y


def frame(f, scale):
    row = next(t["row"] for t in TIMELINE if t["neon_from"] <= f < t["neon_from"] + t["neon_frames"])
    slot, up, down = 110 * scale, (70 if NAME == "snowballmortar" else 125) * scale, 70 * scale
    bg = ground(slot * len(rows), up + down, scale)
    for i, r in enumerate(rows):
        ox, oy = i * slot + slot // 2 - 6 * scale, up
        sh = Image.open(B / r["shadow"][0]).convert("L")
        sh = sh.resize((sh.width * scale, sh.height * scale), Image.BILINEAR)
        x, y = ox + r["shadow"][1] * scale, oy + r["shadow"][2] * scale
        reg = np.asarray(bg.crop((x, y, x + sh.width, y + sh.height))).astype("float32")
        reg *= (np.asarray(sh).astype("float32") / 255)[..., None]
        bg.paste(Image.fromarray(reg.astype("uint8")), (x, y))
        body = r["turret"]["body"]
        b = img(body[0], scale)
        bg.paste(b, (ox + body[1] * scale, oy + body[2] * scale), b)
        if row == "idle":
            c, x, y = cell_of(r["turret"]["strip"], CELL, scale, 8)
        else:
            c, x, y = cell_of(r["fire"]["strip"], row * 32 + CELL, scale, 16)
        bg.paste(c, (ox + x * scale, oy + y * scale), c)
    return bg


with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    for f in range(FRAMES):
        one, two = frame(f, 1), frame(f, 2)
        sheet = Image.new("RGB", (one.width + two.width + 16, two.height), (24, 24, 24))
        sheet.paste(one, (0, two.height - one.height))
        sheet.paste(two, (one.width + 16, 0))
        sheet.save(td / f"f{f:03d}.png")
        if f in ((0, 10, 12, 28, 40) if NAME == "snowballmortar" else (0, 14, 20, 36, 44)):
            sheet.save(OUT.with_name(f"{OUT.stem}-f{f:02d}.png"))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(td / "f%03d.png"),
                    "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16",
                    str(OUT)], check=True)
print(OUT)
