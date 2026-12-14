# Contract: design an in-game chat from a blank page (2-3 directions, clickable HTML mockups)

## Goal

You are the UI designer. Design the in-game chat for a game from a blank page, and propose
how you think a clean, readable game chat should look and work. There is no existing design to
follow or fix: we deliberately give you none, and we want your own vision. Deliver 2 or 3
DISTINCT design directions, each as a standalone, clickable HTML/CSS mockup, plus one design
note.

Done when: `proto-chat-neon/neon/` holds one folder per direction (each with an `index.html`
that opens straight from disk or a static server and works), plus `proto-chat-neon/neon/DESIGN.md`
explaining all directions and your own pick, and every item under "Each direction must show"
is covered.

## The game

- A cartoon base-building / monster-battle strategy game: a 2009 Flash game, revived. Players
  build a base ("yard"), raise monsters and attack each other. Players are mostly aged ~20-40.
- Played on phones (most players), iPads and PCs, in a browser.
- The player can switch the whole game between two looks, and the chat must have a version for
  each:
  - **Modern**: painted, warm, chunky cartoon. Wooden and metal game frames, bold rounded
    lettering, warm colours, soft drop shadows, tactile buttons.
  - **Classic**: the original 2009 Flash look. Soft CG-rendered art, simple beveled panels
    (light top edge, dark bottom edge), small bold fonts, flat-ish greys/blues/creams, compact.
- The chat sits on top of the game world (the player's yard), so it must not hide too much of
  the yard. The player still needs to see and tap their base.

## What one chat line can show

- The player's picture (a small portrait).
- Name.
- Level (1 to 80+).
- An optional **title** the player picked, earned from events. Short, 1 to 3 words. Examples:
  "Wave Breaker", "Pumpkin King", "Deep Diver", "Krallen Keeper".
- An optional alliance tag / small shield.
- A country flag (in country rooms).
- GM or Mod badge for staff.
- The message: up to 200 characters. It can contain @mentions of other players (and a line
  that mentions *me* should stand out).

## Rooms

Global, Country, Alliance, and Inferno (only some players have Inferno). Each room shows an
unread count when the player is not looking at it.

## What players must be able to do

- Send a message (text box + send).
- Tap a name or picture to open that player's small profile / action card: view profile or
  yard, add friend, mute/unmute, report (report is not offered in the Alliance room).
- Switch rooms.
- Collapse and expand the chat.
- On phones: open the chat full screen, and close it again.

## Problems to avoid (from player and owner feedback on earlier chats)

- Earlier chats showed only about 4 messages at a time. Show clearly more, while staying
  clean and readable, never crowded.
- A title must NOT make each line much taller. Decide where the title sits so a line with a
  title is about as tall as a line without one.
- Do not cover most of the yard.

## Screen sizes to design for

- Phone upright 390x844
- Phone sideways 844x390
- iPad 1024x768
- PC 1366x768
- PC 1920x1080

## Each direction must show

1. The idea in one line.
2. A layout per size above: where the chat lives on screen, what it looks like collapsed and
   what it looks like open (and full screen on phones).
3. How a chat line is laid out, and where the title sits.
4. How many messages fit at each size (state the number in DESIGN.md).
5. How it looks in Modern and in Classic: a toggle in the mockup switches between them.

Make the directions genuinely different from each other (different placement or different
line structure or different interaction model), not three colourways of one idea.

## How to build the mockups

- Plain HTML + CSS, with a little plain JavaScript for clicks (switch room, collapse/expand,
  open full screen on phone, open a player card, Modern/Classic toggle, typing and sending a
  message that appears in the list). No frameworks, no build step.
- No external fonts, no CDNs, no network requests of any kind. Use system font stacks.
- No image files. Portraits are simple placeholders drawn in CSS (coloured circle or rounded
  square with an initial or simple shapes). Flags can be simple CSS stripes or 2-letter codes.
  Icons as inline SVG or text are fine.
- Behind the chat, use a plain blurred stand-in background (a soft green/brown CSS gradient
  "yard" with a few blurry blobs) — NOT any real game art.
- The mockup must be responsive: open `index.html` at each of the 5 sizes and it shows that
  size's layout. Support these URL parameters so the orchestrator can take screenshots:
  - `?look=modern` or `?look=classic`
  - `?state=open` or `?state=collapsed` (and `?state=full` for phone full screen, if your
    direction has one)
- Fill each mockup with about 20 realistic sample chat lines: made-up player names (no real
  people), several with titles, a GM line, a Mod line, one long message near 200 characters,
  an @mention of the viewing player, a few short ones ("gg", "lol"), different levels
  (3 to 84), some alliance tags, flags in the Country room. Give each room a few lines and
  unread counts.

## How to work

This contract is the task. Keep going until Done when holds: build, open your pages, check
them at each size, fix, repeat. When something is unclear and the choice is reversible, take
the option most consistent with the goal, record it in DESIGN.md under Decisions and
continue. Ask the orchestrator only for a choice that is hard to reverse.

## Scope

- May change: `proto-chat-neon/neon/` only. Create everything there.
- Must not change: anything else.
- Do not read anything outside `proto-chat-neon/` and do not use git history: design from this
  brief alone.

## Do not

- Commit or push; leave the files for review.
- Use external resources (fonts, CDNs, images from the web).
- Edit `~/.gemini` config, hooks or sign-in.

## Hand-off

End with this report:

1. Summary: each direction's idea in one line, and your own pick and why.
2. Files: each file created.
3. Per direction: messages visible at each of the 5 sizes (chat open), and the collapsed state.
4. Decisions and assumptions you made.
5. Open: anything unfinished.
