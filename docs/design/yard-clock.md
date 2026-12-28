# The yard clock: every building timer as an absolute time

Status, 28 Dec 2026: steps 1 to 4 of 7 are built (§10). Step 2, the silent comparison, ships in patch 13.8.
Steps 3 and 4 are for the beta after it, behind five switches that are all **off** by default; with them off nothing a
player sees uses the clock.

Owner decisions behind it: one set of rules for every yard and camp; the screen changes by itself at the
exact second; damage freezes the time left as of the attack; no polling; safe steps that can each be undone.

## 1. The problem

A build, upgrade or fortify countdown is stored as "seconds left as of `savetime`" (`cB`, `cU`, `cF`), and
health as "health as of `savetime`". A stored row is therefore wrong from the first second after it is
written, and every reader has to replay the time since by itself. The readers replay different parts
(some timers only, some repairs too), which is the cause of the faults of 10, 11 and 24 Nov, 4 Dec and
27 Dec, and of the ones in §6.

## 2. What is stored

On the building's own entry in `buildingdata`, in place of `cB`, `cU`, `cF`, `hp`, `rE` and its
`buildinghealthdata` entry:

| Field | Meaning |
| --- | --- |
| `job: { k, e }` | A job running. `k` is `build`, `upgrade` or `fortify`; `e` is the second it ends. |
| `job: { k, left }` | A job paused by damage, `left` seconds to go. |
| `hp` | Damaged, not being repaired. Does not change with time. |
| `repair: { h, s, e }` | Being repaired: health `h` at second `s`, whole at second `e`. |
| `queued` | A second countdown found on one building in an old row. The server never starts one. |

A job is running exactly when its building is whole. Everything else on the entry (`l`, `fort`, `prefab`,
`cL`, `hl`, `wd`, ...) is unchanged.

**Why on the building and not in a column of its own.** (From step 7 on. Until then, while the old fields are still
written, the same four fields stand in the column `yardclock`, see §7.) Recycling, moving or losing a building takes its
job along, and the outpost slices (`mapdata`, `incomedata`, `flingerdata`) copy whole entries, so they
carry it too. A second map would have to be kept in step by hand, as `hp` and `buildinghealthdata` are today.

**Why the repair's end is stored too.** It follows from `h`, `s` and the repair table, but a patch that
changes the table must not move a repair that is already running.

### How the other timers fit

| Timer | Today | Decision |
| --- | --- | --- |
| Build, upgrade, fortify | seconds left at `savetime` | `job` |
| Repair | health at `savetime`, plus a rate | `repair` |
| Starter Kit building | `cB` with `prefab` | `job` `build`; `prefab` stays and gives the level at the end |
| Locker, Academy, Lab research | absolute end | Stay: already right at any moment. |
| Store buffs, protection | absolute end | Stay. |
| Siege Lab and Factory | absolute end, pushed back while the building is at 0 health | Stays now. The push is only added when the row is caught up; it can take the paused form of `job` later. |
| Hatching | queue, `hstage`, `monsters.saved` | Stays. It is a flow with its own clock, and stops and starts with Housing room, so it has no single end. It takes the second each building finished from the events of §3. |
| Harvesters | buffer `st` and `cP` at `savetime` | Stay: a flow. `savetime` keeps the meaning "the flows are settled to here". |
| Champions | feeding time absolute, healing from `savetime` | Stay: a flow, as harvesters. |
| Wild camp regrow | `savetime` + 12 h | Stays, 12 h after the last attack, never under a running attack. A camp has no jobs, so nothing else moves its `savetime`. |

## 3. The one way to read a yard

`yardAsOf(yard, T)` in `asOf.ts` returns `{ yard, events, next }`.

- **Pure.** No clock and no database inside; the yard handed in is not changed.
- **`end <= T` is finished.** At the end second itself the job is done.
- **Reading twice is reading once.** `asOf(asOf(y, a), b)` = `asOf(y, b)` for `a <= b`, events included.
  How often a row was written in between never matters.
- **It does not go back.** Asked for a second before the yard was last settled, what had ended stays ended.
- **`events`** is everything that ended, each with its own second, oldest first, a repair before a job at
  the same second. Whoever **writes** the settled yard must pay them (points, quests, notices). A reader
  that writes nothing ignores them. This is what stops finishes from going unpaid (§6, W2).
- **`next`** is the next second anything ends by itself, or null. It replaces the halving search for the
  Flinger, times the client's change of picture and gives the grouped notice its moment.
- **Nothing ended: the same object comes back**, so there is nothing to write.

While an attack runs, readers ask for the attack's start (`readingMoment`). Otherwise a job could be shown
as finished, and its points paid, before the landing says it was frozen.

The guard, `rawCountdowns.test.ts`, fails when a file outside its list names a raw countdown field or one of
today's replay functions. The list holds today's 64 files and the comparison of step 2, which goes with the old
fields, and may only shrink. **Its limit:** it cannot
see code that loads a stale row and reads only `l` or health.

