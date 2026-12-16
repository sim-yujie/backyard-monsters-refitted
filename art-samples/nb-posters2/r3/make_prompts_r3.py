"""Round-3 prompts (run once from anywhere): Krallen LEVEL 5 takes r3a/r3b (Modern), and the Classic
repaints of the picked Modern finals: classic/weekend, classic/madness, classic/rookie (and classic/krallen-r3a, -r3b).
Also copies each Modern original into refs/modern-<name>.png so Codex gets it under a clear name."""
import os, shutil
HERE = os.path.dirname(os.path.abspath(__file__)); R1 = os.path.dirname(HERE); R2 = os.path.join(R1, "r2")
HEAD = "Generate an image using your image generation tool (one image only, do not make variations or extra files).\n\n"

KRALLEN_WHO = """WHO KRALLEN IS AT LEVEL 5 (copy the 3D model in krallen-l5-ref.png exactly; describe-by-shape):
- A sculpted, toy-like 3D creature with a SMOOTH, glossy, hairless surface like a vinyl figure: NO fur texture, NO fluffy hair, NO whiskers, and NO MANE or ruff of HAIR.
- Colour: warm golden-yellow body covered in irregular DARK-BROWN blotch spots (solid uneven patches, big on the back and flanks, small on the legs and face); pale cream on the muzzle, jaw, throat and belly.
- SPIKES (her level-5 armour, the most important difference from her lower levels): dozens of long, thin, glossy DARK-MAROON SPIKES, hard and horn-like, tapering to needle points, bristle from her back, neck, shoulders and the back of her head, and run along the tops of her shoulder arms and her tail. Some are as long as her head, most are shorter, all point up and backward. Between them sit dark-brown knobbly bumps. ONE big thick maroon spike rises from the top of her head between the ears, pointing up and back. The spikes are separate hard horns, never hair, never a mane.
- TUSKS: TWO LONG, CURVED, SMOOTH DARK-MAROON TUSKS grow from the corners of her mouth, one each side, each about as long as her head: they sweep down and out past her jaw and curve forward at the tips (see the FACE close-ups).
- Head: broad, short head with a heavy brow; small narrow amber eyes; small round BLACK ears set wide; a cream muzzle with a dark nose; the dark-brown spots continue over her brow; a wide open snarling mouth with black lips, a dark-red inside, rows of small white teeth and two big pale-cream lower fangs.
- Body plan: a lean, low, powerful body on FOUR golden legs with big pale-cream claws, PLUS a SECOND PAIR of long jointed golden ARMS growing from the tops of her shoulders, lifted up and forward, each ending in a hand of long pale-cream hooked claws, with maroon spikes along them. Exactly 4 legs + 2 shoulder arms, one head, one tail.
- Tail: long and thin with maroon spikes along it and a little curled hook at the tip.
- She is THIS game monster at level 5, not a lion, leopard, tiger or porcupine."""

MODERN_LOOK = """THE MODERN LOOK:
1. Premium stylised 3D-render key art, like the splash art of a top mobile strategy game, with the characters rendered like the game's own clean 3D models: smooth sculpted forms, crisp edges, glossy highlights, careful materials, rich but not neon colour.
2. Cinematic light: warm key light from the upper left, a coloured rim light separating the hero from the background, readable medium shadows, atmospheric depth behind.
3. No humans, no invented creatures, not photoreal, not grainy, not a sticker or clip-art look, no thick cartoon outlines."""

