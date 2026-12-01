#!/bin/bash
# film-fomor.sh <out> [film-fomor.mjs flags]: one fight with yardtester's Fomor at the rig's target, a burst of
# stills with the bolts' screen points (see film-fomor.mjs). Uses tools/labfx/env.sh with this helper's ports.
set -e
export LABFX_PORT=3681 LABFX_CHAT_PORT=3682 LABFX_VITE_PORT=5681 LABFX_DB=fomor_bolt_db LABFX_REDIS_SLOT=15
HERE="$(cd "$(dirname "$0")" && pwd)"
WT="$(cd "$HERE/../../.." && pwd)"
source "$WT/tools/labfx/env.sh"
export FB_OUT="${FB_OUT:-$WT/.scratch/film}"
mkdir -p "$FB_OUT"
cd "$WT/tools/labfx"
bun redis-clear.ts "*:$LABFX_ATTACKER" > /dev/null
./rig.sh yard > /dev/null
node "$HERE/film-fomor.mjs" --out "$@"
