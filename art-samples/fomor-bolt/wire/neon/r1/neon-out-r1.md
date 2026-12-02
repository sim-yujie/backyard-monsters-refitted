**1. Readability & Verdict: Needs colour tweak.**
At 100% zoom ([classic-full-100pct.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-wire/.scratch/fomor-wire/neon/r1/classic-full-100pct.png)), the bolt reads dimmer than the autumn leaves on the olive ground. Over Fomor's purple/mauve body and cluttered purple-brown buildings ([classic-defenders-pair-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-wire/.scratch/fomor-wire/neon/r1/classic-defenders-pair-2x.png)), the `#E28AD0` → `#BA5EA8` orchid core blends into his skin/wing tones while the wide dark ink swallows the thin spiky core, reading like a dark scratch rather than spit.

**2. Recommended Classic Tweak**
Lift birth value to a chalky, dusty blush-rose and warm the hue slightly toward berry-rose so it separates cleanly from Fomor's purple body without going neon or drifting into Bandito's cool lilac:
- **Core ramp (birth → death):** `#F5C4DA` → `#CF6B9A` (core alpha `1.0`)
- **Ink ramp (birth → death):** `#2E091E` → `#4A1432`
- **Ink scale:** tighten from `+12% L / +25% W` to `+8% L / +15% W` so the outline frames the bolt instead of choking the core at 100% zoom.

**3. Launch Flash over Fomor's Face**
At `3.6 px` ahead of the mouth, over half the `18 px` flash sits directly across Fomor's snout and eyes ([classic-buildings-pair-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-wire/.scratch/fomor-wire/neon/r1/classic-buildings-pair-2x.png), [still-classic-200pct.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-wire/.scratch/fomor-wire/neon/r1/still-classic-200pct.png)), reading as tangled dark-outlined static on his face without Modern's glow to lift it. Push it to **`8–10 px`** ahead of the mouth (or shrink to `14 px` at `7–8 px` offset) and soften its ink (~`0.6` ink alpha) so it reads as a crisp muzzle pop leaving his jaws.
