"""uh12_prep.py <level> [body|d|x] : the Codex jobs for the Under Hall's beta 12 levels 7-10 (owner 12 Dec 2026: "Start
now"), the same method as levels 4-6 (uh_final_prep.py, uh_final_ruin_prep.py): each level an EDIT of the level below
(level 6 = the game's approved body.c6), the additions from the direction sol ranked first (uh12_levels.py), its design
sketch the concept column for that level. Unlike 4-6, a level may grow taller and a little wider (the owner: each level
clearly bigger and meaner, level 10 the equal of Town Hall 10), so the level below is laid at its place in the frame
(as the ruin jobs always did), not centred on its box.
  body : jobs/L<level>/   base.png (the level below, 3x on green), design.png, prompt.txt
  d, x : jobs/L<level>d|x/ base.png (this level whole), manner.png (level 6 whole | damaged | destroyed), prompt.txt
Then: bash $S/run_codex.sh <job> <job>/base.png <job>/design.png|manner.png    (Codex sol: run_sol.sh)
"""
import sys

from PIL import Image

import uh12_levels as L
from b8lib import B, HERE, resize_pm
from uh_final_lib import FH, FW, frame_of

FINAL = HERE / "underhall-levels" / "final"
WORK = FINAL / "work"
CW, CH = 1024, 1536
L3X, L3Y = 58, 292
UPB, CX, CY = L.UPB, L.CX, L.CY            # the whole frame at 2x (uh12_levels.py)


def body_frame(level):
    p = WORK / f"body{level}@2x.png"
    if level == 6 and not p.exists():                         # the shipped level 6 body, back in its frame
        WORK.mkdir(parents=True, exist_ok=True)
        frame_of(Image.open(B / "itownhall" / "body.c6@2x.webp"), -51, -55).save(p)
    return Image.open(p).convert("RGBA")


LIFT = (108, 218, 352, 40)     # level 9: the funnel (frame x 108-218, above y 352) is lifted 40 frame px for the chamber


def lifted(level):
    """Level 8's body with its funnel and horns lifted (LIFT), the gap left empty for Codex to fill with the chamber."""
    import numpy as np
    p = WORK / f"body{level}lift@2x.png"
    a = np.asarray(body_frame(level)).copy()
    x0, x1, ycut, dy = LIFT
    part = a[:ycut, x0:x1].copy()
    r, g, b = part[..., 0].astype(int), part[..., 1].astype(int), part[..., 2].astype(int)
    pale = (r > 170) & (g > 140) & (abs(r - b) < 120) & (g - b < 60)          # the thin bone horn behind: it stays
    yy, xx = np.mgrid[0:ycut, x0:x1]
    keep = pale & (xx < 152) & (yy < 340) & False            # (tried: keeping it left stray bits; it rides up too)
    part[keep, 3] = 0
    a[:ycut, x0:x1][~keep] = 0
    up = np.zeros_like(a)
    up[:ycut - dy, x0:x1] = part[dy:]
    out = Image.fromarray(a)
    out.alpha_composite(Image.fromarray(up))
    out.save(p)
    return out


def on_green(frame):
    big = resize_pm(frame, (FW * UPB, FH * UPB))
    base = Image.new("RGBA", (CW, CH), (0, 255, 0, 255))
    base.alpha_composite(big, (CX - L3X * UPB, CY - L3Y * UPB))
    return base.convert("RGB")


HEAD = "Generate an image using your image generation tool (one image only, do not make variations or extra files). Do not write code.\n\n"
BG = """Background everywhere: flat pure green #00FF00, also between the feet, horns, chains and spikes. No ground, no lava pool, no shadow on the ground, no grid lines, no text, no labels. The building contains no bright pure green.
Save the final PNG as sheet.png in the current working directory.
"""


