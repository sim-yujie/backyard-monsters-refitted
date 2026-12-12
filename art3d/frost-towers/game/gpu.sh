#!/usr/bin/env bash
# gpu.sh "<command>" : takes one Blender GPU lock (0 first, then 1; else waits 2 min), runs the command on that card
# only (CUDA_VISIBLE_DEVICES), and always gives the lock back.
set -uo pipefail
LOCK_ROOT=/home/yujiesim/Coding/backyard-monsters-refitted
N=""
until [ -n "$N" ]; do
  if mkdir "$LOCK_ROOT/blender-lock-0" 2>/dev/null; then N=0
  elif mkdir "$LOCK_ROOT/blender-lock-1" 2>/dev/null; then N=1
  else echo "[gpu] both locks busy, waiting 2 min" >&2; sleep 120; fi
done
trap 'rmdir "$LOCK_ROOT/blender-lock-$N" 2>/dev/null' EXIT INT TERM
echo "[gpu] lock $N $(date +%T)" >&2
CUDA_VISIBLE_DEVICES=$N bash -c "$1"
