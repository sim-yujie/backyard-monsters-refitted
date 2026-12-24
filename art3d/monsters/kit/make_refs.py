#!/usr/bin/env python3
"""Reference pack for one monster: python3 make_refs.py C1 -> art3d/monsters/refs/C1/

portrait.png        the Hatchery/Locker portrait, 3x (the design reference)
painting-rows.png   today's battle picture: 8 headings across, every row, native 4x pixels, on grass
painting-turn.png   row 0 in 10 headings, enlarged (pose, angle and footprint only)
"""
import json, os, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(HERE + "/../../..")
L = json.load(open(HERE + "/layouts.json"))
GRASS = (96, 130, 70, 255)
for mid in sys.argv[1:]:
    v = L[mid]; out = f"{HERE}/../refs/{mid}"; os.makedirs(out, exist_ok=True)
    p = f"{ROOT}/web/public/portraits/{mid.replace('Gold', '')}.webp"
    if os.path.exists(p):
        im = Image.open(p).convert("RGB"); im.resize((im.width * 3, im.height * 3), Image.LANCZOS).save(out + "/portrait.png")
    s = Image.open(f"{ROOT}/server/public/assets/{v['painting']}").convert("RGBA"); k = v["scale"]
    w, h = v["cellW"] * k, v["cellH"] * k
    def grid(cols, rows, z):
        g = Image.new("RGBA", (w * len(cols), h * len(rows)), GRASS)
        for y, r in enumerate(rows):
            for x, c in enumerate(cols):
                g.alpha_composite(s.crop((c * w, r * h, c * w + w, r * h + h)), (x * w, y * h))
        return g.resize((int(g.width * z), int(g.height * z)), Image.LANCZOS).convert("RGB")
    d = v["directions"]
    grid([i * d // 8 for i in range(8)], range(v["rows"]), 1).save(out + "/painting-rows.png")
    g = grid([i * d // 10 for i in range(10)], [0], 2)
    a, b = g.crop((0, 0, g.width // 2, g.height)), g.crop((g.width // 2, 0, g.width, g.height))
    o = Image.new("RGB", (a.width, a.height * 2)); o.paste(a, (0, 0)); o.paste(b, (0, a.height)); o.save(out + "/painting-turn.png")
