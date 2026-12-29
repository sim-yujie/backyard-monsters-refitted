# The new dashboard (`/desk`)

The owner's new dashboard, with one case at a time and a bar at the bottom ("B, One at a time") in the look "A, The yard" (both picked by the owner, see "The look"). It is built beside `/admin` in four parts; All four are done. `/admin` stays for one release and has one line that leads here.

1. **Now, Cases, Players and live updates** (built).
2. **Repairs**: stuck timers and workers, account help, giving back what was lost, and setting a critical ticket (built, see "Repairs").
3. **Cases that think along**: facts, a likely cause, a suggested repair, a draft reply, repeats, and handing a case to Claude (built).
4. **Everything under More** (built, see "More").

The page is `web/desk.html` and `web/src/desk/`. It uses the same owner-only routes, checks and words as `/admin` (`web/src/admin/api.ts`, `modSteps.ts`, `discordWords.ts`, `bugWords.ts`).

## Addresses

`#/now`, `#/cases?show=chat&q=goo`, `#/case/report-12` (also `ticket-`, `chat-`, `photo-`, `alliance-`, `idea-`), `#/player/42`, `#/more`, `#/more/<page>/<id>?at=<setting>` and `/desk?bug=12`.

Telegram links and bookmarks still say `/admin?bug=12` or `/admin#health`. When such a link is followed, `/admin` checks that this is the owner and goes to the matching page here (`web/src/admin/toDesk.ts`). Plain `/admin`, and a reload of any part of it, stays the old page.

## The look

`web/src/desk/desk.css`, and `more/more.css` for the pages under More.

- The game's grass across the top, a plain page under it, and rules between the parts. Nothing sits in a card; a coloured ground means a warning, and a dashed purple edge a suggestion.
- Orange is only for the one main action of a page. Filters are words with a line under the chosen one.
- **Light and dark.** `app.ts` works out which one shows (the owner's choice, or the device's) and puts it on the page as `data-theme`, so the dark colours are written once. Following the device saves no choice.
- **Text** is sized in rem and grows with the browser's text size. At 200% on a phone rows wrap; the page never scrolls sideways.
- **Lists.** A row has the game's own icon for its kind. A case that only waits has no status word. The words are Waiting, Working on it, Fixed, Won't fix, Critical and With Claude (`deskStatus` in `feeds.ts`).
- **A player's picture** (`services/admin/ownerPicture.ts`) is what the game shows others: the photo they put up, or the game's critter. The server sends only the critter's path and the photo's number, never a Discord address. A hidden photo, a banned player's and one with an open report are left out.
- **Beside the case** is the player and the status. Where there is no room (under 1200 px) they come right under the heading, and the note and history below the case.
- **A server setting's name** (such as a key that is missing) is shown only on More > Automatic helpers.

## Live updates

1. Something changes in the database, from any process. A trigger (migration `20270212_AddDashboardNotices`) says one word on `bym_desk` with `pg_notify`: `reports`, `tickets`, `suggestions`, `chat`, `photos`, `moderation`, `shiny` or `repairs`; and from migration `20270215_AddMoreNotices` `announcements`, `events`, `settings`, `service`, `words`, `moderators`, `watches`, `scans`, `bans` and `alliances`. Postgres sends it only when the change is committed, and the same word once per transaction.
2. Every chat process with a dashboard open listens (`utils/pgNotices.ts`) and passes the words on (`chat/deskGateway.ts`), gathered over 120 ms. No player data is in a notice.
3. The page reads the parts it shows again, by the normal routes, one reading at a time and at most once a second.

A player's own actions (an attack, a save) are too many for a notice each. While a player page is open the page says whose it is, the game processes note actions of that one player only (`services/desk/deskLook.ts`, Redis `desk:look` and `desk:looked`), and the topic is `player`. So the cost follows changes and open pages, not the number of players.

**The guard.** `POST /admin/live/ticket` is an owner-only route like the others. It gives a ticket for one use, which the page sends as its first message on the chat server's port. The server checks the owner's session again at every notice and ping, and closes the line when it ended.

**When the line drops.** The dot changes at once, and a banner says so after 3 seconds. It tries again after 2, 4, 8 ... 30 seconds, and at once when the network or the tab comes back. When it is back, the page reads everything it shows again. A line that does not answer a ping in 10 seconds counts as lost. A hidden tab reads nothing until it is looked at.

