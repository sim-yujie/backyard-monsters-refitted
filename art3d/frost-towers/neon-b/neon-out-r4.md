# Snowball Mortar — Round 4 Production Build

Production Snowball Mortar (Tiers 1, 2, and 3) incorporating the owner's Round 3 picks (**Concept B: Flash-Freeze** reload and **warmer timber**, `+6–8%` wood saturation) at the exact Round 1 game tower camera (`EL = 30.0°`, bearing `45.0°`, orthographic, `SUN = (112°, 46°)`, no dark outline). Rime Wall, Ice Spike Trap, and Rounds 1–3 review outputs remain untouched.

## Release Frame & Projectile Spawn Timing
- **Frame index where the ball leaves the bucket**: **`frame 12`** (`0`-indexed: `frame_012.png`, `t = 0.500 s` at `24 fps`).
  - `frame_000.png` – `frame_007.png` (`8` frames): Loaded & cocked back (`+64°`, subtle torsion breathing, snowball seated in bucket).
  - `frame_008.png` – `frame_011.png` (`4` frames): Trigger pull (`f08`) and explosive forward upswing (`+68° -> -11.9°`, snowball still accelerating inside the bucket).
  - **`frame_012.png`** (`release_frame = 12`): Arm hits the overhead front crossbar stop (`-14°`) and the snowball leaves the bucket — **the game spawns its own flying projectile here**. In the 32-heading game sequences (`prod/t<n>/h<00..31>/`), the bucket is empty from `frame_012.png` onward so no duplicate baked projectile appears. Per-heading spawn coordinates (`launch_px_2x` and `launch_offset_from_ground_1x` relative to ground origin `(110, 185)`) are exported in `prod/t{1,2,3}/aim.json`.
  - `frame_013.png` – `frame_016.png` (`4` frames): Mechanical shudder/bounce against the front crossbar stop (empty bucket).
  - `frame_017.png` – `frame_023.png` (`7` frames): Empty rest forward against the stop crossbar (`-14°`).
  - `frame_024.png` – `frame_031.png` (`8` frames): Empty arm cranks smoothly back down to cocked pose (`-14° -> +64°`).
  - `frame_032.png` – `frame_050.png` (`19` frames, `0.79 s`): Concept B Flash-Freeze reload — swirling frost vortex and 8 converging ice motes condense the snow core (`f34..f45`) and pop glacier spikes (`f42..f49`) inside the cocked bucket.
  - `frame_051.png` – `frame_059.png` (`9` frames): Loaded settle back to cocked rest (loops seamlessly into `frame_000.png`).

## Frame Counts
- **32-heading game fire-cycle sequences**: `32` headings (`h00`..`h31`, `heading_deg = 11.25 * k`, matching `art-samples/tower-3d/square3d.py`) × `60` frames (`frame_000.png`..`frame_059.png`, `24 fps` = `2.50 s` loop) = **`1,920` PNG frames per tier**, **`5,760` PNG frames total** across Tiers 1–3 (`220 × 240 px` @ `2x` game scale, `PPU = 75.0 px/BU`, ground origin `(110, 185)`).
- **Heading-330 review loops**: `60` frames @ `24 fps` = `2.50 s` per tier (`556 × 360 px`, `1x` in-game size + `2x` enlarged side-by-side on Frostmaw snow, `yuv420p`, with launched snowball rendered on `f12..f15`).
- **T3 Step-2 throw check strip**: `8` headings (`0°`, `45°`, `90°`, `135°`, `180°`, `225°`, `270°`, `315°`) at `frame 13` with launched snowball visibly flying toward each aim heading.

## File List

### Production 3D Models (Watertight, Loaded & Cocked Pose)
- Tier 1 (`12,823` verts / `12,715` faces, `0` non-manifold, `0` boundary, `z_min = 0.0000`):
  - `art3d/frost-towers/models/mortar-t1.blend`
  - `art3d/frost-towers/models/mortar-t1.glb`
  - `art3d/frost-towers/models/mortar-t1.audit.json`
- Tier 2 (`13,329` verts / `13,453` faces, `0` non-manifold, `0` boundary, `z_min = 0.0000`):
  - `art3d/frost-towers/models/mortar-t2.blend`
  - `art3d/frost-towers/models/mortar-t2.glb`
  - `art3d/frost-towers/models/mortar-t2.audit.json`
