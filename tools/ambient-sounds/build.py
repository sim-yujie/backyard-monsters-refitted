"""Build the living yard's ambient sounds from real CC0 field recordings.

    python build.py <cache dir> <out dir>

<cache dir> holds the Freesound previews named <sound id>.ogg (fetch.py downloads
them; sources.json lists every one with its author, page and licence). <out dir>
gets the finished beds (seamless loops) and one-shot sprites as .ogg + .mp3, and
sprites.json with each one-shot's [start, length] in seconds.

Beds are continuous loops (rain, wind, insects...). Each is built from several
stretches of one or more recordings, cross-faded, with slow random level curves
that end where they start, then the last seconds cross-fade into the first, so the
loop has no seam. One-shots (single bird calls, owl hoots, frogs, summer insects)
are cut from recordings, cleaned and packed into one file per kind; the game plays
them at random gaps so nothing repeats on a fixed cycle.

Setup (ffmpeg on PATH):
    uv venv .venv && VIRTUAL_ENV=.venv uv pip install numpy scipy matplotlib pyloudnorm
    .venv/bin/python fetch.py cache
    .venv/bin/python build.py cache ../../server/public/assets/sounds/ambient/shared
    .venv/bin/python qa.py ../../server/public/assets/sounds/ambient/shared /tmp/loops.png   # loudness, seams, repeats
    .venv/bin/python samples.py ../../server/public/assets/sounds/ambient/shared /tmp/samples  # desk samples

Numbers here are the mix: every bed is normalised to its own loudness (LUFS) so
the beds sit right against each other; the game's per-sound `volume` trims on top.
"""
import json
import os
import sys

import numpy as np
import pyloudnorm

from audiolib import SR, chain, denoise, encode, fade, highpass, level_out, limit, load, lowpass, periodic_env, sec, wrap_loop

CACHE = OUT = None  # set by setup()
OUT_SR = 32000
METER = pyloudnorm.Meter(SR)


def setup(cache, out):
    global CACHE, OUT
    CACHE, OUT = cache, out
    os.makedirs(out, exist_ok=True)


def src(sid):
    return os.path.join(CACHE, f"{sid}.ogg")


def take(sid, spans, xfade=3.0, hp=None, lp=None, channels=2):
    """Stretches [(start, end), ...] of one recording, level-matched and cross-faded."""
    parts = []
    for a, b in spans:
        x = load(src(sid), a, b, channels)
        if hp:
            x = highpass(x, hp)
        if lp:
            x = lowpass(x, lp)
        parts.append(x)
    ref = np.mean([np.sqrt(np.mean(p ** 2)) for p in parts])
    parts = [p * ref / (np.sqrt(np.mean(p ** 2)) + 1e-12) for p in parts]
    return chain(parts, xfade) if len(parts) > 1 else parts[0]


def fit(x, n, offset=0.0):
    """Cut to n samples. A shorter layer fades out and rests (silent) for the rest of the loop, starting at
    `offset` seconds, so a short recording is never heard twice in one loop."""
    if len(x) >= n:
        return x[:n]
    y = np.zeros((n, x.shape[1]))
    a = sec(offset)
    part = fade(x, 8.0, 8.0)[: n - a]  # slow in and out: no layer arrives or leaves abruptly
    y[a:a + len(part)] = part
    return y


def lufs(x):
    return METER.integrated_loudness(x)


def to_lufs(x, target):
    return x * 10 ** ((target - lufs(x)) / 20)


def bed(name, seconds, layers, target, xfade=6.0, seed=1, ratio=3.0):
    """Sum `layers` [(audio, gain_db, env)] to `seconds` + xfade, wrap into a loop, normalise to `target` LUFS."""
    n = sec(seconds + xfade)
    mix = np.zeros((n, 2))
    for i, layer in enumerate(layers):
        x, gain_db, env = layer[:3]
        x = fit(x, n, layer[3] if len(layer) > 3 else 0.0) * 10 ** (gain_db / 20)
        if env is not None:
            lo, hi, every, hold = env
            x = x * periodic_env(n, every, lo, hi, seed * 100 + i, floor_hold=hold)[:, None]
        mix += x
    loop = wrap_loop(mix, xfade)
    loop = level_out(level_out(loop, ratio), ratio)  # steady for hours: swells stay, jumps go
    for _ in range(3):  # normalise, then limit spikes to -1 dBFS, which lowers loudness a little: repeat
        loop = limit(to_lufs(loop, target))
    encode(loop, os.path.join(OUT, name), 64, 80, out_sr=OUT_SR)
    return loop


