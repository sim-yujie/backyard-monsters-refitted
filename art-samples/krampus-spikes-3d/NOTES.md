# Krampus Ice Spikes — Round 1 Look Test Notes

## Overview & Length
- **Total length**: **2.00 s** (60 frames @ 30 fps, frames `1..60`, `dt = 33.33 ms/frame`) — matches the ~2 s pacing of the TikTok tutorial so every step reads cleanly and unmistakably.
- **Two variants rendered** with identical procedural crystal shader, seed (`42`), lighting, and camera:
  - **Variant A ("ground line")**: Dense ridge of glowing blue-white crystal spikes grows along the ground (`z = 0`) from the caster to the point directly beneath the hovering flyer, cracks the ground and kicks up debris chunks, then erupts a colossal sculptural crown of towering ice spires UP from the ground that closes around the hovering flyer before melting from the top, shattering into shards, and leaving lingering frost mist, snow, and sparkles.
  - **Variant B ("slant")**: Dense ridge starts on the ground in front of the caster and climbs diagonally through the air on a slant straight up to the hovering flyer (with underside crystal teeth so it reads as a solid airborne ice wave), cracks the floor directly beneath the flyer with kicked-up debris, then erupts a huge 3D radial crystal crown around the flyer in mid-air before melting, shattering, and dispersing into frost.

---

