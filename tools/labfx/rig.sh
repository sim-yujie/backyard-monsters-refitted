#!/bin/bash
# The Lab-effects filming rig: a database copy with a doctored target yard, the game server and the game page
# on this helper's own ports. See README.md.
#   rig.sh up       build the database copy if it is missing, doctor the target yard, start server + page
#   rig.sh yard     doctor the target yard again (after a fight wrecked it)
#   rig.sh down     stop this rig's server and page (by its ports only) and clear its Redis slot
#   rig.sh drop     down, then drop the database copy
set -e
source "$(dirname "$0")/env.sh"
cd "$LABFX_HERE"
q() { bun q.ts "$@"; }

db_exists() {
  bun q.ts "select 1 as ok from pg_database where datname = '$LABFX_DB'" 100 postgres | grep -q '"ok"'
}

yard() {
  # The target (LABFX_TARGET, agenttester) becomes a copy of yardtester's own yard, unprotected and whole.
  q "update bym.save t set buildingdata=s.buildingdata, buildingkeydata=s.buildingkeydata, buildinghealthdata=s.buildinghealthdata, academy=s.academy, researchdata=s.researchdata, lockerdata=s.lockerdata, champion='[]'::jsonb, level=s.level, protected=0, damage=0, destroyed=0, attackid=0, locked=0 from bym.save s where s.basesaveid=$LABFX_ATTACKER and t.basesaveid=$LABFX_TARGET returning t.basesaveid"
  # No traps (24) or 117s: a fight films the ability, not a trap going off.
  q "update bym.save set buildingdata = (select jsonb_object_agg(k, v) from jsonb_each(buildingdata) e(k,v) where (v->>'t') not in ('24','117')) where basesaveid=$LABFX_TARGET returning basesaveid"
  # Four buildings out of the drop corner's way, so the army reaches the block below quickly.
  q "update bym.save set buildingdata = buildingdata - '53' - '34' - '31' - '36' where basesaveid=$LABFX_TARGET returning basesaveid"
  # Its four bunkers full of Pokeys (20 each): defenders for abilities that hit monsters.
  q "update bym.save set buildingdata = jsonb_set(jsonb_set(jsonb_set(jsonb_set(buildingdata, '{83,m}', '{\"C1\":20}'), '{84,m}', '{\"C1\":20}'), '{85,m}', '{\"C1\":20}'), '{86,m}', '{\"C1\":20}') where basesaveid=$LABFX_TARGET returning basesaveid"
  # A tight block of six level-5 harvesters at the drop corner (yard -720..-640, 0..40), so splash moves
  # always have several buildings in reach, and one more full bunker beside it (9201, at -560, 110).
  q "$(sed "s/\$LABFX_TARGET/$LABFX_TARGET/" yard.sql)"
  q "update bym.save set buildingdata = buildingdata || '{\"9201\":{\"X\":-560,\"Y\":110,\"t\":22,\"id\":9201,\"m\":{\"C1\":20}}}'::jsonb where basesaveid=$LABFX_TARGET returning basesaveid"
}

up() {
  mkdir -p "$LABFX_LOGS"
  if ! db_exists; then
    echo "copying $LABFX_SOURCE_DB into $LABFX_DB"
    docker exec bymr-database createdb -U postgres "$LABFX_DB"
    docker exec bymr-database sh -c "pg_dump -U postgres $LABFX_SOURCE_DB | psql -U postgres -q $LABFX_DB" > /dev/null
  fi
  (cd "$LABFX_WT/server" && DB_NAME="$LABFX_DB" REDIS_URL="$LABFX_REDIS_URL" bun run db:init > "$LABFX_LOGS/labfx-$LABFX_DB-init.log" 2>&1)
  yard
  cd "$LABFX_WT/server"
  QUIET_LOGIN=1 PORT=$LABFX_PORT CHAT_WS_PORT=$LABFX_CHAT_PORT CHAT_POLICY_PORTS=$LABFX_CHAT_PORT CHAT_WS_HOST=localhost:$LABFX_CHAT_PORT \
    DB_NAME="$LABFX_DB" REDIS_URL="$LABFX_REDIS_URL" nohup bun src/server.ts > "$LABFX_LOGS/labfx-$LABFX_DB-server.log" 2>&1 &
  cd "$LABFX_WT/web"
  VITE_PROXY_TARGET=http://localhost:$LABFX_PORT nohup npx vite --port "$LABFX_VITE_PORT" --strictPort > "$LABFX_LOGS/labfx-$LABFX_DB-vite.log" 2>&1 &
  for _ in $(seq 60); do curl -sf "http://localhost:$LABFX_VITE_PORT/" > /dev/null && break; sleep 1; done
  echo "rig up: page http://localhost:$LABFX_VITE_PORT, server $LABFX_PORT, db $LABFX_DB, redis slot $LABFX_REDIS_SLOT"
}

down() {
  fuser -k "$LABFX_PORT/tcp" "$LABFX_CHAT_PORT/tcp" "$LABFX_VITE_PORT/tcp" 2> /dev/null || true
  bun redis-clear.ts > /dev/null || true
  echo "rig down"
}

case "${1:-}" in
  up) up ;;
  yard) yard ;;
  down) down ;;
  drop) down; if db_exists; then docker exec bymr-database dropdb -U postgres "$LABFX_DB"; echo "dropped $LABFX_DB"; fi ;;
  *) echo "usage: rig.sh up|yard|down|drop" >&2; exit 2 ;;
esac
