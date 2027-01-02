# Monster Dominion

A two-week free-for-all on separate, wrapping Map Room 2 worlds. Players get an equal starting yard and a fresh alias. Aliases are all anyone ever sees: the results never show usernames.

## Beta 13 key item

**Shared season.** Open **Notice Board → Events → Monster Dominion → Register**, then **Prepare yard**. The game switches to the event yard with the usual camera, buildings, player portrait, name and HUD. Use the **Dominion** yard switcher under your portrait to select **Return to Main Yard**, your event yard or an event outpost. The map, friends, Hatchery, bunker stocking and unrelated controls stay visible and disabled during preparation. There is no resource generation until the event starts.

Every new player starts from the same maxed layout. **Layout** opens the native Yard Planner. **Save** and **Load** use ten named slots on the current browser, scoped to the account and event yard. **Apply** writes the active arrangement to the server. Select a tower to see its level, health, fortification and combat stats in the regular building window. Select the Champion Cage or Chamber to choose a champion freely during preparation. The regular job and Upgrade tabs share a window. Once play starts, use the Hatchery or Hatchery Control Center to queue monsters, or select Hatch in Housing. The native Hatch, Housing, Juicer and Bunker windows show the yard you are in and act on its own army, queues and room (see **Armies**). Surface monsters use event Goo and hatch at 10× speed. Inferno monsters can’t be hatched. Click an active hatch to cancel it or a waiting stack to remove monsters. **Clear** empties only the waiting stacks. Refunds are limited by event storage. **Presets** saves batches for this season, one list for home and one shared by all outposts. Shiny speed-ups stay disabled. The Locker, Academy and Lab show the fully unlocked surface roster. A working Juicer turns that yard's housed monsters into Goo at Map Room 2's rates, and recovers Goo from Bunker removals. The choice and applied positions carry into the draw with one switch still available on Day 1.

**Bot practice.** **Play vs bots** opens the same yard with a separate private save. **Start** beside the yard switcher begins the 14-day clock and changes to the **Practice Time** hourglass. Returning players resume their current world. **Practice Time → Reset practice** asks for confirmation before restarting in preparation. Regular games and shared events have no access to these time controls.

### Playtest route

1. Open **Layout**, arrange buildings and apply. Switch champions twice before the start. Verify the map, friends and hatchery are disabled. Return to the regular yard, then reopen the event and check the arrangement.
2. In private practice, press **Start Practice**. Choose **Practice Time → Hatch 7 D.A.V.E.**, then **Full batch**. Open **Map → Training camp → Attack**. Select a monster, your champion and Krallen and tap a clear landing zone. Confirm both champions deploy together. Try an ordinary camp directly from its map tile and through **Look inside → Attack**. Capture the camp and purchase a Regular Kit. Reopen the outpost from the map.
3. Hatch again. Choose **Practice Time → Start Day 2**, then **Map → Rival in range**. Test Catapult and Retreat. The army and attack budget belong to this event only. Then select a second camp of a tribe and level you have beaten by hand and press **Repeat attack**. With an outpost, select one of your yards on the map and try **Move monsters from here** and **Bring monsters here**.
4. Advance an hour. Open **More → Defences** and check **Watch defence** for an available replay. Select a building to start repairs if needed. Return to the main yard and verify that your permanent account still loads.
5. Open **Map → Standings** and advance through Day 14 to test the final 72 hourly standings samples. In a shared world, **View standings** after the close shows aliases only, with your own row marked **You**.

## Configuration

Apply server migrations through `20270220_CreateDominionBotPlans`. The season is run from the admin dashboard, **Events → Monster Dominion**, without a restart. It is off until an admin switches it on.

