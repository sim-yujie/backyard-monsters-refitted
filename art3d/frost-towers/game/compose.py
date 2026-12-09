"""compose.py : lays the Frostmaw towers' idle glow out as whole-scene cells, `L<n>-cell-NN.png`, for
`export3d_buildings.py` (moves "cells", as the Inferno store's glow).

    uv run --no-project --with numpy --with pillow python -I compose.py <render dir> [<render dir> ...]

Cell 0 is the still (`L<n>-base.png`). Cell i is the still with only the glowing materials (`L<n>-_mask.png`, neon's
PULSE materials alone, anything in front of them held out) taken from `L<n>-_pulse-NN.png`, so nothing but the crystals
and runes ever changes (neon's own loop rule, art-check rule 6). The pulse renders cover only a box round the mask.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def load(p):
    return np.asarray(Image.open(p).convert("RGBA")).astype("float32")


for d in map(Path, sys.argv[1:]):
    for base_p in sorted(d.glob("L?-base.png")):
        stem = base_p.name.removesuffix("base.png")
        pulses = sorted(d.glob(f"{stem}_pulse-*.png"))
        if not pulses:
            continue
        base = load(base_p)
        m = load(d / f"{stem}_mask.png")[..., 3:4] / 255
        Image.fromarray(base.astype("uint8"), "RGBA").save(d / f"{stem}cell-00.png")
        changed = 0
        for i, p in enumerate(pulses, 1):
            assert p.name == f"{stem}_pulse-{i:02d}.png", p
            fr = load(p)
            out = base.copy()
            out[..., :3] = base[..., :3] * (1 - m) + fr[..., :3] * m
            out = np.clip(out + 0.5, 0, 255).astype("uint8")
            changed = max(changed, int((np.abs(out.astype("int16") - base.astype("int16")).max(axis=2) > 2).sum()))
            Image.fromarray(out, "RGBA").save(d / f"{stem}cell-{i:02d}.png")
        print(d.name, stem, "cells", len(pulses) + 1, "most px changed in a cell", changed)
