# In-Game Chat Overhaul — Round 2 (Real HUD & Modern / Classic)

Three distinct, clickable, zero-dependency HTML/CSS/JS chat overhauls designed directly on top of the real game's HUD (`../../today/hud--<size>--<look>.jpg`) across all 5 screen sizes and both **Modern** and **Classic** looks.

## How to Open & Test

Serve `proto-chat-neon/` from any static server (e.g. `python3 -m http.server`) and open:

- `ticker-dock/index.html` — **Direction 1: Bottom Corridor & Live Ticker**
- `side-rail/index.html` — **Direction 2: Left Command Drawer & Room Rail**
- `clean-ledger/index.html` — **Direction 3: Right-Flank Ledger & Translucent Orb**

Supported URL parameters:
- `?look=modern` (default) or `?look=classic`
- `?state=open` (default), `?state=collapsed`, or `?state=full` (phone full screen)
- `?room=global` (default), `?room=country`, `?room=alliance`, or `?room=inferno`

---

## 1. Critique of Today's Chat (Ranked Worst-First)

After inspecting all 40 real-game screenshots in `proto-chat-neon/today/`, here is why today's chat feels horrendous, ranked by severity:

1. **Catastrophic space waste & tiny message viewport (1–5 messages visible; 1 message on sideways phones)**
   - *Evidence*: `today--phone-side--modern--open.png`, `today--phone-side--classic--open-gm.png`, `today--phone--modern--open.png`, `today--pc-big--modern--open.png`.
   - On sideways phones (`844×390`), today's panel is `353×246px`, and its bloated frame/header/tabs/notice/composer burn ~180px — leaving ~65px of scroll area, literally **1 full message** (`[49] Skreech`). In `today--phone-side--modern--open-gm.png`, even `GM_Gorgon`'s single 3-line event notice is sliced off mid-sentence.
   - On upright phones (`390×844`), only **3–4 messages** fit inside a `359×399px` box, with **no full-screen chat option** at all.
   - On `1920×1080` (`today--pc-big--modern--open.png`), chat stays locked to a hardcoded **`353×435px` postage stamp** (`7.4%` of the screen), showing only **5 messages** while ~380px of empty grass sits idle between chat and the `1/12` widget.

2. **Direct collisions with critical game HUD buttons**
   - *Evidence*: `today--phone-side--modern--open.png`, `today--phone-side--classic--open.png`, `today--phone--modern--open.png`, `today--phone--classic--open.png`.
   - On sideways phones (`844×390`), opening chat (`x=27..380, y=129..375`) **completely buries** the bottom-left `1/12` building carousel, `Map`, and `Friends` dock buttons.
   - On upright phones (`390×844`), the chat panel (`y=177..576`) clips directly over the bottom of the top-right `Events` button plaque (`y=178..202`).

3. **Wall-of-bold clutter, zero scannability, invisible `@mentions`, and no room for Titles**
   - *Evidence*: `today--phone--modern--open.png`, `today--ipad--classic--open.png`, `today--pc--modern--open.png`.
   - Every message smashes a tiny portrait, `[level] Name:`, and body text into one heavy bold slab with zero row striping, no visual breathing room, and identical weight between metadata and content.
   - Direct `@yardtester` mentions (`[82] Cinderhorn: Hey @yardtester...` in `today--phone--modern--open.png` and `today--ipad--classic--open.png`) have **zero highlight** and vanish into noise.
   - Dropping new earned player titles (`Wave Breaker`, `Pumpkin King`, `Krallen Keeper`) or alliance tags into this undifferentiated line would force extra wraps and collapse upright phone visibility down to ~2 messages.

4. **Permanent chrome bloat steals ~35% of panel height — with zero unread badges**
   - *Evidence*: `today--pc--modern--open.png`, `today--ipad--classic--open.png`, `today--phone-side--modern--open.png`.
   - A full row is wasted on a boxed `• World chat ×` pill, another row on loose room tabs, and a permanently pinned 2-line grey English-only notice (`~44px`) that never dismisses and even truncates on sideways phones (`Use your country ch...`) while still eating half a message slot.
   - None of the room tabs display unread counts, so players miss Alliance war calls or Country chatter unless they manually click through every tab.

5. **GM and Mod announcements blend straight into ordinary player chatter**
   - *Evidence*: `today--phone--modern--open-gm.png`, `today--pc-big--classic--open-gm.png`, `today--ipad--modern--open.png`.
   - In `today--phone--modern--open-gm.png` and `today--pc-big--classic--open-gm.png`, `[80] GM_Gorgon` and `[63] Mod_Thistle` render in the exact same orange text and plain row styling as normal players (`[79] Vexilla`, `[28] BrambleSnap`). Official event warnings are completely missable.

