# Gobbard 3D (new Inferno monster 1, Pit floor 10): notes

## State of play (13 Dec 2026, Round 2 complete)

- **Round 2 complete (all 8 Round 1 faults fixed + full 16-heading game sprite sheets rendered & packed).**
- Built in this worktree (`art3d/gobbard/`), uncommitted for orchestrator review & desk-sheet assembly (`desk-tools/compose_desk.py r2`).
- **Winning Round 2 TRELLIS.2 mesh**: `raw/gobbard-L1-r2-s77.glb` (from fresh Round 2 studio input `inputs/gobbard-L1-r2.png`, seed `77`, 1024 voxel res, 60k target faces, 2048 PBR bake); losers `r2-s42` and `r2-s108` (plus Round 1 `clean-s42/77/108`) logged in `raw/runs.log`.
- **Final assets**: `models/gobbard-L1.blend` (19 MB, packed textures) and `models/gobbard-L1.glb` (17 MB) — strictly watertight (`29,990` verts, `59,992` faces, `0` boundary edges, `0` non-manifold edges/verts, `1` component, signed volume `+0.16284`), separate `g_blob` collection (`g_magma_blob` + 3 trailing molten droplets `g_magma_drop_{1,2,3}`), and three seamless looping actions at 20 fps (`g_idle` 48f, `g_walk` 24f, `g_attack` 36f; max loop-seam error `0.000000` on all three; `min_z = +0.00030` across every frame; max leg extension `<= 0.922`, zero rubber limbs).
- **Review deliverables re-rendered (`review/`)**: `modern-still@{1x,4x}.png` (`50 x 43 px` visible 1x body at front-left `col=4`, inside target `50-58 x 36-44 px`), `classic-still@{1x,4x}.png` (distinct 2009 Flash pre-rendered 3D look), `turnaround-8.png`, `turnaround-8@1x.png`, `frames/{idle,walk,attack}/` (4x PNGs at `col=4`, 36 spp), and 6 H.264 lava-ground MP4 loops (`gobbard-{idle,walk,attack}-{1x,4x}.mp4`, `6.00–7.20 s`, even dims, `yuv420p crf 18 +faststart`).
- **New Round 2 deliverable — full 16-heading game sprite sheets (`sheets/`)**:
  - `gobbard-L1-idle@{1x,2x,4x}.png` (`16 cols x 48 rows`), `gobbard-L1-walk@{1x,2x,4x}.png` (`16 cols x 24 rows`), `gobbard-L1-attack@{1x,2x,4x}.png` (`16 cols x 36 rows`, with `g_blob`), `gobbard-L1-attack-noblob@{1x,2x,4x}.png` (`16 cols x 36 rows`, body only), `gobbard-blob@{1x,4x}.png` (`8` seamless spin frames), and `gobbard-L1-layout.json` (unified `88 x 88` @ 1x box, `anchorX=44, anchorY=68`, `kPxPerUnit1x=47.6`, `directions=16, directionOffset=45, frontLeftCol=4`, 20 fps).
  - Sheet file sizes: `idle` `3.45 / 11.37 / 39.43 MB` (`4x` is `39.43 MB`, right at the ~40 MB threshold — kept in `sheets/` for orchestrator decision), `walk` `1.71 / 5.63 / 19.56 MB`, `attack` `2.64 / 8.67 / 29.93 MB`, `attack-noblob` `2.60 / 8.53 / 29.55 MB`, `blob` `4.1 KB / 35 KB` (rendered `1,928` unique cells in `676.6 s` on GPU 0).
- **Next step**: orchestrator desk sheets (`desk-tools/compose_desk.py r2`), owner sign-off on L1, then game integration & Level 2–6 progression.

---

## Design

Take 3 of the monster1 concepts (owner pick, 12 Dec): `refs/concept/gobbard-t3-full.png`. Role B, siege mortar:
ground, range 280, any building, splash, lobs magma over walls (`refs/concept/roles.md` line 29).

---

## Round 2 Fixes Summary (Faults 1–8)

