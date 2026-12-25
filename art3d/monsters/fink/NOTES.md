# Fink · C4

Large stills only, to the same standard as Pokey (25 Dec). `sheets/` and the game still hold the earlier Fink.

- `build.py` holds the poses (timing, feet and blade paths of the earlier model), `sculpt.py` the head, neck, blades and legs, `shell.py` the shell.
- The shell's folds are the portrait's own: `unroll.py` (run once) flattens the painted shell from the hole to the rim into colour and height
  (`paint/shell.npz`). The portrait shows one half, so the other half is the same chart, bent a little.
- The head, neck, blades and legs are sculpted and coloured by hand; no portrait paint on them.
- The game's camera looks lower than the portrait's, so the shell's top looks flatter than in the painting.
- Back of the skull, rear legs and underside are our own idea: the portrait doesn't show them.
- Left to do: the plate under the middle right leg is thin and creased; the skull's top is plainer than the portrait's; the two blades of a pair read as one from the front.
