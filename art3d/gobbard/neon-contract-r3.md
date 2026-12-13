# Contract: Gobbard 3D, round 3 (small look fixes, smaller size, GAME sprite sheets)

## Goal

Round 2 (your run, see `art3d/gobbard/NOTES.md` and `art3d/gobbard/neon-out-r2.md`) built Gobbard level 1 with
`g_idle` / `g_walk` / `g_attack`. The owner reviewed it (13 Dec): **moves = OK** (do not change the animations
beyond what the fixes below need), **look = fix the small faults below**, **"It appears slightly bigger than the
other monsters? Make it smaller"**, and **next = put it in the game**. So this round:

1. Fix the five look faults below (ONE fix run, fix each properly, from the cause).
2. Make Gobbard smaller, to King Wormzer's size (numbers below).
3. Render GAME-READY sprite sheets in the exact layout the game's Modern Inferno monsters use (30 headings x 12
   rows, plus 8 idle-loop rows), Modern AND Classic, with a baked soft ground shadow like theirs.
4. Re-render the review deliverables at the new size.

Everything in `art3d/gobbard/neon-contract-r1.md` still holds (method, Blender/GPU lock rules, scope, do-nots,
hand-off format); read it again first, plus `neon-contract-r2.md` for what round 2 fixed (keep those fixes).

## Look faults to fix (compare with `refs/concept/gobbard-t3-full.png`; round 2 view: `desk/r2-vs-concept.png`)

1. **Pouch too small.** The concept's throat pouch is HUGE: it bulges forward and down from under the jaw almost to
   the ground, about as tall as the body from chin to belly and about 40-45% of the body length, the dominant
   shape from the front-left. Round 2's pouch is clearly smaller. Make it bigger (rest size, and keep the idle pulse
   and the attack swell on top of the new size), smooth and round, with no clipping into the front legs, the jaw or
   the ground at any frame (check idle peak swell and attack swell), and no stretched texture.
2. **Pouch veins and magma-blob cracks look like a regular cell grid** (the Voronoi pattern reads as tiles/a
   honeycomb). Make them natural, lightning-like: irregular branching crack lines that fork and taper, of varying
   thickness, with uneven spacing, a few big main veins branching into thin ones, like the concept pouch and the
   concept blob. No even-sized polygon cells anywhere on the pouch or the blob. (Shell lava cracks are fine.)
3. **Shoulder and leg warts are silver-grey/metallic.** Make them dark brown (concept: dark brown to near-black
   brown bumps, about #3a2418-#5a3a22, matte, no grey/silver sheen, no bright specular).
4. **Skin is orange-red; it must be ochre** like the concept: golden ochre / mustard-brown, lit about #d08a30,
   mid about #a8681e, shade about #5a3415 (sampled from the concept body and legs). Head, brow, legs and flanks.
   Keep the lip rim fleshy red-orange and the pouch orange-yellow; only the skin moves toward ochre.
5. **Mouth interior is pink.** Make the inside of the mouth charred and dark (dark brown-black to deep dark red),
   with at most the deep orange glow far back in the throat. No pink or pale flesh visible when the mouth opens
   (idle gulp, attack spit). The lip rim and teeth stay as they are.

Keep everything that is fine: head clear of the shell, golden eye, the legs (constant length), feet planted, all
three loops (seamless), the shell, the Classic shading approach, the separate `g_blob`.

## Smaller (owner: "make it smaller")

Measured with `python3 scripts/measure_size.py` (body = alpha > 128, the Inferno sheets' baked shadows stay
below that; 1x pixels; mean over all 30 headings):

| Monster | front-left box | largest box | mean body area |
|---|---|---|---|
| Grokus | 32.0 x 31.8 | 35.0 x 33.5 | 602 px |
| Sabnox | 28.2 x 24.0 | 37.8 x 28.5 | 291 px |
| King Wormzer | 35.2 x 29.0 | 38.2 x 32.5 | 569 px |
| Gobbard round 2 (k 47.6) | 45.5 x 38.5 | 48.8 x 42.2 | 1080 px |

Target for Gobbard's idle stand (row 0 of the new game sheet), measured the same way
(`python3 scripts/measure_size.py sheets/game/gobbard-anim@4x.png <cellW> <cellH> 30 0`):
**mean body area 540-600 px (King Wormzer 569), front-left box no bigger than 35.5 x 30, largest box no bigger
than 38 x 33.5.** Expect `k_px_per_unit_1x` about 34-35.5 (round 2: 47.6 x ~0.73), but the bigger pouch adds area,
so set the scale by measuring, not by the estimate. Use the same scale for every render of this round (game
sheets, blob, stills, turnaround, frames, mp4s) and record it in `work/render_layout.json`.

## Game sprite sheets (new main deliverable)

The game's Modern Inferno monsters (`server/public/assets/monsters/grokus-anim@4x.png`, `sabnox-anim@4x.png`,
`kingwormzer-anim@4x.png`; layout in `web/src/game/attack/monsterSprites.ts`, `REPAINT_LAYOUTS`, Grokus/Sabnox/King
Wormzer entries) use this layout; Gobbard must use it exactly:

