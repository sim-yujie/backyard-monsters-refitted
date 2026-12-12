"""Writes jobs/<job>/prompt.txt for every Codex call (text only; Codex paints, this only writes prompts).

    python3 tools/prompts.py pilot      # Frost Spire, one call per style take
    python3 tools/prompts.py set        # the other six defences, per style take
Classic look of the 7 Frostmaw defences: the SAME design as the approved Modern 3D look, only the style changes.
"""
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FIRST = "Generate an image using your image generation tool (one image only, do not make variations or extra files).\n"

REFS = """We make art for Backyard Monsters Revamped, an isometric base-building game remade from the 2009 Flash game Backyard Monsters. The game has a Modern look and a CLASSIC look (the original Flash look) that players can switch between.

The attached images:
- flash-towers-4x.png: the REAL defence towers of the 2009 Flash game (Cannon, Sniper, Tesla, Laser) and a wall block, enlarged 4x from their in-game size. THIS is the Classic look, camera and scale to match.
- flash-decor-3x.png: the real Flash yard decorations, enlarged (more of the same rendering style).
- classic-frost-approved.png: four frost-tribe trophies we already made in the Classic look and the owner approved (style family for icy, bony, wintry materials in Classic).
{modern_line}
"""

STYLES = {
    "a": ("Flash render", """THE CLASSIC LOOK, take "FLASH RENDER" (follow every point):
1. Exactly the 2009 Flash look of flash-towers-4x.png: a small PRE-RENDERED 3D MODEL (late-2000s CG, like a 3ds Max render with soft global illumination) shrunk to sprite size. Real-looking materials with soft grain: worn wood grain, rough stone, rope fibres, dull iron, frosted ice. No flat colour fills, no airbrushed mobile-game gloss, no cel shading, no painterly brush strokes.
2. Camera: exactly the Flash towers' camera: from the front, about 30-35 degrees above, so the top of the base shows a little; square bases turned so a corner points at the viewer.
3. Outline: NONE. No black or coloured line round the object; the edge is just where the shaded object ends, the lower and back edges dark because they are in shadow.
4. Light: one soft key light from the upper left. Lit faces only moderately bright; the right and lower sides fall into DEEP shadow (darkest parts near-black); soft ambient occlusion in creases; small soft highlights on ice and iron only.
5. Palette: muted, dusty and fairly DARK overall (average brightness about 35-50%, like the Flash towers): grey-brown wood, slate-grey stone, dull bone ivory, and ice a softer, greyer, less saturated blue than the Modern look. No candy or neon colours, no glow halos.
6. Slightly soft and grainy, the way a 2009 render looks after being shrunk: never razor-crisp, never glossy."""),
    "b": ("Refreshed Flash", """THE CLASSIC LOOK, take "REFRESHED FLASH" (follow every point):
1. The 2009 Flash rendering of flash-towers-4x.png, refreshed: still a PRE-RENDERED 3D MODEL with real materials and soft grain (worn wood, rough stone, rope, dull iron, frosted ice), but a little cleaner and crisper, exactly like the approved Classic frost trophies in classic-frost-approved.png. No airbrushed mobile-game gloss, no cel shading.
2. Camera: exactly the Flash towers' camera: from the front, about 30-35 degrees above, so the top of the base shows a little; square bases turned so a corner points at the viewer.
3. Outline: none drawn; the silhouette reads by its dark shadow side and a slightly darker edge in the shadowed parts.
4. Light: one soft key light from the upper left; lit faces moderately bright, right and lower sides in deep, dark shadow; soft ambient occlusion in creases; crisp small glints on ice facets and iron rivets.
5. Palette: the dusty, slightly dark Flash palette (average brightness about 40-55%), with ice a clear but not candy sky blue; one accent colour only. No neon, no glow halos.
6. Detail: chunky and readable at 60-120 px tall; real texture on every surface (wood grain, rope fibre, stone grit)."""),
    "c": ("Flash outline", """THE CLASSIC LOOK, take "FLASH OUTLINE" (follow every point):
1. Based on the 2009 Flash rendering of flash-towers-4x.png (pre-rendered 3D with real materials: worn wood, rough stone, rope, dull iron, frosted ice), but finished as a crisp hand-painted game sprite: every part's form is shaded like the Flash render, then the whole silhouette gets a BOLD DARK OUTLINE (very dark brown-black, about 3-4 px at this size, slightly thinner on inner part edges), like classic 2009-era Flash game art.
2. Camera: exactly the Flash towers' camera: from the front, about 30-35 degrees above, so the top of the base shows a little; square bases turned so a corner points at the viewer.
3. Light: one soft key light from the upper left; lit faces moderately bright, right and lower sides in deep shadow; soft ambient occlusion in creases.
4. Palette: the dusty, slightly dark Flash palette (average brightness about 40-55%); ice a clear sky blue, wood warm grey-brown, bone ivory. No neon, no glow halos, no white sticker border (the outline is dark, never white).
5. Chunky and readable at 60-120 px tall."""),
}

