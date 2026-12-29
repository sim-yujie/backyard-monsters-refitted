# Dashboard inventory: what exists today and where it goes

Taken from `web/src/admin/` on 29 December 2026 (v2.0.0-beta.13.11): 7 menu pages, 23 views
in `views.ts` plus 1 (Home). Nothing below disappears without being named under
"Merged" or "Dropped".

## New structure

Four places, by the owner's work and not by tool:

| Place | What it is for |
|---|---|
| **Now** (Home) | What needs the owner, worst first. Release blocked or not. |
| **Cases** | Everything that waits for a decision: reports, Discord tickets, chat reports, photo reports, suggestion tags, alliance reports. One case screen for all. |
| **Players** | Search, then one page per player with visits, yard, attacks, reports, moderation and repairs. |
| **More** | Used now and then. *Tell players*: Announcements, Events, Server fund, Game chat. *Watch the game*: Suspicious play, Player numbers, Monsters, Suggestions record. *Settings*: Server, Automatic helpers, Moderators, Watched words. |

Player search is on every page (key `/`). Changes arrive by themselves; there is no Refresh button.

## Every view and action

| Today | Action or information today | New place |
|---|---|---|
| **Everywhere** | Page menu, tabs, "More" tab | Four places; "More" is one page listing the rest |
| | Refresh | Dropped (live). "Try again" stays when the connection is lost |
| | Light, dark, like this device | Header |
| | "Not found", sign-in ran out, server not reached | Same messages, over the page, typed text kept |
| **Home** | Server verdict; problems with "What to do", "See ..." and copy a command | Now, only when something is wrong; always in More, Server |
| | Players to review; new bug reports; new replies | Now, in one list with everything else |
| | Today so far (figures) | Now, one quiet line; full in More, Player numbers |
| | Live events, announcements, moderator count | Now, one quiet line; full in their pages |
| | Charts 7, 30 or 90 days | More, Player numbers |
| **Bug reports** | Lists New, Working, Replies, Closed, All; older | Cases, filters |
| | Open, previous, next | Cases, same (keys J and K) |
| | Message, device, screen, version, browser, last game errors | Case, message and facts |
| | Screenshot and picture, open full size | Case, message |
| | Status New, Working, Fixed, Won't fix | Case, status |
| | Owner's notes, save | Case, private note |
| | What changed when | Case, history |
| | Contact email (mailto link) | Case, player: masked, "Show email", then "Write an email" |
| | Write to the player, read the answers | Case, conversation and draft reply |
| | Give Shiny from a report | Case, repair "Give back what was lost" |
| | Discord ticket link | Case, "Open on Discord" |
| **Suggestions** | One line per idea, number who asked, sort by most wanted or newest, filters | Cases, Suggestions filter |
| | Put a tag on the post (suggested one, or other) | Case (suggestion): Under review, Planned, Not doing, Already exists |
| | "Not the same idea" | Case (suggestion), on each post |
| | *new* built version, private record of what was built | Case (suggestion) and More, Suggestions record |
| **Discord bot** | On, Off; connected or not; monthly cost | More, Automatic helpers |
| | Tickets that are no bugs | Cases, with all other tickets |
| | *new* critical mark, finding text on a ticket | Now and Cases (mark); case "What we know" (finding) |
| **Give Shiny** | Find a player, amount, reason, confirm above 500 | Player, repair "Give back what was lost" |
| | Log of what was given | Player history; everyone: More, Everything done (record) |
| **Game chat** | Join, rooms, write as the game team | More, Game chat |
| | Click a name to moderate | Opens the player page |
| | Telegram bridge On/Off; Pepe emojis On/Off | More, Automatic helpers (bridge) and Game chat (emojis) |
| **Service account** | Off, Suggest only, On | More, Automatic helpers |
| | Reports it left for the owner; what it suggests | On the case itself |
| | Everything it did | More, Everything done (record), filter "Automatic" |
| **Moderation, Review** | List: All, Player reports, Word filter, Closed; search | Cases, Chat filter |
| | Evidence lines, chat around a line, who reported | Case (chat), message |
| | Dismiss, Warn, Restrict chat (length), Ban (length), reason, confirm | Case (chat), decision bar |
| | Reporters' Shiny (tick, amount, note) | Case (chat), after deciding |
| | Tabs Reports, Attacks, Mail; earlier decisions | Case shows them short; full on the player page |
| **Photo reports** | Keep, Remove, Remove and block, lift the block; closed | Cases, Photos filter; lift the block on the player page |
| **Find a player** | Search by name, old name or number | Search on every page |
| | Warn, pause chat, ban, change ban, lift each | Player, Moderation |
| | Chat log search by player or words; see the room; reported lines; flagged lines, dismiss | Player, Moderation (their lines); all rooms: More, Game chat, "Search old lines" |
| | Watch this player | Player, "Watch live" |
| | Mouse replays of the picture check (play, 2x, steps) | Player, Moderation, "Bot checks" |
| **Attack log** | By or on the player, dates, rivals, load older | Player, Attacks |
| **Flagged** | Refused saves, show real ones or all, tucked-away entries | Player, Moderation (one player); list: More, Suspicious play, "Refused saves" |
| **Suspicious play** | Scan now, pick a scan, five parts, open account | More, Suspicious play |
| | Send bot check (two presses) | Player and More, Suspicious play |
| | Ban wave: tick, tick all, clear, confirm; ban log; lift | More, Suspicious play, "Ban several" |
| | Bot check switches | More, Automatic helpers |
| **Watch** | List, open, stop, live feed, yard view | More, Suspicious play, "Being watched"; also the player page |
| | Mouse check On/Off | More, Automatic helpers |
| **Moderators** | Add, remove | More, Moderators |
| | Bans and mutes by moderators: undo, make permanent | More, Moderators; also in the player's history |
| **Chat filter** | Add, remove watched and context words | More, Watched words |
| **Moderator mail** | Search, open a conversation | More, Moderators, "Their mail"; also on the player page |
| **Announcements** | New, edit, delete, title, text, start, end, gift of Shiny and Glimmers, draft or published, 3 pictures, preview, publish with gift | More, Announcements, all kept |
| **Server fund** | Monthly cost, donations, amount by hand, back to typing | More, Server fund |
| **Events** | Running now (locked), coming up by week, not scheduled, schedule, edit, cancel this or later runs, repeat, amounts, check and save | More, Events, all kept |
| | Weekend boosts: weekly rules, on, bring back, edit next run | More, Events, "Weekend boosts" |
| **Players** | Figures, charts, looks, where new players stop in the tutorial | More, Player numbers |
| **Gameplay** | Attacks, raids, event players, charts | More, Player numbers (one page) |
| **Monsters** | Period, find, flung, camps by tribe and level, champions, table | More, Monsters |
| **Server health** | Maintenance on, message, back-at time, countdown, save, turn off | More, Server |
| | Game server, database, disk, backups, containers | More, Server |
| | Errors: Needs action, Watch, Noise; versions, who hit it, charts | More, Server, "Game errors". A player's own errors also show as facts on the case |

