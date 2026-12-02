### 1. Rankings & Owner Verdicts

- **Modern:** **1. B Blister Whip (`t2`)** > **2. A Furnace Lance (`t1`)** > **3. C Slag Torch (`t3`)**
- **Classic:** **1. B Blister Whip (`t2`)** > **2. A Furnace Lance (`t1`)** > **3. C Slag Torch (`t3`)** *(closer between `t2` and `t1`: `t1`'s simpler silhouette clogs less with dark ink at 100%, but `t1` still reads like a taut rusty rope on long aims, whereas `t2` unmistakably reads as billowing fire).*

**Owner verdicts:**
- **B Blister Whip (`t2`):** "The only take whose undulating body and target-wrapping silhouette genuinely read as roaring dragon-style fire breath rather than a beam or rope—with a cleaner impact belly and lighter ink, this is our winner."
- **A Furnace Lance (`t1`):** "Crisp, menacing, and cleanest out of the mouth at 100% zoom, but its ruler-straight spine and comic starburst impact flirt too closely with golden lightning in Modern and burnt rope in Classic."
- **C Slag Torch (`t3`):** "The hollow twin-rail body reads as barbed plasma wire and the crescent impact reads as a sword slash—cut this direction."

---

### 2. Top Two Takes: Ranked Fixes

#### #1 — B Blister Whip (`t2`)
1. **Hourglass pinch past the mouth** ([t2-levels-medium-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-levels-medium-modern-2x.png), [t2-levels-medium-classic-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-levels-medium-classic-2x.png)): The stream necks down thin 1/3 out, disconnecting mouth from tip.
   - **Code fix:** Drop band 1; alternate bands 2–3 (`75 ms`), raise body width `1.22x` with a steady taper (`1.05x` root → `1.15x` tip), and overlap body `-10 px` deeper into the mouth flare.
2. **Hollow "crab-claw" impact** ([t2-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-modern.png), [t2-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-classic.png)): The empty inner curve and long hooked tips read like a fiery skeleton hand grabbing Fomor.
   - **Repaint** ([t2-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-sheet.png), bottom-right impact): Keep the C-arc wrapping the flyer, but fill its hollow center with a dense white-hot splash core and rolling flame billows; shorten and blunt the outer hooked claws by ~30%. *(Temp code fallback: stamp a `0.65x` tip core at `0.75` alpha in the hollow center.)*
3. **Heavy ink outline turns curls into dark brambles** ([t2-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-levels-classic.png), [t2-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-modern.png)): Full-opacity black ink clogs interior flame curls.
   - **Code fix:** Set ink alpha `0.55` (Modern) / `0.68` (Classic), shrink ink spread by `-1 px` (1 px max), tint `#240804` (Modern) / `#2A0805` (Classic).
4. **Wide 3-pronged mouth cup detaches at snout** ([t2-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-modern.png) right): Pinpoint root flares too wide into separate prongs.
   - **Code fix:** Scale mouth flare to `X 1.0x / Y 0.76x` and tuck root `-6 px` into Korath's jaw. *(Optional repaint on [t2-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-sheet.png) bottom-left: broaden the pinpoint root into a solid glowing throat cone with tighter side licks.)*
5. **Muddy Classic body** ([t2-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-levels-classic.png)): Body stays dark brown-orange with no yellow spine.
   - **Code fix:** Drop Classic gradient-map core stop to `0.62` and apply Q3's hex ramp.
6. **Short-aim overlap** ([t2-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-modern.png) left): See Q5.

#### #2 — A Furnace Lance (`t1`)
1. **Rigid straight spine reads electric/rope** ([t1-levels-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-levels-modern.png) cols 3–4, [t1-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-levels-classic.png) col 3): Too stiff and linear.
   - **Code fix:** Drop band 3; alternate bands 1–2 (`65 ms`) with Y-flip, `1.22x` width, and `±4 px` traveling lateral wave offset.
2. **Comic starburst impact reads electric** ([t1-levels-medium-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-levels-medium-modern-2x.png), [t1-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-stills-modern.png)): Symmetrical 360° spikes feel like a spark flash, not washing flame.
   - **Repaint** ([t1-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-sheet.png), bottom-right impact): Replace the radial starburst with an asymmetric deflected fire splash—bright hot contact pad flattening against the flyer, sweeping flame tongues back-and-outward around its body.
3. **Dumbbell waist on medium real stills** ([t1-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-stills-modern.png) right, [t1-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-stills-classic.png)): Oversized muzzle flare + thin mid-shaft + big starburst.
   - **Code fix:** Scale mouth flare `X 0.80x / Y 0.70x`, widen body `1.25x`, start body `-12 px` inside the muzzle cone.
4. **Mid-stream knot gaps** ([t1-levels-medium-modern-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-levels-medium-modern-2x.png)): Dark notches from band 3's pinches.
   - **Code fix:** Drop band 3; add a `0.35`-alpha additive warm-gold core ribbon (Modern) or `0.50`-alpha `#FF9424` under-strip (Classic).
5. **Cold rusty Classic body** ([t1-levels-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-levels-classic.png)): Cooler than Korath's own magma cracks.
   - **Code fix:** Lower core threshold to `0.60` + use Q3 ramp.

---

### 3. Classic Readability & Hex Ramps

**No.** The silhouette reads over grass, but it reads as **burnt clay/rusty vine**, not full-strength fire—and in [t1-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-stills-classic.png) and [t2-stills-classic.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-classic.png), Korath's own lava cracks glow hotter than his breath. Classic needs saturated vermilion outer contrast against olive grass and a hot cream-gold core running down the body (pull the gradient-map core stop down to `0.62`):

- **Ink:** `#2A0805` (alpha `0.68`)
- **Main (outer flame):** Birth `#D92B11` | Mid `#F25416` | End `#9E220E`
- **Core (inner flame):** Birth `#FFF6C8` | Mid `#FFD24A` | End `#FF9424`

---

### 4. Growth L4 → L5 → L6

**Barely visible at 100% zoom** across all three sheets—differences vanish in combat. Increase spread sharply:

| Level | Body Thickness | Mouth Flare | Impact Burst | Modern Glow Alpha |
| :--- | :---: | :---: | :---: | :---: |
| **L4** | `0.85x` | `0.80x` | `0.85x` (~29 px) | `0.38` |
| **L5** | `1.10x` | `1.00x` | `1.05x` (~36 px) | `0.50` |
| **L6** | `1.40x` | `1.25x` | `1.28x` (~44 px) | `0.65` |

---

### 5. Short Aim & Steep Hidden-Mouth Aim

- **Short aim — Fails** ([t1-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t1-stills-modern.png) left, [t2-stills-modern.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-stills-modern.png) left): Full-scale pieces stack into a noisy thicket that erases Fomor's face.
  - **Code fix** (`d < 90 px`, `t = clamp((d - 28) / 62, 0, 1)`): UV-**crop** the body band from root instead of squashing X-scale below `0.65x`; scale mouth flare `lerp(0.55, 1.0, t)` (fade to `0.45` alpha below `45 px`); scale impact `lerp(0.75, 1.0, t)` capped at `0.88` alpha.
- **Steep hidden-mouth — Works well** (col 4 in all `*-levels-*.png`): Drawing the root under Korath nails 3D depth, just looks slightly pinched where it peeks past his neck.
  - **Code fix:** Shift root `5 px` lower behind his shoulders so the wider flare collar peeks past his spikes; add a subtle behind-Korath neck rim bloom (`r = 22 px`, `#FF6A1A`, additive alpha `0.35` Modern; in Classic, boost hidden mouth flare `1.15x` so `#FFD24A` tongues lick past his shoulders).

---

### 6. Solid Slag Piece (L5+)

**Cut it.** At 100% zoom the slag flecks vanish into pixel noise, and at 200% ([t2-levels-medium-classic-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t2-levels-medium-classic-2x.png), [t3-levels-medium-classic-2x.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r2/t3-levels-medium-classic-2x.png)) they read as stray dirt/flies. Replace L5/L6 slag with 3–5 inkless velocity-stretched glowing ember streaks (`2×8 px`, `#FFE066` → `#FF5511`).
