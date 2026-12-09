Hand-off (turn 1):
# Design Advice: Frozen Rift & Frozen Wasteland Map Screen

Grounded in the current UI from [ctx-yard-modern.png], [ctx-yard-classic.png], [ctx-window-modern.png], [ctx-window-classic.png], [ctx-maproom-modern.png], and [InfernoMapScreen.ts].

## Shared Spatial & Accessibility Constraints (Applies to All 4 Directions)

1. **North-edge yard clearance ([ctx-yard-modern.png])**: At default camera pan, the north corner of the buildable white-fenced diamond sits right beneath the top resource bar, and players can place buildings right up to the fence. To avoid covering buildings or colliding with the HUD:
   - Anchor the Frozen Rift **outside the white perimeter fence** on the outer north lawn vertex.
   - Extend the camera's northern pan bound slightly during the event so panning up brings the Rift comfortably below `--hud-height` on both `1280x720` and `390x844`.
   - For returning players whose camera opens centred on the Town Hall, pair the Rift with a lightweight **discovery cue** (described per direction) and let the existing `Events` badge pan to the Rift or open the Wasteland directly.
2. **Colour-blind safety vs. the owner's red/green sketch**: Red leaves vs. green junctions will collapse under red-green colour blindness. Every direction below separates **node tier** by **size + silhouette + border weight** (smaller diamond/circle for Leaves, larger double-bordered hex/shield for Junctions, largest 6-point crowned emblem for the Ice Throne) and separates **status** by **luminance + outline style + icon**, using **amber-gold vs. ice-blue/slate** for Open vs. Inactive states.

---

## Direction A: Glacier War Table
**One-line idea:** A standard game window splitting a full 43-node SVG crystal snowflake on the left from a fixed inspector & Friends' SOS rail on the right, falling back to a smart list on phones.

### Map Screen
- **Frame:** Standard modal game window (`Popup`, ~`1060x620px` on `1280x720`), matching [ctx-window-modern.png] (rusted riveted steel, weathered gold title plaque `Frozen Wasteland`, red `X`, yard visible around edges).
- **Snowflake art & background:** Deep slate-blue radial frost background (`#1c2a38` → `#2b3d4e`) etched with 5 faint concentric dashed "thaw rings." All 43 nodes sit on a crisp inline SVG lattice with glowing frost conduits linking each feeder to its parent:
  - **18 Outer & 12 Inner Leaves:** Faceted 4-point ice diamonds (`28px` visual / `44px` hit-target padding on desktop).
  - **6 Outer & 6 Inner Junctions:** Heavy double-bordered hexagons (`36px` visual) on each arm's spine, subtly tinted emerald-frost on outer trim.
  - **1 Ice Throne:** Ornate 6-pointed starburst crest (`60px`) at centre with a horned Krampus icon and crown pip.
- **4 Statuses (colour + shape + icon):**
  - **Cleared:** Muted icy-teal fill, flat/recessed border, crisp **✓ checkmark**; its outgoing feeder line toward the centre turns solid glowing cyan.
  - **Open:** High-contrast **warm amber-gold** thick border + subtle pulsing outer ring, **crossed-swords** icon; if damaged (`>0%`), an **SVG circular progress arc** wraps the node and a compact `42%` pill sits beneath it.
  - **Locked (day arrived, feeders uncleared):** Dark slate fill with subtle diagonal hatch, heavy solid border, **padlock** icon. Tapping or hovering highlights its missing feeder lines in bright amber so the blocker is obvious.
  - **Waiting (future day):** Ghosted translucent ice fill, **dashed border**, **hourglass/clock** icon; the entire unopened ring sits behind a faint frost veil.
