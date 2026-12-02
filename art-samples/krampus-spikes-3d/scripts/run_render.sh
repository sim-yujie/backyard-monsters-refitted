#!/usr/bin/env bash
# GPU-locked wrapper for headless Blender Cycles (CUDA) renders.
# Acquires blender-lock-0 (GPU 0, RTX 5070 Ti) first, else blender-lock-1 (GPU 1, RTX 3070).
# Retries every 120s if both locks are held. Always releases lock on exit.
set -euo pipefail

LOCK_DIR_BASE="/home/yujiesim/Coding/backyard-monsters-refitted"
BLENDER="/home/yujiesim/.local/bin/blender"
LOCK_PATH=""
GPU_ID=""

cleanup() {
    if [[ -n "$LOCK_PATH" && -d "$LOCK_PATH" ]]; then
        rmdir "$LOCK_PATH" 2>/dev/null || true
        echo "[run_render] Released lock $LOCK_PATH"
    fi
}
trap cleanup EXIT INT TERM

acquire_lock() {
    while true; do
        if mkdir "$LOCK_DIR_BASE/blender-lock-0" 2>/dev/null; then
            LOCK_PATH="$LOCK_DIR_BASE/blender-lock-0"
            GPU_ID="0"
            echo "[run_render] Acquired GPU 0 ($LOCK_PATH)"
            return 0
        fi
        if mkdir "$LOCK_DIR_BASE/blender-lock-1" 2>/dev/null; then
            LOCK_PATH="$LOCK_DIR_BASE/blender-lock-1"
            GPU_ID="1"
            echo "[run_render] Acquired GPU 1 ($LOCK_PATH)"
            return 0
        fi
        echo "[run_render] Both GPU locks busy, waiting 120s..."
        sleep 120
    done
}

acquire_lock
export CUDA_VISIBLE_DEVICES="$GPU_ID"
echo "[run_render] Running Blender on CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES: $*"
"$BLENDER" -b --python "$@"
