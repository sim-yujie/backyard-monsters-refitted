"""Cuts the batch's webm films into the desk clips: each fight trimmed to 8 s from when the camera settled on
Fomor (1280x720, 100% zoom), and before/after pairs side by side with a label. Run with python3 -I clips.py <dir>."""
import json
import os
import subprocess
import sys

D = sys.argv[1]
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
LEN = 8.0


def start(name):
    r = json.load(open(os.path.join(D, f"{name}.json")))
    if r.get("error"):
        raise SystemExit(f"{name}: {r['error']}")
    return r["centredAt"] / 1000 + 0.4


def trim(name):
    out = os.path.join(D, f"{name}.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start(name):.2f}", "-i", os.path.join(D, f"{name}.webm"),
                    "-t", str(LEN), "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow", out], check=True)
    return out


def label(text):
    return (f"drawtext=fontfile={FONT}:text='{text}':x=14:y=h-th-14:fontsize=26:fontcolor=white:"
            "box=1:boxcolor=black@0.6:boxborderw=8")


def pair(a, b, out, ta, tb):
    # Classic's Fomor hovers higher over his target than Modern's, so its building fights are framed lower.
    top = 220 if a.startswith("def-") else 365 if "classic" in a else 345 if "classic" in b else 330
    fa, fb = os.path.join(D, f"{a}.mp4"), os.path.join(D, f"{b}.mp4")
    # The fight's corner of the 100% screen (480x270 round Fomor and his targets), shown at 2x so the
    # shot can be seen in a side-by-side; the full 1280x720 clips are the single ones.
    crop = f"crop=480:270:380:{top},scale=960:540:flags=lanczos"
    flt = (f"[0:v]{crop},{label(ta)}[l];[1:v]{crop},{label(tb)}[r];[l][r]hstack=inputs=2[v]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", fa, "-i", fb, "-filter_complex", flt, "-map", "[v]",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "slow",
                    os.path.join(D, out)], check=True)


names = [n[:-5] for n in sorted(os.listdir(D)) if n.endswith(".webm")]
for n in names:
    if not os.path.exists(os.path.join(D, f"{n}.mp4")):
        trim(n)
        print("trimmed", n)
pairs = [
    ("bld-modern-old", "bld-modern-new", "pair-modern-buildings.mp4", "Modern - today", "Modern - painted bolt"),
    ("bld-classic-old", "bld-classic-new", "pair-classic-buildings.mp4", "Classic - today", "Classic - painted bolt"),
    ("def-modern-old", "def-modern-new", "pair-modern-defenders.mp4", "Modern - today", "Modern - painted bolt"),
    ("def-classic-old", "def-classic-new", "pair-classic-defenders.mp4", "Classic - today", "Classic - painted bolt"),
    ("x2-modern-old", "x2-modern-new", "pair-modern-2x.mp4", "2x - today", "2x - painted bolt"),
    ("bld-modern-new", "bld-classic-new", "pair-new-modern-classic.mp4", "Modern - painted bolt", "Classic - painted bolt"),
]
for a, b, out, ta, tb in pairs:
    if a in names and b in names:
        pair(a, b, out, ta, tb)
        print("paired", out)