1. **Head & golden eye**: Generated fresh studio input (`inputs/gobbard-L1-r2.png`) with the obsidian shell stopping cleanly behind the neck and a distinct wide ochre toad head + prominent golden slit-pupil eyes; winning seed `r2-s77` gives clear ochre head/brow separation on both sides and big golden eyes with subtle iris emission (`eye_emit_mult = 0.95`) that read as ~3×3 px gold dots at 1x (`modern-still@1x.png`) and crisp slit-pupil eyes at 4x (`idle f0, f12, f34 blink`).
2. **Lower shell & bold spikes**: `r2-s77` has much sharper curved dark spikes and 360° shell lava cracks; `rig_and_anims.py` additionally lowers only the back carapace dome (`y > -0.22, z > 0.28`) by `~15.5%` (while preserving dorsal spike peaks) so the squat body, head, and huge pouch dominate the silhouette (`50 x 43 px` at 1x).
3. **Dark charred mouth interior + deep orange throat glow**: Added spatial vertex attributes `zone_mouth_inner` (blending mouth cavity base color 92% to dark charred crimson `(0.055, 0.005, 0.003)`) and `zone_throat_glow` (deep fiery orange `(1.0, 0.28, 0.010)` strictly in the back throat), eliminating the pale pink/white hole whenever the mouth opens (`idle f0/f12/f30`, `attack f13–f16`).
4. **White blown-out pouch wedge (root cause fixed)**: Fixed THREE root causes simultaneously: (a) Blender 4+/5+ `ColorRamp` stop ordering (setting `elements[0]` and `elements[-1]` before calling `.new()` so no hidden `(1,1,1)` white stop remained at `1.0`), (b) Blender 4+/5+ `ShaderNodeMix` exact RGBA socket indices (`inputs[6], inputs[7] -> outputs[2]`) instead of name-lookup hitting FLOAT sockets, and (c) removed grazing white `Coat Weight` Fresnel reflection (`Coat Weight = 0.0`) + smoothed pouch-to-chest skinning weights. Zero white wedge on any frame (`idle f0/f12/f30`, `attack f12–f15`, `turnaround-8.png`).
5. **Bright luminous veined orange-yellow pouch**: Calibrated `vein_heat` directly to `r2-s77`'s linear Green vein distribution (`0.014..0.145`) + subtle 3D Voronoi filament boost, lifting the entire translucent pouch (top to bottom, zero maroon upper half) to fiery red-orange walls (`0.34` glow) -> luminous molten orange (`0.8`) -> blazing golden-yellow veins (`1.32` glow), pulsing alive with `pouch_emit_mult`.
6. **Walk legs constant length (no rubber limbs)**: Increased elbow/knee rest bend headroom (`rest_ext ~ 0.79`), matched torso lateral waddle & vertical bob phase to shift weight OVER the planted front leg (instead of lifting the shoulder away from it), reduced stride to sturdy toad `half_stride = 0.048`, and added automated leg hyper-extension checks to `check_all.py` (`g_walk` max leg extension `FL=0.809, FR=0.802, HL=0.916, HR=0.912`, thick bowed legs throughout `walk f0..f21`).
7. **Attack magma bomb, mouth spawn & high upward arc**: Fixed `ColorRamp` & `ShaderNodeMix(VECTOR)` sockets on `g_magma_blob` so ~60% of the orb is dark charred volcanic basalt crust (`(0.028, 0.006, 0.004)`, `0.0` emission, low specular `0.12`, craggy Voronoi bump) separated by blazing orange-red/gold cracks (`2.50` emission), plus 3 small fiery trailing droplets (`g_magma_drop_{1,2,3}`) inside `g_blob`. Evaluated exact world-space open-mouth coordinates from the rig at f15 so the bomb spawns deep INSIDE the open mouth (`f14`), clears the lips cleanly (`f15`, zero pouch overlap), and launches steeply UP (~72° elevation mortar arc, `f16..f21`), exiting the top of the frame at full size.
8. **Distinct Classic 2009 Flash 3D shading**: Built a genuine 100% in-scene Cycles Classic variant (no 2D overpaint): 3-pass separable edge-preserving blur on the 2048px 3D Base Color texture (`Image_0_classic`) to simplify fine modern micro-grit + `Normal Map Strength = 0.0` + uniform Blinn-like roughness `0.34`, softer/flatter lighting (`Sun 2.15 @ 60°`, `Fill 2.45` shadowless, `World 1.25`, `Look = None`), punchy Flash-era saturation (`Sat=1.58, Val=1.32`), subtle dark plum-charcoal shell push like `grokus.v2.png`, and brighter golden eye pop (`1.35`).

---

## Pipeline & Re-runnable Scripts (`art3d/gobbard/scripts/`)

