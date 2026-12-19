"""Codex reference sheets for Gobbard's card (run from the repo root; pillow only).

    python art-samples/gobbard-card/refs.py <out dir> <gobbard-3d art folder>

ref-inferno-cards.png: the real IC1-IC8 cards (360x240 each, 4x2). ref-inferno-close.png: IC3 and IC7 at 2x.
Gobbard's look: <gobbard-3d art folder>/desk/r3-vs-concept.png and r3-turnaround.png (worktree gobbard-3d,
art3d/gobbard), copied as gobbard-3d-vs-concept.png and gobbard-3d-turnaround.png.
"""
import shutil
import sys
from pathlib import Path

from PIL import Image

out, art = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
W, H = 360, 240
sheet = Image.new("RGB", (W * 4, H * 2), "white")
for i in range(8):
    sheet.paste(Image.open(f"web/public/portraits/IC{i + 1}.webp").convert("RGB"), ((i % 4) * W, (i // 4) * H))
sheet.save(out / "ref-inferno-cards.png")
close = Image.new("RGB", (W * 4, H * 2))
for j, i in enumerate([3, 7]):
    close.paste(Image.open(f"web/public/portraits/IC{i}.webp").convert("RGB").resize((W * 2, H * 2), Image.LANCZOS), (j * W * 2, 0))
close.save(out / "ref-inferno-close.png")
shutil.copy(art / "desk" / "r3-vs-concept.png", out / "gobbard-3d-vs-concept.png")
shutil.copy(art / "desk" / "r3-turnaround.png", out / "gobbard-3d-turnaround.png")

# Round 3 (14 Dec, owner: round 2 "looks very 3d"): the 3D is no longer a style reference.
# ref-inferno-close4.png: IC4, IC7, IC8, IC3 at 2x, to show HOW the cards are painted.
# gobbard-shape-small.png: the 3D game-camera view at 300 px, only as a body-plan guide (takes A and C).
close4 = Image.new("RGB", (W * 4, H * 4), "white")
for j, i in enumerate([4, 7, 8, 3]):
    close4.paste(Image.open(f"web/public/portraits/IC{i}.webp").convert("RGB").resize((W * 2, H * 2), Image.LANCZOS), ((j % 2) * W * 2, (j // 2) * H * 2))
close4.save(out / "ref-inferno-close4.png")
shape = Image.open(out / "gobbard-3d-vs-concept.png").convert("RGB").crop((865, 80, 1578, 676))
shape.thumbnail((300, 300))
shape.save(out / "gobbard-shape-small.png")