SAME = """Job: redraw the defence in the attached {modern_file} in the CLASSIC look, so it sits naturally beside the real Flash towers in flash-towers-4x.png and looks made by the same 2009 artists with the same software. It must be clearly the SAME design as its Modern version: same silhouette and proportions, same parts in the same places, same materials and colours of each part, same facing, and the same tier progression - only the rendering style changes. Do not add, remove or move parts."""

ITEMS = {
    "spire": ("modern-frostspire.png", "the FROST SPIRE, a Frostmaw-tribe tower (slows monsters near it and every few seconds freezes them solid), at tiers 1, 2, 3, numbered", """The FROST SPIRE ('Glacier Obelisk'), from modern-frostspire.png. Each tier is the tier below plus upgrades:
- Tier 1: a squat square slate-grey stone plinth with snow on its top edges, a corner pointing at the viewer. On it a tight bundle of thick vertical dark-brown wooden stakes, lashed with two thick rope rings, little snow caps on the stake tops. Two curved bone-ivory tusks rise from the plinth's left and right corners, curving up and inward. At the front centre a small stone block with a big bleached bone hanging on a rope loop. Out of the stake bundle rises a tall faceted pointed ICE CRYSTAL obelisk (sky-blue, lighter at the tip), with a small ice shard at its front foot.
- Tier 2: tier 1 exactly, plus a broad dark iron band with rivets round the crystal above the stakes (a white snow rim on it) and a second iron band lower down; the crystal a bit taller.
- Tier 3: tier 2 exactly, plus tall blackened riveted iron armour plates standing round the crystal like a crown, a horned iron front plate holding a small diamond-shaped ice gem above the bone, and a glowing pale-blue frost RUNE cut into the crystal's face; the tallest crystal.
Heights in the game: tier 1 about 90 px, tier 2 about 106 px, tier 3 about 122 px, all about 67 px wide (the same footprint as the Flash Cannon)."""),
}

