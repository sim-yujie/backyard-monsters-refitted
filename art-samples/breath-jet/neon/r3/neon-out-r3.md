### 1. Final Ranking & Owner One-Liners

* **Modern:** **1. A — Furnace Lance** (narrowly overtakes B on cohesion, impact silhouette, and point-blank clarity) · **2. B — Blister Whip** (still has the best 100%-scale billowing fire weight, but round-3 repaints introduced a mouth seam and impact blowout).
* **Classic:** **1. A — Furnace Lance** (clear winner) · **2. B — Blister Whip**.

**For the owner:**
* **A — Furnace Lance:** *"A surgical, high-velocity blast that reads cleanly at every range and deflects off the flyer like a real blowtorch."*
* **B — Blister Whip:** *"A chunky, ferocious dragon-breath torrent with huge level-6 presence once its mouth seam and splash bloom are reigned in."*

---

### 2. Round-2 Fix Audit

* **Landed:** Modern ink (`0.55`, `+4% / +8%`) and `0.55` glow cap; L4–L6 growth; hidden-mouth root/flare (`-5 px`, `1.15x`); cutting slag; point-blank body cropping (zero accordion squash); **A**'s `1.25x` body, hot under-strip, and asymmetric deflected splash ([A-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/A-stills-modern.png)).
* **Partial:** Inkless L5/L6 ember streaks avoid clutter but barely register at 100%; point-blank still crowds Fomor on **B** ([B-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-stills-modern.png)).
* **Made things worse:**
  1. **Classic `coreStop = 0.62`** bleached both jets into pale `#FFF6C8` parchment with crusty dark edges ([B-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-stills-classic.png), [A-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/A-stills-classic.png)).
  2. **B's solid throat-cone repaint** created a flat-butt cream stub sticking out of Korath's jaw and a hard straight cut seam into the body ([B-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-stills-modern.png), [B-timeline-L6-classic-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-timeline-L6-classic-2x.png)).
  3. **B's dense splash repaint** over-corrected into an oversized cream/yellow snowball that swallows Fomor's face.
  4. **B's band 2/3 alternation** exposed a near-breaking mid-body pinch at `140–250 ms` ([B-timeline-L6-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-timeline-L6-modern-2x.png)).
  5. **A's travel crop (`70 ms`)** shears the advancing front flat instead of capping it with the repainted tip ([A-timeline-L6-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/A-timeline-L6-modern-2x.png)).

---

### 3. Remaining Problems (Ranked, Code-Only Fixes)

*No repaints needed; every remaining issue is fixable in code.*

#### A — Furnace Lance
1. **Flat-sheared leading front during travel (`70 ms`):** Draw the painted tip sprite (`38–44 px`, scaled by level) anchored at the advancing front while `t < landsMs`, and feather-fade the body's leading `18%` (`smoothstep(1.0, 0.82, u / progress)`) beneath it.
2. **Bleached Classic impact & core:** Raise Classic `coreStop` `0.62 -> 0.84`; warm Classic main to `#C8220A / #F55A10 / #FF8C1A` and core to `#FFF0A8 / #FFBC2E / #FF6A14`; raise Classic under-strip alpha `0.50 -> 0.65` and add an inkless `#F55A10` impact underlay (`scale 1.08x`, `alpha 0.70`).
3. **Mid-body waist & reverse taper (`250 ms`, medium still):** Overlap band tiles `22%` (`step = 0.78 * tileLen`), enforce a `0.95 -> 1.10` root-to-tip taper, and widen the under-strip `0.50x -> 0.62x` of body thickness.
4. **Spiky `20 ms` mouth tuft & slightly rigid steep-up ([A-levels-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/A-levels-modern.png)):** Scale mouth `X 0.80 / Y 0.70 -> X 0.92 / Y 0.78` (root tucked `10 px`, body `14 px`), and add `±3.5 px` perpendicular sine sway (`1.5` cycles, damped to `0` at root/tip).

#### B — Blister Whip
1. **Hard mouth-to-body cut seam & protruding butt:** Tuck mouth root deeper (`6 -> 14 px`), trim mouth scale (`X 1.0 / Y 0.76 -> X 0.82 / Y 0.62`), alpha-feather the mouth's outer `35%` (`smoothstep(1.0, 0.65, u)`) and inner `12%`, and draw the body (`14 px` into jaw) over the mouth's outer half.
2. **Oversized, blown-out splash:** Reduce impact growth `0.85 / 1.05 / 1.28 -> 0.72 / 0.88 / 1.05`, clamp point-blank (`<90 px`) impact scale to `lerp(0.55, 0.90)` and max alpha `0.78`, and raise `coreStop` to `0.84` Classic / `0.76` Modern so fiery orange fills the outer `45%`.
3. **Severe mid-body pinch (`140–250 ms`):** Overlap band tiles `28%` (`step = 0.72 * tileLen`) and add a continuous `0.55x` hot under-strip (Modern additive gold `0.30`, Classic `#FF7A18` at `0.55`).
4. **Classic beige wash & faint L5/L6 embers:** Apply the same Classic ramp (`coreStop 0.84`), drop Classic ink alpha `0.68 -> 0.58`, and boost L5/L6 embers to `1.35x` scale, `0.85` alpha, offset `8–16 px` off-axis.

---

### 4. Classic: Clearly Visible Fire at Full Strength?

**No — clearly visible, yes; full-strength fire, no.** Both takes now pop cleanly off the dirt at 100% ([A-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/A-levels-classic.png), [B-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r3/B-levels-classic.png)). However, because the grayscale paintings are heavily `>0.65` luminance, `coreStop = 0.62` dumps ~75% of the area into flat `#FFF6C8` beige/cream and squeezes `#D92B11 / #F25416` into a 1–2 px rim beside `0.68` ink. Next to Korath's rich orange lava cracks, Classic reads bleached—especially on B's solid splash/cone (A's `#FF9424` under-strip partially saves its body). Raising `coreStop` to `0.84` fixes this immediately.

---

### 5. Timing (~1 s Swing Cadence)

**Right ballpark—keep A, tighten B slightly.** A ~45% active duty cycle leaves ~550 ms of dead air so every swing reads as a discrete blast rather than a continuous beam.
* **A (`115 ms` lands / `450 ms` total):** Spot-on; keep (`110 / 450 ms` optional for extra snap), mouth cutoff around `310 ms`.
* **B (`130 ms` lands / `490 ms` total):** Slightly tail-heavy (`470 ms` is a ghost smudge). Trim to **`120 ms` lands / `465 ms` total**, mouth cutoff at `~330 ms`.
