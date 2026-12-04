## Direction 1: Magma Furnace Torrent

**Read (0.4 s):** A thick, widening cone of churning molten dragon-fire pours from Korath’s jaws, shedding dark charcoal smoke curls and embers as it splashes across Fomor’s near flank.

**Build — (c) Mix (painted cone + billows/smoke):**
- **Timing:** 0–120 ms cone extends/unfurls to target; 120–280 ms flickers between frames while billows roll outward and splash wraps Fomor; 280–450 ms cone shrinks/fades while soot puffs linger and dissipate. When Korath faces away, `mouth_flare` sits behind his head as a glowing furnace collar.
- **At 45 px:** `mouth_flare` (root) + 1 `cone_body` (X-scale `0.48`, Y-scale clamped `0.85` so it stays chunky) + 2 `flame_billow` rolling mid-to-far + 1 `impact_splash` on Fomor’s near edge + 3 `soot_puff` peeling off cone shoulders/impact + 2 `ember_cluster` = **10–14 pieces** (Low FX = **4**: flare, cone, splash, 1 soot).
- **At 150 px:** Same rig; `cone_body` X-scale `1.45` with 4–5 staggered `flame_billow` spawning along the jet (growing `0.6×→1.35×` to mask stretch), 3–4 `soot_puff`, 2 `ember_cluster`, 1 `impact_splash` = **11–14 pieces** (Low FX = **4**).

**Pieces (all horizontal pointing RIGHT, world px):**
- `cone_body` (2 flicker frames): Blunt glowing throat (left) widening into rolling, wave-crested lava flame with dark soot curls along outer edges; **96×44 px**.
- `mouth_flare` (1): Dense incandescent furnace-bloom cap tapering right; **24×24 px**.
- `impact_splash` (2): Asymmetric C-shaped fiery crescent curving right around near flank (open right cavity keeps Fomor’s face readable); **42×46 px**.
- `flame_billow` (2 variants): Sculpted rolling orange-crimson fire cloud with dark soot belly, swept right; **24×22 px**.
- `soot_puff` (2 variants): Opaque painted charcoal smoke curl with red under-bounce, drifting right; **22×20 px**.
- `ember_cluster` (1): 5 crisp orange-gold cinder streaks flying right; **28×18 px**.

**Palettes:**
- *Modern:* Cream-white core `#FFF6C8`, molten gold `#FFC41F`, furnace orange `#FF5508`, deep crimson `#B3140A`, dark soot `#2B1C19`, warm ash `#5A3E36`.
- *Classic:* Dusty ochre core `#F2DF9E`, tarnished amber `#D9932B`, burnt rust `#B84716`, brick red `#7A1E14`, smoky umber `#362B28`, dusty ash `#61534C`.

**Level Growth:**
- **L4:** Cone Y-scale `0.78` (~34 px far width), orange-heavy frame, 10 pieces (2 billows, 2 soot, 1 ember), splash `0.85×`.
- **L5:** Cone Y-scale `0.95` (~42 px), 12 pieces (3 billows, 3 soot, 2 embers), splash `1.0×`.
- **L6:** Cone Y-scale `1.15` (~51 px), brighter white-yellow core frame, 14 pieces (4 billows, 4 soot, 2 embers, flare `1.2×`), splash `1.18×`.

**Modern Painter Prompt (1536×1024):**
> Hand-painted 2D isometric game VFX sprite sheet on a flat pure solid `#FF00FF` magenta background. Menacing, heavy molten dragon-breath fire matching a lava-rock golem’s chunky, saturated painted style (same sculptural weight as painted crystal-shard VFX). NO lightning, NO zig-zag lines, NO thin wisps, NO cartoon flat flames, NO soft outer glow or semi-transparent fog bleeding into the magenta—every piece must have crisp, opaque painted edges and bold dark charcoal smoke curls. Rich baked fire palette: white-yellow core `#FFF6C8`, gold `#FFC41F`, vivid orange `#FF5508`, deep crimson outer tongues `#B3140A`, opaque dark charcoal soot `#2B1C19`. Strict non-overlapping layout with generous `#FF00FF` padding, all directional pieces horizontal pointing RIGHT:
> - Top band (y 0–512), 2 stacked horizontal strips (each 1480×240): two flicker frames of a thick widening turbulent flame cone (blunt blazing throat on left flaring wide into rolling billowy lava waves and dark soot curls on right).
> - Bottom band (y 512–1024), 2 rows × 4 cells (each ~360×240): Row 1: [1] dense fiery mouth flare cap pointing right; [2–3] two frames of an asymmetric C-shaped fiery crescent splash with ember sparks and soot curl (curved open on right); [4] cluster of 5 crisp flying ember streaks pointing right. Row 2: [1–2] two chunky rolling orange-crimson flame billows with dark soot undersides; [3–4] two opaque curling charcoal smoke puffs with glowing crimson under-rims.

