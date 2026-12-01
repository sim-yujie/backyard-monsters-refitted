### 1. In-Game Verdict

* **Take a — Permafrost Lance**
  * **Ice, not lightning?** Unmistakably sculpted ice in Modern and Classic; zero lightning or dark-smoke feel.
  * **Reads at 100%?** Yes—bright ice-white/cyan core and bold cone pop cleanly over dirt and towers.
  * **Korath-level wow?** Yes. Matches Korath's taper, weight, and crisp ~500 ms beat; huge leap over today's shard.
  * **Classic colours right?** Yes. Dusty glacier slate-blue matches Fomor's Classic chill crown spot-on.
  * **Fomor readable?** Yes—body, wings, hit-flash, and chill crown stay clear across attack and defense.

* **Take b — Glacier Volley**
  * **Ice, not lightning?** Mostly crystalline ice, though L6 still chains into a jagged stick mid-flight.
  * **Reads at 100%?** Weak. Dark royal-blue shards fuse into a lumpy plank, then clump into a heavy blue blob.
  * **Korath-level wow?** No—L6 feels cluttered, L4 thin and disjointed.
  * **Classic colours right?** Yes. Dusty ice-blue matches the chill crown (no longer grey stone).
  * **Fomor readable?** **No.** Stacked 62 px shatters above the chill crown completely bury Fomor for ~0.4 s.

### 2. Pick & Quotable One-Liners

* **Pick:** **Take a — Permafrost Lance** (ship-ready in Modern and Classic).
* **a:** *"Korath's true glacial equal—luminous, unmistakably ice at 100% zoom, and ready for the owner."*
* **b:** *"Chains into a dark lumpy stick mid-air, then buries Fomor under a spiky blue bush."*

### 3. Remaining Problems & Fixes

#### Take a — Permafrost Lance
* **HIGH:** none.
* **MEDIUM:** none.
* **LOW:**
  1. Final mist frame dulls slightly over dirt (mostly Classic) — code-only: end fade `500 -> 450 ms`, curve `alpha^1.6`, tint `+15%` `#D6E4F0` (Classic) / `#C8EEFF` (Modern).
  2. L4 base pinches slightly at snout — code-only: boost L4 base width `+15%`, shift origin `+4 px` forward.

#### Take b — Glacier Volley
* **HIGH:**
  1. Stacked shatters bury Fomor (~0.4 s) — code-only: cap to `1` active shatter per target (refresh on hit), size `62 -> 42 px`, duration `300 -> 170 ms`, offset `±8 px`.
  2. L6 shards fuse into a dark stick at 100% — code-only: length `56/62/70 -> 44/48/52 px`, lanes `±16 -> ±22 px`; **repaint:** double `#E8FCFF` leading highlights on Modern shards/shatter.
* **MEDIUM:** L4 feels thin — code-only: L4 `scaleY 1.25x` plus a `24 px` cyan additive wake (`alpha 0.35`).
* **LOW:** Launch shard overlaps Krampus's head — code-only: spawn `+14 px` forward, scale `0.4 -> 1.0` over `50 ms`.
