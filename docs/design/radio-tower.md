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
something happens -> memory -> bym.radio_alert -> (joined, checked) -> (checked again, under a lock) -> Discord
```

1. **An alert is noted, after the thing itself is saved.** The game only puts a line in the server's memory
   (`signal.ts`): no database, no waiting, nothing that can fail. So an attack, a mail or a friend request can
   neither be undone nor held up by the Radio Tower.
   - An attack's line is the id of its in-game notice. The background worker reads the notice once it is
     committed and makes the alert from it; an attack that was rolled back has no notice and gives none.
     `radio_noted` keeps the ids already read, for two hours, so each is told once.
   - Jobs that somebody else's request finished in a yard (an attack's start, a takeover, a raid) come the same way:
     `tellFinished` writes them to the bell in the transaction that pays them, and signals that notice's id. Without
     this they would be lost, because the look of step 2 finds a job only until its yard is next written. What the
     player's own request finished is shown by its answer, which counts as a sign of their game.
   - A server that starts goes once through all attack notices and notices of finished jobs written in the half hour
     before its start (`created_at`), 200 at a time, and notes those nobody read. Mail and friend news still in memory when a server stops is lost; the bell has it.
   - At most 10,000 lines wait in memory; the worker, not the attack, logs how many found no room. News that waited
     too long there has no fresh life: its end counts from when it happened. An alert is made only while the tower is on, tested and wants that kind.
2. **Finished jobs are found without polling.** `radio_tower.look_at` is the one stored time at which a
   player's yards must be looked at next. The server sleeps until the nearest one. A look reads the yards
   (`fromLegacy`, `yardAsOf`), notes what ended since `told_to`, and stores the new `told_to` and the next
   `look_at` in the same transaction, so a job is told once even if the server stops half way. A look never
   writes to a yard, pays points or finishes anything.
   - While the player is in the game the look only moves `told_to` to now and comes back in 5 minutes, so
     the first look after they leave is at most 5 minutes later. Nobody is looked at who has not asked for
     building, monster, Protection or event alerts.
   - A player heard from after 75 seconds or more away has come back, however short the visit: a look is stored for 5
     minutes later. One asked for while another look runs is not lost.
   - After an attack on a main yard its owner's Protection is read, that one number, if they want Protection alerts,
     and a look is stored for an hour before it ends. This does not need attack alerts to be on.
   - The events calendar is read again every 6 hours for a player who wants event alerts.
   - Looks at one player are at least a minute apart, and 10 minutes for a player who owns more than 200
     outposts, working or not, because the message waits up to 30 minutes anyway. `scan_at` holds the earliest
     next look, and nothing can ask for one before it: not coming back, not an attack.
   - An outpost is read through its `mapdata` slice (it holds every building with a countdown), and only
     outposts with a countdown leave the database.
   - **Each job once.** A look and a notice can both hear of a job. Each writes it to `radio_noted` in the
     transaction that makes the alert, by player, yard, building and the level reached (monsters: by name and level or
     second), and only the first gets to tell it. A notice's job older than those two hours is told only if no
     look came past its end (`told_to`).
   - **An attack holds the yard.** While an attack that lands by the yard clock (`YARD_CLOCK_ATTACKS`) runs, or
     has not landed yet, it can still pause a job that seems to have ended. A look then tells no job of that yard,
     stores the attack's start as `told_to` and comes again when the hold ends (`attackHeldUntil`). What had ended
     before the attack came with its notice; other yards are told of as always.
   - **Known limits.** Some code finishes jobs in a yard whose owner is away and writes no notice: a friend's
     help, gift or trade, and, while `YARD_CLOCK_ATTACKS` is off, an attack's start and landing. A job that
     ended just before, and that no look had seen yet, is then not told.
3. **Alerts are joined.** The first attack is due at once. After it, everything waits until 30 minutes after
   that message. Buildings, mail and the rest wait 30 minutes from the first of them. When something is due
   everything waiting goes into the one message. Then, in this order: seen in the game already → dropped;
   in the game now → waits a minute and is asked again; quiet hours → waits until they end; daily limit
   reached → dropped (the bell in the game still has it).
4. **The message is sent** in the background. There is no stored message: every try is made of the alerts that wait at
   that moment, so what came while Discord was away goes along in the same one. First a try is written down
   (`try_id`, `unsure_at`), so a server that stops half way knows it may have arrived. Then comes one last gate, one
   player at a time, when the pacing gives the call its turn:
   - ask Redis when the player was last in the game, before anything is locked and for a second at most. Without an
     answer nothing is sent, and it is asked again in a minute;
   - lock the player's `radio_tower` row, and only then read the time, the last sign of their game this server knows
     or the database keeps, and everything else: the player's switch, the connected account and its chat, quiet hours,
     kinds, the daily limit, and the two minutes of an earlier unclear try. Only the alerts the try began with are in it;
   - read the dashboard's switch last and hold it (`FOR SHARE`), so switching off is either before the message or after
     it left. Saving the switch takes no other lock, so the two cannot wait for each other in a circle;
   - ask whether Discord's rest has begun, and start the request in the same breath, still holding the row;
   - let go of the row, and wait for the answer outside.

   Disconnecting, switching off and deleting the account take the same row. So each is either before the gate, and
   nothing is sent, or after a request that had really started.
5. **What they saw in the game is no news.** The last sign of a player's game is stored once a minute while they play
   and when they leave (`seen_at`), so quiet hours and restarts do not bring back what they saw. A server that stops
   begins no new message, stores the signs at once without waiting for Discord, and once more when its last requests
   have ended.

A message counts for the day when it arrives, or at the time of its first try if it may have arrived, whatever
ends it: a block, a switch, a disconnection. One that surely never arrived never counts. The 30 minutes after an attack
run from the same moment.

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
- Surely not sent (429, 503, no connection): tried again after 15 s, 1 and 4 minutes, then every 10 minutes, for as
  long as its news is fresh.
- Perhaps sent (timeout, 500, 502, 504, the server stopped half way): the same alerts with the same nonce are tried again
  only within 2 minutes of the first such try, whatever Discord answers in between. If the next try would be later
  than that it is dropped: better one lost than one sent twice. News that came meanwhile stays for the next message.
- Three failures in a row rest the sender for 1 minute, then 2, 4, up to 10. After a rest it is not one single try:
  up to six calls may start before the first answer shows whether Discord is back. If it is not, the next rest begins.
- Every alert has one end, fixed when it is noted: two hours after its 30 minutes, or two hours after the quiet
  hours that hold it. No wait moves it. Old ones are deleted at every pass, also while Discord is down.
- At most 100 alerts of a kind wait for one player: older ones go, and the message then says "at least 100".
- The worker takes 24 players at a time, 6 of them at once, attacks first, and reads the dashboard's switch before every
  round. Players whose chat must be opened first (a test message) stand in a line of their own, one each 2 seconds,
  and are not touched before their turn. After a break each player gets at most one message, at the usual pace.

Known and left: a test message past its 10 minutes is found first and its row locked after. If the player asks for a new
test in that instant, the new one is given up too; the window says it was lost, and they press again.

## When something is wrong

| Case | What happens |
| --- | --- |
| The player blocked the bot or shut off private messages (50007, still in the server) | Alerts pause. The window says so, with "Send a test message" to start again |
| The player left our Discord server (50278, or 50007 and not a member) | Alerts pause. The window says so, with "Connect again" |
| Another 403, or the bot is not in the server | Our problem, not the player's: nobody is paused, it counts towards the stop, and the log says so |
| The player disconnects Discord | Alerts go off; the chat's number and waiting alerts are deleted, the choices kept |
| The player connects another Discord account | Off until a test message has reached that account |
| Connect Discord or `RADIO_TOWER` is switched off | Nothing is noted, looked at or sent, and the tower is in neither the build menu nor the Town Hall's list. The window says it is off, without reading anything. The worker throws away what waited, once, and the notice ids after their two hours; then it touches nothing. Until those two hours are over it looks every 30 seconds whether something is left, a few small queries. When it is on again, nothing that happened meanwhile is told: `game_setting` keeps since when it is on (`radio_tower_since`), over restarts. Two things stay, on purpose: towers stay in their yards (see "Old towers"), and disconnecting Discord or deleting the account still deletes the player's alerts and chat |
| The server restarts | It goes on where it was. Notices of attacks and finished jobs of the last half hour that nobody read are read now; mail and friend news of the last second may be lost |
| The account is deleted | Settings and waiting alerts go with it |

## Old towers

The game used to take every Radio Tower down and refund it (`migrateYard`). It no longer does, flag on or off,
or a switch turned off for a day would take players' towers. A tower still in an old yard simply stays and works.
Old "The Radio Tower is gone" notices in the bell still show.

## What is stored

- `radio_tower`: one row per player who opened the window and changed something: the choices, time zone, the
  Discord account and chat it was tested with, why it is paused, today's count and
  when that day ends, the last hour's test messages, `look_at`, `scan_at`, `told_to`,
  `seen_at`, when something is due for them and how urgent it is, and the message being tried: its number, its tries,
  and since when it may have arrived.
- `radio_alert`: what waits to be told. Usually under 30 minutes.
- `radio_noted`: ids of attack notices already read, and the finished jobs already told, two hours.

Message texts hold names of players and buildings, never the subject or text of a mail. Names are escaped, and
`allowed_mentions` is empty.

## Cost

Measured on 28 Dec 2026 by `server/src/scripts/radio-load.ts` on a development PC, much faster than the live server.
Count on two to four times as much there.

| Step | Time | Of it in the game server |
|---|---|---|
| Telling the worker of an attack (in the attack's own request, memory only) | under 0.01 ms | under 0.01 ms |
| Making an alert of it, in the background | 5.1 ms | 1.1 to 1.4 ms |
| Making and sending a message (without the network) | 5.8 to 6.6 ms | 2.2 to 3.3 ms |
| Looking at a main yard of 180 buildings | 4.5 to 5.3 ms | 1.3 ms |
| Looking at a player with 1,600 outposts, a job on each | 16 to 27 ms | 10 to 17 ms |
| Finding the next thing due, with 400, 4,000 or 40,000 towers | 0.6 to 0.7 ms | 0.2 to 0.4 ms |
| Taking the next 24 players, with news waiting for 40,000 | 4.5 ms | 0.8 ms |
| Deleting 40,000 players' news once it is too old | 0.7 s in all | 0.1 s |

**Discord comes back with news waiting for 40,000 players**, one in a hundred with no chat yet: everybody is told
within 34 minutes, the time 40,400 calls take at 20 a second. It takes 169 s of work in all, so a twelfth of the time,
and the database reads 18 rows by index for each message. The line of who is next is always read from its index in
order (`firstOf` in `store.ts`): left to itself the database sorted the whole line each time, 280 rows a message.

The settings table is 0.2 MB for 400 players, 1.2 MB for 4,000 and 12 MB for 40,000.
Alerts are deleted once sent or dropped, so their table holds two and a half hours of news at most, or one quiet night,
and never more than 100 of a kind for one player.

If every daily player had a tower, with today's rate of one attack a day each, 20 looks and 10 messages:

| Daily players | Messages a day | Calls to Discord, average | Of one processor, this PC |
|---|---|---|---|
| 400 | 4,000 | 0.05 a second | under 0.1% |
| 4,000 | 40,000 | 0.5 a second | 0.7% |
| 40,000 | 400,000 | 4.6 a second (we stop at 20) | 7% |

A player with nothing under way and away costs nothing: no look is stored for them.
A ping from the game costs one write to memory. Coming back after 75 seconds or more costs one update of one row.
While players with a tower play, their last signs are stored together, one statement for all, each at most once a minute.
