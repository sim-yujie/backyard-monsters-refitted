"""Writes xmas/<id>/prompt.txt for the Christmas poster concepts (round 1). Run from the worktree root."""
import os
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xmas")

HEAD = """Generate an image using your image generation tool (one image only, do not make variations or extra files).

You are painting a premium EVENT POSTER for our game Backyard Monsters Revamped (a monster base-building and raiding strategy game). It hangs on the game's Notice Board for the CHRISTMAS event and opens big when tapped. The game's owner is strict: LIKENESS TO THE REFERENCE ART IS THE FIRST PRIORITY, above drama and style. Characters and objects must be the game's own, exactly as drawn in the references.

Attached references:
- finish-posters.png: three of our APPROVED posters (Weekend, Rookie Pass, Krallen). Match their finish, quality, format and framing exactly: one clear hero, cinematic light, a rich believable environment, polished stylised 3D-render key art. Do NOT copy their scenes.
- christmas-ref.png: what Christmas IS in this game. During the event the yard is covered in snow, wrapped PRESENTS grow in the yard (red with a gold ribbon and bow, exactly as drawn; about one in ten is a GOLDEN present, gold paper with a red ribbon) and players tap them so a worker picks them; the prizes are the winter decorations shown: the Christmas Tree (in a wooden barrel tub, gold tinsel, red and gold baubles, gold star), the Snowman (black top hat, red knitted scarf, twig arms, carrot nose), the Lamp Post with Lights (red bow, green garland, coloured bulbs) and the Present Pile. Draw these objects exactly like the reference.
{refs}

THE MODERN LOOK:
1. Premium stylised 3D-render key art, like the splash art of a top mobile strategy game, with the characters rendered like the game's own clean 3D models: smooth sculpted forms, crisp edges, glossy highlights, careful materials (snow, wrapping paper, satin ribbon, wood, fur, slime), rich but not neon colour.
2. Cinematic light: a coloured rim light separating the hero from the background, readable medium shadows, atmospheric depth behind (falling snow, soft haze, glow of lights).
3. No humans, no Santa, no elves, no reindeer, no invented creatures. Not photoreal, not grainy, not a sticker or clip-art look, no thick cartoon outlines.

FORMAT AND COMPOSITION (strict):
- Portrait 3:4 (for example 1152x1536). If your tool can only make 2:3 (1024x1536), keep the top 6% and bottom 6% as simple continuing background so it can be cropped to 3:4.
- The TOP 15% is calm background only (sky, falling snow, distant haze): nothing reaches into it; the game prints the title there.
- The hero's FACE and the key subject sit between 18% and 40% of the height, centred left-to-right. NOTHING important below 45% of the height: on the game's board a glass text panel covers the lower part, so the face and the key action must read in the upper part, even at small size.
- On a phone the poster is cropped to the CENTRAL 45% of the width: the hero's face and the key subject must sit inside that central column.
- The bottom 40% is calmer (snowy ground, foreground presents), a little darker.
- Full-bleed painting: no border, no frame, no vignette box.
- ABSOLUTELY NO text, letters, numbers, gift tags with writing, logos, signatures or watermarks anywhere.

THE CONCEPT FOR THIS POSTER:
{concept}

Before saving, compare your result with the references side by side: if a character's body plan, eyes, colours or limb count differ from the reference, if a present or decoration does not look like the game's, if any text crept in, or if the face sits below 40% of the height, regenerate once with the fix.
Save the final PNG as {name}.png in the current working directory.
"""

WORKER = """- worker-yard-ref.png: the game's WORKER exactly as players see him in their yard (a tiny sprite, enlarged). WHO HE IS: a small ROUND ball-shaped monster, glossy cobalt blue, only a little taller than wide, with a soft ridge of small rounded blue nubs down his back; two BIG round white googly EYES with black pupils close together on the upper front, just under the brim of a shiny bright YELLOW construction HARD HAT. NO arms, NO hands, NO legs, NO teeth, NO tail. He bounces and rolls. He is small: about knee-height to the other monsters. Several identical workers may appear."""
MONSTERS = """- monsters-ref.png: the game's REAL monsters, each named. Any monster in the scene must be one of these, exactly as drawn (shape, colours, eyes, teeth, limb count)."""
YARD = """- yard-buildings-ref.png: the REAL buildings of a player's yard (wooden, bolted, junk-built, chunky). Any building in the scene must look like these (here with snow on their roofs), not like medieval castles or cottages."""