- Tier 3 (`16,697` verts / `16,735` faces, `0` non-manifold, `0` boundary, `z_min = 0.0000`):
  - `art3d/frost-towers/models/mortar-t3.blend`
  - `art3d/frost-towers/models/mortar-t3.glb`
  - `art3d/frost-towers/models/mortar-t3.audit.json`

### Review & Check Sheets / Loops
- Tier sheet (T1/T2/T3 loaded+cocked at full `4x` size + `1x` in-game size on snow & grass beside real Cannon and Sniper):
  - `art3d/frost-towers/renders/mortar/prod/mortar-tiers.png`
- T3 Step-2 throw check strip at 8 headings:
  - `art3d/frost-towers/renders/mortar/prod/t3-throw-8headings.png`
- Heading-330 `2.50 s` loops (`1x` game size + `2x` enlarged on snow):
  - `art3d/frost-towers/renders/mortar/prod/t1-fire-cycle-h330.mp4`
  - `art3d/frost-towers/renders/mortar/prod/t2-fire-cycle-h330.mp4`
  - `art3d/frost-towers/renders/mortar/prod/t3-fire-cycle-h330.mp4`
- Measured timber saturation comparison (`prod` vs Round 1):
  - `art3d/frost-towers/renders/mortar/prod/timber_saturation.json`

### 32-Heading Fire-Cycle Frame Sequences & Aim Metadata
- Tier 1 (`32` folders × `60` PNGs = `1,920` frames):
  - `art3d/frost-towers/renders/mortar/prod/t1/h00/frame_000.png` .. `art3d/frost-towers/renders/mortar/prod/t1/h31/frame_059.png`
  - `art3d/frost-towers/renders/mortar/prod/t1/aim.json`
- Tier 2 (`32` folders × `60` PNGs = `1,920` frames):
  - `art3d/frost-towers/renders/mortar/prod/t2/h00/frame_000.png` .. `art3d/frost-towers/renders/mortar/prod/t2/h31/frame_059.png`
  - `art3d/frost-towers/renders/mortar/prod/t2/aim.json`
- Tier 3 (`32` folders × `60` PNGs = `1,920` frames):
  - `art3d/frost-towers/renders/mortar/prod/t3/h00/frame_000.png` .. `art3d/frost-towers/renders/mortar/prod/t3/h31/frame_059.png`
  - `art3d/frost-towers/renders/mortar/prod/t3/aim.json`

### Production Scripts
- `art3d/frost-towers/scripts/mortar_prod.py`
- `art3d/frost-towers/scripts/make_mortar_prod_deliverables.py`

## Differences from Round 3
1. **Reload locked to Concept B (Flash-Freeze)**: Removed Concepts A, C, and D mechanisms completely; the side ammo crate stays fixed in its Round 1 front-right position as static decoration on all tiers.
2. **Warmer timber across every wooden part (`+6–8%` wood saturation)**: Updated `timber`, `crate_wood`, `wicker`, and `wicker_inner` across T1–T3. Measured wood-band HSV saturation increased by **`+6.5%` on T1** (`23.2% -> 29.7%`), **`+6.7%` on T2** (`23.0% -> 29.7%`), and **`+6.2%` on T3** (`23.1% -> 29.3%`), keeping overall tower saturation cleanly inside Modern's `20–60%` range (`22.5%–26.4%`).
3. **Tier 2 added with intermediate crossbar stop**: Built T2 additively on T1 with an intermediate overhead front crossbar stop (forged-iron end collars + riveted iron center strap clamping twin braided-rope impact coils, bridging T1's pure rope wrap and T3's heavy riveted iron bumper) alongside T2's iron corner boots, front crystal/tusks, iron arm yoke/collar, and 5-spike snowball.
4. **Watertight ground-plane cleanup**: Trimmed T2/T3 lower crate and front shield icicles cleanly above `z = 0.0` (`z_min = 0.0000` on all three `.blend`/`.glb` exports).
5. **Game-ready 32-heading sequences (`prod/t<n>/h<00..31>/`)**: Rendered at exact `@2x` game sprite scale (`220 × 240 px`, `PPU = 75.0 px/BU`) with the thrown snowball omitted from `frame_012.png` onward so the game spawns its own projectile cleanly at `release_frame = 12` using `aim.json` (while `t3-throw-8headings.png` and `t{1,2,3}-fire-cycle-h330.mp4` retain the flying snowball on `f12..f15` for review).
6. **No new design choices beyond the owner's picks.**