DESC = {
    "beacon": """AURORA BEACON ('Aurora Prism', heals buildings around it; the ONLY teal-green piece of the tribe), from modern-aurorabeacon.png:
- Tier 1: a squat square drum-like base wrapped all round in shaggy brown fur, bound with thick rope at the top rim and round the bottom, standing on four bleached bone-ivory feet (claw-like knuckles) at the corners. Two very tall curved ivory tusks rise from the back-left and back-right corners, curving up and inward; one shorter straight ivory tusk stands at the front centre; a small pale-blue water-drop charm hangs at the front left. Out of the open top rises a cluster of big faceted TEAL-GREEN crystals, the middle one tallest.
- Tier 2: tier 1 exactly, plus a band of riveted dark-grey iron plates round the fur (square plates on each face, one under the front tusk).
- Tier 3: tier 2 exactly, plus a ring of dark iron crenellations round the top rim with many tall thin teal-green crystal spikes standing round the big central crystal (a crown of crystals), and a pale frost rune on the side plates.
Heights in the game: about 81, 86, 93 px; about 67 px wide.""",
    "hush": """HUSH TOTEM ('Hollow Effigy', cursed: monsters near it cannot be healed; dark violet, the opposite of the Beacon), from modern-hushtotem.png. Seen from the FRONT like its Modern picture:
- Tier 1: a tall effigy made of a shaggy dark-brown fur cloak hanging from a horizontal wooden crossbeam (lashed with rope at both ends, like shoulders), topped by a bleached horned beast skull (dark empty eye sockets, short curved ivory horns) with a spiky fur mane behind it. The fur parts in the middle into a hollow, arched wooden frame holding a big faceted DARK VIOLET crystal (the void heart). At the bottom, a wooden base with a row of dark iron spikes like a grate, ropes round the two foot posts.
- Tier 2: tier 1 exactly, plus riveted dark iron shoulder plates on the crossbeam ends beside the skull and an iron band across the base.
- Tier 3: tier 2 exactly, plus a big spiked dark-iron halo ring standing behind the skull (attached to the crossbeam), steel spikes jutting out of both crossbeam ends, and riveted iron plates on both sides of the crystal and on the base, each with a glowing violet frost rune. NO stripes, NO banners, NO snowflakes.
Heights in the game: about 84, 84, 104 px; about 73 px wide (tier 3 about 85 px wide with its spikes).""",
    "mortar": """SNOWBALL MORTAR ('Snow Mangonel', lobs big snowballs), from modern-snowballmortar.png, at the SAME heading as its Modern picture (the throwing arm reaches back to the UPPER LEFT, its bucket at the top left):
- Tier 1: a low square wooden deck of reddish-brown planks with snow on its corner posts and edge, seen corner-on. On it a turntable ring and a thick wooden upright post (right of centre) with a dark iron pivot hub; a thick wooden throwing arm leans from the pivot to the upper left, ending in a deep woven wooden BUCKET holding one big packed SNOWBALL studded with sky-blue ice crystals. At the front right a wooden crate full of spare snowballs. Small bone tusks and a little ice charm on the front edge.
- Tier 2: tier 1 exactly, plus dark iron corner caps and brackets on the deck, an iron gearbox on the post, and a small ice crystal on the front edge.
- Tier 3: tier 2 exactly, plus a heavy dark iron front apron with a glowing pale-blue vent grille, ice crystal spikes on the deck corners, a bigger snowball with taller ice spikes, and a toothed iron gear on the pivot.
Heights in the game: about 78, 80, 85 px; about 70-76 px wide (wider than tall).""",
    "lance": """ICICLE LANCE ('Rime Watchtower', shoots icicles in a straight line), from modern-iciclelance.png, at the SAME heading as its Modern picture (the barrel and its loaded icicle point to the LEFT and slightly toward the viewer):
- Tier 1: a tall square watchtower, seen corner-on: a grey stone-brick core with four thick dark wooden corner posts lashed with rope, a hanging tattered hide banner on the front-left face, small bone spikes on the posts, snow on the ledges and on the square grey stone foot. On top a dark iron turret (a boxy hooded housing on a round turntable) with a short barrel pointing left, a long sharp sky-blue ICICLE sticking out of it.
- Tier 2: tier 1 exactly, plus a riveted dark-iron cornice at the top of the tower, glowing sky-blue ice pillars set into the upper corners, and a round violet-and-steel sight lens on the turret's side.
- Tier 3: tier 2 exactly, plus a second riveted iron band lower down, a tall blue ice crystal blade fin rising from the turret's back, and a pale frost rune on the turret's side plate.
Heights in the game: about 128, 138, 156 px (turret included); about 68 px wide (the same footprint as the Flash Cannon).""",
    "wall": """RIME WALL ('Glacier Blocks'), from modern-wall-trap.png picture 1: ONE wall block: a single cube of translucent pale-blue glacier ice, a thin snow-white frosted top face, a few small icicles hanging from the top edges, fine white crack lines in the sides. Exactly one tile, the same size and camera as the Flash wall block in flash-small-4x.png (a cube seen corner-on, about 42 px wide in the game).""",
    "trap": """ICE SPIKE TRAP ('Black Ice Pool'), from modern-wall-trap.png pictures 2 and 3:
- ARMED: a small, flat, irregular patch of frozen grey-blue ice lying on the ground, barely visible (hidden on snow), about 28 px wide and very flat, like the Flash Booby Trap's size in flash-small-4x.png.
- FIRED: from the same patch a burst of 9-13 long faceted sky-blue ice spikes shooting up and outward like a star, the tallest in the middle, about 48 px wide and 35 px tall in the game.""",
}

CAMERA = """Camera: strict orthographic 2:1 isometric matching flash-towers-4x.png, looking down at 32-35 degrees above horizontal (clearly showing top horizontal faces like the Flash Sniper top and the Block top, never eye-level or front-on, no perspective convergence on vertical walls). Square bases rotated 45 degrees so one corner points straight at the viewer.
Scale: the base footprint as wide as the Flash Cannon/Laser base (about 65-67 px in the game); protruding parts (catapult bucket, icicle tip, tusks) may reach beyond the footprint rather than shrinking the base."""

