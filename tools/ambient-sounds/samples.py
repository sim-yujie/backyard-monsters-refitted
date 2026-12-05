"""Render Review Desk samples of the living yard's sounds, mixed the way the game will play them.

    python samples.py <built sounds dir> <samples out dir> [file prefix, e.g. ASMR-]
    python samples.py <built sounds dir> <out dir> --hour     # the one-hour repeat / loudness check

The owner's use (5 Dec): a relaxing background left on for hours while working or
studying, often in Yard view. So the play rules (ONE_SHOTS, BedStream) are calm:
- a bed never plays as a fixed cycle: it plays a stretch (25-50 s), then cross-fades
  (5 s) to a random other point of its loop, so over an hour nothing comes round on
  a schedule;
- one-shots (birds, owl, frog, insects) are rare, soft, often muffled (distant),
  faded in, at random gaps, levels, pans and a slight pitch change, never the same
  call twice running;
- weather and time changes cross-fade over several seconds.
The game's scheduler will follow the same rules. Seeds are fixed (reproducible).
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

SRC = sys.argv[1]
OUT = sys.argv[2]
PREFIX = sys.argv[3] if len(sys.argv) > 3 and not sys.argv[3].startswith("--") else ""
SPRITES = json.load(open(os.path.join(SRC, "sprites.json")))

# Rare, soft, a little distant (owner, 5 Dec: background for work or study).
# rule: (sprite, gap range s, level range dB, chance of a distant muffle)
ONE_SHOTS = {
    "birds-spring": ("birds", (15, 50), (-16, -9), 0.5),
    "birds-summer": ("birds", (20, 60), (-16, -9), 0.5),
    "birds-autumn": ("birds", (25, 70), (-17, -10), 0.55),
    "birds-winter": ("birds", (45, 120), (-18, -11), 0.6),
    "insects-summer": ("insects", (60, 150), (-17, -10), 0.5),
    "owl": ("owl", (90, 240), (-14, -7), 0.6),
    "owl-winter": ("owl", (120, 300), (-16, -8), 0.7),
    "frog-summer": ("frog", (20, 70), (-14, -6), 0.5),
    "frog-spring": ("frog", (35, 100), (-16, -8), 0.6),
}
FADE_IN = 0.25  # extra fade on every call as it starts (on top of the file's own)

_cache = {}


def get(name):
    """A built sound as float (n, 2)."""
    if name not in _cache:
        raw = subprocess.run(["ffmpeg", "-v", "quiet", "-i", os.path.join(SRC, f"{name}.ogg"), "-ac", "2", "-ar",
                              str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
        _cache[name] = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
    return _cache[name]


class BedStream:
    """A bed played as random stretches with cross-fades between them (no fixed cycle)."""

    def __init__(self, name, seed, gain_db=0.0, stretch=(25, 50), xfade=5.0):
        self.x = get(name)
        self.rng = np.random.default_rng(seed)
        self.gain = 10 ** (gain_db / 20)
        self.stretch, self.nx = stretch, int(xfade * SR)
        self.pos = int(self.rng.integers(len(self.x)))
        self.left = int(self.rng.uniform(*stretch) * SR)
        self.fade = None  # (old pos, samples done)

    def _read(self, pos, n):
        return self.x[(pos + np.arange(n)) % len(self.x)]

    def next(self, n):
        out = np.zeros((n, 2))
        i = 0
        while i < n:
            if self.fade is None and self.left <= 0:
                jump = int(self.rng.uniform(0.2, 0.8) * len(self.x))  # somewhere well away from here
                self.fade = (self.pos, 0)
                self.pos = (self.pos + jump) % len(self.x)
                self.left = int(self.rng.uniform(*self.stretch) * SR)
            step = n - i if self.fade is None else min(n - i, self.nx - self.fade[1])
            if self.fade is None:
                step = min(step, self.left)
                out[i:i + step] = self._read(self.pos, step)
            else:
                old, done = self.fade
                t = (done + np.arange(step))[:, None] / self.nx
                out[i:i + step] = self._read(old, step) * np.cos(t * np.pi / 2) + self._read(self.pos, step) * np.sin(
                    t * np.pi / 2)
                self.fade = (old + step, done + step) if done + step < self.nx else None
            self.pos = (self.pos + step) % len(self.x)
            self.left -= step
            i += step
        return out * self.gain


class ShotStream:
    """Random one-shots of one rule; `weight(t)` (0-1, seconds since start) thins them (dusk, weather)."""

    def __init__(self, rule, seed, first=None, weight=None):
        sprite, self.gaps, self.levels, self.muffle = ONE_SHOTS[rule]
        info = SPRITES[sprite]
        self.calls, self.stereo = info["calls"], info["stereo"]
        self.src = get(sprite)
        self.rng = np.random.default_rng(seed)
        self.weight = weight
        self.t = 0
        self.next_at = int((first if first is not None else self.rng.uniform(*self.gaps) * 0.6) * SR)
        self.last = -1
        self.pending = []  # (start sample, audio)
        self.log = []  # (time s, call index)

    def _make(self):
        k = int(self.rng.integers(len(self.calls)))
        if k == self.last:
            k = (k + 1) % len(self.calls)
        self.last = k
        start, length = self.calls[k]
        clip = self.src[int(start * SR):int((start + length) * SR)]
        rate = self.rng.uniform(0.96, 1.04)
        idx = np.arange(0, len(clip) - 1, rate)
        clip = np.stack([np.interp(idx, np.arange(len(clip)), clip[:, c]) for c in range(2)], axis=1)
        level = self.rng.uniform(*self.levels)
        if self.rng.random() < self.muffle:
            clip = lowpass(clip, 3000)
            level -= 4
        f = int(FADE_IN * SR)
        clip[:f] *= np.linspace(0, 1, f)[:, None]
        clip *= 10 ** (level / 20)
        if not self.stereo:
            clip = pan(clip[:, 0], self.rng.uniform(-0.6, 0.6))
        return k, clip

    def next(self, n):
        out = np.zeros((n, 2))
        end = self.t + n
        while self.next_at < end:
            w = 1.0 if self.weight is None else self.weight(self.next_at / SR)
            if self.rng.random() < w:
                k, clip = self._make()
                self.pending.append((self.next_at, clip))
                self.log.append((self.next_at / SR, k))
            self.next_at += int(self.rng.uniform(*self.gaps) * SR)
        keep = []
        for at, clip in self.pending:
            a, b = max(at, self.t), min(at + len(clip), end)
            if a < b:
                out[a - self.t:b - self.t] += clip[a - at:b - at]
            if at + len(clip) > end:
                keep.append((at, clip))
        self.pending = keep
        self.t = end
        return out


def render(seconds, parts):
    """parts: [(stream, curve or None)], curve(t array) -> gain; mixed in one go."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    mix = np.zeros((n, 2))
    for stream, curve in parts:
        x = stream.next(n)
        mix += x if curve is None else x * curve(t)[:, None]
    return mix