**Classic Repaint Prompt:**
> Repaint the reference sprite sheet in a Classic 2009 pre-rendered 3D Flash game look: keep the EXACT layout, piece positions, silhouettes, crisp opaque edges, and solid `#FF00FF` magenta background untouched. Shift colors into a darker, dustier, less saturated molten palette—core `#F2DF9E`, amber `#D9932B`, burnt rust `#B84716`, brick crimson `#7A1E14`, smoky umber soot `#362B28`—with matte-3D shading and strong readability against dark brown grass.

---

## Direction 2: Rolling Pyroclastic Belch

**Read (0.4 s):** Korath belches an expanding chain of heavy, tumbling volcanic fire-clouds and black soot that swells into a wide, blistering wave against Fomor.

**Build — (b) Billows (flamethrower emitter):**
- **Timing:** 0–120 ms billows erupt sequentially from mouth toward target, expanding continuously and cooling (`core_billow`→`outer_billow`); 120–300 ms impact splash blooms while billows roll past; 300–450 ms soot curls linger and fade. Zero stretching distortion at any span (45–260 px). Back-facing swings anchor `throat_jet` behind Korath’s head.
- **At 45 px:** 1 `throat_jet` + 4 overlapping billows stepped 10→42 px scaling `0.55×→1.25×` (creating a fat ~40 px cone envelope) + 1 `impact_wrap` + 3 `soot_curl` + 2 `cinder_burst` = **11–14 pieces** (Low FX = **4**: throat, 2 scaled outer billows, splash).
- **At 150 px:** 1 `throat_jet` + 6 overlapping billows spaced ~24 px scaling `0.50×→1.50×` (subtle ±7° roll) + 1 `impact_wrap` + 3–4 `soot_curl` + 2 `cinder_burst` = **13–14 pieces** (Low FX = **4**).

**Pieces (all horizontal pointing RIGHT, world px):**
- `throat_jet` (1): Compact pressurized white-gold blast plug erupting right; **28×22 px**.
- `core_billow` (2 variants): Hot chunky yellow-orange molten fireball cloud with crimson ridges, swept right; **28×26 px**.
- `outer_billow` (2 variants): Wider deep crimson-orange rolling flame-and-soot cloud, swept right; **34×32 px**.
- `impact_wrap` (2): Heavy crescent lava bloom wrapping near flank with soot back-curl, open right; **44×48 px**.
- `soot_curl` (2 variants): Opaque dark volcanic smoke bolus with red-lit rim, trailing right; **24×22 px**.
- `cinder_burst` (1): Chunky glowing slag droplets and sparks spraying right; **30×22 px**.

**Palettes:**
- *Modern:* White-gold `#FFF9D6`, tangerine `#FF7700`, vermilion `#DC2808`, blood-ember `#8C0E0E`, volcanic soot `#241A1A` / `#473634`.
- *Classic:* Bone-yellow `#EAD89C`, muted marigold `#CC7A22`, dusty terracotta `#9E3416`, maroon `#661914`, weathered slate-brown `#332B29` / `#594E4A`.

**Level Growth:**
- **L4:** End-scale `0.90×` (~30 px wide), 4 billows (1 core, 3 outer = orange-crimson), 2 soot, 1 cinder (**10 pieces**).
- **L5:** End-scale `1.15×` (~39 px), 5 billows (2 core, 3 outer), 3 soot, 2 cinders (**12 pieces**).
- **L6:** End-scale `1.38×` (~47 px), 6 billows (3 core for hot spine, 3 outer), 4 soot, 2 cinders, splash `1.2×` (**14 pieces**).

