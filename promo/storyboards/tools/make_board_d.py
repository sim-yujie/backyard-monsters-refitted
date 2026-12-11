#!/usr/bin/env python3
"""Board D ("Comeback"): key frames and the 45 s animatic from REAL game stills.

The stills come from our own test game (yardtester on a private database copy), shot with
tools/capture/ (driver.mjs + lib.js + shoot-lib.js + shot-*.js). This script only crops, times
and letters them; the dust/faded look on 0-8 s is an ffmpeg edit effect, not a game feature.

    python3 make_board_d.py <raw dir> <work dir> [--frames <frames/d dir>] [--video <silent.mp4>]
    python3 make_board_d.py --mux <silent.mp4> <track.mp3> <out.mp4>

Beat sheet (120 BPM, one bar = 2 s): 0-8 dormant, 8-12 wake-up, 12-28 build, 28-29 STOP (black),
29-39 payoff, 39-41 gag, 41-45 end card.
"""
import argparse
import json
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "../../.."))
TITAN = os.path.join(REPO, "web/public/fonts/titan-one/titan-one-latin.woff2")
NUNITO = os.path.join(REPO, "web/public/fonts/nunito/nunito-latin.woff2")
W, H = 1920, 1080
FPS = 30
# The 0-8 s "years away" look, applied by ffmpeg (edit effect): faded, warm, grainy, vignetted.
DUST = "eq=saturation=0.42:contrast=0.92:brightness=-0.04:gamma=1.05,colorbalance=rs=0.06:gs=0.02:bs=-0.08:rm=0.05:bm=-0.06,noise=alls=14:allf=t,vignette=angle=0.55"

# Sources: (file under raw dir, crop centre or None for full frame, crop width).
SRC = {
    "classic_still": ("look/c-still.png", None, 1920),
    "classic_window": ("look/c-window2.png", None, 1920),
    "classic_repairing": ("look/c-pen3.png", None, 1920),
    "classic_pen": ("look/c-life.png", None, 1920),
    "modern_pen": ("look/m-pen.png", None, 1920),
    "modern_match": ("look/m-match.png", None, 1920),
    "modern_wide": ("look/m-wide.png", None, 1920),
    "drull_awake": ("feed/g000.jpg", (980, 470), 1280),
    "swarm_mass": ("bait/b000.jpg", (1000, 560), 1280),
    "swarm_move": ("bait/b005.jpg", (1050, 540), 1280),
    "swarm_close": ("bait/b008.jpg", (1150, 540), 960),
    "swarm_tower": ("bait/b010.jpg", (1000, 470), 960),
    "swarm_last": ("bait/b011.jpg", (1100, 500), 960),
    "hit": ("bait/b012.jpg", (1000, 520), 1280),
    "laser": ("bait/b030.jpg", (1000, 500), 1280),
    "fire2": ("bait/b042.jpg", (900, 560), 1280),
    "fire3": ("bait/b050.jpg", (900, 560), 1280),
    "after": ("bait/b100.jpg", (900, 560), 1280),
    "gag_walk": ("look/gag-g054.png", None, 960),
    "gag_burst": ("look/gag-g060.png", None, 960),
}

# Animatic: (start s, end s, source, zoom at start, zoom at end, section).
TIMELINE = [
    (0.0, 4.0, "classic_still", 1.00, 1.06, "Dormant"),
    (4.0, 8.0, "classic_window", 1.00, 1.04, "Dormant"),
    (8.0, 10.0, "classic_repairing", 1.04, 1.00, "Wake-up"),
    (10.0, 12.0, "classic_pen", 1.00, 1.04, "Wake-up"),
    (12.0, 16.0, "modern_pen", 1.04, 1.12, "Build"),
    (16.0, 19.0, "modern_match", 1.10, 1.00, "Build"),
    (19.0, 21.0, "drull_awake", 1.00, 1.06, "Build"),
    (21.0, 23.0, "swarm_mass", 1.00, 1.05, "Build"),
    (23.0, 25.0, "swarm_move", 1.00, 1.06, "Build"),
    (25.0, 26.5, "swarm_close", 1.00, 1.05, "Build"),
    (26.5, 27.5, "swarm_tower", 1.00, 1.05, "Build"),
    (27.5, 28.0, "swarm_last", 1.00, 1.03, "Build"),
    (28.0, 29.0, "black", 1.0, 1.0, "STOP"),
    (29.0, 31.5, "hit", 1.12, 1.00, "Payoff"),
    (31.5, 34.0, "laser", 1.00, 1.08, "Payoff"),
    (34.0, 36.0, "fire2", 1.00, 1.06, "Payoff"),
    (36.0, 38.0, "fire3", 1.00, 1.06, "Payoff"),
    (38.0, 39.0, "after", 1.00, 1.02, "Payoff"),
    (39.0, 40.0, "gag_walk", 1.00, 1.04, "Gag"),
    (40.0, 41.0, "gag_burst", 1.04, 1.08, "Gag"),
    (41.0, 45.0, "endcard", 1.00, 1.00, "End card"),
]

