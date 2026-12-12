# Contract: Gobbard 3D, round 1 (model, rig, idle/walk/attack, game-camera renders)

## Goal

Backyard Monsters Revamped (a remake of the 2009 Flash game) adds its first new Inferno monster, **Gobbard**,
a SIEGE MORTAR: a heavy toad with a glowing magma throat pouch that lobs magma blobs over walls at any building
from long range (ground unit, range 280, splash). The owner picked the concept painting
`art3d/gobbard/refs/concept/gobbard-t3-full.png` ("take 3") and asked for Gobbard to be **3D, modelled, rigged and
animated by you (neon) in Blender, the same way you made Krallen and Krampus** (image -> TRELLIS.2 mesh ->
watertight fix + colour calibration -> armature + skinning -> actions -> Cycles renders at the exact game camera).

Round 1 = ONE level (level 1 look), the 3D model with its rig and three animations, rendered at the game camera,
for the owner to judge. No game code changes this round.

Done when all of these exist in this worktree and the checks under Acceptance pass:
- `art3d/gobbard/models/gobbard-L1.blend` and `gobbard-L1.glb`: watertight mesh, armature, actions `g_idle`, `g_walk`, `g_attack`.
- Renders in `art3d/gobbard/review/` (list under Deliverables).
- `art3d/gobbard/NOTES.md` with a "State of play" block at the top (same style as Krallen's), the pipeline,
  settings, seeds, sizes, and your art-director verdict, plus your level 2-6 growth proposal.

## How to work

This contract is the task. Keep going until Done when holds: build, render, look at your own renders at game
size and 4x, fix, repeat. When something is unclear and the choice is reversible, take the option most faithful to
the concept painting, record it under Decisions and continue. Ask the orchestrator only for a choice that is hard
to reverse. Keep all continuity in files (scripts + NOTES.md), not in your head: every step must be a re-runnable
script in `art3d/gobbard/scripts/`.

## Read first

- `art3d/gobbard/refs/concept/gobbard-t3-full.png` (THE design, 756x504) and `gobbard-t3-portrait.jpg`.
  Gobbard: squat, wide toad body on four short thick bowed legs with big dark curved claws (3-4 per foot);
  ochre/mustard-brown warty skin with darker brown warts; a dark charcoal/obsidian armoured back shell made of
  plates with glowing orange-red lava cracks between them and a row of short dark spikes along the ridge and
  shell edge; a wide toad head with a heavy brow, a golden-yellow eye with dark slit pupil, a huge wide mouth with
  small sharp teeth and a fleshy red-orange lip rim; and the key feature: a HUGE translucent glowing magma throat
  pouch under the jaw/chest, bright orange-yellow with red-orange veined cracks, glowing from inside. In the
  painting a magma blob flies from the open mouth (that blob is the attack, not part of the body).
- `art3d/gobbard/refs/concept/roles.md` line 29 (role B, siege mortar).
- `art3d/gobbard/refs/krallen-scripts/`: your own Krallen scripts, the method to copy (adapt paths to `art3d/gobbard/`):
  `run_trellis.py` + `trellis_batch.sh` (ComfyUI native TRELLIS.2 on 127.0.0.1:8571, `/home/yujiesim/opt/ComfyUI`),
  `watertight_fix.py`, `check_watertight.py`, `rig_and_idle.py`, `build_r2_anims.py`, `render_r2_sheets.py` (exact game
  camera, lighting, Cycles settings and heading convention), `gpu_run.sh` (its lock ORDER is outdated, see Blender rules).
- `art3d/gobbard/refs/inferno-sprites/`: real Inferno monsters at the game's front-left heading (heading 6),
  `<name>-heading6@1x.png` (true game size; "heading6" is only the file name, column 6 of those monsters' Modern sheets) and `@4x.png`: grokus, sabnox, kingwormzer, zagnoid, malphus;
  `sprites-inferno-3x-labelled.png` shows all 8 (top row Classic = Flash pre-rendered 3D, bottom row Modern).
  Full sheets: `server/public/assets/monsters/<name>-anim@4x.png` (Modern) and `grokus.v2.png`, `sabnox.png`,
  `wormzer.png`, `zagnoid.png` (Classic Flash).
- Inferno yard ground for video backgrounds: `server/public/assets/yardbg/lava/2169_inferno_lava1_inferno_lava1.png`.

Read anything else when the work reaches it, not up front.

## Owner requirements (verbatim intent)

1. **Faithful to take 3**: same silhouette (squat, wide, low; pouch bulging forward under the head; shell
   on the back), same colours (ochre warty skin, obsidian shell with lava cracks, glowing orange-yellow pouch,
   golden eye), and the pouch must GLOW (emission), readable at game size as "this one spits magma".
2. **Fits the Inferno monsters** at true game size: same scale class as Grokus / King Wormzer (heavy
   monsters). Target level 1 visible body at 1x (no shadow) about 50-58 px wide and 36-44 px tall at the
   front-left heading; state the exact numbers you chose and why.
3. **Idle must be LIVELY, not stiff.** The owner's main complaint about Krampus was a stiff standing pose.
   Toad life: throat/pouch pulsing (breathing swell with the glow brightening and dimming), body bob and weight
   shift over the legs, head turn/tilt, blink or eye-lid move if possible, lava cracks flickering slightly.
   Seamless loop.
4. **Walk = a heavy toad hop/waddle**: low, heavy, the body rocks side to side and the pouch sloshes/jiggles
   with each step; feet plant firmly (no sliding, no feet sinking through the ground plane). Seamless loop,
   in place (no root travel), ready to be played while the game moves the sprite.
5. **Attack = the mortar lob**: anticipation (body crouches back, pouch SWELLS visibly and glows brighter),
   then a sharp heave forward/up, the mouth opens and spits a magma blob that flies UP in an arc, then recovery
   back to the idle/stand pose so it loops seamlessly. Make the magma blob a SEPARATE object (own collection
   `g_blob`) so renders can include or exclude it (the in-game projectile will be its own sprite later).
6. **Classic look** = the SAME 3D renders with "Classic shading", i.e. shading that sits beside the Classic
   Flash Inferno sprites (`server/public/assets/monsters/grokus.v2.png`, `sabnox.png`: Flash-era pre-rendered 3D,
   softer and flatter lighting, more saturated, less fine detail). Round 1: Modern renders for everything plus
   ONE Classic-shaded still (front-left heading, 1x and 4x) to show the idea. Describe how you made it.
7. **Level growth (do NOT build)**: in NOTES.md and your hand-off, propose in 2-3 lines how levels 2-6 grow
   (size, pouch, shell/armour, spikes, glow) so each level reads clearly bigger and stronger.

## Method (your Krallen/Krampus method)

1. Clean input image(s) at 1024x1024 on pure white, no cast shadow, from the concept: same creature, NO flying
   blob and no spit stream, mouth closed or slightly open (your call; the jaw must be riggable for the spit),
   all four legs separate and grounded. Save under `art3d/gobbard/inputs/`.
2. TRELLIS.2 via ComfyUI (GPU 0 only, it needs ~12-13 GB) -> `art3d/gobbard/raw/`, log seeds and timings to
   `raw/runs.log`. Try seeds until one is clean from 4 angles; keep the losers' names in runs.log.
3. Watertight fix + colour calibration toward the concept palette; pouch + lava cracks get emission (mask by
   colour or paint a mask), eye a subtle glow.
4. Armature + skinning (dual quaternion / preserve volume as on Krallen), pouch and jaw get their own bones
   (or shape keys) so the pouch can swell and the mouth open without tearing. 4 short leg chains with IK feet.
5. Actions `g_idle`, `g_walk`, `g_attack`; frame counts and fps your choice (Krallen idle was 48 frames at
   20 fps); state them in NOTES.md. Loops must be seamless (first frame == last+1).
6. Renders at the EXACT game camera from `render_r2_sheets.py`: orthographic, 30 deg elevation, -45 deg azimuth,
   same lighting rig and Cycles settings, transparent film, no baked shadow; same heading convention.

## Deliverables (all under `art3d/gobbard/`)

- `models/gobbard-L1.blend`, `models/gobbard-L1.glb`.
- `review/turnaround-8.png`: stand pose at 8 headings (every 2nd of the 16), at 4x game scale, transparent
  or on the lava ground, in one row or 2x4 grid. Also `review/turnaround-8@1x.png` at true game size.
- `review/frames/{idle,walk,attack}/` PNG frames at the front-left view that matches the Inferno refs
  (name which column of your 16-heading convention that is), 4x game scale; and mp4 loops on the Inferno lava ground background:
  `review/gobbard-{idle,walk,attack}-1x.mp4` (true game size; pad the canvas to even pixel sizes) and
  `review/gobbard-{idle,walk,attack}-4x.mp4` (4x), each looped to at least 6 s, H.264 yuv420p crf 18 +faststart.
  The attack clips include the blob.
- `review/classic-still@1x.png` and `review/classic-still@4x.png` (same pose/heading as the Modern still
  `review/modern-still@1x.png` / `@4x.png`, which you also render).
- `NOTES.md` as described in Goal. The orchestrator assembles the labelled desk sheets from your renders;
  you do not need to make comparison sheets.

## Blender and GPU rules (machine-wide, mandatory)

- At most TWO Blender/ComfyUI GPU jobs on the PC at once, one per graphics card. Before ANY render or
  TRELLIS job take a lock: `mkdir /home/yujiesim/Coding/backyard-monsters-refitted/blender-lock-0` (GPU 0,
  RTX 5070 Ti 16 GB, try first); if that fails, `mkdir /home/yujiesim/Coding/backyard-monsters-refitted/blender-lock-1`
  (GPU 1, RTX 3070 8 GB); if both fail, wait 2 minutes and retry. TRELLIS/ComfyUI may use ONLY lock 0 / GPU 0.
- Holding lock N, run ONLY on that card: `CUDA_VISIBLE_DEVICES=N`, Cycles device GPU with compute type CUDA
  (OptiX is not available under WSL), never CPU rendering. Never hold both locks. `rmdir` your lock right after
  the job (use a trap so it is freed on failure). Do not start ComfyUI if one is already running (`pgrep -f ComfyUI/main.py`).
- A lock older than 60 minutes is stale only if fewer Blender processes are running (`pgrep -c blender`)
  than locks exist; never remove another job's live lock.
- Blender headless: `blender -b -noaudio --python-exit-code 1 -P <script> -- <args>`.

## Scope

- May change: `art3d/gobbard/` (everything under it except `refs/`).
- Must not change: everything else in the repo, including `art3d/gobbard/refs/`, `server/`, `web/`, and other
  worktrees (read-only references are fine). Do not touch `/home/yujiesim/Coding/backyard-monsters-refitted/agent-handoffs/`.
- Do not commit, merge, push, remove worktrees or clean up the orchestrator's files.

## Acceptance (check yourself before hand-off)

- Watertight check on the final .blend and .glb (0 boundary edges, 0 non-manifold, 1 component, positive volume)
  for the body mesh (the blob is a separate object).
- At every frame of every action: no foot below the ground plane, no foot sliding during a planted phase,
  no part clipping through another as seen from the game camera (jaw through pouch, legs through pouch/shell),
  nothing floating or detached.
- Loops seamless: show the max per-vertex distance between the first frame and the frame after the last.
- At 1x game size beside the Inferno refs (Grokus, Sabnox, King Wormzer at heading 6), Gobbard reads as the
  same scale class and the pouch glow is clearly visible. Look at your own renders at 1x and 4x and list honestly
  what is still off in NOTES.md.

## Do not

- Commit or push.
- Draw or paint over renders, or composite fake effects onto frames: everything must come from the 3D scene.
- Edit `~/.gemini` config, hooks or sign-in.
- Mention any repository outside this one in a tracked file.

## Hand-off

Finish when Done when holds, or when blocked. End with this report:

1. Summary in two or three sentences.
2. Files: each file created and why (group the frame folders).
3. Decisions: seeds, sizes, frame counts/fps, how the pouch glow and swell work, how Classic shading was made.
4. Checks: watertight numbers, foot/ground and loop-seam numbers, render times, which GPU lock each job used.
5. Level 2-6 growth proposal (2-3 lines).
6. Look closer at: what is still off at 1x and 4x, honestly.
7. Open: unfinished work, blockers and questions.
