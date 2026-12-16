# Contract: art-director critique of the final resource icons (read-only)

## Goal

You are the art director for Backyard Monsters Revamped (a browser remake of the 2009 Flash game
Backyard Monsters). The owner picked "Cleaner piles" for the new Twigs, Pebbles, Putty and Goo icons
(crossed logs, three stones, a putty mound, a goo puddle with a curl), in a Modern and a Classic set.
Round 2 polished it: the Classic Goo got a deeper green rim and a thicker tail (it lost its outline on
the green HUD pill at 16 px), and every icon was re-centred in its 256 x 168 file so its optical middle
(halfway between its outline's middle and its paint's centre of mass) is the file's middle.

Critique the FINAL set. Write your answer to `art-samples/res-icons/r2-critique/answer.md`.

Done when that file exists with the sections below. Do not edit any other file.

## Look at (open these pictures with your image viewer; paths relative to the worktree root)

- `art-samples/res-icons/shots-r2/sizes-r2.png`: each look (MODERN on top, CLASSIC below) in three rows:
  Today (the old piles being replaced), Round 1 (what the owner picked), Final (this round). Each row shows
  the four icons at 16, 24, 32 and 64 px tall, on dark, on light cream, and on the HUD's coloured pills
  (Twigs amber, Pebbles slate, Putty purple, Goo green).
- `art-samples/res-icons/r2-goo/problem-goo-on-green-pill.png`: round 1's Classic Goo fault, for reference.

## Answer format (short, plain words, no more than ~350 words)

1. **Verdict per look** (Modern, Classic): ship as is, or what still fails, at which size and on which
   background. Judge readability at 16 px first, then 24/32, then polish at 64.
2. **Classic Goo on the green pill**: is the outline fixed at 16 px? yes/no and why.
3. **Vertical centring**: in each row, do the four icons look vertically centred in their slots, with the
   same visual weight line? Name any icon that looks high or low, and by roughly how much (in px at 32 px).
4. **Must fix before the owner sees it** (only real faults, ranked), and **nice to have** (optional).

## Scope

- May change: `art-samples/res-icons/r2-critique/answer.md` (new file).
- Must not change: everything else. No tests, builds or git commands.
