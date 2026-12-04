### 1. Final Ranking
- **Modern:** 1. **A (Furnace Lance)** — 2. **B (Blister Whip)**
- **Classic:** 1. **A (Furnace Lance)** — 2. **B (Blister Whip)**

The round-3 Classic ramp, A's leading spearhead at 70 ms, and the 4 px tuck with stronger root feathering all landed cleanly. A wins both themes on clarity, cohesion, and real-distance readability.

### 2. Quotable Sentences for the Owner
- **A (Furnace Lance):** *"A pressurized furnace lance that reads unmistakably as a directional breath jet from point-blank cage fights to long-range defense without burying either monster."*
- **B (Blister Whip):** *"A wilder, lashing flamethrower whip with strong mid-range energy, though its dense burst crowds close-quarters hits."*

### 3. Show the Owner As Is?
- **A (Furnace Lance):** **Yes** for the take itself—[A-pick-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/A-pick-sheet.png), levels, and timelines are ready to present. *Caveat:* omit or re-render [A-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/A-stills-modern.png) and [A-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/A-stills-classic.png) first—their composite draws the body taper backwards (wide cone at Korath pinching to a thin neck before Fomor), contradicting the pick sheet and timeline.
- **B (Blister Whip):** **No.**
  - **Blocker:** The opaque pale-cream impact burst swallows Fomor's face at ~45 px (L5–L6 in [B-pick-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/B-pick-sheet.png)) and fades into a muddy grey-beige decal at 400 ms ([B-timeline-L6-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/B-timeline-L6-modern-2x.png), [B-timeline-L6-classic-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/B-timeline-L6-classic-2x.png)); [B-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/B-stills-modern.png) and [B-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r4/B-stills-classic.png) also share the inverted-taper / hard-clipped mouth composite bug.
  - **Code-only fix:** Switch B's burst core to additive (`lighter`) or drop its solid center alpha to `0.45–0.55`, and lower its point-blank burst cap from `0.78` to `0.58` (plus fix the `*-stills-*` body orientation).

### 4. Caged ~45 px Distance Readability
- **A (Furnace Lance):** **Reads as a breath jet** across L4–L6 (Modern and Classic). The compact nozzle, continuous hot core, and open flame-lick splash preserve clear mouth-to-target directionality.
- **B (Blister Whip):** **Borderline at L4; collapses into a blob at L5–L6** (Modern and Classic). The bushy mouth flare, wide whipped body, and opaque cream burst crowd into a shaggy flame clump that hides the jet shaft.
