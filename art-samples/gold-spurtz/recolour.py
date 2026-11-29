"""recolour.py : the Gold Spurtz Cannon's Classic (Flash) art, recoloured from the real Flash Spurtz art (owner 30 Nov 2026:
one Spurtz tower that upgrades, plain -> Gold -> Black).

    uv run --with numpy --with pillow --with scipy python -I art-samples/gold-spurtz/recolour.py <worktree> <look A|B|C> <out folder> [button .jpg]

Every picture keeps the Flash pixels' own light and texture: each pixel's brightness is read through a colour ramp
taken from real Flash gold (the D.A.V.E., football and soccer trophies) or, for B's black parts, from the Black Spurtz
Cannon's own black metal. Nothing is painted new, so the 31-cell turret loop, the damaged and destroyed looks and the
build button stay frame-for-frame the plain (A, B) or Black (C) Flash art. Goo, sparks and fire in the damaged and
destroyed looks, the red eye and the darkest pixels (the nozzle's mouth, the bores) are kept as they are.

Looks (the same as `../spurtz-3d/spurtz3d.py` SPURTZ_GOLD):
  A  plain's body, all gold: red paint, pipe, ball gold; the hose a deeper gold, the canisters a paler gold
  B  plain's body, gold and black: paint, canisters, ball gold; the hose and pipe the Black's black
  C  the Black's bell, all gold
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

REPO = Path(sys.argv[1]).resolve()
LOOK = sys.argv[2].upper()
OUT = Path(sys.argv[3]).resolve()
BUTTON_OUT = Path(sys.argv[4]).resolve() if len(sys.argv) > 4 else OUT / "gold_spurtz_cannon_button.jpg"
B = REPO / "server" / "public" / "assets" / "buildings"
BUTTONS = REPO / "server" / "public" / "assets" / "buildingbuttons"
SRC = B / ("blackspurtztower" if LOOK == "C" else "spurtztower")
BUTTON = BUTTONS / ("black_diamond_spurtz_cannon_button.jpg" if LOOK == "C" else "spurtz_tower_button.jpg")
# below this value a pixel is kept (the Black is dark all over, so only its very darkest)
DARK = 0.035 if LOOK == "C" else 0.14
BASES = ["normal_base.png", "damaged_base.png", "destroyed_base.png"]
STRIPS = ["top-normal-anim.v2.png", "top-damaged-anim.v2.png"]


def hsv(rgb):
    """rgb (..., 3) 0-1 -> hue degrees, saturation, value."""
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dd = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60
    return np.where(d > 1e-6, h, 0), s, mx


def ramp_from(paths, n=24):
    """A colour ramp from real art: the median colour of each brightness band (value), filled and smoothed."""
    px = []
    for p in paths:
        a = np.asarray(Image.open(p).convert("RGBA")).astype(float) / 255
        px.append(a[..., :3][a[..., 3] > 0.9])
    px = np.concatenate(px)
    v = px.max(1)
    lo, hi = np.percentile(v, 1), np.percentile(v, 99.5)
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    stops = []
    for i in range(n):
        m = (t >= i / n) & (t < (i + 1) / n + (i == n - 1))
        if m.sum() > 20:
            stops.append(((i + 0.5) / n, np.median(px[m], 0)))
    xs = np.array([s[0] for s in stops])
    ys = np.array([s[1] for s in stops])
    grid = np.linspace(0, 1, 256)
    lut = np.stack([np.interp(grid, xs, ys[:, c]) for c in range(3)], 1)
    k = np.ones(15) / 15
    pad = np.pad(lut, ((7, 7), (0, 0)), mode="edge")
    return np.stack([np.convolve(pad[:, c], k, mode="valid") for c in range(3)], 1)


D = B / "decorations"
GOLD = ramp_from([D / "dave_trophy/top.png", D / "statue-football/top.v2.png", D / "statue-soccer/top.v2.png"])
BLACK = ramp_from([B / "blackspurtztower/normal_base.png"])
RAMPS = {
    "gold": GOLD,
    "dgold": GOLD * np.linspace(0.62, 0.9, 256)[:, None],                       # the hose: deeper, browner gold
    "pgold": GOLD + (1 - GOLD) * np.linspace(0.1, 0.35, 256)[:, None] * [1, 0.95, 0.75],   # the canisters: paler
    "black": BLACK,
}


def lookup(ramp, t):
    return ramp[np.clip((t * 255).round().astype(int), 0, 255)]


def regions(rgb, strip):
    """Each pixel's part, from the plain or Black Flash art's own colours (names as in spurtz3d.py)."""
    h, s, v = hsv(rgb)
    fx = (h >= 34) & (h <= 72) & (s > 0.5) & (v > 0.62)               # goo, sparks, fire (damaged, destroyed)
    red = ((h < 34) | (h > 330)) & (s > 0.3)                          # the red paint and its salmon edges
    eye = red & strip                                                 # the head's red eye
    dark = v < DARK                                                    # mouths, bores, deepest shade: kept
    if strip.any():                                                   # the head: the ball and nozzle, all one metal (its
        return dict(fx=fx, eye=eye, dark=dark, ball=~(fx | eye | dark))   # chrome mirrors the grass: no hose there)
    if LOOK == "C":
        return dict(fx=fx, eye=eye, dark=dark, gold=~(fx | eye | dark))
    olive = (h >= 40) & (h <= 100) & (s > 0.18) & ~fx & ~red
    cream = (h >= 20) & (h < 60) & (s <= 0.32) & (v > 0.55) & ~fx & ~red & ~strip
    rest = ~(fx | eye | dark | red | olive | cream)                   # chrome, steel, the lilac pipe, the white patches
    warm = (h < 75) | (h > 330)                                       # the patches are warm white; steel and the pipe cool
    patch = rest & warm & (v > 0.42) & (s < 0.3) & ~strip              # the platform's white patches: paint, so gold
    parts = dict(red=red & ~strip, olive=olive, cream=cream, patch=patch, metal=rest & ~patch & ~strip)
    if not strip.any():
        parts = tidy(parts, ~(fx | eye | dark))
        # the hose is big pieces: a few greenish pixels in the platform's shade are paint, not hose
        lab, n = ndimage.label(parts["olive"])
        sizes = ndimage.sum(parts["olive"], lab, range(1, n + 1))
        small = np.isin(lab, 1 + np.flatnonzero(sizes < 60))
        parts["olive"] &= ~small
        parts["patch"] |= small
    # the pipe: grey metal between the hose's coils (the rest of the grey metal is the bolts and the canisters' bands)
    parts["pipe"] = parts["metal"] & grow(parts["olive"], 2)
    parts["metal"] &= ~parts["pipe"]
    return dict(fx=fx, eye=eye, dark=dark, ball=rest & strip, **parts)


def grow(m, r):
    """A mask grown by r pixels (a box)."""
    p = np.pad(m, r)
    g = np.zeros_like(p)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            g |= np.roll(np.roll(p, dy, 0), dx, 1)
    return g[r:-r, r:-r]


def tidy(parts, free, r=2):
    """Each free pixel takes the part most of its neighbours (a (2r+1)^2 box) have: a hose's pale ribs stay hose, a
    canister's dark side stays canister, instead of speckling into the platform's patches."""
    names = list(parts)
    counts = []
    for n in names:
        m = np.pad(parts[n].astype(np.int32), r)
        c = sum(np.roll(np.roll(m, dy, 0), dx, 1) for dy in range(-r, r + 1) for dx in range(-r, r + 1))
        counts.append(c[r:-r, r:-r])
    best = np.argmax(np.stack(counts), 0)
    return {n: free & (best == i) for i, n in enumerate(names)}


# per look, each part -> (ramp, low, high): the part's value band read onto the whole ramp
PARTS = {
    "A": dict(red=("gold", 0.18, 0.86), patch=("gold", 0.3, 1.05), olive=("dgold", 0.08, 0.62), cream=("pgold", 0.25, 1.0),
              metal=("dgold", 0.1, 0.8), pipe=("gold", 0.12, 0.92), ball=("gold", 0.1, 1.0)),
    "B": dict(red=("gold", 0.18, 0.86), patch=("gold", 0.3, 1.05), olive=("black", 0.0, 2.0), cream=("gold", 0.22, 1.0),
              metal=("dgold", 0.1, 0.8), pipe=("black", 0.0, 1.8), ball=("gold", 0.1, 1.0)),
    "C": dict(gold=("gold", 0.06, 0.66), ball=("gold", 0.06, 0.66)),
}


def recolour(im, strip=False):
    a = np.asarray(im.convert("RGBA")).astype(float) / 255
    rgb, alpha = a[..., :3], a[..., 3:]
    out = rgb.copy()
    _, _, v = hsv(rgb)
    reg = regions(rgb, np.full(v.shape, strip))
    for part, (ramp, lo, hi) in PARTS[LOOK].items():
        if part not in reg:
            continue
        m = reg[part]
        t = np.clip((v - lo) / (hi - lo), 0, 1)
        out[m] = lookup(RAMPS[ramp], t[m])
    # the darkest pixels fade from kept to recoloured, so no hard edge round the mouths
    w = np.clip((v - DARK * 0.55) / (DARK * 0.7), 0, 1)[..., None]
    keep = reg["dark"][..., None] | reg["fx"][..., None] | reg["eye"][..., None]
    out = np.where(keep, rgb, out * w + rgb * (1 - w))
    return Image.fromarray((np.concatenate([out, alpha], -1) * 255).round().astype(np.uint8), "RGBA")


def button(path):
    """The build button: the tower recoloured, its white ground and soft shadow kept (the ground joins the edge)."""
    im = Image.open(path).convert("RGB")
    a = np.asarray(im).astype(float) / 255
    h, s, v = hsv(a)
    ground = (s < 0.1) & (v > 0.55)                    # white and the grey shadow, connected to the picture's edge
    from collections import deque
    H, W = ground.shape
    seen = np.zeros_like(ground)
    q = deque([(y, x) for y in range(H) for x in (0, W - 1)] + [(y, x) for x in range(W) for y in (0, H - 1)])
    while q:
        y, x = q.popleft()
        if 0 <= y < H and 0 <= x < W and ground[y, x] and not seen[y, x]:
            seen[y, x] = True
            q.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    rgba = np.concatenate([a, (~seen)[..., None].astype(float)], -1)
    body = recolour(Image.fromarray((rgba * 255).astype(np.uint8), "RGBA"))
    res = np.asarray(body).astype(float)[..., :3] / 255
    res = np.where(seen[..., None], a, res)
    return Image.fromarray((res * 255).round().astype(np.uint8), "RGB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for f in BASES:
        recolour(Image.open(SRC / f)).save(OUT / f, optimize=True)
    for f in STRIPS:
        recolour(Image.open(SRC / f), strip=True).save(OUT / f, optimize=True)
    (OUT / "normal_damaged_shadow.jpg").write_bytes((SRC / "normal_damaged_shadow.jpg").read_bytes())
    button(BUTTON).save(BUTTON_OUT, quality=92)
    print("wrote", LOOK, OUT)


if __name__ == "__main__":
    main()
