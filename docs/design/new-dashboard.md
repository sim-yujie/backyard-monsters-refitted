# The new dashboard (`/desk`)

The owner's new dashboard, in the look the owner picked ("B, One at a time", `dashboard-redesign/`). It is built beside `/admin` in four parts; `/admin` keeps working unchanged until all four are done and the owner approves the swap.

1. **Now, Cases, Players and live updates** (built).
2. **Repairs**: stuck timers and workers, account help, giving back what was lost, and setting a critical ticket (built, see "Repairs").
3. Facts, likely cause and draft replies worked out by themselves, repeats grouped. The cause goes at the end of "Facts", the draft above the reply box, both in the dashed `.guess` box: a dashed edge always means "suggested, not done".
4. Everything under More.

The page is `web/desk.html` and `web/src/desk/`. It uses the same owner-only routes, checks and words as `/admin` (`web/src/admin/api.ts`, `modSteps.ts`, `discordWords.ts`, `bugWords.ts`).

## Addresses

`#/now`, `#/cases?show=chat&q=goo`, `#/case/report-12` (also `ticket-`, `chat-`, `photo-`, `idea-`), `#/player/42`, `#/more`, and `/desk?bug=12`. The Telegram links still open `/admin?bug=12`.

## Live updates

1. Something changes in the database, from any process. A trigger (migration `20270212_AddDashboardNotices`) says one word on `bym_desk` with `pg_notify`: `reports`, `tickets`, `suggestions`, `chat`, `photos`, `moderation`, `shiny` or `repairs`. Postgres sends it only when the change is committed, and the same word once per transaction.
2. Every chat process with a dashboard open listens (`utils/pgNotices.ts`) and passes the words on (`chat/deskGateway.ts`), gathered over 120 ms. No player data is in a notice.
3. The page reads the parts it shows again, by the normal routes, one reading at a time and at most once a second.

A player's own actions (an attack, a save) are too many for a notice each. While a player page is open the page says whose it is, the game processes note actions of that one player only (`services/desk/deskLook.ts`, Redis `desk:look` and `desk:looked`), and the topic is `player`. So the cost follows changes and open pages, not the number of players.

**The guard.** `POST /admin/live/ticket` is an owner-only route like the others. It gives a ticket for one use, which the page sends as its first message on the chat server's port. The server checks the owner's session again at every notice and ping, and closes the line when it ended.

**When the line drops.** The dot changes at once, and a banner says so after 3 seconds. It tries again after 2, 4, 8 ... 30 seconds, and at once when the network or the tab comes back. When it is back, the page reads everything it shows again. A line that does not answer a ping in 10 seconds counts as lost. A hidden tab reads nothing until it is looked at.

**What an update may not do.** Text fields are never drawn again. A part is drawn again only when its data changed, keeps focus and opened folds, and the page keeps its place (`parts.ts`, `Region` and `steady`). A player's new words wait behind a button. A reading in the background uses `?peek=1`, so an answer stays unread until the owner sees it.

## Repairs

For one player, by the owner, without anyone changing the database by hand. The panel (`web/src/desk/repair.ts`) is in the "Repair" step of a report or ticket, with the kinds that fit the case first and open, and on the player page.

**One path** (`server/src/services/repairs/`, `controllers/admin/repairs.ts`). `preview` works out what would change, writes nothing and answers `seen`, a mark of what was shown. The confirm carries `seen`. Under the row lock everything is worked out again: if it is not the same any more, nothing is done and the new preview comes back (`409 changed`). `requestId` is unique, so a double press or a retry does it once. The repair and its record (`bym.player_repair`, migration `20270213`) are one transaction. Records go when the player's account is deleted.

**While the player is online.** Yard repairs are ordinary yard actions (`runYardAction`): the same lock and catch-up as the player's own presses, so the two go one after the other. An open game cannot write its old yard over a repair, because whole-yard saves are refused (`OWNER_SAVE_MODE`). It reads the yard again at its next presence ping, by the mark friend help uses. A yard that is under attack is not touched.

**What "stuck" means** (`stuck.ts`). Only what the server can show to be wrong:

| Problem | Repair |
|---|---|
| The damage mark cannot be read, so Repair does nothing and the job waits | Set it going (full health), or finish it when the job is of normal length and no Map Room |
| A damage mark on a building that cannot be damaged | the same |
| A job to a level that does not exist | Remove the job, which frees the worker |
| More time left than the whole job takes | Put back to the normal time; never finished |
| Monster unlock, training or research with an unreadable or too long time | Put back to the normal time, or remove it when it has no such level |

A job that is only running cannot be finished. Outposts: buildings only. Not covered, and said on the page: hatcheries, champions, siege weapons and mushrooms; nor a yard that does not load.

**Limits**, all in `server/src/config/RepairConfig.ts`, for one repair and for any 24 hours for one player: 5 and 10 million of each resource, 2,500 and 5,000 Shiny, 1,080 and 2,160 housing space of monsters. Shiny given in the old dashboard counts. Resources and monsters only go to the main yard, and never above what fits.

**Account help.** Reset email (the player's own limit of 3 an hour), another email (ends every session, clears reset links, tells the old address; the record keeps both masked), sign out everywhere. Not for game team accounts.

**Critical tickets.** The owner sets one to solved or not critical, with a note. Setting a report to Fixed asks for it, and never does it.

Send objects as real JSON: the server turns nested fields into text before a route sees them (`middleware/jsonBody.ts`), and `repairFrom` reads them back.

## Routes made for it

| Route | Answer |
|---|---|
| `POST /admin/live/ticket` | `{ ticket, server }`, or `409 noSocket` |
| `GET /admin/release-check` | `{ check: { verdict: blocked, clear or unknown, critical, doubts, changesAt } }`, the same answer the release script gets |
| `GET /admin/players/:id/page` | the player, days played (8 kept, UTC), yard basics, device of the last report, errors, Shiny given; the email masked; never an IP address |
| `POST /admin/players/:id/email` | `{ email }`, only when asked for |
| `GET /admin/players/:id/repairs` | what is stuck in each yard, what they hold, the limits and what is left of them, repairs done |
| `POST /admin/players/:id/repairs/preview` | `{repair}` → `{ preview }`; writes nothing |
| `POST /admin/players/:id/repairs` | `{repair, seen, requestId, reason, message, reportId?, ticketId?, checked?}` → `{ repair, already }`, or 409 with `reason` |
| `GET /admin/repairs?report=` or `?ticket=` | the repairs made from one case |
| `POST /admin/discordbot/tickets/:id/critical` | `{state: solved or not_critical, note}` |

Added to old ones: `q`, `userid`, `source` and `filter=waiting` for bug reports, `peek=1` for one report, `userid` for photo reports and Shiny, `q`, `key` and `userid` for tickets and suggestions.
