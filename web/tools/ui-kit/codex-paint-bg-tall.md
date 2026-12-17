# Contract: paint one game UI texture (image generation only)

You are painting art for a game window. Do NOT read or change any code. Do NOT edit any file outside
`kit-work/codex/out/` in this worktree. No git commits.

Use your image generation tool. Make exactly ONE image, then stop.

References (look at them first):
- `kit-work/codex/out/window-bg.png`: the APPROVED landscape inner background of the game's windows
  (patchwork of dark blue-grey riveted steel sheets, rusty corrugated tin, weathered dark wood boards,
  rivets and welded seams). Match it exactly in materials, colours, lighting and painted finish.
- `kit-work/codex/refs/M-upgrade.png`: the approved mock-up of a narrow window in this style; its
  background shows the SCALE wanted: plates about a third to half the window wide, wood boards and
  corrugated tin pieces visible along the edges and in the lower corners.

## Image: `kit-work/codex/out/window-bg-tall.png` (portrait 1024x1536)
The same inner background for a tall, narrow (phone) window, edge to edge:
- smaller pieces than the landscape one: each steel plate at most about half the image wide, so at least
  5-6 plates are seen down the height, overlapping and riveted, with welded seams;
- some rusty corrugated tin and dark wood boards along the left and right edges and in the lower part
  (like M-upgrade.png), the middle column calmer mid-dark blue-grey steel so white text with a dark
  shadow reads easily anywhere;
- NO window frame, NO border, NO buttons, NO text or letters, NO icons; only the surface, filling every
  edge. Moderate contrast, no bright highlights or glare, no glowing spots.

When the PNG exists, write one line to `kit-work/codex/out/done2.txt` and finish.
