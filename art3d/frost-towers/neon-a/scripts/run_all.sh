#!/usr/bin/env bash
# run_all.sh : Full reproducible rebuild of Frost Spire, Aurora Beacon, and Hush Totem
# (models, .blend, .glb, stills, turntables, idle loops, loop-diff checks, GLB verification, and review sheets).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "${HERE}/../../.." && pwd)"
BL="/home/yujiesim/opt/blender-5.2.4-linux-x64/blender"

cd "${ROOT}"

# 1. Build & render all 9 tier models + stills + .blend + .glb
"${HERE}/gpu_run.sh" "
set -e
for S in build_spire.py build_beacon.py build_hush.py; do
  for T in 1 2 3; do
    ${BL} -b --factory-startup --python-exit-code 1 -P ${HERE}/\$S -- \$T still --samples 96
  done
done
"

# 2. Render tier-3 turntables (36 frames @ 480x480) & tier-3 idle glow loops (24 frames @ 4x game size)
"${HERE}/gpu_run.sh" "
set -e
for S in build_spire.py build_beacon.py build_hush.py; do
  ${BL} -b --factory-startup --python-exit-code 1 -P ${HERE}/\$S -- 3 turntable --samples 48
  ${BL} -b --factory-startup --python-exit-code 1 -P ${HERE}/\$S -- 3 idle --samples 48
done
"

# 3. Verify all 9 exported GLB files for 0 non-manifold edges, 0 boundary edges, 0 floating parts
"${BL}" -b --factory-startup --python-exit-code 1 -P "${HERE}/verify_glb.py"

# 4. Assemble all review sheets, detail crops, loop-diff checks, and MP4 videos
python3 "${HERE}/make_sheets.py" --item all --videos --loop-diff
python3 "${HERE}/crop_inspect.py"
