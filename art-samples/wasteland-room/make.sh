#!/bin/bash
# The Frozen Wasteland map room, the Glacier Diorama (owner's pick, 9 Dec 2026). Every command, in order. Run here.
# Round 3 (helper wasteland-map-r3) painted the Modern wide look; round 4 (wasteland-map-r4) the Modern tall painting
# for upright phones and iPads and the whole Classic look. Codex gpt-6.1-sol paints; this folder cuts and writes game files.
# refs/ (not committed): mr2.png (in-game Map Room 2, yardtester), frost-approved.png + frost-ingame.png +
# classic-frost-approved.png (worktrees/frost-buildings refs), portal-a-modern.png (the Frostmaw portal, take A),
# inferno-cavern-modern-classic.png (one Inferno building in both looks, for the Classic repaints).
set -e
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
bun yards.ts > yards.json            # the 43 yards' snowflake points ("seal" layout)
python3 guide.py                     # guide-wide.png (3/4 view) and guide-tall.png (steeper camera, portrait)
# Modern.
bash $S/run_codex.sh jobs/a-bg guide-wide.png refs/mr2.png refs/frost-approved.png refs/portal-a-modern.png
bash $S/run_codex.sh jobs/tall guide-tall.png jobs/a-bg/a-bg.png
bash $S/run_codex.sh jobs/a-mk refs/frost-approved.png refs/frost-ingame.png refs/portal-a-modern.png
bash $S/run_codex.sh jobs/badges refs/frost-approved.png
bash $S/run_codex.sh jobs/a-tile jobs/a-bg/a-bg.png
# Classic: each Modern picture repainted in the Flash look, everything kept in place.
bash $S/run_codex.sh jobs/k-bg jobs/a-bg/a-bg.png refs/classic-frost-approved.png refs/inferno-cavern-modern-classic.png
bash $S/run_codex.sh jobs/k-tall jobs/tall/tall.png refs/classic-frost-approved.png refs/inferno-cavern-modern-classic.png
bash $S/run_codex.sh jobs/k-mk jobs/a-mk/a-mk.png refs/classic-frost-approved.png refs/inferno-cavern-modern-classic.png
bash $S/run_codex.sh jobs/k-tile jobs/k-bg/k-bg.png
# The paintings drift a little from their guides: find the clearings, fit centre + radii (mapRoom.ts ROOM_PAINTING takes them).
python3 spots.py modern-wide jobs/a-bg/a-bg.png wide && python3 fit.py modern-wide jobs/a-bg/a-bg.png wide
python3 spots.py modern-tall jobs/tall/tall.png tall && python3 fit.py modern-tall jobs/tall/tall.png tall
python3 spots.py classic-wide jobs/k-bg/k-bg.png wide 150 && python3 fit.py classic-wide jobs/k-bg/k-bg.png wide
python3 spots.py classic-tall jobs/k-tall/k-tall.png tall 150 && python3 fit.py classic-tall jobs/k-tall/k-tall.png tall
python3 $S/cut_sheet.py jobs/a-mk/a-mk.png --cols 3 --rows 2 --out cut-a --names drift,hollow,gate,keep,throne,flag
python3 $S/cut_sheet.py jobs/k-mk/k-mk.png --cols 3 --rows 2 --out cut-k --names drift,hollow,gate,keep,throne,flag
python3 $S/cut_sheet.py jobs/badges/badges.png --cols 3 --rows 2 --out cut-badges --names open,locked,waiting,call,cleared,throne
python3 game_files.py modern classic badges
