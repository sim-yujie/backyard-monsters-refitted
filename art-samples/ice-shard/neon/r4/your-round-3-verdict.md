### 1. In-Game Verdict

* **Take a — Permafrost Lance**
  * **Modern:** Unmistakably sculpted ice (zero lightning); pops crisply at 100% zoom; matches Korath's boss-tier taper and wow; Fomor stays fully readable in attack and defense.
  * **Classic:** Sculpted glacial ice (zero lightning); clean high-contrast silhouette at scale; Korath-level wow; dusty glacier slate-blue matches Fomor's Classic chill crown spot-on; Fomor remains completely readable.
* **Take b — Glacier Volley**
  * **Modern:** Crisp painted ice stalactites (not lightning); repainted ice-white/cyan faces now read cleanly at 100% zoom; brisk frost-barrage feel, one notch below Korath's continuous spectacle; single 42 px shatter keeps Fomor 100% readable.
  * **Classic:** Reads cleanly as crystalline ice (not lightning); clear shard silhouettes; punchy barrage though slightly less grand than Korath; dusty ice-blue matches the Classic chill crown accurately; Fomor stays fully readable throughout.

### 2. Pick & Quotable One-Liners

* **Pick:** **Take a — Permafrost Lance** (with **Take b** now clean enough to show alongside it as a strong runner-up).
* **a:** *"Korath's true glacial equal—sculpted, luminous at 100% zoom, and ready for the owner."*
* **b:** *"A bright, punchy ice barrage that finally respects Fomor's silhouette, just a step shy of boss-breath spectacle."*

### 3. Remaining Problems & Code-Only Fixes

#### Take a — Permafrost Lance
* **HIGH:** none.
* **MEDIUM:** none.
* **LOW:**
  1. Final mist-fade frame turns slightly grey-olive over warm dirt at 208% (Modern/Classic) — trim fade duration `500 -> 440 ms`, tint mist `+18%` `#CCF0FF` (Modern) / `#D8E6F2` (Classic).
  2. L4 base pinches slightly at the snout — widen L4 base scale `1.0 -> 1.15x`, shift origin `+4 px` forward.

#### Take b — Glacier Volley
* **HIGH:** none.
* **MEDIUM:** none.
* **LOW:**
  1. L6 shards occasionally kiss nose-to-tail into a straight bar on short-range defense (Modern def) and aligned lanes (Classic att) — trim L6 length `52 -> 44 px` or increase stagger `55 -> 72 ms`, and strictly alternate lane offsets (`+22, -22, +10, -10, 0 px`).
  2. L4 3-shard volley finishes slightly fast (~0.25 s in flight) — raise L4 stagger `70 -> 85 ms` and slow L4 flight speed `-12%`.
