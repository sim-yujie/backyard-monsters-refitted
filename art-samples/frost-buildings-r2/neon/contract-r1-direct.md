# Contract: Frostmaw Town Hall + Storage Silo, CLASSIC look: art direction (advice only)

## Goal

You are the art director for Backyard Monsters Revamped (a remake of the 2009 Flash game). The game has one
global Classic/Modern switch. Classic = the refreshed 2009 Flash look; Modern = clean modern 3D renders.

The owner picked two new buildings for the Frostmaw (frost tribe) yards: Town Hall **A "Glacier Dome"** and
Storage Silo **C "Tusk Cage"**. Their Modern looks are approved. Their round-1 Classic looks were rejected:
the owner said they are "almost the same as Modern; make them more Flash-like" so they read as the
refreshed-Flash Classic buildings standing beside them.

Codex (an image model) will repaint the Classic of both, 2-3 takes each, then paint damaged and destroyed
looks for both buildings in both looks. You art-direct BEFORE the paint: tell us exactly what makes the round-1
Classic not Flash-like and how to write the Codex prompt so the new Classic reads as a Flash building.

Done when: the hand-off holds the advice below. This is ADVICE ONLY.

## How to work

Read-only. Make NO edits, create no files, run no commands that change anything. Look at the pictures with
your file tools, compare them at full size, and write your answer in the hand-off.

## Read first (all in `art-samples/frost-buildings-r2/`)

- `r1/r1-vs-real-classic.png`: left to right at in-game size x2: round-1 TH A Modern (approved), round-1 TH A
  Classic (rejected), the REAL Classic Town Hall 10, round-1 Silo C Modern (approved), round-1 Silo C Classic
  (rejected), the REAL Classic Silo.
- `r1/th-a-m.png`, `r1/th-a-c.png`, `r1/silo-c-m.png`, `r1/silo-c-c.png`: the same round-1 pictures at full
  Codex resolution.
- `refs/classic-th.png`: the real Classic Town Hall, levels 6, 8, 9, 10 (2x).
- `refs/modern-vs-classic.png`: the real Town Hall 10 and Storage Silo, Modern beside Classic (the same building,
  the two renderings): this is the transformation we want for the frost buildings.
- `refs/classic-damage.png`: real Classic Town Hall damaged/destroyed and Silo intact/damaged/destroyed.
- `refs/modern-damage.png`: real Modern painted Under Hall and 3D Silo, intact/damaged/destroyed.
- `r1/r1-classic-prompt.txt`: the round-1 Classic prompt that gave the rejected result (Codex got the Modern
  picture as the "same object" reference and mostly copied it).
- `.claude/skills/game-art/style-classic.md` and `style-modern.md`: the measured style notes.

## Hand-off (write it in this shape)

1. **Why round 1 is not Flash-like**: for TH A and Silo C separately, the 4-6 concrete differences between the
   round-1 Classic and the real Classic Town Hall / Silo (rendering, edges, highlights, materials, palette,
   contrast, detail density, silhouette, size of parts), most important first.
2. **Classic direction**: 2-3 distinct Classic directions per building (e.g. how literally to borrow the Flash
   Town Hall's brass/riveted-dome vocabulary vs keep the ice), each in one line. Say which you would try first.
   The building must stay clearly the same Glacier Dome / Tusk Cage as its Modern look (same parts, shape,
   facing, footprint), only the rendering and finish change.
3. **Codex prompt text**: a ready-to-paste STYLE block (numbered points, imperative, 8-12 points) for the Classic
   repaint, specific to these two buildings, and which reference pictures to attach (from the list above; we
   can also make new sheets from the real game art). Include how to stop Codex copying the Modern picture.
4. **Damaged and destroyed**: for each building, one short brief per state per look (Modern and Classic) that
   matches how the real Town Hall and Silo show damage (what breaks, what stays, how low the destroyed pile is,
   ice-specific touches), in 2-3 lines each.
5. **Tone numbers**: target mean brightness / saturation / darkest-5% for the Classic versions, from the real
   Classic Town Hall (about 32-34% bright, 62-73% sat, dark5 7-8) and Silo (42% bright, 48% sat, dark5 19).

## Do not

- Edit, create or delete any file; commit; run shell commands that change state.
- Suggest a different building design: TH A and Silo C are chosen.
