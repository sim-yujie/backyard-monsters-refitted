#!/bin/bash
# Run a Blender render command holding either blender-lock-1 (GPU 1, tried FIRST)
# or blender-lock-0 (GPU 0, only if no ComfyUI is running).
# Sets CUDA_VISIBLE_DEVICES=N and always releases the lock on exit.
set -euo pipefail
R=/home/yujiesim/Coding/backyard-monsters-refitted
LOCK=""
GPU=""

while true; do
  if mkdir "$R/blender-lock-1" 2>/dev/null; then
    LOCK="$R/blender-lock-1"
    GPU=1
    break
  fi
  if ! pgrep -f "ComfyUI/main.py" >/dev/null; then
    if mkdir "$R/blender-lock-0" 2>/dev/null; then
      LOCK="$R/blender-lock-0"
      GPU=0
      break
    fi
  fi
  echo "Both GPU locks busy (or GPU 0 running ComfyUI); waiting 120s..."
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