# The eight key frames for the contact sheet: (file, source, shot, time, caption).
FRAMES = [
    ("d01.jpg", "classic_still_dust", 1, "0-4 s", "Dormant. The original (Classic) yard, broken and still; dust and faded colour added in the edit."),
    ("d02.jpg", "classic_pen", 4, "10-12 s", "Wake-up. After 'Start the repairs': timers tick, monsters stir in their pen."),
    ("d03.jpg", "modern_pen", 5, "12-16 s", "Same pen, same yard, now Modern and repaired: the match cut."),
    ("d04.jpg", "swarm_mass", 10, "21-23 s", "A swarm of Pokeys and Octo-oozes masses at the edge (Baiter test attack)."),
    ("d05.jpg", "black", 14, "28-29 s", "STOP. One second of black and near silence."),
    ("d06.jpg", "laser", 15, "29-34 s", "Payoff: the whole yard answers; Laser Tower beam and blasts into the swarm."),
    ("d07.jpg", "gag_burst", 20, "39-41 s", "Gag: a Pokey walks up to Drull for a reunion. Real feed burst. Lunch."),
    ("d08.jpg", "endcard", 21, "41-45 s", "End card: Your yard missed you. Play free in your browser - bymrevamped.com"),
]


def load(raw, key):
    if key == "black":
        return Image.new("RGB", (W, H), (0, 0, 0))
    path, centre, cw = SRC[key]
    im = Image.open(os.path.join(raw, path)).convert("RGB")
    if centre:
        ch = cw * 9 // 16
        x, y = centre
        x = min(max(x, cw // 2), im.width - cw // 2)
        y = min(max(y, ch // 2), im.height - ch // 2)
        im = im.crop((x - cw // 2, y - ch // 2, x + cw // 2, y + ch // 2))
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return im


def outlined(d, xy, text, font, fill, stroke=6, anchor="mm"):
    d.text(xy, text, font=font, fill=fill, anchor=anchor, stroke_width=stroke, stroke_fill=(30, 20, 10))


def endcard(raw):
    base = load(raw, "modern_wide").filter(ImageFilter.GaussianBlur(5))
    shade = Image.new("RGB", (W, H), (0, 0, 0))
    base = Image.blend(base, shade, 0.30)
    d = ImageDraw.Draw(base)
    outlined(d, (W // 2, 390), "Backyard Monsters Revamped", ImageFont.truetype(TITAN, 112), (255, 214, 64), 8)
    outlined(d, (W // 2, 545), "Your yard missed you.", ImageFont.truetype(TITAN, 84), (255, 255, 255), 7)
    outlined(d, (W // 2, 700), "Play free in your browser – bymrevamped.com", ImageFont.truetype(TITAN, 58), (255, 255, 255), 6)
    return base


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def dust_still(src_png, out_png):
    ffmpeg("-i", src_png, "-vf", DUST, "-frames:v", "1", out_png)


def build_shots(raw, work):
    os.makedirs(work, exist_ok=True)
    shots = {}
    for key in list(SRC) + ["black"]:
        p = os.path.join(work, key + ".png")
        load(raw, key).save(p)
        shots[key] = p
    p = os.path.join(work, "endcard.png")
    endcard(raw).save(p)
    shots["endcard"] = p
    p = os.path.join(work, "classic_still_dust.png")
    dust_still(shots["classic_still"], p)
    shots["classic_still_dust"] = p
    return shots


def write_frames(shots, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        if f.startswith("d0") and f.endswith((".png", ".jpg")):
            os.remove(os.path.join(out_dir, f))
    items = []
    for name, key, shot, t, cap in FRAMES:
        Image.open(shots[key]).convert("RGB").save(os.path.join(out_dir, name), quality=90)
        items.append({"file": name, "shot": shot, "time": t, "caption": cap})
    with open(os.path.join(out_dir, "frames.json"), "w") as fh:
        json.dump(items, fh, indent=1)
        fh.write("\n")


def write_video(shots, out_mp4, vw=1280, vh=720):
    """Silent 45 s animatic: each shot a slow push/pull, hard cuts on the beat sheet; dust on 0-8 s."""
    tmp = out_mp4 + ".nodust.mp4"
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{vw}x{vh}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "16",
                             "-pix_fmt", "yuv420p", tmp], stdin=subprocess.PIPE)
    cache = {}
    for start, end, key, z0, z1, _ in TIMELINE:
        if key not in cache:
            cache[key] = Image.open(shots[key]).convert("RGB")
        im = cache[key]
        n = round((end - start) * FPS)
        for i in range(n):
            t = i / max(1, n - 1)
            z = z0 + (z1 - z0) * t
            cw, ch = W / z, H / z
            box = ((W - cw) / 2, (H - ch) / 2, (W + cw) / 2, (H + ch) / 2)
            frame = im.resize((vw, vh), Image.BILINEAR, box=box)
            proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit("encode failed")
    dust = ",".join(f"{f}:enable='lt(t,8)'" for f in DUST.split(","))
    ffmpeg("-i", tmp, "-vf", dust, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", out_mp4)
    os.remove(tmp)


def mux(silent, track, out):
    ffmpeg("-i", silent, "-i", track, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
           "-t", "45", "-movflags", "+faststart", out)


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--mux":
        mux(*sys.argv[2:5])
        return
    ap = argparse.ArgumentParser()
    ap.add_argument("raw")
    ap.add_argument("work")
    ap.add_argument("--frames")
    ap.add_argument("--video")
    a = ap.parse_args()
    shots = build_shots(a.raw, a.work)
    if a.frames:
        write_frames(shots, a.frames)
    if a.video:
        write_video(shots, a.video)


if __name__ == "__main__":
    main()
