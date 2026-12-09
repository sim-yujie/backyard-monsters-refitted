# Codex prompts, round 2 (helper frost-buildings-r2, 9 Dec 2026)

Each job's prompt.txt and refs.txt (kept here: art-samples/.gitignore keeps only .md/.py/.sh). Run: `bash tools/run_jobs.sh <job>...`.

## c1-th

refs: refs/classic-materials-ref.png, refs/classic-th.png, refs/modern-vs-classic.png, refs/th-a-m-blueprint.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. classic-materials-ref.png: REAL buildings of the 2009 Flash game Backyard Monsters (its Classic look), enlarged: Town Hall 6, Town Hall 10, Storage Silo, a tribal hall, a tribal silo. THIS is the rendering to match: 2009 pre-rendered 3ds Max CG with hard specular reflections, gritty bitmap textures and near-black crevices.
2. classic-th.png: the real Classic Town Hall, levels 6, 8, 9 and 10.
3. modern-vs-classic.png: the real Town Hall 10 and Storage Silo, MODERN look beside CLASSIC look. Study how the Classic version differs: sharper 2009 CG speculars, harder edges, grittier bitmaps, deeper darks, no painted bevel lines.
4. th-a-m-blueprint.png: a GREY LAYOUT BLUEPRINT of the building to paint, the Frostmaw "Glacier Dome" Town Hall. Use it ONLY for silhouette, parts, proportions, facing and camera. Do NOT copy its shading, brushwork, edge highlights or snow; rebuild every surface from scratch.

The building (keep every part, in the same place, same facing, same proportions as the blueprint): a frost tribe's Town Hall. A round DOME of faceted glacial ICE held by riveted dark IRON straps; on top a flared ICE FUNNEL in a riveted iron collar; round PORTHOLES with riveted iron rims on the dome (a large one front-centre, smaller ones left and right), glowing cold blue glass; two thick arched IRON PIPES curving out of the dome's shoulders on the left and right and down into the base; below the dome a DRUM of vertical iron ribs alternating with blue ICE panels, with a grey stone-brick panel at the front centre; a wide round BASE of chunky grey stone blocks (crenellated outer ring); a little snow/frost on the ledges and short icicles.
Colours: ice in cold glacial blues, iron dark gunmetal grey, stone grey, frost white.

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

