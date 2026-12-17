#!/bin/bash
# Run from web/ (it finds the run by its command line).
# sample-tree.sh <label>: waits for a layout run's browser, then 60 s of CPU of the whole run's process tree.
label=$1
timeout 300 bash -c 'until pgrep -f "MiniBrowser|pw_run" >/dev/null; do sleep 3; done'; sleep 40
root=$(pgrep -f "node node_modules/@playwright/test/cli.js test" | head -1)
tick() { local t=0; for p in $(pstree -p $root | grep -o '([0-9]*)' | tr -d '()'); do f=$(cut -d' ' -f14,15 /proc/$p/stat 2>/dev/null) && t=$((t + ${f% *} + ${f#* })); done; echo $t; }
a=$(tick); read -r _ u n s i w x y z _ < /proc/stat; sleep 60; b=$(tick); read -r _ u2 n2 s2 i2 w2 x2 y2 z2 _ < /proc/stat
echo "$label: tree CPU $(( (b-a) / 60 ))% of one core; PC $(( 100 - 100*((i2+w2)-(i+w)) / ((u2+n2+s2+i2+w2+x2+y2+z2)-(u+n+s+i+w+x+y+z)) ))%"
