#!/bin/bash
# run-batch.sh <job>...: one sol call per job, 4 at a time. m-<opt>-<n> = Modern (prompt from head-modern + <opt>.txt + tail);
# c-<opt>-<n> = Classic (folder already holds prompt.txt + modern-<opt>.png from mk-classic.sh).
cd "$(dirname "$0")"; WT="$(cd ../../.. && pwd)"; R=../refs
one() { j=$1; o=$(echo $j | cut -d- -f2)
  if [[ $j == m-* ]]; then mkdir -p $j; { cat head-modern.txt; echo; cat $o.txt; echo; cat tail.txt; } > $j/prompt.txt
    refs="$R/krampus-L6-portrait.png $R/tiktok-key-frames.png $R/today-modern-final-sheet.png"
  else refs="$(ls $j/modern-*.png) $R/today-classic-sheet.png $R/classic-game-frames.png"; fi
  $WT/tools/labfx/sol.sh $j $refs 2>&1 | tail -1; }
export -f one; export R WT
printf '%s\n' "$@" | xargs -P 4 -I{} bash -c 'one {}'
echo BATCH-PAINT-DONE
