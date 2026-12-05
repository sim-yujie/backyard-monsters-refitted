"""Game files for one take from its cut sprites (out/<take>/items/*.full.png):
server/public/assets/yard-ambient/<take>/<name>@2x.webp plus @1.5x and @1x copies (Quality).

    uv run --with numpy --with pillow python -I tools/export.py <take> <repo>
"""
import os, sys
import numpy as np
from PIL import Image

take, repo = sys.argv[1], sys.argv[2]
src = f"out/{take}/items"
dst = f"{repo}/server/public/assets/yard-ambient/{take}"
os.makedirs(dst, exist_ok=True)

# name in the game -> (cut sprite, fit box at 2x (w, h), treatment)
SOLID = "solid"   # painted object, straight colour
WHITE = "white"   # light: white with the painted light's alpha (the engine tints it)
DARK = "dark"     # cloud shadow: dark with the mask's alpha
LIGHT = "light"   # light kept in its painted colour (ring, shine, streak, splash, flake)
FILES = {
    "tuft-1": ("tuft-1", (96, 64), SOLID), "tuft-2": ("tuft-2", (96, 64), SOLID),
    "tuft-3": ("tuft-3", (96, 64), SOLID), "tuft-4": ("tuft-wind", (96, 64), SOLID),
    "flower-1": ("flower-1", (96, 64), SOLID), "flower-2": ("flower-2", (96, 64), SOLID),
    "flower-3": ("flower-3", (96, 64), SOLID), "flower-4": ("seed-1", (96, 64), SOLID),
    "butterfly-open": ("bfly1-open", (48, 48), SOLID), "butterfly-half": ("bfly1-half", (48, 48), SOLID),
    "butterfly-closed": ("bfly1-closed", (48, 48), SOLID),
    "butterfly2-open": ("bfly2-open", (48, 48), SOLID), "butterfly2-half": ("bfly2-half", (48, 48), SOLID),
    "butterfly2-closed": ("bfly2-closed", (48, 48), SOLID),
    "bird-up": ("bird-up", (96, 96), SOLID), "bird-level": ("bird-level", (96, 96), SOLID),
    "bird-down": ("bird-down", (96, 96), SOLID), "bird-glide": ("bird-glide", (96, 96), SOLID),
    "leaf-1": ("leaf-1", (40, 40), SOLID), "leaf-2": ("leaf-2", (40, 40), SOLID), "leaf-3": ("leaf-3", (40, 40), SOLID),
    "puddle": ("puddle-1", (128, 80), SOLID), "puddle-2": ("puddle-2", (128, 80), SOLID),
    "puddle-dry": ("puddle-dry", (128, 80), SOLID),
    "glow": ("glow-lamp", (128, 128), WHITE), "glow-window": ("glow-window", (128, 128), WHITE),
    "glow-harvester": ("glow-harvester", (96, 128), WHITE), "pool": ("pool-1", (128, 64), WHITE),
    "firefly": ("firefly-1", (48, 48), WHITE), "firefly-dim": ("firefly-2", (48, 48), WHITE),
    "streak": ("rain-1", (24, 96), LIGHT), "streak-2": ("rain-2", (24, 96), LIGHT),
    "splash": ("splash-2", (64, 48), LIGHT), "splash-1": ("splash-1", (64, 48), LIGHT),
    "splash-3": ("splash-3", (64, 48), LIGHT), "splash-4": ("splash-4", (64, 48), LIGHT),
    "ring": ("ripple", (128, 64), LIGHT), "shine": ("glints", (96, 64), LIGHT),
    "flake": ("snow-1", (32, 32), LIGHT), "flake-2": ("snow-2", (32, 32), LIGHT),
    "ripple": ("gust", (64, 256), WHITE),
    "cloud-1": ("cloud-1", (512, 300), DARK), "cloud-2": ("cloud-2", (512, 300), DARK), "cloud-3": ("cloud-3", (512, 300), DARK),
}
# Per take: cloud shadow colour, and items whose magenta spill is pulled toward lavender-blue.
GLOW_GAMMA = {"a": 1.9, "b": 1.5, "c": 1.7, "d": 1.6}
CLOUD = {"a": (40, 34, 30), "b": (10, 18, 40), "c": (8, 30, 34), "d": (30, 22, 44)}
DEMAGENTA = {"c": {"puddle", "puddle-2", "puddle-dry"}}


