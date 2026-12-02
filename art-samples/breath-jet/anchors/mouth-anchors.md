# Korath's mouth: where the Breath of Fire jet starts

World px from Korath's feet (his ground point; x right, y down, so up is negative), by level (4-6), look and
heading column (`directionColumn` with the sheet's 16 headings and 45° offset; heading = screen degrees, y down,
0 = right). The full table, every attack frame included, is `anchors.json`:
`anchors[level][look][column] = { heading, hidden, rest: [x, y], frames: [[x, y] x 10] }`
(`frames[i]` belongs to attack row `first + i`: rows 10-19 on all three sheets).

- Classic = the Flash sheets `monsters/korath_4/5/6.png`.
- Modern = the 3D sheets `korath_N-3d*` (the Modern default, `korath3dTrial.ts`). The repaint (`?champ3d=0`) was
  not measured; it shares the Flash cells and was painted from Flash, so the Classic rows are the closer guess.
- `(h)` = mouth hidden: he faces away. Classic hides it on c8-c11 only (c7 and c12 show the face in profile);
  Modern on c7-c12.

## Rest pose (attack frame 0; idle and walk frames were not measured)

| col | heading | L4 classic | L4 modern | L5 classic | L5 modern | L6 classic | L6 modern |
|---|---|---|---|---|---|---|---|
| c0 | 56° | 10,-17 | 4,-16 | 14,-22 | 6,-25 | 23,-22 | 15,-22 |
| c1 | 79° | 1,-15 | -2,-17 | 3,-18 | -1,-22 | 12,-19 | 6,-20 |
| c2 | 101° | -8,-13 | -6,-13 | -12,-16 | -8,-21 | -2,-17 | -3,-19 |
| c3 | 124° | -15,-15 | -8,-13 | -23,-18 | -11,-25 | -13,-19 | -8,-19 |
| c4 | 146° | -23,-19 | -22,-18 | -31,-25 | -32,-27 | -24,-23 | -33,-22 |
| c5 | 169° | -28,-23 | -26,-20 | -35,-31 | -35,-30 | -30,-28 | -38,-26 |
| c6 | 191° | -30,-27 | -29,-24 | -39,-36 | -39,-34 | -34,-34 | -42,-32 |
| c7 | 214° | -30,-32 | -29,-28 (h) | -39,-42 | -37,-40 (h) | -33,-41 | -38,-40 (h) |
| c8 | 236° | -25,-42 (h) | -23,-33 (h) | -32,-54 (h) | -29,-48 (h) | -25,-55 (h) | -28,-48 (h) |
| c9 | 259° | -14,-46 (h) | -7,-41 (h) | -17,-59 (h) | -9,-55 (h) | -8,-60 (h) | -5,-55 (h) |
| c10 | 281° | -4,-47 (h) | 2,-43 (h) | -5,-59 (h) | 0,-56 (h) | 5,-60 (h) | 5,-55 (h) |
| c11 | 304° | 7,-43 (h) | 8,-37 (h) | 8,-54 (h) | 11,-49 (h) | 18,-55 (h) | 18,-50 (h) |
| c12 | 326° | 12,-37 | 14,-32 (h) | 13,-47 | 20,-44 (h) | 25,-48 | 30,-45 (h) |
| c13 | 349° | 15,-32 | 17,-29 | 20,-42 | 24,-39 | 33,-41 | 36,-39 |
| c14 | 11° | 16,-27 | 17,-24 | 20,-36 | 22,-34 | 34,-34 | 35,-32 |
| c15 | 34° | 14,-23 | 14,-19 | 18,-29 | 18,-28 | 30,-28 | 30,-25 |

## The mouth moves during the swing: follow it per frame

Korath's attack cycle names no strike frame (`CHAMPION_STRIKE_FRAMES` lists only Gorgo), so by the code it
free-runs on the animation clock (10 frames x 8 ticks = 80 ticks against an 81-tick swing gap): the frame on
screen when a jet starts is arbitrary and drifts. The flyer-shots stills partly bear this out: at the swing, his
pose in burst b1 differs from b2 and b3 (which match), Modern and Classic; not pinned down further. Over one cycle
the mouth moves up to about 28 px in Classic (wind-up back, then a lunge forward) and up to about 70 px in Modern
(the 3D leap, frames 2-5, lifts him clear of the ground). A jet lasts about 4 sprite frames, so its root must
follow `frames[row - first]` every drawn frame, or the flare floats off his face.

