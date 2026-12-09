# Wasteland map round 2: UX critique + portal art direction, round 1, CODEX STAND-IN (neon quota)

Codex gpt-6.1-sol, read-only, given the overview sheets and portal crops (`.capture/codex-crit-r1/`). Verbatim.

**A is the strongest direction to develop.** It reveals the snowflake most clearly and fits the game’s existing window language. C is second; B’s larger viewport produces surprisingly little improvement in yard separation.

I reviewed all six pictures. The pixel sizes below are proposed implementation targets; screenshots don’t reveal invisible hitboxes or prove whether clipped content can scroll.

**1. Map critique**

The owner’s complaint is partly resolved: all three now show six arms. The remaining problem is distinguishing the individual yards around junctions, especially near the centre and on phones. More canvas alone won’t fix that.

| Viewport | A — Shattered Seal | B — Frostmaw Expanse | C — Six Broken Marches |
|---|---|---|---|
| **1280×720** | Strong snowflake silhouette; individual inner nodes still busy. | Clear silhouette, but the status pill crowds the north tip. | Clear silhouette; target list competes strongly for attention. |
| **1920×1080** | Best overall presentation. Good separation between map and supporting information. | Plenty of space, but much of the additional width becomes margin. | Readable, though the long orange-button column becomes a second focal point. |
| **1024×768** | Pattern survives well; stage labels and legend become demanding. | Good overall contrast; rail consumes space without making map selection much easier. | Pattern survives; friends, selection and targets overload the rail. |
| **390×844** | Recognisable snowflake, crowded yard selection and very compressed stage labels. | Excess vertical space around a width-constrained snowflake; selecting a yard changes the composition substantially. | Recognisable pattern, but map, friends and targets form a crowded vertical stack. |
| **844×390** | Pattern survives; supporting content is visibly cut off. | Compact snowflake in a broad field; picked-yard actions are clipped. | Pattern survives; rail content is clipped, including the friends section in the throne state. |

Across all three, I would address these shared issues first:

- **High — Make selection reliable.** The visible zoom controls, card close buttons and several other controls appear smaller than 44px. Give every button a **44×44 CSS px minimum target**, preferably 48px on phones. Yard markers need equally deliberate hit areas. “Pick the nearest yard” must have a distance limit: tapping empty water should not select something far away. Where 44px yard targets overlap, zoom into the branch or offer a local choice.
- **High — Preserve orientation when picking a yard.** In the portrait frames, opening different cards changes the map’s available height and apparent framing. Keep the current zoom and position wherever possible; pan only enough to reveal the selected yard. Give that yard a **3px contrasting selection outline** and show its name beside it. The current selected outline is too subtle to connect “Drift 6” in the card with its map location.
- **Medium — Explain the throne highlights.** Picking the Ice Throne produces yellow dotted highlights around nearby junctions. A newcomer could read these as available attacks or multiple selections. If they represent prerequisites, say **“Clear these six Keeps to unlock the Ice Throne”**, and give the throne its own unmistakable selected treatment.
- **Medium — Simplify the information language.** Keep the status shape, colour and sign, but reduce the visual weight of the red/green kind rims. Red around a teal tick can suggest a problem; green junctions can suggest friendly territory. Use size and a quieter structural rim for kind.
- **Medium — Improve small text and ambiguous copy.** Target **16px body text on phones, 14px minimum supporting text**, and 4.5:1 contrast for normal text. Replace “42% of 90% to clear” with **“Damage: 42% · Clears at 90%.”** Replace “Opens soon” beside a nearly two-day wait with the actual countdown. Explain what “30M each” rewards.
- **Medium — Keep zoom useful.** The zoomed states make names visible, but enlarge the ice geometry into dominant bands while other arms leave the viewport. Use a useful first zoom step around **1.4–1.6×**, retain a clear Fit button, and keep labels at a readable screen size instead of scaling them indefinitely with the map.

**A — The Shattered Seal**

This most convincingly looks like a frozen artefact inside a Backyard Monsters window. The pale ice against dark water gives the snowflake a strong outline without requiring the icons to define it.

- **High — Landscape-phone content does not fit.** At **844×390**, the default friends card runs below the visible rail, and the damaged-yard state cuts off the lower controls. Keep the title and window close fixed, as they already appear to be, and add a **sticky 44px action row** inside the rail. Scroll supporting information independently. The player must reach Attack and the calling control without scrolling the entire window.
- **High — Portrait stage navigation is overcompressed.** At **390×844**, five stage boxes produce tiny, wrapped labels before the player even reaches the map. Replace them with one **44px-high current-stage summary**, such as “Inner junctions unlock in 21h 52m,” with an expandable stage schedule. Preserve the full five-stage strip on desktop.
- **Medium — Inner junctions still cluster.** At **1280×720 and iPad**, green diamonds, adjacent locks and faceted ice intersections compete around the centre. Move the inner Keeps outward roughly **15–20%**, then stagger nearby leaves farther along their branches. Aim for **48–56px between selectable centres** where the viewport permits it. Do not solve this by shrinking the markers.
- **Medium — Reading order starts with the schedule instead of the task.** The top strip is prominent; “Clear the Ice Throne…” sits in the rail. Establish the goal first: a short objective beneath the title, then map, then selection. The desktop rail is otherwise pleasantly restrained.
- **Low — Decorative facets imply extra connections.** In the zoomed state, overlapping triangular cuts can look like additional paths. Reduce internal facet lines by about **one-third**, retaining the outer silhouette and major crystal planes.

