"""Render Review Desk samples of the living yard's sounds, mixed the way the game will play them.

    python samples.py <built sounds dir> <samples out dir>

Beds play at their file level (the build balanced them); one-shots are dropped in
at random gaps with a random level, pan, pitch and (some) a distant muffle, the
same rules the game's scheduler uses (see ONE_SHOTS). Seeds are fixed so the
samples are reproducible. Writes mp3 (128 kbps) and a waveform PNG per sample.
"""
import json
import os
import subprocess
import sys

import matplotlib
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from audiolib import SR, limit, lowpass, pan  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

SRC, OUT = sys.argv[1], sys.argv[2]
SPRITES = json.load(open(os.path.join(SRC, "sprites.json")))


def decode(name, channels=2):
    raw = subprocess.run(["ffmpeg", "-v", "quiet", "-i", os.path.join(SRC, f"{name}.ogg"), "-ac", str(channels), "-ar",
                          str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, channels).astype(np.float64)


CACHE = {}


def get(name, channels=2):
    if (name, channels) not in CACHE:
        CACHE[(name, channels)] = decode(name, channels)
    return CACHE[(name, channels)]


# One-shot rules (seconds between calls, level range in dB, chance of a distant muffle).
ONE_SHOTS = {
    "birds-spring": ("birds", (5, 18), (-6, 2), 0.35),
    "birds-summer": ("birds", (6, 22), (-6, 2), 0.35),
    "birds-autumn": ("birds", (10, 30), (-8, 0), 0.4),
    "birds-winter": ("birds", (18, 50), (-10, -2), 0.5),
    "insects-summer": ("insects", (15, 45), (-9, -1), 0.3),
    "owl": ("owl", (45, 150), (-10, -2), 0.5),
    "owl-winter": ("owl", (60, 180), (-12, -4), 0.6),
    "frog-summer": ("frog", (12, 45), (-12, -3), 0.3),
    "frog-spring": ("frog", (20, 60), (-14, -5), 0.4),
}


def bed(name, seconds, start=0.0, gain_db=0.0):
    x = get(name)
    n = int(seconds * SR)
    i = (int(start * SR) + np.arange(n)) % len(x)
    return x[i] * 10 ** (gain_db / 20)


def shots(rule, seconds, seed, first=None, weight=None):
    """The one-shots of `rule` over `seconds`, as audio. `weight(t)` (0-1) thins them out (dusk); `first` = time of
    the first call (else a random gap from the start)."""
    sprite, (gmin, gmax), (lmin, lmax), muffle = ONE_SHOTS[rule]
    table = SPRITES[sprite]
    src = get(sprite, 1)[:, 0]
    rng = np.random.default_rng(seed)
    out = np.zeros((int(seconds * SR), 2))
    t = first if first is not None else rng.uniform(gmin * 0.3, gmin)
    last = -1
    while t < seconds:
        w = 1.0 if weight is None else weight(t)
        if rng.random() < w:
            k = rng.integers(len(table))
            if k == last:
                k = (k + 1) % len(table)
            last = k
            start, length = table[k]
            clip = src[int(start * SR):int((start + length) * SR)]
            rate = rng.uniform(0.94, 1.06)
            clip = np.interp(np.arange(0, len(clip) - 1, rate), np.arange(len(clip)), clip)
            level = rng.uniform(lmin, lmax)
            if rng.random() < muffle:
                clip = lowpass(clip[:, None], 3500)[:, 0]
                level -= 5
            st = pan(clip * 10 ** (level / 20), rng.uniform(-0.7, 0.7))
            a = int(t * SR)
            b = min(len(out), a + len(st))
            out[a:b] += st[: b - a]
        t += rng.uniform(gmin, gmax)
    return out


def ramp(seconds, points):
    """A level curve through [(t, value), ...]."""
    t = np.arange(int(seconds * SR)) / SR
    xs, ys = zip(*points)
    return np.interp(t, xs, ys)[:, None]


def write(name, x, title):
    x = limit(x, 0.89)
    path = os.path.join(OUT, f"{name}.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", "128k", path], input=x.astype(np.float32).tobytes(), check=True)
    return name, x, title


