# Discord bot

Reads the Discord server's #suggestions forum and its support tickets as they
happen, asks Claude what they are about, and shows the result on the owner's
dashboard. It never writes to players. Setting it up:
[discord-bot-setup.md](../discord-bot-setup.md).

Code: `server/src/services/discordBot/`, `server/src/controllers/admin/discordBot.ts`,
`server/src/config/DiscordBotConfig.ts`, `web/src/admin/discordBot.ts`,
`web/src/admin/suggestions.ts`. Tables: `discord_bot` (the switch),
`discord_suggestion`, `discord_suggestion_group`, `discord_ticket`,
`discord_ticket_critical`, `discord_idea_record`; a bug from a ticket is a
`bug_report` with `source = 'discord'`.

## How it works

1. **Live line.** One game server holds a Redis lease and keeps one connection
   to Discord (the Gateway). Discord pushes each event; nothing is polled.
   After a short break it carries on where it stopped. After a longer one, or
   a restart, it goes through the whole list once, archived posts included.
   The first start does the same, which is how the old suggestions get in.
2. **Waiting list.** What must be read is marked in Postgres, so a restart
   loses nothing. A ticket is read once it has been quiet for 2 minutes, at
   the latest 10 minutes after its first new message. A new suggestion is read
   after 1 minute.
3. **Claude** (`claude-opus-5-6`) answers in a fixed form: a kind or status
   from a list, plus short text. It has no tools and no secrets. Players' words
   are data in the question; the server checks each value.
4. **Dashboard.** Bugs join the bug reports, marked Discord. Other tickets get
   one line on the Discord bot page. Suggestions about the same idea share a
   line on the Suggestions page.

The game's release notes tell Claude what the game already has. "Already
exists" is shown only with a version the server finds in those notes.
Otherwise it says it is not sure. `cd server && bun run gen:game-notes`
rebuilds the notes from `docs/releases`, and the release dates from the git
tags; **run it with every release**.

The same question also gives the owner a likely cause, a repair and a draft
reply for the ticket (new-dashboard.md, "Cases that think along"). For that the
question holds the facts about the player's game, without names. The owner
copies the reply into Discord.

## Critical tickets

Critical means (owner, 29 Dec 2026): lost progress or Shiny, cannot sign in or
play, a bug that can be used to cheat, or many players with the same problem.

- Claude's answer names one of the first three or "no". The server believes it
  only when it fits the kind of ticket: a ban appeal is never critical. That a
  ticket calls itself urgent counts for nothing.
- **Many players** cannot be seen in one ticket. The bot does not guess it; the
  lead sets it.
- The owner gets **one** Telegram message per ticket: the bot's short title, the
  reason and the link. At most 10 messages an hour; the next tickets then share
  one. If Telegram fails, it is tried again. What the lead marks sends nothing.
- States: `open`, `solved`, `not_critical`, with a note and a time. Only the
  lead changes them. The bot marks a ticket once and never again, also when the
  player writes more; the ticket list then says that the player wrote again.
- The mark has its own row without the player. Closing or deleting the ticket
  leaves it open. A settled one goes after 180 days, an open one never.

`discord check` (service-account.md) is the question before a release. It says
"clear" only when the bot is on, connected and has seen every ticket.

## Whose ticket it is

The server looks for the player's game account: the one linked to their Discord
account, a name field of the ticket form, or "my username is ..." in their own
messages. It keeps the account number only when exactly one account fits. The
lead sees the name; Claude, Telegram and the logs never do. It goes with the
ticket's row, when the player deletes their messages, and with the account.

The lead can put a **finding** on a ticket (facts and proposed fix, plain text,
at most 1,500 characters). The dashboard shows it with the ticket. It goes at
the same times.

## Which suggestions were built

`discord_idea_record` has one row per idea since the beginning, for the team
only: the idea in one line, when it was first asked, counts, and what became of
it. No name and no Discord id. It stays when the posts are deleted.

| Outcome | When |
|---|---|
| built | tagged as in the game, and the version came after the first post |
| already there | the same, but the version is older than the first post |
| not planned, open | as tagged; no tag and not closed counts as open |
| unclear | closed without a tag, or in the game since an unknown version |

"Tagged as in the game" is **Already exists** or a tag like "Done"
(`isDoneTag`: done, implemented, added, released and the like). The bot sets
such a tag only when the owner presses it, and leaves a post that has one alone. The version is the one
Claude found in the release notes and the server checked.

Unclear is never counted as built. The lead settles those, and what the lead
sets the bot leaves alone. Discord also closes a post by itself when nobody
writes; the bot tells the two apart by the time that passed and lists the quiet
ones last.

## What it may do on Discord

`rest.ts` is the only file that calls Discord and holds the full list of
allowed calls: reads, and one write that takes nothing but a thread's tags and
its archived state. Anything else is refused before it is sent
(`rest.test.ts`). The write happens only when the owner clicks a tag. A post
Discord has archived is opened, tagged and archived again. A post that already
has a status tag is never changed.

## Settings

