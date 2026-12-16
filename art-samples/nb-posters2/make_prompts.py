"""Writes <poster>/m<k>/prompt.txt for the 16 Modern concepts (round 1). Run: python3 make_prompts.py"""
import os
HERE = os.path.dirname(os.path.abspath(__file__))

HEAD = """Generate an image using your image generation tool (one image only, do not make variations or extra files).

You are painting a premium EVENT POSTER for our game Backyard Monsters Revamped (a monster base-building and raiding strategy game). It hangs on the game's Notice Board and opens big when tapped. Players and the game owner judge it beside the two event posters we already approved:
- finish-posters-modern.png: our two APPROVED posters (Frostmaw, left; Brukkarg, right). Match their finish, quality, format and framing: one big hero subject, dramatic cinematic light, a rich believable environment, a polished painterly fantasy key-art finish. Do NOT copy their characters, colours or scenes; they only show the quality bar and format.
{refs}

THE MODERN LOOK (follow every point):
1. Premium stylised fantasy key art, like the splash art of a top mobile strategy game: bold painted forms, crisp clean edges, glossy highlights, careful materials (fur, wet slime, polished metal, wood grain), rich but not neon colour.
2. Cinematic light: a warm key light from the upper left, a strong coloured rim light separating the hero from the background, readable medium shadows (not crushed to black), atmospheric depth (haze, dust, glow) behind.
3. Characters are the game's REAL characters, true to the attached reference art: the same body plan, colours, markings, number of limbs, horns, teeth and proportions. No new invented creatures; no humans.
4. Not photoreal, not grainy, no candy colours, not a cheap sticker or clip-art look, no thick cartoon outlines.

FORMAT AND COMPOSITION (strict):
- Portrait 3:4 (for example 1152x1536). If your tool can only make 2:3 (1024x1536), keep the top 6% and bottom 6% as simple continuing background so it can be cropped to 3:4 without losing anything.
- The TOP 18% is calm background only (sky, haze, distant scenery): no head, horn, claw, flag or object reaching into it, because the game prints the title there.
- The hero's FACE and the key action sit between 25% and 50% of the height, centred left-to-right: on the board only the upper-middle part of the poster shows above a panel of text, so the face must read there even at small size.
- On a phone the poster is cropped to a tall narrow strip, keeping only the CENTRAL 45% of the width: the hero's face and body must sit in that central column; side elements are bonus, not essential.
- The bottom 25% is calmer and a little darker (ground, foreground), because a glass text panel covers it on the board.
- Full-bleed painting: no border, no frame, no paper edge, no pins, no vignette box.
- ABSOLUTELY NO text, letters, numbers, digits, logos, signatures, watermarks or UI anywhere (no numbers on clocks or dials either; plain tick marks only).

THE CONCEPT FOR THIS POSTER:
{concept}

Look at your result before saving: if the hero is off-model (wrong number of limbs, wrong markings, wrong colours), if any text crept in, or if something reaches into the top 18%, regenerate once with the fix.
Save the final PNG as {name}.png in the current working directory.
"""