def main():
    os.makedirs(OUT, exist_ok=True)
    S = 25
    made = []
    made.append(write("drizzle", bed("drizzle", S, 10), "Drizzle (light patter)"))
    made.append(write("rain", bed("rain", S, 30), "Rain (steady)"))
    made.append(write("windy", bed("windy", S, 25), "Windy (gusts)"))
    made.append(write("snowstorm", bed("snowstorm", S, 40), "Snowstorm (howling, blowing)"))
    made.append(write("snow", bed("snow", S, 5), "Snow (soft hush, very quiet)"))
    made.append(write("cloudy", bed("breeze", S, 0), "Cloudy (soft breeze)"))
    made.append(write("day-summer", bed("breeze", S, 30, -8) + shots("birds-summer", S, 11, first=1.5)
                      + shots("insects-summer", S, 12, first=9.0), "Summer day, fine weather"))
    made.append(write("day-spring", bed("breeze", S, 50, -8) + shots("birds-spring", S, 13, first=1.0),
                      "Spring day, fine weather"))
    made.append(write("day-winter", bed("breeze", S, 10, -10) + shots("birds-winter", S, 14, first=4.0),
                      "Winter day, fine weather"))
    made.append(write("night-summer", bed("night-summer", S, 20) + shots("frog-summer", S, 15, first=6.0)
                      + shots("owl", S, 16, first=15.0), "Summer night"))
    made.append(write("night-spring-autumn", bed("night-mild", S, 0) + shots("frog-spring", S, 17, first=12.0),
                      "Spring / autumn night"))
    made.append(write("night-winter", bed("night-winter", S, 30) + shots("owl-winter", S, 18, first=10.0),
                      "Winter night"))

    # Day to night, dry summer, 60 s: day (birds, an insect) -> dusk (birds thin out, crickets rise) -> night.
    T = 60
    day = ramp(T, [(0, 1), (22, 1), (40, 0), (T, 0)])
    night = ramp(T, [(0, 0), (24, 0), (44, 1), (T, 1)])
    demo = (bed("breeze", T, 0, -8) * (0.4 + 0.6 * day) + bed("night-summer", T, 0) * night
            + shots("birds-summer", T, 21, first=1.0, weight=lambda t: float(np.interp(t, [0, 24, 38], [1, 0.8, 0])))
            + shots("insects-summer", T, 22, first=10.0, weight=lambda t: 1.0 if t < 26 else 0.0)
            + shots("frog-summer", T, 23, first=46.0, weight=lambda t: 1.0 if t > 42 else 0.0)
            + shots("owl", T, 24, first=52.0, weight=lambda t: 1.0 if t > 48 else 0.0))
    made.append(write("day-to-night-summer", demo, "Day to night, dry summer (60 s)"))

    fig, axes = plt.subplots(len(made), 1, figsize=(14, 1.3 * len(made)))
    for ax, (name, x, title) in zip(axes, made):
        m = x.mean(axis=1)
        w = SR // 20
        db = 20 * np.log10(np.sqrt(np.convolve(m ** 2, np.ones(w) / w, "same")[::w // 4]) + 1e-9)
        ax.plot(np.arange(len(db)) * (w // 4) / SR, db, color="#2a7", lw=0.7)
        ax.set_ylim(-75, -5)
        ax.set_xlim(0, 60)
        ax.set_ylabel("dBFS", fontsize=7)
        ax.grid(alpha=0.3)
        ax.set_title(f"{name}.mp3 - {title}", loc="left", fontsize=9)
    plt.tight_layout()
    plt.savefig(os.path.join(OUT, "samples-waveforms.png"), dpi=70)


if __name__ == "__main__":
    main()
