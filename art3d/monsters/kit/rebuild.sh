#!/bin/bash
# Final render, pack, check, compare, film and colour for one monster folder: `kit/rebuild.sh <folder>`, from art3d/monsters.
set -e
cd "$(dirname "$0")"
source work/venv/bin/activate
export OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
./gpu_run.sh "${BLENDER:-$HOME/.local/bin/blender}" -b -noaudio --threads 6 --python-exit-code 1 -P render.py -- "../$1" --hero 2>&1 | tail -1
./gpu_run.sh "${BLENDER:-$HOME/.local/bin/blender}" -b -noaudio --threads 6 --python-exit-code 1 -P render.py -- "../$1" --final 2>&1 | tail -1
for step in pack check compare film; do python $step.py "../$1" | tail -1; done
python colour.py "../$1"
python outline.py "../$1" | tail -1
