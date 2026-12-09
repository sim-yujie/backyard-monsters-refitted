# Wasteland map room round 4: the Glacier Diorama finished, CODEX STAND-IN critique (neon quota)

Codex gpt-6.2-sol through foreman (read-only, contract `.capture/crit-r4/contract-<n>.md`, not committed), labelled
"Codex stand-in for neon": neon's quota is out until ~13 Dec. It was given full uncropped screens of the room in
Modern and Classic at desktop 1280/1366/1920, iPad 1024x768 and 768x1024, phone 390x844 and 844x390 (3x), the yard
before it (the Frostmaw portal) and the real Map Room 2 for consistency. Its answers, verbatim, then what was fixed.

## Round 1

**Verdict — almost.** The glacier, camps, and Frostmaw portal look like finished game assets. The remaining issues are reading camp states and reliably selecting a yard on touchscreens.

### HIGH

- **Camp states and the first move · Both looks, especially phones.** At phone overview, padlocks and hourglasses disappear from view. A first-time player can mistake a dark camp for a cleared one, read the countdown as a reason to wait, or miss that the horn-marked Drift 6 is still attackable. Give locks, timers, and cleared camps distinct, high-contrast silhouettes at overview scale. Keep swords visible on attackable camps with an active help call and add the horn as a secondary marker. Use Map Room 2’s compact **Key** pattern and put “Attack a marked camp” beside the phone’s clear count.
- **Tap targets · Both looks, both phone orientations.** The visible camp badges are roughly 20–23 px, several neighboring camp centers sit about 40 px apart, and the card’s close icon looks about 38 px across. Actual hit areas are unverified. Give each camp one target spanning its clearing, building, and badge. Verify distinct 44 × 44 px targets for camps, close, and each zoom button. Where camps are too close to achieve that, let the first tap zoom into the arm for precise selection.
- **Card covers the selected yard · Both looks, landscape phone and portrait iPad.** On the landscape phone, the card hides Drift 6 and its selection label. On portrait iPad, the card overlaps the progress header and shifts the Throne partly offscreen. Lay the landscape card out beside a map area that keeps the selected camp and its connecting road visible. On portrait iPad, start the panel below the actual header and limit the camera shift. The captured actions fit without scrolling. Landscape drops the help reward line, which could fit as “Friend earns 5 Shiny” with tighter spacing above the status chip.

### MEDIUM

- **Progress and card hierarchy · Both looks, desktop and iPad.** “Outer leaves” and “inner junctions” sound like internal map terms, while repeated countdowns and equally bold chips make the header feel like a debug panel. Use the camp names players see when zoomed in, such as “Drifts 8/18” and “Keeps in 22h,” and show the next unlock once. On cards, replace the tiny Danger skull with a legible icon and rating, group loot into resource icons with amounts, and give “Stop calling” a themed secondary button treatment so it reads as actionable.
- **Zoom framing · Both looks at 1280 desktop, Modern portrait phone.** Roads stay readable around the smaller forts. The bottom controls still cover camp names on desktop and sit over the Throne on phone while open water fills the upper screen. Center zoom on the tapped arm or camp within the space between the HUD bars and keep its label clear of the controls.

### LOW

- **Window finish · Modern and Classic.** Modern’s riveted frame and yellow nameplate match the yard and Map Room 2. Classic’s muted terrain and parchment card have their own identity, though the repeated vertical seams in its brown header show at phone and iPad sizes. Use a continuous wood texture and give the − and + buttons a visible division in both looks.

**Phone upright** — Yes, in both looks. The six arms read immediately.  
**Phone sideways** — Yes, in the Modern overview, though the top arm crowds the header and the camps read as tighter clusters.  
**iPad upright** — Yes, in the Modern overview. The Throne and all six arms read clearly.

Reviewed all 23 original-size captures. The 44 px hit areas and first-entry behavior remain open for verification.

### Fixed after round 1

- Camp states: every camp now carries its status badge (swords, lock, hourglass, a green cleared flag); a called
  camp keeps its swords with the horn beside them; far out the non-action badges shrink instead of hiding. A key to
  the badges sits under the top bar (as Map Room 2 keys its marks), except on a phone on its side.
