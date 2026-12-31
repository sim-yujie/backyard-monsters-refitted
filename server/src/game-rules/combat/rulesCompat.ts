/**
 * Older combat rules versions (`MANIFEST.json` `version`) whose battles these
 * rules still play to the same result, so a defence replay stamped with one
 * stays watchable after an update (patch 7.8, 17 Nov 2026). The web viewer
 * (`defenceWatch.ts`) and the server's Defences list (`defences.ts`) both
 * read it.
 *
 * Empty since patch 7.9 (18 Nov 2026): a wall now blocks the pathing grid on
 * its stored X/Y rather than up to a cell off it (`yard.ts`, `buildEngineYard`),
 * which moves battles against walls off Flash's 10-unit lattice (many player
 * yards and most tribe yards have some), and a champion or ranged creep now
 * reaches a building `range` yard units from its nearest tile instead of
 * screen pixels from its top corner (`reachSquared`), which moves nearly every
 * battle with one. No replay stamped with an older version (7.7.2's
 * b4f0c156a8d2afee, 7.8's b03bd4b8bac1386d) plays the same any more.
 * Patch 7.10 (19 Nov 2026) keeps it empty: Gorgo, melee, now hits a building
 * only from one cell off its nearest tile (`MELEE_REACH_CHAMPIONS`), which
 * moves every battle he attacks in, so 7.9's fa6de785db1c4615 replays with
 * Gorgo no longer play the same.
 * Habits learned by the owner's pick B (19 Nov 2026, `habits.ts`) change only
 * how the server learns between attacks; the engine reads a log's `h` as
 * before, so 7.10/7.11's 3cb9cc66416d5eda still plays the same.
 * Beta 9's drop-zone test (`dropZone.ts`, the overlap rule moved out of the
 * web's tap-to-drop so the server can check a Repeat attack's plan) is read
 * by no battle, so 8.x's 0ba3fde8701104af still plays the same.
 *
 * Emptied again in beta 9 (Infernal Monster Lab, owner 21 Nov 2026): without
 * a Lab rank Balthazar strikes monsters 1x (an attacking one hunted at 3x) and
 * King Wormzer splashes nothing (x4 within 100 before), which moves every
 * battle either fights in; 8.x's 0ba3fde8701104af, 7.10/7.11's
 * 3cb9cc66416d5eda and the drop-zone version b1991244e863f4d8 replays with
 * them no longer play the same. The owner (desk, 23 Nov 2026) chose to drop
 * them: replays from before beta 9 stop playing.
 *
 * Patch 8.3 (23 Nov 2026) keeps it empty: every building, not only a wall,
 * now sits on the grid at its stored X/Y (bug #61), which moves a building
 * off Flash's 10-unit lattice by a cell, and with it its routes, tower range
 * and traps. No replay stamped with an earlier version plays the same.
 *
 * Patch 8.3 (23 Nov 2026) empties it again: every building, not only a wall,
 * now sits on the grid at its stored X/Y (bug #61), which moves a building
 * off Flash's 10-unit lattice by a cell, and with it its routes, tower range
 * and traps. No replay stamped with 3cb9cc66416d5eda or 8.1/8.2's
 * 0ba3fde8701104af plays the same any more.
 *
 * The ranged reach of the owner's pick C (24 Nov 2026) keeps it empty: a
 * ranged monster or Fomor now reaches a building from its range times 1/√2
 * (`RANGED_BUILDING_REACH_SCALE`), which moves every battle with one, so no
 * replay stamped with beta 9's 0f7f60198e612d6b plays the same any more.
 *
 * Beta 9's reach audit (owner's pick A, Desk 8, 25 Nov 2026; towers left
 * as they are, pick B, 25 Nov) keeps it empty: a splash measures buildings in
 * screen pixels to their drawn top corner, and an Eye-ra's blast hits the
 * defender it fights within 30 px, not 50 (`reach.ts`). That moves every
 * battle with a splash on buildings or an Eye-ra fighting, so no replay
 * stamped with fed8c884206301e4 plays the same any more.
 *
 * The Krallen fix (owner, 24 Nov 2026) keeps it empty: she now hits a
 * harvester she has drained until it falls, as Flash's `setWaypoints` kept
 * her on it (`engine.ts`, `swing`), so every battle in which she drains a
 * harvester before it falls plays differently, and 8.3/8.4's
 * c8cfcc231fcacd03 (on beta 9, 286adaed33a75b03) replays with a Krallen no
 * longer play the same.
 *
 * Patch 8.5 (main, merged back 25 Nov 2026) brings only the Krallen fix and
 * the ranged reach above, but beta 9's other changes move its battles, so
 * 8.5's 2b60802884bcf7e6 is not listed.
 *
 * Patch 8.7 keeps it empty, though it moves no stored battle: Krallen has
 * no Mode (owner, 25 Nov 2026, `hasMode`), so a new attack's log flings her
 * in none and with no learned brain, while the engine still fights a log that
 * has them as before. A replay stamped with beta 9's 54111bf01375377f would
 * still play the same, but this list also lets a page on those rules start an
 * attack (`rulesStamp.ts`), and such a page still flings Krallen in the Mode
 * its picker offers: it must reload instead.
 *
 * Patch 8.6 keeps it empty and moves battles with an attacking Krallen
 * (owner, 25 Nov 2026, `BattleOptions.flashKrallen`): she keeps her route
 * on her walking look unless the new one is shorter, as Flash's
 * `setWaypoints`, and turns only on a defender that reaches or hits her or
 * hits beside her, not on one that is merely in her reach. Every other
 * champion fights as before. The server replays an attack whose session was
 * minted under older rules with both off, so it lands as it was fought.
 * Under the same gate she also goes for a harvester that was empty when the
 * yard loaded until a hit finds it empty (`EngineBuilding.emptyUnhit`), as
 * Flash's `_looted` does; every other creep still reads it as looted.
 *
 * Patch 8.6 (main, merged back 25 Nov 2026) brings only the two Krallen
 * changes above, but beta 9's other changes move its battles, so 8.6's
 * cf287596a22ae2e0 is not listed.
 *
 * Patch 8.7's whole-health fix keeps it empty and moves battles (player
 * report, Reii, 25 Nov 2026; owner's pick A+, `BattleOptions.wholeHealth`):
 * the health of a monster, a champion (in its cage too) and a building stays
 * whole, as Flash's `SecNum` keeps it, so a Quake Tower's quake bigger than a
 * monster's health kills it instead of leaving it under 1, and a building
 * left on 0.4 falls while one on 0.5 stands on 1. No replay stamped with
 * beta 9's 22d6196bc811ac42 plays the same any more. The server replays an
 * attack whose session was minted under older rules with it off.
 *
 * Patch 8.7 (main, merged back 26 Nov 2026) brings only whole health, the
 * HCC's upgrading-hatchery fix and ranged shots drawn to a building's middle,
 * but beta 9's other changes move its battles, so 8.7's 92ea2dbbfe06531c is
 * not listed.
 *
 * Beta 10's monster rebalance keeps it empty (owner, desk b10-numbers,
 * 27 Nov 2026): Crabatron, Wormzer, Project X and Fang health, Wormzer's
 * housing, Zafreeti's speed, Ichi's Thorns (7/10/13%) and the main yard's
 * slower Spurtz Cannon reload (2x between bursts, desk spurtz6 pick B, 28 Nov
 * 2026, which replaced beta 10's first pick, at most 2 hatched Spurtz a
 * cannon, before it went live) move battles, so no replay stamped with
 * beta 9's 15bf255b01aafabc plays the same any more; the Defences list says
 * "Recorded before beta 10" instead (`defenceWatch.ts`). Beta 10's wave
 * events (Wild Monster Invasion) add `level`, `rank` and `rage` to a raid
 * wave (`RaidEvent`); a wave without them spawns as before.
 * Beta 10's twig and pebble blast (owner, option C, 28 Nov 2026) keeps it
 * empty: the blast is now a ground circle of the old area (`bombBlast`), so a
 * battle with a twig or pebble bomb hits other buildings than before.
 *
 * Patch 9.1 (main, merged back 28 Nov 2026) brings the same twig and pebble
 * blast (and the wild tribe Goo bonus step, outside the rules), but beta 10's
 * other changes move its battles, so 9.1's 90eed38ba0369a60 is not listed.
 *
 * Its champion abilities (Monster Madness, `championAbilities.ts`,
 * 27 Nov 2026) keep it empty too, though they move no stored battle: every live
 * Gorgo, Drull and Fomor holds power level 1, which unlocks none of them, and
 * the rage Fomor's power levels 2 and 3 gave, which they replace, was never
 * held. But a page on the older rules would fling a champion with abilities
 * without them while the server's replay used them, so such a page must
 * reload, as in patch 8.7 above.
 *
 * The owner's balance picks (desk mm-balance, 28 Nov 2026: Bloodthirst 3-5%,
 * Obsidian Hide in place of Pounce, Healing Mist a tenth on a champion) keep
 * it empty for the same reason: they change only abilities no live champion
 * holds yet.
 *
 * Patch 9.3's Korath habits (owner, 29 Nov 2026) keep it empty, though they
 * move no stored battle: his quake habit, which could never wake, gives way
 * to guard, near and careful, and a log stamped `hv` 1 still reads his old
 * row (`habits.ts`, `OLDER_ROWS`), so a replay stamped with 9.2's
 * 90eed38ba0369a60 would still play the same. But this list also lets a page
 * on those rules start an attack, and such a page reads his frozen habits by
 * the old row, so it would fight without a new habit the server's replay
 * fights with: it must reload instead.
 *
 * Patch 9.4's whole zombie health (owner's option 1, 30 Nov 2026,
 * `BattleOptions.wholeZombieHealth`) keeps it empty and moves battles: a
 * Rezghul's zombie now rises on a whole full health, as a split copy does,
 * so one a level 2 Rezghul raises (2800 x 1.1 = 3080.0000000000005 before)
 * no longer stands a sliver short of full, and Vorgs, Zafreeti and Fomor stop
 * healing it for nothing. No replay stamped with 9.3's 01545754b36f7e91 plays
 * the same any more. The server replays an attack whose session was minted
 * under older rules with it off.
 *
 * Patch 9.6's powerless Korath (owner, 1 Dec 2026,
 * `BattleOptions.powerlessKorath`) keeps it empty and moves battles: Korath
 * fights with no Burn, Breath of Fire or Fists of Doom whatever his power
 * level, so a Baiter test or a Monster Madness prize with a powered Korath no
 * longer plays as on 9.4's d84f0083e522b278, and a page on those rules
 * would still fling his powers: it must reload instead. The server replays an
 * attack whose session was minted under older rules with them on.
 *
 * On beta 10 (main's 9.6 merged back, 2 Dec 2026) the same option is off by
 * default: Korath's powers unlock with event gems, so every page and the
 * server fight a new attack with the powers his power level gives, and only
 * the server's replay of an attack started on 9.6's 8021e5803bbdf2e4 turns it
 * on. The merge-back moves no beta 10 battle, but 9.6's version moves battles
 * against beta 10's (a powered Korath), so it is not listed either.
 *
 * Add the version a change replaces only when that change moves no battle.
 * A change that moves any battle result must empty this list.
 *
 * Beta 10's frost tribe (Krampus, a wild champion, and its frost aura,
 * `wildChampions.ts`) changes no battle without Krampus in it: a chill of 1
 * and an unchilled tower leave every number as it was, and no log could
 * bring a Krampus on before.
 *
 * Beta 10's frost monsters (`frost.ts`: the frost Eye-ra's area, the frost
 * Teratorn's frostballs, the frost Fang's frostbite) fight only when a fight
 * says its side is frost (`BattleOptions.frostAttackers`/`frostDefenders`, a
 * raid wave's `frost`), which no log or attack before could; every other
 * monster fights as before (the golden replays are unchanged). Neither
 * adds a version here: the rebalance above already empties the list.
 *
 * Krampus's fixes for the frost raids (B10-10, B10-11, B10-26: his frost
 * thaws however he leaves, he punches a building from beside it, and a
 * stronger shorter chill no longer cuts a longer one short) move only
 * battles with Krampus or frost monsters in them, which no live battle has
 * had; the frost-raid golden is re-recorded.
 *
 * Beta 10's Gold Spurtz Cannon (151, the event clear prize, owner 30 Nov
 * 2026: `SPURTZ_CANNON_TYPES`, its rows in `combatStatsData.ts`) fights only
 * in a yard that holds one, which no yard could before; every other battle
 * plays as before. It adds no version either: a page on older rules would
 * draw a Gold cannon as a building that never fires, so such a page must
 * reload, and the list is empty already.
 *
 * The Spurtz Cannons' one level (owner, 30 Nov 2026: one fixed strength per
 * tier, plain at its level 1, Gold and Black at their level 5) moves every
 * battle a Spurtz Cannon fights in; the golden replays are re-recorded. The
 * list stays empty.
 *
 * A caged champion's power level is no longer capped at 3 (owner, 30 Nov
 * 2026: "Defending champions can use every unlocked ability that they
 * currently own, same as attacking", `defence.ts` `atHome`): a Gorgo, Drull
 * or Fomor with all three crystal unlocks (power 4) now defends with all
 * three. It moves only battles with such a champion in the cage, which only
 * beta 10's crystals can give. The list stays empty.
 *
 * The champion pentagon (owner, 1 Dec 2026): Ground Slam stuns 1 s at every
 * level and never stuns Krampus, Krampus has 2.75 times the health and damage,
 * Drull with Obsidian Hide shrugs off burn, chill and frostbite, and Korath
 * with his Burn power shrugs off chill and frostbite (`champions.ts`
 * `immuneTo`). Every frost raid (Krampus leads it) and every battle with
 * Gorgo's third ability, Drull's third or a Korath with Burn near frost
 * moves, so the golden replays are re-recorded. The list stays empty.
 *
 * The flyer reach (owner, 1 Dec 2026): Korath's Breath of Fire and Krampus's
 * Ice Shards reach a flyer from 165/175/185 at levels 4/5/6, attacking and
 * defending alike, and a defending Korath's double reach at a flyer is gone
 * (`champions.ts` `FLYER_SHOT_REACH`). Every battle with such a champion near
 * a flyer moves, every frost raid with flyers among them. The list stays
 * empty.
 *
 * The engine's end counts (2 Dec 2026, `sessionEnd.ts`): the engine keeps
 * running counts of building health, standing buildings and attackers, and
 * the attack screen and a Repeat end by one rule read off them. No battle
 * ends elsewhere, but they went in with the flyer reach above, so the list
 * stays empty.
 *
 * Krampus's Ice Shards' pace (owner, 2 Dec 2026, `champions.ts`
 * `KRAMPUS_SHARD_HIT_TICKS`): a shard every 114 ticks on its own timer, at
 * twice the damage, landing 40 ticks after the shot. Every battle where
 * Krampus (level 4 and up) shoots a flyer moves, every frost raid with
 * flyers among them. The list stays empty.
 *
 * Patch 10.1 (owner, 4 Dec 2026): a normal attack's fling room grows with the
 * attacker's Flinger level (`flingRoomAt`). No battle reads it: the room only
 * caps what a page lets into one fling, and the server refuses a fuller one
 * before any battle is fought. So beta 10's 340b93ee964833b5 still plays the
 * same, and its defence replays stay watchable. A page on beta 10 rules does
 * not know its room and fills 2,250, so it must still reload before it starts
 * an attack: the server refuses its start (`rulesStamp.ts`,
 * `RELOAD_PAGE_RULES_VERSIONS`) though its battles play.
 *
 * Korath's Breath of Fire pace (owner, 5 Dec 2026, `champions.ts`
 * `KORATH_BREATH_HIT_TICKS`): a breath every 130 ticks on its own timer,
 * dealing his fireballs' damage over that time, landing 22 ticks after he
 * breathes. Every battle where Korath (level 4 and up, with Breath of Fire)
 * breathes at a flyer moves, so neither beta 10's 340b93ee964833b5 nor patch
 * 10.1's b084806ece6e0414 plays the same any more. The list is empty again:
 * defence replays stamped with either stop playing, and a page on either
 * reloads before it starts an attack. Both join the server's whole-health,
 * whole-zombie-health and Krallen lists (`battle.ts`), so an attack started
 * on them and landed after this goes live keeps those rules.
 *
 * Patch 10.2's wall rule (owner, desk gorgo-wall, 6 Dec 2026, fix B,
 * `BattleOptions.wallStopsChase`): an attacker on foot no longer walks into a
 * standing wall at a defender out of its reach; it keeps to its building
 * route. Every battle where an attacker turned on a defender past a wall
 * moves. It went live on main first, as patch 10.2's 15009a6a1f6fa5ab,
 * without Korath's pace, so 10.2's battles where Korath breathes at a flyer
 * do not play the same here either: the list stays empty. 15009a6a1f6fa5ab
 * joins the server's whole-health, whole-zombie-health and Krallen lists and
 * its wall-rule list (`battle.ts`), so an attack started on 10.2 and landed
 * after this goes live keeps those rules; one minted under 340b93ee964833b5,
 * b084806ece6e0414 or this branch's 6239b6e68dbf2598 (Korath's pace before
 * the wall rule came back from main) replays with the wall rule off.
 *
 * The footprint cells (owner, 9 Dec 2026, `BattleOptions.footprintCells`): a
 * building holds the pathing cells whose corner lies in its footprint, and a
 * creep on foot never cuts a standing wall's corner (no diagonal step through
 * one, no early turn through one, no straight walk through one beside its
 * target). Before, a wall anchored off the 10-unit lattice (X ending in 5)
 * left a half-covered cell open, and Gorgo walked along and stopped inside
 * such walls on his way to buildings (yardtester's yard, 6 Dec 2026). Every
 * battle with a creep on foot near a wall moves, so this branch's
 * 856092291f2922f3 does not play the same any more and the list stays empty.
 * 856092291f2922f3 joins the server's whole-health, whole-zombie-health,
 * Krallen and wall-rule lists (`battle.ts`), and the server replays an attack
 * whose session was minted under any older rules with the footprint cells
 * off.
 *
 * The flood's speed-up (9 Dec 2026, `grid.ts`: one-number heap keys, the
 * corner-cut table read in the flood's own loop, walls-near counts kept as
 * walls register) moves no route, so the footprint cells' dfe1f6888b18c567
 * plays the same. It is not listed: it never went live, and the list keeps
 * only released versions.
 *
 * The Frozen Wasteland's frost bunkers (owner, 12 Dec 2026, desk bunker-frost
 * B, `BattleOptions.frostBunkers`): a Wasteland yard's bunker monsters fight
 * as the frost tribe's (a Fang's frostbite; the rest a look). The flag rides
 * in the defence the attack start froze (`DefenderForces.frostBunkers`), so
 * an attack started before it holds none and replays as it was fought, and
 * every other battle plays as before. The Frostmaw merge's 6c06b68b18898d29
 * never went live, so it is not listed; a page on it would drop the flag, so
 * it must reload before it starts an attack anyway.
 *
 * Fomor's "Aerial Defense first" made real (patch 11.4, owner's pick A, 12
 * Dec 2026, `BattleOptions.fomorAerialFirst`): while an attacking Fomor has
 * the habit and an Aerial Defense stands that counts for him, he goes for one
 * first and backs only a wounded monster that is on one. Every battle with
 * such a Fomor moves, so 11.3's 3786c1502abf5f77 does not play the same and
 * the list stays empty. 3786c1502abf5f77 joins the server's whole-health,
 * whole-zombie-health, Krallen, wall-rule and footprint-cells lists
 * (`battle.ts`), and the server replays an attack whose session was minted
 * under any older rules with the habit as the nudge it was.
 *
 * Inferno monsters at their Inferno Academy level on the main yard and
 * outposts (owner, desk hatch-polish1, 14 Dec 2026): a main-yard or outpost
 * defence now fights its Inferno monsters at the owner's Inferno Academy level
 * (`defenderLevels`), and juicing one there gives Magma back at that level. No
 * file of these rules changed for it: the levels are inputs the attack start
 * freezes, so a stored replay would still play as it was fought. The owner
 * chose (14 Dec 2026, "Hide safe replay") to raise the version anyway, and
 * this note is what raises it: beta 12's 0f5a118e38298d87 is not listed, so
 * defence replays stamped with it stay in the Defences list without Watch
 * (`defenceWatch.ts`) and a page on it reloads before it starts an attack. 0f5a118e38298d87
 * joins the server's whole-health, whole-zombie-health, Krallen, wall-rule,
 * footprint-cells and Fomor "Aerial Defense first" lists (`battle.ts`), so an
 * attack started on it and landed after keeps every rule it was fought with.
 *
 * Krampus's crystals (owner, 20 Dec 2026, patch 12.4,
 * `BattleOptions.krampusCrystals`): a player's own Krampus (G7) now fights
 * with the abilities his Monster Madness crystals unlocked, his power level,
 * instead of by his level; the raid's Krampus (G6) is unchanged. Every live
 * owned Krampus holds power level 0, so each battle he fights in moves (no
 * Frostbite, no freeze). Every other battle plays as before, so 12.3's
 * 9f05c4c5b956e6fd is listed and its defence replays stay watchable, all
 * but those with an owned Krampus in them, which the web viewer refuses
 * ({@link KRAMPUS_BY_LEVEL_RULES}, `defenceWatch.ts`). A page on it must
 * reload before it starts an attack (`rulesStamp.ts`,
 * `RELOAD_PAGE_RULES_VERSIONS`), and an attack it started before the release
 * replays with him by his level (`battle.ts`, `KRAMPUS_CRYSTALS_RULES`).
 *
 * The raid timer (owner's pick A, desk raidtimer1, 20 Dec 2026, also patch
 * 12.4; engine fidelity note 17, `RAID_QUIET_SECONDS`,
 * `RAID_AFTER_LAST_WAVE_SECONDS`) moves no stored battle either: it ends only
 * a raid on the player's own yard (`BattleOptions.raid`), which no player
 * attack is and which is never recorded as a defence replay
 * (`docs/design/defence-replays.md`). Every attack, and so every defence
 * replay, plays exactly as before. A raid is fought once on the server and
 * played back on the page only up to the tick the server stopped at
 * (`AttackSession.playScript`); the timer only cuts a raid short and never
 * changes a tick before its end, so a page still on 12.3's rules plays a new
 * raid the same as the server fought it. The two never-live versions between
 * (8d67dcd4da17c6e6, Krampus's crystals alone; 3700061713e4ef94, the raid
 * timer alone) stamped no live battle and are not listed.
 *
 * A Housing Bunker's hurt defender keeps its health at home (bug #103, 22 Dec
 * 2026, `BattleOptions.housedWounds`): it used to come out again whole. That
 * moves only a battle in a yard with a Housing Bunker (type 128), which stands
 * on Inferno, Descent, Moloch and Pit yards alone. A defence replay is kept
 * only of an attack on a Map Room 2 main yard
 * (`docs/design/defence-replays.md`), which has none, so every stored replay
 * plays as before: 12.4's 360e219400be7aa3 is listed, and 12.3's
 * 9f05c4c5b956e6fd stays. A page on either must reload before it starts an
 * attack (`rulesStamp.ts`, `RELOAD_PAGE_RULES_VERSIONS`), and an attack it
 * started before the release replays with the monster healed at home
 * (`battle.ts`, `HOUSED_WOUNDS_RULES`).
 *
 * An outpost gives only what its owner's bank holds (owner, 22 Dec 2026,
 * `BattleOptions.outpostBank`), released together with bug #103's fix: the
 * version that had the fix alone (85f5ee31f3b8a7a3) was never live and is not
 * listed. It moves only the loot of an attack on a player's outpost, and no
 * defence replay is kept of one, so the two versions below stay. An attack a
 * page on either started before the release replays with the outpost's loot as
 * it was fought (`battle.ts`, `OUTPOST_BANK_RULES`).
 *
 * The Goo Jam (owner, 22 Dec 2026, beta 13): a fourth Catapult shot, paid in
 * goo (`stats.ts`, `gj0` to `gj3`), that stops towers and bunkers for some
 * seconds. No older log can hold one, and a battle without one plays tick for
 * tick as before, so beta 12.5's and 12.6's 9a8915907a969c6d is listed and the
 * two before it stay. A page on it need not reload to attack: it only lacks
 * the goo row. It cannot Watch a battle fought on these rules, whose stamp is
 * not on its own list, so it never draws a jam it does not know.
 *
 * Brukkarg War's powers (owner, 23 Dec 2026, also beta 13; `brukkarg.ts`): the
 * Root Tower, Twin Teslas and Burning Lasers of his event yards, and the
 * catapult of the event's waves. The tower is a type no other yard holds, the
 * two powers and the poison mist come only with {@link BattleOptions.brukkarg}, and the catapult
 * only with a raid wave's `shot`, so every other battle plays tick for tick as
 * before (`brukkarg.test.ts`, and the replay fixtures' digests). The event had
 * never run when this was made. The versions above stay, and the Goo Jam's
 * own, 6911a2cd02932ea0, is listed with them.
 *
 * Giants (owner, 24 Dec 2026, beta 13's Christmas present): a raid wave may
 * bring one huge monster that bursts into ordinary ones (`RaidEvent.giant`).
 * Only the server writes one, for a raid on the player's own yard, which no
 * defence replay is kept of; a battle without one plays and draws exactly as
 * before (`raidGiant.test.ts`), so the versions before it stay, and
 * Brukkarg War's own, 67961ef58a34fea3, is listed with them.
 *
 * Brukkarg War's bonus yards (owner, 24 Dec 2026, beta 13): 916-918 fight with
 * the fifth yard's powers. Yards nobody had attacked before, so every other
 * battle plays as it did, and the Giants' version, 74a85d5971b25e41, is
 * listed too.
 *
 * Fomor stays with his group in Defensive (owner, 25 Dec 2026, patch 13.3,
 * `BattleOptions.fomorStays`): with nobody hurt he follows the biggest group
 * instead of picking his own building. That moves a battle an attacking Fomor
 * was flung into in Defensive and no other, so beta 13's (13 to 13.2)
 * 263b5454c9a18c59 is listed and the versions before it stay; the web viewer
 * refuses only their replays with such a Fomor in them
 * ({@link fomorPickedAlone}, `defenceWatch.ts`). Every page on an older
 * version must reload before it starts an attack (`rulesStamp.ts`,
 * `RELOAD_PAGE_RULES_VERSIONS`), and an attack one started before the release
 * replays with him picking his own building (`battle.ts`, `fomorStays`).
 *
 * One room for every Compound of a level (owner, 31 Dec 2026, beta 14,
 * `INFERNO_CAPACITY`): no battle reads it, so patch 13.3's (13.3 to 13.12)
 * a5846452f7f1bcf1 is listed and the versions before it stay. Its Fomor
 * already stays with his group ({@link fomorPickedAlone}).
 */
