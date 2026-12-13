# Contract: art-direction critique of the Glimmer landmark decorations (advice only)

## Goal

You are the art director for Backyard Monsters Revamped, a browser remake of the 2009 Flash base-building game.
Its "Modern" look draws buildings and decorations as clean pre-rendered 3D (Blender, orthographic camera 30 degrees
up, sun from the upper left, no outlines). We are making premium "Glimmer" decorations: real landmarks built before
1900, modelled in Blender from OpenStreetMap footprints, in the same camera and light as the game's 3D buildings.

Give an art-direction critique and ranking of the set AS SEEN AT GAME SIZE. Advice only: do NOT edit, create or
delete any file. Put the whole answer in your hand-off.

Done when: your hand-off answers every numbered question below.

## Look at these pictures (open each with your image viewer; paths relative to the worktree root)

- art-samples/landmarks/sol/set.png : the whole round-2 set at game size (@2x pixels, as the game draws them
  on a hi-dpi screen), on the yard's grass colour, next to two REAL game assets at the same scale: the Taj Mahal
  Wonder (an existing premium decoration, footprint 70) and the Twig Snapper level 10 (a real 3D building).
  Footprint (yard units, square) in brackets.
- art-samples/landmarks/sol/close.png : the same renders at twice that size, for detail.
- art-samples/landmarks/sol/r1-candidates.png : round 1 (what the owner judged), for reference.
- art-samples/landmarks/sol/in-game-r2-modern.png : round 2's four IN landmarks bought and placed in a real yard (screen 1280x720 at 2x)
  (the game zoomed out a little), to see how they sit among the 3D buildings.

## What the owner said about round 1 (12 Dec)

- IN, finish fully: Colosseum, Stonehenge, St Basil's Cathedral, Angkor Wat.
  Angkor: wants taller, more prominent towers. St Basil's: the colourful onion domes must be crisp at game size.
- REDO, then the owner picks 2 of these 4: Leaning Tower of Pisa ("color looks odd and the top part doesn't really
  look detailed"), Parthenon ("color looks odd"), Himeji Castle ("doesn't look very detailed"), Temple of Heaven
  ("too simple, not detailed enough"). Round 2 (set.png) is our redo of those four.

## Questions (answer each; be concrete: name the part, the change, and a number where you can)

1. Rank all eight as game decorations (best first), one line each on why.
2. A common base for the set? Today each stands on its own ground (paved slab, lawn, rock, gravel, round lawn).
   Should the set share one plinth style (e.g. the same stone slab with a bevel), keep per-landmark grounds, or no
   slab at all (the yard's own grass)? Say which and why, for a premium set.
3. Footprint and height: the wide ones (Colosseum, Angkor) are at 90, Pisa at 40, the rest at 70. Next to the Taj
   Mahal (70) several look low and small. Give a footprint per landmark, and say which should be made taller than
   real (a height exaggeration factor per landmark, if any).
4. Lawn colour: the yard grass is about rgb(82,112,34). Pisa's square lawn and Stonehenge's round lawn are lighter
   and yellower. Should the lawns match the yard, be a bit lighter (to read as a kept lawn), or be replaced?
5. Per landmark, the fixes you would make, each marked HIGH (must fix before showing the owner), MEDIUM (should)
   or LOW (nice to have): shape, proportions, colour/material, detail density, readability at game size, anything
   that looks wrong or unlike the real building. Especially check the REDO four against the owner's comments, and
   Angkor's towers and St Basil's domes.
6. Anything about the set as a whole (lighting, saturation, contrast against the yard, consistency with the Taj
   Mahal and the 3D buildings).

## How to work

Read-only. Look at the pictures at full size and crop/zoom mentally where needed. No code, no file changes.

## Hand-off

Your answers to questions 1-6, in order, as plain text with the HIGH/MEDIUM/LOW marks.
