"""Cuts a take's two Codex sheets into sprites and packs them into one atlas per Quality.

    uv run --with numpy --with scipy --with pillow python -I tools/cut.py <take> <m-sheet> <g-sheet> <out-dir>

m-sheet: solid sprites on magenta (6x4). g-sheet: light/weather on black (6x4, row 4 three wide cells).
Writes <out>/items/<name>.png (2x), <out>/sheet-<take>@2x.png/.json, @1.5x, @1x (Pixi spritesheet JSON).
"""
import json, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

M_NAMES = ["tuft-1", "tuft-2", "tuft-3", "flower-1", "flower-2", "seed-1",
           "bfly1-open", "bfly1-half", "bfly1-closed", "bfly2-open", "bfly2-half", "bfly2-closed",
           "bird-up", "bird-level", "bird-down", "bird-glide", "leaf-1", "leaf-2",
           "leaf-3", "puddle-1", "puddle-2", "puddle-dry", "tuft-wind", "flower-3"]
G_NAMES = ["glow-window", "glow-lamp", "glow-harvester", "pool-1", "pool-2", "firefly-1",
           "firefly-2", "rain-1", "rain-2", "splash-1", "splash-2", "splash-3",
           "splash-4", "ripple", "snow-1", "snow-2", "gust", "glints",
           "cloud-1", "cloud-2", "cloud-3"]
# Fit box at 2x (w, h): the sprite is scaled to fit inside.
FIT = {
    "tuft-1": (60, 34), "tuft-2": (60, 46), "tuft-3": (64, 30), "flower-1": (60, 40), "flower-2": (60, 40),
    "seed-1": (60, 46), "tuft-wind": (60, 42), "flower-3": (60, 34),
    **{f"bfly{i}-{p}": (34, 34) for i in (1, 2) for p in ("open", "half", "closed")},
    **{f"bird-{p}": (72, 72) for p in ("up", "level", "down", "glide")},
    "leaf-1": (24, 24), "leaf-2": (24, 24), "leaf-3": (24, 24),
    "puddle-1": (150, 90), "puddle-2": (150, 90), "puddle-dry": (130, 80),
    "glow-window": (96, 96), "glow-lamp": (112, 112), "glow-harvester": (120, 180), "pool-1": (240, 140),
    "pool-2": (170, 100), "firefly-1": (40, 40), "firefly-2": (40, 40), "rain-1": (24, 64), "rain-2": (24, 64),
    "splash-1": (48, 40), "splash-2": (48, 40), "splash-3": (48, 40), "splash-4": (48, 40), "ripple": (84, 50),
    "snow-1": (22, 22), "snow-2": (22, 22), "gust": (520, 140), "glints": (64, 48),
    "cloud-1": (640, 360), "cloud-2": (640, 360), "cloud-3": (640, 360),
}
# Names drawn additively (light on black); the rest are solid.
LIGHT = set(G_NAMES)


def key_magenta(rgb):
    r, g, b = [rgb[..., i].astype(np.int32) for i in range(3)]
    m = np.minimum(r, b) - g
    bgish = m > 100
    lab, n = ndimage.label(bgish)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border)) | (m > 215)
    near = ndimage.binary_dilation(bg, iterations=3)
    alpha = np.where(bg, 0.0, 1.0)
    edge = near & ~bg
    t = np.clip((m - 50) / 80.0, 0, 1)
    alpha = np.where(edge, 1 - t, alpha)
    out = rgb.astype(np.float32).copy()
    # despill on the edge: pull red/blue down toward green
    k = g + (np.minimum(r, b) - g) * (1 - t) * 0.3
    for i in (0, 2):
        ch = out[..., i]
        out[..., i] = np.where(edge & (m > 30), np.minimum(ch, np.maximum(k, g)), ch)
    return np.dstack([out, alpha * 255]).clip(0, 255).astype(np.uint8)


def key_black(rgb):
    f = rgb.astype(np.float32)
    mx = f.max(axis=2)
    a = np.clip((mx - 8) / 247.0, 0, 1)
    col = np.where(a[..., None] > 0, f / np.maximum(a[..., None], 1e-3), 0)
    return np.dstack([col, a * 255]).clip(0, 255).astype(np.uint8)


def cell_boxes(w, h, cols, rows, wide_last=False):
    cw, ch = w / cols, h / rows
    boxes = []
    for r in range(rows):
        if wide_last and r == rows - 1:
            for c in range(3):
                boxes.append((c * w / 3, r * ch, (c + 1) * w / 3, (r + 1) * ch))
        else:
            for c in range(cols):
                boxes.append((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch))
    return boxes


