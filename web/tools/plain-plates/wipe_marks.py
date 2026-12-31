"""Wipes the letter-like marks off Frostmaw's towers (level 3 pictures, both looks).

They looked like Norse runes, some of which hate groups use (owner, 31 Dec 2026).
Run ONCE on the painted pictures; running it again changes nothing that shows:

    uv run --no-project --with pillow --with numpy --with opencv-python-headless \
        python web/tools/plain-plates/wipe_marks.py
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3] / "server/public/assets/buildings"

# Boxes (x0, y0, x1, y1) in @2x pixels.
SPIRE = [(53, 62, 84, 116)]
TOTEM = [(43, 136, 60, 163), (112, 136, 130, 163), (77, 186, 95, 208)]
BEACON = [(20, 121, 38, 143), (100, 121, 118, 143)]
BOXES = {
    "frostspire": {"body.t3": SPIRE, "top.t3": SPIRE, "top.t3.damaged": [(58, 29, 87, 58)], "top.c3": [(54, 53, 80, 109)], "top.c3.damaged": [(55, 30, 84, 57)]},
    "hushtotem": {
        "body.t3": TOTEM,
        "top.t3": TOTEM,
        "top.t3.damaged": TOTEM,
        "top.c3": [(34, 135, 51, 162), (96, 135, 113, 162), (65, 184, 83, 208)],
        "top.c3.damaged": [(43, 148, 61, 175), (112, 148, 130, 175), (77, 203, 95, 226)],
    },
    "aurorabeacon": {"body.t3": BEACON, "top.t3": BEACON, "top.t3.damaged": [(33, 112, 51, 134), (112, 112, 131, 134)], "top.c3": [(20, 119, 38, 141), (97, 119, 117, 141)], "top.c3.damaged": [(26, 116, 45, 140), (109, 116, 130, 140)]},
}
FRAMES = {"frostspire": 32, "hushtotem": 32, "aurorabeacon": 0}


def wipe(rgba, boxes, tower, k):
    """`rgba` with every mark inside `boxes` (at scale `k` of @2x) painted over from around it."""
    rgb = rgba[..., :3].copy()
    h, w = rgb.shape[:2]
    mask = np.zeros((h, w), np.uint8)
    for x0, y0, x1, y1 in boxes:
        x0, x1 = (max(0, min(w, round(v * k))) for v in (x0, x1))
        y0, y1 = (max(0, min(h, round(v * k))) for v in (y0, y1))
        if x1 - x0 < 3 or y1 - y0 < 3:
            continue
        part = rgb[y0:y1, x0:x1].astype(int)
        r, g, b = part[..., 0], part[..., 1], part[..., 2]
        if tower == "hushtotem":
            hit = (np.minimum(r, b) - g > 7)
        else:
            size = max(3, round(15 * k) | 1)
            around = cv2.medianBlur(rgb[..., 0], size)[y0:y1, x0:x1].astype(int)
            hit = r - around > 12
        mask[y0:y1, x0:x1] = hit * 255
    mask = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=2 if k > 0.7 else 1)
    out = rgba.copy()
    out[..., :3] = cv2.inpaint(rgb, mask, 3, cv2.INPAINT_TELEA)
    return out


for tower, pictures in BOXES.items():
    for size, k in (("2x", 1), ("1.5x", 0.75), ("1x", 0.5)):
        body = np.array(Image.open(ROOT / tower / f"body.t3@{size}.webp").convert("RGBA"))
        frames = FRAMES[tower]
        if frames:
            path = ROOT / tower / f"anim.t3@{size}.webp"
            strip = np.array(Image.open(path).convert("RGBA"))
            fw = strip.shape[1] // frames
            _, _, _, (ox, oy) = cv2.minMaxLoc(cv2.matchTemplate(body[..., :3], strip[:, :fw, :3].copy(), cv2.TM_CCOEFF_NORMED))
            moved = [(x0 - ox / k, y0 - oy / k, x1 - ox / k, y1 - oy / k) for x0, y0, x1, y1 in pictures["body.t3"]]
            for i in range(frames):
                strip[:, i * fw : (i + 1) * fw] = wipe(strip[:, i * fw : (i + 1) * fw], moved, tower, k)
            print(tower, size, "frame at", ox, oy)
            Image.fromarray(strip).save(path, quality=93, method=6, exact=True)
        for name, boxes in pictures.items():
            path = ROOT / tower / f"{name}@{size}.webp"
            Image.fromarray(wipe(np.array(Image.open(path).convert("RGBA")), boxes, tower, k)).save(path, quality=95, method=6, exact=True)
