# The new dashboard (`/desk`)

The owner's new dashboard, in the look the owner picked ("B, One at a time", `dashboard-redesign/`). It is built beside `/admin` in four parts; `/admin` keeps working unchanged until all four are done and the owner approves the swap.

1. **Now, Cases, Players and live updates** (built).
2. Repairs: stuck timers and workers, account help, giving back what was lost. They go in the "Repair" step (`reportCase.ts`, `ticketCase.ts`) and on the player page.
3. Facts, likely cause and draft replies worked out by themselves, repeats grouped. The cause goes at the end of "Facts", the draft above the reply box, both in the dashed `.guess` box: a dashed edge always means "suggested, not done".
4. Everything under More.

The page is `web/desk.html` and `web/src/desk/`. It uses the same owner-only routes, checks and words as `/admin` (`web/src/admin/api.ts`, `modSteps.ts`, `discordWords.ts`, `bugWords.ts`).

## Addresses

`#/now`, `#/cases?show=chat&q=goo`, `#/case/report-12` (also `ticket-`, `chat-`, `photo-`, `idea-`), `#/player/42`, `#/more`, and `/desk?bug=12`. The Telegram links still open `/admin?bug=12`.

## Live updates

1. Something changes in the database, from any process. A trigger (migration `20270212_AddDashboardNotices`) says one word on `bym_desk` with `pg_notify`: `reports`, `tickets`, `suggestions`, `chat`, `photos`, `moderation` or `shiny`. Postgres sends it only when the change is committed, and the same word once per transaction.
2. Every chat process with a dashboard open listens (`utils/pgNotices.ts`) and passes the words on (`chat/deskGateway.ts`), at most a few times a second. No player data is in a notice.
3. The page reads the parts it shows again, by the normal routes, one reading at a time and at most once a second.

A player's own actions (an attack, a save) are too many for a notice each. While a player page is open the page says whose it is, the game processes note actions of that one player only (`services/desk/deskLook.ts`, Redis `desk:look` and `desk:looked`), and the topic is `player`. So the cost follows changes and open pages, not the number of players.

**The guard.** `POST /admin/live/ticket` is an owner-only route like the others. It gives a ticket for one use, which the page sends as its first message on the chat server's port. The server checks the owner's session again at every notice and ping, and closes the line when it ended.

**When the line drops.** The dot changes at once, and a banner says so after 3 seconds. It tries again after 2, 4, 8 ... 30 seconds, and at once when the network or the tab comes back. When it is back, the page reads everything it shows again. A line that does not answer a ping in 10 seconds counts as lost. A hidden tab reads nothing until it is looked at.

**What an update may not do.** Text fields are never drawn again. A part is drawn again only when its data changed, keeps focus and opened folds, and the page keeps its place (`parts.ts`, `Region` and `steady`). A player's new words wait behind a button. A reading in the background uses `?peek=1`, so an answer stays unread until the owner sees it.

## Routes made for it

| Route | Answer |
|---|---|
| `POST /admin/live/ticket` | `{ ticket, server }`, or `409 noSocket` |
| `GET /admin/release-check` | `{ check: { verdict: blocked, clear or unknown, critical, doubts, changesAt } }`, the same answer the release script gets |
| `GET /admin/players/:id/page` | the player, days played (8 kept, UTC), yard basics, device of the last report, errors, Shiny given; the email masked; never an IP address |
| `POST /admin/players/:id/email` | `{ email }`, only when asked for |

Added to old ones: `q`, `userid`, `source` and `filter=waiting` for bug reports, `peek=1` for one report, `userid` for photo reports and Shiny, `q`, `key` and `userid` for tickets and suggestions.
