"""Round 2: r2/<poster>/<tag>/<poster>-<tag>.png -> poster.png (3:4 centre crop) + poster-<file>-<tag>.webp (720x960),
wired into web/public/noticeboard/concepts/ for the dev switch (bymr.posterConcept 5/6). python3 to_game_r2.py <poster> <tag>"""
import os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); WT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
FILE = {"krallen": "krallen", "madness": "monster-madness", "weekend": "weekend"}
poster, tag = sys.argv[1], sys.argv[2]
job = os.path.join(HERE, poster, tag)
im = Image.open(os.path.join(job, f"{poster}-{tag}.png")).convert("RGB"); w, h = im.size
if w * 4 > h * 3: nw = h * 3 // 4; box = ((w - nw) // 2, 0, (w - nw) // 2 + nw, h)
else: nh = w * 4 // 3; box = (0, (h - nh) // 2, w, (h - nh) // 2 + nh)
im = im.crop(box); im.save(os.path.join(job, "poster.png"))
game = im.resize((720, 960), Image.LANCZOS)
name = f"poster-{FILE[poster]}-{tag}.webp"
game.save(os.path.join(job, name), "WEBP", quality=82, method=6)
out = os.path.join(WT, "web", "public", "noticeboard", "concepts", name); game.save(out, "WEBP", quality=82, method=6)
print(poster, tag, (w, h), "crop", box, "->", out, os.path.getsize(out))
