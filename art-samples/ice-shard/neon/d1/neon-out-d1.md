### 1. Three Directions

To match [korath-jet-ingame-strip.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/ice-shard/art-samples/ice-shard/neon/d1/korath-jet-ingame-strip.png), Krampus's ice needs **dark-framed mass**: deep glacier-navy shadow facets and dark slate frost-vapor replacing Korath's soot so it pops off both muddy grass and blue-purple Fomor.

**A. Permafrost Lance** *(Bridging Cryo-Cone)*
- **Player sees:** Krampus's head erupts in jagged ice (`0–70 ms`), blasting a thick, crystal-studded cryo-cone straight into Fomor (`70–290 ms`) that clamps onto the dragon in a spiked frost crescent before shattering into ice chunks and dark fog (`290–460 ms`).
- **Sheet:** 4 tapered cryo-cone wedges (2.6:1, **4-frame flipbook**, blocky ice bevels inside a dark slate gale); muzzle ice collar (1.1:1); impact frost crescent (1:1); 2 dark frost puffs (1.2:1); splinter cluster (1.5:1).
- **Code motion:** Cone **stretches** head-to-flyer (punches out `0–70 ms`, cycles 4 frames `70–290 ms`, narrows/fades `290–460 ms`); muzzle stamps at head; crescent scales onto target; 2 puffs + 2–3 splinter clusters spawn on breakup. Scale: **L4** 0.88x, **L5** 1.00x, **L6** 1.15x + extra splinter burst.

**B. Glacier Volley** *(Heavy Crystal Salvo)*
- **Player sees:** A dark-rimmed frost crown snaps at Krampus's horns (`0–60 ms`), firing a staggered salvo of broad, chisel-faceted stalactites straight across the gap trailing heavy rime wakes (`40–250 ms`), hammering Fomor in rapid crystal shatters (`190–430 ms`).
- **Sheet:** 3 broad-shouldered crystal harpoons (3:1, 3 static variants echoing [krampus-L6-portrait.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/ice-shard/art-samples/ice-shard/neon/d1/krampus-L6-portrait.png)'s horns); muzzle frost-burst (1.2:1, **3-frame flipbook**); impact shatter crown (1:1, **4-frame flipbook**); 2 rime puffs (1.4:1); ice-chip cluster (1.3:1).
- **Code motion:** Shards **fly** unstretched with ±7 px lane spread and 2 fading wake puffs each; every hit spawns a rotated shatter flipbook + spinning chips. Count/stagger/scale: **L4** 3 (45 ms, 0.90x), **L5** 4 (40 ms, 1.00x), **L6** 5 (35 ms, 1.12x).

**C. Rime Harpoon & Cage** *(Siege Javelin + Frostbite Lock)*
- **Player sees:** Krampus conjures one colossal barbed ice obelisk (`0–70 ms`) that rockets straight into Fomor pulling a thick frozen wake (`70–210 ms`), impaling the dragon in a jagged crystal cage that fractures outward (`210–480 ms`).
- **Sheet:** Colossal barbed harpoon (2.8:1, **2-frame flipbook**, facet glint); tapered freeze-wake (3:1, **2-frame flipbook**); crystal-cage impale burst (1:1, **4-frame flipbook**); dark rime puff (1.2:1); debris cluster (1.3:1).
- **Code motion:** Harpoon **flies** straight while wake **stretches** head-to-tail, then collapses into hit; cage flipbook stamps over Fomor with 2 debris bursts. Scale: **L4** 0.90x, **L5** 1.02x + extra puff, **L6** 1.16x + doubled rotated cage spikes.

### 2. Palettes *(Dark Anchor → Mid Facets → Specular Core + Vapor)*

- **A. Permafrost Lance:** Modern `#0C1A2E`, `#18426E`, `#1F7BD6`, `#49D5FF`, `#E8FAFF`, `#243447` | Classic `#1D2A38`, `#355066`, `#5A7F96`, `#8EB4C4`, `#D2E2E8`, `#465766`
- **B. Glacier Volley:** Modern `#091936`, `#154799`, `#2288EB`, `#64E1FF`, `#F0FCFF`, `#293D54` | Classic `#1B293D`, `#365270`, `#5C7E9C`, `#94B2C7`, `#D8E4EB`, `#485A6B`
- **C. Rime Harpoon & Cage:** Modern `#0B1726`, `#164F6B`, `#2094B8`, `#70F0F5`, `#EEFFFF`, `#263845` | Classic `#1C2930`, `#37545E`, `#5B808A`, `#92B3B8`, `#D5E4E6`, `#495A61`

### 3. Takes "a" & "b" + Expected Winner

- **Paint "a" = Permafrost Lance** and **"b" = Glacier Volley.** This gives the owner maximum strategic contrast: a Korath-mirroring bridging cryo-beam versus a literal multi-shard flying barrage.
- **Expected winner: Permafrost Lance ("a").** It inherits [korath-wedge-sheet.png](file:///home/yujiesim/Coding/backyard-monsters-refitted/worktrees/ice-shard/art-samples/ice-shard/neon/d1/korath-wedge-sheet.png)'s proven screen weight and pipeline—filling all 165–185 world px with a thick, dark-rimmed sculpted wedge for ~280 ms so it reads unmistakably at 100% zoom, separates cleanly off Fomor, and naturally sells the lingering chill/frostbite on a 1 s cadence.

### 4. Biggest Risk & Painting Prompt Guardrail

- **Permafrost Lance — Risk:** Reading as **lightning or a laser**. *Guardrail:* Forbid zig-zags, forks, arcs, and uniform glowing tubes; require a wide tapering wedge of chunky 3D crystal bevels rimmed with dense painterly dark-slate clouds.
- **Glacier Volley — Risk:** Shrinking into thin pale darts or a dashed line at 100% zoom. *Guardrail:* Mandate bulky broad-backed stalactites (max 3:1, blunt jagged bases, no needles), ≥35% deep navy shadow planes, and opaque mist puffs with zero neon glow or white outlines.
- **Rime Harpoon & Cage — Risk:** Reading as a flat sticker arrow with a thin speed-line. *Guardrail:* Require rough-hewn, asymmetrically chipped glacial planes, recessed navy fissures, zero uniform outlines, and a thick cloud-and-chunk wake.