Make THREE Classic takes of this same building, differing only in the finish:
- Take 1 (left): "2009 raytraced ice and reflective gunmetal": the faceted ice dome and funnel as hard glossy raytraced ice (deep sapphire-navy shadow facets, saturated azure midtones, sharp white specular glints, no painted crack lines); high-specular dark gunmetal pipes, collars and straps with crisp silver reflection bands; flat glossy sky-blue porthole glass; gritty photographic grey stone; thin grainy frost crust, not puffy snow.
- Take 2 (middle): "riveted frost-steel dome", closest to the real Town Hall 6-10: the dome built of dark riveted slate-gunmetal plates with glossy specular ice facets set into / encrusting them, a mirror-chrome frosted-steel funnel rim with stark white-to-black reflection bands, gleaming reflective steel arched pipes, vivid flat sky-blue portholes, small tight rivets in rows like the real Town Hall's dome.
- Take 3 (right): "gritty tribal pre-render", like the real Classic tribal hall: sharp-edged low-poly dark photographic stone and satin weathered iron, a simpler less busy translucent 3D-shaded blue ice dome and funnel, gritty frost dust, deep near-black ambient occlusion in every crevice, the blue ribbed core glowing a bright cyan.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: take 1 left, take 2 middle, take 3 right. One building centred in each cell, all three standing on the same bottom line and drawn at the same scale, each at most about 85% of the cell width and 80% of the cell height, generous margins, nothing touching a cell edge. The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no drop shadows, no ground.
Save the final PNG as c1-th.png in the current working directory.
```

## c1-silo

refs: refs/classic-materials-ref.png, refs/modern-vs-classic.png, refs/silo-c-m-blueprint.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. classic-materials-ref.png: REAL buildings of the 2009 Flash game Backyard Monsters (its Classic look), enlarged: Town Hall 6, Town Hall 10, Storage Silo, a tribal hall, a tribal silo. THIS is the rendering to match: 2009 pre-rendered 3ds Max CG with hard specular reflections, gritty bitmap textures and near-black crevices.
2. modern-vs-classic.png: the real Town Hall 10 and Storage Silo, MODERN look beside CLASSIC look. Study how the Classic version differs: sharper 2009 CG speculars, harder edges, grittier bitmaps, deeper darks, no painted bevel lines. The real Classic Silo is an airy open cage round a hanging sack.
3. silo-c-m-blueprint.png: a GREY LAYOUT BLUEPRINT of the building to paint, the Frostmaw "Tusk Cage" Storage Silo. Use it ONLY for silhouette, parts, proportions, facing and camera. Do NOT copy its shading, brushwork, edge highlights or snow; rebuild every surface from scratch.

The building (keep every part, in the same place, same facing, same proportions as the blueprint): a frost tribe's Storage Silo. A square STONE DECK on four chunky stone corner feet, edged with dark iron corner brackets; four upright ivory MAMMOTH TUSKS as the cage's corner posts (the front one at the front corner), each held by riveted iron collars at the deck and under the lid, tips rising just above the lid; between them hangs an egg-shaped stitched brown HIDE SACK, belted by two riveted IRON HOOPS set with small blue ICE CRYSTALS; on top a round iron LID with a thin frost cap and a few hanging blue ice crystals, and a heavy octagonal iron LIFTING RING on top.
Colours: tusks warm ivory, hide deep chestnut brown, iron dark gunmetal, stone grey, crystals cold glacial blue.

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

Make THREE Classic takes of this same building, differing only in the finish:
- Take 1 (left): "2009 glossy Phong ivory, reflective iron and patchy hide": smooth warm glossy ivory tusks with crisp vertical specular streaks and dark inner shadows; sharp-edged reflective gunmetal bands, collars, lid and ring; gritty noisy mottled-leather bitmap hide with a subtle Phong sheen; sharp dark-to-bright glossy blue ice crystals; thin grainy frost on the lid, not a puffy pillow; crisp sharp-edged stone deck.
- Take 2 (middle): "weathered brass-trimmed frost cage", closest to the real Classic Silo: the same, but the collars, hoops, lid rim and lifting ring in high-specular tarnished 2009 brass/bronze like the real Silo's shiny brass plates, framing glossy ivory tusks, dark noisy stitched hide and crisp icy crystals.
- Take 3 (right): "stark high-contrast scanline pre-render", like the real Classic tribal silo: sharp dark-slate specular iron, glossy-hotspot chestnut hide, clean smooth-shaded ivory tusks (no carved cracks), razor-edged angular ice shards, slightly slimmer tusks and deck so the cage reads open and airy.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: take 1 left, take 2 middle, take 3 right. One building centred in each cell, all three standing on the same bottom line and drawn at the same scale, each at most about 85% of the cell width and 80% of the cell height, generous margins, nothing touching a cell edge. The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no drop shadows, no ground.
Save the final PNG as c1-silo.png in the current working directory.
```

## d1-th-m

refs: refs/th-a-m.png, refs/modern-damage.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. th-a-m.png: the approved MODERN look of our game's Frostmaw Town Hall, the "Glacier Dome" (a faceted glacial-ice dome in riveted iron straps, an ice funnel on top, round iron-rimmed portholes, two arched iron pipes from the dome's shoulders into the base, a drum of iron ribs and ice panels with a stone-brick front panel, a round crenellated stone base, snow and icicles).
2. modern-damage.png: REAL damaged and destroyed looks of our game's Modern buildings (painted Under Hall top row, 3D Storage Silo bottom row): intact | damaged | destroyed. Match how these show damage.

