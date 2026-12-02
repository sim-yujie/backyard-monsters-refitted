#!/bin/bash
# takes.sh <look> <take>...: for each take (art-samples/fomor-bolt2/takes/<take>, named <m|c>-<design>-<n>), cut it
# into its design's game sheet, film one 100% building fight with it and make a 2x strip of four frames.
# Output: .scratch/fomor-bolt2/takes/<take>.webm/.json/-strip.png; the cut in art-samples/fomor-bolt2/cut/<take>.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; B="$(cd "$HERE/.." && pwd)"; WT="$(cd "$B/../.." && pwd)"
look=$1; shift
OUT=$WT/.scratch/fomor-bolt2/takes; mkdir -p $OUT
for take in "$@"; do
  design=$(echo $take | cut -d- -f2)
  python3 -I $B/tools/cut2.py $B/takes/$take/sheet.png $B/cut/$take $WT/server/public/assets/fx/fomorbolt-$design-$look.webp | tail -c 300
  FW_OUT=$OUT timeout 300 $HERE/film2.sh --map 858,305 --out $take --bolt $design --look $look --secs 8 | tail -1
  python3 -I $B/tools/strip.py $OUT/$take.webm $OUT/$take-strip.png --label "$take"
done
