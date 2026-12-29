# Service account

An automatic helper for the live game. It has two parts:

1. **The bug report check**: every 3 hours the game server sorts new bug
   reports with the Claude API.
2. **The limited key**: lets the release script turn maintenance on and off,
   and tell players that their report is fixed; and gives the lead what the
   Discord bot found.

The owner sees both on the dashboard (Player support, Service account) and
switches them there: **Off** (as it ships), **Suggest only**, **On**.

It is not a player account. It cannot sign in to the game or the dashboard and
is not in `ADMIN_USER_IDS`. In ticket history it is account `-2`; players see
its replies and maintenance from "The game team". Code:
`server/src/services/serviceAccount/`, `server/src/controllers/service/`,
`web/src/admin/serviceAccount.ts`.

## What each switch position allows

| | Off | Suggest only | On |
|---|---|---|---|
| Check reads new reports | no | yes | yes |
| Check changes a report or replies | no | no | yes |
| Key: read reports | no | yes | yes |
| Key: status, note, reply, fixed | no | no | yes |
| Key: read tickets, ideas and records; the release check | no | yes | yes |
| Key: a ticket's critical state and finding, a record | no | no | yes |
| Key: maintenance on | no | yes | yes |
| Key: maintenance off, and the state | yes | yes | yes |

Maintenance **off** works while the switch is off on purpose: otherwise
switching off in the middle of a release would leave players locked out. The
key only changes maintenance it started itself. It never touches the owner's,
and the owner can always end the key's from the dashboard.

The switch is read under a lock inside each action's own transaction, so once
Off is saved nothing more happens, even in a check that is half way.

## The check

- It reads a report only if it came in after the service account was first
  switched on, is at most 3 days old, and nobody touched it: status New, never
  changed, no notes, no messages.
- It may set **Working**, add a note, and send one approved standard reply.
  It never sets Fixed or Won't fix and never sends the "fixed" reply.
- These always stay New and wait for the owner, whatever Claude advises:
  account (sign-in, ban, lost progress), purchases and Shiny, another player,
  angry or abusive, other. The server decides this from the category
  (`rules.ts`), not the prompt. So does anything Claude is not sure about, any
  answer whose parts do not fit together, and any report that needs a reply the
  owner has not approved.
- A player gets at most one automatic reply in 24 hours. A signed-out report
  gets none.
- At most 20 reports and 10 replies in a check; the rest wait for the next.
- What it suggested in Suggest only is never carried out later. Those reports
  are the owner's to handle.

Reports that came from a Discord ticket (`source = 'discord'`) are skipped by the
check, and the key's `reply` and `fixed` refuse them (`fromDiscord`).

Each report is handled once. It is claimed in `service_triage` for 15 minutes;
a claim left by a crash lapses. Status, note, reply, log line and the "done"
mark are saved in one transaction with the report's row locked, after checking
again that the owner has not touched it. `service_reply` allows each reply once
per report.

## The $20 limit

One limit for this check and the Discord bot (`discord-bot.md`) together (owner,
26 Dec 2026; $10 for the check alone before).

Before each call the server reserves the most it could cost; if that would
pass $20 for the calendar month (UTC), the call is not made and checks wait
for the next month. After the call the reservation becomes the real cost.
Retries count. A call that timed out keeps its whole reservation, because it
may have been billed. With nothing new there is no call. Prices are in
`server/src/config/ServiceAccountConfig.ts`: change them if the model or its
price changes. The Claude Console's own spend limit is the second guard (setup
step 1).

## What leaves the server

Sent to Anthropic, for each new report: the player's words, game version, the
screen they were on, phone or computer, browser and system type, the last game
errors, and whether there is a picture. The picture (the player's own, or
else the screenshot) goes only when Claude cannot sort the report without it.
A picture may show player names or chat.

Never sent: email address, IP address (or its hash), player number, username,
other reports, the owner's notes, earlier messages. Email addresses, IP
addresses, login codes and the player's own username (of 3 letters or more) are
blanked in the text first (`reportForClaude` in `claudeTriage.ts`). What a player types about somebody
else can still be in their words.

Report text is untrusted. Claude gets no tools and no secrets and can only fill
in a fixed form (category, reply name, status, sure, a short note). So the
worst a crafted report can do is pick a wrong approved reply, for its own
sender. The model needs Anthropic's 30-day data retention.

**Privacy page:** `web/privacy.html` names Anthropic from patch 13.4 on
(section 3). It must be live before the check is first switched to Suggest only,
because that already sends reports.

## The key

`x-service-key` header, on `/api/:apiVersion/service/...` only:

