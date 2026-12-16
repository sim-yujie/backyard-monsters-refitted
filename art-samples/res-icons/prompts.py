"""Writes the paint prompts for each direction x look (round 1). Run: python3 -I prompts.py <take>"""
import sys
from pathlib import Path

D = Path(__file__).resolve().parent
take = sys.argv[1] if len(sys.argv) > 1 else "a"

COMMON = """These four icons are drawn EVERYWHERE an amount of the resource shows in the game (top HUD bar, attack loot panels, map, popups, costs), next to a number, from as small as 16 px tall up to 64 px tall, on dark and on light/cream backgrounds, and in the HUD each sits on a coloured pill: Twigs on amber #c8741f, Pebbles on slate blue #7f9bb8, Putty on purple #b25ae0, Goo on green #62c22a. So each needs: ONE bold, simple silhouette that reads at 16 px; few big forms, no fine detail, no thin spindly parts; a clear light side and dark side; and a main colour that still stands apart from its own pill colour. No faces, no eyes, no text, no ground, no cast shadow, no sparkles or glow effects, no background shapes, no frame or badge behind the object."""

DIRECTIONS = {
    "d1": ("Direction 1: cleaner, bolder piles", {
        "Twigs": "three thick honey-gold sticks crossed into a wide low X-shaped pile, with round cream cut ends showing growth rings, simple bark texture. Chunky sticks, not thin.",
        "Pebbles": "a compact pile of three big pearl-grey rounded cobbles: two broad stones below and one smaller stone perched on top, in a rounded triangle; cool blue-grey shade sides.",
        "Putty": "a low, chunky, squared-off mound of pale lilac / lavender putty with one broad fold turned over the front, soft satin sheen (clearly lighter than a purple #b25ae0 pill).",
        "Goo": "a smooth puddle of yellow-lime goo with a tall hooked crest rising on the left, tapering long to the right, glossy, with a deep olive-green edge (clearly more yellow than a green #62c22a pill).",
    }),
    "d2": ("Direction 2: one iconic object each", {
        "Twigs": "a tied BUNDLE of three or four thick golden sticks lying diagonally from lower left to upper right, cinched in the middle by one broad dark-brown rope tie, with staggered round cream cut ends.",
        "Pebbles": "a compact stepped heap: one large chunky angular silver-grey stone with two smaller chips at its base, charcoal-blue shadow faces, clear facets.",
        "Putty": "one chunky squished ball of pale lavender putty, a soft rounded lump with a deep thumbprint dent on top and one fold, satin sheen (clearly lighter than a purple #b25ae0 pill).",
        "Goo": "a single plump upright droplet of yellow-lime goo with a slightly bent pointed tip, round belly and a deep olive-green base edge, glossy with one strong reflection (clearly more yellow than a green #62c22a pill).",
    }),
    "d3": ("Direction 3: the monsters' stockroom (each resource in a container)", {
        "Twigs": "two or three pale-gold sticks poking up out of a small dark bark basket, forming a wide fork above the basket's tapered base.",
        "Pebbles": "two big nearly-white grey stones heaped in a shallow charcoal-iron scoop with a short broad handle jutting to the right.",
        "Putty": "a pale lilac slab of putty bulging over the front edge of a square dark plum mould / tray (putty clearly lighter than a purple #b25ae0 pill).",
        "Goo": "a pear-shaped glass flask with a narrow neck and a chunky dark cork stopper, its round belly filled with bright yellow-lime goo, deep olive glass edges (goo clearly more yellow than a green #62c22a pill).",
    }),
}

LOOKS = {
    "modern": ("""The look: MODERN, the refreshed look of the game.
- ref-modern-ui.png: the game's REAL Modern art: the 3D resource buildings (Twig Snapper, Pebble Shiner, Putty Squisher, Goo Factory: their wood, stone, purple putty and green goo materials) and the game's Modern painted UI icons (target, flag, heart, income pile). Match those icons' finish exactly.
- ref-today-piles.png: today's resource icons, for the subject and colours only (we are replacing them).
Rendering rules (follow every one): crisp, bold painted game icon, clean stylised 3D volume with smooth forms; a thin dark hue-tinted outline around the whole silhouette (like the Modern icons in ref-modern-ui.png); light from the upper left with clear lower-right shadow planes and one strong highlight per major form; punchy clean colour but not neon; sharpest gloss on the goo, a broad sheen on the putty, small highlights on wood and stone; light faces and dark edges broad enough to survive at 16 px.""",),
    "classic": ("""The look: CLASSIC, the 2009 Flash game Backyard Monsters.
- ref-classic-ui.png: the REAL Flash popup art of Backyard Monsters (loot sack, gold coin, gatherer with a twig bundle, burger, hourglass, duct tape...) and two Classic UI icons made to match it. Study it: the new icons must look painted by the same artists with the same software.
- ref-today-piles.png: today's resource icons, for the subject and colours only (we are replacing them).
Rendering rules (follow every one): soft airbrushed pre-rendered 3D volume like the Flash popups; light from the upper left; muted, rich body colours (less saturated than a modern mobile game) with rich, deep lower-right shadows; NO thick black cartoon outline: the silhouette is defined by softly shaded, hue-tinted darker edges, with fine dark accents only where forms overlap; goo gets one soft bright reflection, putty a broad satin highlight, wood and stone a subdued sheen; keep light and shadow masses distinct so the icon still reads at 16 px.""",),
}

