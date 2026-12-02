# Lab-ability effects: the take B style ("Vicious Kinetic", tuned)

The rules every Monster Lab ability's painted effect follows. The owner chose take B, tuned, from the pilot (Fink's
Claws and Bandito's Whirlwind, 30 Nov to 1 Dec 2026). The per-ability plan for the other 21 is
[labfx-b-ability-plan.md](labfx-b-ability-plan.md); the filming rig is [tools/labfx/README.md](../tools/labfx/README.md).
Worked examples: `web/src/game/attack/labFx/abilities/C4.ts` (Fink) and `C7.ts` (Bandito).

## The owner's decisions

These come from the grilling on 30 Nov and the desk on 1 Dec.

- **Scope.** All 23 Lab abilities get painted-kit effects: 15 on the surface (C1 to C17) and 8 from the Infernal Lab (IC1 to IC8).
- **What a kit is.** 3 to 6 painted pieces per ability.
  - Codex sol paints them, in several takes.
  - neon art-directs.
  - Code moves them as particles (the AbilityBits system).
- **Flipbooks.** Only for moments that change shape: Project X's burst, Slimeattikus's split, maybe King Wormzer.
- **Style.** Take B, tuned: paint over ink, never added light that sums to white.
  - Classic uses the same effects in a dusty palette, and they must be clearly visible, not faint.
- **Today's rings go.** The yellow, blue and orange rings were invented in #352; they are not Flash.
  - Each ability loses its ring when it gets its effect.
  - Korath's quake rings are real Flash and stay.
- **Real numbers.** Effects follow the real targets, true radius and timing, and grow at Lab levels 2 and 3.
- **Hit flash on area-ability targets.**
  - Soft, and capped per unit (about 3 a second) and across a crowd.
  - Off under "Reduce effects".
  - Modern only.
- **Lasting statuses** (venom, weaken, swarm, burn):
  - Keep the status sticker, plus a burst when the status lands.
  - Burning buildings may keep flames.
- **Instants** (thorns, crits, dodge, blink): a short burst.
- **No new sounds.** Battle results stay the same, with no rules version change from this work. Drawing only.
- **Video for every ability.** The owner can't judge an effect without seeing it in game, so every ability gets real-attack video.
- **The owner's picks (desk, 1 Dec 2026, after seeing every ability's clip).**
  - Take B for 13: Fink C4, Bandito C7, Eye-ra C5, Fang C8, Project X C11, D.A.V.E. C12, Wormzer C13, Teratorn C14, Valgos IC4, Balthazar IC5, Grokus IC6, Sabnox IC7, King Wormzer IC8.
  - Today's look for 9, also in take B: Pokey C1, Octo-ooze C2, Bolt C3, Ichi C6, Brain C9, Crabatron C10, Slimeattikus C17, Spurtz IC1, Zagnoid IC2. Their take-B code and sheets left the build (git history keeps them, on `feat/labfx-b2` and `feat/labfx-b3`).
  - Malphus IC3: a dodge shows only a plain "0" damage number, in every look, also under `?labfx=off` (no word, no slash).
  - Take B is on for every player from beta 10 (owner, 2 Dec 2026). `?labfx=off` shows today's look, for before-and-after films; `?labfx=a` and `?labfx=c` show the pilot's other takes (Fink and Bandito).

## Paint over ink

Take B's pieces are mostly **light paintings**: white and silver-grey on pure black, with alpha taken from brightness. Code tints them.

### Every pale stroke has an ink copy under it

- The ink copy is a dark copy of the same painting, drawn first and moving with the stroke:
  - the same cell, delay, life, `from` and `low`
  - 6 to 15% larger
  - a touch taller (`squash`)
- Both are laid on with **normal blend** (`blend: "normal"`). They are paint, not light.
  - The ink makes a pale stroke read on bright ground: sand, stone roofs, explosion smoke.
  - Nothing ever adds up to white, however many overlap.
- A shared test checks this for every take-B kit (`abilities/index.test.ts`).

### Modern only: a soft additive glow on top

- It is the same painting tinted `main`, alpha 0.4 to 0.55, marked `look: "modern"`, with `low: false`.
- **Crowds:**
  - With two other copies of the move close by, it thins to about 30% (`thin`).
  - From three, it is gone (`crowd`).
  - Ground pieces drop out from four.
