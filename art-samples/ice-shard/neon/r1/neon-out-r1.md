### 1. In-Game Read (Modern, Classic, 100% Zoom vs. Korath)

* **Take a — Permafrost Lance**
  * **Modern:** Reads immediately as a heavy head-to-flyer ice blast with Korath-tier silhouette and drama (massive upgrade over Today's bolt), especially at L6 and close defense. Reads cleanly at real 100% with **no lightning/thin-streak look** (L4 thins near the head, still a cone). Caveat: dark-navy billows and a slightly muted core make launch/breakup lean a touch "blue fire/smoke" over crisp glacial ice.
  * **Classic:** Colours are **wrong**—desaturated into charcoal/stone grey, reading as rock spikes and muddy smoke instead of dusty ice (compare to the chill crown's pale icy blue-silver).
* **Take b — Glacier Volley**
  * **Modern:** Misses Korath's wow factor. At L6, 5 stalactites 50 ms apart on one tight axis fuse end-to-end into a skinny, lumpy blue stick—verging on a **thin jagged streak** at 100%. At L4, 3 separated shards look tiny and weak, and the impact shatter vanishes into Fomor's chill crown.
  * **Classic:** Same colour miss—reads as grey stone/iron spears, not ice.

### 2. Pick & Quotable One-Liners

* **Pick:** **Take a — Permafrost Lance.** It already nails the heavy cone silhouette, 100% readability, and Korath-scale presence; brighter ice facets and Classic blue chroma make it shippable.
* **a:** *"Delivers Korath's bold cone silhouette at 100% zoom—swap its dark-blue smoke vibe for brighter icy facets and it ships."*
* **b:** *"Fuses into a thin jagged stick at L6 and three tiny darts at L4 instead of a heavy glacier barrage."*

### 3. Ranked Problems & Fixes

#### Take a — Permafrost Lance
1. **[High] Classic reads as grey stone/smoke** — **Repaint** Classic sheet to dusty glacier slate-blue (~35% chroma) with pale ice-white ridges matching the chill crown; lighten fog so it stops turning muddy over dirt.
2. **[High] Modern leans "dark-blue fire" vs. Korath's glare** — **Repaint** wider `#E8FBFF` crystalline core facets and trim dark-navy billows ~30%; **code** boost: additive white-cyan inner pass (`scaleY 0.65`, `alpha 0.40`) + `120 ms` hit flash (`scale 1.25`, `alpha 0.75`).
3. **[Medium] Too brief vs. Korath (~440 ms vs. ~800 ms)** — **Code-only:** extend hold `290 -> 420 ms` (`600 ms` total); spawn `10` frost flakes (`2–4 px`, `alpha 0.85`, `180 ms`) at breakup.
4. **[Low] L4 pinches thin at Krampus's head** — **Code-only:** bump L4 `scaleY +25%`; shift origin `+5 px` toward snout.

#### Take b — Glacier Volley
1. **[High] L6 shards fuse into one thin stick** — **Code-only:** add `±16 px` lane spread (3-lane fan), stagger launches `75/80/85 ms`, boost `scale 1.35x` (`scaleY 1.45x`), add `±6°` jitter.
2. **[High] Shatter flipbook vanishes behind/in Fomor** — **Code-only:** draw above flyer/chill crown, boost `scale 1.7x`, `alpha 1.0`, hold peak `140 ms` (`300 ms` total), add `6–8` flying chips (`3–5 px`, `30 px` burst).
3. **[Medium] L4 feels puny & Classic reads as grey rock** — **Code-only:** raise counts to `4/5/6` (L4/5/6) with `±12/15/18 px` spread; **repaint** Classic sheet to dusty ice-blue with bright facets.
4. **[Low] Dark-navy shards lose contrast at 100%** — **Repaint** brighter `#E6FAFF` leading edges; **code** boost: `alpha 0.30` pale-cyan additive trail (`28 px`).