def demagenta(a):
    a = a.astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = np.clip((np.minimum(r, b) - g - 15) / 60, 0, 1)
    # pink/magenta -> dusty lavender-blue: red falls toward green, blue keeps
    a[..., 0] = r - (r - (g + (b - g) * 0.55)) * spill * 0.85
    return a.clip(0, 255).astype(np.uint8)


for name, (cut, box, kind) in FILES.items():
    im = Image.open(f"{src}/{cut}.full.png").convert("RGBA")
    if name == "ripple":
        im = im.rotate(90, expand=True)
    if name.startswith("streak"):
        # Stand the painted streak upright (the engine slants it with the wind), bright head at the bottom.
        a = np.asarray(im)[..., 3].astype(np.float64)
        ys, xs = np.nonzero(a > 20)
        wts = a[ys, xs]
        mx, my = np.average(xs, weights=wts), np.average(ys, weights=wts)
        cov = np.cov(np.vstack([xs - mx, ys - my]), aweights=wts)
        vals, vecs = np.linalg.eigh(cov)
        vx, vy = vecs[:, 1]
        tilt = np.degrees(np.arctan2(vx, vy))  # angle of the long axis from vertical
        im = im.rotate(-tilt if abs(tilt) < 90 else 180 - tilt, resample=Image.BICUBIC, expand=True)
        im = im.crop(im.getbbox())
        a2 = np.asarray(im)[..., 3].astype(np.float64)
        if a2[: a2.shape[0] // 2].sum() > a2[a2.shape[0] // 2 :].sum():
            pass  # the head is the brighter, wider end; keep whichever way the painter drew a ribbon
    arr = np.asarray(im).copy()
    if name in DEMAGENTA.get(take, ()):
        arr[..., :3] = demagenta(arr[..., :3])
    if kind == WHITE:
        # Light: alpha from the painted light's brightness (not its strongest channel, which made a warm
        # glow a flat bright disc), tightened by GLOW_GAMMA, faded to nothing at the picture's edge.
        f = arr.astype(np.float32)
        lum = (0.3 * f[..., 0] + 0.59 * f[..., 1] + 0.11 * f[..., 2]) * (f[..., 3] / 255) / 255
        lum = lum / max(lum.max(), 1e-3)
        a = lum ** GLOW_GAMMA.get(take, 1.6)
        if name != "ripple":
            h0, w0 = a.shape
            yy, xx = np.mgrid[0:h0, 0:w0]
            edge = np.minimum.reduce([xx, w0 - 1 - xx, yy, h0 - 1 - yy]) / (0.12 * min(h0, w0) + 1)
            a = a * np.clip(edge, 0, 1)
        arr[..., 3] = (a * 255).clip(0, 255).astype(np.uint8)
        arr[..., :3] = 255
    elif kind == DARK:
        arr[..., :3] = CLOUD[take]
    im = Image.fromarray(arr)
    z = min(box[0] / im.width, box[1] / im.height)
    w, h = max(4, round(im.width * z / 4) * 4), max(4, round(im.height * z / 4) * 4)
    if name == "ripple":  # a soft band: stretch it to the box
        w, h = box
    big = im.resize((w, h), Image.LANCZOS)
    big.save(f"{dst}/{name}@2x.webp", lossless=False, quality=92, alpha_quality=100, method=6)
    big.resize((w * 3 // 4, h * 3 // 4), Image.LANCZOS).save(f"{dst}/{name}@1.5x.webp", quality=92, alpha_quality=100, method=6)
    big.resize((w // 2, h // 2), Image.LANCZOS).save(f"{dst}/{name}@1x.webp", quality=92, alpha_quality=100, method=6)
print(take, len(FILES), "files x3 ->", dst)
