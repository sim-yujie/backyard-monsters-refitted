# Service account

An automatic helper for the live game. It has two parts:

1. **The bug report check**: about a minute after a bug report comes in the
   game server asks Claude for a likely cause, a repair and a draft reply
   (new-dashboard.md, "Cases that think along"). It suggests; it never acts.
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
| Check changes a report or replies | no | no | no |
| Key: read the cases the owner handed over | no | yes | yes |
| Key: a finding on such a case, giving it back | no | no | yes |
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
  switched on, is at most 3 days old, and nobody has dealt with it.
- It sorts the report and leaves a suggestion for the owner on `/desk`. It
  changes no status, writes no note and sends no reply, in any switch position
  (owner, 29 Dec 2026: nothing reaches a player without their press). Before,
  On let it do all three.
- A player's reports are asked about at most 6 times a day by themselves; the
  owner can ask 3 more times per case (`config/CaseConfig.ts`).
- New reports wake it. Nothing polls. What waits is in `bym.desk_case`, so a
  restart loses nothing.

Reports that came from a Discord ticket (`source = 'discord'`) are skipped by the
check, and the key's `reply` and `fixed` refuse them (`fromDiscord`).

Each question is claimed for 10 minutes and tried at most 3 times; a claim left
by a crash lapses. `service_reply` allows the key each reply once per report.

## The $20 limit

One limit for this check and the Discord bot (`discord-bot.md`) together (owner,
26 Dec 2026; $10 for the check alone before).

Before each call the server reserves the most it could cost; if that would
pass $20 for the calendar month (UTC), or $15 for reports and suggestions
together (the other $5 is kept for Discord tickets, `discord-bot.md` "Money"),
the call is not made and questions wait for the next month. After the call the reservation becomes the real cost.
Retries count. A call that timed out keeps its whole reservation, because it
may have been billed. With nothing new there is no call. Prices are in
`server/src/config/ServiceAccountConfig.ts`: change them if the model or its
price changes. The Claude Console's own spend limit is the second guard (setup
step 1).

## What leaves the server

Sent to Anthropic, for each new report: the player's words, game version, the
screen they were on, the last game errors, whether there is a picture, the
messages with the team about it, and the facts the server gathered: device,
stuck and running jobs, storage and Housing room, Shiny held and given,
repairs, recent attacks (the other side only as "another player"), a chat
pause or ban without its reason, and matching release notes. Also the first
words of up to 6 other open cases, and the repairs that apply. The picture
goes only when Claude cannot sort the report without it. A picture may show
player names or chat.

Never sent: email address, IP address (or its hash), player number, username,
the owner's notes. Email addresses, IP addresses, login codes and the names of
everyone the server knows is in the case are blanked in every text first. What
a player types about somebody else can still be in their words.

Report text is untrusted. Claude gets no tools and no secrets and can only fill
in a fixed form. The server checks every value: a fact or a repair counts only
by a number the server gave out. So the worst a crafted report can do is
suggest something wrong, which the owner reads first. The model needs Anthropic's 30-day data retention.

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
| `GET cases`, `GET cases/:key` | the cases the owner handed over, with their facts |
| `POST cases/:key/finding` | `{ finding }` |
| `POST cases/:key/back` | `{ result: "fix_ready" \| "not_a_fault" \| "need_info" \| "other", note }` |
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

The `known` reply is used only by hand.

## The lead's commands for handed cases

Only cases the owner handed over can be read. The key still cannot repair,
write its own words to a player or mark a report as critical.

```bash
$SA cases
$SA cases show report-12
$SA cases finding report-12 --file <file>      # or --text "...", or --clear
$SA cases back report-12 --result fix-ready --note "Fixed, goes out with 13.13."
```

Results: `fix-ready`, `not-a-fault`, `need-info`, `other`.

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