#!/bin/bash
# The round-2 film batch: today's orb, round 1's streak and the four designs, both looks, a building fight and a
# flying-defender fight each (same setup per design), then 200% films for the stills. Clips in .scratch/fomor-bolt2.
# batch2.sh [designs...] (default: all); FIGHTS="bld def z2" picks the kinds.
cd "$(dirname "$0")"
F="./film2.sh --map 858,305"
designs=${*:-old streak lance void shard maw}
for look in ${LOOKS:-modern classic}; do
  for d in $designs; do
    [[ " $FIGHTS " == *" bld "* || -z "$FIGHTS" ]] && $F --out bld-$look-$d --bolt $d --look $look --secs 11 | tail -1
    [[ " $FIGHTS " == *" def "* || -z "$FIGHTS" ]] && FW_BUNKER='{"IC5":3}' $F --out def-$look-$d --bolt $d --look $look --secs 11 --at=-560,150 | tail -1
    [[ " $FIGHTS " == *" z2 "* || -z "$FIGHTS" ]] && $F --out z2-$look-$d --bolt $d --look $look --zoom 200 --centre 520,190 --secs 7 | tail -1
  done
done
echo BATCH DONE
