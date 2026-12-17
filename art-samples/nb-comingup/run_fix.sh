#!/bin/bash
# Fix pass: bash run_fix.sh xa xb xc (refs from <job>2/refs.txt + refs/take1-<job>.png last)
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-comingup/art-samples/nb-comingup
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
for job in "$@"; do
  refs=$(for r in $(cat $H/xmas/${job}2/refs.txt); do echo -n "$H/refs/$r "; done)
  mkdir -p $H/xmas/${job}2/in && cp $H/refs/take1-$job.png $H/xmas/${job}2/in/take1.png
  ( bash $S/run_codex.sh $H/xmas/${job}2 $refs $H/xmas/${job}2/in/take1.png > /dev/null 2>&1; echo "done ${job}2: $(tail -1 $H/xmas/${job}2/codex.log) $(ls $H/xmas/${job}2/*.png 2>/dev/null | tr '\n' ' ')" ) &
done
wait
