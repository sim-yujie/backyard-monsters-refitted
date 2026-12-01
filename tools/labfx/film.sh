#!/bin/bash
# film.sh <out> <monster id> <lab rank> [film.mjs flags...]
# Sets the rank (setrank.sh, army refilled with --count + 10), then films one fight; tries up to 3 times.
#   film.sh fink-r3-new C4 3 --labfx b --look classic --zoom 100
source "$(dirname "$0")/env.sh"
cd "$LABFX_HERE"
OUT=$1; ID=$2; RANK=$3; shift 3
COUNT=$(echo "$@" | grep -oP '(?<=--count )\d+' || echo 8)
for try in 1 2 3; do
  # At most three test browsers on the PC (owner, 15 Nov): wait for a free place.
  while [ "$(pgrep -af chrome-headless-shell | grep -vc -- '--type=')" -ge 3 ]; do sleep 5; done
  ./setrank.sh "$ID" "$RANK" $((COUNT + 10)) > /dev/null
  line=$(timeout 300 node film.mjs --out "$OUT" --monster "$ID" "$@" 2>&1 | tail -1 | cut -c1-300)
  echo "$line"
  echo "$line" | grep -q '"error"\|FAILED' || exit 0
done
exit 1
