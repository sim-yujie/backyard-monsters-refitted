"""Writes the Codex prompts for the yard-looks sheets: python3 tools/prompts.py (run in art-samples/yard-looks)."""
import os

TAKES = {
 "a": dict(name="Honeyglass Hollow", mood="a warm storybook garden: honeyed, buttery, soft and rounded, cosy",
  paint="Plump three-blade grass tufts and cream daisies with buttery upper-left highlights. Butterflies with scalloped apricot wings (second butterfly: soft lemon-cream wings). A rounded rust-brown songbird. Ochre leaves curled at the tips. Short pearly rain drops, bead-tipped splash crowns, moss-edged puddles reflecting a warm sky, amber firefly dots, honey-coloured glows with broad feathered edges.",
  light="honey gold: windows #FFD087, lamps #FFB65D, harvester #FFCD69, ground pool #E3A54D; SOFT BLOOM: big feathered halos, gentle falloff",
  grass="plump, rounded, rich warm green with yellow-green tips"),
 "b": dict(name="Cobalt Watch", mood="a cool cinematic night watch: crisp, precise, angular, restrained",
  paint="Angular dark-green grass blades and tiny pale-blue flowers. Ivory butterflies with charcoal wing tips (second butterfly: pale steel-blue with charcoal tips). A long-winged blue-grey swift-like bird. Narrow copper leaves. Silver rain with tapered tails and impacts as a single crisp white fleck. Slate puddles with broken rim glints, fireflies as pinpoint gold sparks, light sprites with defined bright cores and restrained tight halos.",
  light="crisp lantern light: windows #FFE5AE, lamps #FFAE56, harvester #FFD16D, ground pool #C78036; CRISP: a hard bright core with only a thin 3 px halo, tight pools with a defined edge",
  grass="sparse, angular, spiky dark blue-green blades"),
 "c": dict(name="After the Squall", mood="a lush, wet, windswept yard: teal-green, glossy, fast weather",
  paint="Leaning waxy grass blades bent by wind, salmon flower buds, dark teal butterflies with turquoise wing bands (second butterfly: deep plum with turquoise bands). A fork-tailed swallow. Tumbling fresh green leaves. Transparent blue-grey rain RIBBONS (long sheets made of fine bright streaks) and flat low fan-shaped splashes. Puddles with mossy islands, fireflies as softly pulsing yellow-green dots, glows with peach cores and amber falloff.",
  light="peach and amber: windows #FEE3AE, lamps #FFC77D, harvester #FFAB5E, ground pool #D6A267; medium soft halos, LONG stretched pools as if reflected on wet grass",
  grass="dense, glossy, leaning teal-green clumps, waxy highlights"),
 "d": dict(name="Copper Moon", mood="a quiet violet meadow under a copper moon: autumnal, warm brass against violet, open and calm",
  paint="Olive grass blades, oat seedheads and mauve asters. Copper butterflies with dark wing rims (second butterfly: mauve with dark rims). A small brown bird with a cream belly. Tumbling leaves with rust and gold faces. Rounded clear rain drops, forked two-droplet splashes, umber puddles with broken lavender highlights, faint amber firefly pulses, brass glows with controlled edges.",
  light="brass and copper: windows #FFE8AD, lamps #FF9F54, harvester #F5D982, ground pool #B96F46; crisp lamp cores with medium 6-8 px halos and LOW WIDE ground pools",
  grass="small meadow clusters, olive and ochre, with oat seedheads"),
}

HEAD = """Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images are REAL screenshots of our game "Backyard Monsters Revamped" in its MODERN look: ref-yard-full.png / ref-yard-zoom.png (the player's yard: stylised clean 3D-rendered buildings on a painted green grass ground, camera from the front about 35-40 degrees above, warm key light from the UPPER LEFT) and ref-modern-all.png (the Modern building renders). We are adding small ambient sprites that will be laid ON this grass and among these buildings, so they must look made by the same artists: clean stylised 3D-render / premium painted look, crisp silhouettes, no outlines, soft ambient occlusion, light from the upper left, readable at a tiny in-game size (chunky, few big shapes; no thin noisy detail).

This sheet is for look concept "{name}": {mood}.
"""

