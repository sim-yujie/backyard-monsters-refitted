"""dmg_prompts.py : jobs/<job>/prompt.txt for the Codex calls that paint the damaged and destroyed looks of the
five static Frostmaw defences in the Classic take B ("Refreshed Flash", owner's pick, desk frost-classic-r1, 9 Dec).
Codex (sol) paints; this only writes the prompts. A rough pass: one call per sheet, no polish rounds.

    python3 tools/dmg_prompts.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import r1_prompts as P  # noqa: E402  (round 1's style text: take B, camera, the designs)

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

REFS = """We make art for Backyard Monsters Revamped, an isometric base-building game remade from the 2009 Flash game Backyard Monsters. The game has a Modern look and a CLASSIC look (the original Flash look) that players can switch between.

The attached images:
- flash-towers-4x.png: the REAL defence towers of the 2009 Flash game, enlarged 4x. The Classic look's camera and rendering.
- classic-frost-approved.png: frost-tribe trophies in the Classic look the owner approved (style family).
{lines}
"""

JOB = """Job: paint the DAMAGED and DESTROYED looks of these defences in the CLASSIC look. In each reference sheet, pictures 1-3 are the owner-APPROVED Classic pictures of the intact defence (tiers 1-3): copy their rendering EXACTLY (same materials, colours, brightness, grain, light and camera; they are the target look). Pictures 4-7 are the approved Modern 3D damaged looks (4 = tier 1 damaged, 5 = tier 2 damaged, 6 = tier 3 damaged) and the destroyed wreck (7, shared by all tiers): copy their DAMAGE exactly (which part is snapped off, what lies on the ground where, the scorch, the debris, the wreck pile's shape and size) and their facing, but render it in the Classic look of pictures 1-3, NOT the Modern look.
Damaged = the same tower, battered: snapped crystal tip lying beside it, cracked and scorched stone and wood, loose rope, a few small debris bits on the ground right next to it. Destroyed = a low wrecked pile of the tower's own broken parts (shattered crystal chunks, broken stakes, iron plates, bone), as in picture 7. No fire, no smoke, no glow."""

TAIL = """
Canvas 1536x1024 split into 4 columns x 2 rows of equal 384x512 cells.
- Row 1: {r1}
- Row 2: {r2}
One object centred in each cell, the objects of a row standing on the SAME bottom line (about 40 px above the cell bottom), each drawn at the same scale as the approved pictures (relative sizes as the reference pictures 4-7 show them), the tallest about 75% of the cell height, generous margins, nothing touching a cell edge.
No ground, no snow drift, no grass round the foot (only the small debris bits that belong to the damage), no cast shadow (the game adds its own). No text, no numbers, no letters.
The whole sheet on a flat solid {bg} background, no grid lines, no labels, no frame, no drop shadows.{bgnote}
Save the final PNG as {sheet}.png in the current working directory.
"""

MAG = ("magenta (#FF00FF)", "")
GREEN = ("bright green (#00FF00)", " Keep ZERO green anywhere on the objects (wood, fur, bone, iron, ice and the violet crystal contain no green).")


def write(job, text):
    d = os.path.join(HERE, "jobs", job)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "prompt.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    print("wrote", job)


def style():
    return P.STYLES2["b"][1] + "\n\n" + P.CAMERA


row = "the {n}: tier 1 damaged (copy picture 4 of dmg-{k}.png), tier 2 damaged (picture 5), tier 3 damaged (picture 6), destroyed wreck (picture 7)"

# d1: Frost Spire + Aurora Beacon
lines = ("- dmg-spire.png: the FROST SPIRE. Pictures 1-3 the approved Classic look (tiers 1-3); 4-6 the Modern damaged tiers 1-3; 7 the Modern destroyed wreck.\n"
         "- dmg-beacon.png: the AURORA BEACON, laid out the same way.")
write("d1-spire-beacon", P.FIRST + "\n" + REFS.format(lines=lines) + "\n" + style() + "\n\n" + JOB + "\n\n"
      + P.DESC["beacon"].split("Heights")[0] + P.TRAPS["beacon"] + "\n\n"
      + P.ITEMS["spire"][2].split("Heights")[0]
      + TAIL.format(r1=row.format(n="FROST SPIRE", k="spire"), r2=row.format(n="AURORA BEACON", k="beacon"), bg=MAG[0], bgnote=MAG[1], sheet="d1-spire-beacon"))

# d2: Hush Totem + Rime Wall (on green: the violet crystal survives the key)
lines = ("- dmg-hush.png: the HUSH TOTEM. Pictures 1-3 the approved Classic look (tiers 1-3); 4-6 the Modern damaged tiers 1-3; 7 the Modern destroyed wreck.\n"
         "- dmg-wall.png: the RIME WALL block. Picture 1 the approved Classic block; picture 2 the Modern damaged block; picture 3 the Modern destroyed block.")
r2 = ("the RIME WALL block damaged (copy dmg-wall.png picture 2: the same ice cube, cracked, a chipped corner, in the Classic look of picture 1) in column 1; "
      "the RIME WALL destroyed (copy dmg-wall.png picture 3: a low stump and its broken ice blocks round it) in column 2; columns 3 and 4 stay EMPTY flat background. "
      "The wall pieces are small: one tile, the same size as each other, about a third of the Hush Totem's height.")
write("d2-hush-wall", P.FIRST + "\n" + REFS.format(lines=lines) + "\n" + style() + "\n\n" + JOB + "\n\n"
      + P.DESC["hush"].split("Heights")[0].replace("each with a glowing violet frost rune", "each with a matte pale-lavender carved frost rune, zero glow") + P.TRAPS["hush"] + "\n\n"
      + P.DESC["wall"] + "\n"
      + TAIL.format(r1=row.format(n="HUSH TOTEM", k="hush"), r2=r2, bg=GREEN[0], bgnote=GREEN[1], sheet="d2-hush-wall"))
