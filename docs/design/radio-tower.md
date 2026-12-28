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
- 5, 10 or 20 messages a day (10 at first), counted by the player's own day: it ends at their
  midnight, fixed when its first message is counted. A new time zone counts from the next day on, so changing it
  never gives a second day's messages. The last 2, 3 or 5 are kept for
  attacks, unless the player has attack alerts off.
- Quiet hours, off at first (23:00 to 08:00 when switched on), in the player's own time zone.
- One switch turns everything off. The choices are kept.

## How an alert travels

```
something happens -> memory -> bym.radio_alert -> (joined, checked) -> bym.radio_message -> (checked again) -> Discord
```

1. **An alert is noted, after the thing itself is saved.** The game only puts a line in the server's memory
   (`signal.ts`): no database, no waiting, nothing that can fail. So an attack, a mail or a friend request can
   neither be undone nor held up by the Radio Tower.
   - An attack's line is the id of its in-game notice. The background worker reads the notice once it is
     committed and makes the alert from it; an attack that was rolled back has no notice and gives none.
     `radio_noted` keeps the ids already read, for two hours, so each is told once.
   - A server that starts looks once for attack notices of the last half hour nobody read (by
     `message.created_at`). Mail and friend news still in memory when a server stops is lost; the bell has it.
   - At most 10,000 lines wait in memory. An alert is made only while the tower is on, tested and wants that kind.
2. **Finished jobs are found without polling.** `radio_tower.look_at` is the one stored time at which a
   player's yards must be looked at next. The server sleeps until the nearest one. A look reads the yards
   (`fromLegacy`, `yardAsOf`), notes what ended since `told_to`, and stores the new `told_to` and the next
   `look_at` in the same transaction, so a job is told once even if the server stops half way. A look never
   writes to a yard, pays points or finishes anything.
   - While the player is in the game the look only moves `told_to` to now and comes back in 5 minutes, so
     the first look after they leave is at most 5 minutes later. Nobody is looked at who has not asked for
     building, monster, Protection or event alerts.
   - A player heard from after 75 seconds or more away has come back, however short the visit: a look is stored for 5
     minutes later. One asked for while another look runs is not lost (`look_rev`).
   - After an attack on a main yard its owner is looked at, if they want Protection alerts: the attack may have
     given Protection. This does not need attack alerts to be on.
   - The events calendar is read again every 6 hours for a player who wants event alerts.
   - Looks at one player are at least a minute apart, and 10 minutes for a player who owns more than 200
     outposts, working or not, because the message waits up to 30 minutes anyway.
   - An outpost is read through its `mapdata` slice (it holds every building with a countdown), and only
     outposts with a countdown leave the database.
3. **Alerts are joined.** The first attack is due at once. After it, everything waits until 30 minutes after
   that message. Buildings, mail and the rest wait 30 minutes from the first of them. When something is due
   everything waiting goes into the one message. Then, in this order: seen in the game already → dropped;
   in the game now → waits a minute and is asked again; quiet hours → waits until they end; daily limit
   reached → dropped (the bell in the game still has it).
4. **The message is sent** from `radio_message` in the background, then deleted. It keeps its alerts, not a
   finished text. Right before every try, under the player's lock and after the pacing, all of it is checked again:
   - the message still exists, and is for the Discord account that is connected now and passed the test;
   - the dashboard's switch, the player's switch, and that alerts are not paused;
   - whether they are away, what they saw in the game, quiet hours, the kinds they want and the daily limit.

   The text is written from what is left. Quiet hours that began meanwhile, or a player who just came back, turn
   the message into waiting alerts again. Disconnecting Discord and forgetting its chat, alerts and messages are
   one transaction, so nothing can reach an account that has moved on, except a call already on its way.

A message takes its place in the day when it goes out, not when it was made, and gives it back if it surely never
arrived. If it may have arrived it counts. The 30 minutes after an attack run from its arrival.

## Sending

Rules from Discord's documentation (read 28 Dec 2026: Rate Limits, Create DM, Create Message, error codes):

| Rule | What we do |
| --- | --- |
| 50 calls a second for the whole bot | At most 20 a second, 6 at a time |
| Limits may change: read the headers | `Retry-After` obeyed; a global one stops every call; a used-up bucket for opening chats rests until its reset |
| Opening many private chats quickly can get a bot limited or blocked | One new chat every 2 seconds; its channel is kept, so each is opened once; error 40003 rests it 10 minutes |
| A private message should follow something the user did | Opt-in only. The first message is the test one, sent when the player connects or switches on. No alert goes out before it has arrived. It is tried for up to 10 minutes. Ten an hour at most, however they are asked for; one still on its way is kept |
| 10,000 answers of 401, 403 or 429 in 10 minutes block our address | One 401 stops everything for an hour. 50 such answers in 10 minutes stop it for 30 minutes |
| `enforce_nonce` | Every message has its own nonce, so a repeat within 2 minutes cannot arrive twice |

