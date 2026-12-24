#!/bin/bash
# side_by_side.sh <x> <y> <w> <h> <zoom> <out.mp4>: today's battle (left) beside the 3D one (right), cropped, from the moment of
# the drop. Reads work/today.webm, work/3d.webm and the drop times film.mjs wrote (work/<which>.drop, ms).
set -euo pipefail
cd "$(dirname "$0")"
x=$1 y=$2 w=$3 h=$4 z=$5 out=$6
a=$(awk '{print $1/1000}' work/today.drop); b=$(awk '{print $1/1000}' work/3d.drop)
f="crop=$w:$h:$x:$y,scale=$((w*z)):$((h*z)):flags=lanczos"
ffmpeg -v error -y -ss "$a" -i work/today.webm -ss "$b" -i work/3d.webm -t "${SECONDS_LONG:-14}" \
  -filter_complex "[0:v]$f,pad=iw+8:ih:0:0:white[l];[1:v]$f[r];[l][r]hstack,fps=25,format=yuv420p" -c:v libx264 -crf 18 -movflags +faststart "$out"
