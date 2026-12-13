"""One labelled side-by-side review video: Idle | Walk | Attack at 4x on the Inferno lava ground, labels above.

Usage (from art3d/gobbard/):  python3 desk-tools/anims_side_by_side.py <tag>     e.g. r3
Reads review/frames/{idle,walk,attack}/f*.png (4x, front-left heading, transparent) and work/render_layout.json
(std_box_1x for idle/walk, atk_box_1x for attack: [w, h, anchorX, anchorY] at 1x) so all three stand on one ground
line. Loops each action to the least common multiple of the frame counts at 20 fps.
Writes review/<tag>-anims.mp4 (H.264 yuv420p crf 18 +faststart).
"""
import glob
import json
import math
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

TAG = sys.argv[1] if len(sys.argv) > 1 else "r3"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
LAVA = "../../server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png"
ACTIONS = [("idle", "Idle", "std_box_1x"), ("walk", "Walk", "std_box_1x"), ("attack", "Attack", "atk_box_1x")]
LABEL_H, PAD = 64, 24
INK, BAR = (245, 240, 230, 255), (40, 34, 31, 255)

layout = json.load(open("work/render_layout.json"))
fps = int(layout.get("fps", 20))
frames = {a: sorted(glob.glob(f"review/frames/{a}/f*.png")) for a, _, _ in ACTIONS}
boxes = {a: [v * 4 for v in layout[key]] for a, _, key in ACTIONS}  # 4x: w, h, ax, ay

# One panel size for all: room left/right of the anchor and above/below the ground line, the widest of the three.
left = max(b[2] for b in boxes.values())
right = max(b[0] - b[2] for b in boxes.values())
up = max(b[3] for b in boxes.values())
down = max(b[1] - b[3] for b in boxes.values())
pw, ph = left + right + 2 * PAD, up + down + 2 * PAD
pw += pw % 2
W, H = pw * 3, ph + LABEL_H
H += H % 2


def lava(w, h):
    tile = Image.open(LAVA).convert("RGBA")
    tile = tile.resize((tile.width * 4, tile.height * 4), Image.LANCZOS)
    bg = Image.new("RGBA", (w, h))
    for y in range(0, h, tile.height):
        for x in range(0, w, tile.width):
            bg.paste(tile, (x, y))
    return bg


ground = lava(W, ph)
font = ImageFont.truetype(FONT, 38)
total = 1
for a, _, _ in ACTIONS:
    n = len(frames[a])
    if n == 0:
        sys.exit(f"no frames in review/frames/{a}/")
    total = total * n // math.gcd(total, n)

with tempfile.TemporaryDirectory() as tmp:
    for i in range(total):
        canvas = Image.new("RGBA", (W, H), BAR)
        canvas.paste(ground, (0, LABEL_H))
        draw = ImageDraw.Draw(canvas)
        for k, (a, label, _) in enumerate(ACTIONS):
            fr = Image.open(frames[a][i % len(frames[a])]).convert("RGBA")
            w, h, ax, ay = boxes[a]
            x = k * pw + PAD + left - ax
            y = LABEL_H + PAD + up - ay
            canvas.alpha_composite(fr, (x, y))
            tw = draw.textlength(label, font=font)
            draw.text((k * pw + (pw - tw) / 2, 10), label, font=font, fill=INK)
            if k:
                draw.line([(k * pw, 0), (k * pw, H)], fill=BAR, width=4)
        canvas.convert("RGB").save(f"{tmp}/f{i:04d}.png")
    out = f"review/{TAG}-anims.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{tmp}/f%04d.png",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", out],
        check=True,
    )
print(f"wrote review/{TAG}-anims.mp4 ({W}x{H}, {total} frames, {total / fps:.2f} s)")
