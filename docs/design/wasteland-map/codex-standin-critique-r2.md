# Wasteland map round 2: UX critique + portal art direction, round 2 (last), CODEX STAND-IN (neon quota)

Codex gpt-6.1-sol, read-only, given the r2b sheets (`.capture/codex-crit-r2/`). Verbatim.

**A is the final recommendation.** The spacing and selection changes have helped. After reviewing all nine pictures, the remaining work is mostly compact-screen layout; B still has a significant overlap bug. Findings below apply to both skins unless specified. Pixel values are proposed targets.

**A — The Shattered Seal**

- **HIGH: None.** Desktop and iPad have no major remaining layout issues.
- **MEDIUM — Phone landscape, damaged yard picked:** Attack remains prominent, but “Stop calling” loses its distinct button treatment and runs into the explanatory copy. Reserve a separate action area: two 44 px buttons, stacked when necessary, with an 8 px gap. Scroll the card body above it.
- **MEDIUM — Phone landscape, Ice Throne picked:** The prerequisites disappear below the card’s visible area while loot occupies several lines. Put **“Requires: Keep 1–6” above Loot**, with the six actual names available immediately. Put the countdown below the title so “Ice Throne” can occupy one line.
- **MEDIUM — Phone portrait:** The map changes height between the overview, damaged-yard and throne states, moving the targets during selection. Keep a stable map viewport across those states; let the details scroll.
- **LOW — Desktop day chips:** Give the current stage one clear emphasis. The similar yellow outlines across several chips compete with the objective.
- **LOW — Phone map:** The selected plate crowds the upper-right controls. Keep labels at least 8 px outside the controls’ hit areas; flip the plate left when needed.

**B — Frostmaw Expanse**

- **HIGH — Phone landscape, damaged yard picked:** The sticky actions overlap the damage information; “Stop calling” and the progress area visibly collide. Give actions their own layout space, outside the scrolling body. No text or progress bar should pass beneath either button.
- **MEDIUM — Phone landscape, overview and selected states:** Fitting the entire snowflake into the shallow map compresses the nodes into a small central cluster despite the wide canvas. Start approximately **1.4–1.6× larger**, allow panning, and retain Fit as an explicit option. Keep node symbols around **20–24 px visually** at the initial view.
- **MEDIUM — Phone portrait:** Opening a card shrinks and relocates the map substantially. Preserve the map’s scale and centre when selecting; reveal details in a bounded lower panel.
- **MEDIUM — Both desktop sizes and iPad:** The pale ice masses still merge with the pale background. Darken the background roughly **15–20%**, leaving the ice light. The branching white edges still suggest a transport diagram at overview scale; vary the outer ice silhouette more than the interior edges.
- **MEDIUM — Ice Throne, especially landscape:** Apply A’s prerequisite-first card hierarchy.
- **LOW — Desktop 1920:** The rail is dense relative to the expansive map. Increase row spacing before adding further ornament.

**C — Six Broken Marches**

- **HIGH: None.**
- **MEDIUM — Phone landscape, damaged yard picked:** As in A, restore a distinct, reachable Stop calling button and separate the action area from the damage copy.
- **MEDIUM — Overview, especially phone portrait:** The squared islands are clearer shapes, but the gaps make the route toward the throne harder to follow. Preserve the broken land and strengthen the connecting routes: roughly **2 px at overview scale**, with enough contrast to survive reduction. The zoomed view already communicates this better.
- **MEDIUM — Ice Throne, phone landscape:** Required keeps fall below the visible card. Put those names before the reward description.
- **LOW — Arm numerals:** The larger numerals still recede into the dark background. Increase contrast and give them a consistent position beyond each arm’s tip.
- **LOW — Selected state, desktop/iPad:** The picked card pushes most of the Ready list away. Keeping one complete list row visible would make the selection-only list behaviour easier to discover.

**Final ranking for the owner**

1. **A — Best overall:** strongest snowflake identity, clearest inward progression, and the most convincing fit with the existing game.
2. **C — Strong runner-up:** useful target browsing and distinctive broken terrain; connections need more clarity at overview scale.
3. **B — Third:** appealing frozen atmosphere, but weaker contrast and the largest compromises on phones.

**Portal verdicts**

A is the only take shown in the whole-yard view; the other game-size verdicts are inferred from their silhouettes when reduced to that footprint.

| Take | Modern | Classic |
|---|---|---|
| **A — Ram-Skull Glacier Bastion** | **Ready to show.** Horns, crystals and blue entrance remain distinct in the wide yard. | **Ready to show.** Broad shading and darker bone suit the older assets well. |
| **B — The Mammoth’s Broken Jaw** | **Ready to show.** Strong opening and memorable asymmetry. The broken stump could use a lighter, sharper bone fracture so it reads less like timber. | **Ready to show.** The simplified treatment holds together; preserve the dark opening against the large bone mass. |
| **C — Frostmaw Siege Gate** | **Needs a silhouette adjustment.** Reduce roof depth about **15–20%** and increase the visible opening about **15%**; the roof currently wins over the portal. | **Needs the same adjustment.** Its broad treatment works, but at game size it reads most readily as a snow-covered building. |
| **D — Black-Ice Burial Cairn** | **Ready to show.** Strong skull entrance. Dim secondary ice cracks about **20%** so the mouth remains the focal point. | **Ready to show.** Particularly successful broad value shapes; the skull and black-ice mound separate cleanly. |

**Expected owner pick: A**, with D the strongest alternative. A also pairs best with map A.

One shared presentation fix: in `portal-wide`, the floating label is roughly **1.8× the portal’s width** and dominates it. Reduce it toward **1.1–1.2×**, with a quieter cyan outline. The portal itself already attracts attention.