6. **Unreadable collapsed overlay and muddy cross-theme contrast**
   - *Evidence*: `today--ipad--modern--collapsed.png`, `today--pc--classic--collapsed.png`, `today--phone--modern--collapsed.png`, `today--phone-side--modern--collapsed.png`.
   - On iPad/PC collapsed, naked white text floats over high-contrast black walls and yellow towers with no scrim or container, making lines hard to read while visually littering the yard.
   - On phones collapsed, a single clipped line floats detached below the `Chat` button across the full width of the yard. Meanwhile, Modern's dark-grey composer placeholder (`Say something to the world...`) has weak contrast against its dark slate input field, and Classic's active `Global` tab barely separates from the cream background.

---

## 2. Fitting the Real HUD & Matching Both Game Looks

### Measured HUD Safe Zones (Zero-Overlap Targets)

| Screen Size | Occupied HUD Elements to Avoid | Verified Clean Safe Zones Used |
|---|---|---|
| **Phone Upright (`390×844`)** | Top resource/player bars (`y=0..112`), `?`+hourglass (`x=10..102, y=122..170`), `Tribe editor` (`y=135..170`), `Events` (`x=308..380, y=122..202`), `More`+`Collect all` (`y=610..718`), `1/12` (`y=674..728`), bottom dock (`y=728..838`) | Middle band `x=8..382, y=206..606` (`374×400px`); upper-left collapsed strip `x=8..300, y=174..220`; right-edge collapsed orb under `Events` at `y=208` |
| **Phone Sideways (`844×390`)** | Top bar (`y=12..68`), player card (`x=668..832`), `?`+hourglass (`x=18..112, y=78..122`), `Events` (`x=220..302, y=70..146`), `Tribe editor` (`x=636..760, y=90..124`), right zoom rail (`x=772..832, y=78..264`), `1/12`+`Map`+`Friends` (`x=12..192, y=230..384`), `Collect all`..`Build` (`x=414..832, y=268..384`) | Center pocket `x=308..634, y=72..264` (`326×192px` open, + 1-tap Full Screen `844×390`); collapsed slots: bottom gap `x=198..410`, left gap `x=14..171, y=130..203`, or upper gap between hourglass & `Events` (`x=116..216, y=78`) |
| **iPad (`1024×768`)** | Top bar (`y=12..94`), `?`+hourglass (`y=98..140`), `Tribe editor`+`Events` (`x=790..1010, y=96..190`), right zoom rail (`x=932..1008, y=270..496`), `1/12`+`Map`+`Friends` (`x=20..208, y=582..748`), `Collect all`..`Build` (`x=576..1010, y=626..752`) | Bottom corridor `x=214..570, y=346..756` (Dir 1); left column `x=14..406, y=146..574` (Dir 2); right flank `x=544..926, y=194..618` (Dir 3) |
| **PC (`1366×768`)** | Top bar (`y=14..94`), `?`+hourglass (`y=96..134`), `Events` (`y=98..188`), right zoom rail (`x=1280..1350, y=278..500`), `1/12`+`Map`+`Friends` (`x=20..208, y=584..748`), `Collect all`..`Build` (`x=918..1352, y=626..752`) | Bottom corridor `x=216..726, y=350..756` (Dir 1); left column `x=16..464, y=140..576` (Dir 2); right flank `x=818..1272, y=194..618` (Dir 3) |
| **PC Big (`1920×1080`)** | Top bar (`y=14..94`), `?`+hourglass (`y=96..134`), `Events` (`y=98..188`), right zoom rail (`x=1810..1886, y=560..792`), `Collect all` (`x=1796..1900, y=800..924`), `More`..`Build` (`x=1586..1904, y=934..1064`), `1/12`+`Map`+`Friends` (`x=20..208, y=894..1062`) | Expansive bottom corridor `640×640px` `x=218..858, y=426..1066` (Dir 1); commanding left column `506×742px` `x=16..522, y=140..882` (Dir 2); generous right flank `540×690px` `x=1260..1800, y=194..884` (Dir 3) |

### Visual Fidelity: Modern vs. Classic