**Modern Painter Prompt (1536×1024):**
> Hand-painted 2D isometric game VFX sprite sheet on a flat pure `#FF00FF` magenta background. Heavy volumetric pyroclastic dragon-fire clouds for a lava golem—chunky, sculptural, premium brushwork. NO jagged lightning, NO thin streaks, NO translucent mist or soft glow bleeding into magenta; every cloud and smoke piece must have crisp opaque edges. Baked palette: white-gold `#FFF9D6`, tangerine `#FF7700`, vermilion `#DC2808`, deep blood-red `#8C0E0E`, opaque charcoal smoke `#241A1A`. Clean 3-row × 4-column grid (12 cells, wide `#FF00FF` margins), all pieces oriented horizontal pointing RIGHT:
> - Row 1: [1] dense white-gold pressurized mouth flame plug pointing right; [2–3] two sculpted hot yellow-orange molten fireball clouds with crimson ridges; [4] cluster of chunky glowing slag embers spraying right.
> - Row 2: [1–2] two larger rolling crimson-orange volcanic flame billows with dark charcoal soot curling off their outer edges; [3–4] two frames of a heavy C-shaped fiery impact splash wrapping left-to-right with open right side.
> - Row 3: [1–2] two dense opaque swirling black-charcoal smoke boluses with red ember under-lighting; [3–4] two smaller hot secondary fire-tongues with soot tips pointing right.

**Classic Repaint Prompt:**
> Repaint the reference sprite sheet in a Classic 2009 pre-rendered 3D Flash look, preserving EXACT grid positions, silhouettes, crisp opaque edges, and solid `#FF00FF` background. Recolor to a darker, dusty, desaturated palette: bone-yellow `#EAD89C`, marigold `#CC7A22`, terracotta `#9E3416`, maroon `#661914`, slate-brown smoke `#332B29` with pre-rendered 3D volume.

---

## Direction 3: Cinder-Wedge Dragon Blast

**Read (0.4 s):** A single brutal, sculptural wedge of roaring crimson-gold dragon-fire and baked black smoke slams into Fomor like a molten battering ram.

**Build — (a) Stretched Painted Cone (+ bookend splash/smoke):**
- **Timing:** 0–120 ms cone scales along X from mouth to target; 120–280 ms alternates its 2 flicker frames while `near_splash` blooms; 280–450 ms cone fades while `smoke_cap` curls drift out. Uses distinct painted cones for L4 vs L6 so level escalation is baked directly into fire density and core heat.
- **At 45 px:** `mouth_collar` + 1 `dragon_cone` (X-scale `0.45`, Y-scale `0.92` = bold 37–50 px wedge) + 1 `near_splash` + 2–4 `smoke_cap` + 2 `spark_fan` = **7–10 pieces** (Low FX = **4**: collar, cone, splash, 1 smoke).
- **At 150 px:** Same rig; `dragon_cone` X-scale `1.36` (Y-scale `1.05`), 4–5 `smoke_cap` along outer rims to break up longitudinal stretch, 2–3 `spark_fan` = **9–11 pieces** (Low FX = **4**).

**Pieces (all horizontal pointing RIGHT, world px):**
- `dragon_cone_L4` (2 flicker frames): Medium widening cone, orange-crimson rolling body, modest yellow throat, painted soot-edged rim; **110×40 px**.
- `dragon_cone_L6` (2 flicker frames): Massive flared dragon-breath wedge, blazing white-yellow core down 60% of length, thick crimson crests, heavy painted soot plumes + baked embers; **110×54 px**.
- `mouth_collar` (1): Heavy molten muzzle blast pointing right; **26×26 px**.
- `near_splash` (1): Sculpted fiery crescent splash with soot wrap, open right; **46×50 px**.
- `smoke_cap` (2 variants): Opaque dark smoke curl with crimson inner glow, trailing right; **24×22 px**.
- `spark_fan` (1): Swept fan of sharp glowing embers pointing right; **34×24 px**.

