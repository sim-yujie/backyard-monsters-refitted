# Contract: Frostmaw Town Hall + Storage Silo: review the new Classic takes and the Modern damage (advice only)

## Goal

You art-directed this round (your advice: `art-samples/frost-buildings-r2/neon/neon-out-r1.md`). Codex painted,
following your STYLE block and directions, 3 Classic takes of the Frost Town Hall A "Glacier Dome" and 3 of the
Frost Silo C "Tusk Cage" (one call each, a grey blueprint as the only Modern reference), and the Modern
damaged and destroyed looks of both (one call each, from your damage briefs). Review them and pick.

Done when: the hand-off holds the verdicts below. ADVICE ONLY.

## How to work

Read-only. Make NO edits, create no files, run nothing that changes anything. Compare at full size, beside the
real game art on the sheets. You may measure with Python/PIL reading files (no writes).

## Read first (all in `art-samples/frost-buildings-r2/`)

- `sheets/takes-th.png`: real Classic TH 8 and 10 | Classic takes 1-3 | the approved Modern; at in-game size x2,
  on grass (top) and snow (bottom). Take 1 = your direction 1 "2009 raytraced ice and reflective gunmetal",
  2 = direction 2 "riveted frost-steel dome", 3 = direction 3 "gritty tribal pre-render".
- `sheets/takes-silo.png`: real Classic Silo | Classic takes 1-3 (1 glossy ivory + reflective iron, 2 brass-trimmed,
  3 stark high-contrast) | the approved Modern | the real Modern Silo.
- `sheets/takes-soft.png`: each take at @2x crispness and as a 1x picture doubled (how the real Flash pictures,
  which are 1x files, are drawn): should the Classic game file be softened to 1x detail to sit beside Flash?
- `cut/th-c1.png` .. `th-c3.png`, `cut/silo-c1.png` .. `silo-c3.png`: the takes at full Codex resolution.
- `sheets/damage-th-m.png`, `sheets/damage-silo-m.png`: NEW Modern intact | damaged | destroyed beside the real
  Modern Under Hall / Silo intact | damaged | destroyed, at in-game size x2, grass and snow.
- `cut/th-m-damaged.png`, `cut/th-m-destroyed.png`, `cut/silo-m-damaged.png`, `cut/silo-m-destroyed.png`: full size.
- `jobs/c1-th/prompt.txt`, `jobs/c1-silo/prompt.txt`, `jobs/d1-th-m/prompt.txt`, `jobs/d1-silo-m/prompt.txt`: the prompts.

## Hand-off (this shape)

1. **Classic Town Hall**: rank takes 1-3; PICK one (or say REDO, with the exact changes in prompt words). Does
   the pick read as the same Glacier Dome as the Modern AND as a Flash Classic building beside TH 8/10?
   Any tone fix to apply after the cut (gamma, saturation, hue: numbers), and how big it should stand
   (same base width as the Modern, or same height?).
2. **Classic Silo**: the same.
3. **Soft or crisp**: should the Classic game file carry only 1x detail (softened like Flash), yes/no and why.
4. **Modern damage**: for each of TH damaged, TH destroyed, Silo damaged, Silo destroyed: KEEP or REDO (redo
   only for a real defect; this is a one-pass rough look; the owner said damage only roughly follows Flash).
5. **Classic damage brief**: adjust your r1 Classic damaged/destroyed briefs to the picked Classic takes, as
   ready-to-paste lines (the Classic damage call gets the picked Classic intact picture as its reference).

## Do not

- Edit, create or delete any file; commit; run shell commands that change state.
- Suggest a different building design: TH A and Silo C are chosen.