- Tap targets: two camps closer than a finger (44 px) with the tap between them zoom in on them first instead of
  guessing. Zoom buttons stay 44 x 44, now with a divider.
- The card no longer covers its yard: the world reaches a painting's width past each edge, so the camera can slide
  the tapped camp clear of the card on every screen (it could not on a phone on its side). The card starts below the
  top bar however many lines that takes (iPad upright). On a phone on its side the card takes the right column and
  the zoom and Friends step left of it; its reward line is back, shorter.
- Words: the rings are named by their camps (Drifts, Gates, Hollows, Keeps, Ice Throne), the next ring's countdown
  shows once (on its chip where chips show), Danger is bigger red skulls, Loot is resource icons with amounts.
- The first look keeps 12 px clear under the top bar (the north arm crowded it on a phone on its side).

## Round 2

**Round 1 fixes.** Drift 6 stays visible beside or above its card in every capture, and the landscape phone’s zoom and Friends controls clear the card. The cards fit without scrolling. The camp names replace the internal ring terms, the Keeps countdown appears once, the loot icons match the yard HUD, and the zoom buttons have a divider. The called camp keeps its swords alongside the horn. Locks, hourglasses, and cleared flags are now visible at overview, though some are still hard to identify.

### HIGH

- **Phone overview, both looks.** Locks and hourglasses shrink to roughly 10 CSS px and read as similar blue dots. On landscape there’s no key, so a first-time player can mistake a timed Keep for one that needs another victory. Give the lock and hourglass distinct, high-contrast silhouettes at their smallest size. Add a 44 px **Key** button on landscape, following Map Room 2, with short labels such as “Clear nearby yards” and “Opens later.”
- **Phone touch targets, both looks.** Several neighboring yards are visibly less than 44 CSS px apart, and the card’s close button is about 38 px across. Screenshots can’t verify hit areas or the new tap-to-zoom behavior. Give Close a 44 × 44 CSS px hit area, let the building, badge, and name select the same yard, and make an ambiguous tap frame both candidates with enough separation for a reliable second tap.

### MEDIUM

- **Camera framing, both looks.** The Modern landscape phone header clips the northern cleared flag at opening, and the Modern 1280/1366 desktop views cut off the southern ice rim. On upright iPad, opening the card cuts the Ice Throne in half and leaves a large expanse of sea below the card. Zoomed desktop and phone views put inward routes or labels under the bottom controls. Fit the overview between the HUD and footer, and frame card and zoom states to retain the selected yard and its route inward. On upright iPad, try docking the card lower to keep the Throne in view.
- **First-time reading order, both phone orientations and looks.** The header leads with when Keeps open and drops the wide-screen instruction to clear inward. A new player could read the timer as a reason to wait even though red swords are already available. Give the phone a short “Attack camps. Clear inward.” cue, and keep the timer visually secondary. In portrait, shorten the legend so “Called” has company on its row.
- **Card readability, both looks.** The red Danger skull is still a tiny outline, especially on Modern slate, and one skull gives a newcomer no sense of the scale. Use a larger filled skull and a compact rating such as “1/5.” The phone cards also drop “Damage stays.” Fold that rule into the existing line as “42% damage saved · Clears at 90%.”

### LOW

- **Finish and consistency.** The glacier looks like a shipped game asset. Modern’s riveted frame and gold plates fit the yard and Map Room 2, and Classic’s darker ice and parchment give it a distinct identity. The one element that still feels like a debug panel is the dense desktop header in both looks. Give the progress chips and key more breathing room inside the existing skins. The Classic wood seams are still visible and belong to the shared skin.

**Phone upright:** Yes, in both looks. The six arms read immediately.  
**Phone on its side:** Yes, in the Modern opening shot, though the header trims the top flag.  
**iPad upright:** Yes, clearly in the Modern opening shot. Both looks lose the full silhouette with the card open.

**Verdict: Almost.** The art is ready. Phone badge legibility and reliable 44 px targeting are the remaining ship gates.

### Fixed after round 2

- Phone badges: a badge is never drawn under 17 px (swords 24 px) however far out; the hourglass is greyed so it
  never reads as the blue lock. A phone on its side gets the key down its left edge, where the sea is.