STYLES2 = {
    "a": ("Flash render", """THE CLASSIC LOOK, take "FLASH RENDER" (follow every point):
1. Exactly the 2009 Flash look of flash-towers-4x.png: a small PRE-RENDERED 3D MODEL (late-2000s 3ds Max render with soft global illumination) shrunk to sprite size, with real materials and soft grain: worn wood, rough stone, rope, dull iron, frosted ice. No flat colour fills, no mobile-game gloss, no cel shading, no painterly strokes, and NO outline of any kind (the edge is just where the shaded object ends).
2. Strong directional key light from the upper left: make the right-facing and lower surfaces 35-45% darker than the left-facing surfaces (deep muddy brown-black and charcoal shadows, like the shadowed right wall of the Flash Sniper and Cannon), never lit evenly from both sides.
3. Palette: dusty, dark 2009 CG palette (average brightness 35-45%, overall saturation 28-33%). Cap the brightest snow, bone and crystal tips at about 85% dusty off-white - no pure white highlights. Ice is muted frosted slate-blue (30-35% saturation), never vivid sky blue. Shadow-side darks down to 10-12%.
4. Chunkier, slightly softer late-2000s pre-render feel with subtle render grain: no razor-crisp micro-details (no sharp modern rope strands or fine wood splinters); specular highlights small and dull. Keep the crystal's flat facet planes clearly value-separated under the grain.
5. No glow, no bloom and no luminous aura on crystals, gems or carved runes."""),
    "b": ("Refreshed Flash", """THE CLASSIC LOOK, take "REFRESHED FLASH" (follow every point):
1. The 2009 Flash rendering of flash-towers-4x.png, refreshed: still a PRE-RENDERED 3D MODEL with real materials and soft grain (worn wood, rough stone, rope, dull iron, frosted ice), a little cleaner and crisper, exactly like the approved Classic frost trophies in classic-frost-approved.png. No mobile-game gloss, no cel shading, and NO drawn outline.
2. Strong directional key light from the upper left: right-hand and underside planes fall clearly darker (30-40% darker than the lit left planes) with deep dark ambient occlusion in crevices, matching classic-frost-approved.png and the Flash Sniper. Shadow-side darks 12-14%.
3. Palette: dusty Classic palette (average brightness 38-48%, overall saturation 32-36%), with frosted blue ice capped around 45-50% saturation (a calm, cool glacial blue like classic-frost-approved.png - less saturated and less bright than the Modern 3D reference).
4. No glow halos or bloom anywhere: carved runes and gems are crisp matte pale-frost inlays with dark recessed bevels, never glowing.
5. Crisp, chunky readability at 1x on both pale snow and green grass: snow and ice lower-right planes clearly cool-grey shaded."""),
}

