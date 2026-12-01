# Lab-ability effects pilot (Fink, Bandito): the Codex sol prompts

Art direction: neon (Antigravity, gemini-4-neon-high), three takes: A Razor & Gore, B Vicious Kinetic, C Savage Sculpted; the motion and colours it set are in `web/src/game/attack/labFx/labFxTakes.ts`.
Painted by Codex with the sol model (`codex exec -m gpt-6.1-sol`), one call per job below, 7 in all, every one kept. The sheets (`<job>/sheet.png`) are not kept in git (art-samples/.gitignore); `build_atlas.py` cuts them into `server/public/assets/fx/labfx/<take>.<look>.webp`. Light sheets (white on black) are shared by both looks; solid sheets have a Modern and a Classic painting.

## a-light

Refs: frostbake krampus-neon.modern + ability-fx.modern sheets.

```
Generate an image using your image generation tool (one image only, 1024x1024, square). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of 4 separate LIGHT effect pieces for the browser game Backyard Monsters Revamped, in a grid of 2 columns x 2 rows. The background of the WHOLE image is flat PURE BLACK (#000000), no gradient, no stars, no texture. The pieces are painted in WHITE and light silver-grey only (no colour at all), because the game tints them in code and lays them over the yard in added light, so black means fully see-through. Match the white slash, swirl and spark pieces in the attached reference sheets (soft painted greyscale effect pieces). Menacing, premium painted effect art: sharp, aggressive brushwork, no vector outlines, no stickers, no cute shapes.

Row 1:
1. A fierce curved serrated mantis SCYTHE SLASH arc: a crescent of white light, thick in the middle, tapering to needle-sharp points at both ends, its inner edge serrated like a blade.
2. A jagged predatory X-shaped CLAW TEAR impact flash: two crossing torn slash marks with a bright core where they cross and ragged spiky edges.
Row 2:
3. A thick turbulent crescent WHIRLWIND BLADE slash: a heavy curved wind blade with frayed, torn wind wisps trailing off its back edge.
4. A tight radial burst of sharp needle-like IMPACT SPARKS flying out from a small bright centre.

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```

## a-solid-m

Refs: ability-fx.modern sheet, Fink and Bandito portraits.

```
Generate an image using your image generation tool (one image only, 1024x1024, square). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of 4 separate game effect pieces for the browser game Backyard Monsters Revamped (Modern look), in a grid of 2 columns x 2 rows. The background of the WHOLE image is flat pure magenta (#FF00FF), no gradient, no texture, no shadow on it.

Style: the game's MODERN look (see the reference effect sheet and the two monster portraits): crisp stylised 3D-rendered painted pieces, rich saturation, warm key light from the upper left, glossy highlights on wet parts, readable shadows. Menacing cartoon violence, premium; no outlines, no white borders, no sticker look, no cute shapes, no ground and no cast shadow under the pieces. Every piece must read clearly when shrunk to 20-60 pixels.

Row 1:
1. A vicious SPLATTER of glossy cyan-teal ichor with a few pink-magenta serrated chitin shards flying in it.
2. A cluster of three flying glossy CRIMSON GORE droplets of different sizes with a few tiny bone splinters.
Row 2:
3. A sweeping TRIPLE CLAW RAKE: three curved bone-ivory claw streaks side by side, streaked with dark crimson blood and with violet spine tips.
4. A ragged clump of kicked-up dark brown EARTH and dusty olive-grey battle grit (a burst of dirt chunks and dust, not a cloud).

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```

## a-solid-c

Refs: its Modern sheet (a-solid-m), ability-fx.classic, krampus-neon.classic.

```
Generate an image using your image generation tool (one image only, 1024x1024, square). Save the final PNG as sheet.png in the current working directory.

Repaint the attached Modern effect sheet (modern-sheet.png: 4 pieces in a 2 columns x 2 rows grid on magenta) for the CLASSIC look of Backyard Monsters (the 2009 Flash game). Keep the exact same layout, the same 4 pieces in the same cells, the same silhouettes and sizes, on flat pure magenta (#FF00FF), no gradient, no texture, no shadow on it.

Style: the original Flash game's effects, see the attached Classic reference sheets (real Classic effect pieces): small PRE-RENDERED 3D pieces like a late-2000s 3ds Max render shrunk to sprite size; soft grainy matte shading, one soft key light from the upper left, deep near-black shadow sides, dusty desaturated earthy colours, small soft highlights only on wet surfaces. Dark dried-burgundy blood, muted teal ichor, aged bone ivory, smoky khaki dirt. No outlines, no cel shading, no cartoon gloss, no glow halos, no ground and no cast shadow under the pieces.

Row 1: (1) a splatter of muted teal ichor with a few dusty plum chitin shards; (2) three flying dark-red gore droplets with tiny bone splinters.
Row 2: (3) a triple bone-ivory claw rake streaked with dark dried blood, dusty violet spine tips; (4) a ragged clump of kicked-up dark brown earth and khaki dust grit.

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames.
```

## b-light

Refs: frostbake krampus-neon.modern + ability-fx.modern sheets.

