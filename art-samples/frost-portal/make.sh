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
# Critique round 1 (docs/design/wasteland-map/codex-standin-critique-r1.md): A ready; B, C, D revised.
# m2 fixed the portal read but drew them straight-on and tall; m3 = m2's prompt + the camera spelled out.
bash $S/run_codex.sh jobs/m2 refs/inferno-cavern-modern-classic.png refs/frost-approved.png refs/frost-ingame.png
bash $S/run_codex.sh jobs/m3 refs/inferno-cavern-modern-classic.png refs/frost-ingame.png refs/frost-approved.png
# Cuts: A from m1 (241 tall = 316 wide), B-D from m3 (350 wide). Like the Inferno Cavern (363 wide).
python3 $S/cut_sheet.py jobs/m1/m1.png --cols 2 --rows 2 --out cut-m --names a,b,c,d --height 241,199,249,243   # B-D replaced next
python3 $S/cut_sheet.py jobs/m3/m3.png --cols 3 --rows 1 --out cut-m --names b,c,d --height 244,244,244
# refs/modern-portals-final.png: the four final Modern takes on one 2x2 magenta sheet (snippet in the helper's log), then
# the Classic repaint with the critique's Classic fixes (c1, a plain redraw, came out too close to the Modern).
bash $S/run_codex.sh jobs/c2 refs/modern-portals-final.png refs/inferno-cavern-modern-classic.png refs/classic-frost-approved.png refs/flash-towers-4x.png
python3 $S/cut_sheet.py jobs/c2/c2.png --cols 2 --rows 2 --out cut-c --names a,b,c,d --height 241,242,243,243
python3 game_files.py modern   # prints the RIFT_ART rows (web/src/game/wasteland/riftSpot.ts)
python3 game_files.py classic
