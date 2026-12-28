# The Radio Tower: alerts on Discord

The original game's Radio Tower (building 113) sent emails. Here it sends the player's Discord a private
message, from the bot of "Connect Discord" (`services/discordLink/`). Code: `server/src/services/radio/`,
`web/src/ui/radio/`. Off unless `RADIO_TOWER=on`, and unavailable while Connect Discord is off.

## What the player gets

- One tower per main yard: 2,000 Twigs, Pebbles and Putty, 5 minutes, Town Hall 2. It cannot be recycled.
  Damaged or destroyed, it goes on sending. A tap opens its window; while it is
  damaged or being repaired, a tap opens its card, which has Repair and a "Discord alerts" button.
- Alerts only while the game is closed or hidden.
- On at first: attacks, private messages, buildings done. Off at first: friends, monsters and champion,
  Protection running out, events.
- 5, 10 or 20 messages a day (10 at first), counted by the player's own day. The last 2, 3 or 5 are kept for
  attacks, unless the player has attack alerts off.
- Quiet hours, off at first (23:00 to 08:00 when switched on), in the player's own time zone.
- One switch turns everything off. The choices are kept.

## How an alert travels

```
something happens -> bym.radio_alert -> (joined, checked) -> bym.radio_message -> Discord
```

1. **An alert is noted.** An attack notice, a mail or a friend notice adds one row to `radio_alert`, by one
   `INSERT ... SELECT` that adds nothing unless the player's tower is on, tested and wants that kind. An
   attack's row is written in the landing's own transaction, so it exists exactly when the battle landed.
   No lock is taken and nothing waits for Discord.
2. **Finished jobs are found without polling.** `radio_tower.look_at` is the one stored time at which a
   player's yards must be looked at next. The server sleeps until the nearest one. A look reads the yards
   (`fromLegacy`, `yardAsOf`), notes what ended since `told_to`, and stores the new `told_to` and the next
   `look_at` in the same transaction, so a job is told once even if the server stops half way. A look never
   writes to a yard, pays points or finishes anything.
   - While the player is in the game the look only moves `told_to` to now and comes back in 5 minutes, so
     the first look after they leave is at most 5 minutes later. Nobody is looked at who has not asked for
     building, monster, Protection or event alerts.
   - The events calendar is read again every 6 hours for a player who wants event alerts.
   - Looks at one player are at least a minute apart, and 10 minutes for a player with more than 200
     outposts, because the message waits up to 30 minutes anyway.
   - An outpost is read through its `mapdata` slice (it holds every building with a countdown), and only
     outposts with a countdown leave the database.
3. **Alerts are joined.** The first attack is due at once. After it, everything waits until 30 minutes after
   that message. Buildings, mail and the rest wait 30 minutes from the first of them. When something is due
   everything waiting goes into the one message. Then, in this order: seen in the game already → dropped;
   in the game now → waits a minute and is asked again; quiet hours → waits until they end; daily limit
   reached → dropped (the bell in the game still has it).
4. **The message is sent** from `radio_message` in the background, then deleted.

## Sending

Rules from Discord's documentation (read 28 Dec 2026: Rate Limits, Create DM, Create Message, error codes):

| Rule | What we do |
| --- | --- |
| 50 calls a second for the whole bot | At most 20 a second, 6 at a time |
| Limits may change: read the headers | `Retry-After` obeyed; a global one stops every call; a used-up bucket for opening chats rests until its reset |
| Opening many private chats quickly can get a bot limited or blocked | One new chat every 2 seconds; its channel is kept, so each is opened once; error 40003 rests it 10 minutes |
| A private message should follow something the user did | Opt-in only. The first message is the test one, sent when the player connects or switches on. No alert goes out before it has arrived. It is tried for up to 10 minutes |
| 10,000 answers of 401, 403 or 429 in 10 minutes block our address | One 401 stops everything for an hour. 50 such answers in 10 minutes stop it for 30 minutes |
| `enforce_nonce` | Every message has its own nonce, so a repeat within 2 minutes cannot arrive twice |

- Every call has a 10-second limit.
- Surely not sent (429, 503, no connection): tried again after 15 s, 1, 4, 10 and 10 minutes, then dropped.
- Perhaps sent (timeout, 500, 502, 504, the server stopped half way): tried again only within 2 minutes of the
  first try, where the nonce protects it. After that it is dropped: better one lost than one sent twice.
- Three failures in a row rest the sender for 1 minute, then 2, 4, up to 10, with one try each time.
- Two hours late is too late: messages and waiting alerts are dropped. After a break each player gets at most one
  message, at the usual pace, so nothing comes in a burst.

## When something is wrong

| Case | What happens |
| --- | --- |
| The player blocked the bot or shut off private messages (50007, still in the server) | Alerts pause. The window says so, with "Send a test message" to start again |
| The player left our Discord server (50278, or 50007 and not a member) | Alerts pause. The window says so, with "Connect again" |
| Another 403, or the bot is not in the server | Our problem, not the player's: nobody is paused, it counts towards the stop, and the log says so |
| The player disconnects Discord | Alerts go off; the chat's number and waiting alerts are deleted, the choices kept |
| The player connects another Discord account | Off until a test message has reached that account |
| Connect Discord or `RADIO_TOWER` is switched off | Nothing is noted, looked at or sent. Towers stay. The window says it is off |
| The server restarts | Everything is stored: it goes on where it was |
| The account is deleted | Settings, waiting alerts and unsent messages go with it |

## Old towers

The game used to take every Radio Tower down and refund it (`migrateYard`). It no longer does, flag on or off,
or a switch turned off for a day would take players' towers. A tower still in an old yard simply stays and works.
Old "The Radio Tower is gone" notices in the bell still show.

## What is stored

- `radio_tower`: one row per player who opened the window and changed something: the choices, time zone, the
  Discord account and chat it was tested with, why it is paused, today's count, `look_at`, `told_to`.
- `radio_alert`: what waits to be told. Usually under 30 minutes.
- `radio_message`: what is being sent. Usually under a second.

Message texts hold names of players and buildings, never the subject or text of a mail. Names are escaped, and
`allowed_mentions` is empty.

## Cost

Measured on 28 Dec 2026 by `server/src/scripts/radio-load.ts` on a development PC, much faster than the live server.
Count on two to four times as much there.

| Step | Time | Of it in the game server |
|---|---|---|
| Noting an attack (one insert, in the attack's own transaction) | 2.3 ms | 0.3 ms |
| Making and sending a message (without the network) | 5.6 ms | 1.9 ms |
| Looking at a main yard of 180 buildings | 2.9 ms | 1.0 ms |
| Looking at a player with 1,600 outposts, a job on each | 17 to 46 ms | 15 to 43 ms |
| Finding the next thing due, with 400, 4,000 or 40,000 towers | 0.7 ms | 0.3 to 0.6 ms |

The settings table is 0.1 MB for 400 players, 1 MB for 4,000 and 10 MB for 40,000.
Alerts and messages are deleted once sent or dropped, so their tables hold two hours of news at most, or one quiet night.

If every daily player had a tower, with today's rate of one attack a day each, 20 looks and 10 messages:

| Daily players | Messages a day | Calls to Discord, average | Of one processor, this PC |
|---|---|---|---|
| 400 | 4,000 | 0.05 a second | under 0.1% |
| 4,000 | 40,000 | 0.5 a second | 0.6% |
| 40,000 | 400,000 | 4.6 a second (we stop at 20) | 6% |

A player with nothing under way and away costs nothing: no look is stored for them.
A ping from the game costs one write to memory. Coming back after five minutes costs one update of one row.
