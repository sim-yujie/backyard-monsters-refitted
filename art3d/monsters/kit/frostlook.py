"""The frost looks on the finished sheets, painting above, 3D below: plain, chilled, frozen solid (the game's own tints, `abilityTint` in
web/src/game/attack/AttackBattleLayer.ts, multiplied on as the game does) and the frost tribe's recolour where there is one.

`python frostlook.py ../<monster> [column]` -> review/frost.png"""
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from common import ASSETS, Monster

m = Monster(sys.argv[1])
col = int(sys.argv[2]) if len(sys.argv) > 2 else m.config.get("portraitCol", 10)
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
w, h = m.w*8, m.h*8
looks = [("Plain", None), ("Chilled", 0x9fd8ff), ("Frozen solid", 0xd8f4ff)]
pairs = [("Today's painting", m.sheet(4, True)), ("3D", ASSETS / "monsters" / f"{m.output}@4x.png")]
frost = [ASSETS / "monsters/frost" / p.name for _, p in pairs]
tribe = all(p.exists() for p in frost)
W = Image.new("RGB", ((len(looks)+tribe)*(w+6), 2*(h+36)), (25, 25, 25))
d = ImageDraw.Draw(W)
for j, (name, path) in enumerate(pairs):
    for i, (label, tint) in enumerate(looks + [("Frost tribe", None)]*tribe):
        a = Image.open(frost[j] if i == 3 else path).convert("RGBA").crop((col*m.w*4, 0, (col+1)*m.w*4, m.h*4))
        if tint:
            rgb = np.array([tint >> 16, tint >> 8 & 255, tint & 255, 255])/255
            a = Image.fromarray((np.asarray(a)*rgb).round().astype("u1"))
        a = a.resize((w, h), Image.Resampling.LANCZOS)
        tile = Image.new("RGB", (w, h), (132, 147, 172))
        tile.paste(a, (0, 0), a)
        W.paste(tile, (i*(w+6), j*(h+36)+30))
        d.text((i*(w+6)+6, j*(h+36)+4), f"{name}: {label.lower()}", fill="white", font=font)
W.save(m.folder / "review/frost.png")
print(m.folder / "review/frost.png", W.size)