# Take b: the art director's redo points on take a (director/answer2.log), per direction and look.
REDO = {
    ("d1", "modern"): {
        "Putty": " Give it a clearly DEEPER, darker plum lower edge and underside so its outline holds on a purple pill.",
        "Goo": " Make the hooked crest THICKER and chunkier so it does not go thin at 16 px; the goo is a vivid slime green (like the Goo Factory's goo) with a deep dark-green lower rim.",
    },
    ("d1", "classic"): {
        "Twigs": " Deepen the shadow where the two logs overlap so the X reads.",
        "Putty": " Paint a firm deep plum crease under the fold and a darker plum underside.",
        "Goo": " NOT mustard or olive-yellow: a vivid slime green (like the Goo Factory's goo) with one sharp highlight and a dark green base.",
    },
    ("d2", "modern"): {
        "Goo": " The goo is a vivid slime green (like the Goo Factory's goo), not yellow; give it a deep, dark-green lower rim so it holds on a green pill.",
    },
    ("d2", "classic"): {
        "Putty": " Give it a deeper plum crease along the fold and one broken, crisp highlight, so it reads as a shape and not only as colour.",
        "Goo": " A vivid slime green (like the Goo Factory's goo), not yellow, with a sharper highlight and a darker green base.",
    },
    ("d3", "modern"): {
        "Pebbles": " The scoop's handle is SHORT and THICK; the stones sit high, heaped above the scoop's rim.",
        "Putty": " The tray's lip is darker than the putty so the two never merge.",
        "Goo": " The flask's base glass is darker so it holds on a green pill.",
    },
    ("d3", "classic"): {
        "Pebbles": " The scoop's handle is SHORT and THICK; the stones sit high, heaped above the scoop's rim; one sharp highlight on the iron.",
        "Putty": " The tray's lip is darker than the putty so the two never merge.",
        "Goo": " The flask's base glass is darker, with one sharp highlight on the glass.",
    },
}

for d, (dname, subjects0) in DIRECTIONS.items():
    for look, (lookrules,) in LOOKS.items():
        subjects = dict(subjects0)
        if take == "b":
            for name, extra in REDO.get((d, look), {}).items():
                subjects[name] = subjects[name] + extra
            if d in ("d1", "d2", "d3"):
                subjects["Goo"] = subjects["Goo"].replace("yellow-lime", "slime-green").replace(" (clearly more yellow than a green #62c22a pill)", "").replace("bright yellow-lime goo", "bright slime-green goo").replace(" (goo clearly more yellow than a green #62c22a pill)", "")
        job = D / f"{d}-{look}-{take}"
        job.mkdir(exist_ok=True)
        cells = "\n".join(
            f"- {pos}: {name.upper()}: {subjects[name]}"
            for pos, name in zip(("Row 1, column 1", "Row 1, column 2", "Row 2, column 1", "Row 2, column 2"),
                                 ("Twigs", "Pebbles", "Putty", "Goo")))
        text = f"""Generate an image using your image generation tool (one image only, do not make variations or extra files).

Job: a matching set of FOUR resource icons for the browser game Backyard Monsters Revamped (a remake of the 2009 Flash game Backyard Monsters): Twigs, Pebbles, Putty and Goo. {dname}.

{lookrules}

{COMMON}

All four share one camera: front three-quarter view from about 25 degrees above, the same scale, the same light, so they look like one set. Each object is WIDE rather than tall, filling a 3:2 box.

Canvas 1536x1024 split into 2 columns x 2 rows of equal cells (768x512 each). One icon centred in each cell, about 75% of the cell width and at most 70% of the cell height, generous margins, nothing touching a cell edge:
{cells}

The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no drop shadows.
Save the final PNG as sheet.png in the current working directory.
"""
        (job / "prompt.txt").write_text(text)
        print(job)
