### Verdict

**Yes — a small, Level 4–only change inside take a fixes the rope read without touching Levels 5 or 6 or painting new art.**

---

### Why Level 4 Reads as a Rope (from the footage)

Comparing [l4-modern-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-modern-strip.png), [l4-classic-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-classic-strip.png), and [l4-modern-fade.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-modern-fade.png) against [l6-modern-reference.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l6-modern-reference.png) shows three things compounding at 130–170 px spans:

1. **The `cone4` painting fights the wedge silhouette.** `cone4@100` is natively narrower (`420 × 150`, 2.80:1 vs `cone6@100`'s `338 × 150`, 2.25:1), stays nearly parallel through its first half, has heavy charred outer edges pinching a narrow inner vein, and ends in a dark-rimmed knot/bulb. In [l4-classic-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-classic-strip.png) (frames 1–6) it reads unmistakably like a twisted fiery rope/whip, not a flaring wedge. Widening `cone4` alone just makes a thicker rope.
2. **At 130–170 px, `far = 32` destroys the opening angle.** A 32 px far end at a 150–170 px span is a **4.7:1 to 5.3:1** aspect ratio (vs **2.1:1 to 2.7:1** at L6), pulling painted flame tongues lengthwise into parallel strands.
3. **60% fade-thinning collapses L4 into a thread.** With `thin` shrinking to `0.40` and **zero smoke** to cushion the silhouette, L4 drops to `12.8 px` across the cell height—producing the brown-orange wire in [l4-modern-fade.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-modern-fade.png) and frame 8 of [l4-classic-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-classic-strip.png) (whereas L6's `62 × 0.40 = 24.8 px` still holds a clean tapered shape in frame 12 of [l6-modern-reference.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l6-modern-reference.png)).

---

### Concrete Recommendation (Level 4 Only)

In [breathJet.ts](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/web/src/game/attack/breath/breathJet.ts) (`U` and `jetPieces`), make **three coupled L4-only adjustments**:

1. **Use `cone6` at Level 4**
   - `U.cone`: `{ 4: "cone6", 5: "cone6", 6: "cone6" }`
   - Gives L4 the exact straight-flaring Cinder-Wedge triangle and widening molten core the owner picked, unifying L4–L6 into one visual family in both Modern and Classic.

2. **Add a span-proportional floor to `far` at Level 4 (non-short spans), capped at `40`**
   - Keep `U.far[4] = 32` (so short spans `< 65 px` stay `32 × 0.7 = 22.4 px`, and medium spans `65–114 px` stay `32 px`).
   - For `level === 4 && !short`:
     ```ts
     far = Math.min(40, Math.max(U.far[4]!, span * 0.28));
     ```
   - Why `0.28` and cap `40`: `1 / 0.28 ≈ 3.57` keeps `cone6` (native 2.25:1) right at the same `~1.6×` distortion limit as `MAX_SQUASH`, ramping smoothly from `32` at 114 px to `36.4` at 130 px and capping at `40` from 143 px onward—staying clearly narrower than L5 (`46`).

3. **Less thinning during the 300–400 ms fade at Level 4**
   - Replace the `0.6` thinning factor with **`0.35` at Level 4** (thins to **65%** width instead of 40%; L5 and L6 stay at `0.6` / 40%):
     ```ts
     const thinDrop = level === 4 ? 0.35 : 0.6;
     const thin = 1 - thinDrop * smooth((t - JET_HOLD_MS) / (JET_DIES_MS - JET_HOLD_MS));
     ```
   - At `far = 40`, L4's end-of-fade far width is **`26 px`**, matching L6's clean end-of-fade width (`24.8 px`) while alpha fades to zero on the exact same 300–400 ms clock.

#### Parameters intentionally left **unchanged** at Level 4
- **Mouth flare (`0.9×`)**: keeping the jaw end tight is what creates the narrow-to-wide wedge contrast.
- **Burst (`0.85×`)**: `30 × 0.85 × 0.75 = 19.1 px` is ~48% of `far = 40`—almost identical to L5's burst-to-far ratio (`22.5 / 46 = 49%`).
- **Smoke (`0`), embers (`1` at `0.8×`), additive cone pass (`none`), timing (`120 / 300 / 400 ms`), `SHORT_SPAN` (`65`), `cagedCap` (`0.7`)**: keeping these unchanged preserves an unmistakable L4 → L5 → L6 upgrade ladder (L4 = lean pure-fire wedge; L5 = wider `46 px` wedge + 2 smoke puffs + larger burst/mouth/ember; L6 = `62 px` + 3 smoke puffs + 2 embers + additive molten glow).

#### Effective Level 4 Widths (Before vs After)

| Case | Before (`cone4`, `32`, 40% fade) | After (`cone6`, `min(40, max(32, span * 0.28))`, 65% fade) | L5 Reference (`cone6`, `46`) |
| --- | --- | --- | --- |
| Short span (`< 65 px`) | `22.4 px` | `22.4 px` *(unchanged)* | `32.2 px` |
| Mid span (`100 px`) | `32.0 px` (3.1:1) | `32.0 px` (3.1:1) | `46.0 px` |
| Flyer near (`130 px`, hold) | `32.0 px` (4.1:1) | **`36.4 px` (3.6:1)** | `46.0 px` (2.8:1) |
| Flyer typical (`150 px`, hold) | `32.0 px` (4.7:1) | **`40.0 px` (3.75:1)** | `46.0 px` (3.3:1) |
| Flyer max (`170 px`, hold) | `32.0 px` (5.3:1) | **`40.0 px` (4.25:1)** | `46.0 px` (3.7:1) |
| Late fade (`t = 380 ms`, `160 px`) | `14.8 px` (10.8:1 wire) | **`27.5 px` (5.8:1 dying wedge)** | `21.3 px` (+2 smoke) |

---

### What to Look For in the Before/After Film

1. **Hold frames (frames 2–5, ~130–260 ms) in both Modern and Classic:**
   - The upper and lower edges should diverge steadily from Korath's jaw to the flyer as a **straight-sided fiery triangle**, with the bright yellow-orange core widening into ragged flame tongues—no dark pinched waist in the first half and no knotted bulb at the tip.
   - Check **Classic** specifically: the heavy dark "braided rope" look in frames 1–6 of [l4-classic-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-classic-strip.png) should be completely gone.
2. **Launch frame (frame 0, ~40–50 ms):**
   - Should read as a small, bright flaring gout coming out of his mouth (a scaled-down version of frame 5 in [l6-modern-reference.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l6-modern-reference.png)) rather than a stubby dark-rimmed baton.
3. **Fade frames (frames 6–8, ~300–400 ms, matching [l4-modern-fade.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/neon-l4/l4-modern-fade.png)):**
   - The cone should dissolve in opacity while **keeping its tapered wedge shape**—never collapsing into a hair-thin striated fiber in the final 2 frames before vanishing.
4. **Tier separation against Level 5 (side-by-side at ~150 px span):**
   - L4 should still clearly read as a tier below L5: noticeably leaner at the flyer (`40 px` vs `46 px`), cleaner/drier (no billowing smoke puffs), and a smaller impact flash. If L4 ever feels *too* close to L5 at 150 px, dial only the cap down from `40` to `38` (leaving `cone6` and `0.35` fade thinning as recommended).