- Touch: a tap on a camp's badge picks that camp too; an ambiguous tap still zooms in on both first.
- Framing: the first look keeps the north arm's camps (drawn bigger than the painting's when far out) and their
  badges clear of the top bar, and keeps the island's south ice rim. The camera moves a tapped camp out from under
  its card the shorter way (up or aside), only towards open space. On an upright iPad the card sits low on the
  right, above the zoom and Friends, so the Ice Throne stays in sight.
- Reading order: phones lead with "Attack (swords) camps, clear inward"; the next ring's timer is quieter, on its
  own smaller line on an upright phone.
- Card: Danger is filled red skulls with a rating ("1/5"); the damage line says "42% damage saved · clears at 90%".
- Header: more room between the rows and the key's items.

## Round 3 (the last)

### HIGH

- **Phone landscape, Modern and Classic — crowded camp targets.** The lower-right sword badges sit roughly 20 CSS px apart vertically. A first-time player can see where to attack and still struggle to tell which badge belongs to which camp. Use more of the available landscape space and give each camp a 44 × 44 CSS px hit area covering its building, badge, and visible name. Where targets overlap, make the reported zoom fallback reveal both camps with distinct highlights. The captures show the crowding. The hit areas and fallback still need an on-device check.

### MEDIUM

- **Phone landscape, both looks, and iPad landscape, Modern — selection obscures map information.** On the phone, a neighboring sword covers the end of the selected “Drift 6” label, and the Ice Throne plaque hides part of an hourglass. On iPad, opening the card pushes attackable camps through the left edge. Anchor the selected label to a highlighted camp base, give labels and badges separate space, and pull the camera back slightly when a side card would push other attackable camps offscreen.
- **Phone overview, both looks — the key explains the symbols more clearly than the unlock rules.** The blue lock and grey hourglass now look distinct. “Locked” and “Later” still leave a new player guessing which camps require a win and which require waiting. Use “Clear prior yards” and “Timed,” and name the specific prerequisite or opening time on the camp card.

### LOW

- **1280 and 1366 desktop overviews, Modern and Classic where captured — the south cliff still runs into the bottom edge.** All camps are visible. Leave a narrow strip of water below the cliff so the island reads as a complete silhouette.
- **Desktop cards, both looks — small secondary text.** The loot figures and saved-damage line are legible at full size, though the heavy type gets cramped around 13 px. Use 14 px for those values and give the Classic skull a stronger fill. The numeric `1/5` already makes the danger scale clear.

The round-two fixes that hold up are the larger, more distinct phone badges, the landscape key, the clear north flags, and the quieter countdown behind the attack instruction. The upright iPad card leaves the Throne and bottom controls visible. Every captured card fits without scrolling, the reported 44 px close target looks proportionate, and the saved damage and clear threshold are explicit.

The diorama reads as a shipped game asset. Modern’s riveted panels and resource icons carry through from the yard and Map Room 2. Classic’s grainier glacier and parchment give it a coherent identity of its own. Neither reads as a doodle or a debug panel.

**Phone upright** — Yes. The six arms and central Throne read at a glance in both looks.  
**Phone landscape** — Borderline. The outline is recognizable, with badge clusters drawing the eye before the six arms.  
**iPad upright** — Yes. The arm spacing and roads make this the clearest overview.

**Verdict — Almost.** Landscape camp selection is the remaining ship gate.

### Fixed after round 3

- Phone on its side: the top bar moves to the top left corner, where the snowflake leaves sea, so the snowflake
  takes the screen's height; the key sits under it; the card takes the whole right column. The badges stay
  crowded there (see "still rough").
- The picked yard's name stands over its neighbours' badges; the Ice Throne's plate under them.
- The key says "Clear prior yards" and "Timed" (the card already names the yards a locked one needs, and when a
  timed one opens).
- When the card moves a camp aside at the first look, the camera steps back a little about it, so the far side's
  camps stay on the screen (iPad on its side).
- Desktop: a strip of sea below the south cliff. The card's figures 14 px on desktops and iPads; the Classic
  skulls a stronger fill.

### Still rough after three rounds

- Phone on its side: 43 camps in a snowflake about 280 px tall; the open camps' swords crowd each other. A tap
  between two close camps zooms in first (the fallback), but the overview is busy. Not verified on a real device.
