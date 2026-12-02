#!/bin/bash
# Final films: every option in both looks at 100% (grid videos, 1280x720) and at 200% (still strips, 1920x1080 so
# Krampus and the flyer both fit left of the dock), Today included. 200%: Krampus dropped with the dev hook by the cage.
cd "$(dirname "$0")"
for look in ${LOOKS:-modern classic}; do
  [ -z "$NO100" ] && LOOK=$look ./batch.sh f-$look ${OPTS:-a b c d today}
  KS_HOOKDROP=1 KS_HOOKAT=-330,-150 ARGS="--vw 1920 --vh 1080" LOOK=$look ZOOM=200 CENTRE=640,820 BOX=820,620 SZOOM=1 ./batch.sh z-$look ${OPTS:-a b c d today}
done
echo FINAL-DONE
