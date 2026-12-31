# Wild Monster Raids on Player Yards — Design (issue #226)

Status: planning, 2026-10-05. Owner decisions of 2026-10-05 are final (§1), except where §11
(beta 10's threat, owner 2026-11-27) replaces them. The §10 questions were
answered by the owner on 2026-10-05; the answers are in §10 and the sections below follow them.

## Contents

1. [Owner decisions](#1-owner-decisions-2026-10-05)
2. [How Flash did it](#2-how-flash-did-it-facts-with-citations)
3. [Who decides what](#3-who-decides-what)
4. [The flow, end to end](#4-the-flow-end-to-end)
5. [The army: tribe, direction, size, strength](#5-the-army-tribe-direction-size-strength)
6. [The fight and its outcome](#6-the-fight-and-its-outcome)
7. [Cancel on quit, online, other players](#7-cancel-on-quit-online-and-other-players)
8. [Where state lives](#8-where-state-lives)
9. [Work packages](#9-work-packages)
10. [Owner questions (answered)](#10-owner-questions-answered-2026-10-05)
11. [Beta 10 threat](#11-beta-10-threat-owner-2026-11-27)

---

## 1. Owner decisions (2026-10-05)

| # | Decision |
|---|---|
| D1 | **Online only, live, as in Flash.** A raid starts only while the player is online, on their own yard in build mode, with the Planner closed. They watch the fight on their yard. |
| D2 | **Flash's timing and size.** Level 9 and up; at least 4 sessions since the last raid; due 2, 3 or 4 days after the last raid by the player's more / same / less choice. The same choice scales the army (x1.3 / x1 / x0.5) and the hits each raider makes before leaving (50 / 30 / 20). After each raid the frequency-choice popup appears. |
| D3 | **Theft as in Flash.** Raiders steal from unbanked harvesters, silos and the Town Hall. Damaged buildings repair themselves afterwards. |
| D4 | **New, not Flash:** a good defence (the yard at least 90% healthy at the end) gives **10 Shiny**. |
| D5 | **Quit = cancel.** If the player closes the game or loses connection mid-raid, the raid is cancelled: no theft kept, no reward, and it comes back at the next due time. The owner accepts that a losing player can dodge this way. |
| D6 | **The warning works as in Flash.** A "WILD MONSTER ALERT" offers "Engage now" or "Prepare defences" (a 5-minute countdown in the top bar). No skip. |
| D7 | **Later, separate issue (Backlog):** the Trojan Horse and the special events (WMI1/WMI2, Monster Blitzkrieg). |
| D8 | **Already in #226:** the tutorial's staged raid becomes a named tribe attack (still harmless), and the later defence goal becomes "survive a tribe attack". |

Later owner decisions (2026-10-06):

| # | Decision |
|---|---|
| D9 | **Raiders use the defending player's own Monster Academy levels** per monster type, not level 0/1 — an untrained type still spawns at level 1. |
| D10 | **The hit limit is dropped entirely.** A raider now fights exactly like a normal attacker: it leaves only when it dies or has nothing left to attack, never on a swing count. |

The owner's answers to the §10 questions (2026-10-05) are just as final. In short: a cancelled raid
comes back on the next yard visit; quitting during the warning is a cancel; the tribe is random; the
raid comes in on the least-defended side, with tanks, as Flash meant it to; no raid while anything
is damaged or repairing; protection does not stop raids; the goal counts only a 90%+ defence; plain
monster stats, no strength scaling. A raid counts as an attack on a **normal yard**, never as a
wild-camp attack.

---

## 2. How Flash did it (facts, with citations)

All paths are under `client/scripts/`. Flash ran the whole thing on the client; the server only
stored the client's `aiattacks` JSON.

### 2.1 Timing and gates

- **State** is `_history`, saved as the base's `aiattacks`: `lastattack`, `nextAttack`,
  `sessionsSinceLastAttack`, `attackPreference`, `queued`, and `s1` for the Trojan Horse
  (`WMATTACK.as:135-202`, loaded from `BASE.as:1066`).
- **A session** is one own-yard load in build mode: `Setup` adds 1 to `sessionsSinceLastAttack` each
  time (`WMATTACK.as:155`).
- **Long gap or first raid:** if the last raid was more than 4 days ago (345,600 s), `nextAttack` is
  set to 60 s from now (`WMATTACK.as:190-199`).
- **The frequency choice** sets `nextAttack = lastattack + 2 / 3 / 4 days`, the army amplifier
  1.3 / 1 / 0.5 and the hit limit 50 / 30 / 20 (`WMATTACK.as:978-1008`). The popup's buttons are at
  `WMATTACK.as:378-424`; closing it keeps the old choice.
- **The trigger** runs every tick in build mode and needs all of (`WMATTACK.as:326-330`):
  `sessionsSinceLastAttack >= 4` (`:72`), `now > nextAttack`, base level >= 9, no Trojan running,
  no bought protection (`BASE._isSanctuary`), the Planner closed, no special event running, and no
  Inferno emergence event.
- **The damaged-yard check never worked.** `baseIsRepairing` was meant to stop raids while
  buildings were damaged, but its filter `!(x is BTRAP === false || x is BTOWER === false)` is only
  true for a building that is both a trap and a tower, so it never counts anything on a main yard
  (`WMATTACK.as:271-287`). On an outpost the same code always reads "repairing", which is why
  outposts were never raided.
- **No randomness in timing.** The only randomness is the fallback tribe (§5.1).

### 2.2 Warning and countdown

- `Trigger` builds the army (§5) and `Queue` stores it with `attackTime = now + 300` and
  `warned: 0` (`WMATTACK.as:512-540`). The 5 minutes start when the raid is queued, not when the
  player answers.
- The "WILD MONSTER ALERT" popup (`AIATTACKPOPUP.as`, title key `ai_popupwarning_title`, `:48`)
  shows the tribe and up to three monster types (`:62-105`). "Engage now" calls `WMATTACK.Attack`,
  which sets `attackTime = now` (`AIATTACKPOPUP.as:139-143`, `WMATTACK.as:604-606`, `:542-547`). "Prepare
  defences" sets `warned = 1` and saves (`AIATTACKPOPUP.as:53-60`); the top bar then shows "WILD
  MONSTERS SPOTTED!" with the time left (`WMATTACK.as:307-324`).
- When `attackTime` passes, the raid launches if the player is in build mode with the Planner closed
  (`WMATTACK.as:317-321`). The queued raid was saved, so a player who left and came back later met
  it at once.

### 2.3 The fight

- `AttackB` hides the top and bottom HUD, shows "Don't Panic!" (`msg_dontpanic`), closes the
  Planner, Store and Hatcheries, and blocks saves (`WMATTACK.as:777-791`). Panic music plays
  (`:574-579`).
- One wave: every monster type is spawned at the chosen bearing, scattered in a disc
  (`SpawnA`/`SpawnB`, `WMATTACK.as:678-775`). Kozu's swarm comes as groups of three every 8 degrees
  (`:691-708`). Each raider's hit limit is set to the current hits setting (`:593-597`).
- **Strength:** every raider's health and damage are multiplied by 0.4, rising to 0.5 / 0.6 / 0.7 /
  0.8 / 0.9 once points + base value pass 1M / 3M / 6M / 15M / 50M (`WMATTACK.as:729-753`, used
  by `CreepBase.as:88` and `:93`). Raiders are spawned at level 0 (`CREEPS.as:243-255`).
- **Leaving:** a raider that has hit buildings more than its limit leaves the yard
  (`CreepBase.as:926-941`; hits on monsters do not count, `:928-930`).
- **The end:** when no raider is left, or none is still attacking, looting or hunting
  (`WMATTACK.as:331-347`). There is no countdown.
- The champion cage opens and bunkers send defenders, as in any defence (facts file; the engine
  already models both, §6.1).

### 2.4 Theft

- Every hit on a building loots `damage x lootingMultiplier` from it (`BFOUNDATION.as:528-534`).
- A **harvester** gives up to what it holds unbanked (`BRESOURCE.as:93-127`); at 0 it stops.
- A **silo or the Town Hall** (`BUILDING6`, `BUILDING14` extend `BSTORAGE`) takes
  `ceil(damage x lootingMultiplier)` of **one random banked resource** the player has, from the
  bank itself (`BSTORAGE.as:30-91`). There is no cap other than the hits.

### 2.5 After the fight

- `CleanUp` (`WMATTACK.as:806-870`): shows the HUD, sums health over every building except walls
  and traps, and **starts a repair on every damaged building** (`:829-840`). It resets the wait:
  `sessionsSinceLastAttack = 0`, `nextAttack` and `queued` deleted (`ResetWait`, `:964-972`).
  `lastattack` was set when the raid launched (`:572`).
- At 90% of total health or more: the "well defended" popup with a Brag button
  (`ATTACK.as:1006-1047`). Below: the "poor defence" popup with "Repair all" and "Repair now"
  (`ATTACK.as:1049-1090`). **No reward.**
- Then the frequency popup (`WMATTACK.as:867-871`).

### 2.6 Things Flash did that we leave out or change

- Trojan Horse and events: later (D7).
- Flash only applied the amplifier and hit limit when the frequency setter ran, so after a reload
  they silently fell back to x1 and 30 (`WMATTACK.as:197-199`, `:978-1008`). D2 applies the choice
  every time.
- Flash had no reward (D4 adds 10 Shiny) and kept a queued raid across reloads (D5 cancels).
- Flash's two broken checks work as they were meant to here: the damaged-yard check (Q5) and the
  least-defended-side check (Q4).
- Flash's strength scaling (x0.4 to x0.9) is dropped: raiders fight with plain stats (Q8).

---

## 3. Who decides what

**The server decides everything that matters. The client only shows it and says "I'm here".**

| What | Who | How |
|---|---|---|
| Is a raid due? | Server | §4.1 rule, on the presence ping |
| Which tribe, which direction, which monsters, how many, hits before leaving | Server | §5, from the saved yard |
| The seed | Server | fresh random 31-bit number per raid |
| When the fight starts | Server | `attackAt` it stored; the client can only bring it forward ("Engage now") |
| The fight | Server | runs the shared engine once, at fight start, on the frozen yard (§6) |
| Damage, theft, bunker and champion losses | Server | the engine's outcome; nothing from the client |
| Good defence and 10 Shiny | Server | from the outcome's health (§6.3) |
| Repairs, schedule reset, frequency | Server | at finish; the frequency is the one thing the player chooses |
| Showing it | Client | plays the same engine with the same seed on the same yard, as auto-attack's Watch does |
| Being there | Client | presence pings, the screen it is on, and the finish call |

The client's word is trusted for one thing only: that it is on the yard screen with the Planner
closed. Lying about that can only avoid a raid, which D5 already allows.

---

## 4. The flow, end to end

### 4.1 Due rule (server)

A raid is due for a player when all hold:

1. Main yard, Map Room 1 or 2 (not an outpost, not Inferno; Flash never raided outposts, §2.1).
2. Player level (`playerLevelOf`) >= 9.
3. `sessionsSinceLastAttack >= 4`.
4. `now >= nextAttack`. When the last raid was over 4 days ago, or there never was one, `nextAttack`
   is 60 s after the session began (§2.1).
5. Online by #271's rule with the attack load's 60 s window (`isPlayerOnline`,
   `services/user/online.ts`), and no in-game check pending (#273).
6. The latest presence ping said "yard, Planner closed" (§7.3).
7. The yard is not under attack (`isAttackActive`) and no raid is already open.
8. Protection the player **bought** (`PRO1`..`PRO3`) pauses raids, as Flash's `_isSanctuary` did
   (`STORE.as:2502-2505`, `WMATTACK.as:327`; owner 2026-10-23, replacing Q6). Free protection,
   after being attacked or a new player's, does not (`boughtProtection`, `raidSchedule.ts`). A raid
   still in its warning when protection is bought is called off on the next ping or at its start
   (Flash held it until the protection ended; ours never outlives its warning, and its schedule is
   untouched, so it comes again after); a fight already started goes on.
9. No building in the yard is damaged or repairing (Q5), as Flash's `baseIsRepairing` was meant
   to work (§2.1). A raid that is due waits until the yard is whole again.

### 4.2 Steps

```
 client (yard, Planner closed)                 server
 ──────────────────────────────                ──────────────────────────────────────────
 POST /presence {where:"yard",planner:false} ─▶ due? roll tribe, army, bearing, seed
                                             ◀─ raid {id, phase:"warning", tribe, monsters, attackAt}
 show WILD MONSTER ALERT
   "Engage now"     ─ POST /raid/engage ──────▶ attackAt = now
   "Prepare"        ─ POST /raid/prepare ─────▶ warned = 1   (top bar countdown)
 at attackAt (still yard, Planner closed)
 POST /raid/start ──────────────────────────▶ freeze yard, run engine in a worker,
                                               keep outcome, phase "fighting", lock yard
                                             ◀─ {seed, events, options} (no outcome)
 play the fight (HUD hidden, "Don't Panic!")
 POST /raid/finish ─────────────────────────▶ checks (§7.1); apply outcome; reset wait
                                             ◀─ result {defended, stolen, shiny, damaged}
 result popup, then frequency popup
 POST /raid/frequency {more|same|less} ─────▶ preference, nextAttack
```

- Every `/raid/*` call is a real game action (`realActions.ts`), so watching a raid keeps the player
  online by #271's rule.
- The army, bearing and seed are rolled when the warning is shown and do not change. The yard the
  fight runs on is the yard **at fight start**, so building, repairing, hatching or filling bunkers
  during the 5 minutes counts, as in Flash.
- If `attackAt` passes while the player is elsewhere (map, attack, Planner open), the raid waits.
  It launches as soon as they are back on the yard with the Planner closed (Flash, §2.2), unless it
  was cancelled first (§7.1).
- The frequency popup: no answer keeps the previous choice (Flash's close button, §2.1).
- `/raid/start` and `/raid/finish` take the save's row lock, as other yard actions do.

### 4.3 What the player sees (client)

- **Alert popup:** tribe name and picture, up to three monster types with names, "Engage now" and
  "Prepare defences", no close-to-skip (D6).
- **Top bar:** "WILD MONSTERS SPOTTED!" with the countdown to `attackAt`.
- **Fight:** the attack scene in a raid mode (a fourth variant next to attack, practice and watch,
  `AttackScene.ts:86-100`; a HUD-hidden flag is new, none exists today), showing the player's own yard (as Watch shows a camp):
  no army panel, no input, HUD hidden, "Don't Panic!" banner, 1x/2x kept. Back to the yard after.
- **Result popup:** "well defended" (+10 Shiny shown) or "poor defence" with what was stolen and
  "Repair now" (the existing `FIX`). Repairs have already started (D3).
- **Frequency popup:** more / same / less, the tribe's taunt.

---

## 5. The army: tribe, direction, size, strength

All of this is computed on the server from the saved yard, by pure functions (WP1).

### 5.1 Tribe

- **Flash:** the first camp, by level ascending, that is not destroyed and has
  `level >= player level - 10` (`WMATTACK.as:465-480`; `WMBASE.as:82-97` sorts by level). With no
  Map Room 1 camps loaded, a random one of the four (base id 10/20/30/40, `WMATTACK.as:481-500`);
  failing that, Legionnaire (`:502-506`).
- **Tribe to plan** (`TRIBES.as:43-99`): Legionnaire = `PROCESS3`, towers; Kozu = `PROCESS4`, swarm;
  Abunakki = `PROCESS5`, kamikaze; Dreadnaut = `PROCESS7`, looters.
- **Here:** a Map Room 1 player's camps are `save.wmstatus` `[baseid, level, destroyed]`
  (`services/maproom/v1/mr1TribeRules.ts:74-85`). The four camps sit at player level -1, +0, +1,
  +2 (`MR1_TRIBE_LEVEL_OFFSETS`, `:67`), so Flash's rule picks the Legionnaire camp unless it is
  down (10 minutes, `MR1_TRIBE_RESPAWN_SECONDS`). A Map Room 2 player has no camps.
- **Decided (owner 2026-10-23, replacing Q3):** Flash's camp rule (`raidTribe.ts`
  `chooseRaidTribe`, `mr1RaidCamps`). A Map Room 1 player's camps are the four the Map Room 1
  screen shows, wrecked ones from `Maproom.tribedata` until they respawn; a Map Room 2 player has
  none, so their tribe is the roll, one of the four, from the raid's seed. The roll is drawn either
  way, so the routes' scatter is unchanged.

### 5.2 Direction

- **Flash:** 16 entry points on a circle, every 22.5 degrees, at radius 800 (the main yard's
  `_mapWidth`, `GLOBAL.as:802`; `Solution.as:44-48`; `WMATTACK.as:30`). For each, a path to the
  plan's first target: the nearest tower for Legionnaire (`PROCESS3.as:40-61`), the nearest
  harvester, silo or Town Hall for the others (`PROCESS4.as:45`, `PROCESS5.as:38-60`,
  `PROCESS7.as:45`). Along the path, every third step adds tower damage per second
  (`ProcessB`, `PROCESS3.as:90-99`; `dpsAtPoint`, `WMATTACK.as:1011-1030`). Sorted by damage, then
  path length, both descending, and the last one taken (`PROCESS3.as:75-88`, intelligence 1): the
  least-defended way in, the shortest on a tie.
- **Flash's bug:** `dpsAtPoint` only counts a tower whose fortify countdown is running
  (`WMATTACK.as:1020`), so on almost every yard every direction scores 0 and the raid takes **the
  shortest path to its first target**. It also changes the armies of Abunakki and Dreadnaut, which
  read the damage (§5.3). Decided in **Q4** below: we do what Flash meant.
- **Decided (Q4): as Flash meant it, not as it behaved.** The damage along each path counts every
  tower in range, not only the ones with a fortify countdown running, so the raid comes in on the
  least-defended side (the shortest way on a tie), and Abunakki and Dreadnaut bring tanks when
  that way still takes damage (§5.3).
- **Here:** the server floods the engine's grid (`game-rules/combat/grid.ts`) from each entry point
  to the target, which is what the engine already does for creeps.

### 5.3 Size and make-up

Every plan counts the yard's harvesters, towers, "special" buildings, traps and walls, each with a
weight, times the amplifier (1.3 / 1 / 0.5), then truncates (intelligence is always 1, so its
`x(0.5 + 0.5 x 1)` is x1). The monster tier is `f = min(1, level / 40)`.

| Tribe | Weight (building / trap or wall) | Make-up | Monsters by tier | Source |
|---|---|---|---|---|
| Legionnaire | 1 / 0.13 | tanks `N/3`, damage dealers `N/6` | tank `[C2,C6,C10,C12][int(3f)]`, damage `[C1,C4,C7,C8,C11,C11][int(5f)]`; C12 halved, rounded up | `PROCESS3.as:116-173` |
| Kozu | 1.4 / 0.2 | three neighbouring "fodder" types, `int(0.33N)` each | `[C1,C1,C1,C3,C8,C9]` at `int(5f)` and the slots either side | `PROCESS4.as:108-153` |
| Abunakki | 0.3 / 0.01 | if the path takes damage: looters `0.2N`, tanks `0.8N/1.3`, kamikaze `tanks/0.3`; else all kamikaze; kamikaze over 5 become looters | looter `[C3,C9][int(f)]`, tank as above, kamikaze C5 | `PROCESS5.as:120-196` |
| Dreadnaut | 1 / 0.15 | looter share = loot / (damage + loot), at least 0.5, rest tanks; no damage: all looters | looter `[C9,C14][int(f)]` (C14 divided by 2.5, rounded up), tank as above | `PROCESS7.as:110-170` |

Worked example (same choice, Legionnaire): 30 buildings and 100 walls and traps give
`N = int(30 + 13) = 43`: 14 Octo-oozes (C2) and 7 of C4 at level 9.

**Spawn distance per type** (`distances`): `200 / speed(first type)` seconds of walking, so every
type starts the same walking time out and they arrive together; damage dealers add 25, kamikaze 40,
looters 80 (`PROCESS3.as:138-155`, `PROCESS5.as:166-187`). Each type lands in a disc centred
`800 + d/2` out, radius `d/2` (`WMATTACK.as:710-718`, `:755-768`).

**The exact formulas, as built** (WP1, `server/src/services/raids/raidArmy.ts` and
`raidDirection.ts`, copied from Flash's `ProcessC` and `ProcessB` with every `int` and `ceil`):

- **Size:** `N = trunc(sum over buildings of w x A)`, added one building at a time in id order (so
  the float rounds as Flash's loop did). `w` is the tribe's building weight for a harvester, tower
  or "special" building, its trap-or-wall weight for a trap or wall, 0 for anything else; `A` is
  1.3 / 1 / 0.5. Damaged buildings count too (none are, Q5).
- **Tier:** `f = min(1, max(0, level / 40))`. Tank `RAID_TANKS[trunc(3f)]` (C2, C6 from level 14,
  C10 from 27, C12 at 40); damage dealer `[C1,C4,C7,C8,C11,C11][trunc(5f)]` (a step every 8
  levels); Abunakki's looter `[C3,C9][trunc(f)]`; Dreadnaut's `[C9,C14][trunc(f)]`.
- **Legionnaire:** `tanks = N/3`, `dealers = tanks/2`; C12 tanks become `ceil(tanks/2)`; both
  truncated.
- **Kozu:** slots `m = trunc(5f)`, `m-1` and `m+1` (held at the table's ends) of
  `[C1,C1,C1,C3,C8,C9]`, `trunc(0.33N)` each (the same type twice adds up).
- **Abunakki:** with fire on the way in, `looters = 0.2N`, `tanks = (N - looters)/1.3`,
  `kamikaze = tanks/0.3`; with none, `looters = tanks = 0`, `kamikaze = N` (1 when `N < 1`). Each is
  then rounded up; kamikaze above 5 become looters (kamikaze = 5); C12 tanks `ceil(/2)`; all
  truncated.
- **Dreadnaut:** with fire, `share = max(0.5, loot / (fire + loot))`, `looters = share x N`,
  `tanks = N - looters`; with none, all looters. C12 tanks `ceil(/2)`, C14 looters `ceil(/2.5)`;
  truncated.
- **Walk:** `walk = 200`, plus `100 - distance` when the target is nearer than 100 to the way in.
  The first type present (tank, else the next) sets `time = walk / speed`; each type's distance is
  `time x its speed`, plus 25 (damage dealers), 40 (kamikaze) or 80 (Abunakki's looters). Kozu's
  time comes from its low slot. Speeds are level-0 `speed`.
- **Way in:** 16 bearings `22.5 x i`, entry `800 x (cos, sin)` with Flash's degrees constant
  `0.0174532925`. Target: the nearest candidate (by anchor) to the entry, lower id on a tie;
  Legionnaire's candidates are shooting towers, the others' (and Legionnaire's with no shooting
  tower) harvesters, silos and the Town Hall not looted out, and failing those any harvester,
  tower or special building. Route: the engine grid's path from the entry. Fire:
  `200 x 3 x sum(damage / rate)` of every shooting tower whose range reaches every third waypoint,
  range measured from the tower's middle. Loot worth: `min(10000, 0.04 x twigs bank)` for a silo or
  Town Hall, else `min(10000, 0.1 x the harvester's unbanked amount)`. Pick: sort by fire, then
  route length, both descending (Abunakki: then worth ascending), stable, and take the last.
- **Landing:** one disc per type at `800 + d/2` out, radius `d/2`, pulled in (and only if that is
  not enough, shrunk) to stay a cell inside the pathing grid (±1300). Kozu lands in threes, each
  three 8 degrees further round, a remainder with the last three; its count is exact.

**Defaults decided in WP1** (orchestrator, owner told; not owner questions):

1. Kozu comes in its exact planned number. Flash spawned a whole three while any were left, then
   the leftovers again, so a count not divisible by 3 came with 3 extra; that is not copied.
2. Abunakki can target the Town Hall. Flash's `in BUILDING14` (for `is`) was a typo.
3. Tower range is measured from the tower's middle (Flash meant to and threw the sum away).
4. Dreadnaut's loot figure (its looter share) uses Abunakki's estimate (`worth` above).
5. A Legionnaire raid on a yard with no shooting tower heads for loot instead of stalling.

**Two outcomes checked in WP5** (both follow from the rules above; nothing changed):

- **An Abunakki raid can do nothing to a tiny open yard.** A Town Hall, four harvesters and a silo
  give `N = trunc(6 x 0.3) = 1`, and with no tower fire on the way in that is one Eye-ra (C5). With
  no walls it heads for the nearest building, the silo, and stops at the silo's far corner. Its
  blast (radius 60) is measured to the building's anchor corner, not its middle (Flash's
  `CreepBase.as:797` throws the middle offset away; the engine copies it), and that corner is
  113 away across an 80-wide silo, so the blast touches nothing. From the opposite side
  (bearing 225, the same yard turned round) the same Eye-ra levels the silo and its fall takes 4%
  of the bank. On the sandbox yard the same seed brings 24 Bolts and 5 Eye-ras (fire on the way in)
  and the walls take the blasts.
- **A Dreadnaut raid can empty a full bank while the yard stays 84% healthy.** On the sandbox yard
  (81 buildings, 493 walls and traps) `N = trunc(81 + 0.15 x 493) = 154`, and with no fire on the
  way in all 154 are Brains (C9). Each storage hit takes `damage x 2` (a looter's multiplier) of one
  random banked resource: 100 x 2 = 200, and each Brain makes 31 hits (limit 30) before it leaves,
  so the raid can take up to 154 x 31 x 200 = 954,800. The 100k of each resource (400k) is gone
  after about 2,000 hits, 11 seconds in; Brains do little building damage, so the yard keeps 84%.
  This is Flash's theft rule (§2.4) at plain stats (Q8): Flash's x0.4 strength would make it 80 a
  hit, 154 x 31 x 80 = 381,920 at most (x0.9: 180 a hit, enough to empty it again).

### 5.4 Strength and hits

- **Plain stats (Q8):** no strength scaling at all. Flash's x0.4 to x0.9 (§2.3) is dropped, so
  the engine gets no strength multiplier (as for the Baiter).
- **No hit limit (D10, 2026-10-06):** the 50 / 30 / 20 hits-before-leaving from D2 were built then
  dropped. A raider fights until it dies or has nothing left to attack, exactly like a plain
  attacker (the existing "nothing left to attack" retreat rule every battle already has) — never
  because of a swing count.
- **Raiders use the defender's own Academy levels (D9, 2026-10-06):** not level 0/1 flat. Each
  raider spawns at the level the raided player has trained that monster type to in their own
  Monster Academy; an untrained type still spawns at level 1. This reuses `BattleOptions.defenderLevels`,
  the same field the yard's bunker defenders already read (`server/src/game-rules/combat/defence.ts`),
  so the lookup lives in one shared place — the Trojan Horse feature is expected to reuse it.

---

## 6. The fight and its outcome

### 6.1 The engine already has most of it

The shared engine (`server/src/game-rules/combat/engine.ts`, mirrored in
`web/src/game/combat/rules/`) is deterministic from a seed (`engine.ts:170-180`), runs on the server
in a worker (`services/base/combat/replayRunner.ts`, `docs/design/server-combat.md` §3.5), and a
client can play back a battle the server fought (`AttackSession.playScript`, used by auto-attack's
Watch, `web/src/game/autoAttack/watchRun.ts`). It models loot out of harvesters and storage hit by
hit, bunkers, the caged champion, traps and towers (`engine.ts:186-197`, note 9).

### 6.2 What the engine needs (WP0)

1. **A raid spawn.** A new event kind, `{ kind: "raid", t, x, y, r, monsters }`, placed outside
   the yard, which the fling validator only accepts in a raid log. The server builds the log; there
   is no client log to check.
2. ~~**Strength.**~~ **Dropped (Q8):** raiders fight with plain stats, so the engine gets no
   strength multiplier, as for the Baiter (`docs/design/yard-buildings.md:1147-1150`).
3. ~~**Hit limit.**~~ **Built, then dropped (D10, 2026-10-06).** A battle option was added so a
   raider that had hit buildings more than N times would leave (`CreepBase.as:926-941`), but the
   owner later decided raiders should have no hit limit at all — they fight until they die or have
   nothing left to attack, reusing the "nothing left to attack" retreat rule every battle already
   has. `BattleOptions.raid` is now a plain boolean flag (was an object carrying the limit); `_hitLimit`
   stays "not modelled" (`engine.ts`, note 8), now for raids too.
4. **No countdown.** A raid ends when no raider is left on the yard (`WMATTACK.as:331-347`), with
   a safety cap of 10 minutes of game time. **Raid timer (owner's pick A, desk raidtimer1,
   20 Dec 2026):** once every wave has landed, a raid on the player's own yard (wild raids of any
   threat, wave events, frost raids, Moloch's Inferno raids, the Trojan Horse) also ends when
   60 s pass with no building or monster losing health and nothing falling (`RAID_QUIET_SECONDS`),
   and in any case 180 s after its last wave lands (`RAID_AFTER_LAST_WAVE_SECONDS`); the 10-minute
   cap stays only as a backstop. The raiders left walk off (drawn only, `walkOff.ts`); damage and
   loot stay what they were at that tick. Hidden: no countdown is shown. A wave event's wave ended
   this way counts as beaten even with raiders left, the defender held out (owner, desk raidtimer2
   "wmi = won", 20 Dec 2026; `waveBeaten`); only one that runs to the 10-minute backstop is lost
   for its raiders, as before. Player attacks are untouched.
5. **Defender side only, as a main yard.** The raid runs with target kind `main`, not `wild`:
   `wild` and `tribe` apply the camp rules (the camp storage scalar and the divide-by-5,
   `stats.ts:855-877`, `engine.ts:1063`, `:1212`), which belong to attacking a camp. No attacker
   storage; the "attacker loot" figure is ignored. Everywhere (engine, landing, stats, goals) a
   raid counts as an attack on a **normal yard**, never as a wild-camp attack.
6. Golden fixtures for a raid log on Node and Bun (`replay.test.ts` pattern), and the sync script
   with both `MANIFEST.json` files.

### 6.3 Applying the outcome (at finish)

On the caught-up save, under the row lock, the defender half of an attack landing
(`finaliseAttack.ts`, `services/base/afterYardDefended.ts` for the shape):

- **Health:** the outcome's health map into `buildinghealthdata` and each building's `hp`.
- **Repair (D3):** `rE: 1` on every damaged building not already repairing, as Flash's `CleanUp`
  and the "Repair all" button do (`services/yard/repair.ts:19-26`); the catch-up heals them.
- **Theft (D3):** the bank loses the outcome's `defenderDelta`, clamped at 0. Harvesters lose what
  the engine took from their unbanked amount (`buildingdata.st`, `game-rules/combat/yard.ts:505-533`),
  clamped at what they hold now (they kept producing during the fight). The PvP landing does not
  write drained `st` back today (`defenderLootHandler.ts` touches `resources` only), so harvester
  theft needs **new code, in WP3** (not WP0: the engine already reports what it took).
- **Bunkers and champion:** garrisons and champion health as the outcome left them.
- **Housing (as built, WP3):** a Housing that falls takes its share of the housed monsters, as
  in any defence (Flash's `BUILDING15`, `services/base/combat/housingLoss.ts`).
- **Damage:** the stored `damage` percentage is set from the outcome, as an attack sets it.
- **Good defence (D4):** what is left of the yard at least 90%: `credits += 10`. Flash
  (`WMATTACK.as:829-835`, `:860-865`) summed health over every building except walls and traps.
  **As built (WP3):** the share counts the same buildings as an attack's damage percentage, by
  reusing that rule (`countsTowardDamage` in `game-rules/combat/damagePercent.ts`, Flash's
  `BFOUNDATION.as:433-468`), so it is `1 - damage / 100`: mushrooms, walls, fired traps and types
  with no health are left out; traps not yet fired and decorations with health count, as they do
  in an attack's percentage. One rule for both, so a raid and an attack read a yard alike.
- **Schedule:** `lastattack = start time`, `sessionsSinceLastAttack = 0`, `nextAttack` from the
  preference (§2.1).
- **Goal counter** for "survive a tribe attack" (WP5): only a good defence (90%+) counts (Q7).
- A `wild-raid` server log line with the plan, seed and outcome, so any raid can be reproduced.

---

## 7. Cancel on quit, online, and other players

### 7.1 Cancel on quit (D5)

The server learns the outcome only when the client says the fight is over, so "quit" is "no finish
in time". Nothing is applied before finish, so a cancel undoes nothing.

A raid is **cancelled** when any of these happens first:

1. **No finish in time:** `/raid/finish` not received within the fight's length at 1x plus 2
   minutes after `/raid/start`. The Redis key expires (§8.2).
2. **Presence lost:** at finish, the last presence mark is older than 120 s (the ping's TTL,
   `controllers/maproom/presence.ts`), meaning the game was closed or offline during the fight.
3. **Reload or new session:** an own-yard build load while a raid is open (warning or fight)
   cancels it. A reload is closing the game. **Except (patch 7.5):** a fight the finish could
   already land (from its earliest finish, below), with the game still open (presence mark not
   lapsed), is landed by the load instead, before the load reads the yard, and the load answers
   it as `raidresult`; a finish arriving afterwards answers the same result. This is the player
   pressing "Back to yard" while the finish is still on its way. The outcome is the server's own
   from the start, so landing it on the load gives nothing a finish would not, and it is no
   sooner than a finish is taken.
4. **Warning never answered and never launched:** the warning key lives `attackAt` plus 15 minutes;
   after that it is gone.

A finish is **refused** (and the raid stays open until it times out) when it comes sooner than
the fight's length at 2x minus 5 seconds after start, so a script cannot collect the Shiny without
watching.

After a cancel nothing changes in the schedule, so the raid is still due. **Decided (Q1):** it comes
back on the player's next yard visit (Flash's effect), with no fresh wait. **Changed (owner,
2026-10-19):** no raid opens sooner than 3 hours after the last one opened, whether that one landed,
was cancelled or was never launched (`MIN_HOURS_BETWEEN_TRIBE_RAIDS` in
`server/src/config/RaidConfig.ts`; the save keeps `aiattacks.lastOpenedAt`). So a cancelled raid
comes back on the first yard visit after that gap. **Decided (Q2):** quitting
during the 5-minute warning is a cancel too, exactly like quitting mid-fight (rules 3 and 4 above).

### 7.2 Other players during a raid

- An online player's main yard already cannot be attacked (`baseModeAttack.ts:100-104`,
  `userOnlineErr`), and every `/raid/*` call is a real action, so the player stays online.
- As a second guard, while a raid is in its fight phase the attack load refuses the yard as
  `baseUnderAttackErr` (the #275 lock others see). We do **not** set `attackid`: that would also
  lock the owner out of their own yard (`baseModeBuild.ts:32`).
- A raid never starts while the yard is under attack (`isAttackActive`).
- Outposts are untouched by raids and keep their own rules.

### 7.3 Online, build mode and Planner closed, server-side

- **Online:** #271's rule, unchanged (`isPlayerOnline`, presence mark within 60 s and a real action
  within 600 s).
- **Build mode and Planner closed:** the server cannot see the screen, so the presence ping says it:
  `POST /presence { where: "yard" | "other", planner: boolean }`. The web yard scene sends
  `where: "yard"` and `planner: this.planner !== null` (`web/src/app/scenes/YardScene.ts:266`). The
  server keeps the last answer for 120 s in Redis. A ping with no body (older clients, Flash) never
  gets a raid.
- **Yard actions during the fight** are refused with `raidInProgress` (409), next to the PvP
  attack's `yardUnderAttackErr` in `controllers/yard/yardAction.ts:268`, `:327`, `:384`
  (client side `web/src/game/presence/yardAttack.ts`), so the frozen yard stays the yard the fight ran on.
  The client has no way to act anyway (HUD hidden).

---

## 8. Where state lives

### 8.1 The schedule: `save.aiattacks` (existing jsonb, no migration)

The column already exists (`database/models/save.model.ts:292`) and holds Flash's `_history`. It
becomes server-owned:

```jsonc
{
  "v": 2,
  "lastattack": 1791100000,          // unix s, start of the last finished raid
  "nextAttack": 1791359200,          // unix s, or absent = 60 s after the session began
  "sessionsSinceLastAttack": 5,
  "attackPreference": 0,             // -1 less, 0 same, 1 more
  "lastRaidId": "r_…",              // makes finish idempotent
  "recent": [ { "id": "r_…", "at": 1791100000, "tribe": "Kozu", "health": 0.93, "stolen": {...}, "shiny": 10 } ],  // newest 10
  "fight": { "id": "r_…", "until": 1791100300 }   // only while a raid is fought (WP3)
}
```

- **`fight` (added in WP3)** is the yard's lock while a raid is fought (`services/raids/raidLock.ts`):
  the raid's id and the unix second the lock lapses by itself (the fight's length plus the 2-minute
  grace, the open raid's own TTL). `/raid/start` writes it under the row lock, in two short
  transactions with the fight run between them outside any: first a provisional lock (the
  worker's deadline plus a margin) on the yard it copies for the fight, then the fight's own, once
  it has checked the provisional one is still there (a load in between lifts it and cancels the
  raid; a second start of the same raid finds it and is refused `notWarning`). The finish, a
  finish that finds the raid cancelled, and the owner's next build-mode load remove it. While it
  holds, every yard action is refused `409 raidInProgress` and an attack load on the yard as
  under attack (§7.2). It lives on the row rather than only in Redis (§8.2), so the yard actions
  read it under the row lock they already take and `yardAction.ts` stays free of Redis; the open
  raid in Redis (§8.2) still says whether the raid is alive.

- Flash's names kept, so a Flash-era value still reads. `queued` is dropped; `s1` (Trojan) is left
  untouched for D7.
- **`aiattacks` leaves `Save.saveKeys`** (`save.model.ts:475`), so `/base/save` can no longer
  write it, like `protected` (issue #182). A Flash-era value is normalised on first read.
- The session count goes up by 1 on each own-main-yard build load (`controllers/base/load/baseLoad.ts`).

### 8.2 The open raid: Redis

- `wild-raid:<userid>` → JSON `{ id, phase, tribe, plan, seed, attackAt, warned, startedAt,
  outcome, fightSeconds }`. TTL: warning `attackAt - now + 15 min`; fight `fightSeconds + 2 min`.
  Losing Redis loses only open raids, which is a cancel (D5).
- `raid-screen:<userid>` → the last ping's `{ where, planner }`, TTL 120 s.
- Finish (and, since patch 7.5, the yard load) takes the main row lock first, then reads the raid
  key under it and applies; `lastRaidId` refuses a second apply, so a finish and a load land it
  once in either order. The key is deleted only after the row is written, so a failed apply
  leaves the raid open for the next try. (Before 7.5 the finish deleted it first with `GETDEL`.)

No new table and no schema migration.

---

## 9. Work packages

```
WP0 engine ──▶ WP1 army ──┐
WP2 schedule ─────────────┼──▶ WP3 routes ──▶ WP4 web ──▶ WP5 goal + tutorial
```

WP0 and WP2 can start together. WP4 can start against WP3's contract (§4.2) with a stub.

### WP0: Engine support for raids (shared rules) (#300)

**Goal:** the shared engine can fight a wild raid: an off-yard raid spawn, a per-raider hit limit,
and an end with no countdown. No strength multiplier (Q8: plain stats).

**Scope:** §6.2 items 1 and 3-6. New event kind `raid`, battle option `raid: { hitLimit }`, target kind `main`,
end when no raider is left (10-minute cap), fidelity notes updated. Sync to the web mirror.

**Files:** `server/src/game-rules/combat/{types,engine,replay,stats}.ts`, the web mirror
`web/src/game/combat/rules/`, both `MANIFEST.json`, `replay.test.ts` and a raid golden fixture.

**Tests:** a raider leaves after N building hits (monster hits
not counted); the battle ends when the last raider leaves or dies; the same raid log gives the same
digests on Bun and Node; existing fixtures unchanged.

**Depends on:** none. **Size:** M.

### WP1: Raid planner (server, pure) (#301)

**Goal:** from a saved yard and the schedule, the raid Flash would have sent: tribe, bearing, army,
spawn discs, hit limit, as a raid log for the engine.

**Scope:** §5. Tribe pick (random for everyone, Q3); 16 entry points, path to
the first target over the engine grid, damage along the path counting every tower (Q4); the four
make-ups with the tier tables (Abunakki and Dreadnaut mixed when the path takes damage); spawn
distances; Kozu's groups of three every 8 degrees; hits by preference. No strength (Q8).

**Files:** new `server/src/services/raids/{raidTribe,raidDirection,raidArmy,raidPlan}.ts` and tests.

**Tests:** each tribe's army against hand-worked Flash numbers (the §5.3 example among them); the
tier switches (tanks at levels 14, 27 and 40, damage dealers every 8 levels); C12 halving and C14 / 2.5; Abunakki's kamikaze cap of 5;
amplifier 1.3 / 1 / 0.5; direction picks the cheapest entry point and the
shortest on a tie, with every tower counted; deterministic for a given seed.

**Depends on:** WP0 #300 (event shape, grid). **Size:** M.

### WP2: Raid schedule and state (server) (#302)

**Goal:** the server owns `aiattacks` and can say, for a player, "a raid is due now".

**Scope:** §4.1 and §8. Remove `aiattacks` from `Save.saveKeys`; normalise Flash-era values;
count sessions on own-main-yard build loads; the due rule (level, sessions, `nextAttack`, the
4-day rule, online, screen, not under attack, nothing damaged or repairing (Q5); protection
ignored (Q6)); the Redis open-raid store with its
TTLs, `GETDEL` and cancel rules (§7.1); frequency setter (§2.1).

**Files:** new `server/src/services/raids/{raidSchedule,raidStore}.ts`;
`database/models/save.model.ts`; `controllers/base/load/baseLoad.ts`.

**Tests:** due / not due for each gate (a damaged or repairing building blocks, protection does
not); 4-day and first-raid rule gives `now + 60`; preference sets
2 / 3 / 4 days; a reload cancels an open raid and leaves the schedule; a Flash save cannot write
`aiattacks`; store TTLs and `GETDEL` exactly once.

**Depends on:** none. **Size:** M.

### WP3: Raid routes and landing (server) (#303)

**Goal:** the whole server flow of §4.2: warning, engage / prepare, start, finish, frequency, with
the outcome computed and applied by the server only.

**Scope:** presence ping body `{ where, planner }` and answer field `raid`; `POST
/bm/raid/{engage,prepare,start,finish,frequency}` as real actions; start freezes the yard and runs
the engine in a worker (`replayRunner.ts`), keeps the outcome; finish checks timing and presence
(§7.1) and applies health, repairs, theft, bunkers, champion, 10 Shiny, schedule, log (§6.3); the
fight-phase lock: yard actions refused with `raidInProgress`, the attack load refuses with
`baseUnderAttackErr` (§7.2); error codes; `docs/server-api.md`.

**Files:** new `server/src/controllers/raid/*.ts`, `server/src/services/raids/raidLanding.ts`;
`controllers/maproom/presence.ts`, `services/user/presenceAnswer.ts`, `middleware/realAction.ts`
list, `controllers/base/load/modes/baseModeAttack.ts`, `app.routes.ts`, `errors/errors.ts`.

**Tests:** full happy path on a db test yard (warning, engage, start, finish, frequency); no raid
for a ping without `planner: false`; finish too early refused; finish after presence lost cancels;
finish twice applies once; good defence gives exactly 10 Shiny, poor gives 0; theft never takes the
bank below 0; every damaged building gets `rE`; another player's attack load is refused during the
fight; yard actions refused during the fight; the outcome equals a fresh replay of the logged raid.

**Depends on:** WP0 #300, WP1 #301, WP2 #302. **Size:** L.

### WP4: Raid screens (web) (#304)

**Goal:** the player sees a Flash-style raid on their own yard.

**Scope:** §4.3. Presence ping sends `{ where, planner }` from the yard scene; the alert popup
(tribe picture, up to three monsters, Engage / Prepare, no skip); top bar "WILD MONSTERS SPOTTED!"
countdown; the attack scene in raid mode (own yard, server events and seed via `playScript`, no
army panel or input, HUD hidden, "Don't Panic!", 1x/2x), then back to the yard; result popups
(defended with +10 Shiny, poor defence with stolen amounts and "Repair now"); frequency popup; yard
locked with a banner if a raid is fighting. Uses the original tribe splash art and monster sprites.

**Files:** new `web/src/game/raid/*` (state, popups), `web/src/api/raid.ts`;
`web/src/app/scenes/YardScene.ts`, `web/src/app/scenes/AttackScene.ts`, `web/src/ui/Hud.ts`,
`web/src/ui/Popup.ts`, `web/src/game/presence/presencePing.ts`.

**Tests:** vitest for the raid state machine (warning → engage / prepare → fight → result →
frequency), countdown text, ping body with the Planner open and closed; a browser check on
`agenttester` with a forced-due raid (a dev-only way to make one due, WP3).

**Depends on:** WP3 #303 (can start on its contract). **Size:** L.

### WP5: "Survive a tribe attack" goal and the staged raid (#305)

**Goal:** D8. Goal N1 becomes "survive a tribe attack"; the tutorial's staged raid is presented as
a named tribe attack.

**Scope:** N1's condition from `baiterRuns >= 1` to a new counter `raidsSurvived >= 1`, counted
by WP3's landing for a good defence (90%+) only (Q7); goal text; the staged raid already shows "Legionnaire scouts are
attacking!" (`web/src/game/guide/steps.ts:217`), so check it names the tribe after, as
`docs/design/tutorial.md` §4 says, and update §4 and §6.1 there.

**Files:** `server/src/game-data/goals.ts`, `server/src/services/raids/raidLanding.ts`,
`web/src/api/goals.ts`, `web/src/game/guide/steps.ts`, `docs/design/tutorial.md`.

**Tests:** N1 completes after a good defence and not after a poor one; a player who already finished N1
keeps it.

**Depends on:** WP3 #303. **Size:** S.

**As built:** `counters.raidsSurvived` (`services/onboarding/state.ts`), +1 in `landRaid` only when
`defended` (`countRaidSurvived`, `services/goals/counters.ts`); N1 is "Survive a Tribe Attack" on
`raidsSurvived >= 1`. A finish sent twice lands once, so it counts once. `baiterRuns` is still
counted but no goal reads it. A player whose N1 was already marked done keeps it (done is sticky);
one who ran the Baiter but never opened Goals afterwards has no done mark and now needs a raid.
The staged raid already names the tribe before ("Legionnaire scouts are attacking!") and after
("Those were Legionnaire scouts."), so `steps.ts` is unchanged; `tutorial.md` §4, §6.1 and §6.2
say so.

### Backlog (separate issue, #306): Trojan Horse and wild-monster events

The Trojan Horse (`CUSTOMATTACKS.TrojanHorse`, `BUILDING27.as`, `WMATTACK.as:288-296`, `s1` in
`aiattacks`) and the special events WMI1 / WMI2 and Monster Blitzkrieg (`SPECIALEVENT`). Not
designed here (D7).

---

## 10. Owner questions (answered 2026-10-05)

All eight were answered by the owner on 2026-10-05 (also recorded as a comment on #226). The
sections above follow the answers.

1. **After a cancelled raid, when does it come back?** Flash's effect was "the very next time you're
   in your yard" (the timer had already run out). Or should it wait a fresh 2 to 4 days?
   **Answered:** on the player's next yard visit (no fresh wait). §7.1.
2. **Quitting during the 5-minute warning** (before the fight starts): treat it the same as quitting
   mid-fight (cancelled, comes back per Q1)?
   **Answered:** yes, it counts as a cancel. §7.1.
3. **Which tribe comes?** Flash sends your weakest Map Room 1 camp. In our Map Room 1 the
   Legionnaire camp is always one level below you, so almost every raid would be Legionnaire. Map
   Room 2 players have no camps, so Flash picked at random. Keep Flash's rule, or pick one of the
   four at random for everyone?
   **Answered:** random, one of the four, for everyone. §5.1.
4. **Flash's "find the weakest side" check was broken.** In practice raids came the shortest way to
   their first target, and Abunakki and Dreadnaut never brought tanks. Copy what Flash really did,
   or what it was meant to do (come in where your towers are weakest, with mixed armies)?
   **Answered:** what Flash meant: the least-defended side, with tanks. §5.2, §5.3.
5. **Raid a damaged yard?** Flash meant to skip raids while buildings were still damaged or
   repairing, but that check never worked, so it raided anyway. Raid anyway, or wait until the yard
   is repaired?
   **Answered:** no raid starts while anything in the yard is damaged or repairing. §4.1 rule 9.
6. **Does protection stop raids?** In Flash only bought protection did. Here bought and earned
   protection are one timer. Should any protection stop raids, or none?
   **Answered:** none. Damage protection does not stop raids. §4.1 rule 8.
7. **"Survive a tribe attack" goal:** does any finished raid count, or only a good defence (90%+)?
   Raids start at level 9, so a player who reaches that goal earlier waits until level 9. OK?
   **Answered:** only a 90%+ defence counts. §6.3, WP5.
8. **Raider strength.** Flash made raiders weaker than normal (x0.4 to x0.9 health and damage, by
   how big your yard is). For the Baiter you chose plain stats and no multiplier in the engine. For
   raids: keep Flash's weaker raiders (needs that multiplier), or plain stats (raids about 1.1 to
   2.5 times tougher than in Flash)?
   **Answered:** plain monster stats, no strength scaling at all; dropped from WP0. §5.4, §6.2.

Two further notes from the owner's review:

- A raid must count as an attack on a **normal yard**, not a wild-camp attack (§6.2 item 5).
- Harvester theft (writing the drained unbanked amount back) needs new code. That is WP3's, not
  WP0's (§6.3).

---

## 11. Beta 10 threat (owner, 2026-11-27)

The owner: the raids that come every 2-4 days must grow stronger over time ("scale up the number
of monsters, directions, drop sequence, throw some vorgs and zafreetis and maybe even champions").

### 11.1 Decisions

| # | Decision |
|---|---|
| T1 | **A threat level per player.** A wild raid defended at 90%+ raises the next raid's threat by one; a lost raid steps it back one; a cancelled raid (quit = cancel, D5) leaves it. The Trojan Horse and Moloch's raids never move it (his raids on the Inferno yard move that yard's own threat, §13.1). |
| T2 | **Higher threat, bigger raid:** more monsters, more sides (1 to 4 entry directions), groups that land over time, Vorgs and Zafreetis mixed in, and from a high step ONE random champion (Gorgo, Drull, Fomor or Korath) at a level matched to the threat. |
| T3 | **Reward stays flat:** 10 Shiny for a 90%+ defence (D4). Theft stays Flash's (D3). The more / same / less choice stays (frequency and x1.3 / x1 / x0.5 size, D2). |
| T4 | **Launch:** a player's threat starts at the number of 90%+ defences among their kept raids (`recent`, the newest 10; `defended`, or for an older record `shiny > 0`; Trojan and Moloch records not counted), **at most 6** (`RAID_THREAT_START_CAP`, owner 27 Nov). |
| T5 | **The alert shows the threat** ("Threat 7"), short, icons over words. |
| T6 | **The numbers.** One table, `server/src/config/RaidThreatConfig.ts`, holds every step. The owner approved the steps on the Review Desk (card b10-numbers, 27 Nov; 11.6). |

**Replaced October decisions:** "plain monster stats, no strength scaling" (Q8, §5.4) is now
threat scaling (bigger armies; the table has a `strength` column, 1 at every step, so the
monsters still fight at plain stats unless the owner asks); "the least-defended side" (Q4, §5.2)
holds for the first side only, extra sides come by threat; the tribe make-ups (§5.3) are kept and
Vorgs, Zafreetis and a champion are added on top. **Still standing:** D9 (raiders at the
defender's own Academy levels) and D10 (no hit limit; see 11.4 for the time limit, which is a
different rule and the owner's to confirm).

### 11.2 Where it lives

- **State:** `aiattacks.threat` (`raidSchedule.ts`), always set once read: a schedule from before
  beta 10 has none and starts at T4's count (`raidThreat.ts`, `startThreat`), written back with the
  schedule's next write (the next own-yard load counts a session). No schema migration (§8.1).
  `recordRaidFinished` moves it (`threatAfter`, held to 0..cap); `recordTrojanFinished` and
  `recordEmergenceFinished` leave it. Each kept record notes the `threat` it came at.
- **Plan:** `planRaid({ ..., threat })` (`raidPlan.ts`). The step's `size` multiplies the
  more / same / less amplifier, so N (§5.3) grows and the tribe's own make-up is kept. Vorgs (C16)
  and Zafreetis (C15) are added as a share of the tribe's army (at least one each when the share is
  above 0) and start behind it. The whole army is held to `RAID_MAX_RAIDERS` (in proportion). Sides:
  the 16 ways in are ranked as Flash ranked them (`rankRaidSolutions`); the first is the old pick,
  the others the next least-defended at least 90 degrees from those taken (`pickSideBearings`,
  falling back to 45, then any). Each type is split near-evenly over the sides, then each side's
  share over the step's `drops`; group `d` on side `s` of `S` lands at `d x gap + s x gap / S`
  (`stagedRaidEvents`, `raidDrops.ts`). The champion (`championRaider`, one draw after every
  older draw) lands alone with the last group on the first side. **Threat 0 is exactly the raid
  before beta 10:** the same draws, one side, one group at tick 0, no extras (a test holds it).
- **Engine:** `RaidEvent.champion` (`{ t, l, pl?, fb?, hp?, leave? }`) spawns a wild champion
  after the wave's monsters (Hybrid, no brain), counted as flung; `leave` sends it home that many
  ticks after it lands. `RaidEvent.retreat` sends every raider home (11.4). The fight, its replay
  and the client's playback all read `raidSpawnsUntil` from the log (`raidSpawnsUntilOf`: the
  last wave that lands something), so a raid with later groups is not over while one is to come.
- **Wire:** `RaidView` gains `threat`, `sides` and `champion`; the result gains `threat` and
  `nextThreat` (`docs/server-api.md`).

### 11.3 The alert (neon's direction 1, three critique rounds)

Under the tribe's header a centred row of pills: "[claw] Threat 12 (?)" (amber up to 7, red from
8, pulsing red from 15; tapping it floats one line under the row, "+1 Threat after a 90%+
defence, −1 after a loss.", without moving the window), "[swords] 4 sides" (only for 2+) and
"[hourglass] 4:25". Threat 0 shows neither extra pill, so the first raids look as before. A
champion leads the card row in a gold-framed card with a "CHAMPION" tag on its top edge and its
level as a dark chip with gold text ("Lv 3"); on an upright phone it becomes a banner over the
three monster cards. "+N more" under the cards counts the raiders the cards leave out, so the
cards add up to the headline. "Prepare defences" is a bordered button at every size. On a phone
on its side the pills sit beside the tribe picture and "+N more" beside the answers, so both
buttons stay on a 390 px tall screen. The result popup is unchanged (the finish answers
`threat`/`nextThreat` for a later use).

### 11.4 Two rules found while measuring (owner approved, 27 Nov)

- **Retreat timer.** Vorgs and Zafreetis can heal a raider fighting a bunker defender or the caged
  champion for good, so a threat 5+ raid on yardtester's yard often ran to the 10-minute cap that
  the player must watch. Each step 1+ now ends with a retreat wave `retreatSeconds` (
  180, 3 minutes) after the last group lands; threat 0 has none (D10 is unchanged there).
- **Champion leave.** A lone champion the towers cannot reach (a Fomor sniping from out of range)
  also kept raids to the cap; a wild champion leaves `RAID_CHAMPION_LEAVE_SECONDS` (120, 2
  minutes) after it lands.

### 11.5 Server cost (measured 27 Nov 2026)

One fight per raid, run once at `/raid/start` in the replay worker (`fightRaid`), on yardtester's
real yard (98 buildings, its own bunkers, Academy and caged champion) with the placeholder table,
8 seeds each, Bun on the development PC (a VPS core may be about 2x slower):

| Threat | Raiders | Fight (mean / max s, 1x) | CPU per fight (mean / max) | Worker heap | Plan in Redis | `/raid/start` body |
|---|---|---|---|---|---|---|
| 0 | 140-183 | 29 / 42 | 0.16-0.19 s / 0.29 s | ~10 MB | ~1 KB | ~28 KB |
| 10 | 300-330 | 210-232 / 236 | 0.5-0.7 s / 0.9 s | ~12-14 MB | ~6 KB | ~32 KB |
| 20 (cap) | 363-400 | 242-251 / 251 | 0.55-0.9 s / 1.3 s | ~13 MB | ~7 KB | ~33 KB |

Projected at one raid per player every two days at most (the "more" choice; 0.5 raids per daily
player per day), every raid at that threat:

| Daily players | Raids a day | CPU a day at threat 0 / 10 / 20 | Busiest hour (10% of a day) at threat 20 |
|---|---|---|---|
| 400 | 200 | 0.6 / 2 / 3 min | 20 raids, 18 s CPU |
| 4,000 | 2,000 | 6 / 20 / 30 min | 200 raids, 3 min CPU (5% of a core) |
| 40,000 | 20,000 | 1 / 3.3 / 5 h (0.2 core all day) | 2,000 raids, 30 min CPU (half a core; 0.56 starts a second, a quarter of the two-worker pool) |

Every fight is far inside the 20 s replay deadline. Open raids in Redis stay small (at 40,000 daily
players about 330 open at the busiest moment, ~2.5 MB). Not measured: the cost on the player's own
device of drawing 400 raiders and healers (the client plays the same fight).

### 11.6 The owner's steps (Review Desk b10-numbers, 27 Nov 2026)

| Threat | New at this step |
|---|---|
| 0 | today's raid (no threat pill) |
| 1, 3, 5 ... 19 | +10% monsters each (x2.0 at 19) |
| 2 | 2 timed drops |
| 4 | 2 sides |
| 6 | Vorgs (5%); the launch start is capped here |
| 8 | 3 sides + Zafreetis (2%) |
| 10 | one champion, level 1 |
| 11-19 | the champion's level rises to 6: 2 at 11, 3 at 13, 4 at 15, 5 at 17, 6 at 19 |
| 12 | 4 sides |
| 14 / 18 | 4 / 5 drops |
| 20 | the top |

Built from those lines only: the drops stay 2 from 2 to 13 (no 3), the healer shares stay 5% and 2%,
and the champion's power is 0 at every step. The numbers report's fuller table
(`agent-handoffs/reports/beta10-numbers.md` §7) also had 3 drops at 9, healers rising to 10% / 5%
and powers 1-3 from 12; the owner's card did not name them, so they are left out (threat 16 adds
nothing over 15). The gaps between groups are the report's (10 s, 12 s from 8, 15 s from 12), and
the Vorg and Zafreeti shares are of the tribe's army, added on top of it.

The alert's champion card shows the Champion Cage's picture (painted, or the original with the
Classic look), cropped to the creature (`championCrop`, `web/src/game/portraits.ts`): the whole
frame left a level-1 Fomor a speck that read as a battle sprite.

## 12. Frostmaw's Christmas chain (owner, 2026-12-08; was the frost raids of 2026-11-29)

A Christmas event in five steps per player. Beta 10's one-off mystery raid (5% of wild raids above
level 40, revealed once) is replaced by it. Ships hidden in beta 11: the owner schedules it on the
Events page.

### 12.1 Decisions (owner grilling, 8 Dec)

- Off until scheduled: the Frostmaw row has no dates in code. On the Events page the owner sets the
  dates and two numbers: "Hours between one step and the next" (pre-filled 23) and "After all 5
  steps: chance a wild raid is Frostmaw's" (pre-filled 50%). A running run is locked.
- Every player past the guided start (no yard-level gate), main yard on Map Room 1 or 2. Each step
  plays on the main yard's own load (not a map's), like Moloch's emergence: no timers, no polling.
- Step 1: a blizzard for this visit (desk frost-chain-r1, 8 Dec: "Make it a real blizzard": dense
  wind-driven snow in gusts, big near flakes, sheets of blowing snow, one sheet on Low), over any
  weather pick, gone when the player leaves the yard; never again. Step 2: the blizzard and the
  watcher 1-5 minutes in, ~30 s, then it walks off; missed if the player left first. It stands
  outside the yard, past the north corner, looking in (owner, 8 Dec: "watch from outside the yard's
  boundary"); the main yard's grass grows past that corner to hold it while it or its prints are due
  (`frostWatchMargin`, as for Moloch's cave). As it appears the camera glides to it once and back
  (desk frost-chain-r2: 1 s out at the player's zoom, 5 s hold, 1 s back; any input, any other camera
  move or a window opening ends it where it is; skipped when a window is open; `watcherGlide.ts`). Its footprints lead away from the yard, outside the
  plot, and stay until step 3.
- Steps 3, 4, 5: frost raids ("???", silhouettes) at threat -1 (held at 0), threat, threat +1;
  only the eight frost monsters; no champion at 3 and 4, Krampus L6 (all three abilities) at 5.
  Step 5 ends with the reveal; win or lose the rift opens (`rift_open_at`, for the Frozen Rift).
- Stakes and prize as a wild raid (10 Shiny at 90%+); the threat never moves. Beating step 5 at
  90%+ also pays a winter trophy, once ever: the Krampus Skull Shrine (`FROST_PRIZE_DECORATION`, decoration 237, never sold).
- A raid step counts when its raid lands; one called off comes back on the next load, and the next
  step's gap counts from the landing. It waits (never skipped) for a yard with nothing damaged or
  repairing and for bought protection to end.
- Wild raids pause while a player's chain runs. After it, the run's chance of their wild raids are
  Frostmaw's, Krampus L6, shown openly. No step comes after the run's end.
- Frostmaw goes first: a load that plays a step holds Moloch's emergence to a later load.

### 12.2 Where it lives

| What | Where |
|---|---|
| The rules (gates, order, threats, pause) | `server/src/services/raids/frostChain.ts` |
| The per-player row `bym.frostmaw_chain` | `frostChainStore.ts`, migration `20261220_CreateFrostmawChain.ts` |
| The load hook and the load answer's `frostchain` | `frostChainOnLoad.ts`, `controllers/base/load/baseLoad.ts` |
| A raid step's raid; its landing (step, rift, prize) | `raidFlow.ts` `openFrostChainRaid`, `settleRaid` |
| Frost army (eight monsters), mystery, Krampus | `raidPlan.ts` `planRaid` (`chainStep`), `frostArmy` |
| After-chain roll, window, chance | `frostRaid.ts`, `raidFlow.ts` `raidOnPing` |
| Dashboard row and numbers | `game-data/events/eventCatalogue.ts`, `frostRaids.ts` |
| Storm, watcher, footprints | `web/src/game/raid/frostChain.ts`, `FrostWatcher.ts`, `game/yard/plugins/frostChain.ts`, `YardRenderer.setFrostStorm` |
| Art (frost-chain-art, owner's picks 8 Dec: watcher A, footprints B, Krampus Skull Shrine) | `server/public/assets/frostmaw/`, `buildings/decorations/winter/frostmaw-skull-shrine*`, `revampDecorations.ts` |
| Test hooks: `raid/dev/frostchain { step?, hoursAgo?, forget? }` (local only); `?frostwatchin=<s>`, `__frostPrize()` (dev builds) | `controllers/raid/raid.ts`, `frostChain.ts` |

### 12.3 On the page (neon's direction A, three critique rounds, 29 Nov)

| What | Where |
|---|---|
| Names, lore drafts, pictures, the reveal's words | `web/src/game/raid/frostRaid.ts` |
| The alert (mystery and open), the lock, the result's line, the reveal pop-up | `web/src/ui/raid/RaidScreens.ts`, `web/src/ui/styles/frost-raid.css` |
| The order: reveal (first frost raid only), result, three choices, then the thaw | `web/src/game/raid/raidAftermath.ts` |
| The snowfield's state across the fight and the yard after it | `web/src/game/raid/frostSnow.ts` |
| The sweep (a diagonal front with a mist band, 0.25 s hold + 2 s; a 1.6 s fade on Low; at once with reduced motion) and the thaw (1.4 s fade) | `web/src/game/yard/YardRenderer.ts` `setFrostSnow`, `YardGround.setFrost` |

- The mystery: "??? Tribe" in ice blue, "An unknown frost force is coming!", the Frost Shaman a
  black silhouette with lit eyes, every card a black silhouette (cut from the monster's transparent
  Hatchery picture, `-150.png`, or its small icon for C16+) on a frosted tile, "???" for every name
  and count and "+??? more" (Krampus's card keeps "Lv 6", owner 30 Nov), the threat hint "This raid won't change your Threat." and an "i"
  in place of the pill's "?". An icy glow replaces the red alarm.
- Open: "Frostmaw Tribe", Krampus Lv 6, the monsters by name; the look's portraits, the frost
  ones for C1, C5, C6, C8, C9, C10, C14 and C16 (the others have no frost look yet).
- The snow covers every ground but lava (the Christmas season's covers grass grounds only); no
  props, no presents; falling snow by the Quality. The fight's scene sweeps it in; the yard after
  the fight opens on it and thaws once the last pop-up closes.
- The reveal has no X: "See battle results" is its one way on. Its lore line, the owner's pick of
  three drafts (30 Nov): "Old as the first snowfall, he sends his frozen tribe to any yard that burns
  too warm."

## 13. Moloch's raids on the Inferno yard (owner, 2026-12-04)

The Inferno version of the wild monster raid, for beta 11: Moloch's Inferno monsters (IC1-IC8)
raid the player's own Inferno yard. Until now only real players attacked an Inferno yard
(`inferno.md` §1, §2.3); the surface raids hit only the main yard.

### 13.1 Decisions (owner grilling, 4 Dec)

- The same raid as on the surface: the alert with "Engage now" / "Prepare defences" and the
  5-minute countdown, a live fight on the yard, quitting the game during the fight cancels it.
- Every Inferno yard, from the day it appears: no player level or Map Room gate.
- **Sized as the surface's raids (owner, 30 Dec 2026: "model inferno closely to overworld"; this
  replaces the ladder by Inferno level and "no threat" of 4 Dec).** See §13.5.
- When: the player's one more / same / less choice (2 / 3 / 4 days), on the Inferno's own clock (a
  separate due time from the surface raid). It lands only while the player is online and on the
  Inferno yard with the Planner closed (the surface gates, applied to the Inferno yard: 4 Inferno
  yard loads since the last raid, a real action in the last 10 minutes, no in-game check pending,
  nothing damaged or repairing, no protection bought on the Inferno yard), never while a surface
  raid or Moloch's cave emergence raid is open, and no surface raid opens while it is.
- Stakes as on the surface: 10 Shiny for a 90%+ defence; the raiders take Bone, Coal, Sulfur and
  Magma from the harvesters' unbanked buffers and the purse (never more than held); damaged
  buildings repair afterwards. The Housing Bunkers' monsters defend and can be lost, as against a
  player's attack on the yard. Not counted (helper's call, for the owner to confirm): the weekly
  Fighting quest's held defences and the onboarding raid goals stay surface-only.
- The alert: the surface alert, Moloch-flavoured (§13.3).

### 13.2 Where it lives

| What | Where |
|---|---|
| The swap table (surface kind to Inferno monster), the one size number, the time limit | `server/src/config/InfernoRaidConfig.ts` |
| Tribe `"Inferno"`, the plan (the surface's army and threat step, swapped to IC monsters; Korath type 4), the due rule, the session count, the test hook switch | `server/src/services/raids/infernoRaid.ts` |
| The landing on both rows: Inferno row (health, repairs, harvesters, housed, its schedule), main row (`iresources` purse, Shiny) | `server/src/services/raids/infernoRaidLanding.ts` |
| The schedule: the Inferno row's own `aiattacks`, in the surface's shape; the choice is copied from the main row at each Inferno load and on `/raid/frequency` | `raidSchedule.ts` shapes, `raidFlow.ts` `setRaidPreference` |
| Opening it: a ping with `where: "inferno"`; start, fight lock, finish and cancel on the Inferno row (main row locked first) | `raidFlow.ts` `infernoRaidOnPing`, `lockRaidRows`, `raidYardKind` |
| One open raid per player in Redis keeps it apart from the surface and emergence raids | `raidStore.ts` (unchanged) |
| The Inferno load: counts the session, lands a finished fight or cancels a left one, answers `raidresult` / `lastraid` | `controllers/inferno/infernoLoad.ts` |
| A player's attack on the Inferno yard is refused while Moloch's fight holds it | `controllers/inferno/playerAttack.ts` |
| The Inferno row's own threat, moved at the landing (`"Inferno"` stays in `THREAT_FREE_TRIBES`, so `recent` never sets a start: everyone starts at 0) | `infernoRaidLanding.ts`, `raidThreat.ts` |
| Test hook: `POST /api/:v/admin/inferno-raid { userid, level?, threat? }` (owner-only; 404 unless local or `INFERNO_RAID_TEST=1`; `level` plans the next raid for that Inferno level, once; `threat` sets the Inferno row's threat), `raid/dev/due { inferno: true, level?, threat? }` locally, and in the dev console `__ownYard("inferno")`, `__raid.due({ inferno: true, level: 40, threat: 10 })` | `controllers/admin/infernoRaid.ts`, `controllers/raid/raid.ts`, `web/src/app/App.ts` |
| The client: the Inferno yard's ping, the raid plugin on both yards (each its own raids and results), the raid scene on the Inferno's tables, back to the Inferno yard | `web/src/app/scenes/YardScene.ts`, `game/yard/plugins/raid.ts`, `game/raid/raidYardFlow.ts`, `game/raid/raidSession.ts`, `app/scenes/AttackScene.ts` |

### 13.3 On the page (neon's direction 1, "ember-tinted alert", and one critique round, 4 Dec)

| What | Where |
|---|---|
| Words and picture: "INFERNO MONSTER ALERT", "Moloch", "N Inferno monsters are coming!", "MOLOCH'S ARMY SPOTTED!", the lock, the result ("You held off Moloch's raid!" / "Moloch broke through!", "Moloch took"), the frequency pop-up (Moloch's taunt; the surface's three choices, which size his raids too since 30 Dec 2026) | `web/src/game/raid/infernoRaid.ts`, `raidText.ts` (`Inferno`: Moloch's portrait `portrait_moloch.png`) |
| The alert, top bar, lock, result and frequency pop-up | `web/src/ui/raid/RaidScreens.ts` |
| Molten amber name, charred wells and pills (toasted ochre on Classic), framed monster pictures (painted on Modern, Flash's on Classic), Moloch's magma rim, a slower crimson-and-magma alarm (1.6 s), ember glows round the skinned bar, lock and poor result | `web/src/ui/styles/inferno-raid.css` |
| Shared fixes from the critique: the top bar's own width, and on portrait phones full width below the corner buttons; the stolen amounts wrap flush | `web/src/ui/styles/raid.css` |
| Layout check case `raid-alert-inferno` (Korath Lv 6, 4 sides), from `__raidAlert(0, 0, "inferno")` | `web/e2e/layout/windows.ts`, `game.ts`, `web/src/ui/raid/raidAlertPreview.ts` |

### 13.4 Server cost

One fight per raid at `/raid/start`, as on the surface. Measured with the old ladder (its armies were
bigger at the low rows than §13.5's), 4 Dec 2026 on yardtester's Inferno
yard (35 buildings) with the placeholder ladder, 3 seeds per row, Bun on the development PC (a VPS
core may be about 2x slower):

| Inferno level row | Raiders | Fight at 1x | CPU per fight | Plan in Redis |
|---|---|---|---|---|
| 1 | 12 | 280-310 s | 35-65 ms | ~0.4 KB |
| 10 | 49 | 205-220 s | 75-160 ms | ~1.5 KB |
| 20 | 68 | ~97 s | ~180 ms | ~2.6 KB |
| 30 (Korath) | 97 | ~84 s | ~260 ms | ~2.8 KB |
| 50 (Korath 6) | 153 | ~143 s | 245-290 ms | ~8.4 KB |

At most one Inferno raid per Inferno player every two days (the "more" choice). Worst case, every
daily player has an Inferno yard and takes every raid at the top row (~0.3 s CPU, 0.6 s on a VPS):

| Daily players | Raids a day | CPU a day | Busiest hour (10% of a day) |
|---|---|---|---|
| 400 | 200 | ~2 min | 20 raids, ~12 s |
| 4,000 | 2,000 | ~20 min | 200 raids, ~2 min (3% of a core) |
| 40,000 | 20,000 | ~3.3 h (0.14 core all day) | 2,000 raids, ~20 min (a third of a core, inside the two-worker pool) |

No polling: it rides the existing 30-second presence ping. A ping from the Inferno yard with no raid
open costs one Redis read, the presence marks and two small indexed column reads (main row by key,
Inferno row by `baseid`); only a raid otherwise due reads and catches up the whole yard. At 40,000
daily players with ~1,000 on their Inferno yards at the busiest moment that is ~33 pings/s, ~66
small reads/s.

### 13.5 The size, the surface's way (owner, 30 Dec 2026)

- **Army:** the surface's own `raidArmy` on the Inferno yard: from what stands there, with a surface
  tribe's make-up drawn as `chooseRaidTribe` draws it, the Inferno level standing in for the
  player's level, times the threat step's `size`, the more / same / less choice and
  `INFERNO_RAID_SIZE` (0.8: with the monsters players really keep, 40 / 59 / 61 / 83% of the yard is left at Under Hall 3-6; the figures below were measured at 1). Then every kind becomes its Inferno counterpart
  (`INFERNO_RAID_SWAP`), keeping its housing space, not its count.
- **Threat:** the Inferno row's own `aiattacks.threat`, from 0: +1 for a 90%+ defence, -1 below, a
  cancelled raid leaves it. `RAID_THREAT_STEPS` gives the sides, drops, healers' share and champion.
  The pill and its hint are the surface's. The main yard's threat, the emergence raids and the pit
  raid (no threat) are untouched.
- **Korath** is the only champion: from threat 10, at the surface's champion levels.
- **Raiders fight at the player's own Inferno Academy levels**, as on the surface. A raid planned
  before this keeps the levels in its log and is still fought as it was.
- **Different from the surface:** the Inferno has no healers, so Vorgs' and Zafreetis' share comes
  as Balthazars; and raiders leave 180 s after the last drop at every threat (the surface has no
  limit at threat 0), or a small raid on a yard with few towers runs about 11 minutes.
- **Checked** by fighting raids on copies of real yards at Under Hall 3-6. Yard left on average at
  the threat a player settles at, against the surface's 56 / 64 / 71 / 77% at Town Hall 3-6: with
  the monsters they really have 31 / 52 / 55 / 82%, with half-full Compounds (1 / 2 / 2 / 2)
  41 / 72 / 77 / 83%, with full ones 68 / 83 / 82 / 89%. The surface's figures come from
  the monsters its players really keep, so the size is set by that line: 0.8 gives 40 / 59 / 61 / 83%.
  Those yards have today's one Compound. At 0.8 with 1 / 2 / 2 / 2 full Compounds 76 / 88 / 89 / 92% is
  left, half full 49 / 81 / 79 / 87%.
