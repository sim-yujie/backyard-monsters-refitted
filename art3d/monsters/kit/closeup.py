"""The close look: the portrait's details beside the same places on our large still.

`python closeup.py ../<monster>` after `render.py ../<monster> --hero`. monster.json needs
  "closeups": {"portrait": [cx, cy, r], "still": [cx, cy, r],            body centre and radius in pixels of each picture
               "views": {"eyes": [x, y, w, h], ...}}                     boxes in body radii from the centre, y down
Both crops use the same box, so size and place can be compared as well as finish.
Writes review/closeup-<view>.jpg (portrait left, ours right) and review/portrait-vs-3d.jpg."""
import sys

from PIL import Image

from common import KIT, Monster
from compare import portrait

GROUND = (165, 162, 145)
SIDE = 1000

m = Monster(sys.argv[1])
spec = m.config["closeups"]
column = m.config.get("portraitCol", round(3*m.dirs/8))
design = Image.open(KIT.parent / "refs" / m.config.get("portraitId", m.layout["id"]) / "portrait.png").convert("RGB")
raw = Image.open(m.work / "hero" / m.cell(0, column).name).convert("RGBA")
still = Image.new("RGB", raw.size, GROUND)
still.paste(raw, (0, 0), raw)
review = m.folder / "review"
for view, (x, y, w, h) in spec["views"].items():
    out = Image.new("RGB", (2*SIDE+8, round(SIDE*h/w)), (20, 20, 20))
    for i, (picture, (cx, cy, r)) in enumerate(((design, spec["portrait"]), (still, spec["still"]))):
        box = (cx+x*r, cy+y*r, cx+(x+w)*r, cy+(y+h)*r)
        crop = picture.crop(tuple(round(v) for v in box)).resize((SIDE, out.height), Image.Resampling.LANCZOS)
        out.paste(crop, (i*(SIDE+8), 0))
    out.save(review / f"closeup-{view}.jpg", quality=94)
    print(review / f"closeup-{view}.jpg")
portrait(m)
Image.open(m.work / "portrait-vs-3d.png").save(review / "portrait-vs-3d.jpg", quality=94)
