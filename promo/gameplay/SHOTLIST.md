# Gameplay trailer: shot list (11 Dec 2026, helper trailer-gameplay)

Cuts: review-desk/img/tg-cut-1.mp4 (music comeback-06) and tg-cut-2.mp4 (music comeback-08). The picture is the same in both.
45.0 s, 1920x1080, 60 fps, h264 + AAC, -14.6 LUFS. Edit lists: edl/cut1.json, edl/cut2.json. Build: tools/edit.py.
All footage is real game footage, Modern look, Quality High. It was filmed frame by frame at 60 fps and 3840x2160 in the test database copy (trailer_gameplay_db), logged in as yardtester.
The sound is the music plus the game's own effect files. Each effect is placed at the moment the game asked for it while filming (the page's `__effectsLog`).

| Time (s) | Beat | On screen | Clip (raw/clips) | Yard / account |
|---|---|---|---|---|
| 0.00-2.48 s | Hook | Pokeys and Octo-oozes swarm the walled Town Hall; Tesla arcs, Sniper shots; punch-in at 1.3 s | hook3 | yardtester, "hook" layout (Town Hall, inner walls, Teslas, Snipers, Aerial Defense), Baiter test |
| 2.48-4.98 s | Hook | Closer on the bottom wall ring and a Tesla; punch-in at 1.5 s | hook3 | same |
| 4.98-12.48 s | Build | 7-stage timelapse from one fixed camera: starter yard, then wood, stone, gold and black walls; towers, traps, Laser and Aerial Defense; Town Hall 2 to 10; 0.2 s dissolves on the beat | tl1-tl7 | yardtester, stages written by tools/stage.mjs |
| 12.48-14.98 s | Build | Yard Planner: a building dragged, then the Blueprint view. Callout "Plan Your Yard" | planner1 | yardtester full yard |
| 14.98-16.48 s | Revamped | Baiter "test attack" window being filled (Krallen row cropped out). Callout "Test Your Defenses" | baiterui1 | yardtester |
| 16.48-17.98 s | Revamped | Baiter test dock: D.A.V.E. row filled, tap on the ground, raiders land | clD | yardtester, Baiter test |
| 17.98-20.98 s | Revamped | Map Room 2: camera glides into the fog-of-war clouds. Callout "New Fog of War" | fog1 | yardtester's map (only test-account names show) |
| 20.98-22.98 s | Revamped | Champion Cage Mode tabs: Offensive / Defensive / Hybrid. Callout "Attack or Defend" | cage1 | yardtester (Fomor) |
| 22.98-24.98 s | Revamped | Gorgo (Offensive) lands with Chest Pound and fights | clB | Baiter test |
| 24.98-27.98 s | Climax | D.A.V.E.s and Pokeys charge into Railgun/Tesla fire; Gorgo smashes a tower | clD, clB | Baiter test, climax layout (bunkers stocked) |
| 27.98-28.98 s | Climax | STOP: freeze on Gorgo's impact flash, slow push; effects silent | clB (freeze) | |
| 28.98-37.98 s | Climax | Rapid cuts (0.75-1 s): fire blast, railgun, Gorgo smash, red blasts, Tesla zaps, D.A.V.E. close, flash, Fomor defending, aftermath; punch-ins on hits | clB, clD, hook3 | |
| 37.98-45.00 s | End card | Slow pan over the full Modern yard, darkened and softened; "Backyard Monsters Revamped / Play Free in Your Browser Now / bymrevamped.com"; the game's birds and breeze under the music's tail | endpan | yardtester |

Not in the cut: Magma and Quake Towers (Inferno-only buildings; an honest Inferno raid could not be started on film), a visibly separate Monster Bunker opening, Project X in close-up.
Also filmed but not used: raid1 (a real Kozu wild-monster raid, 306 monsters; too small in frame), clA and clC (flawed takes).

## Polish pass: cuts 3 and 4 (owner feedback, 11 Dec)
Cut 3 uses comeback-06 and cut 4 uses comeback-08; the picture is the same in both. Edit lists: edl/cut3.json and cut4.json.
All champions are level 6 with all three crystal unlocks (Baiter "power" 3), set to Offensive, each filmed in its own Baiter test.
- 4.98-10.98: timelapse stages 1-5 and 7 (stage 6, which looked almost the same as 7, is dropped). 10.98-12.98: Yard Planner drag, then Blueprint.
- 12.98-14.38: Baiter window. 14.38-16.18: tight crops of the raiders landing (D.A.V.E.s, then Gorgo and the second wave).
- 16.18-19.18: fog. 19.18-21.58: Champion Cage Modes. 21.58-22.98: Drull lands; his Obsidian Hide label shows.
- 22.98-27.98: the raid builds. 27.98-28.98: STOP on Korath facing the defending Fomor.
- 28.98-30.98: KORATH'S INFERNO PLUME (Breath of Fire, which aims at flyers: here the yard's Fomor), korath3 at half speed (filmed at 120 fps), punch-in.
- 30.98-32.48: Gorgo's Chest Pound (sig1, 120 fps, at 0.6 speed). 32.48-33.98: Drull's bite attack. 33.98-35.48: Korath wide, a second plume.
- 35.48-36.98: Fomor's Healing Mist over his group. 36.98-37.98: Korath's plume again. 37.98-45: end card.