- **Modern**: Completely replaces round 1's dark espresso surface with a **warm, light, painted cartoon look** drawn directly from `hud--*--modern.jpg`: bolted warm timber/copper-bronze outer frames with ivory corner rivets, slate-steel header bars echoing the HUD resource bar, **bright riveted golden-amber active tab plaques** (matching `Map`/`Friends`/`Events`/`Monsters`), airy warm parchment-ivory reading surfaces (`#fbf6ea` with soft `#f2e8d2` zebra stripes and crisp `#232f3d` ink), fiery riveted orange-red `Send` CTA (matching `Build` and Modern `Send`), and chunky rounded display lettering.
- **Classic**: Matches `hud--*--classic.jpg` and `today--*--classic--open.png` directly: ornate dark-chocolate wood & golden-tan double-bevel frames with ivory corner studs, deep dark-wood headers (`#5d3214` -> `#41200a`), vintage cream parchment reading surfaces (`#f5e8cc`) with dark chocolate ink and burnt-sienna names, **crimson ribbon unread badges** (`#b81b1b`), soft tan beveled active tabs, **glossy yellow-orange gel oval `Send` buttons**, and compact `Verdana`/`Tahoma` typography.

---

## 3. The Three Overhaul Directions

### Direction 1: Bottom Corridor & Live Ticker (`ticker-dock/`)

- **One-line idea**: A compact inline chat dock that slots cleanly into the open bottom corridor between `Friends` and `Collect all` on every wide screen (and the clean middle band on upright phones), collapsing into a readable 2-line ambient live ticker bar with an `@` mention ping.
- **Layout per size**:
  - **Phone Upright (`390×844`)**: Open `374×400px` (`y=206..606`, below `Events`, above `More`/`Collect all`); Collapsed = `292×46px` live 2-line ticker tucked cleanly at `x=8..300, y=174..220` (below `?`/hourglass, left of `Events`); Full Screen = edge-to-edge `390×844` with top bar.
  - **Phone Sideways (`844×390`)**: Open `326×192px` in center pocket (`x=308..634, y=72..264`); Collapsed = `212×44px` live ticker in the clean bottom gap between `Friends`/`1/12` (`x<=192`) and `Collect all` (`x>=414`); Full Screen = edge-to-edge `844×390`.
  - **iPad (`1024×768`)**: Open `356×410px` (`x=214..570, y=346..756`); Collapsed = `356×52px` live ticker in the same bottom corridor.
  - **PC (`1366×768`)**: Open `510×406px` (`x=216..726, y=350..756`); Collapsed = `472×52px` live ticker beside `Friends`.
  - **PC Big (`1920×1080`)**: Open `640×640px` (`x=218..858, y=426..1066`); Collapsed = `560×52px` live ticker beside `Friends`.
- **Line layout & Title placement**:
  - Single-flow inline stream beside a `24×24px` (`21px` phone) rounded avatar with the **Level** stamped over its bottom-right corner (`0px` horizontal waste).
  - `[GM/MOD] [Flag] [TAG] Name [Title] : message text...`
  - **Title sits inline** directly after the player's name as a subtle warm-gold italic micro-pill on the same baseline.
  - **Measured title height impact**: **0px** on single-line messages (`27px` titled vs `27px` untitled on phone; `33px` vs `33px` on PC; `32px` vs `32px` on PC-big).
  - **Player card**: Floating popover anchored next to the tapped name/portrait (clamped inside viewport; omits `Report Player` in Alliance).
- **Messages visible (measured fully visible in headless Chrome, Global room)**:
  - Phone Upright: **8** open (Modern & Classic) / **18** Modern, **20** Classic full screen *(vs today: 3)*
  - Phone Sideways: **3** open (Modern & Classic) / **11** full screen *(vs today: 1, smashing HUD)*
  - iPad: **6** Modern, **7** Classic *(vs today: 3)*
  - PC (`1366×768`): **7** Modern & Classic *(vs today: 3)*
  - PC Big (`1920×1080`): **14** Modern & Classic *(vs today: 5)*

---

### Direction 2: Left Command Drawer & Room Rail (`side-rail/`)

- **One-line idea**: A tall left-column slide-out drawer docked cleanly between `?`/Hourglass and the `1/12` widget, paired with a persistent vertical 4-room icon rail for instant 1-tap room jumping directly from collapsed.
- **Layout per size**:
  - **Phone Upright (`390×844`)**: Open `378×400px` (`x=6..384, y=206..606`) with slim `44px` vertical room rail on left; Collapsed = `44×180px` slim vertical 4-room rail on the left edge (`y=206..386`), exposing >96% of the yard; Full Screen = `390×844` keeping the rail on the left.
  - **Phone Sideways (`844×390`)**: Open `326×192px` in center pocket (`x=308..634, y=72..264`); Collapsed = compact `157×46px` horizontal 4-room icon strip tucked cleanly at `x=14, y=130` between `?`/hourglass (`y<=122`) and `1/12` (`y>=230`); Full Screen = `844×390`.
  - **iPad (`1024×768`)**: Open `392×428px` (`x=14..406, y=146..574`); Collapsed = `48×200px` slim vertical left rail.
  - **PC (`1366×768`)**: Open `448×436px` (`x=16..464, y=140..576`); Collapsed = `52×208px` slim vertical left rail.
  - **PC Big (`1920×1080`)**: Open **`506×742px`** (`x=16..522, y=140..882` — fills the full vertical flank between `?`/hourglass and `1/12`!); Collapsed = `56×226px` slim vertical left rail (`0.6%` of screen).
