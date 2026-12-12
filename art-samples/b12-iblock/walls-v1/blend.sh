#!/bin/bash
# blend.sh <look> <mode> [states] : one walls.py run holding a GPU lock (helper rules)
R=/home/yujiesim/Coding/backyard-monsters-refitted
cd "$(dirname "$0")"
while true; do
  if mkdir $R/blender-lock-0 2>/dev/null; then L=0; break; fi
  if mkdir $R/blender-lock-1 2>/dev/null; then L=1; break; fi
  sleep 60
done
trap "rmdir $R/blender-lock-$L" EXIT
CUDA_VISIBLE_DEVICES=$L ~/.local/bin/blender -b --factory-startup -P walls.py -- "$@" > work/blend-$1-$2.log 2>&1
grep -i "error\|Traceback\|DONE\|CONTACT\|STATE\|line [0-9]\|device" work/blend-$1-$2.log | grep -v "^Fra:" | head -${PB_LINES:-40}