TRAPS = {
    "spire": """Keep exactly (fixes from the last attempt): tier 2's iron collars angular and octagonal with squared corner brackets on the lower band (not smooth barrel hoops); tier 3's small ragged brown fur fringe fanning out behind the top of the hanging bone, under the horned gem plate; tier 3's lower crystal face inside the iron crown clean (no extra ice shard); the rune a flat pale carved line with no glow; the plinth as wide as the Modern one (height/width about 1.35, 1.60, 1.84 for tiers 1-3).""",
    "beacon": """Keep the crystal a cool, muted seafoam/jade-teal (bluer than grass, clearly different from the ice blue of the other towers, no glow). Keep the small front-left blue teardrop charm and the four bone paws at the corners. Clump the shaggy fur into readable big tufts so it does not turn into muddy noise at 1x.""",
    "hush": """The Hush Totem keeps its FRONT-facing T-crossbar symmetry (same facing as its Modern picture, NOT turned 45 degrees), but seen from the same 30-35 degree camera as the towers, so the top of the crossbar, the skull and the base read as grounded 3D. Keep the recessed amethyst-violet crystal's upper-left facets distinctly lit so the deep shadows do not swallow it; clump the dangling fur strips into a few readable strands.""",
    "mortar": """Lock the exact heading: the arm and bucket raised to the upper left, the snowball crate at the front-right corner, a deck corner pointing at the viewer. Shade the snowballs' lower-right sides cool slate-grey and frame them by chunky brown bucket and crate rims so they do not vanish on snow. Size the DECK to the Cannon footprint; the snowball may reach beyond it.""",
    "lance": """Lock the heading: turret and icicle pointing down-left, the hide banner on the front-left wall, the tier 3 rune on the front-right side of the turret. Vertical walls strictly plumb (no upward perspective), the base not skinnier than the Modern one. Chunky stone bricks with strong left-lit / right-shadowed wall contrast like the Flash Sniper; the icicle bold enough to read at 1x; the tier 2-3 sight a crisp dark-rimmed purple disc.""",
    "wall": """The wall block must be a tile-exact 1x1 isometric cube with the exact geometry of the Flash Block in flash-towers-4x.png (about 41x38 px in the game) so blocks tile without seams; strong three-plane shading: frosted light-blue top, mid-blue left face, dark slate-blue right face; no snowdrifts or rocks.""",
    "trap": """The armed trap stays paper-flat on the ground (no raised slab), about a third of the wall block's height and 80% of its width, with enough cool slate-grey contrast and frost texture to just show on snow. The fired burst is about one tile wide and a little taller than the wall block: chunky faceted ice spikes (not thin needles) erupting from a dark cracked-ice crater.""",
}

TAIL_3x1 = """
Canvas 1536x1024 split into 3 columns x 1 row of equal 512x1024 cells: tier 1, tier 2, tier 3 from left to right. One object centred in each cell, all standing on the SAME bottom line, sized relative to each other as the heights above (tier 3 about 80% of the cell height), generous margins, nothing touching a cell edge.
No ground, no snow drift, no grass and no base plate round the foot (only snow lying ON the object), no cast shadow (the game adds its own). No text, no numbers, no letters.
The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no labels, no frame, no drop shadows.
Save the final PNG as {sheet}.png in the current working directory.
"""


def write(job, text):
    d = os.path.join(HERE, "jobs", job)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "prompt.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    print("wrote", job)


def pilot():
    mf, what, desc = ITEMS["spire"]
    for take, (_, style) in STYLES.items():
        job = f"pilot-spire-{take}"
        modern_line = f"- {mf}: {what} 1-3: our APPROVED Modern 3D look of it. This is the design to keep exactly."
        write(job, FIRST + "\n" + REFS.format(modern_line=modern_line) + "\n" + style + "\n\n" + SAME.format(modern_file=mf)
              + "\n\n" + desc + "\n" + TAIL_3x1.format(sheet=job))


TAIL_SET = """
Canvas 1536x1024 split into 4 columns x 2 rows of equal 384x512 cells.
- Row 1: {r1}
- Row 2: {r2}
One object centred in each cell, the objects of a row standing on the SAME bottom line, the three tiers of a defence sized relative to each other as the heights given (the tallest about 80% of the cell height), generous margins, nothing touching a cell edge. The two rows use the same scale: an object of the same in-game height is drawn the same size in both rows.
No ground, no snow drift, no grass and no base plate round the foot (only snow lying ON the object), no cast shadow (the game adds its own). No text, no numbers, no letters.
The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no labels, no frame, no drop shadows.
Save the final PNG as {sheet}.png in the current working directory.
"""

# Two sheets per take cover the other six: (row 1 item, row 2 item, 4th-column item of row 1, of row 2)
SETS = {
    "hm": ("hush", "mortar", ("wall", "the RIME WALL block"), ("trap", "the ICE SPIKE TRAP, FIRED (the spike burst)")),
    "bl": ("beacon", "lance", ("trap", "the ICE SPIKE TRAP, ARMED (a tiny flat patch, drawn small in the middle of its cell)"), ("wall", "the RIME WALL block again, drawn the same")),
}
MODERN = {"beacon": "modern-aurorabeacon.png", "hush": "modern-hushtotem.png", "mortar": "modern-snowballmortar.png",
          "lance": "modern-iciclelance.png", "wall": "modern-wall-trap.png", "trap": "modern-wall-trap.png"}
NAMES = {"beacon": "the AURORA BEACON", "hush": "the HUSH TOTEM", "mortar": "the SNOWBALL MORTAR", "lance": "the ICICLE LANCE"}


