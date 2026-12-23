# Strangler Vine: finished game art

Brukkarg's own tower (owner picked look C, 23 Dec 2026). One look for all its levels. Footprint 70 x 70.
Art only, nothing is wired. `t1` / `modern` = Modern look, `c1` / `classic` = Classic look.
All offsets are 1x game px from the building's origin, as in `TierImage` / `ArtAnim`; a battle tick is 1/40 s.
Every `@2x.webp` has `@1.5x` and `@1x` copies: run `web/tools/building-copies/list-art.ts` so the copies table knows them.

## Tower: `server/public/assets/buildings/stranglervine/`

```ts
Modern: { from: 1,
  top: ["top.t1@2x.webp", -41, -81], shadow: ["shadow.t1.jpg", -40, 12], lift: 0,
  anim: { strip: ["anim.t1@2x.webp", -31, -83, 70, 64, 24], body: ["body.t1@2x.webp", -41, -81] },
  // strike, played once over the same body: ["fire.t1@2x.webp", -41, -84, 84, 88, 8]
  damaged: { top: ["top.t1.damaged@2x.webp", -41, -55], shadow: ["shadow.t1.damaged.jpg", -40, 20] },
  destroyed: { top: ["top.t1.destroyed@2x.webp", -42, 7], shadow: ["shadow.t1.destroyed.jpg", -41, 38] } }
Classic: { from: 1,
  top: ["top.c1@2x.webp", -41, -80], shadow: ["shadow.t1.jpg", -40, 12], lift: 0,
  anim: { strip: ["anim.c1@2x.webp", -31, -83, 70, 64, 24], body: ["body.c1@2x.webp", -41, -80] },
  // strike, played once over the same body: ["fire.c1@2x.webp", -40, -85, 84, 90, 8]
  damaged: { top: ["top.c1.damaged@2x.webp", -41, -54], shadow: ["shadow.t1.damaged.jpg", -40, 20] },
  destroyed: { top: ["top.c1.destroyed@2x.webp", -42, 7], shadow: ["shadow.t1.destroyed.jpg", -41, 38] } }
```

- **Layers:** `body` is the empty stump. `anim` and `fire` cells hold only the three tendrils, already cut behind the
  stump's front splinters, so draw them straight over `body` at their offsets. `top` is body + idle cell 0 (stills, icons).
- **Idle, `anim.*`:** 24 cells in one row, 4 ticks a cell, a 2.4 s loop.
- **Strike, `fire.*`:** 8 cells in one row, ticks per cell [3, 2, 2, 3, 3, 2, 3, 2] = 20 ticks (0.5 s). It REPLACES the idle
  cells while it plays, then go back to idle cell 0. 0 lean back, 1 wind-up, 2 whip out, **3 hit** (bulb flares), 4 hit held,
  5-7 back up. The hold effect starts on the first tick of cell 3 (tick 7). `ArtAnim`/`TierAnim` has no second strip for a
  one-shot, so this needs a small new field.
- **Bulb's middle** (for a glow or a projectile): idle (6, -66), at the hit (1, -60).
- Damaged and destroyed stand still. Both looks share the three `shadow.t1*.jpg` (multiply blend).
- **Icon:** `icon.t1.webp`, `icon.c1.webp`, 128 x 128, round on transparent; still clear at 40 px.

## Hold effect: `server/public/assets/fx/stranglervine/`

- `hold-back.<look>`: cell 112 x 78, offset (-56, -72). Draw it BEHIND the monster.
- `hold-front.<look>`: cell 112 x 30, offset (-56, -24). Draw it IN FRONT of the monster, under the health bars.
- Both have 10 cells in one row and always show the same cell number:
  grow in 0-5 at 2 ticks a cell (0.3 s); then loop 6-9 at 6 ticks a cell while held; then sink back 5, 4, 3, 2, 1, 0 at 2 ticks.
- **Size:** at scale 1 the vines are about 105 px wide. Scale per monster (the cell AND its offset): Pokey 0.30, Fang 0.44,
  Gorgo level 6 0.92; in general (width of the monster's drawn body x 1.35) / 105, not under 0.28.
- **Anchor:** the offset is from a point just below the monster's ground point (the sheet's anchorX/anchorY):
  back piece ground.y + 11 x scale, front piece ground.y + 28 x scale, both at ground.x.

## Every file (real pixels)

