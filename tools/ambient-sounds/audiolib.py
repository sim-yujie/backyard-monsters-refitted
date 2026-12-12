"""Small audio helpers for build.py (numpy/scipy; ffmpeg does decode and encode)."""
import subprocess
import numpy as np
from scipy import signal
from scipy.interpolate import CubicSpline

SR = 44100


def load(path, start=0.0, end=None, channels=2, sr=SR):
    """Decode [start, end) seconds of a file to float32, shape (n, channels)."""
    cmd = ["ffmpeg", "-v", "quiet", "-ss", str(start), "-i", path]
    if end is not None:
        cmd += ["-t", str(end - start)]
    cmd += ["-ac", str(channels), "-ar", str(sr), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, channels).astype(np.float64)


def sec(x, sr=SR):
    return int(round(x * sr))


def highpass(x, hz, order=4, sr=SR):
    sos = signal.butter(order, hz, "highpass", fs=sr, output="sos")
    return signal.sosfiltfilt(sos, x, axis=0)


def lowpass(x, hz, order=4, sr=SR):
    sos = signal.butter(order, hz, "lowpass", fs=sr, output="sos")
    return signal.sosfiltfilt(sos, x, axis=0)


def shelf_db(x, hz, db, sr=SR):
    """Crude high shelf: add (10^(db/20)-1) * highpassed copy."""
    return x + (10 ** (db / 20) - 1) * highpass(x, hz, 2, sr)


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)


def set_rms(x, db):
    return x * 10 ** ((db - rms_db(x)) / 20)


def fade(x, fin, fout, sr=SR):
    y = x.copy()
    a, b = sec(fin, sr), sec(fout, sr)
    if a:
        y[:a] *= (np.sin(np.linspace(0, np.pi / 2, a)) ** 2)[:, None]
    if b:
        y[-b:] *= (np.cos(np.linspace(0, np.pi / 2, b)) ** 2)[:, None]
    return y


def _eqp(n):
    t = np.linspace(0, 1, n)[:, None]
    return np.sin(t * np.pi / 2), np.cos(t * np.pi / 2)


def chain(parts, xfade, sr=SR):
    """Join clips with equal-power cross-fades of `xfade` seconds, each brought to the parts' mean RMS level."""
    n = sec(xfade, sr)
    ref = np.mean([np.sqrt(np.mean(p ** 2)) for p in parts])
    parts = [p * ref / (np.sqrt(np.mean(p ** 2)) + 1e-12) for p in parts]
    out = parts[0]
    for p in parts[1:]:
        fi, fo = _eqp(n)
        mid = out[-n:] * fo + p[:n] * fi
        out = np.concatenate([out[:-n], mid, p[n:]])
    return out


def wrap_loop(x, xfade, sr=SR):
    """Seamless loop: the last `xfade` s cross-fade (equal power) into the first; the result is xfade shorter."""
    n = sec(xfade, sr)
    fi, fo = _eqp(n)
    head = x[:n] * fi + x[-n:] * fo
    return np.concatenate([head, x[n:-n]])


def periodic_env(n, knots_every, lo, hi, seed, sr=SR, floor_hold=0.0):
    """A smooth random gain curve that ends where it starts (so a loop stays seamless).

    `floor_hold`: chance that a knot sits at `lo` (makes real gaps in a layer)."""
    rng = np.random.default_rng(seed)
    k = max(3, int(round(n / sr / knots_every)))
    vals = rng.uniform(lo, hi, k)
    vals[rng.random(k) < floor_hold] = lo
    vals = np.append(vals, vals[0])
    xs = np.linspace(0, n, k + 1)
    cs = CubicSpline(xs, vals, bc_type="periodic")
    return np.clip(cs(np.arange(n)), min(lo, hi), max(lo, hi))


def pan(mono, p):
    """Equal-power pan of a (n,1) or (n,) clip, p in [-1, 1]."""
    m = mono.reshape(-1)
    a = (p + 1) * np.pi / 4
    return np.stack([m * np.cos(a), m * np.sin(a)], axis=1)


def denoise(x, noise_clip, strength=1.5, sr=SR):
    """Soft spectral gate: subtract `noise_clip`'s average spectrum (per channel)."""
    out = np.zeros_like(x)
    for c in range(x.shape[1]):
        _, _, N = signal.stft(noise_clip[:, c], sr, nperseg=1024)
        prof = np.mean(np.abs(N), axis=1, keepdims=True)
        _, _, S = signal.stft(x[:, c], sr, nperseg=1024)
        mag = np.abs(S)
        gain = np.clip((mag - strength * prof) / (mag + 1e-12), 0.05, 1.0)
        gain = signal.medfilt2d(gain, (3, 5))
        _, y = signal.istft(S * gain, sr, nperseg=1024)
        out[:, c] = y[: len(x)]
    return out


def band_env(x, lo, hi, hop=0.02, sr=SR):
    """Band energy (dB) every `hop` s, mono."""
    m = x.mean(axis=1)
    b = signal.sosfiltfilt(signal.butter(4, [lo, hi], "bandpass", fs=sr, output="sos"), m)
    h = sec(hop, sr)
    frames = len(b) // h
    e = np.sqrt(np.mean(b[: frames * h].reshape(frames, h) ** 2, axis=1))
    return 20 * np.log10(e + 1e-12)


def find_calls(x, lo, hi, above_db=10, min_len=0.25, max_gap=0.35, pad=0.12, hop=0.02, sr=SR):
    """Spans (start, end) seconds where the band rises `above_db` over its noise floor (20th percentile)."""
    e = band_env(x, lo, hi, hop, sr)
    floor = np.percentile(e, 20)
    on = e > floor + above_db
    spans, s = [], None
    for i, v in enumerate(on):
        if v and s is None:
            s = i
        if not v and s is not None:
            spans.append([s, i]); s = None
    if s is not None:
        spans.append([s, len(on)])
    merged = []
    for a, b in spans:
        if merged and (a - merged[-1][1]) * hop < max_gap:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    total = len(x) / sr
    return [(max(0, a * hop - pad), min(total, b * hop + pad)) for a, b in merged if (b - a) * hop >= min_len]


def encode(x, path_base, kbps_ogg, kbps_mp3, sr=SR, out_sr=None):
    """Write <base>.ogg (Vorbis) and <base>.mp3 from float data."""
    ch = x.shape[1]
    raw = np.clip(x, -1, 1).astype(np.float32).tobytes()
    rate = ["-ar", str(out_sr)] if out_sr else []
    for ext, codec in (("ogg", ["-c:a", "libvorbis", "-b:a", f"{kbps_ogg}k"]), ("mp3", ["-c:a", "libmp3lame", "-b:a", f"{kbps_mp3}k"])):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", str(ch), "-i", "-", *rate, *codec,
                        "-map_metadata", "-1", f"{path_base}.{ext}"], input=raw, check=True)


def limit(x, ceiling=0.89, look=0.005, release=0.06, sr=SR):
    """Look-ahead peak limiter: smooth gain so no sample passes `ceiling` (for rain spikes)."""
    from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d
    peak = maximum_filter1d(np.max(np.abs(x), axis=1), sec(look * 2, sr) + 1)
    g = np.minimum(1.0, ceiling / (peak + 1e-12))
    g = minimum_filter1d(g, sec(release, sr) + 1)
    g = uniform_filter1d(g, sec(release, sr) + 1)
    return x * np.minimum(g, ceiling / (np.max(np.abs(x), axis=1) + 1e-12))[:, None]


def _circ_mean(v, n):
    """Circular moving average of a 1-D array over n samples (keeps a loop seamless)."""
    c = np.concatenate([v[-n // 2:], v, v[: n - n // 2]])
    s = np.concatenate([[0], np.cumsum(c)])
    return (s[n:n + len(v)] - s[:len(v)]) / n


def level_out(x, ratio=3.0, win=3.0, smooth=3.0, sr=SR):
    """Gentle slow leveller for a loop: pulls the short-term loudness (approx. K-weighted, `win` s) towards its
    median, cutting each swing to 1/ratio of its size, with gain changes smoothed over `smooth` s. Circular, so
    the loop seam stays seamless. Keeps a bed steady for hours of background listening."""
    k = shelf_db(highpass(x, 60, 2, sr), 1500, 4.0, sr)
    p = (k ** 2).sum(axis=1)
    ds = 64  # work on a decimated power curve: fast enough for minutes of audio
    pd = p[: len(p) // ds * ds].reshape(-1, ds).mean(axis=1)
    loud = 10 * np.log10(_circ_mean(pd, max(1, int(win * sr / ds))) + 1e-12)
    dev = loud - np.median(loud)
    g = -dev * (1 - 1 / ratio)
    g = _circ_mean(_circ_mean(g, max(1, int(smooth * sr / ds))), max(1, int(smooth * sr / ds)))
    gain = np.interp(np.arange(len(x)), np.arange(len(g)) * ds + ds / 2, g, period=len(x))
    return x * (10 ** (gain / 20))[:, None]