def split(rgba, boxes, min_px=25):
    """Blobs (alpha > 12, joined by a small dilation) assigned to the cell holding their centre."""
    a = rgba[..., 3] > 12
    lab, n = ndimage.label(ndimage.binary_dilation(a, iterations=4))
    found = {i: None for i in range(len(boxes))}
    for sl_i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        mask = (lab[sl] == sl_i) & a[sl]
        if mask.sum() < min_px:
            continue
        ys, xs = np.nonzero(mask)
        cy, cx = ys.mean() + sl[0].start, xs.mean() + sl[1].start
        for i, (x0, y0, x1, y1) in enumerate(boxes):
            if x0 <= cx < x1 and y0 <= cy < y1:
                bb = (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)
                cur = found[i]
                found[i] = bb if cur is None else (min(cur[0], bb[0]), min(cur[1], bb[1]), max(cur[2], bb[2]), max(cur[3], bb[3]))
                break
    return found


def fit(im, box):
    w, h = box
    z = min(w / im.width, h / im.height)
    return im.resize((max(2, round(im.width * z)), max(2, round(im.height * z))), Image.LANCZOS)


def pad4(im):
    """Pads to a multiple of 4 px each way (centred across, bottom kept) so 1.5x and 1x copies are whole pixels."""
    W, H = -(-im.width // 4) * 4, -(-im.height // 4) * 4
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.paste(im, ((W - im.width) // 2, H - im.height))
    return out


def pack(items, width=1024):
    """Shelf packer on a 4 px grid with 4 px gaps."""
    order = sorted(items, key=lambda n: -items[n].height)
    x = y = shelf = 0
    pos = {}
    for n in order:
        im = items[n]
        if x + im.width > width:
            x, y, shelf = 0, y + shelf + 4, 0
        pos[n] = (x, y)
        x += im.width + 4
        shelf = max(shelf, im.height)
    H = -(-(y + shelf) // 4) * 4
    return pos, H


def main():
    take, msheet, gsheet, out = sys.argv[1:5]
    os.makedirs(f"{out}/items", exist_ok=True)
    items = {}
    for path, names, keyer, wide in ((msheet, M_NAMES, key_magenta, False), (gsheet, G_NAMES, key_black, True)):
        rgb = np.asarray(Image.open(path).convert("RGB"))
        rgba = keyer(rgb)
        h, w = rgb.shape[:2]
        boxes = cell_boxes(w, h, 6, 4, wide)
        found = split(rgba, boxes)
        for i, name in enumerate(names):
            bb = found.get(i)
            if bb is None:
                print("MISSING", name)
                continue
            m = 2
            crop = Image.fromarray(rgba).crop((max(0, bb[0] - m), max(0, bb[1] - m), min(w, bb[2] + m), min(h, bb[3] + m)))
            crop.save(f"{out}/items/{name}.full.png")
            items[name] = pad4(fit(crop, FIT[name]))
            items[name].save(f"{out}/items/{name}.png")
    pos, H = pack(items)
    atlas = Image.new("RGBA", (1024, H), (0, 0, 0, 0))
    for n, (x, y) in pos.items():
        atlas.paste(items[n], (x, y))
    for sc, tag in ((1.0, "@2x"), (0.75, "@1.5x"), (0.5, "@1x")):
        img = atlas if sc == 1 else atlas.resize((round(1024 * sc), round(H * sc)), Image.LANCZOS)
        fn = f"sheet-{take}{tag}"
        img.save(f"{out}/{fn}.png", optimize=True)
        frames = {}
        for n, (x, y) in pos.items():
            iw, ih = items[n].size
            fr = {"x": round(x * sc), "y": round(y * sc), "w": round(iw * sc), "h": round(ih * sc)}
            frames[n] = {"frame": fr, "rotated": False, "trimmed": False,
                         "spriteSourceSize": {"x": 0, "y": 0, "w": fr["w"], "h": fr["h"]},
                         "sourceSize": {"w": fr["w"], "h": fr["h"]}}
        meta = {"image": f"{fn}.png", "format": "RGBA8888", "size": {"w": img.width, "h": img.height},
                "scale": str(2 * sc)}
        with open(f"{out}/{fn}.json", "w") as f:
            json.dump({"frames": frames, "meta": meta}, f, separators=(",", ":"))
    print(take, "items", len(items), "atlas", 1024, H)


main()
