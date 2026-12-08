"""sheet.py : the exported game files laid out as the yard draws them (shadow multiplied onto the ground, then the
picture at its offset from the building's origin), at @2x, beside the game's own Modern 3D towers for scale.

    uv run --no-project --with numpy --with pillow python -I sheet.py <name> <out.png> [cell]

<name>: frostspire, aurorabeacon, hushtotem (towers: Tesla and Cannon tiers beside), rimewall (Block beside), icespiketrap
(Booby Trap beside). Two rows: grass, snow. With `cell` N the towers show their idle strip's cell N instead of the
still (for the loop film).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ASSETS = ROOT / "server" / "public" / "assets"
B = ASSETS / "buildings"
NAME, OUT = sys.argv[1], Path(sys.argv[2])
CELL = int(sys.argv[3]) if len(sys.argv) > 3 else None
S = 2                                                     # @2x: the files' own pixels

# The game's own rows (buildingArtTiers.ts), for scale
TESLA = [("lightningtower", ["top.t1@2x.webp", -35, -62], ["shadow.t1.jpg", -31, 8]),
         ("lightningtower", ["top.t2@2x.webp", -35, -85], ["shadow.t2.jpg", -31, -1]),
         ("lightningtower", ["top.t3@2x.webp", -35, -106], ["shadow.t3.jpg", -32, -8])]
CANNON = [("cannontower", ["top.t1@2x.webp", -33, -18], ["shadow.t1.jpg", -31, 22]),
          ("cannontower", ["top.t2@2x.webp", -33, -33], ["shadow.t2.jpg", -31, 17]),
          ("cannontower", ["top.t3@2x.webp", -33, -44], ["shadow.t3.jpg", -31, 12])]
SNIPER = [("snipertower", ["top.t1@2x.webp", -40, -45], ["shadow.t1.jpg", -37, 12]),
          ("snipertower", ["top.t2@2x.webp", -40, -75], ["shadow.t2.jpg", -37, 2]),
          ("snipertower", ["top.t3@2x.webp", -40, -105], ["shadow.t3.jpg", -38, -4])]
BLOCK = [("walls", ["top.3d1@2x.webp", -21, -21], ["shadow.3d1.jpg", -20, -2]),
         ("walls", ["top.3d5@2x.webp", -20, -20], ["shadow.3d5.jpg", -21, -2])]
BOOBY = [("boobytrap", ["top.3d1@2x.webp", -14, 2], ["shadow.3d1.jpg", -1, 7])]


def tile(kind, w, h):
    src = {"grass": ASSETS / "yardbg/grass/2174_isograss1_isograss1.png", "snow": ASSETS / "yardbg/snow/layer1.webp"}[kind]
    t = Image.open(src).convert("RGB")
    t = t.resize((t.width * S // 2, t.height * S // 2), Image.LANCZOS) if kind == "grass" else t
    bg = Image.new("RGB", (w, h))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            bg.paste(t, (x, y))
    return bg


def place(bg, ox, oy, folder, top, shadow, strip=None):
    if shadow:
        sh = Image.open(B / folder / shadow[0]).convert("L")
        sh = sh.resize((sh.width * S, sh.height * S), Image.BILINEAR)
        x, y = ox + shadow[1] * S, oy + shadow[2] * S
        region = np.asarray(bg.crop((x, y, x + sh.width, y + sh.height))).astype("float32")
        region *= (np.asarray(sh).astype("float32") / 255)[..., None]
        bg.paste(Image.fromarray(region.astype("uint8")), (x, y))
    im = Image.open(B / folder / top[0]).convert("RGBA")
    bg.paste(im, (ox + top[1] * S, oy + top[2] * S), im)
    if strip is not None:
        file, sx, sy, w, h, n = strip[0]
        cell = strip[1]
        st = Image.open(B / folder / file).convert("RGBA")
        cols = st.width // (w * S)
        c = st.crop(((cell % cols) * w * S, (cell // cols) * h * S, (cell % cols + 1) * w * S, (cell // cols + 1) * h * S))
        bg.paste(c, (ox + sx * S, oy + sy * S), c)


rows = [json.loads(l) for l in (HERE / "rows" / f"{NAME}.jsonl").read_text().splitlines()]
tower = NAME in ("frostspire", "aurorabeacon", "hushtotem", "snowballmortar", "iciclelance")
items = []                                       # (label, folder, top, shadow, strip)
if NAME == "snowballmortar":
    for (f, t, s), n in zip(CANNON, (1, 2, 3)):
        items.append((f"Cannon t{n}", f, t, s, None))
    for (f, t, s), n in zip((SNIPER[0], SNIPER[2]), (1, 3)):
        items.append((f"Sniper t{n}", f, t, s, None))
elif NAME == "iciclelance":
    items += [("Cannon t3", *CANNON[2], None), ("Sniper t3", *SNIPER[2], None), ("Tesla t3", *TESLA[2], None)]
elif tower:
    for (f, t, s), n in zip(TESLA, (1, 2, 3)):
        items.append((f"Tesla t{n}", f, t, s, None))
    for (f, t, s), n in zip(CANNON, (1, 2, 3)):
        items.append((f"Cannon t{n}", f, t, s, None))
elif NAME == "rimewall":
    items += [("Block 1", *BLOCK[0], None), ("Block 5", *BLOCK[1], None)]
else:
    items += [("Booby Trap", *BOOBY[0], None)]
for r in rows:
    st = r.get("state", "")
    label = (f"t{r['level']}" if tower else "") + (f" {st}" if st else "")
    if NAME in ("snowballmortar", "iciclelance") and not st:
        label = f"{'Mortar' if NAME == 'snowballmortar' else 'Lance'} t{r['level']}"
    strip = (r["anim"], CELL) if (CELL is not None and "anim" in r) else None
    items.append((label.strip() or "look", NAME, r["top"], r["shadow"], strip))

slot = (120 if tower else 64) * S
up, down = (128 if tower else 40) * S, (70 if tower else 40) * S
W, H = slot * len(items), (up + down) * 2 + 24
sheet = Image.new("RGB", (W, H), (30, 30, 30))
font = ImageFont.load_default(size=22)
for ri, kind in enumerate(("grass", "snow")):
    bg = tile(kind, W, up + down)
    for i, (label, f, top, sh, strip) in enumerate(items):
        place(bg, i * slot + slot // 2 - (8 * S if tower else 0), up, f, top, sh, strip)
    sheet.paste(bg, (0, ri * (up + down)))
d = ImageDraw.Draw(sheet)
for i, (label, *_rest) in enumerate(items):
    d.text((i * slot + 8, 4), label, fill=(255, 255, 255), font=font, stroke_width=3, stroke_fill=(0, 0, 0))
OUT.parent.mkdir(parents=True, exist_ok=True)
sheet.save(OUT)
print(OUT, sheet.size)