Job: paint this SAME Town Hall in three states, in exactly its Modern rendering:
- INTACT (left): the building exactly as in th-a-m.png (same parts, colours, proportions, facing).
- DAMAGED (middle): full standing height and the round stone base stay intact; jagged chunks bitten out of the ice funnel's rim; a ragged caved-in hole smashed into the front-left of the faceted ice dome, showing a brighter cyan interior; the left arched iron pipe cracked and bent outward with a snapped riveted strap hanging loose; one porthole glass cracked; one front stone block chipped, small ice and stone rubble on the base ledges; crisp fractures with bright frosty edges.
- DESTROYED (right): collapsed to about 55-65% of the intact height, centred on the cracked round stone base: the drum crushed so the shattered, deeply fractured ice dome and the broken, tilted funnel slump straight down onto the stone ring; both arched iron pipes snapped and lying across the base ledges; jagged blue ice shards and broken stone blocks ring the footprint; a little cold blue light in the cracks.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: INTACT left, DAMAGED middle, DESTROYED right. All three at exactly the SAME SCALE, standing on the SAME bottom line, centred on the same spot in their cell (the damaged and destroyed ones occupy the same ground footprint as the intact one; a destroyed pile may spread a little wider). The intact one at most about 80% of the cell width and 75% of the cell height; nothing touching a cell edge. Same camera, same light (warm key light from the upper left), same clean stylised 3D render finish as the attached building: crisp, bevelled, rich colour, readable medium shadows, no outlines. The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no cast shadows, no ground, no smoke, no fire.
Save the final PNG as d1-th-m.png in the current working directory.
```

## d1-silo-m

refs: refs/silo-c-m.png, refs/modern-damage.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. silo-c-m.png: the approved MODERN look of our game's Frostmaw Storage Silo, the "Tusk Cage" (a square stone deck on four stone feet with iron corner brackets; four upright ivory mammoth tusks as corner posts in riveted iron collars; an egg-shaped stitched brown hide sack hanging inside, belted by two iron hoops set with blue ice crystals; a round snow-capped iron lid with hanging ice crystals and an octagonal iron lifting ring).
2. modern-damage.png: REAL damaged and destroyed looks of our game's Modern buildings (painted Under Hall top row, 3D Storage Silo bottom row): intact | damaged | destroyed. Match how these show damage, especially the real Silo's.

Job: paint this SAME Storage Silo in three states, in exactly its Modern rendering:
- INTACT (left): the building exactly as in silo-c-m.png (same parts, colours, proportions, facing).
- DAMAGED (middle), like the real Silo's damaged look: full standing height on the intact square stone deck; the snow-capped iron lid and lifting ring popped open, hinged crooked; the four tusks cracked and bowed outward at mid-height (one tip chipped, icicles snapped); the stitched hide sack ripped open down the front into ragged flaps, showing a heap of pale-blue frost shards and coloured resource orbs inside, a few spilled on the deck.
- DESTROYED (right), like the real Silo's destroyed look: a LOW wreckage pile about 40-50% of the intact height and about 125% of its width, with NO standing cage and no upright tusks: the snow-dusted iron lid and ring propped tilted at about 45 degrees on the left over the cracked deck; two or three snapped ivory tusks, bent riveted iron hoops, the flattened shredded hide sack, shattered blue ice crystals and one loose stone foot lying low across the right and front.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: INTACT left, DAMAGED middle, DESTROYED right. All three at exactly the SAME SCALE, standing on the SAME bottom line, centred on the same spot in their cell (the damaged and destroyed ones occupy the same ground footprint as the intact one; a destroyed pile may spread a little wider). The intact one at most about 80% of the cell width and 75% of the cell height; nothing touching a cell edge. Same camera, same light (warm key light from the upper left), same clean stylised 3D render finish as the attached building: crisp, bevelled, rich colour, readable medium shadows, no outlines. The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no cast shadows, no ground, no smoke, no fire.
Save the final PNG as d1-silo-m.png in the current working directory.
```

## d1-th-c

refs: refs/th-c-pick.png, refs/classic-damage.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. th-c-pick.png: the approved CLASSIC look (a 2009 Flash-style pre-render) of our game's Frostmaw Town Hall, the "Glacier Dome": a dome of glossy faceted glacial ice in riveted gunmetal straps, an ice funnel on top, round iron-rimmed sky-blue portholes, two arched gunmetal pipes from the dome's shoulders into the base, a drum of iron ribs and blue ice panels with a stone-brick front panel, a round crenellated stone base, thin frost and icicles.
2. classic-damage.png: REAL damaged and destroyed looks of the 2009 Flash game's Town Hall and Storage Silo (Classic look). Match how these show damage.

The Classic finish (keep it in every state):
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

