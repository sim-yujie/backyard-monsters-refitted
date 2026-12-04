#!/bin/bash
# The whole film batch: today's orb vs the painted bolt, both looks, buildings and defenders, 2x, 200% stills.
cd "$(dirname "$0")"
F="./film-wire.sh --map 858,305"
$F --out bld-modern-old --bolt old --look modern --secs 11
$F --out bld-modern-new --bolt new --look modern --secs 11
$F --out bld-classic-old --bolt old --look classic --secs 11
$F --out bld-classic-new --bolt new --look classic --secs 11
FW_BUNKER='{"IC5":3}' $F --out def-modern-old --bolt old --look modern --secs 11 --at=-560,150
FW_BUNKER='{"IC5":3}' $F --out def-modern-new --bolt new --look modern --secs 11 --at=-560,150
FW_BUNKER='{"IC5":3}' $F --out def-classic-new --bolt new --look classic --secs 11 --at=-560,150
$F --out x2-modern-new --bolt new --look modern --secs 11 --speed 2
$F --out x2-modern-old --bolt old --look modern --secs 11 --speed 2
$F --out z2-modern-new --bolt new --look modern --zoom 200 --centre 520,190 --stills 14 --video 0 --secs 1
$F --out z2-classic-new --bolt new --look classic --zoom 200 --centre 520,190 --stills 14 --video 0 --secs 1
$F --out z2-modern-old --bolt old --look modern --zoom 200 --centre 520,190 --stills 8 --video 0 --secs 1
$F --out z2-classic-old --bolt old --look classic --zoom 200 --centre 520,190 --stills 8 --video 0 --secs 1
echo BATCH DONE