After step 3 the list is the same length: with its switch off, each reader still runs today's code, which names the
fields. The lines go when the switches do. **A type for the raw column that only the clock can open was tried and
dropped:** it makes 487 errors in 125 files, nearly all in code that reads a yard already caught up under its lock,
which would need a cast each. A type that has to be cast away that often guards nothing. New readers use
`yardNow.ts`.

## 4. Damage

`afterAttack(yard, { start, over, health })` in `changes.ts`. `start` is the attack's start, `over` the
battle's own last second (start plus ticks fought, `outcome.tick / 80`), `health` what the battle left.
**The moment of settling is not an argument**, so a late landing cannot give another answer.

1. The yard is settled at `start`. That is also the yard the battle is fought on.
2. A building the battle left with less health than it had is hit. Any other is untouched.
3. Hit, job running: `left = e - start`. Hit, job already paused: `left` stands.
4. Hit while under repair: the repair goes on by itself, as today, from the battle's health and `over`.
5. Repaired at R, by time, Shiny or a friend: `e = R + left`.

**In step 3, on today's fields** (`landOnClock.ts`): the landing finishes nothing, so there is nothing it could fail
to pay. It writes the yard as of the attack's start with the battle's health, `savetime` included, and the owner's next
load runs on from there and pays. Only a hit repair has to start again from the battle's end: its `rE` then carries that
second instead of 1 (`healsFrom`), and the row still stands at the attack's start. Saves in mid-attack leave timers and `savetime` alone. Wild camps are not touched by this:
`savetime` stays the landing, and the 12 hours count from it.

**The attack remembers its second.** `settleAndClaim.ts` settles, pays and marks the yard in one transaction, and the
attack's own entry in `attacks` keeps that second as `asof`. The landing starts from there, not from the switch, so turning
it during a battle changes nothing for that battle.

**An attack holds the yard until it has landed.** Its timers stand and nobody writes it, for the attack's window and, once
something was dropped, for up to 10 minutes more (`LANDING_HOLD_SECONDS`, the one place that says so), so that the server can land an attack whose player
left. Normally that takes under a minute. If it has not landed by then and the owner has used the yard since, the attack is
given up: no loot, no damage. The hold ends by the clock alone, so no yard can stay locked.

**One way to settle.** `lockToSettle` and `lockManyYards` (`lockYards.ts`) lock every yard involved by ascending
`basesaveid`, an attacker's source outposts included, read the rows again and only then read the second. The functions that
settle an outpost take nothing but that second (`LockedSecond`, a type of its own). A row is never written as of an earlier
second than it already is: gifts, helps and trades leave the second to the catch-up, and a landing reads it for the
attacker's armies after its locks, not before the replay. None of this, nor the check for a running attack, depends on a switch.

**What finished is told in the transaction that settles it,** or neither happens and the next request does both. The one
exception is the player opening their own yard: the answer itself names the jobs, and the bell's line is written just after.

A wild monster raid catches the yard up as it lands, as before; the jobs of what it hit are held over that catch-up
(`holdHitJobs`). The raid notes the second it began when it locks the yard, and its landing goes by that note, not by the
switch. An attack on an Inferno yard never moved the target's `savetime` or timers, so it was right already.

## 5. Worked examples

A tower with 6,000 health that heals 17 a second (353 s from nothing). T0 is when it was stored. Each row
is the test of the same number in `clock.test.ts`.

