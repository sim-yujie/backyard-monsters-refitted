"""classic_blocks.py : the Classic (Flash) look of the Inferno Block's beta 12 levels 4 and 5. Flash's own Block looks
(levels 1-3, `iwalls/top.<n>.v2.png`) are small pre-rendered 3D at 1x; the Modern 3D look (`top.3d<n>@2x.webp`, from
walls-v1) is the same model rendered larger and cleaner (compared side by side: same shapes, Flash's darker and
softer). So the Classic L4/L5 are the Modern renders brought to Flash's own size and finish: halved to 1x
(premultiplied), darkened to Flash level 3's measured brightness (mean 0.261 against the 3D's 0.299) with a touch more
contrast, as 1x PNGs `top.k<n>[.damaged|.destroyed].png` at the Modern picture's place; shadows are Flash level 3's.
Run from the worktree root: ~/.cache/bymr-art-venv/bin/python -I art-samples/b12-iblock/classic_blocks.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "server/public/assets/buildings/iwalls"
GAIN, GAMMA = 0.87, 1.08


def classic(src):
    im = Image.open(D / src).convert("RGBA")
    q = im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")
    a = np.asarray(q).astype(np.float32) / 255
    a[..., :3] = np.clip(a[..., :3] ** GAMMA * GAIN, 0, 1)
    out = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGBA")
    return out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=40, threshold=2))


for lv in (4, 5):
    for st in ("", ".damaged", ".destroyed"):
        out = classic(f"top.3d{lv}{st}@2x.webp")
        out.save(D / f"top.k{lv}{st}.png", optimize=True)
        print(f"top.k{lv}{st}.png", out.size)
