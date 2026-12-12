"""Measure the built sounds without listening: loudness, loop seams, repeats.

    python qa.py <out dir> <contact sheet .png>

For every bed (seamless loop) it decodes the .ogg AND the .mp3 and reports
- loudness: integrated LUFS (EBU R128) and sample peak (dBFS);
- seam: the jump across the loop point (end -> start) against the same measure
  everywhere else in the loop (a click would stand far above; 1.0 = ordinary);
  plus the level 1 s before and after the seam;
- repeat: the strongest self-similarity of the loop's spectrum envelope at any
  shift of 3 s or more (circular). A copy-pasted stretch scores near 1; a rain or
  insect texture with no repeated stretch stays well below (~0.3-0.6).
The contact sheet shows each loop played twice (seam in the middle, marked),
its spectrogram, its level, and the repeat curve.
"""
import glob
import json
import os
import subprocess
import sys

import matplotlib
import numpy as np
import pyloudnorm
from scipy import signal

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

SR = 32000


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "quiet", "-i", path, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)


def seam_score(x):
    """Jump across the wrap (last sample -> first) vs typical jumps, using a 2nd difference (clicks show up)."""
    m = x.mean(axis=1)
    d = np.abs(np.diff(m, 2))
    wrap = np.concatenate([m[-3:], m[:3]])
    dw = np.abs(np.diff(wrap, 2)).max()
    return dw / (np.percentile(d, 99) + 1e-12)


def features(x, hop=0.05):
    m = x.mean(axis=1)
    f, t, S = signal.stft(m, SR, nperseg=2048, noverlap=2048 - int(hop * SR))
    S = np.abs(S)
    edges = np.geomspace(150, 14000, 25)
    bands = np.stack([S[(f >= a) & (f < b)].mean(axis=0) for a, b in zip(edges[:-1], edges[1:])])
    B = np.log(bands + 1e-9)
    B = B - B.mean(axis=1, keepdims=True)
    # Fine detail only (what a repeat would share): remove each band's slow (>2 s) movement.
    k = int(2 / hop)
    slow = np.stack([np.convolve(np.pad(b, (k, k), mode="wrap"), np.ones(k) / k, "same")[k:-k] for b in B])
    return B - slow, hop


def k_weight(x, meter):
    y = x.copy()
    for f in meter._filters.values():
        y = np.stack([f.apply_filter(y[:, c]) for c in range(y.shape[1])], axis=1)
    return y


def short_term(x, meter, win=3.0, hop=0.5, wrap=True):
    """Short-term loudness (EBU: ungated K-weighted, 3 s window) every `hop` s; a loop is measured played
    twice so the seam is included."""
    xx = np.concatenate([x, x[: int(win * SR)]]) if wrap else x
    p = (k_weight(xx, meter) ** 2).sum(axis=1)
    c = np.concatenate([[0], np.cumsum(p)])
    n, h = int(win * SR), int(hop * SR)
    starts = np.arange(0, len(xx) - n, h)
    return -0.691 + 10 * np.log10((c[starts + n] - c[starts]) / n + 1e-12)


def swing(st):
    """Loudness range like EBU LRA (95th - 10th percentile of short-term) and the full max - min."""
    return round(float(np.percentile(st, 95) - np.percentile(st, 10)), 1), round(float(st.max() - st.min()), 1)


def repeat_curve(x, min_shift=3.0):
    F, hop = features(x)
    n = F.shape[1]
    Fz = F / (np.linalg.norm(F) + 1e-12)
    spec = np.fft.rfft(Fz, axis=1)
    corr = np.fft.irfft(spec * np.conj(spec), n=n, axis=1).sum(axis=0)  # circular autocorrelation, lag in frames
    lags = np.arange(n) * hop
    keep = (lags >= min_shift) & (lags <= lags[-1] - min_shift)
    return lags[keep], corr[keep]


