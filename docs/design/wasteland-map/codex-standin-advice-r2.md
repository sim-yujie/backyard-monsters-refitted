# Wasteland map round 2: design advice, CODEX STAND-IN (neon quota)

neon (gemini-4-neon via foreman) refused on 9 Dec 2026: "Individual quota reached ... Resets in 97h". The lead asked for Codex (gpt-6.1-sol, read-only, given the screenshots) as a stand-in. Prompt: `.capture/codex-ux-r1/prompt.txt` (the neon contract with paths changed). Verbatim answer below.

The main correction is spatial: give the snowflake a much larger canvas, keep neighbouring arms inside separate angular corridors, and remove permanent yard names from the overview. The rejected phone view shows why enlarging icons alone fails: labels and status furniture consume the gaps that should reveal the snowflake.

The Modern steel frame, Classic parchment window and Map Room already provide suitable UI styles. The new work should be the map’s composition and the painted portal.

**Part 1 — Three map directions**

All three directions below preserve the complete snowflake at the default zoom. Their differences are structural: an explorable landscape, a single sculpted crystal, and six separated geographical regions.

**Geometry conventions**

- Centre Ice Throne: `(0, 0)`.
- Outer radius: `1`.
- Arm spines: `θ = −90° + 60°k`, where `k = 0…5`.
- Each table supplies seven yards per arm. Repeat it six times, then add the throne.
- Convert polar coordinates with `x = cx + Rr cos(θ + offset)` and `y = cy + Rr sin(θ + offset)`.
- `R` is the default outer radius in CSS pixels. All sizes below are CSS pixels, independent of device pixel ratio.
- Minimum gaps include comparisons between neighbouring arms, not just yards within one arm.

**Shared interaction and status rules**

Use the same status language across the three designs:

| Status | Colour | Shape and small-size symbol |
|---|---|---|
| Cleared | Desaturated turquoise | Filled circle, white check |
| Open | Warm amber | Upward triangle, dark attack notch; crossed blades appear at closer zoom |
| Locked | Dark slate | Square, pale padlock |
| Waiting | Cool grey | Hollow diamond, two horizontal “pause” strokes |

The silhouette provides the first distinction; colour and the symbol reinforce it. Waiting yards retain readable edges rather than becoming almost invisible. The throne gets a larger crown-shaped base, with its status symbol above it.

A thin damage arc belongs only to damaged open yards. Show `42%` in the card and at closer zoom, never across the default map. Selection and friends’ call indicators stay inside the marker envelope so they do not quietly consume neighbouring space.

A waiting yard’s card names its opening day. A locked yard’s card names its missing feeders. Selecting either highlights the relevant prerequisite yards. Decorative snowflake branches should not be mistaken for a complete dependency diagram.

On touch:

- Release within **8 CSS px** of the initial position to select.
- Movement beyond that threshold starts panning and cancels selection.
- Pinching cancels any pending tap.
- Selecting a yard never attacks it; Attack remains in its card.
- Use non-overlapping hit regions, bounded by the nearest neighbouring marker where necessary.

There is a physical limit on phones: an entire 43-yard snowflake cannot also provide 44 px targets in a short landscape viewport. These designs provide approximately 24–28 px overview targets, generous visual separation, and enlargement through zoom.

---

**1. Frostmaw Expanse — A real frozen landscape with six branching valleys**

One continuous snowy territory, with six dark glacier ridges dividing six recognisable approach routes toward the throne. Yards sit directly on terrain rather than on individual floating platforms.

**Frame and card**

Use a full-screen takeover, following Map Room’s approach to keeping controls around a large map.

- **1280×720:** fixed 56 px header and 56 px bottom dock. Reserve a 284 px right card rail plus a 16 px gutter. The map occupies the remaining area.
- **390×844:** fixed 56 px header and 56 px dock. Selecting a yard opens a **284 px bottom detail area**. Resize the map viewport and recentre the snowflake above it; the sheet does not overlay the map.
- **844×390:** fixed 44 px header and 40 px dock. The selected card occupies a **246 px right column**, with its contents scrolling vertically. The map recentres in the remaining width.

On portrait phones, the overview can retain its default scale when the card opens: the available width is already the limiting dimension. Move the map upward instead of shrinking it.

**Geometry**

| Yard in one arm | Radius | Offset |
|---|---:|---:|
| Outer leaf: tip | 1.00 | 0° |
| Outer leaf: left | 0.86 | −12° |
| Outer leaf: right | 0.86 | +12° |
| Outer junction | 0.62 | 0° |
| Inner leaf: left | 0.43 | −14° |
| Inner leaf: right | 0.43 | +14° |
| Inner junction | 0.24 | 0° |

