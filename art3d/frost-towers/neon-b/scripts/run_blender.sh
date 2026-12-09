#!/usr/bin/env bash
# GPU-locked wrapper for headless Blender Cycles (CUDA) renders.
# Strictly follows the shared PC rules:
#   1. Try blender-lock-1 (GPU 1) first.
#   2. If busy and no ComfyUI process is running, try blender-lock-0 (GPU 0).
#   3. If both unavailable, wait 120s and retry.
#   4. Export CUDA_VISIBLE_DEVICES=$GPU_ID and run Blender headless.
#   5. Always release lock on exit (success or failure).
set -euo pipefail

LOCK_BASE="/home/yujiesim/Coding/backyard-monsters-refitted"
BLENDER="/home/yujiesim/opt/blender-5.2.4-linux-x64/blender"
if [[ ! -x "$BLENDER" ]]; then
    BLENDER="/home/yujiesim/.local/bin/blender"
fi

LOCK_PATH=""
GPU_ID=""

cleanup() {
    if [[ -n "$LOCK_PATH" && -d "$LOCK_PATH" ]]; then
        rmdir "$LOCK_PATH" 2>/dev/null || true
        echo "[run_blender] Released lock $LOCK_PATH" >&2
    fi
}
trap cleanup EXIT INT TERM

comfy_running() {
    pgrep -f "ComfyUI" >/dev/null 2>&1
}

acquire_lock() {
    while true; do
        if mkdir "$LOCK_BASE/blender-lock-1" 2>/dev/null; then
            LOCK_PATH="$LOCK_BASE/blender-lock-1"
            GPU_ID="1"
            echo "[run_blender] Acquired GPU 1 ($LOCK_PATH)" >&2
            return 0
        fi
        if ! comfy_running; then
            if mkdir "$LOCK_BASE/blender-lock-0" 2>/dev/null; then
                LOCK_PATH="$LOCK_BASE/blender-lock-0"
                GPU_ID="0"
                echo "[run_blender] Acquired GPU 0 ($LOCK_PATH)" >&2
                return 0
            fi
        else
            echo "[run_blender] GPU 1 busy and ComfyUI active on GPU 0; waiting..." >&2
        fi
        echo "[run_blender] No GPU lock free, waiting 120s..." >&2
        sleep 120
    done
}

acquire_lock
export CUDA_VISIBLE_DEVICES="$GPU_ID"
echo "[run_blender] Running Blender on CUDA_VISIBLE_DEVICES=$CUDA_VISIBLE_DEVICES: $*" >&2
"$BLENDER" -b --factory-startup --python "$@"
