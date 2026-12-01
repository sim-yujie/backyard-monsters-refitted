### 1. Final Pick
- **Modern:** **`r2`** ([raw-r2.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/raw-r2.png)) — drops the F1 star, keeps a crisp 100% bolt-tip read, and breaks up the impact hub without `r1`'s hollow donut ring.
- **Classic:** **`r2`** ([raw-r2.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/raw-r2.png)) — **keeps sharing the Modern painting**; `r2`'s brighter bolt nose reads better unlit than `r1`, and `r2`'s impact avoids `r1`'s muddy hollow center.

### 2. Ready to Wire
- **Modern:** **Yes** — [clip-r2-modern-tile.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/clip-r2-modern-tile.png) reads sharply at 100% with 0.00% white-out and clean face clearance.
- **Classic:** **No** — pairing the dark dusty-plum palette (`#CE7AB8->#A84E94`, no glow) with the newly grey-carved art drops 100% bolt and impact contrast too low over brown grass and purple buildings ([clip-r2-classic-tile.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/clip-r2-classic-tile.png)); lift the hex before wiring.

### 3. Remaining Code-Only Tweaks (Ranked)
**Modern**
1. **L1 gap clearance:** Launch `18 px` at `20%` mouth offset, bolt `28 px` (prevents tip-to-tail overlap in [l1-modern-insitu.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/l1-modern-insitu.png) while staying off Fomor's face).
2. **Faster muzzle clear:** Launch `42 fps` (clears before the bolt exits on L1 and reduces 110 ms cadence clutter).
3. **Tighter impact:** Impact `32 px`, ink `#220220->#3E063B` for sharper silhouette separation over dense targets.
- *Note for later (repaint):* Widen launch F2–F4 at the mouth base and shorten its front spike so it reads less like a narrow dart/tongue.

**Classic**
1. **Restore 100% legibility:** Core `#E28AD0->#BA5EA8`, ink `#22051F->#3C0D36` (alpha `1.0`, zero glow) so mid-flight bolts and impacts pop off olive-brown grass and purple trim without turning chalky.
2. **L1 gap clearance:** Launch `18 px` at `20%` mouth offset, bolt `28 px` ([l1-classic-insitu.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/fomor-bolt/.scratch/neon-r2/l1-classic-insitu.png)).
3. **Snappier cadence:** Launch `42 fps`, impact `32 px`.
- *Note for later (repaint):* Same wider, less dart-like launch base as Modern.

### 4. Top Issue Overall
Classic's current unlit palette (`#CE7AB8->#A84E94`) combined with the newly grey-carved painting leaves the 100% bolt and impact too dim against the brown yard and purple buildings, requiring a code-only hex lift before shipping.