def body_job(level):
    job = FINAL / "jobs" / f"L{level}"
    job.mkdir(parents=True, exist_ok=True)
    on_green(lifted(8) if level == 9 else body_frame(level - 1)).save(job / "base.png")
    L.design(level).save(job / "design.png")
    (job / "prompt.txt").write_text(HEAD + f"""The attached images:
- base.png (1024x1536): the UNDER HALL, the town hall of the Inferno (the monsters' underground lava world in the isometric game Backyard Monsters Revamped) at level {level - 1}, exactly as it is in the game, enlarged, on green. This picture is APPROVED.
- design.png: the rough approved concept sketch for level {level}: it shows WHICH parts are added at level {level}, roughly where and how big. Its painting is loose: take the list of additions and their rough size from it, never its finish, colours or proportions of the existing parts.

Job: this is an EDIT of base.png. Reproduce base.png and add the level {level} upgrades to it.

{L.ADD[level]}

RULES (most important):
- Everything that is in base.png stays EXACTLY as it is unless the list above changes it: the same size, at the same place in the canvas (the stone base stands on the same pixels, the same ground line, not moved, not re-proportioned, not mirrored), the same colours, the same brightness, the same contrast, the same soft clean edges without any dark outline. Laid over each other, every part of base.png that the list does not change must coincide.
- Only the additions listed above are new; they may make the building taller and a little wider, as the list says, but it stays within its square footprint (nothing reaches far past the corners of the stone base). Paint them in the same finish as base.png: crisp, polished, almost rendered hand-painted digital art, smooth shading, glossy highlights, small rivets, soft light from the upper left, ambient occlusion in gaps, clean sharp edges, no thick black outline, no cel shading. Black iron is dark grey-blue steel with soft highlights, not pure black.
- NO neon colours, no purple or cyan glow: glow comes only from lava, fire and hot metal (orange, yellow, red).
- NO FLAME, no fire, no embers and no smoke above the funnel: the top of the funnel is its open mouth, only glowing inside. (The smoke is added later as a separate animation.)
- Do not add anything that is not in the list.

Output: ONE image, 1024x1536, the building alone, at the same place and scale as in base.png, complete and fully inside the image.
""" + BG)
    print("ready", job)


HOW = {
    "d": ("DAMAGED (hit in a battle, still standing)",
          "the same building at the same size and place, battered in the same way and to the same degree as the middle "
          "picture of manner.png: the roof torn and dented with a panel ripped open, the funnel bent and dented and its "
          "glow gone dark (no fire), broken bone horns, cracked lava stones with a little lava oozing out, bent iron "
          "straps, chipped stone blocks, dark scorch marks; this level's own additions are damaged too ({parts}). A few "
          "broken-off pieces lie on the ground right next to the base. The stone base stays exactly where it is in base.png."),
    "x": ("DESTROYED (what is left after it was blown up)",
          "a low wreck in the same way and to the same degree as the right picture of manner.png: the stone base and the "
          "lower part of the cracked lava core still there and glowing a little, the roof collapsed and torn down over it, "
          "the funnel knocked over, broken bone horns and teal slabs fallen over, scattered stone blocks, smoke-blackened; "
          "the wreck of this level's own additions lies in it ({parts}). No fire, no smoke. The stone base stays exactly "
          "where it is in base.png (same place, same size, same ground line); the wreck is about as wide as the building "
          "was and at most half as tall as it was."),
}


def ruin_job(level, kind):
    job = FINAL / "jobs" / f"L{level}{kind}"
    job.mkdir(parents=True, exist_ok=True)
    on_green(body_frame(level)).save(job / "base.png")
    pics = [Image.open(B / "itownhall" / f"top.c6{s}@2x.webp").convert("RGBA") for s in ("", ".damaged", ".destroyed")]
    m = Image.new("RGBA", (sum(p.width for p in pics) * 2 + 160, max(p.height for p in pics) * 2 + 80), (0, 255, 0, 255))
    x = 40
    for p in pics:
        p2 = resize_pm(p, (p.width * 2, p.height * 2))
        m.alpha_composite(p2, (x, m.height - 40 - p2.height))
        x += p2.width + 40
    m.convert("RGB").save(job / "manner.png")
    name, how = HOW[kind]
    (job / "prompt.txt").write_text(HEAD + f"""The attached images:
- base.png (1024x1536): the UNDER HALL (the town hall of the Inferno, the monsters' underground lava world in the isometric game Backyard Monsters Revamped) at level {level}, whole, as it is in the game, enlarged, on green.
- manner.png: the approved level 6 Under Hall: whole (left), DAMAGED (middle) and DESTROYED (right). It shows the manner and the degree of breaking, and the finish. Level {level} is the same building with more parts.

Job: paint the {name} look of base.png: {how.format(parts=L.PARTS[level])}

Same camera as base.png (the game's fixed isometric 3/4 view, not mirrored), the same materials, colours, brightness and finish as base.png and manner.png: crisp, polished, almost rendered hand-painted digital art, smooth shading, soft light from the upper left, clean edges, no thick black outline, no cel shading. Not gory. No neon colours.

Output: ONE image, 1024x1536, the building alone at the same place and scale as in base.png, complete and fully inside the image.
""" + BG.replace("between the feet, horns, chains and spikes", "between the parts").replace(" no lava pool,", " no lava pool, no smoke, no flame,"))
    print("ready", job)


if __name__ == "__main__":
    lv, what = int(sys.argv[1]), (sys.argv[2] if len(sys.argv) > 2 else "body")
    body_job(lv) if what == "body" else ruin_job(lv, what)
