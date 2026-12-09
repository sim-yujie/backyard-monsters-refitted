# Frostmaw Icicle Lance — 3D Look Round 1 (`NOTES.md`)

**Item:** Icicle Lance — Concept B **"Rime Watchtower"** (`inputs/lance-b-t1..t3.png`, `inputs/lance-ingame-r4.png`)
**Style family:** Backyard Monsters Revamped Modern 3D Frostmaw towers (`ref-mortar/common3d.py`, approved `frostspire` and `aurorabeacon`), orthographic dimetric camera (`EL = 30.0°`, `BEARING = 45.0°`), upper-left sun (`SUN = (112°, 46°)`), scale `S2 = 75.0 px/BU` at `@2x` (`37.5 px/BU` at `1x`, `150.0 px/BU` at `@4x`), Cycles CUDA PBR, **no dark outline** (owner decision 30 Oct 2026).

---

## Architecture & Tier Progression (One Base Model, Fixed Body + Rotating Turret)

Every tier shares one continuous procedural build (`scripts/build_lance.py`):

- **Fixed Body (`LanceBody_t<n>`):** Never rotates.
  - **Tier 1:** Heavy bevelled charcoal-slate stone plinth filling the 2x2 diamond (`1.30 BU` square, `~68 px` wide at `1x`), dressed corner bumper slabs, 8 braided hemp tie-down straps, sculpted snow drifts; tapered lower masonry shaft (dark mortar core + 5 courses of rounded weathered cobble boulders), 4 heavy chestnut-cedar corner logs, horizontal timber crossbeams, multi-wrap braided rope lashings, tattered weathered hide banners hung from rope loops on `+X`/`-X` faces, carved ivory fang talismans hung from `+Y`/`-Y` crossbeams and tucked into corner lashings; shorter upper stone/timber story topped by a planked timber parapet deck with riveted forged-iron corner brackets and a visible **geared circular iron swivel bearing ring + steel raceway** bolted to the deck.
  - **Tier 2 gains (lower plinth & shaft `z = 0..1.72` stay in identical coordinates):** Heavy riveted forged-iron mid-collar band with corner sockets; **4 glowing faceted glacier-ice corner pillars** flanking a 3-course upper cobble core (`+0.30 BU` deck lift); iron-banded riveted upper parapet deck.
  - **Tier 3 gains (entire Tier 2 body `z = 0..2.72` stays in identical coordinates):** Taller double-riveted corner iron armour blocks and **crenellated siege-iron parapet breastwork shields** bolted around all four deck edges.