## Camera & Render Settings
- **Camera**: Orthographic, elevation `EL = 23.0°`, bearing `45.0°` (matching `art-samples/tower-3d/look3d.py`), `ortho_scale = 13.0`, framed generously so towering Step-6 spires and airborne frost never clip the top edge.
- **Stand-ins (film pass only)**: Plain dark-green matte grass ground plane (`40×40`), warm orange caster capsule (`r = 0.36`, `h = 1.25`) on lower-left, purple flying target capsule (`r = 0.38`, `h = 1.15`, hovering centered at `z = 2.25`, bottom `1.675` ≈ `1.35×` caster height above ground with a soft ground shadow disc matching the flying Fomor's altitude in `refs/m3-a-strip.png`).
- **Renderer**: Blender 5.2.4 LTS, **Cycles GPU (CUDA)**, single GPU (`CUDA_VISIBLE_DEVICES=0`, RTX 5070 Ti), `960×540`, `24` samples with adaptive sampling (`threshold = 0.03`) + OpenImageDenoise, `max_bounces = 10`, `transparent_max_bounces = 32`.
- **View Transform**: `Standard`, `exposure = -0.15` (keeps electric glacier cyan-blue deeply saturated on crystal facets while high-emission edges/tips flare crisp icy white; `AgX` was tested in Round 1 and rejected because it desaturated the glowing blue crystals to milky white).
- **Compositor Glow**: Chained `CompositorNodeGlare`:
  1. `Bloom` (`High`, threshold `1.05`, strength `0.58`, size `0.58`, tint `(0.18, 0.72, 1.0)`)
  2. `Fog Glow` (`High`, threshold `1.85`, strength `0.45`, size `0.74`, tint `(0.08, 0.58, 1.0)`)
- **Random Seed**: `42` (fixed in `scripts/render_spikes.py`).
- **Procedural Geometry Counts**:
  - Ridge: `32` spine + `24` inner filler + `48` fan-out side spikes (`24` per side) = `104` ridge spikes in A (`+18` underside slant teeth = `122` in B).
  - Step 5: `15`-branch forked radial crack network + 2 concentric jagged rings + `40` ballistic debris chunks.
  - Step 6: `30` colossal cluster spikes (`16` sculptural crown spires + `14` bristling skirt/burst spikes).
  - Step 7: `185` tumbling faceted shatter shards + per-spike shader top-down melt dissolve (`Generated Z + 3D noise`).
  - Step 8: `34` feathered cyan frost mist puffs + `120` drifting snowflakes + `145` twinkling 4-point star sparkles.
  - Step 1: `1` spinning star core + `1` translucent cyan aura + `64` inward-converging/bursting sparks.

---

## Timeline & Game Timing Mapping (180 ms Hit / 0.7 s Attack Cycle)

| Step | Frames (30 fps) | Time Window (ms) | Still in `steps.png` | TikTok Ref |
| :--- | :--- | :--- | :--- | :--- |
| 1. Charge up | f1 – f12 (burst f11) | `0 – 367 ms` (burst `333 ms`) | `f8` (`233 ms`) | `1.4` (burst `1.6`) |
| 2. Spikes pop out | f11 – f18 | `333 – 567 ms` | `f15` (`467 ms`) | `1.8` |
| 3. Grow (small → big) | f16 – f20 | `500 – 633 ms` | `f20` (`633 ms`) | `2.2` |
| 4. Fan out (side wings) | f21 – f24 | `667 – 767 ms` | `f24` (`767 ms`) | `2.4` |
| 5. Crack floor + chunks | f25 – f28 (linger to f54) | `800 – 900 ms` | `f28` (`900 ms`) | `2.7` |
| 6. Big finish cluster | f29 – f38 (peak f32–f37) | `933 – 1233 ms` | `f34` (`1100 ms`) | `3.1` |
| 7. Shatter (melt + shards) | f36 – f50 | `1167 – 1633 ms` | `f41` (`1333 ms`), `f45` (`1467 ms`) | `3.4`, `3.5` |
| 8. Frost (snow, mist, sparkles) | f43 – f60 | `1400 – 1967 ms` | `f52` (`1700 ms`) | `3.7` |

### Mapping to the Game's 180 ms Hit & 0.7 s Refire Cadence
- **Where the ~180 ms hit falls in this 2.0 s look test**: The damage hit moment corresponds to **frames `28–31` (`900–1000 ms`)** — right as the ridge impacts the enemy's zone, cracks the floor (Step 5), and erupts the Big Finish cluster (Step 6) around the flyer.
- **If forced to fit inside a single 0.7 s (`700 ms`) non-overlapping window**:
  - Steps 1–6 have to compress ~5× into `0–220 ms`: Charge (`0–55 ms`, 2 frames), Ridge surge + grow + fan simultaneously (`55–165 ms`, 3–4 frames), Floor crack + Big Finish impact right at **`175–190 ms`**, peak hold (`190–300 ms`), Melt + Shatter (`300–480 ms`), Frost fade (`480–700 ms`).
  - **How it reads at 0.7 s**: Very snappy and game-responsive! Steps 1 (charge flash), 3+4 (wide growing ridge), 5+6 (floor crack + huge cluster), 7 (shatter), and 8 (quick frost puff) still read clearly, though Steps 2→3→4 merge into one fast sweeping wave rather than three separate visual beats (which is actually what you want in live combat!).
- **Better option — Overlapping casts (`~1.1–1.2 s` total VFX lifetime on a `0.7 s` refire)**:
  - Keep the **impact timing fast (`180 ms` hit)**: Charge `0–55 ms` → Ridge+Grow+Fan wave `55–175 ms` → Floor Crack + Big Finish eruption at **`180 ms`**, hold peak `180–340 ms` → Top-down melt + Shatter `340–650 ms` → Lingering Frost mist, snow & sparkles `550–1150 ms`.
  - When Krampus casts again at `700 ms`, the previous attack's solid spikes have already shattered (`650 ms`), so only lightweight translucent snow/mist/sparkles overlap the new charge-up and ridge! That avoids visual clutter while preserving the full "juicy" linger of Steps 7 and 8.

---

## Step-by-Step Verdicts (After 3 Look-Dev Rounds)

### Variant A ("ground line" → rising enclosing cluster)
1. **Charge up** — **yes**: Crisp cyan-white star core, electric-blue hand aura, and fine swirling inward sparks clearly match TikTok `1.4` and burst cleanly at `f11`.
2. **Spikes** — **yes**: Sharp faceted ice spikes pop out sequentially along the cast line from the caster rather than reading as a single icicle (`f15` vs `1.8`).
3. **Grow** — **yes**: Continuous dense crystal ridge escalates dramatically from tiny near the caster to tall near the target (`f20` vs `2.2`).
4. **Fan out** — **yes**: Flanking side spikes erupt cleanly along both sides tilted outward (`42–56°`), widening the ridge into a bristling crystal crest (`f24` vs `2.4`).
5. **Crack the floor** — **yes**: Razor-sharp branching electric-blue ground cracks spread around the target's footprint with frosted debris chunks kicking up into the air (`f28` vs `2.7`).
6. **Big finish** — **yes**: Colossal alternating jagged ice spires shoot up from the cracked floor and close around the hovering purple flyer, keeping the flyer readable inside the crystal crown (`f34` vs `3.1`).
7. **Shatter** — **yes**: Spikes visibly melt downward from their tips with glowing white-cyan dissolve rims (`f41` vs `3.4`) and burst into a dense sparkling spray of tumbling blue shards (`f45` vs `3.5`).
8. **Frost** — **yes**: Soft translucent cyan frost mist, delicate drifting snowflakes, and crisp twinkling 4-point sparkles hang along the cast corridor and around the target (`f52` vs `3.7`).

### Variant B ("slant" → airborne enclosing cluster)
1. **Charge up** — **yes**: Identical crisp cyan star core, hand aura, and fine swirling sparks (`f8` vs `1.4`).
2. **Spikes** — **yes**: Sharp faceted spikes pop sequentially upward along the slanted cast trajectory (`f15` vs `1.8`).
3. **Grow** — **yes**: Dense slanted airborne crystal wave grows steadily from tiny at caster's feet to large right beneath the hovering flyer (`f20` vs `2.2`).
4. **Fan out** — **yes**: Outward-tilted side crystal wings visibly flare on both flanks of the slanted airborne ridge (`f24` vs `2.4`).
5. **Crack the floor** — **yes**: Crisp glowing radial cracks split the floor directly under the hovering flyer with chunks kicking up from the ground and mid-air impact (`f28` vs `2.7`).
6. **Big finish** — **yes**: Massive 3D airborne crystal burst/crown erupts around the hovering flyer with an open front sightline so the purple capsule reads clearly inside (`f34` vs `3.1`).
7. **Shatter** — **yes**: Top-down glowing melt (`f41` vs `3.4`) transitions cleanly into an airborne sparkling trail and radial burst of tumbling shards (`f45` vs `3.5`).
8. **Frost** — **yes**: Sculpted cyan mist, drifting snowflakes, and twinkling sparkles hang in the air along the slanted path and around the flyer (`f52` vs `3.7`).

---

## Look-Dev Iteration Log (3 Rounds)
- **Round 1**: Initial procedural build hit the right silhouette and timing, but `AgX` + high emission washed spikes to 85% blown-out white; Step 1 halo looked like a solid white ball; Step 5 frost disc looked like a milky pancake; Step 6 spire tips clipped the top of the frame; Variant B hid the purple flyer behind spikes.
- **Round 2**: Switched to `Standard` view transform + directional Normal facet shading (`cobalt → electric cyan → white-cyan tips/edges`), tinted Bloom/Fog Glow electric cyan, replaced Charge core with a star + fine swirling sparks, removed the milky floor disc, widened camera `ortho_scale` to `13.0` (`z = 2.08`), and opened a front crown sightline for the flyer. Massive leap — immediately matched the TikTok palette and clarity.
- **Round 3**: Fine-tuned Step 1 spark size/position, capped Step 4 outward tilt (`42–56°`) to remove a stray near-horizontal spike on A, increased Step 5 chunk launch arc, reshaped Variant A's Step 6 crown from uniform vertical spikes into sculptural alternating hero peaks + clawing inner spires, slightly accelerated Step 7 melt onset so `f41` reads even clearer, and tightened Step 8 mist puffs with sharper hero star glints.
