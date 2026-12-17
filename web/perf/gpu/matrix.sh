#!/bin/bash
# Runs the 3 setups x 2 sizes one after another; logs PC idle load before each.
cd "$(dirname "$0")"
out=out-matrix; mkdir -p $out
pc() { read -r _ a b c d e f g h _ < /proc/stat; echo "$((a+b+c+d+e+f+g+h)) $((d+e))"; }
for size in desktop phone; do for setup in sw 5070 3070; do
  read t0 i0 < <(pc); sleep 15; read t1 i1 < <(pc)
  echo "baseline-before $setup-$size pc% $(( 100 - 100*(i1-i0)/(t1-t0) ))" >> $out/baseline.txt
  timeout 400 node bench.mjs $setup $size $out 60 >> $out/runs.jsonl 2>> $out/err.txt
done; done
echo done >> $out/baseline.txt
