#!/bin/bash
# The 200% still strips: charge | spikes travelling | cluster hit | shatter and mist, per option and look.
cd "$(dirname "$0")/../../.."
declare -A AT=([a]=60,120,190,400 [b]=60,120,200,340 [c]=60,130,190,390 [d]=60,130,190,400 [today]=60,120,180,330)
declare -A NAME=([a]="A Skewer" [b]="B Fang" [c]="C Lance" [d]="D Scythe" [today]="Today")
for look in ${LOOKS:-modern classic}; do for o in today a b c d; do
  python3 art-samples/krampus-spikes/tools/strip.py z-$look-$o --shot 4 --at ${AT[$o]} --rows 1 --box 820,620 --zoom 1 \
    --label "${NAME[$o]} $look 200%" --out .scratch/krampus-spikes/still-$look-$o.png | tail -1
done; done
