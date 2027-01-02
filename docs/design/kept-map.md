# Map Room 2 kept in memory

Leaving Map Room 2 for a yard or a battle used to throw the whole map away, and coming back loaded
all of it again. Now the map's data stays in memory, so it is on screen at once on the way back and
only what moved on meanwhile is fetched. (Owner: show the kept map at once; what changed updates a
moment later.)

## What is kept

`web/src/game/maproom/keptMap.ts`, one per signed-in account, for the life of the page:

- the zones (`ZoneStore`), with the version each was read at;
- the fog of war sight (`Sight`, `docs/design/fog-of-war.md` §6);
- the live map's place: the last push heard, and when;
- the own-yard load, the alliance names, the server's clock.

Data only. The scene, its pictures and its windows still come and go, so a closed map holds no
graphics memory. While it is closed nothing is fetched, no timer runs and no socket is open for it.

## Coming back

1. What only the clock changes is put right first (`ZoneStore.settleDue`): a camp that grew back, a
   shield or a truce that ran out. A sight that moved as the map closed first drops the zones it
   changed. Then every held zone is drawn.
2. The sight is asked for with the version held: the answer is what changed, or nothing.
3. The live link signs on and gives its place. The server answers with the cells that changed since
   (up to 5 minutes back), else with the zones' versions, and the map asks only for zones that are
   behind.
4. Two things change what a player sees without moving a zone's version, so they are told apart:
   - **the player's own cells** (army, resources): sent whole once per connection (`live.watch`
     with `own: 1`, answered by `live.own` with `all: 1`);
   - **relations** (a truce, an alliance joined): the server keeps, per player, whose relation
     changed in the last 12 hours, and names them (`live.watch` with `away`, answered by
     `live.redo`). The map asks for their zones again.
5. With no live link after a moment, the map asks for the zones of its own cells, and the ordinary
   version check covers the rest.

## When it is forgotten

Another account, another world, a main yard moved while the map was closed, a map closed for more
than 11 hours (inside the 12 hours above), a new game version or a reloaded page.

## Cost at 400, 4,000 and 40,000 daily players

A return costs the server one indexed read of the player's own cells in place of a whole view of
zones, so the work per return falls and nothing grows with the number of players on the map. The
relation lists are written only when a relation changes, and expire by themselves. Nothing polls.
