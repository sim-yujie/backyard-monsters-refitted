"""make_game.py (round 4): Ladder 3's polished takes as game files for the dev switch (web/src/game/yard/devBlockOptions.ts).
Same recipe as round 3 (../blocks-r3/make_game.py): Modern = sol's paint on level 3's footprint at 2x,
`iwalls/options/top.<id><lv>@2x.webp`; Classic = the same picture halved in Flash's finish, `iwalls/options/top.k<id><lv>.png`.
Wires blocks.WIRED (id -> take folder). Run from this folder: ~/.cache/bymr-art-venv/bin/python -I make_game.py"""
import importlib.util
import re
import sys
sys.path.insert(0, ".")
import blocks as b


OUT = b.IW / "options"


def classic(im):
    # round 3's Classic finish, without running round 3's script body
    import numpy as np
    from PIL import Image, ImageFilter, ImageEnhance
    GAIN, GAMMA, SAT = 0.87, 1.08, 0.85
    q = im.convert("RGBa").resize((im.width // 2, im.height // 2), Image.LANCZOS).convert("RGBA")
    a = np.asarray(q).astype(np.float32) / 255
    a[..., :3] = np.clip(a[..., :3] ** GAMMA * GAIN, 0, 1)
    out = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGBA")
    alpha = out.getchannel("A")
    out = ImageEnhance.Color(out.convert("RGB")).enhance(SAT).convert("RGBA"); out.putalpha(alpha)
    return out.filter(ImageFilter.UnsharpMask(radius=0.6, percent=40, threshold=2))


rows = []
for x, folder in b.WIRED.items():
    modern, cls = [], []
    for lv, (im, ox, oy) in b.levels(folder).items():
        im.save(OUT / f"top.{x}{lv}@2x.webp", lossless=True, method=6)
        classic(im).save(OUT / f"top.k{x}{lv}.png", optimize=True)
        modern.append(f'{{ from: {lv}, top: ["options/top.{x}{lv}@2x.webp", {ox}, {oy}], shadow: ["shadow.3d4.jpg", -21, -4], lift: 0, '
                      f'destroyed: {{ top: ["top.3d4.destroyed@2x.webp", -20, -6], shadow: ["shadow.3d4.destroyed.jpg", -17, 7] }} }}')
        cls.append(f'{{ from: {lv}, top: ["options/top.k{x}{lv}.png", {ox}, {oy}], shadow: ["shadow.3.v2.jpg", -20, -1], lift: 0, '
                   f'destroyed: {{ top: ["top.k4.destroyed.png", -20, -6], shadow: ["shadow.3.v2.jpg", -20, -1] }} }}')
        print(x, lv, im.size, ox, oy)
    rows.append(f'  // Ladder 3 polished, {x}, take {folder[1].upper()}: {b.TAKES[folder].replace("->", "to").replace(" (second pass)", ", second pass")}, round 4\n  {x}: {{\n    modern: [\n'
                + "".join(f"      {r},\n" for r in modern) + "    ],\n    classic: [\n" + "".join(f"      {r},\n" for r in cls) + "    ],\n  },\n")
ts = b.ROOT / "web/src/game/yard/devBlockOptions.ts"
s = ts.read_text()
MARK = "  // TAKES-DATA (blocks-r4/make_game.py)\n"
if MARK not in s:
    s = s.replace("\n};\n", "\n" + MARK + "};\n", 1)
s = re.sub(re.escape(MARK) + r"(?:.*\n)*?(?=\};)", MARK + "".join(rows), s)
ts.write_text(s)