export const COMPATIBLE_RULES_VERSIONS: readonly string[] = [
  "9f05c4c5b956e6fd",
  "360e219400be7aa3",
  "9a8915907a969c6d",
  "6911a2cd02932ea0",
  "67961ef58a34fea3",
  "74a85d5971b25e41",
  "263b5454c9a18c59",
  "a5846452f7f1bcf1",
];

/**
 * The compatible versions ({@link COMPATIBLE_RULES_VERSIONS}) whose battles
 * fought a player's own Krampus (G7) by his level, before his crystals
 * (patch 12.4): a battle stamped with one plays the same here only if no
 * owned Krampus fought in it.
 */
export const KRAMPUS_BY_LEVEL_RULES: readonly string[] = ["9f05c4c5b956e6fd"];

/** The compatible versions whose Defensive Fomor already stays with his group (patch 13.3 on). */
export const FOMOR_STAYS_RULES: readonly string[] = ["a5846452f7f1bcf1"];

/**
 * Whether battles stamped `stamp` fought a Defensive Fomor who picked his own
 * building while nobody was hurt (before patch 13.3): every compatible version
 * but {@link FOMOR_STAYS_RULES}. A later version that already has him stay with
 * his group joins that list when it joins {@link COMPATIBLE_RULES_VERSIONS}.
 */
export const fomorPickedAlone = (stamp: string): boolean =>
  COMPATIBLE_RULES_VERSIONS.includes(stamp) && !FOMOR_STAYS_RULES.includes(stamp);

/**
 * Whether a battle stamped with the rules version `stamp` plays to its stored
 * result on the rules version `ours`: the same version, or one listed in
 * {@link COMPATIBLE_RULES_VERSIONS}.
 */
export const rulesPlay = (stamp: string, ours: string): boolean =>
  stamp === ours || COMPATIBLE_RULES_VERSIONS.includes(stamp);