- **Event** On/Off. Off hides the event and stops its clock. Nothing is deleted, and players inside are sent back to their main yard.
- **Start** in UTC. A new date before the start keeps every registration and yard plan. A season that has begun keeps its date. A finished season is replaced by saving the next date.
- **Registration** Automatic (opens seven days before the start), Open or Closed. It closes for good at the start. Unregistered players then see **Registration closed**.
- Every change is recorded under **Changes** (`bym.dominion_log`). A world that fails to update is named there and in the server log, and the other worlds keep running.
- `DOMINION_START_UTC` pins the season on a local test server only and locks the dashboard controls. Other servers ignore it. `DOMINION_ENABLED` is no longer used.
- `DOMINION_PRACTICE_BOTS=on` with `ENV=local` adds **Play vs bots**. Each practice account owns its own private save. Resetting it has no effect on the registered season.
- Bots fill the empty seats of every shared world at the draw. No player response, text or notification marks a seat as a bot, during play or after it, and no text claims that every rival is a person. Bots never receive the title. If a bot finishes first, nobody gets it and the results say nothing about it. Only the admin dashboard shows how many seats bots fill.
- The card's **Rules** and **View** actions stay in game. The Events window provides the same actions when the Notice Board is disabled.

A season has seven registration days, fourteen game days and seven results days. The draw balances rooms of up to 16 on a 32 × 32 wrapping hex grid. It separates accounts sharing a verified Discord identity or a confirmed season-specific `group_key`, including overlapping groups. Unlinked identities cannot be identified reliably. No network or browser fingerprint is used.

## Identity and timing

| Server time | What the caller sees |
| --- | --- |
| Registration | Their own registration status and that they play under an alias. World assignment and roster stay hidden. |
| First 24 hours | World number, aliases and a marker for the caller. Tribe attacks only under the gameplay rules. |
| Day 2 through Day 11 | Same aliases. PvP becomes available under the gameplay rules. |
| Last 72 hours | Same aliases through the final second. One Empire Points observation at each hour's close. |
| From the end timestamp | The same aliases with the final standings. No usernames, profile or messaging links. |

`POST /api/:apiVersion/bm/events/dominion/register` accepts only the numeric `startsAt` from the Events response. The signed-in account determines the entrant. Retries are idempotent. `GET /api/:apiVersion/bm/events` includes an optional `dominion` view. Its per-player fields are exactly `alias` and `you` in every phase. The database query never selects usernames. Both routes use private, non-cacheable responses. Deleting an account cascades to its entries. A banned or deleted player keeps their alias in the roster and standings, so a gap never shows which seats were people.

During play the map, replays, activity and leaderboard use aliases. There are no profile, chat, mail or alliance actions in the event. A rival scout hides traps, garrisons and exact building levels. Battle participants receive the combat data required for a deterministic replay after an attack commits. A player may still recognise a shared layout or a voluntarily disclosed alias.

Bot seats and player seats must send the same fields. Both kinds of attack settle through `settleBattle`, and both kinds of takeover through `capture`, so put any new message or field there and not in `bots.ts`. `services/dominion/hiddenBots.test.ts` plays each scene twice, once with a bot in the seat, and compares the responses.

## Gameplay and persistence

Under `/api/:apiVersion/bm/events/dominion`, the server derives identity from the authenticated account on every request.

- `prepare` validates each move and saves positions and champion choice on the registration row. The draw closes further edits. The starting choice leaves one Day 1 champion switch.
- `play` resolves membership from the draw, locks the assigned world and advances its clock. Seat and target revisions reject conflicting orders before spending anything. Independent orders can proceed. One world stores each participant's economy, latest defence, Repeat plans and personal log.
- `practice` locks one account's `bym.dominion_practice` row. It accepts time advances and a confirmed reset. The world catches up on re-entry.
- The server clock advances started shared worlds while players are offline. The first results read and the background clock share one settlement transaction. It freezes the average of the final 72 hourly Empire Points observations. Ties share rank. Human players at rank one unlock the **Dominion Champion** profile title once. It stays unequipped until chosen. Practice has no awards.

### World terrain

Beta 13 uses one fixed seed across practice and shared rooms. The 32 × 32 grid uses Map Room 2's height noise, smoothing, elevation bands, land features and river drainage. Heights blend across both wrapping edges. All 16 home positions and their training camps sit on natural land. A fresh room contains 805 land tiles and 219 water tiles.

