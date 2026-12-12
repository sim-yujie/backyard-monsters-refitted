# Frostmaw 3D Defences — Round 1 Look Notes (Frost Spire, Aurora Beacon, Hush Totem)

## Camera, Light & Look Setup
- **Camera**: Orthographic, elevation **`EL = 30.0°`**, viewing from **bearing `45.0°`** (exact match to the approved real 3D towers: `cannon3d.py`, `sniper3d.py`, `tesla3d.py`, `railgun3d.py`, `look3d.py` / `square3d.py`).
- **Scale**: **`PPU = 150.0` px/unit at 4x** (`75.0` px/unit at `@2x`, `37.5` px/unit at `1x`), ground origin `(0, 0, 0)` aligned at pixel `(300, 585)` on a `600×720` 4x canvas across every tower and every tier.
- **Light**: Sun from **`SUN = (112°, 46°)`** (upper-left, slightly toward viewer, matching `look3d.py`), energy `4.6`, warm `(1.0, 0.96, 0.89)`, angle `9°`; cool overcast sky `(0.40, 0.48, 0.62)` strength `0.45`; subtle camera fill `0.28` + cool back-right rim `0.85` (no shadows).
- **Renderer**: Blender 5.2.4 LTS, **Cycles GPU (CUDA)**, `Standard` view transform with `Medium High Contrast` look (`exposure = -0.10`), **NO dark outline** (owner decision 30 Oct; `.claude/skills/art-check/SKILL.md` rule 3 overrides `look3d.py`).
- **Look-Dev Rounds**: 3 full rounds — Round 1 built base geometry & shaders; Round 2 overhauled lighting contrast, deepened forged dark iron/timber/bone, fixed Spire's buried bone & T3 floating rivets/runes, enlarged Beacon's flanking prisms & fixed T3 spiral runes/leg greaves, and compacted Hush's crossbeam & hood; Round 3 removed Spire's front stray snow pillows, fixed Beacon's T2 fur poke-through, refined Hush's dark-obsidian violet Fresnel crystal shader, and locked idle loops via per-material holdout masking for zero pixel drift outside glowing parts.

---

## Colour Code & Code Effects (Not Built as Floating Mesh)
- **Frost Spire (blue ice = slow/freeze)**:
  - Code effects for round 2 / gameplay: **orbiting frost shards** (4 in T1/T2, 6 in T3), slow-aura ground ring, and radial freeze-pulse wave erupting from the obelisk tip.
  - Note: Tier 3's 4 secondary glacier crystal spurs ARE physically socketed into the iron buttress claws (nothing floats in the `.glb`).
- **Aurora Beacon (teal-green = heal; ONLY green in the Frostmaw set)**:
  - Code effects for round 2 / gameplay: **floating aurora halo ring** hovering around the upper crystal cluster, rising teal-green heal wisps, and expanding heal-pulse ring.
- **Hush Totem (dark violet = curse/anti-heal; ONLY violet in the Frostmaw set)**:
  - Code effects for round 2 / gameplay: **downward-draining dark-violet cursed smoke** pouring out of the hollow chest cavity onto the ground and the cursed anti-heal ground zone ring.
  - Note: The enlarged obsidian-violet void crystal IS physically seated in a dark carved socket cup on the hollow chest floor, and Tier 3's spiked iron halo IS rigidly bolted via rear iron stanchions to the spine post and crossbeam (nothing floats in the `.glb`).

---

## Real Tower Size Reference (`server/public/assets/buildings/*@2x.webp`, shown as 1x game px)
| Real Tower | Tier 1 (`1x`) | Tier 2 (`1x`) | Tier 3 (`1x`) | Mean Sat (`%`) |
| :--- | :---: | :---: | :---: | :---: |
| **Cannon Tower** | `66 × 72` | `66 × 87` | `66 × 98` | `38.6 – 73.6%` |
| **Sniper Tower** | `80 × 101` | `80 × 131` | `80 × 161` | `45.1 – 55.3%` |
| **Tesla Tower** | `66 × 112` | `66 × 135` | `66 × 156` | `40.8 – 58.3%` |

