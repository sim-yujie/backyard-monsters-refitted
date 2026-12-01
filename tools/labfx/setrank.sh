#!/bin/bash
# setrank.sh <monster id> <lab rank 0-3> [count, default 40]
# yardtester's Lab rank for that monster's ability, its army refilled with <count> of them, any pending
# bot check cleared, and the target yard made whole again (rig.sh yard). This rig's database copy only.
set -e
source "$(dirname "$0")/env.sh"
cd "$LABFX_HERE"
ID=$1; RANK=$2; COUNT=${3:-40}
[[ "$ID" =~ ^I?C[0-9]+$ && "$RANK" =~ ^[0-3]$ && "$COUNT" =~ ^[0-9]+$ ]] || { echo "usage: setrank.sh <C4|IC7...> <0-3> [count]" >&2; exit 2; }
bun redis-clear.ts "*:$LABFX_ATTACKER" > /dev/null
bun q.ts "update bym.save set academy = jsonb_set(coalesce(academy, '{}'::jsonb), '{$ID}', coalesce(academy->'$ID', '{}'::jsonb) || '{\"powerup\": $RANK}'::jsonb), monsters = jsonb_set(coalesce(monsters, '{}'::jsonb), '{housed}', '{\"$ID\": $COUNT}'::jsonb) where basesaveid=$LABFX_ATTACKER returning academy->'$ID' as lab, monsters->'housed' as housed"
./rig.sh yard > /dev/null