Water has no camp and cannot be scouted, attacked or captured. Land features affect camp and outpost combat, and outposts earn income according to elevation and land features. Rivers are visual only. Existing outposts retain their previous terrain and yields. Where water replaces a damaged camp, the camp remains until its normal regrowth or capture. A battle already underway keeps the terrain and defence from its opening snapshot.

### Armies

Monsters work as in Map Room 2, through its own planners (`services/dominion/armies.ts` for a seat's yards, `yardArmy.ts` for one yard).

- Monsters live in the yard that hatched them. Every yard has its own Housing, Hatcheries and queues, at 10× speed. Goo is one shared balance. A Control Center holds 7, 10 or 10 stacks of 20, 20 or 30 by level. The home one, at level 3, also runs any outpost that has its own. The weekend Hatch Rush never applies.
- The Hatch tab (`ui/dominion/Hatchery.ts`) shows the open yard. A level 3 home Control Center steps through the outposts that have a working one; an outpost's own is locked to that outpost. An outpost without a Control Center shows its Hatcheries' own queues. Hatch in Housing or a Bunker answers “Build a Hatchery first.” when the yard has none.
- Housed Inferno monsters are left out of the Juicer list, because the event has no Magma to pay.
- A finished monster waits in its Hatchery while Housing is full, and nothing is lost.
- An attack uses only monsters in yards whose own Flinger reaches the target: home first, then outposts without damage protection, then protected ones. An outpost loses its protection only if it gave a monster. `shields: "keep"` leaves protected outposts out. The best Flinger in reach sets how much one fling carries. Champions and the Catapult always come from home.
- When Housing falls in an attack, that yard loses the share of its army that lived there. Damaged Housing only holds fewer. Taking an outpost removes its monsters and queue; a garrison stays in its Bunker and serves the new owner.
- Bunkers fill from their own yard. A Starter Kit is refused while the outpost has a queue or a garrison, or more monsters than the new Housing holds.
- Monsters move between own yards at once and for free (`move-monsters`), if one of the two is an outpost, there is room and neither is under attack. One bad pair refuses the whole order. On the map it is Map Room 2’s move mode, opened from an own yard’s window or by `Dominion.moveMonsters(cell, "out" | "in")`. Bots use `moveMonsters` before an attack that home cannot reach; they hatch at home only.
- **Move & attack.** Pressing **Attack** on a camp with a saved plan, while the yards in reach lack its monsters, lists the moves that would bring them (`smart-move`, `services/dominion/armyMoves.ts`). `begin-attack` with the `moves` key makes them and opens the attack, or does neither. Protected outposts take part only after a yes. The account’s **Smart moving** setting turns it off.
- `view.army` is the home yard with the seat's champions and presets. `view.armies` has every own yard, and a map cell's `reachedBy` names the own yards that reach it. A stored battle never carries `reachedBy`, because the other side also sees it.

Worlds stored with one shared army per seat are converted once, before their clock moves (`adoptArmies`): the biggest monsters fill home, then the outposts with room, and what is left stays at home, over its capacity. Queues stay at home, and an attack in progress is paid by all the seat's yards. The old numbers stay in `world.pooledArmies`, which is never sent to players.

#### Repeat attack

A hand attack on an undamaged camp saves one plan for that tribe and level (`services/dominion/repeatPlans.ts`). It works on every camp of that kind in range, the training camp included with the other level 25 Legionnaires. Plans are private and only for camps, never for players.

- `repeat-plan` returns what the camp’s window shows: the army, the moves needed and the attacks left today. `repeat` carries the plan and moves the player saw, and is refused if any has changed.
- A Repeat costs no putty, unlike in Map Room 2. It is one of the day’s 100 attacks. It has no limit of its own.
- The moves and the attack succeed or fail together. The battle runs to its natural end, even if the hand attack ended early. Protected outposts are left out. From 90% damage a camp can be taken over and Repeat is not offered.
- An older save with one plan for one cell becomes a plan if that cell is a camp and the plan has its orders. Others are dropped.

### Playtest tuning

- A fully fortified main yard starts with full silos, empty housing, all surface monsters and Lab abilities, a level 6 champion and level 5 Krallen. Maximum food bonuses apply. Active champions recover in one hour. All monsters use event Goo. Hatcheries run at 10× speed. The server refuses to hatch or save a preset with Inferno monsters. Those already housed, bunkered or queued in an older world stay usable, and older presets keep only their surface monsters.
- The event collects production automatically at 5×. Damage and repairs affect harvesters, hatcheries and usable housing. Outpost income uses the site's terrain and height. Each yard has its own army (see **Armies**). Range and fog use the nearest qualifying yard.
- Players can attack tribes immediately. Attacks against other players open after 24 hours. Manual and repeat attacks share a 100-per-day limit. Unused actions expire. Monster deployments are spent. The native attack UI supports live deployments, recalls, resource-paid Catapult shots and Retreat. Entering a fight spends one attack. The defender stays free until a monster or champion lands. From then on an attacked outpost is locked until the battle ends: nothing there can be ordered, moved or hatched, and its monsters take no part in other attacks, while its owner does as they like everywhere else. A main yard under attack locks its owner for the battle, because their champions defend it. Several outposts of one player can be under attack at once, each by one attacker. An attack with nothing on the ground closes after 30 seconds, and the attacker waits five minutes before trying the same player again (`EMPTY_ATTACK_SECONDS` and `EMPTY_ATTACK_WAIT_SECONDS` in `services/dominion/rules.ts`). The server checks append-only orders against the reserved yard and army. If the browser disconnects, committed orders settle on expiry. Successful actions can be replayed. The last attack on you can be watched from any of your yards.
- An own yard shows its shield’s time left, and an outpost its land and height bonus, where the normal game does. Map bookmarks are kept in the browser per account and season. Outposts have no workers, so the map filter has no idle-worker choices. The General Store, Wild Monster Baiter, Siege Factory, Siege Lab and Observatory say they are not used in Dominion.
- Every unclaimed land tile is a Wild Monster camp. Ordinary camps use the Map Room 2 coordinate rules and the original yard saved for that tribe and level. The training camp next to each spawn uses the level 25 Legionnaire layout. A camp holds the resources of its Map Room 2 save, from 5.1M of each (Legionnaire 25) to 19.9M (Abunakki 43), and its loot gets Map Room 2’s Goo and camp bonuses. Loot follows Map Room 2 (`services/dominion/landedLoot.ts`): what a battle takes from a camp’s producers leaves them until the camp regrows, and an attack on a player’s outpost is paid only what the owner’s stock holds, which is what the owner loses. A damaged camp keeps what it has left until it regrows. Damaged camps keep their saved yard until the 12-hour regrowth timer expires. Capturing territory adds 10M storage per resource. Regular, Mega and Ultra kits retain their levels and resource prices. Players can edit layouts, build, upgrade, fortify and load Monster Bunkers. Traps that fire can be rebuilt together, in their places, for their build price. The server sells outposts two Hatcheries, a Hatchery Control Center to level 2 and a Juicer, by Map Room 2's limits and needs. Defenders must start repairs: a damaged yard of your own opens the normal “Call the repairman!” window, whose one answer starts them. An empty outpost opens the Starter Kits window when you arrive after taking it over. Walls and traps stay in hand after placing, and walls can be drawn in a line, sent as one order (`walls`). Orders made faster than the server answers wait their turn. Outposts retain eight hours of damage protection and twelve hours after takeover.
- Bots pay to hatch troops, build, raid and start repairs. They play under the same limits and prices as players, and never attack a main yard; see **Bots**.
- The bell keeps one unread line for attacks on a player's outposts, which counts them with the worst damage and all the loot, and starts again once it is read (`attackCountJob` in `alerts.ts`). A lost outpost and an attack on a main yard each get a line of their own.

## Bots

Bots use the day's attacks as players do, on camps and outposts. They never attack a main yard. All of them pay for their armies, takeovers, buildings and repairs, and no rule looks at whether a yard belongs to a bot or a person.

An attack on a camp settles at once, as a player's Repeat attack does. An attack on an outpost is opened with its whole plan (`openWithPlan` in `liveAttack.ts`) and is then a stored battle like any other: the outpost shows as under attack and is locked, and `closeExpiredAttacks` settles it when the battle would have ended (`settlesAt`, which players are never sent; they see the same latest end as for a person's attack). A restart in between changes nothing. The bot orders nothing else until then, and comes back within a minute of the end to claim, build and hatch (`seat.errand`).

