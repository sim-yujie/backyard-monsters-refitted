#!/bin/bash
# Final films: every option in both looks at 100% (grid videos) and at 200% (still strips), Today included.
# 200%: Krampus is dropped with the dev hook beside the cage (a tap at 200% lands elsewhere).
cd "$(dirname "$0")"
for look in ${LOOKS:-modern classic}; do
  LOOK=$look ./batch.sh f-$look ${OPTS:-a b c d today}
  KS_HOOKDROP=1 KS_HOOKAT=-330,-150 LOOK=$look ZOOM=200 CENTRE=520,600 BOX=760,560 SZOOM=1 ./batch.sh z-$look ${OPTS:-a b c d today}
done
echo FINAL-DONE
