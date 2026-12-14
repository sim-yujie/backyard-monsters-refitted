# In-Game Chat Design Directions (Blank-Page Exploration)

Three genuinely distinct UI directions for a revived 2009 cartoon monster-battle / base-building strategy game, each implemented as a standalone, clickable, zero-dependency HTML/CSS/JS mockup that works directly from `file://` or any static server.

## How to Open & Test

Open any direction's `index.html` directly in a browser or via a static server:

- `ticker-dock/index.html` — **Direction 1: Peek Bar & Bottom-Left Dock**
- `side-rail/index.html` — **Direction 2: Left-Edge Room-Rail Drawer**
- `ghost-ledger/index.html` — **Direction 3: Top-Right Ghost HUD & Two-Column Ledger**

### Supported URL Parameters

- `?look=modern` (default) or `?look=classic` — switches between the **Modern** painted cartoon look and the **Classic** 2009 Flash beveled look (also switchable live inside every mockup).
- `?state=open` (default), `?state=collapsed`, or `?state=full` (phone full screen).
- `?room=global` (default), `?room=country`, `?room=alliance`, or `?room=inferno`.

### Interactive Coverage Across All 3 Directions

- Switch between **Global**, **Country** (pure-CSS flags shown per line), **Alliance** (**Report** omitted from player action cards), and **Inferno** (unlocked-realm styling); unread badges clear on visit.
- Tap any player portrait or name to open that direction's player action card (**View Profile**, **View Yard**, **Add Friend**, **Mute/Unmute** [live-hides/restores messages], and **Report Player** outside Alliance).
- Type and send a message (up to 200 characters, live counter above 140 chars); message appends immediately and scrolls into view.
- Collapse/expand chat, toggle full screen on phone sizes (`390×844` and `844×390`), toggle Modern/Classic look, and click/tap the exposed yard background to confirm the yard remains unobstructed and interactive.

---

## Visual Themes (Modern vs. Classic)

Both looks share the same structural geometry per direction while transforming the tactile language to match the game's two modes:

- **Modern**: Carved warm timber and riveted brass-gold frames, warm dark-cocoa reading surfaces (`>= 10:1` text contrast), rounded bold lettering (`Trebuchet MS` / rounded system UI stack), tactile glossy amber room tabs, raised emerald Send buttons, warm honey-gold `@mention` washes, and soft drop shadows.
- **Classic (2009 Flash)**: Steel-grey beveled outer chrome (explicit light top/left edge, dark bottom/right edge), glossy mid-split slate-blue headers, classic raised folder tabs, compact `Verdana`/`Tahoma` typography, crisp warm-cream recessed chat surfaces with dark ink, and butter-yellow `@mention` highlights.

---

## Direction 1: Peek Bar & Bottom-Left Dock (`ticker-dock/`)

**One-line idea**: A compact bottom-left inline chat stream that collapses into a live 2-line ambient ticker bar, keeping the yard open while letting players glance at chat without opening the panel.

### Layout per Screen Size

| Screen Size | Open Placement & Size | Yard Coverage (Open) | Collapsed State | Phone Full Screen |
|---|---|---|---|---|
| **Phone Upright (`390×844`)** | Bottom dock (`378×392px`), leaving top 54% of yard open | 45.0% | Full-width 2-line live ticker bar at bottom (`374×54px`, 6.1% screen) | Edge-to-edge `390×844` with dedicated top bar (`Modern/Classic` + `Close`) |
| **Phone Sideways (`844×390`)** | Bottom-left dock (`444×318px`), leaving entire right half open | 42.9% | Bottom-left live ticker pill (`356×48px`, 5.2% screen) | Edge-to-edge `844×390` |
| **iPad (`1024×768`)** | Bottom-left dock (`422×396px`) | 21.2% | Bottom-left 2-line live ticker (`392×54px`, 2.7% screen) | N/A |
| **PC (`1366×768`)** | Bottom-left dock (`458×412px`) | 18.0% | Bottom-left 2-line live ticker (`420×54px`, 2.2% screen) | N/A |
| **PC (`1920×1080`)** | Bottom-left dock (`484×472px`) | 11.0% | Bottom-left 2-line live ticker (`440×54px`, 1.2% screen) | N/A |