Land is worth less to a bot with every outpost it already has to look after, sooner for a weaker bot, and later as the season goes on and armies and stores grow (`keeps` in `botChoice.ts`). There is no fixed limit: prices, attacks by others and that falling worth decide. What a rival loses with an outpost counts as well, so rivals' land stays worth taking when one more camp is not, most of all to the better bots. Each bot saves towards the best rival outpost in reach that its stores could ever pay for: upgrades never touch those savings, and new armies take only part of the Goo.

| Module in `services/dominion` | What it decides |
| --- | --- |
| `botHours.ts` | When a bot plays: uneven sessions in its own waking hours, with well over twice as many visits as attacks, since many pass during a battle or before an army has hatched. Times follow from the world's secret, so a restart or a second server reaches the same visits. |
| `botMind.ts` | Who it is: how good, how much land it can look after, which attacks it knows. |
| `botScout.ts` | What it sees of a rival's yard. Only the scouting view, so it can be wrong. |
| `botChoice.ts` | Which yard is worth attacking, and with what. Loot, land and income less the army, shots, champion health and takeover price, all in points. Earning Goo is a preference, not a rule. |
| `botArmy.ts` | Hatching for the next attacks, juicing leftovers and loading the home bunkers. |
| `bots.ts` | One visit: repair, champion, bunkers, take over, build, attack once, hatch. |

