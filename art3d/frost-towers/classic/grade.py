"""grade.py : the 2D Classic grade on top of `classic3d.py`'s re-render, matched by eye and by numbers to the painted
take B stills (owner's pick, desk frost-classic-r1). Colour and local contrast only, never shape, and the same on
every picture of a tower (stills, the 32 headings, the fire poses, damaged, destroyed), so they all match.

    uv run --no-project --with numpy --with pillow python -I grade.py <grade name> <src.png> <dst.png>
    (as a module) grade(rgba float array 0..1, straight alpha, name) -> graded copy

Steps, each a number in GRADES:
  gamma    a power curve on brightness: the Flash shadow sides go deeper (take B's darkest 5 % sit near 13 %)
  cap      a soft highlight ceiling: snow and ice tops stop at about 85 % (take B), never pure white
  warm     saturation of the red-orange-brown hues (wood, rope, hide): take B's wood is a deeper red-brown
  hue      those warm hues turned a little toward red (degrees)
  cool     near-white, low-saturation pixels (snow) pulled to a cool grey (take B's overcast snow)
  sat      every other hue's saturation (ice, iron, bone)
  local    local contrast (an unsharp mask of `radius` render px at 4 a 1x px)
  ice      ice-blue hues (crystals, the Lance's spear and pillars): their lit faces brighter and a little more saturated
  lift     highlights above 60 % lifted (chalkier snow peaks and bevels, take B's), before the cap
(round 2, after the Codex stand-in review r1 for neon: the Lance flatter and its ice duller than take B, the Mortar
a little smooth; `review/codex-r1/codex.md`): the painted grain of take B's planks and bricks
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

GRADES = {
    "mortar": dict(gamma=1.08, cap=0.86, warm=1.30, hue=-5, cool=0.55, sat=0.88, local=0.66, radius=5, ice=1.06, lift=0.08),
    # the damaged and destroyed renders are scorched (frost_game.py soot): a lighter curve keeps them as bright as the
    # painted damaged looks of the other five (about 35-40 %), not a near-black pile
    "mortar-states": dict(gamma=0.80, cap=0.86, warm=1.30, hue=-5, cool=0.55, sat=0.88, local=0.66, radius=5, ice=1.06, lift=0.08),
    "lance-states": dict(gamma=0.68, cap=0.88, warm=1.20, hue=-4, cool=0.45, sat=1.05, local=0.58, radius=5, ice=1.10, lift=0.18),
    "lance": dict(gamma=0.82, cap=0.88, warm=1.20, hue=-4, cool=0.45, sat=1.05, local=0.58, radius=5, ice=1.10, lift=0.18),
}


def rgb_to_hsv(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    nz = d > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return np.stack([h * 60, s, mx], -1)


def hsv_to_rgb(hsv):
    h, s, v = hsv[..., 0] % 360 / 60, np.clip(hsv[..., 1], 0, 1), hsv[..., 2]
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    out = np.zeros(h.shape + (3,))
    for k, (a, b, c) in enumerate(((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))):
        m = i == k
        out[m] = np.stack([a[m], b[m], c[m]], -1)
    return out


def grade(rgba, name, k=4):
    """`k`: render px a 1x px (the local-contrast radius is set for 4)."""
    P = GRADES[name]
    rgb = rgba[..., :3].copy()
    if P["local"]:
        u8 = Image.fromarray((np.dstack([rgb, rgba[..., 3:]]) * 255 + 0.5).astype("uint8"), "RGBA")
        blur = np.asarray(u8.convert("RGBa").filter(ImageFilter.GaussianBlur(P["radius"] * k / 4)).convert("RGBA")).astype("float64") / 255
        rgb = np.clip(rgb + P["local"] * (rgb - blur[..., :3]) * (blur[..., 3:] > 0.5), 0, 1)
    hsv = rgb_to_hsv(rgb)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    v = v ** P["gamma"]
    v = v + P.get("lift", 0) * np.clip(v - 0.6, 0, None)
    ice = np.clip(1 - np.abs(h - 205) / 25, 0, 1) * np.clip((s - 0.2) / 0.2, 0, 1)
    v = v * (1 + (P.get("ice", 1) - 1) * ice)
    s = s * (1 + (P.get("ice", 1) - 1) * 0.5 * ice)
    knee = P["cap"] - 0.12
    v = np.where(v > knee, knee + (v - knee) * (P["cap"] - knee) / max(1e-6, (1 - knee) ** 0.85) / np.maximum(v - knee, 1e-6) ** 0.15, v)
    warm = np.clip(1 - np.minimum(np.abs(((h - 18) + 180) % 360 - 180) / 40, 1), 0, 1)     # 1 at 18 deg, 0 past +-40
    s = s * (1 + (P["warm"] - 1) * warm) * (1 + (P["sat"] - 1) * (1 - warm))
    h = h + P["hue"] * warm
    snow = np.clip((v - 0.55) / 0.2, 0, 1) * np.clip(1 - s / 0.25, 0, 1)
    out = hsv_to_rgb(np.stack([h, s, v], -1))
    grey = out.mean(-1, keepdims=True) * np.array([0.95, 0.98, 1.06])
    out = out + (P["cool"] * snow)[..., None] * (grey - out)
    res = rgba.copy()
    res[..., :3] = np.clip(out, 0, 1)
    return res


def grade_file(name, src, dst):
    a = np.asarray(Image.open(src).convert("RGBA")).astype("float64") / 255
    Image.fromarray((grade(a, name) * 255 + 0.5).astype("uint8"), "RGBA").save(dst)


if __name__ == "__main__":
    grade_file(sys.argv[1], sys.argv[2], sys.argv[3])