**First-time misread:** the ice appears to be a traversable route network, but the relationship between open leaves, locked leaves, Keeps and the throne is not explained. One brief instruction about progression would help more than another legend symbol.

**B — Frostmaw Expanse**

The full-screen approach offers room for exploration, and the phone Targets/Friends dock is a useful interaction direction. However, its space is not yet working hard enough.

- **High — Full screen has not meaningfully spread the problem areas.** At **1920×1080**, the snowflake gains relatively little useful separation compared with A. At **390×844**, its width limits its size while large pale areas remain above and below. At **844×390**, it becomes a compact group within a broad field. Expand the actual node layout: move junctions outward **15–20%** and open the leaf fans **20–25%** before adjusting camera fit.
- **High — The damaged-yard action is clipped in landscape.** At **844×390**, the selected card’s Attack area reaches below the visible content boundary. Use a compact card with a **fixed 44px action row**; let loot and explanatory copy scroll above it. Keep the mobile Targets/Friends dock fixed separately.
- **Medium — The progress pill occupies the north arm’s space.** Across the desktop and tablet overviews, the top terminal and the pill are too close. Put progress in a reserved strip outside the map, or provide at least **24px clearance** between its edge and every yard target.
- **Medium — The terrain reads as roads.** The zoomed view’s dark central strips and bright parallel edges resemble highways or ski trails more than frost ridges. Replace the continuous dark medians with broad, irregular ice masses. Keep a lighter, simpler route indication if routes are mechanically necessary.
- **Medium — The targets rail dominates the overview.** A repeated stack of bright orange Attack buttons pulls attention away from the snowflake, particularly at **1920×1080**. Make rows selectable, with one primary Attack action for the selected target. Order targets by a clearly stated rule.
- **Low — The pale field lacks geographic structure.** The light background gives good contrast to the dark branches, but currently feels like an empty diagram canvas. A few subdued snow shelves could establish place without adding icon-level detail.

**First-time misread:** the dark spokes suggest travel lanes, while the side list suggests that map position is irrelevant. Decide how much spatial strategy the map actually communicates and make the visual hierarchy support that.

**C — Six Broken Marches**

The rounded white branches are easy to distinguish against dark water. This is a useful practical layout, but the promised six territories are not yet convincing.

- **High — Too many systems share the right rail.** At **1280×720 and iPad**, friends, the picked yard and ready targets displace one another. At **390×844**, they become a long stack; at **844×390**, the throne state shows a partially clipped friends card above the selection. Put the **selected yard first**, then switch between Targets and Friends. Preserve or reset each panel’s scroll position deliberately.
- **High — Landscape actions need guaranteed access.** The selected-yard card reaches the lower boundary at **844×390**, leaving secondary controls out of view. Apply the same fixed **44px action row** as A and B.
- **Medium — The overview returns to the owner’s “clumped” concern.** The thick rounded branches carry several small symbols close together around the central hub. Spread inner nodes **15–20% farther from the throne**, narrow connecting necks, and open more dark water between neighbouring territories.
- **Medium — “Six territories, I–VI” is not apparent.** I cannot discern the territorial numerals in these sheets. The design currently reads as six rounded branches. Give each territory a broader glacier mass and place a restrained **24–32px numeral** in an empty area. The numerals should orient the player, not become six more badges.
- **Medium — The target list weakens map orientation.** Repeated orange actions are prominent at both desktop sizes, while the selected map yard remains subtle. Selecting or focusing a list row should visibly identify its corresponding yard; reveal the selected name on the map.
- **Low — The rounded ends weaken the glacier identity.** Especially when zoomed, they resemble capsules or diagram connectors. Introduce a few broad angular breaks and chipped ends. Avoid adding fine cracks that disappear at overview scale.

**First-time misread:** the broad white branches may look like selectable territories rather than surfaces containing individual yards. Make the yard markers clearly interactive and the surrounding ice clearly background.

All three retain the game’s recognisable title plaque, bone-and-metal frame and close control. **A integrates that framing most naturally.** C also fits, though its interior needs stronger art direction. B’s full-screen frame is consistent enough, but its pale road-like interior feels furthest from the surrounding game.

**2. Ranking for the owner**

