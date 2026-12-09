"""fit_size.py : sizes each cut damaged/destroyed piece (cut/<name>.png, full Codex resolution) to its Modern 3D
counterpart: the scale that makes its box's area match (the geometric mean of the width and height fits), so the
Classic piece is as big as the Modern one it copies and stands on its Modern shadow. Writes cut/<name>.game@2x.png.

    python3 tools/fit_size.py
"""
import sys
from pathlib import Path

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
import artlib  # noqa: E402
from PIL import Image  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
A = HERE.parents[2] / "server/public/assets/buildings"
PIECES = {f"{k}-t{t}-damaged": (f, f"top.t{t}.damaged@2x.webp") for k, f in
          (("spire", "frostspire"), ("beacon", "aurorabeacon"), ("hush", "hushtotem")) for t in (1, 2, 3)}
PIECES.update({f"{k}-destroyed": (f, "top.t1.destroyed@2x.webp") for k, f in
               (("spire", "frostspire"), ("beacon", "aurorabeacon"), ("hush", "hushtotem"))})
PIECES.update({"wall-damaged": ("rimewall", "top.3d1.damaged@2x.webp"), "wall-destroyed": ("rimewall", "top.3d1.destroyed@2x.webp")})


def box(im):
    return im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()


for name, (folder, file) in PIECES.items():
    m = Image.open(A / folder / file).convert("RGBA")
    mb = box(m)
    c = Image.open(HERE / "cut" / f"{name}.png").convert("RGBA")
    cb = box(c)
    c = c.crop(cb)
    z = (((mb[2] - mb[0]) * (mb[3] - mb[1])) / ((cb[2] - cb[0]) * (cb[3] - cb[1]))) ** 0.5
    g = artlib.clean(artlib.scale(c, z), 24, despill=False)
    g.save(HERE / "cut" / f"{name}.game@2x.png")
    print(f"{name}: {g.width / 2:.0f}x{g.height / 2:.0f} (Modern {(mb[2] - mb[0]) / 2:.0f}x{(mb[3] - mb[1]) / 2:.0f})")
