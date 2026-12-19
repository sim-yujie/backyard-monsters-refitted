"""blocks.py (round 3): the ladders, and level 4-5 pictures at game scale on level 3's footprint (round 2's to_game)."""
import sys
from pathlib import Path
from PIL import Image
HERE = Path(__file__).resolve().parent
import importlib.util  # noqa: E402
_spec = importlib.util.spec_from_file_location("blocks_r2", HERE.parent / "blocks-r2" / "blocks.py")
_r2 = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_r2)
to_game, IW, ROOT = _r2.to_game, _r2.IW, _r2.ROOT

# concept ladders (rank_sheet.py): id -> (name, cut folder, row); level 3 is always today's steel cube
CONCEPTS = {
    "1": ("Brass -> Obsidian", "c1", 1),
    "2": ("Bone -> Magma", "c1", 2),
    "3": ("Teal stone -> Red-hot iron", "c1", 3),
    "4": ("Copper -> Ivory", "c2", 1),
    "5": ("Cinder -> Crucible", "c2", 2),
    "6": ("Deepstone -> Sunforge", "c2", 3),
}
# production ladders (make_game.py): dev switch id -> (name, folder); filled in after sol's ranking
LADDERS = {
    "l1": ("Bone -> Magma", "p-bonemagma"),
    "l2": ("Teal stone -> Red-hot iron", "p-tealiron"),
    "l3": ("Deepstone -> Sunforge", "p-sunforge"),
}

LOW = [(Image.open(IW / f"top.3d{n}@2x.webp").convert("RGBA"), *o) for n, o in ((1, (-24, -6)), (2, (-21, -10)), (3, (-20, -24)))]


def levels(key, concepts=False):
    """{4: (img2x, ox, oy), 5: ...}."""
    _, folder, r = CONCEPTS[key] if concepts else (*LADDERS[key], 1)
    d = HERE / folder / "cut"
    l3 = Image.open(d / f"r{r}c1.png").convert("RGBA")
    return {lv: to_game(Image.open(d / f"r{r}c{lv - 2}.png").convert("RGBA"), l3) for lv in (4, 5)}
