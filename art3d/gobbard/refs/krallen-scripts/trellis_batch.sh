#!/bin/bash
# Run TRELLIS.2 on one or more "<tag>:<seed>" jobs, reading inputs/krallen-L<tag>.png
# (e.g. "1-clean:42 2-clean:42 3-clean:42 4-clean:42 5-clean:42").
# Holds blender-lock-0 (GPU 0), starts ComfyUI on 127.0.0.1:8571, cleans up and frees lock on exit.
set -euo pipefail
R=/home/yujiesim/Coding/backyard-monsters-refitted
BASE="$R/worktrees/krallen-neon/art3d/krallen-neon"
LOG="$BASE/raw/comfyui.log"
mkdir -p "$BASE/raw"

until mkdir "$R/blender-lock-0" 2>/dev/null; do
  echo "Waiting for blender-lock-0..."
  sleep 10
done
echo "LOCK 0 taken $(date +%T)"

COMFY_PID=""
cleanup() {
  if [ -n "$COMFY_PID" ]; then
    kill "$COMFY_PID" 2>/dev/null || true
    pkill -f "ComfyUI/main.py --listen 127.0.0.1 --port 8571" 2>/dev/null || true
    sleep 3
  fi
  rmdir "$R/blender-lock-0" 2>/dev/null || true
  echo "LOCK 0 freed $(date +%T)"
}
trap cleanup EXIT

if pgrep -f "ComfyUI/main.py" >/dev/null; then
  echo "ERROR: another ComfyUI is already running"
  exit 1
fi

(cd ~/opt/ComfyUI && CUDA_VISIBLE_DEVICES=0 exec .venv/bin/python ~/opt/ComfyUI/main.py --listen 127.0.0.1 --port 8571 > "$LOG" 2>&1) &
COMFY_PID=$!

for i in $(seq 90); do
  if curl -s -o /dev/null http://127.0.0.1:8571/system_stats; then
    echo "ComfyUI ready after $((i*2))s"
    break
  fi
  sleep 2
done

for job in $1; do
  tag=${job%%:*}
  seed=${job##*:}
  name="krallen-L${tag}-s${seed}"
  echo "=== Running $name ==="
  python3 "$BASE/scripts/run_trellis.py" "$BASE/inputs/krallen-L${tag}.png" "$name" --res 1024 --faces 60000 --tex 2048 --seed "$seed"
done
