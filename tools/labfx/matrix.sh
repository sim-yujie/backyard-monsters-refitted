#!/bin/bash
# matrix.sh <prefix> <monster id> [film.mjs flags...]
# Films the standard set for one ability: Lab ranks 1-3 x Modern/Classic x zoom 100/200, named
# <prefix>-r<rank>-<look>-z<zoom> (12 fights). Override the set with RANKS="3" LOOKS="modern" ZOOMS="100".
#   matrix.sh today-fink C4 --labfx off      then      matrix.sh new-fink C4 --labfx b
source "$(dirname "$0")/env.sh"
cd "$LABFX_HERE"
PREFIX=$1; ID=$2; shift 2
for rank in ${RANKS:-1 2 3}; do
  for look in ${LOOKS:-modern classic}; do
    for zoom in ${ZOOMS:-100 200}; do
      ./film.sh "$PREFIX-r$rank-$look-z$zoom" "$ID" "$rank" --look "$look" --zoom "$zoom" "$@"
    done
  done
done
echo "MATRIX $PREFIX DONE"