SOLID = HEAD + """
Make a SHEET of small ambient sprites. Canvas 1536x1024 split into 6 columns x 4 rows of equal 256x256 cells. One item centred in each cell, filling about 60% of the cell, generous margins, nothing touching a cell edge:
Look of the items: {paint}
Grass and flowers: {grass}; each clump grows from one small point at its BOTTOM CENTRE (so code can sway it from the root), upright, seen from the yard camera (front, 35-40 degrees above).
- Row 1: col 1 grass tuft (short), col 2 grass tuft (taller), col 3 grass clump (low and wide), col 4 flower clump, col 5 second flower clump (another flower), col 6 seedhead / bud clump.
- Row 2: butterfly 1 seen from above-front as it flies: col 1 wings fully OPEN flat, col 2 wings HALF raised (V shape), col 3 wings CLOSED up together (edge-on, thin); then butterfly 2 (other colour) in the same three poses in cols 4, 5, 6. Same body size in all six.
- Row 3: the bird seen from ABOVE as it flies over (back and top of the wings visible), all four the same size and facing right: col 1 wings UP, col 2 wings LEVEL spread, col 3 wings DOWN, col 4 GLIDING wings swept back; col 5 a fallen leaf flat, col 6 a second leaf tumbling (curled, seen edge-on).
- Row 4: col 1 a third leaf; cols 2-3 a rain PUDDLE lying flat on the ground seen from the yard camera (wide irregular flat shape about 2:1, water reflecting the sky with a bright rim highlight) - col 2 full wet puddle, col 3 a second puddle shape; col 4 the same kind of puddle DRYING (broken into a few small shallow patches); col 5 a grass tuft bent by wind; col 6 a small flower clump.

No ground, no grass base, no soil patch under the plants, no shadows painted under anything (the game adds its own shadow), no outlines, no faces or eyes, no text.
The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no drop shadows.
Save the final PNG as sheet.png in the current working directory.
"""

GLOW = HEAD + """
Make a SHEET of LIGHT and WEATHER sprites painted as emitted light on pure black: everything here will be drawn ADDITIVELY over the game (black = invisible, brighter = more light), so paint only the light/water/mask itself, no objects, no lamp posts, no windows frames, no ground. Canvas 1536x1024 split into 6 columns x 4 rows of equal 256x256 cells (row 4 is three wide 512x256 cells). One item centred per cell with generous margins, every glow fading fully to black well before the cell edge:
Light style: {light}.
Other details: {paint}
- Row 1: col 1 WINDOW GLOW (light from a small lit building window pane: a warm lit rectangle seen at 45 degrees with its glow spilling out), col 2 LAMP GLOW (round lantern light: bright core and halo), col 3 HARVESTER GLOW (a tall soft glow rising upward like light spilling up the side of a working machine), col 4 GROUND LIGHT POOL (warm light lying flat on the grass seen from the yard camera: a wide flat ellipse about 2.2:1), col 5 a smaller ground light pool, col 6 FIREFLY bright frame (small glowing dot with its glow).
- Row 2: col 1 FIREFLY dim frame (same, fainter), col 2 RAIN DROP streak (falling, slightly slanted down-left to down-right, tapered), col 3 a second rain streak variant, cols 4-6 a raindrop SPLASH on the ground in three frames (impact, crown up, fading droplets), seen from the yard camera, white/silver water.
- Row 3: col 1 SPLASH last frame (tiny fading ring), col 2 a puddle RIPPLE RING (thin ring lying flat on the ground, ellipse 2:1), col 3 SNOWFLAKE (soft), col 4 a second snowflake, col 5 a WIND GUST STREAK (a long soft pale band of light that sweeps across the grass, elongated horizontally, very soft edges), col 6 WATER GLINTS (a small cluster of bright sparkle highlights for a wet puddle surface).
- Row 4 (three wide cells 512x256): CLOUD SHADOW MASKS painted as soft pure WHITE cloud-shaped blobs (top-down cloud silhouettes with soft feathered edges, flattened about 2:1 for the ground), three different shapes.

The whole sheet on a flat solid pure black (#000000) background, no grid lines, no text, no labels, no frame.
Save the final PNG as sheet.png in the current working directory.
"""

for t, d in TAKES.items():
    for kind, tpl in (("m", SOLID), ("g", GLOW)):
        job = f"{t}-{kind}1"
        os.makedirs(job, exist_ok=True)
        with open(f"{job}/prompt.txt", "w") as f:
            f.write(tpl.format(**d))
print("ok")
