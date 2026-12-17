# Contract: paint two game UI textures (image generation only)

You are painting art for a game window. Do NOT read or change any code. Do NOT edit any file outside
`kit-work/codex/out/` in this worktree. No git commits.

Use your image generation tool. Make exactly TWO images, then stop.

References (look at them first):
- `kit-work/codex/refs/M-hatch.png`: the APPROVED finished mock-up of the game's Hatchery window in the
  "junkyard scrap" style. Its inner background (patchwork of dark blue-grey riveted steel sheets, rusty
  corrugated tin, weathered dark wood boards, rivets and welded seams) and its wooden queue rack (the
  long dark wood board with steel corner brackets that holds the 15 slots) are what you must match.
- `kit-work/codex/refs/M-upgrade.png`: the same style on a narrow card.
- `kit-work/codex/refs/M-kit-raw.png`: the approved kit sheet; top-left tile is the inner background.
Copy their exact materials, colours, rust, lighting (soft light from the upper left) and painted finish.

## Image 1: `kit-work/codex/out/window-bg.png` (landscape 1536x1024)
The window's INNER BACKGROUND alone, edge to edge: the same patchwork of large scrap sheets riveted
together as in M-hatch.png (mostly dark blue-grey steel plates, a few rusty corrugated tin sheets and
dark weathered wood boards, mainly toward the corners and edges), joined with rivets and welded seams.
- NO window frame, NO border, NO buttons, NO slots, NO cards, NO text or letters, NO icons: only the
  background surface, filling the whole image to every edge (the game crops it to any window shape).
- Keep the middle area calm and fairly even mid-dark blue-grey steel (white text with a dark shadow
  must read easily anywhere on it); the busier corrugated/wood pieces go near the corners and edges.
- Plates should be large (several plates across the width, not a fine pattern). Moderate contrast,
  no bright highlights, no glare.

## Image 2: `kit-work/codex/out/rack.png` (landscape 1536x1024)
The WOODEN QUEUE RACK alone, on a plain flat pure magenta (#FF00FF) background with empty magenta space
all around it: one long horizontal board, front-on, no perspective, about 1400 px wide and 380 px tall,
centred. Made of 3 or 4 dark weathered horizontal wood planks inside a slightly raised dark wood rim, with
a steel corner bracket (riveted, worn silver steel with rust, like the brackets in M-hatch.png and on the
"slot filled" part of M-kit-raw.png) on each of its 4 corners, and a few nails along the rim.
- It will be stretched as a 9-slice: so make the 4 corners hold the brackets, keep the long top/bottom
  rims and the left/right rims uniform along their length, and the middle plain planks running
  horizontally with no knots or marks that would look odd when stretched.
- NO slots, NO holes, NO text, NO letters, no shadow on the magenta, no magenta tones in the art.

When both PNGs exist, write one line per file to `kit-work/codex/out/done.txt` and finish.
