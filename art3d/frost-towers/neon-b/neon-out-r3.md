# Snowball Mortar — Round 3 Fire-Cycle Concepts (A / B / C / D)

All four concepts fix the reversed throw motion from Round 2 using the Round 1 Snowball Mortar model (Tier 1 and Tier 3) at the exact game tower camera (`EL = 30.0°`, bearing `45.0°`, orthographic, `PPU = 150 px/BU`, no dark outline), with Round 2 outputs preserved under `art3d/frost-towers/renders/mortar/fire-cycle/` for comparison.

## Motion & Geometry Changes (Round 3)
- **Corrected catapult swing (all 4 concepts)**: Step `1` starts with the arm **cocked back** (`+64°`, bucket low behind the pivot, away from the aim heading); Step `2` whips the arm **forward and up over the pivot** (`+64° -> -14°`), stopping hard against a new **overhead front crossbar stop** (rope-padded on Tier 1, riveted iron bumper plate on Tier 3) as the snowball releases at the top of the swing and flies **forward along the exact aim heading** (`bear(h)`, matching Round 1's 32-heading convention); Step `3` rests the arm forward against the stop with the hollow wicker bucket visibly empty; Step `4` cranks the arm back down to the cocked position and runs each concept's reload; Step `5` settles back into loaded & cocked.
- **What moved for the cocked-back pose**:
  - **All 4 concepts**: Added raised front A-frame stop posts and a visible overhead front crossbar stop on the forward (`+Y`) side.
  - **Concept A**: Side ammo crate did **not** move (stays in its exact Round 1 front-right position).
  - **Concept B**: Base and side ammo crate did **not** move.
  - **Concept C**: Moved the side ammo crate and its hinged spring-flipper paddle from the front-right (`+Y`) side to the **left (`-Y`) flank** right beside the cocked-back bucket so the flipper can toss a snowball up into it without crossing the A-frame or blocking the front siege shield.
  - **Concept D**: Repositioned the turret-mounted open-cage rear hopper further back along `-Y` and raised it slightly so its hinged drop gate sits directly above the lowered cocked-back bucket with clean clearance.

## Concepts (presented equally)

Each concept is delivered at Tier 1 and Tier 3 as a `2.50 s` seamless looping MP4 (`60` frames @ `24 fps`, `1x` in-game size beside `2x` enlargement on Frostmaw snow) and a labelled 5-step PNG strip (`1` Loaded & Cocked, `2` Throw Forward, `3` Empty at Stop, `4` Reload, `5` Back to Cocked).

- **Concept A (Crate Scoop & Swing)**: After stopping forward, the turret swivels while cranking the empty arm back down to dip the rear bucket into the fixed side crate, scoops a fresh snowball out, and swivels back on aim already cocked.
  - Tier 1 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/a/t1-fire-cycle.mp4`
  - Tier 1 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/a/t1-strip.png`
  - Tier 3 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/a/t3-fire-cycle.mp4`
  - Tier 3 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/a/t3-strip.png`

- **Concept B (Flash-Freeze in Bucket)**: After stopping forward, the empty arm cranks back down to the cocked position on target while a swirling frost vortex and converging ice motes condense and flash-freeze a fresh crystal snowball directly inside the empty bucket.
  - Tier 1 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/b/t1-fire-cycle.mp4`
  - Tier 1 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/b/t1-strip.png`
  - Tier 3 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/b/t3-fire-cycle.mp4`
  - Tier 3 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/b/t3-strip.png`

- **Concept C (Side-Crate Flipper Toss-In)**: After stopping forward, the empty arm cranks back down on target beside the left-flank ammo crate, whose hinged spring-flipper snaps up to toss a fresh snowball in a clean mid-air arc directly into the waiting cocked bucket.
  - Tier 1 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/c/t1-fire-cycle.mp4`
  - Tier 1 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/c/t1-strip.png`
  - Tier 3 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/c/t3-fire-cycle.mp4`
  - Tier 3 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/c/t3-strip.png`

- **Concept D (Rear Hopper Drop-In)**: After stopping forward, the empty arm cranks back down directly beneath the repositioned turret-mounted open-cage rear hopper, whose hinged bottom gate swings open to drop a fresh snowball straight down from above into the cocked bucket.
  - Tier 1 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/d/t1-fire-cycle.mp4`
  - Tier 1 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/d/t1-strip.png`
  - Tier 3 clip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/d/t3-fire-cycle.mp4`
  - Tier 3 strip: `art3d/frost-towers/renders/mortar/fire-cycle-r3/d/t3-strip.png`

## 4-Heading Aim-Direction Proof (Concept A, Tier 3, Step 2)
- Strip showing headings `0°` (Down-Right), `90°` (Down-Left), `180°` (Up-Left), and `270°` (Up-Right) at Step 2, confirming the launched snowball always flies forward along the turret's exact aim heading (`bear(h)`):
  - `art3d/frost-towers/renders/mortar/fire-cycle-r3/a/t3-headings-step2.png`