def noise_profile(x, win=0.5, count=8):
    """The quietest windows of a recording, as its background-noise sample."""
    h = sec(win)
    k = len(x) // h
    e = [np.mean(x[i * h:(i + 1) * h] ** 2) for i in range(k)]
    idx = np.argsort(e)[:count]
    return np.concatenate([x[i * h:(i + 1) * h] for i in idx])


def one_shot(sid, a, b, hp=None, lp=None, clean=1.5, fin=0.3, fout=0.4, target=-24.0, crest=10.0, channels=1):
    """One call (mono, or stereo with channels=2), cleaned of its recording's hiss, faded, normalised to `target`."""
    whole = load(src(sid), 0, None, channels)
    if hp:
        whole = highpass(whole, hp)
    if lp:
        whole = lowpass(whole, lp)
    x = whole[sec(a):sec(b)]
    if clean:
        x = denoise(x, noise_profile(whole), clean)
    x = fade(x, fin, fout)
    # Background listening (owner, 5 Dec): nothing sharp. Level = RMS of the loud half of the samples (close to
    # short-term loudness for a call); peaks are held to `crest` dB over it (repeat: limiting lowers the level),
    # and every call fades in (`fin`), so a call arrives softly rather than startling.
    def level(y):
        loud = np.sort(np.abs(highpass(y, 100).mean(axis=1)))[len(y) // 2:]
        return 20 * np.log10(np.sqrt(np.mean(loud ** 2)) + 1e-12)

    for _ in range(4):
        x = x * 10 ** ((target - 3 - level(x)) / 20)
        x = limit(x, 10 ** ((target - 3 + crest) / 20), look=0.01, release=0.15)
    return x * 10 ** ((target - 3 - level(x)) / 20)


def sprite(name, clips, gap=0.6):
    """Pack clips (mono (n,1) or stereo (n,2)) one after another with silence between.
    Returns {"stereo": bool, "calls": [[start, length], ...]} (seconds) for sprites.json."""
    ch = max(c.shape[1] for c in clips)
    clips = [np.repeat(c, ch, axis=1) if c.shape[1] < ch else c for c in clips]
    g = np.zeros((sec(gap), ch))
    parts, table, t = [g], [], gap
    for c in clips:
        parts += [c, g]
        table.append([round(t, 3), round(len(c) / SR, 3)])
        t += len(c) / SR + gap
    x = np.concatenate(parts)
    peak = np.max(np.abs(x))
    if peak > 0.89:
        x *= 0.89 / peak
        print(f"  {name}: peak-limited by {20 * np.log10(0.89 / peak):.1f} dB")
    encode(x, os.path.join(OUT, name), 48 * ch, 64 * ch, out_sr=OUT_SR)
    return {"stereo": ch == 2, "calls": table}


def night_and_insect_calls():
    """Owl, frog and summer-insect calls (shared by the Natural and ASMR sets): {sprite name: [clips]}."""
    calls = {}
    # ── Owls (night): tawny owls and one other owl (low-passed: soft, a little distant).
    calls["owl"] = [
        one_shot(465697, 0.0, 4.39, hp=400, lp=4000), one_shot(398734, 0.8, 3.95, hp=200, lp=4000),
        one_shot(688869, 2.1, 4.1, hp=500, lp=4000, clean=2.0), one_shot(688869, 14.3, 16.1, hp=500, lp=4000, clean=2.0),
        one_shot(745208, 5.3, 7.9, hp=500, lp=4000, clean=2.0), one_shot(745208, 26.5, 28.8, hp=500, lp=4000, clean=2.0),
    ]
    # ── Frogs (warm nights): single croaks and short runs.
    calls["frog"] = [
        one_shot(527846, 0.0, 2.1, hp=300, lp=2500), one_shot(527846, 6.1, 7.8, hp=300, lp=2500),
        one_shot(527846, 11.0, 12.4, hp=300, lp=2500), one_shot(527846, 21.9, 27.9, hp=300, lp=2500),
        one_shot(527846, 45.0, 47.5, hp=300, lp=2500),
        one_shot(532235, 11.2, 14.5, hp=150, clean=2.0), one_shot(532235, 19.5, 23.9, hp=150, clean=2.0),
        one_shot(535066, 7.0, 9.4, hp=250, clean=2.0), one_shot(535066, 12.0, 14.7, hp=250, clean=2.0),
    ]
    # ── Summer-day insects: grasshopper bursts and cicada phrases (faded in and out).
    calls["insects"] = [
        one_shot(401939, 3.0, 6.8, hp=3000, clean=0), one_shot(401939, 10.1, 15.3, hp=3000, clean=0),
        one_shot(401939, 18.3, 22.3, hp=3000, clean=0),
        one_shot(272169, 20.0, 30.0, hp=1500, clean=0, fin=2.0, fout=2.5, target=-27),
        one_shot(20064, 15.0, 24.0, hp=1500, clean=0, fin=2.5, fout=2.5, target=-28),
        one_shot(198277, 2.0, 9.0, hp=2500, clean=0, fin=1.5, fout=2.0, target=-28),
    ]
    return calls


def main():
    os.makedirs(OUT, exist_ok=True)
    L = {}

    # ── Rain: steady rain on a city street at night (HP removes the traffic rumble) + rain in a garden, close.
    a = take(852917, [(96, 204)], hp=180)
    b = take(122957, [(146, 250)], hp=150)  # its 96-186 s echo 10-100 s: use one stretch
    L["rain"] = bed("rain", 96, [(a, 0, (0.8, 1.0, 14, 0)), (b, -5, (0.4, 1.0, 11, 0))], -24, seed=2)

    # ── Drizzle: light rural rain (mono, two offsets for width) + soft garden drips + light rain, Tehran.
    r = load(src(200273), 0, None, 1)[:, 0]
    r = highpass(r[:, None], 200)[:, 0]
    wide = np.stack([r[sec(0):sec(95)], np.roll(r, sec(47))[:sec(95)]], axis=1)
    drips = take(640655, [(0, 61)], hp=300)
    light = take(607070, [(0, 35), (45, 86)], hp=250)
    L["drizzle"] = bed("drizzle", 88, [(wide, 0, (0.7, 1.0, 12, 0)), (drips, 2, (0.5, 1.0, 9, 0), 20.0),
                                       (light, -6, (0.3, 1.0, 13, 0))], -29, seed=3)

    # ── Windy: gusts in close trees (natural rise and fall) + strong wind in pines + breeze.
    trees = take(523389, [(4, 138)], hp=90)
    pines = take(390740, [(1, 85)], hp=140)
    L["windy"] = bed("windy", 120, [(trees, 0, None), (pines, -7, (0.3, 1.0, 16, 0))], -27, seed=4)

    # ── Snowstorm: a real snowstorm (wind, blowing snow, the odd whistle) + howling winter wind.
    storm = take(754256, [(3, 123)], hp=70)
    howl = take(117513, [(30, 150)], hp=90)
    L["snowstorm"] = bed("snowstorm", 110, [(storm, 0, (0.75, 1.0, 13, 0)), (howl, -3, (0.4, 1.0, 17, 0))], -24, seed=5)

    # ── Snow: a quiet snowy night in town (soft hush, snow crackle) + light snow and wind, Bavaria.
    hush = take(719961, [(10, 100)], hp=220)
    flakes = take(845502, [(150, 240)], hp=180)
    L["snow"] = bed("snow", 84, [(hush, 0, None), (flakes, -8, (0.3, 1.0, 15, 0.2))], -38, seed=6)

    # ── Breeze (Cloudy, and the faint air under fine days): breeze in pines + calm stretches of close trees.
    br = take(181801, [(0.5, 31)], hp=120)  # its second half copies the first: first half only
    calm = take(523389, [(76, 114)], hp=120)
    calm2 = take(523389, [(121, 138)], hp=120)
    soft = take(390740, [(69, 86)], hp=140, lp=7000)  # after a knock at 67 s
    L["breeze"] = bed("breeze", 80, [(chain([br, calm, calm2, soft], 3.0), 0, (0.5, 1.0, 10, 0))], -36, seed=7)

    # ── Summer night: a chorus mixed from several recordings. The porch recording runs throughout (night air and
    # its crickets); the other singers (high-passed to just the insects, so their rests leave no hole in the air)
    # swell and fall silent on their own slow curves.
    porch = take(333221, [(0, 130)], hp=350)
    field = chain([take(175020, [(0, 60)], hp=1800), take(522299, [(20, 96)], hp=1800)], 4.0)
    woods = take(532301, [(0, 120)], hp=1800)
    katy = chain([take(198369, [(5, 82)], hp=1800), take(196172, [(62, 128)], hp=1800)], 4.0)
    L["night-summer"] = bed("night-summer", 120, [(porch, 0, (0.55, 1.0, 14, 0)), (field, -3, (0.0, 1.0, 12, 0.25)),
                                                  (woods, -4, (0.0, 1.0, 15, 0.3)), (katy, -9, (0.0, 1.0, 18, 0.35))],
                            -29, seed=8)

    # ── Spring / autumn night: the night air (the recordings below 1.5 kHz) runs on; two thin layers of crickets
    # come and go with real rests, often both silent.
    air = chain([take(331444, [(0, 110)], hp=200, lp=1500), take(333221, [(140, 160)], hp=350, lp=1500)], 4.0)
    soft = chain([take(331444, [(0, 110)], hp=1800), take(333221, [(140, 160)], hp=1800)], 4.0)
    lone = chain([take(175020, [(0, 60)], hp=1800), take(522299, [(110, 180)], hp=1800)], 4.0)
    L["night-mild"] = bed("night-mild", 120, [(air, -2, (0.7, 1.0, 15, 0)), (soft, 0, (0.0, 1.0, 13, 0.3)),
                                              (lone, -5, (0.0, 1.0, 17, 0.45))], -35, seed=9)

    # ── Winter night: the near-silence of a winter night (soft air, the odd breath of wind).
    still = take(845502, [(105, 200)], hp=150, lp=6000)
    L["night-winter"] = bed("night-winter", 88, [(still, 0, (0.4, 1.0, 14, 0))], -42, seed=10)

    sprites = {}
    # ── Birds (day, fine weather): single phrases of blackbird, wren, robin, sparrow and one small songbird.
    sprites["birds"] = sprite("birds", [
        one_shot(346853, 6.1, 11.3, hp=1200), one_shot(346853, 14.8, 19.3, hp=1200),
        one_shot(346853, 24.1, 27.8, hp=1200), one_shot(346853, 70.9, 75.1, hp=1200),
        one_shot(346853, 122.4, 127.2, hp=1200),
        one_shot(734533, 13.6, 21.6, hp=2000), one_shot(734533, 50.1, 58.5, hp=2000),
        one_shot(671058, 14.4, 17.3, hp=2200, clean=2.0), one_shot(671058, 19.2, 22.8, hp=2200, clean=2.0),
        one_shot(671058, 32.2, 34.5, hp=2200, clean=2.0),
        one_shot(404663, 3.8, 8.2, hp=1800), one_shot(404663, 11.2, 16.1, hp=1800),
        one_shot(164483, 1.7, 4.2, hp=1500, clean=0),
        one_shot(565058, 1.4, 5.8, hp=1500, clean=2.0), one_shot(565058, 49.7, 54.6, hp=1500, clean=2.0),
    ])
    for name, clips in night_and_insect_calls().items():
        sprites[name] = sprite(name, clips)
    with open(os.path.join(OUT, "sprites.json"), "w") as f:
        json.dump(sprites, f, indent=1)

    for name, x in L.items():
        print(f"{name:13} {len(x) / SR:6.1f}s  {lufs(x):6.1f} LUFS")
    for name, t in sprites.items():
        print(f"{name:13} {len(t['calls'])} calls")


if __name__ == "__main__":
    setup(sys.argv[1], sys.argv[2])
    main()