| Route | Body |
|---|---|
| `GET state` | |
| `GET bugreports`, `GET bugreports/:id`, `.../screenshot`, `.../picture` | |
| `POST bugreports/:id/ticket` | `{ status?: "new" \| "working" \| "wontfix", note? }` |
| `POST bugreports/:id/reply` | `{ reply: "looking" \| "info" \| "known" \| "idea" }` |
| `POST bugreports/:id/fixed` | `{}`: status Fixed and the "fixed" reply together |
| `POST maintenance` | `{ action: "on", message, backAt, minutes }` or `{ action: "off" }` |
| `GET discord/release-check` | |
| `GET discord/tickets?since=` | |
| `POST discord/tickets/:id/critical` | `{ state: "open" \| "solved" \| "not_critical", reason?, note? }`; a note is needed to unblock |
| `POST discord/tickets/:id/finding` | `{ finding }`: plain text for the owner, at most 1,500 characters |
| `GET discord/ideas`, `GET discord/records`, `GET discord/records/summary` | |
| `POST discord/records/:id` | `{ set: "in_game" \| "open" \| "not_doing" \| "auto", version?, on?, note? }` |

The key reaches nothing on Discord: it cannot set a tag (the owner does that on
the dashboard), write to a player or switch the bot. A Discord ticket's answer
is the only one with a player in it: their game name and account number, so the
lead can find the yard. Each change is one transaction with its log line.

Anything else, and any address with a wrong key, answers the plain 404. Bug report
answers leave out the player's name, number and email. The server knows only
the key's SHA-256, compares it in constant time, allows 60 requests a minute
and never logs the key.

The key adds to the owner's notes and never replaces them; it cannot change a
status the owner chose, except Working to Fixed.

## Set up (owner)

1. In the Claude Console make a separate workspace for the game, set its
   monthly spend limit to $20
   ([how](https://platform.claude.com/docs/en/manage-claude/workspaces#setting-workspace-limits)),
   and create an API key in it.
2. On this PC, make the limited key in a folder outside the repository:
   `bun server/src/scripts/service-account.ts new-key <file>`. It saves the key
   in the file and prints a `SERVICE_ACCOUNT_KEY_SHA256=...` line.
3. On the game server open `server/production.env` in an editor and fill in
   `ANTHROPIC_API_KEY` and `SERVICE_ACCOUNT_KEY_SHA256`. Do not use
   `release.sh --env`: it prints the values.
4. Restart the game server (any release does it).
5. Put the privacy line live, then choose **Suggest only** on the dashboard.
   After a good week, and once the replies are approved, choose **On**.

**Change the limited key:** repeat steps 2 to 4; the old key stops at the
restart. **Take it away:** empty `SERVICE_ACCOUNT_KEY_SHA256` and restart, or
choose Off at once. **Claude key:** delete it in the Console (works at once),
then replace or empty `ANTHROPIC_API_KEY` and restart. With both empty the game
runs as normal.

## Replies and known problems

`replies.ts` holds the five replies: `looking`, `info`, `known`, `fixed`,
`idea`. The owner approved all five on 22 Dec 2026.
To change one, put the owner's newly approved words in `text` (at most 580 characters)
and set `approved: true`, in a commit that goes through a normal release.

`knownIssues.ts` lists the problems the `known` reply may be used for. It is
empty, so that reply is not used until a problem is added.

## The lead's Discord commands

`$SA` as in the next section. What the bot found: discord-bot.md.

```bash
$SA discord tickets --since 10h
$SA discord critical <ticket id> open --reason many-players
$SA discord critical <ticket id> solved --note "Fixed in 13.12."
$SA discord finding <ticket id> --file <file>
$SA discord ideas
$SA discord built --show unclear
$SA discord built set <record id> in-game --version 13.4
$SA discord summary
$SA discord check
```

`discord check` has its own exit codes: **0** no critical ticket is open,
**3** at least one is (each is named), **4** it cannot be said: the server does
not answer, the service account or the bot is off, not connected or not set up,
or a ticket is not read yet. Take any other code as 4.

## In the release script

The client needs only Bun, no packages. It reads the key from a file, never
from the command line:

```bash
export SERVICE_ACCOUNT_URL="https://<the game's API address>"
export SERVICE_ACCOUNT_KEY_FILE="<the key file>"
SA="bun $REL/server/src/scripts/service-account.ts"

# before the server is rebuilt: 10-minute countdown, returns when players are out
$SA maintenance on --minutes 10 --message "$MESSAGE" --back-at "$BACK_AT" --wait

# after every live check has passed
$SA maintenance off

# separately, by hand, once the patch is confirmed live
$SA fixed 123 124
```

`--wait` waits through a short loss of contact. A failure ends with code 1, so
the script stops; if that happens after "on", maintenance stays on until
`maintenance off` or the dashboard. The release that first brings the service
account cannot use it: the server does not know the key yet.

## Tests

`triage.test.ts`, `client.test.ts` and `serviceRoutes.test.ts` need nothing.
`serviceRoutes.test.ts` tries the key on every real route of the app.
`serviceAccount.db.test.ts` and `discordKey.db.test.ts` (the lead's commands, over
HTTP) need `DASHBOARD_TEST_DB` (a throwaway database).
All use a pretend Claude.

## Before Suggest only

The privacy page with Anthropic in its list must be live before choosing
**Suggest only**, which already sends reports to Anthropic. The website's
changelog for patch 13.4 announces it; no in-game notice (owner, 26 Dec 2026).