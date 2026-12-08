# Frostmaw Defences 3D — Round 1 Look Notes (Snowball Mortar, Rime Wall, Ice Spike Trap)

## Shared Camera, Lighting & Scale
- **Camera**: Orthographic, bearing `45.0°`, elevation **`EL = 30.0°`** (exact 2:1 dimetric ground matching the approved 3D Cannon, Sniper, Tesla, Laser, Walls, and Traps after the 28 Oct camera switch in `art-samples/cannon-3d/cannon3d.py` and `art-samples/tower-3d/el_compare.py`).
- **Lighting**: Upper-left warm key sun (`SUN = (112°, 46°)`, matching `look3d.py`), subtle cool back-right rim light (`295°, 34°`), and studio gradient sky (darker below horizon, brighter overhead and on sun side) rendered in **Blender 5.2.4 LTS, Cycles GPU (CUDA)** with OpenImageDenoise, `Standard` view transform.
- **No dark outline**: Strictly omitted per owner decision 30 Oct 2026 (`.claude/skills/art-check/SKILL.md` rule 3).
- **Scale**: `S2 = 75.0 px/BU` at `@2x` (`PPU = 150.0 px/BU` at `@4x`, `37.5 px/BU` at `1x`).
  - 1 game tile diamond = `80 px` wide at `@2x` (`40 px` at `1x`).
  - 2×2 tower footprint (Cannon/Tesla/Sniper) = `132–160 px` wide at `@2x` (`66–80 px` at `1x`).

---

## 1. Snowball Mortar — Concept A "Snow Mangonel" (`mortar`)

### Architecture & Tier Progression (Single Additive Base Model)
- **Body + Turret Split**: Separated into static `MortarBase` (timber sled frame, corner armor, front apron/shield, slatted ammo crate, recessed circular swivel track) + rotating `MortarTurret` (compact swivel carriage, twin A-frame stanchions, braided torsion rope coils, visible horizontal iron pivot axle + flanged bearings) + pivoting `ArmPivot` (centered at the exact visible pivot axle `z = 0.90 BU`).
- **8-Heading Rotation Check**: Audited with BVHTree overlap across all 8 game headings (`0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°`) — **0 arm/base clashes** at every heading (`review/mortar-t3-headings.png`).
- **Tier 1 (`mortar-t1`)**: Heavy weathered dark-timber square sled frame, 4 corner posts with rope-lashed ivory tusks, front shaggy fur-pelt crest with rope-bound glacier crystal & bone fang, snow caps, warm-wood slatted ammo crate holding 3 crystal-studded snowballs, rotating A-frame with rope bindings, visible horizontal pivot shaft + braided torsion rope drums, throwing arm with rope collar, woven wicker basket, and giant ice-spiked snowball.
- **Tier 2 (`mortar-t2`)**: Strictly built on T1 (all base timber, crate, swivel ring, stanchions, and arm stay in exact same coordinates). Bolts riveted dark forged-iron corner armor shoes & caps onto all 4 posts, upgrades front beam to a forged-iron cradle with twin curved ivory tusks + central glacier crystal + 3 hanging icicles, adds riveted iron stanchion hoods, iron pivot yoke, iron arm neck collar, hanging icicles under the crate, and bolder ice shards on all snowballs.
- **Tier 3 (`mortar-t3`)**: Strictly built on T2, **replacing the concept's generic ram-skull apron and front crystal with a mortar-specific siege upgrade**:
  1. Heavy sloped forged-iron **siege recoil battle shield** bolted across the front beam with a recessed **carved steel frost-vent grate & chilled glacier core** (replaces the ram-skull & stock crystal).
  2. Twin continuous forged-iron & steel **ground recoil anchor spades** bracing the front corners into the earth (artillery kick absorption), topped by swept mammoth bumper tusks and glacier-ice buttress crystals.
  3. Twin toothed forged-iron **siege ratchet winch wheels** bolted onto the outer ends of the visible pivot axle.
  4. Twin curved ivory **siege horns** bolted to the arm collar (framing the basket symmetrically in profile like `mortar-a-t3.png`), forged-iron basket reinforcement straps, iron-bracketed ammo crate with a 4th spare snowball, and a bold crown of ice spikes on the loaded snowball.

### Size, Saturation, Watertightness & Idle Loop
| Metric | Mortar T1 | Mortar T2 | Mortar T3 | Real Cannon T1 / T3 | Real Sniper T1 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Rendered `@2x` content | `140 × 179 px` | `143 × 185 px` | `152 × 194 px` | `132 × 144` / `132 × 196` | `160 × 202` |
| In-game `1x` content | `70 × 90 px` | `72 × 93 px` | `76 × 97 px` | `66 × 72` / `66 × 98` | `80 × 101` |
| Mean HSV saturation | `20.3%` | `18.5%` | `19.6%` | `62.5%` (T3 gold) | `48.2%` (T3) |
| Vertices / Faces | `11,801 / 11,649` | `12,679 / 12,765` | `16,407 / 16,407` | — | — |
| Non-manifold / Boundary / Loose | `0 / 0 / 0` | `0 / 0 / 0` | `0 / 0 / 0` | — | — |
| Watertight / 8-heading arm clashes | `True / 0` | `True / 0` | `True / 0` | — | — |