def one_set(takes, prefix="", extra=""):
    for take in takes:
        style = STYLES2[take][1] + "\n\n" + CAMERA
        for key, (a, b, (c, cdesc), (d, ddesc)) in SETS.items():
            job = f"{prefix}set-{key}-{take}"
            files = sorted({MODERN[a], MODERN[b], MODERN[c], MODERN[d]})
            ml = "\n".join(f"- {f}: our APPROVED Modern 3D look of {', '.join(sorted({NAMES.get(k, 'the RIME WALL block and the ICE SPIKE TRAP') for k, v in MODERN.items() if v == f and k in (a, b, c, d)}))} (numbered pictures). This is the design to keep exactly." for f in files)
            r1 = f"{NAMES[a]} at tiers 1, 2, 3 in columns 1-3; column 4: {cdesc}."
            r2 = f"{NAMES[b]} at tiers 1, 2, 3 in columns 1-3; column 4: {ddesc}."
            body = "\n\n".join(DESC[k] + "\n" + TRAPS[k] for k in dict.fromkeys((a, b, c, d)))
            write(job, FIRST + "\n" + REFS.format(modern_line=ml) + "- flash-small-4x.png: the real Flash wall blocks and traps at 4x (size and look of a wall block and a trap).\n\n" + style
                  + ("\n" + extra if extra else "") + "\n\n" + SAME.format(modern_file="Modern pictures").replace("the defence in", "each defence in") + "\n\n" + body + "\n" + TAIL_SET.format(r1=r1, r2=r2, sheet=job))


def spire_r2(takes):
    """The Spire again in the kept takes with neon's fixes (neon-out-r1.md 2, 3, 5), so it matches the other six."""
    mf, what, desc = ITEMS["spire"]
    for take in takes:
        job = f"r2-spire-{take}"
        modern_line = f"- {mf}: {what} 1-3: our APPROVED Modern 3D look of it. This is the design to keep exactly."
        write(job, FIRST + "\n" + REFS.format(modern_line=modern_line) + "\n" + STYLES2[take][1] + "\n\n" + CAMERA + "\n\n"
              + SAME.format(modern_file=mf) + "\n\n" + desc + "\n" + TRAPS["spire"] + "\n" + TAIL_3x1.format(sheet=job))


GREEN_TAIL = TAIL_3x1.replace("flat solid magenta (#FF00FF) background", "flat solid bright green (#00FF00) background").replace(
    "no drop shadows.", "no drop shadows. Keep ZERO green anywhere on the totem (wood, fur, bone, iron and the violet crystal contain no green).")

