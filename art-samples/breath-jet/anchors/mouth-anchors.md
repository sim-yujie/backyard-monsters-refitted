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

## Rest pose (attack frame 0; idle and walk are within a few px)

| col | heading | L4 classic | L4 modern | L5 classic | L5 modern | L6 classic | L6 modern |
|---|---|---|---|---|---|---|---|
| c0 | 56° | 17,-17 | 11,-16 | 23,-22 | 14,-21 | 23,-22 | 15,-22 |
| c1 | 79° | 9,-14 | 4,-14 | 12,-19 | 6,-19 | 12,-19 | 6,-20 |
| c2 | 101° | -2,-13 | -2,-13 | -2,-17 | -3,-18 | -2,-17 | -3,-19 |
| c3 | 124° | -10,-14 | -6,-13 | -13,-19 | -8,-18 | -13,-19 | -8,-19 |
| c4 | 146° | -18,-17 | -23,-16 | -24,-23 | -31,-21 | -24,-23 | -33,-22 |
| c5 | 169° | -23,-21 | -27,-18 | -30,-28 | -36,-25 | -30,-28 | -38,-26 |
| c6 | 191° | -26,-26 | -30,-23 | -34,-34 | -40,-30 | -34,-34 | -42,-32 |
| c7 | 214° | -25,-31 | -27,-28 (h) | -33,-41 | -36,-38 (h) | -33,-41 | -38,-40 (h) |
| c8 | 236° | -19,-42 (h) | -20,-34 (h) | -25,-54 (h) | -27,-46 (h) | -25,-55 (h) | -28,-48 (h) |
| c9 | 259° | -6,-46 (h) | -4,-39 (h) | -8,-59 (h) | -5,-52 (h) | -8,-60 (h) | -5,-55 (h) |
| c10 | 281° | 4,-46 (h) | 4,-39 (h) | 5,-59 (h) | 5,-52 (h) | 5,-60 (h) | 5,-55 (h) |
| c11 | 304° | 14,-42 (h) | 13,-36 (h) | 18,-54 (h) | 17,-48 (h) | 18,-55 (h) | 18,-50 (h) |
| c12 | 326° | 19,-36 | 21,-32 (h) | 25,-48 | 28,-43 (h) | 25,-48 | 30,-45 (h) |
| c13 | 349° | 25,-31 | 26,-28 | 33,-41 | 34,-37 | 33,-41 | 36,-39 |
| c14 | 11° | 26,-26 | 25,-23 | 34,-34 | 33,-30 | 34,-34 | 35,-32 |
| c15 | 34° | 23,-21 | 21,-18 | 30,-28 | 28,-24 | 30,-28 | 30,-25 |

## The mouth moves during the swing: follow it per frame

Korath's attack cycle names no strike frame, so it free-runs on the animation clock (10 frames x 8 ticks = 80
ticks against an 81-tick swing gap): the frame on screen when a jet starts is arbitrary and drifts. Over one cycle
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
- L4 and L5: the L6 marks scaled by body height (Classic 0.76 / 0.99, Modern 0.71 / 0.95), checked by eye, within
  about 6-8 px.
- Check sheets: `check-L<level>-<look>-<half>.jpg`, every heading at attack frames 0, 3 and 6, the mouth ringed
  (cyan seen, magenta hidden). Rebuild: `uv run --no-project --with numpy --with pillow python -I build_table.py`.
