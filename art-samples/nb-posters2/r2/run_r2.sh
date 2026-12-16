#!/bin/bash
# Round-2 Codex jobs in parallel: bash run_r2.sh krallen/r2a weekend/r2b madness/r2 ...
H=/home/yujiesim/Coding/backyard-monsters-refitted/worktrees/nb-posters2/art-samples/nb-posters2
R=$H/r2
S=/home/yujiesim/Coding/backyard-monsters-refitted/.claude/skills/game-art/scripts
refs() { case "$1" in
  krallen) echo "$R/refs/krallen-3d-ref.png $H/refs/finish-posters-modern.png $R/refs/yard-buildings-ref.png";;
  weekend) echo "$R/refs/worker-yard-ref.png $H/refs/monsters-ref.png $H/refs/finish-posters-modern.png $R/refs/yard-buildings-ref.png";;
  madness) echo "$R/refs/korath-3d-ref.png $R/refs/korath-poster-ref.png $H/refs/finish-posters-modern.png $R/refs/yard-buildings-ref.png";;
esac; }
for job in "$@"; do
  x=""; [ -n "$BASE" ] && x="$R/$job/$BASE/poster.png"; [ -n "$WITH_TAKE1" ] && x="$R/$job/take1/poster.png"
  poster=${job%%/*}
  ( bash $S/run_codex.sh $R/$job $(refs $poster) $x > /dev/null 2>&1; echo "done $job: $(tail -1 $R/$job/codex.log) $(ls $R/$job/*.png 2>/dev/null | tr '\n' ' ')" ) &
done
wait