FORMAT = """FORMAT AND COMPOSITION (strict; the game's poster card covers the lower part with a glass panel, so the face MUST sit high):
- Portrait 3:4 (for example 1152x1536). If your tool can only make 2:3 (1024x1536), keep the top 6% and bottom 6% as simple continuing background so it can be cropped to 3:4.
- The TOP 15% is calm background only (sky, haze, distant scenery); only the tips of her tallest spikes may reach into it. The game prints the title there.
- Her FACE (eyes, snarl and tusks) sits HIGH: between 22% and 40% of the height from the top, centred left-to-right. Nothing important below 45% except her legs and the ground.
- On a phone the poster is cropped to the CENTRAL 45% of the width: her face, tusks and the front of her body must sit inside that central column.
- The bottom 40% is calmer and a little darker (her legs, the ground, foreground): a glass text panel covers it.
- Full-bleed painting: no border, no frame, no vignette box.
- ABSOLUTELY NO text, letters, numbers, logos, signatures or watermarks anywhere."""

KRALLEN_REFS = """Attached references:
- krallen-l5-ref.png (THE MOST IMPORTANT REFERENCE): KRALLEN, the hero, as the game's in-game 3D model at LEVEL 5, from many angles, with close-ups of her face and tusks. Paint HER, exactly this model, at this level (with all her spikes and both tusks).
- finish-posters-modern.png: our two APPROVED posters (Frostmaw, left; Brukkarg, right). Match their finish, quality and framing: one big hero, dramatic cinematic light, a rich environment, polished key-art finish. Do NOT copy their characters, colours or scenes.
- yard-buildings-ref.png: the REAL buildings of a player's yard (wooden, bolted, junk-built, chunky). Any building in the scene must look like these, not like medieval castles."""

SCENES = {
 "r3a": ("The stalk", """Night. Krallen STALKS toward the viewer out of tall dark jungle grass at the edge of a player's yard, body low and coiled but her HEAD RAISED, snarling straight at the camera, her face big and HIGH in the centre with both maroon tusks clearly visible. Her two shoulder ARMS reach forward and up on either side of her head, claws open, staying close to her body (inside the central column). Her forest of maroon spikes and her knobbly bumps catch a cold blue moonlight rim. Far behind her, small, the warm lit windows and torches of the yard's wooden junk-built buildings. Warm torchlight on her face from below-left, drifting mist, a few fireflies. Mood: tense, dangerous. Camera slightly BELOW her eye level, close: she is big in the frame, her body filling about 65-75% of the width."""),
 "r3b": ("The raid", """Bright late afternoon. Krallen LEAPS straight at the viewer over a smashed wooden yard wall of planks and bolted scrap, high in the frame: front legs and both shoulder arms reaching forward with claws spread (kept within the central column), mouth wide in a snarl, both maroon tusks clearly visible, her maroon spikes bristling, splinters and dust flying. Behind and below her, the player's yard: a Cannon Tower and a Storage Silo (as in the yard reference) with a little smoke, under a warm golden sky. In the darker foreground at the bottom, broken planks and a few spilled gold coins and goo. Dynamic, low camera looking up at her, close: she is big in the frame, her face big and HIGH in the centre."""),
}

def krallen(tag):
    title, scene = SCENES[tag]
    d = os.path.join(HERE, "krallen", tag); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "title.txt"), "w").write(title + "\n")
    p = (HEAD + "You are painting a premium EVENT POSTER for our game Backyard Monsters Revamped (a monster base-building and raiding strategy game). It hangs on the game's Notice Board and opens big when tapped. The game's owner rejected the last round because it showed Krallen at a LOWER level: this poster must show her at LEVEL 5, so LIKENESS TO THE LEVEL-5 MODEL IS THE FIRST PRIORITY, above drama and style.\n\n"
         + KRALLEN_REFS + "\n\n" + KRALLEN_WHO + "\n\n" + MODERN_LOOK + "\n\n" + FORMAT + "\n\nTHE CONCEPT FOR THIS POSTER:\n" + scene
         + "\n\nBefore saving, compare your result with krallen-l5-ref.png side by side: if her body plan, head, spikes, tusks, surface or colours differ from the model, or any text crept in, or her face sits lower than 40% of the height, regenerate once with the fix.\n"
         + f"Save the final PNG as krallen-{tag}.png in the current working directory.\n")
    open(os.path.join(d, "prompt.txt"), "w").write(p)

