# Contract: Gobbard 3D, round 2 (ONE fix round on round 1 + game sprite sheets)

## Goal

Round 1 (your run, see `art3d/gobbard/NOTES.md` and `art3d/gobbard/neon-out-r1.md`) built Gobbard level 1: model,
rig, `g_idle` / `g_walk` / `g_attack`, game-camera renders. The orchestrator vetted it at 1x and 4x against the
concept `art3d/gobbard/refs/concept/gobbard-t3-full.png`. This round fixes the faults below, then renders the full
game sprite sheets. It is the ONLY fix round, so fix every item properly rather than partly; where a fix needs a
bigger change (re-sculpting the head, a new TRELLIS input), do it.

Everything in round 1's contract `art3d/gobbard/neon-contract-r1.md` still holds (owner requirements, method,
Blender/GPU lock rules, scope, acceptance checks, do-nots, hand-off format). Read it again first.

## Faults to fix (crops in `art3d/gobbard/review/r1-faults/`)

1. **Head buried, eye invisible** (`vs-concept.png`). In the concept the head is a distinct, wide toad head in front
   of the shell: heavy ochre brow, a big golden-yellow eye with a dark slit pupil, ochre skin from the lip rim up
   over the brow. In round 1 the shell runs forward over the head, the head reads as a small snout under the shell
   edge and the eye is ~2 px and shadowed even at 4x. Fix: the shell must stop behind the head (at the neck); the
   head and brow stand clear of the shell; the eye must read at 1x as a gold dot (about 3x3 px at 1x) at the
   front-left heading, with a subtle emission as the contract allows.
2. **Shell too tall and too dominant** (`vs-concept.png`). The 3D shell is a high dome taking ~60% of the height;
   the concept shell is lower and sits on the back, and the body + pouch dominate. Lower the shell about 15-20% and
   make the ridge spikes read as the concept's row of short dark spikes (round 1's are small fuzz).
3. **Mouth interior is pale white/pink** (`idle-mouth-pouch-f0-f12-f30.png`, `attack-spit-f6-f19.png`): it reads as a
   white hole whenever the mouth opens. Make it dark red/charred flesh with a deep orange throat glow, as in the
   concept.
4. **White blown-out wedge on the pouch** where the pouch meets the body (lower right of the pouch at the
   front-left heading) at peak swell: idle f12, attack f13-f15. Fix the cause (stretching, exposed geometry,
   specular blowout), not just the colour.
5. **Pouch too dull** (`vs-concept.png`): the upper half reads maroon/purple-red. The concept pouch is bright
   orange-yellow, translucent, with red-orange veins and an inner glow over its whole surface. Keep the veins, lift the
   whole pouch toward the concept colours, and keep the pulsing glow.
6. **Walk: the near front leg stretches long and thin** mid-stride (`walk-legs-every3.png`, f12-f15). Limb lengths must
   stay constant (no rubber limbs); feet still plant firmly, no sliding, nothing below the ground.
7. **Attack blob** (`attack-spit-f6-f19.png`): (a) it looks like pale yellow sponge, not magma; make it a molten
   magma bomb like the concept (dark crust with glowing orange-red cracks, strong emission, optional small trailing
   droplets inside `g_blob`); (b) it first appears at f15 in FRONT of the pouch, overlapping it from the camera;
   it must come out of the open mouth (spawn inside the mouth, not visible before it leaves the lips) and (c) fly
   clearly UP in a high mortar arc (round 1 goes mostly sideways). It may leave the frame at the top.
8. **Classic shading barely differs from Modern** (`desk/r1-modern-vs-classic.png`). Compare with the Classic Flash
   sprites `server/public/assets/monsters/grokus.v2.png` and `sabnox.png` (Flash-era pre-rendered 3D): softer and
   flatter light, more saturated, less fine surface detail. Push the Classic still clearly toward that look while
   staying the same 3D render (no paint-over).

Keep what works: the pose and legs, the ochre skin, the lava cracks, the separate `g_blob`, seamless loops, the 1x
size (51x44 visible, target band 50-58 x 36-44), the lively idle (pouch pulse, bob, mouth gulp).

## New deliverable: game sprite sheets

The game will need full sprite sheets. Render, at the exact game camera of round 1 (`work/render_layout.json`,
same lighting, transparent film, no baked shadow), all 16 headings of your Krallen heading convention for every
frame of the three actions, and pack them like your Krallen sheets: one sheet per action,
`art3d/gobbard/sheets/gobbard-L1-{idle,walk,attack}@{1x,2x,4x}.png`, 16 heading columns, one row per frame, plus
`art3d/gobbard/sheets/gobbard-L1-layout.json` with frameWidth, frameHeight, anchorX, anchorY (the ground point
under the body centre) at 1x, the heading convention (column -> facing, `directionOffset`), which column is
front-left, fps and frame counts per action. Use ONE frame size for all three actions (the attack box, so the blob
arc's first part fits; the blob may leave the frame). The attack sheet includes the blob; also render
`sheets/gobbard-L1-attack-noblob@{1x,2x,4x}.png` without it (the in-game projectile will be its own sprite), and
`sheets/gobbard-blob@{1x,4x}.png`: the blob alone, a few spin frames, for the projectile.
If a 4x sheet would be over ~40 MB, say so in NOTES.md and keep it anyway (the orchestrator will not commit it).

## Re-render everything else too

After the fixes, re-render every round 1 deliverable with the same names (stills Modern + Classic at 1x/4x,
`turnaround-8.png` + `@1x`, `review/frames/{idle,walk,attack}/`, the six mp4 loops) and re-run the acceptance checks
(watertight, ground, foot slide, loop seams). Update `models/gobbard-L1.blend` / `.glb`.

## Hand-off additions

In section 6 "Look closer at", go through faults 1-8 one by one: fixed / partly fixed / not fixed, with the frame
numbers to look at. Update NOTES.md State of play and the level 2-6 proposal if your view changed.