- **Calendar / next-ring countdown:** A horizontal **5-step Thaw Bar** pinned directly under the title plaque (`Day 5 Outer ✓` → `Day 6 Junctions ✓` → `Day 7 Inner · 6h 14m` → `Day 8 Keepers` → `Day 9 Throne`). Unlocked chips show clear counts (`14/18`); tapping any chip highlights that ring's nodes on the SVG.
- **Yard card placement:**
  - **Desktop (`1280x720`):** Fixed right-hand Inspector Rail (`310px` wide) — never overlaps the snowflake. With no node selected, the rail displays campaign summary (`14/43`, Krampus L6 reward card) + Friends' SOS list. Selecting a node swaps the rail (with a `← Overview` link) to the **Yard Card**: Name + Ring/Arm tag, Status pill, Damage bar (`42% / 90% to clear`), Difficulty tier, 2×2 Loot grid (~20M Twigs/Pebbles/Putty, 10M Goo), primary `Attack` button, and secondary `Call for Help (Friends)`.
  - **Phone (`390x844`):** Opens in **List view** by default (extending [InfernoMapScreen.ts]); tapping a node in **Map view** slides up a **bottom sheet** card (max `52%` height) so the title bar and `X` remain visible above.
- **Co-op (Call for help & Friends' calls):**
  - On any Open yard card: secondary `Call for Help` button (`Friends only` helper subtext; switches to `Help Requested ✓` once active). Solo `Attack` remains the primary CTA.
  - Friends' calls live in a dedicated **`Friends' SOS (3)`** tab in the right rail (desktop) and top segmented bar (phone). Each row shows friend avatar, yard name/ring, current damage %, `+Shiny` badge, and a `44px` `Help` button.
- **Phone layout (`390x844`) concretely:**
  - Full-height framed modal (`390x844` minus `8px` safe inset): fixed header (`52px`, title + `X`), compact next-ring ticker (`32px`, `Inner Leaves open in 6h 14m`), 3-way `44px` segmented bar (`List` | `Map` | `SOS (3)`).
  - **`List` (default):** Grouped accordion with `Open Now` expanded first (damaged yards pinned to top), each row `76px` tall with damage bar and `44x44px+` `Attack` / details tap target.
  - **`Map`:** Scrollable/pinch-zoomable `720x720px` SVG snowflake (`scroll-snap` / `+ − Fit` controls) so nodes are spaced at `≥44px` hit areas; tapping any node opens the bottom-sheet Yard Card.
- **Prototype vs. final art:** Prototype is 100% HTML/CSS + inline SVG + simple Pixi polygon/particles for the Rift. Final art adds painted frost-rimmed steel corners, bespoke Ice Throne/Krampus portrait, and animated Rift sprite.

### The Frozen Rift in the Yard
- **Shape & motion:** A jagged diagonal **glacial fissure** cracked into the outer north lawn just beyond the white fence, framed by low translucent blue crystal shards and a small snowdrift lapping only to the fence edge. Slow pulsing indigo-cyan inner glow with sparse drifting snow motes.
- **Label & tap invitation:** Compact frosted-steel nameplate anchored *above* the fissure (`Frozen Rift · 9d`), displaying a small amber pip when a new ring unlocks or a friend calls for help. If the player opens the yard panned down, a subtle dismissible top-center edge chip (`Frozen Rift ↑`) smoothly pans the camera north on tap.

### Classic Look
- Switches to the Classic parchment-and-wood `Popup` ([ctx-window-classic.png]) with red bone-clasped `Frozen Wasteland` ribbon, cool frost-washed parchment map backdrop with dark blue-brown inked rings, tan inset cards in the rail, and crimson/green bevelled buttons. The Rift switches to bolder dark-ink crystal outlines and a mini red ribbon tag.

### Risks
- 43 nodes inside a ~`680x500px` desktop SVG pane is tight: inner rings (`12` inner leaves + `6` junctions + Throne) require careful spacing so damage pills (`42%`) do not collide.
- On phones, defaulting to `List` preserves usability but hides the signature snowflake unless the user actively taps `Map`.

---

## Direction B: World-Scale Frozen Frontier
**One-line idea:** A full-screen interactive Pixi snow-archipelago takeover (sibling to Map Room 2) where the 43 Frostmaw strongholds are isometric ice islands veiled by living blizzard fog until their calendar day arrives.

### Map Screen
- **Frame:** **Full-screen takeover** matching [ctx-maproom-modern.png] — slim rusted-steel top bar (`Frozen Wasteland`, `14/43 Cleared`, `Yard` / `X` exit) and floating bottom control dock over a `100vw × 100vh` interactive Pixi canvas.
- **Snowflake art & background:** Dark polar sea / icy abyss with subtle drifting snow particles. The 43 yards are rendered as **isometric hex-island strongholds** laid out in exact 6-arm snowflake symmetry, connected by glowing glacier bridges:
  - **Leaves:** Small hex islands topped with jagged frost-outpost towers (crimson-trimmed pennants).
  - **Junctions:** Larger double-hex bastion islands with fortified ice gates (emerald-trimmed banners).
  - **Ice Throne:** Towering central glacier citadel ringed by swirling frost and Krampus's horned crest.
  - **Calendar fog:** Unopened rings physically sit beneath drifting translucent snow-cloud bands; when a ring's day arrives, the fog recedes outward-in.
- **4 Statuses (colour + shape + icon):**
  - **Cleared:** Cracked, snow-calmed ruin silhouette, broken banner, bright teal **✓ shield** badge; bridges inward glow solid ice-blue.
  - **Open:** Illuminated island ringed by a **pulsing amber-gold hex border** (echoing Map Room 2's cyan hex outlines in warm attack-gold), floating **crossed-axes** icon, and a compact **damage bar** (`42%`) directly under the island nameplate.
  - **Locked:** Desaturated grey-blue island with **iron frost-chains** drawn across its incoming bridges + **padlock** emblem.
  - **Waiting:** Veiled in blizzard mist with a **dashed hex rim**, **clock** emblem, and ring-edge thaw sign (`Day 7 · 1d 4h`).
- **Calendar / next-ring countdown:** Floating translucent top-centre pill below the HUD bar (`Ring 3: Inner Leaves thaw in 14h 22m`), expandable into a compact 5-day calendar card showing all unlock timestamps and clear counts.
- **Yard card placement:**
  - **Desktop (`1280x720`):** Anchored **bottom-left floating tactical card** (`320px` wide) above the HUD margin. Tapping an island smoothly pans it slightly right-of-centre so the island stays framed while inspecting loot, damage (`42% / 90%`), difficulty, `Attack`, and `Call for Help`.
  - **Phone (`390x844`):** Tapping an island pans it into the upper `45%` of the canvas and raises a **bottom-sheet Yard Card** (`44px+` buttons, scrollable only if needed), keeping the top bar (`Frozen Wasteland` + `X`) fixed.
- **Co-op (Call for help & Friends' calls):**
  - Bottom-left HUD button `Friends' SOS` with a live counter badge (`3`); islands where friends requested help also emit a tall **cyan signal flare** visible while zoomed out.
  - Tapping `Friends' SOS` opens a floating side drawer (desktop) / bottom sheet (phone) listing each friend's call, damage %, `+Shiny` reward, and `Help` button. `Call for Help` sits as a secondary button on any Open yard card.
- **Phone layout (`390x844`) concretely:**
  - Fixed top bar (`48px`): `Frozen Wasteland` + compact `X` (`44x44px`). Below it, slim countdown pill (`28px`).
  - Full-bleed drag-pan / pinch-zoom canvas (`~690px` tall) with islands scaled so hit radii stay `≥44px` at default zoom.
  - Fixed bottom dock (`60px`): 4 chunky `44px+` buttons — `Targets` (opens a quick-jump list of Open/damaged yards so phone players never have to hunt), `SOS (3)`, `Fit All`, and `- / +` zoom.
- **Prototype vs. final art:** Prototype uses Pixi `Graphics` hexes, coloured glacier bridge lines, procedural snow/fog particles, and HTML HUD overlays. Final art requires painted isometric ice-island tiles, 3 custom stronghold sprites (Leaf, Junction, Throne), animated fog layers, and a painted Rift portal arch.

### The Frozen Rift in the Yard
- **Shape & motion:** A **standing dimensional ice-archway** outside the north diamond fence — two curved frost-and-obsidian stalagmites framing a churning vertical aurora-cyan vortex (visually signalling that tapping it transports you into a full-screen world). Slow counter-rotating vortex rings and faint upward aurora shimmer.
- **Label & tap invitation:** No heavy text box (avoiding HUD/building clutter); a gently bobbing circular **snowflake-portal crest** hovers at the arch crown. A subtle cold-blue vignette pulse along the top viewport edge nudges returning players to pan north (with `Events` offering a 1-tap shortcut).

### Classic Look
- Top bar and bottom dock switch to Classic warm-brown wood frames with crimson ribbon labels ([ctx-yard-classic.png]); canvas island badges switch to warm parchment plates with dark-brown text, red wax banners, and thicker Flash-style inked outlines on islands and the Rift arch.

### Risks
- **Highest build & art cost:** Requires a dedicated Pixi scene, camera pan/zoom controller, hit-testing, and eventually painted isometric terrain/fortresses.
- **Spatial fragmentation:** Seeing all 6 arms, feeder dependencies, and persistent damage simultaneously is harder when zoomed in on one area; players may spend more time panning than attacking.
- **Mobile ergonomics:** Accidental drags vs. taps on a dense zoomed-out canvas require careful gesture tuning (mitigated by the `Targets` quick-list, which adds extra UI surface).

---

## Direction C: Six-Arm Frost Astrolabe (Overview ↔ Arm-Dive)
**One-line idea:** A game window with two seamless zoom levels — a clean 6-wedge snowflake compass showing the entire 43-yard campaign at a glance, where tapping any arm magnifies its 7 yards into a giant, unmistakable feeder tree.

### Map Screen
- **Frame:** Large standard game window (`Popup`, ~`960x620px` on desktop; edge-to-edge framed window on phone) with Modern steel / gold plaque / red `X` chrome.
- **Snowflake art & background:** **Crystalline astrolabe** drawn in sharp inline SVG over a midnight-navy frost-etched dial with 6 clearly numbered/named radial sectors (`Arm I–VI` or Frostmaw sector names) converging on the central Ice Throne:
  - **Level 1 — Snowflake Overview:** Shows all 43 yards cleanly without text clutter. Leaves are compact faceted gems, Junctions are bold hex seals, and the Ice Throne is a prominent central Krampus crown medallion. Each of the 6 arms is a **single large clickable sector wedge** (hovering highlights the whole arm + shows a brief readout like `Arm II · 3/7 cleared · 2 open`).
  - **Level 2 — Arm Focus (7 yards + Throne link):** Tapping any arm smoothly transitions that arm into a spacious **progression tree** (`3 Outer Leaves → Outer Junction → 2 Inner Leaves → Inner Junction → Ice Throne`), where every node is a rich `60px+` plaque displaying its name, status, and live damage bar directly on the node. A miniature `84px` 6-wedge snowflake compass in the corner + `◀ Arm 2/6 ▶` buttons allow 1-tap switching between arms or returning to `All Arms`.
- **4 Statuses (colour + shape + icon):**
  - **Cleared:** Solid muted teal gem/plaque with **bright ✓** and an illuminated solid conduit line flowing inward to the next ring.
  - **Open:** Bright **amber-gold double border**, **crossed-swords** icon, soft breathing ring, and a **partial radial fill** on Overview / **full numeric bar (`42%`)** on Arm Focus.
  - **Locked:** Hollow dark-slate shape with **padlock + diagonal bar**; selecting it pulses the unmet feeder lines in amber and shows `"Clear 1 more Outer Leaf to unlock"`.
  - **Waiting:** Translucent dotted outline, **snowflake-clock** icon, and a frosted translucent **radial ring mask** across unopened calendar rings on Overview.
- **Calendar / next-ring countdown:** Embedded directly on the astrolabe's concentric ring arcs in Overview (`D5 ✓`, `D6 ✓`, `D7 · 11h 20m`, `D8`, `D9 Throne`) plus a persistent slim header bar (`Next thaw: Inner Leaves in 11h 20m · 14/43 cleared`) visible in both Overview and Arm Focus.
- **Yard card placement:**
  - **Desktop (`1280x720`):** In **Arm Focus**, the 7-yard tree fills the left ~`62%` (`~580px`) and the **Yard Detail Card** docks cleanly on the right ~`38%` (`~340px`) — showing name/ring, status, damage bar (`42% / 90%`), difficulty, loot (~20M Twigs/Pebbles/Putty, 10M Goo), `Attack`, and `Call for Help` with zero overlap. Clicking the central Throne on Overview opens its dedicated Boss Card (highlighting `6/6 Inner Junctions` prerequisite + owned **Krampus L6** reward).
  - **Phone (`390x844`):** Eliminates tiny pins *without* abandoning the snowflake! Overview fits the full `350x350px` snowflake compass cleanly on screen with **6 giant `~120px` wedge tap targets** + an `84px` Throne centre. Tapping a wedge opens **Arm Focus**, laying the 7 yards vertically top-to-bottom (`3 Outer Leaves` row → `Outer Junction` → `2 Inner Leaves` → `Inner Junction` → `Throne` link). Tapping any `56px+` node expands its **inline action card** directly beneath that row (or opens a compact bottom tray), keeping the whole arm's dependency lines visible.
- **Co-op (Call for help & Friends' calls):**
  - Top bar includes a persistent `Friends' Help (3)` tab alongside `Snowflake` and `Arm` views. On the Overview snowflake, arms where a friend has an active call display a small pulsing **cyan beacon dot** on the outer rim.
  - Inside `Friends' Help`: scannable cards with friend avatar, yard name/ring, damage progress bar, `+Shiny` reward pill, and a `44px` `Help` button. On your own Open yard card, `Call for Help (Friends)` sits beside `Attack`.
- **Phone layout (`390x844`) concretely:**
  - Fixed header (`52px`, title + `X`) + slim countdown strip (`28px`) + `44px` 3-tab bar (`Map` | `Arm 1–6` | `Friends (3)`).
  - `Map` tab: `350x350px` non-scrolling snowflake compass + 1-row quick pill underneath (`Jump to next open: Arm II · 42% damaged →`, `48px` tall) + Krampus Throne progress footer (`14/43`).
  - `Arm` tab: `◀ Arm II ▶` switcher (`44px` arrows) + clean vertical dependency tree (`≥56px` touch targets, `12px` gaps, zero horizontal scrolling).
- **Prototype vs. final art:** Prototype is 100% HTML/CSS + clean parametric SVG (60° rotational geometry) + minimal Pixi frost-sigil drawing for the Rift. Final art adds engraved brass/steel astrolabe trim, Krampus L6 boss emblem, and frost-mirror Rift animation frames.

### The Frozen Rift in the Yard
- **Shape & motion:** A **flat isometric 6-pointed frost mirror / cracked-ice compass rose** inlaid into the outer north grass outside the white fence — echoing the 6-arm astrolabe inside. Because it lies flat on the terrain, it **never obscures any nearby tower or the top HUD**. Motion: slow rotating cyan frost-rune shimmer along the 6 cracks + periodic glassy light sweep across the mirror core.
- **Label & tap invitation:** No bulky rectangle label; a crisp circular **ice-snowflake badge** (matching the game's round HUD icons) floats slightly above the centre and pulses softly when a new ring opens or a friend requests help.

### Classic Look
- Classic parchment window + crimson title ribbon ([ctx-window-classic.png]); the astrolabe becomes an **inked brass-and-vellum celestial frost chart** (warm aged cream background, deep navy/sepia radial rings, enamel-like gem medallions with dark outlines), and the yard Rift becomes a bold Flash-inked ice crater with crisp cartoon cyan sheen.

### Risks
- Adds one extra tap on desktop compared to clicking a single yard directly from a full map (mitigated by letting desktop users click a specific yard directly in Overview to jump straight into Arm Focus with that yard already selected!).
- Comparing two open yards across *different* arms requires hopping arms unless paired with the `Next Open` quick-jump pill.

---

## Direction D: Frostmaw Operations Board (Action-First Deck + Synced Snowflake Radar)
**One-line idea:** Flips the hierarchy to put "Ready to Attack" yards (damaged ones first) and Friends' SOS calls front-and-centre, paired with a live interactive Snowflake Radar that cross-highlights and filters the campaign.

### Map Screen
- **Frame:** Standard game window (`Popup`, ~`1040x620px` on desktop) structured as a **2-column Tactical War Board** (Modern dark slate cards / Classic warm parchment inset cards).
- **Snowflake art & background:** Compact interactive **Snowflake Radar** (`360x360px` SVG on desktop, dedicated tab on phone) stamped on a dark frosted-steel tactical plate. Nodes are crisp high-contrast tokens: [redacted] circles for Leaves, diamond-shields for Junctions, bold hex Crown for the Ice Throne.
  - **Bidirectional sync:** Hovering/tapping a card in the Operations Deck lights up that exact node and its feeder chain on the Radar; tapping any node or ring on the Radar pins that yard's full **Spotlight Card** at the top of the deck.
- **4 Statuses (colour + shape + icon):**
  - **Cleared:** Solid muted teal pip with **✓**; hidden from the default `Ready` feed (summarised in a `14 / 43 Cleared` bar) unless `All` is selected.
  - **Open:** Bright **amber-gold ring + thick damage arc** on the radar, **crossed-swords** badge; in the deck, shown as an immediate actionable card with a bold horizontal damage bar (`42% damaged · 48% left to clear`).
  - **Locked:** Dark hollow outline + **padlock** on the radar; in the deck, shows an interactive prerequisite chip (`Needs 2 Outer Leaves on Arm 3 →` — tapping jumps straight to those feeders).
  - **Waiting:** Faint dotted pip + **clock** on the radar; grouped cleanly behind the Thaw Schedule bar.
- **Calendar / next-ring countdown:** Full-width **Frost Thaw Track** pinned across the top of the window (`Day 5 ✓` — `Day 6 ✓` — `Day 7: 8h 40m` — `Day 8` — `Day 9: Krampus L6`), anchored on the right by a mini **Krampus Champion Trophy** chip showing overall Throne readiness (`0/6 Inner Junctions`).
- **Yard card placement:**
  - **Desktop (`1280x720`):** Left column (`38%`) holds the **Snowflake Radar** + **Campaign Progress**. Right column (`62%`) IS the **Operations Deck** — each open/selected yard renders directly as a rich horizontal card containing Name/Ring/Arm, Status, Damage bar, Difficulty, full 4-resource Loot row (`20M` Twigs/Pebbles/Putty, `10M` Goo), primary `Attack` button, and secondary `Call for Help` button. Zero floating popovers ever obscure the radar.
  - **Phone (`390x844`):** Opens directly on the **`Attack (6)`** deck (each card full-width with `44px+` `Attack` and `Call for Help` buttons); switching to the **`Snowflake`** tab puts the `340x340px` interactive radar on top and pins the tapped yard's full card in a dedicated lower tray (`~260px`) underneath — zero overlap.
- **Co-op (Call for help & Friends' calls):**
  - **First-class visibility:** Whenever friends have active calls, a frosted-blue **SOS Banner** (`2 Friends called for help · Earn Shiny`) sits right at the top of the right column (desktop) or as a badged `Friends (2)` tab (phone). Each friend card shows avatar, yard, damage %, `+Shiny` reward, and `Help`.
  - On your own Open yard card, `Call for Help` toggles to `Help Requested` and pulses a cyan beacon on the Snowflake Radar.
- **Phone layout (`390x844`) concretely:**
  - Fixed header (`52px`, title + `X`) + compact Thaw Track (`36px`, current countdown + `14/43`).
  - `44px` 3-tab bar: **`Attack (6)`** | **`Snowflake`** | **`Friends (2)`**.
  - `Attack` tab: single-column scrollable card stack; partially damaged yards (`42%`) sort to the very top so returning players resume unfinished hits in 1 tap. Every button is `≥44px` tall.
- **Prototype vs. final art:** Prototype is 100% HTML/CSS + lightweight SVG radar + minimal Pixi Rift & banner. Final art adds Frostmaw fortress tier thumbnails for the cards, Krampus reward portrait, and animated Rift banner sprite.

### The Frozen Rift in the Yard
- **Shape & motion:** A **snowdrift breach flanked by a lean Frostmaw ice-spear war banner** planted just outside the north diamond fence (tying directly back to the shadowy watcher & Krampus raids in the 5-step story chain). The jagged frozen pennant flutters briskly in cold wind while cyan rift embers rise from the fissure beneath it.
- **Label & tap invitation:** Compact floating status pill beside the banner tip (`Wasteland · 6 open` or `Wasteland · SOS` in cyan when a friend calls for help), anchored clear of the top HUD and outer yard buildings.

### Classic Look
- Classic parchment window ([ctx-window-classic.png]) with red ribbon title; the left Snowflake Radar becomes a **classic hand-inked frost chart on aged vellum**, while the right Operations Deck reuses the exact warm-tan inset card style seen in `Coming Up` on the Classic Events window, paired with crisp green/crimson buttons. The Rift banner adopts thicker ink outlines and a crimson-and-ice Flash-style pennant.

### Risks
- **Weaker "grand event map" feel on first open:** Putting a card deck in the primary spotlight makes the Wasteland feel more like a quest log than an expedition across a snowflake fortress — especially on phones, where the snowflake is behind a second tab.
- **Small radar hit targets on `390x844`:** On the phone `Snowflake` tab, tapping individual inner-ring pips on a `340x340px` radar is cramped unless tapping zooms or snaps to the nearest arm/node.

---

## Ranking for a First-Time Player & Build Recommendation

### Ranking for a First-Time Player (Best → Weakest)
1. **Direction C — Six-Arm Frost Astrolabe**: Best balance of instant "aha!" comprehension and zero-squint clarity. A new player immediately sees the 6-arm snowflake leading to Krampus's Ice Throne, understands the 5-day calendar rings visually, and learns the feeder dependencies (`3 outer leaves → outer junction → 2 inner leaves → inner junction → Throne`) effortlessly inside Arm Focus on both desktop and phone.
2. **Direction A — Glacier War Table**: Immediately familiar to existing players (same mental model as `Events` and [InfernoMapScreen.ts]), with great desktop overview + fixed inspector rail, though denser at 43 nodes and forced onto a plain list on phones.
3. **Direction D — Frostmaw Operations Board**: Highest repeat-visit speed (especially for finishing a `42%` yard or answering Friends' SOS on mobile), but trades away the iconic map-first excitement for a first-time player.
4. **Direction B — World-Scale Frozen Frontier**: Highest visual spectacle and immersion, but weakest first-time clarity across 43 yards + calendar + feeder rules, and highest mobile tap-precision and engineering risk.

### Which to Build First — and Why
**Build Direction C (Six-Arm Frost Astrolabe) first**, borrowing **one small element from Direction D**: a compact `Next Open / Friends' SOS` quick-jump pill below the Overview compass.

Why C is the strongest first build:
- **Solves the 43-node phone geometry problem cleanly:** Fitting 43 nodes with `44px+` touch targets on a `390x844` phone screen is impossible in a flat radial map without tiny pins or abandoning the map altogether. C's 6-wedge Overview (`~120px` targets) → vertical 7-yard Arm Focus (`≥56px` targets) keeps the snowflake central on mobile *and* desktop with zero cramped tapping.
- **Makes feeder + calendar gating self-explanatory:** The biggest UX failure mode of this event is a player wondering *"Day 6 is here — why is this Junction still locked?"* Showing one arm's 7 nodes as a clean branching tree in Arm Focus makes feeder prerequisites visually impossible to misunderstand.
- **Fast, art-light prototype with seamless Modern + Classic parity:** Reuses the existing `Popup` chrome, CSS tokens, and exact 60°-symmetric inline SVG + a flat isometric Pixi Rift sigil (zero risk of covering north-edge yard buildings or colliding with the top HUD), while leaving clean slots to drop in painted Krampus/fortress art later.

*(Fallback note: if minimal new interaction code is prioritized over mobile snowflake UX, **Direction A** is the fastest direct extension of [InfernoMapScreen.ts]. Defer **Direction B** unless dedicated isometric snow-island art and a Pixi map-scene budget are approved.)*

---

## Hand-off Notes
- **Files changed:** None (advice only, no edits, no commands/builds run).
- **What the orchestrator should look closer at:**
  1. Confirm whether the north-edge camera scroll bound in the yard scene currently allows panning slightly past the north white fence so the Rift can sit comfortably below `--hud-height` on `390x844`.
  2. Decide whether players can have **one** active "Call for help" at a time or multiple concurrent calls across open yards (affects whether the Rift/HUD shows a single active call indicator or a count).
  3. Confirm whether arm names should be thematic Frostmaw sector names (e.g., *Rimehorn*, *Frostspire*) or simple compass/numbered labels (`Arm 1–6`) to keep localization/copy light.