## The hook's head point

The hook (`fix/flyer-shots`, `creepFx.ts headPoint`) gives `from = (feet.x + side, feet.y - 0.7 * anchorY)` with
`side = sign(dx) * min(|dx|, 0.35 * anchorY)`, `dx` = flyer x - feet x, `anchorY` = 95 / 126 / 130 for L4 / L5 / L6.
So the mouth as an offset from that point is `(mouth.x - side, mouth.y + 0.7 * anchorY)`; it is NOT constant per
facing, because `side` follows the target. Better: give the painter the feet (or the caster id, to read his view
each frame) and use `feet + anchors[...]` directly.

## Hidden mouth (he faces away)

Draw the mouth flare and the first stretch of the jet UNDER his sprite (z just below his), from the hidden mouth
point above, so the flame breaks out past his head and shoulders; the tip and burst stay on top as usual.

Note for phase 2: when he swings at a flyer he does not turn to face it (`AttackBattleLayer.place` turns him only
toward a target building), so a jet can leave over his back. Turning him to face the flyer on a flyer shot, as for
buildings, would make the hidden case rarer (only flyers "north" of him, high on screen).

## How it was measured, and how close it is

- L6 rest marks read by eye on 3x grids (`gridview.py`); Classic front and side headings checked against the
  grin's own yellow (`yellow.py`), within about 4 px.
- Other frames: `mouth(c, f) = rest(c) + gain * shift(c, f)`, where `shift` is how far the upper body's centroid
  moved since frame 0 (`body.py`); gain 1.6 (Classic, checked against the grin through the punch, within about
  6 px) and 1.7 (Modern, checked by eye on the leap; within about 6 px, up to about 12 px on c12-c13 in the leap).
- L4 and L5: the L6 marks carried over about each heading's upper-body centre and scaled by its centre-to-top
  height (the sheets place the body differently in the cell: L5 Classic sits ~10 px further left of its anchor
  than L6, so plain scaling missed by 10-15 px). All 12 check sheets were looked at after this; rings sit on
  the face within about 6-8 px, worse (up to ~12 px) on some punch/leap frames. The grin-colour detector
  (`yellow.py`) is only reliable on L6 Classic front and side headings; it was not used for L4/L5.
- Check sheets: `check-L<level>-<look>-<half>.jpg`, every heading at attack frames 0, 3 and 6, the mouth ringed
  (cyan seen, magenta hidden). Rebuild: `uv run --no-project --with numpy --with pillow python -I build_table.py`.

## The breath pose (1 Dec 2026, helper breath-pose)

At a flyer Korath no longer plays his punch (frames 2-5 raise his arms): he stands on attack frame 0 and, for the
36 ticks a breath is out, holds Modern frame 6 (crouched, head thrust forward; then 7, 8 back to 0) or Classic
frame 9 (hunched, mace tucked) (`web/src/game/attack/breath/breathPose.ts`, neon's pick). The jet is only ever drawn
on those beat frames, so they were re-measured: `grin.py` finds the grin's yellow near the old estimate on frame 0
and on the beat frame and moves the beat mark by the grin's shift. Classic takes that move where the grin is clear
(15+ px, at most 7 px of change; L5 c12/c13 and L6 c12/c13 kept the old marks); Modern takes the halfway point
(the 3D sheets' bright lava cracks pull the yellow centroid inward on side views, the old marks sat at the jaw's
front edge). Checked by eye at 3x around the head, every visible heading, L4-L6.

Then, after neon's in-game review (L4 jet off his face): on the side headings (c4-c6, c13-c15) the L4 and L5
Modern marks and the L4 Classic marks sat behind the face (up to ~15 px; the L6 marks scaled down do not fit the
smaller bodies, whose heads poke further forward). `front.py` finds the silhouette's front at head height; each
side-heading mark on frame 0 and the beat frame was set by eye to the old mark, or halfway to that front where the
face is (the front itself is often a fist). L6 and L5 Classic were already on the face.
A last pass by eye on a 5 px grid (front headings c0-c3, and c7/c12): L4/L5 Modern frame 0 moved down onto the
grin (4-9 px; they sat on the nose), L5 Classic c0-c3 up 4 px onto the grin (frames 0 and 9), L4 Classic c12 and
c7 on frame 9 onto the face. Hidden-heading marks (Modern c7-c12, Classic c8-c11) on the beat frames were not
re-measured: the jet's root is drawn under his body there.
