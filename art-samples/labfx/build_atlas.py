"""Builds the Lab-ability effect sheets (pilot: Fink and Bandito) from the Codex sol sheets.

python3 -I art-samples/labfx/build_atlas.py <worktree>   (the Codex sheets beside it, one folder per job)
Writes server/public/assets/fx/labfx/<take>.<look>.webp: cells of 192 px, 6 across, in the order of
the take's `cells` (web/src/game/attack/labFx/labFxTakes.ts). Light pieces (white on black, alpha from
brightness) are the same on both looks' sheets; solid pieces (keyed off magenta) come from the Modern
or the Classic painting.
"""
import os
import sys

from PIL import Image

sys.path.insert(0, "/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts")
from artlib import cells, clean, key  # noqa: E402

WT = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
CELL = 192
COLS = 6
FIT = 176


def fit(piece, size=FIT):
    box = piece.getbbox()
    if not box:
        return Image.new("RGBA", (CELL, CELL))
    piece = piece.crop(box)
    z = min(size / piece.width, size / piece.height)
    piece = piece.resize((max(1, round(piece.width * z)), max(1, round(piece.height * z))), Image.LANCZOS)
    out = Image.new("RGBA", (CELL, CELL))
    out.alpha_composite(piece, ((CELL - piece.width) // 2, (CELL - piece.height) // 2))
    return out


def lights(job, cols, rows, keep, gamma=1.0):
    """`gamma` under 1 makes the soft strokes denser (a light painting laid on as paint reads solid)."""
    sheet = Image.open(os.path.join(HERE, job, "sheet.png")).convert("RGB")
    out = []
    for i, c in enumerate(cells(sheet, cols, rows)):
        if i >= keep:
            break
        grey = c.convert("L")
        # Black is see-through; the faint haze Codex leaves on the ground is dropped.
        alpha = grey.point(lambda v: 0 if v < 12 else round(255 * (min(255, (v - 12) * 1.08) / 255) ** gamma))
        white = Image.new("RGBA", c.size, (255, 255, 255, 0))
        white.putalpha(alpha)
        out.append(fit(white))
    return out


def solids(job, cols, rows, despill=()):
    """Keyed off magenta joined to the ground, so pink and violet parts survive; `despill` cells (dust,
    dirt: no pink of their own) also lose the magenta cast their soft edges pick up."""
    sheet = key(Image.open(os.path.join(HERE, job, "sheet.png")), connected=True)
    return [fit(clean(c, despill=i in despill)) for i, c in enumerate(cells(sheet, cols, rows))]


def save(tiles, name):
    atlas = Image.new("RGBA", (COLS * CELL, (len(tiles) + COLS - 1) // COLS * CELL))
    for i, tile in enumerate(tiles):
        atlas.alpha_composite(tile, ((i % COLS) * CELL, (i // COLS) * CELL))
    out = os.path.join(WT, "server/public/assets/fx/labfx", name)
    atlas.save(out, "WEBP", quality=90, method=6, exact=True)
    print(out, atlas.size, os.path.getsize(out))


# Take A, Razor & Gore: scythe, tear, wind, sparks (light) + ichor, gore, rake, grit (solid).
a_light = lights("a-light", 2, 2, 4)
save(a_light + solids("a-solid-m", 2, 2, (3,)), "a.modern.webp")
save(a_light + solids("a-solid-c", 2, 2, (3,)), "a.classic.webp")
# Take B, Vicious Kinetic: whip, fang, needles, glint, blade, vortex (all light, one sheet for both looks).
# Tuned (1 Dec): laid on as paint over a dark ink copy, so its strokes are cut denser (gamma 0.6).
b_light = lights("b-light", 3, 2, 6, gamma=0.6)
save(b_light, "b.modern.webp")
save(b_light, "b.classic.webp")
# Take C, Savage Sculpted: pincers, starburst, spike, sabre, dust, rocks (solid) + core, comet, swirl (light).
c_light = lights("c-light", 2, 2, 3)
save(solids("c-solid-m", 3, 2, (4, 5)) + c_light, "c.modern.webp")
save(solids("c-solid-c", 3, 2, (4, 5)) + c_light, "c.classic.webp")
