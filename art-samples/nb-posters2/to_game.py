"""Crop/scale/format only: <poster>/m<k>/<poster>-m<k>.png -> <poster>/m<k>/poster.png (3:4 centre crop, kept at
source resolution) and <job>/poster-<file>-m<k>.webp (720x960, as Frostmaw); with --wire also copied to
web/public/noticeboard/concepts/ for the dev switch.
python3 to_game.py <poster> <k> [--wire] [--look modern|classic] [--src path]"""
import os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
WT = os.path.abspath(os.path.join(HERE, "..", ".."))
FILE = {"krallen": "krallen", "madness": "monster-madness", "weekend": "weekend", "rookie": "rookie"}
args = sys.argv[1:]
poster, k = args[0], args[1]
look = args[args.index("--look") + 1] if "--look" in args else "modern"
job = os.path.join(HERE, poster, f"{'m' if look == 'modern' else 'c'}{k}")
src = args[args.index("--src") + 1] if "--src" in args else os.path.join(job, f"{poster}-{'m' if look == 'modern' else 'c'}{k}.png")
im = Image.open(src).convert("RGB")
w, h = im.size
if w * 4 > h * 3:  # too wide: crop sides
    nw = h * 3 // 4; box = ((w - nw) // 2, 0, (w - nw) // 2 + nw, h)
else:  # too tall: crop top/bottom equally
    nh = w * 4 // 3; box = (0, (h - nh) // 2, w, (h - nh) // 2 + nh)
im = im.crop(box)
if box != (0, 0, w, h): im.save(os.path.join(job, "poster.png"))  # only when the take needed a crop
print(poster, k, "source", (w, h), "crop", box)
game = im.resize((720, 960), Image.LANCZOS)
gfile = os.path.join(job, f"poster-{FILE[poster]}-{'m' if look == 'modern' else 'c'}{k}.webp")
game.save(gfile, "WEBP", quality=82, method=6)
print("game file", gfile, os.path.getsize(gfile))
if "--wire" in args:  # round-1 concepts: the dev switch in posterArt.ts (localStorage bymr.posterConcept = k)
    d = os.path.join(WT, "web", "public", "noticeboard", "concepts"); os.makedirs(d, exist_ok=True)
    out = os.path.join(d, os.path.basename(gfile))
    game.save(out, "WEBP", quality=82, method=6)
    print("wired", out)
