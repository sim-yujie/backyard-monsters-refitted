#!/bin/bash
# Cut one take's sheet into the six buttons at phone size (@2x = 120 px tall, Build 160): bash cut.sh a-banner/t1 [extra cut_sheet args]
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
d="$1"; shift
python3 $S/cut_sheet.py "$d/sheet.png" --cols 3 --rows 2 --out "$d/out" \
  --names modern-map,modern-build,modern-more,classic-map,classic-build,classic-more --height 60,80,60,60,80,60 "$@" | tail -8
