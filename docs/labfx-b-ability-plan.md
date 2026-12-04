# Lab-ability effects, take B: the plan for the other 21 abilities

This is neon's art-direction pass for all 21 abilities still to paint. It was written by Antigravity (`gemini-4-neon-high`) on 1 Dec 2026, in one round (prompt and inputs in `labfx-neon/plan/`, not in git). Its inputs were:

- the style note, [labfx-style-b.md](labfx-style-b.md)
- take B's tuned footage
- the 21 monsters' portraits
- each ability's real behaviour, confirmed from the code

Fink (C4) and Bandito (C7) are already built: see `web/src/game/attack/labFx/abilities/C4.ts` and `C7.ts`.

**How to use it.** Each ability's section below is a starting brief, not a spec:
1. Paint the pieces with sol (several takes).
2. Have neon pick.
3. Film the result.
4. Let neon critique the footage. Its numbers (px, ms, hexes) are first guesses to tune on footage.
5. Where neon and the code disagree, the code wins. Re-check every number in `web/src/game/combat/rules/specialMoves.ts` before you build.

## The 21 as the code has them (confirmed 1 Dec 2026)

Units: the battle runs 80 ticks a second. Radii are screen px at 100% zoom (the yard's ground is drawn squashed 2:1, so a 60 px reach is a 120 x 60 ellipse on screen). "Today" is what the battle screen draws now; the yellow rings (three fading ellipses, 0.4 s) were invented and go away as each ability gets its effect. Status stickers (small icons over the health bar) stay. The engine's "visual events" are what an effect can react to; where there is none, the effect must read the monster's state each frame.

| Id | Monster | Ability | Real behaviour (Lab levels 1/2/3) | Events the screen gets | Today |
|---|---|---|---|---|---|
| C1 | Pokey | Swarm | While 5+ Pokeys of its side swing at the same target, each ranked one swings 10/20/30% faster. Re-checked every tick. | none; the monster's flag `swarming` | "swarming" sticker |
| C2 | Octo-ooze | Weakening Ooze | When it dies, whatever killed it (a tower or a monster) deals 5/10/15% less for 5 s; a new kill restarts the time, never stacks. | its `death`; later hits carry `reduced`; flags `weakened` (monster) / weakened towers list | "weakened" sticker on the monster or tower; "(-X)" in pale blue on numbers |
| C3 | Bolt | Teleportation | When the end of its route is within 150/300/450 px (and 5/10/15 waypoints), it blinks there in 10 hops (about 11 ticks, ~0.14 s), untargetable. | `blink{hop 1..10, x, y}` every hop | a 16 px blue ring per hop; body see-through and flickering |
| C5 | Eye-ra | Airburst | Its suicide blast does 120/130/140% and reaches every building within 102/110/119 px (and ground monsters within 108/117/126 px), falling off with distance. | one `hit` per building, then `splash{radius 102/110/119, hits}`, then `death` | Modern: a fireball explosion (keep its spirit); Classic: yellow rings |
| C6 | Ichi | Thorns | Each blow that hurts it sends 7/10/13% of the health lost back at the tower or monster that hit it. | tower: `thorns{tower, amount}`; monster: its `hurt` marked thorns | a damage number with a thorn mark |
| C8 | Fang | Venom | Each bite on a monster adds a venom stack; every 1 s it loses stacks x 10/20/30% of the first Fang's damage, for good. Buildings never. | plain `hurt` ticks; flag `poisonStacks` | "poisoned" sticker, growing with stacks; no tint |
| C9 | Brain | Invisibility | Cloaked while walking to its target and 0/4/8 s after arriving: towers and defenders skip it. | none; flag `invisible` | body at 30% alpha |
| C10 | Crabatron | Critical Hits | Each blow has a 10/15/20% chance of double damage. | `hit`/`hurt` marked `bonus` | "(+X)" in orange, number pops 1.45x |
| C11 | Project X | Acid Spores | When it dies, acid of 1x/2x/3x its damage within 60 px, falling to a fifth at the edge: enemy ground monsters, and buildings if it attacked. | `death`, then `splash{radius 60, hits}` | death splat + 60 px yellow rings |
| C12 | D.A.V.E. | Rockets | Range 140/180/220 (none at rank 0): it fires rockets, and can hit flyers. | its hits are `ranged` | two rockets with smoke and a pop (already a real effect) |
| C13 | Wormzer | Splash Damage | Each swing (once per target in a row) splashes 1x/2x/3x its swing within 100 px, falling to a fifth at the edge. | `splash{radius 100, hits}` | 100 px yellow rings (plus a small dirt blast when it pops up, every Wormzer) |
| C14 | Teratorn | Ricochet | After its fireball hits a building it jumps 1/2/3 times to the nearest building within 100 px, half as hard each jump. | `bounce{from, to, amount}` per jump | the fireball flies on building to building (a real effect) |
| C17 | Slimeattikus | Split | When it dies it leaves 2/2/3 copies at 25/35/35% health and half damage, within 60 px; copies never split. | only its `death`; copies appear with flag `splitCopy` | copies drawn at 0.7 size with a "split" sticker |
| IC1 | Spurtz | Fury | Each second on the field it gains speed, swing rate and damage, up to +5/8/20% at 20 s. | none | nothing |
| IC2 | Zagnoid | Regeneration | Heals 1/1.5/2% of its full health every second. | none; health rises | nothing (health bar fills) |
| IC3 | Malphus | Dodge | 10/20/30% chance to dodge any hit (tower, blow, trap, splash, thorns); damage-over-time always lands. | `dodge{monster, x, y}` | the word "Dodge" in pale gold |
| IC4 | Valgos | Wall Crusher | A blow on a wall also hits the 1/2/3 nearest standing walls within 60 px of it. | only the first wall's `hit`; the others just lose health | nothing for the extra walls |
| IC5 | Balthazar | Monster Hunter | Its blows on monsters do 2x/3x/3x; on buildings unchanged. | none (bigger `hurt`s) | nothing |
| IC6 | Grokus | Shockwave | Each blow also deals 30/45/60% of it, in full, to every other building within 60/70/80 px of Grokus. | `splash{radius 60/70/80, hits}` | yellow rings |
| IC7 | Sabnox | Burn | What it hits burns for 4 s, losing 10/20/30% of the blow a second; a new hit restarts it, never stacks. | monsters: plain `hurt` ticks + flag `burning`; buildings: nothing | monster: "burning" sticker + orange tint; building: nothing |
| IC8 | King Wormzer | Quake Splash | Each blow (once per target in a row) splashes buildings 1x/2x/4x within 60/80/100 px, falling to a fifth at the edge. | `splash{radius 60/80/100, hits}` | yellow rings |

Already done in take B: C4 Fink "Claws" (teal + pink: a barbed whip to each extra target, fang snap, needles) and C7 Bandito "Whirlwind" (lilac + violet: torn wind vortex on the ground, two orbiting tornado blades, needles). Korath's orange quake rings are real Flash and stay.

## Notes from the code (checked by the lead helper)

### Area moves: the hook

- **Area moves** (C5, C11, C13, IC6, IC8) arrive as `splash{moveId, radius, hits}`.
  - `context.splashHurts(event)` gives the monsters it hurt.
  - Buildings get no event each: use `host.buildingsNear(feet, radius, skip)`, as Fink does.
  - Returning true from `event` drops today's rings for that splash.
- **Eye-ra (C5):** its Modern splash is today's fireball (`blastFx.fiery`).
  - Returning true drops the fireball too.
  - To keep the fireball under the painted kit in Modern (neon's wish), return `context.classic` for C5: Classic then loses its rings, and Modern keeps the fireball.

### Events the effect can only add to

These events are never replaced; returning true from them changes nothing on screen:

- C3's `blink` is the exception: true skips its blue rings.
- C6 `thorns`, C10 `bonus`, C12 `ranged` hits, C14 `bounce` and IC3 `dodge` are add-only. Their numbers, rockets, fireball and the word "Dodge" stay.

### Abilities with no event of their own

Read the monsters each frame in `update(tick)` with `host.creeps()`:

| Ability | What to read |
|---|---|
| C1 | `snapshot.swarming` |
| C2 | `snapshot.weakened`, and `host.battle()?.weakenedTowers()` for towers (ids; `host.building(id)` places them) |
| C8 | `snapshot.poisonStacks` going up |
| C9 | `snapshot.invisible` |
| C17 | a new creep with `snapshot.splitCopy` |
| IC1 | the tick the creep was first seen. Fury grows each whole second, to its cap at 20 s. |
| IC2 | `snapshot.hp` going up |
| IC5 | Balthazar's `hit` with `creepTargetId >= 0` |

- Keep per-creep state in the player (a `Map` by creep id) and clear it in `clear()`.

### Buildings and walls

- **Sabnox (IC7)** has no burn event for buildings.
  - Start a 4 s timer per building on a ranked Sabnox's `hit` with `buildingId >= 0`, and restart it on the next hit.
  - `host.building(id)` gives the building's middle and whether it still stands; stop the flames when it falls.
  - A defending Sabnox burns monsters only.
- **Valgos (IC4):** the extra walls get no event.
  - On a ranked attacking Valgos's `hit` on a wall, look up the struck wall with `host.building(event.buildingId)`, then find its neighbours with `host.buildingsNear(...)` (`wall: true`).
  - The engine picks the nearest standing walls within `VALGOS_WALL_RADIUS` (60), measured between wall centres in yard units, not screen px. Convert before comparing, or the effect lands on the wrong walls.

### Flipbooks

- A flipbook (C11, C17, IC8) is one piece spec with `frames: [cells...]` (and `frameTicks` to loop), all in the ability's own sheet.
- Keep it to 4 frames.

### Shared pieces (section 2 below)

- Each ability has its own sheet, so a shared painting is cut into each sheet that uses it.
- **The five shared pieces in section 2 are painted** (1 Dec 2026, sol, 4 takes each, neon's pick). Do not paint them again.
  - Each painting is `art-samples/labfx/b/shared/<name>/sheet.png`, kept in git with its `prompt.txt`.
  - Each painting is a 2 x 2 grid of takes: index 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right.

| Shared piece | Folder | Pick (`index`) | A second variant, if wanted |
|---|---|---|---|
| Kinetic dart / needle | `shared/shared-needle` | 0 (a) | none |
| Torn shock-arc | `shared/shared-shock-arc` | 0 (a) | 2 (c): an echo wave, 50 px and up |
| Ground fissure | `shared/shared-fissure` | 1 (b) | 0 (a): a crack with no direction |
| Impact starburst | `shared/shared-star` | 0 (a) | 2 (c): grittier, for multi-hits |
| Splat ring | `shared/shared-splat-ring` | 0 (a) | 3 (d): a bigger double pulse |

- **The cell to add** to an ability's `art-samples/labfx/b/<id>/cut.json` (rename `name` to what the ability's pieces call it):

```json
{"name": "needle", "job": "../shared/shared-needle", "grid": [2, 2], "index": 0, "kind": "light", "gamma": 0.6}
```

- **neon's cutting notes:**
  - Pivot the needle on its tail's middle, and the fissure on its left (unbranched) root, so radial cracks fork outward.
  - The star and the ring carry a few stray specks at their edge, which makes their size read slightly small. Size them by `reach` (printed by `build_sheet.py`), not by the cell.
- **The sol runner,** for an ability's own pieces. Run it from the worktree root; run several jobs at once for several takes:

```bash
tools/labfx/sol.sh art-samples/labfx/b/<id>/<job> art-samples/labfx/b/style-ref.png server/public/assets/monsters/<id>-portrait.jpg
```

  - The job folder holds your `prompt.txt` (template in `docs/labfx-style-b.md`). sol writes `sheet.png` beside it, which is not kept in git; the prompt is.
  - Then cut the sheet: `python3 -I tools/labfx/build_sheet.py art-samples/labfx/b/<id>/cut.json --preview /tmp/<id>.png`.

### Colour clashes to watch

- **C1** raspberry vs Fink's pink accents: Pokeys and Finks often fight together.
- **IC5** blood garnet vs **IC7** crimson-plum (both Infernal).
- **C14** sunfire gold vs **IC2** honey citrine.

Check them in a mixed fight before the owner sees them.

---


All 21 remaining abilities follow `style-b.md`: **paint over ink** (`blend: "normal"` dark ink 6–15% larger under every pale light stroke; optional Modern-only `blend: "add"` glow at 0.40–0.55 alpha that drops in crowds; zero additive light in Classic), strict adherence to real engine numbers and reach, and per-event caps (≤10 pieces full / ≤4 low).

---

### C1 Pokey: Swarm
- **Kind and hook:** Lasting status; driven each frame by `host.creeps()` flag `swarming` (active when 5+ allied Pokeys hit the same target, +10/20/30% swing speed).
- **Colour family:** Raspberry Rose (distinct from Fink's teal+pink). Modern ink `#59082A → #8A0F44`, core `#FFE4F1 → #FF9ECA`, accent `#FF4D88 → #FF2A6D`. Classic ink `#5C1B36 → #75284A`, core `#E8C4D4 → #D9A5BC`, accent `#CC5A82 → #B3426B`.
- **Pieces (4):** `quill-arc` (light: curved barbed crescent lying horizontally, 6–8 px thick at 50 px; frenzy speed smear), `thorn-dart` (light: tapered needle-spike lying horizontally, 4–5 px core; outward swarm prickles), `huddle-spark` (light: jagged 4-point starburst, centered, 7 px limbs; activation snap), `rush-chevron` (light: twin swept V-streaks pointing right, 5 px thick; pace cue).
- **Motion:** On `swarming` turning true, emit `huddle-spark` (32 px, 180 ms) plus 2 `quill-arc`s (38 px, 220 ms) whipping around the Pokey toward its target; while swarming, fire 1 staggered `rush-chevron` or `thorn-dart` (24–30 px, 190 ms) every 700–950 ms per unit. Normal ink+core, Modern glow on `quill-arc`. Low keeps ink+core `quill-arc` on activation only.
- **L1 -> L2 -> L3:** L1: activation `quill-arc` + `huddle-spark` (×1 size, 0.85 alpha). L2: adds `rush-chevron` (`from: 2`, ×1.08, 0.95). L3: adds `thorn-dart` volley (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the "swarming" sticker; no rings to remove.
- **Classic and crowds:** Deep berry ink pops against brown roofs and grass. Because Swarm requires 5+ Pokeys, enforce strict staggered cadence (hash by creep id), drop Modern glow at 3 neighbours, and throttle ambient ticks to max 4 active Pokeys per target so 30 Pokeys never buzz into pink noise.
- **Flipbook?** No.

---

### C2 Octo-ooze: Weakening Ooze
- **Kind and hook:** On death + lasting status; driven by `death` (burst on death and killer), `weakened` monster flag / weakened towers list (5 s, -5/10/15% damage, refreshes), and `reduced` hits.
- **Colour family:** Abyssal Cerulean (matches pale-blue `(-X)` numbers). Modern ink `#0B2447 → #143F7A`, core `#E0F0FF → #96C8FF`, accent `#5EA8FF → #3888F0`. Classic ink `#1E3554 → #2D4A70`, core `#C6D8EB → #A8C2DE`, accent `#6B94BF → #547BA6`.
- **Pieces (5):** `sludge-whip` (light: sinuous horizontal tendril splash, 7–9 px thick at 55 px; lash toward killer), `ooze-crown` (light: torn radial splat ring flat-oriented, 8 px jagged rim; death burst), `drain-chevron` (light: downward-drooping torn streak lying vertically, 6 px thick; power-sap cue), `icy-needle` (light: sharp horizontal droplet dart, 4 px thick; splatter), `ooze-glob` (solid, 2-look magenta-keyed: glossy thick cerulean-slate slime blotch, 10–14 px chunky body; dripping splatter).
- **Motion:** On `death`, `emitFlat` `ooze-crown` (56 px ellipse, 260 ms) and 2 `ooze-glob`s arcing 18–34 px (300 ms); fire `sludge-whip` (stretched to killer, clamped 80 px, 240 ms) plus 2 downward `drain-chevron`s (34 px, 280 ms) on the weakened killer. On refresh or `reduced` hit (throttled ≥1.2 s per killer), 1 quiet `drain-chevron`. Normal ink+core, Modern glow on `sludge-whip` + `ooze-crown`. Low keeps `ooze-crown` + `drain-chevron`.
- **L1 -> L2 -> L3:** L1: `ooze-crown` + `drain-chevron` (×1, 0.85). L2: adds `sludge-whip` + `ooze-glob` (`from: 2`, ×1.08, 0.95). L3: adds `icy-needle` burst + second `drain-chevron` (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep "weakened" sticker and pale-blue `(-X)` numbers.
- **Classic and crowds:** Saturated navy ink keeps pale cerulean crisp over pale roofs; solid `ooze-glob` repainted dusty slate-blue. Crowd damping caps simultaneous death bursts to low-set from 3 nearby deaths; never strobes on weakened towers.
- **Flipbook?** No.

---

### C3 Bolt: Teleportation
- **Kind and hook:** Instant (multi-hop); driven by `blink{hop 1..10, x, y}` (~140 ms across 10 hops, range 150/300/450 px).
- **Colour family:** Electric Cobalt (distinct from Bandito's warm lilac and Octo-ooze's cold cerulean). Modern ink `#111659 → #202A99`, core `#E0E7FF → #9BB0FF`, accent `#4DF2FF → #00C8FF`. Classic ink `#252A5E → #363D7A`, core `#CBD2EB → #AEB9DE`, accent `#66B8C7 → #4D9DAD`.
- **Pieces (4):** `phase-tear` (light: jagged horizontal lightning-slash ribbon, 6–8 px thick at 50 px; connects hop to hop), `warp-claw` (light: torn crescent snap, 7 px thick; departure/arrival puncture), `volt-spike` (light: sharp forked needle lying horizontally, 4 px thick; trail crackle), `zip-knot` (light: tight spiky X-flash, 6 px arms; endpoint arrival pop).
- **Motion:** On hop 1, `warp-claw` (36 px, 180 ms) at launch; on hops 2–9, emit 1 `phase-tear` stretched from previous `(x, y)` to current `(x, y)` (width 14 px, 130 ms) plus every other hop a `volt-spike` (22 px, 140 ms); on hop 10, `zip-knot` (46 px, 200 ms) + `warp-claw` (44 px, 210 ms) at landing. Normal ink+core, Modern glow on `phase-tear` + `zip-knot`. Low keeps `phase-tear` (every 2nd hop) + `zip-knot`.
- **L1 -> L2 -> L3:** L1: `phase-tear` + `zip-knot` (×1, 0.85). L2: adds launch/arrival `warp-claw` (`from: 2`, ×1.08, 0.95). L3: adds `volt-spike` crackle along the 450 px leap (`from: 3`, ×1.18, 1.0).
- **Today's look:** Drop the invented 16 px blue hop rings (player returns handled); keep Bolt's see-through flickering body.
- **Classic and crowds:** Deep indigo ink gives lightning ribbons crisp comic snap in Classic without additive glow. When 20+ Bolts blink together, `crowdDamping` drops intermediate hop streaks to every 3rd hop and trims glows at 3 neighbours.
- **Flipbook?** No.

---

### C5 Eye-ra: Airburst
- **Kind and hook:** Area move + on death; driven by `splash{radius 102/110/119, hits}` (buildings 102/110/119 px; ground monsters 108/117/126 px) followed by `death`.
- **Colour family:** Solar Scarlet (matches Eye-ra's scarlet goo & amber eye). Modern ink `#5E0A06 → #99180F`, core `#FFEBD6 → #FFB37A`, accent `#FF5E2B → #FF3314`. Classic ink `#612119 → #7D2E24`, core `#EBD6C0 → #D9B696`, accent `#CC6845 → #B34D2E`.
- **Pieces (5):** `blast-rim` (light: ragged torn shock-arc covering ~140°, 9–11 px thick at 60 px; defines true blast rim), `pressure-ray` (light: wide tapered radial flame-lance lying horizontally, 8 px base; radiates outward), `core-star` (light: vicious multi-pronged detonation burst, centered, 9 px limbs; epicenter punch), `shrapnel-needle` (light: sharp splinter dart lying horizontally, 4 px thick; outer debris), `scorch-ring` (light: broken jagged ground-scorch arcs in a loose circle, 8 px thick; flat ground footprint).
- **Motion:** On `splash`, `emitFlat` `scorch-ring` expanding to exact `splash.radius` (204–238 px wide ellipse, 320 ms) + 3 rotating `blast-rim` arcs stopping inside `splash.radius` (260 ms); upright `core-star` (72–88 px, 220 ms) + 4–6 `pressure-ray`s (240 ms) + `shrapnel-needle`s to `splash.hits`. Soft Modern `flashBuilding`/`flashCreep` via `FlashGate`. Normal ink+core, Modern glow on `core-star` + `blast-rim`. Low keeps `scorch-ring` + `core-star`.
- **L1 -> L2 -> L3:** Radius genuinely scales 102 -> 110 -> 119 px; L1: `scorch-ring` + `core-star` + 2 `blast-rim` (0.85 alpha). L2: adds `pressure-ray`s (`from: 2`, 0.95). L3: adds 3rd `blast-rim` + `shrapnel-needle`s (`from: 3`, 1.0).
- **Today's look:** Keep Modern's real fireball underneath (paint kinetic strokes crisp around/over it); drop Classic's yellow rings completely so Classic gets the full scarlet painted detonation.
- **Classic and crowds:** Rich maroon-scarlet ink makes the blast explosive in Classic over smoke and roofs. Mass Eye-ra suicides drop ground `scorch-ring` at 4 neighbours and clamp glows so chain blasts never whiteout.
- **Flipbook?** No.

---

### C6 Ichi: Thorns
- **Kind and hook:** Instant (reactive reflect); driven by tower `thorns{tower, amount}` and monster `hurt` marked thorns (7/10/13% damage reflected).
- **Colour family:** Ochre Briar (echoes Ichi's horned desert hide). Modern ink `#4D2E05 → #824F0C`, core `#FFF4D4 → #F5D17F`, accent `#F5A623 → #D9820B`. Classic ink `#543A1B → #6E4E27`, core `#E6D9B8 → #D4C196`, accent `#C28D42 → #A6722D`.
- **Pieces (4):** `briar-quill` (light: sharp barbed thorn-lance lying horizontally, 6–7 px thick at 50 px; shoots back at attacker), `bristle-fan` (light: 3-spike outward quill cluster pointing right, 5–6 px spikes; Ichi's body recoil), `counter-snap` (light: jagged diamond puncture star, 6 px thick; hit pop on attacker), `splinter-barb` (light: tiny crooked thorn shard lying horizontally, 4 px thick; L3 scatter).
- **Motion:** On trigger, emit `bristle-fan` (34 px, 170 ms) on Ichi aimed toward the attacker, launch 1 `briar-quill` (stretched or streaking from Ichi to attacker, clamped 90 px, 180 ms), and pop `counter-snap` (28 px, 160 ms) on the attacker. Total duration ≤210 ms. Normal ink+core, Modern glow on `briar-quill`. Low keeps `briar-quill` + `counter-snap`.
- **L1 -> L2 -> L3:** L1: `briar-quill` + `counter-snap` (×1, 0.85). L2: adds `bristle-fan` on Ichi (`from: 2`, ×1.08, 0.95). L3: adds pair of `splinter-barb`s (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the damage number and thorn mark.
- **Classic and crowds:** Deep burnt-ochre ink keeps pale gold quills readable against tan sand and bright roofs. Throttle per-Ichi reflects to ≥200 ms visual cooldown when rapid towers fire, preventing multi-tower thorn strobing across crowds.
- **Flipbook?** No.

---

### C8 Fang: Venom
- **Kind and hook:** Lasting status (stacking DoT); driven via `update` reading monster flag `poisonStacks` (10/20/30% × stacks per 1 s, monsters only) and plain `hurt` ticks.
- **Colour family:** Bile Emerald (distinct from Project X's yellow-lime and Slimeattikus's moss jade). Modern ink `#063B1A → #0D6B2F`, core `#DCFFE6 → #82F5A8`, accent `#B8FF2E → #7AE617`. Classic ink `#194729 → #265E39`, core `#BFE3CA → #99CCA9`, accent `#99BF4D → #7CA138`.
- **Pieces (4):** `fang-arc` (light: twin curved fang-puncture slashes lying horizontally, 6–8 px thick at 50 px; bite delivery), `venom-splash` (light: jagged asymmetric spit fan pointing right, 6 px thick; toxin burst), `acid-wisp` (light: curling toxic fume curl lying vertically, 5 px thick; quiet DoT cue), `venom-drop` (solid, 2-look magenta-keyed: glossy emerald-chartreuse teardrop glob, 8–10 px chunky body; dripping poison).
- **Motion:** When `poisonStacks` increments on a monster, burst `fang-arc` (38 px, 200 ms) + `venom-splash` (34 px, 220 ms) + 1–2 falling `venom-drop`s (22 px, 280 ms). Do NOT flash on every 1 s tick: emit 1 tiny rising `acid-wisp` (22 px, 320 ms) only every 2.5 s while poisoned (staggered by creep id). Normal ink+core, Modern glow on `fang-arc`. Low keeps `fang-arc` on bite only.
- **L1 -> L2 -> L3:** L1: `fang-arc` + 1 `venom-drop` (×1, 0.85). L2: adds `venom-splash` (`from: 2`, ×1.08, 0.95). L3: adds 2nd `venom-drop` + `acid-wisp` on bite (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the growing "poisoned" sticker; still no unit tint.
- **Classic and crowds:** Forest-emerald ink cuts cleanly against red/brown defenders; solid `venom-drop` repainted dusty sage-emerald. Never strobes on 1 s poison ticks; crowd damping limits ambient wisps to 6 screen-wide.
- **Flipbook?** No.

---

### C9 Brain: Invisibility
- **Kind and hook:** Lasting status (stealth cloak); driven each frame by `host.creeps()` flag `invisible` (cloaked en route + 0/4/8 s after arriving).
- **Colour family:** Spectral Mulberry (deep shadow-violet, far darker and cooler than Bandito's bright lilac). Modern ink `#240A42 → #45157A`, core `#E8DEFF → #B899F5`, accent `#7A5CFF → #5538E6`. Classic ink `#36214D → #4B3066`, core `#CFC6E3 → #B5A8D1`, accent `#7D6BB8 → #64539E`.
- **Pieces (4):** `veil-ribbon` (light: thin torn horizontal mist-slash, 5–6 px thick at 50 px; cloak wrap), `shimmer-crescent` (light: sharp hollow C-arc, 6 px thick; phase shift), `psionic-shard` (light: narrow diagonal diamond dart, 4–5 px thick; decloak shatter), `hush-ring` (light: broken feathered ground-step arc, 6 px thick; subtle flat footstep pulse).
- **Motion:** When `invisible` turns true (spawn/re-cloak), fold 2 `veil-ribbon`s inward (40 -> 20 px, 240 ms) + `shimmer-crescent` (38 px, 220 ms). While arrived and still `invisible` (L2 4 s / L3 8 s), emit 1 quiet `hush-ring` (`emitFlat`, 30 px, 260 ms) every 2.0 s to signal active attack-cloak. When `invisible` flips false, snap outward with `shimmer-crescent` (48 px, 200 ms) + 3 `psionic-shard`s (24 px, 220 ms). Normal ink+core, Modern glow on `shimmer-crescent` only. Low keeps transition `shimmer-crescent` only.
- **L1 -> L2 -> L3:** L1: brief enter/exit `veil-ribbon` (×1, 0.85). L2: adds arrived-cloak `hush-ring` pulse + `shimmer-crescent` (`from: 2`, ×1.08, 0.95). L3: adds decloak `psionic-shard` scatter (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep Brain's 30% alpha cloaked body.
- **Classic and crowds:** Dark plum-indigo ink makes the brief cloak-in/decloak shatter clearly legible in Classic without turning Brain into a solid blob while hidden. In 30-Brain swarms, cap ambient `hush-ring`s to 5 alive screen-wide.
- **Flipbook?** No.

---

### C10 Crabatron: Critical Hits
- **Kind and hook:** Instant (proc on hit); driven by `hit` or `hurt` marked `bonus` (10/15/20% chance of 2× damage).
- **Colour family:** Tangerine Flare (matches orange `(+X)` crit numbers and Crabatron's orange shell). Modern ink `#5C1E04 → #9E3A0A`, core `#FFF0D4 → #FFBD6E`, accent `#FF7A1A → #FF5200`. Classic ink `#5E2C16 → #7A3D22`, core `#E8D5BC → #D6B792`, accent `#C9783E → #AD5E28`.
- **Pieces (4):** `pincer-cross` (light: savage twin curved X-claws biting inward, 8–10 px thick at 55 px; signature crab crit), `impact-lance` (light: sharp horizontal piercer streak, 6 px thick; heavy crunch line), `flare-star` (light: asymmetric 5-point vicious flash, 7 px limbs; center hit pop), `cinder-needle` (light: tapered spark dart lying horizontally, 4 px thick; flying crunch sparks).
- **Motion:** On `bonus` hit/hurt, snap `pincer-cross` (44 px, closing slightly 1.15× -> 0.95×, 190 ms) over impact point with `flare-star` (38 px, 160 ms), `impact-lance` slashing across at ±25° (54 px, 180 ms), and 2–3 outward `cinder-needle`s (24 px, 210 ms). Finishes well within `swingGap` (≤220 ms). Normal ink+core, Modern glow on `pincer-cross` + `flare-star`. Low keeps `pincer-cross` only.
- **L1 -> L2 -> L3:** L1: `pincer-cross` + `flare-star` (×1, 0.85). L2: adds `impact-lance` (`from: 2`, ×1.08, 0.95). L3: adds `cinder-needle` burst (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the orange `(+X)` label and 1.45× number pop.
- **Classic and crowds:** Burnt-umber/rust ink keeps the warm tangerine X-claws punchy over stone roofs and fire. Because crits proc at 10–20%, crowds stay naturally sparse; `crowdDamping` still trims glow at 3 simultaneous nearby crits.
- **Flipbook?** No.

---

### C11 Project X: Acid Spores
- **Kind and hook:** On death + area move; driven by `death` then `splash{radius 60, hits}` (1×/2×/3× damage within 60 px, falling to 1/5 at edge).
- **Colour family:** Radioactive Chartreuse (lime body + purple tentacles). Modern ink `#2B4504 → #4D7A08`, core `#F2FFBF → #C8FF3D`, accent `#D45EFF → #A82EE6`. Classic ink `#394D19 → #4F6926`, core `#D9E3A6 → #BECF74`, accent `#A864BF → #8C4BA3`.
- **Pieces (5):** `spore-rupture` (light, **4-frame flipbook**: tight bubbling pod -> violent outward jagged acid burst -> torn radial froth -> dissolving wisps, 8–10 px thick at 60 px; hero detonation), `acid-pool` (light: ragged organic splat ring flat-oriented, 8 px jagged rim; marks true 60 px edge), `spore-dart` (light: spiky horizontal dart, 4–5 px thick; violet-accent flecks), `slime-chunk` (solid, 2-look magenta-keyed: bright lime-green splashing droplet cluster, 9–12 px; physical acid), `violet-pod` (solid, 2-look magenta-keyed: tiny purple-rimmed spore seed, 7–8 px; toxic pods).
- **Motion:** On `splash`, `emitFlat` `acid-pool` expanding strictly inside 60 px radius (120×60 px ellipse, 340 ms); upright `spore-rupture` flipbook (76 px, 280 ms, 70 ms/frame); 3 `slime-chunk`s + 2 `violet-pod`s arcing 20–55 px (320 ms); `spore-dart`s toward `splash.hits`. Soft Modern `FlashGate` flash on targets. Normal ink+core, Modern glow on `spore-rupture` + `acid-pool`. Low keeps `spore-rupture` + `acid-pool`.
- **L1 -> L2 -> L3:** L1: `spore-rupture` + `acid-pool` (×1, 0.85). L2: adds `slime-chunk`s (`from: 2`, ×1.08, 0.95). L3: adds `violet-pod`s + `spore-dart` volley (`from: 3`, ×1.18, 1.0).
- **Today's look:** Drop the invented 60 px yellow rings; keep Project X's base death splat underneath.
- **Classic and crowds:** Olive-forest ink frames chartreuse-yellow so it never washes out on sand; solid droplets repainted dusty moss-lime and muted plum. Chain deaths drop `acid-pool` at 4 neighbours and clamp flipbook glows at 3.
- **Flipbook?** Yes (4-frame `spore-rupture` shape-changing detonation).

---

### C12 D.A.V.E.: Rockets
- **Kind and hook:** Passive (ranged attack upgrade); driven by `ranged` hit events from ranked D.A.V.E. (range 140/180/220 px, hits flyers).
- **Colour family:** Steel Indigo & Brass (matches gunmetal chassis without fighting orange fire). Modern ink `#162640 → #284470`, core `#EAF3FF → #B8D4F5`, accent `#FFAA33 → #E67E17`. Classic ink `#25364F → #364F70`, core `#CDD9E8 → #AFC2D9`, accent `#C78E42 → #AB722B`.
- **Pieces (4):** `muzzle-backblast` (light: sharp V-shaped propellant flare pointing left/back, 7 px thick at 50 px; launch kick at D.A.V.E.), `warhead-cross` (light: crisp industrial 4-point impact starburst, 6–8 px thick; sharpens rocket hit), `shrapnel-arc` (light: torn jagged blast crescent, 6 px thick; target shock), `brass-spark` (light: hot horizontal metallic streak, 4 px thick; ordnance sparks).
- **Motion:** Keep compact so the real Flash rockets remain the hero: on `ranged` hit, fire `muzzle-backblast` (34 px, 160 ms) at D.A.V.E. oriented along shot angle, plus at the impact point (ground or flyer altitude) pop `warhead-cross` (36–46 px, 180 ms), `shrapnel-arc` (42 px, 200 ms), and 2 `brass-spark`s (24 px, 190 ms). Normal ink+core, Modern glow on `warhead-cross`. Low keeps `warhead-cross` only.
- **L1 -> L2 -> L3:** L1: `warhead-cross` + `muzzle-backblast` (×1, 0.85). L2: adds `shrapnel-arc` (`from: 2`, ×1.08, 0.95). L3: adds `brass-spark` fan (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the real Flash twin rockets, smoke trails, and pop untouched; our kit layers crisp metallic punctuation at launch and impact.
- **Classic and crowds:** Deep steel-navy ink (never grey) makes white-blue blast crosses read cleanly against dark explosion smoke. Crowd damping reduces overlapping salvoes to `warhead-cross` only at 3+ D.A.V.E.s firing together.
- **Flipbook?** No.

---

### C13 Wormzer: Splash Damage
- **Kind and hook:** Area move; driven by `splash{radius 100, hits}` (once per target in a row, 1×/2×/3× swing within 100 px, 1/5 at edge).
- **Colour family:** Plum Terracotta (magenta-worm hide + bone-ivory horns, distinct from King Wormzer's volcanic umber). Modern ink `#520E38 → #851C5C`, core `#FFE3F0 → #E8A0C8`, accent `#FFE3A3 → #F0C060`. Classic ink `#542243 → #6E3259`, core `#E3C7D5 → #CCA6B9`, accent `#CFB986 → #B59E69`.
- **Pieces (5):** `tremor-wave` (light: ragged crescent shock-front with torn trailing teeth, 9–11 px thick at 60 px; sweeps out to 100 px), `ground-fissure` (light: jagged branching crack-slash lying horizontally, 6–7 px thick; flat ground fractures), `horn-surge` (light: sharp upward bone-spike slash, 7 px thick; burrowing thrust), `grit-needle` (light: narrow flying shard dart lying horizontally, 4 px thick; debris streak), `clod-chunk` (solid, 2-look magenta-keyed: chunky plum-tinted earth clod with bone grit, 9–12 px; tossed dirt).
- **Motion:** On `splash`, `emitFlat` 3 `tremor-wave` arcs expanding cleanly inside 100 px radius (200×100 px ellipse, 300 ms) + 2–3 radial `ground-fissure`s (65–95 px reach, 340 ms); upright `horn-surge` (44 px, 220 ms) + 2 arcing `clod-chunk`s (280 ms) + `grit-needle`s toward `splash.hits`. Finishes before `swingGap`. Soft Modern `FlashGate` flashes on hits. Normal ink+core, Modern glow on `tremor-wave`. Low keeps `tremor-wave` + `ground-fissure`.
- **L1 -> L2 -> L3:** L1: 2 `tremor-wave`s + 2 `ground-fissure`s (×1, 0.85). L2: adds `horn-surge` + `clod-chunk`s (`from: 2`, ×1.08, 0.95). L3: adds 3rd `tremor-wave` + `grit-needle`s (`from: 3`, ×1.18, 1.0).
- **Today's look:** Drop the invented 100 px yellow rings; keep every Wormzer's small base pop-up dirt blast.
- **Classic and crowds:** Rich wine-plum ink cuts boldly over golden-brown dirt; solid clods repainted dusty terracotta-plum. At 4+ neighbouring Wormzers, drop `ground-fissure` and damp to low set.
- **Flipbook?** No.

---

### C14 Teratorn: Ricochet
- **Kind and hook:** Instant / chained bounce; driven by `bounce{from, to, amount}` per jump (1/2/3 jumps to nearest building within 100 px, half damage each jump).
- **Colour family:** Sunfire Gold (golden fire + sky-blue crest glint, complementing the real fireball). Modern ink `#543403 → #8F5A08`, core `#FFFBE0 → #FFE066`, accent `#38D4FF → #14ADDF`. Classic ink `#593E18 → #755323`, core `#EBE4BE → #D9CA86`, accent `#5FAAC2 → #498FA6`.
- **Pieces (4):** `ricochet-whip` (light: taut flame-ribbon arc lying horizontally with ragged trailing edges, 7–9 px thick at 55 px; links `from -> to`), `skip-star` (light: sharp rebounding V-starburst, 7 px limbs; ricochet kick at `from` and landing at `to`), `ember-lance` (light: sleek tapered streak lying horizontally, 4–5 px thick; speed lines), `azure-spark` (light: crisp diamond glint, 5 px wide; crest-blue bounce accent).
- **Motion:** On each `bounce{from, to}`, stretch `ricochet-whip` from `from` to `to` (exact segment length ≤100 px, 210 ms, fading along travel), pop `skip-star` at `from` (36 px, 160 ms) and `to` (44 px, 190 ms, scaling down 1.0 -> 0.82 -> 0.68 on jumps 1/2/3 to mirror halving damage), plus 2 `ember-lance`s + 1 `azure-spark` (22 px, 200 ms). Normal ink+core, Modern glow on `ricochet-whip` + `skip-star`. Low keeps `ricochet-whip` + `skip-star`.
- **L1 -> L2 -> L3:** Real jump count grows 1 -> 2 -> 3; L1: `ricochet-whip` + `skip-star` (×1, 0.85). L2: adds `ember-lance`s (`from: 2`, ×1.08, 0.95). L3: adds `azure-spark` accents (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the real Flash flying fireball; our kinetic ribbon and impact stars frame its rebound path cleanly.
- **Classic and crowds:** Deep bronze-gold ink makes yellow ribbons vivid over pale roofs in Classic. `crowdDamping` drops `ember-lance` and glow when 3+ Teratorns chain across one cluster.
- **Flipbook?** No.

---

### C17 Slimeattikus: Split
- **Kind and hook:** On death; driven by `death` of non-copy Slimeattikus and newly spawned creeps with `splitCopy` within 60 px (2/2/3 copies at 25/35/35% HP).
- **Colour family:** Moss Jade (glossy oozing jade-green, distinct from Fang's sharp emerald and Project X's yellow-lime). Modern ink `#143F1E → #236E36`, core `#E0FFD9 → #9CEB8F`, accent `#66F059 → #3ACC2E`. Classic ink `#23472C → #33613E`, core `#C9E3C3 → #A5CC9D`, accent `#70BA68 → #559E4E`.
- **Pieces (5):** `mitosis-split` (solid, 2-look magenta-keyed, **4-frame flipbook**: bloated slime dome -> stretching hourglass bridge -> snapping twin globs -> bouncing droplets, 12 px thick body; shape-changing split), `ooze-tether` (light: elastic horizontal slime-strand tapering in the middle, 6–8 px ends; stretches from death spot to each `splitCopy`), `splat-ring` (light: organic bubbly ground splat, flat-oriented, 8 px rim; stays inside 60 px), `slime-bead` (solid, 2-look magenta-keyed: glossy jade bubble glob, 8–10 px; bouncing ooze), `pop-needle` (light: crisp splash droplet streak lying horizontally, 4 px thick; surface tension snap).
- **Motion:** On `death`, play `mitosis-split` flipbook at death center (64 px, 280 ms, 70 ms/frame), `emitFlat` `splat-ring` inside 60 px radius (116×58 px ellipse, 320 ms), stretch 1 `ooze-tether` to each spawned `splitCopy` (≤60 px, 240 ms) plus 2–3 `slime-bead`s and `pop-needle`s. Normal ink+core on light pieces, `tint: "solid"` on flipbook/beads, Modern glow on `ooze-tether`. Low keeps `mitosis-split` + `ooze-tether`.
- **L1 -> L2 -> L3:** L1: `mitosis-split` + 2 `ooze-tether`s (×1, 0.85). L2: adds `splat-ring` + `slime-bead`s (`from: 2`, ×1.08, 0.95). L3: 3rd `ooze-tether` for 3rd copy + `pop-needle` burst (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep 0.7× copy scale and "split" sticker.
- **Classic and crowds:** Deep pine-jade ink and dusty-olive repainted solid flipbook read solidly over dirt and stone; 3+ simultaneous splits drop `splat-ring` and keep only the flipbook + tethers.
- **Flipbook?** Yes (4-frame `mitosis-split` gelatinous fission).

---

### IC1 Spurtz: Fury
- **Kind and hook:** Passive (time-ramping buff); no event—driven in `update` by tracking each ranked Spurtz's time on field (ramps 0–20 s up to +5/8/20% speed, swing rate, damage).
- **Colour family:** Blaze Vermilion (matches Spurtz's fiery flame-head). Modern ink `#611405 → #A6260E`, core `#FFF1CC → #FFBC57`, accent `#FF471A → #E62200`. Classic ink `#612419 → #7D3326`, core `#E8DAB5 → #D4B582`, accent `#C95B3E → #AD4228`.
- **Pieces (4):** `fury-flare` (light: ragged upward flame-crest slash lying vertically, 7–9 px thick at 50 px; tier-up surge), `heat-arc` (light: sharp curved frenzy swipe lying horizontally, 6 px thick; speed/rage kick), `rage-spark` (light: spiky angled ember dart, 4 px thick; high-fury flecks), `blaze-crown` (light: torn spiky ring-segment flat-oriented, 6 px thick; 20 s peak-fury cue).
- **Motion:** Stay quiet—never a constant aura. Emit a crisp tier-up burst at 6 s, 13 s, and 20 s max fury: `fury-flare` rising 24 px from Spurtz (36–46 px, 220 ms) + `heat-arc` (38 px, 190 ms); at 20 s peak, add `emitFlat` `blaze-crown` (40 px ellipse, 250 ms). While at ≥12 s fury, fire 1 tiny staggered `rage-spark` (18 px, 200 ms) every 1.4–2.0 s. Normal ink+core, Modern glow on `fury-flare`. Low keeps tier-up `fury-flare` only.
- **L1 -> L2 -> L3:** L1: `fury-flare` at 10 s / 20 s (×1, 0.85). L2: adds `heat-arc` at 6/13/20 s (`from: 2`, ×1.08, 0.95). L3: adds `blaze-crown` at 20 s peak + staggered `rage-spark`s (`from: 3`, ×1.18, 1.0).
- **Today's look:** Nothing drawn today; adds crisp milestone feedback without clutter.
- **Classic and crowds:** Dark brick-vermilion ink keeps flames crisp over golden dirt. Staggered id-hashed sparks and a screen cap of 6 ambient `rage-spark`s ensure 30 Spurtz never turn into an orange blaze.
- **Flipbook?** No.

---

### IC2 Zagnoid: Regeneration
- **Kind and hook:** Passive (periodic heal); no event—driven in `update` by watching ranked Zagnoid's health rise while below max HP (1/1.5/2% max HP every 1 s).
- **Colour family:** Honey Citrine (golden-amber slime + mint vitality motes). Modern ink `#4D3605 → #855F0B`, core `#FFF9D6 → #FCE07C`, accent `#7CFF9E → #40E66E`. Classic ink `#52401A → #6E5726`, core `#E6DFBA → #D4C487`, accent `#73BF87 → #57A36B`.
- **Pieces (4):** `mend-ribbon` (light: gentle curving upward helix stroke lying vertically, 6–7 px thick at 50 px; knit-back motion), `vital-cross` (light: sharp painterly 4-point organic glint, 6 px arms; heal punctuation), `nectar-curl` (light: small crescent lift-arc lying horizontally, 5 px thick; ground-up rise), `mint-mote` (light: tapered rising teardrop spark lying vertically, 4 px thick; fresh vitality cue).
- **Motion:** Never fire every 1 s across a crowd. When a damaged Zagnoid heals, emit a quiet pulse every 2.2 s (staggered by creep id): `mend-ribbon` drifting upward 18 px (30–38 px, 300 ms) + `vital-cross` (22 px, 220 ms); if HP just crossed upward through a 25% threshold, add `nectar-curl` (34 px, 240 ms) + 2 `mint-mote`s (18 px, 260 ms). Normal ink+core, Modern glow on `vital-cross` (soft 0.40 alpha). Low keeps `mend-ribbon` only.
- **L1 -> L2 -> L3:** L1: `mend-ribbon` (×1, 0.85). L2: adds `vital-cross` (`from: 2`, ×1.08, 0.95). L3: adds `nectar-curl` + `mint-mote`s (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the filling health bar; nothing to remove.
- **Classic and crowds:** Rich honey-umber ink keeps pale citrine ribbons visible even over sandy soil and white health numbers. Cap ambient heal pulses to 6 Zagnoids active at once so 25 regenerating Zagnoids never strobe.
- **Flipbook?** No.

---

### IC3 Malphus: Dodge
- **Kind and hook:** Instant (evasion); driven by `dodge{monster, x, y}` (10/20/30% chance to dodge hits; DoTs always land).
- **Colour family:** Phantom Sage (olive-bronze hide + pale gilt matching "Dodge" text). Modern ink `#2A3812 → #4D6622`, core `#F5F4DA → #D9D696`, accent `#FFE066 → #E6BC2E`. Classic ink `#394224 → #4F5C35`, core `#DEDCC4 → #C7C49B`, accent `#CCB666 → #B39D4D`.
- **Pieces (4):** `evade-slash` (light: razor-sharp crescent sidestep streak lying horizontally, 7–8 px thick at 55 px; slip-past motion), `ghost-blur` (light: torn double-speed shadow-wisps lying horizontally, 8 px thick; afterimage), `deflect-glint` (light: crisp tilted parry-star, 6 px limbs; glancing miss), `gilt-needle` (light: slender horizontal dart, 4 px thick; agile flourish).
- **Motion:** On `dodge{x, y}`, whip `evade-slash` across `(x, y)` (44 px, drifting 14 px sideways, 180 ms) with `ghost-blur` offset 8 px behind (38 px, 200 ms), `deflect-glint` at the averted side (28 px, 150 ms), and 2 `gilt-needle`s flying tangent (24 px, 190 ms). Total life ≤210 ms so rapid fire stays crisp. Normal ink+core, Modern glow on `evade-slash` + `deflect-glint`. Low keeps `evade-slash` only.
- **L1 -> L2 -> L3:** L1: `evade-slash` + `deflect-glint` (×1, 0.85). L2: adds `ghost-blur` (`from: 2`, ×1.08, 0.95). L3: adds `gilt-needle` scatter (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep the pale-gold "Dodge" word untouched; orient our slash slightly below/around center so the word reads cleanly above.
- **Classic and crowds:** Dark olive-forest ink frames pale champagne strokes sharply over brown dirt and grey towers. Per-unit 150 ms visual debounce + `crowdDamping` prevent bullet-hell dodge spam from flashing.
- **Flipbook?** No.

---

### IC4 Valgos: Wall Crusher
- **Kind and hook:** Area/chain strike on walls; driven by `hit` on a wall plus `host.buildingsNear(at, 60, skip)` (filtered to `wall`) to locate the 1/2/3 nearest standing walls within 60 px that lose health.
- **Colour family:** Glacier Cyan (matches Valgos's striking sky-blue dorsal spines + sandstone glint). Modern ink `#083854 → #106391`, core `#E0F8FF → #8CE0FF`, accent `#FFB259 → #E68A2E`. Classic ink `#1C4257 → #2A5A75`, core `#C4DCE6 → #9CC6D9`, accent `#C7935A → #AB7943`.
- **Pieces (5):** `crack-bolt` (light: jagged seismic fracture line lying horizontally, 7–9 px thick at 55 px; chains primary wall to each extra wall), `shatter-star` (light: brutal angular masonry-break burst, 7 px limbs; cracks each secondary wall), `spine-shock` (light: tight sweeping impact arc, 6 px thick; primary wall crunch), `dust-needle` (light: sharp flying stone-splinter streak lying horizontally, 4 px thick; kinetic debris), `rubble-chip` (solid, 2-look magenta-keyed: chunky angular sandstone-slate wall chips, 8–10 px; physical masonry).
- **Motion:** On wall `hit`, emit `spine-shock` (38 px, 180 ms) on primary wall; for each of the 1/2/3 chained walls within 60 px, stretch `crack-bolt` along the exact wall-to-wall span (≤60 px, 220 ms), pop `shatter-star` (34 px, 200 ms, delayed 40 ms) on the chained wall, and toss 1–2 `rubble-chip`s + `dust-needle`s (24 px, 260 ms). Soft Modern `flashBuilding` via `FlashGate`. Normal ink+core, Modern glow on `crack-bolt`. Low keeps `crack-bolt` + `shatter-star`.
- **L1 -> L2 -> L3:** Chained wall count grows 1 -> 2 -> 3; L1: `crack-bolt` + `shatter-star` (×1, 0.85). L2: adds `spine-shock` + `rubble-chip`s (`from: 2`, ×1.08, 0.95). L3: adds `dust-needle`s across all 3 chains (`from: 3`, ×1.18, 1.0).
- **Today's look:** Nothing shown on extra walls today; now every chained wall visibly cracks.
- **Classic and crowds:** Deep ocean-slate ink makes pale ice-cyan fractures stand out crisply over white/grey stone walls. `crowdDamping` drops `rubble-chip` and glow when 3+ Valgos pound the same wall row.
- **Flipbook?** No.

---

### IC5 Balthazar: Monster Hunter
- **Kind and hook:** Passive (bonus monster damage); no dedicated event—driven by `hurt` events dealt by ranked Balthazar onto enemy monsters (2×/3×/3× damage; buildings unchanged).
- **Colour family:** Blood Garnet (deep predator crimson + stark bone-ivory slash, matching Balthazar's dark wings and fangs). Modern ink `#520612 → #8F0D21`, core `#FFE3E6 → #FF96A3`, accent `#FF334B → #D9142B`. Classic ink `#571A22 → #732630`, core `#E6C8CC → #D1A1A7`, accent `#C44B59 → #A63643`.
- **Pieces (4):** `rend-claw` (light: vicious triple-rake claw slash angled diagonally, 7–9 px thick at 55 px; signature monster maul), `fang-bite` (light: opposing curved predator jaw-arcs, 6–7 px thick; hunter crunch), `prey-cross` (light: sharp vertical-biased X-puncture, 6 px thick; lethal mark), `crimson-splinter` (light: razor tapered slash-dart lying horizontally, 4 px thick; arterial flick).
- **Motion:** Fires ONLY on monster `hurt`s (stays completely silent on buildings). Snap `rend-claw` across the struck defender (44 px, sweeping 10 px, 190 ms) with `fang-bite` clamping inward (38 px, 180 ms), `prey-cross` at center (32 px, 160 ms), and 2 outward `crimson-splinter`s (26 px, 200 ms). Finishes well before `swingGap`. Normal ink+core, Modern glow on `rend-claw`. Low keeps `rend-claw` only.
- **L1 -> L2 -> L3:** L1: `rend-claw` + `prey-cross` (×1, 0.85). L2: adds `fang-bite` reflecting jump to 3× (`from: 2`, ×1.08, 0.95). L3: adds `crimson-splinter` burst (`from: 3`, ×1.18, 1.0).
- **Today's look:** Nothing drawn today; cleanly telegraphs why defenders melt while buildings take normal damage.
- **Classic and crowds:** Deep oxblood-garnet ink keeps pale rose-ivory slashes razor-sharp over dark roofs and defenders. Quiet against buildings; in monster brawls, `crowdDamping` keeps low-set `rend-claw` from 3 overlapping Balthazars.
- **Flipbook?** No.

---

### IC6 Grokus: Shockwave
- **Kind and hook:** Area move; driven by `splash{radius 60/70/80, hits}` (30/45/60% full damage to every other building within 60/70/80 px of Grokus).
- **Colour family:** Kraken Marine-Coral (deep sea-navy shock + vivid coral-red crown pulse, distinct from Fink's mint-teal+pink). Modern ink `#0D2C45 → #184E78`, core `#D9F0FF → #82C5ED`, accent `#FF4F5E → #E6293B`. Classic ink `#1F3B4D → #2E5269`, core `#C2D8E6 → #9ABBD1`, accent `#C95B64 → #AD424B`.
- **Pieces (5):** `tide-crest` (light: heavy torn radial wave-arc covering ~130°, 9–11 px thick at 60 px; sweeps out to 60/70/80 px), `abyss-rip` (light: jagged concentric ground-churn smear flat-oriented, 8 px thick; floor shock), `coral-spike` (light: sharp crystal-shard lance lying horizontally, 5–6 px thick; ruby-crown accent rays), `slam-star` (light: dense crushing starburst at Grokus's feet, 8 px limbs; impact epicenter), `spray-needle` (light: crisp flying pressure-needle lying horizontally, 4 px thick; outer rim snap).
- **Motion:** On `splash`, `emitFlat` `abyss-rip` + 3 expanding `tide-crest` arcs halting cleanly inside `splash.radius` (120×60 -> 140×70 -> 160×80 px ellipse, 280 ms); upright `slam-star` (50 px, 200 ms) + 3–4 radial `coral-spike`s and `spray-needle`s reaching struck buildings (`splash.hits`). Finishes before `swingGap`. Soft Modern `flashBuilding` via `FlashGate`. Normal ink+core, Modern glow on `tide-crest` + `coral-spike`. Low keeps `tide-crest` + `slam-star`.
- **L1 -> L2 -> L3:** Reach grows 60 -> 70 -> 80 px; L1: 2 `tide-crest`s + `slam-star` (0.85 alpha). L2: adds `abyss-rip` + `coral-spike`s (`from: 2`, 0.95). L3: adds 3rd `tide-crest` + `spray-needle`s (`from: 3`, 1.0).
- **Today's look:** Drop the invented yellow rings.
- **Classic and crowds:** Dark marine-slate ink frames sky-pale shockwaves boldly over dirt and roofs. At 4+ neighbouring Grokus, drop `abyss-rip` and thin/cut Modern glows cleanly via `crowdDamping`.
- **Flipbook?** No.

---

### IC7 Sabnox: Burn
- **Kind and hook:** Lasting status (DoT); monsters driven by `burning` flag + `hurt` ticks; buildings have no event, so track a 4 s per-building burn timer in `LabFx` on Sabnox's `hit` (10/20/30% blow/s, refreshes, never stacks).
- **Colour family:** Scorched Crimson-Plum (charred plum-ruby soot + sulfur-amber flame core, distinct from Spurtz's vermilion and King Wormzer's umber-brass). Modern ink `#4F0A2B → #8A144B`, core `#FFE8D1 → #FFAD61`, accent `#FF5E1A → #E63900`. Classic ink `#571D2D → #73293E`, core `#E6D0BA → #D1AC8A`, accent `#C9683E → #AD4E28`.
- **Pieces (5):** `scorch-lash` (light: coiled fiery whip-arc lying horizontally, 7–9 px thick at 55 px; ignites target), `ignite-burst` (light: ragged multi-tongue fire-star, 7 px limbs; burn application/refresh), `cinder-dart` (light: sharp rising spark streak lying vertically, 4 px thick; ash drift), `roof-flame` (solid, 2-look magenta-keyed: curling painted orange-amber flame tongue with plum-soot base, 11–14 px tall; persistent building fire), `ember-flake` (solid, 2-look magenta-keyed: glowing jagged charred coal fleck, 7–8 px; burning debris).
- **Motion:** When burn lands or refreshes on a monster or building, pop `scorch-lash` (42 px, 200 ms) + `ignite-burst` (38 px, 220 ms) + 2 `cinder-dart`s (24 px, 240 ms). On burning buildings ONLY, maintain 1–2 gentle, staggered `roof-flame`s (26–34 px, 420 ms gentle rise/fade, re-spawned every 320 ms while burning) + occasional `ember-flake`; on burning monsters, do NOT strobe every 1 s—emit 1 tiny `cinder-dart` only every 2.0 s. Normal ink+core on light, `tint: "solid"` on flames, Modern glow on `ignite-burst`. Low keeps `ignite-burst` + 1 `roof-flame` per building.
- **L1 -> L2 -> L3:** L1: `ignite-burst` + 1 `roof-flame` on buildings (×1, 0.85). L2: adds `scorch-lash` + `cinder-dart` (`from: 2`, ×1.08, 0.95). L3: adds 2nd `roof-flame` + `ember-flake` (`from: 3`, ×1.18, 1.0).
- **Today's look:** Keep monster "burning" sticker and orange tint; gives burning buildings clear flames for the first time.
- **Classic and crowds:** Rich plum-crimson ink and dusty-ochre repainted solid flames read dramatically over dark roofs. Cap persistent `roof-flame`s to max 16 screen-wide (1 per building under crowd load) and never strobe on 1 s monster ticks.
- **Flipbook?** No.

---

### IC8 King Wormzer: Quake Splash
- **Kind and hook:** Area move; driven by `splash{radius 60/80/100, hits}` (once per target in a row, 1×/2×/4× damage to buildings within 60/80/100 px, 1/5 at edge).
- **Colour family:** Volcanic Umber-Brass (scorched furnace umber + incandescent brass-gold magma, clearly distinct from C13 Wormzer's plum-terracotta and Korath's flat orange Flash rings). Modern ink `#3D1A08 → #753410`, core `#FFF4D6 → #F5C26B`, accent `#FF4D1F → #D92B00`. Classic ink `#4F2516 → #6B3522`, core `#E6D5BA → #D1AA84`, accent `#C45635 → #A63F22`.
- **Pieces (6):** `magma-rupture` (light, **4-frame flipbook**: tight seismic crack -> jagged volcanic ground split -> erupting brass-magma geyser -> collapsing torn fissures, 10–12 px thick at 60 px; hero boss quake), `tectonic-arc` (light: brutal sawtoothed shock-rim covering ~120°, 9–11 px thick; defines true 60/80/100 px reach), `fault-bolt` (light: thick branching ground crack lying horizontally, 7–9 px thick; radiates to struck buildings), `drill-spark` (light: sharp furnace-red needle lying horizontally, 4–5 px thick; metallic shear), `eruption-crown` (light: spiky upward shock-fan, 7 px limbs; epicenter punch), `slag-chunk` (solid, 2-look magenta-keyed: heavy dark-iron/molten-veined rock chunk, 10–14 px; physical upheaval).
- **Motion:** On `splash`, `emitFlat` `magma-rupture` flipbook at epicenter (70–95 px wide ellipse, 320 ms, 80 ms/frame), 2–3 `tectonic-arc`s sweeping strictly inside `splash.radius` (120×60 -> 160×80 -> 200×100 px, 300 ms), and 2–4 `fault-bolt`s reaching `splash.hits` (340 ms); upright `eruption-crown` (54 px, 220 ms) + 2–3 arcing `slag-chunk`s (300 ms) + `drill-spark`s. Finishes before `swingGap`. Soft Modern `flashBuilding` via `FlashGate`. Normal ink+core, Modern glow on `magma-rupture` + `tectonic-arc`. Low keeps `magma-rupture` + `tectonic-arc`.
- **L1 -> L2 -> L3:** Reach jumps 60 -> 80 -> 100 px and damage 1× -> 2× -> 4×; L1: `magma-rupture` + 2 `tectonic-arc`s (0.85 alpha). L2: adds `fault-bolt`s + `slag-chunk`s (`from: 2`, 0.95). L3: adds 3rd `tectonic-arc` + `eruption-crown` + `drill-spark`s (`from: 3`, 1.0).
- **Today's look:** Drop the invented yellow rings; distinct from Korath's staying orange Flash quake rings via dark-inked jagged cracks and solid iron-slag chunks.
- **Classic and crowds:** Espresso-umber ink gives brass-gold fissures unmistakable weight in Classic over both sand and stone. Because King Wormzer is a boss-scale threat, 3+ simultaneous quakes drop `fault-bolt` and glows, keeping only the flipbook + outer rim.
- **Flipbook?** Yes (4-frame `magma-rupture` tectonic split/eruption).

---

## 1. Clash-Check Summary Table

*(Already built: **C4 Fink** — Teal+Pink `#CFFAFE`; **C7 Bandito** — Lilac+Violet `#FDF9FF`.)*

| Id | Colour Family (Modern Core Hex) | Hook | Piece Count | Flipbook |
|---|---|---|---|---|
| **C1** | Raspberry Rose (`#FFE4F1`) | `update`: `swarming` flag | 4 | No |
| **C2** | Abyssal Cerulean (`#E0F0FF`) | `death`, `weakened` / `reduced` | 5 | No |
| **C3** | Electric Cobalt (`#E0E7FF`) | `blink{hop 1..10, x, y}` | 4 | No |
| **C5** | Solar Scarlet (`#FFEBD6`) | `splash{102/110/119}`, `death` | 5 | No |
| **C6** | Ochre Briar (`#FFF4D4`) | `thorns{tower}`, thorns `hurt` | 4 | No |
| **C8** | Bile Emerald (`#DCFFE6`) | `update`: `poisonStacks` delta | 4 | No |
| **C9** | Spectral Mulberry (`#E8DEFF`) | `update`: `invisible` flag | 4 | No |
| **C10** | Tangerine Flare (`#FFF0D4`) | `hit`/`hurt` marked `bonus` | 4 | No |
| **C11** | Radioactive Chartreuse (`#F2FFBF`) | `death`, `splash{60, hits}` | 5 | **Yes** (4f) |
| **C12** | Steel Indigo & Brass (`#EAF3FF`) | `ranged` hit + creep pos | 4 | No |
| **C13** | Plum Terracotta (`#FFE3F0`) | `splash{100, hits}` | 5 | No |
| **C14** | Sunfire Gold (`#FFFBE0`) | `bounce{from, to, amount}` | 4 | No |
| **C17** | Moss Jade (`#E0FFD9`) | `death` + `splitCopy` spawns | 5 | **Yes** (4f) |
| **IC1** | Blaze Vermilion (`#FFF1CC`) | `update`: field-time (0–20 s) | 4 | No |
| **IC2** | Honey Citrine (`#FFF9D6`) | `update`: HP rising | 4 | No |
| **IC3** | Phantom Sage (`#F5F4DA`) | `dodge{monster, x, y}` | 4 | No |
| **IC4** | Glacier Cyan (`#E0F8FF`) | wall `hit` + `buildingsNear(60)` | 5 | No |
| **IC5** | Blood Garnet (`#FFE3E6`) | monster `hurt` by Balthazar | 4 | No |
| **IC6** | Kraken Marine-Coral (`#D9F0FF`) | `splash{60/70/80, hits}` | 5 | No |
| **IC7** | Scorched Crimson-Plum (`#FFE8D1`) | `burning` flag + tracked wall/bldg `hit` | 5 | No |
| **IC8** | Volcanic Umber-Brass (`#FFF4D6`) | `splash{60/80/100, hits}` | 6 | **Yes** (4f) |

---

## 2. Shareable Painted Pieces (To Save `sol` Calls)

Because Take B light pieces are white/silver-grey on pure black and tinted in code over each ability's own `ink`/`core`/`accent` ramps, five utility shapes can be painted **once** on a small shared light sheet (or reused across kits) while keeping every ability's hero silhouette bespoke:

1. **Kinetic Dart / Needle (`shared-needle`, light):** A razor-tapered horizontal splinter (4–5 px core at 50 px) can serve as the L3 accent dart across **C1** (`thorn-dart`), **C2** (`icy-needle`), **C5** (`shrapnel-needle`), **C10** (`cinder-needle`), **C13** (`grit-needle`), **IC3** (`gilt-needle`), **IC4** (`dust-needle`), **IC6** (`spray-needle`), and **IC8** (`drill-spark`).
2. **Torn Shock-Arc (`shared-shock-arc`, light):** One aggressive ~130° painterly arc (9–11 px thick, torn trailing edge) rotated and tinted per kit works for **C5** (`blast-rim`), **C13** (`tremor-wave`), **IC6** (`tide-crest`), and **IC8** (`tectonic-arc`).
3. **Jagged Ground Fissure (`shared-fissure`, light):** One horizontal branching tectonic crack (7–8 px thick) works cleanly for **C13** (`ground-fissure`), **IC4** (`crack-bolt`), and **IC8** (`fault-bolt`).
4. **Vicious Impact Starburst (`shared-star`, light):** One asymmetric 5-point torn starburst (7 px limbs) covers punctuation pops in **C1** (`huddle-spark`), **C6** (`counter-snap`), **C10** (`flare-star`), and **C14** (`skip-star`).
5. **Organic Splat Rim (`shared-splat-ring`, light):** One ragged flat-oriented splatter ring (8 px rim) works for **C2** (`ooze-crown`), **C11** (`acid-pool`), and **C17** (`splat-ring`) since each tints it into a totally different colour family and pairs it with unique hero pieces/flipbooks.

*(Solid two-look pieces—`ooze-glob`, `venom-drop`, `slime-chunk`, `violet-pod`, `clod-chunk`, `mitosis-split`, `slime-bead`, `rubble-chip`, `roof-flame`, `ember-flake`, `slag-chunk`—should stay bespoke per ability because they carry baked colour and material identity.)*

---

## 3. Three Hardest Abilities to Make Read Well

1. **C1 Pokey (Swarm):** Because Swarm only activates when 5+ tiny Pokeys pile onto one target with no attack event, finding the narrow line between "invisible under the dogpile" and "noisy pink scribble" in 30-Pokey crowds will take tight cadence and damping tuning.
2. **C9 Brain (Invisibility):** Communicating stealth on a 30% alpha unit—especially L2/L3's 4 s / 8 s post-arrival cloak and Classic's zero-glow look—without drawing a heavy permanent aura that visually contradicts being invisible is a delicate contrast problem.
3. **IC4 Valgos (Wall Crusher):** The 1–3 chained walls emit no hit events and sit tightly packed inside 60 px masonry grids, so selecting the exact damaged neighbours and keeping `crack-bolt` fractures readable over dense wall tiles and health bars will need careful geometry and testing.