CONCEPTS = [
    ("xa", "Present hunt", [WORKER, YARD],
     "THE PRESENT HUNT, a snowy Christmas evening in a player's yard. In front, centre, ONE worker (exactly as described) bounces high toward the viewer with a wrapped red present with a gold bow (exactly the game's Present) balanced on top of his yellow hard hat, his googly eyes wide with glee; his eyes sit at about 30% of the poster height. Behind and below him the yard lies under fresh snow, dotted with more of the game's red presents and one GOLDEN present glowing softly in the snow; two or three more identical little round blue workers roll toward them through the snow. The game's Christmas Tree (in its wooden barrel tub) glows on one side, the Snowman stands on the other, a Lamp Post with Lights casts a warm pool of light. Snow lies thick on the roofs of the wooden yard buildings in the background, their windows lit warm orange; gentle snowfall; deep blue twilight sky, calm at the top. Warm lamplight on the worker, cool blue snow-light rim. Mood: cosy, joyful, a treasure hunt in the snow."),
    ("xb", "The golden present", [MONSTERS, WORKER, YARD],
     "THE GOLDEN PRESENT. Bandito (the green brute from monsters-ref, exactly as drawn: hunched green body, cream belly, yellow eyes, sharp teeth, clawed hands, spiked tail) crouches in the snow in the centre and tears open one big GOLDEN present (gold paper, red ribbon, exactly the game's Golden present) held up in front of his chest; a burst of warm golden light and glittering sparkles pours out of the box and lights his face from below, his eyes wide and mouth open in a delighted toothy grin. His face sits at about 28% of the poster height, the glowing box at about 38%. Around him, smaller, Pokey (the pink spiky ball) and Octo-ooze peer in with gleaming eyes, lit gold, and one little blue worker in a yellow hard hat bounces beside them. Behind them a snowy yard at night: the game's Christmas Tree glowing, more red presents in the snow, wooden yard buildings with snowy roofs and warm windows, soft snowfall in a deep blue night sky (calm at the top). Mood: wonder and greed, the jackpot present."),
    ("xc", "Trimming the tree", [MONSTERS, WORKER, YARD],
     "TRIMMING THE TREE on Christmas Eve. In the centre stands the game's Christmas Tree (wooden barrel tub, gold tinsel, red and gold baubles), big in the frame and glowing. Octo-ooze (the teal tentacled blob from monsters-ref, exactly as drawn: teal-blue body with dark spots, two eyes on tall stalks, curling grey-pink tentacles) stretches up beside it, one tentacle reaching high to set the golden star on the very top, other tentacles hanging red and gold baubles and a strand of gold tinsel; its two stalk eyes, gazing up at the star with delight, sit at about 25% of the poster height. At the foot of the tree, a little Present Pile of the game's presents, the Snowman (top hat, red scarf, twig arms) beside it, and two little round blue workers in yellow hard hats bouncing in with presents on their hats. Background: a snowy player's yard at night, wooden yard buildings with snow-covered roofs and warm glowing windows, the Lamp Post with Lights, gentle snowfall, a deep blue starry sky (calm at the top). Warm tree-light glow on Octo-ooze, cool moonlight rim. Mood: warm, festive, magical."),
]

REFS = {WORKER: "worker-yard-ref.png", MONSTERS: "monsters-ref.png", YARD: "yard-buildings-ref.png"}

for cid, title, refs, concept in CONCEPTS:
    d = os.path.join(HERE, cid)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "prompt.txt"), "w") as f:
        f.write(HEAD.format(refs="\n".join(refs), concept=concept, name=f"christmas-{cid}"))
    with open(os.path.join(d, "title.txt"), "w") as f:
        f.write(title + "\n")
    with open(os.path.join(d, "refs.txt"), "w") as f:
        f.write(" ".join(["finish-posters.png", "christmas-ref.png"] + [REFS[r] for r in refs]) + "\n")
    print(d)
