# Contract: Classic Goo icon touch-up (one painted image)

## Goal

Paint ONE image with your image generation tool: two takes of a touched-up CLASSIC-look Goo resource icon
for the browser game Backyard Monsters Revamped (a remake of the 2009 Flash game Backyard Monsters).
The owner already approved the current icon set (twigs, pebbles, putty, goo). Only one fault is left:
the Classic Goo loses its outline when it sits on the HUD's GREEN pill (#62c22a) at 16 px, especially
along the thin tail to the right. Fix ONLY that; keep everything else the same.

Done when: `art-samples/res-icons/r2-goo/sheet.png` exists (1536x1024 PNG) and you wrote
`art-samples/res-icons/r2-goo/notes.md` (3-6 lines: what you changed in each take).

## Read first (look at these pictures with your image viewer; paths relative to the worktree root)

- `art-samples/res-icons/r2-goo/current-classic-goo.png`: the approved Classic Goo cut-out. KEEP its shape
  (a smooth puddle, a rounded crest rising on the left, a tail running right), its camera, its light
  from the upper left and its soft airbrushed Flash finish.
- `art-samples/res-icons/r2-goo/current-classic-set.png`: the whole approved Classic set, so the goo stays
  one set with the twigs, pebbles and putty (same scale, softness, saturation).
- `art-samples/res-icons/r2-goo/ref-classic-ui.png`: real 2009 Flash popup art: the style to match.
- `art-samples/res-icons/r2-goo/problem-goo-on-green-pill.png`: the fault: the goo on its green pill at
  16, 24, 32 and 64 px tall; its lower and right edges melt into the pill.

## What to change

- Give the goo a clearly DARKER, deep forest/bottle-green shaded edge all round its lower half and along
  the whole tail (a soft hue-tinted dark rim, Flash style; NOT a black cartoon outline), so its silhouette
  stays readable on a #62c22a green background at 16 px.
- Make the tail a little THICKER and blunter at its tip so it does not thin out to nothing when small.
- Keep the top: the crest's bright body colour, its one soft bright reflection.
- Take 1 (left half): the minimum change described above.
- Take 2 (right half): the same, a step bolder: a slightly darker overall body under the highlight and a
  deeper rim, still clearly vivid slime green (not olive, not mustard, not yellow).

## Image rules

Canvas 1536x1024, split into 2 equal columns (768x1024 each). One goo icon centred in each column,
about 75% of the column width, generous margins, nothing touching an edge. Both takes the same size and
camera as the current icon. Flat solid magenta (#FF00FF) background, no grid lines, no text, no labels,
no frame, no ground, no cast shadow, no sparkles or glow. Save the PNG as
`art-samples/res-icons/r2-goo/sheet.png`.

## Scope

- May change: `art-samples/res-icons/r2-goo/` (new files only: sheet.png, notes.md).
- Must not change: every other path. Do not run tests, builds or git commands. Do not commit.

## Hand-off

Say where the sheet is and what each take changed.
