#!/bin/bash
# Frame sheet for the desk: one frame every 3 s (t = 0, 3, ... 33 s) with its time, 4 x 3.
cd "$(dirname "$0")/.."
IN=${1:-out/trailer-beta11.mp4}; OUT=${2:-out/trailer-beta11-frames.jpg}
ffmpeg -v error -y -i "$IN" -vf "fps=1/3,scale=640:-1,drawtext=text='%{eif\:n*3\:d} s':x=10:y=10:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.5" -frames:v 12 -f image2pipe -vcodec ppm - \
 | ffmpeg -v error -y -f image2pipe -i - -vf tile=4x3 -frames:v 1 "$OUT"
echo "$OUT"
