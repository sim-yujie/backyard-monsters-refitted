#!/bin/bash
# run-batch.sh <job>...: one sol call per job (m-* Modern refs: portrait + labfx-b style; c-* Classic refs: picked Modern sheet + Classic style + portrait), 4 at a time.
cd "$(dirname "$0")"; WT="$(cd ../../.. && pwd)"; N=../neon/r1
one() { j=$1; if [[ $j == m-* ]]; then refs="$N/fomor-portrait.png $N/labfx-b-style-ref.png"; else refs="$(ls $j/modern-*.png) ../refs/classic-style-ref.png $N/fomor-portrait.png"; fi
  $WT/tools/labfx/sol.sh $j $refs 2>&1 | tail -1; }
export -f one; export N WT
printf '%s\n' "$@" | xargs -P 4 -I{} bash -c 'one {}'
echo BATCH-PAINT-DONE
