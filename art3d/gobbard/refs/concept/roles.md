# Inferno roster: roles and gaps (from web/src/game/combat/rules/combatStatsData.ts MONSTER_PROPS, specialMoves.ts, monsterCatalogue.ts)

Numbers are level 1 -> level 6. Space = housing space. Speed in game units (Pokey 1.2, Bolt 2.5-3.2).
Target groups: Any (1), Walls (2, x2 dmg to walls), Resources (3, loots x2), Towers (4, x2 dmg to towers), Bunkers-in-use (6).

| Id | Name | Moves | Targets | Speed | HP | Damage | Space | Role | Infernal Lab gift |
|---|---|---|---|---|---|---|---|---|---|
| IC1 | Spurtz | ground | any | 1.2 | 400-550 | 160-350 | 15 | cheap fodder | Fury (ramps up over time) |
| IC2 | Zagnoid | ground | towers | 1.8 | 1,500-3,600 | 80-110 | 15 | cheap tower soak / tank | Regeneration |
| IC3 | Malphus | jumps walls | resources | 3.2 | 450-620 | 100-140 | 15 | fast looter | Dodge |
| IC4 | Valgos | burrows | walls | 2.0 | 2,000-4,000 | 490-775 | 30 | wall breaker | Wall Crusher (hits extra walls) |
| IC5 | Balthazar | flies (hit by every tower) | bunkers in use | 4.5 | 3,200-5,600 | 600-930 | 40 | fast flyer, monster hunter | Monster Hunter x2/x3 |
| IC6 | Grokus | ground | resources | 1.3-1.6 | 7,600-12,500 | 400-550 | 50 | loot tank | Shockwave (building splash) |
| IC7 | Sabnox | ground, range 240 | towers | 1.7-2.2 | 1,120-2,200 | 700-1,350 | 80 | ranged tower killer | Burn |
| IC8 | King Wormzer | burrows | any | 2.5-3.0 | 6,200-16,000 | 1,200-2,500 | 100 | heavy burrowing assault | Quake Splash |

Inferno tower ranges (top level): Laser 175, Cannon 220, Monster Bunker 300-450, Sniper 348, Tesla 360, Railgun 380, Aerial Defense 400 (hits flyers).

## What the surface has that Inferno does not
- HEALERS: Zafreeti (C15, flying, 8,000 HP, heals 400-1,000, 200 space) and Vorg (C16, flying, 750 HP, heals 60-110 fast, 60 space). Inferno has NO healer or support of any kind.
- RESURRECTION: Rezghul (C19) raises dead monsters as zombies. None in Inferno.
- RANGED FLYER: Teratorn (C14, flies, range 150, any target). Inferno's only flyer (Balthazar) is melee.
- LONG-RANGE SIEGE on any building: D.A.V.E. rockets (Lab). Inferno's only ranged monster (Sabnox) attacks towers only.
- SPLITTER / swarm: Slimeattikus (C17). None in Inferno.
- Nothing in either roster weakens or disables defences (a debuffer); Inferno only out-tanks them (Zagnoid, Grokus).

## The 3 roles proposed for monster 1 (unlocks at Pit floor 10)
A. HEALER (flying support): heals the monsters around it; the first Inferno support monster. Nearest: Vorg.
B. SIEGE MORTAR (ground, long range, any building, splash): lobs magma over walls from 280 range, outranging Cannon (220) and Laser (175). Nearest: Sabnox (240, towers only).
C. TOWER SMOTHERER (ground tank, debuffer): walks to towers and vents a soot cloud; towers inside it fire slower and see less far. Nearest: Zagnoid (tower soak).