- **Line layout & Title placement**:
  - **Aligned 2-row compact stack** beside a `28×28px` circular avatar (Level nestled on its bottom rim).
  - Row 1 (compact 13–15px micro-header): `[GM/MOD] [Flag] Name [TAG]` on the left, **Title flush-right** in refined muted italic.
  - Row 2: 100% pure, consistently left-aligned message text with zero inline clutter.
  - **Measured title height impact**: **0px** (`33px` vs `33px` on phone; `38px` vs `38px` on iPad, PC, and PC-big).
  - **Player card**: In-drawer slide-up action tray docked cleanly above the composer (never clips off mobile edges; omits `Report Player` in Alliance).
- **Messages visible (measured fully visible in headless Chrome, Global room)**:
  - Phone Upright: **6** Modern, **7** Classic open / **16** Modern, **17** Classic full screen *(vs today: 3)*
  - Phone Sideways: **3** open (Modern & Classic) / **9** full screen *(vs today: 1)*
  - iPad: **6** open *(vs today: 3)*
  - PC (`1366×768`): **6** Modern, **7** Classic *(vs today: 3)*
  - PC Big (`1920×1080`): **13** Modern, **14** Classic *(vs today: 5)*

---

### Direction 3: Right-Flank Ledger & Translucent Orb (`clean-ledger/`)

- **One-line idea**: A yard-translucent right-flank two-column ledger (clickable identity plate left, pure uncluttered message column right) with a 1-tap `Ghost` opacity toggle, collapsing into a tiny corner Chat Orb with unread count and `@` mention ping.
- **Layout per size**:
  - **Phone Upright (`390×844`)**: Open `374×400px` (`y=206..606`); Collapsed = tiny `115×36px` Chat Orb tucked right under `Events` (`right: 8px; top: 208px`); Full Screen = `390×844`.
  - **Phone Sideways (`844×390`)**: Open `326×192px` in center pocket (`x=308..634, y=72..264`); Collapsed = compact Chat Orb tucked in the clean gap between hourglass (`x<=112`) and `Events` (`x>=220`) at `x=116, y=78`; Full Screen = `844×390`.
  - **iPad (`1024×768`)**: Open `382×424px` right flank (`x=544..926, y=194..618`, below `Events`, left of zoom rail, above `Collect all`); Collapsed = Chat Orb tucked between `Events` and zoom rail (`right: 14px; top: 198px`).
  - **PC (`1366×768`)**: Open `454×424px` right flank (`x=818..1272, y=194..618`); Collapsed = Chat Orb between `Events` and zoom rail (`right: 16px; top: 204px`).
  - **PC Big (`1920×1080`)**: Open **`540×690px`** right flank (`x=1260..1800, y=194..884`); Collapsed = Chat Orb right under `Events` (`right: 16px; top: 202px`).