| file | size |
| --- | --- |
| `buildings/stranglervine/anim.c1@1.5x.webp` | 2520 x 96 |
| `buildings/stranglervine/anim.c1@1x.webp` | 1680 x 64 |
| `buildings/stranglervine/anim.c1@2x.webp` | 3360 x 128 |
| `buildings/stranglervine/anim.t1@1.5x.webp` | 2520 x 96 |
| `buildings/stranglervine/anim.t1@1x.webp` | 1680 x 64 |
| `buildings/stranglervine/anim.t1@2x.webp` | 3360 x 128 |
| `buildings/stranglervine/body.c1@1.5x.webp` | 126 x 207 |
| `buildings/stranglervine/body.c1@1x.webp` | 84 x 138 |
| `buildings/stranglervine/body.c1@2x.webp` | 168 x 276 |
| `buildings/stranglervine/body.t1@1.5x.webp` | 123 x 207 |
| `buildings/stranglervine/body.t1@1x.webp` | 82 x 138 |
| `buildings/stranglervine/body.t1@2x.webp` | 164 x 276 |
| `buildings/stranglervine/fire.c1@1.5x.webp` | 1008 x 135 |
| `buildings/stranglervine/fire.c1@1x.webp` | 672 x 90 |
| `buildings/stranglervine/fire.c1@2x.webp` | 1344 x 180 |
| `buildings/stranglervine/fire.t1@1.5x.webp` | 1008 x 132 |
| `buildings/stranglervine/fire.t1@1x.webp` | 672 x 88 |
| `buildings/stranglervine/fire.t1@2x.webp` | 1344 x 176 |
| `buildings/stranglervine/icon.c1.webp` | 128 x 128 |
| `buildings/stranglervine/icon.t1.webp` | 128 x 128 |
| `buildings/stranglervine/shadow.t1.damaged.jpg` | 95 x 41 |
| `buildings/stranglervine/shadow.t1.destroyed.jpg` | 87 x 23 |
| `buildings/stranglervine/shadow.t1.jpg` | 109 x 49 |
| `buildings/stranglervine/top.c1.damaged@1.5x.webp` | 126 x 168 |
| `buildings/stranglervine/top.c1.damaged@1x.webp` | 84 x 112 |
| `buildings/stranglervine/top.c1.damaged@2x.webp` | 168 x 224 |
| `buildings/stranglervine/top.c1.destroyed@1.5x.webp` | 126 x 75 |
| `buildings/stranglervine/top.c1.destroyed@1x.webp` | 84 x 50 |
| `buildings/stranglervine/top.c1.destroyed@2x.webp` | 168 x 100 |
| `buildings/stranglervine/top.c1@1.5x.webp` | 126 x 207 |
| `buildings/stranglervine/top.c1@1x.webp` | 84 x 138 |
| `buildings/stranglervine/top.c1@2x.webp` | 168 x 276 |
| `buildings/stranglervine/top.t1.damaged@1.5x.webp` | 126 x 168 |
| `buildings/stranglervine/top.t1.damaged@1x.webp` | 84 x 112 |
| `buildings/stranglervine/top.t1.damaged@2x.webp` | 168 x 224 |
| `buildings/stranglervine/top.t1.destroyed@1.5x.webp` | 126 x 75 |
| `buildings/stranglervine/top.t1.destroyed@1x.webp` | 84 x 50 |
| `buildings/stranglervine/top.t1.destroyed@2x.webp` | 168 x 100 |
| `buildings/stranglervine/top.t1@1.5x.webp` | 123 x 207 |
| `buildings/stranglervine/top.t1@1x.webp` | 82 x 138 |
| `buildings/stranglervine/top.t1@2x.webp` | 164 x 276 |
| `fx/stranglervine/hold-back.classic@1.5x.webp` | 1680 x 117 |
| `fx/stranglervine/hold-back.classic@1x.webp` | 1120 x 78 |
| `fx/stranglervine/hold-back.classic@2x.webp` | 2240 x 156 |
| `fx/stranglervine/hold-back.modern@1.5x.webp` | 1680 x 117 |
| `fx/stranglervine/hold-back.modern@1x.webp` | 1120 x 78 |
| `fx/stranglervine/hold-back.modern@2x.webp` | 2240 x 156 |
| `fx/stranglervine/hold-front.classic@1.5x.webp` | 1680 x 45 |
| `fx/stranglervine/hold-front.classic@1x.webp` | 1120 x 30 |
| `fx/stranglervine/hold-front.classic@2x.webp` | 2240 x 60 |
| `fx/stranglervine/hold-front.modern@1.5x.webp` | 1680 x 45 |
| `fx/stranglervine/hold-front.modern@1x.webp` | 1120 x 30 |
| `fx/stranglervine/hold-front.modern@2x.webp` | 2240 x 60 |

## Rebuilding

`bash make_final.sh <empty folder for film frames>` (needs uv and ffmpeg) cuts the Codex paintings `f-m1..3` (Modern) and
`f-c1..3` (Classic; made from the Modern ones cell by cell) with `build_game.py`, writes `rows.json`, then draws
`strangler-vine-final.jpg` and `strangler-vine.mp4` from the game files with `preview.py`.