- **30 heading columns.** Column `c` shows the monster FACING screen angle `12*c` degrees, measured on screen with
  y pointing down: column 0 faces screen-right, column 7-8 faces the viewer (down the screen), column 15 faces
  screen-left, column 22-23 faces away (up the screen); columns run clockwise on screen. In your round 2 rig
  convention (`turnDeg(col16) = (4 - col16) * 22.5`, col16 4 = facing screen 135 deg) that is
  **`turnDeg(c) = 135 - 12*c`**. Verify it with a test render before the full run: column 0 faces right, 8 faces
  the camera, 15 faces left, 23 faces away (compare with `sabnox-anim@4x.png` row 0, columns 0, 8, 15, 23).
- **Rows** (one row per frame, all 30 headings in each row):
  - row 0: idle stand = `g_idle` frame 0
  - rows 1-6: walk = `g_walk` frames 0, 4, 8, 12, 16, 20 (played at 8 game ticks a frame, looped)
  - rows 7-11: attack, 5 key frames picked from `g_attack` (played at 4 ticks a frame): 7 wind-up (crouch back,
    pouch swelling), 8 peak swell, **9 = the STRIKE frame: mouth wide open at the moment the blob leaves** (the game
    spawns its projectile on this frame), 10 follow-through, 11 recover toward the stand. Pick the `g_attack` frame
    numbers that read best and list them. These rows are BODY ONLY: no `g_blob` (the in-game projectile is its
    own sprite).
  - rows 12-19: idle loop = `g_idle` frames 0, 6, 12, 18, 24, 30, 36, 42 (an optional lively idle the game can
    play instead of row 0).
  - 20 rows in all.
- **One cell size** for all rows and headings, in whole 1x pixels: **width at most 68** (30 x 68 x 4 = 8160 px, the
  8192 px limit at 4x), height at most 64. The **anchor** (anchorX, anchorY, whole 1x pixels) is the ground point
  under the body centre (the point the game puts on the monster's map position). Every frame of every heading,
  body and shadow, must fit inside its cell with at least 2 px margin at 1x; check this by script and print the
  closest margin.
- **Baked ground shadow** like the Inferno sheets (look at a few `sabnox-anim@4x.png` cells): a soft cast shadow on
  the ground, falling toward the screen's lower right, max alpha about 0.35-0.45, made in the 3D scene (Cycles
  shadow catcher plane, transparent film), not painted. It must move with the feet (walk) and the body (attack).
  The body itself is lit and shaded exactly as before.
- **Modern and Classic**: the same layout, frames and shadow, once with your Modern shading and once with your
  round 2 Classic shading.
- **Files** (all under `art3d/gobbard/sheets/game/`):
  - Modern: `gobbard-anim@4x.png` (render cells at 4x), `gobbard-anim@2x.png` and `gobbard-anim.png` (1x).
  - Classic: `gobbard.png` (1x) and `gobbard@2x.png`.
  - Projectile: `gobbard-blob@4x.png`, `gobbard-blob@2x.png`, `gobbard-blob.png` (1x): the magma blob alone at the
    new scale, 8 spin frames in one row, square cells, centred; and `gobbard-blob-classic.png` (1x, Classic
    shading).
  - The 2x and 1x copies may be rendered at their own size or downscaled from the 4x render with premultiplied
    alpha (Lanczos or area); say which.
  - `gobbard-game-layout.json`: frameWidth, frameHeight, anchorX, anchorY (1x), columns 30, rows 20, directions 30,
    directionOffset 0, the heading rule, the row table (rows -> action and source `g_*` frame numbers),
    strike row, blob cell size and centre, `k_px_per_unit_1x`, and the measured size numbers.
