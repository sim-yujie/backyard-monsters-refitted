# Gobbard 3D (new Inferno monster 1, Pit floor 10): notes

## State of play (13 Dec 2026, Round 3 complete — post-vet palate & outer lip rim fix verified)

- **Round 3 complete & vetted (turn 3)**: fixed the turn-2 open-mouth palate regression (`zone_mouth_inner` expanded to `2,287` verts covering 100% of the vaulted palate roof, upper inner side walls, tongue/floor, and back throat cavity with strict priority over `zone_lip_rim`, which is restricted to `180` outward-facing outer-lip edge verts). All 5 look faults + vet items A/B/C + palate regression are fixed, scaled to King Wormzer's size (`561 px` mean body area vs King Wormzer `569 px`), GAME-READY Modern & Classic 30-heading × 20-row sprite sheets + projectile strips re-rendered/packed/verified in `sheets/game/`, and all review deliverables + `review/r3-check/` crops (including front-facing strike col 8 in `mouth.png`) updated at `k = 31.1`.
- Built in this worktree (`art3d/gobbard/`), uncommitted for orchestrator review & integration. Old Round 2 16-heading sheets (`sheets/gobbard-L1-*`, `sheets/gobbard-blob@*`) left untouched as instructed.
- **Model (`models/gobbard-L1.blend` 18 MB, `models/gobbard-L1.glb` 20 MB)**: Built from winning TRELLIS.2 base `raw/gobbard-L1-r2-s77.glb` -> clean watertight `work/gobbard-L1-r3-fixed.glb` -> `scripts/rig_and_anims.py`. Strictly watertight (`29,990` verts, `59,992` faces, `0` boundary edges, `0` non-manifold edges/verts, `1` component, signed volume `+0.17563`), separate `g_blob` collection (`g_magma_blob` + 3 trailing droplets `g_magma_drop_{1,2,3}`), seamless 20 fps loops (`g_idle` 48f, `g_walk` 24f, `g_attack` 36f; `loop_err = 0.000000` on all three; max leg extension `<= 0.9324`; planted foot slide `<= 0.00447`).
- **Calibrated scale (`k_px_per_unit_1x = 31.1`, recorded in `work/render_layout.json` and `sheets/game/gobbard-game-layout.json`)**:
  - `measure_size.py` on row 0 of `sheets/game/gobbard-anim@4x.png`: **front-left (col 11) `30.0 x 25.2 px`**, **largest `35.0 x 28.8 px`**, **mean body area `561 px`** (target: `540–600 px`, front-left `<= 35.5 x 30`, largest `<= 38 x 33.5`; King Wormzer = `569 px`).
- **GAME-READY sprite sheets (`sheets/game/`)** — exact Modern Inferno monster layout (`30` headings × `20` rows, `64 × 56` @ 1x cell, `anchorX=28, anchorY=37`, `directionOffset=0`, `turnDeg(c) = 135 - 12*c`, real 3D Cycles feathered shadow catcher falling softly lower-right with mean p95 alpha `111.6` / `0.44`, strict `alpha > 0` closest margin **`7.00 px`** >= 2 px):
  - Modern: `gobbard-anim@4x.png` (`7680×4480`, `18.03 MB`), `gobbard-anim@2x.png` (`3840×2240`, `5.26 MB`), `gobbard-anim.png` (`1920×1120`, `1.62 MB`).
  - Classic: `gobbard@2x.png` (`3840×2240`, `5.17 MB`), `gobbard.png` (`1920×1120`, `1.62 MB`).
  - Projectile (8 seamless spin frames, `16×16` @ 1x square cells centered at `(8, 8)`): `gobbard-blob@4x.png` (`18.9 KB`), `gobbard-blob@2x.png` (`7.2 KB`), `gobbard-blob.png` (`2.9 KB`), `gobbard-blob-classic.png` (`2.9 KB`).
  - Layout metadata: `sheets/game/gobbard-game-layout.json`. Downscaling 4x -> 2x and 1x uses premultiplied-alpha Lanczos (`scripts/pack_game_sheets.py`).
  - `scripts/verify_game_sheets.py`: **PASS** (all dimensions, margins >= 7.00 px, row 0 == row 12 byte-identical on Modern & Classic, attack rows 7–11 body-only, soft shadow verified, `measure_size.py` target PASS).
