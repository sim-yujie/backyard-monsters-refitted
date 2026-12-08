#!/bin/bash
# Frostmaw defences, CLASSIC game files (helper frost-classic-r2, 9 Dec 2026). Every command, in order. Run from here.
# Owner (desk frost-classic-r1): style B "Refreshed Flash" for all seven; the Mortar and the Lance turn by a re-render.
# takeb/ holds round 1's kept take B cuts (branch art/frost-classic, art-samples/frost-classic/cut, the Spire's b2).
set -e
UV="uv run --no-project --with numpy --with pillow python -I"
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts

## 1. The static five's damaged and destroyed looks: one rough Codex (sol) pass, two sheets
damaged() {
  python3 tools/dmg_refs.py                      # refs/dmg-<item>.png: take B tiers + the Modern damaged/destroyed
  python3 tools/dmg_prompts.py                   # jobs/d1-spire-beacon, jobs/d2-hush-wall
  bash $S/run_codex.sh jobs/d1-spire-beacon refs/flash-towers-4x.png refs/classic-frost-approved.png refs/dmg-spire.png refs/dmg-beacon.png
  bash $S/run_codex.sh jobs/d2-hush-wall refs/flash-towers-4x.png refs/classic-frost-approved.png refs/dmg-hush.png refs/dmg-wall.png
  python3 tools/cut.py d1-spire-beacon 4 2 spire-t1-damaged,spire-t2-damaged,spire-t3-damaged,spire-destroyed,beacon-t1-damaged,beacon-t2-damaged,beacon-t3-damaged,beacon-destroyed 0 --cells w84,w78,w70,w94,w78,w71,w86,w88
  python3 tools/cut.py d2-hush-wall 4 2 hush-t1-damaged,hush-t2-damaged,hush-t3-damaged,hush-destroyed,wall-damaged,wall-destroyed,x1,x2 0 --green --cells w93,w78,w85,w95,w42,w61,w10,w10
  rm -f cut/x1* cut/x2*
  python3 tools/fit_size.py                      # each piece as big as the Modern one it copies (box area)
}

## 2. The static five's game files (top.c<n>...), on the Modern shadows
static() { $UV static_export.py; }

## 3. The Mortar and the Lance: neon's rigs re-rendered with the Classic light/material (classic3d.py, GPU lock),
##    then graded (grade.py) and cut into the Modern strips' exact boxes (turn_export.py)
turning() {
  bash render_classic.sh mortar
  bash render_classic.sh lance
  $UV turn_export.py mortar
  $UV turn_export.py lance
}

## 4. Into the game: the TS table, the Low/Medium copies
wire() {
  python3 write_ts.py
  (cd ../../../web && npx vite-node tools/building-copies/list-art.ts > tools/building-copies/art-uses.json)
  (cd ../../../web && python3 tools/building-copies/make_copies.py $(python3 -c "
import json; u=json.load(open('tools/building-copies/art-uses.json'))
print(' '.join(k for k in u if '.c' in k.split('/')[-1] and any(f in k for f in ['frostspire','aurorabeacon','hushtotem','rimewall','icespiketrap','snowballmortar','iciclelance'])))"))
}

"${@:-static}"