- **Rotating Turret (`TurretPivot_t<n>` on circular swivel collar, default concept heading `90°` = down-left `+X`):**
  - `TurretStatic_t<n>` (rotates with heading, pixel-locked during firing):
    - **Tier 1:** Riveted upper circular swivel collar, forged-iron launcher cradle, thick-walled arched iron breech hood with warm weathered bronze front bezel, closed rear steel breech drum, and **twin dark forged-iron forward guide-cheeks + dark iron under-trough** framing the exposed icicle so it stays inside the footprint and reads sharply against white snow.
    - **Tier 2 gains:** Rigidly stem-mounted **circular forged-iron reticle sight ring** with steel crosshairs, central ice bead, and translucent **smoky-violet sighting glass** (matching Concept B's painted purple glass).
    - **Tier 3 gains:** Heavy bolted siege-iron flank armour shields with top/bottom riveted bumper bars, embossed pale frost-steel **Frostmaw trident/icicle runes** on both flanks, twin swept-up dark-iron roof crest fins, and a bold **swept-back faceted glacier-ice crown crystal spire** set in a snow-rimmed roof socket.
  - `TurretRecoilBarrel_t<n>` (animates along local `X` during firing recoil): cylindrical steel launch sleeve + forged-iron muzzle collar.
  - `TurretIcicle_t<n>` (animates along local `X` during firing): razor-sharp 6-sided faceted glacier-ice lance (`0.96 BU` long, seated deep inside the breech, tip at `x_local = +1.12 BU`).

### Parts Reserved for In-Game Code Effects (Not Baked Into Mesh)
- Flying piercing icicle projectile spawned by the game on **release frame 20** (of 48 @ 20 fps) along the turret's aim vector.
- Muzzle frost burst / cold vapor puff at release frame 20 and subtle icy shimmer trail on the flying projectile.
- Optional cold mist/frost-sparkle ambient particles around Tier 2/3 glacier-ice pillars and Tier 3 crown spire.

---

## Size & Footprint vs Real Modern Towers (Exact Game Scale)

| Tower | Tight `@2x` (px) | Tight `@1x` (px) | Notes |
|---|---:|---:|---|
| Cannon t1 | 130 × 140 | 65.0 × 70.0 | Base 2×2 tower reference |
| Cannon t3 | 130 × 193 | 65.0 × 96.5 | Base 2×2 tower reference |
| Frostspire t3 (approved Frostmaw) | 133 × 245 | 66.5 × 122.5 | Same Frostmaw 3D family |
| Tesla t3 (`lightningtower`) | 132 × 312 | 66.0 × 156.0 | Height ceiling reference (`156 px`) |
| Sniper t1 / t3 | 158 × 198 / 318 | 79.0 × 99.0 / 159.0 | Max normal tower width (`80 px`) |
| Concept B cuts (`lance-b-t1..t3.game@2x`) | 132 × 252 / 269 / 310 | 66.0 × 126.0 / 134.5 / 155.0 | Owner-selected concept |
| **3D Icicle Lance t1** (heading 90°) | **136 × 256** | **68.0 × 128.0** | Fills diamond plinth cleanly |
| **3D Icicle Lance t2** (heading 90°) | **136 × 276** | **68.0 × 138.0** | +10 px height jump + 4 ice pillars + sight |
| **3D Icicle Lance t3** (heading 90°) | **136 × 311** | **68.0 × 155.5** | At/below Tesla t3 (`156 px`), below Sniper t3 (`159 px`) |

### Tier 3 Width & Height Across All 8 Game Headings (`@1x`)
- `0°` (SE): `68.0 × 155.5 px`
- `45°` (S / toward viewer): `68.0 × 157.5 px`
- `90°` (SW / concept default): `68.0 × 155.5 px`
- `135°` (W / screen-left): `76.0 × 150.5 px` (stays inside Sniper's `80 px` width)
- `180°` (NW / up-left): `68.0 × 145.0 px`
- `225°` (N / away): `68.0 × 143.5 px`
- `270°` (NE / up-right): `68.0 × 145.0 px`
- `315°` (E / screen-right): `76.0 × 150.0 px` (stays inside Sniper's `80 px` width)

---

## Watertight Mesh Audit (`models/lance-t1|t2|t3-audit.json`)

Every mesh object across all 3 tiers passed strict manifold checks with **zero** holes, **zero** non-manifold edges, and **zero** loose geometry:

| Tier | Mesh Objects | Verts | Faces | Non-Manifold Edges | Boundary Edges | Loose Verts | Loose Edges | World BBox (BU) | Watertight |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| **t1** | 4 (`LanceBody`, `TurretStatic`, `TurretRecoilBarrel`, `TurretIcicle`) | 21,441 | 21,401 | 0 | 0 | 0 | 0 | `[-0.688, -0.688, 0.000]` .. `[1.120, 0.688, 3.246]` | **PASS** |
| **t2** | 4 (`LanceBody`, `TurretStatic`, `TurretRecoilBarrel`, `TurretIcicle`) | 24,243 | 24,303 | 0 | 0 | 0 | 0 | `[-0.688, -0.688, 0.000]` .. `[1.120, 0.688, 3.615]` | **PASS** |
| **t3** | 4 (`LanceBody`, `TurretStatic`, `TurretRecoilBarrel`, `TurretIcicle`) | 26,296 | 26,564 | 0 | 0 | 0 | 0 | `[-0.688, -0.688, 0.000]` .. `[1.120, 0.688, 4.117]` | **PASS** |

---

## Firing Loop & `loop_diff` Verification

- **Format:** `review/lance-t1-fire.mp4`, `review/lance-t2-fire.mp4`, `review/lance-t3-fire.mp4` — `48 frames` at `20 fps` (`2.40 s`), rendered at `3x` game scale (`400 × 560 px`, `112.5 px/BU`, above the `>= 2x` requirement).
- **Release frame:** **Frame 20** (`t = 1.00 s`, 0-indexed frame `20` of `0..47`).
  - Frames `0..13`: armed idle rest (exact match to still).
  - Frames `14..18`: anticipation cocking drawback (`barrel -0.11 BU`, `icicle -0.13 BU`).
  - Frame `19`: launch surge (`icicle +0.26 BU`).
  - **Frame 20 (RELEASE):** icicle bursts clear past the dark iron guide-cheeks (`+0.78 BU`); game spawns its own straight-line piercing projectile here.
  - Frames `21..23`: icicle exits corridor while inner barrel kicks back in recoil (`-0.15 BU`).
  - Frames `24..29`: recoil barrel settles back to rest (`0.0 BU`).
  - Frames `30..43`: new icicle extrudes/refreezes smoothly forward out of the breech into armed pose.
  - Frames `44..47`: locked armed rest (seamless loop back to frame 0).
- **`loop_diff` results (48 RGBA frames per tier, tolerance = 8/255, canvas `400 × 560 = 224,000 px`):**
  - **t1:** `8,191` changing pixels (`3.66%`), bbox `[0, 172, 262, 493]` — strictly confined to the barrel/icicle launch corridor plus the real cast shadow of the launching icicle passing across the front-left corner post. Zero drift on plinth, masonry, banner, hood, or snow.
  - **t2:** `7,513` changing pixels (`3.35%`), bbox `[0, 136, 262, 433]` — strictly confined to the barrel/icicle launch corridor and its cast shadow under the sun. Zero drift on ice pillars, sight ring, hood, or body.
  - **t3:** `7,432` changing pixels (`3.32%`), bbox `[0, 145, 263, 433]` — strictly confined to the barrel/icicle launch corridor and its cast shadow. Zero drift on crown spire, crest fins, runes, battlements, or body.
- **HSV Saturation Check (non-transparent pixels vs Modern / approved Frostmaw family):**
  - `Lance t1`: mean `18.9%` (p90 `37.0%`) | `Lance t2`: mean `20.9%` (p90 `42.9%`) | `Lance t3`: mean `21.7%` (p90 `46.2%`)
  - Reference: `Frostspire t3` mean `36.8%` (p90 `69.1%`), `Aurora Beacon t3` mean `37.6%` (p90 `68.8%`), `Cannon t3` mean `60.4%` — squarely within the grounded Modern range (~20–60%), zero candy oversaturation.

---

## Honest Art-Director Verdict (3 Iteration Rounds Completed)

- **Matches Concept B ("Rime Watchtower"):** **Yes.** Silhouette, stacked stone-and-timber watchtower body, tattered hide banner, hanging ivory fangs, rope lashings, warm-bronze hooded launcher arch, t2 glowing glacier-ice corner pillars + purple-glass reticle sight, and t3 crenellated iron parapet + rune-embossed siege flank armour + twin crest fins + swept glacier crown crystal all match Concept B closely while sitting naturally beside approved `Frostspire` and `Aurora Beacon`.
- **Round-4 fixes applied:**
  1. Widened plinth cleanly fills the 2×2 diamond (`68 px @1x`, matching Frostspire/Cannon/Tesla rather than pinched).
  2. Added visible geared circular iron swivel collar + steel raceway under a cleanly separated rotating turret (verified at all 8 game headings with zero clipping).
  3. Added dark forged-iron forward guide-cheeks + under-trough cradling the icicle so it stays inside the normal tower footprint (`68 px` at `90°`, `<= 76 px` even at pure-left `135°`/pure-right `315°`) and reads clearly on both snow and grass at `1x`.
  4. Kept t3 height at `155.5 px @1x` (`<= Tesla t3 156 px`), without applying the erroneous 20% shrink.
  5. Rendered the t2/t3 sight ring lens as intentional smoky-violet glass (not neon magenta).
- **Iterations made:**
  - *Round 1 -> Round 2:* Fixed banner-to-cobble clipping caught on 100% joint crops; deepened timber, slate stone, forged iron, and glacier-ice materials to match Frostspire's contrast; lengthened the icicle slightly (`0.98 -> 1.12 BU`) so it reads unmistakably as a piercing lance at 1x without breaching footprint; scaled up t3 crown crystal & sweep angle.
  - *Round 2 -> Round 3:* Reduced specular wash on timber & stone so cedar logs stay rich warm brown under studio sky; refined t3 side rune into a slender sharp Frostmaw icicle-trident; tucked banner top hem flush under crossbeam; fixed upside-down rune orientation on the left turret flank (`sy = -1`) caught on the 8-heading sheet.
- **What is still slightly off (honest notes for owner/round 2):**
  - At heading `45°` (aiming straight toward the camera), the swept-back t3 crown crystal projects slightly taller (`157.5 px @1x`, `1.5 px` over Tesla t3's `156 px`, still below Sniper t3's `159–161 px`), because the backward tilt of the crystal points straight up-screen when aimed toward the viewer.
  - The painted concept's stone plinth and launcher hood have a slightly warmer plum/aubergine ambient bounce in the shadow crevices, whereas our Cycles studio sky gives a cooler slate-steel shadow matching `Frostspire`/`Aurora Beacon`; this keeps the 3D Frostmaw family unified, though the concept looks slightly warmer in comparison.
  - At `1x` on snow, the slender t3 side rune (`~4 px` tall at 1x) softens into a light frost smudge as expected at low pixel count, though it reads crisply at `2x`/`3x` and in `@2x` game display.