Job: paint this SAME Town Hall in three states:
- INTACT (left): the building exactly as in th-c-pick.png (same parts, colours, proportions, facing, finish).
- DAMAGED (middle), like the real Town Hall 10's damaged look: full standing height and the round base stay upright; the glossy ice funnel dented and tilted sideways with a chipped rim; the left gunmetal arched pipe sheared off at the dome's shoulder and lying across the front-left base steps; the right pipe buckled inward; the glossy ice dome with dark jagged fractures and one smashed, darkened side porthole; the ribbed ice core warped and deeply shadowed inside.
- DESTROYED (right), like the real Town Hall 8 and 10's destroyed looks: collapsed to about 55-65% of the intact height within the same round base width: the drum gone, so the caved-in, fractured ice dome and the crushed crooked funnel slam down at a tilt onto the round stone base; snapped gunmetal pipes splay outward and upward around the edge like the real Town Hall 10's ruined legs, with sheared iron straps, dark broken ice chunks and gritty stone rubble close round it.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: INTACT left, DAMAGED middle, DESTROYED right. All three at exactly the SAME SCALE, standing on the SAME bottom line, centred on the same spot in their cell (the damaged and destroyed ones occupy the same ground footprint as the intact one; a destroyed pile may spread a little wider). The intact one at most about 80% of the cell width and 75% of the cell height; nothing touching a cell edge. Same camera, same light and the same 2009 pre-rendered Classic finish as the attached building (hard specular metal and ice, gritty bitmap stone, near-black crevices, no painted edge highlights, no outlines). The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no cast shadows, no ground, no smoke, no fire.
Save the final PNG as d1-th-c.png in the current working directory.
```

## d1-silo-c

refs: refs/silo-c-pick.png, refs/classic-damage.png

```text
Generate an image using your image generation tool (one image only, do not make variations or extra files).

The attached images, in order:
1. silo-c-pick.png: the approved CLASSIC look (a 2009 Flash-style pre-render) of our game's Frostmaw Storage Silo, the "Tusk Cage": a square stone deck on four stone feet with gunmetal corner brackets; four glossy ivory mammoth tusks as corner posts in riveted gunmetal collars; an egg-shaped stitched chestnut hide sack inside, belted by two gunmetal hoops set with blue ice crystals; a round frosted gunmetal lid with hanging ice crystals and an octagonal lifting ring.
2. classic-damage.png: REAL damaged and destroyed looks of the 2009 Flash game's Town Hall and Storage Silo (Classic look). Match how these show damage, especially the real Silo's.

The Classic finish (keep it in every state):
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

Job: paint this SAME Storage Silo in three states:
- INTACT (left): the building exactly as in silo-c-pick.png (same parts, colours, proportions, facing, finish).
- DAMAGED (middle), like the real Silo's damaged look: full standing height on the intact stone deck; the gunmetal lid and lifting ring popped open askew; the four glossy ivory tusks bowing outward under strain with dark splinter cracks and snapped icicles; the hide sack torn wide open down the front and flaring out at the bottom, a packed pile of glistening blue ice chunks and bright coloured resource orbs inside.
- DESTROYED (right), like the real Silo's destroyed look: a very flat, low rubble pile about 30-35% of the intact height and about 125% of its width, collapsed to the ground with no upright frame: the toppled gunmetal lid and lifting ring on its side at centre-left, two snapped ivory tusks lying nearly flat diagonally across the front, torn strips of hide, bent iron bands and dark shattered ice chunks spread flat under them.

Canvas 1536x1024 (landscape) split into 3 columns x 1 row of equal 512x1024 cells: INTACT left, DAMAGED middle, DESTROYED right. All three at exactly the SAME SCALE, standing on the SAME bottom line, centred on the same spot in their cell (the damaged and destroyed ones occupy the same ground footprint as the intact one; a destroyed pile may spread a little wider). The intact one at most about 80% of the cell width and 75% of the cell height; nothing touching a cell edge. Same camera, same light and the same 2009 pre-rendered Classic finish as the attached building (hard specular metal and ice, gritty bitmap stone, near-black crevices, no painted edge highlights, no outlines). The whole sheet on a flat solid magenta (#FF00FF) background, no grid lines, no text, no labels, no frame, no cast shadows, no ground, no smoke, no fire.
Save the final PNG as d1-silo-c.png in the current working directory.
```