- `crowdDamping` (C7.ts) also fades the whole move a little with each neighbour:
  - the low set of pieces from 3 neighbours
  - one copy of each piece from 6

### Classic: no added light at all

- Every piece is paint.
- The same pieces in a dusty palette, at **full** strength. Classic is never toned down.
- The shared test checks that any piece laid on as light is Modern-only.

### Solid paintings

Solid paintings (magenta-keyed, painted per look) are allowed for physical matter: acid globs, venom drops, rock chips, fire tongues.
- Draw them as they are (`light: false, tint: "solid"`).
- Paint a Modern and a Classic version (a two-look sheet).
- Keep them few. B's identity is the kinetic light strokes.

## Palettes

Every colour is a ramp over the piece's life (first entry at birth, last at death).

| Ramp | Use |
|---|---|
| `ink` | Dark, saturated under-paint |
| `core` | The pale stroke |
| `main` | The glow, and secondary strokes |
| `accent` | Sparks and needles |
| `hit` | The soft flash on what it struck (Modern only) |

### Built so far

| | Look | ink | core | main | accent | hit |
|---|---|---|---|---|---|---|
| Fink (teal + pink) | Modern | #063C44 → #0A6670 | #CFFAFE → #8FF5EA | #E9FFFB → #1CF2D8 | #FF8EC4 → #FF77B7 | #30F0D8 |
| | Classic | #134E4A → #1D6660 | #B8ECE6 → #9EE6DF | #B4E4DC → #5EA89E | #E07AA0 → #D95B8A | #5DA69B |
| Bandito (lilac + violet) | Modern | #3B1554 → #5A1C9C | #FDF9FF → #E9D5FF | #F2DCFF → #B980FF | #F6C4FD → #F0ABFC | #C459FF |
| | Classic | #4A1D5C → #5E2E72 | #E8DAF0 → #DCC6E8 | #C9BCD4 → #7D5B99 | #D69AC8 → #C77DBA | #8A5CA8 |

### Making a palette for a new ability

