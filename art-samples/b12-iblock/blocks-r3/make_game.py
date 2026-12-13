"""make_game.py (round 3): the three Block ladders' levels 4-5 as game files for the dev switch (`?blocks=l1|l2|l3`,
web/src/game/yard/devBlockOptions.ts). Same recipe as round 2 (../blocks-r2/make_game.py): Modern = sol's production
paint on level 3's footprint at 2x, `iwalls/options/top.<id><lv>@2x.webp`; Classic = the same picture halved in Flash's
finish (GAIN 0.87 / GAMMA 1.08, light unsharp, 15% less colour), `iwalls/options/top.k<id><lv>.png`.
Shadows and rubble as round 2. Run from this folder: ~/.cache/bymr-art-venv/bin/python -I make_game.py"""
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
for x, (name, _) in b.LADDERS.items():
    modern, cls = [], []
    for lv, (im, ox, oy) in b.levels(x).items():
        im.save(OUT / f"top.{x}{lv}@2x.webp", lossless=True, method=6)
        classic(im).save(OUT / f"top.k{x}{lv}.png", optimize=True)
        modern.append(f'{{ from: {lv}, top: ["options/top.{x}{lv}@2x.webp", {ox}, {oy}], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, '
                      f'destroyed: {{ top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] }} }}')
        cls.append(f'{{ from: {lv}, top: ["options/top.k{x}{lv}.png", {ox}, {oy}], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, '
                   f'destroyed: {{ top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] }} }}')
        print(x, lv, im.size, ox, oy)
    rows.append(f'  // Ladder {x[1:]}: {name.replace("->", "to")} (round 3)\n  {x}: {{\n    modern: [\n' + "".join(f"      {r},\n" for r in modern)
                + "    ],\n    classic: [\n" + "".join(f"      {r},\n" for r in cls) + "    ],\n  },\n")
ts = b.ROOT / "web/src/game/yard/devBlockOptions.ts"
s = ts.read_text()
MARK = "  // LADDERS-DATA (blocks-r3/make_game.py)\n"
if MARK not in s:
    s = s.replace("\n};\n", "\n" + MARK + "};\n", 1)
s = re.sub(re.escape(MARK) + r"(?:.*\n)*?(?=  // TAKES-DATA|\};)", MARK + "".join(rows), s)
ts.write_text(s)
