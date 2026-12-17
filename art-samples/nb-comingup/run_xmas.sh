#!/bin/bash
# Runs the Christmas concept jobs in parallel: bash run_xmas.sh xa xb xc (refs from <job>/refs.txt)
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-comingup/art-samples/nb-comingup
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
for job in "$@"; do
  refs=$(for r in $(cat $H/xmas/$job/refs.txt); do echo -n "$H/refs/$r "; done)
  ( bash $S/run_codex.sh $H/xmas/$job $refs > /dev/null 2>&1; echo "done $job: $(tail -1 $H/xmas/$job/codex.log) $(ls $H/xmas/$job/*.png 2>/dev/null | tr '\n' ' ')" ) &
done
wait
