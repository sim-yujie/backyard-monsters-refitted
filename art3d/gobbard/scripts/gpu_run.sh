#!/bin/bash
# Run a Blender GPU job holding blender-lock-0 (GPU 0, RTX 5070 Ti 16 GB) FIRST,
# falling back to blender-lock-1 (GPU 1, RTX 3070 8 GB).
# Sets CUDA_VISIBLE_DEVICES=N and always releases the lock on exit.
set -euo pipefail
R=/home/yujiesim/Coding/backyard-monsters-refitted
LOCK=""
GPU=""

while true; do
  if ! pgrep -f "ComfyUI/main.py" >/dev/null; then
    if mkdir "$R/blender-lock-0" 2>/dev/null; then
      LOCK="$R/blender-lock-0"
      GPU=0
      break
    fi
  fi
  if mkdir "$R/blender-lock-1" 2>/dev/null; then
    LOCK="$R/blender-lock-1"
    GPU=1
    break
  fi
  echo "Both GPU locks busy; waiting 120s..."
  sleep 120
done

cleanup() {
  if [ -n "$LOCK" ]; then
    rmdir "$LOCK" 2>/dev/null || true
    echo "LOCK $GPU freed $(date +%T)"
  fi
}
trap cleanup EXIT

echo "LOCK $GPU taken $(date +%T)"
export CUDA_VISIBLE_DEVICES=$GPU
eval "$@"