- Scripts: `scripts/render_game_sheets.py` (Blender, re-runnable, takes `--look modern|classic`) and
  `scripts/pack_game_sheets.py` + `scripts/verify_game_sheets.py` (sizes = 30 x cell, 20 rows, margins, row 0 vs
  row 12 identical, attack rows have no blob, the size numbers from `measure_size.py`).
- The old 16-heading sheets `sheets/gobbard-L1-*` and `sheets/gobbard-blob@*` are superseded: do not re-render
  them; leave the files where they are (the orchestrator removes them).

## Re-render the review deliverables at the new size and look

Same names as round 2: `review/modern-still@{1x,4x}.png`, `review/classic-still@{1x,4x}.png`,
`review/turnaround-8.png` + `@1x`, `review/frames/{idle,walk,attack}/` (4x, front-left), the six mp4 loops
`review/gobbard-{idle,walk,attack}-{1x,4x}.mp4` (attack with the blob), at the NEW scale. Also put new crops for the
five faults in `review/r3-check/` (4x, the same frame/heading before and after side by side is ideal; the round 2
renders are still in git at `HEAD`): `pouch-size.png`, `veins-and-blob.png`, `warts.png`, `skin.png`,
`mouth.png`. Update `models/gobbard-L1.blend` / `.glb` and re-run `scripts/check_all.py` (watertight, ground, foot
slide, leg extension, loop seams).

## Blender and GPU rules (machine-wide, mandatory; repeated from round 1)

- At most TWO Blender/ComfyUI GPU jobs on the PC at once, one per graphics card. Before ANY render or TRELLIS job
  take a lock: `mkdir /home/yujiesim/Coding/backyard-monsters-refitted/blender-lock-0` (GPU 0, RTX 5070 Ti 16 GB,
  try first); if that fails, `mkdir /home/yujiesim/Coding/backyard-monsters-refitted/blender-lock-1` (GPU 1,
  RTX 3070 8 GB); if both fail, wait 2 minutes and retry. TRELLIS/ComfyUI may use ONLY lock 0 / GPU 0.
- Holding lock N, run ONLY on that card: `CUDA_VISIBLE_DEVICES=N`, Cycles device GPU with compute type CUDA (no
  OptiX under WSL), never CPU rendering. Never hold both locks. `rmdir` your lock right after the job (use a trap so
  it is freed on failure). Do not start ComfyUI if one is already running (`pgrep -f ComfyUI/main.py`).
- A lock older than 60 minutes is stale only if fewer Blender processes are running (`pgrep -c blender`) than locks
  exist; never remove another job's live lock.
- Blender headless: `blender -b -noaudio --python-exit-code 1 -P <script> -- <args>`.

## Scope

- May change: `art3d/gobbard/` (everything under it except `refs/` and `desk-tools/`).
- Must not change: everything else in the repo (`server/`, `web/` and other worktrees are read-only references).
  Do not touch `/home/yujiesim/Coding/backyard-monsters-refitted/agent-handoffs/`.
- **Do not commit, merge, push**, remove worktrees or clean up the orchestrator's files. The orchestrator commits.

## Acceptance (check yourself before hand-off)

- The five faults fixed, each visible in its `review/r3-check/` crop.
- Size inside the target above (print the `measure_size.py` lines in your hand-off).
- Game sheets: exact layout, heading test passed, margins >= 2 px, no blob in rows 7-11, shadows present and soft,
  Modern and Classic both present, `verify_game_sheets.py` passes.
- Watertight, ground, foot slide, leg extension and loop-seam checks pass as in round 2.
- Look at your own renders at 1x and 4x beside `refs/inferno-sprites/kingwormzer-heading6@1x.png` and list
  honestly what is still off.

## Hand-off

Use round 1's hand-off format. In section 6 "Look closer at", go through faults 1-5 one by one: fixed / partly
fixed / not fixed, with the files/frames to look at. Add a section "Game sheets" with the layout numbers (cell,
anchor, rows table with the `g_*` frames, strike row, blob cell) and the file sizes. Update NOTES.md State of play.
