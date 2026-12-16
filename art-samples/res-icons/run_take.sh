#!/bin/bash
# bash run_take.sh <take>: paints the six sheets of a take, three at a time.
D=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/res-icons/art-samples/res-icons; S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts; t=$1
run() { local job=$D/$1-$t; local look=$2; timeout 1200 bash $S/run_codex.sh $job $D/refs/ref-$look-ui.png $D/refs/ref-today-piles.png > /dev/null; }
run d1-modern modern & run d2-modern modern & run d3-modern modern & wait
run d1-classic classic & run d2-classic classic & run d3-classic classic & wait
ls -la $D/*-$t/*.png