- **Line layout & Title placement**:
  - **Strict two-column ledger** separated by a subtle hairline divider.
  - Left column (`104–158px`): clickable identity plate (`26×26px` avatar + corner Level stamp + two micro-lines: `Name` on line 1, `[TAG] Title` tucked underneath inside the portrait's vertical height; untitled/unallied players display `Lv.XX Yard` softly).
  - Right column: **100% pure message text** — zero metadata noise mixed into sentences.
  - **Measured title height impact**: **0px** (`29px` vs `29px` on phone; `26px` vs `26px` on phone-side; `31–33px` vs `31–33px` on iPad/PC/PC-big).
  - **Player card**: Centered compact Spotlight Modal with a 3-stat bar (Yard Level, Alliance, Wins) and crisp action grid (omits `Report Player` in Alliance).
- **Messages visible (measured fully visible in headless Chrome, Global room)**:
  - Phone Upright: **9** open (Modern & Classic) / **19** Modern, **20** Classic full screen *(vs today: 3)*
  - Phone Sideways: **3** Modern, **4** Classic open / **10** full screen *(vs today: 1)*
  - iPad: **9** open *(vs today: 3)*
  - PC (`1366×768`): **8** open *(vs today: 3)*
  - PC Big (`1920×1080`): **14** Modern, **16** Classic *(vs today: 5)*

---

## 4. Comparison Table: Visible Messages (Fully Visible, Global Room)

| Screen Size | Today | Dir 1: `ticker-dock` | Dir 2: `side-rail` | Dir 3: `clean-ledger` |
|---|---:|---:|---:|---:|
| **Phone Upright (`390×844`) — Open** | 3 | **8** | **6–7** | **9** |
| **Phone Upright (`390×844`) — Full** | *(none)* | **18–20** | **16–17** | **19–20** |
| **Phone Sideways (`844×390`) — Open** | 1 *(blocks HUD)* | **3** | **3** | **3–4** |
| **Phone Sideways (`844×390`) — Full** | *(none)* | **11** | **9** | **10** |
| **iPad (`1024×768`) — Open** | 3 | **6–7** | **6** | **9** |
| **PC (`1366×768`) — Open** | 3 | **7** | **6–7** | **8** |
| **PC Big (`1920×1080`) — Open** | 5 | **14** | **13–14** | **14–16** |

---

## 5. Designer's Pick & Why

**Pick: Direction 1 (`ticker-dock` — Bottom Corridor & Live Ticker)**, with **Direction 2 (`side-rail`)** a very close runner-up for desktop/war-heavy sessions.

### Why `ticker-dock` Wins Overall for the Real Game

1. **Best collapsed experience for a base-builder**: Players spend 80–90% of their session tending their yard with chat closed. Unlike today's unreadable naked white text floating over buildings (or a bare orb/icon rail that hides message text), `ticker-dock`'s **framed 2-line live ticker** lets players passively read Alliance calls and `@yardtester` mentions at a glance with crystal clarity — while slotting cleanly into the real HUD's dead corridor between `Friends` and `Collect all` on every landscape screen.
2. **Solves the upright-phone complaint decisively**: Jumps from **3 messages** today to **8 full messages** open (without touching `Events`, `More`, `Collect all`, or `1/12`), and **18–20 messages** in 1-tap full screen, while keeping titles at **0px extra line height** and never truncating long player names or titles (whereas a narrow two-column ledger must ellipsis long titles on 390px screens).
3. **Scales gracefully to 1920×1080**: Expands cleanly into a **`640×640px`** dock showing **14 full messages** right in the open grass between `Friends` and `More`, keeping the center Town Hall and every HUD widget completely clear.
4. **Native fit for both Modern and Classic**: Horizontal folder tabs map naturally to Modern's bright riveted gold plaques and Classic's vintage parchment tabs, making the switch between looks feel effortless and intentional.

### When to Choose the Others
- **Choose `side-rail`** if you want **zero room-tab crowding on narrow screens forever** (even with 4+ rooms and long localized room names!) and love the **1-tap jump from collapsed straight into Alliance or Inferno** plus the tall left-column muscle memory matching where today's chat lives on PC.
- **Choose `clean-ledger`** if **pure message legibility** is priority #1 — separating sender identity into its own left column delivers the **highest message density on phones and iPads (9 full messages open!)** and makes long strategy posts effortless to scan.

---

## 6. Decisions & Assumptions

- **Viewing player**: Matched the real screenshots' player identity (`yardtester`, Level 38) with alliance `[FANG]` and earned title `Wave Breaker` so `@yardtester` mentions align seamlessly with the real HUD top-right badge.
- **English-only Global notice**: Replaced today's permanent 44px two-line banner with a slim, single-line dismissible notice (`18–20px`) on portrait/tablet/PC, and moved the hint into the composer placeholder on landscape phones (`max-height: 500px`) where every vertical pixel counts.
- **Mockup Look Switcher placement**: On wide panels (`>= 500px`) the `Modern | Classic` switch sits neatly inside the chat header; on narrow panels (`phone`, `phone-side`, `ipad`, and `clean-ledger` on `pc`) it floats in an adjacent verified HUD-free yard pocket so all 4 room tabs and badges stay 100% uncrowded. In production this switch lives in Game Settings, leaving the chat header even cleaner.
- **Inferno tab shown unlocked**: Rendered all 4 rooms (`Global`, `Country`, `Alliance`, `Inferno`) so the worst-case tab width is verified on `390px` and `844×390` screens; players without Inferno simply have extra horizontal room.
- **Report rule**: `Report Player` is omitted from player action cards inside the `Alliance` room (and for `yardtester`'s own messages), verified programmatically in headless Chrome across all 3 directions.
- **Self-contained, zero external requests**: All 3 mockups use only system font stacks, inline SVG/CSS flags, and relative `../../today/hud--*.jpg` images; verified 0 console errors and 0 failed network loads in headless Chrome across all 5 sizes and both looks.
