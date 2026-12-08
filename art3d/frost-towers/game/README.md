# Frostmaw defences: game art

Neon's round-1 models (owner OK on the Review Desk, 8 Dec 2026), made into game files in the format every 3D
building uses. The owner approved the in-game fit, the damaged and destroyed looks, and one look (no tiers) for the
Rime Wall and the Ice Spike Trap. Shadows were then shortened to match the Modern 3D towers' (owner: "Shorten to
match", `shadows.py`).

## Owner's numbers for the combat helper (no code here)

- **Rime Wall HP: 27,000** (like the Black Diamond block). Owner, Review Desk 8 Dec 2026.
- Ice Spike Trap burst size: 1.21 tiles (owner: "size = ok").

## Files

`server/public/assets/buildings/<folder>/`, rows (offsets from the building's origin, 1x px) in `rows/<folder>.jsonl`:

| folder | what | looks |
| --- | --- | --- |
| frostspire | Frost Spire | `*.t1..t3` (top, body, anim 32 cells, shadow), `*.t<n>.damaged`, `*.t1.destroyed` (one wreck for all tiers) |
| aurorabeacon | Aurora Beacon | as the Frost Spire |
| hushtotem | Hush Totem | as the Frost Spire |
| rimewall | Rime Wall | `*.3d1`, `*.3d1.damaged`, `*.3d1.destroyed` |
| icespiketrap | Ice Spike Trap | `*.3d1` (armed, casts no shadow), `*.3d1.destroyed` (fired: the spikes up) |

| iciclelance | Icicle Lance (desk f3d-lance-r1) | `top`, `body`, `turret.t<n>.g8` (idle, 32 headings), `fire.t<n>.g16` (shot + refreeze), `shadow.t<n>`, `*.t<n>.damaged`, `*.t1.destroyed` |
| snowballmortar | Snowball Mortar (desk f3d-mortar-r4) | `top`, `body`, `turret.t<n>.g8` (idle, 32 headings), `fire.t<n>.g16` (throw + reload), `shadow.t<n>`, `*.t<n>.damaged`, `*.t1.destroyed` |

None of the first five turns (no headings). The towers' idle glow: 32 cells, only the crystals and runes change.

## Wiring (later, with the combat code)

1. Copy the rows into `web/src/game/yard/buildingArtTiers.ts`: towers with `anim: { strip: row.anim, body: row.body }`;
   set `from` per tier (the rows' `level` is the tier 1/2/3); each tier's damaged row, the tier-1 destroyed row for all.
2. Footprints in `YardGrid.ts`: 70 for the towers, 20 for the wall and the trap; a building row with the folder above;
   the towers in `MODERN_TOWERS`, the wall and trap in `BUILDING_3D_ART`.
3. Idle glow speed: 3 ticks a cell (13.3 a second, a 2.4 s loop) in `yardAnim.ts` `POLICIES`.
4. Re-run `web/tools/building-copies/list-art.ts` and `make_copies.py` (adds the @1x/@1.5x copies, already made by
   `copies.py`, to `buildingArtCopiesData.ts`).

## Rebuilding

`render_all.sh` (Blender, GPU lock), `compose.py`, `web/tools/tower-tiers/export3d_buildings.py <folder> render/<x>
<folder>:damaged ... > rows/<folder>.jsonl`, then `shadows.py` (once, on a fresh export), `copies.py`, `sheet.py`,
`loopfilm.py`. `swap.py` / `shoot.mjs` are the local in-game check only (never commit the swap).

## Snowball Mortar (turns, throws)

Made by `mortar_game.py` (Blender, neon's own rig and poses from `neon-b/scripts/mortar_prod.py`) and
`mortar_export.py`; rows in `rows/snowballmortar.jsonl`, aims in `rows/snowballmortar-aim.json`.

- **Idle turret** `turret.t<n>.g8@2x.webp`: the loaded, cocked turret at 32 headings, cell k faces ground bearing
  11.25 k (the game's turret rule), wrapped 8 a row (`grid: 8`, as the Aerial Defense's). This is the existing
  `TierTurret` format: `turret: { body, strip, grid: 8, pivot, aim }` turns it with no new code.
- **Fire strip** `fire.t<n>.g16@2x.webp`: 5 poses x 32 headings = 160 cells, cell `pose * 32 + heading`, 16 a row,
  same pivot. Poses are neon frames 9 (whip), 12 (release: arm on the front crossbar, bucket empty), 28 (crank back),
  36 (frost vortex), 45 (spikes pop). Timeline (neon's 24 fps, 2.5 s), in `fire.timeline` of each row:
  idle 0-8 (9 frames), pose 0 9-11 (3), **pose 1 12-25 (14): the release, spawn the projectile on its first frame**,
  pose 2 26-31 (6), pose 3 32-41 (10), pose 4 42-47 (6), idle 48-59 (12). `release_row` = 1.
- **Aim** (`snowballmortar-aim.json`, the `TurretAim` shape): `aim` = each cell's ground bearing as seen on screen,
  `muzzle` = the launch point (where the ball leaves the bucket, neon's `compute_launch_origin`) from the pivot, 1x px.
  Same numbers as neon's `prod/t<n>/aim.json` `launch_offset_from_ground_1x` (pivot is 11.7 px above the ground
  middle). No `tilt`: the game should lob its own snowball from `muzzle`.
- Wiring: a `fire` field on `TierTurret` (or a mortar-only rule in `towerFx.ts`) that, on a shot, plays the timeline
  above from the fire strip at the tower's current heading cell, then returns to the idle strip.

## Icicle Lance (turns, shoots)

Made by `lance_game.py` (Blender, on neon's own `neon-lance/models/lance-t<n>.blend` with its lights, world and
materials as saved, and neon's `apply_fire_frame` from `neon-lance/scripts/build_lance.py`) and `lance_export.py`;
rows in `rows/iciclelance.jsonl`, aims in `rows/iciclelance-aim.json`. Same format as the Mortar.

- **Idle turret** `turret.t<n>.g8@2x.webp`: TurretStatic + TurretRecoilBarrel + TurretIcicle, armed, 32 headings
  (cell k faces ground bearing 11.25 k), 8 a row; LanceBody held out, so what of the body stands in front is cut out.
- **Fire strip** `fire.t<n>.g16@2x.webp`: 3 poses x 32 headings = 96 cells, cell `pose * 32 + heading`, 16 a row.
  Poses are neon frames 17 (drawn back), 24 (recoiled, barrel empty: the release pose), 39 (new icicle freezing back
  out). Neon's 24, 28 and 34 look alike at game size, so one pose stands for 20-35. Timeline (neon's 20 fps,
  48 frames, 2.4 s): idle 0-13, pose 0 14-19, **pose 1 20-35: the release, spawn the flying icicle on its first
  frame (neon frame 20)**, pose 2 36-43, idle 44-47. `release_row` = 1.
- **Aim** (`TurretAim` shape): `aim` each cell's screen angle, `muzzle` the armed icicle's tip from the pivot (where
  the flying icicle starts), `mouth` the barrel's muzzle collar (the frost puff), `ground` the pivot's height over
  the ground middle, `tilt` 0, `elevation` 30. The game draws the flying icicle and the frost puff itself.