## Pass 3: free music, south rows gone, four more abilities (owner, 11 Dec)
Cuts: review-desk/img/tg-cut-free-01.mp4 … tg-cut-free-07.mp4, one per free track (archive/free-music), same picture in all seven.
Edit list: edl/cut5.json (cut 3's structure); edl/free-NN.json add the track and its credit line. Build: `tools/free_cuts.py edl/cut5.json`.
- Music: each track's 45 s cut has its biggest hit on 29.0 s (the plume). 04 was recut at 60.20 s in the original (its README cut hit at 28.75).
  CC BY tracks (01, 02, 05, 06, 07) carry their README credit line, small, on 42.0-45.0 s of the end card. Mixkit 03/04: none.
- Yard: stage.mjs drops ids >= 9000 (the 10 fort buildings south-west of the walls) from every layout. Re-filmed with it:
  tl1-5, tl7, endpan, planner1, cage2, raid2 (replaces clB/clD), and all new champion takes.
- New champion takes (Baiter test, L6, 3 crystal unlocks, Offensive). `solo` layout (empty bunkers, no Black Spurtz Cannons) and the
  yard's own Fomor benched for drull8/fomor2, so the abilities are not buried under defenders:
  gorgo4 (Chest Pound ring centred, Ground Slam), korathF1 (Fists of Doom), drull8 (Twin Bite, tracked camera), fomor2 (Acid Spit, Healing Mist, Bubble).
- Champion run: 28.98 Korath's Inferno Plume (korath3, unchanged) · 30.98 GORGO GROUND SLAM · 32.23 KORATH FISTS OF DOOM ·
  33.48 DRULL TWIN BITE · 34.73 FOMOR ACID SPIT · 35.98 Fomor Healing Mist + Bubble · 36.98 Korath plume again · 37.98 end card.
- Gorgo's Chest Pound now lands centred at 23.98 (gorgo4); the 31 s ring that ran off the left edge is gone.

## Pass 4: cut to 07 "Call to Adventure", no freeze, no slow motion, Build Your Empire (owner, 11 Dec)
Cuts: review-desk/img/tg-cut-07b.mp4 (main) and tg-cut-07c.mp4 (empire as separate beats). Edit lists edl/cut07b.json, cut07c.json.
Build: `tools/cut07.py b c`. Music: archive/free-music/07-call-to-adventure-45s.mp3 (original 161.50-206.50, unchanged window).
07's grid: 167.2 BPM; cuts sit on its half-time pulse (0.71785 s) anchored on 29.00 s (orig 190.50). Biggest moment: the build
breaks into full orchestra at 27.56 s (orig 189.06, +4 dB, strongest onset of the window), full level from the 29.00 downbeat.
Every clip plays at its filmed speed; no freeze frames. Shortest shot 1.436 s (2 pulses). New takes: hook5 (full yard, game zoom 1.0),
tlb1/3/5/7 (2 s stages, camera pulls back as the yard grows), raid5 (wide raid, Gorgo's Chest Pound), camp2 (yardtester's real
attack on a Dreadnaut camp), emp2/emp3 (Map Room 2 moves), take1 (real takeover, not used: the game leaves the map for the new outpost).

| Time (s) | 07b shot | Clip |
|---|---|---|
| 0.00-5.31 | Hook: the whole yard under attack from four sides, slow push | hook5 |
| 5.31-10.34 | Build: 4 stages, 0.25 s dissolves, camera pulls back | tlb1, tlb3, tlb5, tlb7 |
| 10.34-12.49 | Yard Planner, "Plan Your Yard" | planner1 |
| 12.49-15.36 | Baiter window, test raiders land, "Test Your Defenses" | baiterui1, raid2 |
| 15.36-16.80 | yardtester's real attack on a Dreadnaut camp | camp2 |
| 16.80-21.82 | Map: from that camp (now his outpost) pull out over ~460 outposts and ~170 yards to the fog of war, "Build Your Empire" | emp3 |
| 21.82-23.97 | Champion Cage modes, "Attack or Defend" | cage2 |
| 23.97-26.85 | Wide raid: Gorgo's Chest Pound ring, the charge on the west walls | raid5 |
| 26.85-29.72 | Korath fights the Fomor, Inferno Plume erupts 27.56, next burst on 29.0 | korath3 |
| 29.72-36.90 | Gorgo Ground Slam, Korath Fists of Doom, Drull Twin Bite, Fomor Acid Spit + Healing Mist + Bubble (one take) | gorgo4, korathF1, drull8, fomor2 |
| 36.90-38.33 | The big blast | raid2 |
| 38.33-45.00 | End card + 07 credit (42-45) | endpan |
07c differs only at 15.36-21.82: emp2 (glide off the fog over the crowded map, caption) · camp2 · emp3 tail (pull-out to the fog ring).
