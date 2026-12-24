# The Christmas present (beta 13)

One time only. Owner's decisions of 24 Dec 2026. Built on the Trojan Horse (`trojan-horse.md`): the
same placing, spring, fight and landing, with the parts below its own.

## What happens

1. **The list.** The first server that starts with this release saves every player from Town Hall 4 up
   (owner, 24 Dec 2026, it was the top 100; no bots, no banned players) with each player's sender: the tribe they
   attacked most in `bym.monster_usage` (Moloch counts; practice and the Descent do not; the last
   attacked wins a tie; Kozu for none).
2. **The present.** On a listed player's next load of their main yard, building **171** is placed at
   `1020, -70`: outside the east edge of the widest plot (`x` 890), level with the middle. The camera pans to it once.
3. **The letter.** A tap opens it: one button, "Unwrap now". The X closes it and nothing starts.
4. **The fight.** The box opens and one giant Pokey comes out with a horde of 120 ordinary ones, 20 every
   second, so they swarm round it as it sets off. When the giant dies it bursts into 50 more. Damage and theft are real and repair as after any raid. No prize, no Shiny, no goal credit.
5. **The end.** When the last Pokey is gone, or the rest have gone home, the view glides to the box, which
   falls apart in a puff of dust (about 3 seconds; a tap skips it, `game/raid/trapEnding.ts`). Then, on the
   yard, a closing letter from the same tribe with the result on it, in place of the plain result
   (`game/raid/trapLetters.ts` holds its words). The Trojan Horse ends the same way. A finished fight removes the present for good. A quit fight changes nothing. An unopened
   present goes one week after the list was saved.

## Where it is kept

| What | Where |
|---|---|
| The list was saved, and when presents go | `bym.christmas_gift_list`, one row at most (`id = 1`) |
| Who is on it, rank and sender | `bym.christmas_gift` |
| This yard's present: sender, placed, expires, done | `aiattacks.gift` on the main yard's row |

The one row is what makes the list one of a kind: servers starting together race for it in the same
transaction that writes the players, and only one wins. Redis holds nothing of it. Each process keeps
the list in memory, so yard loads ask no query.

## The giant

`RaidEvent.giant` (`game/combat/rules/types.ts`): size, health and damage multipliers, how many it
bursts into, and a fuse. A level 6 Pokey at 200 times health (60,000) and 8 times damage (680 a blow),
drawn 12 times its size. **The size is drawing only**: towers, splash and walking treat it as one
ordinary Pokey standing at its feet. It bursts by itself after 60 seconds, and Pokeys still about 90
seconds after it lands go home, so a yard whose towers do not reach them is not kept waiting.

**Town Hall 4 and 5 meet half of it** (giant, horde and burst; drawn as big): the full one took up to 57%
of such a yard. The numbers are in `server/src/services/raids/giftArmy.ts`.

## Edge cases

- **Offline all week:** nothing is placed and nothing is owed.
- **Map Room 3:** no present, as with the horse (Map Room 1 and 2 main yards only).
- **The horse is still there:** both stand and work on their own; one fight at a time.
- **A visitor or an attacker** sees the present as scenery; nothing targets it. An expired one is hidden
  from visitors; an attack load keeps it, so that the page and the server fight on the same yard.
- **The client** cannot place, move, recycle or drop it (`protectServerProps`).

A local game can place one on the caller's yard: `POST /api/:apiVersion/bm/raid/dev/gift {tribe?}` (dev only).

## The giant's pictures

The ordinary Pokey sheet is a blur at twelve times its size, so the giant has the same frames at 16x
(`web/src/game/gift/giantPokey.ts`, made by `web/tools/giant-pokey-kit`). Modern is the painted sheet
enlarged, one file per heading (about 160 KB); Classic is Flash's own cells redrawn from their pixels, one
file. They are fetched when the present is unwrapped, eight are held at once, and all go after the fight. Until one is in, the
ordinary picture is drawn.
