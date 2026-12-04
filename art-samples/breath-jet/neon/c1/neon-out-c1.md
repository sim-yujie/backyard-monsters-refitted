### 1. Verdict & Ranking

**Ranking: 1. b Magma Torrent | 2. a Cinder-Wedge**

- **b Magma Torrent (Modern & Classic):** **Yes**—reads as heavy molten breath from Korath's mouth and matches Krampus's ice-shard weight bar at 100% zoom and in Classic's painted look. **Fomor's face:** readable on all attacks (L4, L6, 100%), **buried** on side-on defense (Modern & Classic def-L6, f1–3) by the thick jet head and `0.88`-alpha burst.
- **a Cinder-Wedge (Modern & Classic):** **No (Modern) / Partial (Classic)**—too narrow and straight-cored in Modern (welding-torch spear, under Krampus's weight); better palette blend in Classic, still pinched at the mouth and drags off-mouth when Korath drops. **Fomor's face:** readable across all views (slight cheek veil on Modern att-L6).

### 2. Owner Quotes

- **a Cinder-Wedge:** "Keeps Fomor readable, but reads like a thin torch beam rather than molten breath—and lingers after Korath drops."
- **b Magma Torrent:** "Has real molten weight next to Krampus's ice shard at 100% zoom; trim its impact size so Fomor's face survives side-on shots."

### 3. Ranked Problems & Code-Only Fixes

**b Magma Torrent**
1. **Side-on face burial (Modern/Classic def-L6, f1–3):** Cap long-span jet width scale at `0.78`; cut burst to `0.66 x 0.76` at `0.65` alpha; pull burst `-14 px` back along the beam.
2. **Muddy fade smear (Modern 100% att-L6 f5, att-L4 f5):** Cut fade by `90 ms` (max `100 ms`), drop smoke alpha to `0.22`, taper fade width scale to `0.60`.
3. **Close-range bonfire & low origin (Modern att-L6 f3–4):** Shift crouch mouth anchor `+12 px` forward, `+8 px` up; taper base width scale to `0.55` (keep `0.72` tip cap).
4. **Sharp radial sparks in Classic (att/def-L6):** Cut spark pieces `12 -> 8`, length scale `0.70`, alpha `0.75`.

**a Cinder-Wedge**
1. **Outlasts breath pose (Modern/Classic def-L6, f4–5):** Cut duration `160 ms` (stop `100 ms` pre-crouch; fade `<= 80 ms`) and freeze mouth origin during fade.
2. **Pinched nozzle & thin beam (all strips):** Raise nozzle min width `+10 px` (`14 px` floor), mid-span width scale `1.35`, core width scale `0.65`, add `4` crust-ribbon pieces.
3. **Stamped impact ring (def-L6, Classic att-L4):** Scale ring `0.75`, swap to `2` asymmetric flare pieces at `0.72` alpha with `±8 px` jitter every `60 ms`.
4. **Short-span smudge (Modern att-L6 f2–3):** Below `90 px` span, cap width scale `0.65`, pull burst `-10 px`, core alpha `0.80`.

### 4. Show the Owner As Is?

- **a Cinder-Wedge:** **No**
- **b Magma Torrent:** **No** (close—ship after fix #1 clears def-L6's face occlusion)