### Chat Line Structure & Title Placement

- **Structure**: Single-flow inline stream beside a compact `22×22px` rounded-square portrait. The **Level** pill (`3`–`84`) stamps cleanly over the portrait's bottom-right corner so it consumes zero horizontal width. To the right of the portrait, metadata and message flow inline as one paragraph: `[GM/MOD] [Flag] [TAG] Name «Title» : Message text...`
- **Where the Title sits**: Inline directly after the player's name as a subtle italic micro-pill on the same baseline before the colon.
- **Title height impact**: **0px added height** on short/single-line messages — measured at **31px** with title (`TuskBite «Pumpkin King» : gg`) vs **31px** without title (`Sinderpaw : nice!`).
- **Player card**: Floating anchored popover positioned right beside/above the tapped message and clamped inside the viewport.

### Messages Visible (Open & Full Screen)

Measured on the live 20-message Global room scrolled to the latest messages (which includes a 198-character multi-line strategy post, GM/Mod lines, titled/untitled lines, and an `@YardMaster` mention):

| Screen Size | Open — Modern (full / typical) | Open — Classic (full) | Phone Full Screen (Modern) |
|---|---|---|---|
| **Phone Upright (`390×844`)** | **6–7** (6 full w/ 200-char post, ~7 typical) | **7–8** | **18** |
| **Phone Sideways (`844×390`)** | **6** | **6–7** | **9** |
| **iPad (`1024×768`)** | **6–7** (~7 typical) | **8–9** | — |
| **PC (`1366×768`)** | **7–8** (7 full w/ 200-char post, ~8 typical) | **9** | — |
| **PC (`1920×1080`)** | **10** | **11** | — |

---

## Direction 2: Left-Edge Room-Rail Drawer (`side-rail/`)

**One-line idea**: A tall left-edge slide-out drawer paired with an always-docked vertical room icon rail, allowing one-tap direct room entry from collapsed while maximizing vertical reading height and keeping the center yard completely clear.

### Layout per Screen Size

| Screen Size | Open Placement & Size | Yard Coverage (Open) | Collapsed State | Phone Full Screen |
|---|---|---|---|---|
| **Phone Upright (`390×844`)** | Lower-left slide-out drawer (`338×468px`), leaving top 43% + right edge strip of yard open | 48.1% | Slim vertical 4-room icon rail docked lower-left (`54×215px`, 3.5% screen) with per-room unread badges | Edge-to-edge `390×844` keeping vertical rail on left |
| **Phone Sideways (`844×390`)** | Full-height left-edge drawer (`392×378px`), leaving right 53% of yard clear | 45.0% | Slim vertical room rail centered on left edge (`54×203px`, 3.3% screen) | Edge-to-edge `844×390` |
| **iPad (`1024×768`)** | Tall left-edge drawer (`350×672px`), leaving right 65% of yard clear | 29.9% | Slim vertical room rail (`58×237px`, 1.8% screen) | N/A |
| **PC (`1366×768`)** | Tall left-edge drawer (`376×664px`), leaving right 72% of yard clear | 23.8% | Slim vertical room rail (`58×237px`, 1.3% screen) | N/A |
| **PC (`1920×1080`)** | Tall left-edge drawer (`404×922px`), leaving right 78% of yard clear | 18.0% | Slim vertical room rail (`58×237px`, 0.7% screen) | N/A |

### Chat Line Structure & Title Placement

