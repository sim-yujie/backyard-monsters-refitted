"""Side-by-side clips of separate fights, synced at the drop: "Today | New" (2 panels) or "Today | Before | New" (3).

    python3 -I tools/labfx/panels.py <out.mp4> "<title>" <run>=<label> <run>=<label> [<run>=<label>] [--secs 5]
        [--box W,H] [--win X,Y] [--after S] [--full]
    python3 -I tools/labfx/panels.py --tile <clip.mp4> <out.png> [--fps 3] [--frames 12] [--across 2] [--scale 0.5]

<run> is a film.mjs --out name in $LABFX_SHOTS/raw (its .webm and .json). Every panel is cropped to the same
window round the filmed monsters (the median of their screen points over all the runs), or the whole screen
with --full; at zoom 200 a 480x300 window, at 100 a 640x400 one, unless --box says otherwise; --win X,Y puts
the window's top-left corner there (screen px) when the median misses the moment; --after S starts S seconds
after the drop (past the camera's pan).
--tile lays a clip's frames out 2 across (each frame a whole row of panels), for a quick look or a critique.
"""
import json
import os
import subprocess
import sys

RAW = os.path.join(os.environ.get("LABFX_SHOTS", os.path.join(os.getcwd(), "shots/labfx")), "raw")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def opt(name, default=None):
    if name in sys.argv:
        i = sys.argv.index(name)
        value = sys.argv[i + 1] if i + 1 < len(sys.argv) and not sys.argv[i + 1].startswith("--") else True
        del sys.argv[i : i + (2 if value is not True else 1)]
        return value
    return default


def load(run):
    path = os.path.join(RAW, run + ".json")
    if not os.path.exists(path) or not os.path.exists(os.path.join(RAW, run + ".webm")):
        sys.exit(f"missing {run} (.json and .webm in {RAW})")
    return json.load(open(path))


def start(run, d):
    """Seconds into the run's video where its fling happened: the first frame showing film.mjs's magenta
    sync mark (top-left corner), so separate fights line up to the frame. Runs filmed before the mark
    fall back to the wall-clock guess `filmStart`, which can be a second out."""
    guess = d["filmStart"] / 1000
    if not d.get("sync"):
        return guess
    ss = max(0.0, guess - 6)
    cmd = ["ffmpeg", "-loglevel", "error", "-ss", f"{ss:.2f}", "-t", "10", "-i", os.path.join(RAW, run + ".webm"),
           "-vf", "crop=8:8:3:3,fps=50", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    n = 8 * 8 * 3
    for i in range(len(raw) // n):
        px = raw[i * n : (i + 1) * n]
        r, g, b = (sum(px[c::3]) / 64 for c in range(3))
        if r > 200 and g < 90 and b > 200:
            return ss + i / 50
    print(f"warning: no sync mark in {run}; using its wall-clock start", file=sys.stderr)
    return guess


def window(datas, box):
    zoom = datas[0].get("zoomSet") or float(datas[0].get("zoom", 200))
    w, h = box or ((640, 400) if zoom < 150 else (480, 300))
    xs, ys = [], []
    for d in datas:
        for shot in d["shots"]:
            for x, y in shot["at"] or []:
                xs.append(x)
                ys.append(y)
    # The points are the monsters' health bars: the fight is a little below them.
    below = 35 if zoom < 150 else 70
    cx, cy = (sorted(xs)[len(xs) // 2], sorted(ys)[len(ys) // 2] + below) if xs else (520, 420)
    x = max(0, min(1280 - w, cx - w // 2))
    y = max(64, min(800 - h, cy - h // 2))
    return w, h, x, y


def esc(text):
    # A straight quote would end ffmpeg's quoting: a typographic one reads the same.
    return text.replace("\\", "\\\\").replace(":", r"\:").replace("'", "\u2019").replace("%", r"\%")


def panels(out, title, pairs, secs, box, full, win=None, after=0.0):
    datas = [load(run) for run, _ in pairs]
    w, h, x, y = (1280, 800, 0, 0) if full else window(datas, box)
    if win and not full:
        x, y = max(0, min(1280 - w, win[0])), max(0, min(800 - h, win[1]))
    pw = 640 if full else 720
    ph = round(pw * h / w)
    args = ["ffmpeg", "-y", "-loglevel", "error"]
    for (run, _), d in zip(pairs, datas):
        args += ["-ss", f"{start(run, d) + after:.3f}", "-t", str(secs), "-i", os.path.join(RAW, run + ".webm")]
    parts = []
    for i, (_, label) in enumerate(pairs):
        parts.append(
            f"[{i}:v]crop={w}:{h}:{x}:{y},scale={pw}:{ph}:flags=lanczos,setpts=PTS-STARTPTS,"
            f"pad={pw}:{ph + 40}:0:40:color=0x18191d,"
            f"drawtext=fontfile={FONT}:text='{esc(label)}':x=12:y=9:fontsize=22:fontcolor=white:expansion=none[p{i}]"
        )
    joined = "".join(f"[p{i}]" for i in range(len(pairs)))
    parts.append(
        f"{joined}hstack=inputs={len(pairs)},pad=iw:ih+44:0:44:color=0x0e0f12,"
        f"drawtext=fontfile={FONT}:text='{esc(title)}':x=12:y=10:fontsize=24:fontcolor=white:expansion=none[v]"
    )
    args += ["-filter_complex", ";".join(parts), "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-an", out]
    subprocess.run(args, check=True)
    print(out, {"window": (w, h, x, y)})


def tile(clip, out, fps, frames, across, scale):
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", clip, "-vf",
         f"fps={fps},scale=iw*{scale}:-1,tile={across}x{(frames + across - 1) // across}",
         "-frames:v", "1", out],
        check=True,
    )
    print(out)


if __name__ == "__main__":
    if "--tile" in sys.argv:
        fps = opt("--fps", "3")
        frames = int(opt("--frames", "12"))
        across = int(opt("--across", "2"))
        scale = float(opt("--scale", "0.5"))
        sys.argv.remove("--tile")
        tile(sys.argv[1], sys.argv[2], fps, frames, across, scale)
    else:
        secs = float(opt("--secs", "5"))
        box = opt("--box")
        win = opt("--win")
        after = float(opt("--after", "0"))
        full = opt("--full", False) is True
        out, title, *rest = sys.argv[1:]
        pairs = [tuple(item.split("=", 1)) for item in rest]
        if not 2 <= len(pairs) <= 3:
            sys.exit("give 2 or 3 <run>=<label>")
        panels(out, title, pairs, secs, tuple(int(v) for v in box.split(",")) if box else None, full,
               tuple(int(v) for v in win.split(",")) if win else None, after)