The attacks come from a book in `bym.dominion_bot_plan`. From the opening of registration, the event's clock copies a bounded sample of saved Repeat attacks (only the camp's tribe and level, and the attack; no account, name or date), tries a few a minute in the event's own battle on the battle workers, and stores each result. The job is resumable, copies one sample a season and stops when everything is tried. Raise `TRIAL_RULES` in `botBookStore.ts` after a change to the battle rules. Without a book the bots fall back to a few plain, expensive armies and attack much less.

Saved attacks belong to players. Never commit them, log them or send them to a browser; tests use made-up ones (`testing/dominionPlans.ts`).

- `bun src/scripts/dominion-bot-book.ts` builds the book by hand, from the database or from files.
- `bun src/scripts/dominion-season-sim.ts --book <file> --seed a` plays a whole season in memory and reports attacks, outposts, points, takeovers, camps left, minutes outposts were locked and time per visit for each day. Run several seeds before changing how bots choose.

Worlds are stored through `worldSave.ts`: a damaged camp is saved as its differences from the tribe's yard.

## Release scope

The Beta 13 implementation uses one cosmetic title and a manually scheduled season. Glimmer, kits as prizes, lower placement tiers and an automatic cadence are undecided. No Shiny purchases, alliances, account progression imports or relocation are enabled inside the event. Recommended balance checks are capture rates outside the training camp, daily resource use, and the relative value of holding territory versus raiding.

## Artwork

The Notice Board uses a 720 × 960 painting in `web/public/noticeboard/poster-dominion-modern.webp`. The art direction comes from Gemini Neon’s review of the Modern Krallen Hunt and Monster Madness cards and game references. The painting uses D.A.V.E. (`C12`), Pokey (`C1`) and the Modern level 10 Town Hall (`townhall/top.new10@2x.webp`). Keep the action above the glass controls and check the desktop and phone crops.

The separate square publicity composition uses the published sprites. Rebuild it from `web/` with `node tools/dominion/art.mjs <output-directory>`. It does not generate the in-game poster.
