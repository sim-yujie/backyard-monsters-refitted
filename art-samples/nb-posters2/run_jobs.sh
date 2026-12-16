#!/bin/bash
# Run Codex image jobs in parallel (max 4): bash run_jobs.sh krallen/m1 madness/m1 ...
# Refs per poster as in make_prompts.py. Stops launching new jobs if a usage limit shows up.
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
refs() { case "$1" in
  krallen) echo "$H/refs/finish-posters-$2.png $H/refs/krallen-ref.png $H/refs/yard-ref.png";;
  madness|weekend) echo "$H/refs/finish-posters-$2.png $H/refs/monsters-ref.png $H/refs/yard-ref.png";;
  rookie) echo "$H/refs/finish-posters-$2.png $H/refs/bob-ref.png $H/refs/yard-ref.png";;
esac; }
running=0
for job in "$@"; do
  if grep -lq "usage limit" $H/*/[mc]*/codex.log 2>/dev/null; then echo "LIMIT seen; not starting $job"; continue; fi
  poster=${job%%/*}; look=modern; [[ ${job##*/} == c* ]] && look=classic
  ( bash $S/run_codex.sh $H/$job $(refs $poster $look) > /dev/null 2>&1; echo "done $job: $(tail -1 $H/$job/codex.log) $(ls $H/$job/*.png 2>/dev/null | tr '\n' ' ')" ) &
  running=$((running+1))
  if [ $running -ge 4 ]; then wait -n; running=$((running-1)); fi
done
wait
