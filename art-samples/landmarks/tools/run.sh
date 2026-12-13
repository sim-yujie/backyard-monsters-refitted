#!/bin/bash
# run.sh NAME MODE [SIZE] [K] ... : one Blender run of landmark3d.py under a GPU lock (standard rules: at most two
# renders on the PC, one per card; lock 0 = RTX 5070 Ti, lock 1 = RTX 3070; CUDA, never CPU). Several "NAME MODE"
# jobs may be given separated by "+": run.sh stonehenge styled + colosseum plain
LOCKS=/home/yujiesim/Coding/backyard-monsters-refitted
cd "$(dirname "$0")"
while true; do
  if mkdir "$LOCKS/blender-lock-0" 2>/dev/null; then GPU=0; break; fi
  if mkdir "$LOCKS/blender-lock-1" 2>/dev/null; then GPU=1; break; fi
  echo "both GPU locks taken, waiting"; sleep 120
done
trap 'rmdir "$LOCKS/blender-lock-$GPU"' EXIT
job=()
runjob() {
  CUDA_VISIBLE_DEVICES=$GPU blender -b --factory-startup -P landmark3d.py -- "${job[@]}" 2>&1 \
    | grep -E "Error|error:|Traceback|DONE|FIT|ARCADE|line [0-9]+" | grep -v "^Fra:" | head -${LM_LINES:-30}
}
for a in "$@"; do
  if [ "$a" = "+" ]; then runjob; job=(); else job+=("$a"); fi
done
[ ${#job[@]} -gt 0 ] && runjob
echo "GPU $GPU released"