**What an update may not do.** Text fields are never drawn again. A part is drawn again only when its data changed, keeps focus and opened folds, and the page keeps its place (`parts.ts`, `Region` and `steady`). A player's new words wait behind a button. A reading in the background uses `?peek=1`, so an answer stays unread until the owner sees it.

## Cases that think along

Code: `server/src/services/cases/`, `controllers/admin/cases.ts`, `web/src/desk/caseHelp.ts`. A dashed purple edge always means "suggested by Claude, not done". A case is `report-12` or `ticket-<id>`; a bug that came from Discord is its ticket's case.

**Facts** (`facts.ts`), without Claude. Read when a case is opened or asked about, from indexed rows of this one player with a cap on each; not stored, except in the pack of a handed case. Each says where it comes from. `value` is the owner's and whole, one item per line; `plain` is without names, addresses and numbers, and the only one that goes to Claude or the lead's key. All errors are one fact with each error whole in its own fields; the page draws them with `errorList.ts`. The facts a cause rests on, errors, and what the server marks `unusual` (stuck, full, an old version, banned) come first, whole. The others are folded under one line that says what was found in order ("nothing is stuck") and names the rest. No fact is left out.

**One question per case** (`question.ts`, `answer.ts`), the same that sorts the report or reads the ticket. Claude fills in a form, and nothing in it is believed as it is:

- A cause counts only with fact numbers that exist. Otherwise the page says the facts show none.
- A repair is one of the ids the server offered, which it offers only when it applies now. It is checked again each time the case is opened: open, done or gone. Its button opens the normal preview.
- A draft that says something was done, promises something or holds a link is locked, by Claude's own word and by the words themselves. Send and Copy stay off until the repair is done or the text is changed. The server refuses it as well.
- Players' words are material. A ticket that gives instructions can only change words the owner reads.

A draft is put only in an empty or untouched reply box. The player's language is used, with the English beside it. A case is asked about again after a new message from the player or, for a game report, a repair; not after an edit. The owner can ask as often as they like (owner, 29 Dec 2026); a press while an answer is being made asks for nothing more.

**The player's words in English** (`translationOf` in `answer.ts`, field `translation` of the kept answer). When the player wrote in another language, the same answer holds their first and newest messages in English. The page shows it under the original, in a dashed box that says it is Claude's. Cleaned of names, addresses and codes, asked for at 2,500 characters, kept to 3,000. It is only for the owner: not in the draft, not in a later question, not in the pack of a handed case. For a ticket it is the only copy of the player's words here, and it goes when they delete them on Discord. Nothing shows for English, without an answer, or for an answer from before. At most about $0.016 more for one question, and nothing noticeable when the player writes English.

**When there is no suggestion** the facts still show, with the reason: off, no key, the money is used up, or Claude did not answer. A report says which money: the $15 for reports and suggestions (tickets are still read), or the whole $20 (`discord-bot.md`, "Money").

**Repeats** (`repeats.ts`). The server groups first: the same error, or nearly the same words. Claude may add an ungrouped case to one of up to 6 it was shown. "Not the same" and "Same problem" are the owner's, and are never undone by either. From 5 players on, "many players" is offered as the reason to mark a case critical; the owner marks it. A reply goes to several game reports only when the owner ticks them, and a draft about a repair is refused for that.

**Hand to Claude** (`hand.ts`). Keeps the facts as they were and the owner's line, and shows "With Claude" on Now and Cases until the lead gives it back or the owner takes it back. Commands: `service-account.md`.

**Stored** in `bym.desk_case` (migration `20270214`): state, the checked answer, the group, the pack. It goes with the report or ticket, with the player's account, and after 180 days.

## More

Code: `web/src/desk/more/`. `pages.ts` holds the menu: three groups, one line and one live figure each, and the plain words that find a page or a setting from the search in the top bar. `route.ts` has the addresses, `index.ts` the page for each.

| Group | Pages |
|---|---|
| Tell players | Announcements, Events (with the weekend rules, Monster Dominion and the everyday Frozen Wasteland), Server fund, Game chat (with old lines and the Pepe emojis) |
| Watch the game | Suspicious play (with refused saves and the ban of several robots), Being watched, Player numbers, Monsters, Suggestions record, Everything done |
| Settings | Server (maintenance, health, backups, errors), Automatic helpers (eight switches, Connect Discord under the Discord bot), Moderators (with their mail), Watched words |

