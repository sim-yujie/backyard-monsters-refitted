"""blocks.py (round 4): Ladder 3 "Deepstone -> Sunforge" polished. sol's three takes (ta, tb, tc) and their level 4-5
pictures at game scale on level 3's footprint (round 2's to_game). TAKES = folder -> name; WIRED = dev switch id ->
folder, filled in after sol's ranking (rank/sol-ranking.md): the top two as l3a / l3b."""
import importlib.util
from pathlib import Path
from PIL import Image
HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("blocks_r3", HERE.parent / "blocks-r3" / "blocks.py")
_r3 = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_r3)
to_game, IW, ROOT, LOW, r3_levels = _r3.to_game, _r3.IW, _r3.ROOT, _r3.LOW, _r3.levels

TAKES = {
    "ta": "Runed Deepstone -> Forge Crucible",
    "tb": "Banded Deepstone -> Red Sunforge",
    "tc": "Verdigris Deepstone -> Obsidian Sunforge",
    "tb2": "Banded Deepstone -> Red Sunforge (second pass)",
    "tc2": "Verdigris Deepstone -> Obsidian Sunforge (second pass)",
}
# sol ranked C first, B second (rank/sol-ranking.md) and listed fixes; tb2 / tc2 are those second passes
WIRED = {"l3a": "tc2", "l3b": "tb2"}


def levels(folder):
    """{4: (img2x, ox, oy), 5: ...}; folder 'l3' = round 3's Ladder 3."""
    if folder == "l3":
        return r3_levels("l3")
    d = HERE / folder / "cut"
    l3 = Image.open(d / "r1c1.png").convert("RGBA")
    return {lv: to_game(Image.open(d / f"r1c{lv - 2}.png").convert("RGBA"), l3) for lv in (4, 5)}

# one line per take for the desk sheet
LINES = {
    "ta": "4 teal wedge, copper ridge + copper runes | 5 dark bronze furnace, glowing vents, lava pool",
    "tb": "4 two-tone teal wedge, riveted brass band | 5 red copper block, molten sun dome",
    "tc": "4 teal wedge, copper-patina veins | 5 black obsidian, brass trim, lava seams, lava pool",
    "tb2": "4 two-tone teal wedge, riveted brass belt | 5 blackened red copper, brass corners, molten sun dome",
    "tc2": "4 teal wedge, broad copper-patina fissures | 5 black obsidian, brass trim, lava seams, brass-ringed lava pool",
}
