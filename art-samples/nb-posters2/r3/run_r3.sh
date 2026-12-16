#!/bin/bash
# Round-3 Codex image jobs in parallel: bash run_r3.sh krallen/r3a:take1 classic/weekend:take1 ...
# Each take folder gets <job>/prompt-<take>.txt if it exists (a repaint with a fix), else <job>/prompt.txt.
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2
R=$H/r3; R2=$H/r2
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
refs() { case "$1" in
  krallen/*) echo "$R/refs/krallen-l5-ref.png $H/refs/finish-posters-modern.png $R2/refs/yard-buildings-ref.png";;
  classic/weekend) echo "$R/refs/modern-weekend.png $R/refs/classic-look-ref.png $R/refs/flash-yard-ref.png $R2/refs/worker-yard-ref.png $H/refs/monsters-ref.png";;
  classic/madness) echo "$R/refs/modern-madness.png $R/refs/classic-look-ref.png $R/refs/flash-yard-ref.png $R2/refs/korath-3d-ref.png";;
  classic/rookie) echo "$R/refs/modern-rookie.png $R/refs/classic-look-ref.png $R/refs/flash-yard-ref.png $H/refs/bob-ref.png";;
  classic/krallen-*) n=${1#classic/}; echo "$R/refs/modern-$n.png $R/refs/classic-look-ref.png $R/refs/flash-yard-ref.png $R/refs/krallen-l5-ref.png";;
esac; }
for spec in "$@"; do
  job=${spec%%:*}; take=${spec##*:}; d=$R/$job/$take; mkdir -p $d
  p=$R/$job/prompt-$take.txt; [ -f $p ] || p=$R/$job/prompt.txt; cp $p $d/prompt.txt
  ( bash $S/run_codex.sh $d $(refs $job) > /dev/null 2>&1; echo "done $spec: $(tail -1 $d/codex.log) $(ls $d/*.png 2>/dev/null | tr '\n' ' ')" ) &
done
wait
