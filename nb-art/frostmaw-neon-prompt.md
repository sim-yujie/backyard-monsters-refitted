# Frostmaw poster: neon's one-poster test (14 Dec 2026)

Painted by neon (Antigravity, `gemini-4-neon`, effort high) through foreman (`foreman start neon-poster-r1 --model gemini-4-neon --effort high --write`).
neon has no image output of its own: it hands each picture to agy's built-in `image-generator` subagent, whose `generate_image` tool runs Google's image model `gemini-nano-banana-3` and saves JPGs in the conversation's artifact folder; neon then copied them (plain JPG to PNG, no edits) into `neon-art/takes/`.
One run, about 14 minutes: 15 `generate_image` calls, 11 pictures, 4 transient "HTTP 503: No capacity available for model gemini-nano-banana-3" errors (they worked when tried again). No quota message.

In the game: take 1 of each look (`modern-1.png`, `classic-1.png`), resized to 720x960 (the Brukkarg poster's size) as `web/public/noticeboard/poster-frostmaw-<look>.webp` (ffmpeg libwebp, quality 82).
Reference sheets (real game art only): `neon-art/refs/` (Frostmaw's tribe portraits in both looks, his yard's towers/portal/shrine in both looks, the Brukkarg posters as format reference).

## 1. The contract given to neon (verbatim)

    # Contract: paint the Frostmaw event poster (Modern + Classic), 3 takes per look
    
    ## Goal
    
    Paint a portrait EVENT POSTER for the game Backyard Monsters Revamped announcing the winter event
    **Frostmaw** (an ice shaman's raids on your yard; his frozen yard can be attacked back). The poster
    hangs pinned on a wooden notice board in the game and opens big when tapped. Owner's bar: "It's a
    game. Make it immersive." It must look like real painted key art from an image model.
    
    You paint it with your IMAGE GENERATION tool (the `generate_image` tool / the built-in
    `image-generator` subagent). You are the painter and art director: write strong prompts, attach
    the reference images below to the generation, look at every result yourself, and regenerate a
    take when it is off-model or broken (bad hands/claws, wrong creature, garbled text, frame painted).
    
    Done when these 8 PNG files exist in `neon-art/takes/` (relative to the worktree root), each a
    real output of your image generation tool, portrait 3:4 (e.g. 768x1024 or larger at 3:4):
    
    - `modern-1.png`, `modern-2.png`, `modern-3.png`: Modern look, NO text at all (3 different takes:
      vary pose, camera and scene so the owner gets a real choice).
    - `classic-1.png`, `classic-2.png`, `classic-3.png`: Classic look, NO text at all (3 different takes).
    - `modern-lettered.png`, `classic-lettered.png`: one extra take per look with the single word
      "FROSTMAW" lettered in the top area as a carved-ice / frosted title. If the lettering comes out
      misspelled or garbled after 2 tries, save the best try anyway and say so.
    
    ## HARD RULES
    
    - Every picture must come straight from your image generation tool. NEVER draw, paint, composite,
      retouch, crop, resize or recolour pictures with Python, PIL, numpy, SVG, HTML canvas, ImageMagick,
      ffmpeg or any other code. The only allowed file operations are COPYING the generated files into
      `neon-art/takes/` (e.g. `cp` from your conversation's artifacts directory) and converting format
      to PNG if the tool saved another format (a plain format change, no edits).
    - If you have NO image generation tool, or it refuses / fails / reports a quota or limit, STOP at
      once: do not fall back to code-drawn art. Write the exact tool name you looked for and the exact
      error or quota message in the hand-off.
    - Write only inside `neon-art/takes/`. Do not edit any other file in the repo. Do not commit.
    
    ## The subject (do NOT invent a different-looking Frostmaw)
    
    Frostmaw is EXACTLY the creature in `neon-art/refs/frostmaw-both.png` (LEFT = Modern look, RIGHT =
    Classic look): a tall hunched shaman wrapped in a shaggy, tattered BROWN FUR cloak with a deep
    hood; his face is a bleached RAM'S SKULL with two big curled tan ram horns, glowing ICE-BLUE eyes
    in the sockets; grey-blue clawed hands with long dark claws tipped with ice; a gnarled dark-wood
    STAFF bound with leather straps, topped by a big pale-blue ICE CRYSTAL; a bone-and-tooth necklace
    with small skull and blue crystal charms on leather cords; leather strap wrappings on the legs;
    grey-blue clawed feet. Keep these exactly: colours, horns, skull face, staff, necklace.
    
    His frozen yard (use for the background, as in `neon-art/refs/frostmaw-yard-modern.png` and
    `frostmaw-yard-classic.png`): the Frost Spire (dark stone base with ram horns and bones, a tall
    glowing blue ice crystal), the Aurora Beacon (green crystals in a horned wooden crown), the
    Icicle Lance tower (tall grey stone tower with blue ice bands), the Frost Portal (a blue ice
    cave mouth framed by a giant sabre-tooth skull), the skull shrine. Blue ice, snow, bones, horns.
    
    Scene idea (vary it per take): Frostmaw looms toward the viewer in a blizzard at night, staff
    raised, its ice crystal blazing, frost spreading from his claws; behind him his icy fortress
    (the towers above, the skull-framed portal glowing blue), aurora in the sky, snow whirling. He
    is the clear hero of the picture, big and centred. Menacing but fun (a game, not horror).
    
    ## Composition (all takes)
    
    - Portrait 3:4. Leave the TOP ~22% as calm background (sky, aurora, snowfall) with no important
      detail: the game prints the title there (except the lettered takes, which put "FROSTMAW" there).
    - The bottom ~14% fairly calm and darker (snow, ice), for a progress line and a button the game
      prints over it.
    - The main subject big and centred in the middle.
    - No border, no frame, no paper edges, no pins painted (the game adds the board, frame and pins).
    - No text, letters, numbers, logos, signatures or watermarks anywhere (except "FROSTMAW" in the two
      lettered takes).
    
    ## The two looks
    
    `neon-art/refs/format-poster-modern.png` and `format-poster-classic.png` are the game's existing
    painted posters for ANOTHER event (Brukkarg War). Use them ONLY to match the finish, the
    framing (calm top, subject big in the middle, darker bottom), the level of polish and how
    the two looks differ. Do NOT copy their creature, swamp, colours or monsters.
    
    MODERN (takes modern-*): the Modern look of Backyard Monsters Revamped, matching
    `frostmaw-both.png` LEFT, `frostmaw-yard-modern.png`, `ref-modern-all.png` and
    `format-poster-modern.png`: a bold, clean, glossy stylised painting with crisp edges, rich (not
    neon) colour, a key light from the upper left plus a strong cold rim light, thin dark outlines on
    the creature, cartoon-fantasy like mobile strategy game key art. Readable medium shadows. Not
    photoreal, not grainy, no candy colours.
    
    CLASSIC (takes classic-*): the CLASSIC look, the 2009 Flash game Backyard Monsters, matching
    `frostmaw-both.png` RIGHT, `frostmaw-yard-classic.png`, `monsters-classic.png` and
    `format-poster-classic.png`: soft, slightly grainy pre-rendered late-2000s CG look, muted and
    dusty colours, overall DARKER (average brightness 35-50%), deep near-black shadow sides, soft key
    light from the upper left, no glossy mobile-game shine, NO outlines. It must look like promotional
    art made for the 2009 game.
    
    ## Read first
    
    The reference images in `neon-art/refs/` (look at each one before writing prompts):
    frostmaw-both.png, frostmaw-yard-modern.png, frostmaw-yard-classic.png, ref-modern-all.png,
    monsters-classic.png, format-poster-modern.png, format-poster-classic.png.
    Nothing else in the repo is needed. Do not read or search the rest of the repo.
    
    ## Scope
    
    - May change: `neon-art/takes/` (create it).
    - Must not change: everything else.
    - No tests, lint or typecheck apply (no code changes). Skip any independent review step.
    
    ## Hand-off
    
    1. Can you generate images? The exact tool name you used, where it saved the files, how many
       generation calls you made in total, and any refusal, limit or quota message (verbatim).
    2. Files: each file in `neon-art/takes/`, its pixel size, and the FULL prompt you gave the image
       tool for it (verbatim), plus which reference images you attached.
    3. Your art-director notes per take: what is right, what is off (claws/hands, horns, skull,
       staff, colours vs the reference, style drift from the look, any text that crept in), and
       your ranking per look (best first) with one line why.
    4. Lettered takes: is "FROSTMAW" spelled right and clean?

## 2. neon's prompts to the image tool (verbatim, from its hand-off)

#### Reference sets attached
- **Modern takes** (`modern-1.png`, `modern-2.png`, `modern-3.png`, `modern-lettered.png`):
  1. [frostmaw-both.png]
  2. [frostmaw-yard-modern.png]
  3. [format-poster-modern.png]
- **Classic takes** (`classic-1.png`, `classic-2.png`, `classic-3.png`, `classic-lettered.png`):
  1. [frostmaw-both.png]
  2. [frostmaw-yard-classic.png]
  3. [format-poster-classic.png]

#### Per-file manifest & verbatim prompts

1. **[modern-1.png]** — `864x1152` (source: `modern_1_1797255832650.jpg`)
   - **Attached refs:** Modern reference set above (`frostmaw-both.png`, `frostmaw-yard-modern.png`, `format-poster-modern.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 game event key-art poster for Backyard Monsters Revamped, painted in the bold, clean, glossy stylized cartoon-fantasy Modern art style of the LEFT figure in frostmaw-both.png and the rendering finish of format-poster-modern.png (do NOT include the swamp giant or little monsters from format-poster-modern.png). Center hero: Frostmaw, matching the LEFT figure in frostmaw-both.png exactly—a tall hunched shaman in a shaggy, tattered brown fur cloak with a deep jagged hood; a bleached tan ram's skull face with glowing ice-blue eyes and two large curled ridged tan ram horns; a bone-and-tooth necklace with a small skull charm and three dangling blue ice-crystal charms on crisscrossed leather cords; tan leather strap wrappings on his legs and grey-blue clawed feet. Low-angle hero shot looking slightly up: Frostmaw looms menacingly yet playfully forward through a snowy midnight blizzard, his grey-blue right clawed hand raising his gnarled dark-wood leather-wrapped staff high so its large faceted pale-blue ice crystal blazes with frost light, while his grey-blue four-fingered left hand with long dark ice-tipped claws reaches toward the viewer as icy mist curls from his fingertips. Behind him in the frozen yard (matching frostmaw-yard-modern.png): the glowing blue Frost Spire and tall stone Icicle Lance tower with blue ice bands on the left, and the giant sabre-tooth skull Frost Portal glowing blue from its cave mouth beside the horned Aurora Beacon with emerald-green crystals on the right. Composition: leave the top 22% as calm, uncluttered deep midnight-blue night sky with soft green-teal aurora ribbons and light falling snow (space reserved for a game title); keep Frostmaw big and centered in the middle; keep the bottom 14% calm and darker shadowed snow and cracked dark blue ice. Lighting: warm-cool balanced key light from upper left plus strong cold pale-blue rim light, crisp edges, thin dark ink outlines on Frostmaw, rich (not neon) colors, readable medium shadows, polished mobile strategy game key art. Full-bleed edge-to-edge painting with NO frame, NO border, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

2. **[modern-2.png]** — `864x1152` (source: `modern_2_v2_1797256044245.jpg`)
   - **Attached refs:** Modern reference set above (`frostmaw-both.png`, `frostmaw-yard-modern.png`, `format-poster-modern.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 game event key-art poster for Backyard Monsters Revamped, painted in the bold, clean, glossy stylized cartoon-fantasy Modern art style of the LEFT figure in frostmaw-both.png and the rendering finish of format-poster-modern.png (do NOT copy any creatures, moss, or swamp from format-poster-modern.png). IMPORTANT: Do NOT copy the static front-facing standing pose or flat ice pedestal from frostmaw-both.png—paint Frostmaw in a completely new dynamic three-quarter action pose with a closer camera. Center hero: Frostmaw, matching the exact character design of the LEFT figure in frostmaw-both.png—hunched ice shaman in a shaggy tattered brown fur cloak with a deep jagged hood; bleached tan ram's skull face with fierce glowing ice-blue eyes and two large curled ridged tan ram horns; crisscrossed leather cords on his chest with curved white fangs, a small central skull charm, and three dangling pale-blue ice crystals; tan leather-wrapped forearms and legs. Dramatic knees-up three-quarter action shot (closer camera, Frostmaw huge and imposing in the center): Frostmaw lunges forward at a dynamic three-quarter angle through a roaring midnight snowstorm, hunched low and leaning toward the viewer; his tattered brown fur cloak and bone-crystal charms whip dramatically to the side in the gale; his grey-blue right hand thrusts his gnarled dark-wood leather-wrapped staff diagonally forward across the lower-left as its large faceted pale-blue ice crystal erupts in a dazzling burst of icy energy and flying frost shards, while his grey-blue four-fingered left hand with long dark ice-tipped claws slashes outward on the right summoning swirling wind and jagged ice spikes. Behind him in deep dramatic perspective (matching frostmaw-yard-modern.png): the giant sabre-tooth skull Frost Portal looms huge and glowing icy blue on the snowy slope behind his shoulder, with the glowing blue Frost Spire, horned emerald-green Aurora Beacon, and tall grey stone Icicle Lance tower rising in the blowing blizzard further back. Composition: keep Frostmaw's head, horns, and staff completely below the top 22% so the top 22% is calm, uncluttered dark midnight-blue sky with soft green-teal aurora ribbons and drifting snow; keep the bottom 14% darker, calm shadowed snowdrift and deep blue glacial ice. Lighting: dramatic upper-left key light plus vivid cold icy rim light along his fur and horns, crisp clean edges, thin dark ink outlines on Frostmaw, rich (not neon) colors, readable medium shadows, menacing yet fun mobile strategy game key art. Full-bleed edge-to-edge painting with NO frame, NO border, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

3. **[modern-3.png]** — `864x1152` (source: `modern_3_1797255953357.jpg`)
   - **Attached refs:** Modern reference set above (`frostmaw-both.png`, `frostmaw-yard-modern.png`, `format-poster-modern.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 game event key-art poster for Backyard Monsters Revamped, painted in the bold, clean, glossy stylized cartoon-fantasy Modern art style of the LEFT figure in frostmaw-both.png and the rendering finish of format-poster-modern.png (do NOT copy any creatures, moss, or swamp from format-poster-modern.png). Center hero: Frostmaw, matching the LEFT figure in frostmaw-both.png exactly—a tall hunched shaman wrapped in a shaggy tattered brown fur cloak with a deep jagged hood; bleached bone ram's skull face with piercing glowing ice-blue eyes and two huge curled ridged tan ram horns; bone-and-tooth necklace with a small hanging skull and three blue ice-crystal charms on leather cords; leather-wrapped legs and grey-blue clawed feet. Commanding low-angle heroic vista: Frostmaw stands proudly atop a jagged dark ice ridge in the center, gripping his gnarled dark-wood leather-wrapped staff topped with its blazing faceted pale-blue ice crystal firmly at shoulder height on his right side (kept below the top 22% of the frame), while his grey-blue four-fingered left hand with long dark ice-tipped claws reaches down and outward as sharp frost spreads across the dark icy rock beneath his clawed feet. Behind him on snowy bluffs spreads a dramatic panorama of his frozen yard (matching frostmaw-yard-modern.png): the glowing blue Frost Spire and horned Aurora Beacon with glowing emerald-green crystals on the left ridge, and the tall stone Icicle Lance tower and giant sabre-tooth skull Frost Portal glowing icy blue on the right, with whirling snow blowing through the dark night valley. Composition: keep Frostmaw's hood, horns, and staff completely below the top 22% so the top 22% is pure, calm, uncluttered deep dark indigo night sky with gentle aurora curtains and light snowfall; keep Frostmaw big and centered in the middle; keep the bottom 14% calm and darker shadowed snow and blue-grey ice. Lighting: crisp upper-left key light and dramatic cold icy rim light, clean glossy stylized painting with thin dark ink outlines on Frostmaw, rich (not neon) colors, readable medium shadows, menacing yet fun strategy game key art. Full-bleed edge-to-edge artwork with NO border, NO frame, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

4. **[classic-1.png]** — `864x1152` (source: `classic_1_1797256123535.jpg`)
   - **Attached refs:** Classic reference set above (`frostmaw-both.png`, `frostmaw-yard-classic.png`, `format-poster-classic.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 promotional key-art poster made for the 2009 Flash game Backyard Monsters, rendered in the CLASSIC art style matching the RIGHT figure in frostmaw-both.png and the dark, soft, slightly grainy late-2000s pre-rendered CG finish of format-poster-classic.png (do NOT copy any swamp giant, moss, or little monsters from format-poster-classic.png). CRITICAL STYLE: soft, slightly grainy pre-rendered late-2000s CG look, muted and dusty colors, overall DARKER mood (average brightness 35-50%), deep near-black shadow sides, soft diffused key light from the upper left, NO glossy modern mobile-game shine, and strictly NO dark ink outlines or cartoon line art anywhere. IMPORTANT: Do NOT copy the flat ice pedestal or exact static sprite pose from frostmaw-both.png. Center hero: Frostmaw, matching the RIGHT figure in frostmaw-both.png exactly—a tall hunched shaman wrapped in a shaggy, finely textured tattered dusty-brown fur cloak with a deep jagged hood; a weathered bleached ram's skull face with glowing pale ice-blue eyes and two large curled ridged tan ram horns; crisscrossed leather cords across his chest with curved teeth, a small hanging skull charm, and three dangling dusty pale-blue ice-crystal charms; tan leather strap leg wrappings and grey-blue clawed feet. Low-angle moody hero shot: Frostmaw looms ominously yet playfully forward on dark rocky frozen ground in a dark snowy midnight blizzard, raising his gnarled dark-wood leather-wrapped staff slightly forward-left with his grey-blue right clawed hand so its large faceted pale frosty-blue crystal casts a cold dusty glow (kept below the top 22% of the frame), while his grey-blue four-fingered left hand with long dark ice-tipped claws reaches forward toward the viewer as misty cold vapor drifts from his claws. Behind him in deep dark snow (matching frostmaw-yard-classic.png): the muted blue Frost Spire and tall dark-stone Icicle Lance tower on the left, and the giant sabre-tooth skull Frost Portal glowing dimly ice-blue beside the horned Aurora Beacon with muted dusty-green crystals on the right. Composition: keep Frostmaw's hood, horns, and staff completely below the top 22% so the top 22% is very dark, calm, uncluttered near-black indigo night sky with faint muted aurora haze and light snowfall; keep Frostmaw big and centered in the middle; keep the bottom 14% very dark, calm shadowed snow and near-black ice. Full-bleed edge-to-edge promotional CG art with NO border, NO frame, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

5. **[classic-2.png]** — `864x1152` (source: `classic_2_1797256176267.jpg`)
   - **Attached refs:** Classic reference set above (`frostmaw-both.png`, `frostmaw-yard-classic.png`, `format-poster-classic.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 promotional key-art poster for the 2009 Flash game Backyard Monsters, rendered as soft, slightly grainy late-2000s pre-rendered 3D CGI promotional art matching the RIGHT figure in frostmaw-both.png and the dark, matte, atmospheric 2009 CG finish of format-poster-classic.png (do NOT include any creatures, wood giant, moss, or swamp from format-poster-classic.png). CRITICAL CLASSIC STYLE: authentic 2009 pre-rendered CG look with soft volumetric 3D shading, finely textured matte fur and weathered bone, muted and dusty desaturated colors, overall DARKER moody exposure (average brightness 35-50%), deep near-black shadow sides and ambient occlusion, soft diffused key light from the upper left, subtle filmic grain, NO glossy modern mobile-game shine, and 100% LINELESS forms with strictly NO black ink outlines or comic line art anywhere. IMPORTANT: Do NOT copy the static front-facing standing pose or flat ice pedestal from frostmaw-both.png—render Frostmaw in a completely NEW dynamic three-quarter action pose with a closer camera. Center hero: Frostmaw, matching the RIGHT figure in frostmaw-both.png exactly—hunched ice shaman in a shaggy, finely stranded tattered dusty-brown fur cloak with a deep jagged hood; weathered bleached ram's skull face with glowing pale ice-blue eyes recessed in deep dark sockets and two big curled ridged tan ram horns; crisscrossed leather cords across his chest with curved white fangs, a small central skull charm, and three dangling dusty pale-blue ice crystals; tan leather-wrapped forearms and legs. Dynamic knees-up three-quarter action shot: Frostmaw lunges fiercely forward through a dark howling midnight blizzard, leaning low toward the viewer with his tattered brown fur cloak billowing to the left in the icy gale; his grey-blue right clawed hand drives his gnarled dark-wood leather-wrapped staff diagonally forward-down into the dark snowy foreground as its large faceted pale frosty-blue crystal casts a cold dim glow and frosty mist across the ice, while his grey-blue four-fingered left hand with long dark ice-tipped claws slashes outward on the right conjuring swirling sleet and jagged ice shards. Behind him in deep snowy twilight fog (matching frostmaw-yard-classic.png): the giant sabre-tooth skull Frost Portal dimly glowing pale blue looms on a dark snow slope on the left, while the muted Frost Spire, dusty emerald-green Aurora Beacon, and dark stone Icicle Lance tower rise dimly through blowing snow on the right. Composition: keep Frostmaw's hood, horns, and all buildings completely below the top 22% so the top 22% is very dark, calm, uncluttered near-black slate night sky with faint muted aurora haze and subtle falling snow; keep Frostmaw huge and centered in the middle; keep the bottom 14% very dark near-black shadowed snow and frozen rock. Full-bleed edge-to-edge 2009 CG artwork with NO frame, NO border, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

6. **[classic-3.png]** — `864x1152` (source: `classic_3_1797256304406.jpg`)
   - **Attached refs:** Classic reference set above (`frostmaw-both.png`, `frostmaw-yard-classic.png`, `format-poster-classic.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 promotional key-art poster for the 2009 Flash game Backyard Monsters, rendered as soft, slightly grainy late-2000s pre-rendered 3D CGI promotional art matching the RIGHT figure in frostmaw-both.png and the dark, matte, atmospheric 2009 CG finish of format-poster-classic.png (do NOT copy any swamp giant, wood monster, moss, or little monsters from format-poster-classic.png). CRITICAL CLASSIC STYLE: authentic 2009 pre-rendered 3D CG look with soft volumetric shading, finely textured matte fur and weathered bone, muted and dusty desaturated colors, overall DARKER moody exposure (average brightness 35-50%), deep near-black shadow sides and ambient occlusion, soft diffused key light from the upper left, subtle filmic grain, NO glossy modern mobile-game shine, and 100% LINELESS forms with strictly NO black ink outlines or comic line art anywhere. IMPORTANT: Do NOT copy the static front-facing standing pose or flat ice pedestal from frostmaw-both.png. Center hero: Frostmaw, matching the RIGHT figure in frostmaw-both.png exactly—hunched ice shaman fully draped in his shaggy, finely stranded tattered dusty-brown fur cloak with a deep jagged hood covering his shoulders and torso; weathered bleached ram's skull face with glowing pale ice-blue eyes recessed in deep dark sockets and two big curled ridged tan ram horns; crisscrossed leather cords across his chest with curved white fangs, a small central skull charm, and three dangling dusty pale-blue ice crystals; tan leather-wrapped wrists and legs, grey-blue four-fingered clawed hands with long dark ice-tipped claws. Dramatic low-angle heroic vista looking up from a dark snowy cliffside: Frostmaw towers menacingly yet playfully at a slight three-quarter angle atop a jagged dark snow-covered rocky ledge, gripping his gnarled dark-wood leather-wrapped staff with his right clawed hand planted firmly against the rocky ridge so its faceted pale frosty-blue crystal glows softly beside his shoulder (kept well below the top 22%), while his left four-fingered grey-blue clawed hand lifts forward at chest height conjuring a swirling orb of cold mist and drifting snowflakes. Spread across the dark snowy valley far below and behind him (matching frostmaw-yard-classic.png): the giant sabre-tooth skull Frost Portal dimly glowing pale blue and the ram-skull ice shrine on the right, and the muted Frost Spire, dusty emerald-green Aurora Beacon, and tall grey stone Icicle Lance tower rising from icy crags on the left. Composition: keep Frostmaw's hood, horns, and staff completely below the top 22% so the top 22% is very dark, calm, uncluttered near-black indigo night sky with faint muted aurora haze and light snowfall; keep Frostmaw big and centered in the middle; keep the bottom 14% very dark near-black shadowed cliff rock and dark snow. Full-bleed edge-to-edge 2009 CG artwork with NO frame, NO border, NO paper edges, NO pins, and strictly NO text, NO letters, NO numbers, NO logos, NO signatures, and NO watermarks anywhere.

7. **[modern-lettered.png]** — `864x1152` (source: `modern_lettered_1797256393176.jpg`)
   - **Attached refs:** Modern reference set above (`frostmaw-both.png`, `frostmaw-yard-modern.png`, `format-poster-modern.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 game event key-art poster for Backyard Monsters Revamped, painted in the bold, clean, glossy stylized cartoon-fantasy Modern art style of the LEFT figure in frostmaw-both.png and the rendering finish of format-poster-modern.png (do NOT copy any creatures, moss, or swamp from format-poster-modern.png). TOP TITLE LETTERING: Centered cleanly across the top 20% over the calm dark midnight-blue aurora night sky, paint the single bold display word 'FROSTMAW' (spelled F-R-O-S-T-M-A-W, all uppercase, crisp, bold, chunky fantasy display lettering) sculpted out of jagged faceted pale-blue carved ice and frosted stone with crisp dark outlines, snowy frost caps along the top edges of the letters, and a subtle icy glow behind it. Strictly NO other words, NO subtitle, NO tagline, NO dates, NO numbers, NO logos, and NO watermarks anywhere else on the poster—ONLY the single word 'FROSTMAW'. Center hero (positioned cleanly below the 'FROSTMAW' title): Frostmaw, matching the LEFT figure in frostmaw-both.png exactly—a tall hunched ice shaman wrapped in a shaggy tattered brown fur cloak with a deep jagged hood; bleached tan ram's skull face with glowing ice-blue eyes and two large curled ridged tan ram horns; crisscrossed leather cords across his chest with curved white fangs, a small central skull charm, and three dangling pale-blue ice crystals; tan leather leg wrappings and grey-blue clawed feet. Dynamic heroic pose (do NOT copy the flat ice plinth from frostmaw-both.png): Frostmaw strides menacingly yet playfully forward across dark cracked ice in a snowy midnight blizzard, leaning slightly forward as his grey-blue right clawed hand holds his gnarled dark-wood leather-wrapped staff angled dynamically outward with its blazing faceted pale-blue ice crystal crackling with frosty sparks (kept below the 'FROSTMAW' title), while his grey-blue four-fingered left hand with long dark ice-tipped claws reaches forward conjuring swirling frost mist and shards. Behind him in his frozen yard (matching frostmaw-yard-modern.png): the glowing blue Frost Spire and tall stone Icicle Lance tower with blue ice bands on the left, and the giant sabre-tooth skull Frost Portal glowing icy blue beside the horned emerald-green Aurora Beacon on the right, under sweeping green-teal aurora ribbons and falling snow. Keep the bottom 14% calm and darker shadowed snow and cracked dark blue ice. Lighting: upper-left key light plus strong cold icy rim light, crisp clean edges, thin dark ink outlines on Frostmaw, rich (not neon) colors, readable medium shadows, polished mobile strategy game key art. Full-bleed edge-to-edge poster with NO border, NO frame, NO paper edges, and NO pins.

8. **[classic-lettered.png]** — `864x1152` (source: `classic_lettered_1797256446667.jpg`)
   - **Attached refs:** Classic reference set above (`frostmaw-both.png`, `frostmaw-yard-classic.png`, `format-poster-classic.png`)
   - **Verbatim prompt:**
     > Portrait 3:4 promotional key-art poster for the 2009 Flash game Backyard Monsters, rendered as soft, slightly grainy late-2000s pre-rendered 3D CGI promotional art matching the RIGHT figure in frostmaw-both.png and the dark, matte, atmospheric 2009 CG finish of format-poster-classic.png (do NOT copy any swamp giant, wood monster, moss, or little monsters from format-poster-classic.png). CRITICAL CLASSIC STYLE: authentic 2009 pre-rendered 3D CG look with soft volumetric shading, finely textured matte fur and weathered bone, muted and dusty desaturated colors, overall DARKER moody exposure (average brightness 35-50%), deep near-black shadow sides and ambient occlusion, soft diffused key light from the upper left, subtle filmic grain, NO glossy modern mobile-game shine, and 100% LINELESS forms with strictly NO black ink outlines or comic line art anywhere. TOP TITLE LETTERING: Centered cleanly across the top 20% over the very dark brooding near-black night sky and faint aurora haze, render the single bold 3D display word 'FROSTMAW' (spelled F-R-O-S-T-M-A-W, all uppercase, heavy chiseled late-2000s fantasy 3D title lettering) carved from frosted weathered blue-grey glacial ice and dark stone with powdery snow dusted along the top ridges, soft dusty pale-blue back-glow, NO cartoon outlines, and soft 2009 pre-rendered CG texture. Strictly NO other words, NO subtitle, NO tagline, NO dates, NO numbers, NO logos, and NO watermarks anywhere else on the poster—ONLY the single word 'FROSTMAW'. Center hero (positioned cleanly below the 'FROSTMAW' title): Frostmaw, matching the RIGHT figure in frostmaw-both.png exactly—tall hunched ice shaman wrapped in his shaggy, finely stranded tattered dusty-brown fur cloak with a deep jagged hood; weathered bleached ram's skull face with glowing pale ice-blue eyes recessed in deep dark sockets and two big curled ridged tan ram horns; crisscrossed leather cords across his chest with curved white fangs, a small central skull charm, and three dangling dusty pale-blue ice crystals; tan leather leg wrappings and grey-blue clawed feet. Dynamic moody heroic pose (do NOT copy the flat ice plinth from frostmaw-both.png): Frostmaw strides menacingly yet playfully forward on dark rocky snow-covered ground in a snowy midnight blizzard, leaning slightly forward as his grey-blue right clawed hand holds his gnarled dark-wood leather-wrapped staff angled dynamically outward so its large faceted pale frosty-blue crystal casts a cold dim glow (kept cleanly below the 'FROSTMAW' title), while his grey-blue four-fingered left hand with long dark ice-tipped claws reaches forward conjuring cold drifting frost vapor. Behind him in deep dark snow (matching frostmaw-yard-classic.png): the muted Frost Spire and tall dark-stone Icicle Lance tower on the left, and the giant sabre-tooth skull Frost Portal dimly glowing ice-blue beside the horned dusty-green Aurora Beacon on the right. Keep the bottom 14% very dark near-black shadowed snow and frozen rock. Full-bleed edge-to-edge 2009 CG poster with NO border, NO frame, NO paper edges, and NO pins.