FIX = {  # neon-out-r2.md section 2, pasted
    "hush": """Camera pitch fix (critical): keep the FRONT-facing T-crossbar symmetry of modern-hushtotem.png (do NOT rotate 45 degrees), but raise the camera up to 30-35 degrees above horizontal matching flash-towers-4x.png - clearly show the TOP horizontal surfaces of the wooden crossbeam, the top of the skull and horns, the top rims of the iron shoulder plates, and the isometric depth of the wooden base so it stands solidly on the ground instead of looking like a flat eye-level cutout.
Clump the dangling fur/leather strips hanging below the crossbeam ends into 2-3 solid, chunky overlapping tufts with no thin stray gaps that trap background colour.
Tier 3 iron plates have crisp, flat MATTE carved pale-violet/lavender frost runes with dark recessed bevels - ZERO glow, ZERO bloom and ZERO neon aura on the iron plates.""",
    "hush-a": """Do NOT crush the dark-brown fur into near-black: keep average brightness 34-40% (wood and lit left-side fur clearly readable medium-dark weathered brown, right-side fur falling 35-40% darker into deep shadow from the upper-left key light). Overall saturation 22-28%.
The faceted central crystal is muted dusty dark-plum/slate-amethyst (35-42% saturation, never vivid neon purple), with its upper-left facets softly lit so the shape reads clearly at 1x.""",
    "hush-b": """Match classic-frost-approved.png's crisp Refreshed Flash look (not Modern 3D): strong upper-left directional key light (right side of cloak, skull and iron 30-40% darker than left), textured worn wood, iron and bone with soft grain, and a crisp faceted amethyst crystal (48-55% saturation) with matte pale-lavender carved tier 3 runes and zero bloom.""",
    "mortar-b": """Proportions and consistent footprint (critical): all three tiers MUST share the EXACT same wide square deck footprint and height/width proportions as modern-snowballmortar.png (height/width about 1.08-1.11 across tiers 1, 2 and 3 - wide and sturdy, NEVER vertically stretched or narrowed on tiers 1 and 2). Keep the upright wooden catapult post compact and stocky like Modern, not tall and skinny.
Camera symmetry: strict orthographic 2:1 isometric square deck with symmetrical bottom diamond edges (about 25-26.5 degrees on BOTH front-left and front-right edges, matching the Flash Block and Cannon - no skewed or rotated right-side edge). Lock the heading: throwing arm and bucket raised to the upper left, snowball crate at the front right, the front deck corner pointing straight down.
Snowball and snow shading (critical): NEVER use pure blown-out white (cap the brightest snow highlights at 85-88% cool off-white). Give the packed snowballs clear spherical upper-left shading with medium cool slate-grey lower-right undersides so they read crisply against Classic snow.
Tier 3 vent grille: pale frosted-ice blue metal slats with dark recessed shadow between the slats - matte, ZERO cyan glow or bloom.""",
    "trap-a": """Compact 1-tile silhouette (critical): match the exact compact, upright proportions of modern-wall-trap.png picture 3 (height/width about 0.78-0.82, about 46 px wide by 35 px tall in the game - only slightly wider than one Rime Wall block, NEVER wide or sprawling sideways).
Spikes erupt steeply UPWARD and slightly outward in a tight radial cluster (the tallest central spike straight up, flanking spikes angled 45-70 degrees upward - NO low horizontal side spikes sticking far out left and right).
Base crater: a tight, compact dark cracked-ice base tucked directly under the spikes (as in modern-wall-trap.png picture 3) - NO wide flat grey stone or rubble plateau, no rocky rim.
Flash Render look: chunky faceted muted frosted slate-blue ice spikes (32-38% saturation, peak tips capped at about 85% off-white, strong upper-left key light with dark cool-grey right-hand facets, subtle 2009 pre-render grain, zero glow).""",
}


def redo1():
    """Round-1 redos from neon-out-r2.md: Hush A and B (on green), Mortar B, Trap A fired."""
    hush = DESC["hush"].replace("each with a glowing violet frost rune", "each with a matte pale-lavender carved frost rune, zero glow")
    mortar = DESC["mortar"].replace("a glowing pale-blue vent grille", "a matte frosted-ice blue vent grille")
    for take in ("a", "b"):
        job = f"x1-hush-{take}"
        ml = "- modern-hushtotem.png: the HUSH TOTEM at tiers 1, 2, 3, numbered 1-3: our APPROVED Modern 3D look of it. This is the design to keep exactly (only the camera pitch is raised, see below)."
        write(job, FIRST + "\n" + REFS.format(modern_line=ml) + "\n" + STYLES2[take][1] + "\n\n" + CAMERA + "\n\n"
              + SAME.format(modern_file="modern-hushtotem.png") + "\n\n" + hush + "\n" + FIX["hush"] + "\n" + FIX[f"hush-{take}"]
              + "\n" + GREEN_TAIL.format(sheet=job).replace("all standing on the SAME bottom line", "all standing on the SAME bottom line (tier 3 taller with its halo)"))
    job = "x1-mortar-b"
    ml = "- modern-snowballmortar.png: the SNOWBALL MORTAR at tiers 1, 2, 3, numbered 1-3: our APPROVED Modern 3D look of it. This is the design to keep exactly."
    write(job, FIRST + "\n" + REFS.format(modern_line=ml) + "\n" + STYLES2["b"][1] + "\n\n" + CAMERA + "\n\n"
          + SAME.format(modern_file="modern-snowballmortar.png") + "\n\n" + mortar + "\n" + TRAPS["mortar"] + "\n" + FIX["mortar-b"] + "\n" + TAIL_3x1.format(sheet=job))
    job = "x1-trap-a"
    ml = "- modern-wall-trap.png: picture 3 is the ICE SPIKE TRAP FIRED in our APPROVED Modern 3D look. This is the design to keep exactly.\n- flash-small-4x.png: the real Flash wall blocks and traps at 4x."
    write(job, FIRST + "\n" + REFS.format(modern_line=ml) + "\n" + STYLES2["a"][1] + "\n\n" + CAMERA.split("\nScale:")[0] + "\n\n"
          + "Job: redraw the ICE SPIKE TRAP, FIRED (modern-wall-trap.png picture 3) in the CLASSIC look: the same spike burst, only the rendering style changes.\n\n"
          + FIX["trap-a"] + """

Canvas 1024x1024, ONE object centred, about 55% of the canvas wide, generous margins, nothing touching an edge.
No ground, no snow drift, no grass round the foot, no cast shadow. No text.
The whole picture on a flat solid magenta (#FF00FF) background, no frame, no drop shadows.
Save the final PNG as x1-trap-a.png in the current working directory.
""")


