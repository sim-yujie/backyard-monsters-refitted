"""bldg_swap.py apply|revert : the LOCAL in-game check only, never committed.

apply: copies the cut takes into server/public/assets/buildings/frostbldg/ and appends to
web/src/game/yard/buildingArtTiers.ts a block that, when localStorage "frostBldg" is
  "a".."d"        : draws the Town Hall (14, every level) as Frost Town Hall take X and every Storage Silo (6)
                    as Frost Silo take X,
  "throne-a".."d" : draws the Town Hall as Frost Throne take X,
in the Modern look (NEW_ART) and in the Classic look (CLASSIC_OWN_ART), on the real buildings' own shadows.
Run AFTER the frost towers' swap (art3d/frost-towers/game/swap.py apply), which this keeps.
revert: removes the block (and the frost towers' swap with it: git checkout of the file) and the copied pictures.
Anchors (1x game px from the building's origin): Town Hall centre x 0, bottom y 102 (real Town Hall 8-10: 101-104);
Silo centre 0, bottom 68 (real silo 67 Modern, 69 Classic); Throne centre 0, bottom 106 (wider base, sits a
little lower on the same spot).
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parents[1]
TS = ROOT / "web/src/game/yard/buildingArtTiers.ts"
OUT = ROOT / "server/public/assets/buildings/frostbldg"
MARK = "// ---- LOCAL FROST BUILDINGS SWAP (never commit) ----"
BOTTOM = {"th": 102, "silo": 68, "throne": 106}
SHADOW = {"th": ["shadow.10.jpg", -85, 24], "throne": ["shadow.10.jpg", -85, 24],
          "silo_m": ["shadow.3d1.jpg", -37, 32], "silo_c": ["shadow.3.jpg", -37, 25]}


def tier(piece, letter, look):
    src = HERE / "cut" / f"{piece}-{letter}-{look}.game@2x.png"
    if not src.exists():
        return None
    name = f"{piece}-{letter}-{look}@2x.png"
    shutil.copy(src, OUT / name)
    w, h = Image.open(src).size
    shadow = SHADOW.get(piece) or SHADOW[f"silo_{look}"]
    return [{"from": 1, "top": [f"../frostbldg/{name}", -round(w / 4), BOTTOM[piece] - round(h / 2)],
             "shadow": shadow, "lift": 0}]


def main():
    if sys.argv[1] == "revert":
        src = TS.read_text()
        if MARK in src:
            TS.write_text(src[:src.index(MARK)])
        shutil.rmtree(OUT, ignore_errors=True)
        print("frost buildings swap removed")
        return
    OUT.mkdir(parents=True, exist_ok=True)
    art = {}
    for letter in "abcd":
        art[letter] = {k: tier(p, letter, l) for k, (p, l) in
                       {"th_m": ("th", "m"), "th_c": ("th", "c"), "silo_m": ("silo", "m"), "silo_c": ("silo", "c")}.items()}
        art[f"throne-{letter}"] = {"th_m": tier("throne", letter, "m"), "th_c": tier("throne", letter, "c")}
    src = TS.read_text()
    if MARK in src:
        src = src[:src.index(MARK)]
    src += f"""{MARK}
{{
  const fb = (() => {{ try {{ return window.localStorage.getItem("frostBldg"); }} catch {{ return null; }} }})();
  const art: Record<string, Record<string, unknown>> = {json.dumps(art)};
  const a = fb ? art[fb] : undefined;
  if (a) {{
    const modern = [NEW_ART, BUILDING_3D_ART] as Record<number, unknown>[];
    const classic = CLASSIC_OWN_ART as Record<number, unknown>;
    if (a.th_m) (NEW_ART as Record<number, unknown>)[14] = a.th_m;
    if (a.th_c) classic[14] = a.th_c;
    if (a.silo_m) for (const t of modern) t[6] = a.silo_m;
    if (a.silo_c) classic[6] = a.silo_c;
  }}
}}
"""
    TS.write_text(src)
    print("frost buildings swap applied:", {k: [x for x, v in d.items() if v] for k, d in art.items()})


if __name__ == "__main__":
    main()