def main():
    out, sheet = sys.argv[1], sys.argv[2]
    meter = pyloudnorm.Meter(SR)
    sprites = json.load(open(os.path.join(out, "sprites.json")))
    beds = sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(out, "*.ogg"))
                  if os.path.basename(p)[:-4] not in sprites)
    rows = []
    fig, axes = plt.subplots(len(beds), 2, figsize=(18, 2.4 * len(beds)), gridspec_kw={"width_ratios": [4, 1]})
    for ax, name in zip(axes, beds):
        res = {"name": name}
        for ext in ("ogg", "mp3"):
            x = decode(os.path.join(out, f"{name}.{ext}"))
            res[ext] = {"seconds": round(len(x) / SR, 2), "lufs": round(meter.integrated_loudness(x), 1),
                        "peak": round(20 * np.log10(np.abs(x).max()), 1), "seam": round(seam_score(x), 2)}
            if ext == "ogg":
                one = SR
                pre = 20 * np.log10(np.sqrt(np.mean(x[-one:] ** 2)))
                post = 20 * np.log10(np.sqrt(np.mean(x[:one] ** 2)))
                res["seam_level_step_db"] = round(post - pre, 2)
                st = short_term(x, meter)
                res["st_lra_lu"], res["st_maxmin_lu"] = swing(st)
                lags, c = repeat_curve(x)
                res["repeat_max"] = round(float(c.max()), 3)
                res["repeat_at_s"] = round(float(lags[c.argmax()]), 1)
                xx = np.concatenate([x, x]).mean(axis=1)
                f, t, S = signal.spectrogram(xx, SR, nperseg=1024, noverlap=512)
                S = 10 * np.log10(S + 1e-12)
                a = ax[0]
                a.pcolormesh(t, f, S, shading="auto", cmap="magma", vmin=np.percentile(S, 5), vmax=np.percentile(S, 99.7))
                a.set_yscale("symlog", linthresh=500)
                a.set_ylim(80, SR / 2)
                a.axvline(len(x) / SR, color="cyan", lw=1.2, ls="--")
                rms = np.sqrt(np.convolve(xx ** 2, np.ones(SR // 4) / (SR // 4), "same")[:: SR // 8] + 1e-12)
                a2 = a.twinx()
                a2.plot(np.arange(len(rms)) / 8, 20 * np.log10(rms), color="white", lw=0.6)
                a2.set_ylim(-80, 0)
                a.set_title(f"{name}: loop {len(x) / SR:.0f}s played twice (dashed = loop point)   "
                            f"{res['ogg']['lufs']} LUFS, swing {res['st_lra_lu']} LU (max-min {res['st_maxmin_lu']}), "
                            f"peak {res['ogg']['peak']} dBFS, seam {res['ogg']['seam']}x",
                            loc="left", fontsize=10)
                ax[1].plot(lags, c, lw=0.7)
                ax[1].set_ylim(-0.2, 1)
                ax[1].axhline(0.8, color="red", lw=0.6, ls=":")
                ax[1].set_title(f"repeat check: max {c.max():.2f} at {lags[c.argmax()]:.0f}s", fontsize=9)
                ax[1].set_xlabel("shift (s)", fontsize=8)
        rows.append(res)
        print(json.dumps(res))
    plt.tight_layout()
    plt.savefig(sheet, dpi=60)
    for name, table in sprites.items():
        x = decode(os.path.join(out, f"{name}.ogg"))
        levels, crests = [], []
        for start, length in table["calls"]:
            c = x[int(start * SR):int((start + length) * SR)]
            loud = np.sort(np.abs(c.mean(axis=1)))[len(c) // 2:]
            lvl = 20 * np.log10(np.sqrt(np.mean(loud ** 2)) + 1e-12)
            levels.append(round(lvl, 1))
            crests.append(round(20 * np.log10(np.abs(c).max() + 1e-12) - lvl, 1))  # peak over level: sharpness
        print(json.dumps({"sprite": name, "stereo": table["stereo"], "calls": len(table["calls"]),
                          "seconds": round(len(x) / SR, 1), "loud_half_rms_db": levels, "crest_db": crests,
                          "peak": round(20 * np.log10(np.abs(x).max()), 1)}))


if __name__ == "__main__":
    main()
