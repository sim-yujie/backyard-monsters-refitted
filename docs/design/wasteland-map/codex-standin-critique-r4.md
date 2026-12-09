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
