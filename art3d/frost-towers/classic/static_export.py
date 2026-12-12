"""static_export.py : the Classic game files of the five Frostmaw defences that do not turn (Frost Spire, Aurora
Beacon, Hush Totem, Rime Wall, Ice Spike Trap), take B "Refreshed Flash" (owner, desk frost-classic-r1, 9 Dec 2026).

    uv run --no-project --with numpy --with pillow python -I static_export.py

Pictures (Codex sol paintings, cut to the in-game size of the approved Modern still they copy):
  takeb/<item>-t<n>.game@2x.png   the tiers (round 1, frost-classic, kept by the owner)
  cut/<item>-t<n>-damaged / -destroyed.game@2x.png   this round's rough damaged pass (jobs/d1, d2)
  takeb/wall-block, trap-armed, trap-fired   the Rime Wall and the Ice Spike Trap (fired = its destroyed look)

Each is saved beside the Modern files as `top.c<n>[.damaged|.destroyed]@2x.webp` (the Observatory's Classic naming)
with its top-left placed so that the bottom middle of what is drawn stands where the Modern picture's does: on the
Modern shadow, which the Classic look reuses (`shadow.*.jpg`). Rows into rows/<folder>.jsonl (offsets in 1x px from
the building's origin, as game/rows). No idle glow strip: the Classic towers stand still, as Flash's did.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
A = ROOT / "server/public/assets/buildings"
MROWS = HERE.parent / "game/rows"
TOWERS = {"spire": "frostspire", "beacon": "aurorabeacon", "hush": "hushtotem"}


def box(im):
    a = np.asarray(im.getchannel("A")) > 24
    ys, xs = np.nonzero(a)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def place(src, folder, modern, out):
    """Saves `src` as `out` in `folder`, standing where the Modern picture (a row's [file, x, y]) stands."""
    im = Image.open(src).convert("RGBA")
    m = Image.open(A / folder / modern[0]).convert("RGBA")
    mb = box(m)
    bottom = modern[2] + mb[3] / 2
    centre = modern[1] + (mb[0] + mb[2]) / 4
    cb = box(im)
    im = im.crop(cb)
    if im.width % 2 or im.height % 2:                        # an even @2x: whole @1.5x pixels
        pad = Image.new("RGBA", (im.width + im.width % 2, im.height + im.height % 2), (0, 0, 0, 0))
        pad.paste(im, (0, pad.height - im.height))
        im = pad
    im.save(A / folder / out, "WEBP", quality=90, alpha_quality=100, method=6)
    return [out, round(centre - im.width / 4), round(bottom - im.height / 2)]


def rows_of(folder):
    rows = [json.loads(l) for l in (MROWS / f"{folder}.jsonl").read_text().splitlines()]
    plain = [r for r in rows if "state" not in r]
    dmg = {r["level"]: r for r in rows if r.get("state") == "damaged"}
    dead = [r for r in rows if r.get("state") == "destroyed"]
    return plain, dmg, dead[0] if dead else None


(HERE / "rows").mkdir(exist_ok=True)
sizes = {}
for item, folder in TOWERS.items():
    plain, dmg, dead = rows_of(folder)
    out = []
    for r in plain:
        t = r["level"]
        out.append(dict(building=folder, level=t, top=place(HERE / f"takeb/{item}-t{t}.game@2x.png", folder, r["top"], f"top.c{t}@2x.webp"),
                        shadow=r["shadow"]))
        out.append(dict(building=folder, level=t, state="damaged",
                        top=place(HERE / f"cut/{item}-t{t}-damaged.game@2x.png", folder, dmg[t]["top"], f"top.c{t}.damaged@2x.webp"),
                        shadow=dmg[t]["shadow"]))
    out.append(dict(building=folder, level=1, state="destroyed",
                    top=place(HERE / f"cut/{item}-destroyed.game@2x.png", folder, dead["top"], "top.c1.destroyed@2x.webp"),
                    shadow=dead["shadow"]))
    (HERE / "rows" / f"{folder}.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))

plain, dmg, dead = rows_of("rimewall")
out = [dict(building="rimewall", level=1, top=place(HERE / "takeb/wall-block.game@2x.png", "rimewall", plain[0]["top"], "top.c1@2x.webp"), shadow=plain[0]["shadow"]),
       dict(building="rimewall", level=1, state="damaged", top=place(HERE / "cut/wall-damaged.game@2x.png", "rimewall", dmg[1]["top"], "top.c1.damaged@2x.webp"), shadow=dmg[1]["shadow"]),
       dict(building="rimewall", level=1, state="destroyed", top=place(HERE / "cut/wall-destroyed.game@2x.png", "rimewall", dead["top"], "top.c1.destroyed@2x.webp"), shadow=dead["shadow"])]
(HERE / "rows/rimewall.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))

plain, dmg, dead = rows_of("icespiketrap")
out = [dict(building="icespiketrap", level=1, top=place(HERE / "takeb/trap-armed.game@2x.png", "icespiketrap", plain[0]["top"], "top.c1@2x.webp"), shadow=None),
       dict(building="icespiketrap", level=1, state="destroyed", top=place(HERE / "takeb/trap-fired.game@2x.png", "icespiketrap", dead["top"], "top.c1.destroyed@2x.webp"), shadow=dead["shadow"])]
(HERE / "rows/icespiketrap.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))

for f in list(TOWERS.values()) + ["rimewall", "icespiketrap"]:
    for l in (HERE / "rows" / f"{f}.jsonl").read_text().splitlines():
        r = json.loads(l)
        print(f, r["level"], r.get("state", ""), r["top"], (A / f / r["top"][0]).stat().st_size)
