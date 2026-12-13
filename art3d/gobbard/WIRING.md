# Gobbard (IC9) game sheets: how to wire them in

Not wired yet (the Pit branch is being reworked). This note lists the files, the layout and the code places that
must change. Server side already knows the monster: `server/src/config/PitConfig.ts` `PIT_MONSTER_1 = { id: "IC9",
name: "Gobbard" }`, and `web/src/game/inferno/pitText.ts` names it.

## Files (in `art3d/gobbard/sheets/game/`, copy to `server/public/assets/monsters/`)

| File | Look | Size | Notes |
|---|---|---|---|
| `gobbard-anim@4x.png` | Modern, High | 7680 x 4480 | ~18 MB, NOT in git (over the 10 MB rule); rebuild with the scripts below or take it from the worktree |
| `gobbard-anim@2x.png` | Modern, Medium | 3840 x 2240 | |
| `gobbard-anim.png` | Modern, Low (1x) | 1920 x 1120 | |
| `gobbard.png` | Classic (1x) | 1920 x 1120 | the Classic look's sheet, the `file` of the table row |
| `gobbard@2x.png` | Classic 2x | 3840 x 2240 | spare; nothing reads it today |
| `gobbard-blob@4x.png`, `@2x`, `gobbard-blob.png` | Modern projectile | 8 frames of 16 x 16 at 1x | spin frames in one row, centre (8, 8) |
| `gobbard-blob-classic.png` | Classic projectile | 8 frames of 16 x 16 | |
| `gobbard-game-layout.json` | | | every number below, machine-readable |

The sheets are heavier than the painted Inferno sheets (1x 1.6 MB for 20 rows vs Grokus 0.37 MB for 12 rows: 3D
texture detail). If that matters for Low/Medium, a lossy palette pass (pngquant) on the copies is the first thing
to try; check the shadow edges after it.

## Layout (the same as Grokus / Sabnox / King Wormzer, plus 8 idle rows)

- Cell 64 x 56 at 1x, anchor (28, 37) = the ground point under the body centre. 30 columns x 20 rows.
- 30 headings, `directionOffset` 0: column `c` faces screen angle `12 * c` degrees (y down, clockwise): 0 right,
  7-8 toward the viewer, 11 front-left, 15 left, 22-23 away. Same rule as the Inferno sheets (`directionColumn`).
- Rows: 0 idle stand; 1-6 walk (8 ticks a frame); 7-11 attack (4 ticks a frame), **strike = row 9 = attack frame 2**
  (mouth wide open as the blob leaves; the rows are body only, no blob); 12-19 an optional animated idle
  (pouch pulse, gulp, blink; 8 frames, row 12 = row 0). The first 12 rows alone are the standard Inferno layout.
- Soft ground shadow baked in, toward the lower right, like the Inferno sheets: the table row needs `shadow: null`.
- Size at 1x (alpha > 128, `scripts/measure_size.py`): mean body area 561 px (King Wormzer 569, Grokus 602,
  Sabnox 291); front-left box 30.0 x 25.2; largest box 35.0 x 28.8. Round 2 was 1080 px, 45.5 x 38.5.
- Classic `gobbard.png` has exactly the same layout, so the Classic look can use the same table row.

## Code places to change (none changed on this branch)

1. **Sheet table row** for `IC9`: Gobbard has no Flash original, so it is not in the generated
   `web/src/game/attack/monsterSpriteData.ts`. Add a hand-written module like `krampusSprites.ts` (e.g.
   `gobbardSprites.ts`) exporting a `MonsterSheet`: key/family `IC9`, `file: "monsters/gobbard.png"`, width 1920,
   height 1120, frameWidth 64, frameHeight 56, columns 30, rows 20, anchorX 28, anchorY 37, directions 30,
   directionOffset 0, animations `idle {0,1,8}`, `walk {1,6,8}`, `attack {7,5,4}` (or idle `{12,8,6}` for the
   animated idle), movement `ground`, shadow `null`, skins `[]`.
2. **`spriteFor`** in `web/src/game/attack/monsterSprites.ts` (~line 755): it reads `MONSTER_SPRITES[creatureId]`
   directly for creeps; make it also find the new row (e.g. `MONSTER_SPRITES[id] ?? GOBBARD_SPRITES[id]`). Check the
   other direct `MONSTER_SPRITES[...]` readers too (`YardLifeLayer.ts` ~538, `AttackBattleLayer.ts` ~3073 read the
   shadow sheet only, so they are fine with `shadow: null`).
3. **`REPAINTED_SHEETS`** (same file, ~line 998): `"monsters/gobbard.png": "monsters/gobbard-anim@4x.png"`.
4. **`REPAINT_LAYOUTS`** (same file, ~line 156): an entry for `"monsters/gobbard.png"` with the same cell, anchor,
   rows 20, the animations, and `strikeFrame: 2` (the strike frame only reaches the game through this table).
5. **`web/src/game/attack/sheetVersions.ts`**: regenerate with `web/tools/sheet_copies.py` so the three
   `gobbard-anim` copies get a `?v=`; `monsterSpriteData.test.ts` fails if it is stale.
6. **Tests**: `monsterAnimLayout.test.ts` lists every sheet with a layout ("ships only the ... layouts"); add
   Gobbard there and a "layout matches the animated PNG" case like Sabnox / King Wormzer.
7. **Projectile**: `web/src/game/attack/creepFx.ts` `ProjectileStyle` (~line 221) and `STYLE_BY_MONSTER` (~223):
   a new `gobbard` style drawing `gobbard-blob*.png` (Classic: `gobbard-blob-classic.png`), spinning through its 8
   frames. Gobbard is a mortar (range 280, splash, lobs over walls): today's shots fly straight for
   `PROJECTILE_TICKS`; a high arc is new drawing code. Spawn it at the mouth on the strike row (row 9): the open
   mouth sits roughly 12-16 px above the anchor and a few px toward the facing at 1x (measure on row 9 before
   wiring).
8. **Stats, catalogue, portrait**: combat stats (`web/src/game/combat/rules/stats.ts`, `infernoMonsters` tests),
   `monsters/monsterCatalogue.ts`, the Hatchery / Locker portrait (`web/public/portraits/IC9.webp`) and
   `quality.ts` copies are outside this art branch.

## Rebuild

From `art3d/gobbard/` (`gpu_run.sh` takes and frees a GPU lock; about 2.5 min a look on GPU 0):
`scripts/gpu_run.sh "blender -b -noaudio --python-exit-code 1 -P scripts/render_game_sheets.py -- --look modern"`
(and `--look classic`),
then `python3 scripts/pack_game_sheets.py`, `python3 scripts/verify_game_sheets.py`,
`python3 scripts/measure_size.py sheets/game/gobbard-anim@4x.png 64 56 30 0`.

The round 2 16-heading sheets (`sheets/gobbard-L1-*`, `sheets/gobbard-blob@*`) are superseded by `sheets/game/`
(old size and look); they are still on the branch and can be deleted.