---

## 1. Frost Spire — Concept A "Glacier Obelisk"

### Tier Progression (One Shared Base Model; Fixed Anchor)
- **Tier 1 (`spire-t1`)**: 4-corner faceted dark alpine stone plinth with sculpted snowdrifts, 4 pairs of inward-leaning hewn timber posts bound with braided rope coils and a studded timber cross-collar, 4 sweeping mammoth tusks (hero left/right + rear stabilizers), front carved femur bone totem lashed in front of the front stone block, and central 6-sided faceted desaturated glacial obelisk crystal with fused basal ribs.
- **Tier 2 (`spire-t2`)**: Keeps every Tier 1 part identically in place (`0 px` drift on detail crops); obelisk grows taller (`+0.50` units); adds lower and upper forged riveted dark-iron collar bands with corner clamp lugs, a continuous frosted snow rim hugging the upper collar, and 6 hanging glacial icicles attached beneath the upper iron rim.
- **Tier 3 (`spire-t3`)**: Keeps every Tier 1 & Tier 2 part identically in place; obelisk reaches full towering peak (`+0.50` units) with an inlaid glowing angular **frost rune** on the front crystal face; adds 4 tall flared riveted iron armor buttresses with 4 physically socketed outward-flaring glacier crystal spurs, a lower flared iron armor skirt, and an obelisk-specific **front frost-iron crest medallion** (swept iron fang-wings + glowing diamond frost keystone + layered dark winter fur ruff) replacing the concept's reused ram skull.

### Metrics, Size vs Real Towers & Watertightness (`glb-watertight.json`)
| Tier | Size (`1x` px) | Size (`@2x` px) | Mean Sat / Val | Triangles | Welded Verts | Non-Manifold | Boundary | Physical Assemblies / Floating | Watertight |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **T1** | `68.5 × 92.0` | `137 × 184` | `40.8% / 59.6%` | `60,976` | `30,589` | `0` | `0` | `1 / 0` | **YES** |
| **T2** | `68.5 × 108.5` | `137 × 217` | `38.5% / 57.0%` | `65,464` | `32,895` | `0` | `0` | `1 / 0` | **YES** |
| **T3** | `68.5 × 124.5` | `137 × 249` | `36.8% / 56.1%` | `71,156` | `35,873` | `0` | `0` | `1 / 0` | **YES** |

- **Footprint & Size**: `68.5 px` wide at `1x` matches Cannon (`66 px`) and Tesla (`66 px`) closely; height (`92 → 108.5 → 124.5 px`) sits cleanly between Cannon (`72 → 98 px`) and Tesla (`112 → 156 px`).
- **Idle Loop (`review/spire-t3-idle.mp4`)**: Pulsing frost-charge luminescence strictly on `glacier_ice` and `frost_rune` materials (central crystal, spurs, etched frost rune, diamond keystone, icicles). Verified by `review/spire-t3-loopdiff.png` (`20,628` changing pixels, bbox `[227, 158, 357, 551]`, **0 pixels changed outside crystal/rune**).

### Honest Verdict
- **Concept Match**: **Yes** (with all `picked-fixes.md` corrections applied: 30° camera showing plinth top, desaturated glacial blue, orbiting shards moved to code effect, ram skull replaced by obelisk-specific frost-iron crest crown).
- **What is still off**: The concept's painted ice had rich internal translucent refractions and snow tucked organically into individual wooden cracks; our procedural PBR glacier shader reads cleanly on grass and snow, though the upper spire facets could gain subtle hand-painted internal fracture streaks in a later polish pass if the owner wants extra hand-painted texture.

---

## 2. Aurora Beacon — Concept A "Aurora Prism"