1. **`prep_input.py`**: Normalizes the clean Round 2 studio concept edit to `inputs/gobbard-L1-r2.png` (1024×1024 RGB PNG on pure `#FFFFFF`, no cast shadow, no fireball/spit, distinct ochre head & golden eyes, lower spiked shell, bright orange-yellow pouch, dark mouth interior).
2. **`trellis_batch.sh` + `run_trellis.py`** (GPU 0 / `blender-lock-0` ONLY): Runs ComfyUI native TRELLIS.2 (`127.0.0.1:8571`, `--res 1024 --faces 60000 --tex 2048`).
   - Round 2 seeds (from `inputs/gobbard-L1-r2.png`):
     - `gobbard-L1-r2-s77` (**Round 2 winner**): 72s, peak VRAM 12,878 MiB — distinct ochre head, crisp symmetric golden slit-pupil eyes on both sides, lower spiky shell with 360° lava cracks, bright veined orange-red pouch, dark mouth interior, symmetric separated clawed feet.
     - `gobbard-L1-r2-s42` (loser): 96s, peak VRAM 14,052 MiB — dark greenish-charcoal pouch, lost shell lava cracks.
     - `gobbard-L1-r2-s108` (loser): 78s, peak VRAM 13,245 MiB — weaker shell lava cracks and slightly asymmetric feet.
   - Round 1 seeds (`gobbard-L1-clean-s42/77/108`) remain logged in `raw/runs.log`.
3. **`render_raw_check.py` + `compose_raw_grid.py`**: 4-angle Cycles CUDA inspection sheet (`work/raw_check/raw_comparison.png`, 5.5s on GPU 0).
4. **`watertight_fix.py` + `check_watertight.py`**: Welds UV-seam duplicates, removes non-manifold pinches, caps boundary loops preserving loop UVs, ensures outward normals & positive volume, and applies sRGB colour calibration -> `work/gobbard-L1-r2-fixed.glb`.
5. **`rig_and_anims.py`**:
   - Normalizes body (`-Y` front, `Z=0` ground, `Y`-span = `1.0`), smoothly lowers back shell dome `~15.5%` preserving spikes, and lifts inner belly/mid-flank arch `+0.035` so only the 4 clawed feet rest on `Z=0`.
   - Builds Cycles shader (`zone_pouch`, `zone_mouth_inner`, `zone_throat_glow`, `zone_shell`, `zone_eye`), `eye_blink` shape key (107 verts), 4-leg IK armature (`g_rig`, dual-quaternion preserve volume, top-4 glTF weights), separate `g_blob` collection (`g_magma_blob` + `g_magma_drop_{1,2,3}`), and 3 seamless looping 20 fps actions (`g_idle` 48f, `g_walk` 24f, `g_attack` 36f) -> `models/gobbard-L1.blend` & `models/gobbard-L1.glb`.
6. **`check_all.py`**: Verifies watertightness on `.blend` & `.glb`, `g_blob` separation, per-frame `min_z`, planted foot slide, leg hyper-extension ratio (`< 0.96`), edge stretch, and frame `0` vs frame `N` loop seam -> `work/check_report.json`.
7. **`render_gobbard.py` + `pack_stills_and_turnaround.py` + `make_videos.py` + `inspect_r2_faults.py`**:
   - Exact Round 1 game camera (`30°` el, `-45°` az, ortho, `k_px_per_unit_1x = 47.6`, transparent RGBA film, no baked shadow, Cycles CUDA 36 spp, `Standard` / `Medium High Contrast` / `exposure 0.1`), Krallen 16-heading convention `heading_turn_deg(col) = (4 - col) * 22.5` (`col=4` = front-left).
   - Visible 1x body at `col=4` = **`50 x 43 px`** (strictly inside `50-58 x 36-44 px`).
   - Writes `work/render_layout.json` (shared single source of truth for review renders and sprite sheets).
8. **`render_sheets.py` + `pack_sheets.py` + `verify_sheets.py`**:
   - Renders all 16 headings for every frame of `idle` (48f), `walk` (24f), `attack` (36f with `g_blob`), `attack-noblob` (unique frames 14..25 where blob is visible; hidden-blob frames reuse identical `attack` cells), plus 8 seamless spin frames of standalone `g_magma_blob` at 32 spp Cycles CUDA, using ONE unified frame size `88 x 88` @ 1x (`anchorX=44, anchorY=68`, horizontally centered so all 16 headings fit the mortar arc symmetrically).
   - Packs `sheets/gobbard-L1-{idle,walk,attack,attack-noblob}@{1x,2x,4x}.png`, `sheets/gobbard-blob@{1x,4x}.png`, and `sheets/gobbard-L1-layout.json`.

---

## Verification Summary (`work/check_report.json`)

