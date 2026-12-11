"""edit.py <edl.json> <music> <out.mp4> [work-folder-name]

Builds a 1920x1080 60 fps trailer from the filmed 4K clips in raw/clips:
  - every segment is cut from its clip, framed (centre + zoom, optional punch-in ramp) and scaled to 1080p;
  - "dissolve" groups are joined with short cross-fades, everything else with hard cuts;
  - text callouts (Titan One, the game's own font) are laid over;
  - the sound is the music plus the game's own sound effects, placed where the game asked for them while
    filming (each clip's <name>.sfx.json, from the page's __effectsLog), thinned and levelled.
EDL fields per segment: clip, src (s), dur (s), cx, cy (0..1 centre in the source), z (1 = whole frame),
  optional punch: [start_rel_s, ramp_s, z_end], freeze: true (hold the frame at src), sfx: gain (0 = none),
  cutout: [[a, b], ...] clip seconds of frozen (stalled) game frames to drop,
  group: name (segments of one group cross-fade by `xf` seconds).
Callouts: {text, at, dur}, {endcard: [title, line1, line2], at, dur}, or {credit: "music credit", at, dur} (small, bottom).
"""
import json, os, subprocess, sys, hashlib
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "raw")
CLIPS = os.path.join(RAW, "clips")
WT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
TITAN = os.path.join(WT, "web/public/fonts/titan-one/titan-one-latin.woff2")
W, H, FPS, SR = 1920, 1080, 60, 48000


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def probe_size(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip()
    w, h = out.splitlines()[0].split(",")[:2]
    return int(w), int(h)


def probe_rate(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate",
                        "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip().strip(",").split("/")
    return float(r[0]) / float(r[1] if len(r) > 1 else 1)


def render_seg(seg, out):
    src = os.path.join(CLIPS, seg["clip"] + ".mp4")
    iw, ih = probe_size(src)
    cx, cy, z = seg.get("cx", 0.5), seg.get("cy", 0.5), seg.get("z", 1.0)
    n = int(round(seg["dur"] * FPS))
    p = seg.get("punch")
    if p:
        s0, ramp, z1 = int(p[0] * FPS), max(1, int(p[1] * FPS)), p[2]
        # smoothstep ease from z to z1 over `ramp` frames starting at frame s0 (on = output frame number)
        u = f"min(1,max(0,(on-{s0})/{ramp}))"
        zexpr = f"{z}+({z1}-{z})*({u})*({u})*(3-2*({u}))"
    else:
        zexpr = f"{z}"
    pan = seg.get("pan")  # [cx1, cy1]: drift the centre over the segment
    if pan:
        cxe = f"({cx}+({pan[0]}-{cx})*on/{max(1, n - 1)})"
        cye = f"({cy}+({pan[1]}-{cy})*on/{max(1, n - 1)})"
    else:
        cxe, cye = f"{cx}", f"{cy}"
    xexpr = f"max(0,min(iw-iw/zoom,{cxe}*iw-iw/zoom/2))"
    yexpr = f"max(0,min(ih-ih/zoom,{cye}*ih-ih/zoom/2))"
    vf = f"zoompan=z='{zexpr}':x='{xexpr}':y='{yexpr}':d=1:s={W}x{H}:fps={FPS}"
    if seg.get("grade"):
        vf += "," + seg["grade"]
    vf += ",setsar=1,format=yuv420p"
    if seg.get("freeze"):
        ff("-ss", f"{seg['src']:.3f}", "-i", src, "-frames:v", "1", out + ".png")
        ff("-loop", "1", "-framerate", str(FPS), "-i", out + ".png", "-frames:v", str(n), "-vf", vf,
           "-c:v", "libx264", "-preset", "fast", "-crf", "10", out)
        os.remove(out + ".png")
    else:
        sp = seg.get("speed", 1.0)
        pre = f"setpts=PTS/{sp},fps={FPS}," if sp != 1.0 else f"fps={FPS},"
        cut = seg.get("cutout")  # [[a, b], ...] clip seconds where the game froze while filming (render stall): dropped,
        if cut:                  # and the rest re-timed back to back, so the motion runs on without a hitch
            rate = probe_rate(src)
            keep = "+".join(f"between(t,{a - seg['src']:.4f},{b - seg['src']:.4f})" for a, b in cut)
            pre = f"select='not({keep})',setpts=N/({rate}*TB)," + pre
        ff("-ss", f"{seg['src']:.3f}", "-i", src, "-frames:v", str(n), "-vf", pre + vf, "-an",
           "-c:v", "libx264", "-preset", "fast", "-crf", "10", out)


def callout_png(text, path, size=96, colour=(255, 214, 64), sub=None):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(TITAN, size)
    d.text((W // 2, H - 170), text, font=f, fill=colour, anchor="mm", stroke_width=9, stroke_fill=(35, 22, 10))
    if sub:
        d.text((W // 2, H - 85), sub, font=ImageFont.truetype(TITAN, 52), fill=(255, 255, 255), anchor="mm",
               stroke_width=6, stroke_fill=(35, 22, 10))
    im.save(path)


def endcard_png(path, title, line1, line2):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    size = 132
    while ImageDraw.Draw(Image.new("RGBA", (1, 1))).textlength(title, font=ImageFont.truetype(TITAN, size)) > W - 220:
        size -= 4
    d.text((W // 2, 430), title, font=ImageFont.truetype(TITAN, size), fill=(255, 214, 64), anchor="mm",
           stroke_width=11, stroke_fill=(35, 22, 10))
    d.text((W // 2, 610), line1, font=ImageFont.truetype(TITAN, 70), fill=(255, 255, 255), anchor="mm",
           stroke_width=8, stroke_fill=(35, 22, 10))
    d.text((W // 2, 720), line2, font=ImageFont.truetype(TITAN, 70), fill=(255, 255, 255), anchor="mm",
           stroke_width=8, stroke_fill=(35, 22, 10))
    im.save(path)


def credit_png(text, path, size=26):
    """A small music credit line (CC BY), wrapped to fit, at the bottom of the frame."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(TITAN, size)
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=f) > W - 200 and cur:
            lines.append(cur)
            cur = w
        else:
            cur = t
    lines.append(cur)
    y = H - 30 - (len(lines) - 1) * (size + 8)
    for ln in lines:
        d.text((W // 2, y), ln, font=f, fill=(235, 235, 235), anchor="mm", stroke_width=3, stroke_fill=(20, 14, 8))
        y += size + 8
    im.save(path)


# ---------- sound ----------
EFFECTS = json.load(open(os.path.join(HERE, "effects-map.json")))
SFXDIR = os.path.join(RAW, "sfx")
# Level per effect for the mix (the game's own volume is multiplied in), and the shortest gap between two of a kind.
MIX = {
    "lightningstart": (1.0, 0.25), "lightningfire": (1.0, 0.09), "lightningend": (0.8, 0.3),
    "snipe1": (0.9, 0.12), "laser": (0.8, 0.12), "railgun1": (0.8, 0.15), "splash1": (0.6, 0.12),
    "magma1": (1.0, 0.15), "magma2": (1.0, 0.15), "quake": (1.0, 0.3), "icannon": (0.8, 0.15), "isniper": (0.8, 0.15),
    "bunkerdoor": (1.0, 0.3), "trap": (0.9, 0.2), "trapheavy": (0.9, 0.2),
    "monsterland1": (0.55, 0.07), "monsterland2": (0.55, 0.07), "monsterland3": (0.55, 0.07), "monsterlanddave": (1.0, 0.1),
    "splat1": (0.45, 0.08), "splat2": (0.45, 0.08), "splat3": (0.45, 0.08), "splat5": (0.45, 0.08),
    "hit1": (0.9, 0.06), "hit2": (0.9, 0.06), "hit3": (0.9, 0.06), "hit4": (0.9, 0.06),
    "ihit1": (0.6, 0.08), "ihit2": (0.6, 0.08), "ihit3": (0.6, 0.08), "ihit4": (0.6, 0.08), "ihit5": (0.6, 0.08),
    "damage1": (0.8, 0.12), "damage2": (0.8, 0.12), "damage3": (0.8, 0.12),
    "destroy1": (1.0, 0.15), "destroy2": (1.0, 0.15), "destroy3": (1.0, 0.15), "destroy4": (1.0, 0.15),
    "destroytownhall": (1.0, 0.5), "imonster1": (0.4, 0.3), "imonster2": (0.4, 0.3), "imonster3": (0.4, 0.3),
    "imonster4": (0.4, 0.3), "click1": (0.7, 0.05), "close": (0.6, 0.1), "dig": (0.7, 0.2), "arise": (0.8, 0.2),
}
_cache = {}


def sound(name):
    if name not in _cache:
        p = os.path.join(SFXDIR, name + ".mp3")
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
                             capture_output=True, check=True).stdout
        _cache[name] = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
    return _cache[name]


def sfx_events(seg, start):
    """Events of one segment, on the trailer's clock."""
    if seg.get("freeze") or not seg.get("sfx", 0):
        return []
    base = os.path.join(CLIPS, seg["clip"])
    if not os.path.exists(base + ".sfx.json"):
        return []
    meta = json.load(open(base + ".meta.json"))
    out = []
    for e in json.load(open(base + ".sfx.json")):
        t = (e["at"] - meta["perf0"]) / 1000.0
        sp = seg.get("speed", 1.0)
        if seg["src"] <= t < seg["src"] + seg["dur"] * sp and e["effect"] in MIX and e["effect"] in EFFECTS:
            if e["effect"] in seg.get("mute", []):
                continue
            out.append((start + (t - seg["src"]) / sp, e["effect"], seg["sfx"]))
    return out


def mix(edl, music_path, out_wav, total):
    n = int(total * SR)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", music_path, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    mus = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)[:n].copy()
    if len(mus) < n:
        mus = np.vstack([mus, np.zeros((n - len(mus), 2), np.float32)])
    for a, b, g in edl.get("music_gain", []):  # [from_s, to_s, dB] with 50 ms ramps
        i0, i1 = int(a * SR), int(b * SR)
        env = np.ones(n, np.float32)
        env[i0:i1] = 10 ** (g / 20)
        k = int(0.05 * SR)
        env = np.convolve(env, np.ones(k) / k, mode="same").astype(np.float32)
        mus *= env[:, None]
    sfx = np.zeros((n, 2), np.float32)
    events = []
    t = 0.0
    for seg in edl["segments"]:
        events += sfx_events(seg, t)
        t += seg["dur"] - seg.get("xf_in", 0)
    events.sort()
    last = {}
    window = []
    placed = 0
    for tt, name, g in events:
        lvl, gap = MIX[name]
        if tt - last.get(name, -9) < gap:
            continue
        window = [w for w in window if tt - w < 0.1]
        if len(window) >= edl.get("max_per_100ms", 5):
            continue
        last[name] = tt
        window.append(tt)
        s = sound(name) * (lvl * EFFECTS[name]["vol"] * g)
        i = int(tt * SR)
        j = min(n, i + len(s))
        if i < n:
            sfx[i:j] += s[: j - i]
            placed += 1
    sfx *= 10 ** (edl.get("sfx_db", 0) / 20)
    for f, a, d, g, fade in edl.get("beds", []):  # the game's own ambient beds (CC0), e.g. under the end card
        b = sound(f)[: int(d * SR)].copy() * (10 ** (g / 20))
        k = int(fade * SR)
        b[:k] *= np.linspace(0, 1, k)[:, None]
        b[-k:] *= np.linspace(1, 0, k)[:, None]
        i = int(a * SR)
        j = min(n, i + len(b))
        sfx[i:j] += b[: j - i]
    for a, b in edl.get("sfx_mute", []):  # stopdowns: the effects bus fades out (40 ms) and stays silent
        i0, i1 = int(a * SR), int(b * SR)
        k = int(0.04 * SR)
        sfx[max(0, i0 - k):i0] *= np.linspace(1, 0, min(k, i0))[:, None]
        sfx[i0:i1] = 0
    # soft-limit the effects bus on its own, then sum with the music and limit the whole
    sfx = np.tanh(sfx * 1.2) / 1.2
    out = mus + sfx
    peak = np.max(np.abs(out))
    out = np.tanh(out * 1.1) / np.tanh(1.1) * 0.89 * 10 ** (edl.get("master_db", 0) / 20)
    tail = int(edl.get("fade_out", 0.6) * SR)
    out[-tail:] *= np.linspace(1, 0, tail)[:, None]
    out.astype(np.float32).tofile(out_wav + ".f32")
    ff("-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", out_wav + ".f32", out_wav)
    os.remove(out_wav + ".f32")
    print(f"sfx placed {placed} of {len(events)}; pre-limit peak {peak:.2f}")


def main():
    edl = json.load(open(sys.argv[1]))
    music, out = sys.argv[2], sys.argv[3]
    # optional 4th argument: a shared work folder name, so several cuts of one picture reuse the rendered segments
    work = os.path.join(RAW, "edit-work", sys.argv[4] if len(sys.argv) > 4 else os.path.splitext(os.path.basename(out))[0])
    os.makedirs(work, exist_ok=True)
    segs = edl["segments"]
    # 1. segments (cached by their spec)
    files = []
    for i, seg in enumerate(segs):
        key = json.dumps({k: v for k, v in seg.items() if k not in ("sfx", "mute", "note", "xf_in", "group")}, sort_keys=True)
        h = hashlib.md5(key.encode()).hexdigest()[:10]
        f = os.path.join(work, f"s{i:02d}-{h}.mp4")
        if not os.path.exists(f):
            for old in os.listdir(work):
                if old.startswith(f"s{i:02d}-"):
                    os.remove(os.path.join(work, old))
            render_seg(seg, f)
        files.append(f)
    # 2. join: hard cuts, except segments whose `xf_in` > 0 cross-fade into the one before
    inputs, chains = [], []
    for f in files:
        inputs += ["-i", f]
    for i in range(len(files)):
        chains.append(f"[{i}:v]setpts=PTS-STARTPTS,fps={FPS},settb=AVTB,format=yuv420p[n{i}]")
    label = "[n0]"
    t = segs[0]["dur"]
    for i in range(1, len(segs)):
        xf = segs[i].get("xf_in", 0)
        nl = f"[v{i}]"
        if xf > 0:
            chains.append(f"{label}[n{i}]xfade=transition=fade:duration={xf}:offset={t - xf:.4f},settb=AVTB{nl}")
            t += segs[i]["dur"] - xf
        else:
            chains.append(f"{label}[n{i}]concat=n=2:v=1:a=0,settb=AVTB{nl}")
            t += segs[i]["dur"]
        label = nl
    total = t
    # 3. text overlays
    ov_inputs = []
    k = len(files)
    for j, c in enumerate(edl.get("callouts", [])):
        png = os.path.join(work, os.path.splitext(os.path.basename(out))[0] + f"-callout{j}.png")
        if c.get("endcard"):
            endcard_png(png, *c["endcard"])
        elif c.get("credit"):
            credit_png(c["credit"], png, c.get("size", 26))
        else:
            callout_png(c["text"], png, c.get("size", 96), tuple(c.get("colour", (255, 214, 64))), c.get("sub"))
        ov_inputs += ["-loop", "1", "-framerate", str(FPS), "-t", f"{total:.3f}", "-i", png]
        a, b = c["at"], c["at"] + c["dur"]
        fi = c.get("fade", 0.12)
        chains.append(f"[{k + j}:v]format=rgba,fade=t=in:st={a}:d={fi}:alpha=1,fade=t=out:st={b - fi}:d={fi}:alpha=1[c{j}]")
        chains.append(f"{label}[c{j}]overlay=0:0:enable='between(t,{a},{b})'[o{j}]")
        label = f"[o{j}]"
    graph = ";".join(chains)
    video = os.path.join(work, os.path.splitext(os.path.basename(out))[0] + "-video.mp4")
    ff(*inputs, *ov_inputs, "-filter_complex", graph, "-map", label, "-t", f"{total:.3f}", "-r", str(FPS),
       "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", video)
    wav = os.path.join(work, os.path.splitext(os.path.basename(out))[0] + "-mix.wav")
    mix(edl, music, wav, total)
    ff("-i", video, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
       "-movflags", "+faststart", "-shortest", out)
    print("total", round(total, 3), "->", out)


if __name__ == "__main__":
    main()