- **Structure**: Aligned 2-row compact stack beside a `27×27px` circular portrait (Level badge nestled at the bottom rim). Row 1 is a fixed `15px` identity micro-header; Row 2 is clean, consistently left-aligned message text with zero inline clutter.
- **Where the Title sits**: **Flush right on Row 1**, opposite `[Staff] [Flag] Name [TAG]`, rendered as a muted italic micro-label.
- **Title height impact**: **0px added height** — every row already has the 15px identity header, so titled and untitled short rows are pixel-identical (**38px** on phone, **41px** on PC/iPad).
- **Player card**: In-drawer slide-up action tray docked above the composer with a subtle message scrim (never clips off narrow mobile viewports).

### Messages Visible (Open & Full Screen)

| Screen Size | Open — Modern (full / typical) | Open — Classic (full) | Phone Full Screen (Modern) |
|---|---|---|---|
| **Phone Upright (`390×844`)** | **6–7** (~7 typical) | **7** | **15** |
| **Phone Sideways (`844×390`)** | **5–6** (~6 typical) | **6–7** | **7–8** |
| **iPad (`1024×768`)** | **8–10** (8 full w/ 200-char post, ~10 typical) | **10–11** | — |
| **PC (`1366×768`)** | **8–10** (8 full w/ 200-char post, ~10 typical) | **11–12** | — |
| **PC (`1920×1080`)** | **14–15** | **17–18** | — |

---

## Direction 3: Top-Right Ghost HUD & Two-Column Ledger (`ghost-ledger/`)

**One-line idea**: A yard-translucent top-right HUD (top pull-down shade on upright phones) using a two-column ledger where each player's title tucks under their name inside the portrait's footprint, collapsing to a tiny corner orb with an `@` mention ping.

### Layout per Screen Size

| Screen Size | Open Placement & Size | Yard Coverage (Open) | Collapsed State | Phone Full Screen |
|---|---|---|---|---|
| **Phone Upright (`390×844`)** | Top pull-down translucent shade (`378×404px`), leaving lower 52% of yard open | 46.4% | Compact top-right Chat orb (`136×40px`, 1.7% screen) with unread badge + `@` mention dot | Edge-to-edge `390×844` with top bar (`Modern/Classic` + `Close`) |
| **Phone Sideways (`844×390`)** | Top-right translucent HUD (`454×318px`), leaving left 46% + bottom open | 43.9% | Top-right Chat orb (`136×36px`, 1.5% screen) | Edge-to-edge `844×390` |
| **iPad (`1024×768`)** | Top-right translucent HUD (`448×400px`) | 22.8% | Top-right Chat orb (`136×40px`, 0.7% screen) | N/A |
| **PC (`1366×768`)** | Top-right translucent HUD (`482×418px`) | 19.2% | Top-right Chat orb (`136×40px`, 0.5% screen) | N/A |
| **PC (`1920×1080`)** | Top-right translucent HUD (`512×486px`) | 12.0% | Top-right Chat orb (`136×40px`, 0.3% screen) | N/A |

### Chat Line Structure & Title Placement

- **Structure**: Strict **two-column ledger** separated by a hairline vertical divider. The left column (`146–158px`) is a clickable player identity plate (`26×26px` portrait + corner Level badge + two compact stacked lines). The right column is 100% pure message text.
- **Where the Title sits**: Stacked directly underneath the player's name beside the portrait (sharing the lower half of the portrait's `28px` vertical footprint alongside the `[TAG]`). Players without a title or alliance display `Lv.XX Yard` softly in the same slot.
- **Title height impact**: **0px added height** — the portrait height already defines the minimum row height, so titled and untitled short rows measure identically (**33px** on upright phone, **35px** on landscape/iPad/PC).
- **Player card**: Centered compact spotlight modal over a softly blurred backdrop, showing a 3-stat mini bar (Level, Alliance, Wins) above the action buttons.

### Messages Visible (Open & Full Screen)

