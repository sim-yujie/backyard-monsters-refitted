# Contract r2: overhaul the game's in-game chat (2-3 directions, clickable HTML mockups)

## Goal

This time you SEE the game's current chat. The game's owner thinks the current chat UI is
**horrendous**, and believes you can do a much better job overhauling it. Your round-1 ideas
(made from a words-only brief, without seeing the game) were a good start; now design the
overhaul for the real game: its real HUD, its real Modern and Classic looks.

Deliver:
1. **Your critique of today's chat first**: what is wrong with it, ranked worst first, with the
   picture that shows each problem.
2. **2 or 3 DISTINCT overhaul directions**, each a standalone, clickable HTML/CSS mockup in
   `proto-chat-neon/neon-r2/<direction>/index.html`.
3. `proto-chat-neon/neon-r2/DESIGN.md`: the critique, each direction (idea in one line, layout
   per size, line layout and where the title sits, messages visible per size, Modern and
   Classic), your pick and why.

Done when every item under "Each direction must show" is covered, the pages open from a static
server with no errors, and DESIGN.md is written.

## Pictures of the real game (look at all of them before designing)

All in `proto-chat-neon/today/` (taken from the real game today, player "yardtester", Level 38,
with a busy Global room seeded with sample lines):

- `today--<size>--<look>--open.png`: today's chat opened (Global room, newest lines).
- `today--<size>--<look>--open-gm.png`: same, scrolled up to show a GM line (GM_Gorgon).
- `today--<size>--<look>--collapsed.png`: today's chat closed (the yard with the "Chat" tab and
  its preview of the latest line or lines).
- `hud--<size>--<look>.jpg`: the yard and HUD with NO chat at all: shows where the game's own
  buttons, resource bars, dock and side controls are. **Use these as the background of your
  mockups** (one per size and look) so your chat is shown sitting in the real game.

`<size>` is `phone` (390x844, upright), `phone-side` (844x390), `ipad` (1024x768), `pc`
(1366x768), `pc-big` (1920x1080). `<look>` is `modern` or `classic`.

Facts about today's chat (to save you guessing):
- It opens from a small "Chat" tab top-left, under the resource bar. Room tabs: Global,
  Alliance, Country (flag + country name); Inferno appears only for players with the Inferno
  (this test player has none, so it is not in the pictures).
- Global shows a fixed English-only notice at the top of the list.
- A line is: small round picture, `[level] Name:` in colour, then the message, all wrapped
  together. GM and Mod lines are marked only lightly. There are **no player titles today at
  all**: titles are new and must be added by your design.
- Visible messages with the chat open (fully visible lines, measured): phone upright 3,
  phone sideways 1, iPad 3, PC 1366x768 3, PC 1920x1080 5. The owner's complaint: "only about
  4 messages on an upright phone, and each line is cluttered".
- Closed, it shows the "Chat" tab plus the latest line (phone) or the last few lines faded
  over the yard (PC).
- In your round 1 (`proto-chat-neon/neon/`, read-only, for reference) you proposed Ticker
  Dock, Side Rail and Ghost Ledger. The orchestrator's pick was **Ticker Dock**. You may reuse
  any round-1 idea, but you are free to go further or start over.

## Requirements (all still apply from round 1)

- The game: cartoon base-building / monster-battle strategy game (2009 Flash game revived),
  players ~20-40, mostly on phones, also iPads and PCs. Two looks the player switches between:
  **Modern** and **Classic** (see the pictures).
- A chat line can show: small portrait, name, level (1-80+), an optional **title** (short,
  1-3 words, earned from events: "Wave Breaker", "Pumpkin King", "Deep Diver", "Krallen
  Keeper"), an optional alliance tag/shield, a country flag (Country room), GM / Mod badge.
  Message up to 200 characters, can contain @mentions; a line that mentions *me* stands out.
- Rooms: Global, Country, Alliance, Inferno (some players). Unread count per room.
- Actions: send; tap a name or picture to open a small player card (view profile, view yard,
  add friend, mute/unmute, report; **no report in the Alliance room**); switch rooms;
  collapse/expand; on phones open full screen and close it.
- A title must NOT make a line much taller.

## New requirements for round 2

a. **Critique first**: write your ranked critique of today's chat (in DESIGN.md and in your
   hand-off) before the directions. Be blunt and specific.
b. **Fit the real HUD**: on every size, the chat (open and collapsed) must not cover the
   game's buttons, resource bars, dock or side controls shown in the `hud--*` pictures. Say
   per size where it sits and what it avoids.
c. **Match the game's looks**: Modern must match the game's warm, light, painted Modern look
   seen in the pictures (wood, gold, warm colours, chunky lettering) — NOT the dark brown of
   your round 1. Classic must match the game's Classic windows seen in the Classic pictures.
d. **Use the space on big PC screens**: at 1920x1080 the chat must use the extra room (more
   lines, wider) instead of staying a small box.
e. **More messages, less clutter**: clearly more than today's counts above, especially on an
   upright phone, with clean, uncluttered lines. Count visible messages per size per
   direction (chat open, and full screen on phones) and state them in DESIGN.md.

## Each direction must show

1. The idea in one line.
2. Layout per size: where the chat lives, collapsed vs open (and full screen on phones).
3. How a chat line is laid out and where the title sits.
4. Messages visible at each size.
5. Modern and Classic (a toggle in the mockup).

Make the directions genuinely different (placement, line structure or interaction), not
colourways of one idea.

## How to build the mockups

- Plain HTML + CSS + a little plain JavaScript (switch room, collapse/expand, phone full
  screen, player card, Modern/Classic toggle, typing and sending a message). No frameworks, no
  build step, no external fonts, no CDNs, no network requests. System font stacks.
- Images: only the `hud--*.jpg` backgrounds from `../../today/` (relative path from
  `neon-r2/<direction>/index.html`), chosen by viewport size and look. Portraits are simple
  CSS placeholders; flags CSS stripes or 2-letter codes; icons inline SVG or text.
- Responsive across the 5 sizes. URL parameters for screenshots:
  `?look=modern|classic`, `?state=open|collapsed|full` (full for phones), `?room=global|country|alliance|inferno`.
- About 20 realistic sample lines in Global (made-up names, no real people): several with
  titles, a GM line, a Mod line, one ~198-character message, an @mention of the viewing
  player, some short ones ("gg", "lol"), levels 3-84, some alliance tags; a few lines and
  unread counts in the other rooms, flags in Country.

## How to work

This contract is the task. Keep going until Done when holds: build, open your pages at each
size (you may check them in a headless browser), fix, repeat. When something is unclear and
reversible, choose, record it in DESIGN.md under Decisions and continue.

## Scope

- May change: `proto-chat-neon/neon-r2/` only.
- Must not change: everything else (`proto-chat-neon/today/` and `proto-chat-neon/neon/` are
  read-only references).
- Do not use git.

## Do not

- Commit or push.
- Use external resources.
- Edit `~/.gemini` config, hooks or sign-in.

## Hand-off

1. Your ranked critique of today's chat (top 5 at least).
2. Each direction's idea in one line; your pick and why.
3. Messages visible per direction at each of the 5 sizes (open; full screen on phones), and
   what collapsed looks like.
4. Files created.
5. Decisions, assumptions, anything unfinished.
