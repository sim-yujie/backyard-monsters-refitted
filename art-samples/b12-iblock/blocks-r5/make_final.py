"""make_final.py (round 5): the owner's pick, take A (dev switch l3a, round 4's tc2: Block 4 "Verdigris Deepstone",
Block 5 "Obsidian Sunforge"), as the game's real Inferno Block 4-5 art in both looks, with damaged and destroyed
looks painted by Codex sol in the same layout as tc2's sheet (d1 = damaged, d2 = destroyed; cell 1 of each is level
3 unchanged, the size anchor, as tc2's).

Modern: `iwalls/top.p<lv>[.damaged|.destroyed]@2x.webp` on level 3's footprint (round 2's to_game).
Classic: the same pictures halved in Flash's finish (round 4's classic()), `iwalls/top.kp<lv>[...].png`.
Prints each picture's 1x offset for the rows in buildingArtTiers.ts (17 in INFERNO_BUILDING_3D_ART and
INFERNO_CLASSIC_OWN_ART). Run from this folder: ~/.cache/bymr-art-venv/bin/python -I make_final.py
"""
import importlib.util
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "blocks-r4"))
import blocks as b  # noqa: E402  (round 4's helpers: to_game, IW)

_spec = importlib.util.spec_from_file_location("r4_classic", HERE / "classic_finish.py")
_cls = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_cls)

STATES = {"": HERE.parent / "blocks-r4" / "tc2" / "cut", ".damaged": HERE / "d1" / "cut", ".destroyed": HERE / "d2" / "cut"}

for state, d in STATES.items():
    if not (d / "r1c1.png").exists():
        print(f"skip{state or ' healthy'}: no {d}")
        continue
    l3 = Image.open(d / "r1c1.png").convert("RGBA")
    for lv in (4, 5):
        im, ox, oy = b.to_game(Image.open(d / f"r1c{lv - 2}.png").convert("RGBA"), l3)
        im.save(b.IW / f"top.p{lv}{state}@2x.webp", lossless=True, method=6)
        _cls.classic(im).save(b.IW / f"top.kp{lv}{state}.png", optimize=True)
        print(f"{lv}{state or ' healthy'}: {im.size} offset {ox}, {oy}")