FIX2_MORTAR_B = """Proportions and wide squat footprint (critical): all three tiers MUST have a broad, squat, sturdy square wooden deck matching modern-snowballmortar.png with overall height/width = 1.05-1.10 (about 74-76 px wide by 78-85 px tall in the game - almost as wide as tall, NEVER vertically stretched or narrowed). Keep the upright wooden catapult post short, thick and compact (shorter than the deck width), NOT tall and skinny.
Strict symmetric 2:1 isometric deck (critical): BOTH the bottom-left and bottom-right outer deck edges MUST have the exact same 2:1 isometric slope (about 25-26.5 degrees - 2 pixels across for every 1 pixel up), with the front deck corner pointing straight down at the horizontal centre of the object and the left-most and right-most deck corners at the EXACT SAME height on screen (zero twist, no steeper left edge). Lock the heading: throwing arm and bucket raised to the upper left, spare-snowball crate at the front right.
Snowball and snow shading (critical): paint the packed snowballs and snow caps as cool overcast light-grey/ice-blue snow - NEVER pure white (brightest snow highlights 82-86% cool off-white, shaded spherical undersides down to 50-58% cool slate-grey, studded with crisp glacial-blue ice crystals at 45-50% saturation) so they read clearly on pale snow.
Tier 3 vent grille: matte pale frosted-ice blue metal slats with dark recessed shadow between the slats - ZERO cyan glow or bloom."""

FRAME2 = """
Canvas and cell framing (CRITICAL - do NOT stretch vertically): canvas 1536x1024 split into 3 columns x 1 row of equal 512x1024 cells (tier 1, tier 2, tier 3 left to right), all standing on the SAME bottom line near y=940. Size each mortar by WIDTH: it fills about 85% of its 512 px cell width (about 435 px wide), which means each mortar occupies ONLY 45-50% of the 1024 px cell height (about 460-495 px tall), with the whole top HALF of the canvas left empty flat magenta. NEVER stretch the mortars upward to fill the tall cell.
No ground, no snow drift, no grass and no base plate round the foot (only snow lying ON the object), no cast shadow (the game adds its own). No text, no numbers, no letters.
The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no labels, no frame, no drop shadows.
Save the final PNG as x2-mortar-b.png in the current working directory.
"""


def redo2():
    """The last redo round (neon-out-r3.md): Snowball Mortar B only, framed by width so it cannot be squeezed."""
    mortar = DESC["mortar"].replace("a glowing pale-blue vent grille", "a matte frosted-ice blue vent grille")
    ml = "- modern-snowballmortar.png: the SNOWBALL MORTAR at tiers 1, 2, 3, numbered 1-3: our APPROVED Modern 3D look of it. This is the design to keep exactly."
    write("x2-mortar-b", FIRST + "\n" + REFS.format(modern_line=ml) + "\n" + STYLES2["b"][1] + "\n\n" + CAMERA + "\n\n"
          + SAME.format(modern_file="modern-snowballmortar.png") + "\n\n" + mortar + "\n" + TRAPS["mortar"] + "\n" + FIX2_MORTAR_B + "\n" + FRAME2)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "redo2":
        redo2()
        sys.exit()
    if len(sys.argv) > 1 and sys.argv[1] == "redo1":
        redo1()
        sys.exit()
    if len(sys.argv) > 2 and sys.argv[1] == "spire2":
        spire_r2(sys.argv[2].split(","))
        sys.exit()
    if len(sys.argv) > 2 and sys.argv[1] == "set":
        one_set(sys.argv[2].split(","))
        sys.exit()
    {"pilot": pilot}[sys.argv[1] if len(sys.argv) > 1 else "pilot"]()
