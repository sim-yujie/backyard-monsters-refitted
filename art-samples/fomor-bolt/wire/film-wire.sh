#!/bin/bash
# film-wire.sh <film-wire.mjs flags>: one fight with yardtester's Fomor on the labfx rig (this helper's ports),
# the target yard made whole first. Clips land in $FW_OUT (default <worktree>/.scratch/fomor-wire).
set -e
export LABFX_PORT=${LABFX_PORT:-3341} LABFX_CHAT_PORT=${LABFX_CHAT_PORT:-3342} LABFX_VITE_PORT=${LABFX_VITE_PORT:-5341}
export LABFX_DB=${LABFX_DB:-fomor_wire_db} LABFX_REDIS_SLOT=${LABFX_REDIS_SLOT:-11}
HERE="$(cd "$(dirname "$0")" && pwd)"
WT="$(cd "$HERE/../../.." && pwd)"
source "$WT/tools/labfx/env.sh"
export FW_OUT="${FW_OUT:-$WT/.scratch/fomor-wire}"
mkdir -p "$FW_OUT"
cd "$WT/tools/labfx"
bun redis-clear.ts "*:$LABFX_ATTACKER" > /dev/null
./rig.sh yard > /dev/null
# Fomor (champion t 3) whole again: a fight he lost leaves hp 0 in yardtester's save (this rig's copy only).
bun q.ts "update bym.save set champion = (select jsonb_agg(case when (c->>'t')='3' then jsonb_set(c, '{hp}', '40000') else c end) from jsonb_array_elements(champion) c) where basesaveid=$LABFX_ATTACKER returning basesaveid" > /dev/null
# FW_BUNKER='{"C14":8}': bunker 9201 (at -560, 110) holds these instead of 20 Pokeys (flying defenders for Fomor).
if [ -n "$FW_BUNKER" ]; then
  bun q.ts "update bym.save set buildingdata = jsonb_set(buildingdata, '{9201,m}', '$FW_BUNKER'::jsonb) where basesaveid=$LABFX_TARGET returning basesaveid" > /dev/null
fi
node "$HERE/film-wire.mjs" "$@"
