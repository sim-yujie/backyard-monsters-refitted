"""A short MOCK clip (not wired): left, today's real footage (film-fomor.mjs's webm, before the stills burst);
right, the new pieces played over the real plate (a still: Fomor and the yard do not move), at the game's
timing: a swing every 9 ticks (L6, measured), 16-tick flight, launch and impact flipbooks at lay.py's fps.
Both at 100%, then enlarged 2x for viewing.

    python3 -I clip.py <out.mp4> <film dir> <run> <still n> <look> <cutdir> [--secs 3]
"""
import json
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board  # noqa: E402
import lay  # noqa: E402

FPS = 40
SWING_TICKS = 9


def main():
    out, film, run, n, look, cut = sys.argv[1:7]
    secs = float(sys.argv[sys.argv.index("--secs") + 1]) if "--secs" in sys.argv else 3.0
    n = int(n)
    d = json.load(open(os.path.join(film, run + ".json")))
    s, a, b = board.shot_points(film, run, n)
    x0, y0, x1, y1 = board.region(a, b)
    w, h = (x1 - x0) // 2 * 2, (y1 - y0) // 2 * 2
    plate = Image.open(os.path.join(film, s["plate"])).convert("RGB").crop((x0, y0, x0 + w, y0 + h))
    a = (a[0] - x0, a[1] - y0)
    b = (b[0] - x0, b[1] - y0)
    kit = board.kit(cut)
    tmp = out + ".frames"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    ticks_per_frame = 80 / FPS
    span = lay.FLIGHT_TICKS + 20
    for f in range(int(secs * FPS)):
        tick = f * ticks_per_frame + span
        img = plate.copy()
        first = int((tick - span) // SWING_TICKS)
        for k in range(max(0, first), int(tick // SWING_TICKS) + 1):
            age = tick - k * SWING_TICKS
            if 0 <= age < span:
                lay.lay_shot(img, kit, look, a, b, age)
        img.save(os.path.join(tmp, f"{f:04d}.png"))
    # Today's footage: from 1.5 s after the fling-and-centre to before the stills burst (which hides the shots).
    start = (d["filmStart"] + 1500) / 1000
    webm = os.path.join(film, run + ".webm")
    open(os.path.join(tmp, "title.txt"), "w").write("STILL MOCK-UP (not wired) | " + look + " | left: today, real footage | right: new pieces over a real still, yard frozen")
    vf = (
        f"[0:v]trim=start={start}:duration={secs},setpts=PTS-STARTPTS,fps={FPS},crop={w}:{h}:{x0}:{y0},scale={w * 2}:{h * 2}:flags=lanczos[l];"
        f"[1:v]fps={FPS},scale={w * 2}:{h * 2}:flags=lanczos[r];"
        f"[l][r]hstack=inputs=2,pad=iw:ih+30:0:30:color=0x18141c,"
        f"drawtext=textfile='{tmp}/title.txt':fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:x=8:y=8:fontsize=14:fontcolor=white[v]"
    )
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", webm, "-framerate", str(FPS), "-i", os.path.join(tmp, "%04d.png"),
         "-filter_complex", vf, "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", out],
        check=True,
    )
    shutil.rmtree(tmp)
    print(out, w * 4, h * 2 + 30)


if __name__ == "__main__":
    main()
