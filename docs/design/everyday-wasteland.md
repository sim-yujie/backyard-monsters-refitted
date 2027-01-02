# The everyday Frozen Wasteland

After Frostmaw's Christmas event the Frozen Wasteland is a solo goal for every
player with a finished Town Hall 7. It is built switched **off**.

## The switch

Dashboard, **Events** page, last panel: "Everyday Frozen Wasteland", On/Off.
It is stored in `bym.game_setting` (key `everyday_wasteland`), and each server
reads it again every 60 seconds, so no release is needed. With no stored row it
is off.

Off, nothing of it shows, starts or can be called, and every player's progress
is kept for when it is on again. That includes a Krampus not claimed yet.

## The rules

| Rule | How |
| --- | --- |
| Who | A finished Town Hall 7 or more on the main yard, past the guided start, who has not cleared the Ice Throne in the event or here. No level gate. |
| Start | Checked on the player's own main yard load, as Moloch's emergence is. No timer. A player already past Town Hall 7 starts on the first load after the switch goes on. |
| Opening | Frostmaw's five steps (2 storm visits, 3 raids), at least 23 hours apart, then the portal. |
| Steps done in the event | They count. All five in one run: the portal opens on the first load. Fewer: the player carries on after the furthest step. |
| Map | Fresh, from yard 1. Yards cleared in the event pay again. |
| Rings | Ring 1 as the portal opens, then one more every 24 hours for that player. The yards that feed a yard must still be cleared first. |
| Difficulty | The event's. Damage stays between attacks. No deadline. |
| Solo | No call for help and no friend's view or attack. The server refuses each; the game hides them. |
| Prizes | The event's resources, Glimmers, Shiny and Krampus. Not the title, the winners' list or the Krampus Skull Shrine. |
| Krampus | One ever. Claimed here or in an event, the other opens no second claim. The claim only settles the Throne: the player raises him in the Champion Cage (patch 14.2). |
| End | Once the Throne has fallen **and** Krampus is claimed, a storm buries the portal, for good. |

## While a Frostmaw event runs

The event goes first and is unchanged: its own steps, its own map, friends'
help. The everyday map is stored apart and waits with its progress. An attack
that began on the everyday map before the event started still lands there. The
23 hours and the rings' 24 hours are measured by the clock, so they run on
during an event.

What next Christmas does with a player half-way through is not decided yet.

## Losing the Krampus claim is impossible

The portal's end needs both marks in the database: `throne_cleared_at` and
`krampus_claimed_at`. Until the claim lands (the tab closed, another
device) the portal stays, and the claim is open on every load.
The storm is only a picture: the client tells the server
(`POST /bm/wasteland/everyday/gone`) once the portal is covered, and the server
refuses (`notYet`) before the claim. A tab closed half-way through the storm
sees it again on the next visit.

## Where it is

- Table `bym.everyday_wasteland`, a row a player (migration `20270207`).
- Server `services/wasteland/everyday/`: `everyday.ts` the rules,
  `everydayStore.ts` the rows, `everydayOnLoad.ts` the yard load,
  `everydaySwitch.ts` the switch. The map, the fights and the landings are the
  event's (`services/wasteland/`), handed a window that never ends.
- The yard load sends it in `frostchain`, with `everyday: true`, and
  `leaving: true` when the storm is to play.
- Web `game/wasteland/riftLeaving.ts` (when and what), `RiftSnow.ts` (the
  drawing), `game/yard/plugins/riftLeaving.ts` (the playing). For less motion
  or Low quality a still cloud covers the portal and fades: no storm, no camera.
