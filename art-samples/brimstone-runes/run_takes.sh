#!/bin/bash
# bash run_takes.sh <m|c> : Codex sol paints takes 1-3 of one look, waiting out a used-up quota.
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
A=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/rune-art/art-samples/brimstone-runes
cd $A
if [ "$1" = m ]; then refs="refs/concept-sigil-ring.png refs/modern-sharp.png refs/modern-hall.png refs/modern-blast.png"
else refs="refs/concept-sigil-ring.png refs/classic-sharp.png refs/classic-hall.png refs/classic-magma.png"; fi
for n in 1 2 3; do
  job=$1$n
  [ -f $job/sheet.png ] && continue
  for try in $(seq 1 12); do
    bash $S/run_codex.sh $job $refs > /dev/null
    if [ -f $job/sheet.png ]; then echo "$job done $(date +%H:%M)"; break; fi
    if grep -q "usage limit" $job/codex.log; then echo "$job quota $(date +%H:%M), waiting"; sleep 600; else echo "$job failed $(date +%H:%M)"; tail -3 $job/codex.log; break; fi
  done
done
