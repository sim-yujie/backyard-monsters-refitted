# Discord bot

Reads the Discord server's #suggestions forum and its support tickets as they
happen, asks Claude what they are about, and shows the result on the owner's
dashboard. It never writes to players. Setting it up:
[discord-bot-setup.md](../discord-bot-setup.md).

Code: `server/src/services/discordBot/`, `server/src/controllers/admin/discordBot.ts`,
`server/src/config/DiscordBotConfig.ts`, `web/src/admin/discordBot.ts`,
`web/src/admin/suggestions.ts`. Tables: `discord_bot` (the switch),
`discord_suggestion`, `discord_suggestion_group`, `discord_ticket`; a bug from
a ticket is a `bug_report` with `source = 'discord'`.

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
rebuilds the notes from `docs/releases`; **run it with every release**.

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

To Claude: a post's title and text; a ticket's messages and up to 6 pictures.
Removed first: email and IP addresses, sign-in codes and links, names of the
people in the conversation. Pictures go as they are. A name typed by someone
else cannot be recognised and stays.

Kept in the database: ids, dates, counts, titles, tags and Claude's short text.
Messages and pictures are not kept. A suggestion goes when its thread is
deleted; tickets after 180 days, like bug reports. When a ticket is deleted its
row, link and picture notes go. **A bug keeps its short summary**, because
ticket tools delete tickets on closing and open bugs would vanish
(`KEEP_BUG_AFTER_TICKET_DELETED`). Deleting a player's account removes their
Discord id from their suggestions.

## Money

$20 a month together with the bug report check. The most a call can cost is
reserved before it is sent and corrected after. At the limit it stops, keeps
everything waiting, tells the owner once on Telegram and goes on next month.

Estimates, not measurements: tokens counted from the length of the questions, at
$4 per million in, $20 per million out, $0.20 per million read from cache.

| | Tokens | Cost |
|---|---|---|
| Old suggestions, 8 at a time | notes about 25,000, cached | about $0.013 a post |
| One new suggestion | 5,000 to 7,000 in, 700 out | up to $0.045 |
| One reading of a ticket | 3,000 to 5,000 in, 900 out | up to $0.04 |
| One picture | at most 4,784 in | at most $0.019 |

300 old suggestions: about $4, once.

## Load

The volumes are assumptions; the real ones are unknown until it runs.

| Daily players | Tickets a day | Suggestions a day | Claude a month | Database writes |
|---|---|---|---|---|
| 400 | 3 | 2 | about $9 | under 1 a minute |
| 4,000 | 30 | 20 | about $90 | a few a minute |
| 40,000 | 300 | 200 | about $900 | under 1 a second |

The ticket figure counts 1.5 readings and half a picture each. The server's work
stays small at every size: one connection, one question at a time, a queue of
at most 1,000 events (past that it drops them and lists once). **The money does
not scale:** from roughly 900 daily players on, $20 runs out before the month does and
the rest waits. Then raise the limit or read less.

## When something fails

| What | Then |
|---|---|
| Discord unreachable | tries again with growing pauses, then catches up |
| Key refused, or message content not allowed | stops, says why on the dashboard and once on Telegram |
| #suggestions is not a forum, a tag is missing, a channel is hidden | says so on the dashboard; the rest runs |
| Claude busy | 1, 5, 15, then 60 minutes between tries |
| Claude refuses the key | tries hourly; the dashboard says so |
| An answer cannot be used | 3 tries, then shown as not read, with the link |
| The server holding the line dies | another takes over within about 45 seconds |
| A fault in the bot | caught and logged; the game does not notice |

## Checked only against a pretend Discord

`server/src/testing/fakeDiscord.ts` stands in for Discord in the tests. Still to
see with the real one: how the ticket tool lays out its tickets and closes
them, the permissions, and how good Claude's answers are.
