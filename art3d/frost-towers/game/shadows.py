"""shadows.py : the frost defences' ground shadows made to match the Modern 3D towers' beside them (owner, Review Desk
8 Dec 2026: "Shorten to match"). Run after the export (it rewrites the shadow files and the rows in game/rows/).

    uv run --no-project --with numpy --with pillow python -I shadows.py <folder> [<folder> ...]

Run it once per fresh export (the wall's and trap's clean-up is not to be run twice on the same file).

- The three towers (every tier, damaged and destroyed): the game's own stand-in shadow, the one the Tesla's and the
  Cannon's tiers stand on (`web/tools/tower-tiers/export.py` `shadow()`): the look's silhouette (its 1x picture) leaned
  back and flattened onto its lowest line, blurred 3 px, 45% dark, an RGB JPEG multiplied onto the ground. The rendered
  sun shadow was about twice as long and twice as dark.
- The Rime Wall and the Ice Spike Trap: the rendered shadow keeps its shape (its length already matches the 3D Block's
  and the traps'), less the faint sky-occlusion wash round it, as dark at its darkest as the Block's (wall) or the
  Heavy Trap's fired one (the fired trap).
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
B = ROOT / "server" / "public" / "assets" / "buildings"
TOWERS = ("frostspire", "aurorabeacon", "hushtotem", "snowballmortar", "iciclelance")
PAD = 8
# the reference's darkest point (255 - the JPEG's lowest grey): walls/shadow.3d1.jpg 222 (destroyed 210),
# heavytrap/shadow.3d1.destroyed.jpg 183
DARKEST = {("rimewall", ""): 222, ("rimewall", "damaged"): 222, ("rimewall", "destroyed"): 210,
           ("icespiketrap", "destroyed"): 183}
WASH = 0.22                     # shade below this (out of 1) is the catcher's sky-occlusion wash, not the cast shadow


def stand_in(alpha, bot):
    """export.py's shadow(): the silhouette leaned back and flattened onto the ground line `bot`, blurred."""
    h, w = alpha.shape
    pad = h
    a = np.zeros((h, w + pad), "uint8")
    a[:, :w] = (alpha * 255).astype("uint8")
    sq = Image.fromarray(a).transform((w + pad, h), Image.AFFINE, (1, 0.9, -0.9 * bot, 0, 1 / 0.35, bot - bot / 0.35),
                                      Image.BILINEAR)
    return np.asarray(sq.filter(ImageFilter.GaussianBlur(3))).astype(float) / 255


def tower_shadow(name, row):
    file, tx, ty = row["top"]
    two = Image.open(B / name / file).convert("RGBA")
    one = two.convert("RGBa").resize((two.width // 2, two.height // 2), Image.LANCZOS).convert("RGBA")
    al = np.asarray(one)[..., 3].astype(float) / 255
    al = np.pad(al, ((PAD, PAD), (PAD, 0)))
    bot = int(np.where(al.max(1) > 0.5)[0].max())
    sh = stand_in(al, bot)
    ys, xs = np.where(sh > 0.02)
    sx0, sy0, sx1, sy1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    mult = (255 * (1 - 0.45 * sh[sy0:sy1, sx0:sx1])).round().astype("uint8")
    out = row["shadow"][0]
    Image.fromarray(mult).convert("RGB").save(B / name / out, "JPEG", quality=85, optimize=True)
    return [out, int(tx - PAD + sx0), int(ty - PAD + sy0)]


def cleaned_shadow(name, row):
    file, x, y = row["shadow"]
    shade = 1 - np.asarray(Image.open(B / name / file).convert("L")).astype(float) / 255
    s = np.clip((shade - WASH) / (1 - WASH), 0, 1)
    s = s / max(s.max(), 1e-3) * DARKEST[(name, row.get("state", ""))] / 255
    ys, xs = np.where(s > 0.02)
    sx0, sy0, sx1, sy1 = max(0, xs.min() - 1), max(0, ys.min() - 1), xs.max() + 2, ys.max() + 2
    gray = np.clip(255 * (1 - s[sy0:sy1, sx0:sx1]) + 0.5, 0, 255).astype("uint8")
    Image.fromarray(gray, "L").save(B / name / file, "JPEG", quality=90)
    return [file, int(x + sx0), int(y + sy0)]


for name in sys.argv[1:]:
    p = HERE / "rows" / f"{name}.jsonl"
    rows = [json.loads(l) for l in p.read_text().splitlines()]
    for r in rows:
        if not r["shadow"]:
            continue
        before = r["shadow"]
        r["shadow"] = tower_shadow(name, r) if name in TOWERS else cleaned_shadow(name, r)
        print(name, r.get("state", f"t{r['level']}"), before, "->", r["shadow"])
    p.write_text("".join(json.dumps(r) + "\n" for r in rows))
