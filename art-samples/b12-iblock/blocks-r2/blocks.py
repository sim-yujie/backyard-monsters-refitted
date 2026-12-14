"""blocks.py: shared helpers for blocks-r2. Brings a cut sol block to game scale on level 3's footprint."""
from pathlib import Path
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
IW = ROOT / "server/public/assets/buildings/iwalls"
L3_2X = Image.open(IW / "top.3d3@2x.webp").convert("RGBA")
L3_OFF = (-20, -24)  # 1x offset of top.3d3@2x.webp (buildingArtTiers.ts, 17)

# round-1 concepts (rank_sheet.py): letter -> (name, cut folder, row)
CONCEPTS = {
    "B": ("Iron Bastion", "c1", 1),
    "C": ("Furnace Grille", "c1", 2),
    "D": ("Ember Obsidian", "c1", 3),
    "E": ("Horned Crest", "c2", 1),
    "F": ("Chain-Bound", "c2", 2),
    "G": ("Hall Forge", "c2", 3),
}

# the four options sol picked, painted for production (sol's rank order): letter -> (name, folder); A = today's look
OPTIONS = {
    "B": ("Furnace Grille", "p-furnace"),
    "C": ("Iron Bastion", "p-bastion"),
    "D": ("Hall Forge", "p-hallforge"),
    "E": ("Ember Obsidian", "p-obsidian"),
}


def bottom_x(im):
    """x of the block's bottom corner: the middle of the visible pixels in its lowest 4% of rows."""
    a = np.asarray(im)[..., 3]
    ys = np.nonzero(a.max(axis=1) > 128)[0]
    y1 = ys[-1]
    band = a[max(0, y1 - max(2, im.height // 25)): y1 + 1]
    xs = np.nonzero(band.max(axis=0) > 128)[0]
    return (xs[0] + xs[-1]) / 2, y1


def footprint_w(im):
    """width of the body at the height of its widest row in the lower half (the cube's side corners)."""
    a = np.asarray(im)[..., 3] > 128
    h = a.shape[0]
    best = 0
    for y in range(h // 2, h):
        xs = np.nonzero(a[y])[0]
        if len(xs): best = max(best, xs[-1] - xs[0])
    return best


L3_FOOT = footprint_w(L3_2X)
L3_BX, L3_BY = bottom_x(L3_2X)


def to_game(cut, l3cut):
    """cut: a sol block (full size); l3cut: sol's copy of level 3 from the same row. Returns (2x image, 1x x, 1x y)."""
    s = L3_FOOT / footprint_w(l3cut)
    im = cut.convert("RGBa").resize((round(cut.width * s), round(cut.height * s)), Image.LANCZOS).convert("RGBA")
    bx, by = bottom_x(im)
    # place so bottom corner sits on level 3's bottom corner (2x px relative to level 3's top-left)
    x2 = round(L3_BX - bx); y2 = round(L3_BY - by)
    # even sizes and even offsets for @2x art: pad
    px, py = x2 % 2, y2 % 2
    W = im.width + px; H = im.height + py
    W += W % 2; H += H % 2
    pad = Image.new("RGBA", (W, H)); pad.alpha_composite(im, (px, py))
    ox = L3_OFF[0] + (x2 - px) // 2; oy = L3_OFF[1] + (y2 - py) // 2
    return pad, ox, oy


def option_levels(letter, concepts=False):
    """{4: (img2x, ox, oy), 5: ...} for an option (or, with concepts, a round-1 concept)."""
    if letter == "A":
        return {4: (Image.open(IW / "top.3d4@2x.webp").convert("RGBA"), -21, -28),
                5: (Image.open(IW / "top.3d5@2x.webp").convert("RGBA"), -22, -28)}
    if concepts:
        _, folder, r = CONCEPTS[letter]
    else:
        (_, folder), r = OPTIONS[letter], 1
    d = HERE / folder / "cut"
    l3 = Image.open(d / f"r{r}c1.png").convert("RGBA")
    return {lv: to_game(Image.open(d / f"r{r}c{lv - 2}.png").convert("RGBA"), l3) for lv in (4, 5)}
