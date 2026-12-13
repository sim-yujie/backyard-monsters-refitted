# Gobbard 3D (new Inferno monster 1, Pit floor 10): notes

## State of play (13 Dec 2026, ~09:15 SGT)

- **Round 1 complete (Level 1 model, rig, idle/walk/attack, Modern + Classic game-camera renders).**
- Built in this worktree (`art3d/gobbard/`), uncommitted for orchestrator review & desk-sheet assembly (`desk-tools/compose_desk.py`).
- Winning TRELLIS.2 mesh: `raw/gobbard-L1-clean-s42.glb` (seed 42, 1024 voxel res, 60k target faces, 2048 PBR bake); losers `s77` and `s108` logged in `raw/runs.log`.
- Final assets: `models/gobbard-L1.blend` (18 MB, packed textures) and `models/gobbard-L1.glb` (17 MB) — strictly watertight (`29,995` verts, `59,994` faces, `0` boundary edges, `0` non-manifold edges/verts, `1` component, signed volume `+0.17122`), separate `g_blob` collection (`g_magma_blob`), and three seamless looping actions at 20 fps (`g_idle` 48f, `g_walk` 24f, `g_attack` 36f; max loop-seam error `0.000000` on all three; `min_z = +0.00030` across every frame).
- Deliverables in `review/`: `modern-still@{1x,4x}.png`, `classic-still@{1x,4x}.png`, `turnaround-8.png`, `turnaround-8@1x.png`, `frames/{idle,walk,attack}/` (4x PNGs at front-left column `col=4`), and 6 H.264 lava-ground MP4 loops (`gobbard-{idle,walk,attack}-{1x,4x}.mp4`, 6.0–7.2 s, even dimensions, `yuv420p crf 18 +faststart`).
- Next step: orchestrator desk sheets (`desk-tools/compose_desk.py r1`) + owner review + any Round 2 polish before building levels 2–6 and full 16-heading game sprite sheets.

---

## Design

Take 3 of the monster1 concepts (owner pick, 12 Dec): `refs/concept/gobbard-t3-full.png`. Role B, siege mortar:
ground, range 280, any building, splash, lobs magma over walls (`refs/concept/roles.md` line 29).

---

## Pipeline & Re-runnable Scripts (`art3d/gobbard/scripts/`)

1. **`prep_input.py`**: Normalizes the clean concept edit (`inputs/gobbard-L1-clean.png`, 1024x1024 RGB PNG on pure `#FFFFFF`, no cast shadow, flying blob & spit stream removed, mouth slightly open with clean upper/lower jaw separation, all four clawed feet separate and grounded).
2. **`trellis_batch.sh` + `run_trellis.py`** (GPU 0 / `blender-lock-0` ONLY): Runs ComfyUI native TRELLIS.2 (`127.0.0.1:8571`, `--res 1024 --faces 60000 --tex 2048`).
   - `gobbard-L1-clean-s42` (**winner**): 84s, peak VRAM 13,254 MiB — cleanest veined magma pouch, lava cracks wrapping all around the obsidian shell, crisp separated claws and open mouth cavity.
   - `gobbard-L1-clean-s77` (loser): 66s, peak VRAM 13,825 MiB — muted brown-red pouch, lost most shell lava cracks.
   - `gobbard-L1-clean-s108` (loser): 63s, peak VRAM 13,168 MiB — dark bruised-purple pouch, lost shell cracks.