## On the server today with no screen

- Alliance reports: rename an alliance, clear its advert, disband it, dismiss the reports
  (`routes.ts`, `/admin/alliancereports`). They get a filter in Cases.

## New actions

- Repairs with before and after, reason, confirm, history: stuck timers and workers; account help
  (reset email, change email, sign out everywhere); give back what was lost, with a limit.
- Hand to Claude (packs the facts of a case for a code fix).
- One reply to everybody in a group of repeats.
- "Everything done": one record of every action, by the owner and by the helpers.

## Merged, and why

1. Bug reports, tickets that are no bugs, Moderation's list, Photo reports and Suggestions become
   one list, **Cases**. They all ask the same of the owner: read, decide, answer. Filters keep them apart.
2. Find a player, Attack log, Give Shiny, and one player's part of Flagged and Watch become the **player page**.
   Today the same player has to be searched for in each.
3. Seven On/Off switches from five pages move to **Automatic helpers**, each with what it does.
4. Players and Gameplay become **Player numbers**: both are charts over the same days.
5. The Shiny log, the service account's log and the ban log are views of one record, **Everything done**.

## Dropped, and why

1. **Refresh**: pages change by themselves.
2. **The menu's tabs and the "More" tab inside a page**: replaced by the four places.
3. **The Service account's "left for you" list**: it was a second list of the same reports.
4. **Moderation's folded links** ("Looking for moderators or conversations?"): they explained where things were.
5. **"#section" links on Home's problems**: the problem opens in place.

No action that changes something in the game is dropped.
