#!/usr/bin/env python3
"""Cuts each film from wire/arena.mjs down to the fight (from just before his shots settle in to the end) as an mp4.

Usage: python3 art-samples/krampus-ridge/tools/trim_films.py film-modern-desk film-classic-desk ...
Reads and writes art-samples/krampus-ridge/out/<name>.webm/.json -> <name>.mp4. A half-speed film (--slow 0.5) is
slowed in the game itself, so it is cut the same way.
"""
import json
import subprocess
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "out"

for name in sys.argv[1:]:
    run = json.loads((OUT / f"{name}.json").read_text())
    start = max(0.0, (run["settledAt"] - 600) / 1000)
    end = run["endAt"] / 1000
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.2f}", "-to", f"{end:.2f}", "-i", str(OUT / f"{name}.webm"),
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-an", str(OUT / f"{name}.mp4")],
        check=True,
    )
    print(f"{name}.mp4: {end - start:.1f} s")
