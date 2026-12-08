#!/bin/bash
# The Frostmaw portal (Frozen Rift), round 2 (helper wasteland-map-r2, 9 Dec 2026). Every command, in order. Run from this folder.
# Codex (sol) paints; this folder only cuts and writes game files. neon was out of quota: the four briefs are the
# Codex stand-in's (docs/design/wasteland-map/codex-standin-advice-r2.md, Part 2).
set -e
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
# refs/ (not committed, copies of real art): inferno-cavern-modern-classic.png (iportal top.c5@2x.webp beside top.5.v2.png),
# frost-approved.png + frost-ingame.png (worktrees/frost-buildings/art-samples/frost-buildings/refs),
# classic-frost-approved.png + flash-towers-4x.png (worktrees/frost-classic/art-samples/frost-classic/refs),
# modern-portals.png (= jobs/m1/m1.png, for the Classic redraw).
bash $S/run_codex.sh jobs/m1 refs/inferno-cavern-modern-classic.png refs/frost-approved.png refs/frost-ingame.png
bash $S/run_codex.sh jobs/c1 refs/modern-portals.png refs/inferno-cavern-modern-classic.png refs/classic-frost-approved.png refs/flash-towers-4x.png
# One scale for all four (0.62 of the sheet): 316-370 px wide in the game, like the Inferno Cavern (363).
python3 $S/cut_sheet.py jobs/m1/m1.png --cols 2 --rows 2 --out cut-m --names a,b,c,d --height 241,199,249,243
# Classic: Codex's redraw came out close to the Modern; darker and duller by hand (stats 35-40 bright, 25-32 sat).
python3 $S/cut_sheet.py jobs/c1/c1.png --cols 2 --rows 2 --out cut-c --names a,b,c,d --height 241,199,249,243 --gamma 1.12 --sat 0.9
python3 game_files.py modern   # prints the RIFT_ART rows (web/src/game/wasteland/riftSpot.ts)
python3 game_files.py classic