- **One colour family per ability, distinct from its neighbours.** Fink is teal, Bandito is lilac; see the plan for the others. Two moves that can show at once must never share a family.
- **Modern:** a saturated, near-black ink of the family's hue, and a pale core that is almost white with a tint of the hue.
- **Classic:** the same hues, about 30 to 40% less saturated and a little darker.
  - **The ink is the hue's dark, never grey.** In neon's round 3, Classic Bandito read as "grey lint" until its ink became a richer plum (#4A1D5C).
  - Pale strokes take a light tint of the hue (seafoam #9EE6DF, lilac #DCC6E8), not bone white.

## Size, numbers and growth

- **Follow the engine's numbers.**
  - **Reach:** an area move fills its true reach and no more, so every piece ends inside the circle.
    - The radius comes from the event (`splash.radius`) or from `specialMoves.ts`.
    - A piece's reach is its painting's farthest pixel, which `build_sheet.py` prints.
    - Test it (C7.test.ts `whirlExtent`).
  - **Targets:** one strike per target really hit (`splash.hits`, the hurts before it).
  - **Timing:** over before the next swing (`swingGap`), so a faster rank never stacks.
- **Growth with Lab level:**
  - Size grows ×1, ×1.08, ×1.18 (`RANK_SIZE`).
  - Strength grows 0.85, 0.95, 1 (`RANK_ALPHA`).
  - Extra pieces join at level 2 (`from: 2`) and level 3 (`from: 3`).
  - The growth must be clearly visible from L1 to L2 to L3. Bandito's vortex grows 0.74, 0.87, 1.

## Caps

- **Pieces.**
  - One budget for every Lab effect on screen: 220 pieces alive on full effects, 70 on low (the `LabFx` player).
  - Per event, aim for 10 pieces or fewer on full and 4 or fewer on low.
  - Mark the pieces low effects keep with `low: true`: the ink and stroke of the main shape, never the glow.
  - Thirty L3 Banditos stay under 160 pieces on full and under 70 on low (`AttackBattleLayer.labFx.test.ts`).
- **Hit flash** (`FlashGate`, kit.ts):
  - Each monster or building flashes at most every 334 ms (3 a second).
  - At most 4 flashes start across the whole screen in any 250 ms.
  - A flash is 125 ms long, with a soft 0.5 peak.
  - It only shows in Modern with full effects (`context.flashes`).
  - The caps are on the wall clock, so they hold at 2x speed.
- **Crowds.** A 30-monster crowd at L3 must not turn into a white blur or a strobe. `tools/labfx/whiteout.py` measures the near-white share; today's rings sit at about 3.8% at 200%.

## What each kind of ability looks like

| Kind | Examples | The effect |
|---|---|---|
| **Area move** | Fink's extra strikes, Bandito's whirl, Wormzer's pop-up, Grokus, King Wormzer, Project X's spores, Eye-ra's airburst | Drawn on the `splash` event and fills its true radius. Today's rings for that splash are skipped automatically: the player returns true. Its targets flash softly (Modern). |
| **Lasting status** | venom, weaken, swarm, burn | The status sticker stays. The effect is a burst when the status lands (or when it ticks, sparingly). Read the snapshot flag each frame (`update`, `host.creeps()`); events say little here. A burning building may keep flames. |
| **Instant** | thorns, crits, dodge, blink | A short burst (150 to 250 ms) at the moment. Blink skips its blue rings when drawn. The numbers and the word "Dodge" stay; they are not the effect's to drop. |
| **On death** | Octo-ooze's ooze, Slimeattikus's split, Project X | A burst at the `death` (by monster id and rank). A shape-changing moment may use a short flipbook (`frames` in a piece spec). |
| **Passive** | Fury, Regeneration, Monster Hunter, Rockets | Nothing is emitted, so drive it from state: Spurtz's time on the field, Zagnoid's health rising, Balthazar's `hurt`s on monsters. Keep it quiet, an occasional accent, never a constant aura on every monster. |

## Painting a kit: the sol prompt template

Paint one sheet per ability, light pieces on black. Run several takes, as separate jobs or 4 takes of one piece on a sheet.

- **Folder:** `art-samples/labfx/b/<id>/<job>/prompt.txt`.
- **Run:** `tools/labfx/sol.sh art-samples/labfx/b/<id>/<job> <reference images...>`. It calls `codex exec -m gpt-6.1-sol` and writes `<job>/sheet.png`; that painting is not kept in git.
- **References:** attach `art-samples/labfx/b/style-ref.png` (the pilot's light pieces, for the style) and the monster's portrait (`server/public/assets/monsters/<id>-portrait.jpg`).
- **Shared paintings:** a painting that several abilities cut pieces from goes in `art-samples/labfx/b/shared/<name>/`. Its `sheet.png` is kept in git there, so every worktree can cut it.
- **The prompt that produced B's pieces** (the slots to fill in are in capitals):

```
Generate an image using your image generation tool (one image only, 1536x1024, landscape). Save the final PNG as sheet.png in the current working directory.

It is a SPRITE SHEET of N separate LIGHT effect pieces for the browser game Backyard Monsters Revamped, in a grid of 3 columns x 2 rows, for MONSTER's Lab ability "ABILITY" (WHAT IT DOES IN ONE LINE). The background of the WHOLE image is flat PURE BLACK (#000000), no gradient, no stars, no texture. The pieces are painted in bright WHITE and silver-grey only (no colour at all): the game tints them in code and lays each over a dark ink copy of itself, and black means fully see-through. Match the attached reference sheet: aggressive, sharp, menacing painterly brushwork, torn edges; no smooth geometric rings, no cartoon icons, no vector outlines.

Row 1:
1. PIECE ONE (shape, which way it lies, how thick, what it must read as at 40-60 px).
...

Keep each piece fully inside its own cell, centred, with clear empty space around it and never touching another piece. No text, no labels, no numbers, no grid lines, no frames, no borders around pieces.
```

- **For solid pieces,** use the magenta version: flat #FF00FF ground, Modern 3D-painted style, then repaint the sheet for Classic. Both are in `art-samples/labfx/prompts.md` (take A's a-solid-m and a-solid-c).
- **Things the pilot learned:**
  - Say how a piece lies (horizontal for anything stretched between two points).
  - Say how thick it must be at game size. The first whip was a hairline that vanished at 100% zoom.
  - Ask for no colour in light pieces.
  - A piece stretched between two points needs a floor on its drawn length (`minSpan`, 56 px for Fink's whip), or close targets shrink it into the impact burst.
  - Hold a stroke at full strength, then fade it fast (Fink's whip: 145 ms full, then gone in 85 ms). A long half-strength fade reads as a muddy smear.
- **Cutting the sheet:**
  - `art-samples/labfx/b/<id>/cut.json` says which painting cell becomes which game cell.
  - `python3 -I tools/labfx/build_sheet.py art-samples/labfx/b/<id>/cut.json --preview /tmp/x.png` writes `server/public/assets/fx/labfx/b/<id>.webp` and prints the `sheet` block (cells, columns, reach) to paste into the ability's kit.
  - Light pieces are cut with gamma 0.6, which makes the soft strokes denser so they read as paint.

## The neon loop

neon (Antigravity, `gemini-4-neon-high`) is the art director. Run it from a folder holding the pictures, with the prompt in `prompt.txt`:

```
cd labfx-neon/<round> && agy -p "$(cat prompt.txt)" --model gemini-4-neon-high --mode plan > neon-out.md 2> neon-err.log
```

Always start the prompt with "Do NOT run any shell or terminal commands. Answer in Markdown only; do not edit or create any files." and name the pictures for it to open.

1. **Directions.** Give it the style note, the ability's real behaviour and today's look. Ask for the piece list (3 to 6 pieces), motion, L1 to L3 growth, colour family and Classic notes. For the 21, this round is already done: see the plan.
2. **sol paints** several takes.
3. **neon picks.** Show it the takes as the game lays them: tinted, over dirt and over a dark roof, at 100% and 200%. The pick for Fink's whip is in `labfx-neon/whip/`.
4. **Wire and film.** Film the "Today | New" clips (tools/labfx).
5. **neon critiques the footage.** Give it frame grids of the clips (`panels.py --tile`). Ask for:
   - what still fails, by picture and frame
   - at most 6 problems, ranked, each with a code-only fix (alpha, hex, px, ms, blend, drop or add a piece)
   - any repaint, said exactly
6. **Apply, refilm, and repeat once if needed.** Then the owner sees the clips on the desk.

## Building one ability, step by step

1. Read its line in `docs/labfx-b-ability-plan.md` and confirm its numbers in `web/src/game/combat/rules/specialMoves.ts` and `engine.ts`.
2. Paint the kit (sol, several takes), have neon pick, and cut it with `build_sheet.py`.
3. Write `web/src/game/attack/labFx/abilities/<id>.ts`, replacing its `notYet(...)` stub:
   - a kit type, its take-B kit (`sheet` + `pieces` + Modern/Classic palettes) and a `play(kit, context)` that answers events (`event`) and/or reads statuses each frame (`update`)
   - export it as `LAB_FX = defineLabFx({...})`
   - `abilities/index.ts` already lists every id. Do not edit it.
4. Add `abilities/<id>.test.ts`: it follows the real numbers (targets, radius, timing), grows L1 to L3, has fewer pieces on low, and stays inside its reach. `abilities/index.test.ts` checks the sheet, the cells, the ink and Classic for you.
5. Film it (tools/labfx/README.md): Today | New for L1 to L3, Modern and Classic, at 100% and 200%, plus a crowd fight for area moves.
6. **What the context gives you** (`kit.ts`):
   - drawing: `emit` (upright pieces, or `ground: true` under the monsters) and `emitFlat` (laid in the ground's plane)
   - events: `splashHurts` and `host.creep(id)` (rank, friendly, swingGap, feet, snapshot)
   - other helpers: `host.creeps()`, `host.buildingsNear(at, reach, skip)` (with `wall`), `host.building(id)` (middle, wall, standing), `host.battle()` (read-only engine), `flashCreep`, `flashBuilding` and `record`
   - If you need something else from the battle screen, ask the lead before touching `AttackBattleLayer.ts`, so the three batches don't collide there.