### Tier Progression (One Shared Base Model; Fixed Anchor)
- **Tier 1 (`beacon-t1`)**: 16-stave tapered weathered timber cauldron drum with a thick rope-tied wooden basin rim, dual-row sculpted warm beast-fur upper ruff and lower skirt, 4 splayed timber buttress legs with carved 3-toe bone hoof feet and ankle crisscross rope wraps, 4 sweeping rope-lashed mammoth tusks (front tusk slightly lower to frame the prism; rear tusk lowered so the central crystal peak owns the silhouette), small cool slate-ice accent charm on the front-left leg, and a bold 3-front + 2-back faceted **aurora teal-green** crystal cluster seated inside the basin.
- **Tier 2 (`beacon-t2`)**: Keeps every Tier 1 part identically in place; adds a forged riveted dark-iron drum armor belt with 4 corner iron brackets, 4 riveted iron shin-greave plates mounted cleanly above the ankle ropes on all 4 legs, taller central prism, and 4 budding secondary aurora crystals inside the rim.
- **Tier 3 (`beacon-t3`)**: Keeps every Tier 1 & Tier 2 part identically in place; mounts a riveted forged-iron **crenellated crystal crown ring** flush on top of the wooden basin rim (interlocking cleanly around the 4 tusks) holding 8 uniform aurora teal-green rim crystals with a raised rear crown arch bar, bolts 4 heavy iron shoulder shields etched with Frostmaw spiral runes onto the drum belt, and raises the central aurora prism to full peak.

### Metrics, Size vs Real Towers & Watertightness (`glb-watertight.json`)
| Tier | Size (`1x` px) | Size (`@2x` px) | Mean Sat / Val | Triangles | Welded Verts | Non-Manifold | Boundary | Physical Assemblies / Floating | Watertight |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **T1** | `69.0 × 82.0` | `138 × 164` | `41.7% / 53.8%` | `78,204` | `39,436` | `0` | `0` | `1 / 0` | **YES** |
| **T2** | `69.0 × 87.5` | `138 × 175` | `39.4% / 53.6%` | `83,260` | `42,044` | `0` | `0` | `1 / 0` | **YES** |
| **T3** | `69.0 × 94.5` | `138 × 189` | `37.8% / 52.0%` | `93,036` | `47,174` | `0` | `0` | `1 / 0` | **YES** |

- **Footprint & Size**: Narrowed from the concept's `77 px` down to **`69.0 px` @1x**, matching Cannon (`66 px`) and Tesla (`66 px`); height (`82 → 87.5 → 94.5 px`) closely matches Cannon (`72 → 87 → 98 px`).
- **Idle Loop (`review/beacon-t3-idle.mp4`)**: Gentle aurora-heal heartbeat pulse strictly on `aurora_crystal` (central prism cluster + all 8 rim crystals). Verified by `review/beacon-t3-loopdiff.png` (`16,538` changing pixels, bbox `[214, 283, 385, 462]`, **0 pixels changed outside aurora crystals**).