| Check | Result |
|---|---|
| Watertight `.blend` (`gobbard_L1`) | `verts=29,990`, `faces=59,992`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.16284` (**PASS**) |
| Watertight `.glb` (`gobbard_L1_mesh`) | `verts=29,990`, `faces=59,992`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.16284` (**PASS**) |
| Separate projectile collection | `g_blob` -> `['g_magma_blob', 'g_magma_drop_1', 'g_magma_drop_2', 'g_magma_drop_3']` (**PASS**) |
| `g_idle` (48f @ 20 fps) | `min_z = +0.00030` (f47), `loop_err = 0.000000`, `leg_ext <= 0.869`, slide `0.0010–0.0026` (**PASS**) |
| `g_walk` (24f @ 20 fps) | `min_z = +0.00030` (f12), `loop_err = 0.000000`, `leg_ext FL=0.809, FR=0.802, HL=0.916, HR=0.912`, slide `0.0009–0.0045` (**PASS**) |
| `g_attack` (36f @ 20 fps) | `min_z = +0.00030` (f9), `loop_err = 0.000000`, `leg_ext <= 0.922`, slide `0.0015–0.0032` (**PASS**) |
| Visible 1x body at `col=4` | `50 x 43 px` (target `50-58 x 36-44 px`) (**PASS**) |
| MP4 loops (6 files, `ffprobe`) | `h264 yuv420p crf 18 +faststart`, even dims (`84x74`, `104x104`, `336x296`, `416x416`), `6.00–7.20 s` (**PASS**) |
| 16-heading sheets (`verify_sheets.py`) | 14 PNGs + `gobbard-L1-layout.json` verified (`16 cols`, unified `88×88` @ 1x, `anchor=44,68`, `attack` vs `attack-noblob` `f0 diff=0`, `f16 diff=255`; `idle@4x = 39.43 MB`) (**PASS**) |

---

## Art-Director Verdict (Round 2 honest inspection at 1x & 4x)

**What works well:**
- Every Round 1 fault (1–8) is cleanly fixed from the root cause. The Round 2 `r2-s77` model reads immediately as `gobbard-t3-full.png` in 3D from all 8 turnaround angles and all 16 sheet headings: distinct proud ochre toad head with fierce glowing golden slit-pupil eye (~3×3 px gold dot at 1x), lower compact obsidian shell with sharp curved dark spikes and 360° lava cracks, dark charred crimson mouth with deep orange throat glow, bright luminous orange-yellow veined throat pouch with zero white blowout, thick constant-length bowed legs throughout the heavy toad waddle, and a dark-crusted volcanic magma bomb with trailing droplets launching straight out of the open mouth in a steep high mortar arc.
- Classic shading now reads unmistakably as 2009 Flash pre-rendered 3D (smooth simplified forms, flatter/softer lighting, punchier saturation, rich dark plum-charcoal shell like `grokus.v2.png`) right beside the gritty PBR Modern render.

**Minor residual quirks (honest notes):**
- **Procedural pouch veins at 4x**: The 3D Voronoi filament boost (`proc_vein`) gives crisp glowing veins around the whole pouch at 1x and 4x, though at close 4x inspection its polygonal cell pattern is slightly more geometric than the hand-painted organic lightning veins in `gobbard-t3-full.png`. At 1x and 2x game scale it reads cleanly as glowing magma veins.
- **Warm bounce glow on inner neck crease**: At peak swell (`idle f12`, `attack f12–f14`), the bright glowing pouch casts a warm yellow-orange bounce light onto the ochre neck crease right behind the pouch (physically accurate Cycles GI bounce — no longer white blowout).
- **Trailing droplets**: The 3 small molten droplets (`g_magma_drop_{1,2,3}`) are pure round glowing embers (1–2 px at 1x) rather than elongated liquid streaks, keeping the projectile silhouette super clean at 1x while still conveying wet spat magma in motion.

---

## Level 2–6 Growth Proposal (not built in Round 2)

- **L1 -> L2 -> L3**: Scale up gradually (~+5–6% per level, L1 `50×43` -> L6 `~64×54` px at 1x), inflate the glowing magma throat pouch fuller with hotter golden-orange veins, lengthen the dorsal curved obsidian ridge spikes, and thicken the dark armoured rim plates along the shoulders while keeping the ochre head & golden eyes standing proud in front of the shell.
- **L4 -> L5 -> L6**: Add multi-tiered jagged volcanic carapace plates and flared obsidian brow-guard horns behind the eyes (never burying the face!), magma fissures spreading onto heavy forearm/knee gauntlets, and an incandescent white-gold throat core pulse firing larger, multi-cracked mortar magma bombs so every tier reads unmistakably bigger and more lethal at 1x.