- Every call has a 10-second limit.
- Surely not sent (429, 503, no connection): tried again after 15 s, 1, 4, 10 and 10 minutes, then dropped.
- Perhaps sent (timeout, 500, 502, 504, the server stopped half way): tried again only within 2 minutes of the
  first such try, where the nonce protects it, whatever Discord answers in between. If the next try would be later
  than that it is dropped: better one lost than one sent twice.
- Three failures in a row rest the sender for 1 minute, then 2, 4, up to 10, with one try each time.
- Every alert has one end, fixed when it is noted: two hours after its 30 minutes, or two hours after the quiet
  hours that hold it. No wait moves it. Old ones are deleted at every pass, also while Discord is down.
- At most 100 alerts of a kind wait for one player: older ones go, and the message then says "at least 100".
- The worker goes through a backlog in rounds of 50 players and 12 messages, attacks first, and reads the
  dashboard's switch before every round. While more messages wait than a round sends, no more are made. After a break
  each player gets at most one message, at the usual pace, so nothing comes in a burst.

## When something is wrong

| Case | What happens |
| --- | --- |
| The player blocked the bot or shut off private messages (50007, still in the server) | Alerts pause. The window says so, with "Send a test message" to start again |
| The player left our Discord server (50278, or 50007 and not a member) | Alerts pause. The window says so, with "Connect again" |
| Another 403, or the bot is not in the server | Our problem, not the player's: nobody is paused, it counts towards the stop, and the log says so |
| The player disconnects Discord | Alerts go off; the chat's number and waiting alerts are deleted, the choices kept |
| The player connects another Discord account | Off until a test message has reached that account |
| Connect Discord or `RADIO_TOWER` is switched off | Nothing is noted, looked at or sent. The window says it is off. Two things go on, on purpose: towers stay in their yards (see "Old towers"), and disconnecting Discord or deleting the account still deletes the player's alerts, messages and chat |
| The server restarts | It goes on where it was. Attack notices of the last half hour that nobody read are read now; mail and friend news of the last second may be lost |
| The account is deleted | Settings, waiting alerts and unsent messages go with it |

## Old towers

The game used to take every Radio Tower down and refund it (`migrateYard`). It no longer does, flag on or off,
or a switch turned off for a day would take players' towers. A tower still in an old yard simply stays and works.
Old "The Radio Tower is gone" notices in the bell still show.

## What is stored

- `radio_tower`: one row per player who opened the window and changed something: the choices, time zone, the
  Discord account and chat it was tested with, why it is paused, today's count and
  when that day ends, the last hour's test messages, `look_at`, `told_to`, and when their alerts are due.
- `radio_alert`: what waits to be told. Usually under 30 minutes.
- `radio_message`: what is being sent, and to which Discord account. Usually under a second.
- `radio_noted`: ids of attack notices already read, two hours.

Message texts hold names of players and buildings, never the subject or text of a mail. Names are escaped, and
`allowed_mentions` is empty.

## Cost

Measured on 28 Dec 2026 by `server/src/scripts/radio-load.ts` on a development PC, much faster than the live server.
Count on two to four times as much there.

| Step | Time | Of it in the game server |
|---|---|---|
| Telling the worker of an attack (in the attack's own request, memory only) | under 0.01 ms | under 0.01 ms |
| Making an alert of it, in the background | 6.5 ms | 1.8 ms |
| Making and sending a message (without the network) | 5.9 ms | 2.1 ms |
| Looking at a main yard of 180 buildings | 4.3 ms | 1.2 ms |
| Looking at a player with 1,600 outposts, a job on each | 16 to 20 ms | 7 to 12 ms |
| Finding the next thing due, with 400, 4,000 or 40,000 towers | 0.5 ms | 0.2 to 0.4 ms |
| Finding the next 50 players due, with news waiting for 40,000 | 0.7 ms | 0.2 ms |
| Deleting 40,000 players' news once it is too old | 0.5 s in all | 0.1 s |

The settings table is 0.1 MB for 400 players, 1.1 MB for 4,000 and 11 MB for 40,000.
Alerts and messages are deleted once sent or dropped, so their tables hold two and a half hours of news at most, or one quiet night,
and never more than 100 of a kind for one player.

If every daily player had a tower, with today's rate of one attack a day each, 20 looks and 10 messages:

| Daily players | Messages a day | Calls to Discord, average | Of one processor, this PC |
|---|---|---|---|
| 400 | 4,000 | 0.05 a second | under 0.1% |
| 4,000 | 40,000 | 0.5 a second | 0.7% |
| 40,000 | 400,000 | 4.6 a second (we stop at 20) | 7% |

A player with nothing under way and away costs nothing: no look is stored for them.
A ping from the game costs one write to memory. Coming back after 75 seconds or more costs one update of one row.
