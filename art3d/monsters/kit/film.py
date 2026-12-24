"""Exact 80-tick preview loops. Left = current painting, right = new sheet."""
import math
import subprocess
import sys

from PIL import Image

from common import IDLES, Monster
from compare import grass


def film(m, scale, sheets, action):
    circle = action == "circle"
    cycles = m.layout["animations"]
    idle = action == "idle"
    if idle:
        cycle = cycles.get("idle", cycles.get("landed", {"ticksPerFrame": 8}))
        first, count = m.rows, IDLES
    else:
        cycle = cycles["walk" if circle else action]
        first, count = cycle["first"], cycle["count"]
    period = count*cycle["ticksPerFrame"]
    ticks = math.ceil(480/period)*period
    radius = max(m.w, m.h)*.72 if circle else 0
    side = 2*math.ceil((radius + max(m.w, m.h)*.7)*scale)
    turf = grass((side, side), scale)
    frame = Image.new("RGB", (2*side, side))
    zoom = 2 if scale == 1 else 1
    size = (frame.width*zoom, frame.height*zoom)
    path = m.work / f"{action}-{scale}x.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{size[0]}x{size[1]}", "-r", "80", "-i", "-", "-an", "-c:v", "libx264",
           "-threads", "2", "-preset", "veryfast", "-crf", "14", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", str(path)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
        last = None
        for tick in range(ticks):
            row = first + (tick // cycle["ticksPerFrame"]) % count
            angle = math.tau*tick/ticks
            col = round(tick*m.dirs/ticks) % m.dirs if circle else round(m.dirs*3/8)
            x = round(side/2 + scale*(radius*math.sin(angle) - m.w/2))
            y = round(side/2 - scale*(radius*math.cos(angle) + m.h/2))
            if last != (row, col, x, y):
                for i, sheet in enumerate(sheets):
                    cell = m.crop(sheet, scale, row, col, painting=i == 0)
                    frame.paste(turf, (i*side, 0))
                    frame.paste(cell, (x+i*side, y), cell)
                pixels = frame.resize(size, Image.Resampling.NEAREST).tobytes()
                last = row, col, x, y
            encoder.stdin.write(pixels)
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError(f"Encoding failed for {path}")
    print(path.name, size, ticks/80, "s", flush=True)


if __name__ == "__main__":
    monster = Monster(sys.argv[1])
    for s in (1, 4):
        pair = [Image.open(monster.sheet(s, p)).convert("RGBA") for p in (True, False)]
        for name in ("idle", "walk", "attack", "circle"):
            film(monster, s, pair, name)
