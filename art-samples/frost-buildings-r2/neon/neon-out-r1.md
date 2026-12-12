# neon round 1 (foreman run frost-buildings-r2-neon-r1, gemini-4-neon, effort high, read-only advice): Classic art direction + damage briefs

Hand-off (turn 1):
No files were changed (read-only art direction; `git status --short` is clean). All pixel measurements below use `artlib.stats` (`mean luminance %`, `mean HSV saturation %`, `dark5` = 5th-percentile luminance).

---

## 1. Why round 1 is not Flash-like

The root cause is twofold: **(a)** Codex treated the Modern PNG as an img2img base and ran a desaturate/blur filter over it, and **(b)** [r1-classic-prompt.txt] recycled [style-classic.md] (measured on organic matte *yard decorations*), telling Codex to make everything "soft, dusty, muted, soft Phong highlights". Real Classic **buildings** ([classic-th.png], [modern-vs-classic.png]) are the opposite: **high-specular, high-contrast 2009 3ds Max pre-renders with sharp Blinn/Phong reflections, gritty bitmap textures, and pitch-dark crevices**.

### Town Hall A "Glacier Dome" ([th-a-c.png] vs real Classic TH 6–10 in [classic-th.png] & [r1-vs-real-classic.png])

1. **Pixel-cloned Modern mobile-game clay rendering, not a 2009 3D pre-render**: Every hex ice facet, brick seam, rivet, and snow blob in [th-a-c.png] sits in the exact pixel position of [th-a-m.png]. It still reads as sculpted/hand-painted Clash-style mobile art (soft clay bevels, airbrushed ambient occlusion, whipped-cream snow drapes) rather than a 2009 raytraced/scanline 3ds Max render built from hard-edged primitives and photographic/procedural bitmap textures.
2. **Dead, matte materials with zero 2009 specular/environment-map punch**: Real Classic TH 6–10 relies on hard late-2000s metallic and glass speculars — a mirror-chrome funnel with stark white-to-black reflection bands, gleaming brass/steel pipes with sharp specular streaks, and brushed riveted iron plates. `th-a-c` turned every material into uniform matte plastic/clay: the iron pipes and porthole rims have no metallic glint, the ice dome looks like chalky frosted soap, and the snow looks like dull grey marshmallow.
3. **Compressed, washed-out contrast and greyed-out ice**: `th-a-c` measures **39% bright / 26% sat / dark5 12** vs real Classic TH 8–10 at **32–36% bright / 62–73% sat / dark5 7–8** (TH 6: **35% / 48% / dark5 11**). Its shadows never reach true near-black (`dark5 12` vs `7–8`), and desaturating the ice down to `26%` killed its focal colour, whereas real Classic TH pairs deep black crevices with punchy saturated accents (vivid cyan portholes, rich reflective metal, bright red details).
4. **Bloated fantasy part proportions instead of crisp thin-walled 2009 CG parts**: Real Classic TH has a razor-thin spun-metal funnel rim, small tight seam rivets, crisp flat-lit circular cyan glass portholes, and slender articulated pipes. `th-a-c` kept Modern's thick polygonal crystal chalice, fat heavy porthole rings with painted marble-sphere lenses, oversized rivets, thick snow-smothered pipes, and chunky cartoon castle crenellations.
5. **Painted bevel-edge highlights instead of hard directional 3D shading + bitmap grain**: Even blurred, `th-a-c` keeps Modern's pale hand-painted ridge outlines around each hex ice facet and bevelled brick. Real Classic buildings (including tribal Classic [itownhall/top.3.v2.png]) have **zero painted edge-bevel rim lines** — shapes read from sharp 3D light/shadow planes, specular bands, and gritty bitmap grain on stone and iron.
6. **Closed-in monolithic silhouette with no dark recessed depth**: Real Classic TH 6–10 shows dark recessed gaps behind its arched outer legs/pipes revealing a gleaming ribbed inner core. In `th-a-c`, thick snow globs weld the pipes visually onto the drum and the brick/rib wall sits flat, making it read as one solid beehive lump.

### Storage Silo C "Tusk Cage" ([silo-c-c.png] vs real Classic Silo in [modern-vs-classic.png] & [r1-vs-real-classic.png])