```
Generate an image using your image generation tool (one image only, 1536x1024, landscape). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of 6 separate LIGHT effect pieces for the browser game Backyard Monsters Revamped, in a grid of 3 columns x 2 rows. The background of the WHOLE image is flat PURE BLACK (#000000), no gradient, no stars, no texture. The pieces are painted in bright WHITE and silver-grey only (no colour at all), for additive blending: the game tints them in code, and black means fully see-through. Match the white swirls, torn rings and spiky bursts of the attached reference sheets. Aggressive, sharp, menacing painterly brushwork; no smooth geometric rings, no cartoon icons, no vector outlines.

Row 1:
1. A barbed, whip-like KINETIC STRIKE ARC, lying horizontally, tapered razor-thin at both ends, with small barbs along it.
2. A vicious jagged spiky IMPACT BURST shaped like snapping fangs (an upper and a lower row of light spikes closing on a bright core).
3. A tight directional SPRAY of sharp needle sparks, fanning out to the right from a point on the left.
Row 2:
4. An intense asymmetrical 4-point PREDATORY GLINT star with a hot core (one long spike, three shorter ones).
5. A heavy sweeping crescent TORNADO BLADE with ragged wind streaks trailing behind it.
6. A ragged, torn, asymmetric spinning WIND VORTEX RING with jagged gust tails, seen straight on (a full ring, empty black middle, never a smooth circle).

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```

## c-solid-m

Refs: chest-pound.modern sheet, Fink and Bandito portraits.

```
Generate an image using your image generation tool (one image only, 1536x1024, landscape). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of 6 separate game effect pieces for the browser game Backyard Monsters Revamped (Modern look), in a grid of 3 columns x 2 rows. The background of the WHOLE image is flat pure magenta (#FF00FF), no gradient, no texture, no shadow on it.

Style: sculpted, bevelled, painterly 3D pieces matching the attached Chest Pound effect sheet and the game's Modern look: menacing, premium, razor-sharp edges, rich colour, warm key light from the upper left. No outlines, no white borders, no sticker look, no ground and no cast shadow under the pieces. Every piece must read clearly when shrunk to 20-60 pixels.

Row 1:
1. Twin curved serrated teal-cyan MANTIS PINCERS clamping inward in an aggressive bite (two chitin blades facing each other, like jaws closing).
2. A faceted jagged IMPACT STARBURST of hot magenta and glowing amber crystal-like shards.
3. A broken cyan CHITIN SPIKE with a bright magenta venom drop on its tip.
Row 2:
4. A curved sculpted ivory-bone SABRE BLADE studded with purple monster spines along its back, its cutting edge streaked with blood.
5. A swirled gritty olive-bone TORNADO DUST billow (a curling puff of dust).
6. A cluster of dark shattered ROCK and TURF clods.

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```

## c-solid-c

Refs: its Modern sheet (c-solid-m), ability-fx.classic, krampus-neon.classic.

```
Generate an image using your image generation tool (one image only, 1536x1024, landscape). Save the final PNG as sheet.png in the current working directory.

Repaint the attached Modern effect sheet (modern-sheet.png: 6 pieces in a 3 columns x 2 rows grid on magenta) for the CLASSIC look of Backyard Monsters (the 2009 Flash game). Keep the exact same layout, the same 6 pieces in the same cells, the same silhouettes and sizes, on flat pure magenta (#FF00FF), no gradient, no texture, no shadow on it.

Style: the original Flash game's effects, see the attached Classic reference sheets (real Classic effect pieces): small PRE-RENDERED 3D pieces like a late-2000s 3ds Max render shrunk to sprite size; soft grainy matte shading, weathered surfaces, one soft key light from the upper left, deep near-black shadow creases, dusty desaturated colours. Desaturated teal chitin, dusty plum-rose and dull amber shards, aged ivory bone, dark crimson blood, smoky khaki dust, grey-brown rock with dull moss. No outlines, no cel shading, no cartoon gloss, no glow halos, no ground and no cast shadow under the pieces.

Row 1: (1) twin curved serrated teal chitin pincers clamping inward; (2) a faceted jagged impact starburst of dusty plum and dull amber shards; (3) a broken teal chitin spike with a dark plum venom drop.
Row 2: (4) a curved ivory-bone sabre blade with dusty purple spines and a dark blood-streaked edge; (5) a swirled gritty khaki tornado dust billow; (6) a cluster of dark shattered rock and turf clods.

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames.
```

## c-light

Refs: frostbake krampus-neon.modern sheet.

```
Generate an image using your image generation tool (one image only, 1024x1024, square). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of 3 separate LIGHT effect pieces for the browser game Backyard Monsters Revamped, in a grid of 2 columns x 2 rows (the bottom-right cell stays empty black). The background of the WHOLE image is flat PURE BLACK (#000000), no gradient, no stars, no texture. The pieces are painted in WHITE and silver-grey only (no colour at all), for additive blending: the game tints them in code, and black means fully see-through. Match the white pieces in the attached reference sheet; sharp, menacing painterly brushwork.

Row 1:
1. A razor-sharp jagged STARBURST impact core: a hot white centre with long uneven spikes.
2. A fast tapered COMET SLASH streak lying horizontally: bright round head on the right, long thin tail to the left.
Row 2:
3. A swirling turbulent TORNADO CORE VORTEX seen from above: a spiral of torn wind streaks round a bright centre.
4. (empty: pure black)

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```
