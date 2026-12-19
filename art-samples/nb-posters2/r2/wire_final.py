"""Wire the final take of each round-2 poster (final.json): an optional zoom that drops the top `top` of the
painting (and the same share from the sides, keeping 3:4) so the face clears the PC card's glass panel, then
<take>/poster-game.png (source res) and the 720x960 webp in web/public/noticeboard/concepts/."""
import json, os
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); WT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
FILE = {"krallen": "krallen", "madness": "monster-madness", "weekend": "weekend"}
for job, f in json.load(open(os.path.join(HERE, "final.json"))).items():
    p, t = job.split("/"); d = os.path.join(HERE, job, f["take"])
    im = Image.open(os.path.join(d, "poster.png")).convert("RGB"); w, h = im.size; k = f["top"]
    if k: im = im.crop((round(w * k / 2), round(h * k), round(w * (1 - k / 2)), h))
    im.save(os.path.join(d, "poster-game.png"))
    game = im.resize((720, 960), Image.LANCZOS); name = f"poster-{FILE[p]}-{t}.webp"
    game.save(os.path.join(d, name), "WEBP", quality=82, method=6)
    game.save(os.path.join(WT, "web", "public", "noticeboard", "concepts", name), "WEBP", quality=82, method=6)
    print(job, f, im.size)