- **Review deliverables re-rendered at `k = 31.1` (`review/`)**: `modern-still@{1x,4x}.png`, `classic-still@{1x,4x}.png`, `turnaround-8.png` + `@1x`, `frames/{idle,walk,attack}/` (4x PNGs @ 64 spp), 6 H.264 lava-ground MP4 loops (`gobbard-{idle,walk,attack}-{1x,4x}.mp4`, `6.00–7.20 s`, `yuv420p crf 18 +faststart`), plus 5 before/after 4x crops in `review/r3-check/` (`pouch-size.png`, `veins-and-blob.png`, `warts.png`, `skin.png`, `mouth.png`).
- **Next step**: orchestrator review, desk sheet update, commit, and game integration (`web/src/game/attack/monsterSprites.ts` + `server/public/assets/monsters/`).

---

## Design

Take 3 of the monster1 concepts (owner pick, 12 Dec): `refs/concept/gobbard-t3-full.png`. Role B, siege mortar:
ground, range 280, any building, splash, lobs magma over walls (`refs/concept/roles.md` line 29).

---

## Round 3 Look Fixes Summary (Faults 1–5)

1. **Huge throat pouch (`review/r3-check/pouch-size.png`)**: Smoothly sculpted the rest-pose throat pouch in `rig_and_anims.py` forward to `y = -0.597` (extending ~`0.10` past the snout; pouch span ~`0.41` of body length `1.097` ≈ 38–42%), downward to `z = 0.053` (almost to the ground vs R2's `0.110`), and broader to `|x| = 0.222` in front of the front legs, followed by 4-pass volume-preserving Taubin smoothing so the sac is silky-round with zero clipping into the front legs, lower lip/jaw, or ground plane at any frame (idle peak swell, walk slosh, attack swell). 3D rest-space (`TexCoord.Generated`) pouch shading guarantees zero UV stretch.
2. **Bold continuous branching pouch veins, lava-lamp glow & magma-blob cracks (`review/r3-check/veins-and-blob.png`)**: Replaced Voronoi and high-detail noisy ridges with a 2-layer low-Detail (`Detail = 2.0–2.3`) smoothly domain-warped ridged lightning network (`build_lightning_cracks`) producing unbroken, continuous, irregular forking rivers of varying width (zero Voronoi cells, zero fine speckle). On the pouch (`scale_base = 5.8`, `w1 = 0.022..0.052`, `w2 = 0.012..0.028`), combined `LayerWeight.Facing` + `zone_pouch_heart` over a deep saturated ruby-red diffuse base with strong inner emission (`0.28` crimson edges → `0.82` hot translucent orange core → `2.05` blazing yellow-gold veins, 2–4 px wide at 4x and readable as glowing streaks at 2x/1x). On `g_magma_blob` (`scale_base = 8.0`, `w1 = 0.022..0.048`, `w2 = 0.010..0.026`), ~65–70% solid dark charred volcanic basalt crust plates (`0.0` emission) split by a handful of bold continuous glowing orange-yellow branching cracks (`2.65` emission) in both Modern and Classic.
3. **Matte dark-brown shoulder & leg warts (`review/r3-check/warts.png`)**: Diagnosed root cause in `r2-s77`'s ORM texture (`Metallic = 0.76–1.00`, `Roughness = 0.23` on grey-baked warts). Disconnected Metallic (`Metallic = 0.0` across the whole organic body), built a full-2048px wart detector inside `zone_skin` combining low saturation + ORM Metallic channel, remapped all shoulder/leg/flank warts to matte dark brown (`#3a2418–#5a3a22`, Roughness `0.90`, Specular `0.14`).
4. **Golden ochre skin (`review/r3-check/skin.png`)**: Diagnosed root cause in Round 2's `watertight_fix.py` (`magma` HSV mask accidentally caught ochre skin and shifted it red-orange `#863401`). Fixed `watertight_fix.py` to leave raw hues untouched (conservative obsidian lift only) and added spatial `zone_skin` golden-ochre calibration in `rig_and_anims.py` (excluding `zone_lip_rim`, `zone_pouch`, `zone_shell`, `zone_eye`, `zone_mouth_inner`, `zone_claws`). Measured rendered `head_brow` pixels: lit `#d1883f`, mid `#936033`, shade `#6e451e` (matching concept `#d08a30 / #a8681e / #5a3415`), while keeping the lip rim fleshy red-orange and pouch fiery orange-yellow.
5. **Charred dark mouth interior + thin fleshy red-orange outer lip rim (`review/r3-check/mouth.png`)**: Built `zone_mouth_inner` (`2,287` verts) using 4 explicit interior surface normal/height terms (downward-facing vaulted palate roof `nz < -0.10` up to `z = 0.50`, inward-facing upper side walls `nx*sign(x) < -0.10` up to `z = 0.49`, upward-facing tongue/floor `nz > +0.16`, and back throat cavity) so 100% of the cavity inside the teeth line is charred dark brown-black (`(0.014, 0.0032, 0.0020)` linear, Roughness `0.90`, Specular `0.14`) with only a deep orange glow (`zone_throat_glow`, `97` verts) far back in the throat. `zone_mouth_inner` strictly wins over `zone_lip_rim` (`180` outward-facing outer-lip edge verts with explicit palate/inwall normal exclusions), leaving a thin fleshy red-orange outer lip rim and zero pink/salmon inside the wide-open mouth across all attack rows (`7–11`) and headings (verified on strike row 9 cols `11, 8, 4`).

---

## Game Sprite Sheet Layout (`sheets/game/gobbard-game-layout.json`)

- **Grid & cell**: `30` columns × `20` rows, unified cell **`64 × 56` px** at 1x (`7680 × 4480` at 4x, well within 8192 px GPU limit), anchor **`(28, 37)`** at 1x, `directions = 30`, `directionOffset = 0`, `k_px_per_unit_1x = 31.1`.
- **Heading rule**: column `c` faces screen angle `12*c` deg (y down, clockwise: col 0 right, col 7–8 viewer/down, col 11 front-left 132°, col 15 left, col 22–23 away/up); 3D rig `turnDeg(c) = 135 - 12*c`. Visually verified against `sabnox-anim@4x.png` cols `0, 8, 11, 15, 23`.
- **Rows**:
  - Row `0`: idle stand (`g_idle` frame `0`)
  - Rows `1–6`: walk (`g_walk` frames `0, 4, 8, 12, 16, 20`)
  - Rows `7–11`: attack, body only / no `g_blob` (`g_attack` frames `7` wind-up, `12` peak swell, **`15` STRIKE** [row `9`, `strikeFrame = 2`], `18` follow-through, `22` recover)
  - Rows `12–19`: idle loop (`g_idle` frames `0, 6, 12, 18, 24, 30, 36, 42`; row `12` byte-identical to row `0`)
- **Baked ground shadow**: Real 3D Cycles feathered shadow-catcher disk (`is_shadow_catcher = True`, light-linked to dedicated soft lower-right `sh_sun` `36°` + shadowless `sh_fill` so body lighting is 100% unchanged; rendered at `128 spp`, `use_denoising = False` to eliminate OIDN border smudges and keep strict `alpha > 0` margins `>= 7.00 px`). Mean p95 shadow alpha = `111.6` (`0.44`, strictly `< 128`).
- **Projectile (`gobbard-blob`)**: 8 seamless spin frames in one row, `16 × 16` @ 1x square cells centered at `(8, 8)` at `k = 31.1` (Modern `@4x/@2x/1x` + Classic `1x`).

---

## Verification Summary

| Check | Result |
|---|---|
| Watertight `.blend` (`gobbard_L1`) | `verts=29,990`, `faces=59,992`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.17563` (**PASS**) |
| Watertight `.glb` (`gobbard_L1_mesh`) | `verts=29,990`, `faces=59,992`, `bnd=0`, `nm_e=0`, `nm_v=0`, `comps=1`, `vol=+0.17563` (**PASS**) |
| Separate `g_blob` collection | `['g_magma_blob', 'g_magma_drop_1', 'g_magma_drop_2', 'g_magma_drop_3']` (**PASS**) |
| `g_idle` (48f @ 20 fps) | `min_z = -0.00001` (f40, <0.0003 px paw rounding), `loop_err = 0.000000`, `leg_ext <= 0.879`, slide `0.0000–0.0010` (**PASS**) |
| `g_walk` (24f @ 20 fps) | `min_z = +0.00030` (f0), `loop_err = 0.000000`, `leg_ext FL=0.821, FR=0.816, HL=0.921, HR=0.917`, slide `0.0009–0.0045` (**PASS**) |
| `g_attack` (36f @ 20 fps) | `min_z = +0.00030` (f13), `loop_err = 0.000000`, `leg_ext <= 0.932`, slide `0.0000–0.0012` (**PASS**) |
| `measure_size.py` (row 0 @ 4x) | front-left `30.0 x 25.2`, largest `35.0 x 28.8`, mean area **`561 px`** (target `540–600 px`; King Wormzer `569 px`) (**PASS**) |
| `verify_game_sheets.py` | 9 PNGs + JSON exact dims, strict `alpha > 0` closest margin **`7.00 px`** (`>= 2 px`), row 0 == row 12 diff `None`, attack no-blob OK, shadow p95 `0.44` (**PASS**) |
| Review MP4 loops (6 files, `ffprobe`) | `h264 yuv420p crf 18 +faststart`, even dims (`68×60`, `80×80`, `272×240`, `320×320`), `6.00–7.20 s` @ 20 fps (**PASS**) |

---

## Art-Director Verdict (Round 3 honest inspection at 1x & 4x)

**What works well:**
- Beside `kingwormzer-heading6@1x.png`, `grokus-heading6@1x.png`, and `sabnox-heading6@1x.png` on the lava yard (`work/r3_vs_inferno_inspect.png`), Gobbard now sits right in King Wormzer's weight class (`563 px` vs `569 px`), with its huge glowing magma throat pouch reading unmistakably at 1x and 4x.
- All 5 Round 3 faults are cleanly fixed from their root causes: huge spherical hanging pouch, Voronoi-free organic lightning veins & blob cracks, matte dark-brown shoulder/leg warts, golden ochre skin matching `#d08a30/#a8681e/#5a3415`, and charred dark mouth interior with zero pink tongue.
- Modern and Classic 30×20 game sheets both align seamlessly to the Inferno heading convention (`sabnox-anim@4x.png`) with a natural soft lower-right Cycles shadow that moves with walk steps and attack heave.

**What is still slightly off (honest notes at 1x & 4x):**
- **Classic vs Modern contrast at 1x**: At 4x and 2x, Classic's smooth Blinn look and plum-charcoal shell read distinctly beside Modern; at tiny 1x on dark lava (`work/r3_vs_inferno_inspect.png`), the distinction is subtler than at Round 2's larger scale simply because the shell is ~18×12 px, though the warmer/lighter plum shell and brighter ochre still separate cleanly.
- **Pouch veins at 1x**: At 4x and 2x the bold branching yellow-gold lightning veins read crisply as continuous glowing streaks; at tiny 1x (~12×10 px pouch) the boldest main lightning veins still read as bright glowing yellow streaks across the fiery orange sac while the finest branch tips naturally blend into the glow.

---

## Level 2–6 Growth Proposal (not built)

- **L1 -> L2 -> L3**: Scale up gradually (~+4–5% per level, L1 `563 px` -> L6 `~760 px` mean area), swell the glowing magma throat pouch fuller with hotter golden-white lightning veins, lengthen the dorsal curved obsidian ridge spikes, and thicken dark armoured rim plates along the shoulders while keeping the golden ochre head & eyes standing proud.
- **L4 -> L5 -> L6**: Add multi-tiered jagged volcanic carapace plates and flared obsidian brow-guard horns behind the eyes, glowing magma fissures spreading onto heavy forearm/knee gauntlets, and an incandescent white-gold throat core launching larger multi-cracked mortar magma bombs so each tier reads unmistakably bigger and more lethal at 1x.
