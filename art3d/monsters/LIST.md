# Normal monsters in 3D: the list

Written from the game's own tables by `kit/make_list.ts` (machine copy: `kit/layouts.json`); rerun it if they change.
28 sheets: 18 overworld monsters plus Slimeattikus's mini (C18) and D.A.V.E.'s gold sheet, and 8 Inferno ones.
Gobbard (IC9) is already 3D and left out. The Giant Pokey present draws its own files (`monsters/giant-pokey/`), not this list.
The looter (C200) has only its Flash sheet, no painting, and is left out.

## Which file the Modern look draws

`spriteFor(id)` finds the Flash row in `monsterSpriteData.ts`; `modernSheet()` in `monsterSprites.ts` swaps the file for the
one in `REPAINTED_SHEETS` (the `*-anim@4x.png` below, in `server/public/assets/`), and `REPAINT_LAYOUTS` gives the cell,
anchor and rows. Quality: High = `@4x`, Medium = `@2x` (phones and tablets never above it), Low = the plain name (1x).
Battle, the yard's pens, raids, the guide and tower effects all go through the same two functions.
The Classic look draws the Flash file and is never touched.

## Shared by every sheet

- Column `c` faces `c x 360 / headings` degrees on screen, clockwise, y down: 0 right, a quarter = toward the viewer, half = left.
- Standard rows (12): 0 stand, 1-6 walk (8 ticks a frame), 7-11 attack (4 ticks a frame; the hit lands on the third, row 9).
  80 ticks a second. No separate idle animation today: the monster freezes on row 0. The 3D sheets keep these rows in
  place and add 8 idle rows after them (as Gobbard and Krampus do).
- Flap rows (8, Teratorn and Vorg): 0-2 wing beat (3 ticks a frame; row 0 is also the landed pose), 3-7 attack (hit on row 5).
- Ground monsters have a soft shadow painted into the cell. Flyers have none: the game draws `shadow`/`bigshadow` on the
  ground and lifts the body itself (Balthazar 108 px, the other three 144 px).
- No monster has its own icon sheet for battle; portraits are separate pictures and stay.
- Frost: 8 monsters also need a blue copy in `monsters/frost/` (Christmas tribe), made cell for cell from the finished sheet
  by `web/tools/frost-kit/frost_sheets.py`.

## Suggested order

By how many yards house the monster: 3,219 main yards in the 15 Nov 2026 test copy of the database (totals only). That copy
holds almost no Inferno armies, so the Inferno ones are in Locker order, burrowers last. Slimeattikus's mini goes with him.

