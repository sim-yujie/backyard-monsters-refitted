"""Round 3: <job>/<take>/<name>.png (Codex output) -> <take>/poster.png (3:4 centre crop, optional top zoom `top`)
+ <take>/poster-game.webp (720x960). python3 to_game_r3.py <job> <take> [top]"""
import glob, os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
job, take = sys.argv[1], sys.argv[2]; k = float(sys.argv[3]) if len(sys.argv) > 3 else 0
d = os.path.join(HERE, job, take)
src = [f for f in glob.glob(os.path.join(d, "*.png")) if os.path.basename(f) not in ("poster.png",)][0]
im = Image.open(src).convert("RGB"); w, h = im.size
if w * 4 > h * 3: nw = h * 3 // 4; box = ((w - nw) // 2, 0, (w - nw) // 2 + nw, h)
else: nh = w * 4 // 3; box = (0, (h - nh) // 2, w, (h - nh) // 2 + nh)
im = im.crop(box); w, h = im.size
if k: im = im.crop((round(w * k / 2), round(h * k), round(w * (1 - k / 2)), h))
im.save(os.path.join(d, "poster.png"))
im.resize((720, 960), Image.LANCZOS).save(os.path.join(d, "poster-game.webp"), "WEBP", quality=82, method=6)
print(job, take, os.path.basename(src), (w, h), "->", im.size)