This produces long, narrow arms. The outer side branches leave their junction at approximately **39°** to the spine; inner branches at approximately **30°**. That is a substantial change from the broad branching in round 1.

| Default measure | Desktop | Portrait phone | Landscape phone |
|---|---:|---:|---:|
| Outer radius `R` | 288 px | 174 px | 141 px |
| Normal marker envelope | 20 px | 12 px | 10 px |
| Throne envelope | 30 px | 18 px | 16 px |
| Minimum centre gap | ≈59 px | ≈36 px | ≈29 px |

The mathematical minimum is approximately **0.2055R**. Even on landscape phones, the smallest markers have roughly 19 px of clear space between their envelopes.

Draw a broad frost ridge from the centre through both junctions to the tip. Add paired branches from each junction to its leaves:

- Main ridge: **12 / 8 / 6 px**, desktop / portrait / landscape.
- Side branches: **7 / 5 / 4 px**.
- Broken bright ice seam along their centres: **2 / 1.5 / 1 px**.

These are terrain features with irregular edges, snow shoulders and occasional slate exposure. Avoid luminous straight graph connectors. Keep heavy terrain detail away from marker footprints.

**Labels and statuses**

No yard names at default zoom. The central throne is identifiable through its crown silhouette and surrounding landscape.

Hover or keyboard focus shows one name on desktop. At **1.8× zoom**, names may appear, but only after bounding-box collision checks with a 6 px margin. Selected-yard information takes priority; other labels disappear when they cannot fit.

Use the shared status shapes as small painted yard standards planted in the terrain. No individual oval islands.

**Zoom and fixed controls**

Default `1×`; minimum `0.85×`; maximum `4×` desktop and `5×` phone. **Fit snowflake** returns to `1×`, recentres, and respects the space reserved for an open card.

The header shows `9 / 43 cleared` and one next-ring message, for example `Inner junctions open in 21h 57m`. A Calendar button reveals the five opening stages. The bottom dock contains **Friends’ calls (1)** and Fit; the friends list opens in the existing card area.

**Classic**

Retain identical geometry and interactions. Paint the snow and ridges with softer, dusty Flash textures, restrained highlights and darker slate. Use the established Classic controls and warm brown framing.

**Risks**

Terrain can conceal the snowflake if valleys, buildings or shadows become too busy. The six branching ridges must dominate the low-frequency composition. This direction also needs the most environmental painting.

---

**2. The Shattered Seal — The entire map is one enormous carved ice snowflake**

A monumental six-point glacier crystal fills a standard game window. Its silhouette communicates the snowflake before the player reads any markers. Yards occupy carved sockets in the crystal; dark negative space separates its branches.

This is a single physical object, with no circular islands and no schematic web behind it.

**Frame and card**

Use the established event window.

- **1280×720:** window approximately **1120×568**, centred at `(640, 360)`. Reserve 50 px for its title area, 46 px for its bottom controls and a 276 px right card column.
- **390×844:** the window expands to the viewport. Keep a 52 px title area and 52 px bottom dock. A selected card reserves **286 px at the bottom**; the map recentres above it.
- **844×390:** full-viewport window with 44 px title and 40 px dock. Reserve a **248 px right card column** on selection.

The gold plaque and red X remain fixed. The crystal never scrolls behind the card.

**Geometry**

| Yard in one arm | Radius | Offset |
|---|---:|---:|
| Outer leaf: tip | 1.00 | 0° |
| Outer leaf: left | 0.94 | −14° |
| Outer leaf: right | 0.94 | +14° |
| Outer junction | 0.80 | 0° |
| Inner leaf: left | 0.59 | −12° |
| Inner leaf: right | 0.59 | +12° |
| Inner junction | 0.36 | 0° |

This deliberately moves the inner stages outward. It gives the centre a spacious, imposing throne chamber and produces three-pronged outer crowns.

| Default measure | Desktop | Portrait phone | Landscape phone |
|---|---:|---:|---:|
| Outer radius `R` | 218 px | 170 px | 140 px |
| Normal marker envelope | 20 px | 12 px | 10 px |
| Throne envelope | 32 px | 20 px | 16 px |
| Minimum centre gap | ≈53 px | ≈41 px | ≈34 px |

The minimum is approximately **0.2438R**, between an arm’s tip and its outer side leaves. This is the most evenly spaced of the three layouts.

Build the crystal silhouette around a skeleton:

- Spine width: **26 / 18 / 14 px**.
- Outer and inner branch widths: **18 / 12 / 10 px**.
- Bevel highlight: **2 / 1.5 / 1 px**.