| # | Id | Name | Yards | Painting (Modern) | Cell 1x | Anchor | Columns / headings | Rows | Shadow | Frost | Shot | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | C1 | Pokey | 1964 | pokey-anim@4x.png | 36 x 29 | 14, 22 | 30 / 30 | 12 | in the cell | yes | - | Bouncing ball, no legs: the walk is a hop. Batch 1 |
| 2 | C12 | D.A.V.E. | 7 | dave-anim@4x.png | 77 x 60 | 33, 41 | 30 / 30 | 12 | in the cell | - | - | Tracks, two shoulder cannons that swing up and forward to fire; rockets are a lab power (projectile drawn by the game). Batch 1 |
| 3 | C14 | Teratorn | 151 | teratorn-anim@4x.png | 40 x 44 | 21, 24 | 32 / 32 | 8 | game: shadow | yes | fireball | Flies. Row 0 also stands in the pen. Fireball drawn by the game. Batch 1 |
| 4 | C7 | Bandito | 482 | bandito-anim@4x.png | 41 x 40 | 17, 29 | 30 / 30 | 12 | in the cell | - | - |  |
| 5 | C4 | Fink | 465 | fink-anim@4x.png | 46 x 42 | 21, 31 | 30 / 30 | 12 | in the cell | - | - |  |
| 6 | C2 | Octo-ooze | 461 | octo-anim@4x.png | 55 x 36 | 27, 23 | 30 / 30 | 12 | in the cell | - | - |  |
| 7 | C5 | Eye-ra | 437 | eyera-anim@4x.png | 40 x 32 | 18, 24 | 30 / 30 | 12 | in the cell | yes | - | Explodes; rows only show the lunge |
| 8 | C6 | Ichi | 437 | ichi-anim@4x.png | 47 x 38 | 21, 29 | 30 / 30 | 12 | in the cell | yes | - | Painting is mirrored (MIRRORED_HEADINGS): a 3D sheet must face true and leave that table |
| 9 | C3 | Bolt | 434 | bolt-anim@4x.png | 42 x 38 | 13, 30 | 30 / 30 | 12 | in the cell | - | - |  |
| 10 | C17 | Slimeattikus | 395 | slimeattikus-anim@4x.png | 64 x 48 | 34, 32 | 32 / 30 | 12 | in the cell | - | - | Splits into C18 when it dies |
| 11 | C18 | Slimeattikus (mini) | - | slimeattikusmini-anim@4x.png | 40 x 32 | 20, 22 | 32 / 30 | 12 | in the cell | - | - | Not hatchable, spawned by C17; same model as C17, smaller. No portrait |
| 12 | C9 | Brain | 392 | brain-anim@4x.png | 46 x 38 | 22, 25 | 30 / 30 | 12 | in the cell | yes | - |  |
| 13 | C8 | Fang | 391 | fang-anim@4x.png | 46 x 42 | 22, 30 | 30 / 30 | 12 | in the cell | yes | - | Painting is mirrored (MIRRORED_HEADINGS): a 3D sheet must face true and leave that table |
| 14 | C10 | Crabatron | 380 | crabatron-anim@4x.png | 57 x 39 | 25, 30 | 30 / 30 | 12 | in the cell | yes | - |  |
| 15 | C16 | Vorg | 374 | vorg-anim@4x.png | 52 x 56 | 32, 46 | 32 / 32 | 8 | game: shadow | yes | vorg | Flies, heals; green shot drawn by the game |
| 16 | C11 | Project X | 354 | projectx-anim@4x.png | 68 x 47 | 34, 34 | 30 / 30 | 12 | in the cell | - | - |  |
| 17 | C15 | Zafreeti | 207 | zafreeti-anim@4x.png | 76 x 88 | 38, 47 | 32 / 32 | 12 | game: bigshadow | - | zafreeti | Flies, heals; green shot drawn by the game |
| 18 | C19 | Rezghul | 125 | rezghul-anim@4x.png | 64 x 56 | 34, 49 | 32 / 30 | 12 | in the cell | - | fireball | Ranged; raises dead monsters |
| 19 | C13 | Wormzer | 64 | wormzer-anim@4x.png | 56 x 41 | 27, 31 | 32 / 30 | 12 | in the cell | - | - | Burrows (game hides it and draws the mound) |
| 20 | IC1 | Spurtz | - | spurtz-anim@4x.png | 36 x 42 | 18, 26 | 32 / 32 | 12 | in the cell | - | - | The Flash sheet has 30 columns, the painting 32 |
| 21 | IC2 | Zagnoid | - | zagnoid-anim@4x.png | 76 x 58 | 32, 38 | 30 / 30 | 12 | in the cell | - | - |  |
| 22 | IC3 | Malphus | - | malphus-anim@4x.png | 63 x 47 | 31, 27 | 30 / 30 | 12 | in the cell | - | - | Jumps; the game moves it, the rows only pose it |
| 23 | IC5 | Balthazar | - | balthazar-anim@4x.png | 68 x 65 | 34, 38.5 | 30 / 30 | 12 | game: shadow | - | - | Flies. No idle row (walk starts at row 1) |
| 24 | IC6 | Grokus | - | grokus-anim@4x.png | 68 x 51 | 33, 30 | 30 / 30 | 12 | in the cell | - | - |  |
| 25 | IC7 | Sabnox | - | sabnox-anim@4x.png | 58 x 48 | 29, 29 | 30 / 30 | 12 | in the cell | - | fireball | Ranged; fireball drawn by the game |
| 26 | IC4 | Valgos | - | valgos-anim@4x.png | 67 x 44 | 17, 25 | 30 / 30 | 12 | in the cell | - | - | Burrows |
| 27 | IC8 | King Wormzer | - | kingwormzer-anim@4x.png | 68 x 56 | 34, 33 | 30 / 30 | 12 | in the cell | - | - | Burrows |
| 28 | C12Gold | D.A.V.E. (gold, max level) | - | dave-gold-anim@4x.png | 77 x 60 | 33, 41 | 30 / 30 | 12 | in the cell | - | - | Same model, other materials. The table has it but nothing in web/src asks for it today, so no player sees it |