3. **`render_raw_check.py` + `compose_raw_grid.py`**: 4-angle Cycles CUDA inspection sheet (`work/raw_check/raw_comparison.png`, 5s on GPU 0).
4. **`watertight_fix.py` + `check_watertight.py`**: Welds glTF UV seams, removes non-manifold pinches, caps boundary loops preserving loop UVs, ensures outward normals & positive signed volume, and applies sRGB colour calibration toward take-3 (vibrant magma orange-yellow, warm ochre-mustard skin, readable dark obsidian plates) -> `work/gobbard-L1-fixed.glb`.
5. **`rig_and_anims.py`**:
   - Normalizes body: head/pouch facing `-Y`, shell `+Y`, grounded at `Z=0`, centered `X`, `Y`-span = `1.0` (bbox `[-0.4063, -0.5000, 0.0000]` to `[+0.4063, +0.5000, +0.5667]`).
   - **Emission & pouch glow**: Spatial vertex attributes (`zone_pouch`, `zone_shell`, `zone_eye`) combined with 2048x2048 Base Color RGB masks inside the Cycles node tree:
     - Pouch: translucent crimson-orange sac glow (`0.36`) ramping up to fiery golden-orange along the veins (`1.38`), driven by keyframed `ShaderNodeValue` (`pouch_emit_mult`) + glossy coat sheen (`0.55`).
     - Shell lava cracks: high-res redness mask (`R - 2.05*G`) strictly inside `zone_shell` (`1.25 * crack_emit_mult`) so obsidian plates stay dark while fissures glow crisp orange-red.
     - Golden eyes: tight socket mask (`zone_eye`) + yellow-iris mask (`0.70`), leaving the dark slit pupil dark.
   - **Armature (`g_rig`)**: `torso` -> `chest`, `hips`; `chest` -> `head` (upper skull/brow/upper jaw), `lower_jaw` (fleshy lower lip rim), `pouch` (throat magma sac); 4 short bowed toad leg chains (`FL`, `FR`, `HL`, `HR`: `up -> lo -> foot`, 2-bone IK targeting `*_ik` with rest-aligned `COPY_ROTATION`). Dual-quaternion skinning (`use_deform_preserve_volume = True`), top-4 vertex weights normalized for zero glTF truncation. Subtle `eye_blink` shape key (97 eyelid verts) for natural idle blinking.
   - **Separate projectile (`g_blob` collection)**: `g_magma_blob` (displaced subdiv-4 icosphere, `r=0.102`, procedural `Voronoi DISTANCE_TO_EDGE` at scale 26 + noise warp -> charred volcanic crust islands with fiery orange-yellow lava fissures).
   - **Actions (all 20 fps, periodic keyframes `0..N` for exact loop closure)**:
     - `g_idle` (**48 frames / 2.40 s**): double-beat toad throat-pouch breathing swell synced with `pouch_emit_mult` (`0.78 -> 1.34`), body bob & lateral weight shift, expressive head scan/tilt, natural blink (f31–37), organic shell-crack flicker.
     - `g_walk` (**24 frames / 1.20 s**): low heavy 4-beat toad waddle (`60%` constant-velocity grounded stance at `Z=0`, `40%` outward-bowed heavy swing lift), `±8.5°` lateral body rock, vertical footstep thump, and phase-lagged pouch slosh/jiggle. In-place (no root travel).
     - `g_attack` (**36 frames / 1.80 s**): frames 0–12 anticipation crouch + huge pouch inflation (`+26% X / +30% Y / +18% Z`) & glow surge (`pouch_emit_mult 0.95 -> 2.05`); frames 13–17 upward/forward heave, upper jaw snaps `+26°` open & lower lip dips `-11.5°`, pouch compresses as `g_magma_blob` launches out of the mouth; frames 14–27 high ballistic mortar arc up-and-left; frames 18–35 recoil jiggle & smooth return to exact frame-0 stand pose.
6. **`check_all.py`**: Verifies watertightness on `.blend` & `.glb`, `g_blob` separation, per-frame `min_z`, planted foot slide, and frame `0` vs frame `N` loop seam (`work/check_report.json`).
7. **`render_gobbard.py` + `pack_stills_and_turnaround.py` + `make_videos.py`** (`gpu_run.sh`, lock 0 first / lock 1 fallback):
   - Exact game camera from Krallen `render_r2_sheets.py`: orthographic, `30°` elevation, `-45°` azimuth, transparent RGBA film, invisible warm bounce plane (no baked shadow), 36 spp Cycles CUDA + denoiser, `Standard` / `Medium High Contrast` / `exposure 0.1`.
   - **Heading convention**: Krallen 16-heading `heading_turn_deg(col) = (4 - col) * 22.5`. Front-left view matching the Inferno refs (`heading6`) and take-3 concept = **`col = 4`** (`0°` turn, facing down-left). `turnaround-8.png` shows the 8 even columns `col = 0, 2, 4, 6, 8, 10, 12, 14` in a 2x4 grid.
   - **Scale calibration**: `k_px_per_unit_1x = 47.6` -> visible 1x body (no shadow) at `col = 4` is **`51 x 44 px`** (strictly inside the contract target `50-58 px wide x 36-44 px tall`; sits right in Grokus / King Wormzer heavy-monster scale class). Standard frame canvas `68 x 58` @ 1x (`272 x 232` @ 4x); attack frame canvas `82 x 74` @ 1x (`328 x 296` @ 4x) to fit the full mortar arc cleanly at identical pixel scale.
   - **Classic shading (`classic-still@{1x,4x}.png`)**: 100% in-scene 3D Cycles shading variant (no 2D overpaint/post filters): normal map strength reduced `1.0 -> 0.05` (removes fine modern micro-bump for smoother 2009 Flash pre-rendered 3D forms), `ShaderNodeHueSaturation` (`Sat = 1.48, Val = 1.16`) for punchier Flash-era colours, uniform Blinn-like specular (`Roughness = 0.36, Specular IOR Level = 0.82`), and softer/flatter key-to-fill lighting (`Sun 3.1 @ 36°`, `Fill 2.05`, `World 0.95`, `High Contrast`, `exposure 0.06`).