1. **Virtually indistinguishable twin of Modern at game scale**: In [r1-vs-real-classic.png], `R1 Silo C Classic` is just `R1 Silo C Modern` with slightly warmer tusks, duller slate-blue crystals, and softer blurred snow. Every stitch, tusk scratch, crystal facet, and rivet was traced 1:1.
2. **Flat rubbery/matte shading instead of sharp 2009 Phong/Blinn highlights**: In [modern-vs-classic.png], the real Classic Silo is actually *more* specular and crisper than the Modern Silo — bright reflection-streaked brass decks and high-contrast twisted steel posts with bright silver specular ridges (and Classic Inferno Silo [istoragesilo/top.1.v2.png] puts sharp 3ds Max Phong shine directly on its brown hide pouch and stone spikes). `silo-c-c` has zero specular shine anywhere: matte beige putty tusks, dull iron hoops, chalky opaque blue-grey crystals, and muddy leather.
3. **Painterly stylized wear instead of gritty 2009 photographic/procedural bitmaps**: `silo-c-c` retains Modern's sculpted comic stitching, airbrushed leather blotches, hand-carved tusk cracks, puffy cartoon snow cap, and chunky bevelled iron ring. Real Classic Silo uses a noisy, high-contrast patchy bitmap texture on the sack, crisp 90-degree flat plate corners, and hard procedural metal shading.
4. **Heavy, sealed-up mass instead of an airy cage silhouette**: Real Classic Silo reads instantly as an open frame with crisp negative space around a suspended inner pouch. Because `silo-c-c` keeps Modern's fat bulbous tusks, puffy snow cap, and thick stone base pressing right against the pouch with soft mid-grey shadows between them, it reads as a dense barrel rather than a spindly 2009 CG cage (thinning the tusks slightly, flattening the snow into thin frost, sharpening the base plate edges, and darkening the recessed cage interior restores the Classic cage read without changing the design).
5. **Wrong tonal balance — too dark and muddy, too desaturated**: `silo-c-c` measures **37% bright / 33% sat / dark5 9** vs real Classic Silo's **42% bright / 48% sat / dark5 19** (`silo-c-m` is 45% / 26% / dark5 13). Codex dragged the whole building down into muddy dark brown-grey shadows while starving the ice crystals and snow of crisp cold contrast.

---

## 2. Classic direction

All options preserve the exact approved Glacier Dome / Tusk Cage parts, shape, facing, and footprint — only the 2009 rendering, material finish, and edge/detail precision change.

### Town Hall A "Glacier Dome"
1. **2009 Raytraced Ice & Reflective Gunmetal (TRY FIRST)**: Keep the full faceted blue ice dome and funnel, but re-render them as hard 2009 3ds Max raytraced/Blinn glossy ice (deep sapphire-navy shadows, sharp white specular bands, zero painted crack-glow lines) paired with high-specular dark gunmetal-steel arched pipes, crisp riveted iron collars, flat glossy cyan-blue porthole disks, gritty photographic stone masonry, and thin frosty crust instead of puffy snow.
2. **Riveted Frost-Steel Dome with Ice-Blue Seams (Literal TH 6–10 Hybrid)**: Keep the Glacier Dome silhouette and parts, but finish the dome closer to Classic TH 6–10 — dark riveted slate-gunmetal plates encrusted with glossy specular ice facets, a mirror-chrome/frosted-steel funnel, gleaming reflective steel arched pipes, and vivid flat sky-blue portholes.
3. **Gritty Tribal Pre-Render (Classic Inferno [itownhall/top.3.v2.png] Match)**: Low-poly, sharp-edged dark photographic stone and dull-to-satin weathered iron with a simpler, less busy translucent 3D-shaded blue ice dome/funnel, gritty frost dust, and deep near-black AO crevices around a bright cyan horizontal-ribbed core.

*Start with #1*: it preserves 100% material parity with Modern TH A when players toggle Classic/Modern, while immediately snapping into the glossy-specular, dark-crevice, gritty-bitmap 2009 CG language of real Classic TH 6–10. Use #2 as take 2 if #1 still feels too icy beside gold TH 10.