def ramp(points):
    xs, ys = zip(*points)
    return lambda t: np.interp(t, xs, ys)


def write(name, x, title, made):
    x = limit(x, 0.89)
    path = os.path.join(OUT, f"{PREFIX}{name}.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", "128k", path], input=x.astype(np.float32).tobytes(), check=True)
    made.append((f"{PREFIX}{name}", x, title))


def samples():
    os.makedirs(OUT, exist_ok=True)
    S = 25
    made = []
    for i, (name, bedname, title) in enumerate([
            ("drizzle", "drizzle", "Drizzle"), ("rain", "rain", "Rain"), ("windy", "windy", "Windy"),
            ("snowstorm", "snowstorm", "Snowstorm"), ("snow", "snow", "Snow (very quiet)"),
            ("cloudy", "breeze", "Cloudy (soft breeze)")]):
        write(name, render(S, [(BedStream(bedname, 100 + i), None)]), title, made)
    write("day-summer", render(S, [(BedStream("breeze", 11, -5), None), (ShotStream("birds-summer", 12, first=2.0), None),
                                   (ShotStream("insects-summer", 13, first=12.0), None)]), "Summer day, fine", made)
    write("day-spring", render(S, [(BedStream("breeze", 14, -5), None), (ShotStream("birds-spring", 15, first=3.0), None)]),
          "Spring day, fine", made)
    write("day-winter", render(S, [(BedStream("breeze", 16, -7), None), (ShotStream("birds-winter", 17, first=6.0), None)]),
          "Winter day, fine", made)
    write("night-summer", render(S, [(BedStream("night-summer", 18), None), (ShotStream("frog-summer", 19, first=7.0), None),
                                     (ShotStream("owl", 20, first=16.0), None)]), "Summer night", made)
    write("night-spring-autumn", render(S, [(BedStream("night-mild", 21), None),
                                            (ShotStream("frog-spring", 22, first=12.0), None)]), "Spring / autumn night", made)
    write("night-winter", render(S, [(BedStream("night-winter", 23), None), (ShotStream("owl-winter", 24, first=10.0), None)]),
          "Winter night", made)

    # Day to night, dry summer, 60 s: birds thin out and stop, crickets rise over ~20 s.
    T = 60
    day, night = ramp([(0, 1), (22, 1), (42, 0), (T, 0)]), ramp([(0, 0), (24, 0), (44, 1), (T, 1)])
    write("day-to-night-summer", render(T, [
        (BedStream("breeze", 31, -5), lambda t: 0.4 + 0.6 * day(t)), (BedStream("night-summer", 32), night),
        (ShotStream("birds-summer", 33, first=1.5, weight=lambda s: float(np.interp(s, [0, 24, 36], [1, 0.7, 0]))), None),
        (ShotStream("insects-summer", 34, first=12.0, weight=lambda s: 1.0 if s < 26 else 0.0), None),
        (ShotStream("frog-summer", 35, first=48.0, weight=lambda s: 1.0 if s > 44 else 0.0), None)]),
        "Day to night, dry summer (60 s)", made)

    # Study session, 3 min: a rainy evening that eases to drizzle, clears, and becomes a summer night.
    T = 180
    write("study-session", render(T, [
        (BedStream("rain", 41), ramp([(0, 1), (70, 1), (85, 0), (T, 0)])),
        (BedStream("drizzle", 42), ramp([(0, 0), (70, 0), (85, 1), (100, 1), (118, 0), (T, 0)])),
        (BedStream("breeze", 43, -7), ramp([(0, 0), (100, 0), (115, 1), (130, 0.5), (T, 0.5)])),
        (BedStream("night-summer", 44), ramp([(0, 0), (102, 0), (125, 1), (T, 1)])),
        (ShotStream("frog-summer", 45, first=132.0, weight=lambda s: 1.0 if s > 125 else 0.0), None),
        (ShotStream("owl", 46, first=155.0, weight=lambda s: 1.0 if s > 125 else 0.0), None)]),
        "Study session, 3 min: rainy evening -> drizzle -> clear summer night", made)

    fig, axes = plt.subplots(len(made), 1, figsize=(14, 1.3 * len(made)))
    for ax, (name, x, title) in zip(axes, made):
        m = x.mean(axis=1)
        w = SR // 20
        db = 20 * np.log10(np.sqrt(np.convolve(m ** 2, np.ones(w) / w, "same")[::w // 4]) + 1e-9)
        ax.plot(np.arange(len(db)) * (w // 4) / SR, db, color="#2a7", lw=0.6)
        ax.set_ylim(-75, -5)
        ax.set_xlim(0, 180)
        ax.set_ylabel("dBFS", fontsize=7)
        ax.grid(alpha=0.3)
        ax.set_title(f"{name}.mp3 - {title}", loc="left", fontsize=9)
    plt.tight_layout()
    plt.savefig(os.path.join(OUT, f"{PREFIX}samples-waveforms.png"), dpi=65)


def hour_check():
    """One simulated hour of two scenes, played as the game will: repeat check and loudness swing over the hour."""
    import pyloudnorm
    import qa
    meter = pyloudnorm.Meter(SR)
    os.makedirs(OUT, exist_ok=True)
    report = {}
    scenes = {
        "rain": lambda: [BedStream("rain", 51)],
        "summer-night": lambda: [BedStream("night-summer", 52), ShotStream("frog-summer", 53), ShotStream("owl", 54)],
        "summer-day": lambda: [BedStream("breeze", 55, -5), ShotStream("birds-summer", 56), ShotStream("insects-summer", 57)],
    }
    fig, axes = plt.subplots(len(scenes), 2, figsize=(16, 2.6 * len(scenes)))
    for ax, (scene, make) in zip(axes, scenes.items()):
        streams = make()
        feats, sts, moms = [], [], []
        for _ in range(60):  # 60 one-minute chunks
            chunk = sum(s.next(60 * SR) for s in streams)
            feats.append(_features(chunk))
            sts.append(qa.short_term(chunk, meter, wrap=False))
            moms.append(qa.short_term(chunk, meter, win=0.4, hop=0.1, wrap=False))  # momentary loudness
        F = np.concatenate(feats, axis=1)
        st = np.concatenate(sts)
        mom = np.concatenate(moms)
        lags, c = _autocorr(F, 0.05, 3.0)
        # The same bed as a plain fixed loop (what the old player did), for comparison.
        bed = streams[0].x
        plain = _features(np.tile(bed, (int(np.ceil(1200 * SR / len(bed))), 1))[:1200 * SR])
        lp, cp = _autocorr(plain, 0.05, 3.0)
        calls = [s.log for s in streams if isinstance(s, ShotStream)]
        same_gap = []
        for log in calls:
            last = {}
            for t, k in log:
                if k in last:
                    same_gap.append(t - last[k])
                last[k] = t
        report[scene] = {
            "repeat_max_hour": round(float(c.max()), 3), "at_s": round(float(lags[c.argmax()]), 1),
            "repeat_max_plain_loop_20min": round(float(cp.max()), 3), "plain_at_s": round(float(lp[cp.argmax()]), 1),
            "short_term_lra_lu": round(float(np.percentile(st, 95) - np.percentile(st, 10)), 1),
            "short_term_max_min_lu": round(float(st.max() - st.min()), 1),
            "loudest_moment_over_median_lu": round(float(mom.max() - np.median(st)), 1),
            "integrated_lufs": round(float(10 * np.log10(np.mean(10 ** (st / 10)))), 1),
            "one_shots_per_hour": sum(len(l) for l in calls),
            "min_gap_same_call_s": round(min(same_gap), 1) if same_gap else None,
        }
        print(scene, json.dumps(report[scene]))
        ax[0].plot(np.arange(len(st)) * 0.5 / 60, st, lw=0.4)
        ax[0].set_title(f"{scene}: short-term loudness over 1 hour (LRA {report[scene]['short_term_lra_lu']} LU)",
                        loc="left", fontsize=9)
        ax[0].set_xlabel("minutes", fontsize=8)
        ax[1].plot(lp / 60, cp, lw=0.5, color="#c55", label="plain loop")
        ax[1].plot(lags / 60, c, lw=0.5, color="#25a", label="as the game plays it")
        ax[1].set_ylim(-0.1, 1)
        ax[1].legend(fontsize=7)
        ax[1].set_title("repeat check (1 = exact repeat)", fontsize=9)
        ax[1].set_xlabel("shift (minutes)", fontsize=8)
    plt.tight_layout()
    plt.savefig(os.path.join(OUT, f"{PREFIX}hour-check.png"), dpi=60)
    json.dump(report, open(os.path.join(OUT, f"{PREFIX}hour-check.json"), "w"), indent=1)


def _features(x, hop=0.05):
    from scipy import signal
    m = x.mean(axis=1)
    f, _, S = signal.stft(m, SR, nperseg=2048, noverlap=2048 - int(hop * SR))
    S = np.abs(S)
    edges = np.geomspace(150, 14000, 25)
    B = np.log(np.stack([S[(f >= a) & (f < b)].mean(axis=0) for a, b in zip(edges[:-1], edges[1:])]) + 1e-9)
    k = int(2 / hop)
    slow = np.stack([np.convolve(np.pad(b, (k, k), mode="edge"), np.ones(k) / k, "same")[k:-k] for b in B])
    return B - slow


def _autocorr(F, hop, min_shift):
    """Normalised (non-circular) autocorrelation of feature frames at every shift >= min_shift (up to half)."""
    F = F - F.mean(axis=1, keepdims=True)
    n = F.shape[1]
    spec = np.fft.rfft(F, 2 * n, axis=1)
    ac = np.fft.irfft(spec * np.conj(spec), axis=1)[:, :n].sum(axis=0)
    overlap = n - np.arange(n)
    ac = ac / overlap / (ac[0] / n)
    lags = np.arange(n) * hop
    keep = (lags >= min_shift) & (lags <= lags[-1] / 2)
    return lags[keep], ac[keep]


if __name__ == "__main__":
    if "--hour" in sys.argv:
        hour_check()
    else:
        samples()