---

## Verification Summary (`work/check_report.json`)

| Check | Result |
|---|---|
| Watertight `.blend` (`gobbard_L1`) | `verts=29,995`, `faces=59,994`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.17122` (**PASS**) |
| Watertight `.glb` (`gobbard_L1_mesh`) | `verts=29,995`, `faces=59,994`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.17122` (**PASS**) |
| Separate projectile collection | `g_blob` -> `['g_magma_blob']` (**PASS**) |
| `g_idle` (48f @ 20 fps) | `min_z = +0.00030` (f38), `loop_max_err = 0.000000`, max foot XY drift `0.00076..0.00545` (**PASS**) |
| `g_walk` (24f @ 20 fps) | `min_z = +0.00030` (f17), `loop_max_err = 0.000000`, stance vel dev `0.00118..0.00221` (**PASS**) |
| `g_attack` (36f @ 20 fps) | `min_z = +0.00030` (f11), `loop_max_err = 0.000000`, max foot XY drift `0.00106..0.00797` (**PASS**) |
| Visible 1x body at `col=4` | `51 x 44 px` (target `50-58 x 36-44 px`) (**PASS**) |
| MP4 loops (6 files, `ffprobe`) | `h264 yuv420p crf 18 +faststart`, even dims (`84x74`, `98x90`, `336x296`, `392x360`), `6.00–7.20 s` (**PASS**) |

---

## Art-Director Verdict (honest inspection at 1x & 4x)

**What works well:**
- Silhouette, colours, and material separation match `gobbard-t3-full.png` closely from all 8 turnaround angles: squat wide stance, huge glowing crimson-orange-yellow veined pouch, dark obsidian plated carapace with glowing lava fissures and ridge spikes, warty ochre legs with dark curved claws.
- At true 1x game size beside Grokus, Sabnox, and King Wormzer on the Inferno lava yard, Gobbard immediately reads as a heavy-class Inferno mortar monster — the glowing throat pouch and cracked shell separate cleanly from the dark lava ground.
- Idle breathing, pouch swell + glow pulse, heavy toad waddle, and mortar-lob heave/mouth-open/arc read clearly in both 4x and 1x frames.

**What is still subtly off (candidates for Round 2 polish):**
- **Underside rim of pouch at 4x**: A thin bright yellow-white highlight still hugs the very bottom-back rim of the pouch (`z ~ 0.10–0.13`) during peak idle/attack swell where the glossy `Coat` + bright vein edge catch bounce light; tightening `Coat` roughness or pulling the lower rim falloff slightly higher will make it cleaner.
- **Golden eye readability at 1x**: Under the heavy overhanging brow at 30° camera elevation, the golden slit-pupil eye reads well at 4x (`modern-still@4x.png`) but shrinks to ~2 pixels at 1x and is partially shadowed by the brow ridge. Enlarging/brightening the eye iris slightly (or angling the brow up 2–3°) would make the eye pop even more at 1x.
- **Magma blob silhouette at 1x**: The procedural volcanic orb reads clearly as a glowing cracked magma bomb in flight, though adding 2–3 tiny trailing molten droplets inside `g_blob` (pure 3D meshes, matching the splatter trail in `gobbard-t3-full.png`) would sell the "wet spat magma" motion even harder during frames 14–19.
- **Classic shading contrast**: `classic-still` now sits nicely in the 2009 Flash 3D zone (smoother normals, higher saturation, punchier midtones), though at 1x the difference from Modern is modest because the glowing pouch dominates both; if the owner wants Classic to diverge further, we can also slightly simplify/thicken the shell lava crack widths or give the shell plates a subtle Flash-era plum/charcoal hue shift like `grokus.v2.png`.

---

## Level 2–6 Growth Proposal (not built in Round 1)

- **L1 -> L2 -> L3**: Body scales gradually (~+6% per level, L1 `51x44` -> L6 `~64x55` px at 1x), throat pouch swells noticeably fuller and shifts hotter (deep crimson-orange at L1 -> bright fiery orange-gold by L3), and dorsal shell ridge spikes lengthen while thicker obsidian rim plates flare over the shoulders.
- **L4 -> L5 -> L6**: Multi-tiered volcanic armour plates with jagged crown horns behind the brow, glowing magma fissures spreading onto the heavy forearm/knee gauntlets and brow ridges, and an incandescent white-gold core pulse inside the oversized throat pouch (with larger, multi-cracked mortar magma orbs) so each tier reads unmistakably heavier and deadlier at 1x.