**Palettes:**
- *Modern:* Sun-white `#FFFBE0`, saffron `#FFB30F`, scarlet-orange `#F24405`, ruby `#9E0F0F`, pitch soot `#221818` / `#4E3935`.
- *Classic:* Sulfur-cream `#E8D69B`, ochre `#C78428`, flame-rust `#AD3E18`, dried-blood `#731C16`, charcoal-taupe `#342C29` / `#5C514B`.

**Level Growth:**
- **L4:** `dragon_cone_L4` Y-scale `0.85` (~34 px far width), 2 `smoke_cap`, 1 `spark_fan`, splash `0.85×` (**7 pieces**).
- **L5:** `dragon_cone_L6` Y-scale `0.85` (~46 px), 3 `smoke_cap`, 2 `spark_fan`, splash `1.0×` (**9 pieces**).
- **L6:** `dragon_cone_L6` Y-scale `1.08` (~58 px), 4 `smoke_cap`, 3 `spark_fan`, splash `1.18×` (**11 pieces**).

**Modern Painter Prompt (1536×1024):**
> Hand-painted 2D isometric game VFX sprite sheet on pure flat `#FF00FF` magenta. Sculptural, menacing dragon-breath cone effects with chunky Krampus-bar painterly weight. NO lightning, NO thin scribbles, NO soft glow or semi-transparent haze touching `#FF00FF`; crisp opaque silhouettes throughout. Baked palette: sun-white `#FFFBE0`, saffron `#FFB30F`, scarlet-orange `#F24405`, deep ruby `#9E0F0F`, opaque black-charcoal smoke `#221818`. Non-overlapping layout with wide `#FF00FF` gutters, horizontal pointing RIGHT:
> - Top 2×2 grid (y 0–580, four 740×275 cells): Top-left & top-right: 2 flicker frames of a medium widening orange-crimson dragon-fire cone with modest yellow throat and dark soot rim curls. Bottom-left & bottom-right: 2 flicker frames of a massive, wider, ferocious flame wedge with blazing white-yellow core, churning crimson crests, thick black smoke curls, and embedded glowing embers.
> - Bottom row (y 590–1024, 5 cells ~295×410): [1] thick fiery mouth collar pointing right; [2] chunky C-shaped fiery crescent impact splash open on right; [3–4] two opaque curling black soot puffs with red rim light; [5] swept fan of crisp orange-yellow embers pointing right.

**Classic Repaint Prompt:**
> Repaint the reference sprite sheet in Classic 2009 pre-rendered 3D Flash style, keeping EXACT layout, silhouettes, crisp opaque edges, and solid `#FF00FF` background. Shift into a darker, dusty, muted palette: sulfur-cream `#E8D69B`, ochre `#C78428`, flame-rust `#AD3E18`, dried-blood `#731C16`, charcoal-taupe smoke `#342C29`.

---

## Bet & Top 3 Risks at 100% Zoom

**My Bet: Direction 1 (Magma Furnace Torrent — Mix).** At 45 px (today’s caged fight), the painted cone guarantees an immediate, unmistakable widening dragon-breath silhouette in a single frame without the "beaded spheres" risk of pure billows (Direction 2). At 150–260 px, the rolling billows and soot puffs break up longitudinal stretching that hurts a pure cone (Direction 3), while keeping Low FX (4 pieces) chunky and using just 2 painter calls per test (1 Modern + 1 Classic).

**3 Biggest Risks at 100% Zoom (Korath ~80 px tall, 45 px jet):**
1. **Magenta key fringe & eroded edges:** Any soft glow or translucent smoke fade into `#FF00FF` keys into pink halos or ragged thin tips. *Guardrail:* Hard-edged opaque brushwork + slight inward chroma-spill clamp in code.
2. **Value collapse on ochre grass & red Fomor:** Without heavy dark soot curls and deep crimson outer wrap (~35% dark soot/crimson, ~45% orange, ~20% cream-yellow core), fire either muddies into the `#6B5825` grass or blows out into yellow lightning again.
3. **Short-span crowding over Fomor’s face:** At 45 px, an oversized or centered burst turns into a sticker covering Fomor’s grin. *Guardrail:* Offset the open-right crescent splash onto Fomor’s near edge and keep L4 visibly slimmer (`0.78×`) than L6 (`1.15×`).
