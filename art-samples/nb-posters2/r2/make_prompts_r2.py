"""Round-2 prompts (Modern): krallen/r2a, krallen/r2b, weekend/r2a, weekend/r2b, madness/r2 under r2/.
Round 1's make_prompts.py is NOT touched. Each job folder gets prompt.txt + title.txt."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))

HEAD = "Generate an image using your image generation tool (one image only, do not make variations or extra files).\n\nYou are painting a premium EVENT POSTER for our game Backyard Monsters Revamped (a monster base-building and raiding strategy game). It hangs on the game's Notice Board and opens big when tapped. The game's owner rejected the last round because the characters did NOT look like the game's real characters, so LIKENESS TO THE REFERENCE IS THE FIRST PRIORITY, above drama and style.\n\nAttached references:\n"

FINISH = "- finish-posters-modern.png: our two APPROVED posters (Frostmaw, left; Brukkarg, right). Match their finish, quality and framing: one big hero, dramatic cinematic light, a rich environment, polished key-art finish. Do NOT copy their characters, colours or scenes."
YARD = "- yard-buildings-ref.png: the REAL buildings of a player's yard (wooden, bolted, junk-built, chunky). Any building in the scene must look like these, not like medieval castles."

LOOK = """THE MODERN LOOK:
1. Premium stylised 3D-render key art, like the splash art of a top mobile strategy game, with the characters rendered like the game's own clean 3D models: smooth sculpted forms, crisp edges, glossy highlights, careful materials, rich but not neon colour.
2. Cinematic light: warm key light from the upper left, a coloured rim light separating the hero from the background, readable medium shadows, atmospheric depth behind.
3. No humans, no invented creatures, not photoreal, not grainy, not a sticker or clip-art look, no thick cartoon outlines."""

FORMAT = """FORMAT AND COMPOSITION (strict):
- Portrait 3:4 (for example 1152x1536). If your tool can only make 2:3 (1024x1536), keep the top 6% and bottom 6% as simple continuing background so it can be cropped to 3:4.
- The TOP 18% is calm background only (sky, haze, distant scenery): nothing reaches into it; the game prints the title there.
- The hero's FACE and the key action sit between 25% and 50% of the height, centred left-to-right.
- On a phone the poster is cropped to the CENTRAL 45% of the width: the hero's face and body (and for Krallen her claws) must sit inside that central column.
- The bottom 25% is calmer and a little darker (ground, foreground): a glass text panel covers it.
- Full-bleed painting: no border, no frame, no vignette box.
- ABSOLUTELY NO text, letters, numbers, logos, signatures or watermarks anywhere."""

KRALLEN_REF = "- krallen-3d-ref.png (THE MOST IMPORTANT REFERENCE): KRALLEN, the hero, as the game's in-game 3D model from many angles, with close-ups of her face. Paint HER, exactly this model."
KRALLEN_DESC = """WHO KRALLEN IS (describe-by-shape; copy the 3D model, not any other animal):
- She is a sculpted, toy-like 3D creature with a SMOOTH, glossy, hairless-looking surface like a vinyl figure: NO fur texture, NO fluffy hair, NO whiskers, and absolutely NO MANE or ruff or crest of hair around the head or neck. Her head outline is smooth and compact.
- Colour: warm golden-yellow body with irregular DARK-BROWN blotch spots (solid uneven patches, not ringed rosettes) all over; pale cream on the muzzle, jaw, throat and belly.
- Her back, the top of her neck and the back of her head are covered in many KNOBBLY, ROUNDED DARK-BROWN BUMPS (like warts or rounded studs, a few slightly pointed), packed densely along the spine. They are hard bumps, never hair.
- Head: short, wide, wedge-shaped head close to the body; small round black ears set wide; small amber eyes under a heavy brow; a short cream muzzle; a wide snarling mouth with black lips, a dark-red inside and white fangs. A snarling monster face, NOT a lion's or a leopard's face.
- Body plan: a lean, low body on FOUR slim golden legs with big pale-cream claws, PLUS a SECOND PAIR of long, thin, jointed golden ARMS growing from the tops of her shoulders and reaching FORWARD and out, each ending in a hand of long pale-cream hooked claws. Exactly 4 legs + 2 shoulder arms, one head, one tail.
- Tail: long, thin, smooth, with a little curled hook at the tip.
- Not a lion, not a leopard, not a tiger, not a big cat with fur: she is THIS game monster."""

WORKER_REF = "- worker-yard-ref.png (THE MOST IMPORTANT REFERENCE): the game's WORKER exactly as players see him in their yard (a tiny sprite, enlarged)."
WORKER_DESC = """WHO THE WORKER IS (copy the reference, not the old portrait art):
- A small ROUND ball-shaped monster, a bright glossy cobalt-blue ball like a beach-ball-sized blob of smooth rubber, only a little taller than wide, with a soft ridge of small rounded blue nubs running down the middle of his back.
- Two BIG round white googly EYES with black pupils, set close together on the upper front of the ball, bulging out a little just under the brim of his hat. No visible mouth (or at most a tiny friendly one); his expression is all in the eyes.
- A shiny bright YELLOW construction HARD HAT on top, slightly tilted.
- NO arms, NO hands, NO legs, NO teeth, NO tail, NO spikes or horns: he is just a round blue ball with eyes and a hard hat, and he gets around by bouncing and rolling.
- He is SMALL: about knee-height to the other monsters. Several identical workers may appear; they all look exactly like this."""
MONSTERS_REF = "- monsters-ref.png: the game's REAL monsters, each named. Any other monster in the scene must be one of these, exactly as drawn (shape, colours, eyes, teeth, limb count)."

KORATH_REF = "- korath-3d-ref.png (THE MOST IMPORTANT REFERENCE): KORATH, the hero, as the game's NEW in-game 3D model from many angles, with a close-up of his face. Paint HIM, exactly this model.\n- korath-poster-ref.png: top, TODAY'S Monster Madness poster (Korath breathing fire at a junk-built machine-tower, sparks, debris and lightning in a smoky sky): repaint THIS idea and composition. Bottom, the game's own FIRE BREATH effect for Korath: the breath in the poster must look like this."
KORATH_DESC = """WHO KORATH IS (copy the 3D model):
- A huge, hunched, gorilla-like lava golem that walks on his knuckles: massive arms and shoulders, a small head set low and forward between the shoulders, short thick legs, round heavy fists and feet.
- His whole body is made of rounded, lumpy DARK-BROWN / near-black volcanic rock plates, with bright glowing ORANGE-YELLOW LAVA showing in the cracks between every plate (a network of glowing seams).
- Armour: a thick scratched dark-steel band/yoke across his shoulders and upper back, with bolts; jagged grey-steel blade-like plates sticking up from his back and shoulders; a heavy steel cuff with short conical spikes around each wrist.
- Face: a blunt rock face with a pointed rocky brow ridge, narrow glowing yellow eyes and a wide jagged mouth glowing yellow-white from the lava inside.
- Colours: dark brown-black rock, glowing orange and yellow cracks, grey steel. No horns, no hair, no fur, no extra limbs, no wings."""
BREATH_DESC = """THE FIRE BREATH (copy the game's effect in korath-poster-ref.png): from his wide-open glowing mouth bursts a short bright white-yellow flame lick, which swells into a long wide PLUME of billowing, puffy, rounded FIRE-CLOUD BALLS (glossy orange and yellow fireballs packed together like a rolling explosion), with thin golden heat arcs and flame ribbons curling through it and darker brown-black smoke billows with glowing undersides trailing behind; embers and sparks fly off it."""

JOBS = {
 "krallen/r2a": ("The stalk", [KRALLEN_REF, FINISH, YARD], KRALLEN_DESC,
  "Night. Krallen STALKS toward the viewer out of tall dark jungle grass at the edge of a player's yard, body low and coiled, head lowered and level with the camera, snarling, her face big in the centre. Her two shoulder ARMS reach FORWARD toward the viewer on either side of her head, claws open, staying close to her body (inside the central column), NOT raised wide. Her knobbly dark-brown back bumps catch a cold moonlight rim. Far behind her, small, the warm lit windows and torches of the yard's wooden junk-built buildings. Warm torchlight on her face from below-left, drifting mist, a few fireflies. Mood: tense, dangerous. Camera at her eye level, close."),
 "krallen/r2b": ("The raid", [KRALLEN_REF, FINISH, YARD], KRALLEN_DESC,
  "Bright late afternoon. Krallen LEAPS straight at the viewer over a smashed wooden yard wall of planks and bolted scrap, front legs and both shoulder arms reaching forward with claws spread (kept within the central column), mouth wide in a snarl, splinters and dust flying. Behind her, the player's yard: a Cannon Tower and a Storage Silo (as in the yard reference) with a little smoke, under a warm golden sky. In the darker foreground at the bottom, broken planks and a few spilled gold coins and goo. Dynamic, low camera, her face big in the centre."),
 "weekend/r2a": ("Worker rush", [WORKER_REF, MONSTERS_REF, FINISH, YARD], WORKER_DESC,
  "A sunny WEEKEND BOOST in a player's yard: building is going extra fast. In front, centre, ONE worker (exactly as described) bounces high in mid-air towards the viewer, eyes wide with glee, his yellow hard hat lifting off his head with the bounce, a trail of golden boost sparkles behind him. Behind him a wooden yard building (the Hatchery from the yard reference) rises on wooden scaffolding in a blur of speed, and a few more identical little round blue workers in hard hats bounce along the scaffolding planks and roll among stacks of twigs and pebbles. Pokey and Octo-ooze (from monsters-ref) cheer from the side. Colourful bunting between the buildings, bright blue afternoon sky (calm at the top). Mood: joyful, a bonus weekend where everything goes faster."),
 "weekend/r2b": ("Bonfire night", [WORKER_REF, MONSTERS_REF, FINISH, YARD], WORKER_DESC,
  "SATURDAY NIGHT in the yard: the game's monsters gather round a big crackling bonfire built from twigs, warm firelight on their faces. In front, centre, sitting on an upturned crate close to the fire, a worker (exactly as described: a round blue ball with big googly eyes and a yellow hard hat, no arms) gazes happily at a gooey marshmallow toasting on a stick that is propped against the crate beside him. Around the fire: Bandito laughing, Pokey and Octo-ooze, and two more little round blue workers in hard hats bouncing in the firelight. String lights glow between the wooden yard buildings behind; a starry deep-blue night sky with a few fireworks low on the horizon (top stays calm). Warm orange key light, cool blue rim. Mood: cosy, celebratory, the weekend has begun."),
 "madness/r2": ("Korath's fire", [KORATH_REF.split("\n")[0].replace("- korath-3d-ref.png", "- korath-3d-ref.png"), FINISH, YARD], KORATH_DESC + "\n\n" + BREATH_DESC,
  "Repaint TODAY'S Monster Madness poster (korath-poster-ref.png) as a premium Modern poster: KORATH, big and close, in three-quarter view, hunched forward on his knuckles in a smoky battlefield, head thrust forward and turned toward the lower right, BREATHING FIRE: the game's billowing fire-cloud plume blasts from his mouth diagonally down and to the right, smashing into the base of a tall junk-built metal machine-tower (riveted steel, pipes, a cannon, like the yard's buildings) at the right edge, which bursts apart in sparks and flying debris. His lava cracks and the fire light his face and armour from below; behind him a dark, smoky, ember-filled storm sky with a crackle of lightning low behind the tower (keep the top 18% calm, dark smoke only). His face and open mouth sit in the centre, between 25% and 50% of the height; the plume runs from the centre down to the lower right. Ground: scorched rocks and scattered scrap, darker at the bottom. Mood: raw power, chaos, MADNESS. Polished: this is the one final version."),
}

for job, (title, refs, desc, concept) in JOBS.items():
    if job.startswith("madness"):
        refs = [KORATH_REF, FINISH, YARD]
    name = job.replace("/", "-")
    text = HEAD + "\n".join(refs) + "\n\n" + desc + "\n\n" + LOOK + "\n\n" + FORMAT + "\n\nTHE CONCEPT FOR THIS POSTER:\n" + concept + \
        "\n\nBefore saving, compare your result with the main reference side by side: if the hero's body plan, head, surface or colours differ from the reference, or any text crept in, or something reaches into the top 18%, regenerate once with the fix.\nSave the final PNG as " + name + ".png in the current working directory.\n"
    d = os.path.join(HERE, job); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "prompt.txt"), "w").write(text)
    open(os.path.join(d, "title.txt"), "w").write(title + "\n")
    print(job, len(text))
