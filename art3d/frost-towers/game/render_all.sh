#!/usr/bin/env bash
# render_all.sh [what ...] : every game render of the five approved Frostmaw defences, into game/render/<name>/.
# what: spire beacon hush wall trap (default all). Each one is a batch of Blender runs under one GPU lock (gpu.sh).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
A="$HERE/../neon-a/models"
B="$HERE/../neon-b/models"
R="$HERE/render"
TOWER_FRAME=-60,-84,120,76     # 1x px from the building's origin; the footprint (70) middle at (0, 35)
K=8                            # render px a 1x px
[ $# -gt 0 ] || set -- spire beacon hush wall trap
for w in "$@"; do
  job="$R/_job-$w.sh"
  mkdir -p "$R/$w"
  echo "set -eo pipefail" > "$job"
  line() {  # blend stem frame footprint mode [opts]
    echo "blender -b $1 --python-exit-code 1 -P $HERE/frost_game.py -- $R/$w ${*:2} 2>&1 | grep -E 'DONE|DAMAGED|DESTROYED|WALLWRECK|CAMERA|Error|Traceback'" >> "$job"
  }
  case $w in
    spire|beacon|hush)
      case $w in spire) amp=1.15;; beacon) amp=1.10;; hush) amp=1.35;; esac
      for t in 1 2 3; do
        line "$A/$w-t$t.blend" "L$t-" $TOWER_FRAME $K 70 pulse 32 $amp
        line "$A/$w-t$t.blend" "L$t-damaged-" $TOWER_FRAME $K 70 damaged $((10 + t))
      done
      line "$A/$w-t1.blend" "L1-destroyed-" $TOWER_FRAME $K 70 destroyed 5
      ;;
    wall)
      F=-30,-30,50,30
      line "$B/wall-intact.blend" "L1-" $F $K 20 still
      line "$B/wall-damaged.blend" "L1-damaged-" $F $K 20 still
      line "$B/wall-intact.blend" "L1-destroyed-" $F $K 20 wallwreck 2
      ;;
    trap)
      F=-32,-26,40,30
      line "$B/trap-armed.blend" "L1-" $F $K 20 still
      line "$B/trap-burst.blend" "L1-destroyed-" $F $K 20 still
      ;;
  esac
  "$HERE/gpu.sh" "bash $job"
  rm -f "$job"
done
