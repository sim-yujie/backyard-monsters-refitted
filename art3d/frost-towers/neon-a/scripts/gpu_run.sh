#!/usr/bin/env bash
# gpu_run.sh "<command>" : acquire one GPU lock (GPU 1 first, else GPU 0 if no ComfyUI),
# run the command with CUDA_VISIBLE_DEVICES=N, and always release the lock on exit.
set -euo pipefail

LOCK_ROOT="/home/yujiesim/Coding/backyard-monsters-refitted"
CMD="${1:?usage: gpu_run.sh \"<command>\"}"

N=""
while true; do
    if mkdir "${LOCK_ROOT}/blender-lock-1" 2>/dev/null; then
        N=1
        break
    fi
    if ! pgrep -f "ComfyUI/main.py" >/dev/null 2>&1 && mkdir "${LOCK_ROOT}/blender-lock-0" 2>/dev/null; then
        N=0
        break
    fi
    echo "[gpu_run] Both GPU locks busy; waiting 120s before retry ($(date +%T))..." >&2
    sleep 120
done

cleanup() {
    if [[ -n "${N}" ]] && [[ -d "${LOCK_ROOT}/blender-lock-${N}" ]]; then
        rmdir "${LOCK_ROOT}/blender-lock-${N}" 2>/dev/null || true
        echo "[gpu_run] Released blender-lock-${N} ($(date +%T))" >&2
    fi
}
trap cleanup EXIT INT TERM

echo "[gpu_run] Acquired blender-lock-${N} ($(date +%T))" >&2
CUDA_VISIBLE_DEVICES="${N}" bash -c "${CMD}"