CLASSIC_LOOK = """THE CLASSIC LOOK (the 2009 Flash game's look; follow every point):
1. A late-2000s PRE-RENDERED 3D look (like a 3ds Max render of that era), not clean modern CG: real-looking materials with soft grain and texture everywhere (wood grain, worn and rusty metal, dusty ground, rough stone, mottled skin, small leaf clumps), a little gritty and weathered. Less gloss: small soft highlights only on wet or polished parts.
2. Palette: natural, muted, dusty and overall DARKER: about 10 points darker and 10 points less saturated than the Modern original (classic-look-ref.png shows exactly this step on our two shipped posters). Skies become deeper and greyer; greens go olive and forest green; whites go cream; glows stay but are less neon. Only one or two accents stay fully saturated.
3. Light: one soft key light from the upper left; the shaded sides fall into DEEP shadow (the darkest parts near-black), gentle ambient occlusion in creases. Strong 3D form, moody.
4. No outlines, no cel shading, no flat colour fills, no airbrushed mobile-game gloss, no bloom haze.
5. Any yard building in the scene looks like the 2009 Flash yard buildings in flash-yard-ref.png (same kind of building, same place, Flash-style rendering)."""

CLASSIC_JOBS = {
 # name: (modern original, character ref file + its line, what is in the poster)
 "weekend": (os.path.join(R2, "weekend", "r2a", "take2", "poster-game.png"),
             (os.path.join(R2, "refs", "worker-yard-ref.png"), "worker-yard-ref.png: THE WORKER as the game shows him in the yard (a tiny sprite enlarged): a small ROUND glossy blue ball body, two big white googly eyes with black pupils, a yellow hard hat, NO arms, hands, legs, teeth or tail. Every worker in the poster stays exactly like this.\n- monsters-ref.png: the game's REAL monsters as the 2009 game drew them (Pokey and Octo-ooze are in it): their Classic rendering."),
             "Worker rush: in front, centre, ONE round blue worker bouncing high in mid-air towards the viewer, his yellow hard hat lifting off, a trail of golden boost sparkles; behind him the Hatchery rising on wooden scaffolding, more little round blue workers in hard hats on the planks among stacks of twigs and pebbles, Pokey (pink spiky ball) and Octo-ooze (teal tentacled blob) cheering, bunting, a sunny blue afternoon sky."),
 "madness": (os.path.join(R2, "madness", "r2", "take1", "poster-game.png"),
             (os.path.join(R2, "refs", "korath-3d-ref.png"), "korath-3d-ref.png: KORATH, the hero, as the game's 3D model: a hunched knuckle-walking lava golem of dark rock plates with glowing orange lava cracks, a steel shoulder band, jagged steel blade plates on the back, spiked steel wrist cuffs, glowing yellow eyes. Keep him exactly this creature."),
             "Korath breathing a huge billowing plume of fire diagonally at a junk-built tower, stormy dark sky, glowing lava ground."),
 "rookie": (os.path.join(R1, "rookie", "m4", "rookie-m4.png"),
            (os.path.join(R1, "refs", "bob-ref.png"), "bob-ref.png: BOB, the hero, the game's friendly tutorial guide: a round, pear-shaped LIME-GREEN monster with a pale belly, two small curved cream horns, darker green freckle spots, big round amber-brown eyes, a wide happy mouth with two big buck teeth, a green glove with two buttons on his pointing hand. Keep him exactly on-model (in the Classic look his green turns a little deeper and more olive, as Brukkarg's moss does in classic-look-ref.png)."),
            "The road ahead: Bob on a grassy hilltop pointing toward a grand monster base glowing far away across a valley, a winding path of little golden markers between them, a big evening sky."),
 "krallen-r3a": (os.path.join(HERE, "krallen", "r3a", "take3", "poster.png"),
                 (os.path.join(HERE, "refs", "krallen-l5-ref.png"), "krallen-l5-ref.png: KRALLEN at LEVEL 5, the game's 3D model: golden-yellow smooth body with dark-brown blotches, dozens of long dark-maroon spikes, two long curved maroon tusks, four legs plus two clawed shoulder arms, a spiked tail. Keep her exactly this model (no fur, no mane)."),
                 "The stalk: Krallen, big and close, standing over the viewer at night at the edge of the jungle, snarling, shoulder arms raised, a moon top right, the lit yard buildings behind her."),
 "krallen-r3b": (os.path.join(HERE, "krallen", "r3b", "take3", "poster.png"),
                 (os.path.join(HERE, "refs", "krallen-l5-ref.png"), "krallen-l5-ref.png: KRALLEN at LEVEL 5, the game's 3D model: golden-yellow smooth body with dark-brown blotches, dozens of long dark-maroon spikes, two long curved maroon tusks, four legs plus two clawed shoulder arms, a spiked tail. Keep her exactly this model (no fur, no mane)."),
                 "The raid: Krallen leaping at the viewer over a smashed wooden yard wall in golden afternoon light, splinters flying, the yard's towers behind."),
}