KRALLEN_REF = """- krallen-ref.png: KRALLEN, the hero of this poster, a champion monster of the game: the in-game 3D model from several angles, her Modern portrait card and her original Flash portrait. Study her body plan exactly: a big muscular golden-yellow big-cat beast with dark-brown leopard rosettes all over, a cream belly and jaw, a wide fanged mouth, a ridge of dark-brown spikes/quills along her back and neck, a long thin tail with a curled tip, FOUR legs she walks on with cream claws, AND a SECOND PAIR OF LONG CLAWED ARMS growing from her upper back/shoulders that reach up and forward like a mantis's. Exactly that: four legs plus two back arms, one head, one tail."""
MONSTERS_REF = """- monsters-ref.png: the game's REAL monsters, each named. Use only these, exactly as drawn (shape, colours, eyes, teeth): Pokey (pink spiky ball), Octo-ooze (teal tentacled blob), Bolt, Fink, Eye-ra (giant eyeball in red goo), Ichi, Bandito (green brute), Fang (red spider-mouth), Brain, Crabatron, Project X, D.A.V.E. (rusty spiked robot tank), Wormzer, Teratorn, Zafreeti, Vorg, Slimeattikus, Rezghul."""
YARD_REF = """- yard-ref.png: the REAL buildings of a player's yard in the game (Town Hall, Hatchery, Academy, Monster Lab, Map Room, Goo Factory, Twig Snapper, Cannon Tower, Storage Silo, Housing) and the game's BUILDER WORKER, a little blue monster in a yellow hard hat carrying planks and a hammer. Buildings in the scene must look like these (wooden, bolted, junk-built, chunky), not generic medieval castles."""
BOB_REF = """- bob-ref.png: BOB, the hero of this poster: the game's friendly tutorial guide. Study him exactly: a round, pear-shaped LIME-GREEN monster with a pale yellow-green belly, two small curved cream horns, darker green freckle spots on his head, big round amber-brown eyes, a wide happy mouth with two big buck teeth, and a green glove/cuff with two round buttons on his pointing hand. Friendly, warm, a little goofy but lovable. Keep him exactly on-model (no extra horns, no clothes, no tail added)."""