| Setting | |
|---|---|
| `DISCORD_BOT_TOKEN` | the bot's key (not `DISCORD_TOKEN`) |
| `ANTHROPIC_API_KEY` | shared with the bug report check |
| `DISCORD_BOT_GUILD_ID` | the server |
| `DISCORD_BOT_SUGGESTIONS_CHANNEL_ID` | the forum; empty: no suggestions |
| `DISCORD_BOT_TICKET_PARENT_IDS` | categories (a channel per ticket) or channels (a thread per ticket); empty: no tickets |
| `DISCORD_BOT_TICKET_IGNORE_IDS` | channels in there that are no tickets |
| `DISCORD_BOT_TEAM_IDS` | the team's accounts; the server owner always counts |

With a needed one missing nothing runs, and the dashboard says which. The
switch on the dashboard starts **off**.

## What leaves the server

To Claude: a post's title and text; a ticket's messages, up to 6 pictures and
facts about the player's game (list: service-account.md).
Removed first: email and IP addresses, sign-in codes and links, names of the
people in the conversation. Pictures go as they are. A name typed by someone
else cannot be recognised and stays.

Kept in the database: ids, dates, counts, titles, tags, Claude's short text,
and for a ticket the player's account number and the lead's finding.
Messages and pictures are not kept, except Claude's English of a ticket in
another language, which goes when the player deletes the words. A suggestion goes when its thread is
deleted, all but its record; tickets after 180 days, like bug reports. When a ticket is deleted its
row, link and picture notes go; a critical mark stays. **A bug keeps its short summary**, because
ticket tools delete tickets on closing and open bugs would vanish
(`KEEP_BUG_AFTER_TICKET_DELETED`). Deleting a player's account removes their
Discord id from their suggestions, and their account number and the finding
from their tickets.

## Money

$20 a month together with the bug report check. The most a call can cost is
reserved before it is sent and corrected after (`serviceAccount/budget.ts`).

**$5 of it is kept for tickets** (owner, 29 Dec 2026), so a critical one is still
spotted late in the month:

| Call | Refused when |
|---|---|
| Report from the game, suggestion | the two together would pass $15, or everything $20 |
| Ticket | everything would pass $20 |

- At $15 suggestions and reports wait for next month. Tickets go on, and the
  release check still knows about them.
- At $20 tickets wait too, and the release check says "cannot tell" as soon as
  one waits.
- The owner is told once a month of each on Telegram, when the bot meets it.
- A question never holds tickets and suggestions together.
- `service_usage.used_for` is `reports`, `discord` (suggestions) or `tickets`.
  Rows from before migration `20270216` say `discord` for tickets as well and
  count toward the $15.

Estimates, not measurements: tokens counted from the length of the questions, at
$4 per million in, $20 per million out, $0.20 per million read from cache.

| | Tokens | Cost |
|---|---|---|
| Old suggestions, 8 at a time | notes about 25,000, cached | about $0.013 a post |
| One new suggestion | 5,000 to 7,000 in, 700 out | up to $0.045 |
| One reading of a ticket, with facts, cause and draft | 4,500 to 6,500 in, 1,400 out | up to $0.055 |
| The player's words in English, only for another language | 150 in, up to 750 out | up to $0.016 more |
| One bug report from the game, the same | 2,500 to 3,500 in, 1,200 out | up to $0.04 |
| One picture | at most 4,784 in | at most $0.019 |

300 old suggestions: about $4, once.

The critical mark adds about 250 tokens in and 10 out to each reading of a
ticket, about $0.0012: at 400 daily players some $0.15 a month, at 4,000 $1.60.
The records add no question.

## Load

The volumes are assumptions; the real ones are unknown until it runs.

| Daily players | Game reports a day | Tickets a day | Suggestions a day | Claude a month | $20 would last |
|---|---|---|---|---|---|
| 400 | 4 | 3 | 2 | about $16 | the month |
| 4,000 | 40 | 30 | 20 | about $160 | about 4 days |
| 40,000 | 400 | 300 | 200 | about $1,600 | about 9 hours |

The ticket figure counts 1.5 readings and half a picture each. The server's work
stays small at every size: one connection, one question at a time, a queue of
at most 1,000 events (past that it drops them and lists once). **The money does
not scale:** from roughly 500 daily players on, $20 runs out before the month does and
the rest waits: no causes, drafts or critical marks from Claude, while the
facts, repairs, grouping by the server and replies go on. The release check then
says "cannot tell". Then raise the limit or read less.

## When something fails

| What | Then |
|---|---|
| Discord unreachable | tries again with growing pauses, then catches up |
| Key refused, or message content not allowed | stops, says why on the dashboard and once on Telegram |
| #suggestions is not a forum, a tag is missing, a channel is hidden | says so on the dashboard; the rest runs |
| Claude busy | 1, 5, 15, then 60 minutes between tries |
| Claude refuses the key | tries hourly; the dashboard says so |
| An answer cannot be used | 3 tries, then shown as not read, with the link |
| Telegram does not take a critical ticket's message | 1, 5, 15, then 60 minutes between tries |
| The server holding the line dies | another takes over within about 45 seconds |
| A fault in the bot | caught and logged; the game does not notice |

## Checked only against a pretend Discord

`server/src/testing/fakeDiscord.ts` stands in for Discord in the tests. Still to
see with the real one: how the ticket tool lays out its tickets and closes
them, the permissions, how good Claude's answers are, what the ticket form's
name field is called, and whether a post closed by hand can be told from one
that went quiet.
