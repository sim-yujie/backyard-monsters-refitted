### 1. Ranking & Two Picks

**Go forward to Classic repaint: #1 `wedge` (Cinder-Wedge) and #2 `torrent` (Magma Furnace Torrent).**

1. **`wedge` (Pick 1)** — *"The only take that nails heavy, Krampus-grade dragon-breath weight, obvious level growth, and a readable caged Fomor face out of the box."*
2. **`torrent` (Pick 2)** — *"The cleanest, fiercest painterly furnace fire; once code stops burying its core under dark billow stamps, it becomes a razor-sharp counterpart to `wedge`."*
3. **`lava` (Cut)** — *"Liquid globs and dark slag chunks muddy the fire core and visually merge into Korath's cracked-lava hide at game zoom."*
4. **`belch` (Cut)** — *"A string of separate billows breaks into fireball beads at medium range, reads like sausage links at 90 px, and buries Fomor's face up close."*

---

### 2. Top Remaining Fixes (Code-Only)

#### Pick 1: `wedge`
1. **Oversized, symmetric opaque soot puffs** (dominate caged L6 and linger at 420 ms): Cut puff count from 4 to `0` (L4) / `2` (L5) / `3` (L6); scale `0.55–0.70x`; peak alpha `0.48`; stagger spawns (`+40 / +90 ms`), random rotation `±28°`, upward drift `-18 px` Y, fade to `0` alpha by `390 ms`.
2. **60 ms mid-flight "floating fireball"**: During travel (`15–110 ms`), hold cone Y-scale at `0.65x` ramping to `1.0x` by `130 ms`, boost mouth flare to `1.10x`, and delay all smoke puffs until `130 ms`.
3. **L5 → L6 grows mostly in smoke, not fire**: Set cone Y-scale to `0.85x` (L4 medium cone), `0.82x` (L5 massive cone), `1.05x` (L6 massive cone) plus an L6 additive core pass (`alpha 0.25`).
4. **C-splash overlaps Fomor's cheek & needs Krampus-grade impact snap**: Shift C-splash anchor `-10 px` back along the jet vector toward Korath; add an additive flash pass (`alpha 0.45 → 0`, `120–190 ms`).
5. **Mouth-flare rock-collar edge (`wedge-sheet` bottom-left)**: Crop the leftmost `18%` of the mouth-flare subrect in code and anchor `-6 px` inside Korath's jaw at `0.85x` scale so only fire protrudes.

#### Pick 2: `torrent`
1. **Mid-jet billow stamps bury the white-yellow core**: Render flame billows **behind** the main cone (not on top), cut to `0` (L4) / `1` (L5) / `2` (L6), offset `±8 px` off-centerline at `0.65` alpha so the bright cone spine stays unbroken.
2. **Small, tight C-splash covers Fomor's face**: Scale C-splash non-uniformly (`X: 0.90x, Y: 1.35x`) so its open arc frames Fomor's rim, and offset anchor `-12 px` back toward Korath.
3. **Subtle L4 → L6 growth & skinny L4 tube at 150 px**: Set cone Y-scale to `0.95x` (L4), `1.30x` (L5), `1.65x` (L6); add L6 additive core glow (`alpha 0.25`) and scale embers `3 / 6 / 10`.
4. **4 mirrored "crab-leg" smoke puffs (220–420 ms)**: Reduce to `0 / 2 / 3` puffs, scale `0.65–0.80x`, peak alpha `0.50`, stagger (`140 / 190 / 240 ms`), alternate sprites + horizontal flip + `±30°` rotation, drift `-16 px` Y, fade out by `390 ms`.
5. **Dark cut-end at caged span (<65 px)**: Enlarge mouth flare to `1.15x` additively (`alpha 0.85`) over the cut seam and bias the clipped slice `15%` closer to the mid-core (squash `≤ 1.4x`).

---

### 3. Fomor's Face at Caged Span (~45 px)

- **`wedge`: Readable** — Both eyes, snout, and teeth show cleanly inside the wide C-splash, though the oversized dark soot puffs crowd his brow/wings. **Fix:** Apply smoke reduction above + cap caged cone Y-scale at `0.88x` and anchor C-splash `-8 px` toward Korath.
- **`torrent`: Partially obscured** — The small, bright spiky C-splash sits squarely over Fomor's left eye and snout. **Fix:** Widen C-splash vertically (`Y: 1.35x`), pull anchor `-12 px` toward Korath, and clamp caged cone Y-scale to `0.80x`.

---

### 4. Level Growth (L4 → L6)

- **`wedge`: Obvious L4 → L5, too subtle L5 → L6.**
- **`torrent`: Too subtle overall** (especially L5 → L6; L4 looks too thin at 150 px).

**Target ladder (both picks):**

| Level | Far-end width (world px) | Cone Y-scale (`wedge` / `torrent`) | Billows | Smoke puffs | Embers | Additive core |
|---|---|---|---|---|---|---|
| **L4** | `26 px` | `0.85` (med) / `0.95` | `0` | `0` | `3` | No |
| **L5** | `38 px` | `0.82` (mass) / `1.30` | `0` / `1` | `2` | `6` | No |
| **L6** | `52 px` | `1.05` (mass) / `1.65` | `0` / `2` | `3` | `10` | `0.25` alpha |

---

### 5. 100% Zoom Risks (~80 px Korath)

- **Stickers:** Symmetric floating smoke puffs at `340–420 ms` (both picks) and `wedge`'s rocky mouth-flare collar if unclipped.
- **Blobs:** `wedge`'s clipped cone at `60 ms` (reads as a dark-rimmed fireball) and `torrent`'s tight unscaled caged C-splash (reads as a spiky star dot).
- **Smudges:** `torrent`'s mid-jet billow overlays darkening the core into a brown-crimson caterpillar, and `wedge`'s opaque black soot lobes overshadowing the caged flame.

---

### 6. Classic Repaint Prompts

#### `wedge` Classic Prompt
> Repaint the reference Modern sprite sheet (`wedge-sheet.png`) in the 2009 Flash pre-rendered 3D Classic style. Keep the **exact layout, piece positions, sizes, silhouettes, and solid `#FF00FF` magenta background** with crisp zero-fringe edges. Shift from glossy modern saturation to a **dustier, darker, pre-rendered 3D palette**: warm cream-gold incandescent cores, tarnished amber-orange mid-flames, burnt rust-crimson outer tongues, and matte charcoal-umber soot with soft dusty shading (never pure pitch-black). Soften the rock-like petals on the bottom-left mouth flare into dark charred ember-licked smoke inside the exact same silhouette. Preserve strong bright-core-to-dark-soot contrast so the cone still pops unmistakably as intense fire over dark brown-olive grass.

#### `torrent` Classic Prompt
> Repaint the reference Modern sprite sheet (`torrent-sheet.png`) in the 2009 Flash pre-rendered 3D Classic style. Keep the **exact layout, piece positions, sizes, silhouettes, and solid `#FF00FF` magenta background** with crisp zero-fringe edges. Replace the glossy saturated painterly finish with **grittier, slightly desaturated pre-rendered 3D fire**: bright pale-gold continuous inner cores, dusty ochre-orange bodies, deep brick-crimson flame licks, and smoky charcoal-brown ash puffs. Keep the C-splash arcs and streaking embers sharp and high-value at their bright inner edges so the stream clearly reads as scorching molten fire—never muddy brown—against dark brown-olive grass.