Use pointed, tapered ends and angular concave cuts between branches. The outer forks are short and broad locally, but their endpoints stay within **±14° of their own arm spine**, leaving at least 32° between the outer side leaves of neighbouring arms.

Do not fill the spaces between arms with a blue disc. The dark cutouts are essential to the silhouette.

**Labels and statuses**

No names or numbered badges at default zoom. Each yard is a recessed socket bearing the shared status symbol. Keep the surrounding crystal neutral; a whole glowing arm must not imply that every yard on it is open.

At **1.6×**, allow short names through collision filtering. Desktop hover and the card always provide the full name.

**Zoom and fixed controls**

Default/minimum `1×`; maximum `3.5×` desktop and `5×` phone. Fit restores the complete crystal.

Place a single countdown line beneath the title, with a compact Calendar button. Put **Friends’ calls (1)** and Fit in the bottom dock. Calendar and friends use the card column or bottom detail area, preserving the crystal’s viewport.

**Classic**

The frame becomes the familiar warm Classic window. Paint the crystal as a softer, cloudy blue object with subdued facets and deeper dusty recesses. Preserve the negative-space cuts; softness must not merge its branches.

**Risks**

It can resemble a decorative event emblem rather than an attack map. Clearly recognisable yard sockets, strong selection feedback and a visible Attack card address that. Avoid polished jewel styling: this should feel like a brutal glacier relic.

---

**3. Six Broken Marches — Six separate glacier territories form the snowflake**

Six long, jagged landmasses point inward around a central throne island. Each contains one complete seven-yard arm. Water channels separate neighbouring territories, making the six-arm organisation unmistakable.

Unlike round 1’s floating-island treatment, there are **six substantial regions**, not 43 competing platforms.

**Frame and card**

Use a full-screen expedition map.

- **1280×720:** fixed 52 px header and 52 px dock. Reserve a **304 px right rail** for yard details or friends.
- **390×844:** fixed 52 px header and 56 px dock. Selected details reserve a **292 px bottom area**; recentre the map in the remaining viewport.
- **844×390:** fixed 44 px header and 40 px dock. Selected details reserve a **252 px right column**.

Cards always occupy reserved layout space. Opening one triggers a short camera translation into the reduced viewport, keeping the selected yard visible.

**Geometry**

| Yard in one arm | Radius | Offset |
|---|---:|---:|
| Outer leaf: tip | 1.00 | 0° |
| Outer leaf: left | 0.85 | −16° |
| Outer leaf: right | 0.85 | +16° |
| Outer junction | 0.66 | 0° |
| Inner leaf: left | 0.46 | −16° |
| Inner leaf: right | 0.46 | +16° |
| Inner junction | 0.27 | 0° |

| Default measure | Desktop | Portrait phone | Landscape phone |
|---|---:|---:|---:|
| Outer radius `R` | 280 px | 172 px | 140 px |
| Normal marker envelope | 20 px | 12 px | 10 px |
| Throne envelope | 32 px | 20 px | 16 px |
| Minimum centre gap | ≈60 px | ≈37 px | ≈30 px |

The minimum is approximately **0.2138R**, between an inner junction and one of its inner leaves.

Give each territory a branching outline rather than a triangular wedge:

- Main land spine: **30 / 20 / 16 px**.
- Branch land fingers: **22 / 15 / 12 px**.
- Central dark travel track: **3 / 2 / 1.5 px**.

Build the coastline outward from those strips, while retaining a visible dark channel between adjacent regions. Each inner junction sits near its territory’s inward-pointing end. A narrow broken ice causeway continues toward the throne island.

The three outer leaves occupy the three ends of a broad fork; the inner leaves occupy two shorter side shelves. No circular plinths beneath individual yards.

**Labels and statuses**

At default zoom, show only six unobtrusive **arm numerals I–VI**, positioned in the empty water beyond the territories. No individual yard names.

Apply the shared status markers to small yard clearings. At **1.8×**, reveal names through collision filtering. Region scenery can vary subtly—slate exposure, snow depth, ruined palisades—but status colours remain exclusive to the markers.

**Zoom and fixed controls**

Default/minimum `1×`; maximum `4×` desktop and `6×` phone. Fit always restores all six regions.

Tapping empty land can focus that region; tapping a yard selects it. Region focus is a camera zoom on the same continuous map. It never becomes an arm tab or hides the other arms as a separate mode.

The header contains progress, next-ring countdown and Calendar. **Friends’ calls (1)** lives in the bottom dock and opens the reserved details area.

**Classic**

