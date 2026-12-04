I've studied the in-game Korath/Fomor screenshots, `korath-faces.png`, and `labfx-style-ref.png`; waiting a moment for the remaining `labfx-shared-*.png` filenames so I can inspect those as well before writing the art direction.
> **Reference Note:** I inspected [game-modern-korath-attacks-fomor.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/game-modern-korath-attacks-fomor.png), [game-classic-korath-attacks-fomor.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/game-classic-korath-attacks-fomor.png), [game-modern-korath-defends-vs-fomor.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/game-modern-korath-defends-vs-fomor.png), [game-classic-korath-defends-vs-fomor.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/game-classic-korath-defends-vs-fomor.png), [korath-faces.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/korath-faces.png), and [labfx-style-ref.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/labfx-style-ref.png). (Under the no-shell constraint I could not expand the `labfx-shared-*.png` wildcard without exact filenames, so all style rules below are anchored directly to [labfx-style-ref.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/labfx-style-ref.png) and the in-game screenshots.)

---

## Visual Read of the Scene (Shared Across All 3 Directions)

Before choosing shapes, three facts from the real screenshots dictate every decision:

1. **Ground vs. Fire:** The battlefield grass is a **warm, medium-bright olive-ochre** (`#6E5E2E`–`#7D6B35`). Warm orange flames melt right into it in Classic (no additive glow) unless anchored by a **dark charred-crimson/soot-umber ink under-paint** drawn slightly wider (`1.15x–1.22x`) in normal blend.
2. **Korath vs. Fire:** Korath's lava fissures are saturated **mid-orange-red** (`#FF3B08`–`#FF6A00`), while his low-set jagged grin burns **bright lemon-gold** (`#FFE030`–`#FFF280`). To separate the breath jet from his own chest/shoulders, the jet's core must read **two steps hotter (pale kiln-cream to sulfur-gold)** and its ink layer must read **dark scorched soot-crimson**, visually slicing the flame stream off from his body right at the jaw.
3. **Fomor vs. Fire:** Fomor is **crimson/plum-magenta** with **hot-pink/magenta orbs** (`#FF45D0`). Keeping every ramp strictly in the **soot-mahogany -> copper-amber -> sulfur-gold -> pale-cream** temperature band prevents any visual collision with Fomor's body or shots.

All thicknesses below are given in **world px** (with **208% screen px** in parentheses).

---

## Direction 1: **FURNACE LANCE** *(Pressurized Bellows Spear)*

**One-sentence read:** A razor-barbed, pressurized spear of white-hot forge fire rips straight out of Korath's jagged grin, impales the flyer with a clawed flame burst, and snaps shut like a cut blowtorch.

### Piece List (5 painted pieces + flicker frames)
| Piece | Type | Frames | Orientation in 512×512 Cell | Shape & Edge Language | Game Thickness (L4 base) |
|---|---|---|---|---|---|
| **1. Mouth Collar (`mouth_flare`)** | Light (white/grey on black) | **3 frames** *(1 on Hero Sheet + 2 on Flicker Sheet)* | Horizontal, origin at left-mid (`x=18%`), flaring **RIGHT (`+X`)** | Tight, violent bellows-blast cone with 5–7 swept-forward jagged fang-needles and torn black negative-space voids around the throat; matches Korath's jagged grin width. | **28 world px** tall (58 screen px), ~36 world px long |
| **2. Barbed Spine (`jet_body`)** | Light | **3 frames** *(all 3 on Hero Sheet, Row 1)* | Horizontal strip spanning `x=8%..92%`, pointing **RIGHT (`+X`)** | Braided white-hot kinetic spine with aggressive backward-swept thorn-barbs and torn silver-grey flame filaments shearing off top and bottom; tapered slightly at both ends for seamless crossfade-scrolling. | **18 world px** core-to-barb height (37 screen px) |
| **3. Spearhead Fang (`jet_tip`)** | Light | **2 frames** *(1 on Hero Sheet + 1 on Flicker Sheet)* | Horizontal, base at left (`x=15%`), razor apex pointing **RIGHT (`+X`)** | Fierce, asymmetric dragon-fang flame head—thick torn shoulders tapering to a whip-sharp needle tip with two trailing side-licks peeling backward. | **24 world px** tall (50 screen px), ~48 world px long |
| **4. Clawed Scorch (`impact_burst`)** | Light | **1–2 frames** *(Hero Sheet + optional mirror/rotate)* | Centered, slightly biased **RIGHT (`+X`)** along impact vector | Vicious radial-forward shatter burst (closer to Top-Mid + Top-Right of [labfx-style-ref.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/labfx-style-ref.png)): jagged tooth-cavity center flinging sharp flame claws forward and sideways across the flyer. | **44 world px** diameter (92 screen px) |
| **5. Needle Sparks (`ember_needle`)** | Light | **1 frame** *(Hero Sheet, rotated & scaled in code)* | Horizontal, pointing **RIGHT (`+X`)** | Tight cluster of 3 staggered razor-sharp flame needles/slivers (not round dots) that shear off the tip and impact. | **6–10 world px** long (12–21 screen px) |