| Screen Size | Open — Modern (full / typical) | Open — Classic (full) | Phone Full Screen (Modern) |
|---|---|---|---|
| **Phone Upright (`390×844`)** | **6–8** (6 full w/ 200-char post, ~8 typical) | **7** | **17–18** |
| **Phone Sideways (`844×390`)** | **6** | **6–7** | **8** |
| **iPad (`1024×768`)** | **6–7** (~7 typical) | **8** | — |
| **PC (`1366×768`)** | **7–8** (~8 typical) | **8–9** | — |
| **PC (`1920×1080`)** | **9–10** | **10** | — |

---

## Designer's Pick: Direction 1 (`ticker-dock`) — with One Borrowed Idea from Direction 3

**My recommendation is Direction 1 (`ticker-dock`: Peek Bar & Bottom-Left Dock).**

### Why Direction 1 Wins for This Game

1. **Base-builders spend most of their session with chat collapsed.** In a yard-building strategy game, players only open chat to reply or coordinate; the rest of the time they are placing walls, harvesting resources, and defending. Direction 1's collapsed **2-line ambient live ticker** keeps social energy alive passively while exposing 94–99% of the yard. Neither a bare orb nor an icon-only rail lets you *read* a callout without breaking flow.
2. **Best phone-first + desktop muscle memory.** Most players are on phones: anchoring the open dock and composer at the bottom on upright phones puts room switching, scrolling, and typing directly under the thumb (unlike a top shade). On PC, iPad, and landscape phones, bottom-left is the universal RTS/MMO convention that leaves the center yard and right-side build/attack controls untouched.
3. **Highest density per square pixel without feeling cramped.** Inline text flow delivers **7–11 messages** in a modest 11–21% screen corner (and **18 messages** in phone full screen), solving the old 4-message complaint decisively while adding **0px** vertical height for event titles.
4. **Fits both Modern and Classic seamlessly.** The horizontal folder tabs translate effortlessly into 2009 Flash tabs in Classic and chunky amber wooden tabs in Modern.

### When to Prefer the Others (or Hybridize)

- **Prefer Direction 2 (`side-rail`)** if analytics show players switch between Alliance, Global, and Inferno constantly during active wars: the persistent vertical rail's 1-tap room jump from collapsed and **14–18 visible messages** on wide desktops are unmatched for heavy chatters.
- **Steal one small feature from Direction 3 (`ghost-ledger`)**: Add Direction 3's golden `@` mention indicator badge onto Direction 1's collapsed ticker icon whenever an unread `@mention` arrives in a background room.

---

## Decisions & Assumptions

- **Viewing player identity**: Assumed a sample player `YardMaster` (Lv.54, `[FANG]`, title `Wave Breaker`) so `@YardMaster` highlights can be seen immediately upon opening Global without scrolling.
- **Default scroll position**: All mockups open scrolled to the bottom (newest messages), matching standard live game chat; the Global sample set places a GM message, Mod message, 198-character message, `@YardMaster` mention, short `"gg"`/`"nice!"` lines, and titled/untitled neighbors near the bottom for immediate comparison.
- **Inferno availability**: Rendered Inferno as unlocked in the sample state with subtle flame styling and a contextual note (`Unlocked at Yard Lv.30`) so reviewers can inspect the 4-room worst-case width on `390px` screens. For players without Inferno, hiding that tab simply gives the remaining 3 tabs slightly more breathing room.
- **Country flags**: Rendered purely with CSS gradients + 2-letter ISO codes inside the Country room only (omitted in Global/Alliance/Inferno per the brief).
- **Report restriction**: The **Report Player** button is omitted from player action cards when viewing the Alliance room (and for the viewing player's own messages).
- **Phone full-screen breakpoint**: Treated both `max-width: 600px` (upright phone `390×844`) and `max-height: 500px` (sideways phone `844×390`) as phone viewports showing the Full Screen button; `?state=full` works at any viewport size for automated screenshots.
- **Look switcher placement**: Placed the Modern/Classic toggle in an unused viewport corner when open/collapsed, and inside a dedicated full-screen top bar (or drawer header in Direction 2) when `?state=full` is active so it never overlaps room tabs on 390px screens.