def classic(name):
    src, (cref, cline), what = CLASSIC_JOBS[name]
    d = os.path.join(HERE, "classic", name); os.makedirs(d, exist_ok=True)
    p = (HEAD + "You are repainting one of our EVENT POSTERS for the game Backyard Monsters Revamped in its CLASSIC look. The game has a global Classic/Modern switch: every picture exists in both looks, and the Classic one must be the SAME picture as the Modern one, only rendered in the 2009 Flash game's style.\n\n"
         + f"Attached:\n- modern-{name}.png (THE PICTURE TO REPAINT): the approved MODERN poster. {what}\n"
         + "- classic-look-ref.png: our two shipped posters (Brukkarg, Frostmaw) in BOTH looks, Modern beside Classic, with close-ups. Do to modern-" + name + ".png exactly what was done there: same scene, same characters, darker, muted, grittier pre-rendered finish.\n"
         + "- flash-yard-ref.png: the REAL 2009 Flash yard buildings, for the Classic rendering of any building in the scene.\n"
         + f"- {cline}\n\n"
         + "KEEP EXACTLY (the game crops the poster in fixed places, so the layout must not move):\n"
         + "- The same composition and camera: every character, building and object at the same place, the same size and the same pose; the hero's face at the same height; the same calm sky at the top and the same calmer, darker bottom.\n"
         + "- The same characters, on-model: same body plan, number of limbs, colours of each part, markings and expression. Nothing added, nothing removed.\n"
         + "- The same time of day and mood (a sunny scene stays sunny, only dustier and more muted).\n\n"
         + CLASSIC_LOOK + "\n\n"
         + "FORMAT: portrait 3:4 like the original (for example 1152x1536; if your tool can only make 2:3 (1024x1536), keep the top 6% and bottom 6% as simple continuing background so it can be cropped to 3:4). Full-bleed, no border, no frame. ABSOLUTELY NO text, letters, numbers, logos, signatures or watermarks.\n\n"
         + f"Before saving, compare your result with modern-{name}.png side by side: if anything moved, changed size, changed on a character, or text crept in, regenerate once with the fix.\n"
         + f"Save the final PNG as classic-{name}.png in the current working directory.\n")
    open(os.path.join(d, "prompt.txt"), "w").write(p)
    return src

if __name__ == "__main__":
    import sys
    which = sys.argv[1:] or ["r3a", "r3b", "weekend", "madness", "rookie"]
    for w in which:
        if w in SCENES: krallen(w); print("prompt krallen", w)
        else:
            src = classic(w)
            if os.path.exists(src):
                shutil.copy(src, os.path.join(HERE, "refs", f"modern-{w}.png")); print("prompt classic", w, "<-", src)
            else: print("prompt classic", w, "(modern original not there yet:", src, ")")
