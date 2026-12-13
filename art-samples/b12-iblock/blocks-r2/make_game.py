"""make_game.py: the four new Block 4-5 options as game files for the dev switch (`?blocks=b..e`,
web/src/game/yard/devBlockOptions.ts). Modern: sol's production paint brought to level 3's footprint at 2x
(`blocks.to_game`), `iwalls/options/top.<x><lv>@2x.webp`. Classic: the same picture in Flash's size and finish, the way
option A's Classic was made (`../classic_blocks.py`: halved, GAIN 0.87 / GAMMA 1.08, a light unsharp), plus 15% less
colour (the painted options run more saturated than Flash's 21%), `iwalls/options/top.k<x><lv>.png`.
Shadows: Modern option A's level 4 shadow, Classic Flash level 3's (same footprint). Destroyed: option A's rubble.
Run from this folder: ~/.cache/bymr-art-venv/bin/python -I make_game.py"""
import re
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance
sys.path.insert(0, ".")
import blocks as b

OUT = b.IW / "options"
OUT.mkdir(exist_ok=True)
GAIN, GAMMA, SAT = 0.87, 1.08, 0.85


def classic(im):
    q = im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")
    a = np.asarray(q).astype(np.float32) / 255
    a[..., :3] = np.clip(a[..., :3] ** GAMMA * GAIN, 0, 1)
    out = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGBA")
    alpha = out.getchannel("A")
    out = ImageEnhance.Color(out.convert("RGB")).enhance(SAT).convert("RGBA"); out.putalpha(alpha)
    return out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=40, threshold=2))


rows = []
for L in b.OPTIONS:
    x = L.lower(); modern, cls = [], []
    for lv, (im, ox, oy) in b.option_levels(L).items():
        im.save(OUT / f"top.{x}{lv}@2x.webp", lossless=True, method=6)
        classic(im).save(OUT / f"top.k{x}{lv}.png", optimize=True)
        modern.append(f'{{ from: {lv}, top: ["options/top.{x}{lv}@2x.webp", {ox}, {oy}], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, '
                      f'destroyed: {{ top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] }} }}')
        cls.append(f'{{ from: {lv}, top: ["options/top.k{x}{lv}.png", {ox}, {oy}], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, '
                   f'destroyed: {{ top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] }} }}')
        print(L, lv, im.size, ox, oy)
    rows.append(f'  // {L} {b.OPTIONS[L][0]}\n  {x}: {{\n    modern: [\n' + "".join(f"      {r},\n" for r in modern)
                + "    ],\n    classic: [\n" + "".join(f"      {r},\n" for r in cls) + "    ],\n  },\n")
ts = b.ROOT / "web/src/game/yard/devBlockOptions.ts"
s = ts.read_text()
s = re.sub(r"  // OPTIONS-DATA \(make_game.py\)\n(?:.*\n)*?(?=  // LADDERS-DATA|\};)", "  // OPTIONS-DATA (make_game.py)\n" + "".join(rows), s)
ts.write_text(s)