### Motion & Stretch
- **Timeline (total active flame: `450 ms`, embers done by `530 ms`):**
  - `0–35 ms`: **Mouth Ignition** — `mouth_flare` snaps from `0.4x -> 1.05x` scale and `0 -> 1.0` alpha in 25 ms.
  - `20–115 ms`: **Lance Extension** — `jet_body` + `jet_tip` rip from mouth to target (`duration = clamp(65 + dist*0.18, 70, 115) ms`).
  - `115 ms` (**"LANDS" tick**, ~9 ticks): **Impact & Damage Number** — `impact_burst` snaps to `1.0` alpha in `15 ms` (overshooting scale `1.12x -> 1.0x`), 2–3 `ember_needle` clusters eject past the flyer, Modern `hit` flash pulses on the flyer for `90 ms`.
  - `115–345 ms`: **Full-Strength Hold (`230 ms`)** — Mouth, body, and tip hold at **`alpha = 1.0`** (zero fade!), cycling through the 3 `jet_body` frames and 3 `mouth_flare` frames every **50 ms** (~20 fps) with alternating `scaleY = ±1` on odd swaps and `±1.5°` angle micro-tremor on the mouth.
  - `345–450 ms`: **Snap-Cut Death (`105 ms`)** — Mouth dies first (`345–395 ms`), jet body collapses vertically (`scaleY: 1.0 -> 0.15`) while pulling forward from the mouth toward the flyer so it vanishes like a shut-off blowtorch; `alpha` drops `1.0 -> 0` only in the final `75 ms`.
- **How it stretches (`30` to `260+` world px):**
  - **Dual-crossfaded scrolling 3-slice:** `mouth_flare` anchors at `t=0`, `jet_tip` rides the front. Between them, **2 overlapping copies of `jet_body`** scroll forward (`+X`) along the jet axis at `~420 world px/s`, each faded smoothly at its own left/right 15% ends and clipped at the mouth/tip boundaries—zero seams, zero stretching smear.
  - **Point-blank compression (`dist < 85 world px`):** Compress `mouth_flare` and `jet_tip` lengths down to `0.65x`, drop one body strip (or omit body completely at `30–45 px` so Mouth + Spearhead Fang + Impact slam straight into the flyer).
- **Budget check:** Full FX peak (L6): 1 Mouth + 2 scrolled Body + 1 Tip + 1 Impact + 3 Ember clusters + 1 outer heat-streak = **9 pieces** (10 max). Low FX: 1 Mouth + 1 Body + 1 Tip + 1 Impact = **4 pieces**.

### Level Growth (L4 / L5 / L6)
| Stat | Level 4 | Level 5 | Level 6 |
|---|---|---|---|
| **Width Multiplier** | `1.00x` (18 px body) | `1.22x` (22 px body) | `1.45x` (26 px body) |
| **Mouth & Impact Scale** | `1.00x` | `1.18x` | `1.38x` |
| **Active Pieces (Full FX)** | 6 (1 Mouth, 1–2 Body, 1 Tip, 1 Impact, 1 Ember) | 8 (+2nd Body layer/offset lick, +1 Ember) | 9–10 (+wider outer barb pass on Body, +3rd Ember) |
| **Core / Ink Alpha** | Core `0.95`, Ink `0.92` | Core `1.00`, Ink `0.96` | Core `1.00`, Ink `1.00` |
| **Modern Additive Glow Alpha** | `0.40` (thinned to `0.22` in crowds) | `0.48` (thinned to `0.28`) | `0.55` (thinned to `0.32`) |
| **Core Heat Bias** | Gold-amber core | Brighter lemon-gold core | White-hot kiln-cream spine |

### Palettes (Life Ramp: Ignition -> Hold -> Death)
| Role | Modern Hex Ramp | Classic Hex Ramp *(NO additive light, full alpha)* |
|---|---|---|
| **ink** *(normal blend, 1.18x width)* | `#4A0D05` -> `#380803` -> `#240502` | `#260904` -> `#210703` -> `#170502` |
| **core** *(normal blend, 1.0x)* | `#FFFBE0` -> `#FFE270` -> `#FF9B1A` | `#F2DA8C` -> `#D99B38` -> `#A65214` |
| **main** *(secondary strokes + Modern add glow)* | `#FFC130` -> `#FF730A` -> `#C72A06` | `#C97B22` -> `#9C4110` -> `#6B1D08` |
| **accent** *(needle sparks)* | `#FFF2A6` -> `#FF981A` -> `#D4380A` | `#E6BE6A` -> `#B5601A` -> `#7A2A0B` |
| **hit** *(target flash, Modern only)* | `#FFD452` (alpha `0.45`, `90 ms`) | *(none)* |

### When Mouth Is Hidden (Korath Facing Away)
- **Z-order behind Korath:** For the back 5–7 facings (N / NNW / NNE / back-diagonals), draw `mouth_flare` and the first `18 world px` of `jet_body` **behind Korath's sprite layer**, anchored at his projected jaw point so the lance visibly tears out from behind his hunched obsidian shoulder/cheek rather than pasted on his back.
- **Silhouette Spill:** Spawn one small secondary `mouth_flare` edge-lick (`0.55x` scale, `0.75` alpha) tucked right along his upper shoulder silhouette edge on the flyer's side so the fire reads as roaring out of his occluded mouth.