1. **A — Shattered Seal.** Best immediate snowflake recognition, strongest frozen identity, and least competition from repeated actions. Fix phone layouts and inner-node spacing before another presentation.
2. **C — Six Broken Marches.** Clear silhouette and useful target access. It needs a disciplined rail and actual territorial separation.
3. **B — Frostmaw Expanse.** Keep its mobile dock idea. The current full-screen treatment adds empty space more successfully than it separates yards, and the ridge artwork needs reconsideration.

I would show the owner **A as the recommendation**, with its improved overview first. The opening comparison should demonstrate that the six arms and individual yards are distinguishable before showing cards and zoom.

**3. Portal art direction**

The wide yard is the decisive reference. Take A occupies roughly **220×170 screenshot pixels** there; the large paintings conceal many problems that appear at that size. Also review around **110×85** for smaller presentation.

Normalize the four takes by **ground footprint**, not by canvas dimensions or the height of their tallest crystal.

**A — Ram-Skull Glacier Bastion**

- **Modern:** Strongest overall. The curled horns, compact masonry and three large blue crystals survive reduction. The entrance remains visible in the wide yard, and the ram silhouette distinguishes it from Inferno. The skull eyes, horn cavities and doorway do compete as dark holes; make the entrance the dominant dark opening.
- **Classic:** The muted palette helps, but the bone modelling, smooth horn shading, fine cracks and pristine snow still look like modern painted art. Reducing saturation has not produced a dusty Flash asset.
- **Exact fix:** Remove roughly **half the fine bone cracks**, group stonework into fewer broad value shapes, warm and darken the ivory, and limit the brightest cyan to the doorway and one crystal edge. Flatten the Classic shading into roughly **three main value bands per material**.
- **Verdict:** Modern is ready to show as a direction. Classic needs a dedicated paint pass.

**B — The Mammoth’s Broken Jaw**

- **Modern:** Distinctive mammoth identity and a generous cave opening. However, the tusks consume much of the footprint, making the entrance smaller when normalized against the other takes. Rope, hide, straps and skull plates become a noisy roof.
- **Classic:** Muting it makes those overlapping brown and ivory forms merge further. The fine stitching and rounded tusk rendering remain too polished.
- **Exact fix:** Bring the tusks inward to reduce total width by **20–25%**; enlarge the opening approximately **20%**; remove about half the roof stitching and rope crossings. Give one tusk or jaw edge an unmistakable break—the current silhouette does not communicate “broken.”
- **Verdict:** Needs a silhouette revision before another owner presentation at game scale.

**C — Frostmaw Siege Lodge**

- **Modern:** Strong triangular silhouette, good timber structure and appealing warm/cold contrast. But the first read is **a lodge or monster housing building**. The small blue opening is subordinate to the roof, skull and fur curtains.
- **Classic:** Its earthy materials offer a promising palette, but the fur strands, wood grain and smooth bone shading still exceed the graphic simplicity needed. At small size, these become brown texture rather than structure.
- **Exact fix:** Enlarge the doorway **25–30%**, pull the hide curtains outward, and remove roughly **half the visible fur and stitching detail**. Reduce roof plank divisions and strengthen the uninterrupted dark opening. Keep the skull as a lintel rather than the main subject.
- **Verdict:** Needs a portal-read revision before presentation. Otherwise it risks being selected as an attractive building that does not communicate its function.

**D — Black-Ice Burial Cairn**

- **Modern:** Best literal “monster-mouth portal.” The broad skull and two large upper fangs frame a clear entrance; stepped ice behind it gives a useful secondary silhouette. Small teeth, stakes and bone fragments crowd the threshold.
- **Classic:** Potentially strong because of its broad masses, but the creamy skull highlights and highly modelled bone remain too clean. Its skull-and-rock construction also sits closest to the Inferno Cavern concept.
- **Exact fix:** Remove approximately **half the small teeth and foreground stakes**, retain the two hero fangs, and open the visible entrance about **15%**. Darken the bone midtones and emphasize the stepped black ice to establish its own identity.
- **Verdict:** Modern can be shown after cleanup. Classic needs the same substantial simplification as A.

**No current Classic take is ready to be presented as a finished 2009-style match.** The Classic sheets use noisier grass and quieter colour, but the buildings retain modern material rendering. Match the dusty direction through broader painted shapes, restrained highlights, fewer hairline details and a compact painted ground shadow. Avoid using blur or added grain as the main conversion.

For Modern, retain the cleaner colour separation but reduce the broad soft ground ovals, particularly under B. Bone should stay warm and slightly darker than the cold snow so those materials remain distinct at game size.

**My bet is that the owner picks A, with D the runner-up.** A offers the clearest combination of recognisable silhouette, frozen identity and manageable footprint. Its position in the wide yard works: it has breathing room from the Trojan horse and balances the Inferno entrance across the yard. Make the whole structure tappable, and attach a hover/focus label directly to it; the large “Frozen Wasteland” pill can otherwise read as a location heading rather than an entrance label.