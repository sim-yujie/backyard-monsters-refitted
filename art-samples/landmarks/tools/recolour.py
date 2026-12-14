"""recolour.py : grade each landmark's Modern picture to its Classic paint's colours (shapes and light untouched).

Owner, desk landmarks-r3 (13 Dec 2026): "I actually think classic looks a lot nicer. Can the modern be polished to
be like classic? Color-wise only". So the Modern render keeps every pixel's place and its own shading; only its
colours move to the Classic paint's (hue, saturation, warmth, brightness and contrast per material).

How: the Classic paint is of the same model at the same camera, so both pictures line up on the game grid (their
art-row offsets). The Modern picture is split into K soft colour regions (k-means in Lab: lit stone, shaded stone,
roofs, grass slab, ...). For each region, the Classic pixels on the same spots give the target: the region's median
L, a, b move to Classic's median, and its spread (contrast) scales by Classic's / Modern's, capped (CAP) so Modern's
own light and detail stay. Each pixel blends the regions' moves by its distance to their centres (no hard edges).
STRENGTH blends the graded picture with the original.

  uv run --no-project --with numpy --with scipy --with pillow python -I recolour.py fit [NAME ...]
      measures, fits and prints the before / after / Classic numbers; writes game/<name>/recolour.json
  ... recolour.py apply [NAME ...]
      the graded @2x / @1.5x / @1x webp from the lossless render (render/<name>/alone.png, cropped as gamefiles.py)
      into game/<name>/ and the game's assets folder under the game's file name. Shadows are not touched.
  ... recolour.py numbers [NAME ...]
      the numbers only, from the pictures in the game's assets folder (ungraded or graded, whichever is there).

Per-landmark settings: LANDMARKS below (game file names, art-row x offsets of both looks, K, STRENGTH, CAP).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.cluster.vq import kmeans2
from scipy.ndimage import binary_erosion, gaussian_filter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gamefiles  # noqa: E402  (the crop the game's pictures use)

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent.parent
ASSETS = REPO / "server/public/assets/buildings/decorations/landmarks"

# name: (game file stem of the Modern look, Classic picture, Modern x, Classic x (art-row offsets, game px), K,
#        STRENGTH, CAP (lowest, highest contrast scale for L))
LANDMARKS = {
    "colosseum":    ("colosseum",        "colosseum@2x.png",        -88, -83, 6, 1.0, (0.8, 1.3)),
    "stonehenge":   ("stonehenge",       "stonehenge@2x.png",       -52, -48, 6, 1.0, (0.8, 1.3)),
    "stbasil":      ("st-basils",        "st-basils@2x.png",        -68, -63, 8, 1.0, (0.8, 1.3)),
    "angkor":       ("angkor-wat",       "angkor-wat@2x.png",       -88, -85, 6, 1.0, (0.8, 1.3)),
    "pisa":         ("pisa-tower",       "pisa-tower@2x.png",       -40, -37, 5, 1.0, (0.8, 1.3)),
    "parthenon":    ("parthenon",        "parthenon@2x.png",        -56, -56, 6, 1.0, (0.8, 1.3)),
    "himeji":       ("himeji-castle",    "himeji-castle@2x.png",    -68, -58, 6, 1.0, (0.8, 1.3)),
    "templeheaven": ("temple-of-heaven", "temple-of-heaven@2x.png", -68, -64, 8, 1.0, (0.8, 1.3)),
}
TEMP = 9.0             # soft region width, Lab units
RANK_TOL = 0.2         # a pair counts when its two pixels' brightness ranks differ by less than this
HUE_FREE = 10          # below this chroma the render's pixel is grey: any hue in the paint may stand for it
HUE_TOL = 45           # otherwise the paint's hue within this many degrees
QMATCH = 0.85          # then the brightness and saturation spread of the whole picture to Classic's (0 = off)
QS = np.linspace(1, 99, 50)
AB_WEIGHT = 1.6        # hue counts more than brightness when splitting regions
SEED = 7


# ---------- sRGB <-> Lab (D65) ----------
_M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
_W = np.array([0.95047, 1.0, 1.08883])


def to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = c @ _M.T / _W
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def to_rgb(lab):
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f > 0.206893, f ** 3, (f - 16 / 116) / 7.787) * _W
    c = xyz @ np.linalg.inv(_M).T
    c = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
    return np.clip(c * 255, 0, 255)


# ---------- pictures ----------
def modern_picture(name):
    """The ungraded Modern picture at the render's K px per game px, cropped exactly as gamefiles.make does."""
    r = ROOT / "render" / name
    fr = json.loads((r / "frame-styled.json").read_text())
    k = fr["k"]
    fx = fr["frame_from_origin"][0]
    alone = Image.open(r / "alone.png").convert("RGBA")
    x0, y0, x1, y1 = gamefiles.crop_box(np.asarray(alone)[:, :, 3], k)
    ox = -fx * k
    half = max(ox - x0, x1 - ox)
    half = -(-half // (2 * k)) * 2 * k if (half // k) % 2 else -(-half // k) * k
    x0, x1 = int(ox - half), int(ox + half)
    return alone.crop((x0, y0, x1, y1)), k


def at2x(pic, k):
    w1, h1 = pic.width // k, pic.height // k
    return pic.resize((w1 * 2, h1 * 2), Image.LANCZOS)


def aligned_pair(name, modern2x):
    """Modern @2x and the Classic paint placed on the Modern picture's canvas by their art rows (same top row)."""
    _, cfile, mx, cx, *_ = LANDMARKS[name]
    m = np.asarray(modern2x.convert("RGBA")).astype(float)
    cl = Image.open(ASSETS / cfile).convert("RGBA")
    canvas = Image.new("RGBA", modern2x.size, (0, 0, 0, 0))
    canvas.paste(cl, (2 * (cx - mx), 0))
    return m, np.asarray(canvas).astype(float)


# ---------- fit / apply ----------
def _feat(lab):
    return np.stack([lab[..., 0], AB_WEIGHT * lab[..., 1], AB_WEIGHT * lab[..., 2]], -1)


def _robust(v):
    q1, q2, q3 = np.percentile(v, [25, 50, 75], axis=0)
    return q2, np.maximum((q3 - q1) / 1.349, 0.5)


def _rank(L, mask):
    ref = np.sort(L[mask])
    return np.searchsorted(ref, L) / len(ref)


def _hue_ok(lab_m, lab_c):
    cm, cc = np.hypot(lab_m[..., 1], lab_m[..., 2]), np.hypot(lab_c[..., 1], lab_c[..., 2])
    dh = np.abs((np.arctan2(lab_m[..., 2], lab_m[..., 1]) - np.arctan2(lab_c[..., 2], lab_c[..., 1]) + np.pi)
                % (2 * np.pi) - np.pi)
    return (cm < HUE_FREE) | ((cc >= 6) & (dh < np.radians(HUE_TOL)))


def fit(name, modern2x):
    *_, k_regions, strength, cap = LANDMARKS[name]
    m, c = aligned_pair(name, modern2x)
    both = binary_erosion((m[..., 3] > 200) & (c[..., 3] > 200), iterations=2)
    lab_m = to_lab(m[..., :3])
    # the paint's grain is brush noise, not colour: compare against a lightly softened Classic
    cs = np.stack([gaussian_filter(c[..., i] * (c[..., 3] / 255), 0.6) for i in range(3)], -1)
    ws = gaussian_filter(c[..., 3] / 255, 0.6)[..., None]
    lab_c = to_lab(cs / np.maximum(ws, 1e-3))
    own = m[..., 3] > 200
    rng = np.random.default_rng(SEED)
    pts = _feat(lab_m[own])
    sample = pts[rng.choice(len(pts), min(len(pts), 20000), replace=False)]
    np.random.seed(SEED)
    centres, _ = kmeans2(sample, k_regions, minit="++", seed=SEED)
    labels = np.argmin(((_feat(lab_m)[..., None, :] - centres) ** 2).sum(-1), -1)
    # a pair of pixels on the same spot counts only when both play the same part: about as light within their own
    # picture (rank) and of a like hue. The paint never lines up to the pixel (Himeji's keeps, the Temple's red
    # bands sit a few px off), and a lit wall over a painted roof would drag the wall's colour to the roof's.
    paint = c[..., 3] > 200
    rank_m = _rank(lab_m[..., 0], own)
    rank_c = _rank(lab_c[..., 0], paint)
    ok = both & (np.abs(rank_m - rank_c) < RANK_TOL) & _hue_ok(lab_m, lab_c)
    regions = []
    for j, cen in enumerate(centres):
        sel = ok & (labels == j)
        src = "local"
        mu_m, sd_m = _robust(lab_m[own & (labels == j)])
        if sel.sum() >= 40:
            tgt = lab_c[sel]
        else:                           # too few: the paint's pixels anywhere that play this region's part
            r_j = np.median(rank_m[own & (labels == j)])
            pick = paint & (np.abs(rank_c - r_j) < RANK_TOL / 2) & _hue_ok(np.broadcast_to(mu_m, lab_c.shape), lab_c)
            tgt, src = lab_c[pick], "anywhere"
        if len(tgt) < 40:               # nothing in the paint like it: leave this colour alone
            regions.append(dict(centre=cen.tolist(), move=[0, 0, 0], scale=[1, 1, 1], px=0, src="kept"))
            continue
        mu_c, sd_c = _robust(tgt)
        scale = np.clip(sd_c / sd_m, cap[0], cap[1])
        scale[1:] = np.clip(sd_c[1:] / sd_m[1:], 0.75, 1.3)
        regions.append(dict(centre=cen.tolist(), from_=mu_m.tolist(), move=(mu_c - mu_m).tolist(),
                            scale=scale.tolist(), px=int(len(tgt)), src=src))
    params = dict(name=name, strength=strength, temp=TEMP, regions=regions)
    # the regions' moves bring each material to Classic's colour but pull them together (the paint and the render
    # never line up to the pixel), so the whole picture's L and chroma spread go to Classic's by quantiles
    # (monotone: what is lighter or more coloured in the render stays so)
    g = to_lab(_regional(m, params))[own]
    cl = to_lab(c[..., :3])[c[..., 3] > 200]
    params["lut_L"] = [np.percentile(g[:, 0], QS).tolist(), np.percentile(cl[:, 0], QS).tolist()]
    params["lut_C"] = [np.percentile(np.hypot(g[:, 1], g[:, 2]), QS).tolist(),
                       np.percentile(np.hypot(cl[:, 1], cl[:, 2]), QS).tolist()]
    params["qmatch"] = QMATCH
    return params


def _regional(a, params):
    lab = to_lab(a[..., :3])
    f = _feat(lab)
    d2 = np.stack([((f - np.array(r["centre"])) ** 2).sum(-1) for r in params["regions"]], -1)
    w = np.exp(-(d2 - d2.min(-1, keepdims=True)) / (2 * params["temp"] ** 2))
    w /= w.sum(-1, keepdims=True)
    out = np.zeros_like(lab)
    for j, r in enumerate(params["regions"]):
        base = np.array(r.get("from_", r["centre"][:1] + [0, 0]))
        moved = base + (lab - base) * np.array(r["scale"]) + np.array(r["move"]) if "from_" in r else lab
        out += w[..., j:j + 1] * moved
    s = params["strength"]
    out = lab * (1 - s) + out * s
    out[..., 0] = out[..., 0].clip(0, 100)
    return to_rgb(out)


def grade(rgba, params):
    a = np.asarray(rgba.convert("RGBA")).astype(float)
    lab = to_lab(_regional(a, params))
    q = params.get("qmatch", 0)
    if q:
        lab[..., 0] = (1 - q) * lab[..., 0] + q * np.interp(lab[..., 0], *params["lut_L"])
        ch = np.hypot(lab[..., 1], lab[..., 2])
        ch2 = (1 - q) * ch + q * np.interp(ch, *params["lut_C"])
        lab[..., 1:] *= (ch2 / np.maximum(ch, 1e-3))[..., None]
    rgb = to_rgb(lab)
    return Image.fromarray(np.dstack([rgb, a[..., 3]]).round().astype(np.uint8), "RGBA")


# ---------- numbers ----------
def stats(rgba, mask=None):
    a = np.asarray(rgba.convert("RGBA")).astype(float)
    sel = a[..., 3] > 200 if mask is None else mask
    lab = to_lab(a[..., :3])[sel]
    ch = np.hypot(lab[:, 1], lab[:, 2])
    hue = np.degrees(np.arctan2((lab[:, 2] * ch).sum(), (lab[:, 1] * ch).sum())) % 360
    return dict(L=lab[:, 0].mean(), Lsd=lab[:, 0].std(), C=ch.mean(), hue=hue,
                dark5=np.percentile(lab[:, 0], 5), light95=np.percentile(lab[:, 0], 95))


def line(tag, s):
    return (f"{tag} L {s['L']:.0f} (sd {s['Lsd']:.0f}, 5-95% {s['dark5']:.0f}-{s['light95']:.0f}) "
            f"chroma {s['C']:.0f} hue {s['hue']:.0f}")


def numbers(name, before2x, after2x=None):
    stem, cfile, *_ = LANDMARKS[name]
    cl = Image.open(ASSETS / cfile)
    out = [f"{stem}:", line("Modern before", stats(before2x))]
    if after2x is not None:
        out.append(line("after", stats(after2x)))
    out.append(line("Classic", stats(cl)))
    return " | ".join(out)


def main():
    cmd, names = sys.argv[1], sys.argv[2:] or list(LANDMARKS)
    for n in names:
        stem = LANDMARKS[n][0]
        if cmd == "numbers":
            print(numbers(n, Image.open(ASSETS / f"{stem}.modern@2x.webp")))
            continue
        pic, k = modern_picture(n)
        before = at2x(pic, k)
        params = fit(n, before)
        (ROOT / "game" / n).mkdir(parents=True, exist_ok=True)
        (ROOT / "game" / n / "recolour.json").write_text(json.dumps(params, indent=1))
        if cmd == "fit":
            print(numbers(n, before, grade(before, params)))
        elif cmd == "apply":
            big = grade(pic, params)
            w1, h1 = pic.width // k, pic.height // k
            for tag, f in (("2x", 2), ("1.5x", 1.5), ("1x", 1)):
                img = big.resize((round(w1 * f), round(h1 * f)), Image.LANCZOS)
                img.save(ROOT / "game" / n / f"{n}.modern@{tag}.webp", lossless=False, quality=92)
                img.save(ASSETS / f"{stem}.modern@{tag}.webp", lossless=False, quality=92)
            print(numbers(n, before, big.resize((w1 * 2, h1 * 2), Image.LANCZOS)))


if __name__ == "__main__":
    main()