- **Idle Loop (`review/mortar-t3-idle.mp4`)**: Seamless 2.0 s @ 24 fps loop (2× cycles encoded = 4.0 s) where **only** `ArmPivot` subtly rocks `±3.4°` under torsion tension around the visible horizontal axle. Verified via `review/mortar-t3-idle-diff.png` (`tol = 12`): `12,200` changed pixels strictly inside bbox `(227, 127, 385, 371)` (the arm, collar, basket, and loaded snowball); **0 pixels change on the base, crate, stanchions, or ratchet wheels**.
- **Parts deferred to code effects**: Subtle cold frost mist drifting off the loaded snowball and Tier 3 frost-vent grate glow pulse, plus lobbed snowball projectile & splash/slow impact ring.
- **Honest Verdict**: **Matches concept: yes** (with intentional mortar-specific T3 upgrade replacing stock ram skull). Camera, footprint, and height match Cannon/Sniper closely. **What is still off**:
  1. Overall timber/iron saturation (`18.5–20.3%`) sits right at the lower edge of the Modern range (`20–60%`) — beside bright gold Cannon T3, the mortar reads slightly cool/muted; a small warm saturation bump on the wood & rope in Round 2 would make it pop even more on grass.
  2. To allow clean 360° turret rotation without clipping the crate, the A-frame sits on a central circular swivel ring rather than bolted directly to the outer sled sides (making the A-frame slightly narrower than the static concept painting).
  3. On T2/T3, the lowest hanging icicle tips under the crate dip slightly below `z = 0` (`z_min = -0.06` / `-0.108` BU); easily trimmed `0.06–0.10` BU shorter in Round 2 so `z_min >= 0.0`.

---

## 2. Rime Wall — Concept A "Glacier Blocks" (`wall`)

### Design, Desaturation & States
- **Exact 1-Tile Cube**: Built to match `server/public/assets/buildings/walls/top.3d1..3d5@2x.webp` (`80×81 px` content inside `84×84 px` @2x = `42×42 px` @1x) at `EL = 30.0°`. Half-diagonal `0.5333 BU` (`SIDE = 0.75425 BU`), height `0.61584 BU` -> renders to **`81 × 78.5 px` at `@2x` (`40.5 × 39.2 px` at `1x`)**.
- **Desaturated Glacier Palette**: Brought saturation down from the concept painting's **`79.7%`** (candy blue) to **`41.6%`** (intact) / **`38.7%`** (damaged) / **`32.5%`** (heavily damaged) — dead center of the Modern 20–60% range. Uses Cycles `ShaderNodeBevel` edge-detection frost on flat-shaded triangular glacier facets + chilled deeper slate-blue lower base so the block holds crisp 3D form even on Frostmaw snow ground.
- **States**:
  - **Intact (`wall-intact`)**: Chiseled gem-cut glacier cube with chamfered crown, crisp frosted bevel edges, sparse internal fracture seams, and integrated watertight hanging icicles tucked beneath the upper lips.
  - **Damaged (`wall-damaged`)**: Deep jagged chiseled fracture crater carved through center and front lip, frosted broken ledges covered in fresh white rime, and two bold clusters of fresh regenerating glacier crystal spires sprouting out of the fracture (gameplay tell for slow refreezing).
  - **Heavily Damaged (`wall-damaged-heavy`)**: Shattered half-height glacier stump heavily crusted in fresh white rime with a vigorous regenerating crystal crown actively knitting across the crater.
- **Row & L-Corner Check (`review/wall-row-corner.png`)**: 3 single blocks placed at exact 1-tile pitch (`SIDE = 0.75425 BU`) meet cleanly with tight icy seams in both straight runs and L-corners.

### Size, Saturation & Watertightness
| State | Rendered `@2x` | In-game `1x` | Mean HSV Sat | Verts / Faces | NM / BD / Loose | Watertight |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `wall-intact` | `81.0 × 78.5 px` | `40.5 × 39.2 px` | `41.6%` | `164 / 242` | `0 / 0 / 0` | `True` |
| `wall-damaged` | `81.0 × 85.0 px` | `40.5 × 42.5 px` | `38.7%` | `337 / 460` | `0 / 0 / 0` | `True` |
| `wall-damaged-heavy` | `81.0 × 67.5 px` | `40.5 × 33.8 px` | `32.5%` | `224 / 306` | `0 / 0 / 0` | `True` |
| Real Wall `3d1/3d3/3d5` | `80 × 80–81 px` | `40 × 40.5 px` | — | — | — | — |

