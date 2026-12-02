"""The desk films from a film2.mjs batch: each fight trimmed to 8 s from when the camera settled on Fomor
(1280x720, 100% zoom, H.264), and per look and fight a 3 x 2 grid of the same corner (480x270 round Fomor and his
target, enlarged 2x) for today's orb, round 1 and the four round-2 designs, each tile labelled.

    python3 -I grid.py <dir> [--crop-bld x,y] [--crop-def x,y]
"""
import json
import os
import subprocess
import sys

D = sys.argv[1]
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
LEN = 8.0
W, H = 480, 270


def opt(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


CROPS = {"bld": tuple(int(v) for v in opt("--crop-bld", "400,340").split(",")),
         "def": tuple(int(v) for v in opt("--crop-def", "400,250").split(","))}
TILES = [("old", "Today (orb)"), ("streak", "Round 1 (rejected)"), ("lance", "Plasma lance"),
         ("void", "Void eclipse orb"), ("shard", "Amethyst shards"), ("maw", "Phantom maw")]


def start(name):
    r = json.load(open(os.path.join(D, f"{name}.json")))
    if r.get("error"):
        raise SystemExit(f"{name}: {r['error']}")
    return r["centredAt"] / 1000 + 0.4


def trim(name):
    out = os.path.join(D, f"{name}.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start(name):.2f}", "-i", os.path.join(D, f"{name}.webm"),
                    "-t", str(LEN), "-an", "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", out],
                   check=True)


def label(text):
    return (f"drawtext=fontfile={FONT}:text='{text}':x=14:y=h-th-14:fontsize=30:fontcolor=white:"
            "box=1:boxcolor=black@0.65:boxborderw=8")


def grid(fight, look):
    names = [f"{fight}-{look}-{key}" for key, _ in TILES]
    missing = [n for n in names if not os.path.exists(os.path.join(D, f"{n}.mp4"))]
    if missing:
        print("skip grid", fight, look, "missing", missing)
        return
    x, y = CROPS[fight]
    parts, inputs = [], []
    for i, (n, (_, text)) in enumerate(zip(names, TILES)):
        inputs += ["-i", os.path.join(D, f"{n}.mp4")]
        parts.append(f"[{i}:v]crop={W}:{H}:{x}:{y},scale={2 * W}:{2 * H}:flags=lanczos,{label(text)}[t{i}]")
    layout = "|".join(f"{(i % 3) * 2 * W}_{(i // 3) * 2 * H}" for i in range(6))
    flt = ";".join(parts) + ";" + "".join(f"[t{i}]" for i in range(6)) + f"xstack=inputs=6:layout={layout}[v]"
    out = os.path.join(D, f"grid-{look}-{'buildings' if fight == 'bld' else 'defenders'}.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", flt, "-map", "[v]", "-t", str(LEN),
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow", out], check=True)
    print("grid", out)


for n in sorted(f[:-5] for f in os.listdir(D) if f.endswith(".webm")):
    if not os.path.exists(os.path.join(D, f"{n}.mp4")):
        trim(n)
        print("trimmed", n)
for fight in ("bld", "def"):
    for look in ("modern", "classic"):
        grid(fight, look)