### Honest Verdict
- **Concept Match**: **Yes** (with all `picked-fixes.md` corrections applied: floating aurora halo moved to code effect, footprint fitted to Cannon's square, T3 crystal ring seated flush on the rim, uniform aurora teal-green kept as the only green in the set).
- **What is still off**: Because the 3D camera is a true 30° isometric elevation with a real circular cauldron, the front tusk slightly overlaps the lower middle of the central crystal more than in the slightly flattened painting, and the sculpted fur tufts read slightly more geometric/faceted up close at 4x than painted brush fur (at 1x–3x game size they read cleanly as shaggy pelt).

---

## 3. Hush Totem — Concept C "Hollow Effigy"

### Tier Progression (One Shared Base Model; Fixed Anchor)
- **Tier 1 (`hush-t1`)**: 3D grounded timber base plinth with 4 corner splayed rope-bound log bundles and a solid rear timber spine pole, deep 3D hollow wooden rib-frame torso with a solid concave dark timber rear shell, weathered ragged dark Frostmaw hide lower apron (replacing the concept's red-and-white striped banners), enlarged double-terminated **dark-obsidian royal-violet void crystal** physically seated in a dark socket cup inside the hollow chest cavity, dense multi-layer sculpted dark umber-plum feathered cloak and sweeping hood, compact horizontal rough-hewn timber crossbeam with rope-lashed gnarled winter branches, menacing carved pale-bone shaman mask with deep recessed eye sockets, and twin sweeping segmented horns with dark wood cuffs.
- **Tier 2 (`hush-t2`)**: Keeps every Tier 1 part identically in place; adds riveted forged-iron horn cuffs, spiked riveted iron crossbeam clamps, heavy curved iron rib-frame flank straps, a riveted iron base armor collar, hanging smoked violet-slate frost icicles under both crossbeam tips, and a slightly larger void crystal.
- **Tier 3 (`hush-t3`)**: Keeps every Tier 1 & Tier 2 part identically in place; adds a dramatic **7-spike forged riveted iron halo** rigidly bolted to the rear timber spine pole and crossbeam via heavy rear iron mounting struts (nothing floating), pyramidal spiked iron crossbeam end-caps with larger icicles, twin winged dark-iron chest-guard plates, and a front iron base shield — all inlaid with glowing angular **dark-violet frost runes** (replacing the concept's snowflakes).

### Metrics, Size vs Real Towers & Watertightness (`glb-watertight.json`)
| Tier | Size (`1x` px) | Size (`@2x` px) | Mean Sat / Val | Triangles | Welded Verts | Non-Manifold | Boundary | Physical Assemblies / Floating | Watertight |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **T1** | `74.5 × 86.0` | `149 × 172` | `35.1% / 34.8%` | `56,156` | `28,324` | `0` | `0` | `1 / 0` | **YES** |
| **T2** | `74.5 × 86.0` | `149 × 172` | `33.8% / 35.3%` | `63,308` | `32,000` | `0` | `0` | `1 / 0` | **YES** |
| **T3** | `87.0 × 105.5` | `174 × 211` | `31.8% / 38.1%` | `69,888` | `35,438` | `0` | `0` | `1 / 0` | **YES** |

- **Footprint & Size**: Ground timber footprint stays tightly within `~56–62 px @1x`; overhead crossbeam spans `74.5 px` (T1/T2) to `87.0 px` (T3 with spiked end-caps), comparable to Sniper (`80 px` wide); height (`86 → 105.5 px`) sits right alongside Cannon T3 (`98 px`) and Sniper T1 (`101 px`).
- **Idle Loop (`review/hush-t3-idle.mp4`)**: Cursed dark-violet heartbeat pulse strictly on `void_crystal` and `violet_rune` (central void crystal + T3 chest & base violet frost runes). Verified by `review/hush-t3-loopdiff.png` (`5,530` changing pixels, bbox `[219, 426, 380, 607]`, **0 pixels changed outside void crystal & violet runes**).

### Honest Verdict
- **Concept Match**: **Yes** (rebuilt from a flat front painting into a full 3D statue at exact 30° tower camera; all `picked-fixes.md` faults resolved: no red/white banners, violet frost runes instead of snowflakes, spiked halo rigidly bolted in back, void crystal enlarged and brightly rimmed in royal violet so it reads unmistakably at 1x on grass and snow).
- **What is still off**: On Tier 3, the sunlit upper-left face of the left pyramidal iron crossbeam end-cap catches a strong bright specular reflection from the upper-left sun (brighter than the right end-cap); slightly beveling or breaking up that flat pyramid face in Round 2 export will soften that hot highlight. Also T1→T2 height stays equal (`86 px`), relying on iron cuffs/clamps/straps/base collar rather than vertical growth until T3's halo lifts it to `105.5 px` (faithful to `hush-c-t1/t2`).