C = {}
C["krallen"] = [
    ("The stalk", KRALLEN_REF + "\n" + YARD_REF,
     "Night. Krallen STALKS toward the viewer out of tall dark jungle grass at the edge of a player's yard, body low and coiled like a leopard about to pounce, head slightly lowered, eyes catching the light, fangs bared, her two back arms raised high and spread with claws open, framing her head like a predator's crown. Behind her, far away and small, the warm lit windows and torches of a yard (wooden junk-built buildings) she is about to raid. Cold moonlight rim on her spikes and back arms, warm torchlight on her face from below-left, drifting mist and fireflies. Mood: tense, dangerous, beautiful. Camera at her eye level, close, her face big."),
    ("The raid", KRALLEN_REF + "\n" + YARD_REF,
     "Daylight action. Krallen LEAPS over a smashed wooden yard wall straight toward the viewer in mid-pounce, all four legs and both back arms stretched out with claws spread, mouth wide in a roar. Planks and splinters fly; beneath and behind her, the raided yard's loot spills everywhere: bundles of twigs, grey pebbles, purple putty and green goo blobs, gold coins, bursting out of a broken storage silo. A Cannon Tower behind her fires and misses. Dust, debris and sun flare; strong low camera looking up at her, dynamic diagonal composition. Mood: explosive, thrilling raid."),
    ("The hoard", KRALLEN_REF,
     "Krallen as a REGAL CHAMPION resting at the top of her lair: she lies proudly on top of a great hoard of stolen loot (heaps of gold coins, twig bundles, pebbles, purple putty and glowing green goo jars, a broken cannon barrel) inside a torch-lit rocky cave, chest high, head raised, looking straight at the viewer with calm menace, her two back arms folded forward over the hoard like a dragon guarding treasure. Warm orange torchlight from the left, a cool blue glow from the cave mouth behind her as rim light, gold glints everywhere. Camera slightly below, symmetrical, monumental. Mood: majestic, powerful, earned."),
    ("The golden aura", KRALLEN_REF,
     "Krallen POWERING UP: she stands squarely facing the viewer on a rocky outcrop above a misty valley of yards at dusk, rearing slightly, roaring upward, back arms thrown wide, while a swirling vortex of golden light and floating loot (gold coins, gems of goo and putty, twigs, pebbles) spirals up around her, her leopard rosettes glowing faintly gold at the edges. Golden light from below and around her, deep teal-purple evening sky behind (calm at the top). Mood: mythic level-up moment, awe and power."),
]
C["madness"] = [
    ("Storm the outpost", MONSTERS_REF + "\n" + YARD_REF,
     "An epic charge: a HORDE of the game's real monsters storms up a scorched hill toward an enemy OUTPOST (a fortified wooden junk-built base with a cannon tower and walls) under a blazing orange-and-purple battle sky. In front and biggest: Bandito, mid-roar, charging straight at the viewer; around and behind him Pokey bouncing, Octo-ooze sliding, Fang skittering, Eye-ra oozing, D.A.V.E. rolling with cannons smoking, Crabatron and Project X. Fire, smoke, flying rocks and cannon trails; the outpost's flag burning on top. Low camera in the middle of the charge. Mood: wild, unstoppable madness."),
    ("Victory on the walls", MONSTERS_REF + "\n" + YARD_REF,
     "The moment of TAKEOVER: on top of a captured outpost's broken wooden wall, D.A.V.E. the rusty spiked robot tank stands triumphant with a ragged monster-claw banner (a plain cloth flag with a claw-scratch shape, no letters) planted beside him, while below him a crowd of the game's monsters (Bandito, Pokey, Octo-ooze, Fang, Eye-ra, Brain, Crabatron) cheer, leap and wave claws and tentacles. Smoke clearing, a dramatic sunrise breaking behind them with god-rays, embers in the air. Camera low, looking up at the hero on the wall. Mood: triumph, victory, glory."),
    ("Head-on madness", MONSTERS_REF,
     "A chaotic, in-your-face movie-poster pile-up: Bandito bursts straight out of the poster at the viewer, huge, jaws wide, one claw reaching toward the camera, and behind and around him a tumbling avalanche of the game's monsters piles in over each other in forced perspective: Pokey ricocheting off a rock, Octo-ooze's tentacles whipping, Fang leaping with claws out, Eye-ra splattering, Zafreeti blowing fire, Vorg swooping, D.A.V.E. firing. Shattered wood and dirt flying, sparks, motion blur on the edges, a fiery red-orange sky. Mood: pure madness, energy, fun chaos with the menace of a monster movie."),
    ("Giants on the map", MONSTERS_REF + "\n" + YARD_REF,
     "A grand bird's-eye DIORAMA of the game's world map (Map Room 2): a wide landscape of hills, rivers and forests dotted with many tiny outposts (miniature wooden bases), seen from high above at a steep angle like a tilt-shift model. Across it the game's monsters stomp like GIANT kaiju: Bandito in front, biggest, mid-stride crushing a little outpost under one foot and looking up at the viewer with a wicked grin; D.A.V.E., Octo-ooze, Fang and Pokey smaller behind him, each wrecking or grabbing a tiny outpost; captured outposts behind them glow with a warm monster-orange light. Dramatic clouds drifting around their legs, sunset light raking across the map. Mood: epic, playful, a world being taken over."),
]
C["weekend"] = [
    ("Weekend fair", MONSTERS_REF + "\n" + YARD_REF,
     "A sunny WEEKEND FESTIVAL in a player's monster yard. The builder worker (little blue monster in a yellow hard hat) stands in front, centre, grinning and raising his hammer in celebration on top of a crate, while behind him the whole yard is busy and happy: colourful bunting and lanterns strung between the wooden buildings, a Hatchery bubbling and glowing as new monsters pop out, the Academy's dome glowing, a loot cart overflowing with twigs, pebbles, putty and goo, Pokey and Octo-ooze dancing, confetti and little fireworks in a bright blue afternoon sky (calm at the top). Mood: joyful, festive, a bonus weekend where everything goes faster and richer."),
    ("Bonfire night", MONSTERS_REF + "\n" + YARD_REF,
     "SATURDAY NIGHT in the yard: the game's monsters gather around a big roaring bonfire built from twigs, warm firelight on their faces; Bandito in front, centre, laughing and toasting a gooey marshmallow on a long stick, Pokey, Octo-ooze, Fang, Eye-ra and the builder worker (blue monster in a yellow hard hat) around him; string lights glow between the wooden yard buildings behind; a starry deep-blue night sky with a few fireworks bursting low on the horizon (top stays calm and dark). Sparks rise; warm orange key light against cool blue rim. Mood: cosy, celebratory, the weekend has begun."),
    ("Sound the horn", YARD_REF,
     "SUNRISE on Saturday: the builder worker (little blue monster in a yellow hard hat, true to the reference) stands heroically on the roof of the Town Hall and blows a huge curled bone-and-brass horn to wake the yard; golden sound waves and light ripple outward; below him the wooden yard buildings wake up, banners and ribbon pennants unfurling in the wind, a few monsters' heads popping up from the Housing. Golden sunrise behind him with god-rays and long shadows, sky softly graded at the top. Camera low, looking up at him, heroic and funny at once. Mood: rally call, energy, a new weekend boost begins."),
    ("The boost fountain", MONSTERS_REF + "\n" + YARD_REF,
     "Magic BOOST: in the middle of the yard a big junk-built contraption (bolts, wooden barrels, copper pipes, like the game's buildings) has burst into a glowing golden fountain that sprays shimmering light and sparkles up and over everything; where the sparkles land, buildings rise faster (the builder worker hammering in fast motion on scaffolding), the Hatchery glows and pops out monsters, loot bags fill up. In front, centre, Pokey and Octo-ooze bask in the golden spray with blissful faces. Warm golden light from the fountain, teal evening sky behind, calm at the top. Mood: wonder, a bonus everyone shares."),
]
C["rookie"] = [
    ("Welcome to the yard", BOB_REF + "\n" + YARD_REF,
     "WELCOME: Bob stands at the open wooden gate of a brand-new, small player yard at sunrise, waving hello to the viewer with one hand and holding a gleaming golden stopwatch (plain tick marks, no numbers) in the other, big warm smile. Behind him the young yard: a first small Town Hall, a little Hatchery and a Twig Snapper, fresh-cut planks and a pile of starter twigs and pebbles, a path leading in. Golden morning light, a soft blue-and-peach sky, warm rim on Bob. Camera at his eye level, Bob big in the frame. Mood: inviting, warm, the start of an adventure."),
    ("Bob's gift", BOB_REF,
     "An intimate HERO PORTRAIT of Bob, close up from the waist up, holding out toward the viewer with both hands a glowing golden stopwatch with blue speed streaks curling around it (a magical free speed-up; plain tick marks, no numbers), his face lit warmly from below by its glow, eyes sparkling, a proud generous grin. Behind him softly out of focus: the warm lights of a yard at dusk and floating golden sparkles. Rim light on his horns and shoulders. Mood: a precious gift, premium, heart-warming."),
    ("Bob winds the clock", BOB_REF + "\n" + YARD_REF,
     "Playful ACTION: Bob, with a determined grin, heaves the giant hand of an enormous golden pocket-watch (plain tick marks, no numbers) forward with both arms, and the world reacts: behind him a wooden yard building shoots up on its scaffolding in a blur of fast-forward motion streaks, hammers and planks flying, the builder worker (blue monster in a yellow hard hat) clinging on with his hard hat flying off. Swirling blue time-streaks and golden sparks, bright afternoon sky. Dynamic diagonal composition, camera slightly low. Mood: fun, speed, \"skip the wait\"."),
    ("The road ahead", BOB_REF + "\n" + YARD_REF,
     "A VISTA of the journey: Bob stands on a grassy hilltop in the foreground, seen from the side and three-quarter back, turning his head to smile at the viewer while pointing with his gloved hand toward the horizon. Below the hill sits a tiny new yard; far beyond, across a valley, a grand, fully grown monster base glows in the golden evening light (a big Town Hall, towers, walls, banners). A winding path connects them, dotted with ten little golden glowing markers like stepping stones. Big sky with warm clouds (calm at the top). Mood: hope, ambition, guidance."),
]

REFS = {"krallen": ["refs/finish-posters-modern.png", "refs/krallen-ref.png", "refs/yard-ref.png"],
        "madness": ["refs/finish-posters-modern.png", "refs/monsters-ref.png", "refs/yard-ref.png"],
        "weekend": ["refs/finish-posters-modern.png", "refs/monsters-ref.png", "refs/yard-ref.png"],
        "rookie": ["refs/finish-posters-modern.png", "refs/bob-ref.png", "refs/yard-ref.png"]}

for poster, concepts in C.items():
    for k, (title, refs, concept) in enumerate(concepts, 1):
        d = os.path.join(HERE, poster, f"m{k}")
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, "prompt.txt"), "w").write(HEAD.format(refs=refs, concept=concept, name=f"{poster}-m{k}"))
        open(os.path.join(d, "title.txt"), "w").write(title + "\n")
        print(d, title)