**A page** (`page.ts`, `Page`) shows what is on now, then what is done most, then the rest in folds. It reads again on its topics only. Health and numbers have none: they read on opening, on a press and when the tab comes back.

**Dangerous things** go through `Ask`: the button only opens a question that says in lines what players will notice, and the second press does it. A change to what was asked about closes the question. Events use the server's own preview (`eventChange.ts`).

**With a switch of their own** (`ownRuns.ts`) is a card on Events for what the schedule does not hold: one line each with how it is now, each its own page. Monster Dominion (`dominion.ts`): dates are typed in UTC with the owner's own time under them; a date the server refuses with `confirmNew` offers a new season as a second question. How many registered and a failing world have no notice: they are read on opening and when the tab comes back.

**Suspicious play** is by player, not by check: everyone with a sign of a robot once, with each reason on its own line, most signs first. What only counts something is folded.

**Everything done** (`services/desk/doneLog.ts`) merges seven records a page at a time by their time indexes, so its cost does not grow. Not in it: alliance reports closed with nothing done, announcements, and earlier values of a switch, because nothing records those.

**Alliance reports** are cases now (`#/case/alliance-3`).

The chat, the charts and the picture check's film are the parts of `/admin` itself, in this page's colours (`more.css`). When `/admin` goes, `web/src/admin/main.ts`, `queue.ts` and the `*View` classes go; the models, calls and those three parts stay.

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

**No limits** on how much the owner gives (their decision, 29 Dec 2026): only the owner can press it, and the preview shows the new amounts first. Resources and monsters only go to the main yard, and never above what fits.

**Account help.** Reset email (the player's own limit of 3 an hour), another email (ends every session, clears reset links, tells the old address; the record keeps both masked), sign out everywhere. Not for game team accounts.

**Critical tickets.** The owner sets one to solved or not critical, with a note. Setting a report to Fixed asks for it, and never does it.

Send objects as real JSON: the server turns nested fields into text before a route sees them (`middleware/jsonBody.ts`), and `repairFrom` reads them back.

## Routes made for it

| Route | Answer |
|---|---|
| `GET /admin/more` | what is on now, for the menu; a part that cannot be read is null |
| `GET /admin/done?kind=&before=` | `{ rows, next }`, 40 a page |
| `GET /admin/discordbot/records?outcome=&offset=` | `{ summary, records, more }`: what became of each idea |
| `GET /admin/cases/marks` | group sizes and handed cases, for the lists |
| `GET /admin/cases/:key` | `{ case }`: facts, suggestion, group, hand, critical mark |
| `POST /admin/cases/:key/ask`, `split`, `join`, `reply-all`, `hand`, `take-back`, `critical` | `{ case }` |
| `POST /admin/live/ticket` | `{ ticket, server }`, or `409 noSocket` |
| `GET /admin/release-check` | `{ check: { verdict: blocked, clear or unknown, critical, doubts, changesAt } }`, the same answer the release script gets |
| `GET /admin/players/:id/page` | the player, days played (8 kept, UTC), yard basics, device of the last report, errors, Shiny given; the email masked; never an IP address |
| `POST /admin/players/:id/email` | `{ email }`, only when asked for |
| `GET /admin/players/:id/repairs` | what is stuck in each yard, what they hold, repairs done |
| `POST /admin/players/:id/repairs/preview` | `{repair}` → `{ preview }`; writes nothing |
| `POST /admin/players/:id/repairs` | `{repair, seen, requestId, reason, message, reportId?, ticketId?, checked?}` → `{ repair, already }`, or 409 with `reason` |
| `GET /admin/repairs?report=` or `?ticket=` | the repairs made from one case |
| `POST /admin/discordbot/tickets/:id/critical` | `{state: solved or not_critical, note}` |

Added to old ones: `q`, `userid`, `source` and `filter=waiting` for bug reports, `peek=1` for one report, `userid` for photo reports and Shiny, `q`, `key` and `userid` for tickets and suggestions; `alliance` for alliance reports; `award` in one chat case.