### Image Painter Prompt — Direction 1 Hero Light Sheet (`1536x1024`, 3×2)
```text
A 1536x1024 2D game VFX sprite sheet arranged in an exact 3 columns by 2 rows grid (6 equal 512x512 cells, generous empty black margins around every piece, NO grid lines, NO borders, NO text or labels). Flat PURE BLACK (#000000) background with zero haze, zero grey fog, and zero vignette. Monochrome WHITE (#FFFFFF) and SILVER-GREY (#444444 to #CCCCCC) paint strokes ONLY—no color tinting. Style: "Vicious Kinetic" aggressive painterly flame-light brushwork—razor-sharp dry-brush streaks, jagged torn edges, swept-back thorn barbs, splintered needle tips, and harsh black negative-space rips inside bright white ribs. NO smooth geometric rings, NO soft airbrushed clouds or smoke puffs, NO cartoon flames, NO uniform laser beams, NO outlines.

Row 1, Column 1 (Jet Body Frame A): A fierce horizontal flame-lance stream centered vertically, stretching from 8% to 92% width and pointing RIGHT. Total height about 32% of the cell. A bright pure-white jagged core rib runs horizontally through the center with sharp backward-swept barbs and torn silver-grey flame filaments shearing off the top and bottom edges; both left and right ends taper slightly into frayed needles.

Row 1, Column 2 (Jet Body Frame B): Flicker variation of Row 1 Column 1—same horizontal position, length (8% to 92%), height (32% of cell), and rightward direction, but with shifted wave crests, a split double-rib tear near the middle, and reversed upper/lower barb rhythm so it alternates dynamically with Frame A.

Row 1, Column 3 (Jet Body Frame C): Third flicker variation of the horizontal flame-lance stream—same footprint and rightward flow, with a tighter knotted white-hot pinch left-of-center flaring into jagged claw-like trailing streaks toward the right, maintaining sharp dry-brush voids.

Row 2, Column 1 (Mouth Flare): A violent horizontal flame-cone blast originating from a tight glowing throat at 18% from the left edge and flaring aggressively RIGHT to 88% width, expanding to about 50% cell height. Pure white searing core at the left throat ripping outward into 6–7 razor-sharp forward-pointing flame fangs and torn silver-grey shreds.

Row 2, Column 2 (Leading Spearhead Tip): A sharp, menacing horizontal flame spearhead pointing RIGHT, spanning 15% to 90% width and 45% cell height. Thick jagged flame shoulders on the left with internal black tears, tapering aggressively into a vicious whip-sharp white needle apex on the right with two swept-back silver-grey side-licks.

Row 2, Column 3 (Impact Burst + Needle Sparks): Centered slightly toward the right half of the cell, an explosive jagged flame impact shatter occupying ~72% of the cell—a blinding torn star-cavity center throwing sharp uneven flame claws and needle shards outward and slightly rightwards (no round circle, no soft halo). Keep all tips cleanly inside the cell margin.
```
*(Note: If you want dedicated `ember_needle` separate from the impact cell, swap Row 2 Col 3's spare sparks onto a 2nd 3×2 Flicker Sheet containing: `mouth_flare` Frames B & C, `jet_tip` Frame B, `impact_burst` Frame B, `ember_needle` cluster, and an optional thin heat-shimmer streak.)*

---

## Direction 2: **BLISTER WHIP** *(Torn Dragon-Breath Torrent)*

**One-sentence read:** Korath belches a roaring, undulating ribbon of jagged dragon-fire tongues that whips rapidly across the gap, rakes over the flyer in a toothy inferno splash, and flings a couple of glowing slag droplets.

### Piece List (6 painted pieces + flicker frames)
| Piece | Type | Frames | Orientation in 512×512 Cell | Shape & Edge Language | Game Thickness (L4 base) |
|---|---|---|---|---|---|
| **1. Jaw Billow (`mouth_flare`)** | Light (white/grey on black) | **3 frames** *(1 Hero + 2 Flicker)* | Horizontal, origin at left (`x=14%`), roaring **RIGHT (`+X`)** | Wide, snarling jagged breath-cone—wider and wilder than Direction 1, with toothy upper/lower flame jaws ripping open around a hollow torn white core. | **34 world px** tall (71 screen px), ~40 world px long |
| **2. Flame Ribbon Tongue (`jet_tongue`)** | Light | **3 frames** *(all 3 on Hero Sheet, Row 1)* | Horizontal S-curve ribbon spanning `x=8%..92%`, flowing **RIGHT (`+X`)** | Organic, viciously serrated flame tongue—a thick whipping white S-rib with curling dragon-claw flame crests tearing upward/backward and splintered tails; authored to **chain and overlap** without hard stretching. | **22 world px** tall (46 screen px), ~100 world px natural length |
| **3. Raking Flame Head (`jet_tip`)** | Light | **2 frames** *(1 Hero + 1 Flicker)* | Horizontal, base at left (`x=14%`), lunging **RIGHT (`+X`)** | Hooked, beastly leading flame crest—a wider devouring flame wave with 3 forward-lunging jagged tongues (top hook, long center fang, lower claw). | **30 world px** tall (62 screen px), ~54 world px long |
| **4. Inferno Rake (`impact_burst`)** | Light | **2 frames** *(1 Hero + 1 Flicker)* | Centered, wrapping slightly **RIGHT (`+X`)** | Asymmetric fiery splash-shatter: a violent torn crescent wrapping around the flyer's silhouette with 6–8 sharp flame licks exploding outward like fire hitting a shield. | **50 world px** diameter (104 screen px) |
| **5. Whipped Cinders (`ember_spray`)** | Light | **1 frame** *(Hero Sheet, Row 2 Col 3 or Flicker Sheet)* | Horizontal fan pointing **RIGHT (`+X`)** | Loose directional spray of 4–5 tiny torn flame flecks and hairline needle-sparks. | **14 world px** spread (29 screen px) |
| **6. Molten Slag Glob (`slag_glob`)** *(optional L5–L6 accent)* | **Solid** *(magenta-keyed, 1 Modern + 1 Classic painting)* | **1 frame** *(rotated in code)* | Teardrop/ragged lump pointing **RIGHT (`+X`)** | Tiny dark-basalt lava glob with a hot glowing yellow-orange cracked nose—adds tactile physical weight without stealing identity from Take B's light strokes. | **7×5 world px** (15×10 screen px) |

### Motion & Stretch
- **Timeline (total active flame: `490 ms`, embers/slag done by `580 ms`):**
  - `0–45 ms`: **Jaw Snap** — `mouth_flare` rips open (`0.5x -> 1.05x`), `alpha` hits `1.0` by `25 ms`.
  - `25–130 ms`: **Torrent Advance** — Overlapping `jet_tongue` ribbons launch sequentially out of the mouth (`stagger 25 ms`), led by `jet_tip`, racing to the flyer (`t_land = clamp(75 + dist*0.22, 80, 130) ms`).
  - `130 ms` (**"LANDS" tick**, ~10 ticks): **Inferno Rake + Damage Number** — `impact_burst` snaps to `1.0` alpha over `20 ms`, wraps the flyer's front/belly, Modern `hit` flash pops (`100 ms`), 1–2 `slag_glob` drops + `ember_spray` peel off the impact tangent.
  - `130–365 ms`: **Full-Strength Roar (`235 ms`)** — Every active tongue slides continuously forward (`+360 world px/s`) from mouth to impact, cycling through the 3 `jet_tongue` frames every **55 ms** (~18 fps) with **alternating `scaleY = ±1`** and subtle transverse wave wobble (`±3.5 world px` perpendicular to jet axis). Zero alpha dip during hold!
  - `365–490 ms`: **Whip-Snap Extinction (`125 ms`)** — Mouth cuts off at `365–410 ms`; remaining tongues race into the flyer and shred away from left to right (`scaleY -> 0.25`, sharp alpha drop `1.0 -> 0` over the last `80 ms`); impact burst shrinks/tears out over `90 ms`.
- **How it stretches (`30` to `260+` world px) — Zero-Smear Overlapping Chain:**
  - Rather than stretching one sprite 8x, code spawns **`N = clamp(round(dist / 85), 1, 3)` overlapping `jet_tongue` ribbons** along the vector (each keeping a clean `0.75x–1.25x` length scale!) sliding continuously mouth-to-target and recycling back to the mouth until `t = 365 ms`.
  - At **point-blank (`30–65 world px`)**: `N = 0` or `1` compressed tongue (`0.6x` length)—`mouth_flare` feeds straight into `jet_tip` + `impact_burst`, reading as a ferocious close-range roar!
  - At **max range (`260+ world px`)**: 3 staggered, counter-flipped `jet_tongue` ribbons create a lush, violently churning river of fire with zero repeating grid artifacts and zero smeared pixels.
- **Budget check:** Full FX peak (L6, long range): 1 Mouth + 3 Tongues + 1 Leading Head + 1 Impact + 2 Ember sprays + 1–2 Slag globs = **9–10 pieces**. Low FX: 1 Mouth + 1 slightly stretched Tongue + 1 Leading Head + 1 Impact = **4 pieces** (no embers, no slag).

### Level Growth (L4 / L5 / L6)
| Stat | Level 4 | Level 5 | Level 6 |
|---|---|---|---|
| **Width Multiplier** | `1.00x` (22 px tongues) | `1.20x` (26 px tongues) | `1.42x` (31 px tongues) |
| **Mouth & Impact Scale** | `1.00x` | `1.18x` | `1.36x` |
| **Active Pieces (Full FX)** | 6–7 (1 Mouth, 1–2 Tongues, 1 Tip, 1 Impact, 1 Ember) | 8–9 (+up to 3 Tongues on long shots, +1 Slag glob) | 9–10 (+wider jagged crest scale, 2 Embers, 2 Slag globs) |
| **Core / Ink Alpha** | Core `0.95`, Ink `0.92` | Core `1.00`, Ink `0.96` | Core `1.00`, Ink `1.00` |
| **Modern Additive Glow Alpha** | `0.40` (thinned to `0.22` in crowds) | `0.46` (thinned to `0.26`) | `0.52` (thinned to `0.30`) |
| **Wave Wobble Amplitude** | `±2.5 world px` | `±3.5 world px` | `±4.5 world px` (wilder roar) |

### Palettes (Life Ramp: Ignition -> Hold -> Death)
| Role | Modern Hex Ramp | Classic Hex Ramp *(NO additive light, full alpha)* |
|---|---|---|
| **ink** *(normal blend, 1.20x width)* | `#540C08` -> `#3D0705` -> `#260403` | `#2E0906` -> `#240705` -> `#1A0403` |
| **core** *(normal blend, 1.0x)* | `#FFF3B8` -> `#FFCC33` -> `#F0640A` | `#EBD07A` -> `#CC8729` -> `#944012` |
| **main** *(secondary tongues + Modern add glow)* | `#FFA21A` -> `#E84B0C` -> `#A81B08` | `#BD6A1C` -> `#8C330E` -> `#5E1708` |
| **accent** *(whipped cinders)* | `#FFE878` -> `#FF6E14` -> `#B82508` | `#DEC064` -> `#A84E16` -> `#6E2009` |
| **hit** *(target flash, Modern only)* | `#FFB838` (alpha `0.45`, `100 ms`) | *(none)* |

### When Mouth Is Hidden (Korath Facing Away)
- **Behind-Shoulder Emergence:** For back facings, layer `mouth_flare` and the first `jet_tongue` spawn **behind Korath**, offsetting the emitter slightly upward/outward toward his cheek plane so the roaring fire tongue sweeps out cleanly past his steel pauldron/hunch.
- **Pauldron Rim Flash:** Paint a small cropped `mouth_flare` reflection (`0.5x` scale, `0.65` alpha, clipped tightly near his shoulder silhouette) during `0–320 ms` so his steel shoulder catches the heat of the unseen mouth blast.

### Image Painter Prompt — Direction 2 Hero Light Sheet (`1536x1024`, 3×2)
```text
A 1536x1024 2D game VFX sprite sheet arranged in an exact 3 columns by 2 rows grid (6 equal 512x512 cells, generous pure-black margins around every shape, NO grid lines, NO borders, NO text or labels). Flat PURE BLACK (#000000) background with zero haze, zero glow bleed to cell edges, and zero vignette. Monochrome WHITE (#FFFFFF) and SILVER-GREY (#444444 to #CCCCCC) brushstrokes ONLY—no color at all. Style: "Vicious Kinetic" ferocious hand-painted dark-fantasy VFX—aggressive jagged brushwork, torn ink-whip silhouettes, razor flame-crests, splintered barbs, and sharp black negative-space rips inside bright white strokes. NO soft cumulus smoke puffs, NO cartoon flames, NO smooth geometric rings, NO straight laser tubes.

Row 1, Column 1 (Flame Ribbon Tongue Frame A): A savage horizontal flame-ribbon tongue flowing RIGHT, spanning 8% to 92% width and about 40% cell height. A dynamic undulating S-curve core in pure white with 3–4 aggressive jagged dragon-claw flame crests tearing upward and backward along its spine, surrounded by torn silver-grey dry-brush wisps; both left and right ends taper into sharp frayed flame needles so pieces can overlap seamlessly.

Row 1, Column 2 (Flame Ribbon Tongue Frame B): Flicker variation of Row 1 Column 1—same horizontal length (8% to 92%), height (40%), and rightward motion, but inverted S-curve phase with a ferocious upward-hooking crest near the right third and deep black torn cavities ripping through the white body.

Row 1, Column 3 (Flame Ribbon Tongue Frame C): Third flicker variation of the horizontal flame-ribbon tongue—same footprint and rightward flow, slightly tighter coiled surge in the center splitting into twin forked whip-tails on the left and jagged barbed teeth racing right.

Row 2, Column 1 (Jaw Billow Mouth Flare): A wide, snarling horizontal breath-blast erupting from 14% left and roaring RIGHT to 88% width, height about 56% of the cell. Wide torn upper and lower jagged flame jaws opening around a blazing white torn-cavity throat, flinging sharp flame licks and splintered silver-grey needles forward.

Row 2, Column 2 (Raking Flame Head / Tip): A menacing horizontal leading fire crest lunging RIGHT, spanning 14% to 90% width and 52% cell height. A thick ragged flame shoulder on the left drives forward into 3 vicious forward-lunging flame fangs (one long central razor tongue flanked by a hooking top crest and sharp lower claw), torn with black speed-rips.

Row 2, Column 3 (Inferno Rake Impact Burst): A violent asymmetric impact-splash occupying ~75% of the cell, shaped like fire slamming into a flying monster from the left and tearing around it to the right—a bright jagged crescent core wrapping rightward with 7–8 sharp irregular flame claws and splintered spark needles flinging outward. Keep all tips cleanly inside cell margins.
```
*(Companion 3×2 Flicker Sheet holds: `mouth_flare` Frames B & C, `jet_tip` Frame B, `impact_burst` Frame B, `ember_spray` directional fan, and 1 spare tongue variation. The tiny `slag_glob` is a separate 1-cell solid magenta-keyed pair—Modern + Classic.)*

---

## Direction 3: **SLAG TORCH** *(Twin-Rail Volcanic Belch)*

**One-sentence read:** Korath unleashes a brutal, explosive forge-cough—twin jagged flame-arcs ripping outward from his jaw around a blinding kiln-cream core streak that cleaves across the flyer in a razor scorch-slash.

### Piece List (5 painted pieces + flicker frames)
| Piece | Type | Frames | Orientation in 512×512 Cell | Shape & Edge Language | Game Thickness (L4 base) |
|---|---|---|---|---|---|
| **1. Kiln Jaw-Burst (`mouth_flare`)** | Light (white/grey on black) | **3 frames** *(1 Hero + 2 Flicker)* | Horizontal, origin at left (`x=16%`), blasting **RIGHT (`+X`)** | Explosive, short-wide jagged muzzle-shatter (echoing Korath's angular rock teeth) with a bright cross-flare heart and asymmetric sharp spurs jutting forward. | **36 world px** tall (75 screen px), ~34 world px long |
| **2. Twin-Arc Flame Cage (`jet_arcs`)** | Light | **3 frames** *(all 3 on Hero Sheet, Row 1)* | Horizontal, spanning `x=8%..92%`, pointing **RIGHT (`+X`)** | **Hollow-centered twin jagged flame rails** (an upper barbed flame arc and a lower counter-curving flame arc with torn diagonal sparks jumping between them)—avoids any "solid tube" look completely! | **24 world px** outer span (50 screen px) |
| **3. Kiln Needle Core (`jet_core_tip`)** | Light | **2 frames** *(1 Hero + 1 Flicker)* | Horizontal, base at left (`x=10%`), razor tip pointing **RIGHT (`+X`)** | Lean, blindingly sharp central whip-lance with a flaring barbed arrowhead tip; runs *inside* the twin arcs so the stream reads as a superheated core tearing through violent outer flames. | **14 world px** tall (29 screen px) |
| **4. Razor Scorch-Slash (`impact_burst`)** | Light | **2 frames** *(1 Hero + 1 Flicker)* | Diagonal-right crescent centered in cell | Directly channels the savage crescent cleave + cross-star of [labfx-style-ref.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/breath-jet/art-samples/breath-jet/neon/r1/labfx-style-ref.png): a biting curved fire-slash raking across the flyer plus a jagged central flash-star. | **48 world px** tall (100 screen px) |
| **5. Burning Shrapnel (`slag_chunk`)** *(L4–L6 signature)* | **Solid** *(magenta-keyed, 1 Modern + 1 Classic painting)* | **1 frame** *(2 sizes via scale)* | Craggy jagged shard pointing **RIGHT (`+X`)** | Dark volcanic slag shard with blazing white-gold molten fissures—1 to 2 chunks shoot out of the blast at high speed and bounce/spin past the flyer. | **9×6 world px** (19×12 screen px) |

### Motion & Stretch
- **Timeline (total active flame: `420 ms` — snappiest/most percussive of the 3; slag/embers done by `520 ms`):**
  - `0–30 ms`: **Explosive Cough Ignition** — `mouth_flare` pops instantaneously (`0.6x -> 1.15x -> 1.0x`) like an erupting furnace vent.
  - `15–95 ms`: **Snap-Fire Extension** — `jet_core_tip` shoots out slightly *ahead* of `jet_arcs` (`t_land = clamp(60 + dist*0.16, 65, 100) ms`), making the breath feel violently pressurized.
  - `95 ms` (**"LANDS" tick**, ~8 ticks): **Razor Cleave + Damage Number** — `impact_burst` slashes across the flyer at `1.0` alpha (`15 ms` snap-in, subtle `+12°` whip-rotation during hold), Modern `hit` flash pops (`85 ms`), and 1–2 `slag_chunk` shards burst off the impact.
  - `95–315 ms`: **Searing Hold (`220 ms`)** — Full `alpha = 1.0`. The twin-arc cage cycles its 3 frames every **45 ms** (~22 fps, frantic furnace flicker) with alternating `scaleY = ±1`, while the lean `jet_core_tip` pulses thickness `0.9x <-> 1.15x` out of phase so the inner core and outer arcs fight each other dynamically.
  - `315–420 ms`: **Sharp Forge Shutoff (`105 ms`)** — `jet_core_tip` snaps off FIRST (`315–365 ms`), leaving the darker outer `jet_arcs` to tear open and vanish (`350–420 ms`) like cooling flame-licks after the gas cuts.
- **How it stretches (`30` to `260+` world px):**
  - **Segmented Twin-Rail + Tapered Core:** For `dist <= 130 world px`, draw 1 `jet_arcs` piece stretched cleanly (`0.5x–1.15x`) over 1 `jet_core_tip`. For `dist > 130 world px`, tile **2 counter-flipped `jet_arcs` segments** end-to-end with a 20% overlap scrolling forward at `450 world px/s`, while `jet_core_tip` stretches smoothly inside (because it is razor-thin and tapered, stretching its shaft adds speed-line intensity rather than smearing).
- **Budget check:** Full FX peak (L6): 1 Mouth + 2 Twin-Arc segments + 1 Core/Tip + 1 Scorch-Slash + 1–2 Slag chunks + 2 light spark flicks = **8–9 pieces**. Low FX: 1 Mouth + 1 Twin-Arc + 1 Core/Tip + 1 Scorch-Slash = **4 pieces**.

### Level Growth (L4 / L5 / L6)
| Stat | Level 4 | Level 5 | Level 6 |
|---|---|---|---|
| **Width Multiplier** | `1.00x` (24 px arc span) | `1.22x` (29 px arc span) | `1.45x` (35 px arc span) |
| **Mouth & Impact Scale** | `1.00x` | `1.16x` | `1.35x` |
| **Active Pieces (Full FX)** | 6 (1 Mouth, 1–2 Arcs, 1 Core, 1 Impact, 1 Slag) | 8 (+2nd Arc offset/counter-flip, +1 Spark) | 9 (+2nd Slag chunk, +2nd cross-angled Impact slash) |
| **Core / Ink Alpha** | Core `0.95`, Ink `0.95` | Core `1.00`, Ink `0.98` | Core `1.00`, Ink `1.00` |
| **Modern Additive Glow Alpha** | `0.42` (thinned to `0.24` in crowds) | `0.48` (thinned to `0.28`) | `0.55` (thinned to `0.33`) |
| **Core-to-Arc Ratio** | Thin core, sparser arcs | Thicker bright core, fuller arcs | Blinding wide core + double-slash impact |

### Palettes (Life Ramp: Ignition -> Hold -> Death)
| Role | Modern Hex Ramp | Classic Hex Ramp *(NO additive light, full alpha)* |
|---|---|---|
| **ink** *(normal blend, 1.22x width — heaviest contrast)* | `#330B06` -> `#240704` -> `#170402` | `#1F0804` -> `#1A0603` -> `#120402` |
| **core** *(normal blend, 1.0x)* | `#FFFFE8` -> `#FFE985` -> `#FFB024` | `#F0DF9B` -> `#CF9C3E` -> `#995317` |
| **main** *(twin arcs + Modern add glow)* | `#FFD040` -> `#F27911` -> `#B52B08` | `#C47F29` -> `#914312` -> `#611F0A` |
| **accent** *(shrapnel sparks)* | `#FFF7BF` -> `#FFA826` -> `#CC3B0A` | `#E8CC78` -> `#AD5E1A` -> `#73250A` |
| **hit** *(target flash, Modern only)* | `#FFE066` (alpha `0.48`, `85 ms`) | *(none)* |

### When Mouth Is Hidden (Korath Facing Away)
- **Split-Neck Venting:** Place `mouth_flare` and the start of `jet_arcs` **behind Korath's sprite**. Because the outer twin flame-arcs are wider (`24–35 world px`) than his neck/jaw width, their jagged upper and lower fangs naturally lick out around *both* sides of his basalt shoulders as the core lance shoots up toward the flyer—visually selling a huge hidden jaw-blast without clipping over his back!

### Image Painter Prompt — Direction 3 Hero Light Sheet (`1536x1024`, 3×2)
```text
A 1536x1024 2D game VFX sprite sheet arranged in an exact 3 columns by 2 rows grid (6 equal 512x512 cells, generous pure-black margins around every shape, NO grid lines, NO borders, NO text or labels). Flat PURE BLACK (#000000) background with zero haze, zero grey fog, and zero vignette. Monochrome WHITE (#FFFFFF) and SILVER-GREY (#444444 to #CCCCCC) brushstrokes ONLY—no color tinting. Style: "Vicious Kinetic" savage painterly energy-fire brushwork—razor-sharp dry-brush flicks, jagged thorn barbs, torn ink-whip silhouettes, splintered needles, and stark black negative-space voids. NO smooth geometric shapes, NO soft smoke clouds, NO cartoon flames, NO solid uniform laser cylinders.

Row 1, Column 1 (Twin-Arc Flame Cage Frame A): A hollow-centered horizontal stream of two fighting jagged flame arcs pointing RIGHT, spanning 8% to 92% width and 46% cell height. One razor-barbed upper flame ribbon and one counter-curving lower flame ribbon frame a torn black center channel, with 2–3 sharp diagonal silver-grey spark-licks jumping between them; ends taper into fine rightward needles.

Row 1, Column 2 (Twin-Arc Flame Cage Frame B): Flicker variation of Row 1 Column 1—same horizontal footprint (8% to 92% width, 46% height) and rightward flow, with swapped crest peaks (the upper arc pinches inward where Frame A flared out) and sharper backward-ripping thorn barbs along the outer edges.

Row 1, Column 3 (Twin-Arc Flame Cage Frame C): Third flicker variation—same horizontal footprint and rightward flow, with the two jagged flame rails twisting closer near the right third and throwing splintered needle-wisps off the top and bottom ridges.

Row 2, Column 1 (Kiln Jaw-Burst Mouth Flare): A violent, short-wide horizontal muzzle eruption originating at 16% left and blasting RIGHT to 82% width, spanning 60% cell height. A blinding jagged white star-core at the left jaw bursts into asymmetric sharp rocky-flame spurs and forward-tearing barbed needles.

Row 2, Column 2 (Kiln Needle Core & Tip): A razor-lean horizontal flame lance pointing RIGHT, spanning 10% to 92% width and 30% cell height. A taut, torn white-hot central needle shaft with fine dry-brush edges widens near the right end into a vicious barbed spear-fang apex.

Row 2, Column 3 (Razor Scorch-Slash Impact): A ferocious curved crescent impact-cleave occupying ~74% of the cell, arcing vertically/diagonally like a biting flame slash raking across a target from left to right—a thick white torn crescent blade with trailing clawed filaments on the left and a sharp skewed starburst flash at its center. Keep all tips cleanly inside cell margins.
```
*(Companion 3×2 Flicker Sheet holds: `mouth_flare` Frames B & C, `jet_core_tip` Frame B, `impact_burst` Frame B, and 2 loose directional spark clusters. `slag_chunk` is a separate 1-cell solid magenta-keyed pair—Modern + Classic.)*

---

## Recommendation: Which Direction to Bet On

**Bet on Direction 2: BLISTER WHIP.**

Why it wins across every real game constraint:
1. **Immune to the 30 px–260+ px stretch trap:** Because `jet_tongue` is authored as a ~100 world px serrated flame ribbon that **chains and overlaps** (`1` ribbon for short shots, `2–3` sliding forward for long shots) instead of stretching one graphic 8×, the brushwork stays razor-sharp at *both* point-blank cage fights (`game-modern-korath-attacks-fomor.png`) and max-range snipes (`260+ world px`).
2. **Never reads as a laser:** Even in a single frozen frame, undulating S-curve dragon-flame tongues with alternating Y-flips read instantaneously as **roaring monster breath**, not a sci-fi plasma beam—fitting Korath's hunched volcanic brute silhouette far better than a rigid lance.
3. **Strongest Modern/Classic parity:** Wider torn silhouettes (`22–31 world px`) over dark volcanic-mahogany ink (`#2E0906`) give Classic plenty of crisp painted body without relying on additive bloom, while Modern's subtle `0.40–0.52` additive pass makes the gold core sing without blowing out to white.
4. **Effortless L4 -> L5 -> L6 progression & budget fit:** L4 feels fierce (1–2 narrower tongues, no slag), L5 visibly escalates (wider, faster-churning tongues + 1 glowing slag glob), and L6 feels truly boss-tier (thick 31 px roaring river + wilder wave wobble + 2 slag globs) while staying cleanly at **9–10 pieces on Full FX** and **4 pieces on Low FX**.

*(If you want one surgical upgrade to Direction 2, steal Direction 3's **split-neck silhouette bleed** rule when Korath faces away so hidden-mouth shots still look explosive.)*

---

## The 3 Biggest Risks (and How to Kill Them Early)

1. **Risk 1 — Reading as a Laser / Energy Beam Instead of Breath of Fire**
   - *How it happens:* Straight centerline alignment, identical thickness from mouth to target, uniform UV stretch, or too-perfect symmetry makes any bright-cored jet look like a Star Wars laser or lightning rail.
   - *Kill it:* Enforce **taper + flare silhouette** (wide snarling mouth -> undulating waist -> flaring raking head), **alternating `scaleY = ±1`** + `±3.5 px` transverse wave offset on overlapping tongues, and **mouth-first snap-off** so the dying flame tears forward into the target rather than dimming in place like a powered-down beam.

2. **Risk 2 — Merging into Korath's Lava Body or Disappearing in Classic Over Olive Grass**
   - *How it happens:* Mid-orange (`#FF5500`–`#FF7700`) sits right on top of Korath's magma cracks and drops in value contrast over the warm `#756432` olive-ochre grass once Modern's additive pass is turned off in Classic.
   - *Kill it:* Never let the `ink` layer be mid-red or orange—lock `ink` into **very dark charred mahogany/soot-umber (`#2E0906` Classic / `#540C08` Modern)** at `1.20x` stroke width in normal blend, and keep `core` decisively **yellower and brighter (`#EBD07A` Classic / `#FFF3B8` Modern)** than Korath's orange fissures. Test every sheet first in **Classic mode** over the grass and over Korath's chest before tuning Modern's additive pass.

3. **Risk 3 — White-Out Clutter in Multi-Flyer Crowds & Muddy Fade Tails**
   - *How it happens:* Two or three overlapping breath strokes (plus Fomor's bright pink orbs and damage numbers) stack additive alpha into a blinding white rectangle, or a 250 ms slow fade leaves ghostly greyish-brown smears lingering into Korath's next swing (`1012 ms` cadence).
   - *Kill it:* Keep the primary jet strictly **normal-blend paint over ink** (which mathematically can never blow out to `#FFFFFF` regardless of overlap), cap Modern's optional additive glow copy at **`0.40–0.52` solo and `<= 0.25` when multiple FX overlap**, and enforce the **hard hold-then-snap envelope**: `1.0` alpha for the entire ~230 ms roar, followed by a violent `<= 80 ms` alpha cutoff and vertical collapse so the jet is 100% gone with half a second to spare before the next swing.