### Storage Silo C "Tusk Cage"
1. **2009 Glossy Phong Ivory, Reflective Iron & Patchy Hide (TRY FIRST)**: Re-render the exact Tusk Cage with hard 2009 3ds Max Phong shading — smooth warm glossy ivory tusks with crisp vertical specular streaks and dark inner shadows, sharp-edged reflective gunmetal-steel bands/ring, gritty noisy mottled-leather bitmap hide with a subtle Phong highlight, sharp dark-to-bright glossy blue ice crystals, thin grainy frost on the lid (not a puffy pillow), and a crisp sharp-edged concrete base slab.
2. **Weathered Brass-Trimmed Frost Cage (Literal Classic Silo Hybrid)**: Same Tusk Cage silhouette and materials, but shift the iron collars, hoops, lid rim, and top lifting ring to high-specular tarnished 2009 brass/bronze (echoing real Classic Silo's shiny brass plates) framing glossy ivory tusks, dark noisy stitched hide, and crisp icy crystals.
3. **Stark High-Contrast Scanline Pre-Render (Classic Inferno [istoragesilo/top.1.v2.png] Match)**: Push sharp dark-slate specular iron, glossy-hotspot chestnut hide, cleaner smooth-shaded ivory tusks (minimal carved cracks), razor-edged angular ice shards, and slightly slimmer tusk/base proportions to maximize open cage airiness at 70 px wide.

*Start with #1*: it keeps full material parity with approved Modern Silo C while replacing every clay/painted tell with authentic 2009 Phong speculars, bitmap grain, sharp edges, and Classic Silo's brighter/more saturated contrast.

---

## 3. Codex prompt text

### How to stop Codex copying the Modern picture
1. **Never attach `r1/th-a-c.png` or `r1/silo-c-c.png`** (showing a failed attempt makes Codex clone it).
2. **Generate ONE building per call** (2–3 style takes of TH A in one call, 2–3 takes of Silo C in a separate call) rather than packing 4 unrelated concepts together, so Codex has enough attention to rebuild the shader from scratch.
3. **Put the REAL Classic reference sheet FIRST and demote the Modern PNG to LAST as a "geometry blueprint only"**: better yet, pass a **desaturated high-contrast grayscale/edge-only blueprint** of `th-a-m.png` / `silo-c-m.png` (made in 3 lines of PIL) for at least one take — removing Modern's colours and soft brushwork physically prevents pixel-copying while locking silhouette, camera angle, and part placement 100%.
4. **Drop the yard-decoration adjectives** ("soft, dusty, muted, soft Phong"): explicitly ban hand-painted mobile-game clay/bevel highlights and demand **2009 3ds Max Blinn/Phong speculars, reflective metal/ice bands, and gritty bitmap textures**.

### Reference pictures to attach (in this exact order)
1. **NEW custom sheet (strongly recommended — build from real game assets in `server/public/assets/buildings/`)**: `refs/classic-materials-ref.png` at 2x on flat green combining:
   - `townhall/top.6.png` & `townhall/top.10.png` (2009 chrome funnel, riveted dark iron dome, flat cyan portholes, dark crevice contrast),
   - `storagesilo/top.3.png` (high-specular fluted steel posts, crisp sharp-edged plates, patchy noisy sack, open cage airiness),
   - `itownhall/top.3.v2.png` (real 2009 Flash gritty dark stone, matte-grainy iron, simple smooth-shaded bone/tusk horns with zero painted bevel lines),
   - `istoragesilo/top.1.v2.png` (real 2009 Phong specular highlight on brown hide and dark rock/iron pillars).
   *(This prevents Codex from either cloning Modern's mobile style OR turning Frostmaw stone/ice into yellow brass.)*
2. [refs/classic-th.png] (for TH A calls) or [refs/modern-vs-classic.png] (labeled: *"study how the RIGHT Classic version replaces Modern's smooth matte PBR with sharper 2009 CG speculars, harder edges, and grittier bitmaps"*).
3. [r1/th-a-m.png] or [r1/silo-c-m.png] **LAST** (ideally paired with or replaced by a grayscale structural blueprint), explicitly labeled *"LAYOUT BLUEPRINT ONLY — keep parts, silhouette, and camera, discard ALL modern rendering, lighting, brushwork, and textures"*.

### Ready-to-paste STYLE block (paste directly into the Classic repaint prompt)

```text
STYLE — CLASSIC 2009 FLASH PRE-RENDERED 3D BUILDING (follow every point strictly):
1. Rebuild every surface from scratch as a small late-2000s PRE-RENDERED 3D MODEL (2009 3ds Max / scanline-raytraced CG shrunk to game sprite size), matching the attached real Classic buildings — NOT a colour-graded copy of the Modern blueprint and NOT hand-painted mobile-game clay art.
2. Treat the Modern building image strictly as an unshaded structural blueprint for silhouette, facing, camera angle (~30–35° front-above), and part placement; completely discard its painted brushwork, soft cartoon bevels, white painted edge highlights, airbrushed bloom, and puffy sculpted snow.
3. Render hard-surface metal and ice with sharp 2009 Blinn/Phong specular streaks and fake environment-map reflections: dark gunmetal-steel pipes, collars, hoops, and lifting ring must show crisp silvery-white reflection bands right next to near-black shadow bands, NEVER dull matte clay.
4. Render glacial ice (TH A dome, funnel, core ribs; Silo C crystals and icicles) as glossy, dark-cored 2009 raytraced/refractive ice: deep rich sapphire-navy in shadowed facets, saturated cold azure midtones, and razor-sharp white specular glints on lit planes — NO painted glowing white crack outlines, NO neon bloom, and NO chalky dusty grey plastic.
5. Render matte materials (stone base, brick wall, hide pouch, frost) with gritty, slightly noisy 2009 photographic/procedural bitmap textures mapped onto sharp-edged low-poly geometry: crisp 90-degree stone block corners, rough grainy dark grey masonry, noisy mottled chestnut hide with a subtle Phong sheen and tight realistic stitching, and thin grainy frost crust rather than thick marshmallow snow drifts.
6. Tighten and sharpen mechanical proportions without changing the building design: give TH A a thinner-walled, crisp-rimmed ice funnel, smaller tight metal seam rivets, flat smooth glossy sky-blue glass porthole disks (no bulbous painted marble spheres), and deep dark recessed shadow gaps behind the arched pipes; give Silo C slightly sleeker smooth-shaded glossy ivory tusks (sharp vertical specular highlight, dark inner shadow, minimal cartoon cracks), sharp-edged stone base deck, and darker open cage separation around the suspended hide sack.
7. Light with one hard-ish upper-left key light and minimal fill: lit specular spots hit crisp bright peaks, right/lower faces and interior crevices drop into DEEP near-black shadow (darkest pockets near black, especially under TH A pipes/ledges and inside Silo C's cage), creating punchy local contrast instead of muddy flat mid-grey.
8. Keep saturation punchy on the focal materials (rich cold glacial blue on ice/portholes, warm glossy ivory and deep chestnut hide on Silo C) while keeping stone, iron, and frost clean neutral cool-grey — never wash the whole building into dusty pastel grey, and do NOT turn frost materials yellow/brass unless a take specifically asks for bronze trim.
9. Remove ALL outlines and ALL painted rim-light lines: edges are crisp, slightly sharp pre-rendered 3D silhouette edges with zero black ink outlines and zero bright white edge-bevel paint strokes.
10. Keep the silhouette completely clean on flat solid magenta (#FF00FF): no ground, no snow drift puddle, no cast shadow, no text, no labels.
```

---

## 4. Damaged and destroyed

Based directly on [refs/classic-damage.png] and [refs/modern-damage.png] (key rule: **Town Hall destroyed collapses onto its intact stone ring at ~55–65% height; Silo destroyed collapses ALL the way flat with no standing cage at ~30–45% height**).

### Town Hall A "Glacier Dome"
- **Modern — Damaged** (matches `Under Hall MODERN damaged`): Full standing height and circular stone base stay intact; jagged chunks are bitten out of the ice funnel rim, and a ragged caved-in hole is smashed into the front-left of the faceted ice dome exposing a brighter glowing cyan interior. The front-left arched iron pipe is cracked/bent outward with a snapped riveted strap hanging loose, one front stone buttress is chipped with small snow/ice rubble on the base ledges, and crisp painted fractures with bright frost edge-highlights frame every break.
- **Modern — Destroyed** (matches `Under Hall MODERN destroyed`): Collapsed to **~55–65% of intact height** centered on the cracked circular stone base — the middle brick-and-ice drum is crushed flat so the shattered, deeply fractured ice dome and broken tilted funnel slump straight down onto the stone ring. Both arched iron pipes lie snapped and toppled across the base ledges, jagged glowing-blue ice shards and broken stone blocks ring the footprint, and bright cyan glacial light leaks through the cracked stone seams underneath.
- **Classic — Damaged** (matches `TH10 CLASSIC damaged`): Full standing height and circular base remain upright; the glossy 2009-CG ice funnel is dented and tilted sideways with a chipped rim, and the front-left dark-steel arched pipe has sheared clean off at the dome shoulder and lies across the front-left base steps. The front-right pipe is buckled inward, the glossy reflective ice dome shows dark jagged fractures and one smashed/darkened side porthole, and the recessed ribbed ice core looks warped and deeply shadowed inside — gritty 2009 specular 3D with zero painted neon rim glow.
- **Classic — Destroyed** (matches `TH10 CLASSIC destroyed` & `TH8 CLASSIC destroyed`): Collapsed to **~55–65% of intact height** within the same circular base width — the middle drum is gone so the caved-in, fractured glossy ice dome and crushed crooked funnel slam directly down at a tilt onto the circular stone base. Snapped dark-steel pipes splay awkwardly outward/upward around the perimeter like ruined TH 10 legs, surrounded tightly by sheared iron straps, dark-shadowed broken ice chunks, and gritty stone rubble.

### Storage Silo C "Tusk Cage"
- **Modern — Damaged** (matches `Silo MODERN damaged`): Full standing height preserved on the intact square stone base; the snow-capped riveted iron lid and lifting ring are popped crooked/hinged open, and all 4 mammoth tusks are cracked and sharply buckled/bowed outward at mid-height (one tip chipped, icicles snapped). The stitched hide pouch is ripped open down the front into ragged flaps, exposing a heap of bright glowing pale-blue frost shards / frozen resource orbs inside and a few spilled bits onto the stone deck, with crisp modern painted wear.
- **Modern — Destroyed** (matches `Silo MODERN destroyed`): Low collapsed wreckage pile at **~40–50% of intact height** and ~125% width — **zero standing cage or upright tusks**; the snow-dusted iron lid and lifting ring prop tilted at ~45° on the left over the cracked base slab. Two or three snapped ivory tusks, bent riveted iron hoops, the flattened shredded hide pouch, shattered bright-blue ice crystals, and one detached stone corner foot lie tangled low across the right and front ground.
- **Classic — Damaged** (matches `Silo CLASSIC damaged`): Full standing height on the intact sharp-edged stone base; the glossy dark-iron lid and lifting ring are popped open askew, and all 4 smooth specular ivory tusks bow outward under strain with dark splinter cracks and snapped icicles. The grainy brown hide sack tears wide open down the front and flares out at the bottom, showing a packed pile of glistening blue ice/frost chunks (or bright resource orbs) inside — rendered with hard 2009 Phong speculars and deep contact shadows.
- **Classic — Destroyed** (matches `Silo CLASSIC destroyed`): **Very flat, low rubble pile (~30–35% of intact height, ~125% width)** matching real Classic Silo's flattened `95x38` heap — completely collapsed to ground level with no upright frame. The toppled specular dark-iron lid/lifting ring lies on its side at center-left, two snapped glossy ivory tusks lie nearly flat diagonally across the front, and torn strips of hide, bent iron bands, and dark-shaded shattered ice chunks spread flat underneath.

---

## 5. Tone numbers

Measured in `artlib.stats` (`mean luminance %`, `mean HSV saturation %`, `dark5` = 5th-percentile luminance):

| Asset | Mean Bright (%) | Mean Sat (%) | Darkest 5% (`dark5`) | Notes |
|---|---:|---:|---:|---|
| **Real Classic TH 6 / 8 / 9 / 10** | 35 / 34 / 36 / **32** | 48 / 62 / 63 / **73** | 11 / **7** / 12 / **8** | TH 8–10 sat is high because ~70% is gold brass + red; TH 6 (more steel/chrome) is 48% sat |
| **Real Classic Inferno TH** (`itownhall/top.3.v2`) | 42 | 53 | 12 | Tribal stone + iron + glowing core |
| R1 rejected **TH A Classic** (`th-a-c`) | 39 | 26 | 12 | Too bright/muddy in darks, severely desaturated (`26%`) |
| **TARGET — TH A Classic** | **33–37%** | **42–52%** *(ice parts 60–75%)* | **7–9** | Matches TH 8–10 brightness & deep `dark5`; neutral stone/iron/frost keep overall sat ~45–50% while glossy glacial ice hits vivid 60–75% sat |
| **Real Classic Silo** (`storagesilo/top.3`) | **42** | **48** | **19** | Airy brass/steel cage; brighter than TH |
| **Real Classic Inferno Silo** (`istoragesilo/top.1.v2`) | 32 | 36 | 9 | Dark stone/hide tribal silo |
| R1 rejected **Silo C Classic** (`silo-c-c`) | 37 | 33 | 9 | Over-darkened into muddy shadows, starved of specular highlights and saturation |
| **TARGET — Silo C Classic** | **39–43%** | **38–46%** *(crystals 60–70%)* | **11–15** | Matches real Silo's ~42% brightness via crisp ivory/iron specular peaks (not lifted shadows); darker `dark5` than brass Silo because of dark forged iron and deep cage shadows |

*Pipeline note*: Do not rely on `cut.py --gamma` to fix a flat/washed-out render — `--gamma > 1` crushes midtones and highlights together and cannot add missing 2009 specular contrast or ice saturation. Aim for Codex to land within these targets in-render, reserving `--gamma` for small ±0.05–0.10 final nudges.
