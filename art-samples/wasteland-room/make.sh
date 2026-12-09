#!/bin/bash
# The Frozen Wasteland map room, round 3 concepts (helper wasteland-map-r3, 9 Dec 2026). Every command, in order. Run here.
# Codex gpt-6.1-sol paints; this folder cuts and writes game files. refs/ (not committed): mr2.png + mr2-zoom.png (in-game
# Map Room 2 shots, yardtester), frost-approved.png + frost-ingame.png (worktrees/frost-buildings refs), portal-a-modern.png
# (the Frostmaw portal's take A on grass), townhalls-modern.png (townhall top.new1/3/5/7/10@2x side by side).
set -e
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
bun yards.ts > yards.json            # the 43 yards' snowflake points ("seal" layout)
python3 guide.py                     # guide-a/b/c.png: paths + clearings where the game puts the yards
bash $S/run_codex.sh jobs/a-bg guide-a.png refs/mr2.png refs/frost-approved.png refs/portal-a-modern.png
bash $S/run_codex.sh jobs/b-bg guide-b.png refs/mr2-zoom.png refs/frost-approved.png
bash $S/run_codex.sh jobs/c-bg guide-c.png refs/mr2.png refs/mr2-zoom.png
bash $S/run_codex.sh jobs/a-mk refs/frost-approved.png refs/frost-ingame.png refs/portal-a-modern.png
bash $S/run_codex.sh jobs/b-mk refs/frost-approved.png
bash $S/run_codex.sh jobs/c-mk refs/townhalls-modern.png refs/frost-approved.png refs/portal-a-modern.png
bash $S/run_codex.sh jobs/badges refs/frost-approved.png
for n in a b c; do bash $S/run_codex.sh jobs/$n-tile jobs/$n-bg/$n-bg.png; done   # the land round each painting
# The paintings drift a little from their guides: find the clearings, fit centre + radii (roomConcepts.ts takes them).
for n in a b c; do python3 spots.py $n; python3 fit.py $n; done
for n in a b c; do python3 $S/cut_sheet.py jobs/$n-mk/$n-mk.png --cols 3 --rows 2 --out cut-$n --names drift,hollow,gate,keep,throne,flag; done
python3 $S/cut_sheet.py jobs/badges/badges.png --cols 3 --rows 2 --out cut-badges --names open,locked,waiting,call,cleared,throne
python3 game_files.py a b c badges