| # | Case | Result |
| --- | --- | --- |
| 1 | 1 h upgrade, attacked 2 h in | Finished at T0+1h, then damaged. Stays built however late the owner returns. |
| 2 | Ends at the attack's very second | Finished. |
| 3 | Ends 1 s after the attack's start, hit | Paused, 1 s left. |
| 4 | 10 h upgrade, hit at 4 h, owner back 500 h later | Paused, still 6 h left. |
| 5 | The same, repair started when they are back at B | Whole at B+353 s, finished at B+353 s+6 h. |
| 6 | Not hit | Keeps its end. |
| 7 | Hit at 1 h, 5 h and 50 h, never repaired | 9 h left: the first attack's figure stands. |
| 8 | Repair running, hit again | Fought at the health healed so far. The repair goes on from the battle's health and end; the job's time left stands. |
| 9 | Repair running, that building not hit | The repair keeps its end. |
| 10 | Repair ended between two attacks | The job ran in between; the second attack freezes what was then left. |
| 11 | Repair and job both ended before the second attack | Damaged but built. |
| 12 | Abandoned attack, settled after 1 min, 10 min or 25 h | The same yard each time: 30 s left at the start stays 30 s. |
| 13 | Read while the attack runs | Reads as of the attack's start. |
| 14 | Kit building hit while being built | Paused; when finished it has its kit level. |
| 15 | Speed-up of 1 h | The end moves 1 h earlier. |
| 16 | Speed-up longer than what is left, or a paid finish | Finished at that second. |
| 17 | Speed-up on a paused or just ended job | Refused, as today. |
| 18 | Repair now | Whole at that second; the job runs on from it. |
| 19 | Nobody opens the yard for 60 days | Each job ended at its own second. |
| 20 | A job longer than 30 days | Not cut (see below). |
| 21 | The outpost changes hands | A running job keeps its end, a paused one its time left. The new owner continues both. |
| 22 | Read at the end second, and 1 s before | Finished; not finished. |
| 23 | Old row, ended long ago | Converted with its true end; finished on the first read. |
| 24 | Old row, damaged | Paused with the seconds it shows. |
| 25 | Old row, repairing | Heals from `savetime`, then the job runs on. |
| 26 | Old row, a reading at full health | Pauses nothing (bug #79's rule). |
| 27 | Old row never saved | Its countdown starts at the moment of conversion; an Inferno yard's at `createtime`. |
| 28 | Old row with two countdowns on one building | The second starts when the first ends. |
| 29 | A fired trap's zero in the health map | Kept. There and back changes nothing. |

**The 30-day cap** exists because the Flash client replayed at most 30 days. An absolute end has nothing to
replay, so it goes. It has no effect today either: the longest step in the cost tables is 14 days (main yard;
13.3 Inferno, 9.2 outpost; fortify 4) and a repair adds an hour at most.

## 6. Who reads a stored row today

Read by following every file in `server/src` that names `buildingdata`, `savetime` or a countdown, leaving
out stored yards, migrations and tests. "Proven" names the test that shows the fault; "unproven" was found
by reading only.

### Wrong today

| # | Where | What goes wrong | Proof |
| --- | --- | --- | --- |
| W1 | `finaliseAttack.ts` landing; the same lines in `baseSave.ts`; `armies.ts` `catchUpArmiesForAttack` | A repair running on an **outpost** nobody has open is neither healed for the battle nor credited when `savetime` moves. The outpost is fought damaged, the repair starts again, and the job behind it loses that time. Main and Inferno yards are caught up first and lose only the battle's length. | **Fixed** (`ATTACKS`). Proven for both landings, off and on: `finaliseAttack.test.ts`, `baseSave.attack.test.ts`, `armies.test.ts`. |
| W2 | `armies.ts` with `finishEndedTimers`, and both landings with `advanceBuildingTimers` | A job they finish pays **no points**, is not booked for the empire board and counts for no quest or achievement: the later catch-up finds nothing to finish. | **Fixed** (`ATTACKS`). Points, quests and achievements proven on a real database, `yardClock.db.test.ts`; points at the landings in the tests of W1. The board reads the points. |
| W3 | `applyLayout.ts`, `upgradeWalls.ts` on the **main yard** (outposts and the Inferno yard are caught up first) | They move `savetime` forward with the timers only, so the harvest, repair healing and other flows since the last write are lost. | **Fixed** (`PLANNER`). Proven for both, `plannerYard.test.ts` "(W3)". |
| W4 | `idleWorkers.ts` `outpostWorkerAt`, used by `ownOutpostsNow.ts` | Repairs not replayed: the map's construction badge stays, with no end, after repair and job are over. | **Fixed** (`MAP`). Proven, `wrongToday.test.ts` |
| W5 | `derivedLevels.ts` `flingerLevelAt`, used by `flingerLevelsNow.ts` | The same: sight and attack range keep the old Flinger level. | **Fixed** (`MAP`). Proven, same file |
| W6 | `housing.ts` `housingCapacityNow`, used by `ownArmies.ts`, `repeatMoves.ts`, `transferMonsters.ts`, `transferBatch.ts` | The same: a repaired Housing counts for 0. | **Fixed in patch 13.9**, whatever the switches; `MAP` adds the reading of a yard under attack. Proven, same file |
| W7 | `catchUpMonsters.ts` `catchUpArmy`, through `armies.ts` | The same: a Hatchery repaired since hatches nothing on the map, at attack entry or in a transfer. Where the result is written, `monsters.saved` moves and those hatches are lost. | **Fixed in patch 13.9**, whatever the switches; `MAP` adds the reading of a yard under attack. Both proven, the lasting loss too, same file. |
| W8 | `mapSaveData.ts` for a visitor | The same: shown damaged and unfinished. | **Fixed** (`VISITS`). Proven, `mapSaveData.test.ts` |
| W9 | `joinGate.ts` `hasObservatory` | A build finished since the last write reads as still building: "no Observatory". | **Fixed** (`VISITS`). Proven at the gate itself, `yardNow.test.ts`. A player meets it only when a build ends while their page is open and nothing has written the yard since. |
| W10 | `baiterTests.ts` `startAnswer` | A friend's test fights the inviter's main yard as last written: finished towers still under construction, repairs not done. | **Fixed** (`VISITS`). Proven, `yardNow.test.ts` |
| W11 | Columns copied at a write: `thlevel`, `flinger`, `catapult`, `points`, `outpostpoints` (`userCell.ts`, `profiles.ts`, `outpostPointsStore.ts`, `empireBoard.ts`) | They lag until the next write. | **Left.** True by reading, no test of its own. Sight and range do not use the `flinger` column any more (`flingerLevelsNow`); the rest is shown to others only and catches up at the owner's next load. Working them out at each read would cost a yard per row of a list. |
| W12 | `takeoverQuote.ts`, `takeoverOffer.ts`, `takeoverCell.ts` | The price and event points count an upgrade that ended since the last write at its old level. All three agree with each other. | **Fixed** (`VISITS`). Proven, `yardNow.test.ts` |
| W13 | `achievements/record.ts` (the player's other outposts), `baiterLevels`, `gift.ts` `readCaps` (the friend's cap), `ownYardCopy.ts` and `bonusYardCopy.ts` (event copies), `getMapRoom1.ts`, `setMapVersion.ts`, `pitState.ts`, `surfaceInferno.ts` `underHallLevelOf`, `lootEvents.ts` | Read levels off a row not caught up, so a job just ended counts a visit late. | **Fixed** (`VISITS`), all by the one reader `buildingsNow`. Proven for the Baiter level and the Yard Planner gate, `yardNow.test.ts`; the others have no test of their own. |

### Already correct

| Where | Why |
| --- | --- |
| Everything a yard action runs: `build`, `upgrade`, `fortify`, `repair`, `recycle`, `speedup`, `instantUpgrade`, `buildWalls`, `wallBlocks`, `move`, `decor`, `hatchery`, `production`, `juice`, `bunker`, `housing` rules, `academy`, `lab`, `locker`, `siege`, `champion`, `chamber`, `mapRoom`, `starterKit`, `bank`, `yardState`, quests, guide, notice board | `yardAction.ts` locks the row and runs `catchUpYard` first. |
| `catchUp.ts` and its steps | They are the replay. |
| Owner's load: `baseLoad.ts` | `catchUpOwnerYard`, `catchUpOwnerOutpost`; the Inferno in `infernoLoad.ts`. |
| `hccPeek.ts`, `hccOutposts.ts` | A caught-up copy; the list catches up only an HCC still building, the only thing it reads. |
| `autobank.ts` | Replays repairs and countdowns, and splits at each finish. |
| `helpRules.ts`, `helpFacts.ts`, `help.ts` | Repairs then buildings on a copy; the help itself on the locked, caught-up yard. |
| `gift.ts`, `giftAll.ts`, `trade.ts` | Set `savetime` only after `catchUpLockedRow`. |
| `rearmTraps.ts`, and Apply on an outpost or the Inferno yard | `onPlannerYard` catches up under the lock first. |
| `raidFlow.ts`, `trojanFight.ts`, `waveFight.ts`, `raidLanding.ts`, `infernoRaidLanding.ts` | Caught up under the lock before the fight and before the landing; `repairsDoneBy` counts repairs. |
| Inferno attacks and landings, `transfer.ts`, `migrateBase.ts` (free random move) | `catchUpYard` first. |
| `plannerGate.ts`, `blueprintShares.ts` | Replay the Yard Planner's build. A first build paused by damage and repaired since is missed (the W4 fault, unproven, very rare). |
| `defenderForces.ts`, `healChampions` | Champions healed from `savetime` to the attack. |

### Not affected

| Where | Why |
| --- | --- |
| Wild camps: `wildMonsterExpiry.ts`, `wildMonsterCell.ts`, `regrowCamp.ts`, `campInPlay.ts`, `areaCells.ts` | Regrow is one absolute rule on `savetime`; camps have no jobs. |
| `damageProtection.ts`, `takeoverGrant` | Absolute ends. |
| Descent, Gauntlet, Moloch, Wasteland, event yards, tribe editors, `mr1TribeAttack.ts`, `scaledMR1Tribes.ts` | Yards from data files with no countdown running. |
| Battle code: `game-rules/combat/`, `battle.ts`, `abandonedAttack.ts`, `housingLoss.ts`, `bunkerGarrison.ts`, `defenderLoss.ts`, `attackLoot.ts`, defence replays, repeat plans | Fight the yard they are handed. The fault, if any, is in who hands it (W1, W10). |
| `economy/transitions.ts`, `referenceYard.ts`, `auditEconomySave.ts`, `resourceBudget.ts` | Only check what an old page's owner save claims (`ownerSave.ts`). |
| `relocateRules.ts`, `outpostValue.ts`, `outpostPoints.ts`, `outpostEarned.ts`, `goalRules.ts`, `doable.ts`, `eventPlayer.ts`, `clearPrize.ts` | Pure rules on the yard they are given. |
| `plannerWork.ts`, `frostConvert.ts`, `viewMask.ts`, `poolView.ts`, `buildingDataHandler.ts`, `firedTraps.ts` | Positions, types and shapes only. |
| Bots (`factory.ts`, `seededPlayers.ts`, `lookAlike.ts`, `progression.ts`, `yardGenerator.ts`) | Make yards already settled. |
| `suggestedMembers.ts`, `tutorialStuck.ts` | Use `savetime` as "last active" only. **Watch in step 4:** `savetime` must go on moving with each owner write. |

## 7. Old rows, and the way back

`legacy.ts`. `fromLegacy(row, now)` is exact for any row, whenever written: running → `e = savetime + left`;
damaged → `left` as shown; repairing → a repair from `savetime`; long ended → its true end, finished on the
first read. It is idempotent, so converting on read and converting in a batch agree.

`toLegacy(yard, T)` writes today's columns with `savetime = T`. After the switch the old fields go on being
written beside the new ones at every write, so turning the switch off at any moment loses nothing.

**Where step 4 stores it: `save.yardclock`,** not on the buildings as §2 planned. `{ v, w, next, b }`: the version, the
number of the write that made it, the next second anything ends, and per building with something under way its
`job`, `queued`, `repair` and `hp`. Reasons for the change:

- While the old fields are still written, `buildingdata` goes to old pages, visitors and stored copies as it is. New
  fields in it would leak every end time and have to be taken out in each place; a column of its own is never sent.
- The two cannot drift, which was the argument against a second map: `Save`'s own hook works the clock out from the very
  row being written, in the same statement, and a trigger clears it on any write of `buildingdata`,
  `buildinghealthdata`, `savetime` or `type` that brings no new one.
- So **going back needs nothing done**, neither a raised version nor a conversion: a release or a switch that does not
  know the clock clears it on each row it writes, and that row is read from its old fields until it is written again.

Within one request that changes a yard, the rules of the yard still work on the old fields, brought up to that very
second by the catch-up, where "seconds left" is exact; what they leave is stored both ways. Moving those rules to the
new form is step 7, when the old one goes.

- A row carries a clock version. A row with another version (or none) is converted from its old fields.
- The slice triggers pick buildings by `cB`/`cU`/`cF`, and the sight notice trigger looks for `cU`/`cB`
  (migrations `20261225`, `20261226`). They must learn `job` before the old fields go (step 7).
- Unreadable or negative countdowns count as ended. Before the switch, step 2 counts these and the rows with
  two countdowns.

## 8. What would differ from today

| # | Difference | Why |
| --- | --- | --- |
| D1 | A building that is hit keeps the time it had left at the attack's **start**. Today the countdown runs on until the landing, and can finish there. | Owner's rule |
| D2 | A repair on an outpost nobody has open counts for the battle and is kept after it. | Fixes W1 |
| D3 | A repair runs on during the battle, and from the battle's end on a building that is hit. Today it stands still until the landing. | Same rule for all |
| D4 | The map, sight, range, housing, armies and visits count finished repairs, and take a stale full health reading (bug #79) for whole. | Fixes W4-W8 |
| D5 | Jobs finished by an attack's start or landing pay points and count for quests and achievements. | Fixes W2 |
| D6 | While an attack runs, other screens show the yard as of its start. | So nothing is shown finished and then frozen |
| D7 | The points, quests, achievements and notice of a finished job go to **whoever owns the yard at the second the job ends** (owner, 28 Dec 2026), whoever opens it later. Today they go to whoever opens it first, or to nobody. | Owner's rule |
| D8 | No 30-day cap. | Never reached (§5) |
| D9 | A second countdown on one building starts when the first ends, not at the next visit; a health reading that is not a number no longer pauses a job for ever. | Odd old rows only |

**How D7 is kept.** Before a yard changes hands or goes, it is settled to that second and its owner of then is paid, in the
same transaction and on the locked rows; a job still running pays the new owner when it ends. This needs no switch (the
settling as an attack starts is `YARD_CLOCK_ATTACKS`).

| The yard | Who is paid for what had ended |
| --- | --- |
| Attacked (`settleAndClaim.ts`) | Its owner, as the attack starts |
| Taken over (`takeoverCell.ts`) | The old owner, before the owner changes. A takeover that is refused pays nobody and changes nothing |
| Given to a friend who moves there (`migrateToFriend.ts`) | The one who invited them |
| Left behind by a move to a random spot (`randomMove.ts`) | Its owner, for all outposts at once |
| Replaced by the own main yard (`migrateBase.ts`) | Its owner, before the outpost goes |
| Leaving a world, an expired camp, a banned player's outposts released by a script, a deleted account | Nobody: there is no job, or no player left to pay |

Everything else is equal. `againstToday.test.ts` holds the core to `catchUpRepairs` + `catchUpBuildings`,
`catchUpYard` for all three kinds of yard, `advanceBuildingTimers`, `finishEndedTimers` and today's landing,
on thousands of generated yards with fixed seeds, and checks D1 and D3 by their exact size.

### Known limits

Small, and left as they are (third review, 28 Dec 2026). "On" means `YARD_CLOCK_ATTACKS`.

| When | What happens |
| --- | --- |
| An attack starts while the attacker acts in one of their own yards | Their own yards are written before the claim, outside the one lock order. The two can block each other; Postgres ends one, and the attack or the action is tried again. |
| A notice cannot be written | The attack start, takeover, move, raid step or invitation it belongs to fails, writes nothing and can be tried again. |
| A move of the main yard, or an attack's start on the attacker's own yards | Jobs finishing on the main yard there are paid but not told, as before. |
| The player's outposts change during a random move five times running | The move fails with a plain error and writes nothing. |
| On: harvesters and champions during a battle | Worked out from the health after it, not second by second. |
| On: the server's clock steps back | A yard written "in the future" cannot be attacked, or its attack is given up, until the time has caught up. |
| On: a raid lands after its fight lock ran out and the yard was written since | A job on a building it hit can get a little extra time. |
| A harvester finishes on an outpost that is settled while its owner's main yard is under attack | It pays its new rate for the whole unpaid time, as before. |
| On: an attack is slow to land | The owner is refused on that yard for as long as it is held (§4), and on their outposts too if it is the main yard. |
| Radio Tower, `ATTACKS` off: a job ends, then an attack starts or lands before the tower's next look | No Discord alert for that job, because no notice is written for it. On, the attack's start writes one and the tower tells it (`tellFinished`). |
| Radio Tower: a friend's help, gift or trade finishes a job before the tower's next look | Paid, but neither in the bell nor on Discord: these write no notice. |
| On, Radio Tower: a job of a building that was not hit ends during a battle | Told when the hold ends (`attackHeldUntil`), not at its own second. |
| `STORE` on, `AWAY` on, an outpost with no stored clock yet | Not finished at the main yard's load, only when it is next opened or written. Run the slow batch before `AWAY`. |

## 9. What each viewer is sent

| Viewer | Building timers on the wire |
| --- | --- |
| Owner, own yard | Everything: `job`, `repair`, and `next`. |
| Owner, map | Per own outpost `wi`/`wb`/`wf` as today, `wf` now right while a repair runs. |
| Visitor, friend, alliance mate | Per building: the art level, masked health, and `busy: "build" \| "upgrade" \| "fortify" \| "repair"` so the workers and scaffolding draw. **No end, no time left, no job length, no `prefab`** (a kit building's `prefab` is its level). Then at the end second one message per change: `{ id, art level, health, busy }`. |
| Attacker | The whole yard as of the attack's start, standing still. Page and server fight the same list. |
| Others on the map | As today: `pe` for protection, `rg` for camps. No job times. |

Today's visitor answer carries `cB`/`cU`/`cF` and `prefab` (`maskBuilding` removes only `cL`), so another player's build
times can be read from the network tab. With `YARD_CLOCK_VISITS` on they are gone (`viewMask.ts`), and so is everything else
that gives an end away: `savetime` is the moment of the visit, research, trainings and unlocks end "some time after
tomorrow", and a friend's help no longer answers how many seconds it saved, which is 5% of the time left.

The live socket (below) sends "busy" only whatever its own switches say, and takes no ticket while `PUSH` or `VISITS` is off
on its server, so servers switched differently during a restart give nothing away.

**A friend's Baiter test** is a visit too: what is under construction is sent as such with a day left, always the same, and
`savetime` is the moment of the test. The fight only asks whether a building is busy, so the page's comes out as the server's,
which goes by the whole yard.

**An old page** draws a building site for a first build, because its level is sent as 0, and an upgrading building as
standing still. It shows no wrong time, and a help says it helped without saying how much.

**The exact second without polling.** The owner's page has the end and changes the picture itself. A visitor's
page does not know the end, so the server tells it: a yard being watched has one timer in memory, set to
`next`, on the socket port the live map already uses. It sends the change, asks `yardAsOf` for the new `next`
and sets itself again. No watcher, no timer. A page that reconnects loads the yard again. A write to a
watched yard resets its timer. While an attack runs the timer waits for the landing.

Built as `chat/yardGateway.ts` (`YARD_CLOCK_PUSH`). The load of a visit hands over a ticket good once and for a minute, so
who may watch is decided where who may look is. The yard is read as a visitor joins (a crowd shares a read), and until a read
succeeds each newcomer is held to be possibly out of date. Then it is read at its `next` and after a
write, at most once a second; the server compares it with what the visitors have and sends only the buildings that differ.
Servers tell each other which yards were written, half a second's worth in one message, by their row number only. A page that
loses its connection waits 3 s or longer, twice as long each time and never the same as the others, and gives up after 6 tries.

## 10. Rollout

| Step | What | Undo |
| --- | --- | --- |
| 1 | This page, the core, the tests, the guard. | Nothing to undo |
| 2 | **Silent comparison on live.** At each `catchUpYard`, attack entry and landing, and on a sample of map, visit and army reads, the clock works out the same yard from the same row. Nothing is stored or shown. | Flag off |
| 3 | Readers move to the clock, fed by `fromLegacy`. Still today's stored fields. Fixes W1-W10, W12, W13. | Flag per group of readers |
| 4 | **Switch.** The clock is stored and is what readers and the catch-up go by; the old fields are written beside it. Rows convert when next written; a slow batch does the rest. | Flag off: the old fields are current |
| 5 | On screen: the picture changes at the second, for owners (already so) and visitors. | Flag |
| 6 | One grouped notice: opening the main yard finishes and pays what ended on the outposts, and "While you were away" tells of it all. | Flag |
| 7 | Old fields and `advanceBuildingTimers` removed, triggers changed. At least one release after step 4, once no old page is left. | A migration back through `toLegacy` |

**Step 2, the silent comparison.** `YARD_CLOCK_COMPARE=on` and a restart turn it on; anything else, or no value,
is off. The rules are in `clock/compare.ts` (pure), the counting in `clockWatch.ts`.

| Point | Where | Compared |
| --- | --- | --- |
| `catchUp` | the repairs and buildings steps of every `catchUpYard`, raids and Inferno attacks included | every call, with what finished and when |
| `attackStart` | `catchUpArmiesForAttack`, an outpost under attack (a main yard's is a `catchUp`) | every call |
| `landing` | `baseSave.ts` and `finaliseAttack.ts`, main yards and outposts | every call |
| `visit` | `buildSaveData` for a visitor | 1 in 5 |
| `map` | the worker of an own outpost, `ownOutpostsNow` | 1 in 50 |
| `army` | the buildings `catchUpArmy` counts with | 1 in 50 |
| `roundTrip` | the row to the clock and back, every field of every building | 1 in 5 catch-ups |

- A difference counts under a cause of §8 only when today's value is **exactly** what that cause predicts;
  otherwise it is unexplained.
- Once an hour, one line `yard-clock-compare`: per point how many yards were compared, equal and unexplained and how
  many buildings differed by each cause; the round trip; odd rows (two countdowns, unreadable countdowns or health,
  stale health, no `savetime`); time spent, skipped and failed. It is also logged as the server stops.
- With it, at most 20 lines `yard-clock-unexplained`: the point, the row and building id, the building type, the field,
  both values, `savetime` and the moment. No names, no rows, no addresses.
- Read them with `bun src/scripts/yard-clock-report.ts <log files>`, or pipe the lines in. The files are kept 7 days, so
  read them before the first day goes.
- **It cannot harm a request:** what it throws is caught and counted, it writes only its own counters, and after 5 ms in
  any one second (1 of them kept for attacks) the rest of that second is skipped and counted: about half a percent of one
  processor, at any number of players.
- **Not compared:** the Flinger's level (W5) and Housing room (W6), the same replay as `army`; the landing of a wild
  monster raid or an Inferno attack (their catch-ups are); D6 and D7, which are rules on when to read and whom to pay.

The switch (step 4) waits for a full week with no unexplained difference, the round trip included.

**Steps 3 and 4, turning them on.** One at a time, a restart each, `YARD_CLOCK_COMPARE=on` throughout; a day between them
is enough for the first three. Any of them can be turned off at any restart, in any order.

| Order | Switch | What changes | Look at |
| --- | --- | --- | --- |
| 1 | `YARD_CLOCK_MAP` | Builder badge, Flinger sight and range, Housing room, hatching (W4-W7) | `map` and `army` lines still explained; map load time |
| 2 | `YARD_CLOCK_VISITS` | Others' yards, alliance gate, friend tests, takeover price, levels (W8-W10, W12, W13) | `visit` lines; time to load another player's yard |
| 3 | `YARD_CLOCK_PLANNER` | Apply and the wall batch on the main yard catch it up first (W3); the lock and the attack check need no switch | Refusals `underAttack` and lock waits on the planner routes |
| 4 | `YARD_CLOCK_ATTACKS` | Outposts settled and paid at an attack's start; damage freezes the time left at the start (W1, W2) | `landing` and `catchUp` lines (an outpost's attack start is counted under `catchUp` from here on); deadlocks and slow attack starts; the points board for jumps. Leave a few days |
| 5 | `YARD_CLOCK_STORE` | The clock is stored, read and runs the catch-up | After an hour `yard-clock-fill.ts --check`: `different` must be 0. Then `yard-clock-fill.ts` once, and `--check` again. Database writes per second |
| 6 | `YARD_CLOCK_PUSH` | A visit sees a building finish at the second it does (needs `VISITS`) | Open connections on the chat port; `Live yard` warnings |
| 7 | `YARD_CLOCK_AWAY` | One notice for the main yard and up to 50 outposts at each load (needs `STORE`) | Time to load the own yard; `not finished on their main yard's load` warnings |

`YARD_CLOCK_VISITS` is what hides the build times (§9): turn it on only with a web page that knows `busy`, so after the
release that carries it, not before.

**For alerts sent elsewhere** (the Radio Tower has a look of its own today, `services/radio/look.ts`), `finishedUnseen(em, userid, now, since)` in `services/yard/dueYards.ts` lists
what ended in all of a player's yards and nobody has opened yet. It writes and pays nothing.

The comparison keeps comparing with **today's** way after a switch is on: it works that out on a copy.

**The slow batch** (`src/scripts/yard-clock-fill.ts`) takes 25 yards, writes each only if nobody has written it since it was
read or holds its lock, and rests nine times as long as that took, at least 0.2 s. Ctrl+C at any moment; started again it goes on with what is left. Nothing
waits for it: a row without a clock is read from its old fields.

## 11. Cost

Measured on the development PC, a yard of 100 buildings (about 4 KB), per call:

| Work | Time |
| --- | --- |
| `yardAsOf`, nothing ended | 9 µs |
| `yardAsOf`, 4 jobs ended | 16 µs |
| `fromLegacy` (steps 2 and 3 only) | 35 µs |
| `toLegacy` | 33 µs |
| Today: `finishEndedTimers` | 31 µs |
| Today: repairs and buildings steps, with the copy they need | 96 µs |

Step 2, per comparison, by buildings in the yard (measured beside a full test run, so on the high side):

| Work | 12 | 100 | 300 |
| --- | --- | --- | --- |
| Catch-up, odd rows included | 15 µs | 150 µs | 450 µs |
| Attack start, visit or army | 11 µs | 123 µs | 347 µs |
| Landing | 18 µs | 200 µs | 526 µs |
| Map worker | 7 µs | 72 µs | 203 µs |
| Round trip | 20 µs | 185 µs | 577 µs |
| Switched off | nothing measurable (under 1 ns) | | |

These are for code that has run thousands of times. On a real server just started, a load of a large main yard spent
about 1 ms comparing, 3.6 ms at the worst; the budget above holds it whatever it costs.

Steps 3 and 4, measured on 3,231 yards of a copy of the local test database (most of them small; first calls included):

| Work | Mean |
| --- | --- |
| Catch-up's repairs and buildings, today | 0.12 ms |
| The same on the clock (step 4) | 0.27 ms |
| Working out the clock to store, per yard write | 0.14 ms |
| Reading a yard, converted from the old fields (step 3) | 0.14 ms |
| Reading a yard with a stored clock (step 4) | 0.10 ms |

So a yard write costs about 0.3 ms more in step 4 and a reading a quarter less than in step 3. The stored clock took 90
bytes on an average main yard and 270 on an outpost with work going on. The slow batch did 3,231 yards in about two
minutes. Over the same yards at five moments each (16,155 readings) the clock's catch-up left the same yard, told the same jobs
and paid the same points as today's, without one difference.

Whole transactions, on a real database, yards of 100 buildings:

| Work | Time |
| --- | --- |
| An attack's start: settle, pay, mark an outpost with 5 finished jobs (`ATTACKS`) | 30 to 40 ms |
| Opening the main yard with 1,000 outposts, nothing due (`AWAY`) | 5 ms |
| The same with 50 due, 250 finished jobs | 120 ms, once |
| A move to a random spot leaving 1,000 outposts, 5,000 finished jobs | 0.7 s; 0.2 s with `ATTACKS` off |

With 1,600 outposts of 40 buildings each:

| Work | Time | The main yard is locked for |
| --- | --- | --- |
| Opening the main yard, nothing due (`AWAY`) | 7 to 10 ms | not at all |
| The same with 1 due, or 50 due, an hour's outpost income owed | 0.25 to 0.3 s, once | the same |
| 50 more due at the next loads | 0.1 to 0.2 s | 0.1 to 0.17 s |
| Another player taking one of the outposts | 0.27 s | 0.22 s |
| A move to a random spot, nothing due or all 1,600 due | 1.1 s | 1.0 s |

An owner's map with 400 outposts costs about 4 ms with stored ends and 18 ms while converting on read, less in
practice because the map reads the slice, not the whole yard. No sweep, no query is added; the only standing
work is one timer per yard being watched. The new fields are about as long as the old ones; writing both
between steps 4 and 7 adds roughly 40 to 60 bytes per running job.

## 12. Decided by the owner, 28 Dec 2026

1. **Another player's build times:** visitors are sent only "busy", no time left, and are told at the second it ends (§9, step 5).
2. **Points never paid (W2):** put right from step 3 on only. Nothing is paid back for the past.
3. **A finished job's points (D7):** they go to whoever owns the yard at the second the job ends, whoever opens it later. An
   outpost is settled and its old owner paid before it changes hands (§8). This replaces the first answer of the same day.