Use painted, grainier ice coastlines, darker blue channels and softer terrain transitions. Keep the same strong coastline silhouette and clear water gaps. Classic chrome follows the existing game rather than introducing a new interface style.

**Risks**

The territories could read as six flower petals if their outlines become smooth. Use angular branching coastlines, uneven glacier fractures and a clearly visible inward axis. This also needs more landscape art than the crystal direction.

---

**Ranking for a first-time player**

1. **Frostmaw Expanse:** strongest connection to the existing world map and the clearest sense of attacking yards across a place.
2. **The Shattered Seal:** fastest recognition of the snowflake, strongest spacing on phones, and the most contained art scope.
3. **Six Broken Marches:** excellent separation into six routes, but players must learn that the separated territories still feed one central objective.

I would build **Frostmaw Expanse first**, using its sparse geometry and unlabelled overview. Its landscape presentation answers the owner’s request for a bigger map most directly. The crystal is the strongest alternative if instantaneous snowflake recognition becomes the deciding criterion.

**Part 2 — Four painted Frostmaw portal concepts**

For all four, place the finished structure on the **world-north grass beyond the plot’s rear boundary**, farther back than the Trojan horse. Start with roughly one structure-width of clear grass between its nearest foot and the blueprint boundary. Position it through its ground anchor and normal world depth sorting, not as a screen-space badge.

Each brief below describes one still asset in two treatments. Keep a transparent background, with only a restrained translucent contact shadow. At 300–360 px wide, the skull, dark entrance and major ice masses must carry the image; fine lashings are supporting detail.

**1. Ram-Skull Glacier Bastion**

> Paint a squat, broad Frostmaw shrine, approximately 340 px wide in game, viewed from the front at 35–40 degrees above, lit upper left. Massive dark slate blocks support a jagged glacier-ice crown. A giant bleached ram skull dominates the façade; heavy curling horns frame a deep entrance beneath its jaw. Cold cyan light burns inside, fading to blue through cracked stone. Weathered timber braces, dark iron bands and rawhide lashings bind the structure. Scatter attached packed snow, broken slate and short icicles around its foot. Modern: crisp stylised 3D, strong bevels. Classic: darker, soft, dusty and grainy. Transparent background; no text, painted ground or grass, or external outline.

**2. The Mammoth’s Broken Jaw**

> Paint a low, wide portal made from the shattered skull and jaw of an enormous prehistoric mammoth, viewed from the front at 35–40 degrees above, lit upper left. The collapsed forehead forms a heavy roof; two broken tusks sweep outward, never forming a tall arch. A black throat cavity glows pale glacial blue, with turquoise depth behind hanging ice teeth. Slate buttresses, timber splints, rope and stitched hide reinforce the bone. Around its foot sit attached snow clumps, tusk fragments and fractured ice. Modern: crisp stylised 3D with controlled highlights. Classic: softer, darker, grainy bone and muted light. Transparent background; no text, painted ground or grass, or external outline.

**3. Frostmaw Siege Lodge**

> Paint a menacing, squat tribal portal resembling a fortified winter longhouse, 340 px wide, viewed from the front at 35–40 degrees above, lit upper left. A broad triangular roof of slate slabs and glacier ice rests on thick, splintered timber posts. A huge tusked animal skull hangs low over the entrance, its jaw removed. Heavy stitched hide curtains part around a deep opening filled with cold blue-white light. Fur hems, rawhide bindings and black iron clamps show brutal craftsmanship. Attach packed snow, broken stakes and icicles around the foot. Modern: crisp stylised 3D. Classic: darker, dusty, softly grainy. Transparent background; no text, painted ground or grass, or external outline.

**4. Black-Ice Burial Cairn**

> Paint a broad, asymmetrical Frostmaw burial cairn, viewed from the front at 35–40 degrees above, lit upper left. Layered dark slate and opaque blue-black ice form a low stepped mound, weighted heavily to one side. An enormous predatory bear skull projects from the front ledge; its open jaws surround a recessed entrance. An eerie turquoise-white glow escapes the throat and a few deep ice fractures. Bone stakes, timber wedges, iron straps and scraps of stitched hide hold the cairn together. Attach small snow pockets and shattered ice at its foot. Modern: crisp stylised 3D. Classic: darker, muted and grainy. Transparent background; no text, painted ground or grass, or external outline.

I expect **Ram-Skull Glacier Bastion** to read best at game size. Its broad silhouette, pale central skull and dark glowing entrance reproduce the Inferno Cavern’s strongest visual hierarchy, while the ram horns, slate, lashings and glacier ice connect directly to the approved Frostmaw defences.