- **Parts deferred to code effects**: Subtle frost-sparkle shimmer particles rising off damaged walls while refreezing HP.
- **Honest Verdict**: **Matches concept: yes**. Camera and 1-tile footprint match real game walls to ~1 px. Saturation and snow-ground readability are fixed cleanly. **What is still off**:
  1. On `wall-damaged`, the brightest sunlit white rime facets on the back-left peak come close to snow-ground brightness; pulling the broken-rim rime value down ~8% in Round 2 will keep its silhouette even crisper on snow.
  2. Internal Voronoi hairline cracks on the intact side faces are slightly uniform in thickness compared to hand-painted glacial striations.

---

## 3. Ice Spike Trap — Concept C "Black Ice Pool" (`trap`)

### Design, Snow Camouflage & Krampus Burst
- **Armed State (`trap-armed`)**:
  - **Camouflaged on snow**: Calibrated directly against `yardbg/snow` (`mean RGB = 142, 160, 183`) -> `trap-armed` renders at **`mean RGB = 135, 154, 178`** (`24.1%` sat), blending almost invisibly on snow at 1x (`review/trap-ingame-size.png`) while reading subtly as a frosty glaze on grass.
  - **No radial glowing cracks**: Replaced Trap A's radial lightning-star cracks with organic warped concentric thin-ice pressure rings / hairline frost seams.
  - **Size**: `ARMED_R = 0.345 BU` -> renders to **`56.0 × 29.0 px` at `@2x` (`28.0 × 14.5 px` at `1x`, `0.69` tiles wide)** — matching real Booby Trap (`54 × 30 px` @2x = `27 × 15 px` @1x) within 1–2 px.
- **Burst State (`trap-burst`) & Burst Film (`review/trap-burst.mp4`)**:
  - **Hit area size in tiles**: Trigger footprint = **`1.0 × 1.0 tile`** (`0.69`-tile visual armed patch); erupting burst crown spans **`97 × 72 px` at `@2x` (`48.5 × 36.0 px` at `1x`) = `1.21 tiles` hit diameter** (radius `0.61` tiles — explosive enough to impale the triggering monster and tight neighbors without bloating to 2 tiles!).
  - **Krampus Ice Ridge Style**: 16 sharp flat-faceted 5–6 sided asymmetric crystal spires (`7` hero outward-fanning starburst spikes + `6` mid-ring fangs + `3` outer skirt teeth) + `8` upturned broken frost-crust rim chunks, shaded with directional sapphire-to-cyan-to-icy-white facets + crisp bevel edge glints (`47.1%` mean sat) matching `art-samples/krampus-spikes-3d/`.
  - **Burst Film**: `60` frames @ `30 fps` (`2.00 s`) on real Frostmaw snow showing Armed -> Trigger heave -> Staggered Krampus Spike Eruption -> Peak Hold -> Rapid Retraction.

### Size, Saturation & Watertightness
| State | Rendered `@2x` | In-game `1x` | Tile Span | Mean HSV Sat | Verts / Faces | NM / BD / Loose | Watertight |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `trap-armed` | `56.0 × 29.0 px` | `28.0 × 14.5 px` | `0.69 tiles` | `24.1%` | `322 / 352` | `0 / 0 / 0` | `True` |
| `trap-burst` | `97.0 × 72.0 px` | `48.5 × 36.0 px` | `1.21 tiles` | `47.1%` | `702 / 748` | `0 / 0 / 0` | `True` |
| Real Booby Trap | `54.0 × 30.0 px` | `27.0 × 15.0 px` | `0.68 tiles` | — | — | — | — |

- **Parts deferred to code effects**: Burst shatter ice-shard spray particles, brief frost mist puff, and icy hit flash when triggered.
- **Honest Verdict**: **Matches concept: yes** (with requested snow-camouflage lightening and removal of Trap A's radial star cracks). Armed camouflage on snow and Krampus-style burst read cleanly at 1x and 3x. **What is still off**:
  1. When zoomed to 4x on a dark studio card (`trap-vs-concept.png`), the camouflaged armed pool looks intentionally very quiet/muted because it is tuned to hide on pale snow; on grass (`trap-ingame-size.png`), the pale cool grey patch is naturally more visible (same trade-off as snow-camo traps).
  2. In `trap-burst`, the outer upturned rim chunks sit slightly below `z = 0` (`z_min = -0.020 BU` due to tilt); harmless visually, easily clamped to `>= 0.0` in Round 2.

---

## Round 2 Readiness Checklist
- **Snowball Mortar**: Trim T2/T3 lower crate icicles above `z = 0`, optionally warm timber saturation slightly (+6–8%), render production `body.t1..t3`, `turret.t1..t3` (32 headings + `aim.json`, matching `cannon3d.py`), `top.t1..t3`, ground shadows, damaged/destroyed states, and Classic painted sprites.
- **Rime Wall**: Slightly tone down sunlit peak rime highlight on `wall-damaged`, render `@1x/@1.5x/@2x` `top.3d`, `damaged`, `destroyed` + ground shadow masks matching `walls/` naming, plus Classic painted block.
- **Ice Spike Trap**: Export armed `@1x/@1.5x/@2x`, spent/destroyed fractured ice slab, and burst animation sprite strip (8–12 frames matching Krampus VFX timing) + ground shadow + Classic painted sprites